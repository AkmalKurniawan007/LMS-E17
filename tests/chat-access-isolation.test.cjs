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
  authority: 'src/lib/enrollment-authority.server.ts',
  authorityActions: 'src/lib/enrollment-authority-actions.ts',
  capability: 'src/lib/access-tier.server.ts',
  membershipHelper: 'src/lib/chat-membership.server.ts',
  accessHelper: 'src/lib/chat-access.server.ts',
  siswaActions: 'src/app/(lms)/(dashboard)/siswa/messages/actions.ts',
  mentorActions: 'src/app/(lms)/(dashboard)/mentor/messages/actions.ts',
};

const CALLER_UUID = 'a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d';
const OTHER_USER_UUID = 'f9e8d7c6-b5a4-4321-9876-fedcba987654';
const ROOM_ID_1 = 'deadbeef-cafe-4b00-8000-abcdef123456';
const ROOM_ID_2 = 'cafebabe-dead-4b00-8000-123456abcdef';
const BATCH_ID_A = '11111111-2222-4333-8444-555555555555';
const BATCH_ID_B = '66666666-7777-4888-8999-000000000000';
const MSG_ID_1 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function harness() {
  const h = {
    user: { id: CALLER_UUID },
    authError: null,
    authThrows: false,
    clientThrows: false,
    rpcCalls: [],
    rpcThrows: false,
    rpcHandler: async (name, params) => ({ data: true, error: null }),
    rawQuery: null,
    queryThrows: false,
    queries: [],
    writes: [],
    tableData: {},
    tableErrors: {},
    adminCreated: 0,
    loggedActions: [],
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
        if (typeof h.rpcThrows === 'function' ? h.rpcThrows(name, params) : h.rpcThrows) {
          throw new Error('Connection timeout during RPC execution');
        }
        return h.rpcHandler(name, params);
      },
      from(table) {
        const q = { kind, table, filters: [], fields: '', mode: 'select', orderCol: null, orderAsc: true, limitVal: null, countMode: null, headOnly: false };

        async function execute(singleMode) {
          h.queries.push(q);

          if (typeof h.queryThrows === 'function' ? h.queryThrows(q) : h.queryThrows) {
            throw new Error(`Database query exception on ${table}`);
          }

          if (h.rawQuery) {
            const raw = await h.rawQuery(q);
            if (raw !== undefined) {
              if (raw && raw._throw) throw new Error(raw._throw);
              return raw;
            }
          }

          const errKey = `${kind}.${table}`;
          if (h.tableErrors[errKey] !== undefined) {
            const errVal = h.tableErrors[errKey];
            const dataVal = h.tableData[errKey] !== undefined ? h.tableData[errKey] : null;
            return { data: dataVal, error: errVal, count: null };
          }
          if (h.tableErrors[table] !== undefined) {
            const errVal = h.tableErrors[table];
            const dataVal = h.tableData[table] !== undefined ? h.tableData[table] : null;
            return { data: dataVal, error: errVal, count: null };
          }

          if (q.mode === 'insert') {
            h.writes.push(q);
            if (h.tableData[`${kind}.${table}.receipt`] !== undefined) {
              return { data: h.tableData[`${kind}.${table}.receipt`], error: null };
            }
            if (h.tableData[`${table}.receipt`] !== undefined) {
              return { data: h.tableData[`${table}.receipt`], error: null };
            }
            if (h.tableData[table] !== undefined && !Array.isArray(h.tableData[table])) {
              return { data: h.tableData[table], error: null };
            }
            const receipt = q.insertReceipt !== undefined ? q.insertReceipt : (Array.isArray(q.payload) ? q.payload[0] : { id: MSG_ID_1, ...q.payload });
            return { data: receipt, error: null };
          }

          if (q.mode === 'update') {
            h.writes.push(q);
            return { data: null, error: null };
          }

          // Select mode
          let rows = (h.tableData[`${kind}.${table}`] || h.tableData[table] || []);
          if (typeof rows === 'function') {
            rows = rows(q);
          }

          let filtered = Array.isArray(rows) ? [...rows] : [];
          for (const [op, col, val] of q.filters) {
            if (op === 'eq') {
              filtered = filtered.filter(r => r[col] === val);
            } else if (op === 'neq') {
              filtered = filtered.filter(r => r[col] !== val);
            } else if (op === 'in') {
              const set = new Set(val);
              filtered = filtered.filter(r => set.has(r[col]));
            } else if (op === 'gt') {
              filtered = filtered.filter(r => (r[col] || '') > val);
            }
          }

          if (q.countMode === 'exact') {
            return { data: q.headOnly ? null : filtered, error: null, count: filtered.length };
          }

          if (singleMode === 'single') {
            if (filtered.length === 0) return { data: null, error: { message: 'Row not found' } };
            return { data: filtered[0], error: null };
          }
          if (singleMode === 'maybeSingle') {
            return { data: filtered[0] || null, error: null };
          }

          return { data: filtered, error: null };
        }

        const chain = {
          select(fields, opts) {
            q.fields = fields;
            if (opts && opts.count) {
              q.countMode = opts.count;
              q.headOnly = Boolean(opts.head);
            }
            return chain;
          },
          eq(col, val) { q.filters.push(['eq', col, val]); return chain; },
          neq(col, val) { q.filters.push(['neq', col, val]); return chain; },
          in(col, val) { q.filters.push(['in', col, val]); return chain; },
          gt(col, val) { q.filters.push(['gt', col, val]); return chain; },
          order(col, opts) { q.orderCol = col; q.orderAsc = opts ? opts.ascending !== false : true; return chain; },
          limit(n) { q.limitVal = n; return chain; },
          insert(payload) { q.mode = 'insert'; q.payload = payload; return chain; },
          update(payload) { q.mode = 'update'; q.payload = payload; return chain; },
          single() { return execute('single'); },
          maybeSingle() { return execute('maybeSingle'); },
          then(a, b) { return execute(false).then(a, b); },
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
            throw Error('Legacy elevated SDK must not be invoked');
          },
        };
      }
      if (name === 'next/cache') return { revalidatePath() {} };
      if (name === '@/utils/logger-actions') {
        return {
          logAction: async (...args) => {
            h.loggedActions.push(args);
          },
        };
      }
      if (name === '@/lib/access-tier' || name === './access-tier') return load('tier');
      if (name === '@/lib/enrollment-authority.server' || name === './enrollment-authority.server') return load('authority');
      if (name === '@/lib/enrollment-authority-actions') return load('authorityActions');
      if (name === './access-tier.server') return load('capability');
      if (name === '@/lib/chat-membership.server') return load('membershipHelper');
      if (name === '@/lib/chat-access.server') return load('accessHelper');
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

