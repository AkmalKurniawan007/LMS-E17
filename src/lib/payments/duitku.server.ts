import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

export type DuitkuEnvironment = 'sandbox' | 'production';
export type DuitkuChannelType = 'qris' | 'va';

export const DUITKU_SANDBOX_ORIGIN = 'https://sandbox.duitku.com';
export const DUITKU_PRODUCTION_ORIGIN = 'https://passport.duitku.com';

export const DUITKU_ENDPOINTS = {
  sandbox: {
    inquiry: `${DUITKU_SANDBOX_ORIGIN}/webapi/api/merchant/v2/inquiry`,
    transactionStatus: `${DUITKU_SANDBOX_ORIGIN}/webapi/api/merchant/transactionStatus`,
    getPaymentMethod: `${DUITKU_SANDBOX_ORIGIN}/webapi/api/merchant/paymentmethod/getpaymentmethod`,
  },
  production: {
    inquiry: `${DUITKU_PRODUCTION_ORIGIN}/webapi/api/merchant/v2/inquiry`,
    transactionStatus: `${DUITKU_PRODUCTION_ORIGIN}/webapi/api/merchant/transactionStatus`,
    getPaymentMethod: `${DUITKU_PRODUCTION_ORIGIN}/webapi/api/merchant/paymentmethod/getpaymentmethod`,
  },
} as const;

export type DuitkuEndpoints = (typeof DUITKU_ENDPOINTS)[DuitkuEnvironment];

export const DEFAULT_DUITKU_TIMEOUT_MS = 10000;
export const MAX_CALLBACK_BODY_BYTES = 16384;

/**
 * Standard known VA payment codes documented by Duitku.
 */
export const KNOWN_VA_CODES = Object.freeze([
  'BC', // BCA Virtual Account
  'M2', // Mandiri Virtual Account
  'VA', // Maybank Virtual Account
  'I1', // BNI Virtual Account
  'B1', // CIMB Niaga Virtual Account
  'BT', // Permata Bank Virtual Account
  'A1', // ATM Bersama
  'AG', // Bank Artha Graha
  'NC', // Bank Neo Commerce / BNC
  'BR', // BRIVA
  'S1', // Bank Sahabat Sampoerna
  'DM', // Danamon Virtual Account
  'BV', // BSI Virtual Account
]);

/**
 * Standard known QRIS payment codes documented by Duitku.
 */
export const KNOWN_QRIS_CODES = Object.freeze([
  'SP', // ShopeePay QRIS
  'NQ', // Nobu QRIS
  'SQ', // Nusapay QRIS
]);

