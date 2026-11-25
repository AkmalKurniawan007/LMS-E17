-- LOCAL DUMMY ONLY. Normalized mock evidence, never authenticated provider proof.
CREATE OR REPLACE FUNCTION test.observation(invoice uuid,st text DEFAULT 'settlement',tx text DEFAULT 'DUMMY_REAL_TX') RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('contract_version',2,'invoice_id',v.id,'order_id',v.order_id,'scope_hash',v.scope_hash,'gateway_account_id',v.gateway_account_id,'config_identity',p.config_identity,'merchant_order_id',v.merchant_order_id,'merchant_code',v.merchant_code,'environment','sandbox','amount',v.amount,'currency','IDR','transaction_id',tx,'transaction_status',st,'fraud_status',NULL,'payment_type','bank_transfer','observed_at',clock_timestamp(),'response_digest',repeat('a',64)) FROM public.payment_invoices v JOIN public.checkout_pricing_v2 p ON p.order_id=v.order_id WHERE v.id=invoice
$$;
-- Owner builds fixtures; ordinary service can only receive normalized JSON, not read private tables.
DO $$ DECLARE r text; uid uuid; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
 EXECUTE format('SET LOCAL ROLE %I',r);
 PERFORM test.denied('SELECT public.settle_midtrans_invoice_v2(gen_random_uuid(),gen_random_uuid())','ordinary role cannot settle');
 PERFORM test.denied('SELECT public.record_midtrans_invoice_result_v2(gen_random_uuid(),''{}'')','ordinary role cannot store instructions');
 PERFORM test.denied('SELECT public.record_midtrans_status_observation_v2(gen_random_uuid(),''{}'')','ordinary role cannot record status');
 EXECUTE 'RESET ROLE'; END LOOP;
 FOREACH uid IN ARRAY ARRAY['10000000-0000-0000-0000-000000000002'::uuid,'10000000-0000-0000-0000-000000000003'::uuid] LOOP
 PERFORM set_config('request.jwt.claim.sub',uid::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM test.denied('SELECT public.get_midtrans_checkout_v2((SELECT id FROM public.checkout_orders LIMIT 1))','other/mentor read denied');
 EXECUTE 'RESET ROLE'; END LOOP;
 END $$;
SELECT id AS bundle_invoice FROM public.payment_invoices WHERE merchant_order_id='DUMMY-MERCHANT-001' \gset
SELECT test.observation(:'bundle_invoice') AS observation \gset

SET ROLE service_role;
SELECT test.denied('SELECT public.get_midtrans_checkout_v2(gen_random_uuid())','service read has no fresh identity');
RESET ROLE;
SET ROLE service_role;
SELECT test.denied(format('SELECT public.record_midtrans_status_observation_v2(%L::uuid,%L::jsonb)',:'bundle_invoice',(:'observation'::jsonb||jsonb_build_object('amount',1))::text),'trusted-looking status wrong amount');
SELECT test.denied(format('SELECT public.record_midtrans_status_observation_v2(%L::uuid,%L::jsonb)',:'bundle_invoice',(:'observation'::jsonb||jsonb_build_object('paid',true))::text),'callback paid flag rejected');
SELECT public.record_midtrans_status_observation_v2(:'bundle_invoice',:'observation') AS observed \gset
SELECT public.settle_midtrans_invoice_v2(:'bundle_invoice',(:'observed'::jsonb->>'observation_id')::uuid) AS settled \gset
SELECT test.ok(:'settled'::jsonb->>'material_state'='available' AND :'settled'::jsonb->>'class_state'='awaiting_placement','bundle immediate materials not class active');
SELECT public.settle_midtrans_invoice_v2(:'bundle_invoice',(:'observed'::jsonb->>'observation_id')::uuid) AS replay \gset
SELECT test.ok(:'replay'::jsonb=(:'settled'::jsonb||'{"replayed":true}'::jsonb),'immutable settlement replay');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_bundle_materials_v2),'one exact bundle material receipt');
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_settlement_events),'one settlement');
SELECT test.ok((SELECT count(*)=1 FROM public.notification_outbox),'one durable outbox');
SELECT test.ok((SELECT role IS NULL FROM public.users WHERE id='10000000-0000-0000-0000-000000000001'),'service settlement no role promotion');
SELECT test.ok((SELECT count(*)=0 FROM public.enrollments),'service settlement no enrollment');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.video_access WHERE user_id='10000000-0000-0000-0000-000000000001'),'no canonical program-wide video');
-- Modular already prepared intent from Task1 tests; full rollback upon outbox failure.
SELECT id AS modular_order FROM public.checkout_orders WHERE order_kind='modular' LIMIT 1 \gset
SET ROLE service_role;
SELECT public.prepare_midtrans_invoice_v2(:'modular_order','DUMMY-MODULAR-SETTLEMENT','40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour') AS prep \gset
RESET ROLE;
SELECT test.observation((:'prep'::jsonb#>>'{binding,invoice_id}')::uuid,'settlement','DUMMY_MODULAR_TX') AS modular_observation \gset
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'prep'::jsonb#>>'{binding,invoice_id}')::uuid,:'modular_observation') AS modular_observed \gset
RESET ROLE;
SAVEPOINT failpoint;
CREATE FUNCTION test.outbox_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'DUMMY transaction-local outbox failure'; END $$;
CREATE TRIGGER dummy_failure BEFORE INSERT ON public.notification_outbox FOR EACH ROW EXECUTE FUNCTION test.outbox_failure();
SET LOCAL ROLE service_role;
SELECT test.denied(format('SELECT public.settle_midtrans_invoice_v2(%L::uuid,%L::uuid)',:'prep'::jsonb#>>'{binding,invoice_id}',:'modular_observed'::jsonb->>'observation_id'),'outbox failpoint rolls atomic settlement back');
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.module_access_grants WHERE checkout_order_id=:'modular_order'),'rollback no module grants');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_settlement_events WHERE order_id=:'modular_order'),'rollback no event');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_late_payment_events_v2 WHERE invoice_id=(:'prep'::jsonb#>>'{binding,invoice_id}')::uuid),'rollback no receipt');
SELECT test.ok((SELECT NOT payment_recorded AND provider_reference IS NULL AND fulfillment_status='pending' FROM public.payment_invoices WHERE id=(:'prep'::jsonb#>>'{binding,invoice_id}')::uuid),'rollback invoice unchanged');
SELECT test.ok((SELECT status='pending' AND NOT access_granted FROM public.checkout_orders WHERE id=:'modular_order'),'rollback order unchanged');
SELECT test.ok((SELECT count(*)=1 FROM public.notification_outbox),'rollback outbox unchanged');
ROLLBACK TO SAVEPOINT failpoint;
SET ROLE service_role;
SELECT public.settle_midtrans_invoice_v2((:'prep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'modular_observed'::jsonb->>'observation_id')::uuid) AS modular_settled \gset
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 FROM public.module_access_grants WHERE checkout_order_id=:'modular_order'),'modular exact one selected grant');
SELECT test.ok((SELECT count(*)=2 FROM public.notification_outbox),'one durable outbox per payment');
-- Fresh admin explicit mapped placement, schedule failures leave all writes absent.
INSERT INTO public.programs(id,name) VALUES('60000000-0000-0000-0000-000000000001','DUMMY LMS');
UPDATE public.marketing_programs SET lms_program_id='60000000-0000-0000-0000-000000000001' WHERE id='20000000-0000-0000-0000-000000000001';
INSERT INTO public.batches(id,program_id,name,start_date,end_date,status,timezone) VALUES('70000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','DUMMY explicit',current_date-1,current_date+1,'akan_datang','WIB');
SET ROLE service_role;
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',:'settled'::jsonb->>'order_id','70000000-0000-0000-0000-000000000001',:'settled'::jsonb->>'scope_hash'),'service cannot place');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',:'settled'::jsonb->>'order_id','70000000-0000-0000-0000-000000000001',:'settled'::jsonb->>'scope_hash'),'buyer cannot place');
RESET ROLE;
DO $$ DECLARE state text; oid uuid; scope text; BEGIN
 SELECT m.order_id,o.scope_hash INTO oid,scope FROM public.checkout_bundle_materials_v2 m JOIN public.checkout_orders o ON o.id=m.order_id LIMIT 1;
 FOREACH state IN ARRAY ARRAY['selesai','cancelled','berlangsung','unknown'] LOOP
 UPDATE public.batches SET status=state WHERE id='70000000-0000-0000-0000-000000000001';
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',oid,'70000000-0000-0000-0000-000000000001',scope),'closed/unknown status');
 EXECUTE 'RESET ROLE';
 END LOOP;
END $$;
UPDATE public.batches SET status='akan_datang',timezone='bad-zone' WHERE id='70000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',:'settled'::jsonb->>'order_id','70000000-0000-0000-0000-000000000001',:'settled'::jsonb->>'scope_hash'),'invalid zone no writes');
RESET ROLE;
SELECT test.ok((SELECT count(*)=0 FROM public.checkout_bundle_placements_v2) AND (SELECT count(*)=0 FROM public.enrollments),'failed placement evidence/enrollment unchanged');
SELECT test.ok((SELECT role IS NULL FROM public.users WHERE id='10000000-0000-0000-0000-000000000001'),'failed placement role unchanged');
DO $$ DECLARE fixture record; oid uuid; scope text; BEGIN
 SELECT m.order_id,o.scope_hash INTO oid,scope FROM public.checkout_bundle_materials_v2 m JOIN public.checkout_orders o ON o.id=m.order_id LIMIT 1;
 FOR fixture IN SELECT * FROM (VALUES
 (NULL::date,current_date+1,'WIB'),('infinity'::date,NULL::date,'WIB'),(current_date+2,current_date+1,'WIB'),(current_date-3,current_date-1,'WIB'),(current_date,NULL::date,NULL::text),(current_date,NULL::date,'UTC')) f(start_date,end_date,timezone) LOOP
 UPDATE public.batches SET start_date=fixture.start_date,end_date=fixture.end_date,timezone=fixture.timezone WHERE id='70000000-0000-0000-0000-000000000001';
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',oid,'70000000-0000-0000-0000-000000000001',scope),'invalid schedule/timezone');
 EXECUTE 'RESET ROLE';
 END LOOP;
 PERFORM test.ok(NOT EXISTS(SELECT 1 FROM public.enrollments) AND NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2),'invalid schedule matrix no writes');
 END $$;
