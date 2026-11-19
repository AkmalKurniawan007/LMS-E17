-- PHASE 4B-0: staging only, LOCAL DRAFT, separate execution approval required.
-- Run whole BEGIN ... ROLLBACK, after 000005 and before later tier/schema changes.
-- Empty auth/profiles/leads/enrollments required. Never delete data to bypass guard.
-- SQL role + local claim simulation, NOT login/REST/JWT signature validation.
-- Fixture batches have no program; this tests mutation authorization, not enrollment business rules.
-- Existing broad SELECT is NOT tested as isolated or considered fixed.
-- On error stop; never COMMIT. Roll back any open transaction on the same connection.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM public.users)
    OR EXISTS (SELECT 1 FROM public.marketing_leads) OR EXISTS (SELECT 1 FROM public.enrollments) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Auth/profil/lead/enrollment harus kosong. Jangan hapus data untuk memaksa fixture.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.enrollments'::regclass
      AND tgname = 'guard_enrollment_mutation_trg' AND tgtype = 31 AND tgenabled = 'O'
      AND tgfoid = to_regprocedure('public.guard_enrollment_mutation()')
  ) THEN RAISE EXCEPTION 'PRECHECK GAGAL: Guard migrasi 000005 belum terpasang.'; END IF;
END $$;

INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data) VALUES
  ('50000000-0000-0000-0000-000000000001', 'enrollment_student@example.invalid', '{"full_name":"Fixture Student"}', '{}'),
  ('50000000-0000-0000-0000-000000000002', 'enrollment_mentor@example.invalid', '{"full_name":"Fixture Mentor"}', '{}'),
  ('50000000-0000-0000-0000-000000000003', 'enrollment_admin@example.invalid', '{"full_name":"Fixture Admin"}', '{}'),
  ('50000000-0000-0000-0000-000000000004', 'enrollment_buyer@example.invalid', '{"full_name":"Fixture Buyer"}', '{}');
UPDATE public.users SET role = 'siswa' WHERE id = '50000000-0000-0000-0000-000000000001';
UPDATE public.users SET role = 'mentor' WHERE id = '50000000-0000-0000-0000-000000000002';
UPDATE public.users SET role = 'admin' WHERE id = '50000000-0000-0000-0000-000000000003';
INSERT INTO public.batches (id, name) VALUES
  ('50000000-0000-0000-0000-000000000011', 'Fixture Enrollment A'),
  ('50000000-0000-0000-0000-000000000012', 'Fixture Enrollment B');
INSERT INTO public.enrollments (id, user_id, batch_id, status, enrollment_source)
VALUES ('50000000-0000-0000-0000-000000000021', '50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000011', 'aktif', 'manual_admin');

-- 1-6. Student and mentor cannot INSERT, UPDATE, or DELETE enrollment directly.
-- RLS UPDATE/DELETE may return zero rows rather than raise; both outcomes must
-- leave the row unchanged. INSERT must be rejected by the specific BEFORE guard.
DO $$
DECLARE
  v_actor text;
  v_rows bigint;
  v_denied boolean;
  v_message text;
BEGIN
  FOREACH v_actor IN ARRAY ARRAY[
    '50000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000002'
  ] LOOP
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
    v_denied := false;
    BEGIN
      INSERT INTO public.enrollments (user_id, batch_id, status)
      VALUES ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000012', 'aktif');
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      v_denied := true;
    END;
    IF NOT v_denied OR v_message IS DISTINCT FROM 'Akses ditolak: Perubahan enrollment hanya boleh dilakukan oleh admin' THEN
      RAISE EXCEPTION 'REGRESI GAGAL: INSERT aktor % tidak ditolak guard (pesan: %).', v_actor, v_message;
    END IF;

    v_rows := 0;
    BEGIN
      UPDATE public.enrollments SET status = 'lulus', final_grade = 999
      WHERE id = '50000000-0000-0000-0000-000000000021';
      GET DIAGNOSTICS v_rows = ROW_COUNT;
    EXCEPTION WHEN insufficient_privilege THEN v_rows := 0;
    END;
    IF v_rows <> 0 THEN RAISE EXCEPTION 'REGRESI GAGAL: UPDATE aktor % mengubah % baris.', v_actor, v_rows; END IF;

    v_rows := 0;
    BEGIN
      DELETE FROM public.enrollments WHERE id = '50000000-0000-0000-0000-000000000021';
      GET DIAGNOSTICS v_rows = ROW_COUNT;
    EXCEPTION WHEN insufficient_privilege THEN v_rows := 0;
    END;
    IF v_rows <> 0 THEN RAISE EXCEPTION 'REGRESI GAGAL: DELETE aktor % menghapus % baris.', v_actor, v_rows; END IF;
    RESET ROLE;
  END LOOP;
END $$;

