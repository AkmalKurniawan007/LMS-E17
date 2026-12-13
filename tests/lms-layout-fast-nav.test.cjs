// Offline hook-mock harness for src/app/(lms)/layout.tsx fast navigation. NOT React DOM / browser / DB.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { AuthRetryableFetchError, AuthSessionMissingError } = require('@supabase/supabase-js');

function load(file, resolve) {
  const filename = path.resolve(__dirname, '..', file);
  const out = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  const mod = new Module(filename, module); mod.filename = filename; mod.require = resolve;
  mod._compile(out.outputText, filename); return mod.exports;
}
const tier = load('src/lib/access-tier.ts', n => { throw Error(n); });
const FIVE_MIN = 5 * 60 * 1000;

function harness() {
  global.window = { location: { href: '' } };
  const h = { values: [], effects: [], pending: [], index: 0, dirty: true, pathname: '/siswa', user: { id: 'u' }, authError: null,
    users: [{ id: 'u', role: 'siswa', full_name: 'N' }], enrollments: [{ id: 'e', tier: 'complete', status: 'aktif' }],
    usersFail: null, authCallback: null, reads: 0, projections: [] };
  const hooks = {
    useState(initial) { const i = h.index++; if (!(i in h.values)) h.values[i] = initial;
      return [h.values[i], v => { const n = typeof v === 'function' ? v(h.values[i]) : v; if (!Object.is(n, h.values[i])) { h.values[i] = n; h.dirty = true; } }]; },
    useRef(initial) { const i = h.index++; if (!(i in h.values)) h.values[i] = { current: initial }; return h.values[i]; },
    useEffect(fn, deps) { const i = h.index++, old = h.effects[i];
      if (!old || deps.some((d, j) => !Object.is(d, old.deps[j]))) h.pending.push({ i, fn, deps }); },
  };
  hooks.useLayoutEffect = hooks.useEffect;
  const query = table => { const chain = {
    select: fields => { if (table === 'global_settings') h.projections.push(fields); return chain; }, eq: () => chain,
    maybeSingle: async () => ({ data: { institutionName: 'Academy', accentColor: '#000000', logoUrl: 'http://invalid' } }),
    single: async () => table === 'users' ? (h.usersFail ? h.usersFail() : { data: h.users[0], error: null }) : null,
    then: (a, b) => Promise.resolve({ data: h.enrollments, error: null }).then(a, b) }; return chain; };
  const client = { from: query, auth: {
    getUser: async () => { h.reads++; return { data: { user: h.user }, error: h.authError }; },
    onAuthStateChange(fn) { h.authCallback = fn; return { data: { subscription: { unsubscribe() {} } } }; } } };
  const jsx = (type, props) => ({ type, props: props || {} });
  const mod = load('src/app/(lms)/layout.tsx', name => {
    if (name === 'react') return hooks;
    if (name === '@supabase/supabase-js') return require(name);
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name === 'next/navigation') return { usePathname: () => h.pathname };
    if (name === '@/utils/supabase/client') return { createClient: () => client };
    if (name === '@/components/layout/sidebar') return { Sidebar: 'Sidebar' };
    if (name === '@/components/layout/topbar') return { Topbar: 'Topbar' };
    if (name === '@/lib/access-tier') return tier;
    if (name === '@/lib/app-settings') return load('src/lib/app-settings.ts', n => { throw Error(n); });
    if (name === '@/lib/lms-auth-redirect') return { sanitizeLmsAreaNextPath: p => p };
    if (name === '@/app/(lms)/actions') return { checkAndSyncStudentRole: async () => {} };
    if (name === '@/lib/enrollment-authority-actions') return { getOwnedClassEnrollments: async () => ({ data: [], error: null }) };
    throw Error(name);
  });
  h.render = () => { h.index = 0; h.pending = []; h.dirty = false; h.tree = mod.default({ children: 'PAGE' });
    if (h.dirty) return h.render(); // setState during render: React discards this pass, effects included
    for (const e of h.pending) { h.effects[e.i]?.cleanup?.(); h.effects[e.i] = { deps: e.deps, cleanup: e.fn() }; } };
  h.flush = async () => { for (let i = 0; i < 20; i++) { if (h.dirty) h.render(); await new Promise(setImmediate); if (!h.dirty) return; } throw Error('unsettled'); };
  h.nodes = p => { const f = []; (function w(n) { if (Array.isArray(n)) return n.forEach(w); if (n && typeof n === 'object') { if (p(n)) f.push(n); w(n.props?.children); } })(h.tree); return f; };
  h.page = () => h.nodes(n => n.type === 'div' && n.props.children === 'PAGE' && !n.props.hidden);
  h.navigate = p => { h.pathname = p; h.render(); while (h.dirty) h.render(); };
  return h;
}
async function ready() { const h = harness(); await h.flush(); assert.equal(h.page().length, 1); return h; }
test('branding reads only public keys once and reuses validated settings on navigation', async () => {
  const h = await ready();
  h.navigate('/siswa/courses'); await h.flush();
  assert.deepEqual(h.projections.map(s => s.replaceAll(' ', '')), ['data->institutionName,data->contactEmail,data->logoUrl,data->accentColor']);
  assert.equal(h.tree.props.style['--lms-on-accent'], '#fff');
  const branding = h.nodes(n => n.type === 'Sidebar')[0].props.branding;
  assert.equal(branding.institutionName, 'Academy');
  assert.equal(branding.logoUrl, '');
});
const realNow = Date.now;
const withNow = fn => async () => { try { await fn(); } finally { Date.now = realNow; } };

