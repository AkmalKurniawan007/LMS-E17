'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const P = '11111111-1111-4111-a111-111111111111'
const M = '22222222-2222-4222-a222-222222222222'
const L = '33333333-3333-4333-a333-333333333333'
const U = '44444444-4444-4444-a444-444444444444'
function load(file, deps) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }}).outputText, { exports, require: name => deps[name], URL, console, Map, Set, Date })
  return exports
}
const domain = load('src/lib/module-commerce.ts', {})
function setup(options = {}) {
  const calls = [], paths = []
  const module = { id:M, program_id:P, title:'Module', description:null, price_idr:150000, sort_order:0, is_published:false, created_at:'2026-11-13T00:00:00Z', updated_at:'2026-11-13T00:00:00Z' }
  const lesson = { ...module, id:L, module_id:M, video_url:'https://example.test/video' }; delete lesson.price_idr
  const client = {
    auth: { getUser: async () => options.auth ?? { data:{ user: options.anonymous ? null : { id:U, user_metadata:{role:'admin'} } }, error:null } },
    from(table) {
      if (table !== 'users') throw new Error('permission denied for table ' + table)
      const chain = { select:()=>chain, eq:()=>chain, maybeSingle:async()=>options.profile ?? { data:{ id:U, role:options.role === undefined ? 'admin' : options.role }, error:null } }; return chain
    },
    rpc: async (name,args) => { calls.push({ name,args }); return options.receipt !== undefined ? options.receipt : { error:null, data:name.includes('list') ? [{...module, lessons:[lesson]}] : name.includes('lesson') ? lesson : module } },
  }
  const actions = load('src/app/(lms)/(dashboard)/admin/marketing/module-actions.ts', { 'next/cache':{ revalidatePath:p=>paths.push(p) }, '@/utils/supabase/server':{createClient:async()=>client}, '@/lib/module-commerce':domain, '@/lib/module-commerce.server':{} })
  return { actions,calls,paths,module,lesson }
}
const input = { programId:P, title:'Module', priceIdr:150000 }
test('admin module and lesson lifecycle uses RPC despite denied table ACL', async()=>{
  const s=setup()
  for (const result of [await s.actions.createCourseModuleAction(input), await s.actions.updateCourseModuleAction({...input,moduleId:M,sortOrder:0,isPublished:false}), await s.actions.archiveCourseModuleAction(M,P), await s.actions.createCourseModuleLessonAction({programId:P,moduleId:M,title:'Lesson'}), await s.actions.updateCourseModuleLessonAction({programId:P,moduleId:M,lessonId:L,title:'Lesson',sortOrder:0,isPublished:false}), await s.actions.archiveCourseModuleLessonAction(L,M,P), await s.actions.getProgramModulesForAdminAction(P)]) assert.equal(result.success,true, result.error)
  assert.deepEqual(s.calls.map(c=>c.name), ['admin_save_course_module_v1','admin_save_course_module_v1','admin_archive_course_module_v1','admin_save_course_module_lesson_v1','admin_save_course_module_lesson_v1','admin_archive_course_module_lesson_v1','admin_list_course_modules_v1'])
  assert.equal(s.calls[0].args.p_module_id,null)
  assert.equal(s.calls[3].args.p_lesson_id,null)
  assert.equal(s.paths.length,12)
})
test('all privileged actions deny unauth/noncanonical roles and auth/profile error with data before RPC',async()=>{
  for (const options of [{anonymous:true},{role:null},{role:'siswa'},{role:'mentor'},{auth:{data:{user:{id:U}},error:{message:'expired'}}},{profile:{data:{id:U,role:'admin'},error:{message:'failed'}}},{profile:{data:{id:U,role:'admin'}}}]) {
    const s=setup(options)
    const results=[await s.actions.createCourseModuleAction(input),await s.actions.updateCourseModuleAction({...input,moduleId:M,sortOrder:0,isPublished:false}),await s.actions.archiveCourseModuleAction(M,P),await s.actions.createCourseModuleLessonAction({programId:P,moduleId:M,title:'Lesson'}),await s.actions.updateCourseModuleLessonAction({programId:P,moduleId:M,lessonId:L,title:'Lesson',sortOrder:0,isPublished:false}),await s.actions.archiveCourseModuleLessonAction(L,M,P),await s.actions.getProgramModulesForAdminAction(P)]
    assert.ok(results.every(r=>r.success===false)); assert.equal(s.calls.length,0)
  }
})
test('invalid inputs do not call RPC',async()=>{
  const s=setup()
  for(const patch of [{title:''},{priceIdr:0},{priceIdr:1e9+1},{sortOrder:-1},{isPublished:'false'}]) assert.equal((await s.actions.createCourseModuleAction({...input,...patch})).success,false)
  assert.equal((await s.actions.createCourseModuleLessonAction({programId:P,moduleId:M,title:'Lesson',videoUrl:'https://user:pass@example.test'})).success,false)
  assert.equal(s.calls.length,0)
})
test('missing RPC patch is actionable and does not suggest widening table grants',async()=>{
  for(const code of ['42883','PGRST202']) {
    const s=setup({receipt:{data:null,error:{code,message:'function missing'}}})
    const r=await s.actions.createCourseModuleAction(input)
    assert.equal(r.success,false); assert.match(r.error,/admin module database patch required/i); assert.equal(s.paths.length,0)
  }
})
test('malformed, wrong identity, wrong parent, and error-plus-data receipts fail closed',async()=>{
  const baseline=setup()
  for(const receipt of [{data:baseline.module},{error:null,data:null},{error:null,data:[]},{error:null,data:{...baseline.module,id:'bad'}},{error:null,data:{...baseline.module,program_id:U}},{error:null,data:{...baseline.module,id:U}},{error:null,data:{...baseline.module,is_published:'false'}},{error:{message:'failed'},data:baseline.module}]) {
    const s=setup({receipt}); const r=await s.actions.updateCourseModuleAction({...input,moduleId:M,sortOrder:0,isPublished:false})
    assert.equal(r.success,false); assert.equal(s.paths.length,0)
  }
  const s=setup({receipt:{error:null,data:{...baseline.lesson,module_id:U}}})
  assert.equal((await s.actions.archiveCourseModuleLessonAction(L,M,P)).success,false)
})
test('persisted legacy rows remain listable and archivable without relaxing new input limits',async()=>{
  const b=setup()
  for (const price of [0, Number.MAX_SAFE_INTEGER]) {
    const legacy={...b.module,price_idr:price,title:'😀'.repeat(128),description:'x'.repeat(5001),sort_order:-1,is_published:false}
    const lesson={...b.lesson,title:'😀'.repeat(128),description:'x'.repeat(5001),sort_order:-1,video_url:'https://999.999.999.999/video'}
    const listing=setup({receipt:{error:null,data:[{...legacy,lessons:[lesson]}]}})
    assert.equal((await listing.actions.getProgramModulesForAdminAction(P)).success,true)
    const archive=setup({receipt:{error:null,data:legacy}})
    assert.equal((await archive.actions.archiveCourseModuleAction(M,P)).success,true)
    const lessonArchive=setup({receipt:{error:null,data:{...lesson,is_published:false}}})
    assert.equal((await lessonArchive.actions.archiveCourseModuleLessonAction(L,M,P)).success,true)
  }
  const unsafe=setup({receipt:{error:null,data:[{...b.module,price_idr:Number.MAX_SAFE_INTEGER+1,lessons:[]}]}})
  assert.equal((await unsafe.actions.getProgramModulesForAdminAction(P)).success,false)
  const author=setup()
  assert.equal((await author.actions.createCourseModuleAction({...input,priceIdr:0})).success,false)
  assert.equal(author.calls.length,0)
})
test('curriculum placement action binds expected receipt and takes confirmation as a boolean', async () => {
  const updated_at = '2026-11-28T00:01:00.123456Z'
  const prior = { id: U, module_id: L, is_published: true, updated_at }
  const placement = { ...prior, module_id: M }
  const input = { programId: P, curriculumId: U, moduleId: M, expected: prior, targetPublished: true, confirmPublished: true }
  const data = { program_id: P, curriculum_source_id: U, placement }
  const s = setup({ receipt: { error: null, data } })
  assert.equal((await s.actions.setCurriculumModuleAction(input)).success, true)
  assert.equal(s.calls[0].name, 'admin_set_curriculum_module_v1')
  assert.equal(s.calls[0].args.p_expected_updated_at, updated_at)
  assert.equal(s.calls[0].args.p_expected_module_id, L)
  assert.equal(s.calls[0].args.p_confirm_published, true)
  for (const bad of [{ ...input, confirmPublished: 'true' }, { ...input, expected: { ...prior, updated_at: 'bad stamp' } }]) {
    assert.equal((await s.actions.setCurriculumModuleAction(bad)).success, false)
  }
  assert.equal(s.calls.length, 1)
  const wrong = setup({ receipt: { error: null, data: { ...data, placement: { ...placement, module_id: L } } } })
  assert.equal((await wrong.actions.setCurriculumModuleAction(input)).success, false)
  const student = setup({ role: 'siswa' })
  assert.equal((await student.actions.setCurriculumModuleAction(input)).success, false)
  assert.equal(student.calls.length, 0)
})

