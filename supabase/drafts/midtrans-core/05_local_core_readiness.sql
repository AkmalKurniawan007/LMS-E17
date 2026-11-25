-- LOCAL DUMMY ONLY. Installing this draft does not authorize a provider call.
BEGIN;
DO $$ BEGIN
  IF current_database() !~ '^e17_midtrans_checkout_core_[a-f0-9]{16}$' OR
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-task1-local-dummy' OR
    to_regprocedure('public.apply_midtrans_core_observation_v3(uuid,jsonb)') IS NULL OR
    to_regprocedure('public.admin_get_midtrans_core_history_v3(uuid)') IS NULL OR
    to_regprocedure('public.get_midtrans_core_checkout_v3(uuid)') IS NULL
  THEN RAISE EXCEPTION 'marked Core local target with completed drafts required'; END IF;
END $$;
CREATE FUNCTION public.list_ready_midtrans_core_methods_v3(p_gateway_account_id uuid,p_config_identity text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE methods jsonb;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF current_database() !~ '^e17_midtrans_checkout_core_[a-f0-9]{16}$' OR
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM 'midtrans-task1-local-dummy'
  THEN RETURN '[]'; END IF;
  SELECT COALESCE(jsonb_agg(m.code ORDER BY m.ord),'[]') INTO methods
  FROM public.checkout_gateway_accounts g
  CROSS JOIN (VALUES ('qris',1),('bni_va',2),('gopay',3)) m(code,ord)
  CROSS JOIN LATERAL (
    SELECT a.enabled,a.config_identity,a.approval_expires_at FROM public.checkout_midtrans_core_approval_v3 a
    WHERE a.gateway_account_id=g.id AND a.channel_code=m.code ORDER BY a.created_at DESC,a.id DESC LIMIT 1
  ) last_approval
  WHERE g.id=p_gateway_account_id AND g.provider='midtrans' AND g.environment='sandbox' AND g.is_active AND m.code=ANY(g.allowed_channels)
    AND last_approval.enabled AND last_approval.config_identity=p_config_identity AND last_approval.approval_expires_at>clock_timestamp();
  RETURN methods;
END $$;
REVOKE ALL ON FUNCTION public.list_ready_midtrans_core_methods_v3(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_ready_midtrans_core_methods_v3(uuid,text) TO service_role;
COMMIT;
