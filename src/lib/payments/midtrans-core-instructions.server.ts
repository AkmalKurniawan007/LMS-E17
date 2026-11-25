import 'server-only';

export type MidtransCoreMethod = 'qris' | 'bni_va' | 'gopay';
export type MidtransCoreInstructions =
  | { method: 'qris'; qrUrl: string }
  | { method: 'bni_va'; vaNumber: string }
  | { method: 'gopay'; qrUrl: string; appUrl: string | null };

type ExpectedCharge = {
  method: MidtransCoreMethod;
  merchantOrderId: string;
  merchantId: string;
  amount: number;
};

const transactionIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function actionUrl(value: unknown, name: string): string | null {
  if (!Array.isArray(value)) return null;
  const matches = value.map(record).filter(action => action?.name === name);
  const action = matches.length === 1 ? matches[0] : null;
  return action?.method === 'GET' && typeof action.url === 'string' ? action.url : null;
}

function gopayAppUrl(raw: string | null, amount: number): string | null {
  if (!raw || raw.length > 512 || /[\s\x00-\x1f\x7f#]/.test(raw) || ![
    'gojek://gopay/merchanttransfer?', 'https://gopay.co.id/app/merchanttransfer?',
  ].some(prefix => raw.startsWith(prefix))) return null;
  const params = new URL(raw).searchParams;
  const tref = params.get('tref');
  if (!tref || !/^[a-zA-Z0-9_-]{1,128}$/.test(tref)) return null;
  for (const [key, value] of params) {
    if (params.getAll(key).length !== 1) return null;
    if (key === 'tref' || (key === 'amount' && value === String(amount)) || (key === 'activity' && value === 'GP:RR')) continue;
    return null;
  }
  const base = raw.slice(0, raw.indexOf('?'));
  return `${base}?tref=${tref}${params.has('amount') ? `&amount=${amount}` : ''}${params.has('activity') ? '&activity=GP:RR' : ''}`;
}

export function parseStoredMidtransCoreInstructions(method: MidtransCoreMethod, amount: number, value: unknown): MidtransCoreInstructions | null {
  if (value === null) return null;
  const i = record(value);
  if (!i || i.method !== method) throw new Error('Invalid Core payment instructions');
  if (method === 'bni_va') {
    if (Object.keys(i).length !== 2 || typeof i.vaNumber !== 'string' || !/^\d{16}$/.test(i.vaNumber)) throw new Error('Invalid BNI instructions');
    return { method, vaNumber: i.vaNumber };
  }
  const prefix = `https://api.sandbox.midtrans.com/v2/${method}/`;
  if (typeof i.qrUrl !== 'string' || !i.qrUrl.startsWith(prefix) || !i.qrUrl.endsWith('/qr-code') ||
    !transactionIdPattern.test(i.qrUrl.slice(prefix.length, -'/qr-code'.length))) throw new Error('Invalid Core QR instructions');
  if (method === 'qris' && Object.keys(i).length === 2) return { method, qrUrl: i.qrUrl };
  if (method === 'gopay' && Object.keys(i).length === 3 && (i.appUrl === null ||
    (typeof i.appUrl === 'string' && gopayAppUrl(i.appUrl, amount) === i.appUrl))) return { method, qrUrl: i.qrUrl, appUrl: i.appUrl };
  throw new Error('Invalid Core payment instructions');
}

/** Call only on the authenticated Sandbox charge response; an instruction is not payment evidence. */
export function parseMidtransCoreInstructions(expected: ExpectedCharge, value: unknown): {
  transactionId: string;
  instructions: MidtransCoreInstructions;
} {
  const invalid = () => new Error('Invalid Midtrans Core receipt');
  const body = record(value);
  const { method, merchantOrderId, merchantId, amount } = expected;
  if (!body || !Number.isSafeInteger(amount) || amount <= 0 || !merchantOrderId || !merchantId ||
    body.order_id !== merchantOrderId || (body.merchant_id !== undefined && body.merchant_id !== merchantId) ||
    (body.gross_amount !== String(amount) && body.gross_amount !== `${amount}.00`) || body.currency !== 'IDR' ||
    body.status_code !== '201' || body.transaction_status !== 'pending' ||
    (body.fraud_status !== undefined && body.fraud_status !== 'accept') ||
    typeof body.transaction_id !== 'string' || !transactionIdPattern.test(body.transaction_id)) throw invalid();

  const transactionId = body.transaction_id;
  if (method === 'bni_va') {
    if (body.payment_type !== 'bank_transfer' || !Array.isArray(body.va_numbers) || body.va_numbers.length !== 1) throw invalid();
    const va = record(body.va_numbers[0]);
    if (va?.bank !== 'bni' || typeof va.va_number !== 'string' || !/^\d{16}$/.test(va.va_number)) throw invalid();
    return { transactionId, instructions: { method, vaNumber: va.va_number } };
  }

  if ((method !== 'qris' && method !== 'gopay') || body.payment_type !== method ||
    (method === 'qris' && body.acquirer !== 'gopay')) throw invalid();
  const qrUrl = `https://api.sandbox.midtrans.com/v2/${method}/${transactionId}/qr-code`;
  if (actionUrl(body.actions, 'generate-qr-code') !== qrUrl) throw invalid();
  if (method === 'qris') return { transactionId, instructions: { method, qrUrl } };
  const appUrl = gopayAppUrl(actionUrl(body.actions, 'deeplink-redirect'), amount);
  return { transactionId, instructions: { method, qrUrl, appUrl } };
}
