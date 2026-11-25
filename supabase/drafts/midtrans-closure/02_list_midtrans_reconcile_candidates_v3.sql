-- UNAPPLIED draft (closure Task 2D.1). Requires midtrans-gateway 01..04 applied. Separate migration approval required.
-- Additive, read-only: one new SECURITY DEFINER RPC returning at most 20 invoice IDs. No table/state/trigger/policy
-- changes and no widened table ACL (private closure/receipt ledgers stay ungranted). Selection is NEVER authority:
-- the worker must re-bind each ID via midtrans_invoice_binding_v2, validate its trusted config, and obtain a fresh
-- authenticated inquiry before any settlement/closure RPC decides anything.
-- Context: exact gateway account + merchant + immutable pricing config identity (sandbox v2 SNAP IDR). The account need
-- not be currently active: existing invoices remain reconcilable after deactivation.
-- Rotation: eligible rows ranked by (expires_at,id); output starts at p_slot % eligible_count and wraps, so advancing
-- slots cycle a stable set and a permanently ineligible oldest invoice cannot always occupy the first position.
BEGIN;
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
COMMIT;
