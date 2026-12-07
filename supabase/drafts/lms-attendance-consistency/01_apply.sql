-- Draft only. Run as postgres with psql -X -f after separate rollout approval.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.attendances IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.enrollments, public.sessions IN SHARE UPDATE EXCLUSIVE MODE;
\ir 00_preflight_read_only.sql

ALTER POLICY lms_scope_self_checkin ON public.attendances
WITH CHECK (
  public.app_my_role() = 'siswa'::public.user_role
  AND user_id = auth.uid()
  AND public.app_is_active_student(public.app_session_batch_id(session_id))
  AND source = 'roll_call_online'::public.attendance_source
  AND recorded_by IS NULL
  AND EXISTS (SELECT FROM public.sessions s WHERE s.id = attendances.session_id AND s.status = 'ongoing')
);

CREATE FUNCTION public.admin_average_attendance_v1()
RETURNS integer LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $summary$
BEGIN
  IF current_user <> 'authenticated' OR public.app_is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH held_by_batch AS (
      SELECT s.batch_id, count(*) AS held
      FROM public.sessions s
      WHERE s.batch_id IS NOT NULL AND (
        s.started_at IS NOT NULL OR s.ended_at IS NOT NULL
        OR coalesce(s.status, 'not_started') NOT IN ('not_started', 'cancelled')
        OR EXISTS (SELECT FROM public.attendances a WHERE a.session_id = s.id)
      )
      GROUP BY s.batch_id
    ), present_by_enrollment AS (
      SELECT s.batch_id, a.user_id, count(DISTINCT a.session_id) AS attended
      FROM public.attendances a JOIN public.sessions s ON s.id = a.session_id
      WHERE s.batch_id IS NOT NULL AND a.user_id IS NOT NULL
      GROUP BY s.batch_id, a.user_id
    )
    SELECT round(avg(CASE
      WHEN e.attendance_percentage BETWEEN 0 AND 100 THEN e.attendance_percentage
      WHEN h.held > 0 THEN round(100.0 * coalesce(p.attended, 0) / h.held, 2)
    END))::integer
    FROM public.enrollments e
    LEFT JOIN held_by_batch h ON h.batch_id = e.batch_id
    LEFT JOIN present_by_enrollment p ON p.batch_id = e.batch_id AND p.user_id = e.user_id
  );
END;
$summary$;

-- Supabase default privileges can include API roles as well as PUBLIC.
REVOKE ALL ON FUNCTION public.admin_average_attendance_v1() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_average_attendance_v1() TO authenticated;
DO $acl$
BEGIN
  IF NOT (SELECT count(*) = 2 AND bool_and(privilege_type = 'EXECUTE' AND grantor = 'postgres'::regrole
      AND (grantee = 'postgres'::regrole OR (grantee = 'authenticated'::regrole AND NOT is_grantable)))
    FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl)
    WHERE p.oid = 'public.admin_average_attendance_v1()'::regprocedure)
    OR has_function_privilege('anon', 'public.admin_average_attendance_v1()', 'EXECUTE') THEN
    RAISE EXCEPTION 'attendance apply: unexpected summary ACL';
  END IF;
END;
$acl$;
COMMIT;
