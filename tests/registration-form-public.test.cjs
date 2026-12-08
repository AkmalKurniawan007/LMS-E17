const { test } = require('node:test')
const assert = require('node:assert/strict')
const { existsSync, readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const ts = require('typescript')

const pageRoot = 'src/app/[locale]/(marketing)/daftar/[slug]'
const dalPath = 'src/lib/registration-public.server.ts'
const headerRoute = 'src/app/api/registration-forms/[slug]/header/route.ts'
const cleanupRoute = 'src/app/api/cron/registration-orphans/route.ts'
function load(file, aliases, env = {}) {
  assert.ok(existsSync(file), `Belum diimplementasikan: ${file}`)
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } })
  const exports = {}
  new Function('require', 'exports', 'process', outputText)(id => {
    if (Object.hasOwn(aliases, id)) return aliases[id]
    if (id.startsWith('node:') || id === 'react/jsx-runtime') return require(id)
    throw new Error(`Import tidak dimock: ${id}`)
  }, exports, { env })
  return exports
}

const domain = load('src/lib/registration-form.ts', {})
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [form, section, draft, file, header, otherForm, otherDraft, otherFile] = Array.from({ length: 8 }, (_, i) => uid(i + 1))
const slug = 'bootcamp-sintetis'
const version = 7
const draftToken = '7'.repeat(64)
const questions = domain.DEFAULT_SYSTEM_QUESTIONS.map((q, position) => ({
  ...q, id: uid(position + 10), section_id: section, position, help_text: null, archived_at: null,
  reviewed_by: uid(99), storage_path: 'private-should-not-leak',
}))
const [name, email, phone, domicile, status, , photo, doc] = questions.map(q => q.id)
const rawDefinition = {
  id: form, slug, definition_version: version, is_open: true, has_header: true,
  title: 'Form sintetis', description: null, theme_color: '#112233',
  sections: [{ id: section, position: 0, title: 'Bagian', description: null, archived_at: null, form_id: form },
    { id: uid(20), title: 'Bagian arsip', archived_at: '2026-12-07T00:00:00Z' }],
  questions: [...questions, { id: uid(21), label: 'Pertanyaan arsip', archived_at: '2026-12-07T00:00:00Z' }],
  header_image_path: 'private-should-not-leak', created_by: uid(99), responses: [{ email_normalized: 'leak@example.test' }],
}
const answers = { [name]: ' Nama Sintetis ', [email]: ' A@EXAMPLE.TEST ', [phone]: '08123456789',
  [domicile]: ' Kota Uji ', [status]: 'Pelajar', [uid(21)]: 'jawaban yang tidak disimpan' }
const params = { params: Promise.resolve({ slug }) }
const pdf = Buffer.from('%PDF-1.7\n%%EOF')
const png = Buffer.from('89504e470d0a1a0a0000', 'hex')
const path = `${form}/${draft}/${file}`
const headerPath = `${form}/${header}.png`
const grant = { id: file, question_id: doc, storage_path: path, size_bytes: pdf.length, mime_type: 'application/pdf' }
const future = () => new Date(Date.now() + 60_000).toISOString()
const good = data => ({ data, error: null })
const failed = message => ({ data: null, error: { message } })

