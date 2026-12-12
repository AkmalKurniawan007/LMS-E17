'use strict';
// Admin payment WhatsApp: sender, formatter, drain, cron + webhook routes. Fake fetch/RPC only; no network/DB.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');

function load(file,mocks={},cache=new Map()){
 const absolute=path.resolve(root,file);
 if(cache.has(absolute))return cache.get(absolute).exports;
 const mod=new Module(absolute,module);cache.set(absolute,mod);mod.filename=absolute;mod.paths=module.paths;
 mod.require=key=>{
  if(Object.hasOwn(mocks,key))return mocks[key];
  if(key==='server-only')return {};
  if(key==='node:crypto')return require(key);
  if(key==='./whatsapp-sender.server')return load('src/lib/notifications/whatsapp-sender.server.ts',mocks,cache);
  if(key.startsWith('@/lib/notifications/'))return load('src/lib/notifications/'+key.split('/').at(-1)+'.ts',mocks,cache);
  throw Error('Forbidden dependency: '+key);
 };
 mod._compile(ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,absolute);
 return mod.exports;
}
const forbiddenAdmin={'@/utils/supabase/admin':{createAdminClient:()=>{throw Error('Forbidden real service')}}};
const sender=()=>load('src/lib/notifications/whatsapp-sender.server.ts');
const drainMod=()=>load('src/lib/notifications/admin-payment-whatsapp.server.ts',forbiddenAdmin);

const TOKEN='SECRETTOKEN_abc123XYZ';
const T1='6281234567890',T2='6289876543210';
const env=(extra={})=>({WHATSAPP_PROVIDER:'fonnte',FONNTE_TOKEN:TOKEN,FONNTE_ADMIN_TARGETS:`${T1}, ${T2}`,...extra});
const secretFree=(value)=>{const s=typeof value==='string'?value:JSON.stringify(value);for(const x of [TOKEN,T1,T2,'Bearer'])assert.ok(!s.includes(x),'secret leaked: '+x);};
function fakeFetch(impl){const calls=[];const f=async(url,init)=>{calls.push({url,init});return impl(url,init);};f.calls=calls;return f;}
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const row=(o={})=>({delivery_id:'00000000-0000-4000-8000-000000000001',program_name:'OutSystems Developer',tier_label:'Mentoring Plus',amount:899000,order_ref:'a069c044',settled_at:'2026-11-20T02:59:30.000Z',environment:'sandbox',attempts:1,...o});

test('format matches spec example exactly (sandbox header, id-ID amount, WIB)',()=>{
 assert.equal(drainMod().formatAdminPaymentMessage(row()),[
  '💰 Pembayaran masuk (Sandbox)',
  'Program: OutSystems Developer — Mentoring Plus',
  'Nominal: Rp899.000',
  'Order: #a069c044',
  'Waktu: 20 Nov 2026 09:59 WIB',
  'Cek detail di dashboard admin E17.',
 ].join('\n'));
});
test('format production header has no Sandbox marker; large amount grouped',()=>{
 const m=drainMod().formatAdminPaymentMessage(row({environment:'production',amount:12500000,settled_at:'2026-12-31T17:30:00Z'}));
 assert.ok(m.startsWith('💰 Pembayaran masuk\n'));assert.ok(m.includes('Nominal: Rp12.500.000\n'));assert.ok(m.includes('Waktu: 01 Jan 2027 00:30 WIB'));
});
test('format: newlines/control chars collapsed, long names capped at 120, 6 lines',()=>{
 const m=drainMod().formatAdminPaymentMessage(row({program_name:'Evil\nOrder: #ffffffff\r\n\tX'+'A'.repeat(300),tier_label:'Tier\u0000\u2028Z'}));
 const lines=m.split('\n');assert.equal(lines.length,6);
 const program=lines[1].slice('Program: '.length);assert.ok(program.length<=120,'len '+program.length);
 assert.ok(lines[1].startsWith('Program: Evil Order: #ffffffff X'));
 assert.equal(lines[3],'Order: #a069c044');
});
test('format tolerates missing tier/invalid fields without throwing and never shows non-hex order ref',()=>{
 const m=drainMod().formatAdminPaymentMessage(row({tier_label:null,amount:null,settled_at:'nope',order_ref:'x\ny@mail'}));
 assert.ok(m.includes('Program: OutSystems Developer\n'));assert.ok(m.includes('Nominal: -\n'));assert.ok(m.includes('Waktu: -\n'));assert.ok(m.includes('Order: #-\n'));
});

