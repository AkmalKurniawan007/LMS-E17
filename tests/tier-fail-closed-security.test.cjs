// Offline execution of fail-closed tier security behaviors (Phase 4B-2).
// Verifies requireCapability, marketing-auth, auth.server role sync, BNSP actions/guards,
// updateOrderStatus handling of NULL and valid tiers, LmsLayout, and student courses/assignments/projects pages.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relative, resolve) {
  const filename = path.resolve(__dirname, '..', relative);
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  assert.equal(
    (compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length,
    0,
    `Transpilation errors in ${relative}`
  );
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.require = resolve;
  mod._compile(compiled.outputText, filename);
  return mod.exports;
}

// 1. Load pure access-tier helper
const accessTier = load('src/lib/access-tier.ts', name => {
  throw new Error(`Unexpected import ${name} in pure access-tier`);
});

// Realistic chainable mock builder that enforces actual SQL filters
function createRealisticQueryChain(rows, tableError = null, tracking = {}) {
  const chain = {
    _filters: { eq: {}, in: {}, is: {} },
    _updates: null,
    _inserts: null,
    _select: '*',
    select(fields) {
      chain._select = fields;
      return chain;
    },
    eq(col, val) {
      chain._filters.eq[col] = val;
      return chain;
    },
    in(col, vals) {
      chain._filters.in[col] = vals;
      return chain;
    },
    is(col, val) {
      chain._filters.is[col] = val;
      return chain;
    },
    order(col, opts) {
      chain._order = { col, opts };
      return chain;
    },
    limit(num) {
      chain._limit = num;
      return chain;
    },
    _applyFilters() {
      let result = Array.isArray(rows) ? [...rows] : (rows ? [rows] : []);
      // Apply .eq filters
      for (const [col, val] of Object.entries(chain._filters.eq)) {
        result = result.filter(r => r[col] === val);
      }
      // Apply .in filters
      for (const [col, vals] of Object.entries(chain._filters.in)) {
        result = result.filter(r => vals.includes(r[col]));
      }
      // Apply .is filters
      for (const [col, val] of Object.entries(chain._filters.is)) {
        result = result.filter(r => (r[col] === null) === (val === null));
      }
      return result;
    },
    single: async () => {
      tracking.lastQuery = chain;
      const filtered = chain._applyFilters();
      // Returns error along with data if tableError is set, testing code error checks
      return { data: filtered[0] ?? null, error: tableError };
    },
    maybeSingle: async () => {
      tracking.lastQuery = chain;
      const filtered = chain._applyFilters();
      return { data: filtered[0] ?? null, error: tableError };
    },
    then(onFulfilled, onRejected) {
      tracking.lastQuery = chain;
      const filtered = chain._applyFilters();
      const res = { data: filtered, error: tableError };
      return Promise.resolve(res).then(onFulfilled, onRejected);
    },
    insert(payload) {
      chain._inserts = payload;
      if (tracking.inserts) tracking.inserts.push(payload);
      return {
        select: () => chain,
        then: resolve => resolve({ data: [payload], error: tableError }),
      };
    },
    update(payload) {
      chain._updates = payload;
      if (tracking.updates) tracking.updates.push(payload);
      return {
        eq: (col, val) => {
          chain.eq(col, val);
          return {
            is: (c, v) => {
              chain.is(c, v);
              return {
                select: () => chain,
                then: resolve => resolve({ data: [payload], error: tableError }),
              };
            },
            then: resolve => resolve({ data: [payload], error: tableError }),
          };
        },
      };
    },
    delete() {
      chain._deleted = true;
      return chain;
    },
  };
  return chain;
}

