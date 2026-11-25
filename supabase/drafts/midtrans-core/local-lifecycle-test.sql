-- Synthetic inquiry results only; never contact Midtrans or Production.
SELECT id AS invoice, order_id AS oid FROM public.payment_invoices WHERE contract_version=3 \gset
SET ROLE service_role;
SELECT public.get_midtrans_core_invoice_binding_v3(:'oid') AS status_binding \gset
RESET ROLE;
SELECT test.ok((:'status_binding'::jsonb#>>'{binding,created_now}')::boolean=false,'status binding never authorizes a charge');
SELECT test.ok(NOT has_function_privilege('authenticated','public.apply_midtrans_core_observation_v3(uuid,jsonb)','EXECUTE'),'buyer cannot apply status');
SELECT test.ok(NOT has_function_privilege('anon','public.get_midtrans_core_invoice_binding_v3(uuid)','EXECUTE'),'anon cannot read private binding');
CREATE FUNCTION test.core_observation(p_binding jsonb,p_status text,p_digest text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('order_id',p_binding#>'{binding,order_id}','scope_hash',p_binding#>'{binding,scope_hash}',
    'merchant_order_id',p_binding#>'{binding,merchant_order_id}','merchant_code',p_binding#>'{binding,merchant_code}',
    'config_identity',p_binding#>'{binding,config_identity}','amount',p_binding#>'{binding,amount}',
    'currency','IDR','transaction_id',p_binding->'transaction_id','status',p_status,'payment_type',
      CASE p_binding#>>'{binding,channel_code}' WHEN 'bni_va' THEN 'bank_transfer' ELSE p_binding#>>'{binding,channel_code}' END,
    'observed_at',clock_timestamp(),'response_digest',p_digest);
$$;
CREATE FUNCTION test.core_fixture_gopay(p_order_id uuid,p_tx uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE b jsonb;
BEGIN
  b:=public.prepare_midtrans_core_invoice_v3(p_order_id,'mt3_'||p_order_id,clock_timestamp()+interval '15 minutes','midtrans-sandbox-core-v3:'||repeat('a',64));
  PERFORM public.record_midtrans_core_charge_v3((b->>'invoice_id')::uuid,b->>'scope_hash',b->>'merchant_order_id',p_tx,repeat('1',64),
    jsonb_build_object('method','gopay','qrUrl','https://api.sandbox.midtrans.com/v2/gopay/'||p_tx||'/qr-code','appUrl',NULL));
  RETURN public.get_midtrans_core_invoice_binding_v3(p_order_id);
END $$;
GRANT EXECUTE ON FUNCTION test.core_observation(jsonb,text,text), test.core_fixture_gopay(uuid,uuid) TO service_role;
SET ROLE service_role;
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'invoice',jsonb_set(test.core_observation(:'status_binding','settlement',repeat('a',64)),'{amount}','1')),'partial amount is not settlement');
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'invoice',jsonb_set(test.core_observation(:'status_binding','settlement',repeat('a',64)),'{transaction_id}','"ab1bad01-1fbe-4307-abbd-0a01668f376a"')),'wrong provider transaction is not settlement');
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'invoice',jsonb_set(test.core_observation(:'status_binding','settlement',repeat('a',64)),'{payment_type}','"gopay"')),'different channel is not settlement');
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','pending',repeat('a',64)))->>'outcome'='pending','pending status remains unpaid');
RESET ROLE;
BEGIN;
SET LOCAL ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','expire',repeat('e',64)))->>'outcome'='closed','verified provider expiry closes pending');
RESET ROLE;
SELECT test.ok((SELECT status='expired' AND NOT payment_recorded FROM public.payment_invoices WHERE id=:'invoice'),'verified expiry never marks paid');
ROLLBACK;
BEGIN;
SET LOCAL ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','settlement',repeat('e',64)))->>'outcome'='paid','authenticated on-time Expert settlement grants material access');
RESET ROLE;
SELECT test.ok((SELECT payment_recorded AND fulfillment_status='fulfilled' FROM public.payment_invoices WHERE id=:'invoice'),'Expert fulfillment recorded');
SELECT test.ok((SELECT count(*)=1 AND bool_and(tier_type='expert' AND enrollment_id IS NULL) FROM public.checkout_bundle_grants WHERE order_id=:'oid'),'exact bundle grant without automatic class enrollment');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SELECT test.ok((public.get_midtrans_checkout_v2(:'oid')-'instructions') @> '{"payment_state":"received","material_state":"available","class_state":"awaiting_placement","tier_type":"expert"}'::jsonb,'the protected learning projection recognizes Core Expert');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
SELECT test.denied(format('SELECT public.get_midtrans_checkout_v2(%L)',:'oid'),'unrelated buyer cannot read paid Core learning authority');
RESET ROLE;
SELECT program_id AS expert_program FROM public.payment_invoices WHERE id=:'invoice' \gset
SAVEPOINT core_placement;
INSERT INTO public.programs(id,name) VALUES('60000000-0000-0000-0000-000000000008','DUMMY Core LMS');
UPDATE public.marketing_programs SET lms_program_id='60000000-0000-0000-0000-000000000008' WHERE id=:'expert_program';
INSERT INTO public.batches(id,program_id,name,start_date,end_date,status,timezone) VALUES
 ('70000000-0000-0000-0000-000000000008','60000000-0000-0000-0000-000000000008','DUMMY Core batch',current_date,current_date+10,'berjalan','WIB');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L,%L,%L)',:'oid','70000000-0000-0000-0000-000000000008',:'status_binding'::jsonb#>>'{binding,scope_hash}'),'buyer cannot assign own class');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
