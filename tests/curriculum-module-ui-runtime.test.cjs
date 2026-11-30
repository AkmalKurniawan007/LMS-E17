'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const P = 'program', S = 'session', A = 'module-a', B = 'module-b'
const source = { id:S, program_id:P, title:'Sesi pertama', video_url:'https://video.example/full' }
const makeModule = (id, published = true, lessons = []) => ({ id, program_id:P, title:id, is_published:published, lessons })
const linked = (published = false) => ({ id:'linked', curriculum_source_id:S, module_id:A, title:'Sesi pertama', is_published:published, updated_at:'2026-11-28T00:00:00Z', video_url:null, sort_order:0 })

function harness(component, props, overrides = {}) {
  const calls = [], messages = [], slots = [], effects = []
  let cursor = 0
  const React = {
    useState(initial) {
      const n = cursor++
      if (!(n in slots)) slots[n] = typeof initial === 'function' ? initial() : initial
      return [slots[n], value => { slots[n] = typeof value === 'function' ? value(slots[n]) : value }]
    },
    useRef(initial) {
      const n = cursor++
      return slots[n] ??= { current:initial }
    },
    useCallback(cb, deps) {
      const n = cursor++
      if (!slots[n] || deps.some((d,i) => d !== slots[n].deps[i])) slots[n] = { deps, cb }
      return slots[n].cb
    },
    useEffect(cb, deps) {
      const n = cursor++
      if (!slots[n] || deps.some((d,i) => d !== slots[n][i])) effects.push(cb)
      slots[n] = deps
    },
    createElement(type, props, ...children) { return { type, props:props ?? {}, children } },
  }
  const nullSuccess = async () => ({ success:true })
  const getModules = async () => ({ success:true, data:[makeModule(A),makeModule(B)] })
  const setModule = async input => { calls.push(['placement',JSON.parse(JSON.stringify(input))]); return { success:true, data:{} } }
  const update = async (id,input) => { calls.push(['update',id,JSON.parse(JSON.stringify(input))]); return { success:false,error:'Video Full masih terhubung' } }
  const remove = async id => { calls.push(['delete',id]); return { success:false,error:'Lepaskan penempatan terlebih dulu' } }
  const exports = {}
  const icons = new Proxy({}, { get:(_, k) => String(k) })
  const modules = { getProgramModulesForAdminAction:overrides.load ?? getModules, setCurriculumModuleAction:overrides.place ?? setModule,
    updateCourseModuleLessonAction:overrides.lesson ?? (async input => { calls.push(['lesson',input]); return { success:true,data:{ title:input.title } } }) }
  const Button = 'Button'
  const confirm = text => { messages.push(text); return overrides.confirm ?? true }
  const globals = { React, Button, console, setTimeout:()=>0, window:{confirm}, confirm, alert:confirm, ...modules,
    addCurriculumItem:nullSuccess, updateCurriculumItem:overrides.update ?? update, deleteCurriculumItem:remove,
    syncMarketingCurriculumWithLms:nullSuccess, exports,
    require:name => name==='react' ? React : name==='lucide-react' ? icons : name.endsWith('module-actions') ? modules : { Button },
  }
  const isCurriculum = component === 'CurriculumEditor'
  const path = isCurriculum ? 'src/app/(lms)/(dashboard)/admin/marketing/programs/page.tsx' : 'src/components/admin/ModuleCurriculumEditor.tsx'
  let code = fs.readFileSync(path,'utf8')
  if (isCurriculum) {
    const ast = ts.createSourceFile(path,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
    code = 'export ' + ast.statements.find(s => s.name?.text === component).getText(ast)
    for (const name of ['RefreshCw','Loader2','Save','Plus','CheckCircle2','Clock','Video','PlayCircle','Trash2','AlertCircle']) globals[name] = name
  }
  vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,globals)
  return { calls, messages, props, async render() {
    cursor=0
    let tree=exports[component](props)
    if (effects.length) {
      for (const effect of effects.splice(0)) await effect()
      await new Promise(resolve => setImmediate(resolve))
      cursor=0
      tree=exports[component](props)
    }
    return tree
  } }
}
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes)
  return node?.children ? [node,...node.children.flatMap(nodes)] : []
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join('')
  return typeof node==='string' ? node : node?.children ? text(node.children) : ''
}
function button(tree,name) { return nodes(tree).find(n => n.type==='Button' && text(n).trim()===name) }
function select(tree) { return nodes(tree).find(n => n.type==='select') }
function curriculum(overrides, items=[source]) { return harness('CurriculumEditor',{ items, programId:P, active:true, onRefresh:async()=>{} },overrides) }

