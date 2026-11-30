SELECT pg_temp.ok(pg_temp.as_role('service_role', NULL, 'SELECT public.list_mentoring_waiting_orders_v1()') = jsonb_build_array(jsonb_build_object('order_id', pg_temp.id(5,53))), 'ON restores the service shortlist');
SELECT pg_temp.ok(pg_temp.svc(53)->>'code' = 'placed', 'ON resumes automatic placement');
SELECT pg_temp.ok(NOT EXISTS (SELECT * FROM enroll0 EXCEPT SELECT e.* FROM public.enrollments e) AND (SELECT count(*) = 3 FROM public.enrollments), 'OFF/ON preserves the existing automatic and manual enrollments');
SELECT pg_temp.ok(pg_temp.fin() = (SELECT h FROM fin0), 'OFF/ON and placements leave payment/financial data unchanged');
SELECT pg_temp.rejected(r, pg_temp.id(1,1), 'SELECT public.list_mentoring_waiting_orders_v1()', 'permission denied', r || ' still cannot list after ON') FROM unnest(ARRAY['anon','authenticated']) r;
SELECT 'ALL_KILL_SWITCH_CASES_PASSED';
