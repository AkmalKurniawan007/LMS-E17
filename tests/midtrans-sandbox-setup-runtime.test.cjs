'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const cp=require('node:child_process');
const target='../scripts/midtrans-sandbox/setup-runtime.cjs';const implementation=fs.existsSync(path.join(__dirname,target))?require(target):{prepareRuntime:()=>({}),verifyRuntime:()=>true,launchRuntime:()=>{},childEnv:()=>({})};
const testIO=new Proxy(fs,{get(t,k){if(k==='fstatSync')return fd=>{const s=fs.fstatSync(fd);if(s.isDirectory()&&s.ino===fs.statSync(os.tmpdir()).ino)return new Proxy(s,{get(t,k){return k==='mode'?0o40755:typeof t[k]==='function'?t[k].bind(t):t[k];}});return s;};return t[k];}});
const runtime=new Proxy(implementation,{get(t,k){if(['prepareRuntime','verifyRuntime','launchRuntime','verifyDependencies'].includes(k))return (opts,more)=>k==='verifyDependencies'?t[k](opts,{io:testIO,...more}):t[k]({...opts,io:testIO});return t[k];}});
const profile={NEXT_PUBLIC_SUPABASE_URL:'https://qkvjkcakxwiwmevgrgku.supabase.co',NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_dummySentinel012345678901234567890',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_dummySentinel012345678901234567890',MIDTRANS_SERVER_KEY:'SB-Mid-server-dummySentinel',MIDTRANS_SIGNATURE_SECRET_KEY:'DUMMY_SEPARATE_SIGNATURE',NEXT_PUBLIC_MIDTRANS_CLIENT_KEY:'SB-Mid-client-dummySentinel',MIDTRANS_MERCHANT_ID:'DUMMY_MERCHANT',MIDTRANS_GATEWAY_ACCOUNT_ID:'12345678-1234-1234-1234-123456789abc',MIDTRANS_IS_PRODUCTION:'false',NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION:'false',NEXT_PUBLIC_SITE_URL:'http://localhost:3100'};
const parsed=()=>require('../scripts/midtrans-sandbox/setup-core.cjs').parseProfile(Object.entries(profile).map(([k,v])=>`${k}=${v}`).join('\n'));
function fixture(fn){const root=fs.mkdtempSync(path.join(os.tmpdir(),'midtrans-runtime-test-'));const source=path.join(root,'source'),dest=path.join(root,'mirror');fs.chmodSync(root,0o700);fs.mkdirSync(source);for(const d of ['src','public','messages','node_modules'])fs.mkdirSync(path.join(source,d));for(const [f,v] of Object.entries({'package.json':'{"dependencies":{"next":"16.3.3"}}','package-lock.json':'{}','next.config.ts':'export default {};','tsconfig.json':'{}','postcss.config.mjs':'export default {};','next-env.d.ts':'','src/a.ts':'export {};','messages/en.json':'{}','public/a.svg':'<svg/>','.env.local':'ORIGINAL_SECRET_SENTINEL','.ENV.production':'ORIGINAL_SECRET_SENTINEL'}))fs.writeFileSync(path.join(source,f),v);try{const result=fn({source,dest,root});if(result?.then)return result.finally(()=>fs.rmSync(root,{recursive:true}));fs.rmSync(root,{recursive:true});return result;}catch(e){fs.rmSync(root,{recursive:true});throw e;}}
test('mirror allowlist excludes forbidden names and has source hashes; verifies tampering',()=>fixture(({source,dest})=>{const manifest=runtime.prepareRuntime({source,dest});assert.equal(manifest.kind,'midtrans-sandbox-mirror-v1');assert.equal(fs.existsSync(path.join(dest,'.env.local')),false);assert.equal(fs.existsSync(path.join(dest,'.ENV.production')),false);assert.equal(fs.readlinkSync(path.join(dest,'node_modules')),path.join(source,'node_modules'));assert.equal(runtime.verifyRuntime({source,dest}).kind,'midtrans-sandbox-mirror-v1');fs.writeFileSync(path.join(dest,'src/a.ts'),'tampered');assert.throws(()=>runtime.verifyRuntime({source,dest}));}));
test('mirror preserves nested and top-level empty allowlisted directories',()=>fixture(({source,dest})=>{
 fs.mkdirSync(path.join(source,'src/nested/empty'),{recursive:true});
 fs.unlinkSync(path.join(source,'messages/en.json'));
 const manifest=runtime.prepareRuntime({source,dest});
 for(const rel of ['src/nested','src/nested/empty','messages'])assert.ok(fs.statSync(path.join(dest,rel)).isDirectory());
 assert.deepEqual(manifest.directories,['src','src/nested','src/nested/empty','public','messages']);
 assert.deepEqual(runtime.verifyRuntime({source,dest}).directories,manifest.directories);
}));
for(const side of ['source','mirror']){
 test(`verifier rejects an added empty directory in the ${side}`,()=>fixture(({source,dest})=>{
  runtime.prepareRuntime({source,dest});
  fs.mkdirSync(path.join(side==='source'?source:dest,'src/extra'),{mode:0o700});
  assert.throws(()=>runtime.verifyRuntime({source,dest}),/MIRROR_CHANGED/);
 }));
 test(`verifier rejects a removed empty directory in the ${side}`,()=>fixture(({source,dest})=>{
  fs.mkdirSync(path.join(source,'src/nested/empty'),{recursive:true});
  runtime.prepareRuntime({source,dest});
  fs.rmdirSync(path.join(side==='source'?source:dest,'src/nested/empty'));
  assert.throws(()=>runtime.verifyRuntime({source,dest}),/MIRROR_CHANGED/);
 }));
}
const mirrorMarker='.midtrans-sandbox-mirror.json';
test('legacy marker without directory inventory is rejected and not rebaselined',()=>fixture(({source,dest})=>{
 const manifest=runtime.prepareRuntime({source,dest});
 delete manifest.directories;
 const legacy=JSON.stringify(manifest);
 const marker=path.join(dest,mirrorMarker);
 fs.writeFileSync(marker,legacy);
 assert.throws(()=>runtime.verifyRuntime({source,dest}),/MIRROR_MARKER/);
 assert.equal(fs.readFileSync(marker,'utf8'),legacy);
}));
test('pinned launch scan checks directory inventory immediately before spawn',()=>fixture(({source,dest})=>{
 runtime.prepareRuntime({source,dest});
 let reads=0;
 const io=new Proxy(testIO,{get(t,k){
  if(k==='openSync')return (p,...args)=>{
   if(String(p).endsWith('/'+mirrorMarker)&&++reads===3)fs.mkdirSync(path.join(dest,'src/extra'),{mode:0o700});
   return fs.openSync(p,...args);
  };
  return t[k];
 }});
 const wouldSpawn=()=>assert.fail('unexpected spawn');
 const verifyDependencies=()=>({nextBin:path.join(source,'node_modules/next/dist/bin/next')});
 assert.throws(()=>implementation.launchRuntime({source,dest,profile:parsed(),io,spawn:wouldSpawn,verifyDependencies}),/MIRROR_CHANGED/);
 assert.equal(reads,3);
 assert.equal(fs.existsSync(path.join(dest,'.midtrans-runtime-start-attempt.json')),false);
}));
test('new nested entries sync their containing directory before continuing mirror copy',()=>fixture(({source,dest})=>{
 fs.mkdirSync(path.join(source,'src/a/b/empty'),{recursive:true});
 fs.writeFileSync(path.join(source,'src/a/b/file.ts'),'export {};');
 const events=[];
 const io=new Proxy(testIO,{get(t,k){
  if(k==='mkdirSync')return (name,opts)=>{
   fs.mkdirSync(name,opts);
   events.push(['mkdir',fs.realpathSync(name)]);
  };
  if(k==='fsyncSync')return fd=>{
   fs.fsyncSync(fd);
   events.push(['sync',fs.readlinkSync(`/proc/self/fd/${fd}`)]);
  };
  return t[k];
 }});
 implementation.prepareRuntime({source,dest,io});
 for(const rel of ['src/a','src/a/b','src/a/b/empty']){
  const child=path.join(dest,rel),i=events.findIndex(([kind,p])=>kind==='mkdir'&&p===child);
  assert.notEqual(i,-1,`missing mkdir: ${rel}`);
  assert.deepEqual(events[i+1],['sync',path.dirname(child)],`parent not synced after mkdir: ${rel}`);
 }
 const file=path.join(dest,'src/a/b/file.ts'),fileSync=events.findIndex(([kind,p])=>kind==='sync'&&p===file);
 assert.notEqual(fileSync,-1);
 assert.deepEqual(events[fileSync+1],['sync',path.dirname(file)]);
 assert.deepEqual(events.slice(-3),[['sync',path.join(dest,mirrorMarker)],['sync',dest],['sync',path.dirname(dest)]]);
}));
for(const code of ['EIO','EEXIST'])test(`parent fsync failure (${code}) blocks preparation and retains the partial mirror`,()=>fixture(({source,dest})=>{
 fs.mkdirSync(path.join(source,'src/a/b/empty'),{recursive:true});
 let faults=0;
 const io=new Proxy(testIO,{get(t,k){
  if(k==='fsyncSync')return fd=>{
   if(fs.readlinkSync(`/proc/self/fd/${fd}`)===path.join(dest,'src/a')){
    faults++;
    throw Object.assign(new Error('DUMMY_PARENT_FSYNC_FAILED'),{code});
   }
   return fs.fsyncSync(fd);
  };
  return t[k];
 }});
 assert.throws(()=>implementation.prepareRuntime({source,dest,io}),/MIRROR_PREPARE_REJECTED/);
 assert.equal(faults,1);
 assert.ok(fs.statSync(path.join(dest,'src/a/b')).isDirectory());
 assert.equal(fs.existsSync(path.join(dest,mirrorMarker)),false);
 assert.throws(()=>runtime.prepareRuntime({source,dest}),/MIRROR_PREPARE_REJECTED/);
 assert.equal(fs.existsSync(path.join(dest,mirrorMarker)),false);
}));
const sourceDataExclusions=['public/data_siswa_a.csv','public/data_siswa_b.xlsx','public/template_siswa.csv','public/template_siswa.xlsx'];
function denyDataOpen(){let attempts=0;return {get attempts(){return attempts;},io:new Proxy(testIO,{get(t,k){if(k==='openSync')return (p,...args)=>{if(sourceDataExclusions.some(rel=>String(p).endsWith('/'+path.basename(rel)))){attempts++;throw new Error('DUMMY_DATA_MUST_NOT_OPEN');}return fs.openSync(p,...args);};return t[k];}})};}
test('exact four public data paths omitted before any source open, with unchanged bytes and ordinary assets',()=>fixture(({source,dest})=>{
 const before={};for(const rel of sourceDataExclusions){const bytes=Buffer.from('DUMMY_STUDENT_DATA_CANARY:'+rel);fs.writeFileSync(path.join(source,rel),bytes);before[rel]=bytes;}
 const guarded=denyDataOpen();const manifest=implementation.prepareRuntime({source,dest,io:guarded.io});
 assert.deepEqual(manifest.sourceExclusions,sourceDataExclusions);assert.equal(guarded.attempts,0);
 for(const rel of sourceDataExclusions){assert.equal(Object.hasOwn(manifest.entries,rel),false);assert.equal(Object.hasOwn(manifest.sourceIdentities,rel),false);assert.equal(fs.existsSync(path.join(dest,rel)),false);assert.deepEqual(fs.readFileSync(path.join(source,rel)),before[rel]);fs.appendFileSync(path.join(source,rel),'DUMMY_CHANGED_OUTSIDE_SCOPE');}
 assert.equal(fs.readFileSync(path.join(dest,'public/a.svg'),'utf8'),'<svg/>');
 assert.equal(implementation.verifyRuntime({source,dest,io:guarded.io}).kind,'midtrans-sandbox-mirror-v1');assert.equal(guarded.attempts,0);
 assert.doesNotMatch(fs.readFileSync(path.join(dest,'.midtrans-sandbox-mirror.json'),'utf8'),/DUMMY_STUDENT_DATA_CANARY|DUMMY_CHANGED/);
}));
test('destination never exempts any excluded source path as file, link or directory, before open',()=>{
 for(const rel of sourceDataExclusions)for(const kind of ['file','link','directory'])fixture(({source,dest})=>{
  runtime.prepareRuntime({source,dest});const target=path.join(dest,rel);
  if(kind==='file')fs.writeFileSync(target,'DUMMY_DESTINATION_DATA',{mode:0o600});
  else if(kind==='link')fs.symlinkSync(path.join(source,'public/a.svg'),target);
  else fs.mkdirSync(target,{mode:0o700});
  const guarded=denyDataOpen();assert.throws(()=>implementation.verifyRuntime({source,dest,io:guarded.io}));assert.equal(guarded.attempts,0);
 });
});
test('source exclusions cannot expand through marker tampering',()=>{
 for(const scope of [undefined,[],[...sourceDataExclusions,'src/a.ts'],[...sourceDataExclusions,sourceDataExclusions[0]]])fixture(({source,dest})=>{
  runtime.prepareRuntime({source,dest});const marker=path.join(dest,'.midtrans-sandbox-mirror.json'),m=JSON.parse(fs.readFileSync(marker,'utf8'));if(scope===undefined)delete m.sourceExclusions;else m.sourceExclusions=scope;fs.writeFileSync(marker,JSON.stringify(m));assert.throws(()=>runtime.verifyRuntime({source,dest}),/MIRROR_MARKER/);
 });
});
test('same basename elsewhere, case variants and unrelated unsupported extensions still reject',()=>{
 for(const rel of ['src/data_siswa_a.csv','public/nested/template_siswa.xlsx','public/DATA_SISWA_A.csv','public/unrelated.csv','public/unrelated.xlsx'])fixture(({source,dest})=>{fs.mkdirSync(path.dirname(path.join(source,rel)),{recursive:true});fs.writeFileSync(path.join(source,rel),'DUMMY_NOT_EXCLUDED');assert.throws(()=>runtime.prepareRuntime({source,dest}),/MIRROR_FILE/);assert.equal(fs.existsSync(dest),false);});
});
test('selected source hardlink and oversized ordinary file gates remain closed',()=>{
 fixture(({source,dest})=>{fs.linkSync(path.join(source,'src/a.ts'),path.join(source,'src/hardlink.ts'));assert.throws(()=>runtime.prepareRuntime({source,dest}),/MIRROR_FILE/);});
 fixture(({source,dest})=>{const fd=fs.openSync(path.join(source,'public/oversize.txt'),'wx');try{fs.ftruncateSync(fd,134217729);}finally{fs.closeSync(fd);}assert.throws(()=>runtime.prepareRuntime({source,dest}),/MIRROR_FILE/);});
});
test('refuses existing/original/inside-source target and nondependency symlinks',()=>fixture(({source,dest})=>{assert.throws(()=>runtime.prepareRuntime({source,dest:source}));assert.throws(()=>runtime.prepareRuntime({source,dest:path.join(source,'mirror')}));fs.symlinkSync(path.join(source,'package.json'),path.join(source,'src/link.ts'));assert.throws(()=>runtime.prepareRuntime({source,dest}));}));
test('nested dotenv and private export never read/copied; source mutation stops launch',()=>fixture(({source,dest})=>{fs.writeFileSync(path.join(source,'src/.env.secret'),'canary');fs.writeFileSync(path.join(source,'src/private-export.json'),'canary');assert.throws(()=>runtime.prepareRuntime({source,dest}));}));
test('child environment ignores all ambient secrets and unsafe Node options',()=>{const ambient={SMTP_PASS:'canary',NODE_OPTIONS:'--require=canary',HTTP_PROXY:'canary',GOOGLE_SECRET:'canary',MIDTRANS_SIGNATURE_SECRET_KEY:'AMBIENT_NOT_THE_PROFILE'};const saved=Object.fromEntries(Object.keys(ambient).map(k=>[k,process.env[k]]));let env;try{Object.assign(process.env,ambient);env=runtime.childEnv(parsed());}finally{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}assert.equal(env.MIDTRANS_SERVER_KEY,profile.MIDTRANS_SERVER_KEY);assert.equal(env.MIDTRANS_SIGNATURE_SECRET_KEY,'DUMMY_SEPARATE_SIGNATURE');assert.equal(Object.hasOwn(env,'NEXT_PUBLIC_MIDTRANS_SIGNATURE_SECRET_KEY'),false);assert.equal(env.NEXT_TELEMETRY_DISABLED,'1');assert.equal(env.NEXT_PUBLIC_SITE_URL,'http://localhost:3100');assert.equal(env.SMTP_PASS,undefined);assert.equal(env.NODE_OPTIONS,undefined);assert.equal(env.HTTP_PROXY,undefined);assert.equal(env.HOME,undefined);assert.equal(env.PATH,'/usr/bin:/bin');});
test('fake launcher uses verified mirror only, direct Next, localhost hostname, no hooks/logs',async()=>fixture(async({source,dest})=>{runtime.prepareRuntime({source,dest});let launch;const fake=(exe,args,opts)=>{launch={exe,args,opts};return {on(){return this;}};};const running=runtime.launchRuntime({source,dest,profile:parsed(),spawn:fake,waitForListen:async()=>true,verifyDependencies:()=>({nextBin:path.join(source,'node_modules/next/dist/bin/next')})});await running.ready;assert.deepEqual(launch.args,[path.join(source,'node_modules/next/dist/bin/next'),'dev','/proc/self/fd/3','--webpack','--hostname','localhost','--port','3100']);assert.match(launch.opts.cwd,/^\/proc\/self\/fd\/\d+$/);assert.deepEqual(launch.opts.stdio.slice(0,3),['ignore','ignore','ignore']);assert.equal(typeof launch.opts.stdio[3],'number');assert.equal(launch.opts.shell,false);assert.equal(launch.opts.env.NODE_OPTIONS,undefined);fs.writeFileSync(path.join(dest,'.env'),'canary');assert.throws(()=>runtime.launchRuntime({source,dest,profile:parsed(),spawn:()=>assert.fail('spawn forbidden'),verifyDependencies:()=>({})}));}));
test('runtime launch hostname is localhost so default-locale origin matches NextURL normalization while loopback stays 127.0.0.1:3100',async()=>fixture(async({source,dest})=>{runtime.prepareRuntime({source,dest});let launch;const fake=(exe,args,opts)=>{launch={exe,args,opts};return {on(){return this;}};};const running=runtime.launchRuntime({source,dest,profile:parsed(),spawn:fake,waitForListen:async()=>true,verifyDependencies:()=>({nextBin:path.join(source,'node_modules/next/dist/bin/next')})});await running.ready;const i=launch.args.indexOf('--hostname');assert.notEqual(i,-1);assert.equal(launch.args[i+1],'localhost');assert.equal(launch.args[launch.args.indexOf('--port')+1],'3100');assert.equal(launch.args.includes('0.0.0.0'),false);assert.equal(launch.args.includes('127.0.0.1'),false);}));
test('runtime rejects explicit nonstring signature instead of synthesizing undefined/null/boolean secret',()=>{for(const signature of [undefined,null,true,123]){const values={...profile,MIDTRANS_SIGNATURE_SECRET_KEY:signature};assert.throws(()=>implementation.childEnv({values}),/PROFILE_INVALID:MIDTRANS_SIGNATURE_SECRET_KEY/);}});
test('missing/blank signature blocks runtime before mirror IO, dependency probe or spawn',()=>{for(const signature of [undefined,'']){const values={...profile};if(signature===undefined)delete values.MIDTRANS_SIGNATURE_SECRET_KEY;else values.MIDTRANS_SIGNATURE_SECRET_KEY=signature;assert.throws(()=>implementation.childEnv({values}),/PROFILE_INVALID:MIDTRANS_SIGNATURE_SECRET_KEY/);assert.throws(()=>implementation.launchRuntime({source:'/DUMMY_NO_IO',dest:'/DUMMY_NO_IO_MIRROR',profile:{values},io:new Proxy({},{get(){assert.fail('no IO before signature validation');}}),spawn:()=>assert.fail('no spawn'),verifyDependencies:()=>assert.fail('no probe')}),/PROFILE_INVALID:MIDTRANS_SIGNATURE_SECRET_KEY/);}});
test('missing Linux SWC fails closed before spawning',()=>fixture(({source,dest})=>{runtime.prepareRuntime({source,dest});assert.throws(()=>runtime.launchRuntime({source,dest,profile:parsed(),spawn:()=>assert.fail('spawn forbidden')}),/RUNTIME_DEPENDENCIES/);}));
test('descriptor mirror rejects substituted source directory without opening outside canary',()=>fixture(({source,dest})=>{const outside=path.join(path.dirname(source),'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'a.ts'),'outside-canary');let attacked=false,openedOutside=false;const io=new Proxy(testIO,{get(t,k){if(k==='openSync')return (p,flags,...args)=>{if(String(p).endsWith('/src')&&!attacked){attacked=true;fs.renameSync(path.join(source,'src'),path.join(source,'old-src'));fs.symlinkSync(outside,path.join(source,'src'));}if(String(p).includes('/outside/'))openedOutside=true;return fs.openSync(p,flags,...args);};return t[k];}});assert.throws(()=>implementation.prepareRuntime({source,dest,io}));assert.equal(attacked,true);assert.equal(openedOutside,false);}));
test('private dependency receipt binds lock, bytes, wrappers and fresh injected native result',()=>fixture(({source,root})=>{const crypto=require('node:crypto'),hash=b=>crypto.createHash('sha256').update(b).digest('hex');const base=path.join(root,'private');fs.mkdirSync(base,{mode:0o700});const modules=path.join(base,'modules');fs.mkdirSync(modules,{mode:0o700});const specs=[['@next/swc-linux-x64-gnu','next','16.3.3'],['@tailwindcss/oxide-linux-x64-gnu','@tailwindcss/oxide','4.3.3'],['lightningcss-linux-x64-gnu','lightningcss','1.32.0'],['@img/sharp-linux-x64','sharp','0.35.4'],['@img/sharp-libvips-linux-x64','sharp','1.3.3']];const lock={packages:{}};const packages=[];for(const [name,parent,version]of specs){const dir=path.join(modules,name);fs.mkdirSync(dir,{recursive:true,mode:0o700});const content=JSON.stringify({name,version});fs.writeFileSync(path.join(dir,'package.json'),content,{mode:0o600});const parentVersion=parent==='sharp'?'0.35.4':version;const parentDir=path.join(source,'node_modules',parent);fs.mkdirSync(parentDir,{recursive:true});const parentMeta=fs.existsSync(path.join(parentDir,'package.json'))?JSON.parse(fs.readFileSync(path.join(parentDir,'package.json'))):{name:parent,version:parentVersion,optionalDependencies:{}};parentMeta.optionalDependencies[name]=version;fs.writeFileSync(path.join(parentDir,'package.json'),JSON.stringify(parentMeta));const integrity='sha512-'+Buffer.alloc(64,1).toString('base64');lock.packages['node_modules/'+name]={version,integrity};packages.push({name,parent,parentVersion,version,integrity,path:dir,files:{'package.json':hash(content)}});}
for(const file of ['next/dist/bin/next','typescript/lib/typescript.js','react/index.js','react-dom/index.js','next-intl/package.json','@tailwindcss/postcss/package.json']){fs.mkdirSync(path.dirname(path.join(source,'node_modules',file)),{recursive:true});fs.writeFileSync(path.join(source,'node_modules',file),'{}');}fs.writeFileSync(path.join(source,'package-lock.json'),JSON.stringify(lock));const receipt={action:'official_private_linux_native_dependencies',root:base,complete:true,registry:'https://registry.npmjs.org',packages};let probed=0;const probe=()=>{probed++;return {loaded:['@next/swc-linux-x64-gnu','@tailwindcss/oxide','lightningcss','sharp']};};const result=runtime.verifyDependencies(source,{receipt,probe});assert.equal(result.nodePath,modules);assert.equal(probed,1);assert.throws(()=>runtime.verifyDependencies(source,{receipt,probe:()=>({loaded:[]})}));assert.throws(()=>runtime.verifyDependencies(source,{receipt,probe:()=>{fs.appendFileSync(path.join(modules,packages[0].name,'package.json'),' ');return {loaded:['@next/swc-linux-x64-gnu','@tailwindcss/oxide','lightningcss','sharp']};}}),/RUNTIME_DEPENDENCIES/);fs.writeFileSync(path.join(modules,packages[0].name,'package.json'),JSON.stringify({name:packages[0].name,version:packages[0].version}));const changed=structuredClone(receipt);changed.packages[0].integrity='wrong';assert.throws(()=>runtime.verifyDependencies(source,{receipt:changed,probe:()=>assert.fail('no native probe before validation')}));fs.appendFileSync(path.join(modules,packages[0].name,'package.json'),' ');assert.throws(()=>runtime.verifyDependencies(source,{receipt,probe:()=>assert.fail('no native probe after mutation')}));}));
test('launch lifecycle never claims readiness on child error or failed listen',async()=>fixture(async({source,dest})=>{runtime.prepareRuntime({source,dest});const {EventEmitter}=require('node:events');const spawn=()=>{const child=new EventEmitter();child.kill=()=>{};queueMicrotask(()=>child.emit('error',new Error('dummy-secret')));return child;};const launch=runtime.launchRuntime({source,dest,profile:parsed(),spawn,verifyDependencies:()=>({nextBin:path.join(source,'node_modules/next/dist/bin/next'),nodePath:'/dummy/private/modules'}),waitForListen:async()=>{await new Promise(r=>setTimeout(r,10));return true;}});assert.ok(launch?.ready?.then);await assert.rejects(launch.ready,/RUNTIME_CHILD_FAILED/);}));
test('failed listen kills child and leaves start evidence; prior mirror never replays',async()=>fixture(async({source,dest})=>{runtime.prepareRuntime({source,dest});const {EventEmitter}=require('node:events');let killed=false;const child=new EventEmitter();child.kill=()=>{killed=true;};const launch=runtime.launchRuntime({source,dest,profile:parsed(),spawn:()=>child,waitForListen:async()=>false,verifyDependencies:()=>({nextBin:path.join(source,'node_modules/next/dist/bin/next')})});await assert.rejects(launch.ready,/RUNTIME_CHILD_FAILED/);assert.equal(killed,true);assert.ok(fs.existsSync(path.join(dest,'.midtrans-runtime-start-attempt.json')));assert.throws(()=>runtime.launchRuntime({source,dest,profile:parsed(),spawn:()=>assert.fail('no replay'),verifyDependencies:()=>({})}));}));
test('listen receipt IO failure does not leave a successful untracked child',async()=>fixture(async({source,dest})=>{runtime.prepareRuntime({source,dest});const {EventEmitter}=require('node:events');const child=new EventEmitter();let killed=false;child.kill=()=>{killed=true;};const launched=runtime.launchRuntime({source,dest,profile:parsed(),spawn:()=>child,waitForListen:async()=>true,verifyDependencies:()=>({nextBin:path.join(source,'node_modules/next/dist/bin/next')})});fs.writeFileSync(path.join(dest,'.midtrans-runtime-listening.json'),'existing evidence');await assert.rejects(launched.ready,/RUNTIME_CHILD_FAILED/);assert.equal(killed,true);}));
test('CLI prepare-runtime is operational without reading credentials',async()=>fixture(async({source,dest})=>{let output=[];const code=await require('../scripts/midtrans-sandbox/setup-cli.cjs').main(['prepare-runtime',source,dest],{fs:testIO,readProfile:()=>assert.fail('no profile at prepare'),output:s=>output.push(JSON.parse(s))});assert.equal(code,0);assert.equal(output[0].status,'MIRROR_PREPARED');assert.ok(fs.existsSync(path.join(dest,'.midtrans-sandbox-mirror.json')));}));
for(const [label,signature] of [['missing',undefined],['blank',''],['client-slot','Mid-client-DUMMY'],['oversized','x'.repeat(257)]])test(`CLI start-runtime ${label} signature rejects before receipt IO or any runtime hook`,async()=>{const values={...profile};if(signature===undefined)delete values.MIDTRANS_SIGNATURE_SECRET_KEY;else values.MIDTRANS_SIGNATURE_SECRET_KEY=signature;let reads=0;const calls=[],output=[];const forbidden=name=>{calls.push(name);assert.fail('runtime work before signature validation: '+name);};const code=await require('../scripts/midtrans-sandbox/setup-cli.cjs').main(['start-runtime','/DUMMY_SOURCE','/DUMMY_MIRROR','/DUMMY_RECEIPT'],{readProfile:()=>{reads++;return Object.entries(values).map(([k,v])=>`${k}=${v}`).join('\n');},fs:new Proxy({},{get(_t,k){return forbidden('receipt-fs:'+String(k));}}),runtime:{verifyRuntime:()=>forbidden('mirror'),verifyDependencies:()=>forbidden('dependency-probe'),portOpen:()=>forbidden('port'),launchRuntime:()=>forbidden('app-spawn')},output:s=>output.push(JSON.parse(s))});assert.equal(code,1);assert.deepEqual(output,[{status:'BLOCKED',code:'PROFILE_INVALID:MIDTRANS_SIGNATURE_SECRET_KEY'}]);assert.equal(reads,1);assert.deepEqual(calls,[]);});
test('CLI start-runtime wires reviewed dependencies, full profile and child lifecycle without real spawn',async()=>fixture(async({source,dest,root})=>{runtime.prepareRuntime({source,dest});const receipt=path.join(root,'receipt.json');fs.writeFileSync(receipt,'{}',{mode:0o600});const {EventEmitter}=require('node:events');let spawned=false,profileReads=0;const child=new EventEmitter();child.kill=()=>{};const output=[];const services={...implementation,verifyDependencies:(_source,options)=>{assert.equal(profileReads,1);assert.equal(Object.hasOwn(options,'profile'),false);assert.equal(Object.hasOwn(options,'env'),false);assert.equal(process.env.MIDTRANS_SIGNATURE_SECRET_KEY,undefined);return {nextBin:path.join(source,'node_modules/next/dist/bin/next'),nodePath:'/dummy/verified/modules'};},portOpen:async()=>false,launchRuntime:opts=>{assert.equal(profileReads,1);assert.equal(Object.isFrozen(opts.profile),true);assert.equal(opts.profile.signatureConfigured,true);assert.equal(opts.profile.runtimeBound,true);assert.equal(opts.profile.values.MIDTRANS_SIGNATURE_SECRET_KEY,'DUMMY_SEPARATE_SIGNATURE');return implementation.launchRuntime({...opts,spawn:(_exe,_args,options)=>{spawned=true;assert.equal(options.env.NODE_PATH,'/dummy/verified/modules');assert.equal(options.env.SMTP_PASS,undefined);return child;},waitForListen:async()=>true});}};const code=await require('../scripts/midtrans-sandbox/setup-cli.cjs').main(['start-runtime',source,dest,receipt],{fs:testIO,runtime:services,readProfile:()=>{profileReads++;return Object.entries(profile).map(([k,v])=>`${k}=${v}`).join('\n');},output:s=>output.push(JSON.parse(s))});assert.equal(code,0);assert.equal(profileReads,1);assert.equal(spawned,true);assert.deepEqual(output,[{status:'RUNTIME_LISTENING',providerReady:false}]);const prior=process.exitCode;try{child.emit('exit',1,null);assert.deepEqual(output[1],{status:'BLOCKED',code:'RUNTIME_CHILD_FAILED'});assert.equal(process.exitCode,1);}finally{process.exitCode=prior;}}));
test('CLI help import offline; no inherited secrets in output; unknown action sanitized',()=>{const cli=path.join(__dirname,'../scripts/midtrans-sandbox/setup-cli.cjs');assert.ok(fs.existsSync(cli));for(const args of [['--help'],['unknown']]){const result=cp.spawnSync(process.execPath,[cli,...args],{env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',SMTP_PASS:'canary',NODE_OPTIONS:''},encoding:'utf8'});assert.doesNotMatch(result.stdout+result.stderr,/canary|dummySentinel|ENOENT|stack/);assert.equal(result.status,args[0]==='--help'?0:1);assert.doesNotThrow(()=>JSON.parse(result.stdout));}});
