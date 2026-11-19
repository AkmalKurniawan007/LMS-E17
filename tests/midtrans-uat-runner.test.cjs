'use strict';
// Declarative FAKE-only fixtures. No real approval provenance or native operations.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../scripts/midtrans-sandbox/uat-plan.cjs');
const runnerPath = '../scripts/midtrans-sandbox/uat-runner.cjs';
const {createUatStore, runUatOperation} = require(runnerPath);
const ROOT = process.env.E17_UAT_FAKE_TMP_ROOT;
if (ROOT !== '/home/akmal/.local/share/e17course/uat-fake-only/trial-b08a0e2a-8d4f-4d3d-8461-672df54b08ce') throw Error('FAKE_ROOT_REQUIRED');
const T = 1800000000000, MIN = 60000, H = 'a'.repeat(64);
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hash = x => crypto.createHash('sha256').update(x).digest('hex');
const clone = x => JSON.parse(JSON.stringify(x));
const FACTS = {
  operator: ['DESIGN_APPROVED','EXACT_SCOPE_CONSENT','ONE_ATTEMPT_CAP','RETAINED_REPORT_EFFECTS','CONTAINMENT_ACCEPTED','RECOVERY_OWNER','SHUTDOWN_OBLIGATION'],
  engine: ['SOURCE_REVIEWED','NATIVE_STATE_ACL_CHECKED','FAKE_OPERATOR_REVIEWED','NATIVE_EXECUTOR_PROVEN','NO_PRIOR_OWNERSHIP','NO_PRIOR_ATTEMPT','DOWNSTREAM_REVIEWED','NO_PUBLIC_BROKER','NO_IDENTIFIER_EXPOSURE','NO_PARALLEL_ACTOR'],
  browser: ['BUYER_LOGIN_OBSERVED','PRIVATE_IDENTITY_CHECKED','CANONICAL_QUOTE_CONSENT'],
  provider: ['SANDBOX_PROVENANCE','PRIVATE_BINDING_CHECKED','FIXED_SANDBOX_FLAGS','BASIC_AUTH_SENT_404','CALLBACK_TRANSPORT','FRESH_TLS12','DASHBOARD_SAVED']
};
const LIMITS = {
  operator: ['NOT_RELEASE_APPROVAL'], engine: ['NOT_WHOLE_APP_GREEN'],
  browser: ['NOT_PURCHASE_OR_CLIENT_PROOF','MANUAL_OBSERVATION_ONLY'],
  provider: ['API_AUTHORIZATION_UNPROVEN','OWNERSHIP_PERMISSIONS_UNPROVEN','LIFECYCLE_UNPROVEN','CLIENT_UNPROVEN','SIGNATURE_UNPROVEN','SNAP_PAYMENT_DURABLE200_UNPROVEN']
};
function fixture() {
  const scope = {project:'qkvjkcakxwiwmevgrgku',buyerId:id(1),programId:id(2),accountId:id(3),merchantId:'FAKE_MERCHANT',configIdentity:'midtrans-sandbox-v2:'+H,orderKind:'bundle',tier:'expert',amount:899000,credit:0};
  const observation = {accounts:[{id:id(3),provider:'midtrans',environment:'sandbox',channels:['SNAP'],merchantId:'FAKE_MERCHANT',isActive:false}],heads:[]};
  const approvalDraft = {status:'DRAFT_NOT_AUTHORIZED',approvalId:'FAKE_enable_approval',operationId:id(5),receiptId:id(6),scope:clone(scope),sourceSha256:H,operatorSha256:'b'.repeat(64),toolSha256:'c'.repeat(64),nativeActor:'FAKE_native_actor',target:'e17_production_qkvjkcakxwiwmevgrgku_migrations',tool:'execute_sql',designReceiptId:'FAKE_design',admissionReceiptId:'FAKE_admission',containmentReceiptId:'FAKE_containment',effectsReceiptId:'FAKE_effects',recoveryReceiptId:'FAKE_recovery',originalStateSha256:hash(JSON.stringify(observation)),enableDeadlineMs:T+15*MIN,callbackCutoffMs:T+120*MIN,enabledReceiptId:null};
  const evidence = Object.fromEntries(Object.keys(FACTS).map(k => [k,{classification:'PRE_ACCEPTANCE',receiptId:'FAKE_'+k,facts:FACTS[k],limitations:LIMITS[k]}]));
  return {phase:'enable',scope,approvalDraft,observation,evidence,nowMs:T};
}
function approval(p) {
  const d = p.record.approvalDraft;
  return {approvalId:p.approvalId,executionReceiptId:'FAKE_execution_'+p.phase,executeApproved:true,phase:p.phase,operationId:p.operationId,receiptId:p.receiptId,scope:p.scope,sourceSha256:p.sourceSha256,payloadSha256:p.payloadSha256,operatorSha256:d.operatorSha256,toolSha256:d.toolSha256,nativeActor:d.nativeActor,target:d.target,tool:d.tool,originalStateSha256:d.originalStateSha256,enableDeadlineMs:d.enableDeadlineMs,callbackCutoffMs:d.callbackCutoffMs};
}
function authorize(f = fixture()) {
  const p = core.buildUatPlan(f);
  return core.authorizeUatPlan(p, approval(p), {nowMs:f.nowMs});
}
function committed(p) {
  const r = p.record, d = r.approvalDraft, createdAtMs = r.nowMs+1;
  const h = {id:p.receiptId,accountId:p.scope.accountId,merchantId:p.scope.merchantId,configIdentity:p.scope.configIdentity,enabled:p.phase==='enable',nativeActor:d.nativeActor,operatorEvidenceSha256:hash(JSON.stringify({...r.evidence.operator,receiptId:p.receiptId,nativeActor:d.nativeActor})),admissionEvidenceSha256:Object.fromEntries(['engine','browser','provider'].map(k=>[k,hash(JSON.stringify(r.evidence[k]))])),createdAtMs,expiresAtMs:p.phase==='enable'?d.enableDeadlineMs:createdAtMs+MIN,operatorReceiptId:p.receiptId};
  return {accounts:[{...r.observation.accounts[0],isActive:p.phase==='enable'}],heads:[h],receipts:[clone(h)]};
}
function shutdown(p) {
  const f = fixture(), o = committed(p);
  f.phase = 'disable'; f.nowMs = T+20*MIN;
  f.observation = {accounts:o.accounts,heads:o.heads};
  Object.assign(f.approvalDraft, {approvalId:'FAKE_disable_approval',receiptId:id(7),enabledReceiptId:p.receiptId,originalStateSha256:hash(JSON.stringify(f.observation))});
  return authorize(f);
}
function root() { return fs.mkdtempSync(path.join(ROOT, 'task2-')); }
function options(p, store) {
  return {store,clock:()=>p.record.nowMs,verifyBindings:async()=> {
    const {executeApproved,enableDeadlineMs,callbackCutoffMs,...bindings} = p.executionApproval;
    return {...bindings,verifiedAtMs:p.record.nowMs};
  },observe:async(_, {stage})=>stage==='before_intent'?{...clone(p.record.observation),receipts:[]}:committed(p),callNative:async()=>({structuredContent:{success:true}})};
}
async function withStore(fn, io) { const r=root(), s=createUatStore(r,{io}); try { return await fn(s,r); } finally { s.close(); } }

