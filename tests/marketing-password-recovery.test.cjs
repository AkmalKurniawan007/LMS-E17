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
 let renderedState=overrides.state, query=overrides.query||'', now=1_800_000_000_000;
 const cookieJar=new Map(), cookieWrites=[], history=[];
 const cookieStore={get:(name)=>cookieJar.get(name),set:(name,value,options)=>{
  cookieWrites.push({name,value,options});if(options.maxAge===0)cookieJar.delete(name);else cookieJar.set(name,{name,value});
 }};
 const window={history:{replaceState:(_state,_unused,url)=>{history.push(url);query=new URL(url,ORIGIN).search;}}};
 class Clock extends Date { static now(){return now;} }
 const config={NODE_ENV:'production',NEXT_PUBLIC_SITE_URL:ORIGIN,SUPABASE_SERVICE_ROLE_KEY:'synthetic-server-only-key',...overrides.env}; // synthetic values ONLY
 const auth={};
 for(const[name,defaultResult]of Object.entries({resetPasswordForEmail:{data:{},error:null},verifyOtp:verified(),getUser:user(),updateUser:user(),signOut:{error:null}})) {
  auth[name]=async(...args)=>{calls.push([name,...args]);const value=Object.hasOwn(overrides,name)?overrides[name]:defaultResult;return typeof value==='function'?value(...args):value;};
 }
 const hookState=[];let hookCursor=0;
 const fakeReact={...React,useActionState:(action,initial)=>[renderedState||initial,async(data)=>{renderedState=await action(renderedState||initial,data);return renderedState;},!!overrides.pending],useEffect:(fn)=>fn(),useState:(initial)=>{
  const index=hookCursor++;
  if(!(index in hookState))hookState[index]=typeof initial==='function'?initial():initial;
  return [hookState[index],(value)=>{hookState[index]=typeof value==='function'?value(hookState[index]):value;}];
 }};
 const mocks={
  'server-only':{},react:fakeReact,'next-intl':require('./intl-test-messages.cjs').nextIntlMock(()=>overrides.locale||'id'),
  '@/utils/supabase/server':{createClient:async()=>{calls.push(['createClient']);if(overrides.clientThrows)throw new Error('DO NOT REFLECT');return {auth};}},
  'next/headers':{headers:async()=>new Headers({origin:'https://attacker.invalid',host:'attacker.invalid'}),cookies:async()=>cookieStore},
  'next/navigation':{useSearchParams:()=>new URLSearchParams(query),useRouter:()=>({push:(v)=>navigation.push(v),replace:(v)=>navigation.push(v)})},
  'node:crypto':require('node:crypto'),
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
   if(id==='./actions'&&overrides.actionTransportThrows){
    const real=load(path.posix.join(path.posix.dirname(file),'actions.ts'));
    const fail=async()=>{calls.push(['transport']);throw new Error('PRIVATE TRANSPORT');};
    return {...real,...(overrides.actionTransportThrows==='update'?{updatePassword:fail}:{requestRecoveryCodeAction:fail,resetPassword:fail,verifyRecoveryLink:fail,updatePassword:fail})};
   }
   if(id.startsWith('@/')||id.startsWith('.')){
    const p=id.startsWith('@/')?'src/'+id.slice(2):path.posix.normalize(path.posix.join(path.posix.dirname(file),id));
    return load(fs.existsSync(path.join(ROOT,p+'.ts'))?p+'.ts':p+'.tsx');
   }
   throw new Error('Unexpected test import (blocked): '+id);
  };
  new Function('require','module','exports','process','React','window','Date','return (function () {\n'+code+'\n})()')(requireLocal,m,m.exports,{env:config},fakeReact,window,Clock);cache.set(file,m.exports);return m.exports;
 }
 function runAction(kind,values){const file=kind==='request'?'src/app/(auth)/forgot-password/actions.ts':'src/app/(auth)/update-password/actions.ts';const fn=load(file)[{request:'resetPassword',verify:'verifyRecoveryLink',update:'updatePassword'}[kind]];assert.equal(typeof fn,'function',kind+' action missing');return fn({success:true,error:'UNTRUSTED PREV STATE',userId:B},values);}
 function pure(){const p=load('src/lib/password-recovery.ts');assert.equal(typeof p.getRecoveryContext,'function','recovery route contract missing');return p;}
 function render(file){hookCursor=0;return expand(React.createElement(load(file).default));}
 function expand(node){if(node==null||typeof node!=='object')return node;if(Array.isArray(node))return node.map(expand);if(typeof node.type==='function')return expand(node.type(node.props));return {...node,props:{...node.props,children:expand(node.props?.children)}};}
 return {calls,navigation,history,cookieJar,cookieWrites,advance:(ms)=>{now+=ms;},open:(url)=>{query=url;renderedState=undefined;},load,runAction,pure,render};
}
const count=(h,name)=>h.calls.filter(c=>c[0]===name).length;
const proofForm=(values={})=>form({token_hash:PROOF,...values});
const passwordForm=(values={})=>form({password:'secure-password',confirmPassword:'secure-password',...values});
const resetQuery=(values={})=>new URLSearchParams({token_hash:PROOF,type:'recovery',...values}).toString();
async function grant(h,values){assert.equal((await h.runAction('verify',proofForm(values))).status,'verified');}
function updateForm(h){const f=nodes(h.render(UPDATE_FORM)).find(n=>n.type==='form');assert.ok(f);return f;}
function clickContinue(h){const f=updateForm(h);assert.match(text(f),/Lanjutkan Reset/);return f.props.action(form());}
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
 const call=h.calls.find(c=>c[0]==='resetPasswordForEmail');assert.equal(call[1],'user@example.invalid');const u=new URL(call[2].redirectTo);assert.equal(u.origin,ORIGIN);assert.equal(u.pathname,'/en/pembeli/atur-ulang-password');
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
 for(const values of [{},{token_hash:PROOF,code:'ordinary-code',type:'recovery'}]) {
  const h=harness();const r=await h.runAction('update',passwordForm(values));assert.equal(r.status,'invalid_proof');assert.equal(count(h,'updateUser'),0);assert.equal(count(h,'getUser'),0);assert.equal(count(h,'verifyOtp'),0);
 }
});
test('Marketing update waits for the matched password receipt, then signs out locally before returning to buyer login',async()=>{
 let finishUpdate;
 const pendingUpdate=new Promise(resolve=>{finishUpdate=resolve;});
 const h=harness({updateUser:()=>pendingUpdate});
 await grant(h,{next:target});
 const submission=h.runAction('update',passwordForm({next:target}));
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(count(h,'updateUser'),1);assert.equal(count(h,'signOut'),0);
 finishUpdate(user());
 const r=await submission;assert.equal(r.status,'updated');assert.equal(r.success,true);assert.equal(r.terminal,true);
 assert.deepEqual(h.calls.slice(1),[
  ['verifyOtp',{type:'recovery',token_hash:PROOF}],['getUser'],['createClient'],['getUser'],['updateUser',{password:'secure-password'}],['signOut',{scope:'local'}],
 ]);
 assert.equal(h.cookieJar.size,0);
 const link=new URL(r.loginHref,ORIGIN);assert.equal(link.pathname,'/en/pembeli/login');assert.equal(link.searchParams.get('next'),target);
 assert.doesNotMatch(JSON.stringify(r),new RegExp(PROOF+'|secure-password|synthetic-access'));
});

