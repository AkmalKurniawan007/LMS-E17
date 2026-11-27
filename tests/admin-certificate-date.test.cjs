// Offline production TS/TSX tests for Admin Certificate canonical issued_at fix.
// Covers:
// 1. Shared pure date helper src/lib/admin-certificate-date.ts (strict bounded explicit-zone timestamp validation, controls before trim, offset bounds, leap years, 1970 legit vs synthetic epoch, TZ-portable locale oracle).
// 2. Transpilation & source static contracts (pure CRLF without bare LF, issued_at projection/ordering, zero created_at for certs, unrelated report timestamp contracts without temporary-file dependencies).
// 3. Real component execution of AdminCertificatesPage (deterministic async settlement, query projection/order, mapping, table/preview date formatting, created_at trap, full range of null/undefined/empty/whitespace/invalid fallback, query error vs empty state, error+data fail-closed, null/malformed data guard, throw catch, spinner release, error clearing old rows, successful retry recovery).
// 4. Real handler execution of generateAuditReport in AdminReportsPage (all/valid/revoked filters, issued_at query, Excel cell capture, created_at trap, full safe fallback, error/error+data/null-data/throw handling, distinct empty alert, spinner release, batches/enrollments created_at queries verified).
// NO env/secrets, NO DB connections, NO SQL execution, NO network/email/browser.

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

const certDateMod = loadModule('src/lib/admin-certificate-date.ts', () => ({}));

// Minimal global.window for client component rendering
global.window = {
  location: {
    origin: 'https://e17course.com',
    href: '',
  },
};

// Formatting oracle for TZ-portable expected assertions
function oracleLong(isoString) {
  const d = new Date(isoString);
  return d.toLocaleDateString('id-ID', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function oracleShort(isoString) {
  const d = new Date(isoString);
  return d.toLocaleDateString('id-ID');
}

// Microtask flush for deterministic async settlement without sleep timers
async function flushAsync() {
  await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  await Promise.resolve();
}

// JSX inspection helpers
function findAllInTree(node, predicate, acc = []) {
  if (!node) return acc;
  if (predicate(node)) acc.push(node);
  const children = node.props && node.props.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      findAllInTree(child, predicate, acc);
    }
  } else if (children && typeof children === 'object') {
    findAllInTree(children, predicate, acc);
  }
  return acc;
}

function findInTree(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  const children = node.props && node.props.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findInTree(child, predicate);
      if (found) return found;
    }
  } else if (children && typeof children === 'object') {
    return findInTree(children, predicate);
  }
  return null;
}

