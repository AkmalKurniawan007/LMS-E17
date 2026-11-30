\set ON_ERROR_STOP on
SELECT pg_temp.fp() AS f2 \gset
SELECT pg_temp.ok(:'f2' = :'f0', 'rollback restores the exact baseline catalog fingerprint (functions, ACLs, owners, columns, constraints, triggers, RLS)');
SELECT pg_temp.ok((SELECT md5(prosrc) = '00d2bf06e8d61036dec3db785ffe68c0' FROM pg_proc WHERE proname = 'guard_enrollments_canonical_order'), 'guard md5 equals the captured baseline');
SELECT pg_temp.ok((SELECT md5(prosrc) = 'f28327fe113f7396b3f4baede7c846cb' FROM pg_proc WHERE proname = 'set_mentoring_batch_registration_v1'), 'setter body equals the stage-1 draft');
SELECT pg_temp.ok((SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_placements_v2'::regclass AND attname = 'admin_id')
  AND NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_placements_v2'::regclass AND attname = 'auto_placed' AND NOT attisdropped), 'admin_id NOT NULL again and auto_placed gone');
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM pg_proc WHERE proname IN ('mentoring_auto_place_order_v1', 'mentoring_place_order_v1', 'mentoring_fill_queue_internal_v1', 'list_mentoring_waiting_orders_v1', 'get_my_mentoring_placements_v1'))
  AND to_regclass('public.mentoring_placement_permits') IS NULL AND to_regclass('public.mentoring_placement_waiting') IS NULL, 'every new object is dropped');
-- The baseline admin path still works after rollback.
SELECT pg_temp.mk_order(70, 24, 1, 'expert', now());
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1, 1), format('SELECT public.admin_place_checkout_bundle_v2(%L, %L, %L)', pg_temp.id(5, 70), pg_temp.id(4, 9),
  (SELECT scope_hash FROM public.checkout_orders WHERE id = pg_temp.id(5, 70))))->>'replayed' = 'false', 'baseline admin placement works after rollback');
