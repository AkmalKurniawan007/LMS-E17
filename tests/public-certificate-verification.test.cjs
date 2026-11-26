// Actual TS/TSX offline tests for Public Certificate Verification (Phase 4C-4B).
// Covers:
// 1. Shared pure normalizer, date formatter & scalar validator contract.
// 2. Server DAL early token guard: invalid inputs (including control chars anywhere) never instantiate admin client or execute queries.
// 3. Exact certificate query structure, projection, bounded limit(2), parameterization without raw interpolation.
// 4. Exact lookups across verification_code and certificate_number namespaces, deduplication, ambiguity, conflicts, per-source duplicates.
// 5. Strict calendar dates, century leap years, timezone-explicit timestamptz, offset normalization, UTC14 bounds, null issued_at support.
// 6. Strict known response object contract (res.error === null && Array.isArray(res.data)) at EVERY 6 query boundaries.
// 7. Full injection matrix at all 6 boundaries (error+data, thrown, marker missing/undefined/false/empty, non-array, duplicates, wrong IDs).
// 8. Sequential relation reads (enrollment -> user -> batch -> program), ID invariance, fail-closed on malformed/orphan/missing relations.
// 9. Data minimization: exactly 6 fields in DTO, zero private sentinel fields returned.
// 10. Former mock IDs cannot succeed without mock DB records.
// 11. Server Component page rendering: request-time connection() await proof via deferred promise, bounded wording, no authoritative claims ('resmi', 'sah', 'belum pernah dicabut'), no score / 100, no revoked reason, generic not_found/unavailable without token echo.
// 12. Form component: client-safe module only, pure validation, full slash URL encoding (single segment), accessible errors, no path traversal.
// NO live database, NO SQL execution, NO network/email, NO external secrets.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function loadModule(filePath, resolveHook) {
  const absPath = path.resolve(__dirname, '..', filePath);
  const sourceCode = fs.readFileSync(absPath, 'utf8');
  const result = ts.transpileModule(sourceCode, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
    reportDiagnostics: true,
  });
  const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `Transpilation error in ${filePath}`);

  const mod = new Module(absPath, module);
  mod.filename = absPath;
  mod.require = resolveHook;
  mod._compile(result.outputText, absPath);
  return mod.exports;
}

const VALID_CERT_ID = '11111111-2222-4333-8444-555555555555';
const VALID_ENROLLMENT_ID = '22222222-3333-4444-8555-666666666666';
const VALID_USER_ID = '33333333-4444-4555-8666-777777777777';
const VALID_BATCH_ID = '44444444-5555-4666-8777-888888888888';
const VALID_PROGRAM_ID = '55555555-6666-4777-8888-999999999999';

const VALID_VERIFY_CODE = 'V-A8X9K2';
const VALID_CERT_NUMBER = 'E17/UIUX/BATCH-02/VIII/2026/0001';

function createDalHarness() {
  const h = {
    adminCreated: 0,
    queries: [],
    createAdminThrows: false,
    adminClientNull: false,
    tables: {},
  };

  function mockFrom(table) {
    const q = {
      table,
      fields: '',
      filters: [],
      limitVal: null,
      mode: 'select',
    };

    const chain = {
      select(fields) {
        q.fields = fields;
        return chain;
      },
      eq(col, val) {
        q.filters.push(['eq', col, val]);
        return chain;
      },
      limit(n) {
        q.limitVal = n;
        return chain;
      },
      async then(resolve, reject) {
        h.queries.push(q);
        try {
          const config = h.tables[table];

          // Priority 1: Direct rawResult override on table configuration
          if (config && config.rawResult !== undefined) {
            return resolve(config.rawResult);
          }

          // Priority 2: Throwing simulation
          if (config && typeof config.throw === 'function') {
            throw config.throw();
          }
          if (config && config.throws) {
            throw new Error(`DB failure on ${table}`);
          }

          // Priority 3: Function handler that can inspect query and return raw result or filtered rows
          if (typeof config === 'function') {
            const res = await config(q);
            if (res && res.rawResult !== undefined) {
              return resolve(res.rawResult);
            }
            if (res && typeof res === 'object' && ('data' in res || 'error' in res)) {
              return resolve(res);
            }
            const fnRows = Array.isArray(res) ? res : [];
            let filtered = [...fnRows];
            for (const [op, col, val] of q.filters) {
              if (op === 'eq') filtered = filtered.filter(r => r[col] === val);
            }
            if (typeof q.limitVal === 'number') filtered = filtered.slice(0, q.limitVal);
            return resolve({ data: filtered, error: null });
          }

          // Priority 4: Error configuration
          if (config && config.error !== undefined) {
            return resolve({ data: config.data ?? null, error: config.error });
          }

          // Priority 5: Default array or object rows
          let rows = [];
          if (Array.isArray(config)) {
            rows = [...config];
          } else if (config && Array.isArray(config.rows)) {
            rows = [...config.rows];
          }

          // Apply filters
          for (const [op, col, val] of q.filters) {
            if (op === 'eq') {
              rows = rows.filter(r => r[col] === val);
            }
          }

          if (typeof q.limitVal === 'number') {
            rows = rows.slice(0, q.limitVal);
          }

          return resolve({ data: rows, error: null });
        } catch (err) {
          if (reject) return reject(err);
          throw err;
        }
      },
    };

    return chain;
  }

  const mockAdminClient = {
    from: mockFrom,
  };

  const pureMod = loadModule('src/lib/public-certificate.ts', () => {});

  const dalMod = loadModule('src/lib/public-certificate.server.ts', (dep) => {
    if (dep === 'server-only') return {};
    if (dep === '@/utils/supabase/admin') {
      return {
        createAdminClient: () => {
          h.adminCreated++;
          if (h.createAdminThrows) throw new Error('Failed to create admin client');
          if (h.adminClientNull) return null;
          return mockAdminClient;
        },
      };
    }
    if (dep === './public-certificate') return pureMod;
    throw new Error(`Unexpected dependency in DAL: ${dep}`);
  });

  h.getPublicCertificate = dalMod.getPublicCertificate;
  h.pure = pureMod;

  // Helper to seed a valid complete certificate record with private sentinel fields
  h.seedStandardValidRecord = () => {
    h.tables.certificates = [
      {
        id: VALID_CERT_ID,
        enrollment_id: VALID_ENROLLMENT_ID,
        verification_code: VALID_VERIFY_CODE,
        certificate_number: VALID_CERT_NUMBER,
        issued_at: '2026-08-01T10:00:00.000Z',
        status: 'valid',
        // Sentinels: must never be returned or rendered
        pdf_url: 'https://example.invalid/secret/cert.pdf',
        revoked_reason: 'SHOULD_NOT_LEAK',
        revoked_by: VALID_USER_ID,
        private_sentinel: 'PRIVATE_CERT_DATA',
      },
    ];

    h.tables.enrollments = [
      {
        id: VALID_ENROLLMENT_ID,
        user_id: VALID_USER_ID,
        batch_id: VALID_BATCH_ID,
        // Sentinels
        final_grade: 99.5,
        attendance_percentage: 100,
        private_sentinel: 'PRIVATE_ENROLLMENT_DATA',
      },
    ];

    h.tables.users = [
      {
        id: VALID_USER_ID,
        full_name: 'Budi Santoso',
        // Sentinels
        email: 'budi@example.invalid',
        phone: '081234567890',
        domicile: 'Jakarta',
        birth_date: '1995-05-15',
        role: 'siswa',
        private_sentinel: 'PRIVATE_USER_DATA',
      },
    ];

    h.tables.batches = [
      {
        id: VALID_BATCH_ID,
        name: 'Batch 2 — 2026',
        program_id: VALID_PROGRAM_ID,
        // Sentinels
        certificate_template_url: 'https://example.invalid/template',
        private_sentinel: 'PRIVATE_BATCH_DATA',
      },
    ];

    h.tables.programs = [
      {
        id: VALID_PROGRAM_ID,
        name: 'UI/UX Design Masterclass',
        // Sentinels
        description: 'Secret program description',
        private_sentinel: 'PRIVATE_PROGRAM_DATA',
      },
    ];
  };

  return h;
}

