// Actual TS/TSX offline tests for Stage 4C-4C3 Admin Portfolio Moderation Security.
// Covers:
// 1. DAL getAdminPortfolioTargetStatus & setAdminPortfolioSuspension auth and admin role isolation.
// 2. Query projections, filters, cardinality at users and consents boundaries; legacy NULL handling; legitimate opt-out on missing consent row.
// 3. Admin RPC set_portfolio_publication_suspension execution, receipts, error classifications, UNCERTAIN handling, and zero retry.
// 4. Server Actions bounded wrappers.
// 5. PortfolioModerationDialog client component lifecycle, rendering, disclosures, double-click suppression,
//    target switch, admin account switch, deferred promise invalidation, UNCERTAIN lockout, and remount safety.
// 6. Parent AdminStudentsPage integration, mapping distinct userId from joined users.id, enrollment ID preservation,
//    fail-closed resolution from StudentDetailSlideover callback, and removal of mock state/modal.
// NO env/secrets, NO DB connections, NO SQL execution, NO network/email/Next server.

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function loadModule(filePath, resolveHook) {
  const absPath = path.resolve(__dirname, '..', filePath);
  const sourceCode = fs.readFileSync(absPath, 'utf8');
  const result = ts.transpileModule(sourceCode, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
    reportDiagnostics: true,
  });
  const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `Transpilation error in ${filePath}`);

  const mod = new Module(absPath, module);
  mod.filename = absPath;
  mod.require = resolveHook;
  mod._compile(result.outputText, absPath);
  return mod.exports;
}

const ADMIN_ACTOR_UUID = '11111111-2222-4333-8444-555555555555';
const ADMIN_B_UUID     = '22222222-3333-4444-8555-666666666666';
const TARGET_STUDENT_UUID = '33333333-4444-4555-8666-777777777777';
const TARGET_B_STUDENT_UUID = '44444444-5555-4666-8777-888888888888';
const ENROLLMENT_ROW_ID = 'enrollment-row-uuid-0001';
const VALID_USERNAME = 'budi-santoso';
const VALID_CONSENTED_AT = '2026-08-01T10:00:00.000Z';
const VALID_WITHDRAWN_AT = '2026-08-02T12:00:00.000Z';

