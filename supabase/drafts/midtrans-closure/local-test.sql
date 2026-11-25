-- LOCAL DUMMY ONLY behavioral tests for close_midtrans_invoice_v3. Runner wraps in BEGIN/ROLLBACK.
-- Fails (RED) before 01_close_midtrans_invoice_v3.sql exists: function public.close_midtrans_invoice_v3 does not exist.
DO $$ BEGIN IF current_database() !~ '^e17_midtrans_closure_[a-z0-9_]+$' THEN RAISE EXCEPTION 'fresh closure local target required'; END IF; END $$;

-- ACL / role gate.
SELECT test.ok(has_function_privilege('service_role','public.close_midtrans_invoice_v3(uuid,uuid,text)','EXECUTE'),'service_role EXECUTE');
SELECT test.ok(NOT has_function_privilege('anon','public.close_midtrans_invoice_v3(uuid,uuid,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.close_midtrans_invoice_v3(uuid,uuid,text)','EXECUTE'),'anon/authenticated no EXECUTE');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid='public.close_midtrans_invoice_v3(uuid,uuid,text)'::regprocedure AND a.grantee=0),'no PUBLIC EXECUTE');
SELECT test.ok((SELECT prosecdef AND proconfig=ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.close_midtrans_invoice_v3(uuid,uuid,text)'::regprocedure),'SECURITY DEFINER + empty search_path');
SET ROLE anon; SELECT test.denied('SELECT public.close_midtrans_invoice_v3(gen_random_uuid(),gen_random_uuid(),''provider_expired'')','anon denied'); RESET ROLE;
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
SELECT test.denied('SELECT public.close_midtrans_invoice_v3(gen_random_uuid(),gen_random_uuid(),''provider_expired'')','authenticated admin denied'); RESET ROLE;
SELECT test.denied('SELECT public.close_midtrans_invoice_v3(gen_random_uuid(),gen_random_uuid(),''provider_expired'')','owner without service_role setting denied');

-- K1 provider_expired: pending then expire (latest). Closes, cancels order+intent, replay, other-kind refused.
-- fix1 policy: successful closures need a mature invoice (DB clock and obs >= expires_at+15m) -> test.cmature.
SELECT test.cfix(1) AS f1 \gset
SELECT test.cmature((:'f1'::jsonb->>'invoice_id')::uuid);
SELECT test.cobs((:'f1'::jsonb->>'invoice_id')::uuid,'pending',clock_timestamp()-interval '2 minutes') AS o1p \gset
SELECT test.cobs((:'f1'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute') AS o1e \gset
SELECT test.cclose((:'f1'::jsonb->>'invoice_id')::uuid,:'o1p','provider_expired') AS r \gset
SELECT test.cnot(:'r'::jsonb,'not_latest','older pending observation');
SELECT test.cclose((:'f1'::jsonb->>'invoice_id')::uuid,:'o1e','provider_cancelled') AS r \gset
SELECT test.cnot(:'r'::jsonb,'status_mismatch','expire obs as provider_cancelled');
SELECT test.cclose((:'f1'::jsonb->>'invoice_id')::uuid,:'o1e','expired_never_started') AS r \gset
SELECT test.cnot(:'r'::jsonb,'status_mismatch','expire obs as expired_never_started');
SELECT test.cuntouched(:'f1'::jsonb,'K1 refusals');
SELECT test.cclose((:'f1'::jsonb->>'invoice_id')::uuid,:'o1e','provider_expired') AS k1 \gset
SELECT test.ok(:'k1'::jsonb->>'outcome'='closed' AND :'k1'::jsonb->'reason'='null'::jsonb AND NOT (:'k1'::jsonb->>'replayed')::boolean AND NOT (:'k1'::jsonb->>'reservation_released')::boolean AND :'k1'::jsonb->>'closure_kind'='provider_expired' AND (:'k1'::jsonb->>'contract_version')::int=3 AND :'k1'::jsonb->>'invoice_id'=:'f1'::jsonb->>'invoice_id','K1 provider_expired closed');
SELECT test.ok((SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(:'k1'::jsonb) k)=ARRAY['closure_id','closure_kind','contract_version','invoice_id','outcome','reason','replayed','reservation_released'],'exact return keys');
SELECT test.ok((SELECT status='cancelled' FROM public.checkout_orders WHERE id=(:'f1'::jsonb->>'order_id')::uuid) AND (SELECT status='cancelled' FROM public.checkout_intents WHERE expected_order_id=(:'f1'::jsonb->>'order_id')::uuid),'K1 order+intent cancelled');
SELECT test.ok((SELECT NOT payment_recorded AND status<>'paid' FROM public.payment_invoices WHERE id=(:'f1'::jsonb->>'invoice_id')::uuid),'K1 invoice not paid');
SELECT test.ok((SELECT c.id::text=:'k1'::jsonb->>'closure_id' AND c.observation_id=:'o1e'::uuid AND (c.request->>'contract_version')::int=3 AND c.request->>'closure_kind'='provider_expired' AND c.request->>'observation_id'=:'o1e' AND c.request->>'transaction_status'='expire' AND c.request ? 'observed_at' AND c.request ? 'invoice_expires_at' AND (c.request->>'invoice_expires_at')::timestamptz=v.expires_at FROM public.checkout_midtrans_closures_v2 c JOIN public.payment_invoices v ON v.id=c.invoice_id WHERE c.invoice_id=(:'f1'::jsonb->>'invoice_id')::uuid),'K1 closure request jsonb contract');
SELECT test.cclose((:'f1'::jsonb->>'invoice_id')::uuid,:'o1e','provider_expired') AS k1r \gset
SELECT test.ok(:'k1r'::jsonb=(:'k1'::jsonb||'{"replayed":true}'::jsonb),'K1 identical replay');
SELECT test.cclose((:'f1'::jsonb->>'invoice_id')::uuid,:'o1e','provider_cancelled') AS r \gset
SELECT test.cnot(:'r'::jsonb,'already_closed_other','K1 different kind after closure');
SELECT test.cobs((:'f1'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()) AS o1e2 \gset
SELECT test.cclose((:'f1'::jsonb->>'invoice_id')::uuid,:'o1e2','provider_expired') AS r \gset
SELECT test.cnot(:'r'::jsonb,'already_closed_other','K1 different observation after closure');
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=(:'f1'::jsonb->>'invoice_id')::uuid),'K1 single immutable closure');

-- K2 provider_cancelled with carried credit reservation: released exactly once with closure_id.
SELECT test.cfix(2,'complete',true) AS f2 \gset
SELECT test.cmature((:'f2'::jsonb->>'invoice_id')::uuid);
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_credit_reservations_v2 WHERE order_id=(:'f2'::jsonb->>'order_id')::uuid),'K2 fixture has credit reservation');
SELECT test.cobs((:'f2'::jsonb->>'invoice_id')::uuid,'cancel',clock_timestamp()) AS o2 \gset
SELECT test.cclose((:'f2'::jsonb->>'invoice_id')::uuid,:'o2','provider_expired') AS r \gset
SELECT test.cnot(:'r'::jsonb,'status_mismatch','cancel obs as provider_expired');
SELECT test.cclose((:'f2'::jsonb->>'invoice_id')::uuid,:'o2','provider_cancelled') AS k2 \gset
SELECT test.ok(:'k2'::jsonb->>'outcome'='closed' AND (:'k2'::jsonb->>'reservation_released')::boolean,'K2 provider_cancelled closed + released');
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_credit_release_v2 l JOIN public.checkout_credit_reservations_v2 r ON r.id=l.reservation_id WHERE r.order_id=(:'f2'::jsonb->>'order_id')::uuid AND l.reason='whole_snap_closed' AND l.closure_id::text=:'k2'::jsonb->>'closure_id'),'K2 release row whole_snap_closed+closure_id');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_credit_reservations_v2 r ON r.id=c.reservation_id WHERE r.order_id=(:'f2'::jsonb->>'order_id')::uuid),'K2 no consumption');
SELECT test.cclose((:'f2'::jsonb->>'invoice_id')::uuid,:'o2','provider_cancelled') AS k2r \gset
SELECT test.ok((:'k2r'::jsonb->>'replayed')::boolean AND (:'k2r'::jsonb->>'reservation_released')::boolean AND :'k2r'::jsonb->>'closure_id'=:'k2'::jsonb->>'closure_id','K2 replay reports release');
-- Released credit is reusable for a new order by same buyer.
SELECT test.cintent((:'f2'::jsonb->>'user_id')::uuid,2002,'complete') AS k2new \gset
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_credit_reservations_v2 WHERE order_id=(:'k2new'::jsonb->>'order_id')::uuid),'K2 released credit reusable by new order');

