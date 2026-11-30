-- Applied to the shared Supabase database as migration 20261129071010 (lms_rls_batch_scope_v1).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 5218beed74b9ff96c8a8370b7a63f931.
-- REVIEW ONLY: shared-DB LMS policy cutover for the 2026-11-29 capture.
-- Derived from 20261126100000; no historical schema/RPC/chat/payment changes.
-- Apply as postgres with psql -X -v ON_ERROR_STOP=1 after app compatibility review.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

-- Serialize catalog checks with policy DDL and keep the whole cutover atomic.
LOCK TABLE public.attendance_tokens, public.attendances, public.audit_logs, public.batch_mentors,
  public.batch_weight_requests, public.batches, public.bulk_import_jobs, public.certificates,
  public.enrollments, public.manual_grades, public.material_progress, public.materials,
  public.portfolios, public.program_materials, public.program_quiz_questions, public.program_quizzes,
  public.program_sessions, public.program_tasks, public.programs, public.quiz_attempts,
  public.quiz_questions, public.quizzes, public.session_unlocks, public.sessions,
  public.task_submissions, public.tasks IN ACCESS EXCLUSIVE MODE;

DO $precheck$
DECLARE
  t text;
  f record;
  p record;
  n integer;
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = current_user AND rolbypassrls)
     OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('authenticated', 'anon') AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'LMS precheck: expected postgres migration owner and non-bypass API roles';
  END IF;
  FOR f IN SELECT * FROM (VALUES
    ('public.app_my_role()', '6e4f6dff524d133049614584659709d5', 'search_path=""', 'public.user_role'),
    ('public.app_is_admin()', '900fe66c6d1834ba4e84da55a3222be8', 'search_path=""', 'boolean'),
    ('public.app_is_lms_member()', '3b462c87841b2383f20155b8fbe0bddb', 'search_path=public', 'boolean')
  ) AS baseline(signature, body_md5, path_setting, result_type) LOOP
    IF NOT EXISTS (
      SELECT FROM pg_proc x JOIN pg_language l ON l.oid = x.prolang
      WHERE x.oid = to_regprocedure(f.signature) AND md5(x.prosrc) = f.body_md5
        AND x.prosecdef AND x.provolatile = 's' AND x.proconfig = ARRAY[f.path_setting]
        AND x.prorettype = to_regtype(f.result_type) AND l.lanname = 'sql'
        AND x.proowner = 'postgres'::regrole
    ) THEN RAISE EXCEPTION 'LMS precheck: helper drift: %', f.signature; END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['public.app_is_assigned_mentor(uuid)', 'public.app_is_active_student(uuid)', 'public.app_is_graduated_student(uuid)', 'public.app_can_manage_batch(uuid)', 'public.app_can_view_batch(uuid)', 'public.app_session_batch_id(uuid)', 'public.app_task_batch_id(uuid)', 'public.app_quiz_batch_id(uuid)', 'public.app_material_batch_id(uuid)', 'public.app_enrollment_batch_id(uuid)'] LOOP
    IF to_regprocedure(t) IS NOT NULL THEN RAISE EXCEPTION 'LMS precheck: unexpected existing helper %', t; END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY[
    'attendance_tokens', 'attendances', 'audit_logs', 'batch_mentors',
    'batch_weight_requests', 'batches', 'bulk_import_jobs', 'certificates',
    'enrollments', 'manual_grades', 'material_progress', 'materials',
    'portfolios', 'program_materials', 'program_quiz_questions', 'program_quizzes',
    'program_sessions', 'program_tasks', 'programs', 'quiz_attempts',
    'quiz_questions', 'quizzes', 'session_unlocks', 'sessions',
    'task_submissions', 'tasks'
  ] LOOP
    IF NOT EXISTS (
      SELECT FROM pg_class c WHERE c.oid = to_regclass('public.' || t)
        AND c.relkind = 'r' AND c.relowner = 'postgres'::regrole AND c.relrowsecurity AND NOT c.relforcerowsecurity
        AND c.relacl::text = '{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}'
    ) THEN RAISE EXCEPTION 'LMS precheck: table, owner, RLS or ACL drift on %', t; END IF;
    n := 0;
    FOR p IN SELECT * FROM pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      n := n + 1;
      IF p.cmd NOT IN ('DELETE', 'INSERT', 'SELECT', 'UPDATE')
        OR p.policyname <> format('Allow %s for authenticated users', lower(p.cmd))
        OR p.permissive <> 'PERMISSIVE' OR p.roles <> ARRAY['authenticated'::name]
        OR p.qual IS DISTINCT FROM (CASE WHEN p.cmd <> 'INSERT' THEN 'app_is_lms_member()' END)
        OR p.with_check IS DISTINCT FROM (CASE WHEN p.cmd IN ('INSERT', 'UPDATE') THEN 'app_is_lms_member()' END)
      THEN RAISE EXCEPTION 'LMS precheck: policy drift on %.%', t, p.policyname; END IF;
    END LOOP;
    IF n <> 4 THEN RAISE EXCEPTION 'LMS precheck: expected four captured policies on %, found %', t, n; END IF;
  END LOOP;