SAVEPOINT wrong_mapping;
UPDATE public.marketing_programs SET lms_program_id=NULL WHERE id='20000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',:'settled'::jsonb->>'order_id','70000000-0000-0000-0000-000000000001',:'settled'::jsonb->>'scope_hash'),'missing mapping no default batch fallback');
RESET ROLE;
ROLLBACK TO SAVEPOINT wrong_mapping;
SAVEPOINT wrong_program;
INSERT INTO public.programs(id,name) VALUES('60000000-0000-0000-0000-000000000009','DUMMY wrong program');
UPDATE public.batches SET program_id='60000000-0000-0000-0000-000000000009' WHERE id='70000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',:'settled'::jsonb->>'order_id','70000000-0000-0000-0000-000000000001',:'settled'::jsonb->>'scope_hash'),'wrong mapped program no writes');
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2) AND NOT EXISTS(SELECT 1 FROM public.enrollments),'mapping failures no writes');
ROLLBACK TO SAVEPOINT wrong_program;
SAVEPOINT independent_higher;
INSERT INTO public.enrollments(user_id,batch_id,status,tier,enrollment_source) VALUES('10000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','aktif','complete','manual_admin');
SELECT row_to_json(en)::jsonb AS higher_original FROM public.enrollments en WHERE batch_id='70000000-0000-0000-0000-000000000001' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',:'settled'::jsonb->>'order_id','70000000-0000-0000-0000-000000000001',:'settled'::jsonb->>'scope_hash'),'independent higher tier never downgraded');
RESET ROLE;
SELECT test.ok((SELECT row_to_json(en)::jsonb=:'higher_original'::jsonb FROM public.enrollments en WHERE batch_id='70000000-0000-0000-0000-000000000001') AND NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2),'independent enrollment preserved exact no placement');
ROLLBACK TO SAVEPOINT independent_higher;
-- Distinct future/upcoming and ongoing/zone aliases, each successful placement rolled back locally.
DO $$ DECLARE zone text; state text; oid uuid; scope text; result jsonb; BEGIN
 SELECT m.order_id,o.scope_hash INTO oid,scope FROM public.checkout_bundle_materials_v2 m JOIN public.checkout_orders o ON o.id=m.order_id LIMIT 1;
 FOREACH zone IN ARRAY ARRAY['WIB','WITA','WIT','Asia/Jakarta','Asia/Makassar','Asia/Jayapura'] LOOP
 FOREACH state IN ARRAY ARRAY['akan_datang','berjalan'] LOOP
 BEGIN
 UPDATE public.batches SET timezone=zone,status=state,start_date=CASE WHEN state='akan_datang' THEN current_date+10 ELSE current_date-1 END,end_date=NULL WHERE id='70000000-0000-0000-0000-000000000001';
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true); EXECUTE 'SET LOCAL ROLE authenticated';
 result:=public.admin_place_checkout_bundle_v2(oid,'70000000-0000-0000-0000-000000000001',scope); EXECUTE 'RESET ROLE';
 PERFORM test.ok(result->>'class_state'='active','valid future/ongoing timezone '||zone||' '||state);
 RAISE EXCEPTION SQLSTATE 'ZX001' USING MESSAGE='rollback successful zone fixture';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
 END LOOP; END LOOP;
 END $$;
