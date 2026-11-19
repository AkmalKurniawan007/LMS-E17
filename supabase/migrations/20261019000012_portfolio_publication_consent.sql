-- PHASE 4C-4C1: portfolio publication consent and moderation database foundation.
-- LOCAL DRAFT ONLY. Do not run without separate staging/compatibility approval.
-- Requires reviewed phase 3 admin helper/users.role guard; PostgreSQL 17+.
-- Does not execute or require drafts 000004 through 000011.
-- Preserve existing users.portfolio_status as admin moderation switch (legacy false/null preserved).
-- Protect users.portfolio_status in a dedicated trigger guard to prevent owners bypassing admin moderation.
-- Add private table public.portfolio_publication_consents for explicit owner opt-in.
-- Table public.portfolio_publication_consents is fresh and empty; no top-level INSERT or backfill.
-- No users columns added, rewritten, or default altered; baseline users policies preserved.
BEGIN;

DO $$
DECLARE
  v_users_policies text[];
BEGIN
  IF current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Draf ini memerlukan PostgreSQL 17+ (MAINTAIN).' USING ERRCODE = '55000';
  END IF;

  -- Migration executor, NOT application caller: executor must bypass table RLS.
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Pembuat RPC/helper/guard harus role migrasi tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  -- Role service_role must have actual RLS bypass authority, not just table grants
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Role service_role harus memiliki otoritas bypass RLS (rolsuper atau rolbypassrls).' USING ERRCODE = '55000';
  END IF;

  -- Verify SQL roles count and ensure browser roles do not bypass RLS
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')) <> 3
    OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated') AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: SQL role aplikasi tidak sesuai batas RLS yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify prerequisite authority table users exists with RLS enabled
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users')
      AND relkind = 'r' AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel users harus ada dengan RLS aktif.' USING ERRCODE = '55000';
  END IF;

  -- Serialize relation DDL/writes on users before inspecting metadata.
  -- Busy table => stop immediately (SQLSTATE 55P03), not wait indefinitely.
  LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;

  -- Verify exact column set of public.users (14 columns matching baseline)
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.users')
      AND attnum > 0 AND NOT attisdropped
    HAVING count(*) = 14
      AND array_agg(attname::text ORDER BY attname::text) = ARRAY[
        'avatar_url', 'bio', 'birth_date', 'created_at', 'domicile',
        'email', 'full_name', 'id', 'institution', 'phone',
        'portfolio_status', 'role', 'tagline', 'username'
      ]::text[]
      AND bool_and(COALESCE(
        attidentity = '' AND attgenerated = '' AND (
          CASE attname
            WHEN 'id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
            WHEN 'role' THEN atttypid = 'public.user_role'::regtype AND NOT attnotnull
            WHEN 'portfolio_status' THEN atttypid = 'pg_catalog.bool'::regtype AND NOT attnotnull
            ELSE true END
        ), false))
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom users berbeda dari snapshot yang direview (harus tepat 14 kolom, id uuid NOT NULL, role user_role nullable, portfolio_status bool nullable).' USING ERRCODE = '55000';
  END IF;

  -- Verify users.role has NO default (dropped in Phase 3) and portfolio_status defaults to true
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role'
      AND column_default IS NOT NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'portfolio_status'
      AND column_default LIKE '%true%'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Default kolom users.role (harus NULL) atau users.portfolio_status (harus true) tidak sesuai spesifikasi.' USING ERRCODE = '55000';
  END IF;

  -- Validate existing 6 users policies names, commands, roles, and expressions before mutation
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_users_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users';
  IF v_users_policies IS DISTINCT FROM ARRAY[
    'users_delete_admin',
    'users_insert_own_or_admin',
    'users_select_own',
    'users_select_staff',
    'users_update_admin',
    'users_update_own'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users'
      AND NOT (
        permissive = 'PERMISSIVE' AND roles = ARRAY['authenticated']::name[]
        AND (
          (policyname = 'users_delete_admin' AND cmd = 'DELETE' AND with_check IS NULL
            AND qual LIKE '%app_is_admin()%')
          OR (policyname = 'users_insert_own_or_admin' AND cmd = 'INSERT' AND qual IS NULL
            AND with_check LIKE '%app_is_admin()%' AND with_check LIKE '%id = auth.uid()%' AND with_check LIKE '%role IS NULL%')
          OR (policyname = 'users_select_own' AND cmd = 'SELECT' AND with_check IS NULL
            AND qual LIKE '%id = auth.uid()%')
          OR (policyname = 'users_select_staff' AND cmd = 'SELECT' AND with_check IS NULL
            AND qual LIKE '%app_my_role()%' AND qual LIKE '%admin%' AND qual LIKE '%mentor%')
          OR (policyname = 'users_update_admin' AND cmd = 'UPDATE'
            AND qual LIKE '%app_is_admin()%' AND with_check LIKE '%app_is_admin()%')
          OR (policyname = 'users_update_own' AND cmd = 'UPDATE'
            AND qual LIKE '%id = auth.uid()%' AND with_check LIKE '%id = auth.uid()%' AND with_check LIKE '%role IS DISTINCT FROM%')
        )
      )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kebijakan baseline public.users berubah atau tidak lengkap. Periksa read-only; jangan ubah tanpa izin.' USING ERRCODE = '55000';
  END IF;

  -- Verify phase 3 admin helper and users.role guard metadata and unconditional binding
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.app_is_admin()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.bool'::regtype
      AND p.pronargs = 0 AND l.lanname = 'sql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_users_role()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND p.pronargs = 0 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger tg
    WHERE tg.tgrelid = to_regclass('public.users')
      AND tg.tgname = 'guard_users_role_trg' AND tg.tgtype = 23 AND tg.tgenabled = 'O'
      AND NOT tg.tgisinternal AND tgconstraint = 0 AND tgqual IS NULL AND tgattr::text = ''
      AND tg.tgnargs = 0 AND octet_length(tg.tgargs) = 0
      AND tgfoid = to_regprocedure('public.guard_users_role()')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper admin/guard role fase 3 belum memenuhi metadata prasyarat.' USING ERRCODE = '55000';
  END IF;

  -- Ensure authenticated can execute app_is_admin()
  IF NOT has_function_privilege('authenticated', 'public.app_is_admin()', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Admin session tidak dapat menjalankan helper policy app_is_admin.' USING ERRCODE = '55000';
  END IF;

  -- Verify authority table and functions have trusted owners with RLS bypass
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid = to_regclass('public.users') AND (r.rolsuper OR r.rolbypassrls)
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.app_is_admin()') AND (r.rolsuper OR r.rolbypassrls)
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.guard_users_role()') AND (r.rolsuper OR r.rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Owner tabel users atau helper prasyarat bukan role tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  -- Browser roles must NOT own or inherit ownership of authority table or functions
  IF EXISTS (
    SELECT 1 FROM pg_roles r JOIN pg_class c ON c.oid = to_regclass('public.users')
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) OR EXISTS (
    SELECT 1 FROM pg_roles r JOIN pg_proc p ON p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, p.proowner, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Role browser memiliki/mewarisi role owner tabel users atau helper prasyarat.' USING ERRCODE = '55000';
  END IF;

  -- Reject unknown non-internal DML triggers on users (baseline must have exactly 1: guard_users_role_trg)
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.users') AND NOT tgisinternal) <> 1 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger pada public.users tidak sesuai baseline (harus tepat 1 trigger guard_users_role_trg).' USING ERRCODE = '55000';
  END IF;

  -- Reject partial or replayed objects
  IF to_regclass('public.portfolio_publication_consents') IS NOT NULL
    OR to_regprocedure('public.guard_users_portfolio_moderation()') IS NOT NULL
    OR to_regprocedure('public.set_my_portfolio_publication_opt_in(boolean)') IS NOT NULL
    OR to_regprocedure('public.set_portfolio_publication_suspension(uuid,boolean)') IS NOT NULL
    OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.users') AND tgname = 'guard_users_portfolio_moderation_trg')
    OR EXISTS (SELECT 1 FROM pg_constraint WHERE conname IN (
      'portfolio_publication_consents_pkey',
      'portfolio_publication_consents_user_id_fkey',
      'portfolio_publication_consents_state_check'
    ))
    OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'portfolio_publication_consents') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Objek persetujuan/guard moderasi portofolio sudah ada; jangan overwrite atau replay DDL.' USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 1. TABEL BARU: public.portfolio_publication_consents
-- Tabel privat untuk menyimpan bukti status persetujuan saat ini (current-state evidence).
-- Enam kolom, constraint CHECK status deterministik bebas celah SQL 3VL,
-- relasi FK CASCADE non-deferrable MATCH SIMPLE ke public.users(id).
-- --------------------------------------------------------------------
CREATE TABLE public.portfolio_publication_consents (
  user_id uuid NOT NULL,
  owner_opt_in boolean NOT NULL DEFAULT false,
  consented_at timestamptz NULL,
  withdrawn_at timestamptz NULL,
  consent_version text NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portfolio_publication_consents_pkey PRIMARY KEY (user_id),
  CONSTRAINT portfolio_publication_consents_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT portfolio_publication_consents_state_check CHECK (
    COALESCE(
      (
        owner_opt_in = true
        AND consented_at IS NOT NULL
        AND consent_version = 'portfolio-public-v1'
        AND withdrawn_at IS NULL
      )
      OR
      (
        owner_opt_in = false
        AND (
          (consented_at IS NULL AND consent_version IS NULL)
          OR
          (consented_at IS NOT NULL AND consent_version = 'portfolio-public-v1' AND withdrawn_at IS NOT NULL)
        )
      ),
      false
    )
  )
);

-- --------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY (RLS) & POLICY TABEL PERSETUJUAN
-- RLS aktif: tepat SATU SELECT policy untuk authenticated (pemilik sendiri atau admin).
-- DILARANG membuat INSERT, UPDATE, atau DELETE policy bagi role browser.
-- --------------------------------------------------------------------
ALTER TABLE public.portfolio_publication_consents ENABLE ROW LEVEL SECURITY;

CREATE POLICY portfolio_publication_consents_select ON public.portfolio_publication_consents
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL AND (user_id = auth.uid() OR COALESCE(public.app_is_admin(), false)));

-- --------------------------------------------------------------------
-- 3. PENGETATAN HAK AKSES TABEL PERSETUJUAN (ACL)
-- Cabut seluruh izin dari PUBLIC, anon, dan authenticated.
-- Izinkan SELECT ke authenticated untuk RLS membaca status sendiri/admin.
-- Berikan SELECT/INSERT/UPDATE/DELETE ke service_role untuk pemeliharaan langsung terpercaya.
-- --------------------------------------------------------------------
REVOKE ALL ON TABLE public.portfolio_publication_consents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.portfolio_publication_consents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.portfolio_publication_consents TO service_role;

DO $$
DECLARE v_col record;
BEGIN
  FOR v_col IN SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.portfolio_publication_consents'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE ALL (%1$I) ON TABLE public.portfolio_publication_consents FROM PUBLIC, anon',
      v_col.attname
    );
    EXECUTE format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.portfolio_publication_consents FROM authenticated',
      v_col.attname
    );
  END LOOP;
