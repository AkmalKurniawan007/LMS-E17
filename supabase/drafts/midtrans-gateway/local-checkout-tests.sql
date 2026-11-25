-- LOCAL DUMMY ONLY. No approval/provider acceptance represented by these rows.
CREATE SCHEMA test;
CREATE FUNCTION test.ok(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',label; END IF; RAISE NOTICE 'PASS: % (effective role %)',label,current_setting('role'); END $$;
CREATE FUNCTION test.denied(stmt text,label text) RETURNS void LANGUAGE plpgsql AS $$ DECLARE denied boolean:=false; BEGIN BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN IF SQLSTATE IN ('42883','42703','42702','42P01','42601') THEN RAISE; END IF; denied:=true; RAISE NOTICE 'DENIED %: % [%]',label,SQLERRM,SQLSTATE; END; PERFORM test.ok(denied,label); END $$;
GRANT USAGE ON SCHEMA test TO anon,authenticated,service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO anon,authenticated,service_role;
INSERT INTO public.users(id,email,full_name,role) VALUES
 ('10000000-0000-0000-0000-000000000001','dummy-buyer@invalid.test','DUMMY buyer',NULL),
 ('10000000-0000-0000-0000-000000000002','dummy-other@invalid.test','DUMMY other',NULL),
 ('10000000-0000-0000-0000-000000000003','dummy-mentor@invalid.test','DUMMY mentor','mentor'),
 ('10000000-0000-0000-0000-000000000004','dummy-admin@invalid.test','DUMMY admin','admin');
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES('20000000-0000-0000-0000-000000000001','dummy-task1','DUMMY Program','DUMMY');
INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price) VALUES
 ('20000000-0000-0000-0000-000000000001','expert','DUMMY Expert',300000),
 ('20000000-0000-0000-0000-000000000001','complete','DUMMY Complete',500000);
INSERT INTO public.course_modules(id,program_id,title,price_idr,is_published) VALUES('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','DUMMY Module',120000,true);
INSERT INTO public.checkout_gateway_accounts(id,provider,merchant_code,environment,is_active,allowed_channels) VALUES
 ('40000000-0000-0000-0000-000000000001','midtrans','DUMMY_SANDBOX','sandbox',true,ARRAY['SNAP']),
 ('40000000-0000-0000-0000-000000000002','midtrans','DUMMY_SECOND','sandbox',true,ARRAY['SNAP']);
