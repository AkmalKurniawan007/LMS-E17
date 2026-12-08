const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const ts = require('typescript')

function load(file, imports = {}) {
  const output = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  new Function('require', 'exports', output)(id => imports[id] ?? require(id), exports)
  return exports
}

const builderPath = 'src/app/(lms)/(dashboard)/admin/forms/[formId]/builder.tsx'
const domain = load('src/lib/registration-form.ts')
const ui = name => load(`src/components/ui/${name}.tsx`, {
  '@/lib/utils': load('src/lib/utils.ts'),
})
const sections = [
  { id: randomUUID(), position: 4, title: 'Data inti', description: null, archived_at: null },
  { id: randomUUID(), position: 9, title: 'Tambahan', description: null, archived_at: null },
  { id: randomUUID(), position: 1, title: 'Bagian lama', description: null, archived_at: '2030-01-01T00:00:00Z' },
]
const system = domain.DEFAULT_SYSTEM_QUESTIONS.map((q, position) => ({
  ...q, options: [...q.options], position, id: randomUUID(), section_id: sections[0].id,
  help_text: null, archived_at: null,
}))
const oldQuestion = { id: randomUUID(), section_id: sections[1].id, position: 5, label: 'Buang ini',
  help_text: null, required: false, options: [], system_key: null, archived_at: null, type: 'short_text' }
const archivedQuestion = { ...oldQuestion, id: randomUUID(), section_id: sections[2].id, label: 'Pertanyaan lama', archived_at: sections[2].archived_at }
const definition = { id: randomUUID(), title: 'Form contoh', slug: 'form-contoh', description: null,
  theme_color: '#ffbc34', header_image_path: null, is_open: false, definition_version: 7,
  sections: [sections[2], sections[1], sections[0]], questions: [archivedQuestion, oldQuestion, ...system.toReversed()] }

function mount(overrides) {
  let cursor = 0
  const values = []
  const pending = []
  const focused = []
  const Builder = load(builderPath, {
    react: { ...React,
      useState(initial) {
        const index = cursor++
        if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial
        return [values[index], next => { values[index] = typeof next === 'function' ? next(values[index]) : next }]
      },
      useTransition: () => [pending.length > 0, action => { pending.push(action()) }],
      useRef: initial => { const index = cursor++; return values[index] ??= { current: initial } },
      useId: () => 'builder-test',
    },
    '@/lib/registration-form': domain,
    '@/components/ui/button': ui('button'),
    '@/components/ui/input': ui('input'),
  }).default
  const props = { definition, headerImageUrl: null, ...overrides }
  function draw() { cursor = 0; return Builder(props) }
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes)
    if (!React.isValidElement(node)) return []
    return [node, ...nodes(typeof node.type === 'function' ? node.type(node.props) : node.props.children)]
  }
  function find(predicate) {
    const found = nodes(draw()).filter(predicate)
    assert.equal(found.length, 1, 'expected exactly one matching control')
    return found[0]
  }
  const byLabel = label => find(node => node.props['aria-label'] === label || node.props.children === label && node.props.onClick)
  const field = label => {
    const wrapper = find(node => node.type === 'label' && React.Children.toArray(node.props.children).some(child => child === label))
    const input = nodes(wrapper).find(node => node.props.onChange)
    assert.ok(input, `no input for ${label}`)
    return input
  }
  return {
    draw, nodes, byLabel, field, focused,
    commit() {
      const tree = nodes(draw())
      for (const node of tree) {
        if (typeof node.props.ref === 'function') node.props.ref({ focus: () => focused.push(node) })
      }
      return tree
    },
    click(label) { const { props } = byLabel(label); assert.ok(!props.disabled); props.onClick() },
    set(label, value) { field(label).props.onChange({ currentTarget: { value } }) },
    async save() {
      find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
      await Promise.all(pending.splice(0))
    },
    async upload(file) {
      field('Gambar header').props.onChange({ currentTarget: { files: [file], value: 'synthetic.jpg' } })
      await Promise.all(pending.splice(0))
    },
  }
}

