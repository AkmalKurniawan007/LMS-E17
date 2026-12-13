const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
require('next/dist/server/node-environment-baseline')

const dashboard = 'src/app/(lms)/(dashboard)'
const docs = `${dashboard}/profile/lengkapi-dokumen`
const route = '/profile/lengkapi-dokumen'
const uid = '00000000-0000-4000-8000-000000000001'
const photo = `${uid}/pas_foto-00000000-0000-4000-8000-000000000002.jpg`
const alternate = `${uid}/pas_foto-00000000-0000-4000-8000-000000000003.jpg`
const token = 'synthetic-only-upload-token'
const raw = `private fixture: ${photo} ${alternate} ${token}`
const ok = data => ({ data, error: null })
const fail = () => ({ data: null, error: { message: raw } })
const redirect = target => { throw new Error(`redirect:${target}`) }

const compiled = new Map()
function loader(mocks) {
  const modules = new Map()
  return function load(file) {
    if (modules.has(file)) return modules.get(file).exports
    if (!compiled.has(file)) {
      const filename = path.join(__dirname, '..', file)
      assert.ok(fs.existsSync(filename), `Modul Task 5 belum ada: ${file}`)
      const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        fileName: filename,
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      })
      compiled.set(file, new Function('require', 'exports', 'module', 'console', 'FormData', 'process', 'fetch', outputText))
    }
    const module = { exports: {} }
    modules.set(file, module)
    compiled.get(file)(name => {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name.startsWith('@/')) return load(`src/${name.slice(2)}.ts`)
      return require(name)
    }, module.exports, module, mocks.console ?? console, mocks.FormData ?? FormData, mocks.process ?? process, mocks.fetch)
    return module.exports
  }
}

function dataClient(options, calls, onRole) {
  return table => {
    const steps = []
    const result = () => {
      if (options.throwQuery && steps[0]?.[1] !== 'role') throw new Error(raw)
      if (steps[0]?.[0] === 'update') return options.updateError ? fail() : ok(options.updateRows ?? [{ id: uid }])
      if (table === 'bootcamp_document_requirements') return options.markerError ? fail() : ok(options.markers ?? [])
      if (steps[0]?.[1] === 'birth_date') return options.birthError ? fail() : ok({ birth_date: options.birth ?? null })
      onRole?.()
      return ok({ role: options.role ?? 'siswa' })
    }
    const b = new Proxy({}, { get: (_, m) => m === 'then' ? (a, r) => new Promise(res => res(result())).then(a, r)
      : (...args) => { steps.push([m, ...args]); calls.push({ q: [table, m, ...args] }); return b } })
    return b
  }
}
const queries = calls => calls.filter(c => c?.q).map(c => c.q)
const scopeQueries = [
  ['bootcamp_document_requirements', 'select', 'enrollment_id, enrollments!inner(id)'],
  ['bootcamp_document_requirements', 'eq', 'user_id', uid],
  ['bootcamp_document_requirements', 'eq', 'enrollments.status', 'aktif'],
  ['bootcamp_document_requirements', 'eq', 'enrollments.tier', 'bootcamp'],
  ['bootcamp_document_requirements', 'eq', 'enrollments.enrollment_source', 'bulk_import'],
  ['bootcamp_document_requirements', 'limit', 1],
]

function fixture(options = {}) {
  const calls = []
  const logs = []
  let recorded = false
  const objects = new Set([photo, alternate])
  let winner
  const session = {
    auth: { async getUser() { calls.push('auth'); return options.anon ? fail() : ok({ user: { id: uid } }) } },
    from: dataClient(options, calls),
    async rpc(name, ...args) {
      calls.push(['session-rpc', name, ...args])
      if (options.throwRead) throw new Error(raw)
      if (options.readError || (recorded && options.postReadError)) return fail()
      return ok(recorded ? (options.after ?? ['ijazah']) : (options.missing ?? ['pas_foto', 'ijazah']))
    },
  }
  const bucket = {
    async createSignedUploadUrl(file, opts) {
      calls.push(['sign', file, opts])
      return options.signError ? fail() : ok({ token, path: file, signedUrl: `https://example.invalid/${token}` })
    },
    download(file) {
      calls.push(['download', file])
      return { async asStream() {
        if (options.downloadMissing) return { data: null, error: { status: 404, statusCode: '404', message: raw } }
        if (options.downloadError || (options.lostFirstResponse && !objects.has(file))) return fail()
        const chunks = (options.chunks ?? [[255], [216, 255, 0]]).slice()
        return ok(new ReadableStream({
          pull(controller) {
            calls.push('pull')
            if (chunks.length) controller.enqueue(Uint8Array.from(chunks.shift()))
            else controller.close()
          },
          cancel() { calls.push('cancel') },
        }, { highWaterMark: 0 }))
      } }
    },
    async remove(files) {
      calls.push(['remove', files])
      if (options.removeError) throw new Error(raw)
      for (const file of files) objects.delete(file)
      return ok([])
    },
  }
  const service = {
    storage: { from(name) { calls.push(['bucket', name]); return bucket } },
    async rpc(name, args) {
      calls.push(['service-rpc', name, args])
      if (options.recordError) return options.recordError === true ? fail() : { data: null, error: options.recordError }
      if (!recorded) winner = args.p_path
      if (!recorded && options.lostFirstResponse) {
        recorded = true
        throw new Error(raw)
      }
      recorded = true
      return ok({ kind: args.p_kind, uploaded_at: '2026-12-08T00:00:00Z', ...options.extraReceipt })
    },
  }
  const log = (...args) => logs.push(args)
  const load = loader({
    'server-only': {},
    'next/navigation': { redirect },
    './upload-client': { __esModule: true, default: () => null },
    '@/utils/supabase/server': { createClient: async () => session },
    '@/utils/supabase/admin': { createAdminClient: () => { calls.push('service'); return service } },
    console: { error: log, warn: log, log, info: log },
  })
  return { calls, logs, load, objects, winner: () => winner, actions: () => load(`${docs}/actions.ts`) }
}