// -----------------------------------------------------------------------------
// SUITE 1: Pure Token Normalizer & Date Formatter Contract
// -----------------------------------------------------------------------------
describe('SUITE 1: Pure Token Normalizer & Date Formatter Contract (public-certificate.ts)', () => {
  const pure = loadModule('src/lib/public-certificate.ts', () => {});

  test('1.1 Allows valid token characters: letters, digits, hyphen, underscore, slash', () => {
    assert.equal(pure.normalizePublicCertificateToken('V-A8X9K2'), 'V-A8X9K2');
    assert.equal(pure.normalizePublicCertificateToken('E17/UIUX/BATCH-02/VIII/2026/0001'), 'E17/UIUX/BATCH-02/VIII/2026/0001');
    assert.equal(pure.normalizePublicCertificateToken('11111111-2222-4333-8444-555555555555'), '11111111-2222-4333-8444-555555555555');
    assert.equal(pure.normalizePublicCertificateToken('cert_with_underscore_123'), 'cert_with_underscore_123');
  });

  test('1.2 Preserves exact case without uppercase or lowercase mutation', () => {
    assert.equal(pure.normalizePublicCertificateToken('MixedCase-Token_123/AbC'), 'MixedCase-Token_123/AbC');
    assert.equal(pure.normalizePublicCertificateToken('lowercase-token'), 'lowercase-token');
    assert.equal(pure.normalizePublicCertificateToken('UPPERCASE-TOKEN'), 'UPPERCASE-TOKEN');
  });

  test('1.3 Trims ordinary outer spaces (ASCII 0x20) and preserves inner token', () => {
    assert.equal(pure.normalizePublicCertificateToken('   V-A8X9K2   '), 'V-A8X9K2');
    assert.equal(pure.normalizePublicCertificateToken('  E17/UIUX/0001  '), 'E17/UIUX/0001');
  });

  test('1.4 Strictly rejects ASCII control characters anywhere in the raw input before trimming', () => {
    assert.equal(pure.normalizePublicCertificateToken('\nV-A8X9K2\t'), null);
    assert.equal(pure.normalizePublicCertificateToken('\r\nV-A8X9K2'), null);
    assert.equal(pure.normalizePublicCertificateToken('V-A8X9K2\n'), null);
    assert.equal(pure.normalizePublicCertificateToken('V-A8X9K2\t'), null);
    assert.equal(pure.normalizePublicCertificateToken('V\x00A8X9K2'), null);
    assert.equal(pure.normalizePublicCertificateToken('token\x1fbreak'), null);
    assert.equal(pure.normalizePublicCertificateToken('token\x7fdel'), null);
  });

  test('1.5 Rejects Unicode whitespace characters without trimming', () => {
    assert.equal(pure.normalizePublicCertificateToken('\u00A0V-A8X9K2'), null);
    assert.equal(pure.normalizePublicCertificateToken('V-A8X9K2\u2003'), null);
    assert.equal(pure.normalizePublicCertificateToken('\u3000V-A8X9K2\u3000'), null);
  });

  test('1.6 Rejects non-string types fail-closed', () => {
    assert.equal(pure.normalizePublicCertificateToken(null), null);
    assert.equal(pure.normalizePublicCertificateToken(undefined), null);
    assert.equal(pure.normalizePublicCertificateToken(12345), null);
    assert.equal(pure.normalizePublicCertificateToken({ token: 'abc' }), null);
    assert.equal(pure.normalizePublicCertificateToken(['V-A8X9K2']), null);
    assert.equal(pure.normalizePublicCertificateToken(true), null);
  });

  test('1.7 Rejects empty strings and whitespace-only strings', () => {
    assert.equal(pure.normalizePublicCertificateToken(''), null);
    assert.equal(pure.normalizePublicCertificateToken('   '), null);
    assert.equal(pure.normalizePublicCertificateToken('\t\n'), null);
  });

  test('1.8 Enforces max length bound of 200 characters', () => {
    const exactly200 = 'A'.repeat(200);
    const overlong201 = 'A'.repeat(201);
    assert.equal(pure.normalizePublicCertificateToken(exactly200), exactly200);
    assert.equal(pure.normalizePublicCertificateToken(overlong201), null);
  });

  test('1.9 Rejects disallowed characters, path traversal and injection payloads', () => {
    assert.equal(pure.normalizePublicCertificateToken('../etc/passwd'), null);
    assert.equal(pure.normalizePublicCertificateToken('token..name'), null);
    assert.equal(pure.normalizePublicCertificateToken('token.json'), null);
    assert.equal(pure.normalizePublicCertificateToken('E17\\UIUX\\0001'), null);
    assert.equal(pure.normalizePublicCertificateToken("' OR '1'='1"), null);
    assert.equal(pure.normalizePublicCertificateToken('" OR ""="'), null);
    assert.equal(pure.normalizePublicCertificateToken('`bad`'), null);
    assert.equal(pure.normalizePublicCertificateToken('token%20encoded'), null);
    assert.equal(pure.normalizePublicCertificateToken('token,next'), null);
    assert.equal(pure.normalizePublicCertificateToken('token;drop'), null);
    assert.equal(pure.normalizePublicCertificateToken('token(val)'), null);
    assert.equal(pure.normalizePublicCertificateToken('token?param=1'), null);
    assert.equal(pure.normalizePublicCertificateToken('token#hash'), null);
    assert.equal(pure.normalizePublicCertificateToken('token&foo=bar'), null);
    assert.equal(pure.normalizePublicCertificateToken('<script>alert(1)</script>'), null);
    assert.equal(pure.normalizePublicCertificateToken('space inside token'), null);
  });

  test('1.10 Date Formatter: formats valid ISO strings deterministically in Indonesian UTC', () => {
    assert.equal(pure.formatCertificateDate('2026-08-01T00:00:00.000Z'), '1 Agustus 2026');
    assert.equal(pure.formatCertificateDate('2026-01-15T12:00:00.000Z'), '15 Januari 2026');
    assert.equal(pure.formatCertificateDate('2026-08-01T03:00:00+07:00'), '31 Juli 2026');
    assert.equal(pure.formatCertificateDate('2026-08-01T17:00:00+07:00'), '1 Agustus 2026');
  });

  test('1.11 Date Formatter: returns neutral fallback for null, undefined, invalid, naive or rollover dates', () => {
    assert.equal(pure.formatCertificateDate(null), 'Tidak tercatat');
    assert.equal(pure.formatCertificateDate(undefined), 'Tidak tercatat');
    assert.equal(pure.formatCertificateDate(''), 'Tidak tercatat');
    assert.equal(pure.formatCertificateDate('not-a-date'), 'Tidak tercatat');
    assert.equal(pure.formatCertificateDate('2026-08-01T10:00:00'), 'Tidak tercatat');
    assert.equal(pure.formatCertificateDate('2026-08-01'), 'Tidak tercatat');
    assert.equal(pure.formatCertificateDate('2026-02-29T10:00:00Z'), 'Tidak tercatat');
    assert.equal(pure.formatCertificateDate('2026-08-01T10:00:00+14:59'), 'Tidak tercatat');
  });

  test('1.12 Pure scalar validators: isStrictUuid and isNonBlankBoundedScalar contracts', () => {
    assert.equal(pure.isStrictUuid(VALID_CERT_ID), true);
    assert.equal(pure.isStrictUuid(VALID_CERT_ID + '\n'), false);
    assert.equal(pure.isStrictUuid(' ' + VALID_CERT_ID), false);
    assert.equal(pure.isStrictUuid('not-a-uuid'), false);
    assert.equal(pure.isStrictUuid(null), false);

    assert.equal(pure.isNonBlankBoundedScalar('Valid Name', 200), true);
    assert.equal(pure.isNonBlankBoundedScalar('   ', 200), false);
    assert.equal(pure.isNonBlankBoundedScalar('Name\x00', 200), false);
    assert.equal(pure.isNonBlankBoundedScalar('A'.repeat(201), 200), false);
    assert.equal(pure.isNonBlankBoundedScalar(null, 200), false);
  });
});