END;
$precheck$;

-- Only assignment/active-enrollment predicates bypass RLS to avoid recursion.
CREATE FUNCTION public.app_is_assigned_mentor(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
  SELECT public.app_my_role() = 'mentor' AND EXISTS (
    SELECT FROM public.batch_mentors m WHERE m.batch_id = p_batch_id AND m.mentor_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.app_is_assigned_mentor(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_assigned_mentor(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_is_active_student(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'aktif'
  );
$$;
REVOKE ALL ON FUNCTION public.app_is_active_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_active_student(uuid) TO authenticated, service_role;

-- Read-only alumni access: graduated (lulus) enrollments only. Never used by write predicates.
CREATE FUNCTION public.app_is_graduated_student(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'lulus'
  );
$$;
REVOKE ALL ON FUNCTION public.app_is_graduated_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_is_graduated_student(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_can_manage_batch(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.app_is_admin() OR public.app_is_assigned_mentor(p_batch_id);
$$;
REVOKE ALL ON FUNCTION public.app_can_manage_batch(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_can_manage_batch(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_can_view_batch(p_batch_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.app_can_manage_batch(p_batch_id) OR public.app_is_active_student(p_batch_id) OR public.app_is_graduated_student(p_batch_id);
$$;
REVOKE ALL ON FUNCTION public.app_can_view_batch(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_can_view_batch(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_session_batch_id(p_session_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT s.batch_id FROM public.sessions s WHERE s.id = p_session_id;
$$;
REVOKE ALL ON FUNCTION public.app_session_batch_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_session_batch_id(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_task_batch_id(p_task_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.app_session_batch_id(t.session_id) FROM public.tasks t WHERE t.id = p_task_id;
$$;
REVOKE ALL ON FUNCTION public.app_task_batch_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_task_batch_id(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_quiz_batch_id(p_quiz_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.app_session_batch_id(q.session_id) FROM public.quizzes q WHERE q.id = p_quiz_id;
$$;
REVOKE ALL ON FUNCTION public.app_quiz_batch_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_quiz_batch_id(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_material_batch_id(p_material_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT public.app_session_batch_id(m.session_id) FROM public.materials m WHERE m.id = p_material_id;
$$;
REVOKE ALL ON FUNCTION public.app_material_batch_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_material_batch_id(uuid) TO authenticated, service_role;

CREATE FUNCTION public.app_enrollment_batch_id(p_enrollment_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT e.batch_id FROM public.enrollments e WHERE e.id = p_enrollment_id;
$$;
REVOKE ALL ON FUNCTION public.app_enrollment_batch_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_enrollment_batch_id(uuid) TO authenticated, service_role;

DROP POLICY "Allow delete for authenticated users" ON public.attendance_tokens;
DROP POLICY "Allow insert for authenticated users" ON public.attendance_tokens;
DROP POLICY "Allow select for authenticated users" ON public.attendance_tokens;
DROP POLICY "Allow update for authenticated users" ON public.attendance_tokens;
DROP POLICY "Allow delete for authenticated users" ON public.attendances;
DROP POLICY "Allow insert for authenticated users" ON public.attendances;
DROP POLICY "Allow select for authenticated users" ON public.attendances;
DROP POLICY "Allow update for authenticated users" ON public.attendances;
DROP POLICY "Allow delete for authenticated users" ON public.audit_logs;
DROP POLICY "Allow insert for authenticated users" ON public.audit_logs;
DROP POLICY "Allow select for authenticated users" ON public.audit_logs;
DROP POLICY "Allow update for authenticated users" ON public.audit_logs;
DROP POLICY "Allow delete for authenticated users" ON public.batch_mentors;
DROP POLICY "Allow insert for authenticated users" ON public.batch_mentors;
DROP POLICY "Allow select for authenticated users" ON public.batch_mentors;
DROP POLICY "Allow update for authenticated users" ON public.batch_mentors;
DROP POLICY "Allow delete for authenticated users" ON public.batch_weight_requests;
DROP POLICY "Allow insert for authenticated users" ON public.batch_weight_requests;
DROP POLICY "Allow select for authenticated users" ON public.batch_weight_requests;
DROP POLICY "Allow update for authenticated users" ON public.batch_weight_requests;
DROP POLICY "Allow delete for authenticated users" ON public.batches;
DROP POLICY "Allow insert for authenticated users" ON public.batches;
DROP POLICY "Allow select for authenticated users" ON public.batches;
DROP POLICY "Allow update for authenticated users" ON public.batches;
DROP POLICY "Allow delete for authenticated users" ON public.bulk_import_jobs;
DROP POLICY "Allow insert for authenticated users" ON public.bulk_import_jobs;
DROP POLICY "Allow select for authenticated users" ON public.bulk_import_jobs;
DROP POLICY "Allow update for authenticated users" ON public.bulk_import_jobs;
DROP POLICY "Allow delete for authenticated users" ON public.certificates;
DROP POLICY "Allow insert for authenticated users" ON public.certificates;
DROP POLICY "Allow select for authenticated users" ON public.certificates;
DROP POLICY "Allow update for authenticated users" ON public.certificates;
DROP POLICY "Allow delete for authenticated users" ON public.enrollments;
DROP POLICY "Allow insert for authenticated users" ON public.enrollments;
DROP POLICY "Allow select for authenticated users" ON public.enrollments;
DROP POLICY "Allow update for authenticated users" ON public.enrollments;
DROP POLICY "Allow delete for authenticated users" ON public.manual_grades;
DROP POLICY "Allow insert for authenticated users" ON public.manual_grades;
DROP POLICY "Allow select for authenticated users" ON public.manual_grades;
DROP POLICY "Allow update for authenticated users" ON public.manual_grades;
DROP POLICY "Allow delete for authenticated users" ON public.material_progress;
DROP POLICY "Allow insert for authenticated users" ON public.material_progress;
DROP POLICY "Allow select for authenticated users" ON public.material_progress;
DROP POLICY "Allow update for authenticated users" ON public.material_progress;
DROP POLICY "Allow delete for authenticated users" ON public.materials;
DROP POLICY "Allow insert for authenticated users" ON public.materials;
DROP POLICY "Allow select for authenticated users" ON public.materials;
DROP POLICY "Allow update for authenticated users" ON public.materials;
DROP POLICY "Allow delete for authenticated users" ON public.portfolios;
DROP POLICY "Allow insert for authenticated users" ON public.portfolios;
DROP POLICY "Allow select for authenticated users" ON public.portfolios;
DROP POLICY "Allow update for authenticated users" ON public.portfolios;
DROP POLICY "Allow delete for authenticated users" ON public.program_materials;
DROP POLICY "Allow insert for authenticated users" ON public.program_materials;
DROP POLICY "Allow select for authenticated users" ON public.program_materials;
DROP POLICY "Allow update for authenticated users" ON public.program_materials;
DROP POLICY "Allow delete for authenticated users" ON public.program_quiz_questions;
DROP POLICY "Allow insert for authenticated users" ON public.program_quiz_questions;
DROP POLICY "Allow select for authenticated users" ON public.program_quiz_questions;
DROP POLICY "Allow update for authenticated users" ON public.program_quiz_questions;
DROP POLICY "Allow delete for authenticated users" ON public.program_quizzes;
DROP POLICY "Allow insert for authenticated users" ON public.program_quizzes;
DROP POLICY "Allow select for authenticated users" ON public.program_quizzes;
DROP POLICY "Allow update for authenticated users" ON public.program_quizzes;
DROP POLICY "Allow delete for authenticated users" ON public.program_sessions;
DROP POLICY "Allow insert for authenticated users" ON public.program_sessions;
DROP POLICY "Allow select for authenticated users" ON public.program_sessions;
DROP POLICY "Allow update for authenticated users" ON public.program_sessions;
DROP POLICY "Allow delete for authenticated users" ON public.program_tasks;
DROP POLICY "Allow insert for authenticated users" ON public.program_tasks;
DROP POLICY "Allow select for authenticated users" ON public.program_tasks;
DROP POLICY "Allow update for authenticated users" ON public.program_tasks;
DROP POLICY "Allow delete for authenticated users" ON public.programs;
DROP POLICY "Allow insert for authenticated users" ON public.programs;
DROP POLICY "Allow select for authenticated users" ON public.programs;
DROP POLICY "Allow update for authenticated users" ON public.programs;
DROP POLICY "Allow delete for authenticated users" ON public.quiz_attempts;
DROP POLICY "Allow insert for authenticated users" ON public.quiz_attempts;
DROP POLICY "Allow select for authenticated users" ON public.quiz_attempts;
DROP POLICY "Allow update for authenticated users" ON public.quiz_attempts;
DROP POLICY "Allow delete for authenticated users" ON public.quiz_questions;
DROP POLICY "Allow insert for authenticated users" ON public.quiz_questions;
DROP POLICY "Allow select for authenticated users" ON public.quiz_questions;
DROP POLICY "Allow update for authenticated users" ON public.quiz_questions;
DROP POLICY "Allow delete for authenticated users" ON public.quizzes;
DROP POLICY "Allow insert for authenticated users" ON public.quizzes;
DROP POLICY "Allow select for authenticated users" ON public.quizzes;
DROP POLICY "Allow update for authenticated users" ON public.quizzes;
DROP POLICY "Allow delete for authenticated users" ON public.session_unlocks;
DROP POLICY "Allow insert for authenticated users" ON public.session_unlocks;
DROP POLICY "Allow select for authenticated users" ON public.session_unlocks;
DROP POLICY "Allow update for authenticated users" ON public.session_unlocks;
DROP POLICY "Allow delete for authenticated users" ON public.sessions;
DROP POLICY "Allow insert for authenticated users" ON public.sessions;
DROP POLICY "Allow select for authenticated users" ON public.sessions;
DROP POLICY "Allow update for authenticated users" ON public.sessions;
DROP POLICY "Allow delete for authenticated users" ON public.task_submissions;
DROP POLICY "Allow insert for authenticated users" ON public.task_submissions;
DROP POLICY "Allow select for authenticated users" ON public.task_submissions;
DROP POLICY "Allow update for authenticated users" ON public.task_submissions;
DROP POLICY "Allow delete for authenticated users" ON public.tasks;
DROP POLICY "Allow insert for authenticated users" ON public.tasks;
DROP POLICY "Allow select for authenticated users" ON public.tasks;
DROP POLICY "Allow update for authenticated users" ON public.tasks;

CREATE POLICY lms_scope_admin ON public.attendance_tokens FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.attendance_tokens FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY lms_scope_admin ON public.attendances FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.attendances FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY lms_scope_self_checkin ON public.attendances FOR INSERT TO authenticated
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND public.app_is_active_student(public.app_session_batch_id(session_id))
    AND source = 'roll_call_online' AND recorded_by IS NULL);

CREATE POLICY lms_scope_self_read ON public.attendances FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND (public.app_is_active_student(public.app_session_batch_id(session_id)) OR public.app_is_graduated_student(public.app_session_batch_id(session_id))));

CREATE POLICY lms_scope_admin ON public.audit_logs FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.batch_mentors FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_read ON public.batch_mentors FOR SELECT TO authenticated
  USING (public.app_can_view_batch(batch_id));

CREATE POLICY lms_scope_admin ON public.batch_weight_requests FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.batches FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_read ON public.batches FOR SELECT TO authenticated
  USING (public.app_can_view_batch(id));

CREATE POLICY lms_scope_admin ON public.bulk_import_jobs FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.certificates FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage_read ON public.certificates FOR SELECT TO authenticated
  USING (public.app_can_manage_batch(public.app_enrollment_batch_id(enrollment_id)));

CREATE POLICY lms_scope_self_read ON public.certificates FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.id = enrollment_id AND e.user_id = auth.uid()
  ));

CREATE POLICY lms_scope_admin ON public.enrollments FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage_read ON public.enrollments FOR SELECT TO authenticated
  USING (public.app_can_manage_batch(batch_id));

CREATE POLICY lms_scope_self_read ON public.enrollments FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid());

CREATE POLICY lms_scope_admin ON public.manual_grades FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.manual_grades FOR ALL TO authenticated
  USING ((enrollment_id IS NOT NULL OR task_submission_id IS NOT NULL)
    AND (enrollment_id IS NULL OR public.app_can_manage_batch(public.app_enrollment_batch_id(enrollment_id)))
    AND (task_submission_id IS NULL OR public.app_can_manage_batch(public.app_task_batch_id((SELECT ts.task_id FROM public.task_submissions ts WHERE ts.id = task_submission_id))))
    AND (enrollment_id IS NULL OR task_submission_id IS NULL OR public.app_enrollment_batch_id(enrollment_id) = public.app_task_batch_id((SELECT ts.task_id FROM public.task_submissions ts WHERE ts.id = task_submission_id))))
  WITH CHECK ((enrollment_id IS NOT NULL OR task_submission_id IS NOT NULL)
    AND (enrollment_id IS NULL OR public.app_can_manage_batch(public.app_enrollment_batch_id(enrollment_id)))
    AND (task_submission_id IS NULL OR public.app_can_manage_batch(public.app_task_batch_id((SELECT ts.task_id FROM public.task_submissions ts WHERE ts.id = task_submission_id))))
    AND (enrollment_id IS NULL OR task_submission_id IS NULL OR public.app_enrollment_batch_id(enrollment_id) = public.app_task_batch_id((SELECT ts.task_id FROM public.task_submissions ts WHERE ts.id = task_submission_id))));

CREATE POLICY lms_scope_self_read ON public.manual_grades FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa'
    AND (enrollment_id IS NOT NULL OR task_submission_id IS NOT NULL)
    AND (enrollment_id IS NULL OR EXISTS (SELECT FROM public.enrollments e WHERE e.id = enrollment_id AND e.user_id = auth.uid()))
    AND (task_submission_id IS NULL OR EXISTS (SELECT FROM public.task_submissions ts WHERE ts.id = task_submission_id AND ts.user_id = auth.uid())));

CREATE POLICY lms_scope_admin ON public.material_progress FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage_read ON public.material_progress FOR SELECT TO authenticated
  USING (public.app_can_manage_batch(public.app_material_batch_id(material_id)));

CREATE POLICY lms_scope_self_insert ON public.material_progress FOR INSERT TO authenticated
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND public.app_is_active_student(public.app_material_batch_id(material_id)));

CREATE POLICY lms_scope_self_read ON public.material_progress FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND (public.app_is_active_student(public.app_material_batch_id(material_id)) OR public.app_is_graduated_student(public.app_material_batch_id(material_id))));

CREATE POLICY lms_scope_self_update ON public.material_progress FOR UPDATE TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND public.app_is_active_student(public.app_material_batch_id(material_id)))
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND public.app_is_active_student(public.app_material_batch_id(material_id)));

CREATE POLICY lms_scope_admin ON public.materials FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.materials FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY lms_scope_batch_read ON public.materials FOR SELECT TO authenticated
  USING (public.app_can_view_batch(public.app_session_batch_id(session_id)));

CREATE POLICY lms_scope_admin ON public.portfolios FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_self_read ON public.portfolios FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid());

CREATE POLICY lms_scope_self_write ON public.portfolios FOR ALL TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid())
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid());

CREATE POLICY lms_scope_admin ON public.program_materials FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.program_quiz_questions FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.program_quizzes FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.program_sessions FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.program_tasks FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_admin ON public.programs FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_read ON public.programs FOR SELECT TO authenticated
  USING (EXISTS (SELECT FROM public.batches b WHERE b.program_id = programs.id AND public.app_can_view_batch(b.id)));

CREATE POLICY lms_scope_admin ON public.quiz_attempts FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage_read ON public.quiz_attempts FOR SELECT TO authenticated
  USING (public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)));

CREATE POLICY lms_scope_self_read ON public.quiz_attempts FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND (public.app_is_active_student(public.app_quiz_batch_id(quiz_id)) OR public.app_is_graduated_student(public.app_quiz_batch_id(quiz_id))));

CREATE POLICY lms_scope_admin ON public.quiz_questions FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.quiz_questions FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)));