-- Transaction-local enrollment failpoint after placement insertion; exception subtransaction rolls every tentative write back.
SAVEPOINT placement_failpoint;
UPDATE public.batches SET start_date=current_date,end_date=NULL,timezone='WIB' WHERE id='70000000-0000-0000-0000-000000000001';
CREATE FUNCTION test.fail_enrollment() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 WHERE enrollment_id=NEW.id) THEN RAISE EXCEPTION 'failpoint missing tentative placement'; END IF;
 RAISE EXCEPTION 'DUMMY enrollment failpoint after placement'; END $$;
CREATE TRIGGER dummy_enrollment_fail AFTER INSERT OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION test.fail_enrollment();
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
DO $$ DECLARE oid uuid; scope text; BEGIN
 SELECT (receipt->>'order_id')::uuid,receipt->>'scope_hash' INTO oid,scope FROM public.checkout_late_payment_events_v2 WHERE receipt->>'class_state'='awaiting_placement' LIMIT 1;
 EXECUTE 'SET LOCAL ROLE authenticated';
 BEGIN PERFORM public.admin_place_checkout_bundle_v2(oid,'70000000-0000-0000-0000-000000000001',scope); RAISE EXCEPTION 'unexpected placement success';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'DUMMY enrollment failpoint after placement' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 END $$;
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2) AND NOT EXISTS(SELECT 1 FROM public.enrollments) AND (SELECT role IS NULL FROM public.users WHERE id='10000000-0000-0000-0000-000000000001'),'placement failure rolls back evidence/enrollment/role');
SELECT test.ok((SELECT receipt=:'settled'::jsonb FROM public.checkout_late_payment_events_v2 WHERE invoice_id=:'bundle_invoice'),'placement failure original payment unchanged');
ROLLBACK TO SAVEPOINT placement_failpoint;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='dummy_enrollment_fail'),'temporary failing trigger restored');
UPDATE public.batches SET start_date=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date-1,end_date=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date,timezone='WIB' WHERE id='70000000-0000-0000-0000-000000000001';
SET ROLE authenticated;
SELECT public.admin_place_checkout_bundle_v2((:'settled'::jsonb->>'order_id')::uuid,'70000000-0000-0000-0000-000000000001',:'settled'::jsonb->>'scope_hash') AS placement \gset
SELECT test.ok(:'placement'::jsonb->>'class_state'='active','stale upcoming status past-start valid placement');
SELECT test.ok((public.get_midtrans_checkout_v2((:'settled'::jsonb->>'order_id')::uuid)->>'class_state')='active','current receipt composes placement');
SELECT test.denied($q$UPDATE public.enrollments SET tier='complete' WHERE batch_id='70000000-0000-0000-0000-000000000001'$q$,'direct admin cannot reuse authorization for new tier');
RESET ROLE;
SELECT test.ok((SELECT role='siswa' FROM public.users WHERE id='10000000-0000-0000-0000-000000000001'),'successful placement promotes NULL only');
SELECT test.ok((SELECT tier='expert' AND enrollment_source='web_checkout' FROM public.enrollments WHERE batch_id='70000000-0000-0000-0000-000000000001'),'exact expert no bootcamp default');
SELECT test.ok((SELECT fulfillment_status='fulfilled' AND grants_complete FROM public.checkout_settlement_events WHERE id=(:'settled'::jsonb->>'settlement_event_id')::uuid),'initial settlement not rewritten');
-- I2 financial evidence changes current projection, never immutable grants/history or independent bundle.
DO $$ DECLARE kind text; vi uuid; oid uuid; req jsonb; receipt_before jsonb; grants_before jsonb; event_before jsonb; outbox_before jsonb; invoice_before jsonb; bundle_before jsonb; projected jsonb; bundle_oid uuid; BEGIN
 SELECT v.id,v.order_id INTO vi,oid FROM public.payment_invoices v WHERE v.order_kind='modular' AND v.payment_recorded LIMIT 1;
 FOREACH kind IN ARRAY ARRAY['refund','partial_refund','challenge','deny'] LOOP
 BEGIN
 SELECT to_jsonb(r) INTO receipt_before FROM public.checkout_late_payment_events_v2 r WHERE invoice_id=vi;
 SELECT jsonb_agg(to_jsonb(g)) INTO grants_before FROM public.module_access_grants g WHERE checkout_order_id=oid;
 SELECT to_jsonb(e) INTO event_before FROM public.checkout_settlement_events e WHERE invoice_id=vi;
 SELECT to_jsonb(n) INTO outbox_before FROM public.notification_outbox n WHERE invoice_id=vi;
 SELECT to_jsonb(v) INTO invoice_before FROM public.payment_invoices v WHERE id=vi;
 SELECT order_id INTO bundle_oid FROM public.checkout_bundle_materials_v2 LIMIT 1;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true); EXECUTE 'SET LOCAL ROLE authenticated';
 bundle_before:=public.get_midtrans_checkout_v2(bundle_oid);
 EXECUTE 'RESET ROLE';
 req:=test.observation(vi,CASE WHEN kind IN ('refund','partial_refund') THEN kind ELSE 'settlement' END)||jsonb_build_object('fraud_status',CASE WHEN kind IN ('challenge','deny') THEN kind ELSE NULL END);
 EXECUTE 'SET LOCAL ROLE service_role'; PERFORM public.record_midtrans_status_observation_v2(vi,req); EXECUTE 'RESET ROLE';
 PERFORM test.ok((SELECT to_jsonb(r)=receipt_before FROM public.checkout_late_payment_events_v2 r WHERE invoice_id=vi) AND (SELECT jsonb_agg(to_jsonb(g))=grants_before FROM public.module_access_grants g WHERE checkout_order_id=oid) AND (SELECT to_jsonb(e)=event_before FROM public.checkout_settlement_events e WHERE invoice_id=vi) AND (SELECT to_jsonb(n)=outbox_before FROM public.notification_outbox n WHERE invoice_id=vi) AND (SELECT to_jsonb(v)=invoice_before AND payment_recorded FROM public.payment_invoices v WHERE id=vi),'I2 money/receipt/grants/event/outbox immutable '||kind);
 EXECUTE 'SET LOCAL ROLE authenticated'; projected:=public.get_midtrans_checkout_v2(oid);
 PERFORM test.ok(projected->>'payment_state'='needs_review' AND projected->>'class_state'='not_applicable','I2 payment review no class '||kind);
 EXECUTE 'RESET ROLE';
 EXECUTE 'SET LOCAL ROLE authenticated'; PERFORM test.ok(public.get_midtrans_checkout_v2(bundle_oid)=bundle_before,'I2 unrelated bundle unchanged '||kind); EXECUTE 'RESET ROLE';
 PERFORM test.ok(projected->>'material_state'='needs_review','I2 modular financial material review '||kind);
 RAISE EXCEPTION SQLSTATE 'ZX002' USING MESSAGE='rollback financial fixture';
 EXCEPTION WHEN SQLSTATE 'ZX002' THEN NULL; END;
 END LOOP;
 END $$;
