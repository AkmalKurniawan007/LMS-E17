// Actual TS/TSX offline tests for Buyer Chat History Navigation (Stage 4C-3C).
// Covers: Server Component page auth/redirects/data minimization, Server Action read delegates
// & strict RPC contract, Client Component lifecycle/invalidation/no-composer/top-clearance/whitespace,
// robust manual refresh lifecycle & concurrency, and Kelas Saya link integration.
// NO env/secrets, NO DB connections, NO SQL execution, NO network/email/Next server.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function loadModule(filePath, resolveHook, createChatAdminClient = () => { throw Error('Unexpected chat profile lookup'); }) {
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
  const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `Transpilation error in ${filePath}`);

  const mod = new Module(absPath, module);
  mod.filename = absPath;
  mod.require = name => {
    if(require('./enrollment-authority-loader.cjs').names.has(name)) return require('./enrollment-authority-loader.cjs').authorityDependency(name,resolveHook);
    if(filePath==='src/lib/chat-access.server.ts' && name==='@/utils/supabase/admin') return {createAdminClient:createChatAdminClient};
    return resolveHook(name);
  };
  mod._compile(result.outputText, absPath);
  return mod.exports;
}

const CALLER_UUID = '11111111-2222-4333-8444-555555555555';
const OTHER_USER_UUID = '99999999-8888-4777-8666-555555555555';
const ROOM_ID_1 = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ROOM_ID_2 = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const MSG_ID_1 = '12345678-1234-4234-8234-123456789abc';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

// Client harness for rendering React components with state, effects, and actions
function createClientHarness(locale = 'id') {
  global.window = {
    location: { href: '' },
    confirm: () => false,
  };

  const h = {
    values: [],
    effects: [],
    pending: [],
    index: 0,
    dirty: true,
    tree: null,
    unsubscribed: false,
    authCallback: null,
    stateSetterCallsAfterUnmount: 0,
    isUnmounted: false,
    roomsData: [
      {
        id: ROOM_ID_1,
        type: 'group',
        name: 'Grup Batch Mentoring 1',
        batch_id: 'batch-1',
        lastMessage: 'Halo peserta batch!',
        lastMessageTime: '2026-10-20T10:00:00Z',
        unreadCount: 0,
      },
    ],
    messagesData: {
      [ROOM_ID_1]: [
        {
          id: MSG_ID_1,
          room_id: ROOM_ID_1,
          sender_id: OTHER_USER_UUID,
          sender_name: 'Mentor Budi',
          content: 'Halo peserta batch!',
          created_at: '2026-10-20T10:00:00Z',
          isMe: false,
        },
      ],
    },
    roomsThrows: false,
    messagesThrows: false,
    roomsDeferred: null,
    messagesDeferred: null,
    roomsCallCount: 0,
    messagesCalls: [],
  };

  const hooks = {
    useState(initial) {
      const i = h.index++;
      if (!(i in h.values)) h.values[i] = initial;
      return [
        h.values[i],
        value => {
          if (h.isUnmounted) {
            h.stateSetterCallsAfterUnmount++;
          }
          const next = typeof value === 'function' ? value(h.values[i]) : value;
          if (!Object.is(next, h.values[i])) {
            h.values[i] = next;
            h.dirty = true;
          }
        },
      ];
    },
    useRef(initial) {
      const i = h.index++;
      if (!(i in h.values)) h.values[i] = { current: initial };
      return h.values[i];
    },
    useEffect(fn, deps) {
      const i = h.index++;
      const old = h.effects[i];
      if (!old || deps.some((d, j) => !Object.is(d, old.deps[j]))) {
        h.pending.push({ i, fn, deps });
      }
    },
  };
  hooks.default = hooks;

  const mockClient = {
    auth: {
      onAuthStateChange(cb) {
        h.authCallback = cb;
        return {
          data: {
            subscription: {
              unsubscribe() {
                h.unsubscribed = true;
              },
            },
          },
        };
      },
    },
  };

  const mockActions = {
    getChatRooms: async () => {
      h.roomsCallCount++;
      if (h.roomsThrows) throw new Error('Failed to load rooms');
      if (h.roomsDeferred) return h.roomsDeferred.promise;
      return h.roomsData;
    },
    getRoomMessages: async (roomId) => {
      h.messagesCalls.push(roomId);
      if (h.messagesThrows) throw new Error('Failed to load messages');
      if (h.messagesDeferred) return h.messagesDeferred.promise;
      return h.messagesData[roomId] || [];
    },
  };

  const jsx = (type, props) => ({ type, props: props || {} });

  const clientModule = loadModule(
    'src/app/[locale]/(marketing)/pembeli/riwayat-chat/client.tsx',
    (dep) => {
      if (dep === 'react') return hooks;
      if (dep === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
      if (dep === 'next/link') return { default: 'a' };
      if (dep === '@/utils/supabase/client') return { createClient: () => mockClient };
      if (dep === 'lucide-react') return new Proxy({}, { get: (_, key) => String(key) });
      if (dep === '@/components/marketing/MarketingHeader') return { default: 'MarketingHeader' };
      if (dep === '@/components/marketing/sections/FooterSection') return { default: 'Footer' };
      if (dep === './actions') return mockActions;
      if (dep === 'next-intl') return require('./intl-test-messages.cjs').nextIntlMock(() => 'id');
      throw new Error(`Unexpected dependency in client test: ${dep}`);
    }
  );

  function expand(node) {
    if (Array.isArray(node)) return node.map(expand);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return {
      ...node,
      props: {
        ...node.props,
        children: expand(node.props.children),
      },
    };
  }

  h.render = () => {
    h.index = 0;
    h.pending = [];
    h.dirty = false;
    h.tree = expand(clientModule.default({ locale }));
    for (const e of h.pending) {
      h.effects[e.i]?.cleanup?.();
      h.effects[e.i] = { deps: e.deps, cleanup: e.fn() };
    }
  };

  h.flush = async () => {
    for (let i = 0; i < 25; i++) {
      if (h.dirty) h.render();
      await new Promise(setImmediate);
      if (!h.dirty) return;
    }
    throw new Error('Mock client render did not settle');
  };

  h.unmount = () => {
    h.isUnmounted = true;
    for (const e of h.effects) e?.cleanup?.();
  };

  h.nodes = (predicate) => {
    const found = [];
    function walk(n) {
      if (Array.isArray(n)) return n.forEach(walk);
      if (n && typeof n === 'object') {
        if (predicate(n)) found.push(n);
        walk(n.props?.children);
      }
    }
    walk(h.tree);
    return found;
  };

  h.text = () => {
    function text(n) {
      if (Array.isArray(n)) return n.map(text).join(' ');
      if (n && typeof n === 'object') return text(n.props?.children);
      return n == null || typeof n === 'boolean' ? '' : String(n);
    }
    return text(h.tree);
  };

  return h;
}

describe('SUITE 1: Server Component Auth & Redirect Boundaries (BuyerChatHistoryPage)', () => {
  function createPageRunner(authResult, options = {}) {
    let redirectedTo = null;

    const mockSupabase = {
      auth: {
        getUser: async () => {
          if (options.getUserThrows) throw new Error('Network failure in auth');
          return authResult;
        },
      },
    };

    const pageModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/page.tsx',
      (dep) => {
        if (dep === 'next/navigation') {
          return {
            redirect: (url) => {
              redirectedTo = url;
              const err = new Error('NEXT_REDIRECT');
              err.digest = `NEXT_REDIRECT;replace;${url};307;`;
              throw err;
            },
          };
        }
        if (dep === '@/utils/supabase/server') {
          return {
            createClient: async () => {
              if (options.createClientThrows) throw new Error('Supabase client init error');
              return mockSupabase;
            },
          };
        }
        if (dep === '@/i18n/routing') {
          return {
            routing: {
              locales: ['id', 'en'],
              defaultLocale: 'id',
            },
          };
        }
        if (dep === './client') {
          return {
            default: (props) => ({ type: 'ChatHistoryClient', props }),
          };
        }
        if (dep === 'react/jsx-runtime') {
          return {
            jsx: (type, props) => ({ type, props }),
            jsxs: (type, props) => ({ type, props }),
          };
        }
        throw new Error(`Unexpected dependency in page test: ${dep}`);
      }
    );

    return {
      run: async (params) => {
        try {
          const rendered = await pageModule.default({ params });
          return { rendered, redirectedTo: null };
        } catch (err) {
          if (err?.message === 'NEXT_REDIRECT') {
            return { rendered: null, redirectedTo };
          }
          throw err;
        }
      },
    };
  }

  test('1.1 Anonymous session caller is rejected and redirected to safe login path', async () => {
    const runner = createPageRunner({ data: { user: null }, error: null });
    const { redirectedTo, rendered } = await runner.run();
    assert.equal(rendered, null);
    assert.equal(redirectedTo, '/pembeli/login?next=/pembeli/riwayat-chat');
  });

  test('1.2 Session auth-error with user object present (error+data) fails closed and redirects to login', async () => {
    const runner = createPageRunner({
      data: { user: { id: CALLER_UUID, email: 'fake@example.invalid' } },
      error: { message: 'Invalid JWT signature' },
    });
    const { redirectedTo, rendered } = await runner.run();
    assert.equal(rendered, null);
    assert.equal(redirectedTo, '/pembeli/login?next=/pembeli/riwayat-chat');
  });

  test('1.3 Thrown error during getUser / createClient fails closed and redirects to login', async () => {
    const runner = createPageRunner(null, { getUserThrows: true });
    const { redirectedTo, rendered } = await runner.run();
    assert.equal(rendered, null);
    assert.equal(redirectedTo, '/pembeli/login?next=/pembeli/riwayat-chat');
  });

  test('1.4 Malformed user ID (non-string, missing, or invalid UUID format) fails closed and redirects to login', async () => {
    for (const badId of [null, undefined, 12345, 'not-a-uuid', 'zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz']) {
      const runner = createPageRunner({ data: { user: { id: badId } }, error: null });
      const { redirectedTo, rendered } = await runner.run();
      assert.equal(rendered, null);
      assert.equal(redirectedTo, '/pembeli/login?next=/pembeli/riwayat-chat');
    }
  });

  test('1.5 Authenticated user with role NULL and inactive canonical status is allowed (renders client shell with locale only, no serialized initialUser)', async () => {
    const runner = createPageRunner({
      data: {
        user: {
          id: CALLER_UUID.toUpperCase(), // Mixed case UUID test
          email: 'inactive_buyer@example.invalid',
          role: null, // role is NULL
        },
      },
      error: null,
    });
    const { redirectedTo, rendered } = await runner.run();
    assert.equal(redirectedTo, null);
    assert.ok(rendered);
    assert.equal(typeof rendered.type, 'function');
    assert.equal(rendered.props.locale, 'id');
    // Data minimization: verify initialUser is NOT passed to client
    assert.equal(rendered.props.initialUser, undefined);
  });

  test('1.6 Page ignores arbitrary user-ID input from props / caller (session-only identity; no identity authority from client)', async () => {
    const runner = createPageRunner({
      data: { user: { id: CALLER_UUID, email: 'real@example.invalid' } },
      error: null,
    });
    const { rendered } = await runner.run(Promise.resolve({ userId: OTHER_USER_UUID, locale: 'id' }));
    assert.ok(rendered);
    assert.equal(rendered.props.initialUser, undefined);
    assert.equal(rendered.props.locale, 'id');
  });

  test('1.7 Localized routing: locale = "en" redirects to /en/pembeli/login?next=/en/pembeli/riwayat-chat, invalid falls back safely to default', async () => {
    const runnerEn = createPageRunner({ data: { user: null }, error: null });
    const resEn = await runnerEn.run(Promise.resolve({ locale: 'en' }));
    assert.equal(resEn.redirectedTo, '/en/pembeli/login?next=/en/pembeli/riwayat-chat');

    const runnerInvalid = createPageRunner({ data: { user: null }, error: null });
    const resInvalid = await runnerInvalid.run(Promise.resolve({ locale: 'fr' }));
    assert.equal(resInvalid.redirectedTo, '/pembeli/login?next=/pembeli/riwayat-chat');
  });
});

