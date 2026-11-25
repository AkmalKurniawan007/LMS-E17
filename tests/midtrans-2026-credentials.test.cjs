// Actual application/transport boundaries, dummy credentials and fake fetch only.
const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {load,id,harness}=require('./midtrans-task4-fixtures.cjs');
const configs=load('src/lib/payments/midtrans-checkout-config.server.ts');
const transport=load('src/lib/payments/midtrans-transport.server.ts');
const legacy=load('src/lib/payments/midtrans.server.ts');
const validation=load('src/lib/payments/midtrans-checkout-validation.server.ts');
const presentation=load('src/lib/payments/midtrans-presentation.ts');
const env={MIDTRANS_SERVER_KEY:'SB-Mid-server-test',MIDTRANS_SIGNATURE_SECRET_KEY:'dummy-signature-secret-distinct',NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:'SB-Mid-client-test',MIDTRANS_MERCHANT_ID:'merchant',MIDTRANS_GATEWAY_ACCOUNT_ID:id(4)};
const configure=patch=>configs.getMidtransCheckoutConfig({...env,...patch});
function signed(secret,order='order') {
 const p={order_id:order,status_code:'200',gross_amount:'200000.00',transaction_status:'settlement'};
 return {...p,signature_key:createHash('sha512').update(p.order_id+p.status_code+p.gross_amount+secret).digest('hex')};
}
const originalFetch=global.fetch;
afterEach(()=>{global.fetch=originalFetch;});
// Catches fallback to API key and accidental financial re-binding on signature rotation.
test('explicit separate signature secret authenticates entry without changing financial identity',()=>{
 const c=configure();assert.equal(c.signatureSecretKey,env.MIDTRANS_SIGNATURE_SECRET_KEY);
 assert.equal(transport.verifyMidtransNotificationSignature(c,signed(env.MIDTRANS_SIGNATURE_SECRET_KEY)),true);
 assert.equal(transport.verifyMidtransNotificationSignature(c,signed(env.MIDTRANS_SERVER_KEY)),false);
 assert.equal(configure({MIDTRANS_SIGNATURE_SECRET_KEY:'rotated-dummy-secret'}).configIdentity,c.configIdentity);
 const expected='midtrans-sandbox-v2:'+createHash('sha256').update(JSON.stringify(['midtrans','sandbox',id(4),'merchant','SB-Mid-server-test','SB-Mid-client-test'])).digest('hex');
 assert.equal(c.configIdentity,expected);
 const equal=configure({MIDTRANS_SIGNATURE_SECRET_KEY:env.MIDTRANS_SERVER_KEY});
 assert.equal(transport.verifyMidtransNotificationSignature(equal,signed(env.MIDTRANS_SERVER_KEY)),true);
 assert.equal(legacy.verifyMidtransNotification(signed('generic-explicit-secret'),'generic-explicit-secret'),true);
});
test('legacy default verifier uses configured signature secret, not API key',()=>{
 const before={};for(const [k,v] of Object.entries(env)){before[k]=process.env[k];process.env[k]=v;}
 try {assert.equal(legacy.verifyMidtransNotification(signed(env.MIDTRANS_SIGNATURE_SECRET_KEY)),true);assert.equal(legacy.verifyMidtransNotification(signed(env.MIDTRANS_SERVER_KEY)),false);}
 finally {for(const [k,v] of Object.entries(before))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});
// Catches missing/invalid secret acceptance at actual callback before any service/HTTP.
for(const secret of [undefined,'',' ','bad secret','bad\tsecret','bad\nsecret','bad\x00secret','bad\x7fsecret','nonascii-é','x'.repeat(257),'SB-Mid-client-slot','Mid-client-slot'])test('invalid signature configuration fails before callback DB/HTTP '+JSON.stringify(secret),async()=>{
 const h=harness();let http=0;global.fetch=async()=>{http++;throw Error('HTTP forbidden');};
 h.deps.config=()=>configure({MIDTRANS_SIGNATURE_SECRET_KEY:secret});
 await assert.rejects(h.app().processMidtransNotification(signed(env.MIDTRANS_SERVER_KEY),h.deps));
 assert.deepEqual(h.events,[]);assert.equal(http,0);
});
test('signature accepts printable ASCII through 256 bytes but never trusts forged configs',()=>{
 const c=configure({MIDTRANS_SIGNATURE_SECRET_KEY:'!'.repeat(256)});
 assert.equal(transport.verifyMidtransNotificationSignature(c,signed('!'.repeat(256))),true);
 assert.throws(()=>transport.verifyMidtransNotificationSignature({...c},signed('!'.repeat(256))));
});
// Catches API/signature confusion and using signed callback state as paid authority.
test('actual callback rejects API-key signature preDB; authenticated inquiry alone supplies financial state',async()=>{
 const h=harness();const order=h.f.binding.merchant_order_id;
 assert.deepEqual(await h.app().processMidtransNotification(signed(env.MIDTRANS_SERVER_KEY,order),h.deps),{status:400});assert.deepEqual(h.events,[]);
 const calls=[];global.fetch=async(url,init)=>{calls.push([url,init]);return new Response(JSON.stringify({status_code:'201',order_id:order,gross_amount:'200000.00',transaction_id:'pending-transaction',transaction_status:'pending',payment_type:'bank_transfer'}));};
 h.deps.inquire=transport.inquireMidtransTransaction;
 assert.deepEqual(await h.app().processMidtransNotification(signed(env.MIDTRANS_SIGNATURE_SECRET_KEY,order),h.deps),{status:200});
 assert.equal(calls.length,1);assert.equal(calls[0][0],'https://api.sandbox.midtrans.com/v2/'+encodeURIComponent(order)+'/status');
 assert.equal(calls[0][1].headers.Authorization,'Basic '+Buffer.from('SB-Mid-server-test:').toString('base64'));
 assert.ok(h.events.includes('record_midtrans_status_observation_v2'));assert.ok(!h.events.includes('settle_midtrans_invoice_v2'));
});
for(const rpc of ['record_midtrans_status_observation_v2','settle_midtrans_invoice_v2'])test('separate-secret callback returns 503 on failed durable '+rpc,async()=>{
 const h=harness({handlers:{[rpc]:()=>({data:null,error:{message:'private-dummy-detail'}})}});
 const webhook=load('src/lib/payments/midtrans-webhook.server.ts',{
  'next/server':{after:()=>{assert.fail('Failed ACK must not schedule work');}},
  '@/utils/supabase/server':{createClient:()=>{throw Error('Real session forbidden');}},
  '@/utils/supabase/admin':{createAdminClient:()=>{throw Error('Real service forbidden');}},
 });
 const request=new Request('https://example.invalid/api/webhooks/midtrans',{method:'POST',body:JSON.stringify(signed(env.MIDTRANS_SIGNATURE_SECRET_KEY,h.f.binding.merchant_order_id))});
 const response=await webhook.handleMidtransWebhook(request,h.deps);
 assert.equal(response.status,503);assert.equal(await response.text(),'Retry notification');
 assert.ok(h.events.includes('GET'));assert.ok(h.events.includes(rpc));
});
test('separate-secret paid callback ACKs only after authenticated inquiry and durable settlement',async()=>{
 const h=harness();assert.deepEqual(await h.app().processMidtransNotification(signed(env.MIDTRANS_SIGNATURE_SECRET_KEY,h.f.binding.merchant_order_id),h.deps),{status:200});
 assert.ok(h.events.indexOf('GET')<h.events.indexOf('record_midtrans_status_observation_v2'));
 assert.ok(h.events.indexOf('record_midtrans_status_observation_v2')<h.events.indexOf('settle_midtrans_invoice_v2'));
});
// Catches inconsistent syntax guards, credential leakage, or relaxed Sandbox redirects.
for(const key of ['SB-Mid-client-test','Mid-client-test','Mid-client-'+'a'.repeat(242)])test('known client syntax works consistently only with Sandbox instructions '+key.slice(0,30),()=>{
 const c=configure({NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:key});const h=harness();
 const row={...h.f.read,invoice_id:id(7),instructions:{snap_token:'dummy-token',redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/dummy-token'},can_continue:true};
 const dto=validation.toMidtransPaymentDTO(row,{isOwner:true,clientKey:c.clientKey});
 assert.equal(presentation.safeMidtransRedirect(dto),row.instructions.redirect_url);
 for(const secret of [c.serverKey,c.signatureSecretKey,c.configIdentity])assert.equal(JSON.stringify(dto).includes(secret),false);
 assert.equal(validation.toMidtransPaymentDTO(row,{isOwner:false,clientKey:key}).instructions,null);
 for(const url of ['https://app.midtrans.com/snap/v2/vtweb/dummy-token',row.instructions.redirect_url+'?x=1',row.instructions.redirect_url+'#x',row.instructions.redirect_url.replace('dummy-token','other')]){
  assert.throws(()=>validation.toMidtransPaymentDTO({...row,instructions:{...row.instructions,redirect_url:url}},{isOwner:true,clientKey:key}));
  assert.equal(presentation.safeMidtransRedirect({...dto,instructions:{...dto.instructions,redirectUrl:url}}),null);
 }
});
for(const key of ['Mid-client-','SB-Mid-client-','Mid-client-bad.dot','Mid-client-bad space','Mid-client-'+'a'.repeat(243),'other'])test('invalid client syntax rejected across config DTO and presentation '+key.slice(0,30),()=>{
 assert.throws(()=>configure({NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:key}));
 const h=harness(),row={...h.f.read,invoice_id:id(7),instructions:{snap_token:'dummy-token',redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/dummy-token'},can_continue:true};
 assert.throws(()=>validation.toMidtransPaymentDTO(row,{isOwner:true,clientKey:key}));
 const dto=validation.toMidtransPaymentDTO(row,{isOwner:true,clientKey:env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY});
 assert.equal(presentation.safeMidtransRedirect({...dto,instructions:{...dto.instructions,clientKey:key}}),null);
});
