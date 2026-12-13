const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

function compile(file) {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', file), 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } })
  return new Function('require', 'exports', 'process', 'console', outputText)
}

const emailService = compile('email-service.ts')
const bootcampInvite = compile('bootcamp-invite.server.ts')
const recovery = compile('password-recovery.ts')

function fixture(configured) {
  const logs = []
  const payload = {
    to: 'private-address@example.invalid', subject: 'synthetic subject',
    text: 'secret-token/body', html: '<p>secret-token/body</p>',
  }
  const transport = { sendMail: async (data) => {
    assert.ok(data.text.startsWith(payload.text))
    throw new Error(`rejected ${data.to} ${data.text}`)
  } }
  const fakeRequire = (key) => {
    if (key === '@/lib/app-settings.server') return { getAppSettings: async () => ({ institutionName: 'Fixture', contactEmail: 'help@example.invalid' }) }
    assert.equal(key, 'nodemailer')
    return { createTransport: () => transport }
  }
  const env = configured ? { SMTP_HOST: 'smtp.example.invalid', SMTP_USER: 'fixture', SMTP_PASS: 'fixture' } : {}
  const mod = { exports: {} }
  const capture = (...args) => logs.push(args.map(String).join(' '))
  emailService(fakeRequire, mod.exports, { env }, { log: capture, error: capture })
  return { logs, send: (attributes) => mod.exports.sendEmail({ ...payload, ...attributes }), payload }
}

test('mode log aman tidak mencatat alamat, isi, tautan atau error SMTP mentah', async () => {
  for (const configured of [false, true]) {
    const f = fixture(configured)
    const result = await f.send({ logSafe: true })
    assert.equal(result.success, !configured)
    assert.equal(result.simulated, configured ? undefined : true)
    assert.equal(f.logs.length, 1)
    assert.match(f.logs[0], configured ? /Gagal mengirim/ : /SIMULASI/)
    assert.ok(!f.logs[0].includes(f.payload.to))
    assert.ok(!f.logs[0].includes(f.payload.text))
    assert.ok(!f.logs[0].includes(f.payload.subject))
  }
})

test('pemanggil lama mempertahankan perilaku simulasi tanpa logSafe', async () => {
  const f = fixture(false)
  assert.equal((await f.send()).simulated, true)
  assert.ok(f.logs.some((line) => line.includes(f.payload.to)))
  assert.ok(f.logs.some((line) => line.includes(f.payload.subject)))
})

function invitation({ service, origin = 'https://e17.example.invalid', token = 'synthetic_proof', receipt = { success: true } } = {}) {
  const userId = '00000000-0000-4000-8000-000000000001'
  const email = 'test@example.invalid'
  const messages = [], requests = [], states = []
  const admin = {
    getUserById: async () => ({ error: null, data: { user: { id: userId, email, app_metadata: { e17_bootcamp_invite: 'pending' } } } }),
    generateLink: async (request) => {
      requests.push(request)
      return { error: null, data: { user: { id: userId }, properties: { hashed_token: token, action_link: 'https://unused.invalid' } } }
    },
    updateUserById: async (id, { app_metadata }) => {
      states.push(app_metadata.e17_bootcamp_invite)
      return { error: null, data: { user: { id, app_metadata } } }
    },
  }
  const helpers = {}
  recovery((key) => { assert.equal(key, '@/lib/marketing-auth-flow'); return {} }, helpers)
  const mocks = {
    'server-only': {},
    '@/lib/password-recovery': helpers,
    '@/lib/email-service': service ?? { sendEmail: async (message) => { messages.push(message); return receipt } },
    '@/lib/sensitive-read-auth.server': { isStrictUuid: (value) => value === userId },
    '@/utils/supabase/admin': { createAdminClient: () => ({ auth: { admin } }) },
  }
  const exports = {}
  const resolve = key => { assert.ok(Object.hasOwn(mocks, key), key); return mocks[key] }
  const process = { env: { NEXT_PUBLIC_SITE_URL: origin, NODE_ENV: 'production' } }
  bootcampInvite(resolve, exports, process)
  if (service) compile('account-setup-email.server.ts')(resolve, exports, process)
  const query = {
    select: () => query, eq: () => query, limit: () => query,
    maybeSingle: async () => ({ error: null, data: { enrollment_id: userId } }),
  }
  return { run: () => exports.sendBootcampPasswordInvite({ from: () => query }, userId), messages, requests, states,
    setup: () => exports.sendAccountSetupEmail(admin, userId, email) }
}