export interface DuitkuAdapterConfig {
  merchantCode: string;
  apiKey: string;
  environment?: DuitkuEnvironment;
  allowProduction?: boolean;
  callbackUrl: string;
  returnUrl: string;
  expiryPeriodMinutes?: number;
  allowedChannels: Record<string, DuitkuChannelType>;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface ItemDetail {
  name: string;
  price: number;
  quantity: number;
}

export interface CreateInvoiceInput {
  merchantOrderId: string;
  paymentAmount: number;
  paymentMethod: string;
  productDetails: string;
  email: string;
  customerVaName: string;
  phoneNumber?: string;
  additionalParam?: string;
  merchantUserInfo?: string;
  expiryPeriodMinutes?: number;
  itemDetails?: ItemDetail[];
}

export type CreateInvoiceResult =
  | {
      success: true;
      statusCode: '00';
      statusMessage: string;
      merchantCode: string;
      merchantOrderId: string;
      reference: string;
      amount: number;
      paymentMethod: string;
      channelType: DuitkuChannelType;
      vaNumber?: string;
      qrString?: string;
      paymentUrl?: string;
      rawResponse: {
        statusCode: string;
        statusMessage: string;
        reference: string;
        paymentUrl?: string;
        vaNumber?: string;
        qrString?: string;
        amount: string;
      };
    }
  | {
      success: false;
      errorType:
        | 'CONFIG_ERROR'
        | 'VALIDATION_ERROR'
        | 'DISALLOWED_CHANNEL'
        | 'PROVIDER_ERROR'
        | 'NETWORK_ERROR'
        | 'AMBIGUOUS_ERROR';
      errorMessage: string;
      statusCode?: string;
      requiresReview: boolean;
    };

export interface CheckTransactionStatusInput {
  merchantOrderId: string;
  expectedReference?: string;
  expectedAmount?: number;
}

export type DuitkuTransactionStatus = 'SUCCESS' | 'PENDING' | 'CANCELED' | 'UNKNOWN';

export type CheckTransactionStatusResult =
  | {
      success: true;
      statusCode: string;
      statusMessage: string;
      status: DuitkuTransactionStatus;
      isPaid: boolean;
      merchantOrderId: string;
      reference: string;
      amount: number;
      fee?: string;
      rawResponse: {
        merchantOrderId: string;
        reference: string;
        amount: string;
        fee?: string;
        statusCode: string;
        statusMessage: string;
      };
    }
  | {
      success: false;
      errorType:
        | 'CONFIG_ERROR'
        | 'VALIDATION_ERROR'
        | 'BINDING_MISMATCH'
        | 'PROVIDER_ERROR'
        | 'NETWORK_ERROR'
        | 'AMBIGUOUS_ERROR';
      errorMessage: string;
      status: 'UNKNOWN';
      requiresReview: boolean;
    };

export interface ExpectedCallbackBindings {
  merchantOrderId: string;
  amount: number;
  reference?: string;
  paymentMethod?: string;
}

export type CallbackBodyInput = string | URLSearchParams | Record<string, string>;

export type CallbackResultStatus =
  | 'success_notification'
  | 'failed_notification'
  | 'unknown_notification';

export type VerifyCallbackResult =
  | {
      success: true;
      isValidSignature: true;
      bindingsVerified: true;
      resultCode: string;
      resultStatus: CallbackResultStatus;
      requiresStatusVerification: true;
      merchantCode: string;
      merchantOrderId: string;
      amount: number;
      reference: string;
      paymentCode: string;
      publisherOrderId?: string;
      settlementDate?: string;
      issuerCode?: string;
    }
  | {
      success: false;
      errorType:
        | 'CONFIG_ERROR'
        | 'MALFORMED_PAYLOAD'
        | 'INVALID_SIGNATURE'
        | 'BINDING_MISMATCH'
        | 'DISALLOWED_CHANNEL';
      errorMessage: string;
    };

export interface GetPaymentMethodsInput {
  amount: number;
  datetime?: string;
}

export interface DuitkuPaymentMethodFeeItem {
  paymentMethod: string;
  paymentName: string;
  paymentImage: string;
  totalFee: string;
}

export type GetPaymentMethodsResult =
  | {
      success: true;
      paymentFee: DuitkuPaymentMethodFeeItem[];
      rawResponse: unknown;
    }
  | {
      success: false;
      errorType: 'CONFIG_ERROR' | 'VALIDATION_ERROR' | 'PROVIDER_ERROR' | 'NETWORK_ERROR';
      errorMessage: string;
    };

export function sanitizeErrorMessage(msg: string, apiKey?: string): string {
  if (!apiKey || typeof msg !== 'string') return msg;
  return msg.split(apiKey).join('[REDACTED_API_KEY]');
}

export function isValidIdrAmount(amount: unknown): amount is number {
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount > 0;
}

export function parseCanonicalIdrString(amountStr: unknown): number | null {
  if (typeof amountStr !== 'string') return null;
  if (!/^[1-9]\d*$/.test(amountStr)) return null;
  const num = Number(amountStr);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

export function validateTrustedUrl(
  urlStr: unknown,
  maxLen = 255
): { ok: boolean; error?: string; url?: URL } {
  if (typeof urlStr !== 'string' || !urlStr.trim()) {
    return { ok: false, error: 'URL must be a non-empty string' };
  }
  if (urlStr.length > maxLen) {
    return { ok: false, error: `URL exceeds maximum length of ${maxLen} characters` };
  }
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { ok: false, error: 'Malformed URL' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'URL protocol must be https or http' };
  }
  if (parsed.protocol === 'http:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    return { ok: false, error: 'Public callback/return URL must use HTTPS' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URL must not contain credentials' };
  }
  return { ok: true, url: parsed };
}

export function validateProviderPaymentUrl(urlStr: string, environment: DuitkuEnvironment): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.username || parsed.password) return false;
    const expectedOrigin =
      environment === 'production' ? DUITKU_PRODUCTION_ORIGIN : DUITKU_SANDBOX_ORIGIN;
    return parsed.origin === expectedOrigin;
  } catch {
    return false;
  }
}

export function computeInquirySignature(
  merchantCode: string,
  merchantOrderId: string,
  paymentAmount: number,
  apiKey: string
): string {
  const stringToSign = `${merchantCode}${merchantOrderId}${paymentAmount}`;
  return createHmac('sha256', apiKey).update(stringToSign).digest('hex').toLowerCase();
}

export function computeCallbackSignature(
  merchantCode: string,
  amount: string | number,
  merchantOrderId: string,
  apiKey: string
): string {
  const stringToSign = `${merchantCode}${amount}${merchantOrderId}`;
  return createHmac('sha256', apiKey).update(stringToSign).digest('hex').toLowerCase();
}

export function computeStatusSignature(
  merchantCode: string,
  merchantOrderId: string,
  apiKey: string
): string {
  const stringToSign = `${merchantCode}${merchantOrderId}`;
  return createHmac('sha256', apiKey).update(stringToSign).digest('hex').toLowerCase();
}

export function safeTimingCompareHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== 64 || b.length !== 64) return false;
  if (!/^[0-9a-fA-F]{64}$/.test(a) || !/^[0-9a-fA-F]{64}$/.test(b)) return false;
  const bufA = Buffer.from(a.toLowerCase(), 'hex');
  const bufB = Buffer.from(b.toLowerCase(), 'hex');
  if (bufA.length !== 32 || bufB.length !== 32) return false;
  return timingSafeEqual(bufA, bufB);
}

