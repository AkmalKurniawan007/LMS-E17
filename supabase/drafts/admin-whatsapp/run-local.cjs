'use strict';
// LOCAL DUMMY ONLY harness for admin WhatsApp deliveries draft. Never reads connection URLs, .env or credentials.
// Usage: node supabase/drafts/admin-whatsapp/run-local.cjs --local-dummy-only
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync, spawn } = require('node:child_process');
const ID = 'bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab';
const IMAGE = '140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4';
if (process.argv.slice(2).join(' ') !== '--local-dummy-only') throw Error('explicit --local-dummy-only required');
const env = { PATH: process.env.PATH, HOME: process.env.HOME, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR };
const here = __dirname;
const gw = path.resolve(here, '../midtrans-gateway');
const evidenceDir = path.resolve(here, '../../../.superpowers/sdd/2026-11-20-admin-whatsapp');

function run(args, input) {
  const r = spawnSync('podman', args, { encoding: 'utf8', input, env, maxBuffer: 32 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw Error(r.error?.message || r.stderr || r.stdout);
  return r.stdout;
}
function inspect(field) { return JSON.parse(run(['container', 'inspect', ID, '--format', `{{json .${field}}}`])); }
if (inspect('ID') !== ID || inspect('Image') !== IMAGE || inspect('HostConfig.NetworkMode') !== 'none' || Object.keys(inspect('HostConfig.PortBindings') || {}).length)
  throw Error('container identity/isolation mismatch');
if (!inspect('State.Running')) { run(['start', ID]); }
for (let i = 0; i < 30; i++) { const r = spawnSync('podman', ['exec', ID, 'pg_isready', '-U', 'postgres'], { env, encoding: 'utf8' }); if (r.status === 0) break; spawnSync('sleep', ['1']); }

const DBRE = /^e17_admin_wa_[a-z0-9_]+$/;
function psqlArgs(db) { if (db !== 'postgres' && !DBRE.test(db)) throw Error('invalid DB'); return ['exec', '-i', ID, 'psql', '-X', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At']; }
function sql(db, input) { return run(psqlArgs(db), input); }
const version = sql('postgres', "select current_setting('server_version');").trim();
if (!/^17\.12(?: |$)/.test(version)) throw Error('PG17.12 required');
const roles = JSON.parse(sql('postgres', `select json_agg(row_to_json(x) order by rolname) from (select rolname,rolsuper,rolcanlogin,rolinherit,rolbypassrls from pg_roles where rolname in ('anon','authenticated','service_role')) x;`));
if (roles.length !== 3 || roles.some(r => r.rolsuper || r.rolcanlogin || r.rolbypassrls !== (r.rolname === 'service_role'))) throw Error('role context mismatch');

const db = 'e17_admin_wa_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
if (sql('postgres', `select count(*) from pg_database where datname='${db}';`).trim() !== '0') throw Error('DB name collision; never reuse');
const evidence = path.join(evidenceDir, 'task1-local-' + db + '.txt');
let log = `LOCAL DUMMY ONLY\ncontainer=${ID}\nimage=${IMAGE}\nPG=${version}\ndatabase=${db}\nroles=${JSON.stringify(roles)}\n`;
fs.writeFileSync(evidence, log);
function save() { fs.writeFileSync(evidence, log); }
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
console.log(`Fresh target ${db}; evidence ${evidence}`);
sql('postgres', `CREATE DATABASE ${db} TEMPLATE template0; COMMENT ON DATABASE ${db} IS 'admin-wa-local-dummy';`);

// Midtrans fixture is schema-only (no rows). Its line-2 guard pins midtrans DB names; swap guard in memory only.
const fixtureLines = fs.readFileSync(path.join(gw, 'local-fixture.sql'), 'utf8').split('\n');
if (!fixtureLines[1].includes("e17_midtrans_checkout_") || !fixtureLines[1].includes('fresh marked local target required')) throw Error('fixture guard shape changed');
fixtureLines[1] = `DO $$ BEGIN IF current_database() !~ '^e17_admin_wa_[a-z0-9_]+$' OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'admin-wa-local-dummy' THEN RAISE EXCEPTION 'fresh marked local target required'; END IF; END $$;`;
stage('fixture (midtrans-gateway/local-fixture.sql, schema only)', fixtureLines.join('\n'));
stage('seed dummy rows + 2 pre-existing payment_settled events', fs.readFileSync(path.join(here, 'local-seed.sql'), 'utf8'));
const testSql = fs.readFileSync(path.join(here, 'local-test.sql'), 'utf8');
stage('RED: behavioral test before migration', testSql, { expectFail: /admin_whatsapp_deliveries|claim_admin_whatsapp_deliveries_v1/ });

// Apply under hostile default privileges (as midtrans harness) to prove explicit REVOKEs hold.
const migration = fs.readFileSync(path.join(here, '01_admin_whatsapp_deliveries.sql'), 'utf8');
stage('hostile default privileges', `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;`);
stage('apply 01_admin_whatsapp_deliveries.sql', migration);
stage('restore default privileges', `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon,authenticated,service_role;`);
stage('re-apply is rejected atomically (no partial state)', migration, { expectFail: /already exists/ });
const out = stage('GREEN: behavioral test after migration', testSql);
if (!out.includes('ADMIN_WA_LOCAL_TEST_OK')) throw Error('missing ADMIN_WA_LOCAL_TEST_OK');

// Two concurrent sessions: A holds claim open; B must not block nor double-claim.
async function concurrency() {
  stage('concurrency setup (committed)', `
CREATE TABLE awt_test.conc(name text PRIMARY KEY, id uuid);
INSERT INTO awt_test.conc VALUES ('x', awt_test.make_event(901)), ('y', awt_test.make_event(902));
-- y: stale processing (claimed 10 min ago); x: brand new.
INSERT INTO public.admin_whatsapp_deliveries(outbox_event_id,status,attempts,claimed_at) SELECT id,'processing',1,now()-interval '10 minutes' FROM awt_test.conc WHERE name='y';
SELECT 'conc ready';`);
  log += '\n=== concurrency session A (claim limit 2, hold 6s)\n'; save();
  const a = spawn('podman', psqlArgs(db), { env });
  let aOut = '', aErr = '';
  a.stdout.on('data', d => aOut += d); a.stderr.on('data', d => aErr += d);
  const aDone = new Promise(res => a.on('close', res));
  a.stdin.end(`BEGIN; SET LOCAL ROLE service_role;
SELECT 'A '||string_agg(delivery_id::text||':'||attempts, ',' ORDER BY delivery_id) FROM public.claim_admin_whatsapp_deliveries_v1(2);
SELECT pg_sleep(6); COMMIT;`);
  await new Promise(r => setTimeout(r, 2500));
  stage('concurrency insert z (committed while A holds locks)', `INSERT INTO awt_test.conc VALUES ('z', awt_test.make_event(903)); SELECT 'z inserted';`);
  const t0 = Date.now();
  const bOut = stage('concurrency session B (claim limit 20, concurrent)', `SET ROLE service_role;
SELECT 'B '||coalesce(string_agg(delivery_id::text||':'||attempts, ',' ORDER BY delivery_id),'') FROM public.claim_admin_whatsapp_deliveries_v1(20);`);
  const bMs = Date.now() - t0;
  const aCode = await aDone;
  log += aOut + aErr + `A exit=${aCode}; B elapsed_ms=${bMs}\n`; save();
  if (aCode !== 0) throw Error('session A failed: ' + aErr);
  const conc = Object.fromEntries(sql(db, `SELECT name||'='||id FROM awt_test.conc;`).trim().split('\n').map(l => l.split('=')));
  const aIds = (aOut.match(/^A (.*)$/m) || [])[1] || '';
  const bIds = (bOut.match(/^B (.*)$/m) || [])[1] || '';
  const expectA = [conc.x + ':1', conc.y + ':2'].sort().join(',');
  if (aIds !== expectA) throw Error(`A claimed ${aIds}, expected ${expectA}`);
  if (bIds !== conc.z + ':1') throw Error(`B claimed ${bIds}, expected only z`);
  if (bMs > 5000) throw Error('B blocked on A locks: ' + bMs + 'ms');
  const final = stage('concurrency final state', `SELECT string_agg(c.name||':'||d.status||':'||d.attempts, ',' ORDER BY c.name) FROM awt_test.conc c JOIN public.admin_whatsapp_deliveries d ON d.outbox_event_id=c.id;`).trim();
  if (final !== 'x:processing:1,y:processing:2,z:processing:1') throw Error('final state ' + final);
  log += 'PASS: SKIP LOCKED two sessions, no double claim, B non-blocking\n';
}
concurrency().then(() => { log += '\nALL STAGES PASSED (database left in place; never dropped)\n'; save(); console.log('ADMIN_WA_LOCAL_ALL_OK ' + evidence); })
  .catch(e => { log += '\nFAIL ' + e.message + '\n'; save(); console.error(e.message); process.exitCode = 1; });
