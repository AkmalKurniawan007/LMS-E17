/**
 * tests/marketing-otp-account.test.cjs
 * Pure probes for the marketing email-code helpers, the account package summary
 * and the verified sign-up lead recorder. Offline, no Supabase.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');

function loadTs(rel, mocks = {}) {
  const source = fs.readFileSync(path.resolve(ROOT, rel), 'utf8');
  const out = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const m = { exports: {} };
  const req = (id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === 'server-only') return {};
    if (id.startsWith('@/lib/')) return loadTs(`src/${id.slice(2)}.ts`, mocks);
    return require(id);
  };
  new Function('module', 'exports', 'require', out)(m, m.exports, req);
  return m.exports;
}

const otp = loadTs('src/lib/marketing-otp.ts');
const packages = loadTs('src/lib/account-packages.ts');
const lead = loadTs('src/lib/marketing-signup-lead.server.ts', {
  '@/utils/supabase/server': { createClient: async () => { throw new Error('default client must not be used in tests'); } },
});

test('marketing-otp: code format, error mapping and receipts', async (t) => {
  await t.test('normalizes pasted codes and accepts 6-10 digits only', () => {
    assert.equal(otp.normalizeOtpCode(' 123 456 '), '123456');
    assert.equal(otp.normalizeOtpCode('12-34-56-78-90-12'), '1234567890');
    assert.equal(otp.isOtpCodeFormat('123456'), true);
    assert.equal(otp.isOtpCodeFormat('12345'), false);
    assert.equal(otp.isOtpCodeFormat('12345a'), false);
    assert.equal(otp.isOtpCodeFormat(123456), false);
  });

  await t.test('new passwords need 8 to 128 characters', () => {
    assert.equal(otp.isValidNewPassword('1234567'), false);
    assert.equal(otp.isValidNewPassword('12345678'), true);
    assert.equal(otp.isValidNewPassword('x'.repeat(129)), false);
  });

  await t.test('maps Supabase Auth errors to translation keys without leaking messages', () => {
    const k = otp.resolveAuthEmailErrorKey;
    assert.equal(k({ code: 'otp_expired', message: 'Token has expired or is invalid', status: 403 }), 'otp_invalid');
    assert.equal(k({ code: 'over_email_send_rate_limit', status: 429 }), 'otp_rate_limit');
    assert.equal(k({ message: 'For security purposes, you can only request this after 42 seconds.' }), 'otp_rate_limit');
    assert.equal(k({ code: 'email_address_not_authorized' }), 'otp_not_authorized');
    assert.equal(k({ code: 'same_password' }), 'pw_same');
    assert.equal(k({ code: 'weak_password' }), 'pw_weak');
    assert.equal(k({ code: 'email_exists' }), 'email_taken');
    assert.equal(k({ code: 'reauthentication_needed' }), 'reauth_needed');
    assert.equal(k({ code: 'session_not_found' }), 'session_expired');
    assert.equal(k({ message: 'boom' }), 'generic');
    assert.equal(k(null), 'generic');
  });

  await t.test('recognizes unverified logins and obfuscated existing sign-ups', () => {
    assert.equal(otp.isEmailNotConfirmedError({ code: 'email_not_confirmed' }), true);
    assert.equal(otp.isEmailNotConfirmedError({ message: 'Email not confirmed' }), true);
    assert.equal(otp.isEmailNotConfirmedError({ code: 'invalid_credentials' }), false);
    assert.equal(otp.isObfuscatedExistingSignUp({ data: { user: { id: 'u', identities: [] }, session: null }, error: null }), true);
    assert.equal(otp.isObfuscatedExistingSignUp({ data: { user: { id: 'u', identities: [{}] }, session: null }, error: null }), false);
    assert.equal(otp.isObfuscatedExistingSignUp({ data: { user: { id: 'u' }, session: null }, error: null }), false);
  });

  await t.test('verifySignupOtp uses type email and requires a session for the returned user', async () => {
    let args = null;
    const session = { access_token: 'x', refresh_token: 'y', expires_in: 3600, token_type: 'bearer', user: { id: 'u1' } };
    const ok = { auth: { verifyOtp: async (a) => { args = a; return { error: null, data: { user: { id: 'u1' }, session } }; }, resend: async () => ({}) } };
    assert.deepEqual(await otp.verifySignupOtp(ok, ' a@b.co ', '12 34 56'), { ok: true, userId: 'u1' });
    assert.deepEqual(args, { email: 'a@b.co', token: '123456', type: 'email' });

    const mismatch = { auth: { verifyOtp: async () => ({ error: null, data: { user: { id: 'u1' }, session: { ...session, user: { id: 'u2' } } } }), resend: async () => ({}) } };
    assert.equal((await otp.verifySignupOtp(mismatch, 'a@b.co', '123456')).ok, false);

    const noSession = { auth: { verifyOtp: async () => ({ error: null, data: { user: { id: 'u1' }, session: null } }), resend: async () => ({}) } };
    assert.equal((await otp.verifySignupOtp(noSession, 'a@b.co', '123456')).ok, false);

    let called = false;
    const never = { auth: { verifyOtp: async () => { called = true; return {}; }, resend: async () => ({}) } };
    assert.deepEqual(await otp.verifySignupOtp(never, 'a@b.co', '12'), { ok: false, error: 'otp_invalid' });
    assert.equal(called, false, 'Malformed codes never reach Supabase');
  });

  await t.test('signup rejects incomplete verification and resend receipts', async () => {
    const user = { id: 'u1' };
    const session = { access_token: 'x', refresh_token: 'y', expires_in: 3600, token_type: 'bearer', user };
    for (const receipt of [
      { data: { user, session } },
      { error: null, data: { user, session: { access_token: 'x' } } },
    ]) {
      const client = { auth: { verifyOtp: async () => receipt, resend: async () => ({}) } };
      assert.deepEqual(await otp.verifySignupOtp(client, 'a@b.co', '123456'), { ok: false, error: 'generic' });
      assert.equal(await otp.resendSignupOtp(client, 'a@b.co'), 'generic');
    }
  });

  await t.test('verifyRecoveryOtp uses type recovery; resend uses type signup', async () => {
    let verifyArgs = null;
    let resendArgs = null;
    const client = {
      auth: {
        verifyOtp: async (a) => { verifyArgs = a; return { error: null, data: { user: { id: 'u1' }, session: { access_token: 'x' } } }; },
        resend: async (a) => { resendArgs = a; return { error: { code: 'over_email_send_rate_limit', status: 429 } }; },
      },
    };
    assert.equal((await otp.verifyRecoveryOtp(client, 'a@b.co', '987654')).ok, true);
    assert.equal(verifyArgs.type, 'recovery');
    assert.equal(await otp.resendSignupOtp(client, 'a@b.co', 'https://x.test/auth/callback'), 'otp_rate_limit');
    assert.deepEqual(resendArgs, { type: 'signup', email: 'a@b.co', options: { emailRedirectTo: 'https://x.test/auth/callback' } });
  });

  await t.test('updateSessionPassword validates length and the updated user id', async () => {
    let calls = 0;
    const client = (res) => ({ auth: { updateUser: async () => { calls++; return res; } } });
    assert.equal(await otp.updateSessionPassword(client({}), 'short'), 'pw_weak');
    assert.equal(calls, 0);
    assert.equal(await otp.updateSessionPassword(client({ error: null, data: { user: { id: 'u1' } } }), 'longenough1', 'u1'), null);
    assert.equal(await otp.updateSessionPassword(client({ error: null, data: { user: { id: 'u2' } } }), 'longenough1', 'u1'), 'generic');
    assert.equal(await otp.updateSessionPassword(client({ error: { code: 'same_password' }, data: { user: null } }), 'longenough1'), 'pw_same');
  });
});

test('account-packages: summary agrees with Kelas Saya projection', async (t) => {
  const programs = [
    { id: 'p-web', name: 'Web Dev', lms_program_id: 'lms-web' },
    { id: 'p-data', name: 'Data', lms_program_id: 'lms-data' },
    { id: 'p-ui', name: 'UI/UX', lms_program_id: null },
  ];

  await t.test('maps manual and Midtrans orders, expiry, class placement and ordering', () => {
    const items = packages.summarizeAccountPackages({
      orders: [
        { id: 'o1', program_id: 'p-web', program_name: 'Web Dev', tier_type: 'expert', status: 'paid', created_at: '2026-11-01T00:00:00Z', canonical: false },
        { id: 'o2', program_id: 'p-data', program_name: 'Data', tier_type: 'complete', status: 'confirmed', created_at: '2026-11-02T00:00:00Z', canonical: false },
        { id: 'o3', program_id: 'p-ui', program_name: 'UI/UX', tier_type: 'junior', status: 'pending', created_at: '2026-11-03T00:00:00Z', canonical: false },
        { id: 'o4', program_id: 'p-ui', program_name: 'UI/UX', tier_type: 'junior', status: 'cancelled', created_at: '2026-11-04T00:00:00Z', canonical: false },
        { id: 'o5', program_id: 'p-web', program_name: 'Web Dev', tier_type: 'complete', status: 'pending', created_at: '2026-11-05T00:00:00Z', canonical: true, canonicalPayment: { paymentState: 'received', materialState: 'unavailable' } },
        { id: 'o6', program_id: 'p-web', program_name: 'Web Dev', tier_type: 'complete', status: 'pending', created_at: '2026-11-06T00:00:00Z', canonical: true },
      ],
      videos: [{ program_id: 'p-web', tier: 'expert', granted_at: '2026-11-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' }],
      enrollments: [{ tier: 'expert', batch_id: 'b1', batches: { id: 'b1', name: 'Batch 7', program_id: 'lms-web' } }],
      programs,
      grants: [],
    });
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    assert.equal(byId.o1.status, 'active');
    assert.equal(byId.o1.expiresAt, '2027-01-01T00:00:00Z');
    assert.equal(byId.o1.className, 'Batch 7');
    assert.equal(byId.o1.awaitingClass, false);
    assert.equal(byId.o2.status, 'active');
    assert.equal(byId.o2.awaitingClass, true, 'Paid complete package without a class waits for admin placement');
    assert.equal(byId.o3.status, 'pending');
    assert.equal(byId.o3.expiresAt, null, 'Pending orders never show access dates');
    assert.equal(byId.o4.status, 'cancelled');
    assert.equal(byId.o5.status, 'processing');
    assert.equal(byId.o6.status, 'unknown', 'Unverifiable Midtrans order is never shown as active');
    assert.deepEqual(items.map((i) => i.status), ['active', 'active', 'processing', 'pending', 'unknown', 'cancelled']);
  });

  await t.test('adds admin-granted video access without an order and tolerates malformed input', () => {
    const items = packages.summarizeAccountPackages({
      orders: [null, { id: 7 }],
      videos: [{ program_id: 'p-ui', tier: 'junior', granted_at: '2026-10-01T00:00:00Z', expires_at: null }],
      enrollments: [],
      programs,
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'va-p-ui');
    assert.equal(items[0].programName, 'UI/UX');
    assert.equal(items[0].status, 'active');
    assert.deepEqual(packages.summarizeAccountPackages(null), []);
  });
});

test('marketing-signup-lead: records only verified, new accounts', async (t) => {
  const NOW = Date.parse('2026-11-26T10:00:00Z');
  function client(user, insertResult = { error: null }) {
    const inserts = [];
    return {
      inserts,
      auth: { getUser: async () => ({ data: { user }, error: null }) },
      from: (table) => ({ insert: async (row) => { inserts.push({ table, row }); return insertResult; } }),
    };
  }
  const baseUser = { id: 'u1', email: 'Ani@Example.com', email_confirmed_at: '2026-11-26T09:59:00Z', created_at: '2026-11-26T09:58:00Z', user_metadata: { full_name: '  Ani <b>Tester</b>  ' } };

  await t.test('inserts a web_register lead with a clean name and lowercase email', async () => {
    const c = client(baseUser);
    assert.deepEqual(await lead.recordVerifiedSignupLead(c, NOW), { ok: true, recorded: true });
    assert.deepEqual(c.inserts, [{ table: 'marketing_leads', row: { full_name: 'Ani bTester/b', email: 'ani@example.com', source: 'web_register' } }]);
  });

  await t.test('skips unverified emails, old accounts and treats duplicates as success', async () => {
    const unverified = client({ ...baseUser, email_confirmed_at: null });
    assert.deepEqual(await lead.recordVerifiedSignupLead(unverified, NOW), { ok: false });
    assert.equal(unverified.inserts.length, 0);

    const old = client({ ...baseUser, created_at: '2026-10-01T00:00:00Z' });
    assert.deepEqual(await lead.recordVerifiedSignupLead(old, NOW), { ok: true, recorded: false });
    assert.equal(old.inserts.length, 0);

    const dup = client(baseUser, { error: { code: '23505' } });
    assert.deepEqual(await lead.recordVerifiedSignupLead(dup, NOW), { ok: true, recorded: false });

    const broken = { auth: { getUser: async () => { throw new Error('network'); } }, from: () => ({}) };
    assert.deepEqual(await lead.recordVerifiedSignupLead(broken, NOW), { ok: false });
  });
});
