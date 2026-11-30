/**
 * tests/lms-login-auth.test.cjs
 * Behavioral, security & static invariant tests for LMS Login, Google OAuth, and role redirect fixes.
 *
 * Offline harness using Node.js built-in `node:test` and `node:assert/strict`.
 * Zero live network, zero live DB, zero .env reads.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');

const ROOT = path.resolve(__dirname, '..');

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
    if (id === '@/lib/lms-auth-redirect') {
      return loadTsModule('src/lib/lms-auth-redirect.ts', mocks, env);
    }
    if (id === '@/lib/marketing-auth-flow') {
      return loadTsModule('src/lib/marketing-auth-flow.ts', mocks, env);
    }
    if (id === '@/lib/marketing-return-path') {
      return loadTsModule('src/lib/marketing-return-path.ts', mocks, env);
    }
    if (id.startsWith('@/')) {
      const tsPath = 'src/' + id.slice(2) + '.ts';
      const tsxPath = 'src/' + id.slice(2) + '.tsx';
      return loadTsModule(tsPath, mocks, env) || loadTsModule(tsxPath, mocks, env);
    }
    if (id.startsWith('.')) {
      const baseDir = path.posix.dirname(relativePath);
      const joined = path.posix.normalize(path.posix.join(baseDir, id));
      return (
        loadTsModule(joined + '.ts', mocks, env) ||
        loadTsModule(joined + '.tsx', mocks, env)
      );
    }
    return require(id);
  };

  const fn = new Function('module', 'exports', 'require', 'process', transpiled.outputText);
  fn(m, m.exports, customRequire, { env: { ...process.env, ...env } });
  return m.exports;
}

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
  redirect: (url) => ({
    status: 307,
    headers: new Headers({ location: String(url) }),
    cookies: createMockCookies(),
  }),
};

function createMockRequest(url, headers = {}) {
  return {
    url,
    nextUrl: new NextURLMock(url),
    cookies: createMockCookies(),
    headers: new Headers(headers),
  };
}

function generateUuid(index) {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const USER_A = generateUuid(1);
const USER_B = generateUuid(2);

function createValidSession(userId = USER_A) {
  return {
    access_token: 'valid-access-tok',
    refresh_token: 'valid-refresh-tok',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: userId },
  };
}

// ====================================================================
// SUITE 1: Pure helper - sanitizeLmsNextPath & resolveLmsCallbackOrigin
// ====================================================================
test('SUITE 1: Pure helper sanitizeLmsNextPath, resolveLmsCallbackOrigin & buildLmsOAuthCallbackUrl', async (t) => {
  const redirectLib = loadTsModule('src/lib/lms-auth-redirect.ts');
  assert.ok(redirectLib, 'src/lib/lms-auth-redirect.ts must exist');

  await t.test('1.1 sanitizeLmsNextPath rejects non-strings, empty, control chars, backslashes, open redirects, schemes, @, /api/, /auth/', () => {
    const invalidInputs = [
      null,
      undefined,
      123,
      {},
      '',
      '   ',
      'admin',
      '/admin\x00',
      '/admin\r\nevil',
      '/admin\t',
      '/admin\x7f',
      '//evil.com',
      '///evil.com',
      '/\\evil.com',
      '\\evil.com',
      '/%5cevil.com',
      '/%5Cevil.com',
      '/%2f/evil.com',
      '/%2f%2fevil.com',
      'https://evil.com/admin',
      'http://localhost:3000/admin',
      'javascript:alert(1)',
      'data:text/html,hi',
      '//@evil.com',
      '/admin@evil.com',
      '/%40evil.com',
      '/api',
      '/api/auth/session',
      '/auth',
      '/auth/callback',
      '/auth/lms-callback',
      '/admin/../api/secret',
      '/admin/../auth/callback',
    ];

    for (const raw of invalidInputs) {
      assert.equal(
        redirectLib.sanitizeLmsNextPath(raw),
        null,
        `Expected null for unsafe input: ${String(raw)}`
      );
    }
  });

  await t.test('1.2 sanitizeLmsNextPath accepts valid same-origin paths and preserves safe query strings', () => {
    assert.equal(redirectLib.sanitizeLmsNextPath('/'), '/');
    assert.equal(redirectLib.sanitizeLmsNextPath('/admin'), '/admin');
    assert.equal(redirectLib.sanitizeLmsNextPath('/admin/users?page=2'), '/admin/users?page=2');
    assert.equal(redirectLib.sanitizeLmsNextPath('/mentor/batches/b-1'), '/mentor/batches/b-1');
    assert.equal(redirectLib.sanitizeLmsNextPath('/siswa'), '/siswa');
    assert.equal(redirectLib.sanitizeLmsNextPath('/profile'), '/profile');
    assert.equal(
      redirectLib.sanitizeLmsNextPath('/checkout?program=web&tier=complete'),
      '/checkout?program=web&tier=complete'
    );
  });

  await t.test('1.3 resolveLmsCallbackOrigin enforces strict production and dev rules', () => {
    // Production requires valid https NEXT_PUBLIC_SITE_URL
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin('https://e17course.com', 'production', 'e17course.com', 'https://e17course.com'),
      'https://e17course.com'
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin(undefined, 'production', 'localhost', 'http://localhost:3000'),
      null
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin('http://localhost:3000', 'production', 'localhost', 'http://localhost:3000'),
      null
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin('https://user:pass@e17course.com', 'production', 'e17course.com', 'https://e17course.com'),
      null
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin('https://e17course.com/subpath', 'production', 'e17course.com', 'https://e17course.com'),
      null
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin('https://e17course.com?q=1', 'production', 'e17course.com', 'https://e17course.com'),
      null
    );

    // Development accepts http://localhost or http://127.0.0.1 and falls back only to localhost / 127.0.0.1
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin('http://localhost:3000', 'development', 'localhost', 'http://localhost:3000'),
      'http://localhost:3000'
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin('http://127.0.0.1:3000', 'development', '127.0.0.1', 'http://127.0.0.1:3000'),
      'http://127.0.0.1:3000'
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin(undefined, 'development', 'localhost', 'http://localhost:3000'),
      'http://localhost:3000'
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin(undefined, 'development', '127.0.0.1', 'http://127.0.0.1:3000'),
      'http://127.0.0.1:3000'
    );
    assert.equal(
      redirectLib.resolveLmsCallbackOrigin(undefined, 'development', 'evil.com', 'https://evil.com'),
      null
    );
  });

  await t.test('1.4 buildLmsOAuthCallbackUrl produces /auth/lms-callback and safely encodes valid next', () => {
    assert.equal(
      redirectLib.buildLmsOAuthCallbackUrl('https://e17course.com', null),
      'https://e17course.com/auth/lms-callback'
    );
    assert.equal(
      redirectLib.buildLmsOAuthCallbackUrl('https://e17course.com', '//evil.com'),
      'https://e17course.com/auth/lms-callback'
    );
    assert.equal(
      redirectLib.buildLmsOAuthCallbackUrl('http://localhost:3000', '/admin/users?page=2'),
      'http://localhost:3000/auth/lms-callback?next=%2Fadmin%2Fusers%3Fpage%3D2'
    );
    assert.throws(() => redirectLib.buildLmsOAuthCallbackUrl('javascript:alert(1)', '/admin'));
    assert.throws(() => redirectLib.buildLmsOAuthCallbackUrl('https://u:p@e17.test', '/admin'));
  });
});

// ====================================================================
// SUITE 2: Role-based destination & anti-escalation routing
// ====================================================================
test('SUITE 2: resolveLmsPostLoginDestination role routing and privilege escalation prevention', async (t) => {
  const redirectLib = loadTsModule('src/lib/lms-auth-redirect.ts');
  assert.ok(redirectLib, 'src/lib/lms-auth-redirect.ts must exist');

  await t.test('2.1 admin / superadmin / super_admin route to /admin or permitted /admin|/profile next', () => {
    for (const role of ['admin', 'superadmin', 'super_admin']) {
      assert.equal(redirectLib.resolveLmsPostLoginDestination(role), '/admin');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(role, '/admin/students'), '/admin/students');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(role, '/profile'), '/profile');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(role, '/mentor'), '/admin');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(role, '/siswa'), '/admin');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(role, '/admin-evil'), '/admin');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(role, '//evil.com'), '/admin');
    }
  });

  await t.test('2.2 mentor routes to /mentor or permitted /mentor|/profile next', () => {
    assert.equal(redirectLib.resolveLmsPostLoginDestination('mentor'), '/mentor');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('mentor', '/mentor/batches/1'), '/mentor/batches/1');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('mentor', '/profile'), '/profile');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('mentor', '/admin'), '/mentor');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('mentor', '/siswa'), '/mentor');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('mentor', '/mentor-evil'), '/mentor');
  });

  await t.test('2.3 siswa without explicit next lands on /siswa and honors /siswa, /pembeli/, /profile without admin/mentor escalation', () => {
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa'), '/siswa');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', null, 'en'), '/siswa');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '//evil.com'), '/siswa');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/checkout?program=p&tier=complete'), '/checkout?program=p&tier=complete');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', `/siswa/courses?batch=30000000-0000-4000-8000-000000000002`), '/siswa/courses?batch=30000000-0000-4000-8000-000000000002');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/siswa'), '/siswa');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/siswa/courses'), '/siswa/courses');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/pembeli/akun'), '/pembeli/akun');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/profile'), '/profile');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/admin'), '/pembeli/kelas-saya');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/mentor'), '/pembeli/kelas-saya');
    assert.equal(redirectLib.resolveLmsPostLoginDestination('siswa', '/siswa-evil'), '/pembeli/kelas-saya');
  });

  await t.test('2.4 buyer (role: null) routes safely and never reaches /admin, /mentor, or /siswa', () => {
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null), '/pembeli/kelas-saya');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/pembeli/akun'), '/pembeli/akun');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/checkout?program=web'), '/checkout?program=web');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/belajar-mandiri/web'), '/belajar-mandiri/web');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/program/web'), '/program/web');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/'), '/');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/admin'), '/pembeli/kelas-saya');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/mentor'), '/pembeli/kelas-saya');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '/siswa'), '/pembeli/kelas-saya');
    assert.equal(redirectLib.resolveLmsPostLoginDestination(null, '//evil.com'), '/pembeli/kelas-saya');
  });

  await t.test('students and buyers share the marketing allowlist, basket validation and locale fallback', () => {
    const resolve = redirectLib.resolveLmsPostLoginDestination;
    const modules = Array.from({ length: 50 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`).join(',');
    for (const role of [null, 'siswa']) {
      const result = new URL(resolve(role, `/en/checkout?program=web&tier=complete&modules=${modules}`), 'https://course.test');
      assert.equal(result.pathname, '/en/checkout');
      assert.equal(result.searchParams.get('program'), 'web');
      assert.equal(result.searchParams.get('tier'), 'complete');
      assert.equal(result.searchParams.get('modules'), modules);
      assert.equal(resolve(role, '/pembeli/login'), '/pembeli/kelas-saya');
      assert.equal(resolve(role, '/en/program-preview'), '/en/pembeli/kelas-saya');
      assert.equal(resolve(role, '/checkout?program=p&PROGRAM=q&tier=complete'), '/pembeli/kelas-saya');
      assert.equal(resolve(role, '/checkout?program=p&tier=complete&price=1'), '/checkout?program=p&tier=complete');
      assert.equal(resolve(role, '/en/program/web'), '/en/program/web');
    }
    assert.equal(resolve(null, '/en/siswa/courses'), '/en/pembeli/kelas-saya');
    assert.equal(resolve('siswa', '/siswa/courses'), '/siswa/courses');
  });

  await t.test('2.5 unknown or malformed roles fail closed to /pembeli/kelas-saya ignoring next', () => {
    for (const badRole of [undefined, '', 'owner', 'guest', 123, {}]) {
      assert.equal(redirectLib.resolveLmsPostLoginDestination(badRole, '/admin'), '/pembeli/kelas-saya');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(badRole, '/mentor'), '/pembeli/kelas-saya');
      assert.equal(redirectLib.resolveLmsPostLoginDestination(badRole, '/siswa'), '/pembeli/kelas-saya');
    }
  });
});

// ====================================================================
// SUITE 3: src/app/auth/lms-callback/route.ts Behavioral Probes
// ====================================================================
test('SUITE 3: LMS OAuth Callback Route Handler Behavioral Probes', async (t) => {
  function loadCallback(mockClient, env = { NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://course.test' }) {
    return loadTsModule(
      'src/app/auth/lms-callback/route.ts',
      {
        '@supabase/ssr': { createServerClient: () => mockClient },
        'next/server': { NextResponse: NextResponseMock },
        'next/headers': { cookies: async () => createMockCookies() },
      },
      env
    );
  }

  await t.test('3.1 Returns HTTP 500 when NEXT_PUBLIC_SITE_URL is missing in production', async () => {
    const route = loadCallback({}, { NODE_ENV: 'production' });
    assert.ok(route && typeof route.GET === 'function', 'lms-callback route GET handler must exist');
    const res = await route.GET(createMockRequest('https://evil.test/auth/lms-callback?code=abc'));
    assert.equal(res.status, 500);
    assert.equal(res.headers.has('location'), false);
  });

  await t.test('3.2 Missing code redirects to /login?error=auth_failed preserving safe next', async () => {
    const route = loadCallback({});
    const res = await route.GET(createMockRequest('https://course.test/auth/lms-callback?next=%2Fadmin'));
    const loc = new URL(res.headers.get('location'));
    assert.equal(loc.pathname, '/login');
    assert.equal(loc.searchParams.get('error'), 'auth_failed');
    assert.equal(loc.searchParams.get('next'), '/admin');

    const resUnsafe = await route.GET(createMockRequest('https://course.test/auth/lms-callback?next=%2F%2Fevil.com'));
    const locUnsafe = new URL(resUnsafe.headers.get('location'));
    assert.equal(locUnsafe.pathname, '/login');
    assert.equal(locUnsafe.searchParams.get('error'), 'auth_failed');
    assert.equal(locUnsafe.searchParams.get('next'), null);
  });

  await t.test('3.3 Bad code exchange or mismatched getUser redirects to /login?error=auth_failed', async () => {
    const badExchangeRoute = loadCallback({
      auth: {
        exchangeCodeForSession: async () => ({
          data: { user: null, session: null },
          error: { message: 'invalid_grant' },
        }),
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
    });
    const res1 = await badExchangeRoute.GET(createMockRequest('https://course.test/auth/lms-callback?code=bad&next=%2Fadmin'));
    const loc1 = new URL(res1.headers.get('location'));
    assert.equal(loc1.pathname, '/login');
    assert.equal(loc1.searchParams.get('error'), 'auth_failed');

    const mismatchUserRoute = loadCallback({
      auth: {
        exchangeCodeForSession: async () => ({
          data: { user: { id: USER_A }, session: createValidSession(USER_A) },
          error: null,
        }),
        getUser: async () => ({ data: { user: { id: USER_B } }, error: null }),
      },
    });
    const res2 = await mismatchUserRoute.GET(createMockRequest('https://course.test/auth/lms-callback?code=ok'));
    const loc2 = new URL(res2.headers.get('location'));
    assert.equal(loc2.pathname, '/login');
    assert.equal(loc2.searchParams.get('error'), 'auth_failed');

    const incompleteSessionRoute = loadCallback({
      auth: {
        exchangeCodeForSession: async () => ({
          data: { user: { id: USER_A }, session: {} },
          error: null,
        }),
        getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
      },
    });
    const res3 = await incompleteSessionRoute.GET(createMockRequest('https://course.test/auth/lms-callback?code=ok'));
    const loc3 = new URL(res3.headers.get('location'));
    assert.equal(loc3.pathname, '/login');
    assert.equal(loc3.searchParams.get('error'), 'auth_failed');

    const devUntrustedRoute = loadCallback({}, { NODE_ENV: 'development' });
    const res4 = await devUntrustedRoute.GET(createMockRequest('https://evil.test/auth/lms-callback?code=ok'));
    assert.equal(res4.status, 500);
  });

  await t.test('3.4 Missing or mismatched public.users profile redirects to /login?error=profile_unavailable', async () => {
    for (const profileResult of [
      { data: null, error: null },
      { data: null, error: { message: 'db error' } },
      { data: { id: USER_B, role: 'admin' }, error: null },
      { data: { id: USER_A }, error: null },
    ]) {
      const route = loadCallback({
        auth: {
          exchangeCodeForSession: async () => ({
            data: { user: { id: USER_A }, session: createValidSession(USER_A) },
            error: null,
          }),
          getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => profileResult,
            }),
          }),
        }),
      });
      const res = await route.GET(createMockRequest('https://course.test/auth/lms-callback?code=ok&next=%2Fadmin'));
      const loc = new URL(res.headers.get('location'));
      assert.equal(loc.pathname, '/login');
      assert.equal(loc.searchParams.get('error'), 'profile_unavailable');
    }
  });

  await t.test('3.5 Role-based redirects for admin/superadmin/super_admin, mentor, siswa, and buyer (null)', async () => {
    const cases = [
      { role: 'admin', next: '', expected: '/admin' },
      { role: 'superadmin', next: '%2Fadmin%2Fusers', expected: '/admin/users' },
      { role: 'super_admin', next: '%2Fsiswa', expected: '/admin' },
      { role: 'mentor', next: '', expected: '/mentor' },
      { role: 'mentor', next: '%2Fmentor%2Fbatches', expected: '/mentor/batches' },
      { role: 'mentor', next: '%2Fadmin', expected: '/mentor' },
      { role: 'siswa', next: '', expected: '/siswa' },
      { role: 'siswa', next: '%2Fsiswa', expected: '/siswa' },
      { role: 'siswa', next: '%2Fadmin', expected: '/pembeli/kelas-saya' },
      { role: null, next: '', expected: '/pembeli/kelas-saya' },
      { role: null, next: '%2Fcheckout%3Fprogram%3Dweb', expected: '/checkout?program=web' },
      { role: null, next: '%2Fadmin', expected: '/pembeli/kelas-saya' },
    ];

    for (const tc of cases) {
      const route = loadCallback({
        auth: {
          exchangeCodeForSession: async () => ({
            data: { user: { id: USER_A }, session: createValidSession(USER_A) },
            error: null,
          }),
          getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: USER_A, role: tc.role }, error: null }),
            }),
          }),
        }),
      });
      const query = tc.next ? `?code=valid-code&next=${tc.next}` : '?code=valid-code';
      const res = await route.GET(createMockRequest(`https://course.test/auth/lms-callback${query}`));
      const loc = new URL(res.headers.get('location'));
      assert.equal(
        loc.pathname + loc.search,
        tc.expected,
        `Role ${String(tc.role)} with next=${tc.next} should redirect to ${tc.expected}`
      );
    }
  });
});

// ====================================================================
// SUITE 4: src/app/(auth)/login/actions.ts Behavioral Probes
// ====================================================================
test('SUITE 4: LMS Login Server Action Behavioral Probes', async (t) => {
  function loadActions(mockSupabase, captured = {}) {
    return loadTsModule('src/app/(auth)/login/actions.ts', {
      '@/utils/supabase/server': {
        createClient: async (cookieMaxAge) => {
          captured.cookieMaxAge = cookieMaxAge;
          return mockSupabase;
        },
      },
    });
  }

  function makeForm(fields) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && v !== null) fd.set(k, v);
    }
    return fd;
  }

  await t.test('4.1 Rejects empty email/password and invalid credentials', async () => {
    let signInCalls = 0;
    const actions = loadActions({
      auth: {
        signInWithPassword: async () => {
          signInCalls++;
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        },
      },
    });

    const emptyRes = await actions.login(null, makeForm({ email: '', password: '' }));
    assert.equal(emptyRes.success, false);
    assert.equal(emptyRes.redirectUrl, null);
    assert.equal(signInCalls, 0);

    const badCredsRes = await actions.login(null, makeForm({ email: 'user@test.invalid', password: 'wrong' }));
    assert.equal(badCredsRes.success, false);
    assert.equal(badCredsRes.redirectUrl, null);
    assert.equal(signInCalls, 1);

    const missingProfileActions = loadActions({
      auth: {
        signInWithPassword: async () => ({
          data: { user: { id: USER_A }, session: createValidSession(USER_A) },
          error: null,
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({ data: null, error: { message: 'not found' } }),
          }),
        }),
      }),
    });
    const missingProfileRes = await missingProfileActions.login(
      null,
      makeForm({ email: 'user@test.invalid', password: 'password123' })
    );
    assert.equal(missingProfileRes.success, false);
    assert.equal(missingProfileRes.redirectUrl, null);
  });

  await t.test('exact batch survives the anonymous redirect and password login only for siswa', async () => {
    const middleware = loadTsModule('src/utils/supabase/middleware.ts', {
      '@supabase/ssr': { createServerClient: () => ({ auth: {
        getUser: async () => ({ data: { user: null }, error: null }),
      } }) },
      'next/server': { NextResponse: NextResponseMock },
    });
    const exact = `/siswa/courses?batch=${generateUuid(42)}`;
    const response = await middleware.updateSession(createMockRequest(`https://course.test${exact}`));
    const next = new URL(response.headers.get('location')).searchParams.get('next');
    for (const [role, expected] of [['siswa', exact], ['mentor', '/mentor'], [null, '/pembeli/kelas-saya']]) {
      const actions = loadActions({
        auth: { signInWithPassword: async () => ({
          data: { user: { id: USER_A }, session: createValidSession(USER_A) }, error: null,
        }) },
        from: () => ({ select: () => ({ eq: () => ({
          single: async () => ({ data: { id: USER_A, role }, error: null }),
        }) }) }),
      });
      const submit = (target) => actions.login(null, makeForm({ email: 'user@test.invalid', password: 'dummy', next: target }));
      assert.equal((await submit(next)).redirectUrl, expected);
      if (role !== 'siswa') continue;
      for (const unsafe of ['//evil.test?batch=id', '/siswa/%5c?batch=id', '%68ttps%3a%2f%2fevil.test', '/admin/batches?batch=id']) {
        // Unsafe next is discarded (no explicit safe next => /siswa); a safe but foreign LMS area keeps the buyer fallback.
        assert.equal((await submit(unsafe)).redirectUrl, unsafe.startsWith('/admin') ? '/pembeli/kelas-saya' : '/siswa');
      }
    }
  });

  await t.test('4.2 Honors remember-me cookieMaxAge and routes per role + safe next', async () => {
    const cases = [
      { role: 'admin', next: '/admin/batches', remember: 'on', expectedMaxAge: 8 * 60 * 60, expectedUrl: '/admin/batches' },
      { role: 'superadmin', next: '', remember: undefined, expectedMaxAge: undefined, expectedUrl: '/admin' },
      { role: 'super_admin', next: '/siswa', remember: undefined, expectedMaxAge: undefined, expectedUrl: '/admin' },
      { role: 'mentor', next: '/mentor/projects', remember: undefined, expectedMaxAge: undefined, expectedUrl: '/mentor/projects' },
      { role: 'siswa', next: '/siswa', remember: 'on', expectedMaxAge: 8 * 60 * 60, expectedUrl: '/siswa' },
      { role: 'siswa', next: '', remember: undefined, expectedMaxAge: undefined, expectedUrl: '/siswa' },
      { role: 'siswa', next: '/admin', remember: undefined, expectedMaxAge: undefined, expectedUrl: '/pembeli/kelas-saya' },
      { role: null, next: '/', remember: undefined, expectedMaxAge: undefined, expectedUrl: '/' },
      { role: null, next: '/admin', remember: undefined, expectedMaxAge: undefined, expectedUrl: '/pembeli/kelas-saya' },
    ];

    for (const tc of cases) {
      const captured = {};
      const actions = loadActions(
        {
          auth: {
            signInWithPassword: async () => ({
              data: { user: { id: USER_A }, session: createValidSession(USER_A) },
              error: null,
            }),
          },
          from: () => ({
            select: () => ({
              eq: () => ({
                single: async () => ({ data: { id: USER_A, role: tc.role }, error: null }),
              }),
            }),
          }),
        },
        captured
      );

      const res = await actions.login(
        null,
        makeForm({
          email: 'user@test.invalid',
          password: 'password123',
          next: tc.next,
          'remember-me': tc.remember,
        })
      );
      assert.equal(captured.cookieMaxAge, tc.expectedMaxAge);
      assert.equal(res.success, true);
      assert.equal(res.error, null);
      assert.equal(res.redirectUrl, tc.expectedUrl);
    }
  });
});

// ====================================================================
// SUITE 5: src/app/(auth)/login/page.tsx Static & Behavioral Probes
// ====================================================================
test('SUITE 5: LMS Login Page Static Invariants & Behavioral Probes', async (t) => {
  const loginPagePath = path.resolve(ROOT, 'src/app/(auth)/login/page.tsx');
  const loginPageSource = fs.readFileSync(loginPagePath, 'utf8');

  await t.test('5.1 (Static) No admin_users, signInWithIdToken, or @react-oauth/google references', () => {
    assert.equal(loginPageSource.includes('admin_users'), false, 'Must NOT query admin_users');
    assert.equal(loginPageSource.includes('signInWithIdToken'), false, 'Must NOT call signInWithIdToken');
    assert.equal(loginPageSource.includes('@react-oauth/google'), false, 'Must NOT import @react-oauth/google');
  });

  function createLoginHarness({
    searchParams = new URLSearchParams(),
    mockSupabase = {},
    mockWindow = { location: { origin: 'https://course.test', href: '' } },
  } = {}) {
    const stateStore = new Map();
    let stateCursor = 0;
    const navigationCalls = [];

    const harnessReact = {
      ...React,
      useState: (init) => {
        const idx = stateCursor++;
        if (!stateStore.has(idx)) {
          stateStore.set(idx, typeof init === 'function' ? init() : init);
        }
        const setter = (val) => {
          const next = typeof val === 'function' ? val(stateStore.get(idx)) : val;
          stateStore.set(idx, next);
        };
        return [stateStore.get(idx), setter];
      },
      useActionState: (_action, initial) => [initial, () => {}, false],
      useTransition: () => [false, (cb) => cb()],
      useEffect: () => {},
      Suspense: ({ children }) => children,
    };

    const mocks = {
      react: harnessReact,
      'next/link': (props) => React.createElement('a', props, props.children),
      'next/navigation': {
        useRouter: () => ({
          push: (u) => navigationCalls.push(['push', u]),
          refresh: () => navigationCalls.push(['refresh']),
        }),
        useSearchParams: () => searchParams,
      },
      '@supabase/ssr': {
        createBrowserClient: () => mockSupabase,
      },
      'lucide-react': new Proxy({}, { get: () => (props) => React.createElement('svg', props) }),
      '@/components/ui/button': {
        Button: (props) => React.createElement('button', props, props.children),
      },
      '@/components/ui/input': {
        Input: (props) => React.createElement('input', props),
      },
      './actions': {
        login: async () => ({ error: null, success: false, redirectUrl: null }),
      },
    };

    function loadPage() {
      const transpiled = ts.transpileModule(loginPageSource, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.React,
          esModuleInterop: true,
        },
      }).outputText;
      const m = { exports: {} };
      const customRequire = (id) => {
        if (Object.hasOwn(mocks, id)) return mocks[id];
        if (id === '@/lib/lms-auth-redirect') return loadTsModule('src/lib/lms-auth-redirect.ts', mocks);
        if (id === '@/lib/google-oauth') return loadTsModule('src/lib/google-oauth.ts', mocks);
        if (id === '@/lib/marketing-auth-flow') return loadTsModule('src/lib/marketing-auth-flow.ts', mocks);
        if (id === '@/lib/marketing-return-path') return loadTsModule('src/lib/marketing-return-path.ts', mocks);
        return require(id);
      };
      const fn = new Function('module', 'exports', 'require', 'React', 'process', 'window', transpiled);
      fn(m, m.exports, customRequire, harnessReact, { env: { ...process.env } }, mockWindow);
      return m.exports;
    }

    function expand(node) {
      if (node == null || typeof node !== 'object') return node;
      if (Array.isArray(node)) return node.map(expand);
      if (typeof node.type === 'function') return expand(node.type(node.props || {}));
      return { ...node, props: { ...node.props, children: expand(node.props?.children) } };
    }

    function render() {
      stateCursor = 0;
      const mod = loadPage();
      return expand(mod.default());
    }

    return { render, navigationCalls, mockWindow };
  }

  function collectNodes(node) {
    if (node == null || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(collectNodes);
    return [node, ...collectNodes(node.props?.children)];
  }

  function extractText(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (Array.isArray(node)) return node.map(extractText).join(' ');
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    return extractText(node.props?.children);
  }

  await t.test('5.2 Google OAuth button navigates to /api/auth/google?flow=lms preserving safe next, and handles navigation error', async () => {
    const harness = createLoginHarness({
      searchParams: new URLSearchParams('next=%2Fadmin'),
    });

    let tree = harness.render();
    const googleBtn = collectNodes(tree).find(
      (n) => n.type === 'button' && n.props?.type === 'button' && /Lanjutkan dengan Google/.test(extractText(n))
    );
    assert.ok(googleBtn, '"Lanjutkan dengan Google" button must render');

    await googleBtn.props.onClick();
    assert.equal(harness.mockWindow.location.href, '/api/auth/google?flow=lms&next=%2Fadmin');

    // Unsafe next is stripped cleanly
    const unsafeHarness = createLoginHarness({
      searchParams: new URLSearchParams('next=%2F%2Fevil.com'),
    });
    const unsafeBtn = collectNodes(unsafeHarness.render()).find(
      (n) => n.type === 'button' && n.props?.type === 'button' && /Lanjutkan dengan Google/.test(extractText(n))
    );
    await unsafeBtn.props.onClick();
    assert.equal(unsafeHarness.mockWindow.location.href, '/api/auth/google?flow=lms');

    // Navigation assign success & thrown exception resets loading state and displays error
    let assignedUrl = null;
    const assignHarness = createLoginHarness({
      searchParams: new URLSearchParams('next=%2Fmentor'),
      mockWindow: {
        location: {
          origin: 'https://course.test',
          assign: (url) => {
            assignedUrl = url;
          },
        },
      },
    });
    const assignBtn = collectNodes(assignHarness.render()).find(
      (n) => n.type === 'button' && n.props?.type === 'button' && /Lanjutkan dengan Google/.test(extractText(n))
    );
    await assignBtn.props.onClick();
    assert.equal(assignedUrl, '/api/auth/google?flow=lms&next=%2Fmentor');

    const throwHarness = createLoginHarness({
      searchParams: new URLSearchParams('next=%2Fadmin'),
      mockWindow: {
        location: {
          origin: 'https://course.test',
          assign: () => {
            throw new Error('navigation failed');
          },
        },
      },
    });
    let throwTree = throwHarness.render();
    const throwBtn = collectNodes(throwTree).find(
      (n) => n.type === 'button' && n.props?.type === 'button' && /Lanjutkan dengan Google/.test(extractText(n))
    );
    await throwBtn.props.onClick();
    throwTree = throwHarness.render();
    const googleBtnAfter = collectNodes(throwTree).find(
      (n) => n.type === 'button' && n.props?.type === 'button' && /Lanjutkan dengan Google/.test(extractText(n))
    );
    assert.equal(googleBtnAfter.props.disabled, false);
    assert.match(extractText(throwTree), /Terjadi kesalahan saat memulai autentikasi Google/);
  });

  await t.test('5.3 Displays friendly errors for ?error=auth_failed, ?error=profile_unavailable, and ?error=google_not_configured', () => {
    const h1 = createLoginHarness({ searchParams: new URLSearchParams('error=auth_failed') });
    assert.match(extractText(h1.render()), /Autentikasi.*gagal/i);

    const h2 = createLoginHarness({ searchParams: new URLSearchParams('error=profile_unavailable') });
    assert.match(extractText(h2.render()), /Profil akun belum/i);

    const h3 = createLoginHarness({ searchParams: new URLSearchParams('error=google_not_configured') });
    assert.match(
      extractText(h3.render()),
      /Autentikasi Google belum dikonfigurasi pada server\. Gunakan login email atau hubungi pengelola\./
    );
  });

  await t.test('5.4 Passes sanitized next hidden input in form and shows register + forgot-password links', () => {
    const hSafe = createLoginHarness({ searchParams: new URLSearchParams('next=%2Fadmin') });
    const treeSafe = hSafe.render();
    const nodesSafe = collectNodes(treeSafe);
    const hiddenNext = nodesSafe.find((n) => n.type === 'input' && n.props?.type === 'hidden' && n.props?.name === 'next');
    assert.ok(hiddenNext, 'Hidden next input must exist');
    assert.equal(hiddenNext.props.value, '/admin');

    const registerLink = nodesSafe.find((n) => n.type === 'a' && n.props?.href === '/pembeli/register');
    assert.ok(registerLink, 'Link to /pembeli/register must exist');
    assert.match(extractText(treeSafe), /Belum punya akun\?/);
    assert.match(extractText(registerLink), /Daftar akun pembeli/);

    const forgotLink = nodesSafe.find((n) => n.type === 'a' && n.props?.href === '/forgot-password');
    assert.ok(forgotLink, 'Link to /forgot-password must be preserved');

    const hUnsafe = createLoginHarness({ searchParams: new URLSearchParams('next=%2F%2Fevil.com') });
    const nodesUnsafe = collectNodes(hUnsafe.render());
    const hiddenUnsafe = nodesUnsafe.find((n) => n.type === 'input' && n.props?.type === 'hidden' && n.props?.name === 'next');
    assert.equal(hiddenUnsafe?.props?.value || '', '');
  });
});
