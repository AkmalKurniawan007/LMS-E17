'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const base = 'src/app/(lms)/(dashboard)/admin/batches/'
const read = path => fs.readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const create = read(base + 'create/page.tsx')
const detail = read(base + '[batchId]/page.tsx')
const list = read(base + 'page.tsx')
const labels = { training: 'Training', mini_bootcamp: 'Mini Bootcamp', bootcamp: 'Bootcamp' }

// Execute the page's actual handler with only synthetic inputs and a recording client.
function run(source, result, scope) {
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  return Function(...Object.keys(scope), `${js}\nreturn ${result}`)(...Object.values(scope))
}
function kinds() {
  return run(read('src/lib/batch-kind.ts'), 'exports', { exports: {} })
}
function client(response) {
  const calls = [], notices = []
  const supabase = { maybeSingle: () => response, single: () => ({ data: { id: 'b' } }) }
  for (const method of ['from', 'insert', 'update', 'eq', 'select']) {
    supabase[method] = (...args) => { calls.push([method, ...args]); return supabase }
  }
  return { calls, notices, supabase, alert: text => notices.push(text) }
}

test('only three exact kinds; null, tier and inherited names are neutral', () => {
  const { BATCH_KIND_LABELS, isBatchKind, batchKindLabel } = kinds()
  assert.deepEqual(BATCH_KIND_LABELS, labels)
  for (const [key, label] of Object.entries(labels)) {
    assert.equal(isBatchKind(key), true)
    assert.equal(batchKindLabel(key), label)
  }
  for (const value of [null, undefined, '', 'expert', 'complete', 'Bootcamp', 'training ', 'constructor', '__proto__', ['training']]) {
    assert.equal(isBatchKind(value), false)
    assert.equal(batchKindLabel(value), 'Belum ditentukan')
  }
})

test('create and detail expose the same optional choices; kind save is separate', () => {
  for (const page of [create, detail]) {
    assert.match(page, /htmlFor="batch-kind"[^>]*>Jenis Batch<\/label>/)
    assert.match(page, /<select\s+id="batch-kind"[\s\S]*?<option value="">\{batchKindLabel\(null\)\}<\/option>\s*\{Object.entries\(BATCH_KIND_LABELS\)/)
  }
  assert.match(detail, /onClick=\{handleSaveKind\}/)
  assert.match(detail, /setBatchKind\(batch.batch_kind \?\? ""\)/)
  assert.doesNotMatch(detail.slice(detail.indexOf('const handleUpdateBatch ='), detail.indexOf('const handleUpdateSession =')), /batch_kind|batchKind/)
})

test('create sends null unless explicitly chosen and preserves mentor and weight checks', async () => {
  assert.match(create, /batch_kind: ""/)
  const source = create.slice(create.indexOf('const handleSubmit ='), create.indexOf('\n  return ('))
  const valid = { name: 'Bootcamp', program_id: 'expert', mentor_id: 'm', start_date: '2026-01-01', quiz_weight: 40, task_weight: 60 }
  for (const patch of [{}, ...Object.keys(labels).map(batch_kind => ({ batch_kind })), { mentor_id: '' }, { quiz_weight: 10 }, { batch_kind: 'complete' }]) {
    const formData = { ...valid, batch_kind: '', ...patch }
    const h = client()
    await run(source, 'handleSubmit', { ...kinds(), ...h, formData, setIsSubmitting() {}, router: { push() {} } })({ preventDefault() {} })
    if ('mentor_id' in patch || 'quiz_weight' in patch || patch.batch_kind === 'complete') assert.deepEqual(h.calls, [])
    else {
      assert.equal(h.calls[1][1].batch_kind, patch.batch_kind ?? null)
      assert.deepEqual(h.calls.at(-1), ['insert', { batch_id: 'b', mentor_id: 'm' }])
    }
  }
})

test('save writes only kind and requires matching returned id and kind, including null', async () => {
  const source = detail.slice(detail.indexOf('const handleSaveKind ='), detail.indexOf('const handleUpdateBatch ='))
  for (const batch_kind of [null, ...Object.keys(labels)]) {
    const row = { id: 'b', batch_kind }
    for (const response of [{ data: row }, { data: row, error: { status: 403 } }, { data: null }, { data: { ...row, id: 'other' } }, { data: { id: 'b' } }]) {
      const h = client(response)
      let saved, busy
      await run(source, 'handleSaveKind', { ...kinds(), ...h, batchId: 'b', batchData: { id: 'b' }, batchKind: batch_kind ?? '',
        setBatchData: data => { saved = data }, setIsSavingKind: value => { busy = value } })()
      assert.deepEqual(h.calls, [['from', 'batches'], ['update', { batch_kind }], ['eq', 'id', 'b'], ['select', 'id,batch_kind']])
      assert.equal(busy, false)
      const ok = response.data === row && !response.error
      assert.deepEqual(saved, ok ? row : undefined)
      assert.equal(h.notices.length, 1)
      assert.match(h.notices[0], ok ? /berhasil/i : /gagal/i)
    }
  }
})

test('list combines kind with status and search before pagination and resets page', () => {
  assert.match(list, /name,\s+batch_kind,/)
  assert.match(list, /batch_kind: b.batch_kind/)
  assert.match(list, /batchKindLabel\(batch.batch_kind\)/)
  assert.match(list, /setCurrentPage\(1\)\s*\}, \[searchQuery, statusFilter, kindFilter\]/)
  assert.match(list, /\[batches, searchQuery, statusFilter, kindFilter\]/)
  const source = list.slice(list.indexOf('const filteredBatches ='), list.indexOf('React.useEffect'))
  const batches = [null, 'mini_bootcamp', 'bootcamp', 'training'].map(batch_kind => ({ name: 'Bootcamp', program: 'P', status: 'Berjalan', batch_kind }))
  const filter = (kindFilter, searchQuery = 'p', statusFilter = 'Berjalan') => run(source, 'filteredBatches', {
    React: { useMemo: fn => fn() }, batches, kindFilter, searchQuery, statusFilter,
  })
  assert.deepEqual(filter('Semua'), batches)
  batches.forEach(b => assert.deepEqual(filter(b.batch_kind ?? ''), [b]))
  assert.deepEqual(filter('bootcamp', 'lain'), [])
  assert.deepEqual(filter('bootcamp', 'Bootcamp', 'Selesai'), [])
})
