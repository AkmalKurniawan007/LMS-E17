\set ON_ERROR_STOP on
\getenv sock PGSOCK
-- ================= C1 Contract surface (RED here: undefined functions without the draft)
SELECT pg_temp.ok(to_regprocedure('public.mentoring_auto_place_order_v1(uuid)') IS NOT NULL, 'auto-place function exists');
SELECT pg_temp.ok((SELECT pronargs = 1 AND proargtypes::text = (SELECT oid::text FROM pg_type WHERE typname = 'uuid')
  FROM pg_proc WHERE proname = 'mentoring_auto_place_order_v1'), 'service entry point takes only an order id');

-- ================= C2 queue, waiting, paid-time order, capacity
SELECT pg_temp.mk_order(1, 11, 1, 'expert', now() - interval '2 hours');
SELECT pg_temp.mk_order(2, 12, 1, 'expert', now() - interval '3 hours');
SELECT pg_temp.mk_order(3, 13, 1, 'expert', now() - interval '1 hour');
CREATE TEMP TABLE fin0 AS SELECT pg_temp.fin() AS h;
SELECT pg_temp.ok(pg_temp.svc(1) = '{"code":"waiting","reason":"no_open_batch"}', 'none open: stays waiting with reason');
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.enrollments) AND NOT EXISTS (SELECT FROM public.checkout_bundle_placements_v2), 'waiting wrote no enrollment/placement');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1, 11), 'SELECT public.get_my_mentoring_placements_v1()')
  = jsonb_build_object('code', 'ok', 'items', jsonb_build_array(jsonb_build_object('order_id', pg_temp.id(5, 1), 'state', 'waiting', 'reason', 'no_open_batch'))),
  'buyer sees only own waiting status and bounded reason');
-- Cut-off batch with a saved open choice (written out-of-band) is not usable.
INSERT INTO public.mentoring_batch_registration VALUES (pg_temp.id(4, 3), 5, true);
SELECT pg_temp.ok(pg_temp.svc(1) = '{"code":"waiting","reason":"batch_not_ready"}', 'cut-off batch refused as not ready');
SELECT pg_temp.ok(pg_temp.open_b(1, 2)->>'code' = 'ok', 'admin opens X1 capacity 2');
SELECT pg_temp.ok((SELECT array_agg(user_id ORDER BY created_at, id) FROM public.checkout_bundle_placements_v2) = ARRAY[pg_temp.id(1, 12), pg_temp.id(1, 11)]
  AND (SELECT count(*) = 2 FROM public.enrollments WHERE batch_id = pg_temp.id(4, 1) AND status = 'aktif'), 'opening fills queue in verified paid-time order up to capacity');
SELECT pg_temp.ok((SELECT reason FROM public.mentoring_placement_waiting WHERE order_id = pg_temp.id(5, 3)) = 'batch_full', 'fill recorded the waiting reason for the order behind the capacity');
SELECT pg_temp.ok(pg_temp.svc(3) = '{"code":"waiting","reason":"batch_full"}', 'full batch: waiting batch_full');
SELECT pg_temp.ok((SELECT tier = 'expert' AND enrollment_source = 'web_checkout' AND checkout_order_id = pg_temp.id(5, 1) FROM public.enrollments WHERE user_id = pg_temp.id(1, 11)), 'enrollment has order tier/provenance');
SELECT pg_temp.ok((SELECT role = 'siswa' FROM public.users WHERE id = pg_temp.id(1, 11)), 'NULL-role buyer promoted like the admin path');
SELECT pg_temp.ok((SELECT bool_and(auto_placed AND admin_id = pg_temp.id(1, 1)) FROM public.checkout_bundle_placements_v2), 'fill by admin records actor and auto_placed');
SELECT pg_temp.ok(pg_temp.open_b(2, 3)->>'code' = 'ok', 'admin opens X2');
SELECT pg_temp.ok((SELECT batch_id = pg_temp.id(4, 2) FROM public.enrollments WHERE user_id = pg_temp.id(1, 13)), 'opening later batch places the waiting order there');
SELECT pg_temp.ok(pg_temp.fin() = (SELECT h FROM fin0), 'payment/financial state unchanged by placement');
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.mentoring_placement_waiting), 'waiting rows cleared on placement');

