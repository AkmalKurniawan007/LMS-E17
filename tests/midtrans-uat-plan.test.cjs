'use strict';
// Every identifier and receipt in this file is a FAKE offline fixture, never admission.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const crypto=require('node:crypto');
const modulePath=path.resolve(__dirname,'../scripts/midtrans-sandbox/uat-plan.cjs');
const api=()=>require(modulePath);
const H='a'.repeat(64), T=1800000000000, MIN=60000;
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const clone=x=>JSON.parse(JSON.stringify(x));
const FACTS={operator:['DESIGN_APPROVED','EXACT_SCOPE_CONSENT','ONE_ATTEMPT_CAP','RETAINED_REPORT_EFFECTS','CONTAINMENT_ACCEPTED','RECOVERY_OWNER','SHUTDOWN_OBLIGATION'],engine:['SOURCE_REVIEWED','NATIVE_STATE_ACL_CHECKED','FAKE_OPERATOR_REVIEWED','NATIVE_EXECUTOR_PROVEN','NO_PRIOR_OWNERSHIP','NO_PRIOR_ATTEMPT','DOWNSTREAM_REVIEWED','NO_PUBLIC_BROKER','NO_IDENTIFIER_EXPOSURE','NO_PARALLEL_ACTOR'],browser:['BUYER_LOGIN_OBSERVED','PRIVATE_IDENTITY_CHECKED','CANONICAL_QUOTE_CONSENT'],provider:['SANDBOX_PROVENANCE','PRIVATE_BINDING_CHECKED','FIXED_SANDBOX_FLAGS','BASIC_AUTH_SENT_404','CALLBACK_TRANSPORT','FRESH_TLS12','DASHBOARD_SAVED']};
const LIMITS={operator:['NOT_RELEASE_APPROVAL'],engine:['NOT_WHOLE_APP_GREEN'],browser:['NOT_PURCHASE_OR_CLIENT_PROOF','MANUAL_OBSERVATION_ONLY'],provider:['API_AUTHORIZATION_UNPROVEN','OWNERSHIP_PERMISSIONS_UNPROVEN','LIFECYCLE_UNPROVEN','CLIENT_UNPROVEN','SIGNATURE_UNPROVEN','SNAP_PAYMENT_DURABLE200_UNPROVEN']};
function fixture(){
 const scope={project:'qkvjkcakxwiwmevgrgku',buyerId:id(1),programId:id(2),accountId:id(3),merchantId:'FAKE_MERCHANT',configIdentity:'midtrans-sandbox-v2:'+H,orderKind:'bundle',tier:'expert',amount:899000,credit:0};
 const observation={accounts:[{id:scope.accountId,provider:'midtrans',environment:'sandbox',channels:['SNAP'],merchantId:scope.merchantId,isActive:false}],heads:[{id:id(4),accountId:scope.accountId,merchantId:scope.merchantId,configIdentity:scope.configIdentity,enabled:false,nativeActor:'FAKE_native_actor',operatorEvidenceSha256:H,admissionEvidenceSha256:{engine:H,browser:H,provider:H},createdAtMs:T-MIN,expiresAtMs:T,operatorReceiptId:'FAKE_prior'}]};
 const approvalDraft={status:'DRAFT_NOT_AUTHORIZED',approvalId:'FAKE_approval',operationId:id(5),receiptId:id(6),scope:clone(scope),sourceSha256:H,operatorSha256:'b'.repeat(64),toolSha256:'c'.repeat(64),nativeActor:'FAKE_native_actor',target:'e17_production_qkvjkcakxwiwmevgrgku_migrations',tool:'execute_sql',designReceiptId:'FAKE_design',admissionReceiptId:'FAKE_admission',containmentReceiptId:'FAKE_containment',effectsReceiptId:'FAKE_effects',recoveryReceiptId:'FAKE_recovery',originalStateSha256:crypto.createHash('sha256').update(JSON.stringify(observation)).digest('hex'),enableDeadlineMs:T+15*MIN,callbackCutoffMs:T+105*MIN,enabledReceiptId:null};
 const evidence=Object.fromEntries(Object.keys(FACTS).map(k=>[k,{classification:'PRE_ACCEPTANCE',receiptId:'FAKE_'+k,facts:[...FACTS[k]],limitations:[...LIMITS[k]]}]));
 return {phase:'enable',scope,approvalDraft,observation,evidence,nowMs:T};
}
function approval(p){return {approvalId:p.approvalId,executionReceiptId:'FAKE_exact_execution',executeApproved:true,phase:p.phase,operationId:p.operationId,receiptId:p.receiptId,scope:clone(p.scope),sourceSha256:p.sourceSha256,payloadSha256:p.payloadSha256,operatorSha256:p.record.approvalDraft.operatorSha256,toolSha256:p.record.approvalDraft.toolSha256,nativeActor:p.record.approvalDraft.nativeActor,target:p.record.approvalDraft.target,tool:'execute_sql',originalStateSha256:p.record.approvalDraft.originalStateSha256,enableDeadlineMs:p.record.approvalDraft.enableDeadlineMs,callbackCutoffMs:p.record.approvalDraft.callbackCutoffMs};}
function shutdown(){const f=fixture();f.phase='disable';f.observation.accounts[0].isActive=true;Object.assign(f.observation.heads[0],{enabled:true,operatorReceiptId:'FAKE_own_enable',createdAtMs:T,expiresAtMs:T+15*MIN});f.approvalDraft.enabledReceiptId='FAKE_own_enable';f.approvalDraft.originalStateSha256=crypto.createHash('sha256').update(JSON.stringify(f.observation)).digest('hex');f.nowMs=T+20*MIN;return f;}
function committed(p){const operatorText=JSON.stringify({...p.record.evidence.operator,receiptId:p.receiptId,nativeActor:p.record.approvalDraft.nativeActor});return {accounts:[{...p.record.observation.accounts[0],isActive:p.phase==='enable'}],heads:[{id:p.receiptId,accountId:p.scope.accountId,merchantId:p.scope.merchantId,configIdentity:p.scope.configIdentity,enabled:p.phase==='enable',nativeActor:p.record.approvalDraft.nativeActor,operatorEvidenceSha256:crypto.createHash('sha256').update(operatorText).digest('hex'),admissionEvidenceSha256:Object.fromEntries(['engine','browser','provider'].map(k=>[k,crypto.createHash('sha256').update(JSON.stringify(p.record.evidence[k])).digest('hex')])),operatorReceiptId:p.receiptId,createdAtMs:T+1,expiresAtMs:p.phase==='enable'?T+15*MIN:T+MIN}],receipts:[]};}
function firstEnable(){
 const f=fixture();
 f.observation.heads=[];
 f.approvalDraft.originalStateSha256=crypto.createHash('sha256').update(JSON.stringify(f.observation)).digest('hex');
 return f;
}
function throwsMutation(change){const f=fixture();change(f);assert.throws(()=>api().buildUatPlan(f),/^Error: UAT rejected$/);}
test('enable_requires_all_limited_admission_and_exact_scope',()=>{
 const p=api().buildUatPlan(fixture());assert.equal(api().isAuthorizedUatPlan(p),false);assert.ok(Object.isFrozen(p.scope));
 for(const k of Object.keys(FACTS)){
  throwsMutation(f=>delete f.evidence[k]);throwsMutation(f=>f.evidence[k].classification='PASS');throwsMutation(f=>f.evidence[k].facts.pop());throwsMutation(f=>f.evidence[k].receiptId='pending');
 }
 for(const [k,v] of Object.entries({project:'other',tier:'complete',credit:1,amount:1,configIdentity:'wrong',buyerId:'bad',serverKey:'secret'}))throwsMutation(f=>f.scope[k]=v);
 for(const k of ['designReceiptId','admissionReceiptId','containmentReceiptId','effectsReceiptId','recoveryReceiptId'])throwsMutation(f=>delete f.approvalDraft[k]);
 throwsMutation(f=>f.approvalDraft.enableDeadlineMs=T);throwsMutation(f=>f.approvalDraft.enableDeadlineMs=T+15*MIN+1);throwsMutation(f=>f.evidence.provider.limitations.pop());
});
test('exact_authorization_is_separate_from_drafting',()=>{
 const p=api().buildUatPlan(fixture()),a=approval(p);assert.equal(api().isAuthorizedUatPlan(p),false);
 for(const k of Object.keys(a)){const bad=clone(a);delete bad[k];assert.throws(()=>api().authorizeUatPlan(p,bad,{nowMs:T}));}
 for(const k of ['payloadSha256','sourceSha256','toolSha256','operatorSha256','nativeActor','target','tool']){const bad=clone(a);bad[k]='changed';assert.throws(()=>api().authorizeUatPlan(p,bad,{nowMs:T}));}
 assert.throws(()=>api().authorizeUatPlan(p,{...a,executeApproved:false},{nowMs:T}));
 assert.throws(()=>api().authorizeUatPlan(p,{...a,scope:{...a.scope,credit:1}},{nowMs:T}));
 assert.throws(()=>api().authorizeUatPlan(clone(p),a,{nowMs:T}));
 const authorized=api().authorizeUatPlan(p,a,{nowMs:T});assert.equal(api().isAuthorizedUatPlan(authorized),true);assert.equal(api().isAuthorizedUatPlan(clone(authorized)),false);
 assert.throws(()=>api().authorizeUatPlan(p,a,{nowMs:T+15*MIN}));
});
test('enable_and_shutdown_sql_are_configuration_only',()=>{
 for(const f of [fixture(),shutdown()]){const p=api().buildUatPlan(f),q=p.query;
 assert.deepEqual([...q.matchAll(/\bUPDATE\s+public\.(\w+)/g)].map(m=>m[1]),['checkout_gateway_accounts']);
 assert.deepEqual([...q.matchAll(/\bINSERT INTO\s+public\.(\w+)/g)].map(m=>m[1]),['checkout_midtrans_activation_v2']);
 assert.doesNotMatch(q,/\b(?:DELETE|CREATE|ALTER|GRANT|REVOKE|DROP|set_config|set role)\b/i);assert.match(q,/SET LOCAL lock_timeout='5s'/);assert.match(q,/SET LOCAL statement_timeout='15s'/);assert.match(q,/FOR UPDATE/);assert.match(q,/RAISE EXCEPTION/);assert.match(q,/END;\n\$uat\$;/);assert.equal((q.match(/SELECT jsonb_build_object/g)||[]).length,1);
 if(f.phase==='disable'){assert.match(q,/recorded:=clock_timestamp\(\)/);assert.match(q,/recorded\+interval '1 minute'/);}
 }
 for(const bad of ["x'; DROP TABLE x;--",'$uat$','x'.repeat(201),'../private','pending','PASS'])throwsMutation(f=>f.evidence.operator.receiptId=bad);
 throwsMutation(f=>f.query='DELETE');
});
test('clock_and_head_guards',()=>{
 const a=api();for(const [stage,n] of [['enable',105],['submit',90]]){assert.equal(a.assertUatTiming({stage,nowMs:T,callbackCutoffMs:T+n*MIN}),true);assert.throws(()=>a.assertUatTiming({stage,nowMs:T,callbackCutoffMs:T+n*MIN-1}));}
 assert.equal(a.assertUatTiming({stage:'simulator',nowMs:T,invoiceExpiresAtMs:T+MIN,callbackCutoffMs:T+31*MIN}),true);
 for(const x of [{invoiceExpiresAtMs:T+MIN,callbackCutoffMs:T+31*MIN-1},{invoiceExpiresAtMs:T},{invoiceExpiresAtMs:Infinity},{callbackCutoffMs:NaN}])assert.throws(()=>a.assertUatTiming({stage:'simulator',nowMs:T,callbackCutoffMs:T+100*MIN,...x}));
 for(const change of [f=>f.observation.accounts=[],f=>f.observation.accounts.push(clone(f.observation.accounts[0])),f=>f.observation.accounts[0].isActive=true,f=>f.observation.accounts[0].merchantId='FOREIGN',f=>f.observation.heads=[],f=>f.observation.heads.push(clone(f.observation.heads[0])),f=>f.observation.heads[0].configIdentity='bad',f=>f.nowMs=NaN])throwsMutation(change);
 const d=a.buildUatPlan(shutdown());assert.equal(a.isAuthorizedUatPlan(a.authorizeUatPlan(d,approval(d),{nowMs:T+40*MIN})),true);
 const bad=shutdown();bad.approvalDraft.enabledReceiptId='FAKE_foreign';assert.throws(()=>a.buildUatPlan(bad));
 const foreignActor=shutdown();foreignActor.approvalDraft.nativeActor='FAKE_other_actor';assert.throws(()=>a.buildUatPlan(foreignActor));
 const wrongDeadline=shutdown();wrongDeadline.approvalDraft.enableDeadlineMs++;assert.throws(()=>a.buildUatPlan(wrongDeadline));
 const legacy=fixture();legacy.observation.heads[0].nativeActor=null;legacy.observation.heads[0].operatorReceiptId=null;legacy.approvalDraft.originalStateSha256=crypto.createHash('sha256').update(JSON.stringify(legacy.observation)).digest('hex');assert.ok(a.buildUatPlan(legacy));
 const p=a.buildUatPlan(fixture());assert.match(p.query,/nativeActor/);assert.match(p.query,/created_at\)\*1000/);
 const noHead=shutdown();noHead.observation.heads=[];noHead.approvalDraft.originalStateSha256=crypto.createHash('sha256').update(JSON.stringify(noHead.observation)).digest('hex');assert.throws(()=>a.buildUatPlan(noHead));
});
test('reconciliation_never_infers_absence_is_rollback',()=>{
 const a=api(),p=a.buildUatPlan(fixture()),o=committed(p);o.receipts=[clone(o.heads[0])];assert.deepEqual(a.classifyUatObservation(p,o),{state:'COMMITTED'});
 assert.deepEqual(a.classifyUatObservation(p,{accounts:[],heads:[],receipts:[]}),{state:'INDETERMINATE'});
 assert.deepEqual(a.classifyUatObservation(p,{error:'rollback',rolledBack:true}),{state:'INDETERMINATE'});
 const bad=clone(o);bad.heads[0].id=id(99);assert.equal(a.classifyUatObservation(p,bad).state,'CONFLICT');
 const changedEvidence=clone(o);changedEvidence.receipts[0].admissionEvidenceSha256.provider=H;changedEvidence.heads=clone(changedEvidence.receipts);assert.equal(a.classifyUatObservation(p,changedEvidence).state,'CONFLICT');
 for(const k of ['accounts','heads']){const absent=clone(o);absent[k]=[];assert.equal(a.classifyUatObservation(p,absent).state,'INDETERMINATE');}
 const finality={kind:'VERIFIED_ROLLBACK',receiptId:'FAKE_independent_finality',operationId:p.operationId,payloadSha256:p.payloadSha256,sourceSha256:p.sourceSha256};
 assert.equal(a.classifyUatObservation(p,{...clone(p.record.observation),receipts:[],finality}).state,'NOT_COMMITTED');
 const d=a.buildUatPlan(shutdown()),down=committed(d);down.heads[0].createdAtMs=d.record.nowMs+1;down.heads[0].expiresAtMs=down.heads[0].createdAtMs+MIN;down.receipts=[clone(down.heads[0])];assert.equal(a.classifyUatObservation(d,down).state,'COMMITTED');down.heads[0].expiresAtMs++;down.receipts=[clone(down.heads[0])];assert.equal(a.classifyUatObservation(d,down).state,'CONFLICT');
 finality.payloadSha256='f'.repeat(64);assert.notEqual(a.classifyUatObservation(p,{...clone(p.record.observation),receipts:[],finality}).state,'NOT_COMMITTED');
});
test('restart_after_expiry_remains_observable_not_dispatchable',()=>{
 const a=api(),p=a.buildUatPlan(fixture()),record=clone(p.record);delete require.cache[modulePath];const fresh=api();
 const expected={expectedSourceSha256:p.sourceSha256,expectedPayloadSha256:p.payloadSha256};const h=fresh.restoreUatObservationPlan(record,expected);
 assert.equal(fresh.isAuthorizedUatPlan(h),false);assert.match(h.query,/^BEGIN READ ONLY;/);assert.doesNotMatch(h.query,/\b(?:UPDATE|INSERT|DO)\b/);assert.throws(()=>fresh.authorizeUatPlan(h,approval(p),{nowMs:T+999*MIN}));
 const o=committed(p);o.receipts=[clone(o.heads[0])];assert.equal(fresh.classifyUatObservation(h,o).state,'COMMITTED');
 for(const change of [r=>r.approvalDraft.operatorSha256='f'.repeat(64),r=>{r.scope.buyerId=id(99);r.approvalDraft.scope.buyerId=id(99);},r=>r.approvalDraft.operationId=id(99),r=>r.approvalDraft.recoveryReceiptId='FAKE_changed']){const altered=clone(record);change(altered);assert.throws(()=>fresh.restoreUatObservationPlan(altered,expected));}
 record.scope.credit=1;assert.throws(()=>fresh.restoreUatObservationPlan(record,expected));assert.throws(()=>fresh.restoreUatObservationPlan(p.record,{...expected,expectedPayloadSha256:'f'.repeat(64)}));
});
test('first_enable_accepts_only_explicit_bound_zero_head_without_seed_write',()=>{
 const a=api(),f=firstEnable(),p=a.buildUatPlan(f),legacy=a.buildUatPlan(fixture());
 assert.equal(a.isAuthorizedUatPlan(p),false);
 assert.deepEqual(p.record.observation.heads,[]);
 assert.ok(Object.isFrozen(p.record.observation.heads));
 assert.notEqual(p.payloadSha256,legacy.payloadSha256);
 assert.notEqual(p.record.approvalDraft.originalStateSha256,legacy.record.approvalDraft.originalStateSha256);
 assert.throws(()=>a.authorizeUatPlan(p,approval(legacy),{nowMs:T}));
 const exact=approval(p);
 assert.equal(a.isAuthorizedUatPlan(a.authorizeUatPlan(p,exact,{nowMs:T})),true);
 assert.throws(()=>a.authorizeUatPlan(p,{...exact,executeApproved:false},{nowMs:T}));
 assert.throws(()=>a.authorizeUatPlan(p,exact,{nowMs:T+15*MIN}));
 const absenceGuard=`IF EXISTS(SELECT 1 FROM public.checkout_midtrans_activation_v2 WHERE gateway_account_id='${f.scope.accountId}'::uuid) THEN RAISE EXCEPTION 'UAT guard'; END IF;`;
 assert.ok(p.query.indexOf('FOR UPDATE;')<p.query.indexOf(absenceGuard));
 assert.ok(p.query.indexOf(absenceGuard)>0);
 assert.ok(p.query.indexOf(absenceGuard)<p.query.indexOf('UPDATE public.checkout_gateway_accounts'));
 assert.ok(p.query.lastIndexOf(absenceGuard)>p.query.indexOf('recorded:=clock_timestamp()'));
 assert.ok(p.query.lastIndexOf(absenceGuard)<p.query.indexOf('INSERT INTO public.checkout_midtrans_activation_v2'));
 assert.equal((p.query.match(/\bINSERT INTO\b/g)||[]).length,1);
 assert.equal((p.query.match(/\bUPDATE public.checkout_gateway_accounts\b/g)||[]).length,1);
 assert.doesNotMatch(p.query,/\b(?:DELETE|CREATE|ALTER|GRANT|REVOKE|DROP)\b/i);
 assert.doesNotMatch(p.query,/undefined|null|FAKE_prior/);
 assert.equal((p.query.match(/SELECT jsonb_build_object/g)||[]).length,1);
 const stale=firstEnable();stale.approvalDraft.originalStateSha256=fixture().approvalDraft.originalStateSha256;
 assert.throws(()=>a.buildUatPlan(stale));
 for(const change of [x=>delete x.observation.heads,x=>x.observation.heads=[null],x=>x.observation.accounts[0].isActive=true,x=>x.evidence.provider.limitations.pop(),x=>x.approvalDraft.enabledReceiptId='FAKE_own_enable']){
  const bad=firstEnable();change(bad);
  bad.approvalDraft.originalStateSha256=crypto.createHash('sha256').update(JSON.stringify(bad.observation)).digest('hex');
  assert.throws(()=>a.buildUatPlan(bad));
 }
});
test('first_enable_reconciliation_keeps_absence_and_finality_distinct',()=>{
 const a=api(),p=a.buildUatPlan(firstEnable());
 const original={...clone(p.record.observation),receipts:[]};
 assert.equal(a.classifyUatObservation(p,original).state,'INDETERMINATE');
 const finality={kind:'VERIFIED_NO_DISPATCH',receiptId:'FAKE_independent_finality',operationId:p.operationId,payloadSha256:p.payloadSha256,sourceSha256:p.sourceSha256};
 for(const kind of ['VERIFIED_NO_DISPATCH','VERIFIED_ROLLBACK'])assert.equal(a.classifyUatObservation(p,{...original,finality:{...finality,kind}}).state,'NOT_COMMITTED');
 for(const change of [x=>x.operationId=id(99),x=>x.payloadSha256='f'.repeat(64),x=>x.sourceSha256='f'.repeat(64),x=>x.kind='rollback',x=>x.receiptId='pending']){
  const bad=clone(finality);change(bad);
  assert.equal(a.classifyUatObservation(p,{...original,finality:bad}).state,'INDETERMINATE');
 }
 assert.equal(a.classifyUatObservation(p,{...original,rolledBack:true,error:'rollback'}).state,'INDETERMINATE');
 assert.equal(a.classifyUatObservation(p,{...original,accounts:[],finality}).state,'INDETERMINATE');
 const appeared={...clone(original),heads:clone(fixture().observation.heads),finality};
 assert.equal(a.classifyUatObservation(p,appeared).state,'CONFLICT');
 const observed=committed(p);observed.receipts=clone(observed.heads);
 assert.equal(a.classifyUatObservation(p,observed).state,'COMMITTED');
 for(const k of ['accounts','heads']){
  const partial=clone(observed);partial[k]=[];partial.finality=finality;
  assert.equal(a.classifyUatObservation(p,partial).state,'INDETERMINATE');
 }
 for(const change of [h=>h.nativeActor='FAKE_other_actor',h=>h.createdAtMs=T-1,h=>h.expiresAtMs++,h=>h.admissionEvidenceSha256.provider=H]){
  const bad=clone(observed);change(bad.receipts[0]);bad.heads=clone(bad.receipts);
  assert.equal(a.classifyUatObservation(p,bad).state,'CONFLICT');
 }
 assert.equal(a.isAuthorizedUatPlan(p),false);
});
test('first_enable_restart_after_expiry_restores_only_readonly_capability',()=>{
 const p=api().buildUatPlan(firstEnable()),saved=clone(p.record),exact=approval(p);
 delete require.cache[modulePath];const fresh=api();
 const expected={expectedSourceSha256:p.sourceSha256,expectedPayloadSha256:p.payloadSha256};
 const h=fresh.restoreUatObservationPlan(saved,expected);
 assert.equal(h.kind,'HISTORICAL_READ_ONLY');
 assert.equal(h.query,h.observationQuery);
 assert.match(h.query,/^BEGIN READ ONLY;/);
 assert.doesNotMatch(h.query,/\b(?:UPDATE|INSERT|DO)\b|undefined|null|FAKE_prior/);
 assert.equal(fresh.isAuthorizedUatPlan(h),false);
 assert.throws(()=>fresh.authorizeUatPlan(h,exact,{nowMs:T+999*MIN}));
 assert.equal(fresh.classifyUatObservation(h,{...clone(saved.observation),receipts:[]}).state,'INDETERMINATE');
 const observed=committed(p);observed.receipts=clone(observed.heads);
 assert.equal(fresh.classifyUatObservation(h,observed).state,'COMMITTED');
 const changed=clone(saved);changed.observation.heads=clone(fixture().observation.heads);
 changed.approvalDraft.originalStateSha256=crypto.createHash('sha256').update(JSON.stringify(changed.observation)).digest('hex');
 assert.throws(()=>fresh.restoreUatObservationPlan(changed,expected));
 const stale=clone(saved);stale.observation.heads=clone(fixture().observation.heads);
 assert.throws(()=>fresh.restoreUatObservationPlan(stale,expected));
});
test('invalid_input_has_zero_io',()=>{
 const source=fs.readFileSync(modulePath,'utf8');let imports=[];const sandbox={module:{exports:{}},require(name){imports.push(name);assert.equal(name,'node:crypto');return crypto;}};
 vm.createContext(sandbox);vm.runInContext(source,sandbox);vm.runInContext(`module.exports.buildUatPlan(${JSON.stringify(fixture())})`,sandbox);assert.throws(()=>sandbox.module.exports.buildUatPlan(null));assert.deepEqual(imports,['node:crypto']);const accessor=fixture();Object.defineProperty(accessor.scope,'serverKey',{get(){throw Error('getter ran');},enumerable:true});assert.throws(()=>api().buildUatPlan(accessor),/^Error: UAT rejected$/);
 const hidden=fixture();Object.defineProperty(hidden.scope,'serverKey',{value:'FAKE_NEVER_A_KEY',enumerable:false});assert.throws(()=>api().buildUatPlan(hidden),/^Error: UAT rejected$/);
 assert.doesNotMatch(source,/process\.|console\.|fetch\(|Date\.now|node:fs|node:https|node:http/);
});
// Addendum v4 (trial 2): exactly two engine variants are admissible. The engine fact list is the
// existing one, or that same list with NO_PRIOR_ATTEMPT replaced by PRIOR_ATTEMPT_RECONCILED.
const RECONCILED='PRIOR_ATTEMPT_RECONCILED', NO_PRIOR='NO_PRIOR_ATTEMPT';
const variantFacts=()=>[...FACTS.engine.filter(f=>f!==NO_PRIOR),RECONCILED];
const reseal=f=>{f.approvalDraft.originalStateSha256=crypto.createHash('sha256').update(JSON.stringify(f.observation)).digest('hex');return f;};
function reconciled(n){
 const f=n===undefined?fixture():n;
 f.evidence.engine.facts=variantFacts();
 return reseal(f);
}
const reconciledFirst=()=>reconciled(firstEnable());
const reconciledShutdown=()=>reconciled(shutdown());
// Observation for a plan whose evidence may be either engine variant; hashes derive from that plan.
function compatible(p){
 const h=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
 const createdAtMs=p.phase==='enable'?T+1:p.record.nowMs+1;
 const head={id:p.receiptId,accountId:p.scope.accountId,merchantId:p.scope.merchantId,configIdentity:p.scope.configIdentity,enabled:p.phase==='enable',nativeActor:p.record.approvalDraft.nativeActor,operatorEvidenceSha256:h({...p.record.evidence.operator,receiptId:p.receiptId,nativeActor:p.record.approvalDraft.nativeActor}),admissionEvidenceSha256:Object.fromEntries(['engine','browser','provider'].map(k=>[k,h(p.record.evidence[k])])),operatorReceiptId:p.receiptId,createdAtMs,expiresAtMs:p.phase==='enable'?T+15*MIN:createdAtMs+MIN};
 return {accounts:[{...p.record.observation.accounts[0],isActive:p.phase==='enable'}],heads:[head],receipts:[clone(head)]};
}
const engineShaOf=p=>crypto.createHash('sha256').update(JSON.stringify(p.record.evidence.engine)).digest('hex');
const mutates=(base,change)=>{const f=base();change(f);return f;};
function rejects(f,label){assert.throws(()=>api().buildUatPlan(f),/^Error: UAT rejected$/,label);}
test('addendum_v4_engine_variant_is_accepted_on_every_admission_path',()=>{
 const a=api();
 for(const build of [reconciled,reconciledFirst,reconciledShutdown]){
  const f=build(),p=a.buildUatPlan(f);
  assert.deepEqual([...p.record.evidence.engine.facts].sort(),[...variantFacts()].sort());
  assert.equal(p.record.evidence.engine.facts.includes(NO_PRIOR),false);
  assert.equal(a.isAuthorizedUatPlan(p),false);
  assert.equal(a.isAuthorizedUatPlan(a.authorizeUatPlan(p,approval(p),{nowMs:f.nowMs})),true);
 }
 // the plain variant-1 set stays admissible and unchanged
 const legacy=a.buildUatPlan(fixture());
 assert.deepEqual([...legacy.record.evidence.engine.facts].sort(),[...FACTS.engine].sort());
 assert.equal(reconciled().phase,'enable');
 assert.equal(reconciledFirst().observation.heads.length,0);
 assert.equal(reconciledShutdown().phase,'disable');
});
test('addendum_v4_engine_variant_only_replaces_one_label',()=>{
 for(const base of [fixture,firstEnable,shutdown]){
  rejects(mutates(base,f=>{f.evidence.engine.facts=[...FACTS.engine, RECONCILED];}),'both labels present');
  rejects(mutates(base,f=>{f.evidence.engine.facts=[...variantFacts(), NO_PRIOR];}),'both labels reversed');
  rejects(mutates(base,f=>{f.evidence.engine.facts=FACTS.engine.filter(x=>x!==NO_PRIOR);}),'missing label');
  rejects(mutates(base,f=>{f.evidence.engine.facts=variantFacts().filter(x=>x!==RECONCILED);}),'missing replacement');
  rejects(mutates(base,f=>{f.evidence.engine.facts=[...variantFacts(), 'EXTRA_UNKNOWN_FACT'];}),'extra label');
  rejects(mutates(base,f=>{f.evidence.engine.facts=[...variantFacts(), RECONCILED];}),'duplicate label');
  rejects(mutates(base,f=>{f.evidence.engine.facts=variantFacts().map(x=>x==='DOWNSTREAM_REVIEWED'?RECONCILED:x);}),'wrong subject replaced');
  rejects(mutates(base,f=>{f.evidence.engine.facts=[...variantFacts()].reverse().concat();  f.evidence.engine.facts=[...FACTS.engine].filter(x=>x!==NO_PRIOR).concat('PRIOR_ATTEMPT_RECONCILED_');}),'near miss label');
 }
 // a variant label in any other category is invalid, in both variants
 for(const base of [reconciled,reconciledFirst,reconciledShutdown,fixture,firstEnable,shutdown]){
  for(const k of ['operator','browser','provider']){
   rejects(mutates(base,f=>{f.evidence[k].facts=[...f.evidence[k].facts.filter(x=>!x.startsWith('NOT_')&&x!=='SHUTDOWN_OBLIGATION'&&x!=='CANONICAL_QUOTE_CONSENT'&&x!=='DASHBOARD_SAVED'),RECONCILED];}),`${k} holds variant label`);
  }
  rejects(mutates(base,f=>{f.evidence.operator.facts=[...f.evidence.operator.facts,RECONCILED];}),'operator gains label');
  rejects(mutates(base,f=>{f.evidence.engine.limitations=[...LIMITS.engine,RECONCILED];}),'limitation gains label');
 }
 // the variant never relaxes the remaining engine facts or limitations
 for(const base of [reconciled,reconciledFirst,reconciledShutdown]){
  rejects(mutates(base,f=>{f.evidence.engine.facts=f.evidence.engine.facts.filter(x=>x!=='SOURCE_REVIEWED');}),'variant drops other fact');
  rejects(mutates(base,f=>{f.evidence.engine.limitations=[];}),'variant drops limitation');
  rejects(mutates(base,f=>{f.evidence.engine.classification='PASS';}),'variant reclassifies');
  rejects(mutates(base,f=>{f.evidence.engine.receiptId='pending';}),'variant receipt unbound');
  // control: the untouched variant builds, so each rejection above is caused by that mutation alone
  assert.ok(api().buildUatPlan(base()));
 }
});
test('addendum_v4_engine_variant_is_hash_bound_into_sql_evidence_and_payload',()=>{
 const a=api();
 const cases=[[fixture(),reconciled(),'enable disabled-head'],[firstEnable(),reconciledFirst(),'enable zero-head'],[shutdown(),reconciledShutdown(),'disable']];
 for(const [v1,v2,label] of cases){
  const p1=a.buildUatPlan(v1),p2=a.buildUatPlan(v2);
  assert.notEqual(p1.payloadSha256,p2.payloadSha256,label);
  // read-only observation SQL carries no evidence text; it must stay identical across variants
  assert.equal(p1.observationQuery,p2.observationQuery,label);
  assert.equal(p1.sourceSha256,p2.sourceSha256,label);
  assert.notEqual(p1.record.evidence.engine.facts.join('|'),p2.record.evidence.engine.facts.join('|'),label);
  // the chosen engine facts are emitted verbatim inside the INSERT evidence literal
  const engineLiteral=JSON.stringify({...p2.record.evidence.engine,receiptId:p2.record.evidence.engine.receiptId});
  assert.ok(p2.query.includes(engineLiteral),label);
  assert.match(p2.query,/PRIOR_ATTEMPT_RECONCILED/,label);
  assert.doesNotMatch(p2.query,/NO_PRIOR_ATTEMPT/,label);
  assert.match(p1.query,/NO_PRIOR_ATTEMPT/,label);
  assert.doesNotMatch(p1.query,/PRIOR_ATTEMPT_RECONCILED/,label);
  assert.equal(a.classifyUatObservation(p2,compatible(p2)).state,'COMMITTED',label);
  assert.equal(compatible(p2).receipts[0].admissionEvidenceSha256.engine,engineShaOf(p2),label);
  assert.notEqual(engineShaOf(p1),engineShaOf(p2),label);
  const swapped=compatible(p2);swapped.receipts[0].admissionEvidenceSha256.engine=engineShaOf(p1);swapped.heads=clone(swapped.receipts);
  assert.equal(a.classifyUatObservation(p2,swapped).state,'CONFLICT',label);
  // the SQL shape itself is unchanged by the variant: after masking literal text and the
  // evidence-bound record-hash comment, statements are byte-identical
  const shape=q=>q.replace(/^-- UAT record sha256: [a-f0-9]{64}$/m,'-- UAT record sha256: MASKED').replace(/'[^']*'/g,"'S'");
  assert.equal(shape(p1.query),shape(p2.query),label);
  const expected={expectedSourceSha256:p2.sourceSha256,expectedPayloadSha256:p2.payloadSha256};
  delete require.cache[modulePath];const fresh=api();
  assert.equal(fresh.restoreUatObservationPlan(clone(p2.record),expected).kind,'HISTORICAL_READ_ONLY');
  assert.throws(()=>fresh.restoreUatObservationPlan(clone(p2.record),{...expected,expectedPayloadSha256:p1.payloadSha256}),label);
 }
});
