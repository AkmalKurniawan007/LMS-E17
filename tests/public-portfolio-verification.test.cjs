// Actual TS/TSX offline tests for Public Portfolio Verification & Minimal DTO (Phase 4C-4C2A).
// Strictly verifies:
// 1. Pure username normalizer: exact lowercase ASCII alphanumeric/hyphen [a-z0-9-], 1-80 chars, no trim, no case fold, early guard.
// 2. Pure validators: fullName (max 200, clean), tagline (max 300, nullable/blank->null, rejects undefined/non-string),
//    bio (max 5000, multiline \t\n\r, rejects undefined/non-string/disallowed controls),
//    consent coherence (accepts optional valid withdrawn_at in never-consented state per 000012 CHECK),
//    exact certificate number identity preservation (rejects outer spaces/mutation), deterministic sorting.
// 3. Early token guard: invalid inputs (control chars anywhere, uppercase, spaces, symbols, >80 chars, empty, non-string) fail closed BEFORE creating admin client or running queries.
// 4. Privacy gates: users.portfolio_status false/null private, missing/undefined/string/number/object malformed at ALL 3 user boundaries;
//    missing consent private, inactive/withdrawn consent private, wrong version/timestamps malformed at initial and final gates.
// 5. Query structure: exact assertion of ALL 9 queries in order (projections, filters, limits), bounded limit(2) and limit(101),
//    hard cap 100 on all relations (100 succeeds, 101 fails via normal harness limit 101).
// 6. Injection matrix across ALL 9 query boundaries using boundary-appropriate otherwise-valid data, asserting boundary reached and immediate query short-circuit.
// 7. Relationship invariants: cert-bearing batch lookup only (unused batch excluded), zero-cert non-empty enrollment path with final gates,
//    foreign/revoked cert rejection, duplicate cert IDs/numbers, null-safe issuedAt, rawResult wrong/extra/missing/duplicate batch & program sets (cardinality 2 same-count dedup).
// 8. Multi-query nontransactional mitigation: delayed consent gates prove subsequent reads wait and gating depends on response (positive/negative/error paths);
//    final recheck gate detects late suspension/withdrawal/mismatch and prevents return.
// 9. Data minimization: PublicPortfolioDTO contains exactly 4 fields, PublicPortfolioCertificateDTO contains exactly 5 fields, ZERO private sentinels.
// 10. Server Component page: awaits connection() strictly BEFORE DAL via deferred promise, generic not_found/unavailable without token echo,
//     bounded status wording 'Status tercatat: Valid', neutral link 'Lihat status sertifikat' with encodeURIComponent, outer wrapper clearance pt-28 pb-16 px-4,
//     no redundant topbar, whitespace-pre-wrap bio, malicious HTML treated as plain text, no dangerouslySetInnerHTML.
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
  const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `Transpilation error in ${filePath}`);

  const mod = new Module(absPath, module);
  mod.filename = absPath;
  mod.require = resolveHook;
  mod._compile(result.outputText, absPath);
  return mod.exports;
}

// Canonical test UUIDs and identifiers
const USER_ID = '33333333-4444-4555-8666-777777777777';
const ENROLLMENT_ID_1 = '22222222-3333-4444-8555-666666666661';
const ENROLLMENT_ID_2 = '22222222-3333-4444-8555-666666666662';
const BATCH_ID_1 = '44444444-5555-4666-8777-888888888881';
const BATCH_ID_2 = '44444444-5555-4666-8777-888888888882';
const PROGRAM_ID_1 = '55555555-6666-4777-8888-999999999991';
const PROGRAM_ID_2 = '55555555-6666-4777-8888-999999999992';
const CERT_ID_1 = '11111111-2222-4333-8444-555555555551';
const CERT_ID_2 = '11111111-2222-4333-8444-555555555552';

const VALID_USERNAME = 'rina-wijaya';
const VALID_CERT_NUMBER_1 = 'E17/UIUX/BATCH-02/VIII/2026/0001';
const VALID_CERT_NUMBER_2 = 'E17/FSW/BATCH-01/X/2026/0002';
const VALID_CONSENTED_AT = '2026-08-01T10:00:00.000Z';
const VALID_ISSUED_AT_1 = '2026-08-15T12:00:00.000Z';
const VALID_ISSUED_AT_2 = '2026-10-01T15:30:00.000Z';

function getBoundaryValidRow(boundary) {
  switch (boundary) {
    case 'user_initial':
    case 'final_user':
      return [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: true }];
    case 'consent_initial':
    case 'final_consent':
      return [
        {
          user_id: USER_ID,
          owner_opt_in: true,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: null,
          consent_version: 'portfolio-public-v1',
        },
      ];
    case 'profile':
      return [
        {
          id: USER_ID,
          username: VALID_USERNAME,
          portfolio_status: true,
          full_name: 'Rina Wijaya',
          tagline: 'UI/UX Designer',
          bio: 'Bio multiline plain text',
        },
      ];
    case 'enrollments':
      return [{ id: ENROLLMENT_ID_1, user_id: USER_ID, batch_id: BATCH_ID_1 }];
    case 'certs':
      return [
        {
          id: CERT_ID_1,
          enrollment_id: ENROLLMENT_ID_1,
          certificate_number: VALID_CERT_NUMBER_1,
          issued_at: VALID_ISSUED_AT_1,
          status: 'valid',
        },
      ];
    case 'batches':
      return [{ id: BATCH_ID_1, name: 'Batch 2 — 2026', program_id: PROGRAM_ID_1 }];
    case 'programs':
      return [{ id: PROGRAM_ID_1, name: 'UI/UX Design Masterclass' }];
    default:
      return [];
  }
}

