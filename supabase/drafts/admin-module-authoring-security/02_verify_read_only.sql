-- Read-only verification. Does not invoke mutation APIs, change grants, or reveal video URLs.
BEGIN READ ONLY;
SET LOCAL search_path = '';
DO $$
DECLARE signature text; f record; t regclass;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.admin_list_course_modules_v1(uuid)',
    'public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean)',
    'public.admin_archive_course_module_v1(uuid,uuid)',
    'public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean)',
    'public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid)'
  ] LOOP
    SELECT p.*,r.rolname INTO f FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
      WHERE p.oid=pg_catalog.to_regprocedure(signature);
    IF NOT FOUND THEN RAISE EXCEPTION 'Missing API: %',signature; END IF;
    IF NOT f.prosecdef OR f.rolname<>'postgres' OR f.proconfig IS DISTINCT FROM ARRAY['search_path=""']
      OR f.prorettype<>'jsonb'::regtype
      OR NOT pg_catalog.has_function_privilege('authenticated',f.oid,'EXECUTE')
      OR pg_catalog.has_function_privilege('anon',f.oid,'EXECUTE')
      OR pg_catalog.has_function_privilege('service_role',f.oid,'EXECUTE')
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(f.proacl) a WHERE a.grantee NOT IN ('authenticated'::regrole,'postgres'::regrole) OR a.is_grantable) THEN
      RAISE EXCEPTION 'Unexpected API privilege/configuration: %',signature;
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['public.course_modules'::regclass,'public.course_module_lessons'::regclass] LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid=t AND relrowsecurity AND relforcerowsecurity AND relowner='postgres'::regrole)
      OR pg_catalog.has_table_privilege('authenticated',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      OR pg_catalog.has_table_privilege('service_role',t,'INSERT,UPDATE,DELETE,TRUNCATE')
      OR NOT pg_catalog.has_table_privilege('service_role',t,'SELECT')
      OR pg_catalog.has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') THEN
      RAISE EXCEPTION 'Unexpected table privilege/RLS state: %',t;
    END IF;
  END LOOP;
  IF pg_catalog.has_column_privilege('authenticated','public.course_module_lessons','video_url','SELECT')
    OR pg_catalog.has_column_privilege('anon','public.course_module_lessons','video_url','SELECT')
    OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid='public.course_module_lessons'::regclass
      AND tgname='trg_guard_course_module_lesson_publication' AND tgenabled='O' AND tgtype=23
      AND tgfoid='public.guard_course_module_lesson_publication()'::regprocedure) THEN
    RAISE EXCEPTION 'Private video or canonical publication boundary changed';
  END IF;
END $$;
SELECT c.oid::regclass AS table_name,c.relowner::regrole AS owner,c.relrowsecurity,c.relforcerowsecurity,c.relacl
FROM pg_catalog.pg_class c WHERE c.oid IN ('public.course_modules'::regclass,'public.course_module_lessons'::regclass);
SELECT p.oid::regprocedure AS api,p.proowner::regrole AS owner,p.prosecdef,p.proconfig,p.proacl
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('admin_list_course_modules_v1','admin_save_course_module_v1','admin_archive_course_module_v1','admin_save_course_module_lesson_v1','admin_archive_course_module_lesson_v1') ORDER BY p.proname;
COMMIT;
