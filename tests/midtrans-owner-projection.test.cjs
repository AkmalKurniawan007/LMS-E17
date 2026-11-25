const {test}=require('node:test'),assert=require('node:assert/strict');
const {load,id}=require('./midtrans-task4-fixtures.cjs');
const classifier=load('src/lib/payments/checkout-routing.ts');
function harness(options={}){const owner=id(1),program=id(2),order=id(3);let authReads=0;const rows={users:[{id:owner,role:null}],checkout_orders:[{id:order,user_id:owner,program_id:program,program_name:'Program',tier_type:'modular',tier_label:'Modules',order_kind:'modular',status:'paid',payment_method:'unknown',intent_id:'PRIVATE-INTENT',scope_hash:'PRIVATE-HASH',notes:'PRIVATE-NOTE',secret:'PRIVATE-SECRET'}],marketing_programs:[{id:program,name:'Program',lms_program_id:id(8)}],video_access:[],enrollments:[],module_access_grants:[],...options.rows};const client={rpc:async(name,args)=>{assert.equal(name,'get_checkout_enrollment_authority_v2');const row=options.authorities?.find(r=>r.enrollment_id===args.p_enrollment_id);return row?{data:row,error:null}:{data:null,error:{message:'current authority unavailable'}};},auth:{getUser:async()=>({data:{user:{id:options.flip&&authReads++?id(9):owner}},error:null})},from(table){const filters=[];const q={select:()=>q,eq:(k,v)=>{filters.push(r=>r[k]===v);return q;},order:()=>q,maybeSingle:async()=>({data:(rows[table]||[]).find(r=>filters.every(f=>f(r)))||null,error:null}),then:(a,b)=>Promise.resolve(options.receipts && Object.hasOwn(options.receipts,table)?options.receipts[table]:{data:(rows[table]||[]).filter(r=>filters.every(f=>f(r))),error:options.errors?.[table]??null}).then(a,b)};return q;}};const api=load('src/lib/learner-cards.server.ts',{'@/utils/supabase/server':{createClient:async()=>client},'./payments/checkout-routing':classifier,'./payments/midtrans-checkout.server':{getOwnedMidtransPayment:async(orderId)=>options.payment?({success:true,payment:{...options.payment,orderId}}):({success:false})}});return {api,owner,program,order};}
test('owner projection contains quarantine not private markers or raw row fields',async()=>{const h=harness();const r=await h.api.getOwnedLearnerCards();assert.equal(r.success,true);assert.equal(r.orders[0].canonical,true);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|scope_hash|intent_id|payment_method|secret|notes/);});
test('owner changes during projection fail closed',async()=>{const h=harness({flip:true});assert.equal((await h.api.getOwnedLearnerCards()).success,false);});
for(const source of ['video','enrollment'])test('projection effective expert '+source+' not linked complete',async()=>{const parent={id:id(3),user_id:id(1),program_id:id(2),tier_type:'expert',order_kind:'bundle',status:'paid',payment_method:'midtrans',intent_id:id(4)};const h=harness({payment:{programId:id(2),orderKind:'bundle',tierType:'expert',paymentState:'received',materialState:'available'},rows:{checkout_orders:[parent],video_access:source==='video'?[{user_id:id(1),program_id:id(2),tier:'complete',is_active:true,expires_at:null,order_id:id(3)}]:[],enrollments:source==='enrollment'?[{id:id(10),batch_id:id(9),user_id:id(1),tier:'complete',status:'aktif',checkout_order_id:id(3),batches:{id:id(9),program_id:id(8)}}]:[]},authorities:[{contract_version:2,enrollment_id:id(10),user_id:id(1),batch_id:id(9),program_id:id(8),independent_tier:null,effective_tier:'expert'}]});const r=await h.api.getOwnedLearnerCards();assert.equal(r.success,true);assert.equal((source==='video'?r.videos:r.enrollments)[0].tier,'expert');});
test('actual classifier independent modular wrong parent program rejected',async()=>{const h=harness({rows:{checkout_orders:[{id:id(3),user_id:id(1),program_id:id(99),tier_type:'modular',order_kind:'modular',status:'paid',payment_method:'manual_transfer',intent_id:null,scope_hash:null}],module_access_grants:[{id:id(7),user_id:id(1),program_id:id(2),module_id:id(6),checkout_order_id:id(3),is_active:true,expires_at:null}]}});assert.deepEqual((await h.api.getOwnedLearnerCards()).grants,[]);});
test('canonical modular paid label never synthetic grant',async()=>{const h=harness({rows:{module_access_grants:[{id:id(7),user_id:id(1),program_id:id(2),module_id:id(6),checkout_order_id:id(3),is_active:true,expires_at:null}]}});const r=await h.api.getOwnedLearnerCards();assert.deepEqual(r.grants,[]);});

