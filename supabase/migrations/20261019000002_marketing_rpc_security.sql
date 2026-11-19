-- ====================================================================
-- MIGRATION: 20261019000002_marketing_rpc_security.sql
-- FASE 1 (LANJUTAN): PENGETATAN KEAMANAN FUNGSI RPC DATABASE
--
-- TARGET: public.sync_curriculum_lms_and_marketing(uuid, text)
--
-- STATUS: DRAF MIGRASI - BELUM DITERAPKAN KE DATABASE AKTIF (NOT APPLIED)
-- CATATAN: Wajib direview dan diuji di lingkungan staging sebelum production.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 0. PREKONDISI: Pastikan fungsi pembantu public.app_is_admin() tersedia
-- --------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.app_is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Prasyarat tidak terpenuhi: public.app_is_admin() belum terdaftar di database.'
      USING ERRCODE = '42883'; -- undefined_function
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 1. PEMBARUAN DEFINISI FUNGSI: sync_curriculum_lms_and_marketing
--
-- Perubahan Keamanan Terkendali:
-- 1. Menambahkan SET search_path = '' untuk mitigasi search_path injection.
-- 2. Memastikan seluruh referensi tabel & fungsi sepenuhnya schema-qualified (public.*).
-- 3. Menambahkan pengecekan auth.uid() dan public.app_is_admin() pada awal BEGIN
--    dengan exception SQLSTATE '42501' (insufficient_privilege).
-- 4. Menambahkan validasi parameter p_direction pada allowlist ('pull_from_lms', 'push_to_lms')
--    dengan exception SQLSTATE '22023' (invalid_parameter_value).
-- 5. Mempertahankan 100% logika bisnis sinkronisasi sesi kurikulum dari snapshot CSV produksi.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_curriculum_lms_and_marketing(
  p_marketing_program_id uuid,
  p_direction text DEFAULT 'pull_from_lms'::text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_lms_id uuid;
  v_count integer := 0;
  r_sess RECORD;
  r_curr RECORD;
BEGIN
  -- 1. Penegakan Otorisasi Admin (Fail-Closed)
  -- Memastikan pemanggil memiliki sesi terautentikasi dan terverifikasi berstatus admin di public.users
  IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya admin yang diizinkan menjalankan sinkronisasi kurikulum'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Validasi Parameter Arah Sinkronisasi
  -- Menolak nilai null atau nilai di luar allowlist yang didukung sistem
  IF p_direction IS NULL OR p_direction NOT IN ('pull_from_lms', 'push_to_lms') THEN
    RAISE EXCEPTION 'Parameter p_direction tidak valid. Nilai yang diizinkan: pull_from_lms, push_to_lms'
      USING ERRCODE = '22023';
  END IF;

  -- 3. Ambil data LMS Program ID yang terhubung
  SELECT lms_program_id INTO v_lms_id
  FROM public.marketing_programs
  WHERE id = p_marketing_program_id;

  IF v_lms_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Program marketing belum dipetakan ke program LMS (lms_program_id kosong)');
  END IF;

  IF p_direction = 'pull_from_lms' THEN
    FOR r_sess IN
      SELECT id, title, description, order_number, video_url, preview_video_url, duration
      FROM public.program_sessions
      WHERE program_id = v_lms_id
      ORDER BY order_number ASC
    LOOP
      IF EXISTS (SELECT 1 FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number)) THEN
        UPDATE public.marketing_program_curriculum
        SET
          program_session_id = r_sess.id,
          title = r_sess.title,
          description = COALESCE(r_sess.description, description),
          duration = COALESCE(r_sess.duration, duration),
          video_url = COALESCE(r_sess.video_url, video_url),
          preview_video_url = COALESCE(r_sess.preview_video_url, preview_video_url),
          sort_order = r_sess.order_number,
          updated_at = now()
        WHERE program_id = p_marketing_program_id
          AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number);
      ELSE
        INSERT INTO public.marketing_program_curriculum (
          program_id,
          program_session_id,
          title,
          description,
          duration,
          video_url,
          preview_video_url,
          sort_order,
          access_tiers
        ) VALUES (
          p_marketing_program_id,
          r_sess.id,
          r_sess.title,
          r_sess.description,
          COALESCE(r_sess.duration, '15:00'),
          r_sess.video_url,
          r_sess.preview_video_url,
          r_sess.order_number,
          ARRAY['junior', 'expert', 'bootcamp']::text[]
        );
      END IF;
      v_count := v_count + 1;
    END LOOP;
  ELSIF p_direction = 'push_to_lms' THEN
    FOR r_curr IN
      SELECT id, title, description, sort_order, video_url, preview_video_url, duration, program_session_id
      FROM public.marketing_program_curriculum
      WHERE program_id = p_marketing_program_id
      ORDER BY sort_order ASC
    LOOP
      IF r_curr.program_session_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.program_sessions WHERE id = r_curr.program_session_id) THEN
        UPDATE public.program_sessions
        SET
          title = r_curr.title,
          description = COALESCE(r_curr.description, description),
          duration = COALESCE(r_curr.duration, duration),
          video_url = COALESCE(r_curr.video_url, video_url),
          preview_video_url = COALESCE(r_curr.preview_video_url, preview_video_url),
          order_number = r_curr.sort_order
        WHERE id = r_curr.program_session_id;
      ELSIF EXISTS (SELECT 1 FROM public.program_sessions WHERE program_id = v_lms_id AND order_number = r_curr.sort_order) THEN
        UPDATE public.program_sessions
        SET
          title = r_curr.title,
          description = COALESCE(r_curr.description, description),
          duration = COALESCE(r_curr.duration, duration),
          video_url = COALESCE(r_curr.video_url, video_url),
          preview_video_url = COALESCE(r_curr.preview_video_url, preview_video_url)
        WHERE program_id = v_lms_id AND order_number = r_curr.sort_order;

        UPDATE public.marketing_program_curriculum
        SET program_session_id = (SELECT id FROM public.program_sessions WHERE program_id = v_lms_id AND order_number = r_curr.sort_order LIMIT 1)
        WHERE id = r_curr.id;
      ELSE
        INSERT INTO public.program_sessions (
          program_id,
          order_number,
          title,
          description,
          format,
          video_url,
          preview_video_url,
          duration
        ) VALUES (
          v_lms_id,
          r_curr.sort_order,
          r_curr.title,
          r_curr.description,
          'online',
          r_curr.video_url,
          r_curr.preview_video_url,
          r_curr.duration
        ) RETURNING id INTO r_sess.id;

        UPDATE public.marketing_program_curriculum
        SET program_session_id = r_sess.id
        WHERE id = r_curr.id;
      END IF;
      v_count := v_count + 1;
    END LOOP;
  END IF;

  -- 6. Sinkronkan total sessions_count pada header marketing_programs
  UPDATE public.marketing_programs
  SET
    sessions_count = (SELECT COUNT(*) FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id),
    updated_at = now()
  WHERE id = p_marketing_program_id;

  RETURN jsonb_build_object('success', true, 'direction', p_direction, 'synced_count', v_count);
END;
$function$;

-- --------------------------------------------------------------------
-- 2. PENGETATAN HAK AKSES EKSEKUSI (ACL / PRIVILEGES)
--
-- Masalah Asal di Produksi:
-- Snapshot CSV menunjukkan ACL: ['=X/postgres', 'postgres=X/postgres', 'anon=X/postgres', 'authenticated=X/postgres', 'service_role=X/postgres']
-- Fungsi dapat dipanggil oleh publik (anon) melalui PostgREST / RPC.
--
-- Tindakan Pengetatan:
-- 1. Cabut seluruh hak eksekusi dari PUBLIC dan anon.
-- 2. Berikan hak eksekusi hanya ke authenticated dan service_role.
-- CATATAN: Guard internal di baris awal fungsi tetap memverifikasi auth.uid()
-- dan public.app_is_admin(), sehingga panggilan dari role selain admin sejati
-- akan langsung gagal dengan exception 42501.
-- --------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.sync_curriculum_lms_and_marketing(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.sync_curriculum_lms_and_marketing(uuid, text) TO authenticated, service_role;

COMMIT;
