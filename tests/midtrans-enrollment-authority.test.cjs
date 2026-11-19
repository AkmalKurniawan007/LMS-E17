'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const evidence=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/midtrans-enrollment-authority.json'),'utf8')).replay;
const map=v=>JSON.parse(JSON.stringify(v).replace(/([0-9a-f]{8}-[0-9a-f]{4})-0000-0000-/g,'$1-4000-8000-'));
const f=map(evidence),owner=f.users[0].id,en=f.enrollments[0],program=f.marketing_programs[0];
function harness(current=f.current,authority=null,source=f){
 const rows={...source,video_access:[],module_access_grants:[]},calls=[],cache={};
 const session={auth:{getUser:async()=>({data:{user:{id:source.users[0].id}},error:null})},rpc:async(name,args)=>{calls.push({name,args});if(name==='get_midtrans_checkout_v2')return {data:current,error:null};if(name==='get_checkout_enrollment_authority_v2')return authority?{data:authority,error:null}:{data:null,error:{message:'unavailable'}};throw Error('unexpected RPC '+name);}};
 const service={from(table){calls.push({table});let filters=[];const q={select:()=>q,eq:(k,v)=>{filters.push(r=>r[k]===v);return q;},in:(k,v)=>{filters.push(r=>v.includes(r[k]));return q;},order:()=>q,single:async()=>({data:(rows[table]||[]).find(r=>filters.every(g=>g(r)))||null,error:null}),maybeSingle:async()=>({data:(rows[table]||[]).find(r=>filters.every(g=>g(r)))||null,error:null}),then:(a,b)=>Promise.resolve({data:(rows[table]||[]).filter(r=>filters.every(g=>g(r))),error:null}).then(a,b)};return q;},rpc(){throw Error('service impersonation forbidden');}};
 function load(file){file=path.resolve(file);if(cache[file])return cache[file];const m={exports:{}};const req=key=>{if(key==='server-only')return {};if(key==='@/utils/supabase/admin')return {createAdminClient:()=>service};if(key==='@/utils/supabase/server')return {createClient:async()=>session};if(key==='@/lib/bnsp.server')return {ensureBnspProgress:async()=>{throw Error('no writes allowed');}};if(key.startsWith('@/lib/'))return load('src/lib/'+key.slice(6)+'.ts');if(key.startsWith('.'))return load(path.resolve(path.dirname(file),key)+'.ts');throw Error('unexpected import '+key);};new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(req,m,m.exports);return cache[file]=m.exports;}
 session.from=service.from;
 return {load,service,session,calls};
}
test('actual SQL complete placement preserves reused independent expert physical basis',()=>{assert.equal(f.valid.class_state,'active');assert.equal(f.current.class_state,'needs_review');assert.equal(f.before.tier,'expert');assert.equal(en.tier,'expert');assert.equal(en.id,f.before.id);assert.equal(en.checkout_order_id,null);assert.equal(en.created_at,f.before.created_at);assert.equal(f.placements[0].basis_tier,'expert');});
test('actual SQL refund cannot launder complete through NULL-source resolver',async()=>{const h=harness();const r=await h.load('src/lib/marketing-learning.server.ts').verifyUserProgramAccess(h.service,owner,program,{userId:owner,client:h.session});assert.equal(r.ok,true);assert.equal(r.data.tier,'expert');});
test('actual requireCapability denies refunded complete increment, preserves expert class rights',async()=>{const h=harness();const guard=h.load('src/lib/access-tier.server.ts').requireCapability;await assert.rejects(guard(owner,en.batch_id,'bnsp_exam'),/FORBIDDEN_TIER_ACCESS|UNAUTHORIZED_NO_ACCESS/);assert.equal((await guard(owner,en.batch_id,'live_session')).tier,'expert');});