END $$;

-- --------------------------------------------------------------------
-- 4. MITIGASI BYPASS GUARD PADA TABEL public.users
-- Cabut TRUNCATE, TRIGGER, REFERENCES, MAINTAIN dari PUBLIC, anon, dan authenticated.
-- Pertahankan SELECT/INSERT/UPDATE/DELETE terotorisasi bagi authenticated dan service_role.
-- --------------------------------------------------------------------
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE public.users FROM PUBLIC, anon, authenticated;

DO $$
DECLARE v_col record;
BEGIN
  FOR v_col IN SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.users'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE REFERENCES (%1$I) ON TABLE public.users FROM PUBLIC, anon, authenticated',
      v_col.attname
    );
  END LOOP;
END $$;

-- --------------------------------------------------------------------
-- 5. TRIGGER GUARD: public.guard_users_portfolio_moderation()
-- Mengamankan kolom users.portfolio_status dari bypass pemilik atau non-admin.
-- Definer owner bukan otoritas caller; mengevaluasi peran SQL tepercaya.
-- INSERT non-admin hanya diizinkan portfolio_status = true (default kompatibel signup).
-- UPDATE non-admin menolak perubahan nilai portfolio_status (SQLSTATE 42501).
-- --------------------------------------------------------------------
CREATE FUNCTION public.guard_users_portfolio_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_effective_role text;
  v_is_privileged boolean := false;
