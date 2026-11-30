-- REVIEW ONLY: restore the captured broad policies and client table grants.
-- This deliberately reopens the old access. Run as postgres with ON_ERROR_STOP.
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
BEGIN
  IF current_user <> 'postgres' OR EXISTS (
    WITH expected(tablename, policyname) AS (VALUES
    ('attendance_tokens', 'lms_scope_admin'),
    ('attendance_tokens', 'lms_scope_batch_manage'),
    ('attendances', 'lms_scope_admin'),
    ('attendances', 'lms_scope_batch_manage'),
    ('attendances', 'lms_scope_self_checkin'),
    ('attendances', 'lms_scope_self_read'),
    ('audit_logs', 'lms_scope_admin'),
    ('batch_mentors', 'lms_scope_admin'),
    ('batch_mentors', 'lms_scope_batch_read'),
    ('batch_weight_requests', 'lms_scope_admin'),
    ('batches', 'lms_scope_admin'),
    ('batches', 'lms_scope_batch_read'),
    ('bulk_import_jobs', 'lms_scope_admin'),
    ('certificates', 'lms_scope_admin'),
    ('certificates', 'lms_scope_batch_manage_read'),
    ('certificates', 'lms_scope_self_read'),
    ('enrollments', 'lms_scope_admin'),
    ('enrollments', 'lms_scope_batch_manage_read'),
    ('enrollments', 'lms_scope_self_read'),
    ('manual_grades', 'lms_scope_admin'),
    ('manual_grades', 'lms_scope_batch_manage'),
    ('manual_grades', 'lms_scope_self_read'),
    ('material_progress', 'lms_scope_admin'),
    ('material_progress', 'lms_scope_batch_manage_read'),
    ('material_progress', 'lms_scope_self_insert'),
    ('material_progress', 'lms_scope_self_read'),
    ('material_progress', 'lms_scope_self_update'),
    ('materials', 'lms_scope_admin'),
    ('materials', 'lms_scope_batch_manage'),
    ('materials', 'lms_scope_batch_read'),
    ('portfolios', 'lms_scope_admin'),
    ('portfolios', 'lms_scope_self_read'),
    ('portfolios', 'lms_scope_self_write'),
    ('program_materials', 'lms_scope_admin'),
    ('program_quiz_questions', 'lms_scope_admin'),
    ('program_quizzes', 'lms_scope_admin'),
    ('program_sessions', 'lms_scope_admin'),
    ('program_tasks', 'lms_scope_admin'),
    ('programs', 'lms_scope_admin'),
    ('programs', 'lms_scope_batch_read'),
    ('quiz_attempts', 'lms_scope_admin'),
    ('quiz_attempts', 'lms_scope_batch_manage_read'),
    ('quiz_attempts', 'lms_scope_self_read'),
    ('quiz_questions', 'lms_scope_admin'),
    ('quiz_questions', 'lms_scope_batch_manage'),
    ('quizzes', 'lms_scope_admin'),
    ('quizzes', 'lms_scope_batch_manage'),
    ('quizzes', 'lms_scope_batch_read'),
    ('session_unlocks', 'lms_scope_admin'),
    ('session_unlocks', 'lms_scope_batch_manage'),
    ('session_unlocks', 'lms_scope_self_read'),
    ('sessions', 'lms_scope_admin'),
    ('sessions', 'lms_scope_batch_manage'),
    ('sessions', 'lms_scope_batch_read'),
    ('task_submissions', 'lms_scope_admin'),
    ('task_submissions', 'lms_scope_batch_manage'),
    ('task_submissions', 'lms_scope_self_read'),
    ('task_submissions', 'lms_scope_self_submit'),
    ('tasks', 'lms_scope_admin'),
    ('tasks', 'lms_scope_batch_manage'),
    ('tasks', 'lms_scope_batch_read')
    ), actual AS (SELECT tablename::text, policyname::text FROM pg_policies
                  WHERE schemaname = 'public' AND tablename = ANY (ARRAY[
    'attendance_tokens', 'attendances', 'audit_logs', 'batch_mentors',
    'batch_weight_requests', 'batches', 'bulk_import_jobs', 'certificates',
    'enrollments', 'manual_grades', 'material_progress', 'materials',
    'portfolios', 'program_materials', 'program_quiz_questions', 'program_quizzes',
    'program_sessions', 'program_tasks', 'programs', 'quiz_attempts',
    'quiz_questions', 'quizzes', 'session_unlocks', 'sessions',
    'task_submissions', 'tasks'
  ]))
    (SELECT * FROM expected EXCEPT SELECT * FROM actual)
    UNION ALL
    (SELECT * FROM actual EXCEPT SELECT * FROM expected)
  ) THEN RAISE EXCEPTION 'LMS rollback precheck: owner or policy names differ from the draft'; END IF;
