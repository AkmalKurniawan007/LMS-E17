CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_order public.checkout_orders%ROWTYPE; placement_order uuid;
BEGIN
 IF TG_OP<>'DELETE' THEN
 SELECT a.order_id INTO placement_order FROM public.checkout_bundle_placements_v2 a WHERE a.enrollment_id=NEW.id ORDER BY a.created_at DESC,a.id DESC LIMIT 1;
 IF placement_order IS NOT NULL THEN
 IF current_setting('role',true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') OR NEW.status IS DISTINCT FROM 'aktif' OR NOT public.midtrans_placement_valid_v2(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier,NEW.checkout_order_id,NEW.enrollment_source) THEN RAISE EXCEPTION 'Exact canonical placement authorization required'; END IF;
 IF TG_OP='UPDATE' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN RAISE EXCEPTION 'Placement cannot overwrite enrollment provenance'; END IF;
 RETURN NEW;
 END IF;
 END IF;
 IF TG_OP='DELETE' THEN
 IF EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 WHERE enrollment_id=OLD.id) THEN RAISE EXCEPTION 'Immutable canonical placement enrollment'; END IF;
 IF OLD.checkout_order_id IS NOT NULL THEN
 SELECT * INTO v_order FROM public.checkout_orders WHERE id=OLD.checkout_order_id;
 IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN RAISE EXCEPTION 'Cannot delete enrollment record bound to canonical order %',OLD.checkout_order_id; END IF;
 END IF; RETURN OLD;
 END IF;
 IF NEW.checkout_order_id IS NOT NULL THEN
 SELECT * INTO v_order FROM public.checkout_orders WHERE id=NEW.checkout_order_id;
 IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN RAISE EXCEPTION 'Canonical checkout orders require explicit benefit authorization'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND OLD.checkout_order_id IS NOT NULL THEN
 SELECT * INTO v_order FROM public.checkout_orders WHERE id=OLD.checkout_order_id;
 IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN RAISE EXCEPTION 'Cannot update enrollment record bound to canonical order %',OLD.checkout_order_id; END IF;
 END IF;
 RETURN NEW;
END $function$;
