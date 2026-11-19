'use strict';
// Pure offline lexical/structural regression guards. NOT a PostgreSQL parser,
// AST, SQL sandbox, engine validation, privilege simulation or runtime proof.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const PATHS = {
  pre: 'docs/audit/ENROLLMENT_TIER_PREFLIGHT_DB_A6.sql',
  five: 'supabase/migrations/20261019000005_enrollment_mutation_security.sql',
  six: 'supabase/migrations/20261019000006_explicit_enrollment_tier.sql',
  v5: 'docs/audit/verify_enrollment_mutation_security.sql',
  v6: 'docs/audit/verify_explicit_enrollment_tier.sql'
};
function artifacts() { return Object.fromEntries(Object.entries(PATHS).map(([k, p]) => [k, fs.readFileSync(path.join(ROOT, p), 'utf8')])); }

// Keep literal contents and quoted identifier case. Comments are removed only
// outside strings. Nested block comments, E strings and dollar bodies are bounded
// lexical tokens, never evaluated. Unexpected punctuation/unterminated input fails.
function sqlTokens(text) {
  const out = []; let i = 0;
  const put = (kind, value) => out.push({ kind, value });
  while (i < text.length) {
    if (/\s/.test(text[i])) { i++; continue; }
    if (text.startsWith('--', i)) { const e = text.indexOf('\n', i + 2); i = e < 0 ? text.length : e + 1; continue; }
    if (text.startsWith('/*', i)) {
      let depth = 1; i += 2;
      while (i < text.length && depth) {
        if (text.startsWith('/*', i)) { depth++; i += 2; }
        else if (text.startsWith('*/', i)) { depth--; i += 2; } else i++;
      }
      assert.equal(depth, 0, 'unterminated comment'); continue;
    }
    const escape = /^[eE]'/.test(text.slice(i));
    if (escape || text[i] === "'" || text[i] === '"') {
      if (escape) i++;
      const quote = text[i++]; let value = ''; let closed = false;
      while (i < text.length) {
        if (escape && text[i] === '\\') { assert.ok(i + 1 < text.length); value += text.slice(i, i + 2); i += 2; }
        else if (text[i] === quote) {
          if (text[i + 1] === quote) { value += quote; i += 2; }
          else { i++; closed = true; break; }
        } else value += text[i++];
      }
      assert.ok(closed, 'unterminated quote');
      put(quote === '"' ? 'quoted' : escape ? 'escape' : 'string', value); continue;
    }
    const dollar = text.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
    if (dollar) {
      const end = text.indexOf(dollar[0], i + dollar[0].length);
      assert.ok(end >= 0, 'unterminated dollar body');
      put('body', text.slice(i + dollar[0].length, end)); i = end + dollar[0].length; continue;
    }
    const id = text.slice(i).match(/^[A-Za-z_][A-Za-z0-9_$]*/);
    if (id) { put('id', id[0].toLowerCase()); i += id[0].length; continue; }
    const number = text.slice(i).match(/^\d+/);
    if (number) { put('number', number[0]); i += number[0].length; continue; }
    const op = ['->>', '::', ':=', '!=', '<>', '<=', '>=', '->', '||', '@>', '<@'].find(s => text.startsWith(s, i));
    if (op) { put('punct', op); i += op.length; continue; }
    assert.ok('(),.[];=<>+-*/%'.includes(text[i]), `unsupported token at ${i}`);
    put('punct', text[i++]);
  }
  return out;
}
const key = t => `${t.kind}:${t.value}`;
const ident = t => t && ['id', 'quoted'].includes(t.kind);
const is = (t, v) => t && t.value === v && (t.kind === 'id' || t.kind === 'punct');
const keys = ts => ts.map(key);
function exact(actual, expected, label) { assert.deepEqual(keys(actual), keys(sqlTokens(expected)), label); }
function find(ts, expected) {
  const want = keys(sqlTokens(expected)), got = keys(ts);
  return got.findIndex((_, i) => want.every((v, j) => got[i + j] === v));
}
function contains(ts, expected, label) { assert.ok(find(ts, expected) >= 0, label || expected); }
function closeAt(ts, start) {
  assert.ok(is(ts[start], '(')); let depth = 0;
  for (let i = start; i < ts.length; i++) {
    if (is(ts[i], '(')) depth++;
    if (is(ts[i], ')') && --depth === 0) return i;
    // Non-closing tokens must not decrement depth.
    if (!is(ts[i], ')')) { /* depth unchanged */ }
  }
  throw new Error('unclosed parenthesis');
}
function queryStructure(sql) {
  const ts = sqlTokens(sql); let pos = 0;
  const stack = [];
  for (const t of ts) {
    if (is(t,'(') || is(t,'[')) stack.push(t.value);
    if (is(t,')') || is(t,']')) assert.equal(stack.pop(), t.value === ')' ? '(' : '[', 'balanced delimiters');
  }
  assert.equal(stack.length,0,'balanced delimiters');
  assert.ok(is(ts[pos++], 'with')); if (is(ts[pos], 'recursive')) pos++;
  const ctes = new Map();
  while (true) {
    assert.ok(ts[pos]?.kind === 'id', 'CTE name required'); const name = ts[pos++].value;
    assert.ok(!ctes.has(name), `duplicate CTE ${name}`);
    let columns = [];
    if (is(ts[pos], '(')) { const end = closeAt(ts, pos); columns = ts.slice(pos + 1, end); pos = end + 1; }
    assert.ok(is(ts[pos++], 'as')); assert.ok(is(ts[pos], '('));
    const end = closeAt(ts, pos); ctes.set(name, { body: ts.slice(pos + 1, end), columns }); pos = end + 1;
    if (!is(ts[pos], ',')) break; pos++;
  }
  const final = ts.slice(pos);
  assert.ok(is(final[0], 'select')); assert.ok(is(final.at(-1), ';'));
  assert.equal(ts.filter(t => is(t, ';')).length, 1, 'one WITH/SELECT only');
  return { ts, ctes, final };
}
const cte = (q, n) => { assert.ok(q.ctes.has(n), `missing CTE ${n}`); return q.ctes.get(n).body; };
function suffix(ts, clause) { const i = find(ts, clause); assert.ok(i >= 0, 'missing clause ' + clause); return ts.slice(i); }

// Independently reviewed critical contracts, not a hash or copy of the whole
// current artifact. Formatting/comments may vary; critical SQL token structure may not.
const CORE = `SELECT p.oid AS proc_oid FROM pg_catalog.pg_proc p
 JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 JOIN pg_catalog.pg_language l ON l.oid = p.prolang
 WHERE p.oid < 16384 AND n.nspname = 'pg_catalog' AND l.lanname IN ('internal','c')`;
const TYPE_FROM = `FROM pg_catalog.pg_type t
 JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
 LEFT JOIN trusted_core_procs tcp_out ON tcp_out.proc_oid = t.typoutput
 LEFT JOIN trusted_core_procs tcp_mod ON tcp_mod.proc_oid = t.typmodout
 WHERE tcp_out.proc_oid IS NULL OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)`;
