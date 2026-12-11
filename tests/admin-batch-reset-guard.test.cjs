'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const FILE = 'src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx'
function harness({ children = [], checkError = false, deleteError = null, promptAnswer = 'Batch A' } = {}) {
  let cursor = 0, effects = [], booted = false
  const state = [], calls = [], notices = []
  const React = {
    useState(initial) { const n = cursor++; if (!(n in state)) state[n] = initial; return [state[n], v => { state[n] = typeof v === 'function' ? v(state[n]) : v }] },
    useMemo: fn => fn(), useRef: v => ({ current: v }), useCallback: f => f,
    useEffect(fn) { if (!booted) { booted = true; effects.push(fn) } },
    createElement: (type, props, ...c) => ({ type, props: props ?? {}, children: c }),
  }
  const sessions = [{ id: 's1', batch_id: 'b1', order_number: 1, title: 'Sesi 1' }]
  const client = { from(table) {
    let kind
    const chain = {
      select: () => chain, order: () => chain, eq: () => chain, in: () => chain, limit: () => chain, not: () => chain,
      delete: () => { kind = 'delete'; return chain }, insert: () => { kind = 'insert'; return chain },
      single: async () => read(), maybeSingle: async () => read(),
      then: (res, rej) => Promise.resolve(read()).then(res, rej),
    }
    function read() {
      if (kind) { calls.push(`${kind}:${table}`); return { data: null, error: kind === 'delete' ? deleteError : null } }
      if (table === 'batches') return { data: { id: 'b1', name: 'Batch A', start_date: '2020-01-01', program_id: 'p1', programs: { name: 'P' }, batch_mentors: [] }, error: null }
      if (table === 'sessions') return { data: sessions, error: null }
      if (['materials', 'tasks', 'quizzes', 'attendances', 'attendance_tokens', 'session_unlocks'].includes(table)) {
        calls.push(`check:${table}`)
        return checkError ? { data: null, error: { message: 'x' } } : { data: children.includes(table) ? [{ id: 1 }] : [], error: null }
      }
      return { data: [], error: null }
    }
    return chain
  } }
  const exports = {}
  const stub = new Proxy({}, { get: (_, k) => String(k) })
  const deps = { react: { ...React, default: React, ...React }, 'next/link': { default: 'Link' },
    '@/utils/supabase/client': { createClient: () => client }, 'react-datepicker': { default: 'DatePicker' },
    'date-fns/locale': { id: {} }, '@/lib/access-tier': { TIER_LABELS: {}, ENROLLMENT_TIERS: [], isEnrollmentTier: () => false },
    '@/lib/enrollment-status': { normalizeEnrollmentStatus: s => s },
    './session-schedule': { adminMeetingLinkUpdate: () => ({}), formatSessionDate: () => '', sessionDateToStorage: () => null, sessionDateToken: () => '' },
    '@/lib/session-location': { buildLocationPayload: () => ({ ok: true, payload: {} }) },
    '../tier-actions': { updateStudentTier: async () => ({}) } }
  const req = name => deps[name] ?? (name.endsWith('.css') ? {} : stub)
  const src = fs.readFileSync(FILE, 'utf8')
  const win = { prompt: () => promptAnswer }
  vm.runInNewContext(ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText,
    { exports, require: req, alert: s => notices.push(s), confirm: () => true, window: win, console, setTimeout, Promise })
  const props = { params: Promise.resolve({ batchId: 'b1' }) }
  deps.react.use = () => ({ batchId: 'b1' })
  return { calls, notices, win,
    async render() {
      cursor = 0; let tree = exports.default(props)
      if (effects.length) { effects.splice(0).forEach(f => f()); await new Promise(r => setTimeout(r, 20)); cursor = 0; tree = exports.default(props) }
      else { cursor = 0; tree = exports.default(props) }
      return tree
    } }
}
function nodes(n) { return Array.isArray(n) ? n.flatMap(nodes) : n?.children ? [n, ...n.children.flatMap(nodes)] : [] }
function text(n) { return Array.isArray(n) ? n.map(text).join('') : typeof n === 'string' ? n : n?.children ? text(n.children) : '' }
async function sessionsTab(h) {
  let tree = await h.render()
  const tab = nodes(tree).find(n => n.type === 'button' && text(n).includes('Sesi'))
  if (tab) { tab.props.onClick(); tree = await h.render() }
  return tree
}
const resetBtn = tree => nodes(tree).find(n => n.type === 'Button' && text(n).includes('Reset & Sinkronkan'))
const HELP = 'Reset tidak tersedia karena batch sudah berisi materi/tugas/quiz/absensi.'
const deletes = h => h.calls.filter(c => c === 'delete:sessions').length

test('has children: disabled + helper, no delete', async () => {
  const h = harness({ children: ['tasks'] }); const tree = await sessionsTab(h)
  assert.equal(resetBtn(tree).props.disabled, true)
  assert.ok(text(tree).includes(HELP))
  await resetBtn(tree).props.onClick?.()
  assert.equal(deletes(h), 0)
})
test('check error: fail closed', async () => {
  const h = harness({ checkError: true }); const tree = await sessionsTab(h)
  assert.equal(resetBtn(tree).props.disabled, true)
  assert.ok(text(tree).includes(HELP))
})
test('wrong or cancelled name: no delete', async () => {
  for (const a of ['batch a', null, '']) {
    const h = harness({ promptAnswer: a }); const tree = await sessionsTab(h)
    assert.notEqual(resetBtn(tree).props.disabled, true)
    await resetBtn(tree).props.onClick()
    assert.equal(deletes(h), 0)
  }
})
test('correct name: delete once', async () => {
  const h = harness({ promptAnswer: ' Batch A ' }); const tree = await sessionsTab(h)
  await resetBtn(tree).props.onClick()
  assert.equal(deletes(h), 1)
})
test('delete 23503: friendly message, no insert', async () => {
  const h = harness({ deleteError: { code: '23503', message: 'violates foreign key constraint "secret_fk"' } }); const tree = await sessionsTab(h)
  await resetBtn(tree).props.onClick()
  assert.deepEqual(h.notices, ['Reset dibatalkan: batch sudah berisi materi/tugas/quiz/absensi. Tidak ada data yang dihapus.'])
  assert.equal(h.calls.includes('insert:sessions'), false)
})