test('send success: one POST to Fonnte with Authorization token, form target+message, providerRef sanitized',async()=>{
 const f=fakeFetch(()=>json({status:true,id:['80367170'],process:'pending'}));
 const r=await sender().sendWhatsappText('hello',{fetch:f,env:env()});
 assert.deepEqual(r,{ok:true,providerRef:'80367170'});assert.equal(f.calls.length,1);
 const {url,init}=f.calls[0];assert.equal(url,'https://api.fonnte.com/send');assert.equal(init.method,'POST');
 assert.equal(new Headers(init.headers).get('authorization'),TOKEN);
 const body=new URLSearchParams(init.body.toString());assert.equal(body.get('target'),`${T1},${T2}`);assert.equal(body.get('message'),'hello');
 assert.ok(init.signal instanceof AbortSignal);
});
test('send: HTTP 500 maps to http_500, no retry',async()=>{
 const f=fakeFetch(()=>new Response('boom '+TOKEN,{status:500}));
 assert.deepEqual(await sender().sendWhatsappText('x',{fetch:f,env:env()}),{ok:false,code:'http_500'});assert.equal(f.calls.length,1);
});
test('send: HTTP 200 with status:false is provider_rejected',async()=>{
 const f=fakeFetch(()=>json({status:false,reason:'invalid token '+TOKEN}));
 assert.deepEqual(await sender().sendWhatsappText('x',{fetch:f,env:env()}),{ok:false,code:'provider_rejected'});
});
test('send: non-JSON or status non-boolean is invalid_response',async()=>{
 for(const res of [()=>new Response('<html>',{status:200}),()=>json({status:'true'})]){
  assert.deepEqual(await sender().sendWhatsappText('x',{fetch:fakeFetch(res),env:env()}),{ok:false,code:'invalid_response'});
 }
});
test('send: network error and generic error codes; error text never surfaces',async()=>{
 const net=fakeFetch(()=>{throw new TypeError('fetch failed '+TOKEN);});
 const r1=await sender().sendWhatsappText('x',{fetch:net,env:env()});assert.deepEqual(r1,{ok:false,code:'network'});
 const other=fakeFetch(()=>{throw new Error('weird '+TOKEN);});
 assert.deepEqual(await sender().sendWhatsappText('x',{fetch:other,env:env()}),{ok:false,code:'other'});
});
test('send: 10s timeout aborts and maps to timeout',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let seen;const f=fakeFetch((url,init)=>new Promise((_,reject)=>{seen=init.signal;init.signal.addEventListener('abort',()=>{const e=new Error('aborted');e.name='AbortError';reject(e);});}));
 const p=sender().sendWhatsappText('x',{fetch:f,env:env()});
 await Promise.resolve();t.mock.timers.tick(9999);await Promise.resolve();assert.equal(seen.aborted,false);
 t.mock.timers.tick(1);assert.deepEqual(await p,{ok:false,code:'timeout'});
});
for(const [name,e] of [
 ['provider missing',env({WHATSAPP_PROVIDER:undefined})],['provider other',env({WHATSAPP_PROVIDER:'twilio'})],
 ['token missing',env({FONNTE_TOKEN:''})],['token whitespace',env({FONNTE_TOKEN:'ab cd'})],
 ['targets missing',env({FONNTE_ADMIN_TARGETS:undefined})],['targets empty',env({FONNTE_ADMIN_TARGETS:' , '})],
 ['targets malformed',env({FONNTE_ADMIN_TARGETS:`${T1},08123`})],['targets non-digit',env({FONNTE_ADMIN_TARGETS:'62812345678x'})],
])test('config_missing without network: '+name,async()=>{
 const f=fakeFetch(()=>{throw Error('network forbidden');});
 const r=await sender().sendWhatsappText('x',{fetch:f,env:e});assert.deepEqual(r,{ok:false,code:'config_missing'});assert.equal(f.calls.length,0);
});

