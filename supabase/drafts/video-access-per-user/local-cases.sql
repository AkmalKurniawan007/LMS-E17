\set ON_ERROR_STOP on
-- Synthetic data only. Real captured Core v3 settlement + the installed duration triggers create the grants and expiry rows.
-- Admin 10000000-0000-0000-0000-000000000004 (persisted role 'admin') comes from the gateway fixture.
INSERT INTO public.users(id,email,full_name,role) VALUES
 ('a0000000-0000-0000-0000-000000000001','va1@invalid.test','VA1',NULL),('a0000000-0000-0000-0000-000000000002','va2@invalid.test','VA2',NULL),
 ('a0000000-0000-0000-0000-000000000003','va3@invalid.test','VA3',NULL),('a0000000-0000-0000-0000-000000000004','va4@invalid.test','VA4',NULL);
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES
 ('20000000-0000-0000-0000-0000000000a1','va-prog','VA Program','VA'),('20000000-0000-0000-0000-0000000000a2','va-prog2','VA Program 2','VB');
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
-- Passes only if the statement fails with exactly this SQLSTATE.
CREATE FUNCTION test.denied_state(stmt text, st text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN got := SQLSTATE; RAISE NOTICE 'DENIED %: % [%]', label, SQLERRM, SQLSTATE; END;
  PERFORM test.ok(got = st, label || ' (expected ' || st || ', got ' || coalesce(got, 'success') || ')'); END $$;
\set P1 '20000000-0000-0000-0000-0000000000a1'
\set P2 '20000000-0000-0000-0000-0000000000a2'
\set ADMIN '10000000-0000-0000-0000-000000000004'
\set SETF 'public.admin_set_video_access_expiry_v1'
\set LISTF 'public.admin_list_video_access_buyers_v1'

-- ================= 0. fixtures: the installed duration feature records the grant-time expiry
INSERT INTO public.video_access_duration_config(program_id,package,months) VALUES (:'P1','module',3),(:'P1','expert',6);
SELECT test.buy('a0000000-0000-0000-0000-000000000001','modular','junior',ARRAY['30000000-0000-0000-0000-0000000000a1']::uuid[],'vp-request-key-mod-1','b1111111-1111-4111-8111-111111111111') AS o_mod \gset
SELECT test.buy('a0000000-0000-0000-0000-000000000002','bundle','expert','{}'::uuid[],'vp-request-key-exp-1','b2222222-2222-4222-8222-222222222222') AS o_exp \gset
SELECT test.buy('a0000000-0000-0000-0000-000000000003','bundle','complete','{}'::uuid[],'vp-request-key-cmp-1','b3333333-3333-4333-8333-333333333333') AS o_cmp \gset
SELECT test.buy('a0000000-0000-0000-0000-000000000004','modular','junior',ARRAY['30000000-0000-0000-0000-0000000000a2']::uuid[],'vp-request-key-mod-2','b4444444-4444-4444-8444-444444444444') AS o_mod2 \gset
SELECT id AS g_mod FROM public.module_access_grants WHERE checkout_order_id=:'o_mod' \gset
SELECT id AS g_mod2 FROM public.module_access_grants WHERE checkout_order_id=:'o_mod2' \gset
SELECT id AS g_exp FROM public.checkout_bundle_grants WHERE order_id=:'o_exp' \gset
SELECT id AS g_cmp FROM public.checkout_bundle_grants WHERE order_id=:'o_cmp' \gset
SELECT test.ok((SELECT count(*)=4 FROM public.video_access_grant_expiry), 'four grants have grant-time expiry rows');
-- Simulate a pre-feature grant: no expiry record at all (reads as forever).
DELETE FROM public.video_access_grant_expiry WHERE grant_kind='module' AND grant_id=:'g_mod2';
SELECT paid_at AS paid_mod, expires_at AS exp_mod_before FROM public.video_access_grant_expiry WHERE grant_kind='module' AND grant_id=:'g_mod' \gset
SELECT md5(coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.module_access_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_bundle_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.payment_invoices t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_orders t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_settlement_events t), '')) AS pay_before \gset
SELECT md5(string_agg(to_jsonb(t)::text, ',' ORDER BY t.package)) AS cfg_before FROM public.video_access_duration_config t \gset

