-- PostgreSQL 17 sementara saja. Identitas dan keterlihatan batch sintetis.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('fixture.actor', true), '')::uuid
$$;
CREATE TABLE public.users (id uuid PRIMARY KEY, role text);
INSERT INTO public.users VALUES
 ('00000000-0000-0000-0000-000000000001','admin'),
 ('00000000-0000-0000-0000-000000000002','mentor'),
 ('00000000-0000-0000-0000-000000000003','siswa');
CREATE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)
$$;
CREATE FUNCTION public.app_can_view_batch(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IN ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003')
    AND $1 = '10000000-0000-0000-0000-000000000001'
$$;
CREATE TABLE public.batches (
 id uuid PRIMARY KEY, program_id uuid, name varchar NOT NULL, start_date date, end_date date,
 timezone varchar, quiz_weight numeric, task_weight numeric, created_at timestamptz,
 status varchar NOT NULL, certificate_template_url text
);
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
CREATE POLICY lms_scope_admin ON public.batches FOR ALL TO authenticated
 USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY lms_scope_batch_read ON public.batches FOR SELECT TO authenticated USING (public.app_can_view_batch(id));
GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON public.batches TO anon, authenticated;
GRANT ALL ON public.batches TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
SET ROLE service_role;
INSERT INTO public.batches(id,program_id,name,status) VALUES
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','expert Bootcamp','active'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','complete Mini Bootcamp','active');
RESET ROLE;
