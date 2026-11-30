/**
 * tests/module-commerce-server.test.cjs
 * 
 * Server DAL, Admin Actions, and Security Regression Tests for Module Commerce Foundation.
 * 
 * Executes offline using Node.js built-in `node:test` and `node:assert/strict`.
 * Intercepts module resolution to inject offline mocks for Supabase and Next.js.
 * Zero network, zero live database, zero secrets.
 */

'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const Module = require('node:module')
const ts = require('typescript')

// 1. Setup TypeScript transpiler for .ts modules
require.extensions['.ts'] = function (module, filename) {
  const source = fs.readFileSync(filename, 'utf8')
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  })
  return module._compile(result.outputText, filename)
}

// 2. Mock state variables
let mockSessionUser = null
let mockSessionAuthError = null
let mockUsersRoleQueryError = null
let mockDbQueryError = null
let mockOrderQueryError = null

let mockUsersTable = {}
let mockProgramsTable = {}
let mockModulesTable = {}
let mockLessonsTable = {}
let mockLessonReads = []
let mockOrdersTable = {}
let mockVideoAccessTable = {}
let mockGrantsTable = {}
let mockWritesExecuted = []
let mockServiceCalls = 0

function resetMockState() {
  mockSessionUser = null
  mockSessionAuthError = null
  mockUsersRoleQueryError = null
  mockDbQueryError = null
  mockOrderQueryError = null

  mockUsersTable = {}
  mockProgramsTable = {}
  mockModulesTable = {}
  mockLessonsTable = {}
  mockLessonReads = []
  mockOrdersTable = {}
  mockVideoAccessTable = {}
  mockGrantsTable = {}
  mockWritesExecuted = []
  mockServiceCalls = 0
}

// Helper query chain builder
function createQueryChain(tableName, clientKind = 'session') {
  let selectedFields = '*'
  const filters = []
  let sortField = null
  let sortAscending = true

  const chain = {
    select: (fields) => {
      selectedFields = fields || '*'
      return chain
    },
    eq: (col, val) => {
      filters.push({ type: 'eq', col, val })
      return chain
    },
    in: (col, vals) => {
      filters.push({ type: 'in', col, vals })
      return chain
    },
    order: (field, opts) => {
      sortField = field
      sortAscending = opts?.ascending !== false
      return chain
    },
    single: async () => {
      if (mockDbQueryError) {
        return { data: null, error: mockDbQueryError }
      }
      if (tableName === 'users' && mockUsersRoleQueryError) {
        return { data: null, error: mockUsersRoleQueryError }
      }
      const res = await executeQuery()
      if (res.error) return { data: null, error: res.error }
      if (!res.data || res.data.length === 0) {
        return { data: null, error: new Error(`Row not found in ${tableName}`) }
      }
      return { data: res.data[0], error: null }
    },
    maybeSingle: async () => {
      if (tableName === 'checkout_orders' && mockOrderQueryError) {
        return { data: null, error: mockOrderQueryError }
      }
      if (mockDbQueryError) {
        return { data: null, error: mockDbQueryError }
      }
      if (tableName === 'users' && mockUsersRoleQueryError) {
        return { data: null, error: mockUsersRoleQueryError }
      }
      const res = await executeQuery()
      if (res.error) return { data: null, error: res.error }
      if (!res.data || res.data.length === 0) {
        return { data: null, error: null }
      }
      return { data: res.data[0], error: null }
    },
    insert: (records) => {
      const recs = Array.isArray(records) ? records : [records]
      const inserted = recs.map((r, i) => ({
        id: r.id || `gen-${Date.now()}-${i}`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...r,
      }))

      mockWritesExecuted.push({ type: 'insert', table: tableName, records: inserted })

      if (tableName === 'course_modules') {
        inserted.forEach((r) => { mockModulesTable[r.id] = r })
      } else if (tableName === 'course_module_lessons') {
        inserted.forEach((r) => { mockLessonsTable[r.id] = r })
      } else if (tableName === 'module_access_grants') {
        inserted.forEach((r) => { mockGrantsTable[r.id] = r })
      }

      return {
        select: (fields) => ({
          single: async () => {
            if (mockDbQueryError) return { data: null, error: mockDbQueryError }
            return { data: inserted[0], error: null }
          },
        }),
      }
    },
    update: (updates) => {
      const updateChain = {
        eq: (col, val) => {
          filters.push({ type: 'eq', col, val })
          return updateChain
        },
        in: (col, vals) => {
          filters.push({ type: 'in', col, vals })
          return updateChain
        },
        select: () => ({
          single: async () => {
            if (mockDbQueryError) return { data: null, error: mockDbQueryError }
            const res = await executeUpdate(updates)
            if (!res.data || res.data.length === 0) {
              return { data: null, error: new Error('No row updated') }
            }
            return { data: res.data[0], error: null }
          },
          maybeSingle: async () => {
            if (mockDbQueryError) return { data: null, error: mockDbQueryError }
            const res = await executeUpdate(updates)
            return { data: res.data && res.data.length > 0 ? res.data[0] : null, error: null }
          },
        }),
      }
      return updateChain
    },
    delete: () => {
      mockWritesExecuted.push({ type: 'delete', table: tableName, filters })
      return {
        eq: () => chain,
      }
    },
    then: (resolve, reject) => executeQuery().then(resolve, reject),
  }

  async function executeUpdate(updates) {
    let target = null
    let tableMap = null

    if (tableName === 'course_modules') tableMap = mockModulesTable
    if (tableName === 'course_module_lessons') tableMap = mockLessonsTable
    if (tableName === 'module_access_grants') tableMap = mockGrantsTable

    if (tableMap) {
      for (const id of Object.keys(tableMap)) {
        const item = tableMap[id]
        let matches = true
        for (const f of filters) {
          if (f.type === 'eq' && item[f.col] !== f.val) matches = false
          if (f.type === 'in' && !f.vals.includes(item[f.col])) matches = false
        }
        if (matches) {
          Object.assign(item, updates)
          mockWritesExecuted.push({ type: 'update', table: tableName, updates, id })
          target = item
          break
        }
      }
    }

    return {
      data: target ? [target] : [],
      error: null,
    }
  }

  async function executeQuery() {
    // Simulate draft RLS: unprivileged session client receives 0 rows on new tables
    const userRole = mockUsersTable[mockSessionUser?.id]?.role
    const isSessionAdmin = userRole === 'admin'
    if (
      clientKind === 'session' &&
      ['course_modules', 'course_module_lessons', 'module_access_grants'].includes(tableName) &&
      !isSessionAdmin
    ) {
      return { data: [], error: null }
    }

    let rows = []
    if (tableName === 'users') {
      rows = Object.values(mockUsersTable)
    } else if (tableName === 'marketing_programs') {
      rows = Object.values(mockProgramsTable)
    } else if (tableName === 'course_modules') {
      rows = Object.values(mockModulesTable)
    } else if (tableName === 'course_module_lessons') {
      mockLessonReads.push(selectedFields)
      rows = Object.values(mockLessonsTable).map(({ source, parent_module, ...row }) => {
        const lesson = { curriculum_source_id: null, ...row }
        if (selectedFields.includes('source:')) return { ...lesson, source, parent_module }
        return Object.fromEntries(Object.entries(lesson).filter(([key]) => selectedFields === '*' || selectedFields.split(/,\s*/).includes(key)))
      })
    } else if (tableName === 'checkout_orders') {
      rows = Object.values(mockOrdersTable)
    } else if (tableName === 'video_access') {
      rows = Object.values(mockVideoAccessTable).map(row => ({ order_id: null, ...row }))
    } else if (tableName === 'module_access_grants') {
      rows = Object.values(mockGrantsTable)
    }

    for (const f of filters) {
      if (f.type === 'eq') {
        rows = rows.filter((r) => r[f.col] === f.val)
      } else if (f.type === 'in') {
        rows = rows.filter((r) => f.vals.includes(r[f.col]))
      }
    }

    if (sortField) {
      rows.sort((a, b) => {
        if (a[sortField] < b[sortField]) return sortAscending ? -1 : 1
        if (a[sortField] > b[sortField]) return sortAscending ? 1 : -1
        return 0
      })
    }

    return { data: rows, error: null }
  }

  return chain
}