const pureCertMod = loadModule('src/lib/public-certificate.ts', () => ({}));
const purePortfolioMod = loadModule('src/lib/public-portfolio.ts', (dep) => {
  if (dep === './public-certificate') return pureCertMod;
  return {};
});
const moderationMod = loadModule('src/lib/portfolio-moderation.ts', (dep) => {
  if (dep === './public-portfolio') return purePortfolioMod;
  return {};
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

// ====================================================================
// SUITE 1: DAL Auth & Admin Isolation
// ====================================================================
describe('SUITE 1: DAL Auth & Admin Isolation', () => {
  function createDalHarness(opts = {}) {
    const authUser = opts.authUser !== undefined ? opts.authUser : { id: ADMIN_ACTOR_UUID };
    const authError = 'authError' in opts ? opts.authError : null;
    const adminRoleData = opts.adminRoleData !== undefined ? opts.adminRoleData : [{ id: ADMIN_ACTOR_UUID, role: 'admin' }];
    const adminRoleError = opts.adminRoleError !== undefined ? opts.adminRoleError : null;
    const targetUserData = opts.targetUserData !== undefined ? opts.targetUserData : [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const targetUserError = opts.targetUserError !== undefined ? opts.targetUserError : null;
    const consentsData = opts.consentsData !== undefined ? opts.consentsData : [];
    const consentsError = opts.consentsError !== undefined ? opts.consentsError : null;
    const rpcData = opts.rpcData !== undefined ? opts.rpcData : { user_id: TARGET_STUDENT_UUID, suspended: true, changed: true };
    const rpcError = opts.rpcError !== undefined ? opts.rpcError : null;
    const rpcThrows = opts.rpcThrows || false;

    const queries = [];
    const rpcCalls = [];

    const mockSupabase = {
      auth: {
        getUser: async () => {
          if (opts.authResponse !== undefined) {
            return typeof opts.authResponse === 'function' ? opts.authResponse() : opts.authResponse;
          }
          return {
            data: { user: authUser },
            error: authError,
          };
        },
      },
      from: (table) => {
        const queryState = { table, selected: null, filters: [], limitVal: null };
        const chain = {
          select: (fields) => {
            queryState.selected = fields;
            return chain;
          },
          eq: (col, val) => {
            queryState.filters.push({ col, val });
            return chain;
          },
          limit: (val) => {
            queryState.limitVal = val;
            queries.push(queryState);

            if (table === 'users') {
              const eqId = queryState.filters.find((f) => f.col === 'id')?.val;
              if (eqId === ADMIN_ACTOR_UUID || (authUser && eqId === authUser.id)) {
                if (opts.deferredAdminQuery) {
                  return opts.deferredAdminQuery.promise.then(() => {
                    if (opts.adminResponse !== undefined) {
                      return typeof opts.adminResponse === 'function' ? opts.adminResponse() : opts.adminResponse;
                    }
                    return { data: adminRoleData, error: adminRoleError };
                  });
                }
                if (opts.adminResponse !== undefined) {
                  return typeof opts.adminResponse === 'function' ? opts.adminResponse() : opts.adminResponse;
                }
                return Promise.resolve({
                  data: adminRoleData,
                  error: adminRoleError,
                });
              }
              if (opts.targetUserResponse !== undefined) {
                return typeof opts.targetUserResponse === 'function' ? opts.targetUserResponse() : opts.targetUserResponse;
              }
              return Promise.resolve({
                data: targetUserData,
                error: targetUserError,
              });
            }

            if (table === 'portfolio_publication_consents') {
              if (opts.consentResponse !== undefined) {
                return typeof opts.consentResponse === 'function' ? opts.consentResponse() : opts.consentResponse;
              }
              return Promise.resolve({
                data: consentsData,
                error: consentsError,
              });
            }

            return Promise.resolve({ data: [], error: null });
          },
        };
        return chain;
      },
      rpc: async (fnName, params) => {
        rpcCalls.push({ fnName, params });
        if (rpcThrows) {
          throw new Error('Database transport error');
        }
        if (opts.rpcResponse !== undefined) {
          return typeof opts.rpcResponse === 'function' ? opts.rpcResponse() : opts.rpcResponse;
        }
        return { data: rpcData, error: rpcError };
      },
    };

    const serverDal = loadModule('src/lib/portfolio-moderation.server.ts', (dep) => {
      if (dep === 'server-only') return {};
      if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
      if (dep === './portfolio-moderation') return moderationMod;
      throw new Error(`Unexpected dep in server DAL: ${dep}`);
    });

    return { serverDal, queries, rpcCalls };
  }

  test('1.1 Read: Unauthenticated session (authError !== null) returns unauthenticated', async () => {
    const { serverDal } = createDalHarness({ authError: { message: 'JWT expired' } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.2 Read: Missing user object returns unauthenticated', async () => {
    const { serverDal } = createDalHarness({ authUser: null, authError: null });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.3 Read: Invalid caller UUID returns unauthenticated with valid expectedAdminId', async () => {
    const { serverDal } = createDalHarness({ authUser: { id: 'not-a-valid-uuid' } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.4 Read: Caller ID mismatch against expectedAdminId returns unauthenticated', async () => {
    const { serverDal } = createDalHarness({ authUser: { id: ADMIN_ACTOR_UUID } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_B_UUID);
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.5 Read: Non-admin DB role (role: "siswa") returns unauthorized', async () => {
    const { serverDal } = createDalHarness({ adminRoleData: [{ id: ADMIN_ACTOR_UUID, role: 'siswa' }] });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthorized' });
  });

  test('1.6 Read: Non-admin DB role (role: "mentor") returns unauthorized', async () => {
    const { serverDal } = createDalHarness({ adminRoleData: [{ id: ADMIN_ACTOR_UUID, role: 'mentor' }] });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthorized' });
  });

  test('1.7 Read: Legacy null role (role: null) returns unauthorized', async () => {
    const { serverDal } = createDalHarness({ adminRoleData: [{ id: ADMIN_ACTOR_UUID, role: null }] });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthorized' });
  });

  test('1.8 Read: Forged JWT metadata role ignored in favor of DB role', async () => {
    const { serverDal } = createDalHarness({
      authUser: { id: ADMIN_ACTOR_UUID, user_metadata: { role: 'admin' }, app_metadata: { role: 'admin' } },
      adminRoleData: [{ id: ADMIN_ACTOR_UUID, role: 'siswa' }],
    });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthorized' });
  });

  test('1.9 Read: Admin role query error fails closed with unauthorized', async () => {
    const { serverDal } = createDalHarness({ adminRoleError: { message: 'DB error' } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthorized' });
  });

  test('1.10 Read: Admin role query returns 0 rows fails closed with unauthorized', async () => {
    const { serverDal } = createDalHarness({ adminRoleData: [] });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthorized' });
  });

  test('1.11 Read: Admin role query returns duplicate rows fails closed with unauthorized', async () => {
    const { serverDal } = createDalHarness({ adminRoleData: [{ id: ADMIN_ACTOR_UUID, role: 'admin' }, { id: ADMIN_ACTOR_UUID, role: 'admin' }] });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unauthorized' });
  });

  test('1.12 Read: Malformed targetUserId (non-UUID) fails closed with unavailable', async () => {
    const { serverDal, queries } = createDalHarness();
    const res = await serverDal.getAdminPortfolioTargetStatus('invalid-target-id', ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
    assert.equal(queries.length, 0); // No query dispatched
  });

  test('1.13 Write: Non-boolean suspend parameter rejected before auth/RPC', async () => {
    const { serverDal, rpcCalls } = createDalHarness();
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, 'true', ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'FAILED');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.14 Write: Malformed targetUserId rejected before auth/RPC', async () => {
    const { serverDal, rpcCalls } = createDalHarness();
    const res = await serverDal.setAdminPortfolioSuspension('not-a-uuid', true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'FAILED');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.15 Write: Malformed expectedAdminId rejected before auth/RPC', async () => {
    const { serverDal, rpcCalls } = createDalHarness();
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, 'invalid-admin-uuid');
    assert.equal(res.success, false);
    assert.equal(res.code, 'ACCOUNT_MISMATCH');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.16 Write: Unauthenticated admin session returns UNAUTHENTICATED', async () => {
    const { serverDal, rpcCalls } = createDalHarness({ authError: { message: 'No auth' } });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNAUTHENTICATED');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.17 Write: Admin account switch (caller !== expectedAdminId) returns ACCOUNT_MISMATCH', async () => {
    const { serverDal, rpcCalls } = createDalHarness({ authUser: { id: ADMIN_ACTOR_UUID } });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_B_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'ACCOUNT_MISMATCH');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.18 Write: Non-admin caller (role: "siswa") returns UNAUTHORIZED before RPC', async () => {
    const { serverDal, rpcCalls } = createDalHarness({ adminRoleData: [{ id: ADMIN_ACTOR_UUID, role: 'siswa' }] });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNAUTHORIZED');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.19 Deferred Admin Query in Read: Authoritative admin check finishes strictly BEFORE target query', async () => {
    const dAdmin = deferred();
    const { serverDal, queries } = createDalHarness({ deferredAdminQuery: dAdmin });

    const readPromise = serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    // Admin query boundary was reached, but target query has NOT run
    assert.equal(queries.length, 1);
    assert.equal(queries[0].filters.some((f) => f.val === ADMIN_ACTOR_UUID), true);
    assert.equal(queries.some((q) => q.filters.some((f) => f.val === TARGET_STUDENT_UUID)), false);

    dAdmin.resolve();
    const res = await readPromise;
    assert.equal(res.state, 'success');

    const targetQueriesAfter = queries.filter((q) => q.table === 'users' && q.filters.some((f) => f.val === TARGET_STUDENT_UUID));
    assert.equal(targetQueriesAfter.length, 1, 'Target query runs only after admin query completes');
  });

  test('1.20 Deferred Admin Query in Write: Authoritative admin check finishes strictly BEFORE RPC call', async () => {
    const dAdminWrite = deferred();
    const { serverDal, queries, rpcCalls } = createDalHarness({ deferredAdminQuery: dAdminWrite });

    const writePromise = serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    // Admin query reached, RPC has NOT been called
    assert.equal(queries.length, 1);
    assert.equal(rpcCalls.length, 0);

    dAdminWrite.resolve();
    const res = await writePromise;
    assert.equal(res.success, true);
    assert.equal(rpcCalls.length, 1);
    assert.deepEqual(rpcCalls[0].params, { p_user_id: TARGET_STUDENT_UUID, p_suspended: true });
  });

  test('1.21 Admin query reject: fails closed and prevents target query in read', async () => {
    const { serverDal, queries } = createDalHarness({ adminRoleError: { message: 'Admin query failed' } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'unauthorized');
    assert.equal(queries.some((q) => q.filters.some((f) => f.val === TARGET_STUDENT_UUID)), false);
  });

  test('1.22 Admin query reject: fails closed and prevents RPC call in write', async () => {
    const { serverDal, rpcCalls } = createDalHarness({ adminRoleError: { message: 'Admin query failed' } });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNAUTHORIZED');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.23 Admin query boundary injection: missing error marker fails closed with unauthorized', async () => {
    const { serverDal, queries } = createDalHarness({
      adminResponse: { data: [{ id: ADMIN_ACTOR_UUID, role: 'admin' }] }, // missing 'error' property
    });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'unauthorized');
    assert.equal(queries.some((q) => q.filters.some((f) => f.val === TARGET_STUDENT_UUID)), false);
  });

  test('1.24 Admin query boundary injection: error + data anomaly fails closed with unauthorized', async () => {
    const { serverDal, queries } = createDalHarness({
      adminResponse: { data: [{ id: ADMIN_ACTOR_UUID, role: 'admin' }], error: { message: 'Anomaly' } },
    });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'unauthorized');
    assert.equal(queries.some((q) => q.filters.some((f) => f.val === TARGET_STUDENT_UUID)), false);
  });

  test('1.25 Admin query boundary injection: duplicate coherent rows (3 rows) fails closed with unauthorized', async () => {
    const { serverDal, queries } = createDalHarness({
      adminResponse: {
        data: [
          { id: ADMIN_ACTOR_UUID, role: 'admin' },
          { id: ADMIN_ACTOR_UUID, role: 'admin' },
          { id: ADMIN_ACTOR_UUID, role: 'admin' },
        ],
        error: null,
      },
    });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'unauthorized');
    assert.equal(queries.some((q) => q.filters.some((f) => f.val === TARGET_STUDENT_UUID)), false);
  });
});

// ====================================================================
// SUITE 2: Query Projections, Filters & Cardinality
// ====================================================================
describe('SUITE 2: Query Projections, Filters & Cardinality', () => {
  function createHarness(targetUserRows, consentRows, opts = {}) {
    const targetUserError = opts.targetUserError || null;
    const consentsError = opts.consentsError || null;
    const targetThrows = opts.targetThrows || false;
    const consentThrows = opts.consentThrows || false;
    const queries = [];

    const mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: { id: ADMIN_ACTOR_UUID } },
          error: null,
        }),
      },
      from: (table) => {
        const queryState = { table, selected: null, filters: [], limitVal: null };
        const chain = {
          select: (fields) => {
            queryState.selected = fields;
            return chain;
          },
          eq: (col, val) => {
            queryState.filters.push({ col, val });
            return chain;
          },
          limit: (val) => {
            queryState.limitVal = val;
            queries.push(queryState);

            if (table === 'users') {
              const eqId = queryState.filters.find((f) => f.col === 'id')?.val;
              if (eqId === ADMIN_ACTOR_UUID) {
                return Promise.resolve({
                  data: [{ id: ADMIN_ACTOR_UUID, role: 'admin' }],
                  error: null,
                });
              }
              if (targetThrows) throw new Error('Target query throw');
              if (opts.targetUserOverride !== undefined) {
                return typeof opts.targetUserOverride === 'function' ? opts.targetUserOverride() : opts.targetUserOverride;
              }
              return Promise.resolve({
                data: targetUserRows,
                error: targetUserError,
              });
            }

            if (table === 'portfolio_publication_consents') {
              if (consentThrows) throw new Error('Consent query throw');
              if (opts.consentOverride !== undefined) {
                return typeof opts.consentOverride === 'function' ? opts.consentOverride() : opts.consentOverride;
              }
              return Promise.resolve({
                data: consentRows,
                error: consentsError,
              });
            }

            return Promise.resolve({ data: [], error: null });
          },
        };
        return chain;
      },
    };

    const serverDal = loadModule('src/lib/portfolio-moderation.server.ts', (dep) => {
      if (dep === 'server-only') return {};
      if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
      if (dep === './portfolio-moderation') return moderationMod;
      throw new Error(`Unexpected dep in server DAL: ${dep}`);
    });

    return { serverDal, queries };
  }

  test('2.1 Query projections on users: selects id, username, portfolio_status and limit(2)', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal, queries } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');

    const userQuery = queries.find((q) => q.table === 'users' && q.filters.some((f) => f.val === TARGET_STUDENT_UUID));
    assert.ok(userQuery);
    assert.equal(userQuery.selected, 'id, username, portfolio_status');
    assert.equal(userQuery.limitVal, 2);
  });

  test('2.2 Target missing (0 rows returned) yields not_found', async () => {
    const { serverDal } = createHarness([], []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'not_found' });
  });

  test('2.3 Target duplicate (2 rows returned) fails closed with unavailable', async () => {
    const targetRows = [
      { id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true },
      { id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true },
    ];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.4 Target user query error fails closed with unavailable', async () => {
    const { serverDal } = createHarness([], [], { targetUserError: { message: 'Read failed' } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.5 Target user query error + data anomaly fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, [], { targetUserError: { message: 'Anomaly' } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.6 Target user row ID mismatch fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_B_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.7 Moderation state true evaluates to "allowed"', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.moderationState, 'allowed');
  });

  test('2.8 Moderation state false evaluates to "suspended"', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: false }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.moderationState, 'suspended');
  });

  test('2.9 Moderation state null evaluates to "legacy_blocked" (distinct from false)', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: null }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.moderationState, 'legacy_blocked');
  });

  test('2.10 Malformed non-boolean non-null portfolio_status fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: 'allowed' }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.11 Missing portfolio_status key fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.12 Username null preserved as null (no link)', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: null, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.username, null);
  });

  test('2.13 Canonical valid username normalized', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: 'budi-santoso', portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.username, 'budi-santoso');
  });

  test('2.14 Non-canonical username (spaces/symbols) normalizes to null (no link)', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: 'budi santoso@!', portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.username, null);
  });

  test('2.15 Malformed username (non-string non-null) fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: 12345, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.16 Consents query projections: exact 5 fields with limit(2)', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal, queries } = createHarness(targetRows, []);
    await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);

    const consentQuery = queries.find((q) => q.table === 'portfolio_publication_consents');
    assert.ok(consentQuery);
    assert.equal(consentQuery.selected, 'user_id, owner_opt_in, consented_at, withdrawn_at, consent_version');
    assert.equal(consentQuery.limitVal, 2);
  });

  test('2.17 Missing consent row (0 rows) is legitimate opt-out (ownerOptIn: false)', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, false);
  });

  test('2.18 Active consent row evaluates to ownerOptIn: true', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const consentRows = [
      {
        user_id: TARGET_STUDENT_UUID,
        owner_opt_in: true,
        consented_at: VALID_CONSENTED_AT,
        withdrawn_at: null,
        consent_version: 'portfolio-public-v1',
      },
    ];
    const { serverDal } = createHarness(targetRows, consentRows);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, true);
  });

  test('2.19 Withdrawn consent row evaluates to ownerOptIn: false', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const consentRows = [
      {
        user_id: TARGET_STUDENT_UUID,
        owner_opt_in: false,
        consented_at: VALID_CONSENTED_AT,
        withdrawn_at: VALID_WITHDRAWN_AT,
        consent_version: 'portfolio-public-v1',
      },
    ];
    const { serverDal } = createHarness(targetRows, consentRows);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, false);
  });

  test('2.20 Duplicate consent rows (2 rows) fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const consentRows = [
      { user_id: TARGET_STUDENT_UUID, owner_opt_in: true, consented_at: VALID_CONSENTED_AT, withdrawn_at: null, consent_version: 'portfolio-public-v1' },
      { user_id: TARGET_STUDENT_UUID, owner_opt_in: true, consented_at: VALID_CONSENTED_AT, withdrawn_at: null, consent_version: 'portfolio-public-v1' },
    ];
    const { serverDal } = createHarness(targetRows, consentRows);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.21 Malformed consent row (invalid consent version) fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const consentRows = [
      {
        user_id: TARGET_STUDENT_UUID,
        owner_opt_in: true,
        consented_at: VALID_CONSENTED_AT,
        withdrawn_at: null,
        consent_version: 'unauthorized-v2',
      },
    ];
    const { serverDal } = createHarness(targetRows, consentRows);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.22 Consent query error fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, [], { consentsError: { message: 'Consent read error' } });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.23 Minimal DTO contains exact 5 attributes, zero raw contacts or timestamps', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, []);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');

    const expectedKeys = ['actorId', 'userId', 'username', 'moderationState', 'ownerOptIn'].sort();
    assert.deepEqual(Object.keys(res.data).sort(), expectedKeys);
    assert.equal(res.data.actorId, ADMIN_ACTOR_UUID);
    assert.equal(res.data.userId, TARGET_STUDENT_UUID);
  });

  test('2.24 Target user query thrown exception fails closed with unavailable', async () => {
    const { serverDal } = createHarness([], [], { targetThrows: true });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.25 Target consent query thrown exception fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, [], { consentThrows: true });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.26 Consent row with malformed calendar date fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const consentRows = [
      {
        user_id: TARGET_STUDENT_UUID,
        owner_opt_in: true,
        consented_at: 'not-a-valid-date',
        withdrawn_at: null,
        consent_version: 'portfolio-public-v1',
      },
    ];
    const { serverDal } = createHarness(targetRows, consentRows);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.27 Consent row with wrong user_id fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const consentRows = [
      {
        user_id: TARGET_B_STUDENT_UUID,
        owner_opt_in: true,
        consented_at: VALID_CONSENTED_AT,
        withdrawn_at: null,
        consent_version: 'portfolio-public-v1',
      },
    ];
    const { serverDal } = createHarness(targetRows, consentRows);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.28 Consent row never-consented with valid withdrawn_at evaluates to ownerOptIn: false', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const consentRows = [
      {
        user_id: TARGET_STUDENT_UUID,
        owner_opt_in: false,
        consented_at: null,
        withdrawn_at: VALID_WITHDRAWN_AT,
        consent_version: null,
      },
    ];
    const { serverDal } = createHarness(targetRows, consentRows);
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, false);
  });

  test('2.29 Target user query boundary override: missing error marker fails closed with unavailable', async () => {
    const { serverDal } = createHarness([], [], {
      targetUserOverride: { data: [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }] },
    });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.30 Target consent query boundary override: missing error marker fails closed with unavailable', async () => {
    const targetRows = [{ id: TARGET_STUDENT_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const { serverDal } = createHarness(targetRows, [], {
      consentOverride: { data: [] }, // missing 'error' key
    });
    const res = await serverDal.getAdminPortfolioTargetStatus(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.deepEqual(res, { state: 'unavailable' });
  });
});