SAVEPOINT current_module;
UPDATE public.module_access_grants SET is_active=false WHERE checkout_order_id=:'modular_order';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok(public.get_midtrans_checkout_v2(:'modular_order'::uuid)->>'material_state'='unavailable','C2 inactive exact module grant unavailable');
RESET ROLE;
ROLLBACK TO SAVEPOINT current_module;
SAVEPOINT module_expiry;
UPDATE public.module_access_grants SET expires_at=clock_timestamp()-interval '1 second' WHERE checkout_order_id=:'modular_order';
SET ROLE authenticated;
SELECT test.ok(public.get_midtrans_checkout_v2(:'modular_order'::uuid)->>'material_state'='unavailable','C2 expired exact module unavailable');
RESET ROLE;
ROLLBACK TO SAVEPOINT module_expiry;
SAVEPOINT current_expiry;
INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) SELECT id,'expired','DUMMY C2 current expiry' FROM public.checkout_package_evidence_v2 WHERE order_id=(:'settled'::jsonb->>'order_id')::uuid;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok(public.get_midtrans_checkout_v2((:'settled'::jsonb->>'order_id')::uuid)->>'material_state'='unavailable','C2 current expired bundle unavailable despite immutable paid receipt');
RESET ROLE;
SELECT test.ok((SELECT receipt=:'settled'::jsonb FROM public.checkout_late_payment_events_v2 WHERE invoice_id=:'bundle_invoice'),'C2 original settlement receipt unchanged');
ROLLBACK TO SAVEPOINT current_expiry;
SET ROLE service_role;
SELECT test.ok(public.record_midtrans_status_observation_v2(:'bundle_invoice',:'observation'::jsonb||jsonb_build_object('payment_type',''))->>'outcome'='needs_review','C3 empty method never paid candidate');
RESET ROLE;
SAVEPOINT current_revoked;
INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) SELECT id,'revoked','DUMMY C2 revoked' FROM public.checkout_package_evidence_v2 WHERE order_id=(:'settled'::jsonb->>'order_id')::uuid;
SET ROLE authenticated;
SELECT test.ok(public.get_midtrans_checkout_v2((:'settled'::jsonb->>'order_id')::uuid)->>'material_state'='needs_review','C2 revoked chain fails closed in review');
RESET ROLE;
ROLLBACK TO SAVEPOINT current_revoked;
-- Strict classification matrix; review observations rolled back to avoid poisoning unrelated fixture.
SAVEPOINT status_matrix;
DO $$ DECLARE req jsonb; vi uuid; method text; state text; fraud text; actual text; expected text; before_count bigint; BEGIN
 SELECT id INTO vi FROM public.payment_invoices WHERE merchant_order_id='DUMMY-TASK2-BUNDLE';
 IF vi IS NULL THEN SELECT invoice_id INTO vi FROM public.checkout_late_payment_events_v2 WHERE receipt->>'class_state'='awaiting_placement' LIMIT 1; END IF;
 FOREACH method IN ARRAY ARRAY['','unknown','card','credit_card','bank_transfer','echannel','gopay','shopeepay','qris','cstore'] LOOP
 FOREACH state IN ARRAY ARRAY['capture','settlement'] LOOP
 FOREACH fraud IN ARRAY ARRAY[NULL::text,'accept','challenge','deny'] LOOP
 req:=test.observation(vi)||jsonb_build_object('payment_type',method,'transaction_status',state,'fraud_status',fraud);
 expected:=CASE WHEN (method='credit_card' AND fraud='accept') OR (method IN ('bank_transfer','echannel','gopay','shopeepay','qris','cstore') AND state='settlement' AND (fraud IS NULL OR fraud='accept')) THEN 'paid_candidate' ELSE 'needs_review' END;
 EXECUTE 'SET LOCAL ROLE service_role'; actual:=public.record_midtrans_status_observation_v2(vi,req)->>'outcome'; EXECUTE 'RESET ROLE';
 PERFORM test.ok(actual=expected,format('strict matrix %s %s %s',method,state,coalesce(fraud,'NULL')));
 END LOOP; END LOOP; END LOOP;
 -- Bound/type denial checks demand exact SQL cause AND unchanged observation count.
 FOR req,expected IN SELECT test.observation(vi)||x.patch,x.cause FROM (VALUES
 ('{"amount":1}'::jsonb,'Provider identity/amount mismatch'),('{"currency":"USD"}'::jsonb,'Provider identity/amount mismatch'),('{"environment":"production"}'::jsonb,'Provider identity/amount mismatch'),('{"merchant_code":"WRONG"}'::jsonb,'Provider identity/amount mismatch'),('{"merchant_order_id":"WRONG"}'::jsonb,'Provider identity/amount mismatch'),('{"scope_hash":"WRONG"}'::jsonb,'Provider evidence binding mismatch: scope_hash'),('{"config_identity":"WRONG"}'::jsonb,'Provider evidence binding mismatch: config_identity'),('{"gateway_account_id":"40000000-0000-0000-0000-000000000002"}'::jsonb,'Provider evidence binding mismatch: gateway_account_id'),('{"paid":true}'::jsonb,'Strict required fields, no additional fields'),('{"fraud_status":123}'::jsonb,'Invalid normalized status'),('{"response_digest":123}'::jsonb,'Invalid normalized status'),('{"observed_at":123}'::jsonb,'Invalid normalized status'),('{"transaction_id":123}'::jsonb,'Invalid normalized status'),('{"payment_type":123}'::jsonb,'Invalid normalized status')) x(patch,cause) LOOP
 SELECT count(*) INTO before_count FROM public.checkout_midtrans_observations_v2;
 EXECUTE 'SET LOCAL ROLE service_role';
 BEGIN PERFORM public.record_midtrans_status_observation_v2(vi,req); RAISE EXCEPTION 'unexpected invalid status acceptance'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>expected THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 PERFORM test.ok((SELECT count(*)=before_count FROM public.checkout_midtrans_observations_v2),'exact denied status no write');
 END LOOP;
 END $$;
