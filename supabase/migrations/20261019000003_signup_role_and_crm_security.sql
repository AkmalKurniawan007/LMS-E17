-- ====================================================================
-- MIGRATION: 20261019000003_signup_role_and_crm_security.sql
-- FASE 3: KEAMANAN PERAN PENDAFTARAN & INTEGRASI CRM MARKETING
--
-- ATURAN BISNIS RESMI (DIPILIH OLEH PENGGUNA):
-- 1. Pendaftaran web publik = calon pembeli tanpa hak peran LMS (public.users.role NULL),
--    serta tercatat sebagai prospek CRM di marketing_leads.
-- 2. Pengguna baru HANYA menjadi 'siswa' setelah transaksi pesanan disetujui /
--    dikonfirmasi oleh admin, pendaftaran batch valid, atau promosi manual oleh admin.
-- 3. Pengguna publik DILARANG menentukan peran admin, mentor, atau siswa sendiri
--    melalui user_metadata saat mendaftar.
-- 4. Akun yang sudah ada TIDAK DIUBAH atau di-backfill oleh migrasi ini.
--
-- STATUS: DRAF MIGRASI - BELUM DITERAPKAN KE DATABASE AKTIF (NOT APPLIED)
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 0. PRECHECK FAIL-CLOSED: Pastikan Prasyarat Objek Database Tersedia
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_enum_labels text[];
  v_role_nullable text;
  v_role_udt text;
  v_role_schema text;
