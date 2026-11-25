-- Prospective PostgreSQL17.6 source ONLY; no SQL engine acceptance or apply authorized.
-- Every entry point serializes on the immutable buyer's users row FIRST, then
-- order -> intent -> invoice. Absent request keys are covered by that same lock.
-- No provider dispatch, role conversion, arbitrary batch or legacy confirmation.
DO $$ BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Canonical source creator must be postgres';
  END IF;
END $$;

CREATE FUNCTION public.lock_checkout_buyer_v1(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Checkout buyer unavailable'; END IF;
END;
$$;

CREATE FUNCTION public.compute_canonical_checkout_scope_v1(
  p_buyer_id uuid, p_program_id uuid, p_order_kind text, p_tier_type text,
  p_gateway_account_id uuid, p_merchant_code text, p_environment text,
  p_channel_code text, p_allowed_channels text[], p_total_amount bigint,
  p_currency text, p_payment_method text, p_program_name text, p_tier_label text,
  p_items jsonb
) RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT pg_catalog.encode(extensions.digest(jsonb_build_object(
    'version', 1, 'buyer_id', p_buyer_id, 'program_id', p_program_id,
    'order_kind', p_order_kind, 'tier_type', p_tier_type,
    'program_name', p_program_name, 'tier_label', p_tier_label,
    'gateway_account_id', p_gateway_account_id, 'merchant_code', p_merchant_code,
    'environment', p_environment, 'channel_code', p_channel_code,
    'allowed_channels', (SELECT jsonb_agg(c ORDER BY c) FROM unnest(p_allowed_channels) c),
    'amount', p_total_amount, 'currency', p_currency,
    'payment_method', p_payment_method, 'items', p_items
  )::text, 'sha256'), 'hex');
$$;

-- Caller holds buyer serialization. Rebuild from actual immutable rows, never
-- from a caller-supplied hash or current mutable catalog prices/publication.
CREATE FUNCTION public.assert_canonical_checkout_scope_v1(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  items jsonb;
  ids uuid[];
  total numeric;
  n integer;
  h text;
BEGIN
  SELECT * INTO o FROM public.checkout_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.intent_id IS NULL THEN RAISE EXCEPTION 'Canonical order unavailable'; END IF;
  SELECT * INTO i FROM public.checkout_intents WHERE id = o.intent_id;
  IF NOT FOUND OR i.expected_order_id IS DISTINCT FROM o.id OR
    i.user_id IS DISTINCT FROM o.user_id OR i.program_id::text IS DISTINCT FROM o.program_id OR
    i.order_kind IS DISTINCT FROM o.order_kind OR i.tier_type IS DISTINCT FROM o.tier_type OR
    i.payment_method IS DISTINCT FROM o.payment_method OR i.amount IS DISTINCT FROM o.amount OR
    i.currency IS DISTINCT FROM 'IDR' OR i.gateway_account_id IS NULL OR
    i.channel_code IS NULL OR NOT COALESCE(i.channel_code = ANY(i.allowed_channels_snapshot), false)
  THEN RAISE EXCEPTION 'Contradictory persisted checkout scope'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.checkout_gateway_accounts a
    WHERE a.id = i.gateway_account_id AND a.provider = 'duitku'
      AND a.merchant_code = i.merchant_code AND a.environment = i.environment)
  THEN RAISE EXCEPTION 'Persisted account identity mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM public.checkout_order_items x
    LEFT JOIN public.course_modules m ON m.id = x.module_id
    WHERE x.order_id = o.id AND (x.program_id IS DISTINCT FROM i.program_id
      OR m.program_id IS DISTINCT FROM i.program_id))
  THEN RAISE EXCEPTION 'Cross-program item snapshot'; END IF;
  SELECT count(*), sum(x.price_idr), array_agg(x.module_id ORDER BY x.module_id),
    COALESCE(jsonb_agg(jsonb_build_object('module_id',x.module_id,'program_id',x.program_id,
      'title',x.title,'price_idr',x.price_idr,'sort_order',x.sort_order) ORDER BY x.module_id),'[]'::jsonb)
    INTO n,total,ids,items FROM public.checkout_order_items x WHERE x.order_id = o.id;
  IF i.order_kind = 'modular' THEN
    IF n < 1 OR n > 50 OR ids IS DISTINCT FROM i.item_module_ids OR total IS DISTINCT FROM i.amount::numeric
    THEN RAISE EXCEPTION 'Invalid immutable modular basket'; END IF;
  ELSIF i.order_kind = 'bundle' THEN
    IF n <> 0 OR i.item_module_ids IS DISTINCT FROM '{}'::uuid[]
    THEN RAISE EXCEPTION 'Invalid immutable bundle basket'; END IF;
  ELSE RAISE EXCEPTION 'Invalid order kind'; END IF;
  h := public.compute_canonical_checkout_scope_v1(i.user_id,i.program_id,i.order_kind,i.tier_type,
    i.gateway_account_id,i.merchant_code,i.environment,i.channel_code,i.allowed_channels_snapshot,
    i.amount,i.currency,i.payment_method,o.program_name,o.tier_label,items);
  IF h IS DISTINCT FROM i.scope_hash OR h IS DISTINCT FROM o.scope_hash
  THEN RAISE EXCEPTION 'Persisted scope hash mismatch'; END IF;
  RETURN jsonb_build_object('scope_hash',h,'items',items);
