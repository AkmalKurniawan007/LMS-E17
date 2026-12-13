'use strict';
// Otorisasi mentor, berkas privat (signed URL), dan audit log ke tabel audit_logs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const M1 = 'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1';
const M2 = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';
const S1 = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
const S2 = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2';
const B1 = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
const B2 = 'd2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2';
const SUB1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1'; // S1 di B1
const SUB2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2'; // S2 di B2
const SUB3 = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3'; // S1 menyimpan path milik S2
const EN1 = '51515151-5151-4515-8515-515151515151';
const EN2 = '52525252-5252-4525-8525-525252525252';
const EN3 = '53535353-5353-4535-8535-535353535353';
const PORT = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const STORAGE = 'https://proj.supabase.co/storage/v1/object/public/task-submissions/';

function seed() {
  return {
    users: [
      { id: ADMIN, role: 'admin', email: 'admin@x' }, { id: M1, role: 'mentor', email: 'm1@x' },
      { id: M2, role: 'mentor', email: 'm2@x' }, { id: S1, role: 'siswa', email: 's1@x' }, { id: S2, role: 'siswa', email: 's2@x' },
    ],
    batch_mentors: [{ batch_id: B1, mentor_id: M1 }, { batch_id: B2, mentor_id: M2 }],
    enrollments: [{ id: EN1, user_id: S1, batch_id: B1 }, { id: EN2, user_id: S2, batch_id: B2 }],
    sessions: [{ id: 'se1', batch_id: B1 }, { id: 'se2', batch_id: B2 }],
    tasks: [{ id: 't1', session_id: 'se1', is_final_project: false }, { id: 't2', session_id: 'se2', is_final_project: false }],
    task_submissions: [
      { id: SUB1, user_id: S1, task_id: 't1', submission_type: 'file_upload', file_url: STORAGE + `${S1}_t1_1.pdf`, users: { id: S1 }, tasks: { id: 't1', title: 'Tugas 1', sessions: { batch_id: B1 } }, manual_grades: [] },
      { id: SUB2, user_id: S2, task_id: 't2', submission_type: 'file_upload', file_url: `${S2}/t2_1.pdf`, users: { id: S2 }, tasks: { id: 't2', title: 'Tugas 2', sessions: { batch_id: B2 } }, manual_grades: [] },
      { id: SUB3, user_id: S1, task_id: 't1', submission_type: 'file_upload', file_url: `${S2}/t2_1.pdf`, users: { id: S1 }, tasks: { id: 't1', title: 'Tugas 1', sessions: { batch_id: B1 } }, manual_grades: [] },
    ],
    manual_grades: [],
    portfolio_projects: [{ id: PORT, user_id: S2, batch_id: null, status: 'pending' }],
    audit_logs: [],
  };
}

function fakeDb(rows, writes) {
  return {
    from(table) {
      const filters = [];
      let op = 'select';
      let payload = null;
      const q = {
        select: () => q, order: () => q, limit: () => q, or: () => q,
        eq: (k, v) => {
          filters.push((r) => k === 'tasks.is_final_project'
            ? rows.tasks.find(task => task.id === r.task_id)?.is_final_project === v : r[k] === v);
          return q;
        },
        in: (k, vs) => { filters.push((r) => vs.includes(r[k])); return q; },
        is: (k, v) => { filters.push((r) => (r[k] ?? null) === v); return q; },
        insert: (row) => { op = 'insert'; payload = row; return q; },
        update: (vals) => { op = 'update'; payload = vals; return q; },
        maybeSingle: async () => ({ data: match()[0] || null, error: null }),
        single: async () => op === 'insert' ? run() : ({ data: match()[0] || null, error: null }),
        then: (a, b) => Promise.resolve(run()).then(a, b),
      };
      const match = () => (rows[table] || []).filter((r) => filters.every((f) => f(r)));
      const run = () => {
        if (op === 'insert') { writes.push({ table, op, row: payload }); (rows[table] ||= []).push(payload); return { data: { id: 'inserted', ...payload }, error: null }; }
        if (op === 'update') { const hit = match(); hit.forEach((r) => Object.assign(r, payload)); writes.push({ table, op, row: payload, count: hit.length }); return { error: null }; }
        return { data: match(), error: null };
      };
      return q;
    },
    storage: {
      from: (bucket) => ({
        createSignedUrl: async (p, ttl) => ({ data: { signedUrl: `https://signed/${bucket}/${p}?token=a.b.c&ttl=${ttl}` }, error: null }),
        createSignedUrls: async (ps) => ({ data: ps.map((p) => ({ path: p, signedUrl: `https://signed/${bucket}/${p}?token=a.b.c`, error: null })), error: null }),
      }),
    },
  };
}

