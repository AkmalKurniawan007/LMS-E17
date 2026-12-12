const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { nextIntlMock } = require('./intl-test-messages.cjs')

const compile = (file) => new Function('require', 'exports', 'window', ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '..', file), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } },
).outputText)
const base = 'src/app/(auth)/update-password'
const loadForm = compile(`${base}/update-password-form.tsx`)
const loadLms = compile(`${base}/page.tsx`)
const loadMarketing = compile('src/app/[locale]/(marketing)/pembeli/atur-ulang-password/page.tsx')
const helpers = {}
compile('src/lib/password-recovery.ts')((id) => {
  assert.equal(id, '@/lib/marketing-auth-flow')
  return { buildMarketingAuthTarget: () => '/checkout' }
}, helpers)
const proof = 'synthetic_proof'
const invite = 'context=lms&flow=bootcamp'
const incoming = `token_hash=${proof}&type=recovery&locale=id`

// Use real page/form JSX and recovery helpers; mock the router, hooks and action I/O.
function fixture(query, { verifyStatus = 'verified', marketing = false } = {}) {
  let search = new URLSearchParams(query), state, submit
  const calls = [], history = []
  const window = { history: { replaceState: (_state, _title, url) => {
    history.push(url)
    search = new URLSearchParams(url)
  } } }
  const accept = (action, status) => async (_prev, data) => {
    calls.push([action, Object.fromEntries(data)])
    return helpers.recoveryState(status, helpers.getRecoveryContext(Object.fromEntries(data)))
  }
  const icon = () => null
  const mocks = {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { ...React, useActionState: (action, initial) => {
      submit = async (data) => { state = await action(state ?? initial, data); return state }
      return [state ?? initial, () => {}, false]
    } },
    'next/navigation': { useSearchParams: () => search },
    'next-intl': nextIntlMock(() => 'id'),
    'next/link': ({ href, children }) => React.createElement('a', { href }, children),
    '@/components/ui/button': { Button: ({ variant, ...props }) => React.createElement('button', props) },
    '@/components/ui/password-input': { PasswordInput: ({ id, name, minLength }) => React.createElement('input', { id, name, minLength, type: 'password' }) },
    '@/components/marketing/auth/MarketingAuthShell': ({ title, children }) => React.createElement('section', null, React.createElement('h2', null, title), children),
    '@/components/marketing/auth/styles': {},
    'lucide-react': { AlertCircle: icon, CheckCircle: icon, Loader2: icon },
    '@/lib/password-recovery': helpers,
    './actions': { verifyRecoveryLink: accept('verify', verifyStatus), updatePassword: accept('update', 'updated') },
  }
  const requireMock = (id) => { assert.ok(Object.hasOwn(mocks, id), id); return mocks[id] }
  const forms = {}, page = {}
  loadForm(requireMock, forms, window)
  mocks['./update-password-form'] = forms
  mocks['@/app/(auth)/update-password/update-password-form'] = forms
  ;(marketing ? loadMarketing : loadLms)(requireMock, page)
  return { render: () => renderToStaticMarkup(React.createElement(page.default)), submit: (data = new FormData()) => submit(data), calls, history }
}

test('Bootcamp: mulai, verifikasi tanpa penanda dalam action, dan simpan sampai konfirmasi', async () => {
  const f = fixture(`${incoming}&${invite}`)
  const start = f.render()
  assert.match(start, /<h2[^>]*>Buat Kata Sandi<\/h2>/)
  assert.match(start, />Lanjutkan<\/button>/)
  assert.doesNotMatch(start, /type="password"/)
  assert.deepEqual(f.calls, [])
  assert.equal((await f.submit()).status, 'verified')
  assert.deepEqual(f.calls, [['verify', { context: 'lms', locale: 'id', token_hash: proof }]])
  assert.deepEqual(f.history.map((url) => Object.fromEntries(new URLSearchParams(url))), [{ context: 'lms', locale: 'id', flow: 'bootcamp' }])
  const ready = f.render()
  assert.match(ready, /<h2[^>]*>Buat Kata Sandi<\/h2>/)
  assert.match(ready, />Simpan Kata Sandi<\/button>/)
  assert.match(ready, /minLength="6"/)
  assert.doesNotMatch(ready, /name="(?:flow|type|token_hash)"/)
  const data = new FormData()
  const fields = { context: 'lms', locale: 'id', password: 'fixture-password', confirmPassword: 'fixture-password' }
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  assert.equal((await f.submit(data)).status, 'updated')
  assert.deepEqual(f.calls[1], ['update', fields])
  const done = f.render()
  assert.match(done, /<h2[^>]*>Buat Kata Sandi<\/h2>/)
  assert.match(done, /Kata sandi berhasil dibuat/)
  assert.match(done, /href="\/login"[^>]*>Masuk Sekarang<\/a>/)
})

