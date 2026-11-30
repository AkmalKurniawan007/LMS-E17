\getenv sock PGSOCK
INSERT INTO public.users (id, email, full_name, role)
SELECT pg_temp.id(1, k), 'queue' || k || '@example.test', 'Buyer ' || k, 'siswa' FROM generate_series(1001, 1325) k;
SELECT count(pg_temp.mk_order(k, k, 1, 'expert', now() + (k-1400) * interval '1 second')) FROM generate_series(1001, 1325) k;
CREATE TEMP TABLE fin0 AS SELECT pg_temp.fin() AS h;
INSERT INTO public.mentoring_batch_registration VALUES (pg_temp.id(4, 1), 1, true), (pg_temp.id(4, 2), 325, false);
SELECT pg_temp.ok(pg_temp.svc(1001)->>'code' = 'placed', 'seed the only seat');

SELECT dblink_connect('held', format('host=%s dbname=mentoring_auto_synthetic user=postgres', :'sock'));
SELECT dblink_exec('held', 'BEGIN');
SELECT pg_temp.ok((SELECT count(*) = 3 FROM dblink('held', format('SELECT 1 FROM public.users WHERE id IN (%L,%L,%L) FOR UPDATE',
  pg_temp.id(1, 1001), pg_temp.id(1, 1002), pg_temp.id(1, 1325))) AS t(x int)), 'second transaction holds the replay, head and target buyer rows');
-- The other transaction keeps the buyer rows locked until AFTER each assertion. A timeout
-- is just a test guard: waiting/unavailable are distinct outcomes, not elapsed-time assertions.
SET lock_timeout = '500ms';
SELECT pg_temp.ok(pg_temp.svc(1325) = '{"code":"waiting","reason":"batch_full"}', 'full program with 324 waiting orders exits without locking the queue head');
SELECT pg_temp.ok(pg_temp.svc(1001) = jsonb_build_object('code','placed','batch_id',pg_temp.id(4,1),'replayed',true), 'replay of a full batch returns the placement without locking its buyer');
SELECT pg_temp.close_b(1);
SELECT pg_temp.ok(pg_temp.svc(1325) = '{"code":"waiting","reason":"no_open_batch"}', 'closed program with 324 waiting orders exits without locking the queue head');
UPDATE public.mentoring_batch_registration SET is_open = true WHERE batch_id = pg_temp.id(4, 2);
SELECT pg_temp.ok(pg_temp.svc(1325)->>'code' = 'unavailable', 'transient failure at FIFO head defers the call rather than bypassing the buyer');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.checkout_bundle_placements_v2), 'transient head lock never lets a follower take a seat');
SELECT dblink_exec('held', 'COMMIT');
SELECT dblink_disconnect('held');
RESET lock_timeout;

SELECT pg_temp.ok(pg_temp.svc(1325) = '{"code":"waiting","reason":"queue_pending"}', 'late target remains waiting beyond first bounded FIFO slice');
SELECT pg_temp.ok((SELECT array_agg(order_id ORDER BY order_id) = ARRAY(SELECT pg_temp.id(5,k) FROM generate_series(1001, 1021) k)
  FROM public.checkout_bundle_placements_v2), 'owner call placed exactly the first 20 unplaced FIFO orders');
SELECT pg_temp.ok(pg_temp.svc(1042) = '{"code":"waiting","reason":"queue_pending"}', 'repeat advances the next slice without falling through to the target');
SELECT pg_temp.ok((SELECT array_agg(order_id ORDER BY order_id) = ARRAY(SELECT pg_temp.id(5,k) FROM generate_series(1001, 1041) k)
  FROM public.checkout_bundle_placements_v2), 'second owner call placed the next 20 FIFO orders');
SELECT pg_temp.ok(pg_temp.open_b(2, 325)->>'code' = 'ok', 'Admin can open or re-save registration');
SELECT pg_temp.ok((SELECT array_agg(order_id ORDER BY order_id) = ARRAY(SELECT pg_temp.id(5,k) FROM generate_series(1001, 1061) k)
  FROM public.checkout_bundle_placements_v2), 'Admin open consumes the same bounded FIFO slice');
SELECT pg_temp.ok(pg_temp.svc(1062)->>'code' = 'placed', 'target at the new FIFO head is placed');
SELECT pg_temp.ok(pg_temp.fin() = (SELECT h FROM fin0), 'all bounded fills leave payment/financial records identical');
SELECT pg_temp.close_b(2);
SELECT pg_temp.mk_order(1401, 1001, 1, 'complete', now());
SELECT pg_temp.ok(pg_temp.svc(1401) = jsonb_build_object('code','placed','batch_id',pg_temp.id(4,1),'replayed',false), 'no-seat exception can reuse the upgrade enrollment');
SELECT pg_temp.ok((SELECT count(*) = 62 FROM public.enrollments) AND (SELECT count(*) = 1 FROM public.enrollments WHERE user_id = pg_temp.id(1,1001)), 'no-seat reuse never issues a new enrollment');
SELECT 'ALL_QUEUE_CASES_PASSED';