// ====================================================================
// SUITE 3: Session RPC Mutation Execution & Receipt Handling
// ====================================================================
describe('SUITE 3: Session RPC Mutation Execution & Receipt Handling', () => {
  function createRpcHarness(rpcRes, opts = {}) {
    const rpcThrows = opts.rpcThrows || false;
    const rpcCalls = [];

    const mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: { id: ADMIN_ACTOR_UUID } },
          error: null,
        }),
      },
      from: (table) => ({
        select: () => ({
          eq: () => ({
            limit: () => Promise.resolve({ data: [{ id: ADMIN_ACTOR_UUID, role: 'admin' }], error: null }),
          }),
        }),
      }),
      rpc: async (fnName, params) => {
        rpcCalls.push({ fnName, params });
        if (rpcThrows) {
          throw new Error('Network failure during RPC');
        }
        return rpcRes;
      },
    };

    const serverDal = loadModule('src/lib/portfolio-moderation.server.ts', (dep) => {
      if (dep === 'server-only') return {};
      if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
      if (dep === './portfolio-moderation') return moderationMod;
      throw new Error(`Unexpected dep in server DAL: ${dep}`);
    });

    return { serverDal, rpcCalls };
  }

  test('3.1 Successful suspend RPC call with exact receipt returns success', async () => {
    const { serverDal, rpcCalls } = createRpcHarness({
      data: { user_id: TARGET_STUDENT_UUID, suspended: true, changed: true },
      error: null,
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, true);
    assert.deepEqual(res.receipt, {
      userId: TARGET_STUDENT_UUID,
      suspended: true,
      changed: true,
    });
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].fnName, 'set_portfolio_publication_suspension');
    assert.deepEqual(rpcCalls[0].params, { p_user_id: TARGET_STUDENT_UUID, p_suspended: true });
  });

  test('3.2 Successful resume RPC call with no-op (changed: false) returns success', async () => {
    const { serverDal, rpcCalls } = createRpcHarness({
      data: { user_id: TARGET_STUDENT_UUID, suspended: false, changed: false },
      error: null,
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, false, ADMIN_ACTOR_UUID);
    assert.equal(res.success, true);
    assert.deepEqual(res.receipt, {
      userId: TARGET_STUDENT_UUID,
      suspended: false,
      changed: false,
    });
    assert.deepEqual(rpcCalls[0].params, { p_user_id: TARGET_STUDENT_UUID, p_suspended: false });
  });

  test('3.3 RPC receipt target user_id mismatch returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness({
      data: { user_id: TARGET_B_STUDENT_UUID, suspended: true, changed: true },
      error: null,
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.4 RPC receipt suspended boolean mismatch returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness({
      data: { user_id: TARGET_STUDENT_UUID, suspended: false, changed: true },
      error: null,
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.5 RPC receipt non-boolean changed returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness({
      data: { user_id: TARGET_STUDENT_UUID, suspended: true, changed: 'yes' },
      error: null,
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.6 RPC receipt null returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness({
      data: null,
      error: null,
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.7 RPC error + valid data anomaly returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness({
      data: { user_id: TARGET_STUDENT_UUID, suspended: true, changed: true },
      error: { code: '42501', message: 'Unauthorized' },
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.8 RPC error empty object {} returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness({
      data: null,
      error: {},
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.9 RPC error missing message returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness({
      data: null,
      error: { code: '42501' },
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.10 RPC throw / transport exception returns UNCERTAIN', async () => {
    const { serverDal } = createRpcHarness(null, { rpcThrows: true });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.11 RPC error code P0002 returns NOT_FOUND', async () => {
    const { serverDal } = createRpcHarness({
      data: null,
      error: { code: 'P0002', message: 'Pengguna tidak ditemukan' },
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'NOT_FOUND');
  });

  test('3.12 RPC error code 42501 returns UNAUTHORIZED', async () => {
    const { serverDal } = createRpcHarness({
      data: null,
      error: { code: '42501', message: 'Akses ditolak: Hanya admin yang boleh mengatur penangguhan portofolio' },
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNAUTHORIZED');
  });

  test('3.13 RPC generic structured database error returns generic FAILED', async () => {
    const { serverDal } = createRpcHarness({
      data: null,
      error: { code: '40001', message: 'could not serialize access due to concurrent update' },
    });
    const res = await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'FAILED');
    // Does not echo raw PostgreSQL message
    assert.ok(!res.error.includes('could not serialize access'));
  });

  test('3.14 Zero automatic retry on RPC failure', async () => {
    const { serverDal, rpcCalls } = createRpcHarness({
      data: null,
      error: { code: '40001', message: 'Serialization failure' },
    });
    await serverDal.setAdminPortfolioSuspension(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(rpcCalls.length, 1); // exactly one attempt, no loop/retry
  });
});

// ====================================================================
// SUITE 4: Server Actions Bounded Wrappers
// ====================================================================
describe('SUITE 4: Server Actions Bounded Wrappers', () => {
  test('4.1 Server Actions delegate unchanged arguments to DAL', async () => {
    const delegated = [];

    const mockDal = {
      getAdminPortfolioTargetStatus: async (targetId, adminId) => {
        delegated.push({ type: 'read', targetId, adminId });
        return { state: 'success', data: { actorId: adminId, userId: targetId, username: VALID_USERNAME, moderationState: 'allowed', ownerOptIn: true } };
      },
      setAdminPortfolioSuspension: async (targetId, suspended, adminId) => {
        delegated.push({ type: 'write', targetId, suspended, adminId });
        return { success: true, receipt: { userId: targetId, suspended, changed: true } };
      },
    };

    const actionsModule = loadModule('src/app/(lms)/(dashboard)/admin/students/portfolio-actions.ts', (dep) => {
      if (dep === '@/lib/portfolio-moderation.server') return mockDal;
      if (dep === '@/lib/portfolio-moderation') return moderationMod;
      throw new Error(`Unexpected dep in actions: ${dep}`);
    });

    const readRes = await actionsModule.getAdminPortfolioTargetStatusAction(TARGET_STUDENT_UUID, ADMIN_ACTOR_UUID);
    assert.equal(readRes.state, 'success');
    assert.deepEqual(delegated[0], { type: 'read', targetId: TARGET_STUDENT_UUID, adminId: ADMIN_ACTOR_UUID });

    const writeRes = await actionsModule.setAdminPortfolioSuspensionAction(TARGET_STUDENT_UUID, true, ADMIN_ACTOR_UUID);
    assert.equal(writeRes.success, true);
    assert.deepEqual(delegated[1], { type: 'write', targetId: TARGET_STUDENT_UUID, suspended: true, adminId: ADMIN_ACTOR_UUID });
  });
});

// ====================================================================
// SUITE 5: PortfolioModerationDialog Client Component Lifecycle & Concurrency
// ====================================================================
describe('SUITE 5: PortfolioModerationDialog Client Component Lifecycle & Concurrency', () => {
  function createComponentHarness(opts = {}) {
    let stateIdx = 0;
    const stateValues = [];
    const stateSetters = [];

    let refIdx = 0;
    const refValues = [];

    let effectFns = [];
    let effectDeps = [];
    let prevEffectDeps = [];
    let currentCleanups = [];

    let callbackIdx = 0;
    const memoizedCallbacks = [];
    const prevCallbackDeps = [];

    let unsubscribed = false;
    let authCallback = null;
    let getUserCallCount = 0;

    const actionCalls = {
      statusCalls: [],
      suspensionCalls: [],
    };

    const h = {
      isUnmounted: false,
      stateSetterCallsAfterUnmount: 0,
      getState: (idx) => stateValues[idx],
      triggerAuthChange: (event, session) => {
        if (authCallback) authCallback(event, session);
      },
      actionCalls,
    };

    const hooks = {
      useState(initial) {
        const i = stateIdx++;
        if (!(i in stateValues)) {
          stateValues[i] = typeof initial === 'function' ? initial() : initial;
        }
        if (!stateSetters[i]) {
          stateSetters[i] = (val) => {
            if (h.isUnmounted) {
              h.stateSetterCallsAfterUnmount++;
            }
            const nextVal = typeof val === 'function' ? val(stateValues[i]) : val;
            stateValues[i] = nextVal;
          };
        }
        return [stateValues[i], stateSetters[i]];
      },
      useRef(initial) {
        const i = refIdx++;
        if (!(i in refValues)) {
          refValues[i] = { current: initial };
        }
        return refValues[i];
      },
      useEffect(fn, deps) {
        effectFns.push(fn);
        effectDeps.push(deps);
      },
      useCallback(fn, deps) {
        const i = callbackIdx++;
        const prev = prevCallbackDeps[i];
        const changed = !prev || !deps || deps.length !== prev.length || deps.some((d, idx) => d !== prev[idx]);
        if (changed) {
          memoizedCallbacks[i] = fn;
          prevCallbackDeps[i] = deps;
        }
        return memoizedCallbacks[i];
      },
    };

    const mockSupabase = {
      auth: {
        getUser: async () => {
          getUserCallCount++;
          if (getUserCallCount > 1 && opts.getUserMutationDeferred) {
            await opts.getUserMutationDeferred.promise;
          } else if (opts.getUserDeferred) {
            await opts.getUserDeferred.promise;
          }
          if (opts.getUserQueue && opts.getUserQueue.length > 0) {
            const item = opts.getUserQueue.shift();
            return {
              data: { user: item.user !== undefined ? item.user : { id: ADMIN_ACTOR_UUID } },
              error: item.error !== undefined ? item.error : null,
            };
          }
          return {
            data: { user: opts.authUser !== undefined ? opts.authUser : { id: ADMIN_ACTOR_UUID } },
            error: opts.authError !== undefined ? opts.authError : null,
          };
        },
        onAuthStateChange: (cb) => {
          authCallback = cb;
          return {
            data: {
              subscription: {
                unsubscribe: () => {
                  unsubscribed = true;
                },
              },
            },
          };
        },
      },
    };

    const mockActions = {
      getAdminPortfolioTargetStatusAction: async (targetId, adminId) => {
        actionCalls.statusCalls.push({ targetId, adminId });
        if (opts.statusDeferredQueue && opts.statusDeferredQueue.length > 0) {
          const d = opts.statusDeferredQueue.shift();
          if (d) {
            if (d.rejected) throw d.error;
            if (d.promise) return d.promise;
            return d;
          }
        }
        if (opts.statusDeferred) return opts.statusDeferred.promise;
        if (opts.statusThrows) throw new Error('Status action threw');
        return (
          opts.statusResult || {
            state: 'success',
            data: {
              actorId: adminId || ADMIN_ACTOR_UUID,
              userId: targetId || TARGET_STUDENT_UUID,
              username: VALID_USERNAME,
              moderationState: opts.initialModerationState || 'allowed',
              ownerOptIn: opts.initialOwnerOptIn !== undefined ? opts.initialOwnerOptIn : true,
            },
          }
        );
      },
      setAdminPortfolioSuspensionAction: async (targetId, suspended, adminId) => {
        actionCalls.suspensionCalls.push({ targetId, suspended, adminId });
        if (opts.suspensionDeferred) return opts.suspensionDeferred.promise;
        if (opts.suspensionThrows) throw new Error('Suspension action threw');
        return (
          opts.suspensionResult || {
            success: true,
            receipt: { userId: targetId, suspended, changed: true },
          }
        );
      },
    };

    const jsx = (type, props) => ({ type, props: props || {} });

    const render = (props = {}) => {
      stateIdx = 0;
      refIdx = 0;
      callbackIdx = 0;
      effectFns = [];
      effectDeps = [];

      const tree = componentModule.PortfolioModerationDialog(props);

      // Evaluate effects based on deps accurately
      for (let i = 0; i < effectFns.length; i++) {
        const fn = effectFns[i];
        const deps = effectDeps[i];
        const prev = prevEffectDeps[i];
        const hasChanged = !prev || !deps || deps.length !== prev.length || deps.some((d, idx) => d !== prev[idx]);
        if (hasChanged) {
          if (typeof currentCleanups[i] === 'function') {
            currentCleanups[i]();
          }
          currentCleanups[i] = fn();
          prevEffectDeps[i] = deps;
        }
      }
      return tree;
    };

    const componentModule = loadModule('src/components/admin/PortfolioModerationDialog.tsx', (dep) => {
      if (dep === 'react') return hooks;
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === 'next/link') return { default: 'a' };
      if (dep === '@/utils/supabase/client') return { createClient: () => mockSupabase };
      if (dep === '@/components/ui/button') return { Button: 'button' };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (dep === '@/app/(lms)/(dashboard)/admin/students/portfolio-actions') return mockActions;
      if (dep === '@/lib/portfolio-moderation') return moderationMod;
      throw new Error(`Unexpected dep in dialog: ${dep}`);
    });

    const mount = (props = {}) => {
      let tree = render(props);
      return {
        tree,
        cleanup: () => {
          h.isUnmounted = true;
          for (const c of currentCleanups) {
            if (typeof c === 'function') c();
          }
          currentCleanups = [];
        },
      };
    };

    return { mount, render, h, stateValues, stateSetters, hooks, getCallCount: () => getUserCallCount };
  }

  function findButtons(node, list = []) {
    if (!node || typeof node !== 'object') return list;
    if (node.props?.onClick) list.push(node);
    if (Array.isArray(node.props?.children)) {
      for (const c of node.props.children) findButtons(c, list);
    } else if (node.props?.children) {
      findButtons(node.props.children, list);
    }
    return list;
  }

  test('5.1 Dialog closed returns null', () => {
    const { mount } = createComponentHarness();
    const { tree } = mount({ isOpen: false, student: null, onClose: () => {} });
    assert.equal(tree, null);
  });

  test('5.2 Initial state is pending first before mount fetch resolves', () => {
    const statusDeferred = deferred();
    const { mount, h } = createComponentHarness({ statusDeferred });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    mount({ isOpen: true, student, onClose: () => {} });

    assert.equal(h.getState(0), 'pending'); // status
    assert.equal(h.getState(1), null);      // data
  });

  test('5.3 Mount fetch transitions to loaded with moderationState and ownerOptIn', async () => {
    const { mount, h } = createComponentHarness({
      initialModerationState: 'allowed',
      initialOwnerOptIn: true,
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');
    const data = h.getState(1);
    assert.ok(data);
    assert.equal(data.moderationState, 'allowed');
    assert.equal(data.ownerOptIn, true);
    assert.equal(data.userId, TARGET_STUDENT_UUID);
  });

  test('5.4 Double-click suppression: concurrent second mutation click is blocked by lock', async () => {
    const suspensionDeferred = deferred();
    const { mount, h, render } = createComponentHarness({
      suspensionDeferred,
      initialModerationState: 'allowed',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const suspendBtn = buttons.find((b) => b.props.children && String(b.props.children).includes('Tangguhkan Portofolio') || b.props.children?.some?.(c => String(c).includes('Tangguhkan Portofolio')));
    assert.ok(suspendBtn, 'Suspend button must exist');

    // First click: starts in-flight mutation
    const p1 = suspendBtn.props.onClick();

    // Second click: immediately during active submission
    const p2 = suspendBtn.props.onClick();

    // Allow microtasks for preflight getUser to finish and reach action
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));

    // Exactly one call dispatched to setAdminPortfolioSuspensionAction
    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Resolve in-flight mutation
    suspensionDeferred.resolve({
      success: true,
      receipt: { userId: TARGET_STUDENT_UUID, suspended: true, changed: true },
    });
    await p1;
    await new Promise((r) => setTimeout(r, 10));

    cleanup();
  });

  test('5.5 Target change clears stale DTO, cancels previous reads, and resets status to pending', async () => {
    const defA = deferred();
    const defB = deferred();
    const { mount, h, render } = createComponentHarness({
      statusDeferredQueue: [defA, defB],
    });

    const studentA = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Student A' };
    mount({ isOpen: true, student: studentA, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 5));

    assert.equal(h.getState(0), 'pending');

    // Switch to target B
    const studentB = { id: 'enrollment-2', userId: TARGET_B_STUDENT_UUID, name: 'Student B' };
    mount({ isOpen: true, student: studentB, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 5));

    assert.equal(h.getState(0), 'pending');
    assert.equal(h.getState(1), null);

    // Now defA resolves late:
    defA.resolve({
      state: 'success',
      data: { actorId: ADMIN_ACTOR_UUID, userId: TARGET_STUDENT_UUID, username: 'student-a', moderationState: 'allowed', ownerOptIn: true },
    });
    await new Promise((r) => setTimeout(r, 10));

    // Stale data A must NOT be set on target B!
    assert.equal(h.getState(1), null);

    // Now defB resolves:
    defB.resolve({
      state: 'success',
      data: { actorId: ADMIN_ACTOR_UUID, userId: TARGET_B_STUDENT_UUID, username: 'student-b', moderationState: 'suspended', ownerOptIn: false },
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.getState(0), 'loaded');
    assert.equal(h.getState(1).userId, TARGET_B_STUDENT_UUID);
  });

  test('5.6 Admin account switch during dialog invalidates data and write lock', async () => {
    const { mount, h } = createComponentHarness();
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Student A' };
    mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    // Admin switches to ADMIN_B_UUID
    h.triggerAuthChange('SIGNED_IN', { user: { id: ADMIN_B_UUID } });

    // Stale data synchronously cleared, status set to pending
    assert.equal(h.getState(1), null);
    assert.equal(h.getState(0), 'pending');
  });

  test('5.7 Admin logout invalidates data and transitions status to unauthenticated', async () => {
    const { mount, h } = createComponentHarness();
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Student A' };
    mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    h.triggerAuthChange('SIGNED_OUT', null);
    assert.equal(h.getState(0), 'unauthenticated');
    assert.equal(h.getState(1), null);
  });

  test('5.8 TOKEN_REFRESHED clears stale loaded data and renders recovery control (Segarkan)', async () => {
    const { mount, h, render } = createComponentHarness();
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Student A' };
    mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    h.triggerAuthChange('TOKEN_REFRESHED', { user: { id: ADMIN_ACTOR_UUID } });
    assert.equal(h.getState(0), 'pending');
    assert.equal(h.getState(1), null);

    // Verify recovery button "Segarkan" is rendered during pending
    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const refreshBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Segarkan') || b.props.children?.some?.(c => String(c).includes('Segarkan'))));
    assert.ok(refreshBtn, 'Recovery button Segarkan must be available on pending');

    // Clicking Segarkan re-fetches status
    await refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');
    assert.ok(h.getState(1));
  });

  test('5.9 UNCERTAIN result sets isUncertain: true and status unavailable', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
      suspensionResult: {
        success: false,
        error: 'Terjadi anomali pada sistem',
        code: 'UNCERTAIN',
      },
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Student A' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const suspendBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Tangguhkan') || b.props.children?.some?.(c => String(c).includes('Tangguhkan'))));
    assert.ok(suspendBtn);

    await suspendBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // After UNCERTAIN: isUncertain is true, data is cleared, status unavailable
    assert.equal(h.getState(4), true); // isUncertain (index 4)
    assert.equal(h.getState(1), null); // data cleared
    assert.equal(h.getState(0), 'unavailable');
    cleanup();
  });

  test('5.10 Explicit Suspend button click dispatches pSuspended: true with target and admin IDs', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const suspendBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Tangguhkan') || b.props.children?.some?.(c => String(c).includes('Tangguhkan'))));
    assert.ok(suspendBtn);

    await suspendBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.actionCalls.suspensionCalls.length, 1);
    assert.deepEqual(h.actionCalls.suspensionCalls[0], {
      targetId: TARGET_STUDENT_UUID,
      suspended: true,
      adminId: ADMIN_ACTOR_UUID,
    });
    cleanup();
  });

  test('5.11 Explicit Resume button click dispatches pSuspended: false with target and admin IDs', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'suspended',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const resumeBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Izinkan Kembali') || b.props.children?.some?.(c => String(c).includes('Izinkan Kembali'))));
    assert.ok(resumeBtn);

    await resumeBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.actionCalls.suspensionCalls.length, 1);
    assert.deepEqual(h.actionCalls.suspensionCalls[0], {
      targetId: TARGET_STUDENT_UUID,
      suspended: false,
      adminId: ADMIN_ACTOR_UUID,
    });
    cleanup();
  });

  test('5.12 Explicit Allow button for legacy_blocked dispatches pSuspended: false directly', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'legacy_blocked',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const allowBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Izinkan Portofolio') || b.props.children?.some?.(c => String(c).includes('Izinkan Portofolio'))));
    assert.ok(allowBtn, 'Explicit allow button for legacy_blocked must exist');

    await allowBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.actionCalls.suspensionCalls.length, 1);
    assert.deepEqual(h.actionCalls.suspensionCalls[0], {
      targetId: TARGET_STUDENT_UUID,
      suspended: false,
      adminId: ADMIN_ACTOR_UUID,
    });
    cleanup();
  });

  test('5.13 Explicit Suspend button for legacy_blocked dispatches pSuspended: true', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'legacy_blocked',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const suspendBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Tangguhkan') || b.props.children?.some?.(c => String(c).includes('Tangguhkan'))));
    assert.ok(suspendBtn, 'Suspend button for legacy_blocked must exist');

    await suspendBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.actionCalls.suspensionCalls.length, 1);
    assert.deepEqual(h.actionCalls.suspensionCalls[0], {
      targetId: TARGET_STUDENT_UUID,
      suspended: true,
      adminId: ADMIN_ACTOR_UUID,
    });
    cleanup();
  });

  test('5.14 Manual refresh button re-reads target status', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.actionCalls.statusCalls.length, 1);

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const refreshBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Segarkan') || b.props.children?.some?.(c => String(c).includes('Segarkan'))));
    assert.ok(refreshBtn);

    await refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.actionCalls.statusCalls.length, 2);
    cleanup();
  });

  test('5.15 Same target reopen clears action message and re-fetches fresh status', async () => {
    const { mount, h } = createComponentHarness({
      initialModerationState: 'allowed',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };

    // Open
    mount({ isOpen: true, student, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');
    assert.equal(h.actionCalls.statusCalls.length, 1);

    // Close
    mount({ isOpen: false, student: null, onClose: () => {} });
    assert.equal(h.getState(1), null);

    // Reopen same target
    mount({ isOpen: true, student, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');
    assert.equal(h.actionCalls.statusCalls.length, 2);
  });

  test('5.16 Silent admin account switch during preflight aborts mutation before action call and clears data', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
      getUserQueue: [
        { user: { id: ADMIN_ACTOR_UUID } }, // initial mount read
        { user: { id: ADMIN_B_UUID } },     // preflight in mutation detects switch!
      ],
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const suspendBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Tangguhkan') || b.props.children?.some?.(c => String(c).includes('Tangguhkan'))));
    assert.ok(suspendBtn);

    await suspendBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Mutation action must NOT have been called because admin switched in preflight
    assert.equal(h.actionCalls.suspensionCalls.length, 0);
    // Old data cleared immediately
    assert.equal(h.getState(1), null);
    cleanup();
  });

  test('5.17 Delayed read rejection sets unavailable cleanly without crashing', async () => {
    const defA = deferred();
    const { mount, h } = createComponentHarness({
      statusDeferredQueue: [defA],
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    assert.equal(h.getState(0), 'pending');

    defA.reject(new Error('Network drop'));
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.getState(0), 'unavailable');
    assert.equal(h.getState(1), null);
    cleanup();
  });

  test('5.18 UNCERTAIN mutation disables further mutations until explicit successful refresh', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
      suspensionResult: {
        success: false,
        error: 'Terjadi kegagalan jaringan',
        code: 'UNCERTAIN',
      },
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const { cleanup } = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree1 = render({ isOpen: true, student, onClose: () => {} });
    const buttons1 = findButtons(tree1);
    const suspendBtn1 = buttons1.find((b) => b.props.children && (String(b.props.children).includes('Tangguhkan') || b.props.children?.some?.(c => String(c).includes('Tangguhkan'))));

    await suspendBtn1.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // UNCERTAIN state active:
    assert.equal(h.getState(4), true); // isUncertain
    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Now clicking saved suspend button again is blocked by synchronous ref (0 extra calls):
    await suspendBtn1.props.onClick();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.actionCalls.suspensionCalls.length, 1, 'No second write should be dispatched while UNCERTAIN');

    // Refresh recovers status:
    const tree2 = render({ isOpen: true, student, onClose: () => {} });
    const buttons2 = findButtons(tree2);
    const refreshBtn = buttons2.find((b) => b.props.children && (String(b.props.children).includes('Segarkan') || b.props.children?.some?.(c => String(c).includes('Segarkan'))));
    assert.ok(refreshBtn);

    await refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.getState(4), false); // isUncertain cleared
    assert.equal(h.getState(0), 'loaded');
    cleanup();
  });

  test('5.19 Unmount during mutation preflight drops mutation before wire dispatch', async () => {
    const waitPreflight = deferred();
    const { mount, h, render, getCallCount } = createComponentHarness({
      initialModerationState: 'allowed',
      getUserMutationDeferred: waitPreflight,
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const mounted = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');
    assert.equal(getCallCount(), 1);

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const buttons = findButtons(tree);
    const suspendBtn = buttons.find((b) => b.props.children && (String(b.props.children).includes('Tangguhkan') || b.props.children?.some?.(c => String(c).includes('Tangguhkan'))));
    assert.ok(suspendBtn);

    // Click: preflight getUser is now waiting on waitPreflight
    const op = suspendBtn.props.onClick();
    await Promise.resolve();

    // Verify preflight was reached
    assert.equal(getCallCount(), 2);
    assert.equal(h.actionCalls.suspensionCalls.length, 0);

    // Unmount before preflight resolves
    mounted.cleanup();
    assert.equal(h.isUnmounted, true);

    // Now resolve preflight
    waitPreflight.resolve();
    await op;
    await Promise.resolve();

    // Zero server action calls dispatched because unmounted!
    assert.equal(h.actionCalls.suspensionCalls.length, 0);
    // Zero state setters called after unmount
    assert.equal(h.stateSetterCallsAfterUnmount, 0);
  });

  test('5.20 Reopen target A after target B does not get corrupted by late reject from old A write', async () => {
    const wait = deferred();
    const { mount, h, render } = createComponentHarness({
      suspensionDeferred: wait,
      initialModerationState: 'allowed',
    });
    const studentA = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'A' };
    const studentB = { id: 'enrollment-2', userId: TARGET_B_STUDENT_UUID, name: 'B' };

    mount({ isOpen: true, student: studentA, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const treeA = render({ isOpen: true, student: studentA, onClose: () => {} });
    const suspendBtn = findButtons(treeA).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(suspendBtn);

    const opA = suspendBtn.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Switch to B, then back to A
    render({ isOpen: true, student: studentB, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    render({ isOpen: true, student: studentA, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    // Now old A write rejects with network error
    wait.reject(new Error('old A write network error'));
    await opA;
    await new Promise((r) => setTimeout(r, 10));

    // Reopened A remains loaded with A data, not corrupted by old A reject
    assert.equal(h.getState(0), 'loaded');
    assert.ok(h.getState(1));
    assert.equal(h.getState(4), false); // isUncertain remains false
  });

  test('5.21 Reopen target A after target B does not get corrupted by late resolve from old A write', async () => {
    const wait = deferred();
    const { mount, h, render } = createComponentHarness({
      suspensionDeferred: wait,
      initialModerationState: 'allowed',
    });
    const studentA = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'A' };
    const studentB = { id: 'enrollment-2', userId: TARGET_B_STUDENT_UUID, name: 'B' };

    mount({ isOpen: true, student: studentA, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const treeA = render({ isOpen: true, student: studentA, onClose: () => {} });
    const suspendBtn = findButtons(treeA).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(suspendBtn);

    const opA = suspendBtn.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Switch to B, then back to A
    render({ isOpen: true, student: studentB, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    render({ isOpen: true, student: studentA, onClose: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    // Now old A write resolves
    wait.resolve({ success: true, receipt: { userId: TARGET_STUDENT_UUID, suspended: true, changed: true } });
    await opA;
    await new Promise((r) => setTimeout(r, 10));

    // Reopened A remains loaded with clean data and zero stale notice from old A
    assert.equal(h.getState(0), 'loaded');
    assert.ok(h.getState(1));
  });

  test('5.22 Unmount while mutation is on the wire suppresses notices and post-write refresh', async () => {
    const waitWire = deferred();
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
      suspensionDeferred: waitWire,
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const mounted = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const suspendBtn = findButtons(tree).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(suspendBtn);

    const op = suspendBtn.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));

    // Mutation reached action
    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Unmount while wire mutation is in flight
    mounted.cleanup();
    assert.equal(h.isUnmounted, true);

    // Resolve wire mutation
    waitWire.resolve({ success: true, receipt: { userId: TARGET_STUDENT_UUID, suspended: true, changed: true } });
    await op;
    await Promise.resolve();

    // Zero post-write refresh calls made after unmount
    assert.equal(h.actionCalls.statusCalls.length, 1);
    // Zero state setters called after unmount
    assert.equal(h.stateSetterCallsAfterUnmount, 0);
  });

  test('5.23 Unmount while mutation on wire rejects suppresses error state setters', async () => {
    const waitWire = deferred();
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
      suspensionDeferred: waitWire,
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    const mounted = mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const suspendBtn = findButtons(tree).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(suspendBtn);

    const op = suspendBtn.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));

    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Unmount
    mounted.cleanup();
    assert.equal(h.isUnmounted, true);

    // Reject wire mutation
    waitWire.reject(new Error('Network drop on wire'));
    await op;
    await Promise.resolve();

    // Zero state setters called after unmount
    assert.equal(h.stateSetterCallsAfterUnmount, 0);
  });

  test('5.24 TOKEN_WIRE_DUPLICATE: same-account token refresh preserves wire lock and blocks duplicate mutation', async () => {
    const waitWire = deferred();
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
      suspensionDeferred: waitWire,
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const suspendBtn = findButtons(tree).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(suspendBtn);

    // Start wire write 1
    const op1 = suspendBtn.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Token refresh event arrives for same admin
    h.triggerAuthChange('TOKEN_REFRESHED', { user: { id: ADMIN_ACTOR_UUID } });

    // Explicit refresh recovers loaded status
    const treePending = render({ isOpen: true, student, onClose: () => {} });
    const refreshBtn = findButtons(treePending).find((b) => b.props.children && String(b.props.children).includes('Segarkan'));
    assert.ok(refreshBtn);
    await refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Try clicking suspend again while wire write 1 is still in flight
    const treeRefreshed = render({ isOpen: true, student, onClose: () => {} });
    const suspendBtn2 = findButtons(treeRefreshed).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(suspendBtn2);

    const op2 = suspendBtn2.props.onClick();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 5));

    // Exactly 1 call: second write was blocked because write 1 is still on wire!
    assert.equal(h.actionCalls.suspensionCalls.length, 1);

    // Now resolve write 1
    waitWire.resolve({ success: true, receipt: { userId: TARGET_STUDENT_UUID, suspended: true, changed: true } });
    await Promise.all([op1, op2]);
    await new Promise((r) => setTimeout(r, 10));
  });

  test('5.25 TOKEN_INVALIDATED_HANDLER: saved handler called after token refresh clears DTO is rejected', async () => {
    const { mount, h, render } = createComponentHarness({
      initialModerationState: 'allowed',
    });
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const savedBtn = findButtons(tree).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(savedBtn);

    // Token refresh clears DTO
    h.triggerAuthChange('TOKEN_REFRESHED', { user: { id: ADMIN_ACTOR_UUID } });
    assert.equal(h.getState(1), null);

    // Call saved button handler before refreshing
    await savedBtn.props.onClick();
    await Promise.resolve();
    await Promise.resolve();

    // 0 calls dispatched because DTO was invalidated!
    assert.equal(h.actionCalls.suspensionCalls.length, 0);
  });

  test('5.26 FAILED_READ_INVALIDATED_HANDLER: saved handler called after failed read is rejected', async () => {
    const opts = { initialModerationState: 'allowed' };
    const { mount, h, render } = createComponentHarness(opts);
    const student = { id: ENROLLMENT_ROW_ID, userId: TARGET_STUDENT_UUID, name: 'Budi Santoso' };
    mount({ isOpen: true, student, onClose: () => {} });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(0), 'loaded');

    const tree = render({ isOpen: true, student, onClose: () => {} });
    const savedBtn = findButtons(tree).find((b) => b.props.children && String(b.props.children).includes('Tangguhkan'));
    assert.ok(savedBtn);

    // Read fails on refresh
    opts.statusThrows = true;
    const refreshBtn = findButtons(tree).find((b) => b.props.children && String(b.props.children).includes('Segarkan'));
    assert.ok(refreshBtn);
    await refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.getState(1), null);
    assert.equal(h.getState(0), 'unavailable');

    // Call saved button handler: rejected!
    await savedBtn.props.onClick();
    await Promise.resolve();
    await Promise.resolve();

    assert.equal(h.actionCalls.suspensionCalls.length, 0);
    assert.equal(h.getState(0), 'unavailable');
  });
});

// ====================================================================
// SUITE 6: Parent AdminStudentsPage Integration & Enrollment vs User Mapping
// ====================================================================
describe('SUITE 6: Parent AdminStudentsPage Integration & Enrollment vs User Mapping', () => {
  function createPageHarness(enrollmentsData = []) {
    let stateIdx = 0;
    const stateValues = [];
    const stateSetters = [];
    const effectFns = [];
    let alertCalledWith = null;

    global.alert = (msg) => {
      alertCalledWith = msg;
    };

    const hooks = {
      useState(initial) {
        const i = stateIdx++;
        if (!(i in stateValues)) {
          stateValues[i] = typeof initial === 'function' ? initial() : initial;
        }
        if (!stateSetters[i]) {
          stateSetters[i] = (val) => {
            stateValues[i] = typeof val === 'function' ? val(stateValues[i]) : val;
          };
        }
        return [stateValues[i], stateSetters[i]];
      },
      useEffect(fn, _deps) {
        effectFns.push(fn);
      },
      useMemo(fn, _deps) {
        return fn();
      },
      useCallback(fn, _deps) {
        return fn;
      },
      useRef(initial) {
        return { current: initial };
      },
    };

    const mockSupabase = {
      from: (table) => {
        if (table === 'enrollments') {
          return {
            select: () => ({
              order: () => Promise.resolve({ data: enrollmentsData, error: null }),
            }),
            update: () => ({
              eq: () => Promise.resolve({ error: null }),
            }),
          };
        }
        if (table === 'batches') {
          return {
            select: () => ({
              order: () => Promise.resolve({ data: [{ id: 'b1', name: 'Batch 17' }], error: null }),
            }),
          };
        }
        return {
          select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }),
        };
      },
    };

    let renderedDialogProps = null;
    let renderedSlideoverProps = null;

    const mockDialog = (props) => {
      renderedDialogProps = props;
      return { type: 'dialog', props };
    };

    const mockSlideover = (props) => {
      renderedSlideoverProps = props;
      return { type: 'slideover', props };
    };

    const jsx = (type, props) => {
      if (typeof type === 'function') {
        return type(props || {});
      }
      return { type, props: props || {} };
    };

    const pageModule = loadModule('src/app/(lms)/(dashboard)/admin/students/page.tsx', (dep) => {
      if (dep === 'react') return hooks;
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === 'next/link') return { default: 'a' };
      if (dep === '@/utils/supabase/client') return { createClient: () => mockSupabase };
      if (dep === '@/components/ui/button') return { Button: 'button' };
      if (dep === '@/components/ui/input') return { Input: 'input' };
      if (dep === '@/components/ui/pagination') return { Pagination: 'div' };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (dep === '@/components/admin/AddStudentSlideover') return { AddStudentSlideover: 'div' };
      if (dep === '@/components/admin/StudentDetailSlideover') return { StudentDetailSlideover: mockSlideover };
      if (dep === '@/components/admin/PortfolioModerationDialog') return { PortfolioModerationDialog: mockDialog };
      if (dep === './actions') return { resendActivationEmail: async () => ({ success: true }) };
      if (dep === '@/lib/portfolio-moderation') return moderationMod;
      throw new Error(`Unexpected dep in page: ${dep}`);
    });

    const renderPage = () => {
      stateIdx = 0;
      return pageModule.default({});
    };

    const mount = async () => {
      let tree = renderPage();
      for (const eff of effectFns) {
        eff();
      }
      await new Promise((r) => setTimeout(r, 10));
      tree = renderPage();
      return { tree, renderPage };
    };

    return {
      mount,
      pageModule,
      renderPage,
      getAlert: () => alertCalledWith,
      getDialogProps: () => renderedDialogProps,
      getSlideoverProps: () => renderedSlideoverProps,
    };
  }

  test('6.1 Transpile AdminStudentsPage with TS compiler: 0 diagnostic errors', () => {
    const absPath = path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/students/page.tsx');
    const sourceCode = fs.readFileSync(absPath, 'utf8');
    const result = ts.transpileModule(sourceCode, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
      reportDiagnostics: true,
    });
    const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error);
    assert.equal(errors.length, 0);
  });

  test('6.2 Production TSX execution: Student.id preserves enrollment ID, userId maps users.id, and direct table button sets moderation target', async () => {
    const rawEnrollments = [
      {
        id: ENROLLMENT_ROW_ID,
        status: 'aktif',
        created_at: '2026-08-01T00:00:00Z',
        users: {
          id: TARGET_STUDENT_UUID,
          full_name: 'Budi Santoso',
          email: 'budi@example.com',
          phone: '08123456789',
        },
        batches: { name: 'Batch 17' },
      },
    ];

    const { mount, getDialogProps, renderPage } = createPageHarness(rawEnrollments);
    const { tree } = await mount();

    // Verify dialog initially closed
    assert.equal(getDialogProps().isOpen, false);
    assert.equal(getDialogProps().student, null);

    // Find direct table portfolio button
    function findTablePortfolioButton(node) {
      if (!node || typeof node !== 'object') return null;
      if (node.props?.title === 'Kelola Portofolio Publik') return node;
      if (Array.isArray(node.props?.children)) {
        for (const c of node.props.children) {
          const found = findTablePortfolioButton(c);
          if (found) return found;
        }
      } else if (node.props?.children) {
        return findTablePortfolioButton(node.props.children);
      }
      return null;
    }

    const btn = findTablePortfolioButton(tree);
    assert.ok(btn, 'Direct table portfolio button must be rendered');

    // Click direct table button
    btn.props.onClick();
    renderPage();

    // Verify dialog opened with distinct enrollment id vs user UUID
    assert.equal(getDialogProps().isOpen, true);
    assert.ok(getDialogProps().student);
    assert.equal(getDialogProps().student.id, ENROLLMENT_ROW_ID);
    assert.equal(getDialogProps().student.userId, TARGET_STUDENT_UUID);
    assert.notEqual(getDialogProps().student.id, getDialogProps().student.userId);
  });

  test('6.3 Production TSX execution: StudentDetailSlideover onManagePortfolio resolves exact matching enrollment row to retrieve userId', async () => {
    const rawEnrollments = [
      {
        id: ENROLLMENT_ROW_ID,
        status: 'aktif',
        created_at: '2026-08-01T00:00:00Z',
        users: { id: TARGET_STUDENT_UUID, full_name: 'Budi Santoso', email: 'budi@example.com' },
        batches: { name: 'Batch 17' },
      },
      {
        id: 'enrollment-uuid-002',
        status: 'aktif',
        created_at: '2026-08-02T00:00:00Z',
        users: { id: TARGET_B_STUDENT_UUID, full_name: 'Siti Aminah', email: 'siti@example.com' },
        batches: { name: 'Batch 17' },
      },
    ];

    const { mount, getDialogProps, getSlideoverProps, renderPage } = createPageHarness(rawEnrollments);
    await mount();

    const slideover = getSlideoverProps();
    assert.ok(slideover);
    assert.ok(typeof slideover.onManagePortfolio === 'function');

    // Slideover callback receives object with enrollment id
    slideover.onManagePortfolio({ id: ENROLLMENT_ROW_ID, name: 'Budi Santoso' });
    renderPage();

    assert.equal(getDialogProps().isOpen, true);
    assert.ok(getDialogProps().student);
    assert.equal(getDialogProps().student.id, ENROLLMENT_ROW_ID);
    assert.equal(getDialogProps().student.userId, TARGET_STUDENT_UUID);
  });

  test('6.4 Production TSX execution: onManagePortfolio fails closed on missing enrollment id with alert and zero target', async () => {
    const rawEnrollments = [
      {
        id: ENROLLMENT_ROW_ID,
        status: 'aktif',
        created_at: '2026-08-01T00:00:00Z',
        users: { id: TARGET_STUDENT_UUID, full_name: 'Budi Santoso' },
        batches: { name: 'Batch 17' },
      },
    ];

    const { mount, getDialogProps, getSlideoverProps, getAlert, renderPage } = createPageHarness(rawEnrollments);
    await mount();

    getSlideoverProps().onManagePortfolio({ id: 'non-existent-enrollment-id' });
    renderPage();

    assert.equal(getDialogProps().isOpen, false);
    assert.equal(getDialogProps().student, null);
    assert.ok(getAlert() && getAlert().includes('tidak ditemukan'));
  });

  test('6.5 Production TSX execution: onManagePortfolio fails closed on ambiguous duplicate enrollment rows', async () => {
    const rawEnrollments = [
      {
        id: ENROLLMENT_ROW_ID,
        status: 'aktif',
        created_at: '2026-08-01T00:00:00Z',
        users: { id: TARGET_STUDENT_UUID, full_name: 'Budi 1' },
        batches: { name: 'Batch 17' },
      },
      {
        id: ENROLLMENT_ROW_ID, // duplicate enrollment ID
        status: 'aktif',
        created_at: '2026-08-01T00:00:00Z',
        users: { id: TARGET_B_STUDENT_UUID, full_name: 'Budi 2' },
        batches: { name: 'Batch 17' },
      },
    ];

    const { mount, getDialogProps, getSlideoverProps, getAlert, renderPage } = createPageHarness(rawEnrollments);
    await mount();

    getSlideoverProps().onManagePortfolio({ id: ENROLLMENT_ROW_ID });
    renderPage();

    assert.equal(getDialogProps().isOpen, false);
    assert.equal(getDialogProps().student, null);
    assert.ok(getAlert() && getAlert().includes('ambigu'));
  });

  test('6.6 Production TSX execution: onManagePortfolio fails closed on invalid user UUID', async () => {
    const rawEnrollments = [
      {
        id: ENROLLMENT_ROW_ID,
        status: 'aktif',
        created_at: '2026-08-01T00:00:00Z',
        users: { id: 'not-a-valid-uuid', full_name: 'Budi' },
        batches: { name: 'Batch 17' },
      },
    ];

    const { mount, getDialogProps, getSlideoverProps, getAlert, renderPage } = createPageHarness(rawEnrollments);
    await mount();

    getSlideoverProps().onManagePortfolio({ id: ENROLLMENT_ROW_ID });
    renderPage();

    assert.equal(getDialogProps().isOpen, false);
    assert.equal(getDialogProps().student, null);
    assert.ok(getAlert() && getAlert().includes('tidak valid'));
  });

  test('6.7 Old mock state and synthetic form completely removed from page source', () => {
    const absPath = path.resolve(__dirname, '..', 'src/app/(lms)/(dashboard)/admin/students/page.tsx');
    const sourceCode = fs.readFileSync(absPath, 'utf8');

    assert.ok(!sourceCode.includes('portfolioForm'));
    assert.ok(!sourceCode.includes('handleSavePortfolio'));
    assert.ok(!sourceCode.includes('portfolioStudent'));
    assert.ok(!sourceCode.includes('isSavingPortfolio'));
    assert.ok(sourceCode.includes('PortfolioModerationDialog'));
    assert.ok(sourceCode.includes('portfolioModerationTarget'));
  });
});