// =========================================================================
// SUITE 1: requireCapability Server-Side Guard
// =========================================================================
test('SUITE 1: requireCapability fail-closed tier enforcement', async t => {
  let mockTables = {};
  let lastTracking = {};

  const mockAdminClient = {
    from: tableName => {
      const tableConfig = mockTables[tableName] || { data: [], error: null };
      // Existing cases are independent native enrollments; make that provenance explicit.
      const rows=tableName==='enrollments' && Array.isArray(tableConfig.data)?tableConfig.data.map(e=>({checkout_order_id:null,...e})):tableConfig.data;
      return createRealisticQueryChain(rows, tableConfig.error, lastTracking);
    },
  };

  const { requireCapability } = load('src/lib/access-tier.server.ts', name => {
    if (name === '@/utils/supabase/server') return {createClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'user-1'}},error:null})}})};
    if (name === './enrollment-authority.server') return require('./enrollment-authority-loader.cjs').authorityDependency(name,()=>{throw Error('No extra authority dependency');});
    if (name === '@/utils/supabase/admin') return { createAdminClient: () => mockAdminClient };
    if (name === './access-tier' || name === '@/lib/access-tier') return accessTier;
    if (name === 'server-only') return {};
    throw new Error(`Unexpected import ${name}`);
  });

  await t.test('1.1 Specific batchId with tier NULL and joined checkout { tier_type: complete } throws UNAUTHORIZED_NO_ACCESS (canonical tier wins)', async () => {
    mockTables['enrollments'] = {
      data: [{
        id: 'en-1',
        user_id: 'user-1',
        batch_id: 'batch-1',
        tier: null,
        status: 'aktif',
        checkout_orders: { tier_type: 'complete' } // joined checkout says complete, but enrollments.tier is NULL!
      }],
      error: null,
    };
    await assert.rejects(
      async () => requireCapability('user-1', 'batch-1', 'live_session'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );
    assert.equal(lastTracking.lastQuery._filters.eq.user_id, 'user-1');
    assert.equal(lastTracking.lastQuery._filters.eq.batch_id, 'batch-1');
    assert.equal(lastTracking.lastQuery._filters.eq.status, 'aktif');
  });

  await t.test('1.2 Specific batchId with invalid tier "junior" throws UNAUTHORIZED_NO_ACCESS', async () => {
    mockTables['enrollments'] = {
      data: [{ id: 'en-1', user_id: 'user-1', batch_id: 'batch-1', tier: 'junior', status: 'aktif' }],
      error: null,
    };
    await assert.rejects(
      async () => requireCapability('user-1', 'batch-1', 'video_materi'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );
  });

  await t.test('1.3 Inactive enrollment (status: nonaktif) is filtered by .eq(status, aktif) and throws UNAUTHORIZED_NO_ACCESS', async () => {
    mockTables['enrollments'] = {
      data: [{ id: 'en-inactive', user_id: 'user-1', batch_id: 'batch-1', tier: 'complete', status: 'nonaktif' }],
      error: null,
    };
    await assert.rejects(
      async () => requireCapability('user-1', 'batch-1', 'bnsp_exam'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );
    assert.equal(lastTracking.lastQuery._filters.eq.status, 'aktif');
  });

  await t.test('1.4 Specific batchId with canonical "expert" allows "live_session" but denies "bnsp_exam"', async () => {
    mockTables['enrollments'] = {
      data: [{ id: 'en-exp', user_id: 'user-1', batch_id: 'batch-1', tier: 'expert', status: 'aktif' }],
      error: null,
    };

    const res = await requireCapability('user-1', 'batch-1', 'live_session');
    assert.equal(res.tier, 'expert');
    assert.equal(res.enrollmentId, 'en-exp');

    await assert.rejects(
      async () => requireCapability('user-1', 'batch-1', 'bnsp_exam'),
      { message: 'FORBIDDEN_TIER_ACCESS' }
    );
  });

  await t.test('1.5 Specific batchId with canonical "complete" allows "bnsp_exam" and "live_session"', async () => {
    mockTables['enrollments'] = {
      data: [{ id: 'en-comp', user_id: 'user-1', batch_id: 'batch-1', tier: 'complete', status: 'aktif' }],
      error: null,
    };
    const resBnsp = await requireCapability('user-1', 'batch-1', 'bnsp_exam');
    assert.equal(resBnsp.tier, 'complete');
    assert.equal(resBnsp.enrollmentId, 'en-comp');

    const resLive = await requireCapability('user-1', 'batch-1', 'live_session');
    assert.equal(resLive.tier, 'complete');
  });

  await t.test('1.6 Global video access cannot unlock a specific batchId', async () => {
    mockTables['enrollments'] = { data: [], error: null };
    mockTables['video_access'] = {
      data: [{ id: 'va-1', user_id: 'user-1', tier: 'expert', is_active: true, expires_at: null }],
      error: null,
    };
    await assert.rejects(
      async () => requireCapability('user-1', 'batch-1', 'video_materi'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );
  });

  await t.test('1.7 Batch isolation: User has Batch A (complete) and Batch B (NULL); Batch B throws UNAUTHORIZED_NO_ACCESS', async () => {
    mockTables['enrollments'] = {
      data: [
        { id: 'en-a', user_id: 'user-1', batch_id: 'batch-A', tier: 'complete', status: 'aktif' },
        { id: 'en-b', user_id: 'user-1', batch_id: 'batch-B', tier: null, status: 'aktif' },
      ],
      error: null,
    };
    await assert.rejects(
      async () => requireCapability('user-1', 'batch-B', 'bnsp_exam'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );
    assert.equal(lastTracking.lastQuery._filters.eq.batch_id, 'batch-B');
  });

  await t.test('1.8 Database query error + data on enrollment fails closed with DATABASE_QUERY_ERROR', async () => {
    mockTables['enrollments'] = {
      data: [{ id: 'en-data-with-err', user_id: 'user-1', batch_id: 'batch-1', tier: 'complete', status: 'aktif' }],
      error: { message: 'Connection terminated unexpectedly' }
    };
    await assert.rejects(
      async () => requireCapability('user-1', 'batch-1', 'live_session'),
      err => err.message.includes('DATABASE_QUERY_ERROR')
    );
  });

  await t.test('1.9 Null batchId with multiple enrollments (Row 1 NULL, Row 2 complete) picks complete deterministically', async () => {
    mockTables['enrollments'] = {
      data: [
        { id: 'en-null', user_id: 'user-1', tier: null, status: 'aktif' },
        { id: 'en-comp', user_id: 'user-1', tier: 'complete', status: 'aktif' },
      ],
      error: null,
    };
    const res = await requireCapability('user-1', null, 'bnsp_exam');
    assert.equal(res.tier, 'complete');
    assert.equal(res.enrollmentId, 'en-comp');
  });

  await t.test('1.10 Null batchId with ONLY NULL enrollments and no video throws UNAUTHORIZED_NO_ACCESS', async () => {
    mockTables['enrollments'] = {
      data: [{ id: 'en-null', user_id: 'user-1', tier: null, status: 'aktif' }],
      error: null,
    };
    mockTables['video_access'] = { data: [], error: null };
    await assert.rejects(
      async () => requireCapability('user-1', null, 'live_session'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );
  });

  await t.test('1.11 Null batchId with ONLY NULL enrollments and active video resolves to junior (video-only)', async () => {
    mockTables['enrollments'] = {
      data: [{ id: 'en-null', user_id: 'user-1', tier: null, status: 'aktif' }],
      error: null,
    };
    mockTables['video_access'] = {
      data: [{ id: 'va-1', user_id: 'user-1', is_active: true, expires_at: null }],
      error: null,
    };

    const res = await requireCapability('user-1', null, 'video_materi');
    assert.equal(res.tier, 'junior');
    assert.equal(res.enrollmentId, null);

    await assert.rejects(
      async () => requireCapability('user-1', null, 'live_session'),
      { message: 'FORBIDDEN_TIER_ACCESS' }
    );
  });

  await t.test('1.12 Null batchId with expired or invalid-date video throws UNAUTHORIZED_NO_ACCESS', async () => {
    mockTables['enrollments'] = { data: [], error: null };
    // Past date
    mockTables['video_access'] = {
      data: [{ id: 'va-1', user_id: 'user-1', is_active: true, expires_at: '2020-01-01T00:00:00Z' }],
      error: null,
    };
    await assert.rejects(
      async () => requireCapability('user-1', null, 'video_materi'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );

    // Invalid date
    mockTables['video_access'] = {
      data: [{ id: 'va-1', user_id: 'user-1', is_active: true, expires_at: 'not-a-date' }],
      error: null,
    };
    await assert.rejects(
      async () => requireCapability('user-1', null, 'video_materi'),
      { message: 'UNAUTHORIZED_NO_ACCESS' }
    );
  });

  await t.test('1.13 Video access query error + data fails closed with DATABASE_QUERY_ERROR', async () => {
    mockTables['enrollments'] = { data: [], error: null };
    mockTables['video_access'] = {
      data: [{ id: 'va-1', user_id: 'user-1', is_active: true, expires_at: null }],
      error: { message: 'Video query failed' }
    };
    await assert.rejects(
      async () => requireCapability('user-1', null, 'video_materi'),
      err => err.message.includes('DATABASE_QUERY_ERROR')
    );
  });
});

// =========================================================================
// SUITE 2: marketing-auth.ts Security
// =========================================================================
test('SUITE 2: marketing-auth fail-closed and source independence', async t => {
  let mockSupabase;

  const marketingAuth = load('src/utils/marketing-auth.ts', name => {
    if (name === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
    if (name === '@/lib/access-tier') return accessTier;
    throw new Error(`Unexpected import ${name}`);
  });

  await t.test('2.1 getMarketingSession fails closed on auth error even if user object present', async () => {
    mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: { id: 'spoof-user' } },
          error: { message: 'Auth token invalid' },
        }),
      },
    };
    const session = await marketingAuth.getMarketingSession();
    assert.equal(session.isLoggedIn, false);
    assert.equal(session.userId, null);
    assert.equal(session.hasLmsAccess, false);
  });

  await t.test('2.2 getMarketingSession with ONLY NULL/invalid enrollment produces empty purchased list and hasLmsAccess = false', async () => {
    mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'buyer-null' } }, error: null }),
      },
      from: table => {
        if (table === 'users') return createRealisticQueryChain([{ id: 'buyer-null', role: null }]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            { id: 'en-null', user_id: 'buyer-null', tier: null, status: 'aktif', batch_id: 'b1', batches: { id: 'b1', program_id: 'p1' } },
            { id: 'en-junk', user_id: 'buyer-null', tier: 'junior', status: 'aktif', batch_id: 'b2', batches: { id: 'b2', program_id: 'p2' } },
          ]);
        }
        if (table === 'video_access') return createRealisticQueryChain([]);
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'marketing_programs') return createRealisticQueryChain([]);
        return createRealisticQueryChain([]);
      },
    };

    const session = await marketingAuth.getMarketingSession();
    assert.equal(session.isLoggedIn, true);
    assert.equal(session.hasLmsAccess, false);
    assert.equal(session.purchasedPrograms.length, 0);
    assert.equal(session.purchasedProgramIds.length, 0);
  });

  await t.test('2.3 getMarketingSession with NULL enrollment + valid video keeps video-only (hasLmsAccess = false)', async () => {
    const futureDate = new Date(Date.now() + 86400000).toISOString();
    mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'buyer-video' } }, error: null }),
      },
      from: table => {
        if (table === 'users') return createRealisticQueryChain([{ id: 'buyer-video', role: null }]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            { id: 'en-null', user_id: 'buyer-video', tier: null, status: 'aktif', batch_id: 'b1', batches: { id: 'b1', program_id: 'p1' } },
          ]);
        }
        if (table === 'video_access') {
          return createRealisticQueryChain([
            { user_id: 'buyer-video', program_id: 'prog-video', tier: 'junior', is_active: true, expires_at: futureDate },
          ]);
        }
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'marketing_programs') return createRealisticQueryChain([{ id: 'prog-video', slug: 'video-slug' }]);
        return createRealisticQueryChain([]);
      },
    };

    const session = await marketingAuth.getMarketingSession();
    assert.equal(session.hasLmsAccess, false);
    assert.equal(session.purchasedPrograms.length, 1);
    assert.equal(session.purchasedPrograms[0].source, 'video_access');
    assert.equal(session.purchasedPrograms[0].programId, 'prog-video');
  });

  await t.test('2.4 getMarketingSession with mixed enrollments (NULL + complete) grants hasLmsAccess and lists complete program only', async () => {
    mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'student-mixed' } }, error: null }),
      },
      from: table => {
        if (table === 'users') return createRealisticQueryChain([{ id: 'student-mixed', role: 'siswa' }]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            { id: 'en-null', user_id: 'student-mixed', tier: null, status: 'aktif', batch_id: 'b-null', batches: { program_id: 'prog-null' } },
            { id: 'en-valid', user_id: 'student-mixed', tier: 'complete', status: 'aktif', batch_id: 'b-valid', batches: { program_id: 'prog-valid' } },
          ]);
        }
        if (table === 'video_access') return createRealisticQueryChain([]);
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'marketing_programs') return createRealisticQueryChain([]);
        return createRealisticQueryChain([]);
      },
    };

    const session = await marketingAuth.getMarketingSession();
    assert.equal(session.hasLmsAccess, true);
    assert.equal(session.purchasedPrograms.length, 1);
    assert.equal(session.purchasedPrograms[0].programId, 'prog-valid');
    assert.equal(session.purchasedPrograms[0].tier, 'complete');
  });

  await t.test('2.5 checkProgramAccess denies student with NULL enrollment matching LMS program', async () => {
    mockSupabase = {
      from: table => {
        if (table === 'video_access') return createRealisticQueryChain([]);
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            {
              id: 'en-1',
              user_id: 'user-1',
              tier: null,
              status: 'aktif',
              batch_id: 'b1',
              batches: { id: 'b1', program_id: 'lms-prog-1' },
            },
          ]);
        }
        return createRealisticQueryChain([]);
      },
    };

    const hasAccess = await marketingAuth.checkProgramAccess(
      'user-1',
      { id: 'marketing-prog-1', lms_program_id: 'lms-prog-1' },
      'siswa'
    );
    assert.equal(hasAccess, false);
  });

  await t.test('2.6 checkProgramAccess allows student with canonical complete enrollment', async () => {
    mockSupabase = {
      from: table => {
        if (table === 'video_access') return createRealisticQueryChain([]);
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            {
              id: 'en-1',
              user_id: 'user-1',
              tier: 'complete',
              status: 'aktif',
              batch_id: 'b1',
              batches: { id: 'b1', program_id: 'lms-prog-1' },
            },
          ]);
        }
        return createRealisticQueryChain([]);
      },
    };

    const hasAccess = await marketingAuth.checkProgramAccess(
      'user-1',
      { id: 'marketing-prog-1', lms_program_id: 'lms-prog-1' },
      'siswa'
    );
    assert.equal(hasAccess, true);
  });

  await t.test('2.7 checkProgramAccess denies access if program does not match (program isolation)', async () => {
    mockSupabase = {
      from: table => {
        if (table === 'video_access') return createRealisticQueryChain([]);
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            {
              id: 'en-1',
              user_id: 'user-1',
              tier: 'complete',
              status: 'aktif',
              batch_id: 'b1',
              batches: { id: 'b1', program_id: 'other-program' },
            },
          ]);
        }
        return createRealisticQueryChain([]);
      },
    };

    const hasAccess = await marketingAuth.checkProgramAccess(
      'user-1',
      { id: 'marketing-prog-1', lms_program_id: 'lms-prog-1' },
      'siswa'
    );
    assert.equal(hasAccess, false);
  });
});