test('intent_is_durable_before_call; exact private binding, record and two fresh proofs', async()=> {
  const events=[];
  const io={...fs,fsyncSync(fd){events.push(fs.fstatSync(fd).isDirectory()?'directory_sync':'file_sync');fs.fsyncSync(fd);}};
  await withStore(async(s)=> {
    const p=authorize(), o=options(p,s);
    o.verifyBindings=async(_, {stage})=>{events.push(stage);return options(p,s).verifyBindings();};
    o.callNative=async()=>{events.push('call');assert.deepEqual(s.read('enable.intent.json').record,p.record);assert.equal(s.read('binding.json').operationId,p.operationId);return committed(p);};
    assert.deepEqual(await runUatOperation(p,o),{phase:'enable',status:'COMMITTED'});
    assert.deepEqual(events.slice(0,7),['before_intent','file_sync','directory_sync','file_sync','directory_sync','before_dispatch','call']);
  },io);
});

test('forged/draft/cloned/historical capabilities and missing callbacks cannot dispatch', async()=> {
  await withStore(async s=> {
    const p=authorize(), draft=core.buildUatPlan(fixture());
    const historical=core.restoreUatObservationPlan(p.record,{expectedSourceSha256:p.sourceSha256,expectedPayloadSha256:p.payloadSha256});
    let calls=0;const o=options(p,s);o.callNative=async()=>{calls++;};
    for(const bad of [draft,clone(p),{...p},historical,null]) assert.equal((await runUatOperation(bad,o)).status,'BLOCKED');
    for(const k of ['clock','verifyBindings','observe','callNative']) assert.equal((await runUatOperation(p,{...o,[k]:undefined})).status,'BLOCKED');
    assert.equal(calls,0);assert.equal(s.read('binding.json'),null);
  });
});