ROLLBACK TO SAVEPOINT status_matrix;
-- Source expiry after dispatch records late money but cannot consume credit.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL,'task2-expired-source-key','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL)->>'quote_hash') AS upgrade \gset
RESET ROLE;
SET ROLE service_role;
SELECT public.prepare_midtrans_invoice_v2((:'upgrade'::jsonb->>'order_id')::uuid,'DUMMY-TASK2-UPGRADE','40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour') AS uprep \gset
RESET ROLE;
SELECT test.observation((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,'settlement','DUMMY_UPGRADE_TX') AS uobs \gset
SAVEPOINT source_expiry;
INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) SELECT id,'expired','DUMMY expiry after dispatch' FROM public.checkout_package_evidence_v2 WHERE order_id=(:'settled'::jsonb->>'order_id')::uuid;
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,:'uobs') AS urecorded \gset
SELECT public.settle_midtrans_invoice_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'urecorded'::jsonb->>'observation_id')::uuid) AS review \gset
SELECT test.ok((:'review'::jsonb->>'payment_recorded')::boolean AND :'review'::jsonb->>'material_state'='needs_review','expired source records money without benefits');
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2),'expired source never consumed');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_bundle_materials_v2 WHERE order_id=(:'upgrade'::jsonb->>'order_id')::uuid),'expired source no new materials');
ROLLBACK TO SAVEPOINT source_expiry;
-- Whole-token closure cannot be asserted via generic flag/404; valid mock proof releases only exact reservation.
SAVEPOINT closed_source;
SELECT jsonb_build_object('contract_version',2,'invoice_id',:'uprep'::jsonb#>'{binding,invoice_id}','order_id',:'uprep'::jsonb#>'{binding,order_id}','scope_hash',:'uprep'::jsonb#>'{binding,scope_hash}','gateway_account_id',:'uprep'::jsonb#>'{binding,gateway_account_id}','config_identity',:'uprep'::jsonb#>'{binding,config_identity}','outcome','instructions','snap_token','DUMMY_TOKEN_001','redirect_url','https://app.sandbox.midtrans.com/snap/v2/vtweb/DUMMY_TOKEN_001','diagnostic_code',NULL) AS instructions \gset
SET ROLE service_role;
SELECT public.record_midtrans_invoice_result_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,:'instructions');
SELECT test.ok(public.record_midtrans_whole_snap_closure_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,gen_random_uuid(),'{"whole_session_closed":true}'::jsonb)->>'outcome'='requires_review','bare whole-session flag never releases');
RESET ROLE;
SELECT to_jsonb(clock_timestamp())#>>'{}' AS closed_at \gset
-- LOCAL fixture: separate actual native clocks beyond JavaScript millisecond precision.
-- Keep strict chronology witness without fabricating provider timestamps.
SELECT pg_sleep(0.01);
SELECT test.observation((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,'cancel','DUMMY_CANCEL_TX') AS cobs \gset
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,:'cobs') AS crecorded \gset
RESET ROLE;
SELECT (:'instructions'::jsonb-ARRAY['outcome','snap_token','redirect_url','diagnostic_code'])||jsonb_build_object('observation_id',:'crecorded'::jsonb->'observation_id','merchant_order_id',:'uprep'::jsonb#>'{binding,merchant_order_id}','closure_kind','authenticated_snap_token_cancel_success','token_fingerprint',encode(extensions.digest('DUMMY_TOKEN_001','sha256'),'hex'),'closed_at',:'closed_at','cancelled_at',:'closed_at','cancel_response_digest',repeat('b',64),'response_digest',:'cobs'::jsonb->'response_digest','core_observed_at',:'cobs'::jsonb->'observed_at') AS proof \gset
SET ROLE service_role;
SELECT test.ok(public.record_midtrans_whole_snap_closure_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'crecorded'::jsonb->>'observation_id')::uuid,:'proof'::jsonb||jsonb_build_object('token_fingerprint',repeat('0',64)))->>'outcome'='requires_review','client token substitution cannot release');
SELECT test.ok(public.record_midtrans_whole_snap_closure_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'crecorded'::jsonb->>'observation_id')::uuid,:'proof'::jsonb||jsonb_build_object('closed_at',(:'proof'::jsonb->>'core_observed_at')::timestamptz+interval '1 microsecond'))->>'outcome'='requires_review','reversed Core-before-closure chronology cannot release');
SELECT test.ok(public.record_midtrans_whole_snap_closure_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'crecorded'::jsonb->>'observation_id')::uuid,'{"closure_kind":"core_cancel"}'::jsonb)->>'outcome'='requires_review','Core cancellation alone is not whole payable Snap proof');
SELECT public.record_midtrans_whole_snap_closure_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'crecorded'::jsonb->>'observation_id')::uuid,:'proof') AS closure \gset
SELECT test.ok((:'closure'::jsonb->>'reservation_released')::boolean,'mock independently bound successful token cancel plus current no-payment releases exact source');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok(public.get_midtrans_checkout_v2((:'upgrade'::jsonb->>'order_id')::uuid)->>'payment_state'='closed','closed read truthful');
RESET ROLE;
SELECT test.observation((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,'settlement','DUMMY_LATE_TX') AS lateobs \gset
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,:'lateobs') AS laterecorded \gset
SELECT public.settle_midtrans_invoice_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'laterecorded'::jsonb->>'observation_id')::uuid) AS latepaid \gset
SELECT test.ok((:'latepaid'::jsonb->>'payment_recorded')::boolean AND :'latepaid'::jsonb->>'material_state'='needs_review','late money after release retained without rights');
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2),'late paid never resurrects released credit');
SELECT test.ok((SELECT status='cancelled' FROM public.checkout_orders WHERE id=(:'upgrade'::jsonb->>'order_id')::uuid),'late evidence never bypasses terminal order guard');
ROLLBACK TO SAVEPOINT closed_source;
-- Financial invalidation after dispatch must likewise withhold new rights.
SAVEPOINT invalid_source;
INSERT INTO public.checkout_package_invalidations_v2(evidence_id,reason,audit_reference) SELECT id,'refund','DUMMY refund after dispatch' FROM public.checkout_package_evidence_v2 WHERE order_id=(:'settled'::jsonb->>'order_id')::uuid;
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,:'uobs') AS urecorded \gset
SELECT public.settle_midtrans_invoice_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'urecorded'::jsonb->>'observation_id')::uuid) AS review \gset
SELECT test.ok(:'review'::jsonb->>'material_state'='needs_review','financial invalidation no benefits');
RESET ROLE;
ROLLBACK TO SAVEPOINT invalid_source;
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,:'uobs') AS urecorded \gset
SELECT public.settle_midtrans_invoice_v2((:'uprep'::jsonb#>>'{binding,invoice_id}')::uuid,(:'urecorded'::jsonb->>'observation_id')::uuid) AS paid_upgrade \gset
SELECT test.ok(:'paid_upgrade'::jsonb->>'material_state'='available','valid exact reserved source consumed successfully');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_credit_consumption_v2),'credit consumed exactly once');
-- Canonical expert placement remains upgrade eligible; complete reuses exact enrollment and original provenance.
SELECT id AS original_enrollment,created_at AS original_created,checkout_order_id AS original_order,enrollment_source AS original_source FROM public.enrollments WHERE batch_id='70000000-0000-0000-0000-000000000001' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT public.admin_place_checkout_bundle_v2((:'paid_upgrade'::jsonb->>'order_id')::uuid,'70000000-0000-0000-0000-000000000001',:'paid_upgrade'::jsonb->>'scope_hash') AS complete_placement \gset
RESET ROLE;
SELECT test.ok((SELECT id=:'original_enrollment'::uuid AND tier='expert' AND checkout_order_id=:'original_order'::uuid AND enrollment_source=:'original_source' AND created_at=:'original_created'::timestamptz FROM public.enrollments WHERE batch_id='70000000-0000-0000-0000-000000000001'),'compatible expert to complete preserves physical basis/provenance/created/id');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok(public.get_checkout_enrollment_authority_v2(:'original_enrollment'::uuid)->>'effective_tier'='complete','current funded complete survives superseded original expert');
RESET ROLE;
SELECT test.ok((SELECT count(*)=2 FROM public.checkout_bundle_placements_v2 WHERE enrollment_id=:'original_enrollment'::uuid),'upgrade additive two immutable links no duplicate enrollment');
SELECT test.ok((public.midtrans_chain_v2((SELECT id FROM public.checkout_package_evidence_v2 WHERE order_id=(:'paid_upgrade'::jsonb->>'order_id')::uuid),'10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001')->>'credit_amount')::bigint=500000,'settlement mints exact carried package basis');
SAVEPOINT authority_expiry;
INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,expires_at,audit_reference) SELECT id,'expired',clock_timestamp()-interval '1 second','DUMMY current authority expiry' FROM public.checkout_package_evidence_v2 WHERE order_id=(:'paid_upgrade'::jsonb->>'order_id')::uuid;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok(public.get_checkout_enrollment_authority_v2(:'original_enrollment'::uuid)->'effective_tier'='null'::jsonb,'expired complete cannot resurrect superseded canonical expert as independent');
RESET ROLE;
ROLLBACK TO SAVEPOINT authority_expiry;
SAVEPOINT authority_ancestor;
INSERT INTO public.checkout_package_invalidations_v2(evidence_id,reason,audit_reference) SELECT id,'refund','DUMMY authority refunded ancestor' FROM public.checkout_package_evidence_v2 WHERE order_id=(:'settled'::jsonb->>'order_id')::uuid;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok(public.get_checkout_enrollment_authority_v2(:'original_enrollment'::uuid)->'effective_tier'='null'::jsonb,'ancestor invalidation withholds both canonical links with no free physical fallback');
RESET ROLE;
SELECT test.ok((SELECT receipt=:'settled'::jsonb FROM public.checkout_late_payment_events_v2 WHERE invoice_id=:'bundle_invoice'),'authority reads preserve immutable historical settlement');
ROLLBACK TO SAVEPOINT authority_ancestor;
