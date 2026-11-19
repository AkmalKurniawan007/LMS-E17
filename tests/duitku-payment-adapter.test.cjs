const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');
const ts = require('typescript');

// Load target TypeScript module in isolated Node environment without external dependencies
const targetFile = path.resolve(__dirname, '../src/lib/payments/duitku.server.ts');
const source = fs.readFileSync(targetFile, 'utf8');

const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  reportDiagnostics: true,
});
assert.equal((compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);

const testModule = new Module(targetFile, module);
testModule.filename = targetFile;
testModule.paths = module.paths;
testModule.require = (reqPath) => {
  if (reqPath === 'server-only') return {};
  if (reqPath === 'node:crypto' || reqPath === 'crypto') return crypto;
  throw new Error(`Unexpected import '${reqPath}' in isolated test environment`);
};
testModule._compile(compiled.outputText, targetFile);

const adapter = testModule.exports;

// Shared test fixtures
const TEST_MERCHANT_CODE = 'D12345';
const TEST_API_KEY = 'secret-test-api-key-duitku-sandbox-1234567890';
const TEST_CALLBACK_URL = 'https://example.com/api/webhooks/duitku';
const TEST_RETURN_URL = 'https://example.com/checkout/return';

function createValidConfig(overrides = {}) {
  return {
    merchantCode: TEST_MERCHANT_CODE,
    apiKey: TEST_API_KEY,
    environment: 'sandbox',
    callbackUrl: TEST_CALLBACK_URL,
    returnUrl: TEST_RETURN_URL,
    allowedChannels: {
      BC: 'va',
      BR: 'va',
      M2: 'va',
      SP: 'qris',
      NQ: 'qris',
    },
    ...overrides,
  };
}

describe('1. HMAC Signature Vectors & Formula Verification', () => {
  test('inquiry signature formula: merchantCode + merchantOrderId + paymentAmount', () => {
    const merchantCode = 'D9999';
    const orderId = 'ORD-2026-001';
    const amount = 150000;
    const apiKey = 'testkey123';

    const expectedStringToSign = `${merchantCode}${orderId}${amount}`;
    const expectedHmac = crypto.createHmac('sha256', apiKey).update(expectedStringToSign).digest('hex').toLowerCase();

    const actual = adapter.computeInquirySignature(merchantCode, orderId, amount, apiKey);
    assert.equal(actual, expectedHmac);
    assert.equal(actual.length, 64);
  });

  test('callback signature formula: merchantCode + amount + merchantOrderId (order differs from inquiry)', () => {
    const merchantCode = 'D9999';
    const orderId = 'ORD-2026-001';
    const amount = '150000';
    const apiKey = 'testkey123';

    // In callback: amount precedes merchantOrderId
    const callbackStringToSign = `${merchantCode}${amount}${merchantOrderId = orderId}`;
    const expectedHmac = crypto.createHmac('sha256', apiKey).update(callbackStringToSign).digest('hex').toLowerCase();

    const actual = adapter.computeCallbackSignature(merchantCode, amount, orderId, apiKey);
    assert.equal(actual, expectedHmac);

    // Assert that invoice signature parameter order produces a different signature
    const invoiceOrderHmac = adapter.computeInquirySignature(merchantCode, orderId, Number(amount), apiKey);
    assert.notEqual(actual, invoiceOrderHmac, 'Callback signature formula MUST differ from inquiry signature parameter order');
  });

  test('status signature formula: merchantCode + merchantOrderId', () => {
    const merchantCode = 'D9999';
    const orderId = 'ORD-2026-001';
    const apiKey = 'testkey123';

    const expectedStringToSign = `${merchantCode}${orderId}`;
    const expectedHmac = crypto.createHmac('sha256', apiKey).update(expectedStringToSign).digest('hex').toLowerCase();

    const actual = adapter.computeStatusSignature(merchantCode, orderId, apiKey);
    assert.equal(actual, expectedHmac);
    assert.equal(actual.length, 64);
  });

  test('rejects 32-character MD5 signatures as obsolete', () => {
    const md5Sig = '497fbf783f6d17d4b1e1ef468917bdc8'; // 32 hex chars MD5
    const validHmac = crypto.createHmac('sha256', 'key').update('data').digest('hex');

    assert.equal(adapter.safeTimingCompareHex(md5Sig, validHmac), false);
    assert.equal(adapter.safeTimingCompareHex(md5Sig, md5Sig), false, 'MD5 length must fail 64-char hex check');
  });

  test('timing-safe comparison rejects invalid lengths, non-hex, and mismatches', () => {
    const sigA = crypto.createHmac('sha256', 'key1').update('data').digest('hex');
    const sigB = crypto.createHmac('sha256', 'key2').update('data').digest('hex');

    assert.equal(adapter.safeTimingCompareHex(sigA, sigA), true);
    assert.equal(adapter.safeTimingCompareHex(sigA, sigB), false);
    assert.equal(adapter.safeTimingCompareHex(sigA.slice(0, 63), sigA.slice(0, 63)), false);
    assert.equal(adapter.safeTimingCompareHex(sigA + '0', sigA + '0'), false);
    assert.equal(adapter.safeTimingCompareHex('z'.repeat(64), sigA), false);
  });
});

describe('2. Amount & Input Validation Bounds', () => {
  test('isValidIdrAmount accepts positive safe integers only', () => {
    assert.equal(adapter.isValidIdrAmount(1), true);
    assert.equal(adapter.isValidIdrAmount(50000), true);
    assert.equal(adapter.isValidIdrAmount(Number.MAX_SAFE_INTEGER), true);

    // Rejects decimals / floats
    assert.equal(adapter.isValidIdrAmount(100.5), false);
    assert.equal(adapter.isValidIdrAmount(50000.01), false);
    // Rejects zero / negative
    assert.equal(adapter.isValidIdrAmount(0), false);
    assert.equal(adapter.isValidIdrAmount(-1000), false);
    // Rejects non-numbers / special values
    assert.equal(adapter.isValidIdrAmount(NaN), false);
    assert.equal(adapter.isValidIdrAmount(Infinity), false);
    assert.equal(adapter.isValidIdrAmount(-Infinity), false);
    assert.equal(adapter.isValidIdrAmount('50000'), false);
    assert.equal(adapter.isValidIdrAmount(null), false);
  });

  test('parseCanonicalIdrString rejects ambiguous representations', () => {
    assert.equal(adapter.parseCanonicalIdrString('50000'), 50000);
    assert.equal(adapter.parseCanonicalIdrString('1'), 1);

    // Rejects leading zeros (e.g. '0100')
    assert.equal(adapter.parseCanonicalIdrString('0100'), null);
    assert.equal(adapter.parseCanonicalIdrString('0'), null);

    // Rejects exponents, signs, whitespace, decimals
    assert.equal(adapter.parseCanonicalIdrString('1e5'), null);
    assert.equal(adapter.parseCanonicalIdrString('+50000'), null);
    assert.equal(adapter.parseCanonicalIdrString('-50000'), null);
    assert.equal(adapter.parseCanonicalIdrString(' 50000 '), null);
    assert.equal(adapter.parseCanonicalIdrString('50000.00'), null);
    assert.equal(adapter.parseCanonicalIdrString('50,000'), null);
    assert.equal(adapter.parseCanonicalIdrString('50000IDR'), null);
  });

  test('validateTrustedUrl strictly enforces protocol, host, and userinfo bounds', () => {
    // Valid HTTPS
    assert.equal(adapter.validateTrustedUrl('https://example.com/callback').ok, true);
    // Localhost HTTP allowed for local test/dev
    assert.equal(adapter.validateTrustedUrl('http://localhost:3000/callback').ok, true);
    assert.equal(adapter.validateTrustedUrl('http://127.0.0.1:3000/callback').ok, true);

    // Insecure HTTP on public domain rejected
    assert.equal(adapter.validateTrustedUrl('http://example.com/callback').ok, false);
    // Disallowed protocols
    assert.equal(adapter.validateTrustedUrl('javascript:alert(1)').ok, false);
    assert.equal(adapter.validateTrustedUrl('data:text/html,test').ok, false);
    // Userinfo credentials rejected
    assert.equal(adapter.validateTrustedUrl('https://admin:secret@example.com/callback').ok, false);
    // Oversized URL rejected (> 255 chars)
    const longUrl = 'https://example.com/' + 'a'.repeat(250);
    assert.equal(adapter.validateTrustedUrl(longUrl).ok, false);
  });

  test('validateProviderPaymentUrl restricts paymentUrl origin to hardcoded provider origin', () => {
    assert.equal(adapter.validateProviderPaymentUrl('https://sandbox.duitku.com/topup/topupdirectv2.aspx?ref=123', 'sandbox'), true);
    assert.equal(adapter.validateProviderPaymentUrl('https://passport.duitku.com/topup/topupdirectv2.aspx?ref=123', 'production'), true);

    // Mismatched origins or foreign domains rejected
    assert.equal(adapter.validateProviderPaymentUrl('https://malicious.com/topup?ref=123', 'sandbox'), false);
    assert.equal(adapter.validateProviderPaymentUrl('https://passport.duitku.com/topup?ref=123', 'sandbox'), false);
    assert.equal(adapter.validateProviderPaymentUrl('https://sandbox.duitku.com/topup?ref=123', 'production'), false);
  });
});

describe('3. Channel Allowlist & Method Restriction (QRIS + VA ONLY)', () => {
  test('rejects credit card VC even if caller attempts to classify it as VA', async () => {
    const config = createValidConfig({
      allowedChannels: {
        VC: 'va', // Unauthorized attempt to treat Credit Card as VA
      },
    });

    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-001',
      paymentAmount: 50000,
      paymentMethod: 'VC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'DISALLOWED_CHANNEL');
    assert.match(res.errorMessage, /not a recognized Duitku Virtual Account channel/);
  });

  test('rejects unconfigured payment method outside server config', async () => {
    const config = createValidConfig({
      allowedChannels: {
        BC: 'va', // only BCA enabled
      },
    });

    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-002',
      paymentAmount: 50000,
      paymentMethod: 'BR', // BRIVA is valid VA, but NOT enabled in this server config
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'DISALLOWED_CHANNEL');
    assert.match(res.errorMessage, /not enabled in server channel configuration/);
  });

  test('accepts valid VA and QRIS channels in allowlist', async () => {
    let capturedBody = null;
    const mockFetch = async (url, options) => {
      capturedBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          statusCode: '00',
          statusMessage: 'SUCCESS',
          reference: 'REF-12345',
          merchantCode: TEST_MERCHANT_CODE,
          amount: '50000',
          vaNumber: '7007014001444348',
        }),
      };
    };

    const config = createValidConfig({ fetchFn: mockFetch });

    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-003',
      paymentAmount: 50000,
      paymentMethod: 'BC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, true);
    assert.equal(res.channelType, 'va');
    assert.equal(res.vaNumber, '7007014001444348');
    assert.equal(capturedBody.paymentMethod, 'BC');
  });
});

