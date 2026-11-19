import 'server-only';
import { getMidtransCheckoutConfig, type MidtransCheckoutConfig } from './midtrans-checkout-config.server';
import { createBoundSnapTransaction, verifyRawSignature } from './midtrans-transport.server';
export { getMidtransCheckoutConfig } from './midtrans-checkout-config.server';
export { inquireMidtransTransaction, verifyMidtransNotificationSignature } from './midtrans-transport.server';

export interface MidtransConfig {
  isProduction: boolean;
  serverKey: string;
  signatureSecretKey: string;
  clientKey: string;
  snapUrl: string;
  snapJsUrl: string;
  coreApiUrl: string;
}
export interface CreateSnapTransactionInput {
  orderId: string;
  amount: number;
  customerName?: string;
  customerEmail?: string;
  itemName?: string;
  returnUrl?: string;
}
export interface SnapTransactionResult { token: string; redirect_url: string }
/** Compatibility name; strict configured Sandbox account still required. */
export function getMidtransConfig(env: Record<string, string | undefined> = process.env): MidtransConfig {
  return getMidtransCheckoutConfig(env);
}
export function createSnapTransaction(config: MidtransCheckoutConfig, request: unknown): Promise<SnapTransactionResult>;
/** @deprecated Unbound legacy creation always fails before HTTP. */
export function createSnapTransaction(input: CreateSnapTransactionInput, config?: MidtransConfig): Promise<SnapTransactionResult>;
export async function createSnapTransaction(first: MidtransCheckoutConfig | CreateSnapTransactionInput, second?: unknown): Promise<SnapTransactionResult> {
  if (!('gatewayAccountId' in first)) throw new Error('Canonical Midtrans preparation required; legacy create disabled');
  return createBoundSnapTransaction(first, second);
}
/** Raw entry signature only, never fulfillment authority. */
export function verifyMidtransNotification(body: unknown, signatureSecretKey: string = getMidtransConfig().signatureSecretKey): boolean {
  return verifyRawSignature(signatureSecretKey, body);
}
/** @deprecated Unbound inquiry fails closed. */
export async function getMidtransTransactionStatus(orderId: string, config: MidtransConfig = getMidtransConfig()): Promise<never> {
  void orderId; void config;
  throw new Error('Canonical Midtrans binding required for inquiry');
}
