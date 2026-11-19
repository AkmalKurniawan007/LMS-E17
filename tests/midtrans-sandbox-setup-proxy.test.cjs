'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');const net=require('node:net');const fs=require('node:fs');const path=require('node:path');
const mod=fs.existsSync(path.join(__dirname,'../scripts/midtrans-sandbox/setup-proxy.cjs'))?require('../scripts/midtrans-sandbox/setup-proxy.cjs'):{createProxy:()=>http.createServer((q,s)=>s.end('UNIMPLEMENTED'))};
const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(s.address().port)));
const close=s=>new Promise(r=>{s.close(r);s.closeAllConnections?.();});
function request(port,{method='POST',url='/api/webhooks/midtrans',body=Buffer.from('{}'),headers={}}={}){return new Promise((resolve,reject)=>{const q=http.request({hostname:'127.0.0.1',port,method,path:url,headers:{'content-length':body.length,...headers},agent:false},s=>{const chunks=[];s.on('data',c=>chunks.push(c));s.on('end',()=>resolve({status:s.statusCode,headers:s.headers,body:Buffer.concat(chunks)}));});q.on('error',reject);q.end(body);});}
async function fixture(fn,upstream,options={}){let calls=0;const server=http.createServer((q,s)=>{calls++;upstream(q,s);});const port=await listen(server); // Port replacement seam restricted to literal loopback, never arbitrary host/path.
const proxy=mod.createProxy({testUpstreamPort:port,deadlineMs:100,...options});const proxyPort=await listen(proxy);try{await fn(proxyPort,()=>calls);}finally{await close(proxy);await close(server);}}
test('exact POST only; no query encoded alternate method forwards',async()=>fixture(async(port,calls)=>{for(const url of ['/','/api/webhooks/midtrans?x=secret','/api/webhooks/%6didtrans','/api/webhooks/midtrans/','http://127.0.0.1/api/webhooks/midtrans']) assert.equal((await request(port,{url})).status,404);for(const method of ['GET','OPTIONS','PUT','HEAD','DELETE'])assert.equal((await request(port,{method})).status,405);assert.equal(calls(),0);},(q,s)=>s.end('OK')));
test('raw bytes preserved; cookie authorization arbitrary headers stripped; real status/body kept',async()=>{const bytes=Buffer.from([0,255,123,13,10,125]);await fixture(async port=>{const r=await request(port,{body:bytes,headers:{cookie:'canary','authorization':'secret','x-token':'secret','content-type':'application/json'}});assert.equal(r.status,422);assert.deepEqual(r.body,Buffer.from('Invalid notification'));assert.equal(r.headers['set-cookie'],undefined);assert.equal(r.headers['x-secret'],undefined);assert.equal(r.headers.location,undefined);},(q,s)=>{assert.equal(q.headers.cookie,undefined);assert.equal(q.headers.authorization,undefined);assert.equal(q.headers['x-token'],undefined);const parts=[];q.on('data',c=>parts.push(c));q.on('end',()=>{assert.deepEqual(Buffer.concat(parts),bytes);s.writeHead(422,{'set-cookie':'secret','x-secret':'secret',location:'https://example.invalid','content-type':'text/plain'});s.end('Invalid notification');});});});
test('oversize content-length and streamed overflow never forward',async()=>fixture(async(port,calls)=>{assert.equal((await request(port,{body:Buffer.alloc(65537)})).status,413);const result=await new Promise((resolve,reject)=>{const q=http.request({hostname:'127.0.0.1',port,path:'/api/webhooks/midtrans',method:'POST',headers:{'transfer-encoding':'chunked'},agent:false},s=>{s.resume();s.on('end',()=>resolve(s.statusCode));});q.on('error',reject);q.end(Buffer.alloc(65537));});assert.equal(result,413);assert.equal(calls(),0);},(q,s)=>s.end('OK')));
test('framing rejects missing length and conflicting length/transfer encoding',async()=>fixture(async(port,calls)=>{const missing=await new Promise(resolve=>{let data='';const socket=net.connect(port,'127.0.0.1',()=>socket.write('POST /api/webhooks/midtrans HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n'));socket.on('data',c=>data+=c);socket.on('close',()=>resolve(data));});assert.match(missing,/400/);const raw=await new Promise(resolve=>{let data='';const socket=net.connect(port,'127.0.0.1',()=>socket.end('POST /api/webhooks/midtrans HTTP/1.1\r\nHost: localhost\r\nContent-Length: 1\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n'));socket.on('data',c=>data+=c);socket.on('close',()=>resolve(data));});assert.match(raw,/400/);assert.equal(calls(),0);},(q,s)=>s.end('OK')));
test('upstream timeout and truncated/oversized/redirect responses become 503, never early 200',async()=>{for(const upstream of [(q,s)=>{},(q,s)=>{s.writeHead(200,{'content-length':'10'});s.write('x');s.socket.destroy();},(q,s)=>s.end(Buffer.alloc(65537)),(q,s)=>{s.writeHead(302,{location:'https://example.invalid'});s.end('redirect');}])await fixture(async port=>{assert.equal((await request(port)).status,503);},upstream);});
test('forward connection failure produces 503',async()=>{const server=http.createServer();const port=await listen(server);await close(server);const proxy=mod.createProxy({testUpstreamPort:port,deadlineMs:100});const pp=await listen(proxy);try{assert.equal((await request(pp)).status,503);}finally{await close(proxy);}});
async function bounded(promise,label,ms=1000){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(`${label} timed out after ${ms}ms`)),ms);})]);}finally{clearTimeout(timer);}}
test('disconnect aborts upstream after confirmed entry',{timeout:5000},async()=>{
 let entered,acknowledgeClose,upstreamResponse;
 const entry=new Promise(resolve=>{entered=resolve;});
 const closed=new Promise(resolve=>{acknowledgeClose=resolve;});
 await fixture(async(port,calls)=>{
  assert.equal(calls(),0);
  const started=performance.now();
  const q=http.request({hostname:'127.0.0.1',port,path:'/api/webhooks/midtrans',method:'POST',headers:{'content-length':'2'},agent:false});
  const ignoreDisconnect=()=>{};
  q.on('error',ignoreDisconnect);
  q.once('close',()=>q.removeListener('error',ignoreDisconnect));
  try{
   q.end('{}');
   await bounded(entry,'upstream entry');
   assert.equal(calls(),1,'exactly one forward before disconnect');
   q.destroy();
   await bounded(closed,'upstream close acknowledgement');
   assert.ok(performance.now()-started<15000,'close must precede the production deadline');
   assert.equal(calls(),1,'no additional forwards after disconnect');
  }finally{
   q.destroy();
   upstreamResponse?.removeListener('close',acknowledgeClose);
  }
 },(q,s)=>{upstreamResponse=s;s.once('close',acknowledgeClose);entered();},{deadlineMs:15000});
});
test('slow upload expires without forward',{timeout:5000},async()=>fixture(async(port,calls)=>{
 let q;
 try{
  const response=new Promise((resolve,reject)=>{
   q=http.request({hostname:'127.0.0.1',port,path:'/api/webhooks/midtrans',method:'POST',headers:{'content-length':'100'},agent:false},s=>{s.resume();s.on('end',()=>resolve(s.statusCode));s.on('error',reject);});
   q.on('error',reject);q.write('x');
  });
  assert.equal(await bounded(response,'slow upload expiry'),503);
  assert.equal(calls(),0,'partial upload never forwards');
 }finally{q?.destroy();}
},(q,s)=>s.end('OK')));
test('only exact frozen handler OK text response can acknowledge success',async()=>{
 for(const [status,type,body] of [[200,'text/html','<html>debug secret</html>'],[200,'text/plain',''],[200,'text/plain','OK\n'],[200,'application/json','{"ok":true}'],[201,'text/plain','OK'],[204,'text/plain',''],[200,'text/plain; charset=','OK'],[500,'text/html','debug secret']])await fixture(async port=>{const r=await request(port);assert.equal(r.status,503);assert.equal(r.body.toString(),'Retry notification');},(q,s)=>{s.writeHead(status,{'content-type':type});s.end(body);});
 for(const type of ['text/plain','Text/Plain; charset=UTF-8','text/plain; charset="utf-8"'])await fixture(async port=>{const r=await request(port,{body:Buffer.from([0,255,42])});assert.equal(r.status,200);assert.equal(r.body.toString(),'OK');},(q,s)=>{const parts=[];q.on('data',c=>parts.push(c));q.on('end',()=>{assert.deepEqual(Buffer.concat(parts),Buffer.from([0,255,42]));s.writeHead(200,{'content-type':type});s.end('OK');});});
});
test('untrusted upstream configuration rejected',()=>{for(const options of [{upstream:'https://evil.invalid'},{host:'0.0.0.0'},{testUpstreamPort:0},{testUpstreamPort:65536}])assert.throws(()=>mod.createProxy(options));});
