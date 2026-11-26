'use strict';
const assert = require('node:assert/strict');
const { test, beforeEach, afterEach } = require('node:test');
const { load, id } = require('./midtrans-task4-fixtures.cjs');
const configModule = load('src/lib/payments/midtrans-checkout-config.server.ts');
const transport = load('src/lib/payments/midtrans-transport.server.ts');
const credentials = {
  MIDTRANS_SERVER_KEY: 'SB-Mid-server-fake-only', MIDTRANS_SIGNATURE_SECRET_KEY: 'fake-only',
  NEXT_PUBLIC_MIDTRANS_CLIENT_KEY: 'SB-Mid-client-fake-only', MIDTRANS_MERCHANT_ID: 'fake-merchant', MIDTRANS_GATEWAY_ACCOUNT_ID: id(1),
};
const config = configModule.getMidtransCheckoutConfig(credentials);
const tx = id(100);
const nativeBinding = (channel_code, patch) => ({
  contract_version: 3, checkout_mode: 'CORE', created_now: true, invoice_id: id(2), order_id: id(3), user_id: id(4),
  program_id: id(5), approval_id: id(6), scope_hash: 'e'.repeat(64), gateway_account_id: config.gatewayAccountId,
  config_identity: configModule.midtransCoreConfigIdentity(config), merchant_code: config.merchantId, merchant_order_id: 'mt3_' + id(3),
  amount: 250000, currency: 'IDR', environment: 'sandbox', channel_code, expires_at: '2026-01-01T01:00:00.000Z', ...patch,
});
const phases = { qris: { payment_type: 'qris', qris: { acquirer: 'gopay' } }, bni_va: { payment_type: 'bank_transfer', bank_transfer: { bank: 'bni' } }, gopay: { payment_type: 'gopay' } };
const qrUrl = method => `https://api.sandbox.midtrans.com/v2/${method}/${tx}/qr-code`;
const response = (b, patch) => ({
  status_code: '201', transaction_status: 'pending', transaction_id: tx, order_id: b.merchant_order_id, gross_amount: `${b.amount}.00`, currency: 'IDR',
  payment_type: phases[b.channel_code].payment_type, merchant_id: b.merchant_code,
  ...(b.channel_code === 'bni_va' ? { va_numbers: [{ bank: 'bni', va_number: '0000000000000050' }] } : {
    acquirer: 'gopay', actions: [{ name: 'generate-qr-code', method: 'GET', url: qrUrl(b.channel_code) }],
  }), ...patch,
});
const clock = () => Date.parse('2026-01-01T00:00:00.000Z');
const original = global.fetch;
beforeEach(() => { global.fetch = () => { throw Error('Unmocked network forbidden'); }; });
afterEach(() => { global.fetch = original; });
for (const method of Object.keys(phases)) test(`${method}: exact one pinned Core charge with verified instructions and no Snap`, async () => {
  const b = nativeBinding(method);
  const calls = [];
  global.fetch = async (url, options) => { calls.push([url, options]); return Response.json(response(b), { status: 201 }); };
  const receipt = await transport.createBoundMidtransCoreCharge(config, b, undefined, clock);
  assert.equal(receipt.transactionId, tx);
  assert.equal(receipt.instructions.method, method);
  assert.match(receipt.responseDigest, /^[a-f0-9]{64}$/);
  assert.equal(calls.length, 1);
  const [[url, req]] = calls;
  assert.equal(url, 'https://api.sandbox.midtrans.com/v2/charge');
  assert.equal(req.method, 'POST');
  assert.equal(req.redirect, 'error');
  assert.equal(req.cache, 'no-store');
  assert.equal(req.headers.Authorization, 'Basic ' + Buffer.from(credentials.MIDTRANS_SERVER_KEY + ':').toString('base64'));
  assert.deepEqual(JSON.parse(req.body), {
    transaction_details: { order_id: b.merchant_order_id, gross_amount: b.amount }, ...phases[method],
    custom_expiry: { order_time: '2026-01-01 07:00:00 +0700', expiry_duration: 3600, unit: 'second' },
  });
});
test('documented QRIS charge uses HTTP 200 with a bound pending body code 201', async () => {
  const b = nativeBinding('qris');
  let calls = 0;
  global.fetch = async () => { ++calls; return Response.json(response(b), { status: 200 }); };
  const receipt = await transport.createBoundMidtransCoreCharge(config, b, undefined, clock);
  assert.deepEqual(receipt.instructions, { method: 'qris', qrUrl: qrUrl('qris') });
  assert.equal(receipt.transactionId, tx);
  assert.equal(calls, 1);
});
test('GoPay charge accepts HTTP 200 with a bound pending body and keeps the QR when the app link is not allowed',async()=>{
  const b=nativeBinding('gopay');
  global.fetch=async()=>Response.json(response(b,{actions:[{name:'generate-qr-code',method:'GET',url:qrUrl('gopay')},{name:'deeplink-redirect',method:'GET',url:'https://simulator.sandbox.midtrans.com/gopay/partner/app/payment-pin?id=x'}]}),{status:200});
  const receipt=await transport.createBoundMidtransCoreCharge(config,b,undefined,clock);
  assert.deepEqual(receipt.instructions,{method:'gopay',qrUrl:qrUrl('gopay'),appUrl:null});
});
test('BNI charge accepts the observed HTTP 200 only with a bound BNI VA body code 201', async () => {
  const b = nativeBinding('bni_va');
  let calls = 0;
  global.fetch = async () => { ++calls; return Response.json(response(b), { status: 200 }); };
  const receipt = await transport.createBoundMidtransCoreCharge(config, b, undefined, clock);
  assert.deepEqual(receipt.instructions, { method: 'bni_va', vaNumber: '0000000000000050' });
  assert.equal(receipt.transactionId, tx);
  for (const patch of [{status_code:'200'},{va_numbers:[{bank:'bca',va_number:'0000000000000050'}]}]) {
    global.fetch = async () => { ++calls; return Response.json(response(b,patch), {status:200}); };
    await assert.rejects(transport.createBoundMidtransCoreCharge(config,b,undefined,clock),/do not redispatch/);
  }
  assert.equal(calls, 3);
});
test('replay, modified config, wrong method or binding, abort and invalid expiry never dispatch', async () => {
  const b = nativeBinding('qris');
  let calls = 0;
  global.fetch = async () => { ++calls; return Response.json(response(b), { status: 201 }); };
  for (const patch of [{ created_now: false }, { contract_version: 2 }, { checkout_mode: 'SNAP' }, { environment: 'production' },
    { channel_code: 'gopay<script>' }, { currency: 'USD' }, { amount: 2.01 }, { invoice_id: id(3) },
    { merchant_code: 'wrong' }, { merchant_order_id: '../../charge' }, { scope_hash: 'invalid' },
    { gateway_account_id: id(50) }, { config_identity: 'midtrans-sandbox-core-v3:' + '0'.repeat(64) },
    { expires_at: '2025-12-31T23:00:00Z' }, { expires_at: '2026-01-01T00:04:00Z' }, { expires_at: '2026-02-30T12:00:00Z' },
    { expires_at: '2026-01-01T01:00:00.000Z#x' }, { callback_url: 'https://not-authorized.invalid' }]) {
    await assert.rejects(transport.createBoundMidtransCoreCharge(config, { ...b, ...patch }, undefined, clock));
  }
  await assert.rejects(transport.createBoundMidtransCoreCharge({ ...config }, b, undefined, clock));
  await assert.rejects(transport.createBoundMidtransCoreCharge(config, b, AbortSignal.abort(), clock));
  assert.equal(calls, 0);
});
test('Core lookup pins the transaction and method, with only the documented GoPay QR alias', async () => {
  for (const [method, reported] of [['bni_va','bank_transfer'], ['qris','qris'], ['gopay','gopay'], ['gopay','qris']]) {
    const b = nativeBinding(method, { created_now:false });
    const requests=[];
    global.fetch=async (url,req)=>{
      requests.push([url,req]);
      return Response.json(response(b,{status_code:'200',transaction_status:'settlement',payment_type:reported}));
    };
    const observed=await transport.inquireBoundMidtransCoreCharge(config,b,tx);
    assert.equal(observed.status,'settlement');
    assert.equal(observed.transactionId,tx);
    assert.equal(observed.paymentType,reported);
    assert.match(observed.responseDigest,/^[a-f0-9]{64}$/);
    assert.equal(requests.length,1);
    assert.equal(requests[0][0],`https://api.sandbox.midtrans.com/v2/${b.merchant_order_id}/status`);
    assert.equal(requests[0][1].method,'GET');
  }
});
test('Core lookup rejects cross-method, wrong reference and contradictory paid values; expiry is not inferred',async()=>{
  const b = nativeBinding('qris',{created_now:false});
  const paid = response(b,{status_code:'200',transaction_status:'settlement'});
  for(const changes of [{transaction_id:id(99)},{payment_type:'gopay'},{status_code:'201'},{gross_amount:'1.00'},
    {order_id:'different-order'},{merchant_id:'different-merchant'},{merchant_id:undefined},{currency:'USD'},{fraud_status:'challenge'}]) {
    global.fetch = async () => Response.json({...paid,...changes});
    await assert.rejects(transport.inquireBoundMidtransCoreCharge(config,b,tx));
  }
  global.fetch = async () => Response.json({...paid,status_code:'201',transaction_status:'pending'});
  assert.equal((await transport.inquireBoundMidtransCoreCharge(config,b,tx)).status,'pending');
  global.fetch = async () => Response.json({status_code:'404'},{status:404});
  await assert.rejects(transport.inquireBoundMidtransCoreCharge(config,b,tx));
});
test('after a lost charge receipt, only terminal status can bind the authenticated provider transaction',async()=>{
 const b=nativeBinding('qris',{created_now:false});
 for(const [patch,want] of [[{status_code:'200',transaction_status:'settlement'},tx],[{},tx],
  [{status_code:'200',transaction_status:'settlement',order_id:'different-order'},null],
  [{status_code:'200',transaction_status:'settlement',transaction_id:'noncanonical'},null]]){
  global.fetch=async(_url,req)=>{assert.equal(req.method,'GET');return Response.json(response(b,patch));};
  if(want) assert.equal((await transport.inquireBoundMidtransCoreCharge(config,b,null)).transactionId,want);
  else await assert.rejects(transport.inquireBoundMidtransCoreCharge(config,b,null));
 }
});
test('a lost charge receipt recovers pending instructions only from the exact authenticated status',async()=>{
  for(const method of ['bni_va','qris','gopay']){
    const b=nativeBinding(method,{created_now:false});
    const {actions,acquirer,...pending}=response(b);
    global.fetch=async(_url,req)=>{assert.equal(req.method,'GET');return Response.json(pending);};
    const observed=await transport.inquireBoundMidtransCoreCharge(config,b,null);
    assert.equal(observed.status,'pending');
    assert.equal(observed.transactionId,tx);
    assert.deepEqual(observed.instructions,method==='bni_va'?{method,vaNumber:'0000000000000050'}:method==='qris'?{method,qrUrl:qrUrl(method)}:{method,qrUrl:qrUrl(method),appUrl:null});
  }
  const b=nativeBinding('bni_va',{created_now:false});
  for(const patch of [{va_numbers:[{bank:'bni',va_number:'12'}]},{order_id:'other'},{gross_amount:'1.00'},{status_code:'200'}]){
    global.fetch=async()=>Response.json(response(b,patch));
    await assert.rejects(transport.inquireBoundMidtransCoreCharge(config,b,null));
  }
  global.fetch=async()=>Response.json(response(b));
  assert.equal((await transport.inquireBoundMidtransCoreCharge(config,b,tx)).instructions,undefined);
});
test('only an exact, itemized cumulative provider refund becomes monetary evidence',async()=>{
  const b=nativeBinding('gopay',{created_now:false});
  const items=[{refund_chargeback_id:12,refund_amount:'12500.00',refund_key:'private'}, {refund_chargeback_id:32,refund_amount:'37500.00'}];
  const refunded=response(b,{status_code:'200',transaction_status:'partial_refund',payment_type:'qris',refund_amount:'50000.00',refunds:items});
  for(const [patch,want] of [[{},[{id:12,amount:12500},{id:32,amount:37500}]],
    [{refund_amount:'49999.00'},null],[{refunds:[items[0],items[0]],refund_amount:'25000.00'},null],
    [{refunds:undefined},null],[{transaction_status:'refund'},null],[{refunds:[{...items[0],refund_amount:'0.01'}]},null],
    [{refunds:[{refund_chargeback_id:12,refund_amount:'250001.00'}],refund_amount:'250001.00'},null]]) {
    global.fetch=async()=>Response.json({...refunded,...patch});
    const observed=await transport.inquireBoundMidtransCoreCharge(config,b,tx);
    assert.deepEqual(observed.refunds??null,want);
    assert.doesNotMatch(JSON.stringify(observed),/private/);
  }
});
test('malformed or ambiguous provider outcomes never retry and do not expose the provider body', async () => {
  const b = nativeBinding('qris');
  for (const make of [
    () => Response.json(response(b, { order_id: 'wrong' }), { status: 201 }),
    () => Response.json(response(b, { transaction_status: 'settlement' }), { status: 201 }),
    () => Response.json(response(b, { status_code: '200' }), { status: 200 }),
    () => Response.json(response(b, { order_id: 'wrong' }), { status: 200 }),
    () => Response.json(response(b), { status: 403 }),
    () => Response.redirect('https://outside.invalid'),
    () => { throw Error('private diagnostic'); },
  ]) {
    let calls = 0;
    global.fetch = async () => { ++calls; return make(); };
    await assert.rejects(transport.createBoundMidtransCoreCharge(config, b, undefined, clock), { message: 'Midtrans Core charge outcome unknown; do not redispatch' });
    assert.equal(calls, 1);
  }
});
