const { test } = require('node:test')
const assert = require('node:assert/strict')
const { existsSync, readFileSync } = require('node:fs')
const React = require('react')
const ts = require('typescript')

const componentPath = 'src/app/[locale]/(marketing)/daftar/[slug]/registration-form-client.tsx'
function load(path, imports) {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
  } })
  const exports = {}
  new Function('require', 'exports', 'URL', outputText)(id => {
    if (!Object.hasOwn(imports, id)) throw new Error(`Unexpected import: ${id}`)
    return imports[id]
  }, exports, imports.URL)
  return exports
}
const domain = load('src/lib/registration-form.ts', {})
const jsx = require('react/jsx-runtime')
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const sections = ['Data inti', 'Lampiran'].map((title, position) => ({
  id: id(position + 2), position, title, description: null, archived_at: null,
}))
const questions = [
  ...domain.DEFAULT_SYSTEM_QUESTIONS,
  { type: 'paragraph', label: 'Catatan' }, { type: 'date', label: 'Tanggal' },
  { type: 'dropdown', label: 'Jadwal', options: ['Pagi', 'Sore'] },
  { type: 'checkboxes', label: 'Minat', options: ['Desain', 'Pemrograman'] },
].map((q, position) => ({
  help_text: null, archived_at: null, required: false, system_key: null, options: [], ...q,
  id: id(position + 10), position, section_id: sections[Number(position >= 6)].id,
}))
const question = label => questions.find(q => q.label === label)
const definition = { id: id(1), slug: 'bootcamp-contoh', title: 'Form contoh', description: 'Deskripsi contoh',
  theme_color: '#123456', header_image_path: null, is_open: true, definition_version: 7,
  sections: sections.toReversed(), questions: questions.toReversed() }
const sampleFile = { name: 'contoh.pdf', size: 120, type: 'application/pdf' }

function mount(overrides = {}) {
  assert.ok(existsSync(componentPath), 'komponen form publik belum ada')
  let cursor = 0
  let effects = []
  const slots = []
  const calls = []
  const focused = []
  const previews = []
  const props = {
    definition, headerImageUrl: '/daftar/bootcamp-contoh/header',
    startSubmissionAction: async (...args) => {
      calls.push(['start', ...args]); return { ok: true, draftToken: `mock-draft-${calls.length}` }
    },
    prepareUploadAction: async (...args) => {
      calls.push(['prepare', ...args]); return { ok: true, uploadId: id(90 + calls.length), path: 'mock-path', token: 'mock-upload' }
    },
    submitRegistrationAction: async (...args) => { calls.push(['submit', ...args]); return { ok: true } },
    ...overrides,
  }
  const upload = overrides.upload ?? (async () => ({ data: { path: 'mock-path', fullPath: 'mock-full-path' }, error: null }))
  const effect = (setup, dependencies) => {
    const index = cursor++
    const old = slots[index]
    if (!dependencies || !old || dependencies.some((value, i) => !Object.is(old.dependencies[i], value))) {
      effects.push(() => { old?.cleanup?.(); slots[index] = { dependencies, cleanup: setup() } })
    }
  }
  const Component = load(componentPath, {
    react: { ...React, useId: () => 'public-test', useEffect: effect,
      useState(initial) {
        const index = cursor++
        if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
        return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }]
      },
      useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial } },
    },
    'react/jsx-runtime': jsx,
    '@/lib/registration-form': domain,
    '@/components/ui/button': { Button: props => React.createElement('button', props) },
    '@/components/ui/input': { Input: props => React.createElement('input', props) },
    '@/utils/supabase/client': { createClient: () => ({ storage: { from: bucket => ({
      uploadToSignedUrl: (...args) => { calls.push(['upload', bucket, ...args]); return upload(...args) },
    }) } }) },
    URL: {
      createObjectURL(file) { previews.push(['create', file]); return 'blob:mock-preview' },
      revokeObjectURL(url) { previews.push(['revoke', url]) },
    },
  }).default
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes)
    if (!React.isValidElement(node)) return []
    return typeof node.type === 'function' ? nodes(node.type(node.props)) : [node, ...nodes(node.props.children)]
  }
  function draw() {
    cursor = 0
    effects = []
    const tree = nodes(Component(props))
    for (const node of tree) {
      const ref = node.props.ref
      if (ref && typeof ref === 'object') ref.current = {
        querySelector(selector) {
          const match = tree.find(item => item.props.id && selector === `[id="${item.props.id}"]`)
          return match && { focus: () => focused.push(match.props.id) }
        },
      }
    }
    const pending = effects.splice(0)
    for (const commit of pending) commit()
    return tree
  }
  function find(predicate) {
    const found = draw().find(predicate)
    assert.ok(found, 'kontrol tidak ditemukan')
    return found
  }
  const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node)
    ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : ''
  const field = label => {
    const q = question(label)
    return find(n => n.props.id === q.id || n.props.id === `${q.id}-0`)
  }
  return {
    draw, find, field, calls, focused, previews,
    text: () => text(draw()[0]),
    change(label, value) { field(label).props.onChange({ currentTarget: { value } }) },
    check(label, option, checked = true) {
      const q = question(label)
      find(n => n.props.id === `${q.id}-${q.options.indexOf(option)}`).props.onChange({ currentTarget: { checked } })
    },
    file(label, file) { field(label).props.onChange({ currentTarget: { files: [file], value: file.name } }) },
    click(label) { find(n => n.type === 'button' && text(n) === label).props.onClick() },
    submit() { return find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }) },
  }
}
function fillIdentity(app) {
  app.change('Nama Lengkap', '  Contoh  ')
  app.change('Email', '  UJI@EXAMPLE.INVALID  ')
  app.change('WhatsApp', '081234567890')
  app.change('Domisili', 'Kota contoh')
  app.check('Status Saat Ini', 'Umum')
}

