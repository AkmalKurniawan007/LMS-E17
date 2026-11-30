// Offline: per-buyer video access override. Real verifyMarketingAdmin + real action code + real pure helpers, mocked clients.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),ts=require('typescript');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,f);
const ADMIN='a0000000-0000-4000-8000-000000000001',PROG='b0000000-0000-4000-8000-000000000001',GRANT='c0000000-0000-4000-8000-000000000001';
let session=null,role=null,roleError=null,rpcs=[],rpcResult={data:null,error:null},serviceTouched=0,revalidated=[],otherWrites=0;
const session_client=()=>({auth:{getUser:async()=>({data:{user:session},error:null})},
 from(table){if(table==='users')return {select:()=>({eq:()=>({single:async()=>roleError?{data:null,error:roleError}:{data:role===undefined?null:{role},error:null}})})};otherWrites++;throw Error('unexpected table '+table);},
 rpc:async(name,args)=>{rpcs.push({name,args});return typeof rpcResult==='function'?rpcResult(name,args):rpcResult;}});
const original=Module._load;
Module._load=function(id,parent,...rest){
 if(id==='server-only')return {};
 if(id==='next/cache')return {revalidatePath:p=>revalidated.push(p),revalidateTag(){},unstable_cache:fn=>fn};
 if(id==='@/utils/supabase/server')return {createClient:async()=>session_client()};
 if(id==='@/utils/supabase/admin')return {createAdminClient:()=>{serviceTouched++;throw Error('service client must not be used');}};
 if(id==='@/lib/marketing-catalog.server')return {getCachedActiveMarketingPrograms:async()=>[],revalidateMarketingCatalog(){}};
 if(id.startsWith('@/'))return original.call(this,path.resolve(__dirname,'..','src',id.slice(2)),parent,...rest);
 return original.call(this,id,parent,...rest);};
const actions=require('../src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts');
const lib=require('../src/lib/video-access-buyers.ts');
function reset(){session={id:ADMIN};role='admin';roleError=null;rpcs=[];rpcResult={data:null,error:null};serviceTouched=0;revalidated=[];otherWrites=0;}
const ok={programId:PROG,grantKind:'module',grantId:GRANT,mode:'months_from_paid',months:6};

test('set: admin override calls exactly the RPC with exact args and revalidates',async()=>{
 for(const [input,args] of [
  [ok,{p_program_id:PROG,p_grant_kind:'module',p_grant_id:GRANT,p_mode:'months_from_paid',p_months:6}],
  [{...ok,grantKind:'bundle',mode:'months_from_now',months:1},{p_program_id:PROG,p_grant_kind:'bundle',p_grant_id:GRANT,p_mode:'months_from_now',p_months:1}],
  [{...ok,mode:'forever',months:null},{p_program_id:PROG,p_grant_kind:'module',p_grant_id:GRANT,p_mode:'forever',p_months:null}],
  [{...ok,months:120},{p_program_id:PROG,p_grant_kind:'module',p_grant_id:GRANT,p_mode:'months_from_paid',p_months:120}]]){
  reset();rpcResult={data:{expires_at:'2027-01-01T00:00:00Z'},error:null};
  const r=await actions.setBuyerVideoAccess(input);
  assert.deepEqual(r,{success:true,expiresAt:'2027-01-01T00:00:00Z'});assert.deepEqual(rpcs,[{name:'admin_set_video_access_expiry_v1',args}]);
  assert.ok(revalidated.includes('/admin/marketing/programs'));assert.equal(serviceTouched,0);assert.equal(otherWrites,0);}
});
test('set: forever with null expiry returned',async()=>{reset();rpcResult={data:{expires_at:null},error:null};assert.deepEqual(await actions.setBuyerVideoAccess({...ok,mode:'forever',months:null}),{success:true,expiresAt:null});});
test('everyone but a verified admin is refused before any RPC (set and list)',async()=>{
 for(const state of [{session:null},{role:null},{role:'mentor'},{role:'siswa'},{role:undefined},{roleError:{message:'x'}}]){
  reset();if('session' in state)session=state.session;if('role' in state)role=state.role;if('roleError' in state)roleError=state.roleError;
  const w=await actions.setBuyerVideoAccess(ok);assert.equal(w.success,false,JSON.stringify(state));
  const g=await actions.getVideoAccessBuyers(PROG);assert.equal(g.success,false);assert.deepEqual(rpcs,[]);assert.deepEqual(revalidated,[]);}
});
test('set: invalid input rejected for an admin, no RPC',async()=>{
 for(const bad of [{...ok,programId:'nope'},{...ok,grantId:'nope'},{...ok,grantId:undefined},{...ok,grantKind:'video_access'},{...ok,grantKind:undefined},{...ok,mode:'yearly'},{...ok,mode:undefined},
  {...ok,months:0},{...ok,months:121},{...ok,months:1.5},{...ok,months:'6'},{...ok,months:-1},{...ok,months:NaN},{...ok,months:null},{...ok,months:undefined},{...ok,mode:'months_from_now',months:null},
  {...ok,mode:'forever',months:6},{...ok,mode:'forever',months:0},null,undefined,'x']){
  reset();const r=await actions.setBuyerVideoAccess(bad);assert.equal(r.success,false,JSON.stringify(bad));assert.deepEqual(rpcs,[]);}
});
test('set: database refusal is reported in Indonesian without leaking database text; nothing revalidated',async()=>{
 for(const error of [{code:'42501',message:'Admin only'},{code:'P0002',message:'Grant not found for this program'},{code:'22023',message:'Months must be 1-120'},{code:'XX',message:'relation video_access_grant_expiry row-level security policy'}]){
  reset();rpcResult={data:null,error};const r=await actions.setBuyerVideoAccess(ok);assert.equal(r.success,false);assert.match(r.error,/[A-Za-z]/);assert.doesNotMatch(r.error,/row-level|policy|relation|Admin only|Months must/);assert.deepEqual(revalidated,[]);}
 reset();rpcResult={data:null,error:{code:'P0002',message:'x'}};assert.match((await actions.setBuyerVideoAccess(ok)).error,/tidak ditemukan/i);
});
test('set: RPC throwing is contained',async()=>{reset();rpcResult=()=>{throw Error('boom');};const r=await actions.setBuyerVideoAccess(ok);assert.equal(r.success,false);});

