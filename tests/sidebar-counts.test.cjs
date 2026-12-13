const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const actionFile = 'src/app/(lms)/sidebar-counts.ts';
const sidebarFile = 'src/components/layout/sidebar.tsx';

function load(file, mocks = {}) {
  const output = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', output)(id => Object.hasOwn(mocks, id) ? mocks[id] : require(id), exports);
  return exports;
}

const accessTier = load('src/lib/access-tier.ts');
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const room = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const denied = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const order = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const nextOrder = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const dashboard = './(dashboard)';

function action(role, options = {}) {
  const rows = {
    users: [{ id: owner, role }],
    chat_participants: [room, denied].map(room_id => ({ room_id, user_id: owner, last_read_at: '2030-01-01' })),
    messages: [
      { room_id: room, sender_id: other, created_at: '2030-01-02' },
      { room_id: room, sender_id: owner, created_at: '2030-01-02' },
      { room_id: room, sender_id: other, created_at: '2030-01-01' },
      { room_id: denied, sender_id: other, created_at: '2030-01-02' },
    ],
    sessions: [
      { batch_id: 'eligible', tasks: [
        { id: 'submit-next', is_final_project: false, is_bnsp: false, deadline: '2099-01-01' },
        { id: 'submitted', is_final_project: false, is_bnsp: false, deadline: '2099-01-01' },
        { id: 'expired', is_final_project: false, is_bnsp: false, deadline: '2020-01-01' },
        { id: 'bnsp', is_final_project: false, is_bnsp: true, deadline: '2099-01-01' },
        { id: 'project', is_final_project: true, is_bnsp: false, deadline: '2099-01-01' },
      ] },
      { batch_id: 'locked', tasks: [{ id: 'locked-task', is_final_project: false, is_bnsp: false, deadline: '2099-01-01' }] },
    ],
    task_submissions: [{ user_id: owner, task_id: 'submitted' }, { user_id: other, task_id: 'submit-next' }],
    checkout_orders: [order, nextOrder].map(id => ({ id, status: 'paid', order_kind: 'bundle', payment_method: 'midtrans' })),
    helpdesk_tickets: ['Open', 'In Progress', 'Resolved'].map(status => ({ status })),
  };
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    rpc: async (name, args) => {
      assert.equal(name, 'app_can_access_chat_room');
      assert.equal(args.p_for_write, false);
      return { data: args.p_room_id === room, error: options.gateError ? Error('unavailable') : null };
    },
    from(table) {
      assert.ok(Object.hasOwn(rows, table));
      let result = rows[table];
      let head = false;
      const filter = predicate => { result = result.filter(predicate); return query; };
      const query = {
        select: (_, settings) => { head = settings?.head; return query; },
        eq: (key, val) => filter(row => row[key] === val),
        neq: (key, val) => filter(row => row[key] !== val),
        gt: (key, val) => filter(row => row[key] > val),
        in: (key, vals) => filter(row => vals.includes(row[key])),
        maybeSingle: async () => ({ data: result[0], error: null }),
        then: resolve => resolve({ data: head ? null : result, count: result.length, error: options.errorTable === table ? Error('unavailable') : null }),
      };
      return query;
    },
  };
  return load(actionFile, {
    '@/utils/supabase/server': { createClient: async () => supabase },
    '@/lib/access-tier': accessTier,
    '@/lib/mentoring-package': load('src/lib/mentoring-package.ts', { './access-tier': accessTier }),
    '@/lib/sensitive-read-auth.server': load('src/lib/sensitive-read-auth.server.ts', {
      'server-only': {}, '@/utils/supabase/server': { createClient: async () => supabase },
    }),
    '@/lib/enrollment-authority-actions': { getOwnedClassEnrollments: async () => ({ data: [
      { user_id: owner, tier: 'bootcamp', batch_id: 'eligible' }, { user_id: owner, tier: 'expert', batch_id: 'locked' },
    ], error: null }) },
    [`${dashboard}/mentor/assignments/actions`]: { getMentorSubmissions: async () => [{ status: 'pending' }, { status: 'graded' }] },
    [`${dashboard}/mentor/projects/actions`]: { getMentorSubmissions: async () => {
      if (options.projectError) throw Error('unavailable');
      return [{ status: 'pending' }, { status: 'pending' }];
    } },
    [`${dashboard}/mentor/portfolio-review/actions`]: { getPendingPortfolios: async () => [{ id: 'pending' }] },
    '@/lib/payments/midtrans-checkout.server': { getAdminMidtransPayment: async orderId => options.orderError ? { success: false } : ({
      success: true, payment: { orderId, paymentState: 'received', materialState: 'available', placementState: orderId === order ? 'pending' : 'active' },
    }) },
  }).getSidebarCounts;
}