test('Simpan mengirim pengaturan, urutan UUID stabil, dan hanya baris aktif', async () => {
  const saves = []
  const app = mount({ saveFormAction: async draft => {
    saves.push(draft)
    return { ok: true, definition: { ...draft, definition_version: 8 } }
  } })
  app.set('Judul form', 'Angkatan offline')
  app.set('Slug tautan', 'angkatan-offline')
  app.set('Deskripsi form', 'Deskripsi baru')
  app.set('Warna tema', '#123456')
  app.set('Status pendaftaran', 'open')
  app.click('Naikkan bagian Tambahan')
  app.click('Naikkan pertanyaan Email')
  app.click('Hapus pertanyaan Buang ini')
  app.click('Tambah pertanyaan di Tambahan')
  app.click('Tambah bagian')
  await app.save()
  assert.equal(saves.length, 1)
  const [saved] = saves
  assert.equal(saved.definition_version, 7)
  assert.deepEqual([saved.title, saved.slug, saved.description, saved.theme_color, saved.is_open],
    ['Angkatan offline', 'angkatan-offline', 'Deskripsi baru', '#123456', true])
  assert.deepEqual(saved.sections.slice(0, 2).map(s => [s.id, s.position]), [[sections[1].id, 0], [sections[0].id, 1]])
  assert.deepEqual(saved.questions.filter(q => q.section_id === sections[0].id).slice(0, 2).map(q => [q.id, q.position]),
    [[system[1].id, 0], [system[0].id, 1]])
  assert.equal(saved.questions.length, 9)
  assert.ok(saved.questions.every(q => q.archived_at === null && ![oldQuestion.id, archivedQuestion.id].includes(q.id)))
  assert.match(saved.sections[2].id, /^[a-f0-9-]{36}$/)
  assert.match(saved.questions.find(q => q.system_key === null).id, /^[a-f0-9-]{36}$/)
  app.set('Judul form', 'Edit berikutnya')
  await app.save()
  assert.equal(saves[1].definition_version, 8)
  assert.equal(saves[1].questions.find(q => q.system_key === null).id, saved.questions.find(q => q.system_key === null).id)
})

test('pertanyaan bawaan terlindungi, tetapi dapat dipindah sebelum bagian dihapus', async () => {
  let saved
  const app = mount({ saveFormAction: async draft => { saved = draft; return { ok: true, definition: draft } } })
  assert.equal(app.byLabel('Hapus bagian Data inti').props.disabled, true)
  assert.equal(app.byLabel('Hapus pertanyaan Nama Lengkap').props.disabled, true)
  for (const question of system) {
    assert.equal(app.byLabel(`Jenis pertanyaan ${question.label}`).props.disabled, true)
    app.byLabel(`Pindah ke bagian: ${question.label}`).props.onChange({ currentTarget: { value: sections[1].id } })
  }
  for (const label of ['Nama Lengkap', 'Email', 'Status Saat Ini']) {
    assert.equal(app.byLabel(`Wajib diisi: ${label}`).props.disabled, true)
  }
  assert.equal(app.byLabel('Wajib diisi: WhatsApp').props.disabled, false)
  app.byLabel('Wajib diisi: WhatsApp').props.onChange({ currentTarget: { checked: false } })
  app.byLabel('Label pertanyaan WhatsApp').props.onChange({ currentTarget: { value: 'Nomor WA' } })
  app.byLabel('Keterangan pertanyaan Nomor WA').props.onChange({ currentTarget: { value: 'Awali dengan 08' } })
  app.click('Hapus bagian Data inti')
  await app.save()
  assert.deepEqual(saved.sections.map(s => s.id), [sections[1].id])
  assert.deepEqual(saved.questions.filter(q => q.system_key !== null).map(q => q.id).sort(), system.map(q => q.id).sort())
  assert.deepEqual(saved.questions.find(q => q.system_key === 'current_status').options,
    ['Pelajar', 'Mahasiswa', 'Fresh Graduate', 'Karyawan', 'Umum'])
  assert.deepEqual(saved.questions.filter(q => q.system_key === 'phone').map(q => [q.label, q.required, q.help_text]),
    [['Nomor WA', false, 'Awali dengan 08']])
})

test('pindah bagian memberi fokus hanya pada kontrol pertanyaan yang baru dipindah, walau label sama', () => {
  const duplicate = { ...oldQuestion, id: randomUUID(), section_id: sections[0].id }
  const app = mount({ definition: { ...definition, questions: [...definition.questions, duplicate] } })
  const label = 'Pindah ke bagian: Buang ini'
  const controls = nodes => nodes.filter(node => node.props['aria-label'] === label)
  const original = controls(app.commit()).find(node => node.props.value === sections[1].id)
  assert.ok(original)
  original.props.onChange({ currentTarget: { value: sections[0].id } })
  assert.deepEqual(app.focused, [])
  const destination = controls(app.commit())
  assert.deepEqual(destination.map(node => node.props.value), [sections[0].id, sections[0].id])
  assert.deepEqual(app.focused, [destination[1]])
  assert.notEqual(destination[1].props.tabIndex, -1)
  app.commit()
  assert.equal(app.focused.length, 1)
})

test('validasi lokal mencegah simpan, konflik dan penolakan mempertahankan edit', async () => {
  let calls = 0
  const app = mount({ saveFormAction: async draft => {
    assert.equal(draft.definition_version, 7)
    calls++
    if (calls === 1) return { ok: false, error: 'Versi berubah.' }
    if (calls === 2) return { ok: false, error: 'Akses ditolak.' }
    return { ok: true, definition: { ...draft, definition_version: 8 } }
  } })
  const html = () => renderToStaticMarkup(app.draw())
  app.set('Slug tautan', 'BUKAN SLUG')
  await app.save()
  assert.equal(calls, 0)
  const tree = app.commit()
  const [slug] = app.focused
  assert.equal(slug?.props.value, 'BUKAN SLUG')
  assert.equal(slug.props['aria-invalid'], true)
  const described = slug.props['aria-describedby'].split(' ')
  assert.ok(described.includes('registration-slug-hint'))
  assert.match(tree.find(node => described.includes(node.props.id) && node.props.role === 'alert')?.props.children ?? '', /Slug tautan/)
  app.set('Slug tautan', 'form-contoh')
  assert.ok(!app.field('Slug tautan').props['aria-invalid'])
  app.set('Judul form', 'Belum tersimpan')
  for (const error of [/Versi berubah/, /Akses ditolak/]) {
    await app.save()
    assert.equal(app.field('Judul form').props.value, 'Belum tersimpan')
    assert.match(html(), error)
  }
  await app.save()
  assert.match(html(), /Perubahan tersimpan/)
})

