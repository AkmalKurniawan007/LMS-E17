-- ====================================================================
-- STAGING BASELINE IMPORT: 02_auth_storage_baseline.sql
-- TARGET: Fresh Supabase Project 'e17course-staging' ONLY
--
-- KONTEN METADATA TAMBAHAN:
-- 1. Pemicu Kustom auth.users (on_auth_user_created & on_marketing_signup).
-- 2. Bucket Storage Uji Staging 'payment-proofs' (Private, 5MB limit).
-- 3. Kebijakan Row Level Security (RLS) storage.objects dari baseline (28 policies).
--
-- PERINGATAN:
-- - Jalankan HANYA SETELAH 01_public_schema_baseline.sql berhasil di-commit.
-- - Mengharuskan tabel public.users ada dan tabel auth.users serta public.users KOSONG.
-- - DILARANG MENJALANKAN DI DATABASE YANG SUDAH MEMILIKI AKUN PENGGUNA ATAU PRODUKSI!
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 1. PRECHECK FAIL-CLOSED: Validasi Kondisi Fresh Staging
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_auth_count int;
  v_public_user_count int;
  v_existing_storage_policies int;
  v_existing_storage_objects int;
BEGIN
  -- 1.1 Pastikan 01_public_schema_baseline.sql sudah dijalankan
  IF to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel public.users belum ada. Pastikan 01_public_schema_baseline.sql telah berhasil dijalankan terlebih dahulu!'
      USING ERRCODE = '55000';
  END IF;

  -- 1.2 Pastikan fungsi trigger auth sudah tersedia di skema public
  IF to_regprocedure('public.handle_new_user()') IS NULL OR to_regprocedure('public.handle_marketing_signup()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fungsi trigger public.handle_new_user() atau public.handle_marketing_signup() tidak ditemukan.'
      USING ERRCODE = '55000';
  END IF;

  -- 1.3 Pastikan auth.users KOSONG (tanpa akun pengguna apa pun)
  SELECT count(*) INTO v_auth_count FROM auth.users;
  IF v_auth_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan akun pengguna di auth.users (% akun). Skrip ini hanya untuk lingkungan staging baru yang bersih!', v_auth_count
      USING ERRCODE = '55000';
  END IF;

  -- 1.4 Pastikan public.users KOSONG
  SELECT count(*) INTO v_public_user_count FROM public.users;
  IF v_public_user_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan data pengguna di public.users (% baris). Database target tidak bersih!', v_public_user_count
      USING ERRCODE = '55000';
  END IF;

  -- 1.5 Pastikan pemicu kustom pada auth.users belum ada
  IF EXISTS (
    SELECT 1 FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'auth' AND c.relname = 'users'
      AND tg.tgname IN ('on_auth_user_created', 'on_marketing_signup')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger kustom pada auth.users sudah ada.'
      USING ERRCODE = '55000';
  END IF;

  -- 1.6 Pastikan bucket storage payment-proofs belum ada
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'payment-proofs') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Bucket storage payment-proofs sudah ada.'
      USING ERRCODE = '55000';
  END IF;

  -- 1.7 Pastikan TIDAK ADA kebijakan RLS pada storage.objects yang sudah ada
  SELECT count(*) INTO v_existing_storage_policies
  FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects';
  IF v_existing_storage_policies > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % kebijakan RLS pada storage.objects yang sudah ada. Skrip ini hanya boleh dijalankan jika storage.objects belum memiliki kebijakan buatan.', v_existing_storage_policies
      USING ERRCODE = '55000';
  END IF;

  -- 1.8 Pastikan tabel storage.objects KOSONG
  SELECT count(*) INTO v_existing_storage_objects
  FROM storage.objects;
  IF v_existing_storage_objects > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % objek berkas pada storage.objects. Database staging target tidak bersih!', v_existing_storage_objects
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 2. PEMICU KUSTOM PADA auth.users (DIVERIFIKASI DARI PREFLIGHT PRODUKSI)
-- --------------------------------------------------------------------

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

CREATE TRIGGER on_marketing_signup
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_marketing_signup();

-- --------------------------------------------------------------------
-- 3. BUCKET STORAGE UJI STAGING: payment-proofs
--
-- CATATAN METADATA:
-- Konfigurasi bucket ini adalah TEST CONFIG untuk lingkungan staging:
-- Private (public = false), batas ukuran berkas 5MB (5242880 bytes),
-- MIME types: image/png, image/jpeg, application/pdf.
-- File atau objek storage produksi TIDAK DISALIN ke staging.
-- Bucket lain yang direferensikan dalam policy (avatars, bulk-imports, dll.)
-- didokumentasikan sebagai baseline eksternal parsial (belum diprovisi).
-- --------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'payment-proofs',
  'payment-proofs',
  false,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'application/pdf']
);

-- --------------------------------------------------------------------
-- 4. KEBIJAKAN ROW LEVEL SECURITY (RLS) storage.objects (28 KEBIJAKAN)
-- --------------------------------------------------------------------

CREATE POLICY "Allow authenticated delete from avatars"
  ON storage.objects FOR DELETE
  TO "authenticated"
  USING ((bucket_id = 'avatars'::text));

