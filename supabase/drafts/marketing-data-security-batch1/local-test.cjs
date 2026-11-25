// Explicit opt-in DESTRUCTIVE dummy fixture. No connection strings accepted.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const root=__dirname;
if(process.argv.length!==3 || process.argv[2]!=='--reset-dummy-db') throw Error('Explicit --reset-dummy-db required');
const container='e17-security-batch1-pg';
// Retrieve selected isolation metadata only, never container Env/credentials.
const fmt='{"id":{{json .ID}},"image":{{json .Image}},"imageName":{{json .ImageName}},"network":{{json .HostConfig.NetworkMode}},"ports":{{json .HostConfig.PortBindings}},"networkPorts":{{json .NetworkSettings.Ports}},"mounts":[{{range $i,$m := .Mounts}}{{if $i}},{{end}}{"type":{{json $m.Type}},"destination":{{json $m.Destination}}}{{end}}],"create":{{json .Config.CreateCommand}}}';
const config=JSON.parse(execFileSync('podman',['inspect',container,'--format',fmt],{encoding:'utf8'}));
assert.equal(config.id,'5b0fa4570999835bf29f9baf99dc031c1dacf3e556532444c761dc77fbb32218');
assert.equal(config.image,'140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4');
assert.equal(config.imageName,'docker.io/library/postgres:17');
assert.equal(config.network,'none');
assert.equal(Object.keys(config.ports||{}).length,0);
assert.ok(!Object.values(config.networkPorts||{}).some(v=>v?.length));
assert.deepEqual(config.mounts,[{type:'volume',destination:'/var/lib/postgresql/data'}]);
assert.deepEqual(config.create,['podman','run','--detach','--name',container,'--network','none','--env','POSTGRES_HOST_AUTH_METHOD=trust','docker.io/library/postgres:17','-c','listen_addresses=']);
function sql(input,success=true){try{const out=execFileSync('podman',['exec','-i',container,'psql','-X','-U','postgres','-d','e17_security_batch1','-v','ON_ERROR_STOP=1','-At'],{input,encoding:'utf8',stdio:['pipe','pipe','pipe']});if(!success)throw Error('UNEXPECTED SUCCESS: '+input);return out;}catch(e){if(success||!e.status)throw e;return e.stderr.toString()}}
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
assert.match(sql('SELECT version()'),/PostgreSQL 17/);
const historical=fs.readFileSync(path.resolve(root,'../../migrations/20261019000002_marketing_rpc_security.sql'),'utf8');
const functionSql=historical.slice(historical.indexOf('CREATE OR REPLACE FUNCTION'),historical.indexOf('$function$;',historical.indexOf('AS $function$'))+12)
 .replace(" SET search_path = ''\n",'')
 .replace(/  -- 1\. Penegakan Otorisasi Admin[\s\S]*?  -- 3\. Ambil data LMS Program ID yang terhubung/, '  -- Live business body');
const metadata=JSON.parse(read('production-policy-metadata.json'));
const ident=s=>'"'+s.replaceAll('"','""')+'"';
const policies=metadata.policies.map(p=>`CREATE POLICY ${ident(p.policyname)} ON ${ident(p.schemaname)}.${ident(p.tablename)} AS ${p.permissive} FOR ${p.cmd} TO ${p.roles.slice(1,-1).split(',').map(ident).join(',')} ${p.qual===null?'':`USING (${p.qual})`} ${p.with_check===null?'':`WITH CHECK (${p.with_check})`};`).join('\n');
function reset(){sql(read('local-fixture.sql')+'\n'+policies+'\n'+functionSql)}
const apply=read('01_apply.sql');
reset();
// Preflight must abort atomically before changing ACLs/policies, even on corrupted known names.
for(const [name,setup,cleanup] of [
 ['unknown policy',"CREATE POLICY rogue ON storage.objects FOR SELECT TO anon USING(true)", 'DROP POLICY rogue ON storage.objects'],
 ['known-name corruption', 'ALTER POLICY "Enable read access for all" ON public.payment_accounts USING(false)', 'ALTER POLICY "Enable read access for all" ON public.payment_accounts USING(true)'],
 ['column grant', 'GRANT SELECT(video_url) ON public.marketing_program_curriculum TO anon', 'REVOKE SELECT(video_url) ON public.marketing_program_curriculum FROM anon'],
 ['overlap',"CREATE POLICY overlap ON storage.objects FOR SELECT TO authenticated USING(bucket_id='materials' OR true)",'DROP POLICY overlap ON storage.objects'],
 ['known storage corruption', 'ALTER POLICY "Allow authenticated update in materials" ON storage.objects WITH CHECK(true)', 'DROP POLICY "Allow authenticated update in materials" ON storage.objects; CREATE POLICY "Allow authenticated update in materials" ON storage.objects FOR UPDATE TO authenticated USING(bucket_id=\'materials\')'],
 ['admin definition corruption', 'ALTER POLICY admin_kelola_marketing_curriculum ON public.marketing_program_curriculum WITH CHECK(true)', `ALTER POLICY admin_kelola_marketing_curriculum ON public.marketing_program_curriculum WITH CHECK (${metadata.policies.find(p=>p.policyname==='admin_kelola_marketing_curriculum').with_check})`]
]){sql(setup);assert.match(sql(apply,false),/PREFLIGHT FAILED/);assert.equal(sql("SELECT has_table_privilege('anon','public.marketing_program_curriculum','SELECT')").trim(),'t');sql(cleanup);console.log('PASS preflight rollback:',name)}
sql(apply); console.log('PASS apply');
sql(read('02_verify_read_only.sql'));console.log('PASS verify collector');
assert.match(sql(apply,false),/PREFLIGHT FAILED/);console.log('PASS rerun refuses');
sql(read('local-role-tests.sql'));console.log('PASS effective-role assertions');
