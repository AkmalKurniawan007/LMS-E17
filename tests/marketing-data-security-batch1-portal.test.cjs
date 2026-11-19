// Execute the actual client component with deterministic hooks and deferred actions.
// This tests stale responses, not merely source-string presence.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};

test('portal never renders an old lesson/program URL after selection or late response',async()=>{
 const states=[],effects=[];let cursor=0,queued=[],tree;
 const requests=[],catalogQueries=[];
 const jsx=(type,props)=>({type,props:props||{}});
 const react={__esModule:true,useState(initial){const i=cursor++;if(!(i in states))states[i]=initial;return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value}]},useEffect(fn,deps){const i=cursor++;const old=effects[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()}})}};
 const catalog={select(fields){catalogQueries.push(fields);return this},eq(){return this},order(){return Promise.resolve({data:[{id:'canonical-program-a',name:'A'},{id:'canonical-program-b',name:'B'}],error:null})}};
 const actions={fetchLearnerSyllabusAction(id){return Promise.resolve({ok:true,data:{program:{id},modules:[],curriculumItems:[{id:'lesson-a',title:'A',isLocked:false,duration:'1'},{id:'lesson-b',title:'B',isLocked:false,duration:'2'}]}})},fetchAuthorizedVideoAction(params){const d=deferred();requests.push({params,...d});return d.promise}};
 const source=fs.readFileSync('src/app/(lms)/(dashboard)/siswa/video/page.tsx','utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const exports={};vm.runInNewContext(compiled,{exports,URL,console,require(id){if(id==='react')return react;if(id==='react/jsx-runtime')return {jsx,jsxs:jsx};if(id==='next/link')return {__esModule:true,default:'a'};if(id==='@/utils/supabase/client')return {createClient:()=>({from(table){assert.equal(table,'marketing_programs');return catalog}})};if(id.endsWith('/actions'))return actions;throw Error('Unexpected import: '+id)}});
 function render(){cursor=0;queued=[];tree=exports.default();const todo=queued;queued=[];todo.forEach(f=>f());return tree}
 function all(node){if(Array.isArray(node))return node.flatMap(all);if(!node||typeof node!=='object')return [];return [node,...all(node.props?.children)]}
 function find(type){return all(tree).filter(n=>n.type===type)}
 function chooseLesson(index){find('button')[index].props.onClick();render()}
 render();await tick();render();await tick();render();
 assert.deepEqual(catalogQueries,['id, name']);
 chooseLesson(0);assert.equal(requests.length,1);assert.equal(requests[0].params.programId,'canonical-program-a');
 chooseLesson(1);assert.equal(requests.length,2);
 requests[0].resolve({ok:true,data:{videoUrl:'https://private.test/STALE-A'}});await tick();render();assert.equal(find('iframe').length,0);
 requests[1].resolve({ok:true,data:{videoUrl:'https://private.test/CURRENT-B'}});await tick();render();assert.equal(find('iframe')[0].props.src,'https://private.test/CURRENT-B');
 chooseLesson(0);assert.equal(find('iframe').length,0,'clear current URL immediately on lesson selection');
 find('select')[0].props.onChange({target:{value:'canonical-program-b'}});render();await tick();render();
 requests[2].resolve({ok:true,data:{videoUrl:'https://private.test/OLD-PROGRAM'}});await tick();render();assert.equal(find('iframe').length,0,'late response from old program suppressed');
 chooseLesson(0);assert.equal(requests.at(-1).params.programId,'canonical-program-b');
 requests.at(-1).resolve({ok:false,error:'Expired access'});await tick();render();assert.equal(find('iframe').length,0,'fresh per-lesson denial cannot reuse old URL');
 for(const unsafe of ['javascript:alert(1)','data:text/html,unsafe','https://user:password@example.test/video']){
  chooseLesson(1);requests.at(-1).resolve({ok:true,data:{videoUrl:unsafe}});await tick();render();
  assert.equal(find('iframe').length,0,'unsafe legacy URL must not become an iframe source');
 }

});
