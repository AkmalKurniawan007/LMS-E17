-- Fixtures are synthetic. The runner loads the captured app_is_admin() verbatim afterward.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE fixture_api_group NOLOGIN;
GRANT fixture_api_group TO authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.users (id uuid PRIMARY KEY, role text);
INSERT INTO public.users VALUES
 ('00000000-0000-0000-0000-000000000001','admin'),
 ('00000000-0000-0000-0000-000000000002','siswa'),
 ('00000000-0000-0000-0000-000000000003','mentor'),
 ('00000000-0000-0000-0000-000000000004',NULL);
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL UNIQUE, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL REFERENCES storage.buckets, name text NOT NULL, metadata jsonb, UNIQUE(bucket_id,name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
GRANT ALL ON storage.objects, storage.buckets TO anon, authenticated, service_role;
-- Adversarial permissive policies exercise OR-vs-AND composition, not a production dump.
CREATE POLICY fixture_broad_objects ON storage.objects FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY fixture_broad_buckets ON storage.buckets FOR ALL USING (true) WITH CHECK (true);
INSERT INTO storage.buckets VALUES ('other-private','other-private',false,NULL,NULL);
INSERT INTO storage.objects (bucket_id,name) VALUES ('other-private','untouched');
-- Model default API grants so missing per-object revocations fail.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