const missingCall = ['session-rpc', 'my_bootcamp_missing_documents_v1']

test('document page redirects when complete and renders for a missing document', async () => {
  for (const missing of [[], ['pas_foto']]) {
    const f = fixture({ missing })
    const render = () => f.load(`${docs}/page.tsx`).default()
    if (!missing.length) await assert.rejects(render, { message: 'redirect:/siswa' })
    else assert.ok(await render())
    assert.deepEqual(f.calls.filter(c => !c?.q), ['auth', missingCall])
  }
})

test('document page redirects only when documents are complete and birth date is not missing', async () => {
  for (const [options, redirects, birthMissing] of [
    [{ missing: [] }, true],
    [{ missing: [], markers: [{ enrollment_id: 'e' }], birth: '2000-01-02' }, true],
    [{ missing: [], markers: [{ enrollment_id: 'e' }], birth: null }, false, true],
    [{ missing: [], markerError: true }, false, true],
    [{ missing: ['ijazah'], markers: [{ enrollment_id: 'e' }], birth: '2000-01-02' }, false, false],
  ]) {
    const f = fixture(options)
    const render = () => f.load(`${docs}/page.tsx`).default()
    if (redirects) await assert.rejects(render, { message: 'redirect:/siswa' })
    else {
      const page = await render()
      assert.equal(page.props.children[1].props.initialBirthDateMissing, birthMissing)
      assert.match(JSON.stringify(page.props.children[0]), /Tanggal Lahir/)
    }
  }
})

test('readBirthDateMissing needs an active bulk_import Bootcamp marker and an empty own birth date', async () => {
  for (const [options, expected] of [
    [{ markers: [] }, false],
    [{ markers: [{ enrollment_id: 'e' }], birth: '2000-01-02' }, false],
    [{ markers: [{ enrollment_id: 'e' }], birth: null }, true],
    [{ markerError: true }, null], [{ throwQuery: true }, null],
    [{ markers: [{ enrollment_id: 'e' }], birthError: true }, null],
  ]) {
    const f = fixture(options)
    const { readBirthDateMissing } = f.load('src/lib/bootcamp-documents.server.ts')
    assert.equal(await readBirthDateMissing((await f.load('src/lib/bootcamp-documents.server.ts').getDocumentSession()).client, uid), expected)
    assert.deepEqual(queries(f.calls).slice(0, scopeQueries.length), scopeQueries)
    if (expected === false && !options.markers.length) assert.equal(queries(f.calls).length, scopeQueries.length)
    else if (options.markers?.length) assert.deepEqual(queries(f.calls).slice(scopeQueries.length), [
      ['users', 'select', 'birth_date'], ['users', 'eq', 'id', uid], ['users', 'single']])
    assert.doesNotMatch(JSON.stringify(f.logs), /private fixture/)
  }
})

test('saveBirthDate validates strictly and updates only own birth_date', async () => {
  const f = fixture()
  const { saveBirthDate } = f.actions()
  for (const bad of [undefined, 20000101, '2000-1-01', '2000-01-01 ', '2000-02-30', '2001-02-29', '2999-01-01', '1899-12-31', '2000-13-01'])
    assert.equal((await saveBirthDate(bad)).ok, false, String(bad))
  assert.deepEqual(queries(f.calls), [])
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
  for (const good of ['1900-01-01', '2000-02-29', today]) {
    f.calls.length = 0
    assert.deepEqual(await saveBirthDate(good), { ok: true })
    assert.deepEqual(queries(f.calls), [['users', 'update', { birth_date: good }], ['users', 'eq', 'id', uid], ['users', 'select', 'id']])
  }
  for (const options of [{ updateError: true }, { throwQuery: true }, { updateRows: [] }]) {
    const g = fixture(options)
    const result = await g.actions().saveBirthDate('2000-01-01')
    assert.equal(result.ok, false)
    assert.doesNotMatch(JSON.stringify([result, g.logs]), /private fixture/)
  }
  const anon = fixture({ anon: true })
  assert.equal((await anon.actions().saveBirthDate('2000-01-01')).ok, false)
  assert.deepEqual(queries(anon.calls), [])
})

