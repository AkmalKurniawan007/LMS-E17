'use strict';
// LOCAL DUMMY ONLY harness for list_midtrans_reconcile_candidates_v3 draft (closure Task 2D.1).
// Never reads connection URLs, .env or credentials. Usage: node supabase/drafts/midtrans-closure/run-local-candidates.cjs --local-dummy-only
// Creates a fresh DB e17_midtrans_closure_<ts>; never drops/reuses databases.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const ID = 'bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab';
const IMAGE = '140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4';
if (process.argv.slice(2).join(' ') !== '--local-dummy-only') throw Error('explicit --local-dummy-only required');
const env = { PATH: process.env.PATH, HOME: process.env.HOME, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR };
const here = __dirname;
const gw = path.resolve(here, '../midtrans-gateway');
const evidenceDir = path.resolve(here, '../../../.superpowers/sdd/2026-11-20-midtrans-closure');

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
const evidence = path.join(evidenceDir, 'task2d1-local-' + db + '.txt');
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
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
try {
  console.log(`Fresh target ${db}; evidence ${evidence}`);
  sql('postgres', `CREATE DATABASE ${db} TEMPLATE template0; COMMENT ON DATABASE ${db} IS 'midtrans-closure-local-dummy';`);
  // Gateway fixture line-2 guard pins midtrans-checkout DB names; swap guard in memory only (file untouched).
  const fixtureLines = read(gw, 'local-fixture.sql').split('\n');
  if (!fixtureLines[1].includes('e17_midtrans_checkout_') || !fixtureLines[1].includes('fresh marked local target required')) throw Error('fixture guard shape changed');
  fixtureLines[1] = `DO $$ BEGIN IF current_database() !~ '^e17_midtrans_closure_[a-z0-9_]+$' OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-closure-local-dummy' THEN RAISE EXCEPTION 'fresh marked local target required'; END IF; END $$;`;
  stage('fixture (midtrans-gateway/local-fixture.sql, schema only)', fixtureLines.join('\n'));
  stage('apply midtrans-gateway 00..04 (one owner transaction)', 'BEGIN;\n' + ['00_preflight.sql', '01_schema.sql', '02_checkout.sql', '03_settlement.sql', '04_lifecycle.sql'].map(f => read(gw, f)).join('\n') + '\nCOMMIT;');
  stage('dummy seeds (midtrans-gateway/local-checkout-tests.sql)', read(gw, 'local-checkout-tests.sql'));
  stage('closure helpers', read(here, 'local-helpers.sql'));
  const close = read(here, '01_close_midtrans_invoice_v3.sql');
  log += `\nclosure=01_close_midtrans_invoice_v3.sql sha256=${sha(close)}\n`; save();
  stage('apply existing 01_close_midtrans_invoice_v3.sql (unchanged)', close);
  const testSql = 'BEGIN;\n' + read(here, 'local-test-candidates.sql') + '\nROLLBACK;';
  stage('RED: candidates test before candidate SQL', testSql, { expectFail: /list_midtrans_reconcile_candidates_v3/ });
  const migration = read(here, '02_list_midtrans_reconcile_candidates_v3.sql');
  log += `\nmigration=02_list_midtrans_reconcile_candidates_v3.sql sha256=${sha(migration)}\n`; save();
  const aclBefore = sql(db, `SELECT md5(string_agg(c.relname||':'||COALESCE(c.relacl::text,''),'|' ORDER BY c.relname)) FROM pg_class c WHERE c.relnamespace='public'::regnamespace;`).trim();
  const fnBefore = sql(db, `SELECT md5(string_agg(p.oid::regprocedure::text||':'||COALESCE(p.proacl::text,'')||':'||md5(p.prosrc),'|' ORDER BY p.oid::regprocedure::text)) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace;`).trim();
  stage('hostile default privileges', `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;`);
  stage('apply 02_list_midtrans_reconcile_candidates_v3.sql', migration);
  stage('restore default privileges', `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon,authenticated,service_role;`);
  stage('re-apply is rejected atomically', migration, { expectFail: /already exists/ });
  const aclAfter = sql(db, `SELECT md5(string_agg(c.relname||':'||COALESCE(c.relacl::text,''),'|' ORDER BY c.relname)) FROM pg_class c WHERE c.relnamespace='public'::regnamespace;`).trim();
  const fnAfter = sql(db, `SELECT md5(string_agg(p.oid::regprocedure::text||':'||COALESCE(p.proacl::text,'')||':'||md5(p.prosrc),'|' ORDER BY p.oid::regprocedure::text)) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.oid<>'public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint)'::regprocedure;`).trim();
  log += `\nrelation ACL/catalog md5 before=${aclBefore} after=${aclAfter}\nother public function src+ACL md5 before=${fnBefore} after=${fnAfter}\n`; save();
  if (aclBefore !== aclAfter) throw Error('relation set/ACL changed by migration');
  if (fnBefore !== fnAfter) throw Error('existing function source/ACL changed by migration');
  const out = stage('GREEN: candidates test after candidate SQL (rolled back)', testSql);
  if (!out.includes('CANDIDATES_LOCAL_TEST_OK')) throw Error('missing CANDIDATES_LOCAL_TEST_OK');
  const passes = (log.split('=== GREEN')[1].match(/PASS: /g) || []).length;
  log += `\nGREEN PASS notices=${passes}\nALL STAGES PASSED (database left in place; never dropped)\n`; save();
  console.log('CANDIDATES_LOCAL_ALL_OK passes=' + passes + ' ' + evidence);
} catch (e) { log += '\nFAIL ' + e.message + '\n'; save(); console.error(e.message); process.exitCode = 1; }
