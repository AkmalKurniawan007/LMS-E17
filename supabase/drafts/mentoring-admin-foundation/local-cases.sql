\set ON_ERROR_STOP on
\set target '20000000-0000-0000-0000-000000000001'
\set legacy '20000000-0000-0000-0000-000000000002'
\set admin '00000000-0000-0000-0000-000000000001'
\set student '00000000-0000-0000-0000-000000000003'
\set mentor '00000000-0000-0000-0000-000000000002'
CREATE FUNCTION pg_temp.ok(actual boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END
$$;
CREATE FUNCTION pg_temp.open_code(batch uuid, capacity integer DEFAULT 3) RETURNS text LANGUAGE sql AS $$
  SELECT public.set_mentoring_batch_registration_v1(batch, true, capacity)->>'code'
$$;
CREATE TEMP TABLE baseline AS SELECT * FROM public.batches;
SET ROLE authenticated;
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1(NULL)->>'code' = 'forbidden', 'authenticated without identity');
SET request.jwt.claim.sub TO :'student';
SET request.jwt.claim.role TO 'admin';
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1(:'target')->>'code' = 'forbidden', 'stored role beats claim on read');
SELECT pg_temp.ok(pg_temp.open_code(:'target') = 'forbidden', 'stored role beats claim on mutation');
RESET ROLE;
SELECT pg_temp.ok((SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = 'public.mentoring_batch_registration'::regclass)
  AND NOT EXISTS (SELECT FROM pg_catalog.pg_policy WHERE polrelid = 'public.mentoring_batch_registration'::regclass),
  'config RLS enabled with no policies');
SELECT pg_temp.ok(NOT has_table_privilege(subject, 'public.mentoring_batch_registration',
    'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'), subject || ' has no config table ACL'),
  pg_temp.ok(has_function_privilege(subject, 'public.get_mentoring_batch_registration_v1(uuid)', 'EXECUTE') = allowed
    AND has_function_privilege(subject, 'public.set_mentoring_batch_registration_v1(uuid,boolean,integer)', 'EXECUTE') = allowed,
    subject || ' read/set EXECUTE matches contract'),
  pg_temp.ok(NOT has_function_privilege(subject, 'public.mentoring_registration_readiness_v1(uuid,integer)', 'EXECUTE'),
    subject || ' cannot execute the readiness helper')
FROM (VALUES ('anon', false), ('authenticated', true), ('service_role', false)) AS access(subject, allowed);
SET request.jwt.claim.sub TO :'admin';
SET ROLE authenticated;
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1(NULL)->>'code' = 'batch_not_found' AND pg_temp.open_code(NULL) = 'batch_not_found', 'missing batch');
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1('20000000-0000-0000-0000-000000000099')->>'code' = 'batch_not_found'
  AND pg_temp.open_code('20000000-0000-0000-0000-000000000099') = 'batch_not_found', 'unknown batch');
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1(:'legacy') @> '{"code":"ok","configured_open":false,"effective_open":false,"capacity":null}', 'legacy reads as draft');
SELECT pg_temp.ok(public.set_mentoring_batch_registration_v1(:'legacy', false, 33) @> '{"code":"ok","configured_open":false,"capacity":null}', 'closing unconfigured batch is no-op');
SELECT pg_temp.ok(pg_temp.open_code(:'target', 0) = 'invalid_capacity' AND pg_temp.open_code(:'target', NULL) = 'invalid_capacity'
  AND pg_temp.open_code(:'target', -1) = 'invalid_capacity', 'capacity must be positive');
SELECT pg_temp.ok(pg_temp.open_code(:'target', 1) = 'capacity_below_active', 'capacity below active enrollment count');
RESET ROLE;
BEGIN;
UPDATE public.users SET role = 'siswa' WHERE id = :'admin';
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok(pg_temp.open_code(:'target') = 'forbidden', 'demotion takes effect on next RPC');
ROLLBACK;