-- 7-9. NULL application role, absent UID, and spoofed service_role claims grant no write rights.
DO $$
DECLARE v_claims jsonb; v_denied boolean; v_message text;
BEGIN
  FOR v_claims IN SELECT claims FROM (VALUES
    ('{"sub":"50000000-0000-0000-0000-000000000004","role":"authenticated"}'::jsonb),
    ('{}'::jsonb),
    ('{"sub":"50000000-0000-0000-0000-000000000001","role":"service_role"}'::jsonb)
  ) AS cases(claims) LOOP
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claim.role', '', true);
    PERFORM set_config('request.jwt.claims', v_claims::text, true);
    v_denied := false;
    BEGIN
      INSERT INTO public.enrollments (user_id, batch_id, status)
      VALUES ('50000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000012', 'aktif');
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      v_denied := true;
    END;
    IF NOT v_denied OR v_message IS DISTINCT FROM 'Akses ditolak: Perubahan enrollment hanya boleh dilakukan oleh admin' THEN
      RAISE EXCEPTION 'REGRESI GAGAL: Klaim % tidak ditolak guard (pesan: %).', v_claims, v_message;
    END IF;
    RESET ROLE;
  END LOOP;
END $$;

-- Assert the six denied mutations did not change the original row.
DO $$ BEGIN
  IF (SELECT count(*) FROM public.enrollments) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.enrollments WHERE id = '50000000-0000-0000-0000-000000000021'
      AND status = 'aktif' AND final_grade IS NULL
  ) THEN RAISE EXCEPTION 'REGRESI GAGAL: Mutasi non-admin mengubah fixture.'; END IF;
END $$;

-- 10. Verified app-admin can still INSERT/UPDATE/DELETE through authenticated session.
DO $$
DECLARE v_rows bigint;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"50000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
  INSERT INTO public.enrollments (id, user_id, batch_id, status)
  VALUES ('50000000-0000-0000-0000-000000000022', '50000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000012', 'aktif');
  UPDATE public.enrollments SET final_grade = 80 WHERE id = '50000000-0000-0000-0000-000000000022';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'UJI 10 GAGAL: UPDATE admin bukan satu baris.'; END IF;
  DELETE FROM public.enrollments WHERE id = '50000000-0000-0000-0000-000000000022';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'UJI 10 GAGAL: DELETE admin bukan satu baris.'; END IF;
  RESET ROLE;
END $$;

-- 11. Trusted SQL service_role works without UID; JWT claims alone did not (tests 7-9).
DO $$
DECLARE v_rows bigint;
BEGIN
  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
  INSERT INTO public.enrollments (id, user_id, batch_id, status)
  VALUES ('50000000-0000-0000-0000-000000000023', '50000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000012', 'aktif');
  UPDATE public.enrollments SET final_grade = 70 WHERE id = '50000000-0000-0000-0000-000000000023';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'UJI 11 GAGAL: UPDATE service_role bukan satu baris.'; END IF;
  DELETE FROM public.enrollments WHERE id = '50000000-0000-0000-0000-000000000023';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'UJI 11 GAGAL: DELETE service_role bukan satu baris.'; END IF;
  RESET ROLE;
END $$;

-- 12. Defense in depth: even a temporary wide permissive policy cannot bypass the trigger.
-- These test-only policies are created by SQL owner, never by a normal student.
CREATE POLICY fixture_enrollment_wide_update ON public.enrollments
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY fixture_enrollment_wide_delete ON public.enrollments
  FOR DELETE TO authenticated USING (true);
DO $$
DECLARE v_denied boolean; v_message text; v_sql text;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"50000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
  FOREACH v_sql IN ARRAY ARRAY[
    'UPDATE public.enrollments SET final_grade = 999 WHERE id = ''50000000-0000-0000-0000-000000000021''',
    'DELETE FROM public.enrollments WHERE id = ''50000000-0000-0000-0000-000000000021'''
  ] LOOP
    v_denied := false;
    BEGIN EXECUTE v_sql;
    EXCEPTION WHEN insufficient_privilege THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      v_denied := true;
    END;
    IF NOT v_denied OR v_message IS DISTINCT FROM 'Akses ditolak: Perubahan enrollment hanya boleh dilakukan oleh admin' THEN
      RAISE EXCEPTION 'UJI 12 GAGAL: Policy luas melewati guard (pesan: %).', v_message;
    END IF;
  END LOOP;
  RESET ROLE;
END $$;
DROP POLICY fixture_enrollment_wide_update ON public.enrollments;
DROP POLICY fixture_enrollment_wide_delete ON public.enrollments;

DO $$ BEGIN
  IF (SELECT count(*) FROM public.enrollments) <> 1 OR NOT EXISTS (
    SELECT 1 FROM public.enrollments WHERE id = '50000000-0000-0000-0000-000000000021'
      AND status = 'aktif' AND final_grade IS NULL
  ) THEN RAISE EXCEPTION 'REGRESI GAGAL: Fixture akhir berubah.'; END IF;
END $$;

-- Reaching PASS does not prove the following ROLLBACK already happened; verify emptiness afterwards.
SELECT 'PASS'::text AS status, '4B-0'::text AS phase, 12 AS skenario_database_internal;
ROLLBACK;
