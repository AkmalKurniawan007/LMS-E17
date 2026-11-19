-- PHASE 4C-1: trusted mentor assignments BEFORE enrollment read isolation.
-- LOCAL DRAFT ONLY. Do not run without separate staging/compatibility approval.
-- Requires reviewed phase 3 admin helper/users.role guard; PostgreSQL 17+.
-- Does not require or execute drafts 000004/000005/000006.
-- Preserve the existing SELECT policy and authenticated admin session DML.
-- No row/role/tier/backfill changes; no enrollment/content policies changed.
BEGIN;

DO $$
DECLARE v_policies text[];
BEGIN
  IF current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Draf ini memerlukan PostgreSQL 17+ (MAINTAIN).' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.batch_mentors')
      AND relkind = 'r' AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: batch_mentors harus berupa tabel dengan RLS aktif.' USING ERRCODE = '55000';
  END IF;
  -- Serialize relation DDL/writes before inspecting policies. Busy table => stop, not wait indefinitely.
  LOCK TABLE public.batch_mentors IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.batch_mentors')
      AND attnum > 0 AND NOT attisdropped
    HAVING array_agg(attname::text ORDER BY attname::text) = ARRAY['batch_id', 'mentor_id']::text[]
      AND bool_and(atttypid = 'pg_catalog.uuid'::regtype AND attnotnull)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom batch_mentors berbeda dari snapshot yang direview.' USING ERRCODE = '55000';
  END IF;
  -- Policy names alone are insufficient: verify commands, roles and expressions too.
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'batch_mentors';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Allow delete for authenticated users', 'Allow insert for authenticated users',
    'Allow select for authenticated users', 'Allow update for authenticated users'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'batch_mentors'
      AND NOT (
        permissive = 'PERMISSIVE' AND roles = ARRAY['authenticated']::name[]
        AND cmd = CASE policyname
          WHEN 'Allow insert for authenticated users' THEN 'INSERT'
          WHEN 'Allow update for authenticated users' THEN 'UPDATE'
          WHEN 'Allow delete for authenticated users' THEN 'DELETE'
          WHEN 'Allow select for authenticated users' THEN 'SELECT'
          ELSE 'UNEXPECTED' END
        AND CASE WHEN cmd = 'INSERT' THEN qual IS NULL ELSE
          regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g')
            IN ('app_is_lms_member', 'public.app_is_lms_member') END
        AND CASE WHEN cmd IN ('INSERT', 'UPDATE') THEN
          regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g')
            IN ('app_is_lms_member', 'public.app_is_lms_member')
          ELSE with_check IS NULL END
      )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy batch_mentors berubah/bertambah. Periksa read-only; jangan replay/bypass.' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_admin()')
      AND prosecdef AND prorettype = 'pg_catalog.bool'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.guard_users_role()')
      AND prosecdef AND prorettype = 'pg_catalog.trigger'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.users')
      AND tgname = 'guard_users_role_trg' AND tgtype = 23 AND tgenabled = 'O'
      AND tgfoid = to_regprocedure('public.guard_users_role()')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper admin/guard role fase 3 belum memenuhi metadata prasyarat.' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')) <> 3
    OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated') AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: SQL role aplikasi tidak sesuai batas RLS yang direview.' USING ERRCODE = '55000';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.app_is_admin()', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Admin session tidak dapat menjalankan helper policy app_is_admin.' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.guard_batch_mentor_mutation()') IS NOT NULL OR EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.batch_mentors') AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Guard/trigger batch_mentors sudah ada; jangan overwrite atau replay DDL.' USING ERRCODE = '55000';
  END IF;
END $$;

CREATE FUNCTION public.guard_batch_mentor_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_effective_role text;
BEGIN
  -- Definer owner is NOT caller authority. Never use JWT role text as SQL authority.
  v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);
  IF v_effective_role NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
      RAISE EXCEPTION 'Akses ditolak: Penugasan mentor hanya boleh diubah oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_batch_mentor_mutation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_batch_mentor_mutation_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.batch_mentors
  FOR EACH ROW EXECUTE FUNCTION public.guard_batch_mentor_mutation();

DROP POLICY "Allow insert for authenticated users" ON public.batch_mentors;
DROP POLICY "Allow update for authenticated users" ON public.batch_mentors;
DROP POLICY "Allow delete for authenticated users" ON public.batch_mentors;

CREATE POLICY batch_mentors_admin_insert ON public.batch_mentors
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());
CREATE POLICY batch_mentors_admin_update ON public.batch_mentors
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin())
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());
CREATE POLICY batch_mentors_admin_delete ON public.batch_mentors
  FOR DELETE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin());

-- TRUNCATE bypasses row triggers/RLS. Preserve authenticated IUD for admin UI.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.batch_mentors FROM PUBLIC, anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.batch_mentors FROM authenticated;
DO $$
DECLARE v_column record;
BEGIN
  FOR v_column IN SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.batch_mentors'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.batch_mentors FROM PUBLIC, anon',
      v_column.attname
    );
    EXECUTE format(
      'REVOKE REFERENCES (%1$I) ON TABLE public.batch_mentors FROM authenticated', v_column.attname
    );
  END LOOP;
END $$;

DO $$
DECLARE v_privilege text;
BEGIN
  IF has_table_privilege('anon', 'public.batch_mentors', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.batch_mentors', 'INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.batch_mentors', 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.batch_mentors', 'REFERENCES') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Izin mutasi anon/bypass RLS masih tersedia, termasuk inherited grants.' USING ERRCODE = '55000';
  END IF;
  IF has_function_privilege('anon', 'public.guard_batch_mentor_mutation()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.guard_batch_mentor_mutation()', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: EXECUTE guard masih tersedia bagi browser.' USING ERRCODE = '55000';
  END IF;
  FOREACH v_privilege IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('authenticated', 'public.batch_mentors', v_privilege)
      OR NOT has_table_privilege('service_role', 'public.batch_mentors', v_privilege) THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Jalur admin session/service_role kehilangan izin %.', v_privilege USING ERRCODE = '55000';
    END IF;
  END LOOP;
END $$;

COMMIT;
