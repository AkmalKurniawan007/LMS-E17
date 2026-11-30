// Execute the actual client component with deterministic hooks and deferred actions.
// This tests stale responses, not merely source-string presence. The program list is server-owned
// (only owned programs), shows per-program expiry, and every lesson is authorized again on the server.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};

test('portal lists only owned programs with expiry and never renders an old lesson/program URL after selection or late response',async()=>{
 const states=[],effects=[];let cursor=0,queued=[],tree;
 const requests=[],ownedCalls=[];
 const jsx=(type,props)=>({type,props:props||{}});
 const react={__esModule:true,useState(initial){const i=cursor++;if(!(i in states))states[i]=initial;return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value}]},useEffect(fn,deps){const i=cursor++;const old=effects[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()}})}};
 const owned=[
  {programId:'canonical-program-a',slug:'a',name:'A',shortName:'A',status:'active',isAdmin:false,isFullAccess:true,tier:'complete',accessUntil:null,expiredAt:null,modules:[]},
  {programId:'canonical-program-b',slug:'b',name:'B',shortName:'B',status:'active',isAdmin:false,isFullAccess:true,tier:'expert',accessUntil:'2027-01-01T00:00:00Z',expiredAt:null,modules:[]},
  {programId:'canonical-program-c',slug:'c',name:'C',shortName:'C',status:'expired',isAdmin:false,isFullAccess:false,tier:null,accessUntil:null,expiredAt:'2026-10-01T00:00:00Z',modules:[]},
 ];
 const actions={fetchOwnedVideoProgramsAction(){ownedCalls.push(1);return Promise.resolve({ok:true,data:owned})},
  fetchLearnerSyllabusAction(id){return Promise.resolve({ok:true,data:{program:{id},userAccess:{isFullAccess:true,moduleExpiries:{}},modules:[],curriculumItems:[{id:'lesson-a',title:'A',isLocked:false,duration:'1'},{id:'lesson-b',title:'B',isLocked:false,duration:'2'}]}})},
  fetchAuthorizedVideoAction(params){const d=deferred();requests.push({params,...d});return d.promise}};
 const source=fs.readFileSync('src/app/(lms)/(dashboard)/siswa/video/page.tsx','utf8');
 assert.doesNotMatch(source,/marketing_programs|@\/utils\/supabase/,'the page must not enumerate the catalog itself');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const exports={};vm.runInNewContext(compiled,{exports,URL,console,require(id){if(id==='react')return react;if(id==='react/jsx-runtime')return {jsx,jsxs:jsx};if(id==='next/link')return {__esModule:true,default:'a'};if(id==='lucide-react')return new Proxy({},{get:(_,name)=>String(name)});if(id==='@/lib/video-access-expiry')return {formatAccessDate:s=>'D['+s+']'};if(id.endsWith('/actions'))return actions;throw Error('Unexpected import: '+id)}});
 function render(){cursor=0;queued=[];tree=exports.default();const todo=queued;queued=[];todo.forEach(f=>f());return tree}
 function all(node){if(Array.isArray(node))return node.flatMap(all);if(!node||typeof node!=='object')return [];return [node,...all(node.props?.children)]}
 function find(type){return all(tree).filter(n=>n.type===type)}
 function text(node){if(Array.isArray(node))return node.map(text).join('');if(typeof node==='string'||typeof node==='number')return String(node);if(!node||typeof node!=='object')return '';return text(node.props?.children)}
 const PROGRAMS=owned.length;
 function chooseLesson(index){find('button')[PROGRAMS+index].props.onClick();render()}
 function chooseProgram(index){find('button')[index].props.onClick();render()}
 render();await tick();render();await tick();render();
 assert.equal(ownedCalls.length,1);
 const shown=text(tree);
 assert.match(shown,/Akses selamanya/);assert.match(shown,/Akses sampai D\[2027-01-01T00:00:00Z\]/);
 assert.match(shown,/Berakhir D\[2026-10-01T00:00:00Z\]/);
 assert.deepEqual(find('button').slice(0,PROGRAMS).map(b=>text(b).trim().charAt(0)),['A','B','C']);
 chooseLesson(0);assert.equal(requests.length,1);assert.equal(requests[0].params.programId,'canonical-program-a');
 chooseLesson(1);assert.equal(requests.length,2);
 requests[0].resolve({ok:true,data:{videoUrl:'https://private.test/STALE-A'}});await tick();render();assert.equal(find('iframe').length,0);
 requests[1].resolve({ok:true,data:{videoUrl:'https://private.test/CURRENT-B'}});await tick();render();assert.equal(find('iframe')[0].props.src,'https://private.test/CURRENT-B');
 chooseLesson(0);assert.equal(find('iframe').length,0,'clear current URL immediately on lesson selection');
 chooseProgram(1);render();await tick();render();
 requests[2].resolve({ok:true,data:{videoUrl:'https://private.test/OLD-PROGRAM'}});await tick();render();assert.equal(find('iframe').length,0,'late response from old program suppressed');
 chooseLesson(0);assert.equal(requests.at(-1).params.programId,'canonical-program-b');
 requests.at(-1).resolve({ok:false,error:'Masa akses video Anda telah berakhir pada 1 Oktober 2026.'});await tick();render();assert.equal(find('iframe').length,0,'fresh per-lesson denial cannot reuse old URL');
 assert.match(text(tree),/Masa akses video Anda telah berakhir pada 1 Oktober 2026\./,'server expiry message is shown');
 for(const unsafe of ['javascript:alert(1)','data:text/html,unsafe','https://user:password@example.test/video']){
  chooseLesson(1);requests.at(-1).resolve({ok:true,data:{videoUrl:unsafe}});await tick();render();
  assert.equal(find('iframe').length,0,'unsafe legacy URL must not become an iframe source');
 }
 chooseProgram(2);render();await tick();render();
 assert.match(text(tree),/Masa akses video Anda telah berakhir pada D\[2026-10-01T00:00:00Z\]\./,'expired program shows the clear banner');
});

