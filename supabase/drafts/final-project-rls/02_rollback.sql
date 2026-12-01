-- REVIEW ONLY (C6 rollback): restores the captured lms_scope_self_submit policy and removes the helper.
-- Safe at any time: it only widens INSERT back to the previous rule; no data is touched.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.task_submissions IN ACCESS EXCLUSIVE MODE;
DROP POLICY lms_scope_self_submit ON public.task_submissions;
CREATE POLICY lms_scope_self_submit ON public.task_submissions FOR INSERT TO authenticated
  WITH CHECK (public.app_my_role() = 'siswa' AND user_id = auth.uid() AND public.app_is_active_student(public.app_task_batch_id(task_id))
    AND feedback IS NULL AND feedback_by IS NULL AND feedback_at IS NULL);
DROP FUNCTION public.app_can_submit_task_v1(uuid);
NOTIFY pgrst, 'reload schema';
COMMIT;
