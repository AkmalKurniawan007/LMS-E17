-- Applied to the shared Supabase database as migration 20261201145005 (storage_hardening_v1) on 2026-12-01.
-- Source: supabase/drafts/storage-hardening/01_apply.sql (header comments trimmed when applied). Rollback: supabase/drafts/storage-hardening/02_rollback.sql.
-- REVIEW ONLY (C7b): storage hardening. NOT applied anywhere.
-- Baseline (captured 2026-11-09 + batch1 migration 20261113152205, re-checked 2026-12-01): 26 broad policies
--   "Allow authenticated {delete from|read from|update in|upload to} <bucket>" (bulk-imports has no UPDATE) and
--   "Allow public read from {avatars,certificates,portfolio-assets}" (anon), plus 3 payment-proofs policies
--   (batch1_proofs_insert / batch1_proofs_read / RESTRICTIVE batch1_proofs_immutable) that this script never touches.
-- Result:
--   private buckets : task-submissions, materials, bulk-imports, certificate-templates, certificates
--   public buckets  : avatars, portfolio-assets (public URLs are served by the bucket flag, not by RLS)
--   task-submissions: siswa insert/read own folder "<uid>/..."; admin everything. No owner update/delete (evidence stays put).
--   materials       : path "<batch_id>/..."; admin or assigned mentor write; students of that batch (and alumni) read.
--   avatars         : owner path "<uid>-..." or "<uid>/..." insert/update/delete/read; admin everything.
--   portfolio-assets: owner folder "<uid>/..."; admin everything.
--   certificates, certificate-templates, bulk-imports: admin only (app downloads go through admin-signed URLs).
-- storage.objects rows are never modified. Apply as postgres: psql -X -v ON_ERROR_STOP=1 -f 01_apply.sql
-- Run 00_preflight_read_only.sql first. The certificate-template preview change in src/ must be deployed with (or before) this script.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE storage.objects, storage.buckets IN ACCESS EXCLUSIVE MODE;

CREATE TEMP TABLE c7b_objects_before ON COMMIT DROP AS SELECT bucket_id, count(*) AS n FROM storage.objects GROUP BY bucket_id;

DO $precheck$
DECLARE
  expected text[];
  actual text[];
BEGIN
  IF NOT (to_regprocedure('public.app_is_admin()') IS NOT NULL AND to_regprocedure('public.app_my_role()') IS NOT NULL
          AND to_regprocedure('public.app_can_manage_batch(uuid)') IS NOT NULL AND to_regprocedure('public.app_can_view_batch(uuid)') IS NOT NULL
          AND to_regprocedure('storage.foldername(text)') IS NOT NULL) THEN
    RAISE EXCEPTION 'C7b precheck: required helper missing (LMS RLS batch-scope migration / storage.foldername)';
  END IF;
  IF (SELECT array_agg(id || ':' || public ORDER BY id) FROM storage.buckets) IS DISTINCT FROM ARRAY[
      'avatars:true', 'bulk-imports:false', 'certificate-templates:true', 'certificates:true', 'materials:true',
      'payment-proofs:false', 'portfolio-assets:true', 'task-submissions:true'] THEN
    RAISE EXCEPTION 'C7b precheck: bucket list/visibility drift';
  END IF;
  SELECT array_agg(x ORDER BY x) INTO expected FROM (
    SELECT 'Allow authenticated ' || o.label || ' ' || b || '|' || o.cmd AS x
    FROM unnest(ARRAY['avatars', 'bulk-imports', 'certificates', 'materials', 'portfolio-assets', 'task-submissions']) b
    CROSS JOIN (VALUES ('delete from', 'DELETE'), ('read from', 'SELECT'), ('update in', 'UPDATE'), ('upload to', 'INSERT')) o(label, cmd)
    WHERE NOT (b = 'bulk-imports' AND o.cmd = 'UPDATE')) e;
  SELECT array_agg(x ORDER BY x) INTO actual FROM (
    SELECT policyname || '|' || cmd AS x FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname ~ '^Allow authenticated (delete from|read from|update in|upload to) ') a;
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'C7b precheck: broad authenticated policy set drift: %', actual;
  END IF;
  IF EXISTS (SELECT FROM pg_policies p WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
             AND p.policyname ~ '^Allow authenticated (delete from|read from|update in|upload to) '
             AND (p.permissive <> 'PERMISSIVE' OR p.roles <> ARRAY['authenticated'::name]
                  OR coalesce(p.qual, p.with_check) !~ '^\(bucket_id = ''[a-z-]+''::text\)$')) THEN
    RAISE EXCEPTION 'C7b precheck: a broad policy is not the captured bucket-only definition';
  END IF;
  IF (SELECT array_agg(policyname::text ORDER BY policyname) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname LIKE 'Allow public read from %') IS DISTINCT FROM
     ARRAY['Allow public read from avatars', 'Allow public read from certificates', 'Allow public read from portfolio-assets'] THEN
    RAISE EXCEPTION 'C7b precheck: anon read policy drift';
  END IF;
  IF (SELECT array_agg(policyname::text ORDER BY policyname) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
      AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%payment-proofs%')
     IS DISTINCT FROM ARRAY['batch1_proofs_immutable', 'batch1_proofs_insert', 'batch1_proofs_read'] THEN
    RAISE EXCEPTION 'C7b precheck: payment-proofs policy set drift';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects') <> 29 THEN
    RAISE EXCEPTION 'C7b precheck: expected exactly 29 storage.objects policies (26 broad/anon + 3 payment-proofs)';
  END IF;
END
$precheck$;

-- Remove exactly the 26 captured policies (payment-proofs policies are left alone).
DO $drop$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
           AND (policyname ~ '^Allow authenticated (delete from|read from|update in|upload to) ' OR policyname LIKE 'Allow public read from %') LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END
$drop$;

UPDATE storage.buckets SET public = false WHERE id IN ('task-submissions', 'materials', 'bulk-imports', 'certificate-templates', 'certificates');

-- ---- task-submissions: "<uid>/<task>_<ts>.<ext>" written by the student's browser session; everything else via admin-signed URLs.
CREATE POLICY e17_task_submissions_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'task-submissions' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'task-submissions' AND public.app_is_admin());
CREATE POLICY e17_task_submissions_owner_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'task-submissions' AND public.app_my_role() = 'siswa' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY e17_task_submissions_owner_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'task-submissions' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ---- materials: first folder is the batch id. No app code uploads here today; this fixes the convention for future use.
CREATE POLICY e17_materials_manage ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'materials' AND public.app_can_manage_batch(CASE WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (storage.foldername(name))[1]::uuid END))
  WITH CHECK (bucket_id = 'materials' AND public.app_can_manage_batch(CASE WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (storage.foldername(name))[1]::uuid END));
