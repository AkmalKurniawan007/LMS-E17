SELECT pg_temp.mk_order(51, 31, 1, 'expert', now());
SELECT pg_temp.mk_order(52, 32, 1, 'expert', now() + interval '1 second');
SELECT pg_temp.mk_order(53, 33, 1, 'expert', now() + interval '2 seconds');
CREATE TEMP TABLE fin0 AS SELECT pg_temp.fin() AS h;
INSERT INTO public.mentoring_batch_registration VALUES (pg_temp.id(4,1), 1, true);
SELECT pg_temp.ok(pg_temp.svc(51)->>'code' = 'placed', 'an existing automatic enrollment predates OFF');
CREATE TEMP TABLE enroll0 AS SELECT * FROM public.enrollments;
-- Apply the operator OFF script immediately after these fixtures.