test('linked edits send the original placement receipt to the guarded RPC', async () => {
  const s = setup()
  const updated_at = '2026-11-28T00:01:00.123456Z'
  const receipt = { ...s.lesson, video_url: null, curriculum_source_id: U, is_published: true }
  const h = setup({ receipt: {error:null,data:receipt} })
  const result = await h.actions.updateCourseModuleLessonAction({ programId:P, moduleId:M, lessonId:L, title:'Linked', sortOrder:0, isPublished:true,
    expectedLinked:{ updated_at, is_published:false } })
  assert.equal(result.success,true)
  assert.equal(h.calls[0].name,'admin_save_linked_curriculum_module_lesson_v1')
  assert.equal(h.calls[0].args.p_expected_updated_at,updated_at)
  assert.equal(h.calls[0].args.p_expected_published,false)
  assert.equal(h.calls[0].args.p_module_id,M)
})

test('admin list rejects duplicate source references and linked rows with a second URL', async () => {
  const b = setup()
  const linked = { ...b.lesson, curriculum_source_id: U, video_url: null }
  const valid = setup({ receipt: { data: [{ ...b.module, lessons: [linked] }], error: null } })
  assert.equal((await valid.actions.getProgramModulesForAdminAction(P)).success, true)
  for (const lessons of [[linked, { ...linked, id: U }], [{ ...linked, video_url: 'https://example.test/second' }], [{ ...linked, curriculum_source_id: 'wrong' }]]) {
    const invalid = setup({ receipt: { data: [{ ...b.module, lessons }], error: null } })
    assert.equal((await invalid.actions.getProgramModulesForAdminAction(P)).success, false)
  }
})

test('admin list validates every nested parent and envelope',async()=>{
  const b=setup()
  for (const receipt of [{data:[]},{error:null,data:null},{error:null,data:[{...b.module,lessons:[{...b.lesson,module_id:U}]}]},{error:null,data:[{...b.module,lessons:[]},{...b.module,lessons:[]}]}]) {
    const s=setup({receipt}); assert.equal((await s.actions.getProgramModulesForAdminAction(P)).success,false)
  }
})
