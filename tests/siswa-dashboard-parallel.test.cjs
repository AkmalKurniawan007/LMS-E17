'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const FILE = process.env.SISWA_PAGE || 'src/app/(lms)/(dashboard)/siswa/page.tsx'
const U = '11111111-1111-4111-8111-111111111111'

// Setiap query ditahan sampai semua query independen sudah dimulai; jika serial, test timeout.
async function run({ time, lateGraceHours = 0 } = {}) {
  const Clock = time ? class extends Date {
    constructor(...args) { super(...(args.length ? args : [Clock.now()])) }
    static now() { return Date.parse(`2026-12-12T${time}+07:00`) }
  } : Date
  const started = []
  let release
  const gate = new Promise(r => { release = r })
  const rows = {
    in_app_notifications: [], sessions: [],
    enrollments: [{ id: 'e1', tier: 'junior', status: 'aktif', batch_id: 'b1', batches: { id: 'b1', name: 'B', batch_mentors: [] } }],
  }
  if (time) {
    rows.sessions = [{ id: 's1' }]
    rows.enrollments[0].tier = 'complete'
    rows.tasks = ['open', 'sent'].map(id => ({ id, deadline: '2026-12-12T10:00:00+07:00' }))
    rows.task_submissions = [{ task_id: 'sent' }]
  }
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: U } }, error: null }) },
    from(table) {
      const chain = new Proxy({}, { get: (_, k) => k === 'then'
        ? (res, rej) => { started.push(table); if (started.length >= 2) release(); return gate.then(() => ({ data: rows[table] ?? [], error: null })).then(res, rej) }
        : () => chain })
      return chain
    },
  }
  const getOwned = async () => { started.push('owned'); if (started.length >= 2) release(); await gate; return { data: rows.enrollments, error: null } }
  const deps = {
    '@/utils/supabase/server': { createClient: async () => client },
    'next/navigation': { redirect: () => { throw new Error('redirect') } },
    './client': { default: 'Client' },
    '@/lib/auth.server': { syncUserRoleIfEnrolled: async () => 'siswa' },
    '@/lib/access-tier': { TIER_RANK: { junior: 1, complete: 3 }, hasCapability: t => t === 'complete', isEnrollmentTier: t => ['junior', 'complete'].includes(t) },
    '@/lib/app-settings.server': { getAppSettings: async () => ({ lateGraceHours }) },
    '@/lib/task-deadline': {},
    '@/lib/enrollment-authority-actions': { getOwnedClassEnrollments: getOwned },
  }
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/task-deadline.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { exports: deps['@/lib/task-deadline'], require: n => deps[n], Date: Clock })
  const exports = {}
  const src = fs.readFileSync(FILE, 'utf8')
  vm.runInNewContext(ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText,
    { exports, React: { createElement: (_, props) => props.initialData }, require: n => deps[n], console, Promise, Date: Clock })
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('serial: queries not started together')), 500))
  const data = await Promise.race([exports.default(), timeout])
  return { started, data }
}

test('siswa dashboard: notifikasi, enrollment, dan tier dimulai bersamaan', async () => {
  const { started } = await run()
  assert.deepEqual(started.slice(0, 3).sort(), ['enrollments', 'in_app_notifications', 'owned'])
})

test('dashboard: tugas 10.00 tetap perlu dikerjakan sampai batas toleransi', async () => {
  for (const [time, lateGraceHours, ids] of [
    ['10:30:00', 2, ['open']], ['12:00:00', 2, ['open']], ['12:00:01', 2, []], ['10:30:00', 0, []],
  ]) {
    const { data } = await run({ time, lateGraceHours })
    assert.deepEqual(Array.from(data.pendingTasks, task => task.id), ids, `${time}, toleransi ${lateGraceHours} jam`)
  }
})
