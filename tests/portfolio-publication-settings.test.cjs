// Actual TS/TSX offline tests for Stage 4C-4C2B Owner Portfolio Publication Consent Settings.
// Covers:
// 1. DAL getMyPortfolioPublicationStatus & setMyPortfolioPublicationOptIn auth and identity isolation.
// 2. Query projections, filters, cardinality at users and consents boundaries; legitimate opt-out on missing consent row.
// 3. Self RPC mutation execution, admin suspension handling, malformed/uncertain receipt handling.
// 4. Server Actions bounded wrappers.
// 5. Shared client component PublicationConsentSettings lifecycle, rendering, disclosures, double-click suppression,
//    deferred promise account switch invalidation, logout, unmount safety, emergency withdrawal.
// 6. Marketing buyer route /pembeli/publikasi-portofolio Server Component, locale validation, login redirect, neutral shell,
//    Kelas Saya entry link outside empty orders, and LMS Profile page mock elimination / account save preservation.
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

const CALLER_UUID = '11111111-2222-4333-8444-555555555555';
const ACCOUNT_B_UUID = '99999999-8888-4777-8666-555555555555';
const VALID_USERNAME = 'akmal-kurniawan';
const VALID_CONSENTED_AT = '2026-08-01T10:00:00.000Z';
const VALID_WITHDRAWN_AT = '2026-08-02T12:00:00.000Z';

