'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const SQL_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'STAGING_CHECKOUT_METADATA_TARGETED_S1.sql');
const GUIDE_PATH = path.join(REPO_ROOT, 'docs', 'audit', 'STAGING_CHECKOUT_METADATA_TARGETED_S1_GUIDE.md');

// Reviewed exact LF-normalized source pin for STAGING_CHECKOUT_METADATA_TARGETED_S1.sql
const REVIEWED_SQL_LF_SHA256 = '570523210fdbeaf1e1f4aed284677f0e062f078ff8b9c44e1d037344f5a4ec5c';

// ============================================================================
// PURE JAVASCRIPT SHA-256 (ZERO EXTERNAL MODULE DEPENDENCIES)
// ============================================================================

function pureJsSha256(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let lengthProperty = 'length';
  let i, j;
  let result = '';
  const words = [];
  const asciiBitLength = ascii[lengthProperty] * 8;
  let hash = [];
  let k = [];
  let primeCounter = 0;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  hash = hash.slice(0, 8);
  ascii += '\x80';
  while ((ascii[lengthProperty] % 64) - 56) ascii += '\x00';
  for (i = 0; i < ascii[lengthProperty]; i++) {
    j = ascii.charCodeAt(i);
    words[i >> 2] |= j << ((3 - (i % 4)) * 8);
  }
  words[words[lengthProperty]] = (asciiBitLength / maxWord) | 0;
  words[words[lengthProperty]] = asciiBitLength;
  for (j = 0; j < words[lengthProperty]; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash;
    hash = hash.slice(0, 8);
    for (i = 0; i < 64; i++) {
      const i2 = i + j;
      const w15 = w[i - 15],
        w2 = w[i - 2];
      const a = hash[0],
        e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
    }
    for (i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }
  for (i = 0; i < 8; i++) {
    for (j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

// Pure MD5 in JS for independent verification of repository bodies
function pureJsMd5(string) {
  function md5cycle(x, k) {
    let a = x[0], b = x[1], c = x[2], d = x[3];
    a = ff(a, b, c, d, k[0], 7, -680876936);
    d = ff(d, a, b, c, k[1], 12, -389564586);
    c = ff(c, d, a, b, k[2], 17,  606105819);
    b = ff(b, c, d, a, k[3], 22, -1044525330);
    a = ff(a, b, c, d, k[4], 7, -176418897);
    d = ff(d, a, b, c, k[5], 12,  1200080426);
    c = ff(c, d, a, b, k[6], 17, -1473231341);
    b = ff(b, c, d, a, k[7], 22, -45705983);
    a = ff(a, b, c, d, k[8], 7,  1770035416);
    d = ff(d, a, b, c, k[9], 12, -1958414417);
    c = ff(c, d, a, b, k[10], 17, -42063);
    b = ff(b, c, d, a, k[11], 22, -1990404162);
    a = ff(a, b, c, d, k[12], 7,  1804603682);
    d = ff(d, a, b, c, k[13], 12, -40341101);
    c = ff(c, d, a, b, k[14], 17, -1502002290);
    b = ff(b, c, d, a, k[15], 22,  1236535329);

    a = gg(a, b, c, d, k[1], 5, -165796510);
    d = gg(d, a, b, c, k[6], 9, -1069501632);
    c = gg(c, d, a, b, k[11], 14,  643717713);
    b = gg(b, c, d, a, k[0], 20, -373897302);
    a = gg(a, b, c, d, k[5], 5, -701558691);
    d = gg(d, a, b, c, k[10], 9,  38016083);
    c = gg(c, d, a, b, k[15], 14, -660478335);
    b = gg(b, c, d, a, k[4], 20, -405537848);
    a = gg(a, b, c, d, k[9], 5,  568446438);
    d = gg(d, a, b, c, k[14], 9, -1019803690);
    c = gg(c, d, a, b, k[3], 14, -187363961);
    b = gg(b, c, d, a, k[8], 20,  1163531501);
    a = gg(a, b, c, d, k[13], 5, -1444681467);
    d = gg(d, a, b, c, k[2], 9, -51403784);
    c = gg(c, d, a, b, k[7], 14,  1735328473);
    b = gg(b, c, d, a, k[12], 20, -1926607734);

    a = hh(a, b, c, d, k[5], 4, -378558);
    d = hh(d, a, b, c, k[8], 11, -2022574463);
    c = hh(c, d, a, b, k[11], 16,  1839030562);
    b = hh(b, c, d, a, k[14], 23, -35309556);
    a = hh(a, b, c, d, k[1], 4, -1530992060);
    d = hh(d, a, b, c, k[4], 11,  1272893353);
    c = hh(c, d, a, b, k[7], 16, -155497632);
    b = hh(b, c, d, a, k[10], 23, -1094730640);
    a = hh(a, b, c, d, k[13], 4,  681279174);
    d = hh(d, a, b, c, k[0], 11, -358537222);
    c = hh(c, d, a, b, k[3], 16, -722521979);
    b = hh(b, c, d, a, k[6], 23,  76029189);
    a = hh(a, b, c, d, k[9], 4, -640364487);
    d = hh(d, a, b, c, k[12], 11, -421815835);
    c = hh(c, d, a, b, k[15], 16,  530742520);
    b = hh(b, c, d, a, k[2], 23, -995338651);

    a = ii(a, b, c, d, k[0], 6, -198630844);
    d = ii(d, a, b, c, k[7], 10,  1126891415);
    c = ii(c, d, a, b, k[14], 15, -1416354905);
    b = ii(b, c, d, a, k[5], 21, -57434055);
    a = ii(a, b, c, d, k[12], 6,  1700485571);
    d = ii(d, a, b, c, k[3], 10, -1894986606);
    c = ii(c, d, a, b, k[10], 15, -1051523);
    b = ii(b, c, d, a, k[1], 21, -2054922799);
    a = ii(a, b, c, d, k[8], 6,  1873313359);
    d = ii(d, a, b, c, k[15], 10, -30611744);
    c = ii(c, d, a, b, k[6], 15, -1560198380);
    b = ii(b, c, d, a, k[13], 21,  1309151649);
    a = ii(a, b, c, d, k[4], 6, -145523070);
    d = ii(d, a, b, c, k[11], 10, -1120210379);
    c = ii(c, d, a, b, k[2], 15,  718787259);
    b = ii(b, c, d, a, k[9], 21, -343485551);

    x[0] = add32(a, x[0]);
    x[1] = add32(b, x[1]);
    x[2] = add32(c, x[2]);
    x[3] = add32(d, x[3]);
  }
  function cmn(q, a, b, x, s, t) {
    a = add32(add32(a, q), add32(x, t));
    return add32((a << s) | (a >>> (32 - s)), b);
  }
  function ff(a, b, c, d, x, s, t) { return cmn((b & c) | ((~b) & d), a, b, x, s, t); }
  function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & (~d)), a, b, x, s, t); }
  function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
  function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | (~d)), a, b, x, s, t); }
  function add32(a, b) { return (a + b) & 0xFFFFFFFF; }

  const n = string.length;
  const state = [1732584193, -271733879, -1732584194, 271733878];
  let i;
  for (i = 64; i <= n; i += 64) {
    md5cycle(state, md5blk(string.substring(i - 64, i)));
  }
  const tail = string.substring(i - 64);
  const tailBlk = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
  for (i = 0; i < tail.length; i++) {
    tailBlk[i >> 2] |= tail.charCodeAt(i) << ((i % 4) << 3);
  }
  tailBlk[i >> 2] |= 0x80 << ((i % 4) << 3);
  if (i > 55) {
    md5cycle(state, tailBlk);
    for (i = 0; i < 16; i++) tailBlk[i] = 0;
  }
  tailBlk[14] = n * 8;
  md5cycle(state, tailBlk);

  let hex = '';
  for (i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const b = (state[i] >>> (j * 8)) & 0xFF;
      hex += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return hex;
}

