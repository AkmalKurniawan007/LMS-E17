const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const ts = require('typescript');

// Helper to compile and load TypeScript module in isolated Node environment
function loadTypeScriptModule(filePath, mockRequires = {}) {
  const code = fs.readFileSync(filePath, 'utf8');
  const compiled = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
  });
  assert.equal(
    (compiled.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error).length,
    0,
    `TypeScript compilation errors in ${filePath}`
  );

  const mod = new Module(filePath, module);
  mod.filename = filePath;
  mod.paths = module.paths;
  mod.require = (reqPath) => {
    if (Object.prototype.hasOwnProperty.call(mockRequires, reqPath)) {
      return mockRequires[reqPath];
    }
    if (reqPath === 'server-only') return {};
    if (reqPath === 'node:crypto' || reqPath === 'crypto') return crypto;
    throw new Error(`Unexpected import '${reqPath}' in isolated test environment for ${filePath}`);
  };
  mod._compile(compiled.outputText, filePath);
  return mod.exports;
}

// 1. Load Duitku payment adapter
const duitkuServerFile = path.resolve(__dirname, '../src/lib/payments/duitku.server.ts');
const duitkuServer = loadTypeScriptModule(duitkuServerFile);

// 2. Load Duitku fulfillment engine
const fulfillmentFile = path.resolve(__dirname, '../src/lib/payments/duitku-fulfillment.server.ts');
const fulfillment = loadTypeScriptModule(fulfillmentFile, {
  '@/utils/supabase/admin': {
    createAdminClient: () => {
      throw new Error('Real Supabase admin client cannot be created in unit tests');
    },
  },
});

// 3. Load Duitku webhook route handler
const webhookRouteFile = path.resolve(__dirname, '../src/app/api/webhooks/duitku/route.ts');
const webhookRoute = loadTypeScriptModule(webhookRouteFile, {
  'next/server': {
    NextRequest: global.Request,
    NextResponse: global.Response,
  },
  '@/lib/payments/duitku.server': duitkuServer,
  '@/lib/payments/duitku-fulfillment.server': fulfillment,
  '@/utils/supabase/admin': {
    createAdminClient: () => {
      throw new Error('Real Supabase admin client cannot be created in unit tests');
    },
  },
});

// Test fixtures & constants (Valid lowercase UUID hex format)
const TEST_MERCHANT_CODE = 'D12345';
const TEST_API_KEY = 'secret-test-api-key-duitku-sandbox-1234567890';
const TEST_CALLBACK_URL = 'https://example.com/api/webhooks/duitku';
const TEST_RETURN_URL = 'https://example.com/checkout/return';

function createTestConfig(overrides = {}) {
  return {
    merchantCode: TEST_MERCHANT_CODE,
    apiKey: TEST_API_KEY,
    environment: 'sandbox',
    callbackUrl: TEST_CALLBACK_URL,
    returnUrl: TEST_RETURN_URL,
    allowedChannels: {
      BC: 'va',
      M2: 'va',
      BR: 'va',
      SP: 'qris',
      NQ: 'qris',
    },
    ...overrides,
  };
}

/**
 * Computes exact HMAC-SHA256 callback signature:
 * merchantCode + amount + merchantOrderId
 */
function generateCallbackSignature(merchantCode, amount, merchantOrderId, apiKey) {
  const stringToSign = `${merchantCode}${amount}${merchantOrderId}`;
  return crypto.createHmac('sha256', apiKey).update(stringToSign).digest('hex').toLowerCase();
}

/**
 * In-memory Mock Supabase Client simulating chained builder queries.
 */
