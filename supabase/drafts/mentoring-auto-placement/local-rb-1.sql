\set ON_ERROR_STOP on
SELECT pg_temp.fp() AS f1 \gset
SELECT pg_temp.ok(:'f1' <> :'f0', 'apply changed the catalog');
SELECT pg_temp.ok((SELECT md5(prosrc) <> '00d2bf06e8d61036dec3db785ffe68c0' FROM pg_proc WHERE proname = 'guard_enrollments_canonical_order'), 'guard is patched after apply');
SELECT pg_temp.ok(to_regclass('public.mentoring_placement_permits') IS NOT NULL, 'new objects exist after apply');
