-- Read-only metadata collector. Does not call sync or mutate any rows.
BEGIN READ ONLY;
SELECT version();
SELECT n.nspname,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relacl,c.reloptions
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('marketing_leads','marketing_leads_crm','payment_accounts','marketing_program_curriculum','marketing_page_views','in_app_notifications','course_modules','course_module_lessons');
SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
 WHERE (schemaname='public' AND tablename IN ('marketing_leads','payment_accounts','marketing_program_curriculum','marketing_page_views','in_app_notifications')) OR (schemaname='storage' AND tablename='objects') ORDER BY schemaname,tablename,policyname;
SELECT grantee,table_name,column_name,privilege_type FROM information_schema.column_privileges
 WHERE table_schema='public' AND table_name IN ('marketing_program_curriculum','marketing_leads','in_app_notifications') ORDER BY table_name,grantee,column_name;
SELECT r,has_column_privilege(r,'public.marketing_program_curriculum','video_url','SELECT') AS private_video_select,
 has_table_privilege(r,'public.marketing_leads_crm','SELECT') AS crm_select,
 has_table_privilege(r,'public.payment_accounts','TRUNCATE') AS accounts_truncate,
 has_column_privilege(r,'public.in_app_notifications','title','UPDATE') AS rewrite_notification,
 has_function_privilege(r,'public.sync_curriculum_lms_and_marketing(uuid,text)','EXECUTE') AS sync_execute
 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r;
SELECT p.oid::regprocedure,p.prosecdef,p.proconfig,p.proacl,pg_get_functiondef(p.oid) FROM pg_proc p WHERE p.oid IN ('public.sync_curriculum_lms_and_marketing(uuid,text)'::regprocedure,'public.batch1_can_insert_payment_proof(text)'::regprocedure);
SELECT id,public FROM storage.buckets WHERE id='payment-proofs';
COMMIT;
