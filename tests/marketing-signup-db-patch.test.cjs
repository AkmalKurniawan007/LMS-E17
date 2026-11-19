// Offline source contracts ONLY. These do not execute PostgreSQL, RLS or concurrency.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const migration = read('supabase/migrations/20261104090000_marketing_signup_profile_security.sql');
const preflight = read('docs/audit/sql/marketing_signup_profile_preflight.sql');
const verify = read('docs/audit/sql/marketing_signup_profile_verify.sql');
const fixture = read('tests/sql/marketing_signup_profile_regression.sql');
const runbook = read('docs/audit/MARKETING_SIGNUP_DB_PATCH.md');
const executable = (s) => s.replace(/--[^\n]*/g, '');
const section = (s, name) => {
  const start = `-- E17_${name}_BEGIN`;
  const end = `-- E17_${name}_END`;
  assert.ok(s.includes(start) && s.includes(end), `${name}: required executable shared block missing`);
  return s.slice(s.indexOf(start) + start.length, s.indexOf(end)).trim();
};
const manifest = (s) => {
  const match = s.match(/\$e17_manifest\$([\s\S]*?)\$e17_manifest\$::jsonb/);
  assert.ok(match, 'expected-vs-actual manifest missing');
  return JSON.parse(match[1]);
};
const body = (name) => {
  const match = migration.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(\\)[\\s\\S]*?AS \\$function\\$([\\s\\S]*?)\\$function\\$;`));
  assert.ok(match, `${name}: function body absent`);
  return match[1];
};
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');

test('one identical catalog collector/comparator is used internally, externally and after patch', () => {
  const common = section(migration, 'CATALOG_CONTRACT');
  assert.equal(section(preflight, 'CATALOG_CONTRACT'), common);
  assert.equal(section(verify, 'CATALOG_CONTRACT'), common);
  assert.match(common, /FULL OUTER JOIN/);
  assert.match(common, /IS NOT DISTINCT FROM/);
  assert.match(common, /actual_value\s*-\s*'source_hash'/);
  assert.match(common, /source_hashes.*\?/s);
});

test('manifest binds all expected objects, complete columns and policy predicates, not counts', () => {
  const m = manifest(migration);
  assert.equal(Object.keys(m).length, 33); // PG major + enum + 7 funcs + 2 tables + 2 column sets + 8 constraints + 4 triggers + 8 policies
  assert.equal(Object.keys(m).filter(k => k.startsWith('function:')).length, 7);
  assert.equal(Object.keys(m).filter(k => k.startsWith('constraint:')).length, 8);
  assert.equal(Object.keys(m).filter(k => k.startsWith('policy:')).length, 8);
  assert.equal(m['columns:public.users'].length, 14);
  assert.equal(m['columns:public.marketing_leads'].length, 13);
  for (const [key, value] of Object.entries(m)) {
    if (key.startsWith('function:')) {
      for (const field of ['return_schema','return_type','owner','language','config','acl','effective_execute','kind','strict','leakproof','parallel','arg_count','arg_defaults','returns_set','security_definer','volatility','source_hashes']) {
        assert.ok(Object.hasOwn(value, field), `${key}.${field} absent`);
      }
    }
    if (key.startsWith('policy:')) {
      for (const field of ['command','roles','permissive','using','check']) assert.ok(Object.hasOwn(value, field), `${key}.${field} absent`);
    }
    if (key.startsWith('columns:')) for (const c of value) {
      for (const field of ['number','name','type_schema','type','typmod','not_null','default','identity','generated','acl']) assert.ok(Object.hasOwn(c, field), `${key}.${c.name}.${field} absent`);
    }
  }
});

test('collector observes every preserved field and includes unexpected objects/overloads', () => {
  const c = section(migration, 'CATALOG_CONTRACT');
  for (const token of ['aclexplode','acldefault','proacl','relacl','attacl','prorettype','pronargdefaults','proconfig','tgattr','tgargs','tgqual','pg_get_constraintdef','convalidated','confdeltype','pg_get_expr','polwithcheck','polqual']) assert.ok(c.includes(token), `collector missing ${token}`);
  assert.match(c, /NOT t\.tgisinternal/);
  assert.doesNotMatch(c, /tgname\s+IN|conname\s+IN|polname\s+IN/);
  assert.doesNotMatch(c, /pronargs\s*=\s*0/); // wrong signatures must be observed, not filtered out
});

test('preflight manifest exactly matches internal baseline', () => assert.deepEqual(manifest(preflight), manifest(migration)));

test('postconditions change ONLY role default and four intended function source/config/ACL contracts', () => {
  const before = manifest(migration), after = manifest(verify);
  const changed = Object.keys(before).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  assert.deepEqual(changed.sort(), ['columns:public.users','function:public.ensure_marketing_profile()','function:public.guard_users_role()','function:public.handle_marketing_signup()','function:public.handle_new_user()'].sort());
  const a = structuredClone(after['columns:public.users']);
  a.find(c => c.name === 'role').default = before['columns:public.users'].find(c => c.name === 'role').default;
  assert.deepEqual(a, before['columns:public.users']);
});

for (const name of ['handle_new_user','guard_users_role','handle_marketing_signup','ensure_marketing_profile']) test(`${name}: postcondition digests are bound to THIS body/function, LF and CRLF`, () => {
  const hashes = manifest(verify)[`function:public.${name}()`].source_hashes;
  assert.deepEqual(hashes, [md5(body(name)), md5(body(name).replace(/\n/g, '\r\n'))]);
  assert.match(migration.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(\\)[\\s\\S]*?AS \\$function\\$`))[0], /SECURITY DEFINER[\s\S]*SET search_path = ''/);
});