-- K3 expired_never_started: 404 boundary (14 min refused, exactly 15 and 16 accepted).
SELECT test.cfix(3) AS f3 \gset
SELECT (clock_timestamp()-interval '40 minutes') AS e3 \gset
SELECT test.cexpire((:'f3'::jsonb->>'invoice_id')::uuid,:'e3');
SELECT test.cobs((:'f3'::jsonb->>'invoice_id')::uuid,'not_found',:'e3'::timestamptz+interval '14 minutes') AS o3a \gset
SELECT test.cclose((:'f3'::jsonb->>'invoice_id')::uuid,:'o3a','expired_never_started') AS r \gset
SELECT test.cnot(:'r'::jsonb,'too_early','404 at expiry+14min');
SELECT test.cobs((:'f3'::jsonb->>'invoice_id')::uuid,'not_found',:'e3'::timestamptz+interval '14 minutes 59.999999 seconds') AS o3b \gset
SELECT test.cclose((:'f3'::jsonb->>'invoice_id')::uuid,:'o3b','expired_never_started') AS r \gset
SELECT test.cnot(:'r'::jsonb,'too_early','404 at expiry+14:59.999999');
SELECT test.cclose((:'f3'::jsonb->>'invoice_id')::uuid,:'o3b','provider_expired') AS r \gset
SELECT test.cnot(:'r'::jsonb,'status_mismatch','404 as provider_expired');
SELECT test.cuntouched(:'f3'::jsonb,'K3 too_early');
SELECT test.cobs((:'f3'::jsonb->>'invoice_id')::uuid,'not_found',:'e3'::timestamptz+interval '16 minutes') AS o3c \gset
SELECT test.cclose((:'f3'::jsonb->>'invoice_id')::uuid,:'o3a','expired_never_started') AS r \gset
SELECT test.cnot(:'r'::jsonb,'not_latest','older 404 after newer 404');
SELECT test.cclose((:'f3'::jsonb->>'invoice_id')::uuid,:'o3c','expired_never_started') AS k3 \gset
SELECT test.ok(:'k3'::jsonb->>'outcome'='closed' AND (SELECT status='cancelled' FROM public.checkout_orders WHERE id=(:'f3'::jsonb->>'order_id')::uuid),'K3 404 at expiry+16min closed');
SELECT test.cfix(4) AS f4 \gset
SELECT (clock_timestamp()-interval '40 minutes') AS e4 \gset
SELECT test.cexpire((:'f4'::jsonb->>'invoice_id')::uuid,:'e4');
SELECT test.cobs((:'f4'::jsonb->>'invoice_id')::uuid,'not_found',:'e4'::timestamptz+interval '15 minutes') AS o4 \gset
SELECT test.ok(test.cclose((:'f4'::jsonb->>'invoice_id')::uuid,:'o4','expired_never_started')->>'outcome'='closed','K3 404 at exactly expiry+15min closed');
-- Unexpired invoice: fresh 404 (buyer cancelled before choosing method) is too early.
SELECT test.cfix(5) AS f5 \gset
SELECT test.cobs((:'f5'::jsonb->>'invoice_id')::uuid,'not_found',clock_timestamp()) AS o5 \gset
SELECT test.cnot(test.cclose((:'f5'::jsonb->>'invoice_id')::uuid,:'o5','expired_never_started'),'too_early','fresh 404 before expiry');

