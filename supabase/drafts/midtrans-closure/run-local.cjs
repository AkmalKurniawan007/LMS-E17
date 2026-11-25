'use strict';
// LOCAL DUMMY ONLY harness for close_midtrans_invoice_v3 draft. Never reads connection URLs, .env or credentials.
// Usage: node supabase/drafts/midtrans-closure/run-local.cjs --local-dummy-only
// Creates a fresh DB e17_midtrans_closure_<ts>; never drops/reuses databases.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync, spawn } = require('node:child_process');
const ID = 'bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab';
const IMAGE = '140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4';
// Optional: --baseline e299b1b5 applies the pre-fix1 draft copy (read-only) and expects fix1 regressions RED.
const argv = process.argv.slice(2).join(' ');
if (!['--local-dummy-only', '--local-dummy-only --baseline e299b1b5'].includes(argv)) throw Error('explicit --local-dummy-only [--baseline e299b1b5] required');
const BASELINE = argv.endsWith('--baseline e299b1b5');
const env = { PATH: process.env.PATH, HOME: process.env.HOME, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR };
const here = __dirname;
const gw = path.resolve(here, '../midtrans-gateway');
const evidenceDir = path.resolve(here, '../../../.superpowers/sdd/2026-11-20-midtrans-closure');
fs.mkdirSync(evidenceDir, { recursive: true });

