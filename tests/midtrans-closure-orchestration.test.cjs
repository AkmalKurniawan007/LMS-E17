'use strict';
// Task 2B: closure orchestration, opt-in reconciliation, owned buyer cancellation. Fakes only; no network/DB.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness,id,load}=require('./midtrans-task4-fixtures.cjs');
const MIN=60000;
const token='snap_token_123',instructions={snap_token:token,redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/'+token};
const closeOk=(a,extra={})=>({data:{contract_version:3,closure_id:id(50),invoice_id:a.p_invoice_id,closure_kind:a.p_kind,reservation_released:true,outcome:'closed',reason:null,replayed:false,...extra},error:null});
/** Harness with matured invoice, unpaid observation and a fake close RPC (records exact args). */
function setup({status='expire',expiredAgo=20*MIN,close,options={},observed}={}){
 const h=harness(options),calls=[];
 h.f.binding.expires_at=new Date(Date.now()-expiredAgo).toISOString();
 Object.assign(h.f.read,{invoice_id:id(7),instructions,can_continue:true,can_reconcile:true});
 Object.assign(h.f.observation,{transaction_status:status,observed_at:observed??new Date().toISOString()});
 if(status==='not_found')Object.assign(h.f.observation,{transaction_id:null,payment_type:null,fraud_status:null});
 const rpc=h.service.rpc;
 h.service.rpc=async(name,args)=>{
  if(name!=='close_midtrans_invoice_v3')return rpc(name,args);
  h.events.push(name);calls.push(JSON.parse(JSON.stringify(args)));
  const r=close?await close(args,h.f):closeOk(args);
  if(r&&r.data&&r.data.outcome==='closed'&&!r.applyNothing)Object.assign(h.f.read,{payment_state:'closed',instructions:null,can_continue:false,can_reconcile:false});
  return JSON.parse(JSON.stringify(r));
 };
 return {h,calls};
}
const closure=()=>load('src/lib/payments/midtrans-closure.server.ts');
function evidence(h,overrides={}){
 const b=JSON.parse(JSON.stringify(h.f.binding)),o={...JSON.parse(JSON.stringify(h.f.observation)),...overrides};
 return {b,o,ack:{contract_version:2,observation_id:id(10),invoice_id:id(7),outcome:'unpaid',replayed:false}};
}

// ---------- pure mapping / gating ----------
test('mature mappings: cancel/expire/not_found map to exact kinds',()=>{
 for(const [status,kind] of [['cancel','provider_cancelled'],['expire','provider_expired'],['not_found','expired_never_started']]){
  const {h}=setup({status});const {b,o,ack}=evidence(h);assert.equal(closure().midtransClosureKind(b,o,ack),kind);
 }
});
test('never a kind from deny, pending, settlement, refund, fraud, unknown',()=>{
 for(const [status,extra] of [['deny',{}],['pending',{}],['settlement',{}],['capture',{payment_type:'credit_card',fraud_status:'accept'}],['refund',{}],['partial_refund',{}],['unknown',{}],['cancel',{fraud_status:'challenge'}],['expire',{fraud_status:'deny'}]]){
  const {h}=setup({status:'expire'});const {b,o,ack}=evidence(h,{transaction_status:status,...extra});
  let k;try{k=closure().midtransClosureKind(b,o,ack);}catch{k='threw';}
  assert.ok(k===null||k==='threw',status+' '+JSON.stringify(extra)+' -> '+k);
 }
});
test('early excluded: observation before expiry+15m (14m) refused; 15m boundary accepted; stale observation refused',()=>{
 const {h}=setup({status:'cancel',expiredAgo:14*MIN});const {b,o,ack}=evidence(h);assert.equal(closure().midtransClosureKind(b,o,ack),null);
 const exp=Date.parse(b.expires_at);const at=new Date(exp+15*MIN).toISOString();
 assert.equal(closure().midtransClosureKind(b,{...o,observed_at:at},ack,exp+15*MIN),'provider_cancelled');
 assert.equal(closure().midtransClosureKind(b,{...o,observed_at:new Date(exp+15*MIN-1).toISOString()},ack,exp+15*MIN),null);
 // Pre-grace evidence cannot become eligible because time passed (freshness bound).
 assert.equal(closure().midtransClosureKind(b,{...o,observed_at:at},ack,exp+60*MIN),null);
});
test('ACK must be exact durable unpaid receipt for the bound invoice; malformed/unbound evidence throws',()=>{
 const {h}=setup({status:'expire'});const {b,o,ack}=evidence(h),c=closure();
 assert.equal(c.midtransClosureKind(b,o,{...ack,outcome:'needs_review'}),null);
 for(const bad of [{...ack,invoice_id:id(99)},{...ack,extra:1},{...ack,observation_id:'x'},null])assert.throws(()=>c.midtransClosureKind(b,o,bad));
 for(const bad of [{...o,invoice_id:id(99)},{...o,merchant_order_id:'other'},{...o,amount:1},{...o,environment:'production'}])assert.throws(()=>c.midtransClosureKind(b,bad,ack));
 assert.equal(c.midtransClosureKind(b,{...o,merchant_code:null},ack),null);
 assert.throws(()=>c.midtransClosureKind({...b,extra:1},o,ack));
});

// ---------- strict receipt ----------
test('strict v3 receipt: exact fields/types/binding; not_eligible never closure',()=>{
 const c=closure(),e={invoice_id:id(7),closure_kind:'provider_expired'};
 const good={contract_version:3,closure_id:id(50),invoice_id:id(7),closure_kind:'provider_expired',reservation_released:true,outcome:'closed',reason:null,replayed:false};
 assert.deepEqual(c.parseMidtransClosureV3(good,e),{outcome:'closed',kind:'provider_expired',replayed:false,reservationReleased:true});
 for(const reason of ['paid_or_review','not_latest','status_mismatch','too_early','fraud','already_closed_other'])
  assert.equal(c.parseMidtransClosureV3({...good,closure_id:null,reservation_released:false,outcome:'not_eligible',reason},e).outcome,'not_eligible');
 const bads=[{...good,contract_version:2},{...good,invoice_id:id(99)},{...good,closure_kind:'provider_cancelled'},{...good,closure_id:null},{...good,reason:'fraud'},{...good,replayed:'false'},{...good,reservation_released:1},{...good,outcome:'requires_review'},{...good,extra:true},(()=>{const x={...good};delete x.reason;return x;})(),{...good,closure_id:null,outcome:'not_eligible',reason:'other',reservation_released:false},{...good,outcome:'not_eligible',reason:'fraud',reservation_released:false},{...good,closure_id:null,outcome:'not_eligible',reason:'fraud',reservation_released:true},[],null,'closed'];
 for(const bad of bads)assert.throws(()=>c.parseMidtransClosureV3(bad,e),JSON.stringify(bad));
});
test('tryClose: exact RPC args from ACK/observation; error/malformed/not_eligible never closed; no raw logs',async()=>{
 const {h}=setup({status:'cancel'});const {b,o,ack}=evidence(h),c=closure(),seen=[];
 const svc=resp=>({rpc:(n,a)=>{seen.push([n,a]);if(resp instanceof Error)throw resp;return Promise.resolve(resp);}});
 const logs=[],warn=console.warn;console.warn=(...a)=>logs.push(a.join(' '));
 try{
  const r=await c.tryCloseMidtransInvoice(svc(closeOk({p_invoice_id:id(7),p_kind:'provider_cancelled'})),b,o,ack);
  assert.equal(r.outcome,'closed');assert.deepEqual(seen[0],['close_midtrans_invoice_v3',{p_invoice_id:id(7),p_observation_id:id(10),p_kind:'provider_cancelled'}]);
  for(const resp of [new Error('private secret SB-Mid-server-test'),{data:null,error:{message:'private'}},{data:{contract_version:3}},{data:{...closeOk({p_invoice_id:id(7),p_kind:'provider_cancelled'}).data},error:{message:'x'}},{error:null},null])
   assert.equal((await c.tryCloseMidtransInvoice(svc(resp),b,o,ack)).outcome,'error');
  const ne=await c.tryCloseMidtransInvoice(svc({data:{contract_version:3,closure_id:null,invoice_id:id(7),closure_kind:'provider_cancelled',reservation_released:false,outcome:'not_eligible',reason:'not_latest',replayed:false},error:null}),b,o,ack);
  assert.deepEqual(ne,{outcome:'not_eligible',kind:'provider_cancelled',reason:'not_latest'});
  // Early or pending: no RPC at all.
  seen.length=0;assert.equal((await c.tryCloseMidtransInvoice(svc(null),b,{...o,transaction_status:'pending'},ack)).outcome,'skipped');assert.equal(seen.length,0);
  const ac=new AbortController();ac.abort();assert.equal((await c.tryCloseMidtransInvoice(svc(null),b,o,ack,{signal:ac.signal})).outcome,'skipped');assert.equal(seen.length,0);
  assert.equal((await c.tryCloseMidtransInvoice(svc(null),b,o,{...ack,invoice_id:id(99)})).outcome,'error');assert.equal(seen.length,0);
 }finally{console.warn=warn;}
 for(const l of logs){assert.match(l,/^MIDTRANS_CLOSURE (rpc_unavailable|malformed_response|invalid_evidence)$/);assert.ok(!l.includes('private')&&!l.includes('SB-Mid'));}
});
test('signal forwarded to close RPC via abortSignal when available',async()=>{
 const {h}=setup({status:'expire'});const {b,o,ack}=evidence(h);const ac=new AbortController();let got;
 const svc={rpc:(n,a)=>({abortSignal(s){got=s;return Promise.resolve(closeOk(a));}})};
 assert.equal((await closure().tryCloseMidtransInvoice(svc,b,o,ack,{signal:ac.signal})).outcome,'closed');assert.equal(got,ac.signal);
});

// ---------- reconciliation opt-in ----------
test('RPC only after durable unpaid ACK; observation failure never closes',async()=>{
 const {h,calls}=setup({status:'expire',options:{}});Object.assign(h.f.read,{instructions:null,can_continue:false});
 const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,true);
 assert.ok(h.events.indexOf('record_midtrans_status_observation_v2')<h.events.indexOf('close_midtrans_invoice_v3'));
 assert.deepEqual(calls,[{p_invoice_id:id(7),p_observation_id:id(10),p_kind:'provider_expired'}]);assert.equal(r.payment.paymentState,'closed');
 const f=setup({status:'expire',options:{handlers:{record_midtrans_status_observation_v2:()=>({data:null,error:{message:'private'}})}}});
 assert.equal((await f.h.app().reconcileMidtransPayment(id(3),f.h.deps)).success,false);assert.equal(f.calls.length,0);
});
test('admin reconciliation opts in; closure error does not fail reconciliation',async()=>{
 const {h,calls}=setup({status:'cancel',options:{role:'admin'},close:()=>({data:null,error:{message:'boom'}})});
 const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(calls.length,1);assert.equal(r.payment.paymentState,'awaiting_payment');
});
test('paid flow unchanged: settlement, no closure RPC',async()=>{
 const {h,calls}=setup({status:'settlement'});Object.assign(h.f.observation,{transaction_id:'transaction',payment_type:'bank_transfer'});
 const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.outcome,'recorded');assert.equal(calls.length,0);assert.ok(h.events.includes('settle_midtrans_invoice_v2'));
});
test('webhook regression: notification path does not opt in to closure',async()=>{
 const {h,calls}=setup({status:'expire'});
 const crypto=require('node:crypto');const p={order_id:h.f.binding.merchant_order_id,status_code:'202',gross_amount:'200000.00',transaction_status:'expire'};
 p.signature_key=crypto.createHash('sha512').update(p.order_id+p.status_code+p.gross_amount+h.f.config.signatureSecretKey).digest('hex');
 const r=await h.app().processMidtransNotification(p,h.deps);assert.equal(r.status,200);assert.equal(calls.length,0);assert.ok(h.events.includes('record_midtrans_status_observation_v2'));
 // Default reconcile without options never closes.
 const res=await h.fulfillment().reconcileMidtransInvoice(h.service,h.f.config,h.f.binding,h.deps.inquire);assert.equal(res.closure,undefined);assert.equal(calls.length,0);
});
test('reconcile opt-in early (14m) does not call RPC',async()=>{
 const {h,calls}=setup({status:'cancel',expiredAgo:14*MIN});const r=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.equal(r.success,true);assert.equal(calls.length,0);
});