// -----------------------------------------------------------------------------
// SUITE 2: Server DAL Token Guard & Client Construction Boundaries
// -----------------------------------------------------------------------------
describe('SUITE 2: Server DAL Token Guard & Client Construction Boundaries (public-certificate.server.ts)', () => {
  test('2.1 Invalid token inputs return not_found BEFORE instantiating admin client or querying', async () => {
    const invalidInputs = [
      '',
      '   ',
      null,
      undefined,
      12345,
      '\nV-A8X9K2\t',
      '\r\n11111111-2222-4333-8444-555555555555',
      '../traversal',
      'cert with spaces',
      'cert%20encoded',
      "' OR 1=1 --",
      'A'.repeat(201),
      '<script>evil()</script>',
    ];

    for (const input of invalidInputs) {
      const h = createDalHarness();
      h.seedStandardValidRecord();

      const result = await h.getPublicCertificate(input);
      assert.deepEqual(result, { state: 'not_found' });
      assert.equal(h.adminCreated, 0, `Admin client should not be created for input: ${input}`);
      assert.equal(h.queries.length, 0, `No queries should be executed for input: ${input}`);
    }
  });

  test('2.2 Syntactically valid token queries database using admin client when not found', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicCertificate('V-NONEXISTENT');
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.adminCreated, 1, 'Admin client should be created for syntactically valid token');
    assert.equal(h.queries.length, 2, 'Both certificate queries should execute');
  });

  test('2.3 Fails closed with unavailable when createAdminClient throws', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.createAdminThrows = true;

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.adminCreated, 1);
    assert.equal(h.queries.length, 0);
  });

  test('2.4 Fails closed with unavailable when createAdminClient returns null/falsy', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.adminClientNull = true;

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.adminCreated, 1);
    assert.equal(h.queries.length, 0);
  });
});

