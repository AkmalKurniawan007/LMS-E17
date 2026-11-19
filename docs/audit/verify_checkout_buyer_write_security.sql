-- READ-ONLY metadata diagnostic, phase 4A: target e17course-staging.
-- Exactly 9 rows. PostgreSQL 17+ (MAINTAIN privilege).
-- PASS is metadata evidence, not a full REST/JWT/Server Action test.
WITH checks(metric_name, passed) AS (
  SELECT 'checkout_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.checkout_orders') AND relrowsecurity
  )
  UNION ALL
  SELECT 'buyer_insert_policy_removed', NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'checkout_orders'
      AND policyname = 'orders_user_insert'
  )
  UNION ALL
  SELECT 'buyer_update_policy_removed', NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'checkout_orders'
      AND policyname = 'orders_user_update_pending'
  )
  UNION ALL
  SELECT 'anon_direct_mutations_revoked',
    NOT has_table_privilege('anon', to_regclass('public.checkout_orders'), 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    AND NOT has_any_column_privilege('anon', to_regclass('public.checkout_orders'), 'INSERT,UPDATE,REFERENCES')
  UNION ALL
  SELECT 'authenticated_direct_mutations_revoked',
    NOT has_table_privilege('authenticated', to_regclass('public.checkout_orders'), 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    AND NOT has_any_column_privilege('authenticated', to_regclass('public.checkout_orders'), 'INSERT,UPDATE,REFERENCES')
  UNION ALL
  SELECT 'authenticated_select_preserved',
    has_table_privilege('authenticated', to_regclass('public.checkout_orders'), 'SELECT')
  UNION ALL
  SELECT 'service_role_writes_preserved',
    has_table_privilege('service_role', to_regclass('public.checkout_orders'), 'SELECT')
    AND has_table_privilege('service_role', to_regclass('public.checkout_orders'), 'INSERT')
    AND has_table_privilege('service_role', to_regclass('public.checkout_orders'), 'UPDATE')
  UNION ALL
  SELECT 'admin_policy_preserved', EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'checkout_orders'
      AND policyname = 'orders_admin_all' AND cmd = 'ALL'
  )
  UNION ALL
  SELECT 'admin_confirm_rpc_preserved', EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = to_regprocedure('public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone)')
      AND prosecdef
  ) AND has_function_privilege(
    'authenticated', to_regprocedure('public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone)'), 'EXECUTE'
  )
)
SELECT metric_name, true AS expected_value, COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks
ORDER BY metric_name;