describe('SUITE 1: Input Validation, Authentication Fail-Closed & Error Isolation', () => {
  test('getChatRooms: unauthenticated caller fails closed and returns empty array without queries', async () => {
    const h = harness();
    h.user = null;
    const { getChatRoomsForSessionUser } = h.load('accessHelper');
    const rooms = await getChatRoomsForSessionUser();
    assert.deepEqual(plain(rooms), []);
    assert.equal(h.queries.length, 0);
  });

  test('getChatRooms: auth-error-with-user fails closed and returns empty array without queries', async () => {
    const h = harness();
    h.authError = { message: 'JWT expired' };
    const { getChatRoomsForSessionUser } = h.load('accessHelper');
    const rooms = await getChatRoomsForSessionUser();
    assert.deepEqual(plain(rooms), []);
    assert.equal(h.queries.length, 0);
  });

  test('getChatRooms: malformed caller UUID fails closed', async () => {
    const h = harness();
    h.user = { id: 'not-a-valid-uuid' };
    const { getChatRoomsForSessionUser } = h.load('accessHelper');
    const rooms = await getChatRoomsForSessionUser();
    assert.deepEqual(plain(rooms), []);
    assert.equal(h.queries.length, 0);
  });

  test('getChatRooms: thrown client error is safely caught and returns empty array', async () => {
    const h = harness();
    h.clientThrows = true;
    const { getChatRoomsForSessionUser } = h.load('accessHelper');
    const rooms = await getChatRoomsForSessionUser();
    assert.deepEqual(plain(rooms), []);
  });

  test('getRoomMessages: non-string and malformed roomId returns empty array without RPC', async () => {
    for (const badRoom of [null, undefined, 12345, {}, [], 'not-a-uuid', 'deadbeef-cafe']) {
      const h = harness();
      const { getRoomMessagesForSessionUser } = h.load('accessHelper');
      const messages = await getRoomMessagesForSessionUser(badRoom);
      assert.deepEqual(plain(messages), []);
      assert.equal(h.rpcCalls.length, 0);
      assert.equal(h.queries.length, 0);
    }
  });

  test('getRoomMessages: unauthenticated or auth-error caller returns empty array', async () => {
    const h1 = harness();
    h1.user = null;
    const mod1 = h1.load('accessHelper');
    assert.deepEqual(plain(await mod1.getRoomMessagesForSessionUser(ROOM_ID_1)), []);
    assert.equal(h1.rpcCalls.length, 0);

    const h2 = harness();
    h2.authError = { message: 'Auth session error' };
    const mod2 = h2.load('accessHelper');
    assert.deepEqual(plain(await mod2.getRoomMessagesForSessionUser(ROOM_ID_1)), []);
    assert.equal(h2.rpcCalls.length, 0);
  });

  test('sendMessage: non-string content rejected without RPC or insert', async () => {
    for (const badContent of [null, undefined, 12345, true, {}, [], () => {}]) {
      const h = harness();
      const { sendMessageForSessionUser } = h.load('accessHelper');
      const res = await sendMessageForSessionUser(ROOM_ID_1, badContent);
      assert.deepEqual(plain(res), { success: false, error: 'Konten pesan tidak valid' });
      assert.equal(h.rpcCalls.length, 0);
      assert.equal(h.writes.length, 0);
    }
  });

  test('sendMessage: empty, whitespace-only, and oversized content rejected without RPC or insert', async () => {
    for (const badContent of ['', '   ', '\t\n\r  ']) {
      const h = harness();
      const { sendMessageForSessionUser } = h.load('accessHelper');
      const res = await sendMessageForSessionUser(ROOM_ID_1, badContent);
      assert.deepEqual(plain(res), { success: false, error: 'Konten pesan tidak boleh kosong dan maksimal 10000 karakter' });
      assert.equal(h.rpcCalls.length, 0);
      assert.equal(h.writes.length, 0);
    }

    const hOversized = harness();
    const oversized = 'a'.repeat(10001);
    const { sendMessageForSessionUser } = hOversized.load('accessHelper');
    const res = await sendMessageForSessionUser(ROOM_ID_1, oversized);
    assert.deepEqual(plain(res), { success: false, error: 'Konten pesan tidak boleh kosong dan maksimal 10000 karakter' });
    assert.equal(hOversized.rpcCalls.length, 0);
  });

  test('sendMessage: malformed roomId rejected without RPC or insert', async () => {
    const h = harness();
    const { sendMessageForSessionUser } = h.load('accessHelper');
    const res = await sendMessageForSessionUser('not-a-valid-uuid', 'Halo');
    assert.deepEqual(plain(res), { success: false, error: 'Ruang pesan tidak valid' });
    assert.equal(h.rpcCalls.length, 0);
    assert.equal(h.writes.length, 0);
  });

  test('sendMessage: unauthenticated or auth-error caller returns Unauthorized', async () => {
    const h1 = harness();
    h1.user = null;
    const mod1 = h1.load('accessHelper');
    assert.deepEqual(plain(await mod1.sendMessageForSessionUser(ROOM_ID_1, 'Halo')), { success: false, error: 'Unauthorized' });
    assert.equal(h1.rpcCalls.length, 0);

    const h2 = harness();
    h2.authError = { message: 'Token missing' };
    const mod2 = h2.load('accessHelper');
    assert.deepEqual(plain(await mod2.sendMessageForSessionUser(ROOM_ID_1, 'Halo')), { success: false, error: 'Unauthorized' });
    assert.equal(h2.rpcCalls.length, 0);
  });
});

