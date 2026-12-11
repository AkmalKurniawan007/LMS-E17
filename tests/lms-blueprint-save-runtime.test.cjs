'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const PROGRAM = 'blueprint-program'
function harness({ action, id, message, syncResult = {success:true,syncedCount:2}, mapped = false, orders = [1,2] } = {}) {
  let cursor = 0, effects = [], syncs = 0, insertions = 0
  const state = [], calls = [], notices = []
  let rows = ['a','b'].map((id,i) => ({ id, program_id:PROGRAM, title:`Sesi ${i+1}`, description:`Deskripsi ${id}`, order_number:orders[i], video_url:'https://video.example/full', isExpanded:true }))
  const React = {
    use:()=>({programId:PROGRAM}),
    useState(initial) {const n=cursor++; if(!(n in state))state[n]=initial; return [state[n],value=>{state[n]=typeof value==='function'?value(state[n]):value}]},
    useEffect(fn) {if (!effects.length && !state.booted) { effects=[fn]; state.booted=true }},
    createElement:(type,props,...children)=>({type,props:props??{},children}),
  }
  const client = { from(table) {
    let kind, payload
    const filters=[]
    const chain={
      select:()=>chain,order:()=>chain,eq:(key,value)=>{filters.push(row=>row[key]===value);return chain},
      in:(key,values)=>{filters.push(row=>values.includes(row[key]));return chain},
      update:p=>{kind='update';payload=p;return chain},insert:p=>{kind='insert';payload=p;return chain},delete:()=>{kind='delete';return chain},
      single:async()=>read(true),maybeSingle:async()=>read(true),then:(resolve,reject)=>Promise.resolve(read()).then(resolve,reject),
    }
    function read(single) {
      if(table==='programs')return {data:{id:PROGRAM,name:'Program'},error:null}
      if(table==='marketing_programs')return {data:mapped?{id:'marketing',lms_program_id:PROGRAM}:null,error:null}
      let matching=rows.filter(r=>filters.every(fn=>fn(r)))
      if (kind) {
        calls.push({kind,ids:matching.map(r=>r.id),payload})
        if (kind===action && (!id || matching.some(r=>r.id===id))) return {data:null,error:{message}}
        if (kind==='insert') { matching=[{...payload,id:`new-${++insertions}`}]; rows.push(...matching) }
        if (kind==='update') matching.forEach(r=>Object.assign(r,payload))
        if (kind==='delete') rows=rows.filter(r=>!matching.includes(r))
      }
      const copy=matching.map(row=>({...row}))
      return {data:single?copy[0]??null:copy,error:null}
    }
    return chain
  }}
  const exports={}
  const icons=new Proxy({}, {get:(_,key)=>String(key)})
  const deps={react:React,'next/link':{default:'Link'},'next/navigation':{useRouter:()=>({})},'lucide-react':icons,
    '@/components/ui/button':{Button:'Button'},'@/components/ui/input':{Input:'Input'},'@/utils/supabase/client':{createClient:()=>client},
    '@/app/(lms)/(dashboard)/admin/marketing/program-actions':{syncCurriculumToMarketing:async()=>{syncs++;return syncResult}},}
  const src=fs.readFileSync('src/app/(lms)/(dashboard)/admin/programs/[programId]/page.tsx','utf8')
  vm.runInNewContext(ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {exports,require:name=>deps[name],alert:s=>notices.push(s),confirm:()=>true,console:{warn(){}}})
  return { calls, notices, syncs:()=>syncs, async render() {
    cursor=0;let tree=exports.default({})
    if(effects.length) {effects.splice(0).forEach(fn=>fn());await new Promise(r=>setImmediate(r));cursor=0;tree=exports.default({})}
    return tree
  }}
}
function nodes(n) {return Array.isArray(n)?n.flatMap(nodes):n?.children?[n,...n.children.flatMap(nodes)]:[]}
function text(n) {return Array.isArray(n)?n.map(text).join(''):typeof n==='string'?n:n?.children?text(n.children):''}
function button(tree,label) {return nodes(tree).find(n=>n.type==='Button'&&text(n).includes(label))}
function save(tree) {return button(tree,'Simpan Perubahan').props.onClick()}

test('blueprint baseline saves and syncs both scoped rows',async()=>{
  const h=harness({mapped:true})
  await save(await h.render())
  assert.equal(h.calls.length,2)
  assert.equal(h.syncs(),1)
  assert.match(h.notices.join(' '),/berhasil disimpan/i)
})
test('failed linked Full update stops before autosync and retains edited input',async()=>{
  const h=harness({action:'update',id:'b',message:'Video Full yang terhubung harus valid',mapped:true})
  let tree=await h.render()
  const input=nodes(tree).find(n=>n.props.value==='https://video.example/full')
  input.props.onChange({target:{value:' '}})
  await save(await h.render())
  assert.equal(h.syncs(),0)
  assert.match(h.notices.join(' '),/sebagian.*Video Full/i)
  tree=await h.render()
  assert.ok(nodes(tree).some(n=>n.props.value===' '))
})
test('failed FK deletion or insert is surfaced rather than reported saved',async()=>{
  const h=harness({action:'delete',message:'foreign key restriction',mapped:true})
  let tree=await h.render()
  nodes(tree).find(n=>n.type==='Button' && n.children.some(child=>child?.type==='Trash2')).props.onClick()
  await save(await h.render())
  assert.deepEqual(h.calls.map(c=>c.kind),['delete'])
  assert.match(h.notices.join(' '),/foreign key restriction/i)
  const i=harness({action:'insert',message:'insert blocked',mapped:true})
  tree=await i.render()
  button(tree,'Tambah Sesi').props.onClick()
  await save(await i.render())
  assert.match(i.notices.join(' '),/sebagian.*insert blocked/i)
  assert.equal(i.syncs(),0)
})
test('successful writes followed by failed autosync are not reported as full success',async()=>{
  const h=harness({mapped:true,syncResult:{success:false,error:'guarded sync refused'}})
  await save(await h.render())
  assert.match(h.notices.join(' '),/tersimpan.*sinkronisasi.*guarded sync refused/i)
  assert.doesNotMatch(h.notices.join(' '),/berhasil disimpan!/i)
})
test('save renumbers sessions 1..n so a gap or a new session never duplicates order numbers',async()=>{
  const h=harness({orders:[1,3]})
  let tree=await h.render()
  button(tree,'Tambah Sesi').props.onClick()
  await save(await h.render())
  const orders=h.calls.filter(c=>c.kind==='update'||c.kind==='insert').map(c=>c.payload.order_number)
  assert.deepEqual(orders,[1,2,3])
})