test('both actions require a fresh authenticated user before storage or RPC access', async () => {
  const f = fixture({ anon: true })
  const { prepareDocumentUpload, confirmDocumentUpload } = f.actions()
  assert.equal((await prepareDocumentUpload('pas_foto', 'image/jpeg', 9)).ok, false)
  assert.equal((await confirmDocumentUpload('pas_foto', photo)).ok, false)
  assert.deepEqual(f.calls, ['auth', 'auth'])
})

test('prepare rejects wrong kind, MIME, or size before issuing a grant', async () => {
  const f = fixture()
  const { prepareDocumentUpload } = f.actions()
  for (const args of [
    ['ktp', 'image/jpeg', 9], ['pas_foto', 'application/pdf', 9], ['ijazah', 'text/plain', 9],
    ['ijazah', 'constructor', 9], ['pas_foto', 'image/jpeg', 2 * 1024 ** 2 + 1],
    ['ijazah', 'application/pdf', 5 * 1024 ** 2 + 1], ['ijazah', 'image/png', 0],
    ['pas_foto', 'image/jpeg', 3.5], ['pas_foto', 'image/jpeg', '9'],
  ]) assert.equal((await prepareDocumentUpload(...args)).ok, false, JSON.stringify(args))
  assert.ok(!f.calls.includes('service'))
})

test('prepare only grants missing kinds, using a session-owned path and no upsert', async () => {
  for (const [kind, mime, size, ext] of [
    ['pas_foto', 'image/jpeg', 2 * 1024 ** 2, 'jpg'], ['ijazah', 'application/pdf', 5 * 1024 ** 2, 'pdf'],
  ]) {
    const f = fixture({ missing: [kind] })
    const { prepareDocumentUpload } = f.actions()
    const result = await prepareDocumentUpload(kind, mime, size)
    assert.equal(result.ok, true)
    assert.match(result.path, new RegExp(`^${uid}/${kind}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\\.${ext}$`))
    assert.deepEqual(result, { ok: true, path: result.path, token })
    assert.deepEqual(f.calls, ['auth', missingCall, 'service', ['bucket', 'participant-documents'], ['sign', result.path, { upsert: false }]])
  }
  for (const options of [{ missing: ['ijazah'] }, { missing: [] }, { readError: true }]) {
    const f = fixture(options)
    assert.equal((await f.actions().prepareDocumentUpload('pas_foto', 'image/jpeg', 9)).ok, false)
    assert.ok(!f.calls.includes('service'))
  }
})

test('confirm rejects other owners, wrong kind, traversals, non-v4, and invalid extensions', async () => {
  const f = fixture()
  const { confirmDocumentUpload } = f.actions()
  for (const file of [photo.replace(uid, uid.slice(0, -1) + '9'), photo.replace('pas_foto', 'ijazah'),
    photo.replace('/', '/../'), photo.replace('-4000-', '-5000-'), photo.replace('-8000-', '-7000-'),
    photo.replace('.jpg', '.pdf'), photo + '\n', photo + '/x']) {
    assert.equal((await confirmDocumentUpload('pas_foto', file)).ok, false, JSON.stringify(file))
  }
  assert.ok(!f.calls.includes('service'))
})

test('confirm rejects and removes an object with a forged signature', async () => {
  const f = fixture({ chunks: [[37, 80, 68, 70, 45]] })
  const result = await f.actions().confirmDocumentUpload('pas_foto', photo)
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'invalid')
  assert.deepEqual(f.calls.filter(c => c[0] === 'remove'), [['remove', [photo]]])
  assert.ok(!f.calls.some(c => c[0] === 'service-rpc'))
})

test('confirm caps a stream at the first excess byte, cancels it, and removes the object', async () => {
  const f = fixture({ chunks: [new Uint8Array(2 * 1024 ** 2), [1], [2]] })
  assert.equal((await f.actions().confirmDocumentUpload('pas_foto', photo)).ok, false)
  assert.equal(f.calls.filter(c => c === 'pull').length, 2)
  assert.ok(f.calls.includes('cancel'))
  assert.deepEqual(f.calls.filter(c => c[0] === 'remove'), [['remove', [photo]]])
  assert.ok(!f.calls.some(c => c[0] === 'service-rpc'))
})