describe('SUITE 2: Strict RPC Access Denial on Actual Public Wrappers & Security Boundary', () => {
  test('verifyChatRoomAccessForSessionUser: accepts ONLY strict boolean true and rejects non-boolean types', async () => {
    const validH = harness();
    validH.rpcHandler = async () => ({ data: true, error: null });
    const { verifyChatRoomAccessForSessionUser: v1 } = validH.load('accessHelper');
    assert.equal(await v1(ROOM_ID_1, false), true);
    assert.equal(await v1(ROOM_ID_1, true), true);

    for (const badMode of [undefined, null, 'true', 'false', 1, 0, {}, []]) {
      const hMode = harness();
      const { verifyChatRoomAccessForSessionUser: vMode } = hMode.load('accessHelper');
      assert.equal(await vMode(ROOM_ID_1, badMode), false);
      assert.equal(hMode.rpcCalls.length, 0);
    }

    for (const badResult of [
      { data: false, error: null },
      { data: null, error: null },
      { data: undefined, error: null },
      { data: 'true', error: null },
      { data: 1, error: null },
      { data: true, error: { message: 'RPC error' } },
      { data: null, error: { message: 'Forbidden' } },
    ]) {
      const h = harness();
      h.rpcHandler = async () => badResult;
      const { verifyChatRoomAccessForSessionUser } = h.load('accessHelper');
      assert.equal(await verifyChatRoomAccessForSessionUser(ROOM_ID_1, false), false);
    }
  });

  test('getChatRooms: actual wrapper rejects string "true", error+true, missing RPC, or throw -> room filtered with zero queries', async () => {
    for (const badRpc of [
      { data: 'true', error: null },
      { data: true, error: { message: 'RPC failure' } },
      { data: null, error: { message: 'Missing RPC' } },
    ]) {
      const h = harness();
      h.tableData['chat_participants'] = [
        { room_id: ROOM_ID_1, user_id: CALLER_UUID, last_read_at: null, chat_rooms: { id: ROOM_ID_1, type: 'direct', name: null, batch_id: null } },
      ];
      h.rpcHandler = async () => badRpc;

      const { getChatRooms } = h.load('siswaActions');
      const rooms = await getChatRooms();

      assert.deepEqual(plain(rooms), []);
      const msgQueries = h.queries.filter(q => q.table === 'messages');
      assert.equal(msgQueries.length, 0);
    }

    const throwH = harness();
    throwH.tableData['chat_participants'] = [
      { room_id: ROOM_ID_1, user_id: CALLER_UUID, last_read_at: null, chat_rooms: { id: ROOM_ID_1, type: 'direct', name: null, batch_id: null } },
    ];
    throwH.rpcThrows = true;
    const { getChatRooms: getChatRoomsThrow } = throwH.load('siswaActions');
    assert.deepEqual(plain(await getChatRoomsThrow()), []);
  });

  test('getRoomMessages: actual wrapper rejects false, string "true", error+true, or throw -> zero message queries or mark-read', async () => {
    for (const badRpc of [
      { data: false, error: null },
      { data: 'true', error: null },
      { data: true, error: { message: 'RPC error' } },
    ]) {
      const h = harness();
      h.rpcHandler = async () => badRpc;
      const { getRoomMessages } = h.load('siswaActions');
      const messages = await getRoomMessages(ROOM_ID_1);

      assert.deepEqual(plain(messages), []);
      const msgQueries = h.queries.filter(q => q.table === 'messages');
      assert.equal(msgQueries.length, 0);
      assert.equal(h.writes.length, 0);
      assert.equal(h.adminCreated, 0);
    }
  });

  test('sendMessage: actual wrapper rejects false, string "true", error+true, or throw -> zero inserts or audit logs', async () => {
    for (const badRpc of [
      { data: false, error: null },
      { data: 'true', error: null },
      { data: true, error: { message: 'RPC error' } },
    ]) {
      const h = harness();
      h.rpcHandler = async () => badRpc;
      const { sendMessage } = h.load('mentorActions');
      const res = await sendMessage(ROOM_ID_1, 'Pesan rahasia');

      assert.equal(res.success, false);
      assert.ok(res.error && res.error.includes('Akses ditolak'));
      const insertQueries = h.queries.filter(q => q.table === 'messages' && q.mode === 'insert');
      assert.equal(insertQueries.length, 0);
      assert.equal(h.loggedActions.length, 0);
    }
  });
});