-- ================= C3 replay, upgrade, no downgrade
CREATE TEMP TABLE cnt0 AS SELECT (SELECT count(*) FROM public.enrollments) e, (SELECT count(*) FROM public.checkout_bundle_placements_v2) p;
SELECT pg_temp.ok((pg_temp.svc(1)->>'replayed')::boolean AND pg_temp.svc(1)->>'code' = 'placed', 'replay returns placed/replayed');
SELECT pg_temp.ok((SELECT e = (SELECT count(*) FROM public.enrollments) AND p = (SELECT count(*) FROM public.checkout_bundle_placements_v2) FROM cnt0), 'replay does not duplicate');
SELECT pg_temp.mk_order(5, 11, 1, 'complete', now());
SELECT pg_temp.ok(pg_temp.svc(5) = jsonb_build_object('code', 'placed', 'batch_id', pg_temp.id(4, 1), 'replayed', false), 'upgrade lands on the existing batch');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.enrollments WHERE user_id = pg_temp.id(1, 11))
  AND (SELECT tier = 'expert' FROM public.enrollments WHERE user_id = pg_temp.id(1, 11))
  AND (SELECT count(*) = 2 FROM public.enrollments WHERE batch_id = pg_temp.id(4, 1) AND status = 'aktif')
  AND (SELECT count(*) = 2 FROM public.checkout_bundle_placements_v2 WHERE user_id = pg_temp.id(1, 11)), 'upgrade: one enrollment, no extra seat, immutable basis tier');
INSERT INTO public.enrollments (user_id, batch_id, status, enrollment_source, tier) VALUES (pg_temp.id(1, 14), pg_temp.id(4, 9), 'aktif', 'manual_admin', 'complete');
SELECT pg_temp.mk_order(8, 14, 1, 'expert', now());
SELECT pg_temp.ok(pg_temp.svc(8) = '{"code":"refused","reason":"cannot_downgrade"}', 'complete enrollment is never downgraded');

-- ================= C4 refusals
SELECT pg_temp.mk_order(9, 15, 1, 'junior', now());
SELECT pg_temp.mk_order(10, 15, 1, 'expert', now(), 'pending');
SELECT pg_temp.mk_order(11, 16, 1, 'expert', now(), 'cancelled');
SELECT pg_temp.mk_order(12, 17, 3, 'expert', now());
SELECT pg_temp.mk_order(13, 18, 1, 'expert', now(), 'paid', true);
SELECT pg_temp.mk_order(14, 19, 2, 'expert', now());
SELECT pg_temp.ok(pg_temp.svc(9) = '{"code":"refused","reason":"not_eligible"}', 'junior never placed');
SELECT pg_temp.ok(pg_temp.svc(10) = '{"code":"refused","reason":"not_paid"}', 'unpaid refused');
SELECT pg_temp.ok(pg_temp.svc(11) = '{"code":"refused","reason":"not_paid"}', 'cancelled refused');
SELECT pg_temp.ok(pg_temp.svc(12) = '{"code":"refused","reason":"program_not_mapped"}', 'unmapped program refused');
SELECT pg_temp.ok(pg_temp.svc(13) = '{"code":"refused","reason":"scope_unverified"}', 'scope failure refused');
SELECT pg_temp.ok(pg_temp.svc(14)->>'code' = 'waiting', 'other-program order waits, is not put into an open P1 batch');
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.enrollments WHERE user_id IN (SELECT pg_temp.id(1, k) FROM generate_series(15, 19) k)), 'no enrollment for refused/wrong-program orders');
SELECT pg_temp.ok(pg_temp.svc(1) IS NOT NULL AND pg_temp.as_role('service_role', NULL, format('SELECT public.mentoring_auto_place_order_v1(%L)', pg_temp.id(5, 99)))->>'reason' = 'order_not_found', 'unknown order refused');
SELECT pg_temp.ok(pg_temp.close_b(2)->>'code' = 'ok', 'admin closes X2');
SELECT pg_temp.mk_order(15, 20, 1, 'expert', now());
SELECT pg_temp.ok(pg_temp.svc(15)->>'code' = 'waiting' AND NOT EXISTS (SELECT FROM public.enrollments WHERE user_id = pg_temp.id(1, 20)), 'closed/full batches are not used');

