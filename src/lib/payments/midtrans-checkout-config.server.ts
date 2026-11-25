import 'server-only';
import { createHash } from 'node:crypto';

export interface MidtransCheckoutConfig {
  readonly environment: 'sandbox';
  readonly isProduction: false;
  readonly gatewayAccountId: string;
  readonly merchantId: string;
  readonly configIdentity: string;
  readonly serverKey: string;
  readonly signatureSecretKey: string;
  readonly clientKey: string;
  readonly snapUrl: 'https://app.sandbox.midtrans.com/snap/v1/transactions';
  readonly snapJsUrl: 'https://app.sandbox.midtrans.com/snap/snap.js';
  readonly coreApiUrl: 'https://api.sandbox.midtrans.com/v2';
}
const issued = new WeakSet<object>();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function getMidtransCheckoutConfig(env: Record<string, string | undefined> = process.env): MidtransCheckoutConfig {
  for (const flag of ['MIDTRANS_IS_PRODUCTION', 'NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION']) {
    if (env[flag] !== undefined && env[flag] !== 'false') throw new Error('Midtrans Sandbox configuration required');
  }
  function required(name: string): string {
    const value = env[name];
    if (!value || value !== value.trim() || /[\s\x00-\x1f\x7f]/.test(value) || value.length > 256) throw new Error('Invalid Midtrans configuration: ' + name);
    return value;
  }
  const serverKey = required('MIDTRANS_SERVER_KEY');
  const signatureSecretKey = required('MIDTRANS_SIGNATURE_SECRET_KEY');
  if (!/^[\x21-\x7e]{1,256}$/.test(signatureSecretKey) || /^(?:SB-)?Mid-client-/.test(signatureSecretKey)) throw new Error('Invalid Midtrans configuration: MIDTRANS_SIGNATURE_SECRET_KEY');
  const clientKey = required('NEXT_PUBLIC_MIDTRANS_CLIENT_KEY');
  // Client syntax is not proof of realm or ownership; endpoints and flags remain Sandbox-only.
  if (!serverKey.startsWith('SB-Mid-server-') || !/^(?:SB-)?Mid-client-[A-Za-z0-9_-]{1,242}$/.test(clientKey)) throw new Error('Sandbox keys required');
  if (env.MIDTRANS_CLIENT_KEY !== undefined && env.MIDTRANS_CLIENT_KEY !== clientKey) throw new Error('Conflicting Midtrans client keys');
  const merchantId = required('MIDTRANS_MERCHANT_ID');
  if (!/^[A-Za-z0-9_-]+$/.test(merchantId)) throw new Error('Invalid merchant ID');
  const gatewayAccountId = required('MIDTRANS_GATEWAY_ACCOUNT_ID');
  if (!uuid.test(gatewayAccountId)) throw new Error('Invalid gateway account ID');
  // Length-delimited JSON array avoids concatenation ambiguity. Never expose this fingerprint or keys in DTOs.
  const configIdentity = 'midtrans-sandbox-v2:' + createHash('sha256').update(JSON.stringify(['midtrans', 'sandbox', gatewayAccountId, merchantId, serverKey, clientKey])).digest('hex');
  const config: MidtransCheckoutConfig = Object.freeze({ environment: 'sandbox', isProduction: false, gatewayAccountId, merchantId, configIdentity, serverKey, signatureSecretKey, clientKey,
    snapUrl: 'https://app.sandbox.midtrans.com/snap/v1/transactions', snapJsUrl: 'https://app.sandbox.midtrans.com/snap/snap.js', coreApiUrl: 'https://api.sandbox.midtrans.com/v2' });
  issued.add(config);
  return config;
}
export function assertMidtransCheckoutConfig(config: MidtransCheckoutConfig): void {
  if (!config || !issued.has(config)) throw new Error('Trusted Midtrans Sandbox configuration required');
}

export function midtransCoreConfigIdentity(config: MidtransCheckoutConfig): string {
  assertMidtransCheckoutConfig(config);
  return 'midtrans-sandbox-core-v3:' + createHash('sha256').update(JSON.stringify([
    config.environment, config.gatewayAccountId, config.merchantId, config.serverKey, config.signatureSecretKey,
  ])).digest('hex');
}
