// Offline: admin action for the video access duration. Real verifyMarketingAdmin + real action code, mocked clients.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),Module=require('node:module'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const ADMIN='a0000000-0000-4000-8000-000000000001',PROG='b0000000-0000-4000-8000-000000000001';
let session=null,role=null,roleError=null,writes=[],reads=[],dbError=null,configRows=[],serviceTouched=0,revalidated=[];
const session_client=()=>({auth:{getUser:async()=>({data:{user:session},error:null})},from(table){
 if(table==='users')return {select:()=>({eq:()=>({single:async()=>roleError?{data:null,error:roleError}:{data:role===undefined?null:{role},error:null}})})};
 return {upsert:async(row,opts)=>{writes.push({table,row,opts});return {error:dbError};},select:()=>({eq:async(k,v)=>{reads.push({table,k,v});return {data:dbError?null:configRows,error:dbError};}})};}});
const original=Module._load;
Module._load=function(id,parent,...rest){
 if(id==='server-only')return {};
 if(id==='next/cache')return {revalidatePath:p=>revalidated.push(p),revalidateTag(){},unstable_cache:fn=>fn};
 if(id==='@/utils/supabase/server')return {createClient:async()=>session_client()};
 if(id==='@/utils/supabase/admin')return {createAdminClient:()=>{serviceTouched++;throw Error('service client must not be used for config');}};
 if(id==='@/lib/marketing-catalog.server')return {getCachedActiveMarketingPrograms:async()=>[],revalidateMarketingCatalog(){}};
 if(id.startsWith('@/'))return original.call(this,require('node:path').resolve(__dirname,'..','src',id.slice(2)),parent,...rest);
 return original.call(this,id,parent,...rest);};
const actions=require('../src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts');
function reset(){session={id:ADMIN};role='admin';roleError=null;writes=[];reads=[];dbError=null;configRows=[];serviceTouched=0;revalidated=[];}

test('admin may set a duration; row is keyed by program+package and revalidates',async()=>{
 reset();const r=await actions.setVideoAccessDuration({programId:PROG,package:'expert',months:6});
 assert.deepEqual(r,{success:true});assert.deepEqual(writes,[{table:'video_access_duration_config',row:{program_id:PROG,package:'expert',months:6},opts:{onConflict:'program_id,package'}}]);
 assert.ok(revalidated.includes('/admin/marketing/programs'));assert.equal(serviceTouched,0);
});
test('empty (null) means forever and is stored explicitly',async()=>{
 reset();assert.equal((await actions.setVideoAccessDuration({programId:PROG,package:'module',months:null})).success,true);assert.equal(writes[0].row.months,null);
});
test('everyone but a verified admin is refused before any database write or read',async()=>{
 for(const state of [{session:null},{role:null},{role:'mentor'},{role:'siswa'},{role:undefined},{roleError:{message:'x'}}]){
  reset();if('session' in state)session=state.session;if('role' in state)role=state.role;if('roleError' in state)roleError=state.roleError;
  const w=await actions.setVideoAccessDuration({programId:PROG,package:'expert',months:3});assert.equal(w.success,false,JSON.stringify(state));assert.deepEqual(writes,[]);
  const g=await actions.getVideoAccessDurations(PROG);assert.equal(g.success,false);assert.deepEqual(reads,[]);
 }
});
test('invalid input is rejected even for an admin',async()=>{
 for(const bad of [{programId:'nope',package:'expert',months:3},{programId:PROG,package:'junior',months:3},{programId:PROG,package:'expert',months:0},{programId:PROG,package:'expert',months:121},{programId:PROG,package:'expert',months:1.5},{programId:PROG,package:'expert',months:'6'},{programId:PROG,package:'expert',months:-1},{programId:PROG,package:'expert',months:NaN},{programId:PROG,package:'expert',months:undefined}]){
  reset();const r=await actions.setVideoAccessDuration(bad);assert.equal(r.success,false,JSON.stringify(bad));assert.deepEqual(writes,[]);}
});
test('database refusal (RLS) is reported, not swallowed',async()=>{
 reset();dbError={message:'new row violates row-level security policy'};const r=await actions.setVideoAccessDuration({programId:PROG,package:'complete',months:12});
 assert.equal(r.success,false);assert.doesNotMatch(r.error,/row-level|policy/);assert.deepEqual(revalidated,[]);
});
test('admin read maps rows; missing package = forever; failures surface',async()=>{
 reset();configRows=[{package:'module',months:3},{package:'expert',months:null},{package:'bogus',months:9}];
 assert.deepEqual(await actions.getVideoAccessDurations(PROG),{success:true,durations:{module:3,expert:null,complete:null}});
 reset();dbError={message:'down'};assert.equal((await actions.getVideoAccessDurations(PROG)).success,false);
 reset();assert.equal((await actions.getVideoAccessDurations('x')).success,false);
});
test('source: uses the admin-verified session client (never the service client) and the file is a server-actions module',()=>{
 const src=fs.readFileSync('src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts','utf8');
 const seg=src.slice(src.indexOf('VIDEO ACCESS DURATION'));assert.match(seg,/verifyMarketingAdmin\(supabase\)/);assert.doesNotMatch(seg,/createAdminClient/);assert.match(src,/^'use server'/);
});
