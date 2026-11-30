/**
 * tests/marketing-auth-flow.test.cjs
 * Comprehensive behavioral unit & security tests for Task 1:
 * Marketing Auth Flow, Return Path & Profile Completion DAL
 *
 * Runs offline with Node.js built-in `node:test` and `node:assert/strict`.
 * Zero live network, zero live DB, zero credential reads.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

// Helper to transpile and load TS modules dynamically in test
function loadTsModule(relativePath, mocks = {}, env = {}) {
  const fullPath = path.resolve(ROOT, relativePath);
  if (!fs.existsSync(fullPath)) {
    return null;
  }
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
    },
  });

  const m = { exports: {} };
  const customRequire = (id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === 'server-only') return {};
    if (id === '@/lib/marketing-return-path') {
      return loadTsModule('src/lib/marketing-return-path.ts', mocks, env);
    }
    if (id === '@/lib/marketing-auth-flow') {
      return loadTsModule('src/lib/marketing-auth-flow.ts', mocks, env);
    }
    if (id === '@/lib/marketing-auth-flow.server') {
      return loadTsModule('src/lib/marketing-auth-flow.server.ts', mocks, env);
    }
    if (id === '@/lib/module-commerce') {
      return loadTsModule('src/lib/module-commerce.ts', mocks, env);
    }
    if (id === '@/lib/module-selection') {
      return loadTsModule('src/lib/module-selection.ts', mocks, env);
    }
    if (id === '@/lib/session-idle') {
      return loadTsModule('src/lib/session-idle.ts', mocks, env);
    }
    if (id.startsWith('@/')) {
      const tsPath = 'src/' + id.slice(2) + '.ts';
      const tsxPath = 'src/' + id.slice(2) + '.tsx';
      return loadTsModule(tsPath, mocks, env) || loadTsModule(tsxPath, mocks, env);
    }
    return require(id);
  };

  const fn = new Function('module', 'exports', 'require', 'process', transpiled.outputText);
  fn(m, m.exports, customRequire, { env: { ...process.env, ...env } });
  return m.exports;
}

// Synthetic cookies store helper
function createMockCookies() {
  const map = new Map();
  return {
    has: (n) => map.has(n),
    get: (n) => map.get(n),
    getAll: () => [...map.values()],
    set: (name, value, options = {}) => {
      if (typeof name === 'object') map.set(name.name, name);
      else map.set(name, { name, value, ...options });
    },
    delete: (n) => map.delete(n),
  };
}

class NextURLMock extends URL {
  clone() {
    return new NextURLMock(this.href);
  }
}

const NextResponseMock = {
  next: () => ({ status: 200, headers: new Headers(), cookies: createMockCookies() }),
  redirect: (url) => ({ status: 307, headers: new Headers({ location: String(url) }), cookies: createMockCookies() }),
};

function createMockRequest(url, headers = {}) {
  const h = new Headers(headers);
  return {
    url,
    nextUrl: new NextURLMock(url),
    cookies: createMockCookies(),
    headers: h,
  };
}

// Generate valid v4 UUID fixture
function generateUuid(index) {
  const hex = index.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

const USER_A = generateUuid(1);
const USER_B = generateUuid(2);

// ====================================================================
// SUITE 1: Canonical modules parameter & Return Path Sanitization
// ====================================================================
test('SUITE 1: Canonical modules parameter & Return Path Sanitization', async (t) => {
  const returnPathLib = loadTsModule('src/lib/marketing-return-path.ts');
  assert.ok(returnPathLib, 'src/lib/marketing-return-path.ts must exist');

  await t.test('1.1 Preserves single UUID in canonical modules query parameter', () => {
    const singleUuid = generateUuid(1);
    const url = `/checkout?program=web-dev&tier=junior&modules=${singleUuid}`;
    const sanitized = returnPathLib.sanitizeMarketingReturnPath(url);
    assert.equal(sanitized, `/checkout?program=web-dev&tier=junior&modules=${singleUuid}`);
  });

  await t.test('1.2 Preserves exact 50 UUIDs in canonical modules query parameter without truncation', () => {
    const uuids = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1));
    const modulesStr = uuids.join(',');
    const url = `/checkout?program=web-dev&tier=junior&modules=${encodeURIComponent(modulesStr)}`;
    const sanitized = returnPathLib.sanitizeMarketingReturnPath(url);

    const parsed = new URL(sanitized, 'http://localhost');
    const returnedModules = parsed.searchParams.get('modules');
    assert.ok(returnedModules, 'modules param must be preserved');
    const returnedList = returnedModules.split(',');
    assert.equal(returnedList.length, 50, 'All 50 UUIDs must be preserved without truncation');
    assert.equal(returnedList[0], uuids[0]);
    assert.equal(returnedList[49], uuids[49]);
  });

  await t.test('1.3 Preserves canonical modules with /en locale prefix', () => {
    const singleUuid = generateUuid(1);
    const url = `/en/checkout?program=web-dev&tier=junior&modules=${singleUuid}`;
    const sanitized = returnPathLib.sanitizeMarketingReturnPath(url);
    assert.equal(sanitized, `/en/checkout?program=web-dev&tier=junior&modules=${singleUuid}`);
  });

  await t.test('1.4 Repeated modules not collapsed to the last basket (preserves invalid selection evidence)', () => {
    const out = returnPathLib.sanitizeMarketingReturnPath(`/checkout?program=p&tier=junior&modules=${USER_A}&modules=${USER_B}`);
    const p = new URL(out, 'https://course.test');
    assert.ok(p.pathname !== '/checkout' || p.searchParams.has('error') || p.searchParams.getAll('modules').length > 1);
  });

  await t.test('1.5 Invalid modules not erased into a plain checkout URL', () => {
    const out = returnPathLib.sanitizeMarketingReturnPath('/checkout?program=p&tier=junior&modules=bad-uuid');
    const p = new URL(out, 'https://course.test');
    assert.ok(p.pathname !== '/checkout' || p.searchParams.has('error') || p.searchParams.has('modules'));
  });

  await t.test('1.6 Rejects modules selection exceeding 50 UUIDs with error marker', () => {
    const uuids = Array.from({ length: 51 }, (_, i) => generateUuid(i + 1));
    const url = `/checkout?program=web-dev&tier=junior&modules=${uuids.join(',')}`;
    const sanitized = returnPathLib.sanitizeMarketingReturnPath(url);
    const parsed = new URL(sanitized, 'http://localhost');
    assert.ok(parsed.searchParams.has('error') || !parsed.searchParams.has('modules'));
  });

  await t.test('1.7 Strictly blocks open redirect bypasses: //, /\\, %5c, %2f%2f, control chars, null bytes', () => {
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('//evil.com'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/\\evil.com'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('\\evil.com'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/%5cevil.com'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/%2f%2fevil.com'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/checkout\0'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/checkout\r\nevil: 1'), '/');
  });

  await t.test('1.8 Strictly blocks LMS escalation destinations (/admin, /mentor, /siswa, /api, /auth)', () => {
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/admin'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/admin/marketing'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/mentor'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/siswa'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/api/auth'), '/');
    assert.equal(returnPathLib.sanitizeMarketingReturnPath('/auth/callback'), '/');
  });

  await t.test('1.9 Legacy 50 UUIDs survive login-register crosslink without truncation', () => {
    const ids = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1)).join(',');
    const link = returnPathLib.buildMarketingAuthLink('register', {
      program: 'p',
      tier: 'junior',
      selectedmodules: ids,
    });
    const p = new URL(link, 'https://course.test');
    assert.equal(p.searchParams.get('modules') || p.searchParams.get('selectedmodules'), ids);
  });

  await t.test('1.10 Case-insensitive key normalization: modules=UUID1&MODULES=UUID2 rejects with error=invalid_selection', () => {
    const out = returnPathLib.sanitizeMarketingReturnPath(`/checkout?program=p&tier=junior&modules=${USER_A}&MODULES=${USER_B}`);
    const p = new URL(out, 'https://course.test');
    assert.equal(p.searchParams.get('error'), 'invalid_selection');
  });

  await t.test('1.11 Valid legacy UUIDs in selectedmodules canonicalize to modules', () => {
    const out = returnPathLib.sanitizeMarketingReturnPath(`/checkout?program=p&tier=junior&selectedmodules=${USER_A}`);
    const p = new URL(out, 'https://course.test');
    assert.equal(p.searchParams.get('modules'), USER_A);
    assert.equal(p.searchParams.has('selectedmodules'), false);
  });

  await t.test('1.12 Legacy non-UUID slugs in selectedmodules are rejected with error=invalid_selection', () => {
    const out = returnPathLib.sanitizeMarketingReturnPath('/checkout?program=p&tier=junior&selectedmodules=slug-one,slug-two');
    const p = new URL(out, 'https://course.test');
    assert.equal(p.searchParams.get('error'), 'invalid_selection');
  });

  await t.test('1.13 Existing raw error cannot overwrite error=invalid_selection marker', () => {
    const out = returnPathLib.sanitizeMarketingReturnPath(`/checkout?program=p&tier=junior&modules=invalid-uuid&error=raw_auth_error`);
    const p = new URL(out, 'https://course.test');
    assert.equal(p.searchParams.get('error'), 'invalid_selection');
  });

  await t.test('1.14 buildMarketingAuthLink with conflicting canonical and legacy selections carries error=invalid_selection', () => {
    const link = returnPathLib.buildMarketingAuthLink('register', {
      program: 'p',
      tier: 'junior',
      modules: USER_A,
      selectedmodules: USER_B,
    });
    const p = new URL(link, 'https://course.test');
    assert.equal(p.searchParams.get('error'), 'invalid_selection');
  });

  await t.test('1.15 buildMarketingAuthLink with invalid modules carries error=invalid_selection rather than silently dropping', () => {
    const link = returnPathLib.buildMarketingAuthLink('register', {
      program: 'p',
      tier: 'junior',
      modules: 'not-a-uuid',
    });
    const p = new URL(link, 'https://course.test');
    assert.equal(p.searchParams.get('error'), 'invalid_selection');
  });

  await t.test('1.16 normalizeModuleSelection rejects empty comma tokens e.g. A,,B', () => {
    const res = returnPathLib.normalizeModuleSelection(`${USER_A},,${USER_B}`);
    assert.equal(res.valid, false);
    assert.equal(res.hasSelection, true);
    assert.equal(res.error, 'invalid_selection');
  });

  await t.test('1.17 normalizeModuleSelection rejects leading comma, trailing comma, and explicit empty string', () => {
    assert.equal(returnPathLib.normalizeModuleSelection(`,${USER_A}`).valid, false);
    assert.equal(returnPathLib.normalizeModuleSelection(`${USER_A},`).valid, false);
    assert.equal(returnPathLib.normalizeModuleSelection('').valid, false);
    assert.equal(returnPathLib.normalizeModuleSelection('   ').valid, false);
    // null and undefined are absent, not invalid
    assert.deepEqual(returnPathLib.normalizeModuleSelection(null, null), { valid: true, hasSelection: false });
    assert.deepEqual(returnPathLib.normalizeModuleSelection(undefined, undefined), { valid: true, hasSelection: false });
  });

  await t.test('1.18 explicit empty modules rejected in sanitizeMarketingReturnPath, not treated as absence', () => {
    const out = returnPathLib.sanitizeMarketingReturnPath('/checkout?program=p&tier=complete&modules=');
    const p = new URL(out, 'https://course.test');
    assert.notEqual(p.pathname, '/checkout');
    assert.equal(p.searchParams.get('error'), 'invalid_selection');
  });
});

// ====================================================================
// SUITE 2: Pure marketing auth target & OAuth callback URL builders
// ====================================================================
test('SUITE 2: Pure marketing auth target & OAuth callback URL builders', async (t) => {
  const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
  assert.ok(authFlowLib, 'src/lib/marketing-auth-flow.ts must exist');

  await t.test('2.1 buildMarketingAuthTarget resolves safe explicit next first', () => {
    const explicitNext = '/belajar-mandiri/web-dev';
    const target = authFlowLib.buildMarketingAuthTarget({
      next: explicitNext,
      program: 'web-dev',
      tier: 'junior',
    });
    assert.equal(target, '/belajar-mandiri/web-dev');
  });

  await t.test('post-auth checkout fills missing program and tier from compatible outer selection', () => {
    const target = authFlowLib.buildMarketingAuthTarget({
      next: '/en/checkout', locale: 'en', program: 'web', tier: 'complete', modules: USER_A,
    }, true);
    const url = new URL(target, 'https://course.test');
    assert.equal(url.pathname, '/en/checkout');
    assert.equal(url.searchParams.get('program'), 'web');
    assert.equal(url.searchParams.get('tier'), 'complete');
    assert.equal(url.searchParams.get('modules'), USER_A);
  });

  await t.test('2.2 buildMarketingAuthTarget rejects conflicting legacy selection in explicit next', () => {
    const out = authFlowLib.buildMarketingAuthTarget({
      next: `/checkout?program=p&tier=junior&modules=${USER_A}&selectedmodules=${USER_B}`,
      program: 'p',
      tier: 'junior',
    });
    const p = new URL(out, 'https://course.test');
    assert.ok(p.pathname !== '/checkout' || p.searchParams.has('error'), 'Must reject conflicting selection');
  });

  await t.test('2.3 buildMarketingAuthTarget constructs junior / self_paced target with canonical modules and locale', () => {
    const uuid1 = generateUuid(1);
    const uuid2 = generateUuid(2);
    const target = authFlowLib.buildMarketingAuthTarget({
      program: 'fullstack',
      tier: 'junior',
      modules: `${uuid1},${uuid2}`,
      locale: 'en',
    });
    assert.equal(target, `/en/belajar-mandiri/fullstack?modules=${encodeURIComponent(`${uuid1},${uuid2}`)}`);
  });

  await t.test('2.4 buildMarketingAuthTarget handles invalid selection by going to landing, never full checkout', () => {
    const target = authFlowLib.buildMarketingAuthTarget({
      program: 'fullstack',
      tier: 'junior',
      modules: 'invalid-uuid',
    });
    assert.equal(target, '/belajar-mandiri/fullstack?error=invalid_selection');
    assert.equal(target.includes('/checkout'), false, 'Must never fallback to full checkout');
  });

  await t.test('2.5 buildMarketingAuthTarget handles bundle tier routing to checkout', () => {
    const target = authFlowLib.buildMarketingAuthTarget({
      program: 'fullstack',
      tier: 'complete',
    });
    assert.equal(target, '/checkout?program=fullstack&tier=complete');
  });

  await t.test('2.6 buildMarketingAuthTarget rejects prices in input parameters', () => {
    const target = authFlowLib.buildMarketingAuthTarget({
      program: 'fullstack',
      tier: 'complete',
      price: 150000,
      amount: '500000',
    });
    const parsed = new URL(target, 'http://localhost');
    assert.equal(parsed.searchParams.has('price'), false, 'Prices must not be accepted in target URL');
    assert.equal(parsed.searchParams.has('amount'), false, 'Amounts must not be accepted in target URL');
  });

  await t.test('2.7 buildMarketingOAuthCallbackUrl builds /auth/callback?next=... against validated browser origin', () => {
    const origin = 'https://e17course.com';
    const callbackUrl = authFlowLib.buildMarketingOAuthCallbackUrl(origin, '/checkout?program=fe');
    assert.equal(callbackUrl, 'https://e17course.com/auth/callback?next=%2Fcheckout%3Fprogram%3Dfe');
  });

  await t.test('2.8 buildMarketingOAuthCallbackUrl rejects credentials, paths, and non-http schemes in origin', () => {
    assert.throws(() => {
      authFlowLib.buildMarketingOAuthCallbackUrl('javascript:alert(1)', '/');
    }, /Invalid browser origin/);

    assert.throws(() => {
      authFlowLib.buildMarketingOAuthCallbackUrl('https://user:pass@evil.com', '/');
    }, /Invalid browser origin/);

    assert.throws(() => {
      authFlowLib.buildMarketingOAuthCallbackUrl('https://evil.com/some/path', '/');
    }, /Invalid browser origin/);
  });
});

// ====================================================================
// Fix5: query identity must not override the explicit path identity.
// Removing either locale stripping or path/query contradiction rejection must fail these tests.
// ====================================================================
test('Fix5: reconcile explicit path, query and outer program/tier independently', async (t) => {
  const { buildMarketingAuthTarget } = loadTsModule('src/lib/marketing-auth-flow.ts');
  const { buildMarketingAuthLink } = loadTsModule('src/lib/marketing-return-path.ts');
  const ids = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1)).join(',');
  for (const prefix of ['', '/en', '/id']) {
    const locale = prefix === '/en' ? 'en' : 'id';
    for (const route of ['belajar-mandiri', 'program']) {
      for (const withModules of [false, true]) {
        await t.test(`${prefix || 'default'}/${route}: path q vs query/outer p; next modules ${withModules}`, () => {
          const input = { locale, program: 'p', tier: 'junior', modules: USER_A,
            next: `${prefix}/${route}/q?program=p${withModules ? `&modules=${USER_A}` : ''}` };
          const target = buildMarketingAuthTarget(input);
          const crossNext = new URL(buildMarketingAuthLink('register', input), 'https://course.test').searchParams.get('next');
          assert.equal(crossNext, target);
          const parsed = new URL(target, 'https://course.test');
          assert.equal(parsed.searchParams.get('error'), 'invalid_selection', target);
          assert.notEqual(parsed.pathname, `${prefix}/${route}/q`);
          assert.doesNotMatch(parsed.pathname, /\/checkout\/?$/);
        });
      }
      await t.test(`${prefix || 'default'}/${route}: path q vs outer p without query program`, () => {
        const input = { locale, program: 'p', tier: 'junior', modules: USER_A, next: `${prefix}/${route}/q` };
        const target = buildMarketingAuthTarget(input);
        assert.equal(new URL(target, 'https://course.test').searchParams.get('error'), 'invalid_selection');
        assert.equal(new URL(buildMarketingAuthLink('register', input), 'https://course.test').searchParams.get('next'), target);
      });
      await t.test(`${prefix || 'default'}/${route}: encoded path slug still contradicts query/outer program`, () => {
        const input = { locale, program: 'p', tier: 'junior', modules: USER_A,
          next: `${prefix}/${route}/%71?program=p` };
        const target = buildMarketingAuthTarget(input);
        const parsed = new URL(target, 'https://course.test');
        assert.equal(parsed.searchParams.get('error'), 'invalid_selection', target);
        assert.doesNotMatch(parsed.pathname, /\/checkout\/?$/);
        assert.equal(new URL(buildMarketingAuthLink('register', input), 'https://course.test').searchParams.get('next'), target);
      });
      await t.test(`${prefix || 'default'}/${route}: compatible encoded slug retains routing and 50 IDs`, () => {
        const input = { locale, program: 'p space', tier: 'junior', modules: ids,
          next: `${prefix}/${route}/p%20space?program=p%20space&modules=${encodeURIComponent(ids)}` };
        const target = buildMarketingAuthTarget(input);
        const parsed = new URL(target, 'https://course.test');
        assert.equal(parsed.pathname, `${prefix}/${route}/p%20space`);
        assert.equal(parsed.searchParams.get('program'), 'p space');
        assert.equal(parsed.searchParams.get('modules'), ids);
        assert.equal(parsed.searchParams.has('error'), false);
        assert.equal(new URL(buildMarketingAuthLink('register', input), 'https://course.test').searchParams.get('next'), target);
      });
    }
    await t.test(`${prefix || 'default'}: modular path junior cannot be masked by query complete`, () => {
      for (const outerTier of ['junior', 'complete']) {
        const input = { locale, program: 'p', tier: outerTier, modules: USER_A,
          next: `${prefix}/belajar-mandiri/p?program=p&tier=complete` };
        const target = buildMarketingAuthTarget(input);
        assert.equal(new URL(target, 'https://course.test').searchParams.get('error'), 'invalid_selection', target);
        assert.equal(new URL(buildMarketingAuthLink('register', input), 'https://course.test').searchParams.get('next'), target);
      }
    });
    await t.test(`${prefix || 'default'}: modular path accepts equivalent self_paced tier and missing next modules`, () => {
      const input = { locale, program: 'p', tier: 'self_paced', modules: ids,
        next: `${prefix}/belajar-mandiri/p?program=p&tier=self_paced` };
      const parsed = new URL(buildMarketingAuthTarget(input), 'https://course.test');
      assert.equal(parsed.pathname, `${prefix}/belajar-mandiri/p`);
      assert.equal(parsed.searchParams.get('modules'), ids);
      assert.equal(parsed.searchParams.has('error'), false);
    });
  }
});

// ====================================================================
// SUITE 3: Strict SDK receipt predicates & Profile completion DAL
// ====================================================================
test('SUITE 3: Strict SDK receipt predicates & Profile completion DAL', async (t) => {
  const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
  assert.ok(authFlowLib, 'src/lib/marketing-auth-flow.ts must exist');

  await t.test('3.1 Strict receipt predicate rejects missing error field (error undefined is invalid)', () => {
    assert.equal(authFlowLib.isAuthReceiptValid({ data: { user: { id: USER_A } } }), false);
    assert.equal(authFlowLib.isAuthReceiptValid({ data: { user: { id: USER_A } }, error: null }), true);
  });

  await t.test('3.2 Strict receipt predicate validates clean receipt and rejects malformed envelopes', () => {
    assert.equal(authFlowLib.isAuthReceiptValid({ data: { user: { id: 'usr-1' } }, error: { message: 'Failed' } }), false);
    assert.equal(authFlowLib.isAuthReceiptValid({ data: { user: {} }, error: null }), false);
    assert.equal(authFlowLib.isAuthReceiptValid({ error: null }), false);
    assert.equal(authFlowLib.isAuthReceiptValid(null), false);
    assert.equal(authFlowLib.isAuthReceiptValid(undefined), false);
  });

  await t.test('3.3 DAL rejects missing Auth error field', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: USER_A } } }), // error field missing
      },
    };
    const serverDal = loadTsModule('src/lib/marketing-auth-flow.server.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await serverDal.completeMarketingProfile();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'UNAUTHENTICATED');
  });

  await t.test('3.4 DAL rejects wrong profile id', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: USER_B, role: null }, error: null }),
          }),
        }),
      }),
    };
    const serverDal = loadTsModule('src/lib/marketing-auth-flow.server.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await serverDal.completeMarketingProfile();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'PROFILE_UNAVAILABLE');
  });

  await t.test('3.5 DAL rejects malformed profile role/shape (missing role property)', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: USER_A }, error: null }),
          }),
        }),
      }),
    };
    const serverDal = loadTsModule('src/lib/marketing-auth-flow.server.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await serverDal.completeMarketingProfile();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'PROFILE_UNAVAILABLE');
  });

  await t.test('3.6 DAL rejects missing profile error field', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: USER_A, role: null } }), // error field missing
          }),
        }),
      }),
    };
    const serverDal = loadTsModule('src/lib/marketing-auth-flow.server.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await serverDal.completeMarketingProfile();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'PROFILE_UNAVAILABLE');
  });

  await t.test('3.7 DAL converts thrown auth failure into typed rejection', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => {
          throw new Error('synthetic disconnect');
        },
      },
    };
    const serverDal = loadTsModule('src/lib/marketing-auth-flow.server.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await serverDal.completeMarketingProfile();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'UNAUTHENTICATED');
  });

  await t.test('3.8 DAL succeeds with ok: true when canonical profile exists with role: null', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: USER_A, role: null }, error: null }),
          }),
        }),
      }),
    };
    const serverDal = loadTsModule('src/lib/marketing-auth-flow.server.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await serverDal.completeMarketingProfile();
    assert.equal(result.ok, true);
    assert.equal(result.userId, USER_A);
    assert.equal(result.role, null);
  });

  await t.test('3.9 isSessionValid validates required SDK session fields and rejects empty or malformed envelopes', () => {
    const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
    assert.equal(authFlowLib.isSessionValid({}), false);
    assert.equal(authFlowLib.isSessionValid({ access_token: 'tok' }), false);
    assert.equal(authFlowLib.isSessionValid({
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: -1,
      token_type: 'bearer',
      user: { id: USER_A },
    }), false);
    assert.equal(authFlowLib.isSessionValid({
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: 3600,
      token_type: 'custom',
      user: { id: USER_A },
    }), false);
    assert.equal(authFlowLib.isSessionValid({
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: 3600,
      token_type: 'bearer',
      user: { id: USER_B },
    }, USER_A), false);
    assert.equal(authFlowLib.isSessionValid({
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: 3600,
      token_type: 'bearer',
      user: { id: USER_A },
    }, USER_A), true);
  });

  await t.test('3.10 isSignInReceiptValid rejects absent error or weak user/session fields', () => {
    const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
    assert.equal(authFlowLib.isSignInReceiptValid({ data: { user: { id: USER_A } } }), false); // missing error property
    assert.equal(authFlowLib.isSignInReceiptValid({ error: null, data: { user: { id: '' } } }), false);
    assert.equal(authFlowLib.isSignInReceiptValid({
      error: null,
      data: {
        user: { id: USER_A },
        session: { access_token: 'tok' }, // incomplete session
      },
    }), false);
    assert.equal(authFlowLib.isSignInReceiptValid({
      error: null,
      data: {
        user: { id: USER_A },
        session: {
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          token_type: 'bearer',
          user: { id: USER_A },
        },
      },
    }), true);
  });

  await t.test('3.11 isSignUpReceiptValid requires explicit session:null for confirmation and rejects malformed signup', () => {
    const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
    // Malformed signup without error or with empty id
    const badRes1 = authFlowLib.isSignUpReceiptValid({ data: { user: { id: '' } } });
    assert.equal(badRes1.valid, false);

    // Missing session key entirely
    const badRes2 = authFlowLib.isSignUpReceiptValid({ error: null, data: { user: { id: USER_A } } });
    assert.equal(badRes2.valid, false);

    // Valid signup with explicit session: null
    const confirmRes = authFlowLib.isSignUpReceiptValid({ error: null, data: { user: { id: USER_A }, session: null } });
    assert.equal(confirmRes.valid, true);
    assert.equal(confirmRes.requiresConfirmation, true);
    assert.equal(confirmRes.user.id, USER_A);

    // Valid signup with immediate valid session
    const instantRes = authFlowLib.isSignUpReceiptValid({
      error: null,
      data: {
        user: { id: USER_A },
        session: {
          access_token: 'tok',
          refresh_token: 'ref',
          expires_in: 3600,
          token_type: 'bearer',
          user: { id: USER_A },
        },
      },
    });
    assert.equal(instantRes.valid, true);
    assert.equal(instantRes.requiresConfirmation, false);
    assert.equal(instantRes.user.id, USER_A);
  });

  await t.test('3.12 isOAuthInitReceiptValid rejects {} or receipts with error', () => {
    const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
    assert.equal(authFlowLib.isOAuthInitReceiptValid({}), false);
    assert.equal(authFlowLib.isOAuthInitReceiptValid({ error: { message: 'oAuth failed' } }), false);
    assert.equal(authFlowLib.isOAuthInitReceiptValid({ error: null, data: { provider: 'google', url: 'https://auth' } }), true);
  });

  await t.test('3.15 isOAuthInitReceiptValid rejects { error: null } missing data, provider, or url', () => {
    const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
    assert.equal(authFlowLib.isOAuthInitReceiptValid({ error: null }), false);
    assert.equal(authFlowLib.isOAuthInitReceiptValid({ error: null, data: {} }), false);
    assert.equal(authFlowLib.isOAuthInitReceiptValid({ error: null, data: { provider: 'facebook', url: 'https://auth' } }), false);
    assert.equal(authFlowLib.isOAuthInitReceiptValid({ error: null, data: { provider: 'google', url: 'javascript:alert(1)' } }), false);
    assert.equal(authFlowLib.isOAuthInitReceiptValid({ error: null, data: { provider: 'google', url: 'http://user:pass@evil.com' } }), false);
  });

  await t.test('3.16 isSignOutReceiptValid requires error === null and rejects {}, undefined error, or error objects', () => {
    const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
    assert.equal(authFlowLib.isSignOutReceiptValid({}), false);
    assert.equal(authFlowLib.isSignOutReceiptValid({ error: undefined }), false);
    assert.equal(authFlowLib.isSignOutReceiptValid({ error: { message: 'Signout fail' } }), false);
    assert.equal(authFlowLib.isSignOutReceiptValid({ error: null }), true);
  });

  await t.test('3.17 parseMarketingQueryParams correctly parses cased repeated modules and sets isSelectionInvalid', () => {
    const returnPathLib = loadTsModule('src/lib/marketing-return-path.ts');
    const params = new URLSearchParams(`program=p&tier=complete&modules=${USER_A}&MODULES=${USER_B}`);
    const res = returnPathLib.parseMarketingQueryParams(params);
    assert.equal(res.isSelectionInvalid, true);
    assert.equal(res.error, 'invalid_selection');
  });

  await t.test('3.13 Profile query exceptions after valid Auth should be PROFILE_UNAVAILABLE rather than UNAUTHENTICATED', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
      from: () => {
        throw new Error('Database connection reset during profile read');
      },
    };
    const serverDal = loadTsModule('src/lib/marketing-auth-flow.server.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await serverDal.completeMarketingProfile();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'PROFILE_UNAVAILABLE');
  });

  await t.test('3.14 Direct unauthenticated completeMarketingProfileAction call returns UNAUTHENTICATED', async () => {
    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: null }, error: { message: 'No session' } }),
      },
    };
    const authActions = loadTsModule('src/app/[locale]/(marketing)/pembeli/auth-actions.ts', {
      '@/utils/supabase/server': { createClient: async () => mockSupabase },
    });
    const result = await authActions.completeMarketingProfileAction();
    assert.equal(result.ok, false);
    assert.equal(result.code, 'UNAUTHENTICATED');
  });

  await t.test('3.18 validateMarketingRegisterInput and resolveMarketingSignUpError provide clear Indonesian messages', () => {
    const authFlowLib = loadTsModule('src/lib/marketing-auth-flow.ts');
    assert.equal(typeof authFlowLib.validateMarketingRegisterInput, 'function');
    assert.equal(typeof authFlowLib.resolveMarketingSignUpError, 'function');

    // Validation checks on non-empty user typos
    assert.match(
      authFlowLib.validateMarketingRegisterInput({ name: '   ', email: 'budi@example.com', password: 'password123' }),
      /Nama lengkap/i
    );
    assert.match(
      authFlowLib.validateMarketingRegisterInput({ name: 'Budi', email: 'budi@gmail', password: 'password123' }),
      /email tidak valid/i
    );
    assert.match(
      authFlowLib.validateMarketingRegisterInput({ name: 'Budi', email: 'budi gmail.com', password: 'password123' }),
      /email tidak valid/i
    );
    assert.match(
      authFlowLib.validateMarketingRegisterInput({ name: 'Budi', email: 'budi@example.com', password: '123' }),
      /minimal 6 karakter/i
    );
    assert.equal(
      authFlowLib.validateMarketingRegisterInput({ name: ' Budi ', email: ' budi@example.com ', password: 'password123' }),
      null
    );

    // Supabase signUp error mapping checks
    assert.match(
      authFlowLib.resolveMarketingSignUpError({ error: { code: 'email_address_invalid', message: 'Unable to validate email address: invalid format' } }),
      /email tidak valid/i
    );
    assert.match(
      authFlowLib.resolveMarketingSignUpError({ error: { code: 'user_already_exists', message: 'User already registered' } }),
      /sudah terdaftar/i
    );
    assert.match(
      authFlowLib.resolveMarketingSignUpError({ error: { code: 'weak_password', message: 'Password should be at least 6 characters' } }),
      /Kata sandi/i
    );
    assert.match(
      authFlowLib.resolveMarketingSignUpError({ error: { code: 'over_email_send_rate_limit', status: 429 } }),
      /Terlalu banyak percobaan/i
    );
    assert.match(
      authFlowLib.resolveMarketingSignUpError({ error: { message: 'Database error saving new user' } }),
      /database server/i
    );
  });
});

// ====================================================================
// SUITE 4: Auth Callback Route Handler Behavioral Probes
// ====================================================================
test('SUITE 4: Auth Callback Route Handler Behavioral Probes', async (t) => {
  function loadRoute(mockClient, env = { NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://course.test' }) {
    return loadTsModule(
      'src/app/auth/callback/route.ts',
      {
        '@supabase/ssr': { createServerClient: () => mockClient },
        'next/server': { NextResponse: NextResponseMock },
        'next/headers': { cookies: async () => createMockCookies() },
      },
      env
    );
  }

  await t.test('4.1 Callback refuses unconfigured production redirect origin with HTTP 500', async () => {
    const route = loadRoute({}, { NODE_ENV: 'production' }); // NEXT_PUBLIC_SITE_URL omitted
    const req = createMockRequest('https://untrusted-host.test/auth/callback');
    const res = await route.GET(req);
    assert.ok(res.status >= 400);
    assert.equal(res.headers.has('location'), false);
  });

  await t.test('4.2 Callback rejects empty exchange session despite existing stale getUser', async () => {
    const mockClient = {
      auth: {
        exchangeCodeForSession: async () => ({ data: { user: null, session: null }, error: null }),
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
    };
    const route = loadRoute(mockClient);
    const req = createMockRequest('https://course.test/auth/callback?code=synth-code&next=%2Fcheckout%3Fprogram%3Dp');
    const res = await route.GET(req);
    const loc = new URL(res.headers.get('location'));
    assert.notEqual(loc.pathname, '/checkout');
    assert.equal(loc.pathname, '/pembeli/login');
    assert.equal(loc.searchParams.get('error'), 'auth_failed');
  });

  await t.test('4.3 Callback rejects cross-profile identity', async () => {
    const mockClient = {
      auth: {
        exchangeCodeForSession: async () => ({
          data: {
            user: { id: USER_A },
            session: {
              access_token: 'valid-tok',
              refresh_token: 'valid-ref',
              expires_in: 3600,
              token_type: 'bearer',
              user: { id: USER_A },
            },
          },
          error: null,
        }),
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: USER_B, role: null }, error: null }), // Mismatched user id B
          }),
        }),
      }),
    };
    const route = loadRoute(mockClient);
    const req = createMockRequest('https://course.test/auth/callback?code=synth-code&next=%2Fcheckout%3Fprogram%3Dp');
    const res = await route.GET(req);
    const loc = new URL(res.headers.get('location'));
    assert.notEqual(loc.pathname, '/checkout');
    assert.equal(loc.pathname, '/pembeli/login');
    assert.equal(loc.searchParams.get('error'), 'profile_unavailable');
  });

  await t.test('4.4 Callback redirects to safe next on valid exchange and canonical profile', async () => {
    const mockClient = {
      auth: {
        exchangeCodeForSession: async () => ({
          data: {
            user: { id: USER_A },
            session: {
              access_token: 'valid-tok',
              refresh_token: 'valid-ref',
              expires_in: 3600,
              token_type: 'bearer',
              user: { id: USER_A },
            },
          },
          error: null,
        }),
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: USER_A, role: null }, error: null }),
          }),
        }),
      }),
    };
    const route = loadRoute(mockClient);
    const req = createMockRequest('https://course.test/auth/callback?code=valid-code&next=%2Fpembeli%2Fkelas-saya');
    const res = await route.GET(req);
    const loc = new URL(res.headers.get('location'));
    assert.equal(loc.pathname, '/pembeli/kelas-saya');
  });

  await t.test('4.5 Callback rejects exchange session with incomplete Session (e.g. session: {})', async () => {
    const mockClient = {
      auth: {
        exchangeCodeForSession: async () => ({
          data: { user: { id: USER_A }, session: {} },
          error: null,
        }),
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
    };
    const route = loadRoute(mockClient);
    const req = createMockRequest('https://course.test/auth/callback?code=synth-code&next=%2Fcheckout');
    const res = await route.GET(req);
    const loc = new URL(res.headers.get('location'));
    assert.equal(loc.pathname, '/pembeli/login');
    assert.equal(loc.searchParams.get('error'), 'auth_failed');
  });

  await t.test('4.6 Callback rejects exchange session where session.user.id !== exchange user.id', async () => {
    const mockClient = {
      auth: {
        exchangeCodeForSession: async () => ({
          data: {
            user: { id: USER_A },
            session: {
              access_token: 'valid-tok',
              refresh_token: 'valid-ref',
              expires_in: 3600,
              token_type: 'bearer',
              user: { id: USER_B }, // mismatch
            },
          },
          error: null,
        }),
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
    };
    const route = loadRoute(mockClient);
    const req = createMockRequest('https://course.test/auth/callback?code=synth-code&next=%2Fcheckout');
    const res = await route.GET(req);
    const loc = new URL(res.headers.get('location'));
    assert.equal(loc.pathname, '/pembeli/login');
    assert.equal(loc.searchParams.get('error'), 'auth_failed');
  });
});

// ====================================================================
// SUITE 5: UI & Client Integration Static & Behavioral Invariants
// ====================================================================
test('SUITE 5: UI & Client Integration Static & Behavioral Invariants', async (t) => {
  const loginPageSource = fs.readFileSync('src/app/[locale]/(marketing)/pembeli/login/page.tsx', 'utf8');
  const registerPageSource = fs.readFileSync('src/app/[locale]/(marketing)/pembeli/register/page.tsx', 'utf8');
  const modalSource = fs.readFileSync('src/components/marketing/sections/CheckoutLoginModal.tsx', 'utf8');

  await t.test('5.1 (Static) No @react-oauth/google or signInWithIdToken dependency in marketing auth entrypoints', () => {
    assert.equal(loginPageSource.includes('@react-oauth/google'), false);
    assert.equal(registerPageSource.includes('@react-oauth/google'), false);
    assert.equal(modalSource.includes('@react-oauth/google'), false);
    assert.equal(loginPageSource.includes('signInWithIdToken'), false);
    assert.equal(registerPageSource.includes('signInWithIdToken'), false);
  });

  await t.test('5.2 (Static) Neither login, register, nor modal calls ensure_marketing_profile RPC', () => {
    assert.equal(loginPageSource.includes("rpc('ensure_marketing_profile')"), false);
    assert.equal(registerPageSource.includes("rpc('ensure_marketing_profile')"), false);
    assert.equal(modalSource.includes("rpc('ensure_marketing_profile')"), false);
  });

  await t.test('5.3 (Static) Active next-intl locale is bound to target and crosslink builders in login and register', () => {
    assert.match(loginPageSource, /useLocale\(\)/);
    assert.match(registerPageSource, /useLocale\(\)/);
    assert.match(modalSource, /useLocale\(\)/);
  });

  await t.test('5.4 (Static) Shared buildMarketingAuthTarget contract is used across login, register, and modal', () => {
    assert.match(loginPageSource, /buildMarketingAuthTarget\(/);
    assert.match(registerPageSource, /buildMarketingAuthTarget\(/);
    assert.match(modalSource, /buildMarketingAuthTarget\(/);
  });
});
