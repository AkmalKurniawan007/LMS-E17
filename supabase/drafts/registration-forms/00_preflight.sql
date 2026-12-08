-- Read-only. Re-run with separately approved catalog review before any rollout.
BEGIN READ ONLY;
DO $$
DECLARE f record;
BEGIN
  IF current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION 'preflight_requires_postgresql_17';
  END IF;
  SELECT p.prosrc, p.prosecdef, p.provolatile, p.proconfig, p.proacl, p.proowner INTO f
    FROM pg_proc p WHERE p.oid=to_regprocedure('public.app_is_admin()');
  IF NOT FOUND OR md5(f.prosrc) <> '900fe66c6d1834ba4e84da55a3222be8' OR NOT f.prosecdef OR f.provolatile <> 's'
     OR f.proowner <> 'postgres'::regrole OR f.proconfig IS DISTINCT FROM ARRAY['search_path=""']
     OR (SELECT array_agg(a.grantee ORDER BY a.grantee) FROM aclexplode(f.proacl) a WHERE a.privilege_type='EXECUTE')
        IS DISTINCT FROM (SELECT array_agg(oid ORDER BY oid) FROM pg_roles WHERE rolname IN ('postgres','authenticated','service_role')) THEN
    RAISE EXCEPTION 'preflight_app_is_admin_drift';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role' AND rolbypassrls)
     OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated') AND (rolbypassrls OR rolsuper))
     OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER') THEN
    RAISE EXCEPTION 'preflight_api_role_drift';
  END IF;
  IF (SELECT count(*) FROM pg_class WHERE oid IN ('storage.objects'::regclass,'storage.buckets'::regclass)
        AND relrowsecurity AND NOT pg_has_role('anon',relowner,'MEMBER') AND NOT pg_has_role('authenticated',relowner,'MEMBER')) <> 2 THEN
    RAISE EXCEPTION 'preflight_storage_rls_drift';
  END IF;
  -- 01_apply.sql runs as postgres (asserted there); check that role even when preflight runs as a read-only user.
  IF NOT has_table_privilege('postgres', 'storage.objects', 'SELECT') OR NOT has_table_privilege('postgres', 'storage.objects', 'UPDATE') THEN
    RAISE EXCEPTION 'preflight_storage_objects_for_share_privileges_missing: postgres needs SELECT and UPDATE on storage.objects for submit_registration_v1 (SELECT ... FOR SHARE)';
  END IF;
  IF EXISTS (SELECT FROM storage.buckets WHERE id IN ('registration-files','registration-headers') OR name IN ('registration-files','registration-headers'))
     OR EXISTS (SELECT FROM pg_policy WHERE polrelid IN ('storage.objects'::regclass,'storage.buckets'::regclass) AND polname='e17_registration_bucket_boundary')
     OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname LIKE 'registration\_%')
     OR EXISTS (SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname = ANY (ARRAY['create_registration_form_v1','finalize_registration_orphans_v1','get_public_registration_form_v1','get_registration_uploads_v1','list_registration_orphans_v1','prepare_registration_upload_v1','prune_registration_metadata_v1','registration_definition_v1','registration_lock_draft_v1','registration_lock_form_v1','registration_rate_take_v1','registration_require_admin_v1','registration_system_questions_v1','registration_valid_uploads_v1','save_registration_form_v1','set_registration_form_open_v1','set_registration_response_status_v1','start_registration_draft_v1','submit_registration_v1'])) THEN
    RAISE EXCEPTION 'preflight_registration_name_conflict';
  END IF;
END $$;
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check FROM pg_policies
WHERE schemaname='storage' AND tablename IN ('objects','buckets') ORDER BY tablename, policyname;
COMMIT;