describe('4. Environment & SSRF Protection', () => {
  test('production mode is disabled by default unless allowProduction is explicitly true', async () => {
    const prodConfigWithoutOptIn = createValidConfig({
      environment: 'production',
      allowProduction: false,
    });

    const res = await adapter.createInvoice(prodConfigWithoutOptIn, {
      merchantOrderId: 'ORD-PROD-001',
      paymentAmount: 50000,
      paymentMethod: 'BC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'CONFIG_ERROR');
    assert.match(res.errorMessage, /explicit allowProduction opt-in/);
  });

  test('production dispatches to passport.duitku.com when explicitly enabled', async () => {
    let capturedUrl = null;
    let capturedRedirect = null;
    const mockFetch = async (url, options) => {
      capturedUrl = url;
      capturedRedirect = options.redirect;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          statusCode: '00',
          statusMessage: 'SUCCESS',
          reference: 'REF-PROD',
          merchantCode: TEST_MERCHANT_CODE,
          amount: '50000',
          vaNumber: '7007014001444348',
        }),
      };
    };

    const prodConfig = createValidConfig({
      environment: 'production',
      allowProduction: true,
      fetchFn: mockFetch,
    });

    const res = await adapter.createInvoice(prodConfig, {
      merchantOrderId: 'ORD-PROD-002',
      paymentAmount: 50000,
      paymentMethod: 'BC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, true);
    assert.equal(capturedUrl, 'https://passport.duitku.com/webapi/api/merchant/v2/inquiry');
    assert.equal(capturedRedirect, 'manual', 'redirect MUST be manual to prevent credential leakage');
  });

  test('sandbox dispatches to sandbox.duitku.com', async () => {
    let capturedUrl = null;
    const mockFetch = async (url, options) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          statusCode: '00',
          statusMessage: 'SUCCESS',
          reference: 'REF-SBX',
          merchantCode: TEST_MERCHANT_CODE,
          amount: '50000',
          vaNumber: '7007014001444348',
        }),
      };
    };

    const sbxConfig = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(sbxConfig, {
      merchantOrderId: 'ORD-SBX-001',
      paymentAmount: 50000,
      paymentMethod: 'BC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, true);
    assert.equal(capturedUrl, 'https://sandbox.duitku.com/webapi/api/merchant/v2/inquiry');
  });
});