test('confirm accepts JPEG/PNG/PDF signatures and returns missing status without returning paths', async () => {
  for (const [kind, file, chunks] of [
    ['pas_foto', photo, [[255], [216, 255, 0]]],
    ['ijazah', photo.replace('pas_foto', 'ijazah').replace('.jpg', '.png'), [[137, 80, 78, 71, 13, 10, 26, 10]]],
    ['ijazah', photo.replace('pas_foto', 'ijazah').replace('.jpg', '.pdf'), [[37, 80, 68, 70, 45]]],
  ]) {
    const f = fixture({ chunks, extraReceipt: { previous_path: alternate }, after: [] })
    assert.deepEqual(await f.actions().confirmDocumentUpload(kind, file), { ok: true, missing: [] })
    assert.deepEqual(f.calls.filter(c => c[0] === 'service-rpc' || c[0] === 'remove' || c[0] === 'session-rpc'), [
      ['service-rpc', 'participant_document_record_v1', { p_user_id: uid, p_kind: kind, p_path: file }], missingCall,
    ])
  }
})

test('operational errors and cleanup failures never log the upload token, user id, or paths', async () => {
  for (const options of [{ removeError: true, chunks: [[1]], invalid: true }, { signError: true, recordError: true }, { downloadError: true }, { postReadError: true }]) {
    const f = fixture(options)
    const { prepareDocumentUpload, confirmDocumentUpload } = f.actions()
    const grant = await prepareDocumentUpload('pas_foto', 'image/jpeg', 9)
    const result = await confirmDocumentUpload('pas_foto', photo)
    assert.equal(result.ok, !options.recordError && !options.downloadError && !options.invalid)
    if (options.recordError || options.downloadError) {
      assert.equal(result.reason, 'retry')
      assert.ok(!f.calls.some(c => c[0] === 'remove'))
    }
    const safe = JSON.stringify([grant.ok ? null : grant, result, f.logs])
    assert.ok(f.logs.length > 0)
    for (const privateValue of [token, uid, photo, alternate]) assert.ok(!safe.includes(privateValue))
  }
})

test('only the exact SQL metadata rejection lets the participant choose another file, without removing either object', async () => {
  const rejection = 'documents_invalid_metadata'
  for (const [code, message, reason] of [
    ['22023', rejection, 'invalid'],
    ['22023', `${rejection} ${raw}`, 'retry'],
    ['22023', raw, 'retry'],
    ['XX000', rejection, 'retry'],
  ]) {
    const f = fixture({ recordError: { code, message, details: raw, hint: raw } })
    const result = await f.actions().confirmDocumentUpload('pas_foto', photo)
    assert.equal(result.ok, false)
    assert.equal(result.reason, reason)
    if (reason === 'invalid') assert.match(result.error, /pilih file lain/i)
    assert.deepEqual([...f.objects], [photo, alternate])
    assert.ok(!f.calls.some(c => c[0] === 'remove'))
    const returned = JSON.stringify([result, f.logs])
    for (const value of [rejection, uid, photo, alternate, token]) assert.ok(!returned.includes(value))
  }
})

test('absent uploaded object requires a new file only if the status read confirms that kind is still missing', async () => {
  for (const options of [{}, { missing: ['ijazah'] }, { readError: true }]) {
    const f = fixture({ ...options, downloadMissing: true })
    const result = await f.actions().confirmDocumentUpload('pas_foto', photo)
    if (options.missing) assert.deepEqual(result, { ok: true, missing: ['ijazah'] })
    else assert.equal(result.reason, options.readError ? 'retry' : 'invalid')
    assert.ok(!f.calls.some(c => c[0] === 'remove' || c[0] === 'service-rpc'))
  }
})

test('first-wins RPC: A commits and loses response, B and retry A never remove the recorded or losing valid objects', async () => {
  const f = fixture({ lostFirstResponse: true })
  const { confirmDocumentUpload, readDocumentUploadStatus } = f.actions()
  const lost = await confirmDocumentUpload('pas_foto', photo)
  assert.equal(lost.ok, false)
  assert.equal(lost.reason, 'retry')
  assert.deepEqual(await readDocumentUploadStatus(), ['ijazah'])
  assert.deepEqual(await confirmDocumentUpload('pas_foto', alternate), { ok: true, missing: ['ijazah'] })
  assert.deepEqual(await confirmDocumentUpload('pas_foto', photo), { ok: true, missing: ['ijazah'] })
  assert.equal(f.winner(), photo)
  assert.deepEqual([...f.objects], [photo, alternate])
  assert.ok(!f.calls.some(c => c[0] === 'remove'))
})

