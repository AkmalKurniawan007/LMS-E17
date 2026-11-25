-- LOCAL DUMMY ONLY: buyer contract, still without charge, settlement or closure.
BEGIN;
DO $$ BEGIN
  IF current_database() !~ '^e17_midtrans_checkout_core_[a-f0-9]{16}$' OR
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-task1-local-dummy'
  THEN RAISE EXCEPTION 'fresh marked Core local target required'; END IF;
END $$;

ALTER TABLE public.checkout_midtrans_core_intent_v3 ADD COLUMN quote jsonb NOT NULL CHECK (jsonb_typeof(quote)='object');

-- Configuration changes and dispatch use the same account row lock. Approval is append-only.
CREATE FUNCTION public.lock_midtrans_core_approval_v3() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM public.checkout_gateway_accounts WHERE id=NEW.gateway_account_id FOR UPDATE;
  NEW.created_at:=clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER core_approval_lock_v3 BEFORE INSERT ON public.checkout_midtrans_core_approval_v3
FOR EACH ROW EXECUTE FUNCTION public.lock_midtrans_core_approval_v3();

CREATE FUNCTION public.midtrans_core_approval_v3(p_account uuid,p_method text)
RETURNS public.checkout_midtrans_core_approval_v3 LANGUAGE plpgsql SET search_path='' AS $$
DECLARE a public.checkout_midtrans_core_approval_v3%ROWTYPE;
BEGIN
  IF p_method IS NULL OR p_method NOT IN ('qris','bni_va','gopay') THEN RAISE EXCEPTION 'Unknown Core method'; END IF;
  PERFORM 1 FROM public.checkout_gateway_accounts g WHERE g.id=p_account AND g.provider='midtrans' AND
    g.environment='sandbox' AND g.is_active AND p_method=ANY(g.allowed_channels) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Core account unavailable'; END IF;
  SELECT * INTO a FROM public.checkout_midtrans_core_approval_v3 WHERE gateway_account_id=p_account AND channel_code=p_method ORDER BY created_at DESC,id DESC LIMIT 1;
  IF NOT FOUND OR NOT a.enabled OR a.approval_expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Core approval unavailable'; END IF;
  RETURN a;
END $$;

