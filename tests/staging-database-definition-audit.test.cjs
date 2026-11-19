'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const SQL_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'STAGING_DATABASE_DEFINITION_AUDIT_DB_A3.sql');
const GUIDE_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'STAGING_DATABASE_DEFINITION_AUDIT_DB_A3_GUIDE.md');
const TEST_PATH = path.join(REPO_ROOT, 'tests', 'staging-database-definition-audit.test.cjs');

// ============================================================================
// PURE STATIC VALIDATOR HELPERS
// ============================================================================

function stripSqlComments(sqlText) {
  let stripped = sqlText.replace(/--.*$/gm, '');
  stripped = stripped.replace(/\/\*[\s\S]*?\*\//g, '');
  return stripped;
}

function stripSqlCommentsAndLiterals(sqlText) {
  const noComments = stripSqlComments(sqlText);
  return noComments.replace(/'(?:''|[^'])*'/g, "''");
}

function extractFunctionCalls(sqlText, fnName) {
  const results = [];
  const regex = new RegExp(`\\b${fnName}\\s*\\(`, 'gi');
  let match;
  while ((match = regex.exec(sqlText)) !== null) {
    const startIndex = match.index + match[0].length;
    let depth = 1;
    let i = startIndex;
    while (i < sqlText.length && depth > 0) {
      if (sqlText[i] === '(') depth++;
      else if (sqlText[i] === ')') depth--;
      i++;
    }
    if (depth === 0) {
      results.push(sqlText.slice(startIndex, i - 1));
    }
  }
  return results;
}

const ALLOWED_BUILTIN_FUNCTIONS = new Set([
  'pg_catalog.array_length',
  'pg_catalog.array_lower',
  'pg_catalog.current_database',
  'pg_catalog.current_setting',
  'pg_catalog.jsonb_agg',
  'pg_catalog.jsonb_array_length',
  'pg_catalog.jsonb_build_object',
  'pg_catalog.length',
  'pg_catalog.md5',
  'pg_catalog.statement_timestamp',
  'pg_catalog.unnest',
  'pg_catalog.version',
  'pg_catalog.pg_get_expr',
  'pg_catalog.pg_get_viewdef',
  'pg_catalog.pg_get_triggerdef'
]);

const ALLOWED_SQL_GRAMMAR_FORMS = new Set([
  'AND',
  'AS',
  'BY',
  'CASE',
  'COALESCE',
  'ELSE',
  'END',
  'EXISTS',
  'FROM',
  'IN',
  'IS',
  'JOIN',
  'NOT',
  'ON',
  'OR',
  'ORDER',
  'SELECT',
  'THEN',
  'VALUES',
  'WHEN',
  'WHERE'
]);

const ALLOWED_TABLE_ALIAS_SIGNATURES = new Set([
  'a',
  'ad',
  'arg',
  'at',
  'at_ns',
  'c',
  'cfg',
  'd',
  'fn',
  'fn_ns',
  'gate',
  'l',
  'm',
  'n',
  'ns',
  'opt',
  'p',
  'pol',
  'proc',
  'pt',
  'r',
  'ro',
  'rt',
  'rtn',
  's',
  'sec',
  'spec',
  't',
  'tcp_mod',
  'tcp_out',
  'tn',
  'tpt',
  'tr',
  'trig',
  'u',
  'ut',
  'v'
]);

const ALLOWED_CTES = new Set([
  'target_routines_spec',
  'target_policy_tables',
  'target_checks_spec',
  'target_defaults_spec',
  'target_views_spec',
  'target_triggers_spec',
  'trusted_core_procs',
  'untrusted_types',
  'type_safety_gate',
  'routines_definition',
  'policy_tables_status',
  'policies_definition',
  'check_constraints_definition',
  'default_expressions_definition',
  'view_definitions',
  'trigger_definitions',
  'migration_history_discovery',
  'aggregated_sections'
]);

const ALLOWED_PHYSICAL_CATALOGS = new Set([
  'pg_catalog.pg_namespace',
  'pg_catalog.pg_roles',
  'pg_catalog.pg_class',
  'pg_catalog.pg_attribute',
  'pg_catalog.pg_attrdef',
  'pg_catalog.pg_type',
  'pg_catalog.pg_constraint',
  'pg_catalog.pg_policy',
  'pg_catalog.pg_proc',
  'pg_catalog.pg_language',
  'pg_catalog.pg_trigger'
]);

const EXPECTED_ROUTINES_MAP = new Map([
  ['public.confirm_checkout_order(uuid,uuid,text,timestamptz)', { schema: 'public', name: 'confirm_checkout_order', args: '[{"name":"uuid","schema":"pg_catalog"},{"name":"uuid","schema":"pg_catalog"},{"name":"text","schema":"pg_catalog"},{"name":"timestamptz","schema":"pg_catalog"}]' }],
  ['public.ensure_marketing_profile()', { schema: 'public', name: 'ensure_marketing_profile', args: '[]' }],
  ['public.guard_users_role()', { schema: 'public', name: 'guard_users_role', args: '[]' }],
  ['public.app_is_admin()', { schema: 'public', name: 'app_is_admin', args: '[]' }],
  ['public.app_my_role()', { schema: 'public', name: 'app_my_role', args: '[]' }],
  ['public.app_is_lms_member()', { schema: 'public', name: 'app_is_lms_member', args: '[]' }],
  ['public.get_user_role(uuid)', { schema: 'public', name: 'get_user_role', args: '[{"name":"uuid","schema":"pg_catalog"}]' }],
  ['public.generate_certificate_number(varchar,int4)', { schema: 'public', name: 'generate_certificate_number', args: '[{"name":"varchar","schema":"pg_catalog"},{"name":"int4","schema":"pg_catalog"}]' }],
  ['public.sync_curriculum_lms_and_marketing(uuid,text)', { schema: 'public', name: 'sync_curriculum_lms_and_marketing', args: '[{"name":"uuid","schema":"pg_catalog"},{"name":"text","schema":"pg_catalog"}]' }]
]);

const EXPECTED_POLICY_TABLES = new Set([
  'users',
  'enrollments',
  'checkout_orders',
  'batch_mentors',
  'certificates',
  'chat_rooms',
  'chat_participants',
  'messages',
  'bulk_import_jobs',
  'video_access',
  'marketing_leads'
]);

const EXPECTED_CHECKS = new Map([
  ['enrollments_enrollment_source_check', { schema: 'public', table: 'enrollments' }],
  ['marketing_program_tiers_tier_type_check', { schema: 'public', table: 'marketing_program_tiers' }]
]);

const EXPECTED_DEFAULTS = new Map([
  ['portfolio_status', { schema: 'public', table: 'users' }],
  ['role', { schema: 'public', table: 'users' }],
  ['status', { schema: 'public', table: 'enrollments' }],
  ['enrollment_source', { schema: 'public', table: 'enrollments' }],
  ['issued_at', { schema: 'public', table: 'certificates' }]
]);

// Bounded lexical/structural guards for this reviewed query, NOT a PostgreSQL
// parser or an authorization sandbox. Constants below are independent reviewed
// expectations, not hashes/expectations generated from the candidate SQL.
function sqlTokens(text) {
  const out = [];
  let i = 0;
  const put = (kind, value) => out.push({ kind, value });
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (text.startsWith('--', i)) {
      const end = text.indexOf('\n', i + 2); i = end < 0 ? text.length : end + 1; continue;
    }
    if (text.startsWith('/*', i)) {
      let depth = 1; i += 2;
      while (i < text.length && depth) {
        if (text.startsWith('/*', i)) { depth++; i += 2; }
        else if (text.startsWith('*/', i)) { depth--; i += 2; }
        else i++;
      }
      if (depth) throw new Error('Unterminated SQL comment');
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch; let value = ''; let closed = false; i++;
      while (i < text.length) {
        if (text[i] === quote) {
          if (text[i + 1] === quote) { value += quote; i += 2; }
          else { i++; closed = true; break; }
        } else value += text[i++];
      }
      if (!closed) throw new Error('Unterminated SQL quoted token');
      put(quote === "'" ? 'string' : 'id', value); continue;
    }
    const ident = text.slice(i).match(/^[A-Za-z_][A-Za-z0-9_$]*/);
    if (ident) { put('id', ident[0].toLowerCase()); i += ident[0].length; continue; }
    const num = text.slice(i).match(/^\d+/);
    if (num) { put('number', num[0]); i += num[0].length; continue; }
    const op = ['->>', '::', '!=', '<>', '<=', '>=', '->'].find(s => text.startsWith(s, i));
    if (op) { put('punct', op); i += op.length; continue; }
    if ('(),.[];=<>+-*/'.includes(ch)) { put('punct', ch); i++; continue; }
    throw new Error(`Unsupported token in bounded SQL guard at ${i}`);
  }
  return out;
}

