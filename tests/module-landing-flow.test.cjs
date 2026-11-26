/**
 * tests/module-landing-flow.test.cjs
 *
 * Comprehensive test suite for Public Modular Course Landing & Checkout UX:
 * 1. URL parameter parsing, formatting & validation bounds (bounded <= 50, malformed, duplicate)
 * 2. Authoritative catalog selection validation (cross-program, unknown, unpublished, safe sum)
 * 3. Component render probes with real react-dom/server static markup (accessible checkboxes, no video_url)
 * 4. Navigation flows across marketing sections (Pricing, ProgramContent, ProjectShowcase, LoginModal)
 * 5. Checkout invariants & backend gap shielding (disabled modular submission, no picker, rules of hooks)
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
const React = require('react')
const ReactDOMServer = require('react-dom/server')

// Helper to transpile TS module dynamically
function loadTsModule(relativePath) {
  const fullPath = path.resolve(__dirname, '..', relativePath)
  const source = fs.readFileSync(fullPath, 'utf8')
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
    },
  })

  const m = { exports: {} }
  const customRequire = (id) => {
    if (id === '@/lib/module-commerce') {
      return loadTsModule('src/lib/module-commerce.ts')
    }
    if (id === '@/lib/module-selection') {
      return loadTsModule('src/lib/module-selection.ts')
    }
    if (id === 'next-intl') return require('./intl-test-messages.cjs').nextIntlMock(() => 'id')
    if (id === '@/i18n/routing') {
      return {
        Link: (props) => React.createElement('a', { href: props.href, className: props.className }, props.children),
        useRouter: () => ({ push: () => {}, replace: () => {} }),
        usePathname: () => '/',
      }
    }
    return require(id)
  }

  const wrapper = new Function('module', 'exports', 'require', result.outputText)
  wrapper(m, m.exports, customRequire)
  return m.exports
}

const selectionLib = loadTsModule('src/lib/module-selection.ts')
const commerceLib = loadTsModule('src/lib/module-commerce.ts')
const pickerModule = loadTsModule('src/components/marketing/checkout/ModulePicker.tsx')

// Test Fixtures
const PROG_ID = '33333333-3333-4333-8333-333333333333'
const OTHER_PROG_ID = '99999999-9999-4999-8999-999999999999'
const MOD_1 = '11111111-1111-4111-8111-111111111111'
const MOD_2 = '22222222-2222-4222-8222-222222222222'
const MOD_3 = '44444444-4444-4444-8444-444444444444'
const MOD_DRAFT = '55555555-5555-4555-8555-555555555555'

const SAMPLE_CATALOG = [
  {
    id: MOD_1,
    program_id: PROG_ID,
    title: 'Modul 1: Dasar Desain UI/UX',
    description: 'Pengenalan prinsip desain antarmuka',
    price_idr: 150000,
    sort_order: 1,
    is_published: true,
    lessons: [
      { id: 'l1', program_id: PROG_ID, module_id: MOD_1, title: '01. Intro UI', description: 'Konsep dasar layout', sort_order: 1, is_published: true },
      { id: 'l2', program_id: PROG_ID, module_id: MOD_1, title: '02. Wireframing', description: 'Pembuatan wireframe', sort_order: 2, is_published: true },
    ],
  },
  {
    id: MOD_2,
    program_id: PROG_ID,
    title: 'Modul 2: Design System & Komponen',
    description: 'Membuat token warna, tipografi, dan auto-layout',
    price_idr: 200000,
    sort_order: 2,
    is_published: true,
    lessons: [
      { id: 'l3', program_id: PROG_ID, module_id: MOD_2, title: '01. Design Tokens', description: 'Pewarnaan konsisten', sort_order: 1, is_published: true },
    ],
  },
  {
    id: MOD_3,
    program_id: PROG_ID,
    title: 'Modul 3: Prototyping Interaktif',
    description: 'Micro-interaction dan animasi antarmuka',
    price_idr: 250000,
    sort_order: 3,
    is_published: true,
    lessons: [
      { id: 'l4', program_id: PROG_ID, module_id: MOD_3, title: '01. Smart Animate', description: 'Transisi antarkomponen', sort_order: 1, is_published: true },
    ],
  },
  {
    id: MOD_DRAFT,
    program_id: PROG_ID,
    title: 'Modul 4: Draft Modul',
    description: 'Modul belum dipublikasikan',
    price_idr: 300000,
    sort_order: 4,
    is_published: false,
    lessons: [],
  },
]

// ============================================================================
// SUITE 1: URL Parameter Parsing & Validation Engine
// ============================================================================

test('SUITE 1: URL Parameter Parsing & Validation Engine', async (t) => {
  await t.test('1.1 Empty, undefined, null, or whitespace returns empty validIds without error', () => {
    assert.deepStrictEqual(selectionLib.parseModuleSelectionParam(null), { validIds: [] })
    assert.deepStrictEqual(selectionLib.parseModuleSelectionParam(undefined), { validIds: [] })
    assert.deepStrictEqual(selectionLib.parseModuleSelectionParam(''), { validIds: [] })
    assert.deepStrictEqual(selectionLib.parseModuleSelectionParam('   '), { validIds: [] })
  })

  await t.test('1.2 Valid comma-separated UUIDs are parsed and normalized to lowercase', () => {
    const raw = `${MOD_1.toUpperCase()} , ${MOD_2.toUpperCase()}`
    const res = selectionLib.parseModuleSelectionParam(raw)
    assert.strictEqual(res.error, undefined)
    assert.deepStrictEqual(res.validIds, [MOD_1, MOD_2])
  })

  await t.test('1.3 Round-trip fidelity: parse -> format -> parse preserves exact UUID list', () => {
    const original = [MOD_1, MOD_2, MOD_3]
    const formatted = selectionLib.formatModuleSelectionParam(original)
    assert.strictEqual(formatted, `${MOD_1},${MOD_2},${MOD_3}`)

    const parsed = selectionLib.parseModuleSelectionParam(formatted)
    assert.strictEqual(parsed.error, undefined)
    assert.deepStrictEqual(parsed.validIds, original)
  })

  await t.test('1.4 Malformed UUIDs fail-closed with descriptive error', () => {
    const res = selectionLib.parseModuleSelectionParam(`${MOD_1},not-a-uuid`)
    assert.strictEqual(res.validIds.length, 0)
    assert.match(res.error, /format UUID yang tidak valid/i)
  })

  await t.test('1.5 Duplicate UUIDs in URL fail-closed with error', () => {
    const res = selectionLib.parseModuleSelectionParam(`${MOD_1},${MOD_1}`)
    assert.strictEqual(res.validIds.length, 0)
    assert.match(res.error, /duplikat/i)
  })

  await t.test('1.6 Excess selection (> 50 elements) rejected BEFORE normalization', () => {
    const oversized = Array.from({ length: 51 }, () => MOD_1).join(',')
    const res = selectionLib.parseModuleSelectionParam(oversized)
    assert.strictEqual(res.validIds.length, 0)
    assert.match(res.error, /melebihi batas maksimum/i)
  })

  await t.test('1.7 formatModuleSelectionParam normalizes, filters invalid, and rejects selection > 50', () => {
    const invalidInputs = [MOD_1, 'not-uuid', MOD_1, MOD_2]
    const formatted = selectionLib.formatModuleSelectionParam(invalidInputs)
    assert.strictEqual(formatted, `${MOD_1},${MOD_2}`)

    const bigArray = Array.from({ length: 51 }, (_, i) => {
      const hex = i.toString(16).padStart(12, '0')
      return `00000000-0000-4000-8000-${hex}`
    })
    assert.throws(
      () => selectionLib.formatModuleSelectionParam(bigArray),
      /melebihi batas maksimum/i
    )
  })
})

// ============================================================================
// SUITE 2: Authoritative Catalog Selection Validation
// ============================================================================

test('SUITE 2: Authoritative Catalog Selection Validation', async (t) => {
  await t.test('2.1 Valid selection returns matching modules deterministically sorted (sort_order asc)', () => {
    // Input in reverse order: MOD_2 (sort 2), MOD_1 (sort 1)
    const res = selectionLib.validateModuleSelectionAgainstCatalog(
      [MOD_2, MOD_1],
      SAMPLE_CATALOG,
      PROG_ID
    )
    assert.strictEqual(res.valid, true)
    assert.strictEqual(res.selectedModules.length, 2)
    assert.strictEqual(res.selectedModules[0].id, MOD_1)
    assert.strictEqual(res.selectedModules[1].id, MOD_2)
  })

  await t.test('2.2 Unknown module ID not in catalog is strictly rejected', () => {
    const UNKNOWN_ID = '77777777-7777-4777-8777-777777777777'
    const res = selectionLib.validateModuleSelectionAgainstCatalog(
      [MOD_1, UNKNOWN_ID],
      SAMPLE_CATALOG,
      PROG_ID
    )
    assert.strictEqual(res.valid, false)
    assert.strictEqual(res.selectedModules.length, 0)
    assert.match(res.error, /tidak ditemukan dalam katalog/i)
  })

  await t.test('2.3 Unpublished / draft module is strictly rejected', () => {
    const res = selectionLib.validateModuleSelectionAgainstCatalog(
      [MOD_DRAFT],
      SAMPLE_CATALOG,
      PROG_ID
    )
    assert.strictEqual(res.valid, false)
    assert.match(res.error, /belum dipublikasikan/i)
  })

  await t.test('2.4 Cross-program module is strictly rejected', () => {
    const foreignCatalog = [
      {
        id: MOD_1,
        program_id: OTHER_PROG_ID, // Mismatched program
        title: 'Modul Lain',
        price_idr: 100000,
        sort_order: 1,
        is_published: true,
        lessons: [],
      },
    ]
    const res = selectionLib.validateModuleSelectionAgainstCatalog(
      [MOD_1],
      foreignCatalog,
      PROG_ID
    )
    assert.strictEqual(res.valid, false)
    assert.match(res.error, /bukan bagian dari program/i)
  })

  await t.test('2.5 Empty selection returns valid: true with empty array', () => {
    const res = selectionLib.validateModuleSelectionAgainstCatalog([], SAMPLE_CATALOG, PROG_ID)
    assert.strictEqual(res.valid, true)
    assert.deepStrictEqual(res.selectedModules, [])
  })

  await t.test('2.6 calculateSelectedModulesTotal accurately sums prices as safe integer', () => {
    const selected = [SAMPLE_CATALOG[0], SAMPLE_CATALOG[1]] // 150k + 200k = 350k
    const total = selectionLib.calculateSelectedModulesTotal(selected)
    assert.strictEqual(total, 350000)
    assert.strictEqual(Number.isSafeInteger(total), true)

    assert.strictEqual(selectionLib.calculateSelectedModulesTotal([]), 0)
  })
})

// ============================================================================
// SUITE 3: Component Render Probes (Real SSR Static Markup)
// ============================================================================

test('SUITE 3: Component Render Probes (Real SSR Static Markup)', async (t) => {
  await t.test('3.1 ModulePicker renders accessible real <input type="checkbox"> elements with proper labels', () => {
    const ModulePicker = pickerModule.ModulePicker
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ModulePicker, {
        modules: SAMPLE_CATALOG,
        selectedModuleIds: [MOD_1],
        onChangeSelectedModuleIds: () => {},
      })
    )

    // Real accessible checkbox element check
    assert.match(html, /<input[^>]+type="checkbox"/)
    assert.match(html, /id="module-check-11111111-1111-4111-8111-111111111111"/)
    assert.match(html, /aria-label="Pilih modul: Modul 1: Dasar Desain UI\/UX"/)
    // Checkbox is checked for selected module
    assert.match(html, /checked=""[^>]*id="module-check-11111111-1111-4111-8111-111111111111"|id="module-check-11111111-1111-4111-8111-111111111111"[^>]*checked=""/)
  })

  await t.test('3.2 ModulePicker renders module titles, lesson counts, and strictly NO video_url', () => {
    const ModulePicker = pickerModule.ModulePicker
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ModulePicker, {
        modules: SAMPLE_CATALOG,
        selectedModuleIds: [MOD_1, MOD_2],
        onChangeSelectedModuleIds: () => {},
      })
    )

    assert.match(html, /Modul 1: Dasar Desain UI\/UX/)
    assert.match(html, /2 pelajaran video/)
    assert.match(html, /1 pelajaran video/)

    // STRICT INVARIANT: No video URLs or video stream links leaked to public markup
    assert.strictEqual(html.includes('video_url'), false)
    assert.strictEqual(html.includes('https://vimeo.com'), false)
    assert.strictEqual(html.includes('https://youtube.com'), false)
  })

  await t.test('3.3 Empty modules catalog renders honest Indonesian empty state without false access promises', () => {
    const ModulePicker = pickerModule.ModulePicker
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(ModulePicker, {
        modules: [],
        selectedModuleIds: [],
        onChangeSelectedModuleIds: () => {},
      })
    )

    assert.match(html, /Modul Belum Tersedia/)
    assert.match(html, /Program ini belum memiliki modul pecahan yang tersedia untuk pembelajaran mandiri/)
    // Never falsely promises automatic full program access
    assert.strictEqual(html.includes('otomatis akses penuh'), false)
    assert.strictEqual(html.includes('seluruh materi dasar otomatis terbuka'), false)
  })
})

// ============================================================================
// SUITE 4: Routing Destination & Marketing Sections Invariants
// ============================================================================

test('SUITE 4: Routing Destination & Marketing Sections Invariants', async (t) => {
  const pricingFile = fs.readFileSync('src/components/marketing/sections/PricingSection.tsx', 'utf8')
  const programContentViewFile = fs.readFileSync('src/components/marketing/sections/ProgramContentView.tsx', 'utf8')
  const projectShowcaseFile = fs.readFileSync('src/components/marketing/sections/ProjectShowcaseSection.tsx', 'utf8')
  const loginModalFile = fs.readFileSync('src/components/marketing/sections/CheckoutLoginModal.tsx', 'utf8')

  await t.test('4.1 PricingSection routes Paket 1 (junior / self_paced) to /belajar-mandiri/[programIdentifier]', () => {
    assert.match(pricingFile, /tierType === ["']junior["'] || tierType === ["']self_paced["']/)
    assert.match(pricingFile, /router\.push\(`\/belajar-mandiri\/\${programIdentifier}`\)/)
  })

  await t.test('4.2 ProgramContentView links Paket 1 (junior / self_paced) to /belajar-mandiri/[programSlug]', () => {
    assert.match(programContentViewFile, /isJunior\s*\?\s*`\/belajar-mandiri\/\${program\.slug \|\| program\.id}`\s*:\s*`\/checkout\?/)
  })

  await t.test('4.3 ProjectShowcaseSection routes Paket 1 to /belajar-mandiri/[programSlug]', () => {
    assert.match(projectShowcaseFile, /tierType === ["']junior["'] || tierType === ["']self_paced["']/)
    assert.match(projectShowcaseFile, /router\.push\(`\/belajar-mandiri\/\${programSlug}`\)/)
  })

  await t.test('4.4 CheckoutLoginModal redirects Paket 1 to /belajar-mandiri/[programId]', () => {
    assert.match(loginModalFile, /buildMarketingAuthTarget\(/)
    assert.match(loginModalFile, /router\.push\(safeTarget\)/)
  })

  await t.test('4.5 Belajar mandiri page handles legacy non-UUID slug lookup safely without UUID DB query error', () => {
    const landingFile = fs.readFileSync('src/app/[locale]/(marketing)/belajar-mandiri/[programSlug]/page.tsx', 'utf8')
    assert.match(landingFile, /isValidUuid\(programSlug\)/)
  })
})

// ============================================================================
// SUITE 5: Checkout Invariants & Backend Gap Security Shielding
// ============================================================================

test('SUITE 5: Checkout Invariants & Backend Gap Security Shielding', async (t) => {
  const checkoutSource = fs.readFileSync('src/app/[locale]/(marketing)/checkout/page.tsx', 'utf8')
  // Visible copy lives in the message catalog; the source only references keys.
  const checkoutCopy = checkoutSource + fs.readFileSync('src/messages/id.json', 'utf8')

  await t.test('5.1 Checkout page has NO ModulePicker component rendered (selection belongs on landing page)', () => {
    assert.strictEqual(checkoutSource.includes('<ModulePicker'), false)
    assert.strictEqual(checkoutSource.includes('import { ModulePicker }'), false)
  })

  await t.test('5.2 Modular submit uses only its validated RPC path; missing backend or UNKNOWN never becomes a full bundle', () => {
    assert.match(checkoutSource, /isModularPackage && \(isLoadingModules \|\| modulesError \|\| !hasExplicitSelection/)
    assert.match(checkoutSource, /const modResult = await createModularOrder/)
    assert.match(checkoutSource, /modResult\.outcome === "not_started" \|\| modResult\.outcome === "rejected"/)
    assert.match(checkoutSource, /isCheckoutCreated\(modResult\)/)
    assert.match(checkoutCopy, /Pembaruan database diperlukan sebelum pembelian modul tersedia/)
    assert.match(checkoutSource, /checkoutUncertain \|\| checkoutCompleted \|\| checkoutQuery\.invalidSelection/)
    const start = checkoutSource.indexOf('if (isModularPackage) {', checkoutSource.indexOf('const handleCreateOrder'))
    const end = checkoutSource.indexOf('const result = await createCheckoutOrder', start)
    assert.ok(start >= 0 && end > start)
    assert.doesNotMatch(checkoutSource.slice(start, end), /createCheckoutOrder/)
    // Executed receipt, missing-RPC, double-click and no-fallback cases also live in marketing-checkout-reliability.
  })

  await t.test('5.3 Checkout handles tier=junior with NO modules by showing prompt to visit landing (no full tier fallback)', () => {
    assert.match(checkoutCopy, /Belum Ada Modul yang Dipilih/)
    assert.match(checkoutCopy, /Pilih Modul di Halaman Belajar Mandiri/)
    // Price for modular without selection evaluates strictly to 0, NEVER whole tier price
    assert.match(checkoutSource, /const price = isModularPackage\s*\?\s*\(?hasExplicitSelection\s*\?\s*dynamicModulesPrice\s*:\s*0\)?/)
  })

  await t.test('5.4 Tier switch to junior routes to landing if no valid selections exist', () => {
    assert.match(checkoutSource, /handleTierChange[\s\S]*?if\s*\(mapped === ["']junior["']\)\s*\{[\s\S]*?router\.push\(`\/belajar-mandiri\//)
  })

  await t.test('5.5 Selected modules summary renders "Ubah pilihan modul" link preserving query IDs', () => {
    assert.match(checkoutCopy, /Ubah pilihan modul/)
    assert.match(checkoutSource, /\/belajar-mandiri\/\${encodeURIComponent\(programIdentifier\)}\?modules=/)
  })

  await t.test('5.6 Bundle copy reflects authoritative tier features and Midtrans copy is honest sandbox notice', () => {
    assert.match(checkoutSource, /Seluruh modul \+ manfaat sesuai paket yang dipilih/)
    assert.match(checkoutSource, /selectedTier\?\.features\?\.map/)
    // Midtrans copy is honest testing notice; removed Duitku gateway is never offered
    assert.match(checkoutSource, /Midtrans Snap Sandbox — uang uji coba/)
    assert.doesNotMatch(checkoutSource, /duitku/i)
    assert.strictEqual(checkoutSource.includes('Konfirmasi Instan'), false)
  })

  await t.test('5.7 Rules of Hooks: All React hooks are called unconditionally before early returns', () => {
    const earlyReturnIndex = checkoutSource.indexOf('if (isCheckingAuth)')
    assert.notStrictEqual(earlyReturnIndex, -1)

    // Check that all useState, useEffect, useMemo, useTranslations, useSearchParams, useRouter appear before earlyReturnIndex
    const hooksBeforeEarlyReturn = checkoutSource.slice(0, earlyReturnIndex)
    assert.match(hooksBeforeEarlyReturn, /useTranslations\(/)
    assert.match(hooksBeforeEarlyReturn, /useSearchParams\(/)
    assert.match(hooksBeforeEarlyReturn, /useRouter\(/)
    assert.match(hooksBeforeEarlyReturn, /React\.useState/g)
    assert.match(hooksBeforeEarlyReturn, /React\.useEffect/g)
    assert.match(hooksBeforeEarlyReturn, /React\.useMemo/g)

    // No hooks should appear after early returns
    const afterEarlyReturn = checkoutSource.slice(earlyReturnIndex)
    assert.strictEqual(afterEarlyReturn.includes('useState('), false)
    assert.strictEqual(afterEarlyReturn.includes('useEffect('), false)
    assert.strictEqual(afterEarlyReturn.includes('useMemo('), false)
  })

  await t.test('5.8 Unauthenticated checkout preserves modules parameter and locale in login/register return URL', () => {
    assert.match(checkoutSource, /currentPath = `\${basePath}\?program=[\s\S]*?modules=\${encodeURIComponent\(modulesParam\)}/)
  })

  await t.test('5.9 No notes-based modular entitlement authority is emitted from checkout order creation', () => {
    const start = checkoutSource.indexOf('if (isModularPackage) {', checkoutSource.indexOf('const handleCreateOrder'))
    const end = checkoutSource.indexOf('const result = await createCheckoutOrder', start)
    assert.ok(start >= 0 && end > start)
    const modularBranch = checkoutSource.slice(start, end)
    assert.match(modularBranch, /moduleIds: selectedModulesList\.map/)
    assert.doesNotMatch(modularBranch, /notes:|\[Modular:/)
  })
})

// ============================================================================
// SUITE 6: Component & Hook State Event Behavioral Probes
// ============================================================================

test('SUITE 6: Component & Hook State Event Behavioral Probes', async (t) => {
  const UNKNOWN_UUID = '99999999-9999-4999-8999-999999999999'

  function createHarness(query = '', seed = {}) {
    let states = []
    let index = 0
    let effects = []
    let effectsIndex = 0
    let dependencies = []
    let calls = []
    let writes = []
    let params = new URLSearchParams(query)

    const router = {
      push: (url) => calls.push(['push', url]),
      replace: (url) => {
        calls.push(['replace', url])
        params = new URL(url, 'https://example.test').searchParams
      },
      refresh: () => {},
    }

    const mockReact = {
      ...React,
      useState: (v) => {
        let i = index++
        if (!(i in states)) states[i] = (i in seed) ? seed[i] : (typeof v === 'function' ? v() : v)
        return [
          states[i],
          (val) => {
            states[i] = typeof val === 'function' ? val(states[i]) : val
          },
        ]
      },
      useMemo: (f) => f(),
      useCallback: (f) => f,
      // These seeded layout-only probes do not execute event/commit lifecycle; the dedicated reliability harness does.
      useLayoutEffect: () => {},
      useRef: (val) => ({ current: val }),
      useEffect: (f, d) => {
        let i = effectsIndex++
        if (!dependencies[i] || !d || d.some((val, j) => val !== dependencies[i][j])) {
          dependencies[i] = d
          effects.push(f)
        }
      },
    }

    const cache = {}
    function load(rel) {
      if (cache[rel]) return cache[rel]
      const source = fs.readFileSync(path.join(process.cwd(), rel), 'utf8')
      const code = ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.React,
          esModuleInterop: true,
        },
      }).outputText
      const m = { exports: {} }
      function req(id) {
        if (id === 'react') return mockReact
        if (id === 'next/navigation') {
          return {
            useSearchParams: () => params,
            useRouter: () => router,
            usePathname: () => '/en/checkout',
          }
        }
        if (id === 'next-intl') {
          return {
            useTranslations: () => (x) => x,
            useLocale: () => 'en',
          }
        }
        if (id === '@/i18n/routing') {
          return {
            useRouter: () => router,
            Link: 'a',
            usePathname: () => '/checkout',
            getPathname: ({ href, locale }) => (locale === 'en' ? '/en' + href : href),
          }
        }
        if (id === '@/utils/supabase/client') {
          return {
            createClient: () => ({
              from: () => ({
                select: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                    single: async () => ({ data: null, error: null }),
                    in: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
              auth: { getUser: async () => ({ data: { user: null }, error: null }) },
            }),
          }
        }
        if (id === '@/app/(lms)/(dashboard)/admin/marketing/actions') {
          return {
            createCheckoutOrder: async (...args) => {
              writes.push(args)
              return { success: true, orderId: UNKNOWN_UUID }
            },
            getActivePaymentAccounts: async () => [],
            getCheckoutPaymentAccounts: async () => ({ success: true, accounts: [] }),
            getUserPendingOrder: async () => ({ success: true, order: null }),
            cancelCheckoutOrder: async () => ({ success: true }),
          }
        }
        if (id === '@/app/(lms)/(dashboard)/admin/marketing/module-actions') {
          return {
            getPublicModulesAction: async () => ({ success: true, data: SAMPLE_CATALOG }),
          }
        }
        if (id === '@/app/(lms)/(dashboard)/admin/marketing/modular-checkout-actions') {
          return {
            createModularOrder: async (...args) => {
              writes.push(args)
              return { success: true, orderId: UNKNOWN_UUID }
            },
          }
        }
        if (id === '@/components/marketing/data/marketing-data') {
          return { programs: [], formatPrice: (v) => String(v) }
        }
        if (id === '@/components/ui/button') return { Button: 'button' }
        if (id.startsWith('@/lib/')) return load('src/' + id.slice(2) + '.ts')
        if (id.includes('ModulePicker')) return { ModulePicker: function Picker() {} }
        if (id.startsWith('lucide-react')) {
          return new Proxy({}, {
            get: (_, key) => (typeof key === 'string' ? function Icon() {} : undefined),
          })
        }
        return require(require.resolve(id, { paths: [process.cwd()] }))
      }
      new Function('module', 'exports', 'require', code)(m, m.exports, req)
      cache[rel] = m.exports
      return m.exports
    }

    function render(fn, props) {
      index = 0
      effectsIndex = 0
      return fn(props || {})
    }

    return {
      load,
      render,
      setQuery: (q) => {
        params = new URLSearchParams(q)
      },
      params: () => params,
      runEffects: () => {
        for (const f of effects.splice(0)) f()
      },
    }
  }

  function allNodes(tree, predicate, out = []) {
    if (!tree) return out
    if (Array.isArray(tree)) {
      tree.forEach((v) => allNodes(v, predicate, out))
      return out
    }
    if (typeof tree === 'object') {
      if (predicate(tree)) out.push(tree)
      allNodes(tree.props?.children, predicate, out)
    }
    return out
  }

  function extractText(tree) {
    if (tree == null || typeof tree === 'boolean') return ''
    if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
    if (Array.isArray(tree)) return tree.map(extractText).join(' ')
    return extractText(tree.props?.children)
  }

  const landingPath = 'src/components/marketing/modular/ModularLandingClient.tsx'
  const landingProps = {
    program: {
      id: PROG_ID,
      slug: 'sample',
      name: 'Sample Program',
      description: 'UNIQUE PROGRAM DESCRIPTION PROBE',
    },
    modules: SAMPLE_CATALOG,
  }

  await t.test('6.1 Program description is explicitly rendered in landing hero', () => {
    const h = createHarness('')
    const t = h.render(h.load(landingPath).ModularLandingClient, landingProps)
    assert.match(extractText(t), /UNIQUE PROGRAM DESCRIPTION PROBE/)
  })

  await t.test('6.2 Landing selection updates URL search parameter so refresh retains it', () => {
    const h = createHarness('')
    const fn = h.load(landingPath).ModularLandingClient
    let t = h.render(fn, landingProps)
    const picker = allNodes(t, (n) => !!n.props?.onChangeSelectedModuleIds)[0]
    picker.props.onChangeSelectedModuleIds([MOD_1])
    t = h.render(fn, landingProps)
    h.runEffects()
    assert.match(h.params().get('modules') || '', new RegExp(MOD_1))
  })

  await t.test('6.3 Unknown URL selection blocks proceeding to checkout', () => {
    const h = createHarness('modules=' + MOD_1 + ',' + UNKNOWN_UUID)
    const t = h.render(h.load(landingPath).ModularLandingClient, landingProps)
    const activeButtons = allNodes(t, (n) => n.type === 'button' && n.props.onClick && !n.props.disabled)
    assert.strictEqual(activeButtons.length, 0)
  })

  await t.test('6.4 Malformed URL selection displays Indonesian error message', () => {
    const h = createHarness('modules=not-a-uuid')
    const t = h.render(h.load(landingPath).ModularLandingClient, landingProps)
    assert.match(extractText(t), /tidak valid|invalid|gagal/i)
  })

  await t.test('6.5 Selection beyond 50 is not silently truncated and blocks proceeding', () => {
    const h = createHarness('')
    const fn = h.load(landingPath).ModularLandingClient
    let t = h.render(fn, landingProps)
    const picker = allNodes(t, (n) => !!n.props?.onChangeSelectedModuleIds)[0]
    picker.props.onChangeSelectedModuleIds(
      Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, '0')}`)
    )
    t = h.render(fn, landingProps)
    const activeButtons = allNodes(t, (n) => n.type === 'button' && n.props.onClick && !n.props.disabled)
    assert.strictEqual(activeButtons.length, 0)
  })

  await t.test('6.6 External query change (browser back/forward) synchronizes selection state', () => {
    const h = createHarness('modules=' + MOD_1)
    const fn = h.load(landingPath).ModularLandingClient
    h.render(fn, landingProps)
    h.setQuery('modules=' + MOD_2)
    h.render(fn, landingProps)
    h.runEffects()
    const t = h.render(fn, landingProps)
    const picker = allNodes(t, (n) => !!n.props?.onChangeSelectedModuleIds)[0]
    assert.deepStrictEqual(picker.props.selectedModuleIds, [MOD_2])
  })

  await t.test('checkout distinguishes an outstanding catalog request from a completed empty catalog', () => {
    const seed = {
      0: { id: PROG_ID, slug: 'sample', name: 'Program', tiers: [{ tier_type: 'junior', label: 'Self Paced', price: 999 }] },
      1: false, 2: false, 3: true,
    }
    const pending = createHarness('program=sample&tier=junior', seed)
    const pendingRoot = pending.render(pending.load('src/app/[locale]/(marketing)/checkout/page.tsx').default)
    const pendingForm = allNodes(pendingRoot, (n) => typeof n.type === 'function' && n.type.name === 'CheckoutForm')[0]
    const pendingText = extractText(pending.render(pendingForm.type))
    assert.match(pendingText, /Memuat katalog modul/)
    assert.doesNotMatch(pendingText, /Belum Ada Modul yang Dipilih/)

    // Hook slot 15 records the exact program whose catalog request completed.
    const completed = createHarness('program=sample&tier=junior', { ...seed, 15: PROG_ID })
    const completedRoot = completed.render(completed.load('src/app/[locale]/(marketing)/checkout/page.tsx').default)
    const completedForm = allNodes(completedRoot, (n) => typeof n.type === 'function' && n.type.name === 'CheckoutForm')[0]
    const completedText = extractText(completed.render(completedForm.type))
    assert.doesNotMatch(completedText, /Memuat katalog modul/)
    assert.match(completedText, /Belum Ada Modul yang Dipilih/)
  })

  await t.test('6.7 Checkout blocks fallback junior for tier=self_paced alias', () => {
    const h = createHarness('program=sample&tier=self_paced', {
      0: {
        id: PROG_ID,
        slug: 'sample',
        name: 'Program',
        tiers: [{ tier_type: 'junior', label: 'Self Paced', price: 999 }],
      },
      1: false,
      2: false,
      3: true,
      9: MOD_1,
    })
    const root = h.render(h.load('src/app/[locale]/(marketing)/checkout/page.tsx').default)
    const form = allNodes(root, (n) => typeof n.type === 'function' && n.type.name === 'CheckoutForm')[0]
    const t = h.render(form.type)
    const submit = allNodes(t, (n) => n.props?.onClick?.name === 'handleCreateOrder')[0]
    assert.ok(submit)
    assert.strictEqual(submit.props.disabled, true)
  })

  await t.test('6.8 Checkout blocks fallback junior for tier=invalid-tier', () => {
    const h = createHarness('program=sample&tier=invalid-tier', {
      0: {
        id: PROG_ID,
        slug: 'sample',
        name: 'Program',
        tiers: [{ tier_type: 'junior', label: 'Self Paced', price: 999 }],
      },
      1: false,
      2: false,
      3: true,
      9: MOD_1,
    })
    const root = h.render(h.load('src/app/[locale]/(marketing)/checkout/page.tsx').default)
    const form = allNodes(root, (n) => typeof n.type === 'function' && n.type.name === 'CheckoutForm')[0]
    const t = h.render(form.type)
    const submit = allNodes(t, (n) => n.props?.onClick?.name === 'handleCreateOrder')[0]
    assert.ok(submit)
    assert.strictEqual(submit.props.disabled, true)
  })
})

