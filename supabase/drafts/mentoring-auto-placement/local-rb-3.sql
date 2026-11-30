\set ON_ERROR_STOP on
SELECT pg_temp.ok((SELECT count(*) FROM pg_proc WHERE proname = 'mentoring_auto_place_order_v1') = 1, 're-apply after rollback succeeded');
SELECT pg_temp.ok(pg_temp.fp() = :'f1', 're-apply reproduces the first apply catalog fingerprint');
SELECT pg_temp.mk_order(71, 25, 4, 'expert', now());
SELECT pg_temp.ok(pg_temp.open_b(5, 2)->>'code' = 'ok', 'open the P3 batch after re-apply');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.checkout_bundle_placements_v2 WHERE auto_placed AND admin_id IS NOT NULL AND order_id = pg_temp.id(5, 71)), 'an automatic placement exists');
SELECT pg_temp.fp() AS f3 \gset
\echo EXPECT_ABORT_BELOW
\set ON_ERROR_STOP off
