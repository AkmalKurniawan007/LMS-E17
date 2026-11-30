SELECT test.ok(to_regclass('public.video_access_duration_config') IS NOT NULL, 'draft applied');
INSERT INTO public.video_access_duration_config(program_id, package, months) VALUES ('20000000-0000-0000-0000-000000000001', 'expert', 6);
\set ON_ERROR_STOP off
