-- UNAPPLIED DRAFT. Operator review required. One-shot: reruns intentionally fail preflight.
BEGIN;
SET LOCAL search_path = pg_catalog, public, pg_temp;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Lock targets before catalog checks to avoid a concurrent policy/ACL change.
LOCK TABLE public.marketing_program_curriculum, public.marketing_leads,
 public.payment_accounts, public.marketing_page_views, public.in_app_notifications,
 storage.objects IN ACCESS EXCLUSIVE MODE;

CREATE TEMP TABLE batch1_counts ON COMMIT DROP AS
 SELECT 'marketing_program_curriculum'::text name, count(*) n FROM public.marketing_program_curriculum
 UNION ALL SELECT 'marketing_leads', count(*) FROM public.marketing_leads
 UNION ALL SELECT 'payment_accounts', count(*) FROM public.payment_accounts
 UNION ALL SELECT 'marketing_page_views', count(*) FROM public.marketing_page_views
 UNION ALL SELECT 'in_app_notifications', count(*) FROM public.in_app_notifications
 UNION ALL SELECT 'storage.objects', count(*) FROM storage.objects;

-- Exact catalog baseline supplied read-only by coordinator on 2026-11-13.
-- Compare all fields, including NULL WITH CHECK (implicit USING on UPDATE).
CREATE TEMP TABLE batch1_expected_policies (
 schemaname name, tablename name, policyname name, permissive text,
 roles name[], cmd text, qual text, with_check text
) ON COMMIT DROP;
INSERT INTO batch1_expected_policies VALUES
 ('public','in_app_notifications','Allow delete for authenticated users','PERMISSIVE','{authenticated}','DELETE','app_is_lms_member()',NULL),
 ('public','in_app_notifications','Allow insert for authenticated users','PERMISSIVE','{authenticated}','INSERT',NULL,'app_is_lms_member()'),
 ('public','in_app_notifications','Allow select for authenticated users','PERMISSIVE','{authenticated}','SELECT','app_is_lms_member()',NULL),
 ('public','in_app_notifications','Allow update for authenticated users','PERMISSIVE','{authenticated}','UPDATE','app_is_lms_member()','app_is_lms_member()'),
 ('public','marketing_leads','admin_full_access_marketing_leads','PERMISSIVE','{authenticated}','ALL','(EXISTS ( SELECT 1 FROM users WHERE ((users.id = auth.uid()) AND (users.role = ''admin''::user_role))))','(EXISTS ( SELECT 1 FROM users WHERE ((users.id = auth.uid()) AND (users.role = ''admin''::user_role))))'),
 ('public','marketing_leads','public_insert_marketing_leads','PERMISSIVE','{anon,authenticated}','INSERT',NULL,'true'),
 ('public','marketing_page_views','Allow admin to select page views','PERMISSIVE','{public}','SELECT','true',NULL),
 ('public','marketing_page_views','Allow anon insert page views','PERMISSIVE','{public}','INSERT',NULL,'true'),
 ('public','marketing_program_curriculum','admin_kelola_marketing_curriculum','PERMISSIVE','{public}','ALL','(EXISTS ( SELECT 1 FROM users WHERE ((users.id = auth.uid()) AND (users.role = ''admin''::user_role))))','(EXISTS ( SELECT 1 FROM users WHERE ((users.id = auth.uid()) AND (users.role = ''admin''::user_role))))'),
 ('public','marketing_program_curriculum','publik_baca_marketing_curriculum','PERMISSIVE','{public}','SELECT','true',NULL),
 ('public','payment_accounts','Enable all access for authenticated users','PERMISSIVE','{authenticated}','ALL','true','true'),
 ('public','payment_accounts','Enable read access for all','PERMISSIVE','{public}','SELECT','true',NULL),
 ('storage','objects','Allow authenticated uploads','PERMISSIVE','{authenticated}','INSERT',NULL,'(bucket_id = ''payment-proofs''::text)'),
 ('storage','objects','Allow authenticated view','PERMISSIVE','{authenticated}','SELECT','(bucket_id = ''payment-proofs''::text)',NULL);
INSERT INTO batch1_expected_policies
 SELECT 'storage','objects','Allow authenticated ' || operation.label || ' ' || bucket,
 'PERMISSIVE','{authenticated}'::name[],operation.cmd,
 CASE WHEN operation.cmd <> 'INSERT' THEN format('(bucket_id = %L::text)',bucket) END,
 CASE WHEN operation.cmd = 'INSERT' THEN format('(bucket_id = %L::text)',bucket) END
 FROM unnest(ARRAY['avatars','bulk-imports','certificates','materials','portfolio-assets','task-submissions']) bucket
 CROSS JOIN (VALUES ('delete from','DELETE'),('read from','SELECT'),('update in','UPDATE'),('upload to','INSERT')) operation(label,cmd)
 WHERE NOT (bucket='bulk-imports' AND operation.cmd='UPDATE');
