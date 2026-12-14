const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const root = 'src/app/(lms)/(dashboard)/admin/marketing'

test('Aksi Cepat Course opens the existing program editor', () => {
  const dashboard = readFileSync(`${root}/dashboard/page.tsx`, 'utf8')
  assert.match(dashboard, /<Link href="\/admin\/marketing\/programs"[^>]*>(?:(?!<\/Link>)[\s\S])*?>Program &amp; Video<\/p>/)
  assert.match(readFileSync(`${root}/programs/page.tsx`, 'utf8'), /Program & Paket Harga/)
})

test('old Course admin URL redirects to the program editor', async () => {
  const { outputText } = ts.transpileModule(readFileSync('next.config.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('require', 'exports', outputText)(() => ({ default: () => config => config }), exports)
  const redirects = await exports.default.redirects()
  assert.deepEqual(redirects.find(rule => rule.source === '/admin/marketing'), {
    source: '/admin/marketing', destination: '/admin/marketing/programs', permanent: false,
  })
})
