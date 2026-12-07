'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');

const REPORTS = 'src/app/(lms)/(dashboard)/admin/reports';
const ACTIONS = REPORTS + '/attendance/actions.ts';
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RPC = 'admin_average_attendance_v1';
const rpcOk = data => ({ status: 200, data, error: null });
const noContent = { ...rpcOk(null), status: 204 };
const missingRpc = { status: 404, data: null, error: { code: 'PGRST202', message: 'Internal details' } };
const transportError = () => { throw new Error('Internal connection details'); };

function load({ role = 'admin', rpcResult, stubs = {} } = {}) {
  const rpcCalls = [];
  const session = {
    auth: { getUser: async () => role === null
      ? { data: { user: null }, error: { message: 'no session' } }
      : { data: { user: { id: USER_ID } }, error: null } },
    from: table => {
      assert.equal(table, 'users');
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: USER_ID, role }, error: null }) }) }) };
    },
    rpc: async (...args) => {
      rpcCalls.push(args);
      return typeof rpcResult === 'function' ? rpcResult() : rpcResult;
    },
  };
  const imports = {
    'server-only': {},
    '@/utils/supabase/server': { createClient: async () => session },
    '@/utils/supabase/admin': { createAdminClient: () => assert.fail('Service role tidak boleh dipakai') },
    ...stubs,
  };
  const cache = new Map();
  function requireTs(file) {
    if (cache.has(file)) return cache.get(file);
    const m = { exports: {} };
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    new Function('require', 'module', 'exports', outputText)(key => {
      if (Object.hasOwn(imports, key)) return imports[key];
      if (key.startsWith('@/')) return requireTs('src/' + key.slice(2) + '.ts');
      if (key.startsWith('.')) return requireTs(path.join(path.dirname(file), key + '.ts'));
      return require(key);
    }, m, m.exports);
    cache.set(file, m.exports);
    return m.exports;
  }
  return { requireTs, rpcCalls };
}

test('ringkasan menolak sesi kosong, siswa, dan mentor sebelum RPC', async () => {
  for (const role of [null, 'siswa', 'mentor']) {
    const { requireTs, rpcCalls } = load({ role });
    const { getAverageAttendance } = requireTs(ACTIONS);
    assert.equal(typeof getAverageAttendance, 'function', 'action ringkasan harus tersedia');
    const result = await getAverageAttendance();
    assert.equal(result.data, null);
    assert.match(result.error, /Akses ditolak/);
    assert.deepEqual(rpcCalls, []);
  }
});

test('ringkasan menerima angka bulat 0–100 dan null dari HTTP 200 RPC sesi admin tanpa argumen', async () => {
  for (const data of [0, 67, 100, null]) {
    const { requireTs, rpcCalls } = load({ rpcResult: rpcOk(data) });
    const { getAverageAttendance } = requireTs(ACTIONS);
    assert.equal(typeof getAverageAttendance, 'function', 'action ringkasan harus tersedia');
    assert.deepEqual(await getAverageAttendance(), { data, error: null });
    assert.deepEqual(rpcCalls, [[RPC]]);
  }
});

test('ringkasan gagal tertutup saat RPC tidak terpasang, transport gagal, atau respons rusak', async () => {
  for (const rpcResult of [missingRpc, transportError, { ...missingRpc, status: 200, data: 72 },
    null, undefined, { status: 200, data: null }, { status: 200, error: null }, { ...rpcOk(1), error: false },
    ...['67', -1, 101, 2.5, NaN, Infinity, [], {}, false].map(rpcOk)]) {
    const { requireTs, rpcCalls } = load({ rpcResult });
    const { getAverageAttendance } = requireTs(ACTIONS);
    assert.equal(typeof getAverageAttendance, 'function', 'action ringkasan harus tersedia');
    const result = await getAverageAttendance();
    assert.equal(result.data, null);
    assert.equal(result.error, 'Rata-rata kehadiran belum dapat dimuat.');
    assert.deepEqual(rpcCalls, [[RPC]]);
  }
});

