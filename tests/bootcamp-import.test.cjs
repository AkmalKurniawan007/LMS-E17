const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const XLSX = require('xlsx');

const filename = path.resolve(__dirname, '../src/lib/bootcamp-import.ts');
let validator;
function loadValidator() {
  if (validator) return validator;
  assert.ok(fs.existsSync(filename), 'Modul validasi impor Bootcamp belum dibuat');
  const result = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.deepEqual(result.diagnostics, []);
  const mod = new Module(filename, module);
  mod._compile(result.outputText, filename);
  return validator = mod.exports;
}

const valid = {
  email: 'uji@example.test', full_name: 'Nama Uji', whatsapp: '081234567890',
  domisili: 'Kota Uji', status: 'Pelajar', instansi: '',
};
const statuses = ['Pelajar', 'Mahasiswa', 'Fresh Graduate', 'Karyawan', 'Umum'];

test('normalisasi header dan isian mengembalikan hanya kolom impor', () => {
  const { BOOTCAMP_STATUS_OPTIONS, BOOTCAMP_IMPORT_COLUMNS, parseBootcampRows } = loadValidator();
  assert.deepEqual(BOOTCAMP_STATUS_OPTIONS, statuses);
  assert.deepEqual(BOOTCAMP_IMPORT_COLUMNS, ['email', 'full_name', 'whatsapp', 'domisili', 'status', 'instansi']);
  const record = Object.freeze({
    ' EMAIL ': ' Uji@Example.TEST ', 'FULL _ Name': ' Nama Uji ', WhatsApp: ' +62 812-3456-7890 ',
    ' Domisili ': ' Kota Uji ', Status: ' fresh graduate ', 'InSTansi ': ' Kampus Uji ', abaikan: true,
  });
  assert.deepEqual(parseBootcampRows([record]), {
    rows: [{ ...valid, row: 2, whatsapp: '+6281234567890', status: 'Fresh Graduate', instansi: 'Kampus Uji' }],
    errors: [],
  });
});

test('tanpa header wajib hanya ada satu kesalahan tingkat file; instansi tidak wajib', () => {
  const { parseBootcampRows } = loadValidator();
  const missing = parseBootcampRows([{ email: 'salah' }, { email: 'juga-salah' }]);
  assert.deepEqual(missing.rows, []);
  assert.equal(missing.errors.length, 1);
  assert.equal(missing.errors[0].row, 0);
  assert.match(missing.errors[0].message, /full_name.*whatsapp.*domisili.*status/);
  const { instansi, ...noInstitution } = valid;
  assert.deepEqual(parseBootcampRows([noInstitution]), { rows: [{ ...valid, row: 2 }], errors: [] });
  assert.deepEqual(parseBootcampRows([]), { rows: [], errors: [] });
});

test('header yang sama setelah normalisasi menolak seluruh file', () => {
  const { parseBootcampRows } = loadValidator();
  const result = parseBootcampRows([valid, { ...valid, ' EMAIL ': 'lain@example.test', 'Full Name': 'Nama Lain' }]);
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.errors.map(({ row, field }) => [row, field]), [[0, 'header']]);
  assert.match(result.errors[0].message, /ganda.*ubah nama atau hapus/i);
});

test('header nama impor berakhiran angka ditolak, termasuk header ganda dari SheetJS', () => {
  const { parseBootcampRows } = loadValidator();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['email', 'email', 'full_name', 'whatsapp', 'domisili', 'status'],
    [valid.email, 'lain@example.test', valid.full_name, valid.whatsapp, valid.domisili, valid.status],
  ]);
  for (const records of [
    XLSX.utils.sheet_to_json(sheet, { defval: '' }),
    [{ ...valid, email_1: 'lain@example.test' }],
    [{ ...valid, ' FULL Name _ 2 ': '' }],
    [{ ...valid, instansi_12: 'Kampus' }],
  ]) {
    const result = parseBootcampRows(records);
    assert.deepEqual(result.rows, []);
    assert.deepEqual(result.errors.map(({ row, field }) => [row, field]), [[0, 'header']]);
    assert.match(result.errors[0].message, /ganda.*ubah nama atau hapus/i);
  }
  assert.match(parseBootcampRows([{ ...valid, email_1: '' }]).errors[0].message, /email_1/);
  assert.equal(parseBootcampRows([{ ...valid, catatan_2: 'abaikan' }]).rows.length, 1);
});

