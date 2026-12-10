const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const actorId = '00000000-0000-4000-8000-000000000001'
const batchId = '00000000-0000-4000-8000-000000000002'
const userId = '00000000-0000-4000-8000-000000000003'
const jobId = '00000000-0000-4000-8000-000000000004'
const enrollmentId = '00000000-0000-4000-8000-000000000005'
const token = 'synthetic_recovery_proof'
const rawError = `detail-pribadi-jangan-tampilkan ${token}`
const record = { email: ' PESERTA@Example.INVALID ', full_name: 'Peserta Uji', whatsapp: '08000000000',
  domisili: 'Kota Uji', status: 'umum', instansi: '' }
const ok = (data) => ({ data, error: null })
const error = (code, message = rawError) => ({ data: null, error: { code, message } })
const rpcReply = { outcome: 'enrolled', enrollment_id: enrollmentId, profile_conflicts: [],
  existing_tier: null, existing_status: null }

const compiled = new Map()
function fixture(options = {}) {
  const calls = []
  let lookups = 0
  let metadata = { retained: 'fixture', e17_bootcamp_invite: options.state }
  function query(client, table) {
    const call = { kind: 'query', client, table, filters: [] }
    const chain = {
      select(columns) { call.columns = columns; return chain },
      eq(field, value) { call.filters.push([field, value]); return chain },
      limit(value) { call.limit = value; return chain },
      order() { return chain },
      range(from, to) { call.range = [from, to]; return chain },
      then(resolve, reject) { return run().then(resolve, reject) },
      insert(payload) { call.insert = payload; return chain },
      update(payload) { call.update = payload; return chain },
      single: run,
      maybeSingle: run,
    }
    async function run() {
      calls.push(call)
      switch (table) {
        case 'batches': return ok(options.missingBatch ? null : { id: batchId })
        case 'users': return ok(options.existing || (options.race && lookups++ > 0) ? { id: userId } : null)
        case 'bulk_import_jobs':
          if (call.insert) return ok({ id: jobId })
          if (options.auditLost) throw new Error(rawError)
          return ok({ id: jobId, status: call.update.status })
        case 'bootcamp_document_requirements': {
          const marked = options.marker !== false && !options.staff
          return ok(call.range ? (marked ? [{ user_id: userId, enrollments: { user_id: userId, users: { full_name: 'Peserta Uji' } } }] : [])
            : marked ? { enrollment_id: enrollmentId } : null)
        }
        default: throw new Error(`Unexpected table ${table}`)
      }
    }
    return chain
  }
  const sessionClient = { from: (table) => query('session', table) }
  const service = {
    from: (table) => query('service', table),
    auth: { admin: {
      async createUser(attrs) {
        calls.push({ kind: 'createUser', attrs })
        if (options.race) return error('email_exists', 'A user with this email address has already been registered')
        metadata = { ...metadata, ...attrs.app_metadata }
        return ok({ user: { id: userId } })
      },
      async getUserById(id) {
        calls.push({ kind: 'getUserById', id })
        return ok({ user: { id, email: 'peserta@example.invalid', app_metadata: { ...metadata } } })
      },
      async generateLink(attrs) {
        calls.push({ kind: 'generateLink', attrs })
        return ok({ user: { id: options.linkUserId ?? userId }, properties: { hashed_token: token, action_link: `https://unused.invalid/${token}` } })
      },
      async updateUserById(id, attrs) {
        calls.push({ kind: 'updateUserById', id, attrs })
        metadata = { ...metadata, ...attrs.app_metadata }
        return ok({ user: { id, app_metadata: { ...metadata } } })
      },
    } },
    async rpc(name, args) {
      calls.push({ kind: 'rpc', name, args })
      return options.rpcError ? error('40001') : ok(options.rpcReply ?? rpcReply)
    },
  }
  const mocks = {
    'server-only': {},
    '@/utils/supabase/admin': { createAdminClient: () => { calls.push({ kind: 'service' }); return service } },
    '@/lib/sensitive-read-auth.server': {
      isStrictUuid: (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value),
      async verifyAdminSensitiveRead() {
        calls.push({ kind: 'verify' })
        return options.denied ? { ok: false, error: rawError } : { ok: true, userId: actorId, sessionClient }
      },
    },
    '@/lib/email-service': {
      async sendEmail(message) {
        calls.push({ kind: 'email', message })
        if (options.emailThrows) throw new Error(rawError)
        return options.simulated ? { success: true, simulated: true } : { success: true, simulated: false }
      },
    },
  }
  const loaded = new Map()
  function load(relative) {
    if (loaded.has(relative)) return loaded.get(relative)
    const filename = path.resolve(__dirname, '..', relative)
    if (!compiled.has(filename)) {
      const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        fileName: filename,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      })
      compiled.set(filename, new Function('require', 'module', 'exports', 'process', source.outputText))
    }
    const mod = { exports: {} }
    loaded.set(relative, mod.exports)
    compiled.get(filename)((key) => {
      if (Object.hasOwn(mocks, key)) return mocks[key]
      assert.match(key, /^@\/lib\//, `Dependency not mocked: ${key}`)
      return load(`src/${key.slice(2)}.ts`)
    }, mod, mod.exports, { env: { NEXT_PUBLIC_SITE_URL: 'https://e17.example.invalid', NODE_ENV: 'production' } })
    return mod.exports
  }
  const actions = load('src/app/(lms)/(dashboard)/admin/students/import-bootcamp/actions.ts')
  return { ...actions, calls, run: (records = [record], numbers) => actions.importBootcampParticipants(records, batchId, numbers),
    byKind: (kind) => calls.filter((call) => call.kind === kind) }
}

