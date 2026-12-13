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
const existingData = { sessionTimeoutMinutes: 60, gracePeriodHours: 24, primaryColor: '#ffffff', maxActiveDevices: 2, defaultCertificateUrl: 'stored', requirePortfolioValidation: true, institutionName: 'Old', officeName: 'Kantor', smtpHost: 'h', smtpPort: 25, smtpUser: 'u', smtpPassword: 'secret', customKey: 1 };

let version, readFailure, race, missing, reads;
const mocks = {
  'server-only': {},
  '@/utils/supabase/server': { createClient: async () => ({
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => {
        reads++;
        return readFailure ? { error: {} } : { data: { data: existingData, updated_at: version } };
      } }) }),
      update: row => {
        const filters = {};
        const q = {
          eq(key, value) { assert.notEqual(value, null); filters[key] = value; return q; },
          is(key, value) { assert.equal(value, null); filters[key] = value; return q; },
          select: () => q,
          maybeSingle() {
            if (race) version = '2026-12-11T00:00:00Z';
            if (missing || filters.id !== 1 || filters.updated_at !== version) return { data: null };
            upserted = row; version = row.updated_at;
            return { data: { id: 1, updated_at: version } };
          },
        };
        return q;
      },
    }),
  }) },
  '@/utils/supabase/admin': { createAdminClient: () => ({ auth: { resetPasswordForEmail: async (...a) => { adminClientCalls.push(a); return { error: null }; } } }) },
  '@/utils/marketing-admin-auth': { verifyMarketingAdmin: async () => { calls.push('admin'); return adminOk ? { ok: true } : { ok: false, error: 'Akses ditolak' }; } },
  '@/lib/password-recovery.server': { requestPasswordRecovery: async (...a) => { calls.push(['recovery', ...a]); return recoveryResult; } },
  'next/cache': { revalidatePath() {}, unstable_cache: fn => fn, revalidateTag: tag => calls.push(tag) },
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
const reset = () => { reads = 0; readFailure = race = missing = false; version = null; adminOk = true; calls = []; adminClientCalls = []; upserted = null; recoveryResult = { status: 'request_accepted', success: true }; };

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
  const res = await settings.updateSettings({ institutionName: 'New', officeMapsUrl: '', smtpHost: 'x', smtpPassword: 'p' }, null);
  assert.equal(res.success, true);
  const d = upserted.data;
  for (const k of ['smtpHost', 'smtpPort', 'smtpUser', 'smtpPassword']) assert.equal(k in d, false, k);
  assert.equal(d.institutionName, 'New'); assert.equal(d.officeName, 'Kantor'); assert.equal(d.customKey, 1);
});

test('settings require admin and invalidate only after a valid save; hidden fields are not writable', async () => {
  reset(); adminOk = false;
  assert.equal((await settings.updateSettings({ maintenanceMode: true })).success, false);
  assert.deepEqual(calls, ['admin']); assert.equal(upserted, null);
  reset();
  const input = { maintenanceMode: true, idleTimeoutMinutes: 15, lateGraceHours: 168, accentColor: '#ABCDEF',
    defaultCertificateUrl: 'changed', requirePortfolioValidation: false, customKey: 2, maxActiveDevices: 1 };
  assert.equal((await settings.updateSettings(input, null)).success, true);
  assert.deepEqual(calls, ['admin', 'app-settings']);
  const d = upserted.data;
  for (const k of ['maxActiveDevices', 'gracePeriodHours', 'sessionTimeoutMinutes', 'primaryColor']) assert.ok(!(k in d));
  assert.equal(d.requirePortfolioValidation, true); assert.equal(d.defaultCertificateUrl, 'stored'); assert.equal(d.customKey, 1);
  assert.equal(d.accentColor, '#abcdef'); assert.equal(d.idleTimeoutMinutes, 15); assert.equal(d.lateGraceHours, 168);
});

test('invalid settings never write or invalidate', async () => {
  reset();
  for (const patch of [{ maintenanceMode: 'true' }, { idleTimeoutMinutes: 14 }, { idleTimeoutMinutes: 10081 },
    { lateGraceHours: -1 }, { lateGraceHours: 169 }, { accentColor: '#fff' }, { logoUrl: 'http://bad.test' },
    { contactEmail: 'bad' }, { timezone: 'UTC' }, { institutionName: ' ' }, { maxQuizRetries: 21 },
    { weightProject: 49 }, { passingGrade: 101 }, { minAttendance: 1.5 }, { officeName: 7 }]) {
    assert.equal((await settings.updateSettings(patch, null)).success, false, JSON.stringify(patch));
  }
  assert.equal(upserted, null); assert.ok(!calls.includes('app-settings'));
});

test('read fails closed for non-admin and DB failure; recovery returns only form values and version', async () => {
  reset(); adminOk = false;
  assert.equal(await settings.getSettings(), null); assert.equal(reads, 0);
  adminOk = true; readFailure = true;
  assert.equal(await settings.getSettings(), null);
  readFailure = false;
  const loaded = await settings.getSettings();
  assert.equal(loaded.version, null); assert.equal(loaded.settings.institutionName, 'Old');
  assert.doesNotMatch(JSON.stringify(loaded), /smtpPassword|customKey|requirePortfolioValidation/);
  const page = fs.readFileSync(path.join(__dirname, dir, 'settings/page.tsx'), 'utf8');
  assert.match(page, /disabled=\{[^}]*version === undefined/);
  assert.match(page, /role="alert"[^>]*>[^<]*muat ulang/i);
});

test('conditional singleton update: repeat save gets a new version, stale tab cannot overwrite', async () => {
  reset();
  const first = await settings.updateSettings({ maintenanceMode: true }, null);
  assert.ok(first.version); assert.equal(first.version, version);
  const next = await settings.updateSettings({ maintenanceMode: true }, first.version);
  assert.equal(next.version, version); assert.notEqual(next.version, first.version);
  calls = []; upserted = null;
  const stale = await settings.updateSettings({ maintenanceMode: false }, first.version);
  assert.match(stale.error, /muat ulang/i); assert.equal(upserted, null); assert.deepEqual(calls, ['admin']);
});

test('CAS race or zero rows never writes or invalidates', async () => {
  for (const conflict of [false, true]) {
    reset(); race = conflict; missing = !conflict;
    const result = await settings.updateSettings({ maintenanceMode: false }, null);
    assert.match(result.error, /muat ulang/i); assert.equal(upserted, null); assert.deepEqual(calls, ['admin']);
  }
});

test('settings page has no SMTP inputs', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/settings/page.tsx'), 'utf8');
  assert.doesNotMatch(src, /smtp/i);
  assert.match(src, /Vercel/);
});