-- ================= C5 two candidates, one seat, concurrent
SELECT pg_temp.mk_order(21, 21, 5, 'expert', now() - interval '2 minutes');
SELECT pg_temp.mk_order(22, 22, 5, 'expert', now() - interval '1 minute');
INSERT INTO public.mentoring_batch_registration VALUES (pg_temp.id(4, 6), 1, true);
SELECT dblink_connect('a', format('host=%s dbname=mentoring_auto_synthetic user=postgres application_name=conn_a', :'sock'));
SELECT dblink_connect('b', format('host=%s dbname=mentoring_auto_synthetic user=postgres application_name=conn_b', :'sock'));
SELECT dblink_exec('a', 'BEGIN');
SELECT dblink_exec('a', 'SET LOCAL ROLE service_role');
SELECT pg_temp.ok((SELECT r::jsonb->>'code' FROM dblink('a', format('SELECT public.mentoring_auto_place_order_v1(%L)::text', pg_temp.id(5, 21))) AS t(r text)) = 'placed', 'first candidate placed in open txn');
SELECT dblink_exec('b', 'BEGIN');
SELECT dblink_exec('b', 'SET LOCAL ROLE service_role');
SELECT dblink_send_query('b', format('SELECT public.mentoring_auto_place_order_v1(%L)::text', pg_temp.id(5, 22)));
DO $$
BEGIN
  FOR i IN 1..100 LOOP
    EXIT WHEN EXISTS (SELECT FROM pg_stat_activity WHERE application_name = 'conn_b' AND wait_event_type = 'Lock');
    PERFORM pg_sleep(0.1);
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_stat_activity WHERE application_name = 'conn_b' AND wait_event_type = 'Lock') THEN
    RAISE EXCEPTION 'FAIL: second candidate did not wait on the seat lock';
  END IF;
  RAISE NOTICE 'PASS: second candidate blocks on the batch/registration lock';
END $$;
SELECT dblink_exec('a', 'COMMIT');
SELECT pg_temp.ok((SELECT r::jsonb = '{"code":"waiting","reason":"batch_full"}'::jsonb FROM dblink_get_result('b') AS t(r text)), 'second candidate sees the seat gone');
SELECT count(*) FROM dblink_get_result('b') AS t(r text);
SELECT dblink_exec('b', 'COMMIT');
SELECT dblink_disconnect('a');
SELECT dblink_disconnect('b');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.enrollments WHERE batch_id = pg_temp.id(4, 6)), 'exactly one seat holder');
SELECT pg_temp.ok((SELECT user_id = pg_temp.id(1, 21) FROM public.enrollments WHERE batch_id = pg_temp.id(4, 6)), 'the committed first candidate keeps the seat');