function fakeClient({claim,complete}={}){
 const calls=[];
 return {calls,rpc:async(name,args)=>{calls.push({name,args:JSON.parse(JSON.stringify(args))});
  if(name==='claim_admin_whatsapp_deliveries_v1')return claim?claim(args):{data:[row()],error:null};
  if(name==='complete_admin_whatsapp_delivery_v1')return complete?complete(args):{data:args.p_ok?'sent':'failed',error:null};
  throw Error('Unexpected RPC '+name);
 }};
}
test('drain happy path: claim(limit clamp) → send → complete sent',async()=>{
 const c=fakeClient({claim:()=>({data:[row(),row({delivery_id:'00000000-0000-4000-8000-000000000002',environment:'production'})],error:null})});
 const f=fakeFetch(()=>json({status:true,id:['1']}));
 const r=await drainMod().drainAdminPaymentWhatsapp({limit:99,deps:{client:c,fetch:f,env:env()}});
 assert.deepEqual(r,{claimed:2,sent:2,failed:0});
 assert.deepEqual(c.calls[0],{name:'claim_admin_whatsapp_deliveries_v1',args:{p_limit:20}});
 assert.deepEqual(c.calls[1],{name:'complete_admin_whatsapp_delivery_v1',args:{p_delivery_id:row().delivery_id,p_ok:true,p_provider_ref:'1',p_error_code:null}});
 assert.equal(f.calls.length,2);assert.ok(new URLSearchParams(f.calls[0].init.body.toString()).get('message').includes('(Sandbox)'));
});
test('drain default limit and lower clamp',async()=>{
 for(const [limit,expected] of [[undefined,10],[0,1],[-5,1],[Number.NaN,10],[3.7,3]]){
  const c=fakeClient({claim:()=>({data:[],error:null})});
  assert.deepEqual(await drainMod().drainAdminPaymentWhatsapp({limit,deps:{client:c,fetch:fakeFetch(()=>json({status:true})),env:env()}}),{claimed:0,sent:0,failed:0});
  assert.equal(c.calls[0].args.p_limit,expected);
 }
});
test('drain missing config: no fetch, each claimed row completed failed config_missing',async()=>{
 const c=fakeClient();const f=fakeFetch(()=>{throw Error('network forbidden');});
 const r=await drainMod().drainAdminPaymentWhatsapp({deps:{client:c,fetch:f,env:{}}});
 assert.deepEqual(r,{claimed:1,sent:0,failed:1});assert.equal(f.calls.length,0);
 assert.deepEqual(c.calls[1].args,{p_delivery_id:row().delivery_id,p_ok:false,p_provider_ref:null,p_error_code:'config_missing'});
});
test('drain provider failures complete with sanitized codes',async()=>{
 for(const [res,code] of [[()=>new Response('x',{status:500}),'http_500'],[()=>json({status:false}),'provider_rejected']]){
  const c=fakeClient();const r=await drainMod().drainAdminPaymentWhatsapp({deps:{client:c,fetch:fakeFetch(res),env:env()}});
  assert.deepEqual(r,{claimed:1,sent:0,failed:1});assert.equal(c.calls[1].args.p_error_code,code);assert.equal(c.calls[1].args.p_ok,false);
 }
});
test('drain never throws: claim error, claim throw, client factory throw, complete error, bad rows',async(t)=>{
 const logs=[];for(const m of ['error','warn','log','info'])t.mock.method(console,m,(...a)=>logs.push(a.map(x=>x instanceof Error?x.message+x.stack:typeof x==='string'?x:JSON.stringify(x)).join(' ')));
 const D=drainMod();const f=fakeFetch(()=>json({status:true}));
 assert.deepEqual(await D.drainAdminPaymentWhatsapp({deps:{client:fakeClient({claim:()=>({data:null,error:{message:'db '+TOKEN}})}),fetch:f,env:env()}}),{claimed:0,sent:0,failed:0});
 assert.deepEqual(await D.drainAdminPaymentWhatsapp({deps:{client:fakeClient({claim:()=>{throw Error('boom '+TOKEN)}}),fetch:f,env:env()}}),{claimed:0,sent:0,failed:0});
 assert.deepEqual(await D.drainAdminPaymentWhatsapp({deps:{createClient:()=>{throw Error('no env '+TOKEN)},fetch:f,env:env()}}),{claimed:0,sent:0,failed:0});
 assert.deepEqual(await D.drainAdminPaymentWhatsapp({deps:{client:fakeClient({claim:()=>({data:{not:'array'},error:null})}),fetch:f,env:env()}}),{claimed:0,sent:0,failed:0});
 // Default client path uses the admin helper; here it throws (forbidden) and must be swallowed.
 assert.deepEqual(await D.drainAdminPaymentWhatsapp({deps:{fetch:f,env:env()}}),{claimed:0,sent:0,failed:0});
 const c=fakeClient({complete:()=>{throw Error('complete '+TOKEN)}});
 assert.deepEqual(await D.drainAdminPaymentWhatsapp({deps:{client:c,fetch:f,env:env()}}),{claimed:1,sent:1,failed:0});
 const bad=fakeClient({claim:()=>({data:[null,{delivery_id:'not-a-uuid'},row()],error:null})});
 assert.deepEqual(await D.drainAdminPaymentWhatsapp({deps:{client:bad,fetch:f,env:env()}}),{claimed:3,sent:1,failed:2});
 assert.equal(bad.calls.filter(x=>x.name==='complete_admin_whatsapp_delivery_v1').length,1);
 secretFree(logs.join('\n'));
});
test('token/targets never appear in results, RPC args, or logs across outcomes',async(t)=>{
 const logs=[];for(const m of ['error','warn','log','info'])t.mock.method(console,m,(...a)=>logs.push(a.map(String).join(' ')));
 const outs=[];
 for(const res of [()=>json({status:true,id:[TOKEN]}),()=>json({status:false,detail:T1}),()=>new Response(TOKEN,{status:503}),()=>{throw Error(TOKEN)}]){
  const c=fakeClient();outs.push(await drainMod().drainAdminPaymentWhatsapp({deps:{client:c,fetch:fakeFetch(res),env:env()}}),c.calls);
  outs.push(await sender().sendWhatsappText('x',{fetch:fakeFetch(res),env:env()}));
 }
 secretFree(outs);secretFree(logs.join('\n'));
});