test('curriculum options are dynamic; selecting a module does not write until pressing Simpan modul', async () => {
  for (const count of [0,2,4]) {
    const ui=curriculum({load:async()=>({success:true,data:Array.from({length:count},(_,i)=>makeModule('m'+i))})})
    let tree=await ui.render()
    const choice=select(tree)
    assert.ok(choice)
    assert.deepEqual(Array.from(nodes(choice).filter(n=>n.type==='option'), n=>n.props.value),['',...Array.from({length:count},(_,i)=>'m'+i)])
    if (!count) { assert.ok(button(tree,'Simpan modul').props.disabled); continue }
    choice.props.onChange({target:{value:'m1'}})
    assert.deepEqual(ui.calls,[])
    tree=await ui.render()
    await button(tree,'Simpan modul').props.onClick()
    assert.deepEqual(ui.calls,[['placement',{programId:P,curriculumId:S,moduleId:'m1',expected:null,targetPublished:true,confirmPublished:false}]])
  }
})

test('published moves and detach warn about old buyers, draft moves skip confirmation, and cancel writes nothing', async () => {
  for (const [published,confirm,target] of [[true,false,B],[true,true,B],[true,true,''],[false,true,B]]) {
    const lesson=linked(published)
    const ui=curriculum({confirm,load:async()=>({success:true,data:[makeModule(A,false,[lesson]),makeModule(B,false)]})})
    let tree=await ui.render()
    assert.equal(select(tree).props.value,A)
    select(tree).props.onChange({target:{value:target}})
    tree=await ui.render()
    await button(tree,'Simpan modul').props.onClick()
    if (published) {
      assert.match(ui.messages[0], /module-a/)
      assert.match(ui.messages[0], /pembeli/i)
      if (target) assert.match(ui.messages[0], /module-b.*draf/is)
    } else assert.equal(ui.messages.length,0)
    assert.equal(ui.calls.length,confirm ? 1 : 0)
    if (confirm) assert.equal(ui.calls[0][1].confirmPublished,published)
  }
})

test('load, placement, bulk save, and delete failures do not appear successful or discard edits', async () => {
  const unavailable=curriculum({load:async()=>({success:false,error:'DB daftar gagal'})})
  const unavailableTree=await unavailable.render()
  assert.match(text(unavailableTree),/DB daftar gagal/)
  assert.equal(select(unavailableTree),undefined)
  const ui=curriculum({place:async()=>({success:false,error:'Penempatan telah berubah'})})
  let tree=await ui.render()
  nodes(tree).find(n=>n.type==='input' && n.props.value===source.title).props.onChange({target:{value:'edit lokal'}})
  select(tree).props.onChange({target:{value:A}})
  tree=await ui.render()
  await button(tree,'Simpan modul').props.onClick()
  tree=await ui.render()
  assert.match(text(tree),/Penempatan telah berubah/)
  assert.ok(nodes(tree).some(n=>n.type==='input' && n.props.value==='edit lokal'))
  await button(tree,'Simpan Semua').props.onClick()
  tree=await ui.render()
  assert.match(text(tree),/Video Full masih terhubung/)
  assert.equal(button(tree,'Tersimpan'),undefined)
  await nodes(tree).find(n=>n.props.title==='Hapus sesi').props.onClick()
  assert.match(text(await ui.render()),/Lepaskan penempatan terlebih dulu/)
})

test('unsaved full video is not eligible, preview never makes the session eligible', async () => {
  const ui=curriculum({},[{...source,video_url:null,preview_video_url:'https://video.example/preview'}])
  let tree=await ui.render()
  assert.equal(select(tree),undefined)
  nodes(tree).find(n=>n.type==='input' && n.props.className?.includes('font-mono') && n.props.value==='').props.onChange({target:{value:source.video_url}})
  tree=await ui.render()
  assert.match(text(tree),/Simpan.*Kurikulum/i)
  assert.equal(select(tree),undefined)
})