function parseUrlEncodedFailClosed(rawString: string): { ok: true; data: Record<string, string> } | { ok: false; error: string } {
  if (Buffer.byteLength(rawString, 'utf8') > MAX_CALLBACK_BODY_BYTES) {
    return { ok: false, error: 'Callback body exceeds maximum allowed byte length' };
  }
  const pairs = rawString.split('&');
  const record: Record<string, string> = {};
  for (const pair of pairs) {
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
    const rawVal = eqIdx >= 0 ? pair.slice(eqIdx + 1) : '';
    let key: string;
    let val: string;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      val = decodeURIComponent(rawVal.replace(/\+/g, ' '));
    } catch {
      return { ok: false, error: 'Invalid percent-encoding in form payload' };
    }
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      return { ok: false, error: `Duplicate key detected in form body: ${key}` };
    }
    record[key] = val;
  }
  return { ok: true, data: record };
}

export function parseCallbackPayload(body: CallbackBodyInput): { ok: true; data: Record<string, string> } | { ok: false; error: string } {
  if (typeof body === 'string') {
    return parseUrlEncodedFailClosed(body);
  }
  if (body instanceof URLSearchParams) {
    const serialized = body.toString();
    if (Buffer.byteLength(serialized, 'utf8') > MAX_CALLBACK_BODY_BYTES) {
      return { ok: false, error: 'Callback body exceeds maximum allowed byte length' };
    }
    const record: Record<string, string> = {};
    for (const [key, value] of body.entries()) {
      if (Object.prototype.hasOwnProperty.call(record, key)) {
        return { ok: false, error: `Duplicate key detected in URLSearchParams: ${key}` };
      }
      record[key] = value;
    }
    return { ok: true, data: record };
  }
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    let approximateBytes = 0;
    const record: Record<string, string> = {};
    for (const [k, v] of Object.entries(body)) {
      if (typeof v !== 'string') {
        return { ok: false, error: `Callback value for key '${k}' must be a string` };
      }
      approximateBytes += Buffer.byteLength(k, 'utf8') + Buffer.byteLength(v, 'utf8');
      if (approximateBytes > MAX_CALLBACK_BODY_BYTES) {
        return { ok: false, error: 'Callback body exceeds maximum allowed byte length' };
      }
      record[k] = v;
    }
    return { ok: true, data: record };
  }
  return { ok: false, error: 'Invalid callback body type' };
}

function resolveEnvironment(config: DuitkuAdapterConfig): {
  environment: DuitkuEnvironment;
  origin: string;
  endpoints: DuitkuEndpoints;
  error?: string;
} {
  const env = config.environment ?? 'sandbox';
  if (env === 'production') {
    if (config.allowProduction !== true) {
      return {
        environment: 'production',
        origin: DUITKU_PRODUCTION_ORIGIN,
        endpoints: DUITKU_ENDPOINTS.production,
        error: 'Production environment disabled without explicit allowProduction opt-in',
      };
    }
    return {
      environment: 'production',
      origin: DUITKU_PRODUCTION_ORIGIN,
      endpoints: DUITKU_ENDPOINTS.production,
    };
  }
  if (env === 'sandbox') {
    return {
      environment: 'sandbox',
      origin: DUITKU_SANDBOX_ORIGIN,
      endpoints: DUITKU_ENDPOINTS.sandbox,
    };
  }
  return {
    environment: 'sandbox',
    origin: DUITKU_SANDBOX_ORIGIN,
    endpoints: DUITKU_ENDPOINTS.sandbox,
    error: `Invalid environment '${String(env)}'`,
  };
}

function validateConfig(config: DuitkuAdapterConfig): { ok: true } | { ok: false; error: string } {
  if (!config || typeof config !== 'object') {
    return { ok: false, error: 'Adapter configuration is required' };
  }
  if (typeof config.merchantCode !== 'string' || !config.merchantCode.trim() || config.merchantCode.length > 50) {
    return { ok: false, error: 'merchantCode must be a string between 1 and 50 characters' };
  }
  if (typeof config.apiKey !== 'string' || !config.apiKey.trim()) {
    return { ok: false, error: 'apiKey must be a non-empty string' };
  }
  if (config.timeoutMs !== undefined) {
    if (typeof config.timeoutMs !== 'number' || !Number.isSafeInteger(config.timeoutMs) || config.timeoutMs <= 0) {
      return { ok: false, error: 'timeoutMs must be a positive safe integer' };
    }
  }
  const envResolution = resolveEnvironment(config);
  if (envResolution.error) {
    return { ok: false, error: envResolution.error };
  }
  const cbValidation = validateTrustedUrl(config.callbackUrl);
  if (!cbValidation.ok) {
    return { ok: false, error: `Invalid callbackUrl: ${cbValidation.error}` };
  }
  const retValidation = validateTrustedUrl(config.returnUrl);
  if (!retValidation.ok) {
    return { ok: false, error: `Invalid returnUrl: ${retValidation.error}` };
  }
  if (!config.allowedChannels || typeof config.allowedChannels !== 'object') {
    return { ok: false, error: 'allowedChannels mapping is required' };
  }
  return { ok: true };
}

