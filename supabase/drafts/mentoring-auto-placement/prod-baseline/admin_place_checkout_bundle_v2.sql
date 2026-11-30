CREATE OR REPLACE FUNCTION public.admin_place_checkout_bundle_v2(p_order_id uuid, p_batch_id uuid, p_expected_scope_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
END $function$;
