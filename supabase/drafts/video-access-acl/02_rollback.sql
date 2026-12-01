-- REVIEW ONLY (C7a rollback): restores the captured arwdDxtm grants for anon and authenticated.
-- Always safe (no data is touched). Re-opens the TRUNCATE/REFERENCES/TRIGGER exposure.
BEGIN;
SET LOCAL lock_timeout = '5s';
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.video_access TO anon, authenticated;
DO $maintain$ BEGIN
  IF current_setting('server_version_num')::int >= 170000 THEN
    EXECUTE 'GRANT MAINTAIN ON public.video_access TO anon, authenticated';
  END IF;
END $maintain$;
NOTIFY pgrst, 'reload schema';
COMMIT;
