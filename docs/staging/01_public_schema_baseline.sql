-- ====================================================================
-- STAGING BASELINE IMPORT: 01_public_schema_baseline.sql
-- TARGET: Fresh Supabase Project 'e17course-staging' ONLY
--
-- PERINGATAN KEAMANAN & INTEGRITAS:
-- 1. Skrip ini HANYA untuk proyek staging baru yang KOSONG ('e17course-staging').
-- 2. DILARANG MENJALANKAN DI DATABASE YANG SUDAH BERISI ATAU DATABASE PRODUKSI!
-- 3. Guard kekosongan skema di bawah TIDAK memverifikasi identitas proyek;
--    pengguna WAJIB memastikan telah memilih project target yang benar di dashboard.
-- 4. Skrip ini mereproduksi skema produksi apa adanya (baseline murni), termasuk
--    kerentanan yang teridentifikasi (RPC publik, view CRM invoker=false, dsb.)
--    untuk tujuan reproduksi dan verifikasi pengujian di lingkungan terisolasi.
-- 5. TIDAK ADA data pengguna, transaksi, atau kredensial rahasia yang diimpor.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 0. SETELAN LOKAL TRANSAKSI (Mencegah kebocoran setelan ke koneksi pool)
-- --------------------------------------------------------------------
SET LOCAL statement_timeout = 0;
SET LOCAL lock_timeout = 0;
SET LOCAL idle_in_transaction_session_timeout = 0;
SET LOCAL transaction_timeout = 0;
SET LOCAL client_encoding = 'UTF8';
SET LOCAL standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', true);
SET LOCAL check_function_bodies = false;
SET LOCAL xmloption = content;
SET LOCAL client_min_messages = warning;
SET LOCAL row_security = off;

-- --------------------------------------------------------------------
-- 1. PRECHECK FAIL-CLOSED: Pastikan skema public benar-benar KOSONG
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_rel_count int;
  v_type_count int;
  v_func_count int;
BEGIN
  -- 1.1 Pastikan tidak ada tabel, view, sequence, atau foreign table buatan di public
  -- (Mengecualikan relasi yang dimiliki/dibuat oleh ekstensi PostgreSQL melalui pg_depend)
  SELECT count(*) INTO v_rel_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_depend d ON d.classid = 'pg_class'::regclass
    AND d.objid = c.oid AND d.deptype = 'e'
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'v', 'm', 'S', 'f', 'p')
    AND d.objid IS NULL;

  IF v_rel_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Skema public sudah memuat % relasi/tabel/view. Migrasi baseline ini HANYA boleh dijalankan pada proyek staging baru yang kosong (fresh e17course-staging)! DILARANG MENJALANKAN DI DATABASE YANG SUDAH BERISI ATAU PRODUCTION!', v_rel_count
      USING ERRCODE = '55000'; -- object_not_in_prerequisite_state
  END IF;

  -- 1.2 Pastikan tipe enum aplikasi belum ada
  SELECT count(*) INTO v_type_count
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public'
    AND t.typname IN (
      'attendance_source', 'certificate_status', 'chat_room_type',
      'enrollment_status', 'material_type', 'question_type',
      'session_format', 'user_role', 'weight_request_status'
    );

  IF v_type_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % tipe enum custom pada skema public. Database target tidak dalam kondisi bersih.', v_type_count
      USING ERRCODE = '55000';
  END IF;

  -- 1.3 Pastikan seluruh fungsi aplikasi (14 fungsi) belum ada di skema public
  SELECT count(*) INTO v_func_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'app_is_admin',
      'app_is_lms_member',
      'app_my_role',
      'confirm_checkout_order',
      'ensure_marketing_profile',
      'generate_certificate_number',
      'get_user_role',
      'guard_users_role',
      'handle_marketing_signup',
      'handle_new_user',
      'sync_curriculum_lms_and_marketing',
      'sync_program_session_to_marketing',
      'update_marketing_leads_updated_at',
      'update_updated_at_column'
    );

  IF v_func_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan % fungsi aplikasi pada skema public. Database target tidak bersih.', v_func_count
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 2. EKSTENSI: Pastikan uuid-ossp tersedia di skema extensions
-- --------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

DO $$
BEGIN
  IF to_regprocedure('extensions.uuid_generate_v4()') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ekstensi uuid-ossp tidak menyediakan extensions.uuid_generate_v4().'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 3. DDL DEFINISI SKEMA PUBLIK DARI BASELINE PRODUKSI
-- --------------------------------------------------------------------
CREATE TYPE public.attendance_source AS ENUM (
    'qr',
    'manual',
    'qr_scan',
    'manual_override',
    'roll_call_online'
);


--
-- Name: certificate_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.certificate_status AS ENUM (
    'valid',
    'revoked'
);


--
-- Name: chat_room_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.chat_room_type AS ENUM (
    'direct',
    'group'
);


--
-- Name: enrollment_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.enrollment_status AS ENUM (
    'aktif',
    'lulus',
    'tidak lulus',
    'mengundurkan diri',
    'tidak_lulus',
    'mengundurkan_diri',
    'nonaktif'
);


--
-- Name: material_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.material_type AS ENUM (
    'video',
    'pdf',
    'link',
    'slide',
    'image',
    'video_embed',
    'zip',
    'youtube'
);


--
-- Name: question_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.question_type AS ENUM (
    'multiple_choice',
    'true_false',
    'short_answer'
);


--
-- Name: session_format; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.session_format AS ENUM (
    'online',
    'offline'
);


--
-- Name: user_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.user_role AS ENUM (
    'admin',
    'mentor',
    'siswa'
);


--
-- Name: weight_request_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.weight_request_status AS ENUM (
    'pending',
    'approved',
    'rejected'
);


--
-- Name: app_is_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.app_is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)
$$;


--
-- Name: app_is_lms_member(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.app_is_lms_member() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select app_my_role() in ('admin','mentor','siswa')
$$;


--
-- Name: app_my_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.app_my_role() RETURNS public.user_role
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select u.role from public.users u where u.id = auth.uid()
$$;


--
-- Name: confirm_checkout_order(uuid, uuid, text, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid DEFAULT NULL::uuid, p_admin_notes text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_order public.checkout_orders;
  v_lms uuid;
  v_enroll uuid := NULL;
  v_old_tier text;
  v_old_rank int;
  v_new_rank int;
  v_video_tier text;
BEGIN
  -- 1. Validasi akses admin
  IF NOT public.app_is_admin() THEN 
    RAISE EXCEPTION 'Akses ditolak: hanya admin'; 
  END IF;

  -- 2. Ambil data order dan kunci baris untuk transaksi aman (FOR UPDATE)
  SELECT * INTO v_order 
  FROM public.checkout_orders 
  WHERE id = p_order_id 
  FOR UPDATE;

  IF NOT FOUND THEN 
    RAISE EXCEPTION 'Pesanan tidak ditemukan'; 
  END IF;
  IF v_order.status <> 'pending' THEN 
    RAISE EXCEPTION 'Pesanan sudah diproses'; 
  END IF;
  IF v_order.user_id IS NULL THEN 
    RAISE EXCEPTION 'Pesanan tidak memiliki user'; 
  END IF;
  IF v_order.payment_proof_url IS NULL THEN 
    RAISE EXCEPTION 'Bukti bayar belum diunggah'; 
  END IF;

  -- 3. Validasi tier_type pesanan
  IF v_order.tier_type IS NULL OR v_order.tier_type NOT IN ('junior', 'expert', 'complete', 'bootcamp') THEN
    RAISE EXCEPTION 'Tipe tier tidak valid'; 
  END IF;

  -- 4. Penanganan Alur Mentoring / Bootcamp vs Junior (Self Paced)
  IF v_order.tier_type IN ('expert', 'complete', 'bootcamp') THEN
    -- Wajib menyertakan batch_id untuk paket live mentoring
    IF p_batch_id IS NULL THEN
      RAISE EXCEPTION 'Batch kelas harus dipilih untuk paket %', v_order.tier_type;
    END IF;

    -- Validasi pemetaan program marketing ke LMS
    SELECT lms_program_id INTO v_lms 
    FROM public.marketing_programs
    WHERE id::text = v_order.program_id;

    IF v_lms IS NULL THEN 
      RAISE EXCEPTION 'Paket belum dipetakan ke program LMS'; 
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.batches WHERE id = p_batch_id AND program_id = v_lms) THEN
      RAISE EXCEPTION 'Batch tidak sesuai dengan program yang dibeli';
    END IF;

    -- Update role user menjadi 'siswa' jika sebelumnya belum memiliki role
    UPDATE public.users 
    SET role = 'siswa'
    WHERE id = v_order.user_id AND role IS NULL;

    -- Cek apakah user sudah terdaftar di batch ini sebelumnya
    SELECT id, tier INTO v_enroll, v_old_tier 
    FROM public.enrollments
    WHERE user_id = v_order.user_id AND batch_id = p_batch_id;

    IF v_enroll IS NULL THEN
      -- Belum terdaftar: Buat enrollment baru
      INSERT INTO public.enrollments (
        user_id, batch_id, status, enrollment_source, checkout_order_id, tier
      ) VALUES (
        v_order.user_id, p_batch_id, 'aktif', 'marketing', p_order_id, v_order.tier_type
      )
      RETURNING id INTO v_enroll;
    ELSE
      -- Sudah terdaftar: Cek upgrade tier berdasarkan rank
      v_new_rank := CASE v_order.tier_type
                      WHEN 'expert' THEN 2
                      WHEN 'complete' THEN 3
                      WHEN 'bootcamp' THEN 4
                      ELSE 1
                    END;
      v_old_rank := CASE v_old_tier
                      WHEN 'expert' THEN 2
                      WHEN 'complete' THEN 3
                      WHEN 'bootcamp' THEN 4
                      ELSE 1
                    END;

      IF v_new_rank > v_old_rank THEN
        UPDATE public.enrollments
        SET tier = v_order.tier_type
        WHERE id = v_enroll;

        INSERT INTO public.audit_logs (
          user_id, action_type, entity_type, entity_id, old_values, new_values
        ) VALUES (
          auth.uid(),
          'tier_upgrade',
          'enrollment',
          v_enroll,
          jsonb_build_object('tier', v_old_tier),
          jsonb_build_object('tier', v_order.tier_type, 'order_id', p_order_id)
        );
      END IF;
    END IF;

    v_video_tier := 'expert';
  ELSE
    -- Paket Junior (Self Paced): Murni akses video, TIDAK membutuhkan batch atau enrollment LMS
    v_enroll := NULL;
    v_video_tier := 'junior';
  END IF;

  -- 5. Berikan Hak Akses Video di public.video_access (Berlaku untuk SEMUA paket)
  INSERT INTO public.video_access (
    user_id,
    program_id,
    tier,
    order_id,
    granted_by,
    granted_at,
    is_active,
    notes,
    expires_at
  ) VALUES (
    v_order.user_id,
    v_order.program_id,
    v_video_tier,
    p_order_id,
    auth.uid(),
    now(),
    true,
    'Akses otomatis saat konfirmasi pesanan (' || v_order.tier_type || ')',
    p_expires_at
  )
  ON CONFLICT (user_id, program_id) DO UPDATE SET
    tier = CASE 
      WHEN EXCLUDED.tier = 'expert' THEN 'expert' 
      ELSE public.video_access.tier 
    END,
    order_id = EXCLUDED.order_id,
    granted_by = EXCLUDED.granted_by,
    granted_at = now(),
    is_active = true,
    expires_at = COALESCE(EXCLUDED.expires_at, public.video_access.expires_at),
    notes = EXCLUDED.notes;

  -- 6. Update status order menjadi confirmed dan tandai access_granted = true
  UPDATE public.checkout_orders
  SET status = 'confirmed',
      confirmed_by = auth.uid(),
      confirmed_at = now(),
      admin_notes = p_admin_notes,
      access_granted = true,
      access_granted_at = now(),
      updated_at = now()
  WHERE id = p_order_id;

  -- 7. Update status marketing lead jika ada
  IF v_order.lead_id IS NOT NULL THEN
    UPDATE public.marketing_leads
    SET status = 'converted',
        converted_user_id = v_order.user_id,
        converted_at = now(),
        updated_at = now()
    WHERE id = v_order.lead_id;
  END IF;

  -- 8. Kirim notifikasi in-app sesuai tier pesanan
  IF v_order.tier_type = 'junior' THEN
    INSERT INTO public.in_app_notifications (user_id, title, message, action_url)
    VALUES (
      v_order.user_id,
      'Pembayaran Dikonfirmasi!',
      'Akses materi video pembelajaran Anda sudah aktif. Selamat belajar!',
      '/pembeli/kelas-saya'
    );
  ELSE
    INSERT INTO public.in_app_notifications (user_id, title, message, action_url)
    VALUES (
      v_order.user_id,
      'Pembayaran Dikonfirmasi & Batch Aktif',
      'Akun LMS Anda sudah aktif. Silakan masuk ke portal kelas untuk melihat jadwal sesi mentoring.',
      '/siswa'
    );
  END IF;

  -- 9. Catat ke audit_logs
  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, new_values)
  VALUES (
    auth.uid(),
    'confirm',
    'checkout_order',
    p_order_id,
    jsonb_build_object(
      'batch_id', p_batch_id,
      'enrollment_id', v_enroll,
      'tier', v_order.tier_type,
      'video_tier', v_video_tier,
      'expires_at', p_expires_at
    )
  );

  RETURN v_enroll;
