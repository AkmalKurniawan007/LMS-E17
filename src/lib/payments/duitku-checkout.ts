export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CreateGatewayCheckoutInput {
  programId: string;
  orderKind: 'modular' | 'bundle';
  tierType: 'junior' | 'expert' | 'complete';
  moduleIds: string[];
  gatewayAccountId: string;
  channelCode: string;
  requestKey: string;
}

export interface GatewayChannelDTO {
  code: string;
  type: 'va' | 'qris';
}

export interface GatewayAccountDTO {
  id: string;
  channels: GatewayChannelDTO[];
}

export type GatewayReadinessResult =
  | {
      success: true;
      ready: boolean;
      supportedOrderKinds: ['modular'];
      accounts: GatewayAccountDTO[];
    }
  | {
      success: false;
      code: string;
      error: string;
    };

export type GatewayPaymentStatus =
  | 'prepared'
  | 'pending'
  | 'unknown'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'needs_review'
  | 'not_prepared';

export type GatewayFulfillmentStatus = 'pending' | 'fulfilled' | 'needs_review';

export interface GatewayPaymentInstructions {
  paymentUrl?: string;
  vaNumber?: string;
  qrString?: string;
}

export interface GatewayPaymentItemDTO {
  moduleId: string;
  title: string;
  priceIdr: number;
}

export interface GatewayPaymentDTO {
  orderId: string;
  invoiceId: string | null;
  orderKind: 'modular' | 'bundle';
  tierType: 'junior' | 'expert' | 'complete';
  programId: string;
  programName: string;
  items: GatewayPaymentItemDTO[];
  amount: number;
  currency: 'IDR';
  orderStatus: string;
  paymentStatus: GatewayPaymentStatus;
  fulfillmentStatus: GatewayFulfillmentStatus;
  expiresAt: string | null;
  channelCode: string;
  instructions: GatewayPaymentInstructions;
}

export type CreateGatewayCheckoutResult =
  | {
      success: true;
      outcome: 'pending' | 'recorded' | 'requires_review';
      orderId: string;
      payment: GatewayPaymentDTO;
    }
  | {
      success: false;
      outcome: 'not_started' | 'rejected' | 'unknown';
      code: string;
      error: string;
      orderId?: string;
    };

export type GetGatewayPaymentResult =
  | {
      success: true;
      payment: GatewayPaymentDTO;
    }
  | {
      success: false;
      code: string;
      error: string;
    };

export type ReconcileGatewayPaymentResult =
  | {
      success: true;
      payment: GatewayPaymentDTO;
      outcome: 'fulfilled' | 'already_paid' | 'needs_review' | 'pending' | 'failed' | 'unknown';
    }
  | {
      success: false;
      code: string;
      error: string;
    };

export type CancelGatewayCheckoutResult =
  | {
      success: true;
      orderId: string;
      cancelled: boolean;
      outcome: 'cancelled' | 'requires_review';
      replayed: boolean;
      invoiceId: string | null;
    }
  | {
      success: false;
      code: string;
      error: string;
    };

const ALLOWED_INPUT_KEYS = new Set([
  'programId',
  'orderKind',
  'tierType',
  'moduleIds',
  'gatewayAccountId',
  'channelCode',
  'requestKey',
]);

export function validateCreateGatewayCheckoutInput(
  input: unknown
):
  | { ok: true; data: CreateGatewayCheckoutInput }
  | { ok: false; code: string; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, code: 'INVALID_INPUT', error: 'Input must be a non-null object' };
  }

  const raw = input as Record<string, unknown>;

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_INPUT_KEYS.has(key)) {
      return { ok: false, code: 'FORBIDDEN_FIELDS', error: `Unexpected extra authority field: ${key}` };
    }
  }

  if (raw.orderKind === 'bundle') {
    return {
      ok: false,
      code: 'UNSUPPORTED_ORDER_KIND',
      error: 'Bundle orders are not currently supported by gateway checkout',
    };
  }

  if (raw.orderKind !== 'modular') {
    return {
      ok: false,
      code: 'INVALID_ORDER_KIND',
      error: 'orderKind must be modular',
    };
  }

  if (raw.tierType !== 'junior') {
    return {
      ok: false,
      code: 'INVALID_TIER_TYPE',
      error: "tierType must be 'junior' for modular orders",
    };
  }

  if (typeof raw.programId !== 'string' || !UUID_REGEX.test(raw.programId.trim())) {
    return { ok: false, code: 'INVALID_PROGRAM_ID', error: 'programId must be a valid UUID' };
  }

  if (typeof raw.gatewayAccountId !== 'string' || !UUID_REGEX.test(raw.gatewayAccountId.trim())) {
    return { ok: false, code: 'INVALID_GATEWAY_ACCOUNT_ID', error: 'gatewayAccountId must be a valid UUID' };
  }

  if (
    typeof raw.channelCode !== 'string' ||
    !/^[A-Za-z0-9]{2,8}$/.test(raw.channelCode.trim())
  ) {
    return { ok: false, code: 'INVALID_CHANNEL_CODE', error: 'channelCode must be 2 to 8 alphanumeric characters' };
  }

  if (
    typeof raw.requestKey !== 'string' ||
    raw.requestKey.trim().length < 16 ||
    raw.requestKey.trim().length > 128
  ) {
    return {
      ok: false,
      code: 'INVALID_REQUEST_KEY',
      error: 'requestKey must be a string with trimmed length between 16 and 128 characters',
    };
  }

  if (!Array.isArray(raw.moduleIds) || raw.moduleIds.length < 1 || raw.moduleIds.length > 50) {
    return {
      ok: false,
      code: 'INVALID_MODULES',
      error: 'moduleIds must be a non-empty array with at most 50 items',
    };
  }

  const moduleIds: string[] = [];
  const seen = new Set<string>();
  for (const mId of raw.moduleIds) {
    if (typeof mId !== 'string' || !UUID_REGEX.test(mId.trim())) {
      return { ok: false, code: 'INVALID_MODULE_ID', error: 'Each moduleId must be a valid UUID string' };
    }
    const normalized = mId.trim().toLowerCase();
    if (seen.has(normalized)) {
      return { ok: false, code: 'DUPLICATE_MODULE_SELECTION', error: 'Duplicate moduleIds are rejected' };
    }
    seen.add(normalized);
    moduleIds.push(normalized);
  }

  return {
    ok: true,
    data: {
      programId: raw.programId.trim().toLowerCase(),
      orderKind: 'modular',
      tierType: 'junior',
      moduleIds,
      gatewayAccountId: raw.gatewayAccountId.trim().toLowerCase(),
      channelCode: raw.channelCode.trim().toUpperCase(),
      requestKey: raw.requestKey.trim(),
    },
  };
}
