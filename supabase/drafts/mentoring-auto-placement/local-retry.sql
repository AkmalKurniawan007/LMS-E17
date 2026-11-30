-- Five older orders from closed programs, five terminal heads in one ready program,
-- then two viable buyers there and one in a separate ready program.
INSERT INTO public.programs (id,name) SELECT pg_temp.id(2,k), 'Retry ' || k FROM generate_series(41,47) k;
INSERT INTO public.marketing_programs (id,slug,name,short_name,lms_program_id)
SELECT pg_temp.id(3,k), 'retry-' || k, 'Retry ' || k, 'R' || k, pg_temp.id(2,k) FROM generate_series(41,47) k;
SELECT pg_temp.mk_batch(k,k,3) FROM generate_series(41,47) k;
INSERT INTO public.mentoring_batch_registration SELECT pg_temp.id(4,k), 5, k >= 46 FROM generate_series(41,47) k;
SELECT pg_temp.mk_order(k, k-30, k, 'expert', now() - interval '5 days') FROM generate_series(41,45) k;
SELECT pg_temp.mk_order(k, k-30, 46, 'expert', now() - interval '4 days', 'paid', k <= 52) FROM generate_series(51,58) k;
SELECT pg_temp.mk_order(59, 30, 47, 'expert', now() - interval '3 days');
INSERT INTO public.checkout_package_lifecycle_v2 (evidence_id,state,expires_at,audit_reference)
VALUES (pg_temp.id(10,53),'active',clock_timestamp() - interval '1 hour','expired');
INSERT INTO public.enrollments(user_id,batch_id,status,enrollment_source,tier)
VALUES (pg_temp.id(1,24),pg_temp.id(4,46),'aktif','manual_admin','complete'),
       (pg_temp.id(1,25),pg_temp.id(4,46),'mengundurkan_diri','manual_admin','expert');
CREATE FUNCTION pg_temp.shortlist() RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_role('service_role', NULL, 'SELECT public.list_mentoring_waiting_orders_v1()') $$;
SELECT pg_temp.ok(pg_temp.shortlist() = jsonb_build_array(jsonb_build_object('order_id',pg_temp.id(5,56)),jsonb_build_object('order_id',pg_temp.id(5,59))),
  'five closed and five terminal heads do not hide ready programs; ids only, oldest viable head per program');
SELECT pg_temp.ok(pg_temp.svc(56)->>'code' = 'placed' AND pg_temp.svc(59)->>'code' = 'placed', 'both returned orders can be placed');
UPDATE public.mentoring_batch_registration SET capacity = 1 WHERE batch_id = pg_temp.id(4,47);
SELECT pg_temp.mk_order(60, 32, 47, 'expert', now() - interval '6 days');
SELECT pg_temp.ok(pg_temp.shortlist() = jsonb_build_array(jsonb_build_object('order_id',pg_temp.id(5,57))), 'the next viable head is listed and the oldest order in a full program is excluded');
UPDATE public.mentoring_batch_registration SET is_open = true WHERE batch_id IN (SELECT pg_temp.id(4,k) FROM generate_series(41,45) k);
SELECT pg_temp.ok(pg_temp.shortlist() = (SELECT jsonb_agg(jsonb_build_object('order_id', pg_temp.id(5,k)) ORDER BY k) FROM generate_series(41,45) k), 'six placeable programs yield only the oldest five distinct heads');
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.checkout_bundle_placements_v2 WHERE order_id IN (SELECT pg_temp.id(5,k) FROM generate_series(41,55) k)), 'no invalid or closed order was placed');
SELECT pg_temp.rejected(r, pg_temp.id(1,1), 'SELECT public.list_mentoring_waiting_orders_v1()', 'permission denied', r || ' cannot list retry candidates')
FROM unnest(ARRAY['anon','authenticated']) r;
SELECT 'ALL_RETRY_CASES_PASSED';