const matrix=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/midtrans-enrollment-authority.json'),'utf8')).matrix || [];
for(const entry of [{variant:'NULL-expert',replay:evidence},...matrix])for(const valid of [true,false])for(const global of [true,false])test('native '+entry.variant+' current '+valid+' actual guard global '+global,async()=>{
 const source=map(entry.replay),e=source.enrollments[0],user=source.users[0].id;
 const current=valid?source.valid:source.current,authority=valid?source.authority_valid:source.authority_invalid;
 const h=harness(current,authority,source),guard=h.load('src/lib/access-tier.server.ts').requireCapability;
 const target=global?null:e.batch_id;
 const tier=authority.effective_tier;
 if(tier==='complete'||tier==='bootcamp')assert.equal((await guard(user,target,'bnsp_exam')).tier,tier);
 else await assert.rejects(guard(user,target,'bnsp_exam'),/FORBIDDEN_TIER_ACCESS|UNAUTHORIZED_NO_ACCESS/);
 if(tier)assert.equal((await guard(user,e.batch_id,'live_session')).tier,tier);
 else await assert.rejects(guard(user,e.batch_id,'live_session'),/UNAUTHORIZED_NO_ACCESS/);
 await assert.rejects(guard(user,'99999999-9999-4999-8999-999999999999','bnsp_exam'),/UNAUTHORIZED_NO_ACCESS/);
 const result=await h.load('src/lib/marketing-learning.server.ts').verifyUserProgramAccess(h.service,user,source.marketing_programs[0],{userId:user,client:h.session});
 assert.equal(result.ok,true);assert.equal(result.data.tier,tier);
 const projection=await h.load('src/lib/enrollment-authority-actions.ts').getOwnedClassEnrollments();
 assert.equal(projection.error,null);assert.equal(projection.data[0].tier,tier);
 assert.deepEqual(Object.keys(projection.data[0]).sort(),['id','user_id','batch_id','status','tier'].sort());
});

for(const valid of [true,false])test('actual private session material action canonical-only current '+valid,async()=>{
 const native=map(matrix.find(r=>r.variant==='canonical-only').replay),e=native.enrollments[0];
 const sessionId='99999999-9999-4999-8999-999999999997',materialId='99999999-9999-4999-8999-999999999996';
 const source={...native,sessions:[{id:sessionId,batch_id:e.batch_id,title:'DUMMY',session_type:'online',meeting_link:'NOT_A_DTO'}],materials:[{id:materialId,session_id:sessionId,title:'DUMMY',type:'youtube',content_url:'DUMMY_PRIVATE_VIDEO'}]};
 const h=harness(valid?native.valid:native.current,valid?native.authority_valid:native.authority_invalid,source);
 const result=await h.load('src/lib/enrollment-authority-actions.ts').getOwnedClassMaterial(sessionId,materialId);
 if(valid){assert.equal(result.error,null);assert.equal(result.data.material.content_url,'DUMMY_PRIVATE_VIDEO');assert.doesNotMatch(JSON.stringify(result),/NOT_A_DTO|batch_id|user_id|checkout/);}
 else{assert.equal(result.data,null);assert.ok(!h.calls.some(c=>c.table==='materials'));}
});

for(const valid of [true,false])for(const bound of [true,false])test('actual BNSP question action current '+valid+' exact batch '+bound,async()=>{
 const source={...f,quizzes:[{id:'99999999-9999-4999-8999-999999999998',is_bnsp:true,sessions:{batch_id:bound?en.batch_id:null}}],quiz_questions:[{id:'question',question_text:'DUMMY',options:[],correct_answer:'PRIVATE'}]};
 const h=harness(valid?f.valid:f.current,valid?f.authority_valid:f.authority_invalid,source);
 const action=h.load('src/app/(lms)/(dashboard)/siswa/quiz/bnsp-actions.ts').getBnspQuizQuestions;
 if(valid&&bound){const r=await action(source.quizzes[0].id);assert.equal(r.success,true);assert.doesNotMatch(JSON.stringify(r),/PRIVATE|correct_answer/);}
 else {await assert.rejects(action(source.quizzes[0].id));assert.ok(!h.calls.some(c=>c.table==='quiz_questions'));}
});

for(const bad of ['user_id','batch_id','program_id','enrollment_id','missing','extra','error-data'])test('strict current authority '+bad+' cannot grant canonical-only increment',async()=>{
 const row=matrix.find(r=>r.variant==='canonical-only');assert.ok(row,'actual native canonical-only fixture required');
 const source=map(row.replay),e=source.enrollments[0],user=source.users[0].id;
 const response={data:{...source.authority_valid},error:null};
 if(bad==='missing')delete response.data.effective_tier;
 else if(bad==='extra')response.data.private_payload='must reject';
 else if(bad==='error-data')response.error={message:'offline'};
 else response.data[bad]='99999999-9999-4999-8999-999999999999';
 const h=harness(source.valid,null,source);h.session.rpc=async()=>response;
 const helper=h.load('src/lib/enrollment-authority.server.ts');
 assert.equal(await helper.effectiveEnrollmentTier(h.service,e,user,e.batches.program_id,{userId:user,client:h.session}),null);
 const guard=h.load('src/lib/access-tier.server.ts').requireCapability;
 await assert.rejects(guard(user,e.batch_id,'bnsp_exam'),/UNAUTHORIZED_NO_ACCESS/);
});
