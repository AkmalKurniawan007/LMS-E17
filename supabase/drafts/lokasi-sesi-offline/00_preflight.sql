-- READ-ONLY preflight. Raises (non-zero exit under ON_ERROR_STOP) if not safe to apply.
DO $pf$
DECLARE n int; off int;
BEGIN
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema='public' AND table_name='sessions'
     AND column_name IN ('location_type','location_name','location_maps_url');
  IF n <> 0 THEN RAISE EXCEPTION 'preflight: % location column(s) already exist', n; END IF;

  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema='public' AND table_name='sessions'
     AND ((column_name='session_type' AND udt_name='varchar')
       OR (column_name IN ('id','batch_id','order_number') ));
  IF n <> 4 THEN RAISE EXCEPTION 'preflight: sessions lacks expected columns (session_type varchar, id, batch_id, order_number)'; END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.sessions'::regclass AND conname LIKE 'sessions_location_%') THEN
    RAISE EXCEPTION 'preflight: location constraints already exist';
  END IF;

  SELECT count(*) INTO off FROM public.sessions WHERE session_type='offline';
  RAISE NOTICE 'preflight OK: offline sessions = %, total = %', off, (SELECT count(*) FROM public.sessions);
END $pf$;