function uploadView({ confirmations, statuses, gates = {}, missing = ['pas_foto'], birthMissing = false, saves = [] }) {
  const states = [], calls = [], file = new File(['synthetic'], 'test.jpg', { type: 'image/jpeg' })
  let index = 0
  const { default: UploadDocuments } = loader({
    react: {
      useState(initial) {
        const i = index++
        if (!(i in states)) states[i] = initial
        return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value }]
      },
      startTransition: callback => callback(),
    },
    '@/components/ui/button': { Button: 'button' },
    'lucide-react': { Loader2: 'Loader2' },
    '@/app/actions/session-actions': {},
    '@/utils/supabase/client': { createClient: () => ({ storage: { from: () => ({
      uploadToSignedUrl: async (path, proof, body) => { calls.push(['upload', path, proof, body]); await gates.upload; return ok(null) },
    }) } }) },
    './actions': {
      async prepareDocumentUpload(...args) { calls.push(['prepare', ...args]); await gates.prepare; return { ok: true, path: photo, token } },
      async confirmDocumentUpload(...args) {
        calls.push(['confirm', ...args])
        await gates.confirm
        const result = confirmations.shift()
        if (result instanceof Error) throw result
        return result
      },
      async saveBirthDate(...args) { calls.push(['save', ...args]); return saves.shift() },
      async readDocumentUploadStatus() { calls.push(['status']); await gates.status; return statuses.shift() },
    },
    FormData: class { get() { return file } },
  })(`${docs}/upload-client.tsx`)
  function descendants(node) {
    if (Array.isArray(node)) return node.flatMap(descendants)
    return [node, ...(node?.props ? descendants(node.props.children) : [])]
  }
  const view = () => { index = 0; return descendants(UploadDocuments({ initialMissing: missing, initialBirthDateMissing: birthMissing })) }
  const node = (type, text) => view().find(element => element?.type === type && (text === undefined || element.props.children === text))
  const flush = () => new Promise(setImmediate)
  const spinner = kind => descendants(view().find(e => e?.props?.['aria-labelledby'] === `${kind}-title`)).filter(e => e?.type === 'Loader2')
  return {
    calls, node, spinner, flush, view,
    async submit() { node('form').props.onSubmit({ preventDefault() {}, currentTarget: {} }); await flush() },
    async retry() { await node('button', 'Coba Konfirmasi Lagi').props.onClick(); await flush() },
  }
}

test('birth date card gates the dashboard button until saved', async () => {
  const f = uploadView({ confirmations: [], statuses: [], missing: [], birthMissing: true, saves: [{ ok: false, error: 'Gagal.' }, { ok: true }] })
  const form = () => f.view().find(e => e?.type === 'form' && e.props.id === 'birth-date-form')
  const input = () => f.view().find(e => e?.type === 'input' && e.props.type === 'date')
  assert.equal(f.node('a', 'Lanjut ke Dashboard'), undefined)
  assert.equal(input().props.min, '1900-01-01')
  assert.equal(input().props.max, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()))
  assert.ok(f.view().find(e => e?.type === 'label' && e.props.children === 'Tanggal Lahir'))
  input().props.onChange({ target: { value: '2000-01-02' } })
  await form().props.onSubmit({ preventDefault() {} }); await f.flush()
  assert.deepEqual(f.calls.at(-1), ['save', '2000-01-02'])
  assert.equal(f.view().find(e => e?.type === 'p' && e.props.role === 'alert' && e.props.children === 'Gagal.') !== undefined, true)
  assert.equal(f.node('a', 'Lanjut ke Dashboard'), undefined)
  await form().props.onSubmit({ preventDefault() {} }); await f.flush()
  assert.ok(f.node('a', 'Lanjut ke Dashboard'))
  assert.equal(form(), undefined)
  const docsMissing = uploadView({ confirmations: [], statuses: [], missing: ['ijazah'], birthMissing: false })
  assert.equal(docsMissing.node('a', 'Lanjut ke Dashboard'), undefined)
})

test('lost action response after commit re-reads status and unlocks without another upload', async () => {
  const f = uploadView({ confirmations: [new Error(raw)], statuses: [[]] })
  await f.submit()
  assert.deepEqual(f.calls.map(([method]) => method), ['prepare', 'upload', 'confirm', 'status'])
  assert.equal(f.node('a', 'Lanjut ke Dashboard').props.href, '/siswa')
  assert.equal(f.node('form'), undefined)
})

