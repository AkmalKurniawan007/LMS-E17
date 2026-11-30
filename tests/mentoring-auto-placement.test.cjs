// Offline behavior tests for stage 2-3 wiring: server hooks, sweep, route and buyer/LMS source contracts.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {load,harness,fixture,id}=require('./midtrans-task4-fixtures.cjs');
const placementFile='src/lib/payments/midtrans-mentoring-placement.server.ts';
const RPC='mentoring_auto_place_order_v1';
const ok=data=>({data,error:null});
const off=()=>({data:null,error:{code:'42501',message:'PRIVATE permission detail'}});
const src=f=>fs.readFileSync(f,'utf8');
const noLogs=fn=>async()=>{const old=console.warn;const logs=[];console.warn=(...a)=>logs.push(a.join(' '));try{return {result:await fn(),logs};}finally{console.warn=old;}};

// ---------- helper module
test('placement helper names only the order id and returns bounded outcomes',async()=>{
  const m=load(placementFile);const calls=[];
  const svc=data=>({rpc:(n,a)=>{calls.push([n,a]);return Promise.resolve(data);}});
  const batch=id(60);
  for(const [data,expected] of [[{code:'placed',batch_id:batch,replayed:false},{code:'placed',batchId:batch,replayed:false}],
    [{code:'waiting',reason:'batch_full'},{code:'waiting',reason:'batch_full'}],[{code:'waiting',reason:'queue_pending'},{code:'waiting',reason:'queue_pending'}],
    [{code:'refused',reason:'not_paid'},{code:'refused',reason:'not_paid'}],
    [{code:'unavailable'},{code:'unavailable'}]]) {
    const {result}=await noLogs(()=>m.tryAutoPlaceOrder(svc(ok(data)),id(5)))();
    assert.deepEqual(result,expected);
  }
  assert.ok(calls.length===5&&calls.every(c=>c[0]===RPC&&JSON.stringify(c[1])===JSON.stringify({p_order_id:id(5)})));
});
test('placement helper never throws, never calls with bad ids and logs no details',async()=>{
  const m=load(placementFile);let called=0;
  const bad=[{data:null,error:{message:'PRIVATE db detail'}},{data:{code:'placed',batch_id:'nope',replayed:false},error:null},{data:{code:'waiting',reason:'secret'},error:null},{data:'x',error:null},{error:null},null];
  for(const response of bad){
    const {result,logs}=await noLogs(()=>m.tryAutoPlaceOrder({rpc:()=>Promise.resolve(response)},id(5)))();
    assert.equal(result,null);assert.doesNotMatch(logs.join(' '),/PRIVATE|secret/);
  }
  const {result,logs}=await noLogs(()=>m.tryAutoPlaceOrder({rpc:()=>{throw Error('PRIVATE boom');}},id(5)))();
  assert.equal(result,null);assert.doesNotMatch(logs.join(' '),/PRIVATE/);
  for(const orderId of [undefined,null,'',123,'../x',{},id(5)+'0','A'+id(5).slice(1)]) assert.equal(await m.tryAutoPlaceOrder({rpc:()=>{called++;return Promise.resolve(ok({code:'unavailable'}));}},orderId),null);
  assert.equal(called,0);
  const controller=new AbortController();controller.abort();
  assert.equal(await m.tryAutoPlaceOrder({rpc:()=>{called++;}},id(5),controller.signal),null);assert.equal(called,0);
});

test('OFF permission denial maps to unavailable without exposing database details',async()=>{
  const m=load(placementFile);
  const {result,logs}=await noLogs(()=>m.tryAutoPlaceOrder({rpc:off},id(5)))();
  assert.deepEqual(result,{code:'unavailable'});
  assert.deepEqual(logs,['[mentoring-placement] unavailable']);
});

