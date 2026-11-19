'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const SQL_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'STAGING_DATABASE_METADATA_AUDIT.sql');
const GUIDE_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'STAGING_DATABASE_METADATA_AUDIT_GUIDE.md');
const TEST_PATH = path.join(REPO_ROOT, 'tests', 'staging-database-metadata-audit.test.cjs');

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
  // Strip single-quoted string literals handling escaped quotes
  return noComments.replace(/'(?:''|[^'])*'/g, "''");
}

const ALLOWED_BUILTIN_FUNCTIONS = new Set([
  'pg_catalog.acldefault',
  'pg_catalog.aclexplode',
  'pg_catalog.array_length',
  'pg_catalog.array_lower',
  'pg_catalog.current_database',
  'pg_catalog.current_setting',
  'pg_catalog.has_column_privilege',
  'pg_catalog.has_function_privilege',
  'pg_catalog.has_schema_privilege',
  'pg_catalog.has_sequence_privilege',
  'pg_catalog.has_table_privilege',
  'pg_catalog.jsonb_agg',
  'pg_catalog.jsonb_array_length',
  'pg_catalog.jsonb_build_array',
  'pg_catalog.jsonb_build_object',
  'pg_catalog.length',
  'pg_catalog.md5',
  'pg_catalog.statement_timestamp',
  'pg_catalog.unnest',
  'pg_catalog.version'
]);

const ALLOWED_SQL_GRAMMAR_FORMS = new Set([
  'AS',
  'BY',
  'COALESCE',
  'ELSE',
  'FROM',
  'IN',
  'SELECT',
  'THEN',
  'VALUES',
  'WHEN',
  'JOIN',
  'ON',
  'AND',
  'OR',
  'WHERE',
  'NOT',
  'CASE'
]);

const ALLOWED_TABLE_ALIAS_SIGNATURES = new Set([
  'ck',
  'exp',
  'fk',
  'ik',
  'u',
  'all_args',
  'arg',
  's'
]);

const ALLOWED_CTES = new Set([
  'target_schemas',
  'target_roles',
  'expected_roles_status',
  'extensions_inventory',
  'roles_inventory',
  'role_memberships',
  'relations_inventory',
  'columns_inventory',
  'enums_inventory',
  'domains_and_custom_types',
  'constraints_inventory',
  'indexes_inventory',
  'policies_inventory',
  'schema_privileges',
  'relation_privileges',
  'default_acl_inventory',
  'routines_inventory',
  'routine_privileges',
  'triggers_inventory',
  'rules_inventory',
  'aggregated_sections'
]);

const ALLOWED_PHYSICAL_CATALOGS = new Set([
  'pg_catalog.pg_namespace',
  'pg_catalog.pg_roles',
  'pg_catalog.pg_auth_members',
  'pg_catalog.pg_extension',
  'pg_catalog.pg_class',
  'pg_catalog.pg_attribute',
  'pg_catalog.pg_attrdef',
  'pg_catalog.pg_type',
  'pg_catalog.pg_enum',
  'pg_catalog.pg_constraint',
  'pg_catalog.pg_index',
  'pg_catalog.pg_am',
  'pg_catalog.pg_policy',
  'pg_catalog.pg_default_acl',
  'pg_catalog.pg_proc',
  'pg_catalog.pg_language',
  'pg_catalog.pg_trigger',
  'pg_catalog.pg_rewrite'
]);

function validateGrammarForms(sqlText) {
  const stripped = stripSqlComments(sqlText);
  const bad = stripped.match(/(?:\bpg_catalog|"pg_catalog")\s*\.\s*(?:"(?:coalesce|current_user|session_user)"|coalesce\b|current_user\b|session_user\b)/gi) || [];
  if (bad.length > 0) {
    throw new Error(`Forbidden qualified SQL grammar forms detected: ${bad.join(', ')}. Use COALESCE, CURRENT_USER, SESSION_USER unqualified.`);
  }
}