test('an unconfirmed existing upload can be retried by path even when a status read fails', async () => {
  const f = uploadView({ confirmations: [{ ok: false, reason: 'retry', error: 'Coba lagi.' }, { ok: true, missing: [] }], statuses: [null] })
  await f.submit()
  assert.equal(f.node('form'), undefined)
  assert.ok(f.node('p', 'Status unggahan belum pasti'))
  await f.retry()
  assert.deepEqual(f.calls.map(([method]) => method), ['prepare', 'upload', 'confirm', 'status', 'confirm'])
  assert.deepEqual(f.calls.at(-1), ['confirm', 'pas_foto', photo])
  assert.equal(f.node('a', 'Lanjut ke Dashboard').props.href, '/siswa')
})

test('definitively invalid upload clears retry path and allows picking a different file', async () => {
  const f = uploadView({ confirmations: [{ ok: false, reason: 'invalid', error: 'File tidak valid.' }], statuses: [] })
  await f.submit()
  assert.ok(f.node('p', 'File tidak valid.'))
  assert.ok(f.node('form'))
  assert.equal(f.node('button', 'Coba Konfirmasi Lagi'), undefined)
  assert.deepEqual(f.calls.map(([method]) => method), ['prepare', 'upload', 'confirm'])
})

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

test('spinner shows only in the active card while each real step is pending, then disappears on success', async () => {
  const g = { prepare: deferred(), upload: deferred(), confirm: deferred() }
  const f = uploadView({ confirmations: [{ ok: true, missing: ['ijazah'] }], statuses: [], missing: ['pas_foto', 'ijazah'],
    gates: { prepare: g.prepare.promise, upload: g.upload.promise, confirm: g.confirm.promise } })
  assert.equal(f.spinner('pas_foto').length + f.spinner('ijazah').length, 0)
  const done = f.submit()
  await f.flush()
  for (const [gate, text] of [[g.prepare, 'Menyiapkan unggahan…'], [g.upload, 'Mengunggah file…'], [g.confirm, 'Memeriksa file…']]) {
    assert.ok(f.node('p', text))
    assert.equal(f.spinner('pas_foto').length, 1)
    assert.equal(f.spinner('pas_foto')[0].props['aria-hidden'], 'true')
    assert.match(f.spinner('pas_foto')[0].props.className, /motion-safe:animate-spin/)
    assert.equal(f.spinner('ijazah').length, 0)
    gate.resolve(); await f.flush()
  }
  await done
  assert.equal(f.spinner('pas_foto').length, 0)
  assert.ok(f.node('p', '✓ Sudah diunggah'))
  assert.equal(f.node('a', 'Lanjut ke Dashboard'), undefined)
})

test('spinner shows during status recheck and clears after unknown status or invalid file', async () => {
  const status = deferred()
  const f = uploadView({ confirmations: [new Error(raw)], statuses: [null], gates: { status: status.promise } })
  f.submit()
  await f.flush()
  assert.ok(f.node('p', 'Memeriksa status unggahan…'))
  assert.equal(f.spinner('pas_foto').length, 1)
  status.resolve(); await f.flush()
  assert.equal(f.spinner('pas_foto').length, 0)
  assert.ok(f.node('p', 'Status unggahan belum pasti'))
  assert.equal(f.node('a', 'Lanjut ke Dashboard'), undefined)
  const bad = uploadView({ confirmations: [{ ok: false, reason: 'invalid', error: 'File tidak valid.' }], statuses: [] })
  await bad.submit()
  assert.equal(bad.spinner('pas_foto').length, 0)
})

function routeFixture({ missing = ['pas_foto'], readError, throwRead, role = 'siswa', loggedIn = true, ...data } = {}) {
  const { NextRequest } = require('next/server')
  const calls = [], logs = []
  const load = loader({
    process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'synthetic' } },
    fetch: async url => {
      assert.match(url, /^https:\/\/supabase\.test\/rest\/v1\/global_settings\?/)
      return Response.json([{ maintenanceMode: false, idleTimeoutMinutes: 720 }])
    },
    '@/utils/supabase/middleware': { updateSession: (...args) => load('src/utils/supabase/middleware.ts').updateSession(...args) },
    'next-intl/middleware': { __esModule: true, default: () => request => { calls.push('marketing'); return require('next/server').NextResponse.next({ request }) } },
    './i18n/routing': { routing: {} },
    '@supabase/ssr': { createServerClient: (_url, _key, { cookies }) => ({
      auth: { async getUser() {
        calls.push('auth')
        if (loggedIn) cookies.setAll([{ name: 'sb-refreshed', value: 'synthetic', options: { path: '/', httpOnly: true } }])
        return ok({ user: loggedIn ? { id: uid } : null })
      } },
      from: dataClient({ ...data, role }, calls, () => calls.push('role')),
      async rpc(name, ...args) {
        calls.push(['session-rpc', name, ...args])
        if (throwRead) throw new Error(raw)
        return readError ? fail() : ok(missing)
      },
    }) },
    console: { warn: (...args) => logs.push(args), error: (...args) => logs.push(args) },
  })
  return {
    calls, logs,
    get: (url, headers = {}, method = 'GET') => load('src/proxy.ts').proxy(new NextRequest(`https://course.test${url}`, { headers, method })),
    async flight(url, headers) {
      const { adapter } = require('next/dist/server/web/adapter')
      const { response } = await adapter({ page: '/src/proxy', handler: load('src/proxy.ts').proxy,
        request: { url: `https://course.test${url}`, method: 'GET', headers } })
      return response
    },
  }
}