INSERT INTO batch1_expected_policies
 SELECT 'storage','objects','Allow public read from '||bucket,'PERMISSIVE','{anon}'::name[],'SELECT',format('(bucket_id = %L::text)',bucket),NULL
 FROM unnest(ARRAY['avatars','certificates','portfolio-assets']) bucket;

DO $preflight$
DECLARE r record;
BEGIN
 IF current_setting('server_version_num')::int < 170000 THEN RAISE EXCEPTION 'PREFLIGHT FAILED: PostgreSQL 17 required'; END IF;
 IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles member_role ON member_role.oid=m.member WHERE member_role.rolname IN ('anon','authenticated','service_role')) THEN
  RAISE EXCEPTION 'PREFLIGHT FAILED: unexpected inherited role grants';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated') AND (rolsuper OR rolbypassrls)) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: unsafe client role'; END IF;
 IF to_regprocedure('public.app_is_admin()') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN RAISE EXCEPTION 'PREFLIGHT FAILED: auth helpers missing'; END IF;
 FOR r IN SELECT c.*, n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE (n.nspname='public' AND c.relname IN ('marketing_program_curriculum','marketing_leads','payment_accounts','marketing_page_views','in_app_notifications')) OR (n.nspname='storage' AND c.relname='objects') LOOP
  IF r.relkind <> 'r' OR NOT r.relrowsecurity OR (r.nspname='public' AND r.relowner <> 'postgres'::regrole)
   OR (r.nspname='storage' AND r.relowner <> 'supabase_storage_admin'::regrole) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: table shape/owner/RLS %',r.relname; END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: unexpected column grant %',r.relname; END IF;
  IF EXISTS (SELECT 1 FROM aclexplode(r.relacl) a WHERE a.grantee NOT IN (0,r.relowner,'postgres'::regrole,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole)) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: unexpected table grantee %',r.relname; END IF;
 END LOOP;
 IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.marketing_leads_crm'::regclass AND relkind='v' AND relowner='postgres'::regrole AND reloptions IS NULL) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: CRM view shape'; END IF;
 IF EXISTS (SELECT 1 FROM aclexplode((SELECT relacl FROM pg_class WHERE oid='public.marketing_leads_crm'::regclass)) a WHERE a.grantee NOT IN (0,'postgres'::regrole,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole)) OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.marketing_leads_crm'::regclass AND attnum>0 AND attacl IS NOT NULL) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: unexpected CRM view grant'; END IF;
 IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='payment-proofs' AND public=false) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: proof bucket must already be private'; END IF;
 -- Required safe projection columns: unknown FUTURE columns intentionally receive no grant.
 IF (SELECT count(*) FROM pg_attribute WHERE attrelid='public.marketing_program_curriculum'::regclass AND attname=ANY(ARRAY['id','program_id','title','description','duration','sort_order','created_at','updated_at','preview_video_url','access_tiers','program_session_id','video_url']) AND NOT attisdropped) <> 12 THEN RAISE EXCEPTION 'PREFLIGHT FAILED: curriculum shape'; END IF;
 -- FULL JOIN rejects missing/extra policies, altered names, role arrays, mode,
 -- command, either expression, and explicit-vs-implicit WITH CHECK drift.
 IF EXISTS (
  WITH actual AS (
   SELECT * FROM pg_policies WHERE (schemaname='public' AND tablename IN ('marketing_program_curriculum','marketing_leads','payment_accounts','marketing_page_views','in_app_notifications')) OR (schemaname='storage' AND tablename='objects')
  )
  SELECT 1 FROM actual a FULL JOIN batch1_expected_policies e USING (schemaname,tablename,policyname)
  WHERE a.policyname IS NULL OR e.policyname IS NULL
   OR a.permissive IS DISTINCT FROM e.permissive OR a.roles IS DISTINCT FROM e.roles OR a.cmd IS DISTINCT FROM e.cmd
   OR regexp_replace(a.qual,'\s+','','g') IS DISTINCT FROM regexp_replace(e.qual,'\s+','','g')
   OR regexp_replace(a.with_check,'\s+','','g') IS DISTINCT FROM regexp_replace(e.with_check,'\s+','','g')
 ) THEN RAISE EXCEPTION 'PREFLIGHT FAILED: unexpected policy, missing policy or corrupted definition'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.sync_curriculum_lms_and_marketing(uuid,text)'::regprocedure AND prosecdef AND prorettype='jsonb'::regtype AND prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql') AND proowner='postgres'::regrole AND prosrc NOT ILIKE '%app_is_admin%' AND prosrc LIKE '%BEGIN%' AND prosrc LIKE '%public.marketing_program_curriculum%' AND prosrc LIKE '%public.program_sessions%') THEN RAISE EXCEPTION 'PREFLIGHT FAILED: sync body drift'; END IF;