const DIAG_TYPE = `SELECT t.oid AS type_oid FROM pg_catalog.pg_type t
 LEFT JOIN trusted_core_procs tcp_out ON tcp_out.proc_oid = t.typoutput
 LEFT JOIN trusted_core_procs tcp_mod ON tcp_mod.proc_oid = t.typmodout
 WHERE tcp_out.proc_oid IS NULL OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)`;
const CORE_DEPARSE = `'pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)'`;
const ROUTINE_FROM = `FROM target_routines_spec spec LEFT JOIN pg_catalog.pg_proc p
 ON p.proname = spec.target_name
 AND p.pronamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = spec.target_schema)
 AND p.oid = pg_catalog.to_regprocedure(spec.target_signature)
 AND p.pronargs = pg_catalog.jsonb_array_length(spec.target_arg_types)
 AND COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name',at.typname,'schema',at_ns.nspname) ORDER BY u.ord)
 FROM pg_catalog.unnest(p.proargtypes::oid[]) WITH ORDINALITY AS u(type_oid,ord)
 JOIN pg_catalog.pg_type at ON at.oid = u.type_oid
 JOIN pg_catalog.pg_namespace at_ns ON at_ns.oid = at.typnamespace),'[]'::jsonb) = spec.target_arg_types
 LEFT JOIN pg_catalog.pg_language l ON l.oid = p.prolang
 LEFT JOIN pg_catalog.pg_type rt ON rt.oid = p.prorettype
 LEFT JOIN pg_catalog.pg_namespace rtn ON rtn.oid = rt.typnamespace
 LEFT JOIN pg_catalog.pg_roles r ON r.oid = p.proowner`;
const CONFIG = `SELECT pg_catalog.jsonb_agg(cfg ORDER BY cfg) FROM pg_catalog.unnest(p.proconfig) AS cfg WHERE cfg LIKE 'search_path=%'`;
// Visibility changes spelling, not policy semantics; never normalize arbitrary deparsed text.
const ADMIN_EXPRESSION = `CASE WHEN pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_admin()'))
 THEN '((auth.uid() IS NOT NULL) AND app_is_admin())' ELSE '((auth.uid() IS NOT NULL) AND public.app_is_admin())' END`;
const MEMBER_EXPRESSION = `CASE WHEN pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_lms_member()'))
 THEN 'app_is_lms_member()' ELSE 'public.app_is_lms_member()' END`;
const POLICY_VALUES = `VALUES
 ('enrollments_admin_insert','a',NULL::text,${ADMIN_EXPRESSION}),
 ('enrollments_admin_update','w',${ADMIN_EXPRESSION},${ADMIN_EXPRESSION}),
 ('enrollments_admin_delete','d',${ADMIN_EXPRESSION},NULL::text),
 ('Allow select for authenticated users','r',${MEMBER_EXPRESSION},NULL::text)`;
const CONSTRAINT_TARGETS = `VALUES
 ('enrollments','enrollments_pkey','p'),('enrollments','enrollments_user_id_fkey','f'),
 ('enrollments','enrollments_batch_id_fkey','f'),('enrollments','enrollments_checkout_order_id_fkey','f'),
 ('enrollments','enrollments_user_batch_unique','u'),('enrollments','enrollments_enrollment_source_check','c'),
 ('enrollments','enrollments_verified_tier_check','c'),('audit_logs','audit_logs_pkey','p'),('audit_logs','audit_logs_user_id_fkey','f')`;
const POLICY_VERIFY = `SELECT gate.preflight_passed
 AND (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid = to_regclass('public.enrollments')) = 4
 AND NOT EXISTS (SELECT 1 FROM expected_policies e LEFT JOIN pg_catalog.pg_policy pol
 ON pol.polrelid = to_regclass('public.enrollments') AND pol.polname = e.policy_name
 WHERE (pol.oid IS NOT NULL AND pol.polcmd::text = e.command
 AND pol.polroles = ARRAY[to_regrole('authenticated')::oid] AND pol.polpermissive
 AND (CASE WHEN gate.preflight_passed AND pol.oid IS NOT NULL THEN pg_catalog.pg_get_expr(pol.polqual,pol.polrelid) ELSE NULL END) IS NOT DISTINCT FROM e.using_expression
 AND (CASE WHEN gate.preflight_passed AND pol.oid IS NOT NULL THEN pg_catalog.pg_get_expr(pol.polwithcheck,pol.polrelid) ELSE NULL END) IS NOT DISTINCT FROM e.check_expression
 ) IS NOT TRUE) AS policies_valid FROM type_safety_gate gate`;
const MEMBERSHIPS = `SELECT r.oid AS root_oid,r.oid AS role_oid,ARRAY[r.oid] AS path,0 AS depth
 FROM target_roles_spec spec JOIN pg_catalog.pg_roles r ON r.rolname = spec.target_role
 UNION ALL SELECT rm.root_oid,m.roleid,rm.path || m.roleid,rm.depth + 1
 FROM recursive_memberships rm JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid
 WHERE rm.depth < 10 AND NOT (m.roleid = ANY(rm.path))`;
const MEMBER_STATUS = `SELECT 10 AS depth_limit,
 EXISTS (SELECT 1 FROM recursive_memberships rm JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid WHERE rm.depth = 10 AND NOT (m.roleid = ANY(rm.path))) AS traversal_truncated,
 EXISTS (SELECT 1 FROM recursive_memberships rm JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid WHERE m.roleid = ANY(rm.path)) AS cycle_encountered,
 'RAW_RELEVANT_EDGES_NOT_EFFECTIVE_AUTHORIZATION'::text AS interpretation`;
const MEMBER_EDGES = `SELECT DISTINCT pr.rolname AS parent_role_name,mr.rolname AS member_role_name,gr.rolname AS grantor_role_name,
 m.admin_option AS edge_admin_option,m.inherit_option AS edge_inherit_option,m.set_option AS edge_set_option
 FROM recursive_memberships rm JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid
 JOIN pg_catalog.pg_roles pr ON pr.oid = m.roleid JOIN pg_catalog.pg_roles mr ON mr.oid = m.member
 LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = m.grantor`;
