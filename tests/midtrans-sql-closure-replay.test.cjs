'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const raw=require('./fixtures/midtrans-enrollment-authority.json').closure;
const {load}=require('./midtrans-task4-fixtures.cjs');
const v=load('src/lib/payments/midtrans-checkout-validation.server.ts');
// Exact normalized SQL request/response bytes; no independently authored mock or timestamp rewrite.
const f=raw;
test('actual normalized SQL whole-session closure request and response pass real strict parser',()=>{
 assert.ok(Date.parse(f.request.cancelled_at)<=Date.parse(f.request.closed_at));assert.ok(Date.parse(f.request.closed_at)<Date.parse(f.request.core_observed_at));
 assert.deepEqual(v.parseMidtransReceipt('closure_request',f.request,f.binding),f.request);
 assert.deepEqual(v.parseMidtransReceipt('closure_response',f.response,f.binding),f.response);
});
test('closure chronology reversal and cancellation-only Core evidence cannot satisfy strict contract',()=>{
 assert.throws(()=>v.parseMidtransReceipt('closure_request',{...f.request,closed_at:new Date(Date.parse(f.request.core_observed_at)+1000).toISOString()},f.binding));
 assert.throws(()=>v.parseMidtransReceipt('closure_request',{...f.request,cancelled_at:new Date(Date.parse(f.request.closed_at)+1000).toISOString()},f.binding));
 for(const kind of ['core_cancel','not_found','local_ttl'])assert.throws(()=>v.parseMidtransReceipt('closure_request',{...f.request,closure_kind:kind},f.binding));
 const incomplete={...f.request};delete incomplete.token_fingerprint;assert.throws(()=>v.parseMidtransReceipt('closure_request',incomplete,f.binding));
});