// ---------- webhook route: after the durable ACK only
function webhookRoute({status=200,paid=id(3),place}){
  const ev=[],scheduled=[];
  const mod=load('src/app/api/webhooks/midtrans/route.ts',{
    'next/server':{after:cb=>{ev.push('after');scheduled.push(cb);}},
    '@/lib/payments/midtrans-webhook.server':{handleMidtransWebhook:async(_r,deps)=>{ev.push('handle');if(paid){deps.onPlacementCandidate?.(paid);}return new Response('ok',{status});}},
    '@/lib/notifications/admin-payment-whatsapp.server':{drainAdminPaymentWhatsapp:async()=>({claimed:0,sent:0,failed:0})},
    '@/lib/payments/midtrans-mentoring-placement.server':{tryAutoPlaceOrderWithServiceClient:async(o)=>{ev.push('place:'+o);if(place)return place();return null;}},
  });
  return {mod,ev,scheduled};
}
const wreq=()=>new Request('http://localhost/api/webhooks/midtrans',{method:'POST',body:'{}'});
test('webhook places a paid order only after a 200 ACK, via after()',async()=>{
  const w=webhookRoute({});const r=await w.mod.POST(wreq());
  assert.equal(r.status,200);assert.deepEqual(w.ev,['handle','after']);
  await w.scheduled[0]();assert.ok(w.ev.includes('place:'+id(3)));
});
for(const status of [400,413,503])test('webhook '+status+' never places',async()=>{
  const w=webhookRoute({status});const r=await w.mod.POST(wreq());assert.equal(r.status,status);
  assert.deepEqual(w.ev,['handle']);
});
test('placement failure cannot change the webhook response or the scheduled work',async()=>{
  const w=webhookRoute({place:()=>{throw Error('PRIVATE placement failure');}});const r=await w.mod.POST(wreq());
  assert.equal(r.status,200);assert.equal(await r.text(),'ok');
  await assert.doesNotReject(async()=>w.scheduled[0]());
});

// ---------- processMidtransNotification hook (v2 invoice and native Core)
function signed(h,extras={}){const p={order_id:h.f.binding.merchant_order_id,status_code:'200',gross_amount:'200000.00',transaction_status:'settlement',...extras};p.signature_key=crypto.createHash('sha512').update(p.order_id+p.status_code+p.gross_amount+h.f.config.signatureSecretKey).digest('hex');return p;}
const request=p=>new Request('http://localhost/api/webhooks/midtrans',{method:'POST',body:JSON.stringify(p)});
function hookRoute(h){return load('src/lib/payments/midtrans-webhook.server.ts',{
  'next/server':{after:()=>{throw Error('after unavailable in fixture');},NextResponse:{json:(d,o)=>Response.json(d,o)}},
  '@/lib/payments/midtrans.server':{verifyMidtransNotification:()=>true,fulfillPaidOrder:async()=>({success:false})},
  '@/utils/supabase/server':{createClient:()=>{throw Error('Forbidden real session')}},
  '@/utils/supabase/admin':{createAdminClient:()=>h.service},
});}
test('a recorded v2 payment reports its order for placement; unpaid does not; a throwing hook is harmless',async()=>{
  const seen=[];
  const paid=harness();
  const r=await hookRoute(paid).handleMidtransWebhook(request(signed(paid)),{...paid.deps,onPlacementCandidate:o=>seen.push(o)});
  assert.equal(r.status,200);assert.deepEqual(seen,[id(3)]);
  const pending=harness();pending.f.observation.transaction_status='pending';
  const r2=await hookRoute(pending).handleMidtransWebhook(request(signed(pending)),{...pending.deps,onPlacementCandidate:o=>seen.push(o)});
  assert.equal(r2.status,200);assert.deepEqual(seen,[id(3)]);
  const thrower=harness();
  const r3=await hookRoute(thrower).handleMidtransWebhook(request(signed(thrower)),{...thrower.deps,onPlacementCandidate:()=>{throw Error('PRIVATE');}});
  assert.equal(r3.status,200);assert.equal(await r3.text(),'OK');
});
function coreCase({outcome='paid',replayed=false}){
  const h=harness();const order=id(8),invoice=id(7),tx=id(42);
  const {midtransCoreConfigIdentity}=load('src/lib/payments/midtrans-checkout-config.server.ts');
  const merchantOrderId='mt3_'+order;
  const b={order_id:order,invoice_id:invoice,created_now:false,gateway_account_id:h.f.config.gatewayAccountId,config_identity:midtransCoreConfigIdentity(h.f.config),
    merchant_code:h.f.config.merchantId,merchant_order_id:merchantOrderId,channel_code:'qris',scope_hash:'a'.repeat(64),amount:200000};
  h.deps.serviceFactory=()=>({rpc(name){return {async abortSignal(){
    if(name==='get_midtrans_core_invoice_binding_v3')return {data:{binding:b,transaction_id:tx},error:null};
    return {data:{invoice_id:invoice,order_id:order,outcome,replayed},error:null};}};}});
  h.deps.inquireCore=async()=>({status:outcome==='paid'?'settlement':'pending',transactionId:tx,paymentType:'qris',observedAt:'2026-11-24T04:00:00.000Z',responseDigest:'c'.repeat(64)});
  return {h,order,payload:signed(h,{order_id:merchantOrderId,transaction_id:id(91)})};
}
for(const replayed of [false,true])test('native Core paid result (replayed='+replayed+') reports the order for placement',async()=>{
  const c=coreCase({replayed});const seen=[];
  const r=await hookRoute(c.h).handleMidtransWebhook(request(c.payload),{...c.h.deps,onPlacementCandidate:o=>seen.push(o)});
  assert.equal(r.status,200);assert.deepEqual(seen,[c.order]);
});
test('native Core pending result never reports a placement candidate',async()=>{
  const c=coreCase({outcome:'pending'});const seen=[];
  const r=await hookRoute(c.h).handleMidtransWebhook(request(c.payload),{...c.h.deps,onPlacementCandidate:o=>seen.push(o)});
  assert.equal(r.status,200);assert.deepEqual(seen,[]);
});

