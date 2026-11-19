// Offline import/help/bundle. Native actions are explicit, Main-only operational entrypoints.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import core from './operator-core.cjs';
const WORK='.superpowers/sdd/2026-11-15-midtrans-sandbox-setup';
const read=p=>fs.readFileSync(p,'utf8');
function syncDirectory(directory,io){
 const fd=io.openSync(directory,'r');try{io.fsyncSync(fd);}finally{io.closeSync(fd);}
}
function durableDirectory(directory,io=fs){
 const parent=path.dirname(directory);
 if(parent===directory){core.guard(io.statSync(directory).isDirectory(),'evidence root');return;}
 // Sync ancestors even if already present: a prior interrupted creation may
 // have left an existing but not yet durably linked directory.
 durableDirectory(parent,io);
 if(!io.existsSync(directory))io.mkdirSync(directory);
 core.guard(io.statSync(directory).isDirectory(),'evidence directory');
 syncDirectory(directory,io);syncDirectory(parent,io);
}
export function durable(file,value,io=fs){
 durableDirectory(path.dirname(file),io);
 const fd=io.openSync(file,'wx',0o600);
 try{io.writeFileSync(fd,typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');io.fsyncSync(fd);}finally{io.closeSync(fd);}
 const dir=io.openSync(path.dirname(file),'r');try{io.fsyncSync(dir);}finally{io.closeSync(dir);}
}
export async function main(args){
 const [action,confirmation,approvalPath,...extra]=args;
 if(!action||action==='help'){console.log('Offline: help | bundle | status. Native Main only: inspect|snapshot|verify PROJECT; apply PROJECT APPROVAL_JSON. No retry, account or activation action.');return;}
 core.guard(['bundle','status','snapshot','verify','apply','inspect'].includes(action)&&extra.length===0,'arguments');
 const b=core.buildBundle(read);
 const evidence=path.join(WORK,'native-operator');
 if(action==='status'){core.guard(!confirmation&&!approvalPath,'arguments');console.log(JSON.stringify({attemptExists:fs.existsSync(path.join(evidence,'attempt.json')),schemaInstalled:'not_observed',accounts:'NOT_OBSERVED',activation:'NOT_OBSERVED'}));return;}
 if(action==='bundle'){
  core.guard(!confirmation&&!approvalPath,'arguments');durableDirectory(evidence);durable(path.join(evidence,'offline-payload.sql'),b.query);durable(path.join(evidence,'offline-source.json'),{sourceHashes:b.sourceHashes,sourceSha256:b.sourceSha256,payloadSha256:b.payloadSha256,schemaCacheNotifyAdded:b.schemaCacheNotifyAdded});console.log(JSON.stringify({sourceSha256:b.sourceSha256,payloadSha256:b.payloadSha256}));return;
 }
 core.guard(confirmation===core.PROJECT&&(action==='apply'?typeof approvalPath==='string':!approvalPath),'explicit target/approval');
 core.guard(!approvalPath||(!/(?:^|\/)\.env(?:\.|$)/.test(approvalPath)&&approvalPath.endsWith('.json')),'approval file');
 const approval=approvalPath?JSON.parse(read(approvalPath)):null;
 core.guard(action!=='apply'||!fs.existsSync(path.join(evidence,'attempt.json')),'prior attempt');
 // Lazy native SDK imports; no credential-store inspection or env loading.
 const root='/home/akmal/.local/lib/node_modules/@earendil-works/pi-coding-agent/dist/';
 const {ProjectTrustStore}=await import(root+'core/trust-manager.js');
 const {loadMcpConfig}=await import(root+'extensions/mcp/config.js');
 const {McpServerConnection,McpOAuthCredentialStore,createDefaultTransport}=await import(root+'extensions/mcp/runtime.js');
 const cwd=process.cwd(),agentDir=path.join(os.homedir(),'.pi','agent');
 core.guard(new ProjectTrustStore(agentDir).get(cwd)===true,'project trust');
 const entries=loadMcpConfig({agentDir,cwd,projectTrusted:true}).servers;
 const metadataEntry=entries.find(e=>e.name===`e17_production_${core.PROJECT}_metadata`);
 const entry=entries.find(e=>e.name===`e17_production_${core.PROJECT}_migrations`);
 if(action!=='inspect')core.validateTarget(metadataEntry,'metadata');if(['apply','inspect'].includes(action))core.validateTarget(entry,'migrations');
 const connections=[];
 async function connect(entry){const c=new McpServerConnection({entry:{...entry,config:{...entry.config,timeout:120}},cwd,credentials:new McpOAuthCredentialStore(),createTransport:createDefaultTransport,onTools(){}});connections.push(c);await c.getClient();core.guard(c.state==='connected','native connection');return c;}
 durableDirectory(evidence);
 try{
  const operatorSha256=core.hash(read('scripts/midtrans-sandbox/operator-core.cjs')+read('scripts/midtrans-sandbox/production-operator.mjs'));
  if(action==='inspect'){
   const result=await core.runOperator({action,confirmation},{read,entry,operatorSha256,discover:async()=>{const migration=await connect(entry);return migration.tools;}});
   durable(path.join(evidence,`approval-inputs-${Date.now()}-${process.pid}.json`),result);
   console.log(JSON.stringify(result));return;
  }
  const metadata=await connect(metadataEntry);
  async function snapshot(bundle,mode){
   // Three separate read-only calls; no shared atomic snapshot or executor proof.
   const observation=await core.readSnapshot(bundle,(name,input)=>metadata.callTool(name,input));
   const {summary,sha256}=observation,{closed}=summary;
   durable(path.join(evidence,`${mode}-${Date.now()}-${process.pid}.json`),{...summary,sha256,capturedAt:new Date().toISOString()});
   if(mode==='verify'){
    const result=await metadata.callTool('execute_sql',{query:bundle.verify});core.decode(result);
    // Collector success is not unchanged-data acceptance. Main must compare before/after digests.
    return {status:'collector_completed',verifiedInstalled:false,unchangedData:'requires_Main_comparison',closed,sha256};
   }
   return {passed:observation.passed,sha256,executorProof:false};
  }
  let migration;
  if(action==='apply')migration=await connect(entry);
  const tool=migration?.tools.find(t=>t.name==='apply_migration');
  const store={exists:k=>fs.existsSync(path.join(evidence,k+'.json')),create:(k,v)=>durable(path.join(evidence,k==='payload'?'submitted.sql':k+'.json'),v)};
  const result=await core.runOperator({action,confirmation,approval},{read,store,entry,metadataEntry,tool,operatorSha256,snapshot,call:(name,input)=>migration.callTool(name,input)});
  console.log(JSON.stringify(result));
 }finally{for(const c of connections)await c.close();}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(()=>{console.error('Operator stopped; inspect sanitized evidence. No automatic retry.');process.exitCode=1;});