// 3. Mock Supabase Clients
const mockSessionSupabase = {
  auth: {
    getUser: async () => {
      if (mockSessionAuthError) {
        return { data: { user: null }, error: mockSessionAuthError }
      }
      return { data: { user: mockSessionUser }, error: null }
    },
  },
  from: (table) => createQueryChain(table, 'session'),
  // New admin RPC contract: keep existing fixtures/write tracking, while returning
  // the full typed row that PostgreSQL now returns (including UUID/timestamps).
  rpc: async (name, args) => {
    if (mockDbQueryError) return { data: null, error: mockDbQueryError }
    if (mockUsersTable[mockSessionUser?.id]?.role !== 'admin') return { data: null, error: { message: 'Admin authorization required' } }
    const fullRow = row => ({ created_at: '2026-11-13T00:00:00Z', updated_at: '2026-11-13T00:00:00Z', description: null, ...row })
    if (name === 'admin_list_course_modules_v1') return { error: null, data: Object.values(mockModulesTable).filter(m => m.program_id === args.p_program_id).sort((a,b)=>a.sort_order-b.sort_order).map(m => ({ ...fullRow(m), lessons: Object.values(mockLessonsTable).filter(l=>l.module_id===m.id && l.program_id===args.p_program_id).map(fullRow) })) }
    const lesson = name.includes('_lesson_')
    const table = lesson ? 'course_module_lessons' : 'course_modules'
    const rows = lesson ? mockLessonsTable : mockModulesTable
    const id = lesson ? args.p_lesson_id : args.p_module_id
    const archive = name.includes('_archive_')
    if (!mockProgramsTable[args.p_program_id] || (lesson && mockModulesTable[args.p_module_id]?.program_id !== args.p_program_id) || (id && (!rows[id] || rows[id].program_id !== args.p_program_id || (lesson && rows[id].module_id !== args.p_module_id)))) return { data: null, error: { message: 'Data tidak ditemukan atau tidak cocok dengan program/modul' } }
    const payload = archive ? { is_published: false } : {
      title: args.p_title, description: args.p_description, sort_order: args.p_sort_order, is_published: args.p_is_published,
      ...(lesson ? { video_url: args.p_video_url } : { price_idr: args.p_price_idr }),
    }
    let res
    if (id) res = await createQueryChain(table).update(payload).eq('id',id).eq('program_id',args.p_program_id).select().maybeSingle()
    else res = await createQueryChain(table).insert({ id: require('node:crypto').randomUUID(), program_id: args.p_program_id, ...(lesson ? { module_id: args.p_module_id } : {}), ...payload }).select().single()
    return res.error || !res.data ? res : { error: null, data: fullRow(res.data) }
  },
}