test('saved Full becomes eligible and later placement reload preserves an unrelated local edit', async () => {
  let lessons=[]
  const noFull={...source,video_url:null}
  const second={...source,id:'second',title:'Sesi kedua'}
  const ui=curriculum({
    load:async()=>({success:true,data:[makeModule(A,true,lessons)]}),
    update:async(id,patch)=>{
      assert.equal(id,S)
      assert.equal(patch.videoUrl,source.video_url)
      return {success:true}
    },
    place:async()=>{ lessons=[linked()]; return {success:true} },
  },[noFull,second])
  ui.props.onRefresh=async()=>{ ui.props.items=[source,{...second}] }
  const epoch={current:0}
  ui.props.moduleEpoch=epoch
  ui.props.moduleRevision=0
  ui.props.onModulesChanged=()=>{ui.props.moduleRevision=++epoch.current}
  let tree=await ui.render()
  nodes(tree).find(n=>n.type==='input' && n.props.className?.includes('font-mono') && n.props.value==='').props.onChange({target:{value:source.video_url}})
  tree=await ui.render()
  assert.equal(nodes(tree).filter(n=>n.type==='select').length,1)
  await button(tree,'Simpan Semua').props.onClick()
  tree=await ui.render()
  assert.equal(nodes(tree).filter(n=>n.type==='select').length,2)
  nodes(tree).find(n=>n.type==='input' && n.props.value===second.title).props.onChange({target:{value:'perubahan belum tersimpan'}})
  select(tree).props.onChange({target:{value:A}})
  tree=await ui.render()
  await button(tree,'Simpan modul').props.onClick()
  assert.equal(epoch.current,1)
  tree=await ui.render()
  assert.equal(select(tree).props.value,A)
  assert.match(text(tree),/Penempatan modul tersimpan/)
  assert.ok(nodes(tree).some(n=>n.props.value==='perubahan belum tersimpan'))
})

test('returning to modules reloads placement without clearing a manual video draft', async () => {
  let lessons=[]
  const ui=harness('ModuleCurriculumEditor',{programId:P,active:true},{load:async()=>({success:true,data:[makeModule(A,true,lessons)]})})
  let tree=await ui.render()
  button(tree,'Tambah Video').props.onClick()
  tree=await ui.render()
  nodes(tree).find(n=>n.type==='input' && n.props.type==='url').props.onChange({target:{value:'https://video.example/manual-draft'}})
  ui.props.active=false
  await ui.render()
  lessons=[linked()]
  ui.props.active=true
  tree=await ui.render()
  assert.match(text(tree),/Dari Kurikulum/)
  assert.equal(nodes(tree).find(n=>n.type==='input' && n.props.type==='url').props.value,'https://video.example/manual-draft')
})

test('module view reloads shared invalidation and rejects an older in-flight response', async () => {
  let finishOld
  let loads=0
  const moduleEpoch={current:0}
  const ui=harness('ModuleCurriculumEditor',{programId:P,active:true,moduleEpoch,moduleRevision:0},{load:()=>{
    if (++loads===1) return new Promise(resolve=>{finishOld=resolve})
    return Promise.resolve({success:true,data:[makeModule(B,true,[{...linked(),module_id:B}])]})
  }})
  await ui.render()
  moduleEpoch.current=1
  ui.props.moduleRevision=1
  let tree=await ui.render()
  assert.match(text(tree),/Dari Kurikulum/)
  finishOld({success:true,data:[makeModule(A)]})
  await new Promise(resolve=>setImmediate(resolve))
  tree=await ui.render()
  assert.match(text(tree),/Dari Kurikulum/)
  assert.equal(loads,2)
})

