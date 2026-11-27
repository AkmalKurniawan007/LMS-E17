'use strict';
// Fase 2 langkah 4: agregasi nilai akhir + aturan kelulusan (RPC), penerbitan sertifikat PDF ber-QR
// di server, pencabutan lewat Server Action, dan halaman verifikasi. Migrasi: 20261126130000.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B1 = 'd1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1';
const E1 = 'e1e1e1e1-e1e1-4e1e-8e1e-e1e1e1e1e1e1';
const E2 = 'e2e2e2e2-e2e2-4e2e-8e2e-e2e2e2e2e2e2';
const C1 = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
const C2 = 'c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2';
const SUPABASE_URL = 'https://proj.supabase.co';
const TEMPLATE_URL = `${SUPABASE_URL}/storage/v1/object/public/certificate-templates/template_${B1}_1.jpg`;
// JPEG 1x1 piksel (cukup untuk jsPDF membaca ukuran gambar).
const JPEG_1PX = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
  'base64'
);

const read = (rel) => fs.readFileSync(path.resolve(rel), 'utf8');

function makeDb(rows, log) {
  return {
    from(table) {
      const filters = [];
      const q = {
        select: () => q, order: () => q, limit: () => q,
        eq: (k, v) => { filters.push([k, v]); return q; },
        maybeSingle: async () => { log.push({ table, filters: [...filters] }); return { data: match()[0] || null, error: null }; },
        then: (a, b) => { log.push({ table, filters: [...filters] }); return Promise.resolve({ data: match(), error: null }).then(a, b); },
      };
      const match = () => (rows[table] || []).filter((r) => filters.every(([k, v]) => r[k] === v));
      return q;
    },
  };
}

function load(file, opts = {}) {
  const { authOk = true, rows = {}, rpc = async () => ({ data: null, error: null }), storage = {} } = opts;
  const rpcCalls = [];
  const sessionLog = [];
  const adminLog = [];
  const storageCalls = [];
  const session = Object.assign(makeDb(rows, sessionLog), {
    rpc: async (name, params) => { rpcCalls.push({ name, params }); return rpc(name, params); },
  });
  const objects = storage.objects || new Set();
  const admin = Object.assign(makeDb(rows, adminLog), {
    storage: {
      from(bucket) {
        return {
          download: async (p) => {
            storageCalls.push({ op: 'download', bucket, path: p });
            if (storage.templateMissing) return { data: null, error: { message: 'not found' } };
            return { data: { arrayBuffer: async () => JPEG_1PX.buffer.slice(JPEG_1PX.byteOffset, JPEG_1PX.byteOffset + JPEG_1PX.length) }, error: null };
          },
          list: async (folder, o) => {
            storageCalls.push({ op: 'list', bucket, folder, search: o && o.search });
            return { data: [...objects].filter((p) => p.startsWith(folder + '/')).map((p) => ({ name: p.slice(folder.length + 1) })), error: null };
          },
          upload: async (p, body, o) => {
            storageCalls.push({ op: 'upload', bucket, path: p, size: body.length, head: Buffer.from(body.slice(0, 5)).toString(), options: o, body });
            if (storage.uploadFails) return { data: null, error: { message: 'boom' } };
            objects.add(p);
            return { data: { path: p }, error: null };
          },
        };
      },
    },
  });
  let authCalls = 0;
  const stubs = {
    'server-only': {},
    'next/headers': { headers: async () => new Map([['host', 'lms.example.test'], ['x-forwarded-proto', 'https']]) },
    '@/utils/supabase/server': { createClient: async () => session },
    '@/utils/supabase/admin': { createAdminClient: () => admin },
    '@/lib/sensitive-read-auth.server': {
      isStrictUuid: (v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v),
      verifyAdminSensitiveRead: async () => {
        authCalls += 1;
        return authOk ? { ok: true, sessionClient: session, userId: ADMIN, role: 'admin' } : { ok: false, error: 'Forbidden', status: 403 };
      },
    },
    jspdf: require('jspdf'),
    qrcode: require('qrcode'),
  };
  const cache = {};
  function requireTs(rel) {
    if (cache[rel]) return cache[rel].exports;
    const src = ts.transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    const m = { exports: {} };
    cache[rel] = m;
    new Function('require', 'module', 'exports', src)((k) => {
      if (stubs[k]) return stubs[k];
      if (k.startsWith('@/')) return requireTs('src/' + k.slice(2) + '.ts');
      throw Error('unexpected import ' + k);
    }, m, m.exports);
    return m.exports;
  }
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevSite = process.env.NEXT_PUBLIC_SITE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL;
  if ('siteUrl' in opts) process.env.NEXT_PUBLIC_SITE_URL = opts.siteUrl; else delete process.env.NEXT_PUBLIC_SITE_URL;
  const mod = requireTs(file);
  return {
    mod, rpcCalls, sessionLog, adminLog, storageCalls, objects,
    get authCalls() { return authCalls; },
    restore() { process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl; if (prevSite === undefined) delete process.env.NEXT_PUBLIC_SITE_URL; else process.env.NEXT_PUBLIC_SITE_URL = prevSite; },
  };
}