END;
$$;

-- Exact immutable provider-request envelope. Result RPC compares JSONB equality
-- (missing/extra/null/wrong fields reject), not an arbitrary caller ID alone.
CREATE FUNCTION public.duitku_invoice_binding_v1(p_invoice_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('contract_version',v.contract_version,'id',v.id,
    'order_id',v.order_id,'user_id',v.user_id,'program_id',v.program_id,
    'merchant_order_id',v.merchant_order_id,'merchant_code',v.merchant_code,
    'environment',v.environment,'currency',v.currency,'amount',v.amount,
    'channel_code',v.channel_code,'scope_hash',v.scope_hash,
    'order_kind',v.order_kind,'tier_type',v.tier_type,'gateway_account_id',v.gateway_account_id,
    'expires_at',to_char(v.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'settlement_event_id',v.settlement_event_id,'outbox_event_id',v.outbox_event_id)
  FROM public.payment_invoices v WHERE v.id = p_invoice_id;
$$;

CREATE FUNCTION public.create_checkout_intent_v1(
  p_program_id uuid, p_order_kind text, p_tier_type text, p_module_ids uuid[] DEFAULT NULL,
  p_payment_method text DEFAULT 'duitku', p_channel_code text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL, p_gateway_account_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_buyer_id uuid;
  ids uuid[] := '{}';
  channel text;
  request_key text;
  basket text;
  v_new_intent_id uuid;
  v_new_order_id uuid;
  i public.checkout_intents%ROWTYPE;
  o public.checkout_orders%ROWTYPE;
  a public.checkout_gateway_accounts%ROWTYPE;
  p public.marketing_programs%ROWTYPE;
  t public.marketing_program_tiers%ROWTYPE;
  items jsonb := '[]';
  v_total_amount numeric;
  n integer;
  label text;
  h text;
  replay boolean := false;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL OR p_program_id IS NULL OR p_gateway_account_id IS NULL
  THEN RAISE EXCEPTION 'Authenticated buyer, program and explicit account required'; END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) NOT BETWEEN 16 AND 128
    OR length(p_idempotency_key) > 128 THEN RAISE EXCEPTION 'Invalid request key'; END IF;
  request_key := btrim(p_idempotency_key);
  IF p_order_kind IS NULL OR p_tier_type IS NULL OR NOT (
    (p_order_kind = 'modular' AND p_tier_type = 'junior') OR
    (p_order_kind = 'bundle' AND p_tier_type IN ('expert','complete')))
  THEN RAISE EXCEPTION 'Invalid kind/tier'; END IF;
  IF p_payment_method IS DISTINCT FROM 'duitku'
  THEN RAISE EXCEPTION 'Manual transfer checkout is unsupported pending trusted manual authorization'; END IF;
  IF p_channel_code IS NULL OR p_channel_code !~ '^[A-Z0-9]{2,8}$'
  THEN RAISE EXCEPTION 'Explicit canonical channel required'; END IF;
  channel := p_channel_code;
  IF p_order_kind = 'modular' THEN
    IF p_module_ids IS NULL OR cardinality(p_module_ids) NOT BETWEEN 1 AND 50
      OR array_ndims(p_module_ids) IS DISTINCT FROM 1 OR array_position(p_module_ids,NULL) IS NOT NULL
    THEN RAISE EXCEPTION 'Invalid module selection'; END IF;
    IF cardinality(p_module_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_module_ids) x)
    THEN RAISE EXCEPTION 'Duplicate module selection is rejected'; END IF;
    SELECT array_agg(x ORDER BY x) INTO ids FROM unnest(p_module_ids) x;
  ELSIF p_module_ids IS NOT NULL AND cardinality(p_module_ids) <> 0
  THEN RAISE EXCEPTION 'Bundle cannot select modules'; END IF;
  basket := encode(extensions.digest(jsonb_build_object('buyer',v_buyer_id,'program',p_program_id,
    'kind',p_order_kind,'tier',p_tier_type,'modules',ids,'account',p_gateway_account_id,
    'channel',channel,'method',p_payment_method)::text,'sha256'),'hex');
  PERFORM public.lock_checkout_buyer_v1(v_buyer_id);
  SELECT k.intent_id INTO v_new_intent_id FROM public.checkout_intent_keys k
    WHERE k.user_id = v_buyer_id AND k.idempotency_key = request_key;
  IF FOUND THEN
    SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = v_new_intent_id;
    IF i.active_basket_key IS DISTINCT FROM basket
    THEN RAISE EXCEPTION 'Idempotency key reuse with different parameters is forbidden'; END IF;
    replay := true;
  ELSE
    SELECT * INTO i FROM public.checkout_intents
      WHERE user_id = v_buyer_id AND program_id = p_program_id AND active_basket_key = basket
        AND status IN ('created','invoice_prepared');
    IF FOUND THEN
      v_new_intent_id := i.id;
      INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key)
        VALUES(i.id,v_buyer_id,request_key);
      replay := true;
    END IF;
  END IF;
  IF replay THEN
    SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = i.expected_order_id FOR UPDATE;
    PERFORM 1 FROM public.checkout_intents WHERE id = i.id FOR UPDATE;
    PERFORM public.assert_canonical_checkout_scope_v1(o.id);
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.module_id),'[]'::jsonb)
      INTO items FROM public.checkout_order_items x WHERE x.order_id = o.id;
    RETURN jsonb_build_object('is_idempotent_replay',true,'intent_id',i.id,'order_id',o.id,
      'user_id',i.user_id,'program_id',i.program_id,'order_kind',i.order_kind,'tier_type',i.tier_type,
      'amount',i.amount,'currency',i.currency,'status',o.status,'scope_hash',i.scope_hash,'items',items);
  END IF;
  SELECT * INTO a FROM public.checkout_gateway_accounts
    WHERE id = p_gateway_account_id AND provider = 'duitku' AND is_active;
  IF NOT FOUND OR NOT COALESCE(channel = ANY(a.allowed_channels),false) OR
    EXISTS(SELECT 1 FROM unnest(a.allowed_channels) c WHERE c IS NULL OR c !~ '^[A-Z0-9]{2,8}$') OR
    a.merchant_code IS DISTINCT FROM btrim(a.merchant_code)
  THEN RAISE EXCEPTION 'Account/channel not ready'; END IF;
  SELECT * INTO p FROM public.marketing_programs WHERE id = p_program_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program unavailable'; END IF;
  IF p_order_kind = 'modular' THEN
    SELECT count(*),sum(m.price_idr),COALESCE(jsonb_agg(jsonb_build_object(
      'module_id',m.id,'program_id',m.program_id,'title',m.title,'price_idr',m.price_idr,
      'sort_order',m.sort_order) ORDER BY m.id),'[]'::jsonb) INTO n,v_total_amount,items
      FROM public.course_modules m WHERE m.id = ANY(ids) AND m.program_id = p_program_id AND m.is_published;
    IF n <> cardinality(ids) THEN RAISE EXCEPTION 'Invalid/unpublished module selection'; END IF;
    label := 'Paket Belajar Mandiri';
  ELSE
    SELECT * INTO t FROM public.marketing_program_tiers
      WHERE program_id = p_program_id AND tier_type = p_tier_type AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Tier unavailable'; END IF;
    v_total_amount := t.price; label := t.label;
  END IF;
  IF v_total_amount IS NULL OR v_total_amount <= 0 OR v_total_amount > 9007199254740991
  THEN RAISE EXCEPTION 'Positive safe integer total required'; END IF;
  h := public.compute_canonical_checkout_scope_v1(v_buyer_id,p_program_id,p_order_kind,p_tier_type,
    a.id,a.merchant_code,a.environment,channel,a.allowed_channels,v_total_amount::bigint,'IDR',p_payment_method,p.name,label,items);
  v_new_intent_id := extensions.uuid_generate_v4(); v_new_order_id := extensions.uuid_generate_v4();
  INSERT INTO public.checkout_intents(id,user_id,program_id,order_kind,tier_type,item_module_ids,
    idempotency_key,expected_order_id,gateway_account_id,merchant_code,environment,payment_method,
    channel_code,allowed_channels_snapshot,scope_hash,amount,currency,status,active_basket_key)
  VALUES(v_new_intent_id,v_buyer_id,p_program_id,p_order_kind,p_tier_type,ids,request_key,v_new_order_id,
    a.id,a.merchant_code,a.environment,p_payment_method,channel,a.allowed_channels,h,v_total_amount,'IDR','created',basket);
  INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key) VALUES(v_new_intent_id,v_buyer_id,request_key);
  INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,
    payment_method,status,order_kind,scope_hash,intent_id)
  VALUES(v_new_order_id,v_buyer_id,p_program_id::text,p.name,p_tier_type,label,v_total_amount,p_payment_method,'pending',p_order_kind,h,v_new_intent_id);
  INSERT INTO public.checkout_order_items(order_id,module_id,program_id,title,price_idr,sort_order)
  SELECT v_new_order_id,(x->>'module_id')::uuid,p_program_id,x->>'title',(x->>'price_idr')::bigint,
    (x->>'sort_order')::integer FROM jsonb_array_elements(items) x;
  PERFORM public.assert_canonical_checkout_scope_v1(v_new_order_id);
  RETURN jsonb_build_object('is_idempotent_replay',false,'intent_id',v_new_intent_id,'order_id',v_new_order_id,
    'user_id',v_buyer_id,'program_id',p_program_id,'order_kind',p_order_kind,'tier_type',p_tier_type,
    'amount',v_total_amount,'currency','IDR','status','pending','scope_hash',h,'items',items);
