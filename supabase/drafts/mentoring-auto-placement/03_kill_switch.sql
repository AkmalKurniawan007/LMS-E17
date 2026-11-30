-- Offline operator draft: disable new automatic fills, without changing enrollments or payments.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.mentoring_auto_place_order_v1(uuid), public.list_mentoring_waiting_orders_v1() FROM service_role;
DO $$
BEGIN
  IF has_function_privilege('service_role', 'public.mentoring_auto_place_order_v1(uuid)', 'EXECUTE')
    OR has_function_privilege('service_role', 'public.list_mentoring_waiting_orders_v1()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Automatic placement is still executable via an unexpected grant';
  END IF;
END $$;
COMMIT;