// =========================================================================
// SUITE 3: auth.server.ts syncUserRoleIfEnrolled
// =========================================================================
test('SUITE 3: syncUserRoleIfEnrolled conditional promotion & concurrency', async t => {
  let mockUsers;
  let mockEnrollments;
  let updatesRecorded = [];
  let updateError = null;
  let recheckError = null;

  const mockAdminClient = {
    from: table => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: (col, val) => ({
              maybeSingle: async () => {
                if (recheckError) return { data: null, error: recheckError };
                return { data: mockUsers, error: null };
              },
            }),
          }),
          update: payload => {
            updatesRecorded.push(payload);
            return {
              eq: () => ({
                is: () => ({
                  select: () => ({
                    then: resolve => {
                      if (updateError) return resolve({ data: null, error: updateError });
                      return resolve({ data: mockUsers.role ? [] : [{ role: 'siswa' }], error: null });
                    },
                  }),
                }),
              }),
            };
          },
        };
      }
      if (table === 'enrollments') {
        return createRealisticQueryChain(mockEnrollments);
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const { syncUserRoleIfEnrolled } = load('src/lib/auth.server.ts', name => {
    if (name === '@/utils/supabase/admin') return { createAdminClient: () => mockAdminClient };
    if (name === '@/utils/supabase/server') return { createClient: async () => ({}) };
    if (name === '@/lib/access-tier') return accessTier;
    if (name === 'server-only') return {};
    throw new Error(`Unexpected import ${name}`);
  });

  await t.test('3.1 Preserves existing staff roles (admin, mentor) without writes', async () => {
    updatesRecorded = [];
    mockUsers = { role: 'admin' };
    const res = await syncUserRoleIfEnrolled('admin-id');
    assert.equal(res, 'admin');
    assert.equal(updatesRecorded.length, 0);

    mockUsers = { role: 'mentor' };
    const resMentor = await syncUserRoleIfEnrolled('mentor-id');
    assert.equal(resMentor, 'mentor');
    assert.equal(updatesRecorded.length, 0);
  });

  await t.test('3.2 Rejects role promotion if all active enrollments have tier NULL', async () => {
    updatesRecorded = [];
    mockUsers = { role: null };
    mockEnrollments = [{ id: 'en-1', user_id: 'buyer-id', tier: null, status: 'aktif' }];

    const res = await syncUserRoleIfEnrolled('buyer-id');
    assert.equal(res, null);
    assert.equal(updatesRecorded.length, 0);
  });

  await t.test('3.3 Promotes role to siswa if user has mixed enrollments (Row 1 NULL, Row 2 expert)', async () => {
    updatesRecorded = [];
    mockUsers = { role: null };
    mockEnrollments = [
      { id: 'en-1', user_id: 'student-id', tier: null, status: 'aktif' },
      { id: 'en-2', user_id: 'student-id', tier: 'expert', status: 'aktif' },
    ];

    const res = await syncUserRoleIfEnrolled('student-id');
    assert.equal(res, 'siswa');
    assert.equal(updatesRecorded.length, 1);
    assert.deepEqual(updatesRecorded[0], { role: 'siswa' });
  });

  await t.test('3.4 Promotion error propagation: if update fails with DB error, returns null (no false success)', async () => {
    updatesRecorded = [];
    mockUsers = { role: null };
    updateError = { message: 'DB deadlocked' };
    mockEnrollments = [{ id: 'en-2', user_id: 'student-id', tier: 'expert', status: 'aktif' }];

    const res = await syncUserRoleIfEnrolled('student-id');
    assert.equal(res, null);
    updateError = null;
  });

  await t.test('3.5 Concurrency: 0 rows updated because concurrent transaction set role to mentor, recheckUser preserves mentor', async () => {
    updatesRecorded = [];
    // User role is initially null, but concurrently set to mentor
    mockUsers = { role: 'mentor' };
    mockEnrollments = [{ id: 'en-2', user_id: 'student-id', tier: 'expert', status: 'aktif' }];

    const res = await syncUserRoleIfEnrolled('student-id');
    assert.equal(res, 'mentor');
  });

  await t.test('3.6 Concurrency fail-closed: 0 rows updated and recheckUser returns DB error -> returns null', async () => {
    updatesRecorded = [];
    mockUsers = { role: null };
    recheckError = { message: 'Recheck query error' };
    mockEnrollments = [{ id: 'en-2', user_id: 'student-id', tier: 'expert', status: 'aktif' }];

    const res = await syncUserRoleIfEnrolled('student-id');
    assert.equal(res, null);
    recheckError = null;
  });
});

