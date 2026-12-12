/**
 * tests/mentor-assignment-read-safety.test.cjs
 * Comprehensive Offline Behavior & Read Safety Tests for assignBatchesToMentor
 *
 * Verifies that:
 * 1. Unprivileged callers are rejected before admin client initialization or database queries.
 * 2. Runtime validation rejects malformed mentorId (non-string, blank) and batchIds
 *    (non-array, invalid elements, blanks, duplicates) before client creation or effects.
 * 3. Database read errors (including contaminated error + data) fail closed immediately
 *    with zero deletes, inserts, or logAction calls.
 * 4. Malformed read shapes (null, undefined, non-array, malformed rows, duplicate DB rows)
 *    fail closed without nested type crashes.
 * 5. Thrown read exceptions fail closed without destructive mutation.
 * 6. Legitimate empty array [] read succeeds cleanly; desired [] clears assignments only
 *    after a successful valid read.
 * 7. Read failure with desired [] NEVER deletes existing assignments (read-safety invariant).
 * 8. Diff mutations: only absent desired added, only absent current removed, same-set executes zero writes.
 * 9. Precise filters: mutations isolate target mentor and never touch other mentors' assignments.
 * 10. Delete failure halts before insert and prevents logAction.
 * 11. Insert failure after delete acknowledges partial commit without false promise of rollback.
 * 12. Security harness denies session writes and enforces strict module & table allowlists.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

// 1. TypeScript transpiler hook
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
let mockBatchMentorsTable = []; // Array of { id, mentor_id, batch_id }
let mockAdminClientInvoked = false;
let mockLogActionCalls = [];
let mockOperationsLog = [];
let mockBatchMentorIdCounter = 0;

// Fault injection hooks
let mockBatchMentorsReadError = null;
let mockBatchMentorsReadOverrideActive = false;
let mockBatchMentorsReadDataOverride = null; // if active, returned instead of mockBatchMentorsTable query
let mockBatchMentorsReadThrows = null;
let mockBatchMentorsDeleteError = null;
let mockBatchMentorsDeleteThrows = null;
let mockBatchMentorsInsertError = null;
let mockBatchMentorsInsertThrows = null;

function resetMockState() {
  mockSessionUser = { id: 'admin-1', email: 'admin@e17course.test' };
  mockSessionAuthError = null;
  mockUsersTable = {
    'admin-1': { id: 'admin-1', role: 'admin', email: 'admin@e17course.test' },
  };
  mockBatchMentorsTable = [];
  mockAdminClientInvoked = false;
  mockLogActionCalls = [];
  mockOperationsLog = [];
  mockBatchMentorIdCounter = 0;

  mockBatchMentorsReadError = null;
  mockBatchMentorsReadOverrideActive = false;
  mockBatchMentorsReadDataOverride = null;
  mockBatchMentorsReadThrows = null;
  mockBatchMentorsDeleteError = null;
  mockBatchMentorsDeleteThrows = null;
  mockBatchMentorsInsertError = null;
  mockBatchMentorsInsertThrows = null;
}

// 3. Harness Allowlist & Query Builder
const ALLOWED_TABLES = new Set(['users', 'batch_mentors']);

function createQueryChain(tableName, clientType = 'session') {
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
    single: async () => {
      mockOperationsLog.push({ type: 'single', table: tableName, clientType, filters });
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: new Error(`Row not found in ${tableName}`) };
      }
      return { data: res.data[0], error: null };
    },
    delete: () => {
      if (clientType === 'session') {
        throw new Error('STRICT SECURITY POLICY: session client is not permitted to perform deletes');
      }
      const deleteChain = {
        eq: (col, val) => {
          filters.push({ type: 'eq', col, val });
          return deleteChain;
        },
        in: (col, vals) => {
          filters.push({ type: 'in', col, vals });
          return deleteChain;
        },
        then: (resolve, reject) => executeDelete().then(resolve, reject),
      };
      return deleteChain;
    },
    insert: async (records) => {
      if (clientType === 'session') {
        throw new Error('STRICT SECURITY POLICY: session client is not permitted to perform writes');
      }
      return executeInsert(records);
    },
    then: (resolve, reject) => executeQuery().then(resolve, reject),
  };

  async function executeDelete() {
    mockOperationsLog.push({ type: 'delete_execute', table: tableName, clientType, filters });

    if (tableName === 'batch_mentors') {
      if (mockBatchMentorsDeleteThrows) throw mockBatchMentorsDeleteThrows;
      if (mockBatchMentorsDeleteError) {
        return { data: null, error: mockBatchMentorsDeleteError };
      }
    }

    if (tableName === 'batch_mentors') {
      mockBatchMentorsTable = mockBatchMentorsTable.filter(item => {
        let matches = true;
        for (const f of filters) {
          if (f.type === 'eq' && item[f.col] !== f.val) matches = false;
          if (f.type === 'in' && (!Array.isArray(f.vals) || !f.vals.includes(item[f.col]))) matches = false;
        }
        return !matches; // keep items that do NOT match delete filter
      });
    }

    return { data: null, error: null };
  }

  async function executeInsert(records) {
    mockOperationsLog.push({ type: 'insert_execute', table: tableName, clientType, records });

    if (tableName === 'batch_mentors') {
      if (mockBatchMentorsInsertThrows) throw mockBatchMentorsInsertThrows;
      if (mockBatchMentorsInsertError) {
        return { data: null, error: mockBatchMentorsInsertError };
      }
    }

    const recs = Array.isArray(records) ? records : [records];
    for (const r of recs) {
      if (tableName === 'batch_mentors') {
        // DB unique baseline simulation: UNIQUE (mentor_id, batch_id)
        const duplicate = mockBatchMentorsTable.some(
          existing => existing.mentor_id === r.mentor_id && existing.batch_id === r.batch_id
        );
        if (duplicate) {
          return {
            data: null,
            error: {
              code: '23505',
              message: 'duplicate key value violates unique constraint "batch_mentors_mentor_id_batch_id_key"',
            },
          };
        }
        mockBatchMentorsTable.push({
          id: `bm-${++mockBatchMentorIdCounter}`,
          mentor_id: r.mentor_id,
          batch_id: r.batch_id,
        });
      }
    }

    return { data: recs, error: null };
  }

  async function executeQuery() {
    mockOperationsLog.push({ type: 'select_query', table: tableName, clientType, filters });

    if (tableName === 'batch_mentors') {
      if (mockBatchMentorsReadThrows) throw mockBatchMentorsReadThrows;
      if (mockBatchMentorsReadError) {
        return {
          data: mockBatchMentorsReadOverrideActive ? mockBatchMentorsReadDataOverride : null,
          error: mockBatchMentorsReadError,
        };
      }
      if (mockBatchMentorsReadOverrideActive) {
        return { data: mockBatchMentorsReadDataOverride, error: null };
      }
    }

    let rows = [];
    if (tableName === 'users') {
      rows = Object.values(mockUsersTable);
    } else if (tableName === 'batch_mentors') {
      rows = [...mockBatchMentorsTable];
    }

    const filtered = rows.filter(item => {
      for (const f of filters) {
        if (f.type === 'eq' && item[f.col] !== f.val) return false;
        if (f.type === 'in' && (!Array.isArray(f.vals) || !f.vals.includes(item[f.col]))) return false;
      }
      return true;
    });

    const mapped = filtered.map(item => {
      if (selectedFields === 'batch_id') {
        return { batch_id: item.batch_id };
      }
      return { ...item };
    });

    return { data: mapped, error: null };
  }

  return chain;
}

// 4. Mock Supabase Clients
const mockSessionSupabase = {
  auth: {
    getUser: async () => {
      if (mockSessionAuthError) return { data: { user: null }, error: mockSessionAuthError };
      return { data: { user: mockSessionUser }, error: null };
    },
  },
  from: (table) => createQueryChain(table, 'session'),
};

const mockAdminSupabase = {
  from: (table) => createQueryChain(table, 'admin'),
};

// 5. Intercept module resolution with explicit allowlist
const ALLOWED_IMPORT_EXACT = new Set([
  'server-only',
  '@/utils/supabase/server',
  '@/utils/supabase/admin',
  '@/lib/account-setup-email.server',
  '@/utils/logger-actions',
]);

const origResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  if (ALLOWED_IMPORT_EXACT.has(request)) {
    return 'mock-' + request.replace(/[@/]/g, '-');
  }
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..');
    const rel = request.slice(2);
    if (rel === 'utils/marketing-admin-auth') {
      const absPath = path.resolve(rootDir, 'src', rel);
      return origResolve.call(this, absPath, parent, isMain, options);
    }
    throw new Error(`STRICT POLICY VIOLATION: untrusted internal import '${request}'`);
  }
  if (request.startsWith('.') || path.isAbsolute(request)) {
    return origResolve.call(this, request, parent, isMain, options);
  }
  if (request.startsWith('node:') || ['assert', 'path', 'fs', 'module', 'typescript'].includes(request)) {
    return origResolve.call(this, request, parent, isMain, options);
  }
  throw new Error(`STRICT POLICY VIOLATION: unexpected third-party or network import '${request}'`);
};

require.cache['mock---lib-account-setup-email.server'] = { loaded: true, exports: {} };
require.cache['mock-server-only'] = {
  id: 'mock-server-only',
  filename: 'mock-server-only',
  loaded: true,
  exports: {},
};

require.cache['mock---utils-supabase-server'] = {
  id: 'mock---utils-supabase-server',
  filename: 'mock---utils-supabase-server',
  loaded: true,
  exports: {
    createClient: async () => mockSessionSupabase,
  },
};

require.cache['mock---utils-supabase-admin'] = {
  id: 'mock---utils-supabase-admin',
  filename: 'mock---utils-supabase-admin',
  loaded: true,
  exports: {
    createAdminClient: () => {
      mockAdminClientInvoked = true;
      return mockAdminSupabase;
    },
  },
};

require.cache['mock---utils-logger-actions'] = {
  id: 'mock---utils-logger-actions',
  filename: 'mock---utils-logger-actions',
  loaded: true,
  exports: {
    logAction: async (role, action, details, metadata) => {
      mockOperationsLog.push({ type: 'log_action', metadata });
      mockLogActionCalls.push({ role, action, details, metadata });
      return { success: true };
    },
  },
};

// 6. Import production implementations
const usersActions = require('../src/app/(lms)/(dashboard)/admin/users/actions');
const mentorsActions = require('../src/app/(lms)/(dashboard)/admin/mentors/actions');

const ACTION_UNDER_TEST = [
  { name: 'admin/users/actions.assignBatchesToMentor', fn: usersActions.assignBatchesToMentor },
  { name: 'admin/mentors/actions.assignBatchesToMentor', fn: mentorsActions.assignBatchesToMentor },
];

// Helper to seed assignments
function seedBatchMentors(entries) {
  mockBatchMentorsTable = entries.map(e => ({
    id: `bm-${++mockBatchMentorIdCounter}`,
    mentor_id: e.mentor_id,
    batch_id: e.batch_id,
  }));
}

// ---------------------------------------------------------------------------
// SUITE 1: Caller Authorization Gate
// ---------------------------------------------------------------------------
test('SUITE 1: Caller Authorization Gate', async (t) => {
  for (const { name, fn } of ACTION_UNDER_TEST) {
    await t.test(`${name}: anonymous caller is denied before elevation`, async () => {
      resetMockState();
      mockSessionUser = null;

      const res = await fn('mentor-1', ['batch-1']);
      assert.equal(res.success, false);
      assert.equal(mockAdminClientInvoked, false);
      assert.equal(mockBatchMentorsTable.length, 0);
      assert.equal(mockLogActionCalls.length, 0);
    });

    await t.test(`${name}: non-admin caller (siswa) is denied before elevation`, async () => {
      resetMockState();
      mockSessionUser = { id: 'siswa-1', email: 'siswa@e17course.test' };
      mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa', email: 'siswa@e17course.test' };

      const res = await fn('mentor-1', ['batch-1']);
      assert.equal(res.success, false);
      assert.equal(mockAdminClientInvoked, false);
      assert.equal(mockBatchMentorsTable.length, 0);
      assert.equal(mockLogActionCalls.length, 0);
    });

    await t.test(`${name}: non-admin caller (mentor) is denied before elevation`, async () => {
      resetMockState();
      mockSessionUser = { id: 'mentor-caller', email: 'mentor@e17course.test' };
      mockUsersTable['mentor-caller'] = { id: 'mentor-caller', role: 'mentor', email: 'mentor@e17course.test' };

      const res = await fn('mentor-1', ['batch-1']);
      assert.equal(res.success, false);
      assert.equal(mockAdminClientInvoked, false);
      assert.equal(mockBatchMentorsTable.length, 0);
      assert.equal(mockLogActionCalls.length, 0);
    });

    await t.test(`${name}: session auth error fails closed before elevation`, async () => {
      resetMockState();
      mockSessionAuthError = new Error('Auth session expired');

      const res = await fn('mentor-1', ['batch-1']);
      assert.equal(res.success, false);
      assert.equal(mockAdminClientInvoked, false);
      assert.equal(mockBatchMentorsTable.length, 0);
      assert.equal(mockLogActionCalls.length, 0);
    });
  }
});

// ---------------------------------------------------------------------------
// SUITE 2: Runtime Argument Validation
// ---------------------------------------------------------------------------
test('SUITE 2: Runtime Argument Validation', async (t) => {
  for (const { name, fn } of ACTION_UNDER_TEST) {
    const invalidMentorIds = [
      { label: 'null', val: null },
      { label: 'undefined', val: undefined },
      { label: 'number', val: 123 },
      { label: 'empty string', val: '' },
      { label: 'blank whitespace string', val: '   ' },
      { label: 'object', val: {} },
    ];

    for (const { label, val } of invalidMentorIds) {
      await t.test(`${name}: rejects invalid mentorId (${label}) before elevation or writes`, async () => {
        resetMockState();
        seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);

        const res = await fn(val, ['batch-1']);
        assert.equal(res.success, false);
        assert.equal(mockAdminClientInvoked, false);
        assert.equal(mockBatchMentorsTable.length, 1);
        assert.equal(mockLogActionCalls.length, 0);
      });
    }

    const invalidBatchIdArrays = [
      { label: 'null', val: null },
      { label: 'undefined', val: undefined },
      { label: 'primitive string', val: 'batch-1' },
      { label: 'primitive number', val: 999 },
      { label: 'plain object', val: { '0': 'batch-1' } },
    ];

    for (const { label, val } of invalidBatchIdArrays) {
      await t.test(`${name}: rejects non-array batchIds (${label}) before elevation or writes`, async () => {
        resetMockState();
        seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);

        const res = await fn('mentor-1', val);
        assert.equal(res.success, false);
        assert.equal(mockAdminClientInvoked, false);
        assert.equal(mockBatchMentorsTable.length, 1);
        assert.equal(mockLogActionCalls.length, 0);
      });
    }

    const invalidBatchElements = [
      { label: 'null element', val: ['batch-1', null] },
      { label: 'undefined element', val: [undefined] },
      { label: 'number element', val: ['batch-1', 42] },
      { label: 'empty string element', val: [''] },
      { label: 'blank whitespace element', val: ['batch-1', '   '] },
      { label: 'object element', val: [{}] },
    ];

    for (const { label, val } of invalidBatchElements) {
      await t.test(`${name}: rejects array with ${label} before elevation or writes`, async () => {
        resetMockState();
        seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);

        const res = await fn('mentor-1', val);
        assert.equal(res.success, false);
        assert.equal(mockAdminClientInvoked, false);
        assert.equal(mockBatchMentorsTable.length, 1);
        assert.equal(mockLogActionCalls.length, 0);
      });
    }

    await t.test(`${name}: rejects duplicate batch IDs in desired input without mutation`, async () => {
      resetMockState();
      seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);

      const res = await fn('mentor-1', ['batch-1', 'batch-2', 'batch-1']);
      assert.equal(res.success, false);
      assert.equal(mockAdminClientInvoked, false);
      assert.equal(mockBatchMentorsTable.length, 1);
      assert.equal(mockLogActionCalls.length, 0);
    });
  }
});

// ---------------------------------------------------------------------------
// SUITE 3: Initial Read Failure & Error Dominance
// ---------------------------------------------------------------------------
test('SUITE 3: Initial Read Failure & Error Dominance', async (t) => {
  t.afterEach(() => {
    assert.deepEqual(mockOperationsLog.filter(op => ['delete_execute', 'insert_execute'].includes(op.type)), []);
  });
  for (const { name, fn } of ACTION_UNDER_TEST) {
    await t.test(`${name}: read error halts execution with zero writes and zero logAction`, async () => {
      resetMockState();
      seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);
      mockBatchMentorsReadError = { message: 'Database connection timeout' };

      const res = await fn('mentor-1', ['batch-2']);
      assert.equal(res.success, false);
      assert.match(res.message, /Database connection timeout|Gagal membaca penugasan batch saat ini/);
      assert.equal(mockBatchMentorsTable.length, 1);
      assert.equal(mockBatchMentorsTable[0].batch_id, 'batch-1');
      assert.equal(mockLogActionCalls.length, 0);
    });

    await t.test(`${name}: read error with contaminated data fails closed (error dominates data)`, async () => {
      resetMockState();
      seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);
      mockBatchMentorsReadError = { message: 'Partial fetch failure' };
      mockBatchMentorsReadOverrideActive = true;
      mockBatchMentorsReadDataOverride = [{ batch_id: 'batch-1' }];

      const res = await fn('mentor-1', ['batch-2']);
      assert.equal(res.success, false);
      assert.equal(mockBatchMentorsTable.length, 1);
      assert.equal(mockBatchMentorsTable[0].batch_id, 'batch-1');
      assert.equal(mockLogActionCalls.length, 0);
    });

    await t.test(`${name}: thrown exception during read fails closed with zero writes and zero logAction`, async () => {
      resetMockState();
      seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);
      mockBatchMentorsReadThrows = new Error('Socket abruptly closed');

      const res = await fn('mentor-1', ['batch-2']);
      assert.equal(res.success, false);
      assert.match(res.message, /Socket abruptly closed|Terjadi kesalahan/);
      assert.equal(mockBatchMentorsTable.length, 1);
      assert.equal(mockBatchMentorsTable[0].batch_id, 'batch-1');
      assert.equal(mockLogActionCalls.length, 0);
    });

    await t.test(`${name}: read failure with desired [] MUST NOT delete existing assignments`, async () => {
      resetMockState();
      seedBatchMentors([
        { mentor_id: 'mentor-1', batch_id: 'batch-1' },
        { mentor_id: 'mentor-1', batch_id: 'batch-2' },
      ]);
      mockBatchMentorsReadError = { message: 'Replica read lag' };

      // Caller requests explicit clear-all ([]), but read fails
      const res = await fn('mentor-1', []);
      assert.equal(res.success, false);
      // Assignments must remain completely intact!
      assert.equal(mockBatchMentorsTable.length, 2);
      assert.equal(mockLogActionCalls.length, 0);
    });
  }
});

// ---------------------------------------------------------------------------
// SUITE 4: Malformed Database Read Shape Fail-Closed Matrix
// ---------------------------------------------------------------------------
test('SUITE 4: Malformed Database Read Shape Fail-Closed Matrix', async (t) => {
  t.afterEach(() => {
    assert.deepEqual(mockOperationsLog.filter(op => ['delete_execute', 'insert_execute'].includes(op.type)), []);
  });
  for (const { name, fn } of ACTION_UNDER_TEST) {
    const malformedShapes = [
      { label: 'null data', val: null },
      { label: 'undefined data', val: undefined },
      { label: 'string primitive', val: 'batch-1' },
      { label: 'number primitive', val: 42 },
      { label: 'single object instead of array', val: { batch_id: 'batch-1' } },
      { label: 'array with null row', val: [null] },
      { label: 'array with nested array row', val: [['batch-1']] },
      { label: 'array with row missing batch_id', val: [{}] },
      { label: 'array with row having number batch_id', val: [{ batch_id: 123 }] },
      { label: 'array with row having empty batch_id', val: [{ batch_id: '' }] },
      { label: 'array with row having blank batch_id', val: [{ batch_id: '   ' }] },
      { label: 'array with duplicate batch_id in database', val: [{ batch_id: 'b1' }, { batch_id: 'b1' }] },
    ];

    for (const { label, val } of malformedShapes) {
      await t.test(`${name}: fail closed on malformed DB shape (${label}) without writes or logAction`, async () => {
        resetMockState();
        seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'batch-1' }]);
        mockBatchMentorsReadOverrideActive = true;
        mockBatchMentorsReadDataOverride = val;

        const res = await fn('mentor-1', ['batch-2']);
        assert.equal(res.success, false);
        assert.equal(mockBatchMentorsTable.length, 1);
        assert.equal(mockBatchMentorsTable[0].batch_id, 'batch-1');
        assert.equal(mockLogActionCalls.length, 0);
      });
    }
  }
});

// ---------------------------------------------------------------------------
// SUITE 5: Diff Mutations & Non-Destructive State Transitions
// ---------------------------------------------------------------------------
test('SUITE 5: Diff Mutations & Non-Destructive State Transitions', async (t) => {
  for (const { name, fn } of ACTION_UNDER_TEST) {
    await t.test(`${name}: genuine [] in DB + [] desired is valid no-op (zero writes executed)`, async () => {
      resetMockState();
      seedBatchMentors([]); // empty DB

      const res = await fn('mentor-1', []);
      assert.equal(res.success, true);
      assert.equal(mockBatchMentorsTable.length, 0);

      const deleteOps = mockOperationsLog.filter(o => o.type === 'delete_execute');
      const insertOps = mockOperationsLog.filter(o => o.type === 'insert_execute');
      assert.equal(deleteOps.length, 0, 'No delete executed');
      assert.equal(insertOps.length, 0, 'No insert executed');
      assert.equal(mockLogActionCalls.length, 1);
    });

    await t.test(`${name}: genuine [] in DB + desired ['b1', 'b2'] results in insert only`, async () => {
      resetMockState();
      seedBatchMentors([]);

      const res = await fn('mentor-1', ['b1', 'b2']);
      assert.equal(res.success, true);
      assert.equal(mockBatchMentorsTable.length, 2);
      assert.deepEqual(
        mockBatchMentorsTable.map(r => r.batch_id).sort(),
        ['b1', 'b2']
      );

      const deleteOps = mockOperationsLog.filter(o => o.type === 'delete_execute');
      const insertOps = mockOperationsLog.filter(o => o.type === 'insert_execute');
      assert.equal(deleteOps.length, 0, 'No delete executed');
      assert.equal(insertOps.length, 1, 'Exactly one insert executed');
      assert.equal(mockLogActionCalls.length, 1);
    });

    await t.test(`${name}: existing assignments + desired [] results in delete only (clear all)`, async () => {
      resetMockState();
      seedBatchMentors([
        { mentor_id: 'mentor-1', batch_id: 'b1' },
        { mentor_id: 'mentor-1', batch_id: 'b2' },
      ]);

      const res = await fn('mentor-1', []);
      assert.equal(res.success, true);
      assert.equal(mockBatchMentorsTable.length, 0);

      const deleteOps = mockOperationsLog.filter(o => o.type === 'delete_execute');
      const insertOps = mockOperationsLog.filter(o => o.type === 'insert_execute');
      assert.equal(deleteOps.length, 1, 'Exactly one delete executed');
      assert.equal(insertOps.length, 0, 'No insert executed');
      assert.equal(mockLogActionCalls.length, 1);
    });

    await t.test(`${name}: same-set desired IDs executes zero writes (no-op)`, async () => {
      resetMockState();
      seedBatchMentors([
        { mentor_id: 'mentor-1', batch_id: 'b1' },
        { mentor_id: 'mentor-1', batch_id: 'b2' },
      ]);

      const res = await fn('mentor-1', ['b2', 'b1']);
      assert.equal(res.success, true);
      assert.equal(mockBatchMentorsTable.length, 2);

      const deleteOps = mockOperationsLog.filter(o => o.type === 'delete_execute');
      const insertOps = mockOperationsLog.filter(o => o.type === 'insert_execute');
      assert.equal(deleteOps.length, 0, 'No delete executed on same-set');
      assert.equal(insertOps.length, 0, 'No insert executed on same-set');
      assert.equal(mockLogActionCalls.length, 1);
    });

    await t.test(`${name}: diff mutates only changed IDs and isolates target mentor from other mentors`, async () => {
      resetMockState();
      seedBatchMentors([
        { mentor_id: 'mentor-1', batch_id: 'b1' },
        { mentor_id: 'mentor-1', batch_id: 'b2' },
        { mentor_id: 'mentor-2', batch_id: 'b1' },
        { mentor_id: 'mentor-2', batch_id: 'b3' },
      ]);

      // mentor-1 transitions from ['b1', 'b2'] to ['b2', 'b4']
      // toRemove: ['b1'], toAdd: ['b4'], retained: ['b2']
      const res = await fn('mentor-1', ['b2', 'b4']);
      assert.equal(res.success, true);

      // Verify mentor-1 final assignments
      const mentor1Assignments = mockBatchMentorsTable
        .filter(r => r.mentor_id === 'mentor-1')
        .map(r => r.batch_id)
        .sort();
      assert.deepEqual(mentor1Assignments, ['b2', 'b4']);

      // Verify mentor-2 assignments remain COMPLETELY untouched
      const mentor2Assignments = mockBatchMentorsTable
        .filter(r => r.mentor_id === 'mentor-2')
        .map(r => r.batch_id)
        .sort();
      assert.deepEqual(mentor2Assignments, ['b1', 'b3']);

      // Verify targeted delete filters
      const deleteOp = mockOperationsLog.find(o => o.type === 'delete_execute');
      assert.ok(deleteOp, 'Delete operation was recorded');
      assert.deepEqual(
        deleteOp.filters,
        [
          { type: 'eq', col: 'mentor_id', val: 'mentor-1' },
          { type: 'in', col: 'batch_id', vals: ['b1'] },
        ]
      );

      // Verify targeted insert payload
      const insertOp = mockOperationsLog.find(o => o.type === 'insert_execute');
      assert.ok(insertOp, 'Insert operation was recorded');
      assert.deepEqual(insertOp.records, [{ mentor_id: 'mentor-1', batch_id: 'b4' }]);

      assert.equal(mockLogActionCalls.length, 1);
      assert.equal(mockLogActionCalls[0].metadata.target_id, 'mentor-1');
    });
  }
});

// ---------------------------------------------------------------------------
// SUITE 6: Mutation Failure Propagation & Non-Atomic Partial State Reality
// ---------------------------------------------------------------------------
test('SUITE 6: Mutation Failure Propagation & Non-Atomic Partial State Reality', async (t) => {
  for (const { name, fn } of ACTION_UNDER_TEST) {
    await t.test(`${name}: delete failure stops before insert and avoids logAction`, async () => {
      resetMockState();
      seedBatchMentors([
        { mentor_id: 'mentor-1', batch_id: 'b1' },
      ]);
      mockBatchMentorsDeleteError = { message: 'Row lock contention on delete' };

      // Transition from ['b1'] to ['b2'] (requires delete 'b1' then insert 'b2')
      const res = await fn('mentor-1', ['b2']);
      assert.equal(res.success, false);
      assert.match(res.message, /Row lock contention on delete|Terjadi kesalahan/);

      // Insert must NOT have executed
      const insertOps = mockOperationsLog.filter(o => o.type === 'insert_execute');
      assert.equal(insertOps.length, 0, 'Insert must not execute after delete failure');

      // State remains unchanged
      assert.equal(mockBatchMentorsTable.length, 1);
      assert.equal(mockBatchMentorsTable[0].batch_id, 'b1');
      assert.equal(mockLogActionCalls.length, 0, 'logAction not called on failure');
    });

    await t.test(`${name}: insert failure after delete acknowledges partial state without claiming rollback`, async () => {
      resetMockState();
      seedBatchMentors([
        { mentor_id: 'mentor-1', batch_id: 'b1' },
      ]);
      mockBatchMentorsInsertError = { message: 'Foreign key constraint violated on insert' };

      // Transition from ['b1'] to ['b2']
      const res = await fn('mentor-1', ['b2']);
      assert.equal(res.success, false);
      assert.match(res.message, /Foreign key constraint violated on insert|Terjadi kesalahan/);

      // Delete completed before insert failed: partial state acknowledged without false rollback
      assert.equal(mockBatchMentorsTable.length, 0, 'Delete occurred and was not rolled back');
      assert.equal(mockLogActionCalls.length, 0, 'logAction not called when insert fails');
    });

    await t.test(`${name}: operation order ensures logAction is only called on complete success`, async () => {
      resetMockState();
      seedBatchMentors([{ mentor_id: 'mentor-1', batch_id: 'b1' }]);

      // Successful change
      const res = await fn('mentor-1', ['b1', 'b2']);
      assert.equal(res.success, true);
      assert.equal(mockLogActionCalls.length, 1);

      // Verify order in operations log: select -> insert -> logAction (end)
      const selectIdx = mockOperationsLog.findIndex(o => o.type === 'select_query' && o.table === 'batch_mentors');
      const insertIdx = mockOperationsLog.findIndex(o => o.type === 'insert_execute');
      const logIdx = mockOperationsLog.findIndex(o => o.type === 'log_action');
      assert.ok(selectIdx >= 0 && selectIdx < insertIdx, 'Assignment read happens before insert');
      assert.ok(insertIdx < logIdx, 'Audit logging happens after insert');
    });
  }
});
