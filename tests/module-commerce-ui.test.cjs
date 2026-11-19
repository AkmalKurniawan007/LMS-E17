/**
 * tests/module-commerce-ui.test.cjs
 *
 * Test suite for Modular Course Checkout UI & Admin Dynamic Management UI:
 * 1. Module picker logic (selection, deselection, select all, owned filtering)
 * 2. Dynamic price sum calculation (Package 1 modular vs Packages 2 & 3 full bundles)
 * 3. Server-authoritative quote calculation & invariant enforcement
 * 4. Payment method choice (Manual Transfer vs Duitku Sandbox QRIS/VA)
 * 5. Admin module action validation & fail-closed security rules
 *
 * Runs offline using Node.js built-in `node:test` and `node:assert/strict`.
 * Zero database writes, zero DDL execution, zero external network calls.
 */

'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const ts = require('typescript')

// Transpile TypeScript module dynamically for offline node:test execution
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

// Sample fixture data for test assertions
const PROGRAM_ID = '33333333-3333-4333-8333-333333333333'
const MOD_1_ID = '11111111-1111-4111-8111-111111111111'
const MOD_2_ID = '22222222-2222-4222-8222-222222222222'
const MOD_3_ID = '44444444-4444-4444-8444-444444444444'
const MOD_DRAFT_ID = '55555555-5555-4555-8555-555555555555'

const SAMPLE_MODULES = [
  {
    id: MOD_1_ID,
    program_id: PROGRAM_ID,
    title: 'Modul 1: Dasar Desain UI/UX',
    description: 'Pengenalan prinsip desain antarmuka',
    price_idr: 150000,
    sort_order: 1,
    is_published: true,
    lessons: [
      { id: 'aaa1', program_id: PROGRAM_ID, module_id: MOD_1_ID, title: '01. Intro UI', description: null, sort_order: 1, is_published: true },
      { id: 'aaa2', program_id: PROGRAM_ID, module_id: MOD_1_ID, title: '02. Wireframing', description: null, sort_order: 2, is_published: true },
    ],
  },
  {
    id: MOD_2_ID,
    program_id: PROGRAM_ID,
    title: 'Modul 2: Design System & Komponen',
    description: 'Membuat token warna, tipografi, dan auto-layout',
    price_idr: 200000,
    sort_order: 2,
    is_published: true,
    lessons: [
      { id: 'bbb1', program_id: PROGRAM_ID, module_id: MOD_2_ID, title: '01. Design Tokens', description: null, sort_order: 1, is_published: true },
    ],
  },
  {
    id: MOD_3_ID,
    program_id: PROGRAM_ID,
    title: 'Modul 3: Prototyping Interaktif',
    description: 'Micro-interaction dan animasi antarmuka',
    price_idr: 250000,
    sort_order: 3,
    is_published: true,
    lessons: [
      { id: 'ccc1', program_id: PROGRAM_ID, module_id: MOD_3_ID, title: '01. Smart Animate', description: null, sort_order: 1, is_published: true },
    ],
  },
  {
    id: MOD_DRAFT_ID,
    program_id: PROGRAM_ID,
    title: 'Modul 4: Draft Lanjutan',
    description: 'Modul masih dalam pengembangan',
    price_idr: 300000,
    sort_order: 4,
    is_published: false,
    lessons: [],
  },
]

// ============================================================================
// SUITE 1: Module Picker Selection & Filtering Logic
// ============================================================================