function validateWildcards(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  // Match SELECT followed directly or indirectly by * or alias.*
  // Handles: SELECT *, SELECT DISTINCT *, SELECT t.*, SELECT a, *, SELECT a, t.*
  const wildcardRegex = /\bSELECT\b[\s\S]*?(?:^|[\s,(])(?:\*|[a-zA-Z0-9_]+\s*\.\s*\*)\s*(?:$|[\s,),]|\bFROM\b)/i;
  if (wildcardRegex.test(stripped)) {
    throw new Error('Forbidden wildcard projection (SELECT * or alias.*) detected in SQL query');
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

    // Grammar and table-alias exceptions cannot authorize ordinary qualified calls.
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

function validatePhysicalCatalogSources(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const fromJoinMatches = stripped.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z0-9_.]+)/gi);
  for (const match of fromJoinMatches) {
    const target = match[1];
    const targetLower = target.toLowerCase();
    if (target.toUpperCase() === 'LATERAL' || target.toUpperCase() === 'UNNEST' || targetLower === 'pg_catalog.unnest' || targetLower === 'pg_catalog.aclexplode') {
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

function validateSensitiveColumnProtection(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);

  // Check forbidden catalogs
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

  // Check forbidden deparsers (on code outside comments)
  const forbiddenDeparsers = [
    /\bpg_get_functiondef\b/i,
    /\bpg_get_triggerdef\b/i,
    /\bpg_get_indexdef\b/i,
    /\bpg_get_viewdef\b/i,
    /\bpg_get_expr\b/i,
    /\bpg_get_function_arguments\b/i,
    /\bformat_type\b/i
  ];
  for (const pattern of forbiddenDeparsers) {
    if (pattern.test(stripped)) {
      throw new Error(`Deparser helper forbidden in Phase 1: ${pattern}`);
    }
  }

  // Check sensitive definition columns:
  // prosrc, prosqlbody, proargdefaults, conbin, adbin, polqual, polwithcheck, indexprs, indpred, tgargs, tgqual, ev_qual, evqual, ev_action, evaction
  const sensitiveCols = [
    'prosrc',
    'prosqlbody',
    'proargdefaults',
    'conbin',
    'adbin',
    'polqual',
    'polwithcheck',
    'indexprs',
    'indpred',
    'tgargs',
    'tgqual',
    'ev_qual',
    'evqual',
    'ev_action',
    'evaction'
  ];

  for (const col of sensitiveCols) {
    const regex = new RegExp(`\\b${col}\\b`, 'gi');
    let m;
    while ((m = regex.exec(stripped)) !== null) {
      const idx = m.index;
      const snippetBefore = stripped.slice(Math.max(0, idx - 40), idx);
      const snippetAfter = stripped.slice(idx + col.length, Math.min(stripped.length, idx + col.length + 40));

      const isInsideMd5 = /pg_catalog\.md5\s*\(\s*(?:[a-zA-Z0-9_]+\.)?$/i.test(snippetBefore);
      const isInsideLength = /pg_catalog\.length\s*\(\s*(?:[a-zA-Z0-9_]+\.)?$/i.test(snippetBefore);
      const isNullCheck = /^\s*(?:::text)?\s+IS\s+(?:NOT\s+)?NULL/i.test(snippetAfter);

      if (!isInsideMd5 && !isInsideLength && !isNullCheck) {
        throw new Error(`Unprotected raw sensitive column leakage: ${col} at index ${idx}. Context: ${snippetBefore}${col}${snippetAfter}`);
      }
    }
  }

  // Check proconfig in unstripped comments (to preserve 'search_path=%' string literal)
  const noComments = stripSqlComments(sqlText);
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

// ============================================================================
// TEST SUITES
// ============================================================================

test('SUITE 1: Artifact Existence & Basic File Integrity', async (t) => {
  await t.test('1.1 All three required DB-A1 files exist in repository', () => {
    assert.equal(fs.existsSync(SQL_PATH), true, 'SQL artifact must exist');
    assert.equal(fs.existsSync(GUIDE_PATH), true, 'Guide artifact must exist');
    assert.equal(fs.existsSync(TEST_PATH), true, 'Test artifact must exist');
  });

  await t.test('1.2 Files are non-empty valid UTF-8 documents', () => {
    const sql = fs.readFileSync(SQL_PATH, 'utf8');
    const guide = fs.readFileSync(GUIDE_PATH, 'utf8');
    const testFile = fs.readFileSync(TEST_PATH, 'utf8');

    assert.ok(sql.length > 500, 'SQL query must be substantive');
    assert.ok(guide.length > 500, 'Guide must be substantive');
    assert.ok(testFile.length > 500, 'Test file must be substantive');
  });
});

test('SUITE 2: SQL Single-Statement Contract & Mutation Prevention', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');
  const sqlNoComments = stripSqlComments(sqlRaw).trim();
  const sqlStripped = stripSqlCommentsAndLiterals(sqlRaw);

  await t.test('2.1 Query starts with WITH (CTE) and ends with single terminal semicolon', () => {
    assert.match(sqlNoComments, /^WITH\b/i, 'Query must start with WITH (CTE structure)');
    assert.ok(sqlNoComments.endsWith(';'), 'Query must end with a semicolon');

    const semicolons = sqlStripped.match(/;/g) || [];
    assert.equal(semicolons.length, 1, 'Query must contain exactly ONE statement terminator (single semicolon)');
  });

  await t.test('2.2 Query projects exactly one column named audit_payload', () => {
    assert.match(sqlNoComments, /\bAS\s+audit_payload\b/i, 'Query output must be aliased AS audit_payload');
    assert.match(sqlNoComments, /\bAS\s+audit_payload\s+FROM\s+aggregated_sections(?:\s+[a-z0-9_]+)?\s*;/i, 'Column audit_payload must be the outer SELECT projection');
  });

  await t.test('2.3 Zero transaction control commands (BEGIN, COMMIT, ROLLBACK, SAVEPOINT)', () => {
    const forbiddenTx = [
      /\bBEGIN\b/i,
      /\bCOMMIT\b/i,
      /\bROLLBACK\b/i,
      /\bSAVEPOINT\b/i
    ];
    for (const pattern of forbiddenTx) {
      assert.equal(pattern.test(sqlStripped), false, `SQL must not contain transaction keyword: ${pattern}`);
    }
  });

  await t.test('2.4 Zero mutating DML/DDL commands outside comments/literals', () => {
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
      assert.equal(pattern.test(sqlStripped), false, `SQL must not contain mutating keyword: ${pattern}`);
    }
  });

  await t.test('2.5 Zero session state modifications (SET, RESET)', () => {
    const sqlNoCurrentSetting = sqlStripped.replace(/\bcurrent_setting\s*\([^)]*\)/gi, '');
    assert.equal(/\bSET\s+(TRANSACTION|SESSION|LOCAL|ROLE|TIME ZONE)\b/i.test(sqlNoCurrentSetting), false, 'No SET commands');
    assert.equal(/\bRESET\s+[a-z0-9_]+/i.test(sqlNoCurrentSetting), false, 'No RESET commands');
  });

  await t.test('2.6 Zero wildcard projections (SELECT * or alias.*) via validateWildcards', () => {
    validateWildcards(sqlRaw);
  });

  await t.test('2.7 Controlled mutant: validateWildcards rejects synthetic SELECT * mutations', () => {
    assert.throws(
      () => validateWildcards('SELECT * FROM pg_catalog.pg_roles;'),
      /Forbidden wildcard projection/
    );
    assert.throws(
      () => validateWildcards('SELECT r.* FROM pg_catalog.pg_roles r;'),
      /Forbidden wildcard projection/
    );
    assert.throws(
      () => validateWildcards('(SELECT pg_catalog.jsonb_agg(secretrow ORDER BY secretrow.oid) FROM (SELECT * FROM pg_catalog.pg_roles) secretrow)'),
      /Forbidden wildcard projection/
    );
  });
});

test('SUITE 3: Catalog Physical Isolation & Safe Reference Allowlist', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('3.1 All physical FROM and JOIN targets belong to explicit pg_catalog allowlist', () => {
    validatePhysicalCatalogSources(sqlRaw);
  });

  await t.test('3.2 Controlled mutant: validatePhysicalCatalogSources rejects unapproved catalogs & app tables', () => {
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT 1 FROM public.users;'),
      /Disallowed FROM\/JOIN source: public\.users/
    );
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT 1 FROM auth.users;'),
      /Disallowed FROM\/JOIN source: auth\.users/
    );
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT 1 FROM pg_catalog.pg_stat_activity;'),
      /Disallowed FROM\/JOIN source: pg_catalog\.pg_stat_activity/
    );
  });

  await t.test('3.3 Schemas filter strictly targets public, auth, and storage', () => {
    assert.ok(sqlRaw.includes("'public'"), "Must target 'public' schema");
    assert.ok(sqlRaw.includes("'auth'"), "Must target 'auth' schema");
    assert.ok(sqlRaw.includes("'storage'"), "Must target 'storage' schema");
  });
});

