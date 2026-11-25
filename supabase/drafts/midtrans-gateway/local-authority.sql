-- Fresh marked dummy only. Settle complete BEFORE independent expert exists.
INSERT INTO public.users(id,email,full_name) VALUES('10000000-0000-0000-0000-000000000080','authority80@invalid.test','DUMMY authority');
INSERT INTO public.programs(id,name) VALUES('60000000-0000-0000-0000-000000000080','DUMMY authority LMS');
UPDATE public.marketing_programs SET lms_program_id='60000000-0000-0000-0000-000000000080' WHERE id='20000000-0000-0000-0000-000000000001';
INSERT INTO public.batches(id,program_id,name,start_date,end_date,status,timezone) VALUES('70000000-0000-0000-0000-000000000080','60000000-0000-0000-0000-000000000080','DUMMY authority batch',current_date-1,current_date+5,'berjalan','WIB');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000080',false);
SELECT public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL,'dummy-authority-complete-80','40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','complete',NULL)->>'quote_hash') AS authority_intent \gset
RESET ROLE;
SET ROLE service_role;
SELECT public.prepare_midtrans_invoice_v2((:'authority_intent'::jsonb->>'order_id')::uuid,'DUMMY-AUTHORITY-80','40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour') AS authority_prepared \gset
RESET ROLE;
SELECT test.observation((:'authority_prepared'::jsonb#>>'{binding,invoice_id}')::uuid,'settlement','DUMMY_AUTHORITY_TX_80') AS authority_observation \gset
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'authority_prepared'::jsonb#>>'{binding,invoice_id}')::uuid,:'authority_observation'::jsonb) AS authority_observed \gset
SELECT public.settle_midtrans_invoice_v2((:'authority_prepared'::jsonb#>>'{binding,invoice_id}')::uuid,(:'authority_observed'::jsonb->>'observation_id')::uuid);
RESET ROLE;
INSERT INTO public.enrollments(id,user_id,batch_id,status,tier,enrollment_source,checkout_order_id) VALUES('80000000-0000-0000-0000-000000000080','10000000-0000-0000-0000-000000000080','70000000-0000-0000-0000-000000000080','aktif','expert','manual_admin',NULL);
SELECT to_jsonb(e) AS authority_before FROM public.enrollments e WHERE id='80000000-0000-0000-0000-000000000080' \gset
-- Conservative review for unverified NULL basis: no impossible active receipt or promotion.
BEGIN;
-- Pinned current catalog is NOT NULL. Simulate legacy nullable schema only in rolled-back dummy transaction.
ALTER TABLE public.enrollments ALTER COLUMN tier DROP NOT NULL;
UPDATE public.enrollments SET tier=NULL WHERE id='80000000-0000-0000-0000-000000000080';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
SELECT test.denied(format('SELECT public.admin_place_checkout_bundle_v2(%L::uuid,%L::uuid,%L)',:'authority_intent'::jsonb->>'order_id','70000000-0000-0000-0000-000000000080',:'authority_intent'::jsonb->>'scope_hash'),'NULL legacy tier cannot commit active placement');
RESET ROLE;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 WHERE user_id='10000000-0000-0000-0000-000000000080') AND (SELECT role IS NULL FROM public.users WHERE id='10000000-0000-0000-0000-000000000080'),'NULL rejection no placement/promotion');
ROLLBACK;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',false);
SELECT public.admin_place_checkout_bundle_v2((:'authority_intent'::jsonb->>'order_id')::uuid,'70000000-0000-0000-0000-000000000080',:'authority_intent'::jsonb->>'scope_hash');
SELECT public.get_midtrans_checkout_v2((:'authority_intent'::jsonb->>'order_id')::uuid) AS authority_valid \gset
SELECT public.get_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080') AS authority_valid_tier \gset
SELECT test.ok(:'authority_valid_tier'::jsonb->>'effective_tier'='complete' AND :'authority_valid_tier'::jsonb->>'independent_tier'='expert','valid exact funded increment above physical expert');
RESET ROLE;
SELECT test.observation((:'authority_prepared'::jsonb#>>'{binding,invoice_id}')::uuid,'refund','DUMMY_AUTHORITY_TX_80') AS authority_refund \gset
SET ROLE service_role;
SELECT public.record_midtrans_status_observation_v2((:'authority_prepared'::jsonb#>>'{binding,invoice_id}')::uuid,:'authority_refund'::jsonb);
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000080',false);
SELECT public.get_midtrans_checkout_v2((:'authority_intent'::jsonb->>'order_id')::uuid) AS authority_invalid \gset
SELECT public.get_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080') AS authority_invalid_tier \gset
SELECT test.ok(:'authority_invalid_tier'::jsonb->>'effective_tier'='expert','refund withholds only funded increment');
RESET ROLE;
-- Effective roles, shared internal helper isolation, and exact service receipt.
SET ROLE anon;
SELECT test.denied($q$SELECT public.get_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080')$q$,'anon owner projection denied');
SELECT test.denied($q$SELECT public.service_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080')$q$,'anon service projection denied');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SELECT test.denied($q$SELECT public.get_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080')$q$,'other owner denied');
SELECT test.denied($q$SELECT public.service_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080')$q$,'authenticated service projection denied');
RESET ROLE;
SET ROLE service_role;
SELECT test.denied($q$SELECT public.get_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080')$q$,'service owner impersonation denied');
SELECT test.denied($q$SELECT public.midtrans_enrollment_authority_v2('80000000-0000-0000-0000-000000000080')$q$,'service internal enrollment helper denied');
SELECT test.denied($q$SELECT public.midtrans_checkout_current_v2(NULL)$q$,'service internal payment helper denied');
SELECT test.ok(public.service_checkout_enrollment_authority_v2('80000000-0000-0000-0000-000000000080')=:'authority_invalid_tier'::jsonb,'distinct service projection same current authority');
RESET ROLE;
BEGIN;
GRANT EXECUTE ON FUNCTION public.midtrans_enrollment_authority_v2(uuid),public.midtrans_checkout_current_v2(uuid) TO service_role;
SET LOCAL ROLE service_role;
SELECT test.denied($q$SELECT public.midtrans_enrollment_authority_v2(NULL)$q$,'internal enrollment defense despite accidental execute');
SELECT test.denied($q$SELECT public.midtrans_checkout_current_v2(NULL)$q$,'internal current-state defense despite accidental execute');
RESET ROLE;
ROLLBACK;
SELECT 'AUTHORITY_REPLAY=' || jsonb_build_object('before',:'authority_before'::jsonb,'authority_valid',:'authority_valid_tier'::jsonb,'authority_invalid',:'authority_invalid_tier'::jsonb,'valid',:'authority_valid'::jsonb,'current',:'authority_invalid'::jsonb,'users',(SELECT jsonb_agg(to_jsonb(u)) FROM public.users u WHERE id='10000000-0000-0000-0000-000000000080'),'checkout_orders',(SELECT jsonb_agg(to_jsonb(o)) FROM public.checkout_orders o WHERE user_id='10000000-0000-0000-0000-000000000080'),'marketing_programs',(SELECT jsonb_agg(to_jsonb(p)) FROM public.marketing_programs p),'placements',(SELECT jsonb_agg(to_jsonb(a)) FROM public.checkout_bundle_placements_v2 a WHERE user_id='10000000-0000-0000-0000-000000000080'),'enrollments',(SELECT jsonb_agg(to_jsonb(e)||jsonb_build_object('batches',to_jsonb(b))) FROM public.enrollments e JOIN public.batches b ON b.id=e.batch_id WHERE e.user_id='10000000-0000-0000-0000-000000000080'))::text;