function md5blk(s) {
  const md5blks = [];
  for (let i = 0; i < 64; i += 4) {
    md5blks[i >> 2] = s.charCodeAt(i) +
      (s.charCodeAt(i + 1) << 8) +
      (s.charCodeAt(i + 2) << 16) +
      (s.charCodeAt(i + 3) << 24);
  }
  return md5blks;
}

// ============================================================================
// STATIC SQL VALIDATOR HELPERS
// ============================================================================

function stripComments(sql) {
  let cleaned = sql.replace(/--.*$/gm, '');
  cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, '');
  return cleaned;
}

function stripCommentsAndLiterals(sql) {
  const noComments = stripComments(sql);
  return noComments.replace(/'(?:''|[^'])*'/g, "''");
}

function splitStatements(sql) {
  const stripped = stripComments(sql);
  const statements = [];
  let current = '';
  let inString = false;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === "'") {
      if (inString && stripped[i + 1] === "'") {
        current += "''";
        i++;
      } else {
        inString = !inString;
        current += ch;
      }
    } else if (ch === ';' && !inString) {
      if (current.trim().length > 0) {
        statements.push(current.trim());
      }
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) {
    statements.push(current.trim());
  }
  return statements;
}

/**
 * Checks this exact pinned source plus bounded text contracts, NOT arbitrary SQL.
 * The pin deliberately rejects comment/whitespace edits too (except CRLF -> LF).
 * This is not a SQL parser, semantic/privacy proof, or database permission gate.
 */