function load(file, { user = null, rows = seed(), lateGraceHours = 0 } = {}) {
  const writes = [];
  const db = fakeDb(rows, writes);
  const session = Object.assign(fakeDb(rows, writes), {
    auth: { getUser: async () => (user ? { data: { user: { id: user, email: rows.users.find((u) => u.id === user)?.email } }, error: null } : { data: { user: null }, error: { message: 'no session' } }) },
  });
  const stubs = {
    'server-only': {},
    '@/lib/app-settings.server': { getAppSettings: async () => ({ lateGraceHours }) },
    'next/cache': { revalidatePath() {} },
    'next/server': {
      NextResponse: {
        json: (body, init = {}) => ({ kind: 'json', body, status: init.status || 200 }),
        redirect: (url, init = {}) => ({ kind: 'redirect', url: String(url), status: init.status || 307 }),
      },
    },
    '@/utils/supabase/server': { createClient: async () => session },
    '@/utils/supabase/admin': { createAdminClient: () => db },
    '@/utils/logger-actions': { logAction: async () => ({ success: true }) },
  };
  const cache = {};
  function requireTs(rel) {
    if (cache[rel]) return cache[rel].exports;
    const src = ts.transpileModule(fs.readFileSync(path.resolve(rel), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const m = { exports: {} };
    cache[rel] = m;
    const dir = path.dirname(rel);
    new Function('require', 'module', 'exports', src)((k) => {
      if (stubs[k] && !(file === 'src/utils/logger-actions.ts' && k === '@/utils/logger-actions')) return stubs[k];
      if (k.startsWith('@/')) return requireTs('src/' + k.slice(2) + '.ts');
      if (k.startsWith('./')) return requireTs(path.join(dir, k.slice(2) + '.ts'));
      throw Error('unexpected import ' + k);
    }, m, m.exports);
    return m.exports;
  }
  return { mod: requireTs(file), writes, rows };
}

const ASSIGN = 'src/app/(lms)/(dashboard)/mentor/assignments/actions.ts';
const PROJECT = 'src/app/(lms)/(dashboard)/mentor/projects/actions.ts';
const PORTFOLIO = 'src/app/(lms)/(dashboard)/mentor/portfolio-review/actions.ts';
const STORAGE_LIB = 'src/lib/private-storage.server.ts';
const ROUTE = 'src/app/api/files/task-submissions/[submissionId]/route.ts';
const LOGGER = 'src/utils/logger-actions.ts';

const FINAL_ACTION = 'src/app/(lms)/(dashboard)/siswa/assignments/bnsp-actions.ts';
const ROSTER = 'src/app/(lms)/(dashboard)/mentor/batches/[batchId]/actions.ts';
const FINAL_TASK = '11111111-1111-4111-8111-111111111111';

test('batas toleransi tugas inklusif, nol mempertahankan tenggat asli', async t => {
  const deadline = '2026-12-12T10:00:00Z';
  let now;
  t.mock.method(Date, 'now', () => now);
  for (const lateGraceHours of [0, 2]) {
    for (const delta of [-1, 0, 1]) {
      now = Date.parse(deadline) + lateGraceHours * 3600000 + delta;
      const rows = stage4Rows('complete');
      rows.tasks.at(-1).deadline = deadline;
      const h = load(FINAL_ACTION, { user: S1, rows, lateGraceHours });
      const result = await h.mod.submitFinalProject(FINAL_TASK, 'Jawaban', 'text');
      assert.equal(result.success, delta <= 0);
      assert.equal(h.writes.length, delta <= 0 ? 1 : 0);
    }
  }
});

function stage4Rows(tier, status = 'aktif') {
  const rows = seed();
  rows.tasks.push({ id: FINAL_TASK, is_final_project: true, is_bnsp: false, sessions: { batch_id: B1 } });
  rows.enrollments = [
    ...(tier === undefined ? [] : [{ id: EN1, user_id: S1, batch_id: B1, status, tier, checkout_order_id: null, batches: { program_id: B1 }, users: { id: S1, full_name: 'Student 1' } }]),
    { id: EN2, user_id: S1, batch_id: B2, status: 'aktif', tier: 'complete', checkout_order_id: null, batches: { program_id: B2 } },
  ];
  return rows;
}

for (const [tier, status, allowed] of [
  ['expert', 'aktif', false], ['complete', 'aktif', true], ['bootcamp', 'aktif', true],
  ['junior', 'aktif', false], [undefined, 'aktif', false], ['complete', 'pending', false],
]) {
  test(`final project submission: ${tier ?? 'no enrollment'} (${status}) ${allowed ? 'allowed' : 'denied'}`, async () => {
    const h = load(FINAL_ACTION, { user: S1, rows: stage4Rows(tier, status) });
    assert.equal(typeof h.mod.submitFinalProject, 'function', 'final project needs a guarded server action');
    const result = await h.mod.submitFinalProject(FINAL_TASK, 'Catatan proyek', 'text');
    if (allowed) {
      assert.equal(result.success, true);
      assert.deepEqual(h.writes.map(w => [w.table, w.row.task_id, w.row.user_id]), [['task_submissions', FINAL_TASK, S1]]);
    } else {
      assert.match(result.error, /khusus peserta Paket 3/);
      assert.deepEqual(h.writes, []);
    }
  });
}

test('mentor roster: only assigned batch gets server-verified package labels', async () => {
  const rows = stage4Rows('expert');
  rows.enrollments.push({ id: EN3, user_id: S2, batch_id: B1, status: 'aktif', tier: 'bootcamp', checkout_order_id: null, batches: { program_id: B1 }, users: { id: S2, full_name: 'Student 2' } });
  assert.ok(fs.existsSync(ROSTER), 'batch roster needs a server authority boundary');
  const roster = await load(ROSTER, { user: M1, rows }).mod.getMentorBatchStudents(B1);
  assert.deepEqual(roster.map(s => s.packageLabel), ['Paket 2 · Mentoring Plus', 'Paket 3 · Pro Bootcamp (BNSP)']);
  assert.equal(await load(ROSTER, { user: M2, rows }).mod.getMentorBatchStudents(B1), null);
});

test('final project file: expert owner and another student do not receive a signed URL', async () => {
  const rows = stage4Rows('expert');
  rows.task_submissions[0].tasks.is_final_project = true;
  const call = (user) => load(ROUTE, { user, rows }).mod.GET(new Request('http://x'), { params: Promise.resolve({ submissionId: SUB1 }) });
  assert.equal((await call(S1)).status, 404);
  assert.equal((await call(S2)).status, 404);
  assert.equal((await call(M1)).status, 302);
});

// ---------- path berkas privat ----------
test('path storage: URL publik lama, path baru, dan penolakan path asing', () => {
  const lib = load(STORAGE_LIB).mod;
  assert.equal(lib.extractStoragePath('task-submissions', STORAGE + 'a%20b.pdf'), 'a b.pdf');
  assert.equal(lib.extractStoragePath('certificates', STORAGE + 'x.pdf'), null);
  assert.equal(lib.extractStoragePath('task-submissions', '../etc/passwd'), null);
  assert.equal(lib.extractTaskSubmissionPath(`${S1}/t1_1.pdf`, S1), `${S1}/t1_1.pdf`);
  assert.equal(lib.extractTaskSubmissionPath(STORAGE + `${S1}_t1_1.pdf`, S1), `${S1}_t1_1.pdf`);
  assert.equal(lib.extractTaskSubmissionPath(`${S2}/t2_1.pdf`, S1), null);
  assert.deepEqual(lib.parseSubmissionValue(JSON.stringify({ url: `${S1}/a.pdf`, text: 'catatan' })), { file: `${S1}/a.pdf`, text: 'catatan' });
});

test('signTaskSubmissionFiles: berkas sendiri di-sign, URL storage asing disembunyikan, tautan luar tetap', async () => {
  const lib = load(STORAGE_LIB).mod;
  const out = await lib.signTaskSubmissionFiles([
    { file: `${S1}/a.pdf`, ownerId: S1 },
    { file: STORAGE + `${S2}_t2_1.pdf`, ownerId: S1 },
    { file: 'https://drive.google.com/file/abc', ownerId: S1 },
  ]);
  assert.match(out[0], /^https:\/\/signed\/task-submissions\//);
  assert.equal(out[1], '');
  assert.equal(out[2], 'https://drive.google.com/file/abc');
});

// ---------- otorisasi mentor ----------
function reviewRows(file, tier = 'complete') {
  const rows = seed();
  if (file === PROJECT) {
    rows.tasks.forEach(task => { task.is_final_project = true; });
    rows.task_submissions.forEach(sub => { sub.tasks.is_final_project = true; });
    rows.enrollments.forEach(enrollment => Object.assign(enrollment, {
      status: 'aktif', tier, checkout_order_id: null, batches: { program_id: enrollment.batch_id },
    }));
  }
  return rows;
}

for (const file of [ASSIGN, PROJECT]) {
  const label = file.includes('projects') ? 'proyek' : 'tugas';
  const as = (user) => load(file, { user, rows: reviewRows(file) });
  test(`badge terlambat (${label}) hanya setelah tenggat`, async () => {
    const rows = reviewRows(file);
    const sub = rows.task_submissions[0];
    sub.tasks.deadline = '2026-12-12T10:00:00Z';
    for (const [time, late] of [['10:00:00', false], ['10:00:01', true]]) {
      sub.submitted_at = `2026-12-12T${time}Z`;
      const list = await load(file, { user: M1, rows }).mod.getMentorSubmissions();
      assert.equal(list.find(row => row.id === sub.id).isLate, late);
    }
  });
  test(`gradeSubmission (${label}): mentor batch lain ditolak tanpa menulis apa pun`, async () => {
    const h = as(M1);
    const r = await h.mod.gradeSubmission(SUB2, 90, 'bagus');
    assert.equal(r.success, false);
    assert.match(r.error, /tidak ditugaskan/);
    assert.equal(h.writes.length, 0);
  });
  test(`gradeSubmission (${label}): siswa ditolak`, async () => {
    const h = as(S1);
    const r = await h.mod.gradeSubmission(SUB1, 100, 'x');
    assert.equal(r.success, false);
    assert.equal(h.writes.length, 0);
  });
  test(`gradeSubmission (${label}): mentor batch sendiri & admin berhasil`, async () => {
    for (const actor of [M1, ADMIN]) {
      const h = as(actor);
      const r = await h.mod.gradeSubmission(SUB1, 88, 'ok');
      assert.equal(r.success, true, actor);
      const grade = h.writes.find((w) => w.table === 'manual_grades');
      assert.equal(grade.row.score, 88);
      assert.equal(grade.row.graded_by, actor);
      assert.equal(grade.row.enrollment_id, EN1);
    }
  });
  test(`gradeSubmission (${label}): nilai di luar 0-100 ditolak`, async () => {
    const r = await as(M1).mod.gradeSubmission(SUB1, 101, '');
    assert.equal(r.success, false);
  });
  test(`getSubmissionDetail (${label}): mentor batch lain mendapat null, mentor batch sendiri dapat signed URL`, async () => {
    assert.equal(await as(M1).mod.getSubmissionDetail(SUB2), null);
    const detail = await as(M1).mod.getSubmissionDetail(SUB1);
    assert.match(detail.link, /^https:\/\/signed\/task-submissions\//);
  });
}

test('final project queue: assigned mentor gets only Paket 3 rows and labels', async () => {
  const rows = reviewRows(PROJECT, 'bootcamp');
  const h = load(PROJECT, { user: M1, rows });
  assert.deepEqual((await h.mod.getMentorSubmissions()).map(s => [s.id, s.packageLabel]), [
    [SUB1, 'Paket 3 · Pro Bootcamp (BNSP)'], [SUB3, 'Paket 3 · Pro Bootcamp (BNSP)'],
  ]);
  rows.enrollments[0].tier = 'expert';
  assert.deepEqual(await h.mod.getMentorSubmissions(), []);
  assert.equal(await h.mod.getSubmissionDetail(SUB1), null);
  assert.equal((await h.mod.gradeSubmission(SUB1, 80, 'review')).success, false);
  assert.deepEqual(h.writes, []);
  assert.equal(await load(ASSIGN, { user: M1, rows }).mod.getSubmissionDetail(SUB1), null);
});

test('getMentorSubmissions: siswa kosong; mentor hanya batchnya dengan tautan ter-sign', async () => {
  assert.deepEqual(await load(ASSIGN, { user: S1 }).mod.getMentorSubmissions(), []);
  const list = await load(ASSIGN, { user: M2 }).mod.getMentorSubmissions();
  assert.deepEqual(list.map((s) => s.id), [SUB2]);
  assert.match(list[0].link, /^https:\/\/signed\//);
});

test('reviewPortfolio: mentor yang tidak mengajar siswa ditolak, mentor siswa itu berhasil', async () => {
  const denied = load(PORTFOLIO, { user: M1 });
  const r1 = await denied.mod.reviewPortfolio(PORT, 'approve');
  assert.equal(r1.success, false);
  assert.equal(denied.writes.length, 0);
  const ok = load(PORTFOLIO, { user: M2 });
  const r2 = await ok.mod.reviewPortfolio(PORT, 'approve', 'mantap');
  assert.equal(r2.success, true);
  assert.equal(ok.writes[0].row.status, 'validated');
  assert.equal(ok.writes[0].row.validated_by, M2);
});

// ---------- route berkas ----------
test('route berkas tugas: pemilik & mentor batch diarahkan ke signed URL, selain itu 404', async () => {
  const call = async (user, id) => load(ROUTE, { user }).mod.GET(new Request('http://x'), { params: Promise.resolve({ submissionId: id }) });
  const owner = await call(S1, SUB1);
  assert.equal(owner.status, 302);
  assert.match(owner.url, new RegExp(`^https://signed/task-submissions/${S1}_t1_1\\.pdf`));
  assert.equal((await call(M1, SUB1)).status, 302);
  assert.equal((await call(ADMIN, SUB2)).status, 302);
  assert.equal((await call(S2, SUB1)).status, 404, 'siswa lain');
  assert.equal((await call(M2, SUB1)).status, 404, 'mentor batch lain');
  assert.equal((await call(S1, SUB3)).status, 404, 'path milik siswa lain');
  assert.equal((await call(null, SUB1)).status, 401);
});

// ---------- audit log ----------
test('logAction menulis ke audit_logs dengan identitas & peran dari server', async () => {
  const h = load(LOGGER, { user: S1 });
  const r = await h.mod.logAction('admin', 'Pengumpulan Tugas', 'detail', { user_id: ADMIN, target_id: SUB1 });
  assert.equal(r.success, true);
  const row = h.writes.find((w) => w.table === 'audit_logs').row;
  assert.equal(row.user_id, S1);
  assert.equal(row.entity_type, 'activity_log');
  assert.equal(row.entity_id, SUB1);
  assert.equal(row.new_values.role, 'siswa');
  assert.equal(row.new_values.user_email, 's1@x');
  assert.ok(!fs.readFileSync(path.resolve(LOGGER), 'utf8').includes("from 'fs'"), 'tidak lagi memakai fs');
});

test('logAction tanpa sesi tidak menulis apa pun', async () => {
  const h = load(LOGGER, { user: null });
  assert.equal((await h.mod.logAction('system', 'x', 'y')).success, false);
  assert.equal(h.writes.length, 0);
});

test('getAuditLogs hanya untuk admin dan memetakan baris tabel', async () => {
  const rows = seed();
  rows.audit_logs.push(
    { id: 'l1', user_id: S1, action_type: 'Pengumpulan Tugas', entity_type: 'activity_log', entity_id: null, old_values: null, new_values: { role: 'siswa', details: 'd', user_email: 's1@x', target_id: 't1' }, created_at: '2026-11-26T00:00:00Z' },
    { id: 'l2', user_id: ADMIN, action_type: 'tier_change', entity_type: 'enrollment', entity_id: EN1, old_values: { tier: 'expert' }, new_values: { tier: 'complete' }, created_at: '2026-11-26T01:00:00Z' },
  );
  assert.deepEqual(await load(LOGGER, { user: M1, rows }).mod.getAuditLogs(), []);
  const logs = await load(LOGGER, { user: ADMIN, rows }).mod.getAuditLogs();
  assert.equal(logs.length, 2);
  assert.deepEqual(logs[0], { id: 'l1', user_id: S1, user_email: 's1@x', role: 'siswa', action: 'Pengumpulan Tugas', target_id: 't1', details: 'd', created_at: '2026-11-26T00:00:00Z' });
  assert.equal(logs[1].role, 'admin');
  assert.equal(logs[1].user_email, 'admin@x');
  assert.match(logs[1].details, /expert ke complete/);
});