BEGIN
  -- 1. Evaluasi konteks database tepercaya (SQL Editor postgres / service_role / supabase_admin)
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

  -- 3. Jika pemanggil adalah sesi berhak istimewa, izinkan mutasi status moderasi
  IF v_is_privileged THEN
    RETURN NEW;
  END IF;

  -- 4. Penegakan ketat untuk pemanggil non-admin (anon / siswa / calon pembeli):
  IF TG_OP = 'INSERT' THEN
    -- Pendaftaran non-admin hanya diizinkan dengan portfolio_status = true
    -- (default kompatibel alur pendaftaran lama; true BUKAN persetujuan publikasi)
    IF NEW.portfolio_status IS NOT TRUE THEN
      RAISE EXCEPTION 'Akses ditolak: Status moderasi portofolio hanya boleh diatur oleh admin'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Non-admin dilarang mengubah status moderasi portofolio
    -- Nilai yang tidak berubah (termasuk false atau legacy NULL) diizinkan agar update profil reguler berjalan normal
    IF NEW.portfolio_status IS DISTINCT FROM OLD.portfolio_status THEN
      RAISE EXCEPTION 'Akses ditolak: Perubahan status moderasi portofolio hanya boleh dilakukan oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_users_portfolio_moderation() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_users_portfolio_moderation_trg
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_users_portfolio_moderation();

