'use strict';
// Disposable, unexposed Podman PostgreSQL. No connection URL, .env, mounts, or network.
const { spawnSync, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const runAsync = promisify(execFile);
if (process.argv.length !== 4 || process.argv[2] !== '--local-dummy-only') throw Error('Usage: --local-dummy-only <dir with prod-*.sql and migration>');
const inputs = resolve(process.argv[3]);
const env = Object.fromEntries(['PATH', 'HOME', 'XDG_RUNTIME_DIR', 'USER'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
const suffix = randomBytes(8).toString('hex');
const container = 'e17-core-prod-rehearsal-' + suffix;
const db = 'e17_midtrans_checkout_core_' + suffix;
const gw = resolve(__dirname, '../midtrans-gateway');
const read = (dir, f) => readFileSync(resolve(dir, f), 'utf8');
function run(args, input, expectedError) {
  const result = spawnSync('podman', args, { input, env, encoding: 'utf8', timeout: 45000, maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (expectedError) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, expectedError);
    return '';
  }
  if (result.status !== 0) throw Error(result.stderr || result.stdout);
  return result.stdout;
}
const psql = database => ['exec', '-i', container, 'psql', '-X', '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-Atq'];
async function main() {
  const image = run(['image', 'inspect', 'docker.io/library/postgres:17', '--format', '{{.Id}}']).trim();
  assert.match(image, /^(sha256:)?[a-f0-9]{64}$/);
  run(['run', '--detach', '--pull=never', '--network=none', '--name', container, '--env', 'POSTGRES_HOST_AUTH_METHOD=trust', image, '-c', 'listen_addresses=']);
  try {
    const state = JSON.parse(run(['inspect', container]))[0];
    assert.equal(state.HostConfig.NetworkMode, 'none');
    assert.equal(Object.keys(state.HostConfig.PortBindings || {}).length, 0);
    assert.equal(state.Mounts.some(m => m.Type === 'bind'), false);
    // First init launches a temporary Unix socket; wait for the final server (pid 1) instead.
    const ready = await Promise.resolve().then(async () => {
      for (let n = 0; n < 40; n++) {
        try {
          if (run(['exec', container, 'sh', '-ec', 'test "$(head -n 1 "$PGDATA/postmaster.pid")" = 1 && pg_isready -q -U postgres']) === '') return true;
        } catch { /* still initializing */ }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      return false;
    });
    assert.equal(ready, true, 'local PostgreSQL never became ready');
    assert.match(run(psql('postgres'), 'SHOW server_version;'), /^17\./);
    run(psql('postgres'), `CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE DATABASE ${db} TEMPLATE template0; COMMENT ON DATABASE ${db} IS 'midtrans-task1-local-dummy';`);
    // Production-equivalent baseline: pinned production metadata fixture + the exact SQL production recorded.
    run(psql(db), read(gw, 'local-fixture.sql'));
    run(psql(db), read(inputs, 'prod-20261116022713.sql').replace(/\n;\n--STATEMENT-BOUNDARY\n/g, '\n'));
    run(psql(db), read(inputs, 'prod-20261121081336.sql').replace(/\n;\n--STATEMENT-BOUNDARY\n/g, '\n'));
    console.log('GREEN: production-equivalent database rebuilt from recorded production migrations');
    run(psql(db), read(gw, 'local-checkout-tests.sql'));
    run(psql(db), 'BEGIN;\n' + read(gw, 'local-settlement-tests.sql') + '\nROLLBACK;');
    console.log('GREEN: existing Snap checkout, settlement, rights and placement before Core');
    run(psql(db), 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;');
    const migration = read(inputs, '20261126_midtrans_core_v3.sql');
    const rollback = read(inputs, '20261126_midtrans_core_v3_rollback.sql');
    const fingerprint = () => run(psql(db), `SELECT md5(string_agg(x, '|' ORDER BY x)) FROM (
      SELECT 'f:'||p.oid::regprocedure::text||':'||md5(p.prosrc)||':'||coalesce(p.proacl::text,'')||':'||p.prosecdef||':'||coalesce(array_to_string(p.proconfig,','),'') FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
      UNION ALL SELECT 'c:'||conrelid::regclass::text||':'||conname||':'||pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace='public'::regnamespace
      UNION ALL SELECT 't:'||tgrelid::regclass::text||':'||tgname||':'||pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal
      UNION ALL SELECT 'r:'||c.relname||':'||c.relkind::text||':'||coalesce(c.relacl::text,'')||':'||c.relrowsecurity||':'||c.relforcerowsecurity FROM pg_class c WHERE c.relnamespace='public'::regnamespace
      UNION ALL SELECT 'a:'||attrelid::regclass::text||':'||attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull FROM pg_attribute WHERE attrelid IN (SELECT oid FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r') AND attnum>0 AND NOT attisdropped
      UNION ALL SELECT 'p:'||polrelid::regclass::text||':'||polname||':'||coalesce(pg_get_expr(polqual,polrelid),'')||':'||coalesce(pg_get_expr(polwithcheck,polrelid),'') FROM pg_policy
    ) s(x);`).trim();
    const before = fingerprint();
    // Drift gate: a changed live v2 function must stop the migration before anything is replaced.
    run(psql(db), `CREATE TABLE public.rehearsal_saved_def AS SELECT pg_get_functiondef('public.midtrans_chain_v2(uuid,uuid,uuid)'::regprocedure) AS def;
      DO $d$ BEGIN EXECUTE regexp_replace((SELECT def FROM public.rehearsal_saved_def),'AS \\$function\\$','AS $function$ -- drift'); END $d$;`);
    run(psql(db), migration, /Unexpected live definition of public\.midtrans_chain_v2/);
    run(psql(db), `DO $d$ BEGIN EXECUTE (SELECT def FROM public.rehearsal_saved_def); END $d$; DROP TABLE public.rehearsal_saved_def;`);
    assert.equal(run(psql(db), `SELECT to_regclass('public.checkout_midtrans_core_approval_v3') IS NULL;`).trim(), 't');
    console.log('GREEN: drift in a live v2 function refuses the whole migration; nothing was installed');
    run(psql(db), migration);
    console.log('GREEN: production migration applied in one transaction with drift gate and switched-off postconditions');
    run(psql(db), migration, /Midtrans Core v3 is already installed/);
    console.log('GREEN: second apply refused, nothing changed');
    assert.equal(run(psql(db), `SET ROLE service_role; SELECT public.list_ready_midtrans_core_methods_v3('40000000-0000-0000-0000-000000000001','midtrans-sandbox-core-v3:'||repeat('a',64));`).trim().split('\n').pop(), '[]');
    console.log('GREEN: after install no method is ready (payments stay off)');
    run(psql(db), rollback);
    assert.equal(fingerprint(), before, 'schema after rollback must equal the production-equivalent schema before migration');
    console.log('GREEN: rollback restores functions, constraints, triggers, tables, columns, grants and policies exactly');
    run(psql(db), 'BEGIN;\n' + read(gw, 'local-settlement-tests.sql') + '\nROLLBACK;');
    console.log('GREEN: Snap still passes after rollback');
    run(psql(db), rollback, /Midtrans Core v3 is not installed/);
    run(psql(db), migration);
    console.log('GREEN: rollback is idempotent-safe and the migration re-applies cleanly');
    run(psql(db), 'BEGIN;\n' + read(gw, 'local-settlement-tests.sql') + '\nROLLBACK;');
    console.log('GREEN: existing Snap settlement, rights and placement still pass after Core');
    const statements = read(__dirname, 'local-prepare-test.sql');
    const [, green] = statements.split('-- GREEN FIXTURE');
    // Test-only backdated (expired) approval; the anti-backdating trigger is re-enabled in the same transaction.
    run(psql(db), `BEGIN; ALTER TABLE public.checkout_midtrans_core_approval_v3 DISABLE TRIGGER core_approval_lock_v3;
      INSERT INTO public.checkout_gateway_accounts(id,provider,merchant_code,environment,is_active,allowed_channels)
      VALUES ('40000000-0000-0000-0000-000000000003','midtrans','DUMMY_EXPIRED','sandbox',true,ARRAY['qris']);
      INSERT INTO public.checkout_midtrans_core_approval_v3(gateway_account_id,channel_code,config_identity,enabled,evidence,created_at,approval_expires_at)
      VALUES ('40000000-0000-0000-0000-000000000003','qris','midtrans-sandbox-core-v3:'||repeat('a',64),true,'LOCAL_DUMMY_EXPIRED',clock_timestamp()-interval '2 minutes',clock_timestamp()-interval '1 minute');
      ALTER TABLE public.checkout_midtrans_core_approval_v3 ENABLE TRIGGER core_approval_lock_v3; COMMIT;
    `);
    run(psql(db), green);
    const orderId = run(psql(db), `SELECT id FROM public.checkout_orders WHERE program_id='20000000-0000-0000-0000-000000000003';`).trim();
    assert.match(orderId, /^[a-f0-9-]{36}$/);
    const expires = run(psql(db), `SELECT to_char((clock_timestamp()+interval '15 minutes') AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS') || '+00';`).trim();
    assert.match(expires, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\+00$/);
    const stmt = `SET ROLE service_role; SELECT public.prepare_midtrans_core_invoice_v3('${orderId}','E17C-DUMMY-1','${expires}','midtrans-sandbox-core-v3:'||repeat('a',64))->>'created_now';`;
    const replies = await Promise.all([1, 2].map(() => runAsync('podman', [...psql(db).filter(a => a !== '-i'), '-c', stmt], { env, timeout: 20000 })));
    assert.deepEqual(replies.map(r => r.stdout.trim()).sort(), ['false','true']);
    const final = run(psql(db), read(__dirname, 'local-prepare-postconditions.sql'));
    assert.match(final, /CORE_PREPARE_LOCAL_OK/);
    console.log('GREEN: Core local preparation checks and two-session dispatch race passed');
    const creditSeed = read(gw, 'local-chain-tests.sql').split('-- Use already-prepared')[0];
    assert.ok(creditSeed.includes('CREATE FUNCTION test.seed_paid_node'));
    const native = run(psql(db), creditSeed + read(__dirname, 'local-intent-test.sql'));
    assert.match(native, /CORE_INTENT_LOCAL_OK/);
    console.log('GREEN: Core buyer quote/intent, owner, and cross-method tests passed');
    const program = '20000000-0000-0000-0000-000000000004';
    const buyer = '10000000-0000-0000-0000-000000000002';
    const account = '40000000-0000-0000-0000-000000000002';
    run(psql(db), `INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES('${program}','dummy-race','DUMMY Race','DUMMY');
      INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price) VALUES('${program}','expert','DUMMY Expert',300000);`);
    const manual = `INSERT INTO public.checkout_orders(user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status)
      VALUES('${buyer}','${program}','DUMMY Race','expert','DUMMY Expert',300000,'manual_transfer','pending');`;
    const core = `SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${buyer}',false);
      SELECT public.create_midtrans_core_intent_v3('${program}','bundle','expert','{}','${account}','gopay','dummy-race-native-key',
        public.quote_midtrans_core_checkout_v3('${program}','bundle','expert','{}','${account}','gopay')->>'quote_hash');`;
    const competing = await Promise.allSettled([manual, core].map(sql => runAsync('podman', [...psql(db).filter(a => a !== '-i'), '-c', sql], { env, timeout: 20000 })));
    assert.equal(competing.filter(x => x.status === 'fulfilled').length, 1);
    assert.match(competing.find(x => x.status === 'rejected').reason.stderr, /Another unfinished order must be resolved/);
    assert.equal(run(psql(db), `SELECT count(*) FROM public.checkout_orders WHERE user_id='${buyer}' AND program_id='${program}';`).trim(), '1');
    console.log('GREEN: Core vs manual race permits only one pending order');
    const results = read(__dirname, 'local-result-test.sql');
    assert.match(run(psql(db), results), /CORE_RESULT_LOCAL_OK/);
    console.log('GREEN: durable Core instructions, append-only audit and owner projection');
    const lifecycle = read(__dirname, 'local-lifecycle-test.sql');
    assert.match(run(psql(db), lifecycle), /CORE_LIFECYCLE_LOCAL_OK/);
    console.log('GREEN: exact Core inquiry, append-only lifecycle, and atomic payment and learning grants');
    assert.match(run(psql(db), read(__dirname, 'local-readiness-test.sql')), /CORE_READINESS_LOCAL_OK/);
    console.log('GREEN: marked local checkout readiness, exact account, config, and current channel approval');
    run(psql(db), rollback, /Core data exists in public\.checkout_midtrans_core_\w+_v3|Core invoices or intents exist/);
    assert.equal(run(psql(db), `SELECT to_regclass('public.checkout_midtrans_core_charge_v3') IS NOT NULL;`).trim(), 't');
    console.log('GREEN: rollback refuses once Core payment data exists; nothing removed');
  } finally {
    run(['rm', '--force', '--volumes', container]);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
