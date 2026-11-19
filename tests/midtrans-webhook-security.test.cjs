const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {load,harness,id}=require('./midtrans-task4-fixtures.cjs');
function signed(h,extras={}){const p={order_id:h.f.binding.merchant_order_id,status_code:'200',gross_amount:'200000.00',transaction_status:'settlement',...extras};p.signature_key=crypto.createHash('sha512').update(p.order_id+p.status_code+p.gross_amount+h.f.config.signatureSecretKey).digest('hex');return p;}
function request(p){return new Request('http://localhost/api/webhooks/midtrans',{method:'POST',body:JSON.stringify(p)});}
function route(h){return load('src/lib/payments/midtrans-webhook.server.ts',{
 'next/server':{NextResponse:{json:(data,opts)=>Response.json(data,opts)}},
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
