import 'server-only';

import { createAdminClient } from '@/utils/supabase/admin';

export const PAYMENT_INVOICE_SELECT_COLUMNS =
  'contract_version, id, order_id, user_id, program_id, merchant_order_id, merchant_code, environment, currency, amount, provider_reference, channel_code, scope_hash, order_kind, tier_type';

export interface PaymentInvoiceV1Row {
  contract_version: 1;
  id: string;
  order_id: string;
  user_id: string;
  program_id: string;
  merchant_order_id: string;
  merchant_code: string;
  environment: 'sandbox' | 'production';
  currency: 'IDR';
  amount: number;
  provider_reference: string | null;
  channel_code: string;
  scope_hash: string;
  order_kind: 'modular' | 'bundle';
  tier_type: 'junior' | 'expert' | 'complete';
}

export interface SettleInvoiceReceiptV1 {
  contract_version: 1;
  invoice_id: string;
  order_id: string;
  user_id: string;
  program_id: string;
  merchant_order_id: string;
  reference: string;
  amount: number;
  currency: 'IDR';
  merchant_code: string;
  environment: 'sandbox' | 'production';
  scope_hash: string;
  order_kind: 'modular' | 'bundle';
  tier_type: 'junior' | 'expert' | 'complete';
  payment_recorded: true;
  fulfillment_status: 'fulfilled' | 'needs_review';
  grants_complete: boolean;
  replayed: boolean;
  settlement_event_id: string;
  outbox_event_id: string;
}

export interface FulfillDuitkuOrderOptions {
  adminClient?: any;
  now?: () => Date;
}

export type FulfillDuitkuOrderResult =
  | {
      success: true;
      outcome: 'fulfilled' | 'already_paid' | 'needs_review';
      orderId: string;
      invoiceId: string;
      tierType: string;
      orderKind: 'modular' | 'bundle';
      isModular: boolean;
      paymentRecorded: true;
      grantsComplete: boolean;
      replayed: boolean;
      settlementEventId: string;
      outboxEventId: string;
      authoritativeReference: string;
      grantedVideoTier?: string;
      batchId?: string | null;
      enrolled?: boolean;
      moduleIds?: string[];
    }
  | {
      success: false;
      error: string;
      retryable: boolean;
      orderId?: string;
      invoiceId?: string;
    };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPE_HASH_REGEX = /^[0-9a-f]{64}$/i;

/**
 * Validates stored payment_invoices row against explicit Version 1 schema contract.
 */