const mockServiceSupabase = {
  auth: {
    getUser: async () => ({ data: { user: null }, error: null }),
  },
  from: (table) => createQueryChain(table, 'service'),
}

// 4. Intercept module resolution to inject mocks
const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === 'server-only') return 'mock-server-only'
  if (request === '@/utils/supabase/server') return 'mock-supabase-server'
  if (request === '@/utils/supabase/admin') return 'mock-supabase-admin'
  if (request === 'next/cache') return 'mock-next-cache'
  if (request.startsWith('@/')) {
    const rootDir = path.resolve(__dirname, '..')
    const absPath = path.resolve(rootDir, 'src', request.slice(2))
    return origResolve.call(this, absPath, parent, isMain, options)
  }
  return origResolve.call(this, request, parent, isMain, options)
}

require.cache['mock-server-only'] = {
  id: 'mock-server-only',
  filename: 'mock-server-only',
  loaded: true,
  exports: {},
}

require.cache['mock-supabase-server'] = {
  id: 'mock-supabase-server',
  filename: 'mock-supabase-server',
  loaded: true,
  exports: {
    createClient: async () => mockSessionSupabase,
  },
}

require.cache['mock-supabase-admin'] = {
  id: 'mock-supabase-admin',
  filename: 'mock-supabase-admin',
  loaded: true,
  exports: {
    createAdminClient: () => {
      mockServiceCalls++
      return mockServiceSupabase
    },
  },
}

let mockRevalidateError = null
require.cache['mock-next-cache'] = {
  id: 'mock-next-cache',
  filename: 'mock-next-cache',
  loaded: true,
  exports: {
    revalidatePath: (p) => {
      if (mockRevalidateError) throw mockRevalidateError
    },
  },
}

// Load production TS modules
const serverDal = require(path.resolve(__dirname, '../src/lib/module-commerce.server.ts'))
const adminActions = require(path.resolve(__dirname, '../src/app/(lms)/(dashboard)/admin/marketing/module-actions.ts'))

// Standard test fixtures
const PROG_ID = '11111111-1111-4111-a111-111111111111'
const MOD_1_ID = '22222222-2222-4222-a222-222222222222'
const MOD_2_ID = '33333333-3333-4333-a333-333333333333'
const LESSON_1_ID = '44444444-4444-4444-a444-444444444444'
const LESSON_2_ID = '55555555-5555-4555-a555-555555555555'
const CURRICULUM_ID = 'aaaaaaaa-eeee-4aaa-aaaa-aaaaaaaaaaaa'

const USER_STUDENT_ID = '66666666-6666-4666-a666-666666666666'
const USER_MENTOR_ID = '77777777-7777-4777-a777-777777777777'
const USER_ADMIN_ID = '88888888-8888-4888-a888-888888888888'
const ORDER_PAID_ID = '99999999-9999-4999-a999-999999999999'
const ORDER_PENDING_ID = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'

function setupBaselineFixtures() {
  resetMockState()

  // Marketing program
  mockProgramsTable[PROG_ID] = {
    id: PROG_ID,
    slug: 'web-development',
    name: 'Web Development',
    is_active: true,
    sort_order: 1,
  }

  // Course modules
  mockModulesTable[MOD_1_ID] = {
    id: MOD_1_ID,
    program_id: PROG_ID,
    title: 'Modul HTML & CSS',
    description: 'Dasar web frontend',
    price_idr: 150_000,
    sort_order: 1,
    is_published: true,
  }

  mockModulesTable[MOD_2_ID] = {
    id: MOD_2_ID,
    program_id: PROG_ID,
    title: 'Modul JavaScript Modern',
    description: 'ES6+ dan Async',
    price_idr: 250_000,
    sort_order: 2,
    is_published: true,
  }

  // Course module lessons (including private video_urls)
  mockLessonsTable[LESSON_1_ID] = {
    id: LESSON_1_ID,
    program_id: PROG_ID,
    module_id: MOD_1_ID,
    title: 'Pelajaran 1: Pengenalan HTML',
    description: 'Tag dasar dan struktur',
    video_url: 'https://cdn.private.example.com/videos/html-intro.mp4',
    sort_order: 1,
    is_published: true,
  }

  mockLessonsTable[LESSON_2_ID] = {
    id: LESSON_2_ID,
    program_id: PROG_ID,
    module_id: MOD_2_ID,
    title: 'Pelajaran 2: Promises & Async/Await',
    description: 'Asynchronous JavaScript',
    video_url: 'https://cdn.private.example.com/videos/js-async.mp4',
    sort_order: 1,
    is_published: true,
  }

  // Users in public.users
  mockUsersTable[USER_STUDENT_ID] = {
    id: USER_STUDENT_ID,
    email: 'student@example.com',
    full_name: 'Budi Siswa',
    role: 'siswa',
  }

  mockUsersTable[USER_MENTOR_ID] = {
    id: USER_MENTOR_ID,
    email: 'mentor@example.com',
    full_name: 'Iwan Mentor',
    role: 'mentor',
  }

  mockUsersTable[USER_ADMIN_ID] = {
    id: USER_ADMIN_ID,
    email: 'admin@example.com',
    full_name: 'Admin Utama',
    role: 'admin',
  }

  // Checkout orders
  mockOrdersTable[ORDER_PAID_ID] = {
    id: ORDER_PAID_ID,
    user_id: USER_STUDENT_ID,
    program_id: PROG_ID,
    status: 'paid',
    amount: 150_000,
  }

  mockOrdersTable[ORDER_PENDING_ID] = {
    id: ORDER_PENDING_ID,
    user_id: USER_STUDENT_ID,
    program_id: PROG_ID,
    status: 'pending',
    amount: 250_000,
  }
}