test('SheetJS mempertahankan nomor baris asli dan memulihkan nol awal WhatsApp numerik', () => {
  const { parseBootcampRows } = loadValidator();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['email', 'full_name', 'whatsapp', 'domisili', 'status', 'instansi'],
    [valid.email, valid.full_name, 81234567890, valid.domisili, ' karyawan '],
    [],
    ['salah', valid.full_name, valid.whatsapp, valid.domisili, 'Umum'],
  ]);
  const result = parseBootcampRows(XLSX.utils.sheet_to_json(sheet, { defval: '' }));
  assert.deepEqual(result.rows, [{ ...valid, row: 2, status: 'Karyawan' }]);
  assert.deepEqual(result.errors.map(({ row, field }) => [row, field]), [[4, 'email']]);
});

test('kolom biasa __rowNum__ tidak menentukan nomor baris', () => {
  const { parseBootcampRows } = loadValidator();
  const result = parseBootcampRows([{ ...valid, email: 'salah', __rowNum__: 999 }]);
  assert.deepEqual(result.errors.map(({ row, field }) => [row, field]), [[2, 'email']]);
});

test('record bukan objek dilaporkan sebagai kesalahan baris meski tidak ada record lain', () => {
  const { parseBootcampRows } = loadValidator();
  const result = parseBootcampRows([42, null]);
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.errors.map(({ row, field }) => [row, field]), [[2, 'row'], [3, 'row']]);
});

test('baris kosong diabaikan tanpa mengubah nomor baris biasa', () => {
  const { parseBootcampRows } = loadValidator();
  const blank = { email: ' ', full_name: '', whatsapp: '', domisili: '', status: '', instansi: '', catatan: 'abaikan' };
  assert.deepEqual(parseBootcampRows([blank, {}, { ...valid, status: ' mahasiswa ' }]), {
    rows: [{ ...valid, row: 4, status: 'Mahasiswa' }], errors: [],
  });
});

test('email ganda dilaporkan hanya pada kemunculan berikutnya setelah dinormalisasi', () => {
  const { parseBootcampRows } = loadValidator();
  const result = parseBootcampRows([valid, { ...valid, email: ' UJI@example.TEST ' }, { ...valid, email: 'lain@example.test' }]);
  assert.deepEqual(result.rows.map(({ row }) => row), [2, 4]);
  assert.deepEqual(result.errors.map(({ row, field }) => [row, field]), [[3, 'email']]);
  assert.match(result.errors[0].message, /ganda/);
});

test('memvalidasi setiap kolom dan menolak seluruh baris jika ada kesalahan', () => {
  const { parseBootcampRows } = loadValidator();
  const result = parseBootcampRows([{
    email: 'a..b@example.test', full_name: ' ', whatsapp: '08123',
    domisili: 'x'.repeat(201), status: 'Alumni', instansi: 'y'.repeat(201),
  }, { ...valid, full_name: ' x'.repeat(100) + 'y ', domisili: 'd'.repeat(200), instansi: 'i'.repeat(200) }]);
  assert.deepEqual(result.rows.map(({ row }) => row), [3]);
  assert.deepEqual(result.errors.map(({ row, field }) => [row, field]), [
    [2, 'email'], [2, 'full_name'], [2, 'whatsapp'], [2, 'domisili'], [2, 'status'], [2, 'instansi'],
  ]);
  assert.equal(result.errors[4].message, `Status harus salah satu: ${statuses.join(', ')}`);
});

