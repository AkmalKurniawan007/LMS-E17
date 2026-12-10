-- Hapus batas atas 10 pada nomor urut sesi batch dan kurikulum program. Nomor tetap wajib >= 1.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $ap$
BEGIN
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.sessions'::regclass AND conname = 'sessions_order_number_check')
     IS DISTINCT FROM 'CHECK (((order_number >= 1) AND (order_number <= 10)))'
  OR (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.program_sessions'::regclass AND conname = 'program_sessions_order_number_check')
     IS DISTINCT FROM 'CHECK (((order_number >= 1) AND (order_number <= 10)))' THEN
    RAISE EXCEPTION 'apply_precondition_failed';
  END IF;
END $ap$;
ALTER TABLE public.sessions DROP CONSTRAINT sessions_order_number_check,
  ADD CONSTRAINT sessions_order_number_check CHECK (order_number >= 1);
ALTER TABLE public.program_sessions DROP CONSTRAINT program_sessions_order_number_check,
  ADD CONSTRAINT program_sessions_order_number_check CHECK (order_number >= 1);
COMMIT;
