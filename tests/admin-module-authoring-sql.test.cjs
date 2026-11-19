'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const cp = require('node:child_process')
const dir='supabase/drafts/admin-module-authoring-security/'
test('atomic dedicated SQL APIs exist without privilege widening',()=>{
  assert.ok(fs.existsSync(dir+'01_apply.sql'), 'dedicated admin RPC patch is missing')
  const sql=fs.readFileSync(dir+'01_apply.sql','utf8')
  assert.match(sql,/BEGIN;/); assert.match(sql,/COMMIT;/)
  assert.equal((sql.match(/CREATE OR REPLACE FUNCTION public\.admin_/g)||[]).length,5)
  assert.equal((sql.match(/SECURITY DEFINER/g)||[]).length,5)
  assert.equal((sql.match(/IF auth\.uid\(\) IS NULL OR public\.app_is_admin\(\) IS DISTINCT FROM true/g)||[]).length,5)
  assert.doesNotMatch(sql,/GRANT\s+(?:ALL|INSERT|UPDATE|DELETE).*ON\s+(?:TABLE\s+)?public\.course_/i)
  assert.doesNotMatch(sql,/DISABLE (?:ROW LEVEL SECURITY|TRIGGER)/i)
})
test('local PostgreSQL effective-role regression (explicit opt-in only)',{skip:process.env.RUN_ADMIN_MODULE_LOCAL_PG!=='1'},()=>{
  const r=cp.spawnSync('bash',[dir+'run-local.sh','--local-dummy-only'],{encoding:'utf8',timeout:120000})
  assert.equal(r.status,0, r.stdout+'\n'+r.stderr)
  assert.match(r.stdout,/ADMIN_MODULE_REGRESSION_OK/)
})