END $$;


--
-- Name: ensure_marketing_profile(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ensure_marketing_profile() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT email,
         COALESCE(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', split_part(email, '@', 1)),
         COALESCE(raw_user_meta_data->>'avatar_url', raw_user_meta_data->>'picture')
  INTO v_email, v_name, v_avatar
  FROM auth.users
  WHERE id = v_uid;

  -- Buat profil di public.users jika belum ada (role dibiarkan NULL untuk calon pembeli)
  INSERT INTO public.users (id, email, full_name, avatar_url, role)
  VALUES (v_uid, v_email, v_name, v_avatar, NULL)
  ON CONFLICT (id) DO NOTHING;

  SELECT role::text INTO v_role FROM public.users WHERE id = v_uid;

  -- Lead hanya dicatat untuk calon pembeli (role NULL)
  IF v_role IS NULL THEN
    INSERT INTO public.marketing_leads (full_name, email, source, status, last_activity)
    VALUES (v_name, v_email, 'web_register', 'new', now())
    ON CONFLICT (email) DO UPDATE SET last_activity = now();
  END IF;

  RETURN COALESCE(v_role, 'guest');
END $$;


--
-- Name: generate_certificate_number(character varying, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.generate_certificate_number(p_program_code character varying, p_batch_number integer) RETURNS character varying
    LANGUAGE plpgsql
    AS $$
DECLARE
  v_month_roman varchar;
  v_year varchar;
  v_sequence int;
  v_result varchar;
  v_months varchar[] := ARRAY['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
BEGIN
  v_month_roman := v_months[EXTRACT(MONTH FROM NOW())::int];
  v_year := EXTRACT(YEAR FROM NOW())::varchar;

  SELECT COALESCE(MAX(
    CAST(SPLIT_PART(certificate_number, '/', 6) AS INT)
  ), 0) + 1 INTO v_sequence
  FROM public.certificates;

  v_result := 'E17/' || p_program_code || '/BATCH-' ||
    LPAD(p_batch_number::varchar, 2, '0') || '/' ||
    v_month_roman || '/' || v_year || '/' ||
    LPAD(v_sequence::varchar, 4, '0');

  RETURN v_result;
END;
$$;


--
-- Name: get_user_role(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.get_user_role(user_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  u_role text;
BEGIN
  SELECT role::text INTO u_role FROM public.users WHERE id = user_id;
  RETURN u_role;
END;
$$;


--
-- Name: guard_users_role(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.guard_users_role() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  caller_is_admin boolean;
begin
  -- SQL Editor / service_role: auth.uid() null -> diizinkan
  if auth.uid() is null then
    return new;
  end if;

  select exists (
    select 1 from public.users where id = auth.uid() and role = 'admin'
  ) into caller_is_admin;

  if caller_is_admin then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'siswa';
  elsif tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      raise exception 'Perubahan role hanya boleh dilakukan admin';
    end if;
  end if;
  return new;
end;
$$;


--
-- Name: handle_marketing_signup(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_marketing_signup() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.raw_user_meta_data->>'signup_source' = 'marketing' then
    insert into users (id, email, full_name, role)
    values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name',''), null)
    on conflict (id) do nothing;

    insert into marketing_leads (full_name, email, source, status)
    values (coalesce(new.raw_user_meta_data->>'full_name',''), new.email, 'register', 'new')
    on conflict (email) do update set last_activity = now();
  end if;
  return new;
end $$;


--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
BEGIN
  INSERT INTO public.users (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE((NEW.raw_user_meta_data->>'role')::public.user_role, 'siswa'::public.user_role)
  );
  RETURN NEW;
END;
$$;


--
-- Name: sync_curriculum_lms_and_marketing(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text DEFAULT 'pull_from_lms'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  v_lms_id uuid;
  v_count integer := 0;
  r_sess RECORD;
  r_curr RECORD;
BEGIN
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

  UPDATE public.marketing_programs
  SET
    sessions_count = (SELECT COUNT(*) FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id),
    updated_at = now()
  WHERE id = p_marketing_program_id;

  RETURN jsonb_build_object('success', true, 'direction', p_direction, 'synced_count', v_count);
END;
$$;


--
-- Name: sync_program_session_to_marketing(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_program_session_to_marketing() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
BEGIN
  UPDATE public.marketing_program_curriculum
  SET
    title = NEW.title,
    description = COALESCE(NEW.description, description),
    duration = COALESCE(NEW.duration, duration),
    video_url = COALESCE(NEW.video_url, video_url),
    preview_video_url = COALESCE(NEW.preview_video_url, preview_video_url),
    sort_order = NEW.order_number,
    updated_at = now()
  WHERE program_session_id = NEW.id;

  RETURN NEW;
END;
$$;


--
-- Name: update_marketing_leads_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_marketing_leads_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


--
-- Name: update_updated_at_column(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


SET LOCAL default_tablespace = '';

SET LOCAL default_table_access_method = heap;

--
-- Name: _bak_users_policies_20260930; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public._bak_users_policies_20260930 (
    dibackup_pada timestamp with time zone,
    schemaname name,
    tablename name,
    policyname name,
    permissive text,
    roles name[],
    cmd text,
    qual text COLLATE pg_catalog."C",
    with_check text COLLATE pg_catalog."C"
);


--
-- Name: attendance_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_tokens (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    session_id uuid,
    token character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_by uuid
);


--
-- Name: attendances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendances (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    session_id uuid,
    user_id uuid,
    source public.attendance_source NOT NULL,
    recorded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    action_type character varying NOT NULL,
    entity_type character varying NOT NULL,
    entity_id uuid NOT NULL,
    old_values jsonb,
    new_values jsonb,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: batch_mentors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_mentors (
    batch_id uuid NOT NULL,
    mentor_id uuid NOT NULL
);


--
-- Name: batch_weight_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_weight_requests (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    batch_id uuid NOT NULL,
    requested_by uuid NOT NULL,
    proposed_quiz_weight numeric NOT NULL,
    proposed_task_weight numeric NOT NULL,
    status public.weight_request_status DEFAULT 'pending'::public.weight_request_status,
    reason text,
    resolved_by uuid,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batches (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    program_id uuid,
    name character varying NOT NULL,
    start_date date,
    end_date date,
    timezone character varying DEFAULT 'WIB'::character varying,
    quiz_weight numeric DEFAULT 50.00,
    task_weight numeric DEFAULT 50.00,
    created_at timestamp with time zone DEFAULT now(),
    status character varying DEFAULT 'akan_datang'::character varying NOT NULL,
    certificate_template_url text
);


--
-- Name: broadcasts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.broadcasts (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    subject text NOT NULL,
    message text NOT NULL,
    target text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    created_by uuid
);


--
-- Name: bulk_import_jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bulk_import_jobs (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    batch_id uuid,
    created_by uuid,
    status character varying NOT NULL,
    log_details jsonb,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: certificates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.certificates (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    enrollment_id uuid,
    certificate_number character varying NOT NULL,
    verification_code character varying NOT NULL,
    pdf_url text NOT NULL,
    issued_at timestamp with time zone DEFAULT now(),
    status character varying DEFAULT 'valid'::character varying NOT NULL,
    revoked_reason text,
    revoked_by uuid,
    revoked_at timestamp with time zone,
    manual_image_url text
);


--
-- Name: chat_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_participants (
    room_id uuid NOT NULL,
    user_id uuid NOT NULL,
    joined_at timestamp with time zone DEFAULT now(),
    last_read_at timestamp with time zone DEFAULT now()
);


--
-- Name: chat_rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type public.chat_room_type NOT NULL,
    name text,
    batch_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: checkout_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.checkout_orders (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    program_id text NOT NULL,
    program_name text NOT NULL,
    tier_type text NOT NULL,
    tier_label text NOT NULL,
    amount numeric NOT NULL,
    payment_method text DEFAULT 'transfer'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    notes text,
    admin_notes text,
    confirmed_by uuid,
    confirmed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    lead_id uuid,
    payment_proof_url text,
    rejected_reason text,
    access_granted boolean DEFAULT false,
    access_granted_at timestamp with time zone
);


--
-- Name: enrollments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enrollments (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    batch_id uuid,
    status public.enrollment_status DEFAULT 'aktif'::public.enrollment_status,
    status_reason text,
    final_grade numeric,
    attendance_percentage numeric,
    created_at timestamp with time zone DEFAULT now(),
    enrollment_source text DEFAULT 'manual_admin'::text NOT NULL,
    checkout_order_id uuid,
    CONSTRAINT enrollments_enrollment_source_check CHECK ((enrollment_source = ANY (ARRAY['manual_admin'::text, 'web_checkout'::text, 'bulk_import'::text, 'marketing'::text])))
);


--
-- Name: global_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.global_settings (
    id integer NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()),
    CONSTRAINT global_settings_id_check CHECK ((id = 1))
);


--
-- Name: helpdesk_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.helpdesk_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ticket_id uuid NOT NULL,
    sender_id uuid,
    message text NOT NULL,
    is_admin boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);


--
-- Name: helpdesk_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.helpdesk_tickets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    subject text NOT NULL,
    user_id uuid NOT NULL,
    status text DEFAULT 'Open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT helpdesk_tickets_status_check CHECK ((status = ANY (ARRAY['Open'::text, 'In Progress'::text, 'Resolved'::text])))
);


--
-- Name: in_app_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.in_app_notifications (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    title character varying NOT NULL,
    message text NOT NULL,
    action_url text,
    is_read boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: manual_grades; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.manual_grades (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    enrollment_id uuid,
    task_submission_id uuid,
    component_name character varying NOT NULL,
    score numeric NOT NULL,
    weight_percentage numeric DEFAULT 100.00,
    graded_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: marketing_content; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.marketing_content (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    section_key text NOT NULL,
    label text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now(),
    updated_by uuid
);


--
-- Name: marketing_leads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.marketing_leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    phone text,
    program_interest text,
    source text DEFAULT 'web_register'::text NOT NULL,
    status text DEFAULT 'new'::text NOT NULL,
    notes text,
    converted_user_id uuid,
    converted_at timestamp with time zone,
    last_activity timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT marketing_leads_source_check CHECK ((source = ANY (ARRAY['web_register'::text, 'web_checkout_guest'::text, 'whatsapp_form'::text, 'imported'::text]))),
    CONSTRAINT marketing_leads_status_check CHECK ((status = ANY (ARRAY['new'::text, 'contacted'::text, 'interested'::text, 'converted'::text, 'lost'::text])))
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid NOT NULL,
    email character varying NOT NULL,
    full_name character varying NOT NULL,
    role public.user_role DEFAULT 'siswa'::public.user_role,
    avatar_url text,
    created_at timestamp with time zone DEFAULT now(),
    username text,
    tagline text,
    bio text,
    portfolio_status boolean DEFAULT true,
    phone text,
    domicile text,
    birth_date date,
    institution text
);


--
-- Name: marketing_leads_crm; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.marketing_leads_crm AS
 SELECT ml.id,
    ml.full_name,
    ml.email,
    ml.phone,
    ml.program_interest,
    ml.source,
    ml.status,
    ml.notes,
    ml.converted_user_id,
    ml.converted_at,
    ml.last_activity,
    ml.created_at,
    ml.updated_at,
    ord.latest_order_id,
    ord.latest_order_tier,
    ord.latest_order_amount,
    ord.latest_order_status,
    ord.order_created_at,
    u.full_name AS converted_user_name
   FROM ((public.marketing_leads ml
     LEFT JOIN public.users u ON ((u.id = ml.converted_user_id)))
     LEFT JOIN LATERAL ( SELECT co.id AS latest_order_id,
            co.tier_type AS latest_order_tier,
            co.amount AS latest_order_amount,
            co.status AS latest_order_status,
            co.created_at AS order_created_at
           FROM public.checkout_orders co
          WHERE ((co.lead_id = ml.id) OR ((ml.converted_user_id IS NOT NULL) AND (co.user_id = ml.converted_user_id)))
          ORDER BY co.created_at DESC
         LIMIT 1) ord ON (true));


--
-- Name: marketing_page_views; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.marketing_page_views (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    path text NOT NULL,
    user_id uuid,
    session_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: marketing_program_curriculum; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.marketing_program_curriculum (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    program_id uuid NOT NULL,
    title text NOT NULL,
    description text,
    duration text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    video_url text,
    preview_video_url text,
    access_tiers text[] DEFAULT '{junior,expert,bootcamp}'::text[],
    program_session_id uuid
);


--
-- Name: marketing_program_tiers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.marketing_program_tiers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    program_id uuid NOT NULL,
    tier_type text NOT NULL,
    label text NOT NULL,
    price integer DEFAULT 0 NOT NULL,
    original_price integer DEFAULT 0 NOT NULL,
    is_popular boolean DEFAULT false NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    features text[] DEFAULT '{}'::text[] NOT NULL,
    excludes text[] DEFAULT '{}'::text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT marketing_program_tiers_tier_type_check CHECK ((tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text])))
);


--
-- Name: marketing_programs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.marketing_programs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    short_name text NOT NULL,
    description text,
    sessions_count integer DEFAULT 0 NOT NULL,
    modules_count integer DEFAULT 0 NOT NULL,
    rating numeric(3,1) DEFAULT 5.0 NOT NULL,
    students_count integer DEFAULT 0 NOT NULL,
    thumbnail_text text,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    is_flagship boolean DEFAULT false NOT NULL,
    lms_program_id uuid
);


--
-- Name: material_progress; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.material_progress (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    material_id uuid,
    is_completed boolean DEFAULT true,
    completed_at timestamp with time zone DEFAULT now()
);


--
-- Name: materials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.materials (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    session_id uuid,
    title character varying NOT NULL,
    type public.material_type NOT NULL,
    content_url text NOT NULL,
    order_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid,
    sender_id uuid,
    content text NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE ONLY public.messages REPLICA IDENTITY FULL;


--
-- Name: payment_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    method_type text NOT NULL,
    provider_name text NOT NULL,
    account_number text NOT NULL,
    account_holder text NOT NULL,
    instructions text,
    is_active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    created_by uuid,
    CONSTRAINT payment_accounts_method_type_check CHECK ((method_type = ANY (ARRAY['bank_transfer'::text, 'ewallet'::text])))
);


--
-- Name: portfolio_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolio_projects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    description text,
    image_url text,
    project_url text,
    status text DEFAULT 'draft'::text,
    batch_id uuid,
    feedback text,
    validated_by uuid,
    validated_at timestamp with time zone,
    is_showcase boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: portfolios; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.portfolios (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid,
    portfolio_slug character varying NOT NULL,
    is_public boolean DEFAULT true,
    display_preferences jsonb DEFAULT '{"show_grades": true, "show_attendance": true, "show_failed_batches": false}'::jsonb,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: program_materials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.program_materials (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    program_session_id uuid NOT NULL,
    title character varying NOT NULL,
    type public.material_type NOT NULL,
    content_url text NOT NULL,
    order_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: program_quiz_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.program_quiz_questions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    program_quiz_id uuid NOT NULL,
    question_text text NOT NULL,
    type character varying NOT NULL,
    options jsonb,
    correct_answer text NOT NULL,
    order_number integer NOT NULL
);


--
-- Name: program_quizzes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.program_quizzes (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    program_session_id uuid NOT NULL,
    title character varying NOT NULL,
    passing_grade numeric DEFAULT 70.00,
    max_retries integer DEFAULT 3,
    order_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: program_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.program_sessions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    program_id uuid NOT NULL,
    order_number integer NOT NULL,
    title character varying NOT NULL,
    description text,
    format public.session_format NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    order_index integer DEFAULT 0,
    video_url text,
    preview_video_url text,
    duration text,
    CONSTRAINT program_sessions_order_number_check CHECK (((order_number >= 1) AND (order_number <= 10)))
);


--
-- Name: program_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.program_tasks (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    program_session_id uuid NOT NULL,
    title character varying NOT NULL,
    description text,
    order_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: programs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.programs (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    name character varying NOT NULL,
    description text,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: quiz_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quiz_attempts (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    quiz_id uuid,
    user_id uuid,
    score numeric NOT NULL,
    is_passed boolean NOT NULL,
    attempt_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: quiz_questions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quiz_questions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    quiz_id uuid,
    question_text text NOT NULL,
    type character varying NOT NULL,
    options jsonb,
    correct_answer text NOT NULL,
    order_number integer NOT NULL
);


--
-- Name: quizzes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quizzes (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    session_id uuid,
    title character varying NOT NULL,
    passing_grade numeric DEFAULT 70.00,
    max_retries integer DEFAULT 3,
    order_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    deadline timestamp with time zone
);


--
-- Name: session_unlocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.session_unlocks (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    mentor_id uuid NOT NULL,
    student_id uuid NOT NULL,
    session_id uuid,
    quiz_id uuid,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    batch_id uuid,
    order_number integer NOT NULL,
    title character varying NOT NULL,
    description text,
    format public.session_format NOT NULL,
    scheduled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    session_type character varying(50) DEFAULT 'offline'::character varying,
    meeting_link text,
    meeting_link_status character varying(50) DEFAULT 'pending'::character varying,
    meeting_link_provider character varying(50) DEFAULT 'admin'::character varying,
    status text DEFAULT 'not_started'::text,
    start_time time without time zone,
    end_time time without time zone,
    started_at timestamp with time zone,
    ended_at timestamp with time zone,
    CONSTRAINT sessions_order_number_check CHECK (((order_number >= 1) AND (order_number <= 10)))
);


--
-- Name: task_submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_submissions (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    task_id uuid NOT NULL,
    user_id uuid NOT NULL,
    file_url text NOT NULL,
    submitted_at timestamp with time zone DEFAULT now(),
    submission_type character varying DEFAULT 'file_upload'::character varying NOT NULL,
    feedback text,
    feedback_by uuid,
    feedback_at timestamp with time zone
);


--
-- Name: tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tasks (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    session_id uuid NOT NULL,
    title character varying NOT NULL,
    description text,
    deadline timestamp with time zone NOT NULL,
    order_number integer NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    is_final_project boolean DEFAULT false
);


--
-- Name: video_access; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.video_access (
    id uuid DEFAULT extensions.uuid_generate_v4() NOT NULL,
    user_id uuid NOT NULL,
    program_id text NOT NULL,
    tier character varying NOT NULL,
    order_id uuid,
    granted_by uuid,
    granted_at timestamp with time zone DEFAULT now(),
    is_active boolean DEFAULT true,
    notes text,
    expires_at timestamp with time zone
);


--
-- Name: attendance_tokens attendance_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_tokens
    ADD CONSTRAINT attendance_tokens_pkey PRIMARY KEY (id);


--
-- Name: attendance_tokens attendance_tokens_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_tokens
    ADD CONSTRAINT attendance_tokens_token_key UNIQUE (token);


--
-- Name: attendances attendances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendances
    ADD CONSTRAINT attendances_pkey PRIMARY KEY (id);


--
-- Name: attendances attendances_session_user_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendances
    ADD CONSTRAINT attendances_session_user_unique UNIQUE (session_id, user_id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: batch_mentors batch_mentors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_mentors
    ADD CONSTRAINT batch_mentors_pkey PRIMARY KEY (batch_id, mentor_id);


--
-- Name: batch_weight_requests batch_weight_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_weight_requests
    ADD CONSTRAINT batch_weight_requests_pkey PRIMARY KEY (id);


--
-- Name: batches batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_pkey PRIMARY KEY (id);


--
-- Name: broadcasts broadcasts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcasts
    ADD CONSTRAINT broadcasts_pkey PRIMARY KEY (id);


--
-- Name: bulk_import_jobs bulk_import_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bulk_import_jobs
    ADD CONSTRAINT bulk_import_jobs_pkey PRIMARY KEY (id);


--
-- Name: certificates certificates_certificate_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_certificate_number_key UNIQUE (certificate_number);


--
-- Name: certificates certificates_enrollment_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_enrollment_id_key UNIQUE (enrollment_id);


--
-- Name: certificates certificates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_pkey PRIMARY KEY (id);


--
-- Name: certificates certificates_verification_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_verification_code_key UNIQUE (verification_code);


--
-- Name: chat_participants chat_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_participants
    ADD CONSTRAINT chat_participants_pkey PRIMARY KEY (room_id, user_id);


--
-- Name: chat_rooms chat_rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_rooms
    ADD CONSTRAINT chat_rooms_pkey PRIMARY KEY (id);


--
-- Name: checkout_orders checkout_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_orders
    ADD CONSTRAINT checkout_orders_pkey PRIMARY KEY (id);


--
-- Name: enrollments enrollments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_pkey PRIMARY KEY (id);


--
-- Name: enrollments enrollments_user_batch_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_user_batch_unique UNIQUE (user_id, batch_id);


--
-- Name: global_settings global_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.global_settings
    ADD CONSTRAINT global_settings_pkey PRIMARY KEY (id);


--
-- Name: helpdesk_messages helpdesk_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.helpdesk_messages
    ADD CONSTRAINT helpdesk_messages_pkey PRIMARY KEY (id);


--
-- Name: helpdesk_tickets helpdesk_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.helpdesk_tickets
    ADD CONSTRAINT helpdesk_tickets_pkey PRIMARY KEY (id);


--
-- Name: in_app_notifications in_app_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.in_app_notifications
    ADD CONSTRAINT in_app_notifications_pkey PRIMARY KEY (id);


--
-- Name: manual_grades manual_grades_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manual_grades
    ADD CONSTRAINT manual_grades_pkey PRIMARY KEY (id);


--
-- Name: marketing_content marketing_content_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_content
    ADD CONSTRAINT marketing_content_pkey PRIMARY KEY (id);


--
-- Name: marketing_content marketing_content_section_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_content
    ADD CONSTRAINT marketing_content_section_key_key UNIQUE (section_key);


--
-- Name: marketing_leads marketing_leads_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_leads
    ADD CONSTRAINT marketing_leads_email_key UNIQUE (email);


--
-- Name: marketing_leads marketing_leads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_leads
    ADD CONSTRAINT marketing_leads_pkey PRIMARY KEY (id);


--
-- Name: marketing_page_views marketing_page_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_page_views
    ADD CONSTRAINT marketing_page_views_pkey PRIMARY KEY (id);


--
-- Name: marketing_program_curriculum marketing_program_curriculum_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_program_curriculum
    ADD CONSTRAINT marketing_program_curriculum_pkey PRIMARY KEY (id);


--
-- Name: marketing_program_tiers marketing_program_tiers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_program_tiers
    ADD CONSTRAINT marketing_program_tiers_pkey PRIMARY KEY (id);


--
-- Name: marketing_program_tiers marketing_program_tiers_program_id_tier_type_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_program_tiers
    ADD CONSTRAINT marketing_program_tiers_program_id_tier_type_key UNIQUE (program_id, tier_type);


--
-- Name: marketing_programs marketing_programs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_programs
    ADD CONSTRAINT marketing_programs_pkey PRIMARY KEY (id);


--
-- Name: marketing_programs marketing_programs_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_programs
    ADD CONSTRAINT marketing_programs_slug_key UNIQUE (slug);


--
-- Name: material_progress material_progress_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_progress
    ADD CONSTRAINT material_progress_pkey PRIMARY KEY (id);


--
-- Name: material_progress material_progress_user_material_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_progress
    ADD CONSTRAINT material_progress_user_material_unique UNIQUE (user_id, material_id);


--
-- Name: materials materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_pkey PRIMARY KEY (id);


--
-- Name: messages messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);


--
-- Name: payment_accounts payment_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_accounts
    ADD CONSTRAINT payment_accounts_pkey PRIMARY KEY (id);


--
-- Name: portfolio_projects portfolio_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_projects
    ADD CONSTRAINT portfolio_projects_pkey PRIMARY KEY (id);


--
-- Name: portfolios portfolios_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolios
    ADD CONSTRAINT portfolios_pkey PRIMARY KEY (id);


--
-- Name: portfolios portfolios_portfolio_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolios
    ADD CONSTRAINT portfolios_portfolio_slug_key UNIQUE (portfolio_slug);


--
-- Name: portfolios portfolios_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolios
    ADD CONSTRAINT portfolios_user_id_key UNIQUE (user_id);


--
-- Name: program_materials program_materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_materials
    ADD CONSTRAINT program_materials_pkey PRIMARY KEY (id);


--
-- Name: program_quiz_questions program_quiz_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_quiz_questions
    ADD CONSTRAINT program_quiz_questions_pkey PRIMARY KEY (id);


--
-- Name: program_quizzes program_quizzes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_quizzes
    ADD CONSTRAINT program_quizzes_pkey PRIMARY KEY (id);


--
-- Name: program_sessions program_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_sessions
    ADD CONSTRAINT program_sessions_pkey PRIMARY KEY (id);


--
-- Name: program_tasks program_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_tasks
    ADD CONSTRAINT program_tasks_pkey PRIMARY KEY (id);


--
-- Name: programs programs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.programs
    ADD CONSTRAINT programs_pkey PRIMARY KEY (id);


--
-- Name: quiz_attempts quiz_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_attempts
    ADD CONSTRAINT quiz_attempts_pkey PRIMARY KEY (id);


--
-- Name: quiz_questions quiz_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_questions
    ADD CONSTRAINT quiz_questions_pkey PRIMARY KEY (id);


--
-- Name: quizzes quizzes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quizzes
    ADD CONSTRAINT quizzes_pkey PRIMARY KEY (id);


--
-- Name: session_unlocks session_unlocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_unlocks
    ADD CONSTRAINT session_unlocks_pkey PRIMARY KEY (id);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: task_submissions task_submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_submissions
    ADD CONSTRAINT task_submissions_pkey PRIMARY KEY (id);


--
-- Name: task_submissions task_submissions_task_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_submissions
    ADD CONSTRAINT task_submissions_task_id_user_id_key UNIQUE (task_id, user_id);


--
-- Name: tasks tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_pkey PRIMARY KEY (id);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: video_access video_access_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.video_access
    ADD CONSTRAINT video_access_pkey PRIMARY KEY (id);


--
-- Name: video_access video_access_user_program_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.video_access
    ADD CONSTRAINT video_access_user_program_key UNIQUE (user_id, program_id);


--
-- Name: idx_attendance_tokens_expires; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_tokens_expires ON public.attendance_tokens USING btree (expires_at);


--
-- Name: idx_attendance_tokens_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendance_tokens_token ON public.attendance_tokens USING btree (token);


--
-- Name: idx_attendances_session_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attendances_session_user ON public.attendances USING btree (session_id, user_id);


--
-- Name: idx_audit_logs_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_logs_entity ON public.audit_logs USING btree (entity_type, entity_id);


--
-- Name: idx_batch_mentors_mentor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_mentors_mentor ON public.batch_mentors USING btree (mentor_id);


--
-- Name: idx_certificates_number; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_certificates_number ON public.certificates USING btree (certificate_number);


--
-- Name: idx_certificates_verification; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_certificates_verification ON public.certificates USING btree (verification_code);


--
-- Name: idx_enrollments_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_enrollments_batch ON public.enrollments USING btree (batch_id);


--
-- Name: idx_enrollments_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_enrollments_source ON public.enrollments USING btree (enrollment_source);


--
-- Name: idx_enrollments_user_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_enrollments_user_batch ON public.enrollments USING btree (user_id, batch_id);


--
-- Name: idx_manual_grades_enrollment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_manual_grades_enrollment ON public.manual_grades USING btree (enrollment_id);


--
-- Name: idx_marketing_curriculum_prog_sess_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_curriculum_prog_sess_id ON public.marketing_program_curriculum USING btree (program_session_id);


--
-- Name: idx_marketing_curriculum_program; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_curriculum_program ON public.marketing_program_curriculum USING btree (program_id);


--
-- Name: idx_marketing_leads_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_leads_email ON public.marketing_leads USING btree (email);


--
-- Name: idx_marketing_leads_program; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_leads_program ON public.marketing_leads USING btree (program_interest);


--
-- Name: idx_marketing_leads_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_leads_source ON public.marketing_leads USING btree (source);


--
-- Name: idx_marketing_leads_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_leads_status ON public.marketing_leads USING btree (status);


--
-- Name: idx_marketing_program_tiers_program; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_program_tiers_program ON public.marketing_program_tiers USING btree (program_id);


--
-- Name: idx_marketing_programs_slug; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_marketing_programs_slug ON public.marketing_programs USING btree (slug);


--
-- Name: idx_material_progress_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_material_progress_user ON public.material_progress USING btree (user_id, material_id);


--
-- Name: idx_materials_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_materials_session ON public.materials USING btree (session_id);


--
-- Name: idx_notifications_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user ON public.in_app_notifications USING btree (user_id, is_read);


--
-- Name: idx_portfolios_slug; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_portfolios_slug ON public.portfolios USING btree (portfolio_slug);


--
-- Name: idx_quiz_attempts_quiz_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_quiz_attempts_quiz_user ON public.quiz_attempts USING btree (quiz_id, user_id);


--
-- Name: idx_quiz_questions_quiz; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_quiz_questions_quiz ON public.quiz_questions USING btree (quiz_id);


--
-- Name: idx_quizzes_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_quizzes_session ON public.quizzes USING btree (session_id);


--
-- Name: idx_sessions_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sessions_batch ON public.sessions USING btree (batch_id);


--
-- Name: idx_task_submissions_task_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_submissions_task_user ON public.task_submissions USING btree (task_id, user_id);


--
-- Name: idx_tasks_session; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tasks_session ON public.tasks USING btree (session_id);


--
-- Name: only_one_flagship; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX only_one_flagship ON public.marketing_programs USING btree (is_flagship) WHERE (is_flagship = true);


--
-- Name: users guard_users_role_trg; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER guard_users_role_trg BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.guard_users_role();


--
-- Name: marketing_leads trg_marketing_leads_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_marketing_leads_updated_at BEFORE UPDATE ON public.marketing_leads FOR EACH ROW EXECUTE FUNCTION public.update_marketing_leads_updated_at();


--
-- Name: program_sessions trg_sync_program_session_to_marketing; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sync_program_session_to_marketing AFTER UPDATE OF title, description, order_number, video_url, preview_video_url, duration ON public.program_sessions FOR EACH ROW EXECUTE FUNCTION public.sync_program_session_to_marketing();


--
-- Name: checkout_orders update_checkout_orders_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_checkout_orders_updated_at BEFORE UPDATE ON public.checkout_orders FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: marketing_content update_marketing_content_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER update_marketing_content_updated_at BEFORE UPDATE ON public.marketing_content FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: attendance_tokens attendance_tokens_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_tokens
    ADD CONSTRAINT attendance_tokens_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: attendance_tokens attendance_tokens_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_tokens
    ADD CONSTRAINT attendance_tokens_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id);


--
-- Name: attendances attendances_recorded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendances
    ADD CONSTRAINT attendances_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.users(id);


--
-- Name: attendances attendances_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendances
    ADD CONSTRAINT attendances_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id);


--
-- Name: attendances attendances_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendances
    ADD CONSTRAINT attendances_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: audit_logs audit_logs_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: batch_mentors batch_mentors_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_mentors
    ADD CONSTRAINT batch_mentors_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id);


--
-- Name: batch_mentors batch_mentors_mentor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_mentors
    ADD CONSTRAINT batch_mentors_mentor_id_fkey FOREIGN KEY (mentor_id) REFERENCES public.users(id);


--
-- Name: batches batches_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id);


--
-- Name: broadcasts broadcasts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.broadcasts
    ADD CONSTRAINT broadcasts_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: bulk_import_jobs bulk_import_jobs_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bulk_import_jobs
    ADD CONSTRAINT bulk_import_jobs_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id);


--
-- Name: bulk_import_jobs bulk_import_jobs_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bulk_import_jobs
    ADD CONSTRAINT bulk_import_jobs_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: batch_weight_requests bwr_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_weight_requests
    ADD CONSTRAINT bwr_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id);


--
-- Name: batch_weight_requests bwr_requested_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_weight_requests
    ADD CONSTRAINT bwr_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.users(id);


--
-- Name: batch_weight_requests bwr_resolved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_weight_requests
    ADD CONSTRAINT bwr_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.users(id);


--
-- Name: certificates certificates_enrollment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_enrollment_id_fkey FOREIGN KEY (enrollment_id) REFERENCES public.enrollments(id);


--
-- Name: certificates certificates_revoked_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES public.users(id);


--
-- Name: chat_participants chat_participants_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_participants
    ADD CONSTRAINT chat_participants_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.chat_rooms(id) ON DELETE CASCADE;


--
-- Name: chat_participants chat_participants_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_participants
    ADD CONSTRAINT chat_participants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: chat_rooms chat_rooms_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_rooms
    ADD CONSTRAINT chat_rooms_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id) ON DELETE CASCADE;


--
-- Name: checkout_orders checkout_orders_confirmed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_orders
    ADD CONSTRAINT checkout_orders_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES public.users(id);


--
-- Name: checkout_orders checkout_orders_lead_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_orders
    ADD CONSTRAINT checkout_orders_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.marketing_leads(id) ON DELETE SET NULL;


--
-- Name: checkout_orders checkout_orders_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.checkout_orders
    ADD CONSTRAINT checkout_orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: enrollments enrollments_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id);


--
-- Name: enrollments enrollments_checkout_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_checkout_order_id_fkey FOREIGN KEY (checkout_order_id) REFERENCES public.checkout_orders(id) ON DELETE SET NULL;


--
-- Name: enrollments enrollments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: helpdesk_messages helpdesk_messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.helpdesk_messages
    ADD CONSTRAINT helpdesk_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: helpdesk_messages helpdesk_messages_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.helpdesk_messages
    ADD CONSTRAINT helpdesk_messages_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.helpdesk_tickets(id) ON DELETE CASCADE;


--
-- Name: helpdesk_tickets helpdesk_tickets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.helpdesk_tickets
    ADD CONSTRAINT helpdesk_tickets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: in_app_notifications in_app_notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.in_app_notifications
    ADD CONSTRAINT in_app_notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: manual_grades manual_grades_enrollment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manual_grades
    ADD CONSTRAINT manual_grades_enrollment_id_fkey FOREIGN KEY (enrollment_id) REFERENCES public.enrollments(id);


--
-- Name: manual_grades manual_grades_graded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manual_grades
    ADD CONSTRAINT manual_grades_graded_by_fkey FOREIGN KEY (graded_by) REFERENCES public.users(id);


--
-- Name: marketing_content marketing_content_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_content
    ADD CONSTRAINT marketing_content_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);


--
-- Name: marketing_leads marketing_leads_converted_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_leads
    ADD CONSTRAINT marketing_leads_converted_user_fkey FOREIGN KEY (converted_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: marketing_program_curriculum marketing_program_curriculum_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_program_curriculum
    ADD CONSTRAINT marketing_program_curriculum_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.marketing_programs(id) ON DELETE CASCADE;


--
-- Name: marketing_program_curriculum marketing_program_curriculum_program_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_program_curriculum
    ADD CONSTRAINT marketing_program_curriculum_program_session_id_fkey FOREIGN KEY (program_session_id) REFERENCES public.program_sessions(id) ON DELETE SET NULL;


--
-- Name: marketing_program_tiers marketing_program_tiers_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_program_tiers
    ADD CONSTRAINT marketing_program_tiers_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.marketing_programs(id) ON DELETE CASCADE;


--
-- Name: marketing_programs marketing_programs_lms_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_programs
    ADD CONSTRAINT marketing_programs_lms_program_id_fkey FOREIGN KEY (lms_program_id) REFERENCES public.programs(id);


--
-- Name: marketing_programs marketing_programs_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.marketing_programs
    ADD CONSTRAINT marketing_programs_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);


--
-- Name: material_progress material_progress_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_progress
    ADD CONSTRAINT material_progress_material_id_fkey FOREIGN KEY (material_id) REFERENCES public.materials(id);


--
-- Name: material_progress material_progress_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_progress
    ADD CONSTRAINT material_progress_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: materials materials_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.materials
    ADD CONSTRAINT materials_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id);


--
-- Name: messages messages_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.chat_rooms(id) ON DELETE CASCADE;


--
-- Name: messages messages_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: manual_grades mg_task_submission_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.manual_grades
    ADD CONSTRAINT mg_task_submission_fkey FOREIGN KEY (task_submission_id) REFERENCES public.task_submissions(id);


--
-- Name: payment_accounts payment_accounts_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_accounts
    ADD CONSTRAINT payment_accounts_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);


--
-- Name: portfolio_projects portfolio_projects_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_projects
    ADD CONSTRAINT portfolio_projects_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id);