// ====================================================================
// SUITE 1: Shared Pure Date Helper (admin-certificate-date.ts)
// ====================================================================
describe('SUITE 1: Shared Pure Date Helper (admin-certificate-date.ts)', () => {
  const {
    parseAdminCertificateDate,
    formatAdminCertificateDateLong,
    formatAdminCertificateDateShort,
  } = certDateMod;

  test('1.1 Strict date parsing: null, undefined, blank, whitespace, and non-strings yield null', () => {
    assert.equal(parseAdminCertificateDate(null), null);
    assert.equal(parseAdminCertificateDate(undefined), null);
    assert.equal(parseAdminCertificateDate(''), null);
    assert.equal(parseAdminCertificateDate('   '), null);
    assert.equal(parseAdminCertificateDate(0), null);
    assert.equal(parseAdminCertificateDate(123456789), null);
    assert.equal(parseAdminCertificateDate(false), null);
    assert.equal(parseAdminCertificateDate(true), null);
    assert.equal(parseAdminCertificateDate({}), null);
    assert.equal(parseAdminCertificateDate([]), null);
  });

  test('1.2 Control characters before trim and non-timestamp strings are rejected', () => {
    assert.equal(parseAdminCertificateDate('\t2026-10-23T12:00:00Z'), null, 'Tab before trim must be rejected');
    assert.equal(parseAdminCertificateDate('\n2026-10-23T12:00:00Z'), null, 'Newline before trim must be rejected');
    assert.equal(parseAdminCertificateDate('\r2026-10-23T12:00:00Z'), null, 'Carriage return before trim must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00Z\x00'), null, 'Null byte must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23\n12:00:00Z'), null, 'Embedded newline must be rejected');
    assert.equal(parseAdminCertificateDate('not-a-date'), null);
    assert.equal(parseAdminCertificateDate('random string 2026-10-23'), null);
  });

  test('1.3 Date-only and zoneless strings are rejected (timestamptz requires explicit zone)', () => {
    assert.equal(parseAdminCertificateDate('2026-10-23'), null, 'Date-only string must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00'), null, 'Zoneless string must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23 12:00:00'), null, 'Zoneless with space must be rejected');
  });

  test('1.4 Timezone offset bounds: absolute HH <= 14 (at 14, minutes must be 00) for both signs', () => {
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00+23:59'), null, 'Offset +23:59 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00+14:01'), null, 'Offset +14:01 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00+15:00'), null, 'Offset +15:00 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00-14:01'), null, 'Offset -14:01 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00-15:00'), null, 'Offset -15:00 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00+07:60'), null, 'Minutes 60 must be rejected');

    // Valid boundary offsets:
    assert.ok(parseAdminCertificateDate('2026-10-23T12:00:00+14:00') instanceof Date, '+14:00 must be valid');
    assert.ok(parseAdminCertificateDate('2026-10-23T12:00:00-12:00') instanceof Date, '-12:00 must be valid');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00-13:00')?.toISOString(), '2026-10-24T01:00:00.000Z');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:00-14:00')?.toISOString(), '2026-10-24T02:00:00.000Z');
    assert.ok(parseAdminCertificateDate('2026-10-23T12:00:00+07:00') instanceof Date, '+07:00 must be valid');
    assert.ok(parseAdminCertificateDate('2026-10-23T12:00:00-05:00') instanceof Date, '-05:00 must be valid');
    assert.ok(parseAdminCertificateDate('2026-10-23T12:00:00+00:00') instanceof Date, '+00:00 must be valid');
  });

  test('1.5 Calendar rollover rejection: invalid calendar dates fail validation and yield null', () => {
    assert.equal(parseAdminCertificateDate('2026-02-31T00:00:00Z'), null, 'Feb 31 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-04-31T12:00:00Z'), null, 'Apr 31 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-06-31T00:00:00Z'), null, 'Jun 31 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-09-31T00:00:00Z'), null, 'Sep 31 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-11-31T00:00:00Z'), null, 'Nov 31 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-02-29T00:00:00Z'), null, 'Feb 29 on non-leap year 2026 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-13-01T00:00:00Z'), null, 'Month 13 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-00-15T00:00:00Z'), null, 'Month 0 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-32T00:00:00Z'), null, 'Day 32 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T24:00:00Z'), null, 'Hour 24 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:60:00Z'), null, 'Minute 60 must be rejected');
    assert.equal(parseAdminCertificateDate('2026-10-23T12:00:60Z'), null, 'Second 60 must be rejected');
  });

  test('1.6 Valid calendar timestamps: leap years, time offsets, fractional seconds, space separator parse accurately', () => {
    const leapDate = parseAdminCertificateDate('2024-02-29T12:00:00Z');
    assert.ok(leapDate instanceof Date);
    assert.equal(leapDate.getUTCFullYear(), 2024);
    assert.equal(leapDate.getUTCMonth(), 1);
    assert.equal(leapDate.getUTCDate(), 29);

    const isoDate = parseAdminCertificateDate('2026-10-23T16:35:30.000Z');
    assert.ok(isoDate instanceof Date);
    assert.equal(isoDate.toISOString(), '2026-10-23T16:35:30.000Z');

    const pgSpaceWithFraction = parseAdminCertificateDate('2026-10-23 16:35:30.123456+07:00');
    assert.ok(pgSpaceWithFraction instanceof Date);
    assert.equal(Number.isNaN(pgSpaceWithFraction.getTime()), false);

    const pgSpaceZeroTz = parseAdminCertificateDate('2026-10-23 16:35:30+00');
    assert.ok(pgSpaceZeroTz instanceof Date);
    assert.equal(pgSpaceZeroTz.toISOString(), '2026-10-23T16:35:30.000Z');
  });

  test('1.7 Legitimate historical 1970 timestamp is preserved and formatted (TZ-portable assertion)', () => {
    const legit1970 = parseAdminCertificateDate('1970-01-01T00:00:00.000Z');
    assert.ok(legit1970 instanceof Date);
    assert.equal(legit1970.getTime(), 0, 'Instant 1970-01-01T00:00:00.000Z must have getTime() === 0');
    assert.equal(legit1970.toISOString(), '1970-01-01T00:00:00.000Z');

    // TZ-portable formatting assertions via oracle:
    const expectedLong = oracleLong('1970-01-01T00:00:00.000Z');
    const formattedLong = formatAdminCertificateDateLong('1970-01-01T00:00:00.000Z');
    assert.equal(formattedLong, expectedLong);

    const expectedShort = oracleShort('1970-01-01T00:00:00.000Z');
    const formattedShort = formatAdminCertificateDateShort('1970-01-01T00:00:00.000Z');
    assert.equal(formattedShort, expectedShort);
  });

  test('1.8 Safe fallback handling: null, missing, blank, and invalid inputs produce neutral fallback, never 1970 epoch, now, or "Invalid Date"', () => {
    const invalidInputs = [
      null,
      undefined,
      '',
      '   ',
      'garbage',
      '2026-02-31T00:00:00Z',
      '2026-10-23',
      '2026-10-23T12:00:00',
      '2026-10-23T12:00:00+23:59',
      '\t2026-10-23T12:00:00Z',
      0,
      false,
    ];
    for (const input of invalidInputs) {
      const longRes = formatAdminCertificateDateLong(input, '-');
      assert.equal(longRes, '-', `Input ${JSON.stringify(input)} must yield '-'`);
      assert.notEqual(longRes, 'Invalid Date');

      const customFallback = formatAdminCertificateDateLong(input, 'Tanggal tidak tersedia');
      assert.equal(customFallback, 'Tanggal tidak tersedia');

      const shortRes = formatAdminCertificateDateShort(input, '-');
      assert.equal(shortRes, '-', `Input ${JSON.stringify(input)} must yield '-'`);
      assert.notEqual(shortRes, 'Invalid Date');
    }
  });

  test('1.9 Locale formatting: id-ID long format and short format retain expected Indonesian localized strings', () => {
    const testInstant = '2026-10-23T12:00:00Z';
    const long = formatAdminCertificateDateLong(testInstant);
    assert.equal(long, oracleLong(testInstant));

    const short = formatAdminCertificateDateShort(testInstant);
    assert.equal(short, oracleShort(testInstant));
  });
});