for (const [statusLabel, rpcResult] of [
  ['204 tanpa isi (termasuk 404 kosong yang dipetakan SDK)', noContent],
  ['status hilang', { data: null, error: null }],
  ['status string', { ...rpcOk(null), status: '200' }],
  ['status null', { ...rpcOk(null), status: null }],
  ['status 201 meski ada angka', { ...rpcOk(57), status: 201 }],
]) {
  test(`ringkasan menolak ${statusLabel}`, async () => {
    const { requireTs, rpcCalls } = load({ rpcResult });
    const { getAverageAttendance } = requireTs(ACTIONS);
    assert.deepEqual(await getAverageAttendance(), { data: null, error: 'Rata-rata kehadiran belum dapat dimuat.' });
    assert.deepEqual(rpcCalls, [[RPC]]);
  });
}

async function renderReports(rpcResult) {
  // Tangkap effect mount halaman dan render ulang setelah pembacaan tiruan tuntas.
  const state = [];
  const effects = [];
  const selects = [];
  let hook = 0;
  const query = {
    from: table => ({ select: columns => {
      selects.push([table, columns]);
      const result = Promise.resolve({ count: 1, data: table === 'enrollments' ? [{ attendance_percentage: null }] : [] });
      return Object.assign(result, { eq: () => result, order: () => result });
    } }),
  };
  const { requireTs, rpcCalls } = load({ rpcResult, stubs: {
    react: {
      useState(initial) {
        const index = hook++;
        if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
        return [state[index], value => { state[index] = value; }];
      },
      useEffect: effect => effects.push(effect),
    },
    '@/utils/supabase/client': { createClient: () => query },
    '@/components/ui/button': { Button: 'button' },
    '@/lib/admin-certificate-date': {},
    '@/lib/grade-report': {},
    '../grades/actions': {},
    xlsx: {},
  } });
  const Page = requireTs(REPORTS + '/page.tsx').default;
  Page();
  for (const effect of effects) effect();
  await new Promise(resolve => setImmediate(resolve));
  hook = 0;
  const markup = renderToStaticMarkup(Page());
  const cardValue = markup.match(/>Rata-rata Kehadiran<\/p><p[^>]*>(.*?)<\/p>/)?.[1];
  return { cardValue, rpcCalls, selects };
}

test('kartu global memakai scalar RPC dan membedakan 0%, kosong, serta gagal', async () => {
  for (const [rpcResult, expected] of [
    [rpcOk(57), '57%'],
    [rpcOk(0), '0%'],
    [rpcOk(null), 'Belum ada data'],
    [noContent, 'Tidak tersedia'],
    [{ data: null, error: null }, 'Tidak tersedia'],
    [{ ...rpcOk(0), status: '200' }, 'Tidak tersedia'],
    [missingRpc, 'Tidak tersedia'],
    [transportError, 'Tidak tersedia'],
    [rpcOk('57'), 'Tidak tersedia'],
  ]) {
    const { cardValue, rpcCalls, selects } = await renderReports(rpcResult);
    assert.equal(cardValue?.replace(/<[^>]+>/g, ''), expected);
    assert.deepEqual(rpcCalls, [[RPC]]);
    assert.equal(selects.some(([, columns]) => columns === 'attendance_percentage'), false);
  }
});

test('rekap memakai nilai tersimpan pada rentang 0–100, selain itu memakai hitungan', () => {
  const { requireTs } = load();
  const { summarizeAttendance } = requireTs('src/lib/attendance-recap.ts');
  const sessions = [{ id: 'held', status: 'completed' }];
  const attendance = [{ session_id: 'held', user_id: USER_ID }];
  for (const [attendance_percentage, stored, displayed] of [
    [-0.01, null, 100], ['100.01', null, 100], [101, null, 100],
    [0, 0, 0], ['0.00', 0, 0], [100, 100, 100], ['42.25', 42.25, 42.25],
    [null, null, 100], [' ', null, 100], ['NaN', null, 100],
  ]) {
    const enrollment = { id: 'enrollment', user_id: USER_ID, status: 'aktif', attendance_percentage };
    const { students: [student] } = summarizeAttendance(sessions, [enrollment], attendance);
    assert.deepEqual([student.storedPercentage, student.percentage], [stored, displayed], String(attendance_percentage));
  }
});