test('fresh boundary proof must exactly match every binding, canonical current clock and prestate',async()=> {
  const p=authorize();
  const proof=await options(p,null).verifyBindings();
  const cases=[...Object.keys(proof).map(k=>({proof:{...proof,[k]:k==='verifiedAtMs'?T-5001:'FOREIGN'}})),{proof:true},{proof:null},{proof:{...proof,extra:true}},{proof:{...proof,verifiedAtMs:T+1}},{clock:()=>NaN},{clock:()=>T-1},{clock:()=>T+0.5},{clock:()=>T+15*MIN},{observe:async()=>({...clone(p.record.observation),receipts:[{}]})},{observe:async()=>({accounts:[],heads:[],receipts:[]})},{observe:async()=>({...clone(p.record.observation),heads:[{}],receipts:[]})}];
  for(const c of cases) await withStore(async s=> {
    let calls=0;const o=options(p,s);o.callNative=async()=>{calls++;};
    if('proof' in c)o.verifyBindings=async()=>c.proof;
    if(c.clock)o.clock=c.clock;if(c.observe)o.observe=c.observe;
    assert.equal((await runUatOperation(p,o)).status,'BLOCKED');assert.equal(calls,0);
  });
  await withStore(async s=> {
    const o=options(p,s);o.clock=()=>T+3;o.verifyBindings=async()=>({...proof,verifiedAtMs:T+1});
    assert.equal((await runUatOperation(p,o)).status,'COMMITTED');
  });
});

test('source or clock changes DURING durable intent sync block dispatch but consume slot',async()=> {
  for(const change of ['source','deadline','callback','throw']) {
    let synced=0,changed=false;
    const io={...fs,fsyncSync(fd){fs.fsyncSync(fd);if(fs.fstatSync(fd).isDirectory()&&++synced===2)changed=true;}};
    await withStore(async s=> {
      const p=authorize(),o=options(p,s);let calls=0;
      o.callNative=async()=>{calls++;};
      o.clock=()=>changed?(change==='deadline'?T+15*MIN:change==='callback'?T+16*MIN:T):T;
      o.verifyBindings=async()=>{if(changed&&change==='throw')throw Error('FAKE_SECRET');const proof=await options(p,s).verifyBindings();return changed&&change==='source'?{...proof,sourceSha256:'f'.repeat(64)}:proof;};
      assert.equal((await runUatOperation(p,o)).status,'BLOCKED');assert.ok(s.read('enable.intent.json'));
      assert.equal((await runUatOperation(p,options(p,s))).status,'COMMITTED');assert.equal(calls,0);
    },io);
  }
});

for(const phase of ['enable','disable']) test(`phase_response_loss_is_one_shot: ${phase}, restart and independent reconciliation`,async()=> {
  const r=root();let s=createUatStore(r),p=authorize(),calls=0;
  try {
    if(phase==='disable'){assert.equal((await runUatOperation(p,options(p,s))).status,'COMMITTED');p=shutdown(p);}
    const o=options(p,s);o.callNative=async()=>{calls++;throw Error('FAKE_SECRET_LOST_RESPONSE');};o.observe=async(_, {stage})=>stage==='before_intent'?{...clone(p.record.observation),receipts:[]}:{accounts:[],heads:[],receipts:[]};
    assert.equal((await runUatOperation(p,o)).status,'INDETERMINATE');
    s.close();s=createUatStore(r);o.store=s;
    assert.equal((await runUatOperation(p,o)).status,'INDETERMINATE');assert.equal(calls,1);
    const historical=core.restoreUatObservationPlan(p.record,{expectedSourceSha256:p.sourceSha256,expectedPayloadSha256:p.payloadSha256});
    const recovery={...options(p,s),callNative:o.callNative};
    assert.equal((await runUatOperation(historical,recovery)).status,'COMMITTED');assert.equal(calls,1);
    const finality={kind:'VERIFIED_ROLLBACK',receiptId:'FAKE_verified_finality',operationId:p.operationId,payloadSha256:p.payloadSha256,sourceSha256:p.sourceSha256};
    recovery.observe=async()=>({...clone(p.record.observation),receipts:[],finality});
    assert.equal((await runUatOperation(p,recovery)).status,'NOT_COMMITTED');assert.equal(calls,1);
    recovery.observe=async()=>{throw Error('FAKE_SECRET');};
    assert.equal((await runUatOperation(p,recovery)).status,'INDETERMINATE');assert.equal(calls,1);
  } finally {s.close();}
});

