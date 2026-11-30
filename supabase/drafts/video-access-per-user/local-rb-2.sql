ROLLBACK;  -- the refused rollback left an aborted transaction open
\set ON_ERROR_STOP on
SELECT test.ok(to_regclass('public.video_access_override_audit') IS NOT NULL AND to_regprocedure('public.admin_set_video_access_expiry_v1(uuid,text,uuid,text,integer)') IS NOT NULL, 'rollback refused while audit rows exist');
DELETE FROM public.video_access_override_audit;
\set ON_ERROR_STOP off