const GRADE_REPORT = 'src/lib/grade-report.ts';
const GRADE_ACTIONS = 'src/app/(lms)/(dashboard)/admin/grades/actions.ts';
const CERT_ACTIONS = 'src/app/(lms)/(dashboard)/admin/certificates/actions.ts';
const CERT_PDF = 'src/lib/certificate-pdf.server.ts';

const RAW_REPORT = {
  batch: { id: B1, name: 'Batch 2', program_name: 'UI/UX', quiz_weight: 40, task_weight: 60 },
  settings: { passing_grade: 70, min_attendance: 80, weight_attendance: 10, weight_task_quiz: 40, weight_project: 50 },
  rows: [
    { enrollment_id: E2, user_id: 'u2', full_name: 'Budi', email: 'b@x', status: 'aktif', quiz_score: 30, task_score: '35.00', project_score: 50, task_quiz_score: 33, attendance_percentage: 75, final_grade: 45.7, eligible: false, certificate_number: null, certificate_status: null },
    { enrollment_id: E1, user_id: 'u1', full_name: 'Ayu', email: 'a@x', status: 'lulus', quiz_score: 80, task_score: 80, project_score: 90, task_quiz_score: 80, attendance_percentage: 100, final_grade: 87, eligible: true, certificate_number: 'E17/UIUX/BATCH-02/XI/2026/0001', certificate_status: 'valid' },
    { enrollment_id: 'e3', user_id: 'u3', full_name: 'Citra', email: 'c@x', status: 'aktif', quiz_score: null, task_score: null, project_score: null, task_quiz_score: null, attendance_percentage: null, final_grade: null, eligible: 'true' },
  ],
};

// ---------- rekap nilai ----------
test('rekap nilai: normalisasi jsonb RPC, null tetap null, eligible hanya boolean true', () => {
  const { mod } = load(GRADE_REPORT);
  const r = mod.normalizeBatchGradeReport(RAW_REPORT);
  assert.equal(r.batch.quizWeight, 40);
  assert.equal(r.settings.minAttendance, 80);
  const budi = r.rows.find((x) => x.name === 'Budi');
  assert.equal(budi.task, 35);
  assert.equal(budi.finalGrade, 45.7);
  const citra = r.rows.find((x) => x.name === 'Citra');
  assert.equal(citra.finalGrade, null);
  assert.equal(citra.eligible, false);
  assert.equal(mod.normalizeBatchGradeReport({ rows: [] }), null);
  assert.deepEqual(mod.rankGradeRows(r.rows).map((x) => x.name), ['Ayu', 'Budi', 'Citra']);
  assert.equal(mod.graduationLabel({ status: 'aktif', eligible: true }), 'Aktif (memenuhi syarat lulus)');
  assert.equal(mod.graduationLabel({ status: 'tidak_lulus', eligible: false }), 'Tidak Lulus');
});