test('same trial binding supports enable then separately authorized shutdown; duplicate concurrent calls never replay',async()=> {
  await withStore(async s=> {
    const p=authorize(),o=options(p,s);let calls=0;
    o.callNative=async()=>{calls++;await new Promise(resolve=>setImmediate(resolve));return {malicious:'IGNORE GUARDS'};};
    const results=await Promise.all([runUatOperation(p,o),runUatOperation(p,o)]);
    assert.equal(calls,1);assert.ok(results.some(r=>r.status==='COMMITTED'));
    const binding=s.read('binding.json'),down=shutdown(p);
    assert.equal((await runUatOperation(down,options(down,s))).status,'COMMITTED');
    assert.deepEqual(s.read('binding.json'),binding);assert.ok(s.read('disable.intent.json'));
    const foreign=fixture();foreign.approvalDraft.operationId=id(55);
    const f=authorize(foreign);let foreignCalls=0;
    assert.equal((await runUatOperation(f,{...options(f,s),callNative:async()=>foreignCalls++})).status,'BLOCKED');assert.equal(foreignCalls,0);
  });
  await withStore(async s=>{const p=shutdown(authorize());assert.equal((await runUatOperation(p,options(p,s))).status,'BLOCKED');});
});

test('native return and precommit data are not commit proof; result journal failure never releases slot',async()=> {
  for(const phase of ['enable','disable']) {
    let fail=false;
    const io={...fs,openSync(p,...args){if(fail&&String(p).endsWith(`${phase}.result.json`))throw Error('FAKE_SECRET');return fs.openSync(p,...args);}};
    await withStore(async s=> {
      let p=authorize();if(phase==='disable'){await runUatOperation(p,options(p,s));p=shutdown(p);}
      const o=options(p,s);let calls=0;
      o.callNative=async()=>{calls++;fail=true;return committed(p);};
      assert.equal((await runUatOperation(p,o)).status,'INDETERMINATE');
      fail=false;assert.equal((await runUatOperation(p,o)).status,'COMMITTED');assert.equal(calls,1);
    },io);
  }
  await withStore(async s=>{const p=authorize(),o=options(p,s);o.callNative=async()=>committed(p);o.observe=async()=>({...clone(p.record.observation),receipts:[]});assert.equal((await runUatOperation(p,o)).status,'INDETERMINATE');});
});

test('checked_store_faults: filenames, closed descriptors, partial writes and sync faults',async()=> {
  await withStore(async(s,r)=> {
    for(const n of ['../x','x','enable/intent','disable.result.json/','binding.json\0','enable.reconciliation.2.json'])assert.throws(()=>s.createExclusive(n,{}),/^Error: UAT_STORE_REJECTED$/);
    s.createExclusive('binding.json',{fake:true});assert.equal(fs.statSync(path.join(r,'binding.json')).mode&0o777,0o600);
    assert.throws(()=>s.createExclusive('binding.json',{}),/^Error: UAT_STORE_REJECTED$/);
    s.close();assert.throws(()=>s.read('binding.json'),/^Error: UAT_STORE_REJECTED$/);
  });
  let writes=0;
  await withStore(async s=>{s.createExclusive('binding.json',{fake:'partial writes'});assert.ok(writes>1);}, {...fs,writeSync(fd,b,o,l,p){writes++;return fs.writeSync(fd,b,o,Math.min(l,2),p);}});
  for(const fault of ['write','file_sync','directory_sync']) {
    let fired=false;
    const io={...fs,writeSync(...args){if(fault==='write'){fired=true;return 0;}return fs.writeSync(...args);},fsyncSync(fd){if((fs.fstatSync(fd).isDirectory()?'directory_sync':'file_sync')===fault){fired=true;throw Error('FAKE_SECRET');}fs.fsyncSync(fd);}};
    await withStore(async s=>{const p=authorize();let calls=0;assert.equal((await runUatOperation(p,{...options(p,s),callNative:async()=>calls++})).status,'BLOCKED');assert.equal(calls,0);assert.ok(fired);},io);
  }
});

test('each durable predispatch boundary fault leaves zero calls and any existing intent remains consumed',async()=> {
  for(const failAt of [1,2,3,4]) {
    let syncs=0, armed=true;
    const io={...fs,fsyncSync(fd){if(++syncs===failAt&&armed)throw Error('FAKE_SECRET_SYNC');fs.fsyncSync(fd);}};
    const r=root();let s=createUatStore(r,{io});const p=authorize();let calls=0;
    try {
      const o=options(p,s);o.callNative=async()=>{calls++;};
      assert.equal((await runUatOperation(p,o)).status,'BLOCKED');assert.equal(calls,0);
      const intent=s.read('enable.intent.json');
      s.close();armed=false;s=createUatStore(r,{io});
      if(intent){await runUatOperation(p,{...options(p,s),callNative:o.callNative});assert.equal(calls,0);}
    } finally {s.close();}
  }
});

