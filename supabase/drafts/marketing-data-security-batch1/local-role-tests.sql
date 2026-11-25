-- DUMMY ONLY. Assertion helpers are invoker functions and honor effective caller role.
CREATE FUNCTION public.test_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERTION FAILED: %',label; END IF; END $$;
CREATE FUNCTION public.test_denied(statement text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN BEGIN EXECUTE statement; EXCEPTION WHEN insufficient_privilege THEN RETURN; END; RAISE EXCEPTION 'Unexpected SQL success: %',statement; END $$;
INSERT INTO public.users VALUES
 ('11111111-1111-4111-8111-111111111111','admin'),
 ('22222222-2222-4222-8222-222222222222',NULL),
 ('33333333-3333-4333-8333-333333333333','mentor'),
 ('44444444-4444-4444-8444-444444444444','siswa');
INSERT INTO public.marketing_programs(id,slug,name) VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','dummy','Dummy');
INSERT INTO public.marketing_program_curriculum(title,video_url,preview_video_url) VALUES ('Lesson','private','preview');
ALTER TABLE public.marketing_program_curriculum ADD COLUMN future_secret text DEFAULT 'secret';
INSERT INTO public.marketing_leads(full_name,email) VALUES('Private Contact','private@example.test');
INSERT INTO public.payment_accounts(account_number,is_active) VALUES('ACTIVE',true),('INACTIVE',false);
INSERT INTO public.marketing_page_views(path,session_id) VALUES('/private','secret-session');
INSERT INTO public.checkout_orders(id,user_id,status) VALUES
 ('66666666-6666-4666-8666-666666666666','22222222-2222-4222-8222-222222222222','pending'),
 ('77777777-7777-4777-8777-777777777777','33333333-3333-4333-8333-333333333333','pending'),
 ('88888888-8888-4888-8888-888888888888','22222222-2222-4222-8222-222222222222','paid');
INSERT INTO public.in_app_notifications(user_id,title,message) VALUES
 ('22222222-2222-4222-8222-222222222222','Own','hello'),
 ('33333333-3333-4333-8333-333333333333','Other','secret');
INSERT INTO storage.objects(bucket_id,name) VALUES ('materials','file');
SET ROLE anon;
SELECT public.test_assert((SELECT count(*)=1 FROM public.marketing_program_curriculum WHERE title='Lesson'),'anon catalog');
SELECT public.test_denied('SELECT video_url FROM public.marketing_program_curriculum');
SELECT public.test_denied('SELECT future_secret FROM public.marketing_program_curriculum');
SELECT public.test_denied('SELECT * FROM public.marketing_leads_crm');
SELECT public.test_denied('SELECT * FROM public.marketing_leads');
INSERT INTO public.marketing_leads(full_name,email,phone,program_interest,source) VALUES('Public','public@example.test','1','p','web');
SELECT public.test_denied($$INSERT INTO public.marketing_leads(full_name,email,status) VALUES('evil','evil@example.test','confirmed')$$);
SELECT public.test_assert((SELECT count(*)=1 FROM public.payment_accounts),'anon active accounts');
SELECT public.test_denied('TRUNCATE public.payment_accounts');
SELECT public.test_denied('TRUNCATE storage.objects');
SELECT public.test_denied('SELECT * FROM public.marketing_page_views');
INSERT INTO public.marketing_page_views(path,session_id) VALUES('/visit','anon');
SELECT public.test_denied($$SELECT public.sync_curriculum_lms_and_marketing('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','pull_from_lms')$$);
RESET ROLE;
SET ROLE authenticated;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
SELECT public.test_assert((SELECT count(*)=1 FROM public.in_app_notifications),'role NULL buyer own-only');
UPDATE public.in_app_notifications SET is_read=true;
SELECT public.test_assert((SELECT bool_and(is_read) FROM public.in_app_notifications),'buyer own read state');
SELECT public.test_denied($$UPDATE public.in_app_notifications SET is_read=false,title='hack'$$);
SELECT public.test_denied($$UPDATE public.in_app_notifications SET user_id='33333333-3333-4333-8333-333333333333'$$);
SELECT public.test_denied($$INSERT INTO public.in_app_notifications(user_id,title,message) VALUES('22222222-2222-4222-8222-222222222222','hack','hack')$$);
SELECT public.test_denied('SELECT video_url FROM public.marketing_program_curriculum');
SELECT public.test_denied('SELECT future_secret FROM public.marketing_program_curriculum');
SELECT public.test_denied('SELECT * FROM public.marketing_leads_crm');
SELECT public.test_assert((SELECT count(*)=0 FROM public.marketing_leads),'buyer base leads denied');
SELECT public.test_assert((SELECT count(*)=0 FROM public.marketing_page_views),'buyer analytics denied');
SELECT public.test_denied($$INSERT INTO public.payment_accounts(account_number,is_active) VALUES('hack',true)$$);
UPDATE public.payment_accounts SET account_number='hacked';
DELETE FROM public.payment_accounts;
SELECT public.test_assert((SELECT count(*)=1 AND min(account_number)='ACTIVE' FROM public.payment_accounts),'buyer cannot update/delete active destinations');
SELECT public.test_denied('TRUNCATE public.payment_accounts');
SELECT public.test_denied($$SELECT public.sync_curriculum_lms_and_marketing('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','pull_from_lms')$$);
INSERT INTO storage.objects(bucket_id,name,owner) VALUES('payment-proofs','22222222-2222-4222-8222-222222222222/66666666-6666-4666-8666-666666666666_1700000000000.jpg','22222222-2222-4222-8222-222222222222');
SELECT public.test_denied($$INSERT INTO storage.objects(bucket_id,name) VALUES('payment-proofs','33333333-3333-4333-8333-333333333333/66666666-6666-4666-8666-666666666666_1700000000001.jpg')$$);
SELECT public.test_denied($$INSERT INTO storage.objects(bucket_id,name) VALUES('payment-proofs','22222222-2222-4222-8222-222222222222/77777777-7777-4777-8777-777777777777_1700000000001.jpg')$$);
SELECT public.test_denied($$INSERT INTO storage.objects(bucket_id,name) VALUES('payment-proofs','22222222-2222-4222-8222-222222222222/88888888-8888-4888-8888-888888888888_1700000000001.jpg')$$);
SELECT public.test_denied($$INSERT INTO storage.objects(bucket_id,name) VALUES('payment-proofs','22222222-2222-4222-8222-222222222222/nested/66666666-6666-4666-8666-666666666666_1700000000001.jpg')$$);
SELECT public.test_denied($$INSERT INTO storage.objects(bucket_id,name) VALUES('payment-proofs','22222222-2222-4222-8222-222222222222/../66666666-6666-4666-8666-666666666666_1700000000001.jpg')$$);
SELECT public.test_assert((SELECT count(*)=1 FROM storage.objects WHERE bucket_id='payment-proofs'),'owner reads proof');
-- UPDATE denied by invisibility is normally UPDATE 0, not an exception.
UPDATE storage.objects SET name='hacked' WHERE bucket_id='payment-proofs';
UPDATE storage.objects SET bucket_id='materials' WHERE bucket_id='payment-proofs';
SELECT public.test_assert((SELECT count(*)=1 FROM storage.objects WHERE bucket_id='payment-proofs' AND name LIKE '%1700000000000.jpg'),'immutable proof unchanged');
RESET ROLE;
-- Adversarial permissive UPDATE policies simulate other-bucket OR composition AFTER apply.
CREATE POLICY adversarial_materials ON storage.objects FOR UPDATE TO authenticated USING(bucket_id IN ('materials','payment-proofs')) WITH CHECK(true);
SET ROLE authenticated;
SET request.jwt.claim.sub='22222222-2222-4222-8222-222222222222';
SELECT public.test_denied($$UPDATE storage.objects SET bucket_id='payment-proofs' WHERE bucket_id='materials'$$);
UPDATE storage.objects SET bucket_id='materials' WHERE bucket_id='payment-proofs';
RESET ROLE;
DROP POLICY adversarial_materials ON storage.objects;
SELECT public.test_assert((SELECT count(*)=1 FROM storage.objects WHERE bucket_id='payment-proofs'),'proof-to-materials denied');
SET ROLE authenticated;
SET request.jwt.claim.sub='33333333-3333-4333-8333-333333333333';
SELECT public.test_assert((SELECT count(*)=0 FROM storage.objects WHERE bucket_id='payment-proofs'),'mentor no foreign proof');
SELECT public.test_assert((SELECT count(*)=0 FROM public.marketing_leads),'mentor no contacts');
SELECT public.test_denied($$SELECT public.sync_curriculum_lms_and_marketing('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','pull_from_lms')$$);
SELECT public.test_denied('SELECT * FROM public.marketing_leads_crm');
SELECT public.test_denied('SELECT video_url FROM public.marketing_program_curriculum');
SELECT public.test_denied($$INSERT INTO public.payment_accounts(account_number,is_active) VALUES('mentor hack',true)$$);
SET request.jwt.claim.sub='44444444-4444-4444-8444-444444444444';
SELECT public.test_assert((SELECT count(*)=0 FROM public.marketing_leads),'siswa no contacts');
SELECT public.test_assert((SELECT count(*)=0 FROM public.in_app_notifications),'siswa no foreign notifications');
SELECT public.test_denied('SELECT video_url FROM public.marketing_program_curriculum');
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
SELECT public.test_assert((SELECT count(*)=2 FROM public.payment_accounts),'admin inactive accounts');
INSERT INTO public.payment_accounts(account_number,is_active) VALUES('admin',false);
SELECT public.test_assert((SELECT count(*)=2 FROM public.marketing_leads),'admin base contacts');
SELECT public.test_assert((SELECT count(*)=1 FROM storage.objects WHERE bucket_id='payment-proofs'),'admin proof read');
SELECT public.test_denied('SELECT video_url FROM public.marketing_program_curriculum');
SELECT public.test_denied('SELECT * FROM public.marketing_leads_crm');
SELECT public.sync_curriculum_lms_and_marketing('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','pull_from_lms');
SELECT public.test_denied('TRUNCATE public.payment_accounts');
RESET ROLE;
SET ROLE service_role;
SET request.jwt.claim.sub='';
SELECT public.test_assert((SELECT count(*)=2 FROM public.marketing_leads_crm),'backend CRM');
SELECT public.test_assert((SELECT video_url='private' FROM public.marketing_program_curriculum),'backend private playback');
UPDATE public.marketing_program_curriculum SET video_url='authorized backend' RETURNING video_url;
SELECT public.test_denied($$SELECT public.sync_curriculum_lms_and_marketing('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','pull_from_lms')$$);
RESET ROLE;
SELECT public.test_assert((SELECT count(*)=1 FROM public.in_app_notifications WHERE is_read),'only owner read state changed');
-- Exercise preserved business logic, not just a successful guard return.
BEGIN;
INSERT INTO public.marketing_programs(id,slug,name,lms_program_id) VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','linked','Linked','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.program_sessions(program_id,order_number,title,video_url) VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc',1,'Synced dummy','private synced video');
SET ROLE authenticated;
SET request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
SELECT public.sync_curriculum_lms_and_marketing('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','pull_from_lms');
SELECT public.test_assert((SELECT count(*)=1 FROM public.marketing_program_curriculum WHERE title='Synced dummy'),'real sync body preserved');
DO $$ BEGIN
 BEGIN
  PERFORM public.sync_curriculum_lms_and_marketing('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','invalid');
  RAISE EXCEPTION 'invalid direction accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 BEGIN
  PERFORM public.sync_curriculum_lms_and_marketing('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',NULL);
  RAISE EXCEPTION 'NULL direction accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
END $$;
RESET ROLE;
SELECT public.test_assert((SELECT video_url='private synced video' FROM public.marketing_program_curriculum WHERE title='Synced dummy'),'sync private body preserved');
ROLLBACK;
SELECT 'ALL ROLE ASSERTIONS PASSED';