function createMockAdminClient(initialState = {}) {
  const db = {
    payment_invoices: initialState.payment_invoices ? JSON.parse(JSON.stringify(initialState.payment_invoices)) : [],
    checkout_orders: initialState.checkout_orders ? JSON.parse(JSON.stringify(initialState.checkout_orders)) : [],
    module_access_grants: initialState.module_access_grants ? JSON.parse(JSON.stringify(initialState.module_access_grants)) : [],
    video_access: initialState.video_access ? JSON.parse(JSON.stringify(initialState.video_access)) : [],
    enrollments: initialState.enrollments ? JSON.parse(JSON.stringify(initialState.enrollments)) : [],
    users: initialState.users ? JSON.parse(JSON.stringify(initialState.users)) : [],
    marketing_programs: initialState.marketing_programs ? JSON.parse(JSON.stringify(initialState.marketing_programs)) : [],
    batches: initialState.batches ? JSON.parse(JSON.stringify(initialState.batches)) : [],
    in_app_notifications: [],
  };

  const writes = [];
  const rpcCalls = [];

  const client = {
    _db: db,
    _writes: writes,
    _rpcCalls: rpcCalls,
    rpc: async (fnName, args) => {
      rpcCalls.push({ fnName, args });
      if (initialState.rpcHandler) {
        return initialState.rpcHandler(fnName, args);
      }
      if (initialState.rpcResult !== undefined) {
        return initialState.rpcResult;
      }
      return { data: null, error: { message: `RPC ${fnName} not found` } };
    },
    from: (table) => {
      const state = {
        table,
        filters: {},
        updatePayload: null,
      };

      function matchRow(r) {
        for (const [k, v] of Object.entries(state.filters)) {
          if (k.endsWith('__in')) {
            const actualKey = k.replace('__in', '');
            if (!v.includes(r[actualKey])) return false;
          } else if (k.endsWith('__is')) {
            const actualKey = k.replace('__is', '');
            if (r[actualKey] !== v) return false;
          } else {
            if (r[k] !== v) return false;
          }
        }
        return true;
      }

      function executeUpdate() {
        const rows = db[table] || [];
        const matches = rows.filter(matchRow);
        for (const m of matches) {
          Object.assign(m, state.updatePayload);
        }
        return matches.length > 0 ? { ...matches[0] } : null;
      }

      const chain = {
        select: (cols) => chain,
        eq: (col, val) => {
          state.filters[col] = val;
          return chain;
        },
        in: (col, vals) => {
          state.filters[`${col}__in`] = vals;
          return chain;
        },
        is: (col, val) => {
          state.filters[`${col}__is`] = val;
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          if (state.updatePayload) {
            const updated = executeUpdate();
            return { data: updated, error: null };
          }
          const rows = db[table] || [];
          const match = rows.find(matchRow);
          return { data: match ? { ...match } : null, error: null };
        },
        update: (payload) => {
          writes.push({ type: 'update', table, payload, filters: { ...state.filters } });
          state.updatePayload = payload;
          return chain;
        },
        insert: async (data) => {
          writes.push({ type: 'insert', table, data });
          if (!db[table]) db[table] = [];
          if (Array.isArray(data)) {
            const created = data.map((d) => ({ ...d, id: d.id || crypto.randomUUID() }));
            db[table].push(...created);
            return { data: created, error: null };
          } else {
            const created = { ...data, id: data.id || crypto.randomUUID() };
            db[table].push(created);
            return { data: created, error: null };
          }
        },
        upsert: async (data, opts = {}) => {
          writes.push({ type: 'upsert', table, data, opts });
          if (!db[table]) db[table] = [];
          const items = Array.isArray(data) ? data : [data];
          for (const item of items) {
            let existingIdx = -1;
            if (opts.onConflict === 'checkout_order_id,module_id') {
              existingIdx = db[table].findIndex(
                (r) => r.checkout_order_id === item.checkout_order_id && r.module_id === item.module_id
              );
            } else if (opts.onConflict === 'user_id,program_id') {
              existingIdx = db[table].findIndex(
                (r) => r.user_id === item.user_id && r.program_id === item.program_id
              );
            }
            if (existingIdx >= 0) {
              Object.assign(db[table][existingIdx], item);
            } else {
              db[table].push({ ...item, id: item.id || crypto.randomUUID() });
            }
          }
          return { data: items, error: null };
        },
        // Thenable implementation for direct `await adminClient.from(...).update(...)`
        then: (resolve, reject) => {
          try {
            if (state.updatePayload) {
              const updated = executeUpdate();
              resolve({ data: updated, error: null });
            } else {
              const rows = db[table] || [];
              const match = rows.find(matchRow);
              resolve({ data: match ? { ...match } : null, error: null });
            }
          } catch (e) {
            reject(e);
          }
        },
      };

      return chain;
    },
  };

  return client;
}