-- ================= 1. ACL: admin only; anon / non-admin / service_role / no session denied
SELECT test.ok(to_regprocedure('public.admin_set_video_access_expiry_v1(uuid,text,uuid,text,integer)') IS NOT NULL AND to_regprocedure('public.admin_list_video_access_buyers_v1(uuid)') IS NOT NULL, 'both RPCs exist');
SELECT test.ok(NOT has_function_privilege('anon','public.admin_set_video_access_expiry_v1(uuid,text,uuid,text,integer)','EXECUTE') AND NOT has_function_privilege('anon','public.admin_list_video_access_buyers_v1(uuid)','EXECUTE'), 'anon has no EXECUTE');
SELECT test.ok(NOT has_function_privilege('service_role','public.admin_set_video_access_expiry_v1(uuid,text,uuid,text,integer)','EXECUTE') AND NOT has_function_privilege('service_role','public.admin_list_video_access_buyers_v1(uuid)','EXECUTE'), 'service_role has no EXECUTE');
SELECT test.ok((SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.admin_set_video_access_expiry_v1(uuid,text,uuid,text,integer)'::regprocedure), 'write RPC is SECURITY DEFINER with empty search_path');
SELECT test.ok((SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid='public.admin_list_video_access_buyers_v1(uuid)'::regprocedure), 'read RPC is SECURITY DEFINER with empty search_path');
SELECT test.ok(NOT has_table_privilege('authenticated','public.video_access_override_audit','INSERT') AND NOT has_table_privilege('authenticated','public.video_access_override_audit','UPDATE') AND NOT has_table_privilege('authenticated','public.video_access_override_audit','DELETE') AND NOT has_table_privilege('anon','public.video_access_override_audit','SELECT') AND NOT has_table_privilege('service_role','public.video_access_override_audit','INSERT'), 'audit table is append-only through the RPC');
SELECT test.denied_state(format($q$SET LOCAL ROLE anon; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod'), '42501', 'anon cannot call the write RPC');
SELECT test.denied_state(format($q$SET LOCAL ROLE anon; SELECT * FROM %s(%L)$q$, :'LISTF', :'P1'), '42501', 'anon cannot call the read RPC');
SELECT test.denied_state(format($q$SELECT set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000001',true); SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod'), '42501', 'non-admin buyer (even the owner) cannot override');
SELECT test.denied_state(format($q$SELECT set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000001',true); SET LOCAL ROLE authenticated; SELECT * FROM %s(%L)$q$, :'LISTF', :'P1'), '42501', 'non-admin buyer cannot list buyers');
SELECT test.denied_state(format($q$SELECT set_config('request.jwt.claim.sub','',true); SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod'), '42501', 'authenticated without a user id is refused');
SELECT test.denied_state(format($q$SET LOCAL ROLE service_role; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod'), '42501', 'service_role cannot override');
-- a mentor (persisted role) is not an admin either
INSERT INTO public.users(id,email,full_name,role) VALUES ('a0000000-0000-0000-0000-0000000000e1','mentor@invalid.test','Mentor','mentor');
SELECT test.denied_state(format($q$SELECT set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-0000000000e1',true); SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod'), '42501', 'mentor cannot override');
SELECT test.ok((SELECT count(*)=0 FROM public.video_access_override_audit), 'no audit rows after denied attempts');
SELECT test.ok((SELECT count(*)=0 FROM public.video_access_grant_expiry e WHERE e.grant_id=:'g_mod' AND e.expires_at IS DISTINCT FROM :'exp_mod_before'::timestamptz), 'denied attempts changed nothing');

-- ================= 2. read RPC: exact projection, admin only, per program
SELECT test.ok((SELECT string_agg(a, ',' ORDER BY ord) FROM pg_proc p, unnest(p.proargnames) WITH ORDINALITY u(a, ord) WHERE p.oid='public.admin_list_video_access_buyers_v1(uuid)'::regprocedure)
  = 'p_program_id,grant_kind,grant_id,user_id,full_name,email,package,module_title,paid_at,duration_months,expires_at,has_expiry_row', 'read RPC returns only the admin-tab fields');
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
SELECT count(*) AS n_list FROM public.admin_list_video_access_buyers_v1(:'P1') \gset
SELECT count(*) AS n_list2 FROM public.admin_list_video_access_buyers_v1(:'P2') \gset
SELECT l.paid_at = i.payment_recorded_at AND l.module_title='VA M1' AND l.package='module' AND l.email='va1@invalid.test' AND l.full_name='VA1' AND l.duration_months=3 AND l.expires_at=:'exp_mod_before'::timestamptz AND l.has_expiry_row AS row_ok
  FROM public.admin_list_video_access_buyers_v1(:'P1') l JOIN public.payment_invoices i ON i.order_id=:'o_mod' WHERE l.grant_id=:'g_mod' \gset
SELECT bool_and(NOT has_expiry_row AND expires_at IS NULL AND package='module' AND module_title='VA M2') AS pre_ok FROM public.admin_list_video_access_buyers_v1(:'P1') WHERE grant_id=:'g_mod2' \gset
SELECT bool_and(package='expert' AND module_title IS NULL AND grant_kind='bundle' AND duration_months=6) AS exp_ok FROM public.admin_list_video_access_buyers_v1(:'P1') WHERE grant_id=:'g_exp' \gset
RESET ROLE;
SELECT test.ok(:'n_list'::int=4, 'admin lists all four buyers of the program');
SELECT test.ok(:'n_list2'::int=0, 'a program without grants lists nobody');
SELECT test.ok(:'row_ok'::boolean, 'module row: name, email, module, paid time and current expiry are correct');
SELECT test.ok(:'pre_ok'::boolean, 'grant without an expiry record is listed as has_expiry_row=false (forever)');
SELECT test.ok(:'exp_ok'::boolean, 'bundle row maps package and duration');

-- ================= 3. overrides
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
-- 3a. months from the original paid time (3 -> 10 months)
SELECT :SETF(:'P1','module',:'g_mod','months_from_paid',10) AS r_a \gset
RESET ROLE;
SELECT test.ok((SELECT e.duration_months=10 AND e.expires_at=((:'paid_mod'::timestamptz AT TIME ZONE 'UTC') + interval '10 months') AT TIME ZONE 'UTC' AND e.paid_at=:'paid_mod'::timestamptz
  FROM public.video_access_grant_expiry e WHERE e.grant_kind='module' AND e.grant_id=:'g_mod'), 'months_from_paid: paid time + 10 months');
SELECT test.ok((:'r_a'::jsonb->>'expires_at')::timestamptz = (SELECT expires_at FROM public.video_access_grant_expiry WHERE grant_id=:'g_mod'), 'RPC returns the stored expiry');
-- 3b. months from now (expert 6 -> 2 months)
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
SELECT :SETF(:'P1','bundle',:'g_exp','months_from_now',2);
RESET ROLE;
SELECT test.ok((SELECT e.duration_months=2 AND e.expires_at BETWEEN clock_timestamp() + interval '2 months' - interval '1 minute' AND clock_timestamp() + interval '2 months' + interval '1 minute'
  FROM public.video_access_grant_expiry e WHERE e.grant_kind='bundle' AND e.grant_id=:'g_exp'), 'months_from_now: now + 2 months');
-- 3c. forever
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
SELECT :SETF(:'P1','module',:'g_mod','forever',NULL);
RESET ROLE;
SELECT test.ok((SELECT e.duration_months IS NULL AND e.expires_at IS NULL FROM public.video_access_grant_expiry e WHERE e.grant_kind='module' AND e.grant_id=:'g_mod'), 'forever: NULL expiry, NULL duration');
-- 3d. restore access after expiry
UPDATE public.video_access_grant_expiry SET expires_at = now() - interval '1 day' WHERE grant_kind='bundle' AND grant_id=:'g_exp';
SELECT test.ok((SELECT expires_at <= now() FROM public.video_access_grant_expiry WHERE grant_id=:'g_exp'), 'precondition: grant is expired');
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
SELECT :SETF(:'P1','bundle',:'g_exp','months_from_now',1);
RESET ROLE;
SELECT test.ok((SELECT expires_at > now() + interval '27 days' FROM public.video_access_grant_expiry WHERE grant_id=:'g_exp'), 'an expired grant is restored by months_from_now');
-- 3e. grant with no expiry record: row is created from the grant itself
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
SELECT :SETF(:'P1','module',:'g_mod2','months_from_paid',5);
RESET ROLE;
SELECT test.ok((SELECT e.order_id=:'o_mod2' AND e.user_id='a0000000-0000-0000-0000-000000000004' AND e.program_id=:'P1' AND e.module_id='30000000-0000-0000-0000-0000000000a2' AND e.package='module'
    AND e.paid_at=i.payment_recorded_at AND e.duration_months=5 AND e.expires_at=((i.payment_recorded_at AT TIME ZONE 'UTC') + interval '5 months') AT TIME ZONE 'UTC'
  FROM public.video_access_grant_expiry e JOIN public.payment_invoices i ON i.order_id=:'o_mod2' WHERE e.grant_kind='module' AND e.grant_id=:'g_mod2'), 'missing expiry row is created with the grant identity and verified paid time');
-- 3f. complete (was forever) gets a limit; package comes from the grant tier
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
SELECT :SETF(:'P1','bundle',:'g_cmp','months_from_paid',4);
RESET ROLE;
SELECT test.ok((SELECT e.package='complete' AND e.duration_months=4 AND e.expires_at IS NOT NULL FROM public.video_access_grant_expiry e WHERE e.grant_id=:'g_cmp'), 'forever grant can be limited; package=complete');
SELECT test.ok((SELECT count(*)=4 FROM public.video_access_grant_expiry), 'still exactly one expiry row per grant');

-- ================= 4. readers see overrides immediately (the exact select the readers run, under the buyer RLS)
SELECT set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
SELECT count(*) AS own_n, bool_and(expires_at > now() + interval '27 days') AS own_future FROM public.video_access_grant_expiry WHERE user_id='a0000000-0000-0000-0000-000000000002' AND program_id=:'P1' \gset
SELECT count(*) AS other_n FROM public.video_access_grant_expiry WHERE user_id='a0000000-0000-0000-0000-000000000001' \gset
RESET ROLE;
SELECT test.ok(:'own_n'::int=1 AND :'own_future'::boolean, 'buyer reads the restored expiry on the next query');
SELECT test.ok(:'other_n'::int=0, 'buyer cannot read another buyer expiry');

-- ================= 5. rejections (each leaves the audit count unchanged)
SELECT count(*) AS audit_n FROM public.video_access_override_audit \gset
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P2', :'g_mod'), 'P0002', 'module grant of another program is rejected');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'bundle',%L,'forever',NULL)$q$, :'SETF', :'P2', :'g_exp'), 'P0002', 'bundle grant of another program is rejected');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module','99999999-9999-4999-8999-999999999999','forever',NULL)$q$, :'SETF', :'P1'), 'P0002', 'unknown grant is rejected');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'bundle',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod'), 'P0002', 'module grant id with kind=bundle is rejected');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_exp'), 'P0002', 'bundle grant id with kind=module is rejected');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'video_access',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod'), '22023', 'unknown kind');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'yearly',3)$q$, :'SETF', :'P1', :'g_mod'), '22023', 'unknown mode');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'months_from_now',0)$q$, :'SETF', :'P1', :'g_mod'), '22023', '0 months');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'months_from_now',121)$q$, :'SETF', :'P1', :'g_mod'), '22023', '121 months');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'months_from_paid',-2)$q$, :'SETF', :'P1', :'g_mod'), '22023', 'negative months');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'months_from_paid',NULL)$q$, :'SETF', :'P1', :'g_mod'), '22023', 'months required');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'forever',6)$q$, :'SETF', :'P1', :'g_mod'), '22023', 'forever must not carry months');
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(NULL,'module',%L,'forever',NULL)$q$, :'SETF', :'g_mod'), '22023', 'NULL program');
-- an inactive module grant is not a live right
UPDATE public.module_access_grants SET is_active=false WHERE id=:'g_mod2';
SELECT test.denied_state(format($q$SET LOCAL ROLE authenticated; SELECT %s(%L,'module',%L,'forever',NULL)$q$, :'SETF', :'P1', :'g_mod2'), 'P0002', 'inactive module grant is rejected');
UPDATE public.module_access_grants SET is_active=true WHERE id=:'g_mod2';
SELECT test.ok((SELECT count(*)=:'audit_n'::int FROM public.video_access_override_audit), 'rejected calls wrote no audit rows');

-- ================= 6. audit: who, when, old, new
SELECT test.ok((SELECT count(*)=6 FROM public.video_access_override_audit), 'six successful overrides => six audit rows');
SELECT test.ok((SELECT bool_and(admin_id=:'ADMIN'::uuid AND occurred_at > now() - interval '1 hour') FROM public.video_access_override_audit), 'audit records admin and time');
SELECT test.ok((SELECT a.mode='months_from_paid' AND a.months=10 AND a.old_row_existed AND a.old_duration_months=3 AND a.old_expires_at=:'exp_mod_before'::timestamptz AND a.new_duration_months=10
   AND a.new_expires_at=((:'paid_mod'::timestamptz AT TIME ZONE 'UTC') + interval '10 months') AT TIME ZONE 'UTC' AND a.user_id='a0000000-0000-0000-0000-000000000001' AND a.program_id=:'P1'
  FROM public.video_access_override_audit a WHERE a.grant_id=:'g_mod' ORDER BY a.id LIMIT 1), 'audit keeps old and new value of the first override');
SELECT test.ok((SELECT a.mode='forever' AND a.new_expires_at IS NULL AND a.new_duration_months IS NULL AND a.old_duration_months=10 FROM public.video_access_override_audit a WHERE a.grant_id=:'g_mod' ORDER BY a.id DESC LIMIT 1), 'forever override audited with the previous 10-month value');
SELECT test.ok((SELECT a.old_row_existed=false AND a.old_expires_at IS NULL AND a.mode='months_from_paid' FROM public.video_access_override_audit a WHERE a.grant_id=:'g_mod2'), 'override of a record-less grant is audited as old_row_existed=false');
SELECT set_config('request.jwt.claim.sub',:'ADMIN',false);
SET ROLE authenticated;
SELECT count(*) AS audit_admin_n FROM public.video_access_override_audit \gset
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
SELECT count(*) AS audit_buyer_n FROM public.video_access_override_audit \gset
RESET ROLE;
SELECT test.ok(:'audit_admin_n'::int=6 AND :'audit_buyer_n'::int=0, 'only admin can read the audit');

-- ================= 7. payment and grant rows are never touched; config untouched
SELECT test.ok((SELECT md5(coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.module_access_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_bundle_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.payment_invoices t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_orders t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_settlement_events t), '')) = :'pay_before'), 'payment, order, settlement and grant rows are byte-identical');
SELECT test.ok((SELECT md5(string_agg(to_jsonb(t)::text, ',' ORDER BY t.package)) FROM public.video_access_duration_config t) = :'cfg_before', 'package defaults are untouched');
SELECT test.ok((SELECT count(*)=0 FROM public.video_access_duration_errors), 'no duration errors');
SELECT 'CASES_OK';
