-- Offline draft only. Reverts 01_apply.sql (does NOT touch video_access_duration_v1). Refuses while override audit rows exist:
-- dropping the audit table would erase who changed what. Archive them first (operator decision), delete, then re-run.
-- video_access_grant_expiry rows already overridden stay (ordinary data, still enforced by readers); grant and payment rows are never touched.
BEGIN;
DO $rb$
BEGIN
  IF to_regclass('public.video_access_override_audit') IS NULL THEN RAISE EXCEPTION 'Draft is not applied; nothing to roll back'; END IF;
  IF EXISTS (SELECT FROM public.video_access_override_audit) THEN
    RAISE EXCEPTION 'Refusing rollback: override audit rows exist; archive and clear them deliberately first';
  END IF;
END $rb$;
DROP FUNCTION public.admin_set_video_access_expiry_v1(uuid, text, uuid, text, integer);
DROP FUNCTION public.admin_list_video_access_buyers_v1(uuid);
DROP TABLE public.video_access_override_audit;
COMMIT;