--
-- Name: portfolio_projects portfolio_projects_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_projects
    ADD CONSTRAINT portfolio_projects_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: portfolio_projects portfolio_projects_validated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolio_projects
    ADD CONSTRAINT portfolio_projects_validated_by_fkey FOREIGN KEY (validated_by) REFERENCES public.users(id);


--
-- Name: portfolios portfolios_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.portfolios
    ADD CONSTRAINT portfolios_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: program_materials program_materials_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_materials
    ADD CONSTRAINT program_materials_session_id_fkey FOREIGN KEY (program_session_id) REFERENCES public.program_sessions(id);


--
-- Name: program_quiz_questions program_quiz_questions_quiz_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_quiz_questions
    ADD CONSTRAINT program_quiz_questions_quiz_id_fkey FOREIGN KEY (program_quiz_id) REFERENCES public.program_quizzes(id);


--
-- Name: program_quizzes program_quizzes_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_quizzes
    ADD CONSTRAINT program_quizzes_session_id_fkey FOREIGN KEY (program_session_id) REFERENCES public.program_sessions(id);


--
-- Name: program_sessions program_sessions_program_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_sessions
    ADD CONSTRAINT program_sessions_program_id_fkey FOREIGN KEY (program_id) REFERENCES public.programs(id);


--
-- Name: program_tasks program_tasks_session_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.program_tasks
    ADD CONSTRAINT program_tasks_session_fkey FOREIGN KEY (program_session_id) REFERENCES public.program_sessions(id);