async function showAttachments(app) {
  fillIdentity(app)
  await app.submit()
  assert.match(app.text(), /Bagian 2 dari 2/)
}

test('bagian terurut, field wajib dijelaskan dan mendapat fokus, edit tidak hilang ketika kembali', async () => {
  const app = mount()
  assert.match(app.text(), /Bagian 1 dari 2/)
  assert.equal(app.find(n => n.type === 'img').props.src, '/daftar/bootcamp-contoh/header')
  assert.equal(app.field('Email').props.type, 'email')
  assert.equal(app.field('WhatsApp').props.type, 'tel')
  await app.submit()
  assert.match(app.text(), /Jawaban wajib diisi/)
  const name = app.field('Nama Lengkap')
  assert.equal(name.props['aria-invalid'], true)
  const inline = app.find(n => n.props.id === name.props['aria-describedby'])
  assert.match(inline.props.children, /wajib/)
  assert.equal(app.focused.at(-1), name.props.id)
  await showAttachments(app)
  assert.equal(app.focused.at(-1), app.field('Pas Foto').props.id)
  assert.equal(app.field('Catatan').type, 'textarea')
  assert.equal(app.field('Tanggal').props.type, 'date')
  assert.equal(app.field('Jadwal').type, 'select')
  app.change('Catatan', 'Catatan contoh')
  app.change('Jadwal', 'Sore')
  app.check('Minat', 'Pemrograman')
  app.click('Kembali')
  assert.equal(app.field('Nama Lengkap').props.value, '  Contoh  ')
  await app.submit()
  assert.equal(app.field('Catatan').props.value, 'Catatan contoh')
  assert.equal(app.field('Jadwal').props.value, 'Sore')
  assert.equal(app.find(n => n.props.id === `${question('Minat').id}-1`).props.checked, true)
  assert.deepEqual(app.calls, [])
})

test('lampiran yang salah tidak minta draf, pratinjau hanya gambar lokal dan dibersihkan', async () => {
  const app = mount()
  await showAttachments(app)
  app.file('Pas Foto', sampleFile)
  await app.submit()
  assert.match(app.text(), /Jenis atau ukuran lampiran tidak valid/)
  assert.equal(app.focused.at(-1), app.field('Pas Foto').props.id)
  assert.deepEqual(app.calls, [])
  assert.deepEqual(app.previews, [])
  const photo = { name: 'contoh.png', size: 120, type: 'image/png' }
  app.file('Pas Foto', photo)
  assert.match(app.text(), /contoh\.png/)
  assert.equal(app.find(n => n.type === 'img' && n.props.src.startsWith('blob:')).props.src, 'blob:mock-preview')
  app.click('Kembali')
  app.draw()
  assert.deepEqual(app.previews, [['create', photo], ['revoke', 'blob:mock-preview']])
  await app.submit()
  assert.match(app.text(), /contoh\.png/)
  app.click('Hapus file')
  assert.doesNotMatch(app.text(), /contoh\.png/)
  assert.deepEqual(app.calls, [])
})

test('batas total lampiran ditampilkan dan ukuran gabungan yang berlebih tidak memulai draf', async () => {
  const extra = Array.from({ length: 4 }, (_, i) => ({
    ...question('Ijazah Terakhir'), id: id(31 + i), position: 20 + i, label: `Dokumen ${i + 1}`, system_key: null,
  }))
  const app = mount({ definition: { ...definition, questions: [...definition.questions, ...extra] } })
  await showAttachments(app)
  assert.match(app.text(), /8 file.*20 MiB/)
  for (const q of [question('Ijazah Terakhir'), ...extra]) {
    const input = app.find(n => n.props.id === q.id)
    input.props.onChange({ currentTarget: { files: [{ ...sampleFile, size: 5 * 1024 ** 2 }] } })
  }
  await app.submit()
  assert.match(app.text(), /Total lampiran maksimal 20 MiB/)
  assert.deepEqual(app.calls, [])
})

