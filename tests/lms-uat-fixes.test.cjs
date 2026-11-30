// UAT fixes: session start window, derived batch status, project filter counts,
// siswa mentor-name projection. Pure helpers are loaded through ts.transpileModule.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { test } = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const D = 'src/app/(lms)/(dashboard)';
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

function load(rel, stubs = {}) {
  const abs = path.resolve(root, rel);
  const out = ts.transpileModule(fs.readFileSync(abs, 'utf8'), {
    fileName: abs,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = new Module(abs, module);
  mod.filename = abs;
  mod.require = id => {
    if (id in stubs) return stubs[id];
    if (id.startsWith('@/')) return load(`src/${id.slice(2)}.ts`, stubs);
    if (id.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(abs), id)) + '.ts', stubs);
    throw new Error(`unexpected require ${id}`);
  };
  mod._compile(out, abs);
  return mod.exports;
}

const W = load('src/lib/session-schedule-window.ts');
const at = iso => new Date(iso);
const session = (extra = {}) => ({
  scheduled_at: '2026-11-30T00:00:00.000Z', start_time: '10:00:00', end_time: '11:30:00', ...extra,
});

test('batch timezone: WIB/WITA/WIT and IANA names', () => {
  assert.deepEqual([W.resolveBatchTimezone('WIB').label, W.resolveBatchTimezone('WIB').offsetMinutes], ['WIB', 420]);
  assert.equal(W.resolveBatchTimezone('WITA').offsetMinutes, 480);
  assert.equal(W.resolveBatchTimezone('WIT').offsetMinutes, 540);
  assert.equal(W.resolveBatchTimezone('Asia/Jakarta').label, 'WIB');
  assert.equal(W.resolveBatchTimezone('Asia/Makassar').label, 'WITA');
  assert.equal(W.resolveBatchTimezone('Asia/Jayapura').label, 'WIT');
  assert.equal(W.resolveBatchTimezone(' wita ').label, 'WITA');
  assert.equal(W.resolveBatchTimezone(null).label, 'WIB');
  assert.equal(W.resolveBatchTimezone('Europe/Paris'), null);
});

test('batch status derives from dates in batch timezone (WIB day boundary)', () => {
  const b = { start_date: '2026-11-29', end_date: '2026-12-19', timezone: 'WIB' };
  assert.equal(W.deriveBatchStatus(b, at('2026-11-28T16:59:59Z')), 'akan_datang');
  assert.equal(W.deriveBatchStatus(b, at('2026-11-28T17:00:00Z')), 'berjalan');
  assert.equal(W.deriveBatchStatus(b, at('2026-12-19T16:59:59Z')), 'berjalan');
  assert.equal(W.deriveBatchStatus(b, at('2026-12-19T17:00:00Z')), 'selesai');
  assert.equal(W.BATCH_STATUS_LABELS.akan_datang, 'Akan Datang');
  assert.equal(W.BATCH_STATUS_LABELS.berjalan, 'Berjalan');
  assert.equal(W.BATCH_STATUS_LABELS.selesai, 'Selesai');
});

test('batch status honours WITA/WIT and IANA timezone', () => {
  const wita = { start_date: '2026-11-29', end_date: '2026-12-19', timezone: 'Asia/Makassar' };
  assert.equal(W.deriveBatchStatus(wita, at('2026-11-28T15:59:59Z')), 'akan_datang');
  assert.equal(W.deriveBatchStatus(wita, at('2026-11-28T16:00:00Z')), 'berjalan');
  const wit = { ...wita, timezone: 'WIT' };
  assert.equal(W.deriveBatchStatus(wit, at('2026-11-28T15:00:00Z')), 'berjalan');
});

test('batch status: missing end_date stays running, missing start_date is null', () => {
  assert.equal(W.deriveBatchStatus({ start_date: '2026-11-29', end_date: null, timezone: 'WIB' }, at('2027-05-01T00:00:00Z')), 'berjalan');
  assert.equal(W.deriveBatchStatus({ start_date: null, end_date: null, timezone: 'WIB' }, at('2026-11-30T00:00:00Z')), null);
});

test('start window: before / inside / after in WIB (opens 15 min early)', () => {
  const s = session();
  const early = W.sessionStartState(s, 'WIB', at('2026-11-30T02:44:59Z'));
  assert.equal(early.canStart, false);
  assert.equal(early.reason, 'early');
  assert.equal(early.message, 'Bisa dimulai 30 Nov pukul 09.45 WIB');
  assert.equal(W.sessionStartState(s, 'WIB', at('2026-11-30T02:45:00Z')).canStart, true);
  assert.equal(W.sessionStartState(s, 'WIB', at('2026-11-30T04:29:59Z')).canStart, true);
  const late = W.sessionStartState(s, 'WIB', at('2026-11-30T04:30:00Z'));
  assert.equal(late.canStart, false);
  assert.equal(late.reason, 'ended');
  assert.equal(late.message, 'Jadwal sesi sudah lewat');
});