function createTestInvoice(overrides = {}) {
  return {
    contract_version: 1,
    id: 'a0000000-0000-0000-0000-000000000010',
    order_id: 'b0000000-0000-0000-0000-000000000020',
    user_id: 'c0000000-0000-0000-0000-000000000030',
    program_id: 'd0000000-0000-0000-0000-000000000040',
    merchant_order_id: 'a0000000-0000-0000-0000-000000000001',
    merchant_code: TEST_MERCHANT_CODE,
    environment: 'sandbox',
    currency: 'IDR',
    amount: 500000,
    provider_reference: 'DUITKU-REF-1001',
    channel_code: 'BC',
    scope_hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    order_kind: 'bundle',
    tier_type: 'expert',
    ...overrides,
  };
}

function createTestRpcReceipt(invoice, authoritativeRef, overrides = {}) {
  return {
    contract_version: 1,
    invoice_id: invoice.id,
    order_id: invoice.order_id,
    user_id: invoice.user_id,
    program_id: invoice.program_id,
    merchant_order_id: invoice.merchant_order_id,
    reference: authoritativeRef,
    amount: invoice.amount,
    currency: 'IDR',
    merchant_code: invoice.merchant_code,
    environment: invoice.environment,
    scope_hash: invoice.scope_hash,
    order_kind: invoice.order_kind,
    tier_type: invoice.tier_type,
    payment_recorded: true,
    fulfillment_status: 'fulfilled',
    grants_complete: true,
    replayed: false,
    settlement_event_id: 'e0000000-0000-0000-0000-000000000050',
    outbox_event_id: 'f0000000-0000-0000-0000-000000000060',
    ...overrides,
  };
}

// ----------------------------------------------------------------------------
// TEST SUITE 1: Signature Verification & Input Bounds
// ----------------------------------------------------------------------------
describe('1. Duitku Webhook Signature Verification', () => {
  const config = createTestConfig();
  const orderId = 'a0000000-0000-0000-0000-000000000001';
  const amount = '500000';
  const ref = 'DUITKU-REF-1001';

  test('valid HMAC-SHA256 signature is accepted', () => {
    const signature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const body = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${signature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const res = duitkuServer.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 500000,
      reference: ref,
    });

    assert.equal(res.success, true);
    assert.equal(res.isValidSignature, true);
    assert.equal(res.requiresStatusVerification, true);
    assert.equal(res.resultCode, '00');
  });

  test('invalid HMAC-SHA256 signature is rejected', () => {
    const badSig = 'a'.repeat(64);
    const body = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${badSig}&resultCode=00&reference=${ref}`;

    const res = duitkuServer.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 500000,
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'INVALID_SIGNATURE');
  });

  test('legacy 32-character MD5 signature is rejected as obsolete', () => {
    const md5Sig = '1234567890abcdef1234567890abcdef';
    const body = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${md5Sig}&resultCode=00&reference=${ref}`;

    const res = duitkuServer.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 500000,
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'INVALID_SIGNATURE');
  });

  test('parameter pollution (duplicate keys) is rejected fail-closed', () => {
    const signature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const body = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${signature}&resultCode=00&reference=${ref}&amount=1000`;

    const res = duitkuServer.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 500000,
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'MALFORMED_PAYLOAD');
  });

  test('stored order amount mismatch is rejected', () => {
    const signature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const body = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${signature}&resultCode=00&reference=${ref}`;

    const res = duitkuServer.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 750000, // Different from 500000 in callback
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'BINDING_MISMATCH');
  });
});