CREATE POLICY e17_materials_view ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'materials' AND public.app_can_view_batch(CASE WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (storage.foldername(name))[1]::uuid END));

-- ---- avatars (public bucket): profile page uploads "<uid>-<ts>.<ext>" at the bucket root.
CREATE POLICY e17_avatars_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'avatars' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'avatars' AND public.app_is_admin());
CREATE POLICY e17_avatars_owner_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND ((storage.foldername(name))[1] = auth.uid()::text OR starts_with(name, auth.uid()::text || '-')));
CREATE POLICY e17_avatars_owner_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND ((storage.foldername(name))[1] = auth.uid()::text OR starts_with(name, auth.uid()::text || '-')));
CREATE POLICY e17_avatars_owner_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND ((storage.foldername(name))[1] = auth.uid()::text OR starts_with(name, auth.uid()::text || '-')))
  WITH CHECK (bucket_id = 'avatars' AND ((storage.foldername(name))[1] = auth.uid()::text OR starts_with(name, auth.uid()::text || '-')));
CREATE POLICY e17_avatars_owner_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND ((storage.foldername(name))[1] = auth.uid()::text OR starts_with(name, auth.uid()::text || '-')));

-- ---- portfolio-assets (public bucket): owner folder "<uid>/...". No app code uses it yet.
CREATE POLICY e17_portfolio_assets_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'portfolio-assets' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'portfolio-assets' AND public.app_is_admin());
CREATE POLICY e17_portfolio_assets_owner_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'portfolio-assets' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY e17_portfolio_assets_owner_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'portfolio-assets' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY e17_portfolio_assets_owner_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'portfolio-assets' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'portfolio-assets' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY e17_portfolio_assets_owner_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'portfolio-assets' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ---- admin only: the PDF is written by the server (admin client) and opened via /api/files/certificates (admin-signed URL);
-- the public verify page reads only database rows, never the file. Templates are uploaded by the admin's session in
-- certificate-manager.tsx (INSERT + signed-URL preview need admin policies); bulk-imports is unused by the app.
CREATE POLICY e17_certificates_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'certificates' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'certificates' AND public.app_is_admin());
CREATE POLICY e17_certificate_templates_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'certificate-templates' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'certificate-templates' AND public.app_is_admin());
CREATE POLICY e17_bulk_imports_admin ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'bulk-imports' AND public.app_is_admin())
  WITH CHECK (bucket_id = 'bulk-imports' AND public.app_is_admin());

DO $postcheck$
BEGIN
  IF (SELECT array_agg(id || ':' || public ORDER BY id) FROM storage.buckets) IS DISTINCT FROM ARRAY[
      'avatars:true', 'bulk-imports:false', 'certificate-templates:false', 'certificates:false', 'materials:false',
      'payment-proofs:false', 'portfolio-assets:true', 'task-submissions:false'] THEN
    RAISE EXCEPTION 'C7b postcheck: bucket visibility wrong';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects') <> 21
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'e17\_%') <> 18
     OR EXISTS (SELECT FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND 'anon' = ANY (roles))
     OR EXISTS (SELECT FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'Allow %') THEN
    RAISE EXCEPTION 'C7b postcheck: policy set wrong';
  END IF;
  IF EXISTS (SELECT FROM c7b_objects_before b FULL JOIN (SELECT bucket_id, count(*) AS n FROM storage.objects GROUP BY bucket_id) a USING (bucket_id)
             WHERE b.n IS DISTINCT FROM a.n) THEN
    RAISE EXCEPTION 'C7b postcheck: storage.objects changed';
  END IF;
END
$postcheck$;

NOTIFY pgrst, 'reload schema';
COMMIT;
