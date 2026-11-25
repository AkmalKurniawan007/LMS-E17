-- Included INSIDE acceptance_fixtures.sql transaction on disposable synthetic DB.
-- No actual engine execution in this task. No existing business-row discovery.
RESET ROLE;
UPDATE public.course_modules SET is_published=true WHERE id='e1700000-0000-4000-8000-000000000011';
SET LOCAL ROLE authenticated;
INSERT INTO checkout_task2_fixture.context VALUES('bundle',public.create_checkout_intent_v1(
'e1700000-0000-4000-8000-000000000010','bundle','expert',NULL,'duitku','VC',
'synthetic-bundle-request-key','e1700000-0000-4000-8000-000000000012'));
DO $$ DECLARE o uuid; BEGIN
 SELECT (v->>'order_id')::uuid INTO STRICT o FROM checkout_task2_fixture.context WHERE k='bundle';
 BEGIN
  INSERT INTO public.enrollments(user_id,batch_id,enrollment_source,checkout_order_id)
  VALUES('e1700000-0000-4000-8000-000000000001',NULL,'marketing',o);
  RAISE SQLSTATE 'Z0001' USING MESSAGE='Pending bundle linked enrollment accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'Canonical checkout orders cannot be linked to LMS batch enrollments%' THEN RAISE; END IF;
 END;
 BEGIN
  UPDATE public.checkout_orders SET access_granted=true WHERE id=o;
  RAISE SQLSTATE 'Z0001' USING MESSAGE='Pending buyer spoofed access mirror';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 ASSERT NOT has_function_privilege('authenticated','public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text)','EXECUTE');
 ASSERT NOT has_column_privilege('anon','public.course_module_lessons','video_url','SELECT');
END $$;
SET LOCAL ROLE service_role;
INSERT INTO checkout_task2_fixture.context SELECT 'bundle_attempt',public.prepare_duitku_invoice_v1(
(v->>'order_id')::uuid,'SYNTHETIC-BUNDLE-ORDER','VC','e1700000-0000-4000-8000-000000000012',
clock_timestamp()+interval '1 hour') FROM checkout_task2_fixture.context WHERE k='bundle';
DO $$ DECLARE a jsonb; r jsonb; BEGIN
 SELECT v INTO STRICT a FROM checkout_task2_fixture.context WHERE k='bundle_attempt';
 r:=public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
 'SYNTHETIC-BUNDLE-REFERENCE',(a->>'amount')::bigint,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','00');
 ASSERT r->>'fulfillment_status'='needs_review' AND NOT (r->>'grants_complete')::boolean;
 r:=public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
 'SYNTHETIC-BUNDLE-REFERENCE',(a->>'amount')::bigint,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','00');
 ASSERT (r->>'replayed')::boolean AND r->>'fulfillment_status'='needs_review';
 ASSERT NOT EXISTS(SELECT 1 FROM public.video_access WHERE order_id=(a->>'order_id')::uuid);
 ASSERT NOT EXISTS(SELECT 1 FROM public.enrollments WHERE checkout_order_id=(a->>'order_id')::uuid);
 BEGIN
  PERFORM public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
   'SYNTHETIC-BUNDLE-REFERENCE',NULL,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','00');
  RAISE SQLSTATE 'Z0001' USING MESSAGE='NULL amount accepted';
 EXCEPTION WHEN raise_exception THEN NULL; END;
 BEGIN
  PERFORM public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
   'CONTRADICTORY-REFERENCE',(a->>'amount')::bigint,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','00');
  RAISE SQLSTATE 'Z0001' USING MESSAGE='Reference replaced';
 EXCEPTION WHEN raise_exception THEN NULL; END;