describe('5. Invoice Creation (createInvoice)', () => {
  test('rejects customerVaName exceeding 20 characters (Duitku banking limit)', async () => {
    const config = createValidConfig();
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-VA-NAME-1',
      paymentAmount: 50000,
      paymentMethod: 'BC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso Prawirodihardjo', // 28 chars
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'VALIDATION_ERROR');
    assert.match(res.errorMessage, /customerVaName.*exceed 20 characters/);
  });

  test('rejects merchantOrderId exceeding 50 characters or containing invalid characters', async () => {
    const config = createValidConfig();
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'a'.repeat(51),
      paymentAmount: 50000,
      paymentMethod: 'BC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'VALIDATION_ERROR');
  });

  test('rejects itemDetails sum mismatch against paymentAmount', async () => {
    const config = createValidConfig();
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-ITEMS-1',
      paymentAmount: 50000,
      paymentMethod: 'BC',
      productDetails: 'Course enrollment',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
      itemDetails: [
        { name: 'Module A', price: 20000, quantity: 1 },
        { name: 'Module B', price: 20000, quantity: 1 }, // sum = 40000 != 50000
      ],
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'VALIDATION_ERROR');
    assert.match(res.errorMessage, /itemDetails sum \(40000\) does not match paymentAmount \(50000\)/);
  });

  test('QRIS invoice succeeds and requires qrString or valid paymentUrl', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        statusCode: '00',
        statusMessage: 'SUCCESS',
        reference: 'REF-QRIS-01',
        merchantCode: TEST_MERCHANT_CODE,
        amount: '100000',
        qrString: '00020101021226660014ID.DANA.WWW...',
        paymentUrl: 'https://sandbox.duitku.com/topup/topupdirectv2.aspx?ref=REF-QRIS-01',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-QRIS-001',
      paymentAmount: 100000,
      paymentMethod: 'SP',
      productDetails: 'Package 2 Bundle',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, true);
    assert.equal(res.statusCode, '00');
    assert.equal(res.channelType, 'qris');
    assert.equal(res.qrString, '00020101021226660014ID.DANA.WWW...');
    assert.equal(res.paymentUrl, 'https://sandbox.duitku.com/topup/topupdirectv2.aspx?ref=REF-QRIS-01');
  });

  test('statusCode 00 denotes invoice CREATED, NOT paid', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        statusCode: '00',
        statusMessage: 'SUCCESS',
        reference: 'REF-INVOICE-01',
        merchantCode: TEST_MERCHANT_CODE,
        amount: '100000',
        vaNumber: '7007014001444348',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-INV-001',
      paymentAmount: 100000,
      paymentMethod: 'BC',
      productDetails: 'Package 1',
      email: 'buyer@example.com',
      customerVaName: 'Budi Santoso',
    });

    assert.equal(res.success, true);
    assert.equal(res.statusCode, '00');
    // Result object has no 'isPaid' or 'grantDecision' field, proving invoice creation != payment receipt
    assert.equal(res.isPaid, undefined);
  });

  test('network throw / timeout flags requiresReview: true and prevents blind retry', async () => {
    let callCount = 0;
    const mockFetch = async () => {
      callCount++;
      const err = new Error('Connection reset by peer');
      err.name = 'AbortError';
      throw err;
    };

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-TIMEOUT-001',
      paymentAmount: 100000,
      paymentMethod: 'BC',
      productDetails: 'Course',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'AMBIGUOUS_ERROR');
    assert.equal(res.requiresReview, true, 'Network/timeout failure must be marked ambiguous/requiresReview');
    assert.equal(callCount, 1, 'Adapter must NOT execute automatic blind retries');
  });

  test('malformed JSON response flags requiresReview: true', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error('Unexpected token < in JSON at position 0');
      },
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-BAD-JSON',
      paymentAmount: 100000,
      paymentMethod: 'BC',
      productDetails: 'Course',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'AMBIGUOUS_ERROR');
    assert.equal(res.requiresReview, true);
  });

  test('provider HTTP 400 failure returns PROVIDER_ERROR without ambiguity or leak', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 400,
      json: async () => ({
        statusCode: '99',
        statusMessage: 'Customer account suspended',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-400-ERR',
      paymentAmount: 100000,
      paymentMethod: 'BC',
      productDetails: 'Course',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'PROVIDER_ERROR');
    assert.equal(res.requiresReview, false);
    assert.match(res.errorMessage, /Customer account suspended/);
  });

  test('provider missing reference flags requiresReview: true', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        statusCode: '00',
        statusMessage: 'SUCCESS',
        merchantCode: TEST_MERCHANT_CODE,
        amount: '100000',
        reference: '', // missing!
        vaNumber: '7007014001444348',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-NO-REF',
      paymentAmount: 100000,
      paymentMethod: 'BC',
      productDetails: 'Course',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'AMBIGUOUS_ERROR');
    assert.equal(res.requiresReview, true);
  });

  test('provider inquiry merchantCode mismatch flags requiresReview: true', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        statusCode: '00',
        statusMessage: 'SUCCESS',
        merchantCode: 'WRONG_MERCHANT',
        amount: '100000',
        reference: 'REF-1',
        vaNumber: '7007014001444348',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-WRONG-MC',
      paymentAmount: 100000,
      paymentMethod: 'BC',
      productDetails: 'Course',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'PROVIDER_ERROR');
    assert.equal(res.requiresReview, true);
  });
});

