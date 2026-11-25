'use strict';
const {spawn}=require('node:child_process');
module.exports=async function({id,db,env,sql,record,settlement=false}) {
 if(!/^e17_midtrans_checkout_[a-z0-9_]+$/.test(db))throw Error('invalid owned concurrency target');
 function session(input){const c=spawn('podman',['exec','-i',id,'psql','-X','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-At'],{env});let out='';c.stdout.on('data',d=>out+=d);c.stderr.on('data',d=>out+=d);const done=new Promise((resolve,reject)=>{c.on('error',reject);c.on('close',code=>resolve({code,out}));});c.stdin.write(input+'\n');return {c,done};}
 async function barrier(label,left,right,beforeRelease=async()=>{}){
 const holder=session(`SET application_name='task1_${label}_holder'; SET statement_timeout='20s'; BEGIN;${left}\n`);
 let ready=false;
 for(let n=0;n<100;n++){if(sql(`SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name='task1_${label}_holder' AND state='idle in transaction';`).trim()==='1'){ready=true;break;}await new Promise(r=>setTimeout(r,50));}
 if(!ready){holder.c.stdin.end('ROLLBACK;\n');throw Error('holder barrier timeout '+label);}
 const waiter=session(`SET application_name='task1_${label}_waiter'; SET statement_timeout='20s';${right}\n`);waiter.c.stdin.end();
 let blocked=false;
 for(let n=0;n<100;n++){const proof=sql(`SELECT json_agg(json_build_object('waiter',w.pid,'holder',h.pid,'wait_event_type',w.wait_event_type,'wait_event',w.wait_event)) FROM pg_stat_activity w JOIN pg_stat_activity h ON h.pid=ANY(pg_blocking_pids(w.pid)) WHERE w.datname=current_database() AND w.application_name='task1_${label}_waiter' AND h.application_name='task1_${label}_holder';`).trim();if(proof!==''){record('FORCED CONTENTION '+label,proof);blocked=true;break;}await new Promise(r=>setTimeout(r,50));}
 try { await beforeRelease(); } catch(e) { holder.c.stdin.end('ROLLBACK;\n'); await Promise.all([holder.done,waiter.done]); throw e; }
 holder.c.stdin.end('COMMIT;\n');const result=await Promise.all([holder.done,waiter.done]);record(label,JSON.stringify(result));if(!blocked)throw Error('waiter not proven blocked '+label);return result;
 }
 sql(`INSERT INTO public.users(id,email,full_name) VALUES('10000000-0000-0000-0000-000000000006','dummy-race@invalid.test','DUMMY race');`);
 const auth=`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000006',false);`;
 const call=key=>`SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL,'${key}','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)->>'quote_hash');`;
 const results=await barrier('duplicate',auth+call('dummy-race-key-000001'),auth+call('dummy-race-key-000002'));
 if(results.some(r=>r.code!==0)||sql("SELECT count(*) FROM public.checkout_orders WHERE user_id='10000000-0000-0000-0000-000000000006';").trim()!=='1')throw Error('duplicate intent failed');
 const oid=sql("SELECT id FROM public.checkout_orders WHERE user_id='10000000-0000-0000-0000-000000000006';").trim(),expiry=sql("SELECT (clock_timestamp()+interval '1 hour')::text;").trim();
 const prep=`SET ROLE service_role; SELECT public.prepare_midtrans_invoice_v2('${oid}','DUMMY-RACE-001','40000000-0000-0000-0000-000000000001','${expiry}');`;
 const attempts=await barrier('prepare',prep,prep);
 const created=attempts.flatMap(r=>[...r.out.matchAll(/"created_now": (true|false)/g)].map(m=>m[1])).sort();
 if(attempts.some(r=>r.code!==0)||created.join(',')!=='false,true')throw Error('dispatch authority not exactly once');
 if(settlement){
 const inv=sql(`SELECT id FROM public.payment_invoices WHERE order_id='${oid}';`).trim();
 const request=sql(`SELECT test.observation('${inv}','settlement','DUMMY_RACE_PAID_TX');`).trim();
 const observed=JSON.parse(sql(`SET ROLE service_role; SELECT public.record_midtrans_status_observation_v2('${inv}','${request.replaceAll("'","''")}'::jsonb);`).trim().split('\n').at(-1));
 const settle=`SET ROLE service_role; SELECT public.settle_midtrans_invoice_v2('${inv}','${observed.observation_id}');`;
 const paid=await barrier('settlement',settle,settle);
 if(paid.some(r=>r.code!==0)||paid.flatMap(r=>[...r.out.matchAll(/"replayed": (true|false)/g)].map(m=>m[1])).sort().join(',')!=='false,true')throw Error('settlement replay race failed');
 if(sql(`SELECT count(*) FROM public.checkout_settlement_events WHERE order_id='${oid}';`).trim()!=='1'||sql(`SELECT count(*) FROM public.notification_outbox WHERE order_id='${oid}';`).trim()!=='1')throw Error('settlement duplicated durable event/outbox');
 sql(`INSERT INTO public.programs(id,name) VALUES('60000000-0000-0000-0000-000000000006','DUMMY RACE LMS'); UPDATE public.marketing_programs SET lms_program_id='60000000-0000-0000-0000-000000000006' WHERE id='20000000-0000-0000-0000-000000000001'; INSERT INTO public.batches(id,program_id,name,start_date,end_date,status,timezone) VALUES('70000000-0000-0000-0000-000000000006','60000000-0000-0000-0000-000000000006','DUMMY RACE BATCH',current_date-2,current_date+5,'berjalan','WITA');`);
 const scope=sql(`SELECT scope_hash FROM public.checkout_orders WHERE id='${oid}';`).trim();
 const place=`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false); SELECT public.admin_place_checkout_bundle_v2('${oid}','70000000-0000-0000-0000-000000000006','${scope}');`;
 const placed=await barrier('placement',place,place);
 if(placed.some(r=>r.code!==0)||placed.flatMap(r=>[...r.out.matchAll(/"replayed": (true|false)/g)].map(m=>m[1])).sort().join(',')!=='false,true')throw Error('placement race failed');
 record('settlement+placement assertions','PASS one immutable money/material/outbox receipt, one explicit mapped exact-tier enrollment under forced blocking');
 const cuser='10000000-0000-0000-0000-000000000007';
 sql(`INSERT INTO public.users(id,email,full_name) VALUES('${cuser}','dummy-cancel-race@invalid.test','DUMMY cancellation race');`);
 const cauth=`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${cuser}',false);`;
 const cint=JSON.parse(sql(`${cauth} SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL,'dummy-cancel-race-key','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)->>'quote_hash');`).trim().split('\n').at(-1));
 const cancel=`${cauth} SELECT public.cancel_midtrans_checkout_v2('${cint.order_id}','${cint.scope_hash}');`;
 const prepare=`SET ROLE service_role; SELECT public.prepare_midtrans_invoice_v2('${cint.order_id}','DUMMY-CANCEL-PREP-RACE','40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour');`;
 const cancelled=await barrier('cancel_prepare',cancel,prepare);
 if(cancelled[0].code!==0||cancelled[1].code===0||!cancelled[1].out.includes('Order not ready for new attempt')||sql(`SELECT count(*) FROM public.payment_invoices WHERE order_id='${cint.order_id}';`).trim()!=='0')throw Error('cancel-before-prepare race did not prevent dispatch');
 // Existing invoice cancellation cannot release while settlement waits behind same buyer lock.
 const cancelledPaid=await barrier('cancel_settle',`${auth} SELECT public.cancel_midtrans_checkout_v2('${oid}','${scope}');`,settle);
 if(cancelledPaid.some(r=>r.code!==0)||!cancelledPaid[0].out.includes('requires_review')||!cancelledPaid[1].out.includes('"replayed": true'))throw Error('cancel-settle money replay race failed');
 record('cancel race assertions','PASS cancellation before preparation blocks invoice; prepared/paid cancellation remains review and never loses immutable settlement');
 } else sql(`SELECT test.seed_paid_node('${oid}',300000,0,NULL);`);
 const upgrade=account=>`${auth} SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL,'dummy-credit-race-${account}','40000000-0000-0000-0000-00000000000${account}',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL)->>'quote_hash');`;
 const reservations=await barrier('credit',upgrade('1'),upgrade('2'));
 if(reservations.filter(r=>r.code===0).length!==1||!reservations.some(r=>r.out.includes('Package source already reserved/consumed')))throw Error('credit race failed');
 if(settlement){
 // Each race gets independent paid root and prepared upgrade; no fixture reset/reuse.
 async function raceFixture(suffix){
 const user='10000000-0000-0000-0000-'+suffix.toString().padStart(12,'0');
 sql(`INSERT INTO public.users(id,email,full_name) VALUES('${user}','dummy-race-${suffix}@invalid.test','DUMMY isolated race');`);
 const au=`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${user}',false);`;
 const intent=(tier,key)=>JSON.parse(sql(`${au} SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','${tier}',NULL,'dummy-isolated-${suffix}-${key}','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','${tier}',NULL)->>'quote_hash');`).trim().split('\n').at(-1));
 const prepare=(o,key)=>{sql(`SET ROLE service_role; SELECT public.prepare_midtrans_invoice_v2('${o.order_id}','DUMMY-ISO-${suffix}-${key}','40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour');`);return sql(`SELECT id FROM public.payment_invoices WHERE order_id='${o.order_id}';`).trim();};
 const observe=(vi,st)=>{const req=sql(`SELECT test.observation('${vi}','${st}','DUMMY_ISO_TX_${suffix}_${st}');`).trim();return {req:JSON.parse(req),...JSON.parse(sql(`SET ROLE service_role; SELECT public.record_midtrans_status_observation_v2('${vi}','${req.replaceAll("'","''")}'::jsonb);`).trim().split('\n').at(-1))};};
 const settle=(vi,ob)=>`SET ROLE service_role; SELECT public.settle_midtrans_invoice_v2('${vi}','${ob.observation_id}');`;
 const root=intent('expert','root'),rooti=prepare(root,'ROOT');sql(settle(rooti,observe(rooti,'settlement')));
 const a=intent('complete','A'),vi=prepare(a,'A');
 function closure(){
 const bind=JSON.parse(sql(`SET ROLE service_role; SELECT public.midtrans_invoice_binding_v2('${vi}');`).trim().split('\n').at(-1));
 const common=Object.fromEntries(['contract_version','invoice_id','order_id','scope_hash','gateway_account_id','config_identity'].map(k=>[k,bind[k]]));
 const token='DUMMY_ISOLATED_TOKEN_'+suffix;
 sql(`SET ROLE service_role; SELECT public.record_midtrans_invoice_result_v2('${vi}','${JSON.stringify({...common,outcome:'instructions',snap_token:token,redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/'+token,diagnostic_code:null})}'::jsonb);`);
 const closed=sql('SELECT clock_timestamp();').trim(),ob=observe(vi,'cancel');
 const proof={...common,observation_id:ob.observation_id,merchant_order_id:bind.merchant_order_id,closure_kind:'authenticated_snap_token_cancel_success',token_fingerprint:require('node:crypto').createHash('sha256').update(token).digest('hex'),closed_at:closed,cancelled_at:closed,cancel_response_digest:'b'.repeat(64),response_digest:ob.req.response_digest,core_observed_at:ob.req.observed_at};
 return `SET ROLE service_role; SELECT public.record_midtrans_whole_snap_closure_v2('${vi}','${ob.observation_id}','${JSON.stringify(proof)}'::jsonb);`;
 }
 return {user,au,intent,prepare,observe,settle,a,vi,closure};
 }
 const placementExpiryFailures=[];
 for(const lock of ['batch','enrollment']){
 const f=await raceFixture(lock==='batch'?60:61);
 const root=sql(`SELECT id FROM public.checkout_orders WHERE user_id='${f.user}' AND tier_type='expert';`).trim();
 const batch='70000000-0000-0000-0000-000000000006';
 if(lock==='enrollment')sql(`INSERT INTO public.enrollments(user_id,batch_id,status,tier,enrollment_source) VALUES('${f.user}','${batch}','aktif','expert','manual_admin');`);
 const snapshot=()=>sql(`SELECT jsonb_build_object('placements',(SELECT coalesce(jsonb_agg(to_jsonb(a)),'[]') FROM public.checkout_bundle_placements_v2 a WHERE user_id='${f.user}'),'enrollments',(SELECT coalesce(jsonb_agg(to_jsonb(e)),'[]') FROM public.enrollments e WHERE user_id='${f.user}'),'user',(SELECT to_jsonb(u) FROM public.users u WHERE id='${f.user}'),'invoices',(SELECT jsonb_agg(to_jsonb(v)) FROM public.payment_invoices v WHERE user_id='${f.user}'),'materials',(SELECT jsonb_agg(to_jsonb(m)) FROM public.checkout_bundle_materials_v2 m WHERE user_id='${f.user}'),'events',(SELECT jsonb_agg(to_jsonb(e)) FROM public.checkout_settlement_events e WHERE user_id='${f.user}'),'receipts',(SELECT jsonb_agg(to_jsonb(r)) FROM public.checkout_late_payment_events_v2 r JOIN public.payment_invoices v ON v.id=r.invoice_id WHERE v.user_id='${f.user}'),'outbox',(SELECT jsonb_agg(to_jsonb(n)) FROM public.notification_outbox n WHERE user_id='${f.user}'));`).trim();
 sql(`INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,expires_at,audit_reference) SELECT id,'active',clock_timestamp()+interval '10 seconds','DUMMY I1 ${lock}' FROM public.checkout_package_evidence_v2 WHERE order_id='${root}';`);
 const before=snapshot(),scope=sql(`SELECT scope_hash FROM public.checkout_orders WHERE id='${root}';`).trim();
 const holder=lock==='batch'?`SELECT id FROM public.batches WHERE id='${batch}' FOR UPDATE;`:`SELECT id FROM public.enrollments WHERE user_id='${f.user}' AND batch_id='${batch}' FOR UPDATE;`;
 const place=`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false); SELECT public.admin_place_checkout_bundle_v2('${root}','${batch}','${scope}');`;
 const r=await barrier('placement_expiry_'+lock,holder,place,async()=>{
 const live=sql(`SELECT state='active' AND expires_at>clock_timestamp() FROM public.checkout_package_lifecycle_v2 WHERE audit_reference='DUMMY I1 ${lock}';`).trim();
 record('I1 '+lock+' blocked while authority live',live);if(live!=='t')throw Error('I1 precondition source not live at proven block '+lock);
 let expired=false;for(let n=0;n<220;n++){if(sql(`SELECT clock_timestamp()>expires_at FROM public.checkout_package_lifecycle_v2 WHERE audit_reference='DUMMY I1 ${lock}';`).trim()==='t'){expired=true;break;}await new Promise(r=>setTimeout(r,50));}
 if(!expired)throw Error('I1 deadline not passed');record('I1 '+lock+' expiry before release','actual clock past deadline');
 });
 const unchanged=before===snapshot();record('I1 '+lock+' exact no-write snapshot',String(unchanged));
 if(r[0].code!==0||r[1].code!==3||!r[1].out.includes('ERROR:  Placement requires current exact material rights')||!unchanged)placementExpiryFailures.push(lock);
 }
 if(placementExpiryFailures.length)throw Error('I1 expired placement wrongly accepted/no-write failed: '+placementExpiryFailures.join(','));
 for(const direction of [0,1]){
 const f=await raceFixture(20+direction),close=f.closure();
 // Close and release A before competing operations, then paid A races new B source reservation.
 sql(close);const paid=f.observe(f.vi,'settlement'),late=f.settle(f.vi,paid);
 const createB=`${f.au} SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL,'dummy-late-competing-credit-B-${direction}','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL)->>'quote_hash');`;
 const r=await barrier('late_credit_'+direction,direction?createB:late,direction?late:createB);
 if(r.some(x=>x.code!==0)||!r[direction?1:0].out.includes('needs_review'))throw Error('late released versus credit race lost money');
 sql(`SELECT test.ok((SELECT payment_recorded AND fulfillment_status='needs_review' FROM public.payment_invoices WHERE id='${f.vi}') AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_credit_reservations_v2 r ON r.id=c.reservation_id WHERE r.order_id='${f.a.order_id}') AND NOT EXISTS(SELECT 1 FROM public.checkout_bundle_materials_v2 WHERE order_id='${f.a.order_id}'),'late A durable review no rights/consumption');`);
 const b=sql(`SELECT id FROM public.checkout_orders WHERE user_id='${f.user}' AND id<>'${f.a.order_id}' AND tier_type='complete';`).trim(),bi=f.prepare({order_id:b},'B');sql(f.settle(bi,f.observe(bi,'settlement')));
 sql(`SELECT test.ok((SELECT count(*)=1 FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_credit_reservations_v2 r ON r.id=c.reservation_id JOIN public.checkout_orders o ON o.id=r.order_id WHERE o.user_id='${f.user}'),'B sole consumed source credit');`);
 }
 for(const direction of [0,1]){
 const f=await raceFixture(30+direction),ob=f.observe(f.vi,'settlement'),first=f.settle(f.vi,ob),cancel=`${f.au} SELECT public.cancel_midtrans_checkout_v2('${f.a.order_id}','${f.a.scope_hash}');`;
 const r=await barrier('cancel_first_'+direction,direction?first:cancel,direction?cancel:first);
 if(r.some(x=>x.code!==0)||!r[direction?1:0].out.includes('requires_review'))throw Error('cancel versus first settlement failed');
 sql(`SELECT test.ok((SELECT payment_recorded AND fulfillment_status='fulfilled' FROM public.payment_invoices WHERE id='${f.vi}') AND (SELECT count(*)=1 FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_credit_reservations_v2 r ON r.id=c.reservation_id WHERE r.order_id='${f.a.order_id}'),'first settlement retains money and consumes once despite owner cancel');`);
 }
 for(const direction of [0,1]){
 const f=await raceFixture(40+direction),close=f.closure();
 const req=sql(`SELECT test.observation('${f.vi}','settlement','DUMMY_CLOSURE_PAID_${direction}');`).trim();
 const pay=`SET ROLE service_role; SELECT public.settle_midtrans_invoice_v2('${f.vi}',(public.record_midtrans_status_observation_v2('${f.vi}','${req.replaceAll("'","''")}'::jsonb)->>'observation_id')::uuid);`;
 const r=await barrier('closure_first_'+direction,direction?pay:close,direction?close:pay);
 if(r.some(x=>x.code!==0)||!r[direction?0:1].out.includes(direction?'available':'needs_review'))throw Error('closure versus first settlement incorrect winner');
 sql(`SELECT test.ok((SELECT payment_recorded FROM public.payment_invoices WHERE id='${f.vi}') AND (SELECT count(*)=1 FROM public.checkout_late_payment_events_v2 WHERE invoice_id='${f.vi}') AND (SELECT count(*)=1 FROM public.notification_outbox WHERE invoice_id='${f.vi}'),'closure first settlement money/outbox exactly once');`);
 }
 const upgradeOrder=sql(`SELECT order_id FROM public.checkout_credit_reservations_v2 r JOIN public.checkout_orders o ON o.id=r.order_id WHERE o.user_id='10000000-0000-0000-0000-000000000006';`).trim();
 sql(`SET ROLE service_role; SELECT public.prepare_midtrans_invoice_v2('${upgradeOrder}','DUMMY-EXPIRY-WAITER','40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour');`);
 const vi=sql(`SELECT id FROM public.payment_invoices WHERE order_id='${upgradeOrder}';`).trim();
 const req=sql(`SELECT test.observation('${vi}','settlement','DUMMY_EXPIRY_TX');`).trim();
 const ob=JSON.parse(sql(`SET ROLE service_role; SELECT public.record_midtrans_status_observation_v2('${vi}','${req.replaceAll("'","''")}'::jsonb);`).trim().split('\n').at(-1));
 sql(`INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,expires_at,audit_reference) SELECT source_evidence_id,'active',clock_timestamp()+interval '4 seconds','DUMMY waiter expiry' FROM public.checkout_credit_reservations_v2 WHERE order_id='${upgradeOrder}';`);
 const r=await barrier('expiry_waiter',`SELECT public.lock_checkout_buyer_v1('10000000-0000-0000-0000-000000000006');`,`SET ROLE service_role; SELECT public.settle_midtrans_invoice_v2('${vi}','${ob.observation_id}');`,async()=>{
 let expired=false; for(let n=0;n<100;n++){if(sql(`SELECT clock_timestamp()>expires_at FROM public.checkout_package_lifecycle_v2 WHERE audit_reference='DUMMY waiter expiry';`).trim()==='t'){expired=true;break;}await new Promise(r=>setTimeout(r,50));}if(!expired)throw Error('expiry deadline not reached');record('expiry boundary','actual clock past source deadline before holder release');});
 if(r.some(x=>x.code!==0)||!r[1].out.includes('needs_review')||sql(`SELECT count(*) FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_credit_reservations_v2 r ON r.id=c.reservation_id WHERE r.order_id='${upgradeOrder}';`).trim()!=='0')throw Error('C4 post-lock expired source incorrectly fulfilled');
 }
 record('concurrency assertions','PASS forced lock contention: one order, one dispatch authority, one credit winner');
};