test('setup hanya untuk LMS, tanpa nama Bootcamp atau bukti di URL bersih', async () => {
  const query = `${incoming}&context=lms&flow=setup`
  const f = fixture(query)
  const start = f.render()
  assert.match(start, /Buat Kata Sandi.*tautan undangan.*>Lanjutkan<\/button>/s)
  assert.doesNotMatch(start, /Bootcamp/)
  await f.submit()
  assert.deepEqual(f.calls, [['verify', { context: 'lms', locale: 'id', token_hash: proof }]])
  assert.deepEqual(Object.fromEntries(new URLSearchParams(f.history[0])), { context: 'lms', locale: 'id', flow: 'setup' })
  assert.match(f.render(), />Simpan Kata Sandi<\/button>/)
  await f.submit()
  assert.match(f.render(), /Kata sandi berhasil dibuat/)
  assert.match(fixture(query, { marketing: true }).render(), /Lanjutkan Reset/)
  assert.match(fixture(`${incoming}&flow=setup`).render(), /Lanjutkan Reset/)
})

test('Bootcamp: penanda saja dan tautan gagal tidak membuka form sandi', async () => {
  const clean = fixture(invite)
  assert.match(clean.render(), /Minta Tautan Baru/)
  assert.doesNotMatch(clean.render(), /<form/)
  assert.deepEqual(clean.calls, [])
  const expired = fixture(`${incoming}&${invite}`, { verifyStatus: 'invalid_proof' })
  expired.render()
  assert.equal((await expired.submit()).status, 'invalid_proof')
  assert.match(expired.render(), /<h2[^>]*>Buat Kata Sandi<\/h2>/)
  assert.match(expired.render(), /Minta Tautan Baru/)
  assert.doesNotMatch(expired.render(), /<form/)
  assert.equal((await expired.submit()).status, 'invalid_proof')
  assert.deepEqual(expired.calls.map(([name]) => name), ['verify'])
})

test('tautan lama, reset LMS biasa, dan penanda/konteks tidak tunggal tetap memakai copy reset', async () => {
  for (const query of [
    'context=lms', 'flow=bootcamp', 'context=other&flow=bootcamp', 'context=lms&flow=other',
    `${invite}&flow=bootcamp`, `${invite}&flow=other`, `${invite}&context=lms`, `${invite}&context=marketing`,
  ]) {
    const f = fixture(`${incoming}&${query}`)
    assert.match(f.render(), /<h2[^>]*>Perbarui Kata Sandi<\/h2>.*>Lanjutkan Reset<\/button>/s, query)
    assert.equal((await f.submit()).status, 'verified')
    assert.ok(!new URLSearchParams(f.history[0]).has('flow'), query)
    assert.match(f.render(), />Perbarui Kata Sandi<\/button>/)
  }
})

test('halaman Marketing tetap menampilkan copy dan batas sandi Marketing meski URL bertanda Bootcamp LMS', async () => {
  const f = fixture(`${incoming}&${invite}`, { marketing: true })
  const start = f.render()
  assert.match(start, />Lanjutkan Reset<\/button>/)
  assert.doesNotMatch(start, /Buat Kata Sandi/)
  assert.equal((await f.submit()).status, 'verified')
  const [, payload] = f.calls[0]
  assert.equal(payload.context, 'marketing')
  assert.ok(!Object.hasOwn(payload, 'flow'))
  assert.ok(!new URLSearchParams(f.history[0]).has('flow'))
  const ready = f.render()
  assert.match(ready, />Simpan Kata Sandi Baru<\/button>/)
  assert.match(ready, /minLength="8"/)
})
