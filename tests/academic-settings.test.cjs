const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')
const root = 'src/app/(lms)/(dashboard)/'
const read = file => readFileSync(root + file, 'utf8')

function load(file, mocks) {
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022,
  }}).outputText
  const exports = {}
  new Function('exports', 'require', code)(exports, name => mocks[name])
  return exports
}

test('dashboard hanya meneruskan nilai akademik dan label zona batch baru', async () => {
  for (const [timezone, batchTimezone] of [['Asia/Jakarta', 'WIB'], ['Asia/Makassar', 'WITA'], ['Asia/Jayapura', 'WIT']]) {
    const layout = load(root + 'layout.tsx', {
      'react/jsx-runtime': { jsx: (_, props) => props },
      '@/lib/academic-settings-context': { AcademicSettingsContext: {} },
      '@/lib/session-schedule-window': load('src/lib/session-schedule-window.ts', {}),
      '@/lib/app-settings.server': { getAppSettings: async () => ({ timezone, lateGraceHours: 2, maxQuizRetries: 7, other: true }) },
    })
    const result = await layout.default({ children: null })
    assert.deepEqual(result.value, { batchTimezone, lateGraceHours: 2, maxQuizRetries: 7 })
  }
  assert.match(read('admin/batches/create/page.tsx'), /timezone: batchTimezone/)
})

test('kuis baru dan reset mengikuti pengaturan, BNSP mempertahankan aturan sendiri', () => {
  const mentor = read('mentor/batches/[batchId]/sessions/[sessionId]/page.tsx')
  assert.match(mentor, /maxRetries: maxQuizRetries/)
  assert.match(mentor, /setNewQuiz\(.*maxRetries: maxQuizRetries/)
  assert.match(mentor, /checked \? 3 : maxQuizRetries/)
  assert.doesNotMatch(read('siswa/quiz/bnsp-actions.ts'), /getAppSettings|maxQuizRetries/)
  assert.match(read('siswa/quiz/[quizId]/page.tsx'), /regularRes.maxRetries/)
})
