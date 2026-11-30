-- Baseline fingerprint AFTER video_access_duration_v1 and BEFORE the per-user draft: catalog shape + payment/grant/expiry/config rows.
CREATE FUNCTION pg_temp.shape() RETURNS text LANGUAGE sql AS $$
  SELECT md5(concat_ws('|',
    (SELECT string_agg(relname || ':' || relkind::text, ',' ORDER BY relname) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','v','S','i')),
    (SELECT string_agg(p.oid::regprocedure::text || md5(p.prosrc), ',' ORDER BY p.oid::regprocedure::text) FROM pg_proc p WHERE pronamespace = 'public'::regnamespace),
    (SELECT string_agg(tgrelid::regclass::text || '.' || tgname || ':' || tgenabled::text, ',' ORDER BY tgrelid::regclass::text, tgname) FROM pg_trigger WHERE NOT tgisinternal),
    (SELECT string_agg(c.relname || ':' || coalesce(c.relacl::text, ''), ',' ORDER BY c.relname) FROM pg_class c WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
       AND relname IN ('module_access_grants','checkout_bundle_grants','video_access_grant_expiry','video_access_duration_config','video_access_duration_errors')),
    (SELECT string_agg(policyname || ':' || tablename, ',' ORDER BY policyname) FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'video_access%')
  )) $$;
SELECT pg_temp.shape() AS fp0 \gset
SELECT md5(coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.module_access_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_bundle_grants t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.payment_invoices t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_orders t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_settlement_events t), '') ||
           coalesce((SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY grant_kind, grant_id) FROM public.video_access_grant_expiry t), '')) AS pre_rows \gset
