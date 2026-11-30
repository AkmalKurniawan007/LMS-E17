// Offline: actual readers with filtered rows. Expiry is enforced server-side, with the exact Indonesian message.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,USER=id(1),PROGRAM=id(2),ORDER=id(3),MODULE=id(20),LESSON=id(30),GRANT=id(21);
const {fixture}=require('./midtrans-task4-fixtures.cjs');
const DAY=86400000, past=new Date(Date.now()-40*DAY).toISOString(), future=new Date(Date.now()+40*DAY).toISOString();
const program={id:PROGRAM,slug:'p',name:'Program P',short_name:'P',description:null,is_active:true,lms_program_id:null};
function load(rows,opts={}){const calls=[];let sessionUser=opts.sessionUser===undefined?USER:opts.sessionUser;
 const service={from(table){const filters=[];const q={select:f=>{calls.push([table,f]);return q;},eq:(k,v)=>{filters.push(r=>r[k]===v);return q;},in:(k,vs)=>{filters.push(r=>vs.includes(r[k]));return q;},order:()=>q,limit:()=>q,
  then:(a,b)=>Promise.resolve(opts.failTable===table?{data:null,error:{message:'down'}}:{data:(rows[table]||[]).filter(r=>filters.every(f=>f(r))),error:null}).then(a,b),
  maybeSingle:async()=>({data:(rows[table]||[]).find(r=>filters.every(f=>f(r)))||null,error:null})};return q;},rpc(){throw Error('Service must not impersonate owner');}};
 const session={auth:{getUser:async()=>({data:{user:sessionUser?{id:sessionUser}:null},error:null})},rpc:async(_,args)=>{const o=(rows.checkout_orders||[]).find(x=>x.id===args.p_order_id)||{};return {data:{...fixture().read,order_id:o.id,order_kind:o.order_kind,tier_type:o.tier_type,class_state:o.order_kind==='modular'?'not_applicable':fixture().read.class_state,payment_state:'received',material_state:'available'},error:null};},from:service.from};
 const cache={};
 function req(name){if(name==='server-only')return {};if(name==='@/utils/supabase/server')return {createClient:async()=>session};if(name==='@/utils/supabase/admin')return {createAdminClient:()=>service};
  if(name.startsWith('@/'))return compile(path.resolve('src',name.slice(2))+'.ts');
  if(name.startsWith('.'))return compile(path.resolve('src/lib',name)+'.ts');throw Error('Unexpected import '+name);}
 function compile(file){if(cache[file])return cache[file];const m={exports:{}};cache[file]=m.exports;new Function('require','module','exports',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(req,m,m.exports);return cache[file]=m.exports;}
 return {learning:compile(path.resolve('src/lib/marketing-learning.server.ts')),commerce:compile(path.resolve('src/lib/module-commerce.server.ts')),service,calls};}
const modularRows=(grant,expiry)=>({users:[{id:USER,role:null}],marketing_programs:[program],
 checkout_orders:[{id:ORDER,user_id:USER,program_id:PROGRAM,status:'paid',order_kind:'modular',tier_type:'junior',payment_method:'midtrans',intent_id:id(4)}],
 module_access_grants:[{id:GRANT,user_id:USER,program_id:PROGRAM,module_id:MODULE,checkout_order_id:ORDER,is_active:true,expires_at:null,...grant}],
 video_access_grant_expiry:expiry===undefined?[]:expiry,
 course_modules:[{id:MODULE,program_id:PROGRAM,title:'Modul Satu',sort_order:1,is_published:true}],
 course_module_lessons:[{id:LESSON,module_id:MODULE,program_id:PROGRAM,title:'Pelajaran',video_url:'https://example.test/v',is_published:true,curriculum_source_id:null,source:null}]});
const rec=(over)=>({grant_kind:'module',grant_id:GRANT,order_id:ORDER,user_id:USER,program_id:PROGRAM,module_id:MODULE,expires_at:null,...over});
const reader=h=>({userId:USER,client:{rpc:async()=>({data:{...fixture().read,order_kind:'modular',tier_type:'junior',class_state:'not_applicable',payment_state:'received',material_state:'available'},error:null})}});
const verify=(h)=>h.learning.verifyUserProgramAccess(h.service,USER,program,reader(h),true);
const MESSAGE=/^Masa akses video Anda telah berakhir pada \d{1,2} [A-Z][a-z]+ \d{4}\.$/;

const expiryLib=(()=>{const c={};new Function('require','module','exports',ts.transpileModule(fs.readFileSync('src/lib/video-access-expiry.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(()=>({}),{exports:c},c);return c;})();
test('helpers: exact message and Jakarta date',()=>{
 const {videoAccessExpiredMessage,isExpired,earliestLimit,latestLimit}=expiryLib;
 assert.equal(videoAccessExpiredMessage('2026-10-01T03:00:00Z'),'Masa akses video Anda telah berakhir pada 1 Oktober 2026.');
 assert.equal(videoAccessExpiredMessage('2026-09-30T20:00:00Z'),'Masa akses video Anda telah berakhir pada 1 Oktober 2026.');
 assert.equal(isExpired(null,new Date()),false);assert.equal(isExpired('garbage',new Date()),true);assert.equal(isExpired(past,new Date()),true);assert.equal(isExpired(future,new Date()),false);
 assert.equal(earliestLimit(null,'2026-02-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),'2026-01-01T00:00:00.000Z');assert.equal(earliestLimit(null,undefined),null);
 assert.equal(latestLimit(['2026-02-01T00:00:00.000Z',null]),null);assert.equal(latestLimit(['2026-02-01T00:00:00.000Z','2026-03-01T00:00:00.000Z']),'2026-03-01T00:00:00.000Z');
});

// ---- module (Paket 1) rights
test('module right: forever (no record), NULL record and active record are owned; limit reported',async()=>{
 for(const [expiry,expected] of [[undefined,null],[[rec({expires_at:null})],null],[[rec({expires_at:future})],future]]){
  const r=await verify(load(modularRows({},expiry)));assert.equal(r.ok,true);assert.equal(r.data.hasAccess,true);assert.deepEqual(r.data.ownedModuleIds,[MODULE]);assert.equal(r.data.moduleExpiries[MODULE],expected);assert.equal(r.data.expiredAt,null);}
});
test('module right: expired record is denied with the module end date',async()=>{
 const r=await verify(load(modularRows({},[rec({expires_at:past})])));assert.equal(r.ok,true);assert.equal(r.data.hasAccess,false);assert.deepEqual(r.data.ownedModuleIds,[]);assert.equal(new Date(r.data.expiredAt).toISOString(),new Date(past).toISOString());assert.ok(r.data.expiredModules[MODULE]);
});
test('module right: expired grants.expires_at column (manual) is denied the same way; invalid values never grant',async()=>{
 const r=await verify(load(modularRows({expires_at:past})));assert.equal(r.data.hasAccess,false);assert.ok(r.data.expiredAt);
 const bad=await verify(load(modularRows({expires_at:'not-a-date'})));assert.equal(bad.data.hasAccess,false);
 const undef=await verify(load(modularRows({expires_at:undefined})));assert.equal(undef.data.hasAccess,false);
});
test('module right: earliest of column and record wins',async()=>{
 const r=await verify(load(modularRows({expires_at:future},[rec({expires_at:past})])));assert.equal(r.data.hasAccess,false);
});
test('module right: an expired grant does not hide a renewed one',async()=>{
 const rows=modularRows({},[rec({expires_at:past}),rec({grant_id:id(22),expires_at:future})]);rows.module_access_grants.push({...rows.module_access_grants[0],id:id(22)});
 const r=await verify(load(rows));assert.equal(r.data.hasAccess,true);assert.equal(r.data.moduleExpiries[MODULE],future);assert.deepEqual(r.data.expiredModules,{});
});
test('module right: expiry lookup failure fails closed',async()=>{
 const r=await verify(load(modularRows({}),{failTable:'video_access_grant_expiry'}));assert.equal(r.ok,false);assert.match(r.error,/fail closed/);
});
test('module right: another buyer\'s expiry row is ignored',async()=>{
 const r=await verify(load(modularRows({},[rec({user_id:id(99),expires_at:past})])));assert.equal(r.data.hasAccess,true);
});

// ---- bundle (Paket 2/3) rights
const bundleRows=(expiry,tier='expert')=>({users:[{id:USER,role:null}],marketing_programs:[program],
 checkout_orders:[{id:ORDER,user_id:USER,program_id:PROGRAM,status:'paid',order_kind:'bundle',tier_type:tier,payment_method:'midtrans',intent_id:id(4)}],
 video_access_grant_expiry:expiry||[]});
const brec=over=>({grant_kind:'bundle',grant_id:id(40),order_id:ORDER,user_id:USER,program_id:PROGRAM,module_id:null,expires_at:null,...over});
const bverify=h=>h.learning.verifyUserProgramAccess(h.service,USER,program,{userId:USER,client:{rpc:async()=>({data:{...fixture().read,payment_state:'received',material_state:'available'},error:null})}},true);
test('bundle right: forever (no record / NULL) and active are owned; expired is denied',async()=>{
 for(const [expiry,exp] of [[undefined,null],[[brec({expires_at:null})],null],[[brec({expires_at:future})],future]]){const r=await bverify(load(bundleRows(expiry)));assert.equal(r.data.hasAccess,true);assert.equal(r.data.isFullAccess,true);assert.equal(r.data.expiresAt,exp);}
 const r=await bverify(load(bundleRows([brec({expires_at:past})])));assert.equal(r.data.hasAccess,false);assert.equal(r.data.isFullAccess,false);assert.ok(r.data.expiredAt);
});
test('bundle right: lookup failure fails closed',async()=>{
 const r=await bverify(load(bundleRows([]),{failTable:'video_access_grant_expiry'}));assert.equal(r.ok,false);
});

// ---- playback (server action path) and the manual module reader
test('playback: expired module is refused server-side with the clear message; active plays; forever plays',async()=>{
 const expired=load(modularRows({},[rec({expires_at:past})]));
 const denied=await expired.learning.getAuthorizedLearnerLessonVideo({programIdentifier:'p',lessonId:LESSON,moduleId:MODULE,type:'modular'});
 assert.equal(denied.ok,false);assert.equal(denied.status,403);assert.match(denied.error,MESSAGE);assert.equal(JSON.stringify(denied).includes('example.test'),false);
 for(const expiry of [[rec({expires_at:future})],[rec({expires_at:null})],undefined]){
  const ok=await load(modularRows({},expiry)).learning.getAuthorizedLearnerLessonVideo({programIdentifier:'p',lessonId:LESSON,moduleId:MODULE,type:'modular'});assert.equal(ok.ok,true);assert.equal(ok.data.videoUrl,'https://example.test/v');}
});
test('playback: expired bundle is refused with the message; nothing is leaked',async()=>{
 const h=load({...bundleRows([brec({expires_at:past})]),course_modules:[{id:MODULE,program_id:PROGRAM,sort_order:1,is_published:true}],course_module_lessons:[{id:LESSON,module_id:MODULE,program_id:PROGRAM,title:'T',video_url:'https://example.test/v',is_published:true,curriculum_source_id:null,source:null}]});
 const denied=await h.learning.getAuthorizedLearnerLessonVideo({programIdentifier:'p',lessonId:LESSON,moduleId:MODULE,type:'modular'});
 assert.equal(denied.ok,false);assert.match(denied.error,MESSAGE);
});
test('manual module reader (module-commerce): expired denied with message; active and forever allowed',async()=>{
 const expired=await load(modularRows({},[rec({expires_at:past})])).commerce.getAuthorizedLessonVideo({programId:PROGRAM,moduleId:MODULE,lessonId:LESSON});
 assert.equal(expired.ok,false);assert.equal(expired.status,403);assert.match(expired.error,MESSAGE);
 for(const expiry of [[rec({expires_at:future})],[rec({expires_at:null})],undefined]){const ok=await load(modularRows({},expiry)).commerce.getAuthorizedLessonVideo({programId:PROGRAM,moduleId:MODULE,lessonId:LESSON});assert.equal(ok.ok,true);}
 const failed=await load(modularRows({}),{failTable:'video_access_grant_expiry'}).commerce.getAuthorizedLessonVideo({programId:PROGRAM,moduleId:MODULE,lessonId:LESSON});assert.equal(failed.ok,false);
});
test('legacy video_access past expiry yields the same message',async()=>{
 const rows={users:[{id:USER,role:null}],marketing_programs:[program],video_access:[{id:id(50),user_id:USER,program_id:PROGRAM,tier:'junior',is_active:true,expires_at:past,order_id:null}],
  course_modules:[{id:MODULE,program_id:PROGRAM,sort_order:1,is_published:true}],course_module_lessons:[{id:LESSON,module_id:MODULE,program_id:PROGRAM,title:'T',video_url:'https://example.test/v',is_published:true,curriculum_source_id:null,source:null}]};
 const denied=await load(rows).commerce.getAuthorizedLessonVideo({programId:PROGRAM,moduleId:MODULE,lessonId:LESSON});assert.equal(denied.ok,false);assert.match(denied.error,MESSAGE);
});

// ---- owned programs list
const OTHER=id(60);
test('owned programs: only programs with rights are listed, with end dates; unowned and signed-out are not',async()=>{
 const rows=modularRows({},[rec({expires_at:future})]);rows.marketing_programs=[program,{...program,id:OTHER,slug:'other',name:'Program Lain'}];
 const list=await load(rows).learning.listOwnedVideoPrograms({id:USER});assert.equal(list.ok,true);
 assert.deepEqual(list.data.map(p=>p.programId),[PROGRAM]);assert.equal(list.data[0].status,'active');assert.equal(list.data[0].isFullAccess,false);
 assert.deepEqual(list.data[0].modules.map(m=>[m.id,m.title,m.accessUntil,m.expired]),[[MODULE,'Modul Satu',future,false]]);
 const none=await load(rows,{sessionUser:null}).learning.listOwnedVideoPrograms();assert.equal(none.ok,false);assert.equal(none.status,401);
});
test('owned programs: expired shows state with the date; forever bundle has null accessUntil; admin sees all programs',async()=>{
 const expired=await load(modularRows({},[rec({expires_at:past})])).learning.listOwnedVideoPrograms({id:USER});
 assert.equal(expired.data[0].status,'expired');assert.ok(expired.data[0].expiredAt);assert.equal(expired.data[0].modules[0].expired,true);
 const forever=await load(bundleRows([brec({expires_at:null})])).learning.listOwnedVideoPrograms({id:USER});assert.equal(forever.data[0].status,'active');assert.equal(forever.data[0].isFullAccess,true);assert.equal(forever.data[0].accessUntil,null);
 const ltd=await load(bundleRows([brec({expires_at:future})])).learning.listOwnedVideoPrograms({id:USER});assert.equal(ltd.data[0].accessUntil,future);
 const admin={users:[{id:USER,role:'admin'}],marketing_programs:[program,{...program,id:OTHER,slug:'o2'}]};
 const all=await load(admin).learning.listOwnedVideoPrograms({id:USER});assert.deepEqual(all.data.map(p=>p.programId).sort(),[PROGRAM,OTHER].sort());assert.equal(all.data[0].isAdmin,true);
 const unowned=await load({users:[{id:USER,role:null}],marketing_programs:[program]}).learning.listOwnedVideoPrograms({id:USER});assert.deepEqual(unowned.data,[]);
});

// ---- placed buyers: class enrollment must not grant unlimited video
const LMS=id(70),BATCH=id(71),ENR=id(72),MENTOR=id(73);
const lmsProgram={...program,lms_program_id:LMS};
const enrRow=(over)=>({id:ENR,user_id:USER,batch_id:BATCH,tier:'expert',status:'aktif',checkout_order_id:ORDER,batches:{id:BATCH,program_id:LMS},...over});
const placedRows=(expiry,enr,orderOver)=>({users:[{id:USER,role:null}],marketing_programs:[lmsProgram],
 checkout_orders:[{id:ORDER,user_id:USER,program_id:PROGRAM,status:'paid',order_kind:'bundle',tier_type:'expert',payment_method:'midtrans',intent_id:id(4),...orderOver}],
 enrollments:[enr===undefined?enrRow():enr].filter(Boolean),video_access_grant_expiry:expiry||[]});
const placedReader={userId:USER,client:{rpc:async(name,args)=>name==='get_checkout_enrollment_authority_v2'
 ?{data:{contract_version:2,enrollment_id:ENR,user_id:USER,batch_id:BATCH,program_id:LMS,independent_tier:null,effective_tier:'expert'},error:null}
 :{data:{...fixture().read,payment_state:'received',material_state:'available'},error:null}}};
const pverify=(h,uid=USER)=>h.learning.verifyUserProgramAccess(h.service,uid,lmsProgram,placedReader,true);
test('placed buyer: enrollment does not grant forever; override expiry shown as accessUntil',async()=>{
 const h=load(placedRows([brec({expires_at:future})]));
 const r=await pverify(h);assert.equal(r.data.hasAccess,true);assert.equal(r.data.expiresAt,future);
 const list=await load(placedRows([brec({expires_at:future})])).learning.listOwnedVideoPrograms({id:USER});
 assert.equal(list.data[0].accessUntil,future);
});
test('placed buyer: expired override is denied video while enrollment stays active',async()=>{
 const rows=placedRows([brec({expires_at:past})]);
 const r=await pverify(load(rows));assert.equal(r.data.hasAccess,false);assert.equal(r.data.isFullAccess,false);assert.ok(r.data.expiredAt);
 assert.equal(rows.enrollments[0].status,'aktif');
});
test('placed buyer: no expiry row stays forever',async()=>{
 const r=await pverify(load(placedRows([])));assert.equal(r.data.hasAccess,true);assert.equal(r.data.expiresAt,null);
});
test('manual/legacy enrollment (no canonical order) keeps unlimited video',async()=>{
 for(const enr of [enrRow({checkout_order_id:null}),enrRow({checkout_order_id:id(80)})]){
  const rows=placedRows([brec({expires_at:past})],enr,{});
  rows.checkout_orders.push({id:id(80),user_id:USER,program_id:PROGRAM,status:'paid',order_kind:null,tier_type:'expert',payment_method:'manual',intent_id:null,scope_hash:null});
  const r=await pverify(load(rows));assert.equal(r.data.hasAccess,true);assert.equal(r.data.expiresAt,null);}
});
test('placed buyer + manual enrollment: most permissive wins',async()=>{
 const rows=placedRows([brec({expires_at:past})]);rows.enrollments.push(enrRow({id:id(74),checkout_order_id:null}));
 const r=await pverify(load(rows));assert.equal(r.data.hasAccess,true);
});
test('placed buyer: admin and assigned mentor unaffected',async()=>{
 const a=placedRows([brec({expires_at:past})]);a.users=[{id:USER,role:'admin'}];
 assert.equal((await pverify(load(a))).data.hasAccess,true);
 const m=placedRows([brec({expires_at:past})]);m.users=[{id:USER,role:'mentor'}];m.mentor_programs=[{mentor_id:USER,program_id:LMS}];m.program_mentors=m.mentor_programs;m.batches=[{id:BATCH,program_id:LMS,mentor_id:USER}];
 const r=await pverify(load(m));
 if(r.data.isMentor!==true)assert.fail('mentor fixture not recognised: '+JSON.stringify(r.data));
 assert.equal(r.data.hasAccess,true);
});
