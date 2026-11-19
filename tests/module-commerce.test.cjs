/**
 * tests/module-commerce.test.cjs
 * 
 * Unit test suite for pure domain models, validators, and quote calculation engine
 * in src/lib/module-commerce.ts.
 * 
 * Executes offline using Node.js built-in `node:test` and `node:assert/strict`.
 * Zero network, zero database connection, zero secrets.
 */

'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')

// 1. Transpile TypeScript module dynamically
function loadTsModule(relativePath) {
  const fullPath = path.resolve(__dirname, '..', relativePath)
  const source = fs.readFileSync(fullPath, 'utf8')
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  })

  const m = { exports: {} }
  const wrapper = new Function('module', 'exports', 'require', result.outputText)
  wrapper(m, m.exports, require)
  return m.exports
}

const domain = loadTsModule('src/lib/module-commerce.ts')

// ============================================================================
// SUITE 1: UUID Validation and Normalization
// ============================================================================

test('SUITE 1: UUID Validation and Normalization', async (t) => {
  await t.test('1.1 Valid UUID v4 and v1 pass validation', () => {
    assert.strictEqual(domain.isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true)
    assert.strictEqual(domain.isValidUuid('c81d4e2e-bcf2-11e6-869b-7df92533d2db'), true)
    assert.strictEqual(domain.isValidUuid('550E8400-E29B-41D4-A716-446655440000'), true) // uppercase
  })

  await t.test('1.2 normalizeUuid trims and converts to lowercase', () => {
    const input = '  550E8400-E29B-41D4-A716-446655440000  '
    assert.strictEqual(domain.normalizeUuid(input), '550e8400-e29b-41d4-a716-446655440000')
  })

  await t.test('1.3 Invalid UUID strings and non-strings fail validation', () => {
    assert.strictEqual(domain.isValidUuid('not-a-uuid'), false)
    assert.strictEqual(domain.isValidUuid('550e8400-e29b-41d4-a716-44665544000'), false) // short
    assert.strictEqual(domain.isValidUuid(''), false)
    assert.strictEqual(domain.isValidUuid(null), false)
    assert.strictEqual(domain.isValidUuid(12345), false)
    assert.strictEqual(domain.isValidUuid({}), false)
  })

  await t.test('1.4 normalizeUuid throws descriptive error on malformed UUID', () => {
    assert.throws(
      () => domain.normalizeUuid('invalid-uuid', 'Modul ID'),
      /Modul ID format tidak valid/
    )
    assert.throws(
      () => domain.normalizeUuid(null, 'Modul ID'),
      /Modul ID harus berupa string UUID yang valid/
    )
  })
})

// ============================================================================
// SUITE 2: Integer IDR Safe-Integer Price Validation
// ============================================================================

