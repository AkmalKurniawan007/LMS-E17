-- Applied to the shared Supabase database as migration 20261129063443 (quiz_task_is_bnsp_flag).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 8af6c3a79d137bd73b25375dc478d9c6.
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.quizzes ADD COLUMN IF NOT EXISTS is_bnsp boolean NOT NULL DEFAULT false;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS is_bnsp boolean NOT NULL DEFAULT false;
NOTIFY pgrst, 'reload schema';
