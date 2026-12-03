// Run the actual chat functions; replace only their external query/authority boundaries.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const mentor = '10000000-0000-4000-8000-000000000001'
const student = '10000000-0000-4000-8000-000000000002'
const graduate = '10000000-0000-4000-8000-000000000003'
const buyer = '10000000-0000-4000-8000-000000000004'
const withdrawn = '10000000-0000-4000-8000-000000000005'
const room = '20000000-0000-4000-8000-000000000001'
const batch = '30000000-0000-4000-8000-000000000001'
const otherBatch = '30000000-0000-4000-8000-000000000002'
const profile = (id, role) => ({ id, role, full_name: id, email: '', avatar_url: null })
const enrollment = (id, role, status, batch_id = batch) => ({ user_id: id, batch_id, status, tier: 'expert', users: profile(id, role) })
const mentorAssignment = (batch_id, user = profile(mentor, 'mentor')) => ({ batch_id, mentor_id: user.id, users: user })
const plain = value => JSON.parse(JSON.stringify(value))
const studentActions = 'src/app/(lms)/(dashboard)/siswa/messages/actions.ts'
const chatAccess = 'src/lib/chat-access.server.ts'

function setup({ user, session = {}, admin = {}, active = [], ensure, blockedRoom }) {
  const calls = []
  function client(tables, kind) {
    return {
      auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
      async rpc(name, ...params) {
        if (name === 'chat_ensure_my_rooms_v1') {
          calls.push({ kind, name, params: plain(params) })
          return ensure()
        }
        const [args] = params
        calls.push({ kind, name, args: plain(args) })
        if (name === 'app_can_access_chat_room') return { data: args.p_room_id !== blockedRoom, error: null }
        if (name === 'get_or_create_direct_chat_room') return { data: room, error: null }
        throw Error(`Unexpected RPC: ${name}`)
      },
      from(table) {
        let rows = tables[table] ?? []
        const query = {
          select() {
            if (table === 'chat_participants') calls.push({ kind, table, select: true })
            return query
          },
          eq(key, value) { rows = rows.filter(row => row[key] === value); return query },
          order() { return query },
          limit() { return query },
          gt() { return query },
          in(key, values) { rows = rows.filter(row => values.includes(row[key])); return query },
          insert(value) { calls.push({ kind, table, insert: plain(value) }); rows = [{ ...value, id: room }]; return query },
          update(value) { calls.push({ kind, table, update: Object.keys(value) }); return query },
          async single() { return { data: rows[0], error: null } },
          async maybeSingle() { return { data: rows[0] ?? null, error: null } },
          then(accept, reject) { return Promise.resolve({ data: rows, error: null }).then(accept, reject) },
        }
        return query
      },
    }
  }
  const deps = {
    'server-only': {},
    'next/cache': {},
    '@/utils/supabase/server': { createClient: async () => client(session, 'session') },
    '@/utils/supabase/admin': { createAdminClient: () => client(admin, 'admin') },
    '@/lib/access-tier': requireModule('src/lib/access-tier.ts'),
    '@/lib/enrollment-authority-actions': { getOwnedClassEnrollments: async () => ({ data: active, error: null }) },
    '@/lib/enrollment-authority.server': { serviceEffectiveEnrollmentTier: async () => 'expert' },
  }
  function load(path) { return requireModule(path, name => {
    if (!Object.hasOwn(deps, name)) throw Error(`Unexpected import: ${name}`)
    return deps[name]
  }) }
  return { load, calls }
}

function requireModule(path, requireDependency) {
  const filename = resolve(__dirname, '..', path)
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  vm.runInNewContext(outputText, { exports, require: requireDependency }, { filename })
  return exports
}

test('chat contract: mentor sees same-batch active and graduated students, not NULL-role, withdrawn or other-batch users', async () => {
  const { load } = setup({ user: mentor, session: {
    users: [profile(mentor, 'mentor')], batch_mentors: [mentorAssignment(batch)],
    enrollments: [enrollment(student, 'siswa', 'aktif'), enrollment(graduate, 'siswa', 'lulus'),
      enrollment(buyer, null, 'aktif'), enrollment(withdrawn, 'siswa', 'mengundurkan diri'),
      enrollment(withdrawn, 'siswa', 'aktif', otherBatch)],
  } })
  const contacts = await load(chatAccess).getAvailableStudentsForMentorSession()
  assert.deepEqual(plain(contacts.map(u => u.id)), [student, graduate])
})

