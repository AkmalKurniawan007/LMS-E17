'use strict';
// Linux FD-relative operations. No secrets, environment reads, or IO on import.
const fs = require('node:fs');
const path = require('node:path');
function fail() { throw new Error('CHECKED_IO_REJECTED'); }
function same(a,b) { return ['dev','ino','size','mtimeMs','ctimeMs','mode','uid','nlink'].every(k=>a[k]===b[k]); }
function name(n) { if(typeof n!=='string'||!n||n==='.'||n==='..'||n.includes('/')||n.includes('\0'))fail();return n; }
const at=(fd,n)=>`/proc/self/fd/${fd}/${name(n)}`;
function directory(p,{io=fs,privatePath=false,uid=process.getuid?.()}={}) {
 if(process.platform!=='linux'||!Number.isInteger(uid)||typeof p!=='string'||!path.isAbsolute(p)||path.resolve(p)!==p)fail();
 const fds=[];
 try {
  let fd=io.openSync('/',io.constants.O_RDONLY|io.constants.O_DIRECTORY|io.constants.O_NOFOLLOW);fds.push(fd);
  const parts=p.split('/').filter(Boolean);
  for(let i=0;i<parts.length;i++) {
   fd=io.openSync(at(fd,parts[i]),io.constants.O_RDONLY|io.constants.O_DIRECTORY|io.constants.O_NOFOLLOW|io.constants.O_NONBLOCK);fds.push(fd);
   const s=io.fstatSync(fd);
   if(!s.isDirectory())fail();
   if(privatePath&&((s.uid!==uid&&s.uid!==0)||(s.mode&0o022)!==0||(i===parts.length-1&&(s.uid!==uid||(s.mode&0o777)!==0o700))))fail();
  }
  return {fd,close(){for(const f of fds.reverse())io.closeSync(f);}};
 } catch(e) { for(const f of fds.reverse())try{io.closeSync(f);}catch{}throw e; }
}
function readAt(parent,n,{io=fs,max=32768,privateFile=false,uid=process.getuid?.()}={}) {
 const fd=io.openSync(at(parent,n),io.constants.O_RDONLY|io.constants.O_NOFOLLOW|io.constants.O_NONBLOCK);
 try {
  const before=io.fstatSync(fd);
  if(!before.isFile()||before.nlink!==1||before.size<0||before.size>max||(privateFile&&(before.uid!==uid||(before.mode&0o777)!==0o600)))fail();
  const buf=Buffer.alloc(before.size+1);let size=0,got;
  while(size<buf.length&&(got=io.readSync(fd,buf,size,buf.length-size,size))>0)size+=got;
  if(size!==before.size||!same(before,io.fstatSync(fd)))fail();
  return {bytes:buf.subarray(0,size),stat:before};
 } finally {io.closeSync(fd);}
}
function writeAt(parent,n,bytes,{io=fs}={}) {
 const fd=io.openSync(at(parent,n),io.constants.O_WRONLY|io.constants.O_CREAT|io.constants.O_EXCL|io.constants.O_NOFOLLOW|io.constants.O_NONBLOCK,0o600);
 try {let pos=0;while(pos<bytes.length){const count=io.writeSync(fd,bytes,pos,bytes.length-pos,pos);if(count<=0)fail();pos+=count;}const s=io.fstatSync(fd);if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid?.()||(s.mode&0o777)!==0o600||s.size!==bytes.length)fail();io.fsyncSync(fd);}finally{io.closeSync(fd);}
}
function readPrivateFile(p,options={}) {const d=directory(path.dirname(p),{...options,privatePath:true});try{return readAt(d.fd,path.basename(p),{...options,privateFile:true}).bytes;}finally{d.close();}}
function writePrivateFile(p,bytes,options={}) {const d=directory(path.dirname(p),{...options,privatePath:true});try{writeAt(d.fd,path.basename(p),Buffer.from(bytes),options);(options.io||fs).fsyncSync(d.fd);}finally{d.close();}}
module.exports={at,directory,readAt,writeAt,readPrivateFile,writePrivateFile,same};