// -----------------------------------------------------------------------------
// SUITE 3: Server DAL Exact Certificate Lookup & Query Projection Integrity
// -----------------------------------------------------------------------------
describe('SUITE 3: Server DAL Exact Certificate Lookup & Query Projection Integrity', () => {
  test('3.1 Queries certificates twice with exact parameters, explicit select projection, and limit(2)', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.equal(result.state, 'found');

    const certQueries = h.queries.filter(q => q.table === 'certificates');
    assert.equal(certQueries.length, 2);

    const codeQuery = certQueries.find(q => q.filters.some(([_, col]) => col === 'verification_code'));
    const numberQuery = certQueries.find(q => q.filters.some(([_, col]) => col === 'certificate_number'));

    assert.ok(codeQuery, 'verification_code query must exist');
    assert.ok(numberQuery, 'certificate_number query must exist');

    assert.equal(codeQuery.fields, 'id, enrollment_id, verification_code, certificate_number, issued_at, status');
    assert.equal(numberQuery.fields, 'id, enrollment_id, verification_code, certificate_number, issued_at, status');

    assert.equal(codeQuery.limitVal, 2, 'Must bound verification_code query by limit(2)');
    assert.equal(numberQuery.limitVal, 2, 'Must bound certificate_number query by limit(2)');

    assert.deepEqual(codeQuery.filters, [['eq', 'verification_code', VALID_VERIFY_CODE]]);
    assert.deepEqual(numberQuery.filters, [['eq', 'certificate_number', VALID_VERIFY_CODE]]);
  });

  test('3.2 Successfully finds certificate by verification_code alone', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.equal(result.state, 'found');
    assert.equal(result.data.certificateNumber, VALID_CERT_NUMBER);
    assert.equal(result.data.recipientName, 'Budi Santoso');
    assert.equal(result.data.programName, 'UI/UX Design Masterclass');
    assert.equal(result.data.batchName, 'Batch 2 — 2026');
    assert.equal(result.data.status, 'valid');
  });

  test('3.3 Successfully finds certificate by certificate_number with slashes', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicCertificate(VALID_CERT_NUMBER);
    assert.equal(result.state, 'found');
    assert.equal(result.data.certificateNumber, VALID_CERT_NUMBER);
    assert.equal(result.data.recipientName, 'Budi Santoso');
  });

  test('3.4 Deduplicates cleanly when certificate is found via both namespaces', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates[0].verification_code = 'SAME-IDENTIFIER-123';
    h.tables.certificates[0].certificate_number = 'SAME-IDENTIFIER-123';

    const result = await h.getPublicCertificate('SAME-IDENTIFIER-123');
    assert.equal(result.state, 'found');
    assert.equal(result.data.certificateNumber, 'SAME-IDENTIFIER-123');
  });

  test('3.5 Returns not_found when both namespaces cleanly return 0 rows', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicCertificate('NON-EXISTENT-CODE');
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.6 Ambiguous lookup: different certificates found across the two namespaces returns unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates.push({
      id: '99999999-9999-4999-8999-999999999999',
      enrollment_id: VALID_ENROLLMENT_ID,
      verification_code: 'OTHER-CODE',
      certificate_number: VALID_VERIFY_CODE,
      issued_at: '2026-08-01T10:00:00.000Z',
      status: 'valid',
    });

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.7 Conflicting payload across namespaces returns unavailable for EACH attribute', async () => {
    const baseRow = {
      id: VALID_CERT_ID,
      enrollment_id: VALID_ENROLLMENT_ID,
      verification_code: 'BOTH-TOKEN',
      certificate_number: 'BOTH-TOKEN',
      issued_at: '2026-08-01T10:00:00.000Z',
      status: 'valid',
    };

    const conflictCases = [
      {
        name: 'conflicting status',
        codeRow: { ...baseRow },
        numberRow: { ...baseRow, status: 'revoked' },
      },
      {
        name: 'conflicting enrollment_id',
        codeRow: { ...baseRow },
        numberRow: { ...baseRow, enrollment_id: '99999999-9999-4999-8999-999999999999' },
      },
      {
        name: 'conflicting certificate_number',
        codeRow: { ...baseRow, certificate_number: 'NUM-A' },
        numberRow: { ...baseRow, verification_code: 'CODE-B' },
      },
      {
        name: 'conflicting verification_code',
        codeRow: { ...baseRow, certificate_number: 'NUM-A' },
        numberRow: { ...baseRow, verification_code: 'CODE-B' },
      },
      {
        name: 'conflicting issued_at',
        codeRow: { ...baseRow },
        numberRow: { ...baseRow, issued_at: '2026-08-02T10:00:00.000Z' },
      },
      {
        name: 'conflicting null vs string issued_at',
        codeRow: { ...baseRow },
        numberRow: { ...baseRow, issued_at: null },
      },
    ];

    for (const c of conflictCases) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates = (q) => {
        const isCode = q.filters.some(([_, col]) => col === 'verification_code');
        const row = isCode ? c.codeRow : c.numberRow;
        return { rawResult: { data: [row], error: null } };
      };

      const result = await h.getPublicCertificate('BOTH-TOKEN');
      assert.deepEqual(result, { state: 'unavailable' }, `Failed to reject ${c.name}`);
    }
  });

  test('3.8 Per-source duplication: verification_code query returning 2 rows (distinct IDs) fails closed', async () => {
    const h = createDalHarness();
    h.tables.certificates = [
      {
        id: VALID_CERT_ID,
        enrollment_id: VALID_ENROLLMENT_ID,
        verification_code: VALID_VERIFY_CODE,
        certificate_number: 'CERT-001',
        issued_at: '2026-08-01T10:00:00.000Z',
        status: 'valid',
      },
      {
        id: '88888888-8888-4888-8888-888888888888',
        enrollment_id: VALID_ENROLLMENT_ID,
        verification_code: VALID_VERIFY_CODE,
        certificate_number: 'CERT-002',
        issued_at: '2026-08-01T10:00:00.000Z',
        status: 'valid',
      },
    ];

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.9 Per-source duplication: verification_code query returning 2 rows with same ID fails closed', async () => {
    const h = createDalHarness();
    const row = {
      id: VALID_CERT_ID,
      enrollment_id: VALID_ENROLLMENT_ID,
      verification_code: VALID_VERIFY_CODE,
      certificate_number: 'CERT-001',
      issued_at: '2026-08-01T10:00:00.000Z',
      status: 'valid',
    };
    h.tables.certificates = [row, { ...row }];

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.10 Per-source duplication: certificate_number query returning 2 rows (distinct IDs) fails closed', async () => {
    const h = createDalHarness();
    h.tables.certificates = [
      {
        id: VALID_CERT_ID,
        enrollment_id: VALID_ENROLLMENT_ID,
        verification_code: 'CODE-1',
        certificate_number: VALID_CERT_NUMBER,
        issued_at: '2026-08-01T10:00:00.000Z',
        status: 'valid',
      },
      {
        id: '88888888-8888-4888-8888-888888888888',
        enrollment_id: VALID_ENROLLMENT_ID,
        verification_code: 'CODE-2',
        certificate_number: VALID_CERT_NUMBER,
        issued_at: '2026-08-01T10:00:00.000Z',
        status: 'valid',
      },
    ];

    const result = await h.getPublicCertificate(VALID_CERT_NUMBER);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.11 Per-source duplication: certificate_number query returning 2 rows with same ID fails closed', async () => {
    const h = createDalHarness();
    const row = {
      id: VALID_CERT_ID,
      enrollment_id: VALID_ENROLLMENT_ID,
      verification_code: 'CODE-1',
      certificate_number: VALID_CERT_NUMBER,
      issued_at: '2026-08-01T10:00:00.000Z',
      status: 'valid',
    };
    h.tables.certificates = [row, { ...row }];

    const result = await h.getPublicCertificate(VALID_CERT_NUMBER);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.12 Database query error in certificate query fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates = { error: { message: 'Database connection dropped' } };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.13 Database query throw in certificate query fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates = { throws: true };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.14 Non-matching filter row returns unavailable (filter defense)', async () => {
    const h = createDalHarness();
    h.tables.certificates = {
      rawResult: {
        data: [
          {
            id: VALID_CERT_ID,
            enrollment_id: VALID_ENROLLMENT_ID,
            verification_code: 'SPOOFED_CODE',
            certificate_number: 'SPOOFED_NUMBER',
            issued_at: '2026-08-01T10:00:00.000Z',
            status: 'valid',
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('3.15 Missing, undefined, false, or non-array data response in certificate query returns unavailable', async () => {
    const row = {
      id: VALID_CERT_ID,
      enrollment_id: VALID_ENROLLMENT_ID,
      verification_code: 'BOTH-TOKEN',
      certificate_number: 'BOTH-TOKEN',
      issued_at: '2026-08-01T10:00:00.000Z',
      status: 'valid',
    };

    for (const badResponse of [
      { data: [row] },
      { data: [row], error: undefined },
      { data: [row], error: false },
      { data: [row], error: '' },
      { data: null, error: null },
    ]) {
      const h = createDalHarness();
      h.tables.certificates = { rawResult: badResponse };

      const result = await h.getPublicCertificate('BOTH-TOKEN');
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });
});

// -----------------------------------------------------------------------------
// SUITE 4: Certificate Row Invariants, Calendar & Timezone Boundaries
// -----------------------------------------------------------------------------
describe('SUITE 4: Certificate Row Invariants, Calendar & Timezone Boundaries', () => {
  test('4.1 Malformed certificate ID (non-UUID, spaces, newlines, length != 36) fails closed with unavailable', async () => {
    for (const badId of ['not-a-uuid', ' ' + VALID_CERT_ID + ' ', '\n' + VALID_CERT_ID, VALID_CERT_ID + 'a']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].id = badId;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.2 Malformed enrollment_id (null, undefined, non-UUID, spaces) fails closed with unavailable', async () => {
    for (const badId of [null, undefined, '', 'not-a-uuid', ' ' + VALID_ENROLLMENT_ID + ' ']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].enrollment_id = badId;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.3 Missing required property on certificate row fails closed with unavailable', async () => {
    const requiredProps = ['id', 'enrollment_id', 'verification_code', 'certificate_number', 'issued_at', 'status'];

    for (const prop of requiredProps) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      const malformedRow = { ...h.tables.certificates[0] };
      delete malformedRow[prop];
      h.tables.certificates = {
        rawResult: {
          data: [malformedRow],
          error: null,
        },
      };

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' }, `Failed to reject missing ${prop}`);
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.4 Blank or control-only verification_code in certificate row returns unavailable (Review2 Repro)', async () => {
    for (const badCode of ['   ', '', '\n\t', '\x00']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].verification_code = badCode;

      const result = await h.getPublicCertificate(VALID_CERT_NUMBER);
      assert.deepEqual(result, { state: 'unavailable' }, `Failed to reject verification_code: ${JSON.stringify(badCode)}`);
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.5 Blank or control-only certificate_number in certificate row returns unavailable (Review2 Repro)', async () => {
    for (const badNum of ['   ', '', '\n\t', '\x00']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].certificate_number = badNum;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' }, `Failed to reject certificate_number: ${JSON.stringify(badNum)}`);
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.6 Unknown status values fail closed with unavailable', async () => {
    for (const unknownStatus of ['pending', 'draft', 'aktif', 'completed', 'expired', '']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].status = unknownStatus;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.7 Null issued_at is safely permitted and yields issuedAt: null', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates[0].issued_at = null;

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.equal(result.state, 'found');
    assert.equal(result.data.issuedAt, null);
  });

  test('4.8 Timezone-naive datetime and date-only strings fail closed with unavailable', async () => {
    for (const naiveDate of ['2026-08-01T10:00:00', '2026-08-01 10:00:00', '2026-08-01']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].issued_at = naiveDate;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' }, `Failed to reject ${naiveDate}`);
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.9 Leap calendar rollover in issued_at fails closed with unavailable', async () => {
    const invalidCalendarDates = [
      '2026-02-29T10:00:00Z', // 2026 is NOT a leap year
      '2026-02-30T10:00:00Z',
      '2026-02-31T10:00:00Z',
      '2026-04-31T10:00:00Z', // April has 30 days
      '2026-06-31T10:00:00Z',
      '2026-09-31T10:00:00Z',
      '2026-11-31T10:00:00Z',
      '2026-13-01T10:00:00Z',
      '2026-00-15T10:00:00Z',
      '2026-01-32T10:00:00Z',
      '2100-02-29T10:00:00Z', // 2100 is century non-leap year (divisible by 100, not 400)
    ];

    for (const badDate of invalidCalendarDates) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].issued_at = badDate;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' }, `Expected unavailable for date: ${badDate}`);
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.10 Century leap year (2000-02-29) and standard leap year (2024-02-29) succeed', async () => {
    for (const validLeap of ['2000-02-29T12:00:00.000Z', '2024-02-29T12:00:00.000Z']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].issued_at = validLeap;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.equal(result.state, 'found');
      assert.equal(result.data.issuedAt, validLeap);
    }
  });

  test('4.11 Timezone offset boundary: UTC+14:00 and UTC-14:00 valid; ±14:01..59 and >14 fail (Review2 Repro)', async () => {
    // Valid boundaries
    for (const validOffset of ['2026-08-01T10:00:00+14:00', '2026-08-01T10:00:00-14:00', '2026-08-01T10:00:00+07:00']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].issued_at = validOffset;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.equal(result.state, 'found', `Expected valid for offset ${validOffset}`);
    }

    // Invalid boundaries exceeding UTC-14..UTC+14
    for (const badOffset of [
      '2026-08-01T10:00:00+14:59',
      '2026-08-01T10:00:00+14:01',
      '2026-08-01T10:00:00-14:01',
      '2026-08-01T10:00:00+15:00',
      '2026-08-01T10:00:00-15:00',
      '2026-08-01T10:00:00+99:00',
    ]) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.certificates[0].issued_at = badOffset;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' }, `Expected unavailable for ${badOffset}`);
      assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
    }
  });

  test('4.12 Explicit timezone offsets normalize to UTC and equal timestamps agree', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates = (q) => {
      const isCode = q.filters.some(([_, col]) => col === 'verification_code');
      return [
        {
          id: VALID_CERT_ID,
          enrollment_id: VALID_ENROLLMENT_ID,
          verification_code: 'BOTH-TOKEN',
          certificate_number: 'BOTH-TOKEN',
          issued_at: isCode ? '2026-08-01T17:00:00+07:00' : '2026-08-01T10:00:00Z',
          status: 'valid',
        },
      ];
    };

    const result = await h.getPublicCertificate('BOTH-TOKEN');
    assert.equal(result.state, 'found');
    assert.equal(result.data.issuedAt, '2026-08-01T10:00:00.000Z');
  });

  test('4.13 Second certificate date independently malformed denies before decision (Review1 Repro 4)', async () => {
    const h = createDalHarness();
    const row = {
      id: VALID_CERT_ID,
      enrollment_id: VALID_ENROLLMENT_ID,
      verification_code: 'BOTH-TOKEN',
      certificate_number: 'BOTH-TOKEN',
      status: 'valid',
    };
    h.tables.certificates = (q) => {
      const isCode = q.filters.some(([_, col]) => col === 'verification_code');
      return [
        {
          ...row,
          issued_at: isCode ? '2026-03-01T10:00:00Z' : '2026-02-29T10:00:00Z',
        },
      ];
    };

    const result = await h.getPublicCertificate('BOTH-TOKEN');
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
  });

  test('4.14 Revoked certificate status succeeds and preserves minimal DTO without revoked_reason', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates[0].status = 'revoked';
    h.tables.certificates[0].revoked_reason = 'Plagiarism discovered in final capstone project';

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.equal(result.state, 'found');
    assert.equal(result.data.status, 'revoked');
    assert.equal(result.data.recipientName, 'Budi Santoso');
    assert.equal(result.data.certificateNumber, VALID_CERT_NUMBER);
    assert.equal('revoked_reason' in result.data, false);
    assert.equal('revokedReason' in result.data, false);
    assert.ok(!JSON.stringify(result).includes('Plagiarism'));
  });
});