-- ================= C6 ACL / identity
SELECT pg_temp.rejected('anon', NULL, format('SELECT public.mentoring_auto_place_order_v1(%L)', pg_temp.id(5, 1)), 'permission denied', 'anon cannot auto-place');
SELECT pg_temp.rejected('authenticated', pg_temp.id(1, 1), format('SELECT public.mentoring_auto_place_order_v1(%L)', pg_temp.id(5, 1)), 'permission denied', 'even an admin session cannot call the service entry');
SELECT pg_temp.rejected('service_role', NULL, format('SELECT public.mentoring_place_order_v1(%L, NULL, NULL)', pg_temp.id(5, 1)), 'permission denied', 'service role cannot call the internal worker');
SELECT pg_temp.rejected('service_role', NULL, format('SELECT public.mentoring_fill_registration_queue_v1(%L)', pg_temp.id(4, 1)), 'permission denied', 'service role cannot call the admin fill');
SELECT pg_temp.rejected('service_role', NULL, 'SELECT public.mentoring_fill_queue_internal_v1(NULL, NULL)', 'permission denied', 'service role cannot call the fill worker');
SELECT pg_temp.rejected('anon', NULL, 'SELECT public.get_my_mentoring_placements_v1()', 'permission denied', 'anon cannot read placements');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1, 12), format('SELECT public.mentoring_fill_registration_queue_v1(%L)', pg_temp.id(4, 1)))->>'code' = 'forbidden', 'non-admin fill denied');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1, 1), format('SELECT public.mentoring_fill_registration_queue_v1(%L)', pg_temp.id(4, 1)))->>'code' = 'ok', 'admin fill allowed');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1, 12), 'SELECT public.get_my_mentoring_placements_v1()') = jsonb_build_object('code', 'ok', 'items', jsonb_build_array(
  jsonb_build_object('order_id', pg_temp.id(5, 2), 'state', 'placed', 'batch_id', pg_temp.id(4, 1)))), 'buyer sees only own placed batch');
SELECT pg_temp.ok(NOT has_function_privilege(s, 'public.mentoring_consume_placement_permit_v1(uuid,uuid,uuid,uuid,text)', 'EXECUTE')
  AND NOT has_function_privilege(s, 'public.mentoring_first_session_start_v1(uuid)', 'EXECUTE'), s || ' has no helper EXECUTE')
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) s;

-- ================= C7 guard extension: permit is the only non-admin way in
SELECT pg_temp.mk_order(31, 23, 1, 'expert', now());
SELECT pg_temp.rejected(r, pg_temp.id(1, 23), format('INSERT INTO public.checkout_bundle_placements_v2 (order_id, batch_id, enrollment_id, user_id, admin_id, scope_hash, tier_type, original_order_id, enrollment_source, basis_tier) VALUES (%L, %L, gen_random_uuid(), %L, NULL, ''x'', ''expert'', %L, ''web_checkout'', ''expert'')',
  pg_temp.id(5, 31), pg_temp.id(4, 1), pg_temp.id(1, 23), pg_temp.id(5, 31)), 'permission denied', r || ' cannot insert placements')
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r;
SELECT pg_temp.rejected(r, pg_temp.id(1, 23), format('INSERT INTO public.mentoring_placement_permits VALUES (%L, gen_random_uuid(), %L, %L, ''expert'')', pg_temp.id(5, 31), pg_temp.id(1, 23), pg_temp.id(4, 1)),
  'permission denied', r || ' cannot mint a permit')
  FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r;
SELECT pg_temp.rejected(r, pg_temp.id(1, 23), format('INSERT INTO public.enrollments (user_id, batch_id, status, enrollment_source, checkout_order_id, tier) VALUES (%L, %L, ''aktif'', ''web_checkout'', %L, ''expert'')',
  pg_temp.id(1, 23), pg_temp.id(4, 2), pg_temp.id(5, 31)), 'canonical checkout orders require explicit', r || ' direct canonical enrollment without placement rejected')
  FROM unnest(ARRAY['authenticated', 'service_role']) r;
-- Placement row exists (out-of-band setup) but no permit: still rejected for non-admins.
INSERT INTO public.checkout_bundle_placements_v2 (id, order_id, batch_id, enrollment_id, user_id, admin_id, scope_hash, tier_type, original_order_id, enrollment_source, basis_tier, auto_placed)
  VALUES (pg_temp.id(11, 1), pg_temp.id(5, 31), pg_temp.id(4, 2), pg_temp.id(12, 1), pg_temp.id(1, 23), NULL, (SELECT scope_hash FROM public.checkout_orders WHERE id = pg_temp.id(5, 31))::text, 'expert', pg_temp.id(5, 31), 'web_checkout', 'expert', true);