--
-- Name: quiz_attempts quiz_attempts_quiz_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_attempts
    ADD CONSTRAINT quiz_attempts_quiz_id_fkey FOREIGN KEY (quiz_id) REFERENCES public.quizzes(id);


--
-- Name: quiz_attempts quiz_attempts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_attempts
    ADD CONSTRAINT quiz_attempts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: quiz_questions quiz_questions_quiz_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_questions
    ADD CONSTRAINT quiz_questions_quiz_id_fkey FOREIGN KEY (quiz_id) REFERENCES public.quizzes(id);


--
-- Name: quizzes quizzes_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quizzes
    ADD CONSTRAINT quizzes_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id);


--
-- Name: session_unlocks session_unlocks_mentor_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_unlocks
    ADD CONSTRAINT session_unlocks_mentor_fkey FOREIGN KEY (mentor_id) REFERENCES public.users(id);


--
-- Name: session_unlocks session_unlocks_quiz_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_unlocks
    ADD CONSTRAINT session_unlocks_quiz_fkey FOREIGN KEY (quiz_id) REFERENCES public.quizzes(id);


--
-- Name: session_unlocks session_unlocks_session_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_unlocks
    ADD CONSTRAINT session_unlocks_session_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id);


--
-- Name: session_unlocks session_unlocks_student_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.session_unlocks
    ADD CONSTRAINT session_unlocks_student_fkey FOREIGN KEY (student_id) REFERENCES public.users(id);


