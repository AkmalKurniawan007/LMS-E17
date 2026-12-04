const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const ts = require('typescript')

// Render the real TiersEditor offline with the same hook/JSX approach as the curriculum UI tests.
const path = 'src/app/(lms)/(dashboard)/admin/marketing/programs/page.tsx'
const ast = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
const mapping = ast.statements.find(s => s.declarationList?.declarations[0].name.getText(ast) === 'videoPackageOf')
const editor = ast.statements.find(s => s.name?.text === 'TiersEditor')
const code = ts.transpileModule(`${mapping.getText(ast)}\n${editor.getText(ast)}\nTiersEditor`, {
  compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
}).outputText
const tierTypes = ['junior', 'expert', 'complete']
const programId = 'program'
const ok = { success: true, durations: { module: 2, expert: null, complete: 24 } }

function harness(result = ok) {
  const state = [], effects = [], writes = [], tierWrites = []
  let cursor = 0, mounted = false
  const React = {
    useState(initial) {
      const i = cursor++
      if (!(i in state)) state[i] = initial
      return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next }]
    },
    useEffect(effect) { if (!mounted) effects.push(effect) },
    createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
  }
  const renderEditor = runInNewContext(code, {
    React, TIER_COLORS: {}, getFormattedTierPrice: String, formatPrice: String, setTimeout: callback => callback(),
    Button: 'Button', Save: 'Save', Loader2: 'Loader2', Clock: 'Clock',
    ToggleRight: 'ToggleRight', ToggleLeft: 'ToggleLeft', CheckCircle2: 'CheckCircle2',
    Plus: 'Plus', AlertCircle: 'AlertCircle',
    getVideoAccessDurations: async () => result,
    setVideoAccessDuration: async input => { writes.push({ ...input }); return { success: true } },
    upsertMarketingTier: async input => { tierWrites.push({ ...input }); return { success: true } },
  })
  const tiers = tierTypes.map(tier_type => ({ tier_type, label: tier_type, price: 0, original_price: 0,
    is_active: true, is_popular: false, sort_order: 0, features: [], excludes: [] }))
  function render() {
    cursor = 0
    const tree = renderEditor({ tiers, programId, onRefresh() {} })
    mounted = true
    effects.splice(0).forEach(effect => effect())
    return tree
  }
  return { render, writes, tierWrites }
}

const nodes = n => Array.isArray(n) ? Array.from(n).flatMap(nodes) : n?.children ? [n, ...nodes(n.children)] : []
const text = n => Array.isArray(n) ? n.map(text).join('') : ['string', 'number'].includes(typeof n) ? String(n) : n?.children ? text(n.children) : ''
const afterLoad = () => new Promise(resolve => setImmediate(resolve))
function select(tree, tier) {
  const all = nodes(tree)
  const label = all.find(n => n.type === 'label' && n.props.htmlFor === `video-months-${tier}`)
  assert.match(text(label), /Masa akses video \(bulan\)/)
  const control = all.find(n => n.type === 'select' && n.props.id === label.props.htmlFor)
  assert.ok(control, `${tier}: durasi harus berupa dropdown berlabel`)
  const help = all.find(n => n.props.id === control.props['aria-describedby'])
  assert.match(text(help), /hanya berlaku untuk pembelian baru/)
  return control
}
const options = control => nodes(control).filter(n => n.type === 'option')
const choose = (control, value) => {
  assert.ok(options(control).some(n => n.props.value === value && !n.props.disabled), `${value} dapat dipilih`)
  control.props.onChange({ target: { value } })
}
const save = tree => nodes(tree).find(n => n.type === 'Button' && text(n) === 'Simpan Semua Paket').props.onClick()

test('tiap paket menampilkan opsi 1–12 bulan dan Selamanya, termasuk nilai lama hanya di paket asal', async () => {
  const ui = harness()
  const pending = ui.render()
  for (const tier of tierTypes) assert.equal(select(pending, tier).props.disabled, true)
  await afterLoad()
  const tree = ui.render()
  const base = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '']
  for (const [tier, selected] of [['junior', '2'], ['expert', ''], ['complete', '24']]) {
    const control = select(tree, tier)
    assert.equal(control.props.disabled, false)
    assert.equal(control.props.value, selected)
    const choices = selected === '24' ? [...base, '24'] : base
    const actual = options(control).map(n => [n.props.value, text(n)])
    assert.deepEqual(actual.sort(), choices.map(v => [v, v ? `${v} bulan` : 'Selamanya']).sort())
  }
})

test('Simpan Semua Paket mengirim durasi ke paket yang tepat dan mengizinkan kembali ke durasi lama sebelum simpan', async () => {
  const ui = harness()
  ui.render()
  await afterLoad()
  const tree = ui.render()
  choose(select(tree, 'junior'), '7')
  choose(select(tree, 'expert'), '12')
  choose(select(tree, 'complete'), '3')
  choose(select(ui.render(), 'complete'), '24')
  choose(select(ui.render(), 'expert'), '')
  nodes(tree).find(n => n.type === 'input' && n.props.value === 'junior').props.onChange({ target: { value: 'Label baru' } })
  assert.deepEqual(ui.writes, [])
  await save(ui.render())
  assert.equal(ui.tierWrites[0].label, 'Label baru')
  assert.deepEqual(ui.writes, [
    { programId, package: 'module', months: 7 },
    { programId, package: 'expert', months: null },
    { programId, package: 'complete', months: 24 },
  ])
  choose(select(ui.render(), 'complete'), '3')
  await save(ui.render())
  assert.deepEqual(ui.writes.at(-1), { programId, package: 'complete', months: 3 })
  assert.ok(!options(select(ui.render(), 'complete')).some(n => n.props.value === '24'))
})

test('gagal memuat membuat dropdown tetap nonaktif dan simpan paket tidak menimpa durasi', async () => {
  const ui = harness({ success: false, error: 'Gagal memuat' })
  ui.render()
  await afterLoad()
  const tree = ui.render()
  for (const tier of tierTypes) assert.equal(select(tree, tier).props.disabled, true)
  assert.match(text(nodes(tree).find(n => n.props.role === 'alert')), /Gagal memuat/)
  await save(tree)
  assert.equal(ui.tierWrites.length, 3)
  assert.deepEqual(ui.writes, [])
})