describe('6. Callback Parsing & Verification (verifyCallback)', () => {
  test('rejects duplicate form keys (fail-closed parameter pollution protection)', () => {
    const config = createValidConfig();
    // Raw body contains duplicate merchantOrderId
    const duplicateBody = 'merchantCode=D12345&amount=50000&merchantOrderId=ord-1&merchantOrderId=ord-2&signature=abc';

    const res = adapter.verifyCallback(config, duplicateBody, {
      merchantOrderId: 'ord-1',
      amount: 50000,
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'MALFORMED_PAYLOAD');
    assert.match(res.errorMessage, /Duplicate key detected/);
  });

  test('URLSearchParams with duplicate keys fails closed', () => {
    const config = createValidConfig();
    const params = new URLSearchParams();
    params.append('merchantCode', TEST_MERCHANT_CODE);
    params.append('amount', '50000');
    params.append('amount', '60000'); // duplicate key
    params.append('merchantOrderId', 'ord-1');

    const res = adapter.verifyCallback(config, params, {
      merchantOrderId: 'ord-1',
      amount: 50000,
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'MALFORMED_PAYLOAD');
    assert.match(res.errorMessage, /Duplicate key detected/);
  });

  test('oversized callback body (>16KB) fails closed', () => {
    const config = createValidConfig();
    const oversizedBody = 'param=' + 'x'.repeat(16385);

    const res = adapter.verifyCallback(config, oversizedBody, {
      merchantOrderId: 'ord-1',
      amount: 50000,
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'MALFORMED_PAYLOAD');
    assert.match(res.errorMessage, /exceeds maximum allowed byte length/);
  });

  test('verifies valid callback with exact HMAC-SHA256 and expected bindings', () => {
    const config = createValidConfig();
    const orderId = 'ORD-CB-001';
    const amount = '75000';
    const ref = 'REF-CB-123';
    const method = 'BC';

    // Callback formula: merchantCode + amount + merchantOrderId
    const sig = adapter.computeCallbackSignature(TEST_MERCHANT_CODE, amount, orderId, TEST_API_KEY);

    const rawBody = [
      `merchantCode=${encodeURIComponent(TEST_MERCHANT_CODE)}`,
      `amount=${amount}`,
      `merchantOrderId=${encodeURIComponent(orderId)}`,
      `productDetail=Course+Bundle`,
      `paymentCode=${method}`,
      `resultCode=00`,
      `reference=${ref}`,
      `signature=${sig}`,
    ].join('&');

    const res = adapter.verifyCallback(config, rawBody, {
      merchantOrderId: orderId,
      amount: 75000,
      reference: ref,
      paymentMethod: method,
    });

    assert.equal(res.success, true);
    assert.equal(res.isValidSignature, true);
    assert.equal(res.bindingsVerified, true);
    assert.equal(res.resultCode, '00');
    assert.equal(res.resultStatus, 'success_notification');
    // CRITICAL: callback verification requires status verification before fulfillment
    assert.equal(res.requiresStatusVerification, true);
    assert.equal(res.amount, 75000);
    assert.equal(res.merchantOrderId, orderId);
    assert.equal(res.reference, ref);
  });

  test('CRITICAL SECURITY: callback signature DOES NOT sign resultCode; tampered resultCode cannot grant paid status', () => {
    const config = createValidConfig();
    const orderId = 'ORD-TAMPER-001';
    const amount = '75000';
    const ref = 'REF-CB-123';

    // Signature computed from merchantCode + amount + merchantOrderId
    const sig = adapter.computeCallbackSignature(TEST_MERCHANT_CODE, amount, orderId, TEST_API_KEY);

    // Attacker modifies resultCode from 01 (failed) to 00 (success)
    const tamperedBody = [
      `merchantCode=${encodeURIComponent(TEST_MERCHANT_CODE)}`,
      `amount=${amount}`,
      `merchantOrderId=${encodeURIComponent(orderId)}`,
      `productDetail=Course`,
      `paymentCode=BC`,
      `resultCode=00`, // tampered!
      `reference=${ref}`,
      `signature=${sig}`,
    ].join('&');

    const res = adapter.verifyCallback(config, tamperedBody, {
      merchantOrderId: orderId,
      amount: 75000,
      reference: ref,
    });

    // Signature is cryptographically valid because signature formula omits resultCode!
    assert.equal(res.success, true);
    assert.equal(res.isValidSignature, true);
    // Adapter returns notification status and MANDATORY requiresStatusVerification
    assert.equal(res.requiresStatusVerification, true, 'Adapter MUST flag requiresStatusVerification: true');
    // Verify no grant decision is emitted
    assert.equal(res.authorizedPaid, undefined);
  });

  test('rejects mismatched bindings even when signature is valid', () => {
    const config = createValidConfig();
    const orderId = 'ORD-LEGIT-001';
    const amount = '75000';
    const sig = adapter.computeCallbackSignature(TEST_MERCHANT_CODE, amount, orderId, TEST_API_KEY);

    const body = [
      `merchantCode=${encodeURIComponent(TEST_MERCHANT_CODE)}`,
      `amount=${amount}`,
      `merchantOrderId=${encodeURIComponent(orderId)}`,
      `paymentCode=BC`,
      `resultCode=00`,
      `reference=REF-LEGIT`,
      `signature=${sig}`,
    ].join('&');

    // 1. Amount mismatch
    const resBadAmount = adapter.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 90000, // stored amount is 90000, callback is 75000
    });
    assert.equal(resBadAmount.success, false);
    assert.equal(resBadAmount.errorType, 'BINDING_MISMATCH');

    // 2. Order ID mismatch
    const resBadOrder = adapter.verifyCallback(config, body, {
      merchantOrderId: 'ORD-DIFFERENT',
      amount: 75000,
    });
    assert.equal(resBadOrder.success, false);
    assert.equal(resBadOrder.errorType, 'BINDING_MISMATCH');

    // 3. Reference mismatch
    const resBadRef = adapter.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 75000,
      reference: 'REF-EXPECTED-DIFFERENT',
    });
    assert.equal(resBadRef.success, false);
    assert.equal(resBadRef.errorType, 'BINDING_MISMATCH');
  });

  test('maps callback 01 to failed_notification', () => {
    const config = createValidConfig();
    const orderId = 'ORD-FAILED-001';
    const amount = '50000';
    const sig = adapter.computeCallbackSignature(TEST_MERCHANT_CODE, amount, orderId, TEST_API_KEY);

    const body = {
      merchantCode: TEST_MERCHANT_CODE,
      amount,
      merchantOrderId: orderId,
      paymentCode: 'BC',
      resultCode: '01', // Failed callback notification
      reference: 'REF-FAIL',
      signature: sig,
    };

    const res = adapter.verifyCallback(config, body, {
      merchantOrderId: orderId,
      amount: 50000,
    });

    assert.equal(res.success, true);
    assert.equal(res.resultCode, '01');
    assert.equal(res.resultStatus, 'failed_notification');
  });
});

