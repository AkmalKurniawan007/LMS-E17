-- ====================================================================
-- STAGING CONSOLIDATED SECURITY FIXTURE (OFFLINE DRAFT)
-- ====================================================================
-- DRAFT TERENCANA / OFFLINE SAJA - BUKAN UNTUK DIEKSEKUSI OTOMATIS.
-- EKSEKUSI NYATA PADA e17course-staging MEMERLUKAN OTORISASI TERPISAH,
-- REVIEW METADATA/OUTBOUND, DAN VERIFIKASI IDENTITAS PROYEK SECARA MANUAL.
--
-- ATURAN INTEGRITAS DAN KEAMANAN TRANSAKSI TERTUTUP:
-- 1. Transaksi Tertutup Tunggal: Diawali BEGIN; dan diakhiri ROLLBACK;
--    MUTLAK NOL PERNYATAAN SIMPAN PERMANEN (ZERO COMMITS) di seluruh berkas ini.
-- 2. DILARANG menonaktifkan trigger skema, mode replikasi database,
--    atau pelonggaran izin / policy RLS.
-- 3. Fail-Closed Staging Precheck: Seluruh 17 tabel staging operasional
--    wajib memiliki 0 baris sebelum seeding. Jangan hapus data untuk memaksa fixture!
-- 4. Precheck Metadata: Memverifikasi keberadaan seluruh artefak skema draf 000004-000012.
-- 5. Seeding Deterministik: Seluruh entitas dan aktor fiktif disemai sesuai
--    manifest docs/audit/security_fixture_plan.json.
-- 6. Isolasi Skenario (SAVEPOINT ... ROLLBACK TO SAVEPOINT):
--    Seluruh skenario SQL diisolasi dengan savepoint independen sehingga
--    mutasi skenario tidak mencemari baseline deterministik.
-- 7. 5 Skenario BLOCKED_SETUP didokumentasikan secara terstruktur dengan alasan
--    pemblokiran persis sesuai manifest dan tidak melakukan bypass skema.
-- 8. Verifikasi Privileged Final: Seluruh hitungan baris diverifikasi sebelum ROLLBACK final.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 1. PRECHECK STAGING BERSIH (FAIL-CLOSED)
-- Seluruh 17 tabel operasional dari staging_table_inventory wajib kosong.
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
  v_cnt bigint;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'auth.users',
    'public.users',
    'public.programs',
    'public.marketing_programs',
    'public.batches',
    'public.marketing_program_tiers',
    'public.checkout_orders',
    'public.video_access',
    'public.batch_mentors',
    'public.enrollments',
    'public.chat_rooms',
    'public.chat_participants',
    'public.messages',
    'public.certificates',
    'public.portfolio_publication_consents',
    'public.audit_logs',
    'public.marketing_leads'
  ] LOOP
    EXECUTE format('SELECT count(*) FROM %s', v_tbl) INTO v_cnt;
    IF v_cnt > 0 THEN
      RAISE EXCEPTION 'PRECHECK GAGAL: Staging tidak bersih. Tabel % memiliki % baris tak terduga. Jangan hapus data untuk memaksa fixture!', v_tbl, v_cnt
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END $$;

-- --------------------------------------------------------------------
-- 2. PRECHECK METADATA SKEMA MIGRASI DRAF 000004–000012
-- Memverifikasi artefak skema, fungsi, trigger, dan tabel draf 000004-000012.
-- --------------------------------------------------------------------
DO $$
BEGIN
  -- 000004: RPC confirm_checkout_order
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'confirm_checkout_order' AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: RPC confirm_checkout_order tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000005: Trigger guard_enrollment_mutation_trg pada enrollments
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'guard_enrollment_mutation_trg' AND tgrelid = 'public.enrollments'::regclass
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_enrollment_mutation_trg tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000006: Kolom tier pada enrollments, RPC set_enrollment_tier, trigger tier
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'enrollments' AND column_name = 'tier'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom enrollments.tier tidak ditemukan' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'set_enrollment_tier' AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: RPC set_enrollment_tier tidak ditemukan' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'guard_enrollment_tier_required_trg' AND tgrelid = 'public.enrollments'::regclass
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_enrollment_tier_required_trg tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000007: Trigger guard_batch_mentor_mutation_trg pada batch_mentors
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'guard_batch_mentor_mutation_trg' AND tgrelid = 'public.batch_mentors'::regclass
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_batch_mentor_mutation_trg tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000008: Helper app_is_assigned_mentor
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'app_is_assigned_mentor' AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper app_is_assigned_mentor tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000009: RPC get_or_create_direct_chat_room & trigger identity chat_participants
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'get_or_create_direct_chat_room' AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: RPC get_or_create_direct_chat_room tidak ditemukan' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'guard_chat_participant_immutable_identity_trg' AND tgrelid = 'public.chat_participants'::regclass
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_chat_participant_immutable_identity_trg tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000010: Helper app_can_access_chat_room
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'app_can_access_chat_room' AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper app_can_access_chat_room tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000011: Trigger guard_certificate_mutation_trg pada certificates
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'guard_certificate_mutation_trg' AND tgrelid = 'public.certificates'::regclass
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_certificate_mutation_trg tidak ditemukan' USING ERRCODE = '55000';
  END IF;

  -- 000012: Tabel portfolio_publication_consents, RPC opt-in, RPC suspension, trigger users
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE relname = 'portfolio_publication_consents' AND relnamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel portfolio_publication_consents tidak ditemukan' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'set_my_portfolio_publication_opt_in' AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: RPC set_my_portfolio_publication_opt_in tidak ditemukan' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE proname = 'set_portfolio_publication_suspension' AND pronamespace = 'public'::regnamespace
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: RPC set_portfolio_publication_suspension tidak ditemukan' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'guard_users_portfolio_moderation_trg' AND tgrelid = 'public.users'::regclass
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_users_portfolio_moderation_trg tidak ditemukan' USING ERRCODE = '55000';
  END IF;
END $$;

-- --------------------------------------------------------------------
-- 3. SEEDING DML DETERMINISTIK
-- Disemai secara privileged (konteks superuser/postgres tepercaya).
-- Seluruh data fiktif deterministik berawalan UUID 70000000-... dan @example.invalid.
-- --------------------------------------------------------------------

