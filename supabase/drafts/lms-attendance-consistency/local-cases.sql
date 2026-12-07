\set ON_ERROR_STOP on
-- The catalog contract runs even on RED; no behavior tests run before it passes.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog, public;
DO $$
DECLARE has_gate boolean;
BEGIN
  SELECT with_check LIKE '%s.status = ''ongoing''::text%'
    INTO STRICT has_gate FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'attendances' AND policyname = 'lms_scope_self_checkin'
      AND cmd = 'INSERT' AND roles = ARRAY['authenticated'::name] AND permissive = 'PERMISSIVE';
  IF has_gate IS NOT TRUE OR to_regprocedure('public.admin_average_attendance_v1()') IS NULL THEN
    RAISE EXCEPTION 'catalog contract: ongoing gate=%; aggregate exists=%', has_gate,
      to_regprocedure('public.admin_average_attendance_v1()') IS NOT NULL;
  END IF;
  IF EXISTS (
    SELECT FROM public.fixture_table_acl b JOIN pg_class c USING (oid) WHERE b.relacl IS DISTINCT FROM c.relacl
  ) THEN RAISE EXCEPTION 'table ACL changed'; END IF;
  IF EXISTS (
    SELECT FROM pg_proc p, LATERAL aclexplode(p.proacl) a
    WHERE p.oid = 'public.admin_average_attendance_v1()'::regprocedure AND a.grantee = 0
  ) OR has_function_privilege('anon', 'public.admin_average_attendance_v1()', 'EXECUTE')
    OR has_function_privilege('service_role', 'public.admin_average_attendance_v1()', 'EXECUTE') THEN
    RAISE EXCEPTION 'unexpected summary execute privilege';
  END IF;
END;
$$;
COMMIT;

