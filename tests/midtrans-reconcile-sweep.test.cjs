// Run actual worker/route source with fake Supabase + provider, never live endpoints.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,fixture,id}=require('./midtrans-task4-fixtures.cjs');
const workerFile='src/lib/payments/midtrans-reconcile-sweep.server.ts';
const routeFile='src/app/api/cron/midtrans-reconcile/route.ts';
const selector='list_midtrans_reconcile_candidates_v3';
const coreSelector='list_midtrans_core_reconcile_candidates_v3';
const coreRow=n=>({order_id:id(100+n),invoice_id:id(n)});
const bindingRpc='midtrans_invoice_binding_v2';
const obsRpc='record_midtrans_status_observation_v2';
const closeRpc='close_midtrans_invoice_v3';
const settleRpc='settle_midtrans_invoice_v2';
const ok=data=>({data,error:null});
const fakeError=()=>({data:null,error:{message:'PRIVATE db details and keys'}});
const row=(n=7)=>({invoice_id:id(n)});
const xhr=(method='GET',headers={},search='')=>new Request('https://uat.example/api/cron/midtrans-reconcile'+search,{method,headers});
const actualNow=Date.now()-120_000;
const expiry=new Date(actualNow-16*60_000).toISOString();
const tomorrow=86_400_000;
const slotOf=ms=>Math.floor(ms/86_400_000)+Math.floor((ms%86_400_000)/60_000);
const summary={ok:true,selected:0,processed:0,recorded:0,closed:0,review:0,skipped:0,errors:0,timedOut:false};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

function fake(o={}) {
  const f=fixture(), contacts=[],signals=[];
  const bindings=k=>({...f.binding,invoice_id:k,expires_at:expiry});
  const invoke=(name,args,signal)=>{
    if(o.rpc?.[name])return o.rpc[name](args,signal,bindings);
    switch(name) {
      case selector: return ok(o.rows??[]);
      case coreSelector: return ok(o.coreRows??[]);
      case bindingRpc: return ok(bindings(args.p_invoice_id));
      case obsRpc: {
        const status=args.p_observation.transaction_status;
        return ok({contract_version:2,invoice_id:args.p_invoice_id,observation_id:id(81),outcome:status==='settlement'?'paid_candidate':status==='refund'?'needs_review':'unpaid',replayed:false});
      }
      case closeRpc: return ok({contract_version:3,closure_id:id(82),invoice_id:args.p_invoice_id,closure_kind:args.p_kind,reservation_released:false,outcome:'closed',reason:null,replayed:false});
      case settleRpc: return ok({...f.settlement,invoice_id:args.p_invoice_id});
      default: throw Error('Unexpected mutation or selector '+name);
    }
  };
  const service={rpc(name,args){
    contacts.push([name,args]);let signal;
    return {abortSignal(s){signal=s;signals.push([name,s]);return this;},then(resolve,reject){return Promise.resolve().then(()=>invoke(name,args,signal)).then(resolve,reject);}};
  }};
  const deps={config:()=>o.config?o.config(f.config):f.config,serviceFactory:()=>{contacts.push(['service']);return service;},
    inquire:async (config,b,signal)=>{
      assert.equal(config,f.config);contacts.push(['CORE_GET',b.invoice_id]);
      if(o.inquire)return o.inquire(f,b,signal);
      return {...f.observation,invoice_id:b.invoice_id,transaction_status:'cancel',observed_at:new Date(actualNow).toISOString()};
    },now:()=>o.now??actualNow,deadlineMs:o.deadlineMs,signal:o.signal};
  const api=load(workerFile,{
    '@/utils/supabase/admin':{createAdminClient(){throw Error('No real Supabase in test');}},
    './midtrans-checkout.server':{reconcileMidtransCoreInvoiceForSweep:async (orderId,invoiceId,opts)=>{
      contacts.push(['CORE_V3',orderId,invoiceId]);
      assert.equal(opts.config(),f.config);assert.equal(opts.serviceFactory(),service);
      assert.equal(opts.signal,signals.find(([name])=>name===coreSelector)[1]);
      return o.reconcileCore ? o.reconcileCore(invoiceId,opts.signal) : {ok:true,outcome:'pending'};
    }},
  });
  return {f,contacts,signals,run:()=>api.sweepMidtransReconciliation(deps)};
}

