-- Run with psql -v ON_ERROR_STOP=1; reads no participant data. Tahap 1 must already be installed.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
DO $$
DECLARE
  tbl text;
  expected record;
  f record;
  uid_fn oid;
  storage_policy_grants json;
BEGIN
  SELECT p.oid INTO uid_fn FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='auth' AND p.proname='uid' AND p.pronargs=0;
  IF current_setting('server_version_num')::int < 170000 THEN
    RAISE EXCEPTION 'preflight_requires_postgresql_17';
  END IF;
  IF to_regclass('public.bootcamp_document_requirements') IS NULL
    OR to_regprocedure('public.bootcamp_import_participant_v1(uuid,uuid,uuid,text,text,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'preflight_requires_bootcamp_import';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) <> 3
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND (rolsuper OR pg_has_role(oid,'postgres'::regrole,'MEMBER') OR rolbypassrls IS DISTINCT FROM (rolname='service_role')))
    OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER')
    OR pg_has_role('anon','authenticated','USAGE') OR pg_has_role('service_role','authenticated','USAGE') THEN
    RAISE EXCEPTION 'preflight_api_role_drift';
  END IF;
  IF NOT has_schema_privilege('authenticated','public','USAGE') OR NOT has_schema_privilege('authenticated','auth','USAGE')
    OR NOT has_schema_privilege('service_role','public','USAGE') OR NOT has_schema_privilege('service_role','storage','USAGE')
    OR NOT coalesce(has_function_privilege('authenticated',uid_fn,'EXECUTE'),false) THEN
    RAISE EXCEPTION 'preflight_api_usage_drift';
  END IF;
  -- Only grants that apply revokes (or the owner) may survive comparison with the reviewed grant model.
  IF EXISTS (SELECT FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole='postgres'::regrole AND d.defaclnamespace IN (0,'public'::regnamespace)
      AND d.defaclobjtype IN ('r','f')
      AND a.grantee NOT IN (0,'postgres'::regrole,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole)) THEN
    RAISE EXCEPTION 'preflight_default_acl_drift';
  END IF;

  FOR expected IN SELECT * FROM (VALUES
    ('app_is_admin','900fe66c6d1834ba4e84da55a3222be8','{authenticated,postgres,service_role}'::text[]),
    ('app_my_role','6e4f6dff524d133049614584659709d5','{authenticated,postgres,service_role}'::text[])
  ) AS t(name,hash,execute_roles) LOOP
    SELECT p.prosrc,p.proowner,p.proacl,p.prosecdef,p.proconfig,p.provolatile INTO f
    FROM pg_proc p WHERE p.oid=to_regprocedure(format('public.%I()',expected.name));
    IF NOT FOUND OR md5(f.prosrc) <> expected.hash OR f.proowner <> 'postgres'::regrole OR NOT f.prosecdef
      OR f.proconfig IS DISTINCT FROM ARRAY['search_path=""'] OR f.provolatile <> 's'
      OR (SELECT array_agg(r.rolname::text ORDER BY r.rolname::text COLLATE "C") FROM aclexplode(f.proacl) a
          LEFT JOIN pg_roles r ON r.oid=a.grantee) IS DISTINCT FROM expected.execute_roles
      OR EXISTS (SELECT FROM aclexplode(f.proacl) a
        WHERE a.grantee=0 OR a.grantor<>f.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable) THEN
      RAISE EXCEPTION 'preflight_function_drift: %',expected.name;
    END IF;
  END LOOP;

  FOREACH tbl IN ARRAY ARRAY['users','enrollments','bootcamp_document_requirements'] LOOP
    IF NOT EXISTS (SELECT FROM pg_class c WHERE c.oid=to_regclass('public.'||tbl)
      AND c.relrowsecurity AND c.relowner='postgres'::regrole AND NOT c.relforcerowsecurity) THEN
      RAISE EXCEPTION 'preflight_table_rls_drift: %',tbl;
    END IF;
    -- users/enrollments: prod-capture/catalog.json; marker: exact ACL expected from Tahap 1 apply.
    IF EXISTS (
      WITH captured AS (
        SELECT r.oid AS grantee,'postgres'::regrole::oid AS grantor,p.privilege_type,false AS is_grantable
        FROM pg_roles r CROSS JOIN LATERAL unnest(CASE
          WHEN r.rolname='postgres' OR (tbl<>'bootcamp_document_requirements' AND (tbl='users' OR r.rolname='service_role'))
            THEN ARRAY['INSERT','SELECT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']
          WHEN tbl='enrollments' THEN ARRAY['INSERT','SELECT','UPDATE','DELETE','MAINTAIN']
          WHEN r.rolname='authenticated' THEN ARRAY['SELECT'] ELSE ARRAY[]::text[] END) p(privilege_type)
        WHERE r.rolname IN ('postgres','anon','authenticated','service_role')
      ), actual AS (
        SELECT a.grantee,a.grantor,a.privilege_type,a.is_grantable
        FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid=to_regclass('public.'||tbl)
      )
      (SELECT * FROM captured EXCEPT ALL SELECT * FROM actual)
      UNION ALL (SELECT * FROM actual EXCEPT ALL SELECT * FROM captured)
    ) OR EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=to_regclass('public.'||tbl) AND a.attacl IS NOT NULL) THEN
      RAISE EXCEPTION 'preflight_table_acl_drift: %',tbl;
    END IF;
  END LOOP;
  IF (SELECT array_agg(polname::text ORDER BY polname) FROM pg_policy
      WHERE polrelid='public.bootcamp_document_requirements'::regclass)
    IS DISTINCT FROM ARRAY['bootcamp_document_requirements_admin_read','bootcamp_document_requirements_owner_read']
    OR EXISTS (SELECT FROM pg_policy p WHERE p.polrelid='public.bootcamp_document_requirements'::regclass
      AND (NOT p.polpermissive OR p.polcmd<>'r' OR p.polroles<>ARRAY['authenticated'::regrole::oid]
        OR p.polwithcheck IS NOT NULL OR pg_get_expr(p.polqual,p.polrelid) IS DISTINCT FROM CASE p.polname
          WHEN 'bootcamp_document_requirements_admin_read' THEN 'app_is_admin()' ELSE '(user_id = auth.uid())' END)) THEN
    RAISE EXCEPTION 'preflight_marker_policy_drift';
  END IF;

  -- No Production Storage catalog capture was supplied. Require its security/privilege invariants;
  -- report the live baseline below for separate review instead of inventing exact grants.
  IF EXISTS (SELECT FROM pg_class c WHERE c.oid IN ('storage.objects'::regclass,'storage.buckets'::regclass)
      AND (NOT c.relrowsecurity OR pg_has_role('anon',c.relowner,'MEMBER') OR pg_has_role('authenticated',c.relowner,'MEMBER'))) THEN
    RAISE EXCEPTION 'preflight_storage_rls_drift';
  END IF;
  IF EXISTS (SELECT FROM pg_class c WHERE c.oid IN ('storage.objects'::regclass,'storage.buckets'::regclass)
      AND (has_table_privilege('anon',c.oid,'TRUNCATE') OR has_table_privilege('authenticated',c.oid,'TRUNCATE')))
    OR NOT has_table_privilege('service_role','storage.buckets','SELECT')
    OR NOT (has_table_privilege('service_role','storage.objects','SELECT') AND has_table_privilege('service_role','storage.objects','INSERT')
      AND has_table_privilege('service_role','storage.objects','UPDATE') AND has_table_privilege('service_role','storage.objects','DELETE')) THEN
    RAISE EXCEPTION 'preflight_storage_acl_drift';
  END IF;
  IF NOT has_schema_privilege('postgres','public','USAGE') OR NOT has_schema_privilege('postgres','public','CREATE')
    OR NOT has_schema_privilege('postgres','storage','USAGE') OR NOT has_schema_privilege('postgres','auth','USAGE')
    OR NOT coalesce(has_function_privilege('postgres',uid_fn,'EXECUTE'),false)
    OR NOT has_table_privilege('postgres','public.users','SELECT') OR NOT has_table_privilege('postgres','public.users','UPDATE')
    OR NOT has_column_privilege('postgres','public.users','id','REFERENCES')
    OR NOT has_table_privilege('postgres','public.enrollments','SELECT')
    OR NOT has_table_privilege('postgres','public.bootcamp_document_requirements','SELECT')
    OR NOT has_table_privilege('postgres','storage.objects','SELECT') OR NOT has_table_privilege('postgres','storage.objects','UPDATE')
    OR NOT has_table_privilege('postgres','storage.buckets','SELECT') OR NOT has_table_privilege('postgres','storage.buckets','INSERT')
    OR NOT has_table_privilege('postgres','storage.buckets','DELETE') THEN
    RAISE EXCEPTION 'preflight_postgres_privileges_missing';
  END IF;
  -- Only the registered server-level Supabase setting can delegate policy DDL; a session placeholder cannot.
  SELECT CASE WHEN setting IS JSON OBJECT WITH UNIQUE KEYS THEN setting::json->'postgres' END
  INTO storage_policy_grants FROM pg_settings WHERE name='supautils.policy_grants' AND context='sighup';
  IF json_typeof(storage_policy_grants) IS DISTINCT FROM 'array' THEN
    storage_policy_grants := NULL;
  ELSIF EXISTS (SELECT FROM json_array_elements(storage_policy_grants) g(item) WHERE json_typeof(g.item)<>'string') THEN
    storage_policy_grants := NULL;
  END IF;
  -- Delegation handles policy DDL, not the PUBLIC RLS filter seen by a non-owner at runtime.
  IF EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.oid IN ('storage.objects'::regclass,'storage.buckets'::regclass)
    AND ((NOT pg_has_role('postgres',c.relowner,'USAGE') AND NOT EXISTS (
      SELECT FROM json_array_elements_text(storage_policy_grants) g(relation)
      WHERE g.relation COLLATE "C"=format('%I.%I',n.nspname,c.relname)
    )) OR ((c.relforcerowsecurity OR NOT pg_has_role('postgres',c.relowner,'USAGE')) AND NOT EXISTS (
      SELECT FROM pg_roles WHERE rolname='postgres' AND (rolsuper OR rolbypassrls))))) THEN
    RAISE EXCEPTION 'preflight_postgres_storage_owner_or_rls_drift';
  END IF;
  -- Conflict checks must see *all* bucket rows; never rely on the runner's Storage policies.
  IF row_security_active('storage.buckets'::regclass) THEN
    RAISE EXCEPTION 'preflight_runner_cannot_see_all_buckets';
  END IF;
  IF EXISTS (SELECT FROM storage.buckets WHERE id='participant-documents' OR name='participant-documents')
    OR EXISTS (SELECT FROM pg_policy p WHERE p.polrelid IN ('storage.objects'::regclass,'storage.buckets'::regclass)
      AND p.polname='e17_participant_documents_boundary')
    OR EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace
      AND c.relname IN ('participant_documents','participant_documents_pkey'))
    OR EXISTS (SELECT FROM pg_type t WHERE t.typnamespace='public'::regnamespace
      AND t.typname IN ('participant_documents','_participant_documents'))
    OR EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
      AND p.proname IN ('participant_document_record_v1','my_bootcamp_missing_documents_v1','bootcamp_reminder_blocked_users_v1')) THEN
    RAISE EXCEPTION 'preflight_documents_name_conflict';
  END IF;
END $$;
SELECT c.oid::regclass AS storage_table,c.relowner::regrole AS owner,c.relacl,c.relrowsecurity,c.relforcerowsecurity
FROM pg_class c WHERE c.oid IN ('storage.objects'::regclass,'storage.buckets'::regclass) ORDER BY 1;
SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies
WHERE schemaname='storage' AND tablename IN ('buckets','objects') ORDER BY tablename,policyname;
COMMIT;