-- 3.1 Auth Users (9 Aktor Fiktif)
INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data) VALUES
  ('70000000-0000-0000-0001-000000000001', 'fixture_admin@example.invalid', jsonb_build_object('full_name', 'Fixture Administrator'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000002', 'fixture_mentor_assigned@example.invalid', jsonb_build_object('full_name', 'Fixture Mentor Assigned'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000003', 'fixture_mentor_unassigned@example.invalid', jsonb_build_object('full_name', 'Fixture Mentor Unassigned'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000004', 'fixture_student_a@example.invalid', jsonb_build_object('full_name', 'Fixture Student A Active'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000005', 'fixture_student_b@example.invalid', jsonb_build_object('full_name', 'Fixture Student B Other Batch'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000006', 'fixture_student_inactive@example.invalid', jsonb_build_object('full_name', 'Fixture Student Inactive'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000007', 'fixture_buyer_role_null@example.invalid', jsonb_build_object('full_name', 'Fixture Buyer Role NULL'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000008', 'fixture_student_suspended@example.invalid', jsonb_build_object('full_name', 'Fixture Student Suspended'), '{}'::jsonb),
  ('70000000-0000-0000-0001-000000000009', 'fixture_student_legacy@example.invalid', jsonb_build_object('full_name', 'Fixture Student Legacy NULL'), '{}'::jsonb);

-- 3.2 Public Users (9 Profil Fiktif)
INSERT INTO public.users (id, email, full_name, role, username, portfolio_status) VALUES
  ('70000000-0000-0000-0001-000000000001', 'fixture_admin@example.invalid', 'Fixture Administrator', 'admin'::public.user_role, 'admin-fixture', true),
  ('70000000-0000-0000-0001-000000000002', 'fixture_mentor_assigned@example.invalid', 'Fixture Mentor Assigned', 'mentor'::public.user_role, 'mentor-assigned', true),
  ('70000000-0000-0000-0001-000000000003', 'fixture_mentor_unassigned@example.invalid', 'Fixture Mentor Unassigned', 'mentor'::public.user_role, 'mentor-unassigned', true),
  ('70000000-0000-0000-0001-000000000004', 'fixture_student_a@example.invalid', 'Fixture Student A Active', 'siswa'::public.user_role, 'student-a-active', true),
  ('70000000-0000-0000-0001-000000000005', 'fixture_student_b@example.invalid', 'Fixture Student B Other Batch', 'siswa'::public.user_role, 'student-b-other', true),
  ('70000000-0000-0000-0001-000000000006', 'fixture_student_inactive@example.invalid', 'Fixture Student Inactive', 'siswa'::public.user_role, 'student-inactive', true),
  ('70000000-0000-0000-0001-000000000007', 'fixture_buyer_role_null@example.invalid', 'Fixture Buyer Role NULL', NULL, 'buyer-role-null', true),
  ('70000000-0000-0000-0001-000000000008', 'fixture_student_suspended@example.invalid', 'Fixture Student Suspended', 'siswa'::public.user_role, 'student-suspended', false),
  ('70000000-0000-0000-0001-000000000009', 'fixture_student_legacy@example.invalid', 'Fixture Student Legacy NULL', 'siswa'::public.user_role, 'student-legacy-null', NULL)
ON CONFLICT (id) DO UPDATE SET
  email = EXCLUDED.email,
  full_name = EXCLUDED.full_name,
  role = EXCLUDED.role,
  username = EXCLUDED.username,
  portfolio_status = EXCLUDED.portfolio_status;

-- 3.3 Programs LMS (2 Program)
INSERT INTO public.programs (id, name, description, is_active) VALUES
  ('70000000-0000-0000-0002-000000000001', 'Fullstack Web Development', 'LMS core track for fullstack web engineering', true),
  ('70000000-0000-0000-0002-000000000002', 'Cloud Infrastructure & DevOps', 'LMS core track for cloud architecture and DevOps', true);

-- 3.4 Marketing Programs (2 Program Komersial)
INSERT INTO public.marketing_programs (id, slug, name, short_name, description, is_active, lms_program_id) VALUES
  ('70000000-0000-0000-0003-000000000001', 'fullstack-engineering', 'Fullstack Engineering Masterclass', 'FSE', 'Commercial marketing program for fullstack engineering', true, '70000000-0000-0000-0002-000000000001'),
  ('70000000-0000-0000-0003-000000000002', 'cloud-devops', 'Cloud & DevOps Architecture', 'CDE', 'Commercial marketing program for cloud and DevOps', true, '70000000-0000-0000-0002-000000000002');

-- 3.5 Batches LMS (2 Batch)
INSERT INTO public.batches (id, program_id, name, status, start_date, end_date, timezone) VALUES
  ('70000000-0000-0000-0004-000000000011', '70000000-0000-0000-0002-000000000001', 'Fullstack Batch 101', 'sedang_berjalan', '2026-10-01', '2026-12-31', 'WIB'),
  ('70000000-0000-0000-0004-000000000012', '70000000-0000-0000-0002-000000000002', 'Cloud Batch 201', 'sedang_berjalan', '2026-10-15', '2027-01-15', 'WIB');

-- 3.6 Marketing Program Tiers (3 Tier Katalog)
INSERT INTO public.marketing_program_tiers (id, program_id, tier_type, label, price, is_active) VALUES
  ('70000000-0000-0000-0005-000000000001', '70000000-0000-0000-0003-000000000001', 'junior', 'Junior Video Access', 250000, true),
  ('70000000-0000-0000-0005-000000000002', '70000000-0000-0000-0003-000000000001', 'expert', 'Expert Class Access', 750000, true),
  ('70000000-0000-0000-0005-000000000003', '70000000-0000-0000-0003-000000000001', 'complete', 'Complete Bootcamp Intensive', 1500000, true);

-- 3.7 Checkout Orders (3 Pesanan)
INSERT INTO public.checkout_orders (id, user_id, program_id, program_name, tier_type, tier_label, amount, payment_method, status, access_granted, payment_proof_url) VALUES
  ('70000000-0000-0000-0006-000000000001', '70000000-0000-0000-0001-000000000007', '70000000-0000-0000-0003-000000000001', 'Fullstack Engineering Masterclass', 'junior', 'Junior Video Access', 250000, 'transfer', 'confirmed', true, 'https://example.invalid/proofs/proof-0001.jpg'),
  ('70000000-0000-0000-0006-000000000002', '70000000-0000-0000-0001-000000000004', '70000000-0000-0000-0003-000000000001', 'Fullstack Engineering Masterclass', 'expert', 'Expert Class Access', 750000, 'transfer', 'confirmed', true, 'https://example.invalid/proofs/proof-0002.jpg'),
  ('70000000-0000-0000-0006-000000000003', '70000000-0000-0000-0001-000000000004', '70000000-0000-0000-0003-000000000001', 'Fullstack Engineering Masterclass', 'expert', 'Expert Class Access', 750000, 'transfer', 'pending', false, 'https://example.invalid/proofs/proof-0003.jpg');

-- 3.8 Video Access Grants (1 Hak Akses Video Mandiri)
INSERT INTO public.video_access (id, user_id, program_id, tier, order_id, granted_by, is_active, notes) VALUES
  ('70000000-0000-0000-0007-000000000001', '70000000-0000-0000-0001-000000000007', '70000000-0000-0000-0003-000000000001', 'junior', '70000000-0000-0000-0006-000000000001', '70000000-0000-0000-0001-000000000001', true, 'Independent video access grant without LMS role escalation');

-- 3.9 Batch Mentors (1 Penugasan Mentor)
INSERT INTO public.batch_mentors (batch_id, mentor_id) VALUES
  ('70000000-0000-0000-0004-000000000011', '70000000-0000-0000-0001-000000000002');

-- 3.10 Enrollments (4 Pendaftaran Kelas Bertier Eksplisit)
INSERT INTO public.enrollments (id, user_id, batch_id, status, tier, enrollment_source, checkout_order_id) VALUES
  ('70000000-0000-0000-0009-000000000001', '70000000-0000-0000-0001-000000000004', '70000000-0000-0000-0004-000000000011', 'aktif'::public.enrollment_status, 'expert', 'web_checkout', '70000000-0000-0000-0006-000000000002'),
  ('70000000-0000-0000-0009-000000000002', '70000000-0000-0000-0001-000000000005', '70000000-0000-0000-0004-000000000012', 'aktif'::public.enrollment_status, 'complete', 'manual_admin', NULL),
  ('70000000-0000-0000-0009-000000000003', '70000000-0000-0000-0001-000000000006', '70000000-0000-0000-0004-000000000011', 'nonaktif'::public.enrollment_status, 'bootcamp', 'manual_admin', NULL),
  ('70000000-0000-0000-0009-000000000004', '70000000-0000-0000-0001-000000000008', '70000000-0000-0000-0004-000000000011', 'aktif'::public.enrollment_status, 'bootcamp', 'manual_admin', NULL);

-- 3.11 Chat Rooms (3 Ruang Obrolan)
INSERT INTO public.chat_rooms (id, type, name, batch_id, created_at) VALUES
  ('70000000-0000-0000-0010-000000000001', 'direct'::public.chat_room_type, NULL, NULL, '2026-10-10T10:00:00Z'),
  ('70000000-0000-0000-0010-000000000002', 'direct'::public.chat_room_type, NULL, NULL, '2026-10-10T10:30:00Z'),
  ('70000000-0000-0000-0010-000000000011', 'group'::public.chat_room_type, 'Diskusi Batch 101', '70000000-0000-0000-0004-000000000011', '2026-10-01T08:00:00Z');

-- 3.12 Chat Participants (7 Partisipan)
INSERT INTO public.chat_participants (room_id, user_id, joined_at, last_read_at) VALUES
  ('70000000-0000-0000-0010-000000000001', '70000000-0000-0000-0001-000000000004', '2026-10-10T10:00:00Z', '2026-10-10T10:05:00Z'),
  ('70000000-0000-0000-0010-000000000001', '70000000-0000-0000-0001-000000000002', '2026-10-10T10:00:00Z', '2026-10-10T10:06:00Z'),
  ('70000000-0000-0000-0010-000000000002', '70000000-0000-0000-0001-000000000006', '2026-10-10T10:30:00Z', '2026-10-10T10:35:00Z'),
  ('70000000-0000-0000-0010-000000000002', '70000000-0000-0000-0001-000000000002', '2026-10-10T10:30:00Z', '2026-10-10T10:36:00Z'),
  ('70000000-0000-0000-0010-000000000011', '70000000-0000-0000-0001-000000000004', '2026-10-01T08:00:00Z', '2026-10-01T08:10:00Z'),
  ('70000000-0000-0000-0010-000000000011', '70000000-0000-0000-0001-000000000006', '2026-10-01T08:00:00Z', '2026-10-01T08:10:00Z'),
  ('70000000-0000-0000-0010-000000000011', '70000000-0000-0000-0001-000000000002', '2026-10-01T08:00:00Z', '2026-10-01T08:15:00Z');

-- 3.13 Chat Messages (3 Pesanan/Pesan Obrolan)
INSERT INTO public.messages (id, room_id, sender_id, content, created_at) VALUES
  ('70000000-0000-0000-0012-000000000001', '70000000-0000-0000-0010-000000000001', '70000000-0000-0000-0001-000000000004', 'Halo mentor, mohon arahan modul 2.', '2026-10-10T10:01:00Z'),
  ('70000000-0000-0000-0012-000000000002', '70000000-0000-0000-0010-000000000002', '70000000-0000-0000-0001-000000000006', 'Pesan historis modul 1 saat pendaftaran masih aktif.', '2026-10-10T10:31:00Z'),
  ('70000000-0000-0000-0012-000000000011', '70000000-0000-0000-0010-000000000011', '70000000-0000-0000-0001-000000000002', 'Selamat datang di ruang diskusi Batch 101.', '2026-10-01T08:05:00Z');

-- 3.14 Certificates (2 Sertifikat)
INSERT INTO public.certificates (id, enrollment_id, certificate_number, verification_code, pdf_url, issued_at, status, revoked_at, revoked_by, revoked_reason) VALUES
  ('70000000-0000-0000-0013-000000000001', '70000000-0000-0000-0009-000000000001', 'CERT-2026-FSE-0001', 'VCODE-FSE-70001', 'https://example.invalid/certificates/cert-0001.pdf', '2026-10-20T10:00:00Z', 'valid', NULL, NULL, NULL),
  ('70000000-0000-0000-0013-000000000002', '70000000-0000-0000-0009-000000000003', 'CERT-2026-FSE-0002', 'VCODE-FSE-70002', 'https://example.invalid/certificates/cert-0002.pdf', '2026-09-15T08:30:00Z', 'revoked', '2026-10-01T12:00:00Z', '70000000-0000-0000-0001-000000000001', 'Sertifikat dicabut karena status nonaktif dan pelanggaran kode etik akademik');

-- 3.15 Portfolio Publication Consents (4 Persetujuan Portofolio)
INSERT INTO public.portfolio_publication_consents (user_id, owner_opt_in, consented_at, withdrawn_at, consent_version, updated_at) VALUES
  ('70000000-0000-0000-0001-000000000004', true, '2026-10-21T09:00:00Z', NULL, 'portfolio-public-v1', '2026-10-21T09:00:00Z'),
  ('70000000-0000-0000-0001-000000000005', false, '2026-10-18T14:00:00Z', '2026-10-22T11:00:00Z', 'portfolio-public-v1', '2026-10-22T11:00:00Z'),
  ('70000000-0000-0000-0001-000000000008', true, '2026-10-20T12:00:00Z', NULL, 'portfolio-public-v1', '2026-10-20T12:00:00Z'),
  ('70000000-0000-0000-0001-000000000006', false, NULL, '2026-10-22T11:00:00Z', NULL, '2026-10-22T11:00:00Z');

-- ====================================================================
-- 4. IMPLEMENTASI SKENARIO KEAMANAN DATABASE (SQL LAYER)
-- Seluruh skenario diisolasi ketat dengan SAVEPOINT ... ROLLBACK TO SAVEPOINT.
-- ====================================================================

-- --------------------------------------------------------------------
-- SCEN-000004-01: Authenticated buyer attempts direct table INSERT to checkout_orders; fails closed with 42501
-- Target: public.checkout_orders | Op: INSERT | Actor: authenticated (actor_buyer_role_null)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: REVOKE INSERT on public.checkout_orders from authenticated (000004:30-31)
-- --------------------------------------------------------------------
SAVEPOINT scen_000004_01;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.checkout_orders) <> 3 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000004-01 count checkout_orders bukan 3' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000007","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.checkout_orders (id, user_id, program_id, program_name, tier_type, tier_label, amount)
    VALUES ('70000000-0000-0000-0006-000000000099', '70000000-0000-0000-0001-000000000007', '70000000-0000-0000-0003-000000000001', 'Fullstack Engineering Masterclass', 'junior', 'Junior Video Access', 250000);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000004-01 INSERT buyer tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.checkout_orders) <> 3 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000004-01 count checkout_orders bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000004_01;

-- --------------------------------------------------------------------
-- SCEN-000004-02: Authenticated buyer attempts direct table UPDATE to alter own order amount; fails closed with 42501
-- Target: public.checkout_orders | Op: UPDATE | Actor: authenticated (actor_buyer_role_null)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: REVOKE UPDATE on public.checkout_orders from authenticated (000004:30-31)
-- --------------------------------------------------------------------
SAVEPOINT scen_000004_02;
DO $$
BEGIN
  IF (SELECT amount FROM public.checkout_orders WHERE id = '70000000-0000-0000-0006-000000000001') <> 250000 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000004-02 order 1 amount bukan 250000' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000007","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    UPDATE public.checkout_orders SET amount = 10000 WHERE id = '70000000-0000-0000-0006-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000004-02 UPDATE buyer tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT amount FROM public.checkout_orders WHERE id = '70000000-0000-0000-0006-000000000001') <> 250000 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000004-02 order 1 amount berubah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000004_02;

-- --------------------------------------------------------------------
-- SCEN-000004-03: Buyer queries checkout_orders with orders_user_read_own policy isolation; sees own order only
-- Target: public.checkout_orders | Op: SELECT | Actor: authenticated (actor_buyer_role_null)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_own_only
-- Authority: Policy orders_user_read_own USING (auth.uid() = user_id) (01_public_schema_baseline.sql:3845-3850)
-- --------------------------------------------------------------------
SAVEPOINT scen_000004_03;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.checkout_orders) <> 3 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000004-03 total orders bukan 3' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000007","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
  v_id uuid;
BEGIN
  SELECT count(*), max(id) INTO v_cnt, v_id FROM public.checkout_orders;
  IF v_cnt <> 1 OR v_id <> '70000000-0000-0000-0006-000000000001'::uuid THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000004-03 SELECT buyer menghasilkan % baris (id: %)', v_cnt, v_id USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000004_03;

-- --------------------------------------------------------------------
-- SCEN-000004-04: Admin invokes confirm_checkout_order on pending order with valid payment proof and matching batch; confirms order and reuses enrollment
-- Target: public.confirm_checkout_order | Op: EXECUTE | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_with_receipt
-- Authority: confirm_checkout_order admin check, row locking FOR UPDATE, and program mapping validation (01_public_schema_baseline.sql:274-335)
-- --------------------------------------------------------------------
SAVEPOINT scen_000004_04;
DO $$
DECLARE
  v_st text;
  v_ag boolean;
BEGIN
  SELECT status, access_granted INTO v_st, v_ag FROM public.checkout_orders WHERE id = '70000000-0000-0000-0006-000000000003';
  IF v_st <> 'pending' OR v_ag IS NOT FALSE THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000004-04 order 3 bukan pending/false' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_ret uuid;
BEGIN
  v_ret := public.confirm_checkout_order(
    '70000000-0000-0000-0006-000000000003'::uuid,
    '70000000-0000-0000-0004-000000000011'::uuid,
    'Verifikasi pembayaran transfer valid',
    '2027-10-23T10:00:00Z'::timestamptz
  );
  IF v_ret <> '70000000-0000-0000-0009-000000000001'::uuid THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000004-04 returned_uuid mismatch: %', v_ret USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
DECLARE
  v_st text;
  v_ag boolean;
  v_tier text;
BEGIN
  SELECT status, access_granted INTO v_st, v_ag FROM public.checkout_orders WHERE id = '70000000-0000-0000-0006-000000000003';
  SELECT tier INTO v_tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001';
  IF v_st <> 'confirmed' OR v_ag IS NOT TRUE OR v_tier <> 'expert' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000004-04 konfirmasi order gagal (st: %, ag: %, tier: %)', v_st, v_ag, v_tier USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000004_04;

-- --------------------------------------------------------------------
-- SCEN-000005-01: Authenticated student attempts direct table INSERT to enrollments; rejected by trigger guard 42501
-- Target: public.enrollments | Op: INSERT | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501_via_trigger
-- Authority: BEFORE trigger guard_enrollment_mutation_trg raises 42501 for non-admin (000005:45-55)
-- --------------------------------------------------------------------
SAVEPOINT scen_000005_01;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.enrollments) <> 4 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000005-01 enrollments count bukan 4' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.enrollments (id, user_id, batch_id, status, tier, enrollment_source)
    VALUES ('70000000-0000-0000-0009-000000000099', '70000000-0000-0000-0001-000000000004', '70000000-0000-0000-0004-000000000012', 'aktif', 'expert', 'manual_admin');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000005-01 INSERT enrollment oleh siswa tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.enrollments) <> 4 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000005-01 enrollments count bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000005_01;