-- Test one invalid source change at a time, rolling back all changes, including any accidental write.
CREATE FUNCTION pg_temp.reject_open(change_sql text, expected text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE change_sql;
    SET LOCAL ROLE authenticated;
    PERFORM pg_temp.ok(pg_temp.open_code('20000000-0000-0000-0000-000000000001') = expected, label);
    RAISE SQLSTATE 'P0002';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
END
$$;
SELECT pg_temp.reject_open('DELETE FROM public.batch_mentors', 'mentor_required', 'missing mentor');
SELECT pg_temp.reject_open($$UPDATE public.users SET role = 'siswa' WHERE role = 'mentor'$$, 'mentor_required', 'assigned user is not a mentor');
SELECT pg_temp.reject_open('DELETE FROM public.marketing_programs', 'program_not_mapped', 'program not mapped');
SELECT pg_temp.reject_open($$UPDATE public.batches SET timezone = 'UTC'$$, 'invalid_timezone', 'unknown timezone');
SELECT pg_temp.reject_open($$UPDATE public.batches SET status = 'selesai'$$, 'batch_ineligible', 'completed batch');
SELECT pg_temp.reject_open('UPDATE public.batches SET end_date = NULL', 'invalid_batch_dates', 'missing end date');
SELECT pg_temp.reject_open('UPDATE public.batches SET end_date = start_date + 2', 'invalid_schedule', 'schedule outside batch dates');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET session_type = 'offline' WHERE order_number = 4$$, 'session_count', 'missing online session');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET session_type = 'online' WHERE order_number = 5$$, 'session_count', 'surplus online session');
SELECT pg_temp.reject_open('UPDATE public.sessions SET order_number = 1 WHERE order_number = 2', 'invalid_schedule', 'duplicate order number');
SELECT pg_temp.reject_open('UPDATE public.sessions SET scheduled_at = NULL WHERE order_number = 1', 'invalid_schedule', 'missing session date');
SELECT pg_temp.reject_open('UPDATE public.sessions SET start_time = NULL WHERE order_number = 1', 'invalid_schedule', 'missing local start time');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET meeting_link_status = 'pending' WHERE order_number = 1$$, 'invalid_meeting_link', 'link pending');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET meeting_link = 'http://meet.example.test' WHERE order_number = 1$$, 'invalid_meeting_link', 'non HTTPS link');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET meeting_link = 'https:///example.test' WHERE order_number = 1$$, 'invalid_meeting_link', 'empty URL authority');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET end_time = '09:59' WHERE order_number = 1$$, 'invalid_schedule', 'invalid time range');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET end_time = '24:00' WHERE order_number = 1$$, 'invalid_schedule', 'midnight must not roll into next day');
SELECT pg_temp.reject_open('UPDATE public.sessions SET scheduled_at = scheduled_at - interval ''1 day'' WHERE order_number = 2', 'invalid_schedule', 'duplicate timestamps or overlap');
SELECT pg_temp.reject_open('UPDATE public.sessions SET scheduled_at = scheduled_at + interval ''1 hour'' WHERE order_number = 1; UPDATE public.sessions SET scheduled_at = scheduled_at - interval ''1 day'', start_time = ''10:30'' WHERE order_number = 2', 'invalid_schedule', 'non-identical overlapping slots');
SELECT pg_temp.reject_open('UPDATE public.sessions SET scheduled_at = scheduled_at + interval ''3 days'' WHERE order_number = 1', 'invalid_schedule', 'out of chronological order');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET status = 'ongoing' WHERE order_number = 1$$, 'cutoff_passed', 'already ongoing despite future dates');
SELECT pg_temp.reject_open($$UPDATE public.sessions SET started_at = now() WHERE order_number = 1$$, 'cutoff_passed', 'historically started despite future dates');