BEGIN
  -- 0.1 Pastikan tipe enum public.user_role memuat tepat ('admin', 'mentor', 'siswa')
  SELECT array_agg(e.enumlabel ORDER BY e.enumsortorder) INTO v_enum_labels
  FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public' AND t.typname = 'user_role';

  IF v_enum_labels IS NULL OR v_enum_labels <> ARRAY['admin', 'mentor', 'siswa']::text[] THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Enum public.user_role tidak memuat label yang diharapkan (ditemukan: %).', v_enum_labels
      USING ERRCODE = '55000';
  END IF;

  -- 0.2 Pastikan kolom public.users.role menggunakan tipe public.user_role dan bersifat nullable
  SELECT is_nullable, udt_name, udt_schema INTO v_role_nullable, v_role_udt, v_role_schema
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role';

  IF v_role_udt IS NULL OR v_role_udt <> 'user_role' OR v_role_schema IS DISTINCT FROM 'public' THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom public.users.role tidak menggunakan tipe user_role (tipe: %).', v_role_udt
      USING ERRCODE = '55000';
  END IF;

  IF v_role_nullable IS NULL OR v_role_nullable <> 'YES' THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom public.users.role tidak bersifat nullable (is_nullable: %).', v_role_nullable
      USING ERRCODE = '55000';
  END IF;

  -- 0.3 Pastikan tabel public.marketing_leads dan constraint source check ada
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'marketing_leads'
      AND con.conname = 'marketing_leads_source_check'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Constraint marketing_leads_source_check tidak ditemukan.'
      USING ERRCODE = '55000';
  END IF;

  -- 0.4 Pastikan seluruh 4 fungsi aplikasi yang akan diperbarui sudah terdaftar (mencegah pembuatan di target yang salah)
  IF to_regprocedure('public.handle_new_user()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fungsi public.handle_new_user() belum ada di target.' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.guard_users_role()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fungsi public.guard_users_role() belum ada di target.' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.handle_marketing_signup()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fungsi public.handle_marketing_signup() belum ada di target.' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.ensure_marketing_profile()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fungsi public.ensure_marketing_profile() belum ada di target.' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.app_is_admin()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fungsi helper public.app_is_admin() belum ada di target.' USING ERRCODE = '55000';
  END IF;

  -- 0.5 Pastikan 3 pemicu yang diharapkan sudah ada, aktif (tgenabled = 'O'), dan terikat ke fungsi yang benar
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = tg.tgfoid
    JOIN pg_namespace np ON np.oid = p.pronamespace
    WHERE n.nspname = 'public' AND c.relname = 'users'
      AND tg.tgname = 'guard_users_role_trg'
      AND tg.tgtype = 23 -- ROW + BEFORE + INSERT + UPDATE
      AND tg.tgenabled = 'O'
      AND np.nspname = 'public' AND p.proname = 'guard_users_role'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_users_role_trg pada public.users tidak terpasang/aktif dengan binding yang benar.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = tg.tgfoid
    JOIN pg_namespace np ON np.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND c.relname = 'users'
      AND tg.tgname = 'on_auth_user_created'
      AND tg.tgtype = 5 -- ROW + AFTER + INSERT
      AND tg.tgenabled = 'O'
      AND np.nspname = 'public' AND p.proname = 'handle_new_user'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger on_auth_user_created pada auth.users tidak terpasang/aktif dengan binding yang benar.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger tg
    JOIN pg_class c ON c.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = tg.tgfoid
    JOIN pg_namespace np ON np.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND c.relname = 'users'
      AND tg.tgname = 'on_marketing_signup'
      AND tg.tgtype = 5 -- ROW + AFTER + INSERT
      AND tg.tgenabled = 'O'
      AND np.nspname = 'public' AND p.proname = 'handle_marketing_signup'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger on_marketing_signup pada auth.users tidak terpasang/aktif dengan binding yang benar.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 1. HAPUS DEFAULT NILAI KOLOM public.users.role (DROP DEFAULT)
-- Menjamin metadata column_default bernilai SQL NULL (tanpa default implisit)
-- dan kolom tetap nullable sehingga pengguna baru yang mendaftar memiliki role = NULL.
-- --------------------------------------------------------------------
ALTER TABLE public.users ALTER COLUMN role DROP DEFAULT;

-- --------------------------------------------------------------------
-- 2. PEMBARUAN FUNGSI TRIGGER: public.handle_new_user()
--
-- Perubahan Keamanan:
-- - Menyetel SET search_path = '' untuk mitigasi injection.
-- - Mengabaikan APAPUN nilai 'role' di user_metadata (mencegah eskalasi hak).
-- - Memasukkan baris profil baru dengan role = NULL (calon pembeli).
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.users (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NULL
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$;

-- --------------------------------------------------------------------
-- 3. PEMBARUAN FUNGSI TRIGGER: public.guard_users_role()
--
-- Perubahan Keamanan:
-- - SET search_path = ''.
-- - auth.uid() IS NULL TIDAK LAGI menjadi celah bypass.
-- - Mengevaluasi peran database tepercaya via current_setting('role', true)
--   dengan fallback ke session_user jika 'none' / NULL.
--   (Di dalam SECURITY DEFINER, current_user selalu 'postgres', sehingga
--    pemeriksaan current_user DILARANG).
-- - Mengevaluasi admin aplikasi melalui public.app_is_admin().
-- - INSERT oleh non-admin: DILARANG menetapkan role != NULL (SQLSTATE 42501).
-- - UPDATE oleh non-admin: DILARANG mengubah role apa pun (SQLSTATE 42501).
--   Pengguna tetap dapat memperbarui profil sendiri selama role tidak berubah.
-- - Sesi istimewa (admin aplikasi, service_role, SQL editor postgres) diizinkan
--   menetapkan atau mengubah peran pengguna secara sah.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_users_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_effective_role text;
  v_is_privileged boolean := false;
BEGIN
  -- 1. Evaluasi konteks database tepercaya (SQL Editor postgres / service_role)
  v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);

  IF v_effective_role IN ('postgres', 'service_role', 'supabase_admin') THEN
    v_is_privileged := true;
  END IF;

  -- 2. Evaluasi hak admin aplikasi untuk pemanggil sesi terautentikasi (auth.uid)
  IF NOT v_is_privileged AND auth.uid() IS NOT NULL THEN
    IF COALESCE(public.app_is_admin(), false) THEN
      v_is_privileged := true;
    END IF;
  END IF;

  -- 3. Jika pemanggil adalah sesi berhak istimewa, izinkan mutasi peran
  IF v_is_privileged THEN
    RETURN NEW;
  END IF;

  -- 4. Penegakan ketat untuk pemanggil non-admin (anon / siswa / calon pembeli):
  IF TG_OP = 'INSERT' THEN
    -- Pendaftaran mandiri tidak boleh menetapkan peran apa pun selain NULL
    IF NEW.role IS NOT NULL THEN
      RAISE EXCEPTION 'Akses ditolak: Pendaftaran pengguna baru tidak boleh menetapkan peran'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Non-admin dapat mengedit nama/avatar profil sendiri, tetapi dilarang mengubah peran
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Akses ditolak: Perubahan peran hanya boleh dilakukan oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- --------------------------------------------------------------------
-- 4. PEMBARUAN FUNGSI TRIGGER: public.handle_marketing_signup()
--
-- Perubahan Keamanan:
-- - SET search_path = ''.
-- - Menggunakan source valid 'web_register' (mematuhi constraint check).
-- - Idempoten: ON CONFLICT (email) HANYA memperbarui last_activity = now()
--   tanpa me-reset status prospek, catatan admin, atau relasi konversi.
-- - Memastikan profil pengguna di public.users berstatus role = NULL.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_marketing_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
  IF NEW.raw_user_meta_data->>'signup_source' = 'marketing' THEN
    -- 1. Buat profil di public.users jika belum ada (role dibiarkan NULL)
    INSERT INTO public.users (id, email, full_name, role)
    VALUES (
      NEW.id,
      NEW.email,
      COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
      NULL
    )
    ON CONFLICT (id) DO NOTHING;

    -- 2. Catat atau perbarui aktivitas prospek CRM marketing
    INSERT INTO public.marketing_leads (full_name, email, source, status, last_activity)
    VALUES (
      COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
      NEW.email,
      'web_register',
      'new',
      now()
    )
    ON CONFLICT (email) DO UPDATE SET
      last_activity = now();
  END IF;
  RETURN NEW;
END;
$function$;

-- --------------------------------------------------------------------
-- 5. PEMBARUAN FUNGSI RPC: public.ensure_marketing_profile()
--
-- Perubahan Keamanan:
-- - SET search_path = ''.
-- - Menolak panggilan tanpa auth.uid() dengan SQLSTATE 42501.
-- - Profil dibuat dengan role = NULL hanya jika belum ada.
-- - Tidak pernah menimpa peran yang sudah ada.
-- - Lead CRM HANYA dicatat untuk calon pembeli (role IS NULL) dengan source 'web_register'.
-- - Akun admin, mentor, atau siswa tidak dibuatkan lead baru.
-- - Mengembalikan role yang ada atau 'guest' untuk kompatibilitas UI.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_marketing_profile()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: Autentikasi diperlukan'
      USING ERRCODE = '42501';
  END IF;

  SELECT email,
         COALESCE(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', split_part(email, '@', 1)),
         COALESCE(raw_user_meta_data->>'avatar_url', raw_user_meta_data->>'picture')
  INTO v_email, v_name, v_avatar
  FROM auth.users
  WHERE id = v_uid;

  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan di sistem autentikasi'
      USING ERRCODE = '42501';
  END IF;

  -- Buat profil di public.users jika belum ada (role dibiarkan NULL untuk calon pembeli)
  INSERT INTO public.users (id, email, full_name, avatar_url, role)
  VALUES (v_uid, v_email, v_name, v_avatar, NULL)
  ON CONFLICT (id) DO NOTHING;

  SELECT role::text INTO v_role FROM public.users WHERE id = v_uid;

  -- Lead CRM hanya dicatat atau diperbarui untuk calon pembeli (role IS NULL)
  IF v_role IS NULL THEN
    INSERT INTO public.marketing_leads (full_name, email, source, status, last_activity)
    VALUES (v_name, v_email, 'web_register', 'new', now())
    ON CONFLICT (email) DO UPDATE SET
      last_activity = now();
  END IF;

  RETURN COALESCE(v_role, 'guest');
END;
$function$;

-- --------------------------------------------------------------------
-- 6. PENGETATAN HAK AKSES EKSEKUSI (ACL)
--
-- - ensure_marketing_profile: Cabut dari PUBLIC & anon, izinkan authenticated & service_role.
-- - Fungsi pemicu (handle_new_user, handle_marketing_signup, guard_users_role):
--   Cabut dari PUBLIC & anon agar tidak dapat dieksekusi secara sembarangan via RPC.
-- --------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.ensure_marketing_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_marketing_profile() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.handle_marketing_signup() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.guard_users_role() FROM PUBLIC, anon;

COMMIT;
