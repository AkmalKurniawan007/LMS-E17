-- Baca saja: pastikan CHECK lama persis 1..10 di kedua tabel.
DO $pf$
BEGIN
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.sessions'::regclass AND conname = 'sessions_order_number_check')
     IS DISTINCT FROM 'CHECK (((order_number >= 1) AND (order_number <= 10)))' THEN
    RAISE EXCEPTION 'preflight_sessions_check_unexpected';
  END IF;
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.program_sessions'::regclass AND conname = 'program_sessions_order_number_check')
     IS DISTINCT FROM 'CHECK (((order_number >= 1) AND (order_number <= 10)))' THEN
    RAISE EXCEPTION 'preflight_program_sessions_check_unexpected';
  END IF;
END $pf$;
