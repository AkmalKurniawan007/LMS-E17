'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {verifyDependencies}=require('../scripts/midtrans-sandbox/setup-runtime.cjs');

// Real Node resolution/default child probe, using only disposable JS packages.
// No genuine vendor binary, Next, profile, database or network is accessed.
test('default native probe accepts Sharp exported sharp.node subpath without requiring package root',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'midtrans-probe-exports-'));
 fs.chmodSync(root,0o700);
 try{
  const source=path.join(root,'source'),base=path.join(root,'private'),modules=path.join(base,'modules');
  fs.mkdirSync(source,{mode:0o700});fs.mkdirSync(modules,{recursive:true,mode:0o700});
  const write=(file,value)=>{fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file,value,{mode:0o600});};
  write(path.join(source,'package.json'),'{}');
  const specs=[['@next/swc-linux-x64-gnu','next','16.3.3'],['@tailwindcss/oxide-linux-x64-gnu','@tailwindcss/oxide','4.3.3'],['lightningcss-linux-x64-gnu','lightningcss','1.32.0'],['@img/sharp-linux-x64','sharp','0.35.4'],['@img/sharp-libvips-linux-x64','sharp','1.3.3']];
  const lock={packages:{}},packages=[];
  for(const [name,parent,version] of specs){
   const dir=path.join(modules,name),parentDir=path.join(source,'node_modules',parent);
   const parentVersion=parent==='sharp'?'0.35.4':version;
   const parentFile=path.join(parentDir,'package.json');
   const meta=fs.existsSync(parentFile)?JSON.parse(fs.readFileSync(parentFile,'utf8')):{name:parent,version:parentVersion,optionalDependencies:{}};
   meta.optionalDependencies[name]=version;
   write(parentFile,JSON.stringify(meta));write(path.join(parentDir,'index.js'),'module.exports={dummyOnly:true};\n');
   // Sharp's native package exports ./sharp.node, but has NO root export.
   const native={name,version,...(name==='@img/sharp-linux-x64'?{exports:{'./sharp.node':'./binding.cjs'}}:{main:'binding.cjs'})};
   const content=JSON.stringify(native),stub='module.exports={dummyOnly:true};\n';
   write(path.join(dir,'package.json'),content);write(path.join(dir,'binding.cjs'),stub);
   const integrity='sha512-'+Buffer.alloc(64,1).toString('base64');
   lock.packages['node_modules/'+name]={version,integrity};
   packages.push({name,parent,parentVersion,version,integrity,path:dir,files:Object.fromEntries([['package.json',content],['binding.cjs',stub]].map(([n,b])=>[n,crypto.createHash('sha256').update(b).digest('hex')]))});
  }
  for(const name of ['next/dist/bin/next','typescript/lib/typescript.js','react/index.js','react-dom/index.js','next-intl/package.json','@tailwindcss/postcss/package.json'])write(path.join(source,'node_modules',name),'{}');
  write(path.join(source,'package-lock.json'),JSON.stringify(lock));
  const receipt={action:'official_private_linux_native_dependencies',root:base,complete:true,registry:'https://registry.npmjs.org',packages};
  // Only the globally writable /tmp ancestor is represented as trusted for this
  // disposable fixture; FD IO, package exports, child process and probe stay real.
  const tmp=fs.statSync(os.tmpdir());
  const io=new Proxy(fs,{get(t,k){if(k==='fstatSync')return fd=>{const s=fs.fstatSync(fd);return s.isDirectory()&&s.dev===tmp.dev&&s.ino===tmp.ino?new Proxy(s,{get(v,key){return key==='mode'?0o40755:typeof v[key]==='function'?v[key].bind(v):v[key];}}):s;};return t[k];}});
  const result=verifyDependencies(source,{receipt,io});
  assert.equal(result.nodePath,modules);
  assert.equal(result.nextBin,path.join(source,'node_modules/next/dist/bin/next'));
 }finally{fs.rmSync(root,{recursive:true});}
});