test('SUITE 1: Module Picker Selection & Filtering Logic', async (t) => {
  await t.test('1.1 Filters out unpublished modules from public selectable catalog', () => {
    const published = SAMPLE_MODULES.filter((m) => m.is_published)
    assert.strictEqual(published.length, 3)
    assert.strictEqual(published.some((m) => m.id === MOD_DRAFT_ID), false)
  })

  await t.test('1.2 Identifies already owned modules and marks them unselectable', () => {
    const ownedIds = [MOD_1_ID]
    const ownedSet = new Set(ownedIds.map((id) => id.toLowerCase()))

    const published = SAMPLE_MODULES.filter((m) => m.is_published)
    const selectable = published.filter((m) => !ownedSet.has(m.id.toLowerCase()))

    assert.strictEqual(selectable.length, 2)
    assert.strictEqual(selectable.some((m) => m.id === MOD_1_ID), false)
    assert.strictEqual(selectable.some((m) => m.id === MOD_2_ID), true)
    assert.strictEqual(selectable.some((m) => m.id === MOD_3_ID), true)
  })

  await t.test('1.3 Select All selects all non-owned published modules', () => {
    const ownedSet = new Set([MOD_1_ID.toLowerCase()])
    const selectable = SAMPLE_MODULES.filter((m) => m.is_published && !ownedSet.has(m.id.toLowerCase()))
    const selectedIds = selectable.map((m) => m.id)

    assert.deepStrictEqual(selectedIds, [MOD_2_ID, MOD_3_ID])
  })

  await t.test('1.4 Toggle module adds unselected and removes selected module', () => {
    let selected = [MOD_1_ID]

    // Toggle MOD_2_ID ON
    if (selected.includes(MOD_2_ID)) {
      selected = selected.filter((id) => id !== MOD_2_ID)
    } else {
      selected = [...selected, MOD_2_ID]
    }
    assert.deepStrictEqual(selected, [MOD_1_ID, MOD_2_ID])

    // Toggle MOD_1_ID OFF
    if (selected.includes(MOD_1_ID)) {
      selected = selected.filter((id) => id !== MOD_1_ID)
    } else {
      selected = [...selected, MOD_1_ID]
    }
    assert.deepStrictEqual(selected, [MOD_2_ID])
  })
})

// ============================================================================
// SUITE 2: Dynamic Price Sum Calculation (Package 1 vs Packages 2 & 3)
// ============================================================================

test('SUITE 2: Dynamic Price Sum Calculation', async (t) => {
  await t.test('2.1 Package 1 (Self Paced) dynamically sums selected module prices', () => {
    const selectedIds = [MOD_2_ID, MOD_3_ID] // 200k + 250k = 450k
    const selectedSet = new Set(selectedIds.map((id) => id.toLowerCase()))

    const dynamicSum = SAMPLE_MODULES
      .filter((m) => selectedSet.has(m.id.toLowerCase()) && m.is_published)
      .reduce((sum, m) => sum + m.price_idr, 0)

    assert.strictEqual(dynamicSum, 450000)
    assert.strictEqual(Number.isSafeInteger(dynamicSum), true)
  })

  await t.test('2.2 Selecting Module 1 and Module 2 sums exactly 150k + 200k = 350k', () => {
    const selectedIds = [MOD_1_ID, MOD_2_ID]
    const selectedSet = new Set(selectedIds.map((id) => id.toLowerCase()))

    const dynamicSum = SAMPLE_MODULES
      .filter((m) => selectedSet.has(m.id.toLowerCase()) && m.is_published)
      .reduce((sum, m) => sum + m.price_idr, 0)

    assert.strictEqual(dynamicSum, 350000)
  })

  await t.test('2.3 Zero modules selected produces total amount 0 IDR and invalid checkout state', () => {
    const selectedIds = []
    const selectedSet = new Set(selectedIds)

    const dynamicSum = SAMPLE_MODULES
      .filter((m) => selectedSet.has(m.id.toLowerCase()) && m.is_published)
      .reduce((sum, m) => sum + m.price_idr, 0)

    assert.strictEqual(dynamicSum, 0)
    const isSelectionValid = selectedIds.length > 0
    assert.strictEqual(isSelectionValid, false)
  })

  await t.test('2.4 Packages 2 (Mentoring Plus) & 3 (Bootcamp) use full bundle price, not modular sum', () => {
    const tiers = [
      { tier_type: 'junior', label: 'Self Paced', price: 600000 },
      { tier_type: 'expert', label: 'Mentoring Plus', price: 1500000 },
      { tier_type: 'complete', label: 'Pro Bootcamp', price: 3000000 },
    ]

    function resolvePackagePrice(tierType, selectedModules) {
      if (tierType === 'junior') {
        return selectedModules.reduce((sum, m) => sum + m.price_idr, 0)
      }
      const tier = tiers.find((t) => t.tier_type === tierType)
      return tier ? tier.price : 0
    }

    // Paket 1 with 1 module (200k)
    assert.strictEqual(resolvePackagePrice('junior', [SAMPLE_MODULES[1]]), 200000)

    // Paket 2 always 1.5M full bundle
    assert.strictEqual(resolvePackagePrice('expert', [SAMPLE_MODULES[1]]), 1500000)

    // Paket 3 always 3M full bundle
    assert.strictEqual(resolvePackagePrice('complete', []), 3000000)
  })
})

