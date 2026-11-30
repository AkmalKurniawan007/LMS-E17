-- Applied to the shared Supabase database as migration 20261121081336 (midtrans_sandbox_closure_v3).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 5a34fccf712313c854cebf4341e1e687.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $gate$ BEGIN
  IF current_user <> 'postgres' OR to_regprocedure('public.close_midtrans_invoice_v3(uuid,uuid,text)') IS NOT NULL OR to_regprocedure('public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint)') IS NOT NULL THEN
    RAISE EXCEPTION 'Midtrans closure migration preflight mismatch';
  END IF;
END $gate$;
-- UNAPPLIED draft (closure Task 1). Requires midtrans-gateway 01..04 applied. Separate migration approval required.
-- Additive only: one new SECURITY DEFINER RPC. No table/trigger/policy changes; settlement, observation,
-- checkout and v2 lifecycle functions are not modified. Writes only to EXISTING closure/release tables and
-- mirrors effects of the v2 whole-snap closure (orders+intents -> cancelled, unconsumed reservations released).
-- Evidence is ONLY stored authenticated Core observations; callback bodies and token-cancel results are never evidence.
-- Conservative timing (approved policy): every kind requires finite invoice expiry and BOTH the DB clock (read after
-- all locks) and the stored observation time at or past expires_at+15 minutes. No early allowlist. Replay exempt.
CREATE FUNCTION public.close_midtrans_invoice_v3(p_invoice_id uuid,p_observation_id uuid,p_kind text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v public.payment_invoices%ROWTYPE; obs public.checkout_midtrans_observations_v2%ROWTYPE; c public.checkout_midtrans_closures_v2%ROWTYPE;
 req jsonb; bnd jsonb; st text; f text; t timestamptz; dbnow timestamptz; want text; reason text; released boolean:=false;
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('provider_expired','provider_cancelled','expired_never_started') THEN RAISE EXCEPTION 'Invalid closure kind'; END IF;
 -- Same lock order as existing lifecycle/settlement RPCs: buyer -> order -> intent -> invoice.
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id;
 PERFORM public.lock_checkout_buyer_v1(v.user_id);
 PERFORM 1 FROM public.checkout_orders WHERE id=v.order_id FOR UPDATE;
 PERFORM 1 FROM public.checkout_intents WHERE expected_order_id=v.order_id FOR UPDATE;
 SELECT * INTO STRICT v FROM public.payment_invoices WHERE id=p_invoice_id FOR UPDATE;
 dbnow:=clock_timestamp(); -- authority clock AFTER all contended buyer/order/intent/invoice locks
 IF v.contract_version<>2 OR v.payment_method<>'midtrans' OR v.environment<>'sandbox' THEN RAISE EXCEPTION 'Midtrans v2 sandbox invoice required'; END IF;
 SELECT * INTO obs FROM public.checkout_midtrans_observations_v2 WHERE id=p_observation_id AND invoice_id=v.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Observation does not belong to invoice'; END IF;
 bnd:=public.midtrans_bound_request_v2(v.id,obs.request); -- stored evidence still binds to current invoice identity
 st:=obs.request->>'transaction_status'; f:=obs.request->>'fraud_status'; t:=(obs.request->>'observed_at')::timestamptz;
 req:=jsonb_build_object('contract_version',3,'invoice_id',v.id,'closure_kind',p_kind,'observation_id',obs.id,'transaction_status',st,'observed_at',obs.request->'observed_at','invoice_expires_at',to_char(v.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')); -- session-TimeZone independent
 -- Immutable closure: identical request replays; any other existing closure (v3 or legacy v2) is not eligible.
 SELECT * INTO c FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=v.id;
 IF FOUND THEN
 IF c.request=req THEN
 RETURN jsonb_build_object('contract_version',3,'closure_id',c.id,'invoice_id',v.id,'closure_kind',p_kind,'reservation_released',EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE closure_id=c.id),'outcome','closed','reason',NULL,'replayed',true);
 END IF;
 reason:='already_closed_other';
 ELSIF f IS NOT NULL AND f<>'accept' THEN reason:='fraud';
 ELSIF v.payment_recorded OR EXISTS(SELECT 1 FROM public.checkout_late_payment_events_v2 WHERE invoice_id=v.id)
 OR EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 x WHERE x.invoice_id=v.id AND x.outcome IN ('paid_candidate','needs_review')) THEN reason:='paid_or_review';
 -- Ties are refused too: an equal-time distinct observation makes "latest" ambiguous.
 ELSIF EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 x WHERE x.invoice_id=v.id AND x.id<>obs.id AND (x.request->>'observed_at')::timestamptz>=t) THEN reason:='not_latest';
 ELSE
 want:=CASE p_kind WHEN 'provider_expired' THEN 'expire' WHEN 'provider_cancelled' THEN 'cancel' WHEN 'expired_never_started' THEN 'not_found' END;
 IF obs.outcome<>'unpaid' OR st IS DISTINCT FROM want THEN reason:='status_mismatch'; -- deny never matches any kind
 ELSIF obs.request->'merchant_code' IS DISTINCT FROM bnd->'merchant_code' THEN reason:='status_mismatch'; -- null/foreign merchant never closes
 -- Never-started requires an all-404 history without any provider transaction id (given obs included).
 ELSIF p_kind='expired_never_started' AND (obs.request->'transaction_id' IS DISTINCT FROM 'null'::jsonb OR EXISTS(SELECT 1 FROM public.checkout_midtrans_observations_v2 x WHERE x.invoice_id=v.id AND (x.request->>'transaction_status' IS DISTINCT FROM 'not_found' OR x.request->'transaction_id' IS DISTINCT FROM 'null'::jsonb))) THEN reason:='status_mismatch';
 ELSIF v.expires_at IS NULL OR NOT isfinite(v.expires_at) OR dbnow<v.expires_at+interval '15 minutes' OR t<v.expires_at+interval '15 minutes' THEN reason:='too_early';
 END IF;
 END IF;
 IF reason IS NOT NULL THEN
 RETURN jsonb_build_object('contract_version',3,'closure_id',NULL,'invoice_id',v.id,'closure_kind',p_kind,'reservation_released',false,'outcome','not_eligible','reason',reason,'replayed',false);
 END IF;
 INSERT INTO public.checkout_midtrans_closures_v2(invoice_id,observation_id,request) VALUES(v.id,obs.id,req) RETURNING * INTO c;
 INSERT INTO public.checkout_credit_release_v2(reservation_id,reason,closure_id)
 SELECT r.id,'whole_snap_closed',c.id FROM public.checkout_credit_reservations_v2 r WHERE r.order_id=v.order_id AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_consumption_v2 WHERE reservation_id=r.id) AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 WHERE reservation_id=r.id);
 released:=FOUND;
 UPDATE public.checkout_orders SET status='cancelled',updated_at=clock_timestamp() WHERE id=v.order_id AND status='pending';
 UPDATE public.checkout_intents SET status='cancelled',updated_at=clock_timestamp() WHERE expected_order_id=v.order_id AND status IN ('created','invoice_prepared');
 RETURN jsonb_build_object('contract_version',3,'closure_id',c.id,'invoice_id',v.id,'closure_kind',p_kind,'reservation_released',released,'outcome','closed','reason',NULL,'replayed',false);