// ----------------------------------------------------------------------------
// TEST SUITE 2: Status Verification Requirement & Tampered ResultCode Protection
// ----------------------------------------------------------------------------
describe('2. Mandated Status Verification & Tampered ResultCode Protection', () => {
  const config = createTestConfig();
  const orderId = 'a0000000-0000-0000-0000-000000000002';
  const amount = '350000';
  const ref = 'DUITKU-REF-1002';

  test('CRITICAL SECURITY: callback signature DOES NOT sign resultCode; verifyCallback requires status query', () => {
    const validSignature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const body = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${validSignature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const verifyRes = duitkuServer.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 350000,
    });

    assert.equal(verifyRes.success, true);
    assert.equal(verifyRes.requiresStatusVerification, true);
  });

  test('webhook rejects tampered resultCode=00 when checkTransactionStatus returns PENDING (01)', async () => {
    const validSignature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${validSignature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const adminClient = createMockAdminClient({
      payment_invoices: [
        createTestInvoice({
          merchant_order_id: orderId,
          amount: 350000,
          provider_reference: ref,
          tier_type: 'expert',
          order_kind: 'bundle',
        }),
      ],
    });

    let fulfillmentCalled = false;
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
      checkStatusFn: async () => ({
        success: true,
        statusCode: '01', // Provider status is PENDING, NOT 00
        statusMessage: 'Transaction pending',
        status: 'PENDING',
        isPaid: false,
        merchantOrderId: orderId,
        reference: ref,
        amount: 350000,
      }),
      fulfillOrderFn: async () => {
        fulfillmentCalled = true;
        return { success: true, outcome: 'fulfilled' };
      },
    });

    assert.equal(response.status, 400);
    assert.equal(fulfillmentCalled, false, 'Fulfillment must NEVER be called when transaction status is PENDING');
    const responseText = await response.text();
    assert.match(responseText, /Transaction not paid on gateway/i);
  });

  test('webhook rejects tampered resultCode=00 when checkTransactionStatus returns CANCELED (02)', async () => {
    const validSignature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${validSignature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const adminClient = createMockAdminClient({
      payment_invoices: [
        createTestInvoice({
          merchant_order_id: orderId,
          amount: 350000,
          provider_reference: ref,
          tier_type: 'expert',
          order_kind: 'bundle',
        }),
      ],
    });

    let fulfillmentCalled = false;
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
      checkStatusFn: async () => ({
        success: true,
        statusCode: '02', // Canceled
        statusMessage: 'Transaction canceled',
        status: 'CANCELED',
        isPaid: false,
        merchantOrderId: orderId,
        reference: ref,
        amount: 350000,
      }),
      fulfillOrderFn: async () => {
        fulfillmentCalled = true;
        return { success: true, outcome: 'fulfilled' };
      },
    });

    assert.equal(response.status, 400);
    assert.equal(fulfillmentCalled, false);
  });
});