END $$;
SET LOCAL ROLE authenticated;
INSERT INTO checkout_task2_fixture.context VALUES('late_order',public.create_checkout_intent_v1(
'e1700000-0000-4000-8000-000000000010','modular','junior',ARRAY['e1700000-0000-4000-8000-000000000011'::uuid],
'duitku','SP','synthetic-expired-request-key','e1700000-0000-4000-8000-000000000012'));
RESET ROLE;
-- Synthetic historical expired attempt; bypasses no runtime guard. No provider
-- request is made. Prepare deliberately cannot create already expired attempts.
INSERT INTO public.payment_invoices(order_id,user_id,program_id,merchant_order_id,merchant_code,environment,
 amount,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,expires_at)
SELECT (v->>'order_id')::uuid,'e1700000-0000-4000-8000-000000000001',
'e1700000-0000-4000-8000-000000000010','SYNTHETIC-EXPIRED-ORDER','SYNTHETIC','sandbox',
(v->>'amount')::bigint,'SP',v->>'scope_hash','modular','junior',
'e1700000-0000-4000-8000-000000000012',clock_timestamp()-interval '1 hour'
FROM checkout_task2_fixture.context WHERE k='late_order';
INSERT INTO checkout_task2_fixture.context SELECT 'expired_binding',public.duitku_invoice_binding_v1(id)
FROM public.payment_invoices WHERE merchant_order_id='SYNTHETIC-EXPIRED-ORDER';
SET LOCAL ROLE service_role;
DO $$ DECLARE a public.payment_invoices%ROWTYPE; r jsonb; BEGIN
 SELECT * INTO STRICT a FROM public.payment_invoices WHERE merchant_order_id='SYNTHETIC-EXPIRED-ORDER';
 r:=public.settle_duitku_invoice_v1(a.id,a.order_id,a.merchant_order_id,'SYNTHETIC-EXPIRED-REF',
 a.amount,a.currency,a.merchant_code,a.environment,a.scope_hash,'00');
 ASSERT r->>'fulfillment_status'='needs_review' AND (r->>'payment_recorded')::boolean;
 ASSERT NOT EXISTS(SELECT 1 FROM public.module_access_grants WHERE checkout_order_id=a.order_id);
 ASSERT (SELECT paid_at IS NULL AND payment_recorded_at IS NOT NULL FROM public.payment_invoices WHERE id=a.id);
 -- A delayed create response cannot unpay/reopen the recorded state.
 r:=public.record_duitku_invoice_result_v1(a.id,(SELECT v FROM checkout_task2_fixture.context WHERE k='expired_binding'),NULL,'unknown','{}');
 ASSERT r->>'status'='paid' AND (r->>'payment_recorded')::boolean;
END $$;
RESET ROLE;
-- Empty search_path must not resolve malicious private scope helper shadow.
CREATE SCHEMA checkout_task2_shadow;
CREATE FUNCTION checkout_task2_shadow.lock_checkout_buyer_v1(uuid) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SHADOW_CALLED'; END $$;
GRANT USAGE ON SCHEMA checkout_task2_shadow TO authenticated,service_role;
SET LOCAL search_path=checkout_task2_shadow,public;
-- Actual private helper is qualified and caller EXECUTE is denied.
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN
  PERFORM public.assert_canonical_checkout_scope_v1(NULL);
  RAISE SQLSTATE 'Z0001' USING MESSAGE='Private helper exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE service_role;
DO $$ DECLARE a public.payment_invoices%ROWTYPE; r jsonb; BEGIN
 SELECT * INTO STRICT a FROM public.payment_invoices WHERE merchant_order_id='SYNTHETIC-EXPIRED-ORDER';
 r:=public.settle_duitku_invoice_v1(a.id,a.order_id,a.merchant_order_id,'SYNTHETIC-EXPIRED-REF',
 a.amount,a.currency,a.merchant_code,a.environment,a.scope_hash,'00');
 ASSERT (r->>'replayed')::boolean AND r->>'fulfillment_status'='needs_review';
END $$;
RESET ROLE;
SET LOCAL search_path="$user",public;