describe('SUITE 2: Server Action Read Delegates & Strict Boundary (actions.ts)', () => {
  test('2.1 actions.ts exports strictly two functions (getChatRooms, getRoomMessages) and zero mutations/writes', () => {
    const actionsModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') return {};
        throw new Error(`Unexpected dependency in actions: ${dep}`);
      }
    );

    const exportedKeys = Object.keys(actionsModule);
    assert.deepEqual(exportedKeys.sort(), ['getChatRooms', 'getRoomMessages'].sort());
    assert.equal(typeof actionsModule.getChatRooms, 'function');
    assert.equal(typeof actionsModule.getRoomMessages, 'function');

    // Verify absence of write operations
    assert.equal(actionsModule.sendMessage, undefined);
    assert.equal(actionsModule.createRoom, undefined);
    assert.equal(actionsModule.createDirectMessageRoom, undefined);
  });

  test('2.2 getChatRooms() delegates directly to getChatRoomsForSessionUser()', async () => {
    let helperCalled = false;
    const mockRooms = [{ id: ROOM_ID_1, type: 'group', name: 'Batch 1' }];

    const actionsModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') {
          return {
            getChatRoomsForSessionUser: async () => {
              helperCalled = true;
              return mockRooms;
            },
          };
        }
        throw new Error(`Unexpected dependency: ${dep}`);
      }
    );

    const result = await actionsModule.getChatRooms();
    assert.equal(helperCalled, true);
    assert.deepEqual(result, mockRooms);
  });

  test('2.3 getRoomMessages(roomId) rejects non-string or malformed UUID without calling helper', async () => {
    let helperCalled = false;

    const actionsModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') {
          return {
            getRoomMessagesForSessionUser: async () => {
              helperCalled = true;
              return [];
            },
          };
        }
        throw new Error(`Unexpected dependency: ${dep}`);
      }
    );

    for (const badRoomId of [null, undefined, 12345, '', 'not-a-uuid', 'abc']) {
      const result = await actionsModule.getRoomMessages(badRoomId);
      assert.deepEqual(result, []);
      assert.equal(helperCalled, false);
    }
  });

  test('2.4 getRoomMessages(roomId) delegates valid UUID room to helper and normalizes input', async () => {
    let passedRoomId = null;
    const mockMessages = [{ id: MSG_ID_1, content: 'Test' }];

    const actionsModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') {
          return {
            getRoomMessagesForSessionUser: async (cleanId) => {
              passedRoomId = cleanId;
              return mockMessages;
            },
          };
        }
        throw new Error(`Unexpected dependency: ${dep}`);
      }
    );

    const result = await actionsModule.getRoomMessages(`  ${ROOM_ID_1.toUpperCase()}  `);
    assert.equal(passedRoomId, ROOM_ID_1.toLowerCase());
    assert.deepEqual(result, mockMessages);
  });

  test('2.5 Delegation to actual server helper: unauthenticated caller returns empty list (fail closed)', async () => {
    const tierModule = loadModule('src/lib/access-tier.ts', () => {
      throw new Error('access-tier has no deps');
    });

    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    };

    const serverAccessHelper = loadModule(
      'src/lib/chat-access.server.ts',
      (dep) => {
        if (dep === 'server-only') return {};
        if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
        if (dep === '@/lib/access-tier') return tierModule;
        throw new Error(`Unexpected helper dependency: ${dep}`);
      }
    );

    const actionsModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') return serverAccessHelper;
        throw new Error(`Unexpected action dependency: ${dep}`);
      }
    );

    const rooms = await actionsModule.getChatRooms();
    assert.deepEqual(rooms, []);

    const messages = await actionsModule.getRoomMessages(ROOM_ID_1);
    assert.deepEqual(messages, []);
  });

  test('2.6 Delegation to actual server helper: strict boolean mode on RPC app_can_access_chat_room — non-true / error denies with zero sensitive selects/marks', async () => {
    const tierModule = loadModule('src/lib/access-tier.ts', () => {});
    let rpcResponse = { data: false, error: null };
    let sensitiveMessageSelects = 0;
    let sensitiveLastReadUpdates = 0;

    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: CALLER_UUID } }, error: null }),
      },
      rpc: async (name, params) => {
        if (name === 'app_can_access_chat_room') {
          return rpcResponse;
        }
        return { data: null, error: null };
      },
      from: (table) => {
        return {
          select: () => {
            if (table === 'messages') sensitiveMessageSelects++;
            return {
              eq: () => ({
                order: () => Promise.resolve({ data: [{ id: MSG_ID_1, content: 'leaked?' }], error: null }),
              }),
            };
          },
          update: (payload) => {
            if (table === 'chat_participants') sensitiveLastReadUpdates++;
            return {
              eq: () => ({
                eq: () => Promise.resolve({ data: null, error: null }),
              }),
            };
          },
        };
      },
    };

    const serverAccessHelper = loadModule(
      'src/lib/chat-access.server.ts',
      (dep) => {
        if (dep === 'server-only') return {};
        if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
        if (dep === '@/lib/access-tier') return tierModule;
        throw new Error(`Unexpected helper dependency: ${dep}`);
      }
    );

    const actionsModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') return serverAccessHelper;
        throw new Error(`Unexpected action dependency: ${dep}`);
      }
    );

    // Test false, null, 1, 'true', and error
    const testCases = [
      { data: false, error: null },
      { data: null, error: null },
      { data: 1, error: null },
      { data: 'true', error: null },
      { data: true, error: { message: 'Database failure' } },
    ];

    for (const tc of testCases) {
      rpcResponse = tc;
      sensitiveMessageSelects = 0;
      sensitiveLastReadUpdates = 0;

      const res = await actionsModule.getRoomMessages(ROOM_ID_1);
      assert.deepEqual(res, []);
      // Spies prove: RPC denied paths execute zero sensitive message selects and zero last_read_at updates
      assert.equal(sensitiveMessageSelects, 0, `Denied RPC case ${JSON.stringify(tc)} executed sensitive message selects`);
      assert.equal(sensitiveLastReadUpdates, 0, `Denied RPC case ${JSON.stringify(tc)} executed sensitive last_read_at updates`);
    }
  });

  test('2.7 Actual positive-authorized wrapper list+message path: executes expected selects, p_for_write: false, own last_read_at only, and returns minimal DTOs', async () => {
    const tierModule = loadModule('src/lib/access-tier.ts', () => {});
    const rpcCalls = [];
    const tableSelects = [];
    const updates = [];

    const mockSupabase = {
      auth: {
        getUser: async () => ({ data: { user: { id: CALLER_UUID } }, error: null }),
      },
      rpc: async (name, params) => {
        rpcCalls.push({ name, params });
        if (name === 'app_can_access_chat_room') {
          assert.equal(params.p_for_write, false, 'Read actions must strictly pass p_for_write: false');
          return { data: true, error: null };
        }
        return { data: null, error: null };
      },
      from: (table) => {
        const filters = [];
        return {
          select: (fields, options) => {
            tableSelects.push({ table, fields, options });
            return {
              eq: (col, val) => {
                filters.push([col, val]);
                if (table === 'chat_participants' && col === 'user_id') {
                  return Promise.resolve({
                    data: [
                      {
                        room_id: ROOM_ID_1,
                        last_read_at: '2026-10-19T00:00:00Z',
                        chat_rooms: {
                          id: ROOM_ID_1,
                          type: 'group',
                          name: 'Grup Batch 1',
                          batch_id: 'batch-1',
                        },
                      },
                    ],
                    error: null,
                  });
                }
                return {
                  order: (orderCol, orderOpts) => {
                    if (table === 'messages' && orderOpts?.ascending === false) {
                      // Last message query in getChatRooms
                      return {
                        limit: () => ({
                          maybeSingle: () => Promise.resolve({
                            data: { content: 'Last announcement', created_at: '2026-10-20T12:00:00Z' },
                            error: null,
                          }),
                        }),
                      };
                    }
                    if (table === 'messages' && orderOpts?.ascending === true) {
                      // Messages query in getRoomMessages
                      return Promise.resolve({
                        data: [
                          {
                            id: MSG_ID_1,
                            room_id: ROOM_ID_1,
                            sender_id: OTHER_USER_UUID,
                            content: 'Halo teman-teman!',
                            created_at: '2026-10-20T10:00:00Z',
                          },
                          {
                            id: 'msg-own',
                            room_id: ROOM_ID_1,
                            sender_id: CALLER_UUID,
                            content: 'Siap mentor!',
                            created_at: '2026-10-20T10:05:00Z',
                          },
                        ],
                        error: null,
                      });
                    }
                    return Promise.resolve({ data: [], error: null });
                  },
                  gt: () => Promise.resolve({ count: 1, error: null }),
                };
              },
            };
          },
          update: (payload) => {
            return {
              eq: (col1, val1) => ({
                eq: (col2, val2) => {
                  updates.push({ table, payload, filters: [[col1, val1], [col2, val2]] });
                  return Promise.resolve({ data: null, error: null });
                },
              }),
            };
          },
        };
      },
    };

    const serverAccessHelper = loadModule(
      'src/lib/chat-access.server.ts',
      (dep) => {
        if (dep === 'server-only') return {};
        if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabase };
        if (dep === '@/lib/access-tier') return tierModule;
        throw new Error(`Unexpected helper dependency: ${dep}`);
      },
      () => ({
        from: () => ({ select: () => ({ in: async () => ({
          data: [
            { id: OTHER_USER_UUID, full_name: 'Mentor Budi', username: 'budi' },
            { id: CALLER_UUID, full_name: 'Saya', username: 'saya' },
          ],
          error: null,
        }) }) }),
      })
    );

    const actionsModule = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') return serverAccessHelper;
        throw new Error(`Unexpected action dependency: ${dep}`);
      }
    );

    // 1. Positive getChatRooms()
    const rooms = await actionsModule.getChatRooms();
    assert.equal(rooms.length, 1);
    assert.equal(rooms[0].id, ROOM_ID_1);
    assert.equal(rooms[0].name, 'Grup Batch 1');
    assert.equal(rooms[0].lastMessage, 'Last announcement');

    // 2. Positive getRoomMessages()
    const messages = await actionsModule.getRoomMessages(ROOM_ID_1);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].isMe, false);
    assert.equal(messages[0].sender_name, 'Mentor Budi');
    assert.equal(messages[1].isMe, true);
    assert.equal(messages[1].sender_name, 'Saya');

    // Verify own last_read_at update was executed only for caller
    assert.equal(updates.length, 1);
    assert.equal(updates[0].table, 'chat_participants');
    assert.deepEqual(updates[0].filters, [['room_id', ROOM_ID_1], ['user_id', CALLER_UUID]]);
  });

  test('2.8 Auth-error+user and source-error+data fail closed with actual accepted server helper', async () => {
    const tierModule = loadModule('src/lib/access-tier.ts', () => {});

    // Mock with auth-error + user
    const mockSupabaseAuthError = {
      auth: {
        getUser: async () => ({
          data: { user: { id: CALLER_UUID } },
          error: { message: 'Expired session token' },
        }),
      },
    };

    const helperWithAuthError = loadModule(
      'src/lib/chat-access.server.ts',
      (dep) => {
        if (dep === 'server-only') return {};
        if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabaseAuthError };
        if (dep === '@/lib/access-tier') return tierModule;
        throw new Error(`Unexpected helper dependency: ${dep}`);
      }
    );

    const actionsAuthError = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') return helperWithAuthError;
        throw new Error(`Unexpected action dependency: ${dep}`);
      }
    );

    assert.deepEqual(await actionsAuthError.getChatRooms(), []);
    assert.deepEqual(await actionsAuthError.getRoomMessages(ROOM_ID_1), []);

    // Mock with source error + data in messages query
    const mockSupabaseQueryError = {
      auth: {
        getUser: async () => ({ data: { user: { id: CALLER_UUID } }, error: null }),
      },
      rpc: async () => ({ data: true, error: null }),
      from: () => ({
        select: () => ({
          eq: () => ({
            order: () => Promise.resolve({
              data: [{ id: MSG_ID_1, content: 'LEAKED SENSITIVE MESSAGE' }],
              error: { message: 'Query aborted unexpectedly' },
            }),
          }),
        }),
        update: () => ({ eq: () => ({ eq: () => Promise.resolve() }) }),
      }),
    };

    const helperWithQueryError = loadModule(
      'src/lib/chat-access.server.ts',
      (dep) => {
        if (dep === 'server-only') return {};
        if (dep === '@/utils/supabase/server') return { createClient: async () => mockSupabaseQueryError };
        if (dep === '@/lib/access-tier') return tierModule;
        throw new Error(`Unexpected helper dependency: ${dep}`);
      }
    );

    const actionsQueryError = loadModule(
      'src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts',
      (dep) => {
        if (dep === '@/lib/chat-access.server') return helperWithQueryError;
        throw new Error(`Unexpected action dependency: ${dep}`);
      }
    );

    // Fail closed: must return empty array, never leaking data when error is present
    assert.deepEqual(await actionsQueryError.getRoomMessages(ROOM_ID_1), []);
  });
});

