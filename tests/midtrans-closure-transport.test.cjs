'use strict';
// Task 2A: Sandbox cancellation transport. Fake fetch only; no network, DB or credentials.
const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const ts=require('typescript');
const cache=new Map();
function load(name){
 const file=path.resolve(__dirname,'../src/lib/payments',name+'.ts');
 if(cache.has(file))return cache.get(file).exports;
 const m=new Module(file,module);m.filename=file;m.paths=module.paths;cache.set(file,m);
 m.require=(id)=>id==='server-only'?{}:id.startsWith('.')?load(path.basename(id)):id.startsWith('node:')?require(id):(()=>{throw Error('Forbidden dependency '+id);})();
 m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);return m.exports;
}
const transport=load('midtrans-transport.server');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const h='a'.repeat(64);
const env={MIDTRANS_SERVER_KEY:'SB-Mid-server-dummy-closure',MIDTRANS_SIGNATURE_SECRET_KEY:'dummy-signature-secret-distinct',NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:'SB-Mid-client-dummy',MIDTRANS_MERCHANT_ID:'dummy-merchant',MIDTRANS_GATEWAY_ACCOUNT_ID:id(1)};
const originalFetch=global.fetch;
const originalConsole={log:console.log,warn:console.warn,error:console.error,info:console.info,debug:console.debug};
let logged=[];
afterEach(()=>{global.fetch=originalFetch;Object.assign(console,originalConsole);});
function captureConsole(){logged=[];for(const k of Object.keys(originalConsole))console[k]=(...a)=>{logged.push(a.map(String).join(' '));};}
function stub(fn){const calls=[];global.fetch=async(...args)=>{calls.push(args);return fn(...args);};return calls;}
function config(){return load('midtrans-checkout-config.server').getMidtransCheckoutConfig(env);}
function binding(){const c=config();const q={contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',pricing_rule:'verified-package-difference-v1',user_id:id(2),program_id:id(3),program_name:'Program',order_kind:'bundle',tier_type:'expert',tier_label:'Expert',module_ids:[],items:[],gross_amount:100000,credit_amount:0,amount:100000,currency:'IDR',source:{},quote_hash:h,scope_hash:h,order_id:id(4),intent_id:id(5),gateway_account_id:c.gatewayAccountId,config_identity:c.configIdentity,activation_id:id(6)};return {contract_version:2,provider:'midtrans',environment:'sandbox',checkout_mode:'SNAP',invoice_id:id(7),order_id:q.order_id,user_id:q.user_id,program_id:q.program_id,gateway_account_id:q.gateway_account_id,config_identity:q.config_identity,activation_id:q.activation_id,merchant_code:c.merchantId,merchant_order_id:'mt2_sandbox-order-1',amount:q.amount,currency:'IDR',scope_hash:h,expires_at:new Date(Date.now()+600000).toISOString(),settlement_event_id:id(8),outbox_event_id:id(9),quote:q};}
function response(data,status=200){return new Response(typeof data==='string'?data:JSON.stringify(data),{status});}
const token='dummy-snap-token_123';
function coreAck(b,extra={}){return {status_code:'200',status_message:'Success, transaction is canceled',order_id:b.merchant_order_id,gross_amount:`${b.amount}.00`,currency:'IDR',transaction_id:'real-transaction',transaction_status:'cancel',fraud_status:'accept',payment_type:'bank_transfer',merchant_id:'dummy-merchant',...extra};}
function noLeak(){for(const line of logged){assert.ok(!line.includes(token),'token leaked');assert.ok(!line.includes(env.MIDTRANS_SERVER_KEY),'server key leaked');assert.ok(!line.includes('real-transaction'),'body leaked');}}

test('exports cancellation functions; existing create/inquiry exports unchanged',()=>{
 for(const name of ['cancelMidtransCoreTransaction','cancelMidtransSnapToken','createBoundSnapTransaction','inquireMidtransTransaction','verifyMidtransNotificationSignature','verifyRawSignature'])assert.equal(typeof transport[name],'function',name);
});

test('status inquiry abort stops stalled fetch and pre-abort never dispatches',async()=>{
 const c=config(),b=binding(),controller=new AbortController();
 const calls=stub(()=>new Promise(()=>{}));
 const result=transport.inquireMidtransTransaction(c,b,controller.signal);
 const assertion=assert.rejects(result,/Midtrans transport aborted/);
 assert.equal(calls.length,1);controller.abort(new Error('private abort reason'));
 await assertion;assert.equal(calls[0][1].signal.aborted,true);
 await assert.rejects(transport.inquireMidtransTransaction(c,b,controller.signal),/Midtrans transport aborted/);
 assert.equal(calls.length,1);
});

test('Core cancel: single bounded authenticated POST to exact bound endpoint, true only on acknowledged cancel',async()=>{
 const c=config(),b=binding();captureConsole();const calls=stub(()=>response(coreAck(b)));
 assert.equal(await transport.cancelMidtransCoreTransaction(c,b),true);assert.equal(calls.length,1);
 const [url,init]=calls[0];assert.equal(url,'https://api.sandbox.midtrans.com/v2/mt2_sandbox-order-1/cancel');assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.ok(init.signal);assert.equal(init.body,undefined);
 assert.equal(init.headers.Authorization,'Basic '+Buffer.from(c.serverKey+':').toString('base64'));
 // Documented omissions of currency/merchant/fraud tolerated as inquiry does.
 const minimal=coreAck(b);delete minimal.currency;delete minimal.merchant_id;delete minimal.fraud_status;stub(()=>response(minimal));assert.equal(await transport.cancelMidtransCoreTransaction(c,b),true);
 stub(()=>response(coreAck(b,{gross_amount:String(b.amount)})));assert.equal(await transport.cancelMidtransCoreTransaction(c,b),true);
 noLeak();
});

test('Core cancel: not_found, non-cancel state, contradictions, malformed replies are false (one call, no retry)',async()=>{
 const c=config(),b=binding();captureConsole();
 const cases=[
  ()=>response({status_code:'404',status_message:"Transaction doesn't exist."}),
  ()=>response({status_code:'404',status_message:'not found'},404),
  ()=>response(coreAck(b),201),
  ()=>response(coreAck(b),404),
  ()=>response(coreAck(b),500),
  ()=>response(coreAck(b,{status_code:'412'})),
  ()=>response(coreAck(b,{status_code:200})),
  ()=>response(coreAck(b,{status_code:'201'})),
  ()=>response(coreAck(b,{transaction_status:'pending'})),
  ()=>response(coreAck(b,{transaction_status:'settlement'})),
  ()=>response(coreAck(b,{transaction_status:'expire'})),
  ()=>response(coreAck(b,{transaction_status:undefined})),
  ()=>response(coreAck(b,{order_id:'other-order'})),
  ()=>response(coreAck(b,{order_id:undefined})),
  ()=>response(coreAck(b,{gross_amount:'100001.00'})),
  ()=>response(coreAck(b,{gross_amount:'100000.01'})),
  ()=>response(coreAck(b,{gross_amount:100000})),
  ()=>response(coreAck(b,{gross_amount:undefined})),
  ()=>response(coreAck(b,{currency:'USD'})),
  ()=>response(coreAck(b,{merchant_id:'other-merchant'})),
  ()=>response(coreAck(b,{fraud_status:'weird'})),
  ()=>response('not json'),
  ()=>response('[1]'),
  ()=>response('null'),
  ()=>new Response(new Uint8Array([0xff,0xfe,0x7b,0x7d]),{status:200}),
  ()=>new Response('x'.repeat(65537),{status:200}),
  ()=>new Response(null,{status:302,headers:{Location:'https://evil.test'}}),
  ()=>{throw new TypeError('fetch failed');},
  ()=>{throw Error('lost');},
 ];
 for(const [i,fn] of cases.entries()){const calls=stub(fn);const out=await transport.cancelMidtransCoreTransaction(c,b);assert.equal(out,false,'case '+i);assert.equal(calls.length,1,'retry case '+i);}
 noLeak();
});

test('Core cancel: response URL mismatch (redirect followed elsewhere) is false',async()=>{
 const c=config(),b=binding();const r=response(coreAck(b));Object.defineProperty(r,'url',{value:'https://evil.test/v2/x/cancel'});stub(()=>r);
 assert.equal(await transport.cancelMidtransCoreTransaction(c,b),false);
 const r2=response(coreAck(b));Object.defineProperty(r2,'redirected',{value:true});stub(()=>r2);assert.equal(await transport.cancelMidtransCoreTransaction(c,b),false);
});

test('Core cancel: untrusted config, unvalidated/foreign binding, client-shaped input never reach HTTP',async()=>{
 const c=config(),b=binding();const calls=stub(()=>response(coreAck(b)));
 for(const [cfg,identity] of [[{...c},b],[null,b],[c,{...b,gateway_account_id:id(99)}],[c,{...b,config_identity:'changed'}],[c,{...b,merchant_code:'other'}],[c,{...b,extra:'x'}],[c,{merchant_order_id:'mt2_sandbox-order-1'}],[c,'mt2_sandbox-order-1'],[c,null],[c,undefined]]){
  assert.equal(await transport.cancelMidtransCoreTransaction(cfg,identity),false);
 }
 assert.equal(calls.length,0);
});

test('Core cancel: deadline bounds fetch and stalled body (mock timers) and yields false',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});const c=config(),b=binding();
 for(const fn of [()=>new Promise(()=>{}),()=>new Response(new ReadableStream({start(){},cancel(){}}),{status:200})]){stub(fn);const p=transport.cancelMidtransCoreTransaction(c,b);for(let i=0;i<5;i++)await Promise.resolve();t.mock.timers.tick(5001);assert.equal(await p,false);}
 t.mock.timers.reset();
});

