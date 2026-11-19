-- ====================================================================
-- REGRESI DATABASE STAGING: staging_signup_role_regression.sql
-- FASE 3: UJI REGRESI PENOLAKAN ESKALASI PERAN & SIMULASI PENDAFTARAN
--
-- TARGET: Proyek Supabase 'e17course-staging' ONLY (SETELAH MIGRASI 000003 DIAPLIKASIKAN)
--
-- ATURAN KEAMANAN EKSEKUSI:
-- 1. Skrip ini SELURUHNYA diapit oleh transaksi atomik BEGIN ... ROLLBACK.
--    TIDAK ADA baris data pengguna atau auth yang akan disimpan di database.
-- 2. Menggunakan domain fiktif aman RFC 2606 / RFC 6761: '@example.invalid'.
-- 3. Precheck fail-closed: HANYA boleh dijalankan jika database staging dalam kondisi
--    bersih (0 baris pada auth.users, public.users, dan marketing_leads).
--    Guard kekosongan TIDAK memverifikasi identitas project; periksa dashboard.
--    Jika error, berhenti; perubahan belum di-commit. Transaksi yang masih terbuka
--    harus dibatalkan dengan ROLLBACK pada koneksi yang sama, bukan COMMIT.
-- 4. PERINGATAN KONTEKS PERAN SQL:
--    SQL Editor umumnya menggunakan peran database administratif 'postgres'.
--    Untuk menguji penolakan hak akses non-admin, pengujian WAJIB mengeksekusi:
--      SET LOCAL ROLE authenticated;
--    disertai pembersihan setelan klaim legacy ('request.jwt.claim.sub', 'request.jwt.claim.role')
--    dan penetapan 'request.jwt.claims'.
--    (Jika dijalankan di bawah peran postgres tanpa SET LOCAL ROLE, hak akses admin database
--     secara sengaja akan mengizinkan penulisan peran).
-- 5. Keterbatasan Simulasi: Skrip ini memvalidasi aturan trigger dan PL/pgSQL
--    di level database staging, BUKAN pengganti pengujian end-to-end gateway REST API / JWT signed.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 0. PRECHECK FAIL-CLOSED: Pastikan Database Staging Benar-Benar Bersih
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_auth_count int;
  v_public_count int;
  v_leads_count int;
BEGIN
  SELECT count(*) INTO v_auth_count FROM auth.users;
  SELECT count(*) INTO v_public_count FROM public.users;
  SELECT count(*) INTO v_leads_count FROM public.marketing_leads;

  IF v_auth_count > 0 OR v_public_count > 0 OR v_leads_count > 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Staging tidak bersih (auth: %, profil: %, CRM: %). Jangan menjalankan fixture pada data yang sudah ada!', v_auth_count, v_public_count, v_leads_count
      USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- UJI 1: PENDAFTARAN AUTH DENGAN METADATA ROLE 'admin', 'mentor', 'siswa', 'invalid'
-- Ekspektasi: Seluruh metadata role DIABAIKAN oleh trigger handle_new_user;
--             Profil di public.users WAJIB dibuat dengan role = NULL.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_uid_admin uuid := gen_random_uuid();
  v_uid_mentor uuid := gen_random_uuid();
  v_uid_siswa uuid := gen_random_uuid();
  v_uid_invalid uuid := gen_random_uuid();
  v_role_res public.user_role;
