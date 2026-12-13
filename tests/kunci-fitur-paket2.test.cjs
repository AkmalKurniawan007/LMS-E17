const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

const siswa = 'src/app/(lms)/(dashboard)/siswa/'
const read = path => readFileSync(path, 'utf8')
function load(path, deps = {}) {
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const module = { exports: {} }
  new Function('module', 'exports', 'require', code)(module, module.exports, key => {
    assert.ok(key in deps, `Unexpected import ${key}`)
    return deps[key]
  })
  return module.exports
}

const tier = load('src/lib/access-tier.ts')
test('class_assignments: video-only hidden, mentoring locked, Pro Bootcamp granted', () => {
  assert.deepEqual(['junior', 'expert', 'complete', 'bootcamp'].map(t => tier.getCapabilityAccess(t, 'class_assignments')),
    ['hidden', 'locked', 'granted', 'granted'])
})

test('sidebar hides Paket 2 locked menus; upgraded access overrides physical expert', () => {
  const jsx = (type, props) => ({ type, props })
  const { Sidebar } = load('src/components/layout/sidebar.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    react: { useState: initial => [initial, () => {}], useEffect() {}, useMemo: fn => fn() },
    'next/link': { default: 'link' },
    'next/navigation': { usePathname: () => '/siswa', useRouter: () => ({}) },
    'lucide-react': new Proxy({}, { get: (_, name) => name }),
    '@/lib/utils': { cn: () => '' },
    '@/lib/access-tier': tier,
    '@/app/(lms)/sidebar-counts': { getSidebarCounts: async () => ({}) },
  })
  const links = (classAssignmentTier) => {
    const found = []
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node?.props) return
      if (node.type === 'link') found.push(node.props.href)
      walk(node.props.children)
    }
    walk(Sidebar({ role: 'Siswa', tier: 'expert', classAssignmentTier, branding: {} }))
    return found
  }
  const locked = links('expert')
  const upgraded = links('complete')
  for (const href of ['/siswa/assignments', '/siswa/projects', '/siswa/portfolio', '/siswa/bnsp']) {
    assert.ok(!locked.includes(href), `Paket 2 tidak melihat ${href}`)
    assert.ok(upgraded.includes(href), `Paket 3 melihat ${href}`)
  }
  assert.ok(!locked.some(href => href.includes('locked=')), 'Paket 2 tidak melihat menu bergembok')
  assert.ok(!upgraded.some(href => href.includes('locked=')))
  assert.deepEqual(locked, upgraded.filter(href => !['/siswa/assignments', '/siswa/projects', '/siswa/portfolio', '/siswa/bnsp'].includes(href)))
  const icon = (classAssignmentTier, name) => {
    let found
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node?.props) return
      if (node.type === 'link' && node.props.href === '/siswa/projects') found = node
      walk(node.props.children)
    }
    walk(Sidebar({ role: 'Siswa', tier: 'expert', classAssignmentTier, branding: {} }))
    return JSON.stringify(found ?? null).includes(`"${name}"`)
  }
  assert.ok(!icon('expert', 'Lock') && !icon('expert', 'Trophy'), 'Paket 2 tidak melihat Proyek Akhir')
  assert.ok(icon('complete', 'Trophy') && !icon('complete', 'Lock'))
})

test('duplicate submission explains the answer was already sent', () => {
  assert.match(read(siswa + 'assignments/bnsp-actions.ts'),
    /subError\?\.code === '23505'[\s\S]{0,80}Jawaban untuk tugas ini sudah terkirim/)
})

test('regular task and both regular quiz actions require class_assignments for the item batch', () => {
  assert.match(read(siswa + 'assignments/bnsp-actions.ts'), /requireCapability\(user\.id, batchId, isBnsp \? 'bnsp_exam' : 'class_assignments'\)/)
  const quiz = read(siswa + 'quiz/quiz-actions.ts')
  assert.match(quiz, /requireCapability\(user\.id, batchId, 'class_assignments'\)/)
  assert.equal(quiz.match(/await guardRegularQuiz\(quizId\)/g)?.length, 2)
})

const BATCH = '33333333-3333-4333-8333-333333333333'
const OTHER_BATCH = '55555555-5555-4555-8555-555555555555'
function portfolioHarness(rpc) {
  const calls = [], writes = []
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'student' } }, error: null }) },
    rpc: async (name, args) => { calls.push([name, args]); return rpc(args.p_batch_id) },
    from(table) {
      if (table === 'enrollments') {
        const query = { select: () => query, eq: () => query, in: () => query,
          then: resolve => resolve({ error: null, data: [BATCH, OTHER_BATCH].map(batch_id => ({ batch_id })) }) }
        return query
      }
      assert.equal(table, 'portfolio_projects')
      const query = { error: null, eq: () => query, in: () => query, select: () => query,
        maybeSingle: async () => ({ data: { batch_id: BATCH }, error: null }) }
      return {
        insert: async row => { writes.push(['insert', row]); return { error: null } },
        update: row => { writes.push(['update', row]); return query },
        delete: () => { writes.push(['delete']); return query },
        select: query.select,
      }
    },
  }
  const actions = load(siswa + 'portfolio/actions.ts', {
    '@/utils/supabase/server': { createClient: async () => client },
    'next/cache': { revalidatePath() {} },
    '@/utils/logger-actions': { logAction: async () => {} },
  })
  return { actions, calls, writes }
}

for (const [label, rpc] of [
  ['false', () => ({ data: false, error: null })],
  ['RPC error despite true data', () => ({ data: true, error: { code: 'PGRST202' } })],
  ['RPC rejects', () => { throw Error('RPC unavailable') }],
]) test(`portfolio rejects creation, edition and validation on ${label}, but permits draft deletion`, async () => {
  const h = portfolioHarness(rpc)
  assert.equal((await h.actions.createPortfolio({ title: 'Test', batch_id: BATCH })).success, false)
  assert.equal((await h.actions.updatePortfolio('project', { title: 'Test', batch_id: BATCH })).success, false)
  assert.equal((await h.actions.requestValidation('project')).success, false)
  assert.deepEqual(h.writes, [])
  assert.deepEqual(h.calls, Array(3).fill(['app_can_write_portfolio_v1', { p_batch_id: BATCH }]))
  assert.equal((await h.actions.deletePortfolio('project')).success, true)
  assert.deepEqual(h.writes, [['delete']])
})

test('portfolio passes null for independent work, and checks each selectable batch separately', async () => {
  const h = portfolioHarness(batch => ({ data: batch !== OTHER_BATCH, error: null }))
  assert.equal((await h.actions.createPortfolio({ title: 'Independent' })).success, true)
  assert.equal(h.writes[0][1].batch_id, null)
  assert.deepEqual(h.calls[0], ['app_can_write_portfolio_v1', { p_batch_id: null }])
  assert.equal((await h.actions.updatePortfolio('project', { title: 'Moved', batch_id: OTHER_BATCH })).success, false)
  assert.deepEqual((await h.actions.getStudentBatches()).map(b => b.id), [BATCH])
})
