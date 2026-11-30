CREATE OR REPLACE FUNCTION public.midtrans_placement_valid_v2(p_order uuid, p_enrollment uuid, p_user uuid, p_batch uuid, p_tier text, p_original uuid, p_source text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT current_user='postgres' AND EXISTS(
 SELECT 1 FROM public.checkout_bundle_placements_v2 a
 JOIN public.checkout_bundle_materials_v2 m ON m.order_id=a.order_id AND m.user_id=a.user_id AND m.tier_type=a.tier_type
 JOIN public.checkout_orders o ON o.id=m.order_id AND o.user_id=m.user_id AND o.program_id=m.program_id::text AND o.scope_hash=a.scope_hash
 JOIN public.payment_invoices v ON v.order_id=o.id AND v.contract_version IN (2,3) AND v.payment_recorded AND v.status='paid' AND v.fulfillment_status='fulfilled'
 JOIN public.checkout_settlement_events e ON e.id=m.settlement_id AND e.id=v.settlement_event_id AND e.invoice_id=v.id AND e.grants_complete AND e.fulfillment_status='fulfilled'
 JOIN public.checkout_package_evidence_v2 pe ON pe.order_id=o.id AND pe.settlement_id=e.id AND pe.grant_id=m.grant_id
 JOIN public.checkout_bundle_grants g ON g.id=m.grant_id AND g.order_id=o.id AND g.fulfillment_status='fulfilled' AND g.user_id=m.user_id AND g.tier_type=m.tier_type
 JOIN public.marketing_programs mp ON mp.id=m.program_id
 JOIN public.batches b ON b.id=a.batch_id AND b.program_id=mp.lms_program_id
 WHERE a.order_id=p_order AND a.enrollment_id=p_enrollment AND a.user_id=p_user AND a.batch_id=p_batch AND a.basis_tier=p_tier AND a.original_order_id IS NOT DISTINCT FROM p_original AND a.enrollment_source=p_source
 AND NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 x WHERE x.enrollment_id=a.enrollment_id AND (x.user_id IS DISTINCT FROM a.user_id OR x.batch_id IS DISTINCT FROM a.batch_id OR x.basis_tier IS DISTINCT FROM a.basis_tier OR x.original_order_id IS DISTINCT FROM a.original_order_id OR x.enrollment_source IS DISTINCT FROM a.enrollment_source)))
$function$;