--
-- Name: sessions sessions_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id);


--
-- Name: task_submissions task_submissions_feedback_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_submissions
    ADD CONSTRAINT task_submissions_feedback_by_fkey FOREIGN KEY (feedback_by) REFERENCES public.users(id);


--
-- Name: tasks tasks_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tasks
    ADD CONSTRAINT tasks_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.sessions(id);


--
-- Name: task_submissions ts_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_submissions
    ADD CONSTRAINT ts_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.tasks(id);


--
-- Name: task_submissions ts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_submissions
    ADD CONSTRAINT ts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: video_access va_granter_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.video_access
    ADD CONSTRAINT va_granter_fkey FOREIGN KEY (granted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: video_access va_order_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.video_access
    ADD CONSTRAINT va_order_fkey FOREIGN KEY (order_id) REFERENCES public.checkout_orders(id) ON DELETE SET NULL;


--
-- Name: video_access va_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.video_access
    ADD CONSTRAINT va_user_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: broadcasts Admins can insert broadcasts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can insert broadcasts" ON public.broadcasts FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: global_settings Admins can update global settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can update global settings" ON public.global_settings FOR UPDATE USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: broadcasts Admins can view broadcasts; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins can view broadcasts" ON public.broadcasts FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: helpdesk_messages Admins have full access to messages; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins have full access to messages" ON public.helpdesk_messages USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: helpdesk_tickets Admins have full access to tickets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Admins have full access to tickets" ON public.helpdesk_tickets USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: marketing_page_views Allow admin to select page views; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow admin to select page views" ON public.marketing_page_views FOR SELECT USING (true);


--
-- Name: marketing_page_views Allow anon insert page views; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow anon insert page views" ON public.marketing_page_views FOR INSERT WITH CHECK (true);


--
-- Name: attendance_tokens Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.attendance_tokens FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: attendances Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.attendances FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: audit_logs Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.audit_logs FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: batch_mentors Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.batch_mentors FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: batch_weight_requests Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.batch_weight_requests FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: batches Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.batches FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: bulk_import_jobs Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.bulk_import_jobs FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: certificates Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.certificates FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: enrollments Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.enrollments FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: in_app_notifications Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.in_app_notifications FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: manual_grades Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.manual_grades FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: material_progress Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.material_progress FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: materials Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.materials FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: portfolios Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.portfolios FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_materials Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.program_materials FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_quiz_questions Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.program_quiz_questions FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_quizzes Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.program_quizzes FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_sessions Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.program_sessions FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_tasks Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.program_tasks FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: programs Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.programs FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: quiz_attempts Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.quiz_attempts FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: quiz_questions Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.quiz_questions FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: quizzes Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.quizzes FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: session_unlocks Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.session_unlocks FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: sessions Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.sessions FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: task_submissions Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.task_submissions FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: tasks Allow delete for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow delete for authenticated users" ON public.tasks FOR DELETE TO authenticated USING (public.app_is_lms_member());


--
-- Name: attendance_tokens Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.attendance_tokens FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: attendances Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.attendances FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: audit_logs Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: batch_mentors Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.batch_mentors FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: batch_weight_requests Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.batch_weight_requests FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: batches Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.batches FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: bulk_import_jobs Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.bulk_import_jobs FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: certificates Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.certificates FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: enrollments Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.enrollments FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: in_app_notifications Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.in_app_notifications FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: manual_grades Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.manual_grades FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: material_progress Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.material_progress FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: materials Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.materials FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: portfolios Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.portfolios FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: program_materials Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.program_materials FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: program_quiz_questions Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.program_quiz_questions FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: program_quizzes Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.program_quizzes FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: program_sessions Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.program_sessions FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: program_tasks Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.program_tasks FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: programs Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.programs FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: quiz_attempts Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.quiz_attempts FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: quiz_questions Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.quiz_questions FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: quizzes Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.quizzes FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: session_unlocks Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.session_unlocks FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: sessions Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.sessions FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: task_submissions Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.task_submissions FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: tasks Allow insert for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow insert for authenticated users" ON public.tasks FOR INSERT TO authenticated WITH CHECK (public.app_is_lms_member());


--
-- Name: attendance_tokens Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.attendance_tokens FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: attendances Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.attendances FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: audit_logs Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.audit_logs FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: batch_mentors Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.batch_mentors FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: batch_weight_requests Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.batch_weight_requests FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: batches Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.batches FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: bulk_import_jobs Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.bulk_import_jobs FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: certificates Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.certificates FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: enrollments Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.enrollments FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: in_app_notifications Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.in_app_notifications FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: manual_grades Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.manual_grades FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: material_progress Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.material_progress FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: materials Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.materials FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: portfolios Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.portfolios FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_materials Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.program_materials FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_quiz_questions Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.program_quiz_questions FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_quizzes Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.program_quizzes FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_sessions Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.program_sessions FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: program_tasks Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.program_tasks FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: programs Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.programs FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: quiz_attempts Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.quiz_attempts FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: quiz_questions Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.quiz_questions FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: quizzes Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.quizzes FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: session_unlocks Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.session_unlocks FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: sessions Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.sessions FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: task_submissions Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.task_submissions FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: tasks Allow select for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow select for authenticated users" ON public.tasks FOR SELECT TO authenticated USING (public.app_is_lms_member());


--
-- Name: attendance_tokens Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.attendance_tokens FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: attendances Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.attendances FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: audit_logs Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.audit_logs FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: batch_mentors Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.batch_mentors FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: batch_weight_requests Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.batch_weight_requests FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: batches Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.batches FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: bulk_import_jobs Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.bulk_import_jobs FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: certificates Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.certificates FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: enrollments Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.enrollments FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: in_app_notifications Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.in_app_notifications FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: manual_grades Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.manual_grades FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: material_progress Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.material_progress FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: materials Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.materials FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: portfolios Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.portfolios FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: program_materials Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.program_materials FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: program_quiz_questions Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.program_quiz_questions FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: program_quizzes Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.program_quizzes FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: program_sessions Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.program_sessions FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: program_tasks Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.program_tasks FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: programs Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.programs FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: quiz_attempts Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.quiz_attempts FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: quiz_questions Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.quiz_questions FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: quizzes Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.quizzes FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: session_unlocks Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.session_unlocks FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: sessions Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.sessions FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: task_submissions Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.task_submissions FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: tasks Allow update for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Allow update for authenticated users" ON public.tasks FOR UPDATE TO authenticated USING (public.app_is_lms_member()) WITH CHECK (public.app_is_lms_member());


--
-- Name: global_settings Authenticated users can read global settings; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Authenticated users can read global settings" ON public.global_settings FOR SELECT USING ((auth.role() = 'authenticated'::text));


--
-- Name: payment_accounts Enable all access for authenticated users; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Enable all access for authenticated users" ON public.payment_accounts TO authenticated USING (true) WITH CHECK (true);


--
-- Name: payment_accounts Enable read access for all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Enable read access for all" ON public.payment_accounts FOR SELECT USING (true);


--
-- Name: chat_participants Users can add themselves to rooms (via server); Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can add themselves to rooms (via server)" ON public.chat_participants FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));


--
-- Name: helpdesk_messages Users can create messages for their tickets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create messages for their tickets" ON public.helpdesk_messages FOR INSERT WITH CHECK ((EXISTS ( SELECT 1
   FROM public.helpdesk_tickets
  WHERE ((helpdesk_tickets.id = helpdesk_messages.ticket_id) AND (helpdesk_tickets.user_id = auth.uid())))));


