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
  // Never read the host environment; test only an explicitly empty configuration.
  mod._compile('const process = { env: {} };\n' + compiled.outputText, filePath);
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
    fetchFn: async () => { throw new Error('Unexpected provider dispatch in offline test'); },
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

function generateCallbackSignature(merchantCode, amount, merchantOrderId, apiKey) {
  const stringToSign = `${merchantCode}${amount}${merchantOrderId}`;
  return crypto.createHmac('sha256', apiKey).update(stringToSign).digest('hex').toLowerCase();
}

function createMockAdminClient(options = {}) {
  const db = {
    payment_invoices: options.payment_invoices ? JSON.parse(JSON.stringify(options.payment_invoices)) : [],
    checkout_orders: options.checkout_orders ? JSON.parse(JSON.stringify(options.checkout_orders)) : [],
    video_access: options.video_access ? JSON.parse(JSON.stringify(options.video_access)) : [],
    enrollments: options.enrollments ? JSON.parse(JSON.stringify(options.enrollments)) : [],
    users: options.users ? JSON.parse(JSON.stringify(options.users)) : [],
  };

  const writes = [];
  const rpcCalls = [];

  const client = {
    _db: db,
    _writes: writes,
    _rpcCalls: rpcCalls,
    from: (table) => {
      assert.equal(table, 'payment_invoices', 'Legacy orders/notes/grants/roles/batches must never be queried');
      const state = {
        table,
        filters: {},
        selectedCols: '*',
      };

      const chain = {
        select: (cols) => {
          assert.equal(cols.replace(/\s/g, ''), 'contract_version,id,order_id,user_id,program_id,merchant_order_id,merchant_code,environment,currency,amount,provider_reference,channel_code,scope_hash,order_kind,tier_type');
          state.selectedCols = cols;
          return chain;
        },
        eq: (col, val) => {
          assert.equal(col, 'merchant_order_id');
          state.filters[col] = val;
          return chain;
        },
        maybeSingle: async () => {
          if (Object.hasOwn(options, 'invoiceResult')) return options.invoiceResult;
          if (options.dbError) {
            return { data: null, error: { message: options.dbError } };
          }
          const rows = db[table] || [];
          const match = rows.find((r) => {
            for (const [k, v] of Object.entries(state.filters)) {
              if (r[k] !== v) return false;
            }
            return true;
          });
          return { data: match ? { ...match } : null, error: null };
        },
        update: (payload) => {
          writes.push({ type: 'update', table, payload, filters: { ...state.filters } });
          return chain;
        },
        insert: async (data) => {
          writes.push({ type: 'insert', table, data });
          return { data, error: null };
        },
        upsert: async (data) => {
          writes.push({ type: 'upsert', table, data });
          return { data, error: null };
        },
      };

      return chain;
    },
    rpc: async (fnName, args) => {
      rpcCalls.push({ fnName, args });
      if (options.rpcHandler) {
        return options.rpcHandler(fnName, args);
      }
      if (options.rpcResult !== undefined) {
        return options.rpcResult;
      }
      return { data: null, error: { message: `RPC ${fnName} not found` } };
    },
  };

  return client;
}

