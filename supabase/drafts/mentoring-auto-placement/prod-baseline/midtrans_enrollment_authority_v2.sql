CREATE OR REPLACE FUNCTION public.midtrans_enrollment_authority_v2(p_enrollment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE en public.enrollments%ROWTYPE; parent public.checkout_orders%ROWTYPE; native_program uuid; baseline text; effective text; a record; r jsonb;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 SELECT * INTO STRICT en FROM public.enrollments WHERE id=p_enrollment_id;
 SELECT program_id INTO STRICT native_program FROM public.batches WHERE id=en.batch_id;
 IF en.status='aktif' AND en.tier IN ('expert','complete','bootcamp') THEN
 IF en.checkout_order_id IS NULL THEN baseline:=en.tier;
 ELSE
 SELECT * INTO parent FROM public.checkout_orders WHERE id=en.checkout_order_id;
 IF parent.user_id=en.user_id AND parent.order_kind IS NULL AND parent.intent_id IS NULL AND parent.scope_hash IS NULL AND parent.status IN ('paid','confirmed') AND EXISTS(SELECT 1 FROM public.marketing_programs mp WHERE mp.lms_program_id=native_program AND parent.program_id IN (mp.id::text,mp.slug)) THEN baseline:=en.tier; END IF;
 END IF;
 effective:=baseline;
 FOR a IN SELECT p.* FROM public.checkout_bundle_placements_v2 p JOIN public.checkout_bundle_materials_v2 m ON m.order_id=p.order_id JOIN public.marketing_programs mp ON mp.id=m.program_id WHERE p.enrollment_id=en.id AND mp.lms_program_id=native_program ORDER BY p.created_at,p.id LOOP
 IF public.midtrans_placement_valid_v2(a.order_id,en.id,en.user_id,en.batch_id,en.tier,en.checkout_order_id,en.enrollment_source) THEN
 BEGIN
 r:=public.midtrans_checkout_current_v2(a.order_id);
 IF r->>'material_state'='available' AND r->>'payment_state'='received' AND r->>'class_state'='active' AND (effective IS NULL OR (effective='expert' AND a.tier_type='complete')) THEN effective:=a.tier_type; END IF;
 EXCEPTION WHEN OTHERS THEN NULL; -- One invalid source cannot erase independently valid authority.
 END;
 END IF;
 END LOOP;
 END IF;
 RETURN jsonb_build_object('contract_version',2,'enrollment_id',en.id,'user_id',en.user_id,'batch_id',en.batch_id,'program_id',native_program,'independent_tier',baseline,'effective_tier',effective);
END $function$;
