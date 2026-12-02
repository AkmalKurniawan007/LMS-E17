-- Offline draft only. Review the pending queue before any real rollback:
-- it can reopen eligibility until the first session begins.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
DO $patch$
DECLARE
  target regprocedure := to_regprocedure('public.mentoring_registration_readiness_v1(uuid,integer)');
  cutoff_body text;
  restored_body text;
BEGIN
  SELECT p.prosrc INTO cutoff_body FROM pg_proc p WHERE p.oid = target
    AND md5(p.prosrc) = '7040dda447e306846b66a25261c8f396'
    AND p.proowner = 'postgres'::regrole AND p.proacl::text = '{postgres=X/postgres}'
    AND p.prokind = 'f' AND p.provolatile = 's' AND NOT p.prosecdef AND NOT p.proisstrict
    AND p.prorettype = 'text'::regtype AND NOT p.proretset
    AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
    AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp'];
  IF NOT FOUND THEN RAISE EXCEPTION 'rollback baseline drift: readiness body or attributes mismatch'; END IF;

  restored_body := replace(cutoff_body, E'  v_last_order integer;\n',
    E'  v_last_order integer;\n  v_first_start timestamptz;\n');
  restored_body := replace(restored_body, E'    v_last_order := v_session.order_number;\n',
    E'    v_last_order := v_session.order_number;\n    v_first_start := coalesce(v_first_start, v_start);\n');
  restored_body := replace(restored_body, '(clock_timestamp() AT TIME ZONE v_zone)::date >= v_batch.start_date',
    'v_first_start <= clock_timestamp()');
  IF md5(restored_body) <> 'f8f87a124503bc7a7742e4680b08bdb7' THEN
    RAISE EXCEPTION 'rollback patch produced an unexpected readiness body';
  END IF;
  EXECUTE replace(pg_get_functiondef(target), cutoff_body, restored_body);
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = target) IS DISTINCT FROM md5(restored_body) THEN
    RAISE EXCEPTION 'rollback replacement failed readiness fingerprint verification';
  END IF;
END;
$patch$;
COMMIT;
