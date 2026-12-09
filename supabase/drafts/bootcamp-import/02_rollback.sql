BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;
DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'bootcamp_rollback_requires_postgres';
  END IF;
END $$;
-- DROP removes FK triggers from both parent tables. Take those locks first, in RPC order,
-- and abort rather than queue behind live traffic. The child locks protect the emptiness checks.
LOCK TABLE public.users, public.enrollments, public.bootcamp_participant_profiles,
  public.bootcamp_document_requirements IN ACCESS EXCLUSIVE MODE NOWAIT;
DO $$
BEGIN
  IF row_security_active('public.bootcamp_participant_profiles'::regclass)
    OR row_security_active('public.bootcamp_document_requirements'::regclass) THEN
    RAISE EXCEPTION 'rollback_bootcamp_visibility_drift';
  END IF;
  IF EXISTS (SELECT FROM public.bootcamp_document_requirements) THEN
    RAISE EXCEPTION 'rollback_bootcamp_has_markers';
  END IF;
  IF EXISTS (SELECT FROM public.bootcamp_participant_profiles) THEN
    RAISE EXCEPTION 'rollback_bootcamp_has_profiles';
  END IF;
END $$;
DROP FUNCTION public.bootcamp_import_participant_v1(uuid,uuid,uuid,text,text,text,text,text);
DROP TABLE public.bootcamp_document_requirements, public.bootcamp_participant_profiles;
NOTIFY pgrst, 'reload schema';
COMMIT;