// -----------------------------------------------------------------------------
// SUITE 5: Sequential Relationship Traversal, Integrity & Privacy Guards
// -----------------------------------------------------------------------------
describe('SUITE 5: Sequential Relationship Traversal, Integrity & Privacy Guards', () => {
  test('5.1 Asserts exact query parameters, projection, and limit(2) for ALL 4 relationships', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.equal(result.state, 'found');

    const enrollmentQ = h.queries.find(q => q.table === 'enrollments');
    const userQ = h.queries.find(q => q.table === 'users');
    const batchQ = h.queries.find(q => q.table === 'batches');
    const programQ = h.queries.find(q => q.table === 'programs');

    assert.ok(enrollmentQ, 'enrollments query must exist');
    assert.equal(enrollmentQ.fields, 'id, user_id, batch_id');
    assert.deepEqual(enrollmentQ.filters, [['eq', 'id', VALID_ENROLLMENT_ID]]);
    assert.equal(enrollmentQ.limitVal, 2);

    assert.ok(userQ, 'users query must exist');
    assert.equal(userQ.fields, 'id, full_name');
    assert.deepEqual(userQ.filters, [['eq', 'id', VALID_USER_ID]]);
    assert.equal(userQ.limitVal, 2);

    assert.ok(batchQ, 'batches query must exist');
    assert.equal(batchQ.fields, 'id, name, program_id');
    assert.deepEqual(batchQ.filters, [['eq', 'id', VALID_BATCH_ID]]);
    assert.equal(batchQ.limitVal, 2);

    assert.ok(programQ, 'programs query must exist');
    assert.equal(programQ.fields, 'id, name');
    assert.deepEqual(programQ.filters, [['eq', 'id', VALID_PROGRAM_ID]]);
    assert.equal(programQ.limitVal, 2);
  });

  test('5.2 Missing enrollment record fails closed with unavailable (no synthetic defaults)', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.enrollments = [];

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'users'), false);
    assert.equal(h.queries.some(q => q.table === 'batches'), false);
    assert.equal(h.queries.some(q => q.table === 'programs'), false);
  });

  test('5.3 Enrollment ID mismatch delivered via rawResult fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.enrollments = {
      rawResult: {
        data: [
          {
            id: '99999999-9999-4999-8999-999999999999',
            user_id: VALID_USER_ID,
            batch_id: VALID_BATCH_ID,
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'users'), false);
  });

  test('5.4 Duplicate enrollment rows (> 1 row) fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    const row = { id: VALID_ENROLLMENT_ID, user_id: VALID_USER_ID, batch_id: VALID_BATCH_ID };
    h.tables.enrollments = { rawResult: { data: [row, { ...row }], error: null } };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'users'), false);
  });

  test('5.5 Enrollment with malformed user_id or batch_id (non-UUID) fails closed', async () => {
    for (const badCol of ['user_id', 'batch_id']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.enrollments[0][badCol] = 'not-a-valid-uuid';

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.some(q => q.table === 'users'), false);
    }
  });

  test('5.6 Enrollment query error or throw fails closed with unavailable', async () => {
    for (const failure of [{ error: { message: 'DB error' } }, { throws: true }]) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.enrollments = failure;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.some(q => q.table === 'users'), false);
    }
  });

  test('5.7 Missing user record fails closed with unavailable (NO synthetic "Peserta")', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.users = [];

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'batches'), false);
    assert.equal(h.queries.some(q => q.table === 'programs'), false);
  });

  test('5.8 User ID mismatch delivered via rawResult fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.users = {
      rawResult: {
        data: [{ id: '99999999-9999-4999-8999-999999999999', full_name: 'Budi Santoso' }],
        error: null,
      },
    };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'batches'), false);
  });

  test('5.9 Duplicate user rows (> 1 row) fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    const row = { id: VALID_USER_ID, full_name: 'Budi Santoso' };
    h.tables.users = { rawResult: { data: [row, { ...row }], error: null } };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'batches'), false);
  });

  test('5.10 Blank or whitespace-only user full_name fails closed with unavailable', async () => {
    for (const badName of ['', '   ', null, undefined, 'Name\x00']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.users[0].full_name = badName;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
    }
  });

  test('5.11 User query error or throw fails closed with unavailable', async () => {
    for (const failure of [{ error: { message: 'User DB error' } }, { throws: true }]) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.users = failure;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.some(q => q.table === 'batches'), false);
    }
  });

  test('5.12 Missing batch record fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.batches = [];

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'programs'), false);
  });

  test('5.13 Batch ID mismatch delivered via rawResult fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.batches = {
      rawResult: {
        data: [{ id: '99999999-9999-4999-8999-999999999999', name: 'Batch 2', program_id: VALID_PROGRAM_ID }],
        error: null,
      },
    };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'programs'), false);
  });

  test('5.14 Duplicate batch rows (> 1 row) fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    const row = { id: VALID_BATCH_ID, name: 'Batch 2', program_id: VALID_PROGRAM_ID };
    h.tables.batches = { rawResult: { data: [row, { ...row }], error: null } };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.some(q => q.table === 'programs'), false);
  });

  test('5.15 Blank batch name or malformed program_id (non-UUID) fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.batches[0].name = '   ';

    const result1 = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result1, { state: 'unavailable' });

    h.tables.batches[0].name = 'Batch 2';
    h.tables.batches[0].program_id = 'not-a-uuid';
    const result2 = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result2, { state: 'unavailable' });
  });

  test('5.16 Batch query error or throw fails closed with unavailable', async () => {
    for (const failure of [{ error: { message: 'Batch error' } }, { throws: true }]) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.batches = failure;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(h.queries.some(q => q.table === 'programs'), false);
    }
  });

  test('5.17 Missing program record fails closed with unavailable (NO dummy program fallback)', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.programs = [];

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
  });

  test('5.18 Program ID mismatch delivered via rawResult fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.programs = {
      rawResult: {
        data: [{ id: '99999999-9999-4999-8999-999999999999', name: 'UI/UX Design' }],
        error: null,
      },
    };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
  });

  test('5.19 Duplicate program rows (> 1 row) fails closed with unavailable', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    const row = { id: VALID_PROGRAM_ID, name: 'UI/UX Design' };
    h.tables.programs = { rawResult: { data: [row, { ...row }], error: null } };

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.deepEqual(result, { state: 'unavailable' });
  });

  test('5.20 Blank program name fails closed with unavailable', async () => {
    for (const badName of ['', '   ', null, undefined, 'Prog\x00']) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.programs[0].name = badName;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
    }
  });

  test('5.21 Program query error or throw fails closed with unavailable', async () => {
    for (const failure of [{ error: { message: 'Program error' } }, { throws: true }]) {
      const h = createDalHarness();
      h.seedStandardValidRecord();
      h.tables.programs = failure;

      const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
      assert.deepEqual(result, { state: 'unavailable' });
    }
  });

  test('5.22 Strict data minimization: DTO contains EXACTLY the 6 approved fields and ZERO private sentinels', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.equal(result.state, 'found');

    const expectedKeys = [
      'batchName',
      'certificateNumber',
      'issuedAt',
      'programName',
      'recipientName',
      'status',
    ].sort();

    const actualKeys = Object.keys(result.data).sort();
    assert.deepEqual(actualKeys, expectedKeys, 'DTO must contain EXACTLY the 6 approved public fields');

    const serialized = JSON.stringify(result);
    assert.ok(!serialized.includes('PRIVATE_CERT_DATA'), 'Private cert data leaked');
    assert.ok(!serialized.includes('PRIVATE_ENROLLMENT_DATA'), 'Private enrollment data leaked');
    assert.ok(!serialized.includes('PRIVATE_USER_DATA'), 'Private user data leaked');
    assert.ok(!serialized.includes('PRIVATE_BATCH_DATA'), 'Private batch data leaked');
    assert.ok(!serialized.includes('PRIVATE_PROGRAM_DATA'), 'Private program data leaked');
    assert.ok(!serialized.includes('budi@example.invalid'), 'User email leaked');
    assert.ok(!serialized.includes('081234567890'), 'User phone leaked');
    assert.ok(!serialized.includes('secret/cert.pdf'), 'PDF storage URL leaked');
    assert.ok(!serialized.includes('SHOULD_NOT_LEAK'), 'Revoked reason leaked');
    assert.ok(!serialized.includes(VALID_CERT_ID), 'Internal cert UUID leaked');
    assert.ok(!serialized.includes(VALID_ENROLLMENT_ID), 'Internal enrollment UUID leaked');
    assert.ok(!serialized.includes(VALID_USER_ID), 'Internal user UUID leaked');
    assert.ok(!serialized.includes(VALID_BATCH_ID), 'Internal batch UUID leaked');
    assert.ok(!serialized.includes(VALID_PROGRAM_ID), 'Internal program UUID leaked');
  });

  test('5.23 Inactive enrollment or NULL tier does NOT erase recorded certificate (no LMS tier gates)', async () => {
    const h = createDalHarness();
    h.seedStandardValidRecord();
    h.tables.enrollments[0].status = 'nonaktif';
    h.tables.enrollments[0].tier = null;

    const result = await h.getPublicCertificate(VALID_VERIFY_CODE);
    assert.equal(result.state, 'found');
    assert.equal(result.data.recipientName, 'Budi Santoso');
    assert.equal(result.data.status, 'valid');
  });

  test('5.24 Former mock IDs never return fallback data without matching DB records', async () => {
    const formerMockCodes = [
      'E17-UIUX-BATCH02-VIII-2026-0001',
      'V-A8X9K2',
      'E17-FSWD-BATCH01-I-2026-0042',
    ];

    for (const mockCode of formerMockCodes) {
      const h = createDalHarness();
      h.tables.certificates = [];

      const result = await h.getPublicCertificate(mockCode);
      assert.deepEqual(result, { state: 'not_found' }, `Former mock ID ${mockCode} must return not_found`);
    }
  });
});