test('kirim akhir mengunggah sekali, menahan kirim paralel, dan mengirim ID grant tanpa path atau file', async () => {
  let finishUpload
  const upload = new Promise(resolve => { finishUpload = resolve })
  const app = mount({ upload: () => upload })
  await showAttachments(app)
  app.file('Ijazah Terakhir', sampleFile)
  app.change('Tanggal', '2030-02-28')
  app.check('Minat', 'Desain')
  const pending = app.submit()
  await app.submit()
  assert.match(app.text(), /Mengunggah 1 dari 1/)
  assert.equal(app.find(n => n.type === 'button' && n.props.type === 'submit').props.disabled, true)
  assert.deepEqual(app.previews, [])
  finishUpload({ data: { path: 'mock-path', fullPath: 'mock-full-path' }, error: null })
  await pending
  const answers = { [id(10)]: 'Contoh', [id(11)]: 'uji@example.invalid', [id(12)]: '081234567890',
    [id(13)]: 'Kota contoh', [id(14)]: 'Umum', [id(19)]: '2030-02-28', [id(21)]: ['Desain'] }
  assert.deepEqual(app.calls, [
    ['start', definition.slug, 7],
    ['prepare', definition.slug, 'mock-draft-1', id(17), 'application/pdf', 120],
    ['upload', 'registration-files', 'mock-path', 'mock-upload', sampleFile],
    ['submit', definition.slug, 7, 'mock-draft-1', answers, [id(92)]],
  ])
  assert.match(app.text(), /Terima kasih/)
  assert.doesNotMatch(app.text(), /mock-|uji@example|contoh\.pdf/)
})

test('gagal upload tidak mengirim atau menampilkan pesan internal; ulang dari draf baru', async () => {
  let attempts = 0
  const app = mount({ upload: async () => ++attempts === 1
    ? { data: null, error: { message: 'mock-private-storage-detail' } }
    : { data: { path: 'mock-path', fullPath: 'mock-full-path' }, error: null } })
  await showAttachments(app)
  app.file('Ijazah Terakhir', sampleFile)
  await app.submit()
  assert.match(app.text(), /Gagal mengunggah/)
  assert.doesNotMatch(app.text(), /mock-private/)
  assert.equal(app.focused.at(-1), app.field('Ijazah Terakhir').props.id)
  await app.submit()
  assert.deepEqual(app.calls.map(([operation]) => operation), ['start', 'prepare', 'upload', 'start', 'prepare', 'upload', 'submit'])
  assert.equal(app.calls[4][2], 'mock-draft-4')
  assert.equal(app.calls[6][3], 'mock-draft-4')
})

test('error server pada bagian terdahulu memindahkan fokus tanpa menghapus jawaban atau file', async () => {
  const app = mount({ submitRegistrationAction: async () => ({ ok: false, error: 'Periksa jawaban Anda.',
    fieldErrors: { [id(11)]: 'Periksa alamat email.', unknown: 'bukan kesalahan kolom aktif' } }) })
  await showAttachments(app)
  app.file('Ijazah Terakhir', sampleFile)
  await app.submit()
  assert.match(app.text(), /Bagian 1 dari 2/)
  assert.match(app.text(), /Periksa alamat email/)
  assert.doesNotMatch(app.text(), /bukan kesalahan kolom aktif/)
  assert.equal(app.focused.at(-1), app.field('Email').props.id)
  app.change('Email', 'perbaikan@example.invalid')
  await app.submit()
  assert.match(app.text(), /contoh\.pdf/)
})

test('exception saat memulai kiriman mengarahkan fokus ke pesan umum dan tetap bisa dicoba ulang', async () => {
  let attempts = 0
  const app = mount({ startSubmissionAction: async () => {
    if (++attempts === 1) throw new Error('mock-private-action-detail')
    return { ok: true, draftToken: 'mock-retry' }
  } })
  await showAttachments(app)
  await app.submit()
  const summary = app.find(n => n.props.role === 'alert')
  assert.equal(app.focused.at(-1), summary.props.id)
  assert.match(app.text(), /Coba lagi/)
  assert.doesNotMatch(app.text(), /mock-private/)
  await app.submit()
  assert.match(app.text(), /Terima kasih/)
  assert.deepEqual(app.calls.map(([operation]) => operation), ['submit'])
  assert.deepEqual(app.calls[0].at(-1), [])
})

test('input WhatsApp menerima nomor valid terpanjang (16 karakter)', () => {
  const app = mount()
  assert.equal(app.field('WhatsApp').props.maxLength, 16)
})
