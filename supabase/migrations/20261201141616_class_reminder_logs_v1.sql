-- Applied to the shared Supabase database as migration 20261201141616 (class_reminder_logs_v1).
-- Supersedes repo-only 20261015000006 (never applied); admin-only read. md5 556e8a2c05212df0e902b3b9536e2ce6.
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  IF to_regclass('public.class_reminder_logs') IS NOT NULL THEN RAISE EXCEPTION 'class_reminder_logs already exists; stop for review'; END IF;
  IF to_regprocedure('public.app_is_admin()') IS NULL THEN RAISE EXCEPTION 'app_is_admin() missing'; END IF;
END $$;
CREATE TABLE public.class_reminder_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid REFERENCES public.sessions(id) ON DELETE CASCADE,
  batch_id uuid REFERENCES public.batches(id) ON DELETE CASCADE,
  reminder_date date NOT NULL,
  total_recipients integer NOT NULL DEFAULT 0,
  mentor_recipients jsonb DEFAULT '[]'::jsonb,
  student_recipients jsonb DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'sent',
  error_message text,
  sent_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  CONSTRAINT uq_session_reminder_date UNIQUE (session_id, reminder_date)
);
CREATE INDEX idx_class_reminder_logs_date ON public.class_reminder_logs(reminder_date);
CREATE INDEX idx_class_reminder_logs_session ON public.class_reminder_logs(session_id);
ALTER TABLE public.class_reminder_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_reminder_logs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_reminder_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.class_reminder_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.class_reminder_logs TO service_role;
CREATE POLICY class_reminder_logs_admin_read ON public.class_reminder_logs
  FOR SELECT TO authenticated USING (public.app_is_admin());
CREATE POLICY class_reminder_logs_service_all ON public.class_reminder_logs
  FOR ALL TO service_role USING (true) WITH CHECK (true);
NOTIFY pgrst, 'reload schema';
