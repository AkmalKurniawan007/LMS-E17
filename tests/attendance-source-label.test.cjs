const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')

test('mentor attendance list shows a readable source, not the raw code', () => {
  const s = readFileSync('src/app/(lms)/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx', 'utf8')
  assert.doesNotMatch(s, /Via: \{att\.source\}/)
  assert.match(s, /roll_call_online: 'Klik absen siswa'/)
  assert.match(s, /manual_override: 'Diubah mentor'/)
})
