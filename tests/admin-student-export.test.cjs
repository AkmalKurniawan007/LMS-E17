const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')

const file = resolve(__dirname, '..', 'src/lib/admin-student-export.ts')
const lib = {}
new Function('require', 'exports', ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(require, lib)

test('bulan WIB: batas awal/akhir bulan dan tepi UTC', () => {
  assert.equal(lib.inJakartaMonth('2026-03-31T16:59:59Z', '2026-03'), true) // 23:59 WIB 31 Mar
  assert.equal(lib.inJakartaMonth('2026-03-31T16:30:00Z', '2026-03'), true) // 23:30 WIB hari terakhir
  assert.equal(lib.inJakartaMonth('2026-03-31T17:00:00Z', '2026-03'), false) // 00:00 WIB 1 Apr
  assert.equal(lib.inJakartaMonth('2026-03-31T17:00:00Z', '2026-04'), true)
  assert.equal(lib.inJakartaMonth('2026-02-28T17:00:00Z', '2026-03'), true) // 00:00 WIB 1 Mar
  assert.equal(lib.inJakartaMonth('2026-02-28T16:59:59Z', '2026-03'), false)
  assert.equal(lib.inJakartaMonth('2026-12-31T20:00:00Z', '2027-01'), true)
})

test('bulan berjalan WIB', () => {
  assert.equal(lib.currentJakartaMonth(new Date('2026-05-31T18:00:00Z')), '2026-06')
})

test('nilai: privat tidak kosong > umum > "-"', () => {
  assert.equal(lib.pickValue(' 0812 ', '0999'), '0812')
  assert.equal(lib.pickValue('  ', '0999'), '0999')
  assert.equal(lib.pickValue(null, undefined), '-')
  assert.equal(lib.pickValue('', '-'), '-')
})

const base = { userId: 'u1', name: 'A', email: 'a@x', phone: '081', batch: 'B1', status: 'Aktif', joinedAt: '1 Mar 2026', createdAt: '2026-03-10T00:00:00Z', domicile: 'Umum', institution: 'Inst Umum' }
const profiles = { u1: { phone: '0899', domicile: '', institution: 'Inst Privat', current_status: 'Mahasiswa' } }
const docs = { u1: { pas_foto: '2026-03-11T00:00:00Z' } }

test('baris export Bootcamp memuat kolom dokumen dan menggabungkan nilai', () => {
  const r = lib.buildExportRows([base, { ...base, userId: 'u2', createdAt: '2026-04-01T00:00:00Z' }], profiles, docs, 'bootcamp', '2026-03')
  assert.deepEqual(r.headers, ['Nama', 'Email', 'WhatsApp', 'Domisili', 'Status Saat Ini', 'Instansi', 'Batch', 'Status Kepesertaan', 'Tanggal Daftar', 'Pas Foto', 'Ijazah'])
  assert.deepEqual(r.rows, [['A', 'a@x', '0899', 'Umum', 'Mahasiswa', 'Inst Privat', 'B1', 'Aktif', '1 Mar 2026', 'Sudah', 'Belum']])
})

test('kelompok non-Bootcamp tanpa kolom dokumen; bulan kosong -> rows kosong', () => {
  const r = lib.buildExportRows([base], {}, {}, 'course', '2026-03')
  assert.equal(r.headers.length, 9)
  assert.deepEqual(r.rows[0], ['A', 'a@x', '081', 'Umum', '-', 'Inst Umum', 'B1', 'Aktif', '1 Mar 2026'])
  assert.deepEqual(lib.buildExportRows([base], {}, {}, 'course', '2026-01').rows, [])
})
