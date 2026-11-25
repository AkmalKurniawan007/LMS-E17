const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function parser() {
  const path = resolve(__dirname, '../src/lib/payments/midtrans-core-instructions.server.ts');
  const mod = new Module(path, module);
  mod.require = name => {
    if (name === 'server-only') return {};
    throw new Error(`Unexpected dependency: ${name}`);
  };
  mod._compile(ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, path);
  return mod.exports.parseMidtransCoreInstructions;
}

const transactionId = '00000000-0000-4000-8000-000000000001';
const qrUrl = method => `https://api.sandbox.midtrans.com/v2/${method}/${transactionId}/qr-code`;
const action = (name, url) => ({ name, method: 'GET', url });
const identity = method => ({ method, merchantOrderId: 'dummy-order', amount: 120000, merchantId: 'dummy-merchant' });
const receipt = method => ({
  order_id: 'dummy-order', gross_amount: '120000.00', currency: 'IDR', transaction_id: transactionId,
  status_code: '201', transaction_status: 'pending', fraud_status: 'accept',
  ...(method === 'bni_va' ? { payment_type: 'bank_transfer', va_numbers: [{ bank: 'bni', va_number: '0000000000001234' }] } : {
    merchant_id: 'dummy-merchant', payment_type: method, actions: [action('generate-qr-code', qrUrl(method))],
    ...(method === 'qris' ? { acquirer: 'gopay' } : {}),
  }),
});

test('projects QRIS, BNI VA, and GoPay instructions for the same pending IDR charge', () => {
  const parse = parser();
  assert.deepEqual(parse(identity('qris'), receipt('qris')), { transactionId, instructions: { method: 'qris', qrUrl: qrUrl('qris') } });
  assert.deepEqual(parse(identity('bni_va'), receipt('bni_va')), { transactionId, instructions: { method: 'bni_va', vaNumber: '0000000000001234' } });
  const payload = receipt('gopay');
  for (const link of ['gojek://gopay/merchanttransfer?tref=ref1&amount=120000&activity=GP:RR', 'https://gopay.co.id/app/merchanttransfer?tref=ref1']) {
    payload.actions = [payload.actions[0], action('deeplink-redirect', link), action('get-status', 'https://other.invalid')];
    assert.deepEqual(parse(identity('gopay'), payload), { transactionId, instructions: { method: 'gopay', qrUrl: qrUrl('gopay'), appUrl: link } });
  }
});

test('does not expose instructions on wrong order, amount, merchant, realm, method, or provider state', () => {
  const parse = parser();
  const pending = receipt('qris');
  for (const diff of [
    { order_id: 'wrong' }, { gross_amount: '120001.00' }, { gross_amount: 120000 }, { gross_amount: '120000.01' },
    { currency: 'USD' }, { currency: undefined }, { transaction_id: '../../other' }, { merchant_id: 'other' },
    { status_code: '200' }, { transaction_status: 'settlement' }, { transaction_status: 'expire' },
    { fraud_status: 'challenge' }, { payment_type: 'gopay' }, { acquirer: 'airpay' },
  ]) assert.throws(() => parse(identity('qris'), { ...pending, ...diff }), /Invalid Midtrans Core receipt/);
  assert.throws(() => parse(identity('credit_card'), pending), /Invalid Midtrans Core receipt/);
  assert.throws(() => parse(identity('qris'), null), /Invalid Midtrans Core receipt/);
});

test('rejects wrong bank, ambiguous VA, and QR URLs not bound to the sandbox transaction', () => {
  const parse = parser();
  const va = receipt('bni_va');
  for (const va_numbers of [[], [{ bank: 'bca', va_number: '0000000000001234' }], [{ bank: 'bni', va_number: 1234 }], [...va.va_numbers, ...va.va_numbers]]) {
    assert.throws(() => parse(identity('bni_va'), { ...va, va_numbers }), /Invalid Midtrans Core receipt/);
  }
  const correct = qrUrl('qris');
  for (const url of [correct.replace('api.sandbox', 'api'), correct.replace(transactionId, 'other'), correct.replace('/qris/', '/gopay/'), correct + '?next=other', correct + '#other']) {
    assert.throws(() => parse(identity('qris'), { ...receipt('qris'), actions: [action('generate-qr-code', url)] }), /Invalid Midtrans Core receipt/);
  }
  const qr = receipt('qris');
  assert.throws(() => parse(identity('qris'), { ...qr, actions: [...qr.actions, ...qr.actions] }), /Invalid Midtrans Core receipt/);
});

test('GoPay retains its verified QR but never projects arbitrary, duplicate, or conflicting app redirects', () => {
  const parse = parser();
  const pending = receipt('gopay');
  const good = action('deeplink-redirect', 'gojek://gopay/merchanttransfer?tref=real');
  for (const actions of [[], [good, good], ...[
    'javascript:alert(1)', 'https://gopay.co.id.evil.test/app/merchanttransfer?tref=real',
    'gojek://evil/merchanttransfer?tref=real', 'gojek://gopay/merchanttransfer?tref=real&amount=1',
    'gojek://gopay/merchanttransfer?tref=real&tref=other', 'gojek://gopay/merchanttransfer?tref=real&callback_url=https://evil.test/',
    'gojek://gopay/merchanttransfer?tref=real#fragment',
  ].map(url => [action('deeplink-redirect', url)])]) {
    assert.deepEqual(parse(identity('gopay'), { ...pending, actions: [...pending.actions, ...actions] }), {
      transactionId, instructions: { method: 'gopay', qrUrl: qrUrl('gopay'), appUrl: null },
    });
  }
});