test('owned-program list failure and empty list never fall back to enumerating programs',async()=>{
 const states=[],effects=[];let cursor=0,queued=[],tree;const jsx=(type,props)=>({type,props:props||{}});
 const react={__esModule:true,useState(initial){const i=cursor++;if(!(i in states))states[i]=initial;return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value}]},useEffect(fn,deps){const i=cursor++;const old=effects[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()}})}};
 let reply={ok:false,error:'Unauthorized: Sesi tidak ditemukan atau kedaluwarsa',status:401};let syllabusCalls=0;
 const actions={fetchOwnedVideoProgramsAction:()=>Promise.resolve(reply),fetchLearnerSyllabusAction(){syllabusCalls++;return Promise.resolve({ok:false,error:'x'})},fetchAuthorizedVideoAction(){throw Error('no playback without a program')}};
 const compiled=ts.transpileModule(fs.readFileSync('src/app/(lms)/(dashboard)/siswa/video/page.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const exports={};vm.runInNewContext(compiled,{exports,URL,console,require(id){if(id==='react')return react;if(id==='react/jsx-runtime')return {jsx,jsxs:jsx};if(id==='next/link')return {__esModule:true,default:'a'};if(id==='lucide-react')return new Proxy({},{get:(_,n)=>String(n)});if(id==='@/lib/video-access-expiry')return {formatAccessDate:s=>s};if(id.endsWith('/actions'))return actions;throw Error('Unexpected import: '+id)}});
 const render=()=>{cursor=0;queued=[];tree=exports.default();const todo=queued;queued=[];todo.forEach(f=>f())};
 const text=n=>Array.isArray(n)?n.map(text).join(''):typeof n==='string'?n:(n&&typeof n==='object'?text(n.props?.children):'');
 render();await tick();render();assert.match(text(tree),/Unauthorized/);assert.equal(syllabusCalls,0);
 reply={ok:true,data:[]};states.length=0;effects.length=0;render();await tick();render();assert.match(text(tree),/Belum ada program dengan akses video/);assert.equal(syllabusCalls,0);
});
