\set ON_ERROR_STOP on
SELECT pg_temp.ok(pg_temp.fp() = :'f3', 'rollback with automatic placements aborts without changing anything');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.checkout_bundle_placements_v2 WHERE auto_placed) AND to_regclass('public.mentoring_placement_permits') IS NOT NULL, 'automatic placement and new objects intact');
SELECT 'ALL_ROLLBACK_PASSED';
