-- Draft only. Restores the previous policy; does not touch attendance records.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.attendances IN ACCESS EXCLUSIVE MODE;

DO $expected_end_state$
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (
    SELECT FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'attendances'
      AND p.policyname = 'lms_scope_self_checkin' AND p.cmd = 'INSERT' AND p.permissive = 'PERMISSIVE'
      AND p.roles = ARRAY['authenticated'::name] AND p.qual IS NULL
      AND regexp_replace(p.with_check, '[[:space:]]+', ' ', 'g') =
        '((app_my_role() = ''siswa''::user_role) AND (user_id = auth.uid()) AND app_is_active_student(app_session_batch_id(session_id)) AND (source = ''roll_call_online''::attendance_source) AND (recorded_by IS NULL) AND (EXISTS ( SELECT FROM sessions s WHERE ((s.id = attendances.session_id) AND (s.status = ''ongoing''::text)))))'
  ) THEN
    RAISE EXCEPTION 'attendance rollback: self-check-in policy drift';
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc p WHERE p.oid = to_regprocedure('public.admin_average_attendance_v1()')
      AND p.prokind = 'f' AND p.proowner = 'postgres'::regrole AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
      AND p.prorettype = 'integer'::regtype AND NOT p.proretset AND NOT p.prosecdef AND NOT p.proisstrict
      AND p.provolatile = 's' AND p.proparallel = 'u' AND NOT p.proleakproof
      AND p.proconfig = ARRAY['search_path=""'] AND p.procost = 100 AND p.prorows = 0 AND p.prosupport = 0
      AND p.proacl = '{postgres=X/postgres,authenticated=X/postgres}'::aclitem[]
      AND md5(p.prosrc) = 'a54eeceda4a3860cc582f6c1c3f0d9e7'
  ) THEN
    RAISE EXCEPTION 'attendance rollback: summary function or ACL drift';
  END IF;
END;
$expected_end_state$;

ALTER POLICY lms_scope_self_checkin ON public.attendances
WITH CHECK (
  public.app_my_role() = 'siswa'::public.user_role
  AND user_id = auth.uid()
  AND public.app_is_active_student(public.app_session_batch_id(session_id))
  AND source = 'roll_call_online'::public.attendance_source
  AND recorded_by IS NULL
);
DROP FUNCTION public.admin_average_attendance_v1() RESTRICT;
COMMIT;