export function validatePaymentInvoiceV1Row(
  row: unknown
): { ok: true; data: PaymentInvoiceV1Row } | { ok: false; error: string } {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return { ok: false, error: 'Invoice record must be a non-null object' };
  }

  const r = row as Record<string, unknown>;

  if (r.contract_version !== 1) {
    return { ok: false, error: 'Invoice contract_version must be integer 1' };
  }

  if (typeof r.id !== 'string' || !UUID_REGEX.test(r.id)) {
    return { ok: false, error: 'Invoice id must be a valid UUID' };
  }

  if (typeof r.order_id !== 'string' || !UUID_REGEX.test(r.order_id)) {
    return { ok: false, error: 'Invoice order_id must be a valid UUID' };
  }

  if (typeof r.user_id !== 'string' || !UUID_REGEX.test(r.user_id)) {
    return { ok: false, error: 'Invoice user_id must be a valid UUID' };
  }

  if (typeof r.program_id !== 'string' || !UUID_REGEX.test(r.program_id)) {
    return { ok: false, error: 'Invoice program_id must be a valid UUID' };
  }

  if (
    typeof r.merchant_order_id !== 'string' ||
    !r.merchant_order_id.trim() ||
    r.merchant_order_id !== r.merchant_order_id.trim() ||
    r.merchant_order_id.length > 50
  ) {
    return { ok: false, error: 'Invoice merchant_order_id must be non-empty string <= 50 chars' };
  }

  if (typeof r.merchant_code !== 'string' || !r.merchant_code.trim()) {
    return { ok: false, error: 'Invoice merchant_code must be non-empty string' };
  }

  if (r.environment !== 'sandbox' && r.environment !== 'production') {
    return { ok: false, error: 'Invoice environment must be sandbox or production' };
  }

  if (r.currency !== 'IDR') {
    return { ok: false, error: 'Invoice currency must be IDR' };
  }

  if (typeof r.amount !== 'number' || !Number.isSafeInteger(r.amount) || r.amount <= 0) {
    return { ok: false, error: 'Invoice amount must be a positive safe integer IDR amount' };
  }

  if (
    r.provider_reference !== null &&
    (typeof r.provider_reference !== 'string' || !r.provider_reference.trim())
  ) {
    return { ok: false, error: 'Invoice provider_reference must be non-empty string or null' };
  }

  if (typeof r.channel_code !== 'string' || !r.channel_code.trim()) {
    return { ok: false, error: 'Invoice channel_code must be non-empty string' };
  }

  if (typeof r.scope_hash !== 'string' || !SCOPE_HASH_REGEX.test(r.scope_hash)) {
    return { ok: false, error: 'Invoice scope_hash must be a 64-character hex string' };
  }

  if (r.order_kind !== 'modular' && r.order_kind !== 'bundle') {
    return { ok: false, error: "Invoice order_kind must be 'modular' or 'bundle'" };
  }

  if (r.order_kind === 'modular') {
    if (r.tier_type !== 'junior') {
      return { ok: false, error: "Invoice tier_type for modular order must be 'junior'" };
    }
  } else {
    if (r.tier_type !== 'expert' && r.tier_type !== 'complete') {
      return { ok: false, error: "Invoice tier_type for bundle order must be 'expert' or 'complete'" };
    }
  }

  return {
    ok: true,
    data: {
      contract_version: 1,
      id: r.id.toLowerCase(),
      order_id: r.order_id.toLowerCase(),
      user_id: r.user_id.toLowerCase(),
      program_id: r.program_id.toLowerCase(),
      merchant_order_id: r.merchant_order_id.trim(),
      merchant_code: r.merchant_code.trim(),
      environment: r.environment,
      currency: 'IDR',
      amount: r.amount,
      provider_reference: r.provider_reference ? (r.provider_reference as string).trim() : null,
      channel_code: r.channel_code.trim(),
      scope_hash: r.scope_hash.toLowerCase(),
      order_kind: r.order_kind,
      tier_type: r.tier_type as 'junior' | 'expert' | 'complete',
    },
  };
}

/**
 * Validates settle_duitku_invoice_v1 RPC receipt against strict schema contract and invoice context bindings.
 */
