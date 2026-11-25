-- LOCAL DUMMY ONLY. This partial contract cannot be applied to a serving database.
BEGIN;
DO $$ BEGIN
  IF current_database() !~ '^e17_midtrans_checkout_core_[a-f0-9]{16}$' OR
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-task1-local-dummy'
  THEN RAISE EXCEPTION 'fresh marked Core local target required'; END IF;
END $$;

ALTER TABLE public.checkout_gateway_accounts DROP CONSTRAINT midtrans_account_sandbox_v2;
ALTER TABLE public.checkout_gateway_accounts ADD CONSTRAINT midtrans_account_sandbox_v3 CHECK (
  provider <> 'midtrans' OR (environment='sandbox' AND (allowed_channels=ARRAY['SNAP']::text[] OR allowed_channels <@ ARRAY['qris','bni_va','gopay']::text[]))
);
ALTER TABLE public.payment_invoices DROP CONSTRAINT payment_invoices_contract_version_check, DROP CONSTRAINT midtrans_invoice_identity_v2;
ALTER TABLE public.payment_invoices ADD CONSTRAINT midtrans_invoice_identity_v3 CHECK (
  (contract_version=1 AND payment_method<>'midtrans') OR
  (payment_method='midtrans' AND environment='sandbox' AND ((contract_version=2 AND channel_code='SNAP') OR
    (contract_version=3 AND channel_code IN ('qris','bni_va','gopay'))))
);

