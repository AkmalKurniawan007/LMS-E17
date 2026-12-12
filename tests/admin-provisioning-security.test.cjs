/**
 * tests/admin-provisioning-security.test.cjs
 * Offline Behavior Regression Tests for Admin Provisioning & Security Guards
 * 
 * Verifies that all 13 exported Server Actions across the 4 admin files:
 * 1. src/app/(lms)/(dashboard)/admin/users/actions.ts (5 actions)
 * 2. src/app/(lms)/(dashboard)/admin/mentors/actions.ts (4 actions)
 * 3. src/app/(lms)/(dashboard)/admin/students/actions.ts (2 actions)
 * 4. src/app/(lms)/(dashboard)/admin/students/import/actions.ts (2 actions)
 * 
 * Are strictly guarded against unprivileged execution, enforce staff role allowlists,
 * use verified actor IDs, propagate promotion errors as failures, and conditionally
 * promote student roles without clobbering existing roles.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

// Setup TypeScript transpiler for .ts modules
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

// Mock state variables
let mockSessionUser = null;
let mockSessionAuthError = null;
let mockUsersTable = {};
let mockEnrollmentsTable = {};
let mockBatchesTable = {};
let mockVideoAccessTable = {};
let mockBulkImportJobsTable = {};
let mockBatchMentorsTable = {};
let mockAdminClientInvoked = false;
let mockAuthAdminCreatedUsers = [];
let mockUpdateRoleError = null;
let mockSimulateMissingProfileOnPromotion = false;
let mockInsertId = 0;

function resetMockState() {
  mockSessionUser = null;
  mockSessionAuthError = null;
  mockUsersTable = {};
  mockEnrollmentsTable = {};
  mockBatchesTable = {
    'batch-1': { id: 'batch-1', program_id: 'prog-1', name: 'Batch 1', status: 'aktif' }
  };
  mockVideoAccessTable = {};
  mockBulkImportJobsTable = {};
  mockBatchMentorsTable = {};
  mockAdminClientInvoked = false;
  mockAuthAdminCreatedUsers = [];
  mockUpdateRoleError = null;
  mockSimulateMissingProfileOnPromotion = false;
  mockInsertId = 0;
}

// Query chain builder
function createQueryChain(tableName, clientType = 'session') {
  let filters = [];

  const chain = {
    select: () => chain,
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
    order: () => chain,
    single: async () => {
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: new Error(`Row not found in ${tableName}`) };
      }
      return { data: res.data[0], error: null };
    },
    maybeSingle: async () => {
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      return { data: res.data && res.data.length > 0 ? res.data[0] : null, error: null };
    },
    insert: (records) => {
      const recs = Array.isArray(records) ? records : [records];
      const inserted = recs.map(r => ({ id: r.id || `gen-${++mockInsertId}`, ...r }));
      inserted.forEach(r => {
        if (tableName === 'users') mockUsersTable[r.id] = r;
        if (tableName === 'enrollments') mockEnrollmentsTable[r.id] = r;
        if (tableName === 'bulk_import_jobs') mockBulkImportJobsTable[r.id] = r;
        if (tableName === 'batch_mentors') mockBatchMentorsTable[r.id] = r;
      });
      return {
        select: () => ({
          single: async () => ({ data: inserted[0], error: null }),
          maybeSingle: async () => ({ data: inserted[0], error: null }),
        }),
        then: (resolve) => resolve({ data: inserted[0], error: null })
      };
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
        is: (col, val) => {
          filters.push({ type: 'is', col, val });
          return updateChain;
        },
        select: (selFields) => ({
          single: async () => {
            const res = await executeUpdate(updates);
            if (res.error) return { data: null, error: res.error };
            if (!res.data || res.data.length === 0) {
              return { data: null, error: new Error('No row updated') };
            }
            return { data: res.data[0], error: null };
          },
          maybeSingle: async () => {
            const res = await executeUpdate(updates);
            if (res.error) return { data: null, error: res.error };
            return { data: res.data && res.data.length > 0 ? res.data[0] : null, error: null };
          },
          then: (resolve) => executeUpdate(updates).then(res => resolve(res)),
        }),
        then: (resolve) => executeUpdate(updates).then(res => resolve(res)),
      };
      return updateChain;
    },
    delete: () => {
      return {
        eq: (col, val) => {
          filters.push({ type: 'eq', col, val });
          return {
            in: (col2, vals2) => {
              filters.push({ type: 'in', col: col2, vals: vals2 });
              return { error: null };
            },
            then: (resolve) => resolve({ error: null })
          };
        }
      };
    },
    upsert: async (record) => {
      const id = record.id || `va-${record.user_id}-${record.program_id}`;
      mockVideoAccessTable[id] = { id, ...record };
      return { error: null };
    },
    then: (resolve, reject) => executeQuery().then(resolve, reject)
  };

  async function executeUpdate(updates) {
    if (tableName === 'users' && mockUpdateRoleError) {
      return { data: null, error: mockUpdateRoleError };
    }

    if (tableName === 'users' && mockSimulateMissingProfileOnPromotion) {
      // Simulate profile missing / 0 rows matched
      return { data: [], error: null };
    }

    let target = null;
    let tableMap = (tableName === 'users') ? mockUsersTable : (tableName === 'bulk_import_jobs' ? mockBulkImportJobsTable : null);

    if (tableMap) {
      for (const id in tableMap) {
        const item = tableMap[id];
        let matches = true;
        for (const f of filters) {
          if (f.type === 'eq' && item[f.col] !== f.val) matches = false;
          if (f.type === 'in' && !f.vals.includes(item[f.col])) matches = false;
          if (f.type === 'is' && f.val === null && item[f.col] !== null) matches = false;
        }
        if (matches) {
          Object.assign(item, updates);
          target = item;
          break;
        }
      }
    }

    return { data: target ? [target] : [], error: null };
  }

  async function executeQuery() {
    let rows = [];
    if (tableName === 'users') {
      rows = Object.values(mockUsersTable);
      if (mockSimulateMissingProfileOnPromotion) {
        // Keep admin caller profile, but simulate newly created user profile missing
        rows = rows.filter(u => u.id === 'admin-1');
      }
    } else if (tableName === 'batches') {
      rows = Object.values(mockBatchesTable);
    } else if (tableName === 'enrollments') {
      rows = Object.values(mockEnrollmentsTable);
    } else if (tableName === 'batch_mentors') {
      rows = Object.values(mockBatchMentorsTable);
    }

    for (const f of filters) {
      if (f.type === 'eq') rows = rows.filter(r => r[f.col] === f.val);
      if (f.type === 'in') rows = rows.filter(r => f.vals.includes(r[f.col]));
      if (f.type === 'is' && f.val === null) rows = rows.filter(r => r[f.col] === null);
    }
    return { data: rows, error: null };
  }

  return chain;
}

// Mock Supabase Server Client
const mockSessionSupabase = {
  auth: {
    getUser: async () => {
      if (mockSessionAuthError) return { data: { user: null }, error: mockSessionAuthError };
      return { data: { user: mockSessionUser }, error: null };
    }
  },
  from: (table) => createQueryChain(table, 'session')
};

// Mock Supabase Admin Client
const mockAdminSupabase = {
  auth: {
    admin: {
      createUser: async (params) => {
        const id = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        mockAuthAdminCreatedUsers.push({ id, ...params });
        // Simulates Postgres trigger handle_new_user creating public.users profile with role = NULL
        mockUsersTable[id] = {
          id,
          email: params.email,
          full_name: params.user_metadata?.full_name || '',
          role: null
        };
        return { data: { user: { id, email: params.email } }, error: null };
      },
      listUsers: async () => ({
        data: { users: Object.values(mockUsersTable).map(u => ({ id: u.id, email: u.email, banned_until: null })) },
        error: null
      }),
      updateUserById: async (id, params) => {
        return { data: { user: { id, ...params } }, error: null };
      },
      resetPasswordForEmail: async () => ({ error: null })
    }
  },
  from: (table) => createQueryChain(table, 'admin')
};

// Module interception
const origResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  if (request === '@/lib/email-service') return 'mock-email';
  if (request === 'server-only') return 'mock-server-only';
  if (request === '@/utils/supabase/server') return 'mock-supabase-server';
  if (request === '@/utils/supabase/admin') return 'mock-supabase-admin';
  if (request === '@/utils/logger-actions') return 'mock-logger-actions';
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..');
    const absPath = path.resolve(rootDir, 'src', request.slice(2));
    return origResolve.call(this, absPath, parent, isMain, options);
  }
  return origResolve.call(this, request, parent, isMain, options);
};

require.cache['mock-server-only'] = { id: 'mock-server-only', filename: 'mock-server-only', loaded: true, exports: {} };
require.cache['mock-supabase-server'] = {
  id: 'mock-supabase-server', filename: 'mock-supabase-server', loaded: true,
  exports: { createClient: async () => mockSessionSupabase }
};
require.cache['mock-supabase-admin'] = {
  id: 'mock-supabase-admin', filename: 'mock-supabase-admin', loaded: true,
  exports: {
    createAdminClient: () => {
      mockAdminClientInvoked = true;
      return mockAdminSupabase;
    }
  }
};
require.cache['mock-logger-actions'] = {
  id: 'mock-logger-actions', filename: 'mock-logger-actions', loaded: true,
  exports: { logAction: async () => ({ success: true }) }
};

const deliveries = [];
require.cache['mock-email'] = { loaded: true, exports: { sendEmail: async mail => {
  deliveries.push(mail);
  if (mail.to.startsWith('fail')) throw new Error(mail.text);
  return { success: true, simulated: mail.to.startsWith('simulated') };
} } };

// Import actual production code!
const adminUsersActions = require('../src/app/(lms)/(dashboard)/admin/users/actions');
const adminMentorsActions = require('../src/app/(lms)/(dashboard)/admin/mentors/actions');
const adminStudentsActions = require('../src/app/(lms)/(dashboard)/admin/students/actions');
const adminImportActions = require('../src/app/(lms)/(dashboard)/admin/students/import/actions');

// ====================================================================
// TEST SUITES
// ====================================================================

test('SUITE 1: Admin Actions Denial for All 13 Unprivileged Callers', async (t) => {
  t.beforeEach(() => resetMockState());

  const unprivilegedRoles = [
    { label: 'Anonymous', user: null, role: null },
    { label: 'Siswa', user: { id: 's1', email: 'siswa@test.com' }, role: 'siswa' },
    { label: 'Mentor', user: { id: 'm1', email: 'mentor@test.com' }, role: 'mentor' },
    { label: 'Buyer (Null role)', user: { id: 'b1', email: 'buyer@test.com' }, role: null },
  ];

  for (const item of unprivilegedRoles) {
    await t.test(`1.1 ${item.label} denied before admin client is initialized on all 13 actions`, async () => {
      mockSessionUser = item.user;
      if (item.user) {
        mockUsersTable[item.user.id] = { id: item.user.id, role: item.role };
      }

      // 1. admin/users/actions.ts (5 actions)
      const res1 = await adminUsersActions.getAdminAndMentorUsers();
      assert.strictEqual(res1.success, false);
      assert.match(res1.message, /Forbidden|Unauthorized/i);

      const fdUser = new FormData();
      fdUser.append('email', 'new@test.com');
      fdUser.append('name', 'New');
      fdUser.append('role', 'mentor');
      const res2 = await adminUsersActions.createInternalUser(fdUser);
      assert.strictEqual(res2.success, false);

      const res3 = await adminUsersActions.updateUserRole('u1', 'admin');
      assert.strictEqual(res3.success, false);

      const res4 = await adminUsersActions.revokeUserAccess('u1');
      assert.strictEqual(res4.success, false);

      const res5 = await adminUsersActions.assignBatchesToMentor('m1', ['batch-1']);
      assert.strictEqual(res5.success, false);

      // 2. admin/mentors/actions.ts (4 actions)
      const fdMentor = new FormData();
      fdMentor.append('full_name', 'M');
      fdMentor.append('email', 'm@test.com');
      const res6 = await adminMentorsActions.createMentorAccount(fdMentor);
      assert.strictEqual(res6.success, false);

      const res7 = await adminMentorsActions.assignBatchesToMentor('m1', ['batch-1']);
      assert.strictEqual(res7.success, false);

      const res8 = await adminMentorsActions.removeMentor('m1');
      assert.strictEqual(res8.success, false);

      const res9 = await adminMentorsActions.getMentorDetailWithStats('m1');
      assert.strictEqual(res9.success, false);

      // 3. admin/students/actions.ts (2 actions)
      const fdStudent = new FormData();
      fdStudent.append('full_name', 'S');
      fdStudent.append('email', 's@test.com');
      fdStudent.append('batch_id', 'batch-1');
      const res10 = await adminStudentsActions.addManualStudent(fdStudent);
      assert.strictEqual(res10.success, false);

      const res11 = await adminStudentsActions.resendActivationEmail('s@test.com');
      assert.strictEqual(res11.success, false);

      // 4. admin/students/import/actions.ts (2 actions)
      const res12 = await adminImportActions.processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1');
      assert.strictEqual(res12.success, false);

      const res13 = await adminImportActions.getActiveBatches();
      assert.deepStrictEqual(res13, []);

      // Verify admin client was NEVER called across all 13 checks
      assert.strictEqual(mockAdminClientInvoked, false, 'Admin client must not be initialized for unprivileged caller');
    });
  }
});

test('SUITE 2: Staff Role Allowlists & Promotion Error Propagation', async (t) => {
  t.beforeEach(() => {
    resetMockState();
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
  });

  await t.test('2.1 createInternalUser rejects invalid staff roles (outside admin/mentor)', async () => {
    const fd = new FormData();
    fd.append('email', 'test@test.com');
    fd.append('name', 'Hacker');
    fd.append('role', 'superadmin'); // not in allowlist

    const res = await adminUsersActions.createInternalUser(fd);
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Role staf tidak valid/i);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
  });

  await t.test('2.2 updateUserRole rejects invalid role payloads', async () => {
    const res = await adminUsersActions.updateUserRole('user-1', 'unauthorized_role');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Role tidak valid/i);
  });

  await t.test('2.3 addManualStudent promotes role to siswa ONLY if current role is NULL', async () => {
    const fd = new FormData();
    fd.append('full_name', 'Budi Student');
    fd.append('email', 'budi@test.com');
    fd.append('batch_id', 'batch-1');
    fd.append('tier', 'expert');

    const res = await adminStudentsActions.addManualStudent(fd);
    assert.strictEqual(res.success, true);

    const createdAuthUser = mockAuthAdminCreatedUsers.find(u => u.email === 'budi@test.com');
    assert.ok(createdAuthUser);
    const userId = createdAuthUser.id;

    assert.strictEqual(mockUsersTable[userId].role, 'siswa');
    assert.strictEqual(Object.values(mockEnrollmentsTable).some(e => e.user_id === userId), true);
  });

  await t.test('2.4 addManualStudent fails if role promotion update returns database error', async () => {
    mockUpdateRoleError = new Error('Database role constraint violation');

    const fd = new FormData();
    fd.append('full_name', 'Fail Student');
    fd.append('email', 'fail@test.com');
    fd.append('batch_id', 'batch-1');
    fd.append('tier', 'expert');

    const res = await adminStudentsActions.addManualStudent(fd);
    assert.strictEqual(res.success, false);
    assert.match(res.error, /Gagal memperbarui peran siswa: Database role constraint violation/i);
  });

  await t.test('2.5 addManualStudent fails if zero rows updated and profile is missing', async () => {
    mockSimulateMissingProfileOnPromotion = true;

    const fd = new FormData();
    fd.append('full_name', 'Ghost Student');
    fd.append('email', 'ghost@test.com');
    fd.append('batch_id', 'batch-1');
    fd.append('tier', 'expert');

    const res = await adminStudentsActions.addManualStudent(fd);
    assert.strictEqual(res.success, false);
    assert.match(res.error, /Profil pengguna tidak ditemukan/i);
  });

  await t.test('2.6 processBulkImport preserves existing mentor/admin role, promotes NULL, and reports promotion failure', async () => {
    // 1. Existing mentor account (should NOT be clobbered)
    mockUsersTable['mentor-exist'] = { id: 'mentor-exist', email: 'mentor@test.com', full_name: 'Existing Mentor', role: 'mentor' };
    mockUsersTable['staff-admin-exist'] = { id: 'staff-admin-exist', email: 'staff-admin@test.com', full_name: 'Existing Admin', role: 'admin' };
    // 2. Existing buyer account with role NULL (should be promoted to 'siswa')
    mockUsersTable['buyer-exist'] = { id: 'buyer-exist', email: 'buyer@test.com', full_name: 'Existing Buyer', role: null };

    const students = [
      { email: 'mentor@test.com', full_name: 'Existing Mentor' },
      { email: 'staff-admin@test.com', full_name: 'Existing Admin' },
      { email: 'buyer@test.com', full_name: 'Existing Buyer' },
    ];

    const res = await adminImportActions.processBulkImport(students, 'batch-1', 'complete', 'untrusted_client_id');
    assert.strictEqual(res.success, true);

    // Mentor role preserved
    assert.strictEqual(mockUsersTable['mentor-exist'].role, 'mentor');
    assert.strictEqual(mockUsersTable['staff-admin-exist'].role, 'admin');
    // Buyer role promoted to siswa
    assert.strictEqual(mockUsersTable['buyer-exist'].role, 'siswa');

    // Verify verified actor id was used
    const job = Object.values(mockBulkImportJobsTable)[0];
    assert.strictEqual(job.created_by, 'admin-1');
    assert.strictEqual(Object.values(mockEnrollmentsTable).length, 3);
    assert.ok(Object.values(mockEnrollmentsTable).every(e => e.tier === 'complete' && e.enrollment_source === 'bulk_import'));
  });

  await t.test('2.7 processBulkImport marks student as error if role promotion fails', async () => {
    mockUpdateRoleError = new Error('Lock timeout on user role update');

    const students = [
      { email: 'promo_fail@test.com', full_name: 'Promo Fail' }
    ];

    const res = await adminImportActions.processBulkImport(students, 'batch-1', 'expert');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 1 gagal/i);
    const detail = res.details.find(d => d.email === 'promo_fail@test.com');
    assert.strictEqual(detail.status, 'error');
    assert.match(detail.reason, /Gagal memperbarui peran siswa/i);
  });
});

test('src has no shared default password', () => {
  const root = path.join(__dirname, '../src');
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (/\.[jt]sx?$/.test(file)) assert.ok(!fs.readFileSync(path.join(root, file), 'utf8').includes('password123'), file);
  }
});

test('Admin account setup: only new accounts receive a safe first-password link', async t => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://course.invalid';
  t.after(() => { delete process.env.NEXT_PUBLIC_SITE_URL; });
  const generated = [];
  const proof = 'fixture_proof';
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'warn', () => {});
  mockAdminSupabase.auth.admin.generateLink = async params => {
    generated.push(params);
    const user = mockAuthAdminCreatedUsers.find(u => u.email === params.email);
    return { error: null, data: { user, properties: { hashed_token: proof } } };
  };
  t.after(() => { delete mockAdminSupabase.auth.admin.generateLink; });
  t.beforeEach(() => {
    resetMockState();
    mockSessionUser = { id: 'admin-1' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
    deliveries.length = generated.length = 0;
  });
  function checkAccounts(emails) {
    assert.deepEqual(mockAuthAdminCreatedUsers.map(u => u.email), emails);
    for (const user of mockAuthAdminCreatedUsers) {
      assert.equal('password' in user, false);
      assert.equal(user.email_confirm, true);
    }
    assert.deepEqual(generated, emails.map(email => ({ type: 'recovery', email })));
    assert.deepEqual(deliveries.map(mail => mail.to), emails);
    for (const mail of deliveries) {
      assert.equal(mail.logSafe, true);
      assert.match(mail.subject, /E17 Course/);
      assert.doesNotMatch(mail.html + mail.text, /Bootcamp/);
      assert.equal(mail.html.match(/<a /g).length, 1);
      assert.match(mail.html, />Buat Kata Sandi<\/a>/);
      assert.match(mail.text, /masa berlaku/);
      const link = new URL(mail.text.match(/https:\/\/\S+/)[0]);
      assert.equal(link.origin + link.pathname, 'https://course.invalid/update-password');
      assert.deepEqual(Object.fromEntries(link.searchParams), { token_hash: proof, type: 'recovery', flow: 'setup', locale: 'id', context: 'lms' });
    }
  }
  for (const create of [adminUsersActions.createInternalUser, adminMentorsActions.createMentorAccount, adminStudentsActions.addManualStudent]) {
    for (const email of ['new@example.invalid', 'fail@example.invalid']) await t.test(`${create.name} ${email}`, async () => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ name: 'Test', full_name: 'Test', email, role: 'admin', batch_id: 'batch-1', tier: 'expert' })) form.set(key, value);
      const result = await create(form);
      assert.equal(result.success, true);
      checkAccounts([email]);
      assert.equal(result.message, email.startsWith('fail') ? "Akun dibuat, tetapi email belum terkirim. Minta pemilik akun memilih 'Lupa kata sandi?' di halaman masuk LMS." : `Akun dibuat. Email untuk membuat kata sandi sudah dikirim ke ${email}.`);
    });
  }
  await t.test('CSV separates delivery counts and skips existing accounts', async () => {
    mockUsersTable.old = { id: 'old', role: 'siswa', email: 'old@example.invalid' };
    const emails = ['new@example.invalid', 'fail@example.invalid', 'old@example.invalid'];
    const result = await adminImportActions.processBulkImport(emails.map(email => ({ email, full_name: 'Test' })), 'batch-1', 'expert');
    checkAccounts(emails.slice(0, 2));
    assert.match(result.message, /3 berhasil, 0 gagal.*1 terkirim, 1 belum terkirim/);
    assert.doesNotMatch(JSON.stringify(result), /fixture_proof|password123/);
  });
  await t.test('wrong owner, invalid proof, untrusted origin and simulation fail closed', async () => {
    const { sendAccountSetupEmail } = require('../src/lib/account-setup-email.server');
    const email = 'simulated@example.invalid';
    const admin = token => ({ generateLink: async () => ({ error: null, data: { user: { id: 'owner' }, properties: { hashed_token: token } } }) });
    assert.equal(await sendAccountSetupEmail(admin(proof), 'other', email), 'failed');
    assert.equal(await sendAccountSetupEmail(admin('?'), 'owner', email), 'failed');
    assert.equal(deliveries.length, 0);
    assert.equal(await sendAccountSetupEmail(admin(proof), 'owner', email), 'failed');
    process.env.NEXT_PUBLIC_SITE_URL = 'http://course.invalid';
    assert.equal(await sendAccountSetupEmail(admin(proof), 'owner', email), 'failed');
    assert.equal(deliveries.length, 1);
  });
  for (const fn of [console.log, console.error, console.warn]) assert.equal(fn.mock.callCount(), 0);
});

test('SUITE 3: Explicit enrollment tiers before provisioning side effects', async (t) => {
  t.beforeEach(() => {
    resetMockState();
    mockSessionUser = { id: 'admin-1', email: 'admin@test.com' };
    mockUsersTable['admin-1'] = { id: 'admin-1', role: 'admin' };
  });
  function studentForm(tier) {
    const form = new FormData();
    form.set('full_name', 'Explicit Tier Student');
    form.set('email', 'explicit@example.invalid');
    form.set('batch_id', 'batch-1');
    if (tier !== undefined && tier !== null) form.set('tier', tier);
    return form;
  }
  for (const tier of [undefined, null, '', 'junior', 'admin', 'expert ', 'Expert', {}]) {
    await t.test(`manual rejects invalid tier ${String(tier)} without Auth/elevated writes`, async () => {
      const result = await adminStudentsActions.addManualStudent(studentForm(tier));
      assert.equal(result.success, false);
      assert.match(result.error, /Pilih tier enrollment/);
      assert.equal(mockAdminClientInvoked, false);
      assert.deepEqual(mockAuthAdminCreatedUsers, []);
      assert.deepEqual(mockEnrollmentsTable, {});
    });
    await t.test(`import rejects invalid tier ${String(tier)} without job/Auth/elevated writes`, async () => {
      const result = await adminImportActions.processBulkImport([{ email: 'explicit@example.invalid', full_name: 'Explicit Tier Student' }], 'batch-1', tier);
      assert.equal(result.success, false);
      assert.match(result.message, /Pilih tier enrollment/);
      assert.equal(mockAdminClientInvoked, false);
      assert.deepEqual(mockAuthAdminCreatedUsers, []);
      assert.deepEqual(mockBulkImportJobsTable, {});
    });
  }
  for (const tier of ['expert', 'complete', 'bootcamp']) {
    await t.test(`manual persists the explicitly chosen ${tier}`, async () => {
      const result = await adminStudentsActions.addManualStudent(studentForm(tier));
      assert.equal(result.success, true);
      const enrollments = Object.values(mockEnrollmentsTable);
      assert.equal(enrollments.length, 1);
      assert.equal(enrollments[0].tier, tier);
      assert.equal(enrollments[0].enrollment_source, 'manual_admin');
      assert.equal(mockUsersTable[enrollments[0].user_id].role, 'siswa');
    });
    await t.test(`import persists the explicitly chosen ${tier}, using the session actor`, async () => {
      const result = await adminImportActions.processBulkImport([{ email: 'explicit@example.invalid', full_name: 'Explicit Tier Student', tier: 'admin' }], 'batch-1', tier);
      assert.equal(result.success, true);
      const enrollments = Object.values(mockEnrollmentsTable);
      assert.equal(enrollments.length, 1);
      assert.equal(enrollments[0].tier, tier);
      assert.equal(enrollments[0].enrollment_source, 'bulk_import');
      assert.equal(Object.values(mockBulkImportJobsTable)[0].created_by, 'admin-1');
    });
  }
});