SELECT test.ok(NOT has_table_privilege('authenticated','public.checkout_pricing_v2','INSERT'),'private pricing ACL');
SET ROLE anon;
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)$q$,'anon quote');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.ok((public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)->>'amount')::bigint=300000,'NULL buyer role and DB-owned price');
SELECT test.denied($q$SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL,'dummy-readiness-key-001','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)->>'quote_hash')$q$,'SQL activation absent');
SELECT test.denied($q$INSERT INTO public.checkout_orders(user_id,program_id,program_name,tier_type,tier_label,amount,order_kind,scope_hash,intent_id) VALUES('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','DUMMY','expert','DUMMY',1,'bundle',repeat('0',64),'50000000-0000-0000-0000-000000000001')$q$,'direct canonical order');
SELECT test.denied($q$SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL,'dummy-mismatch-key-001','40000000-0000-0000-0000-000000000001',repeat('0',64))$q$,'quote mismatch no writes');
RESET ROLE;
SELECT test.ok((SELECT count(*)=0 FROM public.checkout_orders),'denied calls leave zero orders');
SELECT test.ok((SELECT count(*)=0 FROM public.payment_invoices),'denied calls leave zero dispatchable attempts');
-- Deliberately labelled DUMMY evidence, local-only. Never operator approval.
INSERT INTO public.checkout_midtrans_activation_v2(gateway_account_id,merchant_code,environment,checkout_mode,config_identity,enabled,operator_evidence,engine_evidence,browser_evidence,provider_evidence,approval_expires_at)
SELECT id,merchant_code,'sandbox','SNAP','DUMMY_ONLY_NOT_ACCEPTANCE',true,'DUMMY_NOT_APPROVAL','DUMMY_NOT_ENGINE_ACCEPTANCE','DUMMY_NOT_BROWSER_ACCEPTANCE','DUMMY_NOT_PROVIDER_ACCEPTANCE',clock_timestamp()+interval '1 hour' FROM public.checkout_gateway_accounts WHERE provider='midtrans';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',false);
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)$q$,'mentor');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)$q$,'admin');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL,'dummy-first-order-key','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)->>'quote_hash') AS receipt \gset
SELECT test.ok((:'receipt'::jsonb->>'amount')::bigint=300000,'gross canonical amount');
SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL,'dummy-alias-order-key','40000000-0000-0000-0000-000000000001',repeat('0',64)) AS replay \gset
SELECT test.ok((:'replay'::jsonb->>'is_idempotent_replay')::boolean AND :'replay'::jsonb->>'order_id'=:'receipt'::jsonb->>'order_id','immutable original replay despite stale quote');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SELECT test.ok((SELECT count(*)=0 FROM public.checkout_orders WHERE id=(:'receipt'::jsonb->>'order_id')::uuid),'other buyer RLS');
SELECT test.denied(format('SELECT public.midtrans_invoice_binding_v2(%L::uuid)',:'receipt'::jsonb->>'order_id'),'other buyer private binding');
RESET ROLE;
SET ROLE service_role;
SELECT test.denied($q$INSERT INTO public.checkout_pricing_v2(order_id,quote,quote_hash,scope_hash) VALUES(gen_random_uuid(),'{}',repeat('0',64),repeat('0',64))$q$,'service direct ledger');
SELECT (clock_timestamp()+interval '1 hour')::text AS expires \gset
SELECT public.prepare_midtrans_invoice_v2((:'receipt'::jsonb->>'order_id')::uuid,'DUMMY-MERCHANT-001','40000000-0000-0000-0000-000000000001',:'expires') AS prepared \gset
SELECT test.ok((:'prepared'::jsonb->>'created_now')::boolean,'one new dispatch authority');
SELECT public.prepare_midtrans_invoice_v2((:'receipt'::jsonb->>'order_id')::uuid,'DUMMY-MERCHANT-001','40000000-0000-0000-0000-000000000001',:'expires') AS prepared_replay \gset
SELECT test.ok(NOT (:'prepared_replay'::jsonb->>'created_now')::boolean AND :'prepared_replay'::jsonb->'binding'=:'prepared'::jsonb->'binding','one attempt replay');
SELECT test.denied(format('SELECT public.prepare_midtrans_invoice_v2(%L::uuid,%L,%L::uuid,%L::timestamptz)',:'receipt'::jsonb->>'order_id','DUMMY-REPLACEMENT','40000000-0000-0000-0000-000000000001',:'expires'),'no redispatch');
RESET ROLE;
SELECT test.denied(format('UPDATE public.checkout_orders SET amount=1 WHERE id=%L::uuid',:'receipt'::jsonb->>'order_id'),'immutable scope');
SELECT test.ok((SELECT count(*)=1 FROM public.payment_invoices),'single attempt persisted');
SELECT test.ok((SELECT count(*)=0 FROM public.video_access),'no program-wide video');
SELECT test.ok((SELECT count(*)=0 FROM public.enrollments),'no enrollment');
SELECT test.ok((SELECT role IS NULL FROM public.users WHERE id='10000000-0000-0000-0000-000000000001'),'no role promotion');
INSERT INTO public.video_access(user_id,program_id,tier) VALUES('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','expert');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL)$q$,'legacy unverified');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','modular','junior',ARRAY['30000000-0000-0000-0000-000000000001']::uuid[]) AS modular_quote \gset
SELECT test.ok((:'modular_quote'::jsonb->>'amount')::bigint=120000,'exact modular price');
SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','modular','junior',ARRAY['30000000-0000-0000-0000-000000000001']::uuid[],'dummy-modular-order-key','40000000-0000-0000-0000-000000000001',:'modular_quote'::jsonb->>'quote_hash') AS modular_intent \gset
SELECT test.ok(jsonb_array_length(:'modular_intent'::jsonb->'items')=1,'selected modules only immutable snapshot');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','modular','junior',ARRAY['30000000-0000-0000-0000-000000000001']::uuid[])$q$,'owned bundle blocks selected module');
RESET ROLE;
-- DUMMY historical paid provenance rows, not RPC settlement/provider evidence.
-- No guards disabled; no Task 2 settlement function exists.
INSERT INTO public.users(id,email,full_name) VALUES('10000000-0000-0000-0000-000000000005','dummy-chain@invalid.test','DUMMY chain');
INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status,order_kind,scope_hash) VALUES
('50000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001','DUMMY historical','expert','DUMMY Expert',300000,'duitku','paid',NULL,NULL);
-- Legacy order remains noncanonical. Financial predicate must not accept it as
-- verified package credit even if dummy invoice/event labels say paid.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000005',false);
SELECT test.denied($q$SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL)$q$,'paid label alone requires review not silent full charge');
RESET ROLE;
SELECT test.denied($q$SELECT public.midtrans_chain_v2('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000001')$q$,'missing ancestor financial invalidation');
-- Verify every installed v1 routine body and definition remains byte-identical
-- through generated preflight baseline, tested separately by runner postcheck.


