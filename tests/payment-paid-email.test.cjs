'use strict';
// Payment paid e-mail: formatter + sender. Fake client/send only; no network/DB.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Module=require('node:module');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');

function load(file,mocks={}){
 const absolute=path.resolve(root,file);
 const mod=new Module(absolute,module);mod.filename=absolute;mod.paths=module.paths;
 mod.require=key=>{
  if(Object.hasOwn(mocks,key))return mocks[key];
  if(key==='server-only')return {};
  throw Error('Forbidden dependency: '+key);
 };
 mod._compile(ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,absolute);
 return mod.exports;
}
const mod=()=>load('src/lib/notifications/payment-paid-email.server.ts',{
 '@/utils/supabase/admin':{createAdminClient:()=>{throw Error('Forbidden real service')}},
 '@/lib/email-service':{sendEmail:async()=>{throw Error('Forbidden real email')}},
});
const ORDER='11111111-2222-4333-8444-555555555555',USER='99999999-2222-4333-8444-555555555555';
function fakeClient(order,{email='buyer@example.com',userError=false}={}){
 return {
  from:table=>{assert.equal(table,'checkout_orders');const q={select:()=>q,eq:(k,v)=>{assert.equal(k,'id');assert.equal(v,ORDER);return q;},maybeSingle:async()=>({data:order,error:null})};return q;},
  auth:{admin:{getUserById:async id=>{assert.equal(id,USER);if(userError)throw Error('x');return {data:{user:{email}},error:null};}}},
 };
}
const paidOrder=(extra={})=>({id:ORDER,user_id:USER,program_name:'UI/UX <Design>',tier_label:'Expert',tier_type:'expert',order_kind:'bundle',amount:1500000,status:'paid',...extra});
const env={ADMIN_PAYMENT_EMAILS:'admin@e17course.com, bad-address ,admin@e17course.com,owner@e17course.com',NEXT_PUBLIC_SITE_URL:'https://e17course.com/'};
const now=()=>new Date('2026-11-26T08:00:00Z');

test('formatters',()=>{
 const m=mod();
 assert.equal(m.formatRupiah(1500000),'Rp1.500.000');assert.equal(m.formatRupiah('250000'),'Rp250.000');assert.equal(m.formatRupiah(-1),'-');
 assert.equal(m.formatWib(new Date('2026-11-26T08:05:00Z')),'26 Nov 2026, 15:05 WIB');
 assert.deepEqual(m.adminRecipients(env),['admin@e17course.com','owner@e17course.com']);
 assert.deepEqual(m.adminRecipients({}),[]);
});
test('sends admin + buyer e-mails with escaped content',async()=>{
 const sent=[];const r=await mod().sendPaymentPaidEmails(ORDER,{client:fakeClient(paidOrder()),env,now,send:async o=>{sent.push(o);return {success:true};}});
 assert.deepEqual(r,{admin:'sent',buyer:'sent'});assert.equal(sent.length,2);
 assert.deepEqual(sent[0].to,['admin@e17course.com','owner@e17course.com']);assert.match(sent[0].subject,/^\[SANDBOX\] Pembayaran masuk Rp1\.500\.000/);
 assert.ok(sent[0].html.includes('UI/UX &lt;Design&gt;'));assert.ok(!sent[0].html.includes('<Design>'));
 assert.ok(sent[0].html.includes('https://e17course.com/admin/marketing/orders'));assert.ok(sent[0].text.includes('batch'));
 assert.equal(sent[1].to,'buyer@example.com');assert.ok(sent[1].html.includes('https://e17course.com/pembeli/kelas-saya'));
});
test('no SANDBOX tag in production mode',async()=>{
 const sent=[];await mod().sendPaymentPaidEmails(ORDER,{client:fakeClient(paidOrder()),env:{...env,MIDTRANS_IS_PRODUCTION:'true'},now,send:async o=>{sent.push(o);return {success:true};}});
 assert.ok(sent.every(m=>!m.subject.includes('SANDBOX')));
});
test('skips unpaid order, invalid id, missing recipients; never throws',async()=>{
 const m=mod();const send=async()=>{throw Error('must not send');};
 assert.deepEqual(await m.sendPaymentPaidEmails('nope',{client:fakeClient(paidOrder()),env,send}),{admin:'skipped',buyer:'skipped'});
 assert.deepEqual(await m.sendPaymentPaidEmails(ORDER,{client:fakeClient(paidOrder({status:'pending'})),env,send}),{admin:'skipped',buyer:'skipped'});
 assert.deepEqual(await m.sendPaymentPaidEmails(ORDER,{client:fakeClient(paidOrder(),{userError:true}),env:{},send}),{admin:'skipped',buyer:'skipped'});
 const r=await m.sendPaymentPaidEmails(ORDER,{client:fakeClient(paidOrder()),env,now,send:async()=>{throw Error('smtp down');}});
 assert.deepEqual(r,{admin:'failed',buyer:'failed'});
});

// Webhook hook: called once for a fresh settlement, never for a replayed one or an unpaid status.
const crypto=require('node:crypto');
const fx=require('./midtrans-task4-fixtures.cjs');
function signedPayload(h){const p={order_id:h.f.binding.merchant_order_id,status_code:'200',gross_amount:'200000.00',transaction_status:'settlement'};p.signature_key=crypto.createHash('sha512').update(p.order_id+p.status_code+p.gross_amount+h.f.config.signatureSecretKey).digest('hex');return p;}
function webhook(h){return fx.load('src/lib/payments/midtrans-webhook.server.ts',{
 'next/server':{after:()=>{throw Error('after unavailable in fixture');},NextResponse:{json:(d,o)=>Response.json(d,o)}},
 '@/utils/supabase/server':{createClient:()=>{throw Error('Forbidden real session')}},
 '@/utils/supabase/admin':{createAdminClient:()=>h.service},
});}
const req=p=>new Request('http://localhost/api/webhooks/midtrans',{method:'POST',body:JSON.stringify(p)});
test('webhook reports a newly recorded payment exactly once',async()=>{
 const h=fx.harness();const seen=[];
 const r=await webhook(h).handleMidtransWebhook(req(signedPayload(h)),{...h.deps,onPaymentRecorded:id=>seen.push(id)});
 assert.equal(r.status,200);assert.deepEqual(seen,[h.f.binding.order_id]);
});
test('webhook does not report unpaid status',async()=>{
 const h=fx.harness();h.f.observation.transaction_status='pending';const seen=[];
 const r=await webhook(h).handleMidtransWebhook(req(signedPayload(h)),{...h.deps,onPaymentRecorded:id=>seen.push(id)});
 assert.equal(r.status,200);assert.deepEqual(seen,[]);
});
test('webhook does not report a replayed settlement',async()=>{
 const h=fx.harness();const rpc=h.service.rpc;
 h.service.rpc=async(kind,args)=>{const reply=await rpc(kind,args);if(kind==='settle_midtrans_invoice_v2'&&reply&&reply.data)reply.data={...reply.data,replayed:true};return reply;};
 const seen=[];const r=await webhook(h).handleMidtransWebhook(req(signedPayload(h)),{...h.deps,onPaymentRecorded:id=>seen.push(id)});
 assert.equal(r.status,200);assert.deepEqual(seen,[]);
});