CREATE FUNCTION public.midtrans_core_quote_snapshot_v3(p_program_id uuid,p_kind text,p_tier text,p_modules uuid[],p_account uuid,p_method text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE q jsonb; a public.checkout_midtrans_core_approval_v3%ROWTYPE;
BEGIN
  q:=public.quote_midtrans_checkout_v2(p_program_id,p_kind,p_tier,p_modules);
  a:=public.midtrans_core_approval_v3(p_account,p_method);
  q:=(q-'quote_hash')||jsonb_build_object('contract_version',3,'checkout_mode','CORE','channel_code',a.channel_code,
    'gateway_account_id',a.gateway_account_id,'approval_id',a.id,'config_identity',a.config_identity);
  RETURN q||jsonb_build_object('quote_hash',encode(extensions.digest(q::text,'sha256'),'hex'));
END $$;

CREATE FUNCTION public.quote_midtrans_core_checkout_v3(p_program_id uuid,p_kind text,p_tier text,p_modules uuid[],p_account uuid,p_method text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  SELECT public.midtrans_core_quote_snapshot_v3(p_program_id,p_kind,p_tier,p_modules,p_account,p_method)
    - ARRAY['approval_id','config_identity','gateway_account_id','user_id','source'];
$$;

-- A buyer may have only one unfinished purchase per program when a Core order is involved.
-- Order inserts in legacy/manual and v2 paths also pass through this trigger (including direct service writes).
CREATE FUNCTION public.guard_midtrans_core_pending_order_v3() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE is_core boolean;
BEGIN
  IF NEW.status NOT IN ('pending','needs_review','rejected') OR NEW.status IS NULL THEN RETURN NEW; END IF;
  -- Do not block financial review of a late payment from an older order.
  IF TG_OP='UPDATE' AND (OLD.user_id,OLD.program_id,OLD.intent_id) IS NOT DISTINCT FROM (NEW.user_id,NEW.program_id,NEW.intent_id)
    AND (NEW.status<>'pending' OR OLD.status='pending') THEN RETURN NEW; END IF;
  IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Checkout requires read committed'; END IF;
  PERFORM public.lock_checkout_buyer_v1(NEW.user_id);
  SELECT EXISTS(SELECT 1 FROM public.checkout_midtrans_core_intent_v3 WHERE intent_id=NEW.intent_id) INTO is_core;
  IF EXISTS(SELECT 1 FROM public.checkout_orders o WHERE o.user_id=NEW.user_id AND o.program_id=NEW.program_id AND o.id<>NEW.id AND
    o.status IN ('pending','needs_review','rejected') AND (is_core OR EXISTS(SELECT 1 FROM public.checkout_midtrans_core_intent_v3 c WHERE c.intent_id=o.intent_id)))
  THEN RAISE EXCEPTION 'Another unfinished order must be resolved before checkout'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER core_pending_order_v3 BEFORE INSERT OR UPDATE OF user_id,program_id,intent_id,status ON public.checkout_orders
FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_core_pending_order_v3();

CREATE FUNCTION public.create_midtrans_core_intent_v3(p_program_id uuid,p_kind text,p_tier text,p_modules uuid[],p_account uuid,p_method text,p_request_key text,p_quote_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=public.midtrans_buyer_v2(); a public.checkout_midtrans_core_approval_v3%ROWTYPE; q jsonb; h text; source uuid;
  oi uuid:=extensions.uuid_generate_v4(); ii uuid:=extensions.uuid_generate_v4(); prior uuid; ids uuid[]; merchant text;
BEGIN
  IF p_request_key IS NULL OR p_request_key !~ '^[!-~]{16,128}$' OR p_quote_hash IS NULL OR p_quote_hash !~ '^[a-f0-9]{64}$' OR
    p_account IS NULL OR p_method IS NULL OR p_program_id IS NULL OR p_kind IS NULL OR p_tier IS NULL OR
    current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Invalid checkout request'; END IF;
  PERFORM public.lock_checkout_buyer_v1(u);
  SELECT i.expected_order_id,c.quote INTO prior,q FROM public.checkout_intent_keys k JOIN public.checkout_intents i ON i.id=k.intent_id
    LEFT JOIN public.checkout_midtrans_core_intent_v3 c ON c.intent_id=i.id WHERE k.user_id=u AND k.idempotency_key=p_request_key;
  IF FOUND THEN
    IF q IS NULL OR q->>'quote_hash' IS DISTINCT FROM p_quote_hash OR q->>'program_id' IS DISTINCT FROM p_program_id::text OR
      q->>'order_kind' IS DISTINCT FROM p_kind OR q->>'tier_type' IS DISTINCT FROM p_tier OR q->>'gateway_account_id' IS DISTINCT FROM p_account::text OR
      q->>'channel_code' IS DISTINCT FROM p_method OR q->'module_ids' IS DISTINCT FROM
        (SELECT COALESCE(jsonb_agg(m ORDER BY m),'[]') FROM unnest(p_modules) m)
    THEN RAISE EXCEPTION 'Request key scope mismatch'; END IF;
    RETURN jsonb_build_object('order_id',prior,'amount',(q->>'amount')::bigint,'channel_code',p_method,'is_idempotent_replay',true);
  END IF;
  q:=public.midtrans_core_quote_snapshot_v3(p_program_id,p_kind,p_tier,p_modules,p_account,p_method);
  IF q->>'quote_hash' IS DISTINCT FROM p_quote_hash THEN RAISE EXCEPTION 'Expected quote mismatch; no order created'; END IF;
  SELECT * INTO STRICT a FROM public.checkout_midtrans_core_approval_v3 WHERE id=(q->>'approval_id')::uuid;
  SELECT merchant_code INTO STRICT merchant FROM public.checkout_gateway_accounts WHERE id=p_account;
  source:=(q#>>'{source,source_evidence_id}')::uuid;
  IF source IS NOT NULL AND EXISTS(SELECT 1 FROM public.checkout_credit_reservations_v2 r WHERE r.source_evidence_id=source AND
      (NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id) OR EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id)))
  THEN RAISE EXCEPTION 'Package source already reserved/consumed'; END IF;
  SELECT COALESCE(array_agg(m::uuid ORDER BY m),'{}') INTO ids FROM jsonb_array_elements_text(q->'module_ids') m;
  h:=encode(extensions.digest(jsonb_build_object('quote',q,'merchant',merchant)::text,'sha256'),'hex');
  INSERT INTO public.checkout_intents(id,user_id,program_id,order_kind,tier_type,item_module_ids,idempotency_key,expected_order_id,gateway_account_id,merchant_code,
    environment,payment_method,channel_code,allowed_channels_snapshot,scope_hash,amount,active_basket_key)
  VALUES (ii,u,p_program_id,p_kind,p_tier,ids,p_request_key,oi,p_account,merchant,'sandbox','midtrans',p_method,ARRAY[p_method],h,(q->>'amount')::bigint,h);
  INSERT INTO public.checkout_midtrans_core_intent_v3(intent_id,approval_id,quote) VALUES(ii,a.id,q);
  INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status,order_kind,scope_hash,intent_id)
  VALUES (oi,u,p_program_id::text,q->>'program_name',p_tier,q->>'tier_label',(q->>'amount')::bigint,'midtrans','pending',p_kind,h,ii);
  INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key) VALUES(ii,u,p_request_key);
  INSERT INTO public.checkout_order_items(order_id,module_id,program_id,title,price_idr,sort_order)
  SELECT oi,(j->>'module_id')::uuid,p_program_id,j->>'title',(j->>'price_idr')::bigint,(j->>'sort_order')::integer FROM jsonb_array_elements(q->'items') j;
  IF source IS NOT NULL THEN INSERT INTO public.checkout_credit_reservations_v2(source_evidence_id,order_id) VALUES(source,oi); END IF;
  RETURN jsonb_build_object('order_id',oi,'amount',(q->>'amount')::bigint,'channel_code',p_method,'is_idempotent_replay',false);
