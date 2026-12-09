-- Loaded after bootcamp-import/01_apply.sql. No real files or identities.
CREATE ROLE fixture_storage_owner NOLOGIN;
CREATE SCHEMA storage AUTHORIZATION fixture_storage_owner;
CREATE TABLE storage.buckets (
  id text PRIMARY KEY, name text NOT NULL UNIQUE, public boolean,
  file_size_limit bigint, allowed_mime_types text[]
);
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL REFERENCES storage.buckets,
  name text NOT NULL, metadata jsonb, UNIQUE(bucket_id,name)
);
ALTER TABLE storage.objects OWNER TO fixture_storage_owner;
ALTER TABLE storage.buckets OWNER TO fixture_storage_owner;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role, fixture_preflight;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects, storage.buckets TO anon, authenticated, service_role;
-- Like registration-forms: permissive adversarial grants/policies, not a Production capture.
CREATE POLICY fixture_broad_objects ON storage.objects FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY fixture_broad_buckets ON storage.buckets FOR ALL USING (true) WITH CHECK (true);
INSERT INTO storage.buckets VALUES ('other-private','other-private',false,NULL,NULL);
INSERT INTO storage.objects (bucket_id,name) VALUES ('other-private','untouched');
ALTER ROLE fixture_preflight BYPASSRLS;
GRANT SELECT ON storage.buckets TO fixture_preflight;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;

SET ROLE service_role;
SELECT public.bootcamp_import_participant_v1('00000000-0000-0000-0000-000000000001',
 '10000000-0000-0000-0000-000000000001', participant, 'Uji', '081234567890', 'Kota', NULL, 'Umum')->>'outcome'
FROM unnest(ARRAY['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[]) participant;
RESET ROLE;
INSERT INTO public.enrollments (id,user_id,batch_id,tier,status) VALUES
 ('20000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','bootcamp','lulus'),
 ('20000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001','expert','aktif'),
 ('20000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000001','bootcamp','aktif');
INSERT INTO public.bootcamp_document_requirements (enrollment_id,user_id,created_by)
SELECT id,user_id,'00000000-0000-0000-0000-000000000001' FROM public.enrollments WHERE id IN
 ('20000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000006');
