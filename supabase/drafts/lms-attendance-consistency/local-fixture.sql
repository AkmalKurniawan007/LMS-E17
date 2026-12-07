-- Isolated synthetic fixture: catalog and relevant policy helpers from prod-baseline.md.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE TYPE public.user_role AS ENUM ('admin', 'mentor', 'siswa');
CREATE TYPE public.attendance_source AS ENUM ('roll_call_online', 'manual');
CREATE TYPE public.enrollment_status AS ENUM ('aktif', 'lulus');
CREATE TABLE public.users (id uuid PRIMARY KEY, role public.user_role);
CREATE TABLE public.batch_mentors (batch_id uuid, mentor_id uuid);
CREATE TABLE public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, batch_id uuid,
  status public.enrollment_status, attendance_percentage numeric, UNIQUE (user_id, batch_id)
);
CREATE TABLE public.sessions (
  id uuid PRIMARY KEY, batch_id uuid, status text, started_at timestamptz, ended_at timestamptz
);
CREATE TABLE public.attendances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid, user_id uuid, recorded_by uuid,
  source public.attendance_source NOT NULL, created_at timestamptz, UNIQUE (session_id, user_id)
);
GRANT SELECT, INSERT ON public.attendances, public.sessions, public.enrollments TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

CREATE FUNCTION public.app_my_role() RETURNS public.user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select u.role from public.users u where u.id = auth.uid()
$$;
CREATE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)
$$;
CREATE FUNCTION public.app_is_assigned_mentor(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
  SELECT public.app_my_role() = 'mentor' AND EXISTS (
    SELECT FROM public.batch_mentors m WHERE m.batch_id = p_batch_id AND m.mentor_id = auth.uid()
  );
$$;
CREATE FUNCTION public.app_is_active_student(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'aktif'
  );
$$;
CREATE FUNCTION public.app_is_graduated_student(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'lulus'
  );
$$;
CREATE FUNCTION public.app_can_manage_batch(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.app_is_admin() OR public.app_is_assigned_mentor(p_batch_id);
$$;
CREATE FUNCTION public.app_can_view_batch(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.app_can_manage_batch(p_batch_id) OR public.app_is_active_student(p_batch_id) OR public.app_is_graduated_student(p_batch_id);
$$;
CREATE FUNCTION public.app_session_batch_id(p_session_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.sessions s WHERE s.id = p_session_id;
$$;
DO $$
DECLARE helper regprocedure;
BEGIN
  FOR helper IN SELECT oid::regprocedure FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'app_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', helper);
  END LOOP;
END;
$$;

ALTER TABLE public.attendances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY lms_scope_admin ON public.attendances FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY lms_scope_batch_manage ON public.attendances FOR ALL TO authenticated USING (public.app_can_manage_batch(public.app_session_batch_id(session_id))) WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));
CREATE POLICY lms_scope_self_checkin ON public.attendances FOR INSERT TO authenticated
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid()
    AND public.app_is_active_student(public.app_session_batch_id(session_id)) AND source = 'roll_call_online' AND recorded_by IS NULL);
CREATE POLICY lms_scope_self_read ON public.attendances FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid()
    AND (public.app_is_active_student(public.app_session_batch_id(session_id)) OR public.app_is_graduated_student(public.app_session_batch_id(session_id))));
CREATE POLICY lms_scope_admin ON public.enrollments FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY lms_scope_batch_manage_read ON public.enrollments FOR SELECT TO authenticated USING (public.app_can_manage_batch(batch_id));
CREATE POLICY lms_scope_self_read ON public.enrollments FOR SELECT TO authenticated USING (public.app_my_role() = 'siswa' AND user_id = auth.uid());
CREATE POLICY lms_scope_admin ON public.sessions FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY lms_scope_batch_manage ON public.sessions FOR ALL TO authenticated USING (public.app_can_manage_batch(batch_id)) WITH CHECK (public.app_can_manage_batch(batch_id));
CREATE POLICY lms_scope_batch_read ON public.sessions FOR SELECT TO authenticated USING (public.app_can_view_batch(batch_id));

-- Snapshot table ACLs to catch any grants by the draft. No fixture rows yet.
CREATE TABLE public.fixture_table_acl AS
  SELECT oid, relacl FROM pg_class WHERE oid IN ('public.attendances'::regclass, 'public.enrollments'::regclass, 'public.sessions'::regclass);