// -----------------------------------------------------------------------------
// SUITE 6: Injection Matrix across All 6 Query Boundaries (Compact Matrix)
// -----------------------------------------------------------------------------
describe('SUITE 6: Injection Matrix across All 6 Query Boundaries (Compact Matrix)', () => {
  const boundaries = ['cert_code', 'cert_number', 'enrollments', 'users', 'batches', 'programs'];

  const matrixCases = [
    { label: 'error + VALID data', makeBad: (validRow) => ({ data: [validRow], error: { message: 'Injection error' } }) },
    { label: 'thrown query', makeBad: () => ({ throws: true }) },
    { label: 'marker missing', makeBad: (validRow) => ({ data: [validRow] }) },
    { label: 'marker undefined', makeBad: (validRow) => ({ data: [validRow], error: undefined }) },
    { label: 'marker false', makeBad: (validRow) => ({ data: [validRow], error: false }) },
    { label: 'marker empty string', makeBad: (validRow) => ({ data: [validRow], error: '' }) },
    { label: 'non-array data string', makeBad: () => ({ data: 'not-an-array', error: null }) },
    { label: 'non-array data null', makeBad: () => ({ data: null, error: null }) },
    { label: 'duplicate valid rows', makeBad: (validRow) => ({ data: [validRow, { ...validRow }], error: null }) },
  ];

  for (const b of boundaries) {
    for (const c of matrixCases) {
      test(`6.Matrix: boundary [${b}] with anomaly [${c.label}] fails closed and short-circuits`, async () => {
        const h = createDalHarness();
        h.seedStandardValidRecord();

        const bothRow = {
          id: VALID_CERT_ID,
          enrollment_id: VALID_ENROLLMENT_ID,
          verification_code: 'BOTH-TOKEN',
          certificate_number: 'BOTH-TOKEN',
          issued_at: '2026-08-01T10:00:00.000Z',
          status: 'valid',
        };

        if (b === 'cert_code') {
          const bad = c.makeBad(bothRow);
          h.tables.certificates = (q) => {
            const isCode = q.filters.some(([_, col]) => col === 'verification_code');
            if (isCode) {
              if (bad.throws) throw new Error('Thrown on cert_code');
              return { rawResult: bad };
            }
            return { rawResult: { data: [bothRow], error: null } };
          };
        } else if (b === 'cert_number') {
          const bad = c.makeBad(bothRow);
          h.tables.certificates = (q) => {
            const isNumber = q.filters.some(([_, col]) => col === 'certificate_number');
            if (isNumber) {
              if (bad.throws) throw new Error('Thrown on cert_number');
              return { rawResult: bad };
            }
            return { rawResult: { data: [bothRow], error: null } };
          };
        } else {
          // Both certificate queries return clean bothRow target
          h.tables.certificates = [bothRow];
          const validRow = h.tables[b][0];
          const bad = c.makeBad(validRow);
          if (bad.throws) {
            h.tables[b] = { throws: true };
          } else {
            h.tables[b] = { rawResult: bad };
          }
        }

        const result = await h.getPublicCertificate('BOTH-TOKEN');
        assert.deepEqual(result, { state: 'unavailable' });

        // Assert short-circuit: no further relationship queries after boundary failure
        const bIndex = boundaries.indexOf(b);
        if (bIndex <= 1) {
          // If certificates query failed, NO relationships were queried
          assert.equal(h.queries.filter(q => q.table !== 'certificates').length, 0);
        } else {
          // Any relationship boundary strictly AFTER b must NOT be queried
          const subsequent = boundaries.slice(bIndex + 1);
          for (const s of subsequent) {
            assert.equal(h.queries.some(q => q.table === s), false, `Query for ${s} should not be executed after failure at ${b}`);
          }
        }
      });
    }
  }
});