END $preflight$;

-- Revoke table AND old column privileges (table revoke does not remove column ACLs).
REVOKE ALL ON TABLE public.marketing_program_curriculum FROM PUBLIC, anon, authenticated;
DO $$ DECLARE r record; t text; BEGIN
 FOREACH t IN ARRAY ARRAY['marketing_program_curriculum','marketing_leads','payment_accounts','marketing_page_views','in_app_notifications','marketing_leads_crm'] LOOP
  FOR r IN SELECT attname FROM pg_attribute WHERE attrelid=('public.'||t)::regclass AND attnum>0 AND NOT attisdropped LOOP
   EXECUTE format('REVOKE ALL (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated',r.attname,t);
  END LOOP;
 END LOOP;
END $$;
GRANT SELECT (id, program_id, title, description, duration, sort_order, created_at, updated_at, preview_video_url, access_tiers, program_session_id) ON TABLE public.marketing_program_curriculum TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.marketing_program_curriculum TO authenticated;
-- Preserve service_role's existing privileges; never widen them in this patch.

REVOKE ALL ON TABLE public.marketing_leads_crm FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.marketing_leads_crm TO service_role;
REVOKE ALL ON TABLE public.marketing_leads FROM PUBLIC, anon, authenticated;
GRANT INSERT (full_name,email,phone,program_interest,source) ON TABLE public.marketing_leads TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.marketing_leads TO authenticated;
REVOKE ALL ON TABLE public.payment_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_accounts TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.payment_accounts TO authenticated;
REVOKE ALL ON TABLE public.marketing_page_views FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.marketing_page_views TO anon, authenticated;
GRANT SELECT ON TABLE public.marketing_page_views TO authenticated;
REVOKE ALL ON TABLE public.in_app_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.in_app_notifications TO authenticated;
GRANT UPDATE (is_read) ON TABLE public.in_app_notifications TO authenticated;

DROP POLICY "publik_baca_marketing_curriculum" ON public.marketing_program_curriculum;
DROP POLICY "admin_kelola_marketing_curriculum" ON public.marketing_program_curriculum;
CREATE POLICY batch1_catalog ON public.marketing_program_curriculum FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY batch1_curriculum_admin ON public.marketing_program_curriculum FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
DROP POLICY "admin_full_access_marketing_leads" ON public.marketing_leads;
DROP POLICY "public_insert_marketing_leads" ON public.marketing_leads;
CREATE POLICY batch1_leads_admin ON public.marketing_leads FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY batch1_leads_intake ON public.marketing_leads FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY "Enable read access for all" ON public.payment_accounts;
DROP POLICY "Enable all access for authenticated users" ON public.payment_accounts;
-- Anonymous callers cannot execute app_is_admin() in production. Their
-- active-account policy must not invoke it; the separate admin policy adds
-- inactive rows only for authenticated canonical admins.
CREATE POLICY batch1_accounts_read ON public.payment_accounts FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY batch1_accounts_admin ON public.payment_accounts FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
DROP POLICY "Allow admin to select page views" ON public.marketing_page_views;
DROP POLICY "Allow anon insert page views" ON public.marketing_page_views;
CREATE POLICY batch1_analytics_read ON public.marketing_page_views FOR SELECT TO authenticated USING (public.app_is_admin());
CREATE POLICY batch1_analytics_insert ON public.marketing_page_views FOR INSERT TO anon, authenticated WITH CHECK (true);
DROP POLICY "Allow select for authenticated users" ON public.in_app_notifications;
DROP POLICY "Allow insert for authenticated users" ON public.in_app_notifications;
DROP POLICY "Allow update for authenticated users" ON public.in_app_notifications;
DROP POLICY "Allow delete for authenticated users" ON public.in_app_notifications;
CREATE POLICY batch1_notifications_read ON public.in_app_notifications FOR SELECT TO authenticated USING (user_id=auth.uid());
CREATE POLICY batch1_notifications_read_state ON public.in_app_notifications FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());