// ----------------------------------------------------------------------------
// TEST SUITE 3: Atomic Fulfillment Engine (fulfillDuitkuOrder)
// ----------------------------------------------------------------------------
describe('3. Atomic Fulfillment Engine (fulfillDuitkuOrder)', () => {
  const userId = '11111111-0000-0000-0000-000000000001';
  const programId = '22222222-0000-0000-0000-000000000001';
  const module1 = '33333333-0000-0000-0000-000000000001';
  const module2 = '44444444-0000-0000-0000-000000000002';

  test('extractModularModuleIds parses both bracketed tags and json format', () => {
    const fromTags = fulfillment.extractModularModuleIds(`Paket 1 | [Modular: ${module1}, ${module2}] (Modul 1 & 2)`);
    assert.deepEqual(fromTags, [module1, module2]);

    const fromJson = fulfillment.extractModularModuleIds(JSON.stringify({ moduleIds: [module1, module2] }));
    assert.deepEqual(fromJson, [module1, module2]);

    const empty = fulfillment.extractModularModuleIds('No modular tag here');
    assert.deepEqual(empty, []);
  });

  test('Package 1 Modular Order fails closed without notes authority or gateway fulfillment', async () => {
    const orderId = 'a0000000-0000-0000-0000-000000000003';
    const adminClient = createMockAdminClient();

    const res = await fulfillment.fulfillDuitkuOrder(orderId, { adminClient });

    assert.equal(res.success, false);
    assert.match(res.error, /Order-only fulfillment is not supported/i);

    // Verify module_access_grants were NOT written from notes
    const grants = adminClient._db.module_access_grants;
    assert.equal(grants.length, 0);

    // Verify video_access was NOT written
    assert.equal(adminClient._db.video_access.length, 0);
  });

  test('Package 2 Bundle Order (expert) settles atomically via canonical RPC settle_duitku_invoice_v1', async () => {
    const orderId = 'a0000000-0000-0000-0000-000000000004';
    const ref = 'DUITKU-REF-1004';
    const invoice = createTestInvoice({
      id: 'a0000000-0000-0000-0000-000000000004',
      order_id: orderId,
      user_id: userId,
      program_id: programId,
      tier_type: 'expert',
      order_kind: 'bundle',
      amount: 800000,
      provider_reference: ref,
    });

    let rpcCalledWith = null;
    const adminClient = createMockAdminClient({
      rpcHandler: async (fnName, args) => {
        rpcCalledWith = { fnName, args };
        return { data: createTestRpcReceipt(invoice, ref), error: null };
      },
    });

    const res = await fulfillment.fulfillDuitkuOrder(invoice, ref, { adminClient });

    assert.equal(res.success, true);
    assert.equal(res.outcome, 'fulfilled');
    assert.equal(res.isModular, false);
    assert.equal(res.paymentRecorded, true);
    assert.equal(res.grantsComplete, true);
    assert.equal(res.replayed, false);

    // Verify exactly ONE RPC call was made with bound parameters
    assert.ok(rpcCalledWith);
    assert.equal(rpcCalledWith.fnName, 'settle_duitku_invoice_v1');
    assert.equal(rpcCalledWith.args.p_invoice_id, invoice.id);
    assert.equal(rpcCalledWith.args.p_order_id, invoice.order_id);
    assert.equal(rpcCalledWith.args.p_reference, ref);
    assert.equal(rpcCalledWith.args.p_amount, 800000);

    // Verify zero direct table writes from JS
    assert.equal(adminClient._writes.length, 0);
  });

  test('Package 3 Bundle Order (complete) settles atomically via canonical RPC and handles replayed receipt', async () => {
    const orderId = 'a0000000-0000-0000-0000-000000000005';
    const ref = 'DUITKU-REF-1005';
    const invoice = createTestInvoice({
      id: 'a0000000-0000-0000-0000-000000000005',
      order_id: orderId,
      user_id: userId,
      program_id: programId,
      tier_type: 'complete',
      order_kind: 'bundle',
      amount: 1500000,
      provider_reference: ref,
    });

    const adminClient = createMockAdminClient({
      rpcHandler: async () => ({
        data: createTestRpcReceipt(invoice, ref, { replayed: true }),
        error: null,
      }),
    });

    const res = await fulfillment.fulfillDuitkuOrder(invoice, ref, { adminClient });

    assert.equal(res.success, true);
    assert.equal(res.outcome, 'already_paid');
    assert.equal(res.replayed, true);
    assert.equal(adminClient._writes.length, 0);
  });

  test('rejects fulfillment when invoice context is missing or order-only fallback attempted', async () => {
    const orderId = 'a0000000-0000-0000-0000-000000000006';
    const adminClient = createMockAdminClient();

    const res = await fulfillment.fulfillDuitkuOrder(orderId, { adminClient });
    assert.equal(res.success, false);
    assert.equal(res.retryable, false);
    assert.match(res.error, /Order-only fulfillment is not supported/i);
  });
});

