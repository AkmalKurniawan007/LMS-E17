import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { assertMidtransCheckoutConfig, getMidtransCheckoutConfig, midtransCoreConfigIdentity, type MidtransCheckoutConfig } from './midtrans-checkout-config.server';
import { reconcileMidtransCoreInvoiceForSweep } from './midtrans-checkout.server';
import { midtransConfiguredBinding, midtransRpcData, reconcileMidtransInvoice, type MidtransReconcileResult } from './midtrans-fulfillment.server';
import { tryAutoPlaceOrder } from './midtrans-mentoring-placement.server';
import type { inquireMidtransTransaction } from './midtrans-transport.server';

const LIMIT = 20;
const CONCURRENCY = 3;
const DEADLINE_MS = 24_000;
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Exclusive outcomes for items finished within this run; a recorded payment takes precedence. */
type ItemOutcome = 'recorded' | 'closed' | 'review' | 'skipped' | 'errors';
export type MidtransSweepSummary = Record<ItemOutcome, number> & {
  ok: boolean; selected: number; processed: number; timedOut: boolean;
};

type SweepOptions = {
  signal?: AbortSignal;
  // Server/test dependencies only; no caller-supplied selection, time or limits at the HTTP boundary.
  config?: () => MidtransCheckoutConfig;
  serviceFactory?: typeof createAdminClient;
  inquire?: typeof inquireMidtransTransaction;
  now?: () => number;
  deadlineMs?: number;
};

function candidateIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > LIMIT) throw new Error('Invalid reconciliation candidates');
  const ids = new Set<string>();
  for (const row of value) {
    if (!row || typeof row !== 'object' || Object.getPrototypeOf(row) !== Object.prototype ||
      Object.keys(row).length !== 1 || !Object.hasOwn(row, 'invoice_id') ||
      typeof row.invoice_id !== 'string' || !UUID.test(row.invoice_id) || ids.has(row.invoice_id)) {
      throw new Error('Invalid reconciliation candidate');
    }
    ids.add(row.invoice_id);
  }
  return [...ids];
}

function coreCandidates(value: unknown): { order_id: string; invoice_id: string }[] {
  if (!Array.isArray(value) || value.length > LIMIT) throw new Error('Invalid Core candidates');
  const orders = new Set<string>();
  const invoices = new Set<string>();
  for (const row of value) {
    if (!row || typeof row !== 'object' || Object.getPrototypeOf(row) !== Object.prototype || Object.keys(row).length !== 2 ||
      !Object.hasOwn(row, 'order_id') || typeof row.order_id !== 'string' || !UUID.test(row.order_id) || orders.has(row.order_id) ||
      !Object.hasOwn(row, 'invoice_id') || typeof row.invoice_id !== 'string' || !UUID.test(row.invoice_id) || invoices.has(row.invoice_id)) {
      throw new Error('Invalid Core candidate');
    }
    orders.add(row.order_id);
    invoices.add(row.invoice_id);
  }
  return value;
}

function countAs(result: MidtransReconcileResult): ItemOutcome {
  if (result.paymentRecorded) return 'recorded';
  if (result.outcome === 'needs_review') return 'review';
  const closure = result.closure;
  if (closure?.outcome === 'closed') return closure.replayed ? 'skipped' : 'closed';
  if (closure?.outcome === 'error') return 'errors';
  if (closure?.outcome === 'not_eligible' && ['paid_or_review', 'fraud', 'status_mismatch'].includes(closure.reason)) return 'review';
  return 'skipped';
}

