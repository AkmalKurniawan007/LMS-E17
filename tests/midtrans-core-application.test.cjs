'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { id, load, fixture } = require('./midtrans-task4-fixtures.cjs');
const { midtransCoreConfigIdentity } = load('src/lib/payments/midtrans-checkout-config.server.ts');
const app = load('src/lib/payments/midtrans-checkout.server.ts', {
  '@/utils/supabase/server': { createClient: async () => { throw Error('Real DB forbidden'); } },
  '@/utils/supabase/admin': { createAdminClient: () => { throw Error('Real DB forbidden'); } },
});
const { config, input, selectors } = fixture();
const order = id(8), user = id(9), invoice = id(10), now = Date.parse('2026-01-01T00:00:00Z');
const instructions = { method:'bni_va', vaNumber:'0000000000000001' };
const expected = { ...input, method:'qris' };
const qrisInstructions = {method:'qris',qrUrl:`https://api.sandbox.midtrans.com/v2/qris/${id(11)}/qr-code`};
const response = data => ({ error:null, data });
function fake(options={}) {
  const calls=[];
  const method=options.method??'qris';
  const savedInstructions=method==='qris'?qrisInstructions:instructions;
  const quote={contract_version:3, checkout_mode:'CORE', provider:'midtrans', environment:'sandbox', currency:'IDR',
    order_kind:'bundle', tier_type:'expert', module_ids:[], program_id:selectors.programId, channel_code:method,
    quote_hash:input.expectedQuoteHash, gross_amount:200000, credit_amount:0, amount:200000, ...options.quote};
  const binding={ contract_version:3, checkout_mode:'CORE', created_now:true, order_id:order, invoice_id:invoice, user_id:user,
    program_id:selectors.programId, gateway_account_id:config.gatewayAccountId, approval_id:id(15), scope_hash:'b'.repeat(64),
    config_identity:midtransCoreConfigIdentity(config), merchant_code:config.merchantId, merchant_order_id:'mt3_'+order, channel_code:method,
    amount:200000, currency:'IDR', environment:'sandbox', expires_at:new Date(now+3600000).toISOString(), ...options.binding };
  const owner={order_id:order, program_id:selectors.programId, status:'pending', amount:200000, currency:'IDR', channel_code:method, instructions:options.replayed ? savedInstructions : null};
  const session={auth:{getUser:async()=>response({user:{id:user}})},from(table){
    const q={select(){return q;},eq(){return q;},maybeSingle:async()=>response(table==='users'?{id:user,role:options.role??null}: options.anotherBuyer?null:{id:order,user_id:user})}; return q;
  },rpc:async(name,args)=>{
    calls.push([name,args]);
    if (name==='quote_midtrans_core_checkout_v3') return response(quote);
    if (name==='create_midtrans_core_intent_v3') return response({order_id:order,amount:200000,channel_code:method,is_idempotent_replay:!!options.replayed});
    if (name==='get_midtrans_core_checkout_v3') return response({...owner,...options.view});
    if (name==='admin_get_midtrans_core_history_v3') return response(options.history??null);
    throw Error('Unexpected buyer RPC: '+name);
  }};
  const service={rpc:async(name,args)=>{
    calls.push([name,args]);
    if (name==='prepare_midtrans_core_invoice_v3') return response(binding);
    if (name==='record_midtrans_core_charge_v3') {
      if (options.lostRecord) throw Error('ambiguous');
      owner.instructions=savedInstructions;
      return response(true);
    }
    throw Error('Unexpected service RPC: '+name);
  }};
  return { calls,deps:{ config:()=>config,sessionFactory:async()=>session,serviceFactory:()=>service,now:()=>now,
    charge:async(conf,b)=>{
      calls.push(['charge',b]);
      if(options.lostCharge) throw Error('ambiguous');
      return {instructions:savedInstructions,transactionId:id(11),responseDigest:'c'.repeat(64)};
    },
  }};
}
test('public Core checkout is disabled without the flag and exact backend readiness',async()=>{
  const f=fake();
  assert.deepEqual(await app.getEnabledMidtransCoreMethods(f.deps,false),[]);
  assert.equal(f.calls.length,0);
  assert.deepEqual(await app.getEnabledMidtransCoreMethods(f.deps,true),[]);
  for(const [receipt,enabled] of [[['qris','bni_va'],['qris']],[['qris','qris'],[]],[['qris','snap'],[]]]){
    const serviceFactory=()=>({rpc:async(name,args)=>{
      assert.equal(name,'list_ready_midtrans_core_methods_v3');
      assert.deepEqual(args,{p_gateway_account_id:config.gatewayAccountId,p_config_identity:midtransCoreConfigIdentity(config)});
      return response(receipt);
    }});
    assert.deepEqual(await app.getEnabledMidtransCoreMethods({...f.deps,serviceFactory},true),enabled);
  }
});
test('only QRIS is offered even when other Core channels are ready',async()=>{
  for (const [ready, want] of [[['bni_va','qris','gopay'], ['qris']], [['bni_va','gopay'], []]]) {
    const f = fake();
    const serviceFactory = () => ({rpc: async () => response(ready)});
    assert.deepEqual(await app.getEnabledMidtransCoreMethods({...f.deps, serviceFactory}, true), want);
  }
});
for (const method of ['bni_va','gopay']) test(`new Core checkout refuses ${method} before dispatch`,async()=>{
  const f = fake();
  const denied = {success:false,code:'MIDTRANS_CORE_UNAVAILABLE',error:'Metode pembayaran ini tidak tersedia. Gunakan QRIS.'};
  assert.deepEqual(await app.startMidtransCoreCheckout({...input,method}, f.deps), denied);
  assert.deepEqual(await app.getMidtransCoreCheckoutQuote({...selectors,method}, f.deps), denied);
  assert.deepEqual(f.calls, []);
});
test('Core authorizes on the server, makes one attempt, persists before disclosure and returns durable owner view',async()=>{
  const f=fake();
  const result=await app.startMidtransCoreCheckout(expected,f.deps);
  assert.equal(result.success,true);
  assert.deepEqual(result.payment,{orderId:order,programId:selectors.programId,method:'qris',amount:200000,status:'pending',instructions:qrisInstructions,expiresAt:null});
  assert.deepEqual(f.calls.map(c=>c[0]),['create_midtrans_core_intent_v3','prepare_midtrans_core_invoice_v3','charge','record_midtrans_core_charge_v3','get_midtrans_core_checkout_v3']);
  assert.equal(f.calls[0][1].p_quote_hash,input.expectedQuoteHash);
  assert.equal(f.calls[0][1].p_method,'qris');
  assert.deepEqual(f.calls[3][1],{p_invoice_id:invoice,p_scope_hash:'b'.repeat(64),p_merchant_order_id:'mt3_'+order,p_transaction_id:id(11),p_response_digest:'c'.repeat(64),p_instructions:qrisInstructions});
});
test('a verified-price response is bound to method, basket and database pricing',async()=>{
  const f=fake();
  const { method }=expected;
  assert.deepEqual(await app.getMidtransCoreCheckoutQuote({...selectors,method},f.deps),{success:true,quote:{amount:200000,creditAmount:0,quoteHash:input.expectedQuoteHash,method}});
  for(const bad of [{channel_code:'bni_va'},{amount:1},{quote_hash:'bad'},{program_id:id(99)},{config_identity:'must not be exposed'}]) {
    const f=fake({quote:bad});
    assert.equal((await app.getMidtransCoreCheckoutQuote({...selectors,method},f.deps)).success,false);
    assert.deepEqual(f.calls.map(c=>c[0]),['quote_midtrans_core_checkout_v3']);
  }
});
test('lost reply and replay never charge twice or expose instructions not saved by the original attempt',async()=>{
  for(const options of [{replayed:true},{binding:{created_now:false}},{lostCharge:true},{lostRecord:true}]) {
    const f=fake(options);
    const result=await app.startMidtransCoreCheckout(expected,f.deps);
    assert.equal(f.calls.filter(c=>c[0]==='charge').length,options.lostCharge||options.lostRecord?1:0);
    if(options.replayed) assert.deepEqual(result.payment.instructions,qrisInstructions);
    else if(options.binding) assert.equal(result.payment.instructions,null);
    else assert.deepEqual(result,{success:false,code:'MIDTRANS_CORE_CHECK_ORDER',orderId:order});
  }
});
test('buyer detail reads Core orders without preparing or charging; malformed instruction fails closed',async()=>{
  const owner=fake({replayed:true,method:'bni_va'});
  const view=await app.getOwnedMidtransCorePayment(order,owner.deps);
  assert.equal(view.success,true);assert.deepEqual(view.payment.instructions,instructions);
  assert.deepEqual(owner.calls.map(c=>c[0]),['get_midtrans_core_checkout_v3']);
  const outsider=fake({anotherBuyer:true});
  assert.equal((await app.getOwnedMidtransCorePayment(order,outsider.deps)).success,false);
  assert.equal(outsider.calls.length,0);
  const malformed=fake({replayed:true,method:'bni_va',view:{instructions:{method:'bni_va',vaNumber:'forged'}}});
  assert.equal((await app.getOwnedMidtransCorePayment(order,malformed.deps)).success,false);
});
test('Core status checks the exact owned invoice, stores the authenticated observation, then rereads',async()=>{
  const configIdentity=midtransCoreConfigIdentity(config), transactionId=id(11);
  const binding={contract_version:3,checkout_mode:'CORE',created_now:false,order_id:order,invoice_id:invoice,user_id:user,
    program_id:selectors.programId,scope_hash:'b'.repeat(64),config_identity:configIdentity,merchant_code:config.merchantId,merchant_order_id:'mt3_'+order,
    channel_code:'bni_va',amount:200000,currency:'IDR',environment:'sandbox',gateway_account_id:config.gatewayAccountId};
  const observedAt=new Date(now).toISOString(), responseDigest='c'.repeat(64);
  for(const mode of ['exact','paid','cross-order','cross-user','cross-merchant','receipt-lost','transaction-mismatch','status-contradiction','paid-contradiction']) {
    const paid = mode==='paid'||mode==='paid-contradiction';
    const f= fake({replayed:true,method:'bni_va',view:mode==='paid'?{status:'paid'}:{}});
    const deps={...f.deps,serviceFactory:()=>({rpc:async(name,args)=>{
      f.calls.push([name,args]);
      if(name==='get_midtrans_core_invoice_binding_v3') return response({transaction_id:transactionId,binding:{...binding,
        ...(mode==='cross-order'?{order_id:id(30)}:mode==='cross-user'?{user_id:id(30)}:mode==='cross-merchant'?{merchant_code:'another'}:{})}});
      if(mode==='receipt-lost') throw Error('ambiguous');
      return response({invoice_id:invoice,order_id:order,outcome:paid?'paid':mode==='status-contradiction'?'needs_review':'pending',replayed:false});
    }}),inquireCore:async(conf,b,tx)=>{
      f.calls.push(['inquire',tx]);
      assert.equal(conf,config);assert.deepEqual(b,binding);
      return {status:paid?'settlement':'pending',paymentType:'bank_transfer',transactionId:mode==='transaction-mismatch'?id(33):tx,observedAt,responseDigest};
    }};
    const result=await app.reconcileOwnedMidtransCorePayment(order,deps);
    const calls=f.calls.map(c=>c[0]);
    if(mode==='exact') {
      assert.equal(result.success,true);
      assert.deepEqual(calls,['get_midtrans_core_invoice_binding_v3','inquire','apply_midtrans_core_observation_v3','get_midtrans_core_checkout_v3']);
      assert.deepEqual(f.calls[2][1],{p_invoice_id:invoice,p_evidence:{order_id:order,scope_hash:binding.scope_hash,merchant_order_id:binding.merchant_order_id,
        merchant_code:config.merchantId,config_identity:configIdentity,amount:200000,currency:'IDR',transaction_id:transactionId,status:'pending',
        payment_type:'bank_transfer',observed_at:observedAt,response_digest:responseDigest}});
    } else if(mode==='paid') {
      assert.equal(result.success,true);
      assert.equal(result.outcome,'paid');
      assert.equal(result.payment.status,'paid');
      assert.equal(result.payment.instructions,null);
    } else {
      assert.equal(result.success,false);
      assert.equal(calls.includes('get_midtrans_core_checkout_v3'),mode.endsWith('contradiction'));
      if(mode.startsWith('cross')) assert.deepEqual(calls,['get_midtrans_core_invoice_binding_v3']);
      if(mode==='transaction-mismatch') assert.equal(calls.includes('apply_midtrans_core_observation_v3'),false);
    }
  }
  const outsider=fake({anotherBuyer:true});
  assert.equal((await app.reconcileOwnedMidtransCorePayment(order,outsider.deps)).success,false);
  assert.deepEqual(outsider.calls,[]);
});
test('Core sweep reconciles only the exact existing invoice',async()=>{
  const transactionId = id(11);
  const binding = {contract_version:3,checkout_mode:'CORE',created_now:false,order_id:order,invoice_id:invoice,user_id:user,
    program_id:selectors.programId,scope_hash:'b'.repeat(64),config_identity:midtransCoreConfigIdentity(config),merchant_code:config.merchantId,
    merchant_order_id:'mt3_'+order,channel_code:'qris',amount:200000,currency:'IDR',environment:'sandbox',gateway_account_id:config.gatewayAccountId};
  const calls = [];
  const deps = {config:()=>config,serviceFactory:()=>({rpc:async(name,args)=>{
    calls.push(name);
    if(name==='get_midtrans_core_invoice_binding_v3') {
      assert.deepEqual(args, {p_order_id:order});
      return response({transaction_id:transactionId,binding});
    }
    assert.equal(name,'apply_midtrans_core_observation_v3');
    assert.equal(args.p_invoice_id,invoice);
    return response({invoice_id:invoice,order_id:order,outcome:'paid',replayed:false});
  }}),inquireCore:async()=>{
    calls.push('inquire');
    return {status:'settlement',paymentType:'qris',transactionId,observedAt:new Date(now).toISOString(),responseDigest:'d'.repeat(64)};
  }};
  assert.deepEqual(await app.reconcileMidtransCoreInvoiceForSweep(order,'bad',deps),{ok:false});
  assert.deepEqual(await app.reconcileMidtransCoreInvoiceForSweep('bad',invoice,deps),{ok:false});
  assert.deepEqual(await app.reconcileMidtransCoreInvoiceForSweep(order+'\n',invoice,deps),{ok:false});
  assert.deepEqual(calls,[]);
  assert.deepEqual(await app.reconcileMidtransCoreInvoiceForSweep(order,id(99),deps),{ok:false});
  assert.deepEqual(calls,['get_midtrans_core_invoice_binding_v3']);
  assert.deepEqual(await app.reconcileMidtransCoreInvoiceForSweep(order,invoice,deps),{ok:true,outcome:'paid'});
  assert.deepEqual(calls.slice(1),['get_midtrans_core_invoice_binding_v3','inquire','apply_midtrans_core_observation_v3']);
});
test('a pending invoice whose charge reply was lost recovers instructions from the exact status without a new charge',async()=>{
  const f=fake({});
  const transactionId=id(11), responseDigest='d'.repeat(64);
  const binding={contract_version:3,checkout_mode:'CORE',created_now:false,order_id:order,invoice_id:invoice,user_id:user,
    program_id:selectors.programId,scope_hash:'b'.repeat(64),config_identity:midtransCoreConfigIdentity(config),merchant_code:config.merchantId,
    merchant_order_id:'mt3_'+order,channel_code:'bni_va',amount:200000,currency:'IDR',environment:'sandbox',gateway_account_id:config.gatewayAccountId};
  let recorded=false;
  const deps={...f.deps,charge:async()=>{throw Error('must not charge');},serviceFactory:()=>({rpc:async(name,args)=>{
    f.calls.push([name,args]);
    if(name==='get_midtrans_core_invoice_binding_v3') return response({transaction_id:null,binding});
    if(name==='record_midtrans_core_charge_v3'){recorded=true;return response(true);}
    throw Error('Unexpected service RPC: '+name);
  }}),inquireCore:async(conf,b,tx)=>{
    f.calls.push(['inquire',tx]);assert.equal(tx,null);
    return {status:'pending',paymentType:'bank_transfer',transactionId,observedAt:new Date(now).toISOString(),responseDigest,instructions};
  }};
  const view=fake({});
  const result=await app.reconcileOwnedMidtransCorePayment(order,{...deps,sessionFactory:async()=>{
    const s=await view.deps.sessionFactory();const rpc=s.rpc;
    return {...s,rpc:async(name,args)=>name==='get_midtrans_core_checkout_v3'?response({order_id:order,program_id:selectors.programId,status:'pending',amount:200000,currency:'IDR',channel_code:'bni_va',instructions:recorded?instructions:null}):rpc(name,args)};
  }});
  assert.equal(result.success,true);
  assert.equal(result.outcome,'pending');
  assert.deepEqual(result.payment.instructions,instructions);
  assert.deepEqual(f.calls.map(c=>c[0]),['get_midtrans_core_invoice_binding_v3','inquire','record_midtrans_core_charge_v3']);
  assert.deepEqual(f.calls[2][1],{p_invoice_id:invoice,p_scope_hash:binding.scope_hash,p_merchant_order_id:binding.merchant_order_id,
    p_transaction_id:transactionId,p_response_digest:responseDigest,p_instructions:instructions});
});
test('Core history requires a fresh admin and exposes only bound read-only accounting entries',async()=>{
  const entry={kind:'refund',delta_idr:-10000,recorded_at:'2026-11-24T14:00:00+00:00',note:null,provider_reference:'private'};
  const history={order_id:order,method:'bni_va',currency:'IDR',more:false,entries:[entry],transaction_id:'private'};
  for(const role of [null,'mentor','siswa']){
    const f=fake({role,history});assert.equal((await app.getAdminMidtransCoreHistory(order,f.deps)).success,false);assert.deepEqual(f.calls,[]);
  }
  const admin=fake({role:'admin',history});
  assert.deepEqual(await app.getAdminMidtransCoreHistory(order,admin.deps),{success:true,history:{orderId:order,method:'bni_va',more:false,
    entries:[{kind:'refund',deltaIdr:-10000,recordedAt:entry.recorded_at,note:null}]}});
  assert.deepEqual(admin.calls,[['admin_get_midtrans_core_history_v3',{p_order_id:order}]]);
  for(const bad of [{order_id:id(41)},{currency:'USD'},{entries:[{...entry,delta_idr:10000}]},{entries:[{...entry,kind:'pending'}]}]){
    const f=fake({role:'admin',history:{...history,...bad}});assert.equal((await app.getAdminMidtransCoreHistory(order,f.deps)).success,false);
  }
});
test('other buyers, forged bindings and client-supplied totals never reach charge',async()=>{
  for(const [options,incoming] of [[{anotherBuyer:true},expected],[{role:'admin'},expected],[{}, {...expected,amount:1}],
    [{binding:{user_id:id(99)}},expected],[{binding:{amount:5}},expected],[{binding:{merchant_order_id:'wrong-order'}},expected]]) {
    const f=fake(options);
    assert.equal((await app.startMidtransCoreCheckout(incoming,f.deps)).success,false);
    assert.equal(f.calls.some(c=>c[0]==='charge'),false);
  }
});
