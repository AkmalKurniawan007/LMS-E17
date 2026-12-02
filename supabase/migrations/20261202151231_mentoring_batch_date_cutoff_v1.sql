-- Applied to the shared Supabase database as migration 20261202151231 (mentoring_batch_date_cutoff_v1) on 2026-12-02.
-- md5 of applied content: 0195ed0e617b8c67f4fb4700b15cbe78. Source: supabase/drafts/mentoring-batch-date-cutoff/01_apply.sql. Rollback: supabase/drafts/mentoring-batch-date-cutoff/02_rollback.sql.
-- Offline draft only. Not approved for a shared database.
BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
DO $patch$
DECLARE
  target regprocedure := to_regprocedure('public.mentoring_registration_readiness_v1(uuid,integer)');
  old_body text;
  new_body text;
BEGIN
  SELECT p.prosrc INTO old_body FROM pg_proc p WHERE p.oid = target
    AND md5(p.prosrc) = 'f8f87a124503bc7a7742e4680b08bdb7'
    AND p.proowner = 'postgres'::regrole AND p.proacl::text = '{postgres=X/postgres}'
    AND p.prokind = 'f' AND p.provolatile = 's' AND NOT p.prosecdef AND NOT p.proisstrict
    AND p.prorettype = 'text'::regtype AND NOT p.proretset
    AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'plpgsql')
    AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp'];
  IF NOT FOUND THEN RAISE EXCEPTION 'apply baseline drift: readiness body or attributes mismatch'; END IF;

  new_body := replace(old_body, E'  v_first_start timestamptz;\n', '');
  new_body := replace(new_body, E'    v_first_start := coalesce(v_first_start, v_start);\n', '');
  new_body := replace(new_body, 'v_first_start <= clock_timestamp()',
    '(clock_timestamp() AT TIME ZONE v_zone)::date >= v_batch.start_date');
  IF md5(new_body) <> '7040dda447e306846b66a25261c8f396' THEN
    RAISE EXCEPTION 'apply patch produced an unexpected readiness body';
  END IF;
  EXECUTE replace(pg_get_functiondef(target), old_body, new_body);
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = target) IS DISTINCT FROM md5(new_body) THEN
    RAISE EXCEPTION 'apply replacement failed readiness fingerprint verification';
  END IF;
END;
$patch$;
COMMIT;