const pureCertMod = loadModule('src/lib/public-certificate.ts', () => ({}));
const purePortfolioMod = loadModule('src/lib/public-portfolio.ts', (dep) => {
  if (dep === './public-certificate') return pureCertMod;
  return {};
});
const pubModule = loadModule('src/lib/portfolio-publication.ts', (dep) => {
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
// SUITE 1: DAL Auth & Identity Isolation
// ====================================================================
describe('SUITE 1: DAL Auth & Identity Isolation', () => {
  function createDalHarness(opts = {}) {
    const authUser = opts.authUser !== undefined ? opts.authUser : { id: CALLER_UUID };
    const authError = 'authError' in opts ? opts.authError : null;
    const usersData = opts.usersData !== undefined ? opts.usersData : [{ id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const usersError = opts.usersError !== undefined ? opts.usersError : null;
    const consentsData = opts.consentsData !== undefined ? opts.consentsData : [];
    const consentsError = opts.consentsError !== undefined ? opts.consentsError : null;
    const rpcData = opts.rpcData !== undefined ? opts.rpcData : { user_id: CALLER_UUID, owner_opt_in: true, changed: true };
    const rpcError = opts.rpcError !== undefined ? opts.rpcError : null;
    const rpcThrows = opts.rpcThrows || false;

    const queries = [];
    const rpcCalls = [];

    const mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: authUser },
          error: authError,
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
          limit: async (num) => {
            queryState.limitVal = num;
            queries.push(queryState);
            if (table === 'users') {
              if (opts.usersThrows) throw new Error('users query thrown');
              return { data: usersData, error: usersError };
            }
            if (table === 'portfolio_publication_consents') {
              if (opts.consentsThrows) throw new Error('consents query thrown');
              return { data: consentsData, error: consentsError };
            }
            return { data: [], error: null };
          },
        };
        return chain;
      },
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        if (rpcThrows) throw new Error('RPC network failure');
        return { data: rpcData, error: rpcError };
      },
    };

    const dalModule = loadModule('src/lib/portfolio-publication.server.ts', (dep) => {
      if (dep === 'server-only') return {};
      if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
      if (dep === './portfolio-publication') return pubModule;
      throw new Error(`Unexpected dep in dalModule: ${dep}`);
    });

    return { dalModule, mockSupabase, queries, rpcCalls };
  }

  test('1.1 Unauthenticated session returns state: unauthenticated', async () => {
    const { dalModule } = createDalHarness({ authUser: null });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.2 Auth error + valid user data fails closed to state: unauthenticated', async () => {
    const { dalModule } = createDalHarness({
      authUser: { id: CALLER_UUID },
      authError: { message: 'token expired' },
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.3 Caller with non-UUID caller ID returns state: unauthenticated', async () => {
    const { dalModule } = createDalHarness({
      authUser: { id: 'admin-not-uuid' },
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.4 ExpectedUserId assertion mismatch returns state: unauthenticated', async () => {
    const { dalModule } = createDalHarness({
      authUser: { id: CALLER_UUID },
    });
    const res = await dalModule.getMyPortfolioPublicationStatus(ACCOUNT_B_UUID);
    assert.deepEqual(res, { state: 'unauthenticated' });
  });

  test('1.5 setMyPortfolioPublicationOptIn rejects non-boolean target with 0 RPC calls', async () => {
    const { dalModule, rpcCalls } = createDalHarness();
    const badTargets = ['true', 1, 0, null, undefined, {}, []];
    for (const bad of badTargets) {
      const res = await dalModule.setMyPortfolioPublicationOptIn(bad, CALLER_UUID);
      assert.equal(res.success, false);
      assert.equal(res.code, 'FAILED');
    }
    assert.equal(rpcCalls.length, 0);
  });

  test('1.6 setMyPortfolioPublicationOptIn rejects invalid expectedUserId with 0 RPC calls', async () => {
    const { dalModule, rpcCalls } = createDalHarness();
    const badIds = [123, null, undefined, '', 'not-uuid', true];
    for (const bad of badIds) {
      const res = await dalModule.setMyPortfolioPublicationOptIn(true, bad);
      assert.equal(res.success, false);
      assert.equal(res.code, 'ACCOUNT_MISMATCH');
    }
    assert.equal(rpcCalls.length, 0);
  });

  test('1.7 setMyPortfolioPublicationOptIn with unauthenticated caller returns UNAUTHENTICATED with 0 RPC calls', async () => {
    const { dalModule, rpcCalls } = createDalHarness({ authUser: null });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNAUTHENTICATED');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.8 setMyPortfolioPublicationOptIn cross-account assertion mismatch blocks write before RPC', async () => {
    const { dalModule, rpcCalls } = createDalHarness({ authUser: { id: CALLER_UUID } });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, ACCOUNT_B_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'ACCOUNT_MISMATCH');
    assert.equal(rpcCalls.length, 0);
  });

  test('1.9 Missing error marker on getUser fails closed to state: unauthenticated', async () => {
    const { dalModule } = createDalHarness({
      authUser: { id: CALLER_UUID },
      authError: undefined, // Missing / non-null error marker
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unauthenticated' });
  });
});

// ====================================================================
// SUITE 2: Query Projections, Filters & Cardinality
// ====================================================================
describe('SUITE 2: Query Projections, Filters & Cardinality', () => {
  function createDalHarness(opts = {}) {
    const authUser = { id: CALLER_UUID };
    const usersData = opts.usersData !== undefined ? opts.usersData : [{ id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: true }];
    const usersError = opts.usersError !== undefined ? opts.usersError : null;
    const consentsData = opts.consentsData !== undefined ? opts.consentsData : [];
    const consentsError = opts.consentsError !== undefined ? opts.consentsError : null;

    const queries = [];

    const mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: authUser },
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
          limit: async (num) => {
            queryState.limitVal = num;
            queries.push(queryState);
            if (table === 'users') {
              if (opts.usersThrows) throw new Error('users query thrown');
              return { data: usersData, error: usersError };
            }
            if (table === 'portfolio_publication_consents') {
              if (opts.consentsThrows) throw new Error('consents query thrown');
              return { data: consentsData, error: consentsError };
            }
            return { data: [], error: null };
          },
        };
        return chain;
      },
    };

    const dalModule = loadModule('src/lib/portfolio-publication.server.ts', (dep) => {
      if (dep === 'server-only') return {};
      if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
      if (dep === './portfolio-publication') return pubModule;
      throw new Error(`Unexpected dep in dalModule: ${dep}`);
    });

    return { dalModule, queries };
  }

  test('2.1 Users query asserts exact projection, caller filter, and limit 2', async () => {
    const { dalModule, queries } = createDalHarness();
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    const uq = queries.find((q) => q.table === 'users');
    assert.ok(uq);
    assert.equal(uq.selected, 'id, username, portfolio_status');
    assert.deepEqual(uq.filters, [{ col: 'id', val: CALLER_UUID }]);
    assert.equal(uq.limitVal, 2);
  });

  test('2.2 Consents query asserts exact projection, caller filter, and limit 2', async () => {
    const { dalModule, queries } = createDalHarness();
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    const cq = queries.find((q) => q.table === 'portfolio_publication_consents');
    assert.ok(cq);
    assert.equal(cq.selected, 'user_id, owner_opt_in, consented_at, withdrawn_at, consent_version');
    assert.deepEqual(cq.filters, [{ col: 'user_id', val: CALLER_UUID }]);
    assert.equal(cq.limitVal, 2);
  });

  test('2.3 Users boundary error + valid data fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({
      usersData: [{ id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: true }],
      usersError: { message: 'DB error' },
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.4 Users boundary thrown query fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({ usersThrows: true });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.5 Users boundary 0 rows (user not in users table) returns unavailable', async () => {
    const { dalModule } = createDalHarness({ usersData: [] });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.6 Users boundary 2 rows (duplicate user rows) fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({
      usersData: [
        { id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: true },
        { id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: true },
      ],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.7 Users boundary row id mismatch fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({
      usersData: [{ id: ACCOUNT_B_UUID, username: VALID_USERNAME, portfolio_status: true }],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.8 Users boundary moderation boolean true yields moderationAllowed: true', async () => {
    const { dalModule } = createDalHarness({
      usersData: [{ id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: true }],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    assert.equal(res.data.moderationAllowed, true);
  });

  test('2.9 Users boundary moderation boolean false yields moderationAllowed: false', async () => {
    const { dalModule } = createDalHarness({
      usersData: [{ id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: false }],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    assert.equal(res.data.moderationAllowed, false);
  });

  test('2.10 Users boundary moderation NULL yields moderationAllowed: false', async () => {
    const { dalModule } = createDalHarness({
      usersData: [{ id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: null }],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    assert.equal(res.data.moderationAllowed, false);
  });

  test('2.11 Users boundary moderation non-boolean non-null fails closed to unavailable', async () => {
    const badValues = ['true', 1, 0, {}, []];
    for (const bad of badValues) {
      const { dalModule } = createDalHarness({
        usersData: [{ id: CALLER_UUID, username: VALID_USERNAME, portfolio_status: bad }],
      });
      const res = await dalModule.getMyPortfolioPublicationStatus();
      assert.deepEqual(res, { state: 'unavailable' });
    }
  });

  test('2.12 Users boundary username normalization: valid username preserved, invalid normalizes to null', async () => {
    const { dalModule: m1 } = createDalHarness({
      usersData: [{ id: CALLER_UUID, username: 'valid-username-1', portfolio_status: true }],
    });
    const r1 = await m1.getMyPortfolioPublicationStatus();
    assert.equal(r1.state, 'success');
    assert.equal(r1.data.username, 'valid-username-1');

    const { dalModule: m2 } = createDalHarness({
      usersData: [{ id: CALLER_UUID, username: 'INVALID USERNAME WITH SPACES', portfolio_status: true }],
    });
    const r2 = await m2.getMyPortfolioPublicationStatus();
    assert.equal(r2.state, 'success');
    assert.equal(r2.data.username, null);

    const { dalModule: m3 } = createDalHarness({
      usersData: [{ id: CALLER_UUID, username: null, portfolio_status: true }],
    });
    const r3 = await m3.getMyPortfolioPublicationStatus();
    assert.equal(r3.state, 'success');
    assert.equal(r3.data.username, null);
  });

  test('2.13 Consents boundary 0 rows: missing consent row is legitimate opt-out (ownerOptIn: false)', async () => {
    const { dalModule } = createDalHarness({ consentsData: [] });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, false);
  });

  test('2.14 Consents boundary error + valid data fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: true,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: null,
          consent_version: 'portfolio-public-v1',
        },
      ],
      consentsError: { message: 'consents query error' },
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.15 Consents boundary duplicate rows fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: true,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: null,
          consent_version: 'portfolio-public-v1',
        },
        {
          user_id: CALLER_UUID,
          owner_opt_in: true,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: null,
          consent_version: 'portfolio-public-v1',
        },
      ],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.16 Consents boundary active: coherent consent row yields ownerOptIn: true', async () => {
    const { dalModule } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: true,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: null,
          consent_version: 'portfolio-public-v1',
        },
      ],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, true);
  });

  test('2.17 Consents boundary withdrawn: coherent withdrawn row yields ownerOptIn: false', async () => {
    const { dalModule } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: false,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: VALID_WITHDRAWN_AT,
          consent_version: 'portfolio-public-v1',
        },
      ],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, false);
  });

  test('2.18 Consents boundary never-consented with valid withdrawn_at yields ownerOptIn: false', async () => {
    const { dalModule } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: false,
          consented_at: null,
          withdrawn_at: VALID_WITHDRAWN_AT,
          consent_version: null,
        },
      ],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    assert.equal(res.data.ownerOptIn, false);
  });

  test('2.19 Consents boundary malformed (naive timestamp or wrong version) fails closed to unavailable', async () => {
    const { dalModule: m1 } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: true,
          consented_at: '2026-08-01 10:00:00', // Naive date without timezone
          withdrawn_at: null,
          consent_version: 'portfolio-public-v1',
        },
      ],
    });
    const r1 = await m1.getMyPortfolioPublicationStatus();
    assert.deepEqual(r1, { state: 'unavailable' });

    const { dalModule: m2 } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: true,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: null,
          consent_version: 'v2-unsupported',
        },
      ],
    });
    const r2 = await m2.getMyPortfolioPublicationStatus();
    assert.deepEqual(r2, { state: 'unavailable' });
  });

  test('2.20 Minimal DTO shape: exactly 4 keys, zero raw timestamps or contact info', async () => {
    const { dalModule } = createDalHarness({
      consentsData: [
        {
          user_id: CALLER_UUID,
          owner_opt_in: true,
          consented_at: VALID_CONSENTED_AT,
          withdrawn_at: null,
          consent_version: 'portfolio-public-v1',
        },
      ],
    });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.equal(res.state, 'success');
    const keys = Object.keys(res.data).sort();
    assert.deepEqual(keys, ['moderationAllowed', 'ownerOptIn', 'userId', 'username']);
  });

  test('2.21 Users boundary non-array data fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({ usersData: 'not-an-array' });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.22 Consents boundary non-array data fails closed to unavailable', async () => {
    const { dalModule } = createDalHarness({ consentsData: { object: 'invalid' } });
    const res = await dalModule.getMyPortfolioPublicationStatus();
    assert.deepEqual(res, { state: 'unavailable' });
  });

  test('2.23 Users boundary schema-malformed username (number, boolean, object, undefined) fails closed to unavailable', async () => {
    const badUsernames = [123, true, false, {}, [], undefined];
    for (const bad of badUsernames) {
      const { dalModule } = createDalHarness({
        usersData: [{ id: CALLER_UUID, username: bad, portfolio_status: true }],
      });
      const res = await dalModule.getMyPortfolioPublicationStatus();
      assert.deepEqual(res, { state: 'unavailable' });
    }
  });
});

