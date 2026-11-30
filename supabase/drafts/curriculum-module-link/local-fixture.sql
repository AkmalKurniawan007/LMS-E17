-- Minimal synthetic legacy prerequisites for the checked-in phase3 foundation.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" SCHEMA extensions;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
CREATE TABLE public.users(id uuid PRIMARY KEY,role text);
CREATE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') $$;
REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO authenticated;
CREATE TABLE public.marketing_programs(id uuid PRIMARY KEY,lms_program_id uuid,sessions_count int,updated_at timestamptz);
CREATE TABLE public.program_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),program_id uuid,title text,description text,order_number integer,video_url text,preview_video_url text,duration text,format text);
CREATE TABLE public.checkout_orders(id uuid PRIMARY KEY,user_id uuid,program_id text,status text);
CREATE TABLE public.enrollments(id uuid PRIMARY KEY);
CREATE TABLE public.video_access(id uuid PRIMARY KEY);
CREATE TABLE public.marketing_program_curriculum(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),program_id uuid,title text,video_url text,preview_video_url text,updated_at timestamptz NOT NULL DEFAULT now(),program_session_id uuid REFERENCES public.program_sessions(id) ON DELETE SET NULL,sort_order integer,description text,duration text,access_tiers text[]);
ALTER TABLE public.marketing_program_curriculum ENABLE ROW LEVEL SECURITY;
GRANT SELECT(id,program_id,title,preview_video_url) ON public.marketing_program_curriculum TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.marketing_program_curriculum TO authenticated;
GRANT SELECT ON public.marketing_program_curriculum TO service_role;
CREATE POLICY catalog ON public.marketing_program_curriculum FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY curriculum_admin ON public.marketing_program_curriculum FOR ALL TO authenticated USING(public.app_is_admin()) WITH CHECK(public.app_is_admin());
INSERT INTO public.users VALUES
 ('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','admin'),('bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb',NULL),
 ('cccccccc-cccc-4ccc-accc-cccccccccccc','siswa'),('dddddddd-dddd-4ddd-addd-dddddddddddd','mentor');
INSERT INTO public.marketing_programs(id) VALUES ('11111111-1111-4111-a111-111111111111'),('22222222-2222-4222-a222-222222222222');