describe('7. Status Check (checkTransactionStatus)', () => {
  test('maps statusCode 00 to SUCCESS and verifies stored bindings', async () => {
    let capturedBody = null;
    const mockFetch = async (url, options) => {
      capturedBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          merchantOrderId: 'ORD-STATUS-001',
          reference: 'REF-STATUS-001',
          amount: '100000',
          fee: '2000.00',
          statusCode: '00',
          statusMessage: 'SUCCESS',
        }),
      };
    };

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.checkTransactionStatus(config, {
      merchantOrderId: 'ORD-STATUS-001',
      expectedAmount: 100000,
      expectedReference: 'REF-STATUS-001',
    });

    assert.equal(res.success, true);
    assert.equal(res.status, 'SUCCESS');
    assert.equal(res.isPaid, true);
    assert.equal(res.merchantOrderId, 'ORD-STATUS-001');
    assert.equal(res.reference, 'REF-STATUS-001');
    assert.equal(res.amount, 100000);

    // Verify request signature was computed with merchantCode + merchantOrderId
    const expectedSig = adapter.computeStatusSignature(TEST_MERCHANT_CODE, 'ORD-STATUS-001', TEST_API_KEY);
    assert.equal(capturedBody.signature, expectedSig);
  });

  test('maps statusCode 01 to PENDING (different from callback 01 FAILED)', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        merchantOrderId: 'ORD-STATUS-002',
        reference: 'REF-STATUS-002',
        amount: '100000',
        fee: '0.00',
        statusCode: '01', // Status 01 is PENDING in Duitku API!
        statusMessage: 'PENDING',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.checkTransactionStatus(config, {
      merchantOrderId: 'ORD-STATUS-002',
      expectedAmount: 100000,
    });

    assert.equal(res.success, true);
    assert.equal(res.status, 'PENDING');
    assert.equal(res.isPaid, false);
  });

  test('maps statusCode 02 to CANCELED', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        merchantOrderId: 'ORD-STATUS-003',
        reference: 'REF-STATUS-003',
        amount: '100000',
        fee: '0.00',
        statusCode: '02',
        statusMessage: 'CANCELED',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.checkTransactionStatus(config, {
      merchantOrderId: 'ORD-STATUS-003',
    });

    assert.equal(res.success, true);
    assert.equal(res.status, 'CANCELED');
    assert.equal(res.isPaid, false);
  });

  test('status read failure returns UNKNOWN and requiresReview: true; NOT paymentFailed', async () => {
    const mockFetch = async () => {
      throw new Error('Socket timeout');
    };

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.checkTransactionStatus(config, {
      merchantOrderId: 'ORD-STATUS-ERR',
    });

    assert.equal(res.success, false);
    assert.equal(res.status, 'UNKNOWN');
    assert.equal(res.requiresReview, true);
    assert.equal(res.isPaid, undefined);
  });

  test('provider binding mismatch (wrong amount returned) fails closed', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        merchantOrderId: 'ORD-STATUS-MISMATCH',
        reference: 'REF-1',
        amount: '50000', // returned 50000, expected 100000
        statusCode: '00',
        statusMessage: 'SUCCESS',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.checkTransactionStatus(config, {
      merchantOrderId: 'ORD-STATUS-MISMATCH',
      expectedAmount: 100000,
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'BINDING_MISMATCH');
    assert.equal(res.status, 'UNKNOWN');
    assert.equal(res.requiresReview, true);
  });

  test('status code 99 / unknown status code maps to UNKNOWN with isPaid: false', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        merchantOrderId: 'ORD-STATUS-UNKNOWN',
        reference: 'REF-1',
        amount: '100000',
        fee: '0.00',
        statusCode: '99',
        statusMessage: 'UNRECOGNIZED_CODE',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.checkTransactionStatus(config, {
      merchantOrderId: 'ORD-STATUS-UNKNOWN',
      expectedAmount: 100000,
    });

    assert.equal(res.success, true);
    assert.equal(res.status, 'UNKNOWN');
    assert.equal(res.isPaid, false);
    assert.equal(res.statusCode, '99');
  });

  test('reference mismatch in status response fails closed', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        merchantOrderId: 'ORD-STATUS-REF-MISMATCH',
        reference: 'REF-WRONG',
        amount: '100000',
        fee: '0.00',
        statusCode: '00',
        statusMessage: 'SUCCESS',
      }),
    });

    const config = createValidConfig({ fetchFn: mockFetch });
    const res = await adapter.checkTransactionStatus(config, {
      merchantOrderId: 'ORD-STATUS-REF-MISMATCH',
      expectedReference: 'REF-EXPECTED',
    });

    assert.equal(res.success, false);
    assert.equal(res.errorType, 'BINDING_MISMATCH');
    assert.equal(res.status, 'UNKNOWN');
    assert.equal(res.requiresReview, true);
  });
});