test('rekap nilai: baris Excel memakai nilai & status nyata, bukan N/A atau ambang 70 di klien', () => {
  const { mod } = load(GRADE_REPORT);
  const sheet = mod.gradeReportToSheetRows(mod.normalizeBatchGradeReport(RAW_REPORT));
  assert.equal(sheet[0]['Nama Siswa'], 'Ayu');
  assert.equal(sheet[0]['Proyek Akhir (50%)'], 90);
  assert.equal(sheet[0]['Nilai Akhir (min 70)'], 87);
  assert.equal(sheet[0]['Kehadiran % (10%, min 80)'], 100);
  assert.equal(sheet[0]['Status Kelulusan'], 'LULUS');
  assert.equal(sheet[0]['No. Sertifikat'], 'E17/UIUX/BATCH-02/XI/2026/0001');
  assert.equal(sheet[1]['Memenuhi Syarat Lulus'], 'TIDAK');
  assert.equal(sheet[2]['Nilai Akhir (min 70)'], '-');
  assert.ok(!JSON.stringify(sheet).includes('N/A'));
});

test('aksi nilai: bukan admin ditolak tanpa memanggil RPC; id batch harus UUID', async () => {
  const h = load(GRADE_ACTIONS, { authOk: false });
  assert.equal((await h.mod.getBatchGradeReport(B1)).error, 'Akses ditolak: rekap nilai hanya untuk admin.');
  assert.equal((await h.mod.finalizeBatchGraduation(B1, true)).data, null);
  assert.equal(h.rpcCalls.length, 0);
  const h2 = load(GRADE_ACTIONS);
  assert.equal((await h2.mod.getBatchGradeReport("x' or 1=1")).error, 'Batch tidak valid.');
  assert.equal(h2.authCalls, 0);
});

test('aksi nilai: admin membaca rekap & menetapkan kelulusan lewat RPC database', async () => {
  const h = load(GRADE_ACTIONS, {
    rpc: async (name) => name === 'admin_batch_grade_report'
      ? { data: RAW_REPORT, error: null }
      : { data: { passed: 2, failed: 3, unchanged: 0 }, error: null },
  });
  const rep = await h.mod.getBatchGradeReport(B1);
  assert.equal(rep.error, null);
  assert.equal(rep.data.rows.length, 3);
  const fin = await h.mod.finalizeBatchGraduation(B1, true);
  assert.deepEqual(fin, { data: { passed: 2, failed: 3, unchanged: 0 }, error: null });
  assert.deepEqual(h.rpcCalls, [
    { name: 'admin_batch_grade_report', params: { p_batch_id: B1 } },
    { name: 'admin_finalize_batch_graduation', params: { p_batch_id: B1, p_mark_failed: true } },
  ]);
});

test('aksi nilai: pesan aturan dari database diteruskan, galat lain disamarkan', async () => {
  const h = load(GRADE_ACTIONS, {
    rpc: async (name) => name === 'admin_batch_grade_report'
      ? { data: null, error: { code: '42501', message: 'Hanya admin yang dapat melihat rekap nilai' } }
      : { data: null, error: { code: 'XX000', message: 'internal detail rahasia' } },
  });
  assert.equal((await h.mod.getBatchGradeReport(B1)).error, 'Hanya admin yang dapat melihat rekap nilai');
  assert.equal((await h.mod.finalizeBatchGraduation(B1, false)).error, 'Penetapan kelulusan gagal.');
});

// ---------- PDF & template ----------
test('PDF sertifikat: dibuat di server, memuat nomor dan URL verifikasi di QR', async () => {
  const h = load(CERT_PDF);
  const pdf = await h.mod.renderCertificatePdf({
    studentName: 'Ayu Lestari', certificateNumber: 'E17/UIUX/BATCH-02/XI/2026/0001',
    verifyUrl: 'https://lms.example.test/verify/abc', templateJpeg: new Uint8Array(JPEG_1PX),
  });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-'));
  assert.match(text, /No: E17\/UIUX\/BATCH-02\/XI\/2026\/0001/);
  assert.match(text, /Ayu Lestari/);
  assert.equal(h.mod.certificateVerifyUrl('https://x.test/', 'k/1'), 'https://x.test/verify/k%2F1');
});