// ---------- cron sweep
function sweep(o={}){
  const f=fixture(),calls=[];
  const service={rpc(name,args){calls.push([name,args]);return {abortSignal(){return this;},then(res,rej){return Promise.resolve().then(()=>{
    switch(name){
      case 'list_midtrans_reconcile_candidates_v3':return ok(o.rows??[{invoice_id:id(7)}]);
      case 'list_mentoring_waiting_orders_v1':if(o.waitingRpc)return o.waitingRpc();return ok(o.waiting??[]);
      case 'midtrans_invoice_binding_v2':return ok({...f.binding,invoice_id:args.p_invoice_id});
      case 'record_midtrans_status_observation_v2':return ok({contract_version:2,invoice_id:args.p_invoice_id,observation_id:id(81),outcome:args.p_observation.transaction_status==='settlement'?'paid_candidate':'unpaid',replayed:false});
      case 'settle_midtrans_invoice_v2':return ok({...f.settlement,invoice_id:args.p_invoice_id});
      case RPC:if(o.place)return o.place(args);return ok({code:'placed',batch_id:id(60),replayed:false});
      default:throw Error('Unexpected '+name);}
  }).then(res,rej);}};}};
  const t=Date.now()-120000;
  const api=load('src/lib/payments/midtrans-reconcile-sweep.server.ts',{'@/utils/supabase/admin':{createAdminClient(){throw Error('no real');}}});
  const run=()=>api.sweepMidtransReconciliation({config:()=>f.config,serviceFactory:()=>service,now:()=>t,
    inquire:async(c,b)=>({...f.observation,invoice_id:b.invoice_id,transaction_status:o.status??'settlement',observed_at:new Date(t).toISOString()})});
  return {f,calls,run};
}
test('sweep places a recorded paid order by its order id, best effort',async()=>{
  const s=sweep();const {result:summary}=await noLogs(()=>s.run())();
  assert.equal(summary.recorded,1);assert.equal(summary.errors,0);
  const placement=s.calls.filter(c=>c[0]===RPC);
  assert.deepEqual(placement,[[RPC,{p_order_id:s.f.binding.order_id}]]);
  assert.ok(s.calls.findIndex(c=>c[0]==='settle_midtrans_invoice_v2')<s.calls.findIndex(c=>c[0]===RPC));
});
test('sweep placement failure never changes the sweep summary',async()=>{
  const good=sweep();const base=(await noLogs(()=>good.run())()).result;
  const bad=sweep({place:()=>{throw Error('PRIVATE placement failure');}});
  const {result,logs}=await noLogs(()=>bad.run())();
  assert.deepEqual(result,base);assert.doesNotMatch(logs.join(' '),/PRIVATE/);
});
test('OFF on both service RPCs leaves the paid sweep result unchanged',async()=>{
  const base=(await noLogs(()=>sweep().run())()).result;
  const s=sweep({place:off,waitingRpc:off});
  const {result,logs}=await noLogs(()=>s.run())();
  assert.equal(result.recorded,1);assert.deepEqual(result,base);
  assert.doesNotMatch(logs.join(' '),/PRIVATE/);
  assert.deepEqual(s.calls.filter(c=>c[0]===RPC).map(c=>c[1]),[{p_order_id:s.f.binding.order_id}]);
});
test('sweep does not place unpaid results',async()=>{
  const s=sweep({status:'pending'});await noLogs(()=>s.run())();
  assert.equal(s.calls.filter(c=>c[0]===RPC).length,0);
});