// ====================================================================
// SUITE 2: TS Transpilation, CRLF Integrity & Static Contracts
// ====================================================================
describe('SUITE 2: TS Transpilation, CRLF Integrity & Static Contracts', () => {
  test('2.1 Transpile src/lib/admin-certificate-date.ts with 0 errors', () => {
    const absPath = path.resolve(__dirname, '..', 'src/lib/admin-certificate-date.ts');
    const sourceCode = fs.readFileSync(absPath, 'utf8');
    const result = ts.transpileModule(sourceCode, {
      fileName: absPath,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      reportDiagnostics: true,
    });
    const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    assert.equal(errors.length, 0);
  });

  test('2.2 Transpile src/app/(lms)/(dashboard)/admin/certificates/page.tsx with 0 errors', () => {
    const absPath = path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/certificates/page.tsx');
    const sourceCode = fs.readFileSync(absPath, 'utf8');
    const result = ts.transpileModule(sourceCode, {
      fileName: absPath,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      reportDiagnostics: true,
    });
    const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    assert.equal(errors.length, 0);
  });

  test('2.3 Transpile src/app/(lms)/(dashboard)/admin/reports/page.tsx with 0 errors', () => {
    const absPath = path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/reports/page.tsx');
    const sourceCode = fs.readFileSync(absPath, 'utf8');
    const result = ts.transpileModule(sourceCode, {
      fileName: absPath,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      reportDiagnostics: true,
    });
    const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    assert.equal(errors.length, 0);
  });

  test('2.4 Pure CRLF proof: verify EVERY newline is CRLF and ZERO bare LF exist in both app pages', () => {
    const certPath = path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/certificates/page.tsx');
    const certText = fs.readFileSync(certPath, 'utf8');
    assert.ok(certText.includes('\r\n'), 'Certificates page must contain CRLF');
    const certBareLF = certText.replace(/\r\n/g, '').includes('\n');
    assert.equal(certBareLF, false, 'Certificates page must NOT have any bare LF');

    const reportPath = path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/reports/page.tsx');
    const reportText = fs.readFileSync(reportPath, 'utf8');
    assert.ok(reportText.includes('\r\n'), 'Reports page must contain CRLF');
    const reportBareLF = reportText.replace(/\r\n/g, '').includes('\n');
    assert.equal(reportBareLF, false, 'Reports page must NOT have any bare LF');
  });

  test('2.5 Verify certificate query projection, Array.isArray guard, and order use canonical issued_at and zero created_at', () => {
    const certCode = fs.readFileSync(path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/certificates/page.tsx'), 'utf8');
    assert.ok(certCode.includes('.from(\'certificates\')'));
    assert.ok(certCode.includes('issued_at: string | null'));
    assert.ok(certCode.includes('.order(\'issued_at\', { ascending: false, nullsFirst: false })'));
    assert.ok(certCode.includes('if (error || !Array.isArray(certData))'), 'Must guard against non-array query data');
    assert.equal(certCode.includes('created_at'), false, 'admin/certificates/page.tsx must have NO created_at uses');

    const reportCode = fs.readFileSync(path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/reports/page.tsx'), 'utf8');
    assert.ok(reportCode.includes('.from(\'certificates\')\r\n        .select(\'certificate_number, verification_code, status, issued_at') ||
              reportCode.includes('.from(\'certificates\')\n        .select(\'certificate_number, verification_code, status, issued_at'));
    assert.ok(reportCode.includes('.order(\'issued_at\', { ascending: false, nullsFirst: false })'));
    assert.ok(reportCode.includes('if (error || !Array.isArray(certs))'), 'Must guard against non-array query data in reports');
  });

  test('2.6 Unrelated batch and growth report queries retain created_at contracts without temporary files', () => {
    const currentCode = fs.readFileSync(path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/reports/page.tsx'), 'utf8');
    const requiredContracts = [
      ".from('batches').select('id, name').order('created_at', { ascending: false })",
      ".select('created_at, status, users(full_name, email), batches(name, programs(name))')",
      ".gte('created_at', startDate)",
      ".lte('created_at', endDate)",
      ".order('created_at', { ascending: true })",
      '"Tanggal Daftar": new Date(enr.created_at).toLocaleDateString(\'id-ID\')',
      '"Waktu": new Date(enr.created_at).toLocaleTimeString(\'id-ID\')',
    ];
    for (const contract of requiredContracts) {
      assert.ok(currentCode.includes(contract), `Unrelated timestamp contract must remain: ${contract}`);
    }
    // Byte identity to the pre-edit snapshot is a separate coordinator review,
    // not a repository test that silently does nothing after /tmp disappears.
  });
});

// ====================================================================
// SUITE 3: Component Execution - AdminCertificatesPage
// ====================================================================
describe('SUITE 3: Component Execution - AdminCertificatesPage', () => {
  function createCertHarness({ initialQueryResult = null, initialQueryError = null, queryThrow = false } = {}) {
    let stateIdx = 0;
    const stateValues = [];
    const stateSetters = [];
    const effectFns = [];
    const capturedQueries = [];
    let pendingPromises = [];

    // Controllable query response for retry / multi-step testing
    let currentQueryResult = initialQueryResult;
    let currentQueryError = initialQueryError;
    let currentQueryThrow = queryThrow;

    const hooks = {
      useState(initial) {
        const i = stateIdx++;
        if (!(i in stateValues)) {
          stateValues[i] = typeof initial === 'function' ? initial() : initial;
        }
        if (!stateSetters[i]) {
          stateSetters[i] = (val) => {
            stateValues[i] = typeof val === 'function' ? val(stateValues[i]) : val;
          };
        }
        return [stateValues[i], stateSetters[i]];
      },
      useEffect(fn) {
        effectFns.push(fn);
      },
      useMemo(fn) {
        return fn();
      },
      useCallback(fn) {
        return fn;
      },
      useRef(initial) {
        return { current: initial };
      },
    };

    const mockSupabase = {
      from(table) {
        const q = { table, selected: null, ordered: null, filters: [] };
        const builder = {
          select(cols) {
            q.selected = cols;
            return builder;
          },
          order(col, opts) {
            q.ordered = { col, opts };
            return builder;
          },
          eq(col, val) {
            q.filters.push({ col, val });
            return builder;
          },
          update(payload) {
            q.updatePayload = payload;
            return builder;
          },
          then(resolve, reject) {
            capturedQueries.push(q);
            let p;
            if (currentQueryThrow) {
              p = Promise.reject(new Error('Network connection timeout'));
            } else if (currentQueryError) {
              p = Promise.resolve({ data: currentQueryResult, error: currentQueryError });
            } else {
              p = Promise.resolve({ data: currentQueryResult, error: null });
            }
            pendingPromises.push(p);
            return p.then(resolve, reject);
          },
        };
        return builder;
      },
    };

    const jsx = (type, props) => {
      if (typeof type === 'function') {
        return type(props || {});
      }
      return { type, props: props || {} };
    };

    const pageModule = loadModule('src/app/(lms)/(dashboard)/admin/certificates/page.tsx', (dep) => {
      if (dep === 'react') return hooks;
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === '@/utils/supabase/client') return { createClient: () => mockSupabase };
      if (dep === '@/components/ui/button') return { Button: (props) => ({ type: 'button', props }) };
      if (dep === '@/components/ui/input') return { Input: (props) => ({ type: 'input', props }) };
      if (dep === '@/components/ui/pagination') return { Pagination: () => ({ type: 'pagination' }) };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (dep === 'react-qr-code') return 'QRCode';
      if (dep === './actions') return { revokeCertificate: async () => ({ ok: true, error: null }) };
      if (dep === '@/lib/admin-certificate-date') return certDateMod;
      throw new Error(`Unexpected dep: ${dep}`);
    });

    const render = () => {
      stateIdx = 0;
      return pageModule.default({});
    };

    const mount = async () => {
      let tree = render();
      for (const eff of effectFns) {
        eff();
      }
      await flushAsync();
      tree = render();
      return tree;
    };

    return {
      mount,
      render,
      getState: (idx) => stateValues[idx],
      setState: (idx, val) => stateSetters[idx](val),
      getCapturedQueries: () => capturedQueries,
      setNextQueryResult: (data, err = null, th = false) => {
        currentQueryResult = data;
        currentQueryError = err;
        currentQueryThrow = th;
      },
    };
  }

  test('3.1 Initial mount invokes Supabase query with exact projection issued_at and nullsFirst: false', async () => {
    const h = createCertHarness({ initialQueryResult: [] });
    await h.mount();

    const queries = h.getCapturedQueries();
    assert.equal(queries.length, 1);
    const q = queries[0];
    assert.equal(q.table, 'certificates');
    assert.ok(q.selected.includes('issued_at'));
    assert.ok(!q.selected.includes('created_at'), 'Projection must not contain created_at');
    assert.equal(q.ordered.col, 'issued_at');
    assert.deepEqual(q.ordered.opts, { ascending: false, nullsFirst: false });
  });

  test('3.2 Maps certificates with canonical issued_at, formats table row date with id-ID long format via oracle', async () => {
    const instant = '2026-10-23T10:00:00Z';
    const fixture = [
      {
        id: 'cert-1',
        certificate_number: 'CERT-001',
        verification_code: 'V-001',
        status: 'valid',
        issued_at: instant,
        revoked_reason: null,
        enrollments: {
          users: { full_name: 'Budi Santoso', email: 'budi@example.com', institution: 'UI' },
          batches: { name: 'Fullstack Batch 1' },
        },
      },
    ];

    const h = createCertHarness({ initialQueryResult: fixture });
    const tree = await h.mount();

    const certs = h.getState(0);
    assert.equal(certs.length, 1);
    assert.equal(certs[0].issued_at, instant);
    assert.equal('created_at' in certs[0], false, 'State mapping must not contain created_at');

    const expectedDateStr = oracleLong(instant);
    const tds = findAllInTree(tree, (n) => n.type === 'td' && n.props && n.props.className && n.props.className.includes('text-slate-500 text-xs font-medium'));
    assert.ok(tds.length >= 1);
    assert.ok(tds[0].props.children.includes(expectedDateStr));
  });

  test('3.3 Created_at trap: table and preview display issued_at date, never trap created_at date', async () => {
    const trapFixture = [
      {
        id: 'cert-trap',
        certificate_number: 'CERT-TRAP',
        verification_code: 'V-TRAP',
        status: 'valid',
        issued_at: '2026-10-23T10:00:00Z',
        created_at: '2020-01-01T00:00:00Z', // Trap date
        revoked_reason: null,
        enrollments: {
          users: { full_name: 'Siti Aminah', email: 'siti@example.com', institution: 'ITB' },
          batches: { name: 'Data Batch 1' },
        },
      },
    ];

    const h = createCertHarness({ initialQueryResult: trapFixture });
    let tree = await h.mount();

    const expectedDateStr = oracleLong('2026-10-23T10:00:00Z');
    const tds = findAllInTree(tree, (n) => n.type === 'td' && n.props && n.props.className && n.props.className.includes('text-slate-500 text-xs font-medium'));
    assert.ok(tds[0].props.children.includes(expectedDateStr));
    assert.ok(!tds[0].props.children.includes('2020'), 'Must not display trap year 2020');

    // Open preview modal
    const certsInState = h.getState(0);
    h.setState(15, certsInState[0]);
    tree = h.render();

    const allP = findAllInTree(tree, (n) => n.type === 'p');
    const diterbitkanP = allP.find((p) => {
      const c = p.props && p.props.children;
      return Array.isArray(c) ? c.some((x) => typeof x === 'string' && x.includes('Diterbitkan pada:')) : (typeof c === 'string' && c.includes('Diterbitkan pada:'));
    });
    assert.ok(diterbitkanP, 'Preview modal must show Diterbitkan pada paragraph');
    const textContent = JSON.stringify(diterbitkanP.props.children);
    assert.ok(textContent.includes(expectedDateStr));
    assert.ok(!textContent.includes('2020'));
  });

  test('3.4 Safe fallback rendering: null, undefined, empty, whitespace, date-only, zoneless, and invalid dates render "-" in table and "Tanggal tidak tersedia" in preview modal', async () => {
    const invalidFixtures = [
      { id: 'c1', certificate_number: 'C1', verification_code: 'V1', status: 'valid', issued_at: null },
      { id: 'c2', certificate_number: 'C2', verification_code: 'V2', status: 'valid', issued_at: undefined },
      { id: 'c3', certificate_number: 'C3', verification_code: 'V3', status: 'valid', issued_at: '' },
      { id: 'c4', certificate_number: 'C4', verification_code: 'V4', status: 'valid', issued_at: '   ' },
      { id: 'c5', certificate_number: 'C5', verification_code: 'V5', status: 'valid', issued_at: '2026-02-31T00:00:00Z' },
      { id: 'c6', certificate_number: 'C6', verification_code: 'V6', status: 'valid', issued_at: '2026-10-23' },
      { id: 'c7', certificate_number: 'C7', verification_code: 'V7', status: 'valid', issued_at: '2026-10-23T12:00:00' },
    ];

    const h = createCertHarness({ initialQueryResult: invalidFixtures });
    let tree = await h.mount();

    const tds = findAllInTree(tree, (n) => n.type === 'td' && n.props && n.props.className && n.props.className.includes('text-slate-500 text-xs font-medium'));
    assert.equal(tds.length, invalidFixtures.length);
    for (let i = 0; i < invalidFixtures.length; i++) {
      assert.equal(tds[i].props.children, '-', `Row ${i} must render safe fallback '-'`);
    }

    // Test preview modal with null issued_at
    const certsInState = h.getState(0);
    h.setState(15, certsInState[0]);
    tree = h.render();

    const allP = findAllInTree(tree, (n) => n.type === 'p');
    const diterbitkanP = allP.find((p) => {
      const c = p.props && p.props.children;
      return Array.isArray(c) ? c.some((x) => typeof x === 'string' && x.includes('Diterbitkan pada:')) : (typeof c === 'string' && c.includes('Diterbitkan pada:'));
    });
    assert.ok(diterbitkanP);
    const textContent = JSON.stringify(diterbitkanP.props.children);
    assert.ok(textContent.includes('Tanggal tidak tersedia'));
    assert.ok(!textContent.includes('1970'));
    assert.ok(!textContent.includes('Invalid Date'));
  });

  test('3.5 Valid historical 1970 date renders legitimate local date via oracle (TZ portable)', async () => {
    const fixture1970 = [
      {
        id: 'cert-1970',
        certificate_number: 'CERT-1970',
        verification_code: 'V-1970',
        status: 'valid',
        issued_at: '1970-01-01T00:00:00.000Z',
        enrollments: { users: { full_name: 'Pioneer User' }, batches: { name: 'Legacy Batch' } },
      },
    ];

    const h = createCertHarness({ initialQueryResult: fixture1970 });
    const tree = await h.mount();

    const expected1970Str = oracleLong('1970-01-01T00:00:00.000Z');
    const tds = findAllInTree(tree, (n) => n.type === 'td' && n.props && n.props.className && n.props.className.includes('text-slate-500 text-xs font-medium'));
    assert.ok(tds[0].props.children.includes(expected1970Str));
  });

  test('3.6 Scoped query error: query failure sets generic error, clears rows, releases spinner, does not leak raw DB message', async () => {
    const h = createCertHarness({
      initialQueryError: { message: 'relation certificates does not exist (SQLSTATE 42P01)' },
    });
    const tree = await h.mount();

    assert.equal(h.getState(1), false, 'isLoading must be false after error');
    assert.equal(h.getState(2), 'Gagal memuat data sertifikat.', 'errorMessage must be generic');
    assert.deepEqual(h.getState(0), [], 'Certificates state must be empty array');

    const errText = findInTree(tree, (n) => n.type === 'p' && n.props && n.props.children === 'Gagal memuat data sertifikat.');
    assert.ok(errText, 'Generic error must be displayed in UI');

    const rawLeaked = findInTree(tree, (n) => {
      const c = n.props && n.props.children;
      return typeof c === 'string' && c.includes('SQLSTATE');
    });
    assert.equal(rawLeaked, null, 'Raw DB error must NOT be leaked to UI');

    const retryBtn = findInTree(tree, (n) => n.type === 'button' && n.props && n.props.children === 'Coba Lagi');
    assert.ok(retryBtn, 'Retry button "Coba Lagi" must be rendered');
  });

  test('3.7 Anomaly error + data fails closed: treats as error, displays generic error UI, clears rows', async () => {
    const h = createCertHarness({
      initialQueryResult: [{ id: 'cert-anomaly', certificate_number: 'CERT-ANOMALY', issued_at: '2026-10-23T10:00:00Z' }],
      initialQueryError: { message: 'partial read error' },
    });
    const tree = await h.mount();

    assert.equal(h.getState(1), false, 'isLoading must be false');
    assert.equal(h.getState(2), 'Gagal memuat data sertifikat.');
    assert.deepEqual(h.getState(0), [], 'Rows must be cleared on anomaly');

    const errText = findInTree(tree, (n) => n.type === 'p' && n.props && n.props.children === 'Gagal memuat data sertifikat.');
    assert.ok(errText);
  });

  test('3.8 Missing/null/non-array query data is treated as query error, not legitimate empty success', async () => {
    // 1. data is null with no error
    const hNull = createCertHarness({ initialQueryResult: null });
    const treeNull = await hNull.mount();
    assert.equal(hNull.getState(1), false);
    assert.equal(hNull.getState(2), 'Gagal memuat data sertifikat.', 'Null data must fail-closed with generic error');
    assert.deepEqual(hNull.getState(0), []);

    // 2. data is non-array object
    const hObj = createCertHarness({ initialQueryResult: { unexpected: 'object' } });
    const treeObj = await hObj.mount();
    assert.equal(hObj.getState(1), false);
    assert.equal(hObj.getState(2), 'Gagal memuat data sertifikat.', 'Non-array object must fail-closed with generic error');
    assert.deepEqual(hObj.getState(0), []);
  });

  test('3.9 Query rejection / throw: caught gracefully, sets generic error, releases spinner', async () => {
    const h = createCertHarness({ queryThrow: true });
    const tree = await h.mount();

    assert.equal(h.getState(1), false, 'isLoading must be false after throw');
    assert.equal(h.getState(2), 'Gagal memuat data sertifikat.');
    assert.deepEqual(h.getState(0), []);

    const errText = findInTree(tree, (n) => n.type === 'p' && n.props && n.props.children === 'Gagal memuat data sertifikat.');
    assert.ok(errText);
  });

  test('3.10 Distinct empty state: successful empty query [] renders "Sertifikat tidak ditemukan." without error UI', async () => {
    const h = createCertHarness({ initialQueryResult: [] });
    const tree = await h.mount();

    assert.equal(h.getState(1), false, 'isLoading must be false');
    assert.equal(h.getState(2), null, 'errorMessage must be null on empty success');
    assert.deepEqual(h.getState(0), []);

    const emptyTd = findInTree(tree, (n) => n.type === 'td' && n.props && typeof n.props.children === 'string' && n.props.children.includes('Sertifikat tidak ditemukan.'));
    assert.ok(emptyTd, 'Empty state text must be rendered');

    const errText = findInTree(tree, (n) => n.type === 'p' && n.props && n.props.children === 'Gagal memuat data sertifikat.');
    assert.equal(errText, null, 'Error message must NOT be rendered on legitimate empty');
  });

  test('3.11 Error clears old rows: starting populated, a subsequent query error clears existing rows', async () => {
    const initialRows = [
      { id: 'c-old', certificate_number: 'C-OLD', verification_code: 'V-OLD', status: 'valid', issued_at: '2026-10-23T10:00:00Z' },
    ];
    const h = createCertHarness({ initialQueryResult: initialRows });
    let tree = await h.mount();

    assert.equal(h.getState(0).length, 1, 'Initial state must have 1 row');
    assert.equal(h.getState(2), null);

    // Set next query to return an error
    h.setNextQueryResult(null, { message: 'DB connection terminated' });

    // Find refresh/fetch trigger or invoke fetchCertificates via retry button
    // Trigger re-render to find retry or call fetch
    h.setState(2, 'Gagal memuat data sertifikat.');
    tree = h.render();
    const retryBtn = findInTree(tree, (n) => n.type === 'button' && n.props && n.props.children === 'Coba Lagi');
    assert.ok(retryBtn);

    await retryBtn.props.onClick();
    await flushAsync();

    assert.deepEqual(h.getState(0), [], 'Subsequent error must clear old rows');
    assert.equal(h.getState(2), 'Gagal memuat data sertifikat.');
  });

  test('3.12 Retry recovery: error -> successful data load actually clears error and shows rows', async () => {
    const h = createCertHarness({
      initialQueryError: { message: 'temporary network failure' },
    });
    let tree = await h.mount();

    assert.equal(h.getState(2), 'Gagal memuat data sertifikat.');
    assert.equal(h.getState(0).length, 0);

    const retryBtn = findInTree(tree, (n) => n.type === 'button' && n.props && n.props.children === 'Coba Lagi');
    assert.ok(retryBtn);

    // Configure next query to succeed with real data
    const recoveryData = [
      {
        id: 'c-recovered',
        certificate_number: 'CERT-REC',
        verification_code: 'V-REC',
        status: 'valid',
        issued_at: '2026-10-23T10:00:00Z',
        enrollments: { users: { full_name: 'Recovered User' }, batches: { name: 'Batch Rec' } },
      },
    ];
    h.setNextQueryResult(recoveryData, null, false);

    // Click retry
    await retryBtn.props.onClick();
    await flushAsync();
    tree = h.render();

    assert.equal(h.getState(2), null, 'errorMessage must be cleared on successful recovery');
    assert.equal(h.getState(0).length, 1, 'Rows must be populated after successful retry');

    const tds = findAllInTree(tree, (n) => n.type === 'td' && n.props && n.props.className && n.props.className.includes('text-slate-500 text-xs font-medium'));
    assert.ok(tds[0].props.children.includes(oracleLong('2026-10-23T10:00:00Z')));
  });
});

// ====================================================================
// SUITE 4: Handler Execution - generateAuditReport in AdminReportsPage
// ====================================================================
describe('SUITE 4: Handler Execution - generateAuditReport in AdminReportsPage', () => {
  function createReportHarness({
    auditQueryResult = null,
    auditQueryError = null,
    auditQueryThrow = false,
  } = {}) {
    let stateIdx = 0;
    const stateValues = [];
    const stateSetters = [];
    const effectFns = [];
    let lastAlertMessage = null;
    const capturedExcelData = [];
    const capturedAuditQueries = [];
    const otherQueries = [];

    global.alert = (msg) => {
      lastAlertMessage = msg;
    };

    const hooks = {
      useState(initial) {
        const i = stateIdx++;
        if (!(i in stateValues)) {
          stateValues[i] = typeof initial === 'function' ? initial() : initial;
        }
        if (!stateSetters[i]) {
          stateSetters[i] = (val) => {
            stateValues[i] = typeof val === 'function' ? val(stateValues[i]) : val;
          };
        }
        return [stateValues[i], stateSetters[i]];
      },
      useEffect(fn) {
        effectFns.push(fn);
      },
      useMemo(fn) {
        return fn();
      },
      useCallback(fn) {
        return fn;
      },
      useRef(initial) {
        return { current: initial };
      },
    };

    const mockXlsx = {
      utils: {
        json_to_sheet: (data) => {
          capturedExcelData.push(data);
          return {};
        },
        book_new: () => ({}),
        book_append_sheet: () => ({}),
      },
      writeFile: () => ({}),
    };

    const mockSupabase = {
      from(table) {
        const q = { table, selected: null, ordered: null, filters: [] };
        const builder = {
          select(cols, opts) {
            q.selected = cols;
            q.opts = opts;
            return builder;
          },
          order(col, opts) {
            q.ordered = { col, opts };
            return builder;
          },
          eq(col, val) {
            q.filters.push({ col, val });
            return builder;
          },
          gte(col, val) {
            q.filters.push({ op: 'gte', col, val });
            return builder;
          },
          lte(col, val) {
            q.filters.push({ op: 'lte', col, val });
            return builder;
          },
          then(resolve, reject) {
            if (table === 'certificates') {
              if (q.opts && q.opts.count) {
                return Promise.resolve({ count: 12, error: null }).then(resolve, reject);
              }
              capturedAuditQueries.push(q);
              if (auditQueryThrow) {
                return Promise.reject(new Error('Fatal certificates query crash')).then(resolve, reject);
              }
              if (auditQueryError) {
                return Promise.resolve({ data: auditQueryResult, error: auditQueryError }).then(resolve, reject);
              }
              return Promise.resolve({ data: auditQueryResult, error: null }).then(resolve, reject);
            }

            otherQueries.push(q);
            if (table === 'batches') {
              return Promise.resolve({ data: [{ id: 'b1', name: 'Batch 1' }], error: null }).then(resolve, reject);
            }
            if (table === 'enrollments') {
              if (q.opts && q.opts.count) {
                return Promise.resolve({ count: 20, error: null }).then(resolve, reject);
              }
              return Promise.resolve({ data: [], error: null }).then(resolve, reject);
            }
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          },
        };
        return builder;
      },
    };

    const jsx = (type, props) => {
      if (typeof type === 'function') {
        return type(props || {});
      }
      return { type, props: props || {} };
    };

    const reportPageMod = loadModule('src/app/(lms)/(dashboard)/admin/reports/page.tsx', (dep) => {
      if (dep === 'react') return hooks;
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === '@/utils/supabase/client') return { createClient: () => mockSupabase };
      if (dep === '@/components/ui/button') return { Button: (props) => ({ type: 'button', props }) };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (dep === 'xlsx') return mockXlsx;
      if (dep === '@/lib/admin-certificate-date') return certDateMod;
      if (dep === '../grades/actions') return { getBatchGradeReport: async () => ({ data: null, error: 'tidak dipakai' }) };
      if (dep === '@/lib/grade-report') return { gradeReportToSheetRows: () => [] };
      throw new Error(`Unexpected dep: ${dep}`);
    });

    const render = () => {
      stateIdx = 0;
      return reportPageMod.default({});
    };

    const mount = async () => {
      let tree = render();
      for (const eff of effectFns) eff();
      await flushAsync();
      tree = render();
      return tree;
    };

    const triggerGenerateAuditReport = async (filter = 'all') => {
      stateSetters[0]('audit');
      stateSetters[7](filter);
      const tree = render();

      const downloadBtns = findAllInTree(
        tree,
        (n) => n.type === 'button' && n.props && typeof n.props.onClick === 'function' && n.props.className && n.props.className.includes('h-11')
      );
      assert.equal(downloadBtns.length, 1, 'Modal must have exactly one export action button');
      await downloadBtns[0].props.onClick();
      await flushAsync();
    };

    return {
      mount,
      render,
      triggerGenerateAuditReport,
      getState: (idx) => stateValues[idx],
      getLastAlert: () => lastAlertMessage,
      getCapturedExcelData: () => capturedExcelData,
      getCapturedAuditQueries: () => capturedAuditQueries,
      getOtherQueries: () => otherQueries,
    };
  }

  test('4.1 Filter paths: all, valid, and revoked execute proper Supabase filters', async () => {
    // 1. Filter "all"
    const hAll = createReportHarness({
      auditQueryResult: [{ certificate_number: 'C1', status: 'valid', issued_at: '2026-10-23T10:00:00Z' }],
    });
    await hAll.mount();
    await hAll.triggerGenerateAuditReport('all');
    const qAll = hAll.getCapturedAuditQueries();
    assert.equal(qAll.length, 1);
    assert.equal(qAll[0].filters.length, 0, 'Filter "all" should not apply .eq("status")');

    // 2. Filter "valid"
    const hValid = createReportHarness({
      auditQueryResult: [{ certificate_number: 'C2', status: 'valid', issued_at: '2026-10-23T10:00:00Z' }],
    });
    await hValid.mount();
    await hValid.triggerGenerateAuditReport('valid');
    const qValid = hValid.getCapturedAuditQueries();
    assert.equal(qValid.length, 1);
    assert.deepEqual(qValid[0].filters, [{ col: 'status', val: 'valid' }]);

    // 3. Filter "revoked"
    const hRevoked = createReportHarness({
      auditQueryResult: [{ certificate_number: 'C3', status: 'revoked', issued_at: '2026-10-23T10:00:00Z' }],
    });
    await hRevoked.mount();
    await hRevoked.triggerGenerateAuditReport('revoked');
    const qRevoked = hRevoked.getCapturedAuditQueries();
    assert.equal(qRevoked.length, 1);
    assert.deepEqual(qRevoked[0].filters, [{ col: 'status', val: 'revoked' }]);
  });

  test('4.2 Query projection & ordering: selects issued_at, orders by issued_at desc nullsFirst: false, zero created_at', async () => {
    const h = createReportHarness({
      auditQueryResult: [{ certificate_number: 'C1', status: 'valid', issued_at: '2026-10-23T10:00:00Z' }],
    });
    await h.mount();
    await h.triggerGenerateAuditReport('all');

    const queries = h.getCapturedAuditQueries();
    assert.equal(queries.length, 1);
    const q = queries[0];
    assert.equal(q.table, 'certificates');
    assert.ok(q.selected.includes('issued_at'));
    assert.ok(!q.selected.includes('created_at'));
    assert.equal(q.ordered.col, 'issued_at');
    assert.deepEqual(q.ordered.opts, { ascending: false, nullsFirst: false });
  });

  test('4.3 Captured Excel export: columns match schema, "Tanggal Terbit" captured from issued_at, trap created_at ignored', async () => {
    const fixture = [
      {
        certificate_number: 'E17/WD/2026/001',
        verification_code: 'V-AUTH-001',
        status: 'valid',
        issued_at: '2026-10-23T10:00:00Z',
        created_at: '2020-05-01T00:00:00Z', // TRAP DATE
        revoked_reason: null,
        enrollments: {
          users: { full_name: 'Budi Santoso', email: 'budi@example.com' },
          batches: { name: 'Fullstack Web Development' },
        },
      },
    ];

    const h = createReportHarness({ auditQueryResult: fixture });
    await h.mount();
    await h.triggerGenerateAuditReport('all');

    const excelSheets = h.getCapturedExcelData();
    assert.equal(excelSheets.length, 1);
    const rows = excelSheets[0];
    assert.equal(rows.length, 1);

    const row = rows[0];
    assert.equal(row['No. Sertifikat'], 'E17/WD/2026/001');
    assert.equal(row['Kode Verifikasi'], 'V-AUTH-001');
    assert.equal(row['Nama Penerima'], 'Budi Santoso');
    assert.equal(row['Email'], 'budi@example.com');
    assert.equal(row['Lulusan Batch'], 'Fullstack Web Development');

    const expectedDateStr = oracleShort('2026-10-23T10:00:00Z');
    assert.equal(row['Tanggal Terbit'], expectedDateStr, 'Tanggal Terbit must match oracle short format of issued_at');
    assert.ok(!row['Tanggal Terbit'].includes('2020'), 'Must not format trap created_at');
    assert.equal(row['Status Validitas'], 'SAH');
    assert.equal(row['Alasan Dicabut'], '-');
  });

  test('4.4 Date formatting in export: valid ISO -> oracle short, null/invalid/blank -> "-", legitimate 1970 preserved via oracle', async () => {
    const fixtures = [
      { certificate_number: 'C-NULL', verification_code: 'V-NULL', status: 'valid', issued_at: null },
      { certificate_number: 'C-UNDEF', verification_code: 'V-UNDEF', status: 'valid', issued_at: undefined },
      { certificate_number: 'C-EMPTY', verification_code: 'V-EMPTY', status: 'valid', issued_at: '' },
      { certificate_number: 'C-WS', verification_code: 'V-WS', status: 'valid', issued_at: '   ' },
      { certificate_number: 'C-INV', verification_code: 'V-INV', status: 'valid', issued_at: '2026-02-31T00:00:00Z' },
      { certificate_number: 'C-DATEONLY', verification_code: 'V-DATEONLY', status: 'valid', issued_at: '2026-10-23' },
      { certificate_number: 'C-ZONELESS', verification_code: 'V-ZONELESS', status: 'valid', issued_at: '2026-10-23T12:00:00' },
      { certificate_number: 'C-1970', verification_code: 'V-1970', status: 'valid', issued_at: '1970-01-01T00:00:00.000Z' },
    ];

    const h = createReportHarness({ auditQueryResult: fixtures });
    await h.mount();
    await h.triggerGenerateAuditReport('all');

    const rows = h.getCapturedExcelData()[0];
    assert.equal(rows.length, 8);
    assert.equal(rows[0]['Tanggal Terbit'], '-', 'Null date must format to "-"');
    assert.equal(rows[1]['Tanggal Terbit'], '-', 'Undefined date must format to "-"');
    assert.equal(rows[2]['Tanggal Terbit'], '-', 'Empty date must format to "-"');
    assert.equal(rows[3]['Tanggal Terbit'], '-', 'Whitespace date must format to "-"');
    assert.equal(rows[4]['Tanggal Terbit'], '-', 'Rollover date must format to "-"');
    assert.equal(rows[5]['Tanggal Terbit'], '-', 'Date-only date must format to "-"');
    assert.equal(rows[6]['Tanggal Terbit'], '-', 'Zoneless date must format to "-"');

    const expected1970Str = oracleShort('1970-01-01T00:00:00.000Z');
    assert.equal(rows[7]['Tanggal Terbit'], expected1970Str, 'Valid 1970 date must match oracle short');
  });

  test('4.5 Query error handling: error alert shown with generic message, zero excel export, isGenerating released to false', async () => {
    const h = createReportHarness({
      auditQueryError: { message: 'column certificates.created_at does not exist' },
    });
    await h.mount();
    await h.triggerGenerateAuditReport('all');

    assert.equal(h.getState(1), false, 'isGenerating must be reset to false');
    assert.equal(h.getLastAlert(), 'Gagal memuat data laporan sertifikat.');
    assert.equal(h.getCapturedExcelData().length, 0, 'No excel export on query error');
  });

  test('4.6 Anomaly error + data: error alert shown, zero excel export, isGenerating released to false', async () => {
    const h = createReportHarness({
      auditQueryResult: [{ certificate_number: 'C-ANOMALY', issued_at: '2026-10-23T10:00:00Z' }],
      auditQueryError: { message: 'partial query anomaly' },
    });
    await h.mount();
    await h.triggerGenerateAuditReport('all');

    assert.equal(h.getState(1), false);
    assert.equal(h.getLastAlert(), 'Gagal memuat data laporan sertifikat.');
    assert.equal(h.getCapturedExcelData().length, 0);
  });

  test('4.7 Missing/null/non-array query data is treated as query error in reports, not legitimate empty success', async () => {
    // 1. data is null with no error
    const hNull = createReportHarness({ auditQueryResult: null });
    await hNull.mount();
    await hNull.triggerGenerateAuditReport('all');
    assert.equal(hNull.getState(1), false);
    assert.equal(hNull.getLastAlert(), 'Gagal memuat data laporan sertifikat.', 'Null data must alert query error');
    assert.equal(hNull.getCapturedExcelData().length, 0);

    // 2. data is non-array object
    const hObj = createReportHarness({ auditQueryResult: { some: 'malformed' } });
    await hObj.mount();
    await hObj.triggerGenerateAuditReport('all');
    assert.equal(hObj.getState(1), false);
    assert.equal(hObj.getLastAlert(), 'Gagal memuat data laporan sertifikat.', 'Non-array object must alert query error');
    assert.equal(hObj.getCapturedExcelData().length, 0);
  });

  test('4.8 Query rejection / throw: generic alert shown, zero excel export, isGenerating released to false', async () => {
    const h = createReportHarness({ auditQueryThrow: true });
    await h.mount();
    await h.triggerGenerateAuditReport('all');

    assert.equal(h.getState(1), false);
    assert.equal(h.getLastAlert(), 'Gagal membuat laporan');
    assert.equal(h.getCapturedExcelData().length, 0);
  });

  test('4.9 Legitimate empty results: distinct alert "Tidak ada data sertifikat ditemukan untuk filter ini.", zero excel export, isGenerating released to false', async () => {
    const h = createReportHarness({ auditQueryResult: [] });
    await h.mount();
    await h.triggerGenerateAuditReport('valid');

    assert.equal(h.getState(1), false);
    assert.equal(h.getLastAlert(), 'Tidak ada data sertifikat ditemukan untuk filter ini.');
    assert.equal(h.getCapturedExcelData().length, 0);
  });

  test('4.10 Batches and enrollments created_at queries in admin/reports/page.tsx remain active and untouched', async () => {
    const h = createReportHarness({ auditQueryResult: [] });
    await h.mount();

    const otherQueries = h.getOtherQueries();
    const batchQ = otherQueries.find((q) => q.table === 'batches');
    assert.ok(batchQ, 'fetchBatches must be executed on mount');
    assert.equal(batchQ.ordered.col, 'created_at');
    assert.equal(batchQ.ordered.opts.ascending, false);

    const enrollmentQ = otherQueries.filter((q) => q.table === 'enrollments');
    assert.ok(enrollmentQ.length >= 1, 'enrollments queries must be executed on mount');
  });
});