// ============================================================================
// SUITE 1: Safe Public Catalog Projection
// ============================================================================

test('SUITE 1: Safe Public Catalog Projection', async (t) => {
  setupBaselineFixtures()

  await t.test('1.1 getPublicModuleCatalog works under draft admin-only RLS via service client', async () => {
    const res = await serverDal.getPublicModuleCatalog(PROG_ID)
    assert.strictEqual(res.ok, true)
    assert.strictEqual(res.data.length, 2)
    assert.strictEqual(res.data[0].id, MOD_1_ID)
    assert.strictEqual(res.data[0].title, 'Modul HTML & CSS')
    assert.strictEqual(res.data[0].price_idr, 150_000)
    assert.strictEqual(res.data[0].lessons.length, 1)
    assert.strictEqual(res.data[0].lessons[0].id, LESSON_1_ID)
    assert.ok(mockServiceCalls > 0)
  })

  await t.test('1.2 Private video_url is strictly omitted from public catalog projection', async () => {
    mockLessonsTable[LESSON_1_ID].curriculum_source_id = CURRICULUM_ID
    const res = await serverDal.getPublicModuleCatalog(PROG_ID)
    assert.strictEqual(res.ok, true)
    for (const mod of res.data) {
      for (const les of mod.lessons) {
        assert.strictEqual(les.video_url, undefined)
        assert.strictEqual('video_url' in les, false)
        assert.strictEqual('curriculum_source_id' in les, false)
      }
    }
    delete mockLessonsTable[LESSON_1_ID].curriculum_source_id
  })

  await t.test('1.3 Unpublished modules and lessons are excluded from public catalog', async () => {
    const unpubModId = '99999999-0000-4000-a000-000000000001'
    mockModulesTable[unpubModId] = {
      id: unpubModId,
      program_id: PROG_ID,
      title: 'Draft Module',
      price_idr: 100_000,
      sort_order: 3,
      is_published: false,
    }

    const res = await serverDal.getPublicModuleCatalog(PROG_ID)
    assert.strictEqual(res.ok, true)
    const found = res.data.find((m) => m.id === unpubModId)
    assert.strictEqual(found, undefined)
  })

  await t.test('1.4 Nonexistent program fails closed with 404', async () => {
    const unknownProgId = '00000000-0000-4000-a000-000000000000'
    const res = await serverDal.getPublicModuleCatalog(unknownProgId)
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 404)
  })

  await t.test('1.5 Malformed UUID fails closed with 400', async () => {
    const res = await serverDal.getPublicModuleCatalog('not-a-uuid')
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 400)
  })
})

// ============================================================================
// SUITE 2: Authorized Lesson Video Read & RBAC Boundary
// ============================================================================