--
-- Name: chat_rooms Users can create rooms; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create rooms" ON public.chat_rooms FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));


--
-- Name: portfolio_projects Users can create their own portfolio_projects; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create their own portfolio_projects" ON public.portfolio_projects FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: helpdesk_tickets Users can create tickets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can create tickets" ON public.helpdesk_tickets FOR INSERT WITH CHECK ((auth.uid() = user_id));


--
-- Name: portfolio_projects Users can delete their draft portfolio_projects; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can delete their draft portfolio_projects" ON public.portfolio_projects FOR DELETE USING (((auth.uid() = user_id) AND (status = 'draft'::text)));


--
-- Name: messages Users can read messages in their rooms; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can read messages in their rooms" ON public.messages FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.chat_participants
  WHERE ((chat_participants.room_id = messages.room_id) AND (chat_participants.user_id = auth.uid())))));


--
-- Name: video_access Users can read own video access; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can read own video access" ON public.video_access FOR SELECT TO authenticated USING ((auth.uid() = user_id));


--
-- Name: messages Users can send messages to their rooms; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can send messages to their rooms" ON public.messages FOR INSERT WITH CHECK (((sender_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM public.chat_participants
  WHERE ((chat_participants.room_id = messages.room_id) AND (chat_participants.user_id = auth.uid()))))));


--
-- Name: chat_participants Users can update their own last_read_at; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own last_read_at" ON public.chat_participants FOR UPDATE USING ((user_id = auth.uid()));


--
-- Name: helpdesk_tickets Users can update their own tickets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their own tickets" ON public.helpdesk_tickets FOR UPDATE USING ((auth.uid() = user_id));


--
-- Name: portfolio_projects Users can update their portfolio_projects; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can update their portfolio_projects" ON public.portfolio_projects FOR UPDATE USING (((auth.uid() = user_id) OR (EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::public.user_role) OR (users.role = 'admin'::public.user_role)))))));


--
-- Name: chat_participants Users can view all participants; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view all participants" ON public.chat_participants FOR SELECT USING (true);


--
-- Name: helpdesk_messages Users can view messages for their tickets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view messages for their tickets" ON public.helpdesk_messages FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.helpdesk_tickets
  WHERE ((helpdesk_tickets.id = helpdesk_messages.ticket_id) AND (helpdesk_tickets.user_id = auth.uid())))));


--
-- Name: portfolio_projects Users can view portfolio_projects; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view portfolio_projects" ON public.portfolio_projects FOR SELECT USING (((auth.uid() = user_id) OR (is_showcase = true) OR (status = 'validated'::text) OR (EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::public.user_role) OR (users.role = 'admin'::public.user_role)))))));


--
-- Name: chat_rooms Users can view rooms they are in; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view rooms they are in" ON public.chat_rooms FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.chat_participants
  WHERE ((chat_participants.room_id = chat_rooms.id) AND (chat_participants.user_id = auth.uid())))));


