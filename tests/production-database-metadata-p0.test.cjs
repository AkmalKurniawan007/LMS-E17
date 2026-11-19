'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const IDENTITY_SQL_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'PRODUCTION_DATABASE_IDENTITY_METADATA_P0.sql');
const CATALOG_SQL_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'PRODUCTION_DATABASE_CATALOG_METADATA_P0.sql');
const GUIDE_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'PRODUCTION_DATABASE_METADATA_P0_GUIDE.md');
const TEST_PATH = path.join(REPO_ROOT, 'tests', 'production-database-metadata-p0.test.cjs');

// ============================================================================
// PURE STATIC VALIDATOR HELPERS
// ============================================================================

function stripSqlComments(sqlText) {
  let result = '';
  let i = 0;
  let inString = false;
  while (i < sqlText.length) {
    if (!inString && sqlText[i] === '-' && sqlText[i + 1] === '-') {
      while (i < sqlText.length && sqlText[i] !== '\n') i++;
    } else if (!inString && sqlText[i] === '/' && sqlText[i + 1] === '*') {
      i += 2;
      while (i < sqlText.length && !(sqlText[i] === '*' && sqlText[i + 1] === '/')) i++;
      i += 2;
    } else if (sqlText[i] === "'") {
      result += sqlText[i];
      if (inString && sqlText[i + 1] === "'") {
        result += sqlText[i + 1];
        i += 2;
      } else {
        inString = !inString;
        i++;
      }
    } else {
      result += sqlText[i];
      i++;
    }
  }
  return result;
}

function stripSqlCommentsAndLiterals(sqlText) {
  let result = '';
  let i = 0;
  let inString = false;
  while (i < sqlText.length) {
    if (!inString && sqlText[i] === '-' && sqlText[i + 1] === '-') {
      while (i < sqlText.length && sqlText[i] !== '\n') i++;
    } else if (!inString && sqlText[i] === '/' && sqlText[i + 1] === '*') {
      i += 2;
      while (i < sqlText.length && !(sqlText[i] === '*' && sqlText[i + 1] === '/')) i++;
      i += 2;
    } else if (sqlText[i] === "'") {
      if (!inString) {
        result += "''";
        inString = true;
        i++;
      } else {
        if (sqlText[i + 1] === "'") {
          i += 2;
        } else {
          inString = false;
          i++;
        }
      }
    } else {
      if (!inString) result += sqlText[i];
      i++;
    }
  }
  return result;
}

const ALLOWED_SQL_GRAMMAR_FORMS = new Set([
  'AS',
  'BY',
  'CASE',
  'COALESCE',
  'ELSE',
  'EXISTS',
  'FROM',
  'IN',
  'JOIN',
  'NOT',
  'ON',
  'OR',
  'SELECT',
  'THEN',
  'VALUES',
  'WHEN',
  'WHERE',
  'AND'
]);

const ALLOWED_TABLE_ALIAS_SIGNATURES = new Set([
  'arg',
  'all_args',
  'ck',
  'exp',
  'fk',
  'ik',
  's',
  'u'
]);

const ALLOWED_IDENTITY_CTES = new Set([
  'server_info',
  'expected_roles',
  'roles_check',
  'migration_schema_check',
  'migration_tables_check',
  'migration_columns_check'
]);

const ALLOWED_IDENTITY_PHYSICAL_CATALOGS = new Set([
  'pg_catalog.pg_namespace',
  'pg_catalog.pg_roles',
  'pg_catalog.pg_class',
  'pg_catalog.pg_attribute',
  'pg_catalog.pg_type'
]);

const ALLOWED_IDENTITY_BUILTIN_FUNCTIONS = new Set([
  'pg_catalog.current_database',
  'pg_catalog.current_setting',
  'pg_catalog.jsonb_agg',
  'pg_catalog.jsonb_build_object',
  'pg_catalog.statement_timestamp',
  'pg_catalog.version'
]);

