-- LOCAL DUMMY ONLY. Record verified Core payment and exact learning rights atomically.
BEGIN;
DO $$ BEGIN
  IF current_database() !~ '^e17_midtrans_checkout_core_[a-f0-9]{16}$' OR
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-task1-local-dummy'
  THEN RAISE EXCEPTION 'fresh marked Core local target required'; END IF;
END $$;

CREATE TABLE public.checkout_midtrans_core_observations_v3 (
  invoice_id uuid NOT NULL REFERENCES public.payment_invoices(id),
  response_digest text NOT NULL CHECK (response_digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK (status IN ('pending','settlement','cancel','expire','refund','partial_refund')),
  evidence jsonb NOT NULL CHECK (jsonb_typeof(evidence)='object'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (invoice_id,response_digest)
);
ALTER TABLE public.checkout_midtrans_core_observations_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_midtrans_core_observations_v3 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.checkout_midtrans_core_observations_v3 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_core_status_v3 BEFORE UPDATE OR DELETE ON public.checkout_midtrans_core_observations_v3
FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2();

-- The original charge lives in checkout_settlement_events. Deltas never replace it.
CREATE TABLE public.checkout_midtrans_core_ledger_entries_v3 (
  invoice_id uuid NOT NULL REFERENCES public.payment_invoices(id),
  kind text NOT NULL CHECK (kind IN ('refund','correction')),
  entry_key text NOT NULL CHECK (entry_key ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$'),
  delta_idr bigint NOT NULL CHECK (delta_idr BETWEEN -9007199254740991 AND 9007199254740991 AND delta_idr<>0),
  reason text,
  observation_digest text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (invoice_id,kind,entry_key),
  FOREIGN KEY (invoice_id,observation_digest) REFERENCES public.checkout_midtrans_core_observations_v3(invoice_id,response_digest),
  CHECK ((kind='refund' AND delta_idr<0 AND observation_digest IS NOT NULL AND reason IS NULL) OR
    (kind='correction' AND observation_digest IS NULL AND reason IS NOT NULL AND length(btrim(reason)) BETWEEN 1 AND 160))
);
ALTER TABLE public.checkout_midtrans_core_ledger_entries_v3 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_midtrans_core_ledger_entries_v3 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.checkout_midtrans_core_ledger_entries_v3 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_core_ledger_v3 BEFORE UPDATE OR DELETE ON public.checkout_midtrans_core_ledger_entries_v3
FOR EACH ROW EXECUTE FUNCTION public.guard_midtrans_immutable_v2();

-- Operator-side reviewed bookkeeping, never sourced from a browser or used to decide access.
CREATE FUNCTION public.append_midtrans_core_correction_v3(p_invoice_id uuid,p_reference text,p_delta bigint,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.payment_invoices%ROWTYPE; old public.checkout_midtrans_core_ledger_entries_v3%ROWTYPE;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$' OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 160 OR
    p_delta IS NULL OR p_delta NOT BETWEEN -9007199254740991 AND 9007199254740991 OR p_delta=0 THEN RAISE EXCEPTION 'Valid review reference, reason and nonzero adjustment required'; END IF;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id AND contract_version=3 AND environment='sandbox' AND payment_recorded;
  PERFORM public.lock_checkout_buyer_v1(v.user_id);
  PERFORM 1 FROM public.checkout_settlement_events WHERE id=v.settlement_event_id AND invoice_id=v.id AND reference=v.provider_reference;
  IF NOT FOUND THEN RAISE EXCEPTION 'No exact original settlement'; END IF;
  SELECT * INTO old FROM public.checkout_midtrans_core_ledger_entries_v3 WHERE invoice_id=v.id AND kind='correction' AND entry_key=p_reference;
  IF FOUND THEN
    IF (old.delta_idr,old.reason) IS DISTINCT FROM (p_delta,btrim(p_reason)) THEN RAISE EXCEPTION 'Immutable correction reference'; END IF;
    RETURN false;
  END IF;
  INSERT INTO public.checkout_midtrans_core_ledger_entries_v3(invoice_id,kind,entry_key,delta_idr,reason)
    VALUES(v.id,'correction',p_reference,p_delta,btrim(p_reason));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.append_midtrans_core_correction_v3(uuid,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.append_midtrans_core_correction_v3(uuid,text,bigint,text) TO service_role;

-- Status uses the exact prior attempt even if a charge response was lost. This path cannot dispatch payment.
CREATE FUNCTION public.get_midtrans_core_invoice_binding_v3(p_order_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.payment_invoices%ROWTYPE; tx uuid; cfg text; b jsonb;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE order_id=p_order_id AND contract_version=3;
  SELECT c.provider_transaction_id,a.config_identity INTO STRICT tx,cfg
  FROM public.checkout_orders o
  JOIN public.checkout_midtrans_core_intent_v3 i ON i.intent_id=o.intent_id
  JOIN public.checkout_midtrans_core_approval_v3 a ON a.id=i.approval_id AND a.gateway_account_id=v.gateway_account_id
  LEFT JOIN public.checkout_midtrans_core_charge_v3 c ON c.invoice_id=v.id AND c.gateway_account_id=v.gateway_account_id
  WHERE o.id=v.order_id AND EXISTS (SELECT 1 FROM public.checkout_midtrans_core_events_v3 e WHERE e.invoice_id=v.id AND e.event_type='invoice_prepared');
  -- Recheck immutable invoice and pricing relationship with the replay-only path; no credential or approval is rotated here.
  b:=public.prepare_midtrans_core_invoice_v3(v.order_id,v.merchant_order_id,v.expires_at,cfg);
  IF b->'created_now' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'Expected original Core invoice'; END IF;
  RETURN jsonb_build_object('binding',b,'transaction_id',tx);
END $$;

-- Reuse the existing learning projection, not the Snap charge, status or cancellation contracts.
CREATE FUNCTION public.midtrans_core_material_receipt_v3(p_invoice_id uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE v public.payment_invoices%ROWTYPE; o public.checkout_orders%ROWTYPE; reason text;
BEGIN
  IF current_user<>'postgres' THEN RAISE EXCEPTION 'Owner-only internal Midtrans helper'; END IF;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id AND contract_version=3;
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=v.order_id;
  IF EXISTS(SELECT 1 FROM public.checkout_midtrans_core_observations_v3 x WHERE x.invoice_id=v.id AND x.status IN ('refund','partial_refund')) THEN
    reason:='financial_provenance_invalid';
  ELSIF NOT v.payment_recorded THEN RETURN NULL;
  ELSIF v.fulfillment_status<>'fulfilled' THEN reason:=v.review_reason;
  ELSIF o.status<>'paid' OR o.access_granted IS DISTINCT FROM true OR NOT EXISTS (
    SELECT 1 FROM public.checkout_settlement_events e JOIN public.checkout_midtrans_core_charge_v3 c ON c.invoice_id=e.invoice_id
    WHERE e.id=v.settlement_event_id AND e.invoice_id=v.id AND e.order_id=o.id AND e.user_id=o.user_id
      AND e.program_id::text=o.program_id AND e.order_kind=o.order_kind AND e.tier_type=o.tier_type
      AND e.amount=o.amount AND e.scope_hash=o.scope_hash AND e.reference=v.provider_reference
      AND e.reference=c.provider_transaction_id::text AND e.grants_complete AND e.fulfillment_status='fulfilled'
  ) THEN reason:='financial_provenance_invalid'; END IF;
  RETURN jsonb_build_object('material_state',CASE WHEN reason IS NULL THEN 'available' ELSE 'needs_review' END,
    'class_state',CASE WHEN reason IS NOT NULL THEN 'needs_review' WHEN o.order_kind='modular' THEN 'not_applicable' ELSE 'awaiting_placement' END,
    'review_reason',reason);
END $$;
REVOKE ALL ON FUNCTION public.midtrans_core_material_receipt_v3(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.apply_midtrans_core_observation_v3(p_invoice_id uuid,p_evidence jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.payment_invoices%ROWTYPE; o public.checkout_orders%ROWTYPE; r jsonb; b jsonb; k text; s text;
  observed timestamptz; at_record timestamptz; digest text; existing jsonb; method text; outcome text; reason text; replay boolean:=false;
  q jsonb; source uuid; reservation uuid; grant_id uuid; package_id uuid; parent_hash text; chain_hash text; fulfilled boolean;
  item jsonb; refund_id bigint; refund_delta bigint; refund_total numeric:=0; refund_ids bigint[]:='{}'; tx text;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  PERFORM public.midtrans_keys_v2(p_evidence-'refunds',ARRAY['order_id','scope_hash','config_identity','merchant_order_id','merchant_code','amount',
    'currency','transaction_id','status','payment_type','observed_at','response_digest']);
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id AND contract_version=3;
  PERFORM public.lock_checkout_buyer_v1(v.user_id);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id=v.order_id FOR UPDATE;
  PERFORM 1 FROM public.checkout_intents WHERE id=o.intent_id FOR UPDATE;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id FOR UPDATE;
  r:=public.get_midtrans_core_invoice_binding_v3(o.id);
  b:=r->'binding';
  FOREACH k IN ARRAY ARRAY['order_id','scope_hash','config_identity','merchant_order_id','merchant_code','amount','currency'] LOOP
    IF p_evidence->k IS DISTINCT FROM b->k THEN RAISE EXCEPTION 'Core status binding mismatch'; END IF;
  END LOOP;
  s:=p_evidence->>'status'; digest:=p_evidence->>'response_digest'; method:=p_evidence->>'payment_type'; tx:=p_evidence->>'transaction_id';
  IF tx IS NULL OR tx !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' OR
    (r->>'transaction_id' IS NOT NULL AND (r->>'transaction_id')<>tx) OR
    (r->>'transaction_id' IS NULL AND s='pending') OR s IS NULL OR s NOT IN ('pending','settlement','cancel','expire','refund','partial_refund') OR
    digest IS NULL OR jsonb_typeof(p_evidence->'response_digest')<>'string' OR digest !~ '^[a-f0-9]{64}$' OR
    jsonb_typeof(p_evidence->'observed_at') IS DISTINCT FROM 'string' OR method IS NULL OR NOT (
      (v.channel_code='qris' AND method='qris') OR (v.channel_code='bni_va' AND method='bank_transfer') OR
      (v.channel_code='gopay' AND (method='gopay' OR (method='qris' AND s IN ('settlement','refund','partial_refund')))))
  THEN RAISE EXCEPTION 'Invalid authenticated Core observation'; END IF;
  IF p_evidence ? 'refunds' THEN
    IF s NOT IN ('refund','partial_refund') OR jsonb_typeof(p_evidence->'refunds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid Core refund metadata'; END IF;
    IF jsonb_array_length(p_evidence->'refunds') NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Invalid Core refund item count'; END IF;
    FOR item IN SELECT value FROM jsonb_array_elements(p_evidence->'refunds') LOOP
      PERFORM public.midtrans_keys_v2(item,ARRAY['id','amount']);
      IF jsonb_typeof(item->'id') IS DISTINCT FROM 'number' OR jsonb_typeof(item->'amount') IS DISTINCT FROM 'number' OR
        item->>'id' !~ '^[1-9][0-9]{0,15}$' OR item->>'amount' !~ '^[1-9][0-9]{0,15}$' THEN RAISE EXCEPTION 'Invalid Core refund item'; END IF;
      refund_id:=(item->>'id')::bigint;
      IF refund_id>9007199254740991 OR refund_id=ANY(refund_ids) THEN RAISE EXCEPTION 'Invalid Core refund identity'; END IF;
      refund_ids:=array_append(refund_ids,refund_id);
      refund_total:=refund_total+(item->>'amount')::bigint;
    END LOOP;
    IF refund_total>v.amount OR ((s='refund')<>(refund_total=v.amount)) THEN RAISE EXCEPTION 'Invalid Core refund amount'; END IF;
  END IF;
  observed:=(p_evidence->>'observed_at')::timestamptz;
  at_record:=clock_timestamp();
  IF NOT isfinite(observed) OR observed<v.created_at OR observed>at_record+interval '1 minute' THEN RAISE EXCEPTION 'Invalid Core observation time'; END IF;
  SELECT evidence INTO existing FROM public.checkout_midtrans_core_observations_v3 WHERE invoice_id=v.id AND response_digest=digest;
  IF FOUND THEN
    IF existing-'observed_at' IS DISTINCT FROM p_evidence-'observed_at' THEN RAISE EXCEPTION 'Conflicting immutable Core observation'; END IF;
    replay:=true;
  ELSE
    INSERT INTO public.checkout_midtrans_core_observations_v3(invoice_id,response_digest,status,evidence) VALUES(v.id,digest,s,p_evidence);
  END IF;

  IF r->>'transaction_id' IS NULL THEN
    INSERT INTO public.checkout_midtrans_core_charge_v3(invoice_id,gateway_account_id,provider_transaction_id,response_digest)
      VALUES(v.id,v.gateway_account_id,tx::uuid,digest);
    INSERT INTO public.checkout_midtrans_core_events_v3(invoice_id,event_type) VALUES(v.id,'transaction_recovered');
    r:=jsonb_set(r,'{transaction_id}',to_jsonb(tx));
  END IF;

  IF s IN ('refund','partial_refund') THEN
    -- A bare status is proof for review, not a monetary adjustment. Largest seen item set survives stale responses.
    IF v.payment_recorded AND p_evidence ? 'refunds' THEN
      PERFORM 1 FROM public.checkout_settlement_events WHERE id=v.settlement_event_id AND invoice_id=v.id AND reference=v.provider_reference;
      IF NOT FOUND THEN RAISE EXCEPTION 'Refund has no exact original settlement'; END IF;
      FOR item IN SELECT value FROM jsonb_array_elements(p_evidence->'refunds') LOOP
        refund_delta:=-(item->>'amount')::bigint;
        IF EXISTS(SELECT 1 FROM public.checkout_midtrans_core_ledger_entries_v3 WHERE invoice_id=v.id AND kind='refund'
          AND entry_key=item->>'id' AND delta_idr<>refund_delta) THEN RAISE EXCEPTION 'Conflicting immutable refund amount'; END IF;
        INSERT INTO public.checkout_midtrans_core_ledger_entries_v3(invoice_id,kind,entry_key,delta_idr,observation_digest)
          VALUES(v.id,'refund',item->>'id',refund_delta,digest) ON CONFLICT (invoice_id,kind,entry_key) DO NOTHING;
      END LOOP;
      IF (SELECT -sum(delta_idr) FROM public.checkout_midtrans_core_ledger_entries_v3 WHERE invoice_id=v.id AND kind='refund')>v.amount
      THEN RAISE EXCEPTION 'Cumulative refund exceeds original settlement'; END IF;
    END IF;
    IF NOT replay THEN
      IF v.payment_recorded THEN
        UPDATE public.module_access_grants SET is_active=false WHERE checkout_order_id=o.id AND is_active;
        INSERT INTO public.checkout_package_invalidations_v2(evidence_id,reason,audit_reference)
          SELECT e.id,'provider_financial_invalidation','core-observation:'||digest FROM public.checkout_package_evidence_v2 e
          WHERE e.order_id=o.id AND NOT EXISTS(SELECT 1 FROM public.checkout_package_invalidations_v2 j WHERE j.evidence_id=e.id);
      ELSIF o.status='pending' THEN
        UPDATE public.payment_invoices SET status='needs_review',updated_at=at_record WHERE id=v.id;
        UPDATE public.checkout_orders SET status='needs_review',updated_at=at_record WHERE id=o.id;
      END IF;
    END IF;
    outcome:='needs_review';
  ELSIF v.payment_recorded THEN
    IF v.provider_reference IS DISTINCT FROM r->>'transaction_id' OR
      NOT EXISTS(SELECT 1 FROM public.checkout_settlement_events e WHERE e.id=v.settlement_event_id AND e.invoice_id=v.id AND e.reference=v.provider_reference)
    THEN RAISE EXCEPTION 'Recorded Core payment has no exact ledger receipt'; END IF;
    outcome:=CASE WHEN (public.midtrans_core_material_receipt_v3(v.id)->>'material_state')='available' THEN 'paid' ELSE 'needs_review' END;
    replay:=true;
  ELSIF s='settlement' THEN
    q:=public.assert_midtrans_core_scope_v3(o.id);
    source:=(q#>>'{source,source_evidence_id}')::uuid;
    IF o.status<>'pending' OR v.status NOT IN ('prepared','pending','unknown') OR NOT EXISTS
        (SELECT 1 FROM public.checkout_intents WHERE id=o.intent_id AND status='invoice_prepared') THEN
      reason:='source_unavailable';
    ELSIF EXISTS(SELECT 1 FROM public.checkout_midtrans_core_observations_v3 x WHERE x.invoice_id=v.id AND
        (x.status IN ('refund','partial_refund','cancel','expire') OR
          (x.status='pending' AND (x.evidence->>'observed_at')::timestamptz>=observed))) THEN
      reason:='financial_provenance_invalid';
    ELSIF o.order_kind='modular' AND EXISTS(SELECT 1 FROM public.checkout_order_items x JOIN public.module_access_grants g
        ON g.module_id=x.module_id AND g.user_id=v.user_id WHERE x.order_id=o.id AND g.is_active AND (g.expires_at IS NULL OR g.expires_at>at_record)) THEN
      reason:='material_fulfillment_pending';
    END IF;
    IF source IS NOT NULL AND reason IS NULL THEN
      BEGIN
        IF public.midtrans_chain_v2(source,v.user_id,v.program_id) IS DISTINCT FROM q->'source' OR NOT EXISTS (
          SELECT 1 FROM (SELECT l.state,l.expires_at FROM public.checkout_package_lifecycle_v2 l WHERE l.evidence_id=source ORDER BY l.created_at DESC,l.id DESC LIMIT 1) x
          WHERE x.state='active' AND (x.expires_at IS NULL OR x.expires_at>at_record)) THEN RAISE EXCEPTION 'Core credit source changed'; END IF;
        SELECT c.id INTO STRICT reservation FROM public.checkout_credit_reservations_v2 c WHERE c.order_id=o.id AND c.source_evidence_id=source AND
          NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 x WHERE x.reservation_id=c.id) AND
          NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 x WHERE x.reservation_id=c.id);
      EXCEPTION WHEN OTHERS THEN reason:='source_unavailable'; END;
    END IF;
    fulfilled:=reason IS NULL;
    UPDATE public.payment_invoices SET provider_reference=r->>'transaction_id',status='paid',payment_recorded=true,payment_recorded_at=at_record,
      fulfillment_status=CASE WHEN fulfilled THEN 'fulfilled' ELSE 'needs_review' END,review_reason=reason,updated_at=at_record WHERE id=v.id;
    IF fulfilled AND o.order_kind='modular' THEN
      INSERT INTO public.module_access_grants(user_id,program_id,module_id,checkout_order_id,granted_at)
        SELECT v.user_id,v.program_id,x.module_id,o.id,at_record FROM public.checkout_order_items x WHERE x.order_id=o.id ORDER BY x.module_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Missing Core module items'; END IF;
    END IF;
    INSERT INTO public.checkout_settlement_events(id,invoice_id,order_id,user_id,program_id,merchant_order_id,reference,amount,currency,merchant_code,
      environment,scope_hash,order_kind,tier_type,fulfillment_status,grants_complete,settled_at)
    VALUES(v.settlement_event_id,v.id,o.id,v.user_id,v.program_id,v.merchant_order_id,r->>'transaction_id',v.amount,v.currency,v.merchant_code,
      v.environment,v.scope_hash,v.order_kind,v.tier_type,CASE WHEN fulfilled THEN 'fulfilled' ELSE 'needs_review' END,fulfilled,at_record);
    IF fulfilled AND o.order_kind='bundle' THEN
      INSERT INTO public.checkout_bundle_grants(order_id,user_id,program_id,tier_type,fulfillment_status,granted_at)
        VALUES(o.id,v.user_id,v.program_id,v.tier_type,'fulfilled',at_record) RETURNING id INTO grant_id;
      INSERT INTO public.checkout_bundle_materials_v2(order_id,grant_id,settlement_id,user_id,program_id,tier_type)
        VALUES(o.id,grant_id,v.settlement_event_id,v.user_id,v.program_id,v.tier_type);
      IF reservation IS NOT NULL THEN INSERT INTO public.checkout_credit_consumption_v2(reservation_id,settlement_id) VALUES(reservation,v.settlement_event_id); END IF;
      SELECT e.chain_hash INTO parent_hash FROM public.checkout_package_evidence_v2 e WHERE id=source;
      chain_hash:=encode(extensions.digest(jsonb_build_object('order_id',o.id,'settlement_id',v.settlement_event_id,'grant_id',grant_id,
        'user_id',v.user_id,'program_id',v.program_id,'tier_type',v.tier_type,'gross_value',(q->>'gross_amount')::bigint,'net_paid',v.amount,
        'carried_credit',(q->>'credit_amount')::bigint,'parent_id',source,'parent_hash',parent_hash)::text,'sha256'),'hex');
      INSERT INTO public.checkout_package_evidence_v2(user_id,program_id,order_id,settlement_id,grant_id,tier_type,gross_value,net_paid,carried_credit,parent_id,chain_hash)
        VALUES(v.user_id,v.program_id,o.id,v.settlement_event_id,grant_id,v.tier_type,(q->>'gross_amount')::bigint,v.amount,(q->>'credit_amount')::bigint,source,chain_hash)
        RETURNING id INTO package_id;
      INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) VALUES(package_id,'active','settlement:'||v.settlement_event_id);
      IF source IS NOT NULL THEN INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference) VALUES(source,'superseded','settlement:'||v.settlement_event_id); END IF;
    END IF;
    INSERT INTO public.notification_outbox(id,event_type,event_key,user_id,order_id,invoice_id,channel,recipient,template_key,payload)
    VALUES(v.outbox_event_id,'payment_settled','settlement:'||v.id,v.user_id,o.id,v.id,'in_app',v.user_id::text,'payment_settled_v2',
      jsonb_build_object('invoice_id',v.id,'order_id',o.id,'fulfillment_status',CASE WHEN fulfilled THEN 'fulfilled' ELSE 'needs_review' END));
    UPDATE public.checkout_orders SET status=CASE WHEN fulfilled THEN 'paid' ELSE 'needs_review' END,access_granted=fulfilled,
      access_granted_at=CASE WHEN fulfilled THEN at_record END,updated_at=at_record WHERE id=o.id AND status IN ('pending','cancelled','expired');
    UPDATE public.checkout_intents SET status='completed',updated_at=at_record WHERE id=o.intent_id AND status IN ('created','invoice_prepared');
    outcome:=CASE WHEN fulfilled THEN 'paid' ELSE 'needs_review' END;
  ELSIF v.status IN ('cancelled','expired') THEN outcome:='closed';
  ELSIF s IN ('cancel','expire') THEN
    IF replay OR EXISTS(SELECT 1 FROM public.checkout_midtrans_core_observations_v3 x WHERE x.invoice_id=v.id AND
       (x.status IN ('settlement','refund','partial_refund') OR (x.evidence->>'observed_at')::timestamptz>observed)) THEN
      outcome:='needs_review';
    ELSIF o.status='pending' AND v.status IN ('prepared','pending','unknown') THEN
      -- A provider-confirmed terminal state on the bound transaction, never just a local clock.
      UPDATE public.payment_invoices SET status=CASE WHEN s='cancel' THEN 'cancelled' ELSE 'expired' END,updated_at=at_record WHERE id=v.id;
      UPDATE public.checkout_orders SET status=CASE WHEN s='cancel' THEN 'cancelled' ELSE 'expired' END,updated_at=at_record WHERE id=o.id;
      UPDATE public.checkout_intents SET status=CASE WHEN s='cancel' THEN 'cancelled' ELSE 'expired' END,updated_at=at_record WHERE id=o.intent_id AND status IN ('created','invoice_prepared');
      outcome:='closed';
    ELSE outcome:='needs_review'; END IF;
  ELSE outcome:='pending';
  END IF;
  RETURN jsonb_build_object('invoice_id',v.id,'order_id',o.id,'outcome',outcome,'replayed',replay);
END $$;
REVOKE ALL ON FUNCTION public.get_midtrans_core_invoice_binding_v3(uuid),public.apply_midtrans_core_observation_v3(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_midtrans_core_invoice_binding_v3(uuid),public.apply_midtrans_core_observation_v3(uuid,jsonb) TO service_role;

CREATE FUNCTION public.admin_get_midtrans_core_history_v3(p_order_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.payment_invoices%ROWTYPE; result jsonb;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL OR
    NOT EXISTS(SELECT 1 FROM public.users WHERE id=auth.uid() AND role='admin') THEN RAISE EXCEPTION 'Canonical admin required'; END IF;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id=p_order_id AND contract_version=3 AND environment='sandbox';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('order_id',v.order_id,'currency','IDR','method',v.channel_code,'more',count(*)>100,
    'entries',COALESCE(jsonb_agg(jsonb_build_object('kind',h.kind,'delta_idr',h.delta_idr,'recorded_at',h.stamp,'note',h.note)
      ORDER BY h.stamp DESC,h.kind,h.tie) FILTER(WHERE h.n<=100),'[]'::jsonb)) INTO result FROM (
    SELECT x.*,row_number() OVER(ORDER BY stamp DESC,kind,tie) n FROM (
      SELECT event_type kind,NULL::bigint delta_idr,recorded_at stamp,NULL::text note, event_type tie FROM public.checkout_midtrans_core_events_v3 WHERE invoice_id=v.id
      UNION ALL SELECT 'settlement',amount,settled_at,NULL,'settlement' FROM public.checkout_settlement_events WHERE invoice_id=v.id
      UNION ALL SELECT kind,delta_idr,recorded_at,reason,entry_key FROM public.checkout_midtrans_core_ledger_entries_v3 WHERE invoice_id=v.id
      UNION ALL SELECT CASE s.status WHEN 'cancel' THEN 'provider_cancelled' WHEN 'expire' THEN 'provider_expired' ELSE 'refund_review' END,
        NULL,s.recorded_at,NULL,s.response_digest FROM public.checkout_midtrans_core_observations_v3 s WHERE s.invoice_id=v.id AND
        (s.status IN ('cancel','expire') OR (s.status IN ('refund','partial_refund') AND (NOT (s.evidence ? 'refunds') OR NOT v.payment_recorded)))
    ) x ORDER BY stamp DESC,kind,tie LIMIT 101
  ) h;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.admin_get_midtrans_core_history_v3(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_midtrans_core_history_v3(uuid) TO authenticated;
COMMIT;
