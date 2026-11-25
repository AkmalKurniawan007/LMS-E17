-- EMPTY-ledger ONLY. NOT executed here. Any row/history -> operator forward-fix.
\set ON_ERROR_STOP on
\if :{?checkout_task2_operator_authorized}
\else
 \quit 3
\endif
\if :checkout_task2_operator_authorized
\else
 \quit 3
\endif
BEGIN;
SET LOCAL search_path = pg_catalog, public;
DO $$
DECLARE n text; occupied boolean; r record;
BEGIN
 IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN RAISE EXCEPTION 'Owner required'; END IF;
 -- Lock ALL new tables against concurrent inserts before proving emptiness.
 FOREACH n IN ARRAY ARRAY['course_modules','course_module_lessons','checkout_gateway_accounts',
  'checkout_intents','checkout_intent_keys','checkout_order_items','payment_invoices',
  'module_access_grants','checkout_bundle_grants','checkout_settlement_events','notification_outbox'] LOOP
   EXECUTE format('LOCK TABLE public.%I IN ACCESS EXCLUSIVE MODE',n);
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I)',n) INTO occupied;
   IF occupied THEN RAISE EXCEPTION 'Teardown refused: % has history; forward-fix/restore required',n; END IF;
 END LOOP;
 LOCK TABLE public.checkout_orders IN ACCESS EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.checkout_orders WHERE intent_id IS NOT NULL OR order_kind IS NOT NULL OR scope_hash IS NOT NULL)
 THEN RAISE EXCEPTION 'Teardown refused: canonical order history'; END IF;
 FOR r IN SELECT t.tgname,c.relname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
  JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname='public' AND t.tgname IN (
   'trg_guard_canonical_checkout_order_insert','trg_guard_canonical_checkout_order_update','trg_guard_canonical_checkout_order_delete',
   'trg_guard_video_access_canonical_order','trg_guard_enrollments_canonical_order','trg_guard_course_module_lesson_publication',
   'trg_guard_checkout_order_items_immutability','trg_guard_checkout_intents_immutability','trg_guard_checkout_intent_keys_immutability',
   'trg_guard_payment_invoices_immutability','trg_guard_module_access_grants_integrity',
   'trg_guard_checkout_settlement_events_immutability','trg_guard_checkout_gateway_accounts_immutability') LOOP
  EXECUTE format('DROP TRIGGER %I ON public.%I RESTRICT',r.tgname,r.relname);
 END LOOP;
 -- Only exact new names; restrict dependencies instead of silently cascading.
 FOR r IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace
  WHERE s.nspname='public' AND p.proname IN ('settle_duitku_invoice_v1','record_duitku_invoice_result_v1',
   'prepare_duitku_invoice_v1','create_checkout_intent_v1','assert_canonical_checkout_scope_v1',
   'duitku_invoice_binding_v1','compute_canonical_checkout_scope_v1','lock_checkout_buyer_v1',
   'guard_canonical_checkout_order_insert','guard_canonical_checkout_order_update','guard_canonical_checkout_order_delete',
   'guard_video_access_canonical_order','guard_enrollments_canonical_order','guard_course_module_lesson_publication',
   'guard_checkout_order_items_immutability','guard_checkout_intents_immutability','guard_checkout_intent_keys_immutability',
   'guard_payment_invoices_immutability','guard_module_access_grants_integrity',
   'guard_checkout_settlement_events_immutability','guard_checkout_gateway_accounts_immutability') LOOP
  EXECUTE format('DROP FUNCTION public.%I(%s) RESTRICT',r.proname,pg_get_function_identity_arguments(r.oid));
 END LOOP;
END $$;
ALTER TABLE public.checkout_orders DROP COLUMN order_kind, DROP COLUMN scope_hash, DROP COLUMN intent_id;
DROP TABLE public.notification_outbox RESTRICT;
DROP TABLE public.checkout_settlement_events RESTRICT;
DROP TABLE public.checkout_bundle_grants RESTRICT;
DROP TABLE public.module_access_grants RESTRICT;
DROP TABLE public.payment_invoices RESTRICT;
DROP TABLE public.checkout_order_items RESTRICT;
DROP TABLE public.checkout_intent_keys RESTRICT;
DROP TABLE public.checkout_intents RESTRICT;
DROP TABLE public.course_module_lessons RESTRICT;
DROP TABLE public.course_modules RESTRICT;
DROP TABLE public.checkout_gateway_accounts RESTRICT;
-- Baseline metadata comparison proves restoration of old footprint, not only a
-- set of successful DROP statements. Any mismatch rolls the teardown back.
SET LOCAL search_path = "$user", public;
\ir 03_preflight.sql
COMMIT;
