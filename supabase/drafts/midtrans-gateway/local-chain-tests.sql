-- LOCAL OWNER-SEED ONLY: creates dummy paid provenance, not provider/Task 2 proof.
CREATE FUNCTION test.seed_paid_node(oid uuid,gross bigint,credit bigint,parent uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v public.payment_invoices%ROWTYPE; o public.checkout_orders%ROWTYPE; g uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); ph text; h text; ts timestamptz:=clock_timestamp();
BEGIN
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=oid;
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE order_id=oid;
 UPDATE public.payment_invoices SET provider_reference='DUMMY_TX_'||v.id,status='paid',payment_recorded=true,payment_recorded_at=ts,fulfillment_status='fulfilled' WHERE id=v.id RETURNING * INTO v;
 INSERT INTO public.checkout_settlement_events(id,invoice_id,order_id,user_id,program_id,merchant_order_id,reference,amount,currency,merchant_code,environment,scope_hash,order_kind,tier_type,fulfillment_status,grants_complete,settled_at) VALUES(v.settlement_event_id,v.id,o.id,v.user_id,v.program_id,v.merchant_order_id,v.provider_reference,v.amount,'IDR',v.merchant_code,v.environment,v.scope_hash,'bundle',v.tier_type,'fulfilled',true,ts);
 INSERT INTO public.checkout_bundle_grants(id,order_id,user_id,program_id,tier_type,fulfillment_status) VALUES(g,o.id,v.user_id,v.program_id,v.tier_type,'fulfilled');
 UPDATE public.checkout_orders SET status='paid',access_granted=true,access_granted_at=ts WHERE id=o.id;
 UPDATE public.checkout_intents SET status='completed' WHERE id=o.intent_id;
 SELECT chain_hash INTO ph FROM public.checkout_package_evidence_v2 WHERE id=parent;
 h:=encode(extensions.digest(jsonb_build_object('order_id',o.id,'settlement_id',v.settlement_event_id,'grant_id',g,'user_id',v.user_id,'program_id',v.program_id,'tier_type',v.tier_type,'gross_value',gross,'net_paid',v.amount,'carried_credit',credit,'parent_id',parent,'parent_hash',ph)::text,'sha256'),'hex');
 INSERT INTO public.checkout_package_evidence_v2(id,user_id,program_id,order_id,settlement_id,grant_id,tier_type,gross_value,net_paid,carried_credit,parent_id,chain_hash) VALUES(e,v.user_id,v.program_id,o.id,v.settlement_event_id,g,v.tier_type,gross,v.amount,credit,parent,h);
 INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) VALUES(e,'active','DUMMY_LOCAL_OWNER_SEED_NOT_PROVIDER');
 RETURN e;
END $$;
-- Use already-prepared first expert order from ordinary-role regression.
SELECT test.seed_paid_node((SELECT order_id FROM public.payment_invoices WHERE merchant_order_id='DUMMY-MERCHANT-001'),300000,0,NULL) AS expert \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)$q$,'same tier repurchase');
SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL) AS upgrade_quote \gset
RESET ROLE;
UPDATE public.marketing_program_tiers SET price=300000 WHERE program_id='20000000-0000-0000-0000-000000000001' AND tier_type='complete';
SET ROLE authenticated;
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL)$q$,'zero difference review no free package');
RESET ROLE;
UPDATE public.marketing_program_tiers SET price=500000 WHERE program_id='20000000-0000-0000-0000-000000000001' AND tier_type='complete';
SET ROLE authenticated;
SELECT test.ok((:'upgrade_quote'::jsonb->>'gross_amount')::bigint=500000 AND (:'upgrade_quote'::jsonb->>'credit_amount')::bigint=300000 AND (:'upgrade_quote'::jsonb->>'amount')::bigint=200000,'exact 300000 credit 500000 target 200000 net');
SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL,'dummy-upgrade-order-key','40000000-0000-0000-0000-000000000001',:'upgrade_quote'::jsonb->>'quote_hash') AS upgrade \gset
SELECT test.denied(format($q$SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL,'dummy-other-account-key','40000000-0000-0000-0000-000000000002',%L)$q$,:'upgrade_quote'::jsonb->>'quote_hash'),'source reservation across accounts');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_credit_reservations_v2),'one source reservation');
SELECT test.ok((SELECT count(*)=0 FROM public.checkout_credit_release_v2),'no unsupported TTL/404 release');
SET ROLE service_role;
SELECT (clock_timestamp()+interval '1 hour')::text AS upgrade_expires \gset
SELECT public.prepare_midtrans_invoice_v2((:'upgrade'::jsonb->>'order_id')::uuid,'DUMMY-UPGRADE-001','40000000-0000-0000-0000-000000000001',:'upgrade_expires') AS upgrade_prepared \gset
RESET ROLE;
SELECT test.seed_paid_node((:'upgrade'::jsonb->>'order_id')::uuid,500000,300000,:'expert') AS complete \gset
INSERT INTO public.checkout_credit_consumption_v2(reservation_id,settlement_id) SELECT r.id,v.settlement_event_id FROM public.checkout_credit_reservations_v2 r JOIN public.payment_invoices v ON v.order_id=r.order_id;
INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) VALUES(:'expert','superseded','DUMMY_NORMAL_SUPERSESSION');
SELECT test.ok((public.midtrans_chain_v2(:'complete','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001')->>'credit_amount')::bigint=500000,'carried basis 500000 not last installment 200000; expired/superseded ancestor allowed');
INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) VALUES(:'expert','expired','DUMMY_NORMAL_EXPIRY');
SELECT test.ok((public.midtrans_chain_v2(:'complete','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001')->>'credit_amount')::bigint=500000,'actual expired ancestor preserves carried basis');
INSERT INTO public.checkout_package_invalidations_v2(evidence_id,reason,audit_reference) VALUES(:'expert','refund','DUMMY_FINANCIAL_INVALIDATION');
SELECT test.denied(format('SELECT public.midtrans_chain_v2(%L::uuid,%L::uuid,%L::uuid)',:'complete','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001'),'ancestor financial invalidation');
SELECT test.denied(format('UPDATE public.checkout_package_evidence_v2 SET gross_value=600000 WHERE id=%L::uuid',:'complete'),'immutable credit value');
