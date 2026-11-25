'use strict';
// Explicit opt-in, isolated fresh marked dummy only. Never uses connection URLs.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
if (process.argv[2] !== '--local-dummy-only') throw Error('explicit --local-dummy-only required');
const id = 'bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab';
const env = { PATH: process.env.PATH, HOME: process.env.HOME, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR };
const root = path.resolve(__dirname, '../../../.superpowers/sdd/2026-11-13-midtrans-gateway');
const db = 'e17_midtrans_checkout_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
const evidence = path.join(root, 'task-6-collector-' + db + '.json');
const records = { database: db, marker: 'midtrans-task1-local-dummy', commands: [], negatives: [], unrelated: [] };
const save = () => fs.writeFileSync(evidence, JSON.stringify(records, null, 2) + '\n');
function run(args, input, allowedFailure = false) {
  const r = spawnSync('podman', args, { input, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 180000 });
  records.commands.push({ args, exit: r.status, error: r.error?.message, stdout: r.stdout, stderr: r.stderr }); save();
  if (!allowedFailure && (r.error || r.status !== 0)) throw Error(r.error?.message || r.stderr);
  return r;
}
const inspect = JSON.parse(run(['container', 'inspect', id, '--format', '{"ID":{{json .ID}},"Image":{{json .Image}},"State":{"Running":{{json .State.Running}}},"HostConfig":{"NetworkMode":{{json .HostConfig.NetworkMode}},"PortBindings":{{json .HostConfig.PortBindings}}},"Mounts":{{json .Mounts}}}']).stdout);
// Keep only scoped identity metadata, never environment/configuration values.
records.commands.pop();
records.identity = { id: inspect.ID, image: inspect.Image, running: inspect.State.Running, network: inspect.HostConfig.NetworkMode, ports: inspect.HostConfig.PortBindings, mounts: inspect.Mounts };
if (inspect.ID !== id || inspect.Image !== '140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4' || !inspect.State.Running || inspect.HostConfig.NetworkMode !== 'none' || Object.keys(inspect.HostConfig.PortBindings || {}).length || inspect.Mounts.length !== 1 || inspect.Mounts[0].Type !== 'volume' || inspect.Mounts[0].Name !== '8a872b47f5c1be1185ea0ac9cb01f9ca52a6db94919112967fd8b8a14bbe2ea4' || inspect.Mounts[0].Destination !== '/var/lib/postgresql/data') throw Error('identity/isolation mismatch');
function sql(target, input, allowedFailure = false) {
  return run(['exec', '-i', id, 'psql', '-X', '-U', 'postgres', '-d', target, '-v', 'ON_ERROR_STOP=1', '-At'], input, allowedFailure);
}
save(); // Target recorded BEFORE creation. Never reuse/drop/reset.
if (!/^17\.12/.test(sql('postgres', "SELECT current_setting('server_version');").stdout)) throw Error('PG17.12 required');
sql('postgres', `CREATE DATABASE ${db} TEMPLATE template0; COMMENT ON DATABASE ${db} IS 'midtrans-task1-local-dummy';`);
sql(db, fs.readFileSync(path.join(__dirname, 'local-fixture.sql'), 'utf8'));
sql(db, 'BEGIN;\n' + ['00_preflight.sql', '01_schema.sql', '02_checkout.sql', '03_settlement.sql', '04_lifecycle.sql'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n') + '\nCOMMIT;');
records.appliedCatalog = JSON.parse(sql(db, fs.readFileSync(path.join(__dirname, 'collector-catalog.sql'), 'utf8')).stdout);
save();
const collector = fs.readFileSync(path.join(__dirname, '05_verify_read_only.sql'), 'utf8');
const integrity = "SELECT md5(string_agg(pg_get_functiondef(p.oid),E'\\n' ORDER BY p.oid)),(SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace;";
const before = sql(db, integrity).stdout;
records.positive = sql(db, 'BEGIN READ ONLY;\n' + collector + '\nROLLBACK;').status;
for (const [name, mutation] of [
  ['missing required table', 'ALTER TABLE public.checkout_midtrans_activation_v2 RENAME TO dummy_missing_activation;'],
  ['false FORCE RLS predicate', 'ALTER TABLE public.checkout_pricing_v2 NO FORCE ROW LEVEL SECURITY;'],
  ['column ACL', 'GRANT SELECT(order_id) ON public.checkout_pricing_v2 TO anon;'],
  ['enrollment authority overload', "CREATE FUNCTION public.service_checkout_enrollment_authority_v2(text) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;"],
  ['extraneous overload', "CREATE FUNCTION public.get_midtrans_checkout_v2(text) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;"],
  ['unexpected owned-v2 table', 'CREATE TABLE public.checkout_unexpected_v2(id integer);'],
  ['unexpected owned-v2 function', 'CREATE FUNCTION public.midtrans_unexpected_v2() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;']
]) {
  const r = sql(db, 'BEGIN;\n' + mutation + '\n' + collector + '\nROLLBACK;', true);
  // Closing failed psql connection rolls aborted transaction back, even ON_ERROR_STOP.
  const after = sql(db, integrity).stdout;
  records.negatives.push({ name, exit: r.status, integrityUnchanged: before === after }); save();
  if (before !== after) throw Error('negative fixture escaped rollback: ' + name);
}
for (const [name, mutation] of [
  ['unrelated table', 'CREATE TABLE public.task6_unrelated_lms_dummy(id integer);'],
  ['unrelated function', 'CREATE FUNCTION public.task6_unrelated_lms_dummy() RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;'],
  ['unrelated aggregate', 'CREATE AGGREGATE public.task6_unrelated_lms_sum(bigint) (SFUNC=pg_catalog.int8pl, STYPE=bigint);']
]) {
  const r = sql(db, 'BEGIN;\n' + mutation + '\n' + collector + '\nROLLBACK;', true);
  const after = sql(db, integrity).stdout;
  records.unrelated.push({ name, exit: r.status, integrityUnchanged: before === after }); save();
  if (before !== after) throw Error('unrelated fixture escaped rollback: ' + name);
}
records.readOnlyWriteProbe = sql(db, 'BEGIN READ ONLY; INSERT INTO public.checkout_midtrans_activation_v2 DEFAULT VALUES; ROLLBACK;', true).status;
records.finalPositive = sql(db, 'BEGIN READ ONLY;\n' + collector + '\nROLLBACK;').status;
// Capture actual SQL settlement + mapped admin placement + financial invalidation.
const checkout = fs.readFileSync(path.join(__dirname, 'local-checkout-tests.sql'), 'utf8');
const settlement = fs.readFileSync(path.join(__dirname, 'local-settlement-tests.sql'), 'utf8').split('-- I2 financial evidence changes')[0];
const captured = sql(db, checkout + '\nBEGIN;\n' + settlement + `
SELECT test.observation(:'bundle_invoice','refund') AS refund_observation \\gset
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2(:'bundle_invoice',:'refund_observation');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT public.get_midtrans_checkout_v2((:'settled'::jsonb->>'order_id')::uuid) AS current_read \\gset
RESET ROLE;
SELECT 'TASK6_REPLAY='::text || jsonb_build_object('current',:'current_read'::jsonb,'users',(SELECT jsonb_agg(to_jsonb(u)) FROM public.users u),'checkout_orders',(SELECT jsonb_agg(to_jsonb(o)) FROM public.checkout_orders o),'marketing_programs',(SELECT jsonb_agg(to_jsonb(p)) FROM public.marketing_programs p),'enrollments',(SELECT jsonb_agg(to_jsonb(e)||jsonb_build_object('batches',to_jsonb(b))) FROM public.enrollments e JOIN public.batches b ON b.id=e.batch_id))::text;
ROLLBACK;
`);
records.replay = JSON.parse(captured.stdout.split('\n').find(l => l.startsWith('TASK6_REPLAY=')).slice('TASK6_REPLAY='.length));
save();
console.log(evidence);
if (records.negatives.some(n => n.exit !== 3) || records.unrelated.some(n => n.exit !== 0) || records.readOnlyWriteProbe !== 3) {
  console.error('RED: scoped collector negative or unrelated-object acceptance mismatch'); process.exitCode = 1;
}
