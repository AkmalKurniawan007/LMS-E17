/**
 * tests/marketing-buyer-account.test.cjs
 * Comprehensive Unit and Security Regression Tests for Buyer Account & Return Path
 * 
 * Verifies:
 * 1. Safe return path sanitization (rejection of open redirects, protocol-relative, backslash,
 *    control characters, and LMS escalation routes /admin, /mentor, /siswa).
 * 2. Preservation of allowlisted marketing routes, /en locale, and query parameters (program, tier, selectedmodules).
 * 3. Server action boundary guarantees:
 *    - Strict own binding to auth.uid()
 *    - Rejection of malicious arbitrary user ID injection
 *    - Rejection of role and email modification from form payloads
 *    - Zero references to nonexistent `updated_at` column in public.users
 *    - Input length/format bounds enforcement
 *    - Strict receipt DTO structure
 * 
 * Zero network, zero live DB connection.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { nextIntlMock } = require('./intl-test-messages.cjs');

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
let mockAuthError = null;
let mockUsersDatabase = {};
let mockLastUpdatePayload = null;
let mockLastUpdateFilter = null;
let mockLastSelectProjection = null;
let mockDbUpdateError = null;

function resetMockDb() {
  mockAuthUser = null;
  mockAuthError = null;
  mockUsersDatabase = {
    'buyer-1': {
      id: 'buyer-1',
      email: 'pembeli@example.com',
      full_name: 'Budi Santoso',
      role: null,
      phone: '08123456789',
      domicile: 'Jakarta',
      institution: 'Universitas Indonesia',
      created_at: '2026-01-01T00:00:00Z',
      avatar_url: null,
      username: 'budis',
      tagline: 'Tech Learner',
      bio: 'Belajar coding',
      portfolio_status: true,
    }
  };
  mockLastUpdatePayload = null;
  mockLastUpdateFilter = null;
  mockLastSelectProjection = null;
  mockDbUpdateError = null;
}

// Register module mocks for @/utils/supabase/server and next/cache
const Module = require('node:module');
const originalRequire = Module.prototype.require;

Module.prototype.require = function(request) {
  if (request === '@/lib/marketing-account.server') {
    return require('../src/lib/marketing-account.server.ts');
  }
  if (request === '@/utils/supabase/server') {
    return {
      createClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: mockAuthUser },
            error: mockAuthError,
          })
        },
        from: (table) => {
          if (table !== 'users') {
            throw new Error(`Unexpected table ${table}`);
          }
          return {
            select: (columns) => {
              mockLastSelectProjection = columns;
              return {
                eq: (col, val) => ({
                  single: async () => {
                    if (mockDbUpdateError) {
                      return { data: null, error: mockDbUpdateError };
                    }
                    const row = mockUsersDatabase[val];
                    if (!row) {
                      return { data: null, error: { message: 'Row not found' } };
                    }
                    return { data: { ...row }, error: null };
                  }
                })
              };
            },
            update: (payload) => {
              mockLastUpdatePayload = payload;
              return {
                eq: (col, val) => {
                  mockLastUpdateFilter = { [col]: val };
                  return {
                    select: (columns) => {
                      mockLastSelectProjection = columns;
                      return {
                        single: async () => {
                          if (mockDbUpdateError) {
                            return { data: null, error: mockDbUpdateError };
                          }
                          const existing = mockUsersDatabase[val];
                          if (!existing) {
                            return { data: null, error: { message: 'Zero rows updated' } };
                          }
                          const updated = { ...existing, ...payload };
                          mockUsersDatabase[val] = updated;
                          return { data: updated, error: null };
                        }
                      };
                    }
                  };
                }
              };
            }
          };
        }
      })
    };
  }

  if (request === 'next/cache') {
    return {
      revalidatePath: () => {}
    };
  }

  return originalRequire.apply(this, arguments);
};

// Load target modules
const {
  sanitizeMarketingReturnPath,
  isSafeActionUrl,
  buildMarketingAuthLink
} = require('../src/lib/marketing-return-path.ts');

const buyerAccount = require('../src/lib/marketing-account.server.ts');
const { updateBuyerProfile, getBuyerProfile } = buyerAccount;

const accountDir = '../src/app/[locale]/(marketing)/pembeli/akun';
function loadAccountJsx(filename, imports) {
  const source = fs.readFileSync(path.resolve(__dirname, accountDir, filename), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  });
  const m = { exports: {} };
  new Function('require', 'module', 'exports', outputText)((id) => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected account import: ${id}`);
    return imports[id];
  }, m, m.exports);
  return m.exports.default;
}

for (const [locale, labels] of [
  ['id', ['Nama Lengkap', 'Nomor WhatsApp / Telepon', 'Kota / Domisili', 'Asal Institusi / Kampus / Perusahaan']],
  ['en', ['Full Name', 'WhatsApp / Phone Number', 'City / Domicile', 'Institution / Campus / Company']],
]) {
  test(`account biodata renders associated input labels (${locale})`, () => {
    resetMockDb();
    const AccountFormClient = loadAccountJsx('AccountFormClient.tsx', {
      react: React,
      'next-intl': nextIntlMock(() => locale),
      '@/i18n/routing': { Link: 'a' },
      'lucide-react': new Proxy({}, { get: () => () => null }),
      './actions': {},
    });
    const html = renderToStaticMarkup(React.createElement(AccountFormClient, {
      initialProfile: mockUsersDatabase['buyer-1'],
    }));
    const form = html.match(/<form\b[^>]*>(.*?)<\/form>/s)[1];
    const ids = [...form.matchAll(/<input\b[^>]*\bid="([^"]+)"/g)].map(([, id]) => id);
    assert.equal(new Set(ids).size, labels.length);
    assert.deepEqual(
      [...form.matchAll(/<label\b[^>]*\bfor="([^"]+)"[^>]*>([^<]+)/g)]
        .map(([, id, label]) => [id, label.trim()]),
      ids.map((id, i) => [id, labels[i]]),
    );
  });
}

// ====================================================================
// SUITE 1: Return Path & Safe Navigation Sanitization
// ====================================================================
test('SUITE 1: Return Path & Safe Navigation Sanitization', async (t) => {
  await t.test('1.1 Rejects external schemes (http, https, javascript, data, vbscript)', () => {
    assert.equal(sanitizeMarketingReturnPath('http://evil.com'), '/');
    assert.equal(sanitizeMarketingReturnPath('https://attacker.com/malware'), '/');
    assert.equal(sanitizeMarketingReturnPath('javascript:alert(1)'), '/');
    assert.equal(sanitizeMarketingReturnPath('data:text/html;base64,PHNjcmlwdD4='), '/');
    assert.equal(sanitizeMarketingReturnPath('vbscript:msgbox'), '/');
  });

  await t.test('1.2 Rejects protocol-relative URLs (//evil.com and /%2f variants)', () => {
    assert.equal(sanitizeMarketingReturnPath('//evil.com'), '/');
    assert.equal(sanitizeMarketingReturnPath('///evil.com/path'), '/');
    assert.equal(sanitizeMarketingReturnPath('/%2fevil.com'), '/');
  });

  await t.test('1.3 Rejects backslash bypasses (\\evil, /\\evil, %5c)', () => {
    assert.equal(sanitizeMarketingReturnPath('\\evil.com'), '/');
    assert.equal(sanitizeMarketingReturnPath('/\\evil.com'), '/');
    assert.equal(sanitizeMarketingReturnPath('/test%5cevil.com'), '/');
    assert.equal(sanitizeMarketingReturnPath('\\\\evil.com'), '/');
  });

  await t.test('1.4 Rejects control characters and null bytes (%00, newline, cr, tabs)', () => {
    assert.equal(sanitizeMarketingReturnPath('/programs\0'), '/');
    assert.equal(sanitizeMarketingReturnPath('/programs\r\nHost: evil.com'), '/');
    assert.equal(sanitizeMarketingReturnPath('/programs\t'), '/');
  });

  await t.test('1.5 Strictly blocks LMS escalation routes (/admin, /mentor, /siswa, /api, /auth)', () => {
    assert.equal(sanitizeMarketingReturnPath('/admin'), '/');
    assert.equal(sanitizeMarketingReturnPath('/admin/users'), '/');
    assert.equal(sanitizeMarketingReturnPath('/mentor'), '/');
    assert.equal(sanitizeMarketingReturnPath('/mentor/batches'), '/');
    assert.equal(sanitizeMarketingReturnPath('/siswa'), '/');
    assert.equal(sanitizeMarketingReturnPath('/siswa/video'), '/');
    assert.equal(sanitizeMarketingReturnPath('/api/cron'), '/');
    assert.equal(sanitizeMarketingReturnPath('/auth/callback'), '/');
  });

  await t.test('1.6 Preserves allowlisted marketing routes and /en locale', () => {
    assert.equal(sanitizeMarketingReturnPath('/'), '/');
    assert.equal(sanitizeMarketingReturnPath('/programs'), '/programs');
    assert.equal(sanitizeMarketingReturnPath('/program/frontend-bootcamp'), '/program/frontend-bootcamp');
    assert.equal(sanitizeMarketingReturnPath('/kurikulum'), '/kurikulum');
    assert.equal(sanitizeMarketingReturnPath('/tentang-kami'), '/tentang-kami');
    assert.equal(sanitizeMarketingReturnPath('/verifikasi'), '/verifikasi');
    assert.equal(sanitizeMarketingReturnPath('/belajar-mandiri/fe-junior'), '/belajar-mandiri/fe-junior');
    assert.equal(sanitizeMarketingReturnPath('/pembeli/kelas-saya'), '/pembeli/kelas-saya');
    assert.equal(sanitizeMarketingReturnPath('/pembeli/akun'), '/pembeli/akun');
    assert.equal(sanitizeMarketingReturnPath('/en'), '/en');
    assert.equal(sanitizeMarketingReturnPath('/en/programs'), '/en/programs');
    assert.equal(sanitizeMarketingReturnPath('/en/kurikulum'), '/en/kurikulum');
  });

  await t.test('1.7 Preserves allowlisted query parameters (program, tier, selectedmodules)', () => {
    const uuid1 = '00000000-0000-4000-8000-000000000001';
    const uuid2 = '00000000-0000-4000-8000-000000000002';
    const raw = `/checkout?program=web-dev&tier=complete&selectedmodules=${uuid1},${uuid2}`;
    const sanitized = sanitizeMarketingReturnPath(raw);
    assert.equal(sanitized, `/checkout?program=web-dev&tier=complete&modules=${uuid1}%2C${uuid2}`);

    // With /en locale
    const rawEn = `/en/checkout?program=web-dev&tier=complete&selectedmodules=${uuid1},${uuid2}`;
    const sanitizedEn = sanitizeMarketingReturnPath(rawEn);
    assert.equal(sanitizedEn, `/en/checkout?program=web-dev&tier=complete&modules=${uuid1}%2C${uuid2}`);
  });

  await t.test('1.8 isSafeActionUrl denies dangerous URLs for notifications', () => {
    assert.equal(isSafeActionUrl('javascript:alert(1)'), false);
    assert.equal(isSafeActionUrl('http://phishing.site'), false);
    assert.equal(isSafeActionUrl('//attacker.com'), false);
    assert.equal(isSafeActionUrl('/\\evil'), false);
    assert.equal(isSafeActionUrl('/pembeli/kelas-saya'), true);
    assert.equal(isSafeActionUrl('/pembeli/payment/ord-123'), true);
  });

  await t.test('1.9 buildMarketingAuthLink constructs correct preserved cross links', () => {
    const uuid1 = '00000000-0000-4000-8000-000000000001';
    const uuid2 = '00000000-0000-4000-8000-000000000002';
    const link = buildMarketingAuthLink('register', {
      next: '/checkout',
      program: 'fullstack',
      tier: 'bootcamp',
      selectedmodules: `${uuid1},${uuid2}`
    });
    assert.match(link, /^\/pembeli\/register\?/);
    assert.match(link, /program=fullstack/);
    assert.match(link, /tier=bootcamp/);
    assert.match(link, /modules=00000000-0000-4000-8000-000000000001%2C00000000-0000-4000-8000-000000000002/);
    assert.match(link, /next=%2Fcheckout/);

    // English locale
    const linkEn = buildMarketingAuthLink('login', {
      next: '/en/programs',
      locale: 'en'
    });
    assert.match(linkEn, /^\/en\/pembeli\/login/);
  });

  await t.test('1.10 Legacy non-UUID slugs in selectedmodules are rejected with error=invalid_selection', () => {
    const raw = '/checkout?program=web-dev&tier=complete&selectedmodules=mod-html,mod-css';
    const sanitized = sanitizeMarketingReturnPath(raw);
    assert.match(sanitized, /error=invalid_selection/);
  });
});

// ====================================================================
// SUITE 2: Buyer Profile Server Action Boundaries & Integrity
// ====================================================================
test('SUITE 2: Buyer Profile Server Action Boundaries & Integrity', async (t) => {
  t.beforeEach(() => {
    resetMockDb();
  });

  await t.test('2.1 Unauthenticated caller fails closed with unauthorized error', async () => {
    mockAuthUser = null;
    mockAuthError = null;

    const res = await updateBuyerProfile({ full_name: 'Baru' });
    assert.equal(res.success, false);
    assert.match(res.error, /Sesi Anda tidak valid|Unauthorized/i);
    assert.equal(mockLastUpdatePayload, null);
  });

  await t.test('2.2 Auth session error fails closed', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };
    mockAuthError = { message: 'JWT expired' };

    const res = await updateBuyerProfile({ full_name: 'Baru' });
    assert.equal(res.success, false);
    assert.equal(mockLastUpdatePayload, null);
  });

  await t.test('2.3 Exact own binding: caller cannot update arbitrary user ID', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    // Attacker sends arbitrary victim ID in payload
    const attackerPayload = {
      id: 'victim-uuid-999',
      userId: 'victim-uuid-999',
      full_name: 'Hacked Name',
    };

    const res = await updateBuyerProfile(attackerPayload);
    assert.equal(res.success, true);
    // Verifies the SQL update was bound strictly to authenticated caller ID
    assert.deepEqual(mockLastUpdateFilter, { id: 'buyer-1' });
  });

  await t.test('2.4 Malicious role and email modification from form payload is strictly ignored/rejected', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    const privilegeEscalationPayload = {
      full_name: 'Budi Santoso',
      role: 'admin',
      email: 'admin@system.local',
      is_admin: true,
      updated_at: '2026-11-03T00:00:00Z',
    };

    const res = await updateBuyerProfile(privilegeEscalationPayload);
    assert.equal(res.success, true);
    // Update payload sent to database must only contain safe allowed columns
    assert.equal(mockLastUpdatePayload.role, undefined);
    assert.equal(mockLastUpdatePayload.email, undefined);
    assert.equal(mockLastUpdatePayload.is_admin, undefined);
    assert.equal(mockLastUpdatePayload.updated_at, undefined);
    assert.equal(mockUsersDatabase['buyer-1'].role, null); // Role unchanged
  });

  await t.test('2.5 Zero references to nonexistent `updated_at` column in schema', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    await updateBuyerProfile({ full_name: 'Budi Baru' });
    assert.equal('updated_at' in mockLastUpdatePayload, false);
    assert.doesNotMatch(mockLastSelectProjection, /updated_at/);

    await getBuyerProfile();
    assert.doesNotMatch(mockLastSelectProjection, /updated_at/);
  });

  await t.test('2.6 Input boundary validation: full_name length & required', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    // Empty name
    const resEmpty = await updateBuyerProfile({ full_name: '   ' });
    assert.equal(resEmpty.success, false);
    assert.match(resEmpty.error, /Nama lengkap wajib diisi/);

    // Name > 100 characters
    const resTooLong = await updateBuyerProfile({ full_name: 'A'.repeat(101) });
    assert.equal(resTooLong.success, false);
    assert.match(resTooLong.error, /100 karakter/);
  });

  await t.test('2.7 Input boundary validation: phone format and length', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    // Letters in phone
    const resLetters = await updateBuyerProfile({ full_name: 'Budi', phone: '0812abcde' });
    assert.equal(resLetters.success, false);
    assert.match(resLetters.error, /Nomor telepon tidak valid/);

    // Phone > 25 characters
    const resTooLong = await updateBuyerProfile({ full_name: 'Budi', phone: '1'.repeat(26) });
    assert.equal(resTooLong.success, false);
    assert.match(resTooLong.error, /Nomor telepon tidak valid/);

    // Valid phone with +, spaces, and dashes
    const resValid = await updateBuyerProfile({ full_name: 'Budi', phone: '+62 812-3456-7890' });
    assert.equal(resValid.success, true);
    assert.equal(mockUsersDatabase['buyer-1'].phone, '+62 812-3456-7890');
  });

  await t.test('2.8 Input boundary validation: domicile and institution max length 100', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    const resDom = await updateBuyerProfile({ full_name: 'Budi', domicile: 'X'.repeat(101) });
    assert.equal(resDom.success, false);
    assert.match(resDom.error, /Domisili/);

    const resInst = await updateBuyerProfile({ full_name: 'Budi', institution: 'Y'.repeat(101) });
    assert.equal(resInst.success, false);
    assert.match(resInst.error, /institusi/);
  });

  await t.test('2.9 Database zero rows or error fails gracefully', async () => {
    mockAuthUser = { id: 'nonexistent-user', email: 'ghost@example.com' };

    const res = await updateBuyerProfile({ full_name: 'Ghost' });
    assert.equal(res.success, false);
    assert.match(res.error, /Zero rows updated|tidak ditemukan/i);
  });

  await t.test('2.10 Happy path returns strict receipt DTO', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    const res = await updateBuyerProfile({
      full_name: 'Budi Santoso Baru',
      phone: '081299998888',
      domicile: 'Bandung',
      institution: 'Institut Teknologi Bandung',
    });

    assert.equal(res.success, true);
    assert.ok(res.receipt);
    assert.equal(res.receipt.id, 'buyer-1');
    assert.equal(res.receipt.email, 'pembeli@example.com');
    assert.equal(res.receipt.full_name, 'Budi Santoso Baru');
    assert.equal(res.receipt.phone, '081299998888');
    assert.equal(res.receipt.domicile, 'Bandung');
    assert.equal(res.receipt.institution, 'Institut Teknologi Bandung');
    assert.deepEqual(res.receipt.updated_fields, ['full_name', 'phone', 'domicile', 'institution']);
    assert.ok(res.receipt.timestamp);
  });

  await t.test('2.11 getBuyerProfile fetches exact DTO without updated_at', async () => {
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com' };

    const profile = await getBuyerProfile();
    assert.ok(profile);
    assert.equal(profile.id, 'buyer-1');
    assert.equal(profile.email, 'pembeli@example.com');
    assert.equal(profile.full_name, 'Budi Santoso');
    assert.equal('updated_at' in profile, false);
  });

  await t.test('account page redirects anonymous visitors and suppresses packages from a different owner', async () => {
    const foreignCards = {
      success: true, ownerId: 'buyer-2',
      orders: [{ id: 'other-order', program_name: 'Other Buyer Package', status: 'paid', tier_type: 'junior' }],
    };
    const BuyerAccountPage = loadAccountJsx('page.tsx', {
      react: React,
      'next/navigation': { redirect: (href) => { throw new Error(href); } },
      '@/utils/marketing-auth': { getMarketingSession: async () => ({ isLoggedIn: !!mockAuthUser, userId: mockAuthUser?.id }) },
      '@/lib/marketing-account.server': buyerAccount,
      '@/lib/learner-cards.server': { getOwnedLearnerCards: async () => foreignCards },
      '@/lib/account-packages': require('../src/lib/account-packages.ts'),
      '@/lib/seo': { localizedPath: (href, locale) => locale === 'en' ? `/en${href}` : href },
      '@/components/marketing/MarketingHeader': () => null,
      '@/components/marketing/sections/FooterSection': () => null,
      './AccountFormClient': ({ initialProfile, authEmail, packages }) => React.createElement(
        'div', null, initialProfile.full_name, ' ', authEmail, packages,
      ),
      './AccountPackagesCard': ({ items }) => items.map((item) => item.programName).join(', '),
      './AccountSecurityClient': () => null,
    });
    const loadPage = async () => renderToStaticMarkup(await BuyerAccountPage({ params: Promise.resolve({ locale: 'en' }) }));
    await assert.rejects(loadPage, { message: '/en/pembeli/login?next=%2Fen%2Fpembeli%2Fakun' });
    mockAuthUser = { id: 'buyer-1', email: 'current@example.test' };
    const html = await loadPage();
    assert.match(html, /Budi Santoso current@example\.test/);
    assert.doesNotMatch(html, /Other Buyer Package/);
    foreignCards.ownerId = 'buyer-1';
    foreignCards.orders[0].program_name = 'Own Buyer Package';
    assert.match(await loadPage(), /Own Buyer Package/);
  });

  await t.test('buyer biodata persists for the owner only and cannot change the login email', async () => {
    const { handleUpdateProfile, handleGetProfile, handleSyncEmail } = require(`${accountDir}/actions.ts`);
    mockUsersDatabase['buyer-2'] = { id: 'buyer-2', full_name: 'Other Buyer', email: 'other@example.test' };
    mockAuthUser = { id: 'buyer-1', email: 'pembeli@example.com', new_email: 'pending@example.test' };
    assert.equal((await handleUpdateProfile({
      full_name: 'Updated Buyer', userId: 'buyer-2', role: 'admin', email: 'pending@example.test',
    })).success, true);
    // The sync action can mirror only the current email returned by Auth, not a pending change.
    assert.deepEqual(await handleSyncEmail(), { success: true, email: 'pembeli@example.com' });
    const reloaded = await handleGetProfile();
    assert.equal(reloaded.full_name, 'Updated Buyer');
    assert.equal(reloaded.email, 'pembeli@example.com');
    assert.equal(reloaded.role, null);

    mockAuthUser = { id: 'buyer-2', email: 'other@example.test' };
    assert.equal((await handleGetProfile()).full_name, 'Other Buyer');
    mockAuthUser = null;
    assert.equal(await handleGetProfile(), null);
  });
});
