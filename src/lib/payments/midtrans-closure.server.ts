import 'server-only';
import { classifyMidtransObservation, parseMidtransBinding, parseMidtransObservation, parseMidtransReceipt } from './midtrans-checkout-validation.server';

/**
 * Closure orchestration for `close_midtrans_invoice_v3`. Deliberately independent of fulfillment (no circular import).
 * Evidence is ONLY a fresh, bound, independently authenticated normalized Core observation together with its exact
 * durable observation ACK (`unpaid`). Callback payloads, cancel/token ACKs, deny, pending, settlement, refund or fraud
 * never select a kind. SQL re-checks DB time, history, binding and payment under locks; app gating is a pre-filter.
 * Best effort: never throws, never logs raw errors, bodies, tokens or keys.
 */
export type MidtransClosureKind = 'provider_expired' | 'provider_cancelled' | 'expired_never_started';
export type MidtransClosureReason = 'paid_or_review' | 'not_latest' | 'status_mismatch' | 'too_early' | 'fraud' | 'already_closed_other';
export type MidtransClosureAttempt =
  | { outcome: 'closed'; kind: MidtransClosureKind; replayed: boolean; reservationReleased: boolean }
  | { outcome: 'not_eligible'; kind: MidtransClosureKind; reason: MidtransClosureReason }
  | { outcome: 'skipped' }
  | { outcome: 'error' };
export const MIDTRANS_CLOSURE_GRACE_MS = 15 * 60000;
/** Observation must have been taken just now (cron must re-inquire, never replay stale pre-grace evidence). */
const FRESH_MS = 5 * 60000, SKEW_MS = 60000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const reasons: readonly string[] = ['paid_or_review','not_latest','status_mismatch','too_early','fraud','already_closed_other'];
const KINDS: Record<string, MidtransClosureKind> = { cancel: 'provider_cancelled', expire: 'provider_expired', not_found: 'expired_never_started' };

function report(code: 'rpc_unavailable' | 'malformed_response' | 'invalid_evidence'): void {
  try { console.warn('MIDTRANS_CLOSURE ' + code); } catch { /* logging is best effort */ }
}
/**
 * Pure eligibility pre-filter. Returns a kind only for an exact bound `unpaid` observation whose durable ACK matches,
 * observed at/after invoice expiry + 15 minutes and fresh relative to `now`. Throws on malformed/unbound input.
 */
export function midtransClosureKind(binding: unknown, observation: unknown, ack: unknown, now: number = Date.now()): MidtransClosureKind | null {
  const b = parseMidtransBinding(binding);
  const o = parseMidtransObservation(observation, b);
  const a = parseMidtransReceipt('observation_response', ack, { invoice_id: b.invoice_id });
  if (o.invoice_id !== b.invoice_id || o.merchant_order_id !== b.merchant_order_id || o.merchant_code !== b.merchant_code) return null;
  if (a.outcome !== 'unpaid' || classifyMidtransObservation(o) !== 'unpaid') return null;
  if (o.fraud_status !== null && o.fraud_status !== 'accept') return null;
  const kind = Object.hasOwn(KINDS, o.transaction_status) ? KINDS[o.transaction_status] : null;
  if (!kind) return null;
  if (kind === 'expired_never_started' && o.transaction_id !== null) return null;
  const observed = Date.parse(o.observed_at), expires = Date.parse(b.expires_at);
  if (!Number.isFinite(observed) || !Number.isFinite(expires) || !Number.isFinite(now)) return null;
  if (observed < expires + MIDTRANS_CLOSURE_GRACE_MS) return null;
  if (observed < now - FRESH_MS || observed > now + SKEW_MS) return null;
  return kind;
}
function plain(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}
const responseFields = ['contract_version','closure_id','invoice_id','closure_kind','reservation_released','outcome','reason','replayed'];
/** Strict v3 response parser; anything else is malformed and never implies closure. */
export function parseMidtransClosureV3(value: unknown, expected: { invoice_id: string; closure_kind: MidtransClosureKind }): MidtransClosureAttempt {
  const bad = (): never => { throw new Error('Invalid Midtrans closure receipt'); };
  if (!plain(value)) bad();
  const r = value as Record<string, unknown>;
  if (Object.keys(r).length !== responseFields.length || !responseFields.every(k => Object.hasOwn(r, k))) bad();
  if (r.contract_version !== 3 || r.invoice_id !== expected.invoice_id || r.closure_kind !== expected.closure_kind) bad();
  if (typeof r.reservation_released !== 'boolean' || typeof r.replayed !== 'boolean') bad();
  if (r.outcome === 'closed') {
    if (typeof r.closure_id !== 'string' || !uuid.test(r.closure_id) || r.reason !== null) bad();
    return { outcome: 'closed', kind: expected.closure_kind, replayed: r.replayed as boolean, reservationReleased: r.reservation_released as boolean };
  }
  if (r.outcome === 'not_eligible') {
    if (r.closure_id !== null || typeof r.reason !== 'string' || !reasons.includes(r.reason) || r.reservation_released !== false || r.replayed !== false) bad();
    return { outcome: 'not_eligible', kind: expected.closure_kind, reason: r.reason as MidtransClosureReason };
  }
  return bad();
}
/**
 * Best-effort closure attempt after a durable `unpaid` observation ACK. Never throws.
 * Exact RPC args: p_invoice_id, p_observation_id (from the ACK), p_kind (derived from the observation only).
 */
export async function tryCloseMidtransInvoice(
  service: any, binding: unknown, observation: unknown, ack: unknown,
  options: { signal?: AbortSignal; now?: () => number } = {}
): Promise<MidtransClosureAttempt> {
  let kind: MidtransClosureKind | null, invoiceId: string, observationId: string;
  try {
    kind = midtransClosureKind(binding, observation, ack, (options.now ?? Date.now)());
    invoiceId = (binding as { invoice_id: string }).invoice_id;
    observationId = (ack as { observation_id: string }).observation_id;
  } catch { report('invalid_evidence'); return { outcome: 'error' }; }
  if (!kind) return { outcome: 'skipped' };
  if (options.signal?.aborted) return { outcome: 'skipped' };
  let response: any;
  try {
    let query = service.rpc('close_midtrans_invoice_v3', { p_invoice_id: invoiceId, p_observation_id: observationId, p_kind: kind });
    if (options.signal && typeof query?.abortSignal === 'function') query = query.abortSignal(options.signal);
    response = await query;
  } catch { report('rpc_unavailable'); return { outcome: 'error' }; }
  if (!response || typeof response !== 'object' || response.error !== null || !Object.hasOwn(response, 'data')) { report('rpc_unavailable'); return { outcome: 'error' }; }
  try { return parseMidtransClosureV3(response.data, { invoice_id: invoiceId, closure_kind: kind }); }
  catch { report('malformed_response'); return { outcome: 'error' }; }
}