-- R not_latest: newer pending observation blocks expire/cancel closure.
SELECT test.cfix(6) AS f6 \gset
SELECT test.cobs((:'f6'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '2 minutes') AS o6e \gset
SELECT test.cobs((:'f6'::jsonb->>'invoice_id')::uuid,'pending',clock_timestamp()-interval '1 minute') AS o6p \gset
SELECT test.cnot(test.cclose((:'f6'::jsonb->>'invoice_id')::uuid,:'o6e','provider_expired'),'not_latest','expire superseded by newer pending');
SELECT test.cnot(test.cclose((:'f6'::jsonb->>'invoice_id')::uuid,:'o6p','provider_expired'),'status_mismatch','pending never closes');
-- Equal observed_at tie is ambiguous and refused.
SELECT test.cfix(7) AS f7 \gset
SELECT clock_timestamp()-interval '1 minute' AS t7 \gset
SELECT test.cobs((:'f7'::jsonb->>'invoice_id')::uuid,'cancel',:'t7') AS o7c \gset
SELECT test.cobs((:'f7'::jsonb->>'invoice_id')::uuid,'pending',:'t7') AS o7p \gset
SELECT test.cnot(test.cclose((:'f7'::jsonb->>'invoice_id')::uuid,:'o7c','provider_cancelled'),'not_latest','equal-time tie refused');
SELECT test.cuntouched(:'f6'::jsonb,'not_latest'); SELECT test.cuntouched(:'f7'::jsonb,'tie');

-- R paid_or_review: any paid_candidate / needs_review ever, or recorded payment.
SELECT test.cfix(8) AS f8 \gset
SELECT test.cobs((:'f8'::jsonb->>'invoice_id')::uuid,'settlement',clock_timestamp()-interval '2 minutes') AS o8s \gset
SELECT test.cobs((:'f8'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute') AS o8e \gset
SELECT test.cnot(test.cclose((:'f8'::jsonb->>'invoice_id')::uuid,:'o8e','provider_expired'),'paid_or_review','older unsettled paid_candidate then expire');
SELECT test.cfix(9) AS f9 \gset
SELECT test.cobs((:'f9'::jsonb->>'invoice_id')::uuid,'unknown',clock_timestamp()-interval '2 minutes') AS o9u \gset
SELECT test.cobs((:'f9'::jsonb->>'invoice_id')::uuid,'cancel',clock_timestamp()-interval '1 minute') AS o9c \gset
SELECT test.cnot(test.cclose((:'f9'::jsonb->>'invoice_id')::uuid,:'o9c','provider_cancelled'),'paid_or_review','earlier needs_review then cancel');
SELECT test.cfix(10) AS f10 \gset
SELECT test.cobs((:'f10'::jsonb->>'invoice_id')::uuid,'pending',clock_timestamp()-interval '3 minutes') AS o10p \gset
SELECT test.cobs((:'f10'::jsonb->>'invoice_id')::uuid,'settlement',clock_timestamp()-interval '2 minutes') AS o10s \gset
SELECT test.ok(test.csettle((:'f10'::jsonb->>'invoice_id')::uuid,:'o10s')->>'material_state'='available','F10 paid normally');
SELECT test.cobs((:'f10'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute') AS o10e \gset
SELECT test.cnot(test.cclose((:'f10'::jsonb->>'invoice_id')::uuid,:'o10e','provider_expired'),'paid_or_review','recorded payment then expire');
SELECT test.ok((SELECT status='paid' FROM public.checkout_orders WHERE id=(:'f10'::jsonb->>'order_id')::uuid),'paid order untouched');
SELECT test.cuntouched(:'f8'::jsonb,'paid_candidate'); SELECT test.cuntouched(:'f9'::jsonb,'needs_review');

-- R fraud: fraud_status other than null/accept never closes; deny never closes.
SELECT test.cfix(11) AS f11 \gset
SELECT test.cobs((:'f11'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '1 minute','challenge') AS o11 \gset
SELECT test.cnot(test.cclose((:'f11'::jsonb->>'invoice_id')::uuid,:'o11','provider_expired'),'fraud','expire with fraud challenge');
SELECT test.cfix(12) AS f12 \gset
SELECT test.cmature((:'f12'::jsonb->>'invoice_id')::uuid);
SELECT test.cobs((:'f12'::jsonb->>'invoice_id')::uuid,'deny',clock_timestamp()-interval '1 minute') AS o12 \gset
SELECT test.cnot(test.cclose((:'f12'::jsonb->>'invoice_id')::uuid,:'o12','provider_cancelled'),'status_mismatch','deny never closes (cancelled)');
SELECT test.cnot(test.cclose((:'f12'::jsonb->>'invoice_id')::uuid,:'o12','provider_expired'),'status_mismatch','deny never closes (expired)');
SELECT test.cobs((:'f12'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp(),'accept') AS o12a \gset
SELECT test.ok(test.cclose((:'f12'::jsonb->>'invoice_id')::uuid,:'o12a','provider_expired')->>'outcome'='closed','fraud_status accept allowed (deny earlier then expire)');
SELECT test.cuntouched(:'f11'::jsonb,'fraud');

-- R already_closed_other: legacy/other closure row (owner-inserted DUMMY) blocks v3.
SELECT test.cfix(13) AS f13 \gset
SELECT test.cobs((:'f13'::jsonb->>'invoice_id')::uuid,'cancel',clock_timestamp()) AS o13 \gset
INSERT INTO public.checkout_midtrans_closures_v2(invoice_id,observation_id,request) VALUES((:'f13'::jsonb->>'invoice_id')::uuid,:'o13',jsonb_build_object('contract_version',2,'closure_kind','authenticated_snap_token_cancel_success','dummy','legacy'));
SELECT test.cnot(test.cclose((:'f13'::jsonb->>'invoice_id')::uuid,:'o13','provider_cancelled'),'already_closed_other','legacy v2 closure exists');

-- Raises (not results): invalid kind, foreign observation, missing observation, non-v2 invoice.
SET ROLE service_role;
SELECT test.denied(format('SELECT public.close_midtrans_invoice_v3(%L::uuid,%L::uuid,%L)',:'f5'::jsonb->>'invoice_id',:'o5','token_cancelled'),'invalid kind raises');
SELECT test.denied(format('SELECT public.close_midtrans_invoice_v3(%L::uuid,%L::uuid,NULL)',:'f5'::jsonb->>'invoice_id',:'o5'),'null kind raises');
SELECT test.denied(format('SELECT public.close_midtrans_invoice_v3(%L::uuid,%L::uuid,%L)',:'f5'::jsonb->>'invoice_id',:'o6e','provider_expired'),'observation of other invoice raises');
SELECT test.denied(format('SELECT public.close_midtrans_invoice_v3(%L::uuid,gen_random_uuid(),%L)',:'f5'::jsonb->>'invoice_id','provider_expired'),'unknown observation raises');
SELECT test.denied('SELECT public.close_midtrans_invoice_v3(gen_random_uuid(),gen_random_uuid(),''provider_expired'')','unknown invoice raises');
RESET ROLE;
INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status) VALUES('5c000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','DUMMY legacy','expert','DUMMY',300000,'duitku','pending');
INSERT INTO public.payment_invoices(id,order_id,user_id,program_id,merchant_order_id,merchant_code,environment,amount,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,status) VALUES('5c000000-0000-0000-0000-0000000000a1','5c000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','DUMMY-LEGACY-CLS','DUMMY_SANDBOX','sandbox',300000,'SNAP',repeat('a',64),'bundle','expert','40000000-0000-0000-0000-000000000001','pending');
SET ROLE service_role;
SELECT test.denied('SELECT public.close_midtrans_invoice_v3(''5c000000-0000-0000-0000-0000000000a1'',gen_random_uuid(),''provider_expired'')','v1/non-midtrans invoice raises');
RESET ROLE;
SELECT test.cuntouched(:'f5'::jsonb,'raises');

-- LATE SETTLEMENT after closure: existing settle records money, marks needs_review, never grants.
SELECT test.cfix(14,'complete',true) AS f14 \gset
SELECT test.cmature((:'f14'::jsonb->>'invoice_id')::uuid);
SELECT test.cobs((:'f14'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()-interval '2 minutes') AS o14e \gset
SELECT test.cclose((:'f14'::jsonb->>'invoice_id')::uuid,:'o14e','provider_expired') AS k14 \gset
SELECT test.ok(:'k14'::jsonb->>'outcome'='closed' AND (:'k14'::jsonb->>'reservation_released')::boolean,'late: closed + released');
SELECT test.cobs((:'f14'::jsonb->>'invoice_id')::uuid,'settlement',clock_timestamp()-interval '1 minute') AS o14s \gset
SELECT test.csettle((:'f14'::jsonb->>'invoice_id')::uuid,:'o14s') AS late \gset
SELECT test.ok((:'late'::jsonb->>'payment_recorded')::boolean AND :'late'::jsonb->>'material_state'='needs_review' AND :'late'::jsonb->>'class_state'='needs_review' AND :'late'::jsonb->>'review_reason'='source_unavailable','late settle returns recorded needs_review receipt');
SELECT test.ok((SELECT payment_recorded AND status='paid' AND fulfillment_status='needs_review' AND review_reason='source_unavailable' FROM public.payment_invoices WHERE id=(:'f14'::jsonb->>'invoice_id')::uuid),'late invoice money recorded needs_review');
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_settlement_events WHERE invoice_id=(:'f14'::jsonb->>'invoice_id')::uuid AND fulfillment_status='needs_review' AND NOT grants_complete),'late settlement event');
SELECT test.ok((SELECT count(*)=1 FROM public.notification_outbox WHERE invoice_id=(:'f14'::jsonb->>'invoice_id')::uuid),'late outbox once');
SELECT test.ok((SELECT status='cancelled' FROM public.checkout_orders WHERE id=(:'f14'::jsonb->>'order_id')::uuid),'late order stays cancelled (documented)');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_bundle_materials_v2 WHERE order_id=(:'f14'::jsonb->>'order_id')::uuid) AND NOT EXISTS(SELECT 1 FROM public.checkout_bundle_grants WHERE order_id=(:'f14'::jsonb->>'order_id')::uuid) AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_credit_reservations_v2 r ON r.id=c.reservation_id WHERE r.order_id=(:'f14'::jsonb->>'order_id')::uuid),'late no grant/material/consumption');
SELECT test.cclose((:'f14'::jsonb->>'invoice_id')::uuid,:'o14e','provider_expired') AS k14r \gset
SELECT test.ok((:'k14r'::jsonb->>'replayed')::boolean AND :'k14r'::jsonb->>'outcome'='closed','closure replay after late payment still reports historical closure');
SELECT test.cobs((:'f14'::jsonb->>'invoice_id')::uuid,'expire',clock_timestamp()) AS o14e2 \gset
SELECT test.cnot(test.cclose((:'f14'::jsonb->>'invoice_id')::uuid,:'o14e2','provider_expired'),'already_closed_other','new closure attempt after late payment');
SELECT 'CLOSURE_LOCAL_TEST_OK';