CREATE TABLE public.checkout_midtrans_core_approval_v3 (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id),
  channel_code text NOT NULL CHECK(channel_code IN ('qris','bni_va','gopay')),
  config_identity text NOT NULL CHECK(config_identity ~ '^midtrans-sandbox-core-v3:[a-f0-9]{64}$'),
  enabled boolean NOT NULL DEFAULT false,
  evidence text NOT NULL CHECK(length(btrim(evidence)) > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approval_expires_at timestamptz NOT NULL CHECK(isfinite(approval_expires_at) AND approval_expires_at > created_at)
);
CREATE TABLE public.checkout_midtrans_core_intent_v3 (
  intent_id uuid PRIMARY KEY REFERENCES public.checkout_intents(id),
  approval_id uuid NOT NULL REFERENCES public.checkout_midtrans_core_approval_v3(id)
);
-- Preparation is an audit event, not money received. Amount and buyer are on the immutable invoice scope.
CREATE TABLE public.checkout_midtrans_core_events_v3 (
  invoice_id uuid NOT NULL REFERENCES public.payment_invoices(id),
  event_type text NOT NULL CHECK (event_type='invoice_prepared'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (invoice_id,event_type)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['checkout_midtrans_core_approval_v3','checkout_midtrans_core_intent_v3','checkout_midtrans_core_events_v3'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',t);
    EXECUTE format('CREATE TRIGGER immutable_core_v3 BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2()',t);
  END LOOP;
END $$;

CREATE FUNCTION public.assert_midtrans_core_scope_v3(p_order_id uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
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
END $$;
REVOKE ALL ON FUNCTION public.assert_midtrans_core_scope_v3(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.prepare_midtrans_core_invoice_v3(p_order_id uuid,p_merchant_order_id text,p_expires_at timestamptz,p_config_identity text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  buyer uuid; o public.checkout_orders%ROWTYPE; i public.checkout_intents%ROWTYPE;
  a public.checkout_midtrans_core_approval_v3%ROWTYPE; v public.payment_invoices%ROWTYPE;
  created_now boolean:=false; checked_at timestamptz; q jsonb; source uuid;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  SELECT user_id INTO STRICT buyer FROM public.checkout_orders WHERE id=p_order_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=p_order_id FOR UPDATE;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id=o.intent_id FOR UPDATE;
  q:=public.assert_midtrans_core_scope_v3(o.id);
  SELECT * INTO STRICT a FROM public.checkout_midtrans_core_approval_v3 WHERE id=(q->>'approval_id')::uuid;
  IF a.config_identity IS DISTINCT FROM p_config_identity OR p_merchant_order_id IS NULL OR p_merchant_order_id !~ '^[A-Za-z0-9_-]{1,50}$' OR
     p_expires_at IS NULL OR NOT isfinite(p_expires_at) THEN RAISE EXCEPTION 'Invalid Core scope'; END IF;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id=o.id FOR UPDATE;
  IF FOUND THEN
    IF v.contract_version<>3 OR v.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR v.expires_at IS DISTINCT FROM p_expires_at OR
       (v.channel_code,v.scope_hash,v.user_id,v.program_id,v.amount,v.order_kind,v.tier_type,v.merchant_code,v.gateway_account_id,v.environment,v.currency,v.payment_method)
       IS DISTINCT FROM (i.channel_code,i.scope_hash,i.user_id,i.program_id,i.amount,i.order_kind,i.tier_type,i.merchant_code,i.gateway_account_id,i.environment,i.currency,i.payment_method)
    THEN RAISE EXCEPTION 'Existing attempt must reconcile'; END IF;
  ELSE
    PERFORM 1 FROM public.checkout_gateway_accounts g WHERE g.id=i.gateway_account_id AND g.merchant_code=i.merchant_code AND
      g.is_active AND g.provider='midtrans' AND g.environment='sandbox' AND i.channel_code=ANY(g.allowed_channels) FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Core account unavailable'; END IF;
    checked_at:=clock_timestamp();
    IF o.status<>'pending' OR i.status<>'created' OR NOT a.enabled OR a.approval_expires_at<=checked_at OR
      a.id IS DISTINCT FROM (SELECT id FROM public.checkout_midtrans_core_approval_v3 WHERE gateway_account_id=a.gateway_account_id AND channel_code=a.channel_code ORDER BY created_at DESC,id DESC LIMIT 1) OR
      p_expires_at<checked_at+interval '5 minutes' OR p_expires_at>checked_at+interval '24 hours' THEN RAISE EXCEPTION 'Core attempt unavailable'; END IF;
    source:=(q#>>'{source,source_evidence_id}')::uuid;
    IF source IS NOT NULL THEN
      PERFORM public.midtrans_chain_v2(source,buyer,i.program_id);
      IF NOT EXISTS(SELECT 1 FROM (SELECT state,expires_at FROM public.checkout_package_lifecycle_v2 WHERE evidence_id=source ORDER BY created_at DESC,id DESC LIMIT 1) l
        WHERE l.state='active' AND (l.expires_at IS NULL OR l.expires_at>clock_timestamp())) OR
        NOT EXISTS(SELECT 1 FROM public.checkout_credit_reservations_v2 r WHERE r.order_id=o.id AND r.source_evidence_id=source AND
          NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id) AND
          NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id))
      THEN RAISE EXCEPTION 'Exact Core credit unavailable'; END IF;
    END IF;
    INSERT INTO public.payment_invoices(contract_version,order_id,user_id,program_id,merchant_order_id,merchant_code,environment,
      amount,channel_code,scope_hash,order_kind,tier_type,payment_method,gateway_account_id,expires_at)
    VALUES(3,o.id,i.user_id,i.program_id,p_merchant_order_id,i.merchant_code,i.environment,i.amount,i.channel_code,i.scope_hash,
      i.order_kind,i.tier_type,'midtrans',i.gateway_account_id,p_expires_at) RETURNING * INTO v;
    UPDATE public.checkout_intents SET status='invoice_prepared',updated_at=clock_timestamp() WHERE id=i.id;
    INSERT INTO public.checkout_midtrans_core_events_v3(invoice_id,event_type) VALUES(v.id,'invoice_prepared');
    created_now:=true;
  END IF;
  RETURN jsonb_build_object('contract_version',3,'checkout_mode','CORE','created_now',created_now,'invoice_id',v.id,'order_id',v.order_id,
    'user_id',v.user_id,'program_id',v.program_id,'scope_hash',v.scope_hash,'gateway_account_id',v.gateway_account_id,'approval_id',a.id,
    'config_identity',a.config_identity,'merchant_code',v.merchant_code,'merchant_order_id',v.merchant_order_id,'channel_code',v.channel_code,
    'amount',v.amount,'currency',v.currency,'environment',v.environment,'expires_at',v.expires_at);
END $$;
REVOKE ALL ON FUNCTION public.prepare_midtrans_core_invoice_v3(uuid,text,timestamptz,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_midtrans_core_invoice_v3(uuid,text,timestamptz,text) TO service_role;
COMMIT;
