-- Task 1 only; v1 routines and hash unchanged.
CREATE FUNCTION public.midtrans_buyer_v2() RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE u uuid:=auth.uid(); r text;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 IF current_setting('role',true) IS DISTINCT FROM 'authenticated' OR u IS NULL THEN RAISE EXCEPTION 'Authenticated buyer required'; END IF;
 SELECT role::text INTO r FROM public.users WHERE id=u;
 IF NOT FOUND OR r IN ('admin','mentor') THEN RAISE EXCEPTION 'Buyer role required'; END IF;
 RETURN u;
END $$;
CREATE FUNCTION public.midtrans_ready_v2(p_account uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a public.checkout_gateway_accounts%ROWTYPE; v public.checkout_midtrans_activation_v2%ROWTYPE;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 SELECT * INTO a FROM public.checkout_gateway_accounts WHERE id=p_account;
 IF NOT FOUND OR a.provider<>'midtrans' OR a.environment<>'sandbox' OR NOT a.is_active OR a.allowed_channels IS DISTINCT FROM ARRAY['SNAP']::text[] THEN RAISE EXCEPTION 'Midtrans Sandbox account unavailable'; END IF;
 SELECT * INTO v FROM public.checkout_midtrans_activation_v2 WHERE gateway_account_id=a.id ORDER BY created_at DESC,id DESC LIMIT 1;
 IF NOT FOUND OR NOT v.enabled OR v.approval_expires_at<=clock_timestamp() OR v.merchant_code<>a.merchant_code OR v.environment<>a.environment THEN RAISE EXCEPTION 'Midtrans SQL activation unavailable'; END IF;
 RETURN jsonb_build_object('gateway_account_id',a.id,'merchant_code',a.merchant_code,'environment',a.environment,'config_identity',v.config_identity,'activation_id',v.id);
END $$;
CREATE FUNCTION public.midtrans_chain_v2(p_evidence uuid,p_user uuid,p_program uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
END $$;
CREATE FUNCTION public.quote_midtrans_checkout_v2(p_program_id uuid,p_order_kind text,p_tier_type text,p_module_ids uuid[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid; ids uuid[]:='{}'; items jsonb:='[]'; gross numeric; credit bigint:=0; p public.marketing_programs%ROWTYPE; label text; q jsonb; source jsonb:='{}'; e public.checkout_package_evidence_v2%ROWTYPE; n integer; life public.checkout_package_lifecycle_v2%ROWTYPE;
BEGIN
 u:=public.midtrans_buyer_v2();
 IF p_order_kind IS NULL OR p_tier_type IS NULL OR NOT ((p_order_kind='modular' AND p_tier_type='junior') OR (p_order_kind='bundle' AND p_tier_type IN ('expert','complete'))) THEN RAISE EXCEPTION 'Invalid kind/tier'; END IF;
 SELECT * INTO p FROM public.marketing_programs WHERE id=p_program_id AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Program unavailable'; END IF;
 IF p_order_kind='modular' THEN
 IF p_module_ids IS NULL OR cardinality(p_module_ids) NOT BETWEEN 1 AND 50 OR array_ndims(p_module_ids)<>1 OR array_position(p_module_ids,NULL) IS NOT NULL OR cardinality(p_module_ids)<>(SELECT count(DISTINCT x) FROM unnest(p_module_ids) x) THEN RAISE EXCEPTION 'Invalid module selection'; END IF;
 SELECT array_agg(x ORDER BY x) INTO ids FROM unnest(p_module_ids) x;
 SELECT count(*),sum(price_idr),jsonb_agg(jsonb_build_object('module_id',id,'program_id',program_id,'title',title,'price_idr',price_idr,'sort_order',sort_order) ORDER BY id) INTO n,gross,items FROM public.course_modules WHERE id=ANY(ids) AND program_id=p_program_id AND is_published;
 IF n<>cardinality(ids) THEN RAISE EXCEPTION 'Invalid/unpublished module selection'; END IF;
 IF EXISTS(SELECT 1 FROM public.module_access_grants WHERE user_id=u AND program_id=p_program_id AND module_id=ANY(ids) AND is_active AND (expires_at IS NULL OR expires_at>clock_timestamp())) OR EXISTS(SELECT 1 FROM public.video_access WHERE user_id=u AND program_id=p_program_id::text AND is_active AND (expires_at IS NULL OR expires_at>clock_timestamp())) THEN RAISE EXCEPTION 'Already owned module selection'; END IF;
 label:='Paket Belajar Mandiri';
 ELSE
 IF COALESCE(cardinality(p_module_ids),0)<>0 THEN RAISE EXCEPTION 'Bundle cannot select modules'; END IF;
 SELECT t.price,t.label INTO gross,label FROM public.marketing_program_tiers t WHERE t.program_id=p_program_id AND t.tier_type=p_tier_type AND t.is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Tier unavailable'; END IF;
 END IF;
 -- Aggregate independent ownership before choosing any financial source. Legacy
 -- authority never becomes credit, even when a lower verified node exists.
 IF p_order_kind='bundle' AND (
 EXISTS(SELECT 1 FROM public.video_access WHERE user_id=u AND program_id=p_program_id::text AND is_active AND (expires_at IS NULL OR expires_at>clock_timestamp())) OR
 EXISTS(SELECT 1 FROM public.enrollments en JOIN public.batches b ON b.id=en.batch_id WHERE en.user_id=u AND b.program_id=p.lms_program_id AND en.status='aktif' AND en.tier IN ('expert','complete','bootcamp')) OR
 EXISTS(SELECT 1 FROM public.checkout_bundle_grants g WHERE g.user_id=u AND g.program_id=p_program_id AND g.fulfillment_status='fulfilled' AND NOT EXISTS(SELECT 1 FROM public.checkout_package_evidence_v2 ev WHERE ev.grant_id=g.id)) OR
 EXISTS(SELECT 1 FROM public.checkout_orders o WHERE o.user_id=u AND o.program_id=p_program_id::text AND o.tier_type IN ('expert','complete','bootcamp') AND o.status IN ('confirmed','paid') AND NOT EXISTS(SELECT 1 FROM public.checkout_package_evidence_v2 ev WHERE ev.order_id=o.id))
 ) THEN RAISE EXCEPTION 'Kredit upgrade memerlukan verifikasi admin'; END IF;
 -- Rank has no dependency on historical monetary ordering.
 IF EXISTS(SELECT 1 FROM public.checkout_package_evidence_v2 ev CROSS JOIN LATERAL (SELECT state,expires_at FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=ev.id ORDER BY created_at DESC,id DESC LIMIT 1) l WHERE ev.user_id=u AND ev.program_id=p_program_id AND l.state='active' AND (l.expires_at IS NULL OR l.expires_at>clock_timestamp()) AND (p_order_kind='modular' OR ev.tier_type='complete' OR ev.tier_type=p_tier_type)) THEN RAISE EXCEPTION 'Same/lower package repurchase rejected'; END IF;
 FOR e IN SELECT * FROM public.checkout_package_evidence_v2 WHERE user_id=u AND program_id=p_program_id ORDER BY gross_value DESC,id LOOP
 SELECT * INTO life FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=e.id ORDER BY created_at DESC,id DESC LIMIT 1;
 IF FOUND AND life.state='active' AND (life.expires_at IS NULL OR life.expires_at>clock_timestamp()) THEN
 IF p_order_kind='modular' THEN RAISE EXCEPTION 'Already owned bundle materials'; END IF;
 IF e.tier_type='complete' OR e.tier_type=p_tier_type THEN RAISE EXCEPTION 'Same/lower package repurchase rejected'; END IF;
 source:=public.midtrans_chain_v2(e.id,u,p_program_id); credit:=e.gross_value; EXIT;
 END IF;
 END LOOP;
 -- Known expired canonical nodes are not unknown legacy paid labels. Financial
 -- invalidations remain review-only even when their rights normally expired.
 IF EXISTS(SELECT 1 FROM public.checkout_package_evidence_v2 ev WHERE ev.user_id=u AND ev.program_id=p_program_id AND (EXISTS(SELECT 1 FROM public.checkout_package_invalidations_v2 WHERE evidence_id=ev.id) OR EXISTS(SELECT 1 FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=ev.id AND state='revoked'))) THEN RAISE EXCEPTION 'Unverified package financial chain'; END IF;
 IF gross IS NULL OR gross>9007199254740991 OR gross<=0 OR gross-credit<=0 THEN RAISE EXCEPTION 'Non-positive difference requires admin review'; END IF;
 q:=jsonb_build_object('contract_version',2,'provider','midtrans','environment','sandbox','checkout_mode','SNAP','pricing_rule','verified-package-difference-v1','user_id',u,'program_id',p_program_id,'program_name',p.name,'order_kind',p_order_kind,'tier_type',p_tier_type,'tier_label',label,'module_ids',ids,'items',items,'gross_amount',gross::bigint,'credit_amount',credit,'amount',(gross-credit)::bigint,'currency','IDR','source',source);
 RETURN q||jsonb_build_object('quote_hash',encode(extensions.digest(q::text,'sha256'),'hex'));
END $$;
CREATE FUNCTION public.assert_midtrans_scope_v2(p_order uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE; p public.checkout_pricing_v2%ROWTYPE; q jsonb; items jsonb; h text;
BEGIN
 IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order;
 SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id;
 SELECT * INTO STRICT p FROM public.checkout_pricing_v2 WHERE order_id=o.id;
 q:=p.quote;
 IF q->>'quote_hash' IS DISTINCT FROM p.quote_hash OR encode(extensions.digest((q-'quote_hash')::text,'sha256'),'hex')<>p.quote_hash OR i.expected_order_id<>o.id OR i.user_id<>o.user_id OR i.user_id::text<>q->>'user_id' OR i.program_id::text<>o.program_id OR i.program_id::text<>q->>'program_id' OR i.order_kind<>o.order_kind OR i.order_kind<>q->>'order_kind' OR i.tier_type<>o.tier_type OR i.tier_type<>q->>'tier_type' OR o.program_name<>q->>'program_name' OR o.tier_label<>q->>'tier_label' OR o.amount<>i.amount OR i.amount<>(q->>'amount')::bigint OR i.currency<>'IDR' OR i.payment_method<>'midtrans' OR o.payment_method<>'midtrans' OR i.environment<>'sandbox' OR i.channel_code<>'SNAP' OR i.allowed_channels_snapshot IS DISTINCT FROM ARRAY['SNAP']::text[] OR to_jsonb(i.item_module_ids) IS DISTINCT FROM q->'module_ids' OR p.source_evidence_id IS DISTINCT FROM (q#>>'{source,source_evidence_id}')::uuid THEN RAISE EXCEPTION 'Contradictory Midtrans scope'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_gateway_accounts a WHERE a.id=i.gateway_account_id AND a.provider='midtrans' AND a.environment=i.environment AND a.merchant_code=i.merchant_code) THEN RAISE EXCEPTION 'Midtrans account binding mismatch'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('module_id',module_id,'program_id',program_id,'title',title,'price_idr',price_idr,'sort_order',sort_order) ORDER BY module_id),'[]') INTO items FROM public.checkout_order_items WHERE order_id=o.id;
 IF items IS DISTINCT FROM q->'items' THEN RAISE EXCEPTION 'Immutable item scope mismatch'; END IF;
 h:=encode(extensions.digest(jsonb_build_object('quote',q,'gateway_account_id',i.gateway_account_id,'merchant_code',i.merchant_code,'environment',i.environment,'channel','SNAP','config_identity',p.config_identity,'activation_id',p.activation_id)::text,'sha256'),'hex');
 IF h IS DISTINCT FROM p.scope_hash OR h IS DISTINCT FROM i.scope_hash OR h IS DISTINCT FROM o.scope_hash THEN RAISE EXCEPTION 'Midtrans scope hash mismatch'; END IF;
 RETURN q||jsonb_build_object('scope_hash',h,'order_id',o.id,'intent_id',i.id,'gateway_account_id',i.gateway_account_id,'config_identity',p.config_identity,'activation_id',p.activation_id);
END $$;
CREATE FUNCTION public.create_midtrans_checkout_intent_v2(p_program_id uuid,p_order_kind text,p_tier_type text,p_module_ids uuid[],p_idempotency_key text,p_gateway_account_id uuid,p_expected_quote_hash text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid; ids uuid[]:='{}'; basket text; i public.checkout_intents%ROWTYPE; q jsonb; a jsonb; h text; oi uuid:=extensions.uuid_generate_v4(); ii uuid:=extensions.uuid_generate_v4(); source uuid; x jsonb;
BEGIN
 u:=public.midtrans_buyer_v2();
 IF p_idempotency_key IS NULL OR length(p_idempotency_key) NOT BETWEEN 16 AND 128 OR p_idempotency_key<>btrim(p_idempotency_key) OR p_gateway_account_id IS NULL THEN RAISE EXCEPTION 'Explicit account/request key required'; END IF;
 IF p_module_ids IS NOT NULL AND cardinality(p_module_ids)>0 THEN SELECT array_agg(v ORDER BY v) INTO ids FROM unnest(p_module_ids) v; END IF;
 basket:=encode(extensions.digest(jsonb_build_object('program',p_program_id,'kind',p_order_kind,'tier',p_tier_type,'modules',ids,'account',p_gateway_account_id,'method','midtrans')::text,'sha256'),'hex');
 PERFORM public.lock_checkout_buyer_v1(u);
 SELECT z.* INTO i FROM public.checkout_intents z JOIN public.checkout_intent_keys k ON k.intent_id=z.id WHERE k.user_id=u AND k.idempotency_key=p_idempotency_key;
 IF FOUND AND i.active_basket_key IS DISTINCT FROM basket THEN RAISE EXCEPTION 'Request key scope mismatch'; END IF;
 IF i.id IS NULL THEN SELECT * INTO i FROM public.checkout_intents WHERE user_id=u AND program_id=p_program_id AND active_basket_key=basket AND status IN ('created','invoice_prepared'); END IF;
 IF i.id IS NOT NULL THEN
 PERFORM 1 FROM public.checkout_orders WHERE id=i.expected_order_id FOR UPDATE;
 PERFORM 1 FROM public.checkout_intents WHERE id=i.id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.checkout_intent_keys WHERE user_id=u AND idempotency_key=p_idempotency_key) THEN INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key) VALUES(i.id,u,p_idempotency_key); END IF;
 RETURN public.assert_midtrans_scope_v2(i.expected_order_id)||jsonb_build_object('is_idempotent_replay',true);
 END IF;
 q:=public.quote_midtrans_checkout_v2(p_program_id,p_order_kind,p_tier_type,p_module_ids);
 IF p_expected_quote_hash IS DISTINCT FROM q->>'quote_hash' THEN RAISE EXCEPTION 'Expected quote mismatch; no attempt created'; END IF;
 a:=public.midtrans_ready_v2(p_gateway_account_id);
 source:=(q#>>'{source,source_evidence_id}')::uuid;
 IF source IS NOT NULL AND EXISTS(SELECT 1 FROM public.checkout_credit_reservations_v2 r WHERE r.source_evidence_id=source AND (NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id) OR EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id))) THEN RAISE EXCEPTION 'Package source already reserved/consumed'; END IF;
 h:=encode(extensions.digest(jsonb_build_object('quote',q,'gateway_account_id',p_gateway_account_id,'merchant_code',a->>'merchant_code','environment','sandbox','channel','SNAP','config_identity',a->>'config_identity','activation_id',(a->>'activation_id')::uuid)::text,'sha256'),'hex');
 INSERT INTO public.checkout_intents(id,user_id,program_id,order_kind,tier_type,item_module_ids,idempotency_key,expected_order_id,gateway_account_id,merchant_code,environment,payment_method,channel_code,allowed_channels_snapshot,scope_hash,amount,active_basket_key)
 VALUES(ii,u,p_program_id,p_order_kind,p_tier_type,ids,p_idempotency_key,oi,p_gateway_account_id,a->>'merchant_code','sandbox','midtrans','SNAP',ARRAY['SNAP'],h,(q->>'amount')::bigint,basket);
 INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status,order_kind,scope_hash,intent_id) VALUES(oi,u,p_program_id::text,q->>'program_name',p_tier_type,q->>'tier_label',(q->>'amount')::bigint,'midtrans','pending',p_order_kind,h,ii);
 INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key) VALUES(ii,u,p_idempotency_key);
 INSERT INTO public.checkout_order_items(order_id,module_id,program_id,title,price_idr,sort_order) SELECT oi,(v->>'module_id')::uuid,p_program_id,v->>'title',(v->>'price_idr')::bigint,(v->>'sort_order')::integer FROM jsonb_array_elements(q->'items') v;
 INSERT INTO public.checkout_pricing_v2(order_id,activation_id,config_identity,quote,quote_hash,source_evidence_id,scope_hash) VALUES(oi,(a->>'activation_id')::uuid,a->>'config_identity',q,q->>'quote_hash',source,h);
 IF source IS NOT NULL THEN INSERT INTO public.checkout_credit_reservations_v2(source_evidence_id,order_id) VALUES(source,oi); END IF;
 RETURN public.assert_midtrans_scope_v2(oi)||jsonb_build_object('is_idempotent_replay',false);
END $$;
CREATE FUNCTION public.midtrans_invoice_binding_v2(p_invoice_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.payment_invoices%ROWTYPE; q jsonb;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id;
 q:=public.assert_midtrans_scope_v2(v.order_id);
 IF v.contract_version<>2 OR v.payment_method<>'midtrans' OR v.environment<>'sandbox' OR v.channel_code<>'SNAP' OR v.scope_hash<>q->>'scope_hash' OR v.user_id::text<>q->>'user_id' OR v.program_id::text<>q->>'program_id' OR v.amount<>(q->>'amount')::bigint OR v.gateway_account_id::text<>q->>'gateway_account_id' OR NOT EXISTS(SELECT 1 FROM public.checkout_intents i WHERE i.expected_order_id=v.order_id AND i.merchant_code=v.merchant_code AND i.tier_type=v.tier_type AND i.order_kind=v.order_kind) THEN RAISE EXCEPTION 'Contradictory invoice binding'; END IF;
 RETURN jsonb_build_object('contract_version',2,'provider','midtrans','environment','sandbox','checkout_mode','SNAP','invoice_id',v.id,'order_id',v.order_id,'user_id',v.user_id,'program_id',v.program_id,'gateway_account_id',v.gateway_account_id,'config_identity',q->>'config_identity','activation_id',q->>'activation_id','merchant_code',v.merchant_code,'merchant_order_id',v.merchant_order_id,'amount',v.amount,'currency',v.currency,'scope_hash',v.scope_hash,'expires_at',v.expires_at,'settlement_event_id',v.settlement_event_id,'outbox_event_id',v.outbox_event_id,'quote',q);
END $$;
CREATE FUNCTION public.prepare_midtrans_invoice_v2(p_order_id uuid,p_merchant_order_id text,p_gateway_account_id uuid,p_expires_at timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid; o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE; v public.payment_invoices%ROWTYPE; q jsonb; s uuid;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 SELECT user_id INTO u FROM public.checkout_orders WHERE id=p_order_id;
 PERFORM public.lock_checkout_buyer_v1(u);
 SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id FOR UPDATE;
 SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id FOR UPDATE;
 q:=public.assert_midtrans_scope_v2(o.id);
 IF p_gateway_account_id IS DISTINCT FROM i.gateway_account_id OR p_merchant_order_id IS NULL OR p_merchant_order_id!~'^[A-Za-z0-9_-]{1,50}$' THEN RAISE EXCEPTION 'Contradictory invoice request'; END IF;
 SELECT * INTO v FROM public.payment_invoices WHERE order_id=o.id FOR UPDATE;
 IF FOUND THEN
 IF p_merchant_order_id IS DISTINCT FROM v.merchant_order_id OR p_expires_at IS DISTINCT FROM v.expires_at THEN RAISE EXCEPTION 'Existing/UNKNOWN attempt must reconcile, never redispatch'; END IF;
 RETURN jsonb_build_object('contract_version',2,'created_now',false,'binding',public.midtrans_invoice_binding_v2(v.id));
 END IF;
 IF o.status<>'pending' OR i.status<>'created' OR p_expires_at IS NULL OR NOT isfinite(p_expires_at) OR p_expires_at<=clock_timestamp() OR p_expires_at>clock_timestamp()+interval '24 hours' THEN RAISE EXCEPTION 'Order not ready for new attempt'; END IF;
 IF public.midtrans_ready_v2(i.gateway_account_id)->>'config_identity' IS DISTINCT FROM q->>'config_identity' THEN RAISE EXCEPTION 'Account configuration changed; review original intent'; END IF;
 s:=(q#>>'{source,source_evidence_id}')::uuid;
 IF s IS NOT NULL THEN
 PERFORM public.midtrans_chain_v2(s,u,i.program_id);
 IF NOT EXISTS(SELECT 1 FROM public.checkout_credit_reservations_v2 r WHERE r.order_id=o.id AND r.source_evidence_id=s AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id) AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id)) THEN RAISE EXCEPTION 'Exact source reservation unavailable'; END IF;
 IF NOT EXISTS(SELECT 1 FROM (SELECT state,expires_at FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=s ORDER BY created_at DESC,id DESC LIMIT 1) l WHERE state='active' AND (expires_at IS NULL OR expires_at>clock_timestamp())) THEN RAISE EXCEPTION 'Current source rights unavailable'; END IF;
 END IF;
 INSERT INTO public.payment_invoices(contract_version,order_id,user_id,program_id,merchant_order_id,merchant_code,environment,amount,channel_code,scope_hash,order_kind,tier_type,payment_method,gateway_account_id,expires_at) VALUES(2,o.id,u,i.program_id,p_merchant_order_id,i.merchant_code,'sandbox',i.amount,'SNAP',i.scope_hash,i.order_kind,i.tier_type,'midtrans',i.gateway_account_id,p_expires_at) RETURNING * INTO v;
 UPDATE public.checkout_intents SET status='invoice_prepared',updated_at=clock_timestamp() WHERE id=i.id;
 RETURN jsonb_build_object('contract_version',2,'created_now',true,'binding',public.midtrans_invoice_binding_v2(v.id));
END $$;
-- Explicit ACL for every new function. No effective-role bypass via claims.
REVOKE ALL ON FUNCTION public.midtrans_buyer_v2(),public.midtrans_ready_v2(uuid),public.midtrans_chain_v2(uuid,uuid,uuid),public.assert_midtrans_scope_v2(uuid),public.quote_midtrans_checkout_v2(uuid,text,text,uuid[]),public.create_midtrans_checkout_intent_v2(uuid,text,text,uuid[],text,uuid,text),public.prepare_midtrans_invoice_v2(uuid,text,uuid,timestamptz),public.midtrans_invoice_binding_v2(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.quote_midtrans_checkout_v2(uuid,text,text,uuid[]),public.create_midtrans_checkout_intent_v2(uuid,text,text,uuid[],text,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_midtrans_invoice_v2(uuid,text,uuid,timestamptz),public.midtrans_invoice_binding_v2(uuid) TO service_role;