SELECT test.ok(public.admin_place_checkout_bundle_v2(:'oid','70000000-0000-0000-0000-000000000008',:'status_binding'::jsonb#>>'{binding,scope_hash}')->>'class_state'='active','explicit mapped admin placement activates class');
RESET ROLE;
SELECT id AS expert_enrollment FROM public.enrollments WHERE checkout_order_id=:'oid' \gset
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SELECT test.ok(public.get_checkout_enrollment_authority_v2(:'expert_enrollment')->>'effective_tier'='expert','placement authorizes only purchased tier');
ROLLBACK TO core_placement;

INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price) VALUES(:'expert_program','complete','DUMMY Core Complete',550000);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
SELECT public.quote_midtrans_core_checkout_v3(:'expert_program','bundle','complete','{}','40000000-0000-0000-0000-000000000002','gopay') AS complete_quote \gset
SELECT test.ok((:'complete_quote'::jsonb->>'credit_amount')::int=300000 AND (:'complete_quote'::jsonb->>'amount')::int=250000,'Core Expert carries only verified credit');
SELECT public.create_midtrans_core_intent_v3(:'expert_program','bundle','complete','{}','40000000-0000-0000-0000-000000000002','gopay','dummy-complete-core-buy',:'complete_quote'::jsonb->>'quote_hash')->>'order_id' AS complete_order \gset
SET LOCAL ROLE service_role;
SELECT test.core_fixture_gopay(:'complete_order','7e5c7c52-5272-4caf-89e6-4afbd64121d9') AS complete_binding \gset
SELECT (:'complete_binding'::jsonb#>>'{binding,invoice_id}') AS complete_invoice \gset
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'complete_invoice',jsonb_set(test.core_observation(:'complete_binding','settlement',repeat('f',64)),'{payment_type}','"qris"'))->>'outcome'='paid','GoPay QR alias settles bound Complete');
SET LOCAL ROLE authenticated;
SELECT test.ok(public.get_midtrans_checkout_v2(:'complete_order') @> '{"payment_state":"received","material_state":"available","tier_type":"complete","class_state":"awaiting_placement","can_reconcile":false,"instructions":null}'::jsonb,'Core Complete materials but no Snap restart or placement');
SELECT test.ok(public.get_midtrans_checkout_v2(:'oid')->>'material_state'='unavailable','superseded Expert is no longer independent');
SET LOCAL ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','partial_refund',repeat('b',64)))->>'outcome'='needs_review','an ancestral refund requires review');
SET LOCAL ROLE authenticated;
SELECT test.ok(public.get_midtrans_checkout_v2(:'complete_order')->>'material_state'='needs_review','refund suspends financed child material without changing settlement');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_credit_consumption_v2 c JOIN public.checkout_settlement_events e ON e.id=c.settlement_id WHERE e.order_id=:'complete_order'),'credit is consumed once');
ROLLBACK;
SET ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','cancel',repeat('b',64)))->>'outcome'='closed','exact provider cancel closes unpaid order');
RESET ROLE;
SELECT test.ok((SELECT status='cancelled' AND NOT payment_recorded FROM public.payment_invoices WHERE id=:'invoice'),'provider cancel does not record income');
CREATE FUNCTION test.reject_core_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Fixture: simulated outbox write failure'; END $$;
CREATE TRIGGER test_reject_core_outbox BEFORE INSERT ON public.notification_outbox FOR EACH ROW EXECUTE FUNCTION test.reject_core_outbox();
SET ROLE service_role;
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'invoice',test.core_observation(:'status_binding','settlement',repeat('c',64))),'outbox failure rolls back the atomically recorded payment');
RESET ROLE;
DROP TRIGGER test_reject_core_outbox ON public.notification_outbox;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_midtrans_core_observations_v3 WHERE invoice_id=:'invoice' AND status='settlement'),'no status proof survives outbox failure');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_settlement_events WHERE invoice_id=:'invoice'),'no settlement survives outbox failure');
SET ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','settlement',repeat('c',64)))->>'outcome'='needs_review','late settlement gets recorded but cannot grant access');
SELECT test.ok((public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','settlement',repeat('c',64)))->>'replayed')::boolean,'same digest does not duplicate ledger or outbox');
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'invoice',test.core_observation(:'status_binding','refund',repeat('d',64)))->>'outcome'='needs_review','provider refund report adds evidence, not an invented refund amount');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 AND bool_and(amount=300000 AND fulfillment_status='needs_review' AND NOT grants_complete) FROM public.checkout_settlement_events WHERE invoice_id=:'invoice'),'one immutable payment entry for late receipt');
SELECT test.ok((SELECT count(*)=1 FROM public.notification_outbox WHERE invoice_id=:'invoice'),'one durable outbox event for settlement');
SELECT test.ok((SELECT status='needs_review' AND NOT access_granted FROM public.checkout_orders WHERE id=:'oid'),'late payment access held');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_bundle_grants WHERE order_id=:'oid'),'no bundle grant for the late payment');
SELECT test.denied($q$DELETE FROM public.checkout_midtrans_core_observations_v3 WHERE status='refund'$q$,'refund observation remains immutable');
SELECT test.ok((SELECT count(*)=4 FROM public.checkout_midtrans_core_observations_v3 WHERE invoice_id=:'invoice'),'pending, cancel, settlement, refund history preserved');
-- A separate existing dummy intent contains one chosen module. Another available module must remain locked.
INSERT INTO public.course_modules(id,program_id,title,price_idr,is_published,sort_order) VALUES
 ('30000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000002','DUMMY Unpurchased module',89000,true,1);
