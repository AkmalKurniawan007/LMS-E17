-- OPERATOR-ONLY synthetic acceptance SOURCE; NOT RUN by source tests.
-- Requires installed reviewed package on a disposable schema-only clone.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() IS DISTINCT FROM 'checkout_task2_synthetic' THEN
    RAISE EXCEPTION 'Isolated synthetic database required';
  END IF;
END $$;
BEGIN;
CREATE SCHEMA checkout_task2_fixture;
GRANT USAGE ON SCHEMA checkout_task2_fixture TO authenticated,service_role;
CREATE TABLE checkout_task2_fixture.context(k text PRIMARY KEY,v jsonb NOT NULL);
GRANT SELECT,INSERT,UPDATE ON checkout_task2_fixture.context TO authenticated,service_role;
-- Explicit synthetic namespace only. Never discover or reuse existing customers.
INSERT INTO public.users(id,email,full_name,role)
VALUES('e1700000-0000-4000-8000-000000000001','null-buyer@example.invalid','Synthetic NULL buyer',NULL);
INSERT INTO public.marketing_programs(id,slug,name,short_name)
VALUES('e1700000-0000-4000-8000-000000000010','task2-synthetic-program','Synthetic Program','Synthetic');
INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price)
VALUES('e1700000-0000-4000-8000-000000000010','expert','Synthetic Expert',5000);
INSERT INTO public.course_modules(id,program_id,title,price_idr,is_published)
VALUES('e1700000-0000-4000-8000-000000000011','e1700000-0000-4000-8000-000000000010','Original snapshot',1000,true);
INSERT INTO public.course_module_lessons(module_id,program_id,title,video_url,is_published)
VALUES('e1700000-0000-4000-8000-000000000011','e1700000-0000-4000-8000-000000000010',
'Synthetic lesson','https://example.invalid/private-paid-video',true);
INSERT INTO public.checkout_gateway_accounts(id,provider,merchant_code,environment,is_active,allowed_channels)
VALUES('e1700000-0000-4000-8000-000000000012','duitku','SYNTHETIC','sandbox',true,ARRAY['VC','SP']);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','e1700000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"e1700000-0000-4000-8000-000000000001","role":"authenticated"}',true);
INSERT INTO checkout_task2_fixture.context VALUES('first', public.create_checkout_intent_v1(
'e1700000-0000-4000-8000-000000000010','modular','junior',ARRAY['e1700000-0000-4000-8000-000000000011'::uuid],
'duitku','VC','synthetic-request-key-001','e1700000-0000-4000-8000-000000000012'));
DO $$ BEGIN
  BEGIN
    PERFORM public.create_checkout_intent_v1('e1700000-0000-4000-8000-000000000010','modular','junior',
      ARRAY['e1700000-0000-4000-8000-000000000011'::uuid,'e1700000-0000-4000-8000-000000000011'::uuid],
      'duitku','VC','synthetic-request-duplicate','e1700000-0000-4000-8000-000000000012');
    RAISE SQLSTATE 'Z0001' USING MESSAGE='Duplicate selection accepted';
  EXCEPTION WHEN raise_exception THEN NULL; END;
  ASSERT NOT has_column_privilege('authenticated','public.course_module_lessons','video_url','SELECT');
  ASSERT NOT has_table_privilege('authenticated','public.payment_invoices','UPDATE');
  -- Forged JWT role cannot bypass actual EXECUTE ACL.
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  BEGIN
    PERFORM public.prepare_duitku_invoice_v1(NULL,NULL,NULL,NULL,NULL);
    RAISE SQLSTATE 'Z0001' USING MESSAGE='Forged role reached service RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE public.course_modules SET title='Changed catalog',price_idr=2000,is_published=false