function resolveChannel(
  channelCode: string,
  allowedChannels: Record<string, DuitkuChannelType>
): { ok: true; type: DuitkuChannelType } | { ok: false; error: string } {
  if (typeof channelCode !== 'string' || !channelCode.trim()) {
    return { ok: false, error: 'Payment method code is required' };
  }
  const code = channelCode.trim().toUpperCase();
  const configuredType = allowedChannels[code];
  if (!configuredType) {
    return { ok: false, error: `Payment method '${code}' is not enabled in server channel configuration` };
  }
  if (configuredType === 'va') {
    if (!KNOWN_VA_CODES.includes(code)) {
      return { ok: false, error: `Payment method '${code}' is not a recognized Duitku Virtual Account channel` };
    }
    return { ok: true, type: 'va' };
  }
  if (configuredType === 'qris') {
    if (!KNOWN_QRIS_CODES.includes(code)) {
      return { ok: false, error: `Payment method '${code}' is not a recognized Duitku QRIS channel` };
    }
    return { ok: true, type: 'qris' };
  }
  return { ok: false, error: `Unsupported channel type '${String(configuredType)}' for code '${code}'` };
}

async function safeFetchJsonWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
  fetchFn?: typeof fetch
): Promise<
  | { ok: true; status: number; httpOk: boolean; data: unknown }
  | { ok: false; errorType: 'TIMEOUT' | 'NETWORK' | 'PARSE_ERROR'; error: Error }
