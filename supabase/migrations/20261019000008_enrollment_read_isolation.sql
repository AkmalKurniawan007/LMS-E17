-- PHASE 4C-2 LOCAL DRAFT ONLY. Do not execute without separate rollout approval.
-- Requires phase 3 and drafts 000005/000006/000007; not a rollout instruction.
-- Isolates raw enrollment SELECT only. Does NOT grant class/content capabilities.
-- Owner sees own rows including NULL tier/inactive history; mentor must have current
-- DB role mentor AND trusted assignment. Admin/service maintenance preserved.
-- batch_mentors SELECT is deliberately unchanged (UI/nested-join compatibility).
BEGIN;

DO $$
DECLARE v_table text; v_policies text[]; v_trigger record;
BEGIN
  IF current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Draf memerlukan PostgreSQL 17+.' USING ERRCODE = '55000';
  END IF;
  -- Migration executor, NOT application caller: helper owner must bypass table RLS.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Pembuat helper harus role migrasi tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments') AND relkind = 'r' AND relrowsecurity)
    OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('public.batch_mentors') AND relkind = 'r' AND relrowsecurity) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kedua tabel harus ada dengan RLS aktif.' USING ERRCODE = '55000';
  END IF;
  LOCK TABLE public.batch_mentors, public.enrollments IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.enrollments')
      AND attname = 'tier' AND NOT attisdropped AND atttypid = 'pg_catalog.text'::regtype) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tier eksplisit 000006 belum tersedia.' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.app_is_assigned_mentor(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper sudah ada/parsial; jangan overwrite/replay.' USING ERRCODE = '55000';
  END IF;
  FOREACH v_table IN ARRAY ARRAY['enrollments', 'batch_mentors'] LOOP
    SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
    FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table;
    IF v_policies IS DISTINCT FROM ARRAY[
      'Allow select for authenticated users', v_table || '_admin_delete',
      v_table || '_admin_insert', v_table || '_admin_update'
    ]::text[] OR EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = v_table
      AND NOT (roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE' AND (
        (policyname = 'Allow select for authenticated users' AND cmd = 'SELECT' AND with_check IS NULL
          AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g') IN ('app_is_lms_member', 'public.app_is_lms_member'))
        OR (policyname = v_table || '_admin_insert' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = v_table || '_admin_update' AND cmd = 'UPDATE'
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin'
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = v_table || '_admin_delete' AND cmd = 'DELETE' AND with_check IS NULL
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
      ))
    ) THEN
      RAISE EXCEPTION 'PRECHECK GAGAL: Policy % tidak sesuai fondasi mutasi yang direview.', v_table USING ERRCODE = '55000';
    END IF;
  END LOOP;
  -- Validate binding/timing/security metadata for all prerequisite row guards.
  FOR v_trigger IN SELECT * FROM (VALUES
    ('public.users', 'guard_users_role_trg', 'public.guard_users_role()', 23, true),
    ('public.enrollments', 'guard_enrollment_mutation_trg', 'public.guard_enrollment_mutation()', 31, true),
    ('public.enrollments', 'guard_enrollment_tier_required_trg', 'public.guard_enrollment_tier_required()', 23, false),
    ('public.batch_mentors', 'guard_batch_mentor_mutation_trg', 'public.guard_batch_mentor_mutation()', 31, true)
  ) AS required_guards(relname, trigger_name, signature, trigger_type, is_definer) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = to_regclass(v_trigger.relname) AND t.tgname = v_trigger.trigger_name
        AND t.tgtype = v_trigger.trigger_type AND t.tgenabled = 'O'
        AND p.oid = to_regprocedure(v_trigger.signature)
        AND p.prorettype = 'pg_catalog.trigger'::regtype AND p.prosecdef = v_trigger.is_definer
        AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
    ) THEN
      RAISE EXCEPTION 'PRECHECK GAGAL: Guard prasyarat % tidak sesuai.', v_trigger.trigger_name USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.batch_mentors') AND NOT tgisinternal) <> 1
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.enrollments') AND NOT tgisinternal) <> 2 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ada trigger tambahan yang belum direview.' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_admin()')
      AND prosecdef AND prorettype = 'pg_catalog.bool'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig)))
    OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated' AND NOT rolsuper AND NOT rolbypassrls)
    OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon' AND NOT rolsuper AND NOT rolbypassrls)
    OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper/SQL role aplikasi tidak sesuai.' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles r JOIN pg_class c ON c.oid IN (to_regclass('public.enrollments'), to_regclass('public.batch_mentors'))
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Role browser memiliki/mewarisi role owner tabel dan dapat melewati RLS.' USING ERRCODE = '55000';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.app_is_admin()', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Admin helper tidak dapat dipakai policy.' USING ERRCODE = '55000';
  END IF;
  -- Reject drift in existing mutation privilege boundaries before read isolation.
  IF has_table_privilege('anon', 'public.batch_mentors', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.batch_mentors', 'INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.batch_mentors', 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.batch_mentors', 'REFERENCES')
    OR has_table_privilege('anon', 'public.enrollments', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.enrollments', 'INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.enrollments', 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.enrollments', 'REFERENCES')
    OR has_function_privilege('anon', 'public.guard_enrollment_mutation()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.guard_enrollment_mutation()', 'EXECUTE')
    OR has_function_privilege('anon', 'public.guard_batch_mentor_mutation()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.guard_batch_mentor_mutation()', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fondasi mutasi enrollment/mentor mengalami drift privilege.' USING ERRCODE = '55000';
  END IF;
END $$;

-- Caller identity is derived INSIDE the helper, never supplied as a parameter.
-- No enrollment reads, no row projections: avoids policy recursion and arbitrary-user lookup.
CREATE FUNCTION public.app_is_assigned_mentor(p_batch_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.batch_mentors bm
    JOIN public.users u ON u.id = bm.mentor_id
    WHERE bm.batch_id = $1 AND bm.mentor_id = auth.uid() AND u.role = 'mentor'
  );
$function$;
REVOKE ALL ON FUNCTION public.app_is_assigned_mentor(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_is_assigned_mentor(uuid) TO authenticated, service_role;

DROP POLICY "Allow select for authenticated users" ON public.enrollments;
CREATE POLICY enrollments_scoped_select ON public.enrollments
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND (
    user_id = auth.uid() OR public.app_is_admin() OR public.app_is_assigned_mentor(batch_id)
  ));

REVOKE SELECT ON TABLE public.enrollments FROM PUBLIC, anon;
DO $$
DECLARE v_column record;
BEGIN
  FOR v_column IN SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.enrollments'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format('REVOKE SELECT (%I) ON TABLE public.enrollments FROM PUBLIC, anon', v_column.attname);
  END LOOP;
END $$;
DO $$
DECLARE v_privilege text; v_role text;
BEGIN
  IF has_table_privilege('anon', 'public.enrollments', 'SELECT')
    OR has_any_column_privilege('anon', 'public.enrollments', 'SELECT')
    OR has_function_privilege('anon', 'public.app_is_assigned_mentor(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: SELECT/EXECUTE anon masih tersedia, termasuk inherited grants.' USING ERRCODE = '55000';
  END IF;
  FOREACH v_role IN ARRAY ARRAY['authenticated', 'service_role'] LOOP
    FOREACH v_privilege IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      IF NOT has_table_privilege(v_role, 'public.enrollments', v_privilege) THEN
        RAISE EXCEPTION 'POSTCHECK GAGAL: Jalur % kehilangan izin %.', v_role, v_privilege USING ERRCODE = '55000';
      END IF;
    END LOOP;
    IF NOT has_function_privilege(v_role, 'public.app_is_assigned_mentor(uuid)', 'EXECUTE') THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Jalur % tidak dapat memakai helper.', v_role USING ERRCODE = '55000';
    END IF;
  END LOOP;
END $$;
COMMIT;