describe('SUITE 3: Real Client Component Render, Navigation & Read-Only UI Enclosure (ChatHistoryClient)', () => {
  test('3.1 Client renders neutral shell, loads rooms, and populates room list', async () => {
    const h = createClientHarness();
    h.render();
    assert.match(h.text(), /Memuat daftar obrolan/);

    await h.flush();
    assert.match(h.text(), /Riwayat Percakapan/);
    assert.match(h.text(), /Grup Batch Mentoring 1/);
    assert.match(h.text(), /Pilih Ruang Percakapan/);
  });

  test('3.2 Explicit banner "Riwayat Chat" and "Hanya Baca" are rendered with explanatory text', async () => {
    const h = createClientHarness();
    await h.flush();
    const allText = h.text();
    assert.match(allText, /Riwayat Chat Kelas \(Hanya Baca\)/);
    assert.match(allText, /Akses Riwayat Terbatas/);
    assert.match(allText, /bersifat hanya baca/);
    assert.match(allText, /Pengiriman pesan baru atau pembuatan ruang obrolan baru tidak tersedia/);
  });

  test('3.3 Absolute absence of composer: zero form, textarea, text input, or submit/send button in the DOM', async () => {
    const h = createClientHarness();
    await h.flush();

    // Select room
    const roomButtons = h.nodes(n => n.type === 'button' && typeof n.props.onClick === 'function');
    const targetRoomBtn = roomButtons.find(b => b.props.children && JSON.stringify(b.props.children).includes('Grup Batch Mentoring 1'));
    assert.ok(targetRoomBtn);
    await targetRoomBtn.props.onClick();
    await h.flush();

    // Verify messages loaded
    assert.match(h.text(), /Halo peserta batch!/);

    // Assert composer absence
    assert.equal(h.nodes(n => n.type === 'form').length, 0, 'No form element allowed');
    assert.equal(h.nodes(n => n.type === 'textarea').length, 0, 'No textarea allowed');
    assert.equal(h.nodes(n => n.type === 'input' && n.props.type === 'text').length, 0, 'No text input allowed');
    assert.equal(h.nodes(n => n.type === 'button' && n.props.type === 'submit').length, 0, 'No submit button allowed');
  });

  test('3.4 Zero creation/directory controls: no new-room button, modal, or contact directory', async () => {
    const h = createClientHarness();
    await h.flush();
    const text = h.text();
    assert.doesNotMatch(text, /Kirim Pesan Baru/);
    assert.doesNotMatch(text, /Tambah Percakapan/);
    assert.doesNotMatch(text, /Cari Kontak/);
    assert.doesNotMatch(text, /Daftar Siswa/);
  });

  test('3.5 Link back to Kelas Saya points to /pembeli/kelas-saya with prefetch={false}', async () => {
    const h = createClientHarness();
    await h.flush();
    const links = h.nodes(n => n.type === 'a' && n.props.href && n.props.href.includes('/pembeli/kelas-saya'));
    assert.ok(links.length >= 1);
    assert.equal(links[0].props.href, '/pembeli/kelas-saya');
    assert.equal(links[0].props.prefetch, false);
  });

  test('3.6 Selecting a room loads messages, highlights room, and displays messages with sender formatting', async () => {
    const h = createClientHarness();
    h.messagesData[ROOM_ID_1] = [
      {
        id: 'msg-1',
        room_id: ROOM_ID_1,
        sender_id: OTHER_USER_UUID,
        sender_name: 'Mentor Budi',
        content: 'Materi modul 1 telah diunggah',
        created_at: '2026-10-20T10:00:00Z',
        isMe: false,
      },
      {
        id: 'msg-2',
        room_id: ROOM_ID_1,
        sender_id: CALLER_UUID,
        sender_name: 'Saya',
        content: 'Terima kasih mentor!',
        created_at: '2026-10-20T10:05:00Z',
        isMe: true,
      },
    ];
    await h.flush();

    // Select ROOM_ID_1
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    const text = h.text();
    assert.match(text, /Mentor Budi/);
    assert.match(text, /Materi modul 1 telah diunggah/);
    assert.match(text, /Anda/);
    assert.match(text, /Terima kasih mentor!/);
  });

  test('3.7 Thread bottom contains fixed read-only banner', async () => {
    const h = createClientHarness();
    await h.flush();
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    assert.match(h.text(), /Mode Hanya Baca: Anda tidak dapat mengirim pesan baru di riwayat obrolan ini/);
  });

  test('3.8 Deselecting room (mobile back button / handleDeselectRoom) clears active messages and selection', async () => {
    const h = createClientHarness();
    h.messagesData[ROOM_ID_1] = [
      {
        id: 'msg-unique-1',
        room_id: ROOM_ID_1,
        sender_id: OTHER_USER_UUID,
        sender_name: 'Mentor Budi',
        content: 'UNIQUE_THREAD_MESSAGE_XYZ_999',
        created_at: '2026-10-20T10:00:00Z',
        isMe: false,
      },
    ];
    await h.flush();
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();
    assert.match(h.text(), /UNIQUE_THREAD_MESSAGE_XYZ_999/);

    // Find back button in thread
    const backBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Kembali ke Daftar Percakapan')[0];
    assert.ok(backBtn);
    await backBtn.props.onClick();
    await h.flush();

    assert.match(h.text(), /Pilih Ruang Percakapan/);
    assert.doesNotMatch(h.text(), /UNIQUE_THREAD_MESSAGE_XYZ_999/);
  });

  test('3.9 Empty states: empty rooms list and empty room messages render neutral guidance', async () => {
    const h = createClientHarness();
    h.roomsData = [];
    await h.flush();
    assert.match(h.text(), /Belum Ada Riwayat Obrolan/);

    // With room but empty messages
    h.roomsData = [{ id: ROOM_ID_2, type: 'direct', name: 'Alumni Room', lastMessage: null }];
    h.messagesData[ROOM_ID_2] = [];
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.ok(refreshBtn);
    await refreshBtn.props.onClick();
    await h.flush();

    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Alumni Room'))[0];
    assert.ok(roomBtn);
    await roomBtn.props.onClick();
    await h.flush();

    assert.match(h.text(), /Belum ada pesan yang tercatat dalam ruang ini/);
  });

  test('3.10 Mobile layout check: thread is accessible on mobile when room is selected', async () => {
    const h = createClientHarness();
    await h.flush();
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    // Verify right column container is not 'hidden' when room is selected
    const threadContainers = h.nodes(n => n.type === 'div' && typeof n.props.className === 'string' && n.props.className.includes('bg-slate-50/30'));
    assert.ok(threadContainers.length > 0);
    assert.equal(threadContainers[0].props.className.includes('hidden md:flex'), false);
    assert.equal(threadContainers[0].props.className.includes('flex-1'), true);
  });

  test('3.11 Top spacing clearance check: main element has pt-28 to clear 80px fixed MarketingHeader', async () => {
    const h = createClientHarness();
    await h.flush();
    const mainNodes = h.nodes(n => n.type === 'main');
    assert.equal(mainNodes.length, 1);
    const className = mainNodes[0].props.className || '';
    assert.match(className, /pt-28/);
  });

  test('3.12 Whitespace preserving in message content: multiline messages render in element with whitespace-pre-wrap using escaped text', async () => {
    const h = createClientHarness();
    const multilineContent = 'Line 1\n  Indented Line 2\nLine 3';
    h.messagesData[ROOM_ID_1] = [
      {
        id: 'msg-multiline',
        room_id: ROOM_ID_1,
        sender_id: OTHER_USER_UUID,
        sender_name: 'Mentor Budi',
        content: multilineContent,
        created_at: '2026-10-20T10:00:00Z',
        isMe: false,
      },
    ];
    await h.flush();

    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    const bubbleNodes = h.nodes(n => n.type === 'div' && typeof n.props.className === 'string' && n.props.className.includes('whitespace-pre-wrap'));
    assert.ok(bubbleNodes.length >= 1, 'Message bubble must contain whitespace-pre-wrap class');
    assert.equal(bubbleNodes[0].props.children, multilineContent);
    // Verify no dangerouslySetInnerHTML is used
    assert.equal(bubbleNodes[0].props.dangerouslySetInnerHTML, undefined);
  });

  test('3.13 Unused Sparkles icon is NOT imported or rendered in client.tsx', () => {
    const clientFile = fs.readFileSync(path.resolve(__dirname, '../src/app/[locale]/(marketing)/pembeli/riwayat-chat/client.tsx'), 'utf8');
    assert.doesNotMatch(clientFile, /\bSparkles\b/);
  });
});

