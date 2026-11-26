'use strict';
// Fase 2 langkah 3: progres materi persisten, rekap presensi admin dari data nyata,
// filter realtime chat per ruang, status enrollment kanonik, dan migrasi 20261126120000.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MENTOR = 'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1';
const S1 = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
const S2 = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2';
const B1 = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
const SE1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
const SE2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2';
const SE3 = 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3';
const SE4 = 'e4e4e4e4-e4e4-4e4e-8e4e-e4e4e4e4e4e4';
const MAT1 = 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1';
const MAT2 = 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2';

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

function seed() {
  return {
    users: [
      { id: ADMIN, role: 'admin', email: 'admin@x' },
      { id: MENTOR, role: 'mentor', email: 'm@x' },
      { id: S1, role: 'siswa', email: 's1@x' },
      { id: S2, role: 'siswa', email: 's2@x' },
    ],
    sessions: [
      { id: SE1, batch_id: B1, order_number: 1, title: 'Pengantar', scheduled_at: null, status: 'completed', started_at: null, ended_at: null },
      { id: SE2, batch_id: B1, order_number: 2, title: 'Lanjut', scheduled_at: null, status: 'not_started', started_at: '2026-11-20T01:00:00Z', ended_at: null },
      { id: SE3, batch_id: B1, order_number: 3, title: 'Praktik', scheduled_at: null, status: 'not_started', started_at: null, ended_at: null },
      { id: SE4, batch_id: B1, order_number: 4, title: 'Batal', scheduled_at: null, status: 'cancelled', started_at: null, ended_at: null },
    ],
    materials: [{ id: MAT1, session_id: SE1 }, { id: MAT2, session_id: SE2 }],
    material_progress: [],
    enrollments: [
      { id: 'en1', user_id: S1, batch_id: B1, status: 'aktif', attendance_percentage: null, users: { full_name: 'Zaki', email: 's1@x' } },
      { id: 'en2', user_id: S2, batch_id: B1, status: 'tidak lulus', attendance_percentage: '50.00', users: [{ full_name: 'Ayu', email: 's2@x' }] },
    ],
    attendances: [
      { session_id: SE1, user_id: S1 }, { session_id: SE2, user_id: S1 },
      { session_id: SE1, user_id: S2 }, { session_id: SE3, user_id: S2 },
    ],
    batches: [{ id: B1, name: 'Batch 1', status: 'active', start_date: '2026-11-01', programs: { name: 'Data' } }],
  };
}

function fakeDb(rows, calls) {
  return {
    from(table) {
      const filters = [];
      let op = 'select';
      let payload = null;
      let options = null;
      const q = {
        select: () => q, order: () => q, limit: () => q,
        eq: (k, v) => { filters.push((r) => r[k] === v); return q; },
        in: (k, vs) => { filters.push((r) => vs.includes(r[k])); return q; },
        upsert: (row, opts) => { op = 'upsert'; payload = row; options = opts; return q; },
        maybeSingle: async () => { calls.push({ table, op: 'read' }); return { data: match()[0] || null, error: null }; },
        then: (a, b) => Promise.resolve(run()).then(a, b),
      };
      const match = () => (rows[table] || []).filter((r) => filters.every((f) => f(r)));
      const run = () => {
        calls.push({ table, op, row: payload, options });
        if (op === 'upsert') {
          const list = (rows[table] ||= []);
          const hit = list.find((r) => r.user_id === payload.user_id && r.material_id === payload.material_id);
          if (hit) Object.assign(hit, payload); else list.push({ ...payload });
          return { error: null };
        }
        return { data: match(), error: null };
      };
      return q;
    },
  };
}

