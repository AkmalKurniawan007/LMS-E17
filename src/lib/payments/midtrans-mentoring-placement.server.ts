import 'server-only';

const UUID_V4ISH = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const WAITING = ['no_open_batch', 'batch_full', 'batch_not_ready', 'queue_pending'];

export type MentoringPlacementOutcome =
  | { code: 'placed'; batchId: string; replayed: boolean }
  | { code: 'waiting'; reason: string }
  | { code: 'refused'; reason: string }
  | { code: 'unavailable' };

function parse(value: unknown): MentoringPlacementOutcome | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (r.code === 'placed' && typeof r.batch_id === 'string' && UUID_V4ISH.test(r.batch_id) && typeof r.replayed === 'boolean') {
    return { code: 'placed', batchId: r.batch_id, replayed: r.replayed };
  }
  if (r.code === 'waiting' && typeof r.reason === 'string' && WAITING.includes(r.reason)) return { code: 'waiting', reason: r.reason };
  if (r.code === 'refused' && typeof r.reason === 'string' && /^[a-z_]{1,40}$/.test(r.reason)) return { code: 'refused', reason: r.reason };
  if (r.code === 'unavailable') return { code: 'unavailable' };
  return null;
}

/**
 * Best effort placement of one already-paid order. The database re-verifies payment, rights, mapping, seat and
 * cut-off; this call only names the order. It never throws and never touches payment/HTTP results.
 */
export async function tryAutoPlaceOrder(service: any, orderId: unknown, signal?: AbortSignal): Promise<MentoringPlacementOutcome | null> {
  try {
    if (typeof orderId !== 'string' || !UUID_V4ISH.test(orderId) || signal?.aborted) return null;
    let query = service.rpc('mentoring_auto_place_order_v1', { p_order_id: orderId });
    if (signal && typeof query?.abortSignal === 'function') query = query.abortSignal(signal);
    const response = await query;
    if (!response || response.error !== null || !Object.hasOwn(response, 'data')) {
      console.warn('[mentoring-placement] unavailable');
      return response?.error?.code === '42501' ? { code: 'unavailable' } : null;
    }
    const outcome = parse(response.data);
    console.warn('[mentoring-placement]', outcome ? outcome.code : 'invalid');
    return outcome;
  } catch {
    console.warn('[mentoring-placement] unavailable');
    return null;
  }
}

/** For entry points that hold no service client (webhook route after the durable ACK). Lazy import. */
export async function tryAutoPlaceOrderWithServiceClient(orderId: unknown, signal?: AbortSignal): Promise<MentoringPlacementOutcome | null> {
  try {
    const { createAdminClient } = await import('@/utils/supabase/admin');
    return await tryAutoPlaceOrder(createAdminClient(), orderId, signal);
  } catch {
    console.warn('[mentoring-placement] unavailable');
    return null;
  }
}