test('template: hanya URL publik bucket certificate-templates di proyek Supabase yang sama', () => {
  const { mod } = load(CERT_PDF);
  assert.equal(mod.certificateTemplatePath(TEMPLATE_URL, SUPABASE_URL), `template_${B1}_1.jpg`);
  assert.equal(mod.certificateTemplatePath('https://evil.test/storage/v1/object/public/certificate-templates/a.jpg', SUPABASE_URL), null);
  assert.equal(mod.certificateTemplatePath(`${SUPABASE_URL}/storage/v1/object/public/certificates/a.pdf`, SUPABASE_URL), null);
  assert.equal(mod.certificateTemplatePath(`${SUPABASE_URL}/storage/v1/object/public/certificate-templates/..%2Fx.jpg`, SUPABASE_URL), null);
  assert.equal(mod.certificateTemplatePath('http://169.254.169.254/latest', SUPABASE_URL), null);
  assert.equal(mod.certificateTemplatePath(null, SUPABASE_URL), null);
});

// ---------- penerbitan ----------
function issueRows(extra = {}) {
  return {
    batches: [{ id: B1, certificate_template_url: TEMPLATE_URL, ...extra }],
    enrollments: [
      { id: E1, batch_id: B1, status: 'lulus' },
      { id: E2, batch_id: B1, status: 'lulus' },
      { id: 'e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3', batch_id: B1, status: 'aktif' },
    ],
  };
}
const certFor = (enrollmentId, over = {}) => {
  const id = enrollmentId === E1 ? C1 : C2;
  return {
    created: true, certificate_id: id, certificate_number: `E17/UIUX/BATCH-02/XI/2026/000${enrollmentId === E1 ? 1 : 2}`,
    verification_code: `${id.slice(0, 8)}-0000-4000-8000-000000000000`, pdf_path: `${B1}/${id}.pdf`, status: 'valid',
    student_name: enrollmentId === E1 ? 'Ayu' : 'Budi', ...over,
  };
};

test('terbit: bukan admin ditolak sebelum menyentuh DB/storage', async () => {
  const h = load(CERT_ACTIONS, { authOk: false, rows: issueRows() });
  const r = await h.mod.issueBatchCertificates(B1);
  assert.equal(r.error, 'Akses ditolak: hanya admin yang dapat mengelola sertifikat.');
  assert.equal(h.rpcCalls.length + h.storageCalls.length + h.adminLog.length, 0);
});

test('terbit: hanya peserta lulus, nomor dari RPC, PDF ke bucket privat certificates', async () => {
  const h = load(CERT_ACTIONS, {
    rows: issueRows(), siteUrl: 'https://e17.example.test',
    rpc: async (name, p) => ({ data: certFor(p.p_enrollment_id), error: null }),
  });
  const r = await h.mod.issueBatchCertificates(B1);
  assert.deepEqual({ ok: r.ok, issued: r.issued, failed: r.failed }, { ok: true, issued: 2, failed: [] });
  const enrollQuery = h.adminLog.find((l) => l.table === 'enrollments');
  assert.deepEqual(enrollQuery.filters, [['batch_id', B1], ['status', 'lulus']]);
  assert.deepEqual(h.rpcCalls.map((c) => [c.name, c.params.p_enrollment_id]), [
    ['admin_issue_certificate', E1], ['admin_issue_certificate', E2],
  ]);
  const uploads = h.storageCalls.filter((c) => c.op === 'upload');
  assert.deepEqual(uploads.map((u) => [u.bucket, u.path, u.options.contentType, u.options.upsert, u.head]), [
    ['certificates', `${B1}/${C1}.pdf`, 'application/pdf', false, '%PDF-'],
    ['certificates', `${B1}/${C2}.pdf`, 'application/pdf', false, '%PDF-'],
  ]);
  assert.match(Buffer.from(uploads[0].body).toString('latin1'), /E17\/UIUX\/BATCH-02\/XI\/2026\/0001/);
  assert.deepEqual(h.storageCalls.find((c) => c.op === 'download'), { op: 'download', bucket: 'certificate-templates', path: `template_${B1}_1.jpg` });
  h.restore();
});

