/**
 * Test suite for Lampiran G wireframe manifest and validation framework.
 * Tests positive contracts and negative mutation rejections.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const { validateManifest, wrapText, buildScreenSvg, renderAll } = require('./render.cjs');
const { verifyAllOutputs } = require('./verify.cjs');

const REPO_ROOT = path.resolve(__dirname, '../..');
const MANIFEST_PATH = path.resolve(__dirname, 'manifest.json');

const EXPECTED_GROUPS = [
  { id: 'G01', title: 'Katalog dan pendaftaran', count: 5 },
  { id: 'G02', title: 'Pesanan dan bukti pembayaran', count: 4 },
  { id: 'G03', title: 'Dashboard admin dan verifikasi', count: 15 },
  { id: 'G04', title: 'Kelas jadwal dan pengumuman', count: 7 },
  { id: 'G05', title: 'Dashboard peserta dan materi', count: 4 },
  { id: 'G06', title: 'Tugas kuis dan penilaian', count: 10 },
  { id: 'G07', title: 'Sertifikat dan portofolio', count: 8 },
  { id: 'G08', title: 'Komunikasi bantuan dan notifikasi', count: 5 },
  { id: 'G09', title: 'Halaman dua asisten', count: 1 },
  { id: 'G10', title: 'Jawaban laporan dan sumber', count: 1 },
  { id: 'G11', title: 'Klarifikasi pertanyaan', count: 1 },
  { id: 'G12', title: 'Akses laporan ditolak', count: 1 },
  { id: 'G13', title: 'Panduan aplikasi dengan sumber', count: 1 },
  { id: 'G14', title: 'Data belum dapat digunakan', count: 1 },
  { id: 'G15', title: 'Asisten pembelajaran dan pembuatan draf kuis', count: 2 },
  { id: 'G16', title: 'Peninjauan revisi dan penerbitan kuis', count: 3 },
  { id: 'G17', title: 'Asisten administrasi dan draf pengumuman', count: 2 }
];

const EXPECTED_FEATURE_NAMES = {
  F01: 'Situs marketing, program, harga, kurikulum',
  F02: 'Pelacakan kunjungan',
  F03: 'Leads/CRM dan pengguna web',
  F04: 'Login email/password dan cookie sesi',
  F05: 'Registrasi/Google/callback marketing',
  F06: 'Google login pada halaman umum',
  F07: 'Profil pembeli',
  F08: 'Profil LMS, avatar dan pemulihan password',
  F09: 'Riwayat percakapan pembeli',
  F10: 'Checkout legacy transfer',
  F11: 'Unggah bukti transfer dan konfirmasi',
  F12: 'Pembelian modul manual lama',
  F13: 'Gateway Duitku canonical',
  F14: 'Webhook dan fulfillment canonical',
  F15: 'Akun pembayaran dan pengelolaan order',
  F16: 'Kelas Saya, modul, lesson/video',
  F17: 'Dashboard admin',
  F18: 'Dashboard marketing',
  F19: 'Pengelolaan staf internal',
  F20: 'CRUD program dan template kurikulum',
  F21: 'Batch, mentor, peserta, generate/reset sesi',
  F22: 'Tier peserta per enrollment',
  F23: 'Pengaturan detail sesi dan presensi admin',
  F24: 'Peserta manual dan reset akses akun',
  F25: 'Impor massal CSV/XLSX',
  F26: 'Akun mentor dan penugasan',
  F27: 'Penilaian/ranking admin',
  F28: 'Laporan akademik/growth/sertifikat',
  F29: 'Laporan presensi terpisah',
  F30: 'Daftar/revoke sertifikat global',
  F31: 'Template dan penerbitan PDF per batch',
  F32: 'BNSP internal',
  F33: 'Moderasi/showcase portofolio',
  F34: 'Broadcast',
  F35: 'Pengingat kelas harian',
  F36: 'Helpdesk admin',
  F37: 'Pengaturan dan permintaan bobot',
  F38: 'Audit aktivitas',
  F39: 'Dashboard/kalender/kelas',
  F40: 'Materi/tugas/kuis per sesi',
  F41: 'Buat tugas dari halaman khusus',
  F42: 'Presensi manual',
  F43: 'Daftar tugas, penilaian, feedback',
  F44: 'Proyek akhir batch',
  F45: 'Review/penilaian proyek akhir',
  F46: 'Laporan kuis',
  F47: 'Review portofolio melalui daftar/modal',
  F48: 'Review portofolio halaman detail lama',
  F49: 'Percakapan dan helpdesk',
  F50: 'Dashboard, kelas dan jadwal',
  F51: 'Presensi mandiri',
  F52: 'Materi dan tombol selesai',
  F53: 'Portal video legacy',
  F54: 'Kuis reguler',
  F55: 'Kuis BNSP internal',
  F56: 'Tugas/link/file dan feedback',
  F57: 'Proyek akhir siswa',
  F58: 'Sertifikat milik peserta',
  F59: 'Verifikasi sertifikat publik',
  F60: 'Portofolio draft–submit–review',
  F61: 'Consent/suspension dan profil portofolio publik',
  F62: 'Pesan kelas/DM',
  F63: 'Helpdesk peserta',
  F64: 'AI pembelajaran/administrasi'
};

function loadManifest() {
  const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
  return JSON.parse(raw);
}

// ---------------------------------------------------------------------------
// POSITIVE CONTRACT TESTS
// ---------------------------------------------------------------------------

test('Positive: manifest file exists and passes validateManifest', (t) => {
  assert.ok(fs.existsSync(MANIFEST_PATH), 'manifest.json must exist');
  const manifest = loadManifest();
  const res = validateManifest(manifest, REPO_ROOT);
  assert.equal(res.valid, true);
});

test('Positive: metadata matches requirements', (t) => {
  const manifest = loadManifest();
  assert.equal(manifest.metadata.language, 'id');
  assert.ok(
    manifest.metadata.color_mode === 'grayscale' || manifest.metadata.color_mode === 'hybrid_color_and_grayscale',
    "color_mode must be 'grayscale' or 'hybrid_color_and_grayscale'"
  );
  assert.deepEqual(manifest.metadata.dimensions, { width: 1400, height: 1000 });
  assert.equal(manifest.metadata.ai_proposal_label, 'USULAN — BELUM DIIMPLEMENTASIKAN');
  assert.ok(manifest.metadata.disclaimer && manifest.metadata.disclaimer.length > 20);
});

test('Positive: exact 17 groups with correct titles and screen counts', (t) => {
  const manifest = loadManifest();
  assert.equal(manifest.groups.length, 17);

  const groupCounts = {};
  for (const s of manifest.screens) {
    groupCounts[s.group_id] = (groupCounts[s.group_id] || 0) + 1;
  }

  for (let i = 0; i < EXPECTED_GROUPS.length; i++) {
    const expected = EXPECTED_GROUPS[i];
    const actual = manifest.groups[i];
    assert.equal(actual.id, expected.id);
    assert.equal(actual.title, expected.title);
    assert.equal(groupCounts[expected.id], expected.count, `Group ${expected.id} count mismatch`);
  }
});

test('Positive: exact 64 inventory features F01..F64 with correct names', (t) => {
  const manifest = loadManifest();
  assert.equal(manifest.inventory_features.length, 64);

  for (let i = 1; i <= 64; i++) {
    const id = `F${String(i).padStart(2, '0')}`;
    const feat = manifest.inventory_features[i - 1];
    assert.equal(feat.id, id);
    assert.equal(feat.name, EXPECTED_FEATURE_NAMES[id]);
  }
});

test('Positive: exact 71 screens with unique IDs and sequential figure numbers 1..71', (t) => {
  const manifest = loadManifest();
  assert.equal(manifest.screens.length, 71);

  const ids = new Set();
  const figureNumbers = new Set();

  for (let i = 0; i < manifest.screens.length; i++) {
    const s = manifest.screens[i];
    assert.ok(!ids.has(s.id), `Duplicate screen ID: ${s.id}`);
    ids.add(s.id);

    assert.equal(s.figure_number, i + 1, `Figure number out of sequence at screen ${s.id}`);
    assert.ok(!figureNumbers.has(s.figure_number), `Duplicate figure number: ${s.figure_number}`);
    figureNumbers.add(s.figure_number);
  }
});

test('Positive: full F01..F64 coverage across screens and feature names alignment', (t) => {
  const manifest = loadManifest();
  const covered = new Set();

  for (const s of manifest.screens) {
    assert.ok(Array.isArray(s.feature_ids) && s.feature_ids.length > 0, `Screen ${s.id} has no feature_ids`);
    assert.equal(s.feature_ids.length, s.feature_names.length, `Screen ${s.id} feature_ids and names length mismatch`);
    for (let i = 0; i < s.feature_ids.length; i++) {
      const fid = s.feature_ids[i];
      const fname = s.feature_names[i];
      covered.add(fid);
      assert.equal(fname, EXPECTED_FEATURE_NAMES[fid], `Screen ${s.id} feature name mismatch for ${fid}`);
    }
  }

  for (let i = 1; i <= 64; i++) {
    const fid = `F${String(i).padStart(2, '0')}`;
    assert.ok(covered.has(fid), `Inventory feature ${fid} is not covered by any screen`);
  }
});

test('Positive: safe local filenames and unique filenames', (t) => {
  const manifest = loadManifest();
  const filenames = new Set();
  const safeRe = /^[a-z0-9_\-.]+\.png$/;

  for (const s of manifest.screens) {
    assert.ok(safeRe.test(s.filename), `Filename ${s.filename} is not safe local filename`);
    assert.ok(!filenames.has(s.filename), `Duplicate filename: ${s.filename}`);
    filenames.add(s.filename);
  }
});

test('Positive: real and valid source file ranges', (t) => {
  const manifest = loadManifest();
  for (const s of manifest.screens) {
    assert.ok(Array.isArray(s.sources) && s.sources.length > 0, `Screen ${s.id} has no sources`);
    for (const src of s.sources) {
      const fullPath = path.resolve(REPO_ROOT, src.path);
      assert.ok(fs.existsSync(fullPath), `Source path does not exist: ${src.path} in screen ${s.id}`);
      const content = fs.readFileSync(fullPath, 'utf8');
      const lineCount = content.split('\n').length;
      assert.ok(src.start_line >= 1, `Invalid start_line ${src.start_line} in ${src.path}`);
      assert.ok(src.end_line >= src.start_line, `end_line ${src.end_line} < start_line ${src.start_line} in ${src.path}`);
      assert.ok(src.end_line <= lineCount, `end_line ${src.end_line} exceeds lineCount ${lineCount} in ${src.path}`);
    }
  }
});

test('Positive: G09..G17 have design_kind ai_proposal and literal AI label', (t) => {
  const manifest = loadManifest();
  const aiScreens = manifest.screens.filter((s) => {
    const gNum = parseInt(s.group_id.slice(1), 10);
    return gNum >= 9 && gNum <= 17;
  });
  assert.equal(aiScreens.length, 13);

  for (const s of aiScreens) {
    assert.equal(s.design_kind, 'ai_proposal');
    assert.equal(s.source_status, 'USULAN — BELUM DIIMPLEMENTASIKAN');
    for (const src of s.sources) {
      assert.ok(
        src.path.startsWith('docs/proposal-ta-d4/') || src.path.startsWith('docs/superpowers/'),
        `AI proposal screen ${s.id} source must point to docs/proposal or spec, got ${src.path}`
      );
    }
  }
});

test('Positive: UI-only screens have explicit condition notes', (t) => {
  const manifest = loadManifest();
  const uiOnlyScreens = manifest.screens.filter((s) => s.source_status === 'UI/contoh');
  assert.ok(uiOnlyScreens.length > 0, 'Should have UI/contoh screens from spec');

  for (const s of uiOnlyScreens) {
    const noteLower = (s.notes || '').toLowerCase();
    const hasCaveat = noteLower.includes('ui') || noteLower.includes('contoh') || noteLower.includes('mock') || noteLower.includes('tanpa');
    assert.ok(hasCaveat, `UI-only screen ${s.id} missing condition caveat in notes`);
  }
});

test('Positive: content schema has layout, controls, and structured sections', (t) => {
  const manifest = loadManifest();
  for (const s of manifest.screens) {
    assert.ok(s.layout, `Screen ${s.id} missing layout`);
    assert.ok(Array.isArray(s.controls) && s.controls.length >= 2, `Screen ${s.id} controls must have >= 2 items`);
    assert.ok(s.content && typeof s.content === 'object', `Screen ${s.id} content must be object`);
    assert.ok(Array.isArray(s.content.sections) && s.content.sections.length >= 1, `Screen ${s.id} content.sections must have >= 1 section`);
  }
});

// ---------------------------------------------------------------------------
// NEGATIVE MUTATION TESTS
// ---------------------------------------------------------------------------

test('Negative: rejects duplicate screen ID', (t) => {
  const m = loadManifest();
  m.screens[1].id = m.screens[0].id;
  assert.throws(() => validateManifest(m, REPO_ROOT), /Duplicate screen ID/);
});

test('Negative: rejects missing group', (t) => {
  const m = loadManifest();
  m.groups = m.groups.filter((g) => g.id !== 'G01');
  assert.throws(() => validateManifest(m, REPO_ROOT), /Missing or invalid group/);
});

test('Negative: rejects wrong group screen count', (t) => {
  const m = loadManifest();
  // Move one screen from G01 to G02
  m.screens[0].group_id = 'G02';
  m.screens[0].id = 'G02-99';
  assert.throws(() => validateManifest(m, REPO_ROOT), /Screen count mismatch for group/);
});

test('Negative: rejects missing feature in inventory', (t) => {
  const m = loadManifest();
  m.inventory_features = m.inventory_features.filter((f) => f.id !== 'F01');
  assert.throws(() => validateManifest(m, REPO_ROOT), /Missing feature in inventory/);
});

test('Negative: rejects unknown feature ID referenced by screen', (t) => {
  const m = loadManifest();
  m.screens[0].feature_ids.push('F99');
  m.screens[0].feature_names.push('Unknown feature');
  assert.throws(() => validateManifest(m, REPO_ROOT), /Unknown feature ID: F99/);
});

test('Negative: rejects uncovered feature', (t) => {
  const m = loadManifest();
  // Replace F01 with F02 across all screens to leave F01 uncovered
  for (const s of m.screens) {
    s.feature_ids = s.feature_ids.map((id) => (id === 'F01' ? 'F02' : id));
    s.feature_names = s.feature_ids.map((id) => EXPECTED_FEATURE_NAMES[id]);
  }
  assert.throws(() => validateManifest(m, REPO_ROOT), /Uncovered feature: F01/);
});

test('Negative: rejects duplicate figure number (caption duplicate)', (t) => {
  const m = loadManifest();
  m.screens[1].figure_number = m.screens[0].figure_number;
  assert.throws(() => validateManifest(m, REPO_ROOT), /Duplicate figure number/);
});

test('Negative: rejects non-existent source path', (t) => {
  const m = loadManifest();
  m.screens[0].sources.push({ path: 'src/non/existent/file.tsx', start_line: 1, end_line: 10 });
  assert.throws(() => validateManifest(m, REPO_ROOT), /Source file does not exist/);
});

test('Negative: rejects source line out of range', (t) => {
  const m = loadManifest();
  m.screens[0].sources[0].end_line = 999999;
  assert.throws(() => validateManifest(m, REPO_ROOT), /out of range/);
});

test('Negative: rejects G09..G17 screen without AI proposal label', (t) => {
  const m = loadManifest();
  const aiIdx = m.screens.findIndex((s) => s.group_id === 'G09');
  m.screens[aiIdx].source_status = 'Source tersedia; runtime belum diverifikasi';
  assert.throws(() => validateManifest(m, REPO_ROOT), /must have source_status.*USULAN/);
});

test('Negative: rejects UI-only screen without condition notes', (t) => {
  const m = loadManifest();
  const uiIdx = m.screens.findIndex((s) => s.source_status === 'UI/contoh');
  m.screens[uiIdx].notes = 'Standard screen without condition caveat.';
  assert.throws(() => validateManifest(m, REPO_ROOT), /UI\/contoh screen must document/);
});

test('Negative: rejects non-grayscale metadata color mode', (t) => {
  const m = loadManifest();
  m.metadata.color_mode = 'color';
  assert.throws(() => validateManifest(m, REPO_ROOT), /color_mode must be 'grayscale'/);
});

test('Negative: rejects raw secret/bearer token in screen content', (t) => {
  const m = loadManifest();
  m.screens[0].notes = 'Secret token: Bearer abcdef1234567890abcdef1234567890';
  assert.throws(() => validateManifest(m, REPO_ROOT), /Forbidden credential/);
});

test('Negative: rejects unsafe filename', (t) => {
  const m = loadManifest();
  m.screens[0].filename = '../escape.png';
  assert.throws(() => validateManifest(m, REPO_ROOT), /Unsafe filename/);
});

test('Negative: rejects duplicate filename', (t) => {
  const m = loadManifest();
  m.screens[1].filename = m.screens[0].filename;
  assert.throws(() => validateManifest(m, REPO_ROOT), /Duplicate filename/);
});

test('Negative: rejects AI proposal screen referencing executable app source', (t) => {
  const m = loadManifest();
  const aiIdx = m.screens.findIndex((s) => s.group_id === 'G09');
  m.screens[aiIdx].sources = [
    { path: 'src/app/(lms)/(dashboard)/admin/page.tsx', start_line: 1, end_line: 50 }
  ];
  assert.throws(() => validateManifest(m, REPO_ROOT), /AI proposal screen.*must reference proposal or spec/);
});

// ---------------------------------------------------------------------------
// SEMANTIC REGRESSION TESTS (ROUND 1 FIXES)
// ---------------------------------------------------------------------------

test('Semantic: G05-04 models primary buyer learning flow with kelas-saya source and modular access', (t) => {
  const manifest = loadManifest();
  const s = manifest.screens.find((x) => x.id === 'G05-04');
  assert.ok(s, 'G05-04 must exist');
  assert.equal(s.source_status, 'Sebagian terhubung');
  assert.ok(
    s.sources.some((src) => src.path.includes('pembeli/kelas-saya/page.tsx')),
    'G05-04 must cite pembeli/kelas-saya/page.tsx'
  );
  assert.ok(
    s.controls.some((c) => c.includes('Lanjutkan Belajar') || c.includes('Buka Modul') || c.includes('Masuk Portal LMS')),
    'G05-04 must have buyer learning controls'
  );
});

test('Semantic: G07-06 models pending validation queue and review modal with real portfolio-review source', (t) => {
  const manifest = loadManifest();
  const s = manifest.screens.find((x) => x.id === 'G07-06');
  assert.ok(s, 'G07-06 must exist');
  assert.notEqual(s.source_status, 'UI/contoh', 'G07-06 primary flow is real queue, not UI/contoh');
  assert.ok(
    s.sources.some((src) => src.path.includes('mentor/portfolio-review/page.tsx')),
    'G07-06 must cite mentor/portfolio-review/page.tsx'
  );
  assert.ok(
    s.controls.some((c) => c.includes('Review & Validasi') || c.includes('Validasi & Setujui')),
    'G07-06 must have queue review / modal validation controls'
  );
});

test('Semantic: G06-09 models BnspAssessmentManager batches, summary cards, and placeholder assessment', (t) => {
  const manifest = loadManifest();
  const s = manifest.screens.find((x) => x.id === 'G06-09');
  assert.ok(s, 'G06-09 must exist');
  assert.ok(
    s.sources.some((src) => src.path.includes('BnspAssessmentManager.tsx')),
    'G06-09 must cite BnspAssessmentManager.tsx'
  );
  assert.ok(!s.controls.some((c) => c.includes('Pilih Asesor')), 'G06-09 must not have fictional assessor picker');
  assert.ok(s.controls.some((c) => c.includes('Pilih Batch')), 'G06-09 must have batch selector');
  const contentStr = JSON.stringify(s.content);
  assert.ok(!contentStr.includes('Kode Unit 01'), 'G06-09 must not have invented unit codes');
});

test('Semantic: G03-04 models LMS mapping control and module/lesson curriculum editor', (t) => {
  const manifest = loadManifest();
  const s = manifest.screens.find((x) => x.id === 'G03-04');
  assert.ok(s, 'G03-04 must exist');
  assert.ok(
    s.controls.some((c) => c.includes('Petakan ke Program LMS')),
    'G03-04 must have explicit LMS mapping control'
  );
  assert.ok(
    s.sources.some(
      (src) =>
        src.path.includes('ModuleCurriculumEditor.tsx') ||
        (src.path.includes('admin/marketing/programs/page.tsx') && src.end_line > 800)
    ),
    'G03-04 must cite module editor or mapping lines'
  );
});

test('Semantic: G08-05 models read-only split chat viewer from client.tsx without fictional download/search', (t) => {
  const manifest = loadManifest();
  const s = manifest.screens.find((x) => x.id === 'G08-05');
  assert.ok(s, 'G08-05 must exist');
  assert.ok(!s.controls.some((c) => c.includes('Unduh Arsip')), 'G08-05 must not have fictional download control');
  assert.ok(!s.controls.some((c) => c.includes('Cari Pesan')), 'G08-05 must not have fictional search control');
  assert.ok(
    s.sources.some((src) => src.path.includes('pembeli/riwayat-chat/client.tsx')),
    'G08-05 must cite pembeli/riwayat-chat/client.tsx'
  );
  assert.equal(s.layout.family, 'chat');
});

// ---------------------------------------------------------------------------
// TASK 2: TEXT WRAPPING, SVG GENERATION & GEOMETRY TESTS
// ---------------------------------------------------------------------------

test('Task 2: wrapText wraps long Indonesian labels at word boundaries', (t) => {
  const text = 'Pemberitahuan perubahan jadwal pelaksanaan sesi pembelajaran daring sinkronus';
  const lines = wrapText(text, 300, 20);
  assert.ok(Array.isArray(lines), 'wrapText must return array of lines');
  assert.ok(lines.length > 1, 'Long Indonesian text should wrap into multiple lines');
  assert.equal(lines.join(' '), text, 'Rejoined wrapped text should preserve all words');
});

test('Task 2: wrapText handles explicit newlines and blank paragraphs', (t) => {
  const multiline = 'Baris pertama\n\nBaris kedua setelah jarak\nBaris ketiga';
  const lines = wrapText(multiline, 500, 20);
  assert.ok(Array.isArray(lines));
  assert.ok(lines.length >= 4, 'Should preserve empty line between paragraphs');
  assert.equal(lines[0], 'Baris pertama');
  assert.equal(lines[1], '');
  assert.equal(lines[2], 'Baris kedua setelah jarak');
  assert.equal(lines[3], 'Baris ketiga');
});

test('Task 2: wrapText splits unbroken long token exceeding maxWidth without infinite loop', (t) => {
  const unbroken = 'SANGAT_PANJANG_TANPA_SPASI_UNTUK_MENGUJI_PEMBAGIAN_TOKEN_YANG_MELEBIHI_BATAS_KOLOM';
  const lines = wrapText(unbroken, 150, 20);
  assert.ok(Array.isArray(lines));
  assert.ok(lines.length > 1, 'Long unbroken token should be split into multiple chunks');
  assert.equal(lines.join(''), unbroken, 'Joined chunks should reconstruct unbroken token');
});

test('Task 2: wrapText safely handles narrow widths and XML characters', (t) => {
  const withXml = 'Kategori <Web> & "Mobile" / \'Backend\'';
  const lines = wrapText(withXml, 80, 20);
  assert.ok(Array.isArray(lines));
  assert.ok(lines.length >= 2, 'Narrow width should wrap text into multiple lines');
  assert.ok(lines.some((l) => l.includes('&') || l.includes('<')), 'XML special chars must be preserved verbatim in wrapped strings');
});

test('Task 2: buildScreenSvg returns valid SVG and diagnostics for catalog screen G01-01', (t) => {
  const manifest = loadManifest();
  const screen = manifest.screens.find((s) => s.id === 'G01-01');
  assert.ok(screen, 'G01-01 must exist');
  const result = buildScreenSvg(screen);
  assert.ok(result && typeof result === 'object', 'buildScreenSvg must return an object');
  assert.ok(typeof result.svg === 'string', 'result.svg must be a string');
  assert.ok(result.svg.startsWith('<svg'), 'SVG must start with <svg');
  assert.ok(result.svg.endsWith('</svg>'), 'SVG must end with </svg>');
  const sanitized = result.svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
  assert.ok(!sanitized.includes('http://'), 'SVG must not contain external http links or remote fetches');
  assert.ok(!sanitized.includes('https://'), 'SVG must not contain external https links or remote fetches');

  const diag = result.diagnostics;
  assert.ok(diag && typeof diag === 'object', 'diagnostics must be an object');
  assert.equal(diag.filename, screen.filename);
  assert.ok(diag.dimensions.actualWidth === 1400, 'Width must be 1400');
  assert.ok(diag.dimensions.actualHeight >= 1000 && diag.dimensions.actualHeight <= 1250, 'Height must be between 1000 and 1250');
  assert.deepEqual(diag.violations, [], 'G01-01 must have zero geometry violations');
});

test('Task 2: buildScreenSvg displays literal AI label prominently on AI screens G09..G17', (t) => {
  const manifest = loadManifest();
  const aiScreens = manifest.screens.filter((s) => {
    const num = parseInt(s.group_id.slice(1), 10);
    return num >= 9 && num <= 17;
  });
  assert.equal(aiScreens.length, 13, 'Must have 13 AI proposal screens (G09..G17)');

  for (const screen of aiScreens) {
    const { svg, diagnostics } = buildScreenSvg(screen);
    assert.ok(
      svg.includes('USULAN — BELUM DIIMPLEMENTASIKAN'),
      `Screen ${screen.id} SVG must visibly contain literal 'USULAN — BELUM DIIMPLEMENTASIKAN'`
    );
    assert.deepEqual(diagnostics.violations, [], `AI screen ${screen.id} must have no geometry violations`);
  }
});

test('Task 2: buildScreenSvg respects G08-05 read-only contract (no composer, has lock notice)', (t) => {
  const manifest = loadManifest();
  const screen = manifest.screens.find((s) => s.id === 'G08-05');
  assert.ok(screen, 'G08-05 must exist');
  const { svg, diagnostics } = buildScreenSvg(screen);
  assert.ok(svg.includes('HANYA BACA') || svg.includes('Read-Only') || svg.includes('dinonaktifkan'), 'G08-05 must have lock notice');
  assert.ok(!svg.includes('[Kirim Pesan]'), 'G08-05 must not contain active chat send button');
  assert.deepEqual(diagnostics.violations, []);
});

test('Task 2: buildScreenSvg includes chat composer on active chat screen G08-01', (t) => {
  const manifest = loadManifest();
  const screen = manifest.screens.find((s) => s.id === 'G08-01');
  assert.ok(screen, 'G08-01 must exist');
  const { svg, diagnostics } = buildScreenSvg(screen);
  assert.ok(svg.includes('[Kirim Pesan]') || svg.includes('Kirim'), 'G08-01 must contain active chat send control');
  assert.deepEqual(diagnostics.violations, []);
});

test('Task 2: geometry diagnostic flags out-of-canvas bounds as violation', (t) => {
  const manifest = loadManifest();
  const screen = JSON.parse(JSON.stringify(manifest.screens[0]));
  // Force an impossible layout condition via options or artificial override
  const result = buildScreenSvg(screen, { forceTestViolation: true });
  assert.ok(result.diagnostics.violations.length > 0, 'forceTestViolation should report non-empty violations');
});

test('Task 2: renderAll interface exists and is a callable function', (t) => {
  assert.equal(typeof renderAll, 'function', 'renderAll must be a function');
});

test('Task 2: verifyAllOutputs confirms all 71 PNGs, grayscale, unique hashes, and contact sheets', (t) => {
  const summary = verifyAllOutputs(__dirname);
  assert.equal(summary.manifestValid, true);
  assert.equal(summary.screenCount, 71);
  assert.equal(summary.pngCount, 71);
  assert.equal(summary.reportValid, true);
  assert.equal(summary.geometryViolations, 0);
  assert.equal(summary.allGrayscale, true);
  assert.equal(summary.allDecodable, true);
  assert.equal(summary.allNonBlank, true);
  assert.equal(summary.allUniqueHashes, true);
  assert.equal(summary.aiScreensLabeled, true);
  assert.equal(summary.readOnlyChatCompliant, true);
  assert.equal(summary.contactSheetsCount, 5);
  assert.deepEqual(summary.errors, []);
});




test("Positive: wrapText wraps lines accurately", (t) => {
  const { wrapText } = require("./render.cjs");
  const lines = wrapText("Halo nama saya Akmal dari E17 Course LMS", 15);
  assert.ok(lines.length > 1);
  assert.ok(lines.every(l => l.length <= 15));
});

test("Positive: renderScreenToPng produces valid 1400x1000 grayscale buffer", (t) => {
  const { renderScreenToPng } = require("./render.cjs");
  const { PNG } = require("pngjs");
  const manifest = loadManifest();
  const screen = manifest.screens[0];
  const buf = renderScreenToPng(screen);
  assert.ok(Buffer.isBuffer(buf));
  assert.ok(buf.length > 5000);
  const p = PNG.sync.read(buf);
  assert.equal(p.width, 1400);
  assert.equal(p.height, 1000);
});

test("Positive: all 71 PNG files exist and verify via verify.cjs", (t) => {
  const { verifyPngs } = require("./verify.cjs");
  assert.doesNotThrow(() => {
    verifyPngs();
  });
});