END;
$$;

CREATE FUNCTION public.prepare_duitku_invoice_v1(
  p_order_id uuid, p_merchant_order_id text, p_channel_code text,
  p_gateway_account_id uuid, p_expires_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  buyer uuid;
  o public.checkout_orders%ROWTYPE;
  v_intent public.checkout_intents%ROWTYPE;
  v public.payment_invoices%ROWTYPE;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  SELECT user_id INTO buyer FROM public.checkout_orders WHERE id = p_order_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;
  SELECT * INTO STRICT v_intent FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  PERFORM public.assert_canonical_checkout_scope_v1(o.id);
  IF p_gateway_account_id IS DISTINCT FROM v_intent.gateway_account_id OR
    p_channel_code IS DISTINCT FROM v_intent.channel_code OR p_merchant_order_id IS NULL OR
    p_merchant_order_id IS DISTINCT FROM btrim(p_merchant_order_id) OR length(p_merchant_order_id) NOT BETWEEN 1 AND 50
  THEN RAISE EXCEPTION 'Contradictory invoice request binding'; END IF;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id = o.id FOR UPDATE;
  IF FOUND THEN
    IF p_merchant_order_id IS DISTINCT FROM v.merchant_order_id OR p_expires_at IS DISTINCT FROM v.expires_at
    THEN RAISE EXCEPTION 'Existing/UNKNOWN attempt must reconcile, never mint another charge'; END IF;
    RETURN to_jsonb(v) || jsonb_build_object('created_now', false,'binding',public.duitku_invoice_binding_v1(v.id));
  END IF;
  IF o.status IS DISTINCT FROM 'pending' OR v_intent.status IS DISTINCT FROM 'created' OR
    v_intent.payment_method IS DISTINCT FROM 'duitku' OR p_expires_at IS NULL OR
    p_expires_at <= clock_timestamp() OR p_expires_at > clock_timestamp() + interval '24 hours' OR
    NOT EXISTS(SELECT 1 FROM public.checkout_gateway_accounts a WHERE a.id = v_intent.gateway_account_id
      AND a.is_active AND COALESCE(p_channel_code = ANY(a.allowed_channels),false))
  THEN RAISE EXCEPTION 'Order/account not ready for a new provider attempt'; END IF;
  INSERT INTO public.payment_invoices(order_id,user_id,program_id,merchant_order_id,merchant_code,environment,
    amount,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,expires_at,status)
  VALUES(o.id,o.user_id,v_intent.program_id,p_merchant_order_id,v_intent.merchant_code,v_intent.environment,
    v_intent.amount,v_intent.channel_code,v_intent.scope_hash,v_intent.order_kind,v_intent.tier_type,
    v_intent.gateway_account_id,p_expires_at,'prepared') RETURNING * INTO v;
  UPDATE public.checkout_intents SET status = 'invoice_prepared',updated_at = clock_timestamp() WHERE id = v_intent.id;
  RETURN to_jsonb(v) || jsonb_build_object('created_now', true,'binding',public.duitku_invoice_binding_v1(v.id));
END;
$$;

CREATE FUNCTION public.record_duitku_invoice_result_v1(
  p_invoice_id uuid, p_binding jsonb, p_provider_reference text, p_status text,
  p_instructions jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v public.payment_invoices%ROWTYPE;
  buyer uuid;
  oid uuid;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('pending','unknown','failed','needs_review')
  THEN RAISE EXCEPTION 'Invoice creation cannot mark paid or accept an unknown state'; END IF;
  IF p_instructions IS NULL OR jsonb_typeof(p_instructions) IS DISTINCT FROM 'object' OR
    (p_instructions - ARRAY['payment_url','va_number','qr_string']) <> '{}'::jsonb OR
    EXISTS(SELECT 1 FROM jsonb_each(p_instructions) x WHERE jsonb_typeof(x.value) IS DISTINCT FROM 'string'
      OR length(x.value #>> '{}') > 8192)
  THEN RAISE EXCEPTION 'Invalid bounded instruction envelope'; END IF;
  IF p_provider_reference IS NOT NULL AND (p_provider_reference IS DISTINCT FROM btrim(p_provider_reference)
    OR length(p_provider_reference) NOT BETWEEN 1 AND 256)
  THEN RAISE EXCEPTION 'Invalid provider reference'; END IF;
  IF p_status = 'pending' AND p_provider_reference IS NULL
  THEN RAISE EXCEPTION 'Acknowledged provider creation requires verified reference'; END IF;
  SELECT user_id,order_id INTO buyer,oid FROM public.payment_invoices WHERE id = p_invoice_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  PERFORM 1 FROM public.checkout_orders WHERE id = oid FOR UPDATE;
  PERFORM 1 FROM public.checkout_intents WHERE expected_order_id = oid FOR UPDATE;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF p_binding IS DISTINCT FROM public.duitku_invoice_binding_v1(p_invoice_id)
  THEN RAISE EXCEPTION 'Provider result does not bind actual persisted attempt'; END IF;
  PERFORM public.assert_canonical_checkout_scope_v1(oid);
  IF v.provider_reference IS NOT NULL AND p_provider_reference IS NOT NULL AND
    v.provider_reference IS DISTINCT FROM p_provider_reference
  THEN RAISE EXCEPTION 'Contradictory provider reference'; END IF;
  IF v.payment_recorded OR v.status IN ('paid','cancelled','expired','needs_review','failed') THEN
    RETURN to_jsonb(v) || jsonb_build_object('ignored_terminal_result',true,'binding',p_binding);
  END IF;
  UPDATE public.payment_invoices SET provider_reference = COALESCE(provider_reference,p_provider_reference),
    payment_url = COALESCE(p_instructions->>'payment_url',payment_url),
    va_number = COALESCE(p_instructions->>'va_number',va_number),qr_string = COALESCE(p_instructions->>'qr_string',qr_string),
    status = p_status,updated_at = clock_timestamp() WHERE id = p_invoice_id RETURNING * INTO v;
  RETURN to_jsonb(v) || jsonb_build_object('ignored_terminal_result',false,'binding',p_binding);
END;
$$;

CREATE FUNCTION public.settle_duitku_invoice_v1(
  p_invoice_id uuid, p_order_id uuid, p_merchant_order_id text, p_reference text,
  p_amount bigint, p_currency text, p_merchant_code text, p_environment text,
  p_scope_hash text, p_status_code text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  buyer uuid;
  oid uuid;
  v_invoice public.payment_invoices%ROWTYPE;
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  e public.checkout_settlement_events%ROWTYPE;
  b public.notification_outbox%ROWTYPE;
  x record;
  v_replayed boolean;
  outcome text;
  reason text;
  recorded_at timestamptz;
  expected_payload jsonb;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_status_code IS DISTINCT FROM '00' OR p_amount IS NULL OR p_amount <= 0 OR p_amount > 9007199254740991 OR
    p_invoice_id IS NULL OR p_order_id IS NULL OR p_reference IS NULL OR
    p_reference IS DISTINCT FROM btrim(p_reference) OR length(p_reference) NOT BETWEEN 1 AND 256
  THEN RAISE EXCEPTION 'Strict authoritative success binding required'; END IF;
  SELECT user_id,order_id INTO buyer,oid FROM public.payment_invoices WHERE id = p_invoice_id;
  IF oid IS DISTINCT FROM p_order_id THEN RAISE EXCEPTION 'Invoice/order mismatch'; END IF;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = oid FOR UPDATE;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  SELECT * INTO STRICT v_invoice FROM public.payment_invoices WHERE id = p_invoice_id FOR UPDATE;
  PERFORM public.assert_canonical_checkout_scope_v1(oid);
  IF v_invoice.contract_version IS DISTINCT FROM 1 OR
    v_invoice.user_id IS DISTINCT FROM i.user_id OR v_invoice.program_id IS DISTINCT FROM i.program_id OR
    v_invoice.order_kind IS DISTINCT FROM i.order_kind OR v_invoice.tier_type IS DISTINCT FROM i.tier_type OR
    v_invoice.gateway_account_id IS DISTINCT FROM i.gateway_account_id OR v_invoice.channel_code IS DISTINCT FROM i.channel_code OR
    v_invoice.currency IS DISTINCT FROM i.currency OR v_invoice.amount IS DISTINCT FROM i.amount OR
    v_invoice.merchant_code IS DISTINCT FROM i.merchant_code OR v_invoice.environment IS DISTINCT FROM i.environment OR
    v_invoice.scope_hash IS DISTINCT FROM i.scope_hash OR v_invoice.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR
    v_invoice.amount IS DISTINCT FROM p_amount OR v_invoice.currency IS DISTINCT FROM p_currency OR
    v_invoice.merchant_code IS DISTINCT FROM p_merchant_code OR v_invoice.environment IS DISTINCT FROM p_environment OR
    v_invoice.scope_hash IS DISTINCT FROM p_scope_hash OR
    (v_invoice.provider_reference IS NOT NULL AND v_invoice.provider_reference IS DISTINCT FROM p_reference)
  THEN RAISE EXCEPTION 'Provider payment contradicts persisted invoice scope'; END IF;
  v_replayed := v_invoice.payment_recorded;
  IF v_replayed THEN
    outcome := v_invoice.fulfillment_status; reason := v_invoice.review_reason;
    recorded_at := v_invoice.payment_recorded_at;
    IF outcome NOT IN ('fulfilled','needs_review') OR recorded_at IS NULL
    THEN RAISE EXCEPTION 'Contradictory durable payment provenance'; END IF;
  ELSE
    recorded_at := clock_timestamp();
    outcome := 'fulfilled'; reason := NULL;
    IF i.order_kind = 'bundle' THEN outcome := 'needs_review'; reason := 'explicit_bundle_benefit_authorization_required'; END IF;
    IF v_invoice.status IN ('cancelled','expired','needs_review','failed') OR
      o.status IN ('cancelled','expired','rejected','needs_review') OR i.status IN ('cancelled','expired') OR
      v_invoice.expires_at IS NULL OR v_invoice.expires_at <= recorded_at
    THEN outcome := 'needs_review'; reason := 'late_cancelled_or_review_payment'; END IF;
    UPDATE public.payment_invoices SET provider_reference = COALESCE(provider_reference,p_reference),
      status = 'paid',payment_recorded = true,payment_recorded_at = recorded_at,
      fulfillment_status = outcome,review_reason = reason,updated_at = recorded_at
      WHERE id = p_invoice_id RETURNING * INTO v_invoice;
  END IF;
  IF outcome = 'fulfilled' THEN
    IF i.order_kind IS DISTINCT FROM 'modular' THEN RAISE EXCEPTION 'Invalid fulfilled benefit scope'; END IF;
    FOR x IN SELECT module_id FROM public.checkout_order_items WHERE order_id = oid ORDER BY module_id LOOP
      IF EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id = oid AND g.module_id = x.module_id
        AND (g.user_id IS DISTINCT FROM i.user_id OR g.program_id IS DISTINCT FROM i.program_id OR g.granted_at IS DISTINCT FROM recorded_at))
      THEN RAISE EXCEPTION 'Contradictory grant provenance'; END IF;
      INSERT INTO public.module_access_grants(user_id,program_id,module_id,checkout_order_id,is_active,granted_at,expires_at)
        VALUES(i.user_id,i.program_id,x.module_id,oid,true,recorded_at,NULL)
        ON CONFLICT (checkout_order_id, module_id) DO UPDATE SET is_active = true, expires_at = NULL;
    END LOOP;
    IF EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id = oid AND
      (g.user_id IS DISTINCT FROM i.user_id OR g.program_id IS DISTINCT FROM i.program_id OR NOT g.is_active OR g.expires_at IS NOT NULL OR
      NOT EXISTS(SELECT 1 FROM public.checkout_order_items t WHERE t.order_id = oid AND t.module_id = g.module_id))) OR
      (SELECT count(*) FROM public.module_access_grants WHERE checkout_order_id = oid) IS DISTINCT FROM
      (SELECT count(*) FROM public.checkout_order_items WHERE order_id = oid)
    THEN RAISE EXCEPTION 'Exact grants incomplete'; END IF;
  ELSE
    IF EXISTS(SELECT 1 FROM public.module_access_grants WHERE checkout_order_id = oid)
    THEN RAISE EXCEPTION 'Review payment has contradictory grants'; END IF;
  END IF;
  -- Stable identities originate in the immutable invoice, so missing local event
  -- and outbox can be rebuilt without inventing another payment or send identity.
  INSERT INTO public.checkout_settlement_events(id,invoice_id,order_id,user_id,program_id,merchant_order_id,reference,
    amount,currency,merchant_code,environment,scope_hash,order_kind,tier_type,fulfillment_status,grants_complete,settled_at)
  VALUES(v_invoice.settlement_event_id,p_invoice_id,oid,i.user_id,i.program_id,p_merchant_order_id,p_reference,
    p_amount,p_currency,p_merchant_code,p_environment,p_scope_hash,i.order_kind,i.tier_type,outcome,outcome='fulfilled',recorded_at)
  ON CONFLICT (invoice_id) DO NOTHING;
  SELECT * INTO STRICT e FROM public.checkout_settlement_events WHERE invoice_id = p_invoice_id;
  IF e.id IS DISTINCT FROM v_invoice.settlement_event_id OR e.order_id IS DISTINCT FROM oid OR e.user_id IS DISTINCT FROM i.user_id OR
    e.program_id IS DISTINCT FROM i.program_id OR e.reference IS DISTINCT FROM p_reference OR e.amount IS DISTINCT FROM p_amount OR
    e.currency IS DISTINCT FROM p_currency OR e.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR e.scope_hash IS DISTINCT FROM p_scope_hash OR
    e.merchant_code IS DISTINCT FROM p_merchant_code OR e.environment IS DISTINCT FROM p_environment OR
    e.order_kind IS DISTINCT FROM i.order_kind OR e.tier_type IS DISTINCT FROM i.tier_type OR
    e.fulfillment_status IS DISTINCT FROM outcome OR e.grants_complete IS DISTINCT FROM (outcome='fulfilled') OR e.settled_at IS DISTINCT FROM recorded_at
  THEN RAISE EXCEPTION 'Contradictory settlement event'; END IF;
  expected_payload := jsonb_build_object('invoice_id',p_invoice_id,'order_id',oid,'fulfillment_status',outcome);
  INSERT INTO public.notification_outbox(id,event_type,event_key,user_id,order_id,invoice_id,channel,recipient,template_key,payload)
  VALUES(v_invoice.outbox_event_id,'payment_settled','settlement:'||p_invoice_id::text,i.user_id,oid,p_invoice_id,
    'in_app',i.user_id::text,'payment_settled_v1',expected_payload)
  ON CONFLICT (event_key) DO NOTHING;
  SELECT * INTO STRICT b FROM public.notification_outbox WHERE event_key = 'settlement:'||p_invoice_id::text;
  IF b.id IS DISTINCT FROM v_invoice.outbox_event_id OR b.user_id IS DISTINCT FROM i.user_id OR b.order_id IS DISTINCT FROM oid OR
    b.invoice_id IS DISTINCT FROM p_invoice_id OR b.event_type IS DISTINCT FROM 'payment_settled' OR b.channel IS DISTINCT FROM 'in_app' OR
    b.recipient IS DISTINCT FROM i.user_id::text OR b.template_key IS DISTINCT FROM 'payment_settled_v1' OR b.payload IS DISTINCT FROM expected_payload
  THEN RAISE EXCEPTION 'Contradictory outbox provenance'; END IF;
  UPDATE public.checkout_orders SET status = CASE WHEN outcome='fulfilled' THEN 'paid' ELSE 'needs_review' END,
    access_granted = outcome='fulfilled',access_granted_at = CASE WHEN outcome='fulfilled' THEN recorded_at ELSE NULL END,
    updated_at = clock_timestamp() WHERE id = oid;
  IF i.status IN ('created','invoice_prepared') THEN
    UPDATE public.checkout_intents SET status = 'completed',updated_at = clock_timestamp() WHERE id = i.id;
  END IF;
  RETURN jsonb_build_object('contract_version',1,'invoice_id',p_invoice_id,'order_id',oid,'user_id',i.user_id,'program_id',i.program_id,
    'merchant_order_id',p_merchant_order_id,'reference',p_reference,'amount',p_amount,'currency',p_currency,
    'merchant_code',p_merchant_code,'environment',p_environment,'scope_hash',p_scope_hash,'order_kind',i.order_kind,'tier_type',i.tier_type,
    'payment_recorded',true,'fulfillment_status',outcome,'grants_complete',outcome='fulfilled','replayed',v_replayed,
    'settlement_event_id',v_invoice.settlement_event_id,'outbox_event_id',v_invoice.outbox_event_id);
END;
$$;

ALTER FUNCTION public.lock_checkout_buyer_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.lock_checkout_buyer_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.compute_canonical_checkout_scope_v1(uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.compute_canonical_checkout_scope_v1(uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.assert_canonical_checkout_scope_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assert_canonical_checkout_scope_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.duitku_invoice_binding_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.duitku_invoice_binding_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) TO authenticated,service_role;
ALTER FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamptz) TO service_role;
ALTER FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) TO service_role;
ALTER FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) TO service_role;
