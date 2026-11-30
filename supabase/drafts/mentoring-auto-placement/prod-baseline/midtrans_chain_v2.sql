CREATE OR REPLACE FUNCTION public.midtrans_chain_v2(p_evidence uuid, p_user uuid, p_program uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE e public.checkout_package_evidence_v2%ROWTYPE; parent public.checkout_package_evidence_v2%ROWTYPE; node uuid:=p_evidence; seen uuid[]:='{}'; h text; depth integer:=0; result jsonb;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 LOOP
 SELECT * INTO e FROM public.checkout_package_evidence_v2 WHERE id=node;
 IF NOT FOUND OR e.user_id<>p_user OR e.program_id<>p_program OR e.id=ANY(seen) OR depth>50 OR EXISTS(SELECT 1 FROM public.checkout_package_invalidations_v2 WHERE evidence_id=e.id) THEN RAISE EXCEPTION 'Unverified package financial chain'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=e.id AND state='revoked') THEN RAISE EXCEPTION 'Revoked/unknown ancestral financial provenance requires review'; END IF;
 seen:=array_append(seen,e.id); depth:=depth+1;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_orders o JOIN public.payment_invoices v ON v.order_id=o.id JOIN public.checkout_settlement_events s ON s.id=e.settlement_id AND s.invoice_id=v.id JOIN public.checkout_bundle_grants g ON g.id=e.grant_id AND g.order_id=o.id
 WHERE o.id=e.order_id AND o.user_id=p_user AND o.program_id=p_program::text AND o.order_kind='bundle' AND o.tier_type=e.tier_type AND v.payment_recorded AND v.status='paid' AND v.amount=e.net_paid AND v.user_id=p_user AND v.program_id=p_program AND s.order_id=o.id AND s.user_id=p_user AND s.program_id=p_program AND s.amount=e.net_paid AND s.id=v.settlement_event_id AND s.reference=v.provider_reference AND s.scope_hash=o.scope_hash AND v.scope_hash=o.scope_hash AND s.currency='IDR' AND v.currency='IDR' AND s.merchant_order_id=v.merchant_order_id AND s.merchant_code=v.merchant_code AND s.environment=v.environment AND s.order_kind='bundle' AND s.tier_type=e.tier_type AND s.fulfillment_status='fulfilled' AND s.grants_complete AND g.user_id=p_user AND g.program_id=p_program AND g.tier_type=e.tier_type AND g.fulfillment_status='fulfilled') THEN RAISE EXCEPTION 'Paid package provenance unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_invoices WHERE order_id=e.order_id AND contract_version=3) THEN
 PERFORM public.assert_midtrans_core_scope_v3(e.order_id);
 ELSIF EXISTS(SELECT 1 FROM public.payment_invoices WHERE order_id=e.order_id AND contract_version=2) THEN PERFORM public.assert_midtrans_scope_v2(e.order_id); ELSE PERFORM public.assert_canonical_checkout_scope_v1(e.order_id); END IF;
 parent:=NULL;
 IF e.parent_id IS NOT NULL THEN
 SELECT * INTO parent FROM public.checkout_package_evidence_v2 WHERE id=e.parent_id;
 IF NOT FOUND OR parent.gross_value<>e.carried_credit OR parent.user_id<>e.user_id OR parent.program_id<>e.program_id OR NOT(parent.tier_type='expert' AND e.tier_type='complete') THEN RAISE EXCEPTION 'Invalid carried package value'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_credit_reservations_v2 r JOIN public.checkout_credit_consumption_v2 c ON c.reservation_id=r.id WHERE r.order_id=e.order_id AND r.source_evidence_id=e.parent_id AND c.settlement_id=e.settlement_id AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id)) THEN RAISE EXCEPTION 'Carried credit lacks exact consumption'; END IF;
 END IF;
 h:=encode(extensions.digest(jsonb_build_object('order_id',e.order_id,'settlement_id',e.settlement_id,'grant_id',e.grant_id,'user_id',e.user_id,'program_id',e.program_id,'tier_type',e.tier_type,'gross_value',e.gross_value,'net_paid',e.net_paid,'carried_credit',e.carried_credit,'parent_id',e.parent_id,'parent_hash',parent.chain_hash)::text,'sha256'),'hex');
 IF h<>e.chain_hash THEN RAISE EXCEPTION 'Package chain hash mismatch'; END IF;
 IF depth=1 THEN result:=jsonb_build_object('source_evidence_id',e.id,'source_order_id',e.order_id,'source_settlement_id',e.settlement_id,'source_grant_id',e.grant_id,'parent_chain_hash',e.chain_hash,'credit_amount',e.gross_value,'source_tier',e.tier_type); END IF;
 EXIT WHEN e.parent_id IS NULL; node:=e.parent_id;
 END LOOP;
 RETURN result;
END $function$;
