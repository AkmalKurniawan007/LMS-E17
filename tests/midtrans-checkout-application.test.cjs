const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness,id,load}=require('./midtrans-task4-fixtures.cjs');
const clone=v=>JSON.parse(JSON.stringify(v));
test('fixture denies wrong RPC roles, tables, columns, filters and direct DML',async()=>{
 const h=harness();
 await assert.rejects(h.session.rpc('prepare_midtrans_invoice_v2',{}),/Forbidden RPC role/);
 await assert.rejects(h.service.rpc('get_midtrans_checkout_v2',{}),/Forbidden RPC role/);
 assert.throws(()=>h.session.from('payment_invoices'),/Forbidden table/);
 assert.throws(()=>h.service.from('users'),/Forbidden table/);
 for(const column of ['*','id'])await assert.rejects(h.session.from('users').select(column).eq('id',id(1)).maybeSingle(),/Query contract/);
 await assert.rejects(h.session.from('users').select('id,role').eq('id',id(99)).maybeSingle(),/Query contract/);
 const expected={merchant_order_id:h.f.binding.merchant_order_id,payment_method:'midtrans',contract_version:2,gateway_account_id:id(4),merchant_code:'merchant',environment:'sandbox'};
 for(const missing of Object.keys(expected)){
  const q=h.service.from('payment_invoices').select('id');for(const [k,v] of Object.entries(expected))if(k!==missing)q.eq(k,v);
  await assert.rejects(q.maybeSingle(),/Query contract/);
 }
 for(const op of ['insert','update','upsert','delete'])assert.throws(()=>h.service.from('payment_invoices')[op]({}),/Forbidden direct DML/);
});
test('I1 wire snapshots immutable; SQL-faithful prepare rejects changed replay identity',async()=>{
 const h=harness(),args={p_order_id:id(3),p_gateway_account_id:id(4),p_merchant_order_id:h.f.binding.merchant_order_id,p_expires_at:h.f.binding.expires_at};
 const first=await h.service.rpc('prepare_midtrans_invoice_v2',args);const replay=await h.service.rpc('prepare_midtrans_invoice_v2',args);assert.equal(first.data.created_now,true);assert.equal(replay.data.created_now,false);
 replay.data.binding.amount=1;h.f.binding.amount=2;assert.equal(first.data.binding.amount,200000);
 for(const changed of [{p_expires_at:new Date(Date.parse(args.p_expires_at)+1).toISOString()},{p_merchant_order_id:'wrong'},{p_gateway_account_id:id(99)}])await assert.rejects(h.service.rpc('prepare_midtrans_invoice_v2',{...args,...changed}));
});
test('configuration unavailable does not discard paid independent materials',async()=>{
 const h=harness();Object.assign(h.f.read,{payment_state:'received',material_state:'available',class_state:'needs_review'});h.deps.config=()=>{throw Error('unavailable');};const r=await h.app().getOwnedMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.payment.materialState,'available');assert.equal(r.payment.paymentState,'received');
});
test('profile and owner complete before privileged factory; auth fresh on revocation',async()=>{
 const h=harness();await h.app().startMidtransCheckout(h.f.input,h.deps);
 for(const event of ['auth','complete:users','complete:checkout_orders'])assert.ok(h.events.indexOf(event)<h.events.indexOf('service'));
 const a=harness({role:'admin'}),app=a.app();assert.equal((await app.getAdminMidtransPayment(id(3),a.deps)).success,true);
 a.session.auth.getUser=async()=>({data:{user:null},error:null});assert.equal((await app.getAdminMidtransPayment(id(3),a.deps)).success,false);
});
for(const profileResponse of [{data:{id:id(99),role:'admin'},error:null},{data:{id:id(1),role:'admin'}},{data:{id:id(1),role:'admin'},error:{}}])test('canonical profile mismatch/error/missing error denied '+JSON.stringify(profileResponse),async()=>{
 const h=harness({profileResponse});assert.equal((await h.app().getAdminMidtransPayment(id(3),h.deps)).success,false);assert.ok(!h.events.includes('service'));
});
test('prepare commit with lost ACK recovers existing attempt without POST',async()=>{
 const h=harness(),rpc=h.service.rpc;let lost=false;
 h.service.rpc=async(name,args)=>{const response=await rpc(name,args);if(name==='prepare_midtrans_invoice_v2'&&!lost){lost=true;return {data:null,error:{}};}return response;};
 const app=h.app();assert.equal((await app.startMidtransCheckout(h.f.input,h.deps)).success,false);await app.startMidtransCheckout(h.f.input,h.deps);assert.equal(h.events.filter(x=>x==='POST').length,0);assert.equal(h.events.filter(x=>x==='prepare_midtrans_invoice_v2').length,1);
});
test('result failure without commit never redispatches or invents instructions',async()=>{
 const h=harness({handlers:{record_midtrans_invoice_result_v2:()=>({data:null,error:{}})}}),app=h.app();
 assert.equal((await app.startMidtransCheckout(h.f.input,h.deps)).success,false);const r=await app.startMidtransCheckout(h.f.input,h.deps);assert.equal(r.payment.instructions,null);assert.equal(h.events.filter(x=>x==='POST').length,1);
});
test('malformed successful create persists unknown, no retry',async()=>{
 const h=harness();h.deps.create=async()=>{h.events.push('POST');return {token:'bad',redirect_url:'https://evil.invalid'};};const app=h.app();
 assert.equal((await app.startMidtransCheckout(h.f.input,h.deps)).success,false);await app.startMidtransCheckout(h.f.input,h.deps);assert.equal(h.events.filter(x=>x==='POST').length,1);assert.equal(h.f.read.instructions,null);
});
for(const change of [ack=>ack.invoice_id=id(99),ack=>ack.outcome='unpaid'])test('wrong observation ACK denied '+change,async()=>{
 const h=harness({handlers:{record_midtrans_status_observation_v2:()=>{const ack={contract_version:2,invoice_id:id(7),observation_id:id(10),outcome:'paid_candidate',replayed:false};change(ack);return {data:ack,error:null};}}});h.f.read.invoice_id=id(7);
 assert.equal((await h.app().reconcileMidtransPayment(id(3),h.deps)).success,false);assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
test('durable observation and settlement replay ACK retain immutable IDs',async()=>{
 const h=harness();h.f.read.invoice_id=id(7);const app=h.app();assert.equal((await app.reconcileMidtransPayment(id(3),h.deps)).success,true);assert.equal((await app.reconcileMidtransPayment(id(3),h.deps)).success,true);
 const ack=await h.service.rpc('record_midtrans_status_observation_v2',{p_invoice_id:id(7),p_observation:h.f.observation});assert.equal(ack.data.replayed,true);
 const settled=await h.service.rpc('settle_midtrans_invoice_v2',{p_invoice_id:id(7),p_observation_id:ack.data.observation_id});assert.equal(settled.data.replayed,true);assert.equal(settled.data.outbox_event_id,id(9));
});
test('C2 valid materials with class review and modular withheld use public DTO',async()=>{
 const h=harness();Object.assign(h.f.read,{payment_state:'received',material_state:'available',class_state:'needs_review'});let r=await h.app().getOwnedMidtransPayment(id(3),h.deps);assert.equal(r.payment.materialState,'available');assert.equal(r.payment.placementState,'pending');
 Object.assign(h.f.read,{order_kind:'modular',tier_type:'junior',payment_state:'needs_review',material_state:'needs_review',class_state:'needs_review',review_reason:'material_fulfillment_pending'});r=await h.app().getOwnedMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.payment.placementState,'not_applicable');assert.equal(r.payment.materialState,'unavailable');
});
test('already-paid refund is inquired and durably invalidates current state',async()=>{
 const h=harness();Object.assign(h.f.read,{invoice_id:id(7),payment_state:'received',material_state:'available'});h.f.observation.transaction_status='refund';const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.payment.paymentState,'needs_review');assert.ok(h.events.includes('GET'));assert.ok(h.events.includes('record_midtrans_status_observation_v2'));assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
test('cancel closed replay and atomic paid/needs-review race remain valid',async()=>{
 const h=harness(),app=h.app();assert.equal((await app.cancelMidtransCheckout(id(3),h.deps)).cancelled,true);assert.equal((await app.cancelMidtransCheckout(id(3),h.deps)).cancelled,true);
 for(const state of ['received','needs_review']){const race=harness({handlers:{cancel_midtrans_checkout_v2:(a,f)=>{Object.assign(f.read,{invoice_id:id(7),payment_state:state,material_state:state==='received'?'available':'needs_review',class_state:state==='received'?'awaiting_placement':'needs_review',review_reason:state==='received'?null:'source_unavailable'});return {data:{contract_version:2,order_id:id(3),scope_hash:f.read.scope_hash,cancelled:false,outcome:'requires_review',invoice_id:id(7),replayed:false},error:null};}}});const r=await race.app().cancelMidtransCheckout(id(3),race.deps);assert.equal(r.success,true);assert.equal(r.cancelled,false);assert.equal(r.payment.paymentState,state);}
});
test('unavailable or rotated configuration suppresses instructions without losing current state',async()=>{
 for(const unavailable of [true,false]){const h=harness();Object.assign(h.f.read,{invoice_id:id(7),instructions:{snap_token:'snap_token_123',redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123'},can_continue:true});h.deps.config=()=>{if(unavailable)throw Error('unavailable');return {...h.f.config,configIdentity:'rotated'};};const r=await h.app().getOwnedMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.payment.instructions,null);assert.equal(r.payment.canPay,false);}
});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('I2 DTO retains exact verified configuration across awaited binding rotation',async()=>{
 const gate=deferred(),entered=deferred();
 const h=harness({handlers:{midtrans_invoice_binding_v2:async(a,f)=>{entered.resolve();await gate.promise;return {data:f.binding,error:null};}}});
 Object.assign(h.f.read,{invoice_id:id(7),instructions:{snap_token:'snap_token_123',redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/snap_token_123'},can_continue:true});
 const original=h.f.config;let current=original;
 const rotated=load('src/lib/payments/midtrans-checkout-config.server.ts').getMidtransCheckoutConfig({MIDTRANS_SERVER_KEY:'SB-Mid-server-rotated',MIDTRANS_SIGNATURE_SECRET_KEY:'dummy-signature-secret-distinct',NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:'SB-Mid-client-rotated',MIDTRANS_MERCHANT_ID:'merchant',MIDTRANS_GATEWAY_ACCOUNT_ID:id(4)});
 h.deps.config=()=>current;
 const pending=h.app().getOwnedMidtransPayment(id(3),h.deps);await entered.promise;current=rotated;gate.resolve();
 const r=await pending;assert.equal(r.success,true);assert.equal(r.payment.instructions.clientKey,original.clientKey);
});
for(const mode of ['nonNullAck','differentCurrent','awaiting'])test('C4 cancellation rejects inconsistent durable postcondition '+mode,async()=>{
 const h=harness({handlers:{cancel_midtrans_checkout_v2:(a,f)=>{
  f.read.payment_state=mode==='awaiting'?'awaiting':'closed';
  if(mode==='differentCurrent')f.read.invoice_id=id(7);
  return {data:{contract_version:2,order_id:id(3),scope_hash:f.read.scope_hash,cancelled:true,outcome:'cancelled',invoice_id:mode==='nonNullAck'?id(99):null,replayed:false},error:null};
 }}});
 assert.equal((await h.app().cancelMidtransCheckout(id(3),h.deps)).success,false);
});
for(const delta of [0,1])test('I1 immutable prepare race, deadline delta '+delta,async()=>{
 const h=harness();let n=0;const now=Date.now();h.deps.now=()=>now+(n++?delta:0);
 await Promise.all([h.app().startMidtransCheckout(h.f.input,h.deps),h.app().startMidtransCheckout(h.f.input,h.deps)]);
 assert.equal(h.events.filter(x=>x==='POST').length,1);
});
test('fresh auth and owner precede service; null-role buyer accepted',async()=>{
 const h=harness();const r=await h.app().startMidtransCheckout(h.f.input,h.deps);
 assert.equal(r.success,true);assert.equal(r.payment.amount,200000);
 assert.ok(h.events.indexOf('auth')<h.events.indexOf('service'));
 assert.equal(h.events.filter(x=>x==='POST').length,1);
});
for(const options of [{authResponse:{data:{user:{id:id(1)}},error:{message:'private'}}},{authResponse:{data:{user:{id:id(1)}}}},{profileResponse:{data:{id:id(1),role:null},error:{}}},{otherOwner:true}])test('invalid authority never constructs service '+JSON.stringify(options),async()=>{
 const h=harness(options);const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,false);assert.ok(!h.events.includes('service'));
});
test('forged metadata cannot authorize admin; canonical admin allowed without instructions',async()=>{
 const h=harness();assert.equal((await h.app().getAdminMidtransPayment(id(3),h.deps)).success,false);
 const a=harness({role:'admin'});assert.equal((await a.app().getAdminMidtransPayment(id(3),a.deps)).success,true);
});
for(const extra of [{amount:1},{buyerId:id(1)},{isAdmin:true},{expectedQuoteHash:'bad'},{moduleIds:[id(2),id(2)]}])test('strict checkout rejects authority/invalid selection '+JSON.stringify(extra),async()=>{
 const h=harness();assert.equal((await h.app().startMidtransCheckout({...h.f.input,...extra},h.deps)).success,false);assert.ok(!h.events.includes('POST'));
});
test('replayed original consent mismatch without invoice never prepares',async()=>{
 const h=harness();h.f.intent.is_idempotent_replay=true;h.f.input.expectedQuoteHash='d'.repeat(64);
 assert.equal((await h.app().startMidtransCheckout(h.f.input,h.deps)).success,false);assert.ok(!h.events.includes('prepare_midtrans_invoice_v2'));
});
for(const change of [b=>b.amount++,b=>b.user_id=id(99),b=>b.outbox_event_id='bad',b=>b.merchant_order_id='wrong',b=>b.quote.quote_hash='d'.repeat(64)])test('complete prepare mismatch never dispatches '+change,async()=>{
 const h=harness({handlers:{prepare_midtrans_invoice_v2:(a,f)=>{f.binding.expires_at=a.p_expires_at;change(f.binding);return {data:{contract_version:2,created_now:true,binding:f.binding},error:null};}}});
 assert.equal((await h.app().startMidtransCheckout(h.f.input,h.deps)).success,false);assert.ok(!h.events.includes('POST'));
});
test('created_now false never dispatches',async()=>{
 const h=harness({handlers:{prepare_midtrans_invoice_v2:(a,f)=>{f.binding.expires_at=a.p_expires_at;return {data:{contract_version:2,created_now:false,binding:f.binding},error:null};}}});
 await h.app().startMidtransCheckout(h.f.input,h.deps);assert.ok(!h.events.includes('POST'));
});
test('concurrent starts only exact created_now winner dispatches',async()=>{
 const h=harness(),a=h.app();await Promise.all([a.startMidtransCheckout(h.f.input,h.deps),a.startMidtransCheckout(h.f.input,h.deps)]);assert.equal(h.events.filter(x=>x==='POST').length,1);
});
test('historical settlement does not replace current independent material/class state',async()=>{
 const h=harness({handlers:{settle_midtrans_invoice_v2:(a,f)=>{Object.assign(f.read,{payment_state:'received',material_state:'unavailable',class_state:'needs_review',review_reason:null});return {data:f.settlement,error:null};}}});
 h.f.read.invoice_id=id(7);const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.payment.materialState,'unavailable');assert.equal(r.payment.reviewReason,'placement_requires_review');
});
test('lost 201 remains same attempt; revisit and 404 cannot POST',async()=>{
 const h=harness({createError:true});const a=h.app();assert.equal((await a.startMidtransCheckout(h.f.input,h.deps)).success,false);
 await a.startMidtransCheckout(h.f.input,h.deps);
 h.f.observation.transaction_status='not_found';h.f.observation.transaction_id=null;h.f.observation.payment_type=null;
 await a.reconcileMidtransPayment(id(3),h.deps);
 assert.equal(h.events.filter(x=>x==='POST').length,1);
});
test('lost result ACK does not overwrite persisted instructions with unknown',async()=>{
 const h=harness({handlers:{record_midtrans_invoice_result_v2:(a,f)=>{f.read.instructions={snap_token:a.p_result.snap_token,redirect_url:a.p_result.redirect_url};f.read.can_continue=true;return {data:null,error:{}};}}});
 const a=h.app();await a.startMidtransCheckout(h.f.input,h.deps);await a.startMidtransCheckout(h.f.input,h.deps);
 assert.equal(h.events.filter(x=>x==='POST').length,1);assert.equal(h.events.filter(x=>x==='record_midtrans_invoice_result_v2').length,1);
});
test('read never creates or inquires; existing amount preserved',async()=>{
 const h=harness();const r=await h.app().getOwnedMidtransPayment(id(3),h.deps);assert.equal(r.payment.amount,200000);assert.ok(!h.events.includes('POST'));assert.ok(!h.events.includes('GET'));assert.ok(!h.events.includes('service'));
});
test('inquiry mismatched amount rejected before durable observation',async()=>{
 const h=harness();h.f.read.invoice_id=id(7);h.f.observation.amount++;
 assert.equal((await h.app().reconcileMidtransPayment(id(3),h.deps)).success,false);assert.ok(!h.events.includes('record_midtrans_status_observation_v2'));
});
for(const bad of ['outbox_event_id','transaction_id','amount'])test('strict settlement ACK rejects '+bad,async()=>{
 const h=harness();h.f.read.invoice_id=id(7);h.f.settlement[bad]=bad==='amount'?1:id(99);
 assert.equal((await h.app().reconcileMidtransPayment(id(3),h.deps)).success,false);
});
test('payment wins cancellation, current state read after immutable settlement',async()=>{
 const h=harness();h.f.read.invoice_id=id(7);const r=await h.app().cancelMidtransCheckout(id(3),h.deps);
 assert.equal(r.success,true);assert.equal(r.cancelled,false);assert.equal(r.payment.paymentState,'received');assert.ok(!h.events.includes('cancel_midtrans_checkout_v2'));
});
test('preprepare cancellation atomic; prepare race retains reservation',async()=>{
 const h=harness();assert.equal((await h.app().cancelMidtransCheckout(id(3),h.deps)).cancelled,true);
 const race=harness({handlers:{cancel_midtrans_checkout_v2:(a,f)=>{f.read.invoice_id=id(7);return {data:{contract_version:2,order_id:id(3),scope_hash:f.binding.scope_hash,cancelled:false,outcome:'requires_review',invoice_id:id(7),replayed:false},error:null};}}});
 assert.equal((await race.app().cancelMidtransCheckout(id(3),race.deps)).cancelled,false);assert.ok(!race.events.includes('POST'));
});
test('prepared unpaid cancellation keeps review, never invents closure',async()=>{
 const h=harness();h.f.read.invoice_id=id(7);h.f.observation.transaction_status='pending';
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.outcome,'requires_review');assert.ok(h.events.includes('record_midtrans_status_observation_v2'));assert.ok(!h.events.includes('record_midtrans_whole_snap_closure_v2'));
});
test('withheld late source payment durable, no JS grant repair',async()=>{
 const h=harness({handlers:{settle_midtrans_invoice_v2:(a,f)=>{Object.assign(f.read,{payment_state:'needs_review',material_state:'needs_review',class_state:'needs_review',review_reason:'source_unavailable'});return {data:{...f.settlement,material_state:'needs_review',class_state:'needs_review',review_reason:'source_unavailable'},error:null};}}});
 h.f.read.invoice_id=id(7);const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.payment.paymentState,'needs_review');assert.equal(r.payment.materialState,'unavailable');
});