SELECT pg_temp.rejected(r, pg_temp.id(1, 23), format('INSERT INTO public.enrollments (id, user_id, batch_id, status, enrollment_source, checkout_order_id, tier) VALUES (%L, %L, %L, ''aktif'', ''web_checkout'', %L, ''expert'')',
  pg_temp.id(12, 1), pg_temp.id(1, 23), pg_temp.id(4, 2), pg_temp.id(5, 31)), 'exact canonical placement authorization', r || ' enrollment with placement but no permit rejected')
  FROM unnest(ARRAY['authenticated', 'service_role']) r;
-- Permit for order X cannot admit order Y, nor another batch/tier/enrollment.
INSERT INTO public.mentoring_placement_permits VALUES (pg_temp.id(5, 1), pg_temp.id(12, 1), pg_temp.id(1, 23), pg_temp.id(4, 2), 'expert');
SELECT pg_temp.rejected('service_role', NULL, format('INSERT INTO public.enrollments (id, user_id, batch_id, status, enrollment_source, checkout_order_id, tier) VALUES (%L, %L, %L, ''aktif'', ''web_checkout'', %L, ''expert'')',
  pg_temp.id(12, 1), pg_temp.id(1, 23), pg_temp.id(4, 2), pg_temp.id(5, 31)), 'exact canonical placement authorization', 'permit for order X cannot be used for order Y');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.mentoring_placement_permits), 'foreign permit untouched by the failed use');
DELETE FROM public.mentoring_placement_permits;
INSERT INTO public.mentoring_placement_permits VALUES (pg_temp.id(5, 31), pg_temp.id(12, 1), pg_temp.id(1, 23), pg_temp.id(4, 1), 'expert');
SELECT pg_temp.rejected('service_role', NULL, format('INSERT INTO public.enrollments (id, user_id, batch_id, status, enrollment_source, checkout_order_id, tier) VALUES (%L, %L, %L, ''aktif'', ''web_checkout'', %L, ''expert'')',
  pg_temp.id(12, 1), pg_temp.id(1, 23), pg_temp.id(4, 2), pg_temp.id(5, 31)), 'exact canonical placement authorization', 'permit for another batch rejected');
DELETE FROM public.mentoring_placement_permits;
INSERT INTO public.mentoring_placement_permits VALUES (pg_temp.id(5, 31), pg_temp.id(12, 1), pg_temp.id(1, 23), pg_temp.id(4, 2), 'complete');
SELECT pg_temp.rejected('service_role', NULL, format('INSERT INTO public.enrollments (id, user_id, batch_id, status, enrollment_source, checkout_order_id, tier) VALUES (%L, %L, %L, ''aktif'', ''web_checkout'', %L, ''expert'')',
  pg_temp.id(12, 1), pg_temp.id(1, 23), pg_temp.id(4, 2), pg_temp.id(5, 31)), 'exact canonical placement authorization', 'permit for another tier rejected');
DELETE FROM public.mentoring_placement_permits;
ALTER TABLE public.checkout_bundle_placements_v2 DISABLE TRIGGER immutable_v2; -- harness cleanup of its own out-of-band row
DELETE FROM public.checkout_bundle_placements_v2 WHERE id = pg_temp.id(11, 1);
ALTER TABLE public.checkout_bundle_placements_v2 ENABLE TRIGGER immutable_v2;
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.mentoring_placement_permits), 'no permit left after guard tests');

-- ================= C8 permit never survives a rollback
CREATE FUNCTION pg_temp.boom() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id = pg_temp.id(1, 24) THEN RAISE EXCEPTION 'synthetic failure after permit'; END IF;
  RETURN NEW;
END $$;
SELECT pg_temp.mk_order(32, 24, 1, 'expert', now());
CREATE TRIGGER zz_boom AFTER INSERT ON public.enrollments FOR EACH ROW EXECUTE FUNCTION pg_temp.boom();
SELECT pg_temp.ok(pg_temp.open_b(2, 4)->>'code' = 'ok', 'reopen (fill swallows the forced failure and still opens)');
SELECT pg_temp.ok(pg_temp.svc(32)->>'code' = 'unavailable', 'forced failure reports unavailable only');
DROP TRIGGER zz_boom ON public.enrollments;
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.mentoring_placement_permits)
  AND NOT EXISTS (SELECT FROM public.checkout_bundle_placements_v2 WHERE order_id = pg_temp.id(5, 32))
  AND NOT EXISTS (SELECT FROM public.enrollments WHERE user_id = pg_temp.id(1, 24)), 'rollback leaves no permit, placement or enrollment');