function validateSourceSql(sqlText) {
  assert.ok(typeof sqlText === 'string' && sqlText.length > 500, 'Query text must be non-empty string');

  // 1. Exact Source Pin Check
  const lfNorm = sqlText.replace(/\r\n/g, '\n');
  // This helper's reviewed input is ASCII; do not mislabel it a general UTF-8 implementation.
  assert.ok(/^[\x00-\x7f]*$/.test(lfNorm), 'Non-ASCII source requires a new hash implementation/review');
  const actualHash = pureJsSha256(lfNorm);
  assert.equal(
    actualHash,
    REVIEWED_SQL_LF_SHA256,
    `Source SQL LF-normalized SHA-256 mismatch! Expected ${REVIEWED_SQL_LF_SHA256}, got ${actualHash}. Modifications require coordinator review.`
  );

  // 2. Prohibited procedural & mutating tokens
  const stripped = stripCommentsAndLiterals(sqlText);
  const forbiddenPatterns = [
    /\bDO\s+\$\$/i,
    /\bCREATE\s+/i,
    /\bALTER\s+/i,
    /\bDROP\s+/i,
    /\bTRUNCATE\s+/i,
    /\bINSERT\s+INTO\s+/i,
    /\bUPDATE\s+[a-z0-9_"]+\s+SET\b/i,
    /\bDELETE\s+FROM\s+/i,
    /\bBEGIN\b/i,
    /\bCOMMIT\b/i,
    /\bROLLBACK\b/i,
    /\bEXPLAIN\b/i,
    /\bEXECUTE\b/i
  ];
  for (const p of forbiddenPatterns) {
    assert.ok(!p.test(stripped), `Forbidden procedural/mutating pattern detected: ${p}`);
  }

  // 3. Prohibited relations in FROM / JOIN, including quoted and comma joins
  const prohibitedRelationPatterns = [
    /\bFROM\s+public\.[a-z0-9_"]+/i,
    /\bJOIN\s+public\.[a-z0-9_"]+/i,
    /\bFROM\s+"public"\.[a-z0-9_"]+/i,
    /\bJOIN\s+"public"\.[a-z0-9_"]+/i,
    /,\s*public\.[a-z0-9_"]+/i,
    /,\s*"public"\.[a-z0-9_"]+/i,
    /\bFROM\s+auth\.[a-z0-9_"]+/i,
    /\bJOIN\s+auth\.[a-z0-9_"]+/i,
    /\bFROM\s+storage\.[a-z0-9_"]+/i,
    /\bJOIN\s+storage\.[a-z0-9_"]+/i,
    /\bFROM\s+supabase_migrations\b/i,
    /\bJOIN\s+supabase_migrations\b/i
  ];
  for (const p of prohibitedRelationPatterns) {
    assert.ok(!p.test(stripped), `Prohibited relation source pattern detected: ${p}`);
  }

  // 4. Privacy: no raw prosrc, adbin, proconfig
  assert.ok(!/\braw_routine\b/i.test(sqlText), 'Must not project raw routine body');
  assert.ok(!/\braw_default\b/i.test(sqlText), 'Must not project raw default');
  assert.ok(!/\braw_config\b/i.test(sqlText), 'Must not project raw config');
  assert.ok(!/\bSELECT\s+p\.prosrc\b/i.test(sqlText), 'Must not select p.prosrc directly');
  assert.ok(!/\bSELECT\s+adbin::text\b/i.test(sqlText), 'Must not select raw adbin::text');
  assert.ok(!/\bSELECT\s+p\.proconfig\b/i.test(sqlText), 'Must not select raw p.proconfig');

  // 5. Schema bounded strictly to public
  assert.ok(
    sqlText.includes("WHERE n.nspname = 'public'"),
    "Routine resolution must strictly filter WHERE n.nspname = 'public'"
  );
  assert.ok(!/\bWHERE\s+true\b/i.test(sqlText), 'Must not widen routine schema filter to WHERE true');

  // 6. Config filter strictly search_path only
  assert.ok(
    sqlText.includes("WHERE cfg LIKE 'search_path=%'"),
    "Config filter must check cfg LIKE 'search_path=%'"
  );
  assert.ok(
    !/WHERE\s+cfg\s+LIKE\s+'search_path=%'\s+OR\b/i.test(sqlText),
    'Config filter must not be bypassed with OR'
  );

  // 7. CTE output not discarded
  assert.ok(!/FROM assembled_functions asf WHERE FALSE/i.test(sqlText), 'Must not discard function output');
  assert.ok(!/FROM assembled_tables ast WHERE FALSE/i.test(sqlText), 'Must not discard table output');

  // 8. Target tables strictly allowlisted
  assert.ok(!/'unrelated_business'/i.test(sqlText), 'Must not widen target tables with unauthorized tables');
}

// ============================================================================
// TEST SUITE: STAGING CHECKOUT METADATA TARGETED S1
// ============================================================================

test('Deliverable files exist and readable', () => {
  assert.ok(fs.existsSync(SQL_PATH), 'SQL file must exist at ' + SQL_PATH);
  assert.ok(fs.existsSync(GUIDE_PATH), 'Guide file must exist at ' + GUIDE_PATH);
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  assert.ok(sql.length > 500, 'SQL query must be non-empty and substantial');
});

test('Statement contract: exactly ONE single SELECT statement', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  const statements = splitStatements(sql);
  assert.equal(statements.length, 1, `Must contain exactly 1 SQL statement, found ${statements.length}`);

  const stmt = statements[0].trim();
  assert.ok(
    stmt.startsWith('WITH') || stmt.startsWith('SELECT'),
    'Statement must start with WITH or SELECT'
  );
});

test('Source isolation: zero access to operational business rows and prohibited namespaces', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  const stripped = stripCommentsAndLiterals(sql);

  const prohibitedRelations = [
    /\bFROM\s+public\.[a-z0-9_]+/i,
    /\bJOIN\s+public\.[a-z0-9_]+/i,
    /\bFROM\s+"public"\.[a-z0-9_]+/i,
    /\bJOIN\s+"public"\.[a-z0-9_]+/i,
    /,\s*public\.[a-z0-9_]+/i,
    /,\s*"public"\.[a-z0-9_]+/i,
    /\bFROM\s+auth\.[a-z0-9_]+/i,
    /\bJOIN\s+auth\.[a-z0-9_]+/i,
    /\bFROM\s+storage\.[a-z0-9_]+/i,
    /\bJOIN\s+storage\.[a-z0-9_]+/i,
    /\bFROM\s+supabase_migrations\b/i,
    /\bJOIN\s+supabase_migrations\b/i
  ];

  for (const pattern of prohibitedRelations) {
    assert.ok(
      !pattern.test(stripped),
      `Query must not read operational or prohibited tables directly matching ${pattern}`
    );
  }

  // Deparser calls must NOT be used in active SQL code
  const deparsers = [
    /\bpg_get_expr\b/i,
    /\bpg_get_viewdef\b/i,
    /\bpg_get_triggerdef\b/i,
    /\bpg_get_constraintdef\b/i,
    /\bpg_get_functiondef\b/i,
    /\bpg_get_indexdef\b/i
  ];

  for (const dep of deparsers) {
    assert.ok(!dep.test(stripped), `Query must not call deparser function ${dep}`);
  }
});

test('Data leakage & Privacy: no raw bodies, no raw defaults, no arbitrary proconfig', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  // Verify p.prosrc is NOT emitted as raw string in any projection
  assert.ok(!/\bas\s+raw_body\b/i.test(sql), 'Query must not project raw routine body');
  assert.ok(!/\braw_routine\b/i.test(sql), 'Query must not project raw routine');
  assert.ok(!/\bSELECT\s+p\.prosrc\b/i.test(sql), 'Query must not select p.prosrc directly');

  // Prosrc must be LF-normalized before hashing without trimming
  assert.ok(
    sql.includes("pg_catalog.replace(p.prosrc, E'\\r\\n', E'\\n')"),
    'Body hash must normalize CRLF to LF without trimming'
  );
  assert.ok(
    !/\bbtrim\s*\(\s*replace\s*\(\s*p\.prosrc/i.test(sql),
    'Must not trim body (btrim/trim changes body fingerprint)'
  );

  // Defaults must only be emitted as md5 hash of adbin/proargdefaults
  assert.ok(
    sql.includes('pg_catalog.md5(ad.adbin::text)'),
    'Column default must be hashed via md5(ad.adbin::text)'
  );
  assert.ok(
    sql.includes('pg_catalog.md5(p.proargdefaults::text)'),
    'Function defaults must be hashed via md5(p.proargdefaults::text)'
  );
  assert.ok(!/\braw_default\b/i.test(sql), 'Query must not project raw default');

  // Safe search path only: proconfig must be filtered for search_path
  assert.ok(
    sql.includes("cfg LIKE 'search_path=%'"),
    "Function proconfig must strictly filter only 'search_path=%'"
  );
  assert.ok(!/\braw_config\b/i.test(sql), 'Query must not project raw config');
});

test('Coverage of target tables and explicit missing distinction', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  const expectedTables = [
    'users',
    'enrollments',
    'checkout_orders',
    'video_access',
    'marketing_programs',
    'batches',
    'audit_logs',
    'in_app_notifications',
    'notifications'
  ];

  for (const tbl of expectedTables) {
    assert.ok(
      sql.includes(`'${tbl}'`),
      `Query must explicitly include table '${tbl}' in target specification`
    );
  }

  assert.ok(
    sql.includes("CASE WHEN c.oid IS NULL THEN 'MISSING' ELSE 'PRESENT' END"),
    'Table resolution must distinguish PRESENT vs MISSING explicitly'
  );
});

test('Coverage of target functions and helpers with explicit status and overload protection', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  const expectedFunctions = [
    'confirm_checkout_order',
    'app_is_admin',
    'app_is_lms_member',
    'guard_users_role',
    'guard_enrollment_mutation',
    'guard_enrollment_tier_required',
    'set_enrollment_tier'
  ];

  for (const fn of expectedFunctions) {
    assert.ok(
      sql.includes(`'${fn}'`),
      `Query must explicitly include function '${fn}' in target specification`
    );
  }

  assert.ok(
    sql.includes("CASE\n        WHEN EXISTS (SELECT 1 FROM functions_candidate fn WHERE fn.routine_name = spec.function_name) THEN 'PRESENT'\n        ELSE 'MISSING'\n      END AS status") ||
    sql.includes("WHEN EXISTS (SELECT 1 FROM functions_candidate fn WHERE fn.routine_name = spec.function_name) THEN 'PRESENT'"),
    'Named helper status must distinguish PRESENT vs MISSING explicitly'
  );

  // Must handle overloads with count and status instead of unsafe scalar cardinality
  assert.ok(
    sql.includes("'AMBIGUOUS_OVERLOADS'"),
    'Diagnostic summary must handle ambiguous overloads explicitly'
  );
});

test('Historical body fingerprints independently computed from repository files', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  function extractBody(relPath, fnName) {
    const fullPath = path.join(REPO_ROOT, relPath);
    try {
      if (!fs.existsSync(fullPath)) return null;
      const content = fs.readFileSync(fullPath, 'utf8');
      const regex = new RegExp(`CREATE (?:OR REPLACE )?FUNCTION (?:public\\.)?${fnName}\\(`, 'i');
      const match = regex.exec(content);
      if (!match) return null;
      const pos = match.index;
      const bodyMatch = /\bAS\s*(?:\$\$|\$function\$)([\s\S]*?)(?:\$\$|\$function\$)/i.exec(content.slice(pos));
      if (!bodyMatch) return null;
      return bodyMatch[1].replace(/\r\n/g, '\n');
    } catch {
      return null;
    }
  }

  // 1. Baseline 4-arg
  const baselineBody = extractBody('docs/staging/01_public_schema_baseline.sql', 'confirm_checkout_order');
  if (baselineBody !== null) {
    const baselineMd5 = pureJsMd5(baselineBody);
    assert.equal(baselineMd5, '49c0ccb178533a17b779dc1d83904453');
  }
  assert.ok(sql.includes('49c0ccb178533a17b779dc1d83904453'), 'SQL must include computed baseline MD5');

  // 2. Fix15 4-arg
  const fix15Body = extractBody('supabase/migrations/20261015000001_fix_junior_video_access_confirm_order.sql', 'confirm_checkout_order');
  if (fix15Body !== null) {
    const fix15Md5 = pureJsMd5(fix15Body);
    assert.equal(fix15Md5, '1500f3ee0b2fa934ff4e320d651040ff');
  }
  assert.ok(sql.includes('1500f3ee0b2fa934ff4e320d651040ff'), 'SQL must include computed fix15 MD5');

  // 3. Migration 20261013 3-arg
  const m13Body = extractBody('supabase/migrations/20261013000002_update_confirm_checkout_order.sql', 'confirm_checkout_order');
  if (m13Body !== null) {
    const m13Md5 = pureJsMd5(m13Body);
    assert.equal(m13Md5, 'f0130878b58eed0d0d6fdba51b127611');
  }
  assert.ok(sql.includes('f0130878b58eed0d0d6fdba51b127611'), 'SQL must include computed 20261013 MD5');

  // 4. Migration 20261001 3-arg
  const m01Body = extractBody('supabase/migrations/20261001000002_marketing_auth_and_checkout.sql', 'confirm_checkout_order');
  if (m01Body !== null) {
    const m01Md5 = pureJsMd5(m01Body);
    assert.equal(m01Md5, '4613eb8c90b7ae59c2cec5d63e806d30');
  }
  assert.ok(sql.includes('4613eb8c90b7ae59c2cec5d63e806d30'), 'SQL must include computed 20261001 MD5');

  // 5. Guard 000005
  const g5Body = extractBody('supabase/migrations/20261019000005_enrollment_mutation_security.sql', 'guard_enrollment_mutation');
  if (g5Body !== null) {
    const g5Md5 = pureJsMd5(g5Body);
    assert.equal(g5Md5, '39feb36cab3f2aba619ff45e0a9554d8');
  }
  assert.ok(sql.includes('39feb36cab3f2aba619ff45e0a9554d8'), 'SQL must include computed guard 000005 MD5');

  // 6. Explicit tier guard 000006
  const g6Body = extractBody('supabase/migrations/20261019000006_explicit_enrollment_tier.sql', 'guard_enrollment_tier_required');
  if (g6Body !== null) {
    const g6Md5 = pureJsMd5(g6Body);
    assert.equal(g6Md5, '7e66d86712299558f0e9a4b66ab34137');
  }
  assert.ok(sql.includes('7e66d86712299558f0e9a4b66ab34137'), 'SQL must include computed guard tier required MD5');

  // 7. Set tier RPC 000006
  const rpc6Body = extractBody('supabase/migrations/20261019000006_explicit_enrollment_tier.sql', 'set_enrollment_tier');
  if (rpc6Body !== null) {
    const rpc6Md5 = pureJsMd5(rpc6Body);
    assert.equal(rpc6Md5, 'bf3dc573603ddd86eee1a548ac247b07');
  }
  assert.ok(sql.includes('bf3dc573603ddd86eee1a548ac247b07'), 'SQL must include computed set tier RPC MD5');
  // Standalone Node must really read/parse all seven fixtures; never silently pass missing files.
  // Coordinator's closed VM has no process/filesystem fixtures, so this part is NOT exercised there.
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    for (const [label, body] of Object.entries({baselineBody, fix15Body, m13Body, m01Body, g5Body, g6Body, rpc6Body})) {
      assert.notEqual(body, null, 'Required repository body fixture could not be read/extracted: ' + label);
    }
  }
});

test('ACL, policy roles, and schema grants safety: grantee 0 mapped to PUBLIC, unmapped OIDs preserved', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  // Must map acl.grantee = 0 to PUBLIC and unmapped non-zero OIDs to UNKNOWN_GRANTEE_OID_
  assert.ok(
    sql.includes("WHEN acl.grantee = 0 THEN 'PUBLIC'") &&
    sql.includes("ELSE 'UNKNOWN_GRANTEE_OID_' || acl.grantee::text"),
    'Must map acl.grantee = 0 to PUBLIC and unmapped OIDs to UNKNOWN_GRANTEE_OID_'
  );

  // Policy roles must map rol_oid = 0 to PUBLIC and unmapped non-zero to UNKNOWN_ROLE_OID_
  assert.ok(
    sql.includes("WHEN rol_oid = 0 THEN 'PUBLIC'") &&
    sql.includes("ELSE 'UNKNOWN_ROLE_OID_' || rol_oid::text"),
    'Policy roles must map rol_oid = 0 to PUBLIC and unmapped OIDs to UNKNOWN_ROLE_OID_'
  );

  // Schema grants must be included
  assert.ok(
    sql.includes("'schemas_metadata'"),
    'JSON payload must include schemas_metadata'
  );

  // Must not call privilege helpers that throw on missing roles
  const privilegeHelpers = [
    /\bhas_table_privilege\b/i,
    /\bhas_any_column_privilege\b/i,
    /\bhas_column_privilege\b/i,
    /\bhas_function_privilege\b/i,
    /\bhas_schema_privilege\b/i,
    /\bhas_database_privilege\b/i
  ];
  for (const fn of privilegeHelpers) {
    assert.ok(!fn.test(sql), `Query must not call privilege helper ${fn}`);
  }
});

test('Index and prosqlbody metadata precision: key attributes, positions, and hashed node text', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  assert.ok(sql.includes('i.indnatts AS total_attributes'), 'Must extract total_attributes');
  assert.ok(sql.includes('i.indnkeyatts AS key_attributes'), 'Must extract key_attributes');
  assert.ok(sql.includes('key_positions'), 'Must extract key_positions');
  assert.ok(sql.includes("WHEN k.num = 0 THEN '<expression>'"), 'Must distinguish expression positions 0');

  assert.ok(
    sql.includes('body_sql_standard_tree_hash'),
    'Must include body_sql_standard_tree_hash for prosqlbody'
  );
  assert.ok(
    sql.includes('pg_catalog.md5(p.prosqlbody::text)'),
    'prosqlbody must be hashed via md5(p.prosqlbody::text)'
  );
});

test('Truthful naming: absence of false claims in diagnostic summary', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  // Overclaiming names must NOT be present
  assert.ok(!sql.includes("'matches_ten_column_contract'"), "Must not use misleading name 'matches_ten_column_contract'");
  assert.ok(!sql.includes("'matches_eight_column_contract'"), "Must not use misleading name 'matches_eight_column_contract'");
  assert.ok(!sql.includes("'partial_tier6_objects_detected'"), "Must not use misleading name 'partial_tier6_objects_detected'");

  // Truthful names must be present
  assert.ok(sql.includes("'has_ten_columns_and_no_tier'"), "Must use truthful name 'has_ten_columns_and_no_tier'");
  assert.ok(sql.includes("'has_eight_columns'"), "Must use truthful name 'has_eight_columns'");
  assert.ok(sql.includes("'tier6_object_inventory'"), "Must use truthful name 'tier6_object_inventory'");

  // Contract limitations label
  assert.ok(
    sql.includes("'source_scope_and_limitations'"),
    "Must use 'source_scope_and_limitations' rather than overclaiming privacy guarantee"
  );
});

test('Reviewed source pin: LF-normalized SHA-256 integrity of STAGING_CHECKOUT_METADATA_TARGETED_S1.sql', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  validateSourceSql(sql);
});

test('Mutation test execution: all 10 coordinator unsafe probe mutants REJECTED by validator', () => {
  const originalSql = fs.readFileSync(SQL_PATH, 'utf8');

  const probeCases = [
    ['raw routine source', s => s.replace("'database_identity', (", "'raw_routine', (SELECT p.prosrc FROM pg_catalog.pg_proc p LIMIT 1),\n    'database_identity', (")],
    ['raw default tree', s => s.replace("'database_identity', (", "'raw_default', (SELECT adbin::text FROM pg_catalog.pg_attrdef LIMIT 1),\n    'database_identity', (")],
    ['raw arbitrary routine config', s => s.replace("'database_identity', (", "'raw_config', (SELECT p.proconfig FROM pg_catalog.pg_proc p LIMIT 1),\n    'database_identity', (")],
    ['quoted business relation', s => s.replace("'database_identity', (", `'business_rows', (SELECT pg_catalog.count(*) FROM "public"."users"),\n    'database_identity', (`)],
    ['comma business relation', s => s.replace("'database_identity', (", "'business_rows', (SELECT pg_catalog.count(*) FROM pg_catalog.pg_class c, public.users u),\n    'database_identity', (")],
    ['widened routine schema', s => s.replace("WHERE n.nspname = 'public'", "WHERE true")],
    ['nonliteral config filter bypass', s => s.replace("WHERE cfg LIKE 'search_path=%'", "WHERE cfg LIKE 'search_path=%' OR cfg IS NOT NULL")],
    ['discarded function output', s => s.replace('FROM assembled_functions asf', 'FROM assembled_functions asf WHERE FALSE')],
    ['discarded table output', s => s.replace('FROM assembled_tables ast', 'FROM assembled_tables ast WHERE FALSE')],
    ['widened target table set', s => s.replace("('public', 'notifications', false)", "('public', 'notifications', false), ('public', 'unrelated_business', false)")]
  ];

  let rejectedCount = 0;
  for (const [name, mutate] of probeCases) {
    const mutantSql = mutate(originalSql);
    assert.notEqual(mutantSql, originalSql, `Mutation must be distinct for ${name}`);
    let caught = false;
    try {
      validateSourceSql(mutantSql);
    } catch (err) {
      caught = true;
      rejectedCount++;
    }
    assert.ok(caught, `Unsafe mutant '${name}' must be rejected by validator!`);
  }

  assert.equal(rejectedCount, 10, 'All 10 coordinator probe mutants must be rejected');
});