const PREFLIGHT_CTES = 'trusted_core_procs untrusted_types type_safety_gate meta_info target_tables_spec tables_metadata columns_metadata constraints_metadata expected_constraints_metadata indexes_metadata policies_metadata target_routines_spec routines_metadata target_triggers_spec expected_triggers_metadata full_trigger_inventory target_roles_spec roles_metadata recursive_memberships membership_status memberships_metadata ancestor_roles_metadata schemas_metadata actual_acls privileges_metadata'.split(' ');
const BUILTINS = new Set('aclexplode acldefault cardinality clock_timestamp coalesce count current_database current_setting has_column_privilege has_function_privilege has_table_privilege has_schema_privilege jsonb_agg jsonb_array_length jsonb_build_object length md5 min pg_get_expr to_jsonb to_regclass to_regprocedure to_regrole unnest any'.split(' '));
const CATALOGS = new Set('pg_proc pg_namespace pg_language pg_type pg_class pg_roles pg_attribute pg_attrdef pg_constraint pg_index pg_policy pg_trigger pg_auth_members pg_default_acl'.split(' '));
const SYNTAX = new Set('and or not in exists case when then else values select join from as array with recursive any coalesce'.split(' '));
function functionsAndSources(q) {
  const ts = q.ts;
  for (let i = 0; i < ts.length; i++) {
    if (ident(ts[i]) && is(ts[i + 1], '(')) {
      const schema = is(ts[i - 1], '.') ? ts[i - 2].value : null;
      if (schema === null && ts[i].kind === 'id' && SYNTAX.has(ts[i].value)) continue;
      if (schema === null && (is(ts[i - 1], 'as') || (q.ctes.has(ts[i].value) && is(ts[i - 1], ',')))) continue;
      assert.equal(schema, 'pg_catalog', 'preflight functions must have explicit core namespace');
      assert.ok(BUILTINS.has(ts[i].value), 'function not allowlisted: ' + ts[i].value);
      if (ts[i].value === 'current_setting') {
        assert.ok(ts[i + 2]?.kind === 'string' && ['server_version','server_version_num','search_path'].includes(ts[i + 2].value) && is(ts[i + 3], ')'), 'only server-version/search_path settings are allowed metadata');
      }
      if (ts[i].value === 'to_jsonb') {
        assert.ok(ident(ts[i + 2]) && is(ts[i + 3], ')'), 'to_jsonb only accepts a direct metadata DTO alias');
        const from = ts.findIndex((t, j) => j > i + 3 && is(t, 'from'));
        assert.ok(from >= 0 && q.ctes.has(ts[from + 1]?.value) && ts[from + 2]?.value === ts[i + 2].value, 'to_jsonb source must be a metadata CTE');
      }
    }
    if (is(ts[i], '::')) {
      let j = i + 1;
      if (ts[j]?.value === 'pg_catalog' && is(ts[j + 1], '.')) j += 2;
      assert.ok(ident(ts[j]) && ['text','int','int4','oid','jsonb','smallint'].includes(ts[j].value), 'cast input type outside bounded core whitelist');
      assert.ok(!is(ts[j + 1], '.'), 'extra type namespace');
    }
    if (!is(ts[i], 'from') && !is(ts[i], 'join')) continue;
    let j = i + 1; if (is(ts[j], 'lateral')) j++;
    if (is(ts[j], '(')) continue;
    assert.ok(ident(ts[j]), 'source identifier required');
    let schema = null, name = ts[j].value;
    if (is(ts[j + 1], '.')) { schema = name; name = ts[j + 2]?.value; j += 2; }
    if (is(ts[j + 1], '(')) {
      assert.ok((schema === null || schema === 'pg_catalog') && ['unnest','aclexplode'].includes(name), 'unapproved table function');
    } else {
      assert.ok(schema === 'pg_catalog' ? CATALOGS.has(name) : schema === null && q.ctes.has(name), 'unapproved catalog/CTE source ' + schema + '.' + name);
      assert.ok(!is(ts[j + 1], '.'), 'extra source qualification');
    }
  }
  // Do not serialize whole catalog rows; preflight DTOs are explicitly built.
  for (const [name, entry] of [...q.ctes, ['<final>', { body: q.final }]]) {
    const body = entry.body;
    if (name !== '<final>') assert.equal(find(body, 'to_jsonb('), -1, 'whole-row serialization only in final metadata assembly: ' + name);
    const aliases = new Set();
    for (let i = 0; i < body.length - 4; i++) {
      if ((is(body[i], 'from') || is(body[i], 'join')) && body[i + 1]?.value === 'pg_catalog' && is(body[i + 2], '.') && CATALOGS.has(body[i + 3]?.value)) {
        aliases.add(body[i + 3].value);
        let j = i + 4; if (is(body[j], 'as')) j++;
        if (ident(body[j]) && !SYNTAX.has(body[j].value) && !['where','on','left','cross','order','union'].includes(body[j].value)) aliases.add(body[j].value);
      }
    }
    for (let i = 1; i < body.length; i++) {
      if (ident(body[i]) && aliases.has(body[i].value) && is(body[i + 1], '.') && is(body[i + 2], '*')) throw new Error('catalog row expansion forbidden');
      if (ident(body[i]) && aliases.has(body[i].value) && !is(body[i + 1], '.') &&
          (is(body[i - 1], '(') || is(body[i - 1], ',') || is(body[i - 1], 'select') || is(body[i - 1], 'then') || is(body[i - 1], 'else'))) {
        throw new Error('whole catalog row expression ' + name + ':' + body[i].value);
      }
    }
  }
}
function reviewedCases(q, expected) {
  const actual = [];
  for (let i = 0; i < q.ts.length; i++) {
    if (!is(q.ts[i], 'case')) continue;
    let depth = 1, end = i + 1;
    for (; end < q.ts.length && depth; end++) { if (is(q.ts[end], 'case')) depth++; if (is(q.ts[end], 'end')) depth--; }
    assert.equal(depth, 0);
    const part = q.ts.slice(i, end);
    if (find(part, 'pg_catalog.pg_get_expr(') >= 0) actual.push(part);
  }
  assert.equal(actual.length, expected.length, 'every deparser CASE must be reviewed');
  actual.forEach((part, i) => exact(part, expected[i], 'direct positive CASE ' + i));
  assert.equal(q.ts.filter(t => t.kind === 'id' && t.value === 'pg_get_expr').length, expected.length, 'no deparser outside CASE');
}
function targetValues(q, name, expected) {
  const body = cte(q, name), start = find(body, 'values'); assert.ok(start >= 0);
  // The VALUES subquery ends at its matching parenthesis (not a comma inside a tuple).
  let end = start, depth = 0;
  for (; end < body.length; end++) {
    if (is(body[end], '(')) depth++;
    if (is(body[end], ')')) { if (depth === 0) break; depth--; }
  }
  exact(body.slice(start, end), expected, name + ' exact target tuples');
}
function validatePreflight(pre) {
  const q = queryStructure(pre); contains(q.ts.slice(0, 2), 'with recursive');
  assert.deepEqual([...q.ctes.keys()], PREFLIGHT_CTES, 'unique bounded CTE set/order');
  for (const entry of q.ctes.values()) assert.equal(entry.columns.length,0,'no hidden CTE column renaming');
  functionsAndSources(q);
  exact(cte(q, 'trusted_core_procs'), CORE, 'core trust WHERE/JOIN envelope');
  exact(suffix(cte(q, 'untrusted_types'), 'from pg_catalog.pg_type'), TYPE_FROM, 'type output/typmod trust');
  const gate = cte(q, 'type_safety_gate');
  exact(gate, `SELECT (NOT EXISTS (SELECT 1 FROM untrusted_types)) AND EXISTS (
    SELECT 1 FROM trusted_core_procs WHERE proc_oid = pg_catalog.to_regprocedure(${CORE_DEPARSE}))
    AND pg_catalog.current_setting('server_version_num')::int >= 170000
    AND pg_catalog.current_setting('server_version_num')::int < 180000 AS preflight_passed,
    COALESCE((SELECT pg_catalog.count(*) FROM untrusted_types),0) AS untrusted_types_count,
    COALESCE((SELECT pg_catalog.count(*) FROM pg_catalog.pg_type),0) AS total_types_checked`, 'complete gate expression');
  targetValues(q, 'target_tables_spec', `VALUES ('public','enrollments'),('public','users'),('public','audit_logs')`);
  exact(cte(q,'tables_metadata'), `SELECT spec.target_schema,spec.target_table,
    CASE WHEN c.oid IS NULL THEN 'ABSENT' WHEN c.relkind <> 'r' THEN 'UNSUPPORTED_RELKIND' ELSE 'PRESENT' END AS status,
    c.oid AS relation_oid,c.relkind::text AS relation_kind,c.relrowsecurity AS row_security_enabled,
    c.relforcerowsecurity AS row_security_forced,c.relpersistence::text AS persistence,r.rolname AS owner_name
    FROM target_tables_spec spec LEFT JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = c.relowner`, 'table missing/kind/owner/binding contract');
  targetValues(q, 'target_routines_spec', `VALUES
    ('public','app_is_admin','public.app_is_admin()','[]'::jsonb),
    ('public','app_is_lms_member','public.app_is_lms_member()','[]'::jsonb),
    ('public','guard_users_role','public.guard_users_role()','[]'::jsonb),
    ('public','guard_enrollment_mutation','public.guard_enrollment_mutation()','[]'::jsonb),
    ('public','guard_enrollment_tier_required','public.guard_enrollment_tier_required()','[]'::jsonb),
    ('public','set_enrollment_tier','public.set_enrollment_tier(uuid,text)','[{"name":"uuid","schema":"pg_catalog"},{"name":"text","schema":"pg_catalog"}]'::jsonb)`);
  targetValues(q, 'target_triggers_spec', `VALUES ('public','users','guard_users_role_trg'),('public','enrollments','guard_enrollment_mutation_trg'),('public','enrollments','guard_enrollment_tier_required_trg')`);
  exact(cte(q, 'expected_constraints_metadata'), `SELECT spec.table_name,spec.constraint_name,spec.expected_kind,
    CASE WHEN c.oid IS NULL THEN 'ABSENT' WHEN c.contype::text <> spec.expected_kind THEN 'UNSUPPORTED_CONSTRAINT_KIND'
      ELSE 'PRESENT' END AS status,c.oid AS constraint_oid,c.contype::text AS actual_kind
    FROM (${CONSTRAINT_TARGETS}) AS spec(table_name,constraint_name,expected_kind)
    LEFT JOIN pg_catalog.pg_constraint c ON c.conrelid = pg_catalog.to_regclass('public.' || spec.table_name)
      AND c.conname = spec.constraint_name`, 'constraint missing/kind/binding contract');
  exact(suffix(cte(q, 'routines_metadata'), 'from target_routines_spec'), ROUTINE_FROM, 'entire routine binding/ordered namespace+type tuple');
  contains(cte(q, 'routines_metadata'), CONFIG, 'search_path-only config filter');
  assert.equal(q.ts.filter(t => ident(t) && t.value === 'proconfig').length, 2, 'config only filtered entries and count');
  for (let i = 0; i < q.ts.length; i++) {
    if (!ident(q.ts[i])) continue;
    const name = q.ts[i].value;
    assert.notEqual(name, 'tgargs', 'no trigger argument vector');
    if (name === 'proconfig') assert.ok(['unnest','cardinality'].includes(q.ts[i - 4]?.value) && is(q.ts[i - 3], '(') && is(q.ts[i + 1], ')'), 'config only filtered unnest or count');
    if (name === 'prosrc') {
      assert.ok(['md5','length'].includes(q.ts[i - 4]?.value) && is(q.ts[i - 3], '(') && is(q.ts[i - 1], '.') && is(q.ts[i + 1], ')'), 'body may only be direct md5/length argument');
    }
    if (name === 'prosqlbody') assert.ok(is(q.ts[i + 1], 'is') && is(q.ts[i + 2], 'not') && is(q.ts[i + 3], 'null'), 'SQL body only presence flag');
    if (['conbin','indexprs','indpred','polqual','polwithcheck'].includes(name)) {
      const presence = is(q.ts[i + 1], 'is') && is(q.ts[i + 2], 'not') && is(q.ts[i + 3], 'null');
      const deparse = q.ts[i - 4]?.value === 'pg_get_expr' && is(q.ts[i - 3], '(') && is(q.ts[i + 1], ',');
      const storedHash = name === 'conbin' && q.ts[i - 4]?.value === 'md5' && is(q.ts[i - 3], '(') && is(q.ts[i + 1], '::') && is(q.ts[i + 2], 'text') && is(q.ts[i + 3], ')');
      assert.ok(presence || deparse || storedHash, 'raw AST field outside reviewed deparser/hash: ' + name);
    }
    if (name === 'adbin' || name === 'tgqual') {
      const hash = q.ts[i - 4]?.value === 'md5' && is(q.ts[i - 3], '(') && is(q.ts[i + 1], '::') && is(q.ts[i + 2], 'text') && is(q.ts[i + 3], ')');
      const presence = is(q.ts[i + 1], 'is') && is(q.ts[i + 2], 'not') && is(q.ts[i + 3], 'null');
      assert.ok(hash || presence, 'raw stored expression forbidden: ' + name);
    }
  }
  reviewedCases(q, [
    `CASE WHEN gate.preflight_passed AND con.conbin IS NOT NULL THEN pg_catalog.pg_get_expr(con.conbin,con.conrelid) ELSE NULL END`,
    `CASE WHEN gate.preflight_passed AND i.indexprs IS NOT NULL THEN pg_catalog.pg_get_expr(i.indexprs,i.indrelid) ELSE NULL END`,
    `CASE WHEN gate.preflight_passed AND i.indpred IS NOT NULL THEN pg_catalog.pg_get_expr(i.indpred,i.indrelid) ELSE NULL END`,
    `CASE WHEN gate.preflight_passed AND pol.polqual IS NOT NULL THEN pg_catalog.pg_get_expr(pol.polqual,pol.polrelid) ELSE NULL END`,
    `CASE WHEN gate.preflight_passed AND pol.polwithcheck IS NOT NULL THEN pg_catalog.pg_get_expr(pol.polwithcheck,pol.polrelid) ELSE NULL END`
  ]);
  exact(cte(q, 'recursive_memberships'), MEMBERSHIPS, 'relevant path traversal');
  exact(cte(q, 'membership_status'), MEMBER_STATUS, 'cycle/depth/truncation reporting');
  exact(cte(q, 'memberships_metadata'), MEMBER_EDGES, 'flags belong to raw edges, not whole paths');
  contains(cte(q, 'privileges_metadata'), `LEFT JOIN pg_catalog.pg_namespace n ON n.oid = da.defaclnamespace JOIN pg_catalog.pg_roles ro ON ro.oid = da.defaclrole WHERE n.nspname = 'public' OR da.defaclnamespace = 0`, 'global and per-schema default ACL');
  contains(cte(q, 'schemas_metadata'), `FROM (VALUES ('public'),('auth'),('pg_catalog')) AS spec(schema_name)`, 'bounded namespace inventory');
  contains(cte(q, 'schemas_metadata'), `pg_catalog.has_schema_privilege(rr.oid,n.oid,'CREATE') ELSE NULL END`, 'CREATE separate from USAGE');
  contains(cte(q, 'schemas_metadata'), `pg_catalog.has_schema_privilege(rr.oid,n.oid,'USAGE') ELSE NULL END`, 'USAGE separate from CREATE');
  for (const value of ['relacl','attacl','proacl']) assert.ok(q.ts.some(t => t.value === value), 'actual ACL missing ' + value);
  for (const value of ['indislive','indisready','indisvalid','indnkeyatts','indnatts','confkey','atttypmod','attgenerated','attidentity']) assert.ok(q.ts.some(t => t.value === value), 'inventory missing ' + value);
  contains(cte(q,'constraints_metadata'), 'con.conindid AS supporting_index_oid');
  contains(cte(q,'constraints_metadata'), 'pg_catalog.md5(con.conbin::text) ELSE NULL END AS stored_expression_hash');
  contains(cte(q,'indexes_metadata'), 'i.indimmediate AS is_immediate,i.indnullsnotdistinct AS nulls_not_distinct');
  contains(cte(q,'routines_metadata'), `p.proretset AS returns_set,p.proleakproof AS is_leakproof,p.proparallel::text AS parallel_safety,
    p.pronargdefaults AS num_default_args,p.proargnames AS argument_names,p.proargmodes AS argument_modes,
    p.proallargtypes AS all_argument_type_oids,pg_catalog.cardinality(p.proconfig) AS config_entry_count`);
  contains(q.final, `'expected_constraints',COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ec) ORDER BY ec.table_name,ec.constraint_name) FROM expected_constraints_metadata ec),'[]'::jsonb)`);
  contains(q.final, 'AS preflight_payload;');
}
function validateDiagnostic(sql, phase) {
  const q = queryStructure(sql);
  assert.deepEqual([...q.ctes.keys()], ['trusted_core_procs','untrusted_types','type_safety_gate','expected_policies','policy_verification','checks']);
  for (const [name, entry] of q.ctes) exact(entry.columns, name === 'expected_policies' ? 'policy_name,command,using_expression,check_expression' : name === 'checks' ? 'metric_name,passed' : '', 'diagnostic CTE columns');
  exact(cte(q, 'trusted_core_procs'), CORE);
  exact(cte(q, 'untrusted_types'), DIAG_TYPE);
  exact(cte(q, 'type_safety_gate'), `SELECT (NOT EXISTS (SELECT 1 FROM untrusted_types)) AND EXISTS (
    SELECT 1 FROM trusted_core_procs WHERE proc_oid = pg_catalog.to_regprocedure(${CORE_DEPARSE}))
    AND pg_catalog.current_setting('server_version_num')::int >= 170000
    AND pg_catalog.current_setting('server_version_num')::int < 180000 AS preflight_passed`);
  exact(cte(q, 'expected_policies'), POLICY_VALUES);
  exact(cte(q, 'policy_verification'), POLICY_VERIFY, 'NULL-safe exact four-policy anti-join');
  const cases = [
    `CASE WHEN gate.preflight_passed AND pol.oid IS NOT NULL THEN pg_catalog.pg_get_expr(pol.polqual,pol.polrelid) ELSE NULL END`,
    `CASE WHEN gate.preflight_passed AND pol.oid IS NOT NULL THEN pg_catalog.pg_get_expr(pol.polwithcheck,pol.polrelid) ELSE NULL END`
  ];
  if (phase === '4B-1') cases.push(`CASE WHEN gate.preflight_passed THEN EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint con WHERE con.conrelid = to_regclass('public.enrollments')
    AND con.conname = 'enrollments_verified_tier_check' AND con.contype = 'c' AND con.convalidated
    AND NOT con.condeferrable AND NOT con.condeferred AND NOT con.connoinherit AND con.conkey = ARRAY[11]::smallint[]
    AND pg_catalog.pg_get_expr(con.conbin,con.conrelid) = '((tier IS NULL) OR (tier = ANY (ARRAY[''expert''::text, ''complete''::text, ''bootcamp''::text])))') ELSE false END`);
  // The constraint CASE surrounds an EXISTS, but is still the direct controlling CASE.
  reviewedCases(q, cases);
  assert.ok(!q.ts.some(t => t.value === 'bool_and'), 'NULL-skipping aggregate forbidden');
  for (let i = 0; i < q.ts.length; i++) {
    if (q.ts[i]?.kind === 'id' && ['has_function_privilege','has_table_privilege','has_column_privilege','has_any_column_privilege'].includes(q.ts[i].value)) {
      assert.ok(is(q.ts[i + 2], 'to_regrole'), 'missing roles must pass nullable OID, not an undefined role name');
    }
  }
  contains(q.ts, `grantee = 0 AND privilege_type = 'EXECUTE'`);
  contains(q.final, `SELECT '${phase}'::text AS phase,metric_name,true AS expected_value,COALESCE(passed,false) AS actual_value,CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status FROM checks ORDER BY metric_name;`);
}
function functions(sql) {
  const ts = sqlTokens(sql), result = new Map();
  for (let i = 0; i < ts.length; i++) {
    if (!is(ts[i], 'create') || !is(ts[i + 1], 'function')) continue;
    assert.equal(ts[i + 2]?.value, 'public'); assert.ok(is(ts[i + 3], '.'));
    const name = ts[i + 4].value; assert.ok(!result.has(name));
    let j = i + 5; while (j < ts.length && ts[j].kind !== 'body') j++;
    assert.ok(j < ts.length); result.set(name, { header: ts.slice(i, j), body: ts[j].value.replace(/\r\n/g, '\n') });
  }
  return result;
}
const md5 = text => crypto.createHash('md5').update(text).digest('hex');
function validateMigrations(five, six) {
  const f = sqlTokens(five), s = sqlTokens(six), ff = functions(five), sf = functions(six);
  assert.deepEqual([...ff.keys()], ['guard_enrollment_mutation']);
  assert.deepEqual([...sf.keys()], ['guard_enrollment_tier_required','set_enrollment_tier']);
  const bodyHashes = { guard_enrollment_mutation: '39feb36cab3f2aba619ff45e0a9554d8', guard_enrollment_tier_required: '7e66d86712299558f0e9a4b66ab34137', set_enrollment_tier: 'bf3dc573603ddd86eee1a548ac247b07' };
  for (const [name, fn] of [...ff, ...sf]) assert.equal(md5(fn.body), bodyHashes[name], 'reviewed body bytes ' + name);
  // Inspect DO bodies lexically, rather than treating dollar bodies as executable JS.
  const code = ts => ts.flatMap(t => t.kind === 'body' ? sqlTokens(t.value) : [t]);
  const fc = code(f), sc = code(s);
  for (const [tokens, label] of [[f,'5'],[s,'6']]) { exact(tokens.slice(0,2), 'BEGIN;'); exact(tokens.slice(-2), 'COMMIT;'); }
  for (const ts of [fc, sc]) {
    contains(ts, `SET LOCAL search_path = pg_catalog;`);
    contains(ts, `'public.app_is_lms_member()'`);
    contains(ts, `'((auth.uid() IS NOT NULL) AND public.app_is_admin())'`);
    assert.ok(!ts.some(t => t.kind === 'string' && ['app_is_lms_member()','((auth.uid() IS NOT NULL) AND app_is_admin())'].includes(t.value)), 'fixed-path migration expectations must qualify public helpers');
    contains(ts, `v_version < 170000 OR v_version >= 180000`);
    contains(ts, `current_user <> 'postgres'`);
    contains(ts, `rolname = 'postgres' AND rolbypassrls AND rolinherit AND NOT rolsuper`);
    contains(ts, `rolname = 'service_role' AND rolbypassrls AND rolinherit AND NOT rolsuper`);
    contains(ts, `has_schema_privilege(current_user,'public','CREATE')`);
    contains(ts, `has_schema_privilege(current_user,'public','USAGE')`);
    contains(ts, `grantee = 0 AND privilege_type = 'EXECUTE'`);
    contains(ts, `p.proconfig = ARRAY[spec.config] AND md5(p.prosrc) = spec.body_hash`);
    contains(ts, `acl.privilege_type = 'EXECUTE' AND acl.grantor = p.proowner AND NOT acl.is_grantable`);
    contains(ts, `p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames IS NULL`);
    const firstDeparse = find(ts, 'pg_catalog.pg_get_expr(');
    assert.ok(find(ts, 't.typoutput') < firstDeparse && find(ts, 't.typmodout') < firstDeparse);
    contains(ts.slice(0, firstDeparse), CORE_DEPARSE, 'core deparser verified before calls');
  }
  const lock5 = find(fc, 'LOCK TABLE public.enrollments IN ACCESS EXCLUSIVE MODE NOWAIT;');
  const user5 = find(fc, 'LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;');
  assert.ok(lock5 > 0 && lock5 < user5 && user5 < find(fc, 'v_col_count <> 10'));
  const audit6 = find(sc, 'LOCK TABLE public.audit_logs IN SHARE ROW EXCLUSIVE MODE NOWAIT;');
  const lock6 = find(sc, 'LOCK TABLE public.enrollments IN ACCESS EXCLUSIVE MODE NOWAIT;');
  const user6 = find(sc, 'LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;');
  assert.ok(audit6 > 0 && audit6 < lock6 && lock6 < user6 && user6 < find(sc, 'v_audit_cols <> 8'));
  contains(sc, String.raw`md5(replace(p.prosrc,E'\r\n',E'\n')) = '39feb36cab3f2aba619ff45e0a9554d8'`, 'matching supplied guard5 prerequisite');
  contains(fc, `md5(ad.adbin::text) = '5c63b238c4469d60a57463becaf8815f'`);
  contains(fc, `c.convalidated AND NOT c.condeferrable AND NOT c.condeferred`);
  contains(fc, `c.confupdtype::text = spec.update_action AND c.confdeltype::text = spec.delete_action`);
  contains(fc, `a.atttypmod = -1 AND a.attnotnull = spec.not_null`);
  contains(sc, `attname = 'entity_id' AND atttypid = 'uuid'::regtype AND attnotnull`);
  contains(sc, `attname = 'id' AND atttypid = 'uuid'::regtype AND attnotnull AND atthasdef`);
  for (const hash of ['900fe66c6d1834ba4e84da55a3222be8','5e1260acb32cdf73ae48e85d861fe128']) {
    contains(fc, `AND r.rolname = 'postgres' AND md5(p.prosrc) = '${hash}'`, 'individual reviewed helper owner');
  }
  const typeGateSix = `IF EXISTS (SELECT 1 FROM pg_catalog.pg_type t
    LEFT JOIN pg_catalog.pg_proc p_out ON p_out.oid = t.typoutput AND p_out.oid < 16384 AND p_out.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language l_out ON l_out.oid = p_out.prolang AND l_out.lanname IN ('internal','c')
    LEFT JOIN pg_catalog.pg_proc p_mod ON p_mod.oid = t.typmodout AND p_mod.oid < 16384 AND p_mod.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language l_mod ON l_mod.oid = p_mod.prolang AND l_mod.lanname IN ('internal','c')
    WHERE (p_out.oid IS NULL OR l_out.oid IS NULL) OR (t.typmodout != 0 AND (p_mod.oid IS NULL OR l_mod.oid IS NULL))) THEN`;
  const typeGate = sqlTokens(typeGateSix);
  assert.equal(sc.filter((_,i) => keys(typeGate).every((v,j) => key(sc[i+j] || {}) === v)).length,2,'independent full type gates in pre/post6');
  contains(sc, `v_pol_count <> 4`);
  contains(sc, `con.contype = 'c' AND con.convalidated`);
  contains(sc, `p.proargtypes[0] = 'pg_catalog.uuid'::regtype AND p.proargtypes[1] = 'pg_catalog.text'::regtype`);
  contains(sc, `OR NOT has_function_privilege('service_role',v_rpc_oid,'EXECUTE')`, 'RPC service rights checked, not assumed from defaults');
  // Reject known OR broadening in guard/baseline predicates, not merely a literal label.
  for (const ts of [fc,sc]) {
    assert.equal(find(ts, 'OR (1 = 1)'), -1);
    assert.equal(find(ts, `OR (p.prokind = 'f')`), -1);
    assert.equal(find(ts, 'md5(ad.adbin::text) IS NOT NULL'), -1);
  }
}
function validateDiagnosticBodies(sql, supplied) {
  const q = queryStructure(sql), checks = cte(q,'checks');
  const segments = []; let start = 0, depth = 0;
  for (let i = 0; i < checks.length; i++) {
    if (is(checks[i],'(')) depth++;
    if (is(checks[i],')')) depth--;
    if (depth === 0 && is(checks[i],'union') && is(checks[i+1],'all')) { segments.push(checks.slice(start,i)); start = i + 2; }
  }
  segments.push(checks.slice(start));
  assert.equal(segments.length,10,'ten independent diagnostic metrics');
  assert.equal(new Set(segments.map(s => s[1]?.value)).size,10,'unique metric names');
  for (const [name, fn] of functions(supplied)) {
    const signature = name === 'set_enrollment_tier' ? 'public.set_enrollment_tier(uuid,text)' : `public.${name}()`;
    const metric = segments.find(s => find(s,`WHERE p.oid = to_regprocedure('${signature}')`) >= 0);
    assert.ok(metric,'bound diagnostic function '+name);
    contains(metric,String.raw`md5(replace(p.prosrc,E'\r\n',E'\n')) = '${md5(fn.body)}'`,'diagnostic fingerprint equals actual supplied body '+name);
    contains(metric,`(p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])`);
    contains(metric,`p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'plpgsql')`);
    contains(metric,`p.prosqlbody IS NULL`);
    contains(metric,`p.pronargdefaults = 0`);
    contains(metric,`NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof`);
    contains(metric,`p.provolatile = 'v' AND p.proparallel = 'u'`);
    if (name === 'set_enrollment_tier') {
      contains(metric,`p.pronargs = 2`);
      contains(metric,`p.proargtypes[0] = 'pg_catalog.uuid'::regtype AND p.proargtypes[1] = 'pg_catalog.text'::regtype`);
      contains(metric,`p.proargnames = ARRAY['p_enrollment_id','p_tier']`);
    } else contains(metric,`p.pronargs = 0`);
  }
  assert.ok(!q.ts.some(t => t.kind === 'id' && t.value === 'trim'),'no body trimming/fuzzy hash alternatives');
}
function validateSqlArtifacts({ pre, five, six, v5, v6 }) {
  validatePreflight(pre); validateDiagnostic(v5,'4B-0'); validateDiagnostic(v6,'4B-1'); validateMigrations(five,six);
  validateDiagnosticBodies(v5,five); validateDiagnosticBodies(v6,six);
}
module.exports = { validateSqlArtifacts, sqlTokens, queryStructure };

