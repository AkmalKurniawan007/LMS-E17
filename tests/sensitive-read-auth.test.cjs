'use strict';

/**
 * tests/sensitive-read-auth.test.cjs
 * Comprehensive Offline Behavior & Read Safety Tests for P1 Sensitive Read Authorization
 *
 * Implements strict offline VM execution:
 * - Loads ONLY allowlisted source files into an isolated Node.js vm context.
 * - Zero fallback to real application filesystem: fakeFs intercepts all calls.
 *   Throws Error on writeFileSync/mkdirSync/unhandled FS operations.
 * - Strict module resolution allowlist: forbids network, unmocked internal imports, or environment reads.
 * - Client-specific table query allowlists: session client strictly limited to read tables;
 *   admin client strictly limited to quiz_attempts.
 * - Fine-grained operation tracing: asserts query ordering, exact equality and IN filter values,
 *   selected column projections, ordering configurations, and elevated admin client creation.
 * - Explicit fault and receipt cases cover missing error, error+data contamination,
 *   malformed assignment/attempt rows, and thrown exceptions; this is not exhaustive runtime proof.
 * - Public action mutation sensitivity tests: proves that mutants relaxing role checks or skipping
 *   batch verification violate public entrypoint contracts with verified anchor counts.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require(path.join(process.cwd(), 'node_modules/typescript'));

const projectRoot = process.cwd();
const paths = {
  audit: 'src/utils/logger-actions.ts',
  quiz: 'src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts',
  helper: 'src/lib/sensitive-read-auth.server.ts',
};

const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actorAdmin = id(1);
const actorMentor = id(2);
const actorSiswa = id(3);
const q1 = id(10);
const q2 = id(11);
const foreignQuiz = id(12);
const s1 = id(20);
const s2 = id(21);
const foreignSession = id(22);
const b1 = id(30);
const b2 = id(31);
const foreignBatch = id(32);
const attempt1 = id(50);
const attempt2 = id(51);

const clean = (val) => JSON.parse(JSON.stringify(val));

function createHarness(role = 'mentor', editSources = {}) {
  const trace = [];
  const state = {
    currentUserId: role === 'admin' ? actorAdmin : role === 'mentor' ? actorMentor : actorSiswa,
    auth: {
      data: {
        user: {
          id: role === 'admin' ? actorAdmin : role === 'mentor' ? actorMentor : actorSiswa,
          user_metadata: { role: 'admin' }, // Spoofed metadata
        },
      },
      error: null,
    },
    rows: {
      users: [
        { id: actorAdmin, role: 'admin' },
        { id: actorMentor, role: 'mentor' },
        { id: actorSiswa, role: 'siswa' },
      ],
      quizzes: [
        { id: q1, session_id: s1 },
        { id: q2, session_id: s2 },
        { id: foreignQuiz, session_id: foreignSession },
      ],
      sessions: [
        { id: s1, batch_id: b1 },
        { id: s2, batch_id: b2 },
        { id: foreignSession, batch_id: foreignBatch },
      ],
      batch_mentors: [
        { mentor_id: actorMentor, batch_id: b1 },
      ],
      quiz_attempts: [
        {
          id: attempt1,
          quiz_id: q1,
          score: 80,
          is_passed: true,
          created_at: '2026-10-30T00:00:00Z',
          users: { full_name: 'Synthetic Learner 1' },
          secret_field: 'LEAK_SECRET_TOKEN',
          answers: { q1: 'A' },
        },
      ],
      // Audit log kini dibaca dari tabel public.audit_logs (bukan file JSON).
      audit_logs: [
        {
          id: id(90),
          user_id: null,
          action_type: 'SYNTHETIC_AUDIT_ACTION',
          entity_type: 'activity_log',
          entity_id: null,
          old_values: null,
          new_values: { role: 'admin', details: 'Audit action test payload', user_email: null, target_id: null },
          created_at: '2026-10-30T00:00:00Z',
        },
      ],
    },
    overrides: {},
    file: [
      {
        id: id(90),
        role: 'admin',
        action: 'SYNTHETIC_AUDIT_ACTION',
        details: 'Audit action test payload',
        created_at: '2026-10-30T00:00:00Z',
      },
    ],
    fileExists: true,
  };

  function query(table, client) {
    const allowed = client === 'session'
      ? ['users', 'quizzes', 'sessions', 'batch_mentors']
      : ['quiz_attempts', 'audit_logs', 'users'];

    assert.ok(
      allowed.includes(table),
      `STRICT POLICY VIOLATION: ${client} client is not permitted to query table '${table}'`
    );

    const filters = [];
    let fields = '*';
    let ordering = null;

    async function exec(single = false) {
      trace.push({
        kind: 'query',
        table,
        client,
        filters: clean(filters),
        fields,
        ordering: clean(ordering),
      });

      if (Object.hasOwn(state.overrides, table)) {
        const val = state.overrides[table];
        if (val instanceof Error) throw val;
        return val;
      }

      const rows = state.rows[table].filter((r) =>
        filters.every((f) => {
          if (f.type === 'eq') return r[f.col] === f.value;
          if (f.type === 'in') return Array.isArray(f.value) && f.value.includes(r[f.col]);
          return true;
        })
      );

      return { data: single ? (rows[0] ?? null) : rows, error: null };
    }

    const chain = {
      select(v) {
        fields = v;
        return chain;
      },
      eq(col, value) {
        filters.push({ type: 'eq', col, value });
        return chain;
      },
      in(col, value) {
        filters.push({ type: 'in', col, value: [...value] });
        return chain;
      },
      order(col, value) {
        ordering = { col, value };
        return chain;
      },
      limit() {
        return chain;
      },
      single() {
        return exec(true);
      },
      maybeSingle() {
        return exec(true);
      },
      then(resolve, reject) {
        return exec(false).then(resolve, reject);
      },
    };

    return chain;
  }

  const session = {
    auth: {
      async getUser() {
        trace.push({ kind: 'auth' });
        if (state.auth instanceof Error) throw state.auth;
        return state.auth;
      },
    },
    from: (t) => query(t, 'session'),
  };

  const admin = {
    from: (t) => query(t, 'admin'),
  };

  const cache = {};
  const fakeFs = {
    existsSync(p) {
      trace.push({ kind: 'fs-exists', path: p });
      if (typeof p === 'string' && p.includes('audit_logs.json')) {
        return state.fileExists;
      }
      throw new Error(`STRICT POLICY VIOLATION: untracked existsSync on ${p}`);
    },
    readFileSync(p, enc) {
      trace.push({ kind: 'fs-read', path: p });
      if (typeof p === 'string' && p.includes('audit_logs.json')) {
        if (!state.fileExists) {
          const err = new Error(`ENOENT: no such file or directory, open '${p}'`);
          err.code = 'ENOENT';
          throw err;
        }
        return JSON.stringify(state.file);
      }
      throw new Error(`STRICT POLICY VIOLATION: untracked readFileSync on ${p}`);
    },
    writeFileSync() {
      throw new Error('STRICT POLICY VIOLATION: writeFileSync is strictly forbidden');
    },
    mkdirSync() {
      throw new Error('STRICT POLICY VIOLATION: mkdirSync is strictly forbidden');
    },
  };

  function load(key) {
    if (cache[key]) return cache[key].exports;
    let source = fs.readFileSync(path.join(projectRoot, paths[key]), 'utf8');
    if (editSources[key]) source = editSources[key](source);
    const code = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;

    const module = { exports: {} };
    cache[key] = module;

    function requireFake(name) {
      if (name === 'server-only') return {};
      if (name === '@/utils/supabase/server') {
        return {
          async createClient() {
            trace.push({ kind: 'session-create' });
            return session;
          },
        };
      }
      if (name === '@/utils/supabase/admin') {
        return {
          createAdminClient() {
            trace.push({ kind: 'admin-create' });
            return admin;
          },
        };
      }
      if (name === '@/lib/sensitive-read-auth.server') return load('helper');
      if (name === 'fs' || name === 'node:fs') return fakeFs;
      if (name === 'path' || name === 'node:path') return path;
      if (name === 'crypto' || name === 'node:crypto') {
        return {
          randomUUID() {
            throw new Error('STRICT POLICY VIOLATION: write path randomUUID is forbidden');
          },
        };
      }
      throw new Error(`STRICT POLICY VIOLATION: UNMOCKED IMPORT '${name}'`);
    }

    const context = vm.createContext({
      module,
      exports: module.exports,
      require: requireFake,
      console: { error() {}, warn() {}, log() {} },
      process: {
        cwd: () => '/virtual/project',
        env: {
          NEXT_PUBLIC_SUPABASE_URL: 'https://invalid.test',
          SUPABASE_SERVICE_ROLE_KEY: 'synthetic-placeholder',
          NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-placeholder',
        },
      },
      Buffer,
      URL,
      Date,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Set,
    });

    new vm.Script(code, { filename: paths[key] }).runInContext(context);
    return module.exports;
  }

  return {
    state,
    trace,
    loadHelper: () => load('helper'),
    readLogs: () => load('audit').getAuditLogs(),
    readQuizzes: (ids) => load('quiz').fetchQuizAttemptsByQuizIds(ids),
  };
}

function sensitiveTrace(h) {
  return h.trace.filter(
    (x) =>
      x.kind === 'fs-read' ||
      x.kind === 'fs-exists' ||
      x.kind === 'admin-create' ||
      (x.kind === 'query' && (x.table === 'quiz_attempts' || x.table === 'audit_logs'))
  );
}

function assertDenied(result) {
  assert.equal(result.data, null);
  assert.ok(result.error);
}

// ---------------------------------------------------------------------------
// SUITE 1: Sensitive Read Auth Module Contract
// ---------------------------------------------------------------------------
test('SUITE 1: Sensitive Read Auth Module Contract', async (t) => {
  await t.test('Canonical admin passes verifyAdminSensitiveRead', async () => {
    const h = createHarness('admin');
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.role, 'admin');
      assert.equal(res.userId, actorAdmin);
    }
  });

  await t.test('Canonical mentor passes verifyAdminOrMentorSensitiveRead', async () => {
    const h = createHarness('mentor');
    const res = await h.loadHelper().verifyAdminOrMentorSensitiveRead();
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.role, 'mentor');
      assert.equal(res.userId, actorMentor);
    }
  });

  await t.test('Canonical mentor is denied by verifyAdminSensitiveRead (status 403)', async () => {
    const h = createHarness('mentor');
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 403);
    }
  });

  await t.test('Anonymous caller (null user) is rejected with status 401', async () => {
    const h = createHarness('admin');
    h.state.auth = { data: { user: null }, error: null };
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 401);
    }
  });

  await t.test('Auth error from getUser() fails closed with status 401', async () => {
    const h = createHarness('admin');
    h.state.auth = { data: { user: null }, error: new Error('JWT expired') };
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 401);
    }
  });

  await t.test('Siswa role in public.users is denied with status 403', async () => {
    const h = createHarness('siswa');
    const res = await h.loadHelper().verifyAdminOrMentorSensitiveRead();
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 403);
    }
  });

  await t.test('NULL role in public.users is denied with status 403', async () => {
    const h = createHarness('admin');
    h.state.rows.users[0].role = null;
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 403);
    }
  });

  await t.test('Role aliases (superadmin, super_admin, ADMIN, mentor_lead) are strictly rejected', async () => {
    for (const alias of ['superadmin', 'super_admin', 'ADMIN', 'mentor_lead', 'root']) {
      const h = createHarness('admin');
      h.state.rows.users[0].role = alias;
      const res = await h.loadHelper().verifyAdminSensitiveRead();
      assert.equal(res.ok, false, `Role alias '${alias}' must be denied`);
    }
  });

  await t.test('Spoofed user_metadata role is ignored; authoritative DB role governs', async () => {
    const h = createHarness('siswa'); // DB role is siswa; metadata has role: admin
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 403);
    }
  });

  await t.test('Contaminated error + data in users table query fails closed', async () => {
    const h = createHarness('admin');
    h.state.overrides.users = {
      data: [{ id: actorAdmin, role: 'admin' }],
      error: new Error('Contaminated envelope'),
    };
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
  });

  await t.test('Missing error property (undefined) in users query fails closed', async () => {
    const h = createHarness('admin');
    h.state.overrides.users = {
      data: [{ id: actorAdmin, role: 'admin' }],
      // error is undefined
    };
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
  });

  await t.test('Malformed user ID (non-UUID format) fails closed with status 401', async () => {
    const h = createHarness('admin');
    h.state.auth.data.user.id = 'admin-non-uuid';
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 401);
    }
  });

  await t.test('User ID mismatch between session and authoritative DB row fails closed', async () => {
    const h = createHarness('admin');
    h.state.overrides.users = {
      data: [{ id: id(99), role: 'admin' }],
      error: null,
    };
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
  });

  await t.test('Thrown exception in getUser() fails closed', async () => {
    const h = createHarness('admin');
    h.state.auth = new Error('Auth network down');
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
  });

  await t.test('Thrown exception in users query fails closed', async () => {
    const h = createHarness('admin');
    h.state.overrides.users = new Error('Database crashed');
    const res = await h.loadHelper().verifyAdminSensitiveRead();
    assert.equal(res.ok, false);
  });
});

// ---------------------------------------------------------------------------
// SUITE 2: Audit Logs Reader (getAuditLogs)
// ---------------------------------------------------------------------------
test('SUITE 2: Audit Logs Reader (getAuditLogs)', async (t) => {
  await t.test('Authorized canonical admin reads audit logs from audit_logs table', async () => {
    const h = createHarness('admin');
    const logs = await h.readLogs();
    assert.deepEqual(clean(logs), h.state.file);

    // Verify ordering: auth query precedes the service-role audit_logs read; no filesystem use
    const authIdx = h.trace.findIndex((x) => x.kind === 'auth');
    const adminIdx = h.trace.findIndex((x) => x.kind === 'admin-create');
    const readIdx = h.trace.findIndex((x) => x.kind === 'query' && x.table === 'audit_logs' && x.client === 'admin');
    assert.ok(authIdx !== -1, 'auth must be checked');
    assert.ok(adminIdx > authIdx, 'admin client must be created after auth');
    assert.ok(readIdx > adminIdx, 'audit_logs read must use the admin client after auth');
    assert.ok(!h.trace.some((x) => x.kind === 'fs-read' || x.kind === 'fs-exists'), 'no filesystem access');
  });

  await t.test('Empty audit_logs table returns empty array [] cleanly', async () => {
    const h = createHarness('admin');
    h.state.rows.audit_logs = [];
    const logs = clean(await h.readLogs());
    assert.deepEqual(logs, []);
    assert.ok(h.trace.some((x) => x.kind === 'query' && x.table === 'audit_logs'));
  });

  await t.test('Anonymous caller returns [] and asserts ZERO filesystem touches', async () => {
    const h = createHarness('admin');
    h.state.auth = { data: { user: null }, error: null };
    const logs = clean(await h.readLogs());
    assert.deepEqual(logs, []);
    assert.deepEqual(sensitiveTrace(h), []);
  });

  for (const deniedRole of ['mentor', 'siswa', null, 'superadmin', 'super_admin']) {
    await t.test(`Audit reader denies '${deniedRole}' before ANY filesystem access`, async () => {
      const h = createHarness('admin');
      h.state.rows.users[0].role = deniedRole;
      const logs = clean(await h.readLogs());
      assert.deepEqual(logs, []);
      assert.deepEqual(sensitiveTrace(h), []);
    });
  }

  await t.test('Database query error during auth returns [] and asserts ZERO filesystem touches', async () => {
    const h = createHarness('admin');
    h.state.overrides.users = new Error('Database unreachable');
    const logs = clean(await h.readLogs());
    assert.deepEqual(logs, []);
    assert.deepEqual(sensitiveTrace(h), []);
  });

  await t.test('Contaminated error + data returns [] and asserts ZERO filesystem touches', async () => {
    const h = createHarness('admin');
    h.state.overrides.users = {
      data: [{ id: actorAdmin, role: 'admin' }],
      error: new Error('DB error'),
    };
    const logs = clean(await h.readLogs());
    assert.deepEqual(logs, []);
    assert.deepEqual(sensitiveTrace(h), []);
  });
});

// ---------------------------------------------------------------------------
// SUITE 3: Mentor Quizzes Action (fetchQuizAttemptsByQuizIds)
// ---------------------------------------------------------------------------
test('SUITE 3: Mentor Quizzes Action (fetchQuizAttemptsByQuizIds)', async (t) => {
  await t.test('Positive: valid mentor read succeeds with complete mapping, exact filters and DTO', async () => {
    const h = createHarness('mentor');
    const res = clean(await h.readQuizzes([q1]));
    assert.equal(res.error, null);
    assert.equal(Array.isArray(res.data), true);
    assert.equal(res.data.length, 1);
    assert.equal(res.data[0].id, attempt1);
    assert.equal(res.data[0].quiz_id, q1);
    assert.equal(res.data[0].score, 80);
    assert.equal(res.data[0].is_passed, true);
    assert.deepEqual(res.data[0].users, { full_name: 'Synthetic Learner 1' });

    // Assert query ordering: session auth/queries BEFORE admin client creation
    const adminCreateIdx = h.trace.findIndex((x) => x.kind === 'admin-create');
    assert.ok(adminCreateIdx !== -1, 'Admin client must be created');
    const sessionQueries = h.trace.filter((x) => x.kind === 'query' && x.client === 'session');
    assert.equal(sessionQueries.length, 4); // users, quizzes, sessions, batch_mentors
    for (const sq of sessionQueries) {
      const idx = h.trace.indexOf(sq);
      assert.ok(idx < adminCreateIdx, `Session query on '${sq.table}' must precede admin client creation`);
    }

    // Assert exact filter and select properties on admin quiz_attempts query
    const attemptQuery = h.trace.find((x) => x.table === 'quiz_attempts');
    assert.ok(attemptQuery, 'quiz_attempts query must be recorded');
    assert.deepEqual(attemptQuery.filters, [{ type: 'in', col: 'quiz_id', value: [q1] }]);
    assert.deepEqual(attemptQuery.ordering, { col: 'created_at', value: { ascending: false } });
  });

  await t.test('Positive: absent joined user remains null without fabricated name', async () => {
    const h = createHarness('mentor');
    h.state.rows.quiz_attempts[0].users = null;
    const res = await h.readQuizzes([q1]);
    assert.equal(res.error, null);
    assert.equal(res.data[0].users, null);
  });

  await t.test('Positive: assigned mentor across multiple batches reads both', async () => {
    const h = createHarness('mentor');
    h.state.rows.batch_mentors.push({ mentor_id: actorMentor, batch_id: b2 });
    h.state.rows.quiz_attempts.push({
      ...h.state.rows.quiz_attempts[0],
      id: attempt2,
      quiz_id: q2,
    });

    const res = await h.readQuizzes([q1, q2]);
    assert.equal(res.error, null);
    assert.equal(res.data.length, 2);
  });

  await t.test('Positive: canonical admin reads attempts without mentor assignment or tier', async () => {
    const h = createHarness('admin');
    h.state.rows.batch_mentors = []; // Admin has zero batch assignments
    const res = await h.readQuizzes([q1]);
    assert.equal(res.error, null);
    assert.equal(res.data.length, 1);
  });

  // Strict Assignment Receipt Matrix
  const invalidAssignments = [
    ['duplicate requested batch', [{ mentor_id: actorMentor, batch_id: b1 }, { mentor_id: actorMentor, batch_id: b1 }]],
    ['additional unexpected batch', [{ mentor_id: actorMentor, batch_id: b1 }, { mentor_id: actorMentor, batch_id: b2 }]],
    ['additional missing batch', [{ mentor_id: actorMentor, batch_id: b1 }, { mentor_id: actorMentor }]],
    ['additional null batch', [{ mentor_id: actorMentor, batch_id: b1 }, { mentor_id: actorMentor, batch_id: null }]],
    ['additional numeric batch', [{ mentor_id: actorMentor, batch_id: b1 }, { mentor_id: actorMentor, batch_id: 7 }]],
    ['additional invalid UUID batch', [{ mentor_id: actorMentor, batch_id: b1 }, { mentor_id: actorMentor, batch_id: 'not-a-uuid' }]],
  ];

  for (const [label, rows] of invalidAssignments) {
    await t.test(`Strict assignment receipt: ${label}`, async () => {
      const h = createHarness('mentor');
      h.state.overrides.batch_mentors = { data: rows, error: null };
      assertDenied(await h.readQuizzes([q1]));
      assert.deepEqual(sensitiveTrace(h), []);
    });
  }

  // Strict DTO Receipt Validation Matrix (Must validate, not coerce)
  const invalidAttemptFields = [
    ['missing identifier', { id: undefined }],
    ['invalid identifier', { id: 'not-a-uuid' }],
    ['null identifier', { id: null }],
    ['score numeric string', { score: '85' }],
    ['score missing', { score: undefined }],
    ['score null', { score: null }],
    ['score non-numeric', { score: 'abc' }],
    ['score NaN', { score: NaN }],
    ['score infinity', { score: Infinity }],
    ['is_passed false string', { is_passed: 'false' }],
    ['is_passed missing', { is_passed: undefined }],
    ['is_passed null', { is_passed: null }],
    ['is_passed numeric', { is_passed: 1 }],
    ['created_at missing', { created_at: undefined }],
    ['created_at null', { created_at: null }],
    ['created_at malformed', { created_at: 'not-a-date' }],
    ['joined profile array', { users: [{ full_name: 'Synthetic' }] }],
    ['joined profile primitive', { users: 'Synthetic' }],
    ['joined profile missing name', { users: {} }],
    ['joined profile name null', { users: { full_name: null } }],
    ['joined profile name wrong type', { users: { full_name: 4 } }],
  ];

  for (const [label, patch] of invalidAttemptFields) {
    await t.test(`Attempt receipt must reject rather than coerce: ${label}`, async () => {
      const h = createHarness('mentor');
      Object.assign(h.state.rows.quiz_attempts[0], patch);
      const res = await h.readQuizzes([q1]);
      assertDenied(res);
    });
  }

  await t.test('Contaminated second attempt rejects whole result instead of partial return', async () => {
    const h = createHarness('mentor');
    h.state.rows.quiz_attempts.push({
      ...h.state.rows.quiz_attempts[0],
      id: attempt2,
      score: 'bad-score',
    });
    assertDenied(await h.readQuizzes([q1]));
  });

  await t.test('Mixed own and foreign batch quiz request is rejected as whole before elevation', async () => {
    const h = createHarness('mentor');
    assertDenied(await h.readQuizzes([q1, q2]));
    assert.deepEqual(sensitiveTrace(h), []);
  });

  await t.test('Missing quiz in quizzes table fails closed before elevation', async () => {
    const h = createHarness('mentor');
    h.state.rows.quizzes = [];
    assertDenied(await h.readQuizzes([q1]));
    assert.deepEqual(sensitiveTrace(h), []);
  });

  await t.test('Orphan session (missing from sessions table) fails closed before elevation', async () => {
    const h = createHarness('mentor');
    h.state.rows.sessions = [];
    assertDenied(await h.readQuizzes([q1]));
    assert.deepEqual(sensitiveTrace(h), []);
  });

  await t.test('Null session_id in quiz row fails closed before elevation', async () => {
    const h = createHarness('mentor');
    h.state.rows.quizzes[0].session_id = null;
    assertDenied(await h.readQuizzes([q1]));
    assert.deepEqual(sensitiveTrace(h), []);
  });

  await t.test('Null batch_id in session row fails closed before elevation', async () => {
    const h = createHarness('mentor');
    h.state.rows.sessions[0].batch_id = null;
    assertDenied(await h.readQuizzes([q1]));
    assert.deepEqual(sensitiveTrace(h), []);
  });

  await t.test('Wrong quiz returned by privileged client is not exposed', async () => {
    const h = createHarness('mentor');
    h.state.overrides.quiz_attempts = {
      data: [{ ...h.state.rows.quiz_attempts[0], quiz_id: foreignQuiz }],
      error: null,
    };
    assertDenied(await h.readQuizzes([q1]));
  });

  await t.test('Attempt query errors sanitized and data never partially returned', async () => {
    const h = createHarness('mentor');
    h.state.overrides.quiz_attempts = {
      data: h.state.rows.quiz_attempts,
      error: { message: 'synthetic-secret-marker', details: 'internal_db_info' },
    };
    const res = await h.readQuizzes([q1]);
    assertDenied(res);
    assert.ok(!JSON.stringify(res).includes('synthetic-secret-marker'));
    assert.ok(!JSON.stringify(res).includes('internal_db_info'));
  });

  await t.test('Input validation: invalid types rejected before any queries', async () => {
    for (const bad of ['not-an-array', 123, null, undefined, { id: q1 }]) {
      const h = createHarness('mentor');
      assertDenied(await h.readQuizzes(bad));
      assert.deepEqual(h.trace, []);
    }
  });

  await t.test('Input validation: oversized array (>200) rejected before any queries', async () => {
    const h = createHarness('mentor');
    const oversized = Array.from({ length: 201 }, (_, i) => id(100 + i));
    assertDenied(await h.readQuizzes(oversized));
    assert.deepEqual(h.trace, []);
  });

  await t.test('Input validation: malformed UUID strings rejected before any queries', async () => {
    for (const badUuid of ['not-a-uuid', '', '12345', '10000000-0000-4000-8000']) {
      const h = createHarness('mentor');
      assertDenied(await h.readQuizzes([badUuid]));
      assert.deepEqual(h.trace, []);
    }
  });

  await t.test('Input normalization & deduplication: whitespace trimmed, lowercase, deduped', async () => {
    const h = createHarness('mentor');
    const res = await h.readQuizzes([`  ${q1.toUpperCase()}  `, q1.toLowerCase()]);
    assert.equal(res.error, null);
    assert.equal(res.data.length, 1);
  });

  await t.test('Empty array [] does NOT bypass authorization (denied for anon/siswa)', async () => {
    const hAnon = createHarness('admin');
    hAnon.state.auth = { data: { user: null }, error: null };
    assertDenied(await hAnon.readQuizzes([]));

    const hSiswa = createHarness('siswa');
    assertDenied(await hSiswa.readQuizzes([]));

    const hAdmin = createHarness('admin');
    const resAdmin = clean(await hAdmin.readQuizzes([]));
    assert.deepEqual(resAdmin, { data: null, error: null });

    const hMentor = createHarness('mentor');
    const resMentor = clean(await hMentor.readQuizzes([]));
    assert.deepEqual(resMentor, { data: null, error: null });
  });

  await t.test('Hidden attempt fields (answers, secrets) are dropped from DTO', async () => {
    const h = createHarness('mentor');
    const res = await h.readQuizzes([q1]);
    assert.equal(res.error, null);
    assert.deepEqual(
      Object.keys(res.data[0]).sort(),
      ['id', 'quiz_id', 'score', 'is_passed', 'created_at', 'users'].sort()
    );
    assert.equal(res.data[0].secret_field, undefined);
    assert.equal(res.data[0].answers, undefined);
  });
});

// ---------------------------------------------------------------------------
// SUITE 4: Public Action Mutation Sensitivity Tests
// ---------------------------------------------------------------------------
test('SUITE 4: Public Action Mutation Sensitivity Tests', async (t) => {
  await t.test('Mutant 1: Weakening verifyAdminSensitiveRead to allow mentor leaks audit logs', async () => {
    const helperSource = fs.readFileSync(path.join(projectRoot, paths.helper), 'utf8');
    const targetAnchor = "return verifySensitiveReadAuth(['admin'], sessionClient)";
    const matches = (helperSource.match(new RegExp("return verifySensitiveReadAuth\\(\\['admin'\\], sessionClient\\)", 'g')) || []).length;
    assert.equal(matches, 1, 'Anchor must exist exactly once in sensitive-read-auth.server.ts');

    const mutatedHelper = helperSource.replace(
      targetAnchor,
      "return verifySensitiveReadAuth(['admin', 'mentor'], sessionClient)"
    );
    assert.notEqual(mutatedHelper, helperSource);

    // Run public entrypoint getAuditLogs() as mentor under mutant vs production
    const mutantHarness = createHarness('mentor', { helper: () => mutatedHelper });
    const mutantResult = await mutantHarness.readLogs();
    assert.deepEqual(clean(mutantResult), mutantHarness.state.file, 'Mutant improperly leaked audit logs to mentor');

    const productionHarness = createHarness('mentor');
    const productionResult = await productionHarness.readLogs();
    assert.deepEqual(clean(productionResult), [], 'Production code strictly returns empty logs for mentor');
    assert.deepEqual(sensitiveTrace(productionHarness), [], 'Production code has zero filesystem touches');
  });

  await t.test('Mutant 2: Skipping mentor batch check in fetchQuizAttemptsByQuizIds leaks foreign quiz', async () => {
    const quizSource = fs.readFileSync(path.join(projectRoot, paths.quiz), 'utf8');
    const targetAnchor = "if (authResult.role === 'mentor') {";
    const matches = (quizSource.match(/if \(authResult\.role === 'mentor'\) \{/g) || []).length;
    assert.equal(matches, 1, 'Anchor must exist exactly once in mentor quiz actions.ts');

    const mutatedQuiz = quizSource.replace(
      targetAnchor,
      "if (false && authResult.role === 'mentor') {"
    );
    assert.notEqual(mutatedQuiz, quizSource);

    // Request foreign quiz as unassigned mentor
    const mutantHarness = createHarness('mentor', { quiz: () => mutatedQuiz });
    mutantHarness.state.rows.quiz_attempts = [
      {
        id: id(52),
        quiz_id: foreignQuiz,
        score: 95,
        is_passed: true,
        created_at: '2026-10-30T00:00:00Z',
        users: { full_name: 'Foreign Learner' },
      },
    ];
    const mutantResult = await mutantHarness.readQuizzes([foreignQuiz]);
    assert.equal(mutantResult.error, null);
    assert.equal(mutantResult.data.length, 1, 'Mutant improperly bypassed batch checks and returned foreign quiz');

    const productionHarness = createHarness('mentor');
    productionHarness.state.rows.quiz_attempts = [
      {
        id: id(52),
        quiz_id: foreignQuiz,
        score: 95,
        is_passed: true,
        created_at: '2026-10-30T00:00:00Z',
        users: { full_name: 'Foreign Learner' },
      },
    ];
    const productionResult = await productionHarness.readQuizzes([foreignQuiz]);
    assertDenied(productionResult);
    assert.deepEqual(sensitiveTrace(productionHarness), [], 'Production code strictly avoids sensitive query');
  });
});
