/**
 * tests/marketing-video-projection.test.cjs
 * Comprehensive Public Video Leak Closure & Projection Verification Tests
 * 
 * Verifies that all public metadata projections, DTOs, components, and
 * draft SQL patches strictly prevent exposure of private paid video URLs.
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
let mockUsersTable = {};
let mockMarketingProgramsTable = [];
let mockMarketingCurriculumTable = [];
let mockCourseModulesTable = [];
let mockCourseLessonsTable = [];
let mockCapturedProjections = [];

function resetMockState() {
  mockSessionUser = null;
  mockUsersTable = {};
  mockMarketingProgramsTable = [];
  mockMarketingCurriculumTable = [];
  mockCourseModulesTable = [];
  mockCourseLessonsTable = [];
  mockCapturedProjections = [];
}

const PROG_ID = '11111111-1111-4111-a111-111111111111';
const USER_ADMIN_ID = '44444444-4444-4444-a444-444444444444';
const USER_BUYER_ID = '33333333-3333-4333-a333-333333333333';
const MOD_1_ID = '66666666-6666-4666-a666-666666666666';
const LESSON_1_ID = '88888888-8888-4888-a888-888888888888';

// Query chain helper
function createQueryChain(tableName, clientType = 'session') {
  let selectedFields = '*';
  let filters = [];

  const chain = {
    select: (fields) => {
      selectedFields = fields || '*';
      mockCapturedProjections.push({ table: tableName, clientType, fields: selectedFields });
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
    single: async () => {
      const res = await exec();
      if (!res.data || res.data.length === 0) return { data: null, error: new Error('Not found') };
      return { data: res.data[0], error: null };
    },
    maybeSingle: async () => {
      const res = await exec();
      return { data: res.data[0] || null, error: null };
    },
    then: (resolve, reject) => exec().then(resolve, reject),
  };

  async function exec() {
    let rows = [];
    if (tableName === 'users') {
      rows = Object.values(mockUsersTable);
    } else if (tableName === 'marketing_programs') {
      rows = mockMarketingProgramsTable.map(p => {
        const copy = { ...p };
        // If curriculum subquery is requested, nest curriculum
        if (selectedFields.includes('curriculum: marketing_program_curriculum') || selectedFields.includes('curriculum:marketing_program_curriculum')) {
          if (!/(?<!preview_)video_url\b/.test(selectedFields)) {
            copy.curriculum = mockMarketingCurriculumTable
              .filter(c => c.program_id === p.id)
              .map(({ video_url, ...safe }) => safe);
          } else {
            copy.curriculum = mockMarketingCurriculumTable.filter(c => c.program_id === p.id);
          }
        }
        return copy;
      });
    } else if (tableName === 'marketing_program_curriculum') {
      rows = [...mockMarketingCurriculumTable];
    } else if (tableName === 'course_modules') {
      rows = [...mockCourseModulesTable];
    } else if (tableName === 'course_module_lessons') {
      rows = [...mockCourseLessonsTable];
    }

    for (const f of filters) {
      if (f.type === 'eq') rows = rows.filter(r => r[f.col] === f.val);
      if (f.type === 'in') rows = rows.filter(r => f.vals.includes(r[f.col]));
    }

    return { data: rows, error: null };
  }

  return chain;
}

// 3. Mock Supabase Clients
const mockSessionSupabase = {
  auth: {
    getUser: async () => ({ data: { user: mockSessionUser }, error: null }),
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
  if (request === '@/utils/supabase/public') return 'mock-supabase-public';
  if (request === '@/utils/supabase/admin') return 'mock-supabase-admin';
  if (request === 'next/cache') return 'mock-next-cache';
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..');
    const absPath = path.resolve(rootDir, 'src', request.slice(2));
    return origResolve.call(this, absPath, parent, isMain, options);
  }
  return origResolve.call(this, request, parent, isMain, options);
};

require.cache['mock-server-only'] = { id: 'mock-server-only', exports: {} };
// Katalog publik di-cache lintas request; di tes, cache diteruskan langsung ke fungsi aslinya.
require.cache['mock-next-cache'] = { id: 'mock-next-cache', exports: { revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: fn => fn } };
require.cache['mock-supabase-server'] = { id: 'mock-supabase-server', exports: { createClient: async () => mockSessionSupabase } };
require.cache['mock-supabase-public'] = { id: 'mock-supabase-public', exports: { createPublicClient: () => mockSessionSupabase } };
require.cache['mock-supabase-admin'] = { id: 'mock-supabase-admin', exports: { createAdminClient: () => mockAdminSupabase } };

// 5. Load modules under test
const {
  getActiveMarketingPrograms,
  getAllMarketingPrograms,
} = require('../src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts');

const {
  getMarketingLearnerSyllabus,
} = require('../src/lib/marketing-learning.server.ts');

const {
  getPublicModuleCatalog,
} = require('../src/lib/module-commerce.server.ts');

// ============================================================================
// TEST SUITES
// ============================================================================

test('SUITE 1: Public Action Projections Omit Private video_url', async (t) => {
  const setupProgramsFixture = () => {
    resetMockState();
    mockMarketingProgramsTable = [{
      id: PROG_ID,
      slug: 'fullstack-web',
      name: 'Fullstack Web',
      short_name: 'FSW',
      description: 'Program Web',
      is_active: true,
      sort_order: 1,
      sessions_count: 10,
      modules_count: 5,
      rating: 4.9,
      students_count: 120,
      thumbnail_text: null,
      updated_at: '2026-11-01',
      lms_program_id: null,
    }];
    mockMarketingCurriculumTable = [{
      id: 'cccccccc-cccc-4ccc-accc-cccccccccccc',
      program_id: PROG_ID,
      title: 'Intro Sesi',
      description: 'Deskripsi intro',
      duration: '45:00',
      preview_video_url: 'https://youtube.com/embed/preview123',
      video_url: 'https://private-bucket.supabase.co/raw-paid-video.mp4',
      sort_order: 1,
      access_tiers: ['junior'],
      program_session_id: null,
    }];
  };

  await t.test('1.1 getActiveMarketingPrograms explicitly projects curriculum without video_url', async () => {
    setupProgramsFixture();
    mockSessionUser = null; // Public unauthenticated caller

    const programs = await getActiveMarketingPrograms();
    assert.ok(programs.length > 0);

    // Verify projected query string excludes video_url (excluding preview_video_url)
    const currProjection = mockCapturedProjections.find(p => p.table === 'marketing_programs');
    assert.ok(currProjection, 'marketing_programs query must be captured');
    assert.ok(!/(?<!preview_)video_url\b/.test(currProjection.fields), 'Projection must NOT contain video_url');
    assert.ok(currProjection.fields.includes('preview_video_url'), 'Projection may contain preview_video_url');

    // Verify resulting DTO does NOT expose video_url on curriculum
    const curr = programs[0].curriculum;
    assert.ok(curr && curr.length > 0);
    for (const item of curr) {
      assert.equal('video_url' in item, false, 'Curriculum item in public catalog must not leak video_url property');
    }
  });

  await t.test('1.2 getAllMarketingPrograms rejects non-admin with zero data', async () => {
    setupProgramsFixture();
    mockSessionUser = { id: USER_BUYER_ID };
    mockUsersTable[USER_BUYER_ID] = { id: USER_BUYER_ID, role: 'siswa' };

    const programs = await getAllMarketingPrograms();
    assert.deepEqual(programs, [], 'Non-admin caller must receive empty list from getAllMarketingPrograms');
  });

  await t.test('1.3 getAllMarketingPrograms admin caller receives full curriculum via controlled service client', async () => {
    setupProgramsFixture();
    mockSessionUser = { id: USER_ADMIN_ID };
    mockUsersTable[USER_ADMIN_ID] = { id: USER_ADMIN_ID, role: 'admin' };

    const programs = await getAllMarketingPrograms();
    assert.ok(programs.length > 0);

    // Controlled service client was used for admin read
    const adminRead = mockCapturedProjections.find(p => p.clientType === 'admin');
    assert.ok(adminRead, 'Admin private read must use controlled service client');
  });
});

test('SUITE 2: Public Catalog & Syllabus DTO Safe Projections', async (t) => {
  const setupCatalogFixture = () => {
    resetMockState();
    mockMarketingProgramsTable = [{
      id: PROG_ID,
      slug: 'fullstack-web',
      name: 'Fullstack Web',
      short_name: 'FSW',
      description: 'Deskripsi',
      is_active: true,
      lms_program_id: null,
    }];
    mockCourseModulesTable = [{
      id: MOD_1_ID,
      program_id: PROG_ID,
      title: 'Modul Frontend',
      description: 'HTML CSS JS',
      price_idr: 50000,
      sort_order: 1,
      is_published: true,
    }];
    mockCourseLessonsTable = [{
      id: LESSON_1_ID,
      module_id: MOD_1_ID,
      program_id: PROG_ID,
      title: 'Pelajaran Flexbox',
      description: 'Cara pakai flexbox',
      sort_order: 1,
      is_published: true,
      video_url: 'https://private.vimeo.com/video/999999999',
    }];
    mockMarketingCurriculumTable = [{
      id: 'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb',
      program_id: PROG_ID,
      title: 'Legacy Video',
      description: 'Deskripsi',
      duration: '30:00',
      sort_order: 1,
      preview_video_url: 'https://youtube.com/embed/cuplikan',
      video_url: 'https://private.storage/full-paid-video.mp4',
    }];
    mockUsersTable[USER_ADMIN_ID] = { id: USER_ADMIN_ID, role: 'admin' };
  };

  await t.test('2.1 getPublicModuleCatalog strictly omits video_url from lessons DTO', async () => {
    setupCatalogFixture();
    const catalogRes = await getPublicModuleCatalog(PROG_ID);
    assert.equal(catalogRes.ok, true);

    const modules = catalogRes.data;
    assert.ok(modules.length > 0);
    for (const mod of modules) {
      assert.ok(mod.lessons.length > 0);
      for (const les of mod.lessons) {
        assert.equal('video_url' in les, false, 'SafePublicLessonDTO must never have video_url');
        assert.equal('videoUrl' in les, false, 'SafePublicLessonDTO must never have videoUrl');
      }
    }
  });

  await t.test('2.2 getMarketingLearnerSyllabus strictly omits video_url from syllabus DTO', async () => {
    setupCatalogFixture();
    mockSessionUser = { id: USER_ADMIN_ID };

    const syllabusRes = await getMarketingLearnerSyllabus(PROG_ID, { id: USER_ADMIN_ID });
    assert.equal(syllabusRes.ok, true);

    const { modules, curriculumItems } = syllabusRes.data;

    // Check modular lessons
    for (const mod of modules) {
      for (const les of mod.lessons) {
        assert.equal('video_url' in les, false, 'SafeLearnerLessonDTO must never have video_url');
        assert.equal('videoUrl' in les, false, 'SafeLearnerLessonDTO must never have videoUrl');
      }
    }

    // Check legacy curriculum items
    for (const cur of curriculumItems) {
      assert.equal('video_url' in cur, false, 'SafeLearnerCurriculumItemDTO must never have video_url');
      assert.equal('videoUrl' in cur, false, 'SafeLearnerCurriculumItemDTO must never have videoUrl');
    }
  });
});

test('SUITE 3: Source Code & Draft SQL Artifact Static Verification', async (t) => {
  const rootDir = path.resolve(__dirname, '..');

  await t.test('3.1 program/[slug]/page.tsx explicitly excludes video_url from curriculum projection', () => {
    const filePath = path.join(rootDir, 'src/app/[locale]/(marketing)/program/[slug]/page.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    // Must NOT have curriculum: marketing_program_curriculum(*) or video_url
    assert.ok(!content.includes('marketing_program_curriculum(*)'), 'Must not use wildcard curriculum(*)');
    assert.ok(!/(?<!preview_)video_url\b/.test(content), 'Must not project video_url in public program detail page');
    assert.ok(content.includes('preview_video_url'), 'Preview video is permitted');
  });

  await t.test('3.2 ProgramCurriculumGallery.tsx does not fall back to video_url as paid proof', () => {
    const filePath = path.join(rootDir, 'src/components/marketing/sections/ProgramCurriculumGallery.tsx');
    const content = fs.readFileSync(filePath, 'utf8');

    // Must NOT use activeMaterial?.video_url
    assert.ok(!content.includes('activeMaterial?.video_url'), 'Must not reference activeMaterial?.video_url on public landing');
  });

  await t.test('3.3 Draft SQL artifact docs/staging/STAGING_MARKETING_VIDEO_READ_PATCH.sql validates structure', () => {
    const sqlPath = path.join(rootDir, 'docs/staging/STAGING_MARKETING_VIDEO_READ_PATCH.sql');
    assert.ok(fs.existsSync(sqlPath), 'Draft SQL patch file must exist in docs/staging');

    const sqlContent = fs.readFileSync(sqlPath, 'utf8');

    // 1. Transaction wrapping
    assert.ok(sqlContent.includes('BEGIN;'), 'Must begin transaction');
    assert.ok(sqlContent.includes('COMMIT;'), 'Must commit transaction');

    // 2. Pre-check / drift gate
    assert.ok(sqlContent.includes('DO $$'), 'Must include safety drift gate DO block');
    assert.ok(sqlContent.includes('marketing_program_curriculum'), 'Must target marketing_program_curriculum');

    // 3. Table revoke
    assert.ok(
      sqlContent.includes('REVOKE ALL ON TABLE public.marketing_program_curriculum FROM PUBLIC;') ||
      sqlContent.includes('REVOKE ALL ON TABLE public.marketing_program_curriculum FROM anon;'),
      'Must revoke table-level privileges from anon'
    );

    // 4. Safe column list grant omitting video_url
    assert.ok(sqlContent.includes('GRANT SELECT ('), 'Must grant column-level SELECT');
    
    // Extract column grant block
    const grantMatch = sqlContent.match(/GRANT SELECT \(([\s\S]*?)\)\s*ON TABLE public\.marketing_program_curriculum TO anon;/);
    assert.ok(grantMatch, 'Must contain column grant block to anon');
    const grantedCols = grantMatch[1];
    assert.ok(!/(?<!preview_)video_url\b/.test(grantedCols), 'Column grant to anon/authenticated must strictly omit video_url');
    assert.ok(grantedCols.includes('preview_video_url'), 'Column grant should include preview_video_url');

    // 5. Service role preservation
    assert.ok(
      sqlContent.includes('GRANT ALL ON TABLE public.marketing_program_curriculum TO service_role;'),
      'service_role must retain full access'
    );
  });
});