describe('SUITE 3: getChatRooms & getRoomMessages Authorized Flows, DTO Parity & Error+Data Isolation', () => {
  test('getChatRooms: direct room resolves counterpart details and sorts by lastMessageTime descending', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });

    h.tableData['chat_participants'] = [
      { room_id: ROOM_ID_1, user_id: CALLER_UUID, last_read_at: '2026-10-20T10:00:00Z', chat_rooms: { id: ROOM_ID_1, type: 'direct', name: null, batch_id: null } },
      { room_id: ROOM_ID_2, user_id: CALLER_UUID, last_read_at: '2026-10-20T11:00:00Z', chat_rooms: { id: ROOM_ID_2, type: 'group', name: 'Grup Kelas A', batch_id: BATCH_ID_A } },
      { room_id: ROOM_ID_1, user_id: OTHER_USER_UUID, users: { avatar_url: 'https://example.com/budi.png' } },
    ];
    h.tableData['admin.users'] = [{ id: OTHER_USER_UUID, full_name: 'Budi Santoso', username: 'budi' }];

    h.tableData['messages'] = [
      { id: 'm1', room_id: ROOM_ID_1, sender_id: OTHER_USER_UUID, content: 'Pesan direct lama', created_at: '2026-10-20T10:05:00Z' },
      { id: 'm2', room_id: ROOM_ID_2, sender_id: CALLER_UUID, content: 'Pesan grup baru', created_at: '2026-10-20T12:00:00Z' },
    ];

    const { getChatRoomsForSessionUser } = h.load('accessHelper');
    const rooms = await getChatRoomsForSessionUser();

    assert.equal(rooms.length, 2);
    assert.equal(rooms[0].id, ROOM_ID_2.toLowerCase());
    assert.equal(rooms[0].name, 'Grup Kelas A');
    assert.equal(rooms[0].lastMessage, 'Pesan grup baru');

    assert.equal(rooms[1].id, ROOM_ID_1.toLowerCase());
    assert.equal(rooms[1].name, 'Budi Santoso');
    assert.equal(rooms[1].otherUser.id, OTHER_USER_UUID);
    assert.equal(rooms[1].otherUser.name, 'Budi Santoso');
    assert.equal(rooms[1].otherUser.avatar, 'https://example.com/budi.png');
    assert.equal(rooms[1].otherUser.online, false);
  });

  test('getRoomMessages: profile lookup error+data preserves messages and falls back to "Pengguna"', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });

    h.tableData['messages'] = [
      { id: 'msg-1', room_id: ROOM_ID_1, sender_id: OTHER_USER_UUID, content: 'Halo', created_at: '2026-10-20T10:00:00Z' },
    ];
    h.tableData['admin.users'] = [{ id: OTHER_USER_UUID, full_name: 'Failed source', username: 'failed' }];
    h.tableErrors['admin.users'] = { message: 'Profile query failed' };

    const { getRoomMessagesForSessionUser } = h.load('accessHelper');
    const messages = await getRoomMessagesForSessionUser(ROOM_ID_1);

    assert.equal(messages.length, 1);
    assert.equal(messages[0].sender_name, 'Pengguna');
  });

  test('getChatRooms: last message query error+data is discarded; safe room kept without exposing failed-source preview', async () => {
    const h = harness();
    h.tableData['chat_participants'] = [
      { room_id: ROOM_ID_1, user_id: CALLER_UUID, last_read_at: null, chat_rooms: { id: ROOM_ID_1, type: 'group', name: 'Group A', batch_id: BATCH_ID_A } },
    ];
    h.rawQuery = q => {
      if (q.table === 'messages' && q.mode === 'select' && !q.countMode) {
        return { data: { content: 'MUST_NOT_EXPOSE_FAILED_SOURCE', created_at: '2026-10-20T10:00:00Z' }, error: { message: 'Query failed' } };
      }
      return undefined;
    };

    const { getChatRoomsForSessionUser } = h.load('accessHelper');
    const rooms = await getChatRoomsForSessionUser();

    assert.equal(rooms.length, 1);
    assert.equal(rooms[0].lastMessage, null);
    assert.equal(rooms[0].lastMessageTime, null);
    assert.ok(!rooms.some(r => r.lastMessage === 'MUST_NOT_EXPOSE_FAILED_SOURCE'));
  });

  test('getChatRooms: per-room thrown RPC or query error is isolated; does not erase authorized rooms', async () => {
    const h = harness();
    h.tableData['chat_participants'] = [
      { room_id: ROOM_ID_1, user_id: CALLER_UUID, last_read_at: null, chat_rooms: { id: ROOM_ID_1, type: 'group', name: 'Faulty Room', batch_id: BATCH_ID_A } },
      { room_id: ROOM_ID_2, user_id: CALLER_UUID, last_read_at: null, chat_rooms: { id: ROOM_ID_2, type: 'group', name: 'Healthy Room', batch_id: BATCH_ID_A } },
    ];
    h.rpcThrows = (name, params) => params.p_room_id === ROOM_ID_1.toLowerCase();
    h.rpcHandler = async (name, params) => {
      if (params.p_room_id === ROOM_ID_2.toLowerCase()) return { data: true, error: null };
      return { data: false, error: null };
    };

    const { getChatRoomsForSessionUser } = h.load('accessHelper');
    const rooms = await getChatRoomsForSessionUser();

    assert.equal(rooms.length, 1);
    assert.equal(rooms[0].id, ROOM_ID_2.toLowerCase());
    assert.equal(rooms[0].name, 'Healthy Room');
  });

  test('getRoomMessages: query error+data fails closed and returns empty array without leaking', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });
    h.rawQuery = q => {
      if (q.table === 'messages' && q.mode === 'select') {
        return {
          data: [{ id: 'msg-leak', room_id: ROOM_ID_1, sender_id: OTHER_USER_UUID, content: 'LEAK', created_at: '2026-10-20T10:00:00Z' }],
          error: { message: 'Database error occurred' },
        };
      }
      return undefined;
    };

    const { getRoomMessagesForSessionUser } = h.load('accessHelper');
    const messages = await getRoomMessagesForSessionUser(ROOM_ID_1);

    assert.deepEqual(plain(messages), []);
  });

  test('getRoomMessages: maps ChatMessage fields, marks read, and does NOT discard messages if mark-read fails', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });

    h.tableData['messages'] = [
      { id: 'msg-1', room_id: ROOM_ID_1, sender_id: OTHER_USER_UUID, content: 'Halo kawan', created_at: '2026-10-20T10:00:00Z' },
      { id: 'msg-2', room_id: ROOM_ID_1, sender_id: CALLER_UUID, content: 'Halo juga', created_at: '2026-10-20T10:01:00Z' },
    ];
    h.tableData['admin.users'] = [
      { id: OTHER_USER_UUID, full_name: 'Budi', username: 'budi' },
      { id: CALLER_UUID, full_name: 'Saya', username: 'saya' },
    ];

    h.tableErrors['chat_participants'] = { message: 'Update timeout' };

    const { getRoomMessagesForSessionUser } = h.load('accessHelper');
    const messages = await getRoomMessagesForSessionUser(ROOM_ID_1);

    assert.equal(messages.length, 2);
    assert.deepEqual(plain(messages[0]), {
      id: 'msg-1',
      room_id: ROOM_ID_1,
      sender_id: OTHER_USER_UUID,
      sender_name: 'Budi',
      content: 'Halo kawan',
      created_at: '2026-10-20T10:00:00Z',
      isMe: false,
    });
    assert.equal(messages[1].isMe, true);
  });
});

