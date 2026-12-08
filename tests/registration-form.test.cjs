const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.resolve(__dirname, '../src/lib/registration-form.ts');
function loadValidator() {
  assert.ok(fs.existsSync(filename), 'Modul validasi Tahap 1 belum dibuat');
  const source = fs.readFileSync(filename, 'utf8');
  const result = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.deepEqual(result.diagnostics, []);
  const mod = new Module(filename, module);
  mod._compile(result.outputText, filename);
  return mod.exports;
}

const uid = (n) => `a0000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const section = (n) => ({ id: uid(n), position: n, title: 'Bagian', description: null, archived_at: null });
const statuses = ['Pelajar', 'Mahasiswa', 'Fresh Graduate', 'Karyawan', 'Umum'];
const system = [
  ['full_name', 'short_text', true], ['email', 'email', true], ['phone', 'phone', true],
  ['domicile', 'short_text', true], ['current_status', 'multiple_choice', true],
  ['institution', 'short_text', false], ['pas_foto', 'file', false], ['ijazah', 'file', false],
];
const question = (n, type = 'short_text', extra = {}) => ({
  id: uid(n), section_id: uid(1), position: n, type, label: 'Pertanyaan', help_text: null,
  required: false, options: [], system_key: null, archived_at: null, ...extra,
});
const definition = (...questions) => ({
  id: uid(0), slug: 'bootcamp-uji', title: 'Form uji', description: null, theme_color: '#12AB3e',
  header_image_path: null, is_open: true, definition_version: 1, sections: [section(1)],
  questions: system.map(([system_key, type, required], i) => question(i + 10, type, {
    system_key, required, options: system_key === 'current_status' ? [...statuses] : [],
  })).concat(questions),
});
const basic = () => ({
  [uid(10)]: ' Nama Uji ', [uid(11)]: ' UJI@Example.TEST ', [uid(12)]: ' 08123456789 ',
  [uid(13)]: ' Kota Uji ', [uid(14)]: 'Pelajar',
});
const mib = 1024 * 1024;
const pdf = (size_bytes) => ({ mime_type: 'application/pdf', size_bytes });
const png = (size_bytes) => ({ mime_type: 'image/png', size_bytes });
const jpeg = (size_bytes) => ({ mime_type: 'image/jpeg', size_bytes });
const archived = '2026-12-08T12:00:00+00:00';

function invalidDefinition(validate, def) {
  const result = validate(def);
  assert.equal(result.ok, false);
  assert.ok(result.errors.length > 0);
}

function invalidField(validate, def, answers, files, id) {
  const result = validate(def, answers, files);
  assert.equal(result.ok, false);
  assert.equal(typeof result.fieldErrors[id], 'string');
  assert.equal(Object.hasOwn(result, 'normalized'), false);
}

test('delapan bawaan mempunyai key, tipe, status dan aturan wajib yang disepakati', () => {
  const { DEFAULT_SYSTEM_QUESTIONS, validateFormDefinition } = loadValidator();
  assert.deepEqual(DEFAULT_SYSTEM_QUESTIONS.map(({ system_key, type, required }) => [system_key, type, required]), system);
  assert.deepEqual(DEFAULT_SYSTEM_QUESTIONS[4].options, statuses);
  const def = definition();
  def.questions[2].required = false;
  def.questions[3].required = false;
  def.questions[5].required = true;
  def.questions[6].required = true;
  def.questions[7].required = true;
  def.questions[0].label = 'Nama pada dokumen';
  def.sections.push(section(2));
  def.questions[4].section_id = uid(2);
  assert.deepEqual(validateFormDefinition(def), { ok: true });
});

test('definisi menolak properti salah tipe, null yang salah, dan metadata di luar batas', () => {
  const { validateFormDefinition } = loadValidator();
  for (const value of [null, undefined, [], 2, {}, new Date(), { ...definition(), sections: null }]) {
    invalidDefinition(validateFormDefinition, value);
  }
  for (const override of [
    { id: 'bukan-uuid' }, { slug: ' A ' }, { slug: 'ab' }, { slug: 'x'.repeat(61) },
    { theme_color: '#123' }, { theme_color: '#123xyz' }, { title: ' \t ' },
    { description: 'x'.repeat(5001) }, { header_image_path: {} }, { is_open: 1 },
    { definition_version: 0 }, { definition_version: 1.5 }, { definition_version: 2147483648 },
    { sections: [null] }, { questions: [null] },
  ]) invalidDefinition(validateFormDefinition, { ...definition(), ...override });
  for (const override of [
    { id: null }, { section_id: uid(99) }, { form_id: uid(99) }, { position: -1 }, { type: 'other' },
    { label: ' \t ' }, { help_text: false }, { required: null }, { options: null },
    { system_key: 'constructor' }, { archived_at: 'tomorrow' },
  ]) invalidDefinition(validateFormDefinition, definition(question(30, 'short_text', override)));
});

test('identitas, bagian dan kunci sistem harus unik dan tetap aktif', () => {
  const { validateFormDefinition } = loadValidator();
  const def = definition();
  invalidDefinition(validateFormDefinition, { ...def, sections: [section(1), section(1)] });
  invalidDefinition(validateFormDefinition, definition(question(30), question(30, 'paragraph')));
  invalidDefinition(validateFormDefinition, definition(question(30), question(30, 'paragraph', { id: uid(30).toUpperCase() })));
  invalidDefinition(validateFormDefinition, definition(question(30, 'email', { system_key: 'email' })));
  for (const [index, override] of [
    [0, { required: false }], [1, { required: false }], [4, { required: false }],
    [3, { type: 'paragraph' }], [5, { archived_at: archived }],
    [4, { options: [...statuses, 'Lainnya'] }], [4, { options: statuses.slice(1) }],
  ]) {
    const changed = definition();
    Object.assign(changed.questions[index], override);
    invalidDefinition(validateFormDefinition, changed);
  }
  invalidDefinition(validateFormDefinition, { ...def, questions: def.questions.slice(1) });
  invalidDefinition(validateFormDefinition, { ...def, sections: [{ ...section(1), archived_at: archived }] });
  assert.deepEqual(validateFormDefinition(definition(question(30, 'short_text', { archived_at: archived }))), { ok: true });
});

test('batas bagian, pertanyaan aktif, dan opsi tidak bisa dilewati', () => {
  const { validateFormDefinition } = loadValidator();
  const sections = Array.from({ length: 20 }, (_, i) => section(i + 1));
  const extra = Array.from({ length: 72 }, (_, i) => question(100 + i));
  assert.deepEqual(validateFormDefinition({ ...definition(...extra), sections }), { ok: true });
  invalidDefinition(validateFormDefinition, { ...definition(), sections: [...sections, section(21)] });
  invalidDefinition(validateFormDefinition, definition(...extra, question(200)));
  assert.deepEqual(validateFormDefinition(definition(...extra, question(200, 'short_text', { archived_at: archived }))), { ok: true });
  const options = Array.from({ length: 20 }, (_, i) => `Opsi ${i}`);
  assert.deepEqual(validateFormDefinition(definition(question(30, 'dropdown', { options }))), { ok: true });
  for (const invalid of [[], [...options, 'Ekstra'], ['A', ' A '], ['A', ' '], ['A', null], ['A', 'x'.repeat(1001)], new Array(2)]) {
    invalidDefinition(validateFormDefinition, definition(question(30, 'checkboxes', { options: invalid })));
  }
  invalidDefinition(validateFormDefinition, definition(question(30, 'phone', { options: ['A'] })));
});

test('definisi menolak lebih dari delapan file wajib aktif saja', () => {
  const { validateFormDefinition } = loadValidator();
  const def = definition(
    ...Array.from({ length: 7 }, (_, i) => question(30 + i, 'file', { required: true })),
    question(37, 'file'), question(38, 'file', { required: true, archived_at: archived }),
  );
  def.questions.find(({ system_key }) => system_key === 'pas_foto').required = true;
  assert.deepEqual(validateFormDefinition(def), { ok: true });
  def.questions.find(({ id }) => id === uid(37)).required = true;
  invalidDefinition(validateFormDefinition, def);
});

test('kiriman menormalisasi email dan hanya menyimpan jawaban aktif yang terisi', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(question(30, 'paragraph', { archived_at: archived }), question(31, 'checkboxes', { options: ['Satu'] }));
  const answers = JSON.parse('{"__proto__":{"unsafe":true},"constructor":"abaikan"}');
  Object.assign(answers, basic(), { [uid(30)]: 'arsip', [uid(31)]: [], [uid(15)]: ' \t ', [uid(99)]: 'bukan bagian form' });
  assert.deepEqual(validateSubmission(def, answers, {}), {
    ok: true,
    normalized: { email_normalized: 'uji@example.test', files: {}, answers: {
      [uid(10)]: 'Nama Uji', [uid(11)]: 'uji@example.test', [uid(12)]: '08123456789',
      [uid(13)]: 'Kota Uji', [uid(14)]: 'Pelajar',
    } },
  });
});

test('jawaban wajib diperiksa dengan form saat ini dan input bukan map ditolak', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(question(30, 'checkboxes', { options: ['A'], required: true }));
  for (const value of [null, undefined, '   ']) invalidField(validateSubmission, def, { ...basic(), [uid(10)]: value }, {}, uid(10));
  invalidField(validateSubmission, def, { ...basic(), [uid(30)]: [] }, {}, uid(30));
  for (const invalid of [null, undefined, [], 2, new Map(), Object.create(basic())]) {
    assert.equal(validateSubmission(definition(), invalid, {}).ok, false);
    assert.equal(validateSubmission(definition(), basic(), invalid).ok, false);
  }
  assert.equal(validateSubmission(null, basic(), {}).ok, false);
  assert.equal(validateSubmission({ ...definition(), is_open: false }, basic(), {}).ok, false);
  assert.equal(validateSubmission(definition(), Object.assign(Object.create(null), basic()), {}).ok, true);
});

test('jawaban singkat dan paragraf dibatasi dan nilai bukan teks ditolak', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(question(30, 'paragraph'));
  assert.equal(validateSubmission(def, { ...basic(), [uid(10)]: 'x'.repeat(1000), [uid(30)]: 'x'.repeat(5000) }, {}).ok, true);
  for (const value of [100, {}, ['Nama'], 'a\0b', 'x'.repeat(1001)]) {
    invalidField(validateSubmission, def, { ...basic(), [uid(10)]: value }, {}, uid(10));
  }
  invalidField(validateSubmission, def, { ...basic(), [uid(30)]: 'x'.repeat(5001) }, {}, uid(30));
});

test('jawaban opsional berisi spasi tetap mengikuti batas panjang per tipe', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(question(30, 'paragraph'));
  for (const [id, max] of [[uid(15), 1000], [uid(30), 5000]]) {
    const result = validateSubmission(def, { ...basic(), [id]: ' '.repeat(max) }, {});
    assert.equal(result.ok, true);
    assert.equal(Object.hasOwn(result.normalized.answers, id), false);
    invalidField(validateSubmission, def, { ...basic(), [id]: ' '.repeat(max + 1) }, {}, id);
  }
});

test('email dan WhatsApp yang tidak sah tidak lolos', () => {
  const { validateSubmission } = loadValidator();
  for (const value of ['no-at.test', 'a@@example.test', 'a@example', 'a @example.test', 'a@x..test', 'a@.test', 'a@x.test\u0001']) {
    invalidField(validateSubmission, definition(), { ...basic(), [uid(11)]: value }, {}, uid(11));
  }
  for (const value of ['+6281234567', '628123456789012', '08123456789']) {
    assert.equal(validateSubmission(definition(), { ...basic(), [uid(12)]: value }, {}).ok, true);
  }
  for (const value of ['+620812345678', '08123456', '081234567890123', '0812-3456789', 8123456789]) {
    invalidField(validateSubmission, definition(), { ...basic(), [uid(12)]: value }, {}, uid(12));
  }
});

test('dropdown, pilihan ganda, dan kotak centang menolak opsi lama atau ganda', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(question(30, 'dropdown', { options: ['A', 'B'] }), question(31, 'checkboxes', { options: ['A', 'B'] }));
  const result = validateSubmission(def, { ...basic(), [uid(30)]: ' A ', [uid(31)]: [' B ', 'A'] }, {});
  assert.equal(result.ok, true);
  assert.equal(result.normalized.answers[uid(30)], 'A');
  assert.deepEqual(result.normalized.answers[uid(31)], ['B', 'A']);
  invalidField(validateSubmission, def, { ...basic(), [uid(14)]: 'Opsi lama' }, {}, uid(14));
  for (const value of ['Opsi lama', 'constructor', ['A']]) invalidField(validateSubmission, def, { ...basic(), [uid(30)]: value }, {}, uid(30));
  for (const value of [['Opsi lama'], [' A ', 'A'], [''], [null], 'A', new Array(1)]) {
    invalidField(validateSubmission, def, { ...basic(), [uid(31)]: value }, {}, uid(31));
  }
});

test('tanggal harus tanggal kalender ISO tanpa zona waktu', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(question(30, 'date'));
  for (const value of ['2024-02-29', '2000-02-29', '0001-01-01']) {
    assert.equal(validateSubmission(def, { ...basic(), [uid(30)]: value }, {}).ok, true);
  }
  for (const value of ['2025-02-29', '1900-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00', '0000-01-01', '2026-1-01', '2026-01-01Z', '2026-01-01T00:00:00Z']) {
    invalidField(validateSubmission, def, { ...basic(), [uid(30)]: value }, {}, uid(30));
  }
});

test('file wajib hanya menerima metadata yang terverifikasi, tanpa path', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(question(30, 'file', { required: true }));
  invalidField(validateSubmission, def, basic(), {}, uid(30));
  invalidField(validateSubmission, def, { ...basic(), [uid(30)]: 'private/path.pdf' }, {}, uid(30));
  const hiddenPath = Object.defineProperty(pdf(1), 'storage_path', { value: 'private/path.pdf' });
  for (const value of ['private/path.pdf', [], {}, { ...pdf(1), path: 'private/path.pdf' }, { ...pdf(1), storage_path: 'private/path.pdf' }, hiddenPath]) {
    invalidField(validateSubmission, def, basic(), { [uid(30)]: value }, uid(30));
  }
  const result = validateSubmission(def, basic(), { [uid(30)]: pdf(5 * mib), [uid(16)]: png(2 * mib), [uid(17)]: jpeg(5 * mib) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.normalized.files, { [uid(30)]: pdf(5 * mib), [uid(16)]: png(2 * mib), [uid(17)]: jpeg(5 * mib) });
  assert.equal(Object.hasOwn(result.normalized.answers, uid(30)), false);
});

test('jenis dan byte aktual diperiksa per file, termasuk batas khusus pas foto', () => {
  const { validateSubmission } = loadValidator();
  for (const [id, meta] of [
    [uid(16), pdf(1)], [uid(16), jpeg(2 * mib + 1)], [uid(17), png(5 * mib + 1)],
    [uid(30), pdf(5 * mib + 1)], [uid(30), { mime_type: 'image/gif', size_bytes: 10 }],
    ...[0, -1, 1.5, NaN, Infinity, '1'].map((n) => [uid(30), pdf(n)]),
  ]) invalidField(validateSubmission, definition(question(30, 'file')), basic(), { [id]: meta }, id);
});

test('lampiran luar lingkup ditolak dan batas jumlah serta total byte berlaku', () => {
  const { validateSubmission } = loadValidator();
  const def = definition(...Array.from({ length: 9 }, (_, i) => question(30 + i, 'file')), question(50, 'file', { archived_at: archived }));
  for (const id of [uid(10), uid(50), uid(99), '__proto__']) {
    assert.equal(validateSubmission(def, basic(), { [id]: pdf(1) }).ok, false);
  }
  const files = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [uid(30 + i), pdf(1)]));
  assert.equal(validateSubmission(def, basic(), files).ok, true);
  assert.equal(validateSubmission(def, basic(), { ...files, [uid(38)]: pdf(1) }).ok, false);
  const hiddenNinth = Object.defineProperty({ ...files }, uid(38), { value: pdf(1) });
  assert.equal(validateSubmission(def, basic(), hiddenNinth).ok, false);
  const large = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [uid(30 + i), pdf(5 * mib)]));
  assert.equal(validateSubmission(def, basic(), large).ok, true);
  assert.equal(validateSubmission(def, basic(), { ...large, [uid(34)]: pdf(1) }).ok, false);
});

test('sel Excel tidak mengaktifkan rumus setelah spasi atau karakter kontrol', () => {
  const { sanitizeSpreadsheetCell } = loadValidator();
  for (const formula of ['=1+1', '\t +1', ' \n-2', '\u0000\u0085\u200b@uji', '\ufeff=1']) {
    assert.equal(sanitizeSpreadsheetCell(formula), `'${formula}`);
  }
  for (const plain of ['', ' Nama Uji ', 'catatan = teks', "'=1"]) assert.equal(sanitizeSpreadsheetCell(plain), plain);
});
