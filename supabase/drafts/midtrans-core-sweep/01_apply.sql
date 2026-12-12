-- Draft only. Run 00_preflight.sql on the target before applying with approval.
BEGIN;
CREATE FUNCTION public.list_midtrans_core_reconcile_candidates_v3(
  p_gateway_account_id uuid, p_config_identity text, p_merchant_code text
) RETURNS TABLE(order_id uuid, invoice_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING ERRCODE = '42501';
  END IF;
  IF p_gateway_account_id IS NULL OR p_config_identity IS NULL
     OR p_config_identity !~ '^midtrans-sandbox-core-v3:[0-9a-f]{64}$'
     OR p_merchant_code IS NULL OR p_merchant_code !~ '^[A-Za-z0-9_-]+$' OR length(p_merchant_code) > 256 THEN
    RAISE EXCEPTION 'Invalid reconciliation context' USING ERRCODE = '22023';
  END IF;
  -- Selection is not settlement authority. Existing charges remain eligible after approval/account deactivation.
  RETURN QUERY
  SELECT v.order_id, v.id
  FROM public.payment_invoices v
  JOIN public.checkout_gateway_accounts g ON g.id = v.gateway_account_id AND g.provider = 'midtrans'
    AND g.environment = v.environment AND g.merchant_code = v.merchant_code
  JOIN public.checkout_orders o ON o.id = v.order_id AND o.user_id = v.user_id AND o.scope_hash = v.scope_hash
    AND o.payment_method = 'midtrans' AND o.status = 'pending'
  JOIN public.checkout_intents i ON i.id = o.intent_id AND i.expected_order_id = o.id AND i.status = 'invoice_prepared'
    AND i.payment_method = 'midtrans' AND i.environment = v.environment AND i.channel_code = v.channel_code
    AND i.gateway_account_id = v.gateway_account_id AND i.merchant_code = v.merchant_code
    AND i.scope_hash = v.scope_hash AND i.currency = v.currency
  JOIN public.checkout_midtrans_core_intent_v3 c ON c.intent_id = i.id
  JOIN public.checkout_midtrans_core_approval_v3 a ON a.id = c.approval_id AND a.gateway_account_id = v.gateway_account_id
    AND a.channel_code = v.channel_code AND a.config_identity = p_config_identity
  JOIN public.checkout_midtrans_core_charge_v3 b ON b.invoice_id = v.id AND b.gateway_account_id = v.gateway_account_id
  WHERE v.gateway_account_id = p_gateway_account_id AND v.merchant_code = p_merchant_code
    AND v.contract_version = 3 AND v.payment_method = 'midtrans' AND v.environment = 'sandbox' AND v.currency = 'IDR'
    AND v.channel_code IN ('qris', 'bni_va', 'gopay') AND v.merchant_order_id = 'mt3_' || v.order_id::text
    AND NOT v.payment_recorded AND v.status IN ('prepared', 'pending', 'unknown')
    AND v.expires_at IS NOT NULL AND isfinite(v.expires_at)
    AND EXISTS (SELECT 1 FROM public.checkout_midtrans_core_events_v3 e
                WHERE e.invoice_id = v.id AND e.event_type = 'invoice_prepared')
  ORDER BY v.created_at, v.id LIMIT 20;
END
$fn$;
ALTER FUNCTION public.list_midtrans_core_reconcile_candidates_v3(uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_midtrans_core_reconcile_candidates_v3(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_midtrans_core_reconcile_candidates_v3(uuid, text, text) TO service_role;
DO $gate$
DECLARE fn oid := 'public.list_midtrans_core_reconcile_candidates_v3(uuid,text,text)'::regprocedure;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid = fn AND prosecdef
                 AND pg_get_userbyid(proowner) = 'postgres' AND proconfig = ARRAY['search_path=""'])
    OR NOT has_function_privilege('service_role', fn, 'EXECUTE')
    OR has_function_privilege('anon', fn, 'EXECUTE') OR has_function_privilege('authenticated', fn, 'EXECUTE')
    OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a
               WHERE p.oid = fn AND a.grantee NOT IN (p.proowner, 'service_role'::regrole)) THEN
    RAISE EXCEPTION 'Core sweep RPC owner or grants mismatch';
  END IF;
END
$gate$;
NOTIFY pgrst, 'reload schema';
COMMIT;