// -----------------------------------------------------------------------------
// SUITE 7: VerifyCertificatePage Server Component Rendering & Security Guarantees
// -----------------------------------------------------------------------------
describe('SUITE 7: VerifyCertificatePage Server Component Rendering & Security Guarantees', () => {
  const jsx = (type, props) => ({ type, props: props || {} });

  function expandTree(node) {
    if (Array.isArray(node)) return node.map(expandTree);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      return expandTree(node.type(node.props));
    }
    return {
      ...node,
      props: {
        ...node.props,
        children: expandTree(node.props?.children),
      },
    };
  }

  function collectText(node) {
    if (Array.isArray(node)) return node.map(collectText).join(' ');
    if (node && typeof node === 'object') {
      return collectText(node.props?.children);
    }
    return node == null || typeof node === 'boolean' ? '' : String(node);
  }

  function createPageTestHarness(dalResult, options = {}) {
    let connectionInvoked = false;
    let dalInvoked = false;
    let connectionBeforeDal = false;

    const mockDal = {
      getPublicCertificate: async (token) => {
        dalInvoked = true;
        if (connectionInvoked) {
          connectionBeforeDal = true;
        }
        return typeof dalResult === 'function' ? dalResult(token) : dalResult;
      },
    };

    const pureMod = loadModule('src/lib/public-certificate.ts', () => {});

    const pageMod = loadModule('src/app/verify/[certId]/page.tsx', (dep) => {
      if (dep === 'react') return { Fragment: 'fragment' };
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === 'next/server') {
        return {
          connection: async () => {
            connectionInvoked = true;
            if (options.deferredConnection) {
              await options.deferredConnection.promise;
            }
          },
        };
      }
      if (dep === 'next/link') return { default: (props) => ({ type: 'a', props }) };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (dep === '@/lib/public-certificate.server') return mockDal;
      if (dep === '@/lib/public-certificate') return pureMod;
      throw new Error(`Unexpected dependency in page: ${dep}`);
    });

    return {
      run: async (certId) => {
        const element = await pageMod.default({ params: Promise.resolve({ certId }) });
        const expanded = expandTree(element);
        const text = collectText(expanded);
        return {
          element,
          expanded,
          text,
          connectionInvoked: () => connectionInvoked,
          dalInvoked: () => dalInvoked,
          connectionBeforeDal: () => connectionBeforeDal,
        };
      },
      pageMod,
      isDalInvoked: () => dalInvoked,
      isConnectionInvoked: () => connectionInvoked,
    };
  }

  test('7.1 Awaits connection() strictly BEFORE invoking DAL via deferred promise', async () => {
    let deferredResolve;
    const deferredConnection = {
      promise: new Promise((res) => {
        deferredResolve = res;
      }),
    };

    const pageRunner = createPageTestHarness({ state: 'not_found' }, { deferredConnection });
    const pagePromise = pageRunner.run(VALID_VERIFY_CODE);

    await new Promise((r) => setTimeout(r, 10));

    assert.equal(pageRunner.isConnectionInvoked(), true, 'connection() must be initiated');
    assert.equal(pageRunner.isDalInvoked(), false, 'DAL must NOT be invoked while connection() is unresolved');

    deferredResolve();
    const result = await pagePromise;

    assert.equal(result.dalInvoked(), true, 'DAL must be invoked after connection() resolves');
    assert.equal(result.connectionBeforeDal(), true, 'connection() strictly preceded DAL invocation');
  });

  test('7.2 Valid certificate renders minimal DTO with bounded status wording and NO authoritative claims', async () => {
    const validDto = {
      recipientName: 'Rina Wijaya',
      certificateNumber: 'E17/UIUX/BATCH-02/VIII/2026/0001',
      programName: 'UI/UX Design Masterclass',
      batchName: 'Batch 2 — 2026',
      issuedAt: '2026-08-01T00:00:00.000Z',
      status: 'valid',
    };

    const pageRunner = createPageTestHarness({ state: 'found', data: validDto });
    const { text } = await pageRunner.run('E17/UIUX/BATCH-02/VIII/2026/0001');

    assert.ok(text.includes('Status Tercatat: Valid'), 'Must show bounded status: Valid');
    assert.ok(text.includes('Rina Wijaya'), 'Must show recipient name');
    assert.ok(text.includes('E17/UIUX/BATCH-02/VIII/2026/0001'), 'Must show certificate number');
    assert.ok(text.includes('UI/UX Design Masterclass'), 'Must show program name');
    assert.ok(text.includes('Batch 2 — 2026'), 'Must show batch name');
    assert.ok(text.includes('1 Agustus 2026'), 'Must show formatted date');

    assert.ok(!text.includes('Sertifikat Valid dan Sah'), 'Must not claim "Valid dan Sah"');
    assert.ok(!text.includes('belum pernah dicabut'), 'Must not claim "belum pernah dicabut"');
    assert.ok(!text.includes('diterbitkan secara resmi'), 'Must not claim "diterbitkan secara resmi"');

    assert.ok(!text.includes('Nilai Akhir'), 'Must NOT render "Nilai Akhir"');
    assert.ok(!text.includes('/ 100'), 'Must NOT render "/ 100"');
    assert.ok(!text.includes('100'), 'Must NOT render synthetic score 100');
  });

  test('7.3 Revoked certificate renders minimal DTO with bounded status and NO revokedReason', async () => {
    const revokedDto = {
      recipientName: 'Budi Santoso',
      certificateNumber: 'E17/FSWD/BATCH-01/I/2026/0042',
      programName: 'Full-Stack Web Development',
      batchName: 'Batch 1 — 2026',
      issuedAt: '2026-01-15T00:00:00.000Z',
      status: 'revoked',
    };

    const pageRunner = createPageTestHarness({ state: 'found', data: revokedDto });
    const { text } = await pageRunner.run('E17/FSWD/BATCH-01/I/2026/0042');

    assert.ok(text.includes('Status Tercatat: Dicabut'), 'Must show bounded status: Dicabut');
    assert.ok(text.includes('DICABUT'), 'Must show DICABUT badge');
    assert.ok(text.includes('Budi Santoso'), 'Must show recipient name');
    assert.ok(text.includes('E17/FSWD/BATCH-01/I/2026/0042'), 'Must show certificate number');

    assert.ok(!text.includes('Alasan Pencabutan'), 'Must NOT render "Alasan Pencabutan"');
    assert.ok(!text.includes('Nilai Akhir'), 'Must NOT render "Nilai Akhir"');
  });

  test('7.4 not_found state renders generic message without echoing user token', async () => {
    const injectedToken = 'NON_EXISTENT_TOKEN_123';
    const pageRunner = createPageTestHarness({ state: 'not_found' });
    const { text } = await pageRunner.run(injectedToken);

    assert.ok(text.includes('Sertifikat Tidak Ditemukan'), 'Must show not found message');
    assert.ok(!text.includes(injectedToken), 'Must NOT echo user token');
  });

  test('7.5 unavailable state renders generic message without leaking errors or token', async () => {
    const injectedToken = 'TOKEN_THAT_FAILED_DB';
    const pageRunner = createPageTestHarness({ state: 'unavailable' });
    const { text } = await pageRunner.run(injectedToken);

    assert.ok(text.includes('Informasi Tidak Tersedia'), 'Must show unavailable message');
    assert.ok(!text.includes(injectedToken), 'Must NOT echo user token');
    assert.ok(!text.includes('PostgreSQL'), 'Must not leak database details');
    assert.ok(!text.includes('SQL'), 'Must not leak SQL details');
  });

  test('7.6 Recursively asserts no dangerouslySetInnerHTML and verifies text children and no sentinel props', async () => {
    const xssDto = {
      recipientName: '<script>alert("xss")</script>',
      certificateNumber: 'CERT-001',
      programName: '<img src=x onerror=alert(1)>',
      batchName: '<b>Batch</b>',
      issuedAt: '2026-08-01T00:00:00.000Z',
      status: 'valid',
    };

    const pageRunner = createPageTestHarness({ state: 'found', data: xssDto });
    const { expanded, text } = await pageRunner.run('CERT-001');

    assert.ok(text.includes('<script>alert("xss")</script>'));

    function verifySafeNodes(node) {
      if (!node || typeof node !== 'object') return;
      if (node.props?.dangerouslySetInnerHTML) {
        assert.fail('dangerouslySetInnerHTML must NOT be used anywhere');
      }
      const propKeys = Object.keys(node.props || {});
      for (const pk of propKeys) {
        if (pk === 'children') continue;
        const val = String(node.props[pk]);
        assert.ok(!val.includes('PRIVATE_'), `Sentinel leaked into prop ${pk}`);
        assert.ok(!val.includes('SHOULD_NOT_LEAK'), `Secret leaked into prop ${pk}`);
      }
      if (Array.isArray(node.props?.children)) {
        node.props.children.forEach(verifySafeNodes);
      } else if (node.props?.children && typeof node.props.children === 'object') {
        verifySafeNodes(node.props.children);
      }
    }
    verifySafeNodes(expanded);
  });
});