// ====================================================================
// SUITE 3: Self RPC Mutation Execution & Receipt Handling
// ====================================================================
describe('SUITE 3: Self RPC Mutation Execution & Receipt Handling', () => {
  function createRpcHarness(opts = {}) {
    const rpcCalls = [];
    const mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: { id: CALLER_UUID } },
          error: null,
        }),
      },
      rpc: async (fn, args) => {
        rpcCalls.push({ fn, args });
        if (opts.rpcThrows) throw new Error('RPC exception');
        if (opts.rpcRawResponse !== undefined) return opts.rpcRawResponse;
        const data =
          opts.rpcData !== undefined
            ? opts.rpcData
            : opts.rpcError
            ? null
            : { user_id: CALLER_UUID, owner_opt_in: true, changed: true };
        return { data, error: opts.rpcError || null };
      },
    };

    const dalModule = loadModule('src/lib/portfolio-publication.server.ts', (dep) => {
      if (dep === 'server-only') return {};
      if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
      if (dep === './portfolio-publication') return pubModule;
      throw new Error(`Unexpected dep: ${dep}`);
    });

    return { dalModule, rpcCalls };
  }

  test('3.1 Opt-in calls set_my_portfolio_publication_opt_in with { p_owner_opt_in: true } and returns receipt', async () => {
    const { dalModule, rpcCalls } = createRpcHarness({
      rpcData: { user_id: CALLER_UUID, owner_opt_in: true, changed: true },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, true);
    assert.deepEqual(res.receipt, {
      userId: CALLER_UUID,
      ownerOptIn: true,
      changed: true,
    });
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].fn, 'set_my_portfolio_publication_opt_in');
    assert.deepEqual(rpcCalls[0].args, { p_owner_opt_in: true });
  });

  test('3.2 Withdrawal calls set_my_portfolio_publication_opt_in with { p_owner_opt_in: false } and returns receipt', async () => {
    const { dalModule, rpcCalls } = createRpcHarness({
      rpcData: { user_id: CALLER_UUID, owner_opt_in: false, changed: true },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(false, CALLER_UUID);
    assert.equal(res.success, true);
    assert.deepEqual(res.receipt, {
      userId: CALLER_UUID,
      ownerOptIn: false,
      changed: true,
    });
    assert.deepEqual(rpcCalls[0].args, { p_owner_opt_in: false });
  });

  test('3.3 No-op receipt with changed: false handled successfully', async () => {
    const { dalModule } = createRpcHarness({
      rpcData: { user_id: CALLER_UUID, owner_opt_in: false, changed: false },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(false, CALLER_UUID);
    assert.equal(res.success, true);
    assert.equal(res.receipt.changed, false);
  });

  test('3.4 Arbitrary 42501 on opt-in yields FAILED (not MODERATION_BLOCKED, zero echoed raw error)', async () => {
    const { dalModule } = createRpcHarness({
      rpcError: { code: '42501', message: 'Akses ditolak: Portofolio sedang ditangguhkan oleh admin' },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'FAILED');
    assert.ok(!res.error.includes('Portofolio sedang ditangguhkan'));
  });

  test('3.5 Malformed receipt (user_id mismatch or wrong target) returns UNCERTAIN', async () => {
    const { dalModule: m1 } = createRpcHarness({
      rpcData: { user_id: ACCOUNT_B_UUID, owner_opt_in: true, changed: true },
    });
    const r1 = await m1.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(r1.success, false);
    assert.equal(r1.code, 'UNCERTAIN');

    const { dalModule: m2 } = createRpcHarness({
      rpcData: { user_id: CALLER_UUID, owner_opt_in: false, changed: true }, // Mismatched opt-in target
    });
    const r2 = await m2.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(r2.success, false);
    assert.equal(r2.code, 'UNCERTAIN');
  });

  test('3.6 Anomaly: RPC returns error + valid data fails closed to UNCERTAIN', async () => {
    const { dalModule } = createRpcHarness({
      rpcData: { user_id: CALLER_UUID, owner_opt_in: true, changed: true },
      rpcError: { code: 'XX000', message: 'Internal warning' },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.7 Thrown RPC error fails closed to UNCERTAIN with zero retry', async () => {
    const { dalModule, rpcCalls } = createRpcHarness({ rpcThrows: true });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
    assert.equal(rpcCalls.length, 1); // Exactly 1 call, NO automatic retry
  });

  test('3.8 Withdrawal during admin suspension succeeds and returns receipt with ownerOptIn: false', async () => {
    const { dalModule, rpcCalls } = createRpcHarness({
      rpcData: { user_id: CALLER_UUID, owner_opt_in: false, changed: true },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(false, CALLER_UUID);
    assert.equal(res.success, true);
    assert.equal(res.receipt.ownerOptIn, false);
    assert.deepEqual(rpcCalls[0].args, { p_owner_opt_in: false });
  });

  test('3.9 RPC missing/undefined error marker fails closed to UNCERTAIN', async () => {
    const { dalModule } = createRpcHarness({
      rpcRawResponse: { data: { user_id: CALLER_UUID, owner_opt_in: true, changed: true } }, // missing error marker
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.10 Withdrawal receiving 42501 yields FAILED, NOT MODERATION_BLOCKED', async () => {
    const { dalModule } = createRpcHarness({
      rpcError: { code: '42501', message: 'authorization failure' },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(false, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'FAILED');
    assert.ok(!res.error.includes('authorization failure'));
  });

  test('3.11 Error message missing or non-string yields UNCERTAIN', async () => {
    const badErrors = [{ code: '42501' }, { code: '42501', message: 123 }, { code: '42501', message: null }];
    for (const rpcError of badErrors) {
      const { dalModule } = createRpcHarness({ rpcError });
      const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
      assert.equal(res.success, false);
      assert.equal(res.code, 'UNCERTAIN');
    }
  });

  test('3.12 Error message empty string yields UNCERTAIN', async () => {
    const { dalModule } = createRpcHarness({
      rpcError: { code: '42501', message: '   ' },
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });

  test('3.13 Error code missing or empty string yields UNCERTAIN', async () => {
    const badErrors = [{ message: 'some error' }, { code: '  ', message: 'some error' }, { code: 123, message: 'some error' }];
    for (const rpcError of badErrors) {
      const { dalModule } = createRpcHarness({ rpcError });
      const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
      assert.equal(res.success, false);
      assert.equal(res.code, 'UNCERTAIN');
    }
  });

  test('3.14 Error is array or empty object yields UNCERTAIN', async () => {
    const badErrors = [['array error'], {}];
    for (const rpcError of badErrors) {
      const { dalModule } = createRpcHarness({ rpcError });
      const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
      assert.equal(res.success, false);
      assert.equal(res.code, 'UNCERTAIN');
    }
  });

  test('3.15 Error present but data is undefined (not exact null) yields UNCERTAIN', async () => {
    const { dalModule } = createRpcHarness({
      rpcRawResponse: { error: { code: '42501', message: 'some error' } }, // data: undefined
    });
    const res = await dalModule.setMyPortfolioPublicationOptIn(true, CALLER_UUID);
    assert.equal(res.success, false);
    assert.equal(res.code, 'UNCERTAIN');
  });
});

// ====================================================================
// SUITE 4: Server Actions Bounded Wrappers
// ====================================================================
describe('SUITE 4: Server Actions Bounded Wrappers', () => {
  test('4.1 getMyPortfolioPublicationStatusAction & setMyPortfolioPublicationOptInAction delegate to DAL', async () => {
    let statusCalledWith = null;
    let optInCalledWith = null;

    const mockDal = {
      getMyPortfolioPublicationStatus: async (expectedId) => {
        statusCalledWith = expectedId;
        return {
          state: 'success',
          data: { userId: expectedId, username: 'test-user', ownerOptIn: true, moderationAllowed: true },
        };
      },
      setMyPortfolioPublicationOptIn: async (targetOptIn, expectedId) => {
        optInCalledWith = { targetOptIn, expectedId };
        return {
          success: true,
          receipt: { userId: expectedId, ownerOptIn: targetOptIn, changed: true },
        };
      },
    };

    const actionsModule = loadModule('src/app/actions/portfolio-publication-actions.ts', (dep) => {
      if (dep === '@/lib/portfolio-publication.server') return mockDal;
      if (dep === '@/lib/portfolio-publication') return {};
      throw new Error(`Unexpected dep: ${dep}`);
    });

    const sRes = await actionsModule.getMyPortfolioPublicationStatusAction(CALLER_UUID);
    assert.equal(statusCalledWith, CALLER_UUID);
    assert.equal(sRes.state, 'success');

    const mRes = await actionsModule.setMyPortfolioPublicationOptInAction(false, CALLER_UUID);
    assert.deepEqual(optInCalledWith, { targetOptIn: false, expectedId: CALLER_UUID });
    assert.equal(mRes.success, true);
  });
});

// ====================================================================
// SUITE 5: Shared Client Component PublicationConsentSettings
// ====================================================================
describe('SUITE 5: Shared Client Component PublicationConsentSettings', () => {
  function createComponentHarness(opts = {}) {
    let authUser = opts.initialUser !== undefined ? opts.initialUser : { id: CALLER_UUID };
    let authError = 'authError' in opts ? opts.authError : null;
    let authCallback = null;
    let unsubscribed = false;

    const stateValues = [];
    const stateSetters = [];
    let stateIdx = 0;
    const refValues = [];
    let refIdx = 0;
    const effectFns = [];

    const h = {
      isUnmounted: false,
      stateSetterCallsAfterUnmount: 0,
    };

    const actionCalls = {
      statusCalls: [],
      optInCalls: [],
    };

    const hooks = {
      useState(initial) {
        const i = stateIdx++;
        if (!(i in stateValues)) {
          stateValues[i] = initial;
        }
        const setter = (val) => {
          if (h.isUnmounted) {
            h.stateSetterCallsAfterUnmount++;
          }
          stateValues[i] = typeof val === 'function' ? val(stateValues[i]) : val;
        };
        stateSetters[i] = setter;
        return [stateValues[i], setter];
      },
      useRef(initial) {
        const i = refIdx++;
        if (!(i in refValues)) {
          refValues[i] = { current: initial };
        }
        return refValues[i];
      },
      useEffect(fn, _deps) {
        effectFns.push(fn);
      },
      useCallback(fn, _deps) {
        return fn;
      },
    };

    let getUserCallCount = 0;
    const mockSupabase = {
      auth: {
        getUser: async () => {
          getUserCallCount++;
          if (opts.getUserQueue && opts.getUserQueue.length > 0) {
            const item = opts.getUserQueue.shift();
            if (item.deferred) {
              await item.deferred.promise;
            }
            return {
              data: { user: item.user !== undefined ? item.user : authUser },
              error: item.error !== undefined ? item.error : authError,
            };
          }
          if (getUserCallCount > 1 && opts.getUserMutationDeferred) {
            await opts.getUserMutationDeferred.promise;
          } else if (opts.getUserDeferred) {
            await opts.getUserDeferred.promise;
          }
          return {
            data: { user: authUser },
            error: authError,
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
      getMyPortfolioPublicationStatusAction: async (expectedId) => {
        actionCalls.statusCalls.push(expectedId);
        if (opts.statusDeferredQueue && opts.statusDeferredQueue.length > 0) {
          const d = opts.statusDeferredQueue.shift();
          if (d) {
            if (d.rejected) throw d.error;
            if (typeof d.then === 'function') return d;
            if (d.promise) return d.promise;
            return d;
          }
        }
        if (opts.statusDeferred) return opts.statusDeferred.promise;
        if (opts.statusThrows) throw new Error('Action failed');
        return (
          opts.statusResult || {
            state: 'success',
            data: {
              userId: expectedId || CALLER_UUID,
              username: VALID_USERNAME,
              ownerOptIn: opts.initialOptIn !== undefined ? opts.initialOptIn : false,
              moderationAllowed: opts.initialModeration !== undefined ? opts.initialModeration : true,
            },
          }
        );
      },
      setMyPortfolioPublicationOptInAction: async (targetOptIn, expectedId) => {
        actionCalls.optInCalls.push({ targetOptIn, expectedId });
        if (opts.optInDeferred) return opts.optInDeferred.promise;
        if (opts.optInThrows) throw new Error('Mutation failed');
        return (
          opts.optInResult || {
            success: true,
            receipt: { userId: expectedId, ownerOptIn: targetOptIn, changed: true },
          }
        );
      },
    };

    const jsx = (type, props) => ({ type, props: props || {} });

    const render = (props = {}) => {
      stateIdx = 0;
      refIdx = 0;
      return componentModule.default(props);
    };

    const componentModule = loadModule('src/components/portfolio/PublicationConsentSettings.tsx', (dep) => {
      if (dep === 'react') return hooks;
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === 'next/link') return { default: 'a' };
      if (dep === '@/utils/supabase/client') return { createClient: () => mockSupabase };
      if (dep === '@/components/ui/button') return { Button: 'button' };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      if (dep === '@/app/actions/portfolio-publication-actions') return mockActions;
      if (dep === '@/lib/portfolio-publication') return pubModule;
      throw new Error(`Unexpected dep in component: ${dep}`);
    });

    const mount = (props = {}) => {
      let tree = render(props);
      let cleanups = effectFns.map((fn) => fn()).filter((c) => typeof c === 'function');
      return {
        tree,
        cleanup: () => {
          h.isUnmounted = true;
          cleanups.forEach((c) => c());
        },
        remount: () => {
          h.isUnmounted = false;
          cleanups = effectFns.map((fn) => fn()).filter((c) => typeof c === 'function');
          return () => {
            h.isUnmounted = true;
            cleanups.forEach((c) => c());
          };
        },
      };
    };

    return {
      componentModule,
      render,
      mount,
      h,
      stateValues,
      stateSetters,
      refValues,
      effectFns,
      mockSupabase,
      actionCalls,
      triggerAuthChange: (event, session) => {
        if (authCallback) authCallback(event, session);
      },
      getUnsubscribed: () => unsubscribed,
      setAuthUser: (u) => {
        authUser = u;
      },
      setAuthError: (err) => {
        authError = err;
      },
    };
  }

  test('5.1 Initial state is strictly pending / loading (never default true or false)', () => {
    const { componentModule, stateValues } = createComponentHarness();
    // Execute component render
    componentModule.default({});
    // Index 0 in state is status
    assert.equal(stateValues[0], 'pending');
    // Index 1 is data
    assert.equal(stateValues[1], null);
  });

  test('5.2 Effect mount triggers fetch and transitions to loaded state', async () => {
    const { componentModule, stateValues, effectFns } = createComponentHarness({
      initialOptIn: true,
      initialModeration: true,
    });
    componentModule.default({});
    assert.equal(stateValues[0], 'pending');

    // Run mount effects
    let cleanup;
    for (const eff of effectFns) {
      cleanup = eff();
    }

    // Wait a tick for async action resolution
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(stateValues[0], 'loaded');
    assert.equal(stateValues[1].ownerOptIn, true);
    assert.equal(stateValues[1].moderationAllowed, true);

    if (typeof cleanup === 'function') cleanup();
  });

  test('5.3 Opt-in disclosure mentions approved fields and excludes prohibited fields', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../src/components/portfolio/PublicationConsentSettings.tsx'), 'utf8');
    assert.ok(source.includes('Nama Lengkap'));
    assert.ok(source.includes('Headline / Tagline'));
    assert.ok(source.includes('Bio Singkat'));
    assert.ok(source.includes('Daftar Sertifikat Berstatus Tercatat Valid'));

    assert.ok(source.includes('Kontak'));
    assert.ok(source.includes('Foto profil / avatar'));
    assert.ok(source.includes('Nilai akhir'));
    assert.ok(source.includes('Riwayat kehadiran'));

    // Strictly NO toggles or inputs for grades, attendance, dropout, slug
    assert.ok(!source.includes('showGrades'));
    assert.ok(!source.includes('showAttendance'));
    assert.ok(!source.includes('showFailedBatches'));
    assert.ok(!source.includes('setPortfolio'));
  });

  test('5.4 Account switch invalidation: deferred response from Account A is discarded for Account B', async () => {
    const dA = deferred();
    const { componentModule, stateValues, effectFns, setAuthUser, triggerAuthChange, actionCalls } = createComponentHarness({
      statusDeferred: dA,
    });
    componentModule.default({});

    for (const eff of effectFns) eff();

    // Allow fetchStatus to complete initial getUser before dispatching action
    await new Promise((r) => setTimeout(r, 20));

    // Account A request dispatched
    assert.equal(actionCalls.statusCalls.length, 1);
    assert.equal(actionCalls.statusCalls[0], CALLER_UUID);

    // Switch account to Account B via auth event
    setAuthUser({ id: ACCOUNT_B_UUID });
    triggerAuthChange('SIGNED_IN', { user: { id: ACCOUNT_B_UUID } });

    // Now resolve Account A response with malicious or stale data
    dA.resolve({
      state: 'success',
      data: { userId: CALLER_UUID, username: 'account-a-user', ownerOptIn: true, moderationAllowed: true },
    });

    await new Promise((r) => setTimeout(r, 20));

    // Assert that Account A response did NOT populate data
    assert.notEqual(stateValues[1]?.userId, CALLER_UUID);
  });

  test('5.5 Logout synchronously resets state and increments generations', () => {
    const { componentModule, stateValues, effectFns, triggerAuthChange, refValues } = createComponentHarness();
    componentModule.default({});
    for (const eff of effectFns) eff();

    const readGenBefore = refValues[5].current; // readGenRef (ref index 5)
    const epochBefore = refValues[3].current; // authEpochRef (ref index 3)
    triggerAuthChange('SIGNED_OUT', null);
    const readGenAfter = refValues[5].current;
    const epochAfter = refValues[3].current;

    assert.ok(readGenAfter > readGenBefore);
    assert.ok(epochAfter > epochBefore);
    assert.equal(stateValues[0], 'unauthenticated'); // Reset to unauthenticated on SIGNED_OUT
    assert.equal(stateValues[1], null); // Cleared data
  });

  test('5.6 Unmount cleanup unsubscribes auth listener', () => {
    const { componentModule, effectFns, getUnsubscribed } = createComponentHarness();
    componentModule.default({});
    let cleanup;
    for (const eff of effectFns) {
      cleanup = eff();
    }
    assert.equal(getUnsubscribed(), false);
    if (typeof cleanup === 'function') cleanup();
    assert.equal(getUnsubscribed(), true);
  });

  test('5.7 Double click on mutation dispatches exactly ONE action call', async () => {
    const dOpt = deferred();
    const { render, effectFns, actionCalls } = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      optInDeferred: dOpt,
    });
    render({});
    for (const eff of effectFns) eff();
    await new Promise((r) => setTimeout(r, 10));

    // Re-render component in loaded state to get active buttons
    const loadedTree = render({});

    // Traverse JSX tree to find button with onClick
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

    const buttons = findButtons(loadedTree);
    const optInBtn = buttons.find((b) => JSON.stringify(b.props).includes('Aktifkan Publikasi'));
    assert.ok(optInBtn, 'Opt-in button should be found');

    // Trigger rapid double-click
    optInBtn.props.onClick();
    optInBtn.props.onClick();

    // Allow fresh browser getUser to resolve and action to be called
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(actionCalls.optInCalls.length, 1, 'Only one mutation action should be dispatched');

    dOpt.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await new Promise((r) => setTimeout(r, 10));
  });

  test('5.8 Suspended account UI renders moderation banner and allows withdrawal', async () => {
    const { render, effectFns } = createComponentHarness({
      initialOptIn: true,
      initialModeration: false,
    });
    render({});
    for (const eff of effectFns) eff();
    await new Promise((r) => setTimeout(r, 10));

    const loadedTree = render({});

    const serialized = JSON.stringify(loadedTree);
    assert.ok(serialized.includes('Ditangguhkan'));
    assert.ok(serialized.includes('Tarik Persetujuan'));
  });

  test('5.9 Emergency withdrawal when status is unavailable succeeds', async () => {
    const { render, effectFns, actionCalls } = createComponentHarness({
      statusResult: { state: 'unavailable' },
      optInResult: { success: true, receipt: { userId: CALLER_UUID, ownerOptIn: false, changed: true } },
    });
    render({});
    for (const eff of effectFns) eff();
    await new Promise((r) => setTimeout(r, 10));

    const unavailTree = render({});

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

    const buttons = findButtons(unavailTree);
    const emergencyBtn = buttons.find((b) => JSON.stringify(b.props).includes('Opt-Out Darurat'));
    assert.ok(emergencyBtn, 'Emergency opt-out button should be rendered');

    await emergencyBtn.props.onClick();
    assert.equal(actionCalls.optInCalls.length, 1);
    assert.equal(actionCalls.optInCalls[0].targetOptIn, false);
  });

  test('5.10 Deferred getUser in read: account switch during getUser cancels read BEFORE calling action', async () => {
    const dUser = deferred();
    const { render, effectFns, setAuthUser, triggerAuthChange, actionCalls, stateValues } = createComponentHarness({
      getUserQueue: [
        { user: { id: CALLER_UUID }, deferred: dUser },
        { user: { id: ACCOUNT_B_UUID } },
      ],
    });
    render({});
    for (const eff of effectFns) eff();

    // Verify read action has not been called while getUser is pending
    assert.equal(actionCalls.statusCalls.length, 0);

    // Switch account to Account B BEFORE resolving Account A getUser
    setAuthUser({ id: ACCOUNT_B_UUID });
    triggerAuthChange('SIGNED_IN', { user: { id: ACCOUNT_B_UUID } });

    // Allow Account B to be read and loaded
    await new Promise((r) => setTimeout(r, 20));

    // Now resolve initial getUser for Account A (returns CALLER_UUID)
    dUser.resolve();
    await new Promise((r) => setTimeout(r, 20));

    // Zero calls for Account A because generation was bumped and account changed
    const callsForA = actionCalls.statusCalls.filter((id) => id === CALLER_UUID);
    assert.equal(callsForA.length, 0, 'No action call should be dispatched for Account A');

    // Account B read was dispatched and completed
    const callsForB = actionCalls.statusCalls.filter((id) => id === ACCOUNT_B_UUID);
    assert.equal(callsForB.length, 1, 'Action call must be dispatched for Account B');
    assert.equal(stateValues[1]?.userId, ACCOUNT_B_UUID);
  });

  test('5.11 Deferred getUser in mutation: account switch during getUser cancels write BEFORE calling action', async () => {
    const dMutUser = deferred();
    const { render, effectFns, setAuthUser, triggerAuthChange, actionCalls } = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      getUserMutationDeferred: dMutUser,
    });
    render({});
    for (const eff of effectFns) eff();
    await new Promise((r) => setTimeout(r, 15));

    const loadedTree = render({});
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
    const buttons = findButtons(loadedTree);
    const optInBtn = buttons.find((b) => JSON.stringify(b.props).includes('Aktifkan Publikasi'));
    assert.ok(optInBtn);

    // Start mutation (getUser will pause on dMutUser)
    optInBtn.props.onClick();

    // While mutation getUser is pending, switch account to B
    setAuthUser({ id: ACCOUNT_B_UUID });
    triggerAuthChange('SIGNED_IN', { user: { id: ACCOUNT_B_UUID } });

    // Now resolve mutation getUser
    dMutUser.resolve();
    await new Promise((r) => setTimeout(r, 20));

    // Mutation action should NEVER have been dispatched
    assert.equal(actionCalls.optInCalls.length, 0, 'Mutation must not be dispatched after account switch');
  });

  test('5.12 StrictMode remount & cleanup: remount with pending write recovers, releases lock, and zero setters after unmount', async () => {
    const dWrite = deferred();
    const h = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      optInDeferred: dWrite,
    });
    // Mount 1
    const { cleanup, remount } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // StrictMode cleanup 1 (unmount)
    cleanup();

    // StrictMode remount (mount 2)
    const cleanup2 = remount();
    await new Promise((r) => setTimeout(r, 20));

    // While remounted, resolve the in-flight write
    dWrite.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await writePromise;
    await new Promise((r) => setTimeout(r, 30));

    // Remount instance received confirmed receipt and is loaded with isSubmitting: false
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[2], false); // isSubmitting is false
    assert.ok(h.stateValues[4]?.text?.includes('berhasil dicatat'));

    // Final unmount
    cleanup2();
    assert.equal(h.getUnsubscribed(), true);
    assert.equal(h.h.stateSetterCallsAfterUnmount, 0, 'No state setters after unmount');
  });

  test('5.13 Read vs write invalidation: in-flight delayed read resolving after write does not overwrite post-write state', async () => {
    const dRead = deferred();
    const dWrite = deferred();
    const h = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      statusDeferredQueue: [
        null, // Call 1 (mount)
        dRead, // Call 2 (manual refresh)
        Promise.resolve({
          state: 'success',
          data: { userId: CALLER_UUID, username: VALID_USERNAME, ownerOptIn: true, moderationAllowed: true },
        }), // Call 3 (owned post-write refresh)
      ],
      optInDeferred: dWrite,
    });
    h.render({});
    for (const eff of h.effectFns) eff();
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(h.stateValues[1].ownerOptIn, false);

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
    const buttons = findButtons(h.render({}));
    const refreshBtn = buttons.find((b) => JSON.stringify(b.props).includes('Segarkan status'));
    const optInBtn = buttons.find((b) => JSON.stringify(b.props).includes('Aktifkan Publikasi'));
    assert.ok(refreshBtn);
    assert.ok(optInBtn);

    // 1. Trigger manual refresh (it executes getUser and enters getMyPortfolioPublicationStatusAction)
    refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Assert status action count is 2 (Call 1 mount + Call 2 refresh in-flight on the wire!)
    assert.equal(h.actionCalls.statusCalls.length, 2, 'Pending old read boundary must be reached before write');

    // 2. While refresh is in-flight, trigger mutation
    const pMut = optInBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Resolve mutation
    dWrite.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await pMut;
    await new Promise((r) => setTimeout(r, 20));

    // Assert owned post-write refresh was dispatched (Call 3!)
    assert.equal(h.actionCalls.statusCalls.length, 3, 'Owned post-write refresh must be called');
    assert.equal(h.stateValues[1]?.ownerOptIn, true);

    // 3. Stale delayed read (Call 2) resolves with stale ownerOptIn: false AFTER write completed
    dRead.resolve({
      state: 'success',
      data: { userId: CALLER_UUID, username: VALID_USERNAME, ownerOptIn: false, moderationAllowed: true },
    });
    await new Promise((r) => setTimeout(r, 20));

    // 4. Assert final ownerOptIn remains TRUE and confirmed notice is preserved
    assert.equal(h.stateValues[1]?.ownerOptIn, true, 'Late old read must not overwrite post-write active status');
    assert.ok(h.stateValues[4]?.text?.includes('berhasil dicatat'));
  });

  test('5.14 Invalid browser UUID fails closed to unauthenticated with 0 read action calls (Repro 1)', async () => {
    const h = createComponentHarness({ initialUser: { id: 'not-a-uuid' } });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(h.stateValues[0], 'unauthenticated');
    assert.equal(h.actionCalls.statusCalls.length, 0);
    cleanup();
  });

  test('5.15 UNCERTAIN mutation clears DTO and disables opt-in until manual status read (Repro 2)', async () => {
    const h = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      optInResult: { success: false, code: 'UNCERTAIN', error: 'refresh status first' },
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    let b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    await b.props.onClick();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(h.stateValues[1], null);
    assert.equal(h.stateValues[0], 'unavailable');

    b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.equal(b, undefined);
    assert.equal(h.actionCalls.optInCalls.length, 1);
    cleanup();
  });

  test('5.16 Emergency switch without event blocks write for Account B under Account A view (Repro 3)', async () => {
    const h = createComponentHarness({
      statusResult: { state: 'unavailable' },
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

    h.setAuthUser({ id: ACCOUNT_B_UUID });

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Opt-Out Darurat'));
    assert.ok(b);
    await b.props.onClick();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(h.actionCalls.optInCalls.length, 0);
    cleanup();
  });

  test('5.17 Same-account TOKEN_REFRESHED clears stale loaded data and transitions to pending (Repro 4)', async () => {
    const h = createComponentHarness({ initialOptIn: true });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(h.stateValues[0], 'loaded');
    assert.ok(h.stateValues[1]);

    h.triggerAuthChange('TOKEN_REFRESHED', { user: { id: CALLER_UUID } });

    assert.equal(h.stateValues[0], 'pending');
    assert.equal(h.stateValues[1], null);
    cleanup();
  });

  test('5.18 Queued sign-in -> sign-out callbacks do not reverse sign-out state (Repro 5)', async () => {
    const savedSetTimeout = global.setTimeout;
    const queue = [];
    global.setTimeout = (fn) => {
      queue.push(fn);
      return 0;
    };

    try {
      const h = createComponentHarness({ initialOptIn: true });
      const { cleanup } = h.mount();

      h.triggerAuthChange('SIGNED_IN', { user: { id: CALLER_UUID } });
      h.triggerAuthChange('SIGNED_OUT', null);

      const beforeReads = h.actionCalls.statusCalls.length;
      for (const fn of queue) fn();
      await new Promise((r) => setImmediate(r));

      assert.equal(h.stateValues[0], 'unauthenticated');
      assert.equal(h.actionCalls.statusCalls.length - beforeReads, 0);
      cleanup();
    } finally {
      global.setTimeout = savedSetTimeout;
    }
  });

  test('5.19 Post-write refresh failure preserves acknowledged receipt and does not claim mutation failed', async () => {
    const h = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      statusDeferredQueue: [null, { rejected: true, error: new Error('Network error on post-write refresh') }],
      optInResult: { success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } },
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    await b.props.onClick();
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(h.stateValues[4]?.text?.includes('berhasil dicatat'));
    assert.equal(h.stateValues[4]?.type, 'success');
    cleanup();
  });

  test('5.20 Repeated refresh: latest refresh wins, earlier delayed refresh discarded', async () => {
    const dRead1 = deferred();
    const dRead2 = deferred();
    const h = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      statusDeferredQueue: [null, dRead1, dRead2],
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const refreshBtn = findButtons(h.render()).find((b) => JSON.stringify(b.props).includes('Segarkan status'));
    assert.ok(refreshBtn);

    // Click 1 (takes dRead1)
    refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Click 2 (takes dRead2)
    refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    dRead2.resolve({
      state: 'success',
      data: { userId: CALLER_UUID, username: VALID_USERNAME, ownerOptIn: true, moderationAllowed: true },
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(h.stateValues[1]?.ownerOptIn, true);

    dRead1.resolve({
      state: 'success',
      data: { userId: CALLER_UUID, username: VALID_USERNAME, ownerOptIn: false, moderationAllowed: true },
    });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(h.stateValues[1]?.ownerOptIn, true);
    cleanup();
  });

  test('5.21 B fresh status positive after A resolve without A message or stale effect (Persistent Repro 1)', async () => {
    const dA = deferred();
    const h = createComponentHarness({
      optInDeferred: dA,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // While A write is on wire, switch to B
    h.setAuthUser({ id: ACCOUNT_B_UUID });
    h.triggerAuthChange('SIGNED_IN', { user: { id: ACCOUNT_B_UUID } });
    await new Promise((r) => setTimeout(r, 20));

    // B has started and resolved its read
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[1]?.userId, ACCOUNT_B_UUID);
    assert.ok(h.actionCalls.statusCalls.includes(ACCOUNT_B_UUID));

    // Now resolve A write
    dA.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await writePromise;
    await new Promise((r) => setTimeout(r, 20));

    // B remains loaded with B data and ZERO notice from A
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[1]?.userId, ACCOUNT_B_UUID);
    assert.equal(h.stateValues[4], null);
    cleanup();
  });

  test('5.22 B fresh status positive after A reject without A message or setting unavailable on B (Persistent Repro 2)', async () => {
    const dA = deferred();
    const h = createComponentHarness({
      optInDeferred: dA,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // While A write is on wire, switch to B
    h.setAuthUser({ id: ACCOUNT_B_UUID });
    h.triggerAuthChange('SIGNED_IN', { user: { id: ACCOUNT_B_UUID } });
    await new Promise((r) => setTimeout(r, 20));

    // Now reject A write with network error
    dA.reject(new Error('A network error'));
    await writePromise;
    await new Promise((r) => setTimeout(r, 20));

    // B remains loaded with B data and ZERO notice from A, NOT set to unavailable
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[1]?.userId, ACCOUNT_B_UUID);
    assert.equal(h.stateValues[4], null);
    cleanup();
  });

  test('5.23 Zero writes dispatched for Account B without B own interaction (Persistent Repro 3)', async () => {
    const dA = deferred();
    const h = createComponentHarness({
      optInDeferred: dA,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    h.setAuthUser({ id: ACCOUNT_B_UUID });
    h.triggerAuthChange('SIGNED_IN', { user: { id: ACCOUNT_B_UUID } });
    await new Promise((r) => setTimeout(r, 20));

    dA.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await writePromise;
    await new Promise((r) => setTimeout(r, 20));

    const bWrites = h.actionCalls.optInCalls.filter((c) => c.expectedId === ACCOUNT_B_UUID);
    assert.equal(bWrites.length, 0, 'No mutation calls should ever be dispatched for Account B without B interaction');
    cleanup();
  });

  test('5.24 Token refresh during write: double click dispatches zero extra writes, status refreshes fresh (Persistent Repro 4)', async () => {
    const dA = deferred();
    const h = createComponentHarness({
      optInDeferred: dA,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Token refreshed during write
    h.triggerAuthChange('TOKEN_REFRESHED', { user: { id: CALLER_UUID } });

    // Attempt second write click
    b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(h.actionCalls.optInCalls.length, 1, 'Wire lock must be preserved across TOKEN_REFRESHED');

    dA.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await writePromise;
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(h.stateValues[4]?.text?.includes('berhasil dicatat'));
    cleanup();
  });

  test('5.25 Unmount after dispatch: resolve or reject triggers zero state setters after cleanup (Persistent Repro 5)', async () => {
    const dA = deferred();
    const h = createComponentHarness({
      optInDeferred: dA,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Unmount before write resolves
    cleanup();

    dA.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await writePromise;
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(h.h.stateSetterCallsAfterUnmount, 0, 'No state setter invocations allowed after unmount');
  });

  test('5.26 A -> logout -> A: old write from session 1 resolving in session 2 is discarded (Persistent Repro 6)', async () => {
    const dA = deferred();
    const h = createComponentHarness({
      optInDeferred: dA,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Logout
    h.triggerAuthChange('SIGNED_OUT', null);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(h.stateValues[0], 'unauthenticated');

    // Login again as Account A (new session epoch!)
    h.setAuthUser({ id: CALLER_UUID });
    h.triggerAuthChange('SIGNED_IN', { user: { id: CALLER_UUID } });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[4], null);

    // Now resolve old write from session 1
    dA.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await writePromise;
    await new Promise((r) => setTimeout(r, 20));

    // Notice in session 2 must be null (old write discarded)
    assert.equal(h.stateValues[4], null, 'Old write from session 1 must not set notice in session 2');
    cleanup();
  });

  test('5.27 Manual read in-flight during active mutation does not bypass wire lock (Persistent Repro 7)', async () => {
    const dA = deferred();
    const h = createComponentHarness({
      optInDeferred: dA,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    const refreshBtn = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Segarkan status'));
    assert.ok(refreshBtn);
    // Button is disabled during submission
    assert.equal(refreshBtn.props.disabled, true);

    dA.resolve({ success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } });
    await new Promise((r) => setTimeout(r, 30));
    cleanup();
  });

  test('5.28 Silent account switch during manual refresh clears DTO and blocks saved A onClick from mutating B (Review 3 Repro 1)', async () => {
    const dRead = deferred();
    const h = createComponentHarness({
      statusDeferredQueue: [null, dRead],
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    // Capture old A button while loaded
    const oldAButton = findButtons(h.render()).find((b) => JSON.stringify(b.props).includes('Aktifkan Publikasi'));
    assert.ok(oldAButton);

    // Switch auth to B in background without firing onAuthStateChange
    h.setAuthUser({ id: ACCOUNT_B_UUID });

    // User clicks manual refresh: fetchStatus calls getUser, discovers B
    const refreshBtn = findButtons(h.render()).find((b) => JSON.stringify(b.props).includes('Segarkan status'));
    assert.ok(refreshBtn);
    const refreshPromise = refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Status is immediately pending and data is cleared!
    assert.equal(h.stateValues[0], 'pending');
    assert.equal(h.stateValues[1], null);

    // Now invoke saved old A onClick: must be rejected!
    const writePromise = oldAButton.props.onClick();
    await new Promise((r) => setTimeout(r, 20));

    // Zero writes dispatched for B under A's view!
    assert.equal(h.actionCalls.optInCalls.length, 0, 'Old A handler must never dispatch mutation for B');

    // Resolve B read
    dRead.resolve({
      state: 'success',
      data: { userId: ACCOUNT_B_UUID, username: 'b-user', ownerOptIn: false, moderationAllowed: true },
    });
    await refreshPromise;
    await writePromise;
    await new Promise((r) => setTimeout(r, 20));

    // B is now loaded with B's data; only B's newly rendered explicit action may write.
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[1]?.userId, ACCOUNT_B_UUID);
    const newBButton = findButtons(h.render()).find((b) => JSON.stringify(b.props).includes('Aktifkan Publikasi'));
    assert.ok(newBButton);
    await newBButton.props.onClick();
    assert.deepEqual(h.actionCalls.optInCalls, [{ targetOptIn: true, expectedId: ACCOUNT_B_UUID }]);
    cleanup();
  });

  test('5.29 TOKEN_REFRESHED during pending write fulfills deferred verification obligation on FAILED RPC (Review 3 Repro 2)', async () => {
    const dWrite = deferred();
    const h = createComponentHarness({
      optInDeferred: dWrite,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 10));

    // Token refresh happens while write is on wire
    h.triggerAuthChange('TOKEN_REFRESHED', { user: { id: CALLER_UUID } });
    await new Promise((r) => setTimeout(r, 10));

    // Write fails with FAILED
    dWrite.resolve({ success: false, code: 'FAILED', error: 'Permission denied; refresh status' });
    await writePromise;
    await new Promise((r) => setTimeout(r, 30));

    // Status is recovered to loaded, not stuck in pending, controls visible!
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[2], false); // isSubmitting is false
    assert.ok(findButtons(h.render()).length > 0, 'Controls must be interactive');
    cleanup();
  });

  test('5.30 TOKEN_REFRESHED during owned post-write refresh fulfills deferred verification obligation', async () => {
    const dPostRead = deferred();
    const h = createComponentHarness({
      initialOptIn: false,
      initialModeration: true,
      statusDeferredQueue: [
        null, // Call 1 (mount)
        dPostRead, // Call 2 (owned post-write refresh)
        Promise.resolve({
          state: 'success',
          data: { userId: CALLER_UUID, username: VALID_USERNAME, ownerOptIn: true, moderationAllowed: true },
        }), // Call 3 (fulfillment read after TOKEN_REFRESHED)
      ],
      optInResult: { success: true, receipt: { userId: CALLER_UUID, ownerOptIn: true, changed: true } },
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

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

    const b = findButtons(h.render()).find((n) => JSON.stringify(n.props).includes('Aktifkan Publikasi'));
    assert.ok(b);

    // Trigger mutation (completes immediately, dispatches owned post-write refresh)
    const writePromise = b.props.onClick();
    await new Promise((r) => setTimeout(r, 15));

    // While owned post-write refresh is waiting on dPostRead, trigger TOKEN_REFRESHED
    h.triggerAuthChange('TOKEN_REFRESHED', { user: { id: CALLER_UUID } });
    await new Promise((r) => setTimeout(r, 10));

    // Resolve post-write read (its result is superseded by the token refresh read)
    dPostRead.resolve({
      state: 'success',
      data: { userId: CALLER_UUID, username: VALID_USERNAME, ownerOptIn: true, moderationAllowed: true },
    });
    await writePromise;
    await new Promise((r) => setTimeout(r, 30));

    // Component resolves cleanly and fulfills obligation with active status
    assert.equal(h.stateValues[0], 'loaded');
    assert.equal(h.stateValues[1]?.ownerOptIn, true);
    cleanup();
  });

  test('5.31 Read getUser invalid/error clears stale DTO and identity, invalidating write epoch and disabling emergency withdrawal', async () => {
    const h = createComponentHarness({
      initialOptIn: true,
    });
    const { cleanup } = h.mount();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(h.stateValues[0], 'loaded');
    assert.ok(h.stateValues[1]);

    // Now set auth error on next read
    h.setAuthError(new Error('Auth session revoked'));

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

    const refreshBtn = findButtons(h.render()).find((b) => JSON.stringify(b.props).includes('Segarkan status'));
    assert.ok(refreshBtn);
    await refreshBtn.props.onClick();
    await new Promise((r) => setTimeout(r, 20));

    // Status is unauthenticated, DTO cleared, no verified identity
    assert.equal(h.stateValues[0], 'unauthenticated');
    assert.equal(h.stateValues[1], null);
    cleanup();
  });

  test('5.32 Silent account switch followed by a thrown status read exposes recovery controls, not permanent pending', async () => {
    const pendingB = deferred();
    const h = createComponentHarness({ statusDeferredQueue: [null, pendingB] });
    const { cleanup } = h.mount();
    const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };
    const clickable = (node, result = []) => {
      if (!node || typeof node !== 'object') return result;
      if (node.props?.onClick) result.push(node);
      for (const child of [].concat(node.props?.children || [])) clickable(child, result);
      return result;
    };
    await settle();
    assert.equal(h.stateValues[1]?.userId, CALLER_UUID);
    h.setAuthUser({ id: ACCOUNT_B_UUID });
    const refresh = clickable(h.render()).find((b) => JSON.stringify(b.props).includes('Segarkan status'));
    assert.ok(refresh);
    const reading = refresh.props.onClick();
    await settle();
    assert.deepEqual(h.actionCalls.statusCalls, [CALLER_UUID, ACCOUNT_B_UUID], 'B status boundary must be reached before rejection');
    assert.equal(h.stateValues[0], 'pending');
    assert.equal(h.stateValues[1], null);
    pendingB.reject(new Error('B status transport failure'));
    await reading;
    await settle();
    assert.equal(h.stateValues[0], 'unavailable');
    assert.equal(h.stateValues[1], null);
    assert.equal(h.stateValues[3], false);
    const recovery = clickable(h.render()).find((b) => JSON.stringify(b.props).includes('Segarkan Status'));
    assert.ok(recovery && !recovery.props.disabled, 'Manual recovery must remain available');
    assert.equal(h.actionCalls.optInCalls.length, 0);
    cleanup();
  });
});

// ====================================================================
// SUITE 6: Marketing Buyer Route & Navigation Integration
// ====================================================================
describe('SUITE 6: Marketing Buyer Route & Navigation Integration', () => {
  function createServerPageHarness() {
    let redirectedTo = null;
    let authUser = { id: CALLER_UUID };
    let authError = null;

    const mockSupabase = {
      auth: {
        getUser: async () => ({
          data: { user: authUser },
          error: authError,
        }),
      },
    };

    const jsx = (type, props) => ({ type, props: props || {} });

    const pageModule = loadModule('src/app/[locale]/(marketing)/pembeli/publikasi-portofolio/page.tsx', (dep) => {
      if (dep === 'react') return {};
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === 'next/navigation') {
        return {
          redirect: (url) => {
            redirectedTo = url;
            throw new Error(`NEXT_REDIRECT:${url}`);
          },
        };
      }
      if (dep === 'next/link') return { default: 'a' };
      if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
      if (dep === '@/i18n/routing') return { routing: { locales: ['id', 'en'] } };
      if (dep === '@/components/marketing/MarketingHeader') return { default: 'MarketingHeader' };
      if (dep === '@/components/marketing/sections/FooterSection') return { default: 'FooterSection' };
      if (dep === '@/components/portfolio/PublicationConsentSettings') return { default: 'PublicationConsentSettings' };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, k) => String(k) });
      throw new Error(`Unexpected dep in server page: ${dep}`);
    });

    return {
      pageModule,
      getRedirectedTo: () => redirectedTo,
      setAuthUser: (u) => {
        authUser = u;
      },
      setAuthError: (err) => {
        authError = err;
      },
    };
  }

  test('6.1 Server page resolves params promise and validates locale (id and en)', async () => {
    const { pageModule } = createServerPageHarness();

    const treeEn = await pageModule.default({ params: Promise.resolve({ locale: 'en' }) });
    assert.ok(treeEn);

    const treeId = await pageModule.default({ params: Promise.resolve({ locale: 'id' }) });
    assert.ok(treeId);

    const treeFallback = await pageModule.default({ params: Promise.resolve({ locale: 'invalid' }) });
    assert.ok(treeFallback);
  });

  test('6.2 Server page rejects non-null / missing error markers (undefined, false, empty string)', async () => {
    const badErrorMarkers = [undefined, false, '', 'generic error'];
    for (const badErr of badErrorMarkers) {
      const harness = createServerPageHarness();
      harness.setAuthError(badErr);
      try {
        await harness.pageModule.default({ params: Promise.resolve({ locale: 'id' }) });
        assert.fail('Expected redirect on non-null error marker');
      } catch (e) {
        assert.ok(String(e).includes('NEXT_REDIRECT:/pembeli/login?next=/pembeli/publikasi-portofolio'));
      }
    }
  });

  test('6.3 Server page rejects outer-space or malformed UUIDs', async () => {
    const badIds = [' ' + CALLER_UUID + ' ', 'not-a-uuid', '', null, 123];
    for (const badId of badIds) {
      const harness = createServerPageHarness();
      harness.setAuthUser({ id: badId });
      try {
        await harness.pageModule.default({ params: Promise.resolve({ locale: 'id' }) });
        assert.fail('Expected redirect on malformed UUID');
      } catch (e) {
        assert.ok(String(e).includes('NEXT_REDIRECT:/pembeli/login?next=/pembeli/publikasi-portofolio'));
      }
    }
  });

  test('6.4 Server page unauthenticated session redirects to login with next query param', async () => {
    const harness = createServerPageHarness();
    harness.setAuthUser(null);
    try {
      await harness.pageModule.default({ params: Promise.resolve({ locale: 'en' }) });
      assert.fail('Expected redirect');
    } catch (e) {
      assert.ok(String(e).includes('NEXT_REDIRECT:/en/pembeli/login?next=/en/pembeli/publikasi-portofolio'));
    }
  });

  test('6.5 Server page authenticated session renders neutral shell with pt-28 clearance and zero private props', async () => {
    const { pageModule } = createServerPageHarness();
    const tree = await pageModule.default({ params: Promise.resolve({ locale: 'id' }) });
    assert.ok(tree);

    const serialized = JSON.stringify(tree);
    assert.ok(serialized.includes('pt-28'));
    assert.ok(serialized.includes('Kembali ke Kelas Saya'));
    assert.ok(!serialized.includes(CALLER_UUID));
  });

  test('6.6 Kelas Saya page contains authenticated entry link outside empty orders ternary with prefetch={false}', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx'), 'utf8');
    assert.ok(source.includes('/pembeli/publikasi-portofolio'));
    // Visible copy lives in the message catalog; the page only references the key.
    const idCatalog = fs.readFileSync(path.resolve(__dirname, '../src/messages/id.json'), 'utf8');
    assert.ok(source.includes('Publikasi Portofolio') || idCatalog.includes('"Publikasi Portofolio"'));
    assert.ok(source.includes('prefetch={false}'));

    const linkPos = source.indexOf('/pembeli/publikasi-portofolio');
    const ternaryPos = source.indexOf('orders.length === 0');
    assert.ok(linkPos > 0 && ternaryPos > 0);
    assert.ok(linkPos < ternaryPos, 'Link must be rendered OUTSIDE and BEFORE the empty orders ternary');
  });

  test('6.7 Profile page replaces mock portfolio state with PublicationConsentSettings and preserves account save', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../src/app/(lms)/(dashboard)/profile/page.tsx'), 'utf8');
    assert.ok(source.includes('import PublicationConsentSettings from "@/components/portfolio/PublicationConsentSettings"'));
    assert.ok(source.includes('<PublicationConsentSettings />'));

    assert.ok(!source.includes('showGrades'));
    assert.ok(!source.includes('showAttendance'));
    assert.ok(!source.includes('showFailedBatches'));

    assert.ok(source.includes('handleSave'));
    assert.ok(source.includes('full_name: profile.name'));
    assert.ok(!source.includes('portfolio_status:'));
  });
});