// Webhook route: after() only on 200; drain failure never changes response.
function webhookRoute({status,drain,afterImpl}){
 const ev=[];const scheduled=[];
 const mod=load('src/app/api/webhooks/midtrans/route.ts',{
  'next/server':{after:cb=>{ev.push('after');if(afterImpl)return afterImpl(cb);scheduled.push(cb);}},
  '@/lib/payments/midtrans-webhook.server':{handleMidtransWebhook:async()=>{ev.push('handle');return new Response('ok',{status});}},
  '@/lib/notifications/admin-payment-whatsapp.server':{drainAdminPaymentWhatsapp:async(...a)=>{ev.push('drain');return drain?drain(...a):{claimed:0,sent:0,failed:0};}},
 });
 return {mod,ev,scheduled};
}
const wreq=()=>new Request('http://localhost/api/webhooks/midtrans',{method:'POST',body:'{}'});
for(const status of [400,413,503,500])test('webhook '+status+' never schedules drain',async()=>{
 const w=webhookRoute({status});const r=await w.mod.POST(wreq());assert.equal(r.status,status);assert.deepEqual(w.ev,['handle']);
});
test('webhook throwing never schedules drain',async()=>{
 const ev=[];const mod=load('src/app/api/webhooks/midtrans/route.ts',{
  'next/server':{after:()=>ev.push('after')},
  '@/lib/payments/midtrans-webhook.server':{handleMidtransWebhook:async()=>{throw Error('x')}},
  '@/lib/notifications/admin-payment-whatsapp.server':{drainAdminPaymentWhatsapp:async()=>ev.push('drain')},
 });
 await assert.rejects(mod.POST(wreq()));assert.deepEqual(ev,[]);
});
test('webhook 200 schedules drain via after() without awaiting it',async()=>{
 const w=webhookRoute({status:200});const r=await w.mod.POST(wreq());assert.equal(r.status,200);assert.equal(await r.text(),'ok');
 assert.deepEqual(w.ev,['handle','after']);assert.equal(w.scheduled.length,1);
 await w.scheduled[0]();assert.deepEqual(w.ev,['handle','after','drain']);
});
test('webhook 200: drain rejection or after() throwing never changes response',async()=>{
 const w=webhookRoute({status:200,drain:()=>{throw Error('drain boom')}});const r=await w.mod.POST(wreq());assert.equal(r.status,200);
 await assert.doesNotReject(async()=>w.scheduled[0]());
 const w2=webhookRoute({status:200,afterImpl:()=>{throw Error('no request scope')}});const r2=await w2.mod.POST(wreq());assert.equal(r2.status,200);assert.equal(await r2.text(),'ok');
});

