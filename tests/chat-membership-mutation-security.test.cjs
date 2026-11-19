// Actual TS server functions under dependency/query mocks. NO env/DB/network/email/Next server.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const plain = x => JSON.parse(JSON.stringify(x));

const source = {
  tier: 'src/lib/access-tier.ts',
  helper: 'src/lib/chat-membership.server.ts',
  siswaActions: 'src/app/(lms)/(dashboard)/siswa/messages/actions.ts',
  mentorActions: 'src/app/(lms)/(dashboard)/mentor/messages/actions.ts',
};

// UUIDs with hex letters (a-f) to ensure meaningful case normalization testing
const CALLER_UUID = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
const VALID_COUNTERPART = 'f9e8d7c6-b5a4-4321-9876-fedcba987654';
const VALID_ROOM_ID = 'deadbeef-cafe-4b00-8000-abcdef123456';

function harness() {
  const h = {
    user: { id: CALLER_UUID },
    authError: null,
    clientError: null,
    rpcCalls: [],
    rpcHandler: async (name, params) => ({ data: VALID_ROOM_ID, error: null }),
    queries: [],
    writes: [],
    adminCreated: 0,
    modules: {},
  };

  function client(kind) {
    return {
      auth: {
        getUser: async () => {
          if (h.authThrows) throw new Error('Network error during auth token validation');
          return {
            data: { user: h.user },
            error: h.authError,
          };
        },
      },
      rpc: async (name, params) => {
        h.rpcCalls.push({ kind, name, params });
        if (h.rpcThrows) throw new Error('Connection timeout during RPC execution');
        return h.rpcHandler(name, params);
      },
      from(table) {
        const q = { kind, table, filters: [], fields: '', mode: 'select' };
        async function run(single) {
          h.queries.push(q);
          if (q.mode !== 'select') {
            h.writes.push(q);
            return { error: null, data: null };
          }
          return { data: single ? null : [], error: null };
        }
        const chain = {
          select(fields) { q.fields = fields; return chain; },
          eq(col, val) { q.filters.push(['eq', col, val]); return chain; },
          in(col, val) { q.filters.push(['in', col, val]); return chain; },
          neq(col, val) { q.filters.push(['neq', col, val]); return chain; },
          order() { return chain; },
          limit() { return chain; },
          insert(payload) { q.mode = 'insert'; q.payload = payload; h.writes.push(q); return { error: null, data: null }; },
          update(payload) { q.mode = 'update'; q.payload = payload; h.writes.push(q); return chain; },
          maybeSingle() { return run(true); },
          single() { return run(true); },
          then(a, b) { return run(false).then(a, b); },
        };
        return chain;
      },
    };
  }

  const session = client('session');
  const admin = () => {
    h.adminCreated++;
    return client('admin');
  };

  function load(key) {
    if (h.modules[key]) return h.modules[key];
    const file = path.resolve(__dirname, '..', source[key]);
    const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file,
      reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    assert.equal(
      (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error).length,
      0,
      `Transpile error in ${key}`
    );

    const mod = { exports: {} };
    const resolve = name => {
      if (name === 'server-only') return {};
      if (name === '@/utils/supabase/server') {
        return {
          createClient: async () => {
            if (h.clientThrows) throw new Error('Cookie store failure');
            return session;
          },
        };
      }
      if (name === '@/utils/supabase/admin') return { createAdminClient: admin };
      if (name === '@supabase/supabase-js') {
        return {
          createClient() {
            throw Error('Legacy elevated SDK must not be invoked for chat creation');
          },
        };
      }
      if (name === 'next/cache') return { revalidatePath() {} };
      if (name === '@/utils/logger-actions') return { logAction: async () => {} };
      if (require('./enrollment-authority-loader.cjs').names.has(name)) return require('./enrollment-authority-loader.cjs').authorityDependency(name,resolve);
      if (name === '@/lib/access-tier') return load('tier');
      if (name === '@/lib/chat-membership.server') return load('helper');
      throw Error(`Unexpected dependency ${name}`);
    };

    const fakeEnv = new Proxy({}, {
      get(_, k) {
        throw Error(`Forbidden env access: ${String(k)}`);
      },
    });

    vm.runInNewContext(
      result.outputText,
      {
        exports: mod.exports,
        module: mod,
        require: resolve,
        process: { env: fakeEnv },
        console: { error() {}, log() {}, warn() {} },
        URL,
        Date,
        Intl,
        Set,
        Map,
        crypto,
      },
      { filename: file }
    );
    h.modules[key] = mod.exports;
    return mod.exports;
  }

  h.load = load;
  return h;
}

