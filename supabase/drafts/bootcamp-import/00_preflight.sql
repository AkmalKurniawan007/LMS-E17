-- Run with psql -v ON_ERROR_STOP=1. No data or schema writes.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
DO $$
DECLARE
  expected record;
  f record;
  tbl text;
BEGIN
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) <> 3
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND (rolsuper OR pg_has_role(oid,'postgres'::regrole,'MEMBER') OR rolbypassrls IS DISTINCT FROM (rolname='service_role')))
    OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER')
    -- Neither private table may be read by another API role via inheritance or SET ROLE.
    OR pg_has_role('anon','authenticated','USAGE') OR pg_has_role('service_role','authenticated','USAGE')
    OR pg_has_role('anon','authenticated','SET') OR pg_has_role('service_role','authenticated','SET') THEN
    RAISE EXCEPTION 'preflight_api_role_drift';
  END IF;
  IF NOT has_schema_privilege('service_role','public','USAGE')
    OR NOT has_schema_privilege('authenticated','public','USAGE')
    OR NOT has_schema_privilege('authenticated','auth','USAGE')
    OR NOT coalesce(has_function_privilege('authenticated',(SELECT p.oid FROM pg_proc p
      WHERE p.pronamespace='auth'::regnamespace AND p.proname='uid' AND p.pronargs=0),'EXECUTE'),false) THEN
    RAISE EXCEPTION 'preflight_api_usage_drift';
  END IF;
  -- Apply revokes API roles and PUBLIC directly; grants to other roles survive, inherited or not.
  IF EXISTS (SELECT FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole='postgres'::regrole AND d.defaclnamespace IN (0,'public'::regnamespace)
      AND d.defaclobjtype IN ('r','f')
      AND a.grantee NOT IN (0,'postgres'::regrole,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole)) THEN
    RAISE EXCEPTION 'preflight_default_acl_drift';
  END IF;

  FOR expected IN SELECT * FROM (VALUES
    ('app_is_admin','900fe66c6d1834ba4e84da55a3222be8','s','{authenticated,postgres,service_role}'::text[]),
    ('app_my_role','6e4f6dff524d133049614584659709d5','s','{authenticated,postgres,service_role}'::text[]),
    ('guard_users_role','421a58545adad2f5d801bd83e9ecaf3f','v','{authenticated,postgres,service_role}'::text[]),
    ('guard_enrollments_canonical_order','8612f032add58e37e8f9cc07a535b2e4','v','{postgres}'::text[])
  ) AS t(name,hash,volatility,execute_roles) LOOP
    SELECT p.prosrc,p.proowner,p.proacl,p.prosecdef,p.proconfig,p.provolatile INTO f
    FROM pg_proc p WHERE p.oid=to_regprocedure(format('public.%I()',expected.name));
    IF NOT FOUND OR md5(f.prosrc) <> expected.hash OR f.proowner <> 'postgres'::regrole OR NOT f.prosecdef
      OR f.proconfig IS DISTINCT FROM ARRAY['search_path=""'] OR f.provolatile::text <> expected.volatility
      OR (SELECT array_agg(r.rolname::text ORDER BY r.rolname::text COLLATE "C") FROM aclexplode(f.proacl) a
          LEFT JOIN pg_roles r ON r.oid=a.grantee) IS DISTINCT FROM expected.execute_roles
      OR EXISTS (SELECT FROM aclexplode(f.proacl) a
                 WHERE a.grantor <> f.proowner OR a.privilege_type <> 'EXECUTE' OR a.is_grantable) THEN
      RAISE EXCEPTION 'preflight_function_drift: %', expected.name;
    END IF;
  END LOOP;

  FOR expected IN SELECT * FROM (VALUES
    ('enrollments_user_batch_unique','UNIQUE (user_id, batch_id)'),
    ('enrollments_pkey','PRIMARY KEY (id)'),
    ('enrollments_user_id_fkey','FOREIGN KEY (user_id) REFERENCES users(id)'),
    ('enrollments_batch_id_fkey','FOREIGN KEY (batch_id) REFERENCES batches(id)'),
    ('enrollments_enrollment_source_check',$capture$CHECK ((enrollment_source = ANY (ARRAY['manual_admin'::text, 'web_checkout'::text, 'bulk_import'::text, 'marketing'::text])))$capture$),
    ('enrollments_tier_check',$capture$CHECK ((tier = ANY (ARRAY['expert'::text, 'complete'::text, 'bootcamp'::text])))$capture$)
  ) AS t(name,definition) LOOP
    IF NOT EXISTS (SELECT FROM pg_constraint c WHERE c.conrelid='public.enrollments'::regclass
      AND c.conname=expected.name AND c.convalidated AND NOT c.condeferrable
      AND pg_get_constraintdef(c.oid)=expected.definition) THEN
      RAISE EXCEPTION 'preflight_enrollments_constraint_drift: %', expected.name;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT FROM pg_constraint c JOIN pg_index i ON i.indexrelid=c.conindid
    WHERE c.conrelid='public.users'::regclass AND c.conname='users_pkey' AND c.contype='p'
      AND c.convalidated AND NOT c.condeferrable AND i.indisvalid AND i.indisready
      AND pg_get_constraintdef(c.oid)='PRIMARY KEY (id)') THEN
    RAISE EXCEPTION 'preflight_users_profile_fk_drift';
  END IF;

  FOR expected IN SELECT * FROM (VALUES
    ('users','guard_users_role_trg','CREATE TRIGGER guard_users_role_trg BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION guard_users_role()'),
    ('enrollments','trg_guard_enrollments_canonical_order','CREATE TRIGGER trg_guard_enrollments_canonical_order BEFORE INSERT OR DELETE OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION guard_enrollments_canonical_order()')
  ) AS t(tbl,name,definition) LOOP
    IF NOT EXISTS (SELECT FROM pg_trigger g WHERE g.tgrelid=format('public.%I',expected.tbl)::regclass
      AND g.tgname=expected.name AND g.tgenabled='O' AND pg_get_triggerdef(g.oid)=expected.definition) THEN
      RAISE EXCEPTION 'preflight_trigger_drift: %', expected.name;
    END IF;
  END LOOP;

  FOREACH tbl IN ARRAY ARRAY['users','enrollments','batches','bulk_import_jobs'] LOOP
    IF NOT EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace
                   AND c.relname=tbl AND c.relrowsecurity) THEN
      RAISE EXCEPTION 'preflight_table_rls_drift: %', tbl;
    END IF;
    -- Captured arwdDxtm for postgres/service_role and all users grants; arwdm otherwise.
    IF EXISTS (
      WITH captured AS (
        SELECT r.oid AS grantee,'postgres'::regrole::oid AS grantor,p.privilege_type,false AS is_grantable
        FROM pg_roles r CROSS JOIN LATERAL unnest(CASE WHEN tbl='users' OR r.rolname IN ('postgres','service_role')
          THEN ARRAY['INSERT','SELECT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']
          ELSE ARRAY['INSERT','SELECT','UPDATE','DELETE','MAINTAIN'] END) p(privilege_type)
        WHERE r.rolname IN ('postgres','anon','authenticated','service_role')
      ), actual AS (
        SELECT a.grantee,a.grantor,a.privilege_type,a.is_grantable
        FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
        WHERE c.relnamespace='public'::regnamespace AND c.relname=tbl
      )
      (SELECT * FROM captured EXCEPT ALL SELECT * FROM actual)
      UNION ALL
      (SELECT * FROM actual EXCEPT ALL SELECT * FROM captured)
    ) THEN
      RAISE EXCEPTION 'preflight_table_acl_drift: %', tbl;
    END IF;
  END LOOP;

  IF NOT has_schema_privilege('postgres','public','USAGE') OR NOT has_schema_privilege('postgres','public','CREATE')
    OR NOT pg_has_role('postgres',(SELECT relowner FROM pg_class WHERE oid='public.users'::regclass),'USAGE')
    OR NOT has_table_privilege('postgres','public.users','SELECT') OR NOT has_table_privilege('postgres','public.users','UPDATE')
    OR NOT has_column_privilege('postgres','public.users','id','REFERENCES')
    OR NOT has_table_privilege('postgres','public.batches','SELECT')
    OR NOT has_table_privilege('postgres','public.enrollments','SELECT')
    OR NOT has_table_privilege('postgres','public.enrollments','INSERT')
    OR NOT has_column_privilege('postgres','public.enrollments','id','REFERENCES')
    OR NOT has_table_privilege('postgres','public.checkout_bundle_placements_v2','SELECT') THEN
    RAISE EXCEPTION 'preflight_postgres_privileges_missing';
  END IF;
  IF EXISTS (
    SELECT FROM pg_class c WHERE c.oid IN ('public.users'::regclass,'public.batches'::regclass,'public.enrollments'::regclass)
      AND c.relrowsecurity
      AND NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname='postgres' AND (r.rolsuper OR r.rolbypassrls))
      AND (c.relforcerowsecurity OR NOT pg_has_role('postgres',c.relowner,'USAGE'))
  ) THEN
    RAISE EXCEPTION 'preflight_postgres_rls_drift';
  END IF;

  IF EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid='public.users'::regclass
             AND a.attname='current_status' AND NOT a.attisdropped)
    OR EXISTS (SELECT FROM pg_constraint c WHERE c.conrelid='public.users'::regclass AND c.conname='users_current_status_check')
    OR EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace
               AND c.relname IN ('bootcamp_document_requirements','bootcamp_document_requirements_pkey',
                                 'bootcamp_participant_profiles','bootcamp_participant_profiles_pkey'))
    OR EXISTS (SELECT FROM pg_type t WHERE t.typnamespace='public'::regnamespace
               AND t.typname IN ('bootcamp_document_requirements','_bootcamp_document_requirements',
                                 'bootcamp_participant_profiles','_bootcamp_participant_profiles'))
    OR EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='bootcamp_import_participant_v1') THEN
    RAISE EXCEPTION 'preflight_bootcamp_name_conflict';
  END IF;
END $$;
COMMIT;