// Cron route: same auth as daily-class-reminder; counts only.
function cronRoute({admin={ok:false,status:401},drain}={}){
 const ev=[];
 const mod=load('src/app/api/cron/admin-payment-whatsapp/route.ts',{
  'next/server':{NextResponse:{json:(d,o)=>Response.json(d,o)}},
  '@/utils/marketing-admin-auth':{verifyMarketingAdmin:async()=>{ev.push('admin');return admin;}},
  '@/lib/notifications/admin-payment-whatsapp.server':{drainAdminPaymentWhatsapp:async(o)=>{ev.push('drain');return drain?drain(o):{claimed:2,sent:1,failed:1};}},
 });
 return {mod,ev};
}
test('cron: bearer authorizes and returns counts only; URL secret does not authorize',async()=>{
 process.env.CRON_SECRET='cron-secret-1';
 try{
  const c=cronRoute();const r=await c.mod.GET(new Request('http://localhost/api/cron/admin-payment-whatsapp',{headers:{authorization:'Bearer cron-secret-1'}}));
  assert.equal(r.status,200);const body=await r.json();assert.deepEqual(body.data,{claimed:2,sent:1,failed:1});assert.deepEqual(c.ev,['drain']);
  assert.ok(!JSON.stringify(body).includes('cron-secret-1'));
  const c2=cronRoute();assert.equal((await c2.mod.POST(new Request('http://localhost/api/cron/admin-payment-whatsapp?secret=cron-secret-1',{method:'POST'}))).status,401);assert.deepEqual(c2.ev,['admin']);
 }finally{delete process.env.CRON_SECRET;}
});
test('cron: wrong/absent secret and non-admin → unauthorized, no drain',async()=>{
 process.env.CRON_SECRET='cron-secret-1';
 try{
  const c=cronRoute();const r=await c.mod.GET(new Request('http://localhost/x',{headers:{authorization:'Bearer wrong'}}));assert.equal(r.status,401);assert.deepEqual(c.ev,['admin']);
 }finally{delete process.env.CRON_SECRET;}
 const c2=cronRoute({admin:{ok:false,status:403}});assert.equal((await c2.mod.POST(new Request('http://localhost/x',{method:'POST',headers:{authorization:'Bearer undefined'}}))).status,403);assert.ok(!c2.ev.includes('drain'));
});
test('cron: admin requires same-origin POST',async()=>{
 const ok={ok:true};
 const g=cronRoute({admin:ok});assert.equal((await g.mod.GET(new Request('http://localhost/x'))).status,403);assert.ok(!g.ev.includes('drain'));
 const x=cronRoute({admin:ok});assert.equal((await x.mod.POST(new Request('http://localhost/x',{method:'POST',headers:{origin:'http://evil.test'}}))).status,403);assert.ok(!x.ev.includes('drain'));
 const s=cronRoute({admin:ok});const r=await s.mod.POST(new Request('http://localhost/x',{method:'POST',headers:{origin:'http://localhost'}}));assert.equal(r.status,200);assert.deepEqual(s.ev,['admin','drain']);
});
test('cron: unexpected drain exception → generic 500',async()=>{
 const c=cronRoute({admin:{ok:true},drain:()=>{throw Error('private '+TOKEN)}});
 const r=await c.mod.POST(new Request('http://localhost/x',{method:'POST',headers:{origin:'http://localhost'}}));assert.equal(r.status,500);secretFree(await r.text());
});