-- --------------------------------------------------------------------
-- SCEN-000005-02: Authenticated mentor attempts direct table UPDATE on enrollments; yields 0 rows under RLS
-- Target: public.enrollments | Op: UPDATE | Actor: authenticated (actor_assigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows_or_42501
-- Authority: RLS policy enrollments_admin_update restricts mutations to app_is_admin (000005:32-35)
-- --------------------------------------------------------------------
SAVEPOINT scen_000005_02;
DO $$
BEGIN
  IF (SELECT status FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') <> 'aktif' THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000005-02 enrollment status bukan aktif' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000002","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint := 0;
  v_denied boolean := false;
BEGIN
  BEGIN
    UPDATE public.enrollments SET final_grade = 100 WHERE id = '70000000-0000-0000-0009-000000000001';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
    v_rows := 0;
  END;
  IF NOT v_denied AND v_rows > 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000005-02 UPDATE enrollment oleh mentor mengubah % baris', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT status FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') <> 'aktif' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000005-02 enrollment status berubah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000005_02;

-- --------------------------------------------------------------------
-- SCEN-000005-03: Authenticated mentor attempts direct table DELETE on enrollments; yields 0 rows under RLS
-- Target: public.enrollments | Op: DELETE | Actor: authenticated (actor_assigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows_or_42501
-- Authority: RLS policy enrollments_admin_delete restricts DELETE to app_is_admin (000005:36-39)
-- --------------------------------------------------------------------
SAVEPOINT scen_000005_03;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000005-03 enrollment 1 tidak ada' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000002","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint := 0;
  v_denied boolean := false;
BEGIN
  BEGIN
    DELETE FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
    v_rows := 0;
  END;
  IF NOT v_denied AND v_rows > 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000005-03 DELETE enrollment oleh mentor menghapus % baris', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000005-03 enrollment 1 terhapus' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000005_03;

-- --------------------------------------------------------------------
-- SCEN-000005-04: Admin session performs explicit enrollment INSERT with valid tier; allowed
-- Target: public.enrollments | Op: INSERT | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed
-- Authority: Policy enrollments_admin_insert and trigger guard allow admin (000005:27-31)
-- --------------------------------------------------------------------
SAVEPOINT scen_000005_04;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.enrollments (id, user_id, batch_id, status, tier, enrollment_source)
  VALUES ('70000000-0000-0000-0009-000000000005', '70000000-0000-0000-0001-000000000005', '70000000-0000-0000-0004-000000000011', 'aktif', 'expert', 'manual_admin');
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
DECLARE
  v_tier text;
BEGIN
  SELECT tier INTO v_tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000005';
  IF v_tier <> 'expert' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000005-04 tier bukan expert (%)', v_tier USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000005_04;

-- --------------------------------------------------------------------
-- SCEN-000005-05: Admin session performs enrollment UPDATE to change attendance percentage; allowed
-- Target: public.enrollments | Op: UPDATE | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed
-- Authority: Policy enrollments_admin_update allows admin mutations (000005:32-35)
-- --------------------------------------------------------------------
SAVEPOINT scen_000005_05;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint;
BEGIN
  UPDATE public.enrollments SET attendance_percentage = 95.5 WHERE id = '70000000-0000-0000-0009-000000000001';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000005-05 UPDATE admin mengubah % baris (ekspektasi 1)', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001' AND attendance_percentage = 95.5) THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000005-05 attendance_percentage tidak berubah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000005_05;

-- --------------------------------------------------------------------
-- SCEN-000005-06: Admin session deletes noncert-bearing enrollment row 70000000-0000-0000-0009-000000000004; allowed without FK error
-- Target: public.enrollments | Op: DELETE | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed
-- Authority: Policy enrollments_admin_delete allows admin delete (000005:36-39)
-- --------------------------------------------------------------------
SAVEPOINT scen_000005_06;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint;
BEGIN
  DELETE FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000004';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000005-06 DELETE admin menghapus % baris (ekspektasi 1)', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000004') THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000005-06 enrollment 4 masih ada' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000005_06;

-- --------------------------------------------------------------------
-- SCEN-000006-01: Admin inserts enrollment with explicit valid tier ('expert'); allowed
-- Target: public.enrollments | Op: INSERT | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed
-- Authority: Trigger guard_enrollment_tier_required_trg permits valid explicit tier (000006:48-59)
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_01;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.enrollments (id, user_id, batch_id, status, tier, enrollment_source)
  VALUES ('70000000-0000-0000-0009-000000000006', '70000000-0000-0000-0001-000000000004', '70000000-0000-0000-0004-000000000012', 'aktif', 'expert', 'manual_admin');
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
DECLARE
  v_tier text;
BEGIN
  SELECT tier INTO v_tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000006';
  IF v_tier <> 'expert' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000006-01 tier bukan expert (%)', v_tier USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000006_01;

-- --------------------------------------------------------------------
-- SCEN-000006-02: Admin attempts to insert enrollment with missing tier (NULL); rejected with 23514
-- Target: public.enrollments | Op: INSERT | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_23514
-- Authority: guard_enrollment_tier_required_trg TG_OP='INSERT' AND NEW.tier IS NULL raises 23514 (000006:54-56)
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_02;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.enrollments (id, user_id, batch_id, status, tier, enrollment_source)
    VALUES ('70000000-0000-0000-0009-000000000007', '70000000-0000-0000-0001-000000000004', '70000000-0000-0000-0004-000000000012', 'aktif', NULL, 'manual_admin');
  EXCEPTION WHEN check_violation THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000006-02 INSERT NULL tier tidak ditolak 23514' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000007') THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000006-02 enrollment dengan NULL tier terbentuk' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000006_02;