test('opsi pilihan lebih dari 200 karakter ditolak sebelum memanggil Simpan', async () => {
  let calls = 0
  const other = { ...oldQuestion, id: randomUUID(), section_id: sections[0].id, type: 'dropdown', label: 'Pilihan lain', options: ['Ya'] }
  const app = mount({ definition: { ...definition, questions: [...definition.questions, other] }, saveFormAction: async () => { calls++ } })
  app.byLabel('Jenis pertanyaan Buang ini').props.onChange({ currentTarget: { value: 'dropdown' } })
  app.byLabel('Opsi pertanyaan Buang ini').props.onChange({ currentTarget: { value: 'A'.repeat(201) } })
  await app.save()
  assert.equal(calls, 0)
  const tree = app.commit()
  const [option] = app.focused
  assert.equal(option?.props['aria-label'], 'Opsi pertanyaan Buang ini')
  assert.equal(option.props['aria-invalid'], true)
  assert.match(tree.find(node => node.props.id === option.props['aria-describedby'] && node.props.role === 'alert')?.props.children ?? '', /200 karakter/)
  assert.ok(!app.byLabel('Opsi pertanyaan Pilihan lain').props['aria-invalid'])
})

test('pratinjau memakai isi draf, bukan jalur pengiriman atau pemilih berkas aktif', () => {
  const app = mount({})
  app.set('Judul form', 'Judul pratinjau')
  app.byLabel('Jenis pertanyaan Buang ini').props.onChange({ currentTarget: { value: 'dropdown' } })
  app.byLabel('Opsi pertanyaan Buang ini').props.onChange({ currentTarget: { value: 'Pilihan A\nPilihan B' } })
  app.commit()
  app.click('Pratinjau')
  assert.deepEqual(app.focused, [])
  app.commit()
  assert.deepEqual(app.focused.map(node => node.props.children), ['Kembali ke editor'])
  const html = renderToStaticMarkup(app.draw())
  for (const text of ['Judul pratinjau', 'Pelajar', 'Pilihan B', 'Data inti']) assert.match(html, new RegExp(text))
  assert.doesNotMatch(html, /<form|type="submit"|Bagian lama|Pertanyaan lama/)
  assert.match(html, /type="file"[^>]*disabled/)
  app.click('Kembali ke editor')
  assert.equal(app.focused.length, 1)
  app.commit()
  assert.deepEqual(app.focused.map(node => node.props.children), ['Kembali ke editor', 'Pratinjau'])
  assert.ok(app.focused.every(node => node.props.tabIndex !== -1 && !node.props.disabled))
  assert.equal(app.field('Judul form').props.value, 'Judul pratinjau')
})

test('unggah header memvalidasi berkas, lalu simpan atau lepaskan path tanpa mengirim URL', async () => {
  const saves = []
  let uploads = 0
  const app = mount({
    saveFormAction: async draft => { saves.push(draft); return { ok: true, definition: draft } },
    uploadHeaderImageAction: async (id, body) => {
      uploads++
      assert.equal(id, definition.id)
      assert.equal(body.get('file').name, 'contoh.jpg')
      if (uploads === 1) return { ok: false, error: 'Unggah ditolak.' }
      return { ok: true, path: `${id}/header.jpg`, previewUrl: '/admin/preview-contoh' }
    },
  })
  await app.upload(new File(['data'], 'contoh.txt', { type: 'text/plain' }))
  assert.equal(uploads, 0)
  assert.match(renderToStaticMarkup(app.draw()), /role="alert".*JPG/)
  const image = new File(['data'], 'contoh.jpg', { type: 'image/jpeg' })
  await app.upload(image)
  assert.match(renderToStaticMarkup(app.draw()), /Unggah ditolak/)
  await app.upload(image)
  assert.match(renderToStaticMarkup(app.draw()), /src="\/admin\/preview-contoh"/)
  await app.save()
  assert.equal(saves[0].header_image_path, `${definition.id}/header.jpg`)
  assert.doesNotMatch(JSON.stringify(saves[0]), /preview-contoh/)
  app.click('Lepas gambar header')
  assert.doesNotMatch(renderToStaticMarkup(app.draw()), /src="\/admin\/preview-contoh"/)
  await app.save()
  assert.equal(saves[1].header_image_path, null)
})
