// Executes actual TSX effects, render branches and handlers with isolated hook/query mocks.
// NOT React DOM, a browser, signed JWT/RLS, or PostgreSQL. No app/env/network is loaded.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError, AuthUnknownError } = require('@supabase/supabase-js');
function load(file, resolve) {
  const filename = path.resolve(__dirname, '..', file);
  const result = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true });
  assert.equal((result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const mod = new Module(filename, module); mod.filename = filename; mod.require = resolve;
  mod._compile(result.outputText, filename); return mod.exports;
}
const tier = load('src/lib/access-tier.ts', name => { throw Error(`Unexpected dependency: ${name}`); });
const LMS = 'src/app/(lms)/';
const pages = {
  layout: LMS + 'layout.tsx', courses: LMS + '(dashboard)/siswa/courses/page.tsx',
  assignments: LMS + '(dashboard)/siswa/assignments/page.tsx',
  projects: LMS + '(dashboard)/siswa/projects/[projectId]/page.tsx',
  purchases: 'src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx',
};
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function harness(page) {
  global.window = { location: { href: '' }, confirm: () => false };
  const h = { values: [], effects: [], pending: [], index: 0, dirty: true, tables: {}, queries: [], writes: [], uploads: [], errors: [], syncs: 0,
    user: { id: 'u' }, authError: null, authReads: 0, pathname: '/siswa', projectId: 'pA', authCallback: null, unsubscribed: false };
  const hooks = {
    useState(initial) { const i = h.index++; if (!(i in h.values)) h.values[i] = initial;
      return [h.values[i], value => { const next = typeof value === 'function' ? value(h.values[i]) : value;
        if (!Object.is(next, h.values[i])) { h.values[i] = next; h.dirty = true; } }]; },
    useRef(initial) { const i = h.index++; if (!(i in h.values)) h.values[i] = { current: initial }; return h.values[i]; },
    useEffect(fn, deps) { const i = h.index++, old = h.effects[i];
      if (!old || deps.some((d, j) => !Object.is(d, old.deps[j]))) h.pending.push({ i, fn, deps }); },
    Suspense: 'suspense',
  };
  hooks.useLayoutEffect = hooks.useEffect;
  hooks.default = hooks;
  function query(table) {
    const q = { table, fields: '', filters: [], mode: 'select' };
    async function run(single) {
      h.queries.push(q);
      if (q.mode !== 'select') { h.writes.push(q); return { data: null, error: null }; }
      let config = h.tables[table] || [];
      if (typeof config === 'function') config = await config(q);
      const error = config.error || null;
      let rows = Array.isArray(config) ? config : (config.rows || []);
      rows = rows.filter(row => q.filters.every(([op, col, value]) => op === 'in' ? value.includes(row[col]) : row[col] === value));
      return { data: single ? (rows[0] || null) : rows, error, status: config.status }; // Deliberately retain error + data.
    }
    const chain = {
      select(fields) { q.fields = fields; return chain; },
      eq(col, value) { q.filters.push(['eq', col, value]); return chain; },
      in(col, value) { q.filters.push(['in', col, value]); return chain; },
      is(col, value) { q.filters.push(['eq', col, value]); return chain; },
      order() { return chain; }, limit() { return chain; },
      insert(payload) { q.mode = 'insert'; q.payload = payload; return chain; },
      update(payload) { q.mode = 'update'; q.payload = payload; return chain; },
      single() { return run(true); }, maybeSingle() { return run(true); },
      then(a, b) { return run(false).then(a, b); },
    }; return chain;
  }
  const client = { from: query, auth: {
    getUser: async () => {
      h.authReads++;
      return h.readAuth ? h.readAuth() : { data: { user: h.user }, error: h.authError };
    },
    onAuthStateChange(fn) { h.authCallback = fn; return { data: { subscription: { unsubscribe() { h.unsubscribed = true; } } } }; },
  }, storage: { from: () => ({
    upload: async (...args) => { h.uploads.push(args); return { error: null }; },
    getPublicUrl: () => ({ data: { publicUrl: 'mock://file' } }),
  }) } };
  h.tables.users = [{ id: 'u', role: 'siswa', full_name: 'Fixture' }];
  // Purchases execute actual server projection/action with strict owner/session envelopes.
  if (page === 'purchases') { h.user = { id: '00000000-0000-4000-8000-000000000001' }; h.tables.users = [{id:h.user.id,role:null}]; }
  const ownerBoundary = name => {
    if (name === 'server-only') return {};
    if (name === '@/utils/supabase/server') return {createClient:async()=>client};
    if (require('./enrollment-authority-loader.cjs').names.has(name)) return require('./enrollment-authority-loader.cjs').authorityDependency(name,ownerBoundary);
    if (name === './payments/checkout-routing') return load('src/lib/payments/checkout-routing.ts', ownerBoundary);
    if (name === './payments/midtrans-checkout.server') return {getOwnedMidtransPayment:async()=>({success:false})};
    if (name === '@/lib/learner-cards.server') return load('src/lib/learner-cards.server.ts',ownerBoundary);
    throw Error(`Unexpected purchases server dependency ${name}`);
  };
  const jsx = (type, props, key) => ({ type, props: props || {}, key });
  const mod = load(pages[page], function resolve(name) {
    if (name === '@/lib/app-settings') return load('src/lib/app-settings.ts', resolve);
    if (name === '@/lib/academic-settings-context') return { useAcademicSettings: () => ({ lateGraceHours: h.grace ?? 0 }) };
    if (name === '@/lib/task-deadline') return load('src/lib/task-deadline.ts', resolve);
    if (page === 'purchases' && name === '@/lib/initial-owner-context') return load('src/lib/initial-owner-context.ts',ownerBoundary);
    if (page === 'purchases' && name === './actions') return load('src/app/[locale]/(marketing)/pembeli/kelas-saya/actions.ts',ownerBoundary);
    if (page === 'purchases' && name === '@/lib/payments/midtrans-presentation') return load('src/lib/payments/midtrans-presentation.ts',ownerBoundary);
    if (name === 'react') return hooks;
    if (name === '@supabase/supabase-js') return require(name);
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
    if (name === 'next/navigation') return { usePathname: () => h.pathname, useParams: () => ({ projectId: h.projectId }), useSearchParams: () => new URLSearchParams(h.search) };
    if (name === 'next/link') return { default: 'a' };
    if (name === '@/utils/supabase/client') return { createClient: () => client };
    if (name === '@/lib/enrollment-authority-actions') return {
      // Component tests mock the trusted current server-action DTO, not canonical financial authority.
      // Actual strict action/helper/native guard matrix is in midtrans-enrollment-authority.test.cjs.
      getOwnedClassEnrollments:async()=>{if(page==='layout')return h.classProjection ?? {data:[],error:null};const a=await client.auth.getUser();if(a.error||!a.data.user)return {data:[],error:a.error||{message:'Unauthorized'}};return query('enrollments').select('current DTO').eq('user_id',a.data.user.id).eq('status','aktif');},
      getOwnedClassEnrollment:async(batch)=>{const a=await client.auth.getUser();if(a.error||!a.data.user)return {data:null,error:a.error||{message:'Unauthorized'}};return query('enrollments').select('current DTO').eq('user_id',a.data.user.id).eq('batch_id',batch).eq('status','aktif').maybeSingle();}
    };
    if (name === '@/lib/access-tier') return tier;
    if (name === '@/lib/lms-auth-redirect') return load('src/lib/lms-auth-redirect.ts', dep => dep === '@/lib/marketing-return-path' ? load('src/lib/marketing-return-path.ts', d => { throw Error(`Unexpected dependency ${d}`); }) : (() => { throw Error(`Unexpected dependency ${dep}`); })());
    if (name === './actions') return { getBatchMentorNames: async () => ({ data: [], error: null }) };
    if (name === '@/lib/session-schedule-window') return load('src/lib/session-schedule-window.ts', dep => {
      assert.equal(dep, '@/app/(lms)/(dashboard)/admin/batches/[batchId]/session-schedule');
      return load('src/app/(lms)/(dashboard)/admin/batches/[batchId]/session-schedule.ts', d => { throw Error(`Unexpected dependency ${d}`); });
    });
    if (name === '@/lib/mentoring-package') return load('src/lib/mentoring-package.ts', dep => {
      assert.equal(dep, './access-tier'); return tier;
    });
    if (name === 'lucide-react') return new Proxy({}, { get: (_, key) => String(key) });
    if (name === '@/components/layout/sidebar') return { Sidebar: 'Sidebar' };
    if (name === '@/components/layout/topbar') return { Topbar: 'Topbar' };
    if (name === '@/components/ui/button') return { Button: 'button' };
    if (name === '@/components/ui/input') return { Input: 'input' };
    if (name === '@/components/bnsp/BnspLockedBanner') return { BnspLockedBanner: 'LockedBanner', UPGRADE_URL: '/upgrade' };
    if (name === '../assignments/locked-banner' || name === './locked-banner') return { ClassFeatureLockedBanner: 'ClassFeatureLockedBanner' };
    if (name === '@/components/marketing/MarketingHeader') return { default: 'MarketingHeader' };
    if (name === '@/components/marketing/sections/FooterSection') return { default: 'Footer' };
    if (name === 'sonner') return { toast: { error: msg => h.errors.push(msg), success() {} } };
    if (name === '@/app/(lms)/actions') return { checkAndSyncStudentRole: async () => { h.syncs++; } };
    if (name === './bnsp-actions' || name === '@/app/(lms)/(dashboard)/siswa/assignments/bnsp-actions') return {
      submitBnspTask: async () => h.writes.push({ table: 'bnspRPC' }),
      submitFinalProject: async () => { h.writes.push({ table: 'finalProjectRPC' }); return { success: true }; },
      submitClassAssignment: async () => h.writes.push({ table: 'assignmentRPC' }),
    };
    if (name === '@/utils/logger-actions') return { logAction: async () => {} };
    if (name === '@/lib/private-file-links') return load('src/lib/private-file-links.ts', dep => { throw Error(`Unexpected dependency ${dep}`); });
    if (name === '@/app/(lms)/(dashboard)/admin/marketing/actions') return { cancelCheckoutOrder: async () => ({ success: true }) };
    if (name === 'next-intl') return require('./intl-test-messages.cjs').nextIntlMock(() => 'id');
    if (name === '@/i18n/routing') return { Link: 'a' };
    throw Error(`Unexpected dependency ${name}`);
  });
  function expand(node) {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return { ...node, props: { ...node.props, children: expand(node.props.children) } };
  }
  h.render = () => {
    h.index = 0; h.pending = []; h.dirty = false;
    h.tree = expand(mod.default({ children: 'PROTECTED_CHILDREN' }));
    for (const e of h.pending) { h.effects[e.i]?.cleanup?.(); h.effects[e.i] = { deps: e.deps, cleanup: e.fn() }; }
  };
  h.flush = async () => {
    for (let i = 0; i < 20; i++) { if (h.dirty) h.render(); await new Promise(setImmediate); if (!h.dirty) return; }
    throw Error('Mock render did not settle');
  };
  h.unmount = () => { for (const e of h.effects) e?.cleanup?.(); };
  h.nodes = (predicate) => { const found = []; function walk(n) { if (Array.isArray(n)) return n.forEach(walk);
    if (n && typeof n === 'object') { if (predicate(n)) found.push(n); walk(n.props?.children); } } walk(h.tree); return found; };
  h.text = () => { function text(n) { if (Array.isArray(n)) return n.map(text).join(' '); if (n && typeof n === 'object') return text(n.props?.children); return n == null || typeof n === 'boolean' ? '' : String(n); } return text(h.tree); };
  h.tableQueries = table => h.queries.filter(q => q.table === table);
  return h;
}
const en = (batch_id, tierValue, extra = {}) => ({ id: `e-${batch_id}`, user_id: 'u', status: 'aktif', batch_id, tier: tierValue, ...extra });
const task = (id, bnsp = false) => ({ id, title: id, is_bnsp: bnsp, is_final_project: false, deadline: '2099-01-01T00:00:00Z', description: 'fixture' });
const session = (id, batch_id, tasks = []) => ({ id, title: id, batch_id, tasks, quizzes: [], materials: [], status: 'not_started', batches: { name: batch_id } });
function project(h) {
  h.tables.enrollments = [en('A', 'complete')];
  h.tables.tasks = [ { ...task('pA'), is_final_project: true, sessions: { batch_id: 'A', title: 'A' } }, { ...task('pB'), is_final_project: true, sessions: { batch_id: 'B', title: 'B' } } ];
}
test('actual courses: NULL-only does not query class sessions', async () => {
  const h = harness('courses'); h.tables.enrollments = [en('legacy', null)]; await h.flush();
  assert.equal(h.tableQueries('sessions').length, 0); assert.match(h.text(), /Menunggu Verifikasi/);
});
test('actual courses: mixed NULL + complete selects the valid batch', async () => {
  const h = harness('courses'); h.tables.enrollments = [en('legacy', null), en('B', 'complete')];
  h.tables.sessions = [session('sB', 'B')]; h.tables.batches = [{ id: 'B', name: 'B' }]; await h.flush();
  assert.deepEqual(h.tableQueries('sessions')[0].filters, [['eq', 'batch_id', 'B']]);
});
test('actual courses: Paket 3 in a different batch does not unlock regular items in the requested Paket 2 batch', async () => {
  const h = harness('courses'); h.search = 'batch=B'; h.tables.enrollments = [en('A', 'complete'), en('B', 'expert')];
  h.tables.sessions = [{ ...session('sB', 'B', [task('taskB')]), quizzes: [{ id: 'quizB', title: 'quizB', is_bnsp: false }] }];
  await h.flush();
  assert.match(h.text(), /taskB\s+— Khusus Pro Bootcamp/);
  assert.match(h.text(), /quizB\s+— Khusus Pro Bootcamp/);
  assert.equal(h.nodes(n => ['/siswa/assignments/taskB', '/siswa/quiz/quizB'].includes(n.props.href)).length, 0);
  h.search = 'batch=A'; h.tables.sessions = [{ ...session('sA', 'A', [task('taskA')]), quizzes: [{ id: 'quizA', title: 'quizA', is_bnsp: false }] }];
  h.dirty = true; await h.flush();
  assert.equal(h.nodes(n => ['/siswa/assignments/taskA', '/siswa/quiz/quizA'].includes(n.props.href)).length, 2);
});
test('actual assignments: toleransi WITA dan tanda kiriman terlambat', async () => {
  for (const submitted of [false, true]) {
    const h = harness('assignments'); h.grace = 2;
    const deadline = new Date(Date.now() - 3600000).toISOString();
    h.tables.enrollments = [en('A', 'complete')];
    h.tables.sessions = [{ ...session('sA', 'A', [{ ...task('t'), deadline }]), batches: { timezone: 'WITA' } }];
    if (submitted) h.tables.task_submissions = [{ task_id: 't', user_id: h.user.id, submitted_at: new Date().toISOString() }];
    await h.flush();
    assert.match(h.text(), submitted ? /Terlambat/ : /Terlambat \(masih bisa dikumpulkan sampai .* WITA\)/);
    assert.equal(h.nodes(n => n.type === 'textarea').length, submitted ? 0 : 1);
  }
});

test('actual assignments: only batches with effective Paket 3 are queried and rendered', async () => {
  const h = harness('assignments'); h.tables.enrollments = [en('A', 'complete'), en('B', 'expert'), en('legacy', null)];
  h.tables.sessions = [session('sA', 'A', [task('taskA'), task('bnspA', true)]), session('sB', 'B', [task('taskB'), task('bnspB', true)]), session('sL', 'legacy', [task('leak')])];
  await h.flush(); assert.deepEqual(h.tableQueries('sessions')[0].filters, [['in', 'batch_id', ['A']]]);
  assert.deepEqual(h.values[1].map(a => a.id), ['taskA', 'bnspA']);
  assert.doesNotMatch(h.text(), /taskB|bnspB|leak/);
});
test('actual layout: effective upgrade only unlocks class assignment and portfolio navigation', async () => {
  const h = harness('layout'); h.tables.enrollments = [en('A', 'expert')];
  h.classProjection = { data: [en('A', 'complete')], error: null };
  await h.flush();
  const sidebar = h.nodes(n => n.type === 'Sidebar')[0]?.props;
  assert.equal(sidebar?.tier, 'expert');
  assert.equal(sidebar?.classAssignmentTier, 'complete');
  h.classProjection = { data: [en('A', 'complete')], error: { message: 'authority down' } };
  h.authCallback('TOKEN_REFRESHED', { user: h.user }); await h.flush();
  assert.equal(h.nodes(n => n.type === 'Sidebar')[0]?.props.classAssignmentTier, 'expert');
  h.unmount();
});
test('actual assignments: auth error + user yields no class queries', async () => {
  const h = harness('assignments'); h.authError = { message: 'invalid' }; await h.flush(); assert.equal(h.queries.length, 0);
});
test('actual assignments handler: revoked tier denies before upload/write', async () => {
  const h = harness('assignments'); h.tables.enrollments = [en('A', 'complete')]; h.tables.sessions = [session('sA', 'A', [task('t')])]; await h.flush();
  h.values[4] = { t: 'answer' }; h.values[5] = { t: { name: 'fixture.txt' } }; h.dirty = true; await h.flush();
  const button = h.nodes(n => n.type === 'button' && typeof n.props.onClick === 'function' && !n.props.disabled).at(-1); assert.ok(button);
  h.tables.enrollments = [en('A', null)]; await button.props.onClick(); assert.equal(h.uploads.length, 0); assert.equal(h.writes.length, 0);
});
test('actual project: Paket 2 sees the restriction and no upload UI or private submission query', async () => {
  const h = harness('projects'); project(h); h.tables.enrollments = [en('A', 'expert')]; await h.flush();
  assert.match(h.text(), /khusus peserta Paket 3/);
  assert.equal(h.nodes(n => n.type === 'input' && n.props.type === 'file').length, 0);
  assert.equal(h.tableQueries('task_submissions').length, 0);
});
test('actual project: foreign batch gets no full task or submissions', async () => {
  const h = harness('projects'); project(h); h.projectId = 'pB'; await h.flush();
  assert.equal(h.tableQueries('tasks').some(q => q.fields.includes('*')), false);
  assert.equal(h.tableQueries('task_submissions').length, 0); assert.match(h.text(), /Akses Proyek Belum Tersedia/);
});
test('actual project: A -> denied B clears old tier/task/submission', async () => {
  const h = harness('projects'); project(h); await h.flush(); assert.equal(h.values[5].id, 'pA');
  h.projectId = 'pB'; h.dirty = true; await h.flush(); assert.equal(h.values[0], null); assert.equal(h.values[5], null); assert.equal(h.values[6], null);
});
test('actual project: late old response cannot restore rights after navigation', async () => {
  const h = harness('projects'); project(h); const pending = deferred(); const rows = h.tables.tasks;
  h.tables.tasks = q => q.filters.some(f => f[2] === 'pA') ? pending.promise : rows;
  await h.flush(); h.projectId = 'pB'; h.dirty = true; await h.flush();
  pending.resolve(rows); await h.flush(); assert.equal(h.values[0], null); assert.equal(h.values[5], null);
});
test('actual project handler: revoked enrollment denies before upload', async () => {
  const h = harness('projects'); project(h); await h.flush();
  h.values[3] = 'answer'; h.values[4] = { name: 'fixture.txt' }; h.dirty = true; await h.flush();
  const button = h.nodes(n => n.type === 'button' && typeof n.props.onClick === 'function' && !n.props.disabled).at(-1); assert.ok(button);
  h.tables.enrollments = [en('A', null)]; await button.props.onClick(); assert.equal(h.uploads.length, 0); assert.equal(h.writes.length, 0);
});
function purchases(h) {
  h.tables.checkout_orders = [{ id: '00000000-0000-4000-8000-000000000002', user_id: h.user.id, payment_method:'manual_transfer',intent_id:null,scope_hash:null,order_kind:'bundle', program_id: 'mB', program_name: 'Independent order B', tier_type: 'complete', status: 'paid' }];
  h.tables.marketing_programs = [{ id: 'mB', name: 'B', lms_program_id: 'B' }];
}
test('actual purchases: valid A does not open order B; NULL enrollment gets pending notice', async () => {
  const h = harness('purchases'); purchases(h); h.tables.enrollments = [en('A', 'complete', { user_id:h.user.id,checkout_order_id:null,batches: { program_id: 'A' } }), en('B', null,{user_id:h.user.id,checkout_order_id:null,batches:{program_id:'B'}})];
  await h.flush(); assert.equal(h.values[0][0].hasLmsBatch, false); assert.match(h.text(), /Sedang Diverifikasi/);
});
test('actual purchases: independent video stays video-only', async () => {
  const h = harness('purchases'); h.tables.video_access = [{ user_id: h.user.id, program_id: 'mV', tier: 'expert', is_active: true, expires_at: null,order_id:null }];
  await h.flush(); assert.equal(h.values[0].length, 1); assert.equal(h.values[0][0].hasLmsBatch, false);
  assert.equal(h.nodes(n => n.props.href === '/kelas/mV').length, 1);
  assert.equal(h.nodes(n => n.props.href?.startsWith('/siswa')).length, 0);
});
test('actual purchases: video error + data ignored, independent paid order retained', async () => {
  const h = harness('purchases'); purchases(h);
  h.tables.video_access = { rows: [{ user_id: 'u', program_id: 'leak', is_active: true }], error: { message: 'untrusted data' } };
  await h.flush(); assert.deepEqual(h.values[0].map(o => o.id), ['00000000-0000-4000-8000-000000000002']);
});
test('actual purchases: order error + data ignored, independent video retained', async () => {
  const h = harness('purchases'); purchases(h); h.tables.checkout_orders = { rows: h.tables.checkout_orders, error: { message: 'query failed' } };
  h.tables.video_access = [{ user_id: h.user.id, program_id: 'mV', tier: 'junior', is_active: true,expires_at:null,order_id:null }]; await h.flush();
  assert.deepEqual(h.values[0].map(o => o.id), ['va-mV']);
});
test('actual purchases: mapping error + data cannot grant LMS batch', async () => {
  const h = harness('purchases'); purchases(h); h.tables.enrollments = [en('B', 'complete', { user_id:h.user.id,checkout_order_id:null,batches: { program_id: 'B' } })];
  h.tables.marketing_programs = { rows: h.tables.marketing_programs, error: { message: 'mapping failed' } };
  await h.flush(); assert.equal(h.values[0][0].hasLmsBatch, false);
});
test('actual layout: same-path auth event clears admin and revalidates; unsubscribe on unmount', async () => {
  const h = await verifiedLayout('admin', '/siswa');
  h.tables.users = [{ id: 'u', role: null }]; h.authCallback('USER_UPDATED'); h.render();
  assert.equal(h.nodes(n => n.type === 'Sidebar').length, 0);
  assert.equal(privatePage(h).length, 0);
  await h.flush(); assert.equal(window.location.href, '/pembeli/kelas-saya'); h.unmount(); assert.equal(h.unsubscribed, true);
});
test('actual layout: same admin keeps the program editor mounted but hidden while role is rechecked', async () => {
  const h = harness('layout'); h.pathname = '/admin/marketing/programs'; h.tables.users = [{ id: 'u', role: 'admin' }];
  await h.flush(); assert.equal(privatePage(h).length, 1);
  const pending = deferred(); h.tables.users = () => pending.promise;
  h.authCallback('SIGNED_IN', { user: { id: 'u' } }); await h.flush();
  assert.match(h.text(), /Memeriksa sesi/);
  assert.equal(h.nodes(n => n.props.src === '/assets/logo-loading.webp').length, 0);
  assert.equal(privatePage(h).length, 1, 'the editor must not unmount');
  assert.equal(h.nodes(n => n.type === 'div' && n.props.hidden === true && n.props.inert === true).length, 1);
  assert.equal(h.nodes(n => n.type === 'Sidebar' && n.props.role === 'Super Admin').length, 0);
  pending.resolve([{ id: 'u', role: 'admin' }]); await h.flush();
  assert.equal(privatePage(h).length, 1);
  assert.equal(h.nodes(n => n.type === 'div' && n.props.hidden === true).length, 0);
  assert.equal(h.tableQueries('users').length, 2);
  h.unmount();
});

test('actual layout: changed admin, sign-out, expired session, and lost admin role discard the editor', async () => {
  for (const signal of ['changed owner', 'owner mismatches recheck', 'signed out', 'expired', 'role lost']) {
    const h = harness('layout'); h.pathname = '/admin/marketing/programs'; h.tables.users = [{ id: 'u', role: 'admin' }];
    await h.flush();
    assert.equal(privatePage(h).length, 1);
    const pending = deferred(); h.tables.users = () => pending.promise;
    if (signal === 'changed owner' || signal === 'owner mismatches recheck') {
      h.user = { id: 'other' };
      h.authCallback('SIGNED_IN', { user: { id: signal === 'changed owner' ? 'other' : 'u' } });
    } else if (signal === 'signed out') { h.user = null; h.authError = new AuthSessionMissingError(); h.authCallback('SIGNED_OUT', null); }
    else if (signal === 'expired') { h.user = null; h.authError = new AuthApiError('Expired session', 401, 'session_expired'); h.authCallback('SIGNED_IN', { user: { id: 'u' } }); }
    else h.authCallback('TOKEN_REFRESHED', { user: { id: 'u' } });
    await h.flush();
    if (signal !== 'role lost') assert.equal(privatePage(h).length, 0, signal);
    pending.resolve([{ id: 'u', role: 'mentor' }]);
    if (signal === 'role lost') { await h.flush(); assert.equal(privatePage(h).length, 0, signal); }
    h.unmount();
  }
});

test('actual layout: auth invalidation rejects late old profile response before next effect', async () => {
  const h = await verifiedLayout('admin', '/siswa');
  const pending = deferred(); h.tables.users = () => pending.promise; h.authCallback('USER_UPDATED'); await h.flush();
  assert.equal(privatePage(h).length, 0);
  const reads = h.authReads;
  h.authCallback('SIGNED_OUT'); pending.resolve([{ id: 'u', role: 'admin' }]);
  // Resolve the old request before a new render/effect: synchronous generation invalidation must suffice.
  await new Promise(setImmediate); assert.equal(h.authReads, reads);
  h.render(); assert.equal(privatePage(h).length, 0);
  await h.flush(); assert.equal(window.location.href, lostSessionTarget(h)); h.unmount();
});
test('actual layout: Paket 1 without an active enrollment redirects to Kelas Saya without role promotion', async () => {
  for (const [role, pathname] of [[null, '/siswa'], ['siswa', '/siswa/video']]) {
    const h = harness('layout'); h.pathname = pathname; h.tables.users = [{ id: 'u', role }];
    h.tables.video_access = [{ user_id: 'u', tier: 'junior', is_active: true, expires_at: null }];
    h.tables.enrollments = [en('A', 'expert', { status: 'lulus' })];
    await h.flush();
    assert.equal(window.location.href, '/pembeli/kelas-saya');
    assert.equal(privatePage(h).length, 0);
    assert.equal(h.nodes(n => n.type === 'Sidebar' || n.type === 'Topbar').length, 0);
    assert.equal(h.syncs, 0);
    h.unmount();
  }
});
test('actual layout: unknown role cannot acquire a student UI via valid enrollment', async () => {
  const h = harness('layout'); h.tables.users = [{ id: 'u', role: 'unknown' }]; h.tables.enrollments = [en('A', 'complete')];
  await h.flush(); assert.equal(window.location.href, '/pembeli/kelas-saya'); assert.equal(privatePage(h).length, 0); assert.equal(h.tableQueries('enrollments').length, 0);
});
test('actual layout: inactive or expired independent video grants no UI access', async () => {
  const h = harness('layout'); h.tables.users = [{ id: 'u', role: null }];
  h.tables.video_access = [{ user_id: 'u', is_active: false }, { user_id: 'u', is_active: true, expires_at: '2000-01-01' }];
  await h.flush(); assert.equal(window.location.href, '/pembeli/kelas-saya'); assert.equal(privatePage(h).length, 0); assert.equal(h.syncs, 0);
});
const privatePage = h => h.nodes(n => n.type === 'div' && n.props.children === 'PROTECTED_CHILDREN');
const retryButton = h => h.nodes(n => n.type === 'button' && n.props.children === 'Coba Lagi')[0];
const lostSessionTarget = h => /^\/(?:admin|mentor|siswa|profile)(?:[/?]|$)/.test(h.pathname) ? `/login?next=${encodeURIComponent(h.pathname)}` : '/login';
const verifiedLayout = async (role, pathname) => {
  const h = harness('layout'); h.pathname = pathname; h.tables.users = [{ id: 'u', role }];
  h.tables.enrollments = role === 'siswa' || role === null ? [en('A', 'complete')] : [];
  h.tables.video_access = [{ id: 'vA', user_id: 'u', is_active: true, expires_at: null }];
  await h.flush(); assert.equal(privatePage(h).length, 1); return h;
};

test('actual layout continuity: duplicate Sign In and Token Refresh retain only audited admin routes', async () => {
  for (const pathname of ['/admin/batches', '/admin/batches/00000000-0000-4000-8000-000000000001', '/admin/marketing/programs']) {
    const h = await verifiedLayout('admin', pathname);
    const mountKey = privatePage(h)[0].key;
    assert.notEqual(mountKey, undefined);
    for (const event of ['SIGNED_IN', 'TOKEN_REFRESHED']) {
      const pending = deferred(); h.readAuth = () => pending.promise;
      const reads = h.authReads;
      h.authCallback(event, { user: { id: 'u' } }); await h.flush();
      assert.equal(privatePage(h)[0]?.key, mountKey, `${pathname}: retain current private page`);
      assert.equal(h.nodes(n => n.props.hidden && n.props.inert).length, 1, `${pathname}: hide and disable it`);
      assert.equal(h.nodes(n => n.props.role === 'status').length, 1);
      assert.equal(h.nodes(n => n.props.src === '/assets/logo-loading.webp').length, 0);
      assert.equal(h.authReads, reads + 1);
      pending.resolve({ data: { user: h.user }, error: null }); await h.flush();
      assert.equal(privatePage(h)[0]?.key, mountKey);
      assert.equal(h.nodes(n => n.props.inert).length, 0);
      assert.equal(window.location.href, '');
    }
    assert.equal(h.tableQueries('users').length, 3);
    assert.equal(h.syncs, 0);
    h.unmount();
  }
});

test('actual layout continuity: scoped pages discard private content even when the layout role and tier do not change', async () => {
  for (const [role, pathname] of [['siswa', '/siswa/video'], ['siswa', '/siswa/courses'], [null, '/siswa/video'], ['mentor', '/mentor/assignments'], ['mentor', '/admin/batches'], ['admin', '/admin/marketing/orders'], ['admin', '/admin/batches/create'], ['admin', '/admin/batches/00000000-0000-4000-8000-000000000001/sessions/one']]) {
    const h = await verifiedLayout(role, pathname);
    const oldKey = privatePage(h)[0].key;
    // Enrolled students may lose independent playback rights without changing their class tier.
    if (role === 'siswa' && pathname === '/siswa/video') h.tables.video_access = [];
    const pending = deferred(); h.readAuth = () => pending.promise;
    h.authCallback('SIGNED_IN', { user: { id: 'u' } }); await h.flush();
    assert.equal(privatePage(h).length, 0, `${pathname}: stale private subtree must unmount`);
    assert.equal(h.nodes(n => n.type === 'Sidebar' || n.type === 'Topbar').length, 0);
    assert.equal(h.nodes(n => n.props.role === 'status').length, 1);
    pending.resolve({ data: { user: h.user }, error: null }); await h.flush();
    assert.equal(privatePage(h).length, 1);
    assert.notEqual(privatePage(h)[0].key, oldKey, `${pathname}: force fresh mount`);
    assert.equal(window.location.href, '');
    if (role === 'siswa') assert.equal(h.tableQueries('video_access').length, 0, 'layout does not attest independent video rights');
    h.unmount();
  }
});

test('actual layout continuity: a temporary failure and retry preserve the key only for an audited admin page', async () => {
  const h = await verifiedLayout('admin', '/admin/batches');
  const key = privatePage(h)[0].key;
  h.user = null; h.authError = new AuthRetryableFetchError('Unavailable', 503);
  h.authCallback('SIGNED_IN', { user: { id: 'u' } }); await h.flush();
  assert.equal(privatePage(h)[0]?.key, key);
  assert.equal(h.nodes(n => n.props.hidden && n.props.inert).length, 1);
  assert.equal(window.location.href, '');
  h.user = { id: 'u' }; h.authError = null;
  retryButton(h).props.onClick(); await h.flush();
  assert.equal(privatePage(h)[0]?.key, key);
  assert.equal(h.nodes(n => n.props.inert).length, 0);
  h.unmount();
});

test('actual layout continuity: transient 503 stays on the same path and retries all authority reads', async () => {
  const h = await verifiedLayout('siswa', '/siswa/courses');
  h.user = null; h.authError = new AuthRetryableFetchError('Service unavailable', 503);
  h.authCallback('SIGNED_IN', { user: { id: 'u' } }); await h.flush();
  assert.equal(window.location.href, '');
  const retry = retryButton(h); assert.ok(retry);
  assert.equal(privatePage(h).length, 0);
  h.user = { id: 'u' }; h.authError = null;
  const pending = deferred(); h.tables.enrollments = () => pending.promise;
  retry.props.onClick(); await h.flush();
  assert.equal(retryButton(h), undefined);
  assert.equal(privatePage(h).length, 0);
  pending.resolve([en('A', 'complete')]); await h.flush();
  assert.equal(h.tableQueries('users').length, 2);
  assert.equal(h.tableQueries('enrollments').length, 2);
  assert.equal(h.nodes(n => n.props.hidden || n.props.inert).length, 0);
  assert.equal(privatePage(h).length, 1);
  h.unmount();
});

test('actual layout continuity: navigation does not mount the destination until its fresh reads succeed', async () => {
  const h = await verifiedLayout('admin', '/admin/batches');
  const frame = h.tree.props.className;
  const main = h.nodes(n => n.type === 'main')[0]?.props.className;
  const oldPending = deferred(); h.readAuth = () => oldPending.promise;
  h.authCallback('TOKEN_REFRESHED', { user: { id: 'u' } }); await h.flush();
  const pending = deferred(); h.readAuth = () => pending.promise;
  h.pathname = '/admin/marketing/orders'; h.render();
  assert.equal(privatePage(h).length, 0, 'no stale authority even on the first render for the new path');
  assert.equal(h.tree.props.className, frame);
  assert.equal(h.nodes(n => n.type === 'main')[0]?.props.className, main, 'same content frame while checking');
  assert.equal(h.nodes(n => n.type === 'header').length, 1, 'neutral header during verification');
  assert.equal(h.nodes(n => n.type === 'aside' && n.props['aria-hidden']).length, 1, 'neutral navigation column');
  assert.equal(h.nodes(n => n.type === 'Sidebar' || n.type === 'Topbar').length, 0);
  oldPending.resolve({ data: { user: h.user }, error: null }); await h.flush();
  assert.equal(privatePage(h).length, 0);
  assert.equal(h.nodes(n => n.props.role === 'status').length, 1);
  assert.equal(h.nodes(n => n.props.src === '/assets/logo-loading.webp').length, 0);
  pending.resolve({ data: { user: null }, error: new AuthRetryableFetchError('Offline', 0) }); await h.flush();
  assert.equal(window.location.href, '');
  assert.equal(privatePage(h).length, 0);
  assert.ok(retryButton(h));
  h.readAuth = null; retryButton(h).props.onClick(); await h.flush();
  assert.equal(privatePage(h).length, 1);
  assert.equal(window.location.href, '');
  h.unmount();
});

test('actual layout continuity: ready A → B → A reuses fresh access but every path starts new background reads; stale results are ignored', async () => {
  const h = await verifiedLayout('admin', '/admin/batches');
  const reads = h.authReads;
  const atB = deferred(); h.readAuth = () => atB.promise;
  h.pathname = '/admin/marketing/orders'; h.render(); h.render();
  assert.equal(privatePage(h).length, 1, 'same-owner access within TTL is reused');
  const backAtA = deferred(); h.readAuth = () => backAtA.promise;
  h.pathname = '/admin/batches'; h.render(); h.render();
  assert.equal(h.authReads, reads + 2, 'new background reads even on the return render');
  atB.resolve({ data: { user: null }, error: new AuthSessionMissingError() }); await h.flush();
  assert.equal(window.location.href, '', 'late result of the old path is ignored');
  backAtA.resolve({ data: { user: h.user }, error: null }); await h.flush();
  assert.equal(privatePage(h).length, 1);
  h.unmount();
});

test('actual layout continuity: early, missing-owner, and cross-user signals cannot retain a tree', async () => {
  const first = harness('layout'); first.readAuth = () => new Promise(() => {});
  await first.flush(); first.authCallback('SIGNED_IN', { user: { id: 'u' } }); await first.flush();
  assert.equal(privatePage(first).length, 0); first.unmount();
  for (const owner of [undefined, '', 'other']) {
    const h = await verifiedLayout('admin', '/admin/batches');
    h.readAuth = () => new Promise(() => {});
    h.authCallback('SIGNED_IN', { user: { id: owner } }); await h.flush();
    assert.equal(privatePage(h).length, 0);
    h.readAuth = null; h.user = null; h.authError = new AuthRetryableFetchError('Offline', 0);
    h.authCallback('SIGNED_IN', { user: { id: owner } }); await h.flush();
    assert.equal(privatePage(h).length, 0);
    assert.equal(window.location.href, '');
    assert.ok(retryButton(h));
    h.unmount();
  }
});

test('actual layout continuity: conflicting owner stays closed even if getUser still returns the previous user', async () => {
  const h = await verifiedLayout('admin', '/admin/batches');
  h.authCallback('SIGNED_IN', { user: { id: 'other' } });
  h.authCallback('TOKEN_REFRESHED', { user: { id: 'u' } }); // No intervening render: the stale duplicate must not erase the conflict.
  await h.flush();
  assert.equal(privatePage(h).length, 0);
  assert.equal(h.tableQueries('users').length, 1);
  assert.equal(window.location.href, '');
  assert.ok(retryButton(h));
  h.user = { id: 'other' }; retryButton(h).props.onClick(); await h.flush();
  assert.equal(privatePage(h).length, 0);
  assert.equal(window.location.href, lostSessionTarget(h));
  h.unmount();
  // After navigation/login a new layout verifies and mounts the new owner independently.
  const fresh = harness('layout'); fresh.user = { id: 'other' }; fresh.tables.users = [{ id: 'other', role: 'mentor' }];
  await fresh.flush(); assert.equal(privatePage(fresh).length, 1);
  assert.equal(fresh.nodes(n => n.type === 'Sidebar')[0]?.props.role, 'Mentor');
  fresh.unmount();
});

test('actual layout continuity: sign-out cannot be erased by a same-owner duplicate before the next render', async () => {
  const h = await verifiedLayout('admin', '/admin/batches');
  const stale = deferred(); h.tables.users = () => stale.promise;
  h.authCallback('TOKEN_REFRESHED', { user: h.user }); await h.flush();
  h.tables.users = [{ id: 'u', role: 'admin' }];
  h.authCallback('SIGNED_OUT', null);
  h.authCallback('SIGNED_IN', { user: h.user }); // getUser also still returns old A.
  stale.resolve([{ id: 'u', role: 'admin' }]);
  await h.flush();
  assert.equal(privatePage(h).length, 0);
  assert.equal(window.location.href, lostSessionTarget(h));
  assert.equal(h.tableQueries('users').length, 2, 'neither old authority nor stale follow-up is accepted');
  h.unmount();
});

test('actual layout continuity: a retryable entitlement read cannot reinstate the page after sign-out', async () => {
  const h = await verifiedLayout('siswa', '/siswa/courses');
  h.tables.enrollments = { rows: [en('A', 'complete')], status: 503, error: { message: 'temporarily unavailable' } };
  h.authCallback('TOKEN_REFRESHED', { user: { id: 'u' } }); await h.flush();
  assert.equal(window.location.href, '');
  assert.equal(privatePage(h).length, 0);
  assert.equal(h.tableQueries('video_access').length, 0);
  const pending = deferred(); h.tables.enrollments = () => pending.promise;
  retryButton(h).props.onClick(); await h.flush();
  h.user = null; h.authError = new AuthRetryableFetchError('Offline during logout', 0);
  h.authCallback('SIGNED_OUT', null); await h.flush();
  assert.equal(window.location.href, lostSessionTarget(h));
  pending.resolve([en('A', 'complete')]); await h.flush();
  assert.equal(privatePage(h).length, 0);
  assert.equal(retryButton(h), undefined);
  h.unmount();
});

test('actual layout continuity: initial or unknown auth failures only show retry; definite loss still redirects', async () => {
  for (const error of [new AuthRetryableFetchError('Offline', 0), new AuthUnknownError('Unknown response', {}), new AuthApiError('Unknown 403', 403)]) {
    const h = harness('layout'); h.user = null; h.authError = error; await h.flush();
    assert.equal(window.location.href, '');
    assert.equal(privatePage(h).length, 0);
    const pending = deferred(); h.readAuth = () => pending.promise;
    retryButton(h).props.onClick(); await h.flush();
    assert.equal(h.nodes(n => n.props.src === '/assets/logo-loading.webp').length, 0);
    assert.equal(privatePage(h).length, 0);
    h.unmount();
  }
  for (const code of ['session_expired', 'bad_jwt', 'refresh_token_not_found', undefined]) {
    const h = harness('layout'); h.user = null;
    h.authError = code ? new AuthApiError('Invalid session', 403, code) : new AuthSessionMissingError();
    await h.flush(); assert.equal(window.location.href, lostSessionTarget(h));
    assert.equal(privatePage(h).length, 0); assert.equal(retryButton(h), undefined); h.unmount();
  }
});

test('actual layout continuity: authoritative owner, role, course tier or access loss blocks the page', async () => {
  for (const [role, signal] of [['admin', 'new owner'], ['admin', 'mentor role'], ['siswa', 'unknown role'], ['siswa', 'tier downgraded'], ['siswa', 'video only'], [null, 'video only']]) {
    const h = await verifiedLayout(role, '/current');
    if (signal === 'new owner') h.user = { id: 'other' };
    if (signal === 'mentor role') h.tables.users = [{ id: 'u', role: 'mentor' }];
    if (signal === 'unknown role') h.tables.users = [{ id: 'u', role: 'unknown' }];
    if (signal === 'tier downgraded') h.tables.enrollments = [en('A', 'expert')];
    if (signal === 'video only') h.tables.enrollments = [];
    h.authCallback('TOKEN_REFRESHED', { user: { id: 'u' } }); await h.flush();
    assert.equal(privatePage(h).length, 0, signal);
    assert.equal(window.location.href, signal === 'new owner' ? lostSessionTarget(h) : '/pembeli/kelas-saya', signal);
    assert.equal(retryButton(h), undefined);
    h.unmount();
  }
});

test('actual courses attendance: valid target inserts; auth error on later click is rejected', async () => {
  const h = harness('courses'); h.tables.enrollments = [en('A', 'expert')];
  h.tables.sessions = [{ ...session('sA', 'A'), status: 'ongoing' }]; h.tables.batches = [{ id: 'A' }]; await h.flush();
  const button = h.nodes(n => n.type === 'button' && typeof n.props.onClick === 'function' && !n.props.disabled)[0]; assert.ok(button);
  await button.props.onClick(); assert.equal(h.writes.length, 1); assert.equal(h.writes[0].table, 'attendances');
  h.authError = { message: 'expired' }; await button.props.onClick(); assert.equal(h.writes.length, 1);
});
test('actual layout: empty and noncanonical staff aliases are not allowed roles', async () => {
  for (const role of ['', 'superadmin', 'super_admin']) {
    const h = harness('layout'); h.tables.users = [{ id: 'u', role }]; h.tables.enrollments = [en('A', 'complete')];
    await h.flush(); assert.equal(window.location.href, '/pembeli/kelas-saya'); assert.equal(privatePage(h).length, 0); assert.equal(h.tableQueries('enrollments').length, 0); h.unmount();
  }
});
test('actual project: preserve existing deadline lock, attachment and plain-text submission UI', async () => {
  const h = harness('projects'); project(h); h.tables.tasks[0].deadline = '2000-01-01'; h.tables.tasks[0].pdf_url = 'mock://question.pdf';
  await h.flush(); assert.match(h.text(), /Waktu Pengumpulan Habis/); assert.equal(h.nodes(n => n.type === 'textarea').length, 0);
  assert.equal(h.nodes(n => n.type === 'a' && n.props.href === 'mock://question.pdf').length, 1);
  const submitted = harness('projects'); project(submitted);
  submitted.tables.task_submissions = [{ user_id: 'u', task_id: 'pA', submission_type: 'text', file_url: 'Existing multiline answer', submitted_at: '2026-01-01' }];
  await submitted.flush(); assert.match(submitted.text(), /Existing multiline answer/);
});
test('actual project: metadata error on new route cannot retain old task', async () => {
  const h = harness('projects'); project(h); await h.flush(); assert.equal(h.values[5].id, 'pA');
  h.tables.tasks = { rows: h.tables.tasks, error: { message: 'metadata failed' } };
  h.projectId = 'pB'; h.dirty = true; await h.flush(); assert.equal(h.values[0], null); assert.equal(h.values[5], null);
});
test('actual purchases: auth error + user clears all purchased UI rights', async () => {
  const h = harness('purchases'); purchases(h); h.authError = { message: 'expired' }; await h.flush();
  assert.deepEqual(h.values[0], []); assert.equal(h.values[1], false); assert.equal(h.queries.length, 0);
});
test('actual purchases: subscribed owner change clears loaded cards immediately', async()=>{
 const h=harness('purchases');purchases(h);await h.flush();assert.equal(h.values[0].length,1);
 h.authCallback('SIGNED_OUT',null);h.render();assert.deepEqual(h.values[0],[]);h.unmount();assert.equal(h.unsubscribed,true);
});
test('actual purchases: expired and inactive video are not converted into cards', async () => {
  const h = harness('purchases'); h.tables.video_access = [{ user_id: h.user.id, program_id: 'expired',tier:'junior',order_id:null, is_active: true, expires_at: '2000-01-01' },
    { user_id: h.user.id, program_id: 'inactive',tier:'junior',order_id:null,expires_at:null, is_active: false }]; await h.flush(); assert.deepEqual(h.values[0], []);
});