SELECT i.expected_order_id AS module_order FROM public.checkout_intents i WHERE
 i.program_id='20000000-0000-0000-0000-000000000002' AND i.channel_code='gopay' AND i.order_kind='modular' \gset
SET ROLE service_role;
SELECT test.core_fixture_gopay(:'module_order','12d87b9d-cd48-4f42-a515-546bcdda80bb') AS module_binding \gset
SELECT (:'module_binding'::jsonb#>>'{binding,invoice_id}') AS module_invoice \gset
RESET ROLE;
CREATE TRIGGER test_reject_core_outbox BEFORE INSERT ON public.notification_outbox FOR EACH ROW EXECUTE FUNCTION test.reject_core_outbox();
SET ROLE service_role;
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'module_invoice',test.core_observation(:'module_binding','settlement',repeat('1',64))),'Core atomic grant rolls back when outbox write fails');
RESET ROLE;
DROP TRIGGER test_reject_core_outbox ON public.notification_outbox;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.module_access_grants WHERE checkout_order_id=:'module_order'),'failed settlement cannot leave a module grant');
SET ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'module_invoice',test.core_observation(:'module_binding','settlement',repeat('1',64)))->>'outcome'='paid','GoPay modular settlement grants purchased modules');
SELECT test.ok((public.apply_midtrans_core_observation_v3(:'module_invoice',test.core_observation(:'module_binding','settlement',repeat('1',64)))->>'replayed')::boolean,'paid module retry is a replay');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 AND bool_and(module_id='30000000-0000-0000-0000-000000000002' AND user_id='10000000-0000-0000-0000-000000000001' AND is_active) FROM public.module_access_grants WHERE checkout_order_id=:'module_order'),'one purchased module for exact owner; no unpurchased module');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_bundle_grants WHERE order_id=:'module_order') AND
 NOT EXISTS(SELECT 1 FROM public.enrollments WHERE checkout_order_id=:'module_order'),'module purchase grants neither package nor class');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok(public.get_midtrans_checkout_v2(:'module_order') @> '{"payment_state":"received","material_state":"available","class_state":"not_applicable","tier_type":"junior"}'::jsonb,'learning reader recognizes exact Core module grant');
