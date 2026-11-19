import 'server-only';
import { inquireMidtransTransaction } from './midtrans-transport.server';
import type { MidtransCheckoutConfig } from './midtrans-checkout-config.server';
import { parseMidtransBinding, parseMidtransObservation, parseMidtransReceipt, parseMidtransSettlement, classifyMidtransObservation } from './midtrans-checkout-validation.server';

/** Explicit null error is mandatory, including when data is also returned. */
export function midtransRpcData(response: any): unknown {
  if (!response || typeof response !== 'object' || response.error !== null || !Object.hasOwn(response, 'data')) throw new Error('Midtrans durable acknowledgement unavailable');
  return response.data;
}
export function midtransConfiguredBinding(value: unknown, config: MidtransCheckoutConfig, expected: Record<string, unknown> = {}) {
  return parseMidtransBinding(value, { ...expected, gateway_account_id: config.gatewayAccountId, config_identity: config.configIdentity, merchant_code: config.merchantId, environment: 'sandbox' });
}
/** Only normalized, independently authenticated inquiry can reach canonical settlement. */
export async function reconcileMidtransInvoice(
  service: any,
  config: MidtransCheckoutConfig,
  value: unknown,
  inquire: typeof inquireMidtransTransaction = inquireMidtransTransaction,
  signal?: AbortSignal
) {
  const b = midtransConfiguredBinding(value, config);
  const assertLive = () => { if (signal?.aborted) throw new Error('Midtrans processing deadline exceeded'); };
  assertLive();
  const observation = parseMidtransObservation(await inquire(config, b), b);
  assertLive();
  const call = async (name: string, args: Record<string, unknown>) => {
    assertLive();
    let query = service.rpc(name, args);
    if (signal && typeof query?.abortSignal === 'function') query = query.abortSignal(signal);
    const data = midtransRpcData(await query); assertLive(); return data;
  };
  const ack = parseMidtransReceipt('observation_response', await call('record_midtrans_status_observation_v2', {p_invoice_id:b.invoice_id,p_observation:observation}), {invoice_id:b.invoice_id});
  if (ack.outcome !== classifyMidtransObservation(observation)) throw new Error('Midtrans observation acknowledgement mismatch');
  if (ack.outcome !== 'paid_candidate') return { outcome: ack.outcome, paymentRecorded: false };
  const settled = parseMidtransSettlement(await call('settle_midtrans_invoice_v2', {p_invoice_id:b.invoice_id,p_observation_id:ack.observation_id}), b);
  if (settled.transaction_id !== observation.transaction_id || settled.payment_recorded !== true) throw new Error('Midtrans settlement acknowledgement mismatch');
  return { outcome: settled.material_state === 'needs_review' ? 'needs_review' : 'recorded', paymentRecorded: true };
}