> {
  const customFetch = fetchFn || fetch;
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(new Error(`Duitku HTTP request timed out after ${timeoutMs}ms`));
      const timeoutErr = new Error(`Duitku HTTP request timed out after ${timeoutMs}ms`);
      timeoutErr.name = 'TimeoutError';
      reject(timeoutErr);
    }, timeoutMs);
  });

  try {
    const fetchPromise = (async () => {
      const res = await customFetch(url, {
        ...options,
        signal: controller.signal,
        redirect: 'manual',
      });
      let data: unknown;
      try {
        data = await res.json();
      } catch {
        const err = new Error('Provider returned non-JSON response') as Error & { isParseError?: boolean };
        err.isParseError = true;
        throw err;
      }
      return {
        ok: true as const,
        status: res.status,
        httpOk: res.ok,
        data,
      };
    })();

    return await Promise.race([fetchPromise, timeoutPromise]);
  } catch (err: unknown) {
    const errorObj = err instanceof Error ? err : new Error(String(err));
    const isTimeout =
      errorObj.name === 'AbortError' ||
      errorObj.name === 'TimeoutError' ||
      errorObj.message.includes('timed out');
    const isParse = 'isParseError' in errorObj && Boolean((errorObj as unknown as { isParseError?: boolean }).isParseError);
    return {
      ok: false,
      errorType: isTimeout ? 'TIMEOUT' : isParse ? 'PARSE_ERROR' : 'NETWORK',
      error: errorObj,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function createInvoice(
  config: DuitkuAdapterConfig,
  input: CreateInvoiceInput
): Promise<CreateInvoiceResult> {
  const configCheck = validateConfig(config);
  if (!configCheck.ok) {
    return {
      success: false,
      errorType: 'CONFIG_ERROR',
      errorMessage: sanitizeErrorMessage(configCheck.error, config?.apiKey),
      requiresReview: false,
    };
  }

  if (!input || typeof input !== 'object') {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'Input payload is required',
      requiresReview: false,
    };
  }

  if (
    typeof input.merchantOrderId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,50}$/.test(input.merchantOrderId.trim())
  ) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'merchantOrderId must be 1 to 50 alphanumeric, dash, or underscore characters',
      requiresReview: false,
    };
  }
  const merchantOrderId = input.merchantOrderId.trim();

  if (!isValidIdrAmount(input.paymentAmount)) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'paymentAmount must be a positive safe integer IDR amount without decimals',
      requiresReview: false,
    };
  }
  const paymentAmount = input.paymentAmount;

  const channelRes = resolveChannel(input.paymentMethod, config.allowedChannels);
  if (!channelRes.ok) {
    return {
      success: false,
      errorType: 'DISALLOWED_CHANNEL',
      errorMessage: channelRes.error,
      requiresReview: false,
    };
  }
  const paymentMethod = input.paymentMethod.trim().toUpperCase();
  const channelType = channelRes.type;

  if (
    typeof input.productDetails !== 'string' ||
    !input.productDetails.trim() ||
    input.productDetails.length > 255
  ) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'productDetails must be between 1 and 255 characters',
      requiresReview: false,
    };
  }
  const productDetails = input.productDetails.trim();

  if (
    typeof input.email !== 'string' ||
    !input.email.includes('@') ||
    input.email.length > 255
  ) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'email must be a valid email string up to 255 characters',
      requiresReview: false,
    };
  }
  const email = input.email.trim();

  if (
    typeof input.customerVaName !== 'string' ||
    !input.customerVaName.trim() ||
    input.customerVaName.length > 20
  ) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'customerVaName is required and must not exceed 20 characters',
      requiresReview: false,
    };
  }
  const customerVaName = input.customerVaName.trim();

  let phoneNumber: string | undefined;
  if (input.phoneNumber !== undefined && input.phoneNumber !== null) {
    if (typeof input.phoneNumber !== 'string' || input.phoneNumber.length > 50) {
      return {
        success: false,
        errorType: 'VALIDATION_ERROR',
        errorMessage: 'phoneNumber must be a string up to 50 characters',
        requiresReview: false,
      };
    }
    phoneNumber = input.phoneNumber.trim();
  }

  let formattedItemDetails: ItemDetail[] | undefined;
  if (input.itemDetails !== undefined && input.itemDetails !== null) {
    if (!Array.isArray(input.itemDetails) || input.itemDetails.length === 0) {
      return {
        success: false,
        errorType: 'VALIDATION_ERROR',
        errorMessage: 'itemDetails if provided must be a non-empty array',
        requiresReview: false,
      };
    }
    let sum = 0;
    formattedItemDetails = [];
    for (const item of input.itemDetails) {
      if (
        !item ||
        typeof item.name !== 'string' ||
        !isValidIdrAmount(item.price) ||
        !Number.isSafeInteger(item.quantity) ||
        item.quantity <= 0
      ) {
        return {
          success: false,
          errorType: 'VALIDATION_ERROR',
          errorMessage: 'Each itemDetail must have a valid name, safe integer price, and positive quantity',
          requiresReview: false,
        };
      }
      sum += item.price * item.quantity;
      formattedItemDetails.push({
        name: item.name.trim(),
        price: item.price,
        quantity: item.quantity,
      });
    }
    if (sum !== paymentAmount) {
      return {
        success: false,
        errorType: 'VALIDATION_ERROR',
        errorMessage: `itemDetails sum (${sum}) does not match paymentAmount (${paymentAmount})`,
        requiresReview: false,
      };
    }
  }

  const expiryPeriod =
    input.expiryPeriodMinutes ?? config.expiryPeriodMinutes;
  if (expiryPeriod !== undefined) {
    if (!Number.isSafeInteger(expiryPeriod) || expiryPeriod <= 0 || expiryPeriod > 1440) {
      return {
        success: false,
        errorType: 'VALIDATION_ERROR',
        errorMessage: 'expiryPeriod must be an integer between 1 and 1440 minutes',
        requiresReview: false,
      };
    }
  }

  const signature = computeInquirySignature(
    config.merchantCode,
    merchantOrderId,
    paymentAmount,
    config.apiKey
  );

  const requestBody: Record<string, unknown> = {
    merchantCode: config.merchantCode,
    paymentAmount,
    paymentMethod,
    merchantOrderId,
    productDetails,
    additionalParam: input.additionalParam || '',
    merchantUserInfo: input.merchantUserInfo || '',
    customerVaName,
    email,
    phoneNumber: phoneNumber || '',
    callbackUrl: config.callbackUrl,
    returnUrl: config.returnUrl,
    signature,
  };

  if (formattedItemDetails) {
    requestBody.itemDetails = formattedItemDetails;
  }
  if (expiryPeriod !== undefined) {
    requestBody.expiryPeriod = expiryPeriod;
  }

  const env = resolveEnvironment(config);
  const timeoutMs = config.timeoutMs ?? DEFAULT_DUITKU_TIMEOUT_MS;

  const dispatch = await safeFetchJsonWithTimeout(
    env.endpoints.inquiry,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    },
    timeoutMs,
    config.fetchFn
  );

  if (!dispatch.ok) {
    return {
      success: false,
      errorType: 'AMBIGUOUS_ERROR',
      errorMessage: `HTTP dispatch failure during inquiry: ${dispatch.errorType}. Transaction status must be reviewed before retry.`,
      requiresReview: true,
    };
  }

  const parsedJson = dispatch.data;
  if (typeof parsedJson !== 'object' || parsedJson === null) {
    return {
      success: false,
      errorType: 'AMBIGUOUS_ERROR',
      errorMessage: 'Provider returned malformed JSON response envelope.',
      requiresReview: true,
    };
  }

  const data = parsedJson as Record<string, unknown>;

  if (!dispatch.httpOk) {
    const isServerError = dispatch.status >= 500;
    const rawMsg =
      typeof data.statusMessage === 'string'
        ? data.statusMessage
        : typeof data.Message === 'string'
        ? data.Message
        : 'Provider HTTP error';
    const msg = sanitizeErrorMessage(rawMsg, config.apiKey);

    return {
      success: false,
      errorType: isServerError ? 'AMBIGUOUS_ERROR' : 'PROVIDER_ERROR',
      errorMessage: `Provider rejected inquiry with HTTP ${dispatch.status}: ${msg}`,
      statusCode: typeof data.statusCode === 'string' ? data.statusCode : String(dispatch.status),
      requiresReview: isServerError,
    };
  }

  const statusCode = String(data.statusCode || '');
  const statusMessage = sanitizeErrorMessage(String(data.statusMessage || ''), config.apiKey);

  if (statusCode !== '00') {
    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: `Provider returned non-success code '${statusCode}': ${statusMessage}`,
      statusCode,
      requiresReview: false,
    };
  }

  const reference = typeof data.reference === 'string' ? data.reference.trim() : '';
  if (!reference) {
    return {
      success: false,
      errorType: 'AMBIGUOUS_ERROR',
      errorMessage: 'Provider response missing transaction reference. Inquiry state ambiguous.',
      requiresReview: true,
    };
  }

  const returnedMerchantCode = typeof data.merchantCode === 'string' ? data.merchantCode.trim() : '';
  if (!returnedMerchantCode || returnedMerchantCode !== config.merchantCode) {
    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: 'Provider inquiry missing or mismatched merchantCode',
      requiresReview: true,
    };
  }

  const returnedAmount = parseCanonicalIdrString(data.amount);
  if (returnedAmount === null || returnedAmount !== paymentAmount) {
    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: `Provider inquiry response missing or malformed amount (${data.amount}); must match requested ${paymentAmount}`,
      requiresReview: true,
    };
  }

  let paymentUrl: string | undefined;
  if (typeof data.paymentUrl === 'string' && data.paymentUrl.trim()) {
    const rawUrl = data.paymentUrl.trim();
    if (validateProviderPaymentUrl(rawUrl, env.environment)) {
      paymentUrl = rawUrl;
    }
  }

  const vaNumber = typeof data.vaNumber === 'string' && data.vaNumber.trim() ? data.vaNumber.trim() : undefined;
  const qrString = typeof data.qrString === 'string' && data.qrString.trim() ? data.qrString.trim() : undefined;

  if (channelType === 'va' && !vaNumber) {
    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: 'Provider succeeded but did not return vaNumber for Virtual Account channel.',
      requiresReview: true,
    };
  }

  if (channelType === 'qris' && !qrString && !paymentUrl) {
    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: 'Provider succeeded but did not return qrString or paymentUrl for QRIS channel.',
      requiresReview: true,
    };
  }

  return {
    success: true,
    statusCode: '00',
    statusMessage,
    merchantCode: config.merchantCode,
    merchantOrderId,
    reference,
    amount: paymentAmount,
    paymentMethod,
    channelType,
    vaNumber,
    qrString,
    paymentUrl,
    rawResponse: {
      statusCode,
      statusMessage,
      reference,
      paymentUrl,
      vaNumber,
      qrString,
      amount: String(data.amount || paymentAmount),
    },
  };
}