// ----------------------------------------------------------------------------
// TEST SUITE 4: Duplicate Webhook Idempotency
// ----------------------------------------------------------------------------
describe('4. Duplicate Webhook Idempotency', () => {
  const config = createTestConfig();
  const orderId = 'a0000000-0000-0000-0000-000000000007';
  const amount = '500000';
  const ref = 'DUITKU-REF-1007';

  test('duplicate webhook executes direct status inquiry and RPC replay without duplicate JS writes', async () => {
    const signature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${signature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const invoice = createTestInvoice({
      merchant_order_id: orderId,
      amount: 500000,
      provider_reference: ref,
      tier_type: 'expert',
      order_kind: 'bundle',
    });

    let statusCheckCalls = 0;
    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => ({
        data: createTestRpcReceipt(invoice, ref, { replayed: true }),
        error: null,
      }),
    });

    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
      checkStatusFn: async () => {
        statusCheckCalls++;
        return {
          success: true,
          statusCode: '00',
          status: 'SUCCESS',
          isPaid: true,
          merchantOrderId: orderId,
          reference: ref,
          amount: 500000,
        };
      },
    });

    assert.equal(response.status, 200);
    const text = await response.text();
    assert.equal(text, 'OK');
    assert.equal(statusCheckCalls, 1, 'Must execute external status API even for already paid order to reverify');
    assert.equal(adminClient._rpcCalls.length, 1, 'Must invoke canonical settle RPC to record replayed settlement');
    assert.equal(adminClient._writes.length, 0, 'Must NOT perform direct JS table writes');
  });

  test('fulfillment engine called on already paid order returns already_paid outcome cleanly', async () => {
    const invoice = createTestInvoice({
      merchant_order_id: orderId,
      amount: 500000,
      provider_reference: ref,
      tier_type: 'expert',
      order_kind: 'bundle',
    });

    const adminClient = createMockAdminClient({
      rpcHandler: async () => ({
        data: createTestRpcReceipt(invoice, ref, { replayed: true }),
        error: null,
      }),
    });

    const res = await fulfillment.fulfillDuitkuOrder(invoice, ref, { adminClient });
    assert.equal(res.success, true);
    assert.equal(res.outcome, 'already_paid');
  });
});

// ----------------------------------------------------------------------------
// TEST SUITE 5: End-to-End Webhook Pipeline & Error Handling
// ----------------------------------------------------------------------------
describe('5. Webhook Pipeline & Error Handling', () => {
  const config = createTestConfig();
  const orderId = 'a0000000-0000-0000-0000-000000000008';
  const amount = '600000';
  const ref = 'DUITKU-REF-1008';

  test('full success flow: verifies signature, confirms status with gateway, fulfills order, and returns 200 OK', async () => {
    const signature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${signature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const invoice = createTestInvoice({
      merchant_order_id: orderId,
      amount: 600000,
      provider_reference: ref,
      tier_type: 'expert',
      order_kind: 'bundle',
    });

    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => ({
        data: createTestRpcReceipt(invoice, ref),
        error: null,
      }),
    });

    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
      checkStatusFn: async (_cfg, input) => {
        assert.equal(input.merchantOrderId, orderId);
        assert.equal(input.expectedAmount, 600000);
        return {
          success: true,
          statusCode: '00',
          statusMessage: 'SUCCESS',
          status: 'SUCCESS',
          isPaid: true,
          merchantOrderId: orderId,
          reference: ref,
          amount: 600000,
        };
      },
    });

    assert.equal(response.status, 200);
    const text = await response.text();
    assert.equal(text, 'OK');

    // Verify canonical RPC settlement was called
    assert.equal(adminClient._rpcCalls.length, 1);
    assert.equal(adminClient._writes.length, 0);
  });

  test('missing order in database returns HTTP 404', async () => {
    const signature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${signature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const adminClient = createMockAdminClient({ payment_invoices: [] });
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
    });

    assert.equal(response.status, 404);
  });

  test('gateway network failure during status inquiry returns HTTP 500 (retries enabled)', async () => {
    const signature = generateCallbackSignature(config.merchantCode, amount, orderId, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${amount}&merchantOrderId=${orderId}&signature=${signature}&resultCode=00&reference=${ref}&paymentCode=BC`;

    const invoice = createTestInvoice({
      merchant_order_id: orderId,
      amount: 600000,
      provider_reference: ref,
      tier_type: 'expert',
      order_kind: 'bundle',
    });

    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
    });

    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
      checkStatusFn: async () => ({
        success: false,
        errorType: 'NETWORK_ERROR',
        errorMessage: 'Connection timed out',
        status: 'UNKNOWN',
        requiresReview: true,
      }),
    });

    assert.equal(response.status, 500);
    const text = await response.text();
    assert.match(text, /temporary error/i);
  });

  test('non-POST HTTP method returns HTTP 405', async () => {
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'GET',
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, { config });
    assert.equal(response.status, 405);
  });
});
