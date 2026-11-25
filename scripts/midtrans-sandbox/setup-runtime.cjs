'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const cp=require('node:child_process');
const net=require('node:net');
const checked=require('./setup-io.cjs');
const {KEYS,parseProfile}=require('./setup-core.cjs');
const ROOT_FILES=['package.json','package-lock.json','next.config.ts','tsconfig.json','postcss.config.mjs','next-env.d.ts'];
const ROOT_DIRS=['src','public','messages'];
// Fixed source-only scope: never open/copy/hash these bulk student data/template assets.
const SOURCE_EXCLUSIONS=Object.freeze(['public/data_siswa_a.csv','public/data_siswa_b.xlsx','public/template_siswa.csv','public/template_siswa.xlsx']);
const MARKER='.midtrans-sandbox-mirror.json';
const ATTEMPT='.midtrans-runtime-start-attempt.json';
const LOADS=['@next/swc-linux-x64-gnu','@tailwindcss/oxide','lightningcss','sharp'];
const NATIVE=['@next/swc-linux-x64-gnu','@tailwindcss/oxide-linux-x64-gnu','lightningcss-linux-x64-gnu','@img/sharp-linux-x64','@img/sharp-libvips-linux-x64'];
const PREREQUISITES=['next/dist/bin/next','typescript/lib/typescript.js','react/index.js','react-dom/index.js','next-intl/package.json','@tailwindcss/postcss/package.json'];
function fail(code){throw new Error(code);}
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function forbidden(n){return /^\.env/i.test(n)||/^(?:\.git|\.pi|\.superpowers|docs|backups?|private|exports?|credentials?|auth[-_]?store)(?:$|[-_.])/i.test(n);}
function roots(source,dest){if(!path.isAbsolute(source)||!path.isAbsolute(dest)||path.resolve(source)!==source||path.resolve(dest)!==dest||source===dest||dest.startsWith(source+'/')||source.startsWith(dest+'/'))fail('MIRROR_ROOT');return {source,dest};}
function openDirAt(fd,n,io){const h=io.openSync(checked.at(fd,n),io.constants.O_RDONLY|io.constants.O_DIRECTORY|io.constants.O_NOFOLLOW|io.constants.O_NONBLOCK);if(!io.fstatSync(h).isDirectory()){io.closeSync(h);fail('MIRROR_DIRECTORY');}return h;}
function optional(fd,n,io){try{return io.lstatSync(checked.at(fd,n));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function scan(fd,{io=fs,privateFiles=false,copy,sourceScope=false}={}){
 const entries={},identities={},directories=[];let total=0,count=0;
 function visit(parent,n,rel){
  if(SOURCE_EXCLUSIONS.includes(rel)){if(sourceScope)return;fail('MIRROR_SOURCE_ONLY_EXCLUSION');}
  if(forbidden(n))fail('MIRROR_FORBIDDEN');
  const h=io.openSync(checked.at(parent,n),io.constants.O_RDONLY|io.constants.O_NOFOLLOW|io.constants.O_NONBLOCK);
  try{
   const before=io.fstatSync(h);
   if(privateFiles&&(before.uid!==process.getuid?.()||(before.mode&0o077)!==0))fail('MIRROR_PRIVATE');
   if(before.isDirectory()){
    directories.push(rel);
    if(copy)copy(rel);
    for(const child of io.readdirSync(`/proc/self/fd/${h}`).sort())visit(h,child,rel+'/'+child);
   }else if(before.isFile()&&before.nlink===1){
    if(!/\.(?:ts|tsx|js|jsx|mjs|cjs|json|css|scss|svg|png|jpg|jpeg|webp|gif|ico|woff2?|ttf|otf|txt|pdf|mp4|webm|map)$/.test(n)||before.size>134217728||++count>10000||(total+=before.size)>1073741824)fail('MIRROR_FILE');
    const bytes=Buffer.alloc(before.size+1);let size=0,nread;
    while(size<bytes.length&&(nread=io.readSync(h,bytes,size,bytes.length-size,size))>0)size+=nread;
    if(size!==before.size)fail('MIRROR_CHANGED');
    const data=bytes.subarray(0,size);entries[rel]=hash(data);
    identities[rel]=[before.dev,before.ino,before.size,before.mtimeMs,before.ctimeMs,before.mode,before.nlink];
    if(copy)copy(rel,data);
   }else fail('MIRROR_FILE');
   if(!checked.same(before,io.fstatSync(h)))fail('MIRROR_CHANGED');
  }finally{io.closeSync(h);}
 }
 for(const n of [...ROOT_FILES,...ROOT_DIRS])if(optional(fd,n,io))visit(fd,n,n);
 if(!entries['package.json']||!entries['package-lock.json']||!entries['next.config.ts']||!entries['tsconfig.json'])fail('MIRROR_REQUIRED');
 return {entries,identities,directories};
}
function matchesInventory(snapshot,manifest){
 return JSON.stringify(snapshot.entries)===JSON.stringify(manifest.entries)&&JSON.stringify(snapshot.directories)===JSON.stringify(manifest.directories);
}
function copyEntry(fd,rel,bytes,io){
 const parts=rel.split('/'),file=bytes===undefined?undefined:parts.pop();let current=fd;const opened=[];
 try{
  for(const n of parts){
   let created=true;
   try{io.mkdirSync(checked.at(current,n),{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;created=false;}
   if(created)io.fsyncSync(current);
   current=openDirAt(current,n,io);opened.push(current);const s=io.fstatSync(current);if(s.uid!==process.getuid?.()||(s.mode&0o777)!==0o700)fail('MIRROR_PRIVATE');
  }
  if(file!==undefined){checked.writeAt(current,file,bytes,{io});io.fsyncSync(current);}
 }finally{for(const h of opened.reverse())io.closeSync(h);}
}
function dependencyDirectory(sourceFD,io){const h=openDirAt(sourceFD,'node_modules',io);io.closeSync(h);}
function prepareRuntime({source,dest,io=fs}){
 roots(source,dest);let src,parent,dst;
 try{
  src=checked.directory(source,{io});parent=checked.directory(path.dirname(dest),{io,privatePath:true});
  dependencyDirectory(src.fd,io);const before=scan(src.fd,{io,sourceScope:true});
  io.mkdirSync(checked.at(parent.fd,path.basename(dest)),{mode:0o700});dst=openDirAt(parent.fd,path.basename(dest),io);
  const copied=scan(src.fd,{io,sourceScope:true,copy:(rel,b)=>copyEntry(dst,rel,b,io)});
  const after=scan(src.fd,{io,sourceScope:true});
  if(JSON.stringify(before)!==JSON.stringify(copied)||JSON.stringify(before)!==JSON.stringify(after))fail('MIRROR_CHANGED');
  io.symlinkSync(path.join(source,'node_modules'),checked.at(dst,'node_modules'),'dir');
  const manifest={kind:'midtrans-sandbox-mirror-v1',source,dest,sourceExclusions:SOURCE_EXCLUSIONS,entries:before.entries,directories:before.directories,sourceIdentities:before.identities,sourceRoot:[io.fstatSync(src.fd).dev,io.fstatSync(src.fd).ino]};
  checked.writeAt(dst,MARKER,Buffer.from(JSON.stringify(manifest,null,2)+'\n'),{io});io.fsyncSync(dst);io.fsyncSync(parent.fd);
  verifyRuntime({source,dest,io});return manifest;
 }catch(e){if(/^MIRROR_/.test(e.message))throw e;fail('MIRROR_PREPARE_REJECTED');}finally{if(dst!==undefined)io.closeSync(dst);parent?.close();src?.close();}
}
function verifyRuntime({source,dest,io=fs}){
 roots(source,dest);let src,dst;
 try{
  src=checked.directory(source,{io});dst=checked.directory(dest,{io,privatePath:true});
  const m=JSON.parse(checked.readAt(dst.fd,MARKER,{io,max:2000000,privateFile:true}).bytes);
  if(m.kind!=='midtrans-sandbox-mirror-v1'||m.source!==source||m.dest!==dest||!Array.isArray(m.directories)||JSON.stringify(m.sourceExclusions)!==JSON.stringify(SOURCE_EXCLUSIONS))fail('MIRROR_MARKER');
  // A started/failed mirror is never replayed. Next-generated .next/AGENTS/next-env artifacts
  // remain inside that retained mirror; prepare a NEW root for another attempt.
  for(const n of io.readdirSync(`/proc/self/fd/${dst.fd}`))if(![...ROOT_FILES,...ROOT_DIRS,MARKER,'node_modules'].includes(n))fail('MIRROR_EXTRA');
  const link=optional(dst.fd,'node_modules',io);
  if(!link?.isSymbolicLink()||io.readlinkSync(checked.at(dst.fd,'node_modules'))!==path.join(source,'node_modules'))fail('MIRROR_DEPENDENCY_LINK');
  dependencyDirectory(src.fd,io);
  const actual=scan(dst.fd,{io,privateFiles:true}),original=scan(src.fd,{io,sourceScope:true});
  const root=io.fstatSync(src.fd);
  if(!matchesInventory(actual,m)||!matchesInventory(original,m)||JSON.stringify(original.identities)!==JSON.stringify(m.sourceIdentities)||JSON.stringify([root.dev,root.ino])!==JSON.stringify(m.sourceRoot))fail('MIRROR_CHANGED');
  return m;
 }catch(e){if(/^MIRROR_/.test(e.message))throw e;fail('MIRROR_VERIFY_REJECTED');}finally{dst?.close();src?.close();}
}
function validated(profile){if(!profile?.values)fail('PROFILE_REQUIRED');return parseProfile(KEYS.filter(k=>Object.hasOwn(profile.values,k)).map(k=>{if(typeof profile.values[k]!=='string')fail('PROFILE_INVALID:'+k);return `${k}=${profile.values[k]}`;}).join('\n'),{runtime:true});}
function childEnv(profile){const p=validated(profile);return {...p.values,PATH:'/usr/bin:/bin',LANG:'C.UTF-8',NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1'};}
// Executed only by an explicit Main start action, NEVER imports/help/tests. No Next loader.
function nativeProbe({source,nodePath}){
 const script=`const {createRequire}=require('node:module');const r=createRequire(${JSON.stringify(path.join(source,'package.json'))});const names=${JSON.stringify(LOADS)};for(const n of ${JSON.stringify(NATIVE.slice(0,4))}){const p=r.resolve(n==='@img/sharp-linux-x64'?n+'/sharp.node':n);if(!p.startsWith(${JSON.stringify(nodePath+'/')}+n+'/'))process.exit(2);}for(const n of names)r(n);process.stdout.write(JSON.stringify({loaded:names}));`;
 const result=cp.spawnSync(process.execPath,['-e',script],{cwd:source,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8',NODE_PATH:nodePath,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','ignore'],encoding:'utf8',timeout:15000,maxBuffer:4096,shell:false});
 if(result.status!==0||result.error)fail('RUNTIME_NATIVE_PROBE_FAILED');try{return JSON.parse(result.stdout);}catch{fail('RUNTIME_NATIVE_PROBE_FAILED');}
}
function verifyDependencies(source,{receipt,io=fs,probe=nativeProbe,platform=process.platform,arch=process.arch}={}){
 if(platform!=='linux'||arch!=='x64')fail('RUNTIME_DEPENDENCIES_UNSUPPORTED');
 let src,mods;const records=[];
 const remember=(dir,n,bytes,privateFile=false)=>{records.push({dir,n,digest:hash(bytes),privateFile});return bytes;};
 try{
  if(!receipt||receipt.action!=='official_private_linux_native_dependencies'||receipt.complete!==true||receipt.registry!=='https://registry.npmjs.org'||!Array.isArray(receipt.packages)||receipt.packages.length!==NATIVE.length)fail('RUNTIME_DEPENDENCIES_RECEIPT');
  src=checked.directory(source,{io});const lock=JSON.parse(remember(source,'package-lock.json',checked.readAt(src.fd,'package-lock.json',{io,max:8000000}).bytes));
  mods=checked.directory(path.join(receipt.root,'modules'),{io,privatePath:true});
  for(const name of NATIVE){
   const matches=receipt.packages.filter(p=>p.name===name);if(matches.length!==1)fail('RUNTIME_DEPENDENCIES_RECEIPT');const p=matches[0],expected=lock.packages?.['node_modules/'+name];
   const parentNames=['next','@tailwindcss/oxide','lightningcss','sharp','sharp'];
   if(p.parent!==parentNames[NATIVE.indexOf(name)])fail('RUNTIME_DEPENDENCIES_RECEIPT');
   if(!expected||p.version!==expected.version||p.integrity!==expected.integrity||!/^sha512-[A-Za-z0-9+/]{86}==$/.test(p.integrity)||p.path!==path.join(receipt.root,'modules',name)||!p.files||!Object.keys(p.files).length)fail('RUNTIME_DEPENDENCIES_LOCK');
   const parent=checked.directory(path.join(source,'node_modules',p.parent),{io});
   try{const meta=JSON.parse(remember(path.join(source,'node_modules',p.parent),'package.json',checked.readAt(parent.fd,'package.json',{io,max:1000000}).bytes));if(meta.version!==p.parentVersion||meta.optionalDependencies?.[name]!==p.version)fail('RUNTIME_DEPENDENCIES_LOCK');}finally{parent.close();}
   const pkg=checked.directory(p.path,{io,privatePath:true});
   try{
    const seen={};
    function inspect(fd,prefix=''){for(const n of io.readdirSync(`/proc/self/fd/${fd}`).sort()){
     if(forbidden(n))fail('RUNTIME_DEPENDENCIES_FILE');const rel=prefix+n,s=io.lstatSync(checked.at(fd,n));
     if(s.isDirectory()){const h=openDirAt(fd,n,io);try{const st=io.fstatSync(h);if(st.uid!==process.getuid?.()||(st.mode&0o077)!==0)fail('RUNTIME_DEPENDENCIES_FILE');inspect(h,rel+'/');}finally{io.closeSync(h);}}
     else{const data=remember(path.dirname(path.join(p.path,rel)),n,checked.readAt(fd,n,{io,max:150000000,privateFile:true}).bytes,true);if(!/^[a-f0-9]{64}$/.test(p.files[rel]||'')||hash(data)!==p.files[rel])fail('RUNTIME_DEPENDENCIES_HASH');seen[rel]=true;}
    }}
    inspect(pkg.fd);if(Object.keys(seen).length!==Object.keys(p.files).length)fail('RUNTIME_DEPENDENCIES_HASH');
    const meta=JSON.parse(checked.readAt(pkg.fd,'package.json',{io,max:1000000,privateFile:true}).bytes);if(meta.name!==name||meta.version!==p.version)fail('RUNTIME_DEPENDENCIES_LOCK');
   }finally{pkg.close();}
  }
  for(const rel of PREREQUISITES){const d=checked.directory(path.dirname(path.join(source,'node_modules',rel)),{io});try{remember(path.dirname(path.join(source,'node_modules',rel)),path.basename(rel),checked.readAt(d.fd,path.basename(rel),{io,max:20000000}).bytes);}finally{d.close();}}
  const nodePath=path.join(receipt.root,'modules');const result=probe({source,nodePath});
  if(!result||JSON.stringify(result.loaded)!==JSON.stringify(LOADS))fail('RUNTIME_NATIVE_PROBE_FAILED');
  for(const r of records){const d=checked.directory(r.dir,{io,privatePath:r.privateFile});try{if(hash(checked.readAt(d.fd,r.n,{io,max:150000000,privateFile:r.privateFile}).bytes)!==r.digest)fail('RUNTIME_DEPENDENCIES_CHANGED');}finally{d.close();}}
  return {nextBin:path.join(source,'node_modules/next/dist/bin/next'),nodePath};
 }catch(e){if(/^RUNTIME_/.test(e.message))throw e;fail('RUNTIME_DEPENDENCIES_REJECTED');}finally{mods?.close();src?.close();}
}
function portOpen(){return new Promise(resolve=>{const socket=net.connect({host:'127.0.0.1',port:3100});socket.setTimeout(250);socket.once('connect',()=>{socket.destroy();resolve(true);});socket.once('error',()=>resolve(false));socket.once('timeout',()=>{socket.destroy();resolve(false);});});}
async function waitForListen({signal}){for(let i=0;i<240&&!signal.aborted;i++){if(await portOpen())return !signal.aborted;await new Promise(r=>setTimeout(r,250));}return false;}
function launchRuntime({source,dest,profile,receipt,io=fs,spawn=cp.spawn,verifyDependencies:deps=verifyDependencies,waitForListen:wait=waitForListen}){
 validated(profile);verifyRuntime({source,dest,io});const dependencies=deps(path.resolve(source),{receipt,io});
 if(dependencies.nextBin!==path.join(source,'node_modules/next/dist/bin/next'))fail('RUNTIME_DEPENDENCIES');
 // Recheck after the native probe, then pin the private project root through child exec.
 const manifest=verifyRuntime({source,dest,io});
 const pinned=checked.directory(dest,{io,privatePath:true});
 const env=childEnv(profile);if(dependencies.nodePath)env.NODE_PATH=dependencies.nodePath;
 let child;
 try{
  if(JSON.stringify(JSON.parse(checked.readAt(pinned.fd,MARKER,{io,max:2000000,privateFile:true}).bytes))!==JSON.stringify(manifest)||!matchesInventory(scan(pinned.fd,{io,privateFiles:true}),manifest))fail('MIRROR_CHANGED');
  for(const n of io.readdirSync(`/proc/self/fd/${pinned.fd}`))if(![...ROOT_FILES,...ROOT_DIRS,MARKER,'node_modules'].includes(n))fail('MIRROR_EXTRA');
  // Exclusive start evidence is durable before spawn; no replay after failure/unknown outcome.
  checked.writeAt(pinned.fd,ATTEMPT,Buffer.from('{"status":"START_ATTEMPTED","readiness":false}\n'),{io});io.fsyncSync(pinned.fd);
  // Hostname MUST stay `localhost`, not `127.0.0.1`: resolve-routes.js:117 builds initUrl from this flag and
  // next-url.js:15-19 normalizes 127.x to `localhost`, so a 127.x flag makes next-intl's rewrite origin differ
  // and getRelativeURL (relativize-url.js://23-31) keeps it absolute -> external proxy rewrite loop on default locale.
  // Node's net lookupAndListen resolves `localhost` via dns.lookup({all:true}) and binds the first non-IPv6-link-local
  // entry, which is 127.0.0.1 (family 4) from /etc/hosts here, so IPv4 loopback 127.0.0.1:3100 stays the listener
  // that portOpen() and the setup-proxy.cjs upstream rely on. Never widen to 0.0.0.0.
  child=spawn(process.execPath,[dependencies.nextBin,'dev','/proc/self/fd/3','--webpack','--hostname','localhost','--port','3100'],{cwd:`/proc/self/fd/${pinned.fd}`,env,stdio:['ignore','ignore','ignore',pinned.fd],shell:false});
 }catch(e){if(/^MIRROR_/.test(e.message))throw e;fail('RUNTIME_CHILD_FAILED');}finally{pinned.close();}
 const controller=new AbortController();let failed=false,settled=false,rejectReady;
 const failure=new Promise((_,reject)=>{rejectReady=reject;});
 const onFailure=()=>{failed=true;controller.abort();if(!settled)rejectReady(new Error('RUNTIME_CHILD_FAILED'));};
 child.on('error',onFailure);child.on('exit',onFailure);
 const ready=Promise.race([failure,Promise.resolve().then(()=>wait({signal:controller.signal})).then(ok=>{if(!ok||failed)fail('RUNTIME_LISTEN_FAILED');return {status:'RUNTIME_LISTENING',providerReady:false};})]).then(result=>{settled=true;checked.writePrivateFile(path.join(dest,'.midtrans-runtime-listening.json'),JSON.stringify(result)+'\n',{io});return result;}).catch(()=>{settled=true;controller.abort();child.kill?.('SIGTERM');fail('RUNTIME_CHILD_FAILED');});
 return {child,ready};
}
module.exports={prepareRuntime,verifyRuntime,childEnv,verifyDependencies,launchRuntime,portOpen};