export function verifyCallback(
  config: DuitkuAdapterConfig,
  body: CallbackBodyInput,
  expectedBindings: ExpectedCallbackBindings
): VerifyCallbackResult {
  const configCheck = validateConfig(config);
  if (!configCheck.ok) {
    return {
      success: false,
      errorType: 'CONFIG_ERROR',
      errorMessage: sanitizeErrorMessage(configCheck.error, config?.apiKey),
    };
  }

  if (!expectedBindings || typeof expectedBindings !== 'object') {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: 'expectedBindings are required to verify callback',
    };
  }

  if (!isValidIdrAmount(expectedBindings.amount)) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: 'expectedBindings.amount must be a positive safe integer IDR amount',
    };
  }

  if (
    typeof expectedBindings.merchantOrderId !== 'string' ||
    !expectedBindings.merchantOrderId.trim()
  ) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: 'expectedBindings.merchantOrderId must be non-empty',
    };
  }

  const parsed = parseCallbackPayload(body);
  if (!parsed.ok) {
    return {
      success: false,
      errorType: 'MALFORMED_PAYLOAD',
      errorMessage: parsed.error,
    };
  }
  const payload = parsed.data;

  const merchantCode = payload.merchantCode;
  const amountStr = payload.amount;
  const merchantOrderId = payload.merchantOrderId;
  const signature = payload.signature;
  const resultCode = payload.resultCode;
  const reference = payload.reference;
  const paymentCode = payload.paymentCode;

  if (!merchantCode || !amountStr || !merchantOrderId || !signature || !resultCode || !reference) {
    return {
      success: false,
      errorType: 'MALFORMED_PAYLOAD',
      errorMessage: 'Callback payload missing required fields (merchantCode, amount, merchantOrderId, signature, resultCode, reference)',
    };
  }

  if (signature.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(signature)) {
    return {
      success: false,
      errorType: 'INVALID_SIGNATURE',
      errorMessage: 'Callback signature must be a 64-character hex SHA-256 HMAC string; MD5 or malformed signatures rejected',
    };
  }

  const expectedSignature = computeCallbackSignature(
    merchantCode,
    amountStr,
    merchantOrderId,
    config.apiKey
  );

  if (!safeTimingCompareHex(signature, expectedSignature)) {
    return {
      success: false,
      errorType: 'INVALID_SIGNATURE',
      errorMessage: 'Callback signature verification failed',
    };
  }

  if (merchantCode !== config.merchantCode) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: 'merchantCode in callback does not match configured merchantCode',
    };
  }

  if (merchantOrderId !== expectedBindings.merchantOrderId) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: 'merchantOrderId in callback does not match expected stored order ID',
    };
  }

  const parsedAmount = parseCanonicalIdrString(amountStr);
  if (parsedAmount === null || parsedAmount !== expectedBindings.amount) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: `amount in callback (${amountStr}) does not match expected stored order amount (${expectedBindings.amount})`,
    };
  }

  if (expectedBindings.reference && reference !== expectedBindings.reference) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: `reference in callback (${reference}) does not match stored invoice reference (${expectedBindings.reference})`,
    };
  }

  if (expectedBindings.paymentMethod) {
    if (!paymentCode || paymentCode !== expectedBindings.paymentMethod) {
      return {
        success: false,
        errorType: 'BINDING_MISMATCH',
        errorMessage: `paymentCode in callback ('${paymentCode || ''}') missing or does not match expected payment method ('${expectedBindings.paymentMethod}')`,
      };
    }
  }

  if (paymentCode) {
    const channelRes = resolveChannel(paymentCode, config.allowedChannels);
    if (!channelRes.ok) {
      return {
        success: false,
        errorType: 'DISALLOWED_CHANNEL',
        errorMessage: channelRes.error,
      };
    }
  }

  let resultStatus: CallbackResultStatus;
  if (resultCode === '00') {
    resultStatus = 'success_notification';
  } else if (resultCode === '01') {
    resultStatus = 'failed_notification';
  } else {
    resultStatus = 'unknown_notification';
  }

  return {
    success: true,
    isValidSignature: true,
    bindingsVerified: true,
    resultCode,
    resultStatus,
    requiresStatusVerification: true,
    merchantCode,
    merchantOrderId,
    amount: parsedAmount,
    reference,
    paymentCode: paymentCode || '',
    publisherOrderId: payload.publisherOrderId,
    settlementDate: payload.settlementDate,
    issuerCode: payload.issuerCode,
  };
}