function noLeaks(result) {
  const serialized = JSON.stringify(result)
  assert.ok(!serialized.includes(rawError) && !serialized.includes(token) && !serialized.includes('token_hash'))
}

test('impor dan kirim ulang ditolak tanpa I/O lain ketika bukan Admin', async () => {
  const f = fixture({ denied: true })
  const results = [await f.run(), await f.resendBootcampInvite(userId), await f.listPendingBootcampInvites(batchId)]
  assert.ok(results.every((r) => r.ok === false))
  assert.deepEqual(f.calls.map((c) => c.kind), ['verify', 'verify', 'verify'])
  noLeaks(results)
})

test('aksi memvalidasi ulang input dan menolak potongan lebih dari 10 baris sebelum I/O', async () => {
  const f = fixture()
  const invalid = await f.run([{ ...record, whatsapp: '123', status: 'bebas' }])
  assert.equal(invalid.ok, false)
  assert.deepEqual(invalid.validationErrors.map((e) => e.field), ['whatsapp', 'status'])
  assert.equal((await f.run(Array(11).fill(record))).ok, false)
  assert.deepEqual(f.calls.map((c) => c.kind), ['verify', 'verify'])
})

test('batch harus ditemukan dengan klien sesi sebelum ada audit atau mutasi', async () => {
  const f = fixture({ missingBatch: true })
  assert.equal((await f.run()).ok, false)
  assert.deepEqual(f.calls.map((c) => [c.kind, c.client, c.table]), [
    ['verify', undefined, undefined], ['query', 'session', 'batches'],
  ])
})

