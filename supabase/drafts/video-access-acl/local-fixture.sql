\set ON_ERROR_STOP on
-- Production-shaped (captured 2026-12-01): RLS on, not forced; one SELECT policy; anon+authenticated hold arwdDxtm.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TABLE public.video_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, program_id text NOT NULL, tier text NOT NULL,
  order_id uuid, granted_by uuid, granted_at timestamptz DEFAULT now(), expires_at timestamptz, is_active boolean NOT NULL DEFAULT true, notes text,
  UNIQUE (user_id, program_id));
ALTER TABLE public.video_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can read own video access" ON public.video_access FOR SELECT USING (auth.uid() = user_id);
GRANT ALL ON public.video_access TO anon, authenticated, service_role;
-- Stand-in for confirm_checkout_order / settle_*: SECURITY DEFINER writer owned by the table owner.
CREATE FUNCTION public.fake_confirm(p_user uuid, p_prog text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.video_access(user_id, program_id, tier) VALUES (p_user, p_prog, 'expert') ON CONFLICT (user_id, program_id) DO UPDATE SET is_active = true $$;
GRANT EXECUTE ON FUNCTION public.fake_confirm(uuid, text) TO authenticated, service_role;
INSERT INTO public.video_access(user_id, program_id, tier) VALUES
  ('00000000-0000-4000-8000-000000000001', 'p1', 'expert'), ('00000000-0000-4000-8000-000000000002', 'p1', 'junior');
CREATE TEMP TABLE acl0 AS SELECT string_agg(grantee||privilege_type, ',' ORDER BY grantee, privilege_type) AS acl FROM information_schema.role_table_grants WHERE table_name = 'video_access';