test('installed Next adapter preserves the Location and cookies for real Flight header shapes', async () => {
  for (const prefetch of [false, true]) {
    const f = routeFixture()
    const headers = prefetch ? { rsc: '1', 'next-router-prefetch': '1', 'next-router-segment-prefetch': '/_tree' }
      : { rsc: '1', 'next-router-state-tree': '%5B%22synthetic%22%5D' }
    const response = await f.flight('/siswa/courses?_rsc=synthetic&private=omit', headers)
    assert.equal(response.status, 307)
    assert.equal(new URL(response.headers.get('location'), 'https://course.test').href, `https://course.test${route}`)
    assert.match(response.headers.get('set-cookie'), /sb-refreshed=synthetic/)
    assert.deepEqual(f.calls.filter(c => !c?.q), ['auth', 'role', missingCall])
  }
})

test('actual proxy gates the sidebar Materi Belajar RSC route, prefetch and hard entries without forwarding query or losing cookies', async () => {
  for (const [url, headers, method, status] of [
    ['/siswa', {}, 'GET', 307],
    ['/siswa/', {}, 'GET', 307],
    ['/siswa/courses?_rsc=synthetic&private=omit', { rsc: '1', 'next-router-state-tree': '%5B%22synthetic%22%5D' }, 'GET', 307],
    ['/siswa/courses?_rsc=synthetic', { rsc: '1', 'next-router-prefetch': '1', 'next-router-segment-prefetch': '/_tree' }, 'GET', 307],
    ['/siswa/courses?private=omit', {}, 'POST', 303],
  ]) {
    const f = routeFixture()
    const response = await f.get(url, headers, method)
    assert.equal(response.status, status)
    assert.equal(response.headers.get('location'), `https://course.test${route}`)
    assert.match(response.headers.get('cache-control'), /private, no-store/)
    assert.equal(response.cookies.get('sb-refreshed').value, 'synthetic')
    assert.ok(response.cookies.getAll().length > 1, 'idle activity cookie preserved')
    assert.deepEqual(f.calls.filter(c => !c?.q), ['auth', 'role', missingCall])
  }
})

test('gate rechecks after a successful earlier prefetch; healthy empty result passes', async () => {
  const missing = []
  const f = routeFixture({ missing })
  assert.equal((await f.get('/siswa/courses?_rsc=old', { rsc: '1', 'next-router-prefetch': '1' })).status, 200)
  missing.push('pas_foto')
  assert.equal((await f.get('/siswa/courses?_rsc=new', { rsc: '1' })).status, 307)
  assert.equal(f.calls.filter(call => Array.isArray(call)).length, 2)
})

test('gate fails open on RPC error or rejection without logging details', async () => {
  for (const options of [{ readError: true }, { throwRead: true }]) {
    const f = routeFixture(options)
    assert.equal((await f.get('/siswa/courses')).headers.get('location'), null)
    assert.deepEqual(f.calls.filter(c => !c?.q), ['auth', 'role', missingCall])
    assert.deepEqual(f.logs, [['[bootcamp-documents] missing_read_failed']])
  }
})

test('birth date gate: redirects only when documents are complete and a marked user has no birth date', async () => {
  for (const [url, method, status] of [['/siswa', 'GET', 307], ['/siswa/courses?_rsc=x', 'GET', 307], ['/siswa/courses', 'POST', 303]]) {
    const f = routeFixture({ missing: [], markers: [{ enrollment_id: 'e' }], birth: null })
    const response = await f.get(url, {}, method)
    assert.equal(response.status, status)
    assert.equal(response.headers.get('location'), `https://course.test${route}`)
    assert.match(response.headers.get('cache-control'), /private, no-store/)
    assert.equal(response.cookies.get('sb-refreshed').value, 'synthetic')
    assert.deepEqual(queries(f.calls).filter(q => q[0] !== 'users').slice(0, scopeQueries.length), scopeQueries)
  }
  for (const data of [{ markers: [] }, { markers: [{ enrollment_id: 'e' }], birth: '2000-01-02' }]) {
    const f = routeFixture({ missing: [], ...data })
    const response = await f.get('/siswa')
    assert.equal(response.headers.get('location'), null)
    assert.equal(response.status, 200)
  }
})