export function validateSettleInvoiceReceiptV1(
  data: unknown,
  invoice: PaymentInvoiceV1Row,
  authoritativeReference: string
): { ok: true; data: SettleInvoiceReceiptV1 } | { ok: false; error: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Settlement receipt must be a non-null object' };
  }

  const d = data as Record<string, unknown>;

  if (d.contract_version !== 1) {
    return { ok: false, error: 'Receipt contract_version must be integer 1' };
  }

  if (typeof d.invoice_id !== 'string' || d.invoice_id.toLowerCase() !== invoice.id) {
    return { ok: false, error: 'Receipt invoice_id mismatch' };
  }

  if (typeof d.order_id !== 'string' || d.order_id.toLowerCase() !== invoice.order_id) {
    return { ok: false, error: 'Receipt order_id mismatch' };
  }

  if (typeof d.user_id !== 'string' || d.user_id.toLowerCase() !== invoice.user_id) {
    return { ok: false, error: 'Receipt user_id mismatch' };
  }

  if (typeof d.program_id !== 'string' || d.program_id.toLowerCase() !== invoice.program_id) {
    return { ok: false, error: 'Receipt program_id mismatch' };
  }

  if (d.merchant_order_id !== invoice.merchant_order_id) {
    return { ok: false, error: 'Receipt merchant_order_id mismatch' };
  }

  if (d.reference !== authoritativeReference) {
    return { ok: false, error: 'Receipt reference does not match authoritative reference' };
  }

  if (d.amount !== invoice.amount) {
    return { ok: false, error: 'Receipt amount mismatch' };
  }

  if (d.currency !== 'IDR') {
    return { ok: false, error: 'Receipt currency mismatch' };
  }

  if (d.merchant_code !== invoice.merchant_code) {
    return { ok: false, error: 'Receipt merchant_code mismatch' };
  }

  if (d.environment !== invoice.environment) {
    return { ok: false, error: 'Receipt environment mismatch' };
  }

  if (typeof d.scope_hash !== 'string' || d.scope_hash.toLowerCase() !== invoice.scope_hash) {
    return { ok: false, error: 'Receipt scope_hash mismatch' };
  }

  if (d.order_kind !== invoice.order_kind) {
    return { ok: false, error: 'Receipt order_kind mismatch' };
  }

  if (d.tier_type !== invoice.tier_type) {
    return { ok: false, error: 'Receipt tier_type mismatch' };
  }

  if (d.payment_recorded !== true) {
    return { ok: false, error: 'Receipt payment_recorded must be literal true' };
  }

  if (typeof d.replayed !== 'boolean') {
    return { ok: false, error: 'Receipt replayed must be literal boolean' };
  }

  if (typeof d.settlement_event_id !== 'string' || !UUID_REGEX.test(d.settlement_event_id)) {
    return { ok: false, error: 'Receipt settlement_event_id must be a valid UUID' };
  }

  if (typeof d.outbox_event_id !== 'string' || !UUID_REGEX.test(d.outbox_event_id)) {
    return { ok: false, error: 'Receipt outbox_event_id must be a valid UUID' };
  }

  if (d.fulfillment_status === 'fulfilled') {
    if (d.grants_complete !== true) {
      return { ok: false, error: "Receipt grants_complete must be true when fulfillment_status is 'fulfilled'" };
    }
  } else if (d.fulfillment_status === 'needs_review') {
    if (d.grants_complete !== false) {
      return { ok: false, error: "Receipt grants_complete must be false when fulfillment_status is 'needs_review'" };
    }
  } else {
    return { ok: false, error: "Receipt fulfillment_status must be 'fulfilled' or 'needs_review'" };
  }

  return {
    ok: true,
    data: {
      contract_version: 1,
      invoice_id: invoice.id,
      order_id: invoice.order_id,
      user_id: invoice.user_id,
      program_id: invoice.program_id,
      merchant_order_id: invoice.merchant_order_id,
      reference: authoritativeReference,
      amount: invoice.amount,
      currency: 'IDR',
      merchant_code: invoice.merchant_code,
      environment: invoice.environment,
      scope_hash: invoice.scope_hash,
      order_kind: invoice.order_kind,
      tier_type: invoice.tier_type,
      payment_recorded: true,
      fulfillment_status: d.fulfillment_status,
      grants_complete: d.grants_complete,
      replayed: d.replayed,
      settlement_event_id: d.settlement_event_id.toLowerCase(),
      outbox_event_id: d.outbox_event_id.toLowerCase(),
    },
  };
}

/**
 * Extracts validated UUID module identifiers from checkout order notes or metadata string.
 * Supports patterns:
 * 1. [Modular: uuid1, uuid2, ...]
 * 2. JSON: { "moduleIds": ["uuid1", "uuid2"] }
 * Retained for legacy display/test compatibility; MUST NOT influence fulfillment.
 */
export function extractModularModuleIds(notes: string | null | undefined): string[] {
  if (!notes || typeof notes !== 'string') return [];

  const modularTagMatch = notes.match(/\[Modular:\s*([^\]]+)\]/i);
  if (modularTagMatch && modularTagMatch[1]) {
    const rawIds = modularTagMatch[1].split(',');
    const validIds: string[] = [];
    for (const raw of rawIds) {
      const trimmed = raw.trim();
      if (UUID_REGEX.test(trimmed)) {
        validIds.push(trimmed.toLowerCase());
      }
    }
    if (validIds.length > 0) {
      return [...new Set(validIds)];
    }
  }

  const trimmedNotes = notes.trim();
  if (trimmedNotes.startsWith('{') && trimmedNotes.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmedNotes);
      if (Array.isArray(parsed.moduleIds)) {
        const validIds: string[] = (parsed.moduleIds as unknown[])
          .filter((id: unknown): id is string => typeof id === 'string' && UUID_REGEX.test((id as string).trim()))
          .map((id: unknown) => (id as string).trim().toLowerCase());
        if (validIds.length > 0) {
          return [...new Set(validIds)];
        }
      }
    } catch {
      // Non-JSON format
    }
  }

  return [];
}

/**
 * Authoritatively settles a paid Duitku invoice via canonical RPC settle_duitku_invoice_v1.
 * Requires verified payment_invoices context and authoritative provider reference.
 * Zero direct table writes from JS: database owns clock, state machine, grants, and outbox.
 */
