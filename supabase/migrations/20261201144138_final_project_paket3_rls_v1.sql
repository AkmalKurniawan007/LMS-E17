-- Applied to the shared Supabase database as migration 20261201144138 (final_project_paket3_rls_v1) on 2026-12-01.
-- Source: supabase/drafts/final-project-rls/01_apply.sql (header comments trimmed when applied). Rollback: supabase/drafts/final-project-rls/02_rollback.sql.
-- REVIEW ONLY (C6): the final project can only be submitted by Paket 3 students. NOT applied anywhere.
-- Replaces lms_scope_self_submit on public.task_submissions. Every old condition stays; one is added:
--   when the target task has is_final_project = true, the student's ACTIVE enrollment in that task's batch
--   must have EFFECTIVE tier 'complete' or 'bootcamp'.
-- "Effective" = public.midtrans_enrollment_authority_v2(), the same canonical logic the app uses through
-- get_checkout_enrollment_authority_v2 (src/lib/enrollment-authority.server.ts). enrollments.tier alone is
-- not enough: after a Paket 2 -> Paket 3 upgrade the physical tier stays 'expert' (immutable basis tier).
-- Non-final tasks: behaviour unchanged. Errors inside the tier lookup fail CLOSED (final submission refused).
-- Apply as postgres: psql -X -v ON_ERROR_STOP=1 -f 01_apply.sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.task_submissions IN ACCESS EXCLUSIVE MODE;

DO $precheck$
DECLARE p record;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'C6 precheck: run as postgres'; END IF;
  IF to_regprocedure('public.app_can_submit_task_v1(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'C6 precheck: helper already exists'; END IF;
  IF to_regprocedure('public.midtrans_enrollment_authority_v2(uuid)') IS NULL
     OR to_regprocedure('public.app_is_active_student(uuid)') IS NULL
     OR to_regprocedure('public.app_task_batch_id(uuid)') IS NULL
     OR to_regprocedure('public.app_my_role()') IS NULL THEN RAISE EXCEPTION 'C6 precheck: required function missing'; END IF;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid = 'public.midtrans_enrollment_authority_v2(uuid)'::regprocedure
                 AND proowner = 'postgres'::regrole AND NOT prosecdef) THEN
    RAISE EXCEPTION 'C6 precheck: authority function owner/security drift';
  END IF;
  IF NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tasks'
                 AND column_name = 'is_final_project' AND data_type = 'boolean') THEN
    RAISE EXCEPTION 'C6 precheck: tasks.is_final_project missing';
  END IF;
  SELECT * INTO p FROM pg_policies WHERE schemaname = 'public' AND tablename = 'task_submissions' AND policyname = 'lms_scope_self_submit';
  IF NOT FOUND OR p.cmd <> 'INSERT' OR p.roles <> ARRAY['authenticated'::name] OR p.permissive <> 'PERMISSIVE' OR p.qual IS NOT NULL
     OR p.with_check <> '((app_my_role() = ''siswa''::user_role) AND (user_id = auth.uid()) AND app_is_active_student(app_task_batch_id(task_id)) AND (feedback IS NULL) AND (feedback_by IS NULL) AND (feedback_at IS NULL))' THEN
    RAISE EXCEPTION 'C6 precheck: lms_scope_self_submit drift: %', p.with_check;
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'task_submissions') <> 4 THEN
    RAISE EXCEPTION 'C6 precheck: expected exactly four task_submissions policies';
  END IF;
END
$precheck$;

-- Reads tasks/sessions/enrollments with RLS off (needed so the policy sees the student's own enrollment and the task flag
-- without recursion) and only ever returns a boolean about the caller (auth.uid()).
CREATE FUNCTION public.app_can_submit_task_v1(p_task_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
DECLARE
  v_final boolean;
  v_batch uuid;
  v_enrollment uuid;
BEGIN
  SELECT COALESCE(t.is_final_project, false), s.batch_id INTO v_final, v_batch
  FROM public.tasks t JOIN public.sessions s ON s.id = t.session_id WHERE t.id = p_task_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT v_final THEN RETURN true; END IF;
  SELECT e.id INTO v_enrollment FROM public.enrollments e
  WHERE e.batch_id = v_batch AND e.user_id = auth.uid() AND e.status = 'aktif';
  IF v_enrollment IS NULL THEN RETURN false; END IF;
  RETURN coalesce(public.midtrans_enrollment_authority_v2(v_enrollment) ->> 'effective_tier', '') IN ('complete', 'bootcamp');
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION public.app_can_submit_task_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_can_submit_task_v1(uuid) TO authenticated, service_role;

DROP POLICY lms_scope_self_submit ON public.task_submissions;
CREATE POLICY lms_scope_self_submit ON public.task_submissions FOR INSERT TO authenticated
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND public.app_is_active_student(public.app_task_batch_id(task_id))
    AND feedback IS NULL AND feedback_by IS NULL AND feedback_at IS NULL
    AND public.app_can_submit_task_v1(task_id));

DO $postcheck$
BEGIN
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'task_submissions') <> 4
     OR NOT EXISTS (SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'task_submissions' AND policyname = 'lms_scope_self_submit'
                    AND with_check LIKE '%app_can_submit_task_v1(task_id)%')
     OR NOT has_function_privilege('authenticated', 'public.app_can_submit_task_v1(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_can_submit_task_v1(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C6 postcheck failed';
  END IF;
END
$postcheck$;

NOTIFY pgrst, 'reload schema';
COMMIT;