test('birth date gate fails open without details and is skipped when documents are missing or unreadable', async () => {
  for (const data of [{ markerError: true }, { throwQuery: true }, { markers: [{ enrollment_id: 'e' }], birthError: true }]) {
    const f = routeFixture({ missing: [], ...data })
    const response = await f.get('/siswa')
    assert.equal(response.headers.get('location'), null)
    assert.equal(response.status, 200)
    assert.equal(JSON.stringify(f.logs).includes('private fixture'), false)
    assert.deepEqual(f.logs, [['[bootcamp-documents] birth_date_read_failed']])
  }
  for (const options of [{ missing: ['pas_foto'] }, { readError: true }, { throwRead: true }]) {
    const f = routeFixture({ ...options, markers: [{ enrollment_id: 'e' }] })
    await f.get('/siswa')
    assert.deepEqual(queries(f.calls).filter(q => q[0] !== 'users'), [])
  }
})

test('gate never runs before login and role redirects or on unrelated paths', async () => {
  for (const [url, options, target] of [
    ['/siswa/courses', { loggedIn: false }, '/login'], ['/siswa/courses', { role: 'mentor' }, '/mentor'],
    [route, {}, null], ['/siswa-lain', {}, null], ['/update-password', {}, null], ['/pembeli/kelas-saya', {}, null],
  ]) {
    const f = routeFixture(options)
    const location = (await f.get(url)).headers.get('location')
    assert.equal(location ? new URL(location).pathname : null, target)
    assert.ok(!f.calls.some(call => Array.isArray(call)))
  }
})

test('profile document route skips marketing middleware and remains protected by the dashboard middleware', async () => {
  const { NextRequest } = require('next/server')
  for (const loggedIn of [true, false]) {
    let roleCheck = false
    const load = loader({
      '@/utils/supabase/middleware': { updateSession: request => load('src/utils/supabase/middleware.ts').updateSession(request) },
      'next-intl/middleware': { default: () => () => assert.fail('Unexpected marketing middleware') },
      './i18n/routing': { routing: {} },
      '@supabase/ssr': { createServerClient: () => ({
        auth: { getUser: async () => ok({ user: loggedIn ? { id: uid } : null }) },
        from(table) { assert.equal(table, 'users'); return {
          select: () => ({ eq: () => ({ single: async () => { roleCheck = true; return ok({ role: 'siswa' }) } }) }),
        } },
      }) },
    })
    const response = await load('src/proxy.ts').proxy(new NextRequest(`http://localhost:3000${route}`))
    assert.equal(response.headers.get('x-middleware-rewrite'), null)
    const location = response.headers.get('location')
    if (loggedIn) {
      assert.equal(location, null)
      assert.equal(response.headers.get('x-middleware-next'), '1')
      assert.ok(roleCheck)
    } else assert.equal(new URL(location).pathname, '/login')
  }
})

test('the active siswa passes the existing LMS client wrapper on the profile document route', async () => {
  const { renderToStaticMarkup } = require('react-dom/server')
  const states = [], refs = [], effects = []
  let s = 0, r = 0
  const client = {
    auth: { onAuthStateChange: () => ({ data: null }), getUser: async () => ok({ user: { id: uid } }) },
    from(table) {
      if (table === 'global_settings') return { select: () => ({ eq: () => ({ maybeSingle: async () => ok(null) }) }) }
      if (table === 'users') return { select: () => ({ eq: () => ({ single: async () => ok({ role: 'siswa', full_name: 'Fixture' }) }) }) }
      assert.equal(table, 'enrollments')
      return { select: () => ({ eq: () => ({ eq: async () => ok([{ tier: 'bootcamp' }]) }) }) }
    },
  }
  const load = loader({
    react: {
      useState(initial) { const i = s++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = value }] },
      useRef(initial) { const i = r++; return refs[i] ??= { current: initial } },
      useLayoutEffect() {}, useEffect(effect) { effects.push(effect) },
    },
    'next/navigation': { usePathname: () => route },
    '@/components/layout/sidebar': { Sidebar: () => null },
    '@/components/layout/topbar': { Topbar: () => null },
    '@/utils/supabase/client': { createClient: () => client },
    '@/app/(lms)/actions': { checkAndSyncStudentRole: () => assert.fail('Already siswa') },
    '@/lib/enrollment-authority-actions': { getOwnedClassEnrollments: async () => ({ data: [{ user_id: uid, tier: 'bootcamp' }] }) },
  })
  const Component = load('src/app/(lms)/layout.tsx').default
  const render = () => { s = r = 0; return renderToStaticMarkup(Component({ children: 'Konten dokumen sintetis' })) }
  assert.doesNotMatch(render(), /Konten dokumen sintetis/)
  for (const effect of effects) effect()
  await new Promise(setImmediate)
  assert.match(render(), /Konten dokumen sintetis/)
})