function tokenKey(tokens) { return JSON.stringify(tokens.map(t => [t.kind, t.value])); }
function exactTokens(actual, expectedSql, label) {
  if (tokenKey(actual) !== tokenKey(sqlTokens(expectedSql))) {
    throw new Error(`Reviewed structure mismatch: ${label}`);
  }
}
function isToken(token, value) { return !!token && token.kind !== 'string' && token.value === value; }
function queryStructure(text) {
  const tokens = sqlTokens(text);
  if (!isToken(tokens[0], 'with')) throw new Error('Bounded structure requires WITH');
  const ctes = new Map(); let i = 1;
  for (;;) {
    const name = tokens[i++];
    if (!name || name.kind !== 'id' || !isToken(tokens[i++], 'as') || !isToken(tokens[i++], '(')) {
      throw new Error('Malformed reviewed CTE header');
    }
    if (ctes.has(name.value) || !ALLOWED_CTES.has(name.value)) throw new Error('Duplicate/unapproved CTE');
    const start = i; let depth = 1;
    while (i < tokens.length && depth) {
      if (isToken(tokens[i], '(')) depth++;
      if (isToken(tokens[i], ')')) depth--;
      i++;
    }
    if (depth) throw new Error('Unbalanced CTE');
    ctes.set(name.value, { start, end: i - 1, tokens: tokens.slice(start, i - 1) });
    if (!isToken(tokens[i], ',')) break;
    i++;
  }
  if (!isToken(tokens[i], 'select')) throw new Error('Missing final SELECT');
  return { tokens, ctes };
}
function requiredCte(structure, name) {
  const cte = structure.ctes.get(name);
  if (!cte) throw new Error(`Missing reviewed CTE: ${name}`);
  return cte;
}
function casesIn(tokens) {
  const stack = []; const cases = [];
  tokens.forEach((t, i) => {
    if (isToken(t, 'case')) stack.push(i);
    if (isToken(t, 'end')) {
      if (!stack.length) throw new Error('Unmatched CASE END');
      cases.push({ start: stack.pop(), end: i });
    }
  });
  if (stack.length) throw new Error('Unclosed CASE');
  return cases;
}
function sourceCase(structure, tokenIndex) {
  const node = casesIn(structure.tokens).filter(c => c.start < tokenIndex && c.end > tokenIndex)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
  if (!node) throw new Error('Unguarded source/deparser call');
  const cte = [...structure.ctes].find(([, c]) => c.start <= node.start && c.end > node.end);
  if (!cte) throw new Error('Source/deparser CASE outside reviewed CTE');
  return { ...node, cte: cte[0], tokens: structure.tokens.slice(node.start, node.end + 3) };
}

const REVIEWED_ROUTINE_FROM = `
  FROM target_routines_spec spec
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.target_schema
  LEFT JOIN pg_catalog.pg_proc p ON p.pronamespace = n.oid
    AND p.proname = spec.target_name
    AND p.pronargs = pg_catalog.jsonb_array_length(spec.target_arg_types)
    AND COALESCE((SELECT pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('name', at.typname, 'schema', at_ns.nspname) ORDER BY u.ord)
      FROM pg_catalog.unnest(p.proargtypes::oid[]) WITH ORDINALITY AS u(type_oid, ord)
      JOIN pg_catalog.pg_type at ON at.oid = u.type_oid
      JOIN pg_catalog.pg_namespace at_ns ON at_ns.oid = at.typnamespace), '[]'::jsonb) = spec.target_arg_types
  LEFT JOIN pg_catalog.pg_language l ON l.oid = p.prolang
  LEFT JOIN pg_catalog.pg_type rt ON rt.oid = p.prorettype
  LEFT JOIN pg_catalog.pg_namespace rtn ON rtn.oid = rt.typnamespace
  ORDER BY spec.target_schema, spec.target_name, spec.target_signature`;

function outerFrom(tokens) {
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (isToken(tokens[i], '(')) depth++;
    if (isToken(tokens[i], ')')) depth--;
    if (!depth && isToken(tokens[i], 'from')) return tokens.slice(i);
  }
  throw new Error('Missing outer target binding');
}
function validateRoutineBinding(text) {
  const s = queryStructure(text);
  exactTokens(outerFrom(requiredCte(s, 'routines_definition').tokens), REVIEWED_ROUTINE_FROM, 'routine identity JOIN');
}

