/**
 * tests/marketing-security.test.cjs
 * Comprehensive Offline Behavior Regression Tests for LMS Web Marketing Security & Authorization
 * 
 * Runs using Node.js built-in `node:test` and `node:assert`.
 * Executes touched production TypeScript modules via typescript.transpileModule
 * with zero network, zero live Supabase connection, and zero secrets.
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
let mockUsersRoleQueryError = null;
let mockUsersTable = {};
let mockOrdersTable = {};
let mockVideoAccessTable = {};
let mockPaymentAccountsTable = {};
let mockMarketingProgramsTable = [];
let mockMarketingContentTable = [];
let mockAdminClientInvoked = false;
let mockStorageUploads = [];
let mockStorageSignedUrls = [];
let mockWritesExecuted = [];
let mockRpcExecuted = [];
let mockBeforeUpdateHook = null;

function resetMockState() {
  mockSessionUser = null;
  mockSessionAuthError = null;
  mockUsersRoleQueryError = null;
  mockUsersTable = {};
  mockOrdersTable = {};
  mockVideoAccessTable = {};
  mockPaymentAccountsTable = {
    'acc-1': { id: 'acc-1', provider_name: 'BCA', account_number: '1234', is_active: true }
  };
  mockMarketingProgramsTable = [
    { id: 'prog-1', slug: 'web-dev', name: 'Web Dev', is_active: true, sort_order: 1 }
  ];
  mockMarketingContentTable = [
    { id: 'sec-1', section_key: 'hero', label: 'Hero', data: { title: 'LMS E17' } }
  ];
  mockAdminClientInvoked = false;
  mockStorageUploads = [];
  mockStorageSignedUrls = [];
  mockWritesExecuted = [];
  mockRpcExecuted = [];
  mockBeforeUpdateHook = null;
}

// Helper query chain builder
function createQueryChain(tableName, clientType = 'session') {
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
      if (tableName === 'users' && mockUsersRoleQueryError) {
        return { data: null, error: mockUsersRoleQueryError };
      }
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: new Error(`Row not found in ${tableName}`) };
      }
      return { data: res.data[0], error: null };
    },
    maybeSingle: async () => {
      if (tableName === 'users' && mockUsersRoleQueryError) {
        return { data: null, error: mockUsersRoleQueryError };
      }
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: null };
      }
      return { data: res.data[0], error: null };
    },
    insert: async (records) => {
      mockWritesExecuted.push({ type: 'insert', table: tableName, clientType, records });
      const recs = Array.isArray(records) ? records : [records];
      const inserted = recs.map((r, i) => ({ id: r.id || `gen-${Date.now()}-${i}`, ...r }));
      inserted.forEach(r => {
        if (tableName === 'payment_accounts') mockPaymentAccountsTable[r.id] = r;
        if (tableName === 'checkout_orders') mockOrdersTable[r.id] = r;
        if (tableName === 'video_access') mockVideoAccessTable[r.id] = r;
      });
      return {
        data: inserted[0],
        error: null,
        select: () => ({ single: async () => ({ data: inserted[0], error: null }) })
      };
    },
    upsert: async (records) => {
      mockWritesExecuted.push({ type: 'upsert', table: tableName, clientType, records });
      const rec = Array.isArray(records) ? records[0] : records;
      const id = rec.id || `upsert-${Date.now()}`;
      if (tableName === 'video_access') mockVideoAccessTable[id] = { id, ...rec };
      return { error: null };
    },
    update: (updates) => {
      const updateChain = {
        eq: (col, val) => {
          filters.push({ type: 'eq', col, val });
          return updateChain;
        },
        in: (col, vals) => {
          filters.push({ type: 'in', col, vals });
          return updateChain;
        },
        select: (selFields) => ({
          single: async () => {
            const res = await executeUpdate(updates, selFields);
            if (!res.data || res.data.length === 0) {
              return { data: null, error: new Error('No row updated') };
            }
            return { data: res.data[0], error: null };
          },
          maybeSingle: async () => {
            const res = await executeUpdate(updates, selFields);
            return { data: res.data && res.data.length > 0 ? res.data[0] : null, error: null };
          },
          then: (resolve, reject) => executeUpdate(updates, selFields).then(resolve, reject),
        }),
        then: (resolve, reject) => executeUpdate(updates).then(resolve, reject),
      };
      return updateChain;
    },
    delete: () => {
      return {
        eq: (col, val) => {
          mockWritesExecuted.push({ type: 'delete', table: tableName, clientType, col, val });
          if (tableName === 'payment_accounts') delete mockPaymentAccountsTable[val];
          return { error: null };
        }
      };
    },
    then: (resolve, reject) => {
      return executeQuery().then(resolve, reject);
    }
  };

  async function executeUpdate(updates, selFields) {
    if (mockBeforeUpdateHook) {
      await mockBeforeUpdateHook();
    }

    mockWritesExecuted.push({ type: 'update', table: tableName, clientType, updates, filters });
    let target = null;
    let tableMap = null;

    if (tableName === 'checkout_orders') tableMap = mockOrdersTable;
    if (tableName === 'video_access') tableMap = mockVideoAccessTable;
    if (tableName === 'payment_accounts') tableMap = mockPaymentAccountsTable;

    if (tableMap) {
      for (const id in tableMap) {
        const item = tableMap[id];
        let matches = true;
        for (const f of filters) {
          if (f.type === 'eq' && item[f.col] !== f.val) matches = false;
          if (f.type === 'in' && !f.vals.includes(item[f.col])) matches = false;
        }
        if (matches) {
          Object.assign(item, updates);
          target = item;
          break;
        }
      }
    }

    return {
      data: target ? [target] : [],
      error: null,
      select: () => ({
        single: async () => ({
          data: target,
          error: target ? null : new Error('No row updated')
        }),
        maybeSingle: async () => ({
          data: target,
          error: null
        })
      })
    };
  }

  async function executeQuery() {
    let rows = [];
    if (tableName === 'users') {
      rows = Object.values(mockUsersTable);
    } else if (tableName === 'checkout_orders') {
      rows = Object.values(mockOrdersTable);
    } else if (tableName === 'payment_accounts') {
      rows = Object.values(mockPaymentAccountsTable);
    } else if (tableName === 'video_access') {
      rows = Object.values(mockVideoAccessTable);
    } else if (tableName === 'marketing_content') {
      rows = [...mockMarketingContentTable];
    } else if (tableName === 'marketing_programs') {
      rows = [...mockMarketingProgramsTable];
    } else if (tableName === 'programs') {
      rows = [{ id: 'lms-prog-1', name: 'LMS Program' }];
    } else if (tableName === 'batches') {
      rows = [{ id: 'batch-1', name: 'Batch 1', program_id: 'lms-prog-1' }];
    }

    for (const f of filters) {
      if (f.type === 'eq') {
        rows = rows.filter(r => r[f.col] === f.val);
      } else if (f.type === 'in') {
        rows = rows.filter(r => f.vals.includes(r[f.col]));
      }
    }

    return { data: rows, error: null };
  }

  return chain;
}

// 3. Mock Supabase Server Client
const mockSessionSupabase = {
  auth: {
    getUser: async () => {
      if (mockSessionAuthError) {
        return { data: { user: null }, error: mockSessionAuthError };
      }
      return { data: { user: mockSessionUser }, error: null };
    }
  },
  from: (table) => createQueryChain(table, 'session'),
  storage: {
    from: (bucket) => ({
      upload: async (fileName, file, opts) => {
        mockStorageUploads.push({ bucket, fileName, file });
        return { data: { path: fileName }, error: null };
      },
      createSignedUrl: async (path, expiry) => {
        return { data: { signedUrl: `https://signed.supabase.co/${bucket}/${path}?token=session` }, error: null };
      }
    })
  },
  rpc: async (func, args) => {
    mockRpcExecuted.push({ func, args });
    return { data: { success: true }, error: null };
  }
};

// 4. Mock Supabase Admin Client
const mockAdminSupabase = {
  auth: {
    admin: {
      listUsers: async () => ({
        data: {
          users: [
            {
              id: 'user-raw-1',
              email: 'buyer@test.com',
              created_at: '2026-10-01',
              last_sign_in_at: null,
              app_metadata: { providers: ['email'] },
              user_metadata: { full_name: 'Buyer One', raw_secret_token: 'SECRET_SHOULD_BE_STRIPPED' }
            }
          ]
        },
        error: null
      })
    }
  },
  from: (table) => createQueryChain(table, 'admin'),
  storage: {
    from: (bucket) => ({
      createSignedUrl: async (path, expiry) => {
        mockStorageSignedUrls.push({ bucket, path, expiry });
        return { data: { signedUrl: `https://signed.supabase.co/${bucket}/${path}?token=admin-signed` }, error: null };
      }
    })
  }
};

// 5. Intercept module resolution to inject mocks
const origResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  if (request === 'server-only') return 'mock-server-only';
  if (request === '@/utils/supabase/server') return 'mock-supabase-server';
  if (request === '@/utils/supabase/public') return 'mock-supabase-public';
  if (request === '@/utils/supabase/admin') return 'mock-supabase-admin';
  if (request === 'next/cache') return 'mock-next-cache';
  if (request === '@/lib/notifications.server') return 'mock-notifications';
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..');
    const absPath = path.resolve(rootDir, 'src', request.slice(2));
    return origResolve.call(this, absPath, parent, isMain, options);
  }
  return origResolve.call(this, request, parent, isMain, options);
};

require.cache['mock-server-only'] = {
  id: 'mock-server-only',
  filename: 'mock-server-only',
  loaded: true,
  exports: {}
};

require.cache['mock-supabase-server'] = {
  id: 'mock-supabase-server',
  filename: 'mock-supabase-server',
  loaded: true,
  exports: {
    createClient: async () => mockSessionSupabase
  }
};

require.cache['mock-supabase-admin'] = {
  id: 'mock-supabase-admin',
  filename: 'mock-supabase-admin',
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
    revalidatePath: () => {},
    revalidateTag: () => {},
    // Katalog publik di-cache lintas request; di tes, cache diteruskan langsung ke fungsi aslinya.
    unstable_cache: fn => fn
  }
};

require.cache['mock-supabase-public'] = {
  id: 'mock-supabase-public',
  filename: 'mock-supabase-public',
  loaded: true,
  exports: {
    createPublicClient: () => mockSessionSupabase
  }
};

require.cache['mock-notifications'] = {
  id: 'mock-notifications',
  filename: 'mock-notifications',
  loaded: true,
  exports: {
    sendInAppNotification: async () => {},
    notifyAdmins: async () => {}
  }
};

// Import actual production code!
const authGuard = require('../src/utils/marketing-admin-auth');
const actions = require('../src/app/(lms)/(dashboard)/admin/marketing/actions');
const usersActions = require('../src/app/(lms)/(dashboard)/admin/marketing/leads/users-actions');
const leadsActions = require('../src/app/(lms)/(dashboard)/admin/marketing/leads-actions');
const programActions = require('../src/app/(lms)/(dashboard)/admin/marketing/program-actions');

// ====================================================================
// TEST SUITES
// ====================================================================

test('SUITE 1: Central verifyMarketingAdmin Auth Guard', async (t) => {
  t.beforeEach(() => resetMockState());

  await t.test('1.1 Anonymous caller is denied with status 401 (fail closed)', async () => {
    mockSessionUser = null;
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 401);
    assert.match(res.error, /Unauthorized/i);
  });

  await t.test('1.2 Auth session query error fails closed with 401', async () => {
    mockSessionAuthError = new Error('JWT expired');
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 401);
  });

  await t.test('1.3 Role query database error fails closed with 403', async () => {
    mockSessionUser = { id: 'user-err', email: 'user@test.com' };
    mockUsersRoleQueryError = new Error('Postgres connection pool exhausted');
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 403);
    assert.match(res.error, /Gagal memverifikasi/i);
  });

  await t.test('1.4 Role siswa in public.users is denied with 403', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 403);
    assert.match(res.error, /Forbidden/i);
  });

  await t.test('1.5 Role mentor in public.users is denied with 403', async () => {
    mockSessionUser = { id: 'mentor-1', email: 'mentor@test.com' };
    mockUsersTable['mentor-1'] = { id: 'mentor-1', role: 'mentor' };
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 403);
  });

  await t.test('1.6 Null role (new buyer) in public.users is denied with 403', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 403);
  });

  await t.test('1.7 Stale user_metadata.role = "admin" with non-admin DB role is denied (never trust user_metadata)', async () => {
    mockSessionUser = {
      id: 'attacker-1',
      email: 'attacker@test.com',
      user_metadata: { role: 'admin' },
      app_metadata: { role: 'admin' }
    };
    mockUsersTable['attacker-1'] = { id: 'attacker-1', role: 'siswa' };
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 403);
  });

  await t.test('1.8 Missing record in public.users fails closed with 403', async () => {
    mockSessionUser = { id: 'ghost-1', email: 'ghost@test.com' };
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 403);
  });

  await t.test('1.9 Real admin with public.users.role = "admin" is allowed', async () => {
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    const res = await authGuard.verifyMarketingAdmin();
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.user.id, 'admin-1');
  });
});

test('SUITE 2: Admin Actions Gate, Status Validation & Happy Path', async (t) => {
  t.beforeEach(() => resetMockState());

  await t.test('2.1 updateOrderStatus by unprivileged user fails BEFORE admin client is initialized', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };

    const res = await actions.updateOrderStatus('order-1', 'confirmed');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /Forbidden/i);
    assert.strictEqual(mockAdminClientInvoked, false, 'Admin client MUST NOT be initialized before auth rejection');
  });

  await t.test('2.2 updateOrderStatus validates runtime status against allowed values', async () => {
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };

    const res = await actions.updateOrderStatus('order-1', 'invalid_status_xyz');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /Status pesanan tidak valid/i);
    assert.strictEqual(mockAdminClientInvoked, false, 'Admin client not invoked on invalid input');
  });

  await t.test('2.3 confirmCheckoutOrder requires admin and validates targetStatus', async () => {
    mockSessionUser = { id: '11111111-1111-4111-a111-111111111111', email: 'siswa@test.com' };
    mockUsersTable['11111111-1111-4111-a111-111111111111'] = { id: '11111111-1111-4111-a111-111111111111', role: 'siswa' };
    const resSiswa = await actions.confirmCheckoutOrder('order-1');
    assert.strictEqual(resSiswa.success, false);
    assert.match(resSiswa.error, /Forbidden/i);

    mockSessionUser = { id: '22222222-2222-4222-a222-222222222222', email: 'admin@test.com' };
    mockUsersTable['22222222-2222-4222-a222-222222222222'] = { id: '22222222-2222-4222-a222-222222222222', role: 'admin' };
    const resInvalid = await actions.confirmCheckoutOrder('order-1', null, undefined, null, 'malicious_status');
    assert.strictEqual(resInvalid.success, false);
    assert.match(resInvalid.error, /Target status tidak valid/i);
  });

  await t.test('2.4 grantVideoAccess rejects non-admin and validates tier', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };
    const res = await actions.grantVideoAccess({ userId: 'u1', programId: 'p1', tier: 'junior' });
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockAdminClientInvoked, false);

    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    const resInvalidTier = await actions.grantVideoAccess({ userId: 'u1', programId: 'p1', tier: 'invalid-tier' });
    assert.strictEqual(resInvalidTier.success, false);
    assert.match(resInvalidTier.error, /Tipe tier tidak valid/i);
  });

  await t.test('2.5 revokeVideoAccess guarded by admin and verifies affected row', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };
    const resNonAdmin = await actions.revokeVideoAccess('va-1');
    assert.strictEqual(resNonAdmin.success, false);
    assert.strictEqual(mockAdminClientInvoked, false);

    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    const resNotFound = await actions.revokeVideoAccess('va-nonexistent');
    assert.strictEqual(resNotFound.success, false);
    assert.match(resNotFound.error, /tidak ditemukan/i);
  });

  await t.test('2.6 Admin happy path: grantVideoAccess, revokeVideoAccess, updateOrderStatus succeed', async () => {
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    mockOrdersTable['order-happy'] = {
      id: 'order-happy',
      user_id: 'buyer-1',
      program_id: 'prog-1',
      tier_type: 'junior',
      status: 'pending'
    };
    mockVideoAccessTable['va-happy'] = {
      id: 'va-happy',
      user_id: 'buyer-1',
      program_id: 'prog-1',
      is_active: true
    };

    // 1. Happy path grant
    const resGrant = await actions.grantVideoAccess({
      userId: 'buyer-1',
      programId: 'prog-1',
      tier: 'junior',
      notes: 'Admin grant'
    });
    assert.strictEqual(resGrant.success, true);

    // 2. Happy path revoke
    const resRevoke = await actions.revokeVideoAccess('va-happy');
    assert.strictEqual(resRevoke.success, true);
    assert.strictEqual(mockVideoAccessTable['va-happy'].is_active, false);

    // 3. Happy path update order status
    const resStatus = await actions.updateOrderStatus('order-happy', 'cancelled');
    assert.strictEqual(resStatus.success, true);
    assert.strictEqual(mockOrdersTable['order-happy'].status, 'cancelled');
  });

  await t.test('2.7 getAllOrders, getProgramBatches, getOrderStats return empty/zero when unprivileged', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };

    const orders = await actions.getAllOrders();
    assert.deepStrictEqual(orders, []);

    const batches = await actions.getProgramBatches('prog-1');
    assert.strictEqual(batches.success, false);

    const stats = await actions.getOrderStats();
    assert.strictEqual(stats.pending, 0);
    assert.strictEqual(stats.totalRevenue, 0);
  });

  await t.test('2.8 payment_accounts CRUD actions protected by admin guard', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };

    const allAccs = await actions.getAllPaymentAccounts();
    assert.deepStrictEqual(allAccs, []);

    const createRes = await actions.createPaymentAccount({
      methodType: 'bank_transfer',
      providerName: 'BCA',
      accountNumber: '1234567890',
      accountHolder: 'Test Holder'
    });
    assert.strictEqual(createRes.success, false);

    const updateRes = await actions.updatePaymentAccount('acc-1', { accountHolder: 'Hacked' });
    assert.strictEqual(updateRes.success, false);

    const deleteRes = await actions.deletePaymentAccount('acc-1');
    assert.strictEqual(deleteRes.success, false);
  });
});

test('SUITE 3: getAuthUsersList Security & UI DTO', async (t) => {
  t.beforeEach(() => resetMockState());

  await t.test('3.1 getAuthUsersList unprivileged never lists users', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };

    const users = await usersActions.getAuthUsersList();
    assert.deepStrictEqual(users, []);
    assert.strictEqual(mockAdminClientInvoked, false, 'Admin client must not be called');
  });

  await t.test('3.2 getAuthUsersList admin caller receives sanitized DTO without raw secrets', async () => {
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };

    const users = await usersActions.getAuthUsersList();
    assert.strictEqual(users.length, 1);
    const u = users[0];
    assert.strictEqual(u.email, 'buyer@test.com');
    assert.strictEqual(u.user_metadata.full_name, 'Buyer One');
    assert.strictEqual(u.user_metadata.raw_secret_token, undefined);
  });
});

test('SUITE 4: Table-Driven Admin Entrypoint Denial & Public Catalog Parity', async (t) => {
  t.beforeEach(() => resetMockState());

  await t.test('4.1 Table-driven verification: ALL admin entrypoints reject non-admin with zero writes/RPC', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };

    const entrypoints = [
      { name: 'updateMarketingSection', fn: () => actions.updateMarketingSection('hero', { a: 1 }) },
      { name: 'getAllOrders', fn: () => actions.getAllOrders() },
      { name: 'updateOrderStatus', fn: () => actions.updateOrderStatus('ord-1', 'confirmed') },
      { name: 'confirmCheckoutOrder', fn: () => actions.confirmCheckoutOrder('ord-1') },
      { name: 'getProgramBatches', fn: () => actions.getProgramBatches('prog-1') },
      { name: 'getOrderStats', fn: () => actions.getOrderStats(), isStats: true },
      { name: 'grantVideoAccess', fn: () => actions.grantVideoAccess({ userId: 'u1', programId: 'p1', tier: 'junior' }) },
      { name: 'revokeVideoAccess', fn: () => actions.revokeVideoAccess('va-1') },
      { name: 'getUserVideoAccess', fn: () => actions.getUserVideoAccess('u1') },
      { name: 'getAllPaymentAccounts', fn: () => actions.getAllPaymentAccounts() },
      { name: 'createPaymentAccount', fn: () => actions.createPaymentAccount({ methodType: 'bank_transfer', providerName: 'BCA', accountNumber: '1', accountHolder: 'A' }) },
      { name: 'updatePaymentAccount', fn: () => actions.updatePaymentAccount('acc-1', { providerName: 'BCA' }) },
      { name: 'deletePaymentAccount', fn: () => actions.deletePaymentAccount('acc-1') },
      { name: 'getAuthUsersList', fn: () => usersActions.getAuthUsersList() },
      { name: 'getMarketingLeads', fn: () => leadsActions.getMarketingLeads() },
      { name: 'updateLeadStatus', fn: () => leadsActions.updateLeadStatus('lead-1', 'contacted'), throws: true },
      { name: 'updateLeadNotes', fn: () => leadsActions.updateLeadNotes('lead-1', 'notes'), throws: true },
      { name: 'deleteLead', fn: () => leadsActions.deleteLead('lead-1'), throws: true },
      { name: 'getAllMarketingPrograms', fn: () => programActions.getAllMarketingPrograms() },
      { name: 'getAllLmsPrograms', fn: () => programActions.getAllLmsPrograms() },
      { name: 'createMarketingProgram', fn: () => programActions.createMarketingProgram({ slug: 's', name: 'N', shortName: 'SN' }) },
      { name: 'updateMarketingProgram', fn: () => programActions.updateMarketingProgram('p1', { name: 'New' }) },
      { name: 'deleteMarketingProgram', fn: () => programActions.deleteMarketingProgram('p1') },
      { name: 'upsertMarketingTier', fn: () => programActions.upsertMarketingTier({ programId: 'p1', tierType: 'junior', label: 'L', price: 100, originalPrice: 100, features: [], excludes: [] }) },
      { name: 'addCurriculumItem', fn: () => programActions.addCurriculumItem({ programId: 'p1', title: 'T' }) },
      { name: 'updateCurriculumItem', fn: () => programActions.updateCurriculumItem('i1', { title: 'T2' }) },
      { name: 'deleteCurriculumItem', fn: () => programActions.deleteCurriculumItem('i1') },
      { name: 'syncMarketingCurriculumWithLms', fn: () => programActions.syncMarketingCurriculumWithLms('p1') },
      { name: 'syncCurriculumToMarketing', fn: () => programActions.syncCurriculumToMarketing('p1') },
    ];

    for (const ep of entrypoints) {
      resetMockState();
      mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
      mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };

      if (ep.throws) {
        await assert.rejects(ep.fn, /Forbidden|Unauthorized/i, `${ep.name} should throw error for non-admin`);
      } else {
        const result = await ep.fn();
        if (ep.isStats) {
          assert.strictEqual(result.pending, 0, 'getOrderStats should return 0 pending');
          assert.strictEqual(result.totalRevenue, 0, 'getOrderStats should return 0 revenue');
        } else if (Array.isArray(result)) {
          assert.strictEqual(result.length, 0, `${ep.name} should return empty array for non-admin`);
        } else if (result && typeof result === 'object') {
          assert.strictEqual(result.success, false, `${ep.name} should return success: false for non-admin`);
        }
      }

      assert.strictEqual(mockAdminClientInvoked, false, `${ep.name} invoked adminClient on unauthorized access`);
      assert.strictEqual(mockWritesExecuted.length, 0, `${ep.name} executed writes on unauthorized access`);
      assert.strictEqual(mockRpcExecuted.length, 0, `${ep.name} executed RPC on unauthorized access`);
    }
  });

  await t.test('4.2 Public catalog and content functions return non-empty fixture records', async () => {
    mockSessionUser = null; // completely anonymous

    const activeProgs = await programActions.getActiveMarketingPrograms();
    assert.ok(Array.isArray(activeProgs), 'Should return array');
    assert.strictEqual(activeProgs.length > 0, true, 'Fixture programs MUST be nonempty');
    assert.strictEqual(activeProgs[0].id, 'prog-1');

    const content = await actions.getAllMarketingContent();
    assert.ok(Array.isArray(content), 'Should return array');
    assert.strictEqual(content.length > 0, true, 'Fixture content MUST be nonempty');
    assert.strictEqual(content[0].section_key, 'hero');

    const activeAccs = await actions.getActivePaymentAccounts();
    assert.ok(Array.isArray(activeAccs), 'Should return array');
    assert.strictEqual(activeAccs.length > 0, true, 'Fixture payment accounts MUST be nonempty');
    assert.strictEqual(activeAccs[0].is_active, true);
  });
});

test('SUITE 5: Payment Proof Upload & View Protection', async (t) => {
  t.beforeEach(() => resetMockState());

  await t.test('5.1 getPaymentProofUrl rejects path traversal, backslashes, percent-encoding, colons, query, hash', async () => {
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };

    assert.strictEqual(await actions.getPaymentProofUrl('../etc/passwd'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('user1/..\\secret.png'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('https://evil.com/fake.png'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('/root/file.jpg'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('single-segment.png'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('user1%2Forder1.jpg'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('user1/order1.jpg?token=x'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('user1/order1.jpg#section'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('http:user1/order1.jpg'), null);
  });

  await t.test('5.2 getPaymentProofUrl rejects noncanonical leading and trailing whitespace', async () => {
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };

    assert.strictEqual(await actions.getPaymentProofUrl(' buyer-1/order-1_123.jpg'), null);
    assert.strictEqual(await actions.getPaymentProofUrl('buyer-1/order-1_123.jpg '), null);
    assert.strictEqual(await actions.getPaymentProofUrl('\tbuyer-1/order-1_123.jpg'), null);
  });

  await t.test('5.3 getPaymentProofUrl denies anonymous caller and unknown proof path', async () => {
    mockSessionUser = null;
    assert.strictEqual(await actions.getPaymentProofUrl('user1/order1_123.jpg'), null);

    // Unknown proof path (order not found)
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    assert.strictEqual(await actions.getPaymentProofUrl('admin-1/order-nonexistent_123.jpg'), null);
  });

  await t.test('5.4 getPaymentProofUrl denies non-owner even if order exists', async () => {
    mockSessionUser = { id: 'buyer-2', email: 'buyer2@test.com' };
    mockUsersTable['buyer-2'] = { id: 'buyer-2', role: null };
    mockOrdersTable['order-1'] = {
      id: 'order-1',
      user_id: 'buyer-1',
      payment_proof_url: 'buyer-1/order-1_123.jpg',
      status: 'pending'
    };

    const url = await actions.getPaymentProofUrl('buyer-1/order-1_123.jpg');
    assert.strictEqual(url, null);
  });

  await t.test('5.5 EXPLOIT REGRESSION: buyer pointing own order to victim key is denied without signing', async () => {
    // Malicious Buyer 2 manipulates order-2 to point to Buyer 1's proof path
    mockSessionUser = { id: 'buyer-2', email: 'buyer2@test.com' };
    mockUsersTable['buyer-2'] = { id: 'buyer-2', role: null };
    mockOrdersTable['order-2'] = {
      id: 'order-2',
      user_id: 'buyer-2',
      payment_proof_url: 'buyer-1/order-1_123.jpg', // Victim's path forged in buyer-2's row!
      status: 'pending'
    };

    const url = await actions.getPaymentProofUrl('buyer-1/order-1_123.jpg');
    assert.strictEqual(url, null, 'Forged folder path MUST be denied');
    assert.strictEqual(mockAdminClientInvoked, false, 'Elevated signer must NOT be invoked');
    assert.strictEqual(mockStorageSignedUrls.length, 0, 'No signed URL may be issued for victim key');
  });

  await t.test('5.6 getPaymentProofUrl allows legitimate owner and admin normal signed views', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer1@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };
    mockOrdersTable['order-1'] = {
      id: 'order-1',
      user_id: 'buyer-1',
      payment_proof_url: 'buyer-1/order-1_123456.jpg',
      status: 'pending'
    };

    // Owner view
    const ownerUrl = await actions.getPaymentProofUrl('buyer-1/order-1_123456.jpg');
    assert.ok(ownerUrl);
    assert.match(ownerUrl, /admin-signed/);

    // Admin view
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    const adminUrl = await actions.getPaymentProofUrl('buyer-1/order-1_123456.jpg');
    assert.ok(adminUrl);
  });

  await t.test('5.7 uploadPaymentProof denies foreign order before upload', async () => {
    mockSessionUser = { id: 'buyer-2', email: 'buyer2@test.com' };
    mockUsersTable['buyer-2'] = { id: 'buyer-2', role: null };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: 'buyer-1', status: 'pending' };

    const fakeFile = new File(['proof-bytes'], 'proof.jpg', { type: 'image/jpeg' });
    const formData = new FormData();
    formData.append('file', fakeFile);

    const res = await actions.uploadPaymentProof('order-1', formData);
    assert.strictEqual(res.success, false);
    assert.match(res.error, /Pesanan tidak ditemukan atau Anda tidak memiliki akses/i);
    assert.strictEqual(mockStorageUploads.length, 0);
  });

  await t.test('5.8 uploadPaymentProof denies paid, confirmed, and cancelled orders before upload', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer1@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };

    const fakeFile = new File(['proof-bytes'], 'proof.jpg', { type: 'image/jpeg' });
    const formData = new FormData();
    formData.append('file', fakeFile);

    for (const forbiddenStatus of ['paid', 'confirmed', 'cancelled']) {
      mockOrdersTable['order-test'] = { id: 'order-test', user_id: 'buyer-1', status: forbiddenStatus };
      mockStorageUploads = [];

      const res = await actions.uploadPaymentProof('order-test', formData);
      assert.strictEqual(res.success, false, `Status ${forbiddenStatus} should be denied`);
      assert.match(res.error, new RegExp(`pesanan berstatus ${forbiddenStatus}`, 'i'));
      assert.strictEqual(mockStorageUploads.length, 0, `Storage upload should not happen for ${forbiddenStatus}`);
    }
  });

  await t.test('5.9 uploadPaymentProof supports pending upload and rejected re-upload without writing payment_proof_uploaded_at', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer1@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };

    // 1. Pending order upload
    mockOrdersTable['order-pending'] = { id: 'order-pending', user_id: 'buyer-1', status: 'pending' };
    const fakePendingFile = new File(['proof-pending'], 'proof.jpg', { type: 'image/jpeg' });
    const fdPending = new FormData();
    fdPending.append('file', fakePendingFile);

    const resPending = await actions.uploadPaymentProof('order-pending', fdPending);
    assert.strictEqual(resPending.success, true);
    assert.strictEqual(mockOrdersTable['order-pending'].status, 'pending');

    // Verify payment_proof_uploaded_at is NOT written
    const lastUpdatePending = mockWritesExecuted.find(w => w.table === 'checkout_orders' && w.type === 'update');
    assert.strictEqual(lastUpdatePending.updates.payment_proof_uploaded_at, undefined, 'Must not write payment_proof_uploaded_at');

    // 2. Rejected order re-upload
    mockOrdersTable['order-rejected'] = { id: 'order-rejected', user_id: 'buyer-1', status: 'rejected' };
    const fakeRejectedFile = new File(['proof-rejected'], 'proof.png', { type: 'image/png' });
    const fdRejected = new FormData();
    fdRejected.append('file', fakeRejectedFile);

    const resRejected = await actions.uploadPaymentProof('order-rejected', fdRejected);
    assert.strictEqual(resRejected.success, true);
    assert.strictEqual(mockOrdersTable['order-rejected'].status, 'pending', 'Rejected order should be reverted to pending');
  });

  await t.test('5.10 uploadPaymentProof rejects invalid MIME type, size > 5MB, and extension/MIME mismatch', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer1@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };
    mockOrdersTable['order-pending'] = { id: 'order-pending', user_id: 'buyer-1', status: 'pending' };

    // Invalid MIME
    const badFile = new File(['bad'], 'script.js', { type: 'application/javascript' });
    const fdBad = new FormData();
    fdBad.append('file', badFile);
    const resBad = await actions.uploadPaymentProof('order-pending', fdBad);
    assert.strictEqual(resBad.success, false);

    // Oversized > 5MB
    const bigFile = { name: 'huge.jpg', type: 'image/jpeg', size: 6 * 1024 * 1024 };
    const fdBig = { get: () => bigFile };
    const resBig = await actions.uploadPaymentProof('order-pending', fdBig);
    assert.strictEqual(resBig.success, false);
    assert.match(resBig.error, /maksimal 5MB/i);

    // Extension and MIME mismatch (e.g. proof.pdf with image/jpeg)
    const mismatchFile = new File(['mismatch'], 'proof.pdf', { type: 'image/jpeg' });
    const fdMismatch = new FormData();
    fdMismatch.append('file', mismatchFile);
    const resMismatch = await actions.uploadPaymentProof('order-pending', fdMismatch);
    assert.strictEqual(resMismatch.success, false);
    assert.match(resMismatch.error, /tidak sesuai/i);
  });

  await t.test('5.11 CONCURRENCY REGRESSION: uploadPaymentProof fails if order status is concurrently confirmed/paid', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer1@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };
    mockOrdersTable['order-race'] = { id: 'order-race', user_id: 'buyer-1', status: 'pending' };

    // Simulate concurrent admin approval during file upload
    mockBeforeUpdateHook = async () => {
      mockOrdersTable['order-race'].status = 'confirmed';
    };

    const fakeFile = new File(['proof'], 'proof.jpg', { type: 'image/jpeg' });
    const fd = new FormData();
    fd.append('file', fakeFile);

    const res = await actions.uploadPaymentProof('order-race', fd);
    assert.strictEqual(res.success, false);
    assert.match(res.error, /Pesanan telah diperbarui|No row updated/i);
    // Confirm order remains confirmed and was NOT reset to pending!
    assert.strictEqual(mockOrdersTable['order-race'].status, 'confirmed');
  });
});

test('SUITE 6: cancelCheckoutOrder Security, Ownership & Concurrency', async (t) => {
  t.beforeEach(() => resetMockState());

  await t.test('6.1 Non-owner cannot cancel another user order', async () => {
    mockSessionUser = { id: 'buyer-2', email: 'buyer2@test.com' };
    mockUsersTable['buyer-2'] = { id: 'buyer-2', role: null };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: 'buyer-1', status: 'pending' };

    const res = await actions.cancelCheckoutOrder('order-1');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockOrdersTable['order-1'].status, 'pending');
  });

  await t.test('6.2 Owner can cancel own pending order', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer1@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: 'buyer-1', status: 'pending' };

    const res = await actions.cancelCheckoutOrder('order-1', 'Changed mind');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockOrdersTable['order-1'].status, 'cancelled');
  });

  await t.test('6.3 Admin can cancel order', async () => {
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: 'buyer-1', status: 'pending' };

    const res = await actions.cancelCheckoutOrder('order-1', 'Admin cancelled');
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockOrdersTable['order-1'].status, 'cancelled');
  });

  await t.test('6.4 CONCURRENCY REGRESSION: cancelCheckoutOrder fails if order status changes before update', async () => {
    mockSessionUser = { id: 'buyer-1', email: 'buyer1@test.com' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', role: null };
    mockOrdersTable['order-race'] = { id: 'order-race', user_id: 'buyer-1', status: 'pending' };

    // Simulate concurrent admin approval before update mutation
    mockBeforeUpdateHook = async () => {
      mockOrdersTable['order-race'].status = 'paid';
    };

    const res = await actions.cancelCheckoutOrder('order-race', 'Cancel request');
    assert.strictEqual(res.success, false);
    assert.match(res.error, /Pesanan tidak ditemukan atau tidak dalam status Menunggu/i);
    assert.strictEqual(mockOrdersTable['order-race'].status, 'paid', 'Status must remain paid and not overridden');
  });
});