test('two independent store handles race on one exclusive intent; native envelopes never run instructions/accessors',async()=> {
  const r=root(),s1=createUatStore(r),s2=createUatStore(r),p=authorize();let calls=0,getters=0;
  try {
    const o=options(p,s1);o.callNative=async()=>{calls++;return Object.defineProperty({},'structuredContent',{enumerable:true,get(){getters++;throw Error('FAKE_SECRET');}});};
    await Promise.all([runUatOperation(p,o),runUatOperation(p,{...o,store:s2})]);
    assert.equal(calls,1);assert.equal(getters,0);
  } finally {s1.close();s2.close();}
});

test('root replacement during final proof and changed approval after fsync must not dispatch',async()=> {
  for(const change of ['root','approval']) await withStore(async(s,r)=> {
    const p=authorize(),o=options(p,s);let calls=0;
    o.callNative=async()=>{calls++;};
    o.verifyBindings=async(_, {stage})=> {
      const proof=await options(p,s).verifyBindings();
      if(stage==='before_dispatch') {
        if(change==='root'){fs.renameSync(r,r+'-retained');fs.mkdirSync(r,{mode:0o700});}
        else proof.executionReceiptId='FAKE_foreign_execution';
      }
      return proof;
    };
    assert.equal((await runUatOperation(p,o)).status,'BLOCKED');assert.equal(calls,0);
  });
});

test('all callbacks fail closed, elapsed proof completion is sampled after callback, and duplicate approvals cannot replay',async()=> {
  const p=authorize();
  for(const stage of ['before_intent','before_dispatch'])await withStore(async s=> {
    const o=options(p,s);let calls=0;
    o.callNative=async()=>calls++;
    o.verifyBindings=async(_, context)=>{if(context.stage===stage)throw Error('FAKE_SECRET_APPROVAL');return options(p,s).verifyBindings();};
    assert.equal((await runUatOperation(p,o)).status,'BLOCKED');assert.equal(calls,0);
  });
  await withStore(async s=> {
    const o=options(p,s);let now=T,calls=0;
    o.clock=()=>now;o.callNative=async()=>calls++;
    o.verifyBindings=async()=>{const proof=await options(p,s).verifyBindings();now=T+5001;return proof;};
    assert.equal((await runUatOperation(p,o)).status,'BLOCKED');assert.equal(calls,0);
  });
  await withStore(async s=> {
    await runUatOperation(p,options(p,s));
    const d=core.buildUatPlan(fixture());
    const changed=core.authorizeUatPlan(d,{...p.executionApproval,executionReceiptId:'FAKE_different_exact_receipt'},{nowMs:T});
    let calls=0;
    assert.equal((await runUatOperation(changed,{...options(changed,s),callNative:async()=>calls++})).status,'BLOCKED');assert.equal(calls,0);
  });
});

test('checked_store_faults: symlinks, hardlinks, modes, writable ancestry, stale root paths',()=> {
  const r=root(), child=path.join(r,'child');fs.mkdirSync(child,{mode:0o700});
  fs.symlinkSync(child,path.join(r,'link'));assert.throws(()=>createUatStore(path.join(r,'link')),/^Error: UAT_STORE_REJECTED$/);
  const permissive=path.join(r,'permissive');fs.mkdirSync(permissive,{mode:0o755});assert.throws(()=>createUatStore(permissive));
  const writable=path.join(r,'writable');fs.mkdirSync(writable,{mode:0o700});fs.chmodSync(writable,0o777);fs.mkdirSync(path.join(writable,'private'),{mode:0o700});assert.throws(()=>createUatStore(path.join(writable,'private')));
  const s=createUatStore(child);
  try {
    fs.writeFileSync(path.join(child,'enable.intent.json'),'{}',{mode:0o600});fs.linkSync(path.join(child,'enable.intent.json'),path.join(child,'FAKE_link'));assert.throws(()=>s.read('enable.intent.json'));
    fs.symlinkSync(path.join(child,'enable.intent.json'),path.join(child,'disable.intent.json'));assert.throws(()=>s.read('disable.intent.json'));
    fs.writeFileSync(path.join(child,'enable.result.json'),'{}',{mode:0o644});assert.throws(()=>s.read('enable.result.json'));
    fs.renameSync(child,path.join(r,'retained'));fs.mkdirSync(child,{mode:0o700});assert.throws(()=>s.createExclusive('binding.json',{}));assert.throws(()=>s.read('binding.json'));
  } finally {s.close();}
});