test('Snap token cancel: single bounded authenticated POST to exact token endpoint, true only on valid canceled_at',async()=>{
 const c=config();captureConsole();const calls=stub(()=>response({canceled_at:'2026-11-20T07:20:06.109Z'}));
 assert.equal(await transport.cancelMidtransSnapToken(c,token),true);assert.equal(calls.length,1);
 const [url,init]=calls[0];assert.equal(url,`https://app.sandbox.midtrans.com/snap/v1/transactions/${token}/cancel`);assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.ok(init.signal);assert.equal(init.body,undefined);
 assert.equal(init.headers.Authorization,'Basic '+Buffer.from(c.serverKey+':').toString('base64'));
 stub(()=>response({canceled_at:'2026-11-20T07:20:06Z'}));assert.equal(await transport.cancelMidtransSnapToken(c,token),true);
 noLeak();
});

test('Snap token cancel: expired/validation errors, malformed or contradictory replies are false (one call)',async()=>{
 const c=config();captureConsole();
 const cases=[
  ()=>response({error_messages:['expiry must be greater than the current time']},400),
  ()=>response({canceled_at:'2026-11-20T07:20:06.109Z'},201),
  ()=>response({canceled_at:'2026-11-20T07:20:06.109Z'},404),
  ()=>response({canceled_at:'2026-11-20T07:20:06.109Z',error_messages:['contradiction']}),
  ()=>response({canceled_at:'2026-11-20T07:20:06.109Z',error_messages:[]}),
  ()=>response({canceled_at:'2026-11-20T07:20:06.109Z',status_code:'404'}),
  ()=>response({}),
  ()=>response({canceled_at:null}),
  ()=>response({canceled_at:1795159206109}),
  ()=>response({canceled_at:''}),
  ()=>response({canceled_at:'yesterday'}),
  ()=>response({canceled_at:'2026-02-30T00:00:00Z'}),
  ()=>response({canceled_at:'2026-11-20 07:20:06'}),
  ()=>response({canceled_at:' 2026-11-20T07:20:06Z'}),
  ()=>response('not json'),
  ()=>response('[]'),
  ()=>new Response('x'.repeat(65537),{status:200}),
  ()=>new Response(null,{status:307,headers:{Location:'https://evil.test'}}),
  ()=>{throw new TypeError('fetch failed');},
 ];
 for(const [i,fn] of cases.entries()){const calls=stub(fn);assert.equal(await transport.cancelMidtransSnapToken(c,token),false,'case '+i);assert.equal(calls.length,1,'retry case '+i);}
 noLeak();
});

test('Snap token cancel: invalid token or untrusted config never reaches HTTP',async()=>{
 const c=config();const calls=stub(()=>response({canceled_at:'2026-11-20T07:20:06.109Z'}));
 for(const t of ['','a/b','../x','x?y','x#y','tok en','x'.repeat(257),'%2e%2e',123,null,undefined,{},['x']])assert.equal(await transport.cancelMidtransSnapToken(c,t),false);
 assert.equal(await transport.cancelMidtransSnapToken({...c},token),false);
 assert.equal(calls.length,0);
});

test('Snap token cancel: deadline bounds stalled fetch (mock timers) and yields false',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});const c=config();
 stub(()=>new Promise(()=>{}));const p=transport.cancelMidtransSnapToken(c,token);for(let i=0;i<5;i++)await Promise.resolve();t.mock.timers.tick(5001);assert.equal(await p,false);
 t.mock.timers.reset();
});