function createPortfolioDalHarness() {
  const h = {
    adminCreated: 0,
    queries: [],
    createAdminThrows: false,
    adminClientNull: false,
    boundaryOverrides: {},
    tables: {
      users: [],
      portfolio_publication_consents: [],
      enrollments: [],
      certificates: [],
      batches: [],
      programs: [],
    },
    tableCallCounts: {
      users: 0,
      portfolio_publication_consents: 0,
      enrollments: 0,
      certificates: 0,
      batches: 0,
      programs: 0,
    },
  };

  function identifyBoundary(table, fields, filters, callCount) {
    if (table === 'users') {
      if (fields.includes('full_name')) return 'profile';
      if (callCount === 1) return 'user_initial';
      return 'final_user';
    }
    if (table === 'portfolio_publication_consents') {
      if (callCount === 1) return 'consent_initial';
      return 'final_consent';
    }
    if (table === 'enrollments') return 'enrollments';
    if (table === 'certificates') return 'certs';
    if (table === 'batches') return 'batches';
    if (table === 'programs') return 'programs';
    return table;
  }

  function mockFrom(table) {
    const q = {
      table,
      fields: '',
      filters: [],
      limitVal: null,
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
      in(col, valArr) {
        q.filters.push(['in', col, valArr]);
        return chain;
      },
      limit(n) {
        q.limitVal = n;
        return chain;
      },
      async then(resolve, reject) {
        h.queries.push(q);
        h.tableCallCounts[table] = (h.tableCallCounts[table] || 0) + 1;
        const callCount = h.tableCallCounts[table];
        const boundary = identifyBoundary(table, q.fields, q.filters, callCount);

        try {
          if (h.boundaryOverrides[boundary]) {
            const override = h.boundaryOverrides[boundary];
            if (override.delay) {
              await override.delay;
            }
            if (override.throws) {
              throw new Error(`Simulated throw at ${boundary}`);
            }
            if (override.rawResult !== undefined) {
              return resolve(override.rawResult);
            }
            if (typeof override === 'function') {
              const res = await override(q);
              return resolve(res);
            }
          }

          const config = h.tables[table];
          if (config && config.throws) {
            throw new Error(`DB throw on ${table}`);
          }
          if (config && config.rawResult !== undefined) {
            return resolve(config.rawResult);
          }
          if (typeof config === 'function') {
            const res = await config(q);
            return resolve(res);
          }

          let rows = Array.isArray(config) ? [...config] : (config?.rows ? [...config.rows] : []);

          for (const [op, col, val] of q.filters) {
            if (op === 'eq') {
              rows = rows.filter((r) => r[col] === val);
            } else if (op === 'in') {
              const arr = Array.isArray(val) ? val : [];
              rows = rows.filter((r) => arr.includes(r[col]));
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

  const mockAdminClient = { from: mockFrom };

  const pureMod = loadModule('src/lib/public-portfolio.ts', (dep) => {
    if (dep === './public-certificate') {
      return loadModule('src/lib/public-certificate.ts', () => {});
    }
    return {};
  });

  const dalMod = loadModule('src/lib/public-portfolio.server.ts', (dep) => {
    if (dep === 'server-only') return {};
    if (dep === '@/utils/supabase/admin') {
      return {
        createAdminClient: () => {
          h.adminCreated++;
          if (h.createAdminThrows) throw new Error('Admin client construction failure');
          if (h.adminClientNull) return null;
          return mockAdminClient;
        },
      };
    }
    if (dep === './public-portfolio') return pureMod;
    return {};
  });

  h.pure = pureMod;
  h.dal = dalMod;
  h.getPublicPortfolio = dalMod.getPublicPortfolio;

  h.seedStandardValidRecord = () => {
    h.tables.users = [
      {
        id: USER_ID,
        username: VALID_USERNAME,
        portfolio_status: true,
        full_name: 'Rina Wijaya',
        tagline: 'UI/UX Designer & Frontend Developer',
        bio: 'Desainer antarmuka dengan fokus pada aksesibilitas dan kemudahan penggunaan.\nPengalaman riset pengguna.',
      },
    ];

    h.tables.portfolio_publication_consents = [
      {
        user_id: USER_ID,
        owner_opt_in: true,
        consented_at: VALID_CONSENTED_AT,
        withdrawn_at: null,
        consent_version: 'portfolio-public-v1',
      },
    ];

    h.tables.enrollments = [
      {
        id: ENROLLMENT_ID_1,
        user_id: USER_ID,
        batch_id: BATCH_ID_1,
      },
    ];

    h.tables.certificates = [
      {
        id: CERT_ID_1,
        enrollment_id: ENROLLMENT_ID_1,
        certificate_number: VALID_CERT_NUMBER_1,
        issued_at: VALID_ISSUED_AT_1,
        status: 'valid',
      },
    ];

    h.tables.batches = [
      {
        id: BATCH_ID_1,
        name: 'Batch 2 — 2026',
        program_id: PROGRAM_ID_1,
      },
    ];

    h.tables.programs = [
      {
        id: PROGRAM_ID_1,
        name: 'UI/UX Design Masterclass',
      },
    ];
  };

  return h;
}

// ============================================================================
// SUITE 1: Pure Normalizers, Validators & Constants Contract
// ============================================================================
describe('SUITE 1: Pure Normalizers, Validators & Constants Contract', () => {
  const pure = loadModule('src/lib/public-portfolio.ts', (dep) => {
    if (dep === './public-certificate') {
      return loadModule('src/lib/public-certificate.ts', () => {});
    }
    return {};
  });

  test('1.1 normalizePublicPortfolioUsername rejects non-string types fail-closed', () => {
    const invalidTypes = [null, undefined, 12345, true, false, {}, [], () => {}];
    for (const val of invalidTypes) {
      assert.equal(pure.normalizePublicPortfolioUsername(val), null);
    }
  });

  test('1.2 normalizePublicPortfolioUsername rejects ASCII controls anywhere in input', () => {
    const controlSamples = [
      '\0rina',
      'rina\x1f',
      'rina\x7f',
      'rina\nwijaya',
      'rina\r',
      'rina\twijaya',
      '\x01rina-wijaya',
    ];
    for (const val of controlSamples) {
      assert.equal(pure.normalizePublicPortfolioUsername(val), null, `Expected rejection for: ${JSON.stringify(val)}`);
    }
  });

  test('1.3 normalizePublicPortfolioUsername rejects non-canonical characters (symbols, spaces, percent, underscores)', () => {
    const invalidChars = [
      'rina wijaya',
      'rina_wijaya',
      'rina.wijaya',
      'rina@wijaya',
      'rina/wijaya',
      'rina%20wijaya',
      'rina#1',
      "rina'wijaya",
      'rina"wijaya',
    ];
    for (const val of invalidChars) {
      assert.equal(pure.normalizePublicPortfolioUsername(val), null, `Expected rejection for: ${val}`);
    }
  });

  test('1.4 normalizePublicPortfolioUsername rejects uppercase without case folding (fail closed)', () => {
    assert.equal(pure.normalizePublicPortfolioUsername('Rina-wijaya'), null);
    assert.equal(pure.normalizePublicPortfolioUsername('rina-Wijaya'), null);
    assert.equal(pure.normalizePublicPortfolioUsername('RINA'), null);
  });

  test('1.5 normalizePublicPortfolioUsername rejects outer whitespace without trimming (fail closed)', () => {
    assert.equal(pure.normalizePublicPortfolioUsername(' rina-wijaya'), null);
    assert.equal(pure.normalizePublicPortfolioUsername('rina-wijaya '), null);
    assert.equal(pure.normalizePublicPortfolioUsername('  rina-wijaya  '), null);
  });

  test('1.6 normalizePublicPortfolioUsername enforces bounds: 1 to 80 chars', () => {
    assert.equal(pure.normalizePublicPortfolioUsername(''), null);
    assert.equal(pure.normalizePublicPortfolioUsername('a'), 'a');
    assert.equal(pure.normalizePublicPortfolioUsername('a'.repeat(80)), 'a'.repeat(80));
    assert.equal(pure.normalizePublicPortfolioUsername('a'.repeat(81)), null);
  });

  test('1.7 normalizePublicPortfolioUsername accepts valid lowercase alphanumeric and hyphen usernames', () => {
    const validUsernames = ['rina-wijaya', 'user-123', 'a', 'john-doe-42', 'super-cool-portfolio-2026'];
    for (const u of validUsernames) {
      assert.equal(pure.normalizePublicPortfolioUsername(u), u);
    }
  });

  test('1.8 validatePortfolioFullName validates non-blank clean strings up to 200 chars', () => {
    assert.deepEqual(pure.validatePortfolioFullName('Rina Wijaya'), { valid: true, value: 'Rina Wijaya' });
    assert.deepEqual(pure.validatePortfolioFullName('  Rina Wijaya  '), { valid: true, value: 'Rina Wijaya' });
    assert.deepEqual(pure.validatePortfolioFullName(null), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioFullName(undefined), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioFullName(''), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioFullName('   '), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioFullName('Rina\x00Wijaya'), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioFullName('A'.repeat(201)), { valid: false, value: null });
  });

  test('1.9 validatePortfolioTagline enforces nullable (null|string ONLY), rejects undefined/wrong types, normalizes blank to null', () => {
    assert.deepEqual(pure.validatePortfolioTagline(null), { valid: true, value: null });
    assert.deepEqual(pure.validatePortfolioTagline(undefined), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioTagline(123), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioTagline(true), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioTagline({}), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioTagline(''), { valid: true, value: null });
    assert.deepEqual(pure.validatePortfolioTagline('   '), { valid: true, value: null });
    assert.deepEqual(pure.validatePortfolioTagline('UI Designer'), { valid: true, value: 'UI Designer' });
    assert.deepEqual(pure.validatePortfolioTagline('UI\x1fDesigner'), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioTagline('T'.repeat(301)), { valid: false, value: null });
  });

  test('1.10 validatePortfolioBio enforces nullable (null|string ONLY), rejects undefined/wrong types, permits \\t\\n\\r only, normalizes blank to null', () => {
    assert.deepEqual(pure.validatePortfolioBio(null), { valid: true, value: null });
    assert.deepEqual(pure.validatePortfolioBio(undefined), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioBio(123), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioBio(false), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioBio({}), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioBio(''), { valid: true, value: null });
    assert.deepEqual(pure.validatePortfolioBio('   '), { valid: true, value: null });

    const multilineBio = 'Line 1\nLine 2\r\n\tIndented line';
    assert.deepEqual(pure.validatePortfolioBio(multilineBio), { valid: true, value: multilineBio });

    assert.deepEqual(pure.validatePortfolioBio('Bio with \x00 null'), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioBio('Bio with \x1b escape'), { valid: false, value: null });
    assert.deepEqual(pure.validatePortfolioBio('B'.repeat(5001)), { valid: false, value: null });
  });

  test('1.11 isExactPublicCertificateNumber rejects mutation, trimming, outer whitespace, and non-canonical forms', () => {
    assert.equal(pure.isExactPublicCertificateNumber(VALID_CERT_NUMBER_1), true);
    assert.equal(pure.isExactPublicCertificateNumber(' ' + VALID_CERT_NUMBER_1 + ' '), false);
    assert.equal(pure.isExactPublicCertificateNumber(' ' + VALID_CERT_NUMBER_1), false);
    assert.equal(pure.isExactPublicCertificateNumber(VALID_CERT_NUMBER_1 + ' '), false);
    assert.equal(pure.isExactPublicCertificateNumber(''), false);
    assert.equal(pure.isExactPublicCertificateNumber(null), false);
    assert.equal(pure.isExactPublicCertificateNumber(undefined), false);
    assert.equal(pure.isExactPublicCertificateNumber(12345), false);
    assert.equal(pure.isExactPublicCertificateNumber('E17/UIUX/\x0001'), false);
    assert.equal(pure.isExactPublicCertificateNumber('E17/UIUX/001?'), false);
  });

  test('1.12 validateConsentRow accepts optional valid withdrawn_at timestamp in SQL never-consented state per 000012 CHECK', () => {
    const rowNeverConsentedNullWithdrawn = {
      user_id: USER_ID,
      owner_opt_in: false,
      consented_at: null,
      consent_version: null,
      withdrawn_at: null,
    };
    assert.deepEqual(pure.validateConsentRow(rowNeverConsentedNullWithdrawn, USER_ID), { state: 'private' });

    const rowNeverConsentedWithdrawnTimestamp = {
      user_id: USER_ID,
      owner_opt_in: false,
      consented_at: null,
      consent_version: null,
      withdrawn_at: VALID_CONSENTED_AT,
    };
    assert.deepEqual(pure.validateConsentRow(rowNeverConsentedWithdrawnTimestamp, USER_ID), { state: 'private' });

    const rowNeverConsentedInvalidDate = {
      user_id: USER_ID,
      owner_opt_in: false,
      consented_at: null,
      consent_version: null,
      withdrawn_at: '2026-02-29T10:00:00Z',
    };
    assert.deepEqual(pure.validateConsentRow(rowNeverConsentedInvalidDate, USER_ID), { state: 'malformed' });
  });

  test('1.13 sortPortfolioCertificates sorts deterministically: descending date, nulls last, certificateNumber tie', () => {
    const list = [
      { certificateNumber: 'B-02', programName: 'P2', batchName: 'B2', issuedAt: null, status: 'valid' },
      { certificateNumber: 'A-01', programName: 'P1', batchName: 'B1', issuedAt: '2026-08-01T00:00:00.000Z', status: 'valid' },
      { certificateNumber: 'C-03', programName: 'P3', batchName: 'B3', issuedAt: '2026-10-01T00:00:00.000Z', status: 'valid' },
      { certificateNumber: 'A-02', programName: 'P4', batchName: 'B4', issuedAt: null, status: 'valid' },
      { certificateNumber: 'B-01', programName: 'P5', batchName: 'B5', issuedAt: '2026-08-01T00:00:00.000Z', status: 'valid' },
    ];

    const sorted = pure.sortPortfolioCertificates(list);
    assert.equal(sorted[0].certificateNumber, 'C-03');
    assert.equal(sorted[1].certificateNumber, 'A-01');
    assert.equal(sorted[2].certificateNumber, 'B-01');
    assert.equal(sorted[3].certificateNumber, 'A-02');
    assert.equal(sorted[4].certificateNumber, 'B-02');
  });
});

// ============================================================================
// SUITE 2: Server DAL Early Token Guard & Admin Client Gate
// ============================================================================
describe('SUITE 2: Server DAL Early Token Guard & Admin Client Gate', () => {
  test('2.1 Non-canonical or malformed username fails closed BEFORE admin client creation or queries', async () => {
    const badUsernames = [
      'rina wijaya',
      'Rina-wijaya',
      'rina_wijaya',
      'rina\nwijaya',
      '\x00rina',
      '',
      'a'.repeat(81),
      12345,
      null,
      undefined,
    ];

    for (const bad of badUsernames) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();

      const result = await h.getPublicPortfolio(bad);
      assert.deepEqual(result, { state: 'not_found' });
      assert.equal(h.adminCreated, 0, `Admin client must NOT be created for input: ${JSON.stringify(bad)}`);
      assert.equal(h.queries.length, 0, `Zero queries must be executed for input: ${JSON.stringify(bad)}`);
    }
  });

  test('2.2 Valid canonical username creates admin client and proceeds to query', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');
    assert.equal(h.adminCreated, 1);
    assert.ok(h.queries.length > 0);
  });

  test('2.3 createAdminClient throwing or returning null fails closed with unavailable', async () => {
    const h1 = createPortfolioDalHarness();
    h1.seedStandardValidRecord();
    h1.createAdminThrows = true;
    const res1 = await h1.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(res1, { state: 'unavailable' });

    const h2 = createPortfolioDalHarness();
    h2.seedStandardValidRecord();
    h2.adminClientNull = true;
    const res2 = await h2.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(res2, { state: 'unavailable' });
  });
});

// ============================================================================
// SUITE 3: Privacy Gates & Multi-Stage Access Control
// ============================================================================
describe('SUITE 3: Privacy Gates & Multi-Stage Access Control', () => {
  test('3.1 User record not found returns generic not_found and stops immediately', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.users = [];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.length, 1);
    assert.equal(h.queries[0].table, 'users');
  });

  test('3.2 Initial user query duplicate rows (>1) fails closed with unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.user_initial = {
      rawResult: {
        data: [
          { id: USER_ID, username: VALID_USERNAME, portfolio_status: true },
          { id: USER_ID, username: VALID_USERNAME, portfolio_status: true },
        ],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.length, 1);
  });

  test('3.3 Initial user query error fails closed with unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.users = { rawResult: { data: null, error: { message: 'db error' } } };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.length, 1);
  });

  test('3.4 Initial user portfolio_status: false (admin suspended) returns generic not_found (NO disclosure)', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.user_initial = {
      rawResult: {
        data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: false }],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.length, 1);
  });

  test('3.5 Initial user portfolio_status: null (legacy null) returns generic not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.user_initial = {
      rawResult: {
        data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: null }],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.length, 1);
  });

  test('3.6 Moderation portfolio_status at ALL 3 user boundaries: false/null valid private (not_found), undefined/wrong types malformed (unavailable)', async () => {
    const userBoundaries = [
      { name: 'user_initial', expectedQueries: 1 },
      { name: 'profile', expectedQueries: 3 },
      { name: 'final_user', expectedQueries: 8 },
    ];

    for (const { name, expectedQueries } of userBoundaries) {
      // 1. Private valid states (false, null) -> not_found
      for (const priv of [false, null]) {
        const hPriv = createPortfolioDalHarness();
        hPriv.seedStandardValidRecord();
        const row = { id: USER_ID, username: VALID_USERNAME, portfolio_status: priv, full_name: 'Name', tagline: null, bio: null };
        hPriv.boundaryOverrides[name] = { rawResult: { data: [row], error: null } };

        const res = await hPriv.getPublicPortfolio(VALID_USERNAME);
        assert.deepEqual(res, { state: 'not_found' }, `Expected not_found at ${name} for ${priv}`);
        assert.equal(hPriv.queries.length, expectedQueries, `Query count mismatch at ${name}`);
      }

      // 2. Malformed states (undefined, string, number, object, missing) -> unavailable
      const badStatuses = [undefined, 'true', 'false', 1, 0, {}];
      for (const bad of badStatuses) {
        const hBad = createPortfolioDalHarness();
        hBad.seedStandardValidRecord();
        const row = { id: USER_ID, username: VALID_USERNAME, portfolio_status: bad, full_name: 'Name', tagline: null, bio: null };
        hBad.boundaryOverrides[name] = { rawResult: { data: [row], error: null } };

        const res = await hBad.getPublicPortfolio(VALID_USERNAME);
        assert.deepEqual(res, { state: 'unavailable' }, `Expected unavailable at ${name} for ${bad}`);
        assert.equal(hBad.queries.length, expectedQueries, `Query count mismatch at ${name}`);
      }

      // 3. Missing property -> unavailable
      const hMissing = createPortfolioDalHarness();
      hMissing.seedStandardValidRecord();
      const rowNoMod = { id: USER_ID, username: VALID_USERNAME, full_name: 'Name', tagline: null, bio: null };
      hMissing.boundaryOverrides[name] = { rawResult: { data: [rowNoMod], error: null } };
      const resMissing = await hMissing.getPublicPortfolio(VALID_USERNAME);
      assert.deepEqual(resMissing, { state: 'unavailable' }, `Expected unavailable at ${name} for missing portfolio_status`);
      assert.equal(hMissing.queries.length, expectedQueries);
    }
  });

  test('3.7 Initial user non-UUID ID or username mismatch fails closed with unavailable', async () => {
    const h1 = createPortfolioDalHarness();
    h1.seedStandardValidRecord();
    h1.boundaryOverrides.user_initial = {
      rawResult: {
        data: [{ id: 'not-a-uuid', username: VALID_USERNAME, portfolio_status: true }],
        error: null,
      },
    };
    assert.deepEqual(await h1.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const h2 = createPortfolioDalHarness();
    h2.seedStandardValidRecord();
    h2.boundaryOverrides.user_initial = {
      rawResult: {
        data: [{ id: USER_ID, username: 'other-user', portfolio_status: true }],
        error: null,
      },
    };
    assert.deepEqual(await h2.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  test('3.8 Linked consent row missing (owner never opted in) returns generic not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.portfolio_publication_consents = [];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.length, 2);
    assert.equal(h.queries[0].table, 'users');
    assert.equal(h.queries[1].table, 'portfolio_publication_consents');
  });

  test('3.9 Linked consent duplicate rows (>1) fails closed with unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    const c = h.tables.portfolio_publication_consents[0];
    h.boundaryOverrides.consent_initial = {
      rawResult: { data: [c, { ...c }], error: null },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.length, 2);
  });

  test('3.10 Linked consent query error or throw fails closed with unavailable', async () => {
    const h1 = createPortfolioDalHarness();
    h1.seedStandardValidRecord();
    h1.tables.portfolio_publication_consents = { rawResult: { data: null, error: { message: 'db error' } } };
    assert.deepEqual(await h1.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const h2 = createPortfolioDalHarness();
    h2.seedStandardValidRecord();
    h2.tables.portfolio_publication_consents = { throws: true };
    assert.deepEqual(await h2.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  test('3.11 Linked consent user_id mismatch fails closed with unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.consent_initial = {
      rawResult: {
        data: [
          {
            user_id: '99999999-9999-4999-8999-999999999999',
            owner_opt_in: true,
            consented_at: VALID_CONSENTED_AT,
            withdrawn_at: null,
            consent_version: 'portfolio-public-v1',
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
  });

  test('3.12 Linked consent owner_opt_in: false (fresh unconsented state) returns generic not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.portfolio_publication_consents = [
      {
        user_id: USER_ID,
        owner_opt_in: false,
        consented_at: null,
        withdrawn_at: null,
        consent_version: null,
      },
    ];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.length, 2);
  });

  test('3.13 Linked consent owner_opt_in: false with valid withdrawn timestamp in never-consented state returns generic not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.portfolio_publication_consents = [
      {
        user_id: USER_ID,
        owner_opt_in: false,
        consented_at: null,
        withdrawn_at: VALID_CONSENTED_AT,
        consent_version: null,
      },
    ];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.length, 2);
  });

  test('3.14 Linked consent owner_opt_in: false with valid withdrawn timestamps (formerly consented) returns generic not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.portfolio_publication_consents = [
      {
        user_id: USER_ID,
        owner_opt_in: false,
        consented_at: VALID_CONSENTED_AT,
        withdrawn_at: '2026-08-02T12:00:00.000Z',
        consent_version: 'portfolio-public-v1',
      },
    ];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
    assert.equal(h.queries.length, 2);
  });

  test('3.15 Linked consent required field omission vs explicit undefined independently at BOTH initial and final gates fails closed with unavailable', async () => {
    const requiredFields = ['user_id', 'owner_opt_in', 'consented_at', 'withdrawn_at', 'consent_version'];
    const consentBoundaries = [
      { name: 'consent_initial', expectedQueries: 2 },
      { name: 'final_consent', expectedQueries: 9 },
    ];

    for (const { name, expectedQueries } of consentBoundaries) {
      for (const field of requiredFields) {
        // Omitted property
        const hOmitted = createPortfolioDalHarness();
        hOmitted.seedStandardValidRecord();
        const base1 = { ...hOmitted.tables.portfolio_publication_consents[0] };
        delete base1[field];
        hOmitted.boundaryOverrides[name] = { rawResult: { data: [base1], error: null } };
        assert.deepEqual(await hOmitted.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
        assert.equal(hOmitted.queries.length, expectedQueries);

        // Explicit undefined
        const hUndefined = createPortfolioDalHarness();
        hUndefined.seedStandardValidRecord();
        const base2 = { ...hUndefined.tables.portfolio_publication_consents[0], [field]: undefined };
        hUndefined.boundaryOverrides[name] = { rawResult: { data: [base2], error: null } };
        assert.deepEqual(await hUndefined.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
        assert.equal(hUndefined.queries.length, expectedQueries);
      }
    }
  });

  test('3.16 Consent active with wrong version, withdrawn non-null, or null consented_at fails closed with unavailable at both initial and final gates', async () => {
    const malformedConsents = [
      { owner_opt_in: true, consent_version: 'portfolio-v2', consented_at: VALID_CONSENTED_AT, withdrawn_at: null }, // wrong version
      { owner_opt_in: true, consent_version: 'portfolio-public-v1', consented_at: VALID_CONSENTED_AT, withdrawn_at: VALID_CONSENTED_AT }, // withdrawn non-null
      { owner_opt_in: true, consent_version: 'portfolio-public-v1', consented_at: null, withdrawn_at: null }, // null consented_at
      { owner_opt_in: false, consent_version: 'portfolio-public-v1', consented_at: VALID_CONSENTED_AT, withdrawn_at: null }, // false with null withdrawn_at (incoherent)
      { owner_opt_in: false, consent_version: 'unknown-version', consented_at: null, withdrawn_at: null }, // false with unknown version
    ];

    for (const consent of malformedConsents) {
      // Test at consent_initial
      const hInit = createPortfolioDalHarness();
      hInit.seedStandardValidRecord();
      hInit.boundaryOverrides.consent_initial = {
        rawResult: { data: [{ user_id: USER_ID, ...consent }], error: null },
      };
      assert.deepEqual(await hInit.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(hInit.queries.length, 2);

      // Test at final_consent
      const hFinal = createPortfolioDalHarness();
      hFinal.seedStandardValidRecord();
      hFinal.boundaryOverrides.final_consent = {
        rawResult: { data: [{ user_id: USER_ID, ...consent }], error: null },
      };
      assert.deepEqual(await hFinal.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(hFinal.queries.length, 9);
    }
  });
});

// ============================================================================
// SUITE 4: Profile & Relationship Invariants & Bounds (Hard Cap 100)
// ============================================================================
describe('SUITE 4: Profile & Relationship Invariants & Bounds (Hard Cap 100)', () => {
  test('4.1 Missing profile row after gate fails closed with unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.profile = { rawResult: { data: [], error: null } };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
  });

  test('4.2 Profile ID mismatch or username mismatch via rawResult fails closed with unavailable', async () => {
    const h1 = createPortfolioDalHarness();
    h1.seedStandardValidRecord();
    h1.boundaryOverrides.profile = {
      rawResult: {
        data: [
          {
            id: '99999999-9999-4999-8999-999999999999',
            username: VALID_USERNAME,
            portfolio_status: true,
            full_name: 'Name',
            tagline: null,
            bio: null,
          },
        ],
        error: null,
      },
    };
    assert.deepEqual(await h1.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const h2 = createPortfolioDalHarness();
    h2.seedStandardValidRecord();
    h2.boundaryOverrides.profile = {
      rawResult: {
        data: [
          {
            id: USER_ID,
            username: 'wrong-username',
            portfolio_status: true,
            full_name: 'Name',
            tagline: null,
            bio: null,
          },
        ],
        error: null,
      },
    };
    assert.deepEqual(await h2.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  test('4.3 Profile portfolio_status toggled to false at profile read yields not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.profile = {
      rawResult: {
        data: [
          {
            id: USER_ID,
            username: VALID_USERNAME,
            portfolio_status: false,
            full_name: 'Name',
            tagline: null,
            bio: null,
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
  });

  test('4.4 Profile tagline and bio malformed matrix (explicit undefined, numbers, booleans, objects) fails closed with unavailable', async () => {
    for (const field of ['tagline', 'bio']) {
      const badValues = [undefined, 12345, true, {}];
      for (const val of badValues) {
        const h = createPortfolioDalHarness();
        h.seedStandardValidRecord();
        h.boundaryOverrides.profile = {
          rawResult: {
            data: [
              {
                id: USER_ID,
                username: VALID_USERNAME,
                portfolio_status: true,
                full_name: 'Rina Wijaya',
                tagline: field === 'tagline' ? val : 'Valid Tagline',
                bio: field === 'bio' ? val : 'Valid Bio',
              },
            ],
            error: null,
          },
        };
        const result = await h.getPublicPortfolio(VALID_USERNAME);
        assert.deepEqual(result, { state: 'unavailable' }, `Expected unavailable for ${field}: ${JSON.stringify(val)}`);
      }
    }
  });

  test('4.5 User with zero enrollments returns found with empty certificates list and verifies final recheck queries', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.enrollments = [];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');
    assert.deepEqual(result.data.certificates, []);
    assert.equal(result.data.fullName, 'Rina Wijaya');

    assert.equal(h.queries.filter((q) => q.table === 'batches').length, 0);
    assert.equal(h.queries.filter((q) => q.table === 'programs').length, 0);
    assert.equal(h.tableCallCounts.users, 3);
    assert.equal(h.tableCallCounts.portfolio_publication_consents, 2);
  });

  test('4.6 User with non-empty enrollments but zero valid certificates returns found with empty certificates and executes final gates', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates = [];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');
    assert.deepEqual(result.data.certificates, []);

    assert.equal(h.queries.filter((q) => q.table === 'batches').length, 0);
    assert.equal(h.queries.filter((q) => q.table === 'programs').length, 0);
    assert.equal(h.tableCallCounts.users, 3);
    assert.equal(h.tableCallCounts.portfolio_publication_consents, 2);
  });

  test('4.7 Inactive / NULL-tier enrollment extra fields do NOT erase valid certificate or grant LMS access', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.enrollments[0].status = 'nonaktif';
    h.tables.enrollments[0].tier = null;
    h.tables.enrollments[0].checkout_order_id = '99999999-9999-4999-8999-999999999999';

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');
    assert.equal(result.data.certificates.length, 1);
    assert.equal(result.data.certificates[0].certificateNumber, VALID_CERT_NUMBER_1);
  });

  test('4.8 Enrollment row with foreign user_id via rawResult fails closed with unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.enrollments = {
      rawResult: {
        data: [
          { id: ENROLLMENT_ID_1, user_id: '99999999-9999-4999-8999-999999999999', batch_id: BATCH_ID_1 },
        ],
        error: null,
      },
    };
    assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  test('4.9 Exactly 100 enrollments and 100 certificates succeeds, but 101 enrollments fails closed with unavailable', async () => {
    // 1. Exactly 100 enrollments + 100 certs succeeds
    const h100 = createPortfolioDalHarness();
    h100.seedStandardValidRecord();
    const enrollments100 = [];
    const certs100 = [];
    for (let i = 0; i < 100; i++) {
      const hex = i.toString(16).padStart(12, '0');
      const eId = `22222222-3333-4444-8555-${hex}`;
      const cId = `11111111-2222-4333-8444-${hex}`;
      enrollments100.push({ id: eId, user_id: USER_ID, batch_id: BATCH_ID_1 });
      certs100.push({
        id: cId,
        enrollment_id: eId,
        certificate_number: `E17/TEST/BATCH-01/2026/${i.toString().padStart(4, '0')}`,
        issued_at: VALID_ISSUED_AT_1,
        status: 'valid',
      });
    }
    h100.tables.enrollments = enrollments100;
    h100.tables.certificates = certs100;

    const res100 = await h100.getPublicPortfolio(VALID_USERNAME);
    assert.equal(res100.state, 'found');
    assert.equal(res100.data.certificates.length, 100);

    // 2. 101 enrollments exceeds hard cap 100 -> fails closed
    const h101 = createPortfolioDalHarness();
    h101.seedStandardValidRecord();
    const enrollments101 = [...enrollments100, {
      id: '22222222-3333-4444-8555-000000000101',
      user_id: USER_ID,
      batch_id: BATCH_ID_1,
    }];
    h101.tables.enrollments = enrollments101;

    const res101 = await h101.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(res101, { state: 'unavailable' });
    assert.equal(h101.queries.length, 4);
  });

  test('4.10 Certificate with certificate_number having outer spaces fails closed with unavailable (exact identity preservation)', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates[0].certificate_number = ' ' + VALID_CERT_NUMBER_1 + ' ';

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
  });

  test('4.11 Certificate with nullable issued_at succeeds with null, invalid date/missing property fails closed', async () => {
    const hNullDate = createPortfolioDalHarness();
    hNullDate.seedStandardValidRecord();
    hNullDate.tables.certificates[0].issued_at = null;
    const resNull = await hNullDate.getPublicPortfolio(VALID_USERNAME);
    assert.equal(resNull.state, 'found');
    assert.equal(resNull.data.certificates[0].issuedAt, null);

    const hInvalidDate = createPortfolioDalHarness();
    hInvalidDate.seedStandardValidRecord();
    hInvalidDate.tables.certificates[0].issued_at = '2026-02-29T10:00:00Z';
    const resInvalid = await hInvalidDate.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(resInvalid, { state: 'unavailable' });

    const hMissingProp = createPortfolioDalHarness();
    hMissingProp.seedStandardValidRecord();
    delete hMissingProp.tables.certificates[0].issued_at;
    const resMissing = await hMissingProp.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(resMissing, { state: 'unavailable' });
  });

  test('4.12 Certificate duplicate cert ID or duplicate number fails closed with unavailable', async () => {
    const hDupId = createPortfolioDalHarness();
    hDupId.seedStandardValidRecord();
    hDupId.boundaryOverrides.certs = {
      rawResult: {
        data: [
          { id: CERT_ID_1, enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_1, issued_at: null, status: 'valid' },
          { id: CERT_ID_1, enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_2, issued_at: null, status: 'valid' },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hDupId.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const hDupNum = createPortfolioDalHarness();
    hDupNum.seedStandardValidRecord();
    hDupNum.boundaryOverrides.certs = {
      rawResult: {
        data: [
          { id: CERT_ID_1, enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_1, issued_at: null, status: 'valid' },
          { id: CERT_ID_2, enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_1, issued_at: null, status: 'valid' },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hDupNum.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  test('4.13 Batches rawResult matrix: wrong ID, extra ID, missing ID, duplicate ID fails closed with unavailable', async () => {
    const hWrong = createPortfolioDalHarness();
    hWrong.seedStandardValidRecord();
    hWrong.boundaryOverrides.batches = {
      rawResult: {
        data: [{ id: '99999999-9999-4999-8999-999999999999', name: 'Wrong', program_id: PROGRAM_ID_1 }],
        error: null,
      },
    };
    assert.deepEqual(await hWrong.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const hExtra = createPortfolioDalHarness();
    hExtra.seedStandardValidRecord();
    hExtra.boundaryOverrides.batches = {
      rawResult: {
        data: [
          { id: BATCH_ID_1, name: 'Batch 1', program_id: PROGRAM_ID_1 },
          { id: BATCH_ID_2, name: 'Batch 2', program_id: PROGRAM_ID_2 },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hExtra.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const hMissing = createPortfolioDalHarness();
    hMissing.seedStandardValidRecord();
    hMissing.boundaryOverrides.batches = { rawResult: { data: [], error: null } };
    assert.deepEqual(await hMissing.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const hDup = createPortfolioDalHarness();
    hDup.seedStandardValidRecord();
    hDup.boundaryOverrides.batches = {
      rawResult: {
        data: [
          { id: BATCH_ID_1, name: 'Batch 1', program_id: PROGRAM_ID_1 },
          { id: BATCH_ID_1, name: 'Batch 1', program_id: PROGRAM_ID_1 },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hDup.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  test('4.14 Programs rawResult matrix: wrong ID, extra ID, missing ID, duplicate ID fails closed with unavailable', async () => {
    const hWrong = createPortfolioDalHarness();
    hWrong.seedStandardValidRecord();
    hWrong.boundaryOverrides.programs = {
      rawResult: {
        data: [{ id: '99999999-9999-4999-8999-999999999999', name: 'Wrong' }],
        error: null,
      },
    };
    assert.deepEqual(await hWrong.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const hExtra = createPortfolioDalHarness();
    hExtra.seedStandardValidRecord();
    hExtra.boundaryOverrides.programs = {
      rawResult: {
        data: [
          { id: PROGRAM_ID_1, name: 'Prog 1' },
          { id: PROGRAM_ID_2, name: 'Prog 2' },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hExtra.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const hMissing = createPortfolioDalHarness();
    hMissing.seedStandardValidRecord();
    hMissing.boundaryOverrides.programs = { rawResult: { data: [], error: null } };
    assert.deepEqual(await hMissing.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

    const hDup = createPortfolioDalHarness();
    hDup.seedStandardValidRecord();
    hDup.boundaryOverrides.programs = {
      rawResult: {
        data: [
          { id: PROGRAM_ID_1, name: 'Prog 1' },
          { id: PROGRAM_ID_1, name: 'Prog 1' },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hDup.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  // RESTORED TARGET CASES FOR REVIEW 2 MUTATION TESTER
  test('4.15 Certificate row with non-valid status (revoked, unknown, null, undefined) fails closed with unavailable', async () => {
    const invalidStatuses = ['revoked', 'unknown', null, undefined];
    for (const status of invalidStatuses) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.boundaryOverrides.certs = {
        rawResult: {
          data: [
            {
              id: CERT_ID_1,
              enrollment_id: ENROLLMENT_ID_1,
              certificate_number: VALID_CERT_NUMBER_1,
              issued_at: VALID_ISSUED_AT_1,
              status,
            },
          ],
          error: null,
        },
      };

      const result = await h.getPublicPortfolio(VALID_USERNAME);
      assert.deepEqual(result, { state: 'unavailable' }, `Expected unavailable for cert status: ${status}`);
      assert.equal(h.queries.length, 5, 'Must short-circuit immediately at certificates query');
    }
  });

  test('4.16 Certificate attached to valid foreign enrollment ID fails closed with unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.certs = {
      rawResult: {
        data: [
          {
            id: CERT_ID_1,
            enrollment_id: '99999999-9999-4999-8999-999999999999', // valid UUID but foreign enrollment
            certificate_number: VALID_CERT_NUMBER_1,
            issued_at: VALID_ISSUED_AT_1,
            status: 'valid',
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.length, 5);
  });

  test('4.17 Certificate row malformed non-UUID IDs and field omission/undefined matrix fails closed with unavailable', async () => {
    // Non-UUID cert ID
    const hBadId = createPortfolioDalHarness();
    hBadId.seedStandardValidRecord();
    hBadId.boundaryOverrides.certs = {
      rawResult: {
        data: [{ id: 'not-a-uuid', enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_1, issued_at: null, status: 'valid' }],
        error: null,
      },
    };
    assert.deepEqual(await hBadId.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hBadId.queries.length, 5);

    // Required fields omission and undefined
    const certFields = ['id', 'enrollment_id', 'certificate_number', 'issued_at', 'status'];
    for (const field of certFields) {
      // Omission
      const hOmit = createPortfolioDalHarness();
      hOmit.seedStandardValidRecord();
      const row1 = { id: CERT_ID_1, enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_1, issued_at: null, status: 'valid' };
      delete row1[field];
      hOmit.boundaryOverrides.certs = { rawResult: { data: [row1], error: null } };
      assert.deepEqual(await hOmit.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(hOmit.queries.length, 5);

      // Undefined
      const hUndef = createPortfolioDalHarness();
      hUndef.seedStandardValidRecord();
      const row2 = { id: CERT_ID_1, enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_1, issued_at: null, status: 'valid', [field]: undefined };
      hUndef.boundaryOverrides.certs = { rawResult: { data: [row2], error: null } };
      assert.deepEqual(await hUndef.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(hUndef.queries.length, 5);
    }
  });

  test('4.18 Certificate unsafe certificate_numbers (blank, control, inner spaces, symbol, over 200, case preservation)', async () => {
    const badCertNums = [
      '',
      '   ',
      'E17/\x00UIUX/0001',
      'E17 UIUX 0001',
      'E17<script>',
      'E17/' + 'A'.repeat(201),
    ];

    for (const num of badCertNums) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.boundaryOverrides.certs = {
        rawResult: {
          data: [{ id: CERT_ID_1, enrollment_id: ENROLLMENT_ID_1, certificate_number: num, issued_at: null, status: 'valid' }],
          error: null,
        },
      };
      assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(h.queries.length, 5);
    }

    // Exact case preservation: mixed case number is preserved identically without lowercasing
    const hCase = createPortfolioDalHarness();
    hCase.seedStandardValidRecord();
    hCase.tables.certificates[0].certificate_number = 'E17/UiUx/Batch-02/2026/0001';
    const resCase = await hCase.getPublicPortfolio(VALID_USERNAME);
    assert.equal(resCase.state, 'found');
    assert.equal(resCase.data.certificates[0].certificateNumber, 'E17/UiUx/Batch-02/2026/0001');
  });

  test('4.19 Hard 101 certificates on single enrollment using normal harness limit(101) fails closed with unavailable', async () => {
    // Normal harness test exercising resCerts.data.length > MAX_PORTFOLIO_RELATIONS_CAP (mutation target!)
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    // 1 valid enrollment, 101 certificates attached to this valid enrollment
    const certs101 = [];
    for (let i = 0; i < 101; i++) {
      const hex = i.toString(16).padStart(12, '0');
      certs101.push({
        id: `11111111-2222-4333-8444-${hex}`,
        enrollment_id: ENROLLMENT_ID_1,
        certificate_number: `E17/TEST/BATCH-01/2026/${i.toString().padStart(4, '0')}`,
        issued_at: VALID_ISSUED_AT_1,
        status: 'valid',
      });
    }
    h.tables.certificates = certs101;

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.length, 5, 'Must short-circuit immediately at query 5 (resCerts cap check)');
    assert.equal(h.queries[4].table, 'certificates');
  });

  test('4.20 Over 101 certificates (>101 via rawResult) fails closed with unavailable at query 5', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    const certs102 = [];
    for (let i = 0; i < 102; i++) {
      const hex = i.toString(16).padStart(12, '0');
      certs102.push({
        id: `11111111-2222-4333-8444-${hex}`,
        enrollment_id: ENROLLMENT_ID_1,
        certificate_number: `E17/TEST/2026/${i}`,
        issued_at: VALID_ISSUED_AT_1,
        status: 'valid',
      });
    }
    h.boundaryOverrides.certs = { rawResult: { data: certs102, error: null } };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(h.queries.length, 5);
  });

  test('4.21 Enrollment non-UUID batch_id, batch_id: null, and required field omission/undefined matrix fails closed', async () => {
    // non-UUID batch_id
    const hBadBatch = createPortfolioDalHarness();
    hBadBatch.seedStandardValidRecord();
    hBadBatch.boundaryOverrides.enrollments = {
      rawResult: { data: [{ id: ENROLLMENT_ID_1, user_id: USER_ID, batch_id: 'not-a-uuid' }], error: null },
    };
    assert.deepEqual(await hBadBatch.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hBadBatch.queries.length, 4);

    // batch_id null
    const hNullBatch = createPortfolioDalHarness();
    hNullBatch.seedStandardValidRecord();
    hNullBatch.boundaryOverrides.enrollments = {
      rawResult: { data: [{ id: ENROLLMENT_ID_1, user_id: USER_ID, batch_id: null }], error: null },
    };
    assert.deepEqual(await hNullBatch.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hNullBatch.queries.length, 4);

    // Omission and undefined for id, user_id, batch_id
    for (const field of ['id', 'user_id', 'batch_id']) {
      const hOmit = createPortfolioDalHarness();
      hOmit.seedStandardValidRecord();
      const r1 = { id: ENROLLMENT_ID_1, user_id: USER_ID, batch_id: BATCH_ID_1 };
      delete r1[field];
      hOmit.boundaryOverrides.enrollments = { rawResult: { data: [r1], error: null } };
      assert.deepEqual(await hOmit.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(hOmit.queries.length, 4);

      const hUndef = createPortfolioDalHarness();
      hUndef.seedStandardValidRecord();
      const r2 = { id: ENROLLMENT_ID_1, user_id: USER_ID, batch_id: BATCH_ID_1, [field]: undefined };
      hUndef.boundaryOverrides.enrollments = { rawResult: { data: [r2], error: null } };
      assert.deepEqual(await hUndef.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(hUndef.queries.length, 4);
    }
  });

  test('4.22 Profile full_name, tagline, and bio boundary matrix (blank, control, oversize, undefined, missing) fails closed', async () => {
    // full_name blank, control, oversize, undefined, missing
    const badNames = ['', '   ', 'Rina\x00Wijaya', 'A'.repeat(201), undefined];
    for (const val of badNames) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.boundaryOverrides.profile = {
        rawResult: {
          data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: true, full_name: val, tagline: null, bio: null }],
          error: null,
        },
      };
      assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(h.queries.length, 3);
    }

    // full_name missing property
    const hMissingName = createPortfolioDalHarness();
    hMissingName.seedStandardValidRecord();
    hMissingName.boundaryOverrides.profile = {
      rawResult: {
        data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: true, tagline: null, bio: null }],
        error: null,
      },
    };
    assert.deepEqual(await hMissingName.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hMissingName.queries.length, 3);

    // tagline control, oversize, missing
    const badTaglines = ['UI\x1fDesigner', 'T'.repeat(301)];
    for (const val of badTaglines) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.boundaryOverrides.profile = {
        rawResult: {
          data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: true, full_name: 'Valid Name', tagline: val, bio: null }],
          error: null,
        },
      };
      assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(h.queries.length, 3);
    }

    // bio control, oversize, missing
    const badBios = ['Bio with \x00 null', 'B'.repeat(5001)];
    for (const val of badBios) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.boundaryOverrides.profile = {
        rawResult: {
          data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: true, full_name: 'Valid Name', tagline: null, bio: val }],
          error: null,
        },
      };
      assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(h.queries.length, 3);
    }
  });

  test('4.22b Omitted nullable profile fields are malformed, not null defaults', async () => {
    for (const field of ['tagline', 'bio']) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      const row = { ...h.tables.users[0] };
      delete row[field];
      h.boundaryOverrides.profile = { rawResult: { data: [row], error: null } };
      assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' }, field);
      assert.equal(h.queries.length, 3);
    }
  });

  test('4.23 Two enrollments with only one cert: assert batches query filters ONLY cert-bearing batch and excludes unused batch', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    // User has 2 enrollments: Enrollment 1 (Batch 1, has cert) and Enrollment 2 (Batch 2, NO cert)
    h.tables.enrollments = [
      { id: ENROLLMENT_ID_1, user_id: USER_ID, batch_id: BATCH_ID_1 },
      { id: ENROLLMENT_ID_2, user_id: USER_ID, batch_id: BATCH_ID_2 },
    ];
    // Batches table contains both batches, but batches query must ONLY request Batch 1
    h.tables.batches = [
      { id: BATCH_ID_1, name: 'Batch 1 — Cert-bearing', program_id: PROGRAM_ID_1 },
      { id: BATCH_ID_2, name: 'Batch 2 — Unused', program_id: PROGRAM_ID_2 },
    ];

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');
    assert.equal(result.data.certificates.length, 1);

    const batchQuery = h.queries.find((q) => q.table === 'batches');
    assert.ok(batchQuery, 'Batches query must be executed');
    const inFilter = batchQuery.filters.find((f) => f[0] === 'in' && f[1] === 'id');
    assert.deepEqual(inFilter[2], [BATCH_ID_1], 'Batches filter must contain ONLY Batch 1');
    assert.equal(inFilter[2].includes(BATCH_ID_2), false, 'Batches filter must NOT contain unused Batch 2');
  });

  test('4.24 Batches and Programs expected cardinality 2 with SAME COUNT: duplicate ID and foreign ID fails closed', async () => {
    // Setup a harness where user has 2 certs referencing BATCH_ID_1 and BATCH_ID_2
    function create2CertHarness() {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.tables.enrollments = [
        { id: ENROLLMENT_ID_1, user_id: USER_ID, batch_id: BATCH_ID_1 },
        { id: ENROLLMENT_ID_2, user_id: USER_ID, batch_id: BATCH_ID_2 },
      ];
      h.tables.certificates = [
        { id: CERT_ID_1, enrollment_id: ENROLLMENT_ID_1, certificate_number: VALID_CERT_NUMBER_1, issued_at: null, status: 'valid' },
        { id: CERT_ID_2, enrollment_id: ENROLLMENT_ID_2, certificate_number: VALID_CERT_NUMBER_2, issued_at: null, status: 'valid' },
      ];
      h.tables.batches = [
        { id: BATCH_ID_1, name: 'Batch 1', program_id: PROGRAM_ID_1 },
        { id: BATCH_ID_2, name: 'Batch 2', program_id: PROGRAM_ID_2 },
      ];
      h.tables.programs = [
        { id: PROGRAM_ID_1, name: 'Prog 1' },
        { id: PROGRAM_ID_2, name: 'Prog 2' },
      ];
      return h;
    }

    // 1. Batches: duplicate BATCH_ID_1 (2 rows returned, same count, but duplicate ID)
    const hBatchDup = create2CertHarness();
    hBatchDup.boundaryOverrides.batches = {
      rawResult: {
        data: [
          { id: BATCH_ID_1, name: 'Batch 1', program_id: PROGRAM_ID_1 },
          { id: BATCH_ID_1, name: 'Batch 1', program_id: PROGRAM_ID_1 },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hBatchDup.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hBatchDup.queries.length, 6);

    // 2. Batches: foreign batch ID replacing BATCH_ID_2 (2 rows returned, same count, but foreign ID)
    const hBatchForeign = create2CertHarness();
    hBatchForeign.boundaryOverrides.batches = {
      rawResult: {
        data: [
          { id: BATCH_ID_1, name: 'Batch 1', program_id: PROGRAM_ID_1 },
          { id: '99999999-9999-4999-8999-999999999999', name: 'Foreign Batch', program_id: PROGRAM_ID_2 },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hBatchForeign.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hBatchForeign.queries.length, 6);

    // 3. Programs: duplicate PROGRAM_ID_1 (2 rows returned, same count)
    const hProgDup = create2CertHarness();
    hProgDup.boundaryOverrides.programs = {
      rawResult: {
        data: [
          { id: PROGRAM_ID_1, name: 'Prog 1' },
          { id: PROGRAM_ID_1, name: 'Prog 1' },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hProgDup.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hProgDup.queries.length, 7);

    // 4. Programs: foreign program ID replacing PROGRAM_ID_2 (2 rows returned, same count)
    const hProgForeign = create2CertHarness();
    hProgForeign.boundaryOverrides.programs = {
      rawResult: {
        data: [
          { id: PROGRAM_ID_1, name: 'Prog 1' },
          { id: '99999999-9999-4999-8999-999999999999', name: 'Foreign Prog' },
        ],
        error: null,
      },
    };
    assert.deepEqual(await hProgForeign.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hProgForeign.queries.length, 7);
  });

  test('4.25 Batches and Programs malformed names (blank, controls), non-UUID program_id, missing properties fails closed', async () => {
    // Batch blank / control / non-UUID program_id / missing
    const badBatches = [
      { id: BATCH_ID_1, name: '', program_id: PROGRAM_ID_1 },
      { id: BATCH_ID_1, name: '   ', program_id: PROGRAM_ID_1 },
      { id: BATCH_ID_1, name: 'Batch\x00Name', program_id: PROGRAM_ID_1 },
      { id: BATCH_ID_1, name: 'Batch Name', program_id: 'not-a-uuid' },
      { id: BATCH_ID_1, name: 'Batch Name' }, // missing program_id
      { id: BATCH_ID_1, program_id: PROGRAM_ID_1 }, // missing name
    ];
    for (const b of badBatches) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.boundaryOverrides.batches = { rawResult: { data: [b], error: null } };
      assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(h.queries.length, 6);
    }

    // Program blank / control / missing name
    const badProgs = [
      { id: PROGRAM_ID_1, name: '' },
      { id: PROGRAM_ID_1, name: '   ' },
      { id: PROGRAM_ID_1, name: 'Prog\x1fName' },
      { id: PROGRAM_ID_1 }, // missing name
    ];
    for (const p of badProgs) {
      const h = createPortfolioDalHarness();
      h.seedStandardValidRecord();
      h.boundaryOverrides.programs = { rawResult: { data: [p], error: null } };
      assert.deepEqual(await h.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
      assert.equal(h.queries.length, 7);
    }
  });
});

// ============================================================================
// SUITE 5: Injection Matrix across All 9 Query Boundaries (81 Tests)
// ============================================================================
describe('SUITE 5: Injection Matrix across All 9 Query Boundaries', () => {
  const boundaries = [
    'user_initial',
    'consent_initial',
    'profile',
    'enrollments',
    'certs',
    'batches',
    'programs',
    'final_user',
    'final_consent',
  ];

  const anomalies = [
    { name: 'error + valid data', getPayload: (b) => ({ data: getBoundaryValidRow(b), error: { message: 'db error' } }) },
    { name: 'thrown query', throws: true },
    { name: 'marker missing', getPayload: (b) => ({ data: getBoundaryValidRow(b) }) },
    { name: 'marker undefined', getPayload: (b) => ({ data: getBoundaryValidRow(b), error: undefined }) },
    { name: 'marker false', getPayload: (b) => ({ data: getBoundaryValidRow(b), error: false }) },
    { name: 'marker empty string', getPayload: (b) => ({ data: getBoundaryValidRow(b), error: '' }) },
    { name: 'non-array data string', getPayload: () => ({ data: 'not-an-array', error: null }) },
    { name: 'non-array data null', getPayload: () => ({ data: null, error: null }) },
  ];

  for (let i = 0; i < boundaries.length; i++) {
    const b = boundaries[i];
    const expectedQueriesCount = i + 1;

    for (const a of anomalies) {
      test(`5.Matrix: boundary [${b}] with anomaly [${a.name}] fails closed and short-circuits`, async () => {
        const h = createPortfolioDalHarness();
        h.seedStandardValidRecord();

        if (a.throws) {
          h.boundaryOverrides[b] = { throws: true };
        } else {
          h.boundaryOverrides[b] = { rawResult: a.getPayload(b) };
        }

        const result = await h.getPublicPortfolio(VALID_USERNAME);
        assert.deepEqual(result, { state: 'unavailable' });
        assert.equal(
          h.queries.length,
          expectedQueriesCount,
          `Execution must stop immediately at boundary ${b} (expected ${expectedQueriesCount} queries, got ${h.queries.length})`
        );
      });
    }

    test(`5.Matrix: boundary [${b}] duplicate coherent rows (2 and 3 rows) fails closed with unavailable`, async () => {
      const h2 = createPortfolioDalHarness();
      h2.seedStandardValidRecord();
      const validRow = getBoundaryValidRow(b)[0];
      h2.boundaryOverrides[b] = { rawResult: { data: [validRow, validRow], error: null } };
      assert.deepEqual(await h2.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });

      const h3 = createPortfolioDalHarness();
      h3.seedStandardValidRecord();
      h3.boundaryOverrides[b] = { rawResult: { data: [validRow, validRow, validRow], error: null } };
      assert.deepEqual(await h3.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    });
  }
});

// ============================================================================
// SUITE 6: Final Recheck Gate & Multi-query Race Mitigations
// ============================================================================
describe('SUITE 6: Final Recheck Gate & Multi-query Race Mitigations', () => {
  test('6.1 Delayed consent_initial proves subsequent profile and sensitive queries wait and gating depends on resolution', async () => {
    // 1. Positive resolution path
    let resolvePositive;
    const promisePositive = new Promise((res) => { resolvePositive = res; });
    const hPos = createPortfolioDalHarness();
    hPos.seedStandardValidRecord();
    hPos.boundaryOverrides.consent_initial = { delay: promisePositive };

    const pPos = hPos.getPublicPortfolio(VALID_USERNAME);
    await new Promise((r) => setTimeout(r, 15));
    // Verify reached boundary count = 2 (user_initial, consent_initial) and NO profile query yet
    assert.equal(hPos.tableCallCounts.users, 1);
    assert.equal(hPos.tableCallCounts.portfolio_publication_consents, 1);
    assert.equal(hPos.queries.length, 2);
    assert.equal(hPos.queries.filter((q) => q.fields.includes('full_name')).length, 0);

    resolvePositive();
    const resPos = await pPos;
    assert.equal(resPos.state, 'found');

    // 2. Negative resolution path (resolves to withdrawn consent -> stops and returns not_found)
    let resolveNegative;
    const promiseNegative = new Promise((res) => { resolveNegative = res; });
    const hNeg = createPortfolioDalHarness();
    hNeg.seedStandardValidRecord();
    hNeg.boundaryOverrides.consent_initial = {
      delay: promiseNegative,
      rawResult: {
        data: [{ user_id: USER_ID, owner_opt_in: false, consented_at: VALID_CONSENTED_AT, withdrawn_at: VALID_CONSENTED_AT, consent_version: 'portfolio-public-v1' }],
        error: null,
      },
    };

    const pNeg = hNeg.getPublicPortfolio(VALID_USERNAME);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(hNeg.queries.length, 2);
    resolveNegative();
    const resNeg = await pNeg;
    assert.deepEqual(resNeg, { state: 'not_found' });
    assert.equal(hNeg.queries.length, 2, 'No profile or relations queries executed after negative consent resolution');

    // 3. Error resolution path (resolves to db error -> stops and returns unavailable)
    let resolveError;
    const promiseError = new Promise((res) => { resolveError = res; });
    const hErr = createPortfolioDalHarness();
    hErr.seedStandardValidRecord();
    hErr.boundaryOverrides.consent_initial = {
      delay: promiseError,
      rawResult: { data: null, error: { message: 'db timeout' } },
    };

    const pErr = hErr.getPublicPortfolio(VALID_USERNAME);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(hErr.queries.length, 2, 'Error response must actually be pending at initial consent');
    resolveError();
    const resErr = await pErr;
    assert.deepEqual(resErr, { state: 'unavailable' });
    assert.equal(hErr.queries.length, 2);
  });

  test('6.2 Delayed final_consent proves DAL does not return found before final consent resolves and depends on resolution', async () => {
    // 1. Positive resolution path
    let resolvePositive;
    const promisePositive = new Promise((res) => { resolvePositive = res; });
    const hPos = createPortfolioDalHarness();
    hPos.seedStandardValidRecord();
    hPos.boundaryOverrides.final_consent = { delay: promisePositive };

    let isResolved = false;
    const pPos = hPos.getPublicPortfolio(VALID_USERNAME).then((r) => {
      isResolved = true;
      return r;
    });

    await new Promise((r) => setTimeout(r, 15));
    assert.equal(isResolved, false);
    assert.equal(hPos.queries.length, 9);

    resolvePositive();
    const resPos = await pPos;
    assert.equal(resPos.state, 'found');

    // 2. Negative resolution path (consent withdrawn at final gate -> returns not_found)
    let resolveNegative;
    const promiseNegative = new Promise((res) => { resolveNegative = res; });
    const hNeg = createPortfolioDalHarness();
    hNeg.seedStandardValidRecord();
    hNeg.boundaryOverrides.final_consent = {
      delay: promiseNegative,
      rawResult: {
        data: [{ user_id: USER_ID, owner_opt_in: false, consented_at: VALID_CONSENTED_AT, withdrawn_at: VALID_CONSENTED_AT, consent_version: 'portfolio-public-v1' }],
        error: null,
      },
    };

    let negativeSettled = false;
    const pNeg = hNeg.getPublicPortfolio(VALID_USERNAME).then((result) => {
      negativeSettled = true;
      return result;
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(hNeg.queries.length, 9, 'Withdrawal response must actually be pending at final consent');
    assert.equal(negativeSettled, false);
    resolveNegative();
    const resNeg = await pNeg;
    assert.deepEqual(resNeg, { state: 'not_found' });

    let resolveError;
    const promiseError = new Promise((res) => { resolveError = res; });
    const hErr = createPortfolioDalHarness();
    hErr.seedStandardValidRecord();
    hErr.boundaryOverrides.final_consent = {
      delay: promiseError,
      rawResult: { data: getBoundaryValidRow('final_consent'), error: { message: 'db timeout' } },
    };
    let errorSettled = false;
    const pErr = hErr.getPublicPortfolio(VALID_USERNAME).then((result) => {
      errorSettled = true;
      return result;
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(hErr.queries.length, 9, 'Error response must actually be pending at final consent');
    assert.equal(errorSettled, false);
    resolveError();
    assert.deepEqual(await pErr, { state: 'unavailable' });
  });

  test('6.3 Final user recheck: portfolio_status toggled to false yields not_found, undefined yields unavailable', async () => {
    const hFalse = createPortfolioDalHarness();
    hFalse.seedStandardValidRecord();
    hFalse.boundaryOverrides.final_user = {
      rawResult: {
        data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: false }],
        error: null,
      },
    };
    assert.deepEqual(await hFalse.getPublicPortfolio(VALID_USERNAME), { state: 'not_found' });

    const hUndef = createPortfolioDalHarness();
    hUndef.seedStandardValidRecord();
    hUndef.boundaryOverrides.final_user = {
      rawResult: {
        data: [{ id: USER_ID, username: VALID_USERNAME, portfolio_status: undefined }],
        error: null,
      },
    };
    assert.deepEqual(await hUndef.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
  });

  test('6.4 Final consent recheck: consent withdrawn yields not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.final_consent = {
      rawResult: {
        data: [
          {
            user_id: USER_ID,
            owner_opt_in: false,
            consented_at: VALID_CONSENTED_AT,
            withdrawn_at: '2026-08-05T00:00:00.000Z',
            consent_version: 'portfolio-public-v1',
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
  });

  test('6.5 Final consent recheck: never-consented with valid withdrawn_at yields not_found', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.final_consent = {
      rawResult: {
        data: [
          {
            user_id: USER_ID,
            owner_opt_in: false,
            consented_at: null,
            withdrawn_at: VALID_CONSENTED_AT,
            consent_version: null,
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'not_found' });
  });

  test('6.6 Final consent recheck: consent user_id mismatch yields unavailable', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.boundaryOverrides.final_consent = {
      rawResult: {
        data: [
          {
            user_id: '99999999-9999-4999-8999-999999999999',
            owner_opt_in: true,
            consented_at: VALID_CONSENTED_AT,
            withdrawn_at: null,
            consent_version: 'portfolio-public-v1',
          },
        ],
        error: null,
      },
    };

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.deepEqual(result, { state: 'unavailable' });
  });

  // RESTORED FINAL GATE COVERAGE
  test('6.7 Final gate restored cases: final missing consent private (not_found), final missing user private (not_found), final wrong user ID/username unavailable', async () => {
    // 1. final missing consent -> not_found
    const hMissingConsent = createPortfolioDalHarness();
    hMissingConsent.seedStandardValidRecord();
    hMissingConsent.boundaryOverrides.final_consent = { rawResult: { data: [], error: null } };
    assert.deepEqual(await hMissingConsent.getPublicPortfolio(VALID_USERNAME), { state: 'not_found' });
    assert.equal(hMissingConsent.queries.length, 9);

    // 2. final missing user -> not_found
    const hMissingUser = createPortfolioDalHarness();
    hMissingUser.seedStandardValidRecord();
    hMissingUser.boundaryOverrides.final_user = { rawResult: { data: [], error: null } };
    assert.deepEqual(await hMissingUser.getPublicPortfolio(VALID_USERNAME), { state: 'not_found' });
    assert.equal(hMissingUser.queries.length, 8);

    // 3. final user wrong ID -> unavailable
    const hWrongUserId = createPortfolioDalHarness();
    hWrongUserId.seedStandardValidRecord();
    hWrongUserId.boundaryOverrides.final_user = {
      rawResult: {
        data: [{ id: '99999999-9999-4999-8999-999999999999', username: VALID_USERNAME, portfolio_status: true }],
        error: null,
      },
    };
    assert.deepEqual(await hWrongUserId.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hWrongUserId.queries.length, 8);

    // 4. final user wrong username -> unavailable
    const hWrongUserName = createPortfolioDalHarness();
    hWrongUserName.seedStandardValidRecord();
    hWrongUserName.boundaryOverrides.final_user = {
      rawResult: {
        data: [{ id: USER_ID, username: 'wrong-username', portfolio_status: true }],
        error: null,
      },
    };
    assert.deepEqual(await hWrongUserName.getPublicPortfolio(VALID_USERNAME), { state: 'unavailable' });
    assert.equal(hWrongUserName.queries.length, 8);
  });
});

// ============================================================================
// SUITE 7: Minimal DTO Strictness & Exact 9-Query Sequence Verification
// ============================================================================
describe('SUITE 7: Minimal DTO Strictness & Exact 9-Query Sequence Verification', () => {
  test('7.1 Exact query sequence, projections, filters, and limits across ALL 9 queries', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');

    assert.equal(h.queries.length, 9, 'Standard lookup must execute exactly 9 queries');

    // Query 1: user_initial
    assert.equal(h.queries[0].table, 'users');
    assert.equal(h.queries[0].fields, 'id, username, portfolio_status');
    assert.deepEqual(h.queries[0].filters, [['eq', 'username', VALID_USERNAME]]);
    assert.equal(h.queries[0].limitVal, 2);

    // Query 2: consent_initial
    assert.equal(h.queries[1].table, 'portfolio_publication_consents');
    assert.equal(h.queries[1].fields, 'user_id, owner_opt_in, consented_at, withdrawn_at, consent_version');
    assert.deepEqual(h.queries[1].filters, [['eq', 'user_id', USER_ID]]);
    assert.equal(h.queries[1].limitVal, 2);

    // Query 3: profile
    assert.equal(h.queries[2].table, 'users');
    assert.equal(h.queries[2].fields, 'id, username, portfolio_status, full_name, tagline, bio');
    assert.deepEqual(h.queries[2].filters, [['eq', 'id', USER_ID]]);
    assert.equal(h.queries[2].limitVal, 2);

    // Query 4: enrollments
    assert.equal(h.queries[3].table, 'enrollments');
    assert.equal(h.queries[3].fields, 'id, user_id, batch_id');
    assert.deepEqual(h.queries[3].filters, [['eq', 'user_id', USER_ID]]);
    assert.equal(h.queries[3].limitVal, 101);

    // Query 5: certificates
    assert.equal(h.queries[4].table, 'certificates');
    assert.equal(h.queries[4].fields, 'id, enrollment_id, certificate_number, issued_at, status');
    assert.deepEqual(h.queries[4].filters, [
      ['in', 'enrollment_id', [ENROLLMENT_ID_1]],
      ['eq', 'status', 'valid'],
    ]);
    assert.equal(h.queries[4].limitVal, 101);

    // Query 6: batches
    assert.equal(h.queries[5].table, 'batches');
    assert.equal(h.queries[5].fields, 'id, name, program_id');
    assert.deepEqual(h.queries[5].filters, [['in', 'id', [BATCH_ID_1]]]);
    assert.equal(h.queries[5].limitVal, 101);

    // Query 7: programs
    assert.equal(h.queries[6].table, 'programs');
    assert.equal(h.queries[6].fields, 'id, name');
    assert.deepEqual(h.queries[6].filters, [['in', 'id', [PROGRAM_ID_1]]]);
    assert.equal(h.queries[6].limitVal, 101);

    // Query 8: final_user
    assert.equal(h.queries[7].table, 'users');
    assert.equal(h.queries[7].fields, 'id, username, portfolio_status');
    assert.deepEqual(h.queries[7].filters, [['eq', 'username', VALID_USERNAME]]);
    assert.equal(h.queries[7].limitVal, 2);

    // Query 9: final_consent
    assert.equal(h.queries[8].table, 'portfolio_publication_consents');
    assert.equal(h.queries[8].fields, 'user_id, owner_opt_in, consented_at, withdrawn_at, consent_version');
    assert.deepEqual(h.queries[8].filters, [['eq', 'user_id', USER_ID]]);
    assert.equal(h.queries[8].limitVal, 2);
  });

  test('7.2 Returned PublicPortfolioDTO contains EXACTLY approved 4 keys and zero private sentinels', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.users[0].email = 'private@e17.com';
    h.tables.users[0].phone = '+628123456789';
    h.tables.users[0].domicile = 'Jakarta';
    h.tables.users[0].birth_date = '2000-01-01';
    h.tables.users[0].role = 'admin';
    h.tables.users[0].avatar_url = 'https://secret.com/avatar.jpg';

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');

    const keys = Object.keys(result.data).sort();
    assert.deepEqual(keys, ['bio', 'certificates', 'fullName', 'tagline']);

    assert.equal('id' in result.data, false);
    assert.equal('user_id' in result.data, false);
    assert.equal('email' in result.data, false);
    assert.equal('phone' in result.data, false);
    assert.equal('domicile' in result.data, false);
    assert.equal('birth_date' in result.data, false);
    assert.equal('role' in result.data, false);
    assert.equal('avatar_url' in result.data, false);
    assert.equal('portfolio_status' in result.data, false);
    assert.equal('username' in result.data, false);
  });

  test('7.3 Each certificate DTO contains EXACTLY approved 5 keys and zero private sentinels', async () => {
    const h = createPortfolioDalHarness();
    h.seedStandardValidRecord();
    h.tables.certificates[0].verification_code = 'SECRET-CODE';
    h.tables.certificates[0].pdf_url = 'https://secret.com/cert.pdf';
    h.tables.certificates[0].manual_image_url = 'https://secret.com/img.jpg';
    h.tables.certificates[0].final_score = 99;
    h.tables.certificates[0].revoked_reason = 'private reason';

    const result = await h.getPublicPortfolio(VALID_USERNAME);
    assert.equal(result.state, 'found');
    assert.equal(result.data.certificates.length, 1);

    const cert = result.data.certificates[0];
    const certKeys = Object.keys(cert).sort();
    assert.deepEqual(certKeys, ['batchName', 'certificateNumber', 'issuedAt', 'programName', 'status']);

    assert.equal('id' in cert, false);
    assert.equal('enrollment_id' in cert, false);
    assert.equal('verification_code' in cert, false);
    assert.equal('pdf_url' in cert, false);
    assert.equal('manual_image_url' in cert, false);
    assert.equal('final_score' in cert, false);
    assert.equal('revoked_reason' in cert, false);
    assert.equal(cert.status, 'valid');
  });
});

// ============================================================================
// SUITE 8: PublicPortfolioPage Server Component Rendering & Security Guarantees
// ============================================================================
describe('SUITE 8: PublicPortfolioPage Server Component Rendering & Security Guarantees', () => {
  function jsx(type, props) {
    return { type, props };
  }

  function expandTree(node) {
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      try {
        const evaluated = node.type(node.props);
        return expandTree(evaluated);
      } catch {
        return node;
      }
    }
    if (Array.isArray(node)) return node.map(expandTree);
    if (node.props?.children) {
      const nextChildren = Array.isArray(node.props.children)
        ? node.props.children.map(expandTree)
        : expandTree(node.props.children);
      return { ...node, props: { ...node.props, children: nextChildren } };
    }
    return node;
  }

  function collectText(node) {
    if (Array.isArray(node)) return node.map(collectText).join(' ');
    if (node && typeof node === 'object') {
      return collectText(node.props?.children);
    }
    return node == null || typeof node === 'boolean' ? '' : String(node);
  }

  function findLinks(node) {
    const links = [];
    function walk(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.type === 'a' && n.props?.href) {
        links.push(n.props);
      }
      if (n.props?.children) walk(n.props.children);
    }
    walk(node);
    return links;
  }

  function createPageTestHarness(dalResult, options = {}) {
    let connectionInvoked = false;
    let dalInvoked = false;
    let connectionBeforeDal = false;

    const mockDal = {
      getPublicPortfolio: async (u) => {
        dalInvoked = true;
        if (connectionInvoked) connectionBeforeDal = true;
        return typeof dalResult === 'function' ? dalResult(u) : dalResult;
      },
    };

    const pureCertMod = loadModule('src/lib/public-certificate.ts', () => {});
    const purePortfolioMod = loadModule('src/lib/public-portfolio.ts', (dep) => {
      if (dep === './public-certificate') return pureCertMod;
      return {};
    });

    const pageMod = loadModule('src/app/[locale]/(marketing)/portfolio/[username]/page.tsx', (dep) => {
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
      if (dep === '@/lib/public-portfolio.server') return mockDal;
      if (dep === '@/lib/public-certificate') return pureCertMod;
      if (dep === '@/lib/public-portfolio') return purePortfolioMod;
      if (dep === 'next-intl/server') return { getTranslations: async ({ locale, namespace }) => require('./intl-test-messages.cjs').createTranslator(locale, namespace) };
      return {};
    });

    return {
      run: async (username, locale = 'id') => {
        const element = await pageMod.default({ params: Promise.resolve({ locale, username }) });
        const expanded = expandTree(element);
        const text = collectText(expanded);
        const links = findLinks(expanded);
        return {
          element,
          expanded,
          text,
          links,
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

  test('8.1 Awaits connection() strictly BEFORE invoking DAL via deferred promise', async () => {
    let deferredResolve;
    const deferredConnection = {
      promise: new Promise((res) => {
        deferredResolve = res;
      }),
    };

    const pageRunner = createPageTestHarness({ state: 'not_found' }, { deferredConnection });
    const pagePromise = pageRunner.run(VALID_USERNAME);

    await new Promise((r) => setTimeout(r, 10));

    assert.equal(pageRunner.isConnectionInvoked(), true, 'connection() must be invoked');
    assert.equal(pageRunner.isDalInvoked(), false, 'DAL must NOT be invoked while connection is pending');

    deferredResolve();
    const result = await pagePromise;

    assert.equal(result.dalInvoked(), true);
    assert.equal(result.connectionBeforeDal(), true);
  });

  test('8.2 not_found state renders generic message without echoing username or leaking reasons', async () => {
    const pageRunner = createPageTestHarness({ state: 'not_found' });
    const result = await pageRunner.run('suspicious-user');

    assert.ok(result.text.includes('Profil Tidak Ditemukan'));
    assert.ok(result.text.includes('Portofolio yang Anda cari tidak tersedia atau berstatus privat.'));
    assert.equal(result.text.includes('suspicious-user'), false, 'Username must NOT be echoed in UI');
    assert.equal(result.text.includes('ditangguhkan'), false, 'Suspension must NOT be disclosed');
    assert.equal(result.text.includes('suspended'), false);
  });

  test('8.3 unavailable state renders generic message without echoing username or DB errors', async () => {
    const pageRunner = createPageTestHarness({ state: 'unavailable' });
    const result = await pageRunner.run('rina-wijaya');

    assert.ok(result.text.includes('Layanan Tidak Tersedia'));
    assert.ok(result.text.includes('Terjadi kendala saat memuat portofolio.'));
    assert.equal(result.text.includes('rina-wijaya'), false);
    assert.equal(result.text.includes('error'), false);
  });

  test('8.4 found state renders minimal DTO, asserts bio element class whitespace-pre-wrap, malicious HTML treated as plain text', async () => {
    const maliciousBio = '<script>alert("xss")</script><b>Multiline</b>\nSecond Line';
    const maliciousName = '<img src=x onerror=alert(1)> Rina';
    const pageRunner = createPageTestHarness({
      state: 'found',
      data: {
        fullName: maliciousName,
        tagline: 'UI/UX Designer',
        bio: maliciousBio,
        certificates: [
          {
            certificateNumber: 'E17/UIUX/BATCH-02/VIII/2026/0001',
            programName: 'UI/UX Design Masterclass',
            batchName: 'Batch 2 — 2026',
            issuedAt: '2026-08-15T12:00:00.000Z',
            status: 'valid',
          },
        ],
      },
    });

    const result = await pageRunner.run(VALID_USERNAME);

    assert.ok(result.text.includes('Rina'));
    assert.ok(result.text.includes('UI/UX Designer'));
    assert.ok(result.text.includes('UI/UX Design Masterclass'));
    assert.ok(result.text.includes('Batch 2 — 2026'));
    assert.ok(result.text.includes('Status tercatat: Valid'));

    let foundBioElement = false;
    function checkBioNode(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(checkBioNode);
      if (typeof n.props?.className === 'string' && n.props.className.includes('whitespace-pre-wrap')) {
        foundBioElement = true;
        assert.equal(typeof n.props.children, 'string', 'Bio content must be rendered as raw plain string');
        assert.equal(n.props.children, maliciousBio);
      }
      if (n.props?.children) checkBioNode(n.props.children);
    }
    checkBioNode(result.expanded);
    assert.equal(foundBioElement, true, 'Bio element with whitespace-pre-wrap must be present in tree');

    function checkSafe(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(checkSafe);
      assert.equal('dangerouslySetInnerHTML' in (n.props || {}), false);
      if (n.props?.children) checkSafe(n.props.children);
    }
    checkSafe(result.expanded);
  });

  test('8.5 Certificate verification link: encodes slashes via encodeURIComponent, prefetch={false}, neutral label', async () => {
    const certNum = 'E17/UIUX/BATCH-02/VIII/2026/0001';
    const pageRunner = createPageTestHarness({
      state: 'found',
      data: {
        fullName: 'Rina Wijaya',
        tagline: null,
        bio: null,
        certificates: [
          {
            certificateNumber: certNum,
            programName: 'UI/UX Design Masterclass',
            batchName: 'Batch 2 — 2026',
            issuedAt: '2026-08-15T12:00:00.000Z',
            status: 'valid',
          },
        ],
      },
    });

    const result = await pageRunner.run(VALID_USERNAME);
    const verifyLink = result.links.find((l) => l.href.startsWith('/verify/'));
    assert.ok(verifyLink, 'Verify link must exist');
    assert.equal(verifyLink.href, `/verify/${encodeURIComponent(certNum)}`);
    assert.equal(verifyLink.prefetch, false);
    assert.ok(result.text.includes('Lihat status sertifikat'));
  });

  test('8.6 Empty certificates list renders neutral message without synthetic achievements', async () => {
    const pageRunner = createPageTestHarness({
      state: 'found',
      data: {
        fullName: 'Rina Wijaya',
        tagline: null,
        bio: null,
        certificates: [],
      },
    });

    const result = await pageRunner.run(VALID_USERNAME);
    assert.ok(result.text.includes('Belum ada sertifikat valid yang tercatat'));
    assert.equal(result.text.includes('Pencapaian'), false);
  });

  test('8.7 Homepage navigation links to neutral / or /en based on locale, no /login deadlink', async () => {
    const pageRunner = createPageTestHarness({ state: 'not_found' });

    const resId = await pageRunner.run('some-user', 'id');
    const homeLinkId = resId.links.find((l) => l.href === '/');
    assert.ok(homeLinkId, 'ID locale must link to /');

    const resEn = await pageRunner.run('some-user', 'en');
    const homeLinkEn = resEn.links.find((l) => l.href === '/en');
    assert.ok(homeLinkEn, 'EN locale must link to /en');

    assert.equal(resId.links.some((l) => l.href === '/login'), false);
    assert.equal(resEn.links.some((l) => l.href === '/login'), false);
  });

  test('8.8 Layout clearance: outer wrapper has pt-28 pb-16 px-4 across found, not_found, unavailable states without duplicate topbar', async () => {
    const runnerNotFound = createPageTestHarness({ state: 'not_found' });
    const resNotFound = await runnerNotFound.run(VALID_USERNAME);
    assert.ok(resNotFound.expanded.props.className.includes('pt-28'));
    assert.ok(resNotFound.expanded.props.className.includes('pb-16'));
    assert.ok(resNotFound.expanded.props.className.includes('px-4'));

    const runnerUnavailable = createPageTestHarness({ state: 'unavailable' });
    const resUnavailable = await runnerUnavailable.run(VALID_USERNAME);
    assert.ok(resUnavailable.expanded.props.className.includes('pt-28'));
    assert.ok(resUnavailable.expanded.props.className.includes('pb-16'));
    assert.ok(resUnavailable.expanded.props.className.includes('px-4'));

    const runnerFound = createPageTestHarness({
      state: 'found',
      data: {
        fullName: 'Rina Wijaya',
        tagline: null,
        bio: null,
        certificates: [],
      },
    });
    const resFound = await runnerFound.run(VALID_USERNAME);
    assert.ok(resFound.expanded.props.className.includes('pt-28'));
    assert.ok(resFound.expanded.props.className.includes('pb-16'));
    assert.ok(resFound.expanded.props.className.includes('px-4'));

    let foundHeaderElement = false;
    function checkHeader(n) {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(checkHeader);
      if (n.type === 'header') foundHeaderElement = true;
      if (n.props?.children) checkHeader(n.props.children);
    }
    checkHeader(resFound.expanded);
    assert.equal(foundHeaderElement, false, 'No redundant topbar header element inside found view');
  });
});
