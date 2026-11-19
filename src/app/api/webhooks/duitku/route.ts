import { NextRequest } from 'next/server';
import {
  verifyCallback,
  checkTransactionStatus,
  parseCallbackPayload,
  type DuitkuAdapterConfig,
  type DuitkuChannelType,
  type ExpectedCallbackBindings,
} from '@/lib/payments/duitku.server';
import {
  fulfillDuitkuOrder,
  validatePaymentInvoiceV1Row,
  PAYMENT_INVOICE_SELECT_COLUMNS,
  type PaymentInvoiceV1Row,
} from '@/lib/payments/duitku-fulfillment.server';
import { createAdminClient } from '@/utils/supabase/admin';

export interface DuitkuWebhookDependencies {
  config?: DuitkuAdapterConfig;
  adminClient?: any;
  checkStatusFn?: typeof checkTransactionStatus;
  fulfillOrderFn?: typeof fulfillDuitkuOrder;
}

const MAX_WEBHOOK_BODY_BYTES = 16 * 1024; // 16KB bounded payload limit

/**
 * Resolves Duitku adapter configuration from environment variables.
 * Fails closed without inventing placeholder or example.com URLs.
 */
export function getDuitkuWebhookConfig(
  overrides?: Partial<DuitkuAdapterConfig>
): DuitkuAdapterConfig {
  const allowedChannels: Record<string, DuitkuChannelType> = {
    // Virtual Accounts
    BC: 'va',
    M2: 'va',
    VA: 'va',
    I1: 'va',
    B1: 'va',
    BT: 'va',
    A1: 'va',
    AG: 'va',
    NC: 'va',
    BR: 'va',
    S1: 'va',
    DM: 'va',
    BV: 'va',
    // QRIS
    SP: 'qris',
    NQ: 'qris',
    SQ: 'qris',
  };

  return {
    merchantCode: process.env.DUITKU_MERCHANT_CODE || '',
    apiKey: process.env.DUITKU_API_KEY || '',
    // Preserve missing/invalid values: invoice/config binding must fail closed.
    environment: process.env.DUITKU_ENVIRONMENT as DuitkuAdapterConfig['environment'],
    allowProduction: process.env.DUITKU_ALLOW_PRODUCTION === 'true',
    callbackUrl: process.env.DUITKU_CALLBACK_URL || '',
    returnUrl: process.env.DUITKU_RETURN_URL || '',
    expiryPeriodMinutes: process.env.DUITKU_EXPIRY_PERIOD_MINUTES
      ? parseInt(process.env.DUITKU_EXPIRY_PERIOD_MINUTES, 10)
      : 1440,
    allowedChannels,
    ...overrides,
  };
}

/**
 * Reads request body using a bounded stream up to maxBytes to prevent memory exhaustion attacks.
 */
async function readBoundedRequestBody(
  request: Request,
  maxBytes: number = MAX_WEBHOOK_BODY_BYTES
): Promise<{ ok: true; body: string } | { ok: false; error: string; status: number }> {
  if (request.body && typeof (request.body as any).getReader === 'function') {
    const reader = (request.body as ReadableStream<Uint8Array>).getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            try {
              await reader.cancel();
            } catch {
              // Ignore cancellation error
            }
            return { ok: false, error: 'Callback payload exceeds size limit', status: 413 };
          }
          chunks.push(value);
        }
      }
    } catch {
      return { ok: false, error: 'Failed to read request body stream', status: 400 };
    }

    if (totalBytes === 0) {
      return { ok: false, error: 'Empty callback payload', status: 400 };
    }

    const totalBuffer = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      totalBuffer.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      const bodyText = new TextDecoder('utf-8', { fatal: true }).decode(totalBuffer);
      return { ok: true, body: bodyText };
    } catch {
      return { ok: false, error: 'Malformed callback payload', status: 400 };
    }
  }

  // A missing/non-stream body is not permission to perform an unbounded read.
  return { ok: false, error: 'Missing readable callback payload', status: 400 };
}

/**
 * Core processing pipeline for Duitku webhook callbacks.
 * Binds callback strictly to stored payment_invoices record and enforces direct status inquiry before settlement.
 */