test('akun baru tanpa sandi, RPC terverifikasi, email pemulihan LMS, audit selesai', async () => {
  const f = fixture()
  const result = await f.run()
  assert.equal(result.ok, true)
  assert.equal(result.results[0].outcome, 'enrolled')
  assert.deepEqual(f.byKind('createUser')[0].attrs, {
    email: 'peserta@example.invalid', email_confirm: true, user_metadata: { full_name: 'Peserta Uji' },
    app_metadata: { e17_bootcamp_invite: 'pending' },
  })
  assert.equal('password' in f.byKind('createUser')[0].attrs, false)
  assert.deepEqual(f.byKind('rpc')[0], { kind: 'rpc', name: 'bootcamp_import_participant_v1', args: {
    p_actor_id: actorId, p_batch_id: batchId, p_user_id: userId, p_full_name: 'Peserta Uji',
    p_phone: '08000000000', p_domicile: 'Kota Uji', p_institution: '', p_current_status: 'Umum',
  } })
  assert.deepEqual(f.byKind('generateLink')[0].attrs, { type: 'recovery', email: 'peserta@example.invalid' })
  const message = f.byKind('email')[0].message
  const link = `https://e17.example.invalid/update-password?token_hash=${token}&type=recovery&context=lms&locale=id&flow=bootcamp`
  assert.equal(message.subject, 'Buat kata sandi akun Bootcamp E17 Course')
  assert.equal(message.logSafe, true)
  assert.equal(f.byKind('updateUserById')[0].attrs.app_metadata.e17_bootcamp_invite, 'sent')
  assert.equal((await f.resendBootcampInvite(userId)).ok, false)
  assert.equal(f.byKind('generateLink').length, 1)
  assert.ok(message.text.includes(link))
  assert.ok(message.html.includes(link.replaceAll('&', '&amp;')))
  assert.ok(!message.text.includes('unused.invalid'))
  assert.ok(f.calls.findIndex((c) => c.kind === 'rpc') < f.calls.findIndex((c) => c.kind === 'email'))
  const [start, end] = f.calls.filter((c) => c.table === 'bulk_import_jobs')
  assert.deepEqual(start.insert, { batch_id: batchId, created_by: actorId, status: 'processing', log_details: [] })
  assert.equal(end.update.status, 'completed')
  assert.deepEqual(end.filters, [['id', jobId], ['batch_id', batchId], ['created_by', actorId], ['status', 'processing']])
  noLeaks([result, end.update])
})

test('akun lama dipakai tanpa membuat akun atau mengirim email, konflik hanya nama kolom', async () => {
  const f = fixture({ existing: true, rpcReply: { ...rpcReply, profile_conflicts: [
    { field: 'domicile', value: rawError }, { field: rawError },
  ] } })
  const result = await f.run()
  assert.equal(result.results[0].outcome, 'enrolled')
  assert.deepEqual(result.results[0].profileConflicts, ['domicile'])
  for (const kind of ['createUser', 'generateLink', 'email', 'updateUserById']) assert.equal(f.byKind(kind).length, 0)
  noLeaks(result)
})

test('race akun terdaftar dibaca ulang dan diperlakukan sebagai akun lama', async () => {
  const f = fixture({ race: true })
  assert.equal((await f.run()).results[0].outcome, 'enrolled')
  const lookups = f.calls.filter((c) => c.table === 'users')
  assert.equal(lookups.length, 2)
  assert.deepEqual(lookups[1].filters, [['email', 'peserta@example.invalid']])
  assert.equal(f.byKind('email').length, 0)
})

test('staf dilewati dan enrollment lama menampilkan tier/status lama', async () => {
  for (const outcome of ['staff_skipped', 'already_enrolled']) {
    const f = fixture({ existing: true, rpcReply: { ...rpcReply, outcome, existing_tier: 'expert', existing_status: 'lulus' } })
    const { results: [row] } = await f.run()
    assert.equal(row.outcome, outcome)
    assert.equal(row.existingTier, outcome === 'already_enrolled' ? 'expert' : undefined)
    assert.equal(row.existingStatus, outcome === 'already_enrolled' ? 'lulus' : undefined)
    assert.equal(f.byKind('email').length, 0)
  }
})

test('email gagal atau simulasi tidak membatalkan enrollment dan bisa dikirim ulang', async () => {
  for (const options of [{ emailThrows: true }, { simulated: true }]) {
    const f = fixture(options)
    const result = await f.run()
    assert.equal(result.results[0].outcome, 'enrolled')
    assert.match(result.results[0].message, /email belum terkirim/i)
    assert.equal(result.results[0].resendUserId, userId)
    assert.equal(f.byKind('updateUserById')[0].attrs.app_metadata.e17_bootcamp_invite, 'failed')
    const queue = await f.listPendingBootcampInvites(batchId)
    assert.equal(queue.ok, true)
    assert.deepEqual(queue.participants.map(({ name, email }) => ({ name, email })), [{ name: 'Peserta Uji', email: 'peserta@example.invalid' }])
    assert.equal(typeof queue.participants[0].resend, 'function')
    assert.ok(f.calls.find((call) => call.range).filters.some(([field, value]) => field === 'enrollments.batch_id' && value === batchId))
    assert.equal(f.calls.find((c) => c.update).update.status, 'partial_success')
    noLeaks([result, f.calls.find((c) => c.update).update])
  }
})