END $$;

CREATE FUNCTION public.get_midtrans_core_checkout_v3(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=public.midtrans_buyer_v2(); result jsonb;
BEGIN
  SELECT jsonb_build_object('order_id',o.id,'program_id',i.program_id,'status',o.status,'amount',i.amount,'currency',i.currency,'channel_code',i.channel_code)
  INTO STRICT result FROM public.checkout_orders o JOIN public.checkout_intents i ON i.id=o.intent_id
  JOIN public.checkout_midtrans_core_intent_v3 c ON c.intent_id=i.id WHERE o.id=p_order_id AND o.user_id=u AND i.user_id=u;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.lock_midtrans_core_approval_v3(), public.midtrans_core_approval_v3(uuid,text), public.guard_midtrans_core_pending_order_v3(),
  public.midtrans_core_quote_snapshot_v3(uuid,text,text,uuid[],uuid,text), public.quote_midtrans_core_checkout_v3(uuid,text,text,uuid[],uuid,text),
  public.create_midtrans_core_intent_v3(uuid,text,text,uuid[],uuid,text,text,text),
  public.get_midtrans_core_checkout_v3(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.quote_midtrans_core_checkout_v3(uuid,text,text,uuid[],uuid,text),
  public.create_midtrans_core_intent_v3(uuid,text,text,uuid[],uuid,text,text,text), public.get_midtrans_core_checkout_v3(uuid) TO authenticated;
COMMIT;