function run(args, input) {
  const r = spawnSync('podman', args, { encoding: 'utf8', input, env, maxBuffer: 32 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw Error(r.error?.message || r.stderr || r.stdout);
  return r.stdout;
}
function inspect(field) { return JSON.parse(run(['container', 'inspect', ID, '--format', `{{json .${field}}}`])); }
if (inspect('ID') !== ID || inspect('Image') !== IMAGE || inspect('HostConfig.NetworkMode') !== 'none' || Object.keys(inspect('HostConfig.PortBindings') || {}).length)
  throw Error('container identity/isolation mismatch');
if (!inspect('State.Running')) run(['start', ID]);
for (let i = 0; i < 30; i++) { const r = spawnSync('podman', ['exec', ID, 'pg_isready', '-U', 'postgres'], { env, encoding: 'utf8' }); if (r.status === 0) break; spawnSync('sleep', ['1']); }

const DBRE = /^e17_midtrans_closure_[a-z0-9_]+$/;
function psqlArgs(db) { if (db !== 'postgres' && !DBRE.test(db)) throw Error('invalid DB'); return ['exec', '-i', ID, 'psql', '-X', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At']; }
function sql(db, input) { return run(psqlArgs(db), input); }
const version = sql('postgres', "select current_setting('server_version');").trim();
if (!/^17\.12(?: |$)/.test(version)) throw Error('PG17.12 required');
const roles = JSON.parse(sql('postgres', `select json_agg(row_to_json(x) order by rolname) from (select rolname,rolsuper,rolcanlogin,rolinherit,rolbypassrls from pg_roles where rolname in ('anon','authenticated','service_role')) x;`));
if (roles.length !== 3 || roles.some(r => r.rolsuper || r.rolcanlogin || r.rolbypassrls !== (r.rolname === 'service_role'))) throw Error('role context mismatch');

const db = 'e17_midtrans_closure_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
if (sql('postgres', `select count(*) from pg_database where datname='${db}';`).trim() !== '0') throw Error('DB name collision; never reuse');
const evidence = path.join(evidenceDir, (BASELINE ? 'task1-fix1-baseline-' : 'task1-fix1-local-') + db + '.txt');
let log = `LOCAL DUMMY ONLY\ncontainer=${ID}\nimage=${IMAGE}\nPG=${version}\ndatabase=${db}\nroles=${JSON.stringify(roles)}\n`;
function save() { fs.writeFileSync(evidence, log); }
save();
function stage(label, input, { expectFail } = {}) {
  log += `\n=== ${label}\n`;
  const r = spawnSync('podman', psqlArgs(db), { encoding: 'utf8', input, env, maxBuffer: 32 * 1024 * 1024 });
  log += (r.stdout || '') + (r.stderr || ''); save();
  const failed = r.error || r.status !== 0;
  if (expectFail) {
    if (!failed) throw Error('expected failure but passed: ' + label);
    if (!expectFail.test(r.stderr || '')) throw Error('unexpected failure text in ' + label + ': ' + r.stderr);
    log += `EXPECTED RED OK (${expectFail})\n`; save(); return r.stdout;
  }
  if (failed) throw Error(label + ' failed: ' + (r.error?.message || r.stderr));
  return r.stdout;
}
const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8');
console.log(`Fresh target ${db}; evidence ${evidence}`);
sql('postgres', `CREATE DATABASE ${db} TEMPLATE template0; COMMENT ON DATABASE ${db} IS 'midtrans-closure-local-dummy';`);

// Gateway fixture line-2 guard pins midtrans-checkout DB names; swap guard in memory only (file untouched).
const fixtureLines = read(gw, 'local-fixture.sql').split('\n');
if (!fixtureLines[1].includes('e17_midtrans_checkout_') || !fixtureLines[1].includes('fresh marked local target required')) throw Error('fixture guard shape changed');
fixtureLines[1] = `DO $$ BEGIN IF current_database() !~ '^e17_midtrans_closure_[a-z0-9_]+$' OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-closure-local-dummy' THEN RAISE EXCEPTION 'fresh marked local target required'; END IF; END $$;`;
stage('fixture (midtrans-gateway/local-fixture.sql, schema only)', fixtureLines.join('\n'));
stage('apply midtrans-gateway 00..04 (one owner transaction)', 'BEGIN;\n' + ['00_preflight.sql', '01_schema.sql', '02_checkout.sql', '03_settlement.sql', '04_lifecycle.sql'].map(f => read(gw, f)).join('\n') + '\nCOMMIT;');
stage('dummy seeds + test.ok/test.denied (midtrans-gateway/local-checkout-tests.sql)', read(gw, 'local-checkout-tests.sql'));
stage('closure helpers', read(here, 'local-helpers.sql'));
const testSql = 'BEGIN;\n' + read(here, 'local-test.sql') + '\nROLLBACK;';
stage('RED: behavioral test before closure SQL', testSql, { expectFail: /close_midtrans_invoice_v3/ });
const migrationFile = BASELINE ? '01_close_midtrans_invoice_v3.baseline-e299b1b5.sql' : '01_close_midtrans_invoice_v3.sql';
const migration = read(here, migrationFile);
const migrationSha = crypto.createHash('sha256').update(migration).digest('hex');
if (BASELINE && migrationSha !== 'e299b1b53ae770683ce2d34e0a4a3a1fd5e546057dfcf8914a85a28c078649a1') throw Error('baseline copy drift');
log += `\nmigration=${migrationFile} sha256=${migrationSha}\n`; save();
stage('hostile default privileges', `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;`);
stage('apply ' + migrationFile, migration);
stage('restore default privileges', `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon,authenticated,service_role;`);
stage('re-apply is rejected atomically', migration, { expectFail: /already exists/ });
const out = stage('GREEN: behavioral test after closure SQL (rolled back)', testSql);
if (!out.includes('CLOSURE_LOCAL_TEST_OK')) throw Error('missing CLOSURE_LOCAL_TEST_OK');
const fix1Sql = 'BEGIN;\n' + read(here, 'local-test-fix1.sql') + '\nROLLBACK;';
if (BASELINE) stage('fix1 RED: regressions against baseline draft (rolled back)', fix1Sql, { expectFail: /FIX1 FAILURES/ });
else { const o1 = stage('fix1 GREEN: regressions after fix (rolled back)', fix1Sql); if (!o1.includes('CLOSURE_FIX1_TEST_OK')) throw Error('missing CLOSURE_FIX1_TEST_OK'); }

// Two-session race close vs settle on the same invoice, both directions, with proven lock blocking.
function session(input) {
  const c = spawn('podman', psqlArgs(db), { env }); let out = '';
  c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
  const done = new Promise((resolve, reject) => { c.on('error', reject); c.on('close', code => resolve({ code, out })); });
  c.stdin.write(input + '\n'); return { c, done };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function barrier(label, left, right) {
  const holder = session(`SET application_name='cls_${label}_holder'; BEGIN; ${left}`);
  let ready = false;
  for (let n = 0; n < 100; n++) { if (sql(db, `SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name='cls_${label}_holder' AND state='idle in transaction';`).trim() === '1') { ready = true; break; } await sleep(50); }
  if (!ready) { holder.c.stdin.end('ROLLBACK;\n'); throw Error('holder not ready ' + label); }
  const waiter = session(`SET application_name='cls_${label}_waiter'; SET statement_timeout='20s'; ${right}`); waiter.c.stdin.end();
  let blocked = false;
  for (let n = 0; n < 100; n++) {
    const proof = sql(db, `SELECT json_agg(json_build_object('waiter',w.pid,'holder',h.pid,'wait_event_type',w.wait_event_type,'wait_event',w.wait_event)) FROM pg_stat_activity w JOIN pg_stat_activity h ON h.pid=ANY(pg_blocking_pids(w.pid)) WHERE w.datname=current_database() AND w.application_name='cls_${label}_waiter' AND h.application_name='cls_${label}_holder';`).trim();
    if (proof !== '') { log += `\nFORCED CONTENTION ${label}: ${proof}\n`; blocked = true; break; }
    await sleep(50);
  }
  holder.c.stdin.end('COMMIT;\n');
  const res = await Promise.all([holder.done, waiter.done]);
  log += `\n=== race ${label}\n${JSON.stringify(res, null, 1)}\n`; save();
  if (!blocked) throw Error('waiter not proven blocked ' + label);
  return res;
}
async function race() {
  stage('race setup (committed mature fixtures: expiry-40m, expire observed, unpaid)', `
SELECT test.cfix(21) AS r0 \\gset
SELECT test.cfix(22,'complete',true) AS r1 \\gset
CREATE TABLE test.race(dir int PRIMARY KEY, f jsonb, obs uuid);
SELECT test.cmature((:'r0'::jsonb->>'invoice_id')::uuid);
SELECT test.cmature((:'r1'::jsonb->>'invoice_id')::uuid);
INSERT INTO test.race VALUES(0,:'r0'::jsonb,test.cobs((:'r0'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute'));
INSERT INTO test.race VALUES(1,:'r1'::jsonb,test.cobs((:'r1'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute'));
SELECT 'race ready';`);
  const get = d => JSON.parse(sql(db, `SELECT json_build_object('inv',f->>'invoice_id','order',f->>'order_id','obs',obs) FROM test.race WHERE dir=${d};`).trim());
  const close = r => `SELECT 'CLOSE '||test.cclose('${r.inv}','${r.obs}','provider_expired')::text;`;
  const pay = r => `SELECT 'PAY '||test.csettle('${r.inv}',test.cobs('${r.inv}','settlement'))::text;`;
  const state = r => JSON.parse(sql(db, `SELECT json_build_object('order',(SELECT status FROM public.checkout_orders WHERE id='${r.order}'),'recorded',(SELECT payment_recorded FROM public.payment_invoices WHERE id='${r.inv}'),'fulfillment',(SELECT fulfillment_status FROM public.payment_invoices WHERE id='${r.inv}'),'closures',(SELECT count(*) FROM public.checkout_midtrans_closures_v2 WHERE invoice_id='${r.inv}'),'events',(SELECT count(*) FROM public.checkout_settlement_events WHERE invoice_id='${r.inv}'),'outbox',(SELECT count(*) FROM public.notification_outbox WHERE invoice_id='${r.inv}'),'grants',(SELECT count(*) FROM public.checkout_bundle_grants WHERE order_id='${r.order}'),'consumed',(SELECT count(*) FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_credit_reservations_v2 x ON x.id=c.reservation_id WHERE x.order_id='${r.order}'),'released',(SELECT count(*) FROM public.checkout_credit_release_v2 l JOIN public.checkout_credit_reservations_v2 x ON x.id=l.reservation_id WHERE x.order_id='${r.order}'));`).trim());
  // Direction 0: close holds locks first, settle waits -> closed; late payment recorded as needs_review.
  const r0 = get(0), a = await barrier('close_first', close(r0), pay(r0));
  if (a.some(x => x.code !== 0) || !/"outcome": "closed"/.test(a[0].out) || !/"material_state": "needs_review"/.test(a[1].out) || !/"payment_recorded": true/.test(a[1].out)) throw Error('close_first race outputs');
  const s0 = state(r0); log += 'state close_first ' + JSON.stringify(s0) + '\n';
  if (s0.order !== 'cancelled' || !s0.recorded || s0.fulfillment !== 'needs_review' || s0.closures !== 1 || s0.events !== 1 || s0.outbox !== 1 || s0.grants !== 0) throw Error('close_first final state ' + JSON.stringify(s0));
  // Direction 1: settle holds locks first, close waits -> settle fulfilled; close refused paid_or_review.
  const r1 = get(1), b = await barrier('settle_first', pay(r1), close(r1));
  if (b.some(x => x.code !== 0) || !/"material_state": "available"/.test(b[0].out) || !/"outcome": "not_eligible"/.test(b[1].out) || !/"reason": "paid_or_review"/.test(b[1].out)) throw Error('settle_first race outputs');
  const s1 = state(r1); log += 'state settle_first ' + JSON.stringify(s1) + '\n';
  if (s1.order !== 'paid' || !s1.recorded || s1.fulfillment !== 'fulfilled' || s1.closures !== 0 || s1.events !== 1 || s1.outbox !== 1 || s1.grants !== 1 || s1.consumed !== 1 || s1.released !== 0) throw Error('settle_first final state ' + JSON.stringify(s1));
  log += 'PASS race: exactly one winner each direction; never silently cancelled+paid (late payment is recorded needs_review, never dropped)\n'; save();
}
race().then(() => { log += '\nALL STAGES PASSED (database left in place; never dropped)\n'; save(); console.log('CLOSURE_LOCAL_ALL_OK ' + evidence); })
  .catch(e => { log += '\nFAIL ' + e.message + '\n'; save(); console.error(e.message); process.exitCode = 1; });