CREATE POLICY "Allow authenticated delete from bulk-imports"
  ON storage.objects FOR DELETE
  TO "authenticated"
  USING ((bucket_id = 'bulk-imports'::text));

CREATE POLICY "Allow authenticated delete from certificates"
  ON storage.objects FOR DELETE
  TO "authenticated"
  USING ((bucket_id = 'certificates'::text));

CREATE POLICY "Allow authenticated delete from materials"
  ON storage.objects FOR DELETE
  TO "authenticated"
  USING ((bucket_id = 'materials'::text));

CREATE POLICY "Allow authenticated delete from portfolio-assets"
  ON storage.objects FOR DELETE
  TO "authenticated"
  USING ((bucket_id = 'portfolio-assets'::text));

CREATE POLICY "Allow authenticated delete from task-submissions"
  ON storage.objects FOR DELETE
  TO "authenticated"
  USING ((bucket_id = 'task-submissions'::text));

CREATE POLICY "Allow authenticated read from avatars"
  ON storage.objects FOR SELECT
  TO "authenticated"
  USING ((bucket_id = 'avatars'::text));

CREATE POLICY "Allow authenticated read from bulk-imports"
  ON storage.objects FOR SELECT
  TO "authenticated"
  USING ((bucket_id = 'bulk-imports'::text));

CREATE POLICY "Allow authenticated read from certificates"
  ON storage.objects FOR SELECT
  TO "authenticated"
  USING ((bucket_id = 'certificates'::text));

CREATE POLICY "Allow authenticated read from materials"
  ON storage.objects FOR SELECT
  TO "authenticated"
  USING ((bucket_id = 'materials'::text));

CREATE POLICY "Allow authenticated read from portfolio-assets"
  ON storage.objects FOR SELECT
  TO "authenticated"
  USING ((bucket_id = 'portfolio-assets'::text));

CREATE POLICY "Allow authenticated read from task-submissions"
  ON storage.objects FOR SELECT
  TO "authenticated"
  USING ((bucket_id = 'task-submissions'::text));

CREATE POLICY "Allow authenticated update in avatars"
  ON storage.objects FOR UPDATE
  TO "authenticated"
  USING ((bucket_id = 'avatars'::text));

CREATE POLICY "Allow authenticated update in certificates"
  ON storage.objects FOR UPDATE
  TO "authenticated"
  USING ((bucket_id = 'certificates'::text));

CREATE POLICY "Allow authenticated update in materials"
  ON storage.objects FOR UPDATE
  TO "authenticated"
  USING ((bucket_id = 'materials'::text));

CREATE POLICY "Allow authenticated update in portfolio-assets"
  ON storage.objects FOR UPDATE
  TO "authenticated"
  USING ((bucket_id = 'portfolio-assets'::text));

CREATE POLICY "Allow authenticated update in task-submissions"
  ON storage.objects FOR UPDATE
  TO "authenticated"
  USING ((bucket_id = 'task-submissions'::text));

CREATE POLICY "Allow authenticated upload to avatars"
  ON storage.objects FOR INSERT
  TO "authenticated"
  WITH CHECK ((bucket_id = 'avatars'::text));

CREATE POLICY "Allow authenticated upload to bulk-imports"
  ON storage.objects FOR INSERT
  TO "authenticated"
  WITH CHECK ((bucket_id = 'bulk-imports'::text));

CREATE POLICY "Allow authenticated upload to certificates"
  ON storage.objects FOR INSERT
  TO "authenticated"
  WITH CHECK ((bucket_id = 'certificates'::text));

CREATE POLICY "Allow authenticated upload to materials"
  ON storage.objects FOR INSERT
  TO "authenticated"
  WITH CHECK ((bucket_id = 'materials'::text));

CREATE POLICY "Allow authenticated upload to portfolio-assets"
  ON storage.objects FOR INSERT
  TO "authenticated"
  WITH CHECK ((bucket_id = 'portfolio-assets'::text));

CREATE POLICY "Allow authenticated upload to task-submissions"
  ON storage.objects FOR INSERT
  TO "authenticated"
  WITH CHECK ((bucket_id = 'task-submissions'::text));

CREATE POLICY "Allow authenticated uploads"
  ON storage.objects FOR INSERT
  TO "authenticated"
  WITH CHECK ((bucket_id = 'payment-proofs'::text));

CREATE POLICY "Allow authenticated view"
  ON storage.objects FOR SELECT
  TO "authenticated"
  USING ((bucket_id = 'payment-proofs'::text));

CREATE POLICY "Allow public read from avatars"
  ON storage.objects FOR SELECT
  TO "anon"
  USING ((bucket_id = 'avatars'::text));

CREATE POLICY "Allow public read from certificates"
  ON storage.objects FOR SELECT
  TO "anon"
  USING ((bucket_id = 'certificates'::text));

CREATE POLICY "Allow public read from portfolio-assets"
  ON storage.objects FOR SELECT
  TO "anon"
  USING ((bucket_id = 'portfolio-assets'::text));


COMMIT;