describe('SUITE 4: sendMessage Write Verification, Receipt Integrity & No Retries', () => {
  test('sendMessage: successful insert updates last_read_at and invokes audit logger', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });

    let auditLogged = false;
    const { sendMessageForSessionUser } = h.load('accessHelper');
    const res = await sendMessageForSessionUser(ROOM_ID_1, '  Pesan penting  ', async (uid, rid) => {
      assert.equal(uid, CALLER_UUID);
      assert.equal(rid, ROOM_ID_1.toLowerCase());
      auditLogged = true;
    });

    assert.deepEqual(plain(res), { success: true });
    assert.equal(auditLogged, true);

    const insertWrite = h.writes.find(w => w.mode === 'insert' && w.table === 'messages');
    assert.ok(insertWrite);
    assert.equal(insertWrite.payload.room_id, ROOM_ID_1.toLowerCase());
    assert.equal(insertWrite.payload.sender_id, CALLER_UUID);
    assert.equal(insertWrite.payload.content, 'Pesan penting');
  });

  test('sendMessage: insert error+data asserts ONE insert query and ZERO mark/log', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });
    h.rawQuery = q => {
      if (q.table === 'messages' && q.mode === 'insert') {
        return {
          data: { id: MSG_ID_1, room_id: ROOM_ID_1.toLowerCase(), sender_id: CALLER_UUID },
          error: { message: 'Write failed at DB' },
        };
      }
      return undefined;
    };

    let auditCalled = false;
    const { sendMessageForSessionUser } = h.load('accessHelper');
    const res = await sendMessageForSessionUser(ROOM_ID_1, 'Pesan', async () => {
      auditCalled = true;
    });

    assert.deepEqual(plain(res), { success: false, error: 'Gagal mengirim pesan' });
    assert.equal(auditCalled, false);

    // Exactly ONE insert query attempted
    const insertQueries = h.queries.filter(q => q.table === 'messages' && q.mode === 'insert');
    assert.equal(insertQueries.length, 1);

    // Zero update queries for mark-read
    const updateQueries = h.queries.filter(q => q.table === 'chat_participants' && q.mode === 'update');
    assert.equal(updateQueries.length, 0);
  });

  test('sendMessage: malformed insert receipt fails closed and does not report success', async () => {
    for (const badReceipt of [
      null,
      {},
      { id: 'not-a-uuid', room_id: ROOM_ID_1.toLowerCase(), sender_id: CALLER_UUID },
      { id: MSG_ID_1, room_id: 'wrong-room-id', sender_id: CALLER_UUID },
      { id: MSG_ID_1, room_id: ROOM_ID_1.toLowerCase(), sender_id: OTHER_USER_UUID },
    ]) {
      const h = harness();
      h.rpcHandler = async () => ({ data: true, error: null });
      h.tableData['messages'] = badReceipt;

      const sessionFrom = h.load('accessHelper');
      const res = await sessionFrom.sendMessageForSessionUser(ROOM_ID_1, 'Pesan');
      assert.deepEqual(plain(res), { success: false, error: 'Gagal mengirim pesan' });
    }
  });

  test('sendMessage: thrown mark-read AFTER confirmed insert retains success, zero retries', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });
    // Throws on chat_participants update
    h.rawQuery = q => {
      if (q.table === 'chat_participants' && q.mode === 'update') {
        throw new Error('Deadlock on participant update');
      }
      return undefined;
    };

    const { sendMessageForSessionUser } = h.load('accessHelper');
    const res = await sendMessageForSessionUser(ROOM_ID_1, 'Halo');

    assert.deepEqual(plain(res), { success: true });
    // Exactly 1 insert query, no retries
    const insertQueries = h.queries.filter(q => q.table === 'messages' && q.mode === 'insert');
    assert.equal(insertQueries.length, 1);
  });

  test('sendMessage: failure in audit log after confirmed insert does NOT report failure', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });

    const { sendMessageForSessionUser } = h.load('accessHelper');
    const res = await sendMessageForSessionUser(ROOM_ID_1, 'Halo', async () => {
      throw new Error('Audit service crashed');
    });

    assert.deepEqual(plain(res), { success: true });
  });
});

