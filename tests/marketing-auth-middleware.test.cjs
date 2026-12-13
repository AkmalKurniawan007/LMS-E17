/**
 * tests/marketing-auth-middleware.test.cjs
 * Behavioral & regression tests for Marketing Auth Middleware & Route Classification
 *
 * Offline, zero live DB, zero network.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTsModule(relativePath, mocks = {}, env = {}) {
  const fullPath = path.resolve(ROOT, relativePath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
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
    if (id === '@/lib/lms-auth-redirect') {
      return loadTsModule('src/lib/lms-auth-redirect.ts', mocks, env);
    }
    if (id === '@/lib/session-idle') {
      return loadTsModule('src/lib/session-idle.ts', mocks, env);
    }
    return require(id);
  };

  const fn = new Function('module', 'exports', 'require', 'process', 'fetch', transpiled.outputText);
  fn(m, m.exports, customRequire, { env: { ...process.env, ...env } }, mocks.fetch);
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
  redirect: (url) => ({ status: 307, headers: new Headers({ location: String(url) }), cookies: createMockCookies() }),
};

function createMockRequest(url, headers = {}, cookieValues = {}, method = 'GET') {
  const c = createMockCookies();
  for (const [k, v] of Object.entries(cookieValues)) {
    c.set(k, v);
  }
  return {
    url,
    method,
    nextUrl: new NextURLMock(url),
    cookies: c,
    headers: new Headers(headers),
  };
}

test('buyer auth POST reaches the action; GET and protected route redirects are unchanged', async () => {
  let user = { id: 'synthetic-user' };
  const mw = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: (_url, _key, opts) => {
      opts.cookies.setAll([{ name: 'sb-refreshed', value: 'synthetic', options: { httpOnly: true } }]);
      return {
        auth: { getUser: async () => ({ data: { user }, error: null }) },
        from: () => ({ select: () => ({ eq: () => ({
          single: async () => ({ data: { id: user.id, role: null }, error: null }),
        }) }) }),
      };
    } },
    'next/server': { NextResponse: NextResponseMock },
  });
  const origin = 'https://course.test';
  const target = '/en/checkout?program=p&tier=complete';
  const query = `?next=${encodeURIComponent(target)}`;
  for (const entry of ['login', 'register']) {
    const url = `${origin}/en/pembeli/${entry}${query}`;
    const get = await mw.updateSession(createMockRequest(url));
    assert.equal(get.status, 307);
    assert.equal(get.headers.get('location'), origin + target);
    const post = await mw.updateSession(createMockRequest(url, {}, {}, 'POST'));
    assert.equal(post.status, 200, `${entry}: preserve Server Action POST routing`);
    assert.equal(post.headers.get('location'), null);
    assert.equal(post.cookies.get('sb-refreshed')?.value, 'synthetic');
  }
  assert.equal((await mw.updateSession(createMockRequest(`${origin}/login${query}`, {}, {}, 'POST'))).status, 307);
  user = null;
  const guest = await mw.updateSession(createMockRequest(origin + target, {}, {}, 'POST'));
  assert.equal(guest.status, 307);
  assert.equal(new URL(guest.headers.get('location')).pathname, '/en/pembeli/login');
});

test('anonymous dashboard login nests the exact batch query only on an allowed LMS path', async () => {
  const mw = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: () => ({ auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
    } }) },
    'next/server': { NextResponse: NextResponseMock },
  });
  const origin = 'https://course.test';
  const batch = '30000000-0000-4000-8000-000000000002';
  const target = `/siswa/courses?batch=${batch}&next=ignored`;
  const result = await mw.updateSession(createMockRequest(origin + target));
  const login = new URL(result.headers.get('location'));
  assert.equal(result.status, 307);
  assert.equal(login.origin + login.pathname, origin + '/login');
  assert.deepEqual([...login.searchParams], [['next', target]]);

  const lookalike = await mw.updateSession(createMockRequest(`${origin}/siswa-other?batch=${batch}`));
  assert.equal(new URL(lookalike.headers.get('location')).search, '');
});

test('authenticated GET uses the same session-owned role to select a destination at both entrances', async () => {
  const origin = 'https://course.test';
  let role;
  let profileId = 'synthetic-user';
  const chain = { eq: (_col, id) => { assert.equal(id, 'synthetic-user'); return chain; },
    single: async () => ({ data: { id: profileId, role }, error: null }) };
  const mw = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'synthetic-user' } }, error: null }) },
      from: (table) => { assert.equal(table, 'users'); return { select: () => chain }; },
    }) },
    'next/server': { NextResponse: NextResponseMock },
  });
  for (const entry of ['/login', '/en/pembeli/login']) {
    for (const [canonicalRole, next, expected] of [
      ['admin', '/checkout?program=p&tier=complete', '/admin'],
      ['mentor', '/mentor/batches/1', '/mentor/batches/1'],
      ['siswa', '/en/checkout?program=p&tier=complete', '/en/checkout?program=p&tier=complete'],
      [null, '/en/siswa/courses', '/en/pembeli/kelas-saya'],
      ['siswa', '/pembeli/kelas-saya', '/siswa'],
    ]) {
      role = canonicalRole;
      const request = createMockRequest(`${origin}${entry}?next=${encodeURIComponent(next)}&role=admin`);
      const result = await mw.updateSession(request);
      assert.equal(result.headers.get('location'), origin + expected, `${entry}: ${role}, ${next}`);
    }
  }
  role = 'admin';
  profileId = 'some-other-user';
  const response = await mw.updateSession(createMockRequest(`${origin}/en/pembeli/login?next=/admin`));
  assert.equal(new URL(response.headers.get('location')).searchParams.get('error'), 'profile_unavailable');
});

test('localized buyer reset is public and passes GET and POST through proxy without locale redirects', async () => {
  const { NextRequest } = require('next/server');
  let user;
  let signOuts = 0;
  const mw = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: () => ({ auth: {
      getUser: async () => ({ data: { user }, error: null }),
      signOut: async () => { signOuts++; return { error: null }; },
    } }) },
    'next/server': require('next/server'),
  });
  const { registerHooks } = require('node:module');
  // Next's bundler resolves this extensionless import from next-intl; Node's ESM loader does not.
  const hook = registerHooks({ resolve: (id, context, next) => next(id === 'next/server' ? 'next/server.js' : id, context) });
  let proxy;
  try {
    proxy = loadTsModule('src/proxy.ts', {
      '@/utils/supabase/middleware': mw,
      './i18n/routing': { routing: { locales: ['id','en'], defaultLocale: 'id', localePrefix: 'as-needed' } },
    });
  } finally {
    hook.deregister();
  }
  const origin = 'https://course.test';
  for (const prefix of ['', '/en']) {
    for (const method of ['GET', 'POST']) {
      for (const state of ['anonymous', 'active', 'idle']) {
        user = state === 'anonymous' ? null : { id: 'synthetic-buyer' };
        const { SESSION_ACTIVITY_COOKIE_NAME } = loadTsModule('src/lib/session-idle.ts');
        const cookie = 'NEXT_LOCALE=en' + (state === 'idle' ? `; ${SESSION_ACTIVITY_COOKIE_NAME}=${Date.now() - 86_400_000}` : '');
        const url = `${origin}${prefix}/pembeli/atur-ulang-password?type=recovery&token_hash=fixture-proof`;
        const response = await proxy.proxy(new NextRequest(url, { method, headers: { cookie } }));
        assert.equal(response.status, 200, `${prefix || 'id'} ${method} ${state}`);
        assert.equal(response.headers.get('location'), null);
        if (!prefix) assert.equal(new URL(response.headers.get('x-middleware-rewrite')).pathname, '/id/pembeli/atur-ulang-password');
      }
    }
  }
  assert.equal(signOuts, 4, 'existing idle sign-out still applies');
});

test('idle LMS recovery clears stale cookies and bypasses login only for the exact path', async () => {
  const { SESSION_ACTIVITY_COOKIE_NAME } = loadTsModule('src/lib/session-idle.ts');
  const stale = String(Date.now() - 86_400_000);
  let signOuts = 0;
  const mw = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: (_url, _key, opts) => ({ auth: {
      getUser: async () => ({ data: { user: { id: 'synthetic-buyer' } }, error: null }),
      signOut: async () => {
        signOuts++;
        opts.cookies.setAll([{ name: 'sb-session', value: '', options: { maxAge: 0 } },
          { name: SESSION_ACTIVITY_COOKIE_NAME, value: stale }]);
      },
    } }) },
    'next/server': { NextResponse: NextResponseMock },
  });
  const origin = 'https://course.test';
  const request = (pathname, query) => createMockRequest(origin + pathname + query, {}, { [SESSION_ACTIVITY_COOKIE_NAME]: stale });
  const result = await mw.updateSession(request('/update-password', '?type=recovery&token_hash=fixture-proof'));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('location'), null);
  assert.equal(result.cookies.get('sb-session')?.maxAge, 0);
  assert.equal(result.cookies.has(SESSION_ACTIVITY_COOKIE_NAME), false);
  for (const [pathname, destination] of [['/admin/students', '/login'], ['/update-password-extra', '/pembeli/login'], ['/id/update-password', '/id/pembeli/login']]) {
    const other = await mw.updateSession(request(pathname, '?fixture=1'));
    assert.equal(other.status, 307);
    const target = new URL(other.headers.get('location'));
    assert.equal(target.pathname, destination);
    assert.equal(target.searchParams.get('reason'), 'idle');
    assert.equal(target.searchParams.get('next'), `${pathname}?fixture=1`);
  }
  assert.equal(signOuts, 4);
});

function platform(settings, role) {
  const { NextRequest, NextResponse } = require('next/server');
  const stats = { roles: 0, reads: 0, logout: 0 };
  const mw = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: () => ({
      auth: { getUser: async () => ({ data: { user: role ? { id: 'u' } : null } }), signOut: () => stats.logout++ },
      from: () => ({ select: () => ({ eq: () => ({ single: () => { stats.roles++; return { data: { id: 'u', role } }; } }) }) }),
    }) },
  });
  const { proxy } = loadTsModule('src/proxy.ts', {
    '@/utils/supabase/middleware': mw, './i18n/routing': { routing: {} },
    'next-intl/middleware': () => () => NextResponse.next(),
    fetch: async url => {
      stats.reads++; stats.select = new URL(url).searchParams.get('select');
      if (!settings) throw Error('offline');
      return Response.json([settings]);
    },
  }, { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'mock' });
  return { stats, get: (path, age = 0) => proxy(new NextRequest('https://course.test' + path,
    { headers: { cookie: `e17_last_activity=${Date.now() - age * 60000}` } })) };
}

test('maintenance: HTML and API 503; exemptions and cached narrow read', async () => {
  const { get, stats } = platform({ maintenanceMode: true });
  for (const path of ['/', '/en/kelas', '/admin', '/login-extra', '/checkout']) {
    const res = await get(path); assert.equal(res.status, 503, path); assert.ok(res.headers.get('retry-after'));
    assert.match(await res.text(), /pemeliharaan/i);
  }
  const api = await get('/api/orders'); assert.equal(api.status, 503); assert.ok((await api.json()).error);
  for (const path of ['/login', '/forgot-password', '/update-password', '/auth/callback', '/auth/lms-callback', '/api/auth/google', '/api/cron/task', '/api/webhooks/midtrans'])
    assert.equal((await get(path)).status, 200, path);
  assert.equal(stats.reads, 1); assert.equal(stats.select, 'data->maintenanceMode,data->idleTimeoutMinutes');
});

test('maintenance checks admin once, fails open on read error and skips normal public role lookup', async () => {
  for (const role of ['admin', 'mentor']) {
    const { get, stats } = platform({ maintenanceMode: true }, role);
    for (const path of ['/', '/admin', '/api/orders']) assert.equal((await get(path)).status, role === 'admin' ? 200 : 503);
    assert.equal(stats.roles, 3);
  }
  for (const settings of [null, { maintenanceMode: false }]) {
    const { get, stats } = platform(settings, 'mentor'); assert.equal((await get('/')).status, 200);
    assert.equal(stats.roles, 0); assert.equal(stats.reads, 1);
  }
});

test('configured idle timeout controls server cookie, logout and watcher', async () => {
  const { get, stats } = platform({ idleTimeoutMinutes: 15 }, 'admin');
  const marker = (await get('/admin', 10)).cookies.get('e17_last_activity');
  assert.equal(marker.maxAge, 400 * 86400);
  const reopened = await get('/admin', marker.maxAge > 16 * 60 ? 16 : 0);
  assert.equal(reopened.status, 307); assert.equal(stats.logout, 1);
  assert.match(fs.readFileSync('src/app/layout.tsx', 'utf8'), /<IdleSessionWatcher idleTimeoutMinutes=/);
});

test('cold machine routes skip settings; only exact public buyer recovery bypasses maintenance', async () => {
  const { get, stats } = platform({ maintenanceMode: true });
  for (const p of ['/api/cron/task', '/api/webhooks/midtrans']) assert.equal((await get(p)).status, 200);
  assert.equal(stats.reads, 0);
  for (const p of ['/pembeli/atur-ulang-password', '/en/pembeli/atur-ulang-password']) assert.equal((await get(p)).status, 200);
  for (const p of ['/api/cron-test', '/pembeli/atur-ulang-password/x', '/pembeli/kelas-saya', '/en/pembeli/login']) assert.equal((await get(p)).status, 503);
});

test('policy GET through proxy never refreshes activity, rejects guests and expires idle server session', async () => {
  const path = '/api/session/policy';
  const { get, stats } = platform({ idleTimeoutMinutes: 15 }, 'mentor');
  const response = await get(path, 14);
  assert.equal(response.cookies.has('e17_last_activity'), false);
  assert.deepEqual(await response.json(), { idleTimeoutMinutes: 15 });
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal((await get(path, 16)).status, 401); assert.equal(stats.logout, 1);
  assert.equal((await platform({}).get(path)).status, 401);
});

test('temporary Auth failures preserve activity and deny policy and protected requests; missing/invalid stays 401', async () => {
  const { NextRequest } = require('next/server');
  let error, throws = false, logouts = 0;
  const { updateSession } = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: () => ({ auth: {
      getUser: () => { if (throws === 'sync') throw error; return throws ? Promise.reject(error) : Promise.resolve({ data: { user: null }, error }); },
      signOut: () => logouts++,
    } }) },
  });
  const get = path => updateSession(new NextRequest('https://course.test' + path, { headers: { cookie: 'e17_last_activity=1' } }));
  for (throws of [false, true, 'sync']) {
    error = { name: 'AuthRetryableFetchError', status: 503 };
    for (const path of ['/api/session/policy', '/admin']) {
      const response = await get(path); assert.equal(response.status, 503);
      assert.match(response.headers.get('cache-control'), /no-store/);
      assert.equal(response.cookies.has('e17_last_activity'), false);
    }
  }
  throws = false;
  for (error of [{ name: 'AuthSessionMissingError', status: 400 }, { status: 401 }, { code: 'bad_jwt', status: 400 }])
    assert.equal((await get('/api/session/policy')).status, 401);
  assert.equal(logouts, 0);
});

test('server idle marker belongs to the verified session, not the account; logout is local', async () => {
  const { NextRequest } = require('next/server');
  let id = 'A'; const logouts = [];
  const { updateSession } = loadTsModule('src/utils/supabase/middleware.ts', {
    '@supabase/ssr': { createServerClient: () => ({ auth: {
      getUser: async () => ({ data: { user: { id: 'u' } } }),
      getSession: async () => ({ data: { session: { access_token: `fixture.${Buffer.from(JSON.stringify({ session_id: id })).toString('base64url')}.fixture` } } }),
      signOut: options => logouts.push(options?.scope),
    } }) },
  });
  const get = cookie => updateSession(new NextRequest('https://course.test/', { headers: { cookie } }));
  const marker = (await get('')).cookies.get('e17_last_activity').value;
  assert.doesNotMatch(marker, /fixture/);
  const stale = 'e17_last_activity=' + marker.replace(/^\d+/, '1');
  id = 'B'; assert.equal((await get(stale)).status, 200);
  id = 'A'; assert.equal((await get(stale)).status, 307); assert.deepEqual(logouts, ['local']);
});

// Original outer query must be reconciled before middleware bypasses the auth page.
for (const prefix of ['', '/en', '/id']) {
  for (const entry of ['login', 'register']) {
    for (const size of [1, 50]) {
      test(`original authenticated ${prefix || 'default'}/${entry}, ${size} module(s)`, async (t) => {
        const basket = Array.from({ length: size }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`).join(',');
        const base = `${prefix}/checkout?program=p&tier=junior`;
        const scenarios = [
          { name: 'next without basket', next: base, valid: true },
          { name: 'next same basket', next: `${base}&modules=${encodeURIComponent(basket)}`, valid: true },
          { name: 'wrong program', next: base.replace('program=p', 'program=q') },
          { name: 'wrong tier', next: base.replace('tier=junior', 'tier=complete') },
          { name: 'wrong basket', next: `${base}&modules=00000000-0000-4000-8000-000000009999` },
          { name: 'repeated outer basket', next: base, repeated: true },
          { name: 'invalid outer basket', next: base, invalid: true },
          { name: 'outer basket without explicit next', valid: true },
        ];
        for (const scenario of scenarios) await t.test(scenario.name, async () => {
          const params = new URLSearchParams({ program: 'p', tier: 'junior', modules: scenario.invalid ? 'not-a-uuid' : basket });
          if (scenario.next) params.set('next', scenario.next);
          if (scenario.repeated) params.append('MODULES', basket);
          const mocks = {
            '@supabase/ssr': { createServerClient: (_url, _key, options) => {
              options.cookies.setAll([{ name: 'sb-refreshed', value: 'synthetic', options: { httpOnly: true } }]);
              const chain = { eq: () => chain, limit: () => chain,
                single: async () => ({ data: { id: 'synthetic-user', role: null }, error: null }),
                maybeSingle: async () => ({ data: null, error: null }) };
              return { auth: { getUser: async () => ({ data: { user: { id: 'synthetic-user' } }, error: null }) }, from: () => ({ select: () => chain }) };
            } },
            'next/server': { NextResponse: NextResponseMock },
          };
          const mw = loadTsModule('src/utils/supabase/middleware.ts', mocks, { NODE_ENV: 'test' });
          const helpers = loadTsModule('src/lib/marketing-auth-flow.ts', mocks);
          const parser = loadTsModule('src/lib/marketing-return-path.ts', mocks);
          const expected = helpers.buildMarketingAuthTarget({ ...parser.parseMarketingQueryParams(params), locale: prefix === '/en' ? 'en' : 'id' });
          const response = await mw.updateSession(createMockRequest(`https://course.test${prefix}/pembeli/${entry}?${params}`));
          assert.equal(response.status, 307);
          const actual = new URL(response.headers.get('location'));
          assert.equal(actual.pathname + actual.search, expected, 'Original query must agree with the page target, not only normalized crosslink next');
          if (scenario.valid) {
            assert.equal(actual.searchParams.get('modules'), basket, 'No lost/truncated IDs');
            if (scenario.next) assert.equal(actual.searchParams.get('program'), 'p');
            else assert.match(actual.pathname, /\/belajar-mandiri\/p$/, 'Context-only modular target carries program identity in the route');
          } else {
            assert.equal(actual.searchParams.get('error'), 'invalid_selection');
            assert.doesNotMatch(actual.pathname, /\/checkout$/);
          }
          assert.equal(response.cookies.get('sb-refreshed')?.value, 'synthetic');
          assert.ok(response.cookies.getAll().some((c) => c.name.includes('activity')));
        });
      });
    }
  }
}

// ====================================================================
// SUITE 1: Route Classification & Middleware Behavioral Execution
// ====================================================================
test('SUITE 1: Route Classification & Middleware Behavioral Execution', async (t) => {
  const middlewareFile = fs.readFileSync('src/proxy.ts', 'utf8');

  await t.test('1.1 (Static) Root /update-password is explicitly excluded from marketing i18n rewrites', () => {
    assert.match(middlewareFile, /!pathname\.startsWith\(['"]\/update-password['"]\)/);
  });

  await t.test('1.2 (Behavioral) Localized guest checkout is routed to buyer login with intact next and 307 status', async () => {
    const mockClient = {
      auth: { getUser: async () => ({ data: { user: null }, error: null }) },
    };
    const mw = loadTsModule(
      'src/utils/supabase/middleware.ts',
      {
        '@supabase/ssr': { createServerClient: () => mockClient },
        'next/server': { NextResponse: NextResponseMock },
      },
      { NODE_ENV: 'test' }
    );

    const url = 'https://course.test/en/checkout?program=p&tier=junior&modules=00000000-0000-4000-8000-000000000001';
    const req = createMockRequest(url);
    const res = await mw.updateSession(req);

    assert.equal(res.status, 307);
    const location = new URL(res.headers.get('location'));
    assert.equal(location.pathname, '/en/pembeli/login');
    assert.equal(location.searchParams.get('next'), new URL(url).pathname + new URL(url).search);
  });

  await t.test('1.3 (Behavioral) Session refresh cookies survive authenticated marketing redirect', async () => {
    const mockClient = {
      auth: {
        getUser: async () => ({
          data: { user: { id: 'usr-1' } },
          error: null,
        }),
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            single: async () => ({ data: { id: 'usr-1', role: null }, error: null }),
          }),
        }),
      }),
    };

    const mw = loadTsModule(
      'src/utils/supabase/middleware.ts',
      {
        '@supabase/ssr': {
          createServerClient: (url, key, opts) => {
            // Simulate session token refresh by Supabase SSR client
            opts.cookies.setAll([{ name: 'sb-access-token', value: 'refreshed-token', options: { httpOnly: true } }]);
            return mockClient;
          },
        },
        'next/server': { NextResponse: NextResponseMock },
      },
      { NODE_ENV: 'test' }
    );

    const req = createMockRequest('https://course.test/pembeli/login?next=%2Fpembeli%2Fkelas-saya');
    const res = await mw.updateSession(req);

    assert.equal(res.status, 307);
    assert.equal(res.cookies.get('sb-access-token')?.value, 'refreshed-token');
  });

  await t.test('1.4 (Behavioral) Partial profile error page on /pembeli/login remains reachable without redirect loop', async () => {
    const mockClient = {
      auth: {
        getUser: async () => ({
          data: { user: { id: 'usr-1' } },
          error: null,
        }),
      },
    };

    const mw = loadTsModule(
      'src/utils/supabase/middleware.ts',
      {
        '@supabase/ssr': { createServerClient: () => mockClient },
        'next/server': { NextResponse: NextResponseMock },
      },
      { NODE_ENV: 'test' }
    );

    const req = createMockRequest('https://course.test/pembeli/login?error=profile_unavailable');
    const res = await mw.updateSession(req);

    // Must return 200 (allow render) instead of redirecting away
    assert.equal(res.status, 200);
  });

  await t.test('1.5 (Behavioral) Open redirect attempt in next parameter is sanitized to safe path', async () => {
    const chain = {
      eq: () => chain,
      single: async () => ({ data: { id: 'usr-1', role: null }, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      limit: () => chain,
    };
    const mockClient = {
      auth: {
        getUser: async () => ({
          data: { user: { id: 'usr-1' } },
          error: null,
        }),
      },
      from: () => ({
        select: () => chain,
      }),
    };

    const mw = loadTsModule(
      'src/utils/supabase/middleware.ts',
      {
        '@supabase/ssr': { createServerClient: () => mockClient },
        'next/server': { NextResponse: NextResponseMock },
      },
      { NODE_ENV: 'test' }
    );

    const req = createMockRequest('https://course.test/pembeli/login?next=%2F%2Fevil.com');
    const res = await mw.updateSession(req);

    assert.equal(res.headers.get('location'), 'https://course.test/pembeli/kelas-saya');
  });
});
