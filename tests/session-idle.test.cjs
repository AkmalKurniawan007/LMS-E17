const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const minute = 60000;
const settle = () => new Promise(resolve => setImmediate(resolve));

function load(file, mocks, globals = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, require: key => mocks[key], Date, console, atob, queueMicrotask, AbortController, ...globals });
  return exports;
}
const idle = load('src/lib/session-idle.ts');

function session(id, user = 'u', iat = 1) {
  const payload = Buffer.from(JSON.stringify({ session_id: id, sub: user, iat })).toString('base64url');
  return { user: { id: user }, access_token: `synthetic.${payload}.fixture` };
}
async function tab(initial, path = '/siswa', initialSession = session('A')) {
  const values = new Map(), events = {}, timers = new Map();
  const state = { now: 1000000000, minutes: initial, reads: 0, touches: 0, redirects: [], verifications: 0,
    session: initialSession, values, logouts: [] };
  const clock = { now: () => state.now };
  const dom = { addEventListener: (key, fn) => events[key] = fn, removeEventListener: key => delete events[key], visibilityState: 'visible',
    localStorage: { getItem: k => values.get(k), setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) } };
  const auth = { getSession: async () => ({ data: { session: state.session } }),
    getUser: async () => { state.verifications++; return { data: { user: state.session?.user } }; },
    signOut: async options => { state.logouts.push(options?.scope); state.session = null; },
    onAuthStateChange: fn => { events.auth = fn; return {}; } };
  const refs = [], effects = [], client = { auth }, router = { push: url => state.redirects.push(url), refresh() {} };
  let index;
  const react = { useRef: current => refs[index++] ??= { current }, useEffect(fn, deps) {
    const old = effects[index]; const i = index++;
    if (old && deps.every((v,j) => v === old.deps[j])) return;
    old?.cleanup?.(); effects[i] = { deps, cleanup: fn() };
  } };
  const watcher = load('src/components/session/IdleSessionWatcher.tsx', {
    react,
    'next/navigation': { usePathname: () => path, useRouter: () => router },
    '@/utils/supabase/client': { createClient: () => client }, '@/lib/session-idle': idle,
    '@/app/actions/session-actions': { touchSession: async () => {
      state.touches++; state.lastTouch = state.now;
      if (state.touchResult) return state.touchResult;
      return { success: true, timestamp: state.now, idleTimeoutMinutes: state.minutes };
    } },
  }, { window: dom, document: dom, Date: clock, setInterval: fn => events.tick = fn, clearInterval() {},
    setTimeout: (fn, ms) => { timers.set(fn, state.now + ms); return fn; }, clearTimeout: fn => timers.delete(fn),
    fetch: async (url, options) => {
      assert.equal(url, '/api/session/policy'); state.reads++; state.signal = options.signal;
      if (state.policyResult) return state.policyResult;
      return Response.json({ idleTimeoutMinutes: state.minutes }, { status: state.expired ? 401 : 200 });
    } });
  state.navigate = async next => { path = next; index = 0; watcher.default({ idleTimeoutMinutes: initial }); await settle(); };
  await state.navigate(path);
  state.activity = (id = 'A') => Number(values.get(`${idle.SESSION_STORAGE_KEY}:${id}`));
  state.fire = async (event, minutes) => {
    state.now += minutes * minute;
    for (const [fn, at] of timers) if (at <= state.now) { timers.delete(fn); fn(); }
    events[event](); await settle();
  };
  state.events = events;
  return state;
}

test('recent real activity reaches server even when it falls inside ping throttle', async () => {
  const s = await tab(15);
  await s.fire('click', 4); await s.fire('mousemove', 0.1); await s.fire('tick', 0.1);
  assert.ok(s.lastTouch >= s.now - 0.1 * minute);
  assert.equal(s.reads, 0);
});

test('open tab checks increased policy at old deadline and on visibility without touching activity', async () => {
  const s = await tab(15); const before = s.activity(), touches = s.touches;
  s.minutes = 720;
  await s.fire('tick', 16); await s.fire('visibilitychange', 1);
  assert.equal(s.reads, 2); assert.equal(s.activity(), before); assert.equal(s.touches, touches);
  assert.deepEqual(s.redirects, []);
});

test('open tab checks shortened policy periodically and follows server expiry', async () => {
  const s = await tab(720, '/en/pembeli/kelas-saya'); s.minutes = 15; s.expired = true;
  await s.fire('tick', 16);
  assert.equal(s.reads, 1); assert.match(s.redirects[0], /^\/en\/pembeli\/login\?reason=idle/);
});

test('first event after idle waits for one authoritative check before any write', async () => {
  const s = await tab(720); const before = s.activity(), touches = s.touches;
  s.minutes = 15; s.expired = true; s.now += 16 * minute;
  s.events.click(); s.events.mousemove();
  assert.equal(s.activity(), before); await settle();
  assert.equal(s.reads, 1); assert.equal(s.touches, touches); assert.match(s.redirects[0], /^\/login\?reason=idle/);
});