// -----------------------------------------------------------------------------
// SUITE 8: VerifikasiForm Client Component Interaction & Slash Encoding
// -----------------------------------------------------------------------------
describe('SUITE 8: VerifikasiForm Client Component Interaction & Slash Encoding', () => {
  const jsx = (type, props) => ({ type, props: props || {} });

  function createFormHarness() {
    let stateVal = '';
    let errorVal = null;
    const pushedUrls = [];

    const hooks = {
      useState(initial) {
        if (typeof initial === 'string') {
          return [stateVal, (v) => { stateVal = typeof v === 'function' ? v(stateVal) : v; }];
        }
        return [errorVal, (v) => { errorVal = typeof v === 'function' ? v(errorVal) : v; }];
      },
    };

    const pureMod = loadModule('src/lib/public-certificate.ts', () => {});

    const formMod = loadModule('src/components/marketing/VerifikasiForm.tsx', (dep) => {
      if (dep === 'react') return hooks;
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === 'next/navigation') {
        return {
          useRouter: () => ({
            push: (url) => {
              pushedUrls.push(url);
            },
          }),
        };
      }
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (dep === '@/lib/public-certificate') return pureMod;
      if (dep === 'next-intl') return require('./intl-test-messages.cjs').nextIntlMock(() => 'id');
      throw new Error(`Unexpected dependency in form: ${dep}`);
    });

    return {
      setCertId: (val) => { stateVal = val; },
      getCertId: () => stateVal,
      getError: () => errorVal,
      getPushedUrls: () => pushedUrls,
      render: () => formMod.default(),
      triggerOnChange: (newVal) => {
        const element = formMod.default();
        const formElement = element.props.children[0];
        const inputWrapper = formElement.props.children[0];
        const inputElement = inputWrapper.props.children[1];
        inputElement.props.onChange({ target: { value: newVal } });
      },
      submit: () => {
        let prevented = false;
        const fakeEvent = {
          preventDefault: () => { prevented = true; },
        };
        const element = formMod.default();
        const formElement = element.props.children[0];
        formElement.props.onSubmit(fakeEvent);
        return { prevented };
      },
    };
  }

  test('8.1 Form input has maxLength={200}', () => {
    const h = createFormHarness();
    const element = h.render();
    const formElement = element.props.children[0];
    const inputWrapper = formElement.props.children[0];
    const inputElement = inputWrapper.props.children[1];

    assert.equal(inputElement.props.maxLength, 200);
  });

  test('8.2 Blank or whitespace submit shows error and DOES NOT call router.push', () => {
    const h = createFormHarness();
    h.setCertId('   ');

    h.submit();
    assert.equal(h.getPushedUrls().length, 0);
    assert.ok(h.getError(), 'Error message should be set');

    const element = h.render();
    const formElement = element.props.children[0];
    const inputElement = formElement.props.children[0].props.children[1];
    assert.equal(inputElement.props['aria-invalid'], 'true');
    assert.equal(inputElement.props['aria-describedby'], 'cert-error');
  });

  test('8.3 Control characters anywhere in input fail validation and DO NOT call router.push', () => {
    for (const badToken of ['\nV-A8X9K2\t', '\r\nTOKEN', 'TOKEN\x00', 'TOKEN\x1f']) {
      const h = createFormHarness();
      h.setCertId(badToken);

      h.submit();
      assert.equal(h.getPushedUrls().length, 0, `Should not navigate for control token: ${badToken}`);
      assert.ok(h.getError(), `Should set error for control token: ${badToken}`);
    }
  });

  test('8.4 Invalid injection submit shows error and DOES NOT call router.push', () => {
    const badTokens = [
      '../traversal',
      '<script>alert(1)</script>',
      'token with space',
      'token%20encoded',
      "' OR 1=1 --",
      'token?param=1',
      'token#hash',
      'A'.repeat(201),
    ];

    for (const badToken of badTokens) {
      const h = createFormHarness();
      h.setCertId(badToken);

      h.submit();
      assert.equal(h.getPushedUrls().length, 0, `Should not navigate for: ${badToken}`);
      assert.ok(h.getError(), `Should set error for: ${badToken}`);
    }
  });

  test('8.5 Typing in input triggers onChange and clears previous error', () => {
    const h = createFormHarness();
    h.setCertId('');
    h.submit();
    assert.ok(h.getError());

    h.triggerOnChange('V-A8X9K2');
    assert.equal(h.getCertId(), 'V-A8X9K2');
    assert.equal(h.getError(), null, 'Error must be cleared on change');
  });

  test('8.6 Valid simple token and real UUID verification code navigate via router.push', () => {
    for (const token of ['V-A8X9K2', VALID_CERT_ID]) {
      const h = createFormHarness();
      h.setCertId(token);

      h.submit();
      assert.equal(h.getError(), null);
      assert.deepEqual(h.getPushedUrls(), [`/verify/${token}`]);
    }
  });

  test('8.7 Slash-delimited certificate number encodes slash into single path segment', () => {
    const h = createFormHarness();
    const certNumber = 'E17/UIUX/BATCH-02/VIII/2026/0001';
    h.setCertId(certNumber);

    h.submit();
    assert.equal(h.getError(), null);
    assert.equal(h.getPushedUrls().length, 1);

    const pushedUrl = h.getPushedUrls()[0];
    assert.equal(pushedUrl, `/verify/${encodeURIComponent(certNumber)}`);
    assert.equal(pushedUrl, '/verify/E17%2FUIUX%2FBATCH-02%2FVIII%2F2026%2F0001');

    const segment = pushedUrl.replace('/verify/', '');
    assert.equal(decodeURIComponent(segment), certNumber);
  });
});
