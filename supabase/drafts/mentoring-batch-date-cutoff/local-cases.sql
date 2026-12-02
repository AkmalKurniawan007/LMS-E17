\set ON_ERROR_STOP on
BEGIN;
-- Deliberately differs from every batch timezone; a session-local date is wrong.
SET LOCAL TIME ZONE 'America/Los_Angeles';

CREATE FUNCTION pg_temp.expect_readiness(label text, expected text, capacity integer DEFAULT 5)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  actual text := public.mentoring_registration_readiness_v1('20000000-0000-0000-0000-000000000001', capacity);
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION '%: expected %, got %', label, expected, actual;
  END IF;
END;
$$;

DO $$
DECLARE
  b CONSTANT uuid := '20000000-0000-0000-0000-000000000001';
  today date := (clock_timestamp() AT TIME ZONE 'Asia/Makassar')::date;
BEGIN
  UPDATE public.batches SET start_date = today + 2, end_date = today + 8 WHERE id = b;
  UPDATE public.sessions SET scheduled_at = (today + order_number + 1)::timestamp AT TIME ZONE 'UTC'
  WHERE batch_id = b AND order_number BETWEEN 1 AND 4;
  PERFORM pg_temp.expect_readiness('before local start date (real clock)', 'ready');
  PERFORM pg_temp.expect_readiness('below active capacity', 'capacity_below_active', 1);

  UPDATE public.sessions SET started_at = clock_timestamp() WHERE batch_id = b AND order_number = 1;
  PERFORM pg_temp.expect_readiness('already started before start date', 'cutoff_passed');
  UPDATE public.sessions SET started_at = NULL, end_time = '09:00' WHERE batch_id = b AND order_number = 1;
  PERFORM pg_temp.expect_readiness('bad wall-clock schedule', 'invalid_schedule');
  UPDATE public.sessions SET end_time = '11:00', meeting_link_status = 'pending' WHERE batch_id = b AND order_number = 1;
  PERFORM pg_temp.expect_readiness('link not approved', 'invalid_meeting_link');
  UPDATE public.sessions SET meeting_link_status = 'approved' WHERE batch_id = b AND order_number = 1;
  UPDATE public.batches SET timezone = 'UTC' WHERE id = b;
  PERFORM pg_temp.expect_readiness('unknown batch zone', 'invalid_timezone');
  UPDATE public.batches SET timezone = 'WITA', start_date = today WHERE id = b;
  PERFORM pg_temp.expect_readiness('local start date with first session still in the future (real clock)', 'cutoff_passed');
END;
$$;

-- Pin only the test definition's clock to verify exact midnight, then roll back
-- the instrumentation along with the fixtures. The real body ran above.
DO $$
DECLARE
  b CONSTANT uuid := '20000000-0000-0000-0000-000000000001';
  definition text := pg_get_functiondef('public.mentoring_registration_readiness_v1(uuid,integer)'::regprocedure);
  boundary record;
BEGIN
  IF definition NOT LIKE '%clock_timestamp()%' THEN
    RAISE EXCEPTION 'fixture could not pin readiness clock';
  END IF;
  UPDATE public.batches SET start_date = date '2032-12-05', end_date = date '2032-12-12' WHERE id = b;
  UPDATE public.sessions SET scheduled_at = (date '2032-12-06' + order_number)::timestamp AT TIME ZONE 'UTC'
  WHERE batch_id = b AND order_number BETWEEN 1 AND 4;

  FOR boundary IN SELECT * FROM (VALUES
    ('WIB', timestamptz '2032-12-04 17:00:00+00'),
    ('WITA', timestamptz '2032-12-04 16:00:00+00'),
    ('WIT', timestamptz '2032-12-04 15:00:00+00')
  ) AS cases(zone, midnight) LOOP
    UPDATE public.batches SET timezone = boundary.zone WHERE id = b;
    EXECUTE replace(definition, 'clock_timestamp()', format('%L::timestamptz', boundary.midnight - interval '1 microsecond'));
    PERFORM pg_temp.expect_readiness(boundary.zone || ' one microsecond before midnight', 'ready');
    EXECUTE replace(definition, 'clock_timestamp()', format('%L::timestamptz', boundary.midnight));
    PERFORM pg_temp.expect_readiness(boundary.zone || ' at midnight while UTC is on the previous date', 'cutoff_passed');
  END LOOP;
END;
$$;
ROLLBACK;
\echo 'OK: real readiness and exact WIB/WITA/WIT midnight boundaries'
