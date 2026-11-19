/**
 * tests/marketing-buyer-notifications.test.cjs
 * Security and Integrity Verification for Buyer Notifications & Staging Patch
 * 
 * Verifies:
 * 1. Notification query & update scoping:
 *    - Strict binding to user_id = auth.uid()
 *    - Unauthenticated callers return empty or fail closed
 *    - Minimal projection: no non-existent 'type' column
 *    - Cross-user update prevention
 * 2. Notification action_url navigation safety (anti-XSS & anti-phishing)
 * 3. DRAFT SQL Patch Verification:
 *    - Dropping of 4 broad LMS member policies
 *    - Revocation of all 8 PG17 table privileges from anon/authenticated/PUBLIC
 *    - Explicit column grants (SELECT minimal columns, UPDATE is_read ONLY)
 *    - Denial of INSERT for authenticated/anon (anti-forgery)
 *    - Owner RLS policies (user_id = auth.uid())
 *    - Zero references to non-existent 'type' column
 *    - Zero destructive business data operations
 * 
 * Zero network, zero live DB connection.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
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

// Mock Supabase Server Client state
let mockAuthUser = null;
let mockNotificationsDb = [];
let mockLastQuery = null;

function resetMockDb() {
  mockAuthUser = null;
  mockNotificationsDb = [
    {
      id: 'notif-1',
      user_id: 'buyer-uuid-1',
      title: 'Pembayaran Dikonfirmasi',
      message: 'Pesanan Anda telah dikonfirmasi oleh admin.',
      action_url: '/pembeli/kelas-saya',
      is_read: false,
      created_at: '2026-11-03T09:00:00Z',
    },
    {
      id: 'notif-2',
      user_id: 'buyer-uuid-1',
      title: 'Akses Kelas Dibuka',
      message: 'Silakan mulai belajar materi mandiri.',
      action_url: '/belajar-mandiri/fe-junior',
      is_read: true,
      created_at: '2026-11-03T09:05:00Z',
    },
    {
      id: 'notif-3',
      user_id: 'other-user-uuid-999',
      title: 'Pesanan Orang Lain',
      message: 'Informasi rahasia pengguna lain.',
      action_url: '/pembeli/kelas-saya',
      is_read: false,
      created_at: '2026-11-03T09:10:00Z',
    }
  ];
  mockLastQuery = null;
}

// Module mock for @/utils/supabase/server and admin
const Module = require('node:module');
const originalRequire = Module.prototype.require;

Module.prototype.require = function(request) {
  if (request === '@/utils/supabase/server') {
    return {
      createClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: mockAuthUser },
            error: mockAuthUser ? null : { message: 'Not authenticated' },
          })
        },
        from: (table) => {
          if (table !== 'in_app_notifications') {
            throw new Error(`Unexpected table ${table}`);
          }
          return {
            select: (columns) => {
              mockLastQuery = { op: 'select', columns, filters: {} };
              return {
                eq: function(col, val) {
                  mockLastQuery.filters[col] = val;
                  return {
                    order: (orderCol, opts) => ({
                      limit: (lim) => {
                        mockLastQuery.limit = lim;
                        // Execute query against mock DB
                        const filtered = mockNotificationsDb.filter(n => {
                          for (const [k, v] of Object.entries(mockLastQuery.filters)) {
                            if (n[k] !== v) return false;
                          }
                          return true;
                        });
                        return { data: filtered, error: null };
                      }
                    })
                  };
                }
              };
            },
            update: (payload) => {
              mockLastQuery = { op: 'update', payload, filters: {} };
              const queryObj = {
                eq: function(col, val) {
                  mockLastQuery.filters[col] = val;
                  return {
                    eq: function(col2, val2) {
                      mockLastQuery.filters[col2] = val2;
                      // Execute update
                      let count = 0;
                      mockNotificationsDb = mockNotificationsDb.map(n => {
                        let match = true;
                        for (const [k, v] of Object.entries(mockLastQuery.filters)) {
                          if (n[k] !== v) match = false;
                        }
                        if (match) {
                          count++;
                          return { ...n, ...payload };
                        }
                        return n;
                      });
                      return { data: null, error: count === 0 ? { message: 'No rows updated' } : null };
                    }
                  };
                }
              };
              return queryObj;
            }
          };
        }
      })
    };
  }

  if (request === '@/utils/supabase/admin') {
    return {
      createAdminClient: () => ({
        from: () => ({
          insert: async () => ({ data: null, error: null })
        })
      })
    };
  }

  if (request === 'next/cache') {
    return { revalidatePath: () => {} };
  }

  return originalRequire.apply(this, arguments);
};

// Load target modules
const {
  getMyNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead
} = require('../src/app/actions/notification-actions.ts');

const { isSafeActionUrl } = require('../src/lib/marketing-return-path.ts');

// ====================================================================
// SUITE 1: Server Actions Scoping & Isolation
// ====================================================================
test('SUITE 1: Buyer Notifications Scoping & Isolation', async (t) => {
  t.beforeEach(() => {
    resetMockDb();
  });

  await t.test('1.1 Unauthenticated caller cannot list notifications', async () => {
    mockAuthUser = null;
    const list = await getMyNotifications();
    assert.deepEqual(list, []);
  });

  await t.test('1.2 getMyNotifications strictly filters user_id = auth.uid()', async () => {
    mockAuthUser = { id: 'buyer-uuid-1', email: 'buyer1@example.com' };
    const list = await getMyNotifications();

    assert.equal(list.length, 2);
    // Verified query filter: must only query buyer-uuid-1
    assert.equal(mockLastQuery.filters.user_id, 'buyer-uuid-1');
    // Ensure victim notification from other user was NEVER returned
    assert.equal(list.some(n => n.id === 'notif-3'), false);
    assert.equal(list.every(n => n.user_id === 'buyer-uuid-1'), true);
  });

  await t.test('1.3 markNotificationAsRead requires authentication', async () => {
    mockAuthUser = null;
    const res = await markNotificationAsRead('notif-1');
    assert.equal(res.success, false);
    assert.match(res.error, /Unauthorized/i);
  });

  await t.test('1.4 markNotificationAsRead prevents updating another users notification', async () => {
    mockAuthUser = { id: 'buyer-uuid-1', email: 'buyer1@example.com' };

    // Buyer attempts to mark victim's notification as read
    const res = await markNotificationAsRead('notif-3');
    assert.equal(res.success, false);
    assert.match(res.error, /No rows updated/i);

    // Victim notification remains unread
    const victimNotif = mockNotificationsDb.find(n => n.id === 'notif-3');
    assert.equal(victimNotif.is_read, false);
    // Verifies the query included user_id filter
    assert.equal(mockLastQuery.filters.user_id, 'buyer-uuid-1');
    assert.equal(mockLastQuery.filters.id, 'notif-3');
  });

  await t.test('1.5 markNotificationAsRead successfully marks own notification', async () => {
    mockAuthUser = { id: 'buyer-uuid-1', email: 'buyer1@example.com' };

    const res = await markNotificationAsRead('notif-1');
    assert.equal(res.success, true);

    const updated = mockNotificationsDb.find(n => n.id === 'notif-1');
    assert.equal(updated.is_read, true);
  });

  await t.test('1.6 markAllNotificationsAsRead strictly scopes to caller user_id', async () => {
    mockAuthUser = { id: 'buyer-uuid-1', email: 'buyer1@example.com' };

    const res = await markAllNotificationsAsRead();
    assert.equal(res.success, true);
    assert.equal(mockLastQuery.filters.user_id, 'buyer-uuid-1');

    // Victim notification remains unread
    const victimNotif = mockNotificationsDb.find(n => n.id === 'notif-3');
    assert.equal(victimNotif.is_read, false);
  });
});

// ====================================================================
// SUITE 2: Action URL & In-App Navigation Safety
// ====================================================================
test('SUITE 2: Action URL & In-App Navigation Safety', async (t) => {
  await t.test('2.1 Rejects dangerous javascript: and data: pseudo-protocols', () => {
    assert.equal(isSafeActionUrl('javascript:alert(document.cookie)'), false);
    assert.equal(isSafeActionUrl('JAVASCRIPT:alert(1)'), false);
    assert.equal(isSafeActionUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeActionUrl('vbscript:msgbox'), false);
  });

  await t.test('2.2 Rejects external HTTP/HTTPS domains and protocol-relative URLs', () => {
    assert.equal(isSafeActionUrl('https://evil-phishing.com/login'), false);
    assert.equal(isSafeActionUrl('http://attacker.com'), false);
    assert.equal(isSafeActionUrl('//evil.com/path'), false);
    assert.equal(isSafeActionUrl('/\\evil.com'), false);
  });

  await t.test('2.3 Rejects control characters in action_url', () => {
    assert.equal(isSafeActionUrl('/pembeli/kelas-saya\0'), false);
    assert.equal(isSafeActionUrl('/pembeli/kelas-saya\r\n'), false);
  });

  await t.test('2.4 Allows valid safe internal application URLs', () => {
    assert.equal(isSafeActionUrl('/pembeli/kelas-saya'), true);
    assert.equal(isSafeActionUrl('/pembeli/payment/ord-12345'), true);
    assert.equal(isSafeActionUrl('/belajar-mandiri/frontend-development'), true);
    assert.equal(isSafeActionUrl('/siswa/learn/session-1/material-2'), true);
  });
});

// ====================================================================
// SUITE 3: DRAFT SQL Patch Validation (Static Analysis)
// ====================================================================
test('SUITE 3: DRAFT SQL Patch Validation (Static Analysis)', async (t) => {
  const sqlPath = path.resolve(__dirname, '../docs/staging/STAGING_MARKETING_BUYER_NOTIFICATIONS_PATCH.sql');
  assert.ok(fs.existsSync(sqlPath), 'Draft SQL patch file must exist');

  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  await t.test('3.1 Explicitly states DRAFT status and NOT APPLIED disclaimer', () => {
    assert.match(sqlContent, /DRAFT ONLY/i);
    assert.match(sqlContent, /NOT APPLIED/i);
  });

  await t.test('3.2 Drops all 4 legacy broad app_is_lms_member policies', () => {
    assert.match(sqlContent, /DROP POLICY IF EXISTS "Allow select for authenticated users"/);
    assert.match(sqlContent, /DROP POLICY IF EXISTS "Allow insert for authenticated users"/);
    assert.match(sqlContent, /DROP POLICY IF EXISTS "Allow update for authenticated users"/);
    assert.match(sqlContent, /DROP POLICY IF EXISTS "Allow delete for authenticated users"/);
  });

  await t.test('3.3 Revokes table-level privileges from PUBLIC, anon, authenticated', () => {
    assert.match(sqlContent, /REVOKE ALL ON TABLE public\.in_app_notifications FROM PUBLIC;/);
    assert.match(sqlContent, /REVOKE ALL ON TABLE public\.in_app_notifications FROM anon;/);
    assert.match(sqlContent, /REVOKE ALL ON TABLE public\.in_app_notifications FROM authenticated;/);
  });

  await t.test('3.4 Grants only narrow column rights to authenticated (no table INSERT)', () => {
    // SELECT minimal projection
    assert.match(sqlContent, /GRANT SELECT \(id, user_id, title, message, action_url, is_read, created_at\)/);
    // UPDATE is_read ONLY
    assert.match(sqlContent, /GRANT UPDATE \(is_read\)/);
    // DELETE
    assert.match(sqlContent, /GRANT DELETE/);
    // Authenticated must NOT receive table INSERT
    assert.doesNotMatch(sqlContent, /GRANT INSERT ON TABLE public\.in_app_notifications TO authenticated;/);
  });

  await t.test('3.5 Retains service_role capabilities for background workers', () => {
    assert.match(sqlContent, /GRANT SELECT, INSERT, UPDATE, DELETE/);
    assert.match(sqlContent, /TO service_role;/);
  });

  await t.test('3.6 Enforces and forces RLS on in_app_notifications', () => {
    assert.match(sqlContent, /ALTER TABLE public\.in_app_notifications ENABLE ROW LEVEL SECURITY;/);
    assert.match(sqlContent, /ALTER TABLE public\.in_app_notifications FORCE ROW LEVEL SECURITY;/);
  });

  await t.test('3.7 Defines owner-scoped RLS policies with canonical admin oversight', () => {
    assert.match(sqlContent, /CREATE POLICY "notifications_owner_select"/);
    assert.match(sqlContent, /user_id = auth\.uid\(\)/);
    assert.match(sqlContent, /app_my_role\(\) = 'admin'/);

    assert.match(sqlContent, /CREATE POLICY "notifications_owner_update_is_read"/);
    assert.match(sqlContent, /WITH CHECK \(user_id = auth\.uid\(\)\)/);
  });

  await t.test('3.8 Zero references to non-existent `type` column in SQL statements', () => {
    // Strip comments to test actual SQL commands
    const sqlCommandsOnly = sqlContent
      .split('\n')
      .map(line => line.replace(/--.*$/, ''))
      .join('\n');
    assert.doesNotMatch(sqlCommandsOnly, /\btype\b/i);
  });

  await t.test('3.9 Zero destructive operations on business data (no DROP TABLE, TRUNCATE, DELETE FROM)', () => {
    assert.doesNotMatch(sqlContent, /DROP TABLE/i);
    assert.doesNotMatch(sqlContent, /TRUNCATE/i);
    assert.doesNotMatch(sqlContent, /DELETE FROM/i);
  });
});
