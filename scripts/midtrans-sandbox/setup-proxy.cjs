'use strict';
const http=require('node:http');
const PATH='/api/webhooks/midtrans'; const MAX=65536;
function createProxy(options={}){
 if(Object.keys(options).some(k=>!['testUpstreamPort','deadlineMs'].includes(k)))throw new Error('PROXY_OPTIONS');
 const port=options.testUpstreamPort??3100,ms=options.deadlineMs??15000;
 if(!Number.isInteger(port)||port<1||port>65535||!Number.isInteger(ms)||ms<1||ms>15000)throw new Error('PROXY_OPTIONS');
 const server=http.createServer({maxHeaderSize:8192},(req,res)=>{
  let upstream,done=false;const chunks=[];let size=0;
  const finish=(status,body,headers={})=>{if(done)return;done=true;clearTimeout(timer);upstream?.destroy();if(!res.destroyed){res.writeHead(status,{'connection':'close','content-type':'text/plain',...headers});res.end(body);} };
  const timer=setTimeout(()=>finish(503,'Retry notification'),ms);
  req.on('error',()=>finish(503,'Retry notification'));
  req.on('aborted',()=>finish(503,'Retry notification'));
  res.on('close',()=>{clearTimeout(timer);if(!done){done=true;upstream?.destroy();}});
  if(req.url!==PATH){finish(404,'Not found');req.resume();return;}
  if(req.method!=='POST'){finish(405,'Method not allowed');req.resume();return;}
  const length=req.headers['content-length'],te=req.headers['transfer-encoding'];
  if((length===undefined&&te!=='chunked')||(length!==undefined&&(!/^\d+$/.test(length)||te!==undefined))||(te!==undefined&&te!=='chunked')||req.headers.expect!==undefined||req.headers.upgrade!==undefined){finish(400,'Malformed framing');req.resume();return;}
  if(length!==undefined&&Number(length)>MAX){finish(413,'Payload too large');req.resume();return;}
  req.on('data',chunk=>{if(done)return;size+=chunk.length;if(size>MAX){finish(413,'Payload too large');return;}chunks.push(chunk);});
  req.on('end',()=>{
   if(done)return;
   if((length!==undefined&&Number(length)!==size)||Object.keys(req.trailers).length){finish(400,'Malformed framing');return;}
   const body=Buffer.concat(chunks);
   upstream=http.request({hostname:'127.0.0.1',port,path:PATH,method:'POST',agent:false,maxHeaderSize:8192,headers:{'content-type':'application/json','content-length':body.length,'accept':'text/plain','connection':'close'}},reply=>{
    const status=reply.statusCode;const len=reply.headers['content-length'];const parts=[];let count=0;
    if(!status||status<200||status>599||(status>=300&&status<400)||(len!==undefined&&(!/^\d+$/.test(len)||Number(len)>MAX))||reply.headers['content-encoding']!==undefined){finish(503,'Retry notification');reply.destroy();return;}
    reply.on('error',()=>finish(503,'Retry notification'));reply.on('aborted',()=>finish(503,'Retry notification'));
    reply.on('data',c=>{count+=c.length;if(count>MAX){finish(503,'Retry notification');reply.destroy();}else parts.push(c);});
    reply.on('end',()=>{if(!reply.complete||(len!==undefined&&Number(len)!==count)){finish(503,'Retry notification');return;}const bytes=Buffer.concat(parts),text=bytes.toString('utf8');
     // Frozen handler returns literal OK, not JSON. Never ACK an unrelated dev HTML page.
     const type=reply.headers['content-type'];
     const plain=typeof type==='string'&&/^text\/plain(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(type);
     const errors={400:['Malformed payload','Missing payload'],405:['Method Not Allowed'],413:['Payload too large'],503:['Retry notification']};
     const legitimate=plain&&((status===200&&bytes.equals(Buffer.from('OK')))||(status>=400&&status<=599&&((errors[status]||[]).includes(text)||text==='Invalid notification')));
     if(!legitimate){finish(503,'Retry notification');return;}
     finish(status,bytes);
    });
   });
   upstream.on('error',()=>finish(503,'Retry notification'));upstream.end(body);
  });
 });
 server.requestTimeout=16000;server.headersTimeout=5000;server.timeout=16000;server.keepAliveTimeout=1;server.maxRequestsPerSocket=1;
 server.on('checkContinue',(q,s)=>{s.writeHead(400,{'connection':'close'});s.end('Malformed framing');});
 server.on('upgrade',(q,s)=>s.destroy());
 server.on('clientError',(_e,s)=>{if(s.writable)s.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');});
 return server;
}
function serveProxy(){const server=createProxy();server.listen(8788,'127.0.0.1');return server;}
module.exports={createProxy,serveProxy};