function route(t, opts={}) {
  const original=process.env.CRON_SECRET;
  if(Object.hasOwn(opts,'secret')){if(opts.secret===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=opts.secret;}
  else process.env.CRON_SECRET='dummy-cron-only';
  t.after(()=>{if(original===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=original;});
  const calls=[];
  const api=load(routeFile,{
    '@/lib/payments/midtrans-reconcile-sweep.server':{sweepMidtransReconciliation:async opts2=>{calls.push(['sweep',opts2]);if(opts.error)throw Error('PRIVATE raw sweep error');return opts.result??summary;}},
    '@/utils/marketing-admin-auth':{verifyMarketingAdmin:async()=>{calls.push(['admin']);return opts.auth??{ok:false,status:401,error:'PRIVATE auth detail'};}},
  });
  return {api,calls};
}

test('exact selector args use one trusted Sandbox binding and daily rotating UTC slot',async()=>{
  const time=Date.UTC(2026,10,20,23,59,59,999);
  for(const ms of [time,time+1,time+tomorrow+1]){
    const h=fake({now:ms});assert.deepEqual(await h.run(),summary);
    assert.deepEqual(h.contacts,[['service'],[selector,{p_gateway_account_id:h.f.config.gatewayAccountId,p_config_identity:h.f.config.configIdentity,p_merchant_code:h.f.config.merchantId,p_slot:slotOf(ms)}],[coreSelector,{p_gateway_account_id:h.f.config.gatewayAccountId,p_config_identity:load('src/lib/payments/midtrans-checkout-config.server.ts').midtransCoreConfigIdentity(h.f.config),p_merchant_code:h.f.config.merchantId}],['list_mentoring_waiting_orders_v1',{}]]);
    assert.equal(h.signals[0][0],selector);
  }
  assert.equal(slotOf(time+tomorrow+1)-slotOf(time+1),1);
});

test('Core runs after SNAP, uses the exact Core identity/order/invoice and isolates item errors',async()=>{
  const placement='mentoring_auto_place_order_v1';
  const h=fake({rows:[row()],coreRows:[21,22,23,24,25,26].map(coreRow),rpc:{[placement]:()=>ok({code:'waiting',reason:'no_open_batch'})},reconcileCore:async invoiceId=>{
    if(invoiceId===id(21))throw Error('mock exception');
    if(invoiceId===id(22))return {ok:false};
    return {ok:true,outcome:['paid','closed','needs_review','pending'][[23,24,25,26].map(id).indexOf(invoiceId)]};
  }});
  assert.deepEqual(await h.run(),{...summary,selected:7,processed:7,closed:2,recorded:1,review:1,skipped:1,errors:2});
  const coreIndex=h.contacts.findIndex(([n])=>n===coreSelector);
  assert.ok(coreIndex>h.contacts.findIndex(([n])=>n===closeRpc));
  const {midtransCoreConfigIdentity}=load('src/lib/payments/midtrans-checkout-config.server.ts');
  assert.deepEqual(h.contacts[coreIndex],[coreSelector,{p_gateway_account_id:h.f.config.gatewayAccountId,p_config_identity:midtransCoreConfigIdentity(h.f.config),p_merchant_code:h.f.config.merchantId}]);
  assert.deepEqual(h.contacts.filter(([n])=>n==='CORE_V3'),[21,22,23,24,25,26].map(n=>['CORE_V3',id(100+n),id(n)]));
  assert.deepEqual(h.contacts.filter(([n])=>n===placement),[[placement,{p_order_id:id(123)}]]);
});

test('missing Core RPC logs once per run and does not fail or undo SNAP',async t=>{
  const warning=t.mock.method(console,'warn',()=>{});
  for(const code of ['PGRST202','42883']){
    const h=fake({rows:[row()],rpc:{[coreSelector]:()=>({data:null,error:{code,message:'PRIVATE db detail'}})}});
    assert.deepEqual(await h.run(),{...summary,selected:1,processed:1,closed:1});
    assert.ok(!h.contacts.some(([n])=>n==='CORE_V3'));
  }
  assert.equal(warning.mock.callCount(),2);
  assert.doesNotMatch(JSON.stringify(warning.mock.calls.map(call=>call.arguments)),/PRIVATE/);
});

test('Core selection fails closed on unrelated errors, excess rows or malformed/duplicate IDs',async()=>{
  for(const response of [fakeError(),ok(Array.from({length:21},(_,i)=>coreRow(i))),ok([{...coreRow(1),order_id:'wrong'}]),ok([coreRow(1),coreRow(1)]),ok([{...coreRow(1),extra:'forbidden'}])]){
    const h=fake({rpc:{[coreSelector]:()=>response}});
    assert.deepEqual(await h.run(),{...summary,ok:false});
    assert.ok(!h.contacts.some(([n])=>n==='CORE_V3'));
  }
});

test('Core shares the run deadline, stops launching items and ignores late completions',async()=>{
  const hold=deferred();let sharedSignal;
  const h=fake({coreRows:[21,22,23,24].map(coreRow),deadlineMs:40,reconcileCore:async (invoiceId,signal)=>{
    sharedSignal=signal;await hold.promise;return {ok:true,outcome:'paid'};
  }});
  assert.deepEqual(await h.run(),{...summary,ok:false,timedOut:true,selected:4});
  assert.equal(sharedSignal.aborted,true);
  hold.resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.contacts.filter(([n])=>n==='CORE_V3').length,3);
});

test('unissued config and invalid clock fail closed before constructing a service client',async()=>{
  for(const opts of [{config:c=>({...c})},{now:NaN},{now:-1}]){
    const h=fake(opts);const r=await h.run();assert.deepEqual(r,{...summary,ok:false});assert.deepEqual(h.contacts,[]);
  }
});

for(const [name,data] of [
  ['not array',{invoice_id:id(7)}],['null',null],['extra field',[{...row(),buyer:'PRIVATE'}]],['wrong id',[{invoice_id:'wrong'}]],
  ['duplicate',[row(),row()]],['beyond cap',Array.from({length:21},(_,i)=>row(100+i))],['mixed malformed',[row(),{bad:true}]],
])test(`selector rejects ${name} before binding or inquiry`,async()=>{
  const h=fake({rpc:{[selector]:()=>ok(data)}});assert.deepEqual(await h.run(),{...summary,ok:false});assert.deepEqual(h.contacts.map(x=>x[0]),['service',selector]);
});

test('selection RPC error/ambiguous acknowledgement never uses data',async()=>{
  for(const response of [fakeError(),{data:[row()]},{data:[row()],error:false}]){
    const h=fake({rpc:{[selector]:()=>response}});assert.equal((await h.run()).ok,false);assert.deepEqual(h.contacts.map(x=>x[0]),['service',selector]);
  }
});

test('rebinds exact ID, inquires Core, then records and closes using durable ACK only',async()=>{
  const h=fake({rows:[row()]});const r=await h.run();assert.deepEqual(r,{...summary,selected:1,processed:1,closed:1});
  assert.deepEqual(h.contacts.map(x=>x[0]),['service',selector,bindingRpc,'CORE_GET',obsRpc,closeRpc,coreSelector,'list_mentoring_waiting_orders_v1']);
  assert.deepEqual(h.contacts[2][1],{p_invoice_id:id(7)});
  assert.deepEqual(h.contacts.find(([name])=>name===closeRpc)[1],{p_invoice_id:id(7),p_observation_id:id(81),p_kind:'provider_cancelled'});
  assert.ok(h.signals.every(([,s])=>s===h.signals[0][1]));
  assert.deepEqual(h.signals.map(([n])=>n),[selector,bindingRpc,obsRpc,closeRpc,coreSelector,'list_mentoring_waiting_orders_v1']);
});

for(const [name,patch] of [['invoice',{invoice_id:id(999)}],['merchant',{merchant_code:'wrong'}],['gateway',{gateway_account_id:id(999)}],['config',{config_identity:'WRONG'}],['environment',{environment:'production'}]])
  test(`wrong ${name} binding cannot start inquiry and does not stop next candidate`,async()=>{
    const h=fake({rows:[row(),row(70)],rpc:{[bindingRpc]:({p_invoice_id:k},_s,b)=>ok(k===id(7)?{...b(k),...patch}:b(k))}});
    assert.deepEqual(await h.run(),{...summary,selected:2,processed:2,closed:1,errors:1});
    assert.deepEqual(h.contacts.filter(([n])=>n==='CORE_GET'),[['CORE_GET',id(70)]]);
  });

test('if every candidate fails, report unavailable instead of a successful empty-looking sweep',async()=>{
  const h=fake({rows:[row(),row(70)],rpc:{[bindingRpc]:fakeError}});
  assert.deepEqual(await h.run(),{...summary,ok:false,selected:2,processed:2,errors:2});
  assert.equal(h.contacts.filter(([n])=>n===bindingRpc).length,2);
  assert.equal(h.contacts.some(([n])=>n==='CORE_GET'),false);
});

test('counts only non-replayed closures, preserves paid settlement, and distinguishes review/skip/error',async()=>{
  const statusById=new Map([[id(7),'settlement'],[id(8),'refund'],[id(9),'pending'],[id(10),'cancel'],[id(11),'cancel'],[id(12),'cancel']]);
  const h=fake({rows:[7,8,9,10,11,12].map(row),inquire:async(f,b)=>({...f.observation,invoice_id:b.invoice_id,transaction_status:statusById.get(b.invoice_id),observed_at:new Date(actualNow).toISOString()}),rpc:{[closeRpc]:a=>{
    if(a.p_invoice_id===id(12))return fakeError();
    const replayed=a.p_invoice_id===id(10);
    return ok({contract_version:3,closure_id:replayed?id(82):null,invoice_id:a.p_invoice_id,closure_kind:a.p_kind,reservation_released:false,outcome:replayed?'closed':'not_eligible',reason:replayed?null:'status_mismatch',replayed});
  }}});
  assert.deepEqual(await h.run(),{...summary,selected:6,processed:6,recorded:1,review:2,skipped:2,errors:1});
  assert.equal(h.contacts.filter(([n])=>n===settleRpc).length,1);
  assert.equal(h.contacts.filter(([n])=>n===closeRpc).length,3);
});

test('bounds concurrency to three and processes at most the twenty selected invoices',async()=>{
  let active=0,max=0,arrived=0;const firstWave=deferred(),release=deferred();
  const h=fake({rows:Array.from({length:20},(_,i)=>row(100+i)),inquire:async(f,b)=>{
    active++;max=Math.max(max,active);if(++arrived===3)firstWave.resolve();await release.promise;active--;
    return {...f.observation,invoice_id:b.invoice_id,transaction_status:'pending',observed_at:new Date(actualNow).toISOString()};
  }});
  const running=h.run();await firstWave.promise;assert.equal(arrived,3);release.resolve();
  assert.deepEqual(await running,{...summary,selected:20,processed:20,skipped:20});assert.equal(max,3);assert.equal(arrived,20);
});

test('deadline ends stalled selection, forwards cancellation, and late selection never starts invoice work',async()=>{
  const hold=deferred();const h=fake({deadlineMs:20,rpc:{[selector]:()=>hold.promise}});
  const r=await h.run();assert.deepEqual(r,{...summary,ok:false,timedOut:true});assert.equal(h.signals[0][1].aborted,true);
  hold.resolve(ok([row()]));await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(h.contacts.map(([n])=>n),['service',selector]);
});

test('deadline returns stable partial counts and permits no writes after a late Core inquiry',async()=>{
  const hold=deferred();let started=0;
  const h=fake({deadlineMs:30,rows:[7,8,9,10,11].map(row),inquire:async(f,b)=>{
    started++;if(b.invoice_id!==id(7))await hold.promise;
    return {...f.observation,invoice_id:b.invoice_id,transaction_status:'cancel',observed_at:new Date(actualNow).toISOString()};
  }});
  const r=await h.run();assert.deepEqual(r,{...summary,ok:false,selected:5,processed:1,closed:1,timedOut:true});
  assert.equal(started,4);assert.equal(h.contacts.filter(([n])=>n===obsRpc).length,1);assert.equal(h.contacts.filter(([n])=>n===closeRpc).length,1);
  const before={...r};hold.resolve();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(r,before);assert.equal(started,4);assert.equal(h.contacts.filter(([n])=>n===obsRpc).length,1);
});

test('passes the sweep signal to Core inquiry and aborts it on deadline',async()=>{
  let inquireSignal;
  const h=fake({deadlineMs:20,rows:[row()],inquire:(_f,_b,signal)=>{inquireSignal=signal;return deferred().promise;}});
  assert.equal((await h.run()).timedOut,true);
  assert.equal(inquireSignal,h.signals[0][1]);assert.equal(inquireSignal.aborted,true);
});

test('external cancellation propagates before any further work',async()=>{
  const c=new AbortController();c.abort();const skipped=fake({rows:[row()],signal:c.signal});assert.deepEqual(await skipped.run(),{...summary,ok:false});assert.deepEqual(skipped.contacts,[]);
  const d=new AbortController(),hold=deferred(),started=deferred();
  const h=fake({rows:[row()],signal:d.signal,rpc:{[bindingRpc]:()=>{started.resolve();return hold.promise;}}});
  const running=h.run();await started.promise;d.abort();const r=await running;assert.deepEqual(r,{...summary,ok:false,selected:1});
  hold.resolve(ok({...h.f.binding,expires_at:expiry}));await new Promise(resolve=>setImmediate(resolve));assert.equal(h.contacts.some(([n])=>n==='CORE_GET'),false);
});

test('route trusts correct Bearer for GET and passes only request signal to worker',async t=>{
  const h=route(t);const req=xhr('GET',{authorization:'Bearer dummy-cron-only'});const res=await h.api.GET(req);
  assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');assert.deepEqual(await res.json(),summary);
  assert.deepEqual(h.calls,[['sweep',{signal:req.signal}]]);
});

for(const [name,method,headers,search,want] of [
  ['missing Bearer GET','GET',{},'',401],['spoof cron header','GET',{'x-vercel-cron':'1'},'',401],['wrong Bearer','GET',{authorization:'Bearer wrong'},'',401],
  ['legacy URL secret','GET',{},'?secret=dummy-cron-only',400],['caller controls','GET',{authorization:'Bearer dummy-cron-only'},'?limit=3&slot=0',400],
  ['off-origin POST','POST',{origin:'https://evil.example'},'',403],['missing Origin POST','POST',{},'',403],['auto HEAD must not mutate','HEAD',{authorization:'Bearer dummy-cron-only'},'',405],
])test(`route rejects ${name} before the worker or admin lookup`,async t=>{
  const h=route(t,{auth:{ok:true}});const res=await h.api[method==='POST'?'POST':'GET'](xhr(method,headers,search));
  assert.equal(res.status,want);assert.equal(res.headers.get('cache-control'),'no-store');assert.deepEqual(h.calls,[]);
});

test('missing configured secret never matches a Bearer',async t=>{
  const h=route(t,{secret:undefined});assert.equal((await h.api.GET(xhr('GET',{authorization:'Bearer undefined'}))).status,401);assert.deepEqual(h.calls,[]);
});

test('valid scheduler POST does not depend on cookies or an Origin header',async t=>{
  const h=route(t);const req=xhr('POST',{authorization:'Bearer dummy-cron-only'});
  assert.equal((await h.api.POST(req)).status,200);assert.deepEqual(h.calls,[['sweep',{signal:req.signal}]]);
});

test('admin POST same-origin checks fresh authority before running',async t=>{
  const h=route(t,{auth:{ok:true}});const req=xhr('POST',{origin:'https://uat.example'});
  const res=await h.api.POST(req);assert.equal(res.status,200);assert.deepEqual(h.calls,[['admin'],['sweep',{signal:req.signal}]]);
});

test('same-origin non-admin gets only a sanitized denial',async t=>{
  const h=route(t,{auth:{ok:false,status:403,error:'PRIVATE auth detail'}});const res=await h.api.POST(xhr('POST',{origin:'https://uat.example'}));
  assert.equal(res.status,403);assert.doesNotMatch(await res.text(),/PRIVATE/);assert.deepEqual(h.calls,[['admin']]);
});

for(const [name,opts] of [['timeout',{result:{...summary,ok:false,timedOut:true}}],['infra unavailable',{result:{...summary,ok:false}}],['crash',{error:true}]])
  test(`route surfaces ${name} with 503 and sanitized body`,async t=>{
    const h=route(t,opts);const res=await h.api.GET(xhr('GET',{authorization:'Bearer dummy-cron-only'}));
    assert.equal(res.status,503);assert.equal(res.headers.get('cache-control'),'no-store');assert.doesNotMatch(await res.text(),/PRIVATE|dummy-cron-only/);
  });
