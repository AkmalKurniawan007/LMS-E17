import 'server-only';

import {
  KNOWN_VA_CODES,
  KNOWN_QRIS_CODES,
  validateTrustedUrl,
  type DuitkuAdapterConfig,
  type DuitkuChannelType,
  type DuitkuEnvironment,
} from './duitku.server';

export function getKnownChannelsMap(): Record<string, DuitkuChannelType> {
  const map: Record<string, DuitkuChannelType> = {};
  for (const va of KNOWN_VA_CODES) {
    map[va] = 'va';
  }
  for (const qris of KNOWN_QRIS_CODES) {
    map[qris] = 'qris';
  }
  return Object.freeze(map);
}

export function getDuitkuCheckoutConfig(
  customEnv?: Record<string, string | undefined>
): { ok: true; config: DuitkuAdapterConfig } | { ok: false; error: string } {
  const env = customEnv ?? process.env;
  // Task1 webhook binds the exact configured merchant/environment/key bytes.
  // Reject whitespace drift rather than silently signing with different material.
  for (const key of ['DUITKU_MERCHANT_CODE', 'DUITKU_API_KEY', 'DUITKU_ENVIRONMENT', 'DUITKU_ALLOW_PRODUCTION']) {
    const value = env[key];
    if (value !== undefined && (typeof value !== 'string' || value !== value.trim())) {
      return { ok: false, error: 'Invalid gateway configuration' };
    }
  }

  const rawMerchant = env.DUITKU_MERCHANT_CODE;
  const merchantCode = typeof rawMerchant === 'string' ? rawMerchant.trim() : '';
  if (!merchantCode || merchantCode.length > 50) {
    return {
      ok: false,
      error: 'DUITKU_MERCHANT_CODE is required and must be a non-empty string with maximum 50 characters',
    };
  }

  const rawKey = env.DUITKU_API_KEY;
  const apiKey = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!apiKey) {
    return { ok: false, error: 'DUITKU_API_KEY is required and must be a non-empty string' };
  }

  const rawEnv = env.DUITKU_ENVIRONMENT?.trim();
  if (rawEnv !== 'sandbox' && rawEnv !== 'production') {
    return {
      ok: false,
      error: "DUITKU_ENVIRONMENT must be strictly 'sandbox' or 'production'",
    };
  }
  const environment: DuitkuEnvironment = rawEnv;

  const allowProduction = env.DUITKU_ALLOW_PRODUCTION?.trim() === 'true';
  if (environment === 'production' && !allowProduction) {
    return {
      ok: false,
      error: 'Production environment disabled without explicit allowProduction opt-in',
    };
  }

  const callbackUrl = env.DUITKU_CALLBACK_URL?.trim();
  const cbRes = validateTrustedUrl(callbackUrl);
  if (!cbRes.ok || !cbRes.url) {
    return {
      ok: false,
      error: `Invalid DUITKU_CALLBACK_URL: ${cbRes.error || 'Must be a valid trusted URL'}`,
    };
  }

  const returnUrl = env.DUITKU_RETURN_URL?.trim();
  const retRes = validateTrustedUrl(returnUrl);
  if (!retRes.ok || !retRes.url) {
    return {
      ok: false,
      error: `Invalid DUITKU_RETURN_URL: ${retRes.error || 'Must be a valid trusted URL'}`,
    };
  }

  // Provider expiry is a whole number of remaining minutes. Reserve at least
  // two configured minutes so ordinary async preparation can still fit one.
  // Slow preparation may still fail closed; never extend the durable deadline.
  const rawExpiry = env.DUITKU_EXPIRY_PERIOD_MINUTES;
  if (typeof rawExpiry !== 'string' || !/^[1-9]\d*$/.test(rawExpiry)) {
    return { ok: false, error: 'DUITKU_EXPIRY_PERIOD_MINUTES must be an integer string between 2 and 1440' };
  }
  const expiryPeriodMinutes = Number(rawExpiry);
  if (!Number.isSafeInteger(expiryPeriodMinutes) || expiryPeriodMinutes < 2 || expiryPeriodMinutes > 1440) {
    return { ok: false, error: 'DUITKU_EXPIRY_PERIOD_MINUTES must be between 2 and 1440' };
  }

  return {
    ok: true,
    config: {
      merchantCode,
      apiKey,
      environment,
      allowProduction,
      callbackUrl: cbRes.url.toString(),
      returnUrl: retRes.url.toString(),
      expiryPeriodMinutes,
      allowedChannels: getKnownChannelsMap(),
    },
  };
}