// ---------- source contracts (buyer + LMS)
test('database contract is only reachable through the audited RPC names',()=>{
  const files=['src/lib/payments/midtrans-mentoring-placement.server.ts','src/lib/payments/midtrans-checkout.server.ts','src/app/api/webhooks/midtrans/route.ts','src/lib/payments/midtrans-reconcile-sweep.server.ts'];
  for(const f of files)assert.doesNotMatch(src(f),/mentoring_place_order_v1|mentoring_fill_queue_internal_v1|mentoring_placement_permits/);
});
test('learner cards read bounded placement status only through the owner RPC',()=>{
  const s=src('src/lib/learner-cards.server.ts');
  assert.match(s,/get_my_mentoring_placements_v1/);
  assert.match(s,/placement/);
});
test('Kelas Saya shows waiting status and links Masuk Kelas to the exact batch',()=>{
  const s=src('src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx');
  assert.match(s,/Menunggu jadwal kelas|waiting_for_schedule/);
  assert.match(s,/\/siswa\/courses\?batch=\$\{encodeURIComponent\(/);
  // Generic link only as the fallback when the bounded placement status is unavailable.
  assert.match(s,/placement\?\.state !== 'placed' && order\.canonicalPayment\?\.placementState === 'active'/);
});
test('Kelas Saya active section lists placed classes from the owner-verified placement, with batch name and exact link',()=>{
  const s=src('src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx').replace(/\r/g,'');
  assert.match(s,/placedClasses/);
  assert.match(s,/placedClasses\.length === 0 && activeOrders\.length === 0/);
  assert.match(s,/batchNames/);
  assert.match(s,/placedClasses\.map/);
  const i=s.indexOf('placedClasses.map((order)');
  const block=s.slice(i,i+3800);
  // Merged card: Masuk Kelas goes to the dashboard (it takes no batch parameter) and carries status, materials and receipt.
  assert.match(block,/href="\/siswa"/);
  assert.doesNotMatch(block,/siswa\/courses/);
  assert.match(block,/tier_label/);
  assert.match(block,/midtransPaymentMessage/);
  assert.match(block,/view_payment_details/);
  assert.doesNotMatch(block,/waiting_for_schedule/);
});
test('LMS course page honors a requested batch only for an owned enrollment, with no silent fallback',()=>{
  const s=src('src/app/(lms)/(dashboard)/siswa/courses/page.tsx').replace(/\r/g,'');
  assert.match(s,/searchParams\.get\('batch'\)/);
  assert.match(s,/requestedBatch/);
  const i=s.indexOf('if (requestedBatch !== null)');
  assert.match(s.slice(i,i+1500),/validEnrollments\.find|validEnrollments\.filter/);
  assert.match(s,/Batch tidak tersedia untuk akun Anda/);
});

// ---------- round 2: retry of already-paid waiting orders
function ownerReconcile(read,status='pending'){
  const h=harness();Object.assign(h.f.read,{invoice_id:id(7),...read});h.f.observation.transaction_status=status;
  const placed=[];const original=h.deps.serviceFactory;
  h.deps.serviceFactory=()=>{const s=original();return {from:s.from,rpc:(n,a)=>{if(n===RPC){placed.push(a);return Promise.resolve(ok({code:'waiting',reason:'no_open_batch'}));}return s.rpc(n,a);}};};
  return {h,placed,run:()=>noLogs(()=>h.app().reconcileMidtransPayment(id(3),h.deps))()};
}
test('owner reconcile retries placement for an order paid earlier that still awaits a class',async()=>{
  const c=ownerReconcile({payment_state:'received',material_state:'available',class_state:'awaiting_placement'});
  const {result}=await c.run();assert.equal(result.success,true);
  assert.deepEqual(c.placed,[{p_order_id:id(3)}]);
});
for(const [name,read] of [['already in a class',{payment_state:'received',material_state:'available',class_state:'active'}],
  ['still unpaid',{payment_state:'awaiting',material_state:'unavailable',class_state:'awaiting_placement'}],
  ['materials unavailable',{payment_state:'received',material_state:'needs_review',class_state:'needs_review'}]])
  test('owner reconcile does not place an order that is '+name,async()=>{
    const c=ownerReconcile(read);await c.run();assert.deepEqual(c.placed,[]);
  });
test('a throwing placement RPC cannot change the owner reconcile result',async()=>{
  const c=ownerReconcile({payment_state:'received',material_state:'available',class_state:'awaiting_placement'});
  const original=c.h.deps.serviceFactory;
  c.h.deps.serviceFactory=()=>{const s=original();return {from:s.from,rpc:(n,a)=>{if(n===RPC)throw Error('PRIVATE');return s.rpc(n,a);}};};
  const {result,logs}=await c.run();assert.equal(result.success,true);assert.doesNotMatch(logs.join(' '),/PRIVATE/);
});
test('OFF on the placement RPC leaves the paid owner reconcile result unchanged',async()=>{
  const read={payment_state:'received',material_state:'available',class_state:'awaiting_placement'};
  const base=(await ownerReconcile(read).run()).result;
  const c=ownerReconcile(read);const original=c.h.deps.serviceFactory;
  c.h.deps.serviceFactory=()=>{const s=original();return {...s,rpc:(n,a)=>n===RPC?Promise.resolve(off()):s.rpc(n,a)};};
  const {result,logs}=await c.run();
  assert.equal(result.success,true);assert.deepEqual(result,base);assert.doesNotMatch(logs.join(' '),/PRIVATE/);
});
test('sweep retries waiting paid orders (bounded, order ids only) after processing candidates',async()=>{
  const waiting=Array.from({length:9},(_,i)=>({order_id:id(300+i)}));
  const s=sweep({rows:[],waiting});const {result}=await noLogs(()=>s.run())();
  assert.equal(result.ok,true);
  assert.deepEqual(s.calls.filter(c=>c[0]===RPC).map(c=>c[1]),waiting.slice(0,5).map(w=>({p_order_id:w.order_id})));
  const names=s.calls.map(c=>c[0]);assert.ok(names.indexOf('list_mentoring_waiting_orders_v1')>names.indexOf('list_midtrans_reconcile_candidates_v3'));
});
test('sweep retry list failure or junk never changes the summary',async()=>{
  const base=(await noLogs(()=>sweep({rows:[]}).run())()).result;
  for(const waiting of [()=>{throw Error('PRIVATE');},()=>ok('junk'),()=>ok([null,{order_id:'bad'}])]){
    const s=sweep({rows:[],waitingRpc:waiting});const {result,logs}=await noLogs(()=>s.run())();
    assert.deepEqual(result,base);assert.doesNotMatch(logs.join(' '),/PRIVATE/);
    assert.equal(s.calls.filter(c=>c[0]===RPC).length,0);
  }
});

// ---------- round 2: placement-bound enrollments give a clear Indonesian message
const dir='src/app/(lms)/(dashboard)/admin/';
const writerFiles=[dir+'batches/[batchId]/page.tsx',dir+'students/page.tsx',dir+'marketing/actions.ts'];
function lockedMessageFn(file){
  const text=src(file).replace(/\r/g,'');
  const m=text.match(/\/\/ placement-lock-message:start\n([\s\S]*?)\/\/ placement-lock-message:end/);
  assert.ok(m,file+' has the helper');
  const js=require('typescript').transpileModule(m[1]+'\nmodule.exports=placementLockedMessage;',{compilerOptions:{module:'commonjs',target:'es2022'}}).outputText;
  const mod={exports:{}};new Function('module',js)(mod);return {fn:mod.exports,text:m[1]};
}
test('the same placement-lock helper in each Admin writer maps guard errors to one Indonesian message',()=>{
  const bodies=new Set();
  for(const file of writerFiles){
    const {fn,text}=lockedMessageFn(file);bodies.add(text);
    for(const message of ['Exact canonical placement authorization required','Placement cannot overwrite enrollment provenance','Immutable canonical placement enrollment',
      'Cannot update enrollment record bound to canonical order 123','Canonical checkout orders require explicit benefit authorization'])
      assert.equal(fn({message},'fallback'),'Peserta ini terdaftar dari pembelian paket; perubahan status belum didukung.',file+': '+message);
    for(const e of [{message:'permission denied for table enrollments'},null,undefined,{message:5},{}]) assert.equal(fn(e,'fallback'),'fallback');
  }
  assert.equal(bodies.size,1,'the three copies are identical');
});
test('the three Admin enrollment writers actually use the mapped message',()=>{
  const batch=src(writerFiles[0]),students=src(writerFiles[1]),actions=src(writerFiles[2]);
  assert.match(batch,/placementLockedMessage\(error, "Gagal mengeluarkan siswa: " \+ error\.message\)/);
  assert.match(students,/placementLockedMessage\(error, "Gagal merubah status: " \+ error\.message\)/);
  assert.equal((actions.match(/placementLockedMessage\(/g)||[]).length,3); // definition + two error returns
  assert.equal(((actions.match(/@\/lib\/enrollment-placement-error/g)||[]).length),0);
});