export async function checkTransactionStatus(
  config: DuitkuAdapterConfig,
  input: CheckTransactionStatusInput
): Promise<CheckTransactionStatusResult> {
  const configCheck = validateConfig(config);
  if (!configCheck.ok) {
    return {
      success: false,
      errorType: 'CONFIG_ERROR',
      errorMessage: sanitizeErrorMessage(configCheck.error, config?.apiKey),
      status: 'UNKNOWN',
      requiresReview: false,
    };
  }

  if (!input || typeof input !== 'object') {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'Status check input is required',
      status: 'UNKNOWN',
      requiresReview: false,
    };
  }

  if (
    typeof input.merchantOrderId !== 'string' ||
    !input.merchantOrderId.trim() ||
    input.merchantOrderId.length > 50
  ) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'merchantOrderId must be non-empty and up to 50 characters',
      status: 'UNKNOWN',
      requiresReview: false,
    };
  }
  const merchantOrderId = input.merchantOrderId.trim();

  if (input.expectedAmount !== undefined && !isValidIdrAmount(input.expectedAmount)) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'expectedAmount if provided must be a positive safe integer IDR amount',
      status: 'UNKNOWN',
      requiresReview: false,
    };
  }

  const signature = computeStatusSignature(
    config.merchantCode,
    merchantOrderId,
    config.apiKey
  );

  const requestBody = {
    merchantCode: config.merchantCode,
    merchantOrderId,
    signature,
  };

  const env = resolveEnvironment(config);
  const timeoutMs = config.timeoutMs ?? DEFAULT_DUITKU_TIMEOUT_MS;

  const dispatch = await safeFetchJsonWithTimeout(
    env.endpoints.transactionStatus,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    },
    timeoutMs,
    config.fetchFn
  );

  if (!dispatch.ok) {
    return {
      success: false,
      errorType: 'NETWORK_ERROR',
      errorMessage: `Status inquiry HTTP dispatch failed: ${dispatch.errorType}`,
      status: 'UNKNOWN',
      requiresReview: true,
    };
  }

  const parsedJson = dispatch.data;
  if (typeof parsedJson !== 'object' || parsedJson === null) {
    return {
      success: false,
      errorType: 'AMBIGUOUS_ERROR',
      errorMessage: 'Provider returned invalid status response envelope',
      status: 'UNKNOWN',
      requiresReview: true,
    };
  }

  const data = parsedJson as Record<string, unknown>;

  if (!dispatch.httpOk) {
    const rawMsg =
      typeof data.statusMessage === 'string'
        ? data.statusMessage
        : typeof data.Message === 'string'
        ? data.Message
        : 'HTTP error from status API';
    const msg = sanitizeErrorMessage(rawMsg, config.apiKey);

    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: `Provider returned HTTP ${dispatch.status}: ${msg}`,
      status: 'UNKNOWN',
      requiresReview: false,
    };
  }

  const returnedOrderId = String(data.merchantOrderId || '').trim();
  const returnedRef = String(data.reference || '').trim();
  const returnedAmountStr = typeof data.amount === 'string' ? data.amount : String(data.amount || '');
  const statusCode = String(data.statusCode || '').trim();
  const statusMessage = sanitizeErrorMessage(String(data.statusMessage || '').trim(), config.apiKey);
  const fee = typeof data.fee === 'string' ? data.fee : (data.fee !== undefined ? String(data.fee) : undefined);

  if (!returnedOrderId || returnedOrderId !== merchantOrderId) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: `Provider status order ID missing or mismatch: got '${returnedOrderId}', expected '${merchantOrderId}'`,
      status: 'UNKNOWN',
      requiresReview: true,
    };
  }

  if (!returnedRef) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: 'Provider status missing reference',
      status: 'UNKNOWN',
      requiresReview: true,
    };
  }

  if (input.expectedReference && returnedRef !== input.expectedReference) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: `Provider status reference mismatch: got '${returnedRef}', expected '${input.expectedReference}'`,
      status: 'UNKNOWN',
      requiresReview: true,
    };
  }

  const parsedAmount = parseCanonicalIdrString(returnedAmountStr);
  if (parsedAmount === null) {
    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: 'Provider status missing or malformed amount',
      status: 'UNKNOWN',
      requiresReview: true,
    };
  }

  if (input.expectedAmount !== undefined && parsedAmount !== input.expectedAmount) {
    return {
      success: false,
      errorType: 'BINDING_MISMATCH',
      errorMessage: `Provider status amount mismatch: got '${returnedAmountStr}', expected '${input.expectedAmount}'`,
      status: 'UNKNOWN',
      requiresReview: true,
    };
  }

  let status: DuitkuTransactionStatus;
  let isPaid = false;

  if (statusCode === '00') {
    status = 'SUCCESS';
    isPaid = true;
  } else if (statusCode === '01') {
    status = 'PENDING';
    isPaid = false;
  } else if (statusCode === '02') {
    status = 'CANCELED';
    isPaid = false;
  } else {
    status = 'UNKNOWN';
    isPaid = false;
  }

  return {
    success: true,
    statusCode,
    statusMessage,
    status,
    isPaid,
    merchantOrderId,
    reference: returnedRef,
    amount: parsedAmount,
    fee,
    rawResponse: {
      merchantOrderId,
      reference: returnedRef,
      amount: returnedAmountStr,
      fee,
      statusCode,
      statusMessage,
    },
  };
}