END $fn$;
REVOKE ALL ON FUNCTION public.close_midtrans_invoice_v3(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.close_midtrans_invoice_v3(uuid,uuid,text) TO service_role;
-- UNAPPLIED draft (closure Task 2D.1). Requires midtrans-gateway 01..04 applied. Separate migration approval required.
-- Additive, read-only: one new SECURITY DEFINER RPC returning at most 20 invoice IDs. No table/state/trigger/policy
-- changes and no widened table ACL (private closure/receipt ledgers stay ungranted). Selection is NEVER authority:
-- the worker must re-bind each ID via midtrans_invoice_binding_v2, validate its trusted config, and obtain a fresh
-- authenticated inquiry before any settlement/closure RPC decides anything.
-- Context: exact gateway account + merchant + immutable pricing config identity (sandbox v2 SNAP IDR). The account need
-- not be currently active: existing invoices remain reconcilable after deactivation.
-- Rotation: eligible rows ranked by (expires_at,id); output starts at p_slot % eligible_count and wraps, so advancing
-- slots cycle a stable set and a permanently ineligible oldest invoice cannot always occupy the first position.
CREATE FUNCTION public.list_midtrans_reconcile_candidates_v3(p_gateway_account_id uuid,p_config_identity text,p_merchant_code text,p_slot bigint) RETURNS TABLE(invoice_id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE t timestamptz:=statement_timestamp(); -- DB statement clock; caller cannot supply time
BEGIN
 IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
 IF p_gateway_account_id IS NULL OR p_config_identity IS NULL OR p_config_identity!~'^midtrans-sandbox-v2:[0-9a-f]{64}$'
 OR p_merchant_code IS NULL OR p_merchant_code!~'^[A-Za-z0-9_-]+$' OR length(p_merchant_code)>256 OR p_slot IS NULL OR p_slot<0 THEN RAISE EXCEPTION 'Invalid reconciliation context'; END IF;
 RETURN QUERY SELECT x.id FROM (
 SELECT v.id,row_number() OVER (ORDER BY v.expires_at,v.id)-1 AS rk,count(*) OVER () AS n
 FROM public.payment_invoices v
 JOIN public.checkout_gateway_accounts a ON a.id=v.gateway_account_id AND a.provider='midtrans' AND a.environment='sandbox' AND a.merchant_code=v.merchant_code
 JOIN public.checkout_orders o ON o.id=v.order_id AND o.user_id=v.user_id AND o.payment_method='midtrans' AND o.status='pending' AND o.scope_hash=v.scope_hash
 JOIN public.checkout_intents i ON i.id=o.intent_id AND i.expected_order_id=o.id AND i.status='invoice_prepared' AND i.payment_method='midtrans' AND i.environment='sandbox' AND i.channel_code='SNAP'
 AND i.gateway_account_id=v.gateway_account_id AND i.merchant_code=v.merchant_code AND i.scope_hash=v.scope_hash AND i.currency='IDR'
 JOIN public.checkout_pricing_v2 p ON p.order_id=o.id AND p.config_identity=p_config_identity AND p.scope_hash=v.scope_hash
 JOIN public.checkout_midtrans_activation_v2 m ON m.id=p.activation_id AND m.gateway_account_id=v.gateway_account_id AND m.merchant_code=v.merchant_code AND m.config_identity=p.config_identity
 WHERE v.gateway_account_id=p_gateway_account_id AND v.merchant_code=p_merchant_code
 AND v.contract_version=2 AND v.payment_method='midtrans' AND v.environment='sandbox' AND v.channel_code='SNAP' AND v.currency='IDR'
 AND NOT v.payment_recorded AND v.status IN ('prepared','pending','unknown')
 AND v.expires_at IS NOT NULL AND isfinite(v.expires_at) AND v.expires_at<=t-interval '15 minutes'
 AND NOT EXISTS(SELECT 1 FROM public.checkout_midtrans_closures_v2 c WHERE c.invoice_id=v.id)
 AND NOT EXISTS(SELECT 1 FROM public.checkout_late_payment_events_v2 l WHERE l.invoice_id=v.id)
 ) x ORDER BY (x.rk-p_slot%x.n+x.n)%x.n LIMIT 20;
END $fn$;
REVOKE ALL ON FUNCTION public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint) TO service_role;

DO $gate$
DECLARE fn oid;
BEGIN
  FOR fn IN SELECT oid FROM pg_catalog.pg_proc WHERE oid IN (
    'public.close_midtrans_invoice_v3(uuid,uuid,text)'::regprocedure,
    'public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint)'::regprocedure
  ) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=fn AND prosecdef
      AND pg_get_userbyid(proowner)='postgres' AND proconfig @> ARRAY['search_path=""'])
      OR NOT has_function_privilege('service_role',fn,'EXECUTE')
      OR has_function_privilege('anon',fn,'EXECUTE') OR has_function_privilege('authenticated',fn,'EXECUTE')
      OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid=fn AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
      RAISE EXCEPTION 'Midtrans closure migration grant mismatch';
    END IF;
  END LOOP;
END $gate$;
NOTIFY pgrst, 'reload schema';
COMMIT;
