'use strict';
// Sanitized Snap-create diagnostics: closed-set codes, exactly one log line, unchanged public behavior.
// Fake fetch only; no real network, credentials, DB or provider access.
const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const {load,harness}=require('./midtrans-task4-fixtures.cjs');
const transport=load('src/lib/payments/midtrans-transport.server.ts');
const configs=load('src/lib/payments/midtrans-checkout-config.server.ts');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const h64='a'.repeat(64);
const env={MIDTRANS_SERVER_KEY:'SB-Mid-server-test',MIDTRANS_SIGNATURE_SECRET_KEY:'dummy-signature-secret-distinct',NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:'SB-Mid-client-test',MIDTRANS_MERCHANT_ID:'merchant',MIDTRANS_GATEWAY_ACCOUNT_ID:id(4)};
const config=()=>configs.getMidtransCheckoutConfig(env);
const token='dummy-token-abc123';
const redirect='https://app.sandbox.midtrans.com/snap/v2/vtweb/'+token;
const quote={contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',pricing_rule:'verified-package-difference-v1',user_id:id(1),program_id:id(2),program_name:'Program',order_kind:'bundle',tier_type:'expert',tier_label:'Expert',module_ids:[],items:[],gross_amount:200000,credit_amount:0,amount:200000,currency:'IDR',source:{},quote_hash:h64};
function prepared(){const c=config();const q={...quote,scope_hash:'b'.repeat(64),order_id:id(3),intent_id:id(5),gateway_account_id:c.gatewayAccountId,config_identity:c.configIdentity,activation_id:id(6)};
 return {contract_version:2,created_now:true,binding:{contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',invoice_id:id(7),order_id:id(3),user_id:id(1),program_id:id(2),gateway_account_id:c.gatewayAccountId,config_identity:c.configIdentity,activation_id:id(6),merchant_code:c.merchantId,merchant_order_id:'mt2_'+id(3),amount:200000,currency:'IDR',scope_hash:'b'.repeat(64),expires_at:new Date(Date.now()+3600000).toISOString(),settlement_event_id:id(8),outbox_event_id:id(9),quote:q}};}
function instructions(data){return new Response(JSON.stringify(data),{status:201,headers:{'content-type':'application/json'}});}
function withUrl(response,url){Object.defineProperty(response,'url',{configurable:true,value:url});return response;}
const originalFetch=global.fetch,originalWarn=console.warn;
const lines=[];
afterEach(()=>{global.fetch=originalFetch;console.warn=originalWarn;});
function stub(fn){const calls=[];lines.length=0;console.warn=(...a)=>{lines.push(a.map(x=>String(x)).join(' '));};global.fetch=async(...args)=>{calls.push(args);return fn(...args);};return calls;}
const GENERIC=e=>{assert.equal(e.message,'Midtrans create outcome unknown; do not redispatch');return true;};
// Closed set; every emitted value must match the operator-side allowlist shape.
const CODE=/^MIDTRANS_DIAG create [a-z0-9_]{1,48}$/;
async function classify(expected,fn,options={}){
 const calls=stub(fn);
 await assert.rejects(transport.createBoundSnapTransaction(config(),prepared()),e=>{assert.equal(e.message,'Midtrans create outcome unknown; do not redispatch');return true;});
 assert.equal(calls.length,1,'no retry and no redispatch');
 assert.deepEqual(lines,['MIDTRANS_DIAG create '+expected]);
 assert.match(lines[0],CODE);
 for(const leak of [token,'app.sandbox.midtrans.com','SB-Mid-server-test','mt2_',id(7),'Basic ','redirect_url'])assert.ok(!lines[0].includes(leak),'no token/URL/key/id on the diag line');
 if(options.fakeFetchThrew)assert.ok(expected.length>0);
 return calls;
}
test('timeout classifies as timeout, still one generic rejection',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const calls=stub(()=>new Promise(()=>{}));
 const promise=transport.createBoundSnapTransaction(config(),prepared());
 await Promise.resolve();await Promise.resolve();
 const rejected=assert.rejects(promise,GENERIC);t.mock.timers.tick(5001);await rejected;
 t.mock.timers.reset();
 assert.equal(calls.length,1);assert.deepEqual(lines,['MIDTRANS_DIAG create timeout']);assert.match(lines[0],CODE);
});
test('stalled body hits the same deadline and classifies as timeout',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 stub(()=>new Response(new ReadableStream({start(){},cancel(){}}),{status:201}));
 const promise=transport.createBoundSnapTransaction(config(),prepared());
 await Promise.resolve();await Promise.resolve();
 const rejected=assert.rejects(promise,GENERIC);t.mock.timers.tick(5001);await rejected;
 t.mock.timers.reset();
 assert.deepEqual(lines,['MIDTRANS_DIAG create timeout']);
});
test('network failure classifies as network',async()=>{
 await classify('network',()=>{const e=new TypeError('fetch failed');e.cause={code:'ENOTFOUND'};throw e;});
});
test('non-201 status classifies as http_<status>, status only',async()=>{
 await classify('http_400',()=>new Response('{}',{status:400}));
 for(const status of [400,401,500,503]){
  await classify('http_'+status,()=>new Response('{}',{status}));
 }
 assert.ok(!lines[0].includes('Bad'));
});
test('invalid JSON and non-object JSON classify distinctly',async()=>{
 await classify('invalid_json',()=>new Response('<html>oops</html>',{status:201}));
 await classify('invalid_json',()=>new Response('{',{status:201}));
 await classify('invalid_json',()=>new Response('[1,2]',{status:201}));
 await classify('invalid_json',()=>new Response('[]',{status:201}));
 await classify('invalid_json',()=>new Response(new Uint8Array([0xff,0xfe,0xfd,0x80,0x81]),{status:201}));
 await classify('invalid_json',()=>new Response(new Uint8Array([0xc3,0x28,0x20,0x7b,0x7d]),{status:201}));
});
test('non-UTF-8 body is invalid_json, not network',async()=>{
 await classify('invalid_json',()=>new Response(new Uint8Array([0xff]),{status:201}));
 assert.ok(!lines[0].includes('network'));
 await classify('invalid_json',()=>new Response(new Uint8Array([0xe2,0x82]),{status:201}));
 assert.ok(!lines[0].includes('network'));
});
test('generic TypeError without fetch shape is not labeled network',async()=>{
 await classify('other',()=>{throw new TypeError('some internal failure');});
});
test('TypeError with fetch failed message or cause code is network',async()=>{
 await classify('network',()=>{const e=new TypeError('fetch failed');throw e;});
 await classify('network',()=>{const e=new TypeError('anything');e.cause={code:'ECONNREFUSED'};throw e;});
 await classify('network',()=>{const e=new TypeError('anything');e.cause={code:'UND_ERR_SOCKET'};throw e;});
 await classify('network',()=>{const e=new TypeError('anything');e.cause={code:'ENOTFOUND'};throw e;});
});
test('oversized declared and streamed body classify as body_too_large',async()=>{
 await classify('body_too_large',()=>new Response('{}',{status:201,headers:{'content-length':'65537'}}));
 await classify('body_too_large',()=>new Response('x'.repeat(65537),{status:201}));
});
test('redirect and response URL mismatch classify by shape, never by value',async()=>{
 await classify('redirect_rejected',()=>new Response(null,{status:302,headers:{Location:'https://evil.test'}}));
 await classify('redirect_rejected',()=>{const r=instructions({token,redirect_url:redirect});Object.defineProperty(r,'redirected',{configurable:true,value:true});return r;});
 await classify('url_mismatch',()=>withUrl(instructions({token,redirect_url:redirect}),'https://evil.test/snap'));
});
test('v2 vtweb token mismatch classifies as v2_vtweb_mismatch',async()=>{
 await classify('instructions_redirect_v2_vtweb_mismatch',()=>instructions({token,redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/other-token-xyz'}));
});
test('v4 redirection for another token classifies as v4_redirection without accepting it',async()=>{
 // Adjusted for the Snap v4 create fix: a v4/redirection URL whose suffix IS the returned token is now accepted;
 // only a mismatching token keeps this label (see tests/midtrans-snap-v4-redirect.test.cjs).
 await classify('instructions_redirect_v4_redirection',()=>instructions({token,redirect_url:'https://app.sandbox.midtrans.com/snap/v4/redirection/other-token-xyz'}));
});
test('any other redirect shape classifies as redirect_other',async()=>{
 for(const url of ['https://example.test/x/'+token,'https://app.sandbox.midtrans.com/snap/v1/vtweb/'+token,redirect+'#x',redirect+'?x=1',redirect.replace('app.sandbox','app'),redirect.replace('https://','https://u:p@'),'not-a-url']){
  await classify('instructions_redirect_other',()=>instructions({token,redirect_url:url}));
 }
});
test('invalid token classifies as token_invalid before URL shape',async()=>{
 for(const bad of ['','tok en','tok$en','x'.repeat(257),null,42]){
  await classify('instructions_token_invalid',()=>instructions({token:bad,redirect_url:redirect}));
 }
});
test('success path emits no diagnostic line and returns token/redirect unchanged',async()=>{
 const calls=stub(()=>instructions({token,redirect_url:redirect}));
 const r=await transport.createBoundSnapTransaction(config(),prepared());
 assert.deepEqual(r,{token,redirect_url:redirect});
 assert.equal(calls.length,1);assert.deepEqual(lines,[]);
});
test('inquireMidtransTransaction error behavior is unchanged by diagnostics',async()=>{
 const h=harness();const rec=[];lines.length=0;console.warn=(...a)=>{lines.push(a.map(x=>String(x)).join(' '));};
 const probes=[
  {probe:{status_code:'500'},expect:'Invalid authenticated Midtrans status'},
  {probe:{status_code:'200',order_id:'other',gross_amount:'1.00',transaction_status:'pending',payment_type:'bank_transfer'},expect:'Midtrans identity mismatch'},
 ];
 for(const {probe,expect} of probes){
  global.fetch=async()=>new Response(JSON.stringify(probe),{status:200});
  await assert.rejects(transport.inquireMidtransTransaction(config(),h.f.binding),e=>{rec.push(e.message);return true;});
  assert.equal(rec.at(-1),expect);
 }
 global.fetch=async()=>{const e=new TypeError('fetch failed');e.cause={code:'ECONNREFUSED'};throw e;};
 await assert.rejects(transport.inquireMidtransTransaction(config(),h.f.binding),e=>{rec.push(e.message);return true;});
 assert.equal(rec.at(-1),'fetch failed');
 assert.deepEqual(lines,[],'inquire never emits a create diagnostic line');
 console.warn=originalWarn;
});
test('preflight failures still reject before HTTP and emit no diagnostic',async()=>{
 const calls=stub(()=>{throw Error('HTTP forbidden');});
 lines.length=0;console.warn=(...a)=>{lines.push(a.map(x=>String(x)).join(' '));};
 for(const mutate of [x=>{x.created_now=false;},x=>{x.binding.amount=1.5;},x=>{x.binding.expires_at=new Date(Date.now()+299000).toISOString();}]){
  const x=prepared();mutate(x);
  await assert.rejects(transport.createBoundSnapTransaction(config(),x));
 }
 assert.equal(calls.length,0);assert.deepEqual(lines,[]);
});
test('application path keeps outcome unknown, create_outcome_unknown and durable result contract',async()=>{
 const h=harness();const recorded=[];let diag=[];console.warn=(...a)=>{diag.push(a.map(x=>String(x)).join(' '));};
 global.fetch=async()=>{const e=new TypeError('fetch failed');e.cause={code:'ECONNREFUSED'};throw e;};
 h.deps.create=transport.createBoundSnapTransaction;
 const original=h.deps.serviceFactory;
 h.deps.serviceFactory=()=>{const s=original();return {...s,rpc:async(name,args)=>{if(name==='record_midtrans_invoice_result_v2')recorded.push(args.p_result);return s.rpc(name,args);}};};
 const result=await h.app().startMidtransCheckout(h.f.input,h.deps);
 assert.equal(result.success,false);
 assert.equal(recorded.length,1);
 assert.equal(recorded[0].outcome,'unknown');assert.equal(recorded[0].diagnostic_code,'create_outcome_unknown');
 assert.equal(recorded[0].snap_token,null);assert.equal(recorded[0].redirect_url,null);
 assert.deepEqual(diag,['MIDTRANS_DIAG create network']);
 console.warn=originalWarn;
});