function fixture(overrides = {}) {
  const calls = []
  const env = { SUPABASE_SERVICE_ROLE_KEY: 'offline-synthetic-key', ...overrides.env }
  const headers = new Headers(overrides.headers)
  const defaults = {
    get_public_registration_form_v1: () => good(rawDefinition),
    start_registration_draft_v1: () => good({ status: 'created', expires_at: future() }),
    prepare_registration_upload_v1: () => good({ ...grant, status: 'created', expires_at: future() }),
    get_registration_uploads_v1: ({ p_upload_ids }) => good(p_upload_ids.length ? [grant] : []),
    submit_registration_v1: () => good({ status: 'submitted', id: uid(71) }),
    list_registration_orphans_v1: () => good([{ id: file, storage_path: path }]),
    finalize_registration_orphans_v1: () => good(1),
    prune_registration_metadata_v1: () => good({ rate_rows: 0, draft_rows: 0 }),
  }
  const rpc = { ...defaults, ...overrides.rpc }
  const svc = {
    async rpc(name, args) { calls.push([name, args]); return rpc[name](args) },
    from(table) {
      calls.push(['table', table]); const filters = {}
      return {
        select(...fields) { calls.push(['select', ...fields]); return this },
        eq(key, value) { filters[key] = value; return this },
        async maybeSingle() {
          calls.push(['filters', filters]); return (overrides.headerRow ?? (() => good({ id: form, header_image_path: headerPath })))()
        },
      }
    },
    storage: { from(bucket) { return {
      async createSignedUploadUrl(path, options) {
        calls.push(['sign', bucket, path, options]); return good({ path, token: 'upload-capability', signedUrl: 'omit-me' })
      },
      async info(path) {
        calls.push(['info', bucket, path]); return overrides.info ?? good(bucket === 'registration-headers'
          ? { size: png.length, contentType: 'image/png' } : { size: pdf.length, contentType: 'application/pdf' })
      },
      download(path, options, parameters) {
        calls.push(['download', bucket, path, parameters.cache]); return { async asStream() {
          const chunks = [...(overrides.chunks ?? (bucket === 'registration-headers' ? [png] : [pdf.subarray(0, 2), pdf.subarray(2)]))]
          return good(new ReadableStream({ pull(controller) {
            if (chunks.length) controller.enqueue(chunks.shift())
            else controller.close()
          }, cancel() { calls.push(['cancel']) } }))
        } }
      },
      async remove(paths) { calls.push(['remove', bucket, paths]); return overrides.remove ?? good([]) },
      async exists(path) {
        calls.push(['exists', bucket, path]); return overrides.exists ?? { data: false, error: { status: 404 } }
      },
    } } },
  }
  const aliases = { 'server-only': {}, 'next/headers': { headers: async () => headers },
    '@/utils/supabase/admin': { createAdminClient: () => { calls.push(['service']); return svc } },
    '@/lib/registration-form': domain,
    'next/navigation': { notFound: () => { throw new Error('notFound') } },
    './registration-form-client': { default: function FakeForm() {} },
  }
  aliases['@/lib/registration-public.server'] = load(dalPath, aliases, env)
  const actions = aliases['./actions'] = load(`${pageRoot}/actions.ts`, aliases, env)
  return {
    ...actions, calls, page: () => load(`${pageRoot}/page.tsx`, aliases, env).default(params),
    header: () => load(headerRoute, aliases, env).GET(new Request('https://offline.test/header'), params),
    cleanup: (authorization, method = 'POST') => load(cleanupRoute, aliases, env)[method](new Request('https://offline.test/cleanup', {
      method, headers: authorization ? { authorization } : {},
    })),
  }
}
const find = (f, name) => f.calls.find(([n]) => n === name)
const deny = async result => assert.equal((await result).ok, false)
const submit = (f, ids = [], a = answers, v = version) => f.submitRegistrationAction(slug, v, draftToken, a, ids)
const prepare = f => f.prepareUploadAction(slug, draftToken, doc, 'application/pdf', pdf.length)

test('halaman terbuka mematerialisasi DTO allowlist; form tutup hanya status, slug hilang 404', async () => {
  const page = await fixture().page()
  const { definition, headerImageUrl, ...props } = page.props
  assert.equal(headerImageUrl, `/api/registration-forms/${slug}/header`)
  assert.equal(definition.header_image_path, null)
  assert.equal(definition.questions.length, 8)
  assert.equal(definition.sections.length, 1)
  assert.doesNotMatch(JSON.stringify(definition), /created_by|reviewed_by|storage_path|form_id|leak|arsip/)
  assert.deepEqual(Object.keys(props).sort(), ['prepareUploadAction', 'startSubmissionAction', 'submitRegistrationAction'].sort())
  const closed = fixture({ rpc: { get_public_registration_form_v1: () => good({ ...rawDefinition, is_open: false }) } })
  assert.match(JSON.stringify(await closed.page()), /Pendaftaran ditutup/)
  assert.doesNotMatch(JSON.stringify(await closed.page()), /Form sintetis|bootcamp-sintetis|leak/)
  await assert.rejects(fixture({ rpc: { get_public_registration_form_v1: () => good(null) } }).page(), /notFound/)
  assert.match(readFileSync(`${pageRoot}/page.tsx`, 'utf8'), /dynamic = 'force-dynamic'/)
})

