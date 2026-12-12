/**
 * tests/bulk-import-read-safety.test.cjs
 * Offline Behavior & Receipt Safety Tests for processBulkImport (Item 13 P13-C2a–C2d)
 *
 * Verifies that:
 * 1. Unprivileged callers (anonymous, non-admin) and session auth failures fail closed before elevation or writes.
 * 2. Preflight batch validation rejects invalid tiers, invalid batchIds, and empty student lists before writes.
 * 3. Batch preflight queries fail closed on DB errors, contaminated data (error+data), malformed receipts, or throws.
 * 4. Initial job creation checks error FIRST (including error+data), verifies single non-array receipt with non-empty id,
 *    catches thrown exceptions to BulkImportResult failure, and does not enter student loop or execute final job update.
 * 5. User lookup switches from .single to .maybeSingle, checks error FIRST, requires explicit error:null envelope,
 *    and fails closed on DB errors, contaminated data, malformed receipts, missing error, falsy error, or throws without Auth creation.
 * 6. Valid existing users reuse canonical id without invoking Auth.createUser.
 * 7. Auth.createUser validates error first, validates user receipt minimally, and catches throws.
 * 8. Enrollment lookup uses .maybeSingle, checks error FIRST, requires explicit error:null envelope,
 *    treats genuine absence (data:null, error:null) as insert trigger, detects existing enrollment as 'Siswa sudah terdaftar di batch ini.',
 *    and fails closed on malformed shapes/errors without insert or promotion.
 * 9. Individual student rows are validated before lookup/Auth: non-array object, non-blank email, non-blank full_name.
 *    Invalid rows fail closed safely with fictional emails (no secrets leaked) and do not halt subsequent valid rows.
 * 10. Mixed batches report honest counts (successCount, failureCount, existingUserCount, logDetails) and isolate row failures.
 * 11. C2b supersedes the old final-job contract: malformed/error/lost receipts return structured unconfirmed results.
 * 12. Staff roles (admin, mentor) are protected from being clobbered by role promotion via .is('role', null).
 * 13. Cardinality: .single enforces exactly 1 row; .maybeSingle returns PGRST116 for >1 rows and {data:null, error:null} for 0 rows.
 * 14. Harness enforces strict table allowlist and denies session writes.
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
let mockEnrollmentsTable = {};
let mockBatchesTable = {};
let mockBulkImportJobsTable = {};
let mockAdminClientInvoked = false;
let mockAuthAdminCreatedUsers = [];
let mockOperationsLog = [];
let mockInsertId = 0;

// Fault injection hooks
let mockBatchPreflightError = null;
let mockBatchPreflightDataOverride = undefined;
let mockBatchPreflightThrows = null;

let mockJobInsertError = null;
let mockJobInsertDataOverride = undefined;
let mockJobInsertThrows = null;

let mockUserLookupEnvelopeOverride = { active: false, value: undefined };
let mockUserLookupEnvelopeFunc = null;
let mockUserLookupThrowsFunc = null;

let mockAuthCreateUserErrorFunc = null;
let mockAuthCreateUserDataOverrideFunc = null;
let mockAuthCreateUserThrowsFunc = null;

let mockEnrollLookupEnvelopeOverride = { active: false, value: undefined };
let mockEnrollLookupEnvelopeFunc = null;
let mockEnrollLookupThrowsFunc = null;

let mockEnrollInsertErrorFunc = null;
let mockEnrollInsertThrowsFunc = null;
let mockEnrollInsertReceiptOverride = { active: false, value: undefined };
let mockEnrollInsertThrowsAfterWrite = null;
let mockEnrollInsertZeroAffected = false;
let mockEnrollInsertCalls = [];

let mockRoleUpdateErrorFunc = null;
let mockRoleUpdateThrows = null;
let mockRoleUpdateThrowsFunc = null;
let mockRoleUpdateThrowsAfterWrite = null;
let mockRoleUpdateZeroAffected = false;
let mockRoleUpdateReceiptOverride = { active: false, value: undefined };
let mockRoleUpdateCalls = [];
let mockBeforeRoleUpdateHook = null;

let mockProfileLookupEnvelopeOverride = { active: false, value: undefined };
let mockProfileLookupEnvelopeFunc = null;
let mockProfileLookupThrows = null;
let mockProfileLookupThrowsFunc = null;
let mockProfileLookupCalls = [];

let mockFinalJobReceiptOverride = { active: false, value: undefined };
let mockFinalJobUpdateError = null;
let mockFinalJobUpdateThrows = null;
let mockFinalJobUpdateThrowsAfterWrite = null;
let mockFinalJobUpdateCalls = [];

function resetMockState() {
  mockSessionUser = { id: 'admin-actor-1', email: 'admin@e17course.test' };
  mockSessionAuthError = null;
  mockUsersTable = {
    'admin-actor-1': { id: 'admin-actor-1', role: 'admin', email: 'admin@e17course.test', full_name: 'Admin Actor' },
  };
  mockEnrollmentsTable = {};
  mockBatchesTable = {
    'batch-1': { id: 'batch-1', program_id: 'prog-1', name: 'Batch 1', status: 'aktif' }
  };
  mockBulkImportJobsTable = {};
  mockAdminClientInvoked = false;
  mockAuthAdminCreatedUsers = [];
  mockOperationsLog = [];
  mockInsertId = 0;

  mockBatchPreflightError = null;
  mockBatchPreflightDataOverride = undefined;
  mockBatchPreflightThrows = null;

  mockJobInsertError = null;
  mockJobInsertDataOverride = undefined;
  mockJobInsertThrows = null;

  mockUserLookupEnvelopeOverride = { active: false, value: undefined };
  mockUserLookupEnvelopeFunc = null;
  mockUserLookupThrowsFunc = null;

  mockAuthCreateUserErrorFunc = null;
  mockAuthCreateUserDataOverrideFunc = null;
  mockAuthCreateUserThrowsFunc = null;

  mockEnrollLookupEnvelopeOverride = { active: false, value: undefined };
  mockEnrollLookupEnvelopeFunc = null;
  mockEnrollLookupThrowsFunc = null;

  mockEnrollInsertErrorFunc = null;
  mockEnrollInsertThrowsFunc = null;
  mockEnrollInsertReceiptOverride = { active: false, value: undefined };
  mockEnrollInsertThrowsAfterWrite = null;
  mockEnrollInsertZeroAffected = false;
  mockEnrollInsertCalls = [];

  mockRoleUpdateErrorFunc = null;
  mockRoleUpdateThrows = null;
  mockRoleUpdateThrowsFunc = null;
  mockRoleUpdateThrowsAfterWrite = null;
  mockRoleUpdateZeroAffected = false;
  mockRoleUpdateReceiptOverride = { active: false, value: undefined };
  mockRoleUpdateCalls = [];
  mockBeforeRoleUpdateHook = null;

  mockProfileLookupEnvelopeOverride = { active: false, value: undefined };
  mockProfileLookupEnvelopeFunc = null;
  mockProfileLookupThrows = null;
  mockProfileLookupThrowsFunc = null;
  mockProfileLookupCalls = [];

  mockFinalJobReceiptOverride = { active: false, value: undefined };
  mockFinalJobUpdateError = null;
  mockFinalJobUpdateThrows = null;
  mockFinalJobUpdateThrowsAfterWrite = null;
  mockFinalJobUpdateCalls = [];
}

// 3. Harness Allowlist & Query Builder
const ALLOWED_TABLES = new Set(['batches', 'bulk_import_jobs', 'users', 'enrollments']);

function createQueryChain(tableName, clientType = 'session') {
  if (!ALLOWED_TABLES.has(tableName)) {
    throw new Error(`STRICT POLICY VIOLATION: unexpected table '${tableName}' queried!`);
  }

  let selectedFields = '*';
  let filters = [];
  let updateData = null;
  let updatePendingPromise = null;

  async function runUpdateOnce() {
    if (updateData && !updatePendingPromise) {
      updatePendingPromise = executeUpdate();
    }
    return updatePendingPromise;
  }

  const chain = {
    select: (fields) => {
      selectedFields = fields || '*';
      return chain;
    },
    eq: (col, val) => {
      filters.push({ type: 'eq', col, val });
      return chain;
    },
    is: (col, val) => {
      filters.push({ type: 'is', col, val });
      return chain;
    },
    order: () => chain,
    single: async () => {
      mockOperationsLog.push({ type: 'single', table: tableName, clientType, filters });
      return executeSingle();
    },
    maybeSingle: async () => {
      mockOperationsLog.push({ type: 'maybeSingle', table: tableName, clientType, filters });
      return executeMaybeSingle();
    },
    insert: (records) => {
      if (clientType === 'session') {
        throw new Error('STRICT SECURITY POLICY: session client is not permitted to perform inserts');
      }
      if (!['bulk_import_jobs', 'enrollments'].includes(tableName)) {
        throw new Error(`STRICT POLICY VIOLATION: unexpected insert into '${tableName}'`);
      }
      return executeInsert(records);
    },
    update: (patch) => {
      if (clientType === 'session') {
        throw new Error('STRICT SECURITY POLICY: session client is not permitted to perform updates');
      }
      if (!['bulk_import_jobs', 'users'].includes(tableName)) {
        throw new Error(`STRICT POLICY VIOLATION: unexpected update on '${tableName}'`);
      }
      updateData = patch;
      return chain;
    },
    then: (resolve, reject) => {
      if (updateData) {
        return runUpdateOnce().then(res => {
          if (tableName === 'bulk_import_jobs' && mockFinalJobReceiptOverride && mockFinalJobReceiptOverride.active) {
            return mockFinalJobReceiptOverride.value;
          }
          return res;
        }).then(resolve, reject);
      }
      return executeQuery().then(resolve, reject);
    }
  };

  async function executeSingle() {
    if (tableName === 'batches') {
      if (mockBatchPreflightThrows) throw mockBatchPreflightThrows;
      if (mockBatchPreflightError !== null || mockBatchPreflightDataOverride !== undefined) {
        return {
          data: mockBatchPreflightDataOverride !== undefined ? mockBatchPreflightDataOverride : null,
          error: mockBatchPreflightError,
        };
      }
    }

    if (updateData) {
      const updateRes = await runUpdateOnce();
      if (tableName === 'bulk_import_jobs' && mockFinalJobReceiptOverride && mockFinalJobReceiptOverride.active) {
        return mockFinalJobReceiptOverride.value;
      }
      if (updateRes.error) return { data: null, error: updateRes.error };
      if (!updateRes.data || updateRes.data.length !== 1) {
        return {
          data: null,
          error: { code: 'PGRST116', message: `JSON object requested, multiple (or no) rows returned in ${tableName}` }
        };
      }
      return { data: updateRes.data[0], error: null };
    }

    if (tableName === 'users' && clientType === 'admin' && !updateData) {
      const idFilter = filters.find(f => f.type === 'eq' && f.col === 'id');
      const hasEmailFilter = filters.some(f => f.type === 'eq' && f.col === 'email');
      if (idFilter && !hasEmailFilter) {
        const targetUserId = idFilter.val;
        mockProfileLookupCalls.push({ userId: targetUserId, filters: [...filters], selectedFields });

        if (mockProfileLookupThrows) {
          throw mockProfileLookupThrows;
        }
        if (mockProfileLookupThrowsFunc) {
          const thrown = mockProfileLookupThrowsFunc(targetUserId);
          if (thrown) throw thrown;
        }
        if (mockProfileLookupEnvelopeOverride && mockProfileLookupEnvelopeOverride.active) {
          const ovr = typeof mockProfileLookupEnvelopeOverride.value === 'function'
            ? mockProfileLookupEnvelopeOverride.value(targetUserId, selectedFields)
            : mockProfileLookupEnvelopeOverride.value;
          return ovr;
        }
        if (mockProfileLookupEnvelopeFunc) {
          const custom = mockProfileLookupEnvelopeFunc(targetUserId, selectedFields);
          if (custom !== undefined) return custom;
        }
      }
    }

    const res = await executeQuery();
    if (res.error) return { data: null, error: res.error };
    if (!res.data || res.data.length !== 1) {
      return {
        data: null,
        error: { code: 'PGRST116', message: `JSON object requested, multiple (or no) rows returned in ${tableName}` }
      };
    }
    const singleRow = res.data[0];
    let projected = { ...singleRow };
    if (selectedFields && selectedFields !== '*') {
      projected = {};
      const cols = selectedFields.split(',').map(s => s.trim()).filter(Boolean);
      for (const col of cols) {
        projected[col] = singleRow[col];
      }
    }
    return { data: projected, error: null };
  }

  async function executeMaybeSingle() {
    if (tableName === 'users' && !updateData) {
      const emailFilter = filters.find(f => f.type === 'eq' && f.col === 'email');
      const email = emailFilter ? emailFilter.val : null;
      if (mockUserLookupThrowsFunc) {
        const thrown = mockUserLookupThrowsFunc(email);
        if (thrown) throw thrown;
      }
      if (mockUserLookupEnvelopeOverride && mockUserLookupEnvelopeOverride.active) {
        return mockUserLookupEnvelopeOverride.value;
      }
      if (mockUserLookupEnvelopeFunc) {
        const custom = mockUserLookupEnvelopeFunc(email);
        if (custom !== undefined) return custom;
      }
    }

    if (tableName === 'enrollments' && !updateData) {
      const userFilter = filters.find(f => f.type === 'eq' && f.col === 'user_id');
      const batchFilter = filters.find(f => f.type === 'eq' && f.col === 'batch_id');
      const userId = userFilter ? userFilter.val : null;
      const batchId = batchFilter ? batchFilter.val : null;
      if (mockEnrollLookupThrowsFunc) {
        const thrown = mockEnrollLookupThrowsFunc(userId, batchId);
        if (thrown) throw thrown;
      }
      if (mockEnrollLookupEnvelopeOverride && mockEnrollLookupEnvelopeOverride.active) {
        return mockEnrollLookupEnvelopeOverride.value;
      }
      if (mockEnrollLookupEnvelopeFunc) {
        const custom = mockEnrollLookupEnvelopeFunc(userId, batchId);
        if (custom !== undefined) return custom;
      }
    }

    if (updateData) {
      const updateRes = await runUpdateOnce();
      if (tableName === 'bulk_import_jobs' && mockFinalJobReceiptOverride && mockFinalJobReceiptOverride.active) {
        return mockFinalJobReceiptOverride.value;
      }
      if (updateRes.error) return { data: null, error: updateRes.error };
      if (!updateRes.data || updateRes.data.length === 0) {
        return { data: null, error: null };
      }
      if (updateRes.data.length > 1) {
        return {
          data: null,
          error: { code: 'PGRST116', message: `Results contain ${updateRes.data.length} rows, application requested at most one` }
        };
      }
      return { data: updateRes.data[0], error: null };
    }

    const res = await executeQuery();
    if (res.error) return { data: null, error: res.error };
    if (!res.data || res.data.length === 0) {
      return { data: null, error: null };
    }
    if (res.data.length > 1) {
      return {
        data: null,
        error: { code: 'PGRST116', message: `Results contain ${res.data.length} rows, application requested at most one` }
      };
    }
    return { data: res.data[0], error: null };
  }

  function executeInsert(records) {
    if (tableName === 'bulk_import_jobs') {
      mockOperationsLog.push({ type: 'insert', table: tableName, clientType, records });
      if (mockJobInsertThrows) throw mockJobInsertThrows;
      if (mockJobInsertError !== null || mockJobInsertDataOverride !== undefined) {
        const rawData = mockJobInsertDataOverride !== undefined ? mockJobInsertDataOverride : null;
        const rawError = mockJobInsertError;
        return {
          select: () => ({
            single: async () => ({ data: rawData, error: rawError }),
            maybeSingle: async () => ({ data: rawData, error: rawError }),
          }),
          then: (resolve) => resolve({ data: rawData, error: rawError })
        };
      }
    }

    if (tableName === 'enrollments') {
      let enrollSelectedFields = null;
      let cachedTerminalPromise = null;

      async function runEnrollTerminal(terminalType) {
        if (!cachedTerminalPromise) {
          cachedTerminalPromise = (async () => {
            mockOperationsLog.push({ type: 'insert', table: 'enrollments', clientType, records });
            mockEnrollInsertCalls.push({ records, selectedFields: enrollSelectedFields });

            // 1. Throw before write
            if (mockEnrollInsertThrowsFunc) {
              const thrown = mockEnrollInsertThrowsFunc(records);
              if (thrown) throw thrown;
            }

            // 2. Error before write
            if (mockEnrollInsertErrorFunc) {
              const err = mockEnrollInsertErrorFunc(records);
              if (err) {
                if (mockEnrollInsertReceiptOverride && mockEnrollInsertReceiptOverride.active) {
                  const ovr = typeof mockEnrollInsertReceiptOverride.value === 'function'
                    ? mockEnrollInsertReceiptOverride.value(records, enrollSelectedFields)
                    : mockEnrollInsertReceiptOverride.value;
                  return { isRawOverride: true, value: ovr };
                }
                return { isError: true, error: err };
              }
            }

            // 3. Genuine zero affected rows
            if (mockEnrollInsertZeroAffected) {
              if (mockEnrollInsertReceiptOverride && mockEnrollInsertReceiptOverride.active) {
                const ovr = typeof mockEnrollInsertReceiptOverride.value === 'function'
                  ? mockEnrollInsertReceiptOverride.value(records, enrollSelectedFields)
                  : mockEnrollInsertReceiptOverride.value;
                return { isRawOverride: true, value: ovr };
              }
              return { isZeroAffected: true };
            }

            // 4. Actual persistence to database mock
            const recs = Array.isArray(records) ? records : [records];
            const inserted = recs.map(r => ({ id: r.id || `gen-${++mockInsertId}`, ...r }));
            inserted.forEach(r => {
              mockEnrollmentsTable[r.id] = r;
            });

            // 5. Throw after write (lost receipt/transport drop)
            if (mockEnrollInsertThrowsAfterWrite) {
              throw mockEnrollInsertThrowsAfterWrite;
            }

            // 6. Raw receipt override after committed write
            if (mockEnrollInsertReceiptOverride && mockEnrollInsertReceiptOverride.active) {
              const ovr = typeof mockEnrollInsertReceiptOverride.value === 'function'
                ? mockEnrollInsertReceiptOverride.value(inserted[0], enrollSelectedFields)
                : mockEnrollInsertReceiptOverride.value;
              return { isRawOverride: true, value: ovr };
            }

            return { isSuccess: true, inserted };
          })();
        }

        const opResult = await cachedTerminalPromise;

        if (opResult && opResult.isRawOverride) {
          return opResult.value;
        }

        if (opResult && opResult.isError) {
          return { data: null, error: opResult.error };
        }

        if (opResult && opResult.isZeroAffected) {
          if (terminalType === 'single') {
            return { data: null, error: { code: 'PGRST116', message: 'The result contains 0 rows' } };
          }
          if (terminalType === 'maybeSingle') {
            return { data: null, error: null };
          }
          // Direct await (thenable)
          return { data: enrollSelectedFields ? [] : null, error: null };
        }

        const inserted = (opResult && opResult.inserted) || [];
        let projectedRows = inserted;
        if (enrollSelectedFields && enrollSelectedFields !== '*') {
          const cols = enrollSelectedFields.split(',').map(s => s.trim()).filter(Boolean);
          projectedRows = inserted.map(rec => {
            const p = {};
            for (const c of cols) {
              p[c] = rec[c];
            }
            return p;
          });
        }

        if (terminalType === 'single') {
          if (projectedRows.length === 1) {
            return { data: projectedRows[0], error: null };
          }
          return {
            data: null,
            error: {
              code: 'PGRST116',
              message: projectedRows.length === 0 ? 'The result contains 0 rows' : `Results contain ${projectedRows.length} rows, application requested at most one`
            }
          };
        }

        if (terminalType === 'maybeSingle') {
          if (projectedRows.length === 0) {
            return { data: null, error: null };
          }
          if (projectedRows.length === 1) {
            return { data: projectedRows[0], error: null };
          }
          return {
            data: null,
            error: { code: 'PGRST116', message: `Results contain ${projectedRows.length} rows, application requested at most one` }
          };
        }

        // Direct await (thenable without single/maybeSingle)
        if (!enrollSelectedFields) {
          return { data: null, error: null };
        }
        return { data: projectedRows, error: null };
      }

      const enrollChain = {
        select: (fields) => {
          enrollSelectedFields = fields || '*';
          return enrollChain;
        },
        single: () => runEnrollTerminal('single'),
        maybeSingle: () => runEnrollTerminal('maybeSingle'),
        then: (resolve, reject) => {
          return runEnrollTerminal('then').then(resolve, reject);
        }
      };

      return enrollChain;
    }

    // Job insert attempts were already logged above, including faulted requests.
    if (tableName !== 'bulk_import_jobs') {
      mockOperationsLog.push({ type: 'insert', table: tableName, clientType, records });
    }
    const recs = Array.isArray(records) ? records : [records];
    const inserted = recs.map(r => ({ id: r.id || `gen-${++mockInsertId}`, ...r }));
    inserted.forEach(r => {
      if (tableName === 'users') mockUsersTable[r.id] = r;
      if (tableName === 'bulk_import_jobs') mockBulkImportJobsTable[r.id] = r;
      if (tableName === 'batches') mockBatchesTable[r.id] = r;
    });

    return {
      select: () => ({
        single: async () => ({ data: inserted[0], error: null }),
        maybeSingle: async () => ({ data: inserted[0], error: null }),
      }),
      then: (resolve) => resolve({ data: inserted[0], error: null })
    };
  }

  async function executeUpdate() {
    mockOperationsLog.push({ type: 'update', table: tableName, clientType, updateData, filters });

    if (tableName === 'bulk_import_jobs') {
      const idFilter = filters.find(f => f.type === 'eq' && f.col === 'id');
      const targetJobId = idFilter ? idFilter.val : null;
      mockFinalJobUpdateCalls.push({ jobId: targetJobId, patch: updateData, filters: [...filters], selectedFields });

      if (mockFinalJobUpdateThrows) {
        throw mockFinalJobUpdateThrows;
      }
      if (mockFinalJobUpdateError) {
        return { data: null, error: mockFinalJobUpdateError };
      }

      const matchedJobIds = [];
      for (const id in mockBulkImportJobsTable) {
        const item = mockBulkImportJobsTable[id];
        let matches = true;
        for (const f of filters) {
          if (f.type === 'eq' && item[f.col] !== f.val) matches = false;
          if (f.type === 'is' && f.val === null && item[f.col] !== null) matches = false;
        }
        if (matches) {
          matchedJobIds.push(id);
        }
      }

      const updatedRows = [];
      for (const id of matchedJobIds) {
        Object.assign(mockBulkImportJobsTable[id], updateData);
        const fullRow = mockBulkImportJobsTable[id];
        let projected = { ...fullRow };
        if (selectedFields && selectedFields !== '*') {
          projected = {};
          const cols = selectedFields.split(',').map(s => s.trim()).filter(Boolean);
          for (const col of cols) {
            projected[col] = fullRow[col];
          }
        }
        updatedRows.push(projected);
      }

      if (mockFinalJobUpdateThrowsAfterWrite) {
        throw mockFinalJobUpdateThrowsAfterWrite;
      }

      return { data: updatedRows, error: null };
    }

    if (tableName === 'users') {
      const idFilter = filters.find(f => f.type === 'eq' && f.col === 'id');
      const userId = idFilter ? idFilter.val : null;

      mockRoleUpdateCalls.push({ userId, updateData, filters: [...filters], selectedFields });

      // Before-write simulation hook (e.g. concurrent role transition simulation)
      if (mockBeforeRoleUpdateHook) {
        mockBeforeRoleUpdateHook(userId, updateData);
      }

      // 1. Throw before write
      if (mockRoleUpdateThrows) {
        throw mockRoleUpdateThrows;
      }
      if (mockRoleUpdateThrowsFunc) {
        const thrown = mockRoleUpdateThrowsFunc(userId, updateData);
        if (thrown) throw thrown;
      }

      // 2. Error before write
      if (mockRoleUpdateErrorFunc) {
        const err = mockRoleUpdateErrorFunc(userId, updateData);
        if (err) {
          if (mockRoleUpdateReceiptOverride && mockRoleUpdateReceiptOverride.active) {
            const ovr = typeof mockRoleUpdateReceiptOverride.value === 'function'
              ? mockRoleUpdateReceiptOverride.value(userId, updateData, selectedFields)
              : mockRoleUpdateReceiptOverride.value;
            return ovr;
          }
          return { data: null, error: err };
        }
      }

      // 3. Match filters against mockUsersTable
      const matchedUserIds = [];
      for (const id in mockUsersTable) {
        const item = mockUsersTable[id];
        let matches = true;
        for (const f of filters) {
          if (f.type === 'eq' && item[f.col] !== f.val) matches = false;
          if (f.type === 'is' && f.val === null && item[f.col] !== null) matches = false;
        }
        if (matches) {
          matchedUserIds.push(id);
        }
      }

      const updatedRows = [];
      if (!mockRoleUpdateZeroAffected) {
        for (const id of matchedUserIds) {
          Object.assign(mockUsersTable[id], updateData);
          const fullRow = mockUsersTable[id];
          let projected = { ...fullRow };
          if (selectedFields && selectedFields !== '*') {
            projected = {};
            const cols = selectedFields.split(',').map(s => s.trim()).filter(Boolean);
            for (const col of cols) {
              projected[col] = fullRow[col];
            }
          }
          updatedRows.push(projected);
        }
      }

      // 4. Throw after write (lost receipt / transport drop)
      if (mockRoleUpdateThrowsAfterWrite) {
        throw mockRoleUpdateThrowsAfterWrite;
      }

      // 5. Raw receipt override after committed write
      if (mockRoleUpdateReceiptOverride && mockRoleUpdateReceiptOverride.active) {
        const ovr = typeof mockRoleUpdateReceiptOverride.value === 'function'
          ? mockRoleUpdateReceiptOverride.value(userId, updateData, selectedFields, updatedRows)
          : mockRoleUpdateReceiptOverride.value;
        return ovr;
      }

      return { data: updatedRows, error: null };
    }

    return { data: [], error: null };
  }

  async function executeQuery() {
    let rows = [];
    if (tableName === 'users') rows = Object.values(mockUsersTable);
    if (tableName === 'batches') rows = Object.values(mockBatchesTable);
    if (tableName === 'enrollments') rows = Object.values(mockEnrollmentsTable);
    if (tableName === 'bulk_import_jobs') rows = Object.values(mockBulkImportJobsTable);

    const filtered = rows.filter(item => {
      for (const f of filters) {
        if (f.type === 'eq' && item[f.col] !== f.val) return false;
        if (f.type === 'is' && f.val === null && item[f.col] !== null) return false;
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
    },
  },
  from: (table) => createQueryChain(table, 'session'),
};

const mockAdminSupabase = {
  auth: {
    admin: {
      createUser: async (payload) => {
        mockOperationsLog.push({ type: 'auth_create_user', payload });
        if (mockAuthCreateUserThrowsFunc) {
          const thrown = mockAuthCreateUserThrowsFunc(payload);
          if (thrown) throw thrown;
        }
        if (mockAuthCreateUserErrorFunc || mockAuthCreateUserDataOverrideFunc) {
          const err = mockAuthCreateUserErrorFunc ? mockAuthCreateUserErrorFunc(payload) : null;
          const ovr = mockAuthCreateUserDataOverrideFunc ? mockAuthCreateUserDataOverrideFunc(payload) : undefined;
          if (err !== null || ovr !== undefined) {
            return { data: ovr !== undefined ? ovr : null, error: err };
          }
        }
        const newId = `auth-user-${++mockInsertId}`;
        const userObj = { id: newId, email: payload.email, user_metadata: payload.user_metadata };
        mockAuthAdminCreatedUsers.push(userObj);
        // Also reflect into mockUsersTable as public profile trigger would
        mockUsersTable[newId] = { id: newId, email: payload.email, full_name: payload.user_metadata?.full_name, role: null };
        return { data: { user: userObj }, error: null };
      }
    }
  },
  from: (table) => createQueryChain(table, 'admin'),
};

// 5. Intercept module resolution with strict allowlist
const ALLOWED_PROJECT_FILES = new Set([
  path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/students/import/actions.ts'),
  path.resolve(__dirname, '../src/utils/marketing-admin-auth.ts'),
  path.resolve(__dirname, '../src/lib/access-tier.ts'),
]);

const ALLOWED_IMPORT_EXACT = new Set([
  'server-only',
  '@/utils/supabase/server',
  '@/utils/supabase/admin',
  '@/lib/account-setup-email.server',
]);

const origResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  if (ALLOWED_IMPORT_EXACT.has(request)) {
    return 'mock-' + request.replace(/[@/]/g, '-');
  }
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..');
    const rel = request.slice(2);
    if (rel === 'utils/marketing-admin-auth' || rel === 'lib/access-tier') {
      const absPath = path.resolve(rootDir, 'src', rel);
      return origResolve.call(this, absPath, parent, isMain, options);
    }
    throw new Error(`STRICT POLICY VIOLATION: untrusted internal import '${request}'`);
  }
  if (request.startsWith('.') || path.isAbsolute(request)) {
    const resolvedPath = path.resolve(parent && parent.filename ? path.dirname(parent.filename) : __dirname, request);
    // Exact authorized paths only; do not accept arbitrary prefix siblings or node_modules paths.
    for (const allowed of ALLOWED_PROJECT_FILES) {
      if (resolvedPath === allowed || `${resolvedPath}.ts` === allowed) {
        return origResolve.call(this, request, parent, isMain, options);
      }
    }
    throw new Error(`STRICT POLICY VIOLATION: untrusted project relative import '${request}'`);
  }
  if (request.startsWith('node:') || ['assert', 'path', 'fs', 'module', 'typescript'].includes(request)) {
    return origResolve.call(this, request, parent, isMain, options);
  }
  throw new Error(`STRICT POLICY VIOLATION: unexpected third-party or network import '${request}'`);
};

require.cache['mock---lib-account-setup-email.server'] = {
  loaded: true, exports: { sendAccountSetupEmail: async () => 'sent', accountSetupMessage: () => 'Akun dibuat.' }
};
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

// Load target Server Action
const actionPath = path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/students/import/actions.ts');
const { processBulkImport } = require(actionPath);

// ==============================================================================
// TEST SUITES
// ==============================================================================

test('SUITE 1: Caller Authorization & Input Validation Before Elevation or Job Creation', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('1.1 Anonymous caller is rejected before elevation or writes', async () => {
    mockSessionUser = null;
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /tidak terautentikasi|unauthorized/i);
    assert.strictEqual(mockAdminClientInvoked, false);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('1.2 Non-admin role (siswa) is rejected before elevation or writes', async () => {
    mockSessionUser = { id: 'siswa-1', email: 'siswa@test.com' };
    mockUsersTable['siswa-1'] = { id: 'siswa-1', role: 'siswa' };
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /hanya dapat diakses oleh admin|forbidden/i);
    assert.strictEqual(mockAdminClientInvoked, false);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('1.3 Non-admin role (mentor) is rejected before elevation or writes', async () => {
    mockSessionUser = { id: 'mentor-1', email: 'mentor@test.com' };
    mockUsersTable['mentor-1'] = { id: 'mentor-1', role: 'mentor' };
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /hanya dapat diakses oleh admin|forbidden/i);
    assert.strictEqual(mockAdminClientInvoked, false);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('1.4 Session auth error fails closed before elevation', async () => {
    mockSessionAuthError = new Error('Auth session network timeout');
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.strictEqual(mockAdminClientInvoked, false);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('1.5 Invalid tiers rejected before job creation or Auth side effects', async () => {
    for (const invalidTier of [undefined, null, '', 'junior', 'admin', 'expert ', 'Expert', {}]) {
      const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', invalidTier);
      assert.strictEqual(res.success, false);
      assert.match(res.message, /Pilih tier enrollment/i);
      assert.strictEqual(mockAdminClientInvoked, false);
      assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
    }
  });

  await t.test('1.6 Invalid batchId rejected before job creation or Auth side effects', async () => {
    for (const invalidBatch of [undefined, null, '', '   ', 123, {}]) {
      const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], invalidBatch, 'bootcamp');
      assert.strictEqual(res.success, false);
      assert.match(res.message, /Batch ID tidak valid/i);
      assert.strictEqual(mockAdminClientInvoked, false);
      assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
    }
  });

  await t.test('1.7 Invalid or empty students list rejected before job creation or Auth side effects', async () => {
    for (const invalidStudents of [undefined, null, [], 's@test.com', 42, {}]) {
      const res = await processBulkImport(invalidStudents, 'batch-1', 'bootcamp');
      assert.strictEqual(res.success, false);
      assert.match(res.message, /Tidak ada data siswa yang valid/i);
      assert.strictEqual(mockAdminClientInvoked, false);
      assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
    }
  });
});

test('SUITE 2: Batch Preflight Read Safety & Job Creation Fail-Closed Gate', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('2.1 Batch preflight DB error halts before job creation and logs zero subsequent operations', async () => {
    mockBatchPreflightError = new Error('Database connection reset during batch check');
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'expert');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Batch ID tidak ditemukan di sistem/i);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.clientType === 'admin' && o.table === 'bulk_import_jobs').length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.clientType === 'admin' && o.table === 'users').length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.table === 'enrollments').length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'auth_create_user').length, 0);
  });

  await t.test('2.2 Batch preflight error with contaminated data fails closed (error dominates data)', async () => {
    mockBatchPreflightError = new Error('PGRST socket hangup');
    mockBatchPreflightDataOverride = { id: 'batch-1', status: 'aktif' };
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'complete');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Batch ID tidak ditemukan di sistem/i);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('2.3 Batch preflight malformed receipt (null data) fails closed before job creation', async () => {
    mockBatchPreflightDataOverride = null;
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Batch ID tidak ditemukan di sistem/i);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('2.4 Batch preflight malformed receipt (array shape) fails closed', async () => {
    mockBatchPreflightDataOverride = [{ id: 'batch-1' }];
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Batch ID tidak ditemukan di sistem/i);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('2.5 Batch preflight batch id mismatch fails closed', async () => {
    mockBatchPreflightDataOverride = { id: 'wrong-batch-99' };
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Batch ID tidak ditemukan di sistem/i);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('2.6 Batch preflight thrown exception fails closed before job creation', async () => {
    mockBatchPreflightThrows = new Error('Network socket severed on batches lookup');
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Batch ID tidak ditemukan di sistem/i);
    assert.strictEqual(Object.keys(mockBulkImportJobsTable).length, 0);
  });

  await t.test('2.7 Initial job insert DB error halts execution before student loop and logs zero row operations', async () => {
    mockJobInsertError = new Error('Disk full on bulk_import_jobs insert');
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Gagal membuat job import: Disk full/i);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockFinalJobUpdateCalls.length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.clientType === 'admin' && o.table === 'users').length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.table === 'enrollments').length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'auth_create_user').length, 0);
  });

  await t.test('2.8 Initial job insert error with contaminated data fails closed (error dominates data)', async () => {
    mockJobInsertError = new Error('Partial write aborted on jobs');
    mockJobInsertDataOverride = { id: 'job-corrupt-1', status: 'processing' };
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Gagal membuat job import: Partial write aborted/i);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
    assert.strictEqual(mockFinalJobUpdateCalls.length, 0);
  });

  await t.test('2.9 Initial job insert returning null data fails closed', async () => {
    mockJobInsertDataOverride = null;
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Gagal membuat job import/i);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
    assert.strictEqual(mockFinalJobUpdateCalls.length, 0);
  });

  await t.test('2.10 Initial job insert returning malformed receipts (array, primitive, empty id) fails closed', async () => {
    for (const malformedReceipt of [
      [{ id: 'job-1' }],
      'job-1',
      12345,
      {},
      { id: '' },
      { id: '   ' },
      { id: null },
      { id: 999 }
    ]) {
      mockJobInsertDataOverride = malformedReceipt;
      const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
      assert.strictEqual(res.success, false);
      assert.match(res.message, /Gagal membuat job import: Data job import tidak valid/i);
      assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
      assert.strictEqual(mockFinalJobUpdateCalls.length, 0);
    }
  });

  await t.test('2.11 Initial job insert thrown exception caught to BulkImportResult failure', async () => {
    mockJobInsertThrows = new Error('PostgREST client crashed on job insert');
    const res = await processBulkImport([{ email: 's@test.com', full_name: 'S' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /Gagal membuat job import: PostgREST client crashed/i);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
    assert.strictEqual(mockFinalJobUpdateCalls.length, 0);
  });
});

test('SUITE 3: User Lookup Read Safety & Error Dominance Matrix', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('3.1 User lookup error marks row as failure with zero Auth creation and zero enrollment', async () => {
    mockUserLookupEnvelopeFunc = (email) => {
      if (email === 'fail@test.com') return { data: null, error: new Error('Connection reset on users select') };
      return undefined;
    };

    const students = [
      { email: 'fail@test.com', full_name: 'Fail User' }
    ];

    const res = await processBulkImport(students, 'batch-1', 'complete');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 1 gagal/i);

    const log = res.details.find(d => d.email === 'fail@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Gagal membaca data pengguna: Connection reset/i);

    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
  });

  await t.test('3.2 User lookup error with contaminated data fails closed (error dominates data)', async () => {
    mockUserLookupEnvelopeOverride = { active: true, value: { data: { id: 'ghost-user-id' }, error: new Error('Lock timeout on user read') } };

    const students = [{ email: 'ghost@test.com', full_name: 'Ghost' }];
    const res = await processBulkImport(students, 'batch-1', 'expert');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 1 gagal/i);

    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
  });

  await t.test('3.3 User lookup thrown exception fails closed as row error without escaping promise', async () => {
    mockUserLookupThrowsFunc = (email) => new Error('Fatal TLS error during users read');

    const students = [{ email: 'tls@test.com', full_name: 'TLS User' }];
    const res = await processBulkImport(students, 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 1 gagal/i);

    const log = res.details.find(d => d.email === 'tls@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Gagal membaca data pengguna: Fatal TLS error/i);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
  });

  await t.test('3.4 User lookup malformed responses (missing error, falsy error, undefined, primitives) fail closed', async () => {
    for (const malformed of [
      { data: null },                          // missing error
      { data: null, error: undefined },        // error undefined
      { data: null, error: false },            // non-null falsy error
      { data: null, error: 0 },                // non-null falsy error
      { data: null, error: '' },               // non-null falsy error
      { data: undefined, error: null },        // data undefined
      { error: null },                         // missing data
      undefined,                               // no envelope
      null,                                    // null envelope
      'user-string',                           // primitive envelope
      12345,                                   // primitive number
      [{ id: 'user-1' }],                      // array envelope
      { data: [{ id: 'user-1' }], error: null },// array data
      { data: 'user-1', error: null },         // string data
      { data: {}, error: null },               // empty object data
      { data: { id: '' }, error: null },       // empty id
      { data: { id: '   ' }, error: null },    // blank id
      { data: { id: null }, error: null },     // null id
      { data: { id: 1234 }, error: null },     // number id
    ]) {
      resetMockState();
      mockUserLookupEnvelopeOverride = { active: true, value: malformed };

      const res = await processBulkImport([{ email: 'malformed@test.com', full_name: 'Malformed' }], 'batch-1', 'bootcamp');
      assert.strictEqual(res.success, false);
      const log = res.details.find(d => d.email === 'malformed@test.com');
      assert.strictEqual(log.status, 'error');
      assert.match(log.reason, /Respon database pengguna tidak valid/i);
      assert.strictEqual(mockAuthAdminCreatedUsers.length, 0, 'Must not authorize Auth creation on malformed receipt');
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
    }
  });

  await t.test('3.5 Genuine absence (data: null, error: null) proceeds to Auth createUser', async () => {
    mockUserLookupEnvelopeOverride = { active: true, value: { data: null, error: null } };
    const res = await processBulkImport([{ email: 'new@test.com', full_name: 'New Student' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, true);
    assert.match(res.message, /1 berhasil, 0 gagal/i);

    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(mockAuthAdminCreatedUsers[0].email, 'new@test.com');
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
  });

  await t.test('3.6 Valid existing user reuses canonical ID and bypasses Auth createUser', async () => {
    mockUsersTable['existing-student-1'] = {
      id: 'existing-student-1',
      email: 'exist@test.com',
      full_name: 'Exist Student',
      role: null
    };

    const res = await processBulkImport([{ email: 'exist@test.com', full_name: 'Exist Student' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, true);
    assert.match(res.message, /1 berhasil, 0 gagal/i);
    assert.match(res.message, /1 akun lama yang ditambahkan/i);

    // Auth createUser was NEVER called
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);

    // Enrollment inserted with existing canonical ID
    const enrollments = Object.values(mockEnrollmentsTable);
    assert.strictEqual(enrollments.length, 1);
    assert.strictEqual(enrollments[0].user_id, 'existing-student-1');
  });
});

test('SUITE 4: Auth Creation Validation & Receipt Verification', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('4.1 Auth createUser error stops row before enrollment or promotion', async () => {
    mockAuthCreateUserErrorFunc = () => new Error('Email address already registered in GoTrue');

    const res = await processBulkImport([{ email: 'clash@test.com', full_name: 'Clash' }], 'batch-1', 'complete');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 1 gagal/i);

    const log = res.details.find(d => d.email === 'clash@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Email address already registered/i);

    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
  });

  await t.test('4.2 Auth error + contaminated data with valid user must NEVER enroll or promote', async () => {
    mockAuthCreateUserErrorFunc = () => new Error('Contaminated Auth failure');
    mockAuthCreateUserDataOverrideFunc = () => ({ user: { id: 'ghost-auth-user' } });

    const res = await processBulkImport([{ email: 'contam_auth@test.com', full_name: 'Contam' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);

    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
  });

  await t.test('4.3 Auth createUser thrown exception stops row before enrollment', async () => {
    mockAuthCreateUserThrowsFunc = () => new Error('Socket hangup on Auth API call');

    const res = await processBulkImport([{ email: 'hangup@test.com', full_name: 'Hangup' }], 'batch-1', 'complete');
    assert.strictEqual(res.success, false);

    const log = res.details.find(d => d.email === 'hangup@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Gagal membuat akun auth: Socket hangup/i);

    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
  });

  await t.test('4.4 Auth createUser malformed user receipt (null, missing user, empty id) stops row', async () => {
    for (const malformed of [
      null,
      {},
      { user: null },
      { user: {} },
      { user: { id: '' } },
      { user: { id: '   ' } },
      { user: { id: 1234 } },
      { user: [] }
    ]) {
      resetMockState();
      mockAuthCreateUserDataOverrideFunc = () => malformed;

      const res = await processBulkImport([{ email: 'baduser@test.com', full_name: 'Bad' }], 'batch-1', 'expert');
      assert.strictEqual(res.success, false);
      const log = res.details.find(d => d.email === 'baduser@test.com');
      assert.strictEqual(log.status, 'error');
      assert.match(log.reason, /Data user auth tidak valid setelah pembuatan akun/i);
      assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    }
  });
});

test('SUITE 5: Enrollment Lookup Read Safety & Error Dominance Matrix', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('5.1 Enrollment lookup error halts row before enrollment insert or role promotion', async () => {
    mockUsersTable['u-enroll-err'] = { id: 'u-enroll-err', email: 'enroll_err@test.com', role: null };
    mockEnrollLookupEnvelopeOverride = { active: true, value: { data: null, error: new Error('Deadlock on enrollments select') } };

    const res = await processBulkImport([{ email: 'enroll_err@test.com', full_name: 'Enroll Err' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 1 gagal/i);

    const log = res.details.find(d => d.email === 'enroll_err@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Gagal membaca data enrollment: Deadlock/i);

    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockUsersTable['u-enroll-err'].role, null);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
  });

  await t.test('5.2 Enrollment lookup error with contaminated data fails closed (error dominates data)', async () => {
    mockUsersTable['u-contam'] = { id: 'u-contam', email: 'contam@test.com', role: null };
    mockEnrollLookupEnvelopeOverride = { active: true, value: { data: { id: 'enr-fake-1' }, error: new Error('Connection terminated') } };

    const res = await processBulkImport([{ email: 'contam@test.com', full_name: 'Contam' }], 'batch-1', 'complete');
    assert.strictEqual(res.success, false);

    const log = res.details.find(d => d.email === 'contam@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Gagal membaca data enrollment: Connection terminated/i);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
  });

  await t.test('5.3 Enrollment lookup thrown exception caught as row failure without escaping promise', async () => {
    mockUsersTable['u-throw'] = { id: 'u-throw', email: 'throw@test.com', role: null };
    mockEnrollLookupThrowsFunc = () => new Error('PostgREST socket abruptly closed');

    const res = await processBulkImport([{ email: 'throw@test.com', full_name: 'Throw' }], 'batch-1', 'expert');
    assert.strictEqual(res.success, false);

    const log = res.details.find(d => d.email === 'throw@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Gagal membaca data enrollment: PostgREST socket/i);
  });

  await t.test('5.4 Enrollment lookup malformed responses (missing error, falsy error, primitives) fail closed', async () => {
    mockUsersTable['u-bad-enr'] = { id: 'u-bad-enr', email: 'bad_enr@test.com', role: null };

    for (const malformed of [
      { data: null },                          // missing error
      { data: null, error: undefined },        // error undefined
      { data: null, error: false },            // falsy non-null error
      { data: null, error: 0 },                // falsy non-null error
      { data: null, error: '' },               // falsy non-null error
      { data: undefined, error: null },        // data undefined
      { error: null },                         // missing data
      undefined,                               // no envelope
      null,                                    // null envelope
      'enroll-string',                         // primitive string
      999,                                     // primitive number
      [{ id: 'enr-1' }],                       // array envelope
      { data: [{ id: 'enr-1' }], error: null },// array data
      { data: 'enr-1', error: null },          // string data
      { data: {}, error: null },               // empty object data
      { data: { id: '' }, error: null },       // empty id
      { data: { id: '   ' }, error: null },    // blank id
      { data: { id: null }, error: null },     // null id
      { data: { id: 456 }, error: null },      // number id
    ]) {
      resetMockState();
      mockUsersTable['u-bad-enr'] = { id: 'u-bad-enr', email: 'bad_enr@test.com', role: null };
      mockEnrollLookupEnvelopeOverride = { active: true, value: malformed };

      const res = await processBulkImport([{ email: 'bad_enr@test.com', full_name: 'Bad Enr' }], 'batch-1', 'bootcamp');
      assert.strictEqual(res.success, false);

      const log = res.details.find(d => d.email === 'bad_enr@test.com');
      assert.strictEqual(log.status, 'error');
      assert.match(log.reason, /Respon database enrollment tidak valid/i);
      assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 0);
    }
  });

  await t.test('5.5 Genuine absence (data: null, error: null) cleanly inserts enrollment', async () => {
    mockUsersTable['u-clean'] = { id: 'u-clean', email: 'clean@test.com', role: null };

    const res = await processBulkImport([{ email: 'clean@test.com', full_name: 'Clean' }], 'batch-1', 'expert');
    assert.strictEqual(res.success, true);

    const enrollments = Object.values(mockEnrollmentsTable);
    assert.strictEqual(enrollments.length, 1);
    assert.strictEqual(enrollments[0].user_id, 'u-clean');
    assert.strictEqual(enrollments[0].batch_id, 'batch-1');
    assert.strictEqual(enrollments[0].tier, 'expert');
    assert.strictEqual(enrollments[0].enrollment_source, 'bulk_import');
  });

  await t.test('5.6 Existing enrollment record reports "Siswa sudah terdaftar di batch ini." with zero duplicates', async () => {
    mockUsersTable['u-already'] = { id: 'u-already', email: 'already@test.com', role: 'siswa' };
    mockEnrollmentsTable['enr-existing'] = {
      id: 'enr-existing',
      user_id: 'u-already',
      batch_id: 'batch-1',
      status: 'aktif',
      tier: 'bootcamp'
    };

    const res = await processBulkImport([{ email: 'already@test.com', full_name: 'Already' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 1 gagal/i);

    const log = res.details.find(d => d.email === 'already@test.com');
    assert.strictEqual(log.status, 'error');
    assert.match(log.reason, /Siswa sudah terdaftar di batch ini/i);

    // No duplicate enrollment inserted
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
  });

  await t.test('5.7 Existing enrollment in OTHER batch does not block enrollment in desired batch', async () => {
    mockUsersTable['u-multibatch'] = { id: 'u-multibatch', email: 'multi@test.com', role: 'siswa' };
    mockBatchesTable['batch-OTHER'] = { id: 'batch-OTHER', program_id: 'prog-1', name: 'Other Batch', status: 'aktif' };
    mockEnrollmentsTable['enr-other'] = {
      id: 'enr-other',
      user_id: 'u-multibatch',
      batch_id: 'batch-OTHER',
      status: 'aktif',
      tier: 'expert'
    };

    const res = await processBulkImport([{ email: 'multi@test.com', full_name: 'Multi' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, true);
    assert.match(res.message, /1 berhasil, 0 gagal/i);

    // Two total enrollments now: 1 in other, 1 in batch-1
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 2);
    const newEnr = Object.values(mockEnrollmentsTable).find(e => e.batch_id === 'batch-1');
    assert.ok(newEnr);
    assert.strictEqual(newEnr.user_id, 'u-multibatch');
    assert.strictEqual(newEnr.tier, 'bootcamp');
  });

  await t.test('5.8 Enrollment lookup fault after Auth creation leaves created Auth account preserved without followups', async () => {
    mockEnrollLookupEnvelopeOverride = { active: true, value: { data: null, error: new Error('Enrollment lookup failure after Auth') } };

    const res = await processBulkImport([{ email: 'new_with_fault@test.com', full_name: 'New Fault' }], 'batch-1', 'expert');
    assert.strictEqual(res.success, false);

    // Auth user was created
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(mockAuthAdminCreatedUsers[0].email, 'new_with_fault@test.com');

    // But NO enrollment inserted and NO role update called
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
  });
});

test('Additional enrollment user isolation', async () => {
  resetMockState();
  mockUsersTable['target-u'] = { id: 'target-u', email: 'target@example.invalid', role: null };
  mockUsersTable['other-u'] = { id: 'other-u', email: 'other@example.invalid', role: 'mentor' };
  const independentEnrollment = { id: 'other-enrollment', user_id: 'other-u', batch_id: 'batch-1', tier: 'expert', status: 'aktif' };
  mockEnrollmentsTable[independentEnrollment.id] = { ...independentEnrollment };
  const res = await processBulkImport([{ email: 'target@example.invalid', full_name: 'Target' }], 'batch-1', 'complete');
  assert.equal(res.success, true);
  assert.equal(mockAuthAdminCreatedUsers.length, 0);
  assert.deepEqual(mockEnrollmentsTable[independentEnrollment.id], independentEnrollment);
  assert.equal(mockUsersTable['other-u'].role, 'mentor');
  const created = Object.values(mockEnrollmentsTable).filter(e => e.user_id === 'target-u');
  assert.equal(created.length, 1);
  assert.equal(created[0].batch_id, 'batch-1');
  assert.equal(created[0].tier, 'complete');
  const reads = mockOperationsLog.filter(o => o.type === 'maybeSingle' && o.table === 'enrollments');
  assert.deepEqual(reads[0].filters, [
    { type: 'eq', col: 'user_id', val: 'target-u' },
    { type: 'eq', col: 'batch_id', val: 'batch-1' },
  ]);
});

test('SUITE 6: Row-Level Field Validation & Safe Exception Containment', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('6.1 Null and primitive student rows fail closed with safe fictional email and continue next', async () => {
    const mixedInput = [
      null,
      undefined,
      'not-an-object',
      12345,
      [],
      { email: 'valid@test.com', full_name: 'Valid Student' }
    ];

    const res = await processBulkImport(mixedInput, 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, true);
    assert.match(res.message, /1 berhasil, 5 gagal/i);

    // Verify 5 failures logged with safe internal fictional emails
    const errorLogs = res.details.filter(d => d.status === 'error');
    assert.strictEqual(errorLogs.length, 5);
    for (let i = 0; i < 5; i++) {
      assert.match(errorLogs[i].email, /^invalid-student-row-\d+@internal\.invalid$/);
      assert.match(errorLogs[i].reason, /Format data siswa tidak valid/i);
    }

    // Verify valid student processed successfully
    const successLog = res.details.find(d => d.status === 'success');
    assert.strictEqual(successLog.email, 'valid@test.com');
  });

  await t.test('6.2 Student rows with missing or blank emails fail closed with safe fictional email', async () => {
    const blankEmailStudents = [
      { email: '', full_name: 'No Email' },
      { email: '   ', full_name: 'Spaces Email' },
      { full_name: 'Missing Email Key' },
      { email: null, full_name: 'Null Email' },
      { email: 123, full_name: 'Number Email' },
    ];

    const res = await processBulkImport(blankEmailStudents, 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 5 gagal/i);

    res.details.forEach(detail => {
      assert.strictEqual(detail.status, 'error');
      assert.match(detail.email, /^invalid-student-row-\d+@internal\.invalid$/);
      assert.match(detail.reason, /Format data siswa tidak valid/i);
    });
  });

  await t.test('6.3 Student rows with missing or blank full_name fail closed without leaking secrets', async () => {
    const blankNameStudents = [
      { email: 'name1@test.com', full_name: '' },
      { email: 'name2@test.com', full_name: '   ' },
      { email: 'name3@test.com' },
      { email: 'name4@test.com', full_name: null },
      { email: 'name5@test.com', full_name: 42 },
    ];

    const res = await processBulkImport(blankNameStudents, 'batch-1', 'complete');
    assert.strictEqual(res.success, false);
    assert.match(res.message, /0 berhasil, 5 gagal/i);

    res.details.forEach(detail => {
      assert.strictEqual(detail.status, 'error');
      assert.match(detail.email, /^name\d@test\.com$/);
      assert.match(detail.reason, /Format data siswa tidak valid/i);
    });
  });
});

test('SUITE 7: Mixed Batch Scenarios, Partial Success Isolation & Final Job State', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('7.1 Comprehensive mixed batch: independent failure isolation, honest counts, and partial_success job', async () => {
    // Seed existing users and enrollments
    mockUsersTable['user-exist-1'] = { id: 'user-exist-1', email: 'existing_ok@test.com', role: null };
    mockUsersTable['user-already-1'] = { id: 'user-already-1', email: 'already_enrolled@test.com', role: 'siswa' };
    mockEnrollmentsTable['enr-1'] = { id: 'enr-1', user_id: 'user-already-1', batch_id: 'batch-1', status: 'aktif' };

    // Inject selective faults
    mockUserLookupEnvelopeFunc = (email) => {
      if (email === 'lookup_err@test.com') return { data: null, error: new Error('Transient DB timeout') };
      return undefined;
    };
    mockEnrollLookupEnvelopeFunc = (userId) => {
      if (userId === 'user-enroll-err') return { data: null, error: new Error('Enrollment lookup failed') };
      return undefined;
    };
    mockUsersTable['user-enroll-err'] = { id: 'user-enroll-err', email: 'enroll_fail@test.com', role: null };

    const batchInput = [
      null,                                                          // 1. Malformed row
      { email: 'existing_ok@test.com', full_name: 'Existing OK' },    // 2. Existing user, new enrollment -> SUCCESS (existing)
      { email: 'new_student@test.com', full_name: 'New Student' },    // 3. Brand new user -> SUCCESS (new)
      { email: 'lookup_err@test.com', full_name: 'Lookup Err' },      // 4. User lookup DB error -> FAIL
      { email: 'already_enrolled@test.com', full_name: 'Already' },  // 5. Already enrolled -> FAIL
      { email: 'enroll_fail@test.com', full_name: 'Enroll Fail' },    // 6. Enrollment lookup DB error -> FAIL
    ];

    const res = await processBulkImport(batchInput, 'batch-1', 'bootcamp');

    // 2 successes, 4 failures
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.match(res.message, /2 berhasil, 4 gagal/i);
    assert.match(res.message, /1 akun lama yang ditambahkan/i);

    assert.strictEqual(res.details.length, 6);

    // Verify final job was updated to 'partial_success'
    assert.strictEqual(mockFinalJobUpdateCalls.length, 1);
    const updateCall = mockFinalJobUpdateCalls[0];
    assert.strictEqual(updateCall.patch.status, 'partial_success');
    assert.strictEqual(updateCall.patch.log_details.length, 6);

    // Verify initial jobId was exactly used
    const jobKey = Object.keys(mockBulkImportJobsTable)[0];
    assert.strictEqual(updateCall.jobId, jobKey);
    assert.strictEqual(res.jobId, jobKey);
  });

  await t.test('7.2 All-success batch updates final job status to "completed"', async () => {
    const students = [
      { email: 's1@test.com', full_name: 'Student 1' },
      { email: 's2@test.com', full_name: 'Student 2' },
    ];

    const res = await processBulkImport(students, 'batch-1', 'expert');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.match(res.message, /2 berhasil, 0 gagal/i);

    assert.strictEqual(mockFinalJobUpdateCalls.length, 1);
    assert.strictEqual(mockFinalJobUpdateCalls[0].patch.status, 'completed');
  });

  await t.test('7.3 All-failed batch updates final job status to "failed"', async () => {
    mockUserLookupEnvelopeOverride = { active: true, value: { data: null, error: new Error('All lookups failing') } };

    const students = [
      { email: 'f1@test.com', full_name: 'Fail 1' },
      { email: 'f2@test.com', full_name: 'Fail 2' },
    ];

    const res = await processBulkImport(students, 'batch-1', 'complete');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.match(res.message, /0 berhasil, 2 gagal/i);

    assert.strictEqual(mockFinalJobUpdateCalls.length, 1);
    assert.strictEqual(mockFinalJobUpdateCalls[0].patch.status, 'failed');
  });

  await t.test('7.4 Staff roles (mentor, admin) preserved via .is("role", null) guard and null promoted to "siswa"', async () => {
    mockUsersTable['mentor-1'] = { id: 'mentor-1', email: 'm@test.com', role: 'mentor', full_name: 'Mentor M' };
    mockUsersTable['admin-2'] = { id: 'admin-2', email: 'a@test.com', role: 'admin', full_name: 'Admin A' };
    mockUsersTable['buyer-1'] = { id: 'buyer-1', email: 'b@test.com', role: null, full_name: 'Buyer B' };

    const students = [
      { email: 'm@test.com', full_name: 'Mentor M' },
      { email: 'a@test.com', full_name: 'Admin A' },
      { email: 'b@test.com', full_name: 'Buyer B' },
    ];

    const res = await processBulkImport(students, 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.match(res.message, /3 berhasil, 0 gagal/i);

    // Mentor and admin roles untouched!
    assert.strictEqual(mockUsersTable['mentor-1'].role, 'mentor');
    assert.strictEqual(mockUsersTable['admin-2'].role, 'admin');

    // Buyer promoted to siswa
    assert.strictEqual(mockUsersTable['buyer-1'].role, 'siswa');
  });

  await t.test('7.5 Final job update SDK returned error returns structured unconfirmed BulkImportResult (supersedes baseline ignore)', async () => {
    mockFinalJobUpdateError = new Error('SDK returned error on job status update');

    const res = await processBulkImport([{ email: 'ok@test.com', full_name: 'OK Student' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'unconfirmed');
    assert.ok(typeof res.jobId === 'string' && res.jobId.length > 0);
    assert.match(res.message, /1 berhasil, 0 gagal/i);
    assert.match(res.message, /Status akhir job impor belum dapat dikonfirmasi/i);
    assert.strictEqual(res.details.length, 1);
    assert.strictEqual(res.details[0].status, 'success');
    assert.strictEqual(mockFinalJobUpdateCalls.length, 1);
    // Verified user and enrollment persist despite unconfirmed job finalization
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
  });

  await t.test('7.6 Final job update thrown exception returns structured unconfirmed BulkImportResult without rejecting (supersedes baseline reject)', async () => {
    mockFinalJobUpdateThrows = new Error('PROBE_FINAL_JOB_TRANSPORT');

    const res = await processBulkImport([{ email: 'ok@test.com', full_name: 'OK Student' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'unconfirmed');
    assert.ok(typeof res.jobId === 'string' && res.jobId.length > 0);
    assert.match(res.message, /1 berhasil, 0 gagal/i);
    assert.match(res.message, /Status akhir job impor belum dapat dikonfirmasi/i);
    assert.strictEqual(res.details.length, 1);
    assert.strictEqual(res.details[0].status, 'success');
    assert.strictEqual(mockFinalJobUpdateCalls.length, 1);
    // Verified resources persist
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
  });
});

test('SUITE 8: Harness Security & Cardinality Enforcement', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('8.1 Session client writes are denied', () => {
    assert.throws(() => {
      mockSessionSupabase.from('users').insert({ id: 'bad' });
    }, /STRICT SECURITY POLICY: session client is not permitted to perform inserts/i);

    assert.throws(() => {
      mockSessionSupabase.from('users').update({ role: 'admin' });
    }, /STRICT SECURITY POLICY: session client is not permitted to perform updates/i);
  });

  await t.test('8.2 Queries to unlisted tables trigger strict policy violation', () => {
    assert.throws(() => {
      mockAdminSupabase.from('passwords').select('*');
    }, /STRICT POLICY VIOLATION: unexpected table 'passwords'/i);
  });

  await t.test('8.3 Mocked maybeSingle enforces cardinality: 0 rows is {data:null, error:null}, >1 rows is PGRST116', async () => {
    // 0 rows
    const emptyReceipt = await mockAdminSupabase.from('users').select('id').eq('email', 'notfound@test.com').maybeSingle();
    assert.strictEqual(emptyReceipt.data, null);
    assert.strictEqual(emptyReceipt.error, null);

    // >1 rows
    mockUsersTable['dup-1'] = { id: 'dup-1', email: 'first@test.com', role: null };
    mockUsersTable['dup-2'] = { id: 'dup-2', email: 'second@test.com', role: null };
    // Deliberately unfiltered helper query: multiple valid rows, no UNIQUE(email) violation.
    const multiReceipt = await mockAdminSupabase.from('users').select('id').maybeSingle();
    assert.strictEqual(multiReceipt.data, null);
    assert.strictEqual(multiReceipt.error?.code, 'PGRST116');
  });

  await t.test('8.4 Mocked single enforces cardinality: 0 rows and >1 rows both return PGRST116', async () => {
    const emptyRes = await mockAdminSupabase.from('users').select('id').eq('email', 'none@test.com').single();
    assert.strictEqual(emptyRes.data, null);
    assert.strictEqual(emptyRes.error?.code, 'PGRST116');

    mockUsersTable['single-1'] = { id: 'single-1', email: 'first@test.com', role: null };
    mockUsersTable['single-2'] = { id: 'single-2', email: 'second@test.com', role: null };
    const multiRes = await mockAdminSupabase.from('users').select('id').single();
    assert.strictEqual(multiRes.data, null);
    assert.strictEqual(multiRes.error?.code, 'PGRST116');
  });

  await t.test('8.5 Prefix-sibling imports and unplanned mutations are rejected', () => {
    for (const allowed of ALLOWED_PROJECT_FILES) {
      assert.throws(() => Module._resolveFilename(allowed.replace(/\.ts$/, '-unapproved.ts'), module), /STRICT POLICY VIOLATION/);
    }
    assert.throws(() => mockAdminSupabase.from('batches').insert({ id: 'unplanned' }), /unexpected insert/);
    assert.throws(() => mockAdminSupabase.from('users').insert({ id: 'unplanned' }), /unexpected insert/);
    assert.throws(() => mockAdminSupabase.from('enrollments').update({ tier: 'expert' }), /unexpected update/);
  });
});

test('SUITE 9: C2b Checked Final-Job Persistence Receipt & Honest Outcome Matrix', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('9.1 Confirmed full-success: valid receipt produces success:true, confirmed finalization, exact jobId and updates DB status to "completed"', async () => {
    const students = [
      { email: 'good1@test.com', full_name: 'Good 1' },
      { email: 'good2@test.com', full_name: 'Good 2' },
    ];
    const res = await processBulkImport(students, 'batch-1', 'expert');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.ok(typeof res.jobId === 'string' && res.jobId.length > 0);
    assert.match(res.message, /2 berhasil, 0 gagal/i);
    assert.strictEqual(res.details.length, 2);

    // Verify DB row
    assert.strictEqual(mockBulkImportJobsTable[res.jobId].status, 'completed');
    assert.strictEqual(mockBulkImportJobsTable[res.jobId].log_details.length, 2);
  });

  await t.test('9.2 Confirmed partial-success: valid receipt produces success:true, confirmed finalization, exact jobId and updates DB status to "partial_success"', async () => {
    const students = [
      { email: 'valid_partial@test.com', full_name: 'Valid Partial' },
      null, // invalid row
    ];
    const res = await processBulkImport(students, 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.ok(typeof res.jobId === 'string' && res.jobId.length > 0);
    assert.match(res.message, /1 berhasil, 1 gagal/i);

    // Verify DB row
    assert.strictEqual(mockBulkImportJobsTable[res.jobId].status, 'partial_success');
  });

  await t.test('9.3 Confirmed all-failed: valid receipt produces success:false, confirmed finalization, exact jobId and updates DB status to "failed"', async () => {
    const students = [
      null,
      { email: 'bad_row@test.com', full_name: '' },
    ];
    const res = await processBulkImport(students, 'batch-1', 'complete');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.ok(typeof res.jobId === 'string' && res.jobId.length > 0);
    assert.match(res.message, /0 berhasil, 2 gagal/i);

    // Verify DB row
    assert.strictEqual(mockBulkImportJobsTable[res.jobId].status, 'failed');
  });

  await t.test('9.4 Error dominates data on final job receipt: contaminated envelope (valid data + non-null error) returns unconfirmed', async () => {
    mockFinalJobReceiptOverride = {
      active: true,
      value: {
        data: { id: 'gen-1', status: 'completed' },
        error: new Error('Contaminated Postgres error on final job status receipt')
      }
    };

    const res = await processBulkImport([{ email: 'ok@test.com', full_name: 'OK' }], 'batch-1', 'expert');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'unconfirmed');
    assert.strictEqual(res.jobId, 'gen-1');
    assert.match(res.message, /1 berhasil, 0 gagal/i);
    assert.match(res.message, /Status akhir job impor belum dapat dikonfirmasi/i);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
  });

  await t.test('9.5 Zero affected rows due to concurrent status change (status !== "processing") returns unconfirmed without fallback overwrite', async () => {
    const origCreateUser = mockAdminSupabase.auth.admin.createUser;
    mockAdminSupabase.auth.admin.createUser = async (payload) => {
      const out = await origCreateUser(payload);
      const jobKeys = Object.keys(mockBulkImportJobsTable);
      if (jobKeys.length > 0) {
        mockBulkImportJobsTable[jobKeys[0]].status = 'cancelled';
      }
      return out;
    };

    try {
      const res = await processBulkImport([{ email: 'concurrent@test.com', full_name: 'Concurrent' }], 'batch-1', 'expert');
      assert.strictEqual(res.success, false);
      assert.strictEqual(res.jobFinalization, 'unconfirmed');
      assert.ok(typeof res.jobId === 'string');
      assert.match(res.message, /Status akhir job impor belum dapat dikonfirmasi/i);

      // Verify original job in DB retained 'cancelled' status (NO fallback overwrite!)
      assert.strictEqual(mockBulkImportJobsTable[res.jobId].status, 'cancelled');
    } finally {
      mockAdminSupabase.auth.admin.createUser = origCreateUser;
    }
  });

  await t.test('9.6 Zero affected rows due to creator mismatch returns unconfirmed without fallback overwrite', async () => {
    mockUsersTable['different-actor'] = { id: 'different-actor', email: 'different-admin@example.invalid', role: 'admin' };
    const origCreateUser = mockAdminSupabase.auth.admin.createUser;
    mockAdminSupabase.auth.admin.createUser = async (payload) => {
      const out = await origCreateUser(payload);
      const jobKeys = Object.keys(mockBulkImportJobsTable);
      if (jobKeys.length > 0) {
        mockBulkImportJobsTable[jobKeys[0]].created_by = 'different-actor';
      }
      return out;
    };

    try {
      const res = await processBulkImport([{ email: 'creator_mismatch@test.com', full_name: 'Mismatch' }], 'batch-1', 'bootcamp');
      assert.strictEqual(res.success, false);
      assert.strictEqual(res.jobFinalization, 'unconfirmed');
      assert.match(res.message, /Status akhir job impor belum dapat dikonfirmasi/i);
      assert.strictEqual(mockBulkImportJobsTable[res.jobId].status, 'processing');
    } finally {
      mockAdminSupabase.auth.admin.createUser = origCreateUser;
    }
  });

  await t.test('9.7 Comprehensive malformed final job receipts matrix fail closed to unconfirmed', async () => {
    const malformedList = [
      false, 0, 'invalid-envelope', [], [{ id: 'gen-1', status: 'completed' }],
      { error: null },
      { data: {}, error: null },
      { data: { id: 'gen-1' }, error: null },
      null,                                     // null envelope
      undefined,                                // undefined envelope
      { data: { id: 'gen-1', status: 'completed' } },                 // missing error property
      { data: { id: 'gen-1', status: 'completed' }, error: undefined }, // error undefined
      { data: { id: 'gen-1', status: 'completed' }, error: false },     // falsy non-null error
      { data: { id: 'gen-1', status: 'completed' }, error: 0 },         // falsy non-null error
      { data: { id: 'gen-1', status: 'completed' }, error: '' },        // falsy non-null error
      { data: null, error: null },                                     // null data (0 rows affected)
      { data: undefined, error: null },                                // undefined data
      { data: 'completed', error: null },                              // primitive string data
      { data: 12345, error: null },                                    // primitive number data
      { data: [{ id: 'gen-1', status: 'completed' }], error: null },   // array data
      { data: { status: 'completed' }, error: null },                  // missing id in data
      { data: { id: 'wrong-job-id', status: 'completed' }, error: null }, // wrong id
      { data: { id: 'gen-1', status: 'processing' }, error: null },    // wrong status (processing instead of completed)
    ];

    for (const malformed of malformedList) {
      resetMockState();
      mockFinalJobReceiptOverride = { active: true, value: malformed };

      const res = await processBulkImport([{ email: 'mal@test.com', full_name: 'Mal' }], 'batch-1', 'expert');
      assert.strictEqual(res.success, false, `Expected success:false for malformed receipt: ${JSON.stringify(malformed)}`);
      assert.strictEqual(res.jobFinalization, 'unconfirmed');
      assert.ok(typeof res.jobId === 'string' && res.jobId.length > 0);
      assert.match(res.message, /Status akhir job impor belum dapat dikonfirmasi/i);
      // Completed row details and resources still preserved
      assert.strictEqual(res.details.length, 1);
      assert.strictEqual(res.details[0].status, 'success');
      assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
      assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
      assert.strictEqual(mockFinalJobUpdateCalls.length, 1, 'No retry on malformed final receipt');
      assert.strictEqual(mockOperationsLog.at(-1).table, 'bulk_import_jobs', 'No provisioning after finalization');
    }
  });

  await t.test('9.8 Committed DB write with lost receipt returns unconfirmed while preserving DB state and completed resources', async () => {
    mockFinalJobUpdateThrowsAfterWrite = new Error('Transport dropped after final job write');

    const res = await processBulkImport([{ email: 'write_lost@test.com', full_name: 'Write Lost' }], 'batch-1', 'expert');
    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'unconfirmed');
    assert.ok(typeof res.jobId === 'string' && res.jobId.length > 0);
    assert.match(res.message, /Status akhir job impor belum dapat dikonfirmasi/i);

    // DB write WAS committed before the receipt dropped
    assert.strictEqual(mockBulkImportJobsTable[res.jobId].status, 'completed');
    assert.strictEqual(mockBulkImportJobsTable[res.jobId].log_details.length, 1);

    // Prior Auth and enrollment resources persist cleanly without rollback or auto-delete
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
  });

  await t.test('9.9 Final job update executes exactly ONE attempt with exact .eq filters and minimal select, leaving other jobs untouched', async () => {
    mockBatchesTable['batch-2'] = { id: 'batch-2', program_id: 'prog-1', name: 'Second Batch', status: 'aktif' };
    mockUsersTable['other-admin'] = { id: 'other-admin', email: 'other-admin@example.invalid', role: 'admin' };
    mockBulkImportJobsTable['other-job'] = {
      id: 'other-job',
      batch_id: 'batch-2',
      created_by: 'other-admin',
      status: 'processing',
      log_details: []
    };

    const res = await processBulkImport([{ email: 'single_attempt@test.com', full_name: 'Single Attempt' }], 'batch-1', 'bootcamp');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');

    // Exactly 1 final job update call
    assert.strictEqual(mockFinalJobUpdateCalls.length, 1);
    const call = mockFinalJobUpdateCalls[0];
    assert.strictEqual(call.jobId, res.jobId);
    assert.strictEqual(call.patch.status, 'completed');

    // Filters verified: id, batch_id, created_by, status=processing
    assert.deepEqual(call.filters, [
      { type: 'eq', col: 'id', val: res.jobId },
      { type: 'eq', col: 'batch_id', val: 'batch-1' },
      { type: 'eq', col: 'created_by', val: 'admin-actor-1' },
      { type: 'eq', col: 'status', val: 'processing' },
    ]);
    assert.deepEqual(call.selectedFields.split(',').map(s => s.trim()), ['id', 'status']);
    assert.deepEqual(Object.keys(call.patch).sort(), ['log_details', 'status']);
    assert.deepEqual(call.patch.log_details, res.details);

    // Other job completely untouched
    assert.strictEqual(mockBulkImportJobsTable['other-job'].status, 'processing');
    assert.deepEqual(mockBulkImportJobsTable['other-job'].log_details, []);

    // No operations after final job update
    const lastOp = mockOperationsLog[mockOperationsLog.length - 1];
    assert.strictEqual(lastOp.table, 'bulk_import_jobs');
  });

  await t.test('9.10 Preflight and early validation failures retain absence of jobId and jobFinalization', async () => {
    // Invalid tier
    const res1 = await processBulkImport([{ email: 'a@test.com', full_name: 'A' }], 'batch-1', 'invalid-tier');
    assert.strictEqual(res1.success, false);
    assert.strictEqual(res1.jobId, undefined);
    assert.strictEqual(res1.jobFinalization, undefined);

    // Invalid batchId
    const res2 = await processBulkImport([{ email: 'a@test.com', full_name: 'A' }], '', 'expert');
    assert.strictEqual(res2.success, false);
    assert.strictEqual(res2.jobId, undefined);
    assert.strictEqual(res2.jobFinalization, undefined);

    // Empty students list
    const res3 = await processBulkImport([], 'batch-1', 'expert');
    assert.strictEqual(res3.success, false);
    assert.strictEqual(res3.jobId, undefined);
    assert.strictEqual(res3.jobFinalization, undefined);

    // Batch preflight DB error
    mockBatchPreflightError = new Error('Batch query timeout');
    const res4 = await processBulkImport([{ email: 'a@test.com', full_name: 'A' }], 'batch-1', 'expert');
    assert.strictEqual(res4.success, false);
    assert.strictEqual(res4.jobId, undefined);
    assert.strictEqual(res4.jobFinalization, undefined);

    // Job insert DB error
    resetMockState();
    mockJobInsertError = new Error('Job insert unique violation');
    const res5 = await processBulkImport([{ email: 'a@test.com', full_name: 'A' }], 'batch-1', 'expert');
    assert.strictEqual(res5.success, false);
    assert.strictEqual(res5.jobId, undefined);
    assert.strictEqual(res5.jobFinalization, undefined);
  });

  await t.test('9.11 Batch mismatch returns unconfirmed with no overwrite or retry', async () => {
    mockBatchesTable['batch-2'] = { id: 'batch-2', program_id: 'prog-1', name: 'Second Batch', status: 'aktif' };
    const original = mockAdminSupabase.auth.admin.createUser;
    mockAdminSupabase.auth.admin.createUser = async payload => {
      const result = await original(payload);
      Object.values(mockBulkImportJobsTable)[0].batch_id = 'batch-2';
      return result;
    };
    try {
      const res = await processBulkImport([{ email: 'batch-mismatch@example.invalid', full_name: 'Batch Mismatch' }], 'batch-1', 'expert');
      assert.equal(res.success, false);
      assert.equal(res.jobFinalization, 'unconfirmed');
      assert.equal(mockBulkImportJobsTable[res.jobId].batch_id, 'batch-2');
      assert.equal(mockBulkImportJobsTable[res.jobId].status, 'processing');
      assert.equal(mockFinalJobUpdateCalls.length, 1);
      assert.equal(mockAuthAdminCreatedUsers.length, 1);
      assert.equal(Object.values(mockEnrollmentsTable)[0].batch_id, 'batch-1');
    } finally { mockAdminSupabase.auth.admin.createUser = original; }
  });

  await t.test('9.12 Unconfirmed partial result preserves both success and failure details without exposing final SDK error', async () => {
    mockFinalJobUpdateError = new Error('PRIVATE_FINAL_SDK_ERROR');
    const res = await processBulkImport([
      { email: 'partial-final@example.invalid', full_name: 'Partial Final' },
      null,
    ], 'batch-1', 'complete');
    assert.equal(res.success, false);
    assert.equal(res.jobFinalization, 'unconfirmed');
    assert.match(res.message, /1 berhasil, 1 gagal/);
    assert.match(res.message, /Jangan impor ulang otomatis/);
    assert.doesNotMatch(JSON.stringify(res), /PRIVATE_FINAL_SDK_ERROR/);
    assert.equal(res.details.length, 2);
    assert.deepEqual(res.details.map(row => row.status), ['success', 'error']);
    assert.equal(mockFinalJobUpdateCalls.length, 1);
    assert.equal(mockFinalJobUpdateCalls[0].patch.status, 'partial_success');
    assert.deepEqual(mockFinalJobUpdateCalls[0].patch.log_details, res.details);
    assert.equal(mockAuthAdminCreatedUsers.length, 1);
    assert.equal(Object.keys(mockEnrollmentsTable).length, 1);
    assert.equal(mockOperationsLog.at(-1).table, 'bulk_import_jobs');
  });
});

test('SUITE 10: C2c Enrollment Insert Receipt Verification & Correlated Grant Guard', async (t) => {
  await t.test('10.1 Confirmed receipt across all canonical enrollment tiers (expert, complete, bootcamp): verifies exact 6 receipt fields, minimal projection, and role promotion', async () => {
    const canonicalTiers = ['expert', 'complete', 'bootcamp'];
    for (const targetTier of canonicalTiers) {
      resetMockState();
      const studentEmail = `student-${targetTier}@example.com`;
      const res = await processBulkImport(
        [{ email: studentEmail, full_name: `Student ${targetTier}` }],
        'batch-1',
        targetTier
      );
      assert.strictEqual(res.success, true);
      assert.strictEqual(res.jobFinalization, 'confirmed');

      // Verify minimal projection
      assert.strictEqual(mockEnrollInsertCalls.length, 1);
      const insertCall = mockEnrollInsertCalls[0];
      const selectedCols = insertCall.selectedFields.split(',').map(s => s.trim());
      assert.deepStrictEqual(selectedCols, ['id', 'user_id', 'batch_id', 'tier', 'status', 'enrollment_source']);

      // Verify exact fields persisted in DB
      const enrollments = Object.values(mockEnrollmentsTable);
      assert.strictEqual(enrollments.length, 1);
      const enr = enrollments[0];
      assert.strictEqual(enr.batch_id, 'batch-1');
      assert.strictEqual(enr.tier, targetTier);
      assert.strictEqual(enr.status, 'aktif');
      assert.strictEqual(enr.enrollment_source, 'bulk_import');

      // Verify role promoted to siswa
      const user = Object.values(mockUsersTable).find(u => u.email === studentEmail);
      assert.ok(user);
      assert.strictEqual(user.role, 'siswa');
      assert.strictEqual(enr.user_id, user.id);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 1);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 1);
    }
  });

  await t.test('10.2 Error dominates data on enrollment receipt: contaminated envelope (valid data + non-null error) fails row before role promotion', async () => {
    resetMockState();
    mockEnrollInsertReceiptOverride = {
      active: true,
      value: (rec) => ({
        data: {
          id: rec.id,
          user_id: rec.user_id,
          batch_id: rec.batch_id,
          tier: rec.tier,
          status: rec.status,
          enrollment_source: rec.enrollment_source
        },
        error: new Error('Transport write conflict on enrollments')
      })
    };

    const res = await processBulkImport(
      [{ email: 'contam-enr@example.com', full_name: 'Contam Enr' }],
      'batch-1',
      'expert'
    );

    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.strictEqual(res.details.length, 1);
    assert.strictEqual(res.details[0].status, 'error');
    assert.match(res.details[0].reason, /Gagal enroll: penambahan enrollment belum dapat dikonfirmasi/i);

    // Auth user created but role promotion never attempted
    const user = Object.values(mockUsersTable).find(u => u.email === 'contam-enr@example.com');
    assert.ok(user);
    assert.strictEqual(user.role, null);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 1);
  });

  await t.test('10.3 Malformed response envelope matrix: null, undefined, primitive, array, missing error property, falsy non-null errors fail closed', async () => {
    const malformedEnvelopeFactories = [
      () => null,
      () => undefined,
      () => 'unexpected-string',
      () => 42,
      () => [],
      (rec) => ({ data: { id: rec.id, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source } }), // missing error property
      (rec) => ({ data: { id: rec.id, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: undefined }),
      (rec) => ({ data: { id: rec.id, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: false }),
      (rec) => ({ data: { id: rec.id, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: 0 }),
      (rec) => ({ data: { id: rec.id, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: '' }),
    ];

    for (let idx = 0; idx < malformedEnvelopeFactories.length; idx++) {
      resetMockState();
      mockEnrollInsertReceiptOverride = { active: true, value: malformedEnvelopeFactories[idx] };
      const email = `malformed-env-${idx}@example.com`;

      const res = await processBulkImport(
        [{ email, full_name: `Malformed Env ${idx}` }],
        'batch-1',
        'bootcamp'
      );

      assert.strictEqual(res.success, false, `Envelope at idx ${idx} must fail closed`);
      assert.strictEqual(res.details[0].status, 'error');
      assert.match(res.details[0].reason, /Gagal enroll/i);

      // Role must not be promoted
      const user = Object.values(mockUsersTable).find(u => u.email === email);
      assert.ok(user);
      assert.strictEqual(user.role, null, `Role at idx ${idx} must remain unpromoted`);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 1);
    }
  });

  await t.test('10.4 Malformed data receipt matrix: null data, array, primitive, empty id, whitespace id, non-string id fail closed', async () => {
    const malformedDataFactories = [
      () => ({ data: null, error: null }),
      () => ({ error: null }), // missing data property
      () => ({ data: undefined, error: null }),
      () => ({ data: [], error: null }),
      (rec) => ({ data: [{ id: rec.id, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }], error: null }),
      () => ({ data: 'plain-string', error: null }),
      () => ({ data: 12345, error: null }),
      (rec) => ({ data: { id: null, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: null }),
      (rec) => ({ data: { id: '', user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: null }),
      (rec) => ({ data: { id: '   ', user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: null }),
      (rec) => ({ data: { id: 9999, user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: null }),
      (rec) => ({ data: { user_id: rec.user_id, batch_id: rec.batch_id, tier: rec.tier, status: rec.status, enrollment_source: rec.enrollment_source }, error: null }), // missing id
    ];

    for (let idx = 0; idx < malformedDataFactories.length; idx++) {
      resetMockState();
      mockEnrollInsertReceiptOverride = { active: true, value: malformedDataFactories[idx] };
      const email = `bad-data-${idx}@example.com`;

      const res = await processBulkImport(
        [{ email, full_name: `Bad Data ${idx}` }],
        'batch-1',
        'complete'
      );

      assert.strictEqual(res.success, false, `Data at idx ${idx} must fail closed`);
      assert.strictEqual(res.details[0].status, 'error');
      assert.match(res.details[0].reason, /Gagal enroll/i);

      const user = Object.values(mockUsersTable).find(u => u.email === email);
      assert.ok(user);
      assert.strictEqual(user.role, null, `Role at idx ${idx} must remain unpromoted`);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 1);
    }
  });

  await t.test('10.5 Field correlation mismatch matrix: wrong user_id, wrong batch_id, wrong tier, wrong status, wrong enrollment_source fail closed', async () => {
    const mismatches = [
      { desc: 'wrong user_id', mutate: (rec) => ({ user_id: 'other-user-' + rec.user_id }) },
      { desc: 'missing user_id', mutate: () => ({ user_id: undefined }) },
      { desc: 'wrong batch_id', mutate: () => ({ batch_id: 'other-batch-synthetic' }) },
      { desc: 'missing batch_id', mutate: () => ({ batch_id: undefined }) },
      { desc: 'wrong tier', mutate: () => ({ tier: 'complete' }) }, // when importing expert
      { desc: 'legacy null tier', mutate: () => ({ tier: null }) },
      { desc: 'missing tier', mutate: () => ({ tier: undefined }) },
      { desc: 'wrong status', mutate: () => ({ status: 'nonaktif' }) },
      { desc: 'missing status', mutate: () => ({ status: undefined }) },
      { desc: 'wrong enrollment_source', mutate: () => ({ enrollment_source: 'manual_admin' }) },
      { desc: 'missing enrollment_source', mutate: () => ({ enrollment_source: undefined }) },
    ];

    for (const tc of mismatches) {
      resetMockState();
      const email = `mismatch-${tc.desc.replace(/\s+/g, '-')}@example.com`;

      mockEnrollInsertReceiptOverride = {
        active: true,
        value: (rec) => ({
          data: {
            id: rec.id,
            user_id: rec.user_id,
            batch_id: rec.batch_id,
            tier: rec.tier,
            status: rec.status,
            enrollment_source: rec.enrollment_source,
            ...tc.mutate(rec)
          },
          error: null
        })
      };

      const res = await processBulkImport(
        [{ email, full_name: 'Mismatch Student' }],
        'batch-1',
        'expert'
      );

      assert.strictEqual(res.success, false, `Mismatch '${tc.desc}' must fail closed`);
      assert.strictEqual(res.details[0].status, 'error');
      assert.match(res.details[0].reason, /Gagal enroll/i);

      const user = Object.values(mockUsersTable).find(u => u.email === email);
      assert.ok(user);
      assert.strictEqual(user.role, null, `Role for '${tc.desc}' must remain unpromoted`);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 0);
      assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 1);
    }
  });

  await t.test('10.6 SDK exception / transport error before write vs after write (lost receipt): Auth account preserved, zero role promotion, no retry', async () => {
    // Subtest A: Throw before write
    resetMockState();
    mockEnrollInsertThrowsFunc = () => new Error('Connection reset before write');
    const resA = await processBulkImport(
      [{ email: 'throw-before@example.com', full_name: 'Throw Before' }],
      'batch-1',
      'expert'
    );
    assert.strictEqual(resA.success, false);
    assert.strictEqual(resA.details[0].status, 'error');
    assert.match(resA.details[0].reason, /Gagal enroll/i);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0, 'No row inserted before throw');
    const userA = Object.values(mockUsersTable).find(u => u.email === 'throw-before@example.com');
    assert.ok(userA, 'Auth account must be preserved');
    assert.strictEqual(userA.role, null, 'Role must not be promoted');

    // Subtest B: Throw after write (lost receipt)
    resetMockState();
    mockEnrollInsertThrowsAfterWrite = new Error('Socket terminated after insert committed');
    const resB = await processBulkImport(
      [{ email: 'throw-after@example.com', full_name: 'Throw After' }],
      'batch-1',
      'expert'
    );
    assert.strictEqual(resB.success, false);
    assert.strictEqual(resB.details[0].status, 'error');
    assert.match(resB.details[0].reason, /Gagal enroll/i);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1, 'Row was written to DB before throw');
    const userB = Object.values(mockUsersTable).find(u => u.email === 'throw-after@example.com');
    assert.ok(userB, 'Auth account must be preserved');
    assert.strictEqual(userB.role, null, 'Role must not be promoted on lost receipt');

    // Exactly 1 insert attempt per row, no retry
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 1);
  });

  await t.test('10.7 Genuine 0 rows affected (mock skip write + null receipt) vs committed write with lost receipt: separate classification', async () => {
    // Case A: Genuine 0 rows affected
    resetMockState();
    mockEnrollInsertZeroAffected = true;
    const resZero = await processBulkImport(
      [{ email: 'zero-affected@example.com', full_name: 'Zero Affected' }],
      'batch-1',
      'complete'
    );
    assert.strictEqual(resZero.success, false);
    assert.strictEqual(resZero.details[0].status, 'error');
    assert.match(resZero.details[0].reason, /Gagal enroll/i);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0, 'Zero rows written');
    const userZero = Object.values(mockUsersTable).find(u => u.email === 'zero-affected@example.com');
    assert.ok(userZero);
    assert.strictEqual(userZero.role, null);

    // Case B: Committed write with lost receipt ({ data: null, error: null })
    resetMockState();
    mockEnrollInsertReceiptOverride = { active: true, value: { data: null, error: null } };
    const resLost = await processBulkImport(
      [{ email: 'lost-receipt@example.com', full_name: 'Lost Receipt' }],
      'batch-1',
      'complete'
    );
    assert.strictEqual(resLost.success, false);
    assert.strictEqual(resLost.details[0].status, 'error');
    assert.match(resLost.details[0].reason, /Gagal enroll/i);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1, 'Row was committed in DB');
    const userLost = Object.values(mockUsersTable).find(u => u.email === 'lost-receipt@example.com');
    assert.ok(userLost);
    assert.strictEqual(userLost.role, null);
  });

  await t.test('10.8 Mixed batch scenario: unconfirmed enrollment row fails independently while valid row succeeds, with honest job finalization', async () => {
    resetMockState();
    let insertCount = 0;
    mockEnrollInsertReceiptOverride = {
      active: true,
      value: (rec) => {
        insertCount++;
        if (insertCount === 1) {
          return { data: null, error: null }; // Student 1 unconfirmed receipt
        }
        return {
          data: {
            id: rec.id,
            user_id: rec.user_id,
            batch_id: rec.batch_id,
            tier: rec.tier,
            status: rec.status,
            enrollment_source: rec.enrollment_source
          },
          error: null
        };
      }
    };

    const res = await processBulkImport(
      [
        { email: 'bad-row@example.com', full_name: 'Bad Row' },
        { email: 'good-row@example.com', full_name: 'Good Row' }
      ],
      'batch-1',
      'bootcamp'
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.strictEqual(mockBulkImportJobsTable[res.jobId].status, 'partial_success');
    assert.strictEqual(res.details.length, 2);

    const badDetail = res.details.find(d => d.email === 'bad-row@example.com');
    assert.strictEqual(badDetail.status, 'error');
    assert.match(badDetail.reason, /Gagal enroll/i);

    const goodDetail = res.details.find(d => d.email === 'good-row@example.com');
    assert.strictEqual(goodDetail.status, 'success');

    const badUser = Object.values(mockUsersTable).find(u => u.email === 'bad-row@example.com');
    assert.ok(badUser);
    assert.strictEqual(badUser.role, null, 'Bad row user must not be promoted');

    const goodUser = Object.values(mockUsersTable).find(u => u.email === 'good-row@example.com');
    assert.ok(goodUser);
    assert.strictEqual(goodUser.role, 'siswa', 'Good row user promoted to siswa');

    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'update' && o.table === 'users').length, 1);
  });

  await t.test('10.9 Staff role preservation: mentor/admin existing user receives enrollment on valid receipt but retains staff role', async () => {
    resetMockState();
    mockUsersTable['mentor-1'] = { id: 'mentor-1', email: 'mentor@test.com', full_name: 'Mentor User', role: 'mentor' };
    mockUsersTable['admin-2'] = { id: 'admin-2', email: 'admin2@test.com', full_name: 'Admin User 2', role: 'admin' };

    const res = await processBulkImport(
      [
        { email: 'mentor@test.com', full_name: 'Mentor User' },
        { email: 'admin2@test.com', full_name: 'Admin User 2' }
      ],
      'batch-1',
      'bootcamp'
    );

    assert.strictEqual(res.success, true);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.strictEqual(res.details.length, 2);
    assert.strictEqual(res.details[0].status, 'success');
    assert.strictEqual(res.details[1].status, 'success');

    // Both staff roles must remain intact
    assert.strictEqual(mockUsersTable['mentor-1'].role, 'mentor');
    assert.strictEqual(mockUsersTable['admin-2'].role, 'admin');

    // Both enrollments inserted
    const enrollments = Object.values(mockEnrollmentsTable);
    assert.strictEqual(enrollments.length, 2);
    assert.ok(enrollments.some(e => e.user_id === 'mentor-1' && e.tier === 'bootcamp'));
    assert.ok(enrollments.some(e => e.user_id === 'admin-2' && e.tier === 'bootcamp'));
  });

  await t.test('10.10 Existing enrollment in target batch remains duplicate error without attempting insert or altering other records', async () => {
    resetMockState();
    mockUsersTable['existing-enr-user'] = {
      id: 'existing-enr-user',
      email: 'already-enrolled@test.com',
      full_name: 'Already Enrolled',
      role: 'siswa'
    };
    mockEnrollmentsTable['enr-existing'] = {
      id: 'enr-existing',
      user_id: 'existing-enr-user',
      batch_id: 'batch-1',
      status: 'aktif',
      tier: 'expert',
      enrollment_source: 'bulk_import'
    };

    const res = await processBulkImport(
      [{ email: 'already-enrolled@test.com', full_name: 'Already Enrolled' }],
      'batch-1',
      'expert'
    );

    assert.strictEqual(res.success, false);
    assert.strictEqual(res.details[0].status, 'error');
    assert.match(res.details[0].reason, /Siswa sudah terdaftar di batch ini/i);

    // Zero enrollment insert operations
    assert.strictEqual(mockOperationsLog.filter(o => o.type === 'insert' && o.table === 'enrollments').length, 0);

    // Existing enrollment unmodified
    assert.strictEqual(mockEnrollmentsTable['enr-existing'].tier, 'expert');
  });

  await t.test('10.11 Subsequent import attempt after unconfirmed insert with persisted row detects existing enrollment without auto-rebind', async () => {
    resetMockState();
    // Run 1: write persists but transport terminates
    mockEnrollInsertThrowsAfterWrite = new Error('Socket drop after insert');
    const res1 = await processBulkImport(
      [{ email: 'retry-student@test.com', full_name: 'Retry Student' }],
      'batch-1',
      'bootcamp'
    );
    assert.strictEqual(res1.success, false);
    assert.strictEqual(res1.details[0].status, 'error');
    assert.match(res1.details[0].reason, /Gagal enroll/i);

    const user = Object.values(mockUsersTable).find(u => u.email === 'retry-student@test.com');
    assert.ok(user, 'Auth account was created in Run 1');
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1, 'Enrollment was persisted in Run 1');

    // Run 2: same CSV imported again without resetting mock DB
    mockEnrollInsertThrowsAfterWrite = null;
    const res2 = await processBulkImport(
      [{ email: 'retry-student@test.com', full_name: 'Retry Student' }],
      'batch-1',
      'bootcamp'
    );
    assert.strictEqual(res2.success, false);
    assert.strictEqual(res2.details[0].status, 'error');
    assert.match(res2.details[0].reason, /Siswa sudah terdaftar di batch ini/i);

    // No duplicate enrollment inserted in Run 2
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);
    // User role was not promoted
    assert.strictEqual(user.role, null);
  });

  await t.test('10.12 Safe error containment: generic reason does not leak raw SDK error, SQLSTATE, or credentials', async () => {
    resetMockState();
    mockEnrollInsertErrorFunc = () => ({
      code: '42501',
      message: 'permission denied for relation enrollments, secret_key=supersecretpassword123'
    });

    const res = await processBulkImport(
      [{ email: 'leak-test@example.com', full_name: 'Leak Test' }],
      'batch-1',
      'bootcamp'
    );

    assert.strictEqual(res.success, false);
    assert.strictEqual(res.details[0].status, 'error');

    const reason = res.details[0].reason;
    assert.match(reason, /^Gagal enroll: penambahan enrollment belum dapat dikonfirmasi/);
    assert.doesNotMatch(reason, /42501/);
    assert.doesNotMatch(reason, /permission denied/i);
    assert.doesNotMatch(reason, /supersecretpassword123/);
    assert.doesNotMatch(reason, /secret/i);
  });

  await t.test('10.13 Harness verification: deferment & zero side-effects before terminal await (calling insert and select without await causes zero writes and zero logs)', async () => {
    resetMockState();
    mockEnrollInsertThrowsFunc = () => new Error('Should not throw on builder call');

    // Call .insert() and .select() but do NOT await
    mockAdminSupabase.from('enrollments')
      .insert({ user_id: 'u-defer', batch_id: 'batch-1', status: 'aktif', tier: 'expert', enrollment_source: 'bulk_import' })
      .select('id, user_id, batch_id, tier, status, enrollment_source');

    // Verify zero writes to DB, zero operations logs, zero insert calls, zero throws
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 0);
    assert.strictEqual(mockOperationsLog.filter(o => o.table === 'enrollments').length, 0);
    assert.strictEqual(mockEnrollInsertCalls.length, 0);
  });

  await t.test('10.14 Harness verification: all 3 terminal routes (.maybeSingle, .single, direct await/thenable) execute without TypeError', async () => {
    // Route 1: direct await (thenable) without select -> returns { data: null, error: null }
    resetMockState();
    mockUsersTable['u-then-1'] = { id: 'u-then-1', email: 'terminal-1@example.invalid', role: null };
    const resThenNoSelect = await mockAdminSupabase.from('enrollments')
      .insert({ user_id: 'u-then-1', batch_id: 'batch-1', status: 'aktif', tier: 'expert', enrollment_source: 'bulk_import' });
    assert.deepStrictEqual(resThenNoSelect, { data: null, error: null });
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1);

    // Route 2: direct await (thenable) with select -> returns { data: [record], error: null }
    resetMockState();
    mockUsersTable['u-then-2'] = { id: 'u-then-2', email: 'terminal-2@example.invalid', role: null };
    const resThenSelect = await mockAdminSupabase.from('enrollments')
      .insert({ user_id: 'u-then-2', batch_id: 'batch-1', status: 'aktif', tier: 'complete', enrollment_source: 'bulk_import' })
      .select('id, user_id, tier');
    assert.ok(Array.isArray(resThenSelect.data));
    assert.strictEqual(resThenSelect.data.length, 1);
    assert.strictEqual(resThenSelect.data[0].user_id, 'u-then-2');
    assert.strictEqual(resThenSelect.data[0].tier, 'complete');
    assert.strictEqual(resThenSelect.error, null);

    // Route 3: .single() on 1 row -> returns { data: record, error: null }
    resetMockState();
    mockUsersTable['u-single'] = { id: 'u-single', email: 'terminal-single@example.invalid', role: null };
    const resSingle = await mockAdminSupabase.from('enrollments')
      .insert({ user_id: 'u-single', batch_id: 'batch-1', status: 'aktif', tier: 'bootcamp', enrollment_source: 'bulk_import' })
      .select('id, user_id, tier')
      .single();
    assert.ok(resSingle.data && !Array.isArray(resSingle.data));
    assert.strictEqual(resSingle.data.user_id, 'u-single');
    assert.strictEqual(resSingle.error, null);

    // Route 4: .maybeSingle() on 1 row -> returns { data: record, error: null }
    resetMockState();
    mockUsersTable['u-maybe'] = { id: 'u-maybe', email: 'terminal-maybe@example.invalid', role: null };
    const resMaybeSingle = await mockAdminSupabase.from('enrollments')
      .insert({ user_id: 'u-maybe', batch_id: 'batch-1', status: 'aktif', tier: 'bootcamp', enrollment_source: 'bulk_import' })
      .select('id, user_id, tier')
      .maybeSingle();
    assert.ok(resMaybeSingle.data && !Array.isArray(resMaybeSingle.data));
    assert.strictEqual(resMaybeSingle.data.user_id, 'u-maybe');
    assert.strictEqual(resMaybeSingle.error, null);
  });

  await t.test('10.15 Harness verification: terminal execution caching & error propagation (repeated await does not duplicate writes or faults)', async () => {
    // Subtest A: Success caching
    resetMockState();
    mockUsersTable['u-cache'] = { id: 'u-cache', email: 'terminal-cache@example.invalid', role: null };
    const chainA = mockAdminSupabase.from('enrollments')
      .insert({ user_id: 'u-cache', batch_id: 'batch-1', status: 'aktif', tier: 'expert', enrollment_source: 'bulk_import' })
      .select('id, user_id, tier');
    const [resA1, resA2] = await Promise.all([chainA.maybeSingle(), chainA.maybeSingle()]);
    assert.deepStrictEqual(resA1, resA2);
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1, 'Exactly one row written to DB');
    assert.strictEqual(mockEnrollInsertCalls.length, 1, 'Exactly one insert executed');

    // Subtest B: Exception caching
    resetMockState();
    mockEnrollInsertThrowsAfterWrite = new Error('Transport failed after write');
    mockUsersTable['u-err-cache'] = { id: 'u-err-cache', email: 'terminal-error-cache@example.invalid', role: null };
    const chainB = mockAdminSupabase.from('enrollments')
      .insert({ user_id: 'u-err-cache', batch_id: 'batch-1', status: 'aktif', tier: 'expert', enrollment_source: 'bulk_import' })
      .select('id, user_id, tier');

    let caught1, caught2;
    try { await chainB.maybeSingle(); } catch (e) { caught1 = e; }
    try { await chainB.maybeSingle(); } catch (e) { caught2 = e; }
    assert.ok(caught1);
    assert.strictEqual(caught1.message, 'Transport failed after write');
    assert.strictEqual(caught1, caught2, 'Cached promise rejected with same error');
    assert.strictEqual(Object.keys(mockEnrollmentsTable).length, 1, 'Row written once');
    assert.strictEqual(mockEnrollInsertCalls.length, 1, 'Insert executed once');
  });

  await t.test('10.16 Harness logs one initial job insert attempt, not both builder branches', async () => {
    resetMockState();
    const res = await processBulkImport([{ email: 'job-log@example.invalid', full_name: 'Job Log' }], 'batch-1', 'expert');
    assert.equal(res.success, true);
    assert.equal(mockOperationsLog.filter(op => op.type === 'insert' && op.table === 'bulk_import_jobs').length, 1);
    assert.equal(Object.keys(mockBulkImportJobsTable).length, 1);
    assert.equal(mockFinalJobUpdateCalls.length, 1);
    assert.equal(mockEnrollInsertCalls.length, 1);
  });
});

test('SUITE 11: C2d Role Promotion UPDATE Receipt & Profile Verification Guard', async (t) => {
  t.beforeEach(resetMockState);

  await t.test('11.1 Confirmed role promotion receipt across canonical tiers: verifies exact receipt fields, minimal projection, .is(role, null) filter, and zero profile fallback', async () => {
    for (const tier of ['expert', 'complete', 'bootcamp']) {
      resetMockState();
      const email = `confirmed-${tier}@example.com`;

      const res = await processBulkImport(
        [{ email, full_name: `Confirmed ${tier}` }],
        'batch-1',
        tier
      );

      assert.strictEqual(res.success, true);
      assert.strictEqual(res.jobFinalization, 'confirmed');
      assert.match(res.message, /1 berhasil, 0 gagal/i);

      // Verify DB role updated to siswa
      const user = Object.values(mockUsersTable).find(u => u.email === email);
      assert.ok(user);
      assert.strictEqual(user.role, 'siswa');

      // Verify exact ONE update attempt recorded with minimal projection and exact filters
      assert.strictEqual(mockRoleUpdateCalls.length, 1);
      const updateCall = mockRoleUpdateCalls[0];
      assert.strictEqual(updateCall.userId, user.id);
      assert.strictEqual(updateCall.selectedFields, 'id, role');
      assert.deepStrictEqual(updateCall.updateData, { role: 'siswa' });
      assert.deepStrictEqual(updateCall.filters, [
        { type: 'eq', col: 'id', val: user.id },
        { type: 'is', col: 'role', val: null },
      ]);

      // Profile fallback lookup MUST NOT be called when update succeeds with 1 row
      assert.strictEqual(mockProfileLookupCalls.length, 0);
    }
  });

  await t.test('11.2 Error dominates data on role promotion UPDATE receipt: contaminated envelope (valid data + non-null error) fails row before profile fallback', async () => {
    resetMockState();
    const email = 'contaminated-update@example.com';

    mockRoleUpdateReceiptOverride = {
      active: true,
      value: (userId) => ({
        data: [{ id: userId, role: 'siswa' }],
        error: { message: 'Contaminated role update error', code: '42501' }
      })
    };

    const res = await processBulkImport(
      [{ email, full_name: 'Contaminated Update' }],
      'batch-1',
      'bootcamp'
    );

    assert.strictEqual(res.success, false);
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.strictEqual(res.details.length, 1);
    assert.strictEqual(res.details[0].status, 'error');
    assert.match(res.details[0].reason, /Gagal memperbarui peran siswa/i);
    assert.match(res.details[0].reason, /jangan impor ulang otomatis/i);

    // Profile lookup MUST NEVER be called on update error
    assert.strictEqual(mockProfileLookupCalls.length, 0);

    // Auth account and enrollment must remain preserved
    const user = Object.values(mockUsersTable).find(u => u.email === email);
    assert.ok(user);
    const enrollment = Object.values(mockEnrollmentsTable).find(e => e.user_id === user.id);
    assert.ok(enrollment);
  });

  await t.test('11.3 Malformed response envelope matrix for role promotion UPDATE: null, undefined, primitive, array, missing error property, falsy non-null errors fail closed', async () => {
    const malformedEnvelopeFactories = [
      () => null,
      () => undefined,
      () => 'invalid-primitive-response',
      () => 12345,
      () => [],
      (userId) => ({ data: [{ id: userId, role: 'siswa' }] }), // missing error property
      (userId) => ({ data: [{ id: userId, role: 'siswa' }], error: undefined }),
      (userId) => ({ data: [{ id: userId, role: 'siswa' }], error: false }),
      (userId) => ({ data: [{ id: userId, role: 'siswa' }], error: 0 }),
      (userId) => ({ data: [{ id: userId, role: 'siswa' }], error: '' }),
      (userId) => ({ data: [{ id: userId, role: 'siswa' }], error: NaN }),
    ];

    for (let idx = 0; idx < malformedEnvelopeFactories.length; idx++) {
      resetMockState();
      mockRoleUpdateReceiptOverride = { active: true, value: malformedEnvelopeFactories[idx] };
      const email = `env-malformed-${idx}@example.com`;

      const res = await processBulkImport(
        [{ email, full_name: `Env Malformed ${idx}` }],
        'batch-1',
        'expert'
      );

      assert.strictEqual(res.success, false, `Envelope at idx ${idx} must fail closed`);
      assert.strictEqual(res.details[0].status, 'error');
      assert.match(res.details[0].reason, /Gagal memperbarui peran siswa/i);
      assert.strictEqual(mockProfileLookupCalls.length, 0, `Profile lookup must NOT be called for idx ${idx}`);
    }
  });

  await t.test('11.4 Malformed data receipt matrix for role promotion UPDATE: null, undefined, missing, non-array, fake-length, multi-row, sparse fail closed', async () => {
    const malformedDataFactories = [
      () => ({ data: null, error: null }),
      () => ({ data: undefined, error: null }),
      () => ({ error: null }), // missing data property
      (userId) => ({ data: { id: userId, role: 'siswa', length: 1 }, error: null }), // plain object with length
      () => ({ data: { length: 0 }, error: null }),
      () => ({ data: 'siswa', error: null }), // primitive string
      () => ({ data: [null], error: null }),
      (userId) => ({ data: [[{ id: userId, role: 'siswa' }]], error: null }), // nested array
      () => ({ data: [12345], error: null }),
      () => {
        const sparse = [];
        sparse.length = 1;
        return { data: sparse, error: null };
      },
      // Multi-row receipt (RAW fault simulation without seeding duplicate key in mockUsersTable)
      (userId) => ({ data: [{ id: userId, role: 'siswa' }, { id: 'other-user-id', role: 'siswa' }], error: null }),
    ];

    for (let idx = 0; idx < malformedDataFactories.length; idx++) {
      resetMockState();
      mockRoleUpdateReceiptOverride = { active: true, value: malformedDataFactories[idx] };
      const email = `data-malformed-${idx}@example.com`;

      const res = await processBulkImport(
        [{ email, full_name: `Data Malformed ${idx}` }],
        'batch-1',
        'complete'
      );

      assert.strictEqual(res.success, false, `Data at idx ${idx} must fail closed`);
      assert.strictEqual(res.details[0].status, 'error');
      assert.match(res.details[0].reason, /Gagal memperbarui peran siswa/i);
      assert.strictEqual(mockProfileLookupCalls.length, 0, `Profile lookup must NOT be called for idx ${idx}`);
    }
  });

  await t.test('11.5 Single-mutation field correlation mismatch matrix on role promotion receipt (length 1)', async () => {
    const mismatches = [
      { desc: 'wrong user id', mutate: () => [{ id: 'wrong-user-id-999', role: 'siswa' }] },
      { desc: 'empty user id', mutate: () => [{ id: '', role: 'siswa' }] },
      { desc: 'whitespace user id', mutate: () => [{ id: '   ', role: 'siswa' }] },
      { desc: 'missing user id', mutate: () => [{ role: 'siswa' }] },
      { desc: 'wrong role admin', mutate: (uid) => [{ id: uid, role: 'admin' }] },
      { desc: 'wrong role mentor', mutate: (uid) => [{ id: uid, role: 'mentor' }] },
      { desc: 'unsupported role', mutate: (uid) => [{ id: uid, role: 'unknown_role' }] },
      { desc: 'null role', mutate: (uid) => [{ id: uid, role: null }] },
      { desc: 'missing role', mutate: (uid) => [{ id: uid }] },
    ];

    for (const tc of mismatches) {
      resetMockState();
      mockRoleUpdateReceiptOverride = {
        active: true,
        value: (userId) => ({ data: tc.mutate(userId), error: null })
      };
      const email = `mismatch-${tc.desc.replace(/\s+/g, '-')}@example.com`;

      const res = await processBulkImport(
        [{ email, full_name: `Mismatch ${tc.desc}` }],
        'batch-1',
        'bootcamp'
      );

      assert.strictEqual(res.success, false, `Mismatch '${tc.desc}' must fail closed`);
      assert.strictEqual(res.details[0].status, 'error');
      assert.match(res.details[0].reason, /Gagal memperbarui peran siswa/i);
      assert.strictEqual(mockProfileLookupCalls.length, 0, `Profile lookup must NOT be called for '${tc.desc}'`);
    }
  });

  await t.test('11.6 Acknowledged genuine 0 affected rows (data: []) with error: null executes exactly ONE fallback profile lookup', async () => {
    // Subtest A: Existing mentor staff
    resetMockState();
    mockUsersTable['mentor-1'] = { id: 'mentor-1', email: 'existing-mentor@example.com', role: 'mentor', full_name: 'Existing Mentor' };
    const resMentor = await processBulkImport(
      [{ email: 'existing-mentor@example.com', full_name: 'Existing Mentor' }],
      'batch-1',
      'expert'
    );
    assert.strictEqual(resMentor.success, true);
    assert.strictEqual(mockUsersTable['mentor-1'].role, 'mentor', 'Staff mentor role must not be clobbered');
    assert.strictEqual(mockRoleUpdateCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls[0].userId, 'mentor-1');
    assert.strictEqual(mockProfileLookupCalls[0].selectedFields, 'id, role');

    // Subtest B: Existing admin staff
    resetMockState();
    mockUsersTable['admin-2'] = { id: 'admin-2', email: 'existing-admin@example.com', role: 'admin', full_name: 'Existing Admin' };
    const resAdmin = await processBulkImport(
      [{ email: 'existing-admin@example.com', full_name: 'Existing Admin' }],
      'batch-1',
      'complete'
    );
    assert.strictEqual(resAdmin.success, true);
    assert.strictEqual(mockUsersTable['admin-2'].role, 'admin', 'Staff admin role must not be clobbered');
    assert.strictEqual(mockRoleUpdateCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls[0].userId, 'admin-2');

    // Subtest C: Existing siswa (already has siswa role)
    resetMockState();
    mockUsersTable['siswa-1'] = { id: 'siswa-1', email: 'existing-siswa@example.com', role: 'siswa', full_name: 'Existing Siswa' };
    const resSiswa = await processBulkImport(
      [{ email: 'existing-siswa@example.com', full_name: 'Existing Siswa' }],
      'batch-1',
      'bootcamp'
    );
    assert.strictEqual(resSiswa.success, true);
    assert.strictEqual(mockUsersTable['siswa-1'].role, 'siswa', 'Existing siswa role preserved');
    assert.strictEqual(mockRoleUpdateCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls[0].userId, 'siswa-1');
  });

  await t.test('11.7 Simulated concurrent role transition from NULL to staff/siswa before UPDATE predicate evaluation', async () => {
    for (const concurrentRole of ['mentor', 'admin', 'siswa']) {
      resetMockState();
      const email = `concurrent-${concurrentRole}@example.com`;

      mockBeforeRoleUpdateHook = (userId) => {
        // Simulate concurrent transaction committing a role update before our UPDATE predicate is evaluated
        mockUsersTable[userId].role = concurrentRole;
      };

      const res = await processBulkImport(
        [{ email, full_name: `Concurrent ${concurrentRole}` }],
        'batch-1',
        'expert'
      );

      assert.strictEqual(res.success, true, `Concurrent transition to ${concurrentRole} must succeed without overwriting`);
      assert.strictEqual(res.jobFinalization, 'confirmed');

      const user = Object.values(mockUsersTable).find(u => u.email === email);
      assert.ok(user);
      assert.strictEqual(user.role, concurrentRole, `Role must remain ${concurrentRole} and NOT be overwritten to siswa`);

      assert.strictEqual(mockRoleUpdateCalls.length, 1);
      assert.strictEqual(mockProfileLookupCalls.length, 1);
    }
  });

  await t.test('11.8 Fallback profile lookup fail-closed matrix: error dominance, malformed envelopes, invalid shapes, missing user, and unsupported roles', async () => {
    // Setup a user who starts with role: 'mentor' so UPDATE matches 0 rows and triggers fallback profile lookup
    const profileFactories = [
      // 1. Contaminated envelope
      {
        desc: 'contaminated profile envelope',
        factory: (uid) => ({ data: { id: uid, role: 'mentor' }, error: { message: 'Profile read error', code: '500' } })
      },
      // 2. Malformed envelopes
      { desc: 'null envelope', factory: () => null },
      { desc: 'undefined envelope', factory: () => undefined },
      { desc: 'primitive string envelope', factory: () => 'malformed-envelope' },
      { desc: 'array envelope', factory: () => [] },
      { desc: 'missing error property', factory: (uid) => ({ data: { id: uid, role: 'mentor' } }) },
      { desc: 'error: false', factory: (uid) => ({ data: { id: uid, role: 'mentor' }, error: false }) },
      { desc: 'error: 0', factory: (uid) => ({ data: { id: uid, role: 'mentor' }, error: 0 }) },
      { desc: 'error: empty string', factory: (uid) => ({ data: { id: uid, role: 'mentor' }, error: '' }) },
      // 3. Malformed data shapes
      { desc: 'null data', factory: () => ({ data: null, error: null }) },
      { desc: 'undefined data', factory: () => ({ data: undefined, error: null }) },
      { desc: 'missing data', factory: () => ({ error: null }) },
      { desc: 'array data', factory: (uid) => ({ data: [{ id: uid, role: 'mentor' }], error: null }) },
      { desc: 'primitive data', factory: () => ({ data: 12345, error: null }) },
      // 4. Identity mismatch
      { desc: 'wrong user id', factory: () => ({ data: { id: 'wrong-id-999', role: 'mentor' }, error: null }) },
      { desc: 'missing user id', factory: () => ({ data: { role: 'mentor' }, error: null }) },
      { desc: 'non-string user id', factory: () => ({ data: { id: 123, role: 'mentor' }, error: null }) },
      { desc: 'missing role', factory: (uid) => ({ data: { id: uid }, error: null }) },
      { desc: 'undefined role', factory: (uid) => ({ data: { id: uid, role: undefined }, error: null }) },
      { desc: 'array role', factory: (uid) => ({ data: { id: uid, role: ['mentor'] }, error: null }) },
      // 5. Unsupported / legacy alias roles
      { desc: 'unsupported role superadmin', factory: (uid) => ({ data: { id: uid, role: 'superadmin' }, error: null }) },
      { desc: 'unsupported role super_admin', factory: (uid) => ({ data: { id: uid, role: 'super_admin' }, error: null }) },
      { desc: 'unsupported role guest', factory: (uid) => ({ data: { id: uid, role: 'guest' }, error: null }) },
      { desc: 'unsupported role moderator', factory: (uid) => ({ data: { id: uid, role: 'moderator' }, error: null }) },
    ];

    for (const tc of profileFactories) {
      resetMockState();
      mockUsersTable['m-exist'] = { id: 'm-exist', email: 'staff@example.com', role: 'mentor', full_name: 'Staff M' };
      mockProfileLookupEnvelopeOverride = { active: true, value: tc.factory };

      const res = await processBulkImport(
        [{ email: 'staff@example.com', full_name: 'Staff M' }],
        'batch-1',
        'complete'
      );

      assert.strictEqual(res.success, false, `Profile test '${tc.desc}' must fail closed`);
      assert.strictEqual(res.details[0].status, 'error');
      assert.match(res.details[0].reason, /Gagal memperbarui peran siswa/i);
      assert.strictEqual(mockRoleUpdateCalls.length, 1);
      assert.strictEqual(mockProfileLookupCalls.length, 1);
      assert.strictEqual(mockProfileLookupCalls[0].selectedFields, 'id, role');
      assert.deepStrictEqual(mockProfileLookupCalls[0].filters, [{ type: 'eq', col: 'id', val: 'm-exist' }]);
      assert.strictEqual(mockUsersTable['m-exist'].role, 'mentor');
      assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
      assert.strictEqual(mockEnrollInsertCalls.length, 1);
    }

    // Subtest B: Role NULL in profile preserves specific message
    resetMockState();
    mockUsersTable['null-role-user'] = { id: 'null-role-user', email: 'nullrole@example.com', role: 'mentor', full_name: 'Null Role' };
    mockProfileLookupEnvelopeOverride = {
      active: true,
      value: (uid) => ({ data: { id: uid, role: null }, error: null })
    };
    const resNullRole = await processBulkImport(
      [{ email: 'nullrole@example.com', full_name: 'Null Role' }],
      'batch-1',
      'bootcamp'
    );
    assert.strictEqual(resNullRole.success, false);
    assert.strictEqual(resNullRole.details[0].status, 'error');
    assert.match(resNullRole.details[0].reason, /Gagal menetapkan peran siswa: peran pengguna tetap tidak terdefinisi/i);
    assert.match(resNullRole.details[0].reason, /jangan impor ulang otomatis/i);

    // Subtest C: Missing profile (PGRST116)
    resetMockState();
    mockUsersTable['ghost-user'] = { id: 'ghost-user', email: 'ghost@example.com', role: 'mentor', full_name: 'Ghost' };
    mockProfileLookupEnvelopeOverride = {
      active: true,
      value: () => ({ data: null, error: { code: 'PGRST116', message: 'Row not found' } })
    };
    const resMissing = await processBulkImport(
      [{ email: 'ghost@example.com', full_name: 'Ghost' }],
      'batch-1',
      'expert'
    );
    assert.strictEqual(resMissing.success, false);
    assert.strictEqual(resMissing.details[0].status, 'error');
    assert.match(resMissing.details[0].reason, /Gagal memperbarui peran siswa/i);

    // Subtest D: Thrown exception in profile lookup
    resetMockState();
    mockUsersTable['throw-user'] = { id: 'throw-user', email: 'throw@example.com', role: 'mentor', full_name: 'Throw' };
    mockProfileLookupThrowsFunc = () => new Error('Socket timeout during profile fetch');
    const resThrow = await processBulkImport(
      [{ email: 'throw@example.com', full_name: 'Throw' }],
      'batch-1',
      'complete'
    );
    assert.strictEqual(resThrow.success, false);
    assert.strictEqual(resThrow.details[0].status, 'error');
    assert.match(resThrow.details[0].reason, /Gagal memperbarui peran siswa/i);
  });

  await t.test('11.9 Transport exceptions before write vs after write (lost receipt): Auth and enrollment preserved, no retry, no profile fallback', async () => {
    // Case A: Exception before write
    resetMockState();
    mockRoleUpdateThrows = new Error('Socket drop before role update');
    const resBefore = await processBulkImport(
      [{ email: 'throw-before@example.com', full_name: 'Throw Before' }],
      'batch-1',
      'complete'
    );
    assert.strictEqual(resBefore.success, false);
    assert.strictEqual(resBefore.details[0].status, 'error');
    assert.match(resBefore.details[0].reason, /Gagal memperbarui peran siswa/i);
    assert.strictEqual(mockProfileLookupCalls.length, 0);

    const userBefore = Object.values(mockUsersTable).find(u => u.email === 'throw-before@example.com');
    assert.ok(userBefore);
    assert.strictEqual(userBefore.role, null, 'Role write did not execute');
    const enrollBefore = Object.values(mockEnrollmentsTable).find(e => e.user_id === userBefore.id);
    assert.ok(enrollBefore, 'Prior enrollment remains intact');

    // Case B: Exception after write (committed write with lost receipt)
    resetMockState();
    mockRoleUpdateThrowsAfterWrite = new Error('TCP reset after role update committed');
    const resAfter = await processBulkImport(
      [{ email: 'throw-after@example.com', full_name: 'Throw After' }],
      'batch-1',
      'bootcamp'
    );
    assert.strictEqual(resAfter.success, false);
    assert.strictEqual(resAfter.details[0].status, 'error');
    assert.match(resAfter.details[0].reason, /Gagal memperbarui peran siswa/i);
    assert.match(resAfter.details[0].reason, /jangan impor ulang otomatis/i);
    assert.strictEqual(mockProfileLookupCalls.length, 0, 'Must NOT fallback to profile after ambiguous thrown write');

    const userAfter = Object.values(mockUsersTable).find(u => u.email === 'throw-after@example.com');
    assert.ok(userAfter);
    assert.strictEqual(userAfter.role, 'siswa', 'Role write was committed in DB');
    const enrollAfter = Object.values(mockEnrollmentsTable).find(e => e.user_id === userAfter.id);
    assert.ok(enrollAfter, 'Prior enrollment remains intact');
  });

  await t.test('11.10 Mixed batch scenario: unconfirmed role update row fails independently while valid student succeeds, with honest job finalization', async () => {
    resetMockState();
    let updateCount = 0;
    mockRoleUpdateReceiptOverride = {
      active: true,
      value: (userId, updateData, selectedFields, updatedRows) => {
        updateCount++;
        if (updateCount === 1) {
          // First student gets malformed receipt
          return { data: null, error: null };
        }
        return { data: updatedRows, error: null };
      }
    };

    const students = [
      { email: 'bad-role@example.com', full_name: 'Bad Role Student' },
      { email: 'good-role@example.com', full_name: 'Good Role Student' },
    ];

    const res = await processBulkImport(students, 'batch-1', 'expert');
    assert.strictEqual(res.success, true); // 1 success > 0
    assert.strictEqual(res.jobFinalization, 'confirmed');
    assert.match(res.message, /1 berhasil, 1 gagal/i);

    const badDetail = res.details.find(d => d.email === 'bad-role@example.com');
    assert.strictEqual(badDetail.status, 'error');
    assert.match(badDetail.reason, /Gagal memperbarui peran siswa/i);

    const goodDetail = res.details.find(d => d.email === 'good-role@example.com');
    assert.strictEqual(goodDetail.status, 'success');

    // Final job updated to partial_success
    assert.strictEqual(mockFinalJobUpdateCalls.length, 1);
    assert.strictEqual(mockFinalJobUpdateCalls[0].patch.status, 'partial_success');
  });

  await t.test('11.11 Safe error containment: generic reason does not leak raw SDK error, SQLSTATE, or credentials', async () => {
    resetMockState();
    mockRoleUpdateErrorFunc = () => ({
      code: '42501',
      message: 'permission denied for table users',
      details: 'connection_string=postgres://admin:secretPass123@db:5432/postgres'
    });

    const res = await processBulkImport(
      [{ email: 'leak-test@example.com', full_name: 'Leak Test' }],
      'batch-1',
      'complete'
    );

    assert.strictEqual(res.success, false);
    const reason = res.details[0].reason;
    assert.doesNotMatch(reason, /42501/);
    assert.doesNotMatch(reason, /permission denied/i);
    assert.doesNotMatch(reason, /secretPass123/);
    assert.match(reason, /^Gagal memperbarui peran siswa: hasil perubahan\/profil belum dapat dikonfirmasi/);
  });

  await t.test('11.12 Harness verification: role update deferment before terminal await and terminal execution caching', async () => {
    // 1. Zero side effects before terminal await
    resetMockState();
    mockUsersTable['defer-user'] = { id: 'defer-user', email: 'defer@example.invalid', role: null };
    const chain = mockAdminSupabase.from('users')
      .update({ role: 'siswa' })
      .eq('id', 'defer-user')
      .is('role', null)
      .select('id, role');

    // Calling methods on chain without awaiting produced 0 operations log
    assert.strictEqual(mockOperationsLog.filter(op => op.table === 'users' && op.type === 'update').length, 0);
    assert.strictEqual(mockUsersTable['defer-user'].role, null, 'Mock database remains unchanged before await');

    // 2. Terminal execution caching: repeated await does not re-execute update
    const [res1, res2] = await Promise.all([chain, chain]);
    assert.deepStrictEqual(res1, res2);
    assert.strictEqual(mockUsersTable['defer-user'].role, 'siswa');
    assert.strictEqual(mockOperationsLog.filter(op => op.table === 'users' && op.type === 'update').length, 1, 'Only one DB update executed and logged');
  });

  await t.test('11.13 Empty UPDATE data with missing/non-null error cannot authorize a valid staff profile fallback', async () => {
    const factories = [
      () => ({ data: [] }),
      () => ({ data: [], error: undefined }),
      () => ({ data: [], error: false }),
      () => ({ data: [], error: 0 }),
      () => ({ data: [], error: '' }),
      () => ({ data: [], error: { message: 'UNCONFIRMED_UPDATE', code: '42501' } }),
    ];
    for (const factory of factories) {
      resetMockState();
      mockUsersTable['empty-error-staff'] = {
        id: 'empty-error-staff', email: 'empty-error@example.invalid', role: 'mentor',
      };
      mockRoleUpdateReceiptOverride = { active: true, value: factory };
      const result = await processBulkImport(
        [{ email: 'empty-error@example.invalid', full_name: 'Empty Error Staff' }], 'batch-1', 'expert'
      );
      assert.strictEqual(result.success, false);
      assert.strictEqual(result.details[0].status, 'error');
      assert.strictEqual(mockRoleUpdateCalls.length, 1);
      assert.strictEqual(mockProfileLookupCalls.length, 0);
      assert.strictEqual(mockUsersTable['empty-error-staff'].role, 'mentor');
      assert.strictEqual(mockAuthAdminCreatedUsers.length, 0);
      assert.strictEqual(mockEnrollInsertCalls.length, 1);
    }
  });

  await t.test('11.14 Acknowledged zero role-write effect with an actually NULL profile fails without a second promotion', async () => {
    resetMockState();
    mockRoleUpdateZeroAffected = true; // Mock zero-effect outcome, not a live RLS/concurrency claim.
    const result = await processBulkImport(
      [{ email: 'actual-null@example.invalid', full_name: 'Actual NULL Profile' }], 'batch-1', 'bootcamp'
    );
    assert.strictEqual(result.success, false);
    assert.match(result.message, /0 berhasil, 1 gagal/);
    assert.match(result.details[0].reason, /peran pengguna tetap tidak terdefinisi/);
    assert.match(result.details[0].reason, /jangan impor ulang otomatis/);
    const user = Object.values(mockUsersTable).find(row => row.email === 'actual-null@example.invalid');
    assert.ok(user);
    assert.strictEqual(user.role, null);
    assert.strictEqual(mockRoleUpdateCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls[0].userId, user.id);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(mockEnrollInsertCalls.length, 1);
    assert.strictEqual(Object.values(mockEnrollmentsTable).filter(row => row.user_id === user.id).length, 1);
  });

  await t.test('11.15 Committed role with lost receipt stays a failed row; explicit reimport is enrollment-blocked without reprovisioning', async () => {
    resetMockState();
    mockRoleUpdateThrowsAfterWrite = new Error('LOST_ROLE_RECEIPT');
    const students = [{ email: 'lost-role-retry@example.invalid', full_name: 'Lost Role Retry' }];
    const first = await processBulkImport(students, 'batch-1', 'complete');
    assert.strictEqual(first.success, false);
    assert.strictEqual(first.details[0].status, 'error');
    assert.strictEqual(first.jobFinalization, 'confirmed');
    const user = Object.values(mockUsersTable).find(row => row.email === students[0].email);
    assert.ok(user);
    assert.strictEqual(user.role, 'siswa');
    const enrollmentsBefore = JSON.stringify(mockEnrollmentsTable);
    mockRoleUpdateThrowsAfterWrite = null;
    const second = await processBulkImport(students, 'batch-1', 'complete');
    assert.strictEqual(second.success, false);
    assert.match(second.details[0].reason, /Siswa sudah terdaftar di batch ini/);
    assert.strictEqual(mockRoleUpdateCalls.length, 1);
    assert.strictEqual(mockProfileLookupCalls.length, 0);
    assert.strictEqual(mockAuthAdminCreatedUsers.length, 1);
    assert.strictEqual(mockEnrollInsertCalls.length, 1);
    assert.strictEqual(JSON.stringify(mockEnrollmentsTable), enrollmentsBefore);
    assert.strictEqual(mockFinalJobUpdateCalls.length, 2); // One finalization per explicit request, no automatic retry.
  });
});