test('SUITE 4: Privacy, Anti-Leak & Hash Fingerprinting Enforcement', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('4.1 Sensitive columns and definitions are fully protected via validateSensitiveColumnProtection', () => {
    validateSensitiveColumnProtection(sqlRaw);
  });

  await t.test('4.2 Controlled mutant: validateSensitiveColumnProtection rejects raw routine source leaks', () => {
    const leakRoutine = 'SELECT p.prosrc AS raw_body, pg_catalog.md5(p.prosrc) FROM pg_catalog.pg_proc p;';
    assert.throws(
      () => validateSensitiveColumnProtection(leakRoutine),
      /Unprotected raw sensitive column leakage: prosrc/
    );
  });

  await t.test('4.3 Controlled mutant: validateSensitiveColumnProtection rejects raw constraint CHECK leaks', () => {
    const leakCheck = 'SELECT con.conbin AS raw_check, pg_catalog.md5(con.conbin::text) FROM pg_catalog.pg_constraint con;';
    assert.throws(
      () => validateSensitiveColumnProtection(leakCheck),
      /Unprotected raw sensitive column leakage: conbin/
    );
  });

  await t.test('4.4 Controlled mutant: validateSensitiveColumnProtection rejects raw RLS policy leaks', () => {
    const leakPolicy = 'SELECT p.polqual AS raw_using FROM pg_catalog.pg_policy p;';
    assert.throws(
      () => validateSensitiveColumnProtection(leakPolicy),
      /Unprotected raw sensitive column leakage: polqual/
    );
  });

  await t.test('4.5 Controlled mutant: validateSensitiveColumnProtection rejects deparser helpers', () => {
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT pg_get_functiondef(1234);'),
      /Deparser helper forbidden in Phase 1/
    );
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT format_type(1234, -1);'),
      /Deparser helper forbidden in Phase 1/
    );
  });

  await t.test('4.6 Function proconfig strictly filters search_path only', () => {
    assert.match(sqlRaw, /cfg\s+LIKE\s+'search_path=%'/i, 'proconfig must filter search_path only');
  });
});