test('shape input ditolak tanpa service; token draf acak hanya disimpan sebagai SHA-256', async () => {
  const f = fixture()
  await deny(f.startSubmissionAction('../private', version))
  await deny(f.startSubmissionAction(slug, 2147483648))
  await deny(f.prepareUploadAction(slug, draftToken, doc, 'text/html', 1))
  await deny(f.prepareUploadAction(slug, draftToken, doc, 'application/pdf', 5 * 1024 ** 2 + 1))
  await deny(f.prepareUploadAction(slug, { token: draftToken }, doc, 'application/pdf', 1))
  await deny(submit(f, [file, file]))
  await deny(submit(f, [path]))
  await deny(submit(f, [], { [doc]: { path } }))
  assert.deepEqual(f.calls, [])
  const first = await f.startSubmissionAction(slug, version)
  assert.match(first.draftToken, /^[0-9a-f]{64}$/)
  assert.notEqual(first.draftToken, (await f.startSubmissionAction(slug, version)).draftToken)
  const [, args] = find(f, 'start_registration_draft_v1')
  assert.equal(args.p_token_hash, createHash('sha256').update(first.draftToken).digest('hex'))
  assert.equal(args.p_expected_version, version)
  assert.match(args.p_source_hash, /^[0-9a-f]{64}$/)
})

test('hash sumber mengabaikan header bebas klien dan memakai satu bucket untuk ingress/IP tidak tepercaya', async () => {
  async function hash(env, headers) {
    const f = fixture({ env, headers })
    assert.equal((await f.startSubmissionAction(slug, version)).ok, true)
    return find(f, 'start_registration_draft_v1')[1].p_source_hash
  }
  const forwarded = { 'x-forwarded-for': '203.0.113.9', 'x-vercel-forwarded-for': '203.0.113.1' }
  const fallback = await hash({}, {})
  assert.equal(await hash({}, forwarded), fallback)
  assert.equal(await hash({ VERCEL: '1' }, { 'x-forwarded-for': '203.0.113.1' }), fallback)
  assert.equal(await hash({ VERCEL: '1' }, { 'x-vercel-forwarded-for': '203.0.113.1, 203.0.113.2' }), fallback)
  const managed = await hash({ VERCEL: '1' }, forwarded)
  assert.notEqual(managed, fallback)
  assert.equal(managed, await hash({ VERCEL: '1' }, { ...forwarded, 'x-forwarded-for': '203.0.113.5' }))
  assert.notEqual(managed, await hash({ VERCEL: '1' }, { ...forwarded, 'x-vercel-forwarded-for': '203.0.113.2' }))
})

test('IPv6 di-hash per /64 dan IPv4-mapped sama dengan IPv4', async () => {
  async function hash(address) {
    const f = fixture({ env: { VERCEL: '1' }, headers: { 'x-vercel-forwarded-for': address } })
    assert.equal((await f.startSubmissionAction(slug, version)).ok, true)
    return find(f, 'start_registration_draft_v1')[1].p_source_hash
  }
  const base = await hash('2001:db8:1:2::1')
  assert.equal(await hash('2001:0db8:0001:0002:ffff:ffff:ffff:ffff'), base)
  assert.equal(await hash('2001:db8:1:2:abcd::9'), base)
  assert.notEqual(await hash('2001:db8:1:3::1'), base)
  assert.equal(await hash('::ffff:203.0.113.1'), await hash('203.0.113.1'))
  assert.equal(await hash('::ffff:cb00:7101'), await hash('203.0.113.1'))
  assert.equal(await hash('2001:db8:0:0:0:0:0:1'), await hash('2001:db8::1'))
  assert.equal(await hash('0:0:0:0:0:ffff:c000:201'), await hash('192.0.2.1'))
  assert.equal(load(dalPath, { 'server-only': {}, '@/lib/registration-form': domain, '@/utils/supabase/admin': {} }, {})
    .ipv6Source('fe80::1%eth0'), 'unknown')
})

