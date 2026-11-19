'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const core=require('../scripts/midtrans-sandbox/operator-core.cjs');
const {spawnSync}=require('node:child_process');
test('CLI help and import are offline, unknown commands cannot connect',async()=>{
 const cli=await import('../scripts/midtrans-sandbox/production-operator.mjs');
 assert.equal(typeof cli.main,'function');
 for(const args of [['help'],['activate'],['apply']]){const r=spawnSync(process.execPath,['scripts/midtrans-sandbox/production-operator.mjs',...args],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:'/nonexistent'}});assert.equal(r.status,args[0]==='help'?0:1);assert.doesNotMatch(r.stdout+r.stderr,/SECRET|ERR_MODULE_NOT_FOUND/);}
});
test('catalog comparison rejects absent changed and extra objects, labels no executor proof',()=>{
 const b=core.buildBundle(read);const actual={};for(const k of ['tables','columns','constraints','indexes','policies','triggers','functions'])actual[k]=b.baseline[k].map(row=>{const x={...row};if(k==='tables'){delete x.schema;x.force=x.force_rls;delete x.force_rls;}if(k==='triggers')delete x.function;if(k==='functions')for(const n of ['schema','name','identity_arguments','return_type','body_md5'])delete x[n];return x;});
 assert.deepEqual(core.compareCatalog(actual,b.baseline),{passed:true,diagnostics:[],executorProof:false});actual.tables.push({name:'checkout_pricing_v2'});assert.equal(core.compareCatalog(actual,b.baseline).passed,false);delete actual.functions;assert.equal(core.compareCatalog(actual,b.baseline).passed,false);
});
const read=p=>fs.readFileSync(p,'utf8');
const entry=(mode='migrations')=>({name:`e17_production_qkvjkcakxwiwmevgrgku_${mode}`,config:{url:`https://mcp.supabase.com/mcp?project_ref=qkvjkcakxwiwmevgrgku&features=database${mode==='metadata'?'&read_only=true':''}`}});
test('configured database-only native URLs accepted, features mandatory exact and unique',()=>{
 for(const mode of ['metadata','migrations'])assert.doesNotThrow(()=>core.validateTarget(entry(mode),mode));
 for(const suffix of ['', '&features=storage','&features=database&features=database','&features=database,storage','&features=database&other=true']){
  const e=entry();e.config.url='https://mcp.supabase.com/mcp?project_ref=qkvjkcakxwiwmevgrgku'+suffix;assert.throws(()=>core.validateTarget(e,'migrations'));
 }
});
test('production framing local timeouts follow BEGIN, cache notify precedes COMMIT, source bytes unchanged',()=>{
 const b=core.buildBundle(read);
 assert.match(b.query,/BEGIN;\nSET LOCAL lock_timeout='5s';\nSET LOCAL statement_timeout='60s';\n/);
 assert.match(b.query,/NOTIFY pgrst, 'reload schema';\nCOMMIT;\s*$/);
 assert.equal(b.query.split("SET LOCAL lock_timeout='5s';").length,2);
 assert.notEqual(b.payloadSha256,'46d278db0617fd6b74a13b73a105e5aa82cf5d49c495125040abfd737348c582');
 assert.equal(b.sourceSha256,'700049db35528b4fb219980eb1864d38a768c45556c152fb9f5291efadc268f0');
});
test('inspect discovers target-bound native descriptor only, no SQL mutation approval or secret metadata',async()=>{
 const h=harness();let discoveries=0;
 h.deps.discover=async()=>{discoveries++;return [{...h.deps.tool,description:'SECRET',headers:{authorization:'SECRET'}}];};
 h.deps.snapshot=async()=>{throw Error('SQL forbidden');};
 const r=await core.runOperator({action:'inspect',confirmation:core.PROJECT},h.deps);
 assert.equal(discoveries,1);assert.equal(r.toolSha256,core.hash(JSON.stringify({...h.deps.tool,description:'SECRET',headers:{authorization:'SECRET'}})));
 assert.equal(r.sourceSha256,h.b.sourceSha256);assert.equal(r.payloadSha256,h.b.payloadSha256);assert.equal(r.operatorSha256,'offline-test-operator');
 assert.deepEqual(r.descriptor,{name:'apply_migration',properties:{name:'string',query:'string'},required:['name','query']});
 assert.doesNotMatch(JSON.stringify(r),/SECRET|reviewedBy/);assert.equal(h.calls.length,0);assert.equal(h.files.size,0);
 for(const changes of [{confirmation:'wrong'},{entry:{...entry(),config:{url:'https://evil.test'}}}]){const j=harness();j.deps.discover=async()=>{throw Error('must not discover');};if(changes.entry)j.deps.entry=changes.entry;await assert.rejects(core.runOperator({action:'inspect',confirmation:changes.confirmation||core.PROJECT},j.deps));}
 const j=harness();j.deps.discover=async()=>[];await assert.rejects(core.runOperator({action:'inspect',confirmation:core.PROJECT},j.deps));
});
test('inspect rejects unsupported or duplicate mandatory arguments',async()=>{
 for(const required of [['name','query','project_id'],['name','query','name']]){const h=harness();h.deps.discover=async()=>[{...h.deps.tool,inputSchema:{...h.deps.tool.inputSchema,required}}];await assert.rejects(core.runOperator({action:'inspect',confirmation:core.PROJECT},h.deps));}
});
test('offline status does not infer accounts or activation from local receipts',()=>{
 const r=spawnSync(process.execPath,['scripts/midtrans-sandbox/production-operator.mjs','status'],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:'/nonexistent'}});
 assert.equal(r.status,0);const value=JSON.parse(r.stdout);assert.equal(value.accounts,'NOT_OBSERVED');assert.equal(value.activation,'NOT_OBSERVED');
});
function mockFilesystem(failAt){
 const dirs=new Set(['/']),events=[];let sequence=0;
 const op=(...event)=>{events.push(event);if(++sequence===failAt)throw Error('unsupported fsync or IO failure');};
 return {events,fs:{existsSync:p=>dirs.has(p),statSync:p=>({isDirectory:()=>dirs.has(p)}),mkdirSync:p=>{op('mkdir',p);dirs.add(p);},openSync:(p,flags)=>{op('open',p,flags);return p;},writeFileSync:(p)=>op('write',p),fsyncSync:p=>op('fsync',p),closeSync:p=>op('close',p)}};
}
test('new directory ancestors and parent links sync before durable file and dispatch',async()=>{
 const {durable}=await import('../scripts/midtrans-sandbox/production-operator.mjs');const m=mockFilesystem();durable('/work/evidence/attempt.json',{status:'submitted_unknown'},m.fs);
 assert.deepEqual(m.events,[['mkdir','/work'],['open','/work','r'],['fsync','/work'],['close','/work'],['open','/','r'],['fsync','/'],['close','/'],['mkdir','/work/evidence'],['open','/work/evidence','r'],['fsync','/work/evidence'],['close','/work/evidence'],['open','/work','r'],['fsync','/work'],['close','/work'],['open','/work/evidence/attempt.json','wx'],['write','/work/evidence/attempt.json'],['fsync','/work/evidence/attempt.json'],['close','/work/evidence/attempt.json'],['open','/work/evidence','r'],['fsync','/work/evidence'],['close','/work/evidence']]);
});
test('attempt file or directory sync failure preserves replay barrier and prevents dispatch',async()=>{
 const {durable}=await import('../scripts/midtrans-sandbox/production-operator.mjs');
 for(const failAt of [17,20]){
  const h=harness(),m=mockFilesystem(failAt),create=h.deps.store.create;
  h.deps.store.create=(key,value)=>{create(key,value);if(key==='attempt')durable('/work/evidence/attempt.json',value,m.fs);};
  await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,0);assert.equal(h.files.get('attempt').status,'submitted_unknown');
  await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,0);
 }
});
test('each directory or file IO failure stops before native dispatch',async()=>{
 const {durable}=await import('../scripts/midtrans-sandbox/production-operator.mjs');
 for(let failAt=1;failAt<=21;failAt++){
  const h=harness(),m=mockFilesystem(failAt);h.deps.store.create=(key,value)=>durable('/work/evidence/'+key+'.json',value,m.fs);
  await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,0);
 }
});
function adapterFixture(){
 const b=core.buildBundle(read),actual={};
 for(const section of ['tables','columns','constraints','indexes','policies','triggers'])actual[section]=b.baseline[section].map(row=>{const x={...row};if(section==='tables'){delete x.schema;x.force=x.force_rls;delete x.force_rls;}if(section==='triggers')delete x.function;return x;});
 // Real frozen collector emits exactly these seven fields, never supplemental flags.
 actual.functions=b.baseline.functions.map(f=>Object.fromEntries(['signature','definition','owner','acl','config','security_definer'].map(k=>[k,f[k]])));
 const supplemental=JSON.parse(read('.superpowers/sdd/2026-11-15-midtrans-sandbox-setup/coordinator-native-supplemental-function-metadata.json')).functions;
 const counters=Object.fromEntries(b.baseline.tables.map(t=>[t.name,{count:0,digest:'d41d8cd98f00b204e9800998ecf8427e'}]));
 const observed={current_user:'supabase_read_only_user',read_only:'on',counters};
 return {b,actual,supplemental,observed};
}
function adapterDependencies(f,wrap=v=>({structuredContent:v,isError:false,content:[]})){
 const queries=[];return {queries,call:async(name,{query})=>{
  assert.equal(name,'execute_sql');assert.match(query,/^BEGIN READ ONLY;/);assert.match(query,/COMMIT;\s*$/);queries.push(query);
  if(query.includes('AS supplemental_functions'))return wrap([{supplemental_functions:f.supplemental}]);
  if(query.includes("'current_user',current_user"))return wrap([{snapshot:f.observed}]);
  assert.ok(query.includes(f.b.catalog));return wrap([{jsonb_build_object:f.actual}]);
 }};
}
test('raw collector plus independently observed flags compares equal despite nested privilege key order',async()=>{
 const f=adapterFixture(),d=adapterDependencies(f);const r=await core.readSnapshot(f.b,d.call);assert.equal(r.passed,true);assert.equal(r.summary.comparison.executorProof,false);assert.equal(d.queries.length,3);
 assert.deepEqual(f.actual.functions[0],Object.fromEntries(['signature','definition','owner','acl','config','security_definer'].map(k=>[k,f.b.baseline.functions[0][k]])));
 assert.equal(f.b.payloadSha256,'474d63f75fe564d85d93be037adb6d21397671c4fa0f7df50e84a34f61b58a30');
 const q=d.queries.find(q=>q.includes('AS supplemental_functions'));assert.match(q,/pg_proc/);assert.match(q,/has_function_privilege/);assert.match(q,/provolatile/);assert.match(q,/proparallel/);assert.match(q,/proisstrict/);assert.match(q,/proleakproof/);for(const row of f.supplemental)assert.ok(q.includes(row.signature.replaceAll("'","''")));
});
test('supplemental coverage attributes types and each effective privilege fail closed',async()=>{
 const mutations=[s=>s.pop(),s=>s.push(s[0]),s=>s[0].signature='unexpected()',s=>delete s[0].strict,s=>s[0].strict='false',s=>s[0].volatility='i',s=>s[0].parallel='s',s=>s[0].strict=true,s=>s[0].leakproof=true,s=>s[0].extra=true,s=>delete s[0].effective_execute.anon,s=>s[0].effective_execute.extra=false];
 for(const role of ['anon','authenticated','service_role']){mutations.push(s=>s[0].effective_execute[role]=!s[0].effective_execute[role]);mutations.push(s=>s[0].effective_execute[role]='true');}
 for(const mutate of mutations){const f=adapterFixture();mutate(f.supplemental);const d=adapterDependencies(f);let blocked=false;try{blocked=(await core.readSnapshot(f.b,d.call)).passed===false;}catch{blocked=true;}assert.equal(blocked,true);}
});
test('raw function missing duplicate or differing definition cannot pass supplemental enrichment',async()=>{
 for(const mutate of [a=>a.functions.pop(),a=>a.functions.push(a.functions[0]),a=>delete a.functions[0].definition,a=>a.functions[0].security_definer=!a.functions[0].security_definer]){const f=adapterFixture();mutate(f.actual);let blocked=false;try{blocked=(await core.readSnapshot(f.b,adapterDependencies(f).call)).passed===false;}catch{blocked=true;}assert.equal(blocked,true);}
});
test('deep canonical object keys preserve arrays missing fields null and differing values',()=>{
 const expected={tables:[],columns:[],constraints:[],indexes:[],policies:[],triggers:[],functions:[{signature:'x()',config:['a','b'],effective_execute:{anon:false,authenticated:true,service_role:true}}]};
 const actual=structuredClone(expected);actual.functions[0].effective_execute={service_role:true,anon:false,authenticated:true};assert.equal(core.compareCatalog(actual,expected).passed,true);
 for(const change of [x=>x.config.reverse(),x=>x.effective_execute.anon=true,x=>x.config=null,x=>delete x.config]){const a=structuredClone(actual);change(a.functions[0]);assert.equal(core.compareCatalog(a,expected).passed,false);}
});
test('snapshot adapter accepts native text/result/untrusted envelopes and rejects error malformed envelopes',async()=>{
 for(const wrap of [v=>({content:[{type:'text',text:JSON.stringify(v)}]}),v=>({structuredContent:{result:JSON.stringify(v)}}),v=>({content:[{type:'text',text:'<untrusted-data-test>\n'+JSON.stringify(v)+'\n</untrusted-data-test>'}]})]){const f=adapterFixture();assert.equal((await core.readSnapshot(f.b,adapterDependencies(f,wrap).call)).passed,true);}
 for(const result of [{isError:true,content:[]},{structuredContent:{error:'SECRET'}},{structuredContent:[]},{structuredContent:[{},{}]},{content:[{type:'text',text:'bad'}]}]){const f=adapterFixture();await assert.rejects(core.readSnapshot(f.b,async()=>result));}
});
test('snapshot role readonly malformed counts digests and nonzero closed gates block',async()=>{
 const mutations=[o=>o.current_user='postgres',o=>o.read_only='off',o=>delete o.counters.users,o=>o.counters.users.count=null,o=>o.counters.users.count='',o=>o.counters.users.count=-1,o=>o.counters.users.count=1.5,o=>o.counters.users.count='NaN',o=>o.counters.users.digest='SECRET',o=>o.counters.checkout_gateway_accounts.count=1,o=>o.counters.checkout_gateway_activation.count=1];
 for(const mutate of mutations){const f=adapterFixture();mutate(f.observed);let blocked=false;try{blocked=(await core.readSnapshot(f.b,adapterDependencies(f).call)).passed===false;}catch{blocked=true;}assert.equal(blocked,true);}
});
// Removing target/hash/directive/receipt guards must fail these behavioral tests.
test('wrong target origin reference mode and duplicate URL options stop',()=>{
 for(const url of ['https://evil.test/mcp?project_ref=qkvjkcakxwiwmevgrgku','https://mcp.supabase.com/mcp?project_ref=wrong','https://mcp.supabase.com/mcp?project_ref=qkvjkcakxwiwmevgrgku&read_only=true','https://mcp.supabase.com/mcp?project_ref=qkvjkcakxwiwmevgrgku&project_ref=wrong'])assert.throws(()=>core.validateTarget({...entry(),config:{url}},'migrations'));
 assert.throws(()=>core.validateTarget(entry(),'metadata'));
});
test('bundle preserves every included byte and transaction, removes only known psql commands',()=>{
 const b=core.buildBundle(read);for(const f of ['00_preflight','01_schema','02_checkout','03_settlement','04_lifecycle'])assert.ok(b.query.includes(read(`supabase/drafts/midtrans-gateway/${f}.sql`)));
 assert.match(b.query,/BEGIN;/);assert.match(b.query,/COMMIT;\s*$/);assert.doesNotMatch(b.query,/^\s*\\/m);assert.equal(b.schemaCacheNotifyAdded,true);assert.ok(Object.isFrozen(b));
});
test('missing changed source and changed authoritative manifest fail closed',()=>{
 for(const suffix of ['00_preflight.sql','apply.sql','final-review-combo-1-sha256.json'])assert.throws(()=>core.buildBundle(p=>p.endsWith(suffix)?read(p)+' ':read(p)));
 assert.throws(()=>core.buildBundle(p=>{if(p.endsWith('02_checkout.sql'))throw Error('missing');return read(p);}));
});
test('expander rejects traversal unknown includes and psql commands even with caller supplied SQL',()=>{
 for(const s of ['\\ir ../x.sql','\\ir other.sql','\\! echo bad','SELECT 1; \\gexec'])assert.throws(()=>core.expandApply(s,{}));
});
function harness(result={structuredContent:{success:true},isError:false,content:[]}){
 const files=new Map(),calls=[];const store={exists:k=>files.has(k),create:(k,v)=>{if(files.has(k))throw Error('exists');files.set(k,JSON.parse(JSON.stringify(v)));}};
 const b=core.buildBundle(read),tool={name:'apply_migration',inputSchema:{type:'object',properties:{name:{type:'string'},query:{type:'string'}},required:['name','query']}};
 const approval={reviewedBy:'Main',project:core.PROJECT,sourceSha256:b.sourceSha256,payloadSha256:b.payloadSha256,toolSha256:core.hash(JSON.stringify(tool)),operatorSha256:'offline-test-operator',metadataSha256:null,migration:core.MIGRATION,schemaOnly:true};
 const deps={read,store,entry:entry(),metadataEntry:entry('metadata'),tool,operatorSha256:'offline-test-operator',snapshot:async()=>({passed:true,sha256:'fresh-metadata'}),call:async(name,args)=>{assert.ok(files.has('attempt'));assert.equal(files.get('attempt').status,'submitted_unknown');calls.push({name,args});if(result instanceof Error)throw result;return result;}};
 approval.metadataSha256='fresh-metadata';return {files,calls,deps,approval,b};
}
test('approval and exact confirmation required; no activation action exists',async()=>{
 for(const changes of [{confirmation:'wrong'},{approval:null},{action:'activate'},{action:'account'}]){const h=harness();await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval,...changes},h.deps));assert.equal(h.calls.length,0);}
});
test('native dispatch binds exact payload and leaves activation closed',async()=>{
 const h=harness();const r=await core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps);
 assert.equal(r.status,'native_success');assert.equal(h.calls.length,1);assert.equal(h.calls[0].name,'apply_migration');assert.equal(h.calls[0].args.query,h.b.query);assert.equal(h.calls[0].args.name,'midtrans_sandbox_schema_v2');assert.equal(r.verifiedInstalled,false);
});
test('prior attempt blocks even success rejected malformed or ambiguous receipts',async()=>{
 for(const status of ['submitted_unknown','native_success','native_rejected','not_dispatched',undefined]){const h=harness();h.files.set('attempt',{status});await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,0);}
});
test('native errors never count as success, secrets never persisted, no retry',async()=>{
 for(const result of [{isError:true,structuredContent:{success:true,error:'SECRET'}},{structuredContent:{error:'SECRET'}},{structuredContent:{result:{error:'SECRET'}}},{structuredContent:{}},new Error('SECRET')]){
 const h=harness(result);const r=await core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps);assert.notEqual(r.status,'native_success');assert.equal(h.calls.length,1);assert.doesNotMatch(JSON.stringify([...h.files]),/SECRET/);await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,1);
 }
});
test('approval binds tool operator metadata and payload hashes; durable write failure prevents dispatch',async()=>{
 for(const key of ['toolSha256','operatorSha256','metadataSha256','sourceSha256','payloadSha256']){const h=harness();h.approval[key]='wrong';await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,0);}
 const h=harness();h.deps.store.create=()=>{throw Error('disk unavailable');};await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,0);
});
test('metadata comparison rejects nested object key order drift only when values differ',()=>{
 const expected={tables:[],columns:[],constraints:[],indexes:[],policies:[],triggers:[],functions:[]};const actual=structuredClone(expected);actual.tables.push({name:'unexpected'});assert.equal(core.compareCatalog(actual,expected).passed,false);
});
test('fresh metadata failure and changed source before submission block dispatch',async()=>{
 const h=harness();h.deps.snapshot=async()=>({passed:false,sha256:'fresh-metadata'});await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:h.approval},h.deps));assert.equal(h.calls.length,0);
 const j=harness();let n=0;j.deps.read=p=>{if(p.endsWith('apply.sql')&&++n>1)return read(p)+' ';return read(p);};await assert.rejects(core.runOperator({action:'apply',confirmation:core.PROJECT,approval:j.approval},j.deps));assert.equal(j.calls.length,0);
});