test('start window: WITA, WIT and IANA offsets', () => {
  assert.equal(W.sessionStartState(session(), 'WITA', at('2026-11-30T01:44:59Z')).canStart, false);
  assert.equal(W.sessionStartState(session(), 'WITA', at('2026-11-30T01:45:00Z')).canStart, true);
  assert.equal(W.sessionStartState(session(), 'WIT', at('2026-11-30T00:45:00Z')).canStart, true);
  assert.equal(W.sessionStartState(session(), 'Asia/Jayapura', at('2026-11-30T00:44:59Z')).message, 'Bisa dimulai 30 Nov pukul 09.45 WIT');
  assert.equal(W.sessionStartState(session(), 'Asia/Makassar', at('2026-11-30T03:30:00Z')).reason, 'ended');
});

test('start window: day boundary opens on the previous calendar day', () => {
  const s = session({ start_time: '00:10', end_time: '01:00' });
  const state = W.sessionStartState(s, 'WIB', at('2026-11-29T16:54:59Z'));
  assert.equal(state.canStart, false);
  assert.equal(state.message, 'Bisa dimulai 29 Nov pukul 23.55 WIB');
  assert.equal(W.sessionStartState(s, 'WIB', at('2026-11-29T16:55:00Z')).canStart, true);
});

test('start window: incomplete schedule cannot start', () => {
  for (const bad of [
    { scheduled_at: null }, { start_time: null }, { end_time: null }, { start_time: '' },
    { start_time: 'abc' }, { end_time: '09:00:00' }, { scheduled_at: 'nope' },
  ]) {
    const st = W.sessionStartState(session(bad), 'WIB', at('2026-11-30T03:00:00Z'));
    assert.equal(st.canStart, false, JSON.stringify(bad));
    assert.equal(st.reason, 'incomplete');
    assert.equal(st.message, 'Jadwal belum lengkap');
  }
  assert.equal(W.sessionStartState(session(), 'Europe/Paris', at('2026-11-30T03:00:00Z')).reason, 'incomplete');
});

test('time range formatting with timezone', () => {
  assert.equal(W.formatSessionTimeRange(session(), 'WIB'), '10.00–11.30 WIB');
  assert.equal(W.formatSessionTimeRange(session({ start_time: '09:05:00', end_time: '17:00:00' }), 'Asia/Makassar'), '09.05–17.00 WITA');
  assert.equal(W.formatSessionTimeRange(session({ end_time: null }), 'WIB'), '');
});

const filters = load('src/lib/mentor-project-filters.ts');
const subs = [
  { student: 'Ani', studentEmail: 'a@x', task: 'P1', batch: 'B', package: 'complete', status: 'pending' },
  { student: 'Budi', studentEmail: 'b@x', task: 'P1', batch: 'B', package: 'complete', status: 'pending' },
  { student: 'Cici', studentEmail: 'c@x', task: 'P2', batch: 'B', package: 'complete', status: 'pending' },
  { student: 'Dedi', studentEmail: 'd@x', task: 'P1', batch: 'B', package: 'complete', status: 'graded' },
  { student: 'Eka', studentEmail: 'e@x', task: 'P1', batch: 'B', package: 'complete', status: 'graded' },
];

test('project counts follow package filter (empty list => zero counts)', () => {
  const r = filters.filterMentorSubmissions(subs, { query: '', packageFilter: 'expert', status: 'pending' });
  assert.deepEqual(r.items, []);
  assert.deepEqual(r.counts, { pending: 0, graded: 0, all: 0 });
});

test('project counts follow search and ignore only the status tab', () => {
  const r = filters.filterMentorSubmissions(subs, { query: 'ani', packageFilter: 'all', status: 'graded' });
  assert.deepEqual(r.counts, { pending: 1, graded: 0, all: 1 });
  assert.equal(r.items.length, 0);
  const all = filters.filterMentorSubmissions(subs, { query: '', packageFilter: 'complete', status: 'all' });
  assert.deepEqual(all.counts, { pending: 3, graded: 2, all: 5 });
  assert.equal(all.items.length, 5);
});