-- --------------------------------------------------------------------
-- SCEN-000006-03: Admin attempts to clear verified enrollment tier from 'expert' to NULL; rejected with 23514
-- Target: public.enrollments | Op: UPDATE | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_23514
-- Authority: guard_enrollment_tier_required_trg OLD.tier IS NOT NULL AND NEW.tier IS NULL raises 23514 (000006:56-58)
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_03;
DO $$
BEGIN
  IF (SELECT tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') <> 'expert' THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000006-03 tier awal bukan expert' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    UPDATE public.enrollments SET tier = NULL WHERE id = '70000000-0000-0000-0009-000000000001';
  EXCEPTION WHEN check_violation THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000006-03 UPDATE tier ke NULL tidak ditolak 23514' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') <> 'expert' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000006-03 tier berubah dari expert' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000006_03;

-- --------------------------------------------------------------------
-- SCEN-000006-04: Non-admin student attempts to invoke set_enrollment_tier RPC; rejected with 42501
-- Target: public.set_enrollment_tier | Op: EXECUTE | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: RPC set_enrollment_tier verifies caller is admin and raises 42501 (000006:78-81)
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_04;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
  v_res jsonb;
BEGIN
  BEGIN
    v_res := public.set_enrollment_tier('70000000-0000-0000-0009-000000000001'::uuid, 'bootcamp');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000006-04 set_enrollment_tier oleh siswa tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') <> 'expert' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000006-04 tier berubah dari expert' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000006_04;

-- --------------------------------------------------------------------
-- SCEN-000006-05: Buyer role NULL attempts to invoke set_enrollment_tier RPC; rejected with 42501
-- Target: public.set_enrollment_tier | Op: EXECUTE | Actor: authenticated (actor_buyer_role_null)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: RPC set_enrollment_tier verifies caller is admin and raises 42501 (000006:78-81)
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_05;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000007","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
  v_res jsonb;
BEGIN
  BEGIN
    v_res := public.set_enrollment_tier('70000000-0000-0000-0009-000000000001'::uuid, 'bootcamp');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000006-05 set_enrollment_tier oleh buyer role NULL tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') <> 'expert' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000006-05 tier berubah dari expert' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000006_05;

-- --------------------------------------------------------------------
-- SCEN-000006-06: True anonymous unauthenticated caller attempts to invoke set_enrollment_tier RPC; rejected with 42501
-- Target: public.set_enrollment_tier | Op: EXECUTE | Actor: anonymous (None)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: REVOKE EXECUTE on set_enrollment_tier from anon and auth.uid() check (000006:78,107)
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_06;
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';
DO $$
DECLARE
  v_denied boolean := false;
  v_res jsonb;
BEGIN
  BEGIN
    v_res := public.set_enrollment_tier('70000000-0000-0000-0009-000000000001'::uuid, 'bootcamp');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000006-06 set_enrollment_tier oleh anon tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT tier FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000001') <> 'expert' THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000006-06 tier berubah dari expert' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000006_06;