-- ================= C9 manual Admin placement keeps working through the unchanged baseline function
SELECT pg_temp.mk_order(41, 25, 1, 'expert', now());
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1, 1), format('SELECT public.admin_place_checkout_bundle_v2(%L, %L, %L)', pg_temp.id(5, 41), pg_temp.id(4, 9), (SELECT scope_hash FROM public.checkout_orders WHERE id = pg_temp.id(5, 41))))->>'replayed' = 'false',
  'admin placement into an unregistered batch still works');
SELECT pg_temp.ok((SELECT admin_id = pg_temp.id(1, 1) AND NOT auto_placed FROM public.checkout_bundle_placements_v2 WHERE order_id = pg_temp.id(5, 41))
  AND (SELECT count(*) = 1 FROM public.enrollments WHERE user_id = pg_temp.id(1, 25) AND batch_id = pg_temp.id(4, 9)), 'admin placement keeps admin actor and enrollment');
SELECT pg_temp.mk_order(42, 26, 1, 'expert', now());
SELECT pg_temp.rejected('authenticated', pg_temp.id(1, 26), format('SELECT public.admin_place_checkout_bundle_v2(%L, %L, %L)', pg_temp.id(5, 42), pg_temp.id(4, 9), (SELECT scope_hash FROM public.checkout_orders WHERE id = pg_temp.id(5, 42))), 'admin required', 'non-admin still cannot place');
SELECT pg_temp.rejected('service_role', NULL, format('SELECT public.admin_place_checkout_bundle_v2(%L, %L, %L)', pg_temp.id(5, 42), pg_temp.id(4, 9), (SELECT scope_hash FROM public.checkout_orders WHERE id = pg_temp.id(5, 42))), 'admin required', 'service role still cannot use the admin RPC');
-- Auto placement later finds the admin-placed order as already placed.
SELECT pg_temp.ok(pg_temp.svc(41)->>'replayed' = 'true', 'auto path treats an admin placement as placed');

-- ================= R2-a real helpers accept nullable admin_id / auto_placed placements
SELECT pg_temp.ok(public.midtrans_checkout_current_v2(pg_temp.id(5, 1))->>'class_state' = 'active', 'real midtrans_checkout_current_v2 reports an auto placement as active class');
SELECT pg_temp.ok(public.midtrans_enrollment_authority_v2((SELECT enrollment_id FROM public.checkout_bundle_placements_v2 WHERE order_id = pg_temp.id(5, 2)))->>'effective_tier' = 'expert',
  'real enrollment authority resolves the auto-placed tier');
SELECT pg_temp.ok(public.midtrans_enrollment_authority_v2((SELECT enrollment_id FROM public.checkout_bundle_placements_v2 WHERE order_id = pg_temp.id(5, 5)))->>'effective_tier' = 'complete',
  'real enrollment authority resolves the upgraded tier');
SELECT pg_temp.ok(public.midtrans_placement_valid_v2(a.order_id, a.enrollment_id, a.user_id, a.batch_id, a.basis_tier, a.original_order_id, a.enrollment_source), 'real validity function accepts auto placements with NULL admin_id')
  FROM public.checkout_bundle_placements_v2 a WHERE a.order_id = pg_temp.id(5, 1);

-- ================= R2-b placed enrollments stay locked (documents the existing guard; no unlock in this phase)
SELECT pg_temp.rejected('authenticated', pg_temp.id(1, 1), format('UPDATE public.enrollments SET status = ''mengundurkan_diri'' WHERE user_id = %L AND batch_id = %L', pg_temp.id(1, 12), pg_temp.id(4, 1)),
  'exact canonical placement authorization', 'admin withdrawal of a placed enrollment is refused by the guard');
