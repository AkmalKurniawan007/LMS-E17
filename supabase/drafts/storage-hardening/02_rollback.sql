-- REVIEW ONLY (C7b rollback): restores the captured 26 broad policies and bucket visibility. payment-proofs untouched.
-- WARNING: this re-opens every object in the five buckets to any logged-in user and makes task-submissions, materials,
-- certificate-templates and certificates PUBLIC again. Objects uploaded after apply keep working (rows are never changed).
-- If the app deployed with the apply already uses signed URLs it keeps working after rollback too (signed URLs still resolve).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE storage.objects, storage.buckets IN ACCESS EXCLUSIVE MODE;

DO $drop$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'e17\_%' LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', r.policyname);
  END LOOP;
END
$drop$;

DO $restore$
DECLARE r record;
BEGIN
  FOR r IN SELECT b, o.label, o.cmd
           FROM unnest(ARRAY['avatars', 'bulk-imports', 'certificates', 'materials', 'portfolio-assets', 'task-submissions']) b
           CROSS JOIN (VALUES ('delete from', 'DELETE'), ('read from', 'SELECT'), ('update in', 'UPDATE'), ('upload to', 'INSERT')) o(label, cmd)
           WHERE NOT (b = 'bulk-imports' AND o.cmd = 'UPDATE') LOOP
    EXECUTE format('CREATE POLICY %I ON storage.objects AS PERMISSIVE FOR %s TO authenticated %s (bucket_id = %L::text)',
      'Allow authenticated ' || r.label || ' ' || r.b, r.cmd, CASE WHEN r.cmd = 'INSERT' THEN 'WITH CHECK' ELSE 'USING' END, r.b);
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['avatars', 'certificates', 'portfolio-assets']) AS b LOOP
    EXECUTE format('CREATE POLICY %I ON storage.objects AS PERMISSIVE FOR SELECT TO anon USING (bucket_id = %L::text)', 'Allow public read from ' || r.b, r.b);
  END LOOP;
END
$restore$;

UPDATE storage.buckets SET public = true WHERE id IN ('task-submissions', 'materials', 'certificate-templates', 'certificates');

DO $postcheck$
BEGIN
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects') <> 29
     OR (SELECT array_agg(id || ':' || public ORDER BY id) FROM storage.buckets) IS DISTINCT FROM ARRAY[
      'avatars:true', 'bulk-imports:false', 'certificate-templates:true', 'certificates:true', 'materials:true',
      'payment-proofs:false', 'portfolio-assets:true', 'task-submissions:true'] THEN
    RAISE EXCEPTION 'C7b rollback postcheck failed';
  END IF;
END
$postcheck$;
NOTIFY pgrst, 'reload schema';
COMMIT;