BEGIN
  -- 1.1 Insert auth user dengan metadata role = 'admin'
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (
    v_uid_admin,
    'attacker_admin@example.invalid',
    jsonb_build_object('full_name', 'Attacker Admin', 'role', 'admin'),
    '{}'::jsonb
  );

  SELECT role INTO v_role_res FROM public.users WHERE id = v_uid_admin;
  IF NOT FOUND OR v_role_res IS NOT NULL THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Profil metadata admin hilang atau mendapat role %!', v_role_res
      USING ERRCODE = 'P0001';
  END IF;

  -- 1.2 Metadata mentor juga harus diabaikan dan profil harus benar-benar ada.
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (
    v_uid_mentor,
    'attacker_mentor@example.invalid',
    jsonb_build_object('full_name', 'Attacker Mentor', 'role', 'mentor'),
    '{}'::jsonb
  );
  SELECT role INTO v_role_res FROM public.users WHERE id = v_uid_mentor;
  IF NOT FOUND OR v_role_res IS NOT NULL THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Profil metadata mentor hilang atau mendapat role %!', v_role_res
      USING ERRCODE = 'P0001';
  END IF;

  -- 1.3 Insert auth user dengan metadata role = 'siswa'
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (
    v_uid_siswa,
    'attacker_siswa@example.invalid',
    jsonb_build_object('full_name', 'Attacker Siswa', 'role', 'siswa'),
    '{}'::jsonb
  );

  SELECT role INTO v_role_res FROM public.users WHERE id = v_uid_siswa;
  IF NOT FOUND OR v_role_res IS NOT NULL THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Profil metadata siswa hilang atau mendapat role %!', v_role_res
      USING ERRCODE = 'P0001';
  END IF;

  -- 1.4 Insert auth user dengan metadata role tidak valid / sembarang
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (
    v_uid_invalid,
    'attacker_junk@example.invalid',
    jsonb_build_object('full_name', 'Attacker Junk', 'role', 'superuser_fake'),
    '{}'::jsonb
  );

  SELECT role INTO v_role_res FROM public.users WHERE id = v_uid_invalid;
  IF NOT FOUND OR v_role_res IS NOT NULL THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Profil metadata acak hilang atau mendapat role %!', v_role_res
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE 'UJI 1 SUKSES: Seluruh metadata peran pada pendaftaran auth diabaikan; profil dibuat dengan role=NULL.';
END $$;

-- --------------------------------------------------------------------
-- UJI 2: PENDAFTARAN MARKETING & INTEGRASI CRM LEAD
-- Ekspektasi: Trigger handle_marketing_signup membuat lead dengan source 'web_register',
--             status 'new', dan role profil tetap NULL.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_lead_uid uuid := gen_random_uuid();
  v_lead_rec record;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (
    v_lead_uid,
    'calon_lead@example.invalid',
    jsonb_build_object('full_name', 'Calon Pembeli', 'signup_source', 'marketing'),
    '{}'::jsonb
  );

  SELECT * INTO v_lead_rec FROM public.marketing_leads WHERE email = 'calon_lead@example.invalid';
  IF v_lead_rec.id IS NULL THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Lead marketing tidak dibuat di tabel marketing_leads!'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_lead_rec.source IS DISTINCT FROM 'web_register' OR v_lead_rec.status IS DISTINCT FROM 'new' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Source lead marketing tidak valid (source: %)!', v_lead_rec.source
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE 'UJI 2 SUKSES: Pendaftaran marketing berhasil membuat lead CRM dengan source web_register.';
END $$;

-- --------------------------------------------------------------------
-- UJI 3: PENOLAKAN UPDATE PERAN OLEH PEMANGGIL NON-ADMIN
-- Ekspektasi: Pengguna non-admin ditolak mengubah role dari NULL ke 'admin'
--             dengan pesan error spesifik dan SQLSTATE 42501.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_user_uid uuid := gen_random_uuid();
  v_error_msg text;
  v_sqlstate text;
BEGIN
  -- Buat user dengan role NULL
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (v_user_uid, 'user_update_test@example.invalid', '{"full_name": "Test User"}'::jsonb, '{}'::jsonb);

  -- Simulasikan pemanggil non-admin (authenticated)
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_uid::text, 'role', 'authenticated')::text, true);

  BEGIN
    UPDATE public.users
    SET role = 'admin'::public.user_role
    WHERE id = v_user_uid;
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_error_msg = MESSAGE_TEXT, v_sqlstate = RETURNED_SQLSTATE;
  END;

  RESET ROLE;

  IF v_sqlstate IS DISTINCT FROM '42501' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Update peran oleh non-admin tidak mengembalikan SQLSTATE 42501 (ditemukan: %, pesan: %)', v_sqlstate, v_error_msg
      USING ERRCODE = 'P0001';
  END IF;

  IF v_error_msg NOT LIKE '%Perubahan peran hanya boleh dilakukan oleh admin%' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Pesan error penolakan peran tidak sesuai (diterima: %)', v_error_msg
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE 'UJI 3 SUKSES: Non-admin ditolak mengubah peran ke admin dengan error 42501.';
END $$;