--
-- Name: helpdesk_tickets Users can view their own tickets; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "Users can view their own tickets" ON public.helpdesk_tickets FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: _bak_users_policies_20260930; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public._bak_users_policies_20260930 ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_leads admin_full_access_marketing_leads; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_full_access_marketing_leads ON public.marketing_leads TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: marketing_program_curriculum admin_kelola_marketing_curriculum; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_kelola_marketing_curriculum ON public.marketing_program_curriculum USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: marketing_programs admin_kelola_marketing_programs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_kelola_marketing_programs ON public.marketing_programs USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: marketing_program_tiers admin_kelola_marketing_tiers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY admin_kelola_marketing_tiers ON public.marketing_program_tiers USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: attendance_tokens; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attendance_tokens ENABLE ROW LEVEL SECURITY;

--
-- Name: attendances; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attendances ENABLE ROW LEVEL SECURITY;

--
-- Name: audit_logs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: batch_mentors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batch_mentors ENABLE ROW LEVEL SECURITY;

--
-- Name: batch_weight_requests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batch_weight_requests ENABLE ROW LEVEL SECURITY;

--
-- Name: batches; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;

--
-- Name: broadcasts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.broadcasts ENABLE ROW LEVEL SECURITY;

--
-- Name: bulk_import_jobs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.bulk_import_jobs ENABLE ROW LEVEL SECURITY;

--
-- Name: certificates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

--
-- Name: chat_participants; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;

--
-- Name: chat_rooms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY;

--
-- Name: checkout_orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.checkout_orders ENABLE ROW LEVEL SECURITY;

--
-- Name: enrollments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;

--
-- Name: global_settings; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.global_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: helpdesk_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.helpdesk_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: helpdesk_tickets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.helpdesk_tickets ENABLE ROW LEVEL SECURITY;

--
-- Name: in_app_notifications; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.in_app_notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: manual_grades; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.manual_grades ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_content; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.marketing_content ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_content marketing_content_admin_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY marketing_content_admin_write ON public.marketing_content USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: marketing_content marketing_content_public_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY marketing_content_public_read ON public.marketing_content FOR SELECT USING (true);


--
-- Name: marketing_leads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.marketing_leads ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_page_views; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.marketing_page_views ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_program_curriculum; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.marketing_program_curriculum ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_program_tiers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.marketing_program_tiers ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_programs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.marketing_programs ENABLE ROW LEVEL SECURITY;

--
-- Name: material_progress; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.material_progress ENABLE ROW LEVEL SECURITY;

--
-- Name: materials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;

--
-- Name: messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

--
-- Name: checkout_orders orders_admin_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_admin_all ON public.checkout_orders USING ((EXISTS ( SELECT 1
   FROM public.users
  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::public.user_role)))));


--
-- Name: checkout_orders orders_user_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_user_insert ON public.checkout_orders FOR INSERT WITH CHECK (((user_id = auth.uid()) AND (status = 'pending'::text) AND (confirmed_by IS NULL)));


--
-- Name: checkout_orders orders_user_read_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_user_read_own ON public.checkout_orders FOR SELECT USING ((user_id = auth.uid()));


--
-- Name: checkout_orders orders_user_update_pending; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY orders_user_update_pending ON public.checkout_orders FOR UPDATE USING (((user_id = auth.uid()) AND (status = 'pending'::text))) WITH CHECK (((user_id = auth.uid()) AND (status = 'pending'::text) AND (confirmed_by IS NULL)));


--
-- Name: payment_accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolio_projects; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolio_projects ENABLE ROW LEVEL SECURITY;

--
-- Name: portfolios; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.portfolios ENABLE ROW LEVEL SECURITY;

--
-- Name: program_materials; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.program_materials ENABLE ROW LEVEL SECURITY;

--
-- Name: program_quiz_questions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.program_quiz_questions ENABLE ROW LEVEL SECURITY;

--
-- Name: program_quizzes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.program_quizzes ENABLE ROW LEVEL SECURITY;

--
-- Name: program_sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.program_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: program_tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.program_tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: programs; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.programs ENABLE ROW LEVEL SECURITY;

--
-- Name: marketing_leads public_insert_marketing_leads; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY public_insert_marketing_leads ON public.marketing_leads FOR INSERT TO authenticated, anon WITH CHECK (true);


--
-- Name: marketing_program_curriculum publik_baca_marketing_curriculum; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY publik_baca_marketing_curriculum ON public.marketing_program_curriculum FOR SELECT USING (true);


--
-- Name: marketing_programs publik_baca_marketing_programs; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY publik_baca_marketing_programs ON public.marketing_programs FOR SELECT USING (true);


--
-- Name: marketing_program_tiers publik_baca_marketing_tiers; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY publik_baca_marketing_tiers ON public.marketing_program_tiers FOR SELECT USING (true);


--
-- Name: quiz_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: quiz_questions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quiz_questions ENABLE ROW LEVEL SECURITY;

--
-- Name: quizzes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;

--
-- Name: session_unlocks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.session_unlocks ENABLE ROW LEVEL SECURITY;

--
-- Name: sessions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: task_submissions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.task_submissions ENABLE ROW LEVEL SECURITY;

--
-- Name: tasks; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

--
-- Name: users; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

--
-- Name: users users_delete_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_delete_admin ON public.users FOR DELETE TO authenticated USING (public.app_is_admin());


--
-- Name: users users_insert_own_or_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_insert_own_or_admin ON public.users FOR INSERT TO authenticated WITH CHECK ((public.app_is_admin() OR ((id = auth.uid()) AND (role IS NULL))));


--
-- Name: users users_select_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_select_own ON public.users FOR SELECT TO authenticated USING ((id = auth.uid()));


--
-- Name: users users_select_staff; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_select_staff ON public.users FOR SELECT TO authenticated USING ((public.app_my_role() = ANY (ARRAY['admin'::public.user_role, 'mentor'::public.user_role])));


--
-- Name: users users_update_admin; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_update_admin ON public.users FOR UPDATE TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());


--
-- Name: users users_update_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY users_update_own ON public.users FOR UPDATE TO authenticated USING ((id = auth.uid())) WITH CHECK (((id = auth.uid()) AND (NOT (role IS DISTINCT FROM public.app_my_role()))));


--
-- Name: video_access; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.video_access ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION app_is_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.app_is_admin() TO authenticated;
GRANT ALL ON FUNCTION public.app_is_admin() TO service_role;


--
-- Name: FUNCTION app_is_lms_member(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.app_is_lms_member() TO anon;
GRANT ALL ON FUNCTION public.app_is_lms_member() TO authenticated;
GRANT ALL ON FUNCTION public.app_is_lms_member() TO service_role;


--
-- Name: FUNCTION app_my_role(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.app_my_role() FROM PUBLIC;
GRANT ALL ON FUNCTION public.app_my_role() TO authenticated;
GRANT ALL ON FUNCTION public.app_my_role() TO service_role;


--
-- Name: FUNCTION confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone) TO authenticated;
GRANT ALL ON FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone) TO service_role;


