-- Disposable PG17 only: synthetic catalogue, buyers, account and approvals.
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES('20000000-0000-0000-0000-000000000002','dummy-native','DUMMY Native','DUMMY');
INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price) VALUES('20000000-0000-0000-0000-000000000002','expert','DUMMY Expert',310000);
INSERT INTO public.course_modules(id,program_id,title,price_idr,is_published) VALUES('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','DUMMY Native module',125000,true);
INSERT INTO public.checkout_midtrans_core_approval_v3(gateway_account_id,channel_code,config_identity,enabled,evidence,approval_expires_at)
VALUES ('40000000-0000-0000-0000-000000000002','gopay','midtrans-sandbox-core-v3:'||repeat('a',64),true,'LOCAL_DUMMY_NOT_APPROVAL',clock_timestamp()+interval '1 hour');
\set program '20000000-0000-0000-0000-000000000002'
\set account '40000000-0000-0000-0000-000000000002'
\set snap '40000000-0000-0000-0000-000000000001'
\set buyer '10000000-0000-0000-0000-000000000002'
\set other '10000000-0000-0000-0000-000000000001'
\set module '30000000-0000-0000-0000-000000000002'
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',:'buyer',false);
SELECT public.quote_midtrans_core_checkout_v3(:'program','bundle','expert','{}',:'account','qris') AS qr \gset
SELECT public.quote_midtrans_core_checkout_v3(:'program','bundle','expert','{}',:'account','gopay') AS go \gset
SELECT test.ok((:'qr'::jsonb->>'amount')::int=310000 AND :'qr'::jsonb->>'quote_hash'<>:'go'::jsonb->>'quote_hash','DB price and channel-bound quote');
SELECT test.ok(NOT(:'qr'::jsonb ?| ARRAY['approval_id','config_identity','gateway_account_id','user_id','source']),'quote does not expose internal identifiers, configuration fingerprint, or credit proof');
SELECT test.denied(format('SELECT public.quote_midtrans_core_checkout_v3(%L,%L,%L,%L,%L,%L)',:'program','bundle','expert','{}',:'account','bni_va'),'disabled BNI cannot be quoted');
SELECT test.denied(format('SELECT public.create_midtrans_core_intent_v3(%L,%L,%L,%L,%L,%L,%L,%L)',:'program','bundle','expert','{}',:'account','gopay','dummy-bad-channel-key',:'qr'::jsonb->>'quote_hash'),'QR quote cannot start GoPay');
SELECT public.create_midtrans_core_intent_v3(:'program','bundle','expert','{}',:'account','qris','dummy-native-first-key',:'qr'::jsonb->>'quote_hash') AS intent \gset
SELECT test.ok((:'intent'::jsonb->>'amount')::int=310000 AND :'intent'::jsonb->>'channel_code'='qris' AND NOT (:'intent'::jsonb->>'is_idempotent_replay')::boolean,'first request creates exact canonical QR order');
SELECT test.ok((public.create_midtrans_core_intent_v3(:'program','bundle','expert','{}',:'account','qris','dummy-native-first-key',:'qr'::jsonb->>'quote_hash')->>'order_id')=:'intent'::jsonb->>'order_id','repeat request resolves same order');
SELECT test.denied(format('SELECT public.create_midtrans_core_intent_v3(%L,%L,%L,%L,%L,%L,%L,%L)',:'program','bundle','expert','{}',:'account','gopay','dummy-native-other-key',:'go'::jsonb->>'quote_hash'),'one pending order despite distinct request and method');
SELECT test.denied(format('SELECT public.create_midtrans_checkout_intent_v2(%L,%L,%L,%L,%L,%L,public.quote_midtrans_checkout_v2(%L,%L,%L,%L)->>''quote_hash'')',:'program','bundle','expert','{}','dummy-snap-after-native',:'snap',:'program','bundle','expert','{}'),'new Snap cannot bypass pending Core');
SELECT test.ok((public.get_midtrans_core_checkout_v3((:'intent'::jsonb->>'order_id')::uuid)->>'channel_code')='qris','owner sees recorded method');
SELECT set_config('request.jwt.claim.sub',:'other',false);
SELECT test.denied(format('SELECT public.get_midtrans_core_checkout_v3(%L)',:'intent'::jsonb->>'order_id'),'another buyer cannot read Core');
RESET ROLE;
SELECT test.denied(format('INSERT INTO public.checkout_orders(user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status) VALUES(%L,%L,''DUMMY'',''expert'',''DUMMY'',310000,''manual_transfer'',''pending'')',:'buyer',:'program'),'manual cannot bypass pending Core');
INSERT INTO public.checkout_midtrans_core_approval_v3(gateway_account_id,channel_code,config_identity,enabled,evidence,approval_expires_at)
VALUES (:'account','qris','midtrans-sandbox-core-v3:'||repeat('a',64),false,'LOCAL_DUMMY_REVOKED',clock_timestamp()+interval '1 hour');
SET ROLE service_role;
SELECT test.denied(format('SELECT public.prepare_midtrans_core_invoice_v3(%L,''DUMMY-REVOKED'',now()+interval ''30 minutes'',%L)',:'intent'::jsonb->>'order_id','midtrans-sandbox-core-v3:'||repeat('a',64)),'revocation after quote/intent blocks charge');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',:'other',false);
SELECT public.quote_midtrans_core_checkout_v3(:'program','modular','junior',ARRAY[:'module'::uuid],:'account','gopay') AS modular \gset
SELECT public.create_midtrans_core_intent_v3(:'program','modular','junior',ARRAY[:'module'::uuid],:'account','gopay','dummy-core-modular-key',:'modular'::jsonb->>'quote_hash') AS mod_order \gset
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 AND bool_and(price_idr=125000 AND module_id=:'module'::uuid) FROM public.checkout_order_items WHERE order_id=(:'mod_order'::jsonb->>'order_id')::uuid),'exact selected module snapshot');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.payment_invoices WHERE order_id IN ((:'intent'::jsonb->>'order_id')::uuid,(:'mod_order'::jsonb->>'order_id')::uuid)),'quote and intent did not create any payments');
SET ROLE authenticated;
SELECT test.denied(format('SELECT public.quote_midtrans_core_checkout_v3(%L,%L,%L,%L,%L,%L)',:'program','bundle','expert','{}','40000000-0000-0000-0000-000000000003','qris'),'expired approval cannot be quoted');
RESET ROLE;
-- Existing paid Snap package is only a synthetic credit source, not provider proof.
SELECT test.seed_paid_node((SELECT order_id FROM public.payment_invoices WHERE merchant_order_id='DUMMY-MERCHANT-001'),300000,0,NULL) AS credit_source \gset
SELECT id AS old_modular_order, scope_hash AS old_modular_scope FROM public.checkout_orders WHERE program_id='20000000-0000-0000-0000-000000000001' AND order_kind='modular' \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',:'other',false);
SELECT public.cancel_midtrans_checkout_v2(:'old_modular_order',:'old_modular_scope');
SELECT public.quote_midtrans_core_checkout_v3('20000000-0000-0000-0000-000000000001','bundle','complete','{}',:'account','gopay') AS upgrade \gset
SELECT test.ok((:'upgrade'::jsonb->>'credit_amount')::int=300000 AND (:'upgrade'::jsonb->>'amount')::int=200000,'verified Expert credit remains valid for Core Complete');
SELECT (public.create_midtrans_core_intent_v3('20000000-0000-0000-0000-000000000001','bundle','complete','{}',:'account','gopay','dummy-core-upgrade-key',:'upgrade'::jsonb->>'quote_hash')->>'order_id') AS upgrade_order \gset
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 AND bool_and(order_id=:'upgrade_order'::uuid) FROM public.checkout_credit_reservations_v2 WHERE source_evidence_id=:'credit_source'),'canonical credit is reserved exactly once');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.payment_invoices WHERE order_id=:'upgrade_order'),'reserved credit is not settlement');
SELECT 'CORE_INTENT_LOCAL_OK';