describe('SUITE 4: Lifecycle Invalidation, Generational Concurrency & Deadlock Prevention', () => {
  test('4.1 Generational invalidation: in-flight request for Room A resolving after user selected Room B does NOT render under Room B', async () => {
    const h = createClientHarness();
    const deferredRoomA = deferred();
    h.roomsData = [
      { id: ROOM_ID_1, type: 'group', name: 'Room A' },
      { id: ROOM_ID_2, type: 'group', name: 'Room B' },
    ];
    h.messagesData = {
      [ROOM_ID_1]: [{ id: 'm-A', room_id: ROOM_ID_1, content: 'SECRET MESSAGE ROOM A', isMe: false }],
      [ROOM_ID_2]: [{ id: 'm-B', room_id: ROOM_ID_2, content: 'PUBLIC MESSAGE ROOM B', isMe: false }],
    };
    await h.flush();

    // Hook deferred for Room A
    h.messagesDeferred = deferredRoomA;

    // User selects Room A (starts in-flight request)
    const btnA = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Room A'))[0];
    await btnA.props.onClick();

    // User rapidly switches to Room B
    h.messagesDeferred = null; // Room B resolves immediately
    const btnB = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Room B'))[0];
    await btnB.props.onClick();
    await h.flush();

    // Room B messages should be rendered
    assert.match(h.text(), /PUBLIC MESSAGE ROOM B/);
    assert.doesNotMatch(h.text(), /SECRET MESSAGE ROOM A/);

    // Now late Room A response resolves
    deferredRoomA.resolve([{ id: 'm-A', room_id: ROOM_ID_1, content: 'SECRET MESSAGE ROOM A', isMe: false }]);
    await new Promise(setImmediate);
    h.dirty = true;
    await h.flush();

    // Room A's response MUST NOT render under Room B!
    assert.match(h.text(), /PUBLIC MESSAGE ROOM B/);
    assert.doesNotMatch(h.text(), /SECRET MESSAGE ROOM A/);
  });

  test('4.2 Late room list response after deselect or manual refresh invalidation is dropped', async () => {
    const h = createClientHarness();
    const deferredRooms = deferred();
    h.roomsDeferred = deferredRooms;
    h.render();

    // Manual refresh is clicked before initial finishes
    h.roomsDeferred = null;
    h.roomsData = [{ id: ROOM_ID_2, type: 'group', name: 'Fresh Room After Refresh' }];
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    await refreshBtn.props.onClick();
    await h.flush();

    assert.match(h.text(), /Fresh Room After Refresh/);

    // Old delayed response finishes with stale room
    deferredRooms.resolve([{ id: 'stale-room', type: 'group', name: 'Stale Room 1970' }]);
    await new Promise(setImmediate);
    h.dirty = true;
    await h.flush();

    assert.doesNotMatch(h.text(), /Stale Room 1970/);
    assert.match(h.text(), /Fresh Room After Refresh/);
  });

  test('4.3 Revocation on refresh: if previously selected room is absent from refreshed rooms list, selection and messages are immediately cleared', async () => {
    const h = createClientHarness();
    h.roomsData = [{ id: ROOM_ID_1, type: 'group', name: 'Revocable Room A' }];
    h.messagesData[ROOM_ID_1] = [{ id: 'm-1', room_id: ROOM_ID_1, content: 'Sensitive Room A Content', isMe: false }];
    await h.flush();

    // Select room
    const btnA = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Revocable Room A'))[0];
    await btnA.props.onClick();
    await h.flush();
    assert.match(h.text(), /Sensitive Room A Content/);

    // Admin revokes access: room no longer returned
    h.roomsData = [{ id: ROOM_ID_2, type: 'group', name: 'Different Room B' }];
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    await refreshBtn.props.onClick();
    await h.flush();

    // Selection & sensitive content of Room A must be revoked and wiped
    assert.doesNotMatch(h.text(), /Sensitive Room A Content/);
    assert.match(h.text(), /Pilih Ruang Percakapan/);
  });

  test('4.4 Thrown error during room fetch fails closed: clears rooms, selection, and messages, and shows retry state', async () => {
    const h = createClientHarness();
    await h.flush();

    // Now induce failure on refresh
    h.roomsThrows = true;
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    await refreshBtn.props.onClick();
    await h.flush();

    assert.match(h.text(), /Gagal memuat daftar riwayat percakapan/);
    assert.match(h.text(), /Coba Lagi/);
  });

  test('4.5 Thrown error during message fetch fails closed: clears messages and shows retry button', async () => {
    const h = createClientHarness();
    await h.flush();

    h.messagesThrows = true;
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    assert.match(h.text(), /Gagal memuat pesan riwayat obrolan/);
  });

  test('4.6 Auth event deadlock prevention & immediate callback contract: callback does NOT await or trigger synchronous queries; recheck scheduled via effect', async () => {
    const h = createClientHarness();
    await h.flush();
    const callsBefore = h.roomsCallCount;

    // Trigger auth event synchronously
    assert.ok(typeof h.authCallback === 'function');
    h.authCallback('USER_UPDATED', { user: { id: CALLER_UUID } });

    // IMMEDIATELY inside callback execution, ZERO queries must be initiated (deadlock prevention)
    assert.equal(h.roomsCallCount, callsBefore, 'Auth callback must NOT synchronously await or execute queries');

    // Only after flush does scheduled effect run
    await h.flush();
    assert.ok(h.roomsCallCount > callsBefore);
  });

  test('4.7 Queued SIGNED_IN then SIGNED_OUT before effect: assert no post-signout fresh list call and cleared rooms/messages', async () => {
    const h = createClientHarness();
    await h.flush();
    const beforeCalls = h.roomsCallCount;

    // Simulate rapid queued auth events before next React render
    h.authCallback('SIGNED_IN', { user: { id: OTHER_USER_UUID } });
    h.authCallback('SIGNED_OUT', null);

    // Flush pending render/effects
    await h.flush();

    // Assert NO post-signout fresh list request was executed
    assert.equal(h.roomsCallCount, beforeCalls, 'Logout must block queued auth refresh from starting new queries');
    // Assert rooms state is cleared (empty array)
    assert.equal(h.values[0].length, 0);
  });

  test('4.8 Deferred room-list and message A responses after SIGNED_IN B: Session B valid data retained, Session A deferred response discarded', async () => {
    const h = createClientHarness();
    const deferredListA = deferred();
    const deferredMsgA = deferred();
    await h.flush();

    // Session A starts in-flight list request AND in-flight message request
    h.roomsDeferred = deferredListA;
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    refreshBtn.props.onClick(); // Initiates list request A
    assert.ok(h.roomsCallCount > 0, 'Must initiate list request A');

    h.messagesDeferred = deferredMsgA;
    const roomBtnA = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    roomBtnA.props.onClick(); // Initiates message request A
    assert.ok(h.messagesCalls.includes(ROOM_ID_1), 'Must initiate message request A');

    // User switches session: Session B signs in
    h.roomsDeferred = null;
    h.messagesDeferred = null;
    h.roomsData = [{ id: ROOM_ID_2, type: 'group', name: 'Session B Room' }];
    h.messagesData[ROOM_ID_2] = [{ id: 'msg-B', room_id: ROOM_ID_2, content: 'SESSION B MESSAGE CONTENT', isMe: true }];

    h.authCallback('SIGNED_IN', { user: { id: OTHER_USER_UUID } });
    await h.flush();

    // Select and read Room B under session B
    const roomBtnB = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Session B Room'))[0];
    assert.ok(roomBtnB, 'Room B must be selectable in session B');
    await roomBtnB.props.onClick();
    await h.flush();

    // Verify Session B room and message content rendered
    assert.match(h.text(), /Session B Room/);
    assert.match(h.text(), /SESSION B MESSAGE CONTENT/);

    // Now resolve deferred Session A responses
    deferredListA.resolve([{ id: 'stale-room-A', type: 'group', name: 'Session A Stale Room' }]);
    deferredMsgA.resolve([{ id: 'stale-msg-A', room_id: ROOM_ID_1, content: 'LEAKED SESSION A MSG' }]);
    await new Promise(setImmediate);
    h.dirty = true;
    await h.flush();

    // Assert Session B room and message content are STILL retained
    assert.match(h.text(), /Session B Room/);
    assert.match(h.text(), /SESSION B MESSAGE CONTENT/);
    // Assert Session A stale responses are completely discarded
    assert.doesNotMatch(h.text(), /Session A Stale Room/);
    assert.doesNotMatch(h.text(), /LEAKED SESSION A MSG/);
  });

  test('4.9 Deferred list and message after unmount, PLUS pending manual refresh after unmount: tracks state setter calls (0 calls, no new action calls)', async () => {
    const h = createClientHarness();
    h.roomsData = [
      { id: ROOM_ID_1, type: 'group', name: 'Room 1' },
      { id: ROOM_ID_2, type: 'group', name: 'Room 2' },
    ];
    await h.flush();

    // Select Room 1 to establish initial thread
    const roomBtn1 = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Room 1'))[0];
    await roomBtn1.props.onClick();
    await h.flush();

    // Setup deferred for both list and message
    const waitingRooms = deferred();
    const waitingMessages = deferred();
    h.roomsDeferred = waitingRooms;
    h.messagesDeferred = waitingMessages;

    // Start pending refresh (initiates rooms action)
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    const pendingRefresh = refreshBtn.props.onClick();

    // Start independent pending message request by selecting Room 2 (different room, so handleSelectRoom does not early return)
    const roomBtn2 = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Room 2'))[0];
    const pendingMsgCall = roomBtn2.props.onClick();

    const actionCallsBeforeUnmount = h.roomsCallCount;
    const msgCallsBeforeUnmount = h.messagesCalls.length;

    // Verify both requests actually initiated before unmount
    assert.ok(actionCallsBeforeUnmount > 0, 'Room list action must be in-flight before unmount');
    assert.ok(h.messagesCalls.includes(ROOM_ID_2), 'Message action for Room 2 must be in-flight before unmount');

    // Unmount component while both requests are in-flight
    h.unmount();
    h.dirty = false;

    // Resolve waiting promises after unmount
    waitingRooms.resolve([{ id: 'room-after-unmount', type: 'group', name: 'Post-unmount Room' }]);
    waitingMessages.resolve([{ id: 'msg-after-unmount', room_id: ROOM_ID_2, content: 'Post-unmount Msg' }]);
    await Promise.all([pendingRefresh, pendingMsgCall]);
    await new Promise(setImmediate);

    // Assert ZERO state setter calls occurred after unmount
    assert.equal(h.stateSetterCallsAfterUnmount, 0, 'No state setters should be called after unmount');
    assert.equal(h.dirty, false, 'Component should not be marked dirty after unmount');
    assert.equal(h.roomsCallCount, actionCallsBeforeUnmount, 'No new room action calls should be made after unmount');
    assert.equal(h.messagesCalls.length, msgCallsBeforeUnmount, 'No new message action calls should be made after unmount');
  });

  test('4.10 SDK INITIAL_SESSION with null session fails closed to login URL', async () => {
    const h = createClientHarness();
    h.render();
    h.authCallback('INITIAL_SESSION', null);
    assert.equal(global.window.location.href, '/pembeli/login?next=/pembeli/riwayat-chat');
  });

  test('4.11 Unmount cleanup: unmounting component unsubscribes from onAuthStateChange and invalidates refs', async () => {
    const h = createClientHarness();
    await h.flush();
    assert.equal(h.unsubscribed, false);

    h.unmount();
    assert.equal(h.unsubscribed, true);
  });

  test('4.12 Successful selected-room refresh fetches updated unique content and reenables button, and two successive refreshes both work', async () => {
    const h = createClientHarness();
    await h.flush();

    // Select room
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    // First refresh: update message data
    h.messagesData[ROOM_ID_1] = [
      { id: 'msg-refreshed-1', room_id: ROOM_ID_1, content: 'CONTENT_FROM_FIRST_REFRESH_99', isMe: false, created_at: '2026-10-20T11:00:00Z' },
    ];
    const refreshBtn1 = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(refreshBtn1.props.disabled, false);
    await refreshBtn1.props.onClick();
    await h.flush();

    // Verify first refresh updated content and reenabled button
    assert.match(h.text(), /CONTENT_FROM_FIRST_REFRESH_99/);
    const refreshBtnAfter1 = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(refreshBtnAfter1.props.disabled, false);

    // Second refresh: update message data again
    h.messagesData[ROOM_ID_1] = [
      { id: 'msg-refreshed-2', room_id: ROOM_ID_1, content: 'CONTENT_FROM_SECOND_SUCCESSIVE_REFRESH_77', isMe: true, created_at: '2026-10-20T11:15:00Z' },
    ];
    await refreshBtnAfter1.props.onClick();
    await h.flush();

    // Verify second refresh updated content and button remains enabled
    assert.match(h.text(), /CONTENT_FROM_SECOND_SUCCESSIVE_REFRESH_77/);
    const refreshBtnAfter2 = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(refreshBtnAfter2.props.disabled, false);
  });

  test('4.13 List error during refresh recovers refresh button and enables retry', async () => {
    const h = createClientHarness();
    await h.flush();

    // Trigger error on refresh
    h.roomsThrows = true;
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    await refreshBtn.props.onClick();
    await h.flush();

    // Button must be re-enabled despite list error
    const refreshBtnAfterError = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(refreshBtnAfterError.props.disabled, false);
    assert.match(h.text(), /Gagal memuat daftar riwayat percakapan/);

    // Retry should recover
    h.roomsThrows = false;
    const retryBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Coba Lagi'))[0];
    assert.ok(retryBtn);
    await retryBtn.props.onClick();
    await h.flush();

    assert.match(h.text(), /Grup Batch Mentoring 1/);
    assert.doesNotMatch(h.text(), /Gagal memuat daftar riwayat percakapan/);
  });

  test('4.14 Revocation on refresh removes selection and prevents message fetch for revoked room', async () => {
    const h = createClientHarness();
    await h.flush();

    // Select room
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    const msgCallsBefore = h.messagesCalls.length;

    // Room is revoked from roomsData
    h.roomsData = [{ id: ROOM_ID_2, type: 'group', name: 'Other Active Room' }];
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    await refreshBtn.props.onClick();
    await h.flush();

    // Verify revoked room was deselected and no message query was made for it
    assert.match(h.text(), /Pilih Ruang Percakapan/);
    assert.equal(h.messagesCalls.length, msgCallsBefore, 'No message query should be initiated for revoked room');
  });

  test('4.15 Concurrent superseded refresh: older refresh completion does NOT clear newer refresh spinner or spawn actions', async () => {
    const h = createClientHarness();
    await h.flush();

    const deferredRefresh1 = deferred();
    h.roomsDeferred = deferredRefresh1;

    // User triggers Refresh 1
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    const promise1 = refreshBtn.props.onClick();

    // Refresh 2 supersedes Refresh 1
    const deferredRefresh2 = deferred();
    h.roomsDeferred = deferredRefresh2;
    const promise2 = refreshBtn.props.onClick();

    // Render tree to reflect active refresh state
    h.render();

    // Refresh 1 resolves
    deferredRefresh1.resolve([{ id: 'room-1', type: 'group', name: 'Stale Refresh 1' }]);
    await promise1;
    await new Promise(setImmediate);

    // Refresh 2 is still pending, so refresh button must STILL show refreshing
    const buttonDuringRefresh2 = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(buttonDuringRefresh2.props.disabled, true, 'Refresh button must stay disabled while newer refresh is pending');

    // Refresh 2 resolves
    h.roomsDeferred = null;
    deferredRefresh2.resolve([{ id: 'room-2', type: 'group', name: 'Fresh Refresh 2' }]);
    await promise2;
    await h.flush();

    // Now button is re-enabled with Refresh 2's data
    const buttonAfter2 = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(buttonAfter2.props.disabled, false);
    assert.match(h.text(), /Fresh Refresh 2/);
    assert.doesNotMatch(h.text(), /Stale Refresh 1/);
  });

  test('4.16 Auth invalidation (SIGNED_OUT) during active refresh safely terminates continuation without message fetch', async () => {
    const h = createClientHarness();
    await h.flush();

    // Select room
    const roomBtn = h.nodes(n => n.type === 'button' && n.props.onClick && JSON.stringify(n.props.children).includes('Grup Batch Mentoring 1'))[0];
    await roomBtn.props.onClick();
    await h.flush();

    const msgCallsBefore = h.messagesCalls.length;
    const deferredRefresh = deferred();
    h.roomsDeferred = deferredRefresh;

    // Trigger refresh
    const refreshBtn = h.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    const refreshPromise = refreshBtn.props.onClick();

    // User signs out while refresh is pending
    h.authCallback('SIGNED_OUT', null);

    // Resolve refresh after logout
    deferredRefresh.resolve([{ id: ROOM_ID_1, type: 'group', name: 'Grup Batch Mentoring 1' }]);
    await refreshPromise;
    await h.flush();

    // Verify no message action call occurred after signout and rooms remain empty
    assert.equal(h.messagesCalls.length, msgCallsBefore, 'No message actions should be called after logout');
    assert.equal(h.values[0].length, 0, 'Rooms must remain cleared after logout');
  });

  test('4.17 React StrictMode simulated remount (setup -> cleanup -> setup) with SDK INITIAL_SESSION settles cleanly; queued auth callback after unmount does not state-set', async () => {
    const h = createClientHarness();

    // 1. Initial mount (setup)
    h.render();
    assert.equal(h.unsubscribed, false);

    // 2. StrictMode simulated cleanup
    h.unmount();
    assert.equal(h.unsubscribed, true);
    assert.equal(h.isUnmounted, true);

    // 3. Queued SDK auth callback received after unmount/unsubscribe must NOT state-set
    h.authCallback('INITIAL_SESSION', { user: { id: CALLER_UUID } });
    assert.equal(h.stateSetterCallsAfterUnmount, 0, 'Queued SDK callback after unmount must not call state setters');

    // 4. StrictMode remount (setup again)
    h.isUnmounted = false;
    h.unsubscribed = false;
    h.effects = [];
    h.dirty = true;
    h.render();

    // Fire INITIAL_SESSION on remount
    h.authCallback('INITIAL_SESSION', { user: { id: CALLER_UUID } });
    await h.flush();

    // Must settle cleanly with rooms loaded
    assert.match(h.text(), /Riwayat Percakapan/);
    assert.match(h.text(), /Grup Batch Mentoring 1/);
  });

  test('4.18 Authenticated auth event (TOKEN_REFRESHED same user and SIGNED_IN user B) during pending refresh: fresh list finishes, old response ignored, button enabled, next refresh works', async () => {
    // Part A: TOKEN_REFRESHED for same user during pending manual refresh
    const h1 = createClientHarness();
    await h1.flush();

    const deferredOldRefresh1 = deferred();
    h1.roomsDeferred = deferredOldRefresh1;

    // Start manual refresh
    const refreshBtn1 = h1.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    const pendingRefresh1 = refreshBtn1.props.onClick();

    // While refresh is pending, SDK emits TOKEN_REFRESHED for same user
    h1.roomsDeferred = null; // Next scheduled reload resolves immediately
    h1.roomsData = [{ id: ROOM_ID_1, type: 'group', name: 'Fresh Group After Token Refresh' }];
    h1.authCallback('TOKEN_REFRESHED', { user: { id: CALLER_UUID } });
    await h1.flush();

    // Now resolve old refresh response with stale room
    deferredOldRefresh1.resolve([{ id: 'stale-room', type: 'group', name: 'Stale Room From Old Refresh' }]);
    await pendingRefresh1;
    await h1.flush();

    // Verify: fresh list displayed, old stale room ignored, button enabled
    assert.match(h1.text(), /Fresh Group After Token Refresh/);
    assert.doesNotMatch(h1.text(), /Stale Room From Old Refresh/);
    const buttonAfterTokenRefresh = h1.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(buttonAfterTokenRefresh.props.disabled, false, 'Refresh button must be re-enabled after TOKEN_REFRESHED');

    // Verify next legitimate refresh works
    h1.roomsData = [{ id: ROOM_ID_1, type: 'group', name: 'Group Updated By Next Refresh' }];
    await buttonAfterTokenRefresh.props.onClick();
    await h1.flush();
    assert.match(h1.text(), /Group Updated By Next Refresh/);
    const buttonAfterNextRefresh1 = h1.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(buttonAfterNextRefresh1.props.disabled, false);

    // Part B: SIGNED_IN for User B during pending manual refresh
    const h2 = createClientHarness();
    await h2.flush();

    const deferredOldRefresh2 = deferred();
    h2.roomsDeferred = deferredOldRefresh2;

    const refreshBtn2 = h2.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    const pendingRefresh2 = refreshBtn2.props.onClick();

    // While refresh is pending, new user B signs in
    h2.roomsDeferred = null;
    h2.roomsData = [{ id: ROOM_ID_2, type: 'group', name: 'User B Fresh Room' }];
    h2.authCallback('SIGNED_IN', { user: { id: OTHER_USER_UUID } });
    await h2.flush();

    // Resolve old refresh response
    deferredOldRefresh2.resolve([{ id: 'stale-user-a', type: 'group', name: 'Stale User A Room' }]);
    await pendingRefresh2;
    await h2.flush();

    // Verify: User B fresh room displayed, stale User A room ignored, button enabled
    assert.match(h2.text(), /User B Fresh Room/);
    assert.doesNotMatch(h2.text(), /Stale User A Room/);
    const buttonAfterSignInB = h2.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(buttonAfterSignInB.props.disabled, false, 'Refresh button must be re-enabled after SIGNED_IN B');

    // Verify user B can perform next legitimate refresh
    h2.roomsData = [{ id: ROOM_ID_2, type: 'group', name: 'User B Next Refreshed Room' }];
    await buttonAfterSignInB.props.onClick();
    await h2.flush();
    assert.match(h2.text(), /User B Next Refreshed Room/);
    const buttonAfterNextRefresh2 = h2.nodes(n => n.type === 'button' && n.props.title === 'Perbarui Riwayat')[0];
    assert.equal(buttonAfterNextRefresh2.props.disabled, false);
  });
});