WHERE id='e1700000-0000-4000-8000-000000000011';
SET LOCAL ROLE authenticated;
DO $$ DECLARE original jsonb; replay jsonb; alias_result jsonb; BEGIN
  SELECT v INTO STRICT original FROM checkout_task2_fixture.context WHERE k='first';
  replay := public.create_checkout_intent_v1('e1700000-0000-4000-8000-000000000010','modular','junior',
    ARRAY['e1700000-0000-4000-8000-000000000011'::uuid],'duitku','VC','synthetic-request-key-001','e1700000-0000-4000-8000-000000000012');
  ASSERT replay->>'order_id'=original->>'order_id' AND (replay->>'amount')::bigint=1000;
  alias_result := public.create_checkout_intent_v1('e1700000-0000-4000-8000-000000000010','modular','junior',
    ARRAY['e1700000-0000-4000-8000-000000000011'::uuid],'duitku','VC','synthetic-request-key-alias','e1700000-0000-4000-8000-000000000012');
  ASSERT alias_result->>'order_id'=original->>'order_id';
  BEGIN
    PERFORM public.create_checkout_intent_v1('e1700000-0000-4000-8000-000000000010','modular','junior',
      ARRAY['e1700000-0000-4000-8000-000000000011'::uuid],'duitku','SP','synthetic-request-key-alias','e1700000-0000-4000-8000-000000000012');
    RAISE SQLSTATE 'Z0001' USING MESSAGE='Alias key rebound to another channel';
  EXCEPTION WHEN raise_exception THEN NULL; END;
END $$;
SET LOCAL ROLE service_role;
INSERT INTO checkout_task2_fixture.context SELECT 'attempt',public.prepare_duitku_invoice_v1(
  (v->>'order_id')::uuid,'SYNTHETIC-MERCHANT-ORDER','VC','e1700000-0000-4000-8000-000000000012',
  clock_timestamp()+interval '1 hour') FROM checkout_task2_fixture.context WHERE k='first';
DO $$ DECLARE a jsonb; r jsonb; BEGIN
  SELECT v INTO STRICT a FROM checkout_task2_fixture.context WHERE k='attempt';
  ASSERT (a->>'created_now')::boolean;
  r:=public.record_duitku_invoice_result_v1((a->>'id')::uuid,a->'binding',NULL,'unknown','{}');
  ASSERT r->>'status'='unknown';
  r:=public.prepare_duitku_invoice_v1((a->>'order_id')::uuid,a->>'merchant_order_id','VC',
    'e1700000-0000-4000-8000-000000000012',(a->>'expires_at')::timestamptz);
  ASSERT r->>'id'=a->>'id' AND NOT (r->>'created_now')::boolean;
  BEGIN
    PERFORM public.record_duitku_invoice_result_v1((a->>'id')::uuid,(a->'binding')||'{"amount":999}',NULL,'unknown','{}');
    RAISE SQLSTATE 'Z0001' USING MESSAGE='Wrong result binding accepted';
  EXCEPTION WHEN raise_exception THEN NULL; END;
END $$;
RESET ROLE;
-- Test-only exception injection, no custom GUC in production write guards.
CREATE FUNCTION checkout_task2_fixture.inject_failure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Synthetic grant write failure'; END;
$$;
CREATE TRIGGER task2_fixture_fail BEFORE INSERT ON public.module_access_grants
FOR EACH ROW EXECUTE FUNCTION checkout_task2_fixture.inject_failure();
SET LOCAL ROLE service_role;
DO $$ DECLARE a jsonb; BEGIN
 SELECT v INTO STRICT a FROM checkout_task2_fixture.context WHERE k='attempt';
 BEGIN
  PERFORM public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
    'SYNTHETIC-REFERENCE',(a->>'amount')::bigint,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','00');
  RAISE SQLSTATE 'Z0001' USING MESSAGE='Injected write failure unexpectedly committed';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM IS DISTINCT FROM 'Synthetic grant write failure' THEN RAISE; END IF;
 END;
 ASSERT NOT (SELECT payment_recorded FROM public.payment_invoices WHERE id=(a->>'id')::uuid);
 ASSERT NOT EXISTS(SELECT 1 FROM public.checkout_settlement_events WHERE invoice_id=(a->>'id')::uuid);
 ASSERT NOT EXISTS(SELECT 1 FROM public.notification_outbox WHERE invoice_id=(a->>'id')::uuid);
