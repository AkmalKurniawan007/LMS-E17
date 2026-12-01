\set ON_ERROR_STOP on
-- Minimal Supabase storage shape (real storage-api behaviour is NOT reproduced). Baseline = captured production policies.
CREATE ROLE supabase_storage_admin NOLOGIN;
GRANT supabase_storage_admin TO postgres;   -- precedent: migration 20261113152205 manages these policies as postgres
CREATE SCHEMA storage AUTHORIZATION supabase_storage_admin;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id), name text, owner uuid,
  created_at timestamptz DEFAULT now());
ALTER TABLE storage.buckets OWNER TO supabase_storage_admin;
ALTER TABLE storage.objects OWNER TO supabase_storage_admin;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.buckets, storage.objects TO anon, authenticated, service_role;
-- Same body as Supabase's storage.foldername.
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE _parts text[]; BEGIN _parts := string_to_array(name, '/'); RETURN _parts[1:array_length(_parts, 1) - 1]; END $$;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;
INSERT INTO storage.buckets (id, name, public) VALUES
  ('task-submissions','task-submissions',true), ('materials','materials',true), ('avatars','avatars',true), ('certificates','certificates',true),
  ('bulk-imports','bulk-imports',false), ('portfolio-assets','portfolio-assets',true), ('certificate-templates','certificate-templates',true),
  ('payment-proofs','payment-proofs',false);
-- 26 captured policies (docs/staging/02_auth_storage_baseline.sql + batch1 migration)
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT b, o.label, o.cmd FROM unnest(ARRAY['avatars','bulk-imports','certificates','materials','portfolio-assets','task-submissions']) b
           CROSS JOIN (VALUES ('delete from','DELETE'),('read from','SELECT'),('update in','UPDATE'),('upload to','INSERT')) o(label,cmd)
           WHERE NOT (b = 'bulk-imports' AND o.cmd = 'UPDATE') LOOP
    EXECUTE format('CREATE POLICY %I ON storage.objects AS PERMISSIVE FOR %s TO authenticated %s (bucket_id = %L::text)',
      'Allow authenticated ' || r.label || ' ' || r.b, r.cmd, CASE WHEN r.cmd = 'INSERT' THEN 'WITH CHECK' ELSE 'USING' END, r.b);
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['avatars','certificates','portfolio-assets']) AS b LOOP
    EXECUTE format('CREATE POLICY %I ON storage.objects AS PERMISSIVE FOR SELECT TO anon USING (bucket_id = %L::text)', 'Allow public read from ' || r.b, r.b);
  END LOOP;
END $$;
-- payment-proofs policies in the shape of batch1 (simplified bodies; the draft must leave them byte-identical)
CREATE POLICY batch1_proofs_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'payment-proofs' AND split_part(name, '/', 1) = auth.uid()::text);
CREATE POLICY batch1_proofs_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'payment-proofs' AND (public.app_is_admin() OR split_part(name, '/', 1) = auth.uid()::text));
CREATE POLICY batch1_proofs_immutable ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'payment-proofs') WITH CHECK (bucket_id <> 'payment-proofs');
-- Production object counts: task-submissions 6, avatars 1, payment-proofs 8 (synthetic names, owners are fixture users).
INSERT INTO storage.objects (bucket_id, name)
  SELECT 'task-submissions', '00000000-0000-4000-8000-000000000015' || (CASE WHEN n <= 3 THEN '_00000000-0000-4000-8000-00000000aaaa_17000000' || n || '.pdf' ELSE '/legacy' || n || '.pdf' END)
  FROM generate_series(1, 6) n;
INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', '00000000-0000-4000-8000-000000000019-1700000000.png');
INSERT INTO storage.objects (bucket_id, name) SELECT 'payment-proofs', '00000000-0000-4000-8000-000000000015/order_' || n || '.png' FROM generate_series(1, 8) n;
CREATE FUNCTION pg_temp.storage_fp() RETURNS text LANGUAGE sql AS $$
  SELECT md5(jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY policyname) FROM pg_policies p WHERE schemaname = 'storage'),
    (SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM storage.buckets b),
    (SELECT jsonb_agg(jsonb_build_array(bucket_id, name) ORDER BY bucket_id, name) FROM storage.objects))::text) $$;
CREATE TEMP TABLE st_before AS SELECT pg_temp.storage_fp() AS h;
CREATE TEMP TABLE st_payment_before AS SELECT jsonb_agg(to_jsonb(p) ORDER BY policyname) AS j FROM pg_policies p WHERE schemaname = 'storage' AND policyname LIKE 'batch1\_%';
