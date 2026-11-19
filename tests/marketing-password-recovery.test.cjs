// Offline execution of real TS actions/DAL and mocked-boundary React renders.
// No .env, database, Auth service, email, browser or DOM lifecycle execution.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const { AuthApiError, AuthRetryableFetchError, AuthUnknownError, AuthWeakPasswordError } = require('@supabase/auth-js');
const ROOT = path.resolve(__dirname, '..');
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002';
const PROOF='a'.repeat(64), ORIGIN='https://site.example';
const session=(id=A)=>({access_token:'synthetic-access',refresh_token:'synthetic-refresh',expires_in:3600,token_type:'bearer',user:{id}});
const verified=(id=A)=>({data:{user:{id},session:session(id)},error:null});
const user=(id=A)=>({data:{user:{id}},error:null});
const modules=Array.from({length:50},(_,i)=>`00000000-0000-4000-8000-${String(i+10).padStart(12,'0')}`).join(',');
const target=`/en/checkout?program=web&tier=expert&modules=${encodeURIComponent(modules)}`;
function form(values={}) {const f=new FormData();for(const[k,v]of Object.entries(values))f.set(k,v);return f;}
function harness(overrides={}) {
 const calls=[], navigation=[], cache=new Map();
 let renderedState=overrides.state;
 const config={NODE_ENV:'production',NEXT_PUBLIC_SITE_URL:ORIGIN,...overrides.env}; // synthetic values ONLY
 const auth={};
 for(const[name,defaultResult]of Object.entries({resetPasswordForEmail:{data:{},error:null},verifyOtp:verified(),getUser:user(),updateUser:user()})) {
  auth[name]=async(...args)=>{calls.push([name,...args]);const value=Object.hasOwn(overrides,name)?overrides[name]:defaultResult;return typeof value==='function'?value(...args):value;};
 }
 const fakeReact={...React,useActionState:(action,initial)=>[renderedState||initial,async(data)=>{renderedState=await action(renderedState||initial,data);return renderedState;},!!overrides.pending],useEffect:(fn)=>fn(),useState:(initial)=>[typeof initial==='function'?initial():initial,()=>{}]};
 const mocks={
  'server-only':{},react:fakeReact,
  '@/utils/supabase/server':{createClient:async()=>{calls.push(['createClient']);if(overrides.clientThrows)throw new Error('DO NOT REFLECT');return {auth};}},
  'next/headers':{headers:async()=>new Headers({origin:'https://attacker.invalid',host:'attacker.invalid'})},
  'next/navigation':{useSearchParams:()=>new URLSearchParams(overrides.query||''),useRouter:()=>({push:(v)=>navigation.push(v),replace:(v)=>navigation.push(v)})},
  'next/link':{__esModule:true,default:(p)=>React.createElement('a',p,p.children)},
  '@/components/ui/button':{Button:(p)=>React.createElement('button',p,p.children)},
  '@/components/ui/input':{Input:(p)=>React.createElement('input',p)},
  'lucide-react':new Proxy({},{get:()=>()=>null}),sonner:{toast:{success:()=>{}}},
 };
 function load(file) {
  if(cache.has(file))return cache.get(file);
  const absolute=path.join(ROOT,file);if(!fs.existsSync(absolute))return {}; // missing planned API is an assertion, not MODULE_NOT_FOUND
  const m={exports:{}};cache.set(file,m.exports);
  const code=ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
  const requireLocal=(id)=>{
   if(Object.hasOwn(mocks,id))return mocks[id];
   if(id==='./actions'&&overrides.actionTransportThrows)return {resetPassword:async()=>{calls.push(['transport']);throw new Error('PRIVATE TRANSPORT');},updatePassword:async()=>{calls.push(['transport']);throw new Error('PRIVATE TRANSPORT');}};
   if(id.startsWith('@/lib/'))return load('src/'+id.slice(2)+'.ts');
   if(id.startsWith('.')){const p=path.posix.normalize(path.posix.join(path.posix.dirname(file),id));return load(p+'.ts');}
   throw new Error('Unexpected test import (blocked): '+id);
  };
  new Function('require','module','exports','process','React','return (function () {\n'+code+'\n})()')(requireLocal,m,m.exports,{env:config},fakeReact);cache.set(file,m.exports);return m.exports;
 }
 function runAction(kind,values){const file=kind==='request'?'src/app/(auth)/forgot-password/actions.ts':'src/app/(auth)/update-password/actions.ts';const fn=load(file)[kind==='request'?'resetPassword':'updatePassword'];assert.equal(typeof fn,'function','action missing');return fn({success:true,error:'UNTRUSTED PREV STATE',userId:B},values);}
 function pure(){const p=load('src/lib/password-recovery.ts');assert.equal(typeof p.getRecoveryContext,'function','recovery route contract missing');return p;}
 function render(file){return expand(React.createElement(load(file).default));}
 function expand(node){if(node==null||typeof node!=='object')return node;if(Array.isArray(node))return node.map(expand);if(typeof node.type==='function')return expand(node.type(node.props));return {...node,props:{...node.props,children:expand(node.props?.children)}};}
 return {calls,navigation,load,runAction,pure,render};
}
const count=(h,name)=>h.calls.filter(c=>c[0]===name).length;
const passwordForm=(values={})=>form({token_hash:PROOF,password:'secure-password',confirmPassword:'secure-password',...values});
const nodes=(tree)=>{if(tree==null)return [];if(Array.isArray(tree))return tree.flatMap(nodes);if(typeof tree!=='object')return [];return [tree,...nodes(tree.props?.children)];};
const text=(tree)=>{if(tree==null)return '';if(Array.isArray(tree))return tree.map(text).join(' ');if(typeof tree==='string'||typeof tree==='number')return String(tree);return text(tree.props?.children);};

