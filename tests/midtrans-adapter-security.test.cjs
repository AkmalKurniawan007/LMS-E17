'use strict';
const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const ts=require('typescript');
const crypto=require('node:crypto');
const cache=new Map();
function load(name){
 const file=path.resolve(__dirname,'../src/lib/payments',name+'.ts');
 if(cache.has(file))return cache.get(file).exports;
 const m=new Module(file,module);m.filename=file;m.paths=module.paths;cache.set(file,m);
 m.require=(id)=> id==='server-only'?{}:id==='@/utils/supabase/admin'?{createAdminClient(){throw Error('DB forbidden');}}:id.startsWith('.')?load(path.basename(id)):require(id);
 m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);return m.exports;
}
const legacy=load('midtrans.server');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const h='a'.repeat(64);
const env={MIDTRANS_SERVER_KEY:'SB-Mid-server-dummy',MIDTRANS_SIGNATURE_SECRET_KEY:'dummy-signature-secret-distinct',NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:'SB-Mid-client-dummy',MIDTRANS_MERCHANT_ID:'dummy-merchant',MIDTRANS_GATEWAY_ACCOUNT_ID:id(1)};
const originalFetch=global.fetch;
afterEach(()=>{global.fetch=originalFetch;});
function stub(fn){let calls=[];global.fetch=async(...args)=>{calls.push(args);return fn(...args);};return calls;}
function config(){return load('midtrans-checkout-config.server').getMidtransCheckoutConfig(env);}
function validation(){return load('midtrans-checkout-validation.server');}
function quote(){return {contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',pricing_rule:'verified-package-difference-v1',user_id:id(2),program_id:id(3),program_name:'Program',order_kind:'bundle',tier_type:'expert',tier_label:'Expert',module_ids:[],items:[],gross_amount:100000,credit_amount:0,amount:100000,currency:'IDR',source:{},quote_hash:h};}
function binding(){const c=config();const q={...quote(),scope_hash:h,order_id:id(4),intent_id:id(5),gateway_account_id:c.gatewayAccountId,config_identity:c.configIdentity,activation_id:id(6)};return {contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',invoice_id:id(7),order_id:q.order_id,user_id:q.user_id,program_id:q.program_id,gateway_account_id:q.gateway_account_id,config_identity:q.config_identity,activation_id:q.activation_id,merchant_code:c.merchantId,merchant_order_id:'sandbox-order-1',amount:q.amount,currency:'IDR',scope_hash:h,expires_at:new Date(Date.now()+600000).toISOString(),settlement_event_id:id(8),outbox_event_id:id(9),quote:q};}
function prepared(){return {contract_version:2,created_now:true,binding:binding()};}
function response(data,status=200){return new Response(JSON.stringify(data),{status});}
const token='dummy-token-123';const redirect=`https://app.sandbox.midtrans.com/snap/v2/vtweb/${token}`;
function status(b,extra={}){return {status_code:'200',order_id:b.merchant_order_id,gross_amount:`${b.amount}.00`,transaction_id:'real-transaction',transaction_status:'settlement',payment_type:'bank_transfer',...extra};}
test('legacy unbound create rejects before HTTP, never rounds fractional amount',async()=>{
 const calls=stub(()=>response({token,redirect_url:redirect},201));
 await assert.rejects(legacy.createSnapTransaction({orderId:'legacy',amount:10.5},{serverKey:env.MIDTRANS_SERVER_KEY,snapUrl:'https://app.sandbox.midtrans.com/snap/v1/transactions'}));
 assert.equal(calls.length,0);
});
test('legacy production flag rejects rather than selecting production',()=>{assert.throws(()=>legacy.getMidtransConfig({...env,MIDTRANS_IS_PRODUCTION:'true'}));});
test('config pins sandbox, raw credential identity and account; ambiguous flags/whitespace/conflicts rejected',()=>{
 const c=config();assert.equal(c.environment,'sandbox');assert.match(c.configIdentity,/^midtrans-sandbox-v2:[a-f0-9]{64}$/);
 for(const patch of [{MIDTRANS_IS_PRODUCTION:'TRUE'},{NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION:'1'},{MIDTRANS_SERVER_KEY:' '+env.MIDTRANS_SERVER_KEY},{MIDTRANS_CLIENT_KEY:'conflict'},{MIDTRANS_GATEWAY_ACCOUNT_ID:'bad'},{MIDTRANS_MERCHANT_ID:''}])assert.throws(()=>load('midtrans-checkout-config.server').getMidtransCheckoutConfig({...env,...patch}));
 assert.notEqual(config().configIdentity,load('midtrans-checkout-config.server').getMidtransCheckoutConfig({...env,MIDTRANS_SERVER_KEY:env.MIDTRANS_SERVER_KEY+'changed'}).configIdentity);
});
test('money decimal parser exact, positive safe integer, no coercion/rounding',()=>{
 const {parseMidtransIdr}=validation();for(const value of ['1','100.00','9007199254740991.00'])assert.equal(parseMidtransIdr(value),Number(value));
 for(const value of ['1.01',' 1.00','1e3','9007199254740992.00',1.5,NaN,Infinity,'0','-1','1.000'])assert.throws(()=>parseMidtransIdr(value));
});
test('signature preserves raw bytes, rejects malformed types; unsigned status/fraud NOT bound',()=>{
 const c=config();const b={order_id:'order',status_code:'200',gross_amount:'100.00'};
 b.signature_key=crypto.createHash('sha512').update(b.order_id+b.status_code+b.gross_amount+c.signatureSecretKey).digest('hex');
 const verify=legacy.verifyMidtransNotificationSignature;assert.equal(verify(c,b),true);
 assert.equal(verify(c,{...b,transaction_status:'settlement',fraud_status:'accept'}),true);
 assert.equal(verify(c,{...b,transaction_status:'deny',fraud_status:'deny'}),true);
 for(const patch of [{gross_amount:'100'},{gross_amount:100},{status_code:200},{signature_key:' '+b.signature_key},{signature_key:'z'.repeat(128)}])assert.equal(verify(c,{...b,...patch}),false);
});
test('create bound once; exact deadline floor/start and pinned supported methods; no token transaction id',async()=>{
 const c=config(),p=prepared();const calls=stub(()=>response({token,redirect_url:redirect,extra:'allowed'},201));
 const r=await legacy.createSnapTransaction(c,p);assert.equal(r.token,token);assert.equal(r.transaction_id,undefined);assert.equal(calls.length,1);
 const [url,init]=calls[0];assert.equal(url,'https://app.sandbox.midtrans.com/snap/v1/transactions');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.equal(init.headers.Authorization,'Basic '+Buffer.from(c.serverKey+':').toString('base64'));
 const body=JSON.parse(init.body);assert.equal(body.transaction_details.gross_amount,p.binding.amount);assert.match(body.expiry.start_time,/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \+0700$/);assert.ok(body.expiry.duration>=5);assert.ok(body.expiry.duration<=10);assert.ok(!body.enabled_payments.includes('dana'));assert.equal(body.callbacks,undefined);
 const start=Date.parse(body.expiry.start_time.replace(' ','T').replace(' +0700','+07:00'));assert.ok(start+body.expiry.duration*60000<=Date.parse(p.binding.expires_at));
});
test('preflight rejects replay, short/long deadline, fractional amount, wrong account/config before HTTP',async()=>{
 const c=config(),p=prepared();const calls=stub(()=>{throw Error('HTTP forbidden');});
 for(const mutate of [x=>x.created_now=false,x=>x.binding.amount=1.5,x=>x.binding.gateway_account_id=id(99),x=>x.binding.config_identity='changed',x=>x.binding.expires_at=new Date(Date.now()+299000).toISOString(),x=>x.binding.expires_at=new Date(Date.now()+86401000).toISOString()]){const x=structuredClone(p);mutate(x);await assert.rejects(legacy.createSnapTransaction(c,x));}assert.equal(calls.length,0);
});
test('create malformed URL/token/status, redirect, oversized body, network loss produce unknown; no retries',async()=>{
 const c=config();for(const data of [{token,redirect_url:redirect+'#x'},{token,redirect_url:redirect+'?x=1'},{token,redirect_url:redirect.replace(token,'other')},{token,redirect_url:redirect.replace('app.sandbox','app')},{token,redirect_url:redirect.replace('https://','https://u:p@')},{token:'',redirect_url:redirect}]){const calls=stub(()=>response(data,201));await assert.rejects(legacy.createSnapTransaction(c,prepared()),/unknown/i);assert.equal(calls.length,1);}
 for(const fn of [()=>response({},200),()=>new Response(null,{status:302,headers:{Location:'https://evil.test'}}),()=>new Response('x'.repeat(65537),{status:201}),()=>{throw Error('lost');}]){const calls=stub(fn);await assert.rejects(legacy.createSnapTransaction(c,prepared()),/unknown/i);assert.equal(calls.length,1);}
});
test('transport deadline bounds fetch AND stalled body (mock timers)',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});const c=config();
 for(const fn of [()=>new Promise(()=>{}),()=>new Response(new ReadableStream({start(){},cancel(){}}),{status:201})]){stub(fn);const promise=legacy.createSnapTransaction(c,prepared());await Promise.resolve();await Promise.resolve();const rejected=assert.rejects(promise,/unknown/i);t.mock.timers.tick(5001);await rejected;}
 t.mock.timers.reset();
});
test('inquiry binds order amount account currency merchant, tolerates external extra fields and documented omissions',async()=>{
 const c=config(),b=binding();stub(()=>response(status(b,{customer_details:{private:'hidden'}})));const obs=await legacy.inquireMidtransTransaction(c,b);assert.equal(obs.transaction_status,'settlement');assert.equal(obs.merchant_code,c.merchantId);assert.equal(obs.transaction_id,'real-transaction');assert.equal(obs.customer_details,undefined);assert.match(obs.response_digest,/^[a-f0-9]{64}$/);
 for(const patch of [{order_id:'other'},{gross_amount:'1.01'},{gross_amount:'999.00'},{currency:'USD'},{merchant_id:'other'},{transaction_id:null},{status_code:'201'},{fraud_status:'weird'}]){stub(()=>response(status(b,patch)));await assert.rejects(legacy.inquireMidtransTransaction(c,b));}
 const calls=stub(()=>response(status(b)));await assert.rejects(legacy.inquireMidtransTransaction(c,{...b,gateway_account_id:id(99)}));assert.equal(calls.length,0);
});
test('404 remains not_found observation, unknown state review; card/fraud/unsupported method never paid',async()=>{
 const c=config(),b=binding();stub(()=>response({status_code:'404',status_message:'Payment not found'},404));let o=await legacy.inquireMidtransTransaction(c,b);assert.equal(o.transaction_status,'not_found');assert.equal(o.transaction_id,null);
 for(const patch of [{transaction_status:'new_state'},{payment_type:'dana'},{transaction_status:'capture',payment_type:'credit_card'},{fraud_status:'challenge'},{fraud_status:'deny'}]){stub(()=>response(status(b,patch)));o=await legacy.inquireMidtransTransaction(c,b);assert.equal(validation().classifyMidtransObservation(o),'needs_review');}
 stub(()=>response(status(b,{payment_type:'credit_card',transaction_status:'capture',fraud_status:'accept'})));o=await legacy.inquireMidtransTransaction(c,b);assert.equal(validation().classifyMidtransObservation(o),'paid_candidate');
});
test('complete quote/intent/binding/preparation strict keys, arithmetic, source, item and expected identity',()=>{
 const v=validation(),q=quote(),b=binding();assert.deepEqual(v.parseMidtransQuote(q),q);assert.deepEqual(v.parseMidtransBinding(b),b);assert.deepEqual(v.parseMidtransPreparation({contract_version:2,created_now:true,binding:b}),{contract_version:2,created_now:true,binding:b});
 for(const key of Object.keys(q)){const x={...q};delete x[key];assert.throws(()=>v.parseMidtransQuote(x),key);}
 for(const mutate of [x=>x.extra='private',x=>x.amount++,x=>x.credit_amount=1,x=>x.source={source_order_id:id(9)},x=>x.module_ids=[id(1)],x=>x.tier_type='junior',x=>x.quote_hash='bad']){const x=structuredClone(q);mutate(x);assert.throws(()=>v.parseMidtransQuote(x));}
 assert.throws(()=>v.parseMidtransBinding({...b,program_id:id(99)}));assert.throws(()=>v.parseMidtransBinding(b,{order_id:id(99)}));
});
function readReceipt(){const b=binding();return {contract_version:2,order_id:b.order_id,program_id:b.program_id,order_kind:'bundle',tier_type:'expert',pricing_rule:'verified-package-difference-v1',amount:100000,gross_amount:100000,credit_amount:0,currency:'IDR',source_order_id:null,scope_hash:h,quote_hash:h,invoice_id:b.invoice_id,instructions:{snap_token:token,redirect_url:redirect},payment_state:'awaiting',material_state:'unavailable',class_state:'awaiting_placement',can_continue:true,can_reconcile:true,review_reason:null};}
test('read DTO exact safe projection, owner token only, received money retained with material/class review',()=>{
 const v=validation(),r=readReceipt();const dto=v.toMidtransPaymentDTO(r,{isOwner:true,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY});assert.equal(dto.paymentState,'awaiting_payment');assert.equal(dto.instructions.token,token);assert.equal(dto.placementState,'pending');assert.equal(dto.scope_hash,undefined);assert.equal(dto.invoice_id,undefined);assert.equal(dto.serverKey,undefined);
 assert.equal(v.toMidtransPaymentDTO(r,{isOwner:false,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY}).instructions,null);
 const review={...r,payment_state:'received',material_state:'needs_review',class_state:'needs_review',can_continue:false,instructions:null,review_reason:'placement_requires_review'};const out=v.toMidtransPaymentDTO(review,{isOwner:true,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY});assert.equal(out.paymentState,'received');assert.equal(out.materialState,'unavailable');assert.equal(out.placementState,'pending');assert.equal(out.canPay,false);assert.equal(out.reviewReason,'placement_requires_review');
 assert.throws(()=>v.parseMidtransRead({...r,server_key:'leak'}));assert.throws(()=>v.parseMidtransRead({...r,payment_state:'received'}));
 for(const key of Object.keys(r)){const x={...r};delete x[key];assert.throws(()=>v.parseMidtransRead(x),key);}
});
test('C1 paid expiry with historical class review accepts required null reason without mutating raw receipt',()=>{
 const v=validation();const r={...readReceipt(),payment_state:'received',material_state:'unavailable',class_state:'needs_review',review_reason:null,instructions:null,can_continue:false};const before=structuredClone(r);
 assert.deepEqual(v.parseMidtransRead(r),before);
 for(const isOwner of [true,false]){const dto=v.toMidtransPaymentDTO(r,{isOwner,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY});assert.equal(dto.paymentState,'received');assert.equal(dto.materialState,'unavailable');assert.equal(dto.placementState,'pending');assert.equal(dto.reviewReason,'placement_requires_review');assert.equal(dto.canPay,false);assert.equal(dto.instructions,null);assert.deepEqual(Object.keys(dto).sort(),['contractVersion','provider','environment','orderId','programId','orderKind','tierType','amount','currency','pricing','paymentState','materialState','placementState','canPay','canReconcile','instructions','reviewReason'].sort());}
 assert.deepEqual(r,before);const omitted={...r};delete omitted.review_reason;assert.throws(()=>v.parseMidtransRead(omitted));assert.throws(()=>v.parseMidtransRead({...r,review_reason:'invented'}));assert.throws(()=>v.parseMidtransRead(r,{order_id:id(99)}));
});
test('C2 class-only review preserves independently available paid materials with explicit safe reason',()=>{
 const v=validation();const r={...readReceipt(),payment_state:'received',material_state:'available',class_state:'needs_review',review_reason:'placement_requires_review',instructions:null,can_continue:false};const before=structuredClone(r);
 for(const isOwner of [true,false]){const dto=v.toMidtransPaymentDTO(r,{isOwner,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY});assert.equal(dto.materialState,'available');assert.equal(dto.paymentState,'received');assert.equal(dto.placementState,'pending');assert.equal(dto.reviewReason,'placement_requires_review');assert.equal(dto.canPay,false);assert.equal(dto.instructions,null);assert.equal(dto.scope_hash,undefined);assert.equal(dto.invoice_id,undefined);}
 assert.deepEqual(r,before);
});
test('class-only null reason projects safe reason; material and financial contradictions remain denied',()=>{
 const v=validation();const r={...readReceipt(),payment_state:'received',material_state:'available',class_state:'needs_review',review_reason:null,instructions:null,can_continue:false};const before=structuredClone(r);const dto=v.toMidtransPaymentDTO(r,{isOwner:true,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY});assert.equal(dto.materialState,'available');assert.equal(dto.reviewReason,'placement_requires_review');assert.deepEqual(r,before);
 const financial={...r,payment_state:'needs_review',material_state:'needs_review',review_reason:'financial_provenance_invalid'};assert.equal(v.toMidtransPaymentDTO(financial,{isOwner:true,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY}).materialState,'unavailable');
 for(const patch of [{payment_state:'awaiting',class_state:'active'},{payment_state:'needs_review'},{review_reason:'financial_provenance_invalid'},{material_state:'needs_review'},{payment_state:'needs_review',material_state:'unavailable'}])assert.throws(()=>v.parseMidtransRead({...r,...patch}));
});
function withheldModular(){
 const b=binding();b.quote={...b.quote,order_kind:'modular',tier_type:'junior',tier_label:'Junior',module_ids:[id(30)],items:[{module_id:id(30),program_id:b.program_id,title:'Module',price_idr:b.amount,sort_order:0}]};
 const settlement={contract_version:2,invoice_id:b.invoice_id,order_id:b.order_id,scope_hash:b.scope_hash,gateway_account_id:b.gateway_account_id,config_identity:b.config_identity,user_id:b.user_id,program_id:b.program_id,merchant_order_id:b.merchant_order_id,transaction_id:'paid-modular-transaction',amount:b.amount,currency:'IDR',environment:'sandbox',payment_recorded:true,material_state:'needs_review',class_state:'needs_review',replayed:false,settlement_event_id:b.settlement_event_id,outbox_event_id:b.outbox_event_id,review_reason:'source_unavailable'};
 const read={...readReceipt(),order_kind:'modular',tier_type:'junior',payment_state:'needs_review',material_state:'needs_review',class_state:'needs_review',review_reason:'source_unavailable',instructions:null,can_continue:false};return {b,settlement,read};
}
test('I1 paid-withheld modular settlement accepts exact binding without granting or mutating benefits',()=>{
 const v=validation(),{b,settlement:s}=withheldModular(),before=structuredClone(s);assert.deepEqual(v.parseMidtransBinding(b),b);assert.deepEqual(v.parseMidtransSettlement(s,b),before);assert.deepEqual(s,before);
 for(const key of ['transaction_id','settlement_event_id','outbox_event_id']){assert.throws(()=>v.parseMidtransSettlement({...s,[key]:null},b));const x={...s};delete x[key];assert.throws(()=>v.parseMidtransSettlement(x,b));}
 for(const key of ['order_id','gateway_account_id','scope_hash','config_identity','amount'])assert.throws(()=>v.parseMidtransSettlement({...s,[key]:key==='amount'?s.amount+1:key==='scope_hash'?'b'.repeat(64):key==='config_identity'?'wrong':id(99)},b));
 for(const patch of [{payment_recorded:false,transaction_id:null,settlement_event_id:null,outbox_event_id:null},{material_state:'available'},{class_state:'active'},{class_state:'awaiting_placement'},{review_reason:null},{review_reason:'invented'}])assert.throws(()=>v.parseMidtransSettlement({...s,...patch},b));
 assert.deepEqual(v.parseMidtransSettlement({...s,material_state:'available',class_state:'not_applicable',review_reason:null},b).class_state,'not_applicable');
});
test('I1 modular current review keeps money review, no class entitlement, payment instructions or private data',()=>{
 const v=validation(),{b,read:r}=withheldModular(),before=structuredClone(r);assert.deepEqual(v.parseMidtransRead(r,b),before);
 for(const isOwner of [true,false]){const dto=v.toMidtransPaymentDTO(r,{isOwner,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY});assert.equal(dto.paymentState,'needs_review');assert.equal(dto.materialState,'unavailable');assert.equal(dto.placementState,'not_applicable');assert.equal(dto.reviewReason,'source_unavailable');assert.equal(dto.canPay,false);assert.equal(dto.instructions,null);assert.deepEqual(Object.keys(dto).sort(),['contractVersion','provider','environment','orderId','programId','orderKind','tierType','amount','currency','pricing','paymentState','materialState','placementState','canPay','canReconcile','instructions','reviewReason'].sort());}
 assert.deepEqual(r,before);
 for(const patch of [{payment_state:'awaiting'},{payment_state:'received'},{material_state:'available'},{class_state:'active'},{class_state:'awaiting_placement'},{review_reason:null},{review_reason:'invented'},{instructions:{snap_token:token,redirect_url:redirect}},{can_continue:true}])assert.throws(()=>v.parseMidtransRead({...r,...patch},b));
 for(const key of Object.keys(r)){const x={...r};delete x[key];assert.throws(()=>v.parseMidtransRead(x,b));}
 assert.throws(()=>v.parseMidtransRead(r,{order_id:id(99)}));
 const normal={...r,payment_state:'received',material_state:'available',class_state:'not_applicable',review_reason:null};assert.equal(v.toMidtransPaymentDTO(normal,{isOwner:true,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY}).materialState,'available');
 assert.equal(v.toMidtransPaymentDTO({...r,class_state:'not_applicable',review_reason:'financial_provenance_invalid'},{isOwner:false,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY}).placementState,'not_applicable');
});
test('timestamps reject calendar overflow; observation account and 404 contradictions fail closed',async()=>{
 const v=validation(),c=config(),b=binding();
 assert.throws(()=>v.parseMidtransBinding({...b,expires_at:'2026-02-30T00:00:00Z'}));
 for(const patch of [{order_id:'wrong'},{gross_amount:'1.00'},{currency:'USD'},{merchant_id:'wrong'},{transaction_status:'settlement'},{transaction_id:'tx'}]){stub(()=>response({status_code:'404',...patch},404));await assert.rejects(legacy.inquireMidtransTransaction(c,b));}
});
test('normalized observation matrix matches SQL; nullable merchant review, transaction ID byte bounds',()=>{
 const v=validation(),b=binding();const o={contract_version:2,invoice_id:b.invoice_id,order_id:b.order_id,scope_hash:h,gateway_account_id:b.gateway_account_id,config_identity:b.config_identity,merchant_order_id:b.merchant_order_id,merchant_code:b.merchant_code,environment:'sandbox',amount:b.amount,currency:'IDR',transaction_id:'tx',transaction_status:'settlement',fraud_status:null,payment_type:'bank_transfer',observed_at:new Date().toISOString(),response_digest:h};
 for(const transaction_status of ['pending','deny','cancel','expire','not_found'])assert.equal(v.classifyMidtransObservation({...o,transaction_status}),'unpaid');
 const noMerchant={...o,merchant_code:null};assert.deepEqual(v.parseMidtransObservation(noMerchant,b),noMerchant);assert.equal(v.classifyMidtransObservation(noMerchant),'needs_review');
 for(const transaction_id of [' tx','tx ','x'.repeat(257)])assert.throws(()=>v.parseMidtransObservation({...o,transaction_id},b));
 assert.throws(()=>v.parseMidtransObservation({...o,observed_at:new Date(Date.now()+120000).toISOString()},b));
});
test('positive credit and modular scope preserve source/item invariants; QuoteDTO omits private evidence',()=>{
 const v=validation();const q={...quote(),tier_type:'complete',credit_amount:40000,amount:60000,source:{source_evidence_id:id(20),source_order_id:id(21),source_settlement_id:id(22),source_grant_id:id(23),parent_chain_hash:h,credit_amount:40000,source_tier:'expert'}};
 assert.deepEqual(v.parseMidtransQuote(q),q);const dto=v.toMidtransQuoteDTO(q);assert.equal(dto.pricing.sourceOrderId,id(21));assert.equal(dto.user_id,undefined);assert.equal(dto.source,undefined);assert.equal(dto.quoteHash,h);
 for(const patch of [{source:{...q.source,credit_amount:39999}},{source:{...q.source,source_tier:'complete'}},{credit_amount:100000,amount:0}])assert.throws(()=>v.parseMidtransQuote({...q,...patch}));
 const m={...quote(),order_kind:'modular',tier_type:'junior',module_ids:[id(30),id(31)],items:[{module_id:id(30),program_id:id(3),title:'A',price_idr:40000,sort_order:0},{module_id:id(31),program_id:id(3),title:'B',price_idr:60000,sort_order:1}]};assert.deepEqual(v.parseMidtransQuote(m),m);
 for(const mutate of [x=>x.module_ids.reverse(),x=>x.module_ids[1]=id(30),x=>x.items[0].program_id=id(99),x=>x.items[0].price_idr++,x=>x.items[0].private='hidden']){const x=structuredClone(m);mutate(x);assert.throws(()=>v.parseMidtransQuote(x));}
});
test('all future receipt maps strict complete and expected binding; conditional financial/closure invariants',()=>{
 const v=validation(),manifest=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../supabase/drafts/midtrans-gateway/contract-v2.json')));const b=binding();
 const common={contract_version:2,invoice_id:b.invoice_id,order_id:b.order_id,scope_hash:b.scope_hash,gateway_account_id:b.gateway_account_id,config_identity:b.config_identity};
 const fixtures={result_request:{...common,outcome:'unknown',snap_token:null,redirect_url:null,diagnostic_code:'transport_unknown'},result_response:{contract_version:2,invoice_id:b.invoice_id,order_id:b.order_id,scope_hash:h,outcome:'unknown',replayed:false},observation_request:{...common,merchant_order_id:b.merchant_order_id,merchant_code:b.merchant_code,environment:'sandbox',amount:b.amount,currency:'IDR',transaction_id:null,transaction_status:'not_found',fraud_status:null,payment_type:null,observed_at:new Date().toISOString(),response_digest:h},observation_response:{contract_version:2,observation_id:id(10),invoice_id:b.invoice_id,outcome:'unpaid',replayed:false},settlement_response:{...common,user_id:b.user_id,program_id:b.program_id,merchant_order_id:b.merchant_order_id,transaction_id:'txn',amount:b.amount,currency:'IDR',environment:'sandbox',payment_recorded:true,material_state:'available',class_state:'awaiting_placement',replayed:false,settlement_event_id:b.settlement_event_id,outbox_event_id:b.outbox_event_id,review_reason:null},read_response:readReceipt(),cancel_response:{contract_version:2,order_id:b.order_id,scope_hash:h,cancelled:false,outcome:'requires_review',replayed:false,invoice_id:b.invoice_id},closure_request:{...common,observation_id:id(10),merchant_order_id:b.merchant_order_id,closure_kind:'authenticated_snap_token_cancel_success',token_fingerprint:h,cancel_response_digest:h,cancelled_at:'2026-01-01T00:00:00Z',core_observed_at:'2026-01-01T00:00:02Z',closed_at:'2026-01-01T00:00:01Z',response_digest:h},closure_response:{contract_version:2,closure_id:null,invoice_id:b.invoice_id,reservation_released:false,outcome:'requires_review',replayed:false},placement_response:{contract_version:2,placement_id:id(11),order_id:b.order_id,batch_id:id(12),scope_hash:h,material_state:'available',class_state:'active',replayed:false}};
 for(const [name,f] of Object.entries(fixtures)){assert.deepEqual(v.parseMidtransReceipt(name,f,b),f,name);const schema=manifest.future_types[name];const expectedKeys=[...Object.keys(schema.extends?manifest.future_types[schema.extends]:{}),...Object.keys(schema.fields)];assert.deepEqual(Object.keys(f).sort(),expectedKeys.sort());for(const key of Object.keys(f)){const x={...f};delete x[key];assert.throws(()=>v.parseMidtransReceipt(name,x,b),name+':'+key);}assert.throws(()=>v.parseMidtransReceipt(name,{...f,extra:true},b));if('order_id'in f)assert.throws(()=>v.parseMidtransReceipt(name,{...f,order_id:id(99)},b));}
 const unpaid={...fixtures.settlement_response,payment_recorded:false,transaction_id:null,settlement_event_id:null,outbox_event_id:null,material_state:'needs_review',class_state:'needs_review',review_reason:'provider_status_unknown'};assert.deepEqual(v.parseMidtransReceipt('settlement_response',unpaid,b),unpaid);
 assert.throws(()=>v.parseMidtransReceipt('settlement_response',{...fixtures.settlement_response,transaction_id:null},b));assert.throws(()=>v.parseMidtransReceipt('settlement_response',{...fixtures.settlement_response,settlement_event_id:id(99)},b));assert.throws(()=>v.parseMidtransReceipt('result_request',{...fixtures.result_request,snap_token:token},b));assert.throws(()=>v.parseMidtransReceipt('closure_response',{...fixtures.closure_response,outcome:'closed'},b));assert.throws(()=>v.parseMidtransReceipt('cancel_response',{...fixtures.cancel_response,cancelled:true},b));assert.throws(()=>v.parseMidtransReceipt('closure_request',{...fixtures.closure_request,closed_at:'2025-01-01T00:00:00Z'},b));
});
