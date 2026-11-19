'use server';

import {
  getGatewayReadiness,
  createGatewayCheckout,
  getGatewayPayment,
  reconcileGatewayPayment,
  reconcileGatewayPaymentAsAdmin,
  cancelGatewayCheckout,
} from '@/lib/payments/duitku-checkout.server';
import type {
  CreateGatewayCheckoutInput,
  CreateGatewayCheckoutResult,
  GatewayReadinessResult,
  GetGatewayPaymentResult,
  ReconcileGatewayPaymentResult,
  CancelGatewayCheckoutResult,
} from '@/lib/payments/duitku-checkout';
/**
 * Public action: assesses payment gateway readiness and eligible channels.
 * Strip internal merchant codes and credentials; reveals only public account and channel DTOs.
 */
export async function getGatewayReadinessAction(): Promise<GatewayReadinessResult> {
  return await getGatewayReadiness();
}

/**
 * Public action: creates canonical modular order checkout intent and prepares provider invoice.
 * Authenticated buyer session required. Authorizes exactly one provider invoice creation call.
 */
export async function createGatewayCheckoutAction(
  input: CreateGatewayCheckoutInput
): Promise<CreateGatewayCheckoutResult> {
  return await createGatewayCheckout(input);
}

/**
 * Public action: reads safe payment instructions and statuses for order owner.
 * Strictly read-only; never dispatches provider inquiries or mutations.
 */
export async function getGatewayPaymentAction(
  orderId: string
): Promise<GetGatewayPaymentResult> {
  return await getGatewayPayment(orderId);
}

/**
 * Public action: reconciles gateway transaction status for authenticated order buyer.
 * Directly inquiries gateway status and invokes canonical RPC settlement upon confirmed success.
 */
export async function reconcileGatewayPaymentAction(
  orderId: string
): Promise<ReconcileGatewayPaymentResult> {
  return await reconcileGatewayPayment(orderId);
}

/**
 * Admin action: reconciles gateway transaction status with canonical admin privileges.
 * Verifies caller has role 'admin' in public.users.
 */
export async function reconcileGatewayPaymentAsAdminAction(
  orderId: string
): Promise<ReconcileGatewayPaymentResult> {
  return await reconcileGatewayPaymentAsAdmin(orderId);
}

/**
 * Public action: cancels unpaid modular checkout order intent.
 * Existing invoice is safely directed to requires_review without local status mutation.
 */
export async function cancelGatewayCheckoutAction(
  orderId: string
): Promise<CancelGatewayCheckoutResult> {
  return await cancelGatewayCheckout(orderId);
}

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