test('versi lama, form tutup, dan jawaban wajib kosong tidak dapat mencapai Storage atau submit RPC', async () => {
  const f = fixture()
  await deny(submit(f, [file], answers, version - 1))
  assert.equal(find(f, 'get_registration_uploads_v1'), undefined)
  const incomplete = await submit(f, [], { ...answers, [name]: '' })
  assert.ok(incomplete.fieldErrors[name])
  assert.equal(find(f, 'submit_registration_v1'), undefined)
  const closed = fixture({ rpc: { get_public_registration_form_v1: () => good({ is_open: false }),
    start_registration_draft_v1: () => failed('inactive_form') } })
  await deny(closed.startSubmissionAction(slug, version))
  await deny(prepare(closed))
  await deny(submit(closed, [file]))
  assert.equal(find(closed, 'sign'), undefined)
  assert.equal(find(closed, 'get_registration_uploads_v1'), undefined)
  const raced = fixture({ rpc: { submit_registration_v1: () => failed('stale_definition') } })
  await deny(submit(raced))
})

test('prepare menandatangani satu path grant yang cocok, aktif, dan tanpa overwrite', async () => {
  const f = fixture()
  assert.deepEqual(await prepare(f), { ok: true, uploadId: file, path, token: 'upload-capability' })
  assert.deepEqual(find(f, 'sign'), ['sign', 'registration-files', path, { upsert: false }])
  const [, args] = find(f, 'prepare_registration_upload_v1')
  assert.equal(args.p_question_id, doc)
  assert.equal(args.p_size_bytes, pdf.length)
  assert.equal(args.p_mime_type, 'application/pdf')
  await deny(f.prepareUploadAction(slug, draftToken, photo, 'application/pdf', pdf.length))
  for (const invalid of [{ expires_at: '2000-01-01T00:00:00Z' }, { question_id: photo },
    { storage_path: `${otherForm}/${draft}/${file}` }, { storage_path: `${form}/${draft}/${otherFile}` }]) {
    const invalidGrant = fixture({ rpc: { prepare_registration_upload_v1: () => good({
      ...grant, status: 'created', expires_at: future(), ...invalid,
    }) } })
    await deny(prepare(invalidGrant))
    assert.equal(find(invalidGrant, 'sign'), undefined)
  }
})

test('lookup wajib cocok persis sebelum I/O Storage; grant lintas draf/form atau expired ditolak', async () => {
  const lookupResults = [failed('inactive_draft'), failed('invalid_upload'), good([]),
    good([{ ...grant, id: otherFile }]), good([{ ...grant, storage_path: `${otherForm}/${draft}/${file}` }]),
    good([{ ...grant, question_id: name }])]
  for (const result of lookupResults) {
    const f = fixture({ rpc: { get_registration_uploads_v1: () => result } })
    await deny(submit(f, [file]))
    assert.deepEqual(find(f, 'get_registration_uploads_v1')[1].p_upload_ids, [file])
    assert.equal(find(f, 'info'), undefined)
    assert.equal(find(f, 'submit_registration_v1'), undefined)
  }
  const mixed = fixture({ rpc: { get_registration_uploads_v1: () => good([grant,
    { ...grant, id: otherFile, question_id: photo, mime_type: 'image/png', storage_path: `${form}/${otherDraft}/${otherFile}` },
  ]) } })
  await deny(submit(mixed, [file, otherFile]))
  assert.equal(find(mixed, 'info'), undefined)
})