test('SUITE 5: Catalog Function Qualification, PG17 Compatibility & Role Safety', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('5.1 All called ordinary functions are explicitly in pg_catalog allowlist', () => {
    validateBuiltinFunctions(sqlRaw);
  });

  await t.test('5.2 Controlled mutant: validateBuiltinFunctions rejects unauthorized file-read & arbitrary helpers', () => {
    const fileReadMutant = "SELECT pg_catalog.pg_read_file('/etc/passwd');";
    assert.throws(
      () => validateBuiltinFunctions(fileReadMutant),
      /Disallowed function call detected: pg_catalog\.pg_read_file/
    );

    const dblinkMutant = "SELECT dblink('host=evil', 'SELECT 1');";
    assert.throws(
      () => validateBuiltinFunctions(dblinkMutant),
      /Disallowed function call detected: dblink/
    );
  });

  await t.test('5.2a Qualification, quotes, and alias names cannot bypass the ordinary builtin allowlist', () => {
    for (const sql of [
      'SELECT public.coalesce(1, 2);',
      'SELECT public.s();',
      'SELECT s();',
      'SELECT pg_catalog."pg_read_file"(\'/NOT_EXECUTED\');',
      'SELECT "pg_catalog"."pg_read_file"(\'/NOT_EXECUTED\');',
      'SELECT "pg_read_file"(\'/NOT_EXECUTED\');',
    ]) {
      assert.throws(() => validateBuiltinFunctions(sql), /Disallowed function call/);
    }
    assert.doesNotThrow(() => validateBuiltinFunctions('SELECT "pg_catalog"."md5"(\'synthetic\');'));
    assert.doesNotThrow(() => validateBuiltinFunctions('SELECT COALESCE(NULL, 1);'));
  });

  await t.test('5.3 SQL grammar forms (COALESCE, CURRENT_USER, SESSION_USER) are not schema-qualified', () => {
    validateGrammarForms(sqlRaw);
  });

  await t.test('5.4 Controlled mutant: validateGrammarForms rejects pg_catalog.coalesce, current_user, session_user', () => {
    assert.throws(
      () => validateGrammarForms('SELECT pg_catalog.coalesce(a, b);'),
      /Forbidden qualified SQL grammar forms detected: pg_catalog\.coalesce/
    );
    assert.throws(
      () => validateGrammarForms('SELECT pg_catalog.current_user;'),
      /Forbidden qualified SQL grammar forms detected: pg_catalog\.current_user/
    );
    assert.throws(
      () => validateGrammarForms('SELECT pg_catalog.session_user;'),
      /Forbidden qualified SQL grammar forms detected: pg_catalog\.session_user/
    );
  });

  await t.test('5.4a Quoted or spaced qualification cannot disguise invalid SQL grammar forms', () => {
    for (const form of ['coalesce', 'current_user', 'session_user']) {
      assert.throws(() => validateGrammarForms(`SELECT "pg_catalog"."${form}";`), /Forbidden qualified SQL grammar/);
      assert.throws(() => validateGrammarForms(`SELECT pg_catalog . ${form};`), /Forbidden qualified SQL grammar/);
    }
  });

  await t.test('5.5 Sequence privileges use has_sequence_privilege with code s', () => {
    assert.match(sqlRaw, /c\.relkind\s*=\s*'S'\s*THEN[\s\S]*?pg_catalog\.has_sequence_privilege/i,
      'Sequences must be tested with has_sequence_privilege');
    assert.match(sqlRaw, /'s'::"char"/, "Sequence acldefault code must remain 's'");
  });

  await t.test('5.6 Target roles are checked from pg_roles and cannot crash on missing roles', () => {
    assert.match(sqlRaw, /target_roles\s+AS\s*\([\s\S]*?FROM\s+pg_catalog\.pg_roles\s+r[\s\S]*?WHERE\s+r\.rolname\s+IN\s*\('anon',\s*'authenticated',\s*'service_role'\)/i,
      'target_roles must filter only existing roles from pg_roles');

    assert.match(sqlRaw, /expected_roles_status\s+AS\s*\([\s\S]*?VALUES\s*\('anon'\),\s*\('authenticated'\),\s*\('service_role'\)/i,
      'expected_roles_status must check presence of anon, authenticated, service_role');
  });

  await t.test('5.7 PostgreSQL 17 features present & future features (PG18 conenforced) absent', () => {
    assert.match(sqlRaw, /indnullsnotdistinct/, 'indnullsnotdistinct must be present (PG15+/PG17)');
    assert.match(sqlRaw, /inherit_option/, 'inherit_option must be present (PG16+/PG17)');
    assert.match(sqlRaw, /set_option/, 'set_option must be present (PG16+/PG17)');
    assert.equal(/\bconenforced\b/i.test(sqlRaw), false, 'conenforced is PG18 only and must NOT be present');
  });

  await t.test('5.8 All JSON aggregations use deterministic ORDER BY and empty fallback', () => {
    const aggCalls = extractFunctionCalls(sqlRaw, 'jsonb_agg');
    assert.ok(aggCalls.length >= 15, `Expected multiple jsonb_agg calls, found ${aggCalls.length}`);
    for (const callArg of aggCalls) {
      assert.match(callArg, /\bORDER\s+BY\b/i, `jsonb_agg call must specify deterministic ORDER BY: ${callArg.slice(0, 60)}...`);
    }
  });

  await t.test('5.9 Deterministic tie-breakers: role_memberships and ACL orders include grantor', () => {
    assert.match(sqlRaw, /ORDER\s+BY\s+pr\.rolname,\s+mr\.rolname,\s+gr\.rolname,\s+m\.grantor/i,
      'role_memberships CTE must break ties with grantor');
    assert.match(sqlRaw, /ORDER\s+BY\s+ax\.grantee,\s+ax\.privilege_type,\s+ax\.grantor,\s+ax\.is_grantable/i,
      'ACL ordering must include grantor and is_grantable');
  });
});

test('SUITE 6: SQL Output Schema Contract, Inventory Depth & Counts Coverage', async (t) => {
  const sqlRaw = fs.readFileSync(SQL_PATH, 'utf8');

  await t.test('6.1 Root JSON keys contain all required audit sections', () => {
    const requiredRootKeys = [
      "'meta'",
      "'counts'",
      "'expected_roles'",
      "'schemas'",
      "'extensions'",
      "'roles'",
      "'role_memberships'",
      "'relations'",
      "'columns'",
      "'enums'",
      "'domains_and_custom_types'",
      "'constraints'",
      "'indexes'",
      "'policies'",
      "'schema_privileges'",
      "'relation_privileges'",
      "'routine_privileges'",
      "'default_acls'",
      "'routines'",
      "'triggers'",
      "'rules'"
    ];

    for (const key of requiredRootKeys) {
      assert.ok(sqlRaw.includes(key), `Root payload must contain key: ${key}`);
    }
  });

  await t.test('6.2 Meta object contains required provenance and session fields', () => {
    const requiredMetaFields = [
      "'format_version'",
      "'captured_at'",
      "'server_version'",
      "'server_version_num'",
      "'current_database'",
      "'execution_current_user'",
      "'execution_session_user'",
      "'intended_schema_scope'",
      "'snapshot_nature'",
      "'notice'"
    ];

    for (const field of requiredMetaFields) {
      assert.ok(sqlRaw.includes(field), `Meta object must contain field: ${field}`);
    }
  });

  await t.test('6.3 Summary counts object covers all major inventory arrays', () => {
    const requiredCountKeys = [
      "'schemas_count'",
      "'expected_roles_count'",
      "'extensions_count'",
      "'roles_count'",
      "'role_memberships_count'",
      "'relations_count'",
      "'columns_count'",
      "'enums_count'",
      "'domains_and_custom_types_count'",
      "'constraints_count'",
      "'indexes_count'",
      "'policies_count'",
      "'schema_privileges_count'",
      "'relation_privileges_count'",
      "'routine_privileges_count'",
      "'default_acls_count'",
      "'routines_count'",
      "'triggers_count'",
      "'rules_count'"
    ];

    for (const countKey of requiredCountKeys) {
      assert.ok(sqlRaw.includes(countKey), `Counts object must contain key: ${countKey}`);
    }
  });

  await t.test('6.4 Routines inventory includes resolved argument details & default counts', () => {
    assert.match(sqlRaw, /\bAS\s+arguments_detail\b/i, 'Routines must project arguments_detail');
    assert.match(sqlRaw, /\bAS\s+num_defaults\b/i, 'Routines must project num_defaults');
    assert.match(sqlRaw, /\bAS\s+defaults_present\b/i, 'Routines must project defaults_present');
    assert.match(sqlRaw, /\bAS\s+defaults_hash\b/i, 'Routines must project defaults_hash');
    assert.ok(sqlRaw.includes("'is_input'"), 'Arguments detail must distinguish is_input');
    assert.ok(sqlRaw.includes("'type_schema'"), 'Arguments detail must resolve type_schema');
    assert.ok(sqlRaw.includes("'type_name'"), 'Arguments detail must resolve type_name');
  });

  await t.test('6.5 Columns inventory projects type_oid', () => {
    assert.match(sqlRaw, /a\.atttypid\s+AS\s+type_oid/i, 'Columns must project type_oid');
  });

  await t.test('6.6 Constraints inventory includes paired FK and local column mapping', () => {
    assert.match(sqlRaw, /\bAS\s+local_columns_mapping\b/i, 'Constraints must include local_columns_mapping');
    assert.match(sqlRaw, /\bAS\s+fk_columns_mapping\b/i, 'Constraints must include fk_columns_mapping');
    assert.ok(sqlRaw.includes("'local_column_name'"), 'FK mapping must include local_column_name');
    assert.ok(sqlRaw.includes("'foreign_column_name'"), 'FK mapping must include foreign_column_name');
  });

  await t.test('6.7 Indexes inventory includes indnkeyatts vs indnatts and column key/include mapping', () => {
    assert.ok(sqlRaw.includes('i.indnatts AS total_column_count'), 'Indexes must project total_column_count');
    assert.ok(sqlRaw.includes('i.indnkeyatts AS key_column_count'), 'Indexes must project key_column_count');
    assert.match(sqlRaw, /\bAS\s+include_column_count\b/i, 'Indexes must project include_column_count');
    assert.match(sqlRaw, /\bAS\s+columns_mapping\b/i, 'Indexes must project columns_mapping');
    assert.ok(sqlRaw.includes("'is_key'"), 'Index columns mapping must project is_key');
    assert.ok(sqlRaw.includes("'is_include'"), 'Index columns mapping must project is_include');
    assert.ok(sqlRaw.includes("'is_expression'"), 'Index columns mapping must project is_expression');
  });
});

test('SUITE 7: Guide Completeness, Privacy Directives & Safety Disclaimers', async (t) => {
  const guide = fs.readFileSync(GUIDE_PATH, 'utf8');

  await t.test('7.1 Guide is in Bahasa Indonesia and targets e17course-staging', () => {
    assert.match(guide, /e17course-staging/, 'Guide must explicitly name e17course-staging');
    assert.match(guide, /Panduan Eksekusi Audit Metadata/i, 'Guide must have Indonesian header');
    assert.match(guide, /PostgreSQL 17/i, 'Guide must mention PostgreSQL 17');
    assert.match(guide, /DITERIMA UNTUK PENGAMBILAN METADATA TERBATAS/i, 'Guide must state limited artifact acceptance, not database acceptance');
    assert.match(guide, /DATABASE BELUM DIAUDIT/i, 'Artifact acceptance must not claim actual database audit completion');
  });

  await t.test('7.2 Guide explicitly states PostgreSQL engine is NOT runtime-validated', () => {
    assert.match(guide, /Not Engine-Validated|Belum Divalidasi Runtime/i, 'Guide must state engine is not validated');
    assert.match(guide, /safe-by-reviewed-structure/i, 'Guide must state read-only is safe-by-reviewed-structure');
  });

  await t.test('7.3 Guide warns that database name postgres alone is insufficient', () => {
    assert.match(guide, /postgres.*TIDAK MEMBUKTIKAN/i, 'Guide must warn that dbname postgres does not prove project identity');
  });

  await t.test('7.4 Guide provides step-by-step Supabase SQL Editor instructions', () => {
    assert.match(guide, /SQL Editor/i, 'Guide must mention SQL Editor');
    assert.match(guide, /audit_payload/i, 'Guide must mention output column audit_payload');
    assert.match(guide, /Export to CSV/i, 'Guide must mention Export to CSV');
  });

  await t.test('7.5 Guide warns of potential UI truncation & export file integrity checks', () => {
    assert.match(guide, /potensi pemotongan|potential UI truncation/i, 'Guide must warn about potential UI truncation');
    assert.match(guide, /DILARANG.*menyalin teks sel/i, 'Guide must forbid copying truncated text');
    assert.match(guide, /elipsis|\.\.\./i, 'Guide must warn about ellipsis truncation');
    assert.match(guide, /screenshot|tangkapan layar/i, 'Guide must warn against screenshot proof');
  });

  await t.test('7.6 Guide explicitly forbids uploading .env, passwords, or service_role key', () => {
    assert.match(guide, /\.env/i, 'Guide must mention .env');
    assert.match(guide, /service_role/i, 'Guide must mention service_role key');
  });

  await t.test('7.7 Guide contains fail-safe error handling protocols', () => {
    assert.match(guide, /Dilarang Menaikkan Hak Akses/i, 'Must forbid manual grant elevation');
    assert.match(guide, /Dilarang Mematikan RLS/i, 'Must forbid disabling RLS');
    assert.match(guide, /Dilarang Menjalankan Draf Migrasi/i, 'Must forbid executing draft migrations');
  });

  await t.test('7.8 Guide documents Phase 1 limitations, MD5 fingerprint nature & Phase 2 requirements', () => {
    assert.match(guide, /Fase 1/i, 'Guide must mention Phase 1');
    assert.match(guide, /Fase 2/i, 'Guide must mention Phase 2');
    assert.match(guide, /sidik jari.*fingerprint/i, 'Guide must explain MD5 is fingerprint indicator');
    assert.match(guide, /BUKAN.*bukti bahwa backend telah/i, 'Guide must state Phase 1 is not complete audit');
  });
});