test('stale linked edit is invalidated when same lesson ID moves and the new module is published', async () => {
  let rows=[makeModule(A,true,[linked(true)]),makeModule(B,false)]
  const ui=harness('ModuleCurriculumEditor',{programId:P,active:true},{load:async()=>({success:true,data:rows})})
  let tree=await ui.render()
  nodes(tree).find(n=>n.props.title==='Edit Video').props.onClick()
  tree=await ui.render()
  assert.ok(button(tree,'Simpan'))
  ui.props.active=false
  await ui.render()
  rows=[makeModule(A),makeModule(B,true,[{...linked(false),module_id:B,updated_at:'2026-11-28T00:01:00Z'}])]
  ui.props.active=true
  tree=await ui.render()
  assert.equal(button(tree,'Simpan'),undefined)
  assert.match(text(tree),/berubah/i)
  assert.equal(ui.calls.length,0)
})

test('module editor identifies linked rows and keeps publication and manual Add Video', async () => {
  const manual={...linked(),id:'manual',curriculum_source_id:null,title:'Manual',video_url:'https://video.example/manual'}
  const ui=harness('ModuleCurriculumEditor',{programId:P},{load:async()=>({success:true,data:[makeModule(A,true,[linked(),manual])]})})
  let tree=await ui.render()
  assert.match(text(tree),/Dari Kurikulum/)
  assert.ok(button(tree,'Tambah Video'))
  assert.equal(nodes(tree).filter(n=>n.props.title==='Arsipkan Video').length,1)
  nodes(tree).find(n=>n.props.title==='Edit Video').props.onClick()
  tree=await ui.render()
  assert.equal(nodes(tree).filter(n=>n.type==='input' && n.props.type==='url').length,0)
  nodes(tree).find(n=>n.type==='input' && n.props.type==='checkbox').props.onChange({target:{checked:true}})
  tree=await ui.render()
  await button(tree,'Simpan').props.onClick()
  assert.equal(ui.calls[0][1].isPublished,true)
  assert.equal(ui.calls[0][1].videoUrl,null)
  assert.equal(ui.calls[0][1].moduleId,A)
  assert.equal(ui.calls[0][1].expectedLinked.updated_at,linked().updated_at)
  assert.equal(ui.calls[0][1].expectedLinked.is_published,false)
  tree=await ui.render()
  nodes(tree).filter(n=>n.props.title==='Edit Video')[1].props.onClick()
  tree=await ui.render()
  assert.equal(nodes(tree).find(n=>n.type==='input' && n.props.type==='url').props.value,manual.video_url)
})

const second = { ...source, id:'second', title:'Sesi kedua', video_url:'https://video.example/second' }
const linkedSecond = (published = false) => ({ ...linked(published), id:'linked2', curriculum_source_id:'second', title:'Sesi kedua' })
const selects = tree => nodes(tree).filter(n => n.type==='select')
async function pick(ui, picks) {
  let tree = await ui.render()
  picks.forEach((value, i) => { if (value !== undefined) selects(tree)[i].props.onChange({ target:{ value } }) })
  return ui.render()
}
const placements = ui => ui.calls.filter(c => c[0]==='placement').map(c => c[1])

test('Simpan Semua is enabled by a module selection alone and does not call the curriculum update', async () => {
  const ui = curriculum({}, [source, second])
  let tree = await ui.render()
  assert.ok(button(tree,'Simpan Semua').props.disabled)
  tree = await pick(ui, [B])
  assert.ok(!button(tree,'Simpan Semua').props.disabled)
  await button(tree,'Simpan Semua').props.onClick()
  assert.deepEqual(ui.calls.map(c => c[0]), ['placement'])
})

test('Simpan Semua saves curriculum fields first, then every draft selection sequentially, and refreshes modules once', async () => {
  let refreshes = 0
  const ui = curriculum({ update:async (id,input) => { ui.calls.push(['update',id,input]); return { success:true } } }, [source, second])
  ui.props.onModulesChanged = () => { refreshes++ }
  let tree = await ui.render()
  nodes(tree).find(n => n.type==='input' && n.props.value===source.title).props.onChange({ target:{ value:'Judul baru' } })
  tree = await pick(ui, [A, B])
  await button(tree,'Simpan Semua').props.onClick()
  assert.deepEqual(ui.calls.map(c => c[0]), ['update','placement','placement'])
  assert.deepEqual(placements(ui).map(p => [p.curriculumId,p.moduleId,p.confirmPublished,p.expected]), [[S,A,false,null],['second',B,false,null]])
  assert.equal(ui.messages.length, 0)
  assert.equal(refreshes, 1)
  tree = await ui.render()
  assert.ok(button(tree,'Tersimpan'))
})