test('kirim ulang hanya jika penanda cocok dengan enrollment bulk_import Bootcamp aktif', async () => {
  for (const marker of [false, true]) {
    const f = fixture({ marker, state: 'pending' })
    const result = await f.resendBootcampInvite(userId)
    assert.equal(result.ok, marker)
    assert.equal(f.byKind('generateLink').length, Number(marker))
    assert.equal(f.byKind('service').length, Number(marker))
    const query = f.calls.find((c) => c.table === 'bootcamp_document_requirements')
    assert.equal(query.client, 'session')
    assert.match(query.columns, /enrollments!inner\(/)
    for (const pair of [['user_id', userId], ['enrollments.user_id', userId], ['enrollments.status', 'aktif'],
      ['enrollments.tier', 'bootcamp'], ['enrollments.enrollment_source', 'bulk_import'], ['enrollments.users.role', 'siswa']]) {
      assert.ok(query.filters.some(([field, value]) => field === pair[0] && value === pair[1]))
    }
    noLeaks(result)
  }
})

test('impor campuran hanya meneruskan baris valid ke RPC', async () => {
  const f = fixture({ existing: true })
  const result = await f.run([{ ...record, email: 'tidak valid' }, record, { ...record, email: 'kedua@example.invalid' }], [7, 14, 20])
  assert.equal(result.ok, true)
  assert.deepEqual(result.results.map((row) => row.row), [14, 20])
  assert.deepEqual(result.validationErrors.map((entry) => entry.row), [7])
  const log = f.calls.find((c) => c.update).update.log_details
  assert.deepEqual(log.map((row) => [row.row, row.status]), [[14, 'success'], [20, 'success'], [7, 'rejected']])
  assert.equal(f.byKind('rpc').length, 2)
  assert.equal(f.calls.find((c) => c.update).update.status, 'partial_success')
})

test('impor ulang merekonsiliasi undangan pending/failed setelah RPC mengonfirmasi enrollment', async () => {
  for (const [state, outcome] of [['pending', 'enrolled'], ['failed', 'already_enrolled']]) {
    const f = fixture({ existing: true, state, rpcReply: { ...rpcReply, outcome } })
    assert.equal((await f.run()).results[0].outcome, outcome)
    assert.equal(f.byKind('createUser').length, 0)
    assert.equal(f.byKind('generateLink').length, 1)
  }
})

test('akun tanpa status undangan, sent, atau staf tidak bisa mendapat tautan dari impor atau kirim ulang', async () => {
  for (const options of [{}, { state: 'sent' }, { state: 'pending', staff: true, rpcReply: { outcome: 'staff_skipped' } }]) {
    const f = fixture({ ...options, existing: true })
    await f.run()
    assert.equal((await f.resendBootcampInvite(userId)).ok, false)
    assert.equal((await f.listPendingBootcampInvites(batchId)).participants.length, 0)
    assert.equal(f.byKind('generateLink').length, 0)
  }
})

test('tautan untuk ID akun lain tidak dikirim dan undangan tetap dapat dikirim ulang', async () => {
  const f = fixture({ linkUserId: actorId })
  const { results: [row] } = await f.run()
  assert.equal(row.outcome, 'enrolled')
  assert.equal(row.resendUserId, userId)
  assert.equal(f.byKind('email').length, 0)
  noLeaks(row)
})

test('error RPC dan audit ditampilkan aman tanpa menghapus rincian hasil', async () => {
  const f = fixture({ rpcError: true, auditLost: true })
  const result = await f.run()
  assert.equal(result.results[0].outcome, 'error')
  assert.match(result.auditWarning, /belum dapat dikonfirmasi/)
  assert.equal(f.byKind('generateLink').length, 0)
  noLeaks([result, f.calls.find((c) => c.update).update])
})
