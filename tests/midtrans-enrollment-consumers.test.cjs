'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/midtrans-enrollment-authority.json'),'utf8')).replay;
function load(file,mocks,cache={}){file=path.resolve(file);if(cache[file])return cache[file];const m={exports:{}};function req(key){if(key==='server-only')return {};if(Object.hasOwn(mocks,key))return mocks[key];if(key.startsWith('@/lib/'))return load('src/lib/'+key.slice(6)+'.ts',mocks,cache);if(key.startsWith('.'))return load(path.resolve(path.dirname(file),key)+'.ts',mocks,cache);throw Error('Forbidden dependency '+key);}new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(req,m,m.exports);return cache[file]=m.exports;}
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function query(rows){const q={select:()=>q,eq:()=>q,gte:()=>q,lte:()=>q,neq:()=>q,upsert:async()=>({data:null,error:null}),then:(a,b)=>Promise.resolve({data:rows,error:null}).then(a,b)};return q;}
for(const scenario of ['invalid-canonical','valid-canonical','independent','rpc-error'])test('reminder meeting link current authority '+scenario,async()=>{
 const sent=[],calls=[];const user=id(1),batch=id(2),program=id(3),enrollment=id(4);
 const row={id:enrollment,user_id:user,batch_id:batch,status:'aktif',tier:'complete',checkout_order_id:scenario==='independent'?null:id(5),users:{id:user,email:'dummy@invalid.test',full_name:'DUMMY'}};
 const admin={from(table){if(table==='sessions')return query([{id:id(6),batch_id:batch,title:'DUMMY',scheduled_at:'2026-11-15T08:00:00Z',meeting_link:'DUMMY_PRIVATE_LINK',batches:{id:batch,name:'DUMMY',program_id:program}}]);if(table==='enrollments')return query([row]);if(table==='batch_mentors')return query([]);if(table==='class_reminder_logs')return query([]);throw Error('unexpected table '+table);},rpc:async(name,args)=>{calls.push({name,args});if(name==='bootcamp_reminder_blocked_users_v1')return {data:[],error:null};assert.equal(name,'service_checkout_enrollment_authority_v2');assert.deepEqual(args,{p_enrollment_id:enrollment});return scenario==='rpc-error'?{data:{effective_tier:'complete'},error:{message:'offline'}}:{data:{contract_version:2,enrollment_id:enrollment,user_id:user,batch_id:batch,program_id:program,independent_tier:scenario==='independent'?'complete':null,effective_tier:scenario==='invalid-canonical'?null:'complete'},error:null};}};
 const api=load('src/lib/class-reminders.server.ts',{'@/utils/supabase/admin':{createAdminClient:()=>admin},'@/lib/email-service':{sendEmail:async value=>sent.push(value),generateClassReminderEmailHtml:value=>JSON.stringify(value)},'@/lib/notifications.server':{sendInAppNotification:async()=>{}}});
 const result=await api.sendDailyClassReminders({targetDate:'2026-11-15',forceResend:true});assert.equal(result.success,true);
 const eligible=['valid-canonical','independent'].includes(scenario);
 assert.equal(sent.length,eligible?1:0);
 assert.deepEqual(calls,[{name:'service_checkout_enrollment_authority_v2',args:{p_enrollment_id:enrollment}},...(eligible?[{name:'bootcamp_reminder_blocked_users_v1',args:{p_user_ids:[user]}}]:[])]);
 if(eligible)assert.equal(JSON.parse(sent[0].html).meetingLink,'DUMMY_PRIVATE_LINK');
});
module.exports={load,query,id};