test('diagnostics are catalog-only read-only transactions with deliberate stable introspection path', () => {
  for (const s of [preflight, verify]) {
    assert.match(s, /BEGIN READ ONLY;/);
    assert.match(s, /SET LOCAL search_path = pg_catalog, public;/);
    assert.match(s, /ROLLBACK;/);
    assert.doesNotMatch(executable(s), /\b(?:INSERT INTO|UPDATE public\.|DELETE FROM|CREATE |ALTER |DROP |TRUNCATE )/i);
    assert.doesNotMatch(executable(s), /FROM\s+(?:auth\.users|public\.(?:users|marketing_leads))\b/);
  }
});

test('migration fails before DDL and does not mutate historical data or preserved policies', () => {
  assert.match(migration, /BEGIN;/);
  assert.match(migration, /lock_timeout = '5s'/);
  assert.match(migration, /statement_timeout = '15s'/);
  assert.ok(migration.indexOf('RAISE EXCEPTION') < migration.indexOf('ALTER TABLE public.users'));
  assert.match(migration, /ALTER TABLE public.users ALTER COLUMN role DROP DEFAULT;/);
  assert.doesNotMatch(executable(migration), /(?:UPDATE public\.users SET|DELETE FROM|CREATE POLICY|ALTER POLICY|DROP POLICY|DISABLE TRIGGER)/i);
  assert.match(migration, /COMMIT;/);
});

test('signup bodies never cast or trust metadata role; CRM conflicts change only activity', () => {
  for (const name of ['handle_new_user','handle_marketing_signup','ensure_marketing_profile']) {
    assert.doesNotMatch(body(name), /(?:raw_user_meta_data|user_metadata)\s*->>\s*'role'/);
    assert.match(body(name), /ON CONFLICT \(id\) DO NOTHING/);
  }
  for (const name of ['handle_marketing_signup','ensure_marketing_profile']) {
    assert.match(body(name), /'web_register'/);
    assert.match(body(name), /ON CONFLICT \(email\) DO UPDATE SET\s+last_activity = now\(\);/);
  }
  assert.match(body('guard_users_role'), /current_setting\('role', true\)/);
  assert.match(body('guard_users_role'), /NEW.role IS DISTINCT FROM OLD.role/);
  assert.match(body('guard_users_role'), /public.app_is_admin\(\)/);
  assert.match(body('ensure_marketing_profile'), /auth.uid\(\)/);
  assert.match(body('ensure_marketing_profile'), /ERRCODE = '42501'/);
});

// Focused source guard for F8. This is NOT a PL/pgSQL compiler/engine test.
test('matrix CASE is parenthesized so its THEN cannot terminate the PL/pgSQL IF condition', () => {
  const code = executable(fixture);
  assert.doesNotMatch(code, /IF\s+lead_count\s+IS DISTINCT FROM\s+CASE\b/i);
  assert.match(code, /IF\s+lead_count\s+IS DISTINCT FROM\s+\(CASE\b[\s\S]*?\bEND\)\s+THEN/);
});