// =========================================================================
// SUITE 4: BNSP Actions & bnsp.server.ts Guards
// =========================================================================
test('SUITE 4: BNSP eligibility and fail-closed actions', async t => {
  let mockEnrollmentsList = [];
  let mockProgressRow = null;
  let insertedProgress = [];
  let authContext = { user: { id: 'admin-user' }, isAdmin: true, isMentor: false };

  const mockAdminClient = {
    from: table => {
      if (table === 'enrollments') {
        return createRealisticQueryChain(mockEnrollmentsList);
      }
      if (table === 'bnsp_progress') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockProgressRow, error: null }),
            }),
            in: () => ({
              then: resolve => resolve({ data: mockProgressRow ? [mockProgressRow] : [], error: null }),
            }),
          }),
          insert: payload => {
            insertedProgress.push(payload);
            return {
              select: () => ({
                maybeSingle: async () => ({ data: { id: 'new-prog' }, error: null }),
              }),
            };
          },
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      if (table === 'batch_mentors') {
        return {
          select: () => ({
            eq: (col1, val1) => ({
              eq: (col2, val2) => ({
                maybeSingle: async () => {
                  if (val2 === 'mentor-authorized') return { data: { batch_id: val1 }, error: null };
                  return { data: null, error: null };
                },
              }),
            }),
          }),
        };
      }
      if (table === 'sessions') {
        return createRealisticQueryChain([{ id: 'sess-1', batch_id: 'batch-1' }]);
      }
      if (table === 'tasks') {
        return createRealisticQueryChain([{ id: 'task-bnsp-1', title: 'Tugas BNSP', is_bnsp: true }]);
      }
      if (table === 'task_submissions') {
        return createRealisticQueryChain([]);
      }
      return createRealisticQueryChain([]);
    },
  };

  const bnspServer = load('src/lib/bnsp.server.ts', name => {
    if (name === '@/utils/supabase/admin') return { createAdminClient: () => mockAdminClient };
    if (name === '@/utils/supabase/server') return { createClient: async () => ({}) };
    if (name === './auth.server') return { getAuthenticatedUserWithRole: async () => authContext };
    if (name === './access-tier') return accessTier;
    if (name === 'server-only') return {};
    throw new Error(`Unexpected import ${name}`);
  });

  const bnspActions = load('src/app/(lms)/(dashboard)/admin/bnsp/actions.ts', name => {
    if (name === '@/utils/supabase/admin') return { createAdminClient: () => mockAdminClient };
    if (name === '@/lib/auth.server') {
      return {
        getAuthenticatedUserWithRole: async () => authContext,
      };
    }
    if (name === '@/lib/bnsp.server') return bnspServer;
    if (name === '@/lib/access-tier') return accessTier;
    if (name === 'next/cache') return { revalidatePath: () => {} };
    if (name === '@/lib/private-storage.server') {
      return load('src/lib/private-storage.server.ts', dep => {
        if (dep === 'server-only') return {};
        if (dep === '@/utils/supabase/admin') return { createAdminClient: () => mockAdminClient };
        throw new Error(`Unexpected import ${dep}`);
      });
    }
    throw new Error(`Unexpected import ${name}`);
  });

  await t.test('4.1 ensureBnspProgress rejects enrollment with tier NULL (no progress inserted)', async () => {
    insertedProgress = [];
    mockEnrollmentsList = [{ id: 'en-null', tier: null, status: 'aktif' }];
    await assert.rejects(
      async () => bnspServer.ensureBnspProgress('en-null'),
      { message: 'FORBIDDEN_BNSP_TIER: Tier enrollment tidak memenuhi syarat evaluasi BNSP.' }
    );
    assert.equal(insertedProgress.length, 0);
  });

  await t.test('4.2 ensureBnspProgress rejects enrollment with tier "expert"', async () => {
    insertedProgress = [];
    mockEnrollmentsList = [{ id: 'en-exp', tier: 'expert', status: 'aktif' }];
    await assert.rejects(
      async () => bnspServer.ensureBnspProgress('en-exp'),
      { message: 'FORBIDDEN_BNSP_TIER: Tier enrollment tidak memenuhi syarat evaluasi BNSP.' }
    );
    assert.equal(insertedProgress.length, 0);
  });

  await t.test('4.3 ensureBnspProgress rejects inactive enrollment (status: nonaktif)', async () => {
    insertedProgress = [];
    mockEnrollmentsList = [{ id: 'en-inact', tier: 'complete', status: 'nonaktif' }];
    await assert.rejects(
      async () => bnspServer.ensureBnspProgress('en-inact'),
      { message: 'FORBIDDEN_BNSP_INACTIVE: Enrollment siswa tidak aktif atau tidak ditemukan.' }
    );
    assert.equal(insertedProgress.length, 0);
  });

  await t.test('4.4 ensureBnspProgress succeeds for canonical "complete" and "bootcamp"', async () => {
    insertedProgress = [];
    mockEnrollmentsList = [{ id: 'en-comp', tier: 'complete', status: 'aktif' }];
    mockProgressRow = null;
    const id = await bnspServer.ensureBnspProgress('en-comp');
    assert.equal(id, 'new-prog');
    assert.equal(insertedProgress.length, 1);

    mockEnrollmentsList = [{ id: 'en-boot', tier: 'bootcamp', status: 'aktif' }];
    const id2 = await bnspServer.ensureBnspProgress('en-boot');
    assert.equal(id2, 'new-prog');
  });

  await t.test('4.5 assessBnspStudent rejects student with tier NULL without DB write', async () => {
    mockEnrollmentsList = [{
      id: 'en-null',
      tier: null,
      status: 'aktif',
      batch_id: 'batch-1',
      user_id: 'u1',
    }];
    const res = await bnspActions.assessBnspStudent({
      enrollmentId: 'en-null',
      portfolioStatus: 'accepted',
      assessorStatus: 'kompeten',
    });
    assert.equal(res.success, false);
    assert.match(res.error, /tidak memenuhi syarat penilaian BNSP/);
  });

  await t.test('4.6 assessBnspStudent denies unprivileged student caller with 403', async () => {
    authContext = { user: { id: 'student-id' }, isAdmin: false, isMentor: false };
    const res = await bnspActions.assessBnspStudent({
      enrollmentId: 'en-any',
      portfolioStatus: 'accepted',
      assessorStatus: 'kompeten',
    });
    assert.equal(res.success, false);
    assert.match(res.error, /FORBIDDEN/);
    authContext = { user: { id: 'admin-user' }, isAdmin: true, isMentor: false };
  });

  await t.test('4.7 assessBnspStudent allows canonical complete student evaluated by admin', async () => {
    mockEnrollmentsList = [{
      id: 'en-comp',
      tier: 'complete',
      status: 'aktif',
      batch_id: 'batch-1',
      user_id: 'u1',
    }];
    mockProgressRow = { id: 'prog-existing', enrollment_id: 'en-comp' };
    const res = await bnspActions.assessBnspStudent({
      enrollmentId: 'en-comp',
      portfolioStatus: 'accepted',
      assessorStatus: 'kompeten',
    });
    assert.equal(res.success, true);
  });

  await t.test('4.8 getBnspStudentsForBatch: student caller throws FORBIDDEN', async () => {
    authContext = { user: { id: 'student-id' }, isAdmin: false, isMentor: false };
    await assert.rejects(
      async () => bnspActions.getBnspStudentsForBatch('batch-1'),
      { message: 'FORBIDDEN: Siswa tidak diizinkan mengakses data penilaian BNSP.' }
    );
    authContext = { user: { id: 'admin-user' }, isAdmin: true, isMentor: false };
  });

  await t.test('4.9 getBnspStudentsForBatch: mentor not assigned to batch throws FORBIDDEN', async () => {
    authContext = { user: { id: 'mentor-unauthorized' }, isAdmin: false, isMentor: true };
    await assert.rejects(
      async () => bnspActions.getBnspStudentsForBatch('batch-1'),
      { message: 'FORBIDDEN: Anda bukan mentor yang terdaftar untuk batch ini.' }
    );
    authContext = { user: { id: 'admin-user' }, isAdmin: true, isMentor: false };
  });

  await t.test('4.10 getBnspStudentsForBatch filters mixed batch to return ONLY active complete/bootcamp students', async () => {
    authContext = { user: { id: 'admin-user' }, isAdmin: true, isMentor: false };
    mockEnrollmentsList = [
      { id: 'en-1', user_id: 'u1', batch_id: 'batch-1', tier: 'complete', status: 'aktif', users: { id: 'u1', full_name: 'Siswa Complete' } },
      { id: 'en-2', user_id: 'u2', batch_id: 'batch-1', tier: 'bootcamp', status: 'aktif', users: { id: 'u2', full_name: 'Siswa Bootcamp' } },
      { id: 'en-3', user_id: 'u3', batch_id: 'batch-1', tier: 'expert', status: 'aktif', users: { id: 'u3', full_name: 'Siswa Expert' } }, // NOT eligible
      { id: 'en-4', user_id: 'u4', batch_id: 'batch-1', tier: null, status: 'aktif', users: { id: 'u4', full_name: 'Siswa Null' } }, // NOT eligible
      { id: 'en-5', user_id: 'u5', batch_id: 'batch-1', tier: 'complete', status: 'nonaktif', users: { id: 'u5', full_name: 'Siswa Inactive' } }, // NOT active
    ];

    const students = await bnspActions.getBnspStudentsForBatch('batch-1');
    assert.equal(students.length, 2);
    const names = students.map(s => s.name);
    assert.deepEqual(names.sort(), ['Siswa Bootcamp', 'Siswa Complete'].sort());
  });
});

