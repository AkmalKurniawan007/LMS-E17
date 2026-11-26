/**
 * tests/order-revocation-provenance.test.cjs
 * Comprehensive Offline Behavior Regression & Provenance Security Tests for LMS Order Revocation
 *
 * Verifies that:
 * 1. Unprivileged callers are rejected before any elevated/admin writes.
 * 2. Statuses confirmed/paid reject with exact error, pending/invalid denied.
 * 3. Each rejected/cancelled order only revokes exact linked enrollment (checkout_order_id === orderId);
 *    unrelated manual, other-source, other-order, other-user, and other-program enrollments remain intact.
 * 4. Realistic database constraints (UNIQUE user_id, batch_id and UNIQUE user_id, program_id) are respected in seed data.
 * 5. Zero linked enrollments transition succeeds cleanly (junior tier / absence is not error).
 * 6. Broad program/batch fallback is completely removed: batches and marketing_programs are NEVER queried.
 * 7. Precision enum error classification on message only: exact SQLSTATE 22P02 and exact regex on message for
 *    enrollment_status: "nonaktif" triggers ONE fallback; negative matrix (hints, token searches, UUID errors,
 *    unrelated enum types, substring values, missing values, arbitrary text) fails closed without fallback.
 * 8. Terminal maybeSingle receipt shape matrix: null, empty array [], 1-element array, multi-element array,
 *    primitives, empty object {}, and wrong ID object all fail closed. Only non-array object with exact id succeeds.
 * 9. Error dominates data at all stages (video revoke, primary enrollment, legacy fallback, final order update).
 * 10. Multi-stage error propagation and throw/exception handling: non-atomic partial commit reality without
 *     false promises of complete application rollback.
 * 11. Notification query error containment: error + data fails closed without leaking DTO, while core
 *     committed update retains success status.
 * 12. Cross-source invariant: invalid order B never touches legitimate enrollment from order A or manual grant.
 * 13. Harness security: denies session writes, forbids unexpected tables and imports, maintains operation logs.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

// 1. Setup TypeScript transpiler for .ts modules
require.extensions['.ts'] = function(module, filename) {
  const source = fs.readFileSync(filename, 'utf8');
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    }
  });
  return module._compile(result.outputText, filename);
};

// 2. Mock state variables
let mockSessionUser = null;
let mockSessionAuthError = null;
let mockUsersTable = {};
let mockOrdersTable = {};
let mockEnrollmentsTable = {};
let mockVideoAccessTable = {};
let mockAdminClientInvoked = false;
let mockRevalidatedPaths = [];
let mockNotificationsSent = [];
let mockQueriedForbiddenTables = [];
let mockOperationsLog = [];

// Fault injection hooks
let mockVideoAccessUpdateError = null;
let mockVideoAccessUpdateData = null;
let mockVideoAccessThrows = null;

let mockEnrollmentsUpdateError = null;
let mockEnrollmentsUpdateData = null;
let mockEnrollmentsUpdateErrorFunc = null; // (updates, filters) => error
let mockEnrollmentsThrows = null;
let mockEnrollmentUpdateCallCount = 0;

let mockOrdersUpdateError = null;
let mockOrdersUpdateOverride = null; // verbatim return for awaited terminal maybeSingle
let mockOrdersThrows = null;
let mockOrderUpdateCallCount = 0;

let mockNotificationOrderQueryError = null;
let mockNotificationOrderQueryResult = null;
let mockNotificationThrows = null;

function resetMockState() {
  mockSessionUser = { id: 'admin-1', email: 'admin@e17course.test' };
  mockSessionAuthError = null;
  mockUsersTable = {
    'admin-1': { id: 'admin-1', role: 'admin', email: 'admin@e17course.test' },
  };
  mockOrdersTable = {};
  mockEnrollmentsTable = {};
  mockVideoAccessTable = {};
  mockAdminClientInvoked = false;
  mockRevalidatedPaths = [];
  mockNotificationsSent = [];
  mockQueriedForbiddenTables = [];
  mockOperationsLog = [];

  mockVideoAccessUpdateError = null;
  mockVideoAccessUpdateData = null;
  mockVideoAccessThrows = null;

  mockEnrollmentsUpdateError = null;
  mockEnrollmentsUpdateData = null;
  mockEnrollmentsUpdateErrorFunc = null;
  mockEnrollmentsThrows = null;
  mockEnrollmentUpdateCallCount = 0;

  mockOrdersUpdateError = null;
  mockOrdersUpdateOverride = null;
  mockOrdersThrows = null;
  mockOrderUpdateCallCount = 0;

  mockNotificationOrderQueryError = null;
  mockNotificationOrderQueryResult = null;
  mockNotificationThrows = null;
}

// 3. Harness Allowlist & Faithful Query Chain Builder
const ALLOWED_TABLES = new Set(['users', 'checkout_orders', 'video_access', 'enrollments']);
const FORBIDDEN_TABLES = new Set(['batches', 'marketing_programs']);

function createQueryChain(tableName, clientType = 'session') {
  if (FORBIDDEN_TABLES.has(tableName)) {
    mockQueriedForbiddenTables.push({ table: tableName, clientType });
    throw new Error(`STRICT POLICY VIOLATION: forbidden table '${tableName}' queried!`);
  }
  if (!ALLOWED_TABLES.has(tableName)) {
    throw new Error(`STRICT POLICY VIOLATION: unexpected table '${tableName}' queried!`);
  }

  let selectedFields = '*';
  let filters = [];

  const chain = {
    select: (fields) => {
      selectedFields = fields || '*';
      return chain;
    },
    eq: (col, val) => {
      filters.push({ type: 'eq', col, val });
      return chain;
    },
    in: (col, vals) => {
      filters.push({ type: 'in', col, vals });
      return chain;
    },
    is: (col, val) => {
      filters.push({ type: 'is', col, val });
      return chain;
    },
    not: (col, op, val) => {
      filters.push({ type: 'not', col, op, val });
      return chain;
    },
    order: () => chain,
    limit: () => chain,
    single: async () => {
      mockOperationsLog.push({ type: 'single', table: tableName, clientType, filters });
      if (tableName === 'checkout_orders' && mockNotificationOrderQueryError !== null) {
        return {
          data: mockNotificationOrderQueryResult,
          error: mockNotificationOrderQueryError,
        };
      }
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: new Error(`Row not found in ${tableName}`) };
      }
      return { data: res.data[0], error: null };
    },
    maybeSingle: async () => {
      mockOperationsLog.push({ type: 'maybeSingle', table: tableName, clientType, filters });
      if (tableName === 'checkout_orders' && mockNotificationOrderQueryError !== null) {
        return {
          data: mockNotificationOrderQueryResult,
          error: mockNotificationOrderQueryError,
        };
      }
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: null };
      }
      return { data: res.data[0], error: null };
    },
    insert: async (records) => {
      if (clientType === 'session') {
        throw new Error('STRICT SECURITY POLICY: session client is not permitted to perform writes');
      }
      mockOperationsLog.push({ type: 'insert', table: tableName, clientType, records });
      const recs = Array.isArray(records) ? records : [records];
      const inserted = recs.map((r, i) => ({ id: r.id || `gen-${i}`, ...r }));
      inserted.forEach(r => {
        if (tableName === 'checkout_orders') mockOrdersTable[r.id] = r;
        if (tableName === 'video_access') mockVideoAccessTable[r.id] = r;
        if (tableName === 'enrollments') mockEnrollmentsTable[r.id] = r;
      });
      return {
        data: inserted[0],
        error: null,
      };
    },
    update: (updates) => {
      if (clientType === 'session') {
        throw new Error('STRICT SECURITY POLICY: session client is not permitted to perform writes');
      }
      const updateChain = {
        eq: (col, val) => {
          filters.push({ type: 'eq', col, val });
          return updateChain;
        },
        in: (col, vals) => {
          filters.push({ type: 'in', col, vals });
          return updateChain;
        },
        select: (selFields) => {
          return {
            single: async () => {
              const res = await executeUpdate(updates, selFields);
              if (res.error) return { data: null, error: res.error };
              if (!res.data || res.data.length === 0) {
                return { data: null, error: new Error('No row updated') };
              }
              return { data: res.data[0], error: null };
            },
            maybeSingle: async () => {
              const res = await executeUpdate(updates, selFields);
              if (tableName === 'checkout_orders' && mockOrdersUpdateOverride !== null) {
                return mockOrdersUpdateOverride;
              }
              if (res.error) return { data: null, error: res.error };
              if (Array.isArray(res.data)) {
                if (res.data.length > 1) {
                  return { data: null, error: { code: 'PGRST116', message: 'The result contains 2 rows and was expecting 0 or 1' } };
                }
                return { data: res.data.length === 1 ? res.data[0] : null, error: null };
              }
              return { data: res.data, error: null };
            },
            then: (resolve, reject) => executeUpdate(updates, selFields).then(resolve, reject),
          };
        },
        then: (resolve, reject) => executeUpdate(updates).then(resolve, reject),
      };
      return updateChain;
    },
    then: (resolve, reject) => {
      return executeQuery().then(resolve, reject);
    }
  };

  async function executeUpdate(updates, selFields) {
    mockOperationsLog.push({ type: 'update_execute', table: tableName, clientType, updates, filters });

    if (tableName === 'video_access') {
      if (mockVideoAccessThrows) throw mockVideoAccessThrows;
      if (mockVideoAccessUpdateError) {
        return { data: mockVideoAccessUpdateData, error: mockVideoAccessUpdateError };
      }
    }

    if (tableName === 'enrollments') {
      mockEnrollmentUpdateCallCount++;
      if (mockEnrollmentsThrows) throw mockEnrollmentsThrows;
      if (mockEnrollmentsUpdateErrorFunc) {
        const customErr = mockEnrollmentsUpdateErrorFunc(updates, filters);
        if (customErr) return { data: mockEnrollmentsUpdateData, error: customErr };
      } else if (mockEnrollmentsUpdateError) {
        return { data: mockEnrollmentsUpdateData, error: mockEnrollmentsUpdateError };
      }
    }

    if (tableName === 'checkout_orders') {
      mockOrderUpdateCallCount++;
      if (mockOrdersThrows) throw mockOrdersThrows;
      if (mockOrdersUpdateOverride !== null) {
        return mockOrdersUpdateOverride;
      }
      if (mockOrdersUpdateError) {
        return { data: null, error: mockOrdersUpdateError };
      }
    }

    let tableMap = null;
    if (tableName === 'checkout_orders') tableMap = mockOrdersTable;
    if (tableName === 'video_access') tableMap = mockVideoAccessTable;
    if (tableName === 'enrollments') tableMap = mockEnrollmentsTable;

    const matched = [];
    if (tableMap) {
      for (const id in tableMap) {
        const item = tableMap[id];
        let matches = true;
        for (const f of filters) {
          if (f.type === 'eq' && item[f.col] !== f.val) matches = false;
          if (f.type === 'in' && (!Array.isArray(f.vals) || !f.vals.includes(item[f.col]))) matches = false;
          if (f.type === 'is' && item[f.col] !== f.val) matches = false;
        }
        if (matches) {
          Object.assign(item, updates);
          matched.push({ ...item });
        }
      }
    }

    return {
      data: matched,
      error: null,
    };
  }

  async function executeQuery() {
    mockOperationsLog.push({ type: 'select_query', table: tableName, clientType, filters });
    let rows = [];
    if (tableName === 'users') {
      rows = Object.values(mockUsersTable);
    } else if (tableName === 'checkout_orders') {
      rows = Object.values(mockOrdersTable);
    } else if (tableName === 'video_access') {
      rows = Object.values(mockVideoAccessTable);
    } else if (tableName === 'enrollments') {
      rows = Object.values(mockEnrollmentsTable);
    }

    const filtered = rows.filter(item => {
      for (const f of filters) {
        if (f.type === 'eq' && item[f.col] !== f.val) return false;
        if (f.type === 'in' && (!Array.isArray(f.vals) || !f.vals.includes(item[f.col]))) return false;
        if (f.type === 'is' && item[f.col] !== f.val) return false;
        if (f.type === 'not') {
          if (f.op === 'is' && item[f.col] === f.val) return false;
        }
      }
      return true;
    });

    return { data: filtered, error: null };
  }

  return chain;
}

// 4. Mock Supabase Clients
const mockSessionSupabase = {
  auth: {
    getUser: async () => {
      if (mockSessionAuthError) return { data: { user: null }, error: mockSessionAuthError };
      return { data: { user: mockSessionUser }, error: null };
    }
  },
  from: (table) => createQueryChain(table, 'session'),
};

const mockAdminSupabase = {
  auth: {
    admin: {
      listUsers: async () => ({ data: { users: [] }, error: null }),
    }
  },
  from: (table) => createQueryChain(table, 'admin'),
};

// 5. Intercept module resolution with explicit allowlist
const ALLOWED_IMPORT_EXACT = new Set([
  'server-only',
  '@/utils/supabase/server',
  '@/utils/supabase/admin',
  'next/cache',
  '@/lib/notifications.server',
]);

const origResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  if (ALLOWED_IMPORT_EXACT.has(request)) {
    return 'mock-' + request.replace(/[@/]/g, '-');
  }
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..');
    const rel = request.slice(2);
    // Allow real project modules needed by production actions
    if (
      rel === 'lib/access-tier' ||
      rel === 'lib/access-tier.server' ||
      rel === 'utils/marketing-admin-auth' ||
      rel.startsWith('app/(lms)/(dashboard)/admin/marketing/')
    ) {
      const absPath = path.resolve(rootDir, 'src', rel);
      return origResolve.call(this, absPath, parent, isMain, options);
    }
    throw new Error(`STRICT POLICY VIOLATION: untrusted internal import '${request}'`);
  }
  // Allow local relative or absolute files within repository
  if (request.startsWith('.') || path.isAbsolute(request)) {
    return origResolve.call(this, request, parent, isMain, options);
  }
  if (request.startsWith('node:') || ['assert', 'path', 'fs', 'module', 'typescript'].includes(request)) {
    return origResolve.call(this, request, parent, isMain, options);
  }
  throw new Error(`STRICT POLICY VIOLATION: unexpected third-party or network import '${request}'`);
};

require.cache['mock-server-only'] = {
  id: 'mock-server-only',
  filename: 'mock-server-only',
  loaded: true,
  exports: {}
};

require.cache['mock---utils-supabase-server'] = {
  id: 'mock---utils-supabase-server',
  filename: 'mock---utils-supabase-server',
  loaded: true,
  exports: {
    createClient: async () => mockSessionSupabase
  }
};

require.cache['mock---utils-supabase-admin'] = {
  id: 'mock---utils-supabase-admin',
  filename: 'mock---utils-supabase-admin',
  loaded: true,
  exports: {
    createAdminClient: () => {
      mockAdminClientInvoked = true;
      return mockAdminSupabase;
    }
  }
};

require.cache['mock-next-cache'] = {
  id: 'mock-next-cache',
  filename: 'mock-next-cache',
  loaded: true,
  exports: {
    revalidatePath: (p) => {
      mockRevalidatedPaths.push(p);
    }
  }
};

require.cache['mock---lib-notifications.server'] = {
  id: 'mock---lib-notifications.server',
  filename: 'mock---lib-notifications.server',
  loaded: true,
  exports: {
    sendInAppNotification: async (payload) => {
      mockOperationsLog.push({ type: 'notification_dispatch', payload });
      if (mockNotificationThrows) throw mockNotificationThrows;
      mockNotificationsSent.push(payload);
    },
    notifyAdmins: async () => {}
  }
};

// Load production actions
const actions = require('../src/app/(lms)/(dashboard)/admin/marketing/actions');

// ==============================================================================
// TEST SUITES
// ==============================================================================

test('SUITE 1: Caller Authorization & Status Validation Enforcement', async (t) => {
  t.beforeEach(() => {
    resetMockState();
  });

  await t.test('1.1 Anonymous caller fails with 401 before elevated client or queries', async () => {
    mockSessionUser = null;
    const res = await actions.updateOrderStatus('ord-1', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /unauthorized/i);
    assert.strictEqual(mockAdminClientInvoked, false);
    assert.strictEqual(mockNotificationsSent.length, 0);
  });

  await t.test('1.2 Siswa caller fails with 403 before elevated client or queries', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };
    const res = await actions.updateOrderStatus('ord-1', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /forbidden/i);
    assert.strictEqual(mockAdminClientInvoked, false);
  });

  await t.test('1.3 Mentor caller fails with 403 before elevated client or queries', async () => {
    mockSessionUser = { id: 'mentor-1', email: 'mentor@test.com' };
    mockUsersTable['mentor-1'] = { id: 'mentor-1', role: 'mentor' };
    const res = await actions.updateOrderStatus('ord-1', 'rejected');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /forbidden/i);
    assert.strictEqual(mockAdminClientInvoked, false);
  });

  await t.test('1.4 Buyer with null role fails with 403 before elevated client or queries', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };
    const res = await actions.updateOrderStatus('ord-1', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /forbidden/i);
    assert.strictEqual(mockAdminClientInvoked, false);
  });

  await t.test('1.5 Status confirmed is rejected with exact directive error without writes', async () => {
    const res = await actions.updateOrderStatus('ord-1', 'confirmed');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Konfirmasi dan persetujuan pembayaran pesanan harus diproses melalui fungsi confirmCheckoutOrder.');
    assert.strictEqual(mockAdminClientInvoked, false);
  });

  await t.test('1.6 Status paid is rejected with exact directive error without writes', async () => {
    const res = await actions.updateOrderStatus('ord-1', 'paid');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Konfirmasi dan persetujuan pembayaran pesanan harus diproses melalui fungsi confirmCheckoutOrder.');
    assert.strictEqual(mockAdminClientInvoked, false);
  });

  await t.test('1.7 Status pending is rejected as invalid without writes', async () => {
    const res = await actions.updateOrderStatus('ord-1', 'pending');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Status pesanan tidak valid.');
    assert.strictEqual(mockAdminClientInvoked, false);
  });

  await t.test('1.8 Arbitrary invalid status strings are rejected without writes', async () => {
    for (const invalid of ['draft', 'approved', 'refunded', '', ' ', 'SELECT', '__proto__']) {
      const res = await actions.updateOrderStatus('ord-1', invalid);
      assert.strictEqual(res.success, false, `Expected failure for status ${invalid}`);
      assert.strictEqual(res.error, 'Status pesanan tidak valid.');
      assert.strictEqual(mockAdminClientInvoked, false);
    }
  });
});

test('SUITE 2: Realistic Seed Provenance Isolation (Rejected & Cancelled)', async (t) => {
  t.beforeEach(() => {
    resetMockState();

    // Database Seed with Real World Constraint Satisfaction:
    // UNIQUE(user_id, batch_id) on enrollments
    // UNIQUE(user_id, program_id) on video_access

    // Orders
    mockOrdersTable['ord-target'] = {
      id: 'ord-target',
      user_id: 'user-alice',
      program_id: 'prog-web',
      program_name: 'Fullstack Web',
      status: 'pending',
      tier_type: 'complete',
    };
    mockOrdersTable['ord-alice-mobile'] = {
      id: 'ord-alice-mobile',
      user_id: 'user-alice',
      program_id: 'prog-mobile',
      program_name: 'Flutter Mobile',
      status: 'confirmed',
      tier_type: 'complete',
    };
    mockOrdersTable['ord-bob'] = {
      id: 'ord-bob',
      user_id: 'user-bob',
      program_id: 'prog-web',
      program_name: 'Fullstack Web',
      status: 'confirmed',
      tier_type: 'complete',
    };

    // Video access: distinct (user_id, program_id)
    mockVideoAccessTable['va-target'] = {
      id: 'va-target',
      order_id: 'ord-target',
      user_id: 'user-alice',
      program_id: 'prog-web',
      is_active: true,
    };
    mockVideoAccessTable['va-alice-mobile'] = {
      id: 'va-alice-mobile',
      order_id: 'ord-alice-mobile',
      user_id: 'user-alice',
      program_id: 'prog-mobile', // distinct program
      is_active: true,
    };
    mockVideoAccessTable['va-bob'] = {
      id: 'va-bob',
      order_id: 'ord-bob',
      user_id: 'user-bob', // distinct user
      program_id: 'prog-web',
      is_active: true,
    };

    // Enrollments: distinct (user_id, batch_id)
    // 1. Linked to target order (Alice in Web Batch 1)
    mockEnrollmentsTable['en-target'] = {
      id: 'en-target',
      user_id: 'user-alice',
      batch_id: 'batch-web-1',
      checkout_order_id: 'ord-target',
      status: 'aktif',
      enrollment_source: 'checkout',
      status_reason: null,
    };
    // 2. Legitimate manual grant (Alice in Web Batch 2 - distinct batch)
    mockEnrollmentsTable['en-manual'] = {
      id: 'en-manual',
      user_id: 'user-alice',
      batch_id: 'batch-web-2',
      checkout_order_id: null,
      status: 'aktif',
      enrollment_source: 'manual_admin',
      status_reason: null,
    };
    // 3. Legitimate earlier order A (Alice in Web Batch 3 - distinct batch)
    mockEnrollmentsTable['en-earlier-ord'] = {
      id: 'en-earlier-ord',
      user_id: 'user-alice',
      batch_id: 'batch-web-3',
      checkout_order_id: 'ord-earlier',
      status: 'aktif',
      enrollment_source: 'checkout',
      status_reason: null,
    };
    // 4. Legitimate other program enrollment (Alice in Mobile Batch 1)
    mockEnrollmentsTable['en-alice-mobile'] = {
      id: 'en-alice-mobile',
      user_id: 'user-alice',
      batch_id: 'batch-mobile-1',
      checkout_order_id: 'ord-alice-mobile',
      status: 'aktif',
      enrollment_source: 'checkout',
      status_reason: null,
    };
    // 5. Bob enrollment (Bob in Web Batch 1 - same batch as Alice target, but distinct user)
    mockEnrollmentsTable['en-bob'] = {
      id: 'en-bob',
      user_id: 'user-bob',
      batch_id: 'batch-web-1',
      checkout_order_id: 'ord-bob',
      status: 'aktif',
      enrollment_source: 'checkout',
      status_reason: null,
    };
  });

  await t.test('2.1 Status rejected revokes ONLY target-linked enrollment and target video, leaving manual and other-source intact', async () => {
    const res = await actions.updateOrderStatus('ord-target', 'rejected', 'Catatan admin', 'Bukti buram');
    assert.strictEqual(res.success, true);

    // Target order state
    assert.strictEqual(mockOrdersTable['ord-target'].status, 'rejected');
    assert.strictEqual(mockOrdersTable['ord-target'].access_granted, false);
    assert.strictEqual(mockOrdersTable['ord-target'].admin_notes, 'Catatan admin');
    assert.strictEqual(mockOrdersTable['ord-target'].rejected_reason, 'Bukti buram');

    // Video access isolation
    assert.strictEqual(mockVideoAccessTable['va-target'].is_active, false);
    assert.strictEqual(mockVideoAccessTable['va-alice-mobile'].is_active, true, 'Alice mobile video must stay active');
    assert.strictEqual(mockVideoAccessTable['va-bob'].is_active, true, 'Bob video must stay active');

    // Enrollment isolation: ONLY target is nonaktif
    assert.strictEqual(mockEnrollmentsTable['en-target'].status, 'nonaktif');
    assert.strictEqual(mockEnrollmentsTable['en-target'].status_reason, 'Pesanan ditolak: Bukti buram');

    assert.strictEqual(mockEnrollmentsTable['en-manual'].status, 'aktif', 'Manual grant must NOT be revoked');
    assert.strictEqual(mockEnrollmentsTable['en-manual'].status_reason, null);

    assert.strictEqual(mockEnrollmentsTable['en-earlier-ord'].status, 'aktif', 'Order A grant must NOT be revoked');
    assert.strictEqual(mockEnrollmentsTable['en-earlier-ord'].status_reason, null);

    assert.strictEqual(mockEnrollmentsTable['en-alice-mobile'].status, 'aktif', 'Other program grant must NOT be revoked');
    assert.strictEqual(mockEnrollmentsTable['en-bob'].status, 'aktif', 'Bob grant must NOT be revoked');

    // Strictly forbidden tables were NEVER queried
    assert.strictEqual(mockQueriedForbiddenTables.length, 0);

    // Notification check
    assert.strictEqual(mockNotificationsSent.length, 1);
    assert.strictEqual(mockNotificationsSent[0].userId, 'user-alice');
    assert.match(mockNotificationsSent[0].title, /Pembayaran Memerlukan Tindakan/i);
    assert.match(mockNotificationsSent[0].message, /Bukti buram/);
    assert.strictEqual(mockNotificationsSent[0].actionUrl, '/pembeli/payment/ord-target');
  });

  await t.test('2.2 Status cancelled revokes ONLY target-linked enrollment and target video, leaving manual and other-source intact', async () => {
    const res = await actions.updateOrderStatus('ord-target', 'cancelled');
    assert.strictEqual(res.success, true);

    // Target order state
    assert.strictEqual(mockOrdersTable['ord-target'].status, 'cancelled');
    assert.strictEqual(mockOrdersTable['ord-target'].access_granted, false);

    // Video access isolation
    assert.strictEqual(mockVideoAccessTable['va-target'].is_active, false);
    assert.strictEqual(mockVideoAccessTable['va-alice-mobile'].is_active, true);
    assert.strictEqual(mockVideoAccessTable['va-bob'].is_active, true);

    // Enrollment isolation
    assert.strictEqual(mockEnrollmentsTable['en-target'].status, 'nonaktif');
    assert.strictEqual(mockEnrollmentsTable['en-target'].status_reason, 'Pesanan dibatalkan');

    assert.strictEqual(mockEnrollmentsTable['en-manual'].status, 'aktif', 'Manual grant must remain active');
    assert.strictEqual(mockEnrollmentsTable['en-earlier-ord'].status, 'aktif', 'Order A grant must remain active');
    assert.strictEqual(mockEnrollmentsTable['en-alice-mobile'].status, 'aktif', 'Alice mobile grant must remain active');
    assert.strictEqual(mockEnrollmentsTable['en-bob'].status, 'aktif', 'Bob grant must remain active');

    // Forbidden tables batches / marketing_programs never queried
    assert.strictEqual(mockQueriedForbiddenTables.length, 0);

    // Notification check
    assert.strictEqual(mockNotificationsSent.length, 1);
    assert.strictEqual(mockNotificationsSent[0].userId, 'user-alice');
    assert.strictEqual(mockNotificationsSent[0].title, 'Pesanan Dibatalkan');
    assert.strictEqual(mockNotificationsSent[0].actionUrl, '/');
  });
});

test('SUITE 3: Zero-Row / Junior Tier Absence Is Not An Error', async (t) => {
  t.beforeEach(() => {
    resetMockState();
  });

  await t.test('3.1 Junior order with zero linked enrollments transitions cleanly and succeeds', async () => {
    mockOrdersTable['ord-junior'] = {
      id: 'ord-junior',
      user_id: 'user-junior',
      program_id: 'prog-self-paced',
      program_name: 'Self Paced Java',
      status: 'pending',
      tier_type: 'junior',
    };
    mockVideoAccessTable['va-junior'] = {
      id: 'va-junior',
      order_id: 'ord-junior',
      user_id: 'user-junior',
      program_id: 'prog-self-paced',
      is_active: true,
    };

    const res = await actions.updateOrderStatus('ord-junior', 'cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockOrdersTable['ord-junior'].status, 'cancelled');
    assert.strictEqual(mockVideoAccessTable['va-junior'].is_active, false);
    assert.strictEqual(mockNotificationsSent.length, 1);
  });

  await t.test('3.2 Order with zero video rows and zero enrollments transitions cleanly (absence not error)', async () => {
    mockOrdersTable['ord-zero-both'] = {
      id: 'ord-zero-both',
      user_id: 'user-charlie',
      program_id: 'prog-zero',
      program_name: 'Zero Tier',
      status: 'pending',
      tier_type: 'junior',
    };

    const res = await actions.updateOrderStatus('ord-zero-both', 'rejected', undefined, 'Tidak valid');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockOrdersTable['ord-zero-both'].status, 'rejected');
    assert.strictEqual(mockNotificationsSent.length, 1);
  });
});

test('SUITE 4: Precision Classification of Enum Errors (Negative & Positive Matrix)', async (t) => {
  t.beforeEach(() => {
    resetMockState();
    mockOrdersTable['ord-enum'] = {
      id: 'ord-enum',
      user_id: 'user-enum',
      program_id: 'prog-1',
      program_name: 'Class 1',
      status: 'pending',
    };
    mockEnrollmentsTable['en-enum'] = {
      id: 'en-enum',
      user_id: 'user-enum',
      batch_id: 'b-1',
      checkout_order_id: 'ord-enum',
      status: 'aktif',
    };
  });

  await t.test('4.1 Positive: Exact Postgres message triggers ONE fallback to mengundurkan_diri and succeeds', async () => {
    mockEnrollmentsUpdateErrorFunc = (updates) => {
      if (updates.status === 'nonaktif') {
        return {
          code: '22P02',
          message: 'invalid input value for enum enrollment_status: "nonaktif"',
        };
      }
      return null;
    };

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 2, 'Must try primary then exact one fallback');
    assert.strictEqual(mockEnrollmentsTable['en-enum'].status, 'mengundurkan_diri');
    assert.strictEqual(mockOrdersTable['ord-enum'].status, 'cancelled');
  });

  await t.test('4.2 Positive: Schema-qualified public.enrollment_status triggers ONE fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = (updates) => {
      if (updates.status === 'nonaktif') {
        return {
          code: '22P02',
          message: 'invalid input value for enum public.enrollment_status: "nonaktif"',
        };
      }
      return null;
    };

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 2);
    assert.strictEqual(mockEnrollmentsTable['en-enum'].status, 'mengundurkan_diri');
  });

  await t.test('4.3 Positive: Quoted "public"."enrollment_status" triggers ONE fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = (updates) => {
      if (updates.status === 'nonaktif') {
        return {
          code: '22P02',
          message: 'invalid input value for enum "public"."enrollment_status": "nonaktif"',
        };
      }
      return null;
    };

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 2);
    assert.strictEqual(mockEnrollmentsTable['en-enum'].status, 'mengundurkan_diri');
  });

  await t.test('4.4 Negative: UUID error mentioning enum only in hint fails closed without fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = () => ({
      code: '22P02',
      message: 'invalid input syntax for type uuid: "bad-id"',
      hint: 'While updating enrollment_status to nonaktif',
    });

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 1, 'Must NOT trigger fallback');
    assert.strictEqual(mockEnrollmentsTable['en-enum'].status, 'aktif');
    assert.strictEqual(mockOrdersTable['ord-enum'].status, 'pending');
    assert.strictEqual(mockNotificationsSent.length, 0);
  });

  await t.test('4.5 Negative: Value with substring nonaktif_extra fails closed without fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = () => ({
      code: '22P02',
      message: 'invalid input value for enum enrollment_status: "nonaktif_extra"',
    });

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 1);
    assert.strictEqual(mockOrdersTable['ord-enum'].status, 'pending');
  });

  await t.test('4.6 Negative: Wrong enum type legacy_enrollment_status fails closed without fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = () => ({
      code: '22P02',
      message: 'invalid input value for enum legacy_enrollment_status: "nonaktif"',
    });

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 1);
    assert.strictEqual(mockOrdersTable['ord-enum'].status, 'pending');
  });

  await t.test('4.7 Negative: Missing value in message fails closed without fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = () => ({
      code: '22P02',
      message: 'invalid input value for enum enrollment_status:',
    });

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 1);
  });

  await t.test('4.8 Negative: Arbitrary text tokens fail closed without fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = () => ({
      code: '22P02',
      message: 'enrollment_status was nonaktif during internal execution',
    });

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 1);
  });

  await t.test('4.9 Negative: 22P02 array type error fails closed without fallback', async () => {
    mockEnrollmentsUpdateErrorFunc = () => ({
      code: '22P02',
      message: 'malformed array literal: "nonaktif"',
    });

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 1);
  });

  await t.test('4.10 Negative: Permission 42501, constraint 23505, timeout fail closed without fallback', async () => {
    for (const err of [
      { code: '42501', message: 'permission denied for table enrollments' },
      { code: '23505', message: 'duplicate key value violates unique constraint' },
      { message: 'fetch failed: socket hang up' },
    ]) {
      resetMockState();
      mockOrdersTable['ord-enum'] = { id: 'ord-enum', user_id: 'user-enum', status: 'pending' };
      mockEnrollmentsTable['en-enum'] = { id: 'en-enum', checkout_order_id: 'ord-enum', status: 'aktif' };
      mockEnrollmentsUpdateErrorFunc = () => err;

      const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
      assert.strictEqual(res.success, false);
      assert.strictEqual(mockEnrollmentUpdateCallCount, 1);
      assert.strictEqual(mockOrdersTable['ord-enum'].status, 'pending');
    }
  });

  await t.test('4.11 Negative: Fallback update itself fails and blocks order update', async () => {
    mockEnrollmentsUpdateErrorFunc = (updates) => {
      if (updates.status === 'nonaktif') {
        return {
          code: '22P02',
          message: 'invalid input value for enum enrollment_status: "nonaktif"',
        };
      }
      return {
        code: '42501',
        message: 'permission denied on fallback update',
      };
    };

    const res = await actions.updateOrderStatus('ord-enum', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockEnrollmentUpdateCallCount, 2);
    assert.strictEqual(mockOrdersTable['ord-enum'].status, 'pending');
    assert.strictEqual(mockNotificationsSent.length, 0);
  });
});

test('SUITE 5: Terminal Receipt Shape Matrix & Cardinality Enforcement', async (t) => {
  t.beforeEach(() => {
    resetMockState();
    mockOrdersTable['ord-receipt'] = {
      id: 'ord-receipt',
      user_id: 'user-r',
      status: 'pending',
    };
    mockVideoAccessTable['va-r'] = {
      id: 'va-r',
      order_id: 'ord-receipt',
      user_id: 'user-r',
      program_id: 'prog-r',
      is_active: true,
    };
    mockEnrollmentsTable['en-r'] = {
      id: 'en-r',
      user_id: 'user-r',
      checkout_order_id: 'ord-receipt',
      status: 'aktif',
    };
  });

  const invalidShapes = [
    { label: 'null receipt', override: { data: null, error: null } },
    { label: 'empty array []', override: { data: [], error: null } },
    { label: '1-element array [{ id }]', override: { data: [{ id: 'ord-receipt' }], error: null } },
    { label: 'multi-element array [{ id }, { id }]', override: { data: [{ id: 'ord-receipt' }, { id: 'unrelated' }], error: null } },
    { label: 'primitive number 123', override: { data: 123, error: null } },
    { label: 'primitive string "ok"', override: { data: 'ok', error: null } },
    { label: 'empty object {}', override: { data: {}, error: null } },
    { label: 'object with wrong ID', override: { data: { id: 'wrong-id' }, error: null } },
    { label: 'object with number ID', override: { data: { id: 12345 }, error: null } },
  ];

  for (const { label, override } of invalidShapes) {
    await t.test(`5.1 Receipt shape rejection: ${label} fails closed`, async () => {
      mockOrdersUpdateOverride = override;
      const res = await actions.updateOrderStatus('ord-receipt', 'cancelled');
      assert.strictEqual(res.success, false);
      assert.match(res.error, /tidak ditemukan atau tidak dapat diperbarui/i);
      assert.strictEqual(mockNotificationsSent.length, 0);
      assert.strictEqual(mockRevalidatedPaths.length, 0);
    });
  }

  await t.test('5.2 Valid single plain record with exact ID succeeds', async () => {
    mockOrdersUpdateOverride = { data: { id: 'ord-receipt' }, error: null };
    const res = await actions.updateOrderStatus('ord-receipt', 'cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockNotificationsSent.length, 1);
    assert.ok(mockRevalidatedPaths.includes('/admin/marketing/orders'));
  });

  await t.test('5.3 Error dominates data on final order update receipt', async () => {
    mockOrdersUpdateOverride = {
      data: { id: 'ord-receipt' },
      error: { code: '23505', message: 'Order lock contention' },
    };
    const res = await actions.updateOrderStatus('ord-receipt', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Order lock contention');
    assert.strictEqual(mockNotificationsSent.length, 0);
    assert.strictEqual(mockRevalidatedPaths.length, 0);
  });
});

test('SUITE 6: Multi-Stage Error Propagation, Error+Data Dominance & Non-Atomic Partial State', async (t) => {
  t.beforeEach(() => {
    resetMockState();
    mockOrdersTable['ord-stage'] = {
      id: 'ord-stage',
      user_id: 'user-stage',
      program_id: 'prog-stage',
      program_name: 'Stage Test',
      status: 'pending',
    };
    mockVideoAccessTable['va-stage'] = {
      id: 'va-stage',
      order_id: 'ord-stage',
      user_id: 'user-stage',
      program_id: 'prog-stage',
      is_active: true,
    };
    mockEnrollmentsTable['en-stage'] = {
      id: 'en-stage',
      user_id: 'user-stage',
      checkout_order_id: 'ord-stage',
      status: 'aktif',
    };
  });

  await t.test('6.1 Video revoke error (with data contaminated) halts before enrollment or order writes', async () => {
    mockVideoAccessUpdateError = { code: '500', message: 'Video storage lock failed' };
    mockVideoAccessUpdateData = [{ id: 'va-stage', is_active: false }];

    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Video storage lock failed');

    // Video update was rejected by error
    assert.strictEqual(mockEnrollmentUpdateCallCount, 0);
    assert.strictEqual(mockEnrollmentsTable['en-stage'].status, 'aktif');
    assert.strictEqual(mockOrderUpdateCallCount, 0);
    assert.strictEqual(mockOrdersTable['ord-stage'].status, 'pending');
    assert.strictEqual(mockNotificationsSent.length, 0);
  });

  await t.test('6.2 Video revoke throw halts before enrollment or order writes', async () => {
    mockVideoAccessThrows = new Error('TCP connection severed during video revoke');

    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Terjadi kesalahan server.');
    assert.strictEqual(mockEnrollmentUpdateCallCount, 0);
    assert.strictEqual(mockOrderUpdateCallCount, 0);
    assert.strictEqual(mockNotificationsSent.length, 0);
  });

  await t.test('6.3 Primary enrollment error (with data contaminated) leaves video committed (partial state acknowledged)', async () => {
    mockEnrollmentsUpdateError = { code: '400', message: 'Enrollment foreign key violation' };
    mockEnrollmentsUpdateData = [{ id: 'en-stage', status: 'nonaktif' }];

    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Enrollment foreign key violation');

    // Video revoke was committed before enrollment error
    assert.strictEqual(mockVideoAccessTable['va-stage'].is_active, false);
    // Enrollment remains unchanged
    assert.strictEqual(mockEnrollmentsTable['en-stage'].status, 'aktif');
    // Order update was NOT executed
    assert.strictEqual(mockOrderUpdateCallCount, 0);
    assert.strictEqual(mockOrdersTable['ord-stage'].status, 'pending');
    assert.strictEqual(mockNotificationsSent.length, 0);
  });

  await t.test('6.4 Primary enrollment throw leaves video committed and halts before order update', async () => {
    mockEnrollmentsThrows = new Error('Enrollment RPC memory exhausted');

    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Terjadi kesalahan server.');
    assert.strictEqual(mockVideoAccessTable['va-stage'].is_active, false);
    assert.strictEqual(mockOrderUpdateCallCount, 0);
    assert.strictEqual(mockNotificationsSent.length, 0);
  });

  await t.test('6.4a Acknowledged order update error stops after earlier mutations, without notification', async () => {
    mockOrdersUpdateError = { code: '23514', message: 'Order constraint rejected update' };
    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Order constraint rejected update');
    assert.strictEqual(mockVideoAccessTable['va-stage'].is_active, false);
    assert.strictEqual(mockEnrollmentsTable['en-stage'].status, 'nonaktif');
    assert.strictEqual(mockOrdersTable['ord-stage'].status, 'pending');
    assert.strictEqual(mockOrderUpdateCallCount, 1);
    assert.deepEqual(mockNotificationsSent, []);
    assert.deepEqual(mockRevalidatedPaths, []);
  });

  await t.test('6.4b A genuinely absent order returns failure on zero affected rows', async () => {
    const res = await actions.updateOrderStatus('ord-missing', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /tidak ditemukan/);
    assert.strictEqual(mockOrderUpdateCallCount, 1);
    assert.strictEqual(mockVideoAccessTable['va-stage'].is_active, true);
    assert.strictEqual(mockEnrollmentsTable['en-stage'].status, 'aktif');
    assert.deepEqual(mockNotificationsSent, []);
    assert.deepEqual(mockRevalidatedPaths, []);
    assert.deepEqual(mockQueriedForbiddenTables, []);
  });

  await t.test('6.4c Legacy fallback throw stops before order update; earlier video revoke is not rolled back', async () => {
    mockEnrollmentsUpdateErrorFunc = updates => {
      if (updates.status === 'nonaktif') return {
        code: '22P02', message: 'invalid input value for enum enrollment_status: "nonaktif"',
      };
      throw new Error('Legacy fallback response lost');
    };
    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Terjadi kesalahan server.');
    assert.strictEqual(mockEnrollmentUpdateCallCount, 2);
    assert.strictEqual(mockVideoAccessTable['va-stage'].is_active, false);
    assert.strictEqual(mockOrderUpdateCallCount, 0);
    assert.deepEqual(mockNotificationsSent, []);
    assert.deepEqual(mockRevalidatedPaths, []);
    assert.deepEqual(mockQueriedForbiddenTables, []);
  });

  await t.test('6.4d Legacy fallback error takes precedence over accompanying data', async () => {
    mockEnrollmentsUpdateErrorFunc = updates => updates.status === 'nonaktif'
      ? { code: '22P02', message: 'invalid input value for enum enrollment_status: "nonaktif"' }
      : { code: '42501', message: 'Legacy update denied' };
    mockEnrollmentsUpdateData = [{ id: 'en-stage', status: 'mengundurkan_diri' }];
    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Legacy update denied');
    assert.strictEqual(mockEnrollmentUpdateCallCount, 2);
    assert.strictEqual(mockOrderUpdateCallCount, 0);
    assert.deepEqual(mockNotificationsSent, []);
    assert.deepEqual(mockRevalidatedPaths, []);
  });

  await t.test('6.5 Final order update throw leaves earlier video and enrollment committed', async () => {
    mockOrdersThrows = new Error('Order transaction serialization failure');

    const res = await actions.updateOrderStatus('ord-stage', 'cancelled');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.error, 'Terjadi kesalahan server.');

    // Earlier mutations were committed
    assert.strictEqual(mockVideoAccessTable['va-stage'].is_active, false);
    assert.strictEqual(mockEnrollmentsTable['en-stage'].status, 'nonaktif');
    // Order status remains pending
    assert.strictEqual(mockOrdersTable['ord-stage'].status, 'pending');
    assert.strictEqual(mockNotificationsSent.length, 0);
  });
});

test('SUITE 7: Notification Error Isolation & Invariant Cross-Source Integrity', async (t) => {
  t.beforeEach(() => {
    resetMockState();
    mockOrdersTable['ord-7'] = {
      id: 'ord-7',
      user_id: 'user-7',
      program_id: 'prog-7',
      program_name: 'Prog 7',
      status: 'pending',
    };
  });

  await t.test('7.1 Notification query error fails closed without leaking DTO, while core update retains success', async () => {
    mockNotificationOrderQueryError = { code: '500', message: 'Read failure on notification' };
    mockNotificationOrderQueryResult = { user_id: 'leaked-user-dto', program_name: 'Leaked Program' };

    const res = await actions.updateOrderStatus('ord-7', 'cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockOrdersTable['ord-7'].status, 'cancelled');
    // Corrupted DTO was NOT sent
    assert.strictEqual(mockNotificationsSent.length, 0);
    assert.ok(mockRevalidatedPaths.includes('/admin/marketing/orders'));
  });

  await t.test('7.2 Notification dispatch exception is caught and does not claim rollback of committed order update', async () => {
    mockNotificationThrows = new Error('In-app notification broker unreachable');

    const res = await actions.updateOrderStatus('ord-7', 'cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockOrdersTable['ord-7'].status, 'cancelled');
    assert.strictEqual(mockOperationsLog.filter(op => op.type === 'notification_dispatch').length, 1);
    assert.deepEqual(mockNotificationsSent, []);
    assert.ok(mockRevalidatedPaths.includes('/admin/marketing/orders'));
  });

  await t.test('7.3 Cross-Source Invariant: Rejected invalid Order B never wipes legitimate enrollment from valid Order A or manual grant', async () => {
    // Seed User X with:
    // 1. Legitimate Manual Enrollment in Batch 1
    mockEnrollmentsTable['en-valid-manual'] = {
      id: 'en-valid-manual',
      user_id: 'user-x',
      batch_id: 'batch-shared-1',
      checkout_order_id: null,
      status: 'aktif',
      enrollment_source: 'manual_admin',
    };
    // 2. Legitimate Order A in Batch 2
    mockOrdersTable['ord-a-valid'] = {
      id: 'ord-a-valid',
      user_id: 'user-x',
      program_id: 'prog-shared',
      status: 'confirmed',
    };
    mockEnrollmentsTable['en-valid-ord-a'] = {
      id: 'en-valid-ord-a',
      user_id: 'user-x',
      batch_id: 'batch-shared-2',
      checkout_order_id: 'ord-a-valid',
      status: 'aktif',
      enrollment_source: 'checkout',
    };

    // 3. Spurious/Unpaid Order B created by user
    mockOrdersTable['ord-b-invalid'] = {
      id: 'ord-b-invalid',
      user_id: 'user-x',
      program_id: 'prog-shared',
      status: 'pending',
    };

    // Admin rejects Order B
    const res = await actions.updateOrderStatus('ord-b-invalid', 'rejected', undefined, 'Bukti palsu');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockOrdersTable['ord-b-invalid'].status, 'rejected');

    // Both legitimate enrollments MUST stay 'aktif'
    assert.strictEqual(mockEnrollmentsTable['en-valid-manual'].status, 'aktif');
    assert.strictEqual(mockEnrollmentsTable['en-valid-ord-a'].status, 'aktif');

    // Ensure no broad tables queried
    assert.strictEqual(mockQueriedForbiddenTables.length, 0);
  });
});