-- --------------------------------------------------------------------
-- 6. SELF RPC: public.set_my_portfolio_publication_opt_in(p_owner_opt_in boolean)
-- Mengizinkan pemilik akun mengelola persetujuan publikasi mereka sendiri.
-- Identitas diambil secara internal dari auth.uid().
-- Lock berurutan: users FOR UPDATE terlebih dahulu, lalu consents FOR UPDATE.
-- Opt-in true memerlukan users.portfolio_status IS TRUE (tidak bisa membatalkan suspensi admin).
-- Penarikan (false) selalu diizinkan meskipun akun ditangguhkan.
-- Nilai versi 'portfolio-public-v1' ditetapkan secara internal oleh fungsi.
-- --------------------------------------------------------------------
CREATE FUNCTION public.set_my_portfolio_publication_opt_in(p_owner_opt_in boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_portfolio_status boolean;
  v_consent record;
  v_now timestamptz;
BEGIN
  -- 1. Identitas pemanggil harus internal dari auth.uid(), tolak pemanggilan tanpa sesi
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: Autentikasi diperlukan'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Validasi parameter input: tidak boleh NULL
  IF p_owner_opt_in IS NULL THEN
    RAISE EXCEPTION 'Parameter opt-in tidak valid'
      USING ERRCODE = '22023';
  END IF;

  -- 3. Lock urutan pertama: kunci baris users milik pemanggil (FOR UPDATE)
  SELECT portfolio_status INTO v_portfolio_status
  FROM public.users
  WHERE id = v_actor
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan'
      USING ERRCODE = 'P0002';
  END IF;

  -- 4. Pengaktifan opt-in (true) memerlukan moderasi aktif (portfolio_status IS TRUE).
  -- Jika ditangguhkan (false) atau legacy NULL, pengguna tidak dapat mengabaikan/membuka suspensi admin.
  -- Penarikan persetujuan (false) selalu diizinkan meskipun akun dalam kondisi ditangguhkan/legacy.
  IF p_owner_opt_in IS TRUE AND v_portfolio_status IS NOT TRUE THEN
    RAISE EXCEPTION 'Akses ditolak: Portofolio sedang ditangguhkan oleh admin'
      USING ERRCODE = '42501';
  END IF;

  -- 5. Lock urutan kedua: kunci baris consent pengguna di tabel portfolio_publication_consents (FOR UPDATE)
  SELECT owner_opt_in, consented_at, withdrawn_at, consent_version
  INTO v_consent
  FROM public.portfolio_publication_consents
  WHERE user_id = v_actor
  FOR UPDATE;

  -- 6. Tangani transisi status persetujuan
  IF NOT FOUND THEN
    -- Belum ada baris persetujuan untuk pengguna ini:
    IF p_owner_opt_in IS FALSE THEN
      -- Default privasi: jika pengguna meminta opt-out (false) dan belum pernah consent,
      -- kembalikan tanda terima tanpa membuat baris baru (no-op, unchanged).
      RETURN jsonb_build_object(
        'user_id', v_actor,
        'owner_opt_in', false,
        'changed', false
      );
    ELSE
      -- Persetujuan awal pertama kali (first opt-in):
      v_now := now();
      INSERT INTO public.portfolio_publication_consents (
        user_id,
        owner_opt_in,
        consented_at,
        withdrawn_at,
        consent_version,
        updated_at
      ) VALUES (
        v_actor,
        true,
        v_now,
        NULL,
        'portfolio-public-v1',
        v_now
      );

      RETURN jsonb_build_object(
        'user_id', v_actor,
        'owner_opt_in', true,
        'changed', true
      );
    END IF;
  ELSE
    -- Baris persetujuan sudah ada:
    IF p_owner_opt_in IS TRUE THEN
      IF v_consent.owner_opt_in IS TRUE
         AND v_consent.withdrawn_at IS NULL
         AND v_consent.consent_version = 'portfolio-public-v1' THEN
        -- No-op: pengguna sudah opt-in secara konsisten, pertahankan timestamp lama
        RETURN jsonb_build_object(
          'user_id', v_actor,
          'owner_opt_in', true,
          'changed', false
        );
      ELSE
        -- Re-opt-in setelah penarikan sebelumnya: perbarui consented_at ke waktu database saat ini, reset withdrawn_at
        v_now := now();
        UPDATE public.portfolio_publication_consents
        SET owner_opt_in = true,
            consented_at = v_now,
            withdrawn_at = NULL,
            consent_version = 'portfolio-public-v1',
            updated_at = v_now
        WHERE user_id = v_actor;

        RETURN jsonb_build_object(
          'user_id', v_actor,
          'owner_opt_in', true,
          'changed', true
        );
      END IF;
    ELSE
      -- Pengguna meminta penarikan persetujuan (opt-out / false):
      IF v_consent.owner_opt_in IS FALSE THEN
        -- No-op: sudah berstatus false, pertahankan timestamp lama
        RETURN jsonb_build_object(
          'user_id', v_actor,
          'owner_opt_in', false,
          'changed', false
        );
      ELSE
        -- Penarikan persetujuan aktif (withdrawal):
        -- Pertahankan consented_at dan consent_version historis, bubuhkan withdrawn_at dan updated_at baru
        v_now := now();
        UPDATE public.portfolio_publication_consents
        SET owner_opt_in = false,
            withdrawn_at = v_now,
            updated_at = v_now
        WHERE user_id = v_actor;

        RETURN jsonb_build_object(
          'user_id', v_actor,
          'owner_opt_in', false,
          'changed', true
        );
      END IF;
    END IF;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_my_portfolio_publication_opt_in(boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_my_portfolio_publication_opt_in(boolean) TO authenticated;

-- --------------------------------------------------------------------
-- 7. ADMIN RPC: public.set_portfolio_publication_suspension(p_user_id uuid, p_suspended boolean)
-- Mengizinkan admin aplikasi menangguhkan atau memulihkan moderasi portofolio pengguna.
-- Memeriksa hak app_is_admin() sebelum melakukan lookup ke tabel.
-- Memperbarui HANYA kolom users.portfolio_status (tidak pernah menyentuh tabel consents).
-- Tidak pernah memalsukan atau mengimplikasikan izin persetujuan pemilik.
-- --------------------------------------------------------------------
CREATE FUNCTION public.set_portfolio_publication_suspension(p_user_id uuid, p_suspended boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_admin uuid := auth.uid();
  v_old_status boolean;
  v_target_status boolean;
BEGIN
  -- 1. Evaluasi otorisasi admin aplikasi secara ketat sebelum query
  IF v_admin IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya admin yang boleh mengatur penangguhan portofolio'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Validasi parameter input
  IF p_user_id IS NULL OR p_suspended IS NULL THEN
    RAISE EXCEPTION 'Parameter tidak valid'
      USING ERRCODE = '22023';
  END IF;

  -- 3. Kunci baris target pengguna (FOR UPDATE)
  SELECT portfolio_status INTO v_old_status
  FROM public.users
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan'
      USING ERRCODE = 'P0002';
  END IF;

  -- 4. Status moderasi target: suspended = true berarti portfolio_status = false, suspended = false berarti portfolio_status = true
  v_target_status := NOT p_suspended;

  -- 5. Periksa no-op yang aman terhadap nilai NULL (NULL-safe changed check)
  IF v_old_status IS NOT DISTINCT FROM v_target_status THEN
    RETURN jsonb_build_object(
      'user_id', p_user_id,
      'suspended', p_suspended,
      'changed', false
    );
  END IF;

  -- 6. Perbarui HANYA kolom users.portfolio_status. DILARANG memanipulasi tabel persetujuan (consents).
  UPDATE public.users
  SET portfolio_status = v_target_status
  WHERE id = p_user_id;

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'suspended', p_suspended,
    'changed', true
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.set_portfolio_publication_suspension(uuid, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.set_portfolio_publication_suspension(uuid, boolean) TO authenticated;

-- --------------------------------------------------------------------
-- 8. POSTCHECK FAIL-CLOSED: Verifikasi Seluruh Invarian Keamanan Database
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_priv text;
  v_users_policies text[];
BEGIN
  -- 8.1 Verifikasi tabel baru public.portfolio_publication_consents dan RLS
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.portfolio_publication_consents')
      AND relkind = 'r' AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Tabel portfolio_publication_consents tidak terdaftar dengan RLS aktif.' USING ERRCODE = '55000';
  END IF;

  -- 8.2 Verifikasi tepat 6 kolom pada portfolio_publication_consents
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.portfolio_publication_consents')
      AND attnum > 0 AND NOT attisdropped
    HAVING count(*) = 6
      AND array_agg(attname::text ORDER BY attname::text) = ARRAY[
        'consent_version', 'consented_at', 'owner_opt_in',
        'updated_at', 'user_id', 'withdrawn_at'
      ]::text[]
      AND bool_and(COALESCE(
        attidentity = '' AND attgenerated = '' AND atttypmod = -1 AND (
          CASE attname
            WHEN 'user_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
            WHEN 'owner_opt_in' THEN atttypid = 'pg_catalog.bool'::regtype AND attnotnull
            WHEN 'consented_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'withdrawn_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'consent_version' THEN atttypid = 'pg_catalog.text'::regtype AND NOT attnotnull
            WHEN 'updated_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND attnotnull
            ELSE false END
        ), false))
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Kolom portfolio_publication_consents tidak sesuai spesifikasi.' USING ERRCODE = '55000';
  END IF;

  -- 8.3 Verifikasi tepat 3 constraint pada portfolio_publication_consents (1 PK, 1 FK, 1 CHECK)
  IF (
    SELECT count(*) = 3 AND bool_and(COALESCE(
      convalidated AND NOT condeferrable AND NOT condeferred AND (
        (conname = 'portfolio_publication_consents_pkey' AND contype = 'p'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['user_id']::text[])
        OR (conname = 'portfolio_publication_consents_user_id_fkey' AND contype = 'f'
          AND confrelid = to_regclass('public.users')
          AND confdeltype = 'c' AND confupdtype = 'a' AND confmatchtype = 's'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['user_id']::text[]
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)) = ARRAY['id']::text[])
        OR (conname = 'portfolio_publication_consents_state_check' AND contype = 'c')
      ), false))
    FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.portfolio_publication_consents')
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Constraint portfolio_publication_consents tidak sesuai (harus 1 PK, 1 validated FK CASCADE MATCH SIMPLE s, 1 CHECK).' USING ERRCODE = '55000';
  END IF;

  -- 8.4 Verifikasi tepat SATU SELECT policy pada portfolio_publication_consents
  IF (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      policyname = 'portfolio_publication_consents_select'
      AND cmd = 'SELECT'
      AND roles = ARRAY['authenticated']::name[]
      AND permissive = 'PERMISSIVE'
      AND with_check IS NULL
      AND qual LIKE '%auth.uid() IS NOT NULL%'
      AND qual LIKE '%user_id = auth.uid()%'
      AND qual LIKE '%app_is_admin()%',
      false
    ))
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'portfolio_publication_consents'
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy portfolio_publication_consents tidak sesuai spesifikasi.' USING ERRCODE = '55000';
  END IF;

  -- 8.5 Verifikasi pengetatan hak akses tabel portfolio_publication_consents
  IF has_table_privilege('anon', 'public.portfolio_publication_consents', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.portfolio_publication_consents', 'SELECT,INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.portfolio_publication_consents', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.portfolio_publication_consents', 'INSERT,UPDATE,REFERENCES')
    OR NOT has_table_privilege('authenticated', 'public.portfolio_publication_consents', 'SELECT') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses tabel portfolio_publication_consents bagi anon atau authenticated tidak aman.' USING ERRCODE = '55000';
  END IF;

  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('service_role', 'public.portfolio_publication_consents', v_priv) THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: service_role kehilangan hak % pada portfolio_publication_consents.', v_priv USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- 8.6 Verifikasi pencabutan hak berbahaya pada public.users
  IF has_table_privilege('anon', 'public.users', 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.users', 'REFERENCES')
    OR has_table_privilege('authenticated', 'public.users', 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.users', 'REFERENCES') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak TRUNCATE/TRIGGER/REFERENCES/MAINTAIN pada public.users masih terbuka bagi browser.' USING ERRCODE = '55000';
  END IF;

  -- Preservasi DML terotorisasi pada public.users
  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('authenticated', 'public.users', v_priv)
      OR NOT has_table_privilege('service_role', 'public.users', v_priv) THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: authenticated atau service_role kehilangan hak % pada public.users.', v_priv USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- 8.7 Verifikasi preservasi 6 kebijakan baseline public.users
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_users_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users';
  IF v_users_policies IS DISTINCT FROM ARRAY[
    'users_delete_admin',
    'users_insert_own_or_admin',
    'users_select_own',
    'users_select_staff',
    'users_update_admin',
    'users_update_own'
  ]::text[] THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Kebijakan baseline public.users berubah setelah migrasi.' USING ERRCODE = '55000';
  END IF;

  -- 8.8 Verifikasi pemicu (triggers) pada public.users: tepat DUA non-internal triggers
  IF (
    SELECT count(*) = 2 AND bool_and(COALESCE(
      tgtype = 23 AND tgenabled = 'O' AND NOT tgisinternal AND tgconstraint = 0
      AND tgqual IS NULL AND tgattr::text = '' AND tgnargs = 0 AND octet_length(tgargs) = 0
      AND (
        (tgname = 'guard_users_role_trg' AND tgfoid = to_regprocedure('public.guard_users_role()'))
        OR
        (tgname = 'guard_users_portfolio_moderation_trg' AND tgfoid = to_regprocedure('public.guard_users_portfolio_moderation()'))
      ), false))
    FROM pg_trigger
    WHERE tgrelid = to_regclass('public.users') AND NOT tgisinternal
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Triggers pada public.users tidak sesuai (harus tepat 2 triggers aktif tanpa syarat).' USING ERRCODE = '55000';
  END IF;

  -- 8.9 Verifikasi fungsi trigger guard_users_portfolio_moderation()
  IF (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND p.pronargs = 0 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND (r.rolsuper OR r.rolbypassrls),
      false))
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.guard_users_portfolio_moderation()')
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Konfigurasi fungsi guard_users_portfolio_moderation() tidak memenuhi syarat keamanan.' USING ERRCODE = '55000';
  END IF;

  IF has_function_privilege('anon', 'public.guard_users_portfolio_moderation()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.guard_users_portfolio_moderation()', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Izin EXECUTE guard_users_portfolio_moderation() masih terbuka untuk browser.' USING ERRCODE = '55000';
  END IF;

  -- 8.10 Verifikasi fungsi RPC set_my_portfolio_publication_opt_in
  IF (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      p.prosecdef AND p.prorettype = 'pg_catalog.jsonb'::regtype
      AND p.pronargs = 1 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND (r.rolsuper OR r.rolbypassrls),
      false))
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.set_my_portfolio_publication_opt_in(boolean)')
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Konfigurasi fungsi set_my_portfolio_publication_opt_in tidak memenuhi syarat keamanan.' USING ERRCODE = '55000';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.set_my_portfolio_publication_opt_in(boolean)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.set_my_portfolio_publication_opt_in(boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak eksekusi set_my_portfolio_publication_opt_in tidak sesuai (harus authenticated saja).' USING ERRCODE = '55000';
  END IF;

  -- 8.11 Verifikasi fungsi RPC set_portfolio_publication_suspension
  IF (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      p.prosecdef AND p.prorettype = 'pg_catalog.jsonb'::regtype
      AND p.pronargs = 2 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND (r.rolsuper OR r.rolbypassrls),
      false))
    FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.set_portfolio_publication_suspension(uuid,boolean)')
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Konfigurasi fungsi set_portfolio_publication_suspension tidak memenuhi syarat keamanan.' USING ERRCODE = '55000';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.set_portfolio_publication_suspension(uuid,boolean)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.set_portfolio_publication_suspension(uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak eksekusi set_portfolio_publication_suspension tidak sesuai (harus authenticated saja).' USING ERRCODE = '55000';
  END IF;

  -- 8.12 Verifikasi kepemilikan objek otoritas: browser roles TIDAK boleh memiliki atau mewarisi tabel atau fungsi otoritas
  IF EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.users'),
      to_regclass('public.portfolio_publication_consents')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) OR EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_proc p ON p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()'),
      to_regprocedure('public.guard_users_portfolio_moderation()'),
      to_regprocedure('public.set_my_portfolio_publication_opt_in(boolean)'),
      to_regprocedure('public.set_portfolio_publication_suspension(uuid,boolean)')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, p.proowner, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Role browser memiliki/mewarisi role owner tabel atau fungsi otoritas.' USING ERRCODE = '55000';
  END IF;

  -- 8.13 Verifikasi role service_role mempertahankan bypass RLS
  IF (SELECT count(*) = 1 AND bool_and(rolsuper OR rolbypassrls) FROM pg_roles WHERE rolname = 'service_role') IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Role service_role kehilangan otoritas bypass RLS.' USING ERRCODE = '55000';
  END IF;
END $$;

COMMIT;
