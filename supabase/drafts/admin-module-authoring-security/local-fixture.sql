-- LOCAL DUMMY ONLY. Pinned runner checks database/container; no production use.
DO $$ BEGIN
  IF current_database()<>'e17_module_authoring' THEN RAISE EXCEPTION 'Wrong dummy database'; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA extensions;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated,service_role;
CREATE TABLE IF NOT EXISTS public.users(id uuid PRIMARY KEY,role text);
CREATE TABLE IF NOT EXISTS public.marketing_programs(id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') $$;
REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_is_admin() TO authenticated;
CREATE TABLE IF NOT EXISTS public.course_modules (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) > 0), description text,
  price_idr bigint NOT NULL CHECK (price_idr >= 0 AND price_idr <= 9007199254740991),
  sort_order integer NOT NULL DEFAULT 0, is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT course_modules_program_sort_unique UNIQUE(program_id,sort_order),
  CONSTRAINT course_modules_id_program_unique UNIQUE(id,program_id)
);
CREATE TABLE IF NOT EXISTS public.course_module_lessons (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), module_id uuid NOT NULL, program_id uuid NOT NULL,
  title text NOT NULL CHECK(length(trim(title))>0), description text,video_url text,
  sort_order integer NOT NULL DEFAULT 0,is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT course_module_lessons_module_sort_unique UNIQUE(module_id,sort_order),
  CONSTRAINT fk_course_module_lessons_module_program FOREIGN KEY(module_id,program_id) REFERENCES public.course_modules(id,program_id) ON DELETE CASCADE
);
CREATE OR REPLACE FUNCTION public.guard_course_module_lesson_publication()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_mod public.course_modules%ROWTYPE;
BEGIN
  SELECT * INTO v_mod FROM public.course_modules WHERE id=NEW.module_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Referenced course module % not found',NEW.module_id; END IF;
  IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN RAISE EXCEPTION 'Lesson program_id % does not match module program_id %',NEW.program_id,v_mod.program_id; END IF;
  IF NEW.is_published=true AND v_mod.is_published=false THEN RAISE EXCEPTION 'Cannot publish lesson under unpublished course module %',NEW.module_id; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_course_module_lesson_publication() FROM PUBLIC,anon,authenticated,service_role;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_trigger WHERE tgrelid='public.course_module_lessons'::regclass AND tgname='trg_guard_course_module_lesson_publication') THEN
    CREATE TRIGGER trg_guard_course_module_lesson_publication BEFORE INSERT OR UPDATE ON public.course_module_lessons FOR EACH ROW EXECUTE FUNCTION public.guard_course_module_lesson_publication();
  END IF;
END $$;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules FORCE ROW LEVEL SECURITY;
ALTER TABLE public.course_module_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_module_lessons FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.course_modules,public.course_module_lessons FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.course_modules,public.course_module_lessons TO service_role;
-- Safe column SELECT only: proves no private URL or write privilege emerges.
GRANT SELECT(id,program_id,title,description,price_idr,sort_order,is_published) ON public.course_modules TO authenticated;
GRANT SELECT(id,program_id,module_id,title,description,sort_order,is_published) ON public.course_module_lessons TO authenticated;
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM pg_policy WHERE polrelid='public.course_modules'::regclass AND polname='admin_only') THEN
  CREATE POLICY admin_only ON public.course_modules TO authenticated USING(public.app_is_admin()) WITH CHECK(public.app_is_admin());
 END IF;
 IF NOT EXISTS(SELECT FROM pg_policy WHERE polrelid='public.course_module_lessons'::regclass AND polname='admin_only') THEN
  CREATE POLICY admin_only ON public.course_module_lessons TO authenticated USING(public.app_is_admin()) WITH CHECK(public.app_is_admin());
 END IF;
END $$;
INSERT INTO public.users VALUES
 ('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','admin'),('bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb',NULL),
 ('cccccccc-cccc-4ccc-accc-cccccccccccc','siswa'),('dddddddd-dddd-4ddd-addd-dddddddddddd','mentor') ON CONFLICT(id) DO UPDATE SET role=excluded.role;
INSERT INTO public.marketing_programs VALUES ('11111111-1111-4111-a111-111111111111'),('22222222-2222-4222-a222-222222222222') ON CONFLICT DO NOTHING;
