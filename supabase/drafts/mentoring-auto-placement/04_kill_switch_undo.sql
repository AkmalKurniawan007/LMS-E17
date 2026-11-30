-- Offline operator draft: restore only the original automatic-placement service access.
BEGIN;
GRANT EXECUTE ON FUNCTION public.mentoring_auto_place_order_v1(uuid), public.list_mentoring_waiting_orders_v1() TO service_role;
COMMIT;
