const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const routePath = path.resolve(__dirname, '../src/app/api/admin/participant-documents/[userId]/[kind]/route.ts');
const slidePath = path.resolve(__dirname, '../src/components/admin/StudentDetailSlideover.tsx');
const U = 'a0000000-0000-4000-8000-000000000001';
const F = 'b0000000-0000-4000-8000-000000000002';
const isStrictUuid = (s) => typeof s === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

function load(filename, aliases) {
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const mod = new Module(filename, module);
  mod.require = (name) => Object.hasOwn(aliases, name) ? aliases[name] : require(name);
  mod._compile(compiled.outputText, filename);
  return mod.exports;
}

const row = (o = {}) => ({ user_id: U, kind: 'ijazah', storage_path: `${U}/ijazah-${F}.pdf`, mime_type: 'application/pdf', size_bytes: 10, ...o });

function fixture({ authorized = true, status = 401, rows = [row()], blob = new Blob(['%PDF-x']), downloadError = null } = {}) {
  const calls = [];
  const sessionClient = { from: (table) => {
    calls.push(table);
    let r = rows;
    const b = { select: () => b, eq: (k, v) => { r = r.filter((x) => x[k] === v); return b; },
      maybeSingle: async () => ({ data: r[0] ?? null, error: null }) };
    return b;
  } };
  const route = load(routePath, {
    '@/lib/sensitive-read-auth.server': { isStrictUuid, verifyAdminSensitiveRead: async () => {
      calls.push('auth');
      return authorized ? { ok: true, sessionClient, userId: 'x', role: 'admin' } : { ok: false, status };
    } },
    '@/utils/supabase/admin': { createAdminClient: () => { calls.push('service');
      return { storage: { from: (bucket) => ({ download: async (p) => { calls.push({ bucket, p }); return { data: downloadError ? null : blob, error: downloadError }; } }) } };
    } },
  });
  const get = (userId = U, kind = 'ijazah') => route.GET(new Request('https://app.test/x'), { params: Promise.resolve({ userId, kind }) });
  return { get, calls };
}

test('non-Admin ditolak tanpa DB/Storage', async () => {
  for (const status of [401, 403]) {
    const { get, calls } = fixture({ authorized: false, status });
    assert.equal((await get()).status, status);
    assert.deepEqual(calls, ['auth']);
  }
});

test('uuid atau kind tidak valid -> 404', async () => {
  for (const [u, k] of [['bad', 'ijazah'], [U, 'ktp']]) {
    const { get, calls } = fixture();
    assert.equal((await get(u, k)).status, 404);
    assert.deepEqual(calls, ['auth']);
  }
});

test('baris tidak ada -> 404', async () => {
  const { get, calls } = fixture({ rows: [] });
  assert.equal((await get()).status, 404);
  assert.ok(!calls.includes('service'));
});

test('path tidak cocok user/kind/ext -> 404', async () => {
  for (const storage_path of [`${F}/ijazah-${F}.pdf`, `${U}/pas_foto-${F}.pdf`, `${U}/ijazah-${F}.png`, `${U}/ijazah-x.pdf`, `${U}/../ijazah-${F}.pdf`]) {
    const { get, calls } = fixture({ rows: [row({ storage_path })] });
    assert.equal((await get()).status, 404, storage_path);
    assert.ok(!calls.includes('service'));
  }
});

test('mime tidak cocok kind -> 404', async () => {
  const { get } = fixture({ rows: [row({ kind: 'pas_foto', storage_path: `${U}/pas_foto-${F}.pdf`, mime_type: 'application/pdf' })] });
  assert.equal((await get(U, 'pas_foto')).status, 404);
  const g = fixture({ rows: [row({ mime_type: 'image/gif' })] });
  assert.equal((await g.get()).status, 404);
});

test('ukuran melebihi batas -> 404', async () => {
  const a = fixture({ rows: [row({ size_bytes: 5 * 1024 * 1024 + 1 })] });
  assert.equal((await a.get()).status, 404);
  const b = fixture({ rows: [row({ kind: 'pas_foto', storage_path: `${U}/pas_foto-${F}.jpg`, mime_type: 'image/jpeg', size_bytes: 2 * 1024 * 1024 + 1 })] });
  assert.equal((await b.get(U, 'pas_foto')).status, 404);
});

test('blob lebih besar dari size_bytes -> 503', async () => {
  const { get } = fixture({ blob: new Blob(['%PDF-xxxxxxxxxxxxxxxx']) });
  assert.equal((await get()).status, 503);
});

test('gagal unduh -> 503 tanpa detail', async () => {
  const { get } = fixture({ downloadError: new Error('secret-path') });
  const res = await get();
  assert.equal(res.status, 503);
  assert.ok(!(await res.text()).includes('secret'));
});

test('sukses gambar: inline + CSP gambar', async () => {
  const { get, calls } = fixture({ rows: [row({ kind: 'pas_foto', storage_path: `${U}/pas_foto-${F}.png`, mime_type: 'image/png' })], blob: new Blob(['png']) });
  const res = await get(U, 'pas_foto');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal(res.headers.get('content-disposition'), 'inline; filename="pas-foto.png"');
  assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; img-src 'self'; sandbox");
  assert.equal(res.headers.get('cache-control'), 'private, no-store, max-age=0');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.deepEqual(calls.at(-1), { bucket: 'participant-documents', p: `${U}/pas_foto-${F}.png` });
});

test('sukses pdf: attachment + CSP', async () => {
  const res = await fixture().get();
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="ijazah.pdf"');
  assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('slideover: tautan Lihat hanya untuk dokumen terunggah', () => {
  const { renderToStaticMarkup } = require('react-dom/server');
  const React = require('react');
  const { StudentDetailSlideover } = load(slidePath, {
    'lucide-react': new Proxy({}, { get: () => () => null }),
    '@/components/ui/button': { Button: (p) => React.createElement('button', null, p.children) },
  });
  const html = renderToStaticMarkup(React.createElement(StudentDetailSlideover, {
    isOpen: true, onClose() {}, onManagePortfolio() {}, onResendEmail() {}, isResending: false,
    student: { id: '1', userId: U, name: 'A', email: 'a@x.test', phone: '', batch: 'B', status: 'Aktif', joinedAt: '2026-01-01' },
    documents: { pas_foto: '2026-01-01T00:00:00Z' },
  }));
  assert.match(html, new RegExp(`href="/api/admin/participant-documents/${U}/pas_foto"`));
  assert.match(html, /aria-label="Lihat Pas Foto"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.ok(!html.includes('/ijazah"'));
});
