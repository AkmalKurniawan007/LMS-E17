/**
 * tests/modular-checkout-integration.test.cjs
 *
 * Comprehensive integration and security behavior tests for Modular Checkout
 * Order-Item Persistence and Manual Payment Confirmation milestone.
 *
 * Uses Node.js native test runner (node:test + node:assert).
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const crypto = require('node:crypto');
const ts = require('typescript');

const SQL_PATCH_PATH = path.join(__dirname, '..', 'docs', 'staging', 'STAGING_MODULAR_ORDER_ITEMS_PATCH.sql');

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

  const mod = new Module(filePath, module);
  mod.filename = filePath;
  mod.paths = module.paths;
  mod.require = (reqPath) => {
    if (Object.prototype.hasOwnProperty.call(mockRequires, reqPath)) {
      return mockRequires[reqPath];
    }
    if (reqPath === 'server-only') return {};
    if (reqPath === 'node:crypto' || reqPath === 'crypto') return crypto;
    throw new Error(`Unexpected import '${reqPath}' in test for ${filePath}`);
  };
  mod._compile(compiled.outputText, filePath);
  return mod.exports;
}

// 1. Load pure modular-checkout types & helpers
const modularCheckoutPath = path.resolve(__dirname, '../src/lib/modular-checkout.ts');
const modularCheckout = loadTypeScriptModule(modularCheckoutPath);

// 2. Load Duitku fulfillment server
const fulfillmentPath = path.resolve(__dirname, '../src/lib/payments/duitku-fulfillment.server.ts');
const fulfillment = loadTypeScriptModule(fulfillmentPath, {
  '@/utils/supabase/admin': {
    createAdminClient: () => ({}),
  },
});

// ----------------------------------------------------------------------------
// SUITE 1: Static SQL DDL Schema Audit (STAGING_MODULAR_ORDER_ITEMS_PATCH.sql)
// ----------------------------------------------------------------------------
describe('SUITE 1: Static SQL DDL Schema Audit (STAGING_MODULAR_ORDER_ITEMS_PATCH.sql)', () => {
  let sqlContent;

  test('1.1 SQL patch file exists and is non-empty', () => {
    assert.ok(fs.existsSync(SQL_PATCH_PATH), 'Patch file must exist');
    sqlContent = fs.readFileSync(SQL_PATCH_PATH, 'utf8');
    assert.ok(sqlContent.length > 500, 'Patch file must have substantive content');
  });

  test('1.2 Contains single atomic transaction BEGIN and COMMIT', () => {
    assert.match(sqlContent, /^\s*BEGIN\s*;/m, 'Must start with BEGIN;');
    assert.match(sqlContent, /\n\s*COMMIT\s*;/m, 'Must end with COMMIT;');
  });

  test('1.3 Contains explicit DRAFT and NOT ENGINE VALIDATED warning headers', () => {
    assert.match(sqlContent, /DRAFT \/ NOT ENGINE VALIDATED \/ DO NOT APPLY/i, 'Must contain clear draft warning header');
  });

  test('1.4 Contains strict PostgreSQL 17.x version precheck (>= 170000 and < 180000)', () => {
    assert.match(sqlContent, /server_version_num.*170000/i, 'Must check PG 170000 floor');
    assert.match(sqlContent, /server_version_num.*180000/i, 'Must check PG 180000 ceiling');
  });

  test('1.5 Sets local search_path and lock_timeout safely', () => {
    assert.match(sqlContent, /SET LOCAL search_path\s*=\s*pg_catalog,\s*public/i, 'Must pin safe search path');
    assert.match(sqlContent, /SET LOCAL lock_timeout\s*=\s*'5s'/i, 'Must set safe lock timeout');
  });

  test('1.6 Asserts prerequisite tables and rejects schema drift instead of masking', () => {
    assert.match(sqlContent, /public\.checkout_orders not found/i, 'Must assert checkout_orders');
    assert.match(sqlContent, /public\.course_modules\(price_idr\) not found/i, 'Must assert course_modules');
    assert.match(sqlContent, /public\.module_access_grants\(checkout_order_id\) not found/i, 'Must assert module_access_grants');
    assert.match(sqlContent, /public\.payment_accounts not found/i, 'Must assert payment_accounts');
    assert.match(sqlContent, /public\.users\(role\) not found/i, 'Must assert users');
  });

  test('1.7 Adds order_kind, module_commerce_version, and idempotency_key without legacy backfill', () => {
    assert.match(sqlContent, /order_kind text NULL/i, 'order_kind must be nullable');
    assert.match(sqlContent, /module_commerce_version integer NULL/i, 'module_commerce_version must be nullable');
    assert.match(sqlContent, /idempotency_key text NULL/i, 'idempotency_key must be nullable');
    assert.match(sqlContent, /payment_account_id uuid NULL REFERENCES public\.payment_accounts/i, 'payment_account_id structured FK');
    assert.doesNotMatch(sqlContent, /UPDATE public\.checkout_orders\s+SET\s+order_kind/i, 'MUST NOT backfill legacy rows');
  });

  test('1.8 Creates checkout_order_items snapshot table with composite FK to course_modules', () => {
    assert.match(sqlContent, /CREATE TABLE IF NOT EXISTS public\.checkout_order_items/i, 'Must create checkout_order_items');
    assert.match(sqlContent, /REFERENCES public\.checkout_orders\(id\)\s+ON DELETE RESTRICT/i, 'order_id must restrict deletion');
    assert.match(sqlContent, /CONSTRAINT fk_checkout_order_items_composite_module FOREIGN KEY \(program_id, module_id\)\s+REFERENCES public\.course_modules\(program_id, id\)/i, 'Must enforce composite FK');
    assert.match(sqlContent, /CONSTRAINT uq_checkout_order_items_order_module UNIQUE \(order_id, module_id\)/i, 'Must enforce unique order+module');
  });

  test('1.9 Revokes direct buyer DML on checkout_orders and checkout_order_items', () => {
    assert.match(sqlContent, /REVOKE ALL ON TABLE public\.checkout_order_items FROM PUBLIC, anon, authenticated, service_role/i);
    assert.match(sqlContent, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public\.checkout_orders FROM PUBLIC, anon, authenticated/i);
    assert.match(sqlContent, /GRANT SELECT ON TABLE public\.checkout_orders TO authenticated/i);
  });

  test('1.10 Enables and forces RLS on checkout_order_items with strict owner/admin policy', () => {
    assert.match(sqlContent, /ALTER TABLE public\.checkout_order_items ENABLE ROW LEVEL SECURITY/i);
    assert.match(sqlContent, /ALTER TABLE public\.checkout_order_items FORCE ROW LEVEL SECURITY/i);
    assert.match(sqlContent, /CREATE POLICY user_read_own_order_items ON public\.checkout_order_items/i);
  });

  test('1.11 Buyer RPC create_modular_checkout_order contains SECURITY DEFINER, advisory lock, and catalog share lock', () => {
    assert.match(sqlContent, /CREATE OR REPLACE FUNCTION public\.create_modular_checkout_order/i);
    assert.match(sqlContent, /SECURITY DEFINER/i);
    assert.match(sqlContent, /SET search_path\s*=\s*pg_catalog,\s*public/i);
    assert.match(sqlContent, /pg_advisory_xact_lock/i, 'Must use transaction-scoped advisory lock');
    assert.match(sqlContent, /FOR SHARE/i, 'Must lock catalog rows for share');
    assert.match(sqlContent, /REVOKE ALL ON FUNCTION public\.create_modular_checkout_order.*FROM PUBLIC, anon/i);
  });

  test('1.12 Admin confirmation RPC confirm_modular_checkout_order enforces admin role and ZERO blanket rights', () => {
    assert.match(sqlContent, /CREATE OR REPLACE FUNCTION public\.confirm_modular_checkout_order/i);
    assert.match(sqlContent, /SELECT 1 FROM public\.users WHERE id = v_admin_id AND role = 'admin'/i, 'Must check users role admin');
    assert.match(sqlContent, /order_kind IS DISTINCT FROM 'modular'/i, 'Must strictly require modular order kind');
    assert.match(sqlContent, /FOR UPDATE/i, 'Must lock order and items');
    assert.match(sqlContent, /INSERT INTO public\.module_access_grants/i, 'Must insert module grants');
    // Ensure absolutely NO video_access, enrollments, or user role updates exist in the confirmation RPC
    const confirmRpcMatch = sqlContent.match(/FUNCTION public\.confirm_modular_checkout_order[\s\S]*?END;\s*\$\$/i);
    assert.ok(confirmRpcMatch, 'confirm_modular_checkout_order RPC body found');
    const rpcBody = confirmRpcMatch[0];
    assert.doesNotMatch(rpcBody, /INSERT INTO public\.video_access/i, 'Must NEVER mint video_access');
    assert.doesNotMatch(rpcBody, /INSERT INTO public\.enrollments/i, 'Must NEVER mint enrollments');
    assert.doesNotMatch(rpcBody, /UPDATE public\.users\s+SET\s+role/i, 'Must NEVER mint user role');
  });

  test('1.13 Contains post-creation assertions in transaction', () => {
    assert.match(sqlContent, /Post-assertion failed: checkout_orders\.order_kind missing/i);
    assert.match(sqlContent, /Post-assertion failed: public\.checkout_order_items table missing/i);
    assert.match(sqlContent, /Post-assertion failed: public\.create_modular_checkout_order procedure missing/i);
    assert.match(sqlContent, /Post-assertion failed: public\.confirm_modular_checkout_order procedure missing/i);
  });
});

// ----------------------------------------------------------------------------
// SUITE 2: Pure Domain Types & Validation Helpers
// ----------------------------------------------------------------------------
describe('SUITE 2: Pure Modular Checkout Helpers & RequestKey Validation', () => {
  const { isValidUuid, isValidRequestKey, MODULAR_CHECKOUT_ERRORS } = modularCheckout;

  test('2.1 isValidUuid identifies standard canonical RFC4122 UUIDs', () => {
    assert.equal(isValidUuid('550e8400-e29b-41d4-a716-446655440000'), true);
    assert.equal(isValidUuid('550E8400-E29B-41D4-A716-446655440000'), true);
    assert.equal(isValidUuid('invalid-uuid'), false);
    assert.equal(isValidUuid(''), false);
    assert.equal(isValidUuid(null), false);
    assert.equal(isValidUuid(12345), false);
  });

  test('2.2 isValidRequestKey enforces 16-128 character bounds', () => {
    assert.equal(isValidRequestKey('req_1234567890abcdef'), true); // 20 chars
    assert.equal(isValidRequestKey('short'), false); // 5 chars
    assert.equal(isValidRequestKey('a'.repeat(128)), true);
    assert.equal(isValidRequestKey('a'.repeat(129)), false);
    assert.equal(isValidRequestKey(''), false);
    assert.equal(isValidRequestKey(null), false);
  });

  test('2.3 Error constants define actionable database migration message', () => {
    assert.match(MODULAR_CHECKOUT_ERRORS.MIGRATION_REQUIRED, /Pembaruan database diperlukan/i);
    assert.ok(MODULAR_CHECKOUT_ERRORS.UNAUTHORIZED);
    assert.ok(MODULAR_CHECKOUT_ERRORS.DISCONNECT_OR_UNKNOWN);
  });
});

// ----------------------------------------------------------------------------
// SUITE 3: Server Action Behavioral Integration (Simulated RPC Mocks)
// ----------------------------------------------------------------------------
describe('SUITE 3: Server Action Behavior & Fault Envelopes', () => {
  const buyerId = '11111111-1111-4111-8111-111111111111';
  const programId = '22222222-2222-4222-8222-222222222222';
  const module1 = '33333333-3333-4333-8333-333333333331';
  const module2 = '33333333-3333-4333-8333-333333333332';
  const accountId = '44444444-4444-4444-8444-444444444444';
  const validRequestKey = 'req_durable_unique_key_2026';

  // Instantiate server action module with mocked Supabase
  let mockSupabaseState = {};

  const modularServer = loadTypeScriptModule(
    path.resolve(__dirname, '../src/lib/modular-checkout.server.ts'),
    {
      './modular-checkout': modularCheckout,
      '@/lib/sensitive-read-auth.server': {
        verifyAdminSensitiveRead: async () => ({
          ok: true,
          userId: 'admin-1111-1111-1111-111111111111',
          sessionClient: {
            rpc: async (fn, params) => mockSupabaseState.rpcHandler?.(fn, params) || { data: null, error: null },
          },
        }),
        isStrictUuid: modularCheckout.isValidUuid,
      },
      '@/utils/supabase/server': {
        createClient: async () => ({
          auth: {
            getUser: async () => mockSupabaseState.authResult || { data: { user: { id: buyerId } }, error: null },
          },
          rpc: async (fn, params) => mockSupabaseState.rpcHandler?.(fn, params) || { data: null, error: null },
          from: (table) => ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: mockSupabaseState.orderRow || null, error: null }),
                order: () => ({ data: mockSupabaseState.itemsRows || [], error: null }),
              }),
            }),
          }),
        }),
      },
    }
  );

  test('3.1 Missing RPC in DB returns DB_MIGRATION_REQUIRED and NEVER falls back to whole-tier create', async () => {
    mockSupabaseState = {
      rpcHandler: async (fn) => {
        if (fn === 'create_modular_checkout_order') {
          return {
            data: null,
            error: { code: '42883', message: 'function public.create_modular_checkout_order does not exist' },
          };
        }
        return { data: null, error: null };
      },
    };

    const res = await modularServer.createModularOrderAction({
      programId,
      moduleIds: [module1],
      paymentMethod: 'manual_transfer',
      paymentAccountId: accountId,
      requestKey: validRequestKey,
    });

    assert.equal(res.success, false);
    assert.equal(res.code, 'DB_MIGRATION_REQUIRED');
    assert.match(res.error, /Pembaruan database diperlukan/i);
  });

  test('3.2 Same requestKey + same canonical basket returns idempotent replay', async () => {
    mockSupabaseState = {
      rpcHandler: async (fn, params) => {
        if (fn === 'create_modular_checkout_order') {
          return {
            data: {
              order_id: 'a0000000-0000-4000-8000-000000000001',
              user_id: buyerId,
              program_id: programId,
              amount: 450000,
              status: 'pending',
              order_kind: 'modular',
              is_idempotent_replay: true,
              items: [
                { id: 'a0000000-0000-4000-8000-000000000011', module_id: module1, program_id: programId, price_idr: 200000, title: 'Modul 1', sort_order: 1 },
                { id: 'a0000000-0000-4000-8000-000000000012', module_id: module2, program_id: programId, price_idr: 250000, title: 'Modul 2', sort_order: 2 },
              ],
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    };

    const res = await modularServer.createModularOrderAction({
      programId,
      moduleIds: [module1, module2],
      paymentMethod: 'manual_transfer',
      paymentAccountId: accountId,
      requestKey: validRequestKey,
    });

    assert.equal(res.success, true);
    assert.equal(res.isIdempotentReplay, true);
    assert.equal(res.amount, 450000);
    assert.equal(res.items.length, 2);
  });

  test('3.3 Changed payload with same requestKey raises conflict error', async () => {
    mockSupabaseState = {
      rpcHandler: async () => ({
        data: null,
        error: {
          code: 'P0001',
          message: 'Idempotency conflict: Kunci permintaan telah digunakan dengan data modul atau program yang berbeda',
        },
      }),
    };

    const res = await modularServer.createModularOrderAction({
      programId,
      moduleIds: [module1],
      paymentMethod: 'manual_transfer',
      paymentAccountId: accountId,
      requestKey: validRequestKey,
    });

    assert.equal(res.success, false);
    assert.equal(res.code, 'CONFLICT');
    assert.match(res.error, /Idempotency conflict/i);
  });

  test('3.4 Selection bounds validation rejects >50 modules and duplicates before RPC', async () => {
    let rpcCalled = false;
    mockSupabaseState = {
      rpcHandler: async () => {
        rpcCalled = true;
        return { data: null, error: null };
      },
    };

    // Duplicate modules in basket
    const resDup = await modularServer.createModularOrderAction({
      programId,
      moduleIds: [module1, module1],
      paymentMethod: 'manual_transfer',
      paymentAccountId: accountId,
      requestKey: validRequestKey,
    });

    assert.equal(resDup.success, false);
    assert.equal(resDup.code, 'BAD_REQUEST');
    assert.match(resDup.error, /duplikat/i);
    assert.equal(rpcCalled, false, 'RPC must not be dispatched for duplicate basket');

    // Oversized basket > 50
    const oversized = Array.from({ length: 51 }, (_, i) => {
      const hex = i.toString(16).padStart(12, '0');
      return `00000000-0000-4000-8000-${hex}`;
    });

    const resOver = await modularServer.createModularOrderAction({
      programId,
      moduleIds: oversized,
      paymentMethod: 'manual_transfer',
      paymentAccountId: accountId,
      requestKey: validRequestKey,
    });

    assert.equal(resOver.success, false);
    assert.equal(resOver.code, 'BAD_REQUEST');
    assert.match(resOver.error, /50 modul/i);
    assert.equal(rpcCalled, false);
  });
});

// ----------------------------------------------------------------------------
// SUITE 4: Admin Modular Confirmation State & Idempotency Rules
// ----------------------------------------------------------------------------
describe('SUITE 4: Admin Modular Confirmation State & Idempotency Rules', () => {
  const orderId = 'a0000000-0000-4000-8000-000000000001';
  const userId = '11111111-1111-4111-8111-111111111111';

  let mockAdminState = {};

  const modularServer = loadTypeScriptModule(
    path.resolve(__dirname, '../src/lib/modular-checkout.server.ts'),
    {
      './modular-checkout': modularCheckout,
      '@/lib/sensitive-read-auth.server': {
        verifyAdminSensitiveRead: async () => {
          if (mockAdminState.unauthorized) {
            return { ok: false, error: 'Unauthorized: sesi admin diperlukan' };
          }
          return {
            ok: true,
            userId: 'admin-1111-1111-1111-111111111111',
            sessionClient: {
              rpc: async (fn, params) => mockAdminState.rpcHandler?.(fn, params) || { data: null, error: null },
            },
          };
        },
        isStrictUuid: modularCheckout.isValidUuid,
      },
      '@/utils/supabase/server': {
        createClient: async () => ({}),
      },
    }
  );

  test('4.1 Non-admin caller rejected before RPC dispatch', async () => {
    mockAdminState = { unauthorized: true };

    const res = await modularServer.confirmModularOrderAction({
      orderId,
    });

    assert.equal(res.success, false);
    assert.equal(res.outcome, 'not_started');
    assert.equal(res.code, 'UNAUTHORIZED');
  });

  test('4.2 Complete prior confirmation returns alreadyConfirmed receipt without error', async () => {
    mockAdminState = {
      unauthorized: false,
      rpcHandler: async (fn) => {
        if (fn === 'confirm_modular_checkout_order') {
          return {
            data: {
              order_id: orderId,
              user_id: userId,
              status: 'confirmed',
              access_granted: true,
              already_confirmed: true,
              granted_items_count: 2,
              message: 'Pesanan telah dikonfirmasi sebelumnya dengan hak akses lengkap',
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    };

    const res = await modularServer.confirmModularOrderAction({
      orderId,
      targetStatus: 'confirmed',
    });

    assert.equal(res.success, true);
    assert.equal(res.outcome, 'confirmed');
    assert.equal(res.alreadyConfirmed, true);
    assert.equal(res.grantedCount, 2);
  });

  test('4.3 Incomplete prior state fails closed to manual review (outcome: requires_review)', async () => {
    mockAdminState = {
      unauthorized: false,
      rpcHandler: async (fn) => {
        if (fn === 'confirm_modular_checkout_order') {
          return {
            data: null,
            error: {
              code: 'P0001',
              message: 'Status pesanan telah confirmed tetapi hak akses modul tidak lengkap (2 item vs 1 grant aktif). Peninjauan manual diperlukan.',
            },
          };
        }
        return { data: null, error: null };
      },
    };

    const res = await modularServer.confirmModularOrderAction({
      orderId,
      targetStatus: 'confirmed',
    });

    assert.equal(res.success, false);
    assert.equal(res.outcome, 'requires_review');
    assert.match(res.error, /Peninjauan manual diperlukan/i);
  });

  test('4.4 Disconnect / throw during confirmation yields outcome requires_review', async () => {
    mockAdminState = {
      unauthorized: false,
      rpcHandler: async () => {
        throw new Error('Connection terminated by remote host (ECONNRESET)');
      },
    };

    const res = await modularServer.confirmModularOrderAction({
      orderId,
      targetStatus: 'confirmed',
    });

    assert.equal(res.success, false);
    assert.equal(res.outcome, 'requires_review');
    assert.match(res.error, /kegagalan komunikasi/i);
  });
});

// ----------------------------------------------------------------------------
// SUITE 5: Duitku Gateway Modular Route & Notes Authority Termination
// ----------------------------------------------------------------------------
describe('SUITE 5: Duitku Gateway Modular Route & Notes Authority Termination', () => {
  test('5.1 extractModularModuleIds parses strings safely without throwing', () => {
    assert.deepEqual(fulfillment.extractModularModuleIds(null), []);
    assert.deepEqual(fulfillment.extractModularModuleIds(''), []);
    assert.deepEqual(fulfillment.extractModularModuleIds('Ordinary note text'), []);
    assert.deepEqual(
      fulfillment.extractModularModuleIds('[Modular: 550e8400-e29b-41d4-a716-446655440000]'),
      ['550e8400-e29b-41d4-a716-446655440000']
    );
  });

  test('5.2 fulfillDuitkuOrder rejects order-only invocation before any persistence access', async () => {
    let statusUpdated = false;
    let grantsCreated = false;
    let persistenceAccesses = 0;

    const mockAdminClient = {
      rpc: () => { persistenceAccesses++; throw new Error('Order-only invocation must not dispatch settlement'); },
      from: (table) => {
        persistenceAccesses++;
        const query = {
          select: () => query,
          eq: () => query,
          maybeSingle: async () => {
            if (table === 'checkout_orders') {
              return {
                data: {
                  id: 'a0000000-0000-4000-8000-000000000001',
                  user_id: '11111111-1111-4111-8111-111111111111',
                  tier_type: 'junior',
                  order_kind: 'modular',
                  status: 'pending',
                  notes: '[Modular: 550e8400-e29b-41d4-a716-446655440000]',
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          update: () => {
            statusUpdated = true;
            return query;
          },
          in: () => query,
          upsert: () => {
            grantsCreated = true;
            return { error: null };
          },
        };
        return query;
      },
    };

    const res = await fulfillment.fulfillDuitkuOrder('a0000000-0000-4000-8000-000000000001', {
      adminClient: mockAdminClient,
    });

    assert.equal(res.success, false);
    assert.match(res.error, /Order-only fulfillment is not supported/i);
    assert.equal(res.retryable, false);
    assert.equal(persistenceAccesses, 0, 'Order-only invocation MUST NOT read or mutate persistence');
    assert.equal(statusUpdated, false, 'Status MUST NOT be updated to paid');
    assert.equal(grantsCreated, false, 'Grants MUST NOT be created from notes');
  });
});
