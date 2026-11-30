/**
 * tests/google-direct-oauth.test.cjs
 * Behavioral, security & static invariant tests for First-Party Direct Google OAuth
 * (/api/auth/google and /api/auth/google/callback).
 *
 * Offline harness using Node.js built-in `node:test` and `node:assert/strict`.
 * Zero live network, zero live DB, zero .env reads.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');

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
    delete: (n) => map.delete(typeof n === 'object' ? n.name : n),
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

function createMockRequest(url, cookiesMap = {}) {
  const cookies = createMockCookies();
  for (const [k, v] of Object.entries(cookiesMap)) {
    cookies.set(k, v);
  }
  return {
    url,
    nextUrl: new NextURLMock(url),
    cookies,
    headers: new Headers(),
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
// SUITE 1: Pure Browser-Safe Helpers (src/lib/google-oauth.ts)
// ====================================================================
test('SUITE 1: Pure browser-safe Google OAuth helpers (src/lib/google-oauth.ts)', async (t) => {
  const filePath = path.resolve(ROOT, 'src/lib/google-oauth.ts');
  assert.ok(fs.existsSync(filePath), 'src/lib/google-oauth.ts must exist');
  const source = fs.readFileSync(filePath, 'utf8');
  const lib = loadTsModule('src/lib/google-oauth.ts');

  await t.test('1.1 Must be pure and browser-safe (no server-only, node:crypto, next/headers)', () => {
    assert.doesNotMatch(source, /from\s+['"](?:server-only|node:crypto|next\/headers)['"]/);
    assert.doesNotMatch(source, /import\s+['"](?:server-only|node:crypto|next\/headers)['"]/);
    assert.doesNotMatch(source, /require\(\s*['"](?:server-only|node:crypto|next\/headers)['"]\s*\)/);
  });

  await t.test('1.2 buildGoogleOAuthStartUrl handles marketing flow safely across locales and 50 UUIDs', () => {
    const fiftyUuids = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1)).join(',');
    const urlId = lib.buildGoogleOAuthStartUrl({
      flow: 'marketing',
      locale: 'id',
      next: `/checkout?program=web&tier=junior&modules=${fiftyUuids}`,
    });
    const parsedId = new URL(urlId, 'https://course.test');
    assert.equal(parsedId.pathname, '/api/auth/google');
    assert.equal(parsedId.searchParams.get('flow'), 'marketing');
    assert.equal(parsedId.searchParams.get('locale'), 'id');
    const resolvedNext = new URL(parsedId.searchParams.get('next'), 'https://course.test');
    assert.equal(resolvedNext.pathname, '/checkout');
    assert.equal(resolvedNext.searchParams.get('program'), 'web');
    assert.equal(resolvedNext.searchParams.get('tier'), 'junior');
    assert.equal(resolvedNext.searchParams.get('modules'), fiftyUuids);

    const urlEnUnsafe = lib.buildGoogleOAuthStartUrl({
      flow: 'marketing',
      locale: 'en',
      next: '//evil.com/steal',
    });
    const parsedEnUnsafe = new URL(urlEnUnsafe, 'https://course.test');
    assert.equal(parsedEnUnsafe.pathname, '/api/auth/google');
    assert.equal(parsedEnUnsafe.searchParams.get('flow'), 'marketing');
    assert.equal(parsedEnUnsafe.searchParams.get('locale'), 'en');
    assert.equal(parsedEnUnsafe.searchParams.get('next'), '/en/pembeli/kelas-saya');

    // Transport keeps the staff path; callback authorization decides whether it can be used.
    const staffIntent = lib.buildGoogleOAuthStartUrl({
      flow: 'marketing',
      locale: 'id',
      next: '/admin/users',
    });
    assert.equal(new URL(staffIntent, 'https://course.test').searchParams.get('next'), '/admin/users');
  });

  await t.test('1.3 buildGoogleOAuthStartUrl handles lms flow safely and omits unsafe/null next', () => {
    assert.equal(
      lib.buildGoogleOAuthStartUrl({ flow: 'lms', next: null }),
      '/api/auth/google?flow=lms'
    );
    assert.equal(
      lib.buildGoogleOAuthStartUrl({ flow: 'lms', next: '//evil.com' }),
      '/api/auth/google?flow=lms'
    );
    assert.equal(
      lib.buildGoogleOAuthStartUrl({ flow: 'lms', next: '/admin/../api/secret' }),
      '/api/auth/google?flow=lms'
    );
    assert.equal(
      lib.buildGoogleOAuthStartUrl({ flow: 'lms', next: '/admin/users?page=2' }),
      '/api/auth/google?flow=lms&next=%2Fadmin%2Fusers%3Fpage%3D2'
    );
  });

  await t.test('1.4 resolveGoogleAuthErrorMessage maps exact error codes and returns null otherwise', () => {
    assert.equal(
      lib.resolveGoogleAuthErrorMessage('google_not_configured'),
      'Autentikasi Google belum dikonfigurasi pada server. Gunakan login email atau hubungi pengelola.'
    );
    assert.equal(
      lib.resolveGoogleAuthErrorMessage('auth_failed'),
      'Autentikasi Google gagal atau sesi telah berakhir. Silakan coba lagi.'
    );
    assert.equal(
      lib.resolveGoogleAuthErrorMessage('profile_unavailable'),
      'Profil akun belum dapat diverifikasi di sistem. Silakan coba beberapa saat lagi atau hubungi admin.'
    );
    for (const other of ['invalid_selection', 'unknown', '', null, undefined, 42, {}]) {
      assert.equal(lib.resolveGoogleAuthErrorMessage(other), null);
    }
  });
});

// ====================================================================
// SUITE 2: Server Helpers (src/lib/google-oauth.server.ts)
// ====================================================================
test('SUITE 2: Server-only Google OAuth helpers (src/lib/google-oauth.server.ts)', async (t) => {
  const filePath = path.resolve(ROOT, 'src/lib/google-oauth.server.ts');
  assert.ok(fs.existsSync(filePath), 'src/lib/google-oauth.server.ts must exist');
  const source = fs.readFileSync(filePath, 'utf8');
  const serverLib = loadTsModule('src/lib/google-oauth.server.ts');

  await t.test('2.1 Imports server-only and exports GOOGLE_OAUTH_TX_COOKIE', () => {
    assert.match(source, /import\s+['"]server-only['"]/);
    assert.equal(serverLib.GOOGLE_OAUTH_TX_COOKIE, 'e17_google_oauth_tx');
  });

  await t.test('2.2 readGoogleOAuthEnv supports fallback to NEXT_PUBLIC_GOOGLE_CLIENT_ID and rejects whitespace drift', () => {
    assert.deepEqual(
      serverLib.readGoogleOAuthEnv({
        GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'secret-abc',
      }),
      {
        ok: true,
        clientId: 'client-123.apps.googleusercontent.com',
        clientSecret: 'secret-abc',
      }
    );

    assert.deepEqual(
      serverLib.readGoogleOAuthEnv({
        NEXT_PUBLIC_GOOGLE_CLIENT_ID: 'public-123.apps.googleusercontent.com',
        GOOGLE_CLIENT_SECRET: 'secret-abc',
      }),
      {
        ok: true,
        clientId: 'public-123.apps.googleusercontent.com',
        clientSecret: 'secret-abc',
      }
    );

    const badEnvs = [
      {},
      { GOOGLE_CLIENT_ID: 'id-only' },
      { GOOGLE_CLIENT_SECRET: 'secret-only' },
      { GOOGLE_CLIENT_ID: '  id-with-leading-space', GOOGLE_CLIENT_SECRET: 'secret' },
      { GOOGLE_CLIENT_ID: 'id-with-trailing-space ', GOOGLE_CLIENT_SECRET: 'secret' },
      { NEXT_PUBLIC_GOOGLE_CLIENT_ID: ' id ', GOOGLE_CLIENT_SECRET: 'secret' },
      { GOOGLE_CLIENT_ID: '   ', NEXT_PUBLIC_GOOGLE_CLIENT_ID: 'fallback', GOOGLE_CLIENT_SECRET: 'secret' },
      { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret\n' },
      { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: '   ' },
    ];
    for (const env of badEnvs) {
      const res = serverLib.readGoogleOAuthEnv(env);
      assert.equal(res.ok, false, `Expected readGoogleOAuthEnv to reject: ${JSON.stringify(env)}`);
      assert.equal(typeof res.error, 'string');
    }
  });

  await t.test('2.3 Transaction signing & verification enforces HMAC, state match, expiry, and SHA-256 nonce hash', () => {
    const secret = 'super-secret-signing-key';
    const now = 1_700_000_000_000;
    const txCreated = serverLib.createGoogleAuthTransaction({
      flow: 'marketing',
      locale: 'en',
      next: '/en/checkout?program=web',
      signingSecret: secret,
      nowMs: now,
    });

    assert.ok(txCreated.cookieValue.includes('.'));
    assert.match(txCreated.state, /^[0-9a-f]{64}$/);
    assert.match(txCreated.hashedNonce, /^[0-9a-f]{64}$/);

    // Valid verification
    const verified = serverLib.verifyGoogleAuthTransaction({
      cookieValue: txCreated.cookieValue,
      queryState: txCreated.state,
      signingSecret: secret,
      nowMs: now + 599_999,
    });
    assert.equal(verified.ok, true);
    assert.equal(verified.tx.flow, 'marketing');
    assert.equal(verified.tx.locale, 'en');
    assert.equal(verified.tx.next, '/en/checkout?program=web');
    assert.equal(typeof verified.tx.rawNonce, 'string');
    assert.ok(verified.tx.rawNonce.length > 0);
    assert.equal(
      crypto.createHash('sha256').update(verified.tx.rawNonce).digest('hex'),
      txCreated.hashedNonce
    );

    // Expired at exact boundary and after
    assert.equal(
      serverLib.verifyGoogleAuthTransaction({
        cookieValue: txCreated.cookieValue,
        queryState: txCreated.state,
        signingSecret: secret,
        nowMs: now + 600_000,
      }).ok,
      false
    );

    // Wrong state
    assert.equal(
      serverLib.verifyGoogleAuthTransaction({
        cookieValue: txCreated.cookieValue,
        queryState: '0'.repeat(64),
        signingSecret: secret,
        nowMs: now + 1000,
      }).ok,
      false
    );

    // Wrong signing secret
    assert.equal(
      serverLib.verifyGoogleAuthTransaction({
        cookieValue: txCreated.cookieValue,
        queryState: txCreated.state,
        signingSecret: 'wrong-secret',
        nowMs: now + 1000,
      }).ok,
      false
    );

    // Tampered payload
    const [encoded, sig] = txCreated.cookieValue.split('.');
    const decodedPayload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    decodedPayload.flow = 'lms';
    const tamperedEncoded = Buffer.from(JSON.stringify(decodedPayload)).toString('base64url');
    assert.equal(
      serverLib.verifyGoogleAuthTransaction({
        cookieValue: `${tamperedEncoded}.${sig}`,
        queryState: txCreated.state,
        signingSecret: secret,
        nowMs: now + 1000,
      }).ok,
      false
    );

    // Tampered signature
    const flippedSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    assert.equal(
      serverLib.verifyGoogleAuthTransaction({
        cookieValue: `${encoded}.${flippedSig}`,
        queryState: txCreated.state,
        signingSecret: secret,
        nowMs: now + 1000,
      }).ok,
      false
    );

    // Malformed strings
    for (const badCookie of ['', 'nodot', 'a.b.c', 'invalid.sig', null, undefined]) {
      assert.equal(
        serverLib.verifyGoogleAuthTransaction({
          cookieValue: badCookie,
          queryState: txCreated.state,
          signingSecret: secret,
          nowMs: now + 1000,
        }).ok,
        false
      );
    }
  });

  await t.test('2.4 buildGoogleAuthorizeUrl includes required Google OIDC parameters', () => {
    const authUrl = serverLib.buildGoogleAuthorizeUrl({
      clientId: 'my-client-id',
      redirectUri: 'https://course.test/api/auth/google/callback',
      state: 'state-hex-123',
      hashedNonce: 'nonce-hash-456',
    });
    const parsed = new URL(authUrl);
    assert.equal(parsed.origin + parsed.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(parsed.searchParams.get('client_id'), 'my-client-id');
    assert.equal(parsed.searchParams.get('redirect_uri'), 'https://course.test/api/auth/google/callback');
    assert.equal(parsed.searchParams.get('response_type'), 'code');
    assert.equal(parsed.searchParams.get('scope'), 'openid email profile');
    assert.equal(parsed.searchParams.get('state'), 'state-hex-123');
    assert.equal(parsed.searchParams.get('nonce'), 'nonce-hash-456');
    assert.equal(parsed.searchParams.get('prompt'), 'select_account');
    assert.equal(parsed.searchParams.get('access_type'), 'online');
  });

  await t.test('2.5 exchangeGoogleAuthorizationCode sends form-urlencoded POST and rejects invalid responses', async () => {
    let capturedUrl = null;
    let capturedOpts = null;
    const okRes = await serverLib.exchangeGoogleAuthorizationCode({
      code: 'auth-code-123',
      redirectUri: 'https://course.test/api/auth/google/callback',
      clientId: 'cid',
      clientSecret: 'csec',
      fetchFn: async (url, opts) => {
        capturedUrl = url;
        capturedOpts = opts;
        return {
          ok: true,
          json: async () => ({ id_token: 'jwt-id-token', access_token: 'google-access-token' }),
        };
      },
    });
    assert.equal(capturedUrl, 'https://oauth2.googleapis.com/token');
    assert.equal(capturedOpts.method, 'POST');
    assert.equal(capturedOpts.headers['Content-Type'], 'application/x-www-form-urlencoded');
    const bodyParams = new URLSearchParams(capturedOpts.body);
    assert.equal(bodyParams.get('code'), 'auth-code-123');
    assert.equal(bodyParams.get('client_id'), 'cid');
    assert.equal(bodyParams.get('client_secret'), 'csec');
    assert.equal(bodyParams.get('redirect_uri'), 'https://course.test/api/auth/google/callback');
    assert.equal(bodyParams.get('grant_type'), 'authorization_code');
    assert.deepEqual(okRes, {
      ok: true,
      idToken: 'jwt-id-token',
      accessToken: 'google-access-token',
    });

    // Rejects non-2xx
    const non2xx = await serverLib.exchangeGoogleAuthorizationCode({
      code: 'c',
      redirectUri: 'https://course.test/api/auth/google/callback',
      clientId: 'cid',
      clientSecret: 'csec',
      fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) }),
    });
    assert.equal(non2xx.ok, false);

    // Rejects missing id_token
    const missingIdToken = await serverLib.exchangeGoogleAuthorizationCode({
      code: 'c',
      redirectUri: 'https://course.test/api/auth/google/callback',
      clientId: 'cid',
      clientSecret: 'csec',
      fetchFn: async () => ({ ok: true, json: async () => ({ access_token: 'only-access' }) }),
    });
    assert.equal(missingIdToken.ok, false);

    // Rejects thrown network error
    const thrownRes = await serverLib.exchangeGoogleAuthorizationCode({
      code: 'c',
      redirectUri: 'https://course.test/api/auth/google/callback',
      clientId: 'cid',
      clientSecret: 'csec',
      fetchFn: async () => {
        throw new Error('network down');
      },
    });
    assert.equal(thrownRes.ok, false);
  });
});

// ====================================================================
// SUITE 3: /api/auth/google Route Handler Probes
// ====================================================================
test('SUITE 3: /api/auth/google Start Route Handler Probes', async (t) => {
  function loadStartRoute(env = {}) {
    return loadTsModule(
      'src/app/api/auth/google/route.ts',
      {
        'next/server': { NextResponse: NextResponseMock },
      },
      env
    );
  }

  await t.test('3.1 Returns HTTP 500 when origin is unconfigured in production or untrusted in dev', async () => {
    const prodRoute = loadStartRoute({
      NODE_ENV: 'production',
      GOOGLE_CLIENT_ID: 'cid',
      GOOGLE_CLIENT_SECRET: 'csec',
    });
    assert.ok(prodRoute && typeof prodRoute.GET === 'function', 'Start route GET must exist');
    const prodRes = await prodRoute.GET(createMockRequest('https://evil.test/api/auth/google?flow=lms'));
    assert.equal(prodRes.status, 500);
    assert.equal(prodRes.headers.has('location'), false);

    const devUntrusted = loadStartRoute({
      NODE_ENV: 'development',
      GOOGLE_CLIENT_ID: 'cid',
      GOOGLE_CLIENT_SECRET: 'csec',
    });
    const devRes = await devUntrusted.GET(createMockRequest('https://evil.test/api/auth/google?flow=marketing'));
    assert.equal(devRes.status, 500);
  });

  await t.test('3.2 Unconfigured Google OAuth env fails closed with error=google_not_configured preserving safe next', async () => {
    const route = loadStartRoute({
      NODE_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'https://course.test',
    });

    // LMS flow preserves safe next
    const lmsRes = await route.GET(
      createMockRequest('https://course.test/api/auth/google?flow=lms&next=%2Fadmin%2Fusers')
    );
    const lmsLoc = new URL(lmsRes.headers.get('location'));
    assert.equal(lmsLoc.origin, 'https://course.test');
    assert.equal(lmsLoc.pathname, '/login');
    assert.equal(lmsLoc.searchParams.get('error'), 'google_not_configured');
    assert.equal(lmsLoc.searchParams.get('next'), '/admin/users');

    // LMS flow strips unsafe next
    const lmsUnsafeRes = await route.GET(
      createMockRequest('https://course.test/api/auth/google?flow=lms&next=%2F%2Fevil.com')
    );
    const lmsUnsafeLoc = new URL(lmsUnsafeRes.headers.get('location'));
    assert.equal(lmsUnsafeLoc.pathname, '/login');
    assert.equal(lmsUnsafeLoc.searchParams.get('error'), 'google_not_configured');
    assert.equal(lmsUnsafeLoc.searchParams.get('next'), null);

    // Marketing EN flow preserves safe next
    const mktEnRes = await route.GET(
      createMockRequest('https://course.test/api/auth/google?flow=marketing&locale=en&next=%2Fcheckout%3Fprogram%3Dweb')
    );
    const mktEnLoc = new URL(mktEnRes.headers.get('location'));
    assert.equal(mktEnLoc.pathname, '/en/pembeli/login');
    assert.equal(mktEnLoc.searchParams.get('error'), 'google_not_configured');
    assert.equal(mktEnLoc.searchParams.get('next'), '/en/checkout?program=web');

    // Marketing ID flow
    const mktIdRes = await route.GET(
      createMockRequest('https://course.test/api/auth/google?flow=marketing&locale=id&next=%2Fpembeli%2Fkelas-saya')
    );
    const mktIdLoc = new URL(mktIdRes.headers.get('location'));
    assert.equal(mktIdLoc.pathname, '/pembeli/login');
    assert.equal(mktIdLoc.searchParams.get('error'), 'google_not_configured');
    assert.equal(mktIdLoc.searchParams.get('next'), '/pembeli/kelas-saya');
  });

  await t.test('3.3 Valid request redirects to Google authorize endpoint with first-party callback and signed httpOnly tx cookie', async () => {
    const serverLib = loadTsModule('src/lib/google-oauth.server.ts');
    const route = loadStartRoute({
      NODE_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'https://course.test',
      GOOGLE_CLIENT_ID: 'client-id-prod',
      GOOGLE_CLIENT_SECRET: 'client-secret-prod',
    });

    const res = await route.GET(
      createMockRequest('https://course.test/api/auth/google?flow=marketing&locale=en&next=%2Fen%2Fcheckout%3Fprogram%3Dweb')
    );
    assert.equal(res.status, 307);
    const loc = new URL(res.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(loc.searchParams.get('client_id'), 'client-id-prod');
    assert.equal(loc.searchParams.get('redirect_uri'), 'https://course.test/api/auth/google/callback');
    assert.equal(loc.searchParams.get('response_type'), 'code');
    assert.equal(loc.searchParams.get('scope'), 'openid email profile');

    const cookie = res.cookies.get('e17_google_oauth_tx');
    assert.ok(cookie, 'Transaction cookie must be set');
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, 'lax');
    assert.equal(cookie.secure, true);
    assert.equal(cookie.path, '/api/auth/google');
    assert.equal(cookie.maxAge, 600);

    const verified = serverLib.verifyGoogleAuthTransaction({
      cookieValue: cookie.value,
      queryState: loc.searchParams.get('state'),
      signingSecret: 'client-secret-prod',
    });
    assert.equal(verified.ok, true);
    assert.equal(verified.tx.flow, 'marketing');
    assert.equal(verified.tx.locale, 'en');
    assert.equal(verified.tx.next, '/en/checkout?program=web');
    assert.equal(
      crypto.createHash('sha256').update(verified.tx.rawNonce).digest('hex'),
      loc.searchParams.get('nonce')
    );
  });
});

// ====================================================================
// SUITE 4: /api/auth/google/callback Route Handler Probes
// ====================================================================
test('SUITE 4: /api/auth/google/callback Route Handler Probes', async (t) => {
  const serverLib = loadTsModule('src/lib/google-oauth.server.ts');

  function makeSignedTxCookie({
    flow = 'marketing',
    locale = 'id',
    next = '/',
    secret = 'client-secret-prod',
    nowMs = Date.now(),
  } = {}) {
    return serverLib.createGoogleAuthTransaction({
      flow,
      locale,
      next,
      signingSecret: secret,
      nowMs,
    });
  }

  function loadCallbackRoute({
    mockSupabase = {},
    cookieStoreMap = {},
    fetchFn,
    env = {
      NODE_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'https://course.test',
      GOOGLE_CLIENT_ID: 'client-id-prod',
      GOOGLE_CLIENT_SECRET: 'client-secret-prod',
    },
  } = {}) {
    const cookieStore = createMockCookies();
    for (const [k, v] of Object.entries(cookieStoreMap)) {
      cookieStore.set(k, v);
    }

    const prevFetch = global.fetch;
    if (fetchFn) {
      global.fetch = fetchFn;
    }

    const mod = loadTsModule(
      'src/app/api/auth/google/callback/route.ts',
      {
        '@supabase/ssr': { createServerClient: () => mockSupabase },
        'next/server': { NextResponse: NextResponseMock },
        'next/headers': { cookies: async () => cookieStore },
      },
      env
    );

    return {
      route: mod,
      restore: () => {
        global.fetch = prevFetch;
      },
    };
  }

  function assertTxCookieCleared(res) {
    const c = res.cookies.get('e17_google_oauth_tx');
    assert.ok(c, 'Cleared tx cookie entry must be written');
    assert.equal(c.value, '');
    assert.equal(c.path, '/api/auth/google');
    assert.equal(c.maxAge, 0);
  }

  await t.test('4.1 Returns HTTP 500 when NEXT_PUBLIC_SITE_URL is missing in production', async () => {
    const { route, restore } = loadCallbackRoute({
      env: { NODE_ENV: 'production', GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csec' },
    });
    try {
      assert.ok(route && typeof route.GET === 'function', 'Callback route GET must exist');
      const res = await route.GET(createMockRequest('https://evil.test/api/auth/google/callback?code=abc&state=123'));
      assert.equal(res.status, 500);
      assert.equal(res.headers.has('location'), false);
    } finally {
      restore();
    }
  });

  await t.test('4.2 Rejects Google error, missing code/state, missing/tampered/expired tx cookie, and clears tx cookie', async () => {
    const validLmsTx = makeSignedTxCookie({ flow: 'lms', locale: 'id', next: '/admin' });
    const validMktEnTx = makeSignedTxCookie({ flow: 'marketing', locale: 'en', next: '/en/checkout' });
    const expiredTx = makeSignedTxCookie({ flow: 'lms', locale: 'id', next: '/admin', nowMs: Date.now() - 700_000 });

    const { route, restore } = loadCallbackRoute({});
    try {
      // Google error with verified LMS tx redirects to /login?error=auth_failed
      const rErrLms = await route.GET(
        createMockRequest(
          `https://course.test/api/auth/google/callback?error=access_denied&state=${validLmsTx.state}`,
          { e17_google_oauth_tx: validLmsTx.cookieValue }
        )
      );
      const locErrLms = new URL(rErrLms.headers.get('location'));
      assert.equal(locErrLms.pathname, '/login');
      assert.equal(locErrLms.searchParams.get('error'), 'auth_failed');
      assertTxCookieCleared(rErrLms);

      // Missing code with verified Marketing EN tx redirects to /en/pembeli/login?error=auth_failed
      const rNoCode = await route.GET(
        createMockRequest(
          `https://course.test/api/auth/google/callback?state=${validMktEnTx.state}`,
          { e17_google_oauth_tx: validMktEnTx.cookieValue }
        )
      );
      const locNoCode = new URL(rNoCode.headers.get('location'));
      assert.equal(locNoCode.pathname, '/en/pembeli/login');
      assert.equal(locNoCode.searchParams.get('error'), 'auth_failed');
      assertTxCookieCleared(rNoCode);

      // Expired tx cookie
      const rExpired = await route.GET(
        createMockRequest(
          `https://course.test/api/auth/google/callback?code=abc&state=${expiredTx.state}`,
          { e17_google_oauth_tx: expiredTx.cookieValue }
        )
      );
      assert.equal(new URL(rExpired.headers.get('location')).searchParams.get('error'), 'auth_failed');
      assertTxCookieCleared(rExpired);

      // Mismatched state
      const rBadState = await route.GET(
        createMockRequest(
          'https://course.test/api/auth/google/callback?code=abc&state=wrong-state',
          { e17_google_oauth_tx: validLmsTx.cookieValue }
        )
      );
      assert.equal(new URL(rBadState.headers.get('location')).searchParams.get('error'), 'auth_failed');
      assertTxCookieCleared(rBadState);

      // Missing cookie
      const rNoCookie = await route.GET(
        createMockRequest(`https://course.test/api/auth/google/callback?code=abc&state=${validLmsTx.state}`)
      );
      assert.equal(new URL(rNoCookie.headers.get('location')).searchParams.get('error'), 'auth_failed');
      assertTxCookieCleared(rNoCookie);
    } finally {
      restore();
    }
  });

  const googleEmail = 'account@example.test';
  const providerToken = (emailVerified) => `fixture.${Buffer.from(JSON.stringify({
    email: googleEmail, email_verified: emailVerified,
  })).toString('base64url')}.signature-fixture`;

  await t.test('4.3 Rejects failed Google token exchange, bad signInWithIdToken, incomplete session, or getUser mismatch', async () => {
    const tx = makeSignedTxCookie({ flow: 'marketing', locale: 'en', next: '/en/checkout?program=web' });

    // 1. Token exchange fails
    {
      const { route, restore } = loadCallbackRoute({
        fetchFn: async () => ({ ok: false, status: 400, json: async () => ({}) }),
      });
      try {
        const res = await route.GET(
          createMockRequest(
            `https://course.test/api/auth/google/callback?code=bad&state=${tx.state}`,
            { e17_google_oauth_tx: tx.cookieValue }
          )
        );
        const loc = new URL(res.headers.get('location'));
        assert.equal(loc.pathname, '/en/pembeli/login');
        assert.equal(loc.searchParams.get('error'), 'auth_failed');
        assertTxCookieCleared(res);
      } finally {
        restore();
      }
    }

    // 2. signInWithIdToken returns incomplete session
    {
      const { route, restore } = loadCallbackRoute({
        fetchFn: async () => ({ ok: true, json: async () => ({ id_token: providerToken(true), access_token: 'acc-tok' }) }),
        mockSupabase: {
          auth: {
            signInWithIdToken: async () => ({ data: { user: { id: USER_A }, session: {} }, error: null }),
            getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
          },
        },
      });
      try {
        const res = await route.GET(
          createMockRequest(
            `https://course.test/api/auth/google/callback?code=ok&state=${tx.state}`,
            { e17_google_oauth_tx: tx.cookieValue }
          )
        );
        const loc = new URL(res.headers.get('location'));
        assert.equal(loc.pathname, '/en/pembeli/login');
        assert.equal(loc.searchParams.get('error'), 'auth_failed');
        assertTxCookieCleared(res);
      } finally {
        restore();
      }
    }

    // 3. getUser identity mismatch
    {
      const { route, restore } = loadCallbackRoute({
        fetchFn: async () => ({ ok: true, json: async () => ({ id_token: providerToken(true), access_token: 'acc-tok' }) }),
        mockSupabase: {
          auth: {
            signInWithIdToken: async () => ({
              data: { user: { id: USER_A }, session: createValidSession(USER_A) },
              error: null,
            }),
            getUser: async () => ({ data: { user: { id: USER_B } }, error: null }),
          },
        },
      });
      try {
        const res = await route.GET(
          createMockRequest(
            `https://course.test/api/auth/google/callback?code=ok&state=${tx.state}`,
            { e17_google_oauth_tx: tx.cookieValue }
          )
        );
        const loc = new URL(res.headers.get('location'));
        assert.equal(loc.pathname, '/en/pembeli/login');
        assert.equal(loc.searchParams.get('error'), 'auth_failed');
        assertTxCookieCleared(res);
      } finally {
        restore();
      }
    }
  });

  await t.test('Google email proof is required before creating an Auth session or linking', async () => {
    const tx = makeSignedTxCookie({ next: '/en/checkout', locale: 'en' });
    for (const verified of [false, undefined, 'true']) {
      let authCalls = 0;
      const { route, restore } = loadCallbackRoute({
        fetchFn: async () => ({ ok: true, json: async () => ({ id_token: providerToken(verified) }) }),
        mockSupabase: { auth: {
          signInWithIdToken: async () => { authCalls++; return { error: new Error('fixture') }; },
        } },
      });
      try {
        const response = await route.GET(createMockRequest(
          `https://course.test/api/auth/google/callback?code=fixture&state=${tx.state}`,
          { e17_google_oauth_tx: tx.cookieValue }
        ));
        assert.equal(authCalls, 0);
        assert.equal(new URL(response.headers.get('location')).searchParams.get('error'), 'auth_failed');
        assertTxCookieCleared(response);
      } finally { restore(); }
    }
  });

  await t.test('marketing Google callback uses canonical staff role and does not prompt for OTP', async () => {
    const tx = makeSignedTxCookie({ next: '/mentor/batches/1', locale: 'en' });
    const { route, restore } = loadCallbackRoute({
      fetchFn: async () => ({ ok: true, json: async () => ({ id_token: providerToken(true) }) }),
      mockSupabase: {
        auth: {
          signInWithIdToken: async () => ({ data: { user: { id: USER_A }, session: createValidSession(USER_A) }, error: null }),
          getUser: async () => ({ data: { user: { id: USER_A, email: googleEmail } }, error: null }),
        },
        from: () => ({ select: () => ({ eq: () => ({
          maybeSingle: async () => ({ data: { id: USER_A, role: 'mentor' }, error: null }),
        }) }) }),
      },
    });
    try {
      const response = await route.GET(createMockRequest(
        `https://course.test/api/auth/google/callback?code=fixture&state=${tx.state}`, { e17_google_oauth_tx: tx.cookieValue }
      ));
      assert.equal(response.headers.get('location'), 'https://course.test/mentor/batches/1');
      assertTxCookieCleared(response);
    } finally { restore(); }
  });

  await t.test('4.4 Marketing flow: passes rawNonce to signInWithIdToken, verifies profile, and redirects to safe next (incl. 50 UUIDs)', async () => {
    const fiftyUuids = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1)).join(',');
    const targetNext = `/en/checkout?program=web&tier=junior&modules=${fiftyUuids}`;
    const tx = makeSignedTxCookie({ flow: 'marketing', locale: 'en', next: targetNext });

    let capturedSignInArgs = null;
    const { route, restore } = loadCallbackRoute({
      fetchFn: async () => ({
        ok: true,
        json: async () => ({ id_token: providerToken(true), access_token: 'google-access-tok' }),
      }),
      mockSupabase: {
        auth: {
          signInWithIdToken: async (args) => {
            capturedSignInArgs = args;
            return {
              data: { user: { id: USER_A }, session: createValidSession(USER_A) },
              error: null,
            };
          },
          getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: USER_A, role: null }, error: null }),
            }),
          }),
        }),
      },
    });
    try {
      const res = await route.GET(
        createMockRequest(
          `https://course.test/api/auth/google/callback?code=google-code&state=${tx.state}`,
          { e17_google_oauth_tx: tx.cookieValue }
        )
      );
      assert.equal(capturedSignInArgs.provider, 'google');
      assert.equal(capturedSignInArgs.token, providerToken(true));
      assert.equal(capturedSignInArgs.access_token, 'google-access-tok');
      assert.equal(
        crypto.createHash('sha256').update(capturedSignInArgs.nonce).digest('hex'),
        tx.hashedNonce
      );

      const loc = new URL(res.headers.get('location'));
      assert.equal(loc.pathname, '/en/checkout');
      assert.equal(loc.searchParams.get('program'), 'web');
      assert.equal(loc.searchParams.get('tier'), 'junior');
      assert.equal(loc.searchParams.get('modules'), fiftyUuids);
      assertTxCookieCleared(res);
    } finally {
      restore();
    }

    // Profile unavailable in marketing flow
    const { route: missingProfRoute, restore: restore2 } = loadCallbackRoute({
      fetchFn: async () => ({
        ok: true,
        json: async () => ({ id_token: providerToken(true), access_token: 'google-access-tok' }),
      }),
      mockSupabase: {
        auth: {
          signInWithIdToken: async () => ({
            data: { user: { id: USER_A }, session: createValidSession(USER_A) },
            error: null,
          }),
          getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: USER_B, role: null }, error: null }),
            }),
          }),
        }),
      },
    });
    try {
      const res = await missingProfRoute.GET(
        createMockRequest(
          `https://course.test/api/auth/google/callback?code=google-code&state=${tx.state}`,
          { e17_google_oauth_tx: tx.cookieValue }
        )
      );
      const loc = new URL(res.headers.get('location'));
      assert.equal(loc.pathname, '/en/pembeli/login');
      assert.equal(loc.searchParams.get('error'), 'profile_unavailable');
      const returnedNext = new URL(loc.searchParams.get('next'), 'https://course.test');
      assert.equal(returnedNext.pathname, '/en/checkout');
      assert.equal(returnedNext.searchParams.get('program'), 'web');
      assert.equal(returnedNext.searchParams.get('tier'), 'junior');
      assert.equal(returnedNext.searchParams.get('modules'), fiftyUuids);
      assertTxCookieCleared(res);
    } finally {
      restore2();
    }
  });

  await t.test('4.5 LMS flow: enforces role-bound redirects, prevents escalation, and handles profile_unavailable', async () => {
    const cases = [
      { role: 'admin', next: '/admin/users', expected: '/admin/users' },
      { role: 'superadmin', next: '/siswa', expected: '/admin' },
      { role: 'super_admin', next: null, expected: '/admin' },
      { role: 'mentor', next: '/mentor/batches/1', expected: '/mentor/batches/1' },
      { role: 'mentor', next: '/admin', expected: '/mentor' },
      { role: 'siswa', next: null, expected: '/siswa' },
      { role: 'siswa', next: '/siswa/courses', expected: '/siswa/courses' },
      { role: null, next: '/admin', expected: '/pembeli/kelas-saya' },
      { role: null, next: '/checkout?program=web', expected: '/checkout?program=web' },
    ];

    for (const tc of cases) {
      const tx = makeSignedTxCookie({ flow: 'lms', locale: 'id', next: tc.next });
      const { route, restore } = loadCallbackRoute({
        fetchFn: async () => ({
          ok: true,
          json: async () => ({ id_token: providerToken(true), access_token: 'acc-tok' }),
        }),
        mockSupabase: {
          auth: {
            signInWithIdToken: async () => ({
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
        },
      });
      try {
        const res = await route.GET(
          createMockRequest(
            `https://course.test/api/auth/google/callback?code=c&state=${tx.state}`,
            { e17_google_oauth_tx: tx.cookieValue }
          )
        );
        const loc = new URL(res.headers.get('location'));
        assert.equal(loc.pathname + loc.search, tc.expected);
        assertTxCookieCleared(res);
      } finally {
        restore();
      }
    }

    // Missing LMS profile -> /login?error=profile_unavailable
    const tx = makeSignedTxCookie({ flow: 'lms', locale: 'id', next: '/admin' });
    const { route, restore } = loadCallbackRoute({
      fetchFn: async () => ({
        ok: true,
        json: async () => ({ id_token: providerToken(true), access_token: 'acc-tok' }),
      }),
      mockSupabase: {
        auth: {
          signInWithIdToken: async () => ({
            data: { user: { id: USER_A }, session: createValidSession(USER_A) },
            error: null,
          }),
          getUser: async () => ({ data: { user: { id: USER_A } }, error: null }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      },
    });
    try {
      const res = await route.GET(
        createMockRequest(
          `https://course.test/api/auth/google/callback?code=c&state=${tx.state}`,
          { e17_google_oauth_tx: tx.cookieValue }
        )
      );
      const loc = new URL(res.headers.get('location'));
      assert.equal(loc.pathname, '/login');
      assert.equal(loc.searchParams.get('error'), 'profile_unavailable');
      assertTxCookieCleared(res);
    } finally {
      restore();
    }
  });
});

// ====================================================================
// SUITE 5: Static Security Invariants Across UI Entrypoints
// ====================================================================
test('SUITE 5: Static invariants for direct first-party Google OAuth entrypoints', () => {
  const uiFiles = [
    'src/app/(auth)/login/page.tsx',
    'src/app/[locale]/(marketing)/pembeli/login/page.tsx',
    'src/app/[locale]/(marketing)/pembeli/register/page.tsx',
    'src/components/marketing/sections/CheckoutLoginModal.tsx',
  ];

  for (const rel of uiFiles) {
    const src = fs.readFileSync(path.resolve(ROOT, rel), 'utf8');
    assert.equal(src.includes('@react-oauth/google'), false, `${rel} must not import @react-oauth/google`);
    assert.equal(src.includes('signInWithIdToken'), false, `${rel} must not call signInWithIdToken`);
    assert.equal(src.includes('signInWithOAuth'), false, `${rel} must use /api/auth/google instead of signInWithOAuth`);
    assert.equal(src.includes("rpc('ensure_marketing_profile')"), false, `${rel} must not call ensure_marketing_profile RPC`);
    assert.equal(src.includes('qkvjkcakxwiwmevgrgku.supabase.co'), false, `${rel} must not hardcode supabase domain`);
    assert.match(src, /buildGoogleOAuthStartUrl/, `${rel} must use buildGoogleOAuthStartUrl`);
  }

  for (const marketingRel of uiFiles.slice(1)) {
    const src = fs.readFileSync(path.resolve(ROOT, marketingRel), 'utf8');
    assert.match(src, /useLocale\(\)/, `${marketingRel} must keep useLocale()`);
    assert.match(src, /buildMarketingAuthTarget\(/, `${marketingRel} must keep buildMarketingAuthTarget(`);
  }
});