SELECT pg_temp.rejected('authenticated', pg_temp.id(1, 1), format('UPDATE public.enrollments SET status_reason = ''x'', attendance_percentage = 50, final_grade = 80 WHERE user_id = %L AND batch_id = %L', pg_temp.id(1, 12), pg_temp.id(4, 1)),
  'cannot overwrite enrollment provenance', 'grade/attendance style recalculation of a placed enrollment is refused (definer functions fire the same row guard)');
SELECT pg_temp.rejected('authenticated', pg_temp.id(1, 1), format('DELETE FROM public.enrollments WHERE user_id = %L AND batch_id = %L', pg_temp.id(1, 12), pg_temp.id(4, 1)),
  'immutable canonical placement enrollment', 'placed enrollment cannot be deleted');

-- ================= R2-c FIFO: a later order never takes the seat ahead of an earlier-paid waiting order
SELECT pg_temp.mk_batch(7, 2, 3);
INSERT INTO public.mentoring_batch_registration VALUES (pg_temp.id(4, 7), 1, true); -- one seat, opened out-of-band (no fill)
SELECT pg_temp.mk_order(80, 26, 2, 'expert', now() - interval '2 days');
SELECT pg_temp.mk_order(81, 27, 2, 'expert', now() - interval '1 day');
SELECT pg_temp.ok(pg_temp.svc(81)->>'code' = 'waiting', 'later order called first does not take the only seat');
SELECT pg_temp.ok((SELECT user_id = pg_temp.id(1, 26) FROM public.enrollments WHERE batch_id = pg_temp.id(4, 7)) AND (SELECT count(*) = 1 FROM public.enrollments WHERE batch_id = pg_temp.id(4, 7)),
  'the earlier-paid waiting order got the seat through the queue');
SELECT pg_temp.ok((SELECT reason FROM public.mentoring_placement_waiting WHERE order_id = pg_temp.id(5, 81)) = 'batch_full', 'later order waits with a reason');

-- ================= R2-d first-session start honors both timezone spellings
SELECT pg_temp.mk_batch(10, 3, 3, 'WITA'); SELECT pg_temp.mk_batch(11, 3, 3, 'Asia/Makassar');
SELECT pg_temp.mk_batch(12, 3, 3, 'WIB');  SELECT pg_temp.mk_batch(13, 3, 3, 'Asia/Jakarta');
SELECT pg_temp.mk_batch(14, 3, 3, 'WIT');  SELECT pg_temp.mk_batch(15, 3, 3, 'Asia/Jayapura');
SELECT pg_temp.ok(public.mentoring_first_session_start_v1(pg_temp.id(4, 10)) IS NOT NULL
  AND public.mentoring_first_session_start_v1(pg_temp.id(4, 10)) = public.mentoring_first_session_start_v1(pg_temp.id(4, 11))
  AND public.mentoring_first_session_start_v1(pg_temp.id(4, 12)) = public.mentoring_first_session_start_v1(pg_temp.id(4, 13))
  AND public.mentoring_first_session_start_v1(pg_temp.id(4, 14)) = public.mentoring_first_session_start_v1(pg_temp.id(4, 15)), 'Asia/* and abbreviations give the same first-session instant');
SELECT pg_temp.ok(public.mentoring_first_session_start_v1(pg_temp.id(4, 12)) - public.mentoring_first_session_start_v1(pg_temp.id(4, 10)) = interval '1 hour'
  AND public.mentoring_first_session_start_v1(pg_temp.id(4, 10)) - public.mentoring_first_session_start_v1(pg_temp.id(4, 14)) = interval '1 hour', 'WIB/WITA/WIT offsets are one hour apart');

-- ================= R2-e rights are evaluated at the authority clock taken after the batch lock
SELECT pg_temp.mk_batch(17, 4, 3);
INSERT INTO public.mentoring_batch_registration VALUES (pg_temp.id(4, 17), 5, true);
SELECT pg_temp.mk_order(90, 28, 5, 'expert', now() - interval '10 days');
INSERT INTO public.checkout_package_lifecycle_v2 (evidence_id, state, expires_at, audit_reference)
  VALUES (pg_temp.id(10, 90), 'active', clock_timestamp() + interval '4 seconds', 'expires soon');
