'use server';

// Thin public boundaries. Orchestration validates exact input and fresh identity on every call.
// No injected dependencies or client-supplied authority exported here.
import {
  getOwnedMidtransPayment,
  getAdminMidtransPayment, getAdminMidtransCoreHistory, reconcileMidtransPayment, cancelMidtransCheckout,
  getEnabledMidtransCoreMethods, getMidtransCoreCheckoutQuote, startMidtransCoreCheckout, reconcileOwnedMidtransCorePayment,
} from '@/lib/payments/midtrans-checkout.server';
import type { MidtransCoreMethod } from '@/lib/payments/midtrans-core-instructions.server';
import type { MidtransSelectors, StartMidtransCheckoutInput } from '@/lib/payments/midtrans-checkout.server';
export type CreateMidtransCheckoutInput = StartMidtransCheckoutInput;
const unsupportedMethod = () => ({success:false as const,code:'MIDTRANS_CORE_UNAVAILABLE',error:'Metode pembayaran ini tidak tersedia. Gunakan QRIS.'});
export async function getEnabledMidtransCoreMethodsAction() {
  return await getEnabledMidtransCoreMethods();
}
export async function getMidtransCoreCheckoutQuoteAction(input: MidtransSelectors & { method: MidtransCoreMethod }) {
  if (input?.method !== 'qris') return unsupportedMethod();
  if (!(await getEnabledMidtransCoreMethods()).includes('qris')) return {success:false as const,code:'MIDTRANS_CORE_UNAVAILABLE'};
  return await getMidtransCoreCheckoutQuote(input);
}
export async function createMidtransCoreCheckoutAction(input: StartMidtransCheckoutInput & { method: MidtransCoreMethod }) {
  if (input?.method !== 'qris') return unsupportedMethod();
  if (!(await getEnabledMidtransCoreMethods()).includes('qris')) return {success:false as const,code:'MIDTRANS_CORE_UNAVAILABLE'};
  return await startMidtransCoreCheckout(input);
}
export async function reconcileOwnedMidtransCorePaymentAction(orderId: string) {
  return await reconcileOwnedMidtransCorePayment(orderId);
}
export async function getMidtransCheckoutQuoteAction(_input: MidtransSelectors) {
  return unsupportedMethod();
}
export async function createMidtransCheckoutAction(_input: StartMidtransCheckoutInput) {
  return unsupportedMethod();
}
export async function getOwnedMidtransPaymentAction(orderId: string) {
  return await getOwnedMidtransPayment(orderId);
}
export async function getAdminMidtransPaymentAction(orderId: string) {
  return await getAdminMidtransPayment(orderId);
}
export async function getAdminMidtransCoreHistoryAction(orderId: string) {
  return await getAdminMidtransCoreHistory(orderId);
}
export async function reconcileMidtransPaymentAction(orderId: string) {
  return await reconcileMidtransPayment(orderId);
}
export async function cancelMidtransCheckoutAction(orderId: string) {
  return await cancelMidtransCheckout(orderId);
}