describe('SUITE 5: Kelas Saya Link Integration & Source Isolation (KelasSayaPage)', () => {
  function createKelasSayaHarness() {
    global.window = { location: { href: '' }, confirm: () => false };
    const h = {
      values: [],
      effects: [],
      pending: [],
      index: 0,
      dirty: true,
      tables: {users:[{id:CALLER_UUID,role:null}]},
      queries: [],
      user: { id: CALLER_UUID },
      authError: null,
    };

    const hooks = {
      useState(initial) {
        const i = h.index++;
        if (!(i in h.values)) h.values[i] = initial;
        return [
          h.values[i],
          value => {
            const next = typeof value === 'function' ? value(h.values[i]) : value;
            if (!Object.is(next, h.values[i])) {
              h.values[i] = next;
              h.dirty = true;
            }
          },
        ];
      },
      useRef(initial) {
        const i = h.index++;
        if (!(i in h.values)) h.values[i] = { current: initial };
        return h.values[i];
      },
      useEffect(fn, deps) {
        const i = h.index++;
        const old = h.effects[i];
        if (!old || deps.some((d, j) => !Object.is(d, old.deps[j]))) {
          h.pending.push({ i, fn, deps });
        }
      },
    };
    hooks.default = hooks;

    function query(table) {
      const q = { table, fields: '', filters: [] };
      async function run() {
        h.queries.push(q);
        let config = h.tables[table] || [];
        const error = config.error || null;
        let rows = Array.isArray(config) ? config : (config.rows || []);
        rows = rows.filter(row => q.filters.every(([op, col, value]) => op === 'in' ? value.includes(row[col]) : row[col] === value));
        return { data: rows, error };
      }
      const chain = {
        select(fields) { q.fields = fields; return chain; },
        eq(col, value) { q.filters.push(['eq', col, value]); return chain; },
        in(col, value) { q.filters.push(['in', col, value]); return chain; },
        order() { return chain; },
        maybeSingle() { return run().then(r=>({...r,data:r.data[0]||null})); },
        then(a, b) { return run().then(a, b); },
      };
      return chain;
    }

    const mockClient = {
      from: query,
      auth: {
        getUser: async () => ({ data: { user: h.user }, error: h.authError }),
        onAuthStateChange(fn) { h.authCallback=fn;return {data:{subscription:{unsubscribe(){}}}}; },
      },
    };

    const boundary = name => {
      if(name==='server-only')return {};
      if(name==='@/utils/supabase/server')return {createClient:async()=>mockClient};
      if(name==='./payments/checkout-routing')return loadModule('src/lib/payments/checkout-routing.ts',boundary);
      if(name==='./payments/midtrans-checkout.server')return {getOwnedMidtransPayment:async()=>({success:false})};
      if(name==='@/lib/learner-cards.server')return loadModule('src/lib/learner-cards.server.ts',boundary);
      throw Error(`Unexpected KelasSaya server dependency: ${name}`);
    };
    const tierModule = loadModule('src/lib/access-tier.ts', () => {});
    const jsx = (type, props) => ({ type, props: props || {} });

    const mod = loadModule(
      'src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx',
      (name) => {
        if (name === 'react') return hooks;
        if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
        if (name === 'next/link') return { default: 'a' };
        if (name === '@/utils/supabase/client') return { createClient: () => mockClient };
        if (name === '@/lib/access-tier') return tierModule;
        if (name === 'lucide-react') return new Proxy({}, { get: (_, key) => String(key) });
        if (name === '@/components/marketing/MarketingHeader') return { default: 'MarketingHeader' };
        if (name === '@/components/marketing/sections/FooterSection') return { default: 'Footer' };
        if (name === '@/app/(lms)/(dashboard)/admin/marketing/actions') return { cancelCheckoutOrder: async () => ({ success: true }) };
        if(name==='@/lib/initial-owner-context')return loadModule('src/lib/initial-owner-context.ts',boundary);
        if(name==='./actions')return loadModule('src/app/[locale]/(marketing)/pembeli/kelas-saya/actions.ts',boundary);
        if(name==='@/lib/payments/midtrans-presentation')return loadModule('src/lib/payments/midtrans-presentation.ts',boundary);
        if (name === 'next-intl') return require('./intl-test-messages.cjs').nextIntlMock(() => 'id');
        if (name === '@/i18n/routing') return { Link: 'a' };
        throw new Error(`Unexpected dependency in KelasSaya test: ${name}`);
      }
    );

    function expand(node) {
      if (Array.isArray(node)) return node.map(expand);
      if (!node || typeof node !== 'object') return node;
      if (typeof node.type === 'function') return expand(node.type(node.props));
      return {
        ...node,
        props: {
          ...node.props,
          children: expand(node.props.children),
        },
      };
    }

    h.render = () => {
      h.index = 0;
      h.pending = [];
      h.dirty = false;
      h.tree = expand(mod.default());
      for (const e of h.pending) {
        h.effects[e.i]?.cleanup?.();
        h.effects[e.i] = { deps: e.deps, cleanup: e.fn() };
      }
    };

    h.flush = async () => {
      for (let i = 0; i < 20; i++) {
        if (h.dirty) h.render();
        await new Promise(setImmediate);
        if (!h.dirty) return;
      }
      throw new Error('KelasSaya render did not settle');
    };

    h.nodes = (predicate) => {
      const found = [];
      function walk(n) {
        if (Array.isArray(n)) return n.forEach(walk);
        if (n && typeof n === 'object') {
          if (predicate(n)) found.push(n);
          walk(n.props?.children);
        }
      }
      walk(h.tree);
      return found;
    };

    h.text = () => {
      function text(n) {
        if (Array.isArray(n)) return n.map(text).join(' ');
        if (n && typeof n === 'object') return text(n.props?.children);
        return n == null || typeof n === 'boolean' ? '' : String(n);
      }
      return text(h.tree);
    };

    return h;
  }

  test('5.1 Link to /pembeli/riwayat-chat is visible for authenticated buyer with empty orders (inactive-only / new buyer)', async () => {
    const h = createKelasSayaHarness();
    h.tables.checkout_orders = [];
    h.tables.video_access = [];
    h.tables.enrollments = []; // No active enrollment
    await h.flush();

    const links = h.nodes(n => n.type === 'a' && n.props.href === '/pembeli/riwayat-chat');
    assert.equal(links.length, 1);
    assert.equal(links[0].props.prefetch, false);
    assert.match(h.text(), /Riwayat Chat Kelas/);
    assert.match(h.text(), /Buka Riwayat Chat/);
  });

  test('5.2 Link to /pembeli/riwayat-chat is visible for authenticated buyer with active orders', async () => {
    const h = createKelasSayaHarness();
    h.tables.checkout_orders = [
      { id: '00000000-0000-4000-8000-000000000002',user_id:CALLER_UUID,payment_method:'manual_transfer',intent_id:null,scope_hash:null,order_kind:'bundle', program_id: 'prog-1', program_name: 'Mentoring 1', tier_type: 'expert', status: 'paid' },
    ];
    await h.flush();

    const links = h.nodes(n => n.type === 'a' && n.props.href === '/pembeli/riwayat-chat');
    assert.equal(links.length, 1);
    assert.match(h.text(), /Riwayat Chat Kelas/);
  });

  test('5.3 Link to /pembeli/riwayat-chat is ABSENT when caller is unauthenticated (before auth resolution)', async () => {
    const h = createKelasSayaHarness();
    h.user = null; // Unauthenticated
    h.render();

    // Before or on unauthenticated redirect
    const links = h.nodes(n => n.type === 'a' && n.props.href === '/pembeli/riwayat-chat');
    assert.equal(links.length, 0);
  });

  test('5.4 Link specifies prefetch={false} to avoid background cache loading of private buyer history', async () => {
    const h = createKelasSayaHarness();
    await h.flush();
    const linkNode = h.nodes(n => n.type === 'a' && n.props.href === '/pembeli/riwayat-chat')[0];
    assert.ok(linkNode);
    assert.equal(linkNode.props.prefetch, false);
  });

  test('5.5 Kelas Saya retains state positions and independent access logic byte/AST', async () => {
    const h = createKelasSayaHarness();
    h.tables.checkout_orders = [];
    h.tables.video_access = [{ user_id: CALLER_UUID, program_id: 'p-video', tier: 'junior', is_active: true,expires_at:null,order_id:null }];
    await h.flush();

    // Verify orders state (values[0]) still populated with video-access
    assert.equal(h.values[0].length, 1);
    assert.equal(h.values[0][0].id, 'va-p-video');
    assert.equal(h.values[0][0].hasLmsBatch, false);

    // Verify user state (values[4])
    assert.equal(h.values[4].id, CALLER_UUID);
  });
});