test('mentor name projection denies a non-enrolled user and returns names only', async () => {
  let adminCalls = 0;
  const admin = () => { adminCalls++; return { from: () => ({ select: () => ({ eq: async () => ({ data: [{ users: { full_name: 'Bu Sari', email: 'secret@x' } }, { users: [{ full_name: 'Pak Eko' }] }, { users: null }], error: null }) }) }) }; };
  const load2 = enrolled => load(`${D}/siswa/courses/actions.ts`, {
    '@/utils/supabase/admin': { createAdminClient: admin },
    '@/lib/enrollment-authority-actions': { getOwnedClassEnrollment: async () => ({ data: enrolled ? { batch_id: '11111111-1111-1111-1111-111111111111' } : null, error: null }) },
  });
  const denied = await load2(false).getBatchMentorNames('11111111-1111-1111-1111-111111111111');
  assert.deepEqual(denied, { data: [], error: 'Akses ditolak.' });
  assert.equal(adminCalls, 0);
  const ok = await load2(true).getBatchMentorNames('11111111-1111-1111-1111-111111111111');
  assert.deepEqual(ok, { data: ['Bu Sari', 'Pak Eko'], error: null });
  assert.equal(adminCalls, 1);
  const bad = await load2(true).getBatchMentorNames('not-a-uuid');
  assert.equal(bad.data.length, 0);
  assert.equal(adminCalls, 1);
});

const startAction = (state) => {
  const calls = { updates: [] };
  const row = { id: 's', batch_id: '11111111-1111-1111-1111-111111111111', status: 'not_started', scheduled_at: '2026-11-30T00:00:00.000Z', start_time: '10:00:00', end_time: '11:30:00', batches: { timezone: 'WIB' }, ...state.row };
  const admin = { from: table => {
    const q = { _t: table, select: () => q, eq: () => q, maybeSingle: async () => ({ data: row, error: null }),
      update: v => { calls.updates.push(v); return { eq: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 's' }], error: null }) }) }) } } };
    return q;
  } };
  const mod = load('src/lib/session-start.server.ts', {
    'server-only': {},
    '@/utils/supabase/admin': { createAdminClient: () => admin },
    '@/lib/mentor-authority.server': {
      requireStaff: async () => state.staff ?? { ok: true, staff: { userId: 'm', role: 'mentor' } },
      canStaffManageBatch: async () => state.assigned ?? true,
    },
    '@/lib/sensitive-read-auth.server': { isStrictUuid: v => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) },
    '@/lib/session-schedule-window': W,
  });
  return { mod, calls };
};
const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';

test('start action re-checks the window server-side', async () => {
  const early = startAction({ now: at('2026-11-30T02:00:00Z') });
  const r1 = await early.mod.startSessionCore(U1, U2, at('2026-11-30T02:00:00Z'));
  assert.equal(r1.ok, false);
  assert.match(r1.error, /Bisa dimulai 30 Nov pukul 09\.45 WIB/);
  assert.equal(early.calls.updates.length, 0);
  const inside = startAction({});
  const r2 = await inside.mod.startSessionCore(U1, U2, at('2026-11-30T03:00:00Z'));
  assert.equal(r2.ok, true);
  assert.equal(inside.calls.updates[0].status, 'ongoing');
  assert.ok(inside.calls.updates[0].started_at);
  const late = startAction({});
  assert.equal((await late.mod.startSessionCore(U1, U2, at('2026-11-30T05:00:00Z'))).error, 'Jadwal sesi sudah lewat');
  const unassigned = startAction({ assigned: false });
  assert.equal((await unassigned.mod.startSessionCore(U1, U2, at('2026-11-30T03:00:00Z'))).ok, false);
  assert.equal(unassigned.calls.updates.length, 0);
  const wrongBatch = startAction({ row: { batch_id: 'other' } });
  assert.equal((await wrongBatch.mod.startSessionCore(U1, U2, at('2026-11-30T03:00:00Z'))).ok, false);
  const incomplete = startAction({ row: { start_time: null } });
  assert.equal((await incomplete.mod.startSessionCore(U1, U2, at('2026-11-30T03:00:00Z'))).error, 'Jadwal belum lengkap');
  const admin = startAction({ staff: { ok: true, staff: { userId: 'a', role: 'admin' } } });
  assert.equal((await admin.mod.startSessionCore(U1, U2, at('2026-11-30T02:00:00Z'))).ok, true);
});

test('UI wiring (source checks)', () => {
  const courses = read(`${D}/siswa/courses/page.tsx`);
  assert.ok(!courses.includes('"Mentor Kelas"'));
  assert.match(courses, /getBatchMentorNames/);
  assert.match(courses, /formatSessionTimeRange/);
  const projects = read(`${D}/mentor/projects/projects-client.tsx`);
  assert.match(projects, /filterMentorSubmissions/);
  assert.match(projects, /flex-wrap/);
  const detail = read(`${D}/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx`);
  assert.match(detail, /startSession/);
  assert.match(detail, /sessionStartState/);
  assert.ok(!/updates\.status\s*=\s*'ongoing'|newStatus === 'ongoing'\) updates/.test(detail));
  assert.match(read(`${D}/mentor/batches/[batchId]/page.tsx`), /deriveBatchStatus/);
  assert.match(read(`${D}/mentor/batches/page.tsx`), /deriveBatchStatus/);
});