const row=(o={})=>({grant_kind:'module',grant_id:GRANT,user_id:'u1',full_name:'Budi',email:'budi@x.test',package:'module',module_title:'Modul Satu',paid_at:'2026-01-10T03:00:00Z',duration_months:3,expires_at:'2026-04-10T03:00:00Z',has_expiry_row:true,...o});
test('list: admin only, calls the read RPC with the program, maps rows',async()=>{
 reset();rpcResult={data:[row()],error:null};const r=await actions.getVideoAccessBuyers(PROG);
 assert.equal(r.success,true);assert.deepEqual(rpcs,[{name:'admin_list_video_access_buyers_v1',args:{p_program_id:PROG}}]);assert.equal(r.buyers.length,1);assert.equal(serviceTouched,0);
 reset();assert.equal((await actions.getVideoAccessBuyers('x')).success,false);assert.deepEqual(rpcs,[]);
 reset();rpcResult={data:null,error:{message:'down'}};const f=await actions.getVideoAccessBuyers(PROG);assert.equal(f.success,false);assert.doesNotMatch(f.error,/down/);
 reset();rpcResult={data:{not:'array'},error:null};assert.equal((await actions.getVideoAccessBuyers(PROG)).success,false);
});

const NOW=new Date('2026-06-01T00:00:00Z');
test('mapping: package labels, forever, status, ordering of fields',()=>{
 const [a,b,c,d,e]=lib.mapBuyerRows([
  row(),
  row({grant_kind:'bundle',grant_id:'g2',package:'expert',module_title:null,duration_months:12,expires_at:'2027-01-10T03:00:00Z'}),
  row({grant_kind:'bundle',grant_id:'g3',package:'complete',module_title:null,duration_months:null,expires_at:null}),
  row({grant_kind:'module',grant_id:'g4',has_expiry_row:false,duration_months:null,expires_at:null,module_title:null}),
  row({grant_kind:'bundle',grant_id:'g5',package:'bootcamp',module_title:null,expires_at:'2026-06-01T00:00:00Z'})],NOW);
 assert.deepEqual(a,{grantKind:'module',grantId:GRANT,userId:'u1',name:'Budi',email:'budi@x.test',packageKey:'module',packageLabel:'Paket 1',moduleTitle:'Modul Satu',paidAt:'2026-01-10T03:00:00Z',durationMonths:3,expiresAt:'2026-04-10T03:00:00Z',status:'Berakhir'});
 assert.equal(b.packageLabel,'Paket 2');assert.equal(b.status,'Aktif');assert.equal(b.moduleTitle,null);
 assert.equal(c.packageLabel,'Paket 3');assert.equal(c.expiresAt,null);assert.equal(c.status,'Aktif');
 assert.equal(d.expiresAt,null);assert.equal(d.status,'Aktif');assert.equal(d.moduleTitle,null);
 assert.equal(e.packageLabel,'Paket lain');assert.equal(e.status,'Berakhir','expiry exactly now counts as ended');
});
test('mapping: malformed rows are dropped, unparsable expiry fails closed as Berakhir, no extra fields leak',()=>{
 const out=lib.mapBuyerRows([null,{},row({grant_kind:'weird'}),row({grant_id:undefined}),row({expires_at:'garbage'}),row({secret:'x',payment_ref:'y'})],NOW);
 assert.equal(out.length,2);assert.equal(out[0].status,'Berakhir');
 for(const o of out)assert.deepEqual(Object.keys(o).sort(),['durationMonths','email','expiresAt','grantId','grantKind','moduleTitle','name','packageKey','packageLabel','paidAt','status','userId']);
});
test('validate: shared validator',()=>{
 assert.equal(lib.validateOverrideInput(ok).ok,true);assert.equal(lib.validateOverrideInput({...ok,mode:'forever',months:null}).ok,true);
 assert.equal(lib.validateOverrideInput({...ok,months:0}).ok,false);assert.equal(lib.validateOverrideInput({...ok,mode:'forever',months:3}).ok,false);
});
test('preview: months from paid / now (UTC, end-of-month clamp like PostgreSQL) and forever',()=>{
 assert.equal(lib.previewExpiry('months_from_paid',3,'2026-01-10T03:00:00Z',NOW),'2026-04-10T03:00:00.000Z');
 assert.equal(lib.previewExpiry('months_from_paid',1,'2026-01-31T05:00:00Z',NOW),'2026-02-28T05:00:00.000Z');
 assert.equal(lib.previewExpiry('months_from_paid',1,'2024-01-31T05:00:00Z',NOW),'2024-02-29T05:00:00.000Z');
 assert.equal(lib.previewExpiry('months_from_now',12,'2026-01-10T03:00:00Z',NOW),'2027-06-01T00:00:00.000Z');
 assert.equal(lib.previewExpiry('forever',null,'2026-01-10T03:00:00Z',NOW),null);
 assert.equal(lib.previewExpiry('months_from_paid',3,'garbage',NOW),undefined);
});

