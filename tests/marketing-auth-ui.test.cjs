/**
 * tests/marketing-auth-ui.test.cjs
 * Mocked Component-Handler & Render-State Probes (Offline Harness, No DOM/Browser Lifecycle)
 * Task 1: Marketing Auth Entrypoints: Login, Register, and CheckoutLoginModal
 *
 * Runs offline with Node.js built-in `node:test` and `node:assert/strict`.
 * Validates handler execution, transitions, identity binding, safe errors,
 * partial recovery sequences, and locale crosslinks against simulated component boundaries.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');

const ROOT = path.resolve(__dirname, '..');

// Generate valid v4 UUID fixture
function generateUuid(index) {
  const hex = index.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

const USER_A = generateUuid(1);
const USER_B = generateUuid(2);

function createValidSession(userId) {
  return {
    access_token: 'valid-access-token',
    refresh_token: 'valid-refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: userId },
  };
}

async function pendingSignup() {
  return { error: null, data: { user: { id: USER_A, identities: [{ id: 'fixture-identity' }] }, session: null } };
}

async function verifiedSignupOtp() {
  return { error: null, data: { user: { id: USER_A }, session: createValidSession(USER_A) } };
}

function enterSignupEmail(tree) {
  const input = findElement(tree, (node) => node.type === 'input' && node.props.type === 'email');
  assert.ok(input, 'Signup email input is present');
  input.props.onChange({ target: { value: 'reader@example.test' } });
}

function verifySignupStep(tree) {
  const step = findElement(tree, (node) => typeof node.props?.onVerify === 'function');
  assert.ok(step, 'Signup must pass through the email OTP step');
  return step.props.onVerify('123456');
}

// External Next request/response cookie boundary for the executed middleware matrix.
function memoryCookies() {
  const values = new Map();
  return {
    has: (name) => values.has(name),
    get: (name) => values.get(name),
    getAll: () => [...values.values()],
    set: (name, value, options = {}) => {
      const cookie = typeof name === 'object' ? name : { name, value, ...options };
      values.set(cookie.name, cookie);
    },
    delete: (name) => values.delete(name),
  };
}
class MockNextURL extends URL {
  clone() { return new MockNextURL(this.href); }
}
function middlewareRequest(url) {
  const nextUrl = new MockNextURL(url);
  return { url: nextUrl.href, nextUrl, cookies: memoryCookies() };
}

// React component test harness simulating useState, useTransition, useEffect, and next/navigation
function createComponentHarness({
  locale = 'id',
  searchParams = new URLSearchParams(),
  mockSupabase = {},
  actionHandler = async () => ({ ok: true, userId: USER_A }),
  leadHandler = async () => ({ ok: true, recorded: true }),
  mockWindow = { location: { origin: 'https://course.test', href: '' } },
} = {}) {
  const navigationCalls = [];
  const stateStore = new Map();
  let stateCursor = 0;
  const effectsQueue = [];
  const layoutEffectsQueue = [];
  const layoutEffects = [];
  let layoutCursor = 0;
  let currentTransition = Promise.resolve();

  const router = {
    push: (url) => navigationCalls.push(['push', url]),
    replace: (url) => navigationCalls.push(['replace', url]),
    refresh: () => navigationCalls.push(['refresh']),
  };

  const harnessReact = {
    ...React,
    useState: (initial) => {
      const id = stateCursor++;
      if (!stateStore.has(id)) {
        stateStore.set(id, typeof initial === 'function' ? initial() : initial);
      }
      const setter = (val) => {
        const nextVal = typeof val === 'function' ? val(stateStore.get(id)) : val;
        stateStore.set(id, nextVal);
      };
      return [stateStore.get(id), setter];
    },
    useTransition: () => {
      const [isPending, setIsPending] = harnessReact.useState(false);
      const startTransition = (callback) => {
        setIsPending(true);
        currentTransition = Promise.resolve(callback())
          .finally(() => {
            setIsPending(false);
          });
      };
      return [isPending, startTransition];
    },
    useEffect: (effect) => {
      effectsQueue.push(effect);
    },
    useId: () => `test-id-${stateCursor++}`,
    useRef: (initial) => harnessReact.useState(() => ({ current: initial }))[0],
    useLayoutEffect: (effect, deps) => {
      const i = layoutCursor++;
      const previous = layoutEffects[i];
      if (!previous || deps.some((dep, index) => !Object.is(dep, previous.deps[index]))) {
        layoutEffectsQueue.push(() => {
          previous?.cleanup?.();
          layoutEffects[i] = { deps, cleanup: effect() };
        });
      }
    },
  };

  const completeProfile = async () => {
    const result = await actionHandler();
    // Older scenario fixtures describe the outcome and identity; an omitted role denotes a buyer.
    return result?.ok === true && !Object.hasOwn(result, 'role') ? { ...result, role: null } : result;
  };
  const mocks = {
    react: harnessReact,
    'next-intl': require('./intl-test-messages.cjs').nextIntlMock(() => locale),
    'next/navigation': {
      useRouter: () => router,
      useSearchParams: () => searchParams,
      usePathname: () => (locale === 'en' ? '/en/pembeli/login' : '/pembeli/login'),
    },
    '@supabase/ssr': {
      createBrowserClient: () => mockSupabase,
      createServerClient: () => mockSupabase,
    },
    'next/server': {
      NextResponse: {
        next: () => ({ status: 200, headers: new Headers(), cookies: memoryCookies() }),
        redirect: (url) => ({ status: 307, headers: new Headers({ location: String(url) }), cookies: memoryCookies() }),
      },
    },
    '@/utils/supabase/client': {
      createClient: () => mockSupabase,
    },
    '../auth-actions': {
      completeMarketingProfileAction: completeProfile,
      recordSignupLeadAction: async () => leadHandler(),
    },
    '@/app/[locale]/(marketing)/pembeli/auth-actions': {
      completeMarketingProfileAction: completeProfile,
      recordSignupLeadAction: async () => leadHandler(),
    },
  };

  function loadTs(rel) {
    const fullPath = path.resolve(ROOT, rel);
    const source = fs.readFileSync(fullPath, 'utf8');
    const transpiled = ts.transpileModule(source, {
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
      if (id === '@/components/ui/button') {
        return {
          Button: (props) => React.createElement('button', props, props.children),
        };
      }
      if (id === '@/components/ui/input') {
        return { Input: (props) => React.createElement('input', props) };
      }
      if (id === 'lucide-react') {
        const dummyIcon = (props) => React.createElement('svg', props);
        return new Proxy({}, { get: () => dummyIcon });
      }
      if (id === 'framer-motion') {
        return {
          motion: {
            div: (props) => React.createElement('div', props, props.children),
          },
          AnimatePresence: ({ children }) => children,
        };
      }
      if (id === 'next/link') {
        return (props) => React.createElement('a', { ...props, href: props.href }, props.children);
      }
      if (id === '@/lib/marketing-return-path' || id.endsWith('marketing-return-path')) {
        return loadTs('src/lib/marketing-return-path.ts');
      }
      if (id === '@/lib/marketing-auth-flow' || id.endsWith('marketing-auth-flow')) {
        return loadTs('src/lib/marketing-auth-flow.ts');
      }
      if (id === '../data/marketing-data' || id.endsWith('marketing-data')) {
        return loadTs('src/components/marketing/data/marketing-data.ts');
      }
      if (id.startsWith('@/')) {
        const tsPath = 'src/' + id.slice(2) + '.ts';
        const tsxPath = 'src/' + id.slice(2) + '.tsx';
        if (fs.existsSync(path.resolve(ROOT, tsPath))) return loadTs(tsPath);
        if (fs.existsSync(path.resolve(ROOT, tsxPath))) return loadTs(tsxPath);
      }
      return require(id);
    };

    const fn = new Function('module', 'exports', 'require', 'React', 'process', 'window', 'setTimeout', transpiled);
    fn(
      m,
      m.exports,
      customRequire,
      harnessReact,
      { env: { ...process.env } },
      mockWindow,
      (fn) => {
        fn();
        return 1;
      }
    );
    return m.exports;
  }

  function resetCursor() {
    stateCursor = 0;
    layoutCursor = 0;
  }

  function flushEffects() {
    while (effectsQueue.length > 0) {
      const eff = effectsQueue.shift();
      eff();
    }
  }

  return {
    loadTs,
    router,
    navigationCalls,
    mockWindow,
    resetCursor,
    flushEffects,
    flushLayoutEffects: () => layoutEffectsQueue.splice(0).forEach((effect) => effect()),
    waitTransition: () => currentTransition,
    getState: (idx) => stateStore.get(idx),
  };
}

function renderComponentTree(rootElement) {
  if (!rootElement) return null;
  if (rootElement.type === React.Suspense || typeof rootElement.type === 'function') {
    const rendered = rootElement.type === React.Suspense
      ? rootElement.props.children
      : rootElement.type(rootElement.props || {});
    const walk = (node) => {
      if (Array.isArray(node)) return node.flatMap(walk);
      if (!React.isValidElement(node)) return node;
      if (['MarketingAuthShell', 'PasswordInput'].includes(node.type?.name)) return walk(node.type(node.props));
      return node.props.children === undefined ? node : React.cloneElement(node, {}, walk(node.props.children));
    };
    return rootElement.type === React.Suspense ? renderComponentTree(rendered) : walk(rendered);
  }
  return rootElement;
}

function findElement(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  if (node.props && node.props.children) {
    const children = Array.isArray(node.props.children) ? node.props.children : [node.props.children];
    for (const child of children) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
  }
  return null;
}

function findElementsByType(node, type) {
  const results = [];
  function walk(n) {
    if (!n || typeof n !== 'object') return;
    if (
      n.type === type ||
      (typeof n.type === 'string' && n.type.toLowerCase() === type) ||
      (type === 'button' && typeof n.type === 'function' && (n.type.name === 'Button' || n.props?.onClick)) ||
      (type === 'button' && n.props && typeof n.props.onClick === 'function')
    ) {
      results.push(n);
    }
    if (n.props && n.props.children) {
      const children = Array.isArray(n.props.children) ? n.props.children : [n.props.children];
      for (const c of children) walk(c);
    }
  }
  walk(node);
  return results;
}

function extractText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(extractText).join(' ');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return extractText(node.props?.children);
}

test('Marketing login and register toggle password visibility without changing autocomplete or submitting', () => {
  for (const [entry, locale, autocomplete, show, hide] of [
    ['login', 'id', 'current-password', 'Tampilkan kata sandi', 'Sembunyikan kata sandi'],
    ['register', 'en', 'new-password', 'Show password', 'Hide password'],
  ]) {
    const harness = createComponentHarness({ locale });
    const Page = harness.loadTs(`src/app/[locale]/(marketing)/pembeli/${entry}/page.tsx`).default;
    const render = () => {
      harness.resetCursor();
      return renderComponentTree(Page());
    };
    const field = (tree) => findElement(tree, (n) => n.type === 'input' && n.props.autoComplete === autocomplete);
    const toggle = (tree) => findElement(tree, (n) => n.type === 'button' && typeof n.props['aria-pressed'] === 'boolean');
    let tree = render();
    assert.equal(field(tree).props.type, 'password');
    const reveal = toggle(tree);
    assert.ok(reveal, `${entry} visibility toggle exists`);
    assert.equal(reveal.props.type, 'button');
    assert.equal(reveal.props['aria-label'], show);
    assert.equal(reveal.props['aria-pressed'], false);
    reveal.props.onClick();
    tree = render();
    assert.equal(field(tree).props.type, 'text');
    assert.equal(toggle(tree).props['aria-pressed'], true);
    assert.equal(toggle(tree).props['aria-label'], hide);
    toggle(tree).props.onClick();
    assert.equal(field(render()).props.type, 'password');
    assert.deepEqual(harness.navigationCalls, []);
  }
});

// ====================================================================
// SUITE 1: Marketing Login Page Mocked Behavioral Probes
// ====================================================================
test('SUITE 1: Marketing Login Page Mocked Behavioral Probes', async (t) => {
  await t.test('1.1 Forgot-password link: English points to the marketing /en/pembeli/lupa-password page with localized target', () => {
    const harness = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams('next=%2Fen%2Fcheckout'),
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    const LoginPage = mod.default;
    harness.resetCursor();
    const element = renderComponentTree(LoginPage());

    const forgotLink = findElement(element, (n) => n.props && n.props.href && String(n.props.href).includes('lupa-password'));
    assert.ok(forgotLink, 'Forgot password link must exist');
    const href = forgotLink.props.href;
    assert.ok(href.startsWith('/en/pembeli/lupa-password?'), `Href must use the English marketing recovery page, received: ${href}`);
    assert.equal(href.includes('/forgot-password'), false, 'Marketing login must not send buyers to the LMS recovery page');
    assert.match(href, /next=%2Fen%2Fcheckout/);
  });

  await t.test('1.2 Login rejects missing error property or malformed envelope without navigating', async () => {
    let signInCalled = false;
    let actionCalls = 0;
    const mockSupabase = {
      auth: {
        signInWithPassword: async () => {
          signInCalled = true;
          // Malformed receipt: missing error field entirely
          return { data: { user: { id: USER_A }, session: createValidSession(USER_A) } };
        },
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase,
      actionHandler: async () => {
        actionCalls++;
        return { ok: true, userId: USER_A };
      },
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    const LoginPage = mod.default;

    harness.resetCursor();
    const tree = renderComponentTree(LoginPage());
    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Login form must exist');

    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    assert.equal(signInCalled, true);
    assert.equal(actionCalls, 0, 'Profile action must NOT be called on malformed sign-in');
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);
  });

  await t.test('1.3 Login rejects user ID mismatch between signInWithPassword and completeMarketingProfileAction', async () => {
    let signInCalled = false;
    let actionCalls = 0;
    const mockSupabase = {
      auth: {
        signInWithPassword: async () => {
          signInCalled = true;
          return {
            error: null,
            data: { user: { id: USER_A }, session: createValidSession(USER_A) },
          };
        },
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase,
      actionHandler: async () => {
        actionCalls++;
        return { ok: true, userId: USER_B }; // Mismatch
      },
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    const LoginPage = mod.default;

    harness.resetCursor();
    const tree = renderComponentTree(LoginPage());
    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Login form must exist');

    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    assert.equal(signInCalled, true);
    assert.equal(actionCalls, 1);
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);
    harness.resetCursor();
    const reRendered = renderComponentTree(LoginPage());
    assert.match(extractText(reRendered), /identitas akun/i);
  });

  await t.test('1.4 Login navigates to safe redirect on valid session and matching profile', async () => {
    const mockSupabase = {
      auth: {
        signInWithPassword: async () => ({
          error: null,
          data: { user: { id: USER_A }, session: createValidSession(USER_A) },
        }),
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams('next=%2Fpembeli%2Fkelas-saya'),
      mockSupabase,
      actionHandler: async () => ({ ok: true, userId: USER_A }),
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    const LoginPage = mod.default;

    harness.resetCursor();
    const tree = renderComponentTree(LoginPage());
    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Login form must exist');

    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    const pushCalls = harness.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushCalls.length, 1);
    assert.equal(pushCalls[0][1], '/pembeli/kelas-saya');
  });

  await t.test('authenticated marketing password login uses canonical staff role rather than the requested checkout', async () => {
    const harness = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams({ next: '/en/checkout?program=web&tier=complete' }),
      mockSupabase: { auth: { signInWithPassword: async () => ({
        data: { user: { id: USER_A }, session: createValidSession(USER_A) }, error: null,
      }) } },
      actionHandler: async () => ({ ok: true, userId: USER_A, role: 'mentor' }),
    });
    const { default: LoginPage } = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    harness.resetCursor();
    const tree = renderComponentTree(LoginPage());
    await findElement(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
    await harness.waitTransition();
    assert.deepEqual(harness.navigationCalls, [['push', '/mentor'], ['refresh']]);
  });

  await t.test('1.5 Google OAuth navigates to /api/auth/google, restores loading on throw, and renders google_not_configured error', async () => {
    const navHarness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams('next=%2Fpembeli%2Fkelas-saya'),
    });
    const navMod = navHarness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    navHarness.resetCursor();
    const navTree = renderComponentTree(navMod.default());
    const navGoogleBtn = findElementsByType(navTree, 'button').find((b) => b.props && b.props.type === 'button' && b.props.onClick);
    assert.ok(navGoogleBtn, 'Google button must exist');

    await navGoogleBtn.props.onClick();
    assert.equal(
      navHarness.mockWindow.location.href,
      '/api/auth/google?flow=marketing&locale=id&next=%2Fpembeli%2Fkelas-saya'
    );

    const throwHarness = createComponentHarness({
      locale: 'id',
      mockWindow: {
        location: {
          origin: 'https://course.test',
          assign: () => {
            throw new Error('navigation failed');
          },
        },
      },
    });
    const mod = throwHarness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    const LoginPage = mod.default;

    throwHarness.resetCursor();
    let tree = renderComponentTree(LoginPage());
    const buttons = findElementsByType(tree, 'button');
    const googleBtn = buttons.find((b) => b.props && b.props.type === 'button' && b.props.onClick);
    assert.ok(googleBtn, 'Google button must exist');

    await googleBtn.props.onClick();

    throwHarness.resetCursor();
    tree = renderComponentTree(LoginPage());
    const renderedGoogleBtn = findElementsByType(tree, 'button').find((b) => b.props && b.props.type === 'button' && b.props.onClick);
    assert.equal(renderedGoogleBtn.props.disabled, false, 'Loading must be restored so button is not disabled');
    assert.match(extractText(tree), /Terjadi kesalahan saat memulai autentikasi Google/);

    const errHarness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams('error=google_not_configured'),
    });
    const errMod = errHarness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    errHarness.resetCursor();
    let errTree = renderComponentTree(errMod.default());
    errHarness.flushEffects();
    errHarness.resetCursor();
    errTree = renderComponentTree(errMod.default());
    assert.match(
      extractText(errTree),
      /Autentikasi Google belum dikonfigurasi pada server\. Gunakan login email atau hubungi pengelola\./
    );
  });

  await t.test('1.6 Signout failure does not clear partial profile error UI', async () => {
    let signOutCalled = false;
    const mockSupabase = {
      auth: {
        signOut: async () => {
          signOutCalled = true;
          return { error: { message: 'Network disconnect' } };
        },
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams('error=profile_unavailable'),
      mockSupabase,
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    const LoginPage = mod.default;

    harness.resetCursor();
    let tree = renderComponentTree(LoginPage());
    harness.flushEffects();

    harness.resetCursor();
    tree = renderComponentTree(LoginPage());
    const buttons = findElementsByType(tree, 'button');
    const signOutBtn = buttons.find((b) => b.props && b.props.children && String(b.props.children).includes('Keluar'));
    assert.ok(signOutBtn, 'Sign out button must exist in partial profile state');

    await signOutBtn.props.onClick();
    assert.equal(signOutCalled, true);

    harness.resetCursor();
    tree = renderComponentTree(LoginPage());
    assert.match(extractText(tree), /Gagal keluar akun/i);
    assert.ok(findElementsByType(tree, 'button').some((b) => /Coba/i.test(extractText(b))), 'Partial profile retry must still be present');
  });
});

// ====================================================================
// SUITE 2: Marketing Register Page Mocked Behavioral Probes
// ====================================================================
test('SUITE 2: Marketing Register Page Mocked Behavioral Probes', async (t) => {
  await t.test('2.1 Valid signup without session shows confirmation and does not call profile completion or navigate', async () => {
    let signUpCalled = false;
    let actionCalls = 0;
    const mockSupabase = {
      auth: {
        signUp: async () => {
          signUpCalled = true;
          return {
            error: null,
            data: { user: { id: USER_A }, session: null },
          };
        },
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase,
      actionHandler: async () => {
        actionCalls++;
        return { ok: true, userId: USER_A };
      },
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
    const RegisterPage = mod.default;

    harness.resetCursor();
    const tree = renderComponentTree(RegisterPage());
    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Register form must exist');

    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    assert.equal(signUpCalled, true);
    assert.equal(actionCalls, 0, 'Must NOT invoke completeMarketingProfileAction when session is null');
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);

    harness.resetCursor();
    const reRendered = renderComponentTree(RegisterPage());
    assert.match(extractText(reRendered), /Pendaftaran berhasil.*periksa.*email/i);
  });

  await t.test('2.2 Malformed signup (user.id empty or missing error) is rejected without success confirmation', async () => {
    let signUpCalled = false;
    const mockSupabase = {
      auth: {
        signUp: async () => {
          signUpCalled = true;
          return { data: { user: { id: '' } } };
        },
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase,
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
    const RegisterPage = mod.default;

    harness.resetCursor();
    const tree = renderComponentTree(RegisterPage());
    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Register form must exist');

    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    assert.equal(signUpCalled, true);
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);

    harness.resetCursor();
    const reRendered = renderComponentTree(RegisterPage());
    assert.equal(extractText(reRendered).includes('Pendaftaran berhasil! Silakan periksa'), false);
    assert.match(extractText(reRendered), /Gagal mendaftar akun/);
  });

  await t.test('2.3 Verified signup with missing profile enters partial profile retry/signout sequence bound to initial ID', async () => {
    let actions = 0;
    let currentActionId = USER_B; // First retry will return B (mismatch)
    const mockSupabase = {
      auth: {
        signUp: pendingSignup,
        verifyOtp: verifiedSignupOtp,
        signOut: async () => ({ error: null }),
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams('program=web-dev&tier=junior'),
      mockSupabase,
      actionHandler: async () => {
        actions++;
        if (actions === 1) {
          return { ok: false, code: 'PROFILE_UNAVAILABLE', message: 'Profile not found' };
        }
        return { ok: true, userId: currentActionId };
      },
    });
    const mod = harness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
    const RegisterPage = mod.default;

    harness.resetCursor();
    enterSignupEmail(renderComponentTree(RegisterPage()));
    harness.resetCursor();
    let tree = renderComponentTree(RegisterPage());
    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Register form must exist');

    // 1. Register and verify the emailed code before attempting profile completion.
    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    assert.equal(actions, 0);
    harness.resetCursor();
    await verifySignupStep(renderComponentTree(RegisterPage()));
    assert.equal(actions, 1);
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);

    // 2. Re-render in partial profile state
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    let retryBtn = findElementsByType(tree, 'button').find((b) => /Coba Lagi/i.test(extractText(b)));
    assert.ok(retryBtn, 'Retry button must exist in register partial profile state');
    assert.equal(findElement(tree, (n) => n.type === 'form'), null, 'Signup form must be hidden in partial profile state');

    // 3. Retry with mismatched identity USER_B
    await retryBtn.props.onClick();
    await harness.waitTransition();
    assert.equal(actions, 2);
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0, 'Must NOT navigate when retry returns mismatched identity');

    // 4. Retry with matching identity USER_A succeeds and navigates
    currentActionId = USER_A;
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    retryBtn = findElementsByType(tree, 'button').find((b) => /Coba Lagi/i.test(extractText(b)));
    assert.ok(retryBtn);

    await retryBtn.props.onClick();
    await harness.waitTransition();
    assert.equal(actions, 3);
    const pushCalls = harness.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushCalls.length, 1);
    assert.equal(pushCalls[0][1], '/belajar-mandiri/web-dev');
  });

  await t.test('2.4 Register Google OAuth navigates to /api/auth/google, restores loading on throw, and renders URL Google errors', async () => {
    const navHarness = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams('program=web-dev&tier=junior'),
    });
    const navMod = navHarness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
    navHarness.resetCursor();
    const navTree = renderComponentTree(navMod.default());
    const navGoogleBtn = findElementsByType(navTree, 'button').find((b) => b.props && b.props.type === 'button' && b.props.onClick);
    assert.ok(navGoogleBtn);
    await navGoogleBtn.props.onClick();
    assert.equal(
      navHarness.mockWindow.location.href,
      '/api/auth/google?flow=marketing&locale=en&next=%2Fen%2Fbelajar-mandiri%2Fweb-dev'
    );

    const throwHarness = createComponentHarness({
      locale: 'id',
      mockWindow: {
        location: {
          origin: 'https://course.test',
          assign: () => {
            throw new Error('OAuth navigation exception');
          },
        },
      },
    });
    const mod = throwHarness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
    const RegisterPage = mod.default;

    throwHarness.resetCursor();
    let tree = renderComponentTree(RegisterPage());
    let googleBtn = findElementsByType(tree, 'button').find((b) => b.props && b.props.type === 'button' && b.props.onClick);
    assert.ok(googleBtn);
    await googleBtn.props.onClick();

    throwHarness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    googleBtn = findElementsByType(tree, 'button').find((b) => b.props && b.props.type === 'button' && b.props.onClick);
    assert.equal(googleBtn.props.disabled, false);
    assert.match(extractText(tree), /Terjadi kesalahan saat memulai pendaftaran dengan Google/);

    for (const [errCode, pattern] of [
      ['google_not_configured', /Autentikasi Google belum dikonfigurasi pada server\. Gunakan login email atau hubungi pengelola\./],
      ['auth_failed', /Autentikasi Google gagal atau sesi telah berakhir\. Silakan coba lagi\./],
    ]) {
      const errHarness = createComponentHarness({
        locale: 'id',
        searchParams: new URLSearchParams(`error=${errCode}`),
      });
      const errMod = errHarness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
      errHarness.resetCursor();
      let errTree = renderComponentTree(errMod.default());
      errHarness.flushEffects();
      errHarness.resetCursor();
      errTree = renderComponentTree(errMod.default());
      assert.match(extractText(errTree), pattern);
    }
  });

  await t.test('2.5 Executed locale crosslink roundtrip preserves valid selection and safe target in both id and en locales', async () => {
    for (const locale of ['id', 'en']) {
      const loginHarness = createComponentHarness({
        locale,
        searchParams: new URLSearchParams(`program=fullstack&tier=junior&modules=${USER_A}`),
      });
      const loginMod = loginHarness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
      loginHarness.resetCursor();
      const loginTree = renderComponentTree(loginMod.default());

      const registerLink = findElement(loginTree, (n) => n.props && n.props.href && String(n.props.href).includes('register'));
      assert.ok(registerLink, `Register link must exist in ${locale} login page`);
      const href = registerLink.props.href;
      if (locale === 'en') {
        assert.ok(href.startsWith('/en/pembeli/register?'));
      } else {
        assert.ok(href.startsWith('/pembeli/register?'));
      }

      // Parse the link query and simulate landing on RegisterPage
      const registerQuery = new URL(href, 'https://course.test').searchParams;
      const registerHarness = createComponentHarness({
        locale,
        searchParams: registerQuery,
        mockSupabase: { auth: { signUp: pendingSignup, verifyOtp: verifiedSignupOtp } },
        actionHandler: async () => ({ ok: true, userId: USER_A }),
      });
      const registerMod = registerHarness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
      registerHarness.resetCursor();
      enterSignupEmail(renderComponentTree(registerMod.default()));
      registerHarness.resetCursor();
      const registerTree = renderComponentTree(registerMod.default());
      const form = findElement(registerTree, (n) => n.type === 'form');
      assert.ok(form);

      await form.props.onSubmit({ preventDefault: () => {} });
      await registerHarness.waitTransition();
      registerHarness.resetCursor();
      await verifySignupStep(renderComponentTree(registerMod.default()));

      const pushCalls = registerHarness.navigationCalls.filter(([op]) => op === 'push');
      assert.equal(pushCalls.length, 1);
      const pushedTarget = pushCalls[0][1];
      const parsedPushed = new URL(pushedTarget, 'https://course.test');
      if (locale === 'en') {
        assert.ok(parsedPushed.pathname.startsWith('/en/belajar-mandiri/fullstack'));
      } else {
        assert.ok(parsedPushed.pathname.startsWith('/belajar-mandiri/fullstack'));
      }
      assert.equal(parsedPushed.searchParams.get('modules'), USER_A);
    }
  });

  await t.test('2.6 Executed locale crosslink with invalid modules carries rejection landing to register', async () => {
    const loginHarness = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams('program=fullstack&tier=complete&modules=bad-uuid'),
    });
    const loginMod = loginHarness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    loginHarness.resetCursor();
    const loginTree = renderComponentTree(loginMod.default());

    const registerLink = findElement(loginTree, (n) => n.props && n.props.href && String(n.props.href).includes('register'));
    assert.ok(registerLink);
    const href = registerLink.props.href;
    assert.match(href, /error=invalid_selection/);

    const registerQuery = new URL(href, 'https://course.test').searchParams;
    const registerHarness = createComponentHarness({
      locale: 'en',
      searchParams: registerQuery,
      mockSupabase: { auth: { signUp: pendingSignup, verifyOtp: verifiedSignupOtp } },
      actionHandler: async () => ({ ok: true, userId: USER_A }),
    });
    const registerMod = registerHarness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
    registerHarness.resetCursor();
    enterSignupEmail(renderComponentTree(registerMod.default()));
    registerHarness.resetCursor();
    const registerTree = renderComponentTree(registerMod.default());
    const form = findElement(registerTree, (n) => n.type === 'form');
    assert.ok(form);

    await form.props.onSubmit({ preventDefault: () => {} });
    await registerHarness.waitTransition();
    registerHarness.resetCursor();
    await verifySignupStep(renderComponentTree(registerMod.default()));

    const pushCalls = registerHarness.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushCalls.length, 1);
    const parsedPushed = new URL(pushCalls[0][1], 'https://course.test');
    assert.notEqual(parsedPushed.pathname, '/checkout');
    assert.notEqual(parsedPushed.pathname, '/en/checkout');
    assert.equal(parsedPushed.searchParams.get('error'), 'invalid_selection');
  });

  await t.test('2.7 Register blocks invalid typed email before signUp and displays clear Indonesian error messages', async () => {
    let signUpCalls = 0;
    let signUpError = { code: 'email_address_invalid', message: 'Unable to validate email address: invalid format' };
    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase: {
        auth: {
          signUp: async () => {
            signUpCalls++;
            return { data: { user: null, session: null }, error: signUpError };
          },
        },
      },
    });
    const RegisterPage = harness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx').default;

    // 1. Typed malformed email stops before signUp and shows inline + submit error
    harness.resetCursor();
    let tree = renderComponentTree(RegisterPage());
    const inputs = findElementsByType(tree, 'input');
    const nameInput = inputs.find((n) => n.props.type === 'text');
    const emailInput = inputs.find((n) => n.props.type === 'email');
    const passInput = inputs.find((n) => n.props.type === 'password');
    assert.ok(nameInput && emailInput && passInput);

    nameInput.props.onChange({ target: { value: 'Budi' } });
    emailInput.props.onChange({ target: { value: 'budi@gmail' } });
    passInput.props.onChange({ target: { value: 'password123' } });

    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    assert.match(extractText(tree), /email belum valid/i);
    let form = findElement(tree, (n) => n.type === 'form');
    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    assert.equal(signUpCalls, 0, 'Malformed email must fail client validation before calling signUp');
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    assert.match(extractText(tree), /Penulisan email tidak valid/i);

    // 2. Valid-looking email hitting provider database error shows clear Indonesian database error
    findElementsByType(tree, 'input').find((n) => n.props.type === 'email').props.onChange({ target: { value: 'budi@example.com' } });
    signUpError = { message: 'Database error saving new user' };
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    form = findElement(tree, (n) => n.type === 'form');
    await form.props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    assert.equal(signUpCalls, 1);
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    assert.match(extractText(tree), /database server/i);
  });
});

// ====================================================================
// SUITE 3: CheckoutLoginModal Mocked Behavioral Probes
// ====================================================================
test('SUITE 3: CheckoutLoginModal Mocked Behavioral Probes', async (t) => {
  await t.test('3.1 Modal resolves safe rejection when selection has conflict and does not route to full checkout', async () => {
    let actions = 0;
    const harness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams(`modules=${USER_A}&selectedmodules=${USER_B}`),
      mockSupabase: {
        auth: {
          signInWithPassword: async () => ({
            error: null,
            data: { user: { id: USER_A }, session: createValidSession(USER_A) },
          }),
        },
      },
      actionHandler: async () => {
        actions++;
        return { ok: true, userId: USER_A };
      },
    });
    const mod = harness.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    const Modal = mod.default;

    let closed = false;
    harness.resetCursor();
    const tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
      program: { id: 'prog-1', slug: 'web-dev' },
      tier: { type: 'complete' },
    });
    assert.ok(tree, 'Modal must render');

    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Form must exist in modal');
    await form.props.onSubmit({ preventDefault: () => {} });

    const pushCalls = harness.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushCalls.length, 1);
    assert.notEqual(new URL(pushCalls[0][1], 'https://course.test').pathname, '/checkout');
    assert.match(pushCalls[0][1], /error=invalid_selection/);
  });

  await t.test('3.2 Modal sign-in rejects user ID mismatch between sign-in and profile completion action', async () => {
    let signInCalled = false;
    let closed = false;
    const mockSupabase = {
      auth: {
        signInWithPassword: async () => {
          signInCalled = true;
          return {
            error: null,
            data: { user: { id: USER_A }, session: createValidSession(USER_A) },
          };
        },
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase,
      actionHandler: async () => ({ ok: true, userId: USER_B }), // ID mismatch
    });
    const mod = harness.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    const Modal = mod.default;

    harness.resetCursor();
    const tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });

    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Modal form must exist');

    await form.props.onSubmit({ preventDefault: () => {} });
    assert.equal(signInCalled, true);
    assert.equal(closed, false, 'Modal must NOT close when profile completion ID mismatches auth ID');
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);
  });

  await t.test('3.3 Modal signup with confirmation-pending displays message, does not invoke DAL, does not close modal', async () => {
    let actionCalls = 0;
    let closed = false;
    const mockSupabase = {
      auth: {
        signUp: async () => ({
          error: null,
          data: { user: { id: USER_A }, session: null }, // Confirmation pending
        }),
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase,
      actionHandler: async () => {
        actionCalls++;
        return { ok: true, userId: USER_A };
      },
    });
    const mod = harness.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    const Modal = mod.default;

    harness.resetCursor();
    let tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });

    // Switch to register tab
    const registerTabBtn = findElementsByType(tree, 'button').find((b) => /Register/i.test(extractText(b)));
    assert.ok(registerTabBtn);
    registerTabBtn.props.onClick();

    harness.resetCursor();
    tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });

    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form, 'Register form must exist in modal');
    await form.props.onSubmit({ preventDefault: () => {} });

    assert.equal(actionCalls, 0, 'DAL action must not be called when session is null');
    assert.equal(closed, false, 'Modal must not close on pending confirmation');
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);

    harness.resetCursor();
    tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });
    assert.match(extractText(tree), /Pendaftaran berhasil.*periksa email/i);
  });

  await t.test('3.4 Verified modal signup missing profile enters partial profile state, binds identity on retry', async () => {
    let actions = 0;
    let retryUserId = USER_B;
    let closed = false;
    const mockSupabase = {
      auth: {
        signUp: pendingSignup,
        verifyOtp: verifiedSignupOtp,
        signOut: async () => ({ error: null }),
      },
    };

    const harness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams('program=web-dev&tier=complete'),
      mockSupabase,
      actionHandler: async () => {
        actions++;
        if (actions === 1) {
          return { ok: false, code: 'PROFILE_UNAVAILABLE', message: 'Profile not found' };
        }
        return { ok: true, userId: retryUserId };
      },
    });
    const mod = harness.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    const Modal = mod.default;

    harness.resetCursor();
    let tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });

    // Switch to register
    const switchBtn = findElementsByType(tree, 'button').find((b) => /Register/i.test(extractText(b)));
    assert.ok(switchBtn);
    switchBtn.props.onClick();

    harness.resetCursor();
    tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });

    enterSignupEmail(tree);
    harness.resetCursor();
    tree = Modal({ isOpen: true, onClose: () => { closed = true; } });
    const form = findElement(tree, (n) => n.type === 'form');
    assert.ok(form);
    await form.props.onSubmit({ preventDefault: () => {} });
    assert.equal(actions, 0);
    harness.resetCursor();
    await verifySignupStep(Modal({ isOpen: true, onClose: () => { closed = true; } }));
    assert.equal(actions, 1);
    assert.equal(closed, false);

    // Inspect partial profile state
    harness.resetCursor();
    tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });
    let retryBtn = findElementsByType(tree, 'button').find((b) => /Coba Lagi/i.test(extractText(b)));
    assert.ok(retryBtn, 'Retry button must exist in modal partial profile state');

    // Retry with mismatched ID USER_B
    await retryBtn.props.onClick();
    assert.equal(actions, 2);
    assert.equal(closed, false, 'Modal must NOT close when retry identity mismatches');
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);

    // Retry with matching ID USER_A
    retryUserId = USER_A;
    harness.resetCursor();
    tree = Modal({
      isOpen: true,
      onClose: () => {
        closed = true;
      },
    });
    retryBtn = findElementsByType(tree, 'button').find((b) => /Coba Lagi/i.test(extractText(b)));
    assert.ok(retryBtn);

    await retryBtn.props.onClick();
    assert.equal(actions, 3);
    assert.equal(closed, true, 'Modal must close on successful matching profile retry');
    const pushCalls = harness.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushCalls.length, 1);
    assert.match(pushCalls[0][1], /\/checkout\?program=web-dev&tier=complete/);
  });
});

// ====================================================================
// Task 2b review: provider misconfiguration must not complete Web Marketing signup
// ====================================================================
test('immediate signup sessions are rejected before profile or checkout', async (t) => {
  for (const [entry, locale] of [['register', 'id'], ['modal', 'en']]) {
    for (const outcome of ['signed out', 'malformed', 'rejected', 'throws']) {
      await t.test(`${entry}: local sign-out ${outcome}`, async () => {
        const signOutCalls = [];
        let profiles = 0;
        let leads = 0;
        let otpCalls = 0;
        let closed = 0;
        const harness = createComponentHarness({
          locale,
          searchParams: new URLSearchParams('program=web&tier=complete'),
          mockSupabase: { auth: {
            signUp: async () => ({ error: null, data: { user: { id: USER_A }, session: createValidSession(USER_A) } }),
            signOut: async (args) => {
              signOutCalls.push(args);
              if (outcome === 'throws') throw new Error('Synthetic transport failure');
              if (outcome === 'rejected') return { error: { message: 'Synthetic sign-out rejection' } };
              if (outcome === 'malformed') return {};
              return { error: null };
            },
            resend: async () => { otpCalls++; },
            verifyOtp: async () => { otpCalls++; },
          } },
          actionHandler: async () => { profiles++; return { ok: true, userId: USER_A }; },
          leadHandler: async () => { leads++; return { ok: true, recorded: true }; },
        });
        const Component = harness.loadTs(entry === 'modal'
          ? 'src/components/marketing/sections/CheckoutLoginModal.tsx'
          : 'src/app/[locale]/(marketing)/pembeli/register/page.tsx').default;
        const render = () => {
          harness.resetCursor();
          return entry === 'modal' ? Component({ isOpen: true, onClose: () => { closed++; } }) : renderComponentTree(Component());
        };
        let tree = render();
        if (entry === 'modal') {
          const tab = findElementsByType(tree, 'button').find((b) => /^Register$/i.test(extractText(b).trim()));
          assert.ok(tab);
          tab.props.onClick();
          tree = render();
        }
        enterSignupEmail(tree);
        tree = render();
        await findElement(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
        await harness.waitTransition();
        assert.deepEqual(signOutCalls, [{ scope: 'local' }]);
        assert.deepEqual({ profiles, leads, otpCalls, closed }, { profiles: 0, leads: 0, otpCalls: 0, closed: 0 });
        assert.deepEqual(harness.navigationCalls, []);
        tree = render();
        assert.equal(findElement(tree, (n) => typeof n.props?.onVerify === 'function'), null);
        const text = extractText(tree);
        assert.match(text, locale === 'en' ? /Email verification is unavailable/ : /Verifikasi email belum tersedia/);
        assert.doesNotMatch(text, /Pendaftaran berhasil|Registration successful|Account created/i);
        const cleanupError = locale === 'en' ? /[Ff]ailed to sign out|[Cc]ould not sign out/ : /Gagal keluar akun/;
        if (outcome === 'signed out') assert.doesNotMatch(text, cleanupError);
        else assert.match(text, cleanupError);
      });
    }
  }
});

// ====================================================================
// Task 2a: Checkout dialog and signup label regressions
// ====================================================================
const modalPath = 'src/components/marketing/sections/CheckoutLoginModal.tsx';

test('Task 2a: header registration label is localized', () => {
  for (const [locale, label] of [['id', 'Daftar'], ['en', 'Sign up']]) {
    const messages = JSON.parse(fs.readFileSync(path.join(ROOT, `src/messages/${locale}.json`), 'utf8'));
    assert.equal(messages.Navbar.register_bootcamp, label, locale);
  }
});

test('Task 2a: checkout dialog names the current view and labels each signup and login field', () => {
  const harness = createComponentHarness();
  const Modal = harness.loadTs(modalPath).default;
  const render = () => {
    harness.resetCursor();
    return Modal({ isOpen: true, onClose: () => {} });
  };
  let tree = render();
  for (const [types, title] of [[['email', 'password'], 'Login untuk lanjut'], [['text', 'email', 'password'], 'Buat akun baru']]) {
    const dialog = findElement(tree, (node) => node.props?.role === 'dialog');
    assert.ok(dialog.props['aria-labelledby'], 'Dialog has an accessible name');
    assert.equal(extractText(findElement(dialog, (node) => node.props?.id === dialog.props['aria-labelledby'])), title);
    assert.equal(findElement(dialog, (node) => node.type === 'button' && node.props['aria-label']).props.type, 'button');
    const inputs = findElementsByType(dialog, 'input');
    assert.deepEqual(inputs.map((input) => input.props.type), types);
    assert.equal(new Set(inputs.map((input) => input.props.id)).size, types.length);
    for (const input of inputs) {
      assert.ok(input.props.id && findElement(dialog, (node) => node.type === 'label' && node.props.htmlFor === input.props.id));
    }
    if (types.length === 2) {
      findElement(dialog, (node) => node.type === 'button' && extractText(node) === 'Register').props.onClick();
      tree = render();
    }
  }
});

test('Task 2a: checkout login errors are announced and registration email hint describes its input', async () => {
  const harness = createComponentHarness({
    mockSupabase: { auth: { signInWithPassword: async () => ({ data: null, error: { message: 'invalid' } }) } },
  });
  const Modal = harness.loadTs(modalPath).default;
  const render = () => {
    harness.resetCursor();
    return Modal({ isOpen: true, onClose: () => {} });
  };
  await findElement(render(), (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  const tree = render();
  const alert = findElement(tree, (node) => node.props?.role === 'alert');
  assert.ok(alert, 'Login failure should raise a live alert');
  assert.ok(alert.props.id);
  assert.equal(findElement(tree, (node) => node.type === 'form').props['aria-describedby'], alert.props.id);
  findElement(tree, (node) => node.type === 'button' && extractText(node) === 'Register').props.onClick();
  const emailInput = (tree) => findElement(tree, (node) => node.type === 'input' && node.props.type === 'email');
  emailInput(render()).props.onChange({ target: { value: 'reader@example' } });
  const register = render();
  const input = emailInput(register);
  assert.equal(input.props['aria-invalid'], true);
  const hintId = input.props['aria-describedby'];
  assert.ok(hintId);
  assert.match(extractText(findElement(register, (node) => node.props?.id === hintId)), /email belum valid/i);
});

// Minimal fake focus boundary: no browser tabbing, visibility, or Motion lifecycle is simulated.
function checkoutFocusFixture() {
  const keyHandlers = new Set();
  const document = {
    addEventListener(type, callback) { if (type === 'keydown') keyHandlers.add(callback); },
    removeEventListener(type, callback) { if (type === 'keydown') keyHandlers.delete(callback); },
  };
  class Element {
    ownerDocument = document;
    isConnected = true;
    tabIndex = 0;
    disabled = false;
    focus() { document.activeElement = this; }
    matches(selector) { return selector === ':disabled' && this.disabled; }
    getClientRects() { return [1]; }
  }
  const first = new Element();
  const middle = new Element();
  const last = new Element();
  const dialog = new Element();
  dialog.querySelectorAll = () => [first, middle, last];
  dialog.contains = (element) => [dialog, first, middle, last].includes(element);
  document.defaultView = { HTMLElement: Element };
  const press = (key, shiftKey = false) => {
    const event = { key, shiftKey, target: document.activeElement, defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    for (const handle of keyHandlers) handle(event);
    return event.defaultPrevented;
  };
  const harness = createComponentHarness({
    mockWindow: { document, location: { origin: 'https://course.test' } },
    mockSupabase: { auth: { signInWithPassword: async () => ({ data: null, error: { message: 'invalid' } }) } },
  });
  const Modal = harness.loadTs(modalPath).default;
  const render = (isOpen, onClose, trigger) => {
    harness.resetCursor();
    const tree = Modal({ isOpen, onClose, trigger });
    const dialogRef = findElement(tree, (node) => node.props?.role === 'dialog')?.props.ref;
    if (dialogRef) dialogRef.current = dialog;
    harness.flushLayoutEffects();
    return tree;
  };
  return { document, Element, first, middle, last, press, render };
}

test('Task 2a: checkout close restores the explicit trigger over the previously focused element', () => {
  const { document, Element, render } = checkoutFocusFixture();
  const previous = new Element();
  const trigger = new Element();
  const close = () => render(false, close, trigger);
  previous.focus();
  const tree = render(true, close, trigger);
  findElement(tree, (node) => node.type === 'button' && node.props['aria-label']).props.onClick();
  assert.equal(document.activeElement, trigger, 'Restore the clicked button even when pointer activation did not focus it');

  previous.focus();
  render(true, close);
  render(false, close);
  assert.equal(document.activeElement, previous, 'Programmatic opening restores a viable prior focus');
});

test('Task 2a: checkout moves focus inside, wraps tabbing around enabled controls, and Escape closes while pending', async () => {
  const { document, Element, first, middle, last, press, render } = checkoutFocusFixture();
  let closes = 0;
  const close = () => { closes++; render(false, close); };
  const trigger = new Element();
  trigger.focus();
  const tree = render(true, close);
  assert.equal(document.activeElement, first, 'Focus must move to the first control on entry');
  assert.equal(press('Tab'), false, 'Native Tab should handle interior movement');
  assert.equal(press('Tab', true), true);
  assert.equal(document.activeElement, last);
  assert.equal(press('Tab'), true);
  assert.equal(document.activeElement, first);
  last.disabled = true;
  assert.equal(press('Tab', true), true);
  assert.equal(document.activeElement, middle, 'A disabled last control is skipped');

  const submit = findElement(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  const pending = render(true, close);
  assert.equal(findElement(pending, (node) => node.type === 'button' && node.props.type === 'submit').props.disabled, true);
  assert.equal(press('Escape'), true);
  assert.equal(closes, 1);
  assert.equal(document.activeElement, trigger);
  assert.equal(press('Escape'), false, 'Closed dialog no longer handles keys');
  await submit;
});

// ====================================================================
// SUITE 4: Fix Round 4 Boundary Probes (Signout variants, Modal OAuth variants, 50-UUID chains, and persistent recovery)
// ====================================================================
test('SUITE 4: Fix Round 4 Boundary Probes', async (t) => {
  await t.test('4.1 All 3 signout handlers (Login, Register, Modal) tested with malformed {}, error object, thrown Error, and success error:null', async () => {
    // 1. LOGIN SIGNOUT
    let loginSignoutMode = 'malformed';
    let loginSignoutCalls = 0;
    const loginSupabase = {
      auth: {
        signOut: async () => {
          loginSignoutCalls++;
          if (loginSignoutMode === 'malformed') return {};
          if (loginSignoutMode === 'error_obj') return { error: { message: 'Signout rejected' } };
          if (loginSignoutMode === 'throw') throw new Error('Network fatal');
          return { error: null };
        },
      },
    };

    const loginHarness = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams('error=profile_unavailable'),
      mockSupabase: loginSupabase,
    });
    const loginMod = loginHarness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
    const LoginPage = loginMod.default;

    const button = (tree, label) => findElementsByType(tree, 'button').find((b) => label.test(extractText(b)));
    const assertFailure = (tree, harness, hideSignup = false) => {
      assert.match(extractText(tree), /Gagal keluar akun\. Silakan coba lagi\./);
      const retry = button(tree, /Coba Lagi/i);
      const signout = button(tree, /Keluar/i);
      assert.ok(retry, 'Fresh retry control remains present');
      assert.ok(signout, 'Fresh signout control remains present');
      assert.equal(retry.props.disabled, false, 'Fresh retry enabled after failure');
      assert.equal(signout.props.disabled, false, 'Fresh signout enabled after failure');
      if (hideSignup) assert.equal(findElement(tree, (n) => n.type === 'form'), null, 'Signup form stays hidden');
      assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0, 'No checkout navigation');
    };
    // Login malformed {}
    loginHarness.resetCursor();
    let loginTree = renderComponentTree(LoginPage());
    loginHarness.flushEffects();
    loginHarness.resetCursor();
    loginTree = renderComponentTree(LoginPage());
    let loginSignoutBtn = findElementsByType(loginTree, 'button').find((b) => /Keluar/i.test(extractText(b)));
    assert.ok(loginSignoutBtn);
    await loginSignoutBtn.props.onClick();
    assert.equal(loginSignoutCalls, 1);
    loginHarness.resetCursor();
    loginTree = renderComponentTree(LoginPage());
    assertFailure(loginTree, loginHarness);
    loginSignoutBtn = button(loginTree, /Keluar/i);

    // Login error object
    loginSignoutMode = 'error_obj';
    await loginSignoutBtn.props.onClick();
    assert.equal(loginSignoutCalls, 2);
    loginHarness.resetCursor();
    loginTree = renderComponentTree(LoginPage());
    assertFailure(loginTree, loginHarness);
    loginSignoutBtn = button(loginTree, /Keluar/i);

    // Login throw
    loginSignoutMode = 'throw';
    await loginSignoutBtn.props.onClick();
    assert.equal(loginSignoutCalls, 3);
    loginHarness.resetCursor();
    loginTree = renderComponentTree(LoginPage());
    assertFailure(loginTree, loginHarness);
    loginSignoutBtn = button(loginTree, /Keluar/i);

    // Login success
    loginSignoutMode = 'success';
    await loginSignoutBtn.props.onClick();
    assert.equal(loginSignoutCalls, 4);
    loginHarness.resetCursor();
    loginTree = renderComponentTree(LoginPage());
    assert.equal(findElementsByType(loginTree, 'button').some((b) => /Coba Lagi/i.test(extractText(b))), false, 'Success clears partial state');
    assert.equal(loginHarness.navigationCalls.filter(([op]) => op === 'push').length, 0, 'Signout success does not navigate checkout');

    // 2. REGISTER SIGNOUT
    let regSignoutMode = 'malformed';
    let regSignoutCalls = 0;
    let regSignupCount = 0;
    const regSupabase = {
      auth: {
        signUp: async () => {
          regSignupCount++;
          return pendingSignup();
        },
        verifyOtp: verifiedSignupOtp,
        signOut: async () => {
          regSignoutCalls++;
          if (regSignoutMode === 'malformed') return {};
          if (regSignoutMode === 'error_obj') return { error: { message: 'Signout rejected' } };
          if (regSignoutMode === 'throw') throw new Error('Network crash');
          return { error: null };
        },
      },
    };

    const regHarness = createComponentHarness({
      locale: 'id',
      mockSupabase: regSupabase,
      actionHandler: async () => ({ ok: false, code: 'PROFILE_UNAVAILABLE', message: 'Not found' }),
    });
    const regMod = regHarness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
    const RegisterPage = regMod.default;

    // Enter partial state after verification.
    regHarness.resetCursor();
    enterSignupEmail(renderComponentTree(RegisterPage()));
    regHarness.resetCursor();
    let regTree = renderComponentTree(RegisterPage());
    const regForm = findElement(regTree, (n) => n.type === 'form');
    assert.ok(regForm);
    await regForm.props.onSubmit({ preventDefault: () => {} });
    await regHarness.waitTransition();
    assert.equal(regSignupCount, 1);
    regHarness.resetCursor();
    await verifySignupStep(renderComponentTree(RegisterPage()));

    // Register malformed {}
    regHarness.resetCursor();
    regTree = renderComponentTree(RegisterPage());
    assert.equal(findElement(regTree, (n) => n.type === 'form'), null, 'Signup form hidden');
    let regSignoutBtn = findElementsByType(regTree, 'button').find((b) => /Keluar/i.test(extractText(b)));
    assert.ok(regSignoutBtn);
    await regSignoutBtn.props.onClick();
    assert.equal(regSignoutCalls, 1);
    assert.equal(regSignupCount, 1, 'Signup count remains exactly 1');
    regHarness.resetCursor();
    regTree = renderComponentTree(RegisterPage());
    assertFailure(regTree, regHarness, true);
    regSignoutBtn = button(regTree, /Keluar/i);

    // Register error object
    regSignoutMode = 'error_obj';
    await regSignoutBtn.props.onClick();
    assert.equal(regSignoutCalls, 2);
    assert.equal(regSignupCount, 1);
    regHarness.resetCursor();
    regTree = renderComponentTree(RegisterPage());
    assertFailure(regTree, regHarness, true);
    regSignoutBtn = button(regTree, /Keluar/i);

    // Register throw
    regSignoutMode = 'throw';
    await regSignoutBtn.props.onClick();
    assert.equal(regSignoutCalls, 3);
    assert.equal(regSignupCount, 1);
    regHarness.resetCursor();
    regTree = renderComponentTree(RegisterPage());
    assertFailure(regTree, regHarness, true);
    regSignoutBtn = button(regTree, /Keluar/i);

    // Register success
    regSignoutMode = 'success';
    await regSignoutBtn.props.onClick();
    assert.equal(regSignoutCalls, 4);
    assert.equal(regSignupCount, 1, 'Signup count preserved at 1');
    regHarness.resetCursor();
    regTree = renderComponentTree(RegisterPage());
    assert.ok(findElement(regTree, (n) => n.type === 'form'), 'Signup form restored after signout');
    assert.equal(Boolean(button(regTree, /Coba Lagi/i)), false, 'Partial recovery cleared');
    assert.doesNotMatch(extractText(regTree), /Gagal keluar akun/);
    assert.equal(regHarness.navigationCalls.filter(([op]) => op === 'push').length, 0, 'No checkout navigation on signout success');

    // 3. MODAL SIGNOUT
    let modalSignoutMode = 'malformed';
    let modalSignoutCalls = 0;
    let modalSignupCount = 0;
    let modalClosed = false;
    const modalSupabase = {
      auth: {
        signUp: async () => {
          modalSignupCount++;
          return pendingSignup();
        },
        verifyOtp: verifiedSignupOtp,
        signOut: async () => {
          modalSignoutCalls++;
          if (modalSignoutMode === 'malformed') return {};
          if (modalSignoutMode === 'error_obj') return { error: { message: 'Signout rejected' } };
          if (modalSignoutMode === 'throw') throw new Error('Modal signout error');
          return { error: null };
        },
      },
    };

    const modalHarness = createComponentHarness({
      locale: 'id',
      mockSupabase: modalSupabase,
      actionHandler: async () => ({ ok: false, code: 'PROFILE_UNAVAILABLE', message: 'Not found' }),
    });
    const modalMod = modalHarness.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    const ModalComponent = modalMod.default;

    // Render modal, switch to register, submit to enter partial profile state
    modalHarness.resetCursor();
    let modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    const modalRegTab = findElementsByType(modalTree, 'button').find((b) => /^Register$/i.test(extractText(b).trim()));
    assert.ok(modalRegTab);
    modalRegTab.props.onClick();

    modalHarness.resetCursor();
    modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    enterSignupEmail(modalTree);
    modalHarness.resetCursor();
    modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    const modalForm = findElement(modalTree, (n) => n.type === 'form');
    assert.ok(modalForm);
    await modalForm.props.onSubmit({ preventDefault: () => {} });
    assert.equal(modalSignupCount, 1);
    modalHarness.resetCursor();
    await verifySignupStep(ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } }));

    // Modal malformed {}
    modalHarness.resetCursor();
    modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    assert.equal(findElement(modalTree, (n) => n.type === 'form'), null, 'Modal form hidden in partial profile state');
    let modalSignoutBtn = findElementsByType(modalTree, 'button').find((b) => /Keluar/i.test(extractText(b)));
    assert.ok(modalSignoutBtn);
    await modalSignoutBtn.props.onClick();
    assert.equal(modalSignoutCalls, 1);
    assert.equal(modalSignupCount, 1);
    assert.equal(modalClosed, false, 'Modal remains open on signout failure');
    modalHarness.resetCursor();
    modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    assertFailure(modalTree, modalHarness, true);
    modalSignoutBtn = button(modalTree, /Keluar/i);

    // Modal error object
    modalSignoutMode = 'error_obj';
    await modalSignoutBtn.props.onClick();
    assert.equal(modalSignoutCalls, 2);
    assert.equal(modalSignupCount, 1);
    assert.equal(modalClosed, false);
    modalHarness.resetCursor();
    modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    assertFailure(modalTree, modalHarness, true);
    modalSignoutBtn = button(modalTree, /Keluar/i);

    // Modal throw
    modalSignoutMode = 'throw';
    await modalSignoutBtn.props.onClick();
    assert.equal(modalSignoutCalls, 3);
    assert.equal(modalSignupCount, 1);
    assert.equal(modalClosed, false);
    modalHarness.resetCursor();
    modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    assertFailure(modalTree, modalHarness, true);
    modalSignoutBtn = button(modalTree, /Keluar/i);

    // Modal success
    modalSignoutMode = 'success';
    await modalSignoutBtn.props.onClick();
    assert.equal(modalSignoutCalls, 4);
    assert.equal(modalSignupCount, 1);
    modalHarness.resetCursor();
    modalTree = ModalComponent({ isOpen: true, onClose: () => { modalClosed = true; } });
    assert.ok(findElement(modalTree, (n) => n.type === 'form'), 'Form is restored, partial state cleared');
    assert.equal(findElementsByType(modalTree, 'button').some((b) => /Coba Lagi/i.test(extractText(b))), false, 'Partial retry button cleared');
    assert.doesNotMatch(extractText(modalTree), /Gagal keluar akun/);
    assert.equal(modalClosed, false, 'Successful signout does not close modal');
    assert.equal(modalHarness.navigationCalls.filter(([op]) => op === 'push').length, 0);
  });

  await t.test('4.2 Modal ACTUAL Google OAuth handler navigates to /api/auth/google and restores loading on throw', async () => {
    let mode = 'throw';
    let assignedUrl = null;
    const harness = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams('program=web-dev&tier=complete'),
      mockWindow: {
        location: {
          origin: 'https://course.test',
          assign: (url) => {
            if (mode === 'throw') throw new Error('Uncaught navigation panic with raw_token_secret');
            assignedUrl = url;
          },
        },
      },
    });
    const mod = harness.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    const Modal = mod.default;

    // 1. Exception thrown restores loading and hides raw error details
    harness.resetCursor();
    let tree = Modal({ isOpen: true, onClose: () => {} });
    let googleBtn = findElementsByType(tree, 'button').find((b) => /Google/i.test(extractText(b)));
    assert.ok(googleBtn);
    await googleBtn.props.onClick();

    harness.resetCursor();
    tree = Modal({ isOpen: true, onClose: () => {} });
    googleBtn = findElementsByType(tree, 'button').find((b) => /Google/i.test(extractText(b)));
    assert.equal(googleBtn.props.disabled, false, 'Loading must be false/retryable after exception');
    assert.match(extractText(tree), /Something went wrong/);
    assert.equal(extractText(tree).includes('raw_token_secret'), false, 'Must never render raw token / SDK leak');

    // 2. Valid navigation uses /api/auth/google with safe basket target
    mode = 'valid';
    await googleBtn.props.onClick();
    assert.equal(
      assignedUrl,
      '/api/auth/google?flow=marketing&locale=en&next=%2Fen%2Fcheckout%3Fprogram%3Dweb-dev%26tier%3Dcomplete'
    );
  });

  await t.test('4.3 Executed login -> register crosslink -> register submit -> callback target for BOTH 1 and 50 UUIDs in id and en', async () => {
    const singleUuid = generateUuid(1);
    const fiftyUuidsArray = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1));
    const fiftyUuids = fiftyUuidsArray.join(',');

    const scenarios = [
      { name: '1 UUID in id locale', locale: 'id', modules: singleUuid, expectedCount: 1 },
      { name: '1 UUID in en locale', locale: 'en', modules: singleUuid, expectedCount: 1 },
      { name: '50 UUIDs in id locale', locale: 'id', modules: fiftyUuids, expectedCount: 50 },
      { name: '50 UUIDs in en locale', locale: 'en', modules: fiftyUuids, expectedCount: 50 },
    ];

    for (const sc of scenarios) {
      // Step A: Login page renders with modules query parameter
      const loginHarness = createComponentHarness({
        locale: sc.locale,
        searchParams: new URLSearchParams(`program=web-dev&tier=junior&modules=${sc.modules}`),
      });
      const loginMod = loginHarness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx');
      loginHarness.resetCursor();
      const loginTree = renderComponentTree(loginMod.default());

      // Step B: Follow crosslink to register
      const registerLink = findElement(loginTree, (n) => n.props && n.props.href && String(n.props.href).includes('register'));
      assert.ok(registerLink, `Register link must exist in login page for ${sc.name}`);
      const regHref = registerLink.props.href;
      if (sc.locale === 'en') {
        assert.ok(regHref.startsWith('/en/pembeli/register'));
      } else {
        assert.ok(regHref.startsWith('/pembeli/register'));
      }

      // Step C: Register page consumes crosslink query
      const regQuery = new URL(regHref, 'https://course.test').searchParams;
      let emailRedirectTo;
      const regHarness = createComponentHarness({
        locale: sc.locale,
        searchParams: regQuery,
        mockSupabase: {
          auth: {
            signUp: async (input) => {
              emailRedirectTo = input.options.emailRedirectTo;
              return pendingSignup();
            },
            verifyOtp: verifiedSignupOtp,
          },
        },
        actionHandler: async () => ({ ok: true, userId: USER_A }),
      });
      const regMod = regHarness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx');
      regHarness.resetCursor();
      enterSignupEmail(renderComponentTree(regMod.default()));
      regHarness.resetCursor();
      const regTree = renderComponentTree(regMod.default());

      // Step D: Execute registration submit
      const form = findElement(regTree, (n) => n.type === 'form');
      assert.ok(form, `Register form must exist for ${sc.name}`);
      await form.props.onSubmit({ preventDefault: () => {} });
      await regHarness.waitTransition();
      assert.deepEqual(regHarness.navigationCalls, []);
      regHarness.resetCursor();
      await verifySignupStep(renderComponentTree(regMod.default()));

      // Step E: Assert resulting push target
      const pushes = regHarness.navigationCalls.filter(([op]) => op === 'push');
      assert.equal(pushes.length, 1, `Exactly 1 navigation call for ${sc.name}`);
      const pushedTarget = pushes[0][1];
      const parsedTarget = new URL(pushedTarget, 'https://course.test');
      const callback = new URL(emailRedirectTo);
      assert.equal(callback.origin, 'https://course.test');
      assert.equal(callback.pathname, '/auth/callback', sc.name);
      const expectedNext = `${sc.locale === 'en' ? '/en' : ''}/belajar-mandiri/web-dev?modules=${encodeURIComponent(sc.modules)}`;
      assert.equal(callback.searchParams.get('next'), expectedNext, `Exact email callback target for ${sc.name}`);
      assert.equal(callback.searchParams.get('next'), pushedTarget, `Email callback and completion push agree for ${sc.name}`);
      assert.equal(new URL(callback.searchParams.get('next'), callback.origin).searchParams.get('modules'), sc.modules);

      if (sc.locale === 'en') {
        assert.ok(parsedTarget.pathname.startsWith('/en/belajar-mandiri/web-dev'), `Locale /en must be preserved for ${sc.name}`);
      } else {
        assert.ok(parsedTarget.pathname.startsWith('/belajar-mandiri/web-dev'), `Default locale must be preserved for ${sc.name}`);
      }

      const returnedModules = parsedTarget.searchParams.get('modules');
      assert.ok(returnedModules, `Target must contain modules for ${sc.name}`);
      const returnedTokens = returnedModules.split(',');
      assert.equal(returnedTokens.length, sc.expectedCount, `Expected exact ${sc.expectedCount} UUIDs without truncation for ${sc.name}`);

      if (sc.expectedCount === 1) {
        assert.equal(returnedTokens[0].toLowerCase(), singleUuid.toLowerCase());
      } else {
        for (let i = 0; i < 50; i++) {
          assert.equal(returnedTokens[i].toLowerCase(), fiftyUuidsArray[i].toLowerCase());
        }
      }
    }
  });

  await t.test('4.4 Executed modal submit with prop A vs query B rejects, matching 50 UUIDs passes, blank prop rejects', async () => {
    const fiftyUuids = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1)).join(',');
    const good = { error: null, data: { user: { id: USER_A }, session: createValidSession(USER_A) } };

    // 1. Prop A vs legacy query B -> rejects to safe non-checkout landing
    const h1 = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams(`selectedmodules=${USER_B}`),
      mockSupabase: { auth: { signInWithPassword: async () => good } },
      actionHandler: async () => ({ ok: true, userId: USER_A }),
    });
    const mod1 = h1.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    h1.resetCursor();
    const tree1 = mod1.default({
      isOpen: true,
      onClose: () => {},
      modules: USER_A,
      program: { id: 'p' },
      tier: { type: 'complete' },
    });
    const form1 = findElement(tree1, (n) => n.type === 'form');
    assert.ok(form1);
    await form1.props.onSubmit({ preventDefault: () => {} });
    const pushes1 = h1.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushes1.length, 1);
    assert.ok(!pushes1[0][1].includes('/checkout'), 'Must not route to checkout on prop vs query conflict');
    assert.ok(pushes1[0][1].includes('error=invalid_selection'), 'Must route with invalid_selection error');

    // 2. Prop A vs canonical query B -> rejects
    const h2 = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams(`modules=${USER_B}`),
      mockSupabase: { auth: { signInWithPassword: async () => good } },
      actionHandler: async () => ({ ok: true, userId: USER_A }),
    });
    const mod2 = h2.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    h2.resetCursor();
    const tree2 = mod2.default({
      isOpen: true,
      onClose: () => {},
      modules: USER_A,
      program: { id: 'p' },
      tier: { type: 'complete' },
    });
    const form2 = findElement(tree2, (n) => n.type === 'form');
    assert.ok(form2);
    await form2.props.onSubmit({ preventDefault: () => {} });
    const pushes2 = h2.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushes2.length, 1);
    assert.ok(pushes2[0][1].includes('error=invalid_selection'));

    // 3. Matching prop A and query A -> succeeds
    const h3 = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams(`modules=${USER_A}`),
      mockSupabase: { auth: { signInWithPassword: async () => good } },
      actionHandler: async () => ({ ok: true, userId: USER_A }),
    });
    const mod3 = h3.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    h3.resetCursor();
    const tree3 = mod3.default({
      isOpen: true,
      onClose: () => {},
      modules: USER_A,
      program: { id: 'p' },
      tier: { type: 'complete' },
    });
    const form3 = findElement(tree3, (n) => n.type === 'form');
    assert.ok(form3);
    await form3.props.onSubmit({ preventDefault: () => {} });
    const pushes3 = h3.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushes3.length, 1);
    assert.ok(pushes3[0][1].includes('/en/checkout'));

    // 4. Matching 50 UUIDs in prop and query -> preserves all 50
    const h4 = createComponentHarness({
      locale: 'en',
      searchParams: new URLSearchParams(`modules=${fiftyUuids}`),
      mockSupabase: { auth: { signInWithPassword: async () => good } },
      actionHandler: async () => ({ ok: true, userId: USER_A }),
    });
    const mod4 = h4.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    h4.resetCursor();
    const tree4 = mod4.default({
      isOpen: true,
      onClose: () => {},
      modules: fiftyUuids,
      program: { id: 'p' },
      tier: { type: 'complete' },
    });
    const form4 = findElement(tree4, (n) => n.type === 'form');
    assert.ok(form4);
    await form4.props.onSubmit({ preventDefault: () => {} });
    const pushes4 = h4.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushes4.length, 1);
    assert.ok(pushes4[0][1].includes('/en/checkout'));
    assert.equal(new URL(pushes4[0][1], 'https://course.test').searchParams.get('modules'), fiftyUuids);

    // 5. Explicit blank prop "" -> rejects
    const h5 = createComponentHarness({
      locale: 'id',
      searchParams: new URLSearchParams(),
      mockSupabase: { auth: { signInWithPassword: async () => good } },
      actionHandler: async () => ({ ok: true, userId: USER_A }),
    });
    const mod5 = h5.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx');
    h5.resetCursor();
    const tree5 = mod5.default({
      isOpen: true,
      onClose: () => {},
      modules: '',
      program: { id: 'p' },
      tier: { type: 'complete' },
    });
    const form5 = findElement(tree5, (n) => n.type === 'form');
    assert.ok(form5);
    await form5.props.onSubmit({ preventDefault: () => {} });
    const pushes5 = h5.navigationCalls.filter(([op]) => op === 'push');
    assert.equal(pushes5.length, 1);
    assert.ok(pushes5[0][1].includes('error=invalid_selection'));
  });

  await t.test('4.5 Completion malformed retries and persistent initial mismatch in register and modal', async (t) => {
    for (const entry of ['register', 'modal']) {
      for (const initial of ['malformed', 'wrong_id', 'thrown']) {
        await t.test(`${entry}: initial ${initial}, malformed retry, wrong-ID retry, matching retry`, async () => {
          let signupCount = 0;
          let actionCalls = 0;
          let closeCount = 0;
          let nextActionRes = initial === 'thrown' ? new Error('Synthetic action transport rejection') : initial === 'malformed' ? { ok: 'yes', userId: USER_A } : { ok: true, userId: USER_B };
          const harness = createComponentHarness({
            locale: 'en',
            searchParams: new URLSearchParams({ program: 'web-dev', tier: 'junior', modules: USER_A,
              next: '/en/belajar-mandiri/web-dev?program=web-dev' }),
            mockSupabase: { auth: {
              signUp: async () => { signupCount++; return pendingSignup(); },
              verifyOtp: verifiedSignupOtp,
            } },
            actionHandler: async () => { actionCalls++; if (nextActionRes instanceof Error) throw nextActionRes; return nextActionRes; },
          });
          const Component = harness.loadTs(entry === 'modal'
            ? 'src/components/marketing/sections/CheckoutLoginModal.tsx'
            : 'src/app/[locale]/(marketing)/pembeli/register/page.tsx').default;
          const render = () => {
            harness.resetCursor();
            return entry === 'modal' ? Component({ isOpen: true, onClose: () => { closeCount++; } }) : renderComponentTree(Component());
          };
          let tree = render();
          if (entry === 'modal') {
            const tab = findElementsByType(tree, 'button').find((b) => /^Register$/i.test(extractText(b).trim()));
            assert.ok(tab, 'Execute real modal register tab');
            tab.props.onClick();
            tree = render();
          }
          enterSignupEmail(tree);
          tree = render();
          const form = findElement(tree, (n) => n.type === 'form');
          assert.ok(form);
          await form.props.onSubmit({ preventDefault() {} });
          await harness.waitTransition();
          assert.equal(actionCalls, 0);
          if (initial === 'thrown') await assert.rejects(verifySignupStep(render()), /Synthetic action transport rejection/);
          else await verifySignupStep(render());

          const assertRecovery = (calls) => {
            tree = render();
            assert.equal(actionCalls, calls);
            assert.equal(signupCount, 1, 'No Auth account recreation at any stage');
            assert.equal(closeCount, 0, 'No premature modal close');
            assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 0);
            assert.equal(findElement(tree, (n) => n.type === 'form'), null, 'Signup form stays hidden');
            assert.match(extractText(tree), /Profile Not Verified Yet/);
            const retry = findElementsByType(tree, 'button').find((b) => /Try Again/i.test(extractText(b)));
            assert.ok(retry, 'Fresh retry available');
            assert.equal(retry.props.disabled, false);
            const signOut = findElementsByType(tree, 'button').find((b) => /Sign Out/i.test(extractText(b)));
            assert.ok(signOut, 'Sign-out remains available after unresolved completion');
            assert.equal(signOut.props.disabled, false);
            return retry;
          };
          let retry = assertRecovery(1);
          for (const [index, result] of [{ ok: 'yes', userId: USER_A }, { ok: true, userId: USER_B }].entries()) {
            nextActionRes = result;
            await retry.props.onClick();
            await harness.waitTransition();
            retry = assertRecovery(index + 2);
            assert.match(extractText(tree), /could not be verified|does not match/i);
          }
          nextActionRes = { ok: true, userId: USER_A };
          await retry.props.onClick();
          await harness.waitTransition();
          tree = render();
          assert.equal(actionCalls, 4);
          assert.equal(signupCount, 1);
          assert.equal(closeCount, entry === 'modal' ? 1 : 0);
          assert.equal(findElementsByType(tree, 'button').some((b) => /Try Again/i.test(extractText(b))), false);
          const pushes = harness.navigationCalls.filter(([op]) => op === 'push');
          assert.deepEqual(pushes, [['push', `/en/belajar-mandiri/web-dev?program=web-dev&modules=${USER_A}`]]);
        });
      }
    }
  });

  await t.test('4.6 Executed context agreement: page completion, OAuth callback and crosslink next consumed by authenticated middleware', async (t) => {
    const ids = Array.from({ length: 50 }, (_, i) => generateUuid(i + 1)).join(',');
    const cases = [
      { name: 'compatible checkout program/tier', route: '/checkout?program=p&tier=junior', valid: true },
      { name: 'incompatible checkout program p/q', route: '/checkout?program=q&tier=junior', valid: false },
      { name: 'incompatible checkout tier', route: '/checkout?program=p&tier=complete', valid: false },
      { name: 'contradictory modular path/query', route: '/belajar-mandiri/q?program=p', valid: false },
      { name: 'contradictory program path/query', route: '/program/q?program=p', valid: false },
      { name: 'compatible encoded program route', program: 'p space', route: '/program/p%20space?program=p%20space', valid: true },
      { name: 'compatible modular alias tier', route: '/belajar-mandiri/p?program=p&tier=self_paced', valid: true },
      { name: 'modular path tier cannot be masked', route: '/belajar-mandiri/p?program=p&tier=complete', valid: false },
    ];
    for (const prefix of ['', '/en', '/id']) {
      for (const sc of cases) {
        for (const nextHasModules of [false, true]) {
          await t.test(`${prefix || 'default'} ${sc.name}; next modules ${nextHasModules}`, async () => {
            let passwordCalls = 0;
            let profileCalls = 0;
            const expectedLocale = prefix === '/en' ? 'en' : 'id';
            const program = sc.program || 'p';
            const next = `${prefix}${sc.route}${nextHasModules ? `&modules=${encodeURIComponent(ids)}` : ''}`;
            const harness = createComponentHarness({
              locale: expectedLocale,
              searchParams: new URLSearchParams({ program, tier: 'junior', modules: ids, next }),
              mockSupabase: {
                auth: {
                  signInWithPassword: async () => {
                    passwordCalls++;
                    return { error: null, data: { user: { id: USER_A }, session: createValidSession(USER_A) } };
                  },
                  getUser: async () => ({ error: null, data: { user: { id: USER_A } } }),
                },
                from: () => ({ select: () => ({ eq: () => ({
                  single: async () => ({ data: { id: USER_A, role: null }, error: null }),
                }) }) }),
              },
              actionHandler: async () => { profileCalls++; return { ok: true, userId: USER_A }; },
            });
            const Page = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx').default;
            const render = () => { harness.resetCursor(); return renderComponentTree(Page()); };
            let tree = render();
            const link = findElement(tree, (n) => n.props?.href && String(n.props.href).includes('/pembeli/register'));
            assert.ok(link, 'Actual page renders auth crosslink');
            const crosslink = new URL(link.props.href, 'https://course.test');
            const crossNext = crosslink.searchParams.get('next');
            assert.ok(crossNext);
            const form = findElement(tree, (n) => n.type === 'form');
            assert.ok(form);
            await form.props.onSubmit({ preventDefault() {} });
            await harness.waitTransition();
            assert.equal(passwordCalls, 1);
            assert.equal(profileCalls, 1);
            const pushes = harness.navigationCalls.filter(([op]) => op === 'push');
            assert.equal(pushes.length, 1);
            const target = pushes[0][1];
            tree = render();
            const google = findElementsByType(tree, 'button').find((b) => /Google/.test(extractText(b)));
            assert.ok(google);
            await google.props.onClick();
            assert.equal(
              harness.mockWindow.location.href,
              `/api/auth/google?flow=marketing&locale=${expectedLocale}&next=${encodeURIComponent(target)}`,
              'Google button sets first-party direct OAuth start URL with exact target'
            );
            const googleStart = new URL(harness.mockWindow.location.href, 'https://course.test');
            assert.equal(googleStart.pathname, '/api/auth/google');
            assert.equal(googleStart.searchParams.get('flow'), 'marketing');
            assert.equal(googleStart.searchParams.get('locale'), expectedLocale);
            assert.equal(googleStart.searchParams.get('next'), target, 'Actual OAuth handler agrees with completion push');
            assert.equal(crossNext, target, 'Actual rendered crosslink agrees with completion push');

            const middleware = harness.loadTs('src/utils/supabase/middleware.ts');
            if (!sc.valid) {
              // Complete rejected crosslink remains an accessible error/recovery page.
              assert.equal(crosslink.searchParams.get('error'), 'invalid_selection');
              const recovery = await middleware.updateSession(middlewareRequest(crosslink.href));
              assert.equal(recovery.status, 200);
            }
            // Exercise actual authenticated next consumption, independently of the
            // outer recovery-page error bypass above; next comes from the real link.
            const requestUrl = new URL(crosslink.pathname, crosslink.origin);
            requestUrl.searchParams.set('next', crossNext);
            const response = await middleware.updateSession(middlewareRequest(requestUrl.href));
            assert.equal(response.status, 307);
            const middlewareTarget = new URL(response.headers.get('location'));
            assert.equal(middlewareTarget.pathname + middlewareTarget.search, target, 'Authenticated next consumption agrees');
            const parsed = new URL(target, 'https://course.test');
            if (sc.valid) {
              const explicit = new URL(next, 'https://course.test');
              assert.equal(parsed.pathname, explicit.pathname, 'Compatible explicit routing preserved');
              assert.equal(parsed.searchParams.get('program'), program);
              assert.equal(parsed.searchParams.get('tier'), explicit.searchParams.get('tier'));
              assert.equal(parsed.searchParams.get('modules'), ids, 'All 50 exact IDs preserved, even when next omitted modules');
              assert.equal(parsed.searchParams.has('selectedmodules'), false);
              assert.equal(parsed.searchParams.has('error'), false);
            } else {
              assert.equal(parsed.searchParams.get('error'), 'invalid_selection');
              assert.doesNotMatch(parsed.pathname, /\/checkout\/?$/, 'Every reject is non-checkout');
              assert.equal(parsed.pathname, `${prefix === '/en' ? '/en' : ''}/belajar-mandiri/${encodeURIComponent(program)}`);
            }
          });
        }
      }
    }
  });
});

// ====================================================================
// SUITE 6: Email code (OTP) verification for marketing sign-up and login
// ====================================================================
test('SUITE 6: Email code (OTP) verification for marketing sign-up and login', async (t) => {
  const findOtpStep = (tree) => findElement(tree, (n) => n.props && typeof n.props.onVerify === 'function');
  const fill = (tree, id, value) => {
    const input = findElement(tree, (n) => n.type === 'input' && n.props && n.props.id === id);
    assert.ok(input, `Input #${id} must exist`);
    input.props.onChange({ target: { value } });
  };

  await t.test('6.1 Register waits for OTP, handles resend limits and address correction, then completes the corrected account', async () => {
    const signupAddresses = [];
    let signUpArgs = null;
    let verifyArgs = null;
    let resendArgs = null;
    let actionCalls = 0;
    let leadCalls = 0;
    const mockSupabase = {
      auth: {
        signUp: async (args) => {
          signUpArgs = args;
          signupAddresses.push(args.email);
          return { error: null, data: { user: { id: USER_A, identities: [{ id: 'identity-1' }] }, session: null } };
        },
        verifyOtp: async (args) => {
          verifyArgs = args;
          return { error: null, data: { user: { id: USER_A }, session: createValidSession(USER_A) } };
        },
        resend: async (args) => {
          resendArgs = args;
          return { error: { code: 'over_email_send_rate_limit', status: 429 } };
        },
      },
    };
    const harness = createComponentHarness({
      locale: 'id',
      mockSupabase,
      actionHandler: async () => { actionCalls++; return { ok: true, userId: USER_A }; },
      leadHandler: async () => { leadCalls++; return { ok: true, recorded: true }; },
    });
    const RegisterPage = harness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx').default;

    harness.resetCursor();
    let tree = renderComponentTree(RegisterPage());
    fill(tree, 'register-name', 'Ani Tester');
    fill(tree, 'register-email', 'typo@example.test');
    fill(tree, 'register-password', 'rahasia123');
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    await findElement(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();

    assert.equal(signUpArgs.email, 'typo@example.test');
    assert.equal(signUpArgs.options.data.full_name, 'Ani Tester');
    assert.equal(Object.hasOwn(signUpArgs.options.data, 'signup_source'), false, 'Lead must not be recorded by the DB trigger before verification');
    assert.equal(actionCalls, 0);
    assert.equal(leadCalls, 0);

    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    assert.match(extractText(tree), /Pendaftaran berhasil.*kode verifikasi/i);
    assert.equal(findElement(tree, (n) => n.type === 'form'), null, 'Sign-up form is replaced by the code step');
    const initialOtp = findOtpStep(tree);
    assert.equal(initialOtp.props.email, 'typo@example.test');
    assert.equal(await initialOtp.props.onResend(), 'otp_rate_limit');
    assert.equal(resendArgs.type, 'signup');
    assert.equal(resendArgs.email, 'typo@example.test');
    assert.equal(actionCalls, 0);
    assert.equal(harness.navigationCalls.length, 0);
    initialOtp.props.onBack();
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    fill(tree, 'register-email', 'ani@example.com');
    fill(tree, 'register-password', 'rahasia123');
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    await findElement(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
    await harness.waitTransition();
    assert.deepEqual(signupAddresses, ['typo@example.test', 'ani@example.com']);
    assert.equal(actionCalls, 0);
    harness.resetCursor();
    const otp = findOtpStep(renderComponentTree(RegisterPage()));
    assert.equal(otp.props.email, 'ani@example.com');

    const failure = await otp.props.onVerify('123456');
    assert.equal(failure, null);
    assert.deepEqual(verifyArgs, { email: 'ani@example.com', token: '123456', type: 'email' });
    assert.equal(actionCalls, 1);
    assert.equal(leadCalls, 1);
    assert.deepEqual(harness.navigationCalls.filter(([op]) => op === 'push'), [['push', '/pembeli/kelas-saya']]);
  });

  await t.test('6.2 Wrong or expired code returns otp_invalid and never binds the profile or navigates', async () => {
    let actionCalls = 0;
    const mockSupabase = {
      auth: {
        signUp: async () => ({ error: null, data: { user: { id: USER_A, identities: [{ id: 'identity-1' }] }, session: null } }),
        verifyOtp: async () => ({ error: { code: 'otp_expired', message: 'Token has expired or is invalid', status: 403 }, data: { user: null, session: null } }),
      },
    };
    const harness = createComponentHarness({ mockSupabase, actionHandler: async () => { actionCalls++; return { ok: true, userId: USER_A }; } });
    const RegisterPage = harness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx').default;
    harness.resetCursor();
    let tree = renderComponentTree(RegisterPage());
    fill(tree, 'register-email', 'ani@example.com');
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    await findElement(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    assert.equal(await findOtpStep(tree).props.onVerify('000000'), 'otp_invalid');
    assert.equal(actionCalls, 0);
    assert.equal(harness.navigationCalls.length, 0);
  });

  await t.test('6.3 Already-confirmed address (empty identities) shows "already registered" instead of a code step', async () => {
    const mockSupabase = {
      auth: {
        signUp: async () => ({ error: null, data: { user: { id: USER_A, identities: [] }, session: null } }),
      },
    };
    const harness = createComponentHarness({ mockSupabase });
    const RegisterPage = harness.loadTs('src/app/[locale]/(marketing)/pembeli/register/page.tsx').default;
    harness.resetCursor();
    let tree = renderComponentTree(RegisterPage());
    await findElement(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();
    harness.resetCursor();
    tree = renderComponentTree(RegisterPage());
    assert.equal(findOtpStep(tree), null);
    assert.match(extractText(tree), /sudah terdaftar/i);
  });

  await t.test('6.4 Login with a correct password but unverified email resends the sign-up code and continues after verification', async () => {
    let resendArgs = null;
    let verifyArgs = null;
    let leadCalls = 0;
    const mockSupabase = {
      auth: {
        signInWithPassword: async () => ({ error: { code: 'email_not_confirmed', message: 'Email not confirmed', status: 400 }, data: { user: null, session: null } }),
        resend: async (args) => { resendArgs = args; return { error: null, data: {} }; },
        verifyOtp: async (args) => { verifyArgs = args; return { error: null, data: { user: { id: USER_A }, session: createValidSession(USER_A) } }; },
      },
    };
    const harness = createComponentHarness({
      locale: 'en',
      mockSupabase,
      leadHandler: async () => { leadCalls++; return { ok: true, recorded: true }; },
    });
    const LoginPage = harness.loadTs('src/app/[locale]/(marketing)/pembeli/login/page.tsx').default;
    harness.resetCursor();
    let tree = renderComponentTree(LoginPage());
    findElementsByType(tree, 'input').find((n) => n.props.type === 'email').props.onChange({ target: { value: ' ani@example.com ' } });
    harness.resetCursor();
    tree = renderComponentTree(LoginPage());
    await findElement(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault: () => {} });
    await harness.waitTransition();

    assert.equal(resendArgs.type, 'signup');
    assert.equal(resendArgs.email, 'ani@example.com');
    assert.match(resendArgs.options.emailRedirectTo, /^https:\/\/course\.test\/auth\/callback\?next=%2Fen/);

    harness.resetCursor();
    tree = renderComponentTree(LoginPage());
    const otp = findOtpStep(tree);
    assert.ok(otp, 'Code step must replace the login form');
    assert.match(otp.props.notice, /not verified/i);
    assert.equal(await otp.props.onVerify('654321'), null);
    assert.deepEqual(verifyArgs, { email: 'ani@example.com', token: '654321', type: 'email' });
    assert.equal(leadCalls, 1);
    assert.deepEqual(harness.navigationCalls.filter(([op]) => op === 'push'), [['push', '/en/pembeli/kelas-saya']]);
  });

  await t.test('6.5 Checkout modal sign-up verifies the emailed code before closing and continuing to payment', async () => {
    let closed = false;
    let leadCalls = 0;
    const mockSupabase = {
      auth: {
        signUp: async () => ({ error: null, data: { user: { id: USER_A, identities: [{ id: 'identity-1' }] }, session: null } }),
        verifyOtp: async () => ({ error: null, data: { user: { id: USER_A }, session: createValidSession(USER_A) } }),
      },
    };
    const harness = createComponentHarness({ mockSupabase, leadHandler: async () => { leadCalls++; return { ok: true, recorded: true }; } });
    const Modal = harness.loadTs('src/components/marketing/sections/CheckoutLoginModal.tsx').default;
    const render = () => { harness.resetCursor(); return Modal({ isOpen: true, onClose: () => { closed = true; } }); };

    let tree = render();
    findElementsByType(tree, 'button').find((b) => /Register/i.test(extractText(b))).props.onClick();
    tree = render();
    findElementsByType(tree, 'input').find((n) => n.props.type === 'email').props.onChange({ target: { value: 'ani@example.com' } });
    tree = render();
    await findElement(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault: () => {} });
    assert.equal(closed, false);

    tree = render();
    const otp = findOtpStep(tree);
    assert.ok(otp, 'Modal must show the code step');
    assert.equal(await otp.props.onVerify('123456'), null);
    assert.equal(closed, true);
    assert.equal(leadCalls, 1);
    assert.equal(harness.navigationCalls.filter(([op]) => op === 'push').length, 1);
  });
});