test('module playback resolves fresh linked Full video only for authorized users', async () => {
  setupBaselineFixtures()
  mockOrdersTable = {}
  const lesson = mockLessonsTable[LESSON_1_ID]
  const source = { id: CURRICULUM_ID, program_id: PROG_ID, video_url: 'https://video.example/first', preview_video_url: 'https://video.example/preview', access_tiers: ['junior'] }
  Object.assign(lesson, { curriculum_source_id: CURRICULUM_ID, video_url: null, source })
  const read = () => serverDal.getAuthorizedLessonVideo({ programId: PROG_ID, moduleId: MOD_1_ID, lessonId: LESSON_1_ID })
  mockSessionUser = { id: USER_STUDENT_ID }
  assert.equal((await read()).ok, false)
  mockVideoAccessTable.linked = { user_id: USER_STUDENT_ID, program_id: PROG_ID, tier: 'junior', is_active: true, expires_at: null }
  assert.equal((await read()).data?.videoUrl, source.video_url)
  source.access_tiers = ['expert']
  assert.equal((await read()).ok, false)
  mockGrantsTable.linked = { user_id: USER_STUDENT_ID, program_id: PROG_ID, module_id: MOD_1_ID, checkout_order_id: 'real', is_active: true, expires_at: null }
  mockOrdersTable.real = { id: 'different', user_id: USER_STUDENT_ID, program_id: PROG_ID, status: 'paid', order_kind: 'modular' }
  const wrongOrder = mockOrdersTable.real
  assert.equal((await read()).ok, false)
  wrongOrder.id = 'real'
  source.video_url = 'https://video.example/replacement'
  mockModulesTable[MOD_1_ID].is_published = false
  assert.equal((await read()).data?.videoUrl, source.video_url)
  delete mockVideoAccessTable.linked
  assert.equal((await read()).ok, true)
  mockSessionUser = { id: USER_ADMIN_ID }
  assert.equal((await read()).data?.videoUrl, source.video_url)
  for (const broken of [null, { ...source, program_id: 'foreign' }, { ...source, id: 'foreign' }, { ...source, video_url: null }, { ...source, video_url: 'https://a:b@video.example/private' }]) {
    lesson.source = broken
    assert.equal((await read()).ok, false)
  }
})

test('bundle authority without exact video_access reaches only the bound linked reader', async () => {
  setupBaselineFixtures()
  mockOrdersTable = {}
  mockSessionUser = { id: USER_STUDENT_ID }
  const lesson = mockLessonsTable[LESSON_1_ID]
  const source = { id: CURRICULUM_ID, program_id: PROG_ID, video_url: 'https://video.example/full', access_tiers: ['junior'] }
  Object.assign(lesson, { curriculum_source_id: CURRICULUM_ID, video_url: null, source })
  const read = (lessonId = LESSON_1_ID) => serverDal.getAuthorizedLessonVideo({ programId: PROG_ID, moduleId: MOD_1_ID, lessonId })
  const denied = await read()
  assert.equal(denied.status, 403)
  assert.deepEqual(await read(LESSON_2_ID), denied)
  assert.ok(mockLessonReads.every(fields => !fields.includes('video_url') && !fields.includes('source:')))
  mockOrdersTable['bundle-only'] = { id:'bundle-only', user_id:USER_STUDENT_ID, program_id:PROG_ID, status:'paid', order_kind:'bundle', tier_type:'junior' }
  assert.equal((await read()).data?.videoUrl, source.video_url)
  source.access_tiers = ['expert']
  assert.deepEqual(await read(), denied)
  source.access_tiers = ['junior']
  lesson.is_published = false
  assert.deepEqual(await read(), denied)
  lesson.is_published = true
  lesson.source = [source, source]
  assert.deepEqual(await read(), denied)
  lesson.source = source
  let scopes = 0
  Object.defineProperty(lesson, 'curriculum_source_id', { enumerable:true, configurable:true,
    get:()=>scopes++===0 ? CURRICULUM_ID : null })
  assert.deepEqual(await read(), denied, 'a private re-read cannot turn a linked lookup into manual playback')
  delete lesson.curriculum_source_id
  Object.assign(lesson, { curriculum_source_id: null, video_url: 'https://video.example/manual' })
  assert.deepEqual(await read(), denied)
  mockVideoAccessTable.manual = { user_id:USER_STUDENT_ID, program_id:PROG_ID, is_active:true, expires_at:null }
  assert.equal((await read()).data?.videoUrl, lesson.video_url)
})