test('email menolak sintaks yang tidak aman dan panjang di atas 254', () => {
  const { parseBootcampRows } = loadValidator();
  const domain = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(60)}.t`;
  const limit = `${'x'.repeat(63)}@${domain}`;
  assert.equal(limit.length, 254);
  assert.equal(parseBootcampRows([{ ...valid, email: limit }]).rows.length, 1);
  for (const email of [`x${limit}`, 'a@@example.test', 'a@-example.test', 'a b@example.test', 'a@localhost']) {
    assert.deepEqual(parseBootcampRows([{ ...valid, email }]).errors.map(({ field }) => field), ['email']);
  }
  assert.equal(parseBootcampRows([{ ...valid, email: 'a.b+alias@example.test' }]).rows.length, 1);
});

test('WhatsApp hanya menerima awalan dan panjang yang ditentukan', () => {
  const { parseBootcampRows } = loadValidator();
  for (const whatsapp of ['6281234567', '08123456789012', 6281234567890]) {
    assert.equal(parseBootcampRows([{ ...valid, whatsapp }]).rows[0].whatsapp, String(whatsapp));
  }
  for (const whatsapp of ['81234567890', '08e12345678', '8.123456789e10', 81234567890.5, -81234567890, '081234567890123', '08123456']) {
    assert.deepEqual(parseBootcampRows([{ ...valid, whatsapp }]).errors.map(({ field }) => field), ['whatsapp'], String(whatsapp));
  }
});

test('WhatsApp teks hanya membuang spasi dan strip di antara digit', () => {
  const { parseBootcampRows } = loadValidator();
  for (const whatsapp of [
    '-081234567890', ' -6281234567890 ', '-+6281234567890', '081234567890-',
    '0812+34567890', '+ 6281234567890', '+-6281234567890', '.081234567890', '081234567890.',
    '08123456789.0', '0812.3456.7890',
  ]) {
    const result = parseBootcampRows([{ ...valid, whatsapp }]);
    assert.deepEqual(result.errors.map(({ field }) => field), ['whatsapp'], whatsapp);
    assert.deepEqual(result.rows, [], whatsapp);
  }
  for (const [whatsapp, expected] of [
    ['0812-3456-7890', '081234567890'], ['0812 3456 7890', '081234567890'],
    [' +62 812 - 3456-7890 ', '+6281234567890'],
  ]) {
    assert.equal(parseBootcampRows([{ ...valid, whatsapp }]).rows[0]?.whatsapp, expected);
  }
});

test('menolak karakter kontrol sebelum trim dan nilai bukan teks di kolom teks', () => {
  const { parseBootcampRows } = loadValidator();
  for (const [field, value] of [
    ['email', `${valid.email}\n`], ['full_name', '\0'], ['whatsapp', '0812\t34567890'],
    ['domisili', '\u0085kota'], ['status', 7], ['instansi', false],
  ]) {
    const result = parseBootcampRows([{ ...valid, [field]: value }]);
    assert.deepEqual(result.rows, []);
    assert.deepEqual(result.errors.map((error) => [error.row, error.field]), [[2, field]]);
  }
  assert.equal(parseBootcampRows([valid, 42]).errors[0].row, 3);
});

test('500 baris diterima, lebih dari 500 hanya menghasilkan satu kesalahan tingkat file', () => {
  const { MAX_BOOTCAMP_IMPORT_ROWS, parseBootcampRows } = loadValidator();
  assert.equal(MAX_BOOTCAMP_IMPORT_ROWS, 500);
  const records = Array.from({ length: 500 }, (_, i) => ({ ...valid, email: `uji${i}@example.test` }));
  const result = parseBootcampRows(records);
  assert.equal(result.rows.length, 500);
  assert.deepEqual(result.errors, []);
  const overflow = parseBootcampRows([...records, {}]);
  assert.deepEqual(overflow.rows, []);
  assert.equal(overflow.errors.length, 1);
  assert.equal(overflow.errors[0].row, 0);
  assert.match(overflow.errors[0].message, /500/);
});