-- With a non-Indonesian DB session timezone, encode a fixed local wall clock
-- near the current instant, and force the date token to UTC midnight.
SET TIME ZONE 'America/Los_Angeles';
BEGIN;
DO $$
DECLARE
  zone text;
  abbreviation text;
  at_local timestamp;
BEGIN
  FOR zone, abbreviation IN SELECT * FROM (VALUES ('Asia/Makassar','WITA'), ('Asia/Jayapura','WIT'), ('Asia/Jakarta','WIB')) AS z LOOP
    at_local := (clock_timestamp() + interval '25 minutes') AT TIME ZONE zone;
    UPDATE public.batches SET start_date = at_local::date, end_date = at_local::date + 4, timezone = abbreviation, status = 'berjalan' WHERE program_id IS NOT NULL;
    UPDATE public.sessions SET scheduled_at = (at_local::date + order_number - 1)::timestamp AT TIME ZONE 'UTC',
        start_time = CASE WHEN order_number = 1 THEN at_local::time ELSE time '10:00' END,
        end_time = CASE WHEN order_number = 1 THEN time '23:59:59.999999' ELSE time '11:00' END
      WHERE order_number BETWEEN 1 AND 4;
    SET LOCAL ROLE authenticated;
    PERFORM pg_temp.ok(pg_temp.open_code('20000000-0000-0000-0000-000000000001') = 'ok', abbreviation || ' before local start with a UTC date token');
    RESET ROLE;
    at_local := (clock_timestamp() - interval '25 minutes') AT TIME ZONE zone;
    UPDATE public.batches SET start_date = at_local::date, end_date = at_local::date + 4 WHERE program_id IS NOT NULL;
    UPDATE public.sessions SET scheduled_at = (at_local::date + order_number - 1)::timestamp AT TIME ZONE 'UTC', start_time = at_local::time WHERE order_number = 1;
    UPDATE public.sessions SET scheduled_at = (at_local::date + order_number - 1)::timestamp AT TIME ZONE 'UTC' WHERE order_number BETWEEN 2 AND 4;
    SET LOCAL ROLE authenticated;
    PERFORM pg_temp.ok(pg_temp.open_code('20000000-0000-0000-0000-000000000001') = 'cutoff_passed', abbreviation || ' after local start');
    RESET ROLE;
  END LOOP;
END
$$;
ROLLBACK;
RESET TIME ZONE;

SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.mentoring_batch_registration), 'reads, invalid opens, and legacy close created no rows');
SET ROLE authenticated;
SELECT pg_temp.ok(public.set_mentoring_batch_registration_v1(:'target', true, 2) =
  '{"code":"ok","capacity":2,"configured_open":true,"effective_open":true,"readiness":"ready"}'::jsonb, 'explicit open, bounded payload, inactive roster row excluded');
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1(:'target') @> '{"code":"ok","capacity":2,"configured_open":true,"effective_open":true}', 'read configured open');
RESET ROLE;
UPDATE public.sessions SET status = 'completed' WHERE order_number = 1;
DELETE FROM public.batch_mentors WHERE batch_id = :'target';
SET ROLE authenticated;
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1(:'target') @> '{"effective_open":false,"configured_open":true,"readiness":"mentor_required"}', 'read revalidates after schedule and mentor change');
SELECT pg_temp.ok(public.set_mentoring_batch_registration_v1(:'target', false, -1) @> '{"code":"ok","capacity":2,"configured_open":false,"effective_open":false}', 'close works independently of readiness and preserves capacity');
SELECT pg_temp.ok(public.get_mentoring_batch_registration_v1(:'target') @> '{"code":"ok","capacity":2,"configured_open":false}', 'read closed');
RESET ROLE;
SELECT pg_temp.ok(NOT EXISTS (SELECT 1 FROM public.mentoring_batch_registration WHERE batch_id = :'legacy')
  AND NOT EXISTS (TABLE public.batches EXCEPT TABLE baseline)
  AND (SELECT count(*) FROM public.enrollments) = 3, 'untouched old batches and enrollment rows');