CREATE POLICY lms_scope_admin ON public.quizzes FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.quizzes FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY lms_scope_batch_read ON public.quizzes FOR SELECT TO authenticated
  USING (public.app_can_view_batch(public.app_session_batch_id(session_id)));

CREATE POLICY lms_scope_admin ON public.session_unlocks FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.session_unlocks FOR ALL TO authenticated
  USING ((session_id IS NOT NULL OR quiz_id IS NOT NULL)
    AND (session_id IS NULL OR public.app_can_manage_batch(public.app_session_batch_id(session_id))) AND (quiz_id IS NULL OR public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)))
    AND (session_id IS NULL OR quiz_id IS NULL OR public.app_session_batch_id(session_id) = public.app_quiz_batch_id(quiz_id)))
  WITH CHECK ((session_id IS NOT NULL OR quiz_id IS NOT NULL)
    AND (session_id IS NULL OR public.app_can_manage_batch(public.app_session_batch_id(session_id))) AND (quiz_id IS NULL OR public.app_can_manage_batch(public.app_quiz_batch_id(quiz_id)))
    AND (session_id IS NULL OR quiz_id IS NULL OR public.app_session_batch_id(session_id) = public.app_quiz_batch_id(quiz_id)));

CREATE POLICY lms_scope_self_read ON public.session_unlocks FOR SELECT TO authenticated
  USING (student_id = auth.uid() AND (session_id IS NOT NULL OR quiz_id IS NOT NULL)
    AND (session_id IS NULL OR (public.app_is_active_student(public.app_session_batch_id(session_id)) OR public.app_is_graduated_student(public.app_session_batch_id(session_id)))) AND (quiz_id IS NULL OR (public.app_is_active_student(public.app_quiz_batch_id(quiz_id)) OR public.app_is_graduated_student(public.app_quiz_batch_id(quiz_id)))));