function load(file, { user = null, rows = seed(), capability = () => {} } = {}) {
  const calls = [];
  const adminCalls = [];
  const session = Object.assign(fakeDb(rows, calls), {
    auth: { getUser: async () => (user ? { data: { user: { id: user } }, error: null } : { data: { user: null }, error: { message: 'no session' } }) },
  });
  const admin = fakeDb(rows, adminCalls);
  const capabilityCalls = [];
  const stubs = {
    'server-only': {},
    '@/utils/supabase/server': { createClient: async () => session },
    '@/utils/supabase/admin': { createAdminClient: () => admin },
    './access-tier.server': {
      requireCapability: async (...args) => { capabilityCalls.push(args); return capability(...args); },
    },
  };
  const cache = {};
  function requireTs(rel) {
    if (cache[rel]) return cache[rel].exports;
    const src = ts.transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const m = { exports: {} };
    cache[rel] = m;
    const dir = path.dirname(rel);
    new Function('require', 'module', 'exports', src)((k) => {
      if (stubs[k]) return stubs[k];
      if (k.startsWith('@/')) return requireTs('src/' + k.slice(2) + '.ts');
      if (k.startsWith('./')) return requireTs(path.join(dir, k.slice(2) + '.ts'));
      throw Error('unexpected import ' + k);
    }, m, m.exports);
    return m.exports;
  }
  return { mod: requireTs(file), calls, adminCalls, capabilityCalls, rows };
}

const PROGRESS = 'src/lib/material-progress-actions.ts';
const ATTENDANCE = 'src/app/(lms)/(dashboard)/admin/reports/attendance/actions.ts';
const NOT_ALLOWED = 'Progres materi tidak dapat disimpan untuk akun ini.';

// ---------- progres materi ----------
test('progres: tanpa sesi login ditolak dan tidak menulis apa pun', async () => {
  const { mod, calls } = load(PROGRESS);
  assert.deepEqual(await mod.markMaterialComplete(SE1, MAT1), { completed: false, error: NOT_ALLOWED });
  assert.equal(calls.filter((c) => c.op === 'upsert').length, 0);
});

test('progres: id bukan UUID ditolak sebelum menyentuh DB', async () => {
  const { mod, calls } = load(PROGRESS, { user: S1 });
  assert.equal((await mod.markMaterialComplete('x', MAT1)).error, NOT_ALLOWED);
  assert.equal((await mod.getMaterialCompletion(SE1, "1' or 1=1")).error, NOT_ALLOWED);
  assert.equal(calls.length, 0);
});

test('progres: tanpa enrollment aktif (requireCapability gagal) ditolak', async () => {
  const { mod, calls, capabilityCalls } = load(PROGRESS, { user: S1, capability: () => { throw new Error('no enrollment'); } });
  assert.equal((await mod.markMaterialComplete(SE1, MAT1)).error, NOT_ALLOWED);
  assert.deepEqual(capabilityCalls, [[S1, B1, 'live_session']]);
  assert.equal(calls.filter((c) => c.op === 'upsert').length, 0);
});

test('progres: materi dari sesi lain ditolak', async () => {
  const { mod, calls } = load(PROGRESS, { user: S1 });
  assert.equal((await mod.markMaterialComplete(SE1, MAT2)).error, NOT_ALLOWED);
  assert.equal(calls.filter((c) => c.op === 'upsert').length, 0);
});

test('progres: siswa aktif -> upsert material_progress unik per user_id,material_id', async () => {
  const { mod, calls, rows } = load(PROGRESS, { user: S1 });
  assert.deepEqual(await mod.getMaterialCompletion(SE1, MAT1), { completed: false, error: null });
  assert.deepEqual(await mod.markMaterialComplete(SE1, MAT1), { completed: true, error: null });
  const ups = calls.filter((c) => c.op === 'upsert');
  assert.equal(ups.length, 1);
  assert.equal(ups[0].table, 'material_progress');
  assert.deepEqual(ups[0].options, { onConflict: 'user_id,material_id' });
  assert.equal(ups[0].row.user_id, S1);
  assert.equal(ups[0].row.material_id, MAT1);
  assert.equal(ups[0].row.is_completed, true);
  assert.ok(!Number.isNaN(Date.parse(ups[0].row.completed_at)));
  // "muat ulang": status dibaca dari DB
  assert.deepEqual(await mod.getMaterialCompletion(SE1, MAT1), { completed: true, error: null });
  assert.equal(rows.material_progress.length, 1);
});

test('progres: sudah selesai -> tidak menimpa waktu selesai pertama', async () => {
  const rows = seed();
  rows.material_progress.push({ user_id: S1, material_id: MAT1, is_completed: true, completed_at: '2026-11-01T00:00:00Z' });
  const { mod, calls } = load(PROGRESS, { user: S1, rows });
  assert.deepEqual(await mod.markMaterialComplete(SE1, MAT1), { completed: true, error: null });
  assert.equal(calls.filter((c) => c.op === 'upsert').length, 0);
  assert.equal(rows.material_progress[0].completed_at, '2026-11-01T00:00:00Z');
});

