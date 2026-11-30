\set ON_ERROR_STOP on
-- Synthetic data only. Real captured apply_midtrans_core_observation_v3 + guards settle real Core v3 purchases.
INSERT INTO public.users(id,email,full_name,role) VALUES
 ('a0000000-0000-0000-0000-000000000001','va1@invalid.test','VA1',NULL),('a0000000-0000-0000-0000-000000000002','va2@invalid.test','VA2',NULL),
 ('a0000000-0000-0000-0000-000000000003','va3@invalid.test','VA3',NULL),('a0000000-0000-0000-0000-000000000004','va4@invalid.test','VA4',NULL),
 ('a0000000-0000-0000-0000-000000000005','va5@invalid.test','VA5',NULL),('a0000000-0000-0000-0000-000000000006','va6@invalid.test','VA6',NULL);
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES('20000000-0000-0000-0000-0000000000a1','va-prog','VA Program','VA');
INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price) VALUES
 ('20000000-0000-0000-0000-0000000000a1','expert','VA Expert',300000),('20000000-0000-0000-0000-0000000000a1','complete','VA Complete',550000);
INSERT INTO public.course_modules(id,program_id,title,price_idr,is_published,sort_order) VALUES
 ('30000000-0000-0000-0000-0000000000a1','20000000-0000-0000-0000-0000000000a1','VA M1',100000,true,1),
 ('30000000-0000-0000-0000-0000000000a2','20000000-0000-0000-0000-0000000000a1','VA M2',110000,true,2);
INSERT INTO public.checkout_midtrans_core_approval_v3(gateway_account_id,channel_code,config_identity,enabled,evidence,approval_expires_at)
VALUES ('40000000-0000-0000-0000-000000000002','gopay','midtrans-sandbox-core-v3:'||repeat('a',64),true,'LOCAL_DUMMY_NOT_APPROVAL',clock_timestamp()+interval '1 hour');
GRANT USAGE ON SCHEMA test TO anon,authenticated,service_role;