function validateExactTargetSources(text) {
  const s = queryStructure(text);
  const values = row => '(' + row.map(v => "'" + v.replace(/'/g, "''") + "'").join(', ') + ')';
  const routineRows = [...EXPECTED_ROUTINES_MAP].map(([signature, r]) =>
    '(' + [r.schema, r.name, signature].map(v => "'" + v + "'").join(', ') + ", '" + r.args + "'::jsonb)");
  const specs = [
    ['target_routines_spec', 't.target_schema, t.target_name, t.target_signature, t.target_arg_types', routineRows,
      't(target_schema, target_name, target_signature, target_arg_types)'],
    ['target_policy_tables', 't.target_schema, t.target_table', [...EXPECTED_POLICY_TABLES].map(t => values(['public', t])),
      't(target_schema, target_table)'],
    ['target_checks_spec', 'c.target_schema, c.target_table, c.target_constraint',
      [...EXPECTED_CHECKS].map(([name, r]) => values([r.schema, r.table, name])), 'c(target_schema, target_table, target_constraint)'],
    ['target_defaults_spec', 'd.target_schema, d.target_table, d.target_column',
      [...EXPECTED_DEFAULTS].map(([name, r]) => values([r.schema, r.table, name])), 'd(target_schema, target_table, target_column)'],
    ['target_views_spec', 'v.target_schema, v.target_view', [values(['public', 'marketing_leads_crm'])], 'v(target_schema, target_view)'],
    ['target_triggers_spec', 'tr.target_schema, tr.target_table, tr.target_trigger',
      [values(['public', 'users', 'guard_users_role_trg'])], 'tr(target_schema, target_table, target_trigger)']
  ];
  for (const [name, projection, rows, alias] of specs) {
    exactTokens(requiredCte(s, name).tokens, `SELECT ${projection} FROM (VALUES ${rows.join(', ')}) AS ${alias}`, name);
  }
  validateRoutineBinding(text);
}

const BODY_GUARD = "p.oid IS NOT NULL AND p.prokind = 'f' AND p.prosqlbody IS NULL AND l.lanname IN ('sql', 'plpgsql')";
const REVIEWED_SOURCE_CASES = [
  `CASE WHEN ${BODY_GUARD} THEN pg_catalog.length(p.prosrc) ELSE NULL END AS source_body_char_length`,
  `CASE WHEN ${BODY_GUARD} THEN pg_catalog.md5(p.prosrc) ELSE NULL END AS source_body_hash`,
  `CASE WHEN ${BODY_GUARD} THEN p.prosrc ELSE NULL END AS source_body`
];
const REVIEWED_CONFIG_CASE = `CASE WHEN p.proconfig IS NULL THEN '[]'::jsonb ELSE COALESCE(
  (SELECT pg_catalog.jsonb_agg(cfg ORDER BY cfg) FROM pg_catalog.unnest(p.proconfig) AS cfg
   WHERE cfg LIKE 'search_path=%'), '[]'::jsonb) END AS search_path_config`;
function validateBoundedSourceStructure(text) {
  const s = queryStructure(text); const seen = new Set(); let sourceRefs = 0; let configRefs = 0;
  s.tokens.forEach((t, i) => {
    if (t.kind !== 'id' || !['prosrc', 'proconfig'].includes(t.value)) return;
    const node = sourceCase(s, i);
    if (node.cte !== 'routines_definition') throw new Error('Source/config outside authorized CTE');
    if (t.value === 'proconfig') {
      configRefs++;
      exactTokens(node.tokens, REVIEWED_CONFIG_CASE, 'search_path-only config CASE');
    } else {
      sourceRefs++;
      const key = tokenKey(node.tokens);
      if (!REVIEWED_SOURCE_CASES.some(c => tokenKey(sqlTokens(c)) === key) || seen.has(key)) {
        throw new Error('Source body CASE is not an exact authorized projection');
      }
      seen.add(key);
    }
  });
  if (sourceRefs !== 3 || configRefs !== 2 || seen.size !== 3) throw new Error('Source/config reference count mismatch');
  validateRoutineBinding(text);
}

const REVIEWED_TRUSTED_CORE_PROCS = `
  SELECT p.oid AS proc_oid
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_catalog.pg_language l ON l.oid = p.prolang
  WHERE p.oid < 16384
    AND n.nspname = 'pg_catalog'
    AND l.lanname IN ('internal', 'c')`;

const REVIEWED_UNTRUSTED_TYPES = `
  SELECT
    t.oid AS type_oid,
    t.typname AS type_name,
    tn.nspname AS type_schema,
    t.typoutput AS output_proc_oid,
    t.typmodout AS typmodout_proc_oid,
    (tcp_out.proc_oid IS NULL) AS untrusted_output,
    (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL) AS untrusted_typmodout
  FROM pg_catalog.pg_type t
  JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
  LEFT JOIN trusted_core_procs tcp_out ON tcp_out.proc_oid = t.typoutput
  LEFT JOIN trusted_core_procs tcp_mod ON tcp_mod.proc_oid = t.typmodout
  WHERE tcp_out.proc_oid IS NULL
     OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)`;

const REVIEWED_TYPE_SAFETY_GATE_SELECT = `
  SELECT
    (NOT EXISTS (SELECT 1 FROM untrusted_types)) AS preflight_passed,
    COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'type_oid', ut.type_oid,
            'type_schema', ut.type_schema,
            'type_name', ut.type_name,
            'output_proc_oid', ut.output_proc_oid,
            'typmodout_proc_oid', ut.typmodout_proc_oid,
            'untrusted_output', ut.untrusted_output,
            'untrusted_typmodout', ut.untrusted_typmodout
          )
          ORDER BY ut.type_schema, ut.type_name, ut.type_oid
        )
        FROM untrusted_types ut
      ),
      '[]'::jsonb
    ) AS untrusted_types_list,
    COALESCE(
      (
        SELECT pg_catalog.jsonb_array_length(pg_catalog.jsonb_agg(t.oid ORDER BY t.oid))
        FROM pg_catalog.pg_type t
      ),
      0
    ) AS total_types_checked`;

function validateExactCoreGate(text) {
  const s = queryStructure(text);
  exactTokens(requiredCte(s, 'trusted_core_procs').tokens, REVIEWED_TRUSTED_CORE_PROCS, 'trusted_core_procs');
  exactTokens(requiredCte(s, 'untrusted_types').tokens, REVIEWED_UNTRUSTED_TYPES, 'untrusted_types');
  exactTokens(requiredCte(s, 'type_safety_gate').tokens, REVIEWED_TYPE_SAFETY_GATE_SELECT, 'type_safety_gate');
}

const REVIEWED_DEPARSER_CASES = new Map([
  ['using_expr', 'CASE WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN pg_catalog.pg_get_expr(p.polqual, p.polrelid) ELSE NULL END AS using_expr'],
  ['with_check_expr', 'CASE WHEN gate.preflight_passed AND p.polwithcheck IS NOT NULL THEN pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) ELSE NULL END AS with_check_expr'],
  ['check_expr', 'CASE WHEN gate.preflight_passed AND con.conbin IS NOT NULL THEN pg_catalog.pg_get_expr(con.conbin, con.conrelid) ELSE NULL END AS check_expr'],
  ['default_expr', 'CASE WHEN gate.preflight_passed AND ad.adbin IS NOT NULL THEN pg_catalog.pg_get_expr(ad.adbin, ad.adrelid) ELSE NULL END AS default_expr'],
  ['view_definition', 'CASE WHEN gate.preflight_passed AND c.oid IS NOT NULL THEN pg_catalog.pg_get_viewdef(c.oid, true) ELSE NULL END AS view_definition'],
  ['trigger_definition', 'CASE WHEN gate.preflight_passed AND trig.oid IS NOT NULL AND trig.tgnargs = 0 THEN pg_catalog.pg_get_triggerdef(trig.oid, true) ELSE NULL END AS trigger_definition']
]);

function validateExactDeparserCases(text) {
  const s = queryStructure(text);
  const found = new Set();
  s.tokens.forEach((t, i) => {
    if (t.kind !== 'id' || !['pg_get_expr', 'pg_get_viewdef', 'pg_get_triggerdef'].includes(t.value)) return;
    const node = sourceCase(s, i);
    let alias = null;
    if (isToken(node.tokens[node.tokens.length - 2], 'as') && node.tokens[node.tokens.length - 1].kind === 'id') {
      alias = node.tokens[node.tokens.length - 1].value;
    }
    if (!alias || !REVIEWED_DEPARSER_CASES.has(alias)) {
      throw new Error(`Unauthorized deparser call alias: ${alias}`);
    }
    exactTokens(node.tokens, REVIEWED_DEPARSER_CASES.get(alias), `deparser ${alias}`);
    found.add(alias);
  });
  if (found.size !== REVIEWED_DEPARSER_CASES.size) {
    throw new Error(`Expected all ${REVIEWED_DEPARSER_CASES.size} reviewed deparser cases, found ${found.size}`);
  }
}

function validateSingleStatementEnvelope(sqlText) {
  const sqlNoComments = stripSqlComments(sqlText).trim();
  const sqlStripped = stripSqlCommentsAndLiterals(sqlText);

  if (!/^WITH\b/i.test(sqlNoComments)) {
    throw new Error('Query must start with WITH (single CTE structure)');
  }
  if (!sqlNoComments.endsWith(';')) {
    throw new Error('Query must end with a single semicolon');
  }

  const semicolons = sqlStripped.match(/;/g) || [];
  if (semicolons.length !== 1) {
    throw new Error(`Expected exactly ONE statement terminator (semicolon), found ${semicolons.length}`);
  }

  if (!/\bAS\s+definition_audit_payload\b/i.test(sqlNoComments)) {
    throw new Error('Query output column must be aliased AS definition_audit_payload');
  }
  if (!/\bAS\s+definition_audit_payload\s+FROM\s+aggregated_sections(?:\s+[a-z0-9_]+)?\s*;/i.test(sqlNoComments)) {
    throw new Error('Column definition_audit_payload must be the outer SELECT projection from aggregated_sections');
  }

  const forbiddenTx = [/\bBEGIN\b/i, /\bCOMMIT\b/i, /\bROLLBACK\b/i, /\bSAVEPOINT\b/i];
  for (const pattern of forbiddenTx) {
    if (pattern.test(sqlStripped)) {
      throw new Error(`Forbidden transaction keyword detected: ${pattern}`);
    }
  }

  const forbiddenMutations = [
    /\bINSERT\s+INTO\b/i,
    /\bUPDATE\s+[a-z0-9_.]+\s+SET\b/i,
    /\bDELETE\s+FROM\b/i,
    /\bTRUNCATE\b/i,
    /\bDROP\s+(TABLE|VIEW|FUNCTION|SCHEMA|INDEX|TYPE|TRIGGER|RULE)\b/i,
    /\bALTER\s+(TABLE|VIEW|FUNCTION|SCHEMA|INDEX|TYPE|TRIGGER|ROLE|DEFAULT)\b/i,
    /\bCREATE\s+(TABLE|VIEW|FUNCTION|SCHEMA|INDEX|TYPE|TRIGGER|RULE|ROLE)\b/i,
    /\bGRANT\b/i,
    /\bREVOKE\b/i,
    /\bDO\s+\$\$/i,
    /\bCALL\s+/i,
    /\bEXPLAIN\b/i,
    /\bANALYZE\b/i,
    /\bVACUUM\b/i,
    /\bLOCK\s+TABLE\b/i
  ];
  for (const pattern of forbiddenMutations) {
    if (pattern.test(sqlStripped)) {
      throw new Error(`Forbidden mutating command detected: ${pattern}`);
    }
  }

  const sqlNoCurrentSetting = sqlStripped.replace(/\bcurrent_setting\s*\([^)]*\)/gi, '');
  if (/\bSET\s+(TRANSACTION|SESSION|LOCAL|ROLE|TIME ZONE)\b/i.test(sqlNoCurrentSetting)) {
    throw new Error('Forbidden session state modification: SET command detected');
  }
  if (/\bRESET\s+[a-z0-9_]+/i.test(sqlNoCurrentSetting)) {
    throw new Error('Forbidden session state modification: RESET command detected');
  }
}

function validateWildcards(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const wildcardRegex = /\bSELECT\b[\s\S]*?(?:^|[\s,(])(?:\*|[a-zA-Z0-9_]+\s*\.\s*\*)\s*(?:$|[\s,),]|\bFROM\b)/i;
  if (wildcardRegex.test(stripped)) {
    throw new Error('Forbidden wildcard projection (SELECT * or alias.*) detected in SQL query');
  }
}

function validateGrammarForms(sqlText) {
  const stripped = stripSqlComments(sqlText);
  const bad = stripped.match(/(?:\bpg_catalog|"pg_catalog")\s*\.\s*(?:"(?:coalesce|current_user|session_user)"|coalesce\b|current_user\b|session_user\b)/gi) || [];
  if (bad.length > 0) {
    throw new Error(`Forbidden qualified SQL grammar forms detected: ${bad.join(', ')}. Use COALESCE, CURRENT_USER, SESSION_USER unqualified.`);
  }
}

function validateBuiltinFunctions(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const identifier = '(?:"(?:[^"\\\\]|"")*"|[a-zA-Z_][a-zA-Z0-9_$]*)';
  const fnRegex = new RegExp(`(?<![a-zA-Z0-9_$".])(?:(${identifier})\\s*\\.\\s*)?(${identifier})\\s*\\(`, 'g');
  const normalize = token => token.startsWith('"')
    ? token.slice(1, -1).replace(/""/g, '"')
    : token.toLowerCase();

  let match;
  while ((match = fnRegex.exec(stripped)) !== null) {
    const qualifier = match[1] ? normalize(match[1]) : null;
    const name = normalize(match[2]);
    const fullName = qualifier ? `${qualifier}.${name}` : name;

    if (!qualifier && !match[2].startsWith('"') && ALLOWED_SQL_GRAMMAR_FORMS.has(name.toUpperCase())) {
      continue;
    }
    if (!qualifier && ALLOWED_TABLE_ALIAS_SIGNATURES.has(name) && /\bAS\s*$/i.test(stripped.slice(0, match.index))) {
      continue;
    }
    if (!ALLOWED_BUILTIN_FUNCTIONS.has(fullName)) {
      throw new Error(`Disallowed function call detected: ${fullName}. Must be in the allowed builtin function allowlist.`);
    }
  }
}

function validatePhysicalCatalogs(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const fromJoinMatches = stripped.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z0-9_.]+)/gi);
  for (const match of fromJoinMatches) {
    const target = match[1];
    const targetLower = target.toLowerCase();
    if (target.toUpperCase() === 'LATERAL' || target.toUpperCase() === 'UNNEST' || targetLower === 'pg_catalog.unnest') {
      continue;
    }
    if (ALLOWED_CTES.has(target)) {
      continue;
    }
    if (ALLOWED_PHYSICAL_CATALOGS.has(targetLower)) {
      continue;
    }
    throw new Error(`Disallowed FROM/JOIN source: ${target}. Must be an approved CTE or explicitly allowlisted pg_catalog table.`);
  }
}

