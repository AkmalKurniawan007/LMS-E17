-- LOCAL DUMMY ONLY. A charge receipt contains instructions, not settlement authority.
BEGIN;
DO $$ BEGIN
  IF current_database() !~ '^e17_midtrans_checkout_core_[a-f0-9]{16}$' OR
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-task1-local-dummy'
  THEN RAISE EXCEPTION 'fresh marked Core local target required'; END IF;
END $$;

ALTER TABLE public.checkout_midtrans_core_events_v3 DROP CONSTRAINT checkout_midtrans_core_events_v3_event_type_check;
ALTER TABLE public.checkout_midtrans_core_events_v3 ADD CHECK(event_type IN ('invoice_prepared','instructions_recorded','transaction_recovered'));
CREATE TABLE public.checkout_midtrans_core_charge_v3 (
  invoice_id uuid PRIMARY KEY REFERENCES public.payment_invoices(id),
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id),
  provider_transaction_id uuid NOT NULL,
  response_digest text NOT NULL CHECK(response_digest ~ '^[a-f0-9]{64}$'),
  instructions jsonb CHECK(instructions IS NULL OR jsonb_typeof(instructions)='object'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (gateway_account_id,provider_transaction_id)
);
ALTER TABLE public.checkout_midtrans_core_charge_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_midtrans_core_charge_v3 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.checkout_midtrans_core_charge_v3 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_core_charge_v3 BEFORE UPDATE OR DELETE ON public.checkout_midtrans_core_charge_v3
FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2();

CREATE FUNCTION public.record_midtrans_core_charge_v3(p_invoice_id uuid,p_scope_hash text,p_merchant_order_id text,
  p_transaction_id uuid,p_response_digest text,p_instructions jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.checkout_orders%ROWTYPE; v public.payment_invoices%ROWTYPE; r public.checkout_midtrans_core_charge_v3%ROWTYPE;
  q text; app text; va text; buyer uuid; oid uuid;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  SELECT i.order_id,i.user_id INTO STRICT oid,buyer FROM public.payment_invoices i WHERE i.id=p_invoice_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=oid FOR UPDATE;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id FOR UPDATE;
  IF v.contract_version<>3 OR v.environment<>'sandbox' OR v.currency<>'IDR' OR v.payment_method<>'midtrans' OR
    v.user_id<>o.user_id OR v.program_id::text<>o.program_id OR v.amount<>o.amount OR v.scope_hash IS DISTINCT FROM o.scope_hash OR
    v.scope_hash IS DISTINCT FROM p_scope_hash OR v.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR
    p_transaction_id IS NULL OR p_response_digest IS NULL OR p_response_digest !~ '^[a-f0-9]{64}$' OR
    jsonb_typeof(p_instructions) IS DISTINCT FROM 'object' OR p_instructions->>'method' IS DISTINCT FROM v.channel_code OR
    NOT EXISTS (SELECT 1 FROM public.checkout_midtrans_core_events_v3 WHERE invoice_id=v.id AND event_type='invoice_prepared')
  THEN RAISE EXCEPTION 'Invalid Core receipt binding'; END IF;
  IF v.channel_code='bni_va' THEN
    va:=p_instructions->>'vaNumber';
    IF va IS NULL OR va !~ '^[0-9]{16}$' OR p_instructions<>jsonb_build_object('method','bni_va','vaNumber',va)
    THEN RAISE EXCEPTION 'Invalid BNI instructions'; END IF;
  ELSIF v.channel_code IN ('qris','gopay') THEN
    q:='https://api.sandbox.midtrans.com/v2/'||v.channel_code||'/'||p_transaction_id::text||'/qr-code';
    IF v.channel_code='qris' THEN
      IF p_instructions<>jsonb_build_object('method','qris','qrUrl',q) THEN RAISE EXCEPTION 'Invalid QRIS instructions'; END IF;
    ELSE
      app:=p_instructions->>'appUrl';
      IF p_instructions<>jsonb_build_object('method','gopay','qrUrl',q,'appUrl',app) OR (app IS NOT NULL AND app !~
        ('^(gojek://gopay/merchanttransfer|https://gopay[.]co[.]id/app/merchanttransfer)[?]tref=[a-zA-Z0-9_-]{1,128}(&amount='||v.amount::text||')?(&activity=GP:RR)?$'))
      THEN RAISE EXCEPTION 'Invalid GoPay instructions'; END IF;
    END IF;
  ELSE RAISE EXCEPTION 'Invalid Core channel'; END IF;

  SELECT * INTO r FROM public.checkout_midtrans_core_charge_v3 WHERE invoice_id=v.id;
  IF FOUND THEN
    IF r.gateway_account_id IS DISTINCT FROM v.gateway_account_id OR r.provider_transaction_id IS DISTINCT FROM p_transaction_id OR
      (r.instructions IS NOT NULL AND (r.response_digest IS DISTINCT FROM p_response_digest OR r.instructions IS DISTINCT FROM p_instructions))
    THEN RAISE EXCEPTION 'Immutable Core receipt; reconcile the original charge'; END IF;
    RETURN false;
  END IF;
  IF o.status<>'pending' OR v.status<>'prepared' OR v.payment_recorded THEN RAISE EXCEPTION 'Core charge no longer awaiting receipt'; END IF;
  INSERT INTO public.checkout_midtrans_core_charge_v3(invoice_id,gateway_account_id,provider_transaction_id,response_digest,instructions)
  VALUES(v.id,v.gateway_account_id,p_transaction_id,p_response_digest,p_instructions);
  INSERT INTO public.checkout_midtrans_core_events_v3(invoice_id,event_type) VALUES(v.id,'instructions_recorded');
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.record_midtrans_core_charge_v3(uuid,text,text,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_midtrans_core_charge_v3(uuid,text,text,uuid,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.get_midtrans_core_checkout_v3(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=public.midtrans_buyer_v2(); result jsonb;
BEGIN
  SELECT jsonb_build_object('order_id',o.id,'program_id',i.program_id,'status',o.status,'amount',i.amount,'currency',i.currency,'channel_code',i.channel_code,'expires_at',v.expires_at,
    'instructions',CASE WHEN o.status='pending' AND v.status='prepared' AND NOT v.payment_recorded AND v.expires_at>clock_timestamp() THEN r.instructions END)
  INTO STRICT result FROM public.checkout_orders o JOIN public.checkout_intents i ON i.id=o.intent_id
  JOIN public.checkout_midtrans_core_intent_v3 c ON c.intent_id=i.id
  LEFT JOIN public.payment_invoices v ON v.order_id=o.id AND v.contract_version=3 AND v.user_id=u AND v.scope_hash=o.scope_hash
  LEFT JOIN public.checkout_midtrans_core_charge_v3 r ON r.invoice_id=v.id
  WHERE o.id=p_order_id AND o.user_id=u AND i.user_id=u;
  RETURN result;
END $$;
COMMIT;
