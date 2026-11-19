'use strict';
// Pure, private operator material. No executor, environment, clock, filesystem or network.
// Receipt assertions are supplied by Main; this module cannot certify their truth.
const crypto=require('node:crypto');
const PROJECT='qkvjkcakxwiwmevgrgku', MIN=60000;
const drafts=new WeakSet(), authorized=new WeakSet(), historical=new WeakSet();
const FACTS={operator:['DESIGN_APPROVED','EXACT_SCOPE_CONSENT','ONE_ATTEMPT_CAP','RETAINED_REPORT_EFFECTS','CONTAINMENT_ACCEPTED','RECOVERY_OWNER','SHUTDOWN_OBLIGATION'],engine:['SOURCE_REVIEWED','NATIVE_STATE_ACL_CHECKED','FAKE_OPERATOR_REVIEWED','NATIVE_EXECUTOR_PROVEN','NO_PRIOR_OWNERSHIP','NO_PRIOR_ATTEMPT','DOWNSTREAM_REVIEWED','NO_PUBLIC_BROKER','NO_IDENTIFIER_EXPOSURE','NO_PARALLEL_ACTOR'],browser:['BUYER_LOGIN_OBSERVED','PRIVATE_IDENTITY_CHECKED','CANONICAL_QUOTE_CONSENT'],provider:['SANDBOX_PROVENANCE','PRIVATE_BINDING_CHECKED','FIXED_SANDBOX_FLAGS','BASIC_AUTH_SENT_404','CALLBACK_TRANSPORT','FRESH_TLS12','DASHBOARD_SAVED']};
// Addendum v4: the engine fact list admits exactly two variants — the original set, or that same set
// with NO_PRIOR_ATTEMPT replaced by PRIOR_ATTEMPT_RECONCILED. Nothing else may differ.
const FACTS_ALT=Object.freeze({...FACTS,engine:Object.freeze(FACTS.engine.map(f=>f==='NO_PRIOR_ATTEMPT'?'PRIOR_ATTEMPT_RECONCILED':f))});
const LIMITS={operator:['NOT_RELEASE_APPROVAL'],engine:['NOT_WHOLE_APP_GREEN'],browser:['NOT_PURCHASE_OR_CLIENT_PROOF','MANUAL_OBSERVATION_ONLY'],provider:['API_AUTHORIZATION_UNPROVEN','OWNERSHIP_PERMISSIONS_UNPROVEN','LIFECYCLE_UNPROVEN','CLIENT_UNPROVEN','SIGNATURE_UNPROVEN','SNAP_PAYMENT_DURABLE200_UNPROVEN']};
function guard(ok){if(!ok)throw Error('UAT rejected');}
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const ref=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_:-]{7,127}$/.test(x)&&!/(?:pending|dummy|placeholder|pass)/i.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0&&x<=8640000000000000;
function keys(x,want){guard(x&&typeof x==='object'&&!Array.isArray(x));guard(same(Object.keys(x).sort(),[...want].sort()));}
// Only plain JSON data, never accessors, custom prototypes, symbols or hidden fields.
function data(x,depth=0){
 guard(depth<30);
 if(x===null||typeof x==='boolean'||typeof x==='string'){guard(typeof x!=='string'||x.length<=10000);return x;}
 if(typeof x==='number'){guard(Number.isFinite(x));return x;}
 guard(x&&typeof x==='object'&&(Array.isArray(x)||Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null));
 guard(Reflect.ownKeys(x).every(k=>typeof k==='string'));
 guard(Reflect.ownKeys(x).length===Object.keys(x).length+(Array.isArray(x)?1:0));
 if(Array.isArray(x)){guard(x.length<=100);guard(Object.keys(x).length===x.length);}
 const out=Array.isArray(x)?[]:{};
 for(const k of Object.keys(x)){guard(k!=='__proto__'&&k!=='constructor'&&k!=='prototype');const d=Object.getOwnPropertyDescriptor(x,k);guard(d&&Object.hasOwn(d,'value')&&d.enumerable);out[k]=data(d.value,depth+1);}
 return out;
}
function freeze(x){if(x&&typeof x==='object'){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
function scopeCheck(s){
 keys(s,['project','buyerId','programId','accountId','merchantId','configIdentity','orderKind','tier','amount','credit']);
 guard(s.project===PROJECT&&['buyerId','programId','accountId'].every(k=>uuid(s[k])));
 guard(new Set([s.buyerId,s.programId,s.accountId]).size===3);
 guard(typeof s.merchantId==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(s.merchantId));
 guard(/^midtrans-sandbox-v2:[a-f0-9]{64}$/.test(s.configIdentity));
 guard(s.orderKind==='bundle'&&s.tier==='expert'&&s.amount===899000&&s.credit===0);
}
function assertUatTiming(input){
 const x=data(input);guard(x&&['enable','submit','simulator'].includes(x.stage));
 guard(Object.keys(x).every(k=>['stage','nowMs','callbackCutoffMs','invoiceExpiresAtMs'].includes(k)));
 guard(time(x.nowMs)&&time(x.callbackCutoffMs));
 if(x.stage==='simulator')guard(time(x.invoiceExpiresAtMs)&&x.invoiceExpiresAtMs>x.nowMs&&x.callbackCutoffMs-x.invoiceExpiresAtMs>=30*MIN);
 else guard(x.callbackCutoffMs-x.nowMs>=(x.stage==='enable'?105:90)*MIN);
 return true;
}
function accountCheck(a,s,active){
 keys(a,['id','provider','environment','channels','merchantId','isActive']);
 guard(a.id===s.accountId&&a.provider==='midtrans'&&a.environment==='sandbox'&&same(a.channels,['SNAP'])&&a.merchantId===s.merchantId&&a.isActive===active);
}
function headCheck(h,s){
 keys(h,['id','accountId','merchantId','configIdentity','enabled','nativeActor','operatorEvidenceSha256','admissionEvidenceSha256','createdAtMs','expiresAtMs','operatorReceiptId']);
 guard(uuid(h.id)&&h.accountId===s.accountId&&h.merchantId===s.merchantId&&h.configIdentity===s.configIdentity&&typeof h.enabled==='boolean');
 guard(time(h.createdAtMs)&&time(h.expiresAtMs)&&h.expiresAtMs>h.createdAtMs&&sha(h.operatorEvidenceSha256));
 guard(h.operatorReceiptId===null&&h.nativeActor===null||ref(h.operatorReceiptId)&&ref(h.nativeActor));
 keys(h.admissionEvidenceSha256,['engine','browser','provider']);guard(Object.values(h.admissionEvidenceSha256).every(sha));
}
function evidenceCheck(e){
 keys(e,Object.keys(FACTS));
 for(const k of Object.keys(FACTS)){
  const v=e[k];keys(v,['classification','receiptId','facts','limitations']);
  guard(v.classification==='PRE_ACCEPTANCE'&&ref(v.receiptId));
  const wantFacts=k==='engine'?[FACTS.engine,FACTS_ALT.engine]:[FACTS[k]];
  guard(Array.isArray(v.facts)&&wantFacts.some(want=>same([...v.facts].sort(),[...want].sort())));
  guard(Array.isArray(v.limitations)&&same([...v.limitations].sort(),[...LIMITS[k]].sort()));
 }
 guard(new Set(Object.values(e).map(v=>v.receiptId)).size===4);
}
const DRAFT_KEYS=['status','approvalId','operationId','receiptId','scope','sourceSha256','operatorSha256','toolSha256','nativeActor','target','tool','designReceiptId','admissionReceiptId','containmentReceiptId','effectsReceiptId','recoveryReceiptId','originalStateSha256','enableDeadlineMs','callbackCutoffMs','enabledReceiptId'];
function timing(phase,d,nowMs,issuedAtMs){
 guard(time(nowMs)&&nowMs>=issuedAtMs);
 if(phase==='enable'){
  guard(d.enableDeadlineMs>nowMs&&d.enableDeadlineMs-nowMs<=15*MIN);
  assertUatTiming({stage:'enable',nowMs,callbackCutoffMs:d.callbackCutoffMs});
 }
}
function validate(input){
 keys(input,['phase','scope','approvalDraft','observation','evidence','nowMs']);
 const {phase,scope:s,approvalDraft:d,observation:o,evidence:e,nowMs}=input;
 guard(['enable','disable'].includes(phase));scopeCheck(s);keys(d,DRAFT_KEYS);evidenceCheck(e);
 guard(d.status==='DRAFT_NOT_AUTHORIZED'&&same(d.scope,s)&&uuid(d.operationId)&&uuid(d.receiptId)&&d.operationId!==d.receiptId);
 for(const k of ['approvalId','nativeActor','designReceiptId','admissionReceiptId','containmentReceiptId','effectsReceiptId','recoveryReceiptId'])guard(ref(d[k]));
 for(const k of ['sourceSha256','operatorSha256','toolSha256','originalStateSha256'])guard(sha(d[k]));
 guard(d.target===`e17_production_${PROJECT}_migrations`&&d.tool==='execute_sql');
 guard(time(nowMs)&&time(d.enableDeadlineMs)&&time(d.callbackCutoffMs));
 keys(o,['accounts','heads']);
 guard(Array.isArray(o.accounts)&&o.accounts.length===1&&Array.isArray(o.heads));
 guard(phase==='enable'?o.heads.length<=1:o.heads.length===1);
 accountCheck(o.accounts[0],s,phase==='disable');
 const h=o.heads[0];
 if(h!==undefined){
  headCheck(h,s);
  guard(h.createdAtMs<=nowMs&&h.id!==d.receiptId&&h.id!==d.operationId&&h.enabled===(phase==='disable'));
 }
 guard(hash(JSON.stringify(o))===d.originalStateSha256);
 if(phase==='enable')guard(d.enabledReceiptId===null);
 else guard(ref(d.enabledReceiptId)&&h.operatorReceiptId===d.enabledReceiptId&&h.nativeActor===d.nativeActor&&h.expiresAtMs===d.enableDeadlineMs&&h.expiresAtMs-h.createdAtMs<=15*MIN);
 timing(phase,d,nowMs,nowMs);
}
// SQL literals have already been limited to closed alphabets or generated JSON codes.
const lit=s=>"'"+s.replaceAll("'","''")+"'";
const ts=n=>`to_timestamp(${n}::numeric/1000)`;
function accountPredicate(s,active){return `id=${lit(s.accountId)}::uuid AND provider='midtrans' AND environment='sandbox' AND allowed_channels=ARRAY['SNAP']::text[] AND merchant_code=${lit(s.merchantId)} AND is_active=${active}`;}
function headPredicate(h){return `id=${lit(h.id)}::uuid AND gateway_account_id=${lit(h.accountId)}::uuid AND merchant_code=${lit(h.merchantId)} AND environment='sandbox' AND checkout_mode='SNAP' AND config_identity=${lit(h.configIdentity)} AND enabled=${h.enabled} AND (extract(epoch FROM created_at)*1000)::bigint=${h.createdAtMs} AND (extract(epoch FROM approval_expires_at)*1000)::bigint=${h.expiresAtMs} AND encode(extensions.digest(operator_evidence,'sha256'),'hex')=${lit(h.operatorEvidenceSha256)} AND ${['engine','browser','provider'].map(k=>`encode(extensions.digest(${k}_evidence,'sha256'),'hex')=${lit(h.admissionEvidenceSha256[k])}`).join(' AND ')}${h.nativeActor===null?'':` AND operator_evidence::jsonb->>'receiptId'=${lit(h.operatorReceiptId)} AND operator_evidence::jsonb->>'nativeActor'=${lit(h.nativeActor)}`}`;}
function fields(alias,parse){return `jsonb_build_object('id',${alias}.id,'accountId',${alias}.gateway_account_id,'merchantId',${alias}.merchant_code,'configIdentity',${alias}.config_identity,'enabled',${alias}.enabled,'nativeActor',CASE WHEN ${parse} THEN ${alias}.operator_evidence::jsonb->>'nativeActor' ELSE NULL END,'operatorEvidenceSha256',encode(extensions.digest(${alias}.operator_evidence,'sha256'),'hex'),'admissionEvidenceSha256',jsonb_build_object(${['engine','browser','provider'].map(k=>`${lit(k)},encode(extensions.digest(${alias}.${k}_evidence,'sha256'),'hex')`).join(',')}),'createdAtMs',(extract(epoch FROM ${alias}.created_at)*1000)::bigint,'expiresAtMs',(extract(epoch FROM ${alias}.approval_expires_at)*1000)::bigint,'operatorReceiptId',CASE WHEN ${parse} THEN ${alias}.operator_evidence::jsonb->>'receiptId' ELSE NULL END)`;}
function queryFor(r){
 const {phase,scope:s,approvalDraft:d,observation:o,evidence:e}=r,enabled=phase==='enable',h=o.heads[0];
 const newest=`SELECT * FROM public.checkout_midtrans_activation_v2 WHERE gateway_account_id=${lit(s.accountId)}::uuid ORDER BY created_at DESC,id DESC LIMIT 1`;
 const absenceGuard=`IF EXISTS(SELECT 1 FROM public.checkout_midtrans_activation_v2 WHERE gateway_account_id=${lit(s.accountId)}::uuid) THEN RAISE EXCEPTION 'UAT guard'; END IF;`;
 const originalHeadGuard=h===undefined?absenceGuard:`SELECT count(*) INTO n FROM (${newest}) h WHERE ${headPredicate(h)};
 IF n<>1 THEN RAISE EXCEPTION 'UAT guard'; END IF;
 IF clock_timestamp()<=${ts(h.createdAtMs)} THEN RAISE EXCEPTION 'UAT guard'; END IF;`;
 const ev=Object.keys(FACTS).map(k=>lit(JSON.stringify({...e[k],receiptId:k==='operator'?d.receiptId:e[k].receiptId,...(k==='operator'?{nativeActor:d.nativeActor}:{})}))).join(',');
 return `BEGIN;
-- UAT record sha256: ${hash(JSON.stringify(r))}
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='15s';
DO $uat$
DECLARE n integer; recorded timestamptz;
BEGIN
 PERFORM id FROM public.checkout_gateway_accounts WHERE id=${lit(s.accountId)}::uuid FOR UPDATE;
 SELECT count(*) INTO n FROM public.checkout_gateway_accounts WHERE ${accountPredicate(s,!enabled)};
 IF n<>1 THEN RAISE EXCEPTION 'UAT guard'; END IF;
 ${originalHeadGuard}
 IF EXISTS(SELECT 1 FROM public.checkout_midtrans_activation_v2 WHERE id=${lit(d.receiptId)}::uuid) THEN RAISE EXCEPTION 'UAT guard'; END IF;
 ${enabled?`IF NOT (clock_timestamp()<${ts(d.enableDeadlineMs)} AND ${ts(d.enableDeadlineMs)}<=clock_timestamp()+interval '15 minutes' AND ${ts(d.callbackCutoffMs)}>=clock_timestamp()+interval '105 minutes') THEN RAISE EXCEPTION 'UAT guard'; END IF;`:''}
 UPDATE public.checkout_gateway_accounts SET is_active=${enabled} WHERE ${accountPredicate(s,!enabled)};
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'UAT guard'; END IF;
 recorded:=clock_timestamp();
 ${h===undefined?absenceGuard:`IF recorded<=${ts(h.createdAtMs)} THEN RAISE EXCEPTION 'UAT guard'; END IF;`}
 ${enabled?`IF NOT (recorded<${ts(d.enableDeadlineMs)} AND ${ts(d.enableDeadlineMs)}<=recorded+interval '15 minutes' AND ${ts(d.callbackCutoffMs)}>=recorded+interval '105 minutes') THEN RAISE EXCEPTION 'UAT guard'; END IF;`:''}
 INSERT INTO public.checkout_midtrans_activation_v2(id,gateway_account_id,merchant_code,environment,checkout_mode,config_identity,enabled,operator_evidence,engine_evidence,browser_evidence,provider_evidence,created_at,approval_expires_at)
 VALUES(${lit(d.receiptId)}::uuid,${lit(s.accountId)}::uuid,${lit(s.merchantId)},'sandbox','SNAP',${lit(s.configIdentity)},${enabled},${ev},recorded,${enabled?ts(d.enableDeadlineMs):"recorded+interval '1 minute'"});
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'UAT guard'; END IF;
 SELECT count(*) INTO n FROM (${newest}) h WHERE id=${lit(d.receiptId)}::uuid;
 IF n<>1 THEN RAISE EXCEPTION 'UAT guard'; END IF;
END;
$uat$;
${observationSelect(s,d,o.heads[0])}
COMMIT;
`;
}
function observationSelect(s,d,originalHead){
 const newest=`SELECT * FROM public.checkout_midtrans_activation_v2 WHERE gateway_account_id=${lit(s.accountId)}::uuid ORDER BY created_at DESC,id DESC LIMIT 1`;
 return `SELECT jsonb_build_object(
 'accounts',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.id,'provider',a.provider,'environment',a.environment,'channels',a.allowed_channels,'merchantId',a.merchant_code,'isActive',a.is_active)),'[]'::jsonb) FROM public.checkout_gateway_accounts a WHERE id=${lit(s.accountId)}::uuid),
 'heads',(SELECT COALESCE(jsonb_agg(${fields('h',`h.id=${lit(d.receiptId)}::uuid${originalHead===undefined||originalHead.nativeActor===null?'':` OR h.id=${lit(originalHead.id)}::uuid`}`)}),'[]'::jsonb) FROM (${newest}) h),
 'receipts',(SELECT COALESCE(jsonb_agg(${fields('r','true')}),'[]'::jsonb) FROM public.checkout_midtrans_activation_v2 r WHERE id=${lit(d.receiptId)}::uuid)
) AS observation;`;
}
function issue(record,set,kind){
 const payload=queryFor(record),d=record.approvalDraft;
 const observationQuery=`BEGIN READ ONLY;\nSET LOCAL lock_timeout='5s';\nSET LOCAL statement_timeout='15s';\n${observationSelect(record.scope,d,record.observation.heads[0])}\nCOMMIT;\n`;
 const query=kind==='HISTORICAL_READ_ONLY'?observationQuery:payload;
 const p=freeze({kind,phase:record.phase,operationId:d.operationId,receiptId:d.receiptId,scope:record.scope,approvalId:d.approvalId,sourceSha256:d.sourceSha256,payloadSha256:hash(payload),query,observationQuery,record});
 set.add(p);return p;
}
function buildUatPlan(input){const record=data(input);validate(record);return issue(record,drafts,'DRAFT_NOT_AUTHORIZED');}
function authorizeUatPlan(draft,executionApproval,{nowMs}={}){
 guard(drafts.has(draft));const a=data(executionApproval),r=draft.record,d=r.approvalDraft;
 const expected={approvalId:draft.approvalId,executionReceiptId:a?.executionReceiptId,executeApproved:true,phase:draft.phase,operationId:draft.operationId,receiptId:draft.receiptId,scope:draft.scope,sourceSha256:draft.sourceSha256,payloadSha256:draft.payloadSha256,operatorSha256:d.operatorSha256,toolSha256:d.toolSha256,nativeActor:d.nativeActor,target:d.target,tool:d.tool,originalStateSha256:d.originalStateSha256,enableDeadlineMs:d.enableDeadlineMs,callbackCutoffMs:d.callbackCutoffMs};
 keys(a,Object.keys(expected));guard(ref(a.executionReceiptId)&&a.executionReceiptId!==d.approvalId);
 for(const k of Object.keys(expected))guard(same(a[k],expected[k]));
 timing(draft.phase,d,nowMs,r.nowMs);
 const p=freeze({...draft,kind:'AUTHORIZED',executionApproval:a});authorized.add(p);return p;
}
function isAuthorizedUatPlan(value){return authorized.has(value);}
function restoreUatObservationPlan(record,{expectedSourceSha256,expectedPayloadSha256}={}){
 guard(sha(expectedSourceSha256)&&sha(expectedPayloadSha256));const r=data(record);validate(r);
 guard(r.approvalDraft.sourceSha256===expectedSourceSha256&&hash(queryFor(r))===expectedPayloadSha256);
 return issue(r,historical,'HISTORICAL_READ_ONLY');
}
function classifyUatObservation(plan,observation){
 guard(drafts.has(plan)||authorized.has(plan)||historical.has(plan));
 let o;try{o=data(observation);}catch{return {state:'INDETERMINATE'};}
 const state=state=>({state}),r=plan.record,s=plan.scope,enabled=plan.phase==='enable';
 if(!o||!Array.isArray(o.accounts)||!Array.isArray(o.heads)||!Array.isArray(o.receipts))return state('INDETERMINATE');
 if(o.accounts.length>1||o.heads.length>1||o.receipts.length>1)return state('CONFLICT');
 if(o.receipts.length===1){
  try{
   const h=o.receipts[0];headCheck(h,s);
   guard(h.operatorEvidenceSha256===hash(JSON.stringify({...r.evidence.operator,receiptId:plan.receiptId,nativeActor:r.approvalDraft.nativeActor})));
   for(const k of ['engine','browser','provider'])guard(h.admissionEvidenceSha256[k]===hash(JSON.stringify(r.evidence[k])));
   guard(h.nativeActor===r.approvalDraft.nativeActor&&h.id===plan.receiptId&&h.operatorReceiptId===plan.receiptId&&h.enabled===enabled&&h.createdAtMs>=r.nowMs&&(r.observation.heads.length===0||h.createdAtMs>r.observation.heads[0].createdAtMs));
   if(enabled)guard(h.expiresAtMs===r.approvalDraft.enableDeadlineMs);else guard(h.expiresAtMs-h.createdAtMs===MIN);
   if(o.accounts.length===1)accountCheck(o.accounts[0],s,enabled);
   if(o.heads.length===1)guard(same(h,o.heads[0]));
   if(o.accounts.length===0||o.heads.length===0)return state('INDETERMINATE');
   return state('COMMITTED');
  }catch{return state('CONFLICT');}
 }
 if(o.accounts.length===1&&!same(o.accounts[0],r.observation.accounts[0])||o.heads.length===1&&!same(o.heads[0],r.observation.heads[0]))return state('CONFLICT');
 const f=o.finality;
 if(f){
  try{
   keys(f,['kind','receiptId','operationId','payloadSha256','sourceSha256']);
   guard(['VERIFIED_NO_DISPATCH','VERIFIED_ROLLBACK'].includes(f.kind)&&ref(f.receiptId)&&f.operationId===plan.operationId&&f.payloadSha256===plan.payloadSha256&&f.sourceSha256===plan.sourceSha256);
   guard(same(o.accounts,r.observation.accounts)&&same(o.heads,r.observation.heads));return state('NOT_COMMITTED');
  }catch{/* Missing rows, transport errors and unbound claims never prove rollback. */}
 }
 return state('INDETERMINATE');
}
module.exports={buildUatPlan,authorizeUatPlan,isAuthorizedUatPlan,restoreUatObservationPlan,classifyUatObservation,assertUatTiming};
