BEGIN;
SELECT set_config('fixture.expected', :'expected', true);
CREATE FUNCTION pg_temp.expect_delta(actual bigint, red bigint, green bigint, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.ok(actual = CASE current_setting('fixture.expected') WHEN 'red' THEN red ELSE green END,
    current_setting('fixture.expected') || ': ' || label || ' (observed ' || actual || ')');
END $$;
-- 1 = the INSERT was admitted by RLS, 0 = rejected. Rows are removed again so cases stay independent.
CREATE FUNCTION pg_temp.can_insert(sub uuid, task uuid, uid uuid DEFAULT NULL, fb text DEFAULT NULL) RETURNS int LANGUAGE plpgsql AS $$
DECLARE r int := 1;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', sub::text, false);
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO public.task_submissions(task_id, user_id, file_url, submission_type, feedback)
      VALUES (task, coalesce(uid, sub), 'x', 'link', fb);
  EXCEPTION WHEN insufficient_privilege THEN r := 0;
  END;
  RESET ROLE;
  DELETE FROM public.task_submissions WHERE task_id = task;
  RETURN r;
END $$;

-- ===== Production-shaped scenario: batch id(4,1) (program 1) and batch id(4,2); tasks final / non-final / NULL flag.
SELECT pg_temp.ok(pg_temp.open_b(1, 20)->>'code' = 'ok' AND pg_temp.open_b(2, 20)->>'code' = 'ok', 'admin opens both mentoring batches');
-- u12: purchase-placed Paket 2. u13: purchase-placed Paket 3. u14: Paket 2 then upgraded to Paket 3 (physical tier stays expert).
SELECT pg_temp.mk_order(1, 12, 1, 'expert', now() - interval '3 hours');
SELECT pg_temp.mk_order(2, 13, 1, 'complete', now() - interval '2 hours');
SELECT pg_temp.mk_order(3, 14, 1, 'expert', now() - interval '1 hour');
SELECT pg_temp.ok(pg_temp.svc(1)->>'code' = 'placed' AND pg_temp.svc(2)->>'code' = 'placed' AND pg_temp.svc(3)->>'code' = 'placed', 'purchases placed by auto placement');
SELECT pg_temp.mk_order(4, 14, 1, 'complete', now());
SELECT pg_temp.ok(pg_temp.svc(4)->>'code' = 'placed', 'u14 upgrade placed on the existing enrollment');
-- Manual / legacy enrollments (checkout_order_id NULL).
INSERT INTO public.enrollments (user_id, batch_id, status, enrollment_source, tier) VALUES
  (pg_temp.id(1, 15), pg_temp.id(4, 1), 'aktif', 'manual_admin', 'complete'),
  (pg_temp.id(1, 16), pg_temp.id(4, 1), 'aktif', 'manual_admin', 'bootcamp'),
  (pg_temp.id(1, 17), pg_temp.id(4, 1), 'aktif', 'manual_admin', 'expert'),
  (pg_temp.id(1, 18), pg_temp.id(4, 1), 'lulus', 'manual_admin', 'complete'),
  (pg_temp.id(1, 19), pg_temp.id(4, 2), 'aktif', 'manual_admin', 'complete');
INSERT INTO public.tasks (id, session_id, title, deadline, order_number, is_final_project, is_bnsp)
  SELECT pg_temp.id(30, n), s.id, 'T' || n, now() + interval '9 days', n, f, false
  FROM (VALUES (1, 1, true), (2, 1, false), (3, 1, NULL::boolean), (4, 2, true)) v(n, b, f)
  JOIN LATERAL (SELECT id FROM public.sessions WHERE batch_id = pg_temp.id(4, v.b) AND order_number = 1) s ON true;
-- 30,1 = final in batch 1; 30,2 = regular; 30,3 = flag NULL; 30,4 = final in batch 2.

-- Facts that justify using the authority function instead of enrollments.tier.
SELECT pg_temp.ok((SELECT tier = 'expert' FROM public.enrollments WHERE user_id = pg_temp.id(1, 14)), 'upgrade case: physical enrollments.tier is still expert');
SELECT pg_temp.ok(public.midtrans_enrollment_authority_v2((SELECT id FROM public.enrollments WHERE user_id = pg_temp.id(1, 14)))->>'effective_tier' = 'complete', 'upgrade case: canonical effective tier is complete');
SELECT pg_temp.ok((SELECT tier = 'complete' AND checkout_order_id IS NOT NULL FROM public.enrollments WHERE user_id = pg_temp.id(1, 13)), 'purchase-placed Paket 3: enrollment carries tier complete and a checkout order');

-- ===== Final project (task 30,1)
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 12), pg_temp.id(30, 1)), 1, 0, 'Paket 2 (purchase-placed, expert) cannot submit the final project');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 13), pg_temp.id(30, 1)), 1, 1, 'Paket 3 purchase-placed (complete) can submit the final project');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 14), pg_temp.id(30, 1)), 1, 1, 'upgraded Paket 2 -> 3 (physical tier expert, effective complete) can submit');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 15), pg_temp.id(30, 1)), 1, 1, 'manual complete can submit');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 16), pg_temp.id(30, 1)), 1, 1, 'legacy bootcamp can submit');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 17), pg_temp.id(30, 1)), 1, 0, 'manual expert cannot submit the final project');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 18), pg_temp.id(30, 1)), 0, 0, 'graduated (lulus) student still cannot insert');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 19), pg_temp.id(30, 1)), 0, 0, 'complete enrollment in another batch gives no right here');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 12), pg_temp.id(30, 4)), 0, 0, 'no enrollment in the task batch still rejected');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 19), pg_temp.id(30, 4)), 1, 1, 'complete student can submit the final project of their own batch 2');
-- Other conditions are kept.
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 13), pg_temp.id(30, 1), NULL, 'self feedback'), 0, 0, 'student-supplied feedback still rejected');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 13), pg_temp.id(30, 1), pg_temp.id(1, 12)), 0, 0, 'cannot submit in someone else''s name');
-- ===== Non-final tasks are unchanged
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 12), pg_temp.id(30, 2)), 1, 1, 'Paket 2 still submits regular tasks');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 17), pg_temp.id(30, 2)), 1, 1, 'manual expert still submits regular tasks');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 17), pg_temp.id(30, 3)), 1, 1, 'task with NULL is_final_project is treated as regular');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 18), pg_temp.id(30, 2)), 0, 0, 'graduated cannot insert regular tasks either');
-- ===== Staff are not affected (other policies)
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 1), pg_temp.id(30, 1), pg_temp.id(1, 12)), 1, 1, 'admin can still insert a final-project row');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 2), pg_temp.id(30, 1), pg_temp.id(1, 12)), 1, 1, 'assigned mentor can still insert a final-project row');
-- ===== Helper surface
SELECT pg_temp.expect_delta((to_regprocedure('public.app_can_submit_task_v1(uuid)') IS NOT NULL AND has_function_privilege('anon', 'public.app_can_submit_task_v1(uuid)', 'EXECUTE'))::int, 0, 0, 'anon cannot execute the helper');
SELECT pg_temp.expect_delta((to_regprocedure('public.app_can_submit_task_v1(uuid)') IS NOT NULL AND has_function_privilege('authenticated', 'public.app_can_submit_task_v1(uuid)', 'EXECUTE'))::int, 0, 1, 'authenticated can execute the helper');
SELECT pg_temp.expect_delta((SELECT count(*) FROM pg_policies WHERE tablename = 'task_submissions'), 4, 4, 'still four task_submissions policies');
-- ===== Fail closed: if the authority function breaks, final submissions are refused (regular ones stay allowed)
ALTER FUNCTION public.midtrans_enrollment_authority_v2(uuid) RENAME TO midtrans_enrollment_authority_v2_off;
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 13), pg_temp.id(30, 1)), 1, 0, 'authority function unavailable: final submission refused (fail closed)');
SELECT pg_temp.expect_delta(pg_temp.can_insert(pg_temp.id(1, 13), pg_temp.id(30, 2)), 1, 1, 'authority function unavailable: regular submission unaffected');
ROLLBACK;