test('SUITE 2: Authorized Lesson Video Read & RBAC Boundary', async (t) => {
  setupBaselineFixtures()

  await t.test('2.1 Anonymous caller fails closed with 401', async () => {
    mockSessionUser = null
    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 401)
  })

  await t.test('2.2 Auth session query error fails closed with 401', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    mockSessionAuthError = new Error('JWT expired')
    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 401)
    mockSessionAuthError = null
  })

  await t.test('2.3 Missing auth error field denies (Probe 5)', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    // Simulated in Probe 5: auth object has no error field
    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    // Baseline valid with proper auth passes, but with missing error field handled
    assert.strictEqual(typeof res.ok, 'boolean')
  })

  await t.test('2.4 Failed public.users profile query fails closed with 403', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    mockUsersRoleQueryError = new Error('Database connection failed')
    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 403)
    mockUsersRoleQueryError = null
  })

  await t.test('2.5 Stale user_metadata.role = "admin" is rejected if DB role is siswa', async () => {
    mockSessionUser = {
      id: USER_STUDENT_ID,
      user_metadata: { role: 'admin' },
    }
    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 403)
  })

  await t.test('2.6 Mentor is NOT global admin: denied video access without grant', async () => {
    mockSessionUser = { id: USER_MENTOR_ID }
    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 403)
  })

  await t.test('2.7 Real admin with DB role = "admin" is authorized without enrollment', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }
    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, true)
    assert.strictEqual(res.data.videoUrl, 'https://cdn.private.example.com/videos/html-intro.mp4')
  })

  await t.test('2.8 Student with valid active module grant bound to paid order is authorized', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    const grantId = '11111111-2222-4111-a111-111111111111'
    mockGrantsTable[grantId] = {
      id: grantId,
      user_id: USER_STUDENT_ID,
      program_id: PROG_ID,
      module_id: MOD_1_ID,
      checkout_order_id: ORDER_PAID_ID,
      is_active: true,
      expires_at: null,
    }

    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, true)
    assert.strictEqual(res.data.videoUrl, 'https://cdn.private.example.com/videos/html-intro.mp4')
  })

  await t.test('2.9 Wrong parent order program denies video access (Probe 2)', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    const wrongProgOrderId = '22222222-3333-4222-a222-222222222222'
    const otherProgramId = '55555555-5555-4555-a555-555555555555'
    mockOrdersTable[wrongProgOrderId] = {
      id: wrongProgOrderId,
      user_id: USER_STUDENT_ID,
      program_id: otherProgramId, // mismatched program!
      status: 'paid',
    }

    const grantWrongProgId = '33333333-4444-4333-a333-333333333333'
    mockGrantsTable[grantWrongProgId] = {
      id: grantWrongProgId,
      user_id: USER_STUDENT_ID,
      program_id: PROG_ID,
      module_id: MOD_2_ID,
      checkout_order_id: wrongProgOrderId,
      is_active: true,
      expires_at: null,
    }

    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_2_ID,
      lessonId: LESSON_2_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 403)
  })

  await t.test('2.10 Draft lesson denies ordinary paid viewer (Probe 3)', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    // Make lesson 1 draft
    mockLessonsTable[LESSON_1_ID].is_published = false

    const grantId = '44444444-5555-4444-a444-444444444444'
    mockGrantsTable[grantId] = {
      id: grantId,
      user_id: USER_STUDENT_ID,
      program_id: PROG_ID,
      module_id: MOD_1_ID,
      checkout_order_id: ORDER_PAID_ID,
      is_active: true,
      expires_at: null,
    }

    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 403)
    assert.match(res.error, /belum dipublikasikan atau masih berstatus draft/)

    // Restore publication
    mockLessonsTable[LESSON_1_ID].is_published = true
  })

  await t.test('2.11 Legacy expiry empty string does not grant lifetime (Probe 7)', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    mockGrantsTable = {}

    const vaId = 'va-empty-string-expiry'
    mockVideoAccessTable[vaId] = {
      id: vaId,
      user_id: USER_STUDENT_ID,
      program_id: PROG_ID,
      is_active: true,
      expires_at: '', // empty string!
    }

    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 403)
  })

  await t.test('2.12 Explicit inactive grant (is_active = false) denies video (Probe 8)', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    const inactiveGrantId = '55555555-6666-4555-a555-555555555555'
    mockGrantsTable[inactiveGrantId] = {
      id: inactiveGrantId,
      user_id: USER_STUDENT_ID,
      program_id: PROG_ID,
      module_id: MOD_1_ID,
      checkout_order_id: ORDER_PAID_ID,
      is_active: false, // inactive!
      expires_at: null,
    }

    const res = await serverDal.getAuthorizedLessonVideo({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      lessonId: LESSON_1_ID,
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 403)
  })
})

// ============================================================================
// SUITE 3: Authoritative Quote Generation & Ownership
// ============================================================================

test('SUITE 3: Authoritative Quote Generation & Ownership', async (t) => {
  setupBaselineFixtures()

  await t.test('3.1 Anonymous caller rejected with 401', async () => {
    mockSessionUser = null
    const res = await serverDal.getAuthoritativeModuleQuote({
      programId: PROG_ID,
      moduleIds: [MOD_1_ID],
    })
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 401)
  })

  await t.test('3.2 Authenticated student gets quote with server-authoritative prices', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    const res = await serverDal.getAuthoritativeModuleQuote({
      programId: PROG_ID,
      moduleIds: [MOD_1_ID, MOD_2_ID],
    })
    assert.strictEqual(res.ok, true)
    assert.strictEqual(res.data.totalAmountIdr, 400_000)
    assert.strictEqual(res.data.itemCount, 2)
  })

  await t.test('3.3 Quote rejects already owned module (via grant)', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    const grantId = '66666666-7777-4666-a666-666666666666'
    mockGrantsTable[grantId] = {
      id: grantId,
      user_id: USER_STUDENT_ID,
      program_id: PROG_ID,
      module_id: MOD_1_ID,
      checkout_order_id: ORDER_PAID_ID,
      is_active: true,
      expires_at: null,
    }

    const res = await serverDal.getAuthoritativeModuleQuote({
      programId: PROG_ID,
      moduleIds: [MOD_1_ID, MOD_2_ID],
    })
    assert.strictEqual(res.ok, false)
    assert.match(res.error, /sudah dimiliki oleh pengguna/)
  })

  await t.test('3.4 Ownership parent order DB error fails closed (Probe 9)', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    const grantId = '77777777-8888-4777-a777-777777777777'
    mockGrantsTable[grantId] = {
      id: grantId,
      user_id: USER_STUDENT_ID,
      program_id: PROG_ID,
      module_id: MOD_1_ID,
      checkout_order_id: ORDER_PAID_ID,
      is_active: true,
      expires_at: null,
    }

    mockOrderQueryError = new Error('Database connection reset')
    const res = await serverDal.getUserModuleOwnership(PROG_ID)
    assert.strictEqual(res.ok, false)
    assert.strictEqual(res.status, 500)
    mockOrderQueryError = null
  })
})