--
-- Name: FUNCTION ensure_marketing_profile(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ensure_marketing_profile() FROM PUBLIC;
GRANT ALL ON FUNCTION public.ensure_marketing_profile() TO authenticated;
GRANT ALL ON FUNCTION public.ensure_marketing_profile() TO service_role;


--
-- Name: FUNCTION generate_certificate_number(p_program_code character varying, p_batch_number integer); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.generate_certificate_number(p_program_code character varying, p_batch_number integer) TO anon;
GRANT ALL ON FUNCTION public.generate_certificate_number(p_program_code character varying, p_batch_number integer) TO authenticated;
GRANT ALL ON FUNCTION public.generate_certificate_number(p_program_code character varying, p_batch_number integer) TO service_role;


--
-- Name: FUNCTION get_user_role(user_id uuid); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.get_user_role(user_id uuid) TO anon;
GRANT ALL ON FUNCTION public.get_user_role(user_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.get_user_role(user_id uuid) TO service_role;


--
-- Name: FUNCTION guard_users_role(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.guard_users_role() TO anon;
GRANT ALL ON FUNCTION public.guard_users_role() TO authenticated;
GRANT ALL ON FUNCTION public.guard_users_role() TO service_role;


--
-- Name: FUNCTION handle_marketing_signup(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.handle_marketing_signup() TO anon;
GRANT ALL ON FUNCTION public.handle_marketing_signup() TO authenticated;
GRANT ALL ON FUNCTION public.handle_marketing_signup() TO service_role;


--
-- Name: FUNCTION handle_new_user(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.handle_new_user() TO anon;
GRANT ALL ON FUNCTION public.handle_new_user() TO authenticated;
GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;


--
-- Name: FUNCTION sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text) TO anon;
GRANT ALL ON FUNCTION public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text) TO authenticated;
GRANT ALL ON FUNCTION public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text) TO service_role;


--
-- Name: FUNCTION sync_program_session_to_marketing(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.sync_program_session_to_marketing() TO anon;
GRANT ALL ON FUNCTION public.sync_program_session_to_marketing() TO authenticated;
GRANT ALL ON FUNCTION public.sync_program_session_to_marketing() TO service_role;


--
-- Name: FUNCTION update_marketing_leads_updated_at(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.update_marketing_leads_updated_at() TO anon;
GRANT ALL ON FUNCTION public.update_marketing_leads_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.update_marketing_leads_updated_at() TO service_role;


--
-- Name: FUNCTION update_updated_at_column(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.update_updated_at_column() TO anon;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO authenticated;
GRANT ALL ON FUNCTION public.update_updated_at_column() TO service_role;


--
-- Name: TABLE _bak_users_policies_20260930; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public._bak_users_policies_20260930 TO anon;
GRANT ALL ON TABLE public._bak_users_policies_20260930 TO authenticated;
GRANT ALL ON TABLE public._bak_users_policies_20260930 TO service_role;


--
-- Name: TABLE attendance_tokens; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.attendance_tokens TO anon;
GRANT ALL ON TABLE public.attendance_tokens TO authenticated;
GRANT ALL ON TABLE public.attendance_tokens TO service_role;


--
-- Name: TABLE attendances; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.attendances TO anon;
GRANT ALL ON TABLE public.attendances TO authenticated;
GRANT ALL ON TABLE public.attendances TO service_role;


--
-- Name: TABLE audit_logs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.audit_logs TO anon;
GRANT ALL ON TABLE public.audit_logs TO authenticated;
GRANT ALL ON TABLE public.audit_logs TO service_role;


--
-- Name: TABLE batch_mentors; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.batch_mentors TO anon;
GRANT ALL ON TABLE public.batch_mentors TO authenticated;
GRANT ALL ON TABLE public.batch_mentors TO service_role;


--
-- Name: TABLE batch_weight_requests; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.batch_weight_requests TO anon;
GRANT ALL ON TABLE public.batch_weight_requests TO authenticated;
GRANT ALL ON TABLE public.batch_weight_requests TO service_role;


--
-- Name: TABLE batches; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.batches TO anon;
GRANT ALL ON TABLE public.batches TO authenticated;
GRANT ALL ON TABLE public.batches TO service_role;


--
-- Name: TABLE broadcasts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.broadcasts TO anon;
GRANT ALL ON TABLE public.broadcasts TO authenticated;
GRANT ALL ON TABLE public.broadcasts TO service_role;


--
-- Name: TABLE bulk_import_jobs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.bulk_import_jobs TO anon;
GRANT ALL ON TABLE public.bulk_import_jobs TO authenticated;
GRANT ALL ON TABLE public.bulk_import_jobs TO service_role;


--
-- Name: TABLE certificates; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.certificates TO anon;
GRANT ALL ON TABLE public.certificates TO authenticated;
GRANT ALL ON TABLE public.certificates TO service_role;


--
-- Name: TABLE chat_participants; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chat_participants TO anon;
GRANT ALL ON TABLE public.chat_participants TO authenticated;
GRANT ALL ON TABLE public.chat_participants TO service_role;


--
-- Name: TABLE chat_rooms; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.chat_rooms TO anon;
GRANT ALL ON TABLE public.chat_rooms TO authenticated;
GRANT ALL ON TABLE public.chat_rooms TO service_role;


--
-- Name: TABLE checkout_orders; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.checkout_orders TO anon;
GRANT ALL ON TABLE public.checkout_orders TO authenticated;
GRANT ALL ON TABLE public.checkout_orders TO service_role;


--
-- Name: TABLE enrollments; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.enrollments TO anon;
GRANT ALL ON TABLE public.enrollments TO authenticated;
GRANT ALL ON TABLE public.enrollments TO service_role;


--
-- Name: TABLE global_settings; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.global_settings TO anon;
GRANT ALL ON TABLE public.global_settings TO authenticated;
GRANT ALL ON TABLE public.global_settings TO service_role;


--
-- Name: TABLE helpdesk_messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.helpdesk_messages TO anon;
GRANT ALL ON TABLE public.helpdesk_messages TO authenticated;
GRANT ALL ON TABLE public.helpdesk_messages TO service_role;


--
-- Name: TABLE helpdesk_tickets; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.helpdesk_tickets TO anon;
GRANT ALL ON TABLE public.helpdesk_tickets TO authenticated;
GRANT ALL ON TABLE public.helpdesk_tickets TO service_role;


--
-- Name: TABLE in_app_notifications; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.in_app_notifications TO anon;
GRANT ALL ON TABLE public.in_app_notifications TO authenticated;
GRANT ALL ON TABLE public.in_app_notifications TO service_role;


--
-- Name: TABLE manual_grades; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.manual_grades TO anon;
GRANT ALL ON TABLE public.manual_grades TO authenticated;
GRANT ALL ON TABLE public.manual_grades TO service_role;


--
-- Name: TABLE marketing_content; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.marketing_content TO anon;
GRANT ALL ON TABLE public.marketing_content TO authenticated;
GRANT ALL ON TABLE public.marketing_content TO service_role;


--
-- Name: TABLE marketing_leads; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.marketing_leads TO anon;
GRANT ALL ON TABLE public.marketing_leads TO authenticated;
GRANT ALL ON TABLE public.marketing_leads TO service_role;


--
-- Name: TABLE users; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.users TO anon;
GRANT ALL ON TABLE public.users TO authenticated;
GRANT ALL ON TABLE public.users TO service_role;


--
-- Name: TABLE marketing_leads_crm; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.marketing_leads_crm TO anon;
GRANT ALL ON TABLE public.marketing_leads_crm TO authenticated;
GRANT ALL ON TABLE public.marketing_leads_crm TO service_role;


--
-- Name: TABLE marketing_page_views; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.marketing_page_views TO anon;
GRANT ALL ON TABLE public.marketing_page_views TO authenticated;
GRANT ALL ON TABLE public.marketing_page_views TO service_role;


--
-- Name: TABLE marketing_program_curriculum; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.marketing_program_curriculum TO anon;
GRANT ALL ON TABLE public.marketing_program_curriculum TO authenticated;
GRANT ALL ON TABLE public.marketing_program_curriculum TO service_role;


--
-- Name: TABLE marketing_program_tiers; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.marketing_program_tiers TO anon;
GRANT ALL ON TABLE public.marketing_program_tiers TO authenticated;
GRANT ALL ON TABLE public.marketing_program_tiers TO service_role;


--
-- Name: TABLE marketing_programs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.marketing_programs TO anon;
GRANT ALL ON TABLE public.marketing_programs TO authenticated;
GRANT ALL ON TABLE public.marketing_programs TO service_role;


--
-- Name: TABLE material_progress; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.material_progress TO anon;
GRANT ALL ON TABLE public.material_progress TO authenticated;
GRANT ALL ON TABLE public.material_progress TO service_role;


--
-- Name: TABLE materials; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.materials TO anon;
GRANT ALL ON TABLE public.materials TO authenticated;
GRANT ALL ON TABLE public.materials TO service_role;


--
-- Name: TABLE messages; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.messages TO anon;
GRANT ALL ON TABLE public.messages TO authenticated;
GRANT ALL ON TABLE public.messages TO service_role;


--
-- Name: TABLE payment_accounts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.payment_accounts TO anon;
GRANT ALL ON TABLE public.payment_accounts TO authenticated;
GRANT ALL ON TABLE public.payment_accounts TO service_role;


--
-- Name: TABLE portfolio_projects; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.portfolio_projects TO anon;
GRANT ALL ON TABLE public.portfolio_projects TO authenticated;
GRANT ALL ON TABLE public.portfolio_projects TO service_role;


--
-- Name: TABLE portfolios; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.portfolios TO anon;
GRANT ALL ON TABLE public.portfolios TO authenticated;
GRANT ALL ON TABLE public.portfolios TO service_role;


--
-- Name: TABLE program_materials; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.program_materials TO anon;
GRANT ALL ON TABLE public.program_materials TO authenticated;
GRANT ALL ON TABLE public.program_materials TO service_role;


--
-- Name: TABLE program_quiz_questions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.program_quiz_questions TO anon;
GRANT ALL ON TABLE public.program_quiz_questions TO authenticated;
GRANT ALL ON TABLE public.program_quiz_questions TO service_role;


--
-- Name: TABLE program_quizzes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.program_quizzes TO anon;
GRANT ALL ON TABLE public.program_quizzes TO authenticated;
GRANT ALL ON TABLE public.program_quizzes TO service_role;


--
-- Name: TABLE program_sessions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.program_sessions TO anon;
GRANT ALL ON TABLE public.program_sessions TO authenticated;
GRANT ALL ON TABLE public.program_sessions TO service_role;


--
-- Name: TABLE program_tasks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.program_tasks TO anon;
GRANT ALL ON TABLE public.program_tasks TO authenticated;
GRANT ALL ON TABLE public.program_tasks TO service_role;


--
-- Name: TABLE programs; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.programs TO anon;
GRANT ALL ON TABLE public.programs TO authenticated;
GRANT ALL ON TABLE public.programs TO service_role;


--
-- Name: TABLE quiz_attempts; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.quiz_attempts TO anon;
GRANT ALL ON TABLE public.quiz_attempts TO authenticated;
GRANT ALL ON TABLE public.quiz_attempts TO service_role;


--
-- Name: TABLE quiz_questions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.quiz_questions TO anon;
GRANT ALL ON TABLE public.quiz_questions TO authenticated;
GRANT ALL ON TABLE public.quiz_questions TO service_role;


--
-- Name: TABLE quizzes; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.quizzes TO anon;
GRANT ALL ON TABLE public.quizzes TO authenticated;
GRANT ALL ON TABLE public.quizzes TO service_role;


--
-- Name: TABLE session_unlocks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.session_unlocks TO anon;
GRANT ALL ON TABLE public.session_unlocks TO authenticated;
GRANT ALL ON TABLE public.session_unlocks TO service_role;


--
-- Name: TABLE sessions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.sessions TO anon;
GRANT ALL ON TABLE public.sessions TO authenticated;
GRANT ALL ON TABLE public.sessions TO service_role;


--
-- Name: TABLE task_submissions; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.task_submissions TO anon;
GRANT ALL ON TABLE public.task_submissions TO authenticated;
GRANT ALL ON TABLE public.task_submissions TO service_role;


--
-- Name: TABLE tasks; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.tasks TO anon;
GRANT ALL ON TABLE public.tasks TO authenticated;
GRANT ALL ON TABLE public.tasks TO service_role;


--
-- Name: TABLE video_access; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.video_access TO anon;
GRANT ALL ON TABLE public.video_access TO authenticated;
GRANT ALL ON TABLE public.video_access TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: -
--



--
-- PostgreSQL database dump complete
--



-- --------------------------------------------------------------------
-- CATATAN TRANSFORMASI HAK AKSES DEFAULT (DEFAULT PRIVILEGES):
-- Perintah default privileges untuk peran internal terkelola (supabase_admin)
-- dihapus karena peran tersebut tidak dapat diubah oleh pengguna 'postgres'
-- di SQL Editor Supabase.
-- ALTER DEFAULT PRIVILEGES FOR ROLE postgres dipertahankan penuh di atas.
-- --------------------------------------------------------------------

-- --------------------------------------------------------------------
-- NORMALISASI HAK AKSES DEFAULT TARGET (TARGET-DEFAULT NORMALIZATION):
-- Pada instance Supabase baru, default privileges sering memberikan hak
-- EXECUTE ke peran 'anon' untuk setiap fungsi baru di skema public.
-- Dump produksi mencatat bahwa 4 fungsi terbatas berikut HANYA memiliki
-- izin untuk postgres, authenticated, dan service_role (tanpa peran anon).
-- Mencabut hak dari PUBLIC tidak mencabut hak warisan default anon di Supabase.
-- Oleh karena itu, hak eksekusi anon secara eksplisit dicabut untuk 4 fungsi ini
-- agar mereproduksi ACL produksi yang sebenarnya.
-- --------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.app_is_admin() FROM anon;
REVOKE ALL ON FUNCTION public.app_my_role() FROM anon;
REVOKE ALL ON FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone) FROM anon;
REVOKE ALL ON FUNCTION public.ensure_marketing_profile() FROM anon;

COMMIT;
