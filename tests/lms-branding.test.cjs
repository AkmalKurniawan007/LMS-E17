const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const read = path => readFileSync(`src/${path}`, 'utf8')

function load(file, mocks = {}, env = {}) {
  const { outputText } = ts.transpileModule(read(`lib/${file}.ts`), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  })
  const exports = {}
  new Function('require', 'exports', 'process', outputText)(name => {
    assert.ok(Object.hasOwn(mocks, name), name)
    return mocks[name]
  }, exports, { env })
  return exports
}

const settings = { institutionName: 'A & "B"\r\n<C>', contactEmail: "a&b'c@example.invalid" }
const server = { getAppSettings: async () => settings }

test('SMTP keeps the configured address, never parses the institution as an address or header', async () => {
  for (const EMAIL_FROM of ['sender@example.invalid', '"Old Name" <sender@example.invalid>']) {
    let sent
    const service = load('email-service', {
      '@/lib/app-settings.server': server,
      nodemailer: { createTransport: () => ({ sendMail: async mail => { sent = mail; return {} } }) },
    }, { SMTP_HOST: 'fixture', SMTP_USER: 'fixture', SMTP_PASS: 'fixture', EMAIL_FROM })
    await service.sendEmail({ to: 'test@example.invalid', subject: 'Test', html: 'unchanged' })
    assert.deepEqual(sent.from, { name: 'A & BC', address: 'sender@example.invalid' })
    assert.ok(sent.html.startsWith('unchanged'))
    assert.ok(sent.html.includes('A &amp; &quot;B&quot;\r\n&lt;C&gt;'))
  }
})

test('SMTP reminder: one escaped footer inside body, dashboard CTA intact, no extra text part', async () => {
  let sent
  const service = load('email-service', {
    '@/lib/app-settings.server': server,
    nodemailer: { createTransport: () => ({ sendMail: async mail => { sent = mail; return {} } }) },
  }, { SMTP_HOST: 'fixture', SMTP_USER: 'fixture', SMTP_PASS: 'fixture' })
  const html = service.generateClassReminderEmailHtml({ recipientName: 'A', sessionType: 'offline',
    dashboardUrl: 'https://lms.example.invalid/siswa', sessionTitle: 'T', programName: 'P', batchName: 'B', dateFormatted: 'D', timeFormatted: 'H' })
  await service.sendEmail({ to: 'test@example.invalid', subject: 'Test', html })
  assert.equal(sent.text, undefined)
  assert.ok(sent.html.includes('href="https://lms.example.invalid/siswa" target="_blank" class="btn-secondary">Buka Dashboard LMS</a>'))
  assert.equal(sent.html.split('A &amp; &quot;B&quot;\r\n&lt;C&gt;').length, 2)
  assert.equal(sent.html.split('>a&amp;b&#39;c@example.invalid</a>').length, 2)
  assert.ok(sent.html.includes('href="mailto:a%26b&#39;c@example.invalid"'))
  assert.ok(sent.html.indexOf('mailto:') < sent.html.indexOf('</body>'))
  assert.ok(!html.includes('mailto:'))
})

test('logo accepts HTTPS only and each screen has a bundled fallback and no referrer', () => {
  const { parseAppSettings } = load('app-settings')
  const logoUrl = 'https://images.example.invalid/logo.png'
  assert.equal(parseAppSettings({ logoUrl }).logoUrl, logoUrl)
  for (const bad of ['', 'http://invalid', 'javascript:alert(1)']) assert.equal(parseAppSettings({ logoUrl: bad }).logoUrl, '')
  for (const [path, logo] of [['app/(auth)/layout.tsx', 'square'], ['components/layout/sidebar.tsx', 'wide']]) {
    const source = read(path)
    assert.ok(source.includes(`logoUrl || "/assets/logo-${logo}.png"`))
    assert.match(source, /alt=\{institutionName\}/)
    assert.match(source, /referrerPolicy="no-referrer"/)
  }
})

test('LMS accent chooses WCAG foreground, invalid or empty color leaves brand unchanged', () => {
  const { parseAppSettings, lmsAccentStyle } = load('app-settings')
  for (const accentColor of ['', 'red', '#fff']) assert.equal(lmsAccentStyle(parseAppSettings({ accentColor }).accentColor), undefined)
  for (const [color, text] of [['#ffffff', '#000'], ['#757575', '#fff'], ['#767676', '#000'], ['#000000', '#fff']]) {
    assert.deepEqual(lmsAccentStyle(color), { '--color-e17-primary': color, '--lms-on-accent': text })
  }
  const css = read('app/globals.css')
  assert.match(css, /\.bg-e17-primary[^{]*\{[^}]*color: var\(--lms-on-accent\)/)
})