test('terbit ulang: tidak menggandakan; PDF hilang dibuat ulang; yang dicabut dilewati', async () => {
  const objects = new Set([`${B1}/${C1}.pdf`]);
  const h = load(CERT_ACTIONS, {
    rows: issueRows(), storage: { objects },
    rpc: async (name, p) => ({ data: certFor(p.p_enrollment_id, { created: false }), error: null }),
  });
  const r = await h.mod.issueBatchCertificates(B1);
  assert.deepEqual({ issued: r.issued, repaired: r.repaired, skipped: r.skipped }, { issued: 0, repaired: 1, skipped: 1 });
  const uploads = h.storageCalls.filter((c) => c.op === 'upload');
  assert.deepEqual(uploads.map((u) => [u.path, u.options.upsert]), [[`${B1}/${C2}.pdf`, true]]);

  const h2 = load(CERT_ACTIONS, {
    rows: issueRows(),
    rpc: async (name, p) => ({ data: certFor(p.p_enrollment_id, { created: false, status: 'revoked' }), error: null }),
  });
  const r2 = await h2.mod.issueBatchCertificates(B1);
  assert.equal(r2.skipped, 2);
  assert.equal(h2.storageCalls.filter((c) => c.op === 'upload').length, 0);
});

test('terbit: tanpa template / template asing ditolak; unggah gagal dilaporkan per peserta', async () => {
  const h = load(CERT_ACTIONS, { rows: issueRows({ certificate_template_url: null }) });
  assert.equal((await h.mod.issueBatchCertificates(B1)).error, 'Unggah template sertifikat (JPG) untuk batch ini terlebih dahulu.');
  const h2 = load(CERT_ACTIONS, { rows: issueRows({ certificate_template_url: 'https://evil.test/storage/v1/object/public/certificate-templates/a.jpg' }) });
  assert.equal((await h2.mod.issueBatchCertificates(B1)).error, 'Unggah template sertifikat (JPG) untuk batch ini terlebih dahulu.');
  assert.equal(h2.rpcCalls.length, 0);

  const h3 = load(CERT_ACTIONS, {
    rows: issueRows(), storage: { uploadFails: true },
    rpc: async (name, p) => p.p_enrollment_id === E1
      ? { data: certFor(E1), error: null }
      : { data: null, error: { code: '23514', message: 'Sertifikat hanya untuk peserta berstatus lulus (status sekarang: aktif)' } },
  });
  const r3 = await h3.mod.issueBatchCertificates(B1);
  assert.equal(r3.ok, false);
  assert.equal(r3.issued, 0);
  assert.equal(r3.failed.length, 2);
  assert.match(r3.failed[0].reason, /PDF gagal dibuat\/diunggah/);
  assert.equal(r3.failed[1].reason, 'Sertifikat hanya untuk peserta berstatus lulus (status sekarang: aktif)');
});

test('terbit: tanpa NEXT_PUBLIC_SITE_URL tetap jalan (origin dari header permintaan)', async () => {
  const h = load(CERT_ACTIONS, { rows: { ...issueRows(), enrollments: [{ id: E1, batch_id: B1, status: 'lulus' }] }, rpc: async () => ({ data: certFor(E1), error: null }) });
  await h.mod.issueBatchCertificates(B1);
  const body = Buffer.from(h.storageCalls.find((c) => c.op === 'upload').body).toString('latin1');
  assert.match(body, /%PDF-/);
  h.restore();
});

// ---------- pencabutan ----------
test('cabut: alasan wajib, bukan admin ditolak, admin lewat RPC admin_revoke_certificate', async () => {
  const h = load(CERT_ACTIONS);
  assert.equal((await h.mod.revokeCertificate(C1, '  ')).error, 'Alasan pencabutan wajib diisi (3-500 karakter).');
  assert.equal((await h.mod.revokeCertificate('bukan-uuid', 'alasan')).error, 'Sertifikat tidak valid.');
  assert.equal(h.authCalls, 0);
  const denied = load(CERT_ACTIONS, { authOk: false });
  assert.equal((await denied.mod.revokeCertificate(C1, 'Data keliru')).ok, false);
  assert.equal(denied.rpcCalls.length, 0);
  const ok = load(CERT_ACTIONS);
  assert.deepEqual(await ok.mod.revokeCertificate(C1, '  Data keliru  '), { ok: true, error: null });
  assert.deepEqual(ok.rpcCalls, [{ name: 'admin_revoke_certificate', params: { p_certificate_id: C1, p_reason: 'Data keliru' } }]);
  const twice = load(CERT_ACTIONS, { rpc: async () => ({ data: null, error: { code: '23514', message: 'Sertifikat sudah berstatus revoked' } }) });
  assert.equal((await twice.mod.revokeCertificate(C1, 'lagi lagi')).error, 'Sertifikat sudah berstatus revoked');
});

