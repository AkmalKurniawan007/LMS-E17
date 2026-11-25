'use strict';
// Explicit local-only engine harness. Never reads connection URLs or credentials.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const ID='bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab';
const IMAGE='140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4';
const requestedStage=process.argv.slice(2).join(' ');
if(!['--local-dummy-only --stage checkout','--local-dummy-only --stage settlement'].includes(requestedStage))throw Error('explicit --local-dummy-only --stage checkout or --local-dummy-only --stage settlement required');
const settlementStage=requestedStage.endsWith('stage settlement');
const env={PATH:process.env.PATH,HOME:process.env.HOME,XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR};
function run(args,input){const r=spawnSync('podman',args,{encoding:'utf8',input,env,maxBuffer:16*1024*1024});if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||r.stdout);return r.stdout;}
function inspect(field){return JSON.parse(run(['container','inspect',ID,'--format',`{{json .${field}}}`]));}
if(inspect('ID')!==ID||inspect('Image')!==IMAGE||inspect('HostConfig.NetworkMode')!=='none'||Object.keys(inspect('HostConfig.PortBindings')||{}).length)throw Error('container identity/isolation mismatch');
const mounts=inspect('Mounts');if(mounts.length!==1||mounts[0].Type!=='volume'||mounts[0].Destination!=='/var/lib/postgresql/data'||mounts[0].Name!=='8a872b47f5c1be1185ea0ac9cb01f9ca52a6db94919112967fd8b8a14bbe2ea4')throw Error('unexpected mount shape');
function sql(db,input){if(db!=='postgres'&&!/^e17_midtrans_checkout_[a-z0-9_]+$/.test(db))throw Error('invalid DB');return run(['exec','-i',ID,'psql','-X','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-At'],input);}
const version=sql('postgres',"select current_setting('server_version');").trim();if(!/^17\.12(?: |$)/.test(version))throw Error('PG17.12 required');
const roles=JSON.parse(sql('postgres',`select json_agg(row_to_json(x) order by rolname) from (select rolname,rolsuper,rolcanlogin,rolinherit,rolbypassrls from pg_roles where rolname in ('anon','authenticated','service_role')) x;`));
if(roles.length!==3||roles.some(r=>r.rolsuper||r.rolcanlogin||!r.rolinherit||r.rolbypassrls!==(r.rolname==='service_role'))||sql('postgres',"select count(*) from pg_auth_members m join pg_roles r on r.oid=m.member where r.rolname in ('anon','authenticated','service_role');").trim()!=='0')throw Error('role context mismatch; no shared role repair authorized');
const db='e17_midtrans_checkout_'+Date.now().toString(36)+'_'+crypto.randomBytes(4).toString('hex');
const evidence=path.resolve(__dirname,'../../../.superpowers/sdd/2026-11-13-midtrans-gateway/',(settlementStage?'task-2-engine-':'task-1-engine-')+db+'.txt');
let log=`LOCAL DUMMY ONLY\ncontainer=${ID}\nimage=${IMAGE}\nPG=${version}\ndatabase=${db}\nroles=${JSON.stringify(roles)}\nLocal postgres superuser differs from production NOSUPERUSER BYPASSRLS. Ordinary-role tests must SET ROLE.\n`;
fs.writeFileSync(evidence,log); // Pin target before CREATE; no reuse/reset/drop.
function stage(label,input){log+=`\n${label}\n`;try{const r=spawnSync('podman',['exec','-i',ID,'psql','-X','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-At'],{encoding:'utf8',input,env,maxBuffer:16*1024*1024});const out=r.stdout||'';log+=r.stderr||'';if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||out);log+=out;fs.writeFileSync(evidence,log);return out;}catch(e){log+=e.message+'\n';fs.writeFileSync(evidence,log);throw e;}}
console.log(`Fresh target ${db}; evidence ${evidence}`);
sql('postgres',`CREATE DATABASE ${db} TEMPLATE template0; COMMENT ON DATABASE ${db} IS 'midtrans-task1-local-dummy';`);
stage('fixture',fs.readFileSync(path.join(__dirname,'local-fixture.sql'),'utf8'));
const preflight=fs.readFileSync(path.join(__dirname,'00_preflight.sql'),'utf8');
stage('preflight','BEGIN;\n'+preflight+'\nROLLBACK;');
for(const [label,mutation] of [
 ['private column grant', 'GRANT SELECT(video_url) ON public.course_module_lessons TO anon;'],
 ['routine volatility','ALTER FUNCTION public.app_is_lms_member() VOLATILE;'],
 ['routine parallel','ALTER FUNCTION public.app_is_lms_member() PARALLEL SAFE;'],
 ['routine strict','ALTER FUNCTION public.app_is_lms_member() STRICT;'],
 ['routine leakproof','ALTER FUNCTION public.app_is_lms_member() LEAKPROOF;'],
 ['routine cost','ALTER FUNCTION public.app_is_lms_member() COST 101;'],
 ['column default','ALTER TABLE public.checkout_intents ALTER COLUMN status SET DEFAULT \'cancelled\';']
]) {try {stage('drift regression '+label,'BEGIN;\n'+mutation+'\n'+preflight+'\nROLLBACK;');throw Error('drift unexpectedly accepted '+label);}catch(e){if(!/drift/.test(e.message)||e.message.includes('unexpectedly accepted'))throw e;}}
for(const f of ['01_schema.sql','02_checkout.sql'])if(!fs.existsSync(path.join(__dirname,f))) {
 stage('RED missing approved SQL boundary',`SELECT public.quote_midtrans_checkout_v2(NULL::uuid,'bundle','expert',NULL::uuid[]);`);
 throw Error('implementation absent');
}
try { stage('behavioral RED: authenticated denied-write/no-write and missing canonical quote before v2 SQL','BEGIN;\n'+fs.readFileSync(path.join(__dirname,'local-baseline-red.sql'),'utf8')+'\nROLLBACK;'); throw Error('unexpected baseline GREEN'); } catch(e) { if(!e.message.includes('checkout_pricing_v2')&&!e.message.includes('quote_midtrans_checkout_v2')&&!e.message.includes('checkout_gateway_accounts_provider_check'))throw e; }
for(const [label,mutation] of [['default execute','ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO pg_read_all_data;'],['default truncate','ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT TRUNCATE ON TABLES TO pg_read_all_data;'],['schema create','GRANT CREATE ON SCHEMA public TO anon;']]) {
 let rejected=false;try {stage('I3 expected preflight denial '+label,'BEGIN;'+mutation+'\n'+preflight+'\nROLLBACK;');}catch(e){if(!e.message.includes('schema/default privilege drift'))throw e;rejected=true;}
 if(!rejected) throw Error('unsafe '+label+' accepted by preflight');
}
require('./local-round2.cjs')({stage});
stage('incremental apply under captured ordinary-role defaults','BEGIN;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon,authenticated,service_role;\n'+['00_preflight.sql','01_schema.sql','02_checkout.sql'].map(f=>fs.readFileSync(path.join(__dirname,f),'utf8')).join('\n')+'\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon,authenticated,service_role;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon,authenticated,service_role;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon,authenticated,service_role;\nCOMMIT;');
stage('round2 final precise new-object security',fs.readFileSync(path.join(__dirname,'local-round2-acl.sql'),'utf8'));
stage('checkout regressions',fs.readFileSync(path.join(__dirname,'local-checkout-tests.sql'),'utf8'));
if(settlementStage){
 try {stage('Task2 actual SQL RED missing settlement RPC',"SELECT public.settle_midtrans_invoice_v2(NULL::uuid,NULL::uuid);"); throw Error('unexpected baseline settlement exists');} catch(e) {if(!e.message.includes('function public.settle_midtrans_invoice_v2(uuid, uuid) does not exist'))throw e;}
 stage('Task2 partial settlement apply under ordinary defaults','BEGIN;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;\n'+['03_settlement.sql','04_lifecycle.sql'].map(f=>fs.readFileSync(path.join(__dirname,f),'utf8')).join('\n')+'\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon,authenticated,service_role;\nALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon,authenticated,service_role;\nCOMMIT;');
 stage('Task2 precise private ACL and FORCE invariants',`DO $$ DECLARE n text; r text; BEGIN
 FOREACH n IN ARRAY ARRAY['checkout_midtrans_activation_v2','checkout_package_evidence_v2','checkout_package_invalidations_v2','checkout_package_lifecycle_v2','checkout_pricing_v2','checkout_credit_reservations_v2','checkout_credit_release_v2','checkout_credit_consumption_v2','checkout_midtrans_results_v2','checkout_midtrans_observations_v2','checkout_bundle_materials_v2','checkout_late_payment_events_v2','checkout_bundle_placements_v2','checkout_midtrans_closures_v2'] LOOP
 PERFORM test.ok((SELECT relrowsecurity AND relforcerowsecurity AND relowner='postgres'::regrole FROM pg_class WHERE oid=('public.'||n)::regclass),'private FORCE/owner '||n);
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 PERFORM test.ok(NOT has_table_privilege(r,'public.'||n,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),'private exact ACL '||n||' '||r);
 END LOOP;
 END LOOP;
 END $$;`);
 stage('Task2 full function/effective direct-write matrix',fs.readFileSync(path.join(__dirname,'local-settlement-acl.sql'),'utf8'));
 stage('Task2 reusable local fixture helper',fs.readFileSync(path.join(__dirname,'local-settlement-tests.sql'),'utf8').split('-- Owner builds fixtures;')[0]);
 stage('Task2 settlement regressions (transaction-local fixtures and failpoint rollback)' ,'BEGIN;\n'+fs.readFileSync(path.join(__dirname,'local-settlement-tests.sql'),'utf8')+'\nROLLBACK;');
}
stage('dummy paid-chain regressions',fs.readFileSync(path.join(__dirname,'local-chain-tests.sql'),'utf8'));
stage('I3 invoker defense with accidental EXECUTE plus TRUNCATE denial',`BEGIN;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO pg_read_all_data;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT TRUNCATE ON TABLES TO pg_read_all_data;
DO $$ BEGIN EXECUTE replace(pg_get_functiondef('public.assert_midtrans_scope_v2(uuid)'::regprocedure),'assert_midtrans_scope_v2','round1_scope_probe'); END $$;
CREATE TABLE public.round1_private_probe(secret text); INSERT INTO public.round1_private_probe VALUES('DUMMY_PRIVATE');
SELECT id AS probe_order FROM public.checkout_orders WHERE user_id='10000000-0000-0000-0000-000000000001' LIMIT 1 \\gset
SET LOCAL ROLE pg_read_all_data;
SELECT test.denied(format('SELECT public.round1_scope_probe(%L::uuid)',:'probe_order'),'private helper no leak despite accidental EXECUTE');
RESET ROLE;
REVOKE TRUNCATE ON public.round1_private_probe FROM pg_read_all_data;
SET LOCAL ROLE pg_read_all_data;
SELECT test.denied('TRUNCATE public.round1_private_probe','private table TRUNCATE denied');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 FROM public.round1_private_probe),'denied TRUNCATE no write');
ROLLBACK;`);
stage('round1 regression setup',fs.readFileSync(path.join(__dirname,'local-round1-tests.sql'),'utf8'));
require('./local-round1.cjs')({stage,mode:'green'});
const pinned=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../../.superpowers/sdd/2026-11-13-midtrans-gateway/preflight/production-catalog.json'),'utf8'));
const v1=pinned.functions.filter(f=>f.schema==='public'&&f.name.endsWith('_v1'));
for(const f of v1){const escaped=f.signature.replaceAll("'","''");const actual=JSON.parse(sql(db,`SELECT json_build_object('definition',pg_get_functiondef(oid),'body_md5',md5(prosrc)) FROM pg_proc WHERE oid='public.${escaped}'::regprocedure;`));if(actual.definition!==f.definition||actual.body_md5!==f.body_md5)throw Error('v1 drift '+f.signature);}
for(const name of ['guard_users_role','guard_video_access_canonical_order','guard_module_access_grants_integrity']){const f=pinned.functions.find(f=>f.schema==='public'&&f.name===name);const actual=JSON.parse(sql(db,`SELECT json_build_object('definition',pg_get_functiondef(oid),'body_md5',md5(prosrc)) FROM pg_proc WHERE oid='public.${f.signature.replaceAll("'","''")}'::regprocedure;`));if(actual.definition!==f.definition||actual.body_md5!==f.body_md5)throw Error('protected guard drift '+name);}
log+='\nPASS byte-identical definitions/body MD5 for '+v1.length+' installed v1 routines and protected role/video/module guards\n';fs.writeFileSync(evidence,log);
stage('postcondition collector',fs.readFileSync(path.join(__dirname,'local-postconditions.sql'),'utf8'));
if(settlementStage){
 stage('Task2 read-only collector',fs.readFileSync(path.join(__dirname,'05_verify_read_only.sql'),'utf8'));
 // Real psql entrypoint, client-side copied files only; no SQL server file access.
 const applydb='e17_midtrans_checkout_'+Date.now().toString(36)+'_'+crypto.randomBytes(4).toString('hex');
 log+='\nNEW actual apply entrypoint target before CREATE '+applydb+'\n';fs.writeFileSync(evidence,log);
 sql('postgres',`CREATE DATABASE ${applydb} TEMPLATE template0; COMMENT ON DATABASE ${applydb} IS 'midtrans-task1-local-dummy';`);
 const dir='/tmp/'+applydb;run(['exec',ID,'mkdir','-m','700',dir]);
 for(const f of ['apply.sql','00_preflight.sql','01_schema.sql','02_checkout.sql','03_settlement.sql','04_lifecycle.sql'])run(['cp',path.join(__dirname,f),ID+':'+dir+'/'+f]);
 log+='\nNEW actual apply entrypoint target '+applydb+'\n';fs.writeFileSync(evidence,log);
 log+=sql(applydb,fs.readFileSync(path.join(__dirname,'local-fixture.sql'),'utf8'));
 log+=run(['exec','-i',ID,'psql','-X','-U','postgres','-d',applydb,'-v','ON_ERROR_STOP=1','-At','-f',dir+'/apply.sql']);
 log+=sql(applydb,fs.readFileSync(path.join(__dirname,'05_verify_read_only.sql'),'utf8'));
 for(const f of [...v1,...pinned.functions.filter(f=>f.schema==='public'&&['guard_users_role','guard_video_access_canonical_order','guard_module_access_grants_integrity'].includes(f.name))]){
 const actual=JSON.parse(sql(applydb,`SELECT json_build_object('definition',pg_get_functiondef(oid),'body_md5',md5(prosrc)) FROM pg_proc WHERE oid='public.${f.signature.replaceAll("'","''")}'::regprocedure;`));
 if(actual.definition!==f.definition||actual.body_md5!==f.body_md5)throw Error('actual entrypoint invariant drift '+f.signature);
 }
 log+='\nPASS actual psql -f apply.sql, collector, protected definitions '+applydb+'\n';fs.writeFileSync(evidence,log);
}
require('./local-concurrency.cjs')({id:ID,db,env,settlement:settlementStage,sql:input=>sql(db,input),record:(name,out)=>{log+='\n'+name+'\n'+out+'\n';fs.writeFileSync(evidence,log);}}).then(()=>console.log('Engine stages passed; '+evidence)).catch(e=>{log+='\nFAIL '+e.message;fs.writeFileSync(evidence,log);console.error(e);process.exitCode=1;});
