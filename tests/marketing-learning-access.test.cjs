/**
 * tests/marketing-learning-access.test.cjs
 * Comprehensive Offline Behavior & Access Authorization Tests for Marketing Learner Platform
 * 
 * Tests server-side authorization gates, role validation, modular rights,
 * legacy compatibility, tier enforcement, draft/archival gating, and fail-closed receipts.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

// 1. Setup TypeScript transpiler for .ts modules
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
let mockOrdersTable = {};
let mockVideoAccessTable = {};
let mockModuleGrantsTable = {};
let mockCourseModulesTable = [];
let mockCourseLessonsTable = [];
let mockMarketingCurriculumTable = [];
let mockMarketingProgramsTable = [];
let mockBatchesTable = [];
let mockBatchMentorsTable = [];
let mockEnrollmentsTable = [];
let mockParentOrderQueryError = null;

function resetMockState() {
  mockSessionUser = null;
  mockSessionAuthError = null;
  mockUsersTable = {};
  mockOrdersTable = {};
  mockVideoAccessTable = {};
  mockModuleGrantsTable = {};
  mockCourseModulesTable = [];
  mockCourseLessonsTable = [];
  mockMarketingCurriculumTable = [];
  mockMarketingProgramsTable = [];
  mockBatchesTable = [];
  mockBatchMentorsTable = [];
  mockEnrollmentsTable = [];
  mockParentOrderQueryError = null;
}

// Helper query chain builder
function createQueryChain(tableName, clientType = 'session') {
  let selectedFields = '*';
  let filters = [];
  let isInnerJoinBatches = false;

  const chain = {
    select: (fields) => {
      selectedFields = fields || '*';
      if (typeof selectedFields === 'string' && selectedFields.includes('batches!inner')) {
        isInnerJoinBatches = true;
      }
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
    order: () => chain,
    limit: () => chain,
    then: (resolve, reject) => executeQuery().then(resolve, reject),
    single: async () => {
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: new Error(`Row not found in ${tableName}`) };
      }
      return { data: res.data[0], error: null };
    },
    maybeSingle: async () => {
      if (tableName === 'checkout_orders' && mockParentOrderQueryError) {
        return { data: null, error: mockParentOrderQueryError };
      }
      const res = await executeQuery();
      if (res.error) return { data: null, error: res.error };
      if (!res.data || res.data.length === 0) {
        return { data: null, error: null };
      }
      return { data: res.data[0], error: null };
    },
  };

  async function executeQuery() {
    let rows = [];
    if (tableName === 'users') {
      rows = Object.values(mockUsersTable);
    } else if (tableName === 'marketing_programs') {
      rows = [...mockMarketingProgramsTable];
    } else if (tableName === 'video_access') {
      rows = Object.values(mockVideoAccessTable).map(row => ({order_id:null,...row}));
    } else if (tableName === 'checkout_orders') {
      rows = Object.values(mockOrdersTable);
    } else if (tableName === 'module_access_grants') {
      rows = Object.values(mockModuleGrantsTable);
    } else if (tableName === 'course_modules') {
      rows = [...mockCourseModulesTable];
    } else if (tableName === 'course_module_lessons') {
      rows = mockCourseLessonsTable.map(row => selectedFields.includes('source:') ? {
        ...row,
        source: mockMarketingCurriculumTable.find(source => source.id === row.curriculum_source_id) ?? null,
        parent_module: mockCourseModulesTable.find(module => module.id === row.module_id) ?? null,
      } : row);
    } else if (tableName === 'marketing_program_curriculum') {
      rows = [...mockMarketingCurriculumTable];
    } else if (tableName === 'batches') {
      rows = [...mockBatchesTable];
    } else if (tableName === 'batch_mentors') {
      rows = [...mockBatchMentorsTable];
    } else if (tableName === 'enrollments') {
      rows = mockEnrollmentsTable.map(en => {
        const batch = mockBatchesTable.find(b => b.id === en.batch_id);
        return {
          checkout_order_id: null,
          ...en,
          batches: batch ? [batch] : [],
        };
      });
    }

    for (const f of filters) {
      if (f.type === 'eq') {
        rows = rows.filter(r => r[f.col] === f.val);
      } else if (f.type === 'in') {
        rows = rows.filter(r => f.vals.includes(r[f.col]));
      }
    }

    return { data: rows, error: null };
  }

  return chain;
}

// 3. Mock Supabase Server Client
const mockSessionSupabase = {
  auth: {
    getUser: async () => {
      if (mockSessionAuthError) {
        return { data: { user: null }, error: mockSessionAuthError };
      }
      return { data: { user: mockSessionUser }, error: null };
    }
  },
  from: (table) => createQueryChain(table, 'session'),
};

const mockAdminSupabase = {
  auth: {
    getUser: async () => ({ data: { user: mockSessionUser }, error: null }),
  },
  from: (table) => createQueryChain(table, 'admin'),
};

// 4. Intercept module resolution to inject mocks
const origResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  if (request === 'server-only') return 'mock-server-only';
  if (request === '@/utils/supabase/server') return 'mock-supabase-server';
  if (request === '@/utils/supabase/admin') return 'mock-supabase-admin';
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..');
    const absPath = path.resolve(rootDir, 'src', request.slice(2));
    return origResolve.call(this, absPath, parent, isMain, options);
  }
  return origResolve.call(this, request, parent, isMain, options);
};

require.cache['mock-server-only'] = {
  id: 'mock-server-only',
  filename: 'mock-server-only',
  loaded: true,
  exports: {}
};

require.cache['mock-supabase-server'] = {
  id: 'mock-supabase-server',
  filename: 'mock-supabase-server',
  loaded: true,
  exports: {
    createClient: async () => mockSessionSupabase,
  }
};

require.cache['mock-supabase-admin'] = {
  id: 'mock-supabase-admin',
  filename: 'mock-supabase-admin',
  loaded: true,
  exports: {
    createAdminClient: () => mockAdminSupabase,
  }
};

// 5. Load modules under test
const {
  checkStrictDbEnvelope,
  isLifetimeOrUnexpired,
  isTierAllowed,
  verifyUserProgramAccess,
  getMarketingLearnerSyllabus,
  getAuthorizedLearnerLessonVideo,
} = require('../src/lib/marketing-learning.server.ts');

const PROG_ID = '11111111-1111-4111-a111-111111111111';
const LMS_PROG_ID = '22222222-2222-4222-a222-222222222222';
const USER_BUYER_ID = '33333333-3333-4333-a333-333333333333';
const USER_ADMIN_ID = '44444444-4444-4444-a444-444444444444';
const USER_MENTOR_ID = '55555555-5555-4555-a555-555555555555';
const MOD_1_ID = '66666666-6666-4666-a666-666666666666';
const MOD_2_ID = '77777777-7777-4777-a777-777777777777';
const LESSON_1_ID = '88888888-8888-4888-a888-888888888888';
const LESSON_2_ID = '99999999-9999-4999-a999-999999999999';
const DRAFT_LESSON_ID = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const CURR_1_ID = 'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
const CURR_EXPERT_ID = 'cccccccc-cccc-4ccc-accc-cccccccccccc';

const { getOwnedClassEnrollments } = require('../src/lib/enrollment-authority-actions.ts');
const { requireCapability } = require('../src/lib/access-tier.server.ts');

test('LMS class authority requires a valid own enrollment, not video or a paid unplaced package', async () => {
  resetMockState();
  mockSessionUser = { id: USER_BUYER_ID };
  const batchId = 'dddddddd-dddd-4ddd-addd-dddddddddddd';
  const enrollmentId = 'eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee';
  mockBatchesTable = [{ id: batchId, program_id: LMS_PROG_ID }];
  const enrollment = { id: enrollmentId, user_id: USER_BUYER_ID, batch_id: batchId, status: 'aktif', tier: 'expert' };
  mockEnrollmentsTable = [{ ...enrollment, user_id: USER_MENTOR_ID }];
  mockVideoAccessTable.video = { user_id: USER_BUYER_ID, program_id: PROG_ID, tier: 'junior', is_active: true, expires_at: null };

  assert.deepEqual(await getOwnedClassEnrollments(), { data: [], error: null });
  assert.equal((await requireCapability(USER_BUYER_ID, null, 'video_materi')).tier, 'junior');
  await assert.rejects(requireCapability(USER_BUYER_ID, null, 'live_session'), /FORBIDDEN_TIER_ACCESS/);
  await assert.rejects(requireCapability(USER_BUYER_ID, batchId, 'live_session'), /UNAUTHORIZED_NO_ACCESS/);

  for (const tier of ['expert', 'complete']) {
    mockOrdersTable.order = { id: 'order', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: tier, status: 'paid' };
    assert.deepEqual(await getOwnedClassEnrollments(), { data: [], error: null });
    await assert.rejects(requireCapability(USER_BUYER_ID, batchId, 'live_session'), /UNAUTHORIZED_NO_ACCESS/);
  }

  mockEnrollmentsTable.push({ ...enrollment, tier: null });
  assert.deepEqual(await getOwnedClassEnrollments(), { data: [{ ...enrollment, tier: null }], error: null });
  await assert.rejects(requireCapability(USER_BUYER_ID, batchId, 'live_session'), /UNAUTHORIZED_NO_ACCESS/);

  mockEnrollmentsTable[1] = enrollment;
  assert.deepEqual(await getOwnedClassEnrollments(), { data: [enrollment], error: null });
  assert.deepEqual(await requireCapability(USER_BUYER_ID, batchId, 'live_session'), { tier: 'expert', enrollmentId });
  await assert.rejects(requireCapability(USER_BUYER_ID, batchId, 'bnsp_exam'), /FORBIDDEN_TIER_ACCESS/);
});

// ============================================================================
// TEST SUITES
// ============================================================================

test('SUITE 1: Pure Security & Envelope Helpers', async (t) => {
  await t.test('1.1 checkStrictDbEnvelope validates strictly and fails closed on data+error or missing fields', () => {
    assert.deepEqual(checkStrictDbEnvelope({ data: [1, 2], error: null }), { ok: true, data: [1, 2] });
    
    // Error returns failure
    const errRes = checkStrictDbEnvelope({ data: null, error: { message: 'DB down' } });
    assert.equal(errRes.ok, false);

    // Data + error must fail closed!
    const bothRes = checkStrictDbEnvelope({ data: [1], error: 'Failure' });
    assert.equal(bothRes.ok, false);

    // Missing data or error property fails closed
    assert.equal(checkStrictDbEnvelope({ data: [1] }).ok, false);
    assert.equal(checkStrictDbEnvelope({ error: null }).ok, false);
    assert.equal(checkStrictDbEnvelope(null).ok, false);
    assert.equal(checkStrictDbEnvelope('invalid').ok, false);
  });

  await t.test('1.2 isLifetimeOrUnexpired evaluates lifetime null and strict timestamps', () => {
    const now = new Date('2026-11-03T12:00:00Z');
    assert.equal(isLifetimeOrUnexpired(null, now), true);
    assert.equal(isLifetimeOrUnexpired('2026-11-04T00:00:00Z', now), true);
    assert.equal(isLifetimeOrUnexpired('2026-11-02T00:00:00Z', now), false);
    
    // Empty, non-string, or invalid dates NEVER grant lifetime
    assert.equal(isLifetimeOrUnexpired('', now), false);
    assert.equal(isLifetimeOrUnexpired('   ', now), false);
    assert.equal(isLifetimeOrUnexpired(0, now), false);
    assert.equal(isLifetimeOrUnexpired(false, now), false);
    assert.equal(isLifetimeOrUnexpired(undefined, now), false);
    assert.equal(isLifetimeOrUnexpired('invalid-date', now), false);
  });

  await t.test('1.3 isTierAllowed enforces exact tier restrictions without broad promotion', () => {
    // Admin always allowed
    assert.equal(isTierAllowed('admin', ['expert', 'complete']), true);

    // Top tier covers all
    assert.equal(isTierAllowed('complete', ['junior']), true);
    assert.equal(isTierAllowed('complete', ['expert']), true);
    assert.equal(isTierAllowed('complete', ['bootcamp']), true);
    assert.equal(isTierAllowed('bootcamp', ['junior', 'expert']), true);

    // Expert tier allows expert and junior, but NOT complete/bootcamp only
    assert.equal(isTierAllowed('expert', ['junior', 'expert']), true);
    assert.equal(isTierAllowed('expert', ['bootcamp', 'complete']), false);

    // Junior tier allows ONLY junior
    assert.equal(isTierAllowed('junior', ['junior', 'expert']), true);
    assert.equal(isTierAllowed('junior', ['expert', 'complete']), false);
    assert.equal(isTierAllowed('self_paced', ['expert']), false);

    // Open video (access_tiers null or empty) allows any legitimate buyer
    assert.equal(isTierAllowed('junior', null), true);
    assert.equal(isTierAllowed('junior', []), true);

    // Null/empty tier denied restricted videos
    assert.equal(isTierAllowed(null, ['junior']), false);
    assert.equal(isTierAllowed('', ['junior']), false);
  });
});

test('SUITE 2: Program Access & Role Authorization Gates', async (t) => {
  const setupBaseFixture = () => {
    resetMockState();
    mockMarketingProgramsTable = [{
      id: PROG_ID,
      slug: 'fullstack-web',
      name: 'Fullstack Web',
      short_name: 'FSW',
      description: 'Program Web',
      is_active: true,
      lms_program_id: LMS_PROG_ID,
    }];
  };

  await t.test('2.1 Anonymous caller is rejected with 401', async () => {
    setupBaseFixture();
    mockSessionUser = null;
    const res = await getMarketingLearnerSyllabus(PROG_ID);
    assert.equal(res.ok, false);
    assert.equal(res.status, 401);
  });

  await t.test('2.2 Role null buyer is supported and permitted if valid purchase exists', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockUsersTable[USER_BUYER_ID] = { id: USER_BUYER_ID, role: null };
    mockVideoAccessTable['va-1'] = {
      id: 'va-1',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      tier: 'junior',
      is_active: true,
      expires_at: null,
    };

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, true);
    assert.equal(res.data.userAccess.tier, 'junior');
    assert.equal(res.data.userAccess.role, null);
  });

  await t.test('2.3 Fresh canonical admin override grants full access regardless of orders', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_ADMIN_ID };
    mockUsersTable[USER_ADMIN_ID] = { id: USER_ADMIN_ID, role: 'admin' };

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_ADMIN_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, true);
    assert.equal(res.data.userAccess.isFullAccess, true);
    assert.equal(res.data.userAccess.role, 'admin');
  });

  await t.test('2.4 Mentor not assigned to program is DENIED access (no global mentor bypass)', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_MENTOR_ID };
    mockUsersTable[USER_MENTOR_ID] = { id: USER_MENTOR_ID, role: 'mentor' };
    // No batch assignment for LMS_PROG_ID
    mockBatchesTable = [{ id: 'batch-unrelated', program_id: '99999999-9999-9999-9999-999999999999', mentor_id: USER_MENTOR_ID }];

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_MENTOR_ID });
    assert.equal(res.ok, true);
    // Mentor has no order and no assigned batch for this program -> hasAccess = false
    assert.equal(res.data.userAccess.hasAccess, false);
    assert.equal(res.data.userAccess.isFullAccess, false);
  });

  await t.test('2.5 Mentor assigned to program batch is GRANTED access', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_MENTOR_ID };
    mockUsersTable[USER_MENTOR_ID] = { id: USER_MENTOR_ID, role: 'mentor' };
    mockBatchesTable = [{ id: 'batch-fsw', program_id: LMS_PROG_ID, mentor_id: USER_MENTOR_ID }];

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_MENTOR_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, true);
    assert.equal(res.data.userAccess.isFullAccess, true);
    assert.equal(res.data.userAccess.role, 'mentor');
  });

  await t.test('2.6 Enrolled student in unrelated program is DENIED access to this program', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockUsersTable[USER_BUYER_ID] = { id: USER_BUYER_ID, role: 'siswa' };
    mockBatchesTable = [{ id: 'batch-other', program_id: '99999999-9999-9999-9999-999999999999' }];
    mockEnrollmentsTable = [{ id: 'en-1', user_id: USER_BUYER_ID, batch_id: 'batch-other', status: 'aktif', tier: 'complete' }];

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, false);
  });

  await t.test('2.7 Enrolled student in this program batch is GRANTED access', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockUsersTable[USER_BUYER_ID] = { id: USER_BUYER_ID, role: 'siswa' };
    mockBatchesTable = [{ id: 'batch-fsw', program_id: LMS_PROG_ID }];
    mockEnrollmentsTable = [{ id: 'en-1', user_id: USER_BUYER_ID, batch_id: 'batch-fsw', status: 'aktif', tier: 'complete' }];

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, true);
    assert.equal(res.data.userAccess.isFullAccess, true);
  });
});

test('SUITE 3: Orders, Grants, Expired/Inactive & Receipt Fail-Closed Gates', async (t) => {
  const setupBaseFixture = () => {
    resetMockState();
    mockMarketingProgramsTable = [{
      id: PROG_ID,
      slug: 'fullstack-web',
      name: 'Fullstack Web',
      short_name: 'FSW',
      description: 'Program Web',
      is_active: true,
      lms_program_id: LMS_PROG_ID,
    }];
    mockUsersTable[USER_BUYER_ID] = { id: USER_BUYER_ID, role: 'siswa' };
    mockSessionUser = { id: USER_BUYER_ID };
  };

  await t.test('3.1 Unpaid or pending checkout order NEVER grants access', async () => {
    setupBaseFixture();
    mockOrdersTable['order-pending'] = {
      id: 'order-pending',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      status: 'pending',
      tier_type: 'complete',
    };

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, false);
  });

  await t.test('3.2 Order for wrong program does NOT grant access to this program', async () => {
    setupBaseFixture();
    mockOrdersTable['order-other'] = {
      id: 'order-other',
      user_id: USER_BUYER_ID,
      program_id: 'other-program-slug',
      status: 'confirmed',
      tier_type: 'complete',
    };

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, false);
  });

  await t.test('3.3 Expired or inactive video_access is DENIED', async () => {
    setupBaseFixture();
    // Inactive grant
    mockVideoAccessTable['va-inactive'] = {
      id: 'va-inactive',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      tier: 'junior',
      is_active: false,
      expires_at: null,
    };

    let res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, false);

    // Expired grant
    mockVideoAccessTable['va-inactive'] = {
      id: 'va-inactive',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      tier: 'junior',
      is_active: true,
      expires_at: '2020-01-01T00:00:00Z',
    };

    res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, false);
  });

  await t.test('3.4 Modular rights: user owns subset of modules only', async () => {
    setupBaseFixture();
    mockOrdersTable['order-mod'] = {
      id: 'order-mod',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      tier_type: 'modular',
      status: 'paid',
    };
    mockModuleGrantsTable['grant-mod1'] = {
      id: 'grant-mod1',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      module_id: MOD_1_ID,
      checkout_order_id: 'order-mod',
      is_active: true,
      expires_at: null,
    };
    mockCourseModulesTable = [
      { id: MOD_1_ID, program_id: PROG_ID, title: 'Modul 1 Dasar', sort_order: 1, is_published: true },
      { id: MOD_2_ID, program_id: PROG_ID, title: 'Modul 2 Lanjutan', sort_order: 2, is_published: true },
    ];
    mockCourseLessonsTable = [
      { id: LESSON_1_ID, module_id: MOD_1_ID, program_id: PROG_ID, title: 'Pelajaran 1', sort_order: 1, is_published: true, video_url: 'https://video.secret/1' },
      { id: LESSON_2_ID, module_id: MOD_2_ID, program_id: PROG_ID, title: 'Pelajaran 2', sort_order: 1, is_published: true, video_url: 'https://video.secret/2' },
    ];

    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, true);
    assert.deepEqual(res.data.userAccess.ownedModuleIds, [MOD_1_ID.toLowerCase()]);

    const mod1 = res.data.modules.find(m => m.id === MOD_1_ID);
    const mod2 = res.data.modules.find(m => m.id === MOD_2_ID);
    assert.equal(mod1.isOwned, true);
    assert.equal(mod1.lessons[0].isLocked, false);
    assert.equal(mod2.isOwned, false);
    assert.equal(mod2.lessons[0].isLocked, true);

    // Syllabus DTO MUST NOT contain videoUrl!
    assert.equal('videoUrl' in mod1.lessons[0], false);
    assert.equal('video_url' in mod1.lessons[0], false);
  });

  await t.test('3.5 Parent order receipt validation fails closed on DB error or missing receipt', async () => {
    setupBaseFixture();
    mockModuleGrantsTable['grant-broken'] = {
      id: 'grant-broken',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      module_id: MOD_1_ID,
      checkout_order_id: 'non-existent-order',
      is_active: true,
      expires_at: null,
    };

    let res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    assert.equal(res.data.userAccess.hasAccess, false);

    // DB error on parent order lookup must return failure status 500
    mockParentOrderQueryError = new Error('Database connection fault during order lookup');
    res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, false);
    assert.equal(res.status, 500);
  });
});

test('SUITE 4: Lesson Playback Authorization & Draft/Archival Rules', async (t) => {
  const setupBaseFixture = () => {
    resetMockState();
    mockMarketingProgramsTable = [{
      id: PROG_ID,
      slug: 'fullstack-web',
      name: 'Fullstack Web',
      short_name: 'FSW',
      description: 'Program Web',
      is_active: true,
      lms_program_id: LMS_PROG_ID,
    }];
    mockCourseModulesTable = [
      { id: MOD_1_ID, program_id: PROG_ID, title: 'Modul 1 Dasar', sort_order: 1, is_published: true },
      { id: MOD_2_ID, program_id: PROG_ID, title: 'Modul 2 Lanjutan', sort_order: 2, is_published: false }, // Archived module
    ];
    mockCourseLessonsTable = [
      { id: LESSON_1_ID, module_id: MOD_1_ID, program_id: PROG_ID, title: 'Pelajaran 1', sort_order: 1, is_published: true, video_url: 'https://video.secret/1' },
      { id: DRAFT_LESSON_ID, module_id: MOD_1_ID, program_id: PROG_ID, title: 'Draft Pelajaran', sort_order: 2, is_published: false, video_url: 'https://video.secret/draft' },
      { id: LESSON_2_ID, module_id: MOD_2_ID, program_id: PROG_ID, title: 'Pelajaran Archived', sort_order: 1, is_published: true, video_url: 'https://video.secret/2' },
    ];
    mockMarketingCurriculumTable = [
      { id: CURR_1_ID, program_id: PROG_ID, title: 'Sesi Junior', sort_order: 1, video_url: 'https://video.secret/curr1', access_tiers: ['junior', 'expert', 'bootcamp'] },
      { id: CURR_EXPERT_ID, program_id: PROG_ID, title: 'Sesi Expert', sort_order: 2, video_url: 'https://video.secret/curr2', access_tiers: ['expert', 'bootcamp'] },
    ];
    mockUsersTable[USER_BUYER_ID] = { id: USER_BUYER_ID, role: 'siswa' };
    mockUsersTable[USER_ADMIN_ID] = { id: USER_ADMIN_ID, role: 'admin' };
  };

  await t.test('linked playback checks scope and uses only current Full video after authorization', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    const lesson = mockCourseLessonsTable[0];
    const source = mockMarketingCurriculumTable[0];
    source.preview_video_url = 'https://video.example/preview';
    Object.assign(lesson, { curriculum_source_id: source.id, video_url: null });
    const read = () => getAuthorizedLearnerLessonVideo({ programIdentifier: PROG_ID, lessonId: lesson.id, moduleId: lesson.module_id, type: 'modular' });
    assert.equal((await read()).ok, false);
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: 'modular', status: 'paid' };
    mockModuleGrantsTable['grant-1'] = { id: 'grant-1', user_id: USER_BUYER_ID, program_id: PROG_ID, module_id: MOD_1_ID, checkout_order_id: 'order-1', is_active: true, expires_at: null };
    assert.equal((await read()).data?.videoUrl, source.video_url);
    source.video_url = 'https://video.example/replacement';
    const updated = await read();
    assert.equal(updated.data?.videoUrl, source.video_url);
    assert.equal('curriculum_source_id' in updated.data, false);
    for (const invalid of ['javascript:void(0)', null]) {
      source.video_url = invalid;
      assert.equal((await read()).ok, false);
    }
    source.video_url = 'https://video.example/current';
    source.program_id = LMS_PROG_ID;
    lesson.video_url = 'https://video.example/wrong-legacy';
    assert.equal((await read()).ok, false);
    lesson.video_url = null;
    assert.equal((await read()).ok, false);
    mockMarketingCurriculumTable = [];
    assert.equal((await read()).ok, false);
  });

  await t.test('linked syllabus and playback preserve bundle tiers and independent archived module rights', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    const lesson = mockCourseLessonsTable[0];
    const source = mockMarketingCurriculumTable[0];
    Object.assign(lesson, { curriculum_source_id: source.id, video_url: null });
    const read = () => getAuthorizedLearnerLessonVideo({ programIdentifier: PROG_ID, lessonId: lesson.id, moduleId: lesson.module_id, type: 'modular' });
    const syllabus = () => getMarketingLearnerSyllabus(PROG_ID);
    const entries = result => result.data.modules.flatMap(m => m.lessons).filter(l => l.id === lesson.id);
    mockVideoAccessTable.va = { user_id: USER_BUYER_ID, program_id: PROG_ID, tier: 'junior', is_active: true, expires_at: null };
    assert.equal((await read()).data?.videoUrl, source.video_url);
    assert.equal(entries(await syllabus()).length, 0, 'prefer unlocked legacy route');
    source.access_tiers = ['expert'];
    assert.equal((await read()).ok, false);
    assert.equal(entries(await syllabus()).length, 0);
    mockOrdersTable.real = { id: 'real', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: 'modular', status: 'paid' };
    mockModuleGrantsTable.g = { user_id: USER_BUYER_ID, program_id: PROG_ID, module_id: MOD_1_ID, checkout_order_id: 'real', is_active: true, expires_at: null };
    mockOrdersTable.real.user_id = USER_ADMIN_ID;
    assert.equal((await read()).ok, false);
    mockOrdersTable.real.user_id = USER_BUYER_ID;
    mockOrdersTable.real.order_kind = 'bundle';
    assert.equal((await read()).ok, false, 'matching paid bundle is not independent module authority');
    mockOrdersTable.real.order_kind = 'modular';
    mockCourseModulesTable[0].is_published = false;
    assert.equal((await read()).data?.videoUrl, source.video_url);
    assert.equal(entries(await syllabus())[0]?.isLocked, false);
    lesson.is_published = 'false';
    assert.equal((await read()).ok, false, 'malformed publication is not a published linked lesson');
    lesson.is_published = true;
    delete mockVideoAccessTable.va;
    assert.equal((await read()).ok, true);
    source.access_tiers = [1];
    assert.equal((await read()).ok, false);
    source.access_tiers = null;
    mockSessionUser = { id: USER_ADMIN_ID };
    assert.equal((await read()).ok, true);
    source.access_tiers = ['unrecognized-tier'];
    mockSessionUser = { id: USER_BUYER_ID };
    mockUsersTable[USER_BUYER_ID].role = 'mentor';
    mockBatchesTable = [{ id: 'assigned', program_id: LMS_PROG_ID, mentor_id: USER_BUYER_ID }];
    assert.equal((await read()).ok, true, 'assigned mentor also keeps their separate purchase');
  });

  await t.test('4.1 Owned modular lesson playback returns authorized video URL', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: 'modular', status: 'paid' };
    mockModuleGrantsTable['grant-1'] = { id: 'grant-1', user_id: USER_BUYER_ID, program_id: PROG_ID, module_id: MOD_1_ID, checkout_order_id: 'order-1', is_active: true, expires_at: null };

    const res = await getAuthorizedLearnerLessonVideo({
      programIdentifier: PROG_ID,
      lessonId: LESSON_1_ID,
      moduleId: MOD_1_ID,
      type: 'modular',
      verifiedUser: { id: USER_BUYER_ID }
    });

    assert.equal(res.ok, true);
    assert.equal(res.data.videoUrl, 'https://video.secret/1');
  });

  await t.test('4.2 Unowned module lesson playback is DENIED with 403', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: 'modular', status: 'paid' };
    mockModuleGrantsTable['grant-1'] = { id: 'grant-1', user_id: USER_BUYER_ID, program_id: PROG_ID, module_id: MOD_1_ID, checkout_order_id: 'order-1', is_active: true, expires_at: null };

    // Requesting lesson in MOD_2_ID which was not purchased
    const res = await getAuthorizedLearnerLessonVideo({
      programIdentifier: PROG_ID,
      lessonId: LESSON_2_ID,
      moduleId: MOD_2_ID,
      type: 'modular',
      verifiedUser: { id: USER_BUYER_ID }
    });

    assert.equal(res.ok, false);
    assert.equal(res.status, 403);
  });

  await t.test('4.3 Draft lesson is DENIED to ordinary buyer but GRANTED to admin', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: 'modular', status: 'paid' };
    mockModuleGrantsTable['grant-1'] = { id: 'grant-1', user_id: USER_BUYER_ID, program_id: PROG_ID, module_id: MOD_1_ID, checkout_order_id: 'order-1', is_active: true, expires_at: null };

    // Ordinary buyer requesting draft lesson
    const buyerRes = await getAuthorizedLearnerLessonVideo({
      programIdentifier: PROG_ID,
      lessonId: DRAFT_LESSON_ID,
      moduleId: MOD_1_ID,
      type: 'modular',
      verifiedUser: { id: USER_BUYER_ID }
    });
    assert.equal(buyerRes.ok, false);
    assert.equal(buyerRes.status, 403);

    // Admin requesting draft lesson
    mockSessionUser = { id: USER_ADMIN_ID };
    const adminRes = await getAuthorizedLearnerLessonVideo({
      programIdentifier: PROG_ID,
      lessonId: DRAFT_LESSON_ID,
      moduleId: MOD_1_ID,
      type: 'modular',
      verifiedUser: { id: USER_ADMIN_ID }
    });
    assert.equal(adminRes.ok, true);
    assert.equal(adminRes.data.videoUrl, 'https://video.secret/draft');
  });

  await t.test('4.4 Archive module rule: archived module does NOT revoke ownership of paid published lessons', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockOrdersTable['order-1'] = { id: 'order-1', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: 'modular', status: 'paid' };
    // User owns archived module MOD_2_ID
    mockModuleGrantsTable['grant-mod2'] = {
      id: 'grant-mod2',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      module_id: MOD_2_ID,
      checkout_order_id: 'order-1',
      is_active: true,
      expires_at: null,
    };

    // Syllabus must return the archived module for the owner
    const syllabusRes = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(syllabusRes.ok, true);
    const mod2 = syllabusRes.data.modules.find(m => m.id === MOD_2_ID);
    assert.ok(mod2, 'Archived module must remain visible to paid owner');
    assert.equal(mod2.isOwned, true);
    assert.equal(mod2.lessons[0].isLocked, false);

    // Playback of published lesson in archived module must succeed
    const playRes = await getAuthorizedLearnerLessonVideo({
      programIdentifier: PROG_ID,
      lessonId: LESSON_2_ID,
      moduleId: MOD_2_ID,
      type: 'modular',
      verifiedUser: { id: USER_BUYER_ID }
    });
    assert.equal(playRes.ok, true);
    assert.equal(playRes.data.videoUrl, 'https://video.secret/2');
  });

  await t.test('4.5 Legacy curriculum tier gating denies junior buyer restricted expert video', async () => {
    setupBaseFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    // Buyer has junior tier full-program purchase
    mockVideoAccessTable['va-junior'] = {
      id: 'va-junior',
      user_id: USER_BUYER_ID,
      program_id: PROG_ID,
      tier: 'junior',
      is_active: true,
      expires_at: null,
    };

    // Junior session allowed
    const juniorRes = await getAuthorizedLearnerLessonVideo({
      programIdentifier: PROG_ID,
      lessonId: CURR_1_ID,
      type: 'legacy',
      verifiedUser: { id: USER_BUYER_ID }
    });
    assert.equal(juniorRes.ok, true);
    assert.equal(juniorRes.data.videoUrl, 'https://video.secret/curr1');

    // Expert session DENIED to junior buyer
    const expertRes = await getAuthorizedLearnerLessonVideo({
      programIdentifier: PROG_ID,
      lessonId: CURR_EXPERT_ID,
      type: 'legacy',
      verifiedUser: { id: USER_BUYER_ID }
    });
    assert.equal(expertRes.ok, false);
    assert.equal(expertRes.status, 403);
  });
});

test('SUITE 5: Akses Video module grouping metadata (safe DTO only)', async (t) => {
  const MOD_A = MOD_1_ID, MOD_B = MOD_2_ID;
  const C = n => `c0000000-0000-4000-a000-00000000000${n}`;
  const setup = () => {
    resetMockState();
    mockMarketingProgramsTable = [{ id: PROG_ID, slug: 'fsw', name: 'FSW', short_name: 'FSW', description: 'x', is_active: true, lms_program_id: LMS_PROG_ID }];
    mockCourseModulesTable = [
      { id: MOD_A, program_id: PROG_ID, title: 'Junior', sort_order: 1, is_published: true },
      { id: MOD_B, program_id: PROG_ID, title: 'Middle', sort_order: 2, is_published: true },
    ];
    mockMarketingCurriculumTable = [1, 2, 3].map(n => ({ id: C(n), program_id: PROG_ID, title: `Sesi ${n}`, duration: `${n}0 menit`, sort_order: n, video_url: `https://video.secret/${n}`, preview_video_url: 'https://video.secret/p', access_tiers: ['junior', 'expert'] }));
    mockCourseLessonsTable = [
      { id: LESSON_1_ID, module_id: MOD_A, program_id: PROG_ID, title: 'Sesi 1', sort_order: 2, is_published: true, video_url: null, curriculum_source_id: C(1) },
      { id: LESSON_2_ID, module_id: MOD_B, program_id: PROG_ID, title: 'Sesi 2', sort_order: 1, is_published: true, video_url: null, curriculum_source_id: C(2) },
    ];
    mockUsersTable[USER_BUYER_ID] = { id: USER_BUYER_ID, role: 'siswa' };
    mockSessionUser = { id: USER_BUYER_ID };
  };

  await t.test('bundle owner: linked curriculum items carry module group; unlinked have none; no URL leak', async () => {
    setup();
    mockVideoAccessTable.va = { user_id: USER_BUYER_ID, program_id: PROG_ID, tier: 'junior', is_active: true, expires_at: null };
    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    const by = id => res.data.curriculumItems.find(c => c.id === id);
    assert.deepEqual(by(C(1)).moduleGroup, { id: MOD_A, title: 'Junior', sortOrder: 1, lessonSortOrder: 2 });
    assert.deepEqual(by(C(2)).moduleGroup, { id: MOD_B, title: 'Middle', sortOrder: 2, lessonSortOrder: 1 });
    assert.equal(by(C(1)).isLocked, false);
    assert.equal(by(C(3)).moduleGroup ?? null, null);
    assert.equal(res.data.modules.flatMap(m => m.lessons).length, 0, 'no duplicate module entries for bundle owner');
    assert.doesNotMatch(JSON.stringify(res.data), /video\.secret|video_url|videoUrl|curriculum_source_id|sourceId/);
  });

  await t.test('Paket 1 owner: owned module plays via module lesson, other module stays locked under its module', async () => {
    setup();
    mockOrdersTable.o = { id: 'o', user_id: USER_BUYER_ID, program_id: PROG_ID, tier_type: 'modular', status: 'paid' };
    mockModuleGrantsTable.g = { user_id: USER_BUYER_ID, program_id: PROG_ID, module_id: MOD_A, checkout_order_id: 'o', is_active: true, expires_at: null };
    const res = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_BUYER_ID });
    assert.equal(res.ok, true);
    const a = res.data.modules.find(m => m.id === MOD_A);
    assert.equal(a.lessons.length, 1);
    assert.equal(a.lessons[0].isLocked, false);
    assert.equal(res.data.curriculumItems.some(c => c.id === C(1)), false, 'owned module entry replaces curriculum entry');
    const locked = res.data.curriculumItems.find(c => c.id === C(2));
    assert.equal(locked.isLocked, true);
    assert.equal(locked.moduleGroup.id, MOD_B);
    assert.doesNotMatch(JSON.stringify(res.data), /video\.secret|video_url|videoUrl/);
  });
});
