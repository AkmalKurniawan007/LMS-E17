-- Offline draft only. Reverts 01_apply.sql. Refuses while any configuration, grant expiry or error row exists:
-- dropping those tables would silently turn limited grants into lifetime grants. Archive them first (operator decision),
-- then delete the rows and re-run. module_access_grants.expires_at values already stamped stay (they are ordinary data
-- and enforced by existing readers); this rollback never rewrites grant rows.
BEGIN;
LOCK TABLE public.module_access_grants, public.checkout_bundle_grants IN SHARE ROW EXCLUSIVE MODE;
DO $rb$
BEGIN
  IF to_regclass('public.video_access_duration_config') IS NULL THEN RAISE EXCEPTION 'Draft is not applied; nothing to roll back'; END IF;
  IF EXISTS (SELECT FROM public.video_access_duration_config) OR EXISTS (SELECT FROM public.video_access_grant_expiry)
    OR EXISTS (SELECT FROM public.video_access_duration_errors) THEN
    RAISE EXCEPTION 'Refusing rollback: duration configuration, grant expiry or error rows exist; archive and clear them deliberately first';
  END IF;
END $rb$;
DROP TRIGGER trg_video_access_record_module_expiry ON public.module_access_grants;
DROP TRIGGER trg_video_access_record_bundle_expiry ON public.checkout_bundle_grants;
DROP TRIGGER trg_video_access_stamp_config ON public.video_access_duration_config;
DROP FUNCTION public.video_access_record_module_expiry_v1();
DROP FUNCTION public.video_access_record_bundle_expiry_v1();
DROP FUNCTION public.video_access_log_error_v1(text, uuid, text, text);
DROP FUNCTION public.video_access_stamp_config_v1();
DROP TABLE public.video_access_grant_expiry;
DROP TABLE public.video_access_duration_errors;
DROP TABLE public.video_access_duration_config;
COMMIT;