test('siswa: hanya pesan orang lain setelah terakhir dibaca dan tugas yang bisa dikumpulkan', async () => {
  assert.deepEqual(await action('siswa')('admin'), {
    '/siswa/messages': 1, '/siswa/assignments': 1, '/siswa/projects': 1,
  });
});

test('mentor: kiriman menunggu penilaian dan portofolio, tanpa kuis', async () => {
  assert.deepEqual(await action('mentor')(), {
    '/mentor/messages': 1, '/mentor/assignments': 1, '/mentor/projects': 2, '/mentor/portfolio-review': 1,
  });
});

test('admin: pesanan terverifikasi menunggu penempatan dan tiket belum selesai', async () => {
  assert.deepEqual(await action('admin')(), { '/admin/marketing/orders': 1, '/admin/helpdesk': 2 });
});

test('peran kosong tidak mendapat angka sekalipun mengirim peran admin', async () => {
  assert.deepEqual(await action(null)('admin'), {});
});

test('kegagalan satu sumber menghilangkan kuncinya saja (termasuk respons error dengan data)', async () => {
  assert.deepEqual(await action('mentor', { errorTable: 'messages', projectError: true })(), {
    '/mentor/assignments': 1, '/mentor/portfolio-review': 1,
  });
  assert.deepEqual(await action('siswa', { gateError: true })(), { '/siswa/assignments': 1, '/siswa/projects': 1 });
  assert.deepEqual(await action('admin', { orderError: true })(), { '/admin/helpdesk': 2 });
});

function mentorLink(counts, href) {
  const { Sidebar } = load(sidebarFile, {
    react: { ...React, useState: initial => [typeof initial === 'string' ? initial : counts, () => {}], useMemo: fn => fn(), useEffect: () => {} },
    'next/link': 'a',
    'next/navigation': { usePathname: () => '/mentor', useRouter: () => ({}) },
    'lucide-react': new Proxy({}, { get: () => () => null }),
    '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' ') },
    '@/lib/access-tier': accessTier,
    '@/app/(lms)/sidebar-counts': { getSidebarCounts: async () => counts },
  });
  return renderToStaticMarkup(React.createElement(Sidebar, { role: 'Mentor', branding: {} }))
    .split(`<a href="${href}"`)[1].split('</a>')[0];
}

test('lencana: 0/absen tersembunyi, 5 dan 99+ terlihat, angka asli dibaca pembaca layar', () => {
  const href = '/mentor/messages';
  for (const counts of [{}, { [href]: 0 }]) assert.doesNotMatch(mentorLink(counts, href), /belum dibaca/);
  assert.match(mentorLink({ [href]: 5 }, href), /aria-hidden="true">5<.*5 belum dibaca/);
  assert.match(mentorLink({ [href]: 150 }, href), /aria-hidden="true">99\+<.*150 belum dibaca/);
  assert.doesNotMatch(mentorLink({ [href]: 150 }, '/mentor/quizzes'), /99\+|menunggu|belum dibaca/);
});