-- --------------------------------------------------------------------
-- SCEN-000006-07: Unrelated UPDATE on legacy NULL enrollment preserves NULL without tier promotion; BLOCKED_SETUP
-- Target: public.enrollments | Op: UPDATE | Actor: authenticated (actor_admin)
-- Status: BLOCKED_SETUP | Outcome: allowed_null_preserved
-- Authority: guard_enrollment_tier_required_trg preserves legacy NULL on unrelated updates (000006:59)
-- Blocked reason: Pre-000006 legacy NULL enrollment cannot be seeded under active 000006 guard without separate approved disposable setup procedure.
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_07;
-- BLOCKED_SETUP: Skenario ini diblokir dari eksekusi staging offline karena memerlukan
-- penyiapan baris pendaftaran warisan dengan tier NULL (pre-000006) yang tidak dapat disemai
-- di bawah trigger guard 000006 yang aktif tanpa prosedur disposable setup terpisah yang disetujui.
-- Dilarang mem-bypass guard skema (seperti menonaktifkan trigger skema atau replikasi).
-- Manifest blocked_reason: Pre-000006 legacy NULL enrollment cannot be seeded under active 000006 guard without separate approved disposable setup procedure.
ROLLBACK TO SAVEPOINT scen_000006_07;

-- --------------------------------------------------------------------
-- SCEN-000006-08: Admin calls set_enrollment_tier to promote legacy NULL enrollment to bootcamp with audit log; BLOCKED_SETUP
-- Target: public.set_enrollment_tier | Op: EXECUTE | Actor: authenticated (actor_admin)
-- Status: BLOCKED_SETUP | Outcome: allowed_audit_logged
-- Authority: set_enrollment_tier updates tier and inserts audit_logs row (000006:85-103)
-- Blocked reason: Depends on pre-000006 legacy NULL enrollment row that requires disposable pre-000006 setup.
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_08;
-- BLOCKED_SETUP: Bergantung pada baris pendaftaran warisan dengan tier NULL (pre-000006)
-- yang memerlukan disposable pre-000006 setup terpisah.
-- Manifest blocked_reason: Depends on pre-000006 legacy NULL enrollment row that requires disposable pre-000006 setup.
ROLLBACK TO SAVEPOINT scen_000006_08;

-- --------------------------------------------------------------------
-- SCEN-000006-09: Tier assignment transaction rolls back entirely if audit_logs insertion fails; BLOCKED_SETUP
-- Target: public.set_enrollment_tier | Op: EXECUTE | Actor: authenticated (actor_admin)
-- Status: BLOCKED_SETUP | Outcome: rollback_on_fault
-- Authority: Single transaction atomicity of tier update and audit insert (000006:73-105)
-- Blocked reason: Requires fault injection harness for audit_logs insertion failure that is not executable in read-only planning.
-- --------------------------------------------------------------------
SAVEPOINT scen_000006_09;
-- BLOCKED_SETUP: Memerlukan harness fault injection untuk simulasi kegagalan insersi audit_logs
-- guna memvalidasi atomic rollback transaksi tunggal, yang tidak dapat dieksekusi dalam rancangan offline.
-- Manifest blocked_reason: Requires fault injection harness for audit_logs insertion failure that is not executable in read-only planning.
ROLLBACK TO SAVEPOINT scen_000006_09;

-- --------------------------------------------------------------------
-- SCEN-000007-01: Non-admin mentor attempts direct INSERT into batch_mentors; rejected with 0 rows or 42501
-- Target: public.batch_mentors | Op: INSERT | Actor: authenticated (actor_assigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows_or_42501
-- Authority: RLS policy batch_mentors_admin_insert and guard_batch_mentor_mutation_trg (000007:44-55)
-- --------------------------------------------------------------------
SAVEPOINT scen_000007_01;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.batch_mentors) <> 1 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000007-01 batch_mentors count bukan 1' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000002","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint := 0;
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.batch_mentors (batch_id, mentor_id)
    VALUES ('70000000-0000-0000-0004-000000000012', '70000000-0000-0000-0001-000000000002');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
    v_rows := 0;
  END;
  IF NOT v_denied AND v_rows > 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000007-01 INSERT mentor penugasan mengubah % baris', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.batch_mentors) <> 1 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000007-01 batch_mentors bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000007_01;

-- --------------------------------------------------------------------
-- SCEN-000007-02: Non-admin mentor attempts direct DELETE on batch_mentors; rejected with 0 rows or 42501
-- Target: public.batch_mentors | Op: DELETE | Actor: authenticated (actor_assigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows_or_42501
-- Authority: RLS policy batch_mentors_admin_delete (000007:52-55)
-- --------------------------------------------------------------------
SAVEPOINT scen_000007_02;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.batch_mentors) <> 1 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000007-02 batch_mentors count bukan 1' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000002","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint := 0;
  v_denied boolean := false;
BEGIN
  BEGIN
    DELETE FROM public.batch_mentors
    WHERE batch_id = '70000000-0000-0000-0004-000000000011' AND mentor_id = '70000000-0000-0000-0001-000000000002';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
    v_rows := 0;
  END;
  IF NOT v_denied AND v_rows > 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000007-02 DELETE mentor penugasan menghapus % baris', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.batch_mentors) <> 1 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000007-02 batch_mentors berkurang' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000007_02;

-- --------------------------------------------------------------------
-- SCEN-000007-03: Admin session assigns mentor to batch via batch_mentors INSERT; allowed
-- Target: public.batch_mentors | Op: INSERT | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed
-- Authority: Policy batch_mentors_admin_insert allows admin (000007:44-47)
-- --------------------------------------------------------------------
SAVEPOINT scen_000007_03;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.batch_mentors (batch_id, mentor_id)
  VALUES ('70000000-0000-0000-0004-000000000012', '70000000-0000-0000-0001-000000000003');
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.batch_mentors) <> 2 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000007-03 batch_mentors bukan 2' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000007_03;

-- --------------------------------------------------------------------
-- SCEN-000007-04: Admin session unassigns mentor from batch via batch_mentors DELETE; allowed
-- Target: public.batch_mentors | Op: DELETE | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed
-- Authority: Policy batch_mentors_admin_delete allows admin (000007:52-55)
-- --------------------------------------------------------------------
SAVEPOINT scen_000007_04;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint;
BEGIN
  DELETE FROM public.batch_mentors
  WHERE batch_id = '70000000-0000-0000-0004-000000000011' AND mentor_id = '70000000-0000-0000-0001-000000000002';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000007-04 DELETE admin menghapus % baris (ekspektasi 1)', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.batch_mentors) <> 0 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000007-04 batch_mentors bukan 0' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000007_04;

