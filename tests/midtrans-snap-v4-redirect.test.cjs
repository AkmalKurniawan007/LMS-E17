'use strict';
// Snap CREATE accepts exactly two provider redirect shapes for the SAME returned token
// (legacy /snap/v2/vtweb/<token> and /snap/v4/redirection/<token>) and always persists the
// canonical legacy v2/vtweb form that the DB RPC contract and safeMidtransRedirect require.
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
const canonical='https://app.sandbox.midtrans.com/snap/v2/vtweb/'+token;
const v4='https://app.sandbox.midtrans.com/snap/v4/redirection/'+token;
const quote={contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',pricing_rule:'verified-package-difference-v1',user_id:id(1),program_id:id(2),program_name:'Program',order_kind:'bundle',tier_type:'expert',tier_label:'Expert',module_ids:[],items:[],gross_amount:200000,credit_amount:0,amount:200000,currency:'IDR',source:{},quote_hash:h64};
function prepared(){const c=config();const q={...quote,scope_hash:'b'.repeat(64),order_id:id(3),intent_id:id(5),gateway_account_id:c.gatewayAccountId,config_identity:c.configIdentity,activation_id:id(6)};
 return {contract_version:2,created_now:true,binding:{contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',invoice_id:id(7),order_id:id(3),user_id:id(1),program_id:id(2),gateway_account_id:c.gatewayAccountId,config_identity:c.configIdentity,activation_id:id(6),merchant_code:c.merchantId,merchant_order_id:'mt2_'+id(3),amount:200000,currency:'IDR',scope_hash:'b'.repeat(64),expires_at:new Date(Date.now()+3600000).toISOString(),settlement_event_id:id(8),outbox_event_id:id(9),quote:q}};}
const instructions=data=>new Response(JSON.stringify(data),{status:201,headers:{'content-type':'application/json'}});
const originalFetch=global.fetch,originalWarn=console.warn;
const lines=[];
afterEach(()=>{global.fetch=originalFetch;console.warn=originalWarn;});
function stub(fn){const calls=[];lines.length=0;console.warn=(...a)=>{lines.push(a.map(x=>String(x)).join(' '));};global.fetch=async(...args)=>{calls.push(args);return fn(...args);};return calls;}
// Rejection helper: the SECURITY outcome is asserted first (generic unknown error, no token/redirect returned,
// exactly one fetch, no key/token/URL leak); the sanitized diagnostic label is only a secondary, deterministic check.
async function rejected(expected,redirect_url){
 const calls=stub(()=>instructions({token,redirect_url}));
 let resolved=null;
 await assert.rejects(transport.createBoundSnapTransaction(config(),prepared()),e=>{resolved=e;assert.equal(e.message,'Midtrans create outcome unknown; do not redispatch');assert.ok(!('token'in e)&&!('redirect_url'in e),'no token/redirect on the error');return true;});
 assert.equal(resolved?.message,'Midtrans create outcome unknown; do not redispatch');
 assert.equal(calls.length,1,'no retry and no redispatch');
 assert.deepEqual(lines,['MIDTRANS_DIAG create '+expected]);
 for(const leak of [token,'app.sandbox.midtrans.com','SB-Mid-server-test','mt2_',id(7)])assert.ok(!lines[0].includes(leak),'no token/URL/key/id on the diag line');
}
// Variants sharing the v4 prefix with a mismatching token suffix classify as the v4 mismatch code; every other
// shape falls back to instructions_redirect_other. Labels are solver-side only, never values.
const V4_MISMATCH=/^https:\/\/app\.sandbox\.midtrans\.com\/snap\/v4\/redirection\/[A-Za-z0-9_-]{1,256}$/;
const rejectedLabel=url=>V4_MISMATCH.test(url)&&!url.endsWith('/'+token)?'instructions_redirect_v4_redirection':'instructions_redirect_other';
test('v4 redirection redirect for the same token is accepted and canonical v2 is returned',async()=>{
 const calls=stub(()=>instructions({token,redirect_url:v4}));
 const r=await transport.createBoundSnapTransaction(config(),prepared());
 assert.deepEqual(r,{token,redirect_url:canonical});
 assert.equal(calls.length,1);
 assert.deepEqual(lines,[],'successful v4 response emits no diagnostic line');
});
test('v2 vtweb redirect still succeeds unchanged',async()=>{
 stub(()=>instructions({token,redirect_url:canonical}));
 const r=await transport.createBoundSnapTransaction(config(),prepared());
 assert.deepEqual(r,{token,redirect_url:canonical});
 assert.deepEqual(lines,[]);
});
test('v2 redirect for another token stays rejected',async()=>{
 await rejected('instructions_redirect_v2_vtweb_mismatch','https://app.sandbox.midtrans.com/snap/v2/vtweb/other-token-xyz');
});
test('v4 redirect for another token is rejected',async()=>{
 await rejected('instructions_redirect_v4_redirection','https://app.sandbox.midtrans.com/snap/v4/redirection/other-token-xyz');
});
test('other hosts stay rejected, including the production Midtrans host',async()=>{
 for(const url of [
  'https://app.midtrans.com/snap/v4/redirection/'+token,
  'https://app.midtrans.com/snap/v2/vtweb/'+token,
  'https://api.sandbox.midtrans.com/snap/v4/redirection/'+token,
  'https://app.sandbox.midtrans.com.evil.test/snap/v4/redirection/'+token,
  'https://evil.test/snap/v4/redirection/'+token,
 ])await rejected(rejectedLabel(url),url);
});
test('http scheme, credentials and port variants are rejected',async()=>{
 for(const url of [
  'http://app.sandbox.midtrans.com/snap/v4/redirection/'+token,
  'http://app.sandbox.midtrans.com/snap/v2/vtweb/'+token,
  'https://u:p@app.sandbox.midtrans.com/snap/v4/redirection/'+token,
  'https://user@app.sandbox.midtrans.com/snap/v2/vtweb/'+token,
  'https://app.sandbox.midtrans.com:443/snap/v4/redirection/'+token,
 ])await rejected(rejectedLabel(url),url);
});
test('extra path, query, hash and trailing slash variants are rejected',async()=>{
 for(const url of [
  v4+'/extra',
  v4+'?x=1',
  v4+'#x',
  v4+'/',
  v4+'/../other',
  canonical+'/',
  canonical+'?x=1',
  canonical+'#x',
  'https://app.sandbox.midtrans.com/snap/v1/vtweb/'+token,
  'https://app.sandbox.midtrans.com/snap/v4/vtweb/'+token,
  'https://app.sandbox.midtrans.com/snap/v2/redirection/'+token,
 ])await rejected(rejectedLabel(url),url);
});
test('case variants and encoded characters are rejected',async()=>{
 // Host/path case variants never equal the literal prefixes.
 for(const url of [
  'https://APP.sandbox.midtrans.com/snap/v4/redirection/'+token,
  'https://app.sandbox.midtrans.com/SNAP/v4/redirection/'+token,
  'https://app.sandbox.midtrans.com/snap/v4/Redirection/'+token,
 ])await rejected(rejectedLabel(url),url);
 // A token-case variant is a well-formed but mismatching token: v4 mismatch label, still rejected.
 await rejected('instructions_redirect_v4_redirection','https://app.sandbox.midtrans.com/snap/v4/redirection/'+token.toUpperCase());
 // Percent-encoded suffix: '%' fails the [A-Za-z0-9_-] token regex, so the shape is neither form.
 await rejected('instructions_redirect_other','https://app.sandbox.midtrans.com/snap/v4/redirection/'+token.replace('a','%61'));
 // encodeURIComponent(token) is identity for this token charset, so it is the ACCEPTED exact form and must
 // succeed with the canonical v2 URL; an encoded-but-different token is separately rejected below.
 stub(()=>instructions({token,redirect_url:'https://app.sandbox.midtrans.com/snap/v4/redirection/'+encodeURIComponent(token)}));
 assert.deepEqual(await transport.createBoundSnapTransaction(config(),prepared()),{token,redirect_url:canonical});
 assert.deepEqual(lines,[]);
 await rejected('instructions_redirect_other','https://app.sandbox.midtrans.com/snap/v4/redirection/'+encodeURIComponent('dummy token/x'));
});
test('empty or malformed tokens classify as token_invalid before URL shape',async()=>{
 const calls=stub(()=>instructions({token:'',redirect_url:'https://app.sandbox.midtrans.com/snap/v4/redirection/'}));
 await assert.rejects(transport.createBoundSnapTransaction(config(),prepared()),e=>{assert.equal(e.message,'Midtrans create outcome unknown; do not redispatch');return true;});
 assert.equal(calls.length,1);
 assert.deepEqual(lines,['MIDTRANS_DIAG create instructions_token_invalid']);
});
test('missing or non-string redirect_url is still rejected',async()=>{
 for(const redirect_url of [undefined,null,42,{}]){
  const calls=stub(()=>instructions({token,redirect_url}));
  await assert.rejects(transport.createBoundSnapTransaction(config(),prepared()),e=>{assert.equal(e.message,'Midtrans create outcome unknown; do not redispatch');return true;});
  assert.equal(calls.length,1);
  assert.deepEqual(lines,['MIDTRANS_DIAG create instructions_redirect_other']);
 }
});
test('checkout-level flow persists no instructions result when the redirect is rejected',async()=>{
 const h=harness();const recorded=[];lines.length=0;console.warn=(...a)=>{lines.push(a.map(x=>String(x)).join(' '));};
 global.fetch=async()=>instructions({token,redirect_url:'https://app.sandbox.midtrans.com/snap/v4/redirection/other-token-xyz'});
 h.deps.create=transport.createBoundSnapTransaction;
 const original=h.deps.serviceFactory;
 h.deps.serviceFactory=()=>{const s=original();return {...s,rpc:async(name,args)=>{if(name==='record_midtrans_invoice_result_v2')recorded.push(args.p_result);return s.rpc(name,args);}};};
 const result=await h.app().startMidtransCheckout(h.f.input,h.deps);
 assert.equal(result.success,false);
 assert.equal(recorded.length,1,'honest unknown result only');
 assert.equal(recorded[0].outcome,'unknown');
 assert.equal(recorded[0].snap_token,null);assert.equal(recorded[0].redirect_url,null);
 assert.ok(!recorded.some(r=>r.outcome==='instructions'),'no instructions persisted');
 assert.deepEqual(lines,['MIDTRANS_DIAG create instructions_redirect_v4_redirection']);
});
test('checkout-level flow persists the canonical v2 form to the fake RPC',async()=>{
 const h=harness();const recorded=[];lines.length=0;console.warn=(...a)=>{lines.push(a.map(x=>String(x)).join(' '));};
 global.fetch=async()=>instructions({token,redirect_url:'https://app.sandbox.midtrans.com/snap/v4/redirection/'+token});
 h.deps.create=transport.createBoundSnapTransaction;
 const original=h.deps.serviceFactory;
 h.deps.serviceFactory=()=>{const s=original();return {...s,rpc:async(name,args)=>{if(name==='record_midtrans_invoice_result_v2')recorded.push(args.p_result);return s.rpc(name,args);}};};
 const result=await h.app().startMidtransCheckout(h.f.input,h.deps);
 assert.equal(result.success,true);
 assert.equal(recorded.length,1);
 assert.equal(recorded[0].outcome,'instructions');
 assert.equal(recorded[0].snap_token,token);
 assert.equal(recorded[0].redirect_url,canonical,'DB RPC contract requires the canonical v2/vtweb URL');
 assert.equal(recorded[0].diagnostic_code,null);
 assert.deepEqual(lines,[]);
});
