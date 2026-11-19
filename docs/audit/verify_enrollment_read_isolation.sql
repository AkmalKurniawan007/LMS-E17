-- LOCAL DRAFT, READ-ONLY PostgreSQL 17+: one statement, 12 target metadata checks.
-- NOT run now; no SQL/RLS/JWT/browser evidence. batch_mentors SELECT stays broad.
WITH checks(metric_name, passed) AS (
  SELECT 'enrollment_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments') AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'legacy_select_removed', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'enrollments'
      AND policyname = 'Allow select for authenticated users'
  )
  UNION ALL
  SELECT 'exact_enrollment_policy_set', (
    SELECT count(*) = 4 AND bool_and(roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE' AND (
      (policyname = 'enrollments_scoped_select' AND cmd = 'SELECT')
      OR (policyname = 'enrollments_admin_insert' AND cmd = 'INSERT')
      OR (policyname = 'enrollments_admin_update' AND cmd = 'UPDATE')
      OR (policyname = 'enrollments_admin_delete' AND cmd = 'DELETE')
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'enrollments'
  )
  UNION ALL
  SELECT 'scoped_select_expression', EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'enrollments'
      AND policyname = 'enrollments_scoped_select' AND cmd = 'SELECT' AND with_check IS NULL
      AND replace(replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'),
        'public.app_is_admin', 'app_is_admin'), 'public.app_is_assigned_mentor', 'app_is_assigned_mentor')
        = 'auth.uidISNOTNULLANDuser_id=auth.uidORapp_is_adminORapp_is_assigned_mentorbatch_id'
  )
  UNION ALL
  SELECT 'admin_mutation_expressions_preserved', (
    SELECT count(*) = 3 AND bool_and(
      (cmd = 'INSERT' AND qual IS NULL OR cmd IN ('UPDATE', 'DELETE')
        AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
      AND (cmd = 'DELETE' AND with_check IS NULL OR cmd IN ('INSERT', 'UPDATE')
        AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
    ) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'enrollments' AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
  )
  UNION ALL
  SELECT 'assigned_mentor_helper_hardened_owner_bypasses_rls', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.app_is_assigned_mentor(uuid)')
      AND p.prosecdef AND p.provolatile = 's' AND p.prorettype = 'pg_catalog.bool'::regtype AND l.lanname = 'sql'
      AND (r.rolsuper OR r.rolbypassrls)
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  )
  UNION ALL
  SELECT 'helper_acl_authenticated_service_not_anon', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles a ON a.rolname = 'anon'
      JOIN pg_roles u ON u.rolname = 'authenticated' JOIN pg_roles s ON s.rolname = 'service_role'
    WHERE p.oid = to_regprocedure('public.app_is_assigned_mentor(uuid)')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
      AND has_function_privilege(u.oid, p.oid, 'EXECUTE') AND has_function_privilege(s.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  SELECT 'anon_table_and_column_select_revoked', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles a ON a.rolname = 'anon'
    WHERE c.oid = to_regclass('public.enrollments') AND NOT has_table_privilege(a.oid, c.oid, 'SELECT')
      AND NOT has_any_column_privilege(a.oid, c.oid, 'SELECT')
  )
  UNION ALL
  SELECT 'authenticated_service_select_preserved', (
    SELECT count(*) = 2 AND bool_and(has_table_privilege(r.oid, c.oid, 'SELECT'))
    FROM pg_class c JOIN pg_roles r ON r.rolname IN ('authenticated', 'service_role')
    WHERE c.oid = to_regclass('public.enrollments')
  )
  UNION ALL
  SELECT 'mentor_mutation_guard_active', (
    SELECT count(*) = 1 AND bool_and(COALESCE(tgname = 'guard_batch_mentor_mutation_trg' AND tgtype = 31 AND tgenabled = 'O'
      AND tgfoid = to_regprocedure('public.guard_batch_mentor_mutation()'), false))
    FROM pg_trigger WHERE tgrelid = to_regclass('public.batch_mentors') AND NOT tgisinternal
  )
  UNION ALL
  SELECT 'enrollment_guards_active', (
    SELECT count(*) = 2 AND bool_and(COALESCE(tgenabled = 'O' AND (
      (tgname = 'guard_enrollment_mutation_trg' AND tgtype = 31 AND tgfoid = to_regprocedure('public.guard_enrollment_mutation()'))
      OR (tgname = 'guard_enrollment_tier_required_trg' AND tgtype = 23 AND tgfoid = to_regprocedure('public.guard_enrollment_tier_required()'))
    ), false)) FROM pg_trigger WHERE tgrelid = to_regclass('public.enrollments') AND NOT tgisinternal
  )
  UNION ALL
  SELECT 'browser_roles_not_rls_bypass', (
    SELECT count(*) = 2 AND bool_and(NOT rolsuper AND NOT rolbypassrls)
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r JOIN pg_class c ON c.oid IN (to_regclass('public.enrollments'), to_regclass('public.batch_mentors'))
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  )
)
SELECT '4C-2'::text AS phase, metric_name, true AS expected_value, COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
