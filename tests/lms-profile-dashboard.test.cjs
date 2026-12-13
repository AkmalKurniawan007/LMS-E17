const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const read = file => readFileSync(`src/app/(lms)/(dashboard)/${file}`, 'utf8')

function load(file, client, deps) {
  const exports = {}
  const js = ts.transpileModule(read(file), { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText
  deps['@/utils/supabase/server'] = { createClient: async () => client }
  new Function('exports', 'require', js)(exports, name => deps[name])
  return exports
}

test('profile recovery ignores caller email, requires authenticated email and uses LMS context', async () => {
  const calls = []
  let user = { email: 'self@example.org' }
  const { resetProfilePassword } = load('profile/actions.ts', { auth: { getUser: async () => ({ data: { user } }) } }, {
    '@/lib/password-recovery.server': { requestPasswordRecovery: async (...args) => { calls.push(args); return { status: 'rate_limited' } } },
  })
  assert.equal(await resetProfilePassword('other@example.org'), 'rate_limited')
  user = null
  assert.equal(await resetProfilePassword('other@example.org'), 'request_unavailable')
  assert.deepEqual(calls, [['self@example.org', { context: 'lms', locale: 'id' }]])
  const profile = read('profile/page.tsx')
  assert.doesNotMatch(profile, /resetPasswordForEmail/)
  assert.match(profile, /await resetProfilePassword\(\)/)
  assert.match(profile, /request_accepted/)
  assert.match(profile, /rate_limited/)
})

test('empty profile date is saved as null', () => {
  assert.ok(read('profile/page.tsx').includes('birth_date: profile.birth_date || null'))
})

test('dashboard attendance link goes straight to the same batch in Kelas Saya', () => {
  const client = read('siswa/client.tsx')
  assert.match(client, /href=\{`\/siswa\/courses\?batch=\$\{encodeURIComponent\(activeBootcamp\.id\)\}`\}[^>]*>Kehadiran per sesi<\/Link>/)
  assert.doesNotMatch(client, /href="\/siswa\/attendance"/)
})

test('old attendance URL redirects to the existing student course page', async () => {
  const { default: config } = load('../../../../next.config.ts', null, { 'next-intl/plugin': { default: () => config => config } })
  assert.deepEqual((await config.redirects?.())?.find(r => r.source === '/siswa/attendance'), {
    source: '/siswa/attendance', destination: '/siswa/courses', permanent: false,
  })
  assert.ok(read('siswa/courses/page.tsx').includes('Sudah Absen'))
})

const today = new Date().toLocaleDateString('sv-SE')
const meeting = 'https://meet.example.org/room'
const schedule = load('../../../lib/session-schedule-window.ts', null, {})
async function dashboard(fields = {}, timezone) {
  const rows = {
    enrollments: [{ id: 'e', batch_id: 'b', batches: { id: 'b', timezone } }],
    sessions: [{ id: 's', scheduled_at: `${today}T00:00:00Z`, session_type: 'online', meeting_link: meeting, meeting_link_status: 'approved', ...fields }],
  }
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'u' } } }) },
    from(table) {
      const chain = new Proxy({}, { get: (_, key) => key === 'then' ? resolve => resolve({ data: rows[table] || [] }) : () => chain })
      return chain
    },
  }
  const page = load('siswa/page.tsx', client, {
    '@/lib/session-schedule-window': schedule,
    'react/jsx-runtime': { jsx: (_, props) => props.initialData }, './client': {},
    '@/lib/auth.server': { syncUserRoleIfEnrolled: async () => {} },
    '@/lib/access-tier': { isEnrollmentTier: () => true, hasCapability: () => false },
    '@/lib/enrollment-authority-actions': { getOwnedClassEnrollments: async () => ({ data: [{ id: 'e', batch_id: 'b', tier: 'junior' }] }) },
  })
  return page.default()
}

for (const [timezone, zone, fallback] of [['WITA', 'WITA', '11:20'], ['WIT', 'WIT', '12:20'], ['invalid', 'WIB', '10:20']]) {
  test(`card and calendar preserve local times and format fallback for ${timezone}`, async () => {
    for (const [fields, time] of [
      [{ start_time: '09:00:00', end_time: '11:00:00' }, '09:00–11:00'],
      [{ scheduled_at: `${today}T03:20:00Z` }, fallback],
    ]) {
      const data = await dashboard(fields, timezone)
      assert.ok(data.nextSession.date.endsWith(`${time} ${zone}`), data.nextSession.date)
      assert.equal(data.calendarEvents[0].items[0].time, `${time} ${zone}`)
    }
  })
}

test('timestamp fallback crosses midnight in the batch zone on both views', async () => {
  const next = new Date(`${today}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const data = await dashboard({ scheduled_at: `${today}T16:30:00Z` }, 'Asia/Jayapura')
  assert.equal(data.calendarEvents[0].date, next.toISOString().slice(0, 10))
  assert.equal(data.nextSession.date, `${next.toLocaleDateString('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })}, 01:30 WIT`)
})

test('only approved online HTTPS sessions expose a join link', async () => {
  assert.equal((await dashboard()).nextSession.link, meeting)
  for (const fields of [{ session_type: 'offline' }, { meeting_link_status: 'pending' }, { meeting_link: null }, { meeting_link: 'https://' }, { meeting_link: 'http://example.org' }, { meeting_link: 'javascript:alert(1)' }]) {
    assert.equal((await dashboard(fields)).nextSession.link, null)
  }
  const client = read('siswa/client.tsx')
  assert.ok(/nextSession.mode === 'Online' &&[\s\S]*nextSession.link \?[\s\S]*target="_blank" rel="noopener noreferrer"[\s\S]*<Button disabled[^>]*>\s*Link kelas belum tersedia/.test(client))
  assert.doesNotMatch(client, /Passcode Zoom|Masuk Ruang Kelas/)
})

test('session card and calendar prefer wall times, then Jakarta timestamp, not midnight date tokens', async () => {
  for (const [fields, expected] of [
    [{ start_time: '09:05:00', end_time: '11:30:00' }, '09:05–11:30 WIB'],
    [{ start_time: '08:15:00' }, '08:15 WIB'],
    [{ scheduled_at: `${today}T03:20:00Z` }, '10:20 WIB'],
    [{}, 'Waktu menyusul'],
  ]) {
    const data = await dashboard(fields)
    assert.ok(data.nextSession.date.endsWith(expected), data.nextSession.date)
    assert.equal(data.calendarEvents[0].items[0].time, expected)
  }
})
