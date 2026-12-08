const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const routePath = path.resolve(__dirname, '../src/app/api/admin/registration-forms/[formId]/responses/[responseId]/files/[fileId]/route.ts');
const listPath = path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/forms/[formId]/responses/response-list.tsx');
const actionsPath = path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/forms/[formId]/responses/actions.ts');
const uid = (n) => `a0000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const [form, otherForm, response, otherResponse, file, draft, pasFile, q1, q2, q3] = Array.from({ length: 10 }, (_, i) => uid(i));
const snapshot = { id: form, questions: [
  { id: q1, type: 'file', system_key: 'pas_foto' }, { id: q2, type: 'file', system_key: 'ijazah' },
  { id: q3, type: 'file', system_key: null }, { id: uid(20), type: 'short_text', system_key: 'full_name' }] };
const responseRow = { id: response, form_id: form, definition_snapshot: snapshot };
const fileRow = (id, question_id, mime_type, size_bytes = 10, storage_path = `${form}/${draft}/${id}`) =>
  ({ id, form_id: form, response_id: response, question_id, storage_path, mime_type, size_bytes });
const SECRET_URL = 'https://storage.example.test/signed?token=secret';

function load(filename, aliases) {
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const mod = new Module(filename, module);
  mod.require = (name) => Object.hasOwn(aliases, name) ? aliases[name] : require(name);
  mod._compile(compiled.outputText, filename);
  return mod.exports;
}

function fixture({ authorized = true, files = [fileRow(file, q2, 'application/pdf')], blob = new Blob(['%PDF-x']), downloadError = null } = {}) {
  const calls = [];
  const sessionTables = [];
  const tables = { registration_responses: [responseRow, { ...responseRow, id: otherResponse }], registration_response_files: files };
  const sessionClient = { from: (table) => {
    calls.push(table);
    sessionTables.push(table);
    let rows = tables[table];
    const builder = {
      select: () => builder,
      eq: (key, value) => { rows = rows.filter((row) => row[key] === value); return builder; },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    };
    return builder;
  } };
  const route = load(routePath, {
    '@/lib/sensitive-read-auth.server': {
      isStrictUuid: (s) => typeof s === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s),
      verifyAdminSensitiveRead: async () => {
        calls.push('auth');
        return authorized ? { ok: true, sessionClient, userId: uid(30), role: 'admin' } : { ok: false, status: 401 };
      },
    },
    '@/utils/supabase/admin': { createAdminClient: () => {
      calls.push('service');
      return { storage: { from: (bucket) => ({
        download: async (p) => { calls.push({ bucket, p }); return { data: downloadError ? null : blob, error: downloadError }; },
        createSignedUrl: async () => ({ data: { signedUrl: SECRET_URL } }),
      }) } };
    } },
  });
  const get = (f = form, r = response, i = file) => route.GET(new Request('https://app.test/x'),
    { params: Promise.resolve({ formId: f, responseId: r, fileId: i }) });
  return { get, calls, sessionTables };
}

test('non-Admin ditolak tanpa I/O data atau Storage', async () => {
  const { get, calls } = fixture({ authorized: false });
  assert.equal((await get()).status, 401);
  assert.deepEqual(calls, ['auth']);
});

test('UUID tidak valid dan kombinasi form/respons/berkas salah menghasilkan 404 tanpa Storage', async () => {
  const { get, calls } = fixture({ files: [fileRow(file, q2, 'application/pdf'), fileRow(pasFile, uid(99), 'image/png')] });
  for (const args of [[`${form}\n`], [otherForm], [form, otherResponse], [form, response, uid(77)],
    [form, response, pasFile], [form, response, 'x']]) assert.equal((await get(...args)).status, 404);
  assert.ok(!calls.includes('service'));
});

test('MIME di luar daftar, path tidak cocok, atau ukuran tercatat > 5 MiB menghasilkan 404', async () => {
  for (const row of [fileRow(file, q2, 'image/gif'), fileRow(file, q2, 'text/html'),
    fileRow(file, q2, 'application/pdf', 10, `${otherForm}/${draft}/${file}`),
    fileRow(file, q2, 'application/pdf', 10, `${form}/${draft}/${pasFile}`),
    fileRow(file, q2, 'application/pdf', 5 * 1024 * 1024 + 1)]) {
    const { get, calls } = fixture({ files: [row] });
    assert.equal((await get()).status, 404);
    assert.ok(!calls.includes('service'));
  }
});

test('hasil unduhan lebih besar dari size_bytes atau error Storage menghasilkan 503 generik', async () => {
  let r = await fixture({ files: [fileRow(file, q2, 'application/pdf', 3)] }).get();
  assert.equal(r.status, 503);
  r = await fixture({ downloadError: new Error(`gagal ${storagePathLeak()}`) }).get();
  assert.equal(r.status, 503);
  assert.doesNotMatch(await r.text(), /gagal|a0000000/);
});
const storagePathLeak = () => `${form}/${draft}/${file}`;

test('sukses mengirim isi dan semua header keamanan tanpa membocorkan URL Storage', async () => {
  const cases = [[file, q2, 'application/pdf', 'ijazah.pdf'], [pasFile, q1, 'image/png', 'pas-foto.png'], [uid(50), q3, 'image/jpeg', 'lampiran-3.jpg']];
  for (const [id, q, mime, name] of cases) {
    const { get, calls } = fixture({ files: [fileRow(id, q, mime)] });
    const r = await get(form, response, id);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '%PDF-x');
    assert.deepEqual(Object.fromEntries(r.headers), {
      'cache-control': 'private, no-store, max-age=0', 'content-type': mime,
      'content-disposition': `attachment; filename="${name}"`, 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox", 'referrer-policy': 'no-referrer' });
    assert.deepEqual(calls.at(-1), { bucket: 'registration-files', p: `${form}/${draft}/${id}` });
    assert.ok(![...r.headers.values()].some((v) => v.includes('token')));
  }
});

test('UUID huruf besar di path dinormalkan ke huruf kecil untuk semua pencarian', async () => {
  const { get } = fixture();
  assert.equal((await get(form.toUpperCase(), response.toUpperCase(), file.toUpperCase())).status, 200);
});

test('baris dibaca lewat session client; service client dipanggil sekali hanya untuk download Storage', async () => {
  const ok = fixture();
  assert.equal((await ok.get()).status, 200);
  assert.deepEqual(ok.sessionTables, ['registration_responses', 'registration_response_files']);
  assert.equal(ok.calls.filter((c) => c === 'service').length, 1);
  assert.deepEqual(ok.calls.slice(-2), ['service', { bucket: 'registration-files', p: `${form}/${draft}/${file}` }]);
  const bad = fixture();
  assert.equal((await bad.get(form, otherResponse)).status, 404);
  assert.equal((await bad.get(form, response, uid(77))).status, 404);
  assert.equal(bad.calls.filter((c) => c === 'service').length, 0);
});

test('UI menautkan lampiran ke route unduh dan action URL bertanda tangan dihapus', () => {
  const ui = fs.readFileSync(listPath, 'utf8');
  assert.match(ui, /\/api\/admin\/registration-forms\/\$\{formId\}\/responses\/\$\{detail\.id\}\/files\/\$\{field\.fileId\}/);
  assert.doesNotMatch(ui, /getResponseFileUrl/);
  assert.doesNotMatch(fs.readFileSync(actionsPath, 'utf8'), /getResponseFileUrl|createSignedUrl/);
});
