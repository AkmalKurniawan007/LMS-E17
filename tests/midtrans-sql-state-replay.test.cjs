'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
// Retained dummy SQL output, not provider/browser evidence. No engine in default suite.
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/midtrans-sql-state-replay.json'),'utf8'));
const resolverSource=fs.readFileSync(path.join(__dirname,'midtrans-learning-rights.test.cjs'),'utf8');
const {load}=new Function('require','__dirname',resolverSource.slice(0,resolverSource.indexOf("for(const source of ['enrollment','video'])"))+'\nreturn {load};')(require,__dirname);
const ownerSource=fs.readFileSync(path.join(__dirname,'midtrans-owner-projection.test.cjs'),'utf8');
const {harness}=new Function('require','__dirname',ownerSource.slice(0,ownerSource.indexOf("test('owner projection"))+'\nreturn {harness};')(require,__dirname);
function rows(independent=false){
 const current=data.current, owner=data.users.find(u=>u.id===data.checkout_orders.find(o=>o.id===current.order_id).user_id);
 const enrollment=data.enrollments[0];
 return {owner,program:data.marketing_programs.find(p=>p.id===current.program_id),rows:{users:[owner],checkout_orders:data.checkout_orders,enrollments:[{...enrollment,tier:'complete'},...(independent?[{...enrollment,id:'90000000-0000-4000-8000-000000000001',checkout_order_id:null,tier:'complete'}]:[])],marketing_programs:data.marketing_programs,video_access:[],module_access_grants:[]}};
}
for(const independent of [false,true])test('SQL refund after placement with physical enrollment: resolver independent '+independent,async()=>{
 assert.equal(data.current.material_state,'needs_review');assert.equal(data.current.class_state,'needs_review');assert.equal(data.enrollments.length,1);assert.equal(data.enrollments[0].status,'aktif');
 const f=rows(independent);
 // Engine fixtures predate strict JS UUID validator. Map UUID version/variant bits,
 // preserving identity equality and provenance; state and financial fields untouched.
 const remap=value=>JSON.parse(JSON.stringify(value).replace(/([0-9a-f]{8}-[0-9a-f]{4})-0000-0000-/g,'$1-4000-8000-'));
 const mapped=remap(f),current=remap(data.current),h=load(mapped.rows);let reads=0;
 const result=await h.resolver(h.service,mapped.owner.id,mapped.program,{userId:mapped.owner.id,client:{rpc:async(name,args)=>{reads++;assert.equal(name,'get_midtrans_checkout_v2');assert.equal(args.p_order_id,current.order_id);return {data:current,error:null};}}});
 assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.data.hasAccess,independent);if(independent)assert.equal(result.data.tier,'complete');assert.ok(reads>0);
});
for(const independent of [false,true])test('SQL refund owner-card replay independent '+independent,async()=>{
 const f=rows(independent);
 // Existing card harness fixed identity; map SQL identities only, preserve SQL state/provenance.
 const {id}=require('./midtrans-task4-fixtures.cjs');
 const mapped={...f.rows,users:[{...f.owner,id:id(1)}],checkout_orders:[{...data.checkout_orders.find(o=>o.id===data.current.order_id),id:id(3),user_id:id(1),program_id:id(2)}],marketing_programs:[{...f.program,id:id(2),lms_program_id:id(8)}],enrollments:f.rows.enrollments.map(e=>({...e,user_id:id(1),checkout_order_id:e.checkout_order_id===null?null:id(3),batches:{...e.batches,program_id:id(8)}}))};
 const {load:loadValidation}=require('./midtrans-task4-fixtures.cjs');
 const validation=loadValidation('src/lib/payments/midtrans-checkout-validation.server.ts');
 // Complete raw receipt, identity mapping only. Keep source financial fixture untouched.
 const raw=JSON.parse(JSON.stringify(data.current).replace(/([0-9a-f]{8}-[0-9a-f]{4})-0000-0000-/g,'$1-4000-8000-'));
 raw.order_id=id(3);raw.program_id=id(2);
 const parsed=validation.parseMidtransRead(raw,{order_id:id(3)});
 const payment=validation.toMidtransPaymentDTO(parsed,{isOwner:true,clientKey:'SB-Mid-client-local-dummy'});
 assert.equal(payment.materialState,'unavailable');assert.equal(payment.placementState,'pending');
 assert.equal(payment.reviewReason,'financial_provenance_invalid');assert.equal(payment.canPay,false);
 assert.equal(payment.instructions,null);assert.equal(Object.hasOwn(payment,'classState'),false);
 assert.deepEqual(Object.keys(payment).sort(),['contractVersion','provider','environment','orderId','programId','orderKind','tierType','amount','currency','pricing','paymentState','materialState','placementState','canPay','canReconcile','instructions','reviewReason'].sort());
 assert.equal(data.current.material_state,'needs_review');assert.equal(data.current.class_state,'needs_review');
 const h=harness({rows:mapped,payment});
 const result=await h.api.getOwnedLearnerCards();assert.equal(result.success,true);assert.equal(result.enrollments.length,independent?1:0);if(independent)assert.equal(result.enrollments[0].tier,'complete');
});