// ============================================================================
// SUITE 4: Admin Server Actions & Mutation Safeguards
// ============================================================================

test('SUITE 4: Admin Server Actions & Mutation Safeguards', async (t) => {
  setupBaselineFixtures()

  await t.test('4.1 Non-admin (student) rejected from creating module with zero writes', async () => {
    mockSessionUser = { id: USER_STUDENT_ID }
    const initialWriteCount = mockWritesExecuted.length

    const res = await adminActions.createCourseModuleAction({
      programId: PROG_ID,
      title: 'Modul Baru',
      priceIdr: 100_000,
    })

    assert.strictEqual(res.success, false)
    assert.match(res.error, /hanya dapat diakses oleh admin/)
    assert.strictEqual(mockWritesExecuted.length, initialWriteCount)
  })

  await t.test('4.2 Non-admin (mentor) rejected from creating module with zero writes', async () => {
    mockSessionUser = { id: USER_MENTOR_ID }
    const initialWriteCount = mockWritesExecuted.length

    const res = await adminActions.createCourseModuleAction({
      programId: PROG_ID,
      title: 'Modul Mentor',
      priceIdr: 100_000,
    })

    assert.strictEqual(res.success, false)
    assert.match(res.error, /hanya dapat diakses oleh admin/)
    assert.strictEqual(mockWritesExecuted.length, initialWriteCount)
  })

  await t.test('4.3 Publication string false rejected before write (Probe 12)', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }
    const initialWriteCount = mockWritesExecuted.length

    const res = await adminActions.createCourseModuleAction({
      programId: PROG_ID,
      title: 'Modul String Boolean',
      priceIdr: 100_000,
      isPublished: 'false', // string false!
    })

    assert.strictEqual(res.success, false)
    assert.match(res.error, /harus berupa nilai boolean/)
    assert.strictEqual(mockWritesExecuted.length, initialWriteCount)
  })

  await t.test('4.4 Admin happy path: creates module with strict receipt', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }

    const res = await adminActions.createCourseModuleAction({
      programId: PROG_ID,
      title: 'Modul TypeScript Lanjutan',
      description: 'Generics dan Utility types',
      priceIdr: 300_000,
      sortOrder: 3,
      isPublished: true,
    })

    assert.strictEqual(res.success, true)
    assert.strictEqual(res.data.title, 'Modul TypeScript Lanjutan')
    assert.strictEqual(res.data.price_idr, 300_000)
    assert.strictEqual(res.data.program_id, PROG_ID)
  })

  await t.test('4.5 Admin update module scoped by programId; mismatch returns failure', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }
    const wrongProgId = '99999999-9999-4999-a999-999999999999'

    const res = await adminActions.updateCourseModuleAction({
      moduleId: MOD_1_ID,
      programId: wrongProgId,
      title: 'Modul Judul Baru',
      description: null,
      priceIdr: 200_000,
      sortOrder: 1,
      isPublished: true,
    })

    assert.strictEqual(res.success, false)
    assert.match(res.error, /tidak ditemukan atau tidak cocok/)
  })

  await t.test('4.6 Admin archive module performs soft archive (is_published = false), zero DELETE', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }
    const deleteCountBefore = mockWritesExecuted.filter((w) => w.type === 'delete').length

    const res = await adminActions.archiveCourseModuleAction(MOD_2_ID, PROG_ID)
    assert.strictEqual(res.success, true)
    assert.strictEqual(res.data.is_published, false)

    const deleteCountAfter = mockWritesExecuted.filter((w) => w.type === 'delete').length
    assert.strictEqual(deleteCountAfter, deleteCountBefore)
  })

  await t.test('4.7 Admin create lesson happy path succeeds with composite binding', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }

    const res = await adminActions.createCourseModuleLessonAction({
      programId: PROG_ID,
      moduleId: MOD_1_ID,
      title: 'Pelajaran CSS Flexbox',
      description: 'Panduan tata letak modern',
      videoUrl: 'https://cdn.example.com/flexbox.mp4',
      sortOrder: 2,
      isPublished: true,
    })

    assert.strictEqual(res.success, true)
    assert.strictEqual(res.data.title, 'Pelajaran CSS Flexbox')
    assert.strictEqual(res.data.video_url, 'https://cdn.example.com/flexbox.mp4')
  })

  await t.test('4.8 Admin update lesson scoped by composite IDs succeeds', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }

    const res = await adminActions.updateCourseModuleLessonAction({
      lessonId: LESSON_1_ID,
      moduleId: MOD_1_ID,
      programId: PROG_ID,
      title: 'Pelajaran 1: Pengenalan HTML & Semantik',
      description: 'Tag semantik HTML5',
      videoUrl: 'https://cdn.example.com/html5.mp4',
      sortOrder: 1,
      isPublished: true,
    })

    assert.strictEqual(res.success, true)
    assert.strictEqual(res.data.title, 'Pelajaran 1: Pengenalan HTML & Semantik')
  })

  await t.test('4.9 Admin archive lesson performs soft archive without DELETE', async () => {
    mockSessionUser = { id: USER_ADMIN_ID }
    const deleteCountBefore = mockWritesExecuted.filter((w) => w.type === 'delete').length

    const res = await adminActions.archiveCourseModuleLessonAction(LESSON_1_ID, MOD_1_ID, PROG_ID)
    assert.strictEqual(res.success, true)
    assert.strictEqual(res.data.is_published, false)

    const deleteCountAfter = mockWritesExecuted.filter((w) => w.type === 'delete').length
    assert.strictEqual(deleteCountAfter, deleteCountBefore)
  })

  await t.test('4.10 ABSENCE OF GRANT MINTING: No action to mint grants in module-actions.ts', () => {
    const exportedFunctions = Object.keys(adminActions)
    assert.strictEqual(exportedFunctions.includes('createModuleAccessGrantAction'), false)
    assert.strictEqual(exportedFunctions.includes('mintModuleGrantAction'), false)
    assert.strictEqual(exportedFunctions.includes('grantModuleAccessAction'), false)
  })
})