for(const [failure,signOut,locale,home] of [
 ['provider error',{error:new AuthApiError('PRIVATE SIGNOUT',503,'unexpected_failure')},'en','/en'],
 ['malformed receipt',{},'id','/'],
 ['transport throw',()=>{throw new Error('PRIVATE SIGNOUT');},'en','/en'],
]) test('Marketing update still succeeds and navigates to public home after sign-out '+failure,async()=>{
 const fields={context:'marketing',locale,next:locale==='en'?target:'/checkout?program=web'};
 const query=new URLSearchParams({token_hash:PROOF,type:'recovery',...fields}).toString();
 const h=harness({query,signOut});const file='src/app/(auth)/update-password/update-password-form.tsx';
 assert.equal((await clickContinue(h)).status,'verified');
 const r=await updateForm(h).props.action(passwordForm(fields));
 assert.equal(r.status,'updated');assert.equal(r.success,true);assert.equal(r.terminal,true);assert.equal(r.error,null);
 assert.equal(r.loginHref,home);assert.equal(count(h,'signOut'),1);assert.equal(count(h,'verifyOtp'),1);assert.equal(count(h,'updateUser'),1);
 const done=nodes(h.render(file));assert.equal(done.filter(n=>n.type==='form').length,0);assert.equal(h.navigation.length,0);assert.ok(done.some(n=>n.type==='a'&&n.props.href===home));
 assert.doesNotMatch(JSON.stringify(r),new RegExp(PROOF+'|secure-password|synthetic-access|PRIVATE'));
});

