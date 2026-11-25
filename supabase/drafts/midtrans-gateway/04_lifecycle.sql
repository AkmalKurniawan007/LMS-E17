-- UNAPPLIED. Additive lifecycle; initial settlement/grant provenance never rewritten.
-- Explicit ACL finalization at end; no inherited-default access.
-- Availability follows task-2-placement-availability.md; dates use validated stored zone.
CREATE TABLE public.checkout_bundle_placements_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id),
 batch_id uuid NOT NULL REFERENCES public.batches(id), enrollment_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES public.users(id), admin_id uuid NOT NULL REFERENCES public.users(id),
 scope_hash text NOT NULL, tier_type text NOT NULL CHECK(tier_type IN ('expert','complete')),
 original_order_id uuid REFERENCES public.checkout_orders(id), enrollment_source text NOT NULL,
 basis_tier text NOT NULL CHECK(basis_tier IN ('expert','complete','bootcamp')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_midtrans_closures_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), invoice_id uuid NOT NULL UNIQUE REFERENCES public.payment_invoices(id),
 observation_id uuid NOT NULL REFERENCES public.checkout_midtrans_observations_v2(id), request jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION public.midtrans_placement_valid_v2(p_order uuid,p_enrollment uuid,p_user uuid,p_batch uuid,p_tier text,p_original uuid,p_source text) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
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
$$;
-- Versioned branch only for relationally proven canonical placement. Legacy deny path retained below.
CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
END $$;
CREATE FUNCTION public.admin_place_checkout_bundle_v2(p_order_id uuid,p_batch_id uuid,p_expected_scope_hash text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.checkout_orders%ROWTYPE; b public.batches%ROWTYPE; en public.enrollments%ROWTYPE; a public.checkout_bundle_placements_v2%ROWTYPE; q jsonb; buyer uuid; mapped uuid; zone text; today date; eid uuid; original uuid; src text; authority_at timestamptz; material public.checkout_bundle_materials_v2%ROWTYPE;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') THEN RAISE EXCEPTION 'Fresh authenticated canonical admin required'; END IF;
 SELECT user_id INTO STRICT buyer FROM public.checkout_orders WHERE id=p_order_id;
 PERFORM public.lock_checkout_buyer_v1(buyer);
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id FOR UPDATE;
 PERFORM 1 FROM public.checkout_intents WHERE id=o.intent_id FOR UPDATE;
 PERFORM 1 FROM public.payment_invoices WHERE order_id=o.id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.payment_invoices WHERE order_id=o.id AND contract_version=3) THEN
   q:=public.assert_midtrans_core_scope_v3(o.id);
   IF public.midtrans_checkout_current_v2(o.id)->>'material_state' IS DISTINCT FROM 'available' THEN RAISE EXCEPTION 'Placement requires current exact material rights'; END IF;
 ELSE q:=public.assert_midtrans_scope_v2(o.id); END IF;
 IF p_expected_scope_hash IS DISTINCT FROM o.scope_hash OR o.order_kind<>'bundle' OR o.tier_type NOT IN ('expert','complete') THEN RAISE EXCEPTION 'Exact bundle scope required'; END IF;
 SELECT * INTO a FROM public.checkout_bundle_placements_v2 WHERE order_id=o.id;
 IF FOUND THEN
 IF a.batch_id IS DISTINCT FROM p_batch_id THEN RAISE EXCEPTION 'Immutable explicit batch placement'; END IF;
 RETURN jsonb_build_object('contract_version',2,'placement_id',a.id,'order_id',o.id,'batch_id',a.batch_id,'scope_hash',o.scope_hash,'material_state','available','class_state','active','replayed',true);
 END IF;
 SELECT * INTO STRICT material FROM public.checkout_bundle_materials_v2 WHERE order_id=o.id;
 SELECT lms_program_id INTO mapped FROM public.marketing_programs WHERE id=material.program_id FOR SHARE;
 SELECT * INTO STRICT b FROM public.batches WHERE id=p_batch_id FOR UPDATE;
 SELECT * INTO en FROM public.enrollments WHERE user_id=buyer AND batch_id=b.id FOR UPDATE;
 -- All contended authority rows locked. Natural time still advances while waiting.
 authority_at:=clock_timestamp();
 PERFORM public.midtrans_chain_v2((SELECT id FROM public.checkout_package_evidence_v2 WHERE order_id=o.id),buyer,material.program_id);
 IF NOT EXISTS(SELECT 1 FROM (SELECT l.state,l.expires_at FROM public.checkout_package_lifecycle_v2 l JOIN public.checkout_package_evidence_v2 e ON e.id=l.evidence_id WHERE e.order_id=o.id ORDER BY l.created_at DESC,l.id DESC LIMIT 1) x WHERE state='active' AND (expires_at IS NULL OR expires_at>authority_at)) THEN RAISE EXCEPTION 'Placement requires current exact material rights'; END IF;
 zone:=CASE b.timezone WHEN 'WIB' THEN 'Asia/Jakarta' WHEN 'Asia/Jakarta' THEN 'Asia/Jakarta' WHEN 'WITA' THEN 'Asia/Makassar' WHEN 'Asia/Makassar' THEN 'Asia/Makassar' WHEN 'WIT' THEN 'Asia/Jayapura' WHEN 'Asia/Jayapura' THEN 'Asia/Jayapura' END;
 IF mapped IS NULL OR b.program_id IS DISTINCT FROM mapped OR zone IS NULL THEN RAISE EXCEPTION 'Placement requires review: mapping/timezone'; END IF;
 today:=(authority_at AT TIME ZONE zone)::date;
 IF b.status IS NULL OR b.status NOT IN ('akan_datang','berjalan') OR b.start_date IS NULL OR NOT isfinite(b.start_date) OR (b.end_date IS NOT NULL AND (NOT isfinite(b.end_date) OR b.end_date<b.start_date OR b.end_date<today)) THEN RAISE EXCEPTION 'Placement requires review: unavailable batch schedule'; END IF;
 IF en.id IS NOT NULL THEN
 IF en.status IS DISTINCT FROM 'aktif' OR en.tier IS NULL OR en.tier NOT IN ('expert','complete','bootcamp') OR (en.tier IN ('complete','bootcamp') AND o.tier_type='expert') THEN RAISE EXCEPTION 'Cannot downgrade or replace independent enrollment'; END IF;
 eid:=en.id; original:=en.checkout_order_id; src:=en.enrollment_source;
 ELSE eid:=extensions.uuid_generate_v4(); original:=o.id; src:='web_checkout'; END IF;
 INSERT INTO public.checkout_bundle_placements_v2(order_id,batch_id,enrollment_id,user_id,admin_id,scope_hash,tier_type,original_order_id,enrollment_source,basis_tier) VALUES(o.id,b.id,eid,buyer,auth.uid(),o.scope_hash,o.tier_type,original,src,CASE WHEN en.id IS NULL THEN o.tier_type ELSE en.tier END) RETURNING * INTO a;
 IF NOT public.midtrans_placement_valid_v2(o.id,eid,buyer,b.id,a.basis_tier,original,src) THEN RAISE EXCEPTION 'Placement relational proof incomplete'; END IF;
 IF en.id IS NULL THEN
 INSERT INTO public.enrollments(id,user_id,batch_id,status,enrollment_source,checkout_order_id,tier) VALUES(eid,buyer,b.id,'aktif',src,original,o.tier_type);
 END IF; -- Reused physical basis/provenance is never replaced by a financed increment.
 UPDATE public.users SET role='siswa' WHERE id=buyer AND role IS NULL;
 RETURN jsonb_build_object('contract_version',2,'placement_id',a.id,'order_id',o.id,'batch_id',b.id,'scope_hash',o.scope_hash,'material_state','available','class_state','active','replayed',false);
