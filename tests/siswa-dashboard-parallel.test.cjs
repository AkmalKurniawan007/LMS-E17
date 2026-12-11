'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const FILE = process.env.SISWA_PAGE || 'src/app/(lms)/(dashboard)/siswa/page.tsx'
const U = '11111111-1111-4111-8111-111111111111'

// Setiap query ditahan sampai semua query independen sudah dimulai; jika serial, test timeout.
async function run() {
  const started = []
  let release
  const gate = new Promise(r => { release = r })
  const rows = {
    in_app_notifications: [], sessions: [],
    enrollments: [{ id: 'e1', tier: 'junior', status: 'aktif', batch_id: 'b1', batches: { id: 'b1', name: 'B', batch_mentors: [] } }],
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
  const getOwned = async () => { started.push('owned'); if (started.length >= 2) release(); await gate; return { data: [{ id: 'e1', batch_id: 'b1', tier: 'junior' }], error: null } }
  const deps = {
    '@/utils/supabase/server': { createClient: async () => client },
    'next/navigation': { redirect: () => { throw new Error('redirect') } },
    './client': { default: 'Client' },
    '@/lib/auth.server': { syncUserRoleIfEnrolled: async () => 'siswa' },
    '@/lib/access-tier': { TIER_RANK: { junior: 1 }, hasCapability: () => false, isEnrollmentTier: t => t === 'junior' },
    '@/lib/enrollment-authority-actions': { getOwnedClassEnrollments: getOwned },
  }
  const exports = {}
  const src = fs.readFileSync(FILE, 'utf8')
  vm.runInNewContext(ts.transpileModule(src, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText,
    { exports, React: { createElement: () => null }, require: n => deps[n], console, Promise, Date })
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('serial: queries not started together')), 500))
  await Promise.race([exports.default(), timeout])
  return started
}

test('siswa dashboard: notifikasi, enrollment, dan tier dimulai bersamaan', async () => {
  const started = await run()
  assert.deepEqual(started.slice(0, 3).sort(), ['enrollments', 'in_app_notifications', 'owned'])
})