/** Fresh, bounded inquiry/settlement for the active runtime config, including existing invoices after deactivation. */
export async function sweepMidtransReconciliation(options: SweepOptions = {}): Promise<MidtransSweepSummary> {
  const counts = { selected: 0, processed: 0, recorded: 0, closed: 0, review: 0, skipped: 0, errors: 0 };
  const controller = new AbortController();
  const { signal } = controller;
  let timedOut = false;
  let stop!: () => void;
  const stopped = new Promise<false>(resolve => {
    stop = () => { controller.abort(); resolve(false); };
  });
  const budget = Number.isFinite(options.deadlineMs)
    ? Math.min(DEADLINE_MS, Math.max(1, options.deadlineMs!)) : DEADLINE_MS;
  const timer = setTimeout(() => { timedOut = true; stop(); }, budget);
  options.signal?.addEventListener('abort', stop, { once: true });
  if (options.signal?.aborted) stop();

  const assertLive = () => { if (signal.aborted) throw new Error('Reconciliation sweep stopped'); };
  const run = async (): Promise<boolean> => {
    try {
      assertLive();
      const config = (options.config ?? getMidtransCheckoutConfig)();
      assertMidtransCheckoutConfig(config);
      const now = options.now ?? Date.now;
      const at = now();
      if (!Number.isSafeInteger(at) || at < 0) return false;
      const slot = Math.floor(at / DAY_MS) + Math.floor((at % DAY_MS) / MINUTE_MS);
      assertLive();
      const service = (options.serviceFactory ?? createAdminClient)();
      const rpcResponse = async (name: string, args: Record<string, unknown>) => {
        assertLive();
        const query = service.rpc(name, args);
        const response = await (typeof query?.abortSignal === 'function' ? query.abortSignal(signal) : query);
        assertLive();
        return response;
      };
      const rpc = async (name: string, args: Record<string, unknown>) => midtransRpcData(await rpcResponse(name, args));
      const scope = { p_gateway_account_id: config.gatewayAccountId, p_merchant_code: config.merchantId };
      const processBatch = async <T>(rows: T[], reconcile: (row: T) => Promise<ItemOutcome>) => {
        assertLive();
        counts.selected += rows.length;
        let next = 0;
        const worker = async () => {
          while (!signal.aborted && next < rows.length) {
            let outcome: ItemOutcome;
            try {
              outcome = await reconcile(rows[next++]);
            } catch {
              outcome = 'errors';
            }
            // Do not report late completions. Reconciliation checks the same signal before any new durable RPC.
            if (signal.aborted) return;
            counts[outcome]++;
            counts.processed++;
          }
        };
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, () => worker()));
      };
      const ids = candidateIds(await rpc('list_midtrans_reconcile_candidates_v3', {
        ...scope, p_config_identity: config.configIdentity, p_slot: slot,
      }));
      await processBatch(ids, async invoiceId => {
        const value = await rpc('midtrans_invoice_binding_v2', { p_invoice_id: invoiceId });
        const binding = midtransConfiguredBinding(value, config, { invoice_id: invoiceId });
        const result = await reconcileMidtransInvoice(service, config, binding, options.inquire, signal, { closure: true, now });
        // Separate best-effort step after durable settlement; never alters the sweep outcome.
        if (result.paymentRecorded && result.outcome === 'recorded') await tryAutoPlaceOrder(service, (binding as { order_id?: unknown }).order_id, signal);
        return countAs(result);
      });
      const core = await rpcResponse('list_midtrans_core_reconcile_candidates_v3', {
        ...scope, p_config_identity: midtransCoreConfigIdentity(config),
      });
      if (core?.data === null && (core.error?.code === 'PGRST202' || core.error?.code === '42883')) {
        console.warn('[midtrans-reconcile] Core selector unavailable before migration');
      } else {
        await processBatch(coreCandidates(midtransRpcData(core)), async ({ order_id, invoice_id }) => {
          const result = await reconcileMidtransCoreInvoiceForSweep(order_id, invoice_id, { config: () => config, serviceFactory: () => service, signal });
          if (!result.ok) return 'errors';
          switch (result.outcome) {
            case 'paid':
              await tryAutoPlaceOrder(service, order_id, signal);
              return 'recorded';
            case 'closed': return 'closed';
            case 'needs_review': return 'review';
            case 'pending': return 'skipped';
            default: return 'errors';
          }
        });
      }
      // Retry already-paid orders still waiting for a class (idempotent, bounded to 5 by the database). Never affects the summary.
      if (!signal.aborted) {
        try {
          const waiting = await rpc('list_mentoring_waiting_orders_v1', {});
          if (Array.isArray(waiting)) for (const item of waiting.slice(0, 5)) {
            if (signal.aborted) break;
            await tryAutoPlaceOrder(service, (item as { order_id?: unknown })?.order_id, signal);
          }
        } catch { /* optional retry */ }
      }
      // Distinguish total unavailability from an empty batch or an isolated item failure.
      return !signal.aborted && (counts.errors === 0 || counts.errors < counts.processed);
    } catch {
      return false;
    }
  };

  try {
    const ok = await Promise.race([stopped, run()]);
    return { ok, ...counts, timedOut };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', stop);
    controller.abort();
  }
}