test('verifikasi metadata, signature dan ukuran aktual sebelum RPC; stream berlebih dibatalkan', async () => {
  const wrongMetadata = fixture({ info: good({ size: pdf.length, contentType: 'image/png' }) })
  await deny(submit(wrongMetadata, [file]))
  assert.equal(find(wrongMetadata, 'download'), undefined)
  for (const chunks of [[Buffer.alloc(pdf.length)], [pdf.subarray(0, -1)], [pdf, Buffer.from('!'), pdf]]) {
    const f = fixture({ chunks })
    const result = await submit(f, [file])
    assert.equal(result.ok, false)
    assert.ok(result.fieldErrors[doc])
    assert.equal(find(f, 'submit_registration_v1'), undefined)
    if (chunks.length === 3) assert.ok(find(f, 'cancel'))
  }
  const f = fixture()
  assert.deepEqual(await submit(f, [file]), { ok: true })
  const [, args] = find(f, 'submit_registration_v1')
  assert.equal(args.p_expected_version, version)
  assert.deepEqual(args.p_upload_ids, [file])
  assert.deepEqual(args.p_answers, { [name]: 'Nama Sintetis', [email]: 'a@example.test', [phone]: '08123456789',
    [domicile]: 'Kota Uji', [status]: 'Pelajar' })
  assert.equal(find(f, 'download')[3], 'no-store')
  assert.ok(f.calls.indexOf(find(f, 'get_registration_uploads_v1')) < f.calls.indexOf(find(f, 'info')))
})

test('submission, duplikat dan kuota email tidak dapat dibedakan; kuota sumber berbeda', async () => {
  for (const status of ['submitted', 'duplicate', 'email_rate_limited']) {
    const f = fixture({ rpc: { submit_registration_v1: () => good({ status, id: uid(99) }) } })
    assert.deepEqual(await submit(f), { ok: true })
  }
  const f = fixture({ rpc: { submit_registration_v1: () => good({ status: 'rate_limited' }) } })
  const source = await submit(f)
  assert.equal(source.ok, false)
  assert.notEqual(source.error, (await submit(fixture(), [], answers, 1)).error)
})

test('header privat hanya dibaca untuk form yang masih buka, path cocok, gambar terverifikasi dan no-store', async () => {
  const f = fixture()
  const response = await f.header()
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60, s-maxage=60')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), png)
  assert.deepEqual(find(f, 'filters'), ['filters', { slug, is_open: true }])
  assert.deepEqual(find(f, 'download').slice(1), ['registration-headers', headerPath, 'no-store'])
  for (const row of [null, { id: form, header_image_path: `${otherForm}/${header}.png` },
    { id: form, header_image_path: path }]) {
    const bad = fixture({ headerRow: () => good(row) })
    const miss = await bad.header()
    assert.equal(miss.status, 404)
    assert.equal(miss.headers.get('cache-control'), 'no-store')
    assert.equal(find(bad, 'download'), undefined)
  }
  let reads = 0
  assert.equal((await fixture({ headerRow: () => good(reads++ === 0 ? { id: form, header_image_path: headerPath } : null) }).header()).status, 404)
  assert.equal((await fixture({ chunks: [Buffer.alloc(png.length)] }).header()).status, 404)
})