// ---- overrides take effect in the real readers on the next read (readers read video_access_grant_expiry)
test('readers: expired -> override months_from_now/forever -> owned again; forever -> limited -> expired (real loadGrantExpiries + isExpired)',async()=>{
 const el=require('../src/lib/video-access-expiry.ts');
 const USER='d0000000-0000-4000-8000-000000000001';let table=[{grant_kind:'module',grant_id:GRANT,order_id:'o',user_id:USER,program_id:PROG,module_id:null,expires_at:'2026-05-01T00:00:00Z'}];
 const client={from:t=>{assert.equal(t,'video_access_grant_expiry');const f=[];const q={select:()=>q,eq:(k,v)=>{f.push(r=>r[k]===v);return q;},then:(a,b)=>Promise.resolve({data:table.filter(r=>f.every(x=>x(r))),error:null}).then(a,b)};return q;}};
 const state=async()=>{const r=await el.loadGrantExpiries(client,USER,PROG);assert.equal(r.ok,true);return el.isExpired(r.rows[0].expires_at,NOW);};
 assert.equal(await state(),true);
 table=[{...table[0],expires_at:'2026-07-01T00:00:00Z'}];assert.equal(await state(),false);
 table=[{...table[0],expires_at:null}];assert.equal(await state(),false);
 table=[{...table[0],expires_at:'2026-05-31T23:59:59Z'}];assert.equal(await state(),true);
});
test('source: server-actions module, session client only, no direct table writes, no payment tables',()=>{
 const src=fs.readFileSync('src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts','utf8');
 const seg=src.slice(src.indexOf('PER-BUYER VIDEO ACCESS'));assert.ok(src.includes('PER-BUYER VIDEO ACCESS'));
 assert.match(seg,/verifyMarketingAdmin\(supabase\)/);assert.doesNotMatch(seg,/createAdminClient|\.from\(|payment_invoices|checkout_|module_access_grants|checkout_bundle_grants/);assert.match(src,/^'use server'/);
 assert.equal(/\r\n/.test(src),true,'CRLF preserved');assert.equal(/(?<!\r)\n/.test(src),false,'no bare LF in a CRLF file');
});
test('source: admin page keeps CRLF and wires the Akses Pembeli tab',()=>{
 const src=fs.readFileSync('src/app/(lms)/(dashboard)/admin/marketing/programs/page.tsx','utf8');
 assert.match(src,/Akses Pembeli/);assert.match(src,/VideoAccessBuyersPanel/);assert.equal(/(?<!\r)\n/.test(src),false,'no bare LF in a CRLF file');
});
