'use strict';
// Offline tooling. Import never reads profile, environment or network.
const fs = require('node:fs');
const PROFILE_PATH='/home/akmal/.config/e17course/midtrans-sandbox.env';
const REF='qkvjkcakxwiwmevgrgku';
const KEYS=Object.freeze(['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','MIDTRANS_SERVER_KEY','NEXT_PUBLIC_MIDTRANS_CLIENT_KEY','MIDTRANS_MERCHANT_ID','MIDTRANS_GATEWAY_ACCOUNT_ID','MIDTRANS_IS_PRODUCTION','NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION','NEXT_PUBLIC_SITE_URL','MIDTRANS_SIGNATURE_SECRET_KEY']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function fail(code){throw new Error(code);}
function supabaseKey(value,role){
 const modern=role==='anon'?/^sb_publishable_[A-Za-z0-9_-]{20,200}$/:/^sb_secret_[A-Za-z0-9_-]{20,200}$/;
 if(modern.test(value))return true;
 if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43,128}$/.test(value))return false;
 try {const [h,p]=value.split('.').slice(0,2).map(v=>JSON.parse(Buffer.from(v,'base64url').toString('utf8')));return h.alg==='HS256'&&h.typ==='JWT'&&p.role===role&&p.ref===REF;}catch{return false;}
}
function parseProfile(input,{runtime=false}={}){
 if(typeof input!=='string'||Buffer.byteLength(input)>32768||/[^\x09\x0a\x0d\x20-\x7e]/.test(input))fail('PROFILE_FORMAT');
 const values=Object.create(null);
 for(const line of input.split(/\r?\n/)){
  if(line===''||/^#[\x20-\x7e]*$/.test(line))continue;
  const m=/^([A-Z][A-Z0-9_]*)=([^\s'"`$\\#;]*)$/.exec(line);
  if(!m||!KEYS.includes(m[1])||Object.hasOwn(values,m[1]))fail('PROFILE_KEYS');
  if(m[2].length>4096)fail('PROFILE_SIZE');values[m[1]]=m[2];
 }
 for(const key of KEYS)if(key!=='MIDTRANS_SIGNATURE_SECRET_KEY'&&!Object.hasOwn(values,key))fail('PROFILE_MISSING:'+key);
 const check=(key,valid)=>{if(!valid)fail('PROFILE_INVALID:'+key);};
 check('NEXT_PUBLIC_SUPABASE_URL',values.NEXT_PUBLIC_SUPABASE_URL===`https://${REF}.supabase.co`);
 check('NEXT_PUBLIC_SUPABASE_ANON_KEY',supabaseKey(values.NEXT_PUBLIC_SUPABASE_ANON_KEY,'anon'));
 check('SUPABASE_SERVICE_ROLE_KEY',supabaseKey(values.SUPABASE_SERVICE_ROLE_KEY,'service_role'));
 check('MIDTRANS_SERVER_KEY',/^SB-Mid-server-[A-Za-z0-9_-]{1,242}$/.test(values.MIDTRANS_SERVER_KEY));
 check('NEXT_PUBLIC_MIDTRANS_CLIENT_KEY',/^(?:SB-)?Mid-client-[A-Za-z0-9_-]{1,242}$/.test(values.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY));
 // Validate a supplied secret before a pending merchant can mask its errors.
 const signature=values.MIDTRANS_SIGNATURE_SECRET_KEY;
 const signatureConfigured=typeof signature==='string'&&signature!=='';
 check('MIDTRANS_SIGNATURE_SECRET_KEY',(!runtime&&!signatureConfigured)||(signatureConfigured&&/^[\x21-\x7e]{1,256}$/.test(signature)&&!/^(?:SB-)?Mid-client-/i.test(signature)));
 const merchant=values.MIDTRANS_MERCHANT_ID;
 check('MIDTRANS_MERCHANT_ID',/^[A-Za-z0-9_-]{1,256}$/.test(merchant)&&!/(?:SB-Mid-|Mid-server-|Mid-client-|sb_secret_|sb_publishable_|eyJ)/i.test(merchant)&&!Object.entries(values).some(([k,v])=>k!=='MIDTRANS_MERCHANT_ID'&&v&&v===merchant));
 check('MIDTRANS_GATEWAY_ACCOUNT_ID',(!runtime&&values.MIDTRANS_GATEWAY_ACCOUNT_ID==='')||UUID.test(values.MIDTRANS_GATEWAY_ACCOUNT_ID));
 for(const key of ['MIDTRANS_IS_PRODUCTION','NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION'])check(key,values[key]==='false');
 check('NEXT_PUBLIC_SITE_URL',values.NEXT_PUBLIC_SITE_URL==='http://localhost:3100');
 return Object.freeze({stage:'FORMAT_VALID',runtimeBound:UUID.test(values.MIDTRANS_GATEWAY_ACCOUNT_ID),signatureConfigured,values:Object.freeze(values)});
}
// Walk using pinned directory descriptors on Linux. No lstat-then-open pathname race.
// Root/system ancestors: root/current uid, no group/other writes. Immediate parent: uid, 0700.
function readPrivate({path=PROFILE_PATH,uid=process.getuid?.(),io=fs,platform=process.platform}={}){
 if(platform!=='linux'||!Number.isInteger(uid)||!path.startsWith('/')||path.split('/').some(x=>x==='.'||x==='..'))fail('PRIVATE_PLATFORM');
 const handles=[];
 try{
  const parts=path.split('/').filter(Boolean);let fd=io.openSync('/',io.constants.O_RDONLY|io.constants.O_DIRECTORY|io.constants.O_NOFOLLOW);handles.push(fd);
  for(let i=0;i<parts.length;i++){
   const last=i===parts.length-1;
   fd=io.openSync(`/proc/self/fd/${fd}/${parts[i]}`,io.constants.O_RDONLY|io.constants.O_NOFOLLOW|(last?io.constants.O_NONBLOCK:io.constants.O_DIRECTORY));handles.push(fd);
   const s=io.fstatSync(fd);
   if(last){if(!s.isFile()||s.uid!==uid||(s.mode&0o777)!==0o600||s.nlink!==1||s.size>32768)fail('PRIVATE_FILE');}
   else if(!s.isDirectory()||(s.uid!==uid&&s.uid!==0)||(s.mode&0o022)!==0||(i===parts.length-2&&(s.uid!==uid||(s.mode&0o777)!==0o700)))fail('PRIVATE_PARENT');
  }
  const before=io.fstatSync(fd); const bytes=Buffer.alloc(32769);let size=0,n;
  while(size<bytes.length&&(n=io.readSync(fd,bytes,size,bytes.length-size,null))>0)size+=n;
  const after=io.fstatSync(fd);
  if(size>32768||before.size!==size||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)fail('PRIVATE_CHANGED');
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size));
 }catch{fail('PRIVATE_READ_REJECTED');}finally{for(const fd of handles.reverse())try{io.closeSync(fd);}catch{}}
}
function checked(profile){if(!profile||!profile.values)fail('PROFILE_REQUIRED');return parseProfile(KEYS.filter(k=>Object.hasOwn(profile.values,k)).map(k=>{if(typeof profile.values[k]!=='string')fail('PROFILE_INVALID:'+k);return `${k}=${profile.values[k]}`;}).join('\n'));}
function buildAccountPlan(profile,existingRows){
 const p=checked(profile);if(!Array.isArray(existingRows)||existingRows.length!==0||p.values.MIDTRANS_GATEWAY_ACCOUNT_ID!=='')fail('ACCOUNT_RECONCILE');
 const merchant=p.values.MIDTRANS_MERCHANT_ID;
 const lookup="SELECT id, provider, merchant_code, environment, is_active, allowed_channels FROM public.checkout_gateway_accounts WHERE provider = 'midtrans' ORDER BY id;\nSELECT count(*) AS gateway_activation_count FROM public.checkout_gateway_activation;\nSELECT count(*) AS midtrans_activation_count FROM public.checkout_midtrans_activation_v2;\n";
 return Object.freeze({lookup,sql:`BEGIN;\nSET LOCAL lock_timeout = '5s';\nSET LOCAL statement_timeout = '60s';\nLOCK TABLE public.checkout_gateway_accounts IN SHARE ROW EXCLUSIVE MODE;\nLOCK TABLE public.checkout_gateway_activation, public.checkout_midtrans_activation_v2 IN SHARE ROW EXCLUSIVE MODE;\nDO $guard$ BEGIN\n IF EXISTS (SELECT 1 FROM public.checkout_gateway_accounts WHERE provider = 'midtrans') THEN RAISE EXCEPTION 'ACCOUNT_RECONCILE'; END IF;\n IF EXISTS (SELECT 1 FROM public.checkout_gateway_activation) OR EXISTS (SELECT 1 FROM public.checkout_midtrans_activation_v2) THEN RAISE EXCEPTION 'ACTIVATION_RECONCILE'; END IF;\nEND $guard$;\nINSERT INTO public.checkout_gateway_accounts (provider, merchant_code, environment, is_active, allowed_channels)\nVALUES ('midtrans', '${merchant}', 'sandbox', false, ARRAY['SNAP']::text[])\nRETURNING id, provider, merchant_code, environment, is_active, allowed_channels;\nCOMMIT;\n`});
}
function matchAccount(profile,row){const p=checked(profile);if(!row||!UUID.test(row.id)||row.provider!=='midtrans'||row.environment!=='sandbox'||row.merchant_code!==p.values.MIDTRANS_MERCHANT_ID||row.is_active!==false||!Array.isArray(row.allowed_channels)||row.allowed_channels.length!==1||row.allowed_channels[0]!=='SNAP')fail('ACCOUNT_OBSERVATION_MISMATCH');return row.id;}
// Pure bytes-in/bytes-out only. Caller must establish genuine observation provenance and checked atomic IO.
function bindAccount(original,row){const p=parseProfile(original);if(p.values.MIDTRANS_GATEWAY_ACCOUNT_ID!=='')fail('ACCOUNT_ALREADY_BOUND');const id=matchAccount(p,row);return original.replace(/^MIDTRANS_GATEWAY_ACCOUNT_ID=(?=\r?$)/m,'MIDTRANS_GATEWAY_ACCOUNT_ID='+id);}
// Main supplies a fresh genuine native observation. This validates its binding, NOT its origin.
function accountObservation(observation,{binding=false,now=Date.now()}={}) {
 const o=observation;
 if(!o||o.kind!=='midtrans-account-observation-v1'||o.projectRef!==REF||o.source!=='main-native-read-only'||o.scope!=='all-midtrans-and-activation'||typeof o.observedAt!=='string'||!Number.isFinite(Date.parse(o.observedAt))||Date.parse(o.observedAt)>now+30000||now-Date.parse(o.observedAt)>900000||o.gatewayActivationCount!==0||o.midtransActivationCount!==0||!Array.isArray(o.rows)||o.rows.length!==(binding?1:0))fail('ACCOUNT_OBSERVATION_REJECTED');
 return o;
}
function prepareAccount({profile,observation,output,io=fs}) {
 const crypto=require('node:crypto'),checkedIO=require('./setup-io.cjs');
 const o=accountObservation(observation),plan=buildAccountPlan(profile,o.rows);
 const receipt={kind:'midtrans-inactive-account-plan-v1',projectRef:REF,observationSha256:crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex'),...plan,nativeExecuted:false};
 try{checkedIO.writePrivateFile(output,JSON.stringify(receipt,null,2)+'\n',{io});}catch{fail('ACCOUNT_PLAN_WRITE_REJECTED');}
 return {status:'ACCOUNT_PLAN_PREPARED',nativeExecuted:false};
}
function bindAccountFile({path=PROFILE_PATH,observation,io=fs}) {
 const checkedIO=require('./setup-io.cjs'),paths=require('node:path'),crypto=require('node:crypto');
 accountObservation(observation,{binding:true});let parent,renaming=false;
 try {
  parent=checkedIO.directory(paths.dirname(path),{io,privatePath:true});
  const base=paths.basename(path),original=checkedIO.readAt(parent.fd,base,{io,privateFile:true});
  const text=new TextDecoder('utf-8',{fatal:true}).decode(original.bytes),next=bindAccount(text,observation.rows[0]);
  // Persistent exclusive attempt blocks blind retries, including after an unknown rename/fsync outcome.
  const attempt=base+'.bind-attempt.json';
  checkedIO.writeAt(parent.fd,attempt,Buffer.from(JSON.stringify({kind:'midtrans-profile-bind-attempt-v1',id:crypto.randomUUID(),projectRef:REF,observationSha256:crypto.createHash('sha256').update(JSON.stringify(observation)).digest('hex')})+'\n'),{io});
  io.fsyncSync(parent.fd);
  const temp=base+'.bind-private-'+crypto.randomUUID();
  checkedIO.writeAt(parent.fd,temp,Buffer.from(next),{io});
  // Trusted host, exclusive operator edits. This is NOT cross-process CAS against hostile same-uid code.
  const current=checkedIO.readAt(parent.fd,base,{io,privateFile:true});
  if(!checkedIO.same(original.stat,current.stat)||!current.bytes.equals(original.bytes))fail('PRIVATE_CHANGED');
  renaming=true;io.renameSync(checkedIO.at(parent.fd,temp),checkedIO.at(parent.fd,base));io.fsyncSync(parent.fd);
  checkedIO.writeAt(parent.fd,base+'.bind-complete.json',Buffer.from('{"status":"ACCOUNT_BOUND"}\n'),{io});io.fsyncSync(parent.fd);
  return {status:'ACCOUNT_BOUND',providerAuthenticated:false};
 }catch {fail(renaming?'BIND_OUTCOME_UNKNOWN':'BIND_REJECTED');}finally{parent?.close();}
}
module.exports={PROFILE_PATH,KEYS,parseProfile,readPrivate,buildAccountPlan,matchAccount,bindAccount,accountObservation,prepareAccount,bindAccountFile};