test('same owner within TTL: new path renders ready at once, Sidebar stays mounted', withNow(async () => {
  const h = await ready();
  const key = h.page()[0].key, sidebar = h.nodes(n => n.type === 'Sidebar').length;
  assert.equal(sidebar, 1);
  const reads = h.reads;
  const gate = deferred(); h.usersFail = () => gate.promise;
  h.navigate('/siswa/courses');
  assert.equal(h.page().length, 1, 'ready immediately, access not cleared');
  assert.equal(h.nodes(n => n.type === 'Sidebar').length, 1);
  assert.equal(h.page()[0].key, key, 'same mountKey');
  assert.equal(h.nodes(n => n.props.role === 'status').length, 0);
  gate.resolve({ data: h.users[0], error: null }); await h.flush();
  assert.ok(h.reads > reads, 'background verification ran');
  assert.equal(h.page()[0].key, key);
  assert.equal(window.location.href, '');
}));
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }

test('background verify: role change redirects to Kelas Saya', withNow(async () => {
  const h = await ready();
  h.users = [{ id: 'u', role: 'mentor', full_name: 'N' }];
  h.navigate('/siswa/courses'); await h.flush();
  assert.equal(window.location.href, '/pembeli/kelas-saya');
  assert.equal(h.page().length, 0);
}));

test('background verify: lost session redirects to login with next', withNow(async () => {
  const h = await ready();
  h.user = null; h.authError = new AuthSessionMissingError();
  h.navigate('/siswa/courses'); await h.flush();
  assert.equal(window.location.href, `/login?next=${encodeURIComponent('/siswa/courses')}`);
  assert.equal(h.page().length, 0);
}));

test('background verify: tier downgrade redirects to Kelas Saya', withNow(async () => {
  const h = await ready();
  h.enrollments = [{ id: 'e', tier: 'junior', status: 'aktif' }];
  h.navigate('/siswa/courses'); await h.flush();
  assert.equal(window.location.href, '/pembeli/kelas-saya');
}));

test('SIGNED_OUT event: no reuse, full check on next navigation', withNow(async () => {
  const h = await ready();
  h.authCallback('SIGNED_OUT', null);
  h.navigate('/siswa/courses');
  assert.equal(h.page().length, 0);
  assert.equal(h.nodes(n => n.type === 'Sidebar').length, 0);
  await h.flush();
  assert.equal(window.location.href, '/login?next=' + encodeURIComponent('/siswa/courses'));
}));

test('cache older than 5 minutes: full check', withNow(async () => {
  let now = 1_000_000; Date.now = () => now;
  const h = await ready();
  now += FIVE_MIN + 1;
  const gate = deferred(); h.usersFail = () => gate.promise;
  h.navigate('/siswa/courses');
  assert.equal(h.page().length, 0);
  assert.equal(h.nodes(n => n.type === 'Sidebar').length, 0);
  gate.resolve({ data: h.users[0], error: null }); await h.flush();
  assert.equal(h.page().length, 1);
}));

test('cache exactly at 5 minutes is still reused', withNow(async () => {
  let now = 1_000_000; Date.now = () => now;
  const h = await ready();
  now += FIVE_MIN; h.usersFail = () => new Promise(() => {});
  h.navigate('/siswa/courses');
  assert.equal(h.page().length, 1);
}));

test('transient error in background keeps page, no retry UI, no timestamp refresh', withNow(async () => {
  let now = 1_000_000; Date.now = () => now;
  const h = await ready();
  now += 60_000;
  h.usersFail = async () => ({ data: null, error: { message: 'x' }, status: 503 });
  h.navigate('/siswa/courses'); await h.flush();
  assert.equal(h.page().length, 1);
  assert.equal(h.nodes(n => n.type === 'button').length, 0);
  assert.equal(window.location.href, '');
  // timestamp not refreshed: 5 min after the ORIGINAL verification the cache is expired.
  now += FIVE_MIN - 60_000 + 1; h.usersFail = () => new Promise(() => {});
  h.navigate('/siswa/assignments');
  assert.equal(h.page().length, 0);
}));

test('transient auth fetch error in background keeps page', withNow(async () => {
  const h = await ready();
  h.user = null; h.authError = new AuthRetryableFetchError('Offline', 0);
  h.navigate('/siswa/courses'); await h.flush();
  assert.equal(h.page().length, 1);
  assert.equal(window.location.href, '');
}));

test('stale background result from previous path cannot apply after owner-changing result on newer path', withNow(async () => {
  const h = await ready();
  const gate = deferred(); h.usersFail = () => gate.promise;
  h.navigate('/siswa/courses'); await h.flush();
  h.usersFail = null; h.users = [{ id: 'u', role: 'siswa', full_name: 'Fresh' }];
  h.navigate('/siswa/assignments'); await h.flush();
  gate.resolve({ data: { id: 'u', role: 'mentor' }, error: null }); await h.flush();
  assert.equal(window.location.href, '', 'late result of the old path is ignored');
  assert.equal(h.page().length, 1);
}));

test('proxy matcher skips static assets but keeps app, api and _next/data', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/proxy.ts'), 'utf8');
  const m = /matcher:\s*\[\s*'([^']+)'/.exec(src)[1].replace(/\\\\/g, '\\');
  const re = new RegExp('^' + m + '$');
  for (const p of ['/a.js', '/a/b.css', '/f/x.woff2', '/x.ico', '/x.map', '/x.mp4', '/x.pdf', '/manifest.webmanifest', '/_next/static/a', '/x.png'])
    assert.equal(re.test(p), false, p);
  for (const p of ['/siswa', '/api/x', '/_next/data/b/siswa.json'.replace('.json', ''), '/login', '/id/program'])
    assert.equal(re.test(p), true, p);
});