// =========================================================================
// SUITE 5: updateOrderStatus Tier Handling & Junior Guard
// =========================================================================
test('SUITE 5: updateOrderStatus tier upgrade, NULL preservation, and junior guard', async t => {
  let mockEnrollmentQuery;
  let recordedEnrollmentInserts = [];
  let recordedEnrollmentUpdates = [];
  let recordedAuditInserts = [];

  const mockAdminClient = {
    from: table => {
      if (table === 'checkout_orders') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  user_id: mockEnrollmentQuery.userId,
                  program_id: 'prog-1',
                  tier_type: mockEnrollmentQuery.orderTier,
                },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      if (table === 'video_access') {
        return {
          update: () => ({ eq: async () => ({ error: null }) }),
          upsert: async () => ({ error: null }),
        };
      }
      if (table === 'users') {
        return {
          update: () => ({
            eq: () => ({
              is: async () => ({ error: null }),
            }),
          }),
        };
      }
      if (table === 'marketing_programs') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { lms_program_id: 'lms-p1' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'batches') {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                order: () => ({
                  limit: () => ({
                    single: async () => ({ data: { id: 'batch-active' }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'enrollments') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => {
                  if (mockEnrollmentQuery.fetchError) {
                    return { data: null, error: mockEnrollmentQuery.fetchError };
                  }
                  return { data: mockEnrollmentQuery.existingEn, error: null };
                },
              }),
            }),
          }),
          insert: payload => {
            recordedEnrollmentInserts.push(payload);
            return {
              then: resolve => resolve({ error: null }),
            };
          },
          update: payload => {
            recordedEnrollmentUpdates.push(payload);
            return {
              eq: async () => ({ error: null }),
            };
          },
        };
      }
      if (table === 'audit_logs') {
        return {
          insert: payload => {
            recordedAuditInserts.push(payload);
            return {
              then: resolve => resolve({ error: null }),
            };
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const marketingActions = load('src/app/(lms)/(dashboard)/admin/marketing/actions.ts', name => {
    if (name === '@/utils/supabase/admin') return { createAdminClient: () => mockAdminClient };
    if (name === '@/utils/supabase/server') return { createClient: async () => ({}) };
    if (name === '@/utils/marketing-admin-auth') {
      return {
        verifyMarketingAdmin: async () => ({
          ok: true,
          user: { id: 'admin-id' },
        }),
      };
    }
    if (name === '@/lib/access-tier') return accessTier;
    if (name === 'next/cache') return { revalidatePath: () => {} };
    if (name === '@/utils/logger-actions') return { sendInAppNotification: async () => {} };
    if (name === '@/lib/notifications.server') return { sendInAppNotification: async () => {} };
    if (name === 'server-only') return {};
    throw new Error(`Unexpected import ${name}`);
  });

  await t.test('5.1 updateOrderStatus with junior NEVER touches enrollments (requiresEnrollment guard)', async () => {
    recordedEnrollmentInserts = [];
    recordedEnrollmentUpdates = [];
    mockEnrollmentQuery = {
      userId: 'user-junior',
      orderTier: 'junior',
      existingEn: null,
    };

    const res = await marketingActions.updateOrderStatus('order-jr', 'confirmed');
    assert.equal(res.success, true);
    assert.equal(recordedEnrollmentInserts.length, 0);
    assert.equal(recordedEnrollmentUpdates.length, 0);
  });

  await t.test('5.2 updateOrderStatus fails closed if existing enrollment query errors (no fallback insert)', async () => {
    recordedEnrollmentInserts = [];
    mockEnrollmentQuery = {
      userId: 'user-err',
      orderTier: 'expert',
      existingEn: null,
      fetchError: { message: 'Database connection failed' },
    };

    const res = await marketingActions.updateOrderStatus('order-err', 'confirmed');
    assert.equal(res.success, false);
    assert.match(res.error, /Database connection failed/);
    assert.equal(recordedEnrollmentInserts.length, 0);
  });

  await t.test('5.3 updateOrderStatus with existing NULL enrollment does not auto-upgrade or assume bootcamp (leaves tier untouched)', async () => {
    recordedEnrollmentInserts = [];
    recordedEnrollmentUpdates = [];
    recordedAuditInserts = [];
    mockEnrollmentQuery = {
      userId: 'user-null-en',
      orderTier: 'complete',
      existingEn: { id: 'en-null', tier: null },
    };

    const res = await marketingActions.updateOrderStatus('order-null', 'confirmed');
    assert.equal(res.success, true);
    assert.equal(recordedEnrollmentInserts.length, 0);
    assert.equal(recordedEnrollmentUpdates.length, 0);
    assert.equal(recordedAuditInserts.length, 0);
  });

  await t.test('5.4 updateOrderStatus performs legitimate upgrade from expert to complete and writes audit log', async () => {
    recordedEnrollmentInserts = [];
    recordedEnrollmentUpdates = [];
    recordedAuditInserts = [];
    mockEnrollmentQuery = {
      userId: 'user-up',
      orderTier: 'complete',
      existingEn: { id: 'en-expert', tier: 'expert' },
    };

    const res = await marketingActions.updateOrderStatus('order-up', 'confirmed');
    assert.equal(res.success, true);
    assert.equal(recordedEnrollmentUpdates.length, 1);
    assert.deepEqual(recordedEnrollmentUpdates[0], { tier: 'complete' });
    assert.equal(recordedAuditInserts.length, 1);
    assert.equal(recordedAuditInserts[0].action_type, 'tier_upgrade');
    assert.deepEqual(recordedAuditInserts[0].old_values, { tier: 'expert' });
    assert.equal(recordedAuditInserts[0].new_values.tier, 'complete');
  });

  await t.test('5.5 updateOrderStatus refuses to downgrade complete to expert', async () => {
    recordedEnrollmentUpdates = [];
    recordedAuditInserts = [];
    mockEnrollmentQuery = {
      userId: 'user-down',
      orderTier: 'expert',
      existingEn: { id: 'en-complete', tier: 'complete' },
    };

    const res = await marketingActions.updateOrderStatus('order-down', 'confirmed');
    assert.equal(res.success, true);
    assert.equal(recordedEnrollmentUpdates.length, 0);
    assert.equal(recordedAuditInserts.length, 0);
  });

  await t.test('5.6 updateOrderStatus inserts new enrollment when no existing enrollment found', async () => {
    recordedEnrollmentInserts = [];
    mockEnrollmentQuery = {
      userId: 'user-new',
      orderTier: 'expert',
      existingEn: null,
    };

    const res = await marketingActions.updateOrderStatus('order-new', 'confirmed');
    assert.equal(res.success, true);
    assert.equal(recordedEnrollmentInserts.length, 1);
    assert.equal(recordedEnrollmentInserts[0].tier, 'expert');
    assert.equal(recordedEnrollmentInserts[0].enrollment_source, 'marketing');
  });
});

// =========================================================================
// SUITE 6: Siswa Dashboard Page Fail-Closed & Deterministic Tier Resolution
// =========================================================================
test('SUITE 6: Siswa Dashboard Page fail-closed handling', async t => {
  let mockSupabase;

  const dashboardPage = load('src/app/(lms)/(dashboard)/siswa/page.tsx', function resolveDashboard(name) {
    if (name === '@/lib/app-settings.server') return { getAppSettings: async () => ({ lateGraceHours: 0 }) };
    if (name === '@/lib/task-deadline') return load('src/lib/task-deadline.ts', resolveDashboard);
    if (name === '@/lib/session-schedule-window') return load('src/lib/session-schedule-window.ts', dep => {
      assert.equal(dep, '@/app/(lms)/(dashboard)/admin/batches/[batchId]/session-schedule');
      return load('src/app/(lms)/(dashboard)/admin/batches/[batchId]/session-schedule.ts', () => assert.fail('Unexpected schedule dependency'));
    });
    if (name === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
    if (name === 'next/navigation') return { redirect: url => { throw new Error(`REDIRECT:${url}`); } };
    if (name === 'react/jsx-runtime') return {
      jsx: (type, props) => (typeof type === 'function' ? type(props) : { type, props }),
      jsxs: (type, props) => (typeof type === 'function' ? type(props) : { type, props }),
    };
    if (name === '@/lib/enrollment-authority-actions') return {getOwnedClassEnrollments:async()=>{
      // Dashboard render tests consume an independent current DTO; strict action is tested separately.
      const a=await mockSupabase.auth.getUser();if(a.error||!a.data.user)return {data:[],error:a.error||{message:'Unauthorized'}};
      return mockSupabase.from('enrollments').select('current DTO').eq('user_id',a.data.user.id).eq('status','aktif');
    }};
    if (name === './client') return { default: function MockClient(props) { return props; } };
    if (name === '@/lib/auth.server') return { syncUserRoleIfEnrolled: async () => null };
    if (name === '@/lib/access-tier') return accessTier;
    throw new Error(`Unexpected import ${name}`);
  }).default;

  await t.test('6.1 NULL-only enrollment sets isPendingVerification = true without fetching batch sessions', async () => {
    let sessionQueried = false;
    mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'u-null' } }, error: null }),
      },
      from: table => {
        if (table === 'in_app_notifications') return createRealisticQueryChain([]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            { id: 'en-null', user_id: 'u-null', tier: null, status: 'aktif', batch_id: 'b1', batches: { id: 'b1', name: 'Batch 1' } },
          ]);
        }
        if (table === 'video_access') return createRealisticQueryChain([]);
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'sessions') {
          sessionQueried = true;
          return createRealisticQueryChain([]);
        }
        return createRealisticQueryChain([]);
      },
    };

    const result = await dashboardPage();
    assert.equal(result.initialData.isPendingVerification, true);
    assert.equal(result.initialData.activeBootcamp, null);
    assert.equal(sessionQueried, false);
  });

  await t.test('6.2 Mixed enrollments (Row 1 NULL, Row 2 complete) resolves to complete batch and fetches BNSP', async () => {
    let sessionQueried = false;
    let bnspQueried = false;

    mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'u-mixed' } }, error: null }),
      },
      from: table => {
        if (table === 'in_app_notifications') return createRealisticQueryChain([]);
        if (table === 'enrollments') {
          return createRealisticQueryChain([
            { id: 'en-null', user_id: 'u-mixed', tier: null, status: 'aktif', batch_id: 'b-null', batches: { id: 'b-null', name: 'Batch Legacy' } },
            { id: 'en-comp', user_id: 'u-mixed', tier: 'complete', status: 'aktif', batch_id: 'b-comp', batches: { id: 'b-comp', name: 'Batch Pro' } },
          ]);
        }
        if (table === 'sessions') {
          sessionQueried = true;
          return createRealisticQueryChain([
            { id: 's1', batch_id: 'b-comp', title: 'Sesi 1', scheduled_at: '2026-10-20T10:00:00Z', session_type: 'online', status: 'completed', batches: { name: 'Batch Pro' } },
          ]);
        }
        if (table === 'attendances') return createRealisticQueryChain([{ id: 'att-1', user_id: 'u-mixed', session_id: 's1' }]);
        if (table === 'tasks') return createRealisticQueryChain([]);
        if (table === 'task_submissions') return createRealisticQueryChain([]);
        if (table === 'materials') return createRealisticQueryChain([]);
        if (table === 'material_progress') return createRealisticQueryChain([]);
        if (table === 'bnsp_progress') {
          bnspQueried = true;
          return createRealisticQueryChain([{
            enrollment_id: 'en-comp',
            theory_status: 'passed',
            theory_score: 95,
            portfolio_status: 'accepted',
            assessor_status: 'kompeten',
          }]);
        }
        return createRealisticQueryChain([]);
      },
    };

    const result = await dashboardPage();
    assert.equal(result.initialData.tier, 'complete');
    assert.equal(result.initialData.activeBootcamp?.id, 'b-comp');
    assert.equal(sessionQueried, true);
    assert.equal(bnspQueried, true);
    assert.equal(result.initialData.tierSummary?.bnsp?.theoryStatus, 'passed');
    assert.equal(result.initialData.tierSummary?.bnsp?.theoryScore, 95);
  });

  await t.test('6.3 Query error on enrollments fails closed (does not assume full access)', async () => {
    let sessionQueried = false;
    mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'u-err' } }, error: null }),
      },
      from: table => {
        if (table === 'in_app_notifications') return createRealisticQueryChain([]);
        if (table === 'enrollments') {
          return createRealisticQueryChain(null, { message: 'Database error', code: '42P01' });
        }
        if (table === 'video_access') return createRealisticQueryChain([]);
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        if (table === 'sessions') {
          sessionQueried = true;
          return createRealisticQueryChain([]);
        }
        return createRealisticQueryChain([]);
      },
    };

    const result = await dashboardPage();
    assert.equal(result.initialData.activeBootcamp, null);
    assert.equal(sessionQueried, false);
  });

  await t.test('6.4 auth.getUser error fails closed and redirects to login (denying error+data spoofing)', async () => {
    mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: { id: 'spoof-user' } },
          error: { message: 'JWT token expired' },
        }),
      },
    };

    await assert.rejects(
      async () => dashboardPage(),
      { message: 'REDIRECT:/login?next=%2Fsiswa' }
    );
  });

  await t.test('6.5 Enrollment query error preserves independent video access without granting class', async () => {
    mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: 'u-vid-only' } }, error: null }),
      },
      from: table => {
        if (table === 'in_app_notifications') return createRealisticQueryChain([]);
        if (table === 'enrollments') {
          return createRealisticQueryChain(null, { message: 'Enrollment connection timeout' });
        }
        if (table === 'video_access') {
          return createRealisticQueryChain([
            { id: 'va-1', user_id: 'u-vid-only', program_id: 'p1', tier: 'junior', is_active: true, expires_at: null },
          ]);
        }
        if (table === 'checkout_orders') return createRealisticQueryChain([]);
        return createRealisticQueryChain([]);
      },
    };

    const result = await dashboardPage();
    assert.equal(result.initialData.tier, 'junior');
    assert.equal(result.initialData.videoAccesses.length, 1);
    assert.equal(result.initialData.activeBootcamp, null);
  });
});

