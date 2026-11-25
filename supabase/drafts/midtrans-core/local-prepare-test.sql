-- LOCAL DUMMY ONLY; synthetic account and buyer-created Core intent for dispatch race.
SET ROLE service_role;
SELECT public.prepare_midtrans_core_invoice_v3('80000000-0000-0000-0000-000000000099','DUMMY-NOT-FOUND',now(),'dummy');
RESET ROLE;
-- GREEN FIXTURE
UPDATE public.checkout_gateway_accounts SET allowed_channels=ARRAY['qris','bni_va','gopay'] WHERE merchant_code='DUMMY_SECOND';
INSERT INTO public.checkout_midtrans_core_approval_v3(id,gateway_account_id,channel_code,config_identity,enabled,evidence,approval_expires_at)
VALUES ('81000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','qris','midtrans-sandbox-core-v3:'||repeat('a',64),true,'LOCAL_DUMMY_NOT_APPROVAL',clock_timestamp()+interval '1 hour'),
 ('81000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000002','bni_va','midtrans-sandbox-core-v3:'||repeat('a',64),false,'LOCAL_DUMMY_NOT_APPROVAL',clock_timestamp()+interval '1 hour');
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES('20000000-0000-0000-0000-000000000003','dummy-prepare','DUMMY Prepare','DUMMY');
INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price) VALUES('20000000-0000-0000-0000-000000000003','expert','DUMMY Expert',300000);
\set program '20000000-0000-0000-0000-000000000003'
\set account '40000000-0000-0000-0000-000000000002'
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SELECT public.quote_midtrans_core_checkout_v3(:'program','bundle','expert','{}',:'account','qris') AS quote \gset
SELECT (public.create_midtrans_core_intent_v3(:'program','bundle','expert','{}',:'account','qris','dummy-native-prepare',:'quote'::jsonb->>'quote_hash')->>'order_id') AS order_id \gset
RESET ROLE;
SELECT test.ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.checkout_midtrans_core_intent_v3'::regclass),'Core intent forced RLS');
SELECT test.ok(NOT has_function_privilege('authenticated','public.prepare_midtrans_core_invoice_v3(uuid,text,timestamptz,text)','EXECUTE'),'buyer cannot prepare Core');
SELECT test.ok(NOT has_function_privilege('anon','public.prepare_midtrans_core_invoice_v3(uuid,text,timestamptz,text)','EXECUTE'),'anonymous cannot prepare Core');
SELECT test.ok(NOT has_table_privilege('service_role','public.checkout_midtrans_core_intent_v3','INSERT'),'service cannot fabricate Core authorization');
SELECT test.denied($q$UPDATE public.checkout_midtrans_core_intent_v3 SET approval_id='81000000-0000-0000-0000-000000000002'$q$,'Core approval binding immutable');
SELECT order_id AS snap_order FROM public.payment_invoices WHERE contract_version=2 \gset
SET ROLE service_role;
SELECT test.denied(format($q$SELECT public.prepare_midtrans_core_invoice_v3(%L,'E17C-DUMMY-1',now()+interval '15 minutes','wrong-config')$q$,:'order_id'),'credential mismatch before attempt');
SELECT test.denied(format($q$SELECT public.prepare_midtrans_core_invoice_v3(%L::uuid,'DUMMY-MERCHANT-001',now()+interval '15 minutes','midtrans-sandbox-core-v3:'||repeat('a',64))$q$,:'snap_order'),'Snap cannot dispatch as Core');
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.payment_invoices WHERE contract_version=3),'all denied attempts wrote nothing');