BEGIN;
CREATE FUNCTION public.fixture_id(i integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(i::text)::uuid $$;
CREATE FUNCTION public.fixture_expect_average(label text, expected integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE actual integer := public.admin_average_attendance_v1();
BEGIN
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION '%: expected %, got %', label, expected, actual; END IF;
  RAISE NOTICE '%: %', label, coalesce(actual::text, 'NULL');
END;
$$;
SELECT public.fixture_id(1) AS admin_uid, public.fixture_id(2) AS student_uid,
       public.fixture_id(3) AS grad_uid, public.fixture_id(4) AS mentor_uid \gset
INSERT INTO public.users VALUES (:'admin_uid', 'admin'), (:'student_uid', 'siswa'), (:'grad_uid', 'siswa'), (:'mentor_uid', 'mentor');
INSERT INTO public.batch_mentors VALUES (public.fixture_id(10), :'mentor_uid');
INSERT INTO public.enrollments (user_id, batch_id, status) VALUES
  (:'student_uid', public.fixture_id(10), 'aktif'), (:'grad_uid', public.fixture_id(10), 'lulus');
INSERT INTO public.sessions (id, batch_id, status) VALUES
  (public.fixture_id(101), public.fixture_id(10), 'ongoing'), (public.fixture_id(102), public.fixture_id(10), 'not_started'),
  (public.fixture_id(103), public.fixture_id(10), 'ended'), (public.fixture_id(104), public.fixture_id(20), 'ongoing'),
  (public.fixture_id(105), public.fixture_id(10), NULL), (public.fixture_id(106), public.fixture_id(10), 'cancelled');

SET LOCAL ROLE anon;
DO $$
BEGIN
  PERFORM public.admin_average_attendance_v1();
  RAISE EXCEPTION 'anon summary unexpectedly allowed';
EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM = 'Admin only' THEN RAISE EXCEPTION 'anon reached function body'; END IF;
END;
$$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE who integer;
BEGIN
  FOREACH who IN ARRAY ARRAY[2, 3, 4, 99, NULL]::integer[] LOOP
    PERFORM set_config('request.jwt.claim.sub', coalesce(public.fixture_id(who)::text, ''), true);
    BEGIN
      PERFORM public.admin_average_attendance_v1();
      RAISE EXCEPTION 'non-admin summary unexpectedly allowed';
    EXCEPTION WHEN insufficient_privilege THEN
      IF SQLERRM <> 'Admin only' THEN RAISE; END IF;
    END;
  END LOOP;
END;
$$;

SET LOCAL request.jwt.claim.sub = :'student_uid';
INSERT INTO public.attendances (session_id, user_id, source)
VALUES (public.fixture_id(101), :'student_uid', 'roll_call_online');
DO $$
DECLARE denied record;
BEGIN
  FOR denied IN SELECT * FROM (VALUES
    ('not started', 102, 2, 'roll_call_online', NULL::integer), ('ended', 103, 2, 'roll_call_online', NULL),
    ('other batch', 104, 2, 'roll_call_online', NULL), ('null status', 105, 2, 'roll_call_online', NULL),
    ('cancelled', 106, 2, 'roll_call_online', NULL), ('other user', 101, 3, 'roll_call_online', NULL),
    ('manual source', 101, 2, 'manual', NULL), ('recorded by', 101, 2, 'roll_call_online', 4)
  ) AS x(label, session_num, user_num, source, recorder_num) LOOP
    BEGIN
      INSERT INTO public.attendances (session_id, user_id, source, recorded_by)
      VALUES (public.fixture_id(denied.session_num), public.fixture_id(denied.user_num),
              denied.source::public.attendance_source, public.fixture_id(denied.recorder_num));
      RAISE EXCEPTION 'unexpectedly allowed: %', denied.label;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
END;
$$;
SET LOCAL request.jwt.claim.sub = :'grad_uid';
DO $$
BEGIN
  INSERT INTO public.attendances (session_id, user_id, source) VALUES (public.fixture_id(101), auth.uid(), 'roll_call_online');
  RAISE EXCEPTION 'graduated student unexpectedly allowed';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END;
$$;
SET LOCAL request.jwt.claim.sub = :'mentor_uid';
INSERT INTO public.attendances (session_id, user_id, source, recorded_by)
VALUES (public.fixture_id(103), :'student_uid', 'manual', :'mentor_uid');
SET LOCAL request.jwt.claim.sub = :'admin_uid';
INSERT INTO public.attendances (session_id, user_id, source, recorded_by)
VALUES (public.fixture_id(102), :'grad_uid', 'manual', :'admin_uid');
\echo GREEN: self check-in, manual attendance and function access

RESET ROLE;
TRUNCATE public.attendances, public.sessions, public.enrollments;
INSERT INTO public.enrollments (user_id, batch_id, status) VALUES
  (:'student_uid', public.fixture_id(10), 'aktif'), (:'grad_uid', public.fixture_id(10), 'lulus'),
  (:'student_uid', public.fixture_id(20), 'aktif');
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.fixture_expect_average('no held session or stored value', NULL); END $$;
INSERT INTO public.sessions (id, batch_id, status) VALUES (public.fixture_id(101), public.fixture_id(10), 'ongoing');
DO $$ BEGIN PERFORM public.fixture_expect_average('real zero (held, no presence)', 0); END $$;
INSERT INTO public.attendances (session_id, user_id, source) VALUES (public.fixture_id(101), :'student_uid', 'roll_call_online');
DO $$ BEGIN PERFORM public.fixture_expect_average('1 of 2 present, empty batch ignored', 50); END $$;
RESET ROLE;
UPDATE public.enrollments SET attendance_percentage = 80 WHERE user_id = :'grad_uid';
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.fixture_expect_average('stored value wins (100 and 80)', 90); END $$;
RESET ROLE;
UPDATE public.enrollments SET attendance_percentage = CASE WHEN user_id = :'grad_uid' THEN -1 ELSE 101 END;
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.fixture_expect_average('out-of-range values fall back, even with no held sessions', 50); END $$;
RESET ROLE;
UPDATE public.enrollments SET attendance_percentage = 'NaN' WHERE batch_id = public.fixture_id(10);
UPDATE public.enrollments SET attendance_percentage = 0 WHERE batch_id = public.fixture_id(20);
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.fixture_expect_average('invalid NaN; valid stored zero counts even without a session', 33); END $$;

RESET ROLE;
TRUNCATE public.attendances, public.sessions, public.enrollments;
INSERT INTO public.enrollments (user_id, batch_id) VALUES (:'student_uid', public.fixture_id(10));
INSERT INTO public.sessions (id, batch_id, status, started_at, ended_at)
SELECT public.fixture_id(n), public.fixture_id(b), status, started_at, ended_at FROM (VALUES
  (101, 10, 'ended', NULL::timestamptz, NULL::timestamptz), (102, 10, 'not_started', now(), NULL),
  (103, 10, 'cancelled', NULL, now()), (104, 10, NULL, NULL, NULL),
  (105, 10, NULL, NULL, NULL), (106, 10, 'not_started', NULL, NULL), (107, 10, 'cancelled', NULL, NULL),
  (108, 20, 'ongoing', NULL, NULL)
) AS x(n,b,status,started_at,ended_at);
INSERT INTO public.attendances (session_id, user_id, source) VALUES
  (public.fixture_id(101), :'student_uid', 'manual'), (public.fixture_id(101), :'grad_uid', 'manual'),
  (public.fixture_id(104), :'grad_uid', 'manual'), (public.fixture_id(108), :'student_uid', 'manual'),
  (public.fixture_id(999), :'student_uid', 'manual');
DO $$
BEGIN
  INSERT INTO public.attendances (session_id, user_id, source)
  VALUES (public.fixture_id(101), public.fixture_id(2), 'manual');
  RAISE EXCEPTION 'duplicate session/user unexpectedly allowed';
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'fixture UNIQUE (session_id, user_id) rejects a duplicate before aggregation';
END;
$$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.fixture_expect_average('1 of 4; multiple attendees do not multiply a session; other batch/orphan ignored', 25); END $$;
INSERT INTO public.sessions (id, batch_id, status) VALUES (public.fixture_id(109), public.fixture_id(10), 'ended');
DO $$ BEGIN PERFORM public.fixture_expect_average('1 of 5; ended alone counts with no timestamp or attendance', 20); END $$;

RESET ROLE;
TRUNCATE public.attendances, public.sessions, public.enrollments;
INSERT INTO public.enrollments (user_id, batch_id, attendance_percentage) VALUES
  (:'student_uid', public.fixture_id(10), NULL), (:'grad_uid', public.fixture_id(20), 3.87);
INSERT INTO public.sessions (id, batch_id, status)
SELECT public.fixture_id(n), public.fixture_id(10), 'ended' FROM generate_series(101, 132) n;
INSERT INTO public.attendances (session_id, user_id, source) VALUES (public.fixture_id(101), :'student_uid', 'manual');
SET LOCAL ROLE authenticated;
DO $$ BEGIN PERFORM public.fixture_expect_average('1/32 rounds to 3.13 before average with 3.87', 4); END $$;
ROLLBACK;