test('SUITE 2: Integer IDR Safe-Integer Price Validation', async (t) => {
  await t.test('2.1 Valid positive safe integer IDR prices pass', () => {
    assert.strictEqual(domain.isValidModulePrice(1), true)
    assert.strictEqual(domain.isValidModulePrice(50_000), true)
    assert.strictEqual(domain.isValidModulePrice(150_000), true)
    assert.strictEqual(domain.isValidModulePrice(1_000_000_000), true)
    assert.strictEqual(domain.validateModulePrice(250_000), 250_000)
  })

  await t.test('2.2 Floats and decimal numbers are rejected (no currency floats)', () => {
    assert.strictEqual(domain.isValidModulePrice(150_000.5), false)
    assert.strictEqual(domain.isValidModulePrice(0.1), false)
    assert.throws(
      () => domain.validateModulePrice(99.99),
      /harus berupa bilangan bulat positif aman/
    )
  })

  await t.test('2.3 Zero, negative numbers, NaN, and Infinity are rejected', () => {
    assert.strictEqual(domain.isValidModulePrice(0), false)
    assert.strictEqual(domain.isValidModulePrice(-50_000), false)
    assert.strictEqual(domain.isValidModulePrice(NaN), false)
    assert.strictEqual(domain.isValidModulePrice(Infinity), false)
    assert.strictEqual(domain.isValidModulePrice(-Infinity), false)

    assert.throws(() => domain.validateModulePrice(0), /harus lebih besar dari 0 IDR/)
    assert.throws(() => domain.validateModulePrice(-100), /harus lebih besar dari 0 IDR/)
    assert.throws(() => domain.validateModulePrice(NaN), /harus berupa bilangan bulat positif aman/)
  })

  await t.test('2.4 String numbers are strictly rejected (no string coercion)', () => {
    assert.strictEqual(domain.isValidModulePrice('150000'), false)
    assert.throws(
      () => domain.validateModulePrice('150000'),
      /harus berupa bilangan bulat positif aman/
    )
  })

  await t.test('2.5 Prices exceeding MAX_MODULE_PRICE_IDR are rejected', () => {
    const tooHigh = domain.MODULE_COMMERCE_BOUNDS.MAX_MODULE_PRICE_IDR + 1
    assert.strictEqual(domain.isValidModulePrice(tooHigh), false)
    assert.throws(
      () => domain.validateModulePrice(tooHigh),
      /melebihi batas maksimum/
    )
  })

  await t.test('2.6 Non-safe integers are rejected', () => {
    const unsafeInt = 9007199254740992 // Number.MAX_SAFE_INTEGER + 1
    assert.strictEqual(domain.isValidModulePrice(unsafeInt), false)
    assert.throws(
      () => domain.validateModulePrice(unsafeInt),
      /harus berupa bilangan bulat positif aman/
    )
  })
})

// ============================================================================
// SUITE 3: Input Bounds and Format Validation
// ============================================================================

test('SUITE 3: Input Bounds and Format Validation', async (t) => {
  await t.test('3.1 Title validation: trims, bounds 1..255', () => {
    assert.strictEqual(domain.validateModuleTitle('  Modul 1: Pengenalan  '), 'Modul 1: Pengenalan')
    assert.throws(() => domain.validateModuleTitle(''), /tidak boleh kosong/)
    assert.throws(() => domain.validateModuleTitle('   '), /tidak boleh kosong/)
    assert.throws(() => domain.validateModuleTitle(null), /harus berupa teks/)
    assert.throws(() => domain.validateModuleTitle('a'.repeat(256)), /tidak boleh melebihi 255/)
  })

  await t.test('3.2 Description validation: nullable, bounds <= 5000', () => {
    assert.strictEqual(domain.validateModuleDescription(null), null)
    assert.strictEqual(domain.validateModuleDescription(''), null)
    assert.strictEqual(domain.validateModuleDescription('  '), null)
    assert.strictEqual(domain.validateModuleDescription('Deskripsi ringkas'), 'Deskripsi ringkas')
    assert.throws(() => domain.validateModuleDescription('a'.repeat(5001)), /tidak boleh melebihi 5000/)
  })

  await t.test('3.3 Sort order validation: integer >= 0, bounds <= 1_000_000', () => {
    assert.strictEqual(domain.validateSortOrder(0), 0)
    assert.strictEqual(domain.validateSortOrder(10), 10)
    assert.throws(() => domain.validateSortOrder(-1), /tidak boleh negatif/)
    assert.throws(() => domain.validateSortOrder(1.5), /harus berupa bilangan bulat/)
    assert.throws(() => domain.validateSortOrder(1_000_001), /melebihi batas maksimum/)
  })

  await t.test('3.4 Video URL validation: nullable, valid http/https URL, bounds <= 2048', () => {
    assert.strictEqual(domain.validateVideoUrl(null), null)
    assert.strictEqual(domain.validateVideoUrl(''), null)
    assert.strictEqual(domain.validateVideoUrl('https://example.com/video.mp4'), 'https://example.com/video.mp4')
    assert.throws(() => domain.validateVideoUrl('javascript:alert(1)'), /harus menggunakan protokol http atau https/)
    assert.throws(() => domain.validateVideoUrl('not-a-valid-url'), /tidak memiliki format URL yang valid/)
  })

  await t.test('3.5 Video URL rejects userinfo credentials', () => {
    assert.throws(
      () => domain.validateVideoUrl('https://user:pass@example.com/video.mp4'),
      /tidak boleh mengandung kredensial/
    )
  })

  await t.test('3.6 Selection cap validated BEFORE normalization', () => {
    const tooMany = Array.from({ length: 51 }, () => 'invalid-will-not-reach-normalization')
    assert.throws(
      () => domain.calculateModuleQuote({
        programId: '550e8400-e29b-41d4-a716-446655440000',
        moduleIds: tooMany,
        catalogModules: [],
      }),
      /Jumlah modul yang dipilih melebihi batas maksimum \(50\)/
    )
  })
})