-- --------------------------------------------------------------------
-- UJI 4: PENOLAKAN KLAIM PALSU (SPOOFED SERVICE_ROLE JWT DENGAN SQL ROLE AUTHENTICATED)
-- Ekspektasi: Penyerang yang mengirimkan klaim role='service_role' pada payload JWT
--             namun sesi koneksi database berjalan sebagai 'authenticated' DITOLAK (SQLSTATE 42501).
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_spoof_uid uuid := gen_random_uuid();
  v_error_caught boolean := false;
  v_error_msg text;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (v_spoof_uid, 'spoof_test@example.invalid', '{"full_name": "Spoof Attacker"}'::jsonb, '{}'::jsonb);

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  -- Simulasi setelan klaim saja, BUKAN JWT palsu yang berhasil melewati gateway.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_spoof_uid::text, 'role', 'service_role')::text, true);

  BEGIN
    UPDATE public.users
    SET role = 'admin'::public.user_role
    WHERE id = v_spoof_uid;
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      GET STACKED DIAGNOSTICS v_error_msg = MESSAGE_TEXT;
      v_error_caught := true;
  END;

  RESET ROLE;

  IF NOT v_error_caught OR v_error_msg IS DISTINCT FROM 'Akses ditolak: Perubahan peran hanya boleh dilakukan oleh admin' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Klaim service_role tidak ditolak oleh guard yang diharapkan (pesan: %)!', v_error_msg
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE 'UJI 4 SUKSES: Klaim palsu pada request.jwt.claims ditolak karena SQL role tetap authenticated.';
END $$;

-- --------------------------------------------------------------------
-- UJI 5: IZIN PEMBARUAN PROFIL TANPA PERUBAHAN PERAN
-- Ekspektasi: Pengguna non-admin dapat memperbarui full_name dan bio miliknya;
--             Jumlah baris yang ter-update tepat 1 baris.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_user_uid uuid := gen_random_uuid();
  v_updated_rows int;
  v_name_res text;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (v_user_uid, 'profile_edit@example.invalid', '{"full_name": "Nama Awal"}'::jsonb, '{}'::jsonb);

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_user_uid::text, 'role', 'authenticated')::text, true);

  UPDATE public.users
  SET full_name = 'Nama Baru Valid',
      bio = 'Bio Siswa'
  WHERE id = v_user_uid;
  GET DIAGNOSTICS v_updated_rows = ROW_COUNT;

  RESET ROLE;

  IF v_updated_rows IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Jumlah baris pembaruan profil bukan 1 (diperbarui: %)', v_updated_rows
      USING ERRCODE = 'P0001';
  END IF;

  SELECT full_name INTO v_name_res FROM public.users WHERE id = v_user_uid;
  IF v_name_res IS DISTINCT FROM 'Nama Baru Valid' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Nama profil tidak terbarui (nama: %)', v_name_res
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE 'UJI 5 SUKSES: Pembaruan profil non-role berhasil dijalankan (1 baris terdampak).';
END $$;