test('curriculum save failure stops Simpan Semua before any placement', async () => {
  const ui = curriculum({}, [source, second])
  let tree = await ui.render()
  nodes(tree).find(n => n.type==='input' && n.props.value===source.title).props.onChange({ target:{ value:'Judul baru' } })
  tree = await pick(ui, [A, B])
  await button(tree,'Simpan Semua').props.onClick()
  assert.deepEqual(ui.calls.map(c => c[0]), ['update'])
  tree = await ui.render()
  assert.match(text(tree), /Video Full masih terhubung/)
  assert.equal(selects(tree)[0].props.value, A)
})

test('published moves show one combined confirmation; cancel writes nothing, confirm flags only published rows', async () => {
  const data = [makeModule(A,true,[linked(true),linkedSecond(false)]), makeModule(B,true)]
  for (const confirm of [false,true]) {
    const ui = curriculum({ confirm, load:async()=>({ success:true, data }), update:async () => { ui.calls.push(['update']); return { success:true } } }, [source, second])
    let tree = await ui.render()
    nodes(tree).find(n => n.type==='input' && n.props.value===source.title).props.onChange({ target:{ value:'Judul baru' } })
    tree = await pick(ui, [B,B])
    await button(tree,'Simpan Semua').props.onClick()
    assert.equal(ui.messages.length, 1)
    assert.match(ui.messages[0], /Judul baru/)
    assert.match(ui.messages[0], /module-a/)
    assert.match(ui.messages[0], /module-b/)
    assert.match(ui.messages[0], /pembeli/i)
    assert.doesNotMatch(ui.messages[0], /Sesi kedua/)
    if (!confirm) assert.equal(ui.calls.length, 0)
    else {
      assert.deepEqual(ui.calls.map(c => c[0]), ['update','placement','placement'])
      assert.deepEqual(placements(ui).map(p => [p.curriculumId,p.confirmPublished]), [[S,true],['second',false]])
    }
  }
})

test('partial placement failure keeps successes, lists failures with errors, keeps the failed selection and offers reload', async () => {
  let loads = 0
  const ui = curriculum({
    load:async () => { loads++; return { success:true, data:[makeModule(A),makeModule(B)] } },
    place:async input => { ui.calls.push(['placement',input]); return input.curriculumId==='second' ? { success:false, error:'Penempatan telah berubah' } : { success:true } },
  }, [source, second])
  let refreshes = 0
  ui.props.onModulesChanged = () => { refreshes++ }
  let tree = await pick(ui, [A, B])
  await button(tree,'Simpan Semua').props.onClick()
  assert.equal(placements(ui).length, 2)
  tree = await ui.render()
  assert.match(text(tree), /Sesi kedua/)
  assert.match(text(tree), /Penempatan telah berubah/)
  assert.doesNotMatch(text(tree), /Sesi pertama:/)
  assert.equal(button(tree,'Tersimpan'), undefined)
  assert.equal(selects(tree)[1].props.value, B)
  assert.equal(selects(tree)[0].props.value, '')
  assert.ok(nodes(tree).some(n => n.type==='button' && /Muat ulang modul/.test(text(n))))
  assert.equal(refreshes, 1)
})

test('per-session Simpan modul still places a single session', async () => {
  const ui = curriculum({}, [source, second])
  const tree = await pick(ui, [A])
  await nodes(tree).filter(n => n.type==='Button' && text(n).trim()==='Simpan modul')[0].props.onClick()
  assert.deepEqual(placements(ui).map(p => [p.curriculumId,p.moduleId]), [[S,A]])
})

const draftLinked = { ...linked(false), id:'dl', title:'Draf terhubung', description:'d1', sort_order:3 }
const draftManual = { ...linked(false), id:'dm', curriculum_source_id:null, title:'Draf manual', description:null, video_url:'https://video.example/m', sort_order:1, updated_at:'x' }
const liveManual = { ...draftManual, id:'live', title:'Sudah terbit', is_published:true }
const bulkBtn = tree => nodes(tree).find(n => n.type==='Button' && /Terbitkan semua video/.test(text(n)))
const bulkUi = (lessons, extra={}, published=true) => harness('ModuleCurriculumEditor',{programId:P,active:true},{load:async()=>({success:true,data:[makeModule(A,published,lessons)]}),...extra})