describe('8. Payment Methods Helper (getPaymentMethods)', () => {
  test('dispatches valid signed request and returns fee items', async () => {
    let capturedBody = null;
    const mockFetch = async (url, options) => {
      capturedBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          paymentFee: [
            { paymentMethod: 'BC', paymentName: 'BCA VA', paymentImage: 'https://...', totalFee: '4000' },
            { paymentMethod: 'SP', paymentName: 'ShopeePay QRIS', paymentImage: 'https://...', totalFee: '1500' },
          ],
        }),
      };
    };

    const config = createValidConfig({ fetchFn: mockFetch });
    const fixedDatetime = '2026-11-03 10:00:00';
    const res = await adapter.getPaymentMethods(config, {
      amount: 100000,
      datetime: fixedDatetime,
    });

    assert.equal(res.success, true);
    assert.equal(res.paymentFee.length, 2);
    assert.equal(res.paymentFee[0].paymentMethod, 'BC');

    // Verify signature was calculated as HMAC_SHA256(merchantCode + amount + datetime)
    const expectedSig = crypto
      .createHmac('sha256', TEST_API_KEY)
      .update(`${TEST_MERCHANT_CODE}100000${fixedDatetime}`)
      .digest('hex')
      .toLowerCase();
    assert.equal(capturedBody.signature, expectedSig);
  });
});

