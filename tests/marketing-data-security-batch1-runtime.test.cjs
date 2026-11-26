const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const path = require('node:path');
require.extensions['.ts'] = (m, filename) => m._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText, filename);
const uid='a0000000-0000-4000-8000-000000000001';
const pid='b0000000-0000-4000-8000-000000000001';
let role=null, authError=null, profileError=null, sessionId=uid, serviceCalls=0, calls=[], insertError=null;
let serviceRows={marketing_leads_crm:[{email:'private@example.test'}]};
function client(rows={}, errors={}) { return {from(table){let filters=[], inserted=null; const q={select(){return q},eq(k,v){filters.push([k,v]);return q},in(k,vs){filters.push([k,vs]);return q},order(){return q},limit(){return q},insert(payload){inserted=payload;calls.push({table,payload});return q},update(payload){calls.push({table,payload,operation:'update'});return q},then(a,b){return execute().then(a,b)},single(){return execute(true)},maybeSingle(){return execute(true)}};async function execute(single=false){if(inserted)return {data:single?inserted:[inserted],error:insertError};calls.push({table,filters});let data=(rows[table]||[]).filter(r=>filters.every(([k,v])=>Array.isArray(v)?v.includes(r[k]):r[k]===v));return {data:single?(data[0]||null):data,error:errors[table]||null}}return q}} }
const original=Module._load;
Module._load=function(id,parent,...rest){if(id==='server-only')return {}; if(id==='next/cache')return {revalidatePath(){},revalidateTag(){},unstable_cache:fn=>fn}; if(id==='@/utils/supabase/public')return {createPublicClient:()=>client({})}; if(id==='@/utils/supabase/server')return {createClient:async()=>({...client({users:[{id:uid,role}]},{users:profileError}),auth:{getUser:async()=>({data:{user:sessionId?{id:sessionId}:null},error:authError})}})};if(id==='@/utils/supabase/admin')return {createAdminClient(){serviceCalls++;return client(serviceRows)}};if(id==='@/utils/marketing-admin-auth')return original.call(this,path.resolve('src/utils/marketing-admin-auth.ts'),parent,...rest);if(id.startsWith('@/lib/'))return original.call(this,path.resolve('src',id.slice(2)+'.ts'),parent,...rest);return original.call(this,id,parent,...rest)};
const learning=require('../src/lib/marketing-learning.server.ts');
const leads=require('../src/app/(lms)/(dashboard)/admin/marketing/leads-actions.ts');
const program={id:pid,slug:'example',lms_program_id:null};
const mutation=require('../src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts');
function access(rows={},errors={}){return learning.verifyUserProgramAccess(client({users:[{id:uid,role:null}],video_access:[],checkout_orders:[],module_access_grants:[],...rows},errors),uid,program)}
for(const record of [{is_active:false,expires_at:null},{is_active:true,expires_at:'2020-01-01'},{is_active:true,expires_at:''}]) test(`explicit invalid video grant blocks paid fallback ${JSON.stringify(record)}`,async()=>{const result=await access({video_access:[{user_id:uid,program_id:pid,...record}],checkout_orders:[{id:'order',user_id:uid,program_id:pid,tier_type:'junior',status:'paid',order_kind:'normal'}]});assert.equal(result.ok,true);assert.equal(result.data.hasAccess,false)});
test('lifetime access preserved',async()=>{const r=await access({video_access:[{user_id:uid,program_id:pid,is_active:true,expires_at:null,order_id:null,tier:'junior'}]});assert.equal(r.data.hasAccess,true)});
test('canonical modular junior order is not full access',async()=>{const r=await access({checkout_orders:[{user_id:uid,program_id:pid,tier_type:'junior',order_kind:'modular',status:'paid'}]});assert.equal(r.data.hasAccess,false)});
test('video-access error plus paid data fails closed',async()=>{const r=await access({checkout_orders:[{user_id:uid,program_id:pid,status:'paid'}]}, {video_access:{message:'offline'}});assert.equal(r.ok,false)});
test('independent canonical admin survives invalid video grant',async()=>{const r=await access({users:[{id:uid,role:'admin'}],video_access:[{user_id:uid,program_id:pid,is_active:false}]});assert.equal(r.data.isAdmin,true)});
test('independent assigned mentor and active enrollment survive invalid video grant',async()=>{
 const lms='c0000000-0000-4000-8000-000000000001';
 const shared={video_access:[{user_id:uid,program_id:pid,is_active:false}],module_access_grants:[],checkout_orders:[]};
 for(const [profile,rows] of [
  ['mentor',{batches:[{id:'batch',program_id:lms,mentor_id:uid}]}],
  ['siswa',{enrollments:[{id:'en',user_id:uid,checkout_order_id:null,status:'aktif',tier:'bootcamp',batches:{program_id:lms}}]}]
 ]){const r=await learning.verifyUserProgramAccess(client({...shared,users:[{id:uid,role:profile}],...rows}),uid,{...program,lms_program_id:lms});assert.equal(r.ok,true);assert.equal(r.data.isFullAccess,true)}
});
test('curriculum private RETURNING uses backend only after real canonical guard',async()=>{
 for(const candidate of [null,'mentor']){role=candidate;sessionId=uid;authError=profileError=null;serviceCalls=0;const r=await mutation.updateCurriculumItem(pid,{videoUrl:'private'});assert.equal(r.success,false);assert.equal(serviceCalls,0)}
 role='admin';serviceCalls=0;calls=[];serviceRows={marketing_program_curriculum:[{id:pid,video_url:'private',program_session_id:null}]};
 assert.equal((await mutation.updateCurriculumItem(pid,{videoUrl:'private'})).success,true);assert.equal(serviceCalls,1);assert.ok(calls.some(c=>c.table==='marketing_program_curriculum'&&c.operation==='update'&&c.payload.video_url==='private'));
 serviceRows={marketing_leads_crm:[{email:'private@example.test'}]};
});
test('internal notification dispatch writes authorized transaction recipient and canonical admin recipients',async()=>{
 const helper=require('../src/lib/notifications.server.ts');calls=[];
 serviceRows={users:[{id:uid,role:'admin'},{id:pid,role:'mentor'}]};
 const direct=await helper.sendInAppNotification({userId:pid,title:'Order',message:'Confirmed'});assert.equal(direct.success,true);assert.equal(calls.find(c=>c.table==='in_app_notifications').payload.user_id,pid);
 calls=[];assert.equal((await helper.notifyAdmins({title:'Order',message:'Pending'})).success,true);assert.deepEqual(calls.find(c=>c.table==='in_app_notifications').payload.map(p=>p.user_id),[uid]);
 serviceRows={marketing_leads_crm:[{email:'private@example.test'}]};
});
test('CRM checks real canonical guard before service construction',async()=>{for(const state of [{role:null},{role:'mentor'},{role:'admin',authError:{message:'bad'}},{role:'admin',profileError:{message:'bad'}},{role:'admin',sessionId:'not-a-uuid'},{role:'admin',sessionId:null}]){role=state.role;authError=state.authError||null;profileError=state.profileError||null;sessionId=state.sessionId===undefined?uid:state.sessionId;serviceCalls=0;assert.deepEqual(await leads.getMarketingLeads(),[]);assert.equal(serviceCalls,0)}role='admin';authError=profileError=null;sessionId=uid;serviceCalls=0;assert.equal((await leads.getMarketingLeads())[0].email,'private@example.test');assert.equal(serviceCalls,1)});
test('public lead write-only allowlist and uniform duplicate response',async()=>{calls=[];insertError=null;const payload={fullName:'Ani Tester',email:'a@example.test',phone:'081234567890',status:'admin',notes:'hack'};const fresh=await leads.submitMarketingLead(payload);insertError={code:'23505',message:'sensitive duplicate'};const duplicate=await leads.submitMarketingLead(payload);insertError=null;assert.deepEqual(fresh,{success:true});assert.deepEqual(duplicate,fresh);assert.ok(calls.every(c=>c.payload));assert.deepEqual(Object.keys(calls[0].payload).sort(),['full_name','email','phone','program_interest','source'].sort());calls=[];const bad=await leads.submitMarketingLead({fullName:'A',email:'bukan-email',phone:'1',source:'imported'});assert.deepEqual(bad,{success:false});assert.equal(calls.length,0)});
test('privileged notifications are server-only, not callable actions',()=>{const helper=fs.readFileSync('src/lib/notifications.server.ts','utf8');assert.match(helper,/import ['"]server-only['"]/);assert.doesNotMatch(helper,/super_admin/);const actions=fs.readFileSync('src/app/actions/notification-actions.ts','utf8');assert.doesNotMatch(actions,/export.*(?:sendInAppNotification|notifyAdmins)/);for(const f of ['src/lib/class-reminders.server.ts','src/app/(lms)/(dashboard)/admin/marketing/actions.ts'])assert.match(fs.readFileSync(f,'utf8'),/from ['"]@\/lib\/notifications.server['"]/) });
test('portal uses only canonical safe catalog and authorized current video',()=>{const page=fs.readFileSync('src/app/(lms)/(dashboard)/siswa/video/page.tsx','utf8');assert.doesNotMatch(page,/marketing-data|marketing_program_curriculum\(\*\)|getAllMarketingContent/);assert.match(page,/fetchAuthorizedVideoAction/);assert.match(page,/cancelled/);assert.match(page,/setPlayback\(null\)/)});