-- --------------------------------------------------------------------
-- SCEN-000008-01: Owner queries enrollments; sees own row including historical inactive status
-- Target: public.enrollments | Op: SELECT | Actor: authenticated (actor_student_inactive)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_own_only
-- Authority: Policy enrollments_scoped_select USING (auth.uid() IS NOT NULL AND user_id = auth.uid()) (000008:105-108)
-- --------------------------------------------------------------------
SAVEPOINT scen_000008_01;
DO $$
BEGIN
  IF (SELECT status FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000003') <> 'nonaktif' THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000008-01 enrollment 3 status bukan nonaktif' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000006","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
  v_id uuid;
BEGIN
  SELECT count(*), max(id) INTO v_cnt, v_id FROM public.enrollments;
  IF v_cnt <> 1 OR v_id <> '70000000-0000-0000-0009-000000000003'::uuid THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000008-01 siswa nonaktif melihat % baris (id: %)', v_cnt, v_id USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000008_01;

-- --------------------------------------------------------------------
-- SCEN-000008-02: Admin queries enrollments; sees all batch enrollments across the system
-- Target: public.enrollments | Op: SELECT | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_all
-- Authority: Policy enrollments_scoped_select USING (public.app_is_admin()) (000008:105-108)
-- --------------------------------------------------------------------
SAVEPOINT scen_000008_02;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.enrollments;
  IF v_cnt <> 4 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000008-02 admin melihat % baris (ekspektasi 4)', v_cnt USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000008_02;

-- --------------------------------------------------------------------
-- SCEN-000008-03: Assigned mentor queries enrollments; reads enrollments for assigned batch 101 only (3 rows)
-- Target: public.enrollments | Op: SELECT | Actor: authenticated (actor_assigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_assigned_batch_only
-- Authority: Policy enrollments_scoped_select USING (public.app_is_assigned_mentor(batch_id)) (000008:95-108)
-- --------------------------------------------------------------------
SAVEPOINT scen_000008_03;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000002","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.enrollments;
  IF v_cnt <> 3 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000008-03 mentor penugasan melihat % baris (ekspektasi 3)', v_cnt USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000008_03;

-- --------------------------------------------------------------------
-- SCEN-000008-04: Unassigned mentor queries enrollments; reads 0 rows
-- Target: public.enrollments | Op: SELECT | Actor: authenticated (actor_unassigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows
-- Authority: app_is_assigned_mentor returns false for all batches (000008:95-108)
-- --------------------------------------------------------------------
SAVEPOINT scen_000008_04;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000003","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.enrollments;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000008-04 mentor tanpa penugasan melihat % baris (ekspektasi 0)', v_cnt USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000008_04;

-- --------------------------------------------------------------------
-- SCEN-000009-01: Active student invokes get_or_create_direct_chat_room with assigned mentor; returns existing room UUID (reuse)
-- Target: public.get_or_create_direct_chat_room | Op: EXECUTE | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_room_reuse
-- Authority: RPC get_or_create_direct_chat_room returns existing room UUID (000009:445-505)
-- --------------------------------------------------------------------
SAVEPOINT scen_000009_01;
DO $$
BEGIN
  IF (SELECT type FROM public.chat_rooms WHERE id = '70000000-0000-0000-0010-000000000001') <> 'direct' THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000009-01 room 1 tipe bukan direct' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_room_id uuid;
BEGIN
  v_room_id := public.get_or_create_direct_chat_room('70000000-0000-0000-0001-000000000002'::uuid);
  IF v_room_id <> '70000000-0000-0000-0010-000000000001'::uuid THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000009-01 room reuse gagal: %', v_room_id USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000009_01;

-- --------------------------------------------------------------------
-- SCEN-000009-02: Active student invokes get_or_create_direct_chat_room with peer Suspended Student (same batch, active); creates new direct room dynamically
-- Target: public.get_or_create_direct_chat_room | Op: EXECUTE | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_new_room_dynamic
-- Authority: RPC creates new room via gen_random_uuid() and inserts exact two participants (000009:510-525)
-- --------------------------------------------------------------------
SAVEPOINT scen_000009_02;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_room_id uuid;
  v_cnt int;
BEGIN
  v_room_id := public.get_or_create_direct_chat_room('70000000-0000-0000-0001-000000000008'::uuid);
  IF v_room_id IS NULL THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000009-02 room baru bernilai NULL' USING ERRCODE = '55000';
  END IF;
  SELECT count(*) INTO v_cnt FROM public.chat_participants WHERE room_id = v_room_id;
  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000009-02 partisipan room baru berjumlah % (ekspektasi 2)', v_cnt USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000009_02;

-- --------------------------------------------------------------------
-- SCEN-000009-03: Student attempts to create direct DM room with self as counterpart; rejected with 22023
-- Target: public.get_or_create_direct_chat_room | Op: EXECUTE | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_22023
-- Authority: RPC check p_counterpart_id = v_caller_id raises 22023 (000009:428-430)
-- --------------------------------------------------------------------
SAVEPOINT scen_000009_03;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.chat_rooms) <> 3 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000009-03 count chat_rooms bukan 3' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
  v_room_id uuid;
BEGIN
  BEGIN
    v_room_id := public.get_or_create_direct_chat_room('70000000-0000-0000-0001-000000000004'::uuid);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '22023' THEN
      v_denied := true;
    END IF;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000009-03 self-chat tidak ditolak 22023' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.chat_rooms) <> 3 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000009-03 chat_rooms bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000009_03;

-- --------------------------------------------------------------------
-- SCEN-000009-04: Student A attempts to create direct DM with unrelated Student B in different batch; rejected with 42501
-- Target: public.get_or_create_direct_chat_room | Op: EXECUTE | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: RPC contact eligibility check evaluates false and raises 42501 (000009:490-492)
-- --------------------------------------------------------------------
SAVEPOINT scen_000009_04;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
  v_room_id uuid;
BEGIN
  BEGIN
    v_room_id := public.get_or_create_direct_chat_room('70000000-0000-0000-0001-000000000005'::uuid);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000009-04 cross-batch chat tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.chat_rooms) <> 3 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000009-04 chat_rooms bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000009_04;

-- --------------------------------------------------------------------
-- SCEN-000009-05: Browser authenticated user attempts direct table INSERT to chat_rooms; rejected with 42501
-- Target: public.chat_rooms | Op: INSERT | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: REVOKE INSERT on public.chat_rooms from authenticated (000009:330-335)
-- --------------------------------------------------------------------
SAVEPOINT scen_000009_05;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.chat_rooms (id, type)
    VALUES ('70000000-0000-0000-0010-000000000099', 'direct');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000009-05 direct INSERT chat_rooms tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.chat_rooms) <> 3 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000009-05 chat_rooms bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000009_05;

-- --------------------------------------------------------------------
-- SCEN-000010-01: Inactive student reads historical messages in direct room 2; allowed
-- Target: public.messages | Op: SELECT | Actor: authenticated (actor_student_inactive)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_read_history
-- Authority: app_can_access_chat_room(room_id, false) allows historical read for canonical tier enrollment (000010:535-560)
-- --------------------------------------------------------------------
SAVEPOINT scen_000010_01;
DO $$
BEGIN
  IF (SELECT status FROM public.enrollments WHERE id = '70000000-0000-0000-0009-000000000003') <> 'nonaktif' THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000010-01 status bukan nonaktif' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000006","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
  v_id uuid;
BEGIN
  SELECT count(*), max(id) INTO v_cnt, v_id
  FROM public.messages
  WHERE room_id = '70000000-0000-0000-0010-000000000002';
  IF v_cnt <> 1 OR v_id <> '70000000-0000-0000-0012-000000000002'::uuid THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000010-01 baca riwayat pesan gagal (cnt: %, id: %)', v_cnt, v_id USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000010_01;

-- --------------------------------------------------------------------
-- SCEN-000010-02: Inactive student attempts to send new message in direct room 2; rejected by RLS WITH CHECK
-- Target: public.messages | Op: INSERT | Actor: authenticated (actor_student_inactive)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows_or_42501
-- Authority: app_can_access_chat_room(room_id, true) requires active status ('aktif') for write (000010:505-534)
-- --------------------------------------------------------------------
SAVEPOINT scen_000010_02;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000006","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint := 0;
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.messages (id, room_id, sender_id, content)
    VALUES (gen_random_uuid(), '70000000-0000-0000-0010-000000000002', '70000000-0000-0000-0001-000000000006', 'Pesan baru ditolak karena pendaftaran tidak aktif');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
    v_rows := 0;
  END;
  IF NOT v_denied AND v_rows > 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000010-02 siswa nonaktif berhasil mengirim pesan (mengubah % baris)', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.messages) <> 3 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000010-02 messages bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000010_02;