test('halaman materi memanggil Server Action, bukan hanya state React', () => {
  const src = read('src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx');
  assert.match(src, /markMaterialComplete\(/);
  assert.match(src, /getMaterialCompletion\(/);
  assert.match(src, /setIsCompleted\(progress\.completed\)/);
});

// ---------- rekap presensi ----------
test('rekap presensi: hanya admin', async () => {
  for (const user of [null, MENTOR, S1]) {
    const { mod, adminCalls } = load(ATTENDANCE, { user });
    assert.equal((await mod.getAttendanceRecap(B1)).error, 'Akses ditolak: rekap presensi hanya untuk admin.');
    assert.equal((await mod.getAttendanceBatchOptions()).error, 'Akses ditolak: rekap presensi hanya untuk admin.');
    assert.equal(adminCalls.length, 0, 'tidak ada query service role untuk non-admin');
  }
});

test('rekap presensi: batch tidak valid ditolak', async () => {
  const { mod, adminCalls } = load(ATTENDANCE, { user: ADMIN });
  assert.equal((await mod.getAttendanceRecap('B003')).error, 'Batch tidak valid.');
  assert.equal(adminCalls.length, 0);
});

test('rekap presensi: data nyata + persentase sama dengan aturan SQL', async () => {
  const { mod } = load(ATTENDANCE, { user: ADMIN });
  const opts = await mod.getAttendanceBatchOptions();
  assert.deepEqual(opts.data, [{ id: B1, name: 'Batch 1', programName: 'Data', status: 'active', startDate: '2026-11-01' }]);
  const { data, error } = await mod.getAttendanceRecap(B1);
  assert.equal(error, null);
  assert.deepEqual(data.sessions.map((s) => [s.label, s.held]), [['S1', true], ['S2', true], ['S3', true], ['S4', false]]);
  assert.equal(data.heldCount, 3);
  assert.deepEqual(data.students.map((s) => s.name), ['Ayu', 'Zaki']);
  const [ayu, zaki] = data.students;
  assert.deepEqual(zaki.cells, ['present', 'present', 'absent', 'upcoming']);
  assert.equal(zaki.computedPercentage, 66.67);
  assert.equal(zaki.percentage, 66.67);
  assert.equal(ayu.storedPercentage, 50, 'nilai DB dipakai bila ada');
  assert.equal(ayu.computedPercentage, 66.67);
  assert.equal(ayu.statusLabel, 'Tidak Lulus', 'status lama berspasi tetap terbaca');
});

test('rekap presensi: batch tanpa sesi berlangsung -> persentase null', () => {
  const { mod } = load('src/lib/attendance-recap.ts');
  const recap = mod.summarizeAttendance(
    [{ id: SE3, order_number: 1, title: null, scheduled_at: null, status: null, started_at: null, ended_at: null }],
    [{ id: 'en1', user_id: S1, status: 'aktif', attendance_percentage: null, users: null }], [],
  );
  assert.equal(recap.heldCount, 0);
  assert.equal(recap.students[0].percentage, null);
  assert.equal(mod.attendancePercentage(1, 3), 33.33);
  assert.equal(mod.attendancePercentage(0, 0), null);
});

test('halaman rekap presensi tidak lagi memakai data hardcode', () => {
  const src = read('src/app/(lms)/(dashboard)/admin/reports/attendance/page.tsx');
  assert.doesNotMatch(src, /Budi Santoso|B003/);
  assert.match(src, /getAttendanceRecap\(/);
  assert.match(src, /getAttendanceBatchOptions\(/);
});

// ---------- chat realtime ----------
test('chat realtime: hanya id ruang sah, tanpa duplikat, ruang aktif didahulukan', () => {
  const { mod } = load('src/lib/chat-realtime.ts');
  const R1 = '11111111-1111-4111-8111-111111111111';
  const R2 = '22222222-2222-4222-8222-222222222222';
  const OTHER = '33333333-3333-4333-8333-333333333333';
  assert.deepEqual(mod.realtimeRoomIds([R1, R2.toUpperCase(), R1, 'x', null, "1),room_id.neq.(0"], R2), [R2, R1]);
  assert.deepEqual(mod.realtimeRoomIds([R1], OTHER), [R1], 'ruang aktif di luar daftar tidak ikut didengar');
  assert.equal(mod.realtimeRoomIds(Array.from({ length: 150 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)).length, mod.MAX_REALTIME_ROOMS);
  assert.equal(mod.messagesRoomFilter([]), null);
  assert.equal(mod.messagesRoomFilter([R1]), `room_id=eq.${R1}`);
  assert.equal(mod.messagesRoomFilter([R1, R2]), `room_id=in.(${R1},${R2})`);
});

test('halaman chat siswa & mentor berlangganan dengan filter room_id', () => {
  for (const rel of ['src/app/(lms)/(dashboard)/siswa/messages/page.tsx', 'src/app/(lms)/(dashboard)/mentor/messages/page.tsx']) {
    const src = read(rel);
    assert.doesNotMatch(src, /channel\(\s*['"]public:messages['"]\s*\)/, rel);
    assert.match(src, /messagesRoomFilter\(/, rel);
    assert.match(src, /table:\s*'messages',\s*filter\b/, rel);
    assert.match(src, /allowed\.has\(/, rel);
  }
});

// ---------- status enrollment ----------
test('status enrollment: hanya nilai enum kanonik', () => {
  const { mod } = load('src/lib/enrollment-status.ts');
  assert.deepEqual([...mod.ENROLLMENT_STATUSES], ['aktif', 'lulus', 'tidak_lulus', 'mengundurkan_diri', 'nonaktif']);
  assert.equal(mod.normalizeEnrollmentStatus('Mengundurkan Diri'), 'mengundurkan_diri');
  assert.equal(mod.normalizeEnrollmentStatus('tidak lulus'), 'tidak_lulus');
  assert.equal(mod.normalizeEnrollmentStatus('selesai'), null);
  for (const rel of [
    'src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx',
    'src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx',
    'src/app/(lms)/(dashboard)/admin/students/page.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /'(mengundurkan diri|tidak lulus|selesai)'/, rel);
  }
  // Pembatalan pesanan: fallback menulis label kanonik (daftar validasi baca masih menerima label lama).
  const marketing = read('src/app/(lms)/(dashboard)/admin/marketing/actions.ts');
  assert.match(marketing, /status: 'mengundurkan_diri',/);
  assert.doesNotMatch(marketing, /status: 'mengundurkan diri'/);
});

// ---------- migrasi ----------
test('migrasi fase 2: idempoten dan menutup celah yang diminta', () => {
  const sql = read('supabase/migrations/20261126120000_lms_phase2_progress_attendance_schema.sql');
  assert.match(sql, /20261126100000_lms_security_hardening\.sql lebih dulu/);
  assert.match(sql, /DROP POLICY IF EXISTS "Allow authenticated read from bulk-imports" ON storage\.objects/);
  assert.equal((sql.match(/bucket_id = 'bulk-imports' AND public\.app_is_admin\(\)/g) || []).length, 5);
  assert.match(sql, /CREATE TYPE public\.enrollment_status_v2 AS ENUM \('aktif', 'lulus', 'tidak_lulus', 'mengundurkan_diri', 'nonaktif'\)/);
  assert.match(sql, /ARRAY\['junior'::text, 'expert'::text, 'complete'::text, 'bootcamp'::text\]/);
  assert.match(sql, /v_lms := public\.app_marketing_program_lms_id\(v_order\.program_id\)/);
  assert.match(sql, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.messages/);
  assert.match(sql, /material_progress_user_material_unique UNIQUE \(user_id, material_id\)/);
  assert.match(sql, /\(to_jsonb\(NEW\) - 'attendance_percentage'\) = \(to_jsonb\(OLD\) - 'attendance_percentage'\)/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.app_recalc_batch_attendance\(uuid, uuid\) FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql, /DISABLE TRIGGER|session_replication_role/i);
  for (const trg of ['trg_attendances_recalc_percentage', 'trg_sessions_recalc_attendance_percentage', 'trg_enrollments_recalc_attendance_percentage']) {
    assert.match(sql, new RegExp(`DROP TRIGGER IF EXISTS ${trg}`), trg);
  }
});