function makeValidInvoiceRow(overrides = {}) {
  return {
    contract_version: 1,
    id: 'a0000000-0000-0000-0000-000000000010',
    order_id: 'b0000000-0000-0000-0000-000000000020',
    user_id: 'c0000000-0000-0000-0000-000000000030',
    program_id: 'd0000000-0000-0000-0000-000000000040',
    merchant_order_id: 'INV-ORD-20261105-001',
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

function makeValidRpcReceipt(invoice, authoritativeRef, overrides = {}) {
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
// SUITE: Task 1 Gateway Trust & Invoice Boundary Containment
// ----------------------------------------------------------------------------
describe('Task 1: Duitku Stored Invoice Boundary & RPC Settlement', () => {
  const config = createTestConfig();

  test('loads stored invoice from payment_invoices by merchant_order_id, executes RPC, and returns 200 OK', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async (fnName, args) => {
        assert.equal(fnName, 'settle_duitku_invoice_v1');
        assert.equal(args.p_invoice_id, invoice.id);
        assert.equal(args.p_order_id, invoice.order_id);
        assert.equal(args.p_merchant_order_id, invoice.merchant_order_id);
        assert.equal(args.p_reference, invoice.provider_reference);
        assert.equal(args.p_amount, invoice.amount);
        assert.equal(args.p_currency, 'IDR');
        assert.equal(args.p_merchant_code, invoice.merchant_code);
        assert.equal(args.p_environment, 'sandbox');
        assert.equal(args.p_scope_hash, invoice.scope_hash);
        assert.equal(args.p_status_code, '00');
        return { data: makeValidRpcReceipt(invoice, invoice.provider_reference), error: null };
      },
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
        assert.equal(input.merchantOrderId, invoice.merchant_order_id);
        assert.equal(input.expectedAmount, invoice.amount);
        assert.equal(input.expectedReference, invoice.provider_reference);
        return {
          success: true,
          statusCode: '00',
          statusMessage: 'SUCCESS',
          status: 'SUCCESS',
          isPaid: true,
          merchantOrderId: invoice.merchant_order_id,
          reference: invoice.provider_reference,
          amount: invoice.amount,
        };
      },
    });

    assert.equal(response.status, 200);
    const text = await response.text();
    assert.equal(text, 'OK');
    assert.equal(adminClient._rpcCalls.length, 1);
    assert.equal(adminClient._writes.length, 0, 'Must NOT perform any direct JS table writes');
  });

  test('missing invoice in payment_invoices returns HTTP 404 without leaking ID', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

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
    const text = await response.text();
    assert.doesNotMatch(text, new RegExp(invoice.merchant_order_id));
  });

  test('database error querying payment_invoices returns generic 500 without leaking raw DB error', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({ dbError: 'relation payment_invoices does not exist' });
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
    });

    assert.equal(response.status, 500);
    const text = await response.text();
    assert.doesNotMatch(text, /payment_invoices/i);
    assert.doesNotMatch(text, /relation/i);
  });

  test('stored invoice with invalid contract_version fails closed with HTTP 500', async () => {
    const invoice = makeValidInvoiceRow({ contract_version: 2 });
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
    });

    assert.equal(response.status, 500);
  });

  test('stored invoice with invalid scope_hash fails closed with HTTP 500', async () => {
    const invoice = makeValidInvoiceRow({ scope_hash: 'not-a-64-hex-hash' });
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
    });

    assert.equal(response.status, 500);
  });

  test('environment mismatch between invoice and config fails closed with HTTP 500', async () => {
    const invoice = makeValidInvoiceRow({ environment: 'production' });
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config, // config.environment is 'sandbox'
      adminClient,
    });

    assert.equal(response.status, 500);
  });

  test('merchant_code mismatch between invoice and config fails closed with HTTP 500', async () => {
    const invoice = makeValidInvoiceRow({ merchant_code: 'DIFF_MERCHANT' });
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
    });

    assert.equal(response.status, 500);
  });

  test('callback reference mismatch against stored invoice reference is rejected with HTTP 400', async () => {
    const invoice = makeValidInvoiceRow({ provider_reference: 'STORED-REF-100' });
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=DIFFERENT-REF&paymentCode=BC`;

    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, {
      config,
      adminClient,
    });

    assert.equal(response.status, 400);
  });

  test('NULL-ref direct-status recovery: stored ref NULL binds authoritative ref from status API', async () => {
    const invoice = makeValidInvoiceRow({ provider_reference: null }); // lost create ack
    const recoveredRef = 'DUITKU-REF-RECOVERED-999';
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${recoveredRef}&paymentCode=BC`;

    let rpcReferenceArg = null;
    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async (fnName, args) => {
        rpcReferenceArg = args.p_reference;
        return { data: makeValidRpcReceipt(invoice, recoveredRef), error: null };
      },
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
        assert.equal(input.merchantOrderId, invoice.merchant_order_id);
        assert.equal(input.expectedAmount, invoice.amount);
        return {
          success: true,
          statusCode: '00',
          statusMessage: 'SUCCESS',
          status: 'SUCCESS',
          isPaid: true,
          merchantOrderId: invoice.merchant_order_id,
          reference: recoveredRef,
          amount: invoice.amount,
        };
      },
    });

    assert.equal(response.status, 200);
    assert.equal(rpcReferenceArg, recoveredRef, 'RPC must receive authoritative recovered reference');
  });

  test('failed callback resultCode=01 STILL queries authoritative direct status and settles if status is SUCCESS', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    // Callback resultCode is 01 (failure), but direct status is authoritative 00 SUCCESS
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=01&reference=${invoice.provider_reference}&paymentCode=BC`;

    let rpcCalled = false;
    let statusCalled = false;
    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => {
        rpcCalled = true;
        return { data: makeValidRpcReceipt(invoice, invoice.provider_reference), error: null };
      },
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
        statusCalled = true;
        return {
          success: true,
          statusCode: '00',
          statusMessage: 'SUCCESS',
          status: 'SUCCESS',
          isPaid: true,
          merchantOrderId: invoice.merchant_order_id,
          reference: invoice.provider_reference,
          amount: invoice.amount,
        };
      },
    });

    assert.equal(response.status, 200);
    assert.equal(statusCalled, true, 'Status query MUST be invoked despite resultCode=01');
    assert.equal(rpcCalled, true, 'RPC settlement MUST be invoked when authoritative status is SUCCESS');
  });

  test('paid-marker still canonical repair/replay: calls status API and RPC, returns 200 OK without JS shortcut', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    let rpcCalled = false;
    let statusCalled = false;
    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => {
        rpcCalled = true;
        return {
          data: makeValidRpcReceipt(invoice, invoice.provider_reference, { replayed: true }),
          error: null,
        };
      },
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
        statusCalled = true;
        return {
          success: true,
          statusCode: '00',
          status: 'SUCCESS',
          isPaid: true,
          merchantOrderId: invoice.merchant_order_id,
          reference: invoice.provider_reference,
          amount: invoice.amount,
        };
      },
    });

    assert.equal(response.status, 200);
    assert.equal(statusCalled, true);
    assert.equal(rpcCalled, true, 'RPC must be called to verify canonical transaction replay');
    assert.equal(adminClient._writes.length, 0);
  });

  test('direct status pending/unknown results in NO grant and no RPC call', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    let rpcCalled = false;
    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => {
        rpcCalled = true;
        return { data: makeValidRpcReceipt(invoice, invoice.provider_reference), error: null };
      },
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
        success: true,
        statusCode: '01',
        status: 'PENDING',
        isPaid: false,
        merchantOrderId: invoice.merchant_order_id,
        reference: invoice.provider_reference,
        amount: invoice.amount,
      }),
    });

    assert.equal(response.status, 400);
    assert.equal(rpcCalled, false);
    assert.equal(adminClient._writes.length, 0);
  });

  test('exact needs_review receipt ACKs payment with 200 OK without claiming complete access', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => ({
        data: makeValidRpcReceipt(invoice, invoice.provider_reference, {
          fulfillment_status: 'needs_review',
          grants_complete: false,
          payment_recorded: true,
        }),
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
      checkStatusFn: async () => ({
        success: true,
        statusCode: '00',
        status: 'SUCCESS',
        isPaid: true,
        merchantOrderId: invoice.merchant_order_id,
        reference: invoice.provider_reference,
        amount: invoice.amount,
      }),
    });

    assert.equal(response.status, 200);
    const text = await response.text();
    assert.equal(text, 'OK');
  });

  test('contradictory RPC receipt (amount mismatch) fails closed with HTTP 500 without leaking details', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => ({
        data: makeValidRpcReceipt(invoice, invoice.provider_reference, {
          amount: 999999, // Mismatched amount in RPC receipt!
        }),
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
      checkStatusFn: async () => ({
        success: true,
        statusCode: '00',
        status: 'SUCCESS',
        isPaid: true,
        merchantOrderId: invoice.merchant_order_id,
        reference: invoice.provider_reference,
        amount: invoice.amount,
      }),
    });

    assert.equal(response.status, 500);
    const text = await response.text();
    assert.doesNotMatch(text, /999999/);
  });

  test('RPC data+error receipt fails closed with retryable HTTP 500', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => ({
        data: makeValidRpcReceipt(invoice, invoice.provider_reference),
        error: { message: 'unexpected internal error' }, // data + error contradiction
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
      checkStatusFn: async () => ({
        success: true,
        statusCode: '00',
        status: 'SUCCESS',
        isPaid: true,
        merchantOrderId: invoice.merchant_order_id,
        reference: invoice.provider_reference,
        amount: invoice.amount,
      }),
    });

    assert.equal(response.status, 500);
  });

  test('missing RPC function in database safely stops with retryable 500, no fallback writes', async () => {
    const invoice = makeValidInvoiceRow();
    const signature = generateCallbackSignature(config.merchantCode, invoice.amount, invoice.merchant_order_id, config.apiKey);
    const formBody = `merchantCode=${config.merchantCode}&amount=${invoice.amount}&merchantOrderId=${invoice.merchant_order_id}&signature=${signature}&resultCode=00&reference=${invoice.provider_reference}&paymentCode=BC`;

    const adminClient = createMockAdminClient({
      payment_invoices: [invoice],
      rpcHandler: async () => ({
        data: null,
        error: { message: 'function settle_duitku_invoice_v1 does not exist' },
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
      checkStatusFn: async () => ({
        success: true,
        statusCode: '00',
        status: 'SUCCESS',
        isPaid: true,
        merchantOrderId: invoice.merchant_order_id,
        reference: invoice.provider_reference,
        amount: invoice.amount,
      }),
    });

    assert.equal(response.status, 500);
    const text = await response.text();
    assert.doesNotMatch(text, /settle_duitku_invoice_v1/);
    assert.equal(adminClient._writes.length, 0, 'Must NOT perform any direct JS table writes when RPC missing');
  });

  test('bounded body stream rejects oversized payloads (>16KB) early', async () => {
    const oversizedBody = 'merchantCode=D12345&data=' + 'x'.repeat(17 * 1024);
    const request = new Request('https://example.com/api/webhooks/duitku', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: oversizedBody,
    });

    const response = await webhookRoute.handleDuitkuWebhook(request, { config });
    assert.ok(response.status === 413 || response.status === 400);
  });

  test('default webhook config does not invent URLs or credentials when env vars absent', () => {
    const defaultConfig = webhookRoute.getDuitkuWebhookConfig();
    assert.equal(defaultConfig.callbackUrl, '');
    assert.equal(defaultConfig.returnUrl, '');
    assert.equal(defaultConfig.merchantCode, '');
    assert.equal(defaultConfig.apiKey, '');
    assert.equal(defaultConfig.environment, undefined, 'Missing environment must not silently choose sandbox');
  });
});

function callbackRequest(invoice, fields = {}) {
  const values = {
    merchantCode: TEST_MERCHANT_CODE,
    amount: String(invoice.amount),
    merchantOrderId: invoice.merchant_order_id,
    reference: invoice.provider_reference || 'RECOVERED-REF',
    resultCode: '00',
    paymentCode: 'BC',
    ...fields,
  };
  values.signature = fields.signature ?? generateCallbackSignature(
    values.merchantCode, values.amount, values.merchantOrderId, TEST_API_KEY
  );
  return new Request('https://checkout.test/api/webhooks/duitku', {
    method: 'POST', body: new URLSearchParams(values),
  });
}

function paidStatus(invoice, overrides = {}) {
  return {
    success: true, isPaid: true, status: 'SUCCESS', statusCode: '00',
    merchantOrderId: invoice.merchant_order_id,
    reference: invoice.provider_reference || 'RECOVERED-REF', amount: invoice.amount,
    ...overrides,
  };
}

// Each case catches a missing guard in the REAL route or fulfillment module.
// These doubles prove boundary behavior, NOT SQL atomicity or real provider payment.
describe('Task 1 continuation: strict receipt and stream regressions', () => {
  for (const value of [1, 'true', undefined, false]) {
    test(`status success=${String(value)} cannot dispatch settlement`, async () => {
      const invoice = makeValidInvoiceRow();
      const adminClient = createMockAdminClient({ payment_invoices: [invoice],
        rpcResult: { data: makeValidRpcReceipt(invoice, invoice.provider_reference), error: null } });
      const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
        config: createTestConfig(), adminClient,
        checkStatusFn: async () => paidStatus(invoice, { success: value }),
      });
      assert.notEqual(response.status, 200);
      assert.equal(adminClient._rpcCalls.length, 0);
    });
  }

  for (const patch of [
    { isPaid: 'true' }, { isPaid: undefined }, { status: undefined }, { statusCode: 0 },
    { status: 'UNKNOWN' }, { amount: '500000' }, { amount: 1 },
    { merchantOrderId: 'OTHER' }, { reference: 'OTHER' }, { reference: undefined },
  ]) {
    test(`status contradiction ${JSON.stringify(patch)} cannot dispatch settlement`, async () => {
      const invoice = makeValidInvoiceRow();
      const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
      const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
        config: createTestConfig(), adminClient,
        checkStatusFn: async () => paidStatus(invoice, patch),
      });
      assert.notEqual(response.status, 200);
      assert.equal(adminClient._rpcCalls.length, 0);
      assert.equal(adminClient._writes.length, 0);
    });
  }

  for (const patch of [
    { contract_version: '1' }, { id: 'bad-id' }, { order_id: null }, { user_id: undefined },
    { program_id: 'legacy-slug' }, { amount: 0 }, { amount: 1.5 }, { amount: Number.MAX_SAFE_INTEGER + 1 },
    { currency: 'USD' }, { provider_reference: '' }, { scope_hash: undefined },
    { order_kind: 'modular', tier_type: 'expert' }, { order_kind: 'bundle', tier_type: 'junior' },
    { merchant_order_id: 'x'.repeat(51) }, { merchant_order_id: ' padded ' },
  ]) {
    test(`invalid stored invoice ${JSON.stringify(patch)} stops before status`, async () => {
      const invoice = makeValidInvoiceRow(patch);
      const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
      let statusCalls = 0;
      const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
        config: createTestConfig(), adminClient,
        checkStatusFn: async () => { statusCalls++; return paidStatus(invoice); },
      });
      assert.notEqual(response.status, 200);
      assert.equal(statusCalls, 0);
      assert.equal(adminClient._rpcCalls.length, 0);
    });
  }

  for (const channel of ['', 'SP', 'VC']) {
    test(`callback channel '${channel}' cannot substitute for stored BC`, async () => {
      const invoice = makeValidInvoiceRow();
      const adminClient = createMockAdminClient({ payment_invoices: [invoice],
        rpcResult: { data: makeValidRpcReceipt(invoice, invoice.provider_reference), error: null } });
      let statusCalls = 0;
      const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice, { paymentCode: channel }), {
        config: createTestConfig(), adminClient,
        checkStatusFn: async () => { statusCalls++; return paidStatus(invoice); },
      });
      assert.equal(response.status, 400);
      assert.equal(statusCalls, 0);
      assert.equal(adminClient._rpcCalls.length, 0);
    });
  }

  for (const envelope of [
    invoice => ({ data: invoice }),
    invoice => ({ data: invoice, error: { message: 'private-db-trace' } }),
    invoice => ({ data: [invoice], error: null }),
    () => ({ data: undefined, error: null }),
    () => null,
  ]) {
    test(`invoice envelope must have explicit null error and object data: ${envelope.toString()}`, async () => {
      const invoice = makeValidInvoiceRow();
      const adminClient = createMockAdminClient({ invoiceResult: envelope(invoice) });
      let statusCalls = 0;
      const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
        config: createTestConfig(), adminClient,
        checkStatusFn: async () => { statusCalls++; return paidStatus(invoice); },
      });
      assert.equal(response.status, 500);
      assert.equal(statusCalls, 0);
      assert.equal(adminClient._rpcCalls.length, 0);
      assert.doesNotMatch(await response.text(), /private-db-trace/);
    });
  }

  test('paid/access_granted markers cannot bypass status and missing canonical settlement', async () => {
    const invoice = makeValidInvoiceRow({ status: 'paid', access_granted: true });
    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    let statusCalls = 0;
    const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice, { resultCode: '01' }), {
      config: createTestConfig(), adminClient,
      checkStatusFn: async () => { statusCalls++; return paidStatus(invoice); },
    });
    assert.equal(response.status, 500);
    assert.equal(statusCalls, 1);
    assert.equal(adminClient._rpcCalls.length, 1);
    assert.equal(adminClient._writes.length, 0);
  });

  for (const configPatch of [
    { environment: undefined }, { environment: 'invalid' }, { callbackUrl: '' },
    { returnUrl: 'javascript:alert(1)' }, { allowedChannels: null }, { allowedChannels: { BC: 'card' } },
    { environment: 'production', allowProduction: false },
  ]) {
    test(`invalid config ${JSON.stringify(configPatch)} fails without provider dispatch`, async () => {
      const invoice = makeValidInvoiceRow();
      const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
      let statusCalls = 0;
      const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
        config: createTestConfig(configPatch), adminClient,
        checkStatusFn: async () => { statusCalls++; return paidStatus(invoice); },
      });
      assert.equal(response.status, 500);
      assert.equal(statusCalls, 0);
      assert.equal(adminClient._rpcCalls.length, 0);
    });
  }

  test('admin client initialization failure returns generic response instead of escaping', async () => {
    const invoice = makeValidInvoiceRow();
    let statusCalls = 0;
    const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
      config: createTestConfig(),
      checkStatusFn: async () => { statusCalls++; return paidStatus(invoice); },
    });
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /Real Supabase|admin client cannot|unit tests/);
    assert.equal(statusCalls, 0);
  });

  test('status inquiry throw is generic and never settles', async () => {
    const invoice = makeValidInvoiceRow();
    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
      config: createTestConfig(), adminClient,
      checkStatusFn: async () => { throw new Error('secret-provider-trace'); },
    });
    assert.equal(response.status, 500);
    assert.doesNotMatch(await response.text(), /secret-provider-trace/);
    assert.equal(adminClient._rpcCalls.length, 0);
  });

  test('NULL-reference recovery refuses callback-only authority', async () => {
    const invoice = makeValidInvoiceRow({ provider_reference: null });
    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
      config: createTestConfig(), adminClient,
      checkStatusFn: async () => paidStatus(invoice, { reference: 'DIFFERENT-DIRECT-REF' }),
    });
    assert.notEqual(response.status, 200);
    assert.equal(adminClient._rpcCalls.length, 0);
  });

  const badReceiptPatches = [
    { contract_version: '1' }, { invoice_id: 'wrong' }, { order_id: 'wrong' },
    { user_id: 'wrong' }, { program_id: 'wrong' }, { merchant_order_id: 'wrong' },
    { reference: 'wrong' }, { amount: '500000' }, { currency: 'USD' },
    { merchant_code: 'wrong' }, { environment: 'production' }, { scope_hash: 'f'.repeat(64) },
    { order_kind: 'modular' }, { tier_type: 'complete' }, { payment_recorded: 1 },
    { grants_complete: 'true' }, { grants_complete: false }, { replayed: 'false' },
    { settlement_event_id: undefined }, { outbox_event_id: 'wrong' },
    { fulfillment_status: 'needs_review', grants_complete: true },
    { fulfillment_status: 'unknown' },
  ];
  for (const patch of badReceiptPatches) {
    test(`malformed RPC receipt ${JSON.stringify(patch)} is retryable without fallback`, async () => {
      const invoice = makeValidInvoiceRow();
      const adminClient = createMockAdminClient({
        rpcResult: { data: makeValidRpcReceipt(invoice, invoice.provider_reference, patch), error: null },
      });
      const result = await fulfillment.fulfillDuitkuOrder(invoice, invoice.provider_reference, { adminClient });
      assert.equal(result.success, false);
      assert.equal(result.retryable, true);
      assert.equal(adminClient._rpcCalls.length, 1);
      assert.equal(adminClient._writes.length, 0);
    });
  }

  for (const envelope of [
    receipt => ({ data: receipt }),
    receipt => ({ data: receipt, error: { message: 'private-rpc-trace' } }),
    receipt => ({ data: [receipt], error: null }),
    () => ({ data: null, error: null }),
    () => undefined,
    () => { throw new Error('private-rpc-trace-lost-ack'); },
  ]) {
    test(`uncertain RPC acknowledgment is retryable: ${envelope.toString()}`, async () => {
      const invoice = makeValidInvoiceRow();
      const adminClient = createMockAdminClient({ rpcHandler: async () => envelope(makeValidRpcReceipt(invoice, invoice.provider_reference)) });
      const result = await fulfillment.fulfillDuitkuOrder(invoice, invoice.provider_reference, { adminClient });
      assert.equal(result.success, false);
      assert.equal(result.retryable, true);
      assert.equal(adminClient._rpcCalls.length, 1, 'Do not redispatch after uncertain acknowledgment');
      assert.equal(adminClient._writes.length, 0);
      assert.doesNotMatch(result.error, /private-rpc-trace/);
    });
  }

  test('replayed needs_review remains explicit needs_review, never already_paid', async () => {
    const invoice = makeValidInvoiceRow();
    const adminClient = createMockAdminClient({ rpcResult: { data: makeValidRpcReceipt(invoice, invoice.provider_reference, {
      replayed: true, fulfillment_status: 'needs_review', grants_complete: false,
    }), error: null } });
    const result = await fulfillment.fulfillDuitkuOrder(invoice, invoice.provider_reference, { adminClient });
    assert.equal(result.success, true);
    assert.equal(result.outcome, 'needs_review');
    assert.equal(result.paymentRecorded, true);
    assert.equal(result.grantsComplete, false);
  });

  test('fulfillment refuses authoritative reference contradicting stored reference before RPC', async () => {
    const invoice = makeValidInvoiceRow();
    const adminClient = createMockAdminClient({ rpcResult: { data: makeValidRpcReceipt(invoice, 'WRONG'), error: null } });
    const result = await fulfillment.fulfillDuitkuOrder(invoice, 'WRONG', { adminClient });
    assert.equal(result.success, false);
    assert.equal(adminClient._rpcCalls.length, 0);
  });

  test('valid modular context uses only RPC; legacy notes, roles, paid flags and clock do not authorize writes', async () => {
    const invoice = makeValidInvoiceRow({ order_kind: 'modular', tier_type: 'junior',
      notes: '[Batch: 11111111-0000-0000-0000-000000000001]', status: 'paid', access_granted: true });
    const adminClient = createMockAdminClient({ payment_invoices: [invoice],
      rpcResult: { data: makeValidRpcReceipt(invoice, invoice.provider_reference), error: null } });
    const result = await fulfillment.fulfillDuitkuOrder(invoice, invoice.provider_reference, {
      adminClient, now: () => { throw new Error('JS clock must not be used'); },
    });
    assert.equal(result.success, true);
    assert.equal(result.isModular, true);
    assert.equal(adminClient._rpcCalls.length, 1);
    assert.equal(adminClient._writes.length, 0);
  });

  test('bounded stream cancels without reading the rest or calling unbounded text()', async () => {
    let reads = 0, cancelled = false;
    const request = { method: 'POST', body: { getReader: () => ({
      read: async () => { reads++; if (reads > 2) throw new Error('Overread'); return { done: false, value: new Uint8Array(9000) }; },
      cancel: async () => { cancelled = true; }, releaseLock: () => {},
    }) }, text: async () => { throw new Error('Unbounded text must not run'); } };
    const response = await webhookRoute.handleDuitkuWebhook(request, { config: createTestConfig() });
    assert.equal(response.status, 413);
    assert.equal(reads, 2);
    assert.equal(cancelled, true);
  });

  test('request without readable stream never falls back to text()', async () => {
    let textCalls = 0;
    const response = await webhookRoute.handleDuitkuWebhook({ method: 'POST', body: null,
      text: async () => { textCalls++; return ''; } }, { config: createTestConfig() });
    assert.equal(response.status, 400);
    assert.equal(textCalls, 0);
  });

  test('invalid UTF8 bytes return controlled 400 rather than throwing', async () => {
    const request = new Request('https://checkout.test/webhook', { method: 'POST', body: new Uint8Array([0xff]) });
    const response = await webhookRoute.handleDuitkuWebhook(request, { config: createTestConfig() });
    assert.equal(response.status, 400);
  });

  test('default missing config stops without status or settlement', async () => {
    const invoice = makeValidInvoiceRow();
    const adminClient = createMockAdminClient({ payment_invoices: [invoice] });
    let statusCalls = 0;
    const response = await webhookRoute.handleDuitkuWebhook(callbackRequest(invoice), {
      adminClient, checkStatusFn: async () => { statusCalls++; return paidStatus(invoice); },
    });
    assert.notEqual(response.status, 200);
    assert.equal(statusCalls, 0);
    assert.equal(adminClient._rpcCalls.length, 0);
  });
});