CREATE POLICY lms_scope_admin ON public.sessions FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.sessions FOR ALL TO authenticated
  USING (public.app_can_manage_batch(batch_id))
  WITH CHECK (public.app_can_manage_batch(batch_id));

CREATE POLICY lms_scope_batch_read ON public.sessions FOR SELECT TO authenticated
  USING (public.app_can_view_batch(batch_id));

CREATE POLICY lms_scope_admin ON public.task_submissions FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.task_submissions FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_task_batch_id(task_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_task_batch_id(task_id)));

CREATE POLICY lms_scope_self_read ON public.task_submissions FOR SELECT TO authenticated
  USING (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND (public.app_is_active_student(public.app_task_batch_id(task_id)) OR public.app_is_graduated_student(public.app_task_batch_id(task_id))));

CREATE POLICY lms_scope_self_submit ON public.task_submissions FOR INSERT TO authenticated
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND public.app_is_active_student(public.app_task_batch_id(task_id))
    AND feedback IS NULL AND feedback_by IS NULL AND feedback_at IS NULL);

CREATE POLICY lms_scope_admin ON public.tasks FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

CREATE POLICY lms_scope_batch_manage ON public.tasks FOR ALL TO authenticated
  USING (public.app_can_manage_batch(public.app_session_batch_id(session_id)))
  WITH CHECK (public.app_can_manage_batch(public.app_session_batch_id(session_id)));

