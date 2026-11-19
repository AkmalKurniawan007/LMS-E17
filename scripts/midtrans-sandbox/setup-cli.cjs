#!/usr/bin/env node
'use strict';
const core=require('./setup-core.cjs');
const {parseProfile,readPrivate}=core;
const checked=require('./setup-io.cjs');
const fs=require('node:fs');
const runtime=require('./setup-runtime.cjs');
const HELP={status:'OFFLINE_HELP',actions:['help','validate','prepare-account','bind-account','prepare-runtime','start-runtime','serve-proxy'],notice:'FORMAT_VALID is format only; no provider ownership, schema, activation, public endpoint or acceptance claim.'};
async function main(args,io={readProfile:readPrivate,output:s=>process.stdout.write(s+'\n')}){
 const result=value=>io.output(JSON.stringify(value));
 try{
  const [action,...rest]=args;
  if(!action||action==='help'||action==='--help'){if(rest.length)throw new Error('CLI_ARGUMENTS');result(HELP);return 0;}
  if(action==='validate'){
   if(rest.length)throw new Error('CLI_ARGUMENTS');const p=parseProfile(io.readProfile());result({status:p.stage,runtimeBound:p.runtimeBound,signatureConfigured:p.signatureConfigured,providerAuthenticated:false});return 0;
  }
  if(action==='prepare-account'||action==='bind-account'){
   if(rest.length!==(action==='prepare-account'?2:1))throw new Error('CLI_ARGUMENTS');
   const observation=JSON.parse(checked.readPrivateFile(rest[0],{io:io.fs||fs}).toString('utf8'));
   if(action==='prepare-account')result(core.prepareAccount({profile:parseProfile(io.readProfile()),observation,output:rest[1],io:io.fs||fs}));
   else result(core.bindAccountFile({path:io.profilePath||core.PROFILE_PATH,observation,io:io.fs||fs}));
   return 0;
  }
  if(action==='prepare-runtime'){
   if(rest.length!==2)throw new Error('CLI_ARGUMENTS');
   runtime.prepareRuntime({source:rest[0],dest:rest[1],io:io.fs||fs});
   result({status:'MIRROR_PREPARED',credentialsRead:false,runtimeStarted:false});return 0;
  }
  if(action==='start-runtime'){
   if(rest.length!==3)throw new Error('CLI_ARGUMENTS');
   // Full profile gates receipt/mirror IO and even the credential-free native probe.
   const profile=parseProfile(io.readProfile(),{runtime:true});
   const services=io.runtime||runtime;
   const receipt=JSON.parse(checked.readPrivateFile(rest[2],{io:io.fs||fs,max:2000000}).toString('utf8'));
   services.verifyRuntime({source:rest[0],dest:rest[1],io:io.fs||fs});
   // Fresh native probe is explicit Main-only. Receipt is trusted input, not perpetual ABI proof.
   const deps=services.verifyDependencies(rest[0],{receipt,io:io.fs||fs});
   if(await services.portOpen())throw new Error('RUNTIME_PORT_IN_USE');
   const launched=services.launchRuntime({source:rest[0],dest:rest[1],profile,io:io.fs||fs,verifyDependencies:()=>deps});
   result(await launched.ready);
   launched.child.on('error',()=>{result({status:'BLOCKED',code:'RUNTIME_CHILD_FAILED'});process.exitCode=1;});
   launched.child.on('exit',(code,signal)=>{if(code!==0||signal){result({status:'BLOCKED',code:'RUNTIME_CHILD_FAILED'});process.exitCode=1;}else result({status:'RUNTIME_STOPPED',providerReady:false});});return 0;
  }
  if(action==='serve-proxy'){
   if(rest.length)throw new Error('CLI_ARGUMENTS');const server=require('./setup-proxy.cjs').serveProxy();
   server.on('error',()=>{result({status:'BLOCKED',code:'PROXY_LISTEN_FAILED'});process.exitCode=1;});
   server.on('listening',()=>result({status:'PROXY_LISTENING',host:'127.0.0.1',port:8788,upstreamReady:false,publicEndpointReady:false}));return 0;
  }
  throw new Error('CLI_ACTION');
 }catch(error){const safe=new Set(['CLI_ARGUMENTS','CLI_ACTION','ACCOUNT_MAIN_REVIEW_REQUIRED','RUNTIME_SOURCE_CONFINEMENT_REVIEW_REQUIRED','RUNTIME_DEPENDENCIES_UNSUPPORTED','RUNTIME_DEPENDENCIES_MISSING','RUNTIME_DEPENDENCIES_ABI_REVIEW_REQUIRED']);const code=safe.has(error.message)||/^(?:ACCOUNT|BIND|MIRROR|RUNTIME)_[A-Z_]+$/.test(error.message)||/^PROFILE_(?:FORMAT|KEYS|SIZE|MISSING:[A-Z_]+|INVALID:[A-Z_]+)$/.test(error.message)||error.message==='PRIVATE_READ_REJECTED'?error.message:'SETUP_REJECTED';result({status:'BLOCKED',code});return 1;}
}
if(require.main===module)main(process.argv.slice(2)).then(code=>{process.exitCode=code;},()=>{process.stdout.write('{"status":"BLOCKED","code":"SETUP_REJECTED"}\n');process.exitCode=1;});
module.exports={main};
