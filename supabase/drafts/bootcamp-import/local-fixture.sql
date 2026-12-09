-- PostgreSQL 17, synthetic rows. Captured function bodies are loaded verbatim by the runners.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT;
GRANT anon, authenticated, service_role TO authenticator;
CREATE ROLE fixture_api_group;
GRANT fixture_api_group TO authenticated;
CREATE ROLE fixture_preflight LOGIN;
ALTER ROLE fixture_preflight SET default_transaction_read_only = on;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
$$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE SCHEMA extensions;
CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions;
CREATE TYPE public.user_role AS ENUM ('admin','mentor','siswa');
CREATE TYPE public.enrollment_status AS ENUM ('aktif','lulus','tidak lulus','mengundurkan diri','tidak_lulus','mengundurkan_diri','nonaktif');
CREATE TABLE public.users (
  id uuid PRIMARY KEY, email varchar NOT NULL UNIQUE, full_name varchar NOT NULL,
  role public.user_role, avatar_url text, created_at timestamptz DEFAULT now(), username text UNIQUE,
  tagline text, bio text, portfolio_status boolean DEFAULT true, phone text, domicile text,
  birth_date date, institution text
);
CREATE TABLE public.batches (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), program_id uuid, name varchar NOT NULL,
  start_date date, end_date date, timezone varchar DEFAULT 'WIB', quiz_weight numeric DEFAULT 50.00,
  task_weight numeric DEFAULT 50.00, created_at timestamptz DEFAULT now(),
  status varchar NOT NULL DEFAULT 'akan_datang', certificate_template_url text
);
-- Only fields inspected by the captured checkout guard; canonical checkout is out of scope.
CREATE TABLE public.checkout_orders (id uuid PRIMARY KEY, order_kind text, intent_id uuid);
CREATE TABLE public.checkout_bundle_placements_v2 (id uuid PRIMARY KEY, order_id uuid, enrollment_id uuid, created_at timestamptz);
CREATE FUNCTION public.mentoring_consume_placement_permit_v1(uuid,uuid,uuid,uuid,text) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.midtrans_placement_valid_v2(uuid,uuid,uuid,uuid,text,uuid,text) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE TABLE public.enrollments (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), user_id uuid REFERENCES public.users(id),
  batch_id uuid REFERENCES public.batches(id), status public.enrollment_status DEFAULT 'aktif',
  status_reason text, final_grade numeric, attendance_percentage numeric, created_at timestamptz DEFAULT now(),
  enrollment_source text NOT NULL DEFAULT 'manual_admin',
  checkout_order_id uuid REFERENCES public.checkout_orders(id) ON DELETE SET NULL, tier text NOT NULL DEFAULT 'bootcamp',
  CONSTRAINT enrollments_user_batch_unique UNIQUE (user_id, batch_id),
  CONSTRAINT enrollments_enrollment_source_check CHECK (enrollment_source IN ('manual_admin','web_checkout','bulk_import','marketing')),
  CONSTRAINT enrollments_tier_check CHECK (tier IN ('expert','complete','bootcamp'))
);
CREATE TABLE public.bulk_import_jobs (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), batch_id uuid REFERENCES public.batches(id),
  created_by uuid REFERENCES public.users(id), status varchar NOT NULL, log_details jsonb, created_at timestamptz DEFAULT now()
);

-- LOAD CAPTURED FUNCTIONS HERE
REVOKE ALL ON FUNCTION public.app_is_admin(), public.app_my_role(), public.guard_users_role(),
  public.guard_enrollments_canonical_order() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_is_admin(), public.app_my_role(), public.guard_users_role() TO authenticated, service_role;
CREATE TRIGGER guard_users_role_trg BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_users_role();
CREATE TRIGGER trg_guard_enrollments_canonical_order BEFORE INSERT OR DELETE OR UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_enrollments_canonical_order();

-- Synthetic batch membership, not the production scope helper definitions.
CREATE FUNCTION public.app_can_view_batch(uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
CREATE FUNCTION public.app_can_manage_batch(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT $1='10000000-0000-0000-0000-000000000001' AND auth.uid()='00000000-0000-0000-0000-000000000008'
$$;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bulk_import_jobs ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.users TO anon, authenticated, service_role;
GRANT ALL ON public.enrollments, public.batches, public.bulk_import_jobs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON public.enrollments, public.batches, public.bulk_import_jobs TO anon, authenticated;
CREATE POLICY lms_scope_admin ON public.batches TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY lms_scope_batch_read ON public.batches FOR SELECT TO authenticated USING (public.app_can_view_batch(id));
CREATE POLICY lms_scope_admin ON public.bulk_import_jobs TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY lms_scope_admin ON public.enrollments TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY lms_scope_batch_manage_read ON public.enrollments FOR SELECT TO authenticated USING (public.app_can_manage_batch(batch_id));
CREATE POLICY lms_scope_self_read ON public.enrollments FOR SELECT TO authenticated USING (public.app_my_role() = 'siswa' AND user_id = auth.uid());
CREATE POLICY users_delete_admin ON public.users FOR DELETE TO authenticated USING (public.app_is_admin());
CREATE POLICY users_insert_own_or_admin ON public.users FOR INSERT TO authenticated WITH CHECK (public.app_is_admin() OR (id = auth.uid() AND role IS NULL));
CREATE POLICY users_select_own ON public.users FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY users_select_staff ON public.users FOR SELECT TO authenticated USING (public.app_my_role() IN ('admin','mentor'));
CREATE POLICY users_update_admin ON public.users FOR UPDATE TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY users_update_own ON public.users FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid() AND role IS NOT DISTINCT FROM public.app_my_role());

INSERT INTO public.batches (id, name) VALUES
 ('10000000-0000-0000-0000-000000000001', 'Batch Uji'),
 ('10000000-0000-0000-0000-000000000002', 'Batch Uji Berikutnya');
INSERT INTO public.users (id, email, full_name, role, phone, institution) VALUES
 ( '00000000-0000-0000-0000-000000000001','admin@example.invalid','Admin Uji','admin',NULL,NULL),
 ( '00000000-0000-0000-0000-000000000002','baru@example.invalid',E' \t ',NULL,NULL,E' \t '),
 ( '00000000-0000-0000-0000-000000000003','profil@example.invalid','Nama Lama','siswa','08111111111','Instansi Lama'),
 ( '00000000-0000-0000-0000-000000000004','mentor@example.invalid','Mentor Uji','mentor',NULL,NULL),
 ( '00000000-0000-0000-0000-000000000005','terdaftar@example.invalid','Nama Terdaftar',NULL,NULL,NULL),
 ( '00000000-0000-0000-0000-000000000006','paralel@example.invalid','',NULL,NULL,NULL),
 ( '00000000-0000-0000-0000-000000000007','legacy@example.invalid','Profil Lama',NULL,NULL,NULL),
 ( '00000000-0000-0000-0000-000000000008','mentor-batch@example.invalid','Mentor Batch Uji','mentor',NULL,NULL);
INSERT INTO public.enrollments (id,user_id,batch_id,tier,status) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000001','complete','lulus');