-- Definer helper reveals only authorization boolean; bypasses order RLS without
-- granting clients any additional order SELECT rights. No user-supplied identity.
CREATE FUNCTION public.batch1_can_insert_payment_proof(object_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL
 AND object_name ~ ('^'||auth.uid()::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[0-9]{13,}\.(jpg|jpeg|png|webp|pdf)$')
 AND EXISTS (SELECT 1 FROM public.checkout_orders o WHERE o.user_id=auth.uid()
 AND o.id::text=split_part(split_part(object_name,'/',2),'_',1)
 AND o.status IN ('pending','rejected'))
$$;
ALTER FUNCTION public.batch1_can_insert_payment_proof(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.batch1_can_insert_payment_proof(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.batch1_can_insert_payment_proof(text) TO authenticated;
DROP POLICY "Allow authenticated uploads" ON storage.objects;
DROP POLICY "Allow authenticated view" ON storage.objects;
CREATE POLICY batch1_proofs_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='payment-proofs' AND public.batch1_can_insert_payment_proof(name));
CREATE POLICY batch1_proofs_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id='payment-proofs' AND (public.app_is_admin() OR (split_part(name,'/',1)=auth.uid()::text AND name ~ ('^'||auth.uid()::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[0-9]{13,}\.(jpg|jpeg|png|webp|pdf)$'))));
CREATE POLICY batch1_proofs_immutable ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING (bucket_id <> 'payment-proofs') WITH CHECK (bucket_id <> 'payment-proofs');

-- CREATE OR REPLACE FUNCTION public.sync_curriculum_lms_and_marketing is generated
-- from the live body, preserving business logic byte-for-byte after its first BEGIN.
DO $rpc$
DECLARE definition text; body text;
BEGIN
 SELECT pg_get_functiondef(oid),prosrc INTO definition,body FROM pg_proc WHERE oid='public.sync_curriculum_lms_and_marketing(uuid,text)'::regprocedure;
 definition := replace(definition,body,regexp_replace(body,'\mBEGIN\M', E'BEGIN\n IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(),false) THEN RAISE EXCEPTION ''Admin required'' USING ERRCODE=''42501''; END IF;\n IF p_direction IS NULL OR p_direction NOT IN (''pull_from_lms'',''push_to_lms'') THEN RAISE EXCEPTION ''Invalid direction'' USING ERRCODE=''22023''; END IF;'));
 EXECUTE definition;
END $rpc$;
ALTER FUNCTION public.sync_curriculum_lms_and_marketing(uuid,text) SET search_path = '';
REVOKE ALL ON FUNCTION public.sync_curriculum_lms_and_marketing(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_curriculum_lms_and_marketing(uuid,text) TO authenticated, service_role;

DO $post$
DECLARE r record; actual bigint; client_role text;
BEGIN
 FOR r IN SELECT * FROM batch1_counts LOOP
  EXECUTE format('SELECT count(*) FROM %s',CASE WHEN r.name='storage.objects' THEN 'storage.objects' ELSE 'public.'||quote_ident(r.name) END) INTO actual;
  IF actual <> r.n THEN RAISE EXCEPTION 'POSTCONDITION FAILED: row count %',r.name; END IF;
 END LOOP;
 FOREACH client_role IN ARRAY ARRAY['anon','authenticated'] LOOP
  FOR r IN SELECT attname FROM pg_attribute WHERE attrelid='public.marketing_program_curriculum'::regclass AND attnum>0 AND NOT attisdropped LOOP
   IF has_column_privilege(client_role,'public.marketing_program_curriculum',r.attname,'SELECT') IS DISTINCT FROM (r.attname=ANY(ARRAY['id','program_id','title','description','duration','sort_order','created_at','updated_at','preview_video_url','access_tiers','program_session_id'])) THEN RAISE EXCEPTION 'POSTCONDITION FAILED: curriculum projection %.%',client_role,r.attname; END IF;
  END LOOP;
  IF has_table_privilege(client_role,'public.payment_accounts','TRUNCATE') OR has_table_privilege(client_role,'public.payment_accounts','REFERENCES') OR has_table_privilege(client_role,'public.payment_accounts','TRIGGER') THEN RAISE EXCEPTION 'POSTCONDITION FAILED: non-RLS account privilege'; END IF;
 END LOOP;
 FOR r IN SELECT attname FROM pg_attribute WHERE attrelid='public.in_app_notifications'::regclass AND attnum>0 AND NOT attisdropped LOOP
  IF has_column_privilege('authenticated','public.in_app_notifications',r.attname,'UPDATE') IS DISTINCT FROM (r.attname='is_read') THEN RAISE EXCEPTION 'POSTCONDITION FAILED: notification update column %',r.attname; END IF;
 END LOOP;
 IF has_column_privilege('anon','public.marketing_program_curriculum','video_url','SELECT') OR has_column_privilege('authenticated','public.marketing_program_curriculum','video_url','SELECT') OR has_table_privilege('anon','public.marketing_leads_crm','SELECT') OR has_table_privilege('authenticated','public.marketing_leads_crm','SELECT') OR has_column_privilege('authenticated','public.in_app_notifications','title','UPDATE') OR has_table_privilege('authenticated','public.payment_accounts','TRUNCATE') OR has_function_privilege('anon','public.sync_curriculum_lms_and_marketing(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'POSTCONDITION FAILED: effective privilege'; END IF;
END $post$;
COMMIT;