// ============================================================================
// SUITE 4: Pure Quote Calculation Engine
// ============================================================================

test('SUITE 4: Pure Quote Calculation Engine', async (t) => {
  const programId = '550e8400-e29b-41d4-a716-446655440000'
  const otherProgId = '660e8400-e29b-41d4-a716-446655440000'

  const mod1 = '11111111-1111-4111-a111-111111111111'
  const mod2 = '22222222-2222-4222-a222-222222222222'
  const mod3 = '33333333-3333-4333-a333-333333333333'
  const modUnpub = '44444444-4444-4444-a444-444444444444'
  const modCrossProg = '55555555-5555-4555-a555-555555555555'

  const mockCatalog = [
    { id: mod1, program_id: programId, title: 'Modul A: Dasar', price_idr: 150_000, sort_order: 1, is_published: true },
    { id: mod2, program_id: programId, title: 'Modul B: Lanjutan', price_idr: 250_000, sort_order: 2, is_published: true },
    { id: mod3, program_id: programId, title: 'Modul C: Proyek', price_idr: 300_000, sort_order: 3, is_published: true },
    { id: modUnpub, program_id: programId, title: 'Modul D: Draft', price_idr: 100_000, sort_order: 4, is_published: false },
    { id: modCrossProg, program_id: otherProgId, title: 'Modul E: Program Lain', price_idr: 200_000, sort_order: 1, is_published: true },
  ]

  await t.test('4.1 Sum of 2 selected modules calculates exact IDR sum', () => {
    const quote = domain.calculateModuleQuote({
      programId,
      moduleIds: [mod1, mod2],
      catalogModules: mockCatalog,
    })

    assert.strictEqual(quote.programId, programId)
    assert.strictEqual(quote.itemCount, 2)
    assert.strictEqual(quote.totalAmountIdr, 400_000) // 150_000 + 250_000
    assert.strictEqual(quote.items.length, 2)
    assert.strictEqual(quote.items[0].moduleId, mod1)
    assert.strictEqual(quote.items[0].priceIdr, 150_000)
    assert.strictEqual(quote.items[1].moduleId, mod2)
    assert.strictEqual(quote.items[1].priceIdr, 250_000)
  })

  await t.test('4.2 Sum of 3 selected modules calculates exact IDR sum', () => {
    const quote = domain.calculateModuleQuote({
      programId,
      moduleIds: [mod3, mod1, mod2], // out of order input
      catalogModules: mockCatalog,
    })

    assert.strictEqual(quote.itemCount, 3)
    assert.strictEqual(quote.totalAmountIdr, 700_000) // 150_000 + 250_000 + 300_000
    // Verify deterministic sorting by sort_order
    assert.strictEqual(quote.items[0].moduleId, mod1)
    assert.strictEqual(quote.items[1].moduleId, mod2)
    assert.strictEqual(quote.items[2].moduleId, mod3)
  })

  await t.test('4.3 Rejects empty selection', () => {
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [],
        catalogModules: mockCatalog,
      }),
      /Pilihan modul tidak boleh kosong/
    )
  })

  await t.test('4.4 Rejects duplicate module selections', () => {
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1, mod1],
        catalogModules: mockCatalog,
      }),
      /Modul duplikat terdeteksi dalam pilihan/
    )
  })

  await t.test('4.5 Rejects unknown module IDs not in catalog', () => {
    const unknownMod = '99999999-9999-4999-a999-999999999999'
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1, unknownMod],
        catalogModules: mockCatalog,
      }),
      /tidak ditemukan dalam katalog program/
    )
  })

  await t.test('4.6 Rejects inactive / unpublished modules', () => {
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1, modUnpub],
        catalogModules: mockCatalog,
      }),
      /tidak aktif atau belum dipublikasikan/
    )
  })

  await t.test('4.7 Rejects cross-program module selection', () => {
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1, modCrossProg],
        catalogModules: mockCatalog,
      }),
      /bukan bagian dari program yang dipilih/
    )
  })

  await t.test('4.8 Rejects already-owned module selection', () => {
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1, mod2],
        catalogModules: mockCatalog,
        ownedModuleIds: [mod2], // user already owns mod2
      }),
      /sudah dimiliki oleh pengguna/
    )
  })

  await t.test('4.9 Deep immutability: quote snapshot is frozen', () => {
    const quote = domain.calculateModuleQuote({
      programId,
      moduleIds: [mod1, mod2],
      catalogModules: mockCatalog,
    })

    assert.strictEqual(Object.isFrozen(quote), true)
    assert.strictEqual(Object.isFrozen(quote.items), true)
    assert.strictEqual(Object.isFrozen(quote.items[0]), true)

    // Attempting to mutate in strict mode must throw TypeError
    assert.throws(() => {
      quote.totalAmountIdr = 0
    }, TypeError)

    assert.throws(() => {
      quote.items.push({ moduleId: 'foo', title: 'bar', priceIdr: 0, sortOrder: 0 })
    }, TypeError)
  })

  await t.test('4.10 Enforces MAX_MODULE_PRICE_IDR bound on catalog items', () => {
    const hugePriceCatalog = [
      { id: mod1, program_id: programId, title: 'Modul Safe', price_idr: 2_000_000_000, sort_order: 1, is_published: true },
    ]

    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1],
        catalogModules: hugePriceCatalog,
      }),
      /melebihi batas maksimum 1000000000 IDR/
    )
  })

  await t.test('4.11 Rejects duplicate catalog module IDs (Probe 13)', () => {
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1],
        catalogModules: [
          mockCatalog[0],
          { ...mockCatalog[0], price_idr: 100_000 },
        ],
      }),
      /Data katalog ambigu: ID modul duplikat terdeteksi/
    )
  })

  await t.test('4.12 Rejects non-boolean publication status in catalog (Probe 14)', () => {
    assert.throws(
      () => domain.calculateModuleQuote({
        programId,
        moduleIds: [mod1],
        catalogModules: [
          { ...mockCatalog[0], is_published: 'false' },
        ],
      }),
      /Status publikasi modul.*harus berupa boolean eksplisit/
    )
  })

  await t.test('4.13 Equal sort_order items sorted deterministically by UUID tiebreaker', () => {
    const lowUuid = '11111111-1111-4111-a111-111111111111'
    const highUuid = '22222222-2222-4222-a222-222222222222'

    const tieCatalog = [
      { id: highUuid, program_id: programId, title: 'Modul High', price_idr: 100_000, sort_order: 1, is_published: true },
      { id: lowUuid, program_id: programId, title: 'Modul Low', price_idr: 100_000, sort_order: 1, is_published: true },
    ]

    const quote = domain.calculateModuleQuote({
      programId,
      moduleIds: [highUuid, lowUuid],
      catalogModules: tieCatalog,
    })

    assert.strictEqual(quote.items[0].moduleId, lowUuid)
    assert.strictEqual(quote.items[1].moduleId, highUuid)
  })
})
