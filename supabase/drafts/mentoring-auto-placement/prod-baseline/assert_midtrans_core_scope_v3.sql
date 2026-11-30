CREATE OR REPLACE FUNCTION public.assert_midtrans_core_scope_v3(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE;
  a public.checkout_midtrans_core_approval_v3%ROWTYPE; q jsonb; items jsonb;
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id;
  SELECT c.quote INTO STRICT q FROM public.checkout_midtrans_core_intent_v3 c WHERE c.intent_id=i.id;
  SELECT approval.* INTO a FROM public.checkout_midtrans_core_intent_v3 c
  JOIN public.checkout_midtrans_core_approval_v3 approval ON approval.id=c.approval_id WHERE c.intent_id=i.id;
  IF NOT FOUND OR a.gateway_account_id IS DISTINCT FROM i.gateway_account_id OR a.channel_code IS DISTINCT FROM i.channel_code OR
     i.environment<>'sandbox' OR i.currency<>'IDR' OR
     i.user_id IS DISTINCT FROM o.user_id OR i.expected_order_id IS DISTINCT FROM o.id OR i.program_id::text IS DISTINCT FROM o.program_id OR
     i.payment_method<>'midtrans' OR o.payment_method IS DISTINCT FROM i.payment_method OR i.amount IS DISTINCT FROM o.amount OR
     i.order_kind IS DISTINCT FROM o.order_kind OR i.tier_type IS DISTINCT FROM o.tier_type OR i.scope_hash IS DISTINCT FROM o.scope_hash OR
     i.allowed_channels_snapshot IS DISTINCT FROM ARRAY[i.channel_code] THEN RAISE EXCEPTION 'Invalid Core scope'; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('module_id',module_id,'program_id',program_id,'title',title,'price_idr',price_idr,'sort_order',sort_order) ORDER BY module_id),'[]')
    INTO items FROM public.checkout_order_items WHERE order_id=o.id;
  IF q->>'quote_hash' IS DISTINCT FROM encode(extensions.digest((q-'quote_hash')::text,'sha256'),'hex') OR
    i.scope_hash IS DISTINCT FROM encode(extensions.digest(jsonb_build_object('quote',q,'merchant',i.merchant_code)::text,'sha256'),'hex') OR
    q->>'approval_id' IS DISTINCT FROM a.id::text OR q->>'user_id' IS DISTINCT FROM o.user_id::text OR
    q->>'program_id' IS DISTINCT FROM i.program_id::text OR q->>'channel_code' IS DISTINCT FROM i.channel_code OR
    q->>'order_kind' IS DISTINCT FROM i.order_kind OR q->>'tier_type' IS DISTINCT FROM i.tier_type OR
    q->>'gateway_account_id' IS DISTINCT FROM a.gateway_account_id::text OR q->>'config_identity' IS DISTINCT FROM a.config_identity OR
    (q->>'amount')::bigint IS DISTINCT FROM i.amount OR q->'module_ids' IS DISTINCT FROM to_jsonb(i.item_module_ids) OR q->'items' IS DISTINCT FROM items
  THEN RAISE EXCEPTION 'Invalid Core quote binding'; END IF;
  RETURN q;
END $function$;