END $$;
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['checkout_bundle_placements_v2','checkout_midtrans_closures_v2'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',n); EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',n);
 EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',n);
 EXECUTE format('CREATE TRIGGER immutable_v2 BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2()',n);
 END LOOP;
END $$;
CREATE FUNCTION public.midtrans_reader_v2(p_order_id uuid) RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $$
DECLARE buyer uuid;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 IF current_setting('role',true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Fresh authenticated user required'; END IF;
 SELECT user_id INTO STRICT buyer FROM public.checkout_orders WHERE id=p_order_id;
 IF buyer IS DISTINCT FROM auth.uid() AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') THEN RAISE EXCEPTION 'Owner or canonical admin required'; END IF;
 RETURN buyer;
END $$;
-- Shared owner-only internal current-state computation; no caller-supplied identity.
CREATE FUNCTION public.midtrans_checkout_current_v2(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
END $$;
CREATE FUNCTION public.get_midtrans_checkout_v2(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM public.midtrans_reader_v2(p_order_id);
 RETURN public.midtrans_checkout_current_v2(p_order_id);
END $$;
-- Shared exact native computation. Private invoker-only, no service/authenticated direct execute.
CREATE FUNCTION public.midtrans_enrollment_authority_v2(p_enrollment_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
END $$;
CREATE FUNCTION public.get_checkout_enrollment_authority_v2(p_enrollment_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Fresh authenticated user required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.enrollments WHERE id=p_enrollment_id AND user_id=auth.uid()) AND NOT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') THEN RAISE EXCEPTION 'Owner or canonical admin required'; END IF;
 RETURN public.midtrans_enrollment_authority_v2(p_enrollment_id);
END $$;
CREATE FUNCTION public.service_checkout_enrollment_authority_v2(p_enrollment_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 RETURN public.midtrans_enrollment_authority_v2(p_enrollment_id);
END $$;
REVOKE ALL ON FUNCTION public.midtrans_checkout_current_v2(uuid),public.midtrans_enrollment_authority_v2(uuid),public.get_checkout_enrollment_authority_v2(uuid),public.service_checkout_enrollment_authority_v2(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_checkout_enrollment_authority_v2(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.service_checkout_enrollment_authority_v2(uuid) TO service_role;
CREATE FUNCTION public.cancel_midtrans_checkout_v2(p_order_id uuid,p_expected_scope_hash text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE buyer uuid; o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE; v public.payment_invoices%ROWTYPE; cancelled boolean:=false; replay boolean:=false;
BEGIN
 buyer:=public.midtrans_reader_v2(p_order_id); PERFORM public.lock_checkout_buyer_v1(buyer);
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id FOR UPDATE;
 SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id FOR UPDATE;
 SELECT * INTO v FROM public.payment_invoices WHERE order_id=o.id FOR UPDATE;
 PERFORM public.assert_midtrans_scope_v2(o.id);
 IF p_expected_scope_hash IS DISTINCT FROM o.scope_hash THEN RAISE EXCEPTION 'Cancellation scope mismatch'; END IF;
 IF v.id IS NULL THEN
 IF o.status='cancelled' AND i.status='cancelled' THEN cancelled:=true; replay:=true;
 ELSIF o.status='pending' AND i.status='created' THEN
 UPDATE public.checkout_intents SET status='cancelled',updated_at=clock_timestamp() WHERE id=i.id;
 UPDATE public.checkout_orders SET status='cancelled',updated_at=clock_timestamp() WHERE id=o.id;
 INSERT INTO public.checkout_credit_release_v2(reservation_id,reason) SELECT id,'before_attempt' FROM public.checkout_credit_reservations_v2 WHERE order_id=o.id;
 cancelled:=true;
 END IF;
 END IF;
 RETURN jsonb_build_object('contract_version',2,'order_id',o.id,'scope_hash',o.scope_hash,'cancelled',cancelled,'outcome',CASE WHEN cancelled THEN 'cancelled' ELSE 'requires_review' END,'replayed',replay,'invoice_id',v.id);
END $$;
CREATE FUNCTION public.record_midtrans_whole_snap_closure_v2(p_invoice_id uuid,p_observation_id uuid,p_closure_evidence jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b jsonb; v public.payment_invoices%ROWTYPE; obs public.checkout_midtrans_observations_v2%ROWTYPE; c public.checkout_midtrans_closures_v2%ROWTYPE; token text; released boolean:=false; closed timestamptz;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id;
 PERFORM public.lock_checkout_buyer_v1(v.user_id); PERFORM 1 FROM public.checkout_orders WHERE id=v.order_id FOR UPDATE;
 PERFORM 1 FROM public.checkout_intents WHERE expected_order_id=v.order_id FOR UPDATE;
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id FOR UPDATE;
 b:=public.midtrans_invoice_binding_v2(v.id);
 -- Unsupported assertions never release; exact normalized supported proof only.
 IF jsonb_typeof(p_closure_evidence) IS DISTINCT FROM 'object' OR p_closure_evidence->>'closure_kind' IS DISTINCT FROM 'authenticated_snap_token_cancel_success' THEN
 RETURN jsonb_build_object('contract_version',2,'closure_id',NULL,'invoice_id',v.id,'reservation_released',false,'outcome','requires_review','replayed',false);
 END IF;
 PERFORM public.midtrans_keys_v2(p_closure_evidence,ARRAY['contract_version','invoice_id','order_id','scope_hash','gateway_account_id','config_identity','observation_id','merchant_order_id','closure_kind','token_fingerprint','closed_at','response_digest','cancel_response_digest','cancelled_at','core_observed_at']);
 PERFORM public.midtrans_bound_request_v2(v.id,p_closure_evidence);
 IF p_closure_evidence->>'observation_id' IS DISTINCT FROM p_observation_id::text OR p_closure_evidence->'merchant_order_id' IS DISTINCT FROM b->'merchant_order_id' THEN RAISE EXCEPTION 'Closure identity mismatch'; END IF;
 SELECT * INTO STRICT obs FROM public.checkout_midtrans_observations_v2 WHERE id=p_observation_id AND invoice_id=v.id;
 SELECT request->>'snap_token' INTO token FROM public.checkout_midtrans_results_v2 WHERE invoice_id=v.id AND request->>'outcome'='instructions';
 IF jsonb_typeof(p_closure_evidence->'token_fingerprint') IS DISTINCT FROM 'string' OR jsonb_typeof(p_closure_evidence->'cancel_response_digest') IS DISTINCT FROM 'string' OR jsonb_typeof(p_closure_evidence->'response_digest') IS DISTINCT FROM 'string' OR jsonb_typeof(p_closure_evidence->'closed_at') IS DISTINCT FROM 'string' OR jsonb_typeof(p_closure_evidence->'cancelled_at') IS DISTINCT FROM 'string' OR jsonb_typeof(p_closure_evidence->'core_observed_at') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Invalid normalized closure types'; END IF;
 closed:=(p_closure_evidence->>'closed_at')::timestamptz;
 IF token IS NULL OR p_closure_evidence->>'token_fingerprint' IS DISTINCT FROM encode(extensions.digest(token,'sha256'),'hex') OR
 p_closure_evidence->'response_digest' IS DISTINCT FROM obs.request->'response_digest' OR COALESCE(p_closure_evidence->>'cancel_response_digest','') !~ '^[a-f0-9]{64}$' OR
 jsonb_typeof(p_closure_evidence->'closed_at') IS DISTINCT FROM 'string' OR jsonb_typeof(p_closure_evidence->'cancelled_at') IS DISTINCT FROM 'string' OR
 p_closure_evidence->'core_observed_at' IS DISTINCT FROM obs.request->'observed_at' OR closed IS NULL OR NOT isfinite(closed) OR closed>clock_timestamp() OR
 NOT isfinite((p_closure_evidence->>'cancelled_at')::timestamptz) OR (p_closure_evidence->>'cancelled_at')::timestamptz>closed OR (obs.request->>'observed_at')::timestamptz<closed OR
 obs.outcome<>'unpaid' OR obs.request->>'transaction_status' NOT IN ('cancel','expire') OR
 obs.request->'merchant_code' IS DISTINCT FROM b->'merchant_code' OR v.payment_recorded OR
 EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 x WHERE x.invoice_id=v.id AND ((x.request->>'observed_at')::timestamptz>(obs.request->>'observed_at')::timestamptz OR x.outcome='paid_candidate')) THEN
 RETURN jsonb_build_object('contract_version',2,'closure_id',NULL,'invoice_id',v.id,'reservation_released',false,'outcome','requires_review','replayed',false);
 END IF;
 SELECT * INTO c FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=v.id;
 IF FOUND THEN
 IF c.request IS DISTINCT FROM p_closure_evidence THEN RAISE EXCEPTION 'Immutable closure proof mismatch'; END IF;
 RETURN jsonb_build_object('contract_version',2,'closure_id',c.id,'invoice_id',v.id,'reservation_released',EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE closure_id=c.id),'outcome','closed','replayed',true);
 END IF;
 INSERT INTO public.checkout_midtrans_closures_v2(invoice_id,observation_id,request) VALUES(v.id,obs.id,p_closure_evidence) RETURNING * INTO c;
 INSERT INTO public.checkout_credit_release_v2(reservation_id,reason,closure_id)
 SELECT r.id,'whole_snap_closed',c.id FROM public.checkout_credit_reservations_v2 r WHERE r.order_id=v.order_id AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id) AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id);
 released:=FOUND;
 UPDATE public.checkout_orders SET status='cancelled',updated_at=clock_timestamp() WHERE id=v.order_id AND status='pending';
 UPDATE public.checkout_intents SET status='cancelled',updated_at=clock_timestamp() WHERE expected_order_id=v.order_id AND status IN ('created','invoice_prepared');
 RETURN jsonb_build_object('contract_version',2,'closure_id',c.id,'invoice_id',v.id,'reservation_released',released,'outcome','closed','replayed',false);
END $$;
-- Preserve checkout stage without forward table dependencies; refine only after lifecycle exists.
DO $patch$ DECLARE definition text; BEGIN
 definition:=pg_get_functiondef('public.quote_midtrans_checkout_v2(uuid,text,text,uuid[])'::regprocedure);
 IF position('en.status=''aktif'' AND en.tier IN (''expert'',''complete'',''bootcamp'')) OR' in definition)=0 THEN RAISE EXCEPTION 'Unexpected quote ownership branch'; END IF;
 EXECUTE replace(definition,'en.status=''aktif'' AND en.tier IN (''expert'',''complete'',''bootcamp'')) OR','en.status=''aktif'' AND en.tier IN (''expert'',''complete'',''bootcamp'') AND NOT EXISTS(SELECT 1 FROM public.checkout_bundle_placements_v2 a JOIN public.checkout_orders original ON original.id=en.checkout_order_id WHERE a.enrollment_id=en.id AND (original.order_kind IS NOT NULL OR original.intent_id IS NOT NULL OR original.scope_hash IS NOT NULL) AND public.midtrans_placement_valid_v2(a.order_id,en.id,en.user_id,en.batch_id,en.tier,en.checkout_order_id,en.enrollment_source))) OR');
END $patch$;
REVOKE ALL ON FUNCTION public.midtrans_reader_v2(uuid),public.midtrans_placement_valid_v2(uuid,uuid,uuid,uuid,text,uuid,text),public.admin_place_checkout_bundle_v2(uuid,uuid,text),public.get_midtrans_checkout_v2(uuid),public.cancel_midtrans_checkout_v2(uuid,text),public.record_midtrans_whole_snap_closure_v2(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_place_checkout_bundle_v2(uuid,uuid,text),public.get_midtrans_checkout_v2(uuid),public.cancel_midtrans_checkout_v2(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_midtrans_whole_snap_closure_v2(uuid,uuid,jsonb) TO service_role;