test('isolated fixture never self-enables its opt-in and guards before all inserts', () => {
  const code = executable(fixture);
  assert.doesNotMatch(code, /SET\s+(?:LOCAL\s+)?["']?app\.test_environment["']?\s*=/i);
  assert.ok(code.indexOf("current_setting('app.test_environment'") < code.indexOf('INSERT INTO auth.users'));
  assert.match(code, /current_user IS DISTINCT FROM 'postgres'/);
  assert.match(code, /BEGIN;/);
  assert.match(code.trimEnd(), /ROLLBACK;$/);
});

test('JWT expressions use set_config, not invalid SET expression syntax; no DO savepoints', () => {
  const code = executable(fixture);
  assert.doesNotMatch(code, /SET LOCAL "request.jwt.claims"\s*=\s*jsonb_build_object/i);
  assert.doesNotMatch(code, /\bSAVEPOINT\b|ROLLBACK TO/i);
  assert.match(code, /PERFORM set_config\('request.jwt.claims', jsonb_build_object/);
});

test('each named RPC/role mutation case asserts real invoker role and identity', () => {
  for (const name of ['anon_acl','missing_uid','missing_auth','buyer_repair','canonical_admin','canonical_siswa','canonical_mentor','buyer_insert','buyer_update','siswa_update','mentor_update','admin_promotion','service_promotion']) {
    const s = section(fixture, `CASE_${name}`);
    assert.match(s, /current_user IS DISTINCT FROM/);
    assert.match(s, /current_setting\('role', true\) IS DISTINCT FROM/);
    assert.match(s, /auth.uid\(\) IS DISTINCT FROM|auth.uid\(\) IS NOT NULL/);
    assert.match(s, /RESET ROLE;/);
  }
});

for (const role of ['admin','siswa','mentor']) test(`${role} repair is repeated and preserves full canonical profile and no CRM lead`, () => {
  const s = section(fixture, `CASE_canonical_${role}`);
  assert.equal((s.match(/public.ensure_marketing_profile\(\)/g) || []).length, 2);
  for (const field of ['email','full_name','avatar_url']) assert.ok(s.includes(field));
  assert.match(s, /IS DISTINCT FROM/);
  assert.match(s, /public.marketing_leads/);
  assert.match(s, /ROW_COUNT/);
});

test('converted lead uses exact row before/after including non-null advanced activity', () => {
  const s = section(fixture, 'CASE_converted_lead');
  assert.match(s, /INTO STRICT/);
  assert.match(s, /after_lead\.last_activity IS NULL/);
  assert.match(s, /after_lead\.last_activity <= before_lead\.last_activity/);
  for (const field of ['id','email','full_name','source','status','notes','converted_user_id','converted_at']) assert.match(s, new RegExp(`after_lead\\.${field} IS DISTINCT FROM before_lead\\.${field}`));
});

test('atomicity catches only the intended CRM CHECK failpoint and verifies matching identity/lead', () => {
  const s = section(fixture, 'CASE_atomicity');
  assert.match(s, /EXCEPTION WHEN check_violation/);
  assert.match(s, /constraint_name IS DISTINCT FROM 'e17_rehearsal_failpoint'/);
  assert.doesNotMatch(s, /WHEN OTHERS/);
  assert.match(s, /'signup_source', 'marketing'/);
  assert.match(s, /WHERE id = failed_id/);
  assert.match(s, /after_lead IS DISTINCT FROM before_lead/);
  assert.match(s, /pg_temp\.users/);
});

test('hostile path test creates real shadow objects and checks they remain unused', () => {
  const s = section(fixture, 'CASE_hostile_path');
  assert.match(s, /CREATE TEMP TABLE users/);
  assert.match(s, /CREATE TEMP TABLE marketing_leads/);
  assert.match(s, /pg_temp, public/);
  assert.match(s, /public.ensure_marketing_profile\(\)/);
  assert.match(s, /pg_temp\.users/);
  assert.match(s, /pg_temp\.marketing_leads/);
});

test('runbook gates real target, external opt-in, compatible unpatched baseline, recovery and pinned concurrency', () => {
  for (const phrase of ['qkvjkcakxwiwmevgrgku','NOT APPLIED','NOT RUN','PostgreSQL 17','app.test_environment','ON_ERROR_STOP','pg_restore','psql','ensure_marketing_profile','ROLLBACK','PASS','INFO']) assert.ok(runbook.includes(phrase), `handoff missing ${phrase}`);
  assert.match(runbook, /baseline/i);
  assert.match(runbook, /SMTP|outbound/i);
  assert.match(runbook, /pool/i);
  assert.doesNotMatch(executable(fixture), /COMMIT;/);
});