test('recovery root defaults to LMS but existing marketing next infers localized buyer login',()=>{
 const p=harness().pure();assert.equal(p.resolveRecoveryReturnPath(null,'lms'),'/login');
 const ctx=p.getRecoveryContext({next:target});assert.equal(ctx.context,'marketing');assert.equal(ctx.locale,'en');
 const link=new URL(ctx.loginHref,ORIGIN);assert.equal(link.pathname,'/en/pembeli/login');assert.equal(new URL(link.searchParams.get('next'),ORIGIN).searchParams.get('modules'),modules);
});
for(const raw of ['https://attacker.invalid/checkout','//attacker.invalid','/%5cattacker.invalid','/dashboard','/admin/students','/checkout?program=one&program=two'])test('recovery rejects unsafe/ambiguous target '+raw,()=>{
 const p=harness().pure(), c=p.getRecoveryContext({context:'marketing',next:raw});
 const u=new URL(c.loginHref,ORIGIN);assert.equal(u.origin,ORIGIN);assert.match(u.pathname,/^\/(?:en\/)?pembeli\/login$/);assert.ok(!c.loginHref.includes('attacker.invalid'));
 assert.notEqual(u.searchParams.get('next'),raw);
});

test('request ignores attacker Origin/Host and preserves all 50 module IDs in configured redirect',async()=>{
 const h=harness();const r=await h.runAction('request',form({email:' user@example.invalid ',next:target}));assert.equal(r.status,'request_accepted');
 const call=h.calls.find(c=>c[0]==='resetPasswordForEmail');assert.equal(call[1],'user@example.invalid');const u=new URL(call[2].redirectTo);assert.equal(u.origin,ORIGIN);assert.equal(u.pathname,'/update-password');
 assert.equal(u.searchParams.get('context'),'marketing');assert.equal(new URL(u.searchParams.get('next'),ORIGIN).searchParams.get('modules'),modules);assert.equal(count(h,'resetPasswordForEmail'),1);
 assert.ok(!JSON.stringify(r).includes('user@example.invalid'));
});
for(const email of ['', 'not-an-email','a@b','a'.repeat(255)+'@example.invalid'])test('invalid request email rejected before client creation: '+email.slice(0,20),async()=>{
 const h=harness();const r=await h.runAction('request',form({email}));assert.equal(r.status,'validation_error');assert.equal(h.calls.length,0);
});
test('File and repeated email input are not coerced/first-picked',async()=>{
 for(const f of [form({email:new Blob(['not-email'])}),(()=>{const f=form({email:'one@example.invalid'});f.append('email','two@example.invalid');return f;})()]) {
  const h=harness();const r=await h.runAction('request',f);assert.equal(r.status,'validation_error');assert.equal(h.calls.length,0);
 }
});
for(const origin of [undefined,'','https://good.example@attacker.invalid','https://site.example/path','https://site.example?x=1','http://nonlocal.example','javascript:alert(1)'])test('missing/untrusted configured origin sends no request '+String(origin),async()=>{
 const h=harness({env:{NEXT_PUBLIC_SITE_URL:origin}});const r=await h.runAction('request',form({email:'user@example.invalid'}));assert.equal(r.status,'configuration_error');assert.equal(count(h,'resetPasswordForEmail'),0);
});
test('explicit localhost allowed only in nonproduction configured origin',async()=>{
 const prod=harness({env:{NEXT_PUBLIC_SITE_URL:'http://localhost:3000'}});assert.equal((await prod.runAction('request',form({email:'a@example.invalid'}))).status,'configuration_error');
 const dev=harness({env:{NODE_ENV:'development',NEXT_PUBLIC_SITE_URL:'http://localhost:3000'}});assert.equal((await dev.runAction('request',form({email:'a@example.invalid'}))).status,'request_accepted');
});
test('known account-not-found is indistinguishable from generic accepted request, without email-delivered claim',async()=>{
 const ok=await harness().runAction('request',form({email:'a@example.invalid'}));const absent=await harness({resetPasswordForEmail:{data:null,error:{code:'user_not_found',status:400,message:'SECRET ACCOUNT'}}}).runAction('request',form({email:'b@example.invalid'}));
 assert.deepEqual(absent,ok);assert.doesNotMatch(JSON.stringify(ok),/SECRET|60 menit|Email Terkirim/);
});
test('provider 429 is safe rate-limited state and not retried',async()=>{
 const h=harness({resetPasswordForEmail:{data:null,error:{status:429,message:'PRIVATE PROVIDER'}}});const r=await h.runAction('request',form({email:'a@example.invalid'}));assert.equal(r.status,'rate_limited');assert.equal(count(h,'resetPasswordForEmail'),1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for(const receipt of [{data:{}},{data:{},error:undefined},{data:null,error:null},{data:{},error:{status:500,message:'PRIVATE'}},null])test('request malformed/provider failure does not claim delivery '+JSON.stringify(receipt),async()=>{
 const h=harness({resetPasswordForEmail:receipt});const r=await h.runAction('request',form({email:'a@example.invalid'}));assert.equal(r.success,false);assert.equal(r.status,'request_unavailable');assert.equal(count(h,'resetPasswordForEmail'),1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
test('request transport throw returns generic state once, no replay',async()=>{
 const h=harness({resetPasswordForEmail:()=>{throw new Error('SECRET NETWORK')}});const r=await h.runAction('request',form({email:'a@example.invalid'}));assert.equal(r.status,'request_unavailable');assert.equal(count(h,'resetPasswordForEmail'),1);assert.doesNotMatch(JSON.stringify(r),/SECRET/);
});

test('ordinary logged-in session and PKCE code/type flag cannot authorize password change',async()=>{
 for(const values of [{token_hash:''},{token_hash:'',code:'ordinary-code',type:'recovery'}]) {
  const h=harness();const r=await h.runAction('update',passwordForm(values));assert.equal(r.status,'invalid_proof');assert.equal(count(h,'updateUser'),0);assert.equal(count(h,'getUser'),0);assert.equal(count(h,'verifyOtp'),0);
 }
});
test('valid proof is verified as recovery, bound to fresh user, then updated once with safe login context',async()=>{
 const h=harness();const r=await h.runAction('update',passwordForm({next:target}));assert.equal(r.status,'updated');assert.equal(r.success,true);assert.equal(r.terminal,true);
 assert.deepEqual(h.calls.filter(c=>c[0]!=='createClient').map(c=>c[0]),['verifyOtp','getUser','updateUser']);assert.deepEqual(h.calls.find(c=>c[0]==='verifyOtp')[1],{type:'recovery',token_hash:PROOF});
 assert.deepEqual(h.calls.find(c=>c[0]==='updateUser')[1],{password:'secure-password'});
 const link=new URL(r.loginHref,ORIGIN);assert.equal(link.pathname,'/en/pembeli/login');assert.equal(new URL(link.searchParams.get('next'),ORIGIN).searchParams.get('modules'),modules);
 assert.doesNotMatch(JSON.stringify(r),new RegExp(PROOF+'|secure-password|synthetic-access'));
});
for(const values of [{password:'short',confirmPassword:'short'},{confirmPassword:'different'},{password:'x'.repeat(129),confirmPassword:'x'.repeat(129)},{password:new Blob(['password'])}])test('invalid password/confirmation never consumes proof '+typeof values.password,async()=>{
 const h=harness();const r=await h.runAction('update',passwordForm(values));assert.equal(r.status,'validation_error');assert.equal(h.calls.length,0);assert.equal(r.terminal,false);
});
test('duplicate proof/password parameters fail before provider calls',async()=>{
 for(const key of ['token_hash','password','confirmPassword']){const f=passwordForm();f.append(key,'extra');const h=harness();const r=await h.runAction('update',f);assert.notEqual(r.success,true);assert.equal(h.calls.length,0);}
});
for(const receipt of [{data:{user:{id:A},session:null},error:null},{data:{user:{id:A},session:session(B)},error:null},{data:{user:{id:A},session:session()},error:{message:'PRIVATE'}},{data:{user:{id:A},session:session()}},{data:{user:null,session:null},error:{code:'otp_expired',message:'PRIVATE'}},null])test('invalid/expired/anomalous proof stops before getUser/update '+JSON.stringify(receipt),async()=>{
 const h=harness({verifyOtp:receipt});const r=await h.runAction('update',passwordForm());assert.equal(r.status,'invalid_proof');assert.equal(r.terminal,true);assert.equal(count(h,'getUser'),0);assert.equal(count(h,'updateUser'),0);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for(const receipt of [user(B),{data:{user:{id:A}}},{data:{user:{id:A}},error:{message:'PRIVATE'}},null])test('fresh user receipt mismatch/malformed stops password mutation '+JSON.stringify(receipt),async()=>{
 const h=harness({getUser:receipt});const r=await h.runAction('update',passwordForm());assert.equal(r.status,'invalid_proof');assert.equal(count(h,'verifyOtp'),1);assert.equal(count(h,'getUser'),1);assert.equal(count(h,'updateUser'),0);
});
for(const receipt of [user(B),{data:{user:{id:A}}},{data:{user:{id:A}},error:{message:'PRIVATE'}},null])test('ambiguous update receipt is terminal UNKNOWN not false success '+JSON.stringify(receipt),async()=>{
 const h=harness({updateUser:receipt});const r=await h.runAction('update',passwordForm());assert.equal(r.status,'unknown');assert.equal(r.success,false);assert.equal(r.terminal,true);assert.equal(count(h,'updateUser'),1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for (const error of [new AuthWeakPasswordError('PRIVATE POLICY',400,['length']),new AuthWeakPasswordError('PRIVATE POLICY',422,['length']),new AuthApiError('PRIVATE POLICY',422,'same_password')]) test('known deterministic SDK policy rejection stays distinct: '+error.name+' '+error.status,async()=>{
 const h=harness({updateUser:{data:{user:null},error}});const r=await h.runAction('update',passwordForm());assert.equal(r.status,'update_rejected');assert.equal(r.terminal,true);assert.equal(count(h,'updateUser'),1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for (const [name,error] of [
 ['lost response',new AuthRetryableFetchError('PRIVATE NETWORK',0)],
 ['infrastructure',new AuthRetryableFetchError('PRIVATE GATEWAY',503)],
 ['unknown decoding',new AuthUnknownError('PRIVATE DECODE',new Error('PRIVATE CAUSE'))],
 ['server API error',new AuthApiError('PRIVATE SERVER',500,'unexpected_failure')],
 ['unrecognized 400',{status:400,message:'PRIVATE BAD REQUEST'}],
 ['unrecognized 503',{status:503,message:'PRIVATE BAD GATEWAY'}],
 ['code alone is insufficient',{status:400,code:'weak_password',message:'PRIVATE MALFORMED'}],
 ['policy code with infrastructure status',new AuthApiError('PRIVATE AMBIGUOUS',503,'weak_password')],
]) test('actual UI/DAL treats SDK-wrapped '+name+' as terminal UNKNOWN, once',async()=>{
 const h=harness({query:'token_hash='+PROOF+'&type=recovery&next='+encodeURIComponent(target),updateUser:{data:{user:null},error}});
 const file='src/app/(auth)/update-password/update-password-form.tsx';
 const before=h.render(file);assert.equal(h.calls.length,0,'Rendering never consumes proof');const f=nodes(before).find(n=>n.type==='form');assert.ok(f);
 const r=await f.props.action(passwordForm({next:target}));assert.equal(r.status,'unknown');assert.equal(r.terminal,true);assert.equal(r.success,false);
 assert.match(r.message,/belum dapat dipastikan/);assert.doesNotMatch(r.message,/belum diperbarui/);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
 for(let i=0;i<2;i++){const after=h.render(file);assert.equal(nodes(after).filter(n=>n.type==='form').length,0);assert.match(text(after),/belum dapat dipastikan/);assert.doesNotMatch(text(after),/PRIVATE/);}
 assert.equal(count(h,'verifyOtp'),1);assert.equal(count(h,'getUser'),1);assert.equal(count(h,'updateUser'),1);assert.equal(h.navigation.length,0);
});
for(const stage of ['verifyOtp','getUser','updateUser'])test('transport throw at '+stage+' never automatically replays consumed proof',async()=>{
 const h=harness({[stage]:()=>{throw new Error('PRIVATE THROW')}});const r=await h.runAction('update',passwordForm());assert.equal(r.success,false);assert.equal(r.terminal,true);assert.equal(count(h,stage),1);if(stage!=='updateUser')assert.equal(count(h,'updateUser'),0);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
test('replayed proof cannot update a second time',async()=>{
 let n=0;const h=harness({verifyOtp:()=>++n===1?verified():{data:{user:null,session:null},error:{code:'otp_expired'}}});assert.equal((await h.runAction('update',passwordForm())).status,'updated');assert.equal((await h.runAction('update',passwordForm())).status,'invalid_proof');assert.equal(count(h,'updateUser'),1);
});

test('forgot UI keeps localized basket hidden inputs and pending submit disabled',()=>{
 const h=harness({query:new URLSearchParams({next:target}).toString(),pending:true});const tree=h.render('src/app/(auth)/forgot-password/page.tsx'), all=nodes(tree);
 assert.equal(all.find(n=>n.type==='input'&&n.props.name==='next').props.value,target);
 assert.ok(all.some(n=>n.type==='button'&&n.props.type==='submit'&&n.props.disabled));assert.ok(all.some(n=>n.type==='a'&&n.props.href.startsWith('/en/pembeli/login?')));
});
test('forgot accepted UI is conditional, no fixed expiration/delivery promise and preserves return link',()=>{
 const state={status:'request_accepted',success:true,error:null,message:'Jika alamat memenuhi syarat, tautan akan dikirim.',loginHref:'/en/pembeli/login?next=%2Fen',requestHref:'/forgot-password?next=%2Fen',terminal:false};
 const h=harness({query:'next=%2Fen',state});const tree=h.render('src/app/(auth)/forgot-password/page.tsx');assert.doesNotMatch(text(tree),/60 menit|Kami telah mengirimkan|Email Terkirim/);assert.ok(nodes(tree).some(n=>n.type==='a'&&n.props.href.startsWith('/en/pembeli/login')));
});
test('update UI rejects legacy code/forged type/raw provider description without reflecting secrets',()=>{
 for(const query of ['code=legacy&type=recovery','token_hash='+PROOF+'&type=signup','error_description=PRIVATE_RAW&next=%2Fen']){
  const tree=harness({query}).render('src/app/(auth)/update-password/update-password-form.tsx');assert.equal(nodes(tree).filter(n=>n.type==='form').length,0);assert.doesNotMatch(text(tree),/PRIVATE_RAW|legacy|synthetic-access/);assert.ok(nodes(tree).some(n=>n.type==='a'&&n.props.href.startsWith('/forgot-password')));
 }
});
test('update UI unknown outcome hides form and offers safe new link, with no navigation/retry',()=>{
 const state={status:'unknown',success:false,error:'Hasil belum dapat dipastikan.',terminal:true,loginHref:'/pembeli/login?next=%2F',requestHref:'/forgot-password?context=marketing&next=%2F'};
 const h=harness({query:'token_hash='+PROOF+'&type=recovery',state});const tree=h.render('src/app/(auth)/update-password/update-password-form.tsx');assert.equal(nodes(tree).filter(n=>n.type==='form').length,0);assert.equal(h.navigation.length,0);assert.ok(nodes(tree).some(n=>n.type==='a'&&n.props.href===state.requestHref));
});
test('update page disables indexing and sends no referrer from proof URL',()=>{
 const page=harness().load('src/app/(auth)/update-password/page.tsx');assert.equal(page.metadata?.referrer,'no-referrer');assert.deepEqual(page.metadata?.robots,{index:false,follow:false});
});
test('actual update UI action transport rejection enters terminal recovery without repeating POST',async()=>{
 const h=harness({query:'token_hash='+PROOF+'&type=recovery&next='+encodeURIComponent(target),actionTransportThrows:true});const file='src/app/(auth)/update-password/update-password-form.tsx';
 const tree=h.render(file);assert.equal(h.calls.length,0,'GET/render cannot verify or consume proof');
 const f=nodes(tree).find(n=>n.type==='form');assert.ok(f);
 const result=await f.props.action(passwordForm({next:target}));assert.equal(result.status,'unknown');assert.equal(result.terminal,true);
 const after=h.render(file);assert.equal(nodes(after).filter(n=>n.type==='form').length,0);assert.equal(count(h,'transport'),1);assert.equal(h.navigation.length,0);assert.doesNotMatch(text(after),/PRIVATE/);
});
test('actual forgot UI request preserves hidden context and handles transport loss safely',async()=>{
 const h=harness({query:new URLSearchParams({next:target}).toString(),actionTransportThrows:true});const file='src/app/(auth)/forgot-password/page.tsx';const tree=h.render(file);
 const f=nodes(tree).find(n=>n.type==='form');assert.ok(f);const r=await f.props.action(form({email:'a@example.invalid',next:target}));assert.equal(r.status,'request_unavailable');assert.equal(count(h,'transport'),1);assert.doesNotMatch(text(h.render(file)),/PRIVATE/);
});
test('direct DAL validates inputs, and malformed/duplicate context never reaches a client',async()=>{
 for(const name of ['requestPasswordRecovery','completePasswordRecovery']){
  const h=harness();const dal=h.load('src/lib/password-recovery.server.ts');const r=await dal[name](... (name==='requestPasswordRecovery'?[new Blob(['bad'])]:[new Blob(['bad']),null]));assert.equal(r.success,false);assert.equal(h.calls.length,0);
 }
 for(const name of ['context','locale','next'])for(const kind of ['request','update']){
  const h=harness(),f=kind==='request'?form({email:'a@example.invalid'}):passwordForm();f.append(name,'marketing');f.append(name,'extra');assert.equal((await h.runAction(kind,f)).status,'validation_error');assert.equal(h.calls.length,0);
 }
});
test('update UI success replaces URL with safe server result, without token in destination',()=>{
 const state={status:'updated',success:true,error:null,terminal:true,loginHref:'/en/pembeli/login?next=%2Fen',requestHref:'/forgot-password?next=%2Fen'};
 const h=harness({query:'token_hash='+PROOF+'&type=recovery',state});h.render('src/app/(auth)/update-password/update-password-form.tsx');assert.deepEqual(h.navigation,[state.loginHref]);assert.ok(!h.navigation[0].includes(PROOF));
});