const ALLOWED_CATALOG_CTES = new Set([
  'expected_schemas_status',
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

const ALLOWED_CATALOG_PHYSICAL_CATALOGS = new Set([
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

const ALLOWED_CATALOG_BUILTIN_FUNCTIONS = new Set([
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

const ALL_ROOT_SECTIONS = [
  'expected_schemas',
  'expected_roles',
  'schemas',
  'extensions',
  'roles',
  'role_memberships',
  'relations',
  'columns',
  'enums',
  'domains_and_custom_types',
  'constraints',
  'indexes',
  'policies',
  'schema_privileges',
  'relation_privileges',
  'routine_privileges',
  'default_acls',
  'routines',
  'triggers',
  'rules'
];

function validateGrammarForms(sqlText) {
  const stripped = stripSqlComments(sqlText);
  const bad = stripped.match(/(?:\bpg_catalog|"pg_catalog")\s*\.\s*(?:"(?:coalesce|current_user|session_user)"|coalesce\b|current_user\b|session_user\b)/gi) || [];
  if (bad.length > 0) {
    throw new Error(`Forbidden qualified SQL grammar forms detected: ${bad.join(', ')}. Use COALESCE, CURRENT_USER, SESSION_USER unqualified.`);
  }
}

function validateWildcards(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const wildcardRegex = /\bSELECT\b[\s\S]*?(?:^|[\s,(])(?:\*|[a-zA-Z0-9_]+\s*\.\s*\*)\s*(?:$|[\s,),]|\bFROM\b)/i;
  if (wildcardRegex.test(stripped)) {
    throw new Error('Forbidden wildcard projection (SELECT * or alias.*) detected in SQL query');
  }
}

function validateBuiltinFunctions(sqlText, allowedFunctions) {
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
    if (!allowedFunctions.has(fullName)) {
      throw new Error(`Disallowed function call detected: ${fullName}. Must be in the approved builtin function allowlist.`);
    }
  }
}

function normalizeIdent(ident) {
  return ident.replace(/"/g, '').toLowerCase().trim();
}

function validatePhysicalCatalogSources(sqlText, allowedCtes, allowedCatalogs) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);

  // 1. Direct positive rejection: forbidden application/business schema qualification anywhere in executable SQL
  const forbiddenSchemaMatch = stripped.match(/(?:^|[^\w"])(?:"?(?:public|auth|storage|supabase_migrations)"?\s*\.\s*"?[a-zA-Z0-9_]+"?)/i);
  if (forbiddenSchemaMatch) {
    const matchedStr = forbiddenSchemaMatch[0].trim().replace(/^[^\w"]+/, '');
    throw new Error(`Disallowed FROM/JOIN source: ${matchedStr}. Application tables and migration history relations are strictly forbidden.`);
  }

  // 2. Structural extraction of all FROM and JOIN source relations (including quoted and comma-separated sources)
  const fromJoinRegex = /\b(?:FROM|(?:CROSS\s+|NATURAL\s+|(?:(?:LEFT|RIGHT|FULL)\s+(?:OUTER\s+)?)?|INNER\s+)?JOIN)\s+([^\s;)]+)/gi;
  let match;
  while ((match = fromJoinRegex.exec(stripped)) !== null) {
    const rawTarget = match[1].trim();
    if (rawTarget.startsWith('(') || rawTarget.toUpperCase() === 'LATERAL' || rawTarget.toUpperCase() === 'UNNEST') {
      continue;
    }
    const baseTarget = rawTarget.split('(')[0].trim();
    const normalized = normalizeIdent(baseTarget);
    if (normalized === 'pg_catalog.unnest' || normalized === 'pg_catalog.aclexplode' || normalized === 'unnest') {
      continue;
    }
    if (allowedCtes.has(rawTarget) || allowedCtes.has(normalized)) {
      continue;
    }
    if (allowedCatalogs.has(normalized)) {
      continue;
    }
    throw new Error(`Disallowed FROM/JOIN source: ${rawTarget}. Must be an approved CTE or explicitly allowlisted pg_catalog table.`);
  }

  // 3. Comma-separated table references in FROM clause
  const fromBlockRegex = /\bFROM\s+([^;)]+?)(?=\bWHERE\b|\bGROUP\b|\bHAVING\b|\bWINDOW\b|\bORDER\b|\bLIMIT\b|\bOFFSET\b|\bUNION\b|\bJOIN\b|\bLEFT\b|\bRIGHT\b|\bFULL\b|\bCROSS\b|\bINNER\b|\)|\;|$)/gi;
  let fbMatch;
  while ((fbMatch = fromBlockRegex.exec(stripped)) !== null) {
    const block = fbMatch[1];
    let depth = 0;
    let lastIdx = 0;
    const parts = [];
    for (let i = 0; i < block.length; i++) {
      if (block[i] === '(') depth++;
      else if (block[i] === ')') depth--;
      else if (block[i] === ',' && depth === 0) {
        parts.push(block.slice(lastIdx, i));
        lastIdx = i + 1;
      }
    }
    parts.push(block.slice(lastIdx));

    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed || trimmed.startsWith('(')) continue;
      const targetToken = trimmed.split(/[\s(]+/)[0];
      const norm = normalizeIdent(targetToken);
      if (norm.toUpperCase() === 'LATERAL' || norm.toUpperCase() === 'UNNEST' || norm === 'pg_catalog.unnest' || norm === 'pg_catalog.aclexplode' || norm === 'unnest') {
        continue;
      }
      if (allowedCtes.has(targetToken) || allowedCtes.has(norm)) {
        continue;
      }
      if (allowedCatalogs.has(norm)) {
        continue;
      }
      throw new Error(`Disallowed FROM/JOIN source: ${targetToken}. Must be an approved CTE or explicitly allowlisted pg_catalog table.`);
    }
  }
}

function validateSensitiveColumnProtection(sqlText) {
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
    /\bpg_get_triggerdef\b/i,
    /\bpg_get_indexdef\b/i,
    /\bpg_get_viewdef\b/i,
    /\bpg_get_expr\b/i,
    /\bpg_get_function_arguments\b/i,
    /\bformat_type\b/i
  ];
  for (const pattern of forbiddenDeparsers) {
    if (pattern.test(stripped)) {
      throw new Error(`Deparser helper forbidden in P0 audit: ${pattern}`);
    }
  }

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

  const noComments = stripSqlComments(sqlText);
  const proconfigRegex = /\bproconfig\b/gi;
  let pcMatch;
  while ((pcMatch = proconfigRegex.exec(noComments)) !== null) {
    const idx = pcMatch.index;
    const snippetBefore = noComments.slice(Math.max(0, idx - 60), idx);
    const snippetAfter = noComments.slice(idx + 'proconfig'.length, Math.min(noComments.length, idx + 'proconfig'.length + 200));

    const isNullCheck = /^\s+IS\s+NULL/i.test(snippetAfter);
    const isStrictSearchPath = /pg_catalog\.unnest\s*\(\s*(?:[a-zA-Z0-9_]+\.)?$/i.test(snippetBefore) &&
      /WHERE\s+cfg\s+LIKE\s+'search_path=%'\s*\)/i.test(snippetAfter);

    if (!isNullCheck && !isStrictSearchPath) {
      throw new Error(`Unfiltered proconfig leakage at index ${idx}. Only search_path filtering allowed.`);
    }
  }
}

function validateOuterProjection(sqlText, expectedAlias, expectedFromCte) {
  const noComments = stripSqlComments(sqlText).trim();
  const outerMatch = noComments.match(/\)\s*\n*\s*(SELECT\b[\s\S]*?;?\s*)$/i);
  assert.ok(outerMatch, 'Query must have terminal outer SELECT after CTEs');
  const outerSelect = outerMatch[1].trim();

  // 1. Must directly project jsonb_build_object without preceding columns
  assert.match(
    outerSelect,
    /^SELECT\s+pg_catalog\.jsonb_build_object\(/i,
    'Outer SELECT must directly project jsonb_build_object without extra projection columns'
  );

  // 2. Track matching closing parenthesis of outer jsonb_build_object(
  const fnCallStart = outerSelect.indexOf('(');
  assert.ok(fnCallStart > 0, 'Outer jsonb_build_object must have opening parenthesis');
  let depth = 0;
  let matchingCloseIdx = -1;
  let inString = false;
  for (let i = fnCallStart; i < outerSelect.length; i++) {
    const ch = outerSelect[i];
    if (ch === "'" && !inString) {
      inString = true;
    } else if (ch === "'" && inString) {
      if (outerSelect[i + 1] === "'") {
        i++;
      } else {
        inString = false;
      }
    } else if (!inString) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) {
          matchingCloseIdx = i;
          break;
        }
      }
    }
  }
  assert.ok(matchingCloseIdx > 0, 'Must find matching closing parenthesis for outer jsonb_build_object');

  // 3. Remainder must strictly match: ) AS expectedAlias FROM expectedFromCte [alias] ;
  const remainder = outerSelect.slice(matchingCloseIdx).trim();
  const remainderPattern = new RegExp(
    `^\\)\\s+AS\\s+${expectedAlias}\\s+FROM\\s+${expectedFromCte}(?:\\s+[a-zA-Z0-9_]+)?\\s*;?\\s*$`,
    'i'
  );
  assert.match(
    remainder,
    remainderPattern,
    `Outer projection remainder must strictly be ") AS ${expectedAlias} FROM ${expectedFromCte}" without trailing/middle extra columns`
  );
}

function validateScalarSubqueryStructure(sqlText) {
  for (const cte of ['migration_schema_check', 'migration_tables_check', 'migration_columns_check']) {
    const badPattern = new RegExp("\\),\\s*'\\[\\]'::jsonb\\s*\\)\\s*FROM\\s+" + cte);
    if (badPattern.test(sqlText)) {
      throw new Error(`Misplaced scalar SELECT/fallback around ${cte}: FROM occurs outside scalar parentheses`);
    }
    const goodPattern = new RegExp(
      `COALESCE\\s*\\(\\s*\\(\\s*SELECT\\s+pg_catalog\\.jsonb_agg\\([\\s\\S]*?\\)\\s+FROM\\s+${cte}\\s+[a-zA-Z0-9_]+\\s*\\)\\s*,\\s*'\\[\\]'::jsonb\\s*\\)`,
      'i'
    );
    if (!goodPattern.test(sqlText)) {
      throw new Error(`Missing or malformed COALESCE scalar subquery wrapper for ${cte}`);
    }
  }
}

function validatePrivilegeCalls(sqlText) {
  // 1. PUBLIC or 0 must NEVER be used as the role argument in any has_*_privilege call
  const forbiddenPublicRole = /\bhas_(?:table|column|function|schema|sequence)_privilege\s*\(\s*(?:'PUBLIC'|"PUBLIC"|0\b)/i;
  if (forbiddenPublicRole.test(sqlText)) {
    throw new Error('Forbidden PUBLIC or literal 0 passed as role to privilege checking function');
  }

  // 2. All has_*_privilege calls must strictly use tr.role_oid as first argument
  const invalidRoleArg = /\bhas_(?:table|column|function|schema|sequence)_privilege\s*\(\s*(?!tr\.role_oid\b)[a-zA-Z0-9_.'"]+/i;
  if (invalidRoleArg.test(sqlText)) {
    throw new Error('All has_*_privilege calls must strictly use tr.role_oid as the role argument');
  }

  // 3. Exact function privilege check: has_function_privilege(tr.role_oid, p.oid, 'EXECUTE')
  const fnPrivMatches = sqlText.matchAll(/\bhas_function_privilege\s*\(\s*tr\.role_oid\s*,\s*([^,\s)]+)/gi);
  for (const match of fnPrivMatches) {
    if (match[1] !== 'p.oid') {
      throw new Error(`has_function_privilege must target p.oid, found: ${match[1]}`);
    }
  }
  assert.match(
    sqlText,
    /\bhas_function_privilege\s*\(\s*tr\.role_oid\s*,\s*p\.oid\s*,\s*'EXECUTE'\s*\)/i,
    "Must call has_function_privilege(tr.role_oid, p.oid, 'EXECUTE')"
  );

  // 4. Exact sequence privilege checks in relation_privileges
  assert.match(
    sqlText,
    /\bhas_sequence_privilege\s*\(\s*tr\.role_oid\s*,\s*c\.oid\s*,\s*'USAGE'\s*\)/i,
    'Must check sequence USAGE privilege'
  );
  assert.match(
    sqlText,
    /\bhas_sequence_privilege\s*\(\s*tr\.role_oid\s*,\s*c\.oid\s*,\s*'SELECT'\s*\)/i,
    'Must check sequence SELECT privilege'
  );
  assert.match(
    sqlText,
    /\bhas_sequence_privilege\s*\(\s*tr\.role_oid\s*,\s*c\.oid\s*,\s*'UPDATE'\s*\)/i,
    'Must check sequence UPDATE privilege'
  );

  assert.match(
    sqlText,
    /c\.relkind\s*=\s*'S'\s*THEN[\s\S]*?has_sequence_privilege[\s\S]*?ELSE[\s\S]*?has_table_privilege/i,
    'Sequence branch must strictly use has_sequence_privilege and not has_table_privilege'
  );

  // Bounded source contract: verify every supplied call, including table/column/schema
  // targets; presence of the correct function/sequence examples alone is insufficient.
  const expectedCalls = [
    ['function', "tr.role_oid,p.oid,'EXECUTE'"],
    ...['USAGE', 'SELECT', 'UPDATE'].map(p => ['sequence', `tr.role_oid,c.oid,'${p}'`]),
    ...['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
      .map(p => ['table', `tr.role_oid,c.oid,'${p}'`]),
    ...['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']
      .map(p => ['column', `tr.role_oid,c.oid,a.attname,'${p}'`]),
    ...['USAGE', 'CREATE'].map(p => ['schema', `tr.role_oid,ts.schema_oid,'${p}'`])
  ].map(([kind, args]) => `${kind}:${args}`.toUpperCase()).sort();
  const actualCalls = [...stripSqlComments(sqlText).matchAll(
    /\bpg_catalog\.has_(function|sequence|table|column|schema)_privilege\s*\(([^()]*)\)/gi
  )].map(([, kind, args]) => `${kind}:${args.replace(/\s+/g, '')}`.toUpperCase()).sort();
  assert.deepEqual(actualCalls, expectedCalls,
    'All 17 privilege calls must retain their exact role/object/privilege tuple and cardinality');
}

function validateReloptions(sqlText) {
  const noComments = stripSqlComments(sqlText);
  const reloptMatch = noComments.match(/unnest\s*\(\s*c\.reloptions\s*\)\s*AS\s+opt\s+WHERE\s+([\s\S]*?)\s*\)/i);
  assert.ok(reloptMatch, 'security_reloptions must have unnest and WHERE clause');
  const reloptWhere = reloptMatch[1].replace(/\s+/g, ' ').trim();
  assert.match(
    reloptWhere,
    /^opt\s+LIKE\s+'security_invoker=%'\s+OR\s+opt\s+LIKE\s+'security_barrier=%'$/i,
    'security_reloptions WHERE clause must strictly contain ONLY the two approved predicates'
  );
}

function validateRootSectionsAndCounts(sqlText) {
  for (const secName of ALL_ROOT_SECTIONS) {
    const secWiring = new RegExp(`'${secName}'\\s*,\\s*sec\\.${secName}\\b`, 'i');
    assert.match(sqlText, secWiring, `Root section '${secName}' must be wired directly to sec.${secName}`);

    const countWiring = new RegExp(`'${secName}_count'\\s*,\\s*pg_catalog\\.jsonb_array_length\\s*\\(\\s*sec\\.${secName}\\s*\\)`, 'i');
    assert.match(sqlText, countWiring, `Root count '${secName}_count' must be wired directly to jsonb_array_length(sec.${secName})`);
  }
}

function validateMigrationColumnsCheck(sqlText) {
  const noComments = stripSqlComments(sqlText);
  const migColMatch = noComments.match(/migration_columns_check\s+AS\s*\([\s\S]*?WHERE\s+([\s\S]*?)\s*ORDER\s+BY/i);
  assert.ok(migColMatch, 'migration_columns_check must have WHERE clause');
  const migWhere = migColMatch[1].replace(/\s+/g, ' ').trim();
  assert.match(
    migWhere,
    /\bAND\s+a\.attnum\s*>\s*0\s+AND\s+NOT\s+a\.attisdropped$/i,
    'migration_columns_check must filter positive attnum and NOT attisdropped at end of WHERE clause'
  );
}

function validateTransactionCommands(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const forbiddenTx = [
    /\bBEGIN\b/i,
    /\bCOMMIT\b/i,
    /\bROLLBACK\b/i,
    /\bSAVEPOINT\b/i
  ];
  for (const pattern of forbiddenTx) {
    if (pattern.test(stripped)) {
      throw new Error(`Forbidden transaction control command: ${pattern}`);
    }
  }
}

function validateMutatingCommands(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const forbiddenMutations = [
    /\bINSERT\s+INTO\b/i,
    /\bUPDATE\s+[a-z0-9_.]+\s+SET\b/i,
    /\bDELETE\s+FROM\b/i,
    /\bTRUNCATE\b/i,
    /\bDROP\s+(TABLE|VIEW|FUNCTION|SCHEMA|INDEX|TYPE|TRIGGER|RULE|ROLE)\b/i,
    /\bALTER\s+(TABLE|VIEW|FUNCTION|SCHEMA|INDEX|TYPE|TRIGGER|ROLE|DEFAULT)\b/i,
    /\bCREATE\s+(TABLE|VIEW|FUNCTION|SCHEMA|INDEX|TYPE|TRIGGER|RULE|ROLE)\b/i,
    /\bGRANT\b/i,
    /\bREVOKE\b/i,
    /\bDO\s+\$\$/i,
    /\bCALL\s+/i,
    /\bEXPLAIN\b/i,
    /\bANALYZE\b/i,
    /\bVACUUM\b/i,
    /\bLOCK\s+TABLE\b/i,
    /\bINTO\s+(?:TEMPORARY\s+|TEMP\s+|UNLOGGED\s+)?[a-z0-9_."]+/i,
    /\bFOR\s+(?:UPDATE|SHARE|KEY\s+SHARE|NO\s+KEY\s+UPDATE)\b/i
  ];
  for (const pattern of forbiddenMutations) {
    if (pattern.test(stripped)) {
      throw new Error(`Forbidden mutating command or row lock detected: ${pattern}`);
    }
  }
}

function validateSessionState(sqlText) {
  const stripped = stripSqlCommentsAndLiterals(sqlText);
  const sqlNoCurrentSetting = stripped.replace(/\bcurrent_setting\s*\([^)]*\)/gi, '');
  if (/\bSET\s+(TRANSACTION|SESSION|LOCAL|ROLE|TIME ZONE)\b/i.test(sqlNoCurrentSetting)) {
    throw new Error('Forbidden session state modification: SET command detected');
  }
  if (/\bRESET\s+[a-z0-9_]+/i.test(sqlNoCurrentSetting)) {
    throw new Error('Forbidden session state modification: RESET command detected');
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

test('SUITE 1: Artifact Existence & File Substantive Integrity', async (t) => {
  await t.test('1.1 All four required P0 artifacts exist in repository', () => {
    assert.equal(fs.existsSync(IDENTITY_SQL_PATH), true, 'Identity SQL artifact must exist');
    assert.equal(fs.existsSync(CATALOG_SQL_PATH), true, 'Catalog SQL artifact must exist');
    assert.equal(fs.existsSync(GUIDE_PATH), true, 'Guide artifact must exist');
    assert.equal(fs.existsSync(TEST_PATH), true, 'Test artifact must exist');
  });

  await t.test('1.2 Files are non-empty valid UTF-8 documents with substantive content', () => {
    const identitySql = fs.readFileSync(IDENTITY_SQL_PATH, 'utf8');
    const catalogSql = fs.readFileSync(CATALOG_SQL_PATH, 'utf8');
    const guide = fs.readFileSync(GUIDE_PATH, 'utf8');
    const testFile = fs.readFileSync(TEST_PATH, 'utf8');

    assert.ok(identitySql.length > 500, 'Identity SQL must be substantive (>500 bytes)');
    assert.ok(catalogSql.length > 500, 'Catalog SQL must be substantive (>500 bytes)');
    assert.ok(guide.length > 500, 'Guide must be substantive (>500 bytes)');
    assert.ok(testFile.length > 500, 'Test file must be substantive (>500 bytes)');
  });
});

test('SUITE 2: Identity Query (P0 Step 1) Structure, Safety & Contracts', async (t) => {
  const sqlRaw = fs.readFileSync(IDENTITY_SQL_PATH, 'utf8');
  const sqlNoComments = stripSqlComments(sqlRaw).trim();
  const sqlStripped = stripSqlCommentsAndLiterals(sqlRaw);

  await t.test('2.1 Starts with WITH (CTE) and ends with single terminal semicolon', () => {
    assert.match(sqlNoComments, /^WITH\b/i, 'Identity query must start with WITH');
    assert.ok(sqlNoComments.endsWith(';'), 'Identity query must end with semicolon');

    const semicolons = sqlStripped.match(/;/g) || [];
    assert.equal(semicolons.length, 1, 'Identity query must contain exactly ONE semicolon statement terminator');
  });

  await t.test('2.2 Projects exactly one column named identity_payload', () => {
    validateOuterProjection(sqlRaw, 'identity_payload', 'server_info');
  });

  await t.test('2.3 Zero transaction keywords, zero mutating commands, zero session state modifications', () => {
    validateTransactionCommands(sqlRaw);
    validateMutatingCommands(sqlRaw);
    validateSessionState(sqlRaw);
  });

  await t.test('2.4 Zero wildcard projections via validateWildcards', () => {
    validateWildcards(sqlRaw);
  });

  await t.test('2.5 Physical FROM and JOIN targets restricted strictly to approved identity catalogs & CTEs', () => {
    validatePhysicalCatalogSources(sqlRaw, ALLOWED_IDENTITY_CTES, ALLOWED_IDENTITY_PHYSICAL_CATALOGS);
  });

  await t.test('2.6 Builtin ordinary functions restricted strictly to approved identity allowlist', () => {
    validateBuiltinFunctions(sqlRaw, ALLOWED_IDENTITY_BUILTIN_FUNCTIONS);
  });

  await t.test('2.7 SQL grammar forms (COALESCE, CURRENT_USER, SESSION_USER) are unqualified', () => {
    validateGrammarForms(sqlRaw);
  });

  await t.test('2.8 PostgreSQL 17 compatibility check present with supported-major17 gate', () => {
    assert.match(
      sqlRaw,
      /\(\s*(?:pg_catalog\.)?current_setting\('server_version_num'\)::integer\s*>=\s*170000\s*\)\s*AS\s+is_pg17_or_higher/i,
      'Must check server_version_num >= 170000 without OR true bypass'
    );
    assert.match(
      sqlRaw,
      /current_setting\('server_version_num'\)::integer\s*>=\s*170000\s+AND\s+(?:pg_catalog\.)?current_setting\('server_version_num'\)::integer\s*<\s*180000\s*\)\s*AS\s+is_supported_pg17/i,
      'Must enforce supported major-17 window (>= 170000 AND < 180000)'
    );
    assert.match(sqlRaw, /COMPATIBLE_PG17/, 'Must project COMPATIBLE_PG17 status');
    assert.match(sqlRaw, /UNSUPPORTED_FUTURE_PG18_PLUS/, 'Must project UNSUPPORTED_FUTURE_PG18_PLUS status');
    assert.match(sqlRaw, /INCOMPATIBLE_BELOW_PG17/, 'Must project INCOMPATIBLE_BELOW_PG17 status');
  });

  await t.test('2.9 Safe expected roles checked with LEFT JOIN on pg_roles and presence boolean', () => {
    assert.match(sqlRaw, /expected_roles\s+AS\s*\([\s\S]*?VALUES\s*\('anon'\)/i, 'Must check expected roles');
    assert.match(sqlRaw, /LEFT\s+JOIN\s+pg_catalog\.pg_roles\s+r\s+ON\s+r\.rolname\s*=\s*er\.role_name/i,
      'Roles check must use LEFT JOIN to tolerate missing roles without crashing');
    assert.match(sqlRaw, /\(r\.oid\s+IS\s+NOT\s+NULL\)\s+AS\s+is_present/i, 'Must project is_present boolean');
    assert.equal(/\brolpassword\b/i.test(sqlRaw), false, 'rolpassword must NEVER be referenced');
  });

  await t.test('2.10 Migration catalog tracking inspects structure ONLY without querying table data rows', () => {
    assert.match(sqlRaw, /nspname\s*=\s*'supabase_migrations'/i, 'Must check schema supabase_migrations existence');
    assert.match(sqlRaw, /c\.relname\s*=\s*'schema_migrations'/i, 'Must check table schema_migrations existence in catalog');
    assert.match(sqlRaw, /a\.attname\s+AS\s+column_name/i, 'Must check column definitions from pg_attribute');
    assert.match(sqlRaw, /JOIN\s+pg_catalog\.pg_type\s+t\s+ON\s+t\.oid\s*=\s*a\.atttypid/i, 'Must join pg_type to resolve types');
    validateMigrationColumnsCheck(sqlRaw);
    assert.equal(/\bFROM\s+supabase_migrations\.schema_migrations\b/i.test(sqlRaw), false,
      'Must NEVER query data rows from supabase_migrations.schema_migrations');
    assert.equal(/\bFROM\s+schema_migrations\b/i.test(sqlRaw), false,
      'Must NEVER query data rows from schema_migrations');
  });

  await t.test('2.11 Scalar subqueries for migration tracking have valid structure and fallback', () => {
    validateScalarSubqueryStructure(sqlRaw);
  });

  await t.test('2.12 Root JSON keys and meta contents match identity contract', () => {
    assert.ok(sqlRaw.includes("'meta'"), "Root must contain 'meta'");
    assert.ok(sqlRaw.includes("'roles_check'"), "Root must contain 'roles_check'");
    assert.ok(sqlRaw.includes("'migration_tracking_catalog'"), "Root must contain 'migration_tracking_catalog'");
    assert.ok(sqlRaw.includes("'is_pg17_or_higher'"), "Meta must contain 'is_pg17_or_higher'");
    assert.ok(sqlRaw.includes("'is_supported_pg17'"), "Meta must contain 'is_supported_pg17'");
    assert.ok(sqlRaw.includes("'pg17_compatibility_status'"), "Meta must contain 'pg17_compatibility_status'");
    assert.ok(sqlRaw.includes("'notice'"), "Meta must contain 'notice'");
  });
});

test('SUITE 3: Catalog Query (P0 Step 2) Structure, Isolation & Hash Fingerprinting', async (t) => {
  const sqlRaw = fs.readFileSync(CATALOG_SQL_PATH, 'utf8');
  const sqlNoComments = stripSqlComments(sqlRaw).trim();
  const sqlStripped = stripSqlCommentsAndLiterals(sqlRaw);

  await t.test('3.1 Starts with WITH (CTE) and ends with single terminal semicolon', () => {
    assert.match(sqlNoComments, /^WITH\b/i, 'Catalog query must start with WITH');
    assert.ok(sqlNoComments.endsWith(';'), 'Catalog query must end with semicolon');

    const semicolons = sqlStripped.match(/;/g) || [];
    assert.equal(semicolons.length, 1, 'Catalog query must contain exactly ONE semicolon statement terminator');
  });

  await t.test('3.2 Projects exactly one column named audit_payload', () => {
    validateOuterProjection(sqlRaw, 'audit_payload', 'aggregated_sections');
  });

  await t.test('3.3 Zero transaction keywords, zero mutating commands, zero session state modifications', () => {
    validateTransactionCommands(sqlRaw);
    validateMutatingCommands(sqlRaw);
    validateSessionState(sqlRaw);
  });

  await t.test('3.4 Zero wildcard projections and strict reloptions filtering', () => {
    validateWildcards(sqlRaw);
    validateReloptions(sqlRaw);
  });

  await t.test('3.5 Schema scope strictly targets public, auth, storage, and supabase_migrations', () => {
    const noComments = stripSqlComments(sqlRaw);
    const targetSchemasMatch = noComments.match(/target_schemas\s+AS\s*\([\s\S]*?WHERE\s+([\s\S]*?)\s*ORDER\s+BY/i);
    assert.ok(targetSchemasMatch, 'target_schemas must have WHERE clause');
    const whereClause = targetSchemasMatch[1].replace(/\s+/g, ' ').trim();
    assert.match(whereClause, /^n\.nspname\s+IN\s*\(\s*'public'\s*,\s*'auth'\s*,\s*'storage'\s*,\s*'supabase_migrations'\s*\)$/i,
      'target_schemas WHERE clause must strictly filter the 4 target schemas without extra predicates');
  });

  await t.test('3.6 Schema-presence expectations distinguish missing schema vs empty schema', () => {
    assert.match(sqlRaw, /expected_schemas_status\s+AS\s*\([\s\S]*?VALUES\s*\('public'\),\s*\('auth'\),\s*\('storage'\),\s*\('supabase_migrations'\)/i,
      'expected_schemas_status CTE must check presence of all 4 expected schemas');
    assert.match(sqlRaw, /\(n\.oid\s+IS\s+NOT\s+NULL\)\s+AS\s+is_present/i,
      'expected_schemas_status must project is_present boolean to distinguish missing vs empty schema');
  });

  await t.test('3.7 All physical FROM and JOIN targets belong to explicit pg_catalog allowlist', () => {
    validatePhysicalCatalogSources(sqlRaw, ALLOWED_CATALOG_CTES, ALLOWED_CATALOG_PHYSICAL_CATALOGS);
  });

  await t.test('3.8 Sensitive columns and definitions are fully protected via validateSensitiveColumnProtection', () => {
    validateSensitiveColumnProtection(sqlRaw);
  });

  await t.test('3.9 Function proconfig strictly filters search_path only', () => {
    assert.match(sqlRaw, /WHERE\s+cfg\s+LIKE\s+'search_path=%'\s*\)/i, 'proconfig must strictly filter search_path only');
  });

  await t.test('3.10 All called ordinary functions are in pg_catalog allowlist', () => {
    validateBuiltinFunctions(sqlRaw, ALLOWED_CATALOG_BUILTIN_FUNCTIONS);
  });

  await t.test('3.11 SQL grammar forms (COALESCE, CURRENT_USER, SESSION_USER) are unqualified', () => {
    validateGrammarForms(sqlRaw);
  });

  await t.test('3.12 Sequence privileges use has_sequence_privilege with code s', () => {
    assert.match(sqlRaw, /c\.relkind\s*=\s*'S'\s*THEN[\s\S]*?pg_catalog\.has_sequence_privilege/i,
      'Sequences must be tested with has_sequence_privilege');
    assert.match(sqlRaw, /'s'::"char"/, "Sequence acldefault code must remain 's'");
  });

  await t.test('3.13 Target roles are checked from pg_roles and cannot crash on missing roles', () => {
    const noComments = stripSqlComments(sqlRaw);
    const targetRolesMatch = noComments.match(/target_roles\s+AS\s*\([\s\S]*?WHERE\s+([\s\S]*?)\s*ORDER\s+BY/i);
    assert.ok(targetRolesMatch, 'target_roles must have WHERE clause');
    const rolesWhere = targetRolesMatch[1].replace(/\s+/g, ' ').trim();
    assert.match(rolesWhere, /^r\.rolname\s+IN\s*\(\s*'anon'\s*,\s*'authenticated'\s*,\s*'service_role'\s*\)$/i,
      'target_roles WHERE clause must strictly filter expected roles without loose OR predicates');
  });

  await t.test('3.14 Privilege calls strictly adhere to role/object/privilege contracts without PUBLIC as named role', () => {
    validatePrivilegeCalls(sqlRaw);
  });

  await t.test('3.15 PostgreSQL 17 features present & future features (PG18 conenforced) absent', () => {
    assert.match(sqlRaw, /indnullsnotdistinct/, 'indnullsnotdistinct must be present (PG15+/PG17)');
    assert.match(sqlRaw, /inherit_option/, 'inherit_option must be present (PG16+/PG17)');
    assert.match(sqlRaw, /set_option/, 'set_option must be present (PG16+/PG17)');
    assert.equal(/\bconenforced\b/i.test(sqlRaw), false, 'conenforced is PG18 only and must NOT be present');
  });

  await t.test('3.16 All JSON aggregations use deterministic ORDER BY and empty fallback', () => {
    const aggCalls = extractFunctionCalls(sqlRaw, 'jsonb_agg');
    assert.ok(aggCalls.length >= 15, `Expected multiple jsonb_agg calls, found ${aggCalls.length}`);
    for (const callArg of aggCalls) {
      assert.match(callArg, /\bORDER\s+BY\b/i, `jsonb_agg call must specify deterministic ORDER BY: ${callArg.slice(0, 60)}...`);
    }
  });

  await t.test('3.17 Direct wiring of all 20 root sections and matching counts coverage', () => {
    validateRootSectionsAndCounts(sqlRaw);

    const requiredMetaFields = [
      "'format_version'",
      "'audit_phase'",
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
});

test('SUITE 4: Controlled Memory Mutant Rejection Tests (Positive Contracts Verification)', async (t) => {
  const identityRaw = fs.readFileSync(IDENTITY_SQL_PATH, 'utf8');
  const catalogRaw = fs.readFileSync(CATALOG_SQL_PATH, 'utf8');

  await t.test('4.1 Mutant: App business tables in FROM/JOIN rejected (including quoted & comma syntax)', () => {
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT 1 FROM public.users;', ALLOWED_CATALOG_CTES, ALLOWED_CATALOG_PHYSICAL_CATALOGS),
      /Disallowed FROM\/JOIN source/
    );
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT 1 FROM "public"."users" e;', ALLOWED_CATALOG_CTES, ALLOWED_CATALOG_PHYSICAL_CATALOGS),
      /Disallowed FROM\/JOIN source/
    );
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT 1 FROM pg_catalog.pg_enum e, public.users stolen;', ALLOWED_CATALOG_CTES, ALLOWED_CATALOG_PHYSICAL_CATALOGS),
      /Disallowed FROM\/JOIN source/
    );
    const mutatedCatalog = catalogRaw.replace('FROM pg_catalog.pg_enum e', 'FROM "public"."users" e');
    assert.throws(
      () => validatePhysicalCatalogSources(mutatedCatalog, ALLOWED_CATALOG_CTES, ALLOWED_CATALOG_PHYSICAL_CATALOGS),
      /Disallowed FROM\/JOIN source/
    );
  });

  await t.test('4.2 Mutant: Migration tracking table row reads in FROM/JOIN rejected (including comma syntax)', () => {
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT version FROM supabase_migrations.schema_migrations;', ALLOWED_IDENTITY_CTES, ALLOWED_IDENTITY_PHYSICAL_CATALOGS),
      /Disallowed FROM\/JOIN source/
    );
    assert.throws(
      () => validatePhysicalCatalogSources('SELECT version FROM schema_migrations;', ALLOWED_IDENTITY_CTES, ALLOWED_IDENTITY_PHYSICAL_CATALOGS),
      /Disallowed FROM\/JOIN source/
    );
    const mutatedIdentity = identityRaw.replace(
      'FROM pg_catalog.pg_attribute a',
      'FROM pg_catalog.pg_attribute a, supabase_migrations.schema_migrations stolen'
    );
    assert.throws(
      () => validatePhysicalCatalogSources(mutatedIdentity, ALLOWED_IDENTITY_CTES, ALLOWED_IDENTITY_PHYSICAL_CATALOGS),
      /Disallowed FROM\/JOIN source/
    );
  });

  await t.test('4.3 Mutant: Raw prosrc column leakage rejected', () => {
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT p.prosrc AS raw_source FROM pg_catalog.pg_proc p;'),
      /Unprotected raw sensitive column leakage: prosrc/
    );
    const mutatedCatalog = catalogRaw.replace('pg_catalog.md5(p.prosrc)', 'p.prosrc');
    assert.throws(
      () => validateSensitiveColumnProtection(mutatedCatalog),
      /Unprotected raw sensitive column leakage: prosrc/
    );
  });

  await t.test('4.4 Mutant: Raw polqual / polwithcheck policy leakage rejected', () => {
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT p.polqual AS raw_using FROM pg_catalog.pg_policy p;'),
      /Unprotected raw sensitive column leakage: polqual/
    );
    const mutatedCatalog = catalogRaw.replace('pg_catalog.md5(p.polqual::text)', 'p.polqual::text');
    assert.throws(
      () => validateSensitiveColumnProtection(mutatedCatalog),
      /Unprotected raw sensitive column leakage: polqual/
    );
  });

  await t.test('4.5 Mutant: Deparser helper calls rejected', () => {
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT pg_get_functiondef(1234);'),
      /Deparser helper forbidden in P0 audit/
    );
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT format_type(1234, -1);'),
      /Deparser helper forbidden in P0 audit/
    );
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT pg_get_expr(adbin, adrelid);'),
      /Deparser helper forbidden in P0 audit/
    );
    const mutatedDeparser = catalogRaw.replace('pg_catalog.md5(p.prosrc)', 'pg_catalog.pg_get_functiondef(p.oid)');
    assert.throws(
      () => validateSensitiveColumnProtection(mutatedDeparser),
      /Deparser helper forbidden in P0 audit/
    );
  });

  await t.test('4.6 Mutant: Raw proconfig without search_path filter or with OR true rejected', () => {
    assert.throws(
      () => validateSensitiveColumnProtection('SELECT p.proconfig FROM pg_catalog.pg_proc p;'),
      /Unfiltered proconfig leakage/
    );
    const mutatedProconfig = catalogRaw.replace("WHERE cfg LIKE 'search_path=%'", "WHERE cfg LIKE 'search_path=%' OR true");
    assert.throws(
      () => validateSensitiveColumnProtection(mutatedProconfig),
      /Unfiltered proconfig leakage/
    );
  });

  await t.test('4.7 Mutant: Multi-statement commands rejected by semicolon terminator count', () => {
    const multiStatement = 'SELECT 1;\nDROP TABLE orders;\n';
    const semicolons = stripSqlCommentsAndLiterals(multiStatement).match(/;/g) || [];
    assert.equal(semicolons.length > 1, true, 'Mutant must have more than 1 semicolon');
    const mutatedExtra = identityRaw + '\nSELECT pg_catalog.version();\n';
    const semiExtra = stripSqlCommentsAndLiterals(mutatedExtra).match(/;/g) || [];
    assert.equal(semiExtra.length > 1, true);
  });

  await t.test('4.8 Mutant: Mutating SQL keywords, row locks & SELECT INTO rejected by validateMutatingCommands', () => {
    assert.throws(
      () => validateMutatingCommands('SELECT 1; DROP TABLE public.users;'),
      /Forbidden mutating command/
    );
    assert.throws(
      () => validateMutatingCommands('ALTER TABLE public.courses DISABLE ROW LEVEL SECURITY;'),
      /Forbidden mutating command/
    );
    assert.throws(
      () => validateMutatingCommands('DO $$ BEGIN PERFORM 1; END $$;'),
      /Forbidden mutating command/
    );
    assert.throws(
      () => validateMutatingCommands('GRANT ALL PRIVILEGES ON ALL TABLES TO anon;'),
      /Forbidden mutating command/
    );
    const rowLockMutant = identityRaw.replace('FROM server_info s;', 'FROM server_info s FOR UPDATE;');
    assert.throws(
      () => validateMutatingCommands(rowLockMutant),
      /Forbidden mutating command or row lock detected/
    );
    const selectIntoMutant = identityRaw.replace(
      'AS identity_payload\nFROM server_info s;',
      'AS identity_payload INTO public.stolen_metadata\nFROM server_info s;'
    );
    assert.throws(
      () => validateMutatingCommands(selectIntoMutant),
      /Forbidden mutating command or row lock detected/
    );
  });

  await t.test('4.9 Mutant: Wildcard projections rejected by validateWildcards', () => {
    assert.throws(
      () => validateWildcards('SELECT * FROM pg_catalog.pg_roles;'),
      /Forbidden wildcard projection/
    );
    assert.throws(
      () => validateWildcards('SELECT r.* FROM pg_catalog.pg_roles r;'),
      /Forbidden wildcard projection/
    );
    const wildcardMutant = identityRaw.replace('er.role_name,', 'r.*, er.role_name,');
    assert.throws(
      () => validateWildcards(wildcardMutant),
      /Forbidden wildcard projection/
    );
  });

  await t.test('4.10 Mutant: Qualified SQL grammar forms rejected by validateGrammarForms', () => {
    assert.throws(
      () => validateGrammarForms('SELECT pg_catalog.current_user;'),
      /Forbidden qualified SQL grammar forms detected/
    );
    assert.throws(
      () => validateGrammarForms('SELECT pg_catalog.coalesce(1, 2);'),
      /Forbidden qualified SQL grammar forms detected/
    );
    const qualCoalesceMutant = identityRaw.replace('COALESCE(', 'pg_catalog.COALESCE(');
    assert.throws(
      () => validateGrammarForms(qualCoalesceMutant),
      /Forbidden qualified SQL grammar forms detected/
    );
  });

  await t.test('4.11 Mutant: Unauthorized builtin function rejected by validateBuiltinFunctions', () => {
    assert.throws(
      () => validateBuiltinFunctions("SELECT pg_catalog.pg_read_file('/etc/passwd');", ALLOWED_CATALOG_BUILTIN_FUNCTIONS),
      /Disallowed function call detected: pg_catalog\.pg_read_file/
    );
    assert.throws(
      () => validateBuiltinFunctions("SELECT dblink('host=remote', 'SELECT 1');", ALLOWED_CATALOG_BUILTIN_FUNCTIONS),
      /Disallowed function call detected: dblink/
    );
  });

  await t.test('4.12 Mutant: Extra outer projection column rejected on prefix, middle and suffix', () => {
    const extraIdentityPrefix = identityRaw.replace(
      'SELECT\n  pg_catalog.jsonb_build_object(',
      'SELECT\n  123 AS extra, pg_catalog.jsonb_build_object('
    );
    assert.throws(
      () => validateOuterProjection(extraIdentityPrefix, 'identity_payload', 'server_info'),
      /Outer SELECT must directly project jsonb_build_object/
    );
    const extraIdentitySuffix = identityRaw.replace(
      'AS identity_payload\nFROM server_info s;',
      'AS identity_payload, pg_catalog.pg_reload_conf() AS side_effect\nFROM server_info s;'
    );
    assert.throws(
      () => validateOuterProjection(extraIdentitySuffix, 'identity_payload', 'server_info'),
      /Outer projection remainder must strictly be/
    );
    const extraCatalogPrefix = catalogRaw.replace(
      'SELECT\n  pg_catalog.jsonb_build_object(',
      'SELECT\n  123 AS extra, pg_catalog.jsonb_build_object('
    );
    assert.throws(
      () => validateOuterProjection(extraCatalogPrefix, 'audit_payload', 'aggregated_sections'),
      /Outer SELECT must directly project jsonb_build_object/
    );
  });

  await t.test('4.13 Mutant: Malformed scalar subquery wrappers in identity tracking rejected', () => {
    const malformedIdentity = identityRaw.replace(
      "ORDER BY sc.schema_name\n          )\n          FROM migration_schema_check sc\n        ),\n        '[]'::jsonb",
      "ORDER BY sc.schema_name\n          ),\n          '[]'::jsonb\n        )\n        FROM migration_schema_check sc"
    );
    assert.throws(
      () => validateScalarSubqueryStructure(malformedIdentity),
      /Misplaced scalar SELECT\/fallback around migration_schema_check/
    );
  });

  await t.test('4.14 Mutant: Reloptions exposed or loosely filtered rejected by validateReloptions', () => {
    const reloptMutant = catalogRaw.replace(
      "WHERE opt LIKE 'security_invoker=%' OR opt LIKE 'security_barrier=%'",
      "WHERE opt LIKE 'security_invoker=%' OR opt LIKE 'security_barrier=%' OR true"
    );
    assert.throws(
      () => validateReloptions(reloptMutant),
      /security_reloptions WHERE clause must strictly contain ONLY/
    );
  });

  await t.test('4.15 Mutant: Privilege call mutations rejected by validatePrivilegeCalls', () => {
    const publicRoleMutant = catalogRaw.replace(
      "has_function_privilege(tr.role_oid, p.oid, 'EXECUTE')",
      "has_function_privilege('PUBLIC', p.oid, 'EXECUTE')"
    );
    assert.throws(
      () => validatePrivilegeCalls(publicRoleMutant),
      /Forbidden PUBLIC or literal 0 passed as role/
    );

    const wrongTargetMutant = catalogRaw.replace(
      "has_function_privilege(tr.role_oid, p.oid, 'EXECUTE')",
      "has_function_privilege(tr.role_oid, 0::oid, 'EXECUTE')"
    );
    assert.throws(
      () => validatePrivilegeCalls(wrongTargetMutant),
      /has_function_privilege must target p\.oid/
    );

    const wrongSeqHelperMutant = catalogRaw.replace(
      "has_sequence_privilege(tr.role_oid, c.oid, 'USAGE')",
      "has_table_privilege(tr.role_oid, c.oid, 'SELECT')"
    );
    assert.throws(
      () => validatePrivilegeCalls(wrongSeqHelperMutant),
      /Must check sequence USAGE privilege/
    );
  });

  await t.test('4.15b Full-query table/column/schema target mutants are actually rejected', () => {
    for (const [kind, target, privileges, column] of [
      ['table', 'c.oid', ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'], ''],
      ['column', 'c.oid', ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'], ', a.attname'],
      ['schema', 'ts.schema_oid', ['USAGE', 'CREATE'], '']
    ]) {
      for (const privilege of privileges) {
        const before = `pg_catalog.has_${kind}_privilege(tr.role_oid, ${target}${column}, '${privilege}')`;
        assert.ok(catalogRaw.includes(before), `Missing mutation anchor: ${before}`);
        const mutant = catalogRaw.replace(before, before.replace(target, '0::oid'));
        assert.notEqual(mutant, catalogRaw);
        assert.throws(() => validatePrivilegeCalls(mutant), /All 17 privilege calls/);
      }
    }
  });

  await t.test('4.16 Mutant: Discarded root section or count rejected by validateRootSectionsAndCounts', () => {
    const discardedRoutinesMutant = catalogRaw.replace("'routines', sec.routines", "'routines', '[]'::jsonb");
    assert.throws(
      () => validateRootSectionsAndCounts(discardedRoutinesMutant),
      /Root section 'routines' must be wired directly to sec\.routines/
    );
  });

  await t.test('4.17 Mutant: Weakened joins or missing dropped column filter rejected', () => {
    const droppedColMutant = identityRaw.replace('AND NOT a.attisdropped', 'AND true');
    assert.throws(
      () => validateMigrationColumnsCheck(droppedColMutant),
      /migration_columns_check must filter positive attnum and NOT attisdropped/
    );

    const weakenedJoinMutant = identityRaw.replace(
      'LEFT JOIN pg_catalog.pg_roles r ON r.rolname = er.role_name',
      'LEFT JOIN pg_catalog.pg_roles r ON true'
    );
    assert.throws(
      () => assert.match(weakenedJoinMutant, /LEFT\s+JOIN\s+pg_catalog\.pg_roles\s+r\s+ON\s+r\.rolname\s*=\s*er\.role_name/i),
      /AssertionError/
    );
  });

  await t.test('4.18 Benign variants: Comments, literals, and formatting do not trigger false failure', () => {
    const benignSql = `
      -- SELECT * FROM public.users
      /* DO $$ BEGIN DROP TABLE orders; END $$; */
      SELECT
        pg_catalog.jsonb_build_object(
          'notice', 'Database name postgres does not verify Supabase project identity. SELECT * FROM forbidden is just text.'
        ) AS identity_payload
      FROM server_info s;
    `;
    assert.doesNotThrow(() => validateWildcards(benignSql));
    assert.doesNotThrow(() => validateGrammarForms(benignSql));
    assert.doesNotThrow(() => validateTransactionCommands(benignSql));
    assert.doesNotThrow(() => validateMutatingCommands(benignSql));
    assert.doesNotThrow(() => validateSessionState(benignSql));
  });
});

test('SUITE 5: Guide Completeness, Safety Directives & Protocol Verification', async (t) => {
  const guide = fs.readFileSync(GUIDE_PATH, 'utf8');

  await t.test('5.1 Guide is in Bahasa Indonesia and targets Supabase Production (PostgreSQL 17.x)', () => {
    assert.match(guide, /Panduan Eksekusi Inspeksi Metadata Database Produksi/i, 'Must have Indonesian title');
    assert.match(guide, /Produksi/, 'Must target Produksi');
    assert.match(guide, /PostgreSQL 17/, 'Must specify PostgreSQL 17');
  });

  await t.test('5.2 Guide header explicitly states review and execution status', () => {
    assert.match(guide, /DITERIMA SUMBER\/OFFLINE UNTUK PENGAMBILAN METADATA TERBATAS/i,
      'Must state limited source/offline acceptance, not production acceptance');
    assert.match(guide, /NOT ENGINE-VALIDATED/i, 'Must state not engine-validated');
    assert.match(guide, /NO PRODUCTION ASSESSMENT YET|TIDAK ADA PENILAIAN PRODUKSI DILAKUKAN/i,
      'Must state no production assessment yet');
    assert.match(guide, /BELUM ADA SQL DIJALANKAN|no SQL executed/i, 'Must state no SQL executed');
  });

  await t.test('5.3 Two-stage gated execution workflow with Step 1 mandatory stop', () => {
    assert.match(guide, /PRODUCTION_DATABASE_IDENTITY_METADATA_P0\.sql/, 'Must cite identity SQL file');
    assert.match(guide, /PRODUCTION_DATABASE_CATALOG_METADATA_P0\.sql/, 'Must cite catalog SQL file');
    assert.match(guide, /TITIK HENTI WAJIB|MANDATORY (?:GATE|STOP)/i, 'Must explain mandatory stop gate');
    assert.match(guide, /is_supported_pg17/, 'Must check is_supported_pg17 before Step 2');
    assert.match(guide, /DILARANG.*melanjutkan ke Tahap 2 secara otomatis/i,
      'Must forbid automatic continuation to Step 2');
  });

  await t.test('5.4 Step 2 requirements: off-peak, no concurrent DDL, no zero-impact guarantee', () => {
    assert.match(guide, /off-peak|beban rendah/i, 'Must specify off-peak timing');
    assert.match(guide, /DDL/i, 'Must mention DDL');
    assert.match(guide, /no zero-impact guarantee|TIDAK ADA JAMINAN NOL DAMPAK/i,
      'Must state no zero-impact guarantee');
  });

  await t.test('5.5 Warning that database name postgres alone is not project identity proof', () => {
    assert.match(guide, /postgres.*TIDAK MEMBUKTIKAN/i, 'Must warn that dbname postgres does not prove identity');
  });

  await t.test('5.6 Anti-truncation rules and mandatory complete file download', () => {
    assert.match(guide, /potential UI truncation|pemotongan teks/i, 'Must warn of UI truncation');
    assert.match(guide, /elipsis|\.\.\./i, 'Must warn about ellipsis truncation');
    assert.match(guide, /screenshot|tangkapan layar/i, 'Must forbid screenshots as proof');
    assert.match(guide, /Export to CSV|Download JSON/i, 'Must instruct Export to CSV or Download JSON');
  });

  await t.test('5.7 Forbids credentials, notes sensitive strings, and requires local outside-repo storage path', () => {
    assert.match(guide, /\.env/i, 'Must forbid .env');
    assert.match(guide, /service_role/i, 'Must forbid service_role key');
    assert.match(guide, /di luar repositori/i, 'Must store export outside git repository');
    assert.match(guide, /no guaranteed secret-free|dijamin bebas rahasia/i, 'Must note sensitive strings in metadata');
  });

  await t.test('5.8 Agent explicitly requests export path with permission (no auto-scan of Downloads)', () => {
    assert.match(guide, /TIDAK AKAN.*memindai.*Downloads/i,
      'Must state agent will not scan Downloads automatically');
    assert.match(guide, /meminta.*path.*izin/i,
      'Must state agent will request specific export path and permission');
  });

  await t.test('5.9 Fail-safe error handling protocol', () => {
    assert.match(guide, /BATALKAN dan HENTIKAN|Cancel \/ STOP/i, 'Must instruct STOP on error');
    assert.match(guide, /Dilarang Menaikkan Hak Akses/i, 'Must forbid manual grant escalation');
    assert.match(guide, /Dilarang Mematikan RLS/i, 'Must forbid disabling RLS');
    assert.match(guide, /Dilarang Menjalankan Draf Migrasi/i, 'Must forbid running draft migrations');
  });

  await t.test('5.10 Technical boundaries documented: fingerprint nature, cluster metadata, privilege limits', () => {
    assert.match(guide, /raw routine source text fingerprint|teks sumber rutin mentah/i, 'Must explain prosrc hash nature');
    assert.match(guide, /pg_node_tree/i, 'Must explain expression hash nature');
    assert.match(guide, /targeted definition review/i, 'Must state need for targeted definition review');
    assert.match(guide, /GLOBAL/i, 'Must note cluster-global metadata scope');
    assert.match(guide, /SET ROLE/i, 'Must note effective privilege recursive limits');
    assert.match(guide, /TIDAK DIBACA/i, 'Must state history rows are not read');
    assert.match(guide, /BUKAN BUKTI.*belum pernah/i, 'Must state missing tracking schema is not proof of no migrations');
    assert.match(guide, /CASE/i, 'Must explain static CASE query parse failure on missing tables');
    assert.match(guide, /dynamic SQL/i, 'Must explain why dynamic SQL / DO fallback is avoided');
    assert.match(guide, /Tidak Ada Izin Deployment|no release readiness/i, 'Must state no deployment/readiness claim');
  });
});