test('Terbitkan semua video is hidden for draft modules and when no drafts exist', async () => {
  assert.equal(bulkBtn(await bulkUi([draftLinked],{},false).render()), undefined)
  assert.equal(bulkBtn(await bulkUi([liveManual]).render()), undefined)
  const tree = await bulkUi([draftLinked,draftManual,liveManual]).render()
  assert.match(text(bulkBtn(tree)), /Terbitkan semua video \(2\)/)
})

test('Terbitkan semua video: cancel writes nothing', async () => {
  const ui = bulkUi([draftLinked,draftManual],{confirm:false})
  await bulkBtn(await ui.render()).props.onClick()
  assert.equal(ui.messages.length,1)
  assert.match(ui.messages[0],/module-a/); assert.match(ui.messages[0],/2/); assert.match(ui.messages[0],/pembeli/i)
  assert.equal(ui.calls.length,0)
})

test('Terbitkan semua video publishes only drafts in order with correct payloads and reloads once', async () => {
  let refreshes=0
  const ui = bulkUi([draftLinked,liveManual,draftManual])
  ui.props.onModulesChanged=()=>{refreshes++}
  await bulkBtn(await ui.render()).props.onClick()
  assert.deepEqual(ui.calls.map(c=>c[1].lessonId),['dl','dm'])
  const [l,m]=ui.calls.map(c=>JSON.parse(JSON.stringify(c[1])))
  assert.deepEqual(l,{lessonId:'dl',moduleId:A,programId:P,title:'Draf terhubung',description:'d1',videoUrl:null,expectedLinked:{updated_at:linked().updated_at,is_published:false},sortOrder:3,isPublished:true})
  assert.deepEqual(m,{lessonId:'dm',moduleId:A,programId:P,title:'Draf manual',description:null,videoUrl:'https://video.example/m',sortOrder:1,isPublished:true})
  assert.equal(refreshes,1)
  assert.match(text(await ui.render()),/berhasil/i)
})

test('Terbitkan semua video partial failure lists failures, keeps successes, no full success', async () => {
  let refreshes=0
  const ui = bulkUi([draftLinked,draftManual],{lesson:async input=>{ ui.calls.push(['lesson',input]); return input.lessonId==='dl'?{success:false,error:'Data berubah'}:{success:true,data:{title:input.title}} }})
  ui.props.onModulesChanged=()=>{refreshes++}
  await bulkBtn(await ui.render()).props.onClick()
  assert.equal(ui.calls.length,2)
  const tree=await ui.render()
  assert.match(text(tree),/Draf terhubung.*Data berubah/)
  assert.doesNotMatch(text(tree),/Semua video .*berhasil/i)
  assert.ok(nodes(tree).some(n=>n.type==='button' && /Muat ulang/.test(text(n))))
  assert.equal(refreshes,1)
})

test('Terbitkan semua video disables module controls while running; pencil flow unchanged', async () => {
  let release
  const ui = bulkUi([draftManual],{lesson:input=>new Promise(r=>{ui.calls.push(['lesson',input]);release=()=>r({success:true,data:{title:input.title}})})})
  const run = bulkBtn(await ui.render()).props.onClick()
  const tree = await ui.render()
  assert.ok(bulkBtn(tree).props.disabled)
  assert.ok(nodes(tree).find(n=>n.props.title==='Edit Video').props.disabled)
  release(); await run
  const ui2 = bulkUi([draftManual])
  let t2 = await ui2.render()
  nodes(t2).find(n=>n.props.title==='Edit Video').props.onClick()
  t2 = await ui2.render()
  nodes(t2).find(n=>n.type==='input' && n.props.type==='checkbox').props.onChange({target:{checked:true}})
  await button(await ui2.render(),'Simpan').props.onClick()
  assert.equal(ui2.calls.length,1); assert.equal(ui2.calls[0][1].isPublished,true)
})
