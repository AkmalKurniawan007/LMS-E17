'use strict'

// Offline server-page regression. The fixture exposes the actual staging program
// column contract, not package/module price columns. No network or database calls.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const React = require('react')

const pagePath = 'src/app/[locale]/(marketing)/belajar-mandiri/[programSlug]/page.tsx'
const program = {
  id: '33333333-3333-4333-8333-333333333333',
  slug: 'fullstack-flutter', name: 'Program fixture', short_name: 'Fixture',
  description: 'Public description', is_active: true,
}
const availableColumns = new Set(Object.keys(program))

function loadPage(row = program, source = fs.readFileSync(path.resolve(__dirname, '..', pagePath), 'utf8')) {
  const projections = []
  const client = {
    from(table) {
      assert.equal(table, 'marketing_programs')
      let columns, field, value
      const query = {
        select(projection) { columns = projection.split(',').map(x => x.trim()); projections.push(columns); return query },
        eq(key, input) { field = key; value = input; return query },
        async maybeSingle() {
          const missing = columns.find(column => !availableColumns.has(column))
          if (missing) return { data: null, error: { code: '42703', message: `column ${missing} does not exist` } }
          return { data: row && row[field] === value ? Object.fromEntries(columns.map(c => [c, row[c]])) : null, error: null }
        },
      }
      return query
    },
  }
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText
  const module = { exports: {} }
  const requireMock = id => {
    if (id === 'react') return React
    if (id === 'next/navigation') return { notFound() { throw new Error('NEXT_NOT_FOUND') } }
    if (id === '@/utils/supabase/server') return { createClient: async () => client }
    if (id === '@/utils/marketing-auth') return { getMarketingSession: async () => ({ isLoggedIn: false }) }
    if (id === '@/lib/module-commerce') return { isValidUuid: value => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) }
    if (id === '@/lib/module-commerce.server') return { getPublicModuleCatalog: async () => ({ ok: true, data: [] }) }
    if (id === '@/components/marketing/data/marketing-data') return { programs: [] }
    if (id === '@/lib/seo') return { localizedAlternates: () => ({}) }
    if (id === 'next-intl/server') return { getTranslations: async ({ locale, namespace }) => require('./intl-test-messages.cjs').createTranslator(locale, namespace) }
    if (id.includes('ModularLandingClient')) return { ModularLandingClient: () => null }
    if (id.includes('MarketingHeader') || id.includes('FooterSection')) return () => null
    throw new Error(`Unexpected import: ${id}`)
  }
  new Function('module', 'exports', 'require', 'React', code)(module, module.exports, requireMock, React)
  return { ...module.exports, projections }
}

const params = programSlug => ({ params: Promise.resolve({ locale: 'id', programSlug }) })

test('landing resolves active program by slug without querying tier price columns', async () => {
  const page = loadPage()
  assert.ok(await page.default(params(program.slug)))
  assert.ok(page.projections.length > 0)
  for (const projection of page.projections) {
    assert.ok(!projection.includes('price'))
    assert.ok(!projection.includes('original_price'))
  }
})

test('landing UUID fallback uses the same valid column projection', async () => {
  const page = loadPage()
  assert.ok(await page.default(params(program.id)))
  assert.equal(page.projections.length, 2)
})

test('unknown and inactive programs remain not found', async () => {
  await assert.rejects(loadPage().default(params('unknown-slug')), /NEXT_NOT_FOUND/)
  await assert.rejects(loadPage({ ...program, is_active: false }).default(params(program.slug)), /NEXT_NOT_FOUND/)
})

test('metadata resolves the public program title', async () => {
  const metadata = await loadPage().generateMetadata(params(program.slug))
  assert.match(metadata.title, /Program fixture/)
})

test('regression probe detects the old nonexistent price-column projection', async () => {
  const source = fs.readFileSync(path.resolve(__dirname, '..', pagePath), 'utf8')
  const broken = source.replaceAll('id, slug, name, short_name, description, is_active"', 'id, slug, name, short_name, description, is_active, price, original_price"')
  assert.notEqual(broken, source)
  await assert.rejects(loadPage(program, broken).default(params(program.slug)), /NEXT_NOT_FOUND/)
})