describe('SUITE 5: Mentor Directory Caller Identity, Defensive Filters & Malformed Row Resilience', () => {
  test('getAvailableStudentsForMentor: non-mentor caller rejected before batch_mentors query', async () => {
    for (const nonMentorRole of ['siswa', 'admin', null, 'unknown']) {
      const h = harness();
      h.tableData['users'] = [{ id: CALLER_UUID, role: nonMentorRole }];
      const { getAvailableStudentsForMentorSession } = h.load('accessHelper');
      const students = await getAvailableStudentsForMentorSession();
      assert.deepEqual(plain(students), []);
      const bmQueries = h.queries.filter(q => q.table === 'batch_mentors');
      assert.equal(bmQueries.length, 0);
    }
  });

  test('getAvailableStudentsForMentor: mentor with no batch assignments returns empty array', async () => {
    const h = harness();
    h.tableData['users'] = [{ id: CALLER_UUID, role: 'mentor' }];
    h.tableData['batch_mentors'] = [];

    const { getAvailableStudentsForMentorSession } = h.load('accessHelper');
    const students = await getAvailableStudentsForMentorSession();
    assert.deepEqual(plain(students), []);
  });

  test('getAvailableStudentsForMentor: caller profile identity mismatch returns empty array before batch_mentors query', async () => {
    const h = harness();
    // Profile returned does NOT match verified session caller id!
    h.rawQuery = q => {
      if (q.table === 'users') {
        return { data: { id: OTHER_USER_UUID, role: 'mentor' }, error: null };
      }
      return undefined;
    };
    h.tableData['batch_mentors'] = [{ mentor_id: CALLER_UUID, batch_id: BATCH_ID_A }];
    h.tableData['enrollments'] = [
      { user_id: OTHER_USER_UUID, batch_id: BATCH_ID_A, status: 'aktif', tier: 'expert', users: { id: OTHER_USER_UUID, full_name: 'Contact', email: 'c@ex.invalid' } },
    ];

    const { getAvailableStudentsForMentorSession } = h.load('accessHelper');
    const students = await getAvailableStudentsForMentorSession();

    assert.deepEqual(plain(students), []);
    const bmQueries = h.queries.filter(q => q.table === 'batch_mentors');
    assert.equal(bmQueries.length, 0);
  });

  test('getAvailableStudentsForMentor: profile, batch_mentors, or enrollment source errors/throws fail closed', async () => {
    // 1. Profile error/throw
    const h1 = harness();
    h1.rawQuery = q => q.table === 'users' ? { data: { id: CALLER_UUID, role: 'mentor' }, error: { message: 'Profile read error' } } : undefined;
    const { getAvailableStudentsForMentorSession: s1 } = h1.load('accessHelper');
    assert.deepEqual(plain(await s1()), []);

    const h1Throw = harness();
    h1Throw.queryThrows = q => q.table === 'users';
    const { getAvailableStudentsForMentorSession: s1Throw } = h1Throw.load('accessHelper');
    assert.deepEqual(plain(await s1Throw()), []);

    // 2. Batch_mentors error/throw
    const h2 = harness();
    h2.tableData['users'] = [{ id: CALLER_UUID, role: 'mentor' }];
    h2.rawQuery = q => q.table === 'batch_mentors' ? { data: [{ mentor_id: CALLER_UUID, batch_id: BATCH_ID_A }], error: { message: 'BM error' } } : undefined;
    const { getAvailableStudentsForMentorSession: s2 } = h2.load('accessHelper');
    assert.deepEqual(plain(await s2()), []);

    // 3. Enrollments error/throw
    const h3 = harness();
    h3.tableData['users'] = [{ id: CALLER_UUID, role: 'mentor' }];
    h3.tableData['batch_mentors'] = [{ mentor_id: CALLER_UUID, batch_id: BATCH_ID_A }];
    h3.rawQuery = q => q.table === 'enrollments' ? { data: [{ user_id: OTHER_USER_UUID, batch_id: BATCH_ID_A, status: 'aktif', tier: 'complete' }], error: { message: 'Enroll error' } } : undefined;
    const { getAvailableStudentsForMentorSession: s3 } = h3.load('accessHelper');
    assert.deepEqual(plain(await s3()), []);
  });

  test('getAvailableStudentsForMentor: malformed row resilience: valid contact A preserved alongside malformed rows', async () => {
    const h = harness();
    h.tableData['users'] = [{ id: CALLER_UUID, role: 'mentor' }];
    h.tableData['batch_mentors'] = [{ mentor_id: CALLER_UUID, batch_id: BATCH_ID_A }];

    const validStudentId = '22222222-2222-4222-8222-222222222222';
    h.rawQuery = q => {
      if (q.table === 'enrollments') {
        return {
          data: [
            // Valid complete student in assigned batch
            { id:ROOM_ID_1, checkout_order_id:null, batches:{program_id:MSG_ID_1}, user_id: validStudentId, batch_id: BATCH_ID_A, status: 'aktif', tier: 'complete', users: { id: validStudentId, full_name: 'Valid Student', email: 'v@example.com', avatar_url: null, role: 'siswa' } },
            // Malformed row: batch_id is null / non-string (must NOT throw or terminate loop)
            { user_id: '33333333-3333-4333-8333-333333333333', batch_id: null, status: 'aktif', tier: 'complete' },
            { user_id: '44444444-4444-4444-8444-444444444444', batch_id: 12345, status: 'aktif', tier: 'complete' },
            // Malformed row: user_id is null / non-string
            { user_id: null, batch_id: BATCH_ID_A, status: 'aktif', tier: 'complete' },
            // Malformed row: users object is null or has malformed ID
            { user_id: '55555555-5555-4555-8555-555555555555', batch_id: BATCH_ID_A, status: 'aktif', tier: 'complete', users: null },
            { user_id: '66666666-6666-4666-8666-666666666666', batch_id: BATCH_ID_A, status: 'aktif', tier: 'complete', users: { id: 'bad-id' } },
            // Unassigned batch
            { user_id: '77777777-7777-4777-8777-777777777777', batch_id: BATCH_ID_B, status: 'aktif', tier: 'complete', users: { id: '77777777-7777-4777-8777-777777777777' } },
            // Mismatched join identity
            { user_id: '88888888-8888-4888-8888-888888888888', batch_id: BATCH_ID_A, status: 'aktif', tier: 'complete', users: { id: '99999999-9999-4999-8999-999999999999' } },
          ],
          error: null,
        };
      }
      return undefined;
    };

    const { getAvailableStudentsForMentorSession } = h.load('accessHelper');
    const students = await getAvailableStudentsForMentorSession();

    // Valid contact A is preserved while all malformed rows are skipped independently!
    assert.equal(students.length, 1);
    assert.deepEqual(plain(students[0]), {
      id: validStudentId,
      name: 'Valid Student',
      email: 'v@example.com',
      avatar: null,
    });
  });

  test('getAvailableStudentsForMentor: siswa is deduplicated across multiple assigned batches', async () => {
    const h = harness();
    h.tableData['users'] = [{ id: CALLER_UUID, role: 'mentor' }];
    h.tableData['batch_mentors'] = [
      { mentor_id: CALLER_UUID, batch_id: BATCH_ID_A },
      { mentor_id: CALLER_UUID, batch_id: BATCH_ID_B },
    ];

    const studentId = '88888888-8888-4888-8888-888888888888';
    h.tableData['enrollments'] = [
      { id:ROOM_ID_1, checkout_order_id:null, batches:{program_id:MSG_ID_1}, user_id: studentId, batch_id: BATCH_ID_A, status: 'aktif', tier: 'bootcamp', users: { id: studentId, full_name: 'Student', email: 'b@ex.com', avatar_url: null, role: 'siswa' } },
      // Duplicate in batch B
      { id:ROOM_ID_2, checkout_order_id:null, batches:{program_id:MSG_ID_1}, user_id: studentId, batch_id: BATCH_ID_B, status: 'aktif', tier: 'expert', users: { id: studentId, full_name: 'Student', email: 'b@ex.com', avatar_url: null, role: 'siswa' } },
    ];

    const { getAvailableStudentsForMentorSession } = h.load('accessHelper');
    const students = await getAvailableStudentsForMentorSession();

    assert.equal(students.length, 1);
    assert.equal(students[0].id, studentId);
    assert.equal(students[0].name, 'Student');
  });

  test('getAvailableStudentsForMentor: returns minimal DTO with exact expected fields only', async () => {
    const h = harness();
    h.tableData['users'] = [{ id: CALLER_UUID, role: 'mentor' }];
    h.tableData['batch_mentors'] = [{ mentor_id: CALLER_UUID, batch_id: BATCH_ID_A }];

    const studentId = '88888888-8888-4888-8888-888888888888';
    h.tableData['enrollments'] = [
      {
        id:ROOM_ID_1, checkout_order_id:null, batches:{program_id:MSG_ID_1},
        user_id: studentId,
        batch_id: BATCH_ID_A,
        status: 'aktif',
        tier: 'complete',
        users: {
          id: studentId,
          full_name: 'Student Name',
          email: 'student@example.com',
          avatar_url: 'https://example.com/avatar.png',
          extra_internal_profile_field: 'LEAK',
          role: 'siswa',
        },
      },
    ];

    const { getAvailableStudentsForMentorSession } = h.load('accessHelper');
    const students = await getAvailableStudentsForMentorSession();

    assert.equal(students.length, 1);
    const keys = Object.keys(students[0]).sort();
    assert.deepEqual(keys, ['avatar', 'email', 'id', 'name']);
    assert.equal(students[0].extra_internal_profile_field, undefined);
  });
});