END;
$precheck$;

DROP POLICY lms_scope_admin ON public.attendance_tokens;
DROP POLICY lms_scope_batch_manage ON public.attendance_tokens;
DROP POLICY lms_scope_admin ON public.attendances;
DROP POLICY lms_scope_batch_manage ON public.attendances;
DROP POLICY lms_scope_self_checkin ON public.attendances;
DROP POLICY lms_scope_self_read ON public.attendances;
DROP POLICY lms_scope_admin ON public.audit_logs;
DROP POLICY lms_scope_admin ON public.batch_mentors;
DROP POLICY lms_scope_batch_read ON public.batch_mentors;
DROP POLICY lms_scope_admin ON public.batch_weight_requests;
DROP POLICY lms_scope_admin ON public.batches;
DROP POLICY lms_scope_batch_read ON public.batches;
DROP POLICY lms_scope_admin ON public.bulk_import_jobs;
DROP POLICY lms_scope_admin ON public.certificates;
DROP POLICY lms_scope_batch_manage_read ON public.certificates;
DROP POLICY lms_scope_self_read ON public.certificates;
DROP POLICY lms_scope_admin ON public.enrollments;
DROP POLICY lms_scope_batch_manage_read ON public.enrollments;
DROP POLICY lms_scope_self_read ON public.enrollments;
DROP POLICY lms_scope_admin ON public.manual_grades;
DROP POLICY lms_scope_batch_manage ON public.manual_grades;
DROP POLICY lms_scope_self_read ON public.manual_grades;
DROP POLICY lms_scope_admin ON public.material_progress;
DROP POLICY lms_scope_batch_manage_read ON public.material_progress;
DROP POLICY lms_scope_self_insert ON public.material_progress;
DROP POLICY lms_scope_self_read ON public.material_progress;
DROP POLICY lms_scope_self_update ON public.material_progress;
DROP POLICY lms_scope_admin ON public.materials;
DROP POLICY lms_scope_batch_manage ON public.materials;
DROP POLICY lms_scope_batch_read ON public.materials;
DROP POLICY lms_scope_admin ON public.portfolios;
DROP POLICY lms_scope_self_read ON public.portfolios;
DROP POLICY lms_scope_self_write ON public.portfolios;
DROP POLICY lms_scope_admin ON public.program_materials;
DROP POLICY lms_scope_admin ON public.program_quiz_questions;
DROP POLICY lms_scope_admin ON public.program_quizzes;
DROP POLICY lms_scope_admin ON public.program_sessions;
DROP POLICY lms_scope_admin ON public.program_tasks;
DROP POLICY lms_scope_admin ON public.programs;
DROP POLICY lms_scope_batch_read ON public.programs;
DROP POLICY lms_scope_admin ON public.quiz_attempts;
DROP POLICY lms_scope_batch_manage_read ON public.quiz_attempts;
DROP POLICY lms_scope_self_read ON public.quiz_attempts;
DROP POLICY lms_scope_admin ON public.quiz_questions;
DROP POLICY lms_scope_batch_manage ON public.quiz_questions;
DROP POLICY lms_scope_admin ON public.quizzes;
DROP POLICY lms_scope_batch_manage ON public.quizzes;
DROP POLICY lms_scope_batch_read ON public.quizzes;
DROP POLICY lms_scope_admin ON public.session_unlocks;
DROP POLICY lms_scope_batch_manage ON public.session_unlocks;
DROP POLICY lms_scope_self_read ON public.session_unlocks;
DROP POLICY lms_scope_admin ON public.sessions;
DROP POLICY lms_scope_batch_manage ON public.sessions;
DROP POLICY lms_scope_batch_read ON public.sessions;
DROP POLICY lms_scope_admin ON public.task_submissions;
DROP POLICY lms_scope_batch_manage ON public.task_submissions;
DROP POLICY lms_scope_self_read ON public.task_submissions;
DROP POLICY lms_scope_self_submit ON public.task_submissions;
DROP POLICY lms_scope_admin ON public.tasks;
DROP POLICY lms_scope_batch_manage ON public.tasks;
DROP POLICY lms_scope_batch_read ON public.tasks;

