const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {load,harness,id}=require('./midtrans-task4-fixtures.cjs');
function signed(h,extras={}){const p={order_id:h.f.binding.merchant_order_id,status_code:'200',gross_amount:'200000.00',transaction_status:'settlement',...extras};p.signature_key=crypto.createHash('sha512').update(p.order_id+p.status_code+p.gross_amount+h.f.config.signatureSecretKey).digest('hex');return p;}
function request(p){return new Request('http://localhost/api/webhooks/midtrans',{method:'POST',body:JSON.stringify(p)});}
function route(h,after=()=>{throw Error('after unavailable in fixture');}){return load('src/lib/payments/midtrans-webhook.server.ts',{
 'next/server':{after,NextResponse:{json:(data,opts)=>Response.json(data,opts)}},
 '@/lib/payments/midtrans.server':{verifyMidtransNotification:()=>true,fulfillPaidOrder:async()=>{h.events.push('UNSAFE_FULFILL');return {success:false};}},
 '@/utils/supabase/server':{createClient:()=>{throw Error('Forbidden real session')}},
 '@/utils/supabase/admin':{createAdminClient:()=>h.service},
 });}
test('signed callback cannot authorize paid or swallow failed fulfillment',async()=>{
 const h=harness();h.f.observation.transaction_status='pending';
 const mod=route(h);const response=mod.handleMidtransWebhook?await mod.handleMidtransWebhook(request(signed(h)),h.deps):await mod.POST(request(signed(h)));
 assert.ok(!h.events.includes('UNSAFE_FULFILL'));assert.equal(response.status,200);assert.ok(h.events.includes('record_midtrans_status_observation_v2'));assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
test('invalid signature rejected before service construction',async()=>{
 const h=harness();const p=signed(h);p.gross_amount='1.00';const r=await route(h).handleMidtransWebhook(request(p),h.deps);assert.equal(r.status,400);assert.ok(!h.events.includes('service'));
});
test('unknown external fields tolerated; durable paid settlement awaited',async()=>{
 const h=harness();const r=await route(h).handleMidtransWebhook(request(signed(h,{customer_details:{email:'private'},new_field:true})),h.deps);assert.equal(r.status,200);assert.ok(h.events.includes('settle_midtrans_invoice_v2'));
});
for(const rpc of ['record_midtrans_status_observation_v2','settle_midtrans_invoice_v2'])test('failed durable ACK returns 503 '+rpc,async()=>{
 const h=harness({handlers:{[rpc]:()=>({data:{},error:{message:'private'}})}});const r=await route(h).handleMidtransWebhook(request(signed(h)),h.deps);assert.equal(r.status,503);assert.ok(!(await r.text()).includes('private'));
});
test('inquiry failure never false ACK',async()=>{
 const h=harness();h.deps.inquire=async()=>{throw Error('private')};assert.equal((await route(h).handleMidtransWebhook(request(signed(h)),h.deps)).status,503);
});
for(const field of ['amount','merchant_code','merchant_order_id'])test('trusted inquiry mismatch rejected '+field,async()=>{
 const h=harness();h.f.observation[field]=field==='amount'?1:'wrong';assert.equal((await route(h).handleMidtransWebhook(request(signed(h)),h.deps)).status,503);assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
test('bounded body rejects excessive or malformed content length',async()=>{
 const h=harness();const mod=route(h);assert.equal((await mod.handleMidtransWebhook(new Request('http://localhost',{method:'POST',body:'x'.repeat(65537)}),h.deps)).status,413);
 assert.equal((await mod.handleMidtransWebhook(new Request('http://localhost',{method:'POST',headers:{'content-length':'oops'},body:'{}'}),h.deps)).status,400);
});
test('bounded total work returns 503, never successful unpersisted ACK',async(t)=>{
 const h=harness();let entered;const signals=[];
 const abort=AbortController.prototype.abort;
 t.mock.method(AbortController.prototype,'abort',function(...args){signals.push(this.signal);return abort.apply(this,args);});
 const started=new Promise(resolve=>entered=resolve);
 h.deps.inquire=()=>{entered();return new Promise(()=>{});};
 h.deps.deadlineMs=15;
 const mod=route(h),req=request(signed(h));
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
 let completed=false;
 const pending=mod.handleMidtransWebhook(req,h.deps).then(response=>{completed=true;return response;});
 await started;
 t.mock.timers.tick(14);await Promise.resolve();
 assert.equal(completed,false,'deadline cannot ACK unfinished inquiry early');
 t.mock.timers.tick(1);
 assert.equal((await pending).status,503);
 assert.ok(signals.length>0 && signals.every(signal=>signal.aborted),'deadline aborts its work controller');
 assert.ok(!h.events.includes('record_midtrans_status_observation_v2'));
 assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
test('slow body stream deadline and incremental size cap fail closed',async()=>{
 const h=harness(),mod=route(h);let streamController;
 const stream=new ReadableStream({start(c){streamController=c;}});
 const response=await mod.handleMidtransWebhook(new Request('http://localhost',{method:'POST',body:stream,duplex:'half'}),{...h.deps,deadlineMs:5});assert.equal(response.status,503);assert.ok(!h.events.includes('service'));
 const large=new ReadableStream({start(c){c.enqueue(new Uint8Array(32768));c.enqueue(new Uint8Array(32769));c.close();}});
 assert.equal((await mod.handleMidtransWebhook(new Request('http://localhost',{method:'POST',body:large,duplex:'half'}),h.deps)).status,413);
});
for(const phase of ['inquiry','observation'])test('delayed '+phase+' completing after deadline never starts settlement',async()=>{
 const h=harness();let release,entered;const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 if(phase==='inquiry')h.deps.inquire=async()=>{h.events.push('GET');entered();await gate;return h.f.observation;};
 else {const rpc=h.service.rpc;h.service.rpc=async(name,args)=>{const value=await rpc(name,args);if(name==='record_midtrans_status_observation_v2'){entered();await gate;}return value;};}
 const pending=route(h).handleMidtransWebhook(request(signed(h)),{...h.deps,deadlineMs:20});await started;assert.equal((await pending).status,503);release();await new Promise(r=>setImmediate(r));assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
test('actual unsupported payment_type is durable review, not paid',async()=>{
 const h=harness();h.f.observation.payment_type='unsupported_wallet';const r=await route(h).handleMidtransWebhook(request(signed(h)),h.deps);assert.equal(r.status,200);assert.ok(h.events.includes('record_midtrans_status_observation_v2'));assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
for(const invoiceResponse of [{data:null,error:null},{data:{id:id(7)},error:{}},{data:{id:id(7)}}])test('lookup absent/error/missing error retries without settlement '+JSON.stringify(invoiceResponse),async()=>{
 const h=harness({invoiceResponse});assert.equal((await route(h).handleMidtransWebhook(request(signed(h)),h.deps)).status,503);assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
test('refund and unsupported method observations durable without settlement',async()=>{
 for(const status of ['refund','unknown']){const h=harness();h.f.observation.transaction_status=status;const r=await route(h).handleMidtransWebhook(request(signed(h)),h.deps);assert.equal(r.status,200);assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));}
});

function coreWebhook({observed='settlement',mode='normal'}={}) {
 const h=harness();const order=id(8),invoice=id(7),transactionId=id(42),events=[];
 const { midtransCoreConfigIdentity }=load('src/lib/payments/midtrans-checkout-config.server.ts');
 const merchantOrderId='mt3_'+order, amount=200000;
 const b={order_id:order,invoice_id:invoice,created_now:false,gateway_account_id:h.f.config.gatewayAccountId,
  config_identity:midtransCoreConfigIdentity(h.f.config),merchant_code:h.f.config.merchantId,merchant_order_id:merchantOrderId,
  channel_code:'qris',scope_hash:'a'.repeat(64),amount: mode==='wrong-amount'?1:amount};
 let release, entered;
 const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
 h.deps.serviceFactory=()=>{
  events.push('service');
  return {rpc(name,args) {
   events.push(name);
   return {async abortSignal(signal) {
    assert.ok(signal instanceof AbortSignal);assert.equal(signal.aborted,false);
    if(name==='get_midtrans_core_invoice_binding_v3'){
     assert.deepEqual(args,{p_order_id:order});return {data:{binding:b,transaction_id:transactionId},error:null};
    }
    assert.equal(name,'apply_midtrans_core_observation_v3');
    assert.equal(args.p_invoice_id,invoice);assert.equal(args.p_evidence.amount,amount);
    assert.equal(args.p_evidence.transaction_id,transactionId);assert.equal(args.p_evidence.status,observed);
    entered();
    if(mode==='wait-for-commit') await gate;
    if(mode==='lost-commit')return {data:null,error:{message:'private detail'}};
    return {data:{invoice_id:mode==='bad-ack'?id(77):invoice,order_id:order,outcome:observed==='pending'?'pending':'paid',replayed:false},error:null};
   }};
  }};
 };
 h.deps.inquireCore=async(conf,binding,tx,signal)=>{
  events.push('core-inquire');assert.equal(conf,h.f.config);assert.deepEqual(binding,b);assert.equal(tx,transactionId);
  assert.equal(signal.aborted,false);
  if(mode==='inquiry-timeout'){entered();await gate;}
  return {status:observed,transactionId,paymentType:'qris',observedAt:'2026-11-24T04:00:00.000Z',responseDigest:'c'.repeat(64)};
 };
 return {h,events,release,started,payload:signed(h,{order_id:merchantOrderId,transaction_status:'settlement',transaction_id:id(91)})};
}
test('signed native callback checks its bound transaction and only ACKs the committed authentic status',async()=>{
 const f=coreWebhook({observed:'pending',mode:'wait-for-commit'});
 let acked=false;
 const pending=route(f.h).handleMidtransWebhook(request(f.payload),f.h.deps).then(r=>{acked=true;return r;});
 await Promise.race([f.started,pending]);assert.equal(acked,false,'must await the Core commit');
 assert.deepEqual(f.events,['service','get_midtrans_core_invoice_binding_v3','core-inquire','apply_midtrans_core_observation_v3']);
 f.release();assert.equal((await pending).status,200);
});
for(const mode of ['invalid-signature','wrong-amount','lost-commit','bad-ack','inquiry-timeout']) test('native callback fails closed: '+mode,async()=>{
 const f=coreWebhook({mode});
 if(mode==='invalid-signature')f.payload.signature_key='0'.repeat(128);
 const r=await route(f.h).handleMidtransWebhook(request(f.payload),{...f.h.deps,deadlineMs:mode==='inquiry-timeout'?20:undefined});
 assert.equal(r.status,mode==='invalid-signature'?400:503);
 assert.doesNotMatch(await r.text(),/private detail/);
 f.release();await new Promise(resolve=>setImmediate(resolve));
 if(mode==='invalid-signature')assert.deepEqual(f.events,[]);
 if(mode==='wrong-amount')assert.ok(!f.events.includes('core-inquire'));
 if(mode==='inquiry-timeout')assert.ok(!f.events.includes('apply_midtrans_core_observation_v3'));
});

function matureUnpaid(status='cancel',expiryMinutes=16,handlers={}){
 const h=harness({handlers}),now=Date.now();
 h.f.binding.expires_at=new Date(now-expiryMinutes*60000).toISOString();
 h.f.observation.observed_at=new Date(now-500).toISOString();
 h.f.observation.transaction_status=status;
 const close=[],rpcs=h.service.rpc;
 h.service.rpc=(name,args)=>{
   if(name!=='close_midtrans_invoice_v3')return rpcs(name,args);
   const replayed=close.length>0;
   close.push(args);
   return {abortSignal(signal){assert.ok(signal instanceof AbortSignal);assert.equal(signal.aborted,false);return Promise.resolve(handlers.close?.()??{error:null,data:{contract_version:3,invoice_id:h.f.binding.invoice_id,closure_id:id(99),closure_kind:args.p_kind,reservation_released:false,outcome:'closed',reason:null,replayed}});}};
 };
 return {h,close};
}

test('mature provider cancel schedules only after durable ACK; 200 does not wait for closure; retries use same evidence',async()=>{
 const {h,close}=matureUnpaid();const queued=[];
 const api=route(h,work=>{assert.ok(h.events.includes('record_midtrans_status_observation_v2'));queued.push(work);});
 for(let n=0;n<2;n++){
   // Callback says settlement on purpose; only fresh authenticated Core inquiry chooses closure.
   const r=await api.handleMidtransWebhook(request(signed(h)),h.deps);
   assert.equal(r.status,200);assert.equal(await r.text(),'OK');assert.equal(close.length,n);assert.equal(queued.length,n+1);
   await queued[n]();
 }
 assert.deepEqual(close,[0,1].map(()=>({p_invoice_id:h.f.binding.invoice_id,p_observation_id:id(10),p_kind:'provider_cancelled'})));
 assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});

for(const [name,status,age,want] of [['early','cancel',14,200],['pending','pending',16,200],['deny','deny',16,200],['paid','settlement',16,200],['bad auth','cancel',16,400],['failed ACK','cancel',16,503],['late ACK','cancel',16,503]])
 test(`webhook never schedules closure with ${name}`,async()=>{
   let release,entered;
   const gate=new Promise(r=>release=r),started=new Promise(r=>entered=r);
   const handlers=name==='failed ACK'?{record_midtrans_status_observation_v2:()=>({error:{message:'private'},data:null})}:{};
   const {h,close}=matureUnpaid(status,age,handlers);const queued=[];
   if(name==='late ACK'){
     const rpc=h.service.rpc;
     h.service.rpc=async (kind,args)=>{const reply=await rpc(kind,args);if(kind==='record_midtrans_status_observation_v2'){entered();await gate;}return reply;};
   }
   const p=signed(h);if(name==='bad auth')p.signature_key='0'.repeat(128);
   const result=route(h,fn=>queued.push(fn)).handleMidtransWebhook(request(p),{...h.deps,deadlineMs:name==='late ACK'?20:undefined});
   if(name==='late ACK')await started;
   assert.equal((await result).status,want);release();await new Promise(r=>setImmediate(r));
   assert.deepEqual(queued,[]);assert.deepEqual(close,[]);
   if(status==='settlement')assert.ok(h.events.includes('settle_midtrans_invoice_v2'));
 });

test('unavailable post-response scheduler and closure RPC errors never alter a durable 200',async()=>{
 const {h,close}=matureUnpaid('cancel',16,{close:()=>{throw Error('private closure failure');}});
 let attempted=0;
 const unavailable=route(h,()=>{attempted++;throw Error('private scheduling failure');});
 const first=await unavailable.handleMidtransWebhook(request(signed(h)),h.deps);
 assert.equal(first.status,200);assert.equal(await first.text(),'OK');assert.equal(attempted,1);assert.deepEqual(close,[]);
 const queued=[];
 const second=await route(h,fn=>queued.push(fn)).handleMidtransWebhook(request(signed(h)),h.deps);
 assert.equal(second.status,200);assert.equal(await second.text(),'OK');assert.equal(queued.length,1);
 await queued[0]();assert.equal(close.length,1);
});