// ---------- buyer cancellation ----------
test('awaiting: auth/owner before service; Core cancel then token cancel (stored token) then inquiry; cancelled only from closed projection',async()=>{
 const seen=[];const {h,calls}=setup({status:'cancel',options:{cancelCore:(c,b)=>{seen.push(['core',b.merchant_order_id]);return true;},cancelToken:(c,t)=>{seen.push(['token',t]);return true;}}});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);
 assert.equal(r.success,true);assert.equal(r.cancelled,true);assert.equal(r.outcome,'cancelled');assert.equal(r.payment.paymentState,'closed');assert.equal(r.payment.instructions,null);
 const e=h.events;assert.ok(e.indexOf('auth')<e.indexOf('service')&&e.indexOf('complete:checkout_orders')<e.indexOf('service'));
 assert.ok(e.indexOf('CORE_CANCEL')<e.indexOf('TOKEN_CANCEL')&&e.indexOf('TOKEN_CANCEL')<e.indexOf('GET')&&e.indexOf('GET')<e.indexOf('close_midtrans_invoice_v3'));
 assert.deepEqual(seen,[['core','mt2_'+id(3)],['token',token]]);assert.equal(calls.length,1);
 assert.ok(!e.includes('cancel_midtrans_checkout_v2'));assert.equal(e.filter(x=>x==='CORE_CANCEL').length,1);assert.equal(e.filter(x=>x==='TOKEN_CANCEL').length,1);
});
test('cancel false/throw still inquires once; no retry; no closure claim',async()=>{
 for(const fail of ['false','throw']){
  const fn=()=>{if(fail==='throw')throw Error('private');return false;};
  const {h}=setup({status:'pending',options:{cancelCore:fn,cancelToken:fn}});
  const r=await h.app().cancelMidtransCheckout(id(3),h.deps);
  assert.equal(r.success,true);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');
  assert.equal(h.events.filter(x=>x==='GET').length,1);assert.equal(h.events.filter(x=>x==='CORE_CANCEL').length,1);assert.equal(h.events.filter(x=>x==='TOKEN_CANCEL').length,1);
 }
});
test('ACK with pending inquiry or pre-grace cancel -> cancel_pending, never cancelled',async()=>{
 for(const [status,ago] of [['pending',20*MIN],['cancel',14*MIN],['cancel',-30*MIN]]){
  const {h,calls}=setup({status,expiredAgo:ago,options:{cancelCore:()=>true}});
  const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.cancelled,false);assert.equal(r.outcome,'cancel_pending');assert.equal(calls.length,0);assert.equal(r.payment.paymentState,'awaiting_payment');
 }
});
test('missing/malformed stored token: no token cancel; buyer-supplied token impossible',async()=>{
 const {h}=setup({status:'pending'});Object.assign(h.f.read,{instructions:null,can_continue:false});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.outcome,'requires_review');assert.ok(!h.events.includes('TOKEN_CANCEL'));assert.ok(h.events.includes('CORE_CANCEL'));
 const m=setup({status:'pending'});m.h.f.read.instructions={snap_token:'bad token',redirect_url:'https://evil.invalid'};
 assert.equal((await m.h.app().cancelMidtransCheckout(id(3),m.h.deps)).success,false);assert.ok(!m.h.events.includes('TOKEN_CANCEL'));assert.ok(!m.h.events.includes('CORE_CANCEL'));
 const x=setup({status:'pending'});assert.equal((await x.h.app().cancelMidtransCheckout({orderId:id(3),token:'evil'},x.h.deps)).success,false);assert.ok(!x.h.events.includes('service'));
});
test('received/needs_review/closed: no provider cancellation; reconciliation retained',async()=>{
 for(const state of ['received','needs_review','closed']){
  const {h}=setup({status:'pending'});Object.assign(h.f.read,{payment_state:state,instructions:null,can_continue:false,material_state:state==='received'?'available':state==='needs_review'?'needs_review':'unavailable',class_state:state==='needs_review'?'needs_review':'awaiting_placement',review_reason:state==='needs_review'?'source_unavailable':null});
  const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.success,true);
  assert.ok(!h.events.includes('CORE_CANCEL')&&!h.events.includes('TOKEN_CANCEL'),state);assert.ok(h.events.includes('GET'),state);
  if(state!=='closed'){assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');}
 }
});
test('already closed with fresh unpaid inquiry is cancelled from projection (replay not used)',async()=>{
 const {h,calls}=setup({status:'cancel',close:a=>closeOk(a,{replayed:true})});Object.assign(h.f.read,{payment_state:'closed',instructions:null,can_continue:false});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.cancelled,true);assert.equal(calls.length,1);assert.ok(!h.events.includes('CORE_CANCEL'));
});
test('closure RPC claims closed (replay) but projection still awaiting -> not cancelled',async()=>{
 const {h}=setup({status:'cancel',options:{cancelCore:()=>true},close:a=>({...closeOk(a,{replayed:true}),applyNothing:true})});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.cancelled,false);assert.notEqual(r.outcome,'cancelled');assert.equal(r.payment.paymentState,'awaiting_payment');
});
test('late paid wins even concurrent with identical closure replay',async()=>{
 for(const late of ['received','needs_review']){
  const {h}=setup({status:'cancel',options:{cancelCore:()=>true,cancelToken:()=>true},close:(a,f)=>{Object.assign(f.read,{payment_state:late,instructions:null,can_continue:false,material_state:late==='received'?'available':'needs_review',class_state:late==='received'?'awaiting_placement':'needs_review',review_reason:late==='received'?null:'whole_session_closure_unproven'});return {...closeOk(a,{replayed:true}),applyNothing:true};}});
  const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');assert.equal(r.payment.paymentState,late);
 }
});
test('paid settlement inquiry during cancel: settlement read model shown, not cancelled',async()=>{
 const {h}=setup({status:'settlement',options:{cancelCore:()=>true}});Object.assign(h.f.observation,{transaction_id:'transaction',payment_type:'bank_transfer'});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');assert.equal(r.payment.paymentState,'received');assert.ok(h.events.includes('settle_midtrans_invoice_v2'));
});
test('inquiry failure or contradiction -> honest requires_review; projection invoice change -> failure',async()=>{
 const {h}=setup({status:'cancel',options:{cancelCore:()=>true}});h.deps.inquire=async()=>{h.events.push('GET');throw Error('private');};
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.success,true);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');assert.ok(!JSON.stringify(r).includes('private'));
 const c=setup({status:'cancel',close:a=>closeOk(a)});Object.assign(c.h.f.read,{payment_state:'closed',instructions:null,can_continue:false});c.h.deps.inquire=async()=>{throw Error('x');};
 assert.equal((await c.h.app().cancelMidtransCheckout(id(3),c.h.deps)).cancelled,false);
 const s=setup({status:'cancel',close:(a,f)=>{f.read.scope_hash='d'.repeat(64);return closeOk(a);}});
 assert.equal((await s.h.app().cancelMidtransCheckout(id(3),s.h.deps)).success,false);
});
test('non-owner never reaches service or provider cancel',async()=>{
 const {h}=setup({status:'cancel',options:{otherOwner:true,cancelCore:()=>true}});
 assert.equal((await h.app().cancelMidtransCheckout(id(3),h.deps)).success,false);assert.ok(!h.events.includes('service')&&!h.events.includes('CORE_CANCEL'));
});
test('before-invoice atomic cancellation unchanged',async()=>{
 const h=harness();const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.cancelled,true);assert.equal(r.outcome,'cancelled');assert.ok(!h.events.includes('CORE_CANCEL'));assert.ok(!h.events.includes('service'));
});
// ---------- fix1: cancel_pending only for consistent outstanding evidence ----------
const notEligible=reason=>a=>({data:{contract_version:3,closure_id:null,invoice_id:a.p_invoice_id,closure_kind:a.p_kind,reservation_released:false,outcome:'not_eligible',reason,replayed:false},error:null});
const acked={cancelCore:()=>true,cancelToken:()=>true};
for(const reason of ['not_latest','status_mismatch','paid_or_review','fraud','already_closed_other'])test('fix1 acknowledged cancel + not_eligible/'+reason+' -> requires_review',async()=>{
 const {h,calls}=setup({status:'cancel',options:acked,close:notEligible(reason)});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);
 assert.equal(calls.length,1);assert.equal(r.success,true);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');assert.equal(r.payment.paymentState,'awaiting_payment');
});
for(const [label,close] of [['rpc error',()=>({data:null,error:{message:'private'}})],['malformed',a=>({data:{contract_version:3,outcome:'closed'},error:null,applyNothing:true})],['wrong kind',a=>({...closeOk({...a,p_kind:'provider_expired'}),applyNothing:true})],['claimed closed but awaiting',a=>({...closeOk(a),applyNothing:true})],['claimed replay but awaiting',a=>({...closeOk(a,{replayed:true}),applyNothing:true})]])test('fix1 acknowledged cancel + close '+label+' -> requires_review',async()=>{
 const {h,calls}=setup({status:'cancel',options:acked,close});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);
 assert.equal(calls.length,1);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');assert.ok(!JSON.stringify(r).includes('private'));
});
test('fix1 acknowledged cancel + deny inquiry -> requires_review, no close RPC',async()=>{
 const {h,calls}=setup({status:'deny',options:acked});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(calls.length,0);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');
});
test('fix1 contradictory not_found carrying transaction id -> requires_review',async()=>{
 const {h,calls}=setup({status:'not_found',options:acked});h.f.observation.transaction_id='tx-1';
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(calls.length,0);assert.equal(r.success,true);assert.equal(r.cancelled,false);assert.equal(r.outcome,'requires_review');
});
test('fix1 acknowledged cancel + not_eligible/too_early -> cancel_pending',async()=>{
 const {h,calls}=setup({status:'expire',options:acked,close:notEligible('too_early')});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(calls.length,1);assert.equal(r.cancelled,false);assert.equal(r.outcome,'cancel_pending');
});
for(const [status,ago] of [['pending',20*MIN],['cancel',14*MIN],['expire',-30*MIN],['not_found',14*MIN]])test('fix1 acknowledged cancel + skipped '+status+' -> cancel_pending',async()=>{
 const {h,calls}=setup({status,expiredAgo:ago,options:acked});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(calls.length,0);assert.equal(r.cancelled,false);assert.equal(r.outcome,'cancel_pending');
});
test('fix1 no cancel ACK + skipped pending -> requires_review; reconcile result shape unchanged by default',async()=>{
 const {h}=setup({status:'pending'});const r=await h.app().cancelMidtransCheckout(id(3),h.deps);assert.equal(r.outcome,'requires_review');
 const res=await h.fulfillment().reconcileMidtransInvoice(h.service,h.f.config,h.f.binding,h.deps.inquire);assert.deepEqual(Object.keys(res).sort(),['outcome','paymentRecorded']);
 const p=await h.app().reconcileMidtransPayment(id(3),h.deps);assert.deepEqual(Object.keys(p).sort(),['outcome','payment','success']);
});
test('UI-facing outcome closed set and DTO keeps no secrets',async()=>{
 const {h}=setup({status:'cancel',options:{cancelCore:()=>true,cancelToken:()=>true}});
 const r=await h.app().cancelMidtransCheckout(id(3),h.deps);
 assert.deepEqual(Object.keys(r).sort(),['cancelled','outcome','payment','success']);assert.ok(['cancelled','cancel_pending','requires_review'].includes(r.outcome));
 const s=JSON.stringify(r);for(const secret of [h.f.config.serverKey,h.f.config.signatureSecretKey,'mt2_'])assert.ok(!s.includes(secret));
});