describe('SUITE 1: Target Input & Self-Chat Validation', () => {
  test('rejects non-string target types without RPC calls', async () => {
    for (const badTarget of [null, undefined, 12345, true, {}, [], () => {}]) {
      const h = harness();
      const { createDirectChatRoomForSessionUser } = h.load('helper');
      const res = await createDirectChatRoomForSessionUser(badTarget);
      assert.deepEqual(plain(res), { error: 'Target pengguna tidak valid' });
      assert.equal(h.rpcCalls.length, 0);
      assert.equal(h.writes.length, 0);
    }
  });

  test('rejects malformed string target values without RPC calls', async () => {
    for (const badUuid of ['', '   ', 'not-a-uuid', 'f9e8d7c6-b5a4', 'f9e8d7c6-b5a4-4321-9876-fedcba987654-extra', "f9e8d7c6-b5a4-4321-9876-fedcba987654' OR '1'='1"]) {
      const h = harness();
      const { createDirectChatRoomForSessionUser } = h.load('helper');
      const res = await createDirectChatRoomForSessionUser(badUuid);
      assert.deepEqual(plain(res), { error: 'Target pengguna tidak valid' });
      assert.equal(h.rpcCalls.length, 0);
      assert.equal(h.writes.length, 0);
    }
  });

  test('rejects self-chat when counterpart matches caller id', async () => {
    const h = harness();
    const callerId = h.user.id;
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(callerId);
    assert.deepEqual(plain(res), { error: 'Tidak dapat membuat percakapan dengan diri sendiri' });
    assert.equal(h.rpcCalls.length, 0);
    assert.equal(h.writes.length, 0);
  });

  test('rejects self-chat with uppercase hex letters in counterpart or caller id', async () => {
    const h = harness();
    // CALLER_UUID has 'a', 'b', 'c', 'd', 'e', 'f'
    const callerIdUpper = CALLER_UUID.toUpperCase();
    h.user = { id: callerIdUpper };
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(CALLER_UUID.toLowerCase());
    assert.deepEqual(plain(res), { error: 'Tidak dapat membuat percakapan dengan diri sendiri' });
    assert.equal(h.rpcCalls.length, 0);
  });
});

describe('SUITE 2: Authentication Fail-Closed & Caller Identity Validation', () => {
  test('rejects unauthenticated caller before calling RPC', async () => {
    const h = harness();
    h.user = null;
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Unauthorized' });
    assert.equal(h.rpcCalls.length, 0);
    assert.equal(h.writes.length, 0);
  });

  test('rejects auth error even when user object is returned (error+user)', async () => {
    const h = harness();
    h.authError = { message: 'JWT token expired or invalid' };
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Unauthorized' });
    assert.equal(h.rpcCalls.length, 0);
    assert.equal(h.writes.length, 0);
  });

  test('rejects caller with malformed user.id (not a UUID)', async () => {
    for (const badId of [null, undefined, '', 'not-a-uuid', 12345, 'f9e8d7c6-short']) {
      const h = harness();
      h.user = { id: badId };
      const { createDirectChatRoomForSessionUser } = h.load('helper');
      const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
      assert.deepEqual(plain(res), { error: 'Unauthorized' });
      assert.equal(h.rpcCalls.length, 0);
    }
  });

  test('thrown auth.getUser failure is caught and returns safe error without leaking', async () => {
    const h = harness();
    h.authThrows = true;
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
    assert.ok(!JSON.stringify(res).includes('Network error'));
    assert.equal(h.rpcCalls.length, 0);
  });
});

describe('SUITE 3: Session RPC Contract, Error Isolation & No Retries', () => {
  test('positive contract: RPC returns valid UUID -> returns roomId DTO', async () => {
    const h = harness();
    h.rpcHandler = async (name, params) => {
      assert.equal(name, 'get_or_create_direct_chat_room');
      assert.deepEqual(plain(params), { p_counterpart_id: VALID_COUNTERPART.toLowerCase() });
      return { data: VALID_ROOM_ID, error: null };
    };
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART.toUpperCase());
    assert.deepEqual(plain(res), { roomId: VALID_ROOM_ID.toLowerCase() });
    assert.equal(h.rpcCalls.length, 1);
    assert.equal(h.writes.length, 0);
    assert.equal(h.adminCreated, 0);
  });

  test('normalizes returned uppercase hex roomId to lowercase', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: VALID_ROOM_ID.toUpperCase(), error: null });
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { roomId: VALID_ROOM_ID.toLowerCase() });
  });

  test('RPC error (e.g. 42501 ineligible contact) returns safe error without leaking details', async () => {
    const h = harness();
    h.rpcHandler = async () => ({
      data: null,
      error: { code: '42501', message: 'Akses ditolak: pengguna tidak memenuhi syarat kontak kelas' },
    });
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
    assert.ok(!JSON.stringify(res).includes('42501'));
    assert.ok(!JSON.stringify(res).includes('kontak kelas'));
    assert.equal(h.rpcCalls.length, 1);
    assert.equal(h.writes.length, 0);
  });

  test('RPC error+data fails closed without returning room ID', async () => {
    const h = harness();
    h.rpcHandler = async () => ({
      data: VALID_ROOM_ID,
      error: { code: '40001', message: 'serialization failure' },
    });
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
    assert.equal(res.roomId, undefined);
  });

  test('RPC returning null data fails closed', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: null, error: null });
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
  });

  test('RPC returning malformed/non-UUID data fails closed', async () => {
    for (const badResult of ['', 'ok', 'not-a-uuid', 12345, { id: 'room' }, ['uuid']]) {
      const h = harness();
      h.rpcHandler = async () => ({ data: badResult, error: null });
      const { createDirectChatRoomForSessionUser } = h.load('helper');
      const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
      assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
    }
  });

  test('thrown RPC exception is caught and returns safe error without leaking', async () => {
    const h = harness();
    h.rpcThrows = true;
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
    assert.ok(!JSON.stringify(res).includes('Connection timeout'));
    assert.equal(h.rpcCalls.length, 1);
  });

  test('thrown createClient failure is caught and returns safe error without leaking', async () => {
    const h = harness();
    h.clientThrows = true;
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    const res = await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
    assert.ok(!JSON.stringify(res).includes('Cookie store failure'));
  });

  test('no retry or loop on RPC error', async () => {
    const h = harness();
    let callCount = 0;
    h.rpcHandler = async () => {
      callCount++;
      return { data: null, error: { message: 'Database error' } };
    };
    const { createDirectChatRoomForSessionUser } = h.load('helper');
    await createDirectChatRoomForSessionUser(VALID_COUNTERPART);
    assert.equal(callCount, 1);
  });
});

