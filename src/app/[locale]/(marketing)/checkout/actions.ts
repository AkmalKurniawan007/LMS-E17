'use server';

// Thin public boundaries. Orchestration validates exact input and fresh identity on every call.
// No injected dependencies or client-supplied authority exported here.
import {
  getMidtransCheckoutQuote, startMidtransCheckout, getOwnedMidtransPayment,
  getAdminMidtransPayment, reconcileMidtransPayment, cancelMidtransCheckout,
} from '@/lib/payments/midtrans-checkout.server';
import type { MidtransSelectors, StartMidtransCheckoutInput } from '@/lib/payments/midtrans-checkout.server';
export type CreateMidtransCheckoutInput = StartMidtransCheckoutInput;
export async function getMidtransCheckoutQuoteAction(input: MidtransSelectors) {
  return await getMidtransCheckoutQuote(input);
}
export async function createMidtransCheckoutAction(input: StartMidtransCheckoutInput) {
  return await startMidtransCheckout(input);
}
export async function getOwnedMidtransPaymentAction(orderId: string) {
  return await getOwnedMidtransPayment(orderId);
}
export async function getAdminMidtransPaymentAction(orderId: string) {
  return await getAdminMidtransPayment(orderId);
}
export async function reconcileMidtransPaymentAction(orderId: string) {
  return await reconcileMidtransPayment(orderId);
}
export async function cancelMidtransCheckoutAction(orderId: string) {
  return await cancelMidtransCheckout(orderId);
}