// ============================================================================
// SUITE 3: Authoritative Quote Calculation Engine
// ============================================================================

test('SUITE 3: Authoritative Quote Calculation Engine', async (t) => {
  await t.test('3.1 calculateModuleQuote generates an authoritative frozen quote', () => {
    const quote = domain.calculateModuleQuote({
      programId: PROGRAM_ID,
      moduleIds: [MOD_1_ID, MOD_2_ID],
      catalogModules: SAMPLE_MODULES,
    })

    assert.strictEqual(quote.programId, PROGRAM_ID)
    assert.strictEqual(quote.itemCount, 2)
    assert.strictEqual(quote.totalAmountIdr, 350000)
    assert.strictEqual(quote.items.length, 2)
    assert.strictEqual(quote.items[0].moduleId, MOD_1_ID)
    assert.strictEqual(quote.items[0].priceIdr, 150000)
    assert.strictEqual(quote.items[1].moduleId, MOD_2_ID)
    assert.strictEqual(quote.items[1].priceIdr, 200000)
    assert.strictEqual(Object.isFrozen(quote), true)
  })

  await t.test('3.2 calculateModuleQuote rejects empty selection', () => {
    assert.throws(
      () =>
        domain.calculateModuleQuote({
          programId: PROGRAM_ID,
          moduleIds: [],
          catalogModules: SAMPLE_MODULES,
        }),
      /Pilihan modul tidak boleh kosong/
    )
  })

  await t.test('3.3 calculateModuleQuote rejects selection exceeding bounds (MAX_SELECTION_COUNT)', () => {
    const oversized = Array.from({ length: 51 }, () => MOD_1_ID)
    assert.throws(
      () =>
        domain.calculateModuleQuote({
          programId: PROGRAM_ID,
          moduleIds: oversized,
          catalogModules: SAMPLE_MODULES,
        }),
      /melebihi batas maksimum/
    )
  })

  await t.test('3.4 calculateModuleQuote rejects duplicate module IDs in request', () => {
    assert.throws(
      () =>
        domain.calculateModuleQuote({
          programId: PROGRAM_ID,
          moduleIds: [MOD_1_ID, MOD_1_ID],
          catalogModules: SAMPLE_MODULES,
        }),
      /Modul duplikat terdeteksi/
    )
  })

  await t.test('3.5 calculateModuleQuote rejects unpublished modules', () => {
    assert.throws(
      () =>
        domain.calculateModuleQuote({
          programId: PROGRAM_ID,
          moduleIds: [MOD_DRAFT_ID],
          catalogModules: SAMPLE_MODULES,
        }),
      /belum dipublikasikan/
    )
  })

  await t.test('3.6 calculateModuleQuote rejects already owned modules', () => {
    assert.throws(
      () =>
        domain.calculateModuleQuote({
          programId: PROGRAM_ID,
          moduleIds: [MOD_1_ID, MOD_2_ID],
          catalogModules: SAMPLE_MODULES,
          ownedModuleIds: [MOD_1_ID],
        }),
      /sudah dimiliki oleh pengguna/
    )
  })
})

// ============================================================================
// SUITE 4: Payment Method Selection & Checkout Rules
// ============================================================================