export async function getPaymentMethods(
  config: DuitkuAdapterConfig,
  input: GetPaymentMethodsInput
): Promise<GetPaymentMethodsResult> {
  const configCheck = validateConfig(config);
  if (!configCheck.ok) {
    return {
      success: false,
      errorType: 'CONFIG_ERROR',
      errorMessage: sanitizeErrorMessage(configCheck.error, config?.apiKey),
    };
  }

  if (!input || !isValidIdrAmount(input.amount)) {
    return {
      success: false,
      errorType: 'VALIDATION_ERROR',
      errorMessage: 'amount must be a positive safe integer IDR amount',
    };
  }

  const datetime =
    input.datetime && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(input.datetime)
      ? input.datetime
      : new Date().toISOString().replace('T', ' ').slice(0, 19);

  const stringToSign = `${config.merchantCode}${input.amount}${datetime}`;
  const signature = createHmac('sha256', config.apiKey).update(stringToSign).digest('hex').toLowerCase();

  const requestBody = {
    merchantcode: config.merchantCode,
    amount: input.amount,
    datetime,
    signature,
  };

  const env = resolveEnvironment(config);
  const timeoutMs = config.timeoutMs ?? DEFAULT_DUITKU_TIMEOUT_MS;

  const dispatch = await safeFetchJsonWithTimeout(
    env.endpoints.getPaymentMethod,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    },
    timeoutMs,
    config.fetchFn
  );

  if (!dispatch.ok) {
    return {
      success: false,
      errorType: 'NETWORK_ERROR',
      errorMessage: `HTTP dispatch failure during getPaymentMethods: ${dispatch.errorType}`,
    };
  }

  if (!dispatch.httpOk || typeof dispatch.data !== 'object' || dispatch.data === null) {
    return {
      success: false,
      errorType: 'PROVIDER_ERROR',
      errorMessage: `getPaymentMethods returned status ${dispatch.status}`,
    };
  }

  const raw = dispatch.data as Record<string, unknown>;
  const list = Array.isArray(raw.paymentFee) ? raw.paymentFee : [];
  const fees: DuitkuPaymentMethodFeeItem[] = [];

  for (const item of list) {
    if (typeof item === 'object' && item !== null) {
      const it = item as Record<string, unknown>;
      const code = String(it.paymentMethod || '').trim().toUpperCase();
      const channelCheck = resolveChannel(code, config.allowedChannels);
      if (channelCheck.ok) {
        fees.push({
          paymentMethod: code,
          paymentName: String(it.paymentName || ''),
          paymentImage: String(it.paymentImage || ''),
          totalFee: String(it.totalFee || '0'),
        });
      }
    }
  }

  return {
    success: true,
    paymentFee: fees,
    rawResponse: dispatch.data,
  };
}