export async function fulfillDuitkuOrder(
  invoiceOrOrderId: PaymentInvoiceV1Row | string,
  authoritativeReferenceOrOptions?: string | FulfillDuitkuOrderOptions,
  options?: FulfillDuitkuOrderOptions
): Promise<FulfillDuitkuOrderResult> {
  // Disallow legacy order-only invocation without invoice context
  if (typeof invoiceOrOrderId === 'string') {
    return {
      success: false,
      error: 'Order-only fulfillment is not supported; verified payment_invoices context and authoritative reference required',
      retryable: false,
      orderId: invoiceOrOrderId,
    };
  }

  const invoiceContext = invoiceOrOrderId;
  const authoritativeReference =
    typeof authoritativeReferenceOrOptions === 'string'
      ? authoritativeReferenceOrOptions.trim()
      : '';
  const opts =
    typeof authoritativeReferenceOrOptions === 'object' && authoritativeReferenceOrOptions !== null
      ? (authoritativeReferenceOrOptions as FulfillDuitkuOrderOptions)
      : options;

  if (!authoritativeReference) {
    return {
      success: false,
      error: 'Authoritative provider reference is required',
      retryable: false,
      orderId: invoiceContext?.order_id,
      invoiceId: invoiceContext?.id,
    };
  }

  const invoiceCheck = validatePaymentInvoiceV1Row(invoiceContext);
  if (!invoiceCheck.ok) {
    return {
      success: false,
      error: 'Invalid invoice context',
      retryable: false,
      orderId: invoiceContext?.order_id,
      invoiceId: invoiceContext?.id,
    };
  }
  const validInvoice = invoiceCheck.data;

  if (validInvoice.provider_reference !== null &&
      authoritativeReference !== validInvoice.provider_reference) {
    return { success: false, error: 'Invalid provider reference binding', retryable: false };
  }

  // Exactly ONE canonical RPC call. Client initialization errors are also unavailable.

  let rpcResponse: any;
  try {
    const adminClient = opts?.adminClient ?? createAdminClient();
    rpcResponse = await adminClient.rpc('settle_duitku_invoice_v1', {
      p_invoice_id: validInvoice.id,
      p_order_id: validInvoice.order_id,
      p_merchant_order_id: validInvoice.merchant_order_id,
      p_reference: authoritativeReference,
      p_amount: validInvoice.amount,
      p_currency: validInvoice.currency,
      p_merchant_code: validInvoice.merchant_code,
      p_environment: validInvoice.environment,
      p_scope_hash: validInvoice.scope_hash,
      p_status_code: '00',
    });
  } catch {
    return {
      success: false,
      error: 'Database settlement RPC failed',
      retryable: true,
      orderId: validInvoice.order_id,
      invoiceId: validInvoice.id,
    };
  }

  // Validate error === null and exact object receipt (fail closed on data+error or missing/malformed response)
  if (
    !rpcResponse ||
    typeof rpcResponse !== 'object' ||
    rpcResponse.error !== null ||
    rpcResponse.data === null ||
    rpcResponse.data === undefined
  ) {
    return {
      success: false,
      error: 'Database settlement RPC failed',
      retryable: true,
      orderId: validInvoice.order_id,
      invoiceId: validInvoice.id,
    };
  }

  const receiptCheck = validateSettleInvoiceReceiptV1(
    rpcResponse.data,
    validInvoice,
    authoritativeReference
  );

  if (!receiptCheck.ok) {
    return {
      success: false,
      error: 'Database settlement RPC failed',
      retryable: true,
      orderId: validInvoice.order_id,
      invoiceId: validInvoice.id,
    };
  }

  const receipt = receiptCheck.data;
  const outcome: 'fulfilled' | 'already_paid' | 'needs_review' =
    receipt.fulfillment_status === 'needs_review'
      ? 'needs_review'
      : receipt.replayed ? 'already_paid' : 'fulfilled';

  return {
    success: true,
    outcome,
    orderId: receipt.order_id,
    invoiceId: receipt.invoice_id,
    tierType: receipt.tier_type,
    orderKind: receipt.order_kind,
    isModular: receipt.order_kind === 'modular',
    paymentRecorded: receipt.payment_recorded,
    grantsComplete: receipt.grants_complete,
    replayed: receipt.replayed,
    settlementEventId: receipt.settlement_event_id,
    outboxEventId: receipt.outbox_event_id,
    authoritativeReference: receipt.reference,
  };
}