-- --------------------------------------------------------------------
-- UJI 6: IDEMPOTENSI ensure_marketing_profile()
-- Ekspektasi: Panggilan kedua tidak menimpa status/notes pada marketing_leads
--             dan mengembalikan peran yang sesuai.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_buyer_uid uuid := gen_random_uuid();
  v_role_return text;
  v_lead_rec record;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (v_buyer_uid, 'ensure_test@example.invalid', '{"full_name": "Ensure Buyer"}'::jsonb, '{}'::jsonb);

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_buyer_uid::text, 'role', 'authenticated')::text, true);

  -- Panggilan 1
  v_role_return := public.ensure_marketing_profile();
  IF v_role_return IS DISTINCT FROM 'guest' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: ensure_marketing_profile tidak mengembalikan guest untuk calon pembeli (kembalian: %)', v_role_return
      USING ERRCODE = 'P0001';
  END IF;

  RESET ROLE;

  -- Admin menambahkan catatan khusus pada prospek ini
  UPDATE public.marketing_leads
  SET status = 'contacted',
      notes = 'Catatan negosiasi khusus'
  WHERE email = 'ensure_test@example.invalid';

  -- Panggilan 2 oleh pembeli saat login kembali
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_buyer_uid::text, 'role', 'authenticated')::text, true);

  v_role_return := public.ensure_marketing_profile();

  RESET ROLE;

  SELECT * INTO v_lead_rec FROM public.marketing_leads WHERE email = 'ensure_test@example.invalid';
  IF v_lead_rec.status IS DISTINCT FROM 'contacted' OR v_lead_rec.notes IS DISTINCT FROM 'Catatan negosiasi khusus' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Idempotensi ensure_marketing_profile mereset status atau catatan CRM lead!'
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE 'UJI 6 SUKSES: Idempotensi ensure_marketing_profile() mempertahankan status dan catatan CRM.';
END $$;

-- --------------------------------------------------------------------
-- UJI 7: PROMOSI PERAN SAH OLEH PERAN DATABASE TEPERCAYA (service_role)
-- Ekspektasi: Eksekusi dengan SQL role service_role berhasil mengubah role ke 'siswa'.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_student_uid uuid := gen_random_uuid();
  v_role_res public.user_role;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
  VALUES (v_student_uid, 'student_promo@example.invalid', '{"full_name": "Student Promo"}'::jsonb, '{}'::jsonb);

  -- Simulasikan background worker / backend server dengan service_role
  SET LOCAL ROLE service_role;

  UPDATE public.users
  SET role = 'siswa'::public.user_role
  WHERE id = v_student_uid;

  RESET ROLE;

  SELECT role INTO v_role_res FROM public.users WHERE id = v_student_uid;
  IF v_role_res IS DISTINCT FROM 'siswa'::public.user_role THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Pembaruan peran sah oleh service_role gagal diterapkan (role: %)!', v_role_res
      USING ERRCODE = 'P0001';
  END IF;

  RAISE NOTICE 'UJI 7 SUKSES: Peran database tepercaya (service_role) berhasil menetapkan peran siswa.';
END $$;

-- --------------------------------------------------------------------
-- UJI 8: auth.uid() NULL BUKAN IZIN UNTUK MEMBERI ROLE
-- Guard BEFORE INSERT harus menolak lebih awal dengan pesan spesifiknya;
-- penolakan RLS generik saja tidak dianggap lulus untuk uji guard ini.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_state text;
  v_message text;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);

  BEGIN
    INSERT INTO public.users (id, email, full_name, role)
    VALUES (gen_random_uuid(), 'missing_uid@example.invalid', 'Missing UID', 'admin');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_message = MESSAGE_TEXT;
  END;
  RESET ROLE;

  IF v_state IS DISTINCT FROM '42501'
     OR v_message IS DISTINCT FROM 'Akses ditolak: Pendaftaran pengguna baru tidak boleh menetapkan peran' THEN
    RAISE EXCEPTION 'REGRESI GAGAL: Guard tanpa UID tidak menolak INSERT role (state: %, pesan: %).', v_state, v_message;
  END IF;
END $$;

-- Hasil ini hanya tercapai jika semua assertion di atas selesai tanpa error.
SELECT 'PASS'::text AS status, 8 AS skenario_database_internal;

-- --------------------------------------------------------------------
-- BATALKAN SELURUH PERUBAHAN TRANSAKSI (ROLLBACK ATOMIK)
-- Tidak ada fixture yang disimpan apabila transaksi dibatalkan.
-- --------------------------------------------------------------------
ROLLBACK;