test('LMS update retains its login destination without signing out',async()=>{
 const h=harness({query:resetQuery({context:'lms',next:target})});
 assert.equal((await clickContinue(h)).status,'verified');
 const r=await updateForm(h).props.action(passwordForm({context:'lms'}));
 assert.equal(r.status,'updated');assert.equal(r.loginHref,'/login');assert.equal(count(h,'updateUser'),1);assert.equal(count(h,'signOut'),0);assert.equal(h.cookieJar.size,0);
});

for(const [failure,overrides,status] of [
 ['mismatched update receipt',{updateUser:user(B)},'unknown'],
 ['update transport throw',{updateUser:()=>{throw new Error('PRIVATE UPDATE');}},'unknown'],
 ['password policy rejection',{updateUser:{data:{user:null},error:new AuthWeakPasswordError('PRIVATE POLICY',422,['length'])}},'update_rejected'],
]) test('Marketing update does not sign out after '+failure,async()=>{
 const h=harness(overrides);await grant(h,{context:'marketing',next:target});
 const r=await h.runAction('update',passwordForm({context:'marketing',next:target}));
 assert.equal(r.status,status);assert.equal(r.success,false);assert.equal(count(h,'signOut'),0);assert.equal(h.cookieJar.size,0);
});
for(const values of [{password:'short',confirmPassword:'short'},{confirmPassword:'different'},{password:'x'.repeat(129),confirmPassword:'x'.repeat(129)},{password:new Blob(['password'])}])test('invalid password/confirmation never consumes proof '+typeof values.password,async()=>{
 const h=harness();await grant(h);const r=await h.runAction('update',passwordForm(values));assert.equal(r.status,'validation_error');assert.equal(count(h,'verifyOtp'),1);assert.equal(count(h,'updateUser'),0);assert.equal(h.cookieJar.size,1);assert.equal(r.terminal,false);
});
test('duplicate proof/password parameters fail before provider calls',async()=>{
 const badProof=proofForm();badProof.append('token_hash','extra');const h=harness();assert.equal((await h.runAction('verify',badProof)).status,'invalid_proof');assert.equal(h.calls.length,0);
 for(const key of ['password','confirmPassword']){const f=passwordForm();f.append(key,'extra');await grant(h);const r=await h.runAction('update',f);assert.equal(r.status,'validation_error');assert.equal(count(h,'updateUser'),0);}
});
for(const receipt of [{data:{user:{id:A},session:null},error:null},{data:{user:{id:A},session:session(B)},error:null},{data:{user:{id:A},session:session()},error:{message:'PRIVATE'}},{data:{user:{id:A},session:session()}},{data:{user:null,session:null},error:{code:'otp_expired',message:'PRIVATE'}},null])test('invalid/expired/anomalous proof stops before getUser/update '+JSON.stringify(receipt),async()=>{
 const h=harness({verifyOtp:receipt});const r=await h.runAction('verify',proofForm());assert.equal(r.status,'invalid_proof');assert.equal(r.terminal,true);assert.equal(count(h,'getUser'),0);assert.equal(count(h,'updateUser'),0);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for(const receipt of [user(B),{data:{user:{id:A}}},{data:{user:{id:A}},error:{message:'PRIVATE'}},null])test('fresh user receipt mismatch/malformed stops password mutation '+JSON.stringify(receipt),async()=>{
 let gets=0;const h=harness({getUser:()=>++gets===1?user():receipt});await grant(h);
 const r=await h.runAction('update',passwordForm());assert.equal(r.status,'invalid_proof');assert.equal(count(h,'verifyOtp'),1);assert.equal(count(h,'getUser'),2);assert.equal(count(h,'updateUser'),0);assert.equal(h.cookieJar.size,0);
});
for(const receipt of [user(B),{data:{user:{id:A}}},{data:{user:{id:A}},error:{message:'PRIVATE'}},null])test('ambiguous update receipt is terminal UNKNOWN not false success '+JSON.stringify(receipt),async()=>{
 const h=harness({updateUser:receipt});await grant(h);const r=await h.runAction('update',passwordForm());assert.equal(r.status,'unknown');assert.equal(r.success,false);assert.equal(r.terminal,true);assert.equal(count(h,'updateUser'),1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
for (const error of [new AuthWeakPasswordError('PRIVATE POLICY',400,['length']),new AuthWeakPasswordError('PRIVATE POLICY',422,['length']),new AuthApiError('PRIVATE POLICY',422,'same_password')]) test('known deterministic SDK policy rejection stays distinct: '+error.name+' '+error.status,async()=>{
 const h=harness({updateUser:{data:{user:null},error}});await grant(h);const r=await h.runAction('update',passwordForm());assert.equal(r.status,'update_rejected');assert.equal(r.terminal,true);assert.equal(count(h,'updateUser'),1);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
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
 assert.equal((await clickContinue(h)).status,'verified');
 const r=await updateForm(h).props.action(passwordForm({next:target}));assert.equal(r.status,'unknown');assert.equal(r.terminal,true);assert.equal(r.success,false);
 assert.match(r.message,/belum dapat dipastikan/);assert.doesNotMatch(r.message,/belum diperbarui/);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
 for(let i=0;i<2;i++){const after=h.render(file);assert.equal(nodes(after).filter(n=>n.type==='form').length,0);assert.match(text(after),/belum dapat dipastikan/);assert.doesNotMatch(text(after),/PRIVATE/);}
 assert.equal(count(h,'verifyOtp'),1);assert.equal(count(h,'getUser'),2);assert.equal(count(h,'updateUser'),1);assert.equal(h.cookieJar.size,0);assert.equal(h.navigation.length,0);
});
for(const stage of ['verifyOtp','getUser','updateUser'])test('transport throw at '+stage+' never automatically replays consumed proof',async()=>{
 const h=harness({[stage]:()=>{throw new Error('PRIVATE THROW')}});
 if(stage==='updateUser')await grant(h);
 const r=stage==='updateUser'?await h.runAction('update',passwordForm()):await h.runAction('verify',proofForm());
 assert.equal(r.status,stage==='updateUser'?'unknown':'invalid_proof');assert.equal(r.terminal,true);assert.equal(count(h,stage),1);assert.equal(h.cookieJar.size,0);assert.doesNotMatch(JSON.stringify(r),/PRIVATE/);
});
test('replayed proof is rejected at Lanjutkan even on a different device',async()=>{
 let n=0;const verifyOtp=()=>++n===1?verified():{data:{user:null,session:null},error:{code:'otp_expired'}};
 const query=resetQuery();const h=harness({query,verifyOtp});assert.equal((await clickContinue(h)).status,'verified');
 assert.equal((await updateForm(h).props.action(passwordForm())).status,'updated');
 const other=harness({query,verifyOtp});assert.equal((await clickContinue(other)).status,'invalid_proof');
 assert.equal(nodes(other.render(UPDATE_FORM)).filter(n=>n.type==='form').length,0);assert.equal(count(other,'updateUser'),0);
 assert.equal(n,2);assert.equal(count(h,'updateUser'),1);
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
  const tree=harness({query}).render('src/app/(auth)/update-password/update-password-form.tsx');assert.equal(nodes(tree).filter(n=>n.type==='form').length,0);assert.doesNotMatch(text(tree),/PRIVATE_RAW|legacy|synthetic-access/);assert.ok(nodes(tree).some(n=>n.type==='a'&&/^\/(?:forgot-password|en\/pembeli\/lupa-password)(?:\?|$)/.test(n.props.href)));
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
 const h=harness({query:resetQuery({next:target}),actionTransportThrows:'update'});const file='src/app/(auth)/update-password/update-password-form.tsx';
 assert.equal((await clickContinue(h)).status,'verified');
 const result=await updateForm(h).props.action(passwordForm({next:target}));assert.equal(result.status,'unknown');assert.equal(result.terminal,true);
 const after=h.render(file);assert.equal(nodes(after).filter(n=>n.type==='form').length,0);assert.equal(count(h,'transport'),1);assert.equal(h.navigation.length,0);assert.doesNotMatch(text(after),/PRIVATE/);
});
test('actual forgot UI request preserves hidden context and handles transport loss safely',async()=>{
 const h=harness({query:new URLSearchParams({next:target}).toString(),actionTransportThrows:true});const file='src/app/(auth)/forgot-password/page.tsx';const tree=h.render(file);
 const f=nodes(tree).find(n=>n.type==='form');assert.ok(f);const r=await f.props.action(form({email:'a@example.invalid',next:target}));assert.equal(r.status,'request_unavailable');assert.equal(count(h,'transport'),1);assert.doesNotMatch(text(h.render(file)),/PRIVATE/);
});
test('direct DAL validates inputs, and malformed/duplicate context never reaches a client',async()=>{
 for(const name of ['requestPasswordRecovery','beginPasswordRecovery','completePasswordRecovery']){
  const h=harness();const dal=h.load('src/lib/password-recovery.server.ts');const r=await dal[name](new Blob(['bad']),h.pure().getRecoveryContext());assert.equal(r.success,false);assert.equal(h.calls.length,0);
 }
 for(const name of ['context','locale','next'])for(const kind of ['request','update']){
  const h=harness(),f=kind==='request'?form({email:'a@example.invalid'}):passwordForm();f.append(name,'marketing');f.append(name,'extra');assert.equal((await h.runAction(kind,f)).status,'validation_error');assert.equal(h.calls.length,0);
 }
});
test('update UI success shows confirmation with safe login link, no auto navigation or token',()=>{
 const state={status:'updated',success:true,error:null,terminal:true,loginHref:'/en/pembeli/login?next=%2Fen',requestHref:'/forgot-password?next=%2Fen'};
 const h=harness({query:'token_hash='+PROOF+'&type=recovery',state});const tree=nodes(h.render('src/app/(auth)/update-password/update-password-form.tsx'));
 assert.equal(h.navigation.length,0);assert.equal(tree.filter(n=>n.type==='form').length,0);
 assert.match(JSON.stringify(tree.map(n=>n.props&&n.props.children)),/Kata sandi berhasil diganti/);
 const link=tree.find(n=>n.type==='a'&&n.props.href===state.loginHref);assert.ok(link);assert.ok(!link.props.href.includes(PROOF));
 assert.ok(!tree.some(n=>n.type==='a'&&n.props.href===state.requestHref));
});

// ---- Web Marketing buyer recovery requests the shared email LINK (spec v0.5 §4.7 / U10) ----
const BUYER='src/app/[locale]/(marketing)/pembeli/lupa-password/page.tsx', UPDATE_FORM='src/app/(auth)/update-password/update-password-form.tsx';
const buyer=(o={})=>harness({locale:'en',query:new URLSearchParams({next:target}).toString(),...o});
const inputs=(tree)=>nodes(tree).filter(n=>n.type==='input');
test('buyer recovery renders a link request only: email field, no code or new-password inputs, localized safe login link',()=>{
 for(const locale of ['en','id']){
  const tree=buyer({locale,query:new URLSearchParams({next:locale==='en'?target:'/checkout?program=web'}).toString()}).render(BUYER);
  assert.equal(nodes(tree).filter(n=>n.type==='form').length,1);
  assert.deepEqual(inputs(tree).filter(n=>n.props.type!=='hidden').map(n=>n.props.type),['email']);
  assert.ok(!inputs(tree).some(n=>n.props.type==='password'||n.props.autoComplete==='one-time-code'||n.props.name==='token_hash'));
  assert.doesNotMatch(text(tree),/\bcode\b|\bkode\b|OTP/i);
  const login=nodes(tree).find(n=>n.type==='a'&&/pembeli\/login\?/.test(n.props.href));assert.ok(login);
  const u=new URL(login.props.href,ORIGIN);assert.equal(u.pathname,locale==='en'?'/en/pembeli/login':'/pembeli/login');
  if(locale==='en')assert.equal(new URL(u.searchParams.get('next'),ORIGIN).searchParams.get('modules'),modules);
 }
});
test('buyer recovery submit requests the shared link once with marketing context, locale and full 50-module next',async()=>{
 const h=buyer();const f=nodes(h.render(BUYER)).find(n=>n.type==='form');
 const r=await f.props.action(form({email:' user@example.invalid '}));assert.equal(r.status,'request_accepted');
 assert.equal(count(h,'resetPasswordForEmail'),1);assert.equal(count(h,'verifyOtp'),0);assert.equal(count(h,'updateUser'),0);
 const call=h.calls.find(c=>c[0]==='resetPasswordForEmail');assert.equal(call[1],'user@example.invalid');
 const u=new URL(call[2].redirectTo);assert.equal(u.origin,ORIGIN);assert.equal(u.pathname,'/en/pembeli/atur-ulang-password');
 assert.equal(u.searchParams.get('context'),'marketing');assert.equal(u.searchParams.get('locale'),'en');
 assert.equal(new URL(u.searchParams.get('next'),ORIGIN).searchParams.get('modules'),modules);
});
test('buyer recovery acknowledgement is neutral, no delivery claim/address echo, and offers return + new request',()=>{
 for(const locale of ['en','id']){
  const tree=buyer({locale,state:{status:'request_accepted',email:'user@example.invalid'}}).render(BUYER);const all=text(tree);
  assert.match(all,locale==='en'?/If .*eligible/i:/Jika .*memenuhi syarat/i);assert.match(all,/Spam/);
  assert.doesNotMatch(all,/user@example\.invalid|we sent|telah (?:kami )?kirim|sudah kami kirim|\bcode\b|\bkode\b|60/i);
  assert.ok(nodes(tree).some(n=>n.type==='a'&&/pembeli\/login\?/.test(n.props.href)));
  assert.ok(nodes(tree).some(n=>n.type==='button'&&n.props.type==='submit'),'resend link request available');
 }
});
for(const [status,re] of [['rate_limited',/Too many requests/],['validation_error',/Invalid email/],['request_unavailable',/couldn't|could not/i],['configuration_error',/couldn't|could not/i]])test('buyer recovery '+status+' shows safe localized feedback, never acknowledgement',()=>{
 const tree=buyer({state:{status,email:''}}).render(BUYER);const all=text(tree);assert.match(all,re);assert.doesNotMatch(all,/reset link will be sent/);assert.ok(!nodes(tree).some(n=>n.props?.role==='status'));
 assert.ok(nodes(tree).some(n=>n.props?.role==='alert'));
});
test('buyer recovery invalid email and transport loss: no provider call/replay, no private text',async()=>{
 const bad=buyer();const r1=await nodes(bad.render(BUYER)).find(n=>n.type==='form').props.action(form({email:'not-an-email'}));assert.equal(r1.status,'validation_error');assert.equal(count(bad,'resetPasswordForEmail'),0);
 const h=buyer({actionTransportThrows:true});const r=await nodes(h.render(BUYER)).find(n=>n.type==='form').props.action(form({email:'a@example.invalid'}));
 assert.equal(r.status,'request_unavailable');assert.equal(count(h,'transport'),1);assert.doesNotMatch(JSON.stringify(r)+text(h.render(BUYER)),/PRIVATE/);
});
test('signed-in security contract requestRecoveryCodeAction(email,next,locale) is preserved',async()=>{
 const h=harness();const fn=h.load('src/app/[locale]/(marketing)/pembeli/lupa-password/actions.ts').requestRecoveryCodeAction;assert.equal(typeof fn,'function');
 assert.deepEqual(await fn('a@example.invalid','/en/pembeli/akun','en'),{status:'request_accepted'});assert.equal(count(h,'resetPasswordForEmail'),1);
});
test('marketing "request new link" returns to the localized buyer page, LMS keeps /forgot-password',()=>{
 const p=harness().pure();assert.equal(p.getRecoveryContext().requestHref,'/forgot-password');
 const en=new URL(p.getRecoveryContext({context:'marketing',next:target}).requestHref,ORIGIN);assert.equal(en.pathname,'/en/pembeli/lupa-password');assert.equal(new URL(en.searchParams.get('next'),ORIGIN).searchParams.get('modules'),modules);
 assert.equal(new URL(p.getRecoveryContext({context:'marketing',next:'/checkout?program=web'}).requestHref,ORIGIN).pathname,'/pembeli/lupa-password');
});
test('verified Marketing form requires 8 characters and LMS still accepts 6',async()=>{
 const next={context:'marketing',next:target}, m=harness({query:resetQuery(next)});
 assert.equal((await clickContinue(m)).status,'verified');
 assert.equal(inputs(m.render(UPDATE_FORM)).find(n=>n.props.name==='password').props.minLength,8);
 const r=await updateForm(m).props.action(passwordForm({...next,password:'seven77',confirmPassword:'seven77'}));
 assert.equal(r.status,'validation_error');assert.equal(count(m,'updateUser'),0);assert.match(r.error,/8/);
 assert.equal((await updateForm(m).props.action(passwordForm({...next,password:'eight888',confirmPassword:'eight888'}))).status,'updated');
 const l=harness({query:resetQuery()});await clickContinue(l);
 assert.equal(inputs(l.render(UPDATE_FORM)).find(n=>n.props.name==='password').props.minLength,6);
 assert.equal((await updateForm(l).props.action(passwordForm({password:'six666',confirmPassword:'six666'}))).status,'updated');assert.equal(count(l,'updateUser'),1);
});
test('scanner GET renders only an explanation and Lanjutkan Reset; no input or provider calls',()=>{
 const h=harness({query:resetQuery({next:target})});const tree=h.render(UPDATE_FORM);
 assert.equal(h.calls.length,0);assert.equal(h.cookieWrites.length,0);assert.equal(inputs(tree).length,0);
 assert.ok(nodes(tree).some(n=>n.type==='button'&&text(n)==='Lanjutkan Reset'));
 assert.doesNotMatch(JSON.stringify(tree),new RegExp(PROOF));
});
test('verified Lanjutkan sets a scoped 600s HttpOnly marker and shows a tokenless password form',async()=>{
 const h=harness({query:resetQuery({next:target})});const r=await clickContinue(h);
 assert.equal(r.status,'verified');assert.equal(count(h,'verifyOtp'),1);assert.equal(count(h,'getUser'),1);assert.equal(count(h,'updateUser'),0);
 assert.equal(h.cookieWrites.length,1);const [{value,options}]=h.cookieWrites;
 assert.equal(options.path,'/');assert.equal(options.secure,true);assert.equal(options.httpOnly,true);
 assert.equal(options.sameSite,'strict');assert.equal(options.maxAge,600);
 const fields=inputs(h.render(UPDATE_FORM));assert.equal(fields.filter(n=>n.props.type==='password').length,2);
 assert.equal(fields.find(n=>n.props.name==='next').props.value,target);
 assert.ok(!fields.some(n=>n.props.name==='token_hash'));assert.equal(h.history.length,1);
 assert.doesNotMatch(JSON.stringify([r,value,fields,h.history,h.navigation]),new RegExp(PROOF+'|synthetic-access'));
});
for(const [failure,overrides] of [
 ['expired',{verifyOtp:{data:{user:null,session:null},error:{code:'otp_expired',message:'PRIVATE'}}}],
 ['rejected',{verifyOtp:{data:{user:null,session:null},error:{code:'unexpected_failure'}}}],
 ['throws',{verifyOtp:()=>{throw new Error('PRIVATE VERIFY');}}],
 ['different fresh user',{getUser:user(B)}],
 ['action transport',{actionTransportThrows:true}],
])test('Lanjutkan with '+failure+' shows terminal rejection, never password fields',async()=>{
 const h=harness({query:resetQuery({next:target}),...overrides});
 const r=await clickContinue(h);assert.equal(r.status,'invalid_proof');assert.equal(r.terminal,true);
 assert.equal(count(h,failure==='action transport'?'transport':'verifyOtp'),1);
 const tree=h.render(UPDATE_FORM);assert.equal(inputs(tree).length,0);assert.equal(nodes(tree).filter(n=>n.type==='form').length,0);
 assert.match(text(tree),/tidak dapat diverifikasi/);assert.doesNotMatch(text(tree)+JSON.stringify(r),/PRIVATE/);
 assert.ok(nodes(tree).some(n=>n.type==='a'&&new URL(n.props.href,ORIGIN).pathname==='/en/pembeli/lupa-password'));
 assert.ok(nodes(tree).some(n=>n.type==='a'&&new URL(n.props.href,ORIGIN).pathname==='/en/pembeli/login'));
 assert.equal(count(h,'updateUser'),0);assert.equal(h.cookieJar.size,0);
});
for(const [invalid,mutate] of [
 ['expired',(h)=>h.advance(600_000)],
 ['tampered',(h)=>{const [entry]=h.cookieJar.values();entry.value+='x';}],
 ['missing',(h)=>h.cookieJar.clear()],
])test('submit with '+invalid+' marker returns invalid_proof before update',async()=>{
 const h=harness();await grant(h);mutate(h);const r=await h.runAction('update',passwordForm());
 assert.equal(r.status,'invalid_proof');assert.equal(count(h,'updateUser'),0);assert.equal(h.cookieJar.size,0);
});
test('verification signing configuration fails closed without consuming the proof',async()=>{
 const h=harness({query:resetQuery(),env:{SUPABASE_SERVICE_ROLE_KEY:undefined}});
 assert.equal((await clickContinue(h)).status,'invalid_proof');assert.equal(count(h,'verifyOtp'),0);assert.equal(h.cookieJar.size,0);
});
const BUYER_RESET = 'src/app/[locale]/(marketing)/pembeli/atur-ulang-password/page.tsx';
const hasMarketingBanner = (tree) => nodes(tree).some(n => /bg-login-2\.webp/.test(n.props?.style?.backgroundImage ?? ''));

test('Indonesian Marketing requests use the unprefixed reset route; LMS retains its URL', async () => {
 for (const [context, pathname] of [['marketing','/pembeli/atur-ulang-password'], ['lms','/update-password']]) {
  const h = harness();
  const next = '/checkout?program=web&tier=expert';
  await h.runAction('request', form({email:'a@example.invalid', context, locale:'id', next}));
  const redirect = new URL(h.calls.find(c => c[0] === 'resetPasswordForEmail')[2].redirectTo);
  assert.equal(redirect.pathname, pathname);
  assert.equal(redirect.searchParams.get('context'), context);
  assert.equal(redirect.searchParams.get('next'), context === 'marketing' ? next : null);
 }
});

test('buyer forgot password uses the Marketing split shell', () => {
 assert.ok(hasMarketingBanner(buyer().render(BUYER)));
});

for (const [locale, button, success, cta] of [
 ['id', 'Lanjutkan Reset', 'Kata sandi berhasil diganti', 'Masuk Sekarang'],
 ['en', 'Continue Reset', 'Password changed successfully', 'Sign In Now'],
]) test(`${locale} buyer reset renders the Marketing layout and shares the verified reset flow`, async () => {
 const email = 'owner@example.invalid';
 const h = harness({locale, query:resetQuery(), getUser:{error:null, data:{user:{id:A,email}}}});
 assert.equal(typeof h.load(BUYER_RESET).default, 'function', 'Marketing reset page exists');
 assert.equal(h.load(BUYER_RESET).metadata.referrer, 'no-referrer');
 const render = () => h.render(BUYER_RESET);
 const getForm = () => nodes(render()).find(n => n.type === 'form');
 const start = render();
 assert.ok(hasMarketingBanner(start));
 assert.ok(nodes(start).some(n => n.type === 'button' && text(n) === button));
 assert.equal(count(h,'verifyOtp'),0);
 assert.equal(inputs(start).length,0);
 assert.equal((await getForm().props.action(form())).status,'verified');
 assert.ok(!h.history[0].includes(PROOF) && !h.history[0].includes(email));
 const fields = inputs(render());
 assert.deepEqual(fields.filter(n => n.props.autoComplete === 'new-password').map(n => [n.props.name, n.props.type]), [['password','password'],['confirmPassword','password']]);
 const username = fields.find(n => n.props.autoComplete === 'username');
 assert.equal(username?.props.value, email);
 assert.equal(username?.props.readOnly, true);
 assert.equal(username?.props.type, 'hidden');
 assert.equal((await getForm().props.action(passwordForm({context:'marketing',locale}))).status,'updated');
 const done = render();
 assert.match(text(done),new RegExp(success));
 assert.ok(nodes(done).some(n => n.type === 'a' && text(n) === cta));
 assert.equal(count(h,'verifyOtp'),1);
 assert.equal(count(h,'signOut'),1);
 assert.equal(h.cookieWrites.at(-1).options.path,'/');
 assert.doesNotMatch(JSON.stringify(done), /owner@example.invalid/);
});

for (const [file, locale] of [[UPDATE_FORM,'id'], [BUYER_RESET,'en']]) test(`${locale} reset visibility toggles are independent and preserve password autofill hints`, async () => {
 const h = harness({locale, query:resetQuery()});
 const render = () => nodes(h.render(file));
 await render().find(n => n.type === 'form').props.action(form());
 const fields = () => render().filter(n => n.type === 'input' && n.props.autoComplete === 'new-password');
 const toggles = () => render().filter(n => n.type === 'button' && typeof n.props['aria-pressed'] === 'boolean');
 assert.deepEqual(fields().map(n => n.props.type), ['password','password']);
 assert.deepEqual(toggles().map(n => n.props.type), ['button','button']);
 assert.equal(toggles()[1].props['aria-label'], locale === 'id' ? 'Tampilkan kata sandi' : 'Show password');
 toggles()[1].props.onClick();
 assert.deepEqual(fields().map(n => n.props.type), ['password','text']);
 assert.deepEqual(toggles().map(n => n.props['aria-pressed']), [false,true]);
 assert.equal(toggles()[1].props['aria-label'], locale === 'id' ? 'Sembunyikan kata sandi' : 'Hide password');
 toggles()[1].props.onClick();
 assert.deepEqual(fields().map(n => n.props.type), ['password','password']);
 assert.equal(count(h,'updateUser'),0);
});

test('failed verification does not return a different account’s email', async () => {
 const h = harness({getUser:{error:null,data:{user:{id:B,email:'different@example.invalid'}}}});
 const result = await h.runAction('verify',proofForm());
 assert.equal(result.status,'invalid_proof');
 assert.doesNotMatch(JSON.stringify(result), /different@example.invalid/);
});

test('the marker cannot downgrade verified Marketing recovery to the LMS password policy',async()=>{
 const h=harness();await grant(h,{context:'marketing'});
 const r=await h.runAction('update',passwordForm({context:'lms',password:'six666',confirmPassword:'six666'}));
 assert.equal(r.status,'invalid_proof');assert.equal(count(h,'updateUser'),0);assert.equal(h.cookieJar.size,0);
});