test('chat contract: active student sees only their assigned mentors, not peers', async () => {
  const { load } = setup({ user: student, active: [enrollment(student, 'siswa', 'aktif')],
    session: { users: [profile(student, 'siswa')] },
    admin: { batch_mentors: [mentorAssignment(batch), mentorAssignment(otherBatch, profile(buyer, 'mentor'))],
      enrollments: [enrollment(graduate, 'siswa', 'aktif')] },
  })
  assert.deepEqual(plain((await load(studentActions).getAvailableUsersForStudent()).map(u => u.id)), [mentor])
})

test('chat contract: graduated student sees mentors of their own graduated batch', async () => {
  const { load } = setup({ user: graduate, session: { users: [profile(graduate, 'siswa')],
      enrollments: [enrollment(graduate, 'siswa', 'lulus'), enrollment(student, 'siswa', 'lulus', otherBatch)] },
    admin: { batch_mentors: [mentorAssignment(batch), mentorAssignment(otherBatch, profile(buyer, 'mentor'))] },
  })
  assert.deepEqual(plain((await load(studentActions).getAvailableUsersForStudent()).map(u => u.id)), [mentor])
})

test('chat contract: NULL-role caller cannot use enrollments to list mentors', async () => {
  const { load } = setup({ user: buyer, active: [enrollment(buyer, null, 'aktif')],
    session: { users: [profile(buyer, null)] }, admin: { batch_mentors: [mentorAssignment(batch)] },
  })
  assert.deepEqual(plain(await load(studentActions).getAvailableUsersForStudent()), [])
})

const participation = (id, batch_id) => ({
  user_id: student, room_id: id, last_read_at: null,
  chat_rooms: { id, type: 'group', name: 'Grup Batch', batch_id },
})
const ensureCall = { kind: 'session', name: 'chat_ensure_my_rooms_v1', params: [] }
const participantRead = { kind: 'session', table: 'chat_participants', select: true }

test('chat contract: list awaits one no-args session ensure RPC before reading participants', async () => {
  const session = { chat_participants: [] }
  const { load, calls } = setup({ user: student, session, ensure: async () => {
    await Promise.resolve()
    session.chat_participants.push(participation(room, batch))
    return { data: null, error: null }
  } })
  const rooms = await load(chatAccess).getChatRoomsForSessionUser()
  assert.deepEqual(calls.filter(call => call.name === ensureCall.name || call.select), [ensureCall, participantRead])
  assert.deepEqual(plain(rooms.map(r => r.id)), [room])
})

for (const [mode, ensure] of [
  ['returns an error', async () => ({ data: null, error: { message: 'RPC unavailable' } })],
  ['throws', async () => { throw Error('RPC unavailable') }],
]) {
  test(`chat contract: listing keeps existing authorized rooms when ensure ${mode}`, async () => {
    const blockedRoom = '20000000-0000-4000-8000-000000000002'
    const session = { chat_participants: [participation(room, batch), participation(blockedRoom, otherBatch)] }
    const { load, calls } = setup({ user: student, session, ensure, blockedRoom })
    const rooms = await load(chatAccess).getChatRoomsForSessionUser()
    assert.deepEqual(calls[0], ensureCall)
    assert.deepEqual(plain(rooms.map(r => r.id)), [room])
  })
}

test('chat contract: exact RPC names/arguments and session message insert columns', async () => {
  const { load, calls } = setup({ user: student })
  const { verifyChatRoomAccessForSessionUser, sendMessageForSessionUser } = load(chatAccess)
  const { createDirectChatRoomForSessionUser } = load('src/lib/chat-membership.server.ts')
  assert.equal(await verifyChatRoomAccessForSessionUser(room, false), true)
  assert.deepEqual(plain(await createDirectChatRoomForSessionUser(mentor)), { roomId: room })
  assert.deepEqual(plain(await sendMessageForSessionUser(room, ' Pesan ')), { success: true })
  assert.deepEqual(calls, [
    { kind: 'session', name: 'app_can_access_chat_room', args: { p_room_id: room, p_for_write: false } },
    { kind: 'session', name: 'get_or_create_direct_chat_room', args: { p_counterpart_id: mentor } },
    { kind: 'session', name: 'app_can_access_chat_room', args: { p_room_id: room, p_for_write: true } },
    { kind: 'session', table: 'messages', insert: { room_id: room, sender_id: student, content: 'Pesan' } },
    { kind: 'session', table: 'chat_participants', update: ['last_read_at'] },
  ])
})