describe('SUITE 4: Siswa & Mentor Action Exports Parity & Zero Fallback', () => {
  test('siswa createDirectMessageRoom(otherUserId) calls RPC and returns roomId', async () => {
    const h = harness();
    h.rpcHandler = async (name, params) => {
      assert.equal(params.p_counterpart_id, VALID_COUNTERPART.toLowerCase());
      return { data: VALID_ROOM_ID, error: null };
    };
    const siswaMod = h.load('siswaActions');
    const res = await siswaMod.createDirectMessageRoom(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { roomId: VALID_ROOM_ID.toLowerCase() });
    assert.equal(h.rpcCalls.length, 1);
    assert.equal(h.writes.length, 0);
  });

  test('siswa createDirectMessageRoom(otherUserId) fails closed on unauthenticated caller', async () => {
    const h = harness();
    h.user = null;
    const siswaMod = h.load('siswaActions');
    const res = await siswaMod.createDirectMessageRoom(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Unauthorized' });
    assert.equal(h.rpcCalls.length, 0);
  });

  test('mentor createDirectMessageRoom(studentId) calls RPC and returns roomId', async () => {
    const h = harness();
    h.rpcHandler = async (name, params) => {
      assert.equal(params.p_counterpart_id, VALID_COUNTERPART.toLowerCase());
      return { data: VALID_ROOM_ID, error: null };
    };
    const mentorMod = h.load('mentorActions');
    const res = await mentorMod.createDirectMessageRoom(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { roomId: VALID_ROOM_ID.toLowerCase() });
    assert.equal(h.rpcCalls.length, 1);
    assert.equal(h.writes.length, 0);
  });

  test('mentor createDirectMessageRoom(studentId) fails closed on unauthenticated caller', async () => {
    const h = harness();
    h.user = null;
    const mentorMod = h.load('mentorActions');
    const res = await mentorMod.createDirectMessageRoom(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Unauthorized' });
    assert.equal(h.rpcCalls.length, 0);
  });

  test('mentor action has no phantom get_direct_room_id call, no elevated admin client, and no session DML writes', async () => {
    const h = harness();
    const mentorMod = h.load('mentorActions');
    await mentorMod.createDirectMessageRoom(VALID_COUNTERPART);
    assert.equal(h.rpcCalls.length, 1);
    assert.equal(h.rpcCalls[0].name, 'get_or_create_direct_chat_room');
    assert.equal(h.writes.length, 0);
    assert.equal(h.adminCreated, 0);
  });

  test('RPC failure never triggers fallback to direct table INSERTs or admin client', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: null, error: { message: 'Ineligible' } });
    const siswaMod = h.load('siswaActions');
    const res = await siswaMod.createDirectMessageRoom(VALID_COUNTERPART);
    assert.deepEqual(plain(res), { error: 'Gagal membuat ruang pesan' });
    assert.equal(h.writes.length, 0);
    assert.equal(h.adminCreated, 0);

    const mentorMod = h.load('mentorActions');
    const mRes = await mentorMod.createDirectMessageRoom(VALID_COUNTERPART);
    assert.deepEqual(plain(mRes), { error: 'Gagal membuat ruang pesan' });
    assert.equal(h.writes.length, 0);
    assert.equal(h.adminCreated, 0);
  });
});