RESET ROLE;
SET ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'module_invoice',test.core_observation(:'module_binding','refund',repeat('2',64)))->>'outcome'='needs_review','module refund status requires review');
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.module_access_grants WHERE checkout_order_id=:'module_order' AND is_active),'reported refund holds only sourced module grant');
SELECT test.ok((SELECT count(*)=1 AND bool_and(amount=125000) FROM public.checkout_settlement_events WHERE invoice_id=:'module_invoice'),'refund report preserves original money entry');
SET ROLE service_role;
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'module_invoice',test.core_observation(:'module_binding','partial_refund',repeat('3',64))||'{"refunds":[{"id":71,"amount":50000}]}'::jsonb)->>'outcome'='needs_review','matched provider refund item is recorded without restoring access');
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'module_invoice',test.core_observation(:'module_binding','refund',repeat('4',64))||'{"refunds":[{"id":72,"amount":75000},{"id":71,"amount":50000}]}'::jsonb)->>'outcome'='needs_review','full refund adds only the new refund item');
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'module_invoice',test.core_observation(:'module_binding','partial_refund',repeat('5',64))||'{"refunds":[{"id":71,"amount":50000}]}'::jsonb)->>'outcome'='needs_review','older provider observation cannot remove refund entries');
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'module_invoice',test.core_observation(:'module_binding','partial_refund',repeat('6',64))||'{"refunds":[{"id":71,"amount":55000}]}'::jsonb),'provider key with a different amount cannot overwrite refund');
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'module_invoice',test.core_observation(:'module_binding','partial_refund',repeat('7',64))||'{"refunds":[{"id":76,"amount":1}]}'::jsonb),'new cumulative refunds cannot exceed original settled amount');
SELECT test.ok(public.append_midtrans_core_correction_v3(:'module_invoice','dummy-case-301',1500,'DUMMY supporting evidence'),'correction is appended against an already settled invoice');
SELECT test.ok(NOT public.append_midtrans_core_correction_v3(:'module_invoice','dummy-case-301',1500,'DUMMY supporting evidence'),'correction replay adds nothing');
SELECT test.denied(format('SELECT public.append_midtrans_core_correction_v3(%L,%L,999,%L)',:'module_invoice','dummy-case-301','DUMMY supporting evidence'),'correction replay cannot rewrite history');
RESET ROLE;
SELECT test.ok((SELECT count(*)=3 AND sum(delta_idr) FILTER(WHERE kind='refund')=-125000 AND sum(delta_idr) FILTER(WHERE kind='correction')=1500 FROM public.checkout_midtrans_core_ledger_entries_v3 WHERE invoice_id=:'module_invoice'),'two refund entries and one correction exactly');
SELECT test.denied($q$DELETE FROM public.checkout_midtrans_core_ledger_entries_v3$q$,'append-only money table rejects deletion');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.denied(format('SELECT public.admin_get_midtrans_core_history_v3(%L)',:'module_order'),'buyer cannot read the admin history');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT public.admin_get_midtrans_core_history_v3(:'module_order') AS history \gset
SELECT test.ok(:'history'::jsonb @> jsonb_build_object('order_id',:'module_order','currency','IDR','method','gopay','entries','[{"kind":"settlement","delta_idr":125000},{"kind":"refund","delta_idr":-50000},{"kind":"refund","delta_idr":-75000},{"kind":"correction","delta_idr":1500}]'::jsonb),'admin sees chronology including original settlement and additive amounts');
SELECT test.ok(:'history' NOT LIKE '%transaction_id%' AND :'history' NOT LIKE '%refund_chargeback_id%' AND :'history' NOT LIKE '%qrUrl%','admin projection excludes provider identifiers and instructions');
SELECT test.denied(format('SELECT public.append_midtrans_core_correction_v3(%L,%L,1500,%L)',:'module_invoice','dummy-case-302','DUMMY supporting evidence'),'application admin cannot write financial records');
RESET ROLE;
-- Simulate one committed dispatch with a lost charge response, not a repeated charge.
SELECT expected_order_id AS recovery_order FROM public.checkout_intents WHERE idempotency_key='dummy-core-upgrade-key' \gset
SET ROLE service_role;
SELECT public.prepare_midtrans_core_invoice_v3(:'recovery_order','mt3_'||:'recovery_order',clock_timestamp()+interval '15 minutes','midtrans-sandbox-core-v3:'||repeat('a',64))->>'invoice_id' AS recovery_invoice \gset
SELECT public.get_midtrans_core_invoice_binding_v3(:'recovery_order') AS recovery_binding \gset
SELECT test.ok(:'recovery_binding'::jsonb->'transaction_id'='null'::jsonb,'dispatch without a receipt has no previously known provider transaction');
SELECT jsonb_set(test.core_observation(:'recovery_binding','settlement',repeat('b',64)),'{transaction_id}','"f27e38d9-f5c6-43e2-9a2e-2bc110824119"') AS recovery_observation \gset
SELECT test.denied(format('SELECT public.apply_midtrans_core_observation_v3(%L,%L)',:'recovery_invoice',jsonb_set(:'recovery_observation','{status}','"pending"')),'pending inquiry cannot overwrite or reserve the transaction id before charge receipt');
SELECT test.ok(public.apply_midtrans_core_observation_v3(:'recovery_invoice',:'recovery_observation')->>'outcome'='paid','exact authenticated settlement recovers a lost receipt');
SELECT test.ok(public.get_midtrans_core_invoice_binding_v3(:'recovery_order')->>'transaction_id'='f27e38d9-f5c6-43e2-9a2e-2bc110824119','recovered transaction id is immutable on future inquiry');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 AND bool_and(instructions IS NULL) FROM public.checkout_midtrans_core_charge_v3 WHERE invoice_id=:'recovery_invoice'),'no QR, link, or VA is fabricated during recovery');
SELECT 'CORE_LIFECYCLE_LOCAL_OK';
