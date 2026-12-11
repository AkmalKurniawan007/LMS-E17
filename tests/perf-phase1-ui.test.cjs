const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const read = (p) => fs.readFileSync(p, 'utf8')
const D = 'src/app/(lms)/(dashboard)/'

test('loading.tsx skeletons exist with role=status', () => {
  for (const p of [D + 'loading.tsx']) {
    assert.ok(fs.existsSync(p), p)
    assert.match(read(p), /role="status"/)
  }
})

test('xlsx is not statically imported in admin client pages', () => {
  for (const p of ['admin/reports/page.tsx', 'admin/reports/attendance/page.tsx', 'admin/students/import/page.tsx']) {
    const s = read(D + p)
    assert.doesNotMatch(s, /from\s+['"]xlsx['"]/, p)
    assert.match(s, /await import\(['"]xlsx['"]\)/, p)
  }
})

test('recharts is not statically imported in admin/page.tsx', () => {
  const s = read(D + 'admin/page.tsx')
  assert.doesNotMatch(s, /from\s+['"]recharts['"]/)
  assert.match(s, /next\/dynamic/)
})