describe('9. Credential Redaction & Security Boundary', () => {
  test('error messages and result objects never leak apiKey', async () => {
    const config = createValidConfig({
      apiKey: 'SUPER_SECRET_KEY_NEVER_LEAK_9999',
    });

    const res = await adapter.createInvoice(config, {
      merchantOrderId: 'ORD-BAD',
      paymentAmount: -100, // invalid amount
      paymentMethod: 'BC',
      productDetails: 'Test',
      email: 'buyer@example.com',
      customerVaName: 'Budi',
    });

    assert.equal(res.success, false);
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes('SUPER_SECRET_KEY_NEVER_LEAK_9999'), false, 'Result must not contain apiKey');
  });
});

describe('10. Hardened Security & Provider Binding Probes', () => {
  const baseProbeConfig = {
    merchantCode: TEST_MERCHANT_CODE,
    apiKey: 'SECRET_PROBE_KEY_123456789',
    callbackUrl: 'https://lms.example.test/api/callback',
    returnUrl: 'https://lms.example.test/return',
    allowedChannels: { BC: 'va', SP: 'qris' },
    timeoutMs: 100,
  };
  const standardInput = {
    merchantOrderId: 'ORDER-1',
    paymentAmount: 50000,
    paymentMethod: 'BC',
    productDetails: 'Module',
    email: 'student@example.test',
    customerVaName: 'Student',
  };
  const standardInvoiceRes = {
    statusCode: '00',
    statusMessage: 'SUCCESS',
    reference: 'REF-1',
    merchantCode: TEST_MERCHANT_CODE,
    amount: '50000',
    vaNumber: '123456789',
  };
  const standardStatusRes = {
    merchantOrderId: 'ORDER-1',
    reference: 'REF-1',
    amount: '50000',
    statusCode: '00',
    statusMessage: 'SUCCESS',
  };
  const standardStored = {
    merchantOrderId: 'ORDER-1',
    expectedAmount: 50000,
    expectedReference: 'REF-1',
  };

  test('paid status missing order ID must fail', async () => {
    const badStatus = { ...standardStatusRes };
    delete badStatus.merchantOrderId;
    const cfg = { ...baseProbeConfig, fetchFn: async () => ({ ok: true, status: 200, json: async () => badStatus }) };
    const r = await adapter.checkTransactionStatus(cfg, standardStored);
    assert.equal(r.success, false);
    assert.equal(r.isPaid, undefined);
  });

  test('paid status missing reference must fail', async () => {
    const badStatus = { ...standardStatusRes };
    delete badStatus.reference;
    const cfg = { ...baseProbeConfig, fetchFn: async () => ({ ok: true, status: 200, json: async () => badStatus }) };
    const r = await adapter.checkTransactionStatus(cfg, standardStored);
    assert.equal(r.success, false);
    assert.equal(r.isPaid, undefined);
  });

  test('paid status missing amount without expected binding must not be paid', async () => {
    const badStatus = { ...standardStatusRes };
    delete badStatus.amount;
    const cfg = { ...baseProbeConfig, fetchFn: async () => ({ ok: true, status: 200, json: async () => badStatus }) };
    const r = await adapter.checkTransactionStatus(cfg, { merchantOrderId: 'ORDER-1' });
    assert.notEqual(r.isPaid, true);
    assert.equal(r.success, false);
  });

  test('inquiry malformed amount must not fabricate requested amount', async () => {
    const cfg = {
      ...baseProbeConfig,
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ ...standardInvoiceRes, amount: 'not-money' }) }),
    };
    const r = await adapter.createInvoice(cfg, standardInput);
    assert.equal(r.success, false);
    assert.equal(r.requiresReview, true);
  });

  test('inquiry missing merchant must fail binding', async () => {
    const badInv = { ...standardInvoiceRes };
    delete badInv.merchantCode;
    const cfg = { ...baseProbeConfig, fetchFn: async () => ({ ok: true, status: 200, json: async () => badInv }) };
    const r = await adapter.createInvoice(cfg, standardInput);
    assert.equal(r.success, false);
    assert.equal(r.requiresReview, true);
  });

  test('inquiry HTTP 500 must retain review/UNKNOWN', async () => {
    const cfg = {
      ...baseProbeConfig,
      fetchFn: async () => ({ ok: false, status: 500, json: async () => ({ statusCode: '99', statusMessage: 'internal' }) }),
    };
    const r = await adapter.createInvoice(cfg, standardInput);
    assert.equal(r.success, false);
    assert.equal(r.requiresReview, true);
  });

  test('provider error cannot echo API key', async () => {
    const cfg = {
      ...baseProbeConfig,
      fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ statusCode: '99', statusMessage: baseProbeConfig.apiKey }) }),
    };
    const r = await adapter.createInvoice(cfg, standardInput);
    assert.equal(r.success, false);
    assert.equal(JSON.stringify(r).includes(baseProbeConfig.apiKey), false);
  });

  test('callback missing expected payment code must fail', () => {
    const sig = adapter.computeCallbackSignature(TEST_MERCHANT_CODE, '50000', 'ORDER-1', baseProbeConfig.apiKey);
    const cb = {
      merchantCode: TEST_MERCHANT_CODE,
      merchantOrderId: 'ORDER-1',
      amount: '50000',
      reference: 'REF-1',
      resultCode: '00',
      signature: sig,
      // paymentCode intentionally omitted
    };
    const expected = { merchantOrderId: 'ORDER-1', amount: 50000, reference: 'REF-1', paymentMethod: 'BC' };
    const r = adapter.verifyCallback(baseProbeConfig, cb, expected);
    assert.equal(r.success, false);
    assert.equal(r.errorType, 'BINDING_MISMATCH');
  });

  test('callback DTO must not return signature or raw PII payload', () => {
    const sig = adapter.computeCallbackSignature(TEST_MERCHANT_CODE, '50000', 'ORDER-1', baseProbeConfig.apiKey);
    const cb = {
      merchantCode: TEST_MERCHANT_CODE,
      merchantOrderId: 'ORDER-1',
      amount: '50000',
      reference: 'REF-1',
      paymentCode: 'BC',
      resultCode: '00',
      signature: sig,
      customerName: 'PRIVATE_SAMPLE_CUSTOMER',
    };
    const expected = { merchantOrderId: 'ORDER-1', amount: 50000, reference: 'REF-1', paymentMethod: 'BC' };
    const r = adapter.verifyCallback(baseProbeConfig, cb, expected);
    assert.equal(r.success, true);
    assert.equal(JSON.stringify(r).includes(sig), false);
    assert.equal(JSON.stringify(r).includes('PRIVATE_SAMPLE_CUSTOMER'), false);
  });

  test('provider payment URL with userinfo must fail', () => {
    assert.equal(adapter.validateProviderPaymentUrl('https://user:password@sandbox.duitku.com/pay', 'sandbox'), false);
    assert.equal(adapter.validateProviderPaymentUrl('https://user:password@passport.duitku.com/pay', 'production'), false);
  });

  test('response body processing must respect configured deadline', async () => {
    const cfg = {
      ...baseProbeConfig,
      timeoutMs: 10,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => {
          await new Promise(resolve => setTimeout(resolve, 65));
          return standardInvoiceRes;
        },
      }),
    };
    const r = await adapter.createInvoice(cfg, standardInput);
    assert.equal(r.success, false);
    assert.equal(r.requiresReview, true);
  });

  test('invalid timeout must fail before dispatch', async () => {
    let calls = 0;
    const cfg = {
      ...baseProbeConfig,
      timeoutMs: NaN,
      fetchFn: async () => {
        calls++;
        return { ok: true, status: 200, json: async () => standardInvoiceRes };
      },
    };
    const r = await adapter.createInvoice(cfg, standardInput);
    assert.equal(r.success, false);
    assert.equal(calls, 0);
  });

  test('payment methods helper must exclude credit card', async () => {
    const cfg = {
      ...baseProbeConfig,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          paymentFee: [
            { paymentMethod: 'VC', paymentName: 'Credit', paymentImage: 'https://cdn.example.test/card', totalFee: '1000' },
            { paymentMethod: 'BC', paymentName: 'BCA VA', paymentImage: 'https://cdn.example.test/bca', totalFee: '4000' },
          ],
        }),
      }),
    };
    const r = await adapter.getPaymentMethods(cfg, { amount: 50000, datetime: '2026-11-03 12:00:00' });
    assert.equal(r.success, true);
    assert.equal(r.paymentFee.some(x => x.paymentMethod === 'VC'), false);
    assert.equal(r.paymentFee.some(x => x.paymentMethod === 'BC'), true);
  });
});