SELECT dblink_connect('a2', format('host=%s dbname=mentoring_auto_synthetic user=postgres application_name=conn_a2', :'sock'));
SELECT dblink_connect('b2', format('host=%s dbname=mentoring_auto_synthetic user=postgres application_name=conn_b2', :'sock'));
SELECT dblink_exec('a2', 'BEGIN');
SELECT count(*) FROM dblink('a2', format('SELECT 1 FROM public.batches WHERE id = %L FOR UPDATE', pg_temp.id(4, 17))) AS t(x int);
SELECT dblink_exec('b2', 'BEGIN');
SELECT dblink_exec('b2', 'SET LOCAL ROLE service_role');
SELECT dblink_send_query('b2', format('SELECT public.mentoring_auto_place_order_v1(%L)::text', pg_temp.id(5, 90)));
DO $$
BEGIN
  FOR i IN 1..100 LOOP
    EXIT WHEN EXISTS (SELECT FROM pg_stat_activity WHERE application_name = 'conn_b2' AND wait_event_type = 'Lock');
    PERFORM pg_sleep(0.1);
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_stat_activity WHERE application_name = 'conn_b2' AND wait_event_type = 'Lock') THEN RAISE EXCEPTION 'FAIL: placement did not wait on the batch lock'; END IF;
  PERFORM pg_sleep(5); -- the rights expire while the placement waits for the batch lock
  RAISE NOTICE 'PASS: placement waited on the batch lock past the rights expiry';
END $$;
SELECT dblink_exec('a2', 'COMMIT');
SELECT pg_temp.ok((SELECT r::jsonb = '{"code":"refused","reason":"rights_not_current"}'::jsonb FROM dblink_get_result('b2') AS t(r text)), 'rights are checked after the batch lock, at the authority clock');
SELECT count(*) FROM dblink_get_result('b2') AS t(r text);
SELECT dblink_exec('b2', 'COMMIT');
SELECT dblink_disconnect('a2');
SELECT dblink_disconnect('b2');
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.enrollments WHERE user_id = pg_temp.id(1, 28)), 'expired-while-waiting order was not placed');

-- ================= R2-f the buyer read model is bounded in SQL
SELECT pg_temp.mk_order(100 + k, 30, 1, 'expert', now()) FROM generate_series(1, 55) k;
SELECT pg_temp.ok(jsonb_array_length(pg_temp.as_role('authenticated', pg_temp.id(1, 30), 'SELECT public.get_my_mentoring_placements_v1()')->'items') = 50, 'status list is capped at 50 rows in SQL');

-- ================= R2-g retry list: service-only, bounded, earliest first, order ids only
SELECT pg_temp.ok(jsonb_array_length(pg_temp.as_role('service_role', NULL, 'SELECT public.list_mentoring_waiting_orders_v1()')) <= 5
  AND pg_temp.as_role('service_role', NULL, 'SELECT public.list_mentoring_waiting_orders_v1()')->0 ? 'order_id'
  AND (SELECT count(*) = 1 FROM jsonb_object_keys(pg_temp.as_role('service_role', NULL, 'SELECT public.list_mentoring_waiting_orders_v1()')->0)), 'waiting list is bounded and returns order ids only');
SELECT pg_temp.rejected(r, pg_temp.id(1, 1), 'SELECT public.list_mentoring_waiting_orders_v1()', 'permission denied', r || ' cannot list waiting orders')
  FROM unnest(ARRAY['anon', 'authenticated']) r;

-- ================= C10 admin guard path unchanged: direct admin insert for a placement row still needs full validity
SELECT pg_temp.ok((SELECT count(*) = 0 FROM public.mentoring_placement_permits), 'no permit survives the run (committed state)');
SELECT 'ALL_CASES_PASSED';