END $$;
RESET ROLE;
DROP TRIGGER task2_fixture_fail ON public.module_access_grants;
SET LOCAL ROLE service_role;
DO $$ DECLARE a jsonb; r jsonb; BEGIN
 SELECT v INTO STRICT a FROM checkout_task2_fixture.context WHERE k='attempt';
 r:=public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
   'SYNTHETIC-REFERENCE',(a->>'amount')::bigint,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','00');
 ASSERT r->>'fulfillment_status'='fulfilled' AND (r->>'grants_complete')::boolean AND NOT (r->>'replayed')::boolean;
 ASSERT r->>'settlement_event_id'=a->>'settlement_event_id' AND r->>'outbox_event_id'=a->>'outbox_event_id';
 INSERT INTO checkout_task2_fixture.context VALUES('receipt',r);
 BEGIN
  PERFORM public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
   'SYNTHETIC-REFERENCE',(a->>'amount')::bigint,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','01');
  RAISE SQLSTATE 'Z0001' USING MESSAGE='Paid replay bypassed 00';
 EXCEPTION WHEN raise_exception THEN NULL; END;
END $$;
RESET ROLE;
-- Deliberate operator-only synthetic corruption to exercise missing local repair.
-- Guard disabling is limited to this transaction/disposable DB, never runtime.
ALTER TABLE public.module_access_grants DISABLE TRIGGER trg_guard_module_access_grants_integrity;
DELETE FROM public.module_access_grants WHERE checkout_order_id=(SELECT (v->>'order_id')::uuid FROM checkout_task2_fixture.context WHERE k='attempt');
ALTER TABLE public.module_access_grants ENABLE TRIGGER trg_guard_module_access_grants_integrity;
ALTER TABLE public.checkout_settlement_events DISABLE TRIGGER trg_guard_checkout_settlement_events_immutability;
DELETE FROM public.checkout_settlement_events WHERE invoice_id=(SELECT (v->>'id')::uuid FROM checkout_task2_fixture.context WHERE k='attempt');
ALTER TABLE public.checkout_settlement_events ENABLE TRIGGER trg_guard_checkout_settlement_events_immutability;
DELETE FROM public.notification_outbox WHERE invoice_id=(SELECT (v->>'id')::uuid FROM checkout_task2_fixture.context WHERE k='attempt');
SET LOCAL ROLE service_role;
DO $$ DECLARE a jsonb; r jsonb; old jsonb; BEGIN
 SELECT v INTO STRICT a FROM checkout_task2_fixture.context WHERE k='attempt';
 SELECT v INTO STRICT old FROM checkout_task2_fixture.context WHERE k='receipt';
 r:=public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
   'SYNTHETIC-REFERENCE',(a->>'amount')::bigint,'IDR','SYNTHETIC','sandbox',a->>'scope_hash','00');
 ASSERT (r->>'replayed')::boolean AND (r->>'grants_complete')::boolean;
 ASSERT r->>'settlement_event_id'=old->>'settlement_event_id' AND r->>'outbox_event_id'=old->>'outbox_event_id';
 ASSERT (SELECT count(*) FROM public.module_access_grants WHERE checkout_order_id=(a->>'order_id')::uuid)=1;
 ASSERT (SELECT count(*) FROM public.checkout_settlement_events WHERE invoice_id=(a->>'id')::uuid)=1;
 ASSERT (SELECT count(*) FROM public.notification_outbox WHERE invoice_id=(a->>'id')::uuid)=1;
 ASSERT (SELECT count(*) FROM public.checkout_intent_keys WHERE user_id='e1700000-0000-4000-8000-000000000001')=2;
 ASSERT NOT EXISTS(SELECT 1 FROM public.video_access WHERE order_id=(a->>'order_id')::uuid);
 ASSERT NOT EXISTS(SELECT 1 FROM public.enrollments WHERE checkout_order_id=(a->>'order_id')::uuid);
END $$;
RESET ROLE;
\ir edge_cases.sql
-- All synthetic customer/catalog/ledger/schema changes and defect setup roll back.
ROLLBACK;
DO $$ BEGIN
 ASSERT to_regnamespace('checkout_task2_fixture') IS NULL;
 ASSERT NOT EXISTS(SELECT 1 FROM public.users WHERE id='e1700000-0000-4000-8000-000000000001');
END $$;