-- --------------------------------------------------------------------
-- SCEN-000010-03A: Mentor retaining room membership but with batch assignment severed is denied message send; fails closed
-- Target: public.messages | Op: INSERT | Actor: authenticated (actor_assigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows_or_42501
-- Authority: app_can_access_chat_room verifies CURRENT batch_mentors assignment under RLS WITH CHECK (000010:520-530)
-- --------------------------------------------------------------------
SAVEPOINT scen_000010_03a;
-- Setup Step 1: Admin removes mentor assignment from Batch 101 while mentor remains in chat_participants
DELETE FROM public.batch_mentors
WHERE batch_id = '70000000-0000-0000-0004-000000000011' AND mentor_id = '70000000-0000-0000-0001-000000000002';

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000002","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint := 0;
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.messages (id, room_id, sender_id, content)
    VALUES (gen_random_uuid(), '70000000-0000-0000-0010-000000000001', '70000000-0000-0000-0001-000000000002', 'Pesan ditolak setelah penugasan batch dicabut');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
    v_rows := 0;
  END;
  IF NOT v_denied AND v_rows > 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000010-03A mentor tanpa penugasan berhasil kirim pesan', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.messages) <> 3 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000010-03A messages bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000010_03a;

-- --------------------------------------------------------------------
-- SCEN-000010-03B: Mentor retaining assignment and room membership but with users.role demoted to 'siswa' is denied message send; fails closed
-- Target: public.messages | Op: INSERT | Actor: authenticated (actor_assigned_mentor)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_zero_rows_or_42501
-- Authority: app_can_access_chat_room verifies users.role='mentor' (000010:525-528)
-- --------------------------------------------------------------------
SAVEPOINT scen_000010_03b;
-- Setup Step 1: Admin updates mentor's users.role to 'siswa' while assignment and membership remain intact
UPDATE public.users SET role = 'siswa' WHERE id = '70000000-0000-0000-0001-000000000002';

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000002","role":"authenticated"}';
DO $$
DECLARE
  v_rows bigint := 0;
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.messages (id, room_id, sender_id, content)
    VALUES (gen_random_uuid(), '70000000-0000-0000-0010-000000000001', '70000000-0000-0000-0001-000000000002', 'Pesan ditolak setelah DB role diubah menjadi siswa');
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
    v_rows := 0;
  END;
  IF NOT v_denied AND v_rows > 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000010-03B mentor terdemote berhasil kirim pesan', v_rows USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.messages) <> 3 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000010-03B messages bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000010_03b;

-- --------------------------------------------------------------------
-- SCEN-000010-04: Direct chat access fails closed if direct room has participant count != 2; BLOCKED_SETUP
-- Target: public.messages | Op: SELECT | Actor: authenticated (actor_student_a_active)
-- Status: BLOCKED_SETUP | Outcome: denied_zero_rows_or_42501
-- Authority: app_can_access_chat_room verifies count(DISTINCT user_id) = 2 for direct rooms (000010:492-498)
-- Blocked reason: Requires disposable setup of direct room with != 2 participants via trusted service DML without weakening baseline chat constraints.
-- --------------------------------------------------------------------
SAVEPOINT scen_000010_04;
-- BLOCKED_SETUP: Memerlukan penyiapan disposable room direct dengan partisipan != 2
-- melalui trusted service DML tanpa melemahkan constraint baseline obrolan.
-- Manifest blocked_reason: Requires disposable setup of direct room with != 2 participants via trusted service DML without weakening baseline chat constraints.
ROLLBACK TO SAVEPOINT scen_000010_04;

-- --------------------------------------------------------------------
-- SCEN-000010-05: Student from Batch 201 attempts to send message in Batch 101 group chat room; BLOCKED_SETUP
-- Target: public.messages | Op: INSERT | Actor: authenticated (actor_student_b_other_batch)
-- Status: BLOCKED_SETUP | Outcome: denied_zero_rows_or_42501
-- Authority: Group chat access requires active canonical enrollment in that specific batch_id (000010:600-615)
-- Blocked reason: Requires separately planned trusted participant insertion into Batch 101 group room to isolate batch enrollment boundary beyond participant membership check.
-- --------------------------------------------------------------------
SAVEPOINT scen_000010_05;
-- BLOCKED_SETUP: Memerlukan penyisipan partisipan terpercaya ke ruang grup Batch 101
-- yang dirancang terpisah guna mengisolasi batas batch enrollment di luar pemeriksaan keanggotaan partisipan.
-- Manifest blocked_reason: Requires separately planned trusted participant insertion into Batch 101 group room to isolate batch enrollment boundary beyond participant membership check.
ROLLBACK TO SAVEPOINT scen_000010_05;

-- --------------------------------------------------------------------
-- SCEN-000011-01: Authenticated student attempts direct table INSERT to certificates; rejected with 42501
-- Target: public.certificates | Op: INSERT | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: guard_certificate_mutation_trg BEFORE trigger raises 42501 (000011:235-245)
-- --------------------------------------------------------------------
SAVEPOINT scen_000011_01;
DO $$
BEGIN
  IF (SELECT count(*) FROM public.certificates) <> 2 THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000011-01 count certificates bukan 2' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.certificates (id, enrollment_id, certificate_number, verification_code, pdf_url, issued_at)
    VALUES ('70000000-0000-0000-0013-000000000099', '70000000-0000-0000-0009-000000000004', 'CERT-FORGED-001', 'VCODE-FORGED', 'https://example.invalid/certificates/forged.pdf', '2026-10-23T10:00:00Z');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000011-01 pemalsuan sertifikat oleh siswa tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT count(*) FROM public.certificates) <> 2 THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000011-01 certificates bertambah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000011_01;

-- --------------------------------------------------------------------
-- SCEN-000011-02: Admin session inserts certificate with valid issued_at timestamp; allowed
-- Target: public.certificates | Op: INSERT | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed
-- Authority: Policy certificates_admin_insert and guard_certificate_mutation allow admin (000011:255-265)
-- --------------------------------------------------------------------
SAVEPOINT scen_000011_02;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
BEGIN
  INSERT INTO public.certificates (id, enrollment_id, certificate_number, verification_code, pdf_url, issued_at, status)
  VALUES ('70000000-0000-0000-0013-000000000003', '70000000-0000-0000-0009-000000000002', 'CERT-2026-CDE-0001', 'VCODE-CDE-70001', 'https://example.invalid/certificates/cert-cde-0001.pdf', '2026-10-23T10:00:00Z', 'valid');
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.certificates
    WHERE id = '70000000-0000-0000-0013-000000000003' AND issued_at = '2026-10-23T10:00:00Z'::timestamptz
  ) THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000011-02 sertifikat baru tidak tersimpan dengan issued_at yang tepat' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000011_02;

-- --------------------------------------------------------------------
-- SCEN-000011-03: Non-LMS buyer attempts direct table SELECT on certificates; returns 0 rows (raw SQL query without server-only DTO)
-- Target: public.certificates | Op: SELECT | Actor: authenticated (actor_buyer_role_null)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_raw_restricted
-- Authority: Baseline LMS member policy restricts raw SELECT; public verification must use minimal server-only DTO (000011:130-140)
-- --------------------------------------------------------------------
SAVEPOINT scen_000011_03;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000007","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.certificates;
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000011-03 buyer melihat % sertifikat mentah (ekspektasi 0)', v_cnt USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000011_03;

-- --------------------------------------------------------------------
-- SCEN-000012-01: New buyer has no consent row seeded; platform respects default privacy (opt-out)
-- Target: public.portfolio_publication_consents | Op: SELECT | Actor: authenticated (actor_buyer_role_null)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: opt_out_default_no_row
-- Authority: Missing consent row represents explicit opt-out without auto-opt-in (000012:200-240)
-- --------------------------------------------------------------------
SAVEPOINT scen_000012_01;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.portfolio_publication_consents WHERE user_id = '70000000-0000-0000-0001-000000000007') THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000012-01 consent buyer sudah ada' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000007","role":"authenticated"}';
DO $$
DECLARE
  v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.portfolio_publication_consents WHERE user_id = auth.uid();
  IF v_cnt <> 0 THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000012-01 buyer melihat % baris consent (ekspektasi 0)', v_cnt USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
ROLLBACK TO SAVEPOINT scen_000012_01;

-- --------------------------------------------------------------------
-- SCEN-000012-02: Admin-suspended student withdraws portfolio publication consent via self-RPC; allowed with receipt
-- Target: public.set_my_portfolio_publication_opt_in | Op: EXECUTE | Actor: authenticated (actor_student_suspended)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_with_receipt
-- Authority: RPC set_my_portfolio_publication_opt_in always permits withdrawal (false) even when suspended (000012:400-410)
-- --------------------------------------------------------------------
SAVEPOINT scen_000012_02;
DO $$
DECLARE
  v_ps boolean;
  v_opt boolean;
BEGIN
  SELECT portfolio_status INTO v_ps FROM public.users WHERE id = '70000000-0000-0000-0001-000000000008';
  SELECT owner_opt_in INTO v_opt FROM public.portfolio_publication_consents WHERE user_id = '70000000-0000-0000-0001-000000000008';
  IF v_ps IS NOT FALSE OR v_opt IS NOT TRUE THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000012-02 kondisi awal siswa suspended bukan ps=false/opt=true' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000008","role":"authenticated"}';
DO $$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.set_my_portfolio_publication_opt_in(false);
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
DECLARE
  v_opt boolean;
  v_withdrawn timestamptz;
BEGIN
  SELECT owner_opt_in, withdrawn_at INTO v_opt, v_withdrawn
  FROM public.portfolio_publication_consents WHERE user_id = '70000000-0000-0000-0001-000000000008';
  IF v_opt IS NOT FALSE OR v_withdrawn IS NULL THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000012-02 penarikan opt-in gagal (opt: %, withdrawn: %)', v_opt, v_withdrawn USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000012_02;

-- --------------------------------------------------------------------
-- SCEN-000012-03: Admin-suspended student attempts to opt in to portfolio publication via self-RPC; rejected with 42501
-- Target: public.set_my_portfolio_publication_opt_in | Op: EXECUTE | Actor: authenticated (actor_student_suspended)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501
-- Authority: RPC check p_owner_opt_in IS TRUE AND v_portfolio_status IS NOT TRUE raises 42501 (000012:405-408)
-- --------------------------------------------------------------------
SAVEPOINT scen_000012_03;
DO $$
BEGIN
  IF (SELECT portfolio_status FROM public.users WHERE id = '70000000-0000-0000-0001-000000000008') IS NOT FALSE THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000012-03 portfolio_status bukan false' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000008","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
  v_res jsonb;
BEGIN
  BEGIN
    v_res := public.set_my_portfolio_publication_opt_in(true);
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000012-03 opt-in saat tersuspensi tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT owner_opt_in FROM public.portfolio_publication_consents WHERE user_id = '70000000-0000-0000-0001-000000000008') IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000012-03 consent berubah' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000012_03;

