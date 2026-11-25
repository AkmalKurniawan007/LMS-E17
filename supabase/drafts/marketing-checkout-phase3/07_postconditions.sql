-- Prospective engine postconditions; this script has NOT been executed here.
DO $$
DECLARE
  n text;
  r record;
  f oid;
  role_name text;
BEGIN
  FOREACH n IN ARRAY ARRAY['course_modules','course_module_lessons','checkout_gateway_accounts',
    'checkout_intents','checkout_intent_keys','checkout_order_items','payment_invoices',
    'module_access_grants','checkout_bundle_grants','checkout_settlement_events','notification_outbox'] LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace s ON s.oid=c.relnamespace
      WHERE s.nspname='public' AND c.relname=n AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
        AND pg_catalog.pg_get_userbyid(c.relowner)='postgres') THEN RAISE EXCEPTION 'Table footprint mismatch: %',n; END IF;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF pg_catalog.has_table_privilege(role_name,'public.'||n,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      THEN RAISE EXCEPTION 'Unexpected direct mutation privilege: %/%',role_name,n; END IF;
    END LOOP;
  END LOOP;
  IF pg_catalog.has_column_privilege('anon','public.course_module_lessons','video_url','SELECT') OR
    pg_catalog.has_column_privilege('authenticated','public.course_module_lessons','video_url','SELECT')
  THEN RAISE EXCEPTION 'Paid video column exposed'; END IF;
  FOR r IN SELECT * FROM (VALUES
    ('lock_checkout_buyer_v1','uuid','private'),
    ('compute_canonical_checkout_scope_v1','uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb','private'),
    ('assert_canonical_checkout_scope_v1','uuid','private'),('duitku_invoice_binding_v1','uuid','private'),
    ('create_checkout_intent_v1','uuid,text,text,uuid[],text,text,text,uuid','buyer'),
    ('prepare_duitku_invoice_v1','uuid,text,text,uuid,timestamptz','service'),
    ('record_duitku_invoice_result_v1','uuid,jsonb,text,text,jsonb','service'),
    ('settle_duitku_invoice_v1','uuid,uuid,text,text,bigint,text,text,text,text,text','service'),
    ('guard_canonical_checkout_order_insert','','private'),('guard_canonical_checkout_order_update','','private'),
    ('guard_canonical_checkout_order_delete','','private'),('guard_video_access_canonical_order','','private'),
    ('guard_enrollments_canonical_order','','private'),('guard_course_module_lesson_publication','','private'),
    ('guard_checkout_order_items_immutability','','private'),('guard_checkout_intents_immutability','','private'),
    ('guard_checkout_intent_keys_immutability','','private'),('guard_payment_invoices_immutability','','private'),
    ('guard_module_access_grants_integrity','','private'),('guard_checkout_settlement_events_immutability','','private'),
    ('guard_checkout_gateway_accounts_immutability','','private')
  ) AS x(name,args,authority) LOOP
    f:=pg_catalog.to_regprocedure('public.'||r.name||'('||r.args||')');
    IF f IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=f
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres' AND p.proconfig=ARRAY['search_path=""']) OR
      (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace s ON s.oid=p.pronamespace
        WHERE s.nspname='public' AND p.proname=r.name) <> 1
    THEN RAISE EXCEPTION 'Exact function signature/owner/config mismatch: %',r.name; END IF;
    IF pg_catalog.has_function_privilege('anon',f,'EXECUTE') OR
      pg_catalog.has_function_privilege('authenticated',f,'EXECUTE') IS DISTINCT FROM (r.authority='buyer') OR
      pg_catalog.has_function_privilege('service_role',f,'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer','service')) OR
      EXISTS(SELECT 1 FROM pg_catalog.pg_proc p,
        LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE p.oid=f AND a.grantee=0 AND a.privilege_type='EXECUTE')
    THEN RAISE EXCEPTION 'Effective EXECUTE/PUBLIC ACL mismatch: %',r.name; END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
    ('checkout_orders','guard_canonical_checkout_order_insert',7),
    ('checkout_orders','guard_canonical_checkout_order_update',19),
    ('checkout_orders','guard_canonical_checkout_order_delete',11),
    ('video_access','guard_video_access_canonical_order',31),
    ('enrollments','guard_enrollments_canonical_order',31),
    ('course_module_lessons','guard_course_module_lesson_publication',23),
    ('checkout_order_items','guard_checkout_order_items_immutability',27),
    ('checkout_intents','guard_checkout_intents_immutability',27),
    ('checkout_intent_keys','guard_checkout_intent_keys_immutability',27),
    ('payment_invoices','guard_payment_invoices_immutability',27),
    ('module_access_grants','guard_module_access_grants_integrity',31),
    ('checkout_settlement_events','guard_checkout_settlement_events_immutability',27),
    ('checkout_gateway_accounts','guard_checkout_gateway_accounts_immutability',27)
  ) AS x(rel,fn,bits) LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t WHERE
      t.tgrelid=pg_catalog.to_regclass('public.'||r.rel) AND t.tgname='trg_'||r.fn AND
      t.tgfoid=pg_catalog.to_regprocedure('public.'||r.fn||'()') AND t.tgenabled='O' AND t.tgtype=r.bits)
    THEN RAISE EXCEPTION 'Trigger attachment/enabled/event mismatch: %',r.fn; END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.checkout_intents'::regclass
    AND conname='fk_checkout_intents_expected_order' AND convalidated AND condeferrable AND condeferred) OR
    NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.payment_invoices'::regclass
      AND conname='payment_invoices_recorded_consistency' AND convalidated)
  THEN RAISE EXCEPTION 'Canonical integrity constraints absent'; END IF;
END $$;
