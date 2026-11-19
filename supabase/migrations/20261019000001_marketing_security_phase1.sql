-- ====================================================================
-- MIGRATION: 20261019000001_marketing_security_phase1.sql
-- FASE 1: PENGETATAN KEAMANAN & OTORISASI SUBSISTEM WEB MARKETING
--
-- PERINGATAN: Berkas ini HANYA berupa definisi migrasi dan TIDAK BOLEH
-- dijalankan langsung ke database aktif pada fase ini sesuai mandat sesi.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 1. TABEL: payment_accounts
-- Masalah Audit: Policy "Enable all access for authenticated users"
-- memberikan izin ALL (INSERT, UPDATE, DELETE) kepada seluruh user login.
-- Solusi:
--   - Hapus policy permisif lama dan policy duplikat.
--   - Izinkan publik hanya membaca rekening AKTIF (is_active = true),
--     atau admin membaca semua status.
--   - Batasi mutasi INSERT, UPDATE, DELETE hanya untuk user berstatus admin.
-- --------------------------------------------------------------------
ALTER TABLE public.payment_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable all access for authenticated users" ON public.payment_accounts;
DROP POLICY IF EXISTS "Enable read access for all" ON public.payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_public_read_active" ON public.payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_admin_all" ON public.payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_admin_insert" ON public.payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_admin_update" ON public.payment_accounts;
DROP POLICY IF EXISTS "payment_accounts_admin_delete" ON public.payment_accounts;

-- SELECT: Publik hanya dapat membaca rekening yang aktif, admin dapat membaca semua
CREATE POLICY "payment_accounts_public_read_active"
  ON public.payment_accounts FOR SELECT
  TO public
  USING (
    is_active = true
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND role = 'admin'
      )
    )
  );

-- INSERT: Hanya admin
CREATE POLICY "payment_accounts_admin_insert"
  ON public.payment_accounts FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- UPDATE: Hanya admin
CREATE POLICY "payment_accounts_admin_update"
  ON public.payment_accounts FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE id = auth.uid() AND role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- DELETE: Hanya admin
CREATE POLICY "payment_accounts_admin_delete"
  ON public.payment_accounts FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- --------------------------------------------------------------------
-- 2. TABEL: marketing_page_views
-- Masalah Audit: Policy "Allow admin to select page views" mengizinkan
-- peran 'public' dengan kualifikasi true, membocorkan analitik & session ID.
-- Solusi:
--   - Hapus policy SELECT yang terbuka untuk publik.
--   - Pertahankan INSERT untuk pelacakan analitik publik/anon.
--   - Batasi SELECT hanya untuk pengguna dengan role = 'admin'.
-- --------------------------------------------------------------------
ALTER TABLE public.marketing_page_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow admin to select page views" ON public.marketing_page_views;
DROP POLICY IF EXISTS "marketing_page_views_admin_select" ON public.marketing_page_views;
DROP POLICY IF EXISTS "Allow anon insert page views" ON public.marketing_page_views;
DROP POLICY IF EXISTS "marketing_page_views_insert_public" ON public.marketing_page_views;

-- INSERT: Publik (anon & authenticated) dapat merekam kunjungan halaman
CREATE POLICY "marketing_page_views_insert_public"
  ON public.marketing_page_views FOR INSERT
  TO public
  WITH CHECK (true);

-- SELECT: Hanya admin yang dapat melihat riwayat kunjungan & analitik
CREATE POLICY "marketing_page_views_admin_select"
  ON public.marketing_page_views FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- --------------------------------------------------------------------
-- 3. STORAGE BUCKET: payment-proofs
-- Masalah Audit: Policy "Allow authenticated view" mengizinkan semua
-- pengguna login membaca bukti transfer pengguna lain di seluruh bucket.
-- Solusi:
--   - Hapus policy storage objek yang terlalu permisif.
--   - Batasi SELECT, INSERT, UPDATE, DELETE hanya pada folder milik user sendiri
--     (storage.foldername(name))[1] = auth.uid()::text ATAU role = 'admin'.
--   - JANGAN menghapus atau mengubah policy bucket storage lainnya.
-- --------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow authenticated view" ON storage.objects;
DROP POLICY IF EXISTS "Allow authenticated uploads" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_user_upload_own" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_user_read_own" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_user_update_own" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_admin_all" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_insert_owner_or_admin" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_select_owner_or_admin" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_update_owner_or_admin" ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_delete_owner_or_admin" ON storage.objects;

-- INSERT: Pengguna hanya boleh mengunggah ke foldernya sendiri, atau admin
CREATE POLICY "payment_proofs_insert_owner_or_admin"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND role = 'admin'
      )
    )
  );

-- SELECT: Pengguna hanya boleh melihat bukti di foldernya sendiri, atau admin
CREATE POLICY "payment_proofs_select_owner_or_admin"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND role = 'admin'
      )
    )
  );

-- UPDATE: Pengguna hanya boleh memperbarui bukti di foldernya sendiri, atau admin
CREATE POLICY "payment_proofs_update_owner_or_admin"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND role = 'admin'
      )
    )
  )
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND role = 'admin'
      )
    )
  );

-- DELETE: Pengguna hanya boleh menghapus bukti di foldernya sendiri, atau admin
CREATE POLICY "payment_proofs_delete_owner_or_admin"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (
        SELECT 1 FROM public.users
        WHERE id = auth.uid() AND role = 'admin'
      )
    )
  );

-- --------------------------------------------------------------------
-- 4. VIEW: marketing_leads_crm (SECURITY INVOKER)
-- Masalah Audit: View marketing_leads_crm didefinisikan sebagai plain VIEW
-- dengan hak pemilik (security definer default di PostgreSQL view) dan
-- di-GRANT SELECT ke ALL authenticated. Kueri REST langsung melewati RLS
-- tabel marketing_leads, users, dan checkout_orders.
-- Solusi:
--   - Set security_invoker = true (PostgreSQL 15+) agar kueri ke view ini
--     mengevaluasi hak dan RLS dari pemanggil (invoker), sehingga hanya
--     admin yang dapat melihat leads CRM melalui aturan RLS marketing_leads.
-- --------------------------------------------------------------------
ALTER VIEW public.marketing_leads_crm SET (security_invoker = true);

COMMIT;