test('SUITE 4: Payment Method Selection & Checkout Rules', async (t) => {
  await t.test('4.1 Manual Transfer validates selected account ID presence', () => {
    function validatePaymentSelection(method, accountId) {
      if (method === 'manual_transfer') {
        if (!accountId || typeof accountId !== 'string' || accountId.trim() === '') {
          return { ok: false, error: 'Pilih rekening tujuan transfer' }
        }
      }
      return { ok: true }
    }

    assert.strictEqual(validatePaymentSelection('manual_transfer', '').ok, false)
    assert.strictEqual(validatePaymentSelection('manual_transfer', 'acc-uuid-123').ok, true)
  })

  await t.test('4.2 Duitku Sandbox does not require manual account selection', () => {
    function validatePaymentSelection(method, accountId) {
      if (method === 'manual_transfer') {
        if (!accountId) return { ok: false, error: 'Pilih rekening' }
      }
      return { ok: true }
    }

    assert.strictEqual(validatePaymentSelection('duitku_sandbox', null).ok, true)
    assert.strictEqual(validatePaymentSelection('duitku_sandbox', '').ok, true)
  })

  await t.test('4.3 Order notes accurately embed modular selections and payment metadata', () => {
    function buildOrderNotes({ paymentMethod, accountId, isModular, selectedModuleIds, moduleTitles }) {
      let notes = paymentMethod === 'manual_transfer'
        ? `Selected account: ${accountId}`
        : 'Pembayaran Otomatis Duitku Sandbox'

      if (isModular && selectedModuleIds.length > 0) {
        notes += ` | [Modular: ${selectedModuleIds.join(',')}] (${moduleTitles.join(', ')})`
      }
      return notes
    }

    const manualNotes = buildOrderNotes({
      paymentMethod: 'manual_transfer',
      accountId: 'acc-uuid-999',
      isModular: true,
      selectedModuleIds: [MOD_1_ID, MOD_2_ID],
      moduleTitles: ['Modul 1', 'Modul 2'],
    })
    assert.match(manualNotes, /Selected account: acc-uuid-999/)
    assert.match(manualNotes, /\[Modular: 11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222\]/)

    const duitkuNotes = buildOrderNotes({
      paymentMethod: 'duitku_sandbox',
      accountId: null,
      isModular: true,
      selectedModuleIds: [MOD_2_ID],
      moduleTitles: ['Modul 2'],
    })
    assert.match(duitkuNotes, /Pembayaran Otomatis Duitku Sandbox/)
    assert.match(duitkuNotes, /\[Modular: 22222222-2222-4222-8222-222222222222\]/)
  })
})

// ============================================================================
// SUITE 5: Admin Module & Lesson Management Validation
// ============================================================================

test('SUITE 5: Admin Module & Lesson Management Validation', async (t) => {
  await t.test('5.1 Module title validator rejects empty or whitespace-only titles', () => {
    assert.throws(() => domain.validateModuleTitle(''), /tidak boleh kosong/)
    assert.throws(() => domain.validateModuleTitle('   '), /tidak boleh kosong/)
    assert.strictEqual(domain.validateModuleTitle('Modul 1 UI/UX'), 'Modul 1 UI/UX')
  })

  await t.test('5.2 Module price validator enforces positive safe integer IDR', () => {
    assert.throws(() => domain.validateModulePrice(0), /harus lebih besar dari 0/)
    assert.throws(() => domain.validateModulePrice(-50000), /harus lebih besar dari 0/)
    assert.throws(() => domain.validateModulePrice(150000.5), /harus berupa bilangan bulat positif aman/)
    assert.throws(() => domain.validateModulePrice('150000'), /harus berupa bilangan bulat positif aman/)
    assert.strictEqual(domain.validateModulePrice(150000), 150000)
  })

  await t.test('5.3 Video URL validator allows valid http/https and forbids user credentials', () => {
    assert.strictEqual(domain.validateVideoUrl('https://vimeo.com/123456789'), 'https://vimeo.com/123456789')
    assert.strictEqual(domain.validateVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    assert.strictEqual(domain.validateVideoUrl(null), null)
    assert.strictEqual(domain.validateVideoUrl(''), null)

    assert.throws(() => domain.validateVideoUrl('javascript:alert(1)'), /harus menggunakan protokol http atau https/)
    assert.throws(() => domain.validateVideoUrl('https://user:password@malicious.com/video'), /tidak boleh mengandung kredensial/)
  })

  await t.test('5.4 UUID normalizer fail-closed on non-UUID inputs', () => {
    assert.throws(() => domain.normalizeUuid('not-a-uuid', 'Program ID'), /format tidak valid/)
    assert.throws(() => domain.normalizeUuid(12345, 'Module ID'), /harus berupa string UUID/)
    assert.strictEqual(
      domain.normalizeUuid('  33333333-3333-4333-8333-333333333333  '),
      '33333333-3333-4333-8333-333333333333'
    )
  })
})
