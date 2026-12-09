const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const source = fs.readFileSync(path.join(__dirname, '../src/lib/email-service.ts'), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
} })

function fixture(configured) {
  const logs = []
  const payload = {
    to: 'private-address@example.invalid', subject: 'synthetic subject',
    text: 'secret-token/body', html: '<p>secret-token/body</p>',
  }
  const transport = { sendMail: async (data) => {
    assert.equal(data.text, payload.text)
    throw new Error(`rejected ${data.to} ${data.text}`)
  } }
  const fakeRequire = (key) => {
    assert.equal(key, 'nodemailer')
    return { createTransport: () => transport }
  }
  const env = configured ? { SMTP_HOST: 'smtp.example.invalid', SMTP_USER: 'fixture', SMTP_PASS: 'fixture' } : {}
  const mod = { exports: {} }
  const capture = (...args) => logs.push(args.map(String).join(' '))
  new Function('require', 'exports', 'process', 'console', outputText)(fakeRequire, mod.exports, { env }, { log: capture, error: capture })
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
