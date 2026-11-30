CREATE OR REPLACE FUNCTION public.midtrans_checkout_current_v2(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE buyer uuid; q jsonb; o public.checkout_orders%ROWTYPE; v public.payment_invoices%ROWTYPE; receipt jsonb; instructions jsonb; payment text:='awaiting'; material text:='unavailable'; class text; reason text;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 SELECT user_id INTO STRICT buyer FROM public.checkout_orders WHERE id=p_order_id;
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id;
 SELECT * INTO v FROM public.payment_invoices WHERE order_id=o.id;
 class:=CASE WHEN o.order_kind='modular' THEN 'not_applicable' ELSE 'awaiting_placement' END;
 IF v.contract_version=3 THEN
   q:=public.assert_midtrans_core_scope_v3(o.id);
   receipt:=public.midtrans_core_material_receipt_v3(v.id);
 ELSE
   q:=public.assert_midtrans_scope_v2(p_order_id);
   SELECT e.receipt INTO receipt FROM public.checkout_late_payment_events_v2 e WHERE invoice_id=v.id;
 END IF;
 IF receipt IS NOT NULL THEN payment:='received'; material:=receipt->>'material_state'; class:=receipt->>'class_state'; reason:=receipt->>'review_reason'; END IF;
 IF material='needs_review' THEN payment:='needs_review'; END IF;
 IF receipt IS NULL AND (o.status='cancelled' OR (v.contract_version=3 AND o.status='expired') OR EXISTS(SELECT 1 FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=v.id)) THEN payment:='closed'; END IF;
 IF receipt IS NOT NULL AND material='available' THEN
 IF o.order_kind='bundle' THEN
 BEGIN
 PERFORM public.midtrans_chain_v2((SELECT id FROM public.checkout_package_evidence_v2 WHERE order_id=o.id),buyer,o.program_id::uuid);
 EXCEPTION WHEN OTHERS THEN material:='needs_review'; payment:='needs_review'; reason:='financial_provenance_invalid'; END;
 IF material='available' AND NOT EXISTS(SELECT 1 FROM public.checkout_package_evidence_v2 e JOIN public.checkout_bundle_materials_v2 m ON m.order_id=e.order_id AND m.grant_id=e.grant_id JOIN public.checkout_bundle_grants g ON g.id=m.grant_id CROSS JOIN LATERAL (SELECT state,expires_at FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=e.id ORDER BY created_at DESC,id DESC LIMIT 1) l WHERE e.order_id=o.id AND l.state='active' AND (l.expires_at IS NULL OR l.expires_at>clock_timestamp()) AND g.fulfillment_status='fulfilled' AND NOT EXISTS(SELECT 1 FROM public.checkout_package_invalidations_v2 WHERE evidence_id=e.id)) THEN material:='unavailable'; END IF;
 ELSE
 IF NOT EXISTS(SELECT 1 FROM public.checkout_order_items WHERE order_id=o.id) OR EXISTS(SELECT 1 FROM public.checkout_order_items x WHERE x.order_id=o.id AND NOT EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id=o.id AND g.user_id=buyer AND g.program_id=o.program_id::uuid AND g.module_id=x.module_id AND g.is_active AND (g.expires_at IS NULL OR g.expires_at>clock_timestamp()))) THEN material:='unavailable'; END IF;
 END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 WHERE invoice_id=v.id AND (request->>'transaction_status' IN ('refund','partial_refund') OR request->>'fraud_status' IN ('challenge','deny'))) THEN payment:='needs_review'; material:='needs_review'; reason:='financial_provenance_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 WHERE order_id=o.id) THEN
 class:='needs_review';
 IF material='available' AND EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 a JOIN public.enrollments en ON en.id=a.enrollment_id WHERE a.order_id=o.id AND en.status='aktif' AND public.midtrans_placement_valid_v2(a.order_id,en.id,en.user_id,en.batch_id,en.tier,en.checkout_order_id,en.enrollment_source)) THEN class:='active'; END IF;
 END IF;
 -- Buyer-only stored payment instructions; admin sees explicit null.
 IF v.contract_version IS DISTINCT FROM 3 AND current_setting('role',true)='authenticated' AND auth.uid()=buyer AND payment='awaiting' THEN
 SELECT jsonb_build_object('snap_token',request->'snap_token','redirect_url',request->'redirect_url') INTO instructions FROM public.checkout_midtrans_results_v2 WHERE invoice_id=v.id AND request->>'outcome'='instructions';
 END IF;
 RETURN jsonb_build_object('contract_version',2,'order_id',o.id,'program_id',q->'program_id','order_kind',o.order_kind,'tier_type',o.tier_type,'pricing_rule',q->'pricing_rule','amount',o.amount,'gross_amount',q->'gross_amount','credit_amount',q->'credit_amount','currency','IDR','payment_state',payment,'material_state',material,'class_state',class,'can_continue',instructions IS NOT NULL,'can_reconcile',v.id IS NOT NULL AND v.contract_version IS DISTINCT FROM 3,'review_reason',reason,'source_order_id',q#>'{source,source_order_id}','scope_hash',o.scope_hash,'quote_hash',q->'quote_hash','invoice_id',v.id,'instructions',instructions);
END $function$;