// =========================================================================
// SUITE 7: LmsLayout Component Offline Integration
// =========================================================================
test('SUITE 7: LmsLayout client component privilege state & fail-closed checks', async t => {
  let mockSupabase;
  let syncRoleCalled = false;
  let redirectedUrl = null;

  // Global window mock
  global.window = {
    location: {
      set href(val) { redirectedUrl = val; },
      get href() { return redirectedUrl; },
    },
  };

  // Mock React hooks to drive LmsLayout offline
  let hookStates = [];
  let hookIndex = 0;
  let activeEffect = null;

  const mockReact = {
    useRef(initial) { return { current: initial }; },
    useLayoutEffect() {},
    useState(initial) {
      // Full multi-effect/auth-event integration lives in tier-client-consumers.test.cjs.
      const idx = hookIndex++;
      if (hookStates[idx] === undefined) {
        hookStates[idx] = initial;
      }
      const setState = val => {
        hookStates[idx] = typeof val === 'function' ? val(hookStates[idx]) : val;
      };
      return [hookStates[idx], setState];
    },
    useEffect(effect, deps) {
      activeEffect = effect;
    },
  };

  const LmsLayout = load('src/app/(lms)/layout.tsx', name => {
    if (name === '@/lib/app-settings') return load('src/lib/app-settings.ts', dep => { throw Error(dep); });
    if (name === 'react') return mockReact;
    if (name === '@supabase/supabase-js') return require(name);
    if (name === 'react/jsx-runtime') return {
      jsx: (type, props) => (typeof type === 'function' ? type(props) : { type, props }),
      jsxs: (type, props) => (typeof type === 'function' ? type(props) : { type, props }),
    };
    if (name === 'next/navigation') return { usePathname: () => '/siswa' };
    if (name === '@/utils/supabase/client') return { createClient: () => mockSupabase };
    if (name === '@/components/layout/sidebar') return { Sidebar: 'Sidebar' };
    if (name === '@/lib/enrollment-authority-actions') return { getOwnedClassEnrollments: async () => ({ data: [], error: null }) };
    if (name === '@/components/layout/topbar') return { Topbar: () => null };
    if (name === '@/lib/access-tier') return accessTier;
    if (name === '@/lib/lms-auth-redirect') return { sanitizeLmsAreaNextPath: p => p };
    if (name === '@/app/(lms)/actions') return { checkAndSyncStudentRole: async () => { syncRoleCalled = true; } };
    throw new Error(`Unexpected import ${name}`);
  }).default;

  function renderLayout() {
    hookIndex = 0;
    return LmsLayout({ children: null });
  }

  function visibleSidebar(node = renderLayout()) {
    if (!node || typeof node !== 'object' || node.props?.hidden) return undefined;
    if (node.type === 'Sidebar') return node.props;
    for (const child of [node.props?.children].flat()) {
      if (child) {
        const found = visibleSidebar(child);
        if (found) return found;
      }
    }
  }

  function runLayoutCycle() {
    renderLayout();
    if (activeEffect) {
      const cleanup = activeEffect();
      return cleanup;
    }
    return () => {};
  }

  beforeEach(() => {
    hookStates = [];
    hookIndex = 0;
    activeEffect = null;
    syncRoleCalled = false;
    redirectedUrl = null;
  });

  await t.test('7.1 Immediate privilege reset: state begins with neutral values before fetch resolves', async () => {
    mockSupabase = {
      auth: { getUser: () => new Promise(() => {}) }, // Never resolves
    };

    runLayoutCycle();
    assert.equal(visibleSidebar(), undefined, 'no default or privileged sidebar before verification');
    assert.match(JSON.stringify(renderLayout()), /Memeriksa kredensial/);
  });

  await t.test('7.2 Verified staff roles (admin, mentor) granted based on DB profile, even if enrollment query errors', async () => {
    mockSupabase = {
      auth: { getUser: async () => ({ data: { user: { id: 'admin-1', email: 'admin@e17.id' } }, error: null }) },
      from: table => {
        if (table === 'users') return createRealisticQueryChain([{ id: 'admin-1', role: 'admin' }]);
        if (table === 'enrollments') return createRealisticQueryChain(null, { message: 'Enrollment query dead' });
        return createRealisticQueryChain([]);
      },
    };

    runLayoutCycle();
    await new Promise(r => setTimeout(r, 10));

    assert.equal(visibleSidebar()?.role, 'Super Admin');
    assert.equal(visibleSidebar()?.tier, 'bootcamp');
    assert.equal(redirectedUrl, null);
  });

  await t.test('7.3 User with role NULL and valid independent video is redirected without DB role promotion', async () => {
    mockSupabase = {
      auth: { getUser: async () => ({ data: { user: { id: 'buyer-video' } }, error: null }) },
      from: table => {
        if (table === 'users') return createRealisticQueryChain([{ id: 'buyer-video', role: null }]);
        if (table === 'enrollments') return createRealisticQueryChain([]);
        if (table === 'video_access') return createRealisticQueryChain([
          { id: 'va-1', user_id: 'buyer-video', tier: 'junior', is_active: true, expires_at: null },
        ]);
        return createRealisticQueryChain([]);
      },
    };

    runLayoutCycle();
    await new Promise(r => setTimeout(r, 10));

    assert.equal(redirectedUrl, '/pembeli/kelas-saya');
    assert.equal(visibleSidebar(), undefined);
    assert.equal(syncRoleCalled, false);
  });

  await t.test('7.4 User with role NULL and NULL-only enrollment is redirected to /pembeli/kelas-saya', async () => {
    mockSupabase = {
      auth: { getUser: async () => ({ data: { user: { id: 'buyer-null-en' } }, error: null }) },
      from: table => {
        if (table === 'users') return createRealisticQueryChain([{ id: 'buyer-null-en', role: null }]);
        if (table === 'enrollments') return createRealisticQueryChain([
          { id: 'en-null', user_id: 'buyer-null-en', tier: null, status: 'aktif' },
        ]);
        if (table === 'video_access') return createRealisticQueryChain([]);
        return createRealisticQueryChain([]);
      },
    };

    runLayoutCycle();
    await new Promise(r => setTimeout(r, 10));

    assert.equal(redirectedUrl, '/pembeli/kelas-saya');
  });

  await t.test('7.5 Query error on enrollments fails closed (redirects to /pembeli/kelas-saya)', async () => {
    mockSupabase = {
      auth: { getUser: async () => ({ data: { user: { id: 'siswa-err' } }, error: null }) },
      from: table => {
        if (table === 'users') return createRealisticQueryChain([{ id: 'siswa-err', role: 'siswa' }]);
        if (table === 'enrollments') return createRealisticQueryChain(null, { message: 'Enrollment timeout' });
        return createRealisticQueryChain([]);
      },
    };

    runLayoutCycle();
    await new Promise(r => setTimeout(r, 10));

    assert.equal(redirectedUrl, '/pembeli/kelas-saya');
  });
});

// The former Suite 8 only reimplemented fixture logic (one case asserted false === false).
// Replaced, not counted as production coverage: tests/tier-client-consumers.test.cjs
// loads the actual TSX pages and drives their effects/handlers with isolated hook/query mocks.

