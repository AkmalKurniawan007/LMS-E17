// Offline execution of the actual tier Server Action and shared validation helper.
// RPC is mocked: these tests DO NOT prove PostgreSQL locking/audit atomicity or JWT/RLS.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const ENROLLMENT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BATCH = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
let state;
function load(relative, resolve) {
  const filename = path.resolve(__dirname, '..', relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  assert.equal((compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.require = resolve;
  mod._compile(compiled.outputText, filename);
  return mod.exports;
}
const tierHelpers = load('src/lib/access-tier.ts', name => { throw new Error(`Unexpected dependency ${name}`); });
const client = { rpc: async (name, args) => {
  state.calls.push({ name, args });
  return { data: state.response, error: state.error };
} };
const action = load('src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts', name => {
  if (name === '@/utils/supabase/server') return { createClient: async () => client };
  if (name === '@/utils/marketing-admin-auth') return { verifyMarketingAdmin: async candidate => { assert.equal(candidate, client); return state.auth; } };
  if (name === '@/lib/access-tier') return tierHelpers;
  if (name === 'next/cache') return { revalidatePath: p => state.paths.push(p) };
  throw new Error(`Unexpected dependency ${name}; no elevated client/network/secrets permitted`);
}).updateStudentTier;
beforeEach(() => {
  state = { auth: { ok: true, user: { id: 'verified-admin' } }, calls: [], paths: [], error: null,
    response: { enrollment_id: ENROLLMENT, batch_id: BATCH, old_tier: null, new_tier: 'bootcamp', changed: true } };
});
test('shared enrollment helper accepts only three exact tiers, never a default', () => {
  assert.deepEqual([...tierHelpers.ENROLLMENT_TIERS], ['expert', 'complete', 'bootcamp']);
  for (const value of tierHelpers.ENROLLMENT_TIERS) assert.equal(tierHelpers.isEnrollmentTier(value), true);
  for (const value of [undefined, null, '', 'junior', 'Expert', 'expert ', {}, ['bootcamp']]) assert.equal(tierHelpers.isEnrollmentTier(value), false);
});
for (const actor of ['anonymous', 'mentor', 'buyer', 'student', 'role-query-error']) {
  test(`denies ${actor} without an RPC or cache invalidation`, async () => {
    state.auth = { ok: false, error: 'Access denied' };
    assert.equal((await action(ENROLLMENT, 'bootcamp')).success, false);
    assert.deepEqual(state.calls, []);
    assert.deepEqual(state.paths, []);
  });
}
for (const [id, tier] of [[null, 'expert'], ['not-a-uuid', 'expert'], [ENROLLMENT, 'junior'], [ENROLLMENT, null], [ENROLLMENT, '']]) {
  test(`rejects invalid id/tier ${String(id)}/${String(tier)} before RPC`, async () => {
    assert.equal((await action(id, tier)).success, false);
    assert.deepEqual(state.calls, []);
  });
}
test('NULL -> bootcamp is a real assignment, not a legacy no-op', async () => {
  const result = await action(ENROLLMENT.toUpperCase(), 'bootcamp');
  assert.equal(result.success, true);
  assert.equal(result.oldTier, null);
  assert.equal(result.newTier, 'bootcamp');
  assert.deepEqual(state.calls, [{ name: 'set_enrollment_tier', args: { p_enrollment_id: ENROLLMENT, p_tier: 'bootcamp' } }]);
  assert.deepEqual(state.paths, [`/admin/batches/${BATCH}`, '/admin/batches']);
});
test('same verified tier preserves no-op result from RPC', async () => {
  state.response.old_tier = 'bootcamp'; state.response.changed = false;
  const result = await action(ENROLLMENT, 'bootcamp');
  assert.equal(result.success, true);
  assert.match(result.message, /tidak ada perubahan/);
});
test('propagates a failed RPC without cache update or automatic retry', async () => {
  state.error = { message: 'Audit write failed' };
  state.response = null;
  const result = await action(ENROLLMENT, 'bootcamp');
  assert.equal(result.success, false);
  assert.match(result.error, /Audit write failed/);
  assert.equal(state.calls.length, 1);
  assert.deepEqual(state.paths, []);
});
for (const [label, response] of [
  ['null', null],
  ['missing fields', {}],
  ['wrong enrollment', { enrollment_id: BATCH, old_tier: null, new_tier: 'bootcamp', changed: true }],
  ['NULL falsely reported as unchanged', { enrollment_id: ENROLLMENT, old_tier: null, new_tier: 'bootcamp', changed: false }],
  ['invalid previous tier', { enrollment_id: ENROLLMENT, old_tier: 'admin', new_tier: 'bootcamp', changed: true }],
]) {
  test(`rejects malformed RPC receipt: ${label}, without retrying a potentially committed write`, async () => {
    state.response = response;
    const result = await action(ENROLLMENT, 'bootcamp');
    assert.equal(result.success, false);
    assert.equal(state.calls.length, 1);
    assert.deepEqual(state.paths, []);
  });
}