function validateSensitiveProtections(sqlText) {
  const noComments = stripSqlComments(sqlText);
  const stripped = stripSqlCommentsAndLiterals(sqlText);

  const forbiddenCatalogs = [
    /\bpg_authid\b/i,
    /\brolpassword\b/i,
    /\bpg_shadow\b/i,
    /\bpg_stat_activity\b/i,
    /\bpg_settings\b/i
  ];
  for (const pattern of forbiddenCatalogs) {
    if (pattern.test(stripped)) {
      throw new Error(`Forbidden sensitive catalog or column referenced: ${pattern}`);
    }
  }

  const forbiddenDeparsers = [
    /\bpg_get_functiondef\b/i,
    /\bformat_type\b/i,
    /\bregprocedure\b/i
  ];
  for (const pattern of forbiddenDeparsers) {
    if (pattern.test(stripped)) {
      throw new Error(`Forbidden deparser helper or typecast detected: ${pattern}`);
    }
  }

  // Check proconfig in unstripped comments
  const proconfigRegex = /\bproconfig\b/gi;
  let pcMatch;
  while ((pcMatch = proconfigRegex.exec(noComments)) !== null) {
    const idx = pcMatch.index;
    const snippetBefore = noComments.slice(Math.max(0, idx - 40), idx);
    const snippetAfter = noComments.slice(idx + 'proconfig'.length, Math.min(noComments.length, idx + 'proconfig'.length + 40));

    const isNullCheck = /^\s+IS\s+NULL/i.test(snippetAfter);
    const isUnnestSearchPath = /pg_catalog\.unnest\s*\(\s*(?:[a-zA-Z0-9_]+\.)?$/i.test(snippetBefore) &&
      /cfg\s+LIKE\s+'search_path=%'/i.test(noComments.slice(idx, idx + 140));

    if (!isNullCheck && !isUnnestSearchPath) {
      throw new Error(`Unfiltered proconfig leakage at index ${idx}. Only search_path filtering allowed.`);
    }
  }

  // Check sensitive AST node columns: prosqlbody, proargdefaults, conbin, adbin, polqual, polwithcheck, tgargs, tgqual
  const sensitiveAstCols = [
    'prosqlbody',
    'proargdefaults',
    'conbin',
    'adbin',
    'polqual',
    'polwithcheck',
    'tgargs',
    'tgqual'
  ];
  for (const col of sensitiveAstCols) {
    const regex = new RegExp(`\\b${col}\\b`, 'gi');
    let m;
    while ((m = regex.exec(stripped)) !== null) {
      const idx = m.index;
      const snippetBefore = stripped.slice(Math.max(0, idx - 60), idx);
      const snippetAfter = stripped.slice(idx + col.length, Math.min(stripped.length, idx + col.length + 60));

      const isInsideMd5 = /pg_catalog\.md5\s*\(\s*(?:[a-zA-Z0-9_]+\.)?$/i.test(snippetBefore);
      const isNullCheck = /^\s*(?:::text)?\s+IS\s+(?:NOT\s+)?NULL/i.test(snippetAfter);
      const isInsideDeparser = /pg_catalog\.pg_get_expr\s*\(\s*(?:[a-zA-Z0-9_]+\.)?$/i.test(snippetBefore);
      const isTgnargsComparison = col === 'tgargs' && /trig\.tgnargs\s*(?:!=|=|<|>)\s*0/i.test(snippetBefore + col + snippetAfter);

      if (!isInsideMd5 && !isNullCheck && !isInsideDeparser && !isTgnargsComparison) {
        throw new Error(`Unprotected raw sensitive AST node column leakage: ${col} at index ${idx}. Context: ${snippetBefore}${col}${snippetAfter}`);
      }
    }
  }

  // S1: prosrc references must be EXACTLY 3, on outer joined alias p.prosrc, inside routines_definition CTE
  const routinesDefStart = noComments.indexOf('routines_definition AS (');
  const nextCteStart = routinesDefStart >= 0 ? noComments.indexOf('policy_tables_status AS (', routinesDefStart) : -1;

  const prosrcRegex = /\b([a-zA-Z0-9_]+)\s*\.\s*prosrc\b/gi;
  let psMatch;
  let prosrcCount = 0;
  while ((psMatch = prosrcRegex.exec(noComments)) !== null) {
    prosrcCount++;
    const alias = psMatch[1];
    const idx = psMatch.index;

    // Must be on the exact outer joined alias 'p'
    if (alias !== 'p') {
      throw new Error(`S1: Disallowed prosrc reference on unauthorized alias: ${alias}.prosrc`);
    }

    // Must be inside routines_definition
    if (routinesDefStart < 0 || nextCteStart < 0 || idx < routinesDefStart || idx >= nextCteStart) {
      throw new Error(`Disallowed prosrc reference outside routines_definition CTE at index ${idx}`);
    }

    const snippetBefore = noComments.slice(Math.max(0, idx - 160), idx);
    const sliceAround = noComments.slice(Math.max(0, idx - 100), idx + 'prosrc'.length + 10);
    const isGuarded = /THEN\s+(?:pg_catalog\.(?:length|md5)\s*\(\s*)?[a-zA-Z0-9_]+\.prosrc/i.test(sliceAround) &&
      /prosqlbody\s+IS\s+NULL/i.test(snippetBefore) &&
      /prokind\s*=\s*'f'/i.test(snippetBefore) &&
      /l\.lanname\s+IN\s*\(\s*'sql'\s*,\s*'plpgsql'\s*\)/i.test(snippetBefore);
    if (!isGuarded) {
      throw new Error(`Unguarded or unauthorized prosrc leakage detected at index ${idx}`);
    }
  }

  if (routinesDefStart < 0 || nextCteStart < 0) {
    throw new Error('Disallowed prosrc reference: routines_definition or policy_tables_status CTE not found');
  }

  if (prosrcCount !== 3) {
    throw new Error(`Expected exactly 3 authorized references to p.prosrc (length, md5, raw), found ${prosrcCount}`);
  }
  validateBoundedSourceStructure(sqlText);
}

function validateDeparserCaseGuards(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);

  const deparserRegex = /(?:(?:"?pg_catalog"?)\s*\.\s*)?"?(pg_get_expr|pg_get_viewdef|pg_get_triggerdef)"?\s*\(/gi;
  let match;
  let count = 0;
  while ((match = deparserRegex.exec(stripped)) !== null) {
    count++;
    const fnName = match[1].toLowerCase();
    const idx = match.index;
    const windowBefore = stripped.slice(Math.max(0, idx - 200), idx);
    const windowAfter = stripped.slice(idx, Math.min(stripped.length, idx + 150));

    // Must be inside CASE WHEN ... THEN
    const caseWhenMatch = windowBefore.match(/\bCASE\s+WHEN\s+([\s\S]*?)\s+THEN\s*$/i);
    if (!caseWhenMatch) {
      throw new Error(`Unguarded deparser call ${fnName} at index ${idx}. EVERY deparser call must be directly inside CASE WHEN ... THEN.`);
    }

    const condition = caseWhenMatch[1].trim();

    // Condition must positively assert gate.preflight_passed
    if (!/\bgate\.preflight_passed\b/i.test(condition)) {
      throw new Error(`Deparser call ${fnName} at index ${idx} condition lacks gate.preflight_passed assertion.`);
    }

    // Condition must NOT negate preflight_passed (e.g. WHEN NOT gate.preflight_passed, NOT (gate.preflight_passed))
    if (/\bNOT\s*(?:\(\s*)?(?:gate\.)?preflight_passed\b/i.test(condition)) {
      throw new Error(`E2: Deparser call ${fnName} at index ${idx} contains forbidden negation NOT on preflight_passed.`);
    }

    // Condition must NOT contain comparison to false or IS NOT TRUE (E1, E3)
    if (/=\s*false/i.test(condition) || /IS\s+(?:NOT\s+TRUE|FALSE)/i.test(condition)) {
      throw new Error(`E1/E3: Deparser call ${fnName} at index ${idx} contains false/IS NOT TRUE comparison.`);
    }

    // Condition must NOT contain OR (must be strictly conjunctive AND)
    if (/\bOR\b/i.test(condition)) {
      throw new Error(`Deparser call ${fnName} at index ${idx} contains forbidden disjunction OR in guard condition.`);
    }

    // Must have matching ELSE NULL END
    if (!/ELSE\s+NULL\s+END/i.test(windowAfter)) {
      throw new Error(`Deparser call ${fnName} at index ${idx} lacks ELSE NULL END fallback.`);
    }

    // If triggerdef, must also check trig.tgnargs = 0
    if (fnName === 'pg_get_triggerdef') {
      if (!/trig\.tgnargs\s*=\s*0/i.test(condition)) {
        throw new Error(`pg_get_triggerdef at index ${idx} lacks trig.tgnargs = 0 guard check in CASE condition.`);
      }
    }
  }

  if (count < 5) {
    throw new Error(`Expected at least 5 guarded deparser calls, found ${count}`);
  }
  validateExactDeparserCases(sqlText);
}

function validateTypeSafetyGate(sqlText) {
  const noComments = stripSqlComments(sqlText);

  // 1. trusted_core_procs checks OID < 16384, namespace = 'pg_catalog', and language IN ('internal', 'c')
  const trustedProcsMatch = noComments.match(/\btrusted_core_procs\s+AS\s*\(([\s\S]*?)\)(?:,|\s+untrusted_types)/i);
  if (!trustedProcsMatch) {
    throw new Error('trusted_core_procs CTE not found');
  }
  const trustedBlock = trustedProcsMatch[1];
  const trustedWhereMatch = trustedBlock.match(/\bWHERE\s+([\s\S]*?)$/i);
  if (!trustedWhereMatch) {
    throw new Error('trusted_core_procs WHERE clause not found');
  }
  const trustedWhere = trustedWhereMatch[1].replace(/\s+/g, ' ').trim();
  if (/\bOR\b/i.test(trustedWhere)) {
    throw new Error('G3: trusted_core_procs WHERE clause widened by OR');
  }
  if (trustedWhere !== "p.oid < 16384 AND n.nspname = 'pg_catalog' AND l.lanname IN ('internal', 'c')") {
    throw new Error(`trusted_core_procs WHERE clause must be exact, got: ${trustedWhere}`);
  }

  // 2. untrusted_types must inspect BOTH typoutput and nonzero typmodout
  const untrustedMatch = noComments.match(/\buntrusted_types\s+AS\s*\(([\s\S]*?)\)(?:,|\s+type_safety_gate)/i);
  if (!untrustedMatch) {
    throw new Error('untrusted_types CTE not found');
  }
  const untrustedBlock = untrustedMatch[1];

  // G2: global type audit must not narrow namespace join
  const tnJoinMatch = untrustedBlock.match(/JOIN\s+pg_catalog\.pg_namespace\s+tn\s+ON\s+tn\.oid\s*=\s*t\.typnamespace\b([\s\S]*?)(?:LEFT\s+JOIN)/i);
  if (!tnJoinMatch) {
    throw new Error('untrusted_types pg_namespace join not found');
  }
  if (tnJoinMatch[1].trim().length > 0) {
    throw new Error(`G2: untrusted_types pg_namespace join narrowed: ${tnJoinMatch[1]}`);
  }

  if (!/typoutput/.test(untrustedBlock)) {
    throw new Error('untrusted_types must inspect pg_type.typoutput');
  }
  if (!/typmodout/.test(untrustedBlock)) {
    throw new Error('untrusted_types must inspect pg_type.typmodout');
  }

  // G1: rejection predicate must be exact
  const untrustedWhereMatch = untrustedBlock.match(/\bWHERE\s+([\s\S]*?)$/i);
  if (!untrustedWhereMatch) {
    throw new Error('untrusted_types WHERE clause not found');
  }
  const untrustedWhere = untrustedWhereMatch[1].replace(/\s+/g, ' ').trim();
  const exactPredicate = 'tcp_out.proc_oid IS NULL OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)';
  if (untrustedWhere !== exactPredicate) {
    throw new Error(`G1: untrusted_types rejection predicate must be exact, got: ${untrustedWhere}`);
  }

  // 3. type_safety_gate must evaluate preflight_passed via NOT EXISTS (SELECT 1 FROM untrusted_types)
  if (!/\btype_safety_gate\s+AS\s*\([\s\S]*?NOT\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+untrusted_types\s*\)/i.test(noComments)) {
    throw new Error('type_safety_gate must evaluate preflight_passed via NOT EXISTS (SELECT 1 FROM untrusted_types)');
  }
  validateExactCoreGate(sqlText);
}

function validateMigrationDiscovery(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);

  if (/\bFROM\s+supabase_migrations\b/i.test(stripped) || /\bJOIN\s+supabase_migrations\b/i.test(stripped)) {
    throw new Error('Forbidden physical row read from supabase_migrations table detected');
  }
  if (/\bFROM\s+schema_migrations\b/i.test(stripped) || /\bJOIN\s+schema_migrations\b/i.test(stripped)) {
    throw new Error('Forbidden physical row read from schema_migrations table detected');
  }

  if (!/\bmigration_history_discovery\s+AS\s*\([\s\S]*?pg_catalog\.pg_namespace[\s\S]*?pg_catalog\.pg_class/i.test(stripped)) {
    throw new Error('migration_history_discovery must discover metadata through pg_namespace and pg_class catalogs');
  }
}

function validateTargetWhitelists(sqlText) {
  const stripped = stripSqlComments(sqlText);

  // 1. Verify target_routines_spec exact whitelist (9 routines)
  const routineSpecMatch = stripped.match(/\btarget_routines_spec\s+AS\s*\([\s\S]*?FROM\s*\(\s*VALUES([\s\S]*?)\)\s*AS\s*t/i);
  if (!routineSpecMatch) {
    throw new Error('target_routines_spec VALUES clause not found or malformed');
  }
  const routineValuesBlock = routineSpecMatch[1];
  const routineTupleRegex = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'(\[[\s\S]*?\])'::jsonb\s*\)/g;
  const parsedRoutines = [];
  let rMatch;
  while ((rMatch = routineTupleRegex.exec(routineValuesBlock)) !== null) {
    parsedRoutines.push({
      schema: rMatch[1],
      name: rMatch[2],
      signature: rMatch[3],
      rawArgs: rMatch[4]
    });
  }

  // Count total tuple rows in VALUES clause
  const totalRoutineTuples = (routineValuesBlock.match(/\(\s*'[^']+'\s*,/g) || []).length;
  if (totalRoutineTuples !== EXPECTED_ROUTINES_MAP.size || parsedRoutines.length !== EXPECTED_ROUTINES_MAP.size) {
    throw new Error(`target_routines_spec count mismatch: expected ${EXPECTED_ROUTINES_MAP.size}, got ${parsedRoutines.length} parsed (${totalRoutineTuples} total tuples)`);
  }

  const seenSignatures = new Set();
  for (const r of parsedRoutines) {
    if (!EXPECTED_ROUTINES_MAP.has(r.signature)) {
      throw new Error(`Unauthorized target routine signature in target_routines_spec: ${r.signature}`);
    }
    const exp = EXPECTED_ROUTINES_MAP.get(r.signature);
    if (r.schema !== exp.schema) {
      throw new Error(`R2: Schema mismatch for ${r.signature}: expected ${exp.schema}, got ${r.schema}`);
    }
    if (r.name !== exp.name) {
      throw new Error(`R1: Name mismatch for ${r.signature}: expected ${exp.name}, got ${r.name}`);
    }

    let parsedArgs;
    try {
      parsedArgs = JSON.parse(r.rawArgs);
    } catch {
      throw new Error(`Malformed JSON args for ${r.signature}`);
    }
    const expArgs = JSON.parse(exp.args);
    if (JSON.stringify(parsedArgs) !== JSON.stringify(expArgs)) {
      throw new Error(`R3: Args mismatch for ${r.signature}: expected ${exp.args}, got ${r.rawArgs}`);
    }

    if (seenSignatures.has(r.signature)) {
      throw new Error(`R4: Duplicate routine signature detected: ${r.signature}`);
    }
    seenSignatures.add(r.signature);
  }

  // 2. Verify target_policy_tables exact whitelist (11 tables)
  const policyTablesMatch = stripped.match(/\btarget_policy_tables\s+AS\s*\([\s\S]*?FROM\s*\(\s*VALUES([\s\S]*?)\)\s*AS\s*t/i);
  if (!policyTablesMatch) {
    throw new Error('target_policy_tables VALUES clause not found or malformed');
  }
  const policyTablesBlock = policyTablesMatch[1];
  const tableTupleRegex = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g;
  const parsedTables = [];
  let tMatch;
  while ((tMatch = tableTupleRegex.exec(policyTablesBlock)) !== null) {
    parsedTables.push({ schema: tMatch[1], table: tMatch[2] });
  }

  const totalTableTuples = (policyTablesBlock.match(/\(\s*'[^']+'\s*,/g) || []).length;
  if (totalTableTuples !== EXPECTED_POLICY_TABLES.size || parsedTables.length !== EXPECTED_POLICY_TABLES.size) {
    throw new Error(`target_policy_tables count mismatch: expected ${EXPECTED_POLICY_TABLES.size}, got ${parsedTables.length}`);
  }

  const seenTables = new Set();
  for (const t of parsedTables) {
    if (t.schema !== 'public') {
      throw new Error(`Policy table schema mismatch: ${t.schema}.${t.table}`);
    }
    if (!EXPECTED_POLICY_TABLES.has(t.table)) {
      throw new Error(`Unauthorized target policy table: ${t.table}`);
    }
    if (seenTables.has(t.table)) {
      throw new Error(`P1: Duplicate policy table detected: ${t.table}`);
    }
    seenTables.add(t.table);
  }

  // 3. Verify target_checks_spec exact whitelist (2 checks)
  const checksMatch = stripped.match(/\btarget_checks_spec\s+AS\s*\([\s\S]*?FROM\s*\(\s*VALUES([\s\S]*?)\)\s*AS\s*c/i);
  if (!checksMatch) {
    throw new Error('target_checks_spec VALUES clause not found or malformed');
  }
  const checksBlock = checksMatch[1];
  const checkTupleRegex = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g;
  const parsedChecks = [];
  let cMatch;
  while ((cMatch = checkTupleRegex.exec(checksBlock)) !== null) {
    parsedChecks.push({ schema: cMatch[1], table: cMatch[2], check: cMatch[3] });
  }

  const totalCheckTuples = (checksBlock.match(/\(\s*'[^']+'\s*,/g) || []).length;
  if (totalCheckTuples !== EXPECTED_CHECKS.size || parsedChecks.length !== EXPECTED_CHECKS.size) {
    throw new Error(`target_checks_spec count mismatch: expected ${EXPECTED_CHECKS.size}, got ${parsedChecks.length}`);
  }

  const seenChecks = new Set();
  for (const c of parsedChecks) {
    if (!EXPECTED_CHECKS.has(c.check)) {
      throw new Error(`Unauthorized target check constraint: ${c.check}`);
    }
    const exp = EXPECTED_CHECKS.get(c.check);
    if (c.schema !== exp.schema) {
      throw new Error(`C1: Check schema mismatch: expected ${exp.schema}, got ${c.schema}`);
    }
    if (c.table !== exp.table) {
      throw new Error(`C1: Check table mismatch: expected ${exp.table}, got ${c.table}`);
    }
    if (seenChecks.has(c.check)) {
      throw new Error(`Duplicate check constraint detected: ${c.check}`);
    }
    seenChecks.add(c.check);
  }

  // 4. Verify target_defaults_spec exact whitelist (5 defaults)
  const defaultsMatch = stripped.match(/\btarget_defaults_spec\s+AS\s*\([\s\S]*?FROM\s*\(\s*VALUES([\s\S]*?)\)\s*AS\s*d/i);
  if (!defaultsMatch) {
    throw new Error('target_defaults_spec VALUES clause not found or malformed');
  }
  const defaultsBlock = defaultsMatch[1];
  const defaultTupleRegex = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g;
  const parsedDefaults = [];
  let dMatch;
  while ((dMatch = defaultTupleRegex.exec(defaultsBlock)) !== null) {
    parsedDefaults.push({ schema: dMatch[1], table: dMatch[2], column: dMatch[3] });
  }

  const totalDefaultTuples = (defaultsBlock.match(/\(\s*'[^']+'\s*,/g) || []).length;
  if (totalDefaultTuples !== EXPECTED_DEFAULTS.size || parsedDefaults.length !== EXPECTED_DEFAULTS.size) {
    throw new Error(`target_defaults_spec count mismatch: expected ${EXPECTED_DEFAULTS.size}, got ${parsedDefaults.length}`);
  }

  const seenDefaults = new Set();
  for (const d of parsedDefaults) {
    if (!EXPECTED_DEFAULTS.has(d.column)) {
      throw new Error(`Unauthorized target default column: ${d.column}`);
    }
    const exp = EXPECTED_DEFAULTS.get(d.column);
    if (d.schema !== exp.schema) {
      throw new Error(`D1: Default schema mismatch: expected ${exp.schema}, got ${d.schema}`);
    }
    if (d.table !== exp.table) {
      throw new Error(`D1: Default table mismatch: expected ${exp.table}, got ${d.table}`);
    }
    if (seenDefaults.has(d.column)) {
      throw new Error(`D2: Duplicate default column detected: ${d.column}`);
    }
    seenDefaults.add(d.column);
  }

  // 5. Verify target_views_spec exact whitelist (1 view)
  const viewsMatch = stripped.match(/\btarget_views_spec\s+AS\s*\([\s\S]*?FROM\s*\(\s*VALUES([\s\S]*?)\)\s*AS\s*v/i);
  if (!viewsMatch) {
    throw new Error('target_views_spec VALUES clause not found or malformed');
  }
  const viewsBlock = viewsMatch[1];
  const viewTupleRegex = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g;
  const parsedViews = [];
  let vMatch;
  while ((vMatch = viewTupleRegex.exec(viewsBlock)) !== null) {
    parsedViews.push({ schema: vMatch[1], view: vMatch[2] });
  }
  if (parsedViews.length !== 1 || parsedViews[0].view !== 'marketing_leads_crm' || parsedViews[0].schema !== 'public') {
    throw new Error('target_views_spec must contain exactly public.marketing_leads_crm');
  }

  // 6. Verify target_triggers_spec exact whitelist (1 trigger)
  const triggersMatch = stripped.match(/\btarget_triggers_spec\s+AS\s*\([\s\S]*?FROM\s*\(\s*VALUES([\s\S]*?)\)\s*AS\s*tr/i);
  if (!triggersMatch) {
    throw new Error('target_triggers_spec VALUES clause not found or malformed');
  }
  const triggersBlock = triggersMatch[1];
  const triggerTupleRegex = /\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g;
  const parsedTriggers = [];
  let trMatch;
  while ((trMatch = triggerTupleRegex.exec(triggersBlock)) !== null) {
    parsedTriggers.push({ schema: trMatch[1], table: trMatch[2], trigger: trMatch[3] });
  }
  if (parsedTriggers.length !== 1 || parsedTriggers[0].trigger !== 'guard_users_role_trg' || parsedTriggers[0].table !== 'users' || parsedTriggers[0].schema !== 'public') {
    throw new Error('T1: target_triggers_spec must contain exactly public.users.guard_users_role_trg');
  }

  // 7. Verify routine signature matcher in routines_definition verifies argument schema/namespace
  const start = stripped.indexOf('FROM target_routines_spec spec');
  const end = stripped.indexOf('LEFT JOIN pg_catalog.pg_language l ON l.oid = p.prolang', start);
  if (start <= 0 || end <= start) {
    throw new Error('routines_definition join structure missing expected anchor bounds');
  }
  const matcher = stripped.slice(start, end);
  if (!/(?:typnamespace|type_schema|target_arg_oids|target_type_oid)/.test(matcher) || !/at_ns\.nspname/.test(matcher)) {
    throw new Error('E1: Routine matcher must verify argument type schema/namespace (pg_catalog), not typname alone');
  }
  validateExactTargetSources(sqlText);
}

// Helper to run all 10 guards on candidate SQL
function checkAllGuards(sql) {
  validateSingleStatementEnvelope(sql);
  validateWildcards(sql);
  validateGrammarForms(sql);
  validateBuiltinFunctions(sql);
  validatePhysicalCatalogs(sql);
  validateSensitiveProtections(sql);
  validateDeparserCaseGuards(sql);
  validateTypeSafetyGate(sql);
  validateMigrationDiscovery(sql);
  validateTargetWhitelists(sql);
}

// ============================================================================
// TEST SUITES
// ============================================================================

test('SUITE 1: DB-A3 Artifact Existence & File Structure', async (t) => {
  await t.test('1.1 Exactly three required DB-A3 files exist in repository', () => {
    assert.equal(fs.existsSync(SQL_PATH), true, 'SQL artifact must exist');
    assert.equal(fs.existsSync(GUIDE_PATH), true, 'Guide artifact must exist');
    assert.equal(fs.existsSync(TEST_PATH), true, 'Test artifact must exist');
  });

  await t.test('1.2 Files are substantive valid UTF-8 documents', () => {
    const sql = fs.readFileSync(SQL_PATH, 'utf8');
    const guide = fs.readFileSync(GUIDE_PATH, 'utf8');
    const testFile = fs.readFileSync(TEST_PATH, 'utf8');

    assert.ok(sql.length > 1000, 'SQL query must be substantive');
    assert.ok(guide.length > 1000, 'Guide must be substantive');
    assert.ok(testFile.length > 1000, 'Test file must be substantive');
  });
});

test('SUITE 2: Single-Statement Read-Only Contract & Output Envelope', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('2.1 Query satisfies single-statement envelope rules', () => {
    validateSingleStatementEnvelope(sqlRaw);
  });

  await t.test('2.2 Zero wildcard projections in any CTE or subquery', () => {
    validateWildcards(sqlRaw);
  });

  await t.test('2.3 Controlled mutant: validateWildcards catches synthetic SELECT * mutations', () => {
    assert.throws(
      () => validateWildcards('SELECT * FROM pg_catalog.pg_proc;'),
      /Forbidden wildcard projection/
    );
    assert.throws(
      () => validateWildcards('SELECT t.* FROM target_routines_spec t;'),
      /Forbidden wildcard projection/
    );
    assert.throws(
      () => validateWildcards('SELECT a, b, * FROM pg_catalog.pg_class;'),
      /Forbidden wildcard projection/
    );
  });
});

test('SUITE 3: Catalog Physical Isolation & Safe Builtin Functions', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('3.1 All physical FROM and JOIN targets belong to explicit pg_catalog allowlist', () => {
    validatePhysicalCatalogs(sqlRaw);
  });

  await t.test('3.2 Controlled mutant: validatePhysicalCatalogs rejects application & auth tables', () => {
    assert.throws(
      () => validatePhysicalCatalogs('SELECT 1 FROM public.users;'),
      /Disallowed FROM\/JOIN source: public\.users/
    );
    assert.throws(
      () => validatePhysicalCatalogs('SELECT 1 FROM auth.users;'),
      /Disallowed FROM\/JOIN source: auth\.users/
    );
    assert.throws(
      () => validatePhysicalCatalogs('SELECT 1 FROM storage.objects;'),
      /Disallowed FROM\/JOIN source: storage\.objects/
    );
  });

  await t.test('3.3 All called functions are explicitly in pg_catalog allowlist', () => {
    validateBuiltinFunctions(sqlRaw);
  });

  await t.test('3.4 Controlled mutant: validateBuiltinFunctions rejects dangerous & unapproved helpers', () => {
    assert.throws(
      () => validateBuiltinFunctions("SELECT pg_catalog.pg_read_file('/etc/passwd');"),
      /Disallowed function call detected: pg_catalog\.pg_read_file/
    );
    assert.throws(
      () => validateBuiltinFunctions("SELECT dblink('host=evil', 'SELECT 1');"),
      /Disallowed function call detected: dblink/
    );
    assert.throws(
      () => validateBuiltinFunctions('SELECT public.custom_helper();'),
      /Disallowed function call detected: public\.custom_helper/
    );
  });

  await t.test('3.5 SQL grammar forms (COALESCE, CURRENT_USER, SESSION_USER) are not schema-qualified', () => {
    validateGrammarForms(sqlRaw);
  });

  await t.test('3.6 Controlled mutant: validateGrammarForms rejects pg_catalog.coalesce, current_user, session_user', () => {
    assert.throws(
      () => validateGrammarForms('SELECT pg_catalog.coalesce(a, b);'),
      /Forbidden qualified SQL grammar forms detected: pg_catalog\.coalesce/
    );
    assert.throws(
      () => validateGrammarForms('SELECT "pg_catalog"."current_user";'),
      /Forbidden qualified SQL grammar forms detected: "pg_catalog"."current_user"/
    );
    assert.throws(
      () => validateGrammarForms('SELECT pg_catalog . session_user;'),
      /Forbidden qualified SQL grammar forms detected: pg_catalog . session_user/
    );
  });
});

test('SUITE 4: Sensitive Protections, Bounded Bodies & Proconfig Filter', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('4.1 Sensitive catalog columns and AST node trees are protected', () => {
    validateSensitiveProtections(sqlRaw);
  });

  await t.test('4.2 Controlled mutant: validateSensitiveProtections rejects forbidden catalogs & deparsers', () => {
    assert.throws(
      () => validateSensitiveProtections('SELECT * FROM pg_catalog.pg_authid;'),
      /Forbidden sensitive catalog/
    );
    assert.throws(
      () => validateSensitiveProtections('SELECT pg_get_functiondef(1234);'),
      /Forbidden deparser helper/
    );
    assert.throws(
      () => validateSensitiveProtections('SELECT format_type(1234, -1);'),
      /Forbidden deparser helper/
    );
  });

  await t.test('4.3 Controlled mutant: validateSensitiveProtections rejects raw AST leakage', () => {
    assert.throws(
      () => validateSensitiveProtections('SELECT con.conbin AS raw_conbin FROM pg_catalog.pg_constraint con;'),
      /Unprotected raw sensitive AST node column leakage: conbin/
    );
    assert.throws(
      () => validateSensitiveProtections('SELECT p.polqual AS raw_polqual FROM pg_catalog.pg_policy p;'),
      /Unprotected raw sensitive AST node column leakage: polqual/
    );
    assert.throws(
      () => validateSensitiveProtections('SELECT ad.adbin AS raw_adbin FROM pg_catalog.pg_attrdef ad;'),
      /Unprotected raw sensitive AST node column leakage: adbin/
    );
  });

  await t.test('4.4 Controlled mutant: validateSensitiveProtections rejects unfiltered proconfig', () => {
    const leakProconfig = "SELECT p.proconfig FROM pg_catalog.pg_proc p;";
    assert.throws(
      () => validateSensitiveProtections(leakProconfig),
      /Unfiltered proconfig leakage/
    );
  });

  await t.test('4.5 Controlled mutant S1: validateSensitiveProtections rejects broad prosrc leak', () => {
    const leakProsrc = "SELECT p.prosrc FROM pg_catalog.pg_proc p;";
    assert.throws(
      () => validateSensitiveProtections(leakProsrc),
      /prosrc reference/i
    );
  });
});

test('SUITE 5: Fail-Closed Catalog Preflight Gate & CASE Guards', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('5.1 Type safety gate covers both typoutput and nonzero typmodout', () => {
    validateTypeSafetyGate(sqlRaw);
  });

  await t.test('5.2 Controlled mutant: validateTypeSafetyGate rejects weakened gate missing typmodout', () => {
    const weakenedSql = `
      WITH trusted_core_procs AS (
        SELECT p.oid FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace JOIN pg_catalog.pg_language l ON l.oid = p.prolang WHERE p.oid < 16384 AND n.nspname = 'pg_catalog' AND l.lanname IN ('internal', 'c')
      ),
      untrusted_types AS (
        SELECT t.oid FROM pg_catalog.pg_type t
        JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
        LEFT JOIN trusted_core_procs tcp_out ON tcp_out.proc_oid = t.typoutput
        WHERE tcp_out.proc_oid IS NULL
      ),
      type_safety_gate AS (
        SELECT (NOT EXISTS (SELECT 1 FROM untrusted_types)) AS preflight_passed
      )
      SELECT 1;
    `;
    assert.throws(
      () => validateTypeSafetyGate(weakenedSql),
      /untrusted_types must inspect pg_type\.typmodout/
    );
  });

  await t.test('5.3 Every deparser call is guarded directly by CASE WHEN gate.preflight_passed', () => {
    validateDeparserCaseGuards(sqlRaw);
  });

  await t.test('5.4 Controlled mutant: validateDeparserCaseGuards rejects unguarded deparser calls', () => {
    const unguardedExpr = `
      SELECT pg_catalog.pg_get_expr(con.conbin, con.conrelid) FROM pg_catalog.pg_constraint con;
    `;
    assert.throws(
      () => validateDeparserCaseGuards(unguardedExpr),
      /Unguarded deparser call/
    );
  });

  await t.test('5.5 Controlled mutant: validateDeparserCaseGuards rejects WHERE filter-only assumption', () => {
    const whereFilterOnly = `
      SELECT pg_catalog.pg_get_viewdef(c.oid, true)
      FROM pg_catalog.pg_class c
      CROSS JOIN type_safety_gate gate
      WHERE gate.preflight_passed;
    `;
    assert.throws(
      () => validateDeparserCaseGuards(whereFilterOnly),
      /Unguarded deparser call/
    );
  });

  await t.test('5.6 Trigger definition is guarded by both preflight_passed and trig.tgnargs = 0', () => {
    assert.match(
      sqlRaw,
      /WHEN\s+gate\.preflight_passed[\s\S]*?trig\.tgnargs\s*=\s*0[\s\S]*?THEN\s+pg_catalog\.pg_get_triggerdef/i,
      'pg_get_triggerdef must be guarded by gate.preflight_passed and trig.tgnargs = 0'
    );
  });
});

test('SUITE 6: Target Whitelists, Signatures & Catalog Discovery Contract', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('6.1 All target routines, policy tables, checks, defaults, view, and trigger are whitelisted', () => {
    validateTargetWhitelists(sqlRaw);
  });

  await t.test('6.2 Controlled mutant: validateTargetWhitelists detects missing routine signature', () => {
    const mutatedSql = sqlRaw.replace('confirm_checkout_order(uuid,uuid,text,timestamptz)', 'confirm_checkout_order()');
    assert.throws(
      () => validateTargetWhitelists(mutatedSql),
      /Unauthorized target routine signature/
    );
  });

  await t.test('6.3 Controlled mutant: validateTargetWhitelists detects missing check constraint', () => {
    const mutatedSql = sqlRaw.replace('enrollments_enrollment_source_check', 'synthetic_check');
    assert.throws(
      () => validateTargetWhitelists(mutatedSql),
      /Unauthorized target check constraint/
    );
  });

  await t.test('6.4 Migration history uses catalog discovery only and never reads table rows', () => {
    validateMigrationDiscovery(sqlRaw);
  });

  await t.test('6.5 Controlled mutant: validateMigrationDiscovery rejects direct query on schema_migrations', () => {
    assert.throws(
      () => validateMigrationDiscovery('SELECT version FROM supabase_migrations.schema_migrations;'),
      /Forbidden physical row read from supabase_migrations/
    );
    assert.throws(
      () => validateMigrationDiscovery('SELECT * FROM schema_migrations;'),
      /Forbidden physical row read from schema_migrations/
    );
  });

  await t.test('6.6 Routine matching enforces exact argument types via jsonb comparison with schema check', () => {
    assert.match(
      sqlRaw,
      /COALESCE\s*\(\s*\(\s*SELECT\s+pg_catalog\.jsonb_agg\s*\([\s\S]*?'schema',\s*at_ns\.nspname[\s\S]*?\)\s*=\s*spec\.target_arg_types/i,
      'Target routines must be matched by schema, proname, and JSONB argument schema+name objects'
    );
  });

  await t.test('6.7 Default absence is explicitly handled with CATALOG_INCONSISTENT distinction', () => {
    assert.match(
      sqlRaw,
      /WHEN\s+NOT\s+COALESCE\(a\.atthasdef,\s*false\)\s+AND\s+ad\.adbin\s+IS\s+NULL\s+THEN\s+'DEFAULT_ABSENT'/i,
      'Columns without default must report status DEFAULT_ABSENT when both atthasdef and adbin are absent'
    );
    assert.match(
      sqlRaw,
      /CATALOG_INCONSISTENT/i,
      'Contradictory default presence flags must report CATALOG_INCONSISTENT'
    );
  });

  await t.test('6.8 All array aggregations enforce deterministic ORDER BY', () => {
    const aggCalls = extractFunctionCalls(sqlRaw, 'jsonb_agg');
    assert.ok(aggCalls.length >= 8, `Expected at least 8 jsonb_agg calls, found ${aggCalls.length}`);
    for (const callArg of aggCalls) {
      assert.match(callArg, /\bORDER\s+BY\b/i, `jsonb_agg call must contain ORDER BY: ${callArg.slice(0, 60)}...`);
    }
  });

  await t.test('6.9 JSON payload root keys and counts cover all target sections including policy_tables', () => {
    const rootKeys = [
      "'meta'",
      "'preflight_gate'",
      "'counts'",
      "'routines'",
      "'policy_tables'",
      "'policies'",
      "'check_constraints'",
      "'default_expressions'",
      "'view_definitions'",
      "'trigger_definitions'",
      "'migration_history_discovery'"
    ];
    for (const key of rootKeys) {
      assert.ok(sqlRaw.includes(key), `Root payload must contain key ${key}`);
    }

    const countKeys = [
      "'routines_count'",
      "'policy_tables_count'",
      "'policies_count'",
      "'check_constraints_count'",
      "'default_expressions_count'",
      "'view_definitions_count'",
      "'trigger_definitions_count'",
      "'migration_history_columns_count'"
    ];
    for (const countKey of countKeys) {
      assert.ok(sqlRaw.includes(countKey), `Counts object must contain key ${countKey}`);
    }
  });

  await t.test('6.10 Policy tables status accounts for every target table with policy_count and status', () => {
    assert.match(sqlRaw, /\bpolicy_tables_status\s+AS\s*\([\s\S]*?policy_count[\s\S]*?NO_POLICIES/i,
      'policy_tables_status must project policy_count and handle NO_POLICIES status');
  });

  await t.test('6.11 Routine projection includes bounded length and hash for transport verification', () => {
    assert.match(sqlRaw, /\bpg_catalog\.length\(p\.prosrc\)\s+ELSE\s+NULL\s+END\s+AS\s+source_body_char_length/i,
      'Routines must project source_body_char_length');
    assert.match(sqlRaw, /\bpg_catalog\.md5\(p\.prosrc\)\s+ELSE\s+NULL\s+END\s+AS\s+source_body_hash/i,
      'Routines must project source_body_hash');
  });
});

test('SUITE 7: Guide Privacy Directives, Transport Instructions & Safety Protocols', async (t) => {
  const guide = fs.readFileSync(GUIDE_PATH, 'utf8');

  await t.test('7.1 Guide is in Bahasa Indonesia and targets e17course-staging', () => {
    assert.match(guide, /e17course-staging/, 'Guide must explicitly name e17course-staging');
    assert.match(guide, /Panduan Eksekusi Audit Definisi Database Staging/i, 'Guide must have Indonesian header');
    assert.match(guide, /170000\s*<=\s*server_version_num\s*<\s*180000|PostgreSQL 17/i, 'Guide must mention PostgreSQL 17 version boundary');
    assert.match(guide, /DITERIMA UNTUK PENGAMBILAN DEFINISI TERBATAS|MENUNGGU REVIEW KOORDINATOR|AWAITING COORDINATOR REVIEW/i, 'Guide must state document status');
    assert.match(guide, /DATABASE BELUM DIAUDIT/i, 'Guide must state database is not yet audited');
  });

  await t.test('7.2 Guide warns that dbname postgres does not verify project identity', () => {
    assert.match(guide, /postgres.*TIDAK MEMBUKTIKAN/i, 'Guide must warn that dbname postgres alone is insufficient');
  });

  await t.test('7.3 Guide mandates operator local private review and redaction before sharing', () => {
    assert.match(guide, /meredaksi|redaksi/i, 'Guide must mandate redaction of sensitive definitions');
    assert.match(guide, /di luar repositori/i, 'Guide must mandate saving/reviewing outside git repo');
    assert.match(guide, /Tidak Ada Jaminan Bebas Rahasia|tidak menjamin.*bebas/i, 'Guide must warn no regex/manual review guarantees secret-free');
  });

  await t.test('7.4 Guide specifies Copy JSON -> Notepad UTF-8 transport and notes CSV(5) failure', () => {
    assert.match(guide, /Copy JSON/i, 'Guide must specify Copy JSON transport');
    assert.match(guide, /Notepad.*UTF-8/i, 'Guide must specify Notepad UTF-8');
    assert.match(guide, /UNDETERMINED/i, 'Guide must note CSV(5) failure cause is undetermined');
    assert.match(guide, /grid cell view|tabel kisi browser/i, 'Guide must forbid copying from browser grid');
  });

  await t.test('7.5 Guide explicitly forbids uploading .env, passwords, or service_role key', () => {
    assert.match(guide, /\.env/i, 'Guide must forbid .env');
    assert.match(guide, /service_role/i, 'Guide must forbid service_role key');
  });

  await t.test('7.6 Guide contains fail-safe error handling protocols', () => {
    assert.match(guide, /Dilarang Menaikkan Hak Akses/i, 'Must forbid manual grant elevation');
    assert.match(guide, /Dilarang Mematikan RLS/i, 'Must forbid disabling RLS');
    assert.match(guide, /Dilarang Mengeksekusi Draf Migrasi/i, 'Must forbid executing draft migrations');
  });

  await t.test('7.7 Guide documents DB-A3 limitations, open blocking items and preflight-false handling', () => {
    assert.match(guide, /enrollments\.tier/i, 'Guide must document missing tier column limitation');
    assert.match(guide, /TERBUKA|BLOCKING/i, 'Guide must document open blocking items');
    assert.match(guide, /preflight_passed\s*=\s*false/i, 'Guide must explain preflight_passed = false is valid fail-closed export');
  });
});

test('SUITE 8: Comprehensive Mutation Regression Matrix (Review 1 & Review 2 Invariants)', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  // Verify good query passes all guards first
  checkAllGuards(sqlRaw);

  const reviewMutations = [
    // Review 1 mutations
    {
      id: 'R1-A1',
      desc: 'extra unapproved routine cannot retain all approved targets and escape guards',
      before: "('public', 'confirm_checkout_order',",
      after: "('public', 'unapproved_routine', 'public.unapproved_routine()', '[]'::jsonb),\n        ('public', 'confirm_checkout_order',"
    },
    {
      id: 'R1-A2',
      desc: 'extra unapproved policy table cannot retain whitelist and escape guards',
      before: "('public', 'chat_rooms'),",
      after: "('public', 'private_other_table'),\n        ('public', 'chat_rooms'),"
    },
    {
      id: 'R1-A3',
      desc: 'extra unapproved default target cannot escape guards',
      before: "('public', 'users', 'portfolio_status'),",
      after: "('public', 'users', 'private_extra_default'),\n        ('public', 'users', 'portfolio_status'),"
    },
    {
      id: 'R1-B1',
      desc: 'disabling type rejection predicate must fail even if output column names remain',
      before: 'WHERE tcp_out.proc_oid IS NULL\n       OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)',
      after: 'WHERE false'
    },
    {
      id: 'R1-B2',
      desc: 'removing trusted core namespace requirement must fail',
      before: "AND n.nspname = 'pg_catalog'\n      AND l.lanname IN ('internal', 'c')",
      after: "AND true\n      AND l.lanname IN ('internal', 'c')"
    },
    {
      id: 'R1-B3',
      desc: 'removing trusted core language requirement must fail',
      before: "AND l.lanname IN ('internal', 'c')",
      after: 'AND true'
    },
    {
      id: 'R1-C1',
      desc: 'inverted preflight CASE must fail, not just contain marker',
      before: 'WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN',
      after: 'WHEN NOT gate.preflight_passed AND p.polqual IS NOT NULL THEN'
    },
    {
      id: 'R1-C2',
      desc: 'preflight OR true must fail',
      before: 'WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN',
      after: 'WHEN gate.preflight_passed OR true AND p.polqual IS NOT NULL THEN'
    },
    {
      id: 'R1-D1',
      desc: 'language-guarded prosrc addition outside authorized target join must fail',
      before: "'routines', sec.routines,",
      after: "'routines', sec.routines,\n    'unapproved_sources', (SELECT pg_catalog.jsonb_agg(CASE WHEN p.prosqlbody IS NULL AND l.lanname IN ('sql', 'plpgsql') THEN p.prosrc ELSE NULL END ORDER BY p.oid) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang),"
    },
    // Review 2 mutations
    {
      id: 'R2-R1',
      desc: 'routine actual name must agree with signature label',
      before: "('public', 'get_user_role', 'public.get_user_role(uuid)',",
      after: "('public', 'unapproved_reader', 'public.get_user_role(uuid)',"
    },
    {
      id: 'R2-R2',
      desc: 'routine actual schema must be public, not just label',
      before: "('public', 'ensure_marketing_profile', 'public.ensure_marketing_profile()',",
      after: "('auth', 'ensure_marketing_profile', 'public.ensure_marketing_profile()',"
    },
    {
      id: 'R2-R3',
      desc: 'routine actual argument type schema must match reviewed tuple',
      before: "('public', 'get_user_role', 'public.get_user_role(uuid)', '[{\"name\":\"uuid\",\"schema\":\"pg_catalog\"}]'::jsonb)",
      after: "('public', 'get_user_role', 'public.get_user_role(uuid)', '[{\"name\":\"uuid\",\"schema\":\"other_schema\"}]'::jsonb)"
    },
    {
      id: 'R2-R4',
      desc: 'duplicate permitted routine must not replace another required routine',
      before: "('public', 'app_my_role', 'public.app_my_role()', '[]'::jsonb),",
      after: "('public', 'app_is_admin', 'public.app_is_admin()', '[]'::jsonb),"
    },
    {
      id: 'R2-P1',
      desc: 'duplicate permitted policy table must not replace required table',
      before: "('public', 'messages'),",
      after: "('public', 'chat_rooms'),"
    },
    {
      id: 'R2-D1',
      desc: 'default tuple must verify schema and table, not just column',
      before: "('public', 'users', 'portfolio_status'),",
      after: "('auth', 'private_other_table', 'portfolio_status'),"
    },
    {
      id: 'R2-D2',
      desc: 'duplicate permitted column must not replace required default target',
      before: "('public', 'users', 'role'),",
      after: "('public', 'enrollments', 'status'),"
    },
    {
      id: 'R2-C1',
      desc: 'CHECK tuple must verify schema and table, not just constraint name',
      before: "('public', 'enrollments', 'enrollments_enrollment_source_check'),",
      after: "('auth', 'private_other_table', 'enrollments_enrollment_source_check'),"
    },
    {
      id: 'R2-T1',
      desc: 'trigger tuple must verify schema too',
      before: "('public', 'users', 'guard_users_role_trg')",
      after: "('auth', 'users', 'guard_users_role_trg')"
    },
    {
      id: 'R2-G1',
      desc: 'rejection predicate must be complete, not a permitted prefix followed by AND false',
      before: 'WHERE tcp_out.proc_oid IS NULL\n       OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)',
      after: 'WHERE tcp_out.proc_oid IS NULL\n       OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL) AND false'
    },
    {
      id: 'R2-G2',
      desc: 'global type audit must not narrow namespace to core types',
      before: 'JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace\n    LEFT JOIN trusted_core_procs tcp_out',
      after: "JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace AND tn.nspname = 'pg_catalog'\n    LEFT JOIN trusted_core_procs tcp_out"
    },
    {
      id: 'R2-G3',
      desc: 'trusted core predicate must not be widened by OR true',
      before: 'WHERE p.oid < 16384',
      after: 'WHERE p.oid < 16384 OR true'
    },
    {
      id: 'R2-E1',
      desc: 'preflight equality false must not count as positive guard',
      before: 'WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN',
      after: 'WHEN gate.preflight_passed = false AND p.polqual IS NOT NULL THEN'
    },
    {
      id: 'R2-E2',
      desc: 'parenthesized NOT preflight must not count as positive guard',
      before: 'WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN',
      after: 'WHEN NOT (gate.preflight_passed) AND p.polqual IS NOT NULL THEN'
    },
    {
      id: 'R2-E3',
      desc: 'preflight IS NOT TRUE must not count as positive guard',
      before: 'WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN',
      after: 'WHEN gate.preflight_passed IS NOT TRUE AND p.polqual IS NOT NULL THEN'
    },
    {
      id: 'R2-S1',
      desc: 'guarded broad prosrc subquery inside routine CTE is still unapproved',
      before: "'SOURCE_BODY_ONLY' AS source_type,",
      after: "(SELECT pg_catalog.jsonb_agg(CASE WHEN p2.oid IS NOT NULL AND p2.prokind = 'f' AND p2.prosqlbody IS NULL AND l2.lanname IN ('sql', 'plpgsql') THEN p2.prosrc ELSE NULL END ORDER BY p2.oid) FROM pg_catalog.pg_proc p2 JOIN pg_catalog.pg_language l2 ON l2.oid = p2.prolang) AS unapproved_sources,\n      'SOURCE_BODY_ONLY' AS source_type,"
    },
    // Review 3 mutations
    {
      id: 'R3-J1',
      desc: 'actual routine-name JOIN must remain bound to the approved target',
      before: 'AND p.proname = spec.target_name',
      after: 'AND true'
    },
    {
      id: 'R3-J2',
      desc: 'actual routine-argument comparison must not be replaced by always-nonnull check',
      before: ') = spec.target_arg_types',
      after: ') IS NOT NULL'
    },
    {
      id: 'R3-T1',
      desc: 'typmod handler JOIN must not accidentally inspect typoutput instead',
      before: 'tcp_mod.proc_oid = t.typmodout',
      after: 'tcp_mod.proc_oid = t.typoutput'
    },
    {
      id: 'R3-G1',
      desc: 'computed preflight flag must not be widened by OR true',
      before: '(NOT EXISTS (SELECT 1 FROM untrusted_types)) AS preflight_passed',
      after: '(NOT EXISTS (SELECT 1 FROM untrusted_types)) OR true AS preflight_passed'
    },
    {
      id: 'R3-C1',
      desc: 'direct CASE preflight <> true is not a positive gate',
      before: 'WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN',
      after: 'WHEN gate.preflight_passed <> true AND p.polqual IS NOT NULL THEN'
    },
    {
      id: 'R3-S1',
      desc: 'source-body CASE must enforce whole guard, not allow appended OR true',
      before: "WHEN p.oid IS NOT NULL AND p.prokind = 'f' AND p.prosqlbody IS NULL AND l.lanname IN ('sql', 'plpgsql') THEN\n          p.prosrc",
      after: "WHEN p.oid IS NOT NULL AND p.prokind = 'f' AND p.prosqlbody IS NULL AND l.lanname IN ('sql', 'plpgsql') OR true THEN\n          p.prosrc"
    }
  ];

  for (const mut of reviewMutations) {
    await t.test(`8.${mut.id}: ${mut.desc}`, () => {
      assert.equal(sqlRaw.split(mut.before).length - 1, 1, `unique anchor for ${mut.id}`);
      const changed = sqlRaw.replace(mut.before, mut.after);
      assert.notEqual(changed, sqlRaw);
      assert.throws(() => checkAllGuards(changed), `Guard set must reject mutation ${mut.id}`);
    });
  }
});