CREATE POLICY lms_scope_batch_read ON public.tasks FOR SELECT TO authenticated
  USING (public.app_can_view_batch(public.app_session_batch_id(session_id)));

REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE
  public.attendance_tokens, public.attendances, public.audit_logs, public.batch_mentors,
  public.batch_weight_requests, public.batches, public.bulk_import_jobs, public.certificates,
  public.enrollments, public.manual_grades, public.material_progress, public.materials,
  public.portfolios, public.program_materials, public.program_quiz_questions, public.program_quizzes,
  public.program_sessions, public.program_tasks, public.programs, public.quiz_attempts,
  public.quiz_questions, public.quizzes, public.session_unlocks, public.sessions,
  public.task_submissions, public.tasks
  FROM anon, authenticated;

-- RLS does not protect TRUNCATE; fail closed on inherited privileges as well.
DO $postcheck$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'attendance_tokens', 'attendances', 'audit_logs', 'batch_mentors',
    'batch_weight_requests', 'batches', 'bulk_import_jobs', 'certificates',
    'enrollments', 'manual_grades', 'material_progress', 'materials',
    'portfolios', 'program_materials', 'program_quiz_questions', 'program_quizzes',
    'program_sessions', 'program_tasks', 'programs', 'quiz_attempts',
    'quiz_questions', 'quizzes', 'session_unlocks', 'sessions',
    'task_submissions', 'tasks'
  ] LOOP
    IF has_table_privilege('anon', 'public.' || t, 'TRUNCATE, TRIGGER, REFERENCES')
      OR has_table_privilege('authenticated', 'public.' || t, 'TRUNCATE, TRIGGER, REFERENCES') THEN
      RAISE EXCEPTION 'LMS postcheck: inherited unsafe ACL on %', t;
    END IF;
  END LOOP;
END;
$postcheck$;

NOTIFY pgrst, 'reload schema';
COMMIT;