export async function handleDuitkuWebhook(
  request: Request,
  deps?: DuitkuWebhookDependencies
): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  // 1. Read bounded raw body text
  const bodyReadResult = await readBoundedRequestBody(request);
  if (!bodyReadResult.ok) {
    return new Response(bodyReadResult.error, { status: bodyReadResult.status });
  }
  const rawBody = bodyReadResult.body;

  // 2. Parse payload with fail-closed duplicate parameter rejection
  const parsed = parseCallbackPayload(rawBody);
  if (!parsed.ok) {
    return new Response('Malformed payload', { status: 400 });
  }
  const payload = parsed.data;

  const merchantOrderId = payload.merchantOrderId;
  const signature = payload.signature;
  const amountStr = payload.amount;
  const resultCode = payload.resultCode;
  const reference = payload.reference;
  const paymentCode = payload.paymentCode;

  if (!merchantOrderId || !signature || !amountStr || !resultCode || !reference) {
    return new Response('Missing required callback fields', { status: 400 });
  }

  const config = deps?.config ?? getDuitkuWebhookConfig();

  // 3. Lookup stored invoice by merchant_order_id from payment_invoices
  let invoice: PaymentInvoiceV1Row;
  let adminClient: any;
  try {
    adminClient = deps?.adminClient ?? createAdminClient();
    const invoiceResponse = await adminClient
      .from('payment_invoices')
      .select(PAYMENT_INVOICE_SELECT_COLUMNS)
      .eq('merchant_order_id', merchantOrderId)
      .maybeSingle();

    if (
      !invoiceResponse || typeof invoiceResponse !== 'object' || Array.isArray(invoiceResponse) ||
      invoiceResponse.error !== null || invoiceResponse.data === undefined
    ) {
      console.error('[DUITKU_WEBHOOK] Database invoice fetch error');
      return new Response('Database error looking up invoice', { status: 500 });
    }

    if (invoiceResponse.data === null) {
      return new Response('Invoice not found', { status: 404 });
    }

    const validation = validatePaymentInvoiceV1Row(invoiceResponse.data);
    if (!validation.ok) {
      console.error('[DUITKU_WEBHOOK] Stored invoice failed contract validation');
      return new Response('Invalid invoice record', { status: 500 });
    }
    invoice = validation.data;
  } catch {
    console.error('[DUITKU_WEBHOOK] Database lookup exception');
    return new Response('Internal error looking up invoice', { status: 500 });
  }

  // 4. Bind stored invoice to current adapter configuration
  if (invoice.merchant_code !== config.merchantCode) {
    console.error('[DUITKU_WEBHOOK] Stored invoice merchant_code mismatch with config');
    return new Response('Configuration mismatch', { status: 500 });
  }

  if (invoice.environment !== config.environment) {
    console.error('[DUITKU_WEBHOOK] Stored invoice environment mismatch with config');
    return new Response('Configuration mismatch', { status: 500 });
  }

  if (!config.allowedChannels || !Object.hasOwn(config.allowedChannels, invoice.channel_code) ||
      !['va', 'qris'].includes(config.allowedChannels[invoice.channel_code])) {
    console.error('[DUITKU_WEBHOOK] Stored invoice channel_code is disallowed by config');
    return new Response('Disallowed payment channel', { status: 500 });
  }

  // 5. Verify HMAC-SHA256 signature and expected bindings
  const expectedBindings: ExpectedCallbackBindings = {
    merchantOrderId: invoice.merchant_order_id,
    amount: invoice.amount,
    ...(invoice.provider_reference ? { reference: invoice.provider_reference } : {}),
    paymentMethod: invoice.channel_code,
  };

  const verifyResult = verifyCallback(config, rawBody, expectedBindings);
  if (!verifyResult.success) {
    if (verifyResult.errorType === 'CONFIG_ERROR') {
      console.error('[DUITKU_WEBHOOK] Configuration error');
      return new Response('Server payment configuration error', { status: 500 });
    }
    return new Response('Callback verification failed', { status: 400 });
  }

  // Verify stored reference match if already known (incoming callback cannot override known stored ref)
  if (invoice.provider_reference !== null && reference !== invoice.provider_reference) {
    return new Response('Callback reference mismatch', { status: 400 });
  }

  // Verify payment channel if provided in callback
  if (paymentCode && !config.allowedChannels[paymentCode]) {
    return new Response('Disallowed payment channel', { status: 400 });
  }

  // 6. CRITICAL SECURITY MANDATE: Re-query Duitku status API directly
  // ALWAYS executed: callback signature does NOT sign resultCode, and paid marker cannot bypass reverification
  const checkStatusFn = deps?.checkStatusFn ?? checkTransactionStatus;
  let statusResult: any;
  try {
    statusResult = await checkStatusFn(config, {
      merchantOrderId: invoice.merchant_order_id,
      expectedAmount: invoice.amount,
      ...(invoice.provider_reference ? { expectedReference: invoice.provider_reference } : {}),
    });
  } catch {
    console.error('[DUITKU_WEBHOOK] Transaction status query exception');
    return new Response('Gateway status check failure', { status: 500 });
  }

  if (!statusResult || typeof statusResult !== 'object') {
    return new Response('Gateway status check failure', { status: 500 });
  }

  if (statusResult.success !== true) {
    if (
      statusResult.requiresReview ||
      statusResult.errorType === 'NETWORK_ERROR' ||
      statusResult.errorType === 'AMBIGUOUS_ERROR'
    ) {
      return new Response('Provider status check temporary error', { status: 500 });
    }
    return new Response('Provider status rejected', { status: 400 });
  }

  // Authoritative provider status must prove literal SUCCESS and statusCode 00
  if (statusResult.statusCode === '01' || statusResult.status === 'PENDING') {
    return new Response('Transaction not paid on gateway: status=PENDING, statusCode=01', { status: 400 });
  }

  if (statusResult.statusCode === '02' || statusResult.status === 'CANCELED') {
    return new Response('Transaction not paid on gateway: status=CANCELED, statusCode=02', { status: 400 });
  }

  if (
    statusResult.status !== 'SUCCESS' ||
    statusResult.statusCode !== '00' ||
    statusResult.isPaid !== true
  ) {
    return new Response('Transaction not paid on gateway', { status: 400 });
  }

  // Status API returned amount and order ID must match stored invoice
  if (statusResult.merchantOrderId !== invoice.merchant_order_id) {
    return new Response('Provider status binding mismatch', { status: 400 });
  }

  if (typeof statusResult.amount !== 'number' || statusResult.amount !== invoice.amount) {
    return new Response('Provider status binding mismatch', { status: 400 });
  }

  if (typeof statusResult.reference !== 'string' || !statusResult.reference.trim()) {
    return new Response('Provider status missing reference', { status: 400 });
  }

  // If stored reference was known, verify status reference matches
  if (invoice.provider_reference !== null && statusResult.reference !== invoice.provider_reference) {
    return new Response('Provider status reference mismatch', { status: 400 });
  }

  // If stored reference was NULL, status reference must equal callback reference to bind
  if (invoice.provider_reference === null && statusResult.reference !== reference) {
    return new Response('Provider status reference mismatch', { status: 400 });
  }

  const authoritativeReference = statusResult.reference;

  // 7. Dispatch canonical RPC settlement
  const fulfillOrderFn = deps?.fulfillOrderFn ?? fulfillDuitkuOrder;
  let fulfillmentResult: any;
  try {
    fulfillmentResult = await fulfillOrderFn(invoice, authoritativeReference, { adminClient });
  } catch {
    console.error('[DUITKU_WEBHOOK] Fulfillment execution exception');
    return new Response('Fulfillment execution failure', { status: 500 });
  }

  if (!fulfillmentResult || typeof fulfillmentResult !== 'object' || fulfillmentResult.success !== true) {
    if (fulfillmentResult?.retryable) {
      return new Response('Fulfillment execution failure', { status: 500 });
    }
    return new Response('Fulfillment rejected', { status: 400 });
  }

  // 8. Return HTTP 200 OK plain text expected by Duitku
  return new Response('OK', {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  });
}

/**
 * Next.js App Router Route Handler for Duitku webhook callback POST.
 */
export async function POST(request: NextRequest): Promise<Response> {
  return handleDuitkuWebhook(request);
}