test('cleanup hanya service dan grant aman; tidak finalize sebelum Storage mengonfirmasi tidak ada', async () => {
  const env = { CRON_SECRET: 'cron-fixture' }
  const f = fixture({ env })
  assert.equal((await f.cleanup('Bearer salah')).status, 401)
  assert.deepEqual(f.calls, [])
  assert.equal((await f.cleanup('Bearer cron-fixture')).status, 200)
  for (const auth of [undefined, 'Bearer salah']) {
    const g = fixture({ env })
    assert.equal((await g.cleanup(auth, 'GET')).status, 401)
    assert.deepEqual(g.calls, [])
  }
  const viaGet = fixture({ env })
  assert.equal((await viaGet.cleanup('Bearer cron-fixture', 'GET')).status, 200)
  assert.ok(find(viaGet, 'prune_registration_metadata_v1'))
  assert.deepEqual(find(f, 'list_registration_orphans_v1'), ['list_registration_orphans_v1', { p_limit: 100 }])
  assert.deepEqual(find(f, 'remove'), ['remove', 'registration-files', [path]])
  assert.deepEqual(find(f, 'exists'), ['exists', 'registration-files', path])
  assert.deepEqual(find(f, 'finalize_registration_orphans_v1'), ['finalize_registration_orphans_v1', { p_upload_ids: [file] }])
  assert.ok(f.calls.indexOf(find(f, 'exists')) < f.calls.indexOf(find(f, 'finalize_registration_orphans_v1')))
  for (const options of [{ exists: good(true) }, { exists: { data: false, error: { status: 400 } } }, { remove: failed('storage error') }]) {
    const bad = fixture({ env, ...options })
    assert.equal((await bad.cleanup('Bearer cron-fixture')).status, 503)
    assert.equal(find(bad, 'finalize_registration_orphans_v1'), undefined)
  }
  const badPath = fixture({ env, rpc: { list_registration_orphans_v1: () => good([{ id: file, storage_path: headerPath }]) } })
  assert.equal((await badPath.cleanup('Bearer cron-fixture')).status, 503)
  assert.equal(find(badPath, 'remove'), undefined)
})

test('cleanup mengulang batch maksimal 5 kali dan berhenti saat batch tidak penuh atau error', async () => {
  const env = { CRON_SECRET: 'cron-fixture' }
  const auth = 'Bearer cron-fixture'
  const batches = sizes => {
    let n = 0, b = 0
    return () => {
      const size = sizes[b++] ?? 0
      return good(Array.from({ length: size }, () => { const id = uid(1000 + n++); return { id, storage_path: `${form}/${draft}/${id}` } }))
    }
  }
  const count = (f, name) => f.calls.filter(c => c[0] === name).length
  const a = fixture({ env, rpc: { list_registration_orphans_v1: batches([100, 100, 30]) } })
  assert.equal((await a.cleanup(auth)).status, 200)
  assert.equal(count(a, 'list_registration_orphans_v1'), 3)
  assert.equal(count(a, 'finalize_registration_orphans_v1'), 3)
  const capped = fixture({ env, rpc: { list_registration_orphans_v1: batches([100, 100, 100, 100, 100, 100, 100]),
    prune_registration_metadata_v1: () => good({ rate_rows: 100, draft_rows: 0 }) } })
  assert.equal((await capped.cleanup(auth)).status, 200)
  assert.equal(count(capped, 'list_registration_orphans_v1'), 5)
  assert.equal(count(capped, 'finalize_registration_orphans_v1'), 5)
  assert.equal(count(capped, 'prune_registration_metadata_v1'), 5)
  const pruneStops = fixture({ env, rpc: { prune_registration_metadata_v1: () => good({ rate_rows: 100, draft_rows: 3 }) } })
  let prunes = 0
  const short = fixture({ env, rpc: { prune_registration_metadata_v1: () => good(prunes++ < 1 ? { rate_rows: 100, draft_rows: 0 } : { rate_rows: 4, draft_rows: 0 }) } })
  assert.equal((await short.cleanup(auth)).status, 200)
  assert.equal(count(short, 'prune_registration_metadata_v1'), 2)
  assert.equal((await pruneStops.cleanup(auth)).status, 200)
  let removes = 0
  const err = fixture({ env, rpc: { list_registration_orphans_v1: batches([100, 100, 100]) } })
  const original = err.calls.push.bind(err.calls)
  err.calls.push = (...c) => { if (c[0][0] === 'remove' && ++removes === 2) throw new Error('boom'); return original(...c) }
  assert.equal((await err.cleanup(auth)).status, 503)
  assert.equal(count(err, 'finalize_registration_orphans_v1'), 1)
  assert.equal(count(err, 'prune_registration_metadata_v1'), 0)
})
