-- ====================================================================
-- DRAFT: draft_rls_enrollments.sql
-- Lokasi: supabase/drafts/draft_rls_enrollments.sql
-- Status: DRAFT / TERTUNDA (JANGAN DIJALANKAN OTOMATIS)
-- ====================================================================
-- Rationale:
-- Policy pada tabel LMS saat ini masih menggunakan policy permissive (USING(true)).
-- Menyalakan RLS secara parsial tanpa migrasi menyeluruh pada seluruh query dan relasi
-- berisiko merusak fungsionalitas LMS yang sedang aktif. Guard tier utama saat ini
-- dijamin sepenuhnya di runtime Server Actions (T4: requireCapability).
-- ====================================================================

/*
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;

-- 1. Siswa hanya dapat membaca data enrollment miliknya sendiri
DROP POLICY IF EXISTS "enrollments_user_read_own" ON public.enrollments;
CREATE POLICY "enrollments_user_read_own" ON public.enrollments
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- 2. Admin memiliki hak penuh untuk membaca dan mengelola semua enrollment
DROP POLICY IF EXISTS "enrollments_admin_all" ON public.enrollments;
CREATE POLICY "enrollments_admin_all" ON public.enrollments
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- 3. Mentor dapat membaca data enrollment untuk batch yang dia bimbing
DROP POLICY IF EXISTS "enrollments_mentor_read" ON public.enrollments;
CREATE POLICY "enrollments_mentor_read" ON public.enrollments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.batch_mentors
      WHERE batch_id = public.enrollments.batch_id
        AND mentor_id = auth.uid()
    )
  );
*/
