// Offline tests: SMTP fields removed from Admin Settings; resendActivationEmail uses the LMS recovery flow.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

require.extensions['.ts'] = function (module, filename) {
  const out = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  return module._compile(out.outputText, filename);
};

let adminOk = true, calls = [], recoveryResult, adminClientCalls = [], upserted = null;
const existingData = { institutionName: 'Old', officeName: 'Kantor', smtpHost: 'h', smtpPort: 25, smtpUser: 'u', smtpPassword: 'secret', customKey: 1 };

const mocks = {
  'server-only': {},
  '@/utils/supabase/server': { createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { data: existingData } }) }) }),
      upsert: async (row) => { upserted = row; return { error: null }; },
    }),
  }) },
  '@/utils/supabase/admin': { createAdminClient: () => ({ auth: { resetPasswordForEmail: async (...a) => { adminClientCalls.push(a); return { error: null }; } } }) },
  '@/utils/marketing-admin-auth': { verifyMarketingAdmin: async () => { calls.push('admin'); return adminOk ? { ok: true } : { ok: false, error: 'Akses ditolak' }; } },
  '@/lib/password-recovery.server': { requestPasswordRecovery: async (...a) => { calls.push(['recovery', ...a]); return recoveryResult; } },
  'next/cache': { revalidatePath() {} },
};
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (mocks[request]) { const k = 'mock:' + request; require.cache[k] = { id: k, filename: k, loaded: true, exports: mocks[request] }; return k; }
  if (request.startsWith('@/')) return origResolve.call(this, path.resolve(__dirname, '..', 'src', request.slice(2)), ...rest);
  return origResolve.call(this, request, ...rest);
};

const dir = '../src/app/(lms)/(dashboard)/admin/';
const students = require(dir + 'students/actions');
const settings = require(dir + 'settings/actions');
const reset = () => { adminOk = true; calls = []; adminClientCalls = []; upserted = null; recoveryResult = { status: 'request_accepted', success: true }; };

test('resendActivationEmail: admin check first, no recovery for non-admin', async () => {
  reset(); adminOk = false;
  const r = await students.resendActivationEmail('a@b.com');
  assert.equal(r.success, false);
  assert.deepEqual(calls, ['admin']);
});

test('resendActivationEmail: invalid email rejected before recovery', async () => {
  reset();
  assert.equal((await students.resendActivationEmail('')).success, false);
  assert.equal((await students.resendActivationEmail('not-an-email')).success, false);
  assert.deepEqual(calls, ['admin', 'admin']);
});

test('resendActivationEmail: uses LMS/id recovery, never raw resetPasswordForEmail', async () => {
  reset();
  const r = await students.resendActivationEmail('a@b.com');
  assert.deepEqual(calls[1], ['recovery', 'a@b.com', { context: 'lms', locale: 'id' }]);
  assert.equal(adminClientCalls.length, 0);
  assert.deepEqual(r, { success: true, message: 'Email atur kata sandi dikirim ke a@b.com (jika akun terdaftar).' });
});

test('resendActivationEmail: rate limit and other failures map without raw errors', async () => {
  reset(); recoveryResult = { status: 'rate_limited', success: false, error: 'RAW' };
  let r = await students.resendActivationEmail('a@b.com');
  assert.equal(r.success, false); assert.match(r.message, /tunggu/i); assert.doesNotMatch(r.message, /RAW/);
  recoveryResult = { status: 'request_unavailable', success: false, error: 'RAW' };
  r = await students.resendActivationEmail('a@b.com');
  assert.equal(r.success, false); assert.doesNotMatch(r.message, /RAW/);
});

test('updateSettings drops smtp* keys, keeps others', async () => {
  reset();
  const res = await settings.updateSettings({ institutionName: 'New', officeMapsUrl: '', smtpHost: 'x', smtpPassword: 'p' });
  assert.equal(res.success, true);
  const d = upserted.data;
  for (const k of ['smtpHost', 'smtpPort', 'smtpUser', 'smtpPassword']) assert.equal(k in d, false, k);
  assert.equal(d.institutionName, 'New'); assert.equal(d.officeName, 'Kantor'); assert.equal(d.customKey, 1);
});

test('settings page has no SMTP inputs', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/settings/page.tsx'), 'utf8');
  assert.doesNotMatch(src, /smtp/i);
  assert.match(src, /Vercel/);
});