-- --------------------------------------------------------------------
-- SCEN-000012-04: Admin sets suspension to true then resumes to false; resume does NOT restore withdrawn or missing consent
-- Target: public.set_portfolio_publication_suspension | Op: EXECUTE | Actor: authenticated (actor_admin)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_with_receipt
-- Authority: Admin RPC mutates users.portfolio_status ONLY; NEVER touches portfolio_publication_consents (000012:560-580)
-- --------------------------------------------------------------------
SAVEPOINT scen_000012_04;
-- Setup Step 1: Admin sets suspension to true on Student B (users.portfolio_status becomes false)
DO $$ BEGIN
  PERFORM public.set_portfolio_publication_suspension('70000000-0000-0000-0001-000000000005'::uuid, true);
END $$;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.set_portfolio_publication_suspension('70000000-0000-0000-0001-000000000005'::uuid, false);
  IF (v_res->>'suspended')::boolean IS NOT FALSE OR (v_res->>'changed')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000012-04 receipt suspension mismatch: %', v_res USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
DECLARE
  v_ps boolean;
  v_opt boolean;
  v_ver text;
  v_w timestamptz;
BEGIN
  SELECT portfolio_status INTO v_ps FROM public.users WHERE id = '70000000-0000-0000-0001-000000000005';
  SELECT owner_opt_in, consent_version, withdrawn_at INTO v_opt, v_ver, v_w
  FROM public.portfolio_publication_consents WHERE user_id = '70000000-0000-0000-0001-000000000005';
  IF v_ps IS NOT TRUE OR v_opt IS NOT FALSE OR v_ver <> 'portfolio-public-v1' OR v_w <> '2026-10-22T11:00:00Z'::timestamptz THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000012-04 poststate mismatch (ps: %, opt: %, ver: %, w: %)', v_ps, v_opt, v_ver, v_w USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000012_04;

-- --------------------------------------------------------------------
-- SCEN-000012-05: Owner attempts direct UPDATE on self to alter users.portfolio_status from true to false; rejected with 42501
-- Target: public.users | Op: UPDATE | Actor: authenticated (actor_student_a_active)
-- Status: DESIGNED_NOT_EXECUTED | Outcome: denied_42501_via_trigger
-- Authority: guard_users_portfolio_moderation_trg raises 42501 if non-admin modifies portfolio_status (000012:310-330)
-- --------------------------------------------------------------------
SAVEPOINT scen_000012_05;
DO $$
BEGIN
  IF (SELECT portfolio_status FROM public.users WHERE id = '70000000-0000-0000-0001-000000000004') IS NOT TRUE THEN
    RAISE EXCEPTION 'PRESTATE GAGAL: SCEN-000012-05 portfolio_status awal bukan true' USING ERRCODE = '55000';
  END IF;
END $$;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"70000000-0000-0000-0001-000000000004","role":"authenticated"}';
DO $$
DECLARE
  v_denied boolean := false;
BEGIN
  BEGIN
    UPDATE public.users SET portfolio_status = false WHERE id = '70000000-0000-0000-0001-000000000004';
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'KEAMANAN GAGAL: SCEN-000012-05 manipulasi portfolio_status oleh siswa tidak ditolak 42501' USING ERRCODE = '55000';
  END IF;
END $$;
RESET ROLE;
SET LOCAL "request.jwt.claims" = '';
DO $$
BEGIN
  IF (SELECT portfolio_status FROM public.users WHERE id = '70000000-0000-0000-0001-000000000004') IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTSTATE GAGAL: SCEN-000012-05 portfolio_status berubah dari true' USING ERRCODE = '55000';
  END IF;
END $$;
ROLLBACK TO SAVEPOINT scen_000012_05;

-- ====================================================================
-- 5. SKENARIO LAPISAN APLIKASI (APPLICATION DAL - NON-SQL)
-- Pengujian kontrak server-side DAL (TypeScript / Node runtime),
-- bukan eksekusi langsung via engine SQL database.
-- ====================================================================
-- SCEN-APP-CERT-01: Public certificate DTO lookup returns exactly 6 public fields without leaking private student identity or raw joins
-- Target: src/lib/public-certificate.server.ts:getPublicCertificate | Op: EXECUTE | Actor: anonymous
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_dto_six_fields
-- Authority: Application DAL returns minimal 6 public fields; no student private fields, scores, or browser joins
--
-- SCEN-APP-CERT-02: Public certificate DTO lookup for revoked certificate displays revoked status while omitting audit reason and revoker
-- Target: src/lib/public-certificate.server.ts:getPublicCertificate | Op: EXECUTE | Actor: anonymous
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_dto_revoked_omission
-- Authority: Revoked certificate DTO displays revoked status but strictly omits revoked_reason and revoked_by
--
-- SCEN-APP-PORT-01: Public portfolio DTO lookup for opted-in and moderated Student A returns public DTO without contact leaks
-- Target: src/lib/public-portfolio.server.ts:getPublicPortfolio | Op: EXECUTE | Actor: anonymous
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_dto_public_portfolio
-- Authority: Portfolio DAL verifies owner_opt_in=true AND users.portfolio_status=true before returning 4 public profile fields
--
-- SCEN-APP-PORT-02: Public portfolio DTO lookup for Student B with withdrawn consent returns not found; zero data leaked
-- Target: src/lib/public-portfolio.server.ts:getPublicPortfolio | Op: EXECUTE | Actor: anonymous
-- Status: DESIGNED_NOT_EXECUTED | Outcome: dto_not_found_withdrawn
-- Authority: Portfolio DAL returns not_found if owner_opt_in is false regardless of portfolio_status
--
-- SCEN-APP-PORT-03: Public portfolio DTO lookup for Suspended Student returns not found; admin moderation gate blocks display
-- Target: src/lib/public-portfolio.server.ts:getPublicPortfolio | Op: EXECUTE | Actor: anonymous
-- Status: DESIGNED_NOT_EXECUTED | Outcome: dto_not_found_suspended
-- Authority: Portfolio DAL returns not_found if users.portfolio_status is false regardless of owner_opt_in
--
-- SCEN-APP-GRANT-01: Independent video access grant for Buyer Role NULL confers video viewing rights without promoting user role or creating LMS enrollment
-- Target: src/lib/access-tier.server.ts:requireCapability | Op: EXECUTE | Actor: authenticated
-- Status: DESIGNED_NOT_EXECUTED | Outcome: allowed_independent_grant_no_lms
-- Authority: Independent video grant grants video playback while role remains NULL and LMS batch enrollment remains zero
--
-- SCEN-APP-GRANT-02: Buyer role NULL with independent junior video grant requests live_session capability; fails closed with FORBIDDEN_TIER_ACCESS without LMS promotion
-- Target: src/lib/access-tier.server.ts:requireCapability | Op: EXECUTE | Actor: authenticated
-- Status: DESIGNED_NOT_EXECUTED | Outcome: app_error_forbidden_tier_access
-- Authority: requireCapability checks hasCapability(junior, live_session) and throws FORBIDDEN_TIER_ACCESS
--

-- --------------------------------------------------------------------
-- 6. VERIFIKASI PRIVILEGED FINAL (SEBELUM ROLLBACK)
-- Memastikan seluruh 17 tabel operasional tetap byte/row-identik dengan
-- seeding baseline deterministik (tidak ada kebocoran mutasi skenario).
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_cnt bigint;
  v_tbl text;
  v_expected bigint;
BEGIN
  FOR v_tbl, v_expected IN VALUES
    ('auth.users', 9::bigint),
    ('public.users', 9::bigint),
    ('public.programs', 2::bigint),
    ('public.marketing_programs', 2::bigint),
    ('public.batches', 2::bigint),
    ('public.marketing_program_tiers', 3::bigint),
    ('public.checkout_orders', 3::bigint),
    ('public.video_access', 1::bigint),
    ('public.batch_mentors', 1::bigint),
    ('public.enrollments', 4::bigint),
    ('public.chat_rooms', 3::bigint),
    ('public.chat_participants', 7::bigint),
    ('public.messages', 3::bigint),
    ('public.certificates', 2::bigint),
    ('public.portfolio_publication_consents', 4::bigint),
    ('public.audit_logs', 0::bigint),
    ('public.marketing_leads', 0::bigint)
  LOOP
    EXECUTE format('SELECT count(*) FROM %s', v_tbl) INTO v_cnt;
    IF v_cnt <> v_expected THEN
      RAISE EXCEPTION 'VERIFIKASI FINAL GAGAL: Tabel % memiliki % baris (ekspektasi: %)', v_tbl, v_cnt, v_expected
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END $$;

ROLLBACK;
