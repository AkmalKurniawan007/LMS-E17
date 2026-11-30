// Akses Video page: videos grouped under the Admin-assigned module, "Materi lainnya" last, no empty groups.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
const PAGE='src/app/(lms)/(dashboard)/siswa/video/page.tsx';

test('groups curriculum items under their module, ordered, unlinked last, no empty modules',async()=>{
 const states=[],effects=[];let cursor=0,queued=[],tree;const requests=[];const jsx=(type,props)=>({type,props:props||{}});
 const react={__esModule:true,useState(i0){const i=cursor++;if(!(i in states))states[i]=i0;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v}]},useEffect(fn,deps){const i=cursor++;const old=effects[i];if(!old||deps.some((d,j)=>!Object.is(d,old.deps[j])))queued.push(()=>{old?.cleanup?.();effects[i]={deps,cleanup:fn()}})}};
 const g=(id,title,sortOrder,lessonSortOrder)=>({id,title,sortOrder,lessonSortOrder});
 const J=g('mod-j','junior',1,0),M=g('mod-m','middel',2,0);
 const data={program:{id:'p'},userAccess:{isFullAccess:true,moduleExpiries:{}},
  modules:[{id:'mod-j',title:'junior',sortOrder:1,isOwned:true,lessons:[]},{id:'mod-m',title:'middel',sortOrder:2,isOwned:true,lessons:[{id:'m-own',title:'Modul sendiri',duration:null,isLocked:false,sortOrder:1}]},{id:'mod-e',title:'expert kosong',sortOrder:3,isOwned:true,lessons:[]}],
  curriculumItems:[
   {id:'c-other',title:'Lain',duration:'5 menit',isLocked:false,moduleGroup:null},
   {id:'c-j2',title:'J dua',duration:'20 menit',isLocked:false,moduleGroup:{...J,lessonSortOrder:2}},
   {id:'c-j1',title:'J satu',duration:'10 menit',isLocked:false,moduleGroup:{...J,lessonSortOrder:1}},
   {id:'c-m2',title:'M terkunci',duration:'7 menit',isLocked:true,moduleGroup:{...M,lessonSortOrder:2}}]};
 const actions={fetchOwnedVideoProgramsAction:()=>Promise.resolve({ok:true,data:[{programId:'p',slug:'p',name:'P',shortName:'P',status:'active',isAdmin:false,isFullAccess:true,tier:'expert',accessUntil:null,expiredAt:null,modules:[]}]}),
  fetchLearnerSyllabusAction:()=>Promise.resolve({ok:true,data}),fetchAuthorizedVideoAction(p){requests.push(p);return new Promise(()=>{})}};
 const compiled=ts.transpileModule(fs.readFileSync(PAGE,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const exports={};vm.runInNewContext(compiled,{exports,URL,console,require(id){if(id==='react')return react;if(id==='react/jsx-runtime')return {jsx,jsxs:jsx};if(id==='next/link')return {__esModule:true,default:'a'};if(id==='lucide-react')return new Proxy({},{get:(_,n)=>String(n)});if(id==='@/lib/video-access-expiry')return {formatAccessDate:s=>s};if(id.endsWith('/actions'))return actions;throw Error('Unexpected import: '+id)}});
 const render=()=>{cursor=0;queued=[];tree=exports.default();const todo=queued;queued=[];todo.forEach(f=>f())};
 const all=n=>Array.isArray(n)?n.flatMap(all):(!n||typeof n!=='object')?[]:[n,...all(n.props?.children)];
 const text=n=>Array.isArray(n)?n.map(text).join(''):typeof n==='string'||typeof n==='number'?String(n):(n&&typeof n==='object'?text(n.props?.children):'');
 render();await tick();render();await tick();render();
 const groups=all(tree).filter(n=>n.type==='details');
 const heading=d=>text(all(d).find(n=>n.type==='summary'));
 assert.equal(groups.length,3,'junior, middel, Materi lainnya only (no empty module)');
 assert.match(heading(groups[0]),/junior/);assert.match(heading(groups[1]),/middel/);assert.match(heading(groups[2]),/Materi lainnya/);
 const titles=d=>all(d).filter(n=>n.type==='button').map(b=>text(b));
 const j=titles(groups[0]);assert.equal(j.length,2);assert.match(j[0],/J satu.*10 menit/);assert.match(j[1],/J dua.*20 menit/);
 const m=all(groups[1]).filter(n=>n.type==='button');assert.equal(m.length,2);
 assert.match(text(m[0]),/Modul sendiri/);assert.match(text(m[1]),/M terkunci/);assert.equal(m[1].props.disabled,true);assert.match(text(m[1]),/terkunci/);
 assert.match(titles(groups[2])[0],/Lain/);
 assert.ok(!/expert kosong/.test(text(tree)));
 // playback route is unchanged by grouping: legacy item -> legacy, module lesson -> modular with its module id
 all(groups[0]).find(n=>n.type==='button').props.onClick();render();
 assert.equal(requests.at(-1).type,'legacy');assert.equal(requests.at(-1).lessonId,'c-j1');assert.ok(!requests.at(-1).moduleId);
 all(groups[1]).find(n=>n.type==='button').props.onClick();render();
 assert.equal(requests.at(-1).type,'modular');assert.equal(requests.at(-1).moduleId,'mod-m');
});

test('layout is fluid: responsive grid, 16:9 player, scrollable playlist, no fixed pixel widths',()=>{
 const src=fs.readFileSync(PAGE,'utf8');
 assert.match(src,/max-w-\[?[\w-]+\]?[^"']*mx-auto|mx-auto[^"']*max-w-/);
 assert.match(src,/aspect-video/);
 assert.match(src,/overflow-y-auto/);
 assert.doesNotMatch(src,/\b(?:w|min-w|max-w)-\[\d+px\]/);
 assert.match(src,/<summary/);
});
