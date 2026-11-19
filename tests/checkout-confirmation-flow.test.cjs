/**
 * tests/checkout-confirmation-flow.test.cjs
 * Comprehensive Offline Closed VM Regression Tests for Marketing Order Confirmation Flow (M1)
 *
 * Runs using Node.js built-in `node:test` and `node:assert/strict`.
 * Executes touched production TypeScript modules inside an isolated Node.js vm context.
 * Strict module resolution allowlist with ZERO network, ZERO app FS fallback, and ZERO credentials.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const ROOT = process.cwd();
const ACTION_PATH = 'src/app/(lms)/(dashboard)/admin/marketing/actions.ts';
const ALLOWED_MODULES = [
  ACTION_PATH,
  'src/lib/access-tier.ts',
  'src/lib/sensitive-read-auth.server.ts',
  'src/lib/checkout-confirmation.ts',
  'src/utils/marketing-admin-auth.ts'
];

// Fixture UUIDs
const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const BUYER_ID = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const ORDER_ID = '11111111-1111-4111-a111-111111111111';
const BATCH_ID = '22222222-2222-4222-a222-222222222222';
const ENROLL_ID = '33333333-3333-4333-a333-333333333333';
const VIDEO_ID = '44444444-4444-4444-a444-444444444444';
const LMS_PROGRAM_ID = '55555555-5555-4555-a555-555555555555';
const PROGRAM_ID = 'prog-web-dev';

// Closed VM module loader with strict allowlist
function createVmLoader(mocks, extraGlobals = {}, sourceOverrides = {}) {
  const cache = {};
  function load(file, suffix = '') {
    assert.ok(ALLOWED_MODULES.includes(file), `Forbidden application module import: ${file}`);
    if (cache[file]) return cache[file];

    let source = sourceOverrides[file] !== undefined
      ? sourceOverrides[file]
      : fs.readFileSync(path.join(ROOT, file), 'utf8');
    source += suffix;

    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
      }
    }).outputText;

    const module = { exports: {} };
    cache[file] = module.exports;

    const req = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      const aliasMap = {
        '@/lib/access-tier': 'src/lib/access-tier.ts',
        '@/lib/checkout-confirmation': 'src/lib/checkout-confirmation.ts',
        '@/lib/sensitive-read-auth.server': 'src/lib/sensitive-read-auth.server.ts',
        '@/utils/marketing-admin-auth': 'src/utils/marketing-admin-auth.ts',
      };
      if (Object.hasOwn(aliasMap, name)) {
        return load(aliasMap[name]);
      }
      throw new Error(`STRICT POLICY VIOLATION: Blocked import '${name}'`);
    };

    vm.runInNewContext(
      output,
      {
        module,
        exports: module.exports,
        require: req,
        console: { error() {}, warn() {}, log() {} },
        Date,
        ...extraGlobals,
      },
      { filename: file, timeout: 3000 }
    );

    cache[file] = module.exports;
    return module.exports;
  }
  return load;
}

// In-memory test environment builder with strict client-specific table & write allowlists
function createTestContext(opts = {}) {
  const tier = opts.tier || 'junior';
  const trace = [];
  let rpcCalled = false;

  let sessionUser = opts.anon ? null : (opts.callerUser || { id: ADMIN_ID, email: 'admin@test.com' });
  const usersTable = {
    [ADMIN_ID]: { id: ADMIN_ID, role: 'admin' },
    [BUYER_ID]: { id: BUYER_ID, role: opts.buyerRole !== undefined ? opts.buyerRole : 'siswa' },
  };
  if (opts.callerRole && sessionUser) {
    usersTable[sessionUser.id] = { id: sessionUser.id, role: opts.callerRole };
  }

  const preOrder = {
    id: ORDER_ID,
    user_id: BUYER_ID,
    program_id: PROGRAM_ID,
    tier_type: tier,
    status: opts.orderStatus || 'pending',
    payment_proof_url: opts.proofUrl !== undefined ? opts.proofUrl : 'proofs/proof.jpg',
  };

  const postOrder = {
    ...preOrder,
    status: 'confirmed',
    access_granted: true,
    confirmed_by: ADMIN_ID,
    ...opts.postOrderOverride,
  };

  const postVideo = {
    id: VIDEO_ID,
    user_id: BUYER_ID,
    program_id: PROGRAM_ID,
    order_id: ORDER_ID,
    tier: tier === 'junior' ? 'junior' : 'expert',
    is_active: true,
    expires_at: opts.expiryIso !== undefined ? opts.expiryIso : null,
    ...opts.postVideoOverride,
  };

  const postEnrollment = {
    id: ENROLL_ID,
    user_id: BUYER_ID,
    batch_id: BATCH_ID,
    status: 'aktif',
    tier: tier,
    enrollment_source: 'marketing',
    checkout_order_id: ORDER_ID,
    ...opts.postEnrollmentOverride,
  };

  const ordersTable = { [ORDER_ID]: preOrder };
  let adminClientCalls = 0;
  const adminClientUpdates = [];

  function handleQuery(table, clientType, q) {
    trace.push({ table, clientType, rpcCalled, ...q });

    // Client-specific write policy: Session client is strictly read-only!
    if (clientType === 'session' && q.update) {
      throw new Error('SECURITY VIOLATION: Session client is strictly forbidden from executing writes');
    }

    // Admin client table policy: Admin client is only allowed to update checkout_orders status to paid!
    if (clientType === 'admin') {
      assert.strictEqual(table, 'checkout_orders', `Admin client accessed unallowed table: ${table}`);
      assert.ok(q.update, 'Admin client only allowed for status updates');
    }

    if (q.update) {
      if (opts.beforeAdminUpdate) {
        opts.beforeAdminUpdate(ordersTable);
      }
      adminClientCalls++;
      adminClientUpdates.push({ table, update: q.update, filters: [...q.filters] });

      if (opts.adminUpdateThrows) throw opts.adminUpdateThrows;
      if (opts.adminUpdateReceipt !== undefined) return opts.adminUpdateReceipt;

      const target = ordersTable[ORDER_ID];
      const match = q.filters.every(([col, val]) => target[col] === val);
      if (!match) {
        return { data: null, error: null }; // 0 rows updated
      }
      Object.assign(target, q.update);
      return { data: { id: ORDER_ID, status: target.status, user_id: target.user_id }, error: null };
    }

    if (table === 'users') {
      const idFilter = q.filters.find(([k]) => k === 'id');
      const row = idFilter ? usersTable[idFilter[1]] : null;
      return { data: row || null, error: null };
    }

    if (table === 'marketing_programs') {
      if (opts.mktProgError) return { data: null, error: opts.mktProgError };
      return { data: { id: PROGRAM_ID, lms_program_id: opts.mktLmsId !== undefined ? opts.mktLmsId : LMS_PROGRAM_ID }, error: null };
    }

    if (table === 'batches') {
      if (opts.batchError) return { data: null, error: opts.batchError };
      return { data: { id: BATCH_ID, program_id: opts.wrongBatch ? '99999999-9999-4999-a999-999999999999' : LMS_PROGRAM_ID }, error: null };
    }

    if (table === 'checkout_orders') {
      const row = rpcCalled ? postOrder : ordersTable[ORDER_ID];
      return { data: row || null, error: opts.orderReadError || null };
    }

    if (table === 'video_access') {
      if (opts.videoReadError) return { data: null, error: opts.videoReadError };
      const row = rpcCalled ? postVideo : (opts.priorVideo || null);
      return { data: row || null, error: null };
    }

    if (table === 'enrollments') {
      if (opts.enrollReadError) return { data: null, error: opts.enrollReadError };
      const row = rpcCalled ? postEnrollment : (opts.priorEnrollment || null);
      return { data: row || null, error: null };
    }

    throw new Error(`Unexpected query table: ${table}`);
  }

  function createChain(table, clientType) {
    const q = { filters: [], update: null };
    const chain = {
      select(x) { q.select = x; return chain; },
      eq(k, v) { q.filters.push([k, v]); return chain; },
      is(k, v) { q.filters.push([k, v]); return chain; },
      update(x) { q.update = x; return chain; },
      async maybeSingle() { return handleQuery(table, clientType, q); },
      async single() { return handleQuery(table, clientType, q); },
      then(a, b) { return chain.maybeSingle().then(a, b); },
    };
    return chain;
  }

  const sessionClient = {
    auth: {
      getUser: async () => ({
        data: { user: sessionUser },
        error: opts.authError || null,
      }),
    },
    from: (t) => createChain(t, 'session'),
    rpc: async (name, args) => {
      rpcCalled = true;
      trace.push({ rpc: name, args });
      // Simulate RPC database update on checkout_orders
      ordersTable[ORDER_ID] = {
        ...ordersTable[ORDER_ID],
        status: 'confirmed',
        access_granted: true,
        confirmed_by: ADMIN_ID,
      };
      if (opts.rpcThrows) throw opts.rpcThrows;
      return opts.rpcResult || { data: tier === 'junior' ? null : ENROLL_ID, error: null };
    },
  };

  const adminClient = {
    from: (t) => createChain(t, 'admin'),
  };

  let revalidateThrows = opts.revalidateThrows || null;
  const revalidatedPaths = [];

  const load = createVmLoader(
    {
      'server-only': {},
      '@/utils/supabase/server': { createClient: async () => sessionClient },
      '@/utils/supabase/admin': { createAdminClient: () => adminClient },
      'next/cache': {
        revalidatePath(p) {
          if (revalidateThrows) throw revalidateThrows;
          revalidatedPaths.push(p);
        }
      },
      '@/lib/notifications.server': {
        sendInAppNotification() { throw new Error('FORBIDDEN: sendInAppNotification called directly'); },
        notifyAdmins() { throw new Error('FORBIDDEN: notifyAdmins called directly'); },
      },
    },
    {},
    opts.sourceOverrides || {}
  );

  return {
    trace,
    adminClientUpdates,
    getAdminCalls: () => adminClientCalls,
    getRpcCalled: () => rpcCalled,
    getRevalidatedPaths: () => revalidatedPaths,
    call: (target = opts.target || 'confirmed', batch = (tier === 'junior' ? null : BATCH_ID), notes = undefined, expiry = opts.expiry || null) => {
      return load(ACTION_PATH).confirmCheckoutOrder(ORDER_ID, batch, notes, expiry, target);
    },
    loadHelper: () => load('src/lib/checkout-confirmation.ts'),
  };
}

// ====================================================================
// TEST SUITES
// ====================================================================

test('SUITE 1: Pure Shared Helpers & Receipt Classifier Contract', async (t) => {
  const helpers = createTestContext().loadHelper();

  await t.test('1.1 isUuid identifies strict 36-char canonical UUIDs', () => {
    assert.strictEqual(helpers.isUuid(ORDER_ID), true);
    assert.strictEqual(helpers.isUuid('not-a-uuid'), false);
    assert.strictEqual(helpers.isUuid(null), false);
    assert.strictEqual(helpers.isUuid(undefined), false);
    assert.strictEqual(helpers.isUuid(12345), false);
  });

  await t.test('1.2 parseAndValidateExpiry rejects rollover and past dates without epoch invention', () => {
    const fixedNow = new Date('2026-10-01T00:00:00.000Z').getTime();
    const rNull = helpers.parseAndValidateExpiry(null, fixedNow);
    assert.strictEqual(rNull.valid, true);
    assert.strictEqual(rNull.iso, null);

    const rEmpty = helpers.parseAndValidateExpiry('', fixedNow);
    assert.strictEqual(rEmpty.valid, true);
    assert.strictEqual(rEmpty.iso, null);

    const rFuture = helpers.parseAndValidateExpiry('2026-12-31', fixedNow);
    assert.strictEqual(rFuture.valid, true);
    assert.strictEqual(rFuture.iso, '2026-12-31T00:00:00.000Z');

    // Past date
    assert.strictEqual(helpers.parseAndValidateExpiry('2025-01-01', fixedNow).valid, false);
    // Rollover rejections
    assert.strictEqual(helpers.parseAndValidateExpiry('2026-02-31', fixedNow).valid, false);
    assert.strictEqual(helpers.parseAndValidateExpiry('2026-04-31', fixedNow).valid, false);
    assert.strictEqual(helpers.parseAndValidateExpiry('2026-13-01', fixedNow).valid, false);
    assert.strictEqual(helpers.parseAndValidateExpiry('not-a-date', fixedNow).valid, false);
  });

  await t.test('1.3 classifyConfirmationReceipt strictly differentiates success, denial, and review', () => {
    const s = helpers.classifyConfirmationReceipt({ success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'confirmed' }, ORDER_ID, 'confirmed');
    assert.strictEqual(s.kind, 'success');

    // Missing or mismatched identities become requires_review
    assert.strictEqual(helpers.classifyConfirmationReceipt({ success: true, outcome: 'confirmed' }, ORDER_ID, 'confirmed').kind, 'requires_review');
    assert.strictEqual(helpers.classifyConfirmationReceipt({ success: true, outcome: 'confirmed', orderId: 'wrong', status: 'confirmed' }, ORDER_ID, 'confirmed').kind, 'requires_review');
    assert.strictEqual(helpers.classifyConfirmationReceipt({ success: true, outcome: 'confirmed', orderId: ORDER_ID, status: 'paid' }, ORDER_ID, 'confirmed').kind, 'requires_review');

    // Legacy shape without outcome
    assert.strictEqual(helpers.classifyConfirmationReceipt({ success: true }, ORDER_ID, 'confirmed').kind, 'requires_review');

    // Contradictory shape
    assert.strictEqual(helpers.classifyConfirmationReceipt({ success: true, outcome: 'not_started' }, ORDER_ID, 'confirmed').kind, 'requires_review');

    // Null and empty
    assert.strictEqual(helpers.classifyConfirmationReceipt(null, ORDER_ID, 'confirmed').kind, 'requires_review');
    assert.strictEqual(helpers.classifyConfirmationReceipt({}, ORDER_ID, 'confirmed').kind, 'requires_review');

    // Review messages always contain instruction
    const r = helpers.classifyConfirmationReceipt({ success: false, outcome: 'requires_review', error: 'Verifikasi video gagal' }, ORDER_ID, 'confirmed');
    assert.strictEqual(r.kind, 'requires_review');
    assert.match(r.message, /jangan konfirmasi ulang/i);
  });
});

test('SUITE 2: Strict Authorization & Pre-flight Bindings', async (t) => {
  await t.test('2.1 Anonymous caller fails with 401 before RPC', async () => {
    const ctx = createTestContext({ anon: true });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'not_started');
    assert.match(res.error, /Unauthorized/i);
    assert.strictEqual(ctx.getRpcCalled(), false);
  });

  await t.test('2.2 Siswa caller fails with 403 Forbidden before RPC', async () => {
    const ctx = createTestContext({ callerRole: 'siswa' });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'not_started');
    assert.match(res.error, /Forbidden/i);
    assert.strictEqual(ctx.getRpcCalled(), false);
  });

  await t.test('2.3 Non-pending order rejects before RPC', async () => {
    const ctx = createTestContext({ orderStatus: 'confirmed' });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'not_started');
    assert.match(res.error, /Pesanan sudah diproses/i);
    assert.strictEqual(ctx.getRpcCalled(), false);
  });

  await t.test('2.4 Missing payment proof rejects before RPC', async () => {
    const ctx = createTestContext({ proofUrl: '' });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'not_started');
    assert.match(res.error, /Bukti bayar belum diunggah/i);
    assert.strictEqual(ctx.getRpcCalled(), false);
  });

  await t.test('2.5 Live tier with unmapped program or wrong batch rejects before RPC', async () => {
    const ctxWrong = createTestContext({ tier: 'expert', wrongBatch: true });
    const resWrong = await ctxWrong.call();
    assert.strictEqual(resWrong.success, false);
    assert.strictEqual(resWrong.outcome, 'not_started');
    assert.match(resWrong.error, /Batch tidak sesuai/i);
    assert.strictEqual(ctxWrong.getRpcCalled(), false);
  });
});

test('SUITE 3: Prior Grant Protection (No Silent Downgrades)', async (t) => {
  await t.test('3.1 Prior higher video tier (bootcamp) blocks expert confirmation before RPC', async () => {
    const ctx = createTestContext({
      tier: 'expert',
      priorVideo: {
        id: VIDEO_ID, user_id: BUYER_ID, program_id: PROGRAM_ID, tier: 'bootcamp',
        is_active: true, expires_at: null,
      }
    });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'not_started');
    assert.match(res.error, /tier yang lebih tinggi/i);
    assert.strictEqual(ctx.getRpcCalled(), false);
  });

  await t.test('3.2 Prior finite video expiry blocks lifetime UI request before RPC', async () => {
    const ctx = createTestContext({
      tier: 'junior',
      expiry: null, // lifetime requested
      priorVideo: {
        id: VIDEO_ID, user_id: BUYER_ID, program_id: PROGRAM_ID, tier: 'junior',
        is_active: true, expires_at: '2028-01-01T00:00:00.000Z',
      }
    });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'not_started');
    assert.match(res.error, /kedaluwarsa terbatas.*lifetime/i);
    assert.strictEqual(ctx.getRpcCalled(), false);
  });

  await t.test('3.3 Valid existing higher enrollment (complete) for expert order is preserved and succeeds', async () => {
    const ctx = createTestContext({
      tier: 'expert',
      priorEnrollment: {
        id: ENROLL_ID, user_id: BUYER_ID, batch_id: BATCH_ID, status: 'aktif', tier: 'complete',
        enrollment_source: 'manual_admin', checkout_order_id: null,
      },
      postEnrollmentOverride: {
        id: ENROLL_ID, user_id: BUYER_ID, batch_id: BATCH_ID, status: 'aktif', tier: 'complete',
        enrollment_source: 'manual_admin', checkout_order_id: null,
      }
    });
    const res = await ctx.call();
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
  });

  await t.test('3.4a Supported legacy video labels are preserved for junior without enabling a new purchase tier', async () => {
    for (const tier of ['complete', 'bootcamp']) {
      const priorVideo = { id: VIDEO_ID, user_id: BUYER_ID, program_id: PROGRAM_ID, tier, is_active: true, expires_at: null };
      const ctx = createTestContext({ tier: 'junior', priorVideo, postVideoOverride: { tier } });
      assert.strictEqual((await ctx.call()).success, true);
    }
  });

  await t.test('3.4b Blank prior expiry and replaced prior video identity are rejected', async () => {
    const priorVideo = { id: VIDEO_ID, user_id: BUYER_ID, program_id: PROGRAM_ID, tier: 'expert', is_active: true, expires_at: null };
    for (const expires_at of ['', ' ']) {
      const ctx = createTestContext({ priorVideo: { ...priorVideo, expires_at }, expiry: '2099-01-01', expiryIso: '2099-01-01T00:00:00.000Z' });
      assert.strictEqual((await ctx.call()).outcome, 'not_started');
      assert.strictEqual(ctx.getRpcCalled(), false);
    }
    const replaced = createTestContext({ priorVideo, postVideoOverride: { id: ENROLL_ID, tier: 'expert' } });
    assert.strictEqual((await replaced.call()).outcome, 'requires_review');
  });

  await t.test('3.4c Prior enrollment source and inactive status follow the referenced schema/RPC contract', async () => {
    const priorEnrollment = { id: ENROLL_ID, user_id: BUYER_ID, batch_id: BATCH_ID, status: 'aktif', tier: 'expert', enrollment_source: 'manual_admin', checkout_order_id: null };
    for (const enrollment_source of ['', 'unverified', null]) {
      const ctx = createTestContext({ tier: 'expert', priorEnrollment: { ...priorEnrollment, enrollment_source } });
      assert.strictEqual((await ctx.call()).outcome, 'not_started');
      assert.strictEqual(ctx.getRpcCalled(), false);
    }
    for (const status of ['nonaktif', 'lulus', 'tidak lulus', 'mengundurkan diri', 'tidak_lulus', 'mengundurkan_diri']) {
      const ctx = createTestContext({ tier: 'expert', priorEnrollment: { ...priorEnrollment, status } });
      assert.strictEqual((await ctx.call()).outcome, 'not_started');
      assert.strictEqual(ctx.getRpcCalled(), false);
    }
  });

  await t.test('3.4 Valid prior expert video for junior purchase is preserved and succeeds', async () => {
    const ctx = createTestContext({
      tier: 'junior',
      priorVideo: {
        id: VIDEO_ID, user_id: BUYER_ID, program_id: PROGRAM_ID, tier: 'expert',
        is_active: true, expires_at: null,
      },
      postVideoOverride: {
        id: VIDEO_ID, user_id: BUYER_ID, program_id: PROGRAM_ID, tier: 'expert',
        order_id: ORDER_ID, is_active: true, expires_at: null,
      }
    });
    const res = await ctx.call();
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
  });
});

test('SUITE 4: Positive Confirmation Flows (Junior, Expert, Complete, Finite Expiry, Paid)', async (t) => {
  await t.test('4.1 Junior tier positive confirmation (RPC returns null, video verified)', async () => {
    const ctx = createTestContext({ tier: 'junior' });
    const res = await ctx.call('confirmed');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
    assert.strictEqual(res.orderId, ORDER_ID);
    assert.strictEqual(res.status, 'confirmed');
    assert.strictEqual(ctx.getAdminCalls(), 0);
  });

  await t.test('4.2 Expert tier positive confirmation with valid baseline provenance (marketing / orderId)', async () => {
    const ctx = createTestContext({
      tier: 'expert',
      postEnrollmentOverride: {
        enrollment_source: 'marketing',
        checkout_order_id: ORDER_ID,
      }
    });
    const res = await ctx.call('confirmed');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
    assert.strictEqual(res.status, 'confirmed');
    assert.strictEqual(ctx.getAdminCalls(), 0);
  });

  await t.test('4.3 Complete tier positive confirmation with explicit future expiry', async () => {
    const futureDate = '2028-12-31';
    const futureIso = '2028-12-31T00:00:00.000Z';
    const ctx = createTestContext({
      tier: 'complete',
      expiry: futureDate,
      expiryIso: futureIso,
      postVideoOverride: { expires_at: futureIso },
      postEnrollmentOverride: { enrollment_source: 'marketing', checkout_order_id: ORDER_ID },
    });
    const res = await ctx.call('confirmed', BATCH_ID, undefined, futureDate);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
    assert.strictEqual(res.status, 'confirmed');
  });

  await t.test('4.4 Preserves existing buyer profile role mentor without overwrite', async () => {
    const ctx = createTestContext({
      tier: 'expert',
      buyerRole: 'mentor',
      postEnrollmentOverride: { enrollment_source: 'marketing', checkout_order_id: ORDER_ID },
    });
    const res = await ctx.call('confirmed');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
  });

  await t.test('4.5 targetStatus: paid executes admin update with exact conditional predicates', async () => {
    const ctx = createTestContext({ tier: 'junior' });
    const res = await ctx.call('paid');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
    assert.strictEqual(res.status, 'paid');
    assert.strictEqual(ctx.getAdminCalls(), 1);

    const updateCall = ctx.adminClientUpdates[0];
    assert.strictEqual(updateCall.update.status, 'paid');
    assert.ok(updateCall.filters.some(([k, v]) => k === 'id' && v === ORDER_ID));
    assert.ok(updateCall.filters.some(([k, v]) => k === 'status' && v === 'confirmed'));
    assert.ok(updateCall.filters.some(([k, v]) => k === 'user_id' && v === BUYER_ID));
    assert.ok(updateCall.filters.some(([k, v]) => k === 'confirmed_by' && v === ADMIN_ID));
    assert.ok(updateCall.filters.some(([k, v]) => k === 'access_granted' && v === true));
  });
});

test('SUITE 5: RPC & Post-Condition Fault Matrix (Outcome requires_review)', async (t) => {
  await t.test('5.1 RPC database error or timeout throw yields requires_review', async () => {
    const ctxError = createTestContext({ rpcResult: { data: null, error: { message: 'Lock wait timeout' } } });
    const resError = await ctxError.call();
    assert.strictEqual(resError.success, false);
    assert.strictEqual(resError.outcome, 'requires_review');
    assert.match(resError.error, /jangan konfirmasi ulang/i);

    const ctxThrow = createTestContext({ rpcThrows: new Error('TCP connection severed') });
    const resThrow = await ctxThrow.call();
    assert.strictEqual(resThrow.success, false);
    assert.strictEqual(resThrow.outcome, 'requires_review');
    assert.match(resThrow.error, /jangan konfirmasi ulang/i);
  });

  await t.test('5.2 Forged or array RPC envelope yields requires_review', async () => {
    const ctxArray = createTestContext({ rpcResult: [ENROLL_ID] });
    const resArray = await ctxArray.call();
    assert.strictEqual(resArray.success, false);
    assert.strictEqual(resArray.outcome, 'requires_review');
  });

  await t.test('5.3 Video tier prototype pollution (toString, constructor, __proto__) fails closed', async () => {
    for (const bad of ['toString', 'constructor', '__proto__']) {
      const ctx = createTestContext({ tier: 'junior', postVideoOverride: { tier: bad } });
      const res = await ctx.call();
      assert.strictEqual(res.success, false);
      assert.strictEqual(res.outcome, 'requires_review');
      assert.match(res.error, /hak akses video tidak sesuai/i);
    }
  });

  await t.test('5.4 Numeric video expires_at rejected despite matching millis', async () => {
    const ctx = createTestContext({
      tier: 'junior',
      expiry: '2099-01-01',
      postVideoOverride: { expires_at: Date.parse('2099-01-01T00:00:00Z') } // numeric timestamp
    });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'requires_review');
    assert.match(res.error, /masa aktif video/i);
  });

  await t.test('5.5 Post-condition rejects synthetic manual_admin / null for newly created enrollment', async () => {
    const ctx = createTestContext({
      tier: 'expert',
      priorEnrollment: null,
      postEnrollmentOverride: {
        enrollment_source: 'manual_admin',
        checkout_order_id: null,
      }
    });
    const res = await ctx.call();
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'requires_review');
    assert.match(res.error, /Integritas pendaftaran kelas live baru/i);
  });
});

test('SUITE 6: Paid Update Concurrency & Cache Invalidation', async (t) => {
  await t.test('6.1 Cancellation at admin update boundary matches 0 rows and returns requires_review', async () => {
    const ctx = createTestContext({
      tier: 'junior',
      beforeAdminUpdate: (ordersTable) => {
        ordersTable[ORDER_ID].status = 'cancelled';
      }
    });

    const res = await ctx.call('paid');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.outcome, 'requires_review');
  });

  await t.test('6.2 Paid update receipt returning array or SQL error yields requires_review', async () => {
    const ctxArray = createTestContext({
      tier: 'junior',
      adminUpdateReceipt: { data: [{ id: ORDER_ID, status: 'paid' }], error: null },
    });
    const resArray = await ctxArray.call('paid');
    assert.strictEqual(resArray.success, false);
    assert.strictEqual(resArray.outcome, 'requires_review');

    const ctxSql = createTestContext({
      tier: 'junior',
      adminUpdateReceipt: { data: null, error: { message: 'Lock contention' } },
    });
    const resSql = await ctxSql.call('paid');
    assert.strictEqual(resSql.success, false);
    assert.strictEqual(resSql.outcome, 'requires_review');
  });

  await t.test('6.3 Cache revalidation failure after verified commit returns success with warning', async () => {
    const ctx = createTestContext({
      tier: 'junior',
      revalidateThrows: new Error('Cache worker unreachable')
    });

    const res = await ctx.call('confirmed');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.outcome, 'confirmed');
    assert.ok(res.warning);
    assert.match(res.warning, /cache/i);
  });
});

test('SUITE 7: Public Entrypoint Mutation Sensitivity Verification', async (t) => {
  const originalActionSource = fs.readFileSync(path.join(ROOT, ACTION_PATH), 'utf8');

  await t.test('7.1 Mutant 1: Executed auth bypass dispatches RPC while the real action denies anonymous callers', async () => {
    const anchor = 'const auth = await verifyAdminSensitiveRead()';
    assert.strictEqual(originalActionSource.split(anchor).length, 2, 'Auth mutation anchor must be unique');
    const mutant = originalActionSource.replace(anchor, `const auth = { ok: true, sessionClient: await createClient(), userId: '${ADMIN_ID}', role: 'admin' }`);
    assert.notStrictEqual(mutant, originalActionSource);
    const mutated = createTestContext({ anon: true, sourceOverrides: { [ACTION_PATH]: mutant } });
    assert.strictEqual((await mutated.call()).success, true, 'Executed mutant exposes the synthetic authorized fixture');
    assert.strictEqual(mutated.getRpcCalled(), true);
    const standard = createTestContext({ anon: true });
    assert.strictEqual((await standard.call()).outcome, 'not_started');
    assert.strictEqual(standard.getRpcCalled(), false);
  });

  await t.test('7.2 Mutant 2: Skipping batch binding preflight leaks wrong program batch', async () => {
    const mutant = originalActionSource.replace(
      'batchRow.program_id !== mktProgram.lms_program_id',
      'false'
    );
    const ctxMutant = createTestContext({
      tier: 'expert',
      wrongBatch: true,
      sourceOverrides: { [ACTION_PATH]: mutant },
    });
    // With mutant, wrong batch would reach RPC dispatch!
    const resMutant = await ctxMutant.call();
    assert.strictEqual(ctxMutant.getRpcCalled(), true, 'Mutant leaks wrong batch to RPC');
    assert.strictEqual(resMutant.success, true);

    // Standard unmutated code must strictly block before RPC:
    const ctxStandard = createTestContext({ tier: 'expert', wrongBatch: true });
    const resStandard = await ctxStandard.call();
    assert.strictEqual(resStandard.success, false);
    assert.strictEqual(ctxStandard.getRpcCalled(), false);
  });

  await t.test('7.3 Mutant 3: Dropping access_granted predicate from paid update allows unconfirmed order update', async () => {
    const mutant = originalActionSource.replace(
      ".eq('access_granted', true)",
      ''
    );
    const ctxMutant = createTestContext({
      tier: 'junior',
      sourceOverrides: { [ACTION_PATH]: mutant },
    });
    await ctxMutant.call('paid');
    const updateCall = ctxMutant.adminClientUpdates[0];
    const hasPredicate = updateCall.filters.some(([k]) => k === 'access_granted');
    assert.strictEqual(hasPredicate, false, 'Mutant dropped access_granted predicate');

    // Standard unmutated code must strictly include access_granted predicate:
    const ctxStandard = createTestContext({ tier: 'junior' });
    await ctxStandard.call('paid');
    const stdUpdate = ctxStandard.adminClientUpdates[0];
    assert.ok(stdUpdate.filters.some(([k, v]) => k === 'access_granted' && v === true));
  });
});
