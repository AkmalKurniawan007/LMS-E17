-- Applied to the shared Supabase database as migration 20261207061408 (lms_attendance_consistency_v1).
-- Exported payload md5 061db6bc5770f741e0ac73afee60eda2; rollback: supabase/drafts/lms-attendance-consistency/02_rollback.sql.
-- Draft only. Run as postgres with psql -X -f after separate rollout approval.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.attendances IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.enrollments, public.sessions IN SHARE UPDATE EXCLUSIVE MODE;
-- Metadata only. Also executed under the apply transaction's locks via psql \ir.
DO $preflight$
DECLARE
  r record;
BEGIN
  PERFORM set_config('search_path', 'pg_catalog, public', true);
  IF current_user <> 'postgres' OR to_regprocedure('public.admin_average_attendance_v1()') IS NOT NULL THEN
    RAISE EXCEPTION 'attendance preflight: expected postgres and no existing summary function';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon')
     OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated')
     OR EXISTS (SELECT FROM pg_roles WHERE (rolsuper OR rolbypassrls)
       AND (pg_has_role('authenticated', oid, 'MEMBER') OR pg_has_role('anon', oid, 'MEMBER'))) THEN
    RAISE EXCEPTION 'attendance preflight: unexpected API roles';
  END IF;
  FOR r IN SELECT unnest(ARRAY['public.attendances', 'public.enrollments', 'public.sessions']) AS relation LOOP
    IF NOT EXISTS (SELECT FROM pg_class c WHERE c.oid = to_regclass(r.relation)
      AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relispartition
      AND NOT pg_has_role('authenticated', c.relowner, 'MEMBER')
      AND NOT pg_has_role('anon', c.relowner, 'MEMBER')
      AND has_table_privilege('authenticated', c.oid, 'SELECT')
      AND has_table_privilege('authenticated', c.oid, 'INSERT')) THEN
      RAISE EXCEPTION 'attendance preflight: table, RLS or privilege drift: %', r.relation;
    END IF;
  END LOOP;
  IF EXISTS (SELECT FROM pg_inherits WHERE inhparent IN ('public.attendances'::regclass,
       'public.enrollments'::regclass, 'public.sessions'::regclass))
     OR EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public.attendances'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'attendance preflight: unexpected inheritance or attendance trigger';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('public.attendances', 'session_id', 'uuid'), ('public.attendances', 'user_id', 'uuid'),
    ('public.attendances', 'recorded_by', 'uuid'), ('public.attendances', 'source', 'public.attendance_source'),
    ('public.sessions', 'id', 'uuid'), ('public.sessions', 'batch_id', 'uuid'),
    ('public.sessions', 'status', 'text'), ('public.sessions', 'started_at', 'timestamptz'),
    ('public.sessions', 'ended_at', 'timestamptz'), ('public.enrollments', 'batch_id', 'uuid'),
    ('public.enrollments', 'user_id', 'uuid'), ('public.enrollments', 'attendance_percentage', 'numeric')
  ) AS x(relation, col, typ) LOOP
    IF NOT EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = to_regclass(r.relation)
      AND a.attname = r.col AND a.atttypid = to_regtype(r.typ) AND a.attnum > 0 AND NOT a.attisdropped) THEN
      RAISE EXCEPTION 'attendance preflight: column drift: %.%', r.relation, r.col;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attname = 'id'
    WHERE i.indrelid = 'public.sessions'::regclass AND i.indisunique AND i.indisvalid
      AND i.indpred IS NULL AND i.indnkeyatts = 1 AND i.indkey[0] = a.attnum AND a.attnotnull) THEN
    RAISE EXCEPTION 'attendance preflight: expected unique non-null session ID';
  END IF;

  -- Fingerprints of the captured helper bodies (whitespace normalized), not of arbitrary deployments.
  FOR r IN SELECT * FROM (VALUES
    ('app_my_role()', 'user_role', true, false, 'b5fd0e97cac64203e3a85694d92f8670'),
    ('app_is_admin()', 'boolean', true, false, 'e452641b6a848a4e13ce8a2d8e1ea6f1'),
    ('app_is_assigned_mentor(uuid)', 'boolean', true, true, 'f465f95d1bcf50763f4628506ab642d4'),
    ('app_is_active_student(uuid)', 'boolean', true, true, '325361487e9292d9e70d2c00f25905c3'),
    ('app_is_graduated_student(uuid)', 'boolean', true, true, '8f5f885b1e2f7e8902b41121419eb12d'),
    ('app_can_manage_batch(uuid)', 'boolean', false, false, '68d33f4d81ff55af5755d68e0eb26672'),
    ('app_can_view_batch(uuid)', 'boolean', false, false, 'e90298cb5ec048829e7dc05ea51bb4e4'),
    ('app_session_batch_id(uuid)', 'uuid', false, false, '93430640f970027bad7f5d03a7c8de44')
  ) AS x(signature, typ, definer, rls_off, body_md5) LOOP
    IF NOT EXISTS (SELECT FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.oid = to_regprocedure('public.' || r.signature) AND p.prokind = 'f' AND NOT p.proretset
        AND p.prorettype = to_regtype(r.typ) AND p.prosecdef = r.definer AND NOT p.proisstrict
        AND p.proowner = 'postgres'::regrole AND p.provolatile = 's' AND l.lanname = 'sql'
        AND p.proconfig = CASE WHEN r.rls_off THEN ARRAY['search_path=""', 'row_security=off'] ELSE ARRAY['search_path=""'] END
        AND md5(btrim(regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g'))) = r.body_md5
        AND has_function_privilege('authenticated', p.oid, 'EXECUTE')) THEN
      RAISE EXCEPTION 'attendance preflight: helper drift: %', r.signature;
    END IF;
  END LOOP;

  -- Compare the whole policy set, so PUBLIC, inherited, renamed or extra policies cannot slip through.
  IF EXISTS (
    WITH expected(tablename, policyname, cmd, qual, with_check) AS (VALUES
      ('attendances', 'lms_scope_admin', 'ALL', 'app_is_admin()', 'app_is_admin()'),
      ('attendances', 'lms_scope_batch_manage', 'ALL', 'app_can_manage_batch(app_session_batch_id(session_id))', 'app_can_manage_batch(app_session_batch_id(session_id))'),
      ('attendances', 'lms_scope_self_checkin', 'INSERT', NULL, '((app_my_role() = ''siswa''::user_role) AND (user_id = auth.uid()) AND app_is_active_student(app_session_batch_id(session_id)) AND (source = ''roll_call_online''::attendance_source) AND (recorded_by IS NULL))'),
      ('attendances', 'lms_scope_self_read', 'SELECT', '((app_my_role() = ''siswa''::user_role) AND (user_id = auth.uid()) AND (app_is_active_student(app_session_batch_id(session_id)) OR app_is_graduated_student(app_session_batch_id(session_id))))', NULL),
      ('enrollments', 'lms_scope_admin', 'ALL', 'app_is_admin()', 'app_is_admin()'),
      ('enrollments', 'lms_scope_batch_manage_read', 'SELECT', 'app_can_manage_batch(batch_id)', NULL),
      ('enrollments', 'lms_scope_self_read', 'SELECT', '((app_my_role() = ''siswa''::user_role) AND (user_id = auth.uid()))', NULL),
      ('sessions', 'lms_scope_admin', 'ALL', 'app_is_admin()', 'app_is_admin()'),
      ('sessions', 'lms_scope_batch_manage', 'ALL', 'app_can_manage_batch(batch_id)', 'app_can_manage_batch(batch_id)'),
      ('sessions', 'lms_scope_batch_read', 'SELECT', 'app_can_view_batch(batch_id)', NULL)
    ), e AS (SELECT *, 'PERMISSIVE'::text AS mode, ARRAY['authenticated'::name] AS roles FROM expected),
    actual AS (
      SELECT tablename::text, policyname::text, cmd, qual, with_check, permissive, roles FROM pg_policies
      WHERE schemaname = 'public' AND tablename IN ('attendances', 'enrollments', 'sessions')
    )
    (SELECT * FROM actual EXCEPT SELECT * FROM e) UNION ALL (SELECT * FROM e EXCEPT SELECT * FROM actual)
  ) THEN
    RAISE EXCEPTION 'attendance preflight: policy set drift';
  END IF;
END;
$preflight$;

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