for (const flow of ['setup', 'bootcamp']) {
  test(`SMTP ${flow}: satu kontak per format tanpa mengubah tombol dan bukti`, async () => {
    const service = {}, sent = []
    const mocks = {
      '@/lib/app-settings.server': { getAppSettings: async () => ({ institutionName: 'A & B', contactEmail: 'help@example.invalid' }) },
      nodemailer: { createTransport: () => ({ sendMail: async mail => { sent.push(mail); return {} } }) },
    }
    emailService(key => mocks[key], service, { env: { SMTP_HOST: 'fixture', SMTP_USER: 'fixture', SMTP_PASS: 'fixture' } }, console)
    const f = invitation({ service })
    assert.equal(await (flow === 'setup' ? f.setup() : f.run()), 'sent')
    assert.equal(sent.length, 1)
    const { html, text } = sent[0]
    const link = `https://e17.example.invalid/update-password?token_hash=synthetic_proof&type=recovery&context=lms&locale=id&flow=${flow}`
    assert.ok(html.includes(`href="${link.replaceAll('&', '&amp;')}"`))
    assert.ok(text.includes(`Buat Kata Sandi: ${link}`))
    assert.equal(html.split('>Buat Kata Sandi</a>').length, 2)
    assert.equal(html.split('A &amp; B').length, 2)
    assert.equal(html.split('>help@example.invalid</a>').length, 2)
    assert.equal(text.split('A & B').length, 2)
    assert.equal(text.split('help@example.invalid').length, 2)
  })
}

test('undangan Bootcamp punya identitas, satu tombol, teks biasa, dan tautan LMS recovery bertanda', async () => {
  const f = invitation()
  assert.equal(await f.run(), 'sent')
  assert.deepEqual(f.requests, [{ type: 'recovery', email: 'test@example.invalid' }])
  assert.deepEqual(f.states, ['sent'])
  assert.equal(f.messages.length, 1)
  const { subject, logSafe, text, html } = f.messages[0]
  assert.match(subject, /Bootcamp/)
  assert.equal(logSafe, true)
  assert.match(html, /E17 Course\s*\/\s*Bootcamp/)
  const links = [...html.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)]
  assert.equal(links.length, 1)
  assert.equal(links[0][2], 'Buat Kata Sandi')
  const url = new URL(links[0][1].replaceAll('&amp;', '&'))
  assert.equal(url.origin + url.pathname, 'https://e17.example.invalid/update-password')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    token_hash: 'synthetic_proof', type: 'recovery', context: 'lms', locale: 'id', flow: 'bootcamp',
  })
  assert.equal(url.searchParams.getAll('flow').length, 1)
  assert.equal(links[0][1], url.href.replaceAll('&', '&amp;'))
  for (const body of [html, text]) {
    assert.match(body, /Akun peserta Bootcamp Anda di E17 Course sudah dibuat/)
    assert.match(body, /sebelum masa berlakunya habis/)
    assert.doesNotMatch(body, /unused\.invalid|<(?:img|link|script)\b|url\(/i)
  }
  assert.ok(text.includes(url.href))
})

test('undangan gagal tertutup untuk konfigurasi/token tidak sah atau simulasi SMTP', async () => {
  for (const [options, generated, emailed] of [
    [{ origin: 'https://bad.example.invalid/path' }, 0, 0],
    [{ token: '" bad proof' }, 1, 0],
    [{ receipt: { success: true, simulated: true } }, 1, 1],
  ]) {
    const f = invitation(options)
    assert.equal(await f.run(), 'failed')
    assert.equal(f.requests.length, generated)
    assert.equal(f.messages.length, emailed)
    assert.deepEqual(f.states, ['failed'])
  }
})
