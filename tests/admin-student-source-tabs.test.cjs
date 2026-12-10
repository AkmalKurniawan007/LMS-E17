const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const ts = require('typescript')

function compile(file) {
  const filename = resolve(__dirname, '..', file)
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  return new Function('require', 'exports', outputText)
}

const page = compile('src/app/(lms)/(dashboard)/admin/students/page.tsx')
const enrollmentStatus = {}
compile('src/lib/enrollment-status.ts')(require, enrollmentStatus)

const exportLib = {}
compile('src/lib/admin-student-export.ts')(require, exportLib)

function harness(data, error = null, privateError = null) {
  const written = []
  const state = [], deps = [], effects = [], queries = []
  let stateIndex, effectIndex
  const hooks = {
    useState(initial) {
      const index = stateIndex++
      if (!(index in state)) state[index] = initial
      return [state[index], (value) => { state[index] = value }]
    },
    useMemo: (run) => run(),
    useEffect(run, keys) {
      const index = effectIndex++
      if (!deps[index] || keys.some((key, i) => !Object.is(key, deps[index][i]))) effects.push(run)
      deps[index] = keys
    },
  }
  const session = {
    from(table) {
      assert.ok(['enrollments', 'batches', 'bootcamp_participant_profiles', 'participant_documents'].includes(table), `Unexpected table: ${table}`)
      return { select(columns) {
        queries.push({ table, columns: columns.replace(/\s+/g, '') })
        return { async in(column, ids) {
          queries.at(-1).in = [column, ids.length]
          if (privateError) return { data: null, error: privateError }
          return table === 'participant_documents'
            ? { data: [{ user_id: 'same-account', kind: 'pas_foto', uploaded_at: '2026-01-02T00:00:00Z' }], error: null }
            : { data: [{ user_id: 'same-account', phone: '0899', domicile: 'Privat', institution: null, current_status: 'Mahasiswa' }], error: null }
        }, async order() {
          return table === 'enrollments' ? { data, error } : {
            data: [{ id: 'boot-batch', name: 'Batch Bootcamp' }, { id: 'course-batch', name: 'Batch Course' }], error: null,
          }
        } }
      } }
    },
  }
  const imports = {
    react: hooks,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'next/link': 'a',
    '@/utils/supabase/client': { createClient: () => session },
    '@/lib/enrollment-status': enrollmentStatus,
    '@/lib/portfolio-moderation': {},
    '@/lib/admin-student-export': exportLib,
    xlsx: { utils: { aoa_to_sheet: (aoa) => ({ aoa }), book_new: () => ({}), book_append_sheet: () => {} }, writeFile: (_, name) => written.push(name) },
    './actions': {},
    'lucide-react': new Proxy({}, { get: (_, key) => String(key) }),
  }
  const exports = {}
  page((key) => {
    if (Object.hasOwn(imports, key)) return imports[key]
    assert.match(key, /^@\/components\//)
    const name = key.split('/').at(-1)
    return { [name[0].toUpperCase() + name.slice(1)]: name }
  }, exports)
  const render = () => {
    stateIndex = effectIndex = 0
    const tree = exports.default()
    effects.splice(0).forEach((run) => run())
    return tree
  }
  return { render, queries, written, async mount() {
    render()
    await new Promise(setImmediate)
    return render()
  } }
}

function nodes(node, match) {
  if (Array.isArray(node)) return node.flatMap((child) => nodes(child, match))
  if (!node?.props) return []
  return [...(match(node) ? [node] : []), ...nodes(node.props.children, match)]
}

const text = (node) => Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : typeof node === 'string' ? node : ''
const rows = (tree) => nodes(tree, (node) => node.type === 'tr' && node.key).map((row) => row.key)
const control = (tree, label) => nodes(tree, (node) => node.type === 'button' && text(node).trim() === label)[0]
const routes = (tree) => nodes(tree, (node) => node.props.href).map((node) => node.props.href)
const pagination = (tree) => nodes(tree, (node) => node.type === 'pagination')[0]?.props

function enrollment(id, fields = {}) {
  return {
    id, status: 'aktif', created_at: '2026-01-01T00:00:00Z', checkout_order_id: null,
    bootcamp_document_requirements: null,
    users: { id: 'same-account', full_name: 'Akun Uji', email: 'tes@example.invalid', phone: null },
    batches: { name: 'Batch Bootcamp' }, ...fields,
  }
}

const bootcamp = (id) => enrollment(id, { bootcamp_document_requirements: { enrollment_id: id } })
const course = (id, fields = {}) => enrollment(id, { checkout_order_id: 'synthetic-order', batches: { name: 'Batch Course' }, ...fields })

test('klien sesi memakai join yang sama dan hanya membaca ID dari relasi marker opsional', async () => {
  const h = harness([])
  await h.mount()
  assert.deepEqual(h.queries, [
    { table: 'enrollments', columns: 'id,status,created_at,checkout_order_id,users!inner(id,full_name,email,phone,domicile,birth_date,institution,avatar_url),batches!inner(name),bootcamp_document_requirements(enrollment_id)' },
    { table: 'batches', columns: 'id,name' },
  ])
})

test('kelompok eksklusif per kepesertaan dan tombol impor hanya muncul di kelompok yang sesuai', async () => {
  const h = harness([
    bootcamp('boot'), course('order-tier-bootcamp', { tier: 'bootcamp' }),
    course('order-with-marker', { bootcamp_document_requirements: { enrollment_id: 'order-with-marker' } }),
    enrollment('manual'), enrollment('legacy-unmarked', { tier: 'bootcamp', enrollment_source: 'import' }),
  ])
  let tree = await h.mount()
  assert.deepEqual(rows(tree), ['boot'])
  assert.deepEqual(routes(tree), ['/admin/students/import-bootcamp'])
  assert.equal(control(tree, 'Bootcamp').props['aria-pressed'], true)
  assert.equal(control(tree, 'Tambah Manual'), undefined)

  control(tree, 'Course').props.onClick()
  tree = h.render()
  assert.equal(control(tree, 'Course').props['aria-pressed'], true)
  assert.equal(control(tree, 'Bootcamp').props['aria-pressed'], false)
  assert.deepEqual(rows(tree), ['order-tier-bootcamp', 'order-with-marker'])
  assert.deepEqual(routes(tree), [])
  assert.equal(control(tree, 'Tambah Manual'), undefined)

  control(tree, 'Data Manual/Lama').props.onClick()
  tree = h.render()
  assert.equal(control(tree, 'Data Manual/Lama').props['aria-pressed'], true)
  assert.deepEqual(rows(tree), ['manual', 'legacy-unmarked'])
  assert.deepEqual(routes(tree), ['/admin/students/import'])
  assert.equal(typeof control(tree, 'Tambah Manual').props.onClick, 'function')
})

test('ganti kelompok mereset halaman dan batch, mempertahankan pencarian dan status, serta memperbarui jumlah', async () => {
  const h = harness([
    ...Array.from({ length: 11 }, (_, i) => bootcamp(`boot-${i}`)), course('shown'),
    course('wrong-status', { status: 'lulus' }), course('wrong-search', { users: { full_name: 'Lain', email: 'lain@example.invalid' } }),
  ])
  let tree = await h.mount()
  nodes(tree, (node) => node.type === 'input')[0].props.onChange({ target: { value: 'Akun' } })
  const [batch, status] = nodes(tree, (node) => node.type === 'select')
  batch.props.onChange({ target: { value: 'Batch Bootcamp' } })
  status.props.onChange({ target: { value: 'Aktif' } })
  tree = h.render()
  assert.equal(pagination(tree).totalItems, 11)
  pagination(tree).onPageChange(2)
  tree = h.render()
  assert.deepEqual(rows(tree), ['boot-10'])
  const courseButton = control(tree, 'Course')
  assert.ok(courseButton, 'Pilihan Course harus tersedia saat Bootcamp aktif')
  courseButton.props.onClick()
  tree = h.render()
  assert.equal(pagination(tree).currentPage, 1)
  assert.equal(pagination(tree).totalItems, 1)
  assert.equal(pagination(tree).totalPages, 1)
  assert.deepEqual(rows(tree), ['shown'])
})

test('kegagalan membaca siswa diumumkan dan tidak tampil sebagai hasil kosong', async () => {
  const empty = await harness([]).mount()
  assert.match(text(empty), /Belum ada siswa/)
  assert.equal(pagination(empty), undefined)
  const failed = await harness(null, { message: 'private backend diagnostic' }).mount()
  const alerts = nodes(failed, (node) => node.props.role === 'alert')
  assert.equal(alerts.length, 1)
  assert.match(text(alerts), /Gagal memuat data siswa/)
  assert.doesNotMatch(text(failed), /Belum ada siswa|Tidak ada siswa|private backend diagnostic/)
  assert.equal(pagination(failed), undefined)
})

test('kueri privat hanya membaca kolom yang diizinkan, dalam potongan 200 ID', async () => {
  const many = Array.from({ length: 201 }, (_, i) => enrollment(`b${i}`, { bootcamp_document_requirements: { enrollment_id: `b${i}` }, users: { id: `u${i}`, full_name: 'N', email: 'e' } }))
  const h = harness(many)
  await h.mount()
  const priv = h.queries.filter((q) => q.in)
  assert.deepEqual(priv.map((q) => [q.table, q.columns, q.in[1]]), [
    ['bootcamp_participant_profiles', 'user_id,phone,domicile,institution,current_status', 200],
    ['participant_documents', 'user_id,kind,uploaded_at', 200],
    ['bootcamp_participant_profiles', 'user_id,phone,domicile,institution,current_status', 1],
    ['participant_documents', 'user_id,kind,uploaded_at', 1],
  ])
})

test('gagal membaca data privat tidak merusak daftar', async () => {
  const tree = await harness([bootcamp('boot')], null, { message: 'x' }).mount()
  assert.deepEqual(rows(tree), ['boot'])
  assert.equal(nodes(tree, (n) => n.props.role === 'alert').length, 0)
})

const exportButton = (tree) => control(tree, 'Export Excel')
const monthInput = (tree) => nodes(tree, (n) => n.type === 'input' && n.props.type === 'month')[0]

test('export: bulan terpilih menulis file; bulan kosong memberi pesan tanpa file; nonaktif saat gagal', async () => {
  const h = harness([bootcamp('boot'), course('c')])
  let tree = await h.mount()
  assert.ok(monthInput(tree).props['aria-label'] || monthInput(tree).props.id)
  monthInput(tree).props.onChange({ target: { value: '2026-01' } })
  tree = h.render()
  await exportButton(tree).props.onClick()
  assert.deepEqual(h.written, ['siswa-bootcamp-2026-01.xlsx'])
  monthInput(tree).props.onChange({ target: { value: '2026-02' } })
  tree = h.render()
  await exportButton(tree).props.onClick()
  tree = h.render()
  assert.deepEqual(h.written, ['siswa-bootcamp-2026-01.xlsx'])
  assert.match(text(tree), /Tidak ada data pada bulan ini/)

  const failed = await harness(null, { message: 'x' }).mount()
  assert.equal(exportButton(failed).props.disabled, true)
})