test('a visible tab keeps real input while a policy check is pending and respects other tabs', async () => {
  const s = await tab(15);
  s.now += 16 * minute;
  s.minutes = 720;
  s.events.visibilitychange(); s.events.click(); s.events.mousemove(); await settle();
  assert.equal(s.reads, 1); assert.equal(s.activity(), s.now);
  assert.equal(s.touches, 1); assert.deepEqual(s.redirects, []);
  s.events.storage({ key: `${idle.SESSION_LOGOUT_EVENT_KEY}:A`, newValue: String(s.now) }); await settle();
  assert.match(s.redirects[0], /^\/login\?reason=idle/);
});

test('shorter policy expires locally idle tab even when background requests kept cookie alive', async () => {
  const s = await tab(720);
  s.minutes = 15;
  await s.fire('tick', 16);
  assert.equal(s.reads, 1); assert.match(s.redirects[0], /^\/login\?reason=idle/);
});

test('guest mounted once sees server login on navigation; later navigation does not ping or reverify', async () => {
  const s = await tab(15, '/login', null);
  s.session = session('A'); await s.navigate('/admin');
  const verified = s.verifications; assert.ok(verified); assert.equal(s.activity(), s.now);
  s.now += minute; await s.navigate('/admin/settings');
  assert.equal(s.verifications, verified); assert.equal(s.touches, 0); assert.equal(s.reads, 0);
  assert.equal(s.activity(), s.now - minute);
  await s.fire('click', 5); assert.equal(s.touches, 1);
  await s.fire('tick', 16); assert.deepEqual(s.logouts, ['local']); assert.match(s.redirects[0], /^\/login/);
});

test('fresh login isolates stale storage for same and different users; refresh and focus preserve activity', async () => {
  for (const user of ['u', 'other']) {
    const s = await tab(15); s.values.set(idle.SESSION_STORAGE_KEY, '1');
    s.now += 20 * minute; s.session = session('B', user); s.events.auth('SIGNED_IN', s.session); await settle();
    assert.equal(s.activity('B'), s.now); assert.equal(s.reads, 0);
    s.now += 10 * minute; s.session = session('B', user, 2);
    for (const event of ['TOKEN_REFRESHED', 'SIGNED_IN']) { s.events.auth(event, s.session); await settle(); }
    assert.equal(s.activity('B'), s.now - 10 * minute);
    assert.doesNotMatch(JSON.stringify([...s.values]), /synthetic|fixture/);
    await s.fire('tick', 6); assert.deepEqual(s.logouts, ['local']);
  }
});

test('stale policy, touch, timers and logout events cannot end or refresh a later session', async () => {
  const s = await tab(15);
  let finishPolicy, finishTouch;
  s.touchResult = new Promise(resolve => finishTouch = resolve);
  await s.fire('click', 6); await s.fire('click', 0.1);
  s.policyResult = new Promise(resolve => finishPolicy = resolve);
  s.events.visibilitychange(); s.events.click(); await settle();
  s.session = session('B'); await s.navigate('/admin'); const start = s.now;
  assert.equal(s.signal?.aborted, true);
  s.now += 3000;
  finishPolicy(Response.json({}, { status: 401 })); finishTouch({ expired: true }); await settle();
  s.events.storage({ key: `${idle.SESSION_LOGOUT_EVENT_KEY}:A`, newValue: '1' });
  await s.fire('tick', 0); assert.equal(s.touches, 1); assert.equal(s.activity('B'), start);
  assert.deepEqual(s.logouts, []); assert.deepEqual(s.redirects, []);
});

test('temporary policy failure never logs out or records activity', async () => {
  const s = await tab(15); const start = s.now;
  s.policyResult = Response.json({}, { status: 503 }); await s.fire('click', 16);
  assert.equal(s.activity(), start); assert.deepEqual(s.logouts, []); assert.deepEqual(s.redirects, []);
});

test('idle messages do not claim a fixed duration', () => {
  for (const path of ['src/app/(auth)/login/page.tsx', 'src/messages/id.json', 'src/messages/en.json'])
    assert.doesNotMatch(fs.readFileSync(path,'utf8'), /12 (jam|hours)/i);
});

test('server touch marker survives timeout and manual logout deletes it', async () => {
  const jar = new Map();
  const actions = load('src/app/actions/session-actions.ts', {
    'next/headers': { cookies: async () => ({ get: k => jar.get(k), set: (k,value,opts) => jar.set(k,{ value,...opts }), delete: k => jar.delete(k) }) },
    '@/utils/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: {} } }), getSession: async () => ({ data: { session: session('B') } }) } }) },
    '@/lib/app-settings.server': { getAppSettings: async () => ({ idleTimeoutMinutes: 15 }) }, '@/lib/session-idle': idle,
  }, { process: { env: {} } });
  assert.equal((await actions.touchSession('A')).success, false); assert.equal(jar.size, 0);
  assert.equal((await actions.touchSession('B')).idleTimeoutMinutes, 15);
  assert.equal(jar.get(idle.SESSION_ACTIVITY_COOKIE_NAME).maxAge, 400 * 86400);
  await actions.clearSessionActivity(); assert.equal(jar.size, 0);
});
