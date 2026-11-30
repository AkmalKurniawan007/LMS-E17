'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const P='program', LMS='lms'
function setup(rpc, failedId) {
  const data={marketing_programs:[{id:P,lms_program_id:LMS}], program_sessions:[{id:'a',program_id:LMS,order_number:1,title:'A'},{id:'b',program_id:LMS,order_number:2,title:'B'},{id:'c',program_id:LMS,order_number:3,title:'C'}],
    marketing_program_curriculum:[{id:'positional',program_id:P,sort_order:1,program_session_id:null},{id:'bound',program_id:P,sort_order:2,program_session_id:'a'},{id:'linked-null',program_id:P,sort_order:2,program_session_id:null},{id:'adopt',program_id:P,sort_order:3,program_session_id:null}],
    course_module_lessons:[{program_id:P,curriculum_source_id:'linked-null'}]}
  const writes=[]
  const client={rpc:async()=>rpc,from(table){let payload, insert=false;const filters=[];const chain={
    select:()=>chain, order:()=>chain, eq:(key,val)=>{filters.push([key,val]);return chain}, is:(key,val)=>chain.eq(key,val),
    insert:p=>{insert=true;payload=p;return chain}, update:p=>{payload=p;return chain},
    then:(yes,no)=>Promise.resolve(read()).then(yes,no),single:async()=>read(true),maybeSingle:async()=>read(true),
  };function read(single){
    let rows=data[table].filter(row=>filters.every(([k,v])=>row[k]===v));
    if(payload){
      if(insert)rows=[{id:'inserted-'+payload.program_session_id,...payload}];
      writes.push({table,ids:rows.map(r=>r.id),payload,filters});
      if(rows.some(r=>r.id===failedId))return {error:{message:'fixture blocked write'},data:null};
      if(insert)data[table].push(...rows); else rows.forEach(r=>Object.assign(r,payload));
    }
    return {error:null,data:single?rows[0]??null:rows};
  }return chain;}}
  const exports={}
  const deps={'next/cache':{revalidatePath(){}},'@/utils/supabase/server':{createClient:async()=>client},'@/utils/supabase/admin':{createAdminClient:()=>client},'@/utils/marketing-admin-auth':{verifyMarketingAdmin:async()=>({ok:true})},'@/lib/marketing-catalog.server':{revalidateMarketingCatalog(){}}}
  const code=fs.readFileSync('src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts','utf8')
  vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:n=>deps[n],console:{error(){}}})
  return {sync:direction=>exports.syncMarketingCurriculumWithLms(P,direction),writes,data}
}
const missing={error:{code:'PGRST202'},data:null}
test('pull fallback matches exact scoped source first and only adopts unmapped unlinked positional rows',async()=>{
  const h=setup(missing)
  assert.equal((await h.sync()).success,true)
  assert.deepEqual(h.writes.map(w=>w.ids[0]),['bound','inserted-b','adopt',P])
  assert.equal(h.writes[0].filters.some(([k,v])=>k==='program_id'&&v===P),true)
  assert.equal(h.data.marketing_program_curriculum.find(r=>r.id==='linked-null').program_session_id,null)
})
test('sync reports guarded RPC errors without a fallback and stops a partial fallback on write error',async()=>{
  for(const receipt of [{error:{code:'23514',message:'source guard'},data:null},{error:{code:'42883',message:'function nested_proxy() does not exist'},data:null},{data:{success:false,error:'stale'}},{error:null,data:{success:true,synced_count:'2'}}]){
    const h=setup(receipt)
    assert.equal((await h.sync()).success,false)
    assert.equal(h.writes.length,0)
  }
  const h=setup(missing,'adopt')
  const result=await h.sync()
  assert.equal(result.success,false)
  assert.match(result.error,/fixture blocked write/)
  assert.match(result.error,/sebagian/i)
  assert.equal(h.writes.some(w=>w.table==='marketing_programs'),false)
})
test('missing Push RPC with any linked source stops before touching even unrelated LMS rows',async()=>{
  const h=setup(missing)
  const result=await h.sync('push_to_lms')
  assert.equal(result.success,false)
  assert.match(result.error,/RPC/i)
  assert.equal(h.writes.length,0)
})
