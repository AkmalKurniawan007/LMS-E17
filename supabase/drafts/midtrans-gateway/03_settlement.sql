-- UNAPPLIED. Task2 normalized service evidence, never callback authority.
CREATE TABLE public.checkout_midtrans_results_v2 (
 invoice_id uuid PRIMARY KEY REFERENCES public.payment_invoices(id), request jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.checkout_midtrans_observations_v2 (
 id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(), invoice_id uuid NOT NULL REFERENCES public.payment_invoices(id),
 request jsonb NOT NULL, outcome text NOT NULL CHECK(outcome IN ('unpaid','paid_candidate','needs_review')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(invoice_id,request)
);
CREATE TABLE public.checkout_bundle_materials_v2 (
 order_id uuid PRIMARY KEY REFERENCES public.checkout_orders(id), grant_id uuid NOT NULL UNIQUE REFERENCES public.checkout_bundle_grants(id),
 settlement_id uuid NOT NULL UNIQUE REFERENCES public.checkout_settlement_events(id), user_id uuid NOT NULL REFERENCES public.users(id),
 program_id uuid NOT NULL REFERENCES public.marketing_programs(id), tier_type text NOT NULL CHECK(tier_type IN ('expert','complete')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Receipt holds original settlement, including terminal legacy-compatible late cases.
CREATE TABLE public.checkout_late_payment_events_v2 (
 invoice_id uuid PRIMARY KEY REFERENCES public.payment_invoices(id), observation_id uuid NOT NULL REFERENCES public.checkout_midtrans_observations_v2(id),
 receipt jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION public.midtrans_keys_v2(p jsonb, keys text[]) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(p) k) IS DISTINCT FROM (SELECT array_agg(k ORDER BY k) FROM unnest(keys) k) THEN RAISE EXCEPTION 'Strict required fields, no additional fields'; END IF;
END $$;
CREATE FUNCTION public.midtrans_bound_request_v2(invoice uuid,p jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE b jsonb; k text;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 b:=public.midtrans_invoice_binding_v2(invoice);
 FOREACH k IN ARRAY ARRAY['contract_version','invoice_id','order_id','scope_hash','gateway_account_id','config_identity'] LOOP
 IF p->k IS DISTINCT FROM b->k THEN RAISE EXCEPTION 'Provider evidence binding mismatch: %',k; END IF;
 END LOOP;
 RETURN b;
END $$;
CREATE FUNCTION public.record_midtrans_invoice_result_v2(p_invoice_id uuid,p_result jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b jsonb; old jsonb; replay boolean:=false; u uuid; oid uuid;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 PERFORM public.midtrans_keys_v2(p_result,ARRAY['contract_version','invoice_id','order_id','scope_hash','gateway_account_id','config_identity','outcome','snap_token','redirect_url','diagnostic_code']);
 SELECT user_id,order_id INTO STRICT u,oid FROM public.payment_invoices WHERE id=p_invoice_id;
 PERFORM public.lock_checkout_buyer_v1(u); PERFORM 1 FROM public.checkout_orders WHERE id=oid FOR UPDATE;
 PERFORM 1 FROM public.checkout_intents WHERE expected_order_id=oid FOR UPDATE;
 PERFORM 1 FROM public.payment_invoices WHERE id=p_invoice_id FOR UPDATE;
 b:=public.midtrans_bound_request_v2(p_invoice_id,p_result);
 IF p_result->>'outcome' IS NULL OR p_result->>'outcome' NOT IN ('instructions','unknown') OR
 (p_result->'diagnostic_code'<>'null'::jsonb AND (jsonb_typeof(p_result->'diagnostic_code')<>'string' OR length(p_result->>'diagnostic_code') NOT BETWEEN 1 AND 100)) THEN RAISE EXCEPTION 'Invalid result'; END IF;
 IF p_result->>'outcome'='instructions' THEN
 IF jsonb_typeof(p_result->'snap_token') IS DISTINCT FROM 'string' OR p_result->>'snap_token' !~ '^[A-Za-z0-9_-]{8,200}$' OR p_result->>'redirect_url' IS DISTINCT FROM 'https://app.sandbox.midtrans.com/snap/v2/vtweb/'||(p_result->>'snap_token') THEN RAISE EXCEPTION 'Invalid Sandbox token/redirect correspondence'; END IF;
 ELSE
 IF p_result->'snap_token' IS DISTINCT FROM 'null'::jsonb OR p_result->'redirect_url' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Unknown has no instructions'; END IF;
 END IF;
 SELECT request INTO old FROM public.checkout_midtrans_results_v2 WHERE invoice_id=p_invoice_id;
 IF FOUND THEN
 -- Lost response may later recover instructions, but immutable original cannot be replaced.
 IF old IS DISTINCT FROM p_result THEN RAISE EXCEPTION 'Immutable Snap result; reconcile original attempt'; END IF; replay:=true;
 ELSE INSERT INTO public.checkout_midtrans_results_v2(invoice_id,request) VALUES(p_invoice_id,p_result); END IF;
 RETURN jsonb_build_object('contract_version',2,'invoice_id',p_invoice_id,'order_id',oid,'scope_hash',b->>'scope_hash','outcome',p_result->>'outcome','replayed',replay);
END $$;
CREATE FUNCTION public.record_midtrans_status_observation_v2(p_invoice_id uuid,p_observation jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b jsonb; r public.checkout_midtrans_observations_v2%ROWTYPE; outcome text:='needs_review'; st text; f text; tx text; u uuid; oid uuid; t timestamptz;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 PERFORM public.midtrans_keys_v2(p_observation,ARRAY['contract_version','invoice_id','order_id','scope_hash','gateway_account_id','config_identity','merchant_order_id','merchant_code','environment','amount','currency','transaction_id','transaction_status','fraud_status','payment_type','observed_at','response_digest']);
 SELECT user_id,order_id INTO STRICT u,oid FROM public.payment_invoices WHERE id=p_invoice_id;
 PERFORM public.lock_checkout_buyer_v1(u); PERFORM 1 FROM public.checkout_orders WHERE id=oid FOR UPDATE;
 PERFORM 1 FROM public.checkout_intents WHERE expected_order_id=oid FOR UPDATE;
 PERFORM 1 FROM public.payment_invoices WHERE id=p_invoice_id FOR UPDATE;
 b:=public.midtrans_bound_request_v2(p_invoice_id,p_observation);
 IF p_observation->'merchant_order_id' IS DISTINCT FROM b->'merchant_order_id' OR p_observation->'amount' IS DISTINCT FROM b->'amount' OR p_observation->'currency' IS DISTINCT FROM b->'currency' OR p_observation->'environment' IS DISTINCT FROM b->'environment' OR (p_observation->'merchant_code'<>'null'::jsonb AND p_observation->'merchant_code' IS DISTINCT FROM b->'merchant_code') THEN RAISE EXCEPTION 'Provider identity/amount mismatch'; END IF;
 IF jsonb_typeof(p_observation->'transaction_status') IS DISTINCT FROM 'string' OR (p_observation->'fraud_status'<>'null'::jsonb AND jsonb_typeof(p_observation->'fraud_status') IS DISTINCT FROM 'string') THEN RAISE EXCEPTION 'Invalid normalized status'; END IF;
 st:=p_observation->>'transaction_status'; f:=p_observation->>'fraud_status'; tx:=p_observation->>'transaction_id';
 IF st IS NULL OR st NOT IN ('capture','settlement','pending','deny','cancel','expire','refund','partial_refund','authorize','not_found','unknown') OR (f IS NOT NULL AND f NOT IN ('accept','challenge','deny')) OR p_observation->>'response_digest' !~ '^[a-f0-9]{64}$' OR jsonb_typeof(p_observation->'response_digest') IS DISTINCT FROM 'string' OR jsonb_typeof(p_observation->'observed_at') IS DISTINCT FROM 'string' OR (tx IS NOT NULL AND (jsonb_typeof(p_observation->'transaction_id')<>'string' OR length(btrim(tx)) NOT BETWEEN 1 AND 256 OR tx<>btrim(tx))) OR (p_observation->'payment_type'<>'null'::jsonb AND jsonb_typeof(p_observation->'payment_type')<>'string') THEN RAISE EXCEPTION 'Invalid normalized status'; END IF;
 t:=(p_observation->>'observed_at')::timestamptz;
 IF NOT isfinite(t) OR t>clock_timestamp()+interval '1 minute' THEN RAISE EXCEPTION 'Invalid observation time'; END IF;
 IF tx IS NOT NULL AND p_observation->'merchant_code'=b->'merchant_code' AND
 ((st IN ('capture','settlement') AND p_observation->>'payment_type'='credit_card' AND f='accept') OR
 (st='settlement' AND p_observation->>'payment_type' IN ('bank_transfer','echannel','gopay','shopeepay','qris','cstore') AND (f IS NULL OR f='accept'))) THEN outcome:='paid_candidate';
 ELSIF st IN ('pending','cancel','expire','deny','not_found') AND (f IS NULL OR f='accept') THEN outcome:='unpaid'; END IF;
 SELECT * INTO r FROM public.checkout_midtrans_observations_v2 WHERE invoice_id=p_invoice_id AND request=p_observation;
 IF FOUND THEN RETURN jsonb_build_object('contract_version',2,'observation_id',r.id,'invoice_id',p_invoice_id,'outcome',r.outcome,'replayed',true); END IF;
 INSERT INTO public.checkout_midtrans_observations_v2(invoice_id,request,outcome) VALUES(p_invoice_id,p_observation,outcome) RETURNING * INTO r;
 IF st IN ('refund','partial_refund') OR f IN ('challenge','deny') THEN
 INSERT INTO public.checkout_package_invalidations_v2(evidence_id,reason,audit_reference) SELECT id,'provider_financial_invalidation','observation:'||r.id FROM public.checkout_package_evidence_v2 WHERE order_id=oid;
 END IF;
 RETURN jsonb_build_object('contract_version',2,'observation_id',r.id,'invoice_id',p_invoice_id,'outcome',outcome,'replayed',false);
END $$;
CREATE FUNCTION public.settle_midtrans_invoice_v2(p_invoice_id uuid,p_observation_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.payment_invoices%ROWTYPE; o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE; obs public.checkout_midtrans_observations_v2%ROWTYPE;
 b jsonb; q jsonb; receipt jsonb; old jsonb; reason text; fulfilled boolean:=true; recorded timestamptz; source uuid; reservation uuid; grantid uuid; evidence uuid; parenthash text; tx text; h text;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id;
 PERFORM public.lock_checkout_buyer_v1(v.user_id);
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=v.order_id FOR UPDATE;
 SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id FOR UPDATE;
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id FOR UPDATE;
 recorded:=clock_timestamp(); -- Authority clock AFTER all contended buyer/order/intent/invoice locks.
 b:=public.midtrans_invoice_binding_v2(v.id); q:=b->'quote';
 SELECT * INTO STRICT obs FROM public.checkout_midtrans_observations_v2 WHERE id=p_observation_id AND invoice_id=v.id;
 PERFORM public.midtrans_bound_request_v2(v.id,obs.request); tx:=obs.request->>'transaction_id';
 IF obs.outcome<>'paid_candidate' THEN RAISE EXCEPTION 'Independently authenticated paid candidate required'; END IF;
 SELECT e.receipt INTO old FROM public.checkout_late_payment_events_v2 e WHERE e.invoice_id=v.id;
 IF FOUND THEN
 IF old->>'transaction_id' IS DISTINCT FROM tx THEN RAISE EXCEPTION 'Successful transaction ID mismatch'; END IF;
 RETURN old||jsonb_build_object('replayed',true);
 END IF;
 -- An older paid snapshot cannot grant after a later unknown/refund/fraud status.
 IF EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 x WHERE x.invoice_id=v.id AND x.id<>obs.id AND (x.request->>'observed_at')::timestamptz >= (obs.request->>'observed_at')::timestamptz AND x.outcome<>'paid_candidate') THEN fulfilled:=false; reason:='financial_provenance_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 x WHERE x.invoice_id=v.id AND (x.request->>'transaction_status' IN ('refund','partial_refund') OR x.request->>'fraud_status' IN ('challenge','deny'))) THEN fulfilled:=false; reason:='financial_provenance_invalid'; END IF;
 IF v.provider_reference IS NOT NULL AND v.provider_reference<>tx THEN RAISE EXCEPTION 'Successful transaction ID mismatch'; END IF;
 IF v.payment_recorded THEN RAISE EXCEPTION 'Payment without v2 immutable receipt requires review'; END IF;
 IF o.status<>'pending' OR i.status NOT IN ('created','invoice_prepared') OR v.status NOT IN ('prepared','pending','unknown') OR v.fulfillment_status<>'pending' THEN fulfilled:=false; reason:=COALESCE(reason,'source_unavailable'); END IF;
 source:=(q#>>'{source,source_evidence_id}')::uuid;
 IF source IS NOT NULL THEN
 BEGIN
 IF public.midtrans_chain_v2(source,v.user_id,v.program_id) IS DISTINCT FROM q->'source' THEN RAISE EXCEPTION 'Source changed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM (SELECT state,expires_at FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=source ORDER BY created_at DESC,id DESC LIMIT 1) l WHERE state='active' AND (expires_at IS NULL OR expires_at>recorded)) THEN RAISE EXCEPTION 'Current source expired'; END IF;
 SELECT r.id INTO STRICT reservation FROM public.checkout_credit_reservations_v2 r WHERE r.order_id=o.id AND r.source_evidence_id=source AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id) AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id);
 IF EXISTS(SELECT 1 FROM public.checkout_credit_reservations_v2 r WHERE r.source_evidence_id=source AND r.id<>reservation AND (NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id) OR EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id))) THEN RAISE EXCEPTION 'Source consumed elsewhere'; END IF;
 EXCEPTION WHEN OTHERS THEN fulfilled:=false; reason:=COALESCE(reason,'source_unavailable'); END;
 END IF;
 -- Scope overlap cannot overwrite independent grant provenance.
 IF o.order_kind='modular' AND EXISTS(SELECT 1 FROM public.module_access_grants g JOIN public.checkout_order_items x ON x.module_id=g.module_id WHERE x.order_id=o.id AND g.user_id=v.user_id AND g.is_active AND (g.expires_at IS NULL OR g.expires_at>recorded)) THEN fulfilled:=false; reason:=COALESCE(reason,'material_fulfillment_pending'); END IF;
 UPDATE public.payment_invoices SET provider_reference=tx,status='paid',payment_recorded=true,payment_recorded_at=recorded,fulfillment_status=CASE WHEN fulfilled THEN 'fulfilled' ELSE 'needs_review' END,review_reason=reason,updated_at=recorded WHERE id=v.id;
 IF fulfilled AND o.order_kind='modular' THEN
 INSERT INTO public.module_access_grants(user_id,program_id,module_id,checkout_order_id,is_active,granted_at,expires_at) SELECT v.user_id,v.program_id,module_id,o.id,true,recorded,NULL FROM public.checkout_order_items WHERE order_id=o.id ORDER BY module_id;
 IF (SELECT count(*) FROM public.module_access_grants WHERE checkout_order_id=o.id)<>(SELECT count(*) FROM public.checkout_order_items WHERE order_id=o.id) THEN RAISE EXCEPTION 'Exact grants incomplete'; END IF;
 END IF;
 INSERT INTO public.checkout_settlement_events(id,invoice_id,order_id,user_id,program_id,merchant_order_id,reference,amount,currency,merchant_code,environment,scope_hash,order_kind,tier_type,fulfillment_status,grants_complete,settled_at)
 VALUES(v.settlement_event_id,v.id,o.id,v.user_id,v.program_id,v.merchant_order_id,tx,v.amount,v.currency,v.merchant_code,v.environment,v.scope_hash,v.order_kind,v.tier_type,CASE WHEN fulfilled THEN 'fulfilled' ELSE 'needs_review' END,fulfilled,recorded);
 IF fulfilled AND o.order_kind='bundle' THEN
 INSERT INTO public.checkout_bundle_grants(order_id,user_id,program_id,tier_type,fulfillment_status,granted_at) VALUES(o.id,v.user_id,v.program_id,v.tier_type,'fulfilled',recorded) RETURNING id INTO grantid;
 INSERT INTO public.checkout_bundle_materials_v2(order_id,grant_id,settlement_id,user_id,program_id,tier_type) VALUES(o.id,grantid,v.settlement_event_id,v.user_id,v.program_id,v.tier_type);
 IF reservation IS NOT NULL THEN INSERT INTO public.checkout_credit_consumption_v2(reservation_id,settlement_id) VALUES(reservation,v.settlement_event_id); END IF;
 SELECT chain_hash INTO parenthash FROM public.checkout_package_evidence_v2 WHERE id=source;
 h:=encode(extensions.digest(jsonb_build_object('order_id',o.id,'settlement_id',v.settlement_event_id,'grant_id',grantid,'user_id',v.user_id,'program_id',v.program_id,'tier_type',v.tier_type,'gross_value',(q->>'gross_amount')::bigint,'net_paid',v.amount,'carried_credit',(q->>'credit_amount')::bigint,'parent_id',source,'parent_hash',parenthash)::text,'sha256'),'hex');
 INSERT INTO public.checkout_package_evidence_v2(user_id,program_id,order_id,settlement_id,grant_id,tier_type,gross_value,net_paid,carried_credit,parent_id,chain_hash) VALUES(v.user_id,v.program_id,o.id,v.settlement_event_id,grantid,v.tier_type,(q->>'gross_amount')::bigint,v.amount,(q->>'credit_amount')::bigint,source,h) RETURNING id INTO evidence;
 INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) VALUES(evidence,'active','settlement:'||v.settlement_event_id);
 IF source IS NOT NULL THEN INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) VALUES(source,'superseded','settlement:'||v.settlement_event_id); END IF;
 END IF;
 INSERT INTO public.notification_outbox(id,event_type,event_key,user_id,order_id,invoice_id,channel,recipient,template_key,payload) VALUES(v.outbox_event_id,'payment_settled','settlement:'||v.id,v.user_id,o.id,v.id,'in_app',v.user_id::text,'payment_settled_v2',jsonb_build_object('invoice_id',v.id,'order_id',o.id,'fulfillment_status',CASE WHEN fulfilled THEN 'fulfilled' ELSE 'needs_review' END));
 IF o.status='pending' THEN UPDATE public.checkout_orders SET status=CASE WHEN fulfilled THEN 'paid' ELSE 'needs_review' END,access_granted=fulfilled,access_granted_at=CASE WHEN fulfilled THEN recorded ELSE NULL END,updated_at=recorded WHERE id=o.id; END IF;
 IF i.status IN ('created','invoice_prepared') THEN UPDATE public.checkout_intents SET status='completed',updated_at=recorded WHERE id=i.id; END IF;
 receipt:=jsonb_build_object('contract_version',2,'invoice_id',v.id,'order_id',o.id,'scope_hash',v.scope_hash,'gateway_account_id',v.gateway_account_id,'config_identity',b->>'config_identity','user_id',v.user_id,'program_id',v.program_id,'merchant_order_id',v.merchant_order_id,'transaction_id',tx,'amount',v.amount,'currency','IDR','environment','sandbox','payment_recorded',true,'material_state',CASE WHEN fulfilled THEN 'available' ELSE 'needs_review' END,'class_state',CASE WHEN NOT fulfilled THEN 'needs_review' WHEN o.order_kind='modular' THEN 'not_applicable' ELSE 'awaiting_placement' END,'replayed',false,'settlement_event_id',v.settlement_event_id,'outbox_event_id',v.outbox_event_id,'review_reason',reason);
 INSERT INTO public.checkout_late_payment_events_v2(invoice_id,observation_id,receipt) VALUES(v.id,obs.id,receipt);
 RETURN receipt;
END $$;
DO $$ DECLARE n text; BEGIN
 FOREACH n IN ARRAY ARRAY['checkout_midtrans_results_v2','checkout_midtrans_observations_v2','checkout_bundle_materials_v2','checkout_late_payment_events_v2'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',n); EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',n);
 EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',n);
 EXECUTE format('CREATE TRIGGER immutable_v2 BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2()',n);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.midtrans_keys_v2(jsonb,text[]),public.midtrans_bound_request_v2(uuid,jsonb),public.record_midtrans_invoice_result_v2(uuid,jsonb),public.record_midtrans_status_observation_v2(uuid,jsonb),public.settle_midtrans_invoice_v2(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_midtrans_invoice_result_v2(uuid,jsonb),public.record_midtrans_status_observation_v2(uuid,jsonb),public.settle_midtrans_invoice_v2(uuid,uuid) TO service_role;