for(const failed of ['checkout_orders','video_access','marketing_programs','enrollments','module_access_grants'])test('failed '+failed+' envelope discards data, preserves unrelated independent source',async()=>{
 const h=harness({errors:{[failed]:{message:'UNTRUSTED'}},rows:{checkout_orders:[{id:id(3),user_id:id(1),program_id:id(2),tier_type:'expert',order_kind:'bundle',status:'paid',payment_method:'manual_transfer',intent_id:null,scope_hash:null}],video_access:[{user_id:id(1),program_id:id(20),tier:'junior',is_active:true,expires_at:null,order_id:null}]}});const r=await h.api.getOwnedLearnerCards();assert.equal(r.success,true);if(failed==='checkout_orders'){assert.deepEqual(r.orders,[]);assert.equal(r.videos.length,1);}else{assert.equal(r.orders.length,1);if(failed==='video_access')assert.deepEqual(r.videos,[]);}if(failed==='marketing_programs')assert.deepEqual(r.enrollments,[]);
});
for(const receipt of [{data:[]},{data:{bad:true},error:null},{error:null}])test('malformed optional envelope drops only source '+JSON.stringify(receipt),async()=>{const h=harness({receipts:{video_access:receipt}});const r=await h.api.getOwnedLearnerCards();assert.equal(r.success,true);assert.deepEqual(r.videos,[]);assert.equal(r.orders.length,1);});
test('partial read still rejects final owner switch',async()=>{const h=harness({flip:true,errors:{video_access:{message:'failed'}}});assert.equal((await h.api.getOwnedLearnerCards()).success,false);});
// Pending independent enrollment is presentation only, never an authorized tier.
function pendingEnrollment(source) {
  return harness({rows:{enrollments:[{
    user_id:id(1),tier:null,status:'aktif',batch_id:id(9),checkout_order_id:source,
    batches:{id:id(9),name:'Pending verification',program_id:id(8)},
  }]}});
}
test('independent NULL tier survives owner projection as pending, not an authorized tier',async()=>{
  const r=await pendingEnrollment(null).api.getOwnedLearnerCards();
  assert.equal(r.success,true);
  assert.deepEqual(r.enrollments,[{tier:null,batch_id:id(9),batches:{id:id(9),name:'Pending verification',program_id:id(8)}}]);
  assert.deepEqual(r.videos,[]);
  assert.deepEqual(r.grants,[]);
});
async function renderLearner(cards) {
  const fs=require('node:fs'),path=require('node:path');
  const source=fs.readFileSync(path.join(__dirname,'marketing-checkout-reliability.test.cjs'),'utf8');
  const {harness:uiHarness,nodes,text}=new Function('require','__dirname',source.slice(0,source.indexOf('for(const n of [1,50])'))+'\nreturn {harness,nodes,text};')(require,__dirname);
  const h=uiHarness({cards}),page='src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx';
  h.render(page);await h.settle();const tree=h.render(page);
  return {elements:nodes(tree),copy:text(tree)};
}
test('actual learner completes the owner load for NULL-tier verification without material or LMS access',async(t)=>{
  const r=await pendingEnrollment(null).api.getOwnedLearnerCards();
  assert.equal(r.success,true);
  const errors=t.mock.method(console,'error',()=>{});
  const {elements,copy}=await renderLearner(r);
  assert.deepEqual(errors.mock.calls.map(c=>c.arguments.map(String)),[],'pending banner must not be left behind by the catch path');
  assert.match(copy,/Pendaftaran Kelas Sedang Diverifikasi/);
  assert.equal(elements.find(n=>n.type==='header').props.hasLmsAccess,false);
  assert.equal(elements.some(n=>n.type==='a'&&(n.props.href==='/dashboard'||String(n.props.href).startsWith('/belajar-mandiri/'))),false);
});
test('actual learner enables LMS navigation only for a valid enrollment tier',async(t)=>{
  const r=await pendingEnrollment(null).api.getOwnedLearnerCards();
  assert.equal(r.success,true);
  const errors=t.mock.method(console,'error',()=>{});
  const {elements,copy}=await renderLearner({...r,enrollments:r.enrollments.map(en=>({...en,tier:'expert'}))});
  assert.equal(elements.find(n=>n.type==='header').props.hasLmsAccess,true);
  assert.doesNotMatch(copy,/Pendaftaran Kelas Sedang Diverifikasi/);
  assert.deepEqual(errors.mock.calls.map(c=>c.arguments.map(String)),[]);
});
test('actual learner logs a rejected owner projection and keeps LMS/material access off',async(t)=>{
  const errors=t.mock.method(console,'error',()=>{});
  const failure=new Error('synthetic projection failure');
  const {elements,copy}=await renderLearner(async()=>{throw failure;});
  assert.deepEqual(errors.mock.calls.map(c=>c.arguments),[['Error fetching classes:',failure]]);
  assert.equal(elements.find(n=>n.type==='header').props.hasLmsAccess,false);
  assert.doesNotMatch(copy,/Pendaftaran Kelas Sedang Diverifikasi/);
  assert.equal(elements.some(n=>n.type==='a'&&(n.props.href==='/dashboard'||String(n.props.href).startsWith('/belajar-mandiri/'))),false);
});
for(const ref of [undefined,id(3)])test('missing or invalid canonical source never becomes independent NULL-tier pending '+ref,async()=>{
  const r=await pendingEnrollment(ref).api.getOwnedLearnerCards();
  assert.equal(r.success,true);
  assert.deepEqual(r.enrollments,[]);
});