CREATE POLICY "Allow delete for authenticated users" ON public.attendance_tokens AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.attendance_tokens AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.attendance_tokens AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.attendance_tokens AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.attendances AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.attendances AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.attendances AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.attendances AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.audit_logs AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.audit_logs AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.audit_logs AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.audit_logs AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.batch_mentors AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.batch_mentors AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.batch_mentors AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.batch_mentors AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.batch_weight_requests AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.batch_weight_requests AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.batch_weight_requests AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.batch_weight_requests AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.batches AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.batches AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.batches AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.batches AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.bulk_import_jobs AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.bulk_import_jobs AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.bulk_import_jobs AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.bulk_import_jobs AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.certificates AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.certificates AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.certificates AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.certificates AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.enrollments AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.enrollments AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.enrollments AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.enrollments AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.manual_grades AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.manual_grades AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.manual_grades AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.manual_grades AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.material_progress AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.material_progress AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.material_progress AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.material_progress AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.materials AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.materials AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.materials AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.materials AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.portfolios AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.portfolios AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.portfolios AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.portfolios AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.program_materials AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.program_materials AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.program_materials AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.program_materials AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.program_quiz_questions AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.program_quiz_questions AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.program_quiz_questions AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.program_quiz_questions AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.program_quizzes AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.program_quizzes AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.program_quizzes AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.program_quizzes AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.program_sessions AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.program_sessions AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.program_sessions AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.program_sessions AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.program_tasks AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.program_tasks AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.program_tasks AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.program_tasks AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.programs AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.programs AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.programs AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.programs AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.quiz_attempts AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.quiz_attempts AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.quiz_attempts AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.quiz_attempts AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.quiz_questions AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.quiz_questions AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.quiz_questions AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.quiz_questions AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.quizzes AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.quizzes AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.quizzes AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.quizzes AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.session_unlocks AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.session_unlocks AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.session_unlocks AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.session_unlocks AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.sessions AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.sessions AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.sessions AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.sessions AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.task_submissions AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.task_submissions AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.task_submissions AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.task_submissions AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow delete for authenticated users" ON public.tasks AS PERMISSIVE FOR DELETE TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow insert for authenticated users" ON public.tasks AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_is_lms_member());
CREATE POLICY "Allow select for authenticated users" ON public.tasks AS PERMISSIVE FOR SELECT TO authenticated USING (app_is_lms_member());
CREATE POLICY "Allow update for authenticated users" ON public.tasks AS PERMISSIVE FOR UPDATE TO authenticated USING (app_is_lms_member()) WITH CHECK (app_is_lms_member());

GRANT TRUNCATE, TRIGGER, REFERENCES ON TABLE
  public.attendance_tokens, public.attendances, public.audit_logs, public.batch_mentors,
  public.batch_weight_requests, public.batches, public.bulk_import_jobs, public.certificates,
  public.enrollments, public.manual_grades, public.material_progress, public.materials,
  public.portfolios, public.program_materials, public.program_quiz_questions, public.program_quizzes,
  public.program_sessions, public.program_tasks, public.programs, public.quiz_attempts,
  public.quiz_questions, public.quizzes, public.session_unlocks, public.sessions,
  public.task_submissions, public.tasks
  TO anon, authenticated;

DROP FUNCTION public.app_enrollment_batch_id(uuid);
DROP FUNCTION public.app_material_batch_id(uuid);
DROP FUNCTION public.app_quiz_batch_id(uuid);
DROP FUNCTION public.app_task_batch_id(uuid);
DROP FUNCTION public.app_session_batch_id(uuid);
DROP FUNCTION public.app_can_view_batch(uuid);
DROP FUNCTION public.app_can_manage_batch(uuid);
DROP FUNCTION public.app_is_active_student(uuid);
DROP FUNCTION public.app_is_graduated_student(uuid);
DROP FUNCTION public.app_is_assigned_mentor(uuid);

NOTIFY pgrst, 'reload schema';
COMMIT;