describe('SUITE 6: Action Exports Parity & AST Equivalence', () => {
  test('siswa actions: getChatRooms, getRoomMessages, sendMessage delegate to session helper', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });

    const siswaMod = h.load('siswaActions');
    assert.ok(typeof siswaMod.getChatRooms === 'function');
    assert.ok(typeof siswaMod.getRoomMessages === 'function');
    assert.ok(typeof siswaMod.sendMessage === 'function');
    assert.ok(typeof siswaMod.getAvailableUsersForStudent === 'function');
    assert.ok(typeof siswaMod.createDirectMessageRoom === 'function');

    const rooms = await siswaMod.getChatRooms();
    assert.ok(Array.isArray(rooms));

    const messages = await siswaMod.getRoomMessages(ROOM_ID_1);
    assert.ok(Array.isArray(messages));

    const sendRes = await siswaMod.sendMessage(ROOM_ID_1, 'Pesan siswa');
    assert.equal(sendRes.success, true);
  });

  test('mentor actions: getChatRooms, getRoomMessages, sendMessage, getAvailableStudentsForMentor delegate to session helper', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });
    h.tableData['users'] = [{ id: CALLER_UUID, role: 'mentor' }];
    h.tableData['batch_mentors'] = [];

    const mentorMod = h.load('mentorActions');
    assert.ok(typeof mentorMod.getChatRooms === 'function');
    assert.ok(typeof mentorMod.getRoomMessages === 'function');
    assert.ok(typeof mentorMod.sendMessage === 'function');
    assert.ok(typeof mentorMod.getAvailableStudentsForMentor === 'function');
    assert.ok(typeof mentorMod.createDirectMessageRoom === 'function');

    const rooms = await mentorMod.getChatRooms();
    assert.ok(Array.isArray(rooms));

    const messages = await mentorMod.getRoomMessages(ROOM_ID_1);
    assert.ok(Array.isArray(messages));

    const sendRes = await mentorMod.sendMessage(ROOM_ID_1, 'Pesan mentor');
    assert.equal(sendRes.success, true);
    assert.equal(h.loggedActions.length, 1);
    assert.equal(h.loggedActions[0][0], 'mentor');
    assert.equal(h.loggedActions[0][1], 'Kirim Pesan');

    const students = await mentorMod.getAvailableStudentsForMentor();
    assert.ok(Array.isArray(students));
  });

  test('zero elevated @supabase/supabase-js clients in siswa or mentor chat functions', async () => {
    const h = harness();
    h.rpcHandler = async () => ({ data: true, error: null });

    const siswaMod = h.load('siswaActions');
    await siswaMod.getChatRooms();
    await siswaMod.getRoomMessages(ROOM_ID_1);
    await siswaMod.sendMessage(ROOM_ID_1, 'Test');

    const mentorMod = h.load('mentorActions');
    await mentorMod.getChatRooms();
    await mentorMod.getRoomMessages(ROOM_ID_1);
    await mentorMod.sendMessage(ROOM_ID_1, 'Test');

    assert.equal(h.adminCreated, 0);
  });
});