CREATE FUNCTION test.core_observation(p_binding jsonb,p_status text,p_digest text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('order_id',p_binding#>'{binding,order_id}','scope_hash',p_binding#>'{binding,scope_hash}',
    'merchant_order_id',p_binding#>'{binding,merchant_order_id}','merchant_code',p_binding#>'{binding,merchant_code}',
    'config_identity',p_binding#>'{binding,config_identity}','amount',p_binding#>'{binding,amount}',
    'currency','IDR','transaction_id',p_binding->'transaction_id','status',p_status,'payment_type',
      CASE p_binding#>>'{binding,channel_code}' WHEN 'bni_va' THEN 'bank_transfer' ELSE p_binding#>>'{binding,channel_code}' END,
    'observed_at',clock_timestamp(),'response_digest',p_digest);
$$;
-- One complete Core v3 purchase: buyer quote+intent, service prepare+charge record, authenticated settlement observation.
-- Returns the settled order id; never swallows an error.
CREATE FUNCTION test.buy(p_buyer uuid, p_kind text, p_tier text, p_modules uuid[], p_key text, p_tx uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE prog uuid:='20000000-0000-0000-0000-0000000000a1'; acct uuid:='40000000-0000-0000-0000-000000000002'; quote jsonb; ord uuid; b jsonb; res jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_buyer::text, true);
  SET LOCAL ROLE authenticated;
  quote := public.quote_midtrans_core_checkout_v3(prog, p_kind, p_tier, p_modules, acct, 'gopay');
  ord := (public.create_midtrans_core_intent_v3(prog, p_kind, p_tier, p_modules, acct, 'gopay', p_key, quote->>'quote_hash')->>'order_id')::uuid;
  RESET ROLE;
  SET LOCAL ROLE service_role;
  b := public.prepare_midtrans_core_invoice_v3(ord, 'mt3_'||ord, clock_timestamp()+interval '15 minutes', 'midtrans-sandbox-core-v3:'||repeat('a',64));
  PERFORM public.record_midtrans_core_charge_v3((b->>'invoice_id')::uuid, b->>'scope_hash', b->>'merchant_order_id', p_tx, repeat('1',64),
    jsonb_build_object('method','gopay','qrUrl','https://api.sandbox.midtrans.com/v2/gopay/'||p_tx||'/qr-code','appUrl',NULL));
  b := public.get_midtrans_core_invoice_binding_v3(ord);
  res := public.apply_midtrans_core_observation_v3((b#>>'{binding,invoice_id}')::uuid, test.core_observation(b,'settlement',repeat(substr(md5(p_key),1,1),64)));
  RESET ROLE;
  IF res->>'outcome' <> 'paid' THEN RAISE EXCEPTION 'settlement outcome %', res->>'outcome'; END IF;
  RETURN ord;
END $$;
GRANT EXECUTE ON FUNCTION test.core_observation(jsonb,text,text) TO service_role;
SELECT set_config('app.va_prog', '20000000-0000-0000-0000-0000000000a1', false);

-- ================= 1. config exists and ACL is admin-only
SELECT test.ok(to_regclass('public.video_access_duration_config') IS NOT NULL, 'config table exists');
SELECT test.ok(NOT has_table_privilege('anon','public.video_access_duration_config','SELECT'), 'anon has no access');
SELECT test.ok(NOT has_table_privilege('service_role','public.video_access_duration_config','INSERT,UPDATE,DELETE'), 'service_role cannot write config');
SELECT test.ok(NOT has_table_privilege('authenticated','public.video_access_grant_expiry','INSERT,UPDATE,DELETE'), 'nobody writes bundle expiry directly');
SELECT test.denied($q$SET LOCAL ROLE anon; INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES ('20000000-0000-0000-0000-0000000000a1','module',3)$q$, 'anon cannot write config');
SELECT test.denied($q$SELECT set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000001',true); SET LOCAL ROLE authenticated; INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES ('20000000-0000-0000-0000-0000000000a1','module',3)$q$, 'non-admin buyer cannot write config');
SELECT test.denied($q$SET LOCAL ROLE service_role; INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES ('20000000-0000-0000-0000-0000000000a1','module',3)$q$, 'service_role cannot write config');
SELECT test.denied($q$SELECT public.video_access_record_module_expiry_v1()$q$, 'trigger function is not callable as RPC');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SET ROLE authenticated;
INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES
  ('20000000-0000-0000-0000-0000000000a1','module',3),('20000000-0000-0000-0000-0000000000a1','expert',6);
RESET ROLE;
SELECT test.ok((SELECT count(*)=2 AND bool_and(updated_by='10000000-0000-0000-0000-000000000004') FROM public.video_access_duration_config), 'admin writes config and is stamped');
SELECT set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
SELECT count(*) AS seen FROM public.video_access_duration_config \gset
RESET ROLE;
SELECT test.ok(:'seen'::int = 0, 'non-admin buyer sees no config rows');
SELECT test.denied($q$INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES ('20000000-0000-0000-0000-0000000000a1','complete',0)$q$, 'zero months rejected');
SELECT test.denied($q$INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES ('20000000-0000-0000-0000-0000000000a1','junior',3)$q$, 'unknown package rejected');

-- ================= 2. new Core v3 purchases get the right expiry
SELECT test.buy('a0000000-0000-0000-0000-000000000001','modular','junior',ARRAY['30000000-0000-0000-0000-0000000000a1']::uuid[],'va-request-key-modular-1','a1111111-1111-4111-8111-111111111111') AS o_mod \gset
SELECT test.ok((SELECT e.duration_months=3 AND e.expires_at = ((i.payment_recorded_at AT TIME ZONE 'UTC') + interval '3 months') AT TIME ZONE 'UTC' AND e.paid_at=i.payment_recorded_at AND e.module_id='30000000-0000-0000-0000-0000000000a1'
  FROM public.video_access_grant_expiry e JOIN public.module_access_grants g ON g.id=e.grant_id AND e.grant_kind='module' JOIN public.payment_invoices i ON i.order_id=g.checkout_order_id WHERE g.checkout_order_id=:'o_mod'), 'Paket 1 module grant expires 3 months after verified payment');
SELECT test.ok((SELECT expires_at IS NULL FROM public.module_access_grants WHERE checkout_order_id=:'o_mod'), 'module_access_grants.expires_at stays NULL (canonical guard requires it)');
SELECT test.buy('a0000000-0000-0000-0000-000000000002','bundle','expert','{}'::uuid[],'va-request-key-expert-1','a2222222-2222-4222-8222-222222222222') AS o_exp \gset
SELECT test.ok((SELECT e.duration_months=6 AND e.expires_at = ((i.payment_recorded_at AT TIME ZONE 'UTC') + interval '6 months') AT TIME ZONE 'UTC' AND e.paid_at=i.payment_recorded_at
  FROM public.video_access_grant_expiry e JOIN public.checkout_bundle_grants g ON g.id=e.grant_id AND e.grant_kind='bundle' JOIN public.payment_invoices i ON i.order_id=g.order_id WHERE g.order_id=:'o_exp'), 'Paket 2 bundle expires 6 months after verified payment');
-- 3. unconfigured = forever (complete has no row)
SELECT test.buy('a0000000-0000-0000-0000-000000000003','bundle','complete','{}'::uuid[],'va-request-key-complete-1','a3333333-3333-4333-8333-333333333333') AS o_cmp \gset
SELECT test.ok((SELECT e.duration_months IS NULL AND e.expires_at IS NULL FROM public.video_access_grant_expiry e JOIN public.checkout_bundle_grants g ON g.id=e.grant_id AND e.grant_kind='bundle' WHERE g.order_id=:'o_cmp'), 'unconfigured package is forever, recorded explicitly');
SELECT test.ok((SELECT count(*)=0 FROM public.video_access_duration_errors), 'no errors on the happy path');

-- ================= 4. changing config never alters old grants; only new purchases
SELECT md5(string_agg(to_jsonb(g)::text, ',' ORDER BY g.grant_id)) AS mod_before FROM public.video_access_grant_expiry g WHERE g.order_id=:'o_mod' \gset
SELECT md5(string_agg(to_jsonb(e)::text, ',' ORDER BY e.grant_kind, e.grant_id)) AS bun_before FROM public.video_access_grant_expiry e \gset
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SET ROLE authenticated;
UPDATE public.video_access_duration_config SET months = 12 WHERE package='expert';
UPDATE public.video_access_duration_config SET months = 24 WHERE package='module';
INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES ('20000000-0000-0000-0000-0000000000a1','complete',9);
RESET ROLE;
SELECT test.ok((SELECT md5(string_agg(to_jsonb(g)::text, ',' ORDER BY g.grant_id)) FROM public.video_access_grant_expiry g WHERE g.order_id=:'o_mod') = :'mod_before', 'old module grant unchanged after config change');
SELECT test.ok((SELECT md5(string_agg(to_jsonb(e)::text, ',' ORDER BY e.grant_kind, e.grant_id)) FROM public.video_access_grant_expiry e) = :'bun_before', 'old bundle expiries unchanged after config change');
SELECT test.buy('a0000000-0000-0000-0000-000000000004','bundle','expert','{}'::uuid[],'va-request-key-expert-2','a4444444-4444-4444-8444-444444444444') AS o_exp2 \gset
SELECT test.ok((SELECT e.duration_months=12 FROM public.video_access_grant_expiry e JOIN public.checkout_bundle_grants g ON g.id=e.grant_id AND e.grant_kind='bundle' WHERE g.order_id=:'o_exp2'), 'new purchase uses the new duration');

-- ================= 5. settlement still succeeds when the config lookup is broken
ALTER TABLE public.video_access_duration_config RENAME TO video_access_duration_config_off;
SELECT test.buy('a0000000-0000-0000-0000-000000000005','modular','junior',ARRAY['30000000-0000-0000-0000-0000000000a2']::uuid[],'va-request-key-modular-bad','a5555555-5555-4555-8555-555555555555') AS o_bad_mod \gset
SELECT test.buy('a0000000-0000-0000-0000-000000000006','bundle','expert','{}'::uuid[],'va-request-key-expert-bad','a6666666-6666-4666-8666-666666666666') AS o_bad_bun \gset
ALTER TABLE public.video_access_duration_config_off RENAME TO video_access_duration_config;
SELECT test.ok((SELECT status='paid' AND payment_recorded FROM public.payment_invoices WHERE order_id=:'o_bad_mod'), 'module settlement paid despite config failure');
SELECT test.ok((SELECT status='paid' AND payment_recorded FROM public.payment_invoices WHERE order_id=:'o_bad_bun'), 'bundle settlement paid despite config failure');
SELECT test.ok((SELECT count(*)=1 FROM public.module_access_grants WHERE checkout_order_id=:'o_bad_mod') AND NOT EXISTS (SELECT FROM public.video_access_grant_expiry WHERE order_id=:'o_bad_mod'), 'module grant exists (no expiry record = forever) despite config failure');
SELECT test.ok((SELECT count(*)=1 FROM public.checkout_bundle_grants WHERE order_id=:'o_bad_bun'), 'bundle grant exists despite config failure');
SELECT test.ok((SELECT count(*)=2 AND bool_and(sqlstate='42P01') FROM public.video_access_duration_errors), 'both failures are logged for audit');

-- ================= 6. pre-existing rows untouched
SELECT test.ok((SELECT md5(coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.module_access_grants t WHERE t.checkout_order_id NOT IN (:'o_mod',:'o_bad_mod')), '') ||
  coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_bundle_grants t WHERE t.order_id NOT IN (:'o_exp',:'o_cmp',:'o_exp2',:'o_bad_bun')), ''))) = :'pre_rows', 'pre-existing grants are byte-identical');
SELECT test.ok((SELECT count(*)=4 FROM public.video_access_grant_expiry), 'only new grants have expiry records (no backfill)');
SELECT 'CASES_OK';
