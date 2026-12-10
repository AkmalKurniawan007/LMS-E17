-- Minimal stand-in for Production public.sessions (from prod-capture.json). Offline only.
CREATE ROLE authenticated NOLOGIN; CREATE ROLE anon NOLOGIN;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE FUNCTION extensions.uuid_generate_v4() RETURNS uuid LANGUAGE sql AS $$ SELECT gen_random_uuid() $$;
CREATE TYPE public.session_format AS ENUM ('online','offline');
CREATE TABLE public.batches (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE public.sessions (
  id uuid NOT NULL DEFAULT extensions.uuid_generate_v4() PRIMARY KEY,
  batch_id uuid REFERENCES public.batches(id),
  order_number integer NOT NULL,
  title varchar NOT NULL,
  description text,
  format public.session_format NOT NULL,
  scheduled_at timestamptz,
  created_at timestamptz DEFAULT now(),
  session_type varchar DEFAULT 'offline',
  meeting_link text,
  meeting_link_status varchar DEFAULT 'pending',
  meeting_link_provider varchar DEFAULT 'admin',
  status text DEFAULT 'not_started',
  start_time time, end_time time, started_at timestamptz, ended_at timestamptz,
  CONSTRAINT sessions_order_number_check CHECK (order_number >= 1 AND order_number <= 10)
);
-- Capture shows no grants rows; assume table-level DML for authenticated (Supabase default), none for anon.
GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sessions TO authenticated;
GRANT SELECT ON public.batches TO authenticated;
CREATE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('app.admin', true) = 'on' $$;
CREATE FUNCTION public.app_can_manage_batch(b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.app_can_view_batch(b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY lms_scope_admin ON public.sessions FOR ALL TO authenticated USING (app_is_admin()) WITH CHECK (app_is_admin());
CREATE POLICY lms_scope_batch_manage ON public.sessions FOR ALL TO authenticated USING (app_can_manage_batch(batch_id)) WITH CHECK (app_can_manage_batch(batch_id));
CREATE POLICY lms_scope_batch_read ON public.sessions FOR SELECT TO authenticated USING (app_can_view_batch(batch_id));
-- pre-existing rows (must stay untouched)
INSERT INTO public.sessions (id, order_number, title, format, session_type) VALUES
 ('00000000-0000-0000-0000-0000000000a1',1,'lama offline','offline','offline'),
 ('00000000-0000-0000-0000-0000000000a2',2,'lama online','online','online'),
 ('00000000-0000-0000-0000-0000000000a3',3,'lama null type','offline',NULL);
