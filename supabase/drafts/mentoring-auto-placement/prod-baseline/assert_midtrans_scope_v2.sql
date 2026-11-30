CREATE OR REPLACE FUNCTION public.assert_midtrans_scope_v2(p_order uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
END $function$;
