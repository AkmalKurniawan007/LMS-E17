SELECT pg_temp.rejected('service_role', NULL, format('SELECT public.mentoring_auto_place_order_v1(%L)', pg_temp.id(5,52)), 'permission denied', 'OFF revokes service placement');
SELECT pg_temp.rejected('service_role', NULL, 'SELECT public.list_mentoring_waiting_orders_v1()', 'permission denied', 'OFF revokes the service shortlist');
SELECT pg_temp.ok(pg_temp.open_b(2, 4)->>'effective_open' = 'true', 'OFF allows Admin to open registration, without filling it');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.enrollments), 'OFF suppressed the Admin open side effect');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1,1), format('SELECT public.mentoring_fill_registration_queue_v1(%L)', pg_temp.id(4,2)))->>'code' = 'unavailable', 'OFF also stops the explicit automatic queue fill');
SELECT pg_temp.ok((SELECT count(*) = 1 FROM public.enrollments), 'OFF produced no new enrollments');
SELECT pg_temp.ok(pg_temp.as_role('authenticated', pg_temp.id(1,1), format('SELECT public.admin_place_checkout_bundle_v2(%L,%L,%L)', pg_temp.id(5,52), pg_temp.id(4,9),
  (SELECT scope_hash FROM public.checkout_orders WHERE id=pg_temp.id(5,52))))->>'replayed' = 'false', 'OFF preserves explicit manual Admin placement');
INSERT INTO enroll0 SELECT * FROM public.enrollments WHERE user_id = pg_temp.id(1,32);
-- Runner applies the ON script immediately after these assertions.
