-- Read-only gate against the captured production definitions and ACLs. Run as postgres.
BEGIN READ ONLY;
SET LOCAL search_path = '';
DO $preflight$
DECLARE r record;
BEGIN
  IF to_regprocedure('public.list_midtrans_core_reconcile_candidates_v3(uuid,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'Core sweep RPC already exists';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint)', 'c1ed7c532412a6414c503b0dce5cd61b'),
    ('public.get_midtrans_core_invoice_binding_v3(uuid)', '55a30228793b9b9447c6ec9183dc1deb'),
    ('public.prepare_midtrans_core_invoice_v3(uuid,text,timestamp with time zone,text)', '71cffda2e9b70963d80bd6336bd59ec2'),
    ('public.record_midtrans_core_charge_v3(uuid,text,text,uuid,text,jsonb)', 'e19551b5a3fa0156da5833832b499502'),
    ('public.apply_midtrans_core_observation_v3(uuid,jsonb)', '8acb7652b778111f1e0afbccb002a6e4')
  ) AS expected(signature, digest) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(r.signature)
                   AND md5(pg_get_functiondef(p.oid)) = r.digest AND pg_get_userbyid(p.proowner) = 'postgres'
                   AND p.proacl::text = '{postgres=X/postgres,service_role=X/postgres}') THEN
      RAISE EXCEPTION 'Core sweep dependency changed: %', r.signature;
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
    ('checkout_midtrans_core_approval_v3', 'id:uuid:NO, gateway_account_id:uuid:NO, channel_code:text:NO, config_identity:text:NO, enabled:boolean:NO, evidence:text:NO, created_at:timestamp with time zone:NO, approval_expires_at:timestamp with time zone:NO'),
    ('checkout_midtrans_core_charge_v3', 'invoice_id:uuid:NO, gateway_account_id:uuid:NO, provider_transaction_id:uuid:NO, response_digest:text:NO, instructions:jsonb:YES, recorded_at:timestamp with time zone:NO'),
    ('checkout_midtrans_core_events_v3', 'invoice_id:uuid:NO, event_type:text:NO, recorded_at:timestamp with time zone:NO'),
    ('checkout_midtrans_core_intent_v3', 'intent_id:uuid:NO, approval_id:uuid:NO, quote:jsonb:NO')
  ) AS expected(table_name, columns) LOOP
    IF (SELECT string_agg(c.column_name || ':' || c.data_type || ':' || c.is_nullable, ', ' ORDER BY c.ordinal_position)
        FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = r.table_name) IS DISTINCT FROM r.columns THEN
      RAISE EXCEPTION 'Core sweep columns changed: %', r.table_name;
    END IF;
  END LOOP;
  -- The shared v2 tables were not in the Core column capture; check the selector's required columns by type.
  FOR r IN SELECT * FROM (VALUES
    ('payment_invoices', 'id order_id user_id gateway_account_id', 'uuid'),
    ('payment_invoices', 'scope_hash merchant_order_id merchant_code environment channel_code payment_method currency status', 'text'),
    ('payment_invoices', 'created_at expires_at', 'timestamp with time zone'),
    ('payment_invoices', 'payment_recorded', 'boolean'),
    ('checkout_gateway_accounts', 'id', 'uuid'),
    ('checkout_gateway_accounts', 'provider environment merchant_code', 'text'),
    ('checkout_orders', 'id user_id intent_id', 'uuid'),
    ('checkout_orders', 'scope_hash payment_method status', 'text'),
    ('checkout_intents', 'id expected_order_id gateway_account_id', 'uuid'),
    ('checkout_intents', 'scope_hash payment_method status environment channel_code merchant_code currency', 'text')
  ) AS expected(table_name, columns, data_type) LOOP
    IF EXISTS (SELECT 1 FROM unnest(string_to_array(r.columns, ' ')) AS e(name) WHERE NOT EXISTS (
        SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'public'
          AND c.table_name = r.table_name AND c.column_name = e.name AND c.data_type = r.data_type)) THEN
      RAISE EXCEPTION 'Shared sweep columns changed: %', r.table_name;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'payment_invoices'
                 AND column_name = 'contract_version' AND data_type IN ('smallint', 'integer', 'bigint')) THEN
    RAISE EXCEPTION 'Invoice contract version type changed';
  END IF;
END
$preflight$;
COMMIT;
