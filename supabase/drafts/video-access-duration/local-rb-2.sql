\set ON_ERROR_STOP on
SELECT test.ok(to_regclass('public.video_access_duration_config') IS NOT NULL AND to_regclass('public.video_access_grant_expiry') IS NOT NULL, 'rollback refused while rows exist');
DELETE FROM public.video_access_duration_config;