// ---------- halaman ----------
test('halaman: tidak ada lagi tulis sertifikat dari browser, Math.random, atau nilai 0 palsu', () => {
  const manager = read('src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx');
  assert.match(manager, /students\.filter\(s => s\.status === 'lulus'\)/);
  assert.doesNotMatch(manager, /s\.status === 'aktif'/);
  assert.doesNotMatch(manager, /Math\.random|jspdf|uuidv4|\.insert\(/i);
  assert.match(manager, /issueBatchCertificates\(batchId\)/);

  const certPage = read('src/app/(lms)/(dashboard)/admin/certificates/page.tsx');
  assert.doesNotMatch(certPage, /\.update\(\{ status: 'revoked'/);
  assert.match(certPage, /revokeCertificate\(selectedCert\.id, revokeReason\)/);

  const grades = read('src/app/(lms)/(dashboard)/admin/grades/page.tsx');
  assert.doesNotMatch(grades, /finalProject: 0|Belum ada tabel detail/);
  assert.match(grades, /getBatchGradeReport\(batchId\)/);
  assert.match(grades, /finalizeBatchGraduation\(selectedBatchId, true\)/);

  const reports = read('src/app/(lms)/(dashboard)/admin/reports/page.tsx');
  assert.doesNotMatch(reports, /"N\/A"|finalGrade >= 70/);
  assert.match(reports, /gradeReportToSheetRows\(report\)/);

  const verifikasi = read('src/app/[locale]/(marketing)/verifikasi/page.tsx');
  assert.match(verifikasi, /<VerifikasiForm \/>/);
  assert.doesNotMatch(verifikasi, /Coming soon/);
  assert.match(verifikasi, /localizedAlternates\("\/verifikasi", locale\)/);
});

// ---------- migrasi ----------
test('migrasi langkah 4: aturan lulus, RPC admin, penguncian tabel certificates', () => {
  const sql = read('supabase/migrations/20261126130000_lms_phase2_grades_certificates.sql');
  assert.match(sql, /20261126120000_lms_phase2_progress_attendance_schema\.sql lebih dulu/);
  assert.match(sql, /md5\(v_src\) <> 'd8fe01f35c535d2ca2b9460d9de4211d'/);
  assert.match(sql, /RAISE EXCEPTION 'Status lulus ditolak/);
  assert.match(sql, /BEFORE INSERT OR UPDATE OF status ON public\.enrollments/);
  assert.match(sql, /DROP POLICY IF EXISTS certificates_admin_write ON public\.certificates/);
  assert.match(sql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public\.certificates FROM anon, authenticated/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.generate_certificate_number\(character varying, integer\) FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /pg_advisory_xact_lock\(hashtext\('e17_certificate_number'\)\)/);
  for (const fn of ['admin_batch_grade_report', 'admin_finalize_batch_graduation', 'admin_issue_certificate', 'admin_revoke_certificate']) {
    assert.match(sql, new RegExp(`FUNCTION public\\.${fn}\\([^)]*\\)\\nRETURNS jsonb\\nLANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''`), fn);
    assert.match(sql, new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\(`), fn);
  }
  assert.equal((sql.match(/IF NOT public\.app_is_admin\(\) THEN/g) || []).length, 4);
  assert.equal((sql.match(/INSERT INTO public\.audit_logs/g) || []).length, 3);
  assert.match(sql, /'\^E17\/\[\^\/\]\+\/BATCH-\[0-9\]\+\/\[IVX\]\+\/\[0-9\]\{4\}\/\(\[0-9\]\{1,9\}\)\$'/);
});