// ============================================================================
// TEST SUITES
// ============================================================================
const real = artifacts();
test('reviewed artifacts satisfy bounded contracts', () => validateSqlArtifacts(real));
test('lexer preserves string/comment/quoted/E/dollar boundaries', () => {
  const result = sqlTokens(`SELECT 'a;--b''c', E'a\\\'b', "CaseSensitive", $tag$x;/*y*/$tag$ /* outer /* nested */ done */;`);
  assert.equal(result.filter(t => is(t,';')).length,1);
  assert.ok(result.some(t => t.kind === 'quoted' && t.value === 'CaseSensitive'));
  assert.ok(result.some(t => t.kind === 'body' && t.value === 'x;/*y*/'));
  assert.throws(() => sqlTokens('SELECT /* missing'));
  assert.throws(() => sqlTokens("SELECT 'missing"));
  assert.throws(() => sqlTokens('SELECT $tag$missing'));
});
test('comments and whitespace do not replace structural guarantees', () => {
  validatePreflight(real.pre.replace('WITH RECURSIVE','WITH /* nested /* comment */ ok */ RECURSIVE'));
  validatePreflight(real.pre.replace("'DB-A6'::text", "'DB-A6;--literal'::text"));
});
function mutate(k, before, after) {
  assert.ok(real[k].includes(before), `mutation anchor missing: ${before}`);
  const next = real[k].replace(before, after); assert.notEqual(next, real[k]); return { ...real, [k]: next };
}
// Review1/2/3 cases retained conceptually; changed anchors are explicit in these
// test definitions. Historical coordinator /tmp evidence was lost on resume;
// new resume probes are explicitly separate, never presented as unchanged reruns.
const mutations = [
  ['recursive keyword missing','pre','WITH RECURSIVE','WITH'],
  ['core trust OR after language','pre',"AND l.lanname IN ('internal', 'c')", "AND l.lanname IN ('internal', 'c') OR (p.oid > 0)"],
  ['core namespace OR','pre',"n.nspname = 'pg_catalog'", "n.nspname = 'pg_catalog' OR true"],
  ['untrusted types WHERE false','pre','WHERE tcp_out.proc_oid IS NULL','WHERE false AND tcp_out.proc_oid IS NULL'],
  ['typoutput trust JOIN OR','pre','tcp_out.proc_oid = t.typoutput','tcp_out.proc_oid = t.typoutput OR true'],
  ['typmod trust JOIN OR','pre','tcp_mod.proc_oid = t.typmodout','tcp_mod.proc_oid = t.typmodout OR tcp_mod.proc_oid > 0'],
  ['gate OR true','pre','(NOT EXISTS (SELECT 1 FROM untrusted_types))','(NOT EXISTS (SELECT 1 FROM untrusted_types)) OR true'],
  ['constraint CASE inverted','pre','WHEN gate.preflight_passed AND con.conbin IS NOT NULL THEN','WHEN NOT gate.preflight_passed AND con.conbin IS NOT NULL THEN'],
  ['WITH CHECK CASE inverted','pre','WHEN gate.preflight_passed AND pol.polwithcheck IS NOT NULL THEN','WHEN NOT gate.preflight_passed AND pol.polwithcheck IS NOT NULL THEN'],
  ['computed raw source','pre','pg_catalog.md5(p.prosrc)',"pg_catalog.jsonb_build_object('body',p.prosrc || '')"],
  ['whole catalog row','pre','pg_catalog.md5(p.prosrc)','pg_catalog.jsonb_build_object(\'body\',p)'],
  ['raw config filter','pre',"WHERE cfg LIKE 'search_path=%'", "WHERE cfg LIKE '%'"],
  ['signature binding missing','pre','AND p.oid = pg_catalog.to_regprocedure(spec.target_signature)','AND p.oid IS NOT NULL'],
  ['arg tuple equality missing','pre',') = spec.target_arg_types',') IS NOT NULL'],
  ['wrong ordered arg type','pre','{"name":"uuid","schema":"pg_catalog"}','{"name":"text","schema":"pg_catalog"}'],
  ['extra routine','pre',"('public', 'app_is_admin', 'public.app_is_admin()', '[]'::jsonb),", "('public', 'extra_routine', 'public.extra_routine()', '[]'::jsonb),\n('public', 'app_is_admin', 'public.app_is_admin()', '[]'::jsonb),"],
  ['extra table','pre',"('public', 'audit_logs')", "('public', 'audit_logs'),('public', 'marketing_leads')"],
  ['wrong-schema allowed function name','pre','pg_catalog.clock_timestamp()','public.clock_timestamp()'],
  ['quoted file read','pre','pg_catalog.clock_timestamp()',"pg_catalog.\"pg_read_file\"('/tmp/forbidden')"],
  ['unquoted app FROM','pre',"'meta', (SELECT", "'bad', (SELECT count(*) FROM public.marketing_leads),'meta', (SELECT"],
  ['quoted app FROM','pre',"'meta', (SELECT", "'bad', (SELECT jsonb_agg(id) FROM \"public\".\"marketing_leads\"),'meta', (SELECT"],
  ['app JOIN','pre',"'meta', (SELECT", "'bad', (SELECT count(*) FROM pg_catalog.pg_class c JOIN public.marketing_leads d ON true),'meta', (SELECT"],
  ['extra statement','pre','AS preflight_payload;', 'AS preflight_payload; SELECT current_database();'],
  ['duplicate CTE','pre','  meta_info AS (','  type_safety_gate AS (SELECT true AS preflight_passed), meta_info AS ('],
  ['default ACL global omitted','pre',"WHERE n.nspname = 'public' OR da.defaclnamespace = 0", "WHERE n.nspname = 'public'"],
  ['membership silently shallower','pre','rm.depth < 10','rm.depth < 2'],
  ['membership flag from wrong edge','pre','m.inherit_option AS edge_inherit_option','false AS edge_inherit_option'],
  ['diagnostic invalid policy accepted','v5',') IS NOT TRUE',') IS FALSE'],
  ['diagnostic fourth policy substituted','v6',"('Allow select for authenticated users', 'r'", "('unexpected policy', 'r'"],
  ['diagnostic gate OR','v5','CASE WHEN gate.preflight_passed AND pol.oid IS NOT NULL THEN','CASE WHEN gate.preflight_passed OR pol.oid IS NOT NULL THEN'],
  ['diagnostic trust WHERE false','v6','WHERE tcp_out.proc_oid IS NULL','WHERE false AND tcp_out.proc_oid IS NULL'],
  ['diagnostic unbound role API','v5',"has_function_privilege(to_regrole('anon')::oid", "has_function_privilege('anon'"],
  ['guard5 incorrect fingerprint','six',"= '39feb36cab3f2aba619ff45e0a9554d8'", "= '00000000000000000000000000000000'"],
  ['audit entity type wrong','six',"attname = 'entity_id' AND atttypid = 'uuid'", "attname = 'entity_id' AND atttypid = 'jsonb'"],
  ['default weak fingerprint','five',"md5(ad.adbin::text) = '5c63b238c4469d60a57463becaf8815f'", 'md5(ad.adbin::text) IS NOT NULL'],
  ['helper config weakened','five','p.proconfig = ARRAY[spec.config]','spec.config = ANY(p.proconfig)'],
  ['RPC body backfill/promotion','six','v_old_tier IS NOT DISTINCT FROM p_tier',"COALESCE(v_old_tier,'bootcamp') IS NOT DISTINCT FROM p_tier"],
  ['postcheck validation removed','six',"con.contype = 'c' AND con.convalidated", "con.contype = 'c'"],
  ['GUC secret extraction','pre',"current_setting('server_version')", "current_setting('app.secret')"],
  ['qualified keyword-like business function','pre','pg_catalog.clock_timestamp()', 'public.coalesce()'],
  ['unqualified builtin lookup','pre','pg_catalog.clock_timestamp()', 'clock_timestamp()'],
  ['raw stored AST export','pre','pg_catalog.md5(ad.adbin::text)','pg_catalog.to_jsonb(ad.adbin::text)'],
  ['catalog row expansion','pre','pg_catalog.md5(p.prosrc)','pg_catalog.jsonb_agg(p.*)'],
  ['custom input cast','pre',"'DB-A6'::text", "'DB-A6'::public.custom_type"],
  ['hidden policy CTE rename','v5','expected_policies(policy_name, command, using_expression, check_expression)','expected_policies(policy_name, command, check_expression, using_expression)'],
  ['audit id default guard absent','six',"attname = 'id' AND atttypid = 'uuid'::regtype AND attnotnull AND atthasdef", "attname = 'id' AND atttypid = 'uuid'::regtype AND attnotnull"],
  ['type-output gate false WHERE in migration6','six','WHERE (p_out.oid IS NULL OR l_out.oid IS NULL)','WHERE false AND (p_out.oid IS NULL OR l_out.oid IS NULL)'],
  ['helper owner removed','five',"AND r.rolname = 'postgres'\n      AND md5(p.prosrc) = '900fe66c6d1834ba4e84da55a3222be8'", "AND md5(p.prosrc) = '900fe66c6d1834ba4e84da55a3222be8'"],
  ['missing table falsely PRESENT (first matching CASE)','pre',"WHEN c.oid IS NULL THEN 'ABSENT'","WHEN c.oid IS NULL THEN 'PRESENT'"],
  ['missing named constraint falsely PRESENT','pre',"CASE WHEN c.oid IS NULL THEN 'ABSENT'\n        WHEN c.contype", "CASE WHEN c.oid IS NULL THEN 'PRESENT'\n        WHEN c.contype"],
  ['wrong constraint kind falsely PRESENT','pre',"THEN 'UNSUPPORTED_CONSTRAINT_KIND'","THEN 'PRESENT'"],
  ['constraint name binding removed','pre','AND c.conname = spec.constraint_name','AND c.conname IS NOT NULL'],
  ['constraint schema binding wrong','pre',"to_regclass('public.' || spec.table_name)","to_regclass('auth.' || spec.table_name)"],
  ['expected constraint target kind wrong','pre',"('audit_logs','audit_logs_user_id_fkey','f')","('audit_logs','audit_logs_user_id_fkey','p')"],
  ['constraint source hash omitted','pre','pg_catalog.md5(con.conbin::text)','NULL::text'],
  ['index immediate flag fabricated','pre','i.indimmediate AS is_immediate','true AS is_immediate'],
  ['routine argument names omitted','pre','p.proargnames AS argument_names','NULL::text AS argument_names'],
  ['routine config count omitted','pre','pg_catalog.cardinality(p.proconfig) AS config_entry_count','0 AS config_entry_count'],
  ['migration5 unqualified expectation','five',"= 'public.app_is_lms_member()'","= 'app_is_lms_member()'"],
  ['migration6 unqualified expectation','six',"= '((auth.uid() IS NOT NULL) AND public.app_is_admin())'","= '((auth.uid() IS NOT NULL) AND app_is_admin())'"],
  ['diagnostic guard5 hash stale','v5',"= '39feb36cab3f2aba619ff45e0a9554d8'","= '5dd2085b7818bfbddbf48a14f0a1f92d'"],
  ['diagnostic tier guard hash stale','v6',"= '7e66d86712299558f0e9a4b66ab34137'","= '0998529070b4838256f71c08da1e08df'"],
  ['diagnostic RPC hash stale','v6',"= 'bf3dc573603ddd86eee1a548ac247b07'","= 'cb3f2379a8083a955c14ccc74d562be1'"],
  ['diagnostic visibility inverted','v5','CASE WHEN pg_catalog.pg_function_is_visible','CASE WHEN NOT pg_catalog.pg_function_is_visible'],
  ['diagnostic config weakened','v6','p.proconfig = ARRAY[\'search_path=""\']','\'search_path=""\' = ANY(p.proconfig)'],
  ['RPC service effective privilege check removed','six',"OR NOT has_function_privilege('service_role', v_rpc_oid, 'EXECUTE')",''],
];
test('permanent source-boundary mutation regressions', async t => {
  for (const [label,k,before,after] of mutations) await t.test(label, () => assert.throws(() => validateSqlArtifacts(mutate(k,before,after))));
});
test('function receipts and tier lifecycle remain separately pinned', () => {
  const sf = functions(real.six);
  assert.equal(md5(sf.get('set_enrollment_tier').body),'bf3dc573603ddd86eee1a548ac247b07');
  assert.equal(md5(sf.get('guard_enrollment_tier_required').body),'7e66d86712299558f0e9a4b66ab34137');
});