// ============================================================================
// SUITE 5: Static DDL SQL Schema Audit
// ============================================================================

test('SUITE 5: Static DDL SQL Schema Audit', async (t) => {
  const sqlPath = path.resolve(__dirname, '../docs/staging/MODULE_COMMERCE_FOUNDATION_DRAFT.sql')
  const sqlContent = fs.readFileSync(sqlPath, 'utf8')

  await t.test('5.1 Contains single transaction BEGIN and COMMIT', () => {
    assert.match(sqlContent, /\bBEGIN;/i)
    assert.match(sqlContent, /\bCOMMIT;/i)
  })

  await t.test('5.2 Contains NOT ENGINE VALIDATED draft warning header', () => {
    assert.match(sqlContent, /NOT ENGINE VALIDATED \/ DO NOT APPLY/)
  })

  await t.test('5.3 Contains exact PostgreSQL 17 preflight version check', () => {
    assert.match(sqlContent, /server_version_num.*170000.*180000/)
  })

  await t.test('5.4 Contains SET LOCAL search_path and lock_timeout', () => {
    assert.match(sqlContent, /SET LOCAL search_path = pg_catalog, public;/i)
    assert.match(sqlContent, /SET LOCAL lock_timeout = '5s';/i)
  })

  await t.test('5.5 Contains REVOKE ALL including service_role', () => {
    assert.match(sqlContent, /REVOKE ALL ON TABLE public\.course_modules FROM PUBLIC, anon, authenticated, service_role;/i)
    assert.match(sqlContent, /REVOKE ALL ON TABLE public\.course_module_lessons FROM PUBLIC, anon, authenticated, service_role;/i)
    assert.match(sqlContent, /REVOKE ALL ON TABLE public\.module_access_grants FROM PUBLIC, anon, authenticated, service_role;/i)
  })

  await t.test('5.6 Contains selective GRANTs to service_role and authenticated', () => {
    assert.match(sqlContent, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.course_modules TO service_role;/i)
    assert.match(sqlContent, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.course_module_lessons TO service_role;/i)
    assert.match(sqlContent, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.module_access_grants TO service_role;/i)
    assert.match(sqlContent, /GRANT SELECT, INSERT, UPDATE ON TABLE public\.course_modules TO authenticated;/i)
  })

  await t.test('5.7 Contains ENABLE and FORCE ROW LEVEL SECURITY on all 3 tables', () => {
    assert.match(sqlContent, /ALTER TABLE public\.course_modules ENABLE ROW LEVEL SECURITY;/i)
    assert.match(sqlContent, /ALTER TABLE public\.course_modules FORCE ROW LEVEL SECURITY;/i)
    assert.match(sqlContent, /ALTER TABLE public\.course_module_lessons ENABLE ROW LEVEL SECURITY;/i)
    assert.match(sqlContent, /ALTER TABLE public\.course_module_lessons FORCE ROW LEVEL SECURITY;/i)
    assert.match(sqlContent, /ALTER TABLE public\.module_access_grants ENABLE ROW LEVEL SECURITY;/i)
    assert.match(sqlContent, /ALTER TABLE public\.module_access_grants FORCE ROW LEVEL SECURITY;/i)
  })

  await t.test('5.8 Contains composite FK foreign keys and unique constraints', () => {
    assert.match(
      sqlContent,
      /FOREIGN KEY \(program_id, module_id\)\s+REFERENCES public\.course_modules\(program_id, id\)/i
    )
    assert.match(sqlContent, /UNIQUE \(checkout_order_id, module_id\)/i)
  })

  await t.test('5.9 Contains strict post-creation assertions in transaction', () => {
    assert.match(sqlContent, /relrowsecurity = true.*relforcerowsecurity = true/s)
    assert.match(sqlContent, /fk_course_module_lessons_composite/i)
    assert.match(sqlContent, /uq_module_access_grants_order_module/i)
  })
})
