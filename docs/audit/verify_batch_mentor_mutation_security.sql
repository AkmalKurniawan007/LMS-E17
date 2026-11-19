-- READ-ONLY LOCAL DRAFT: phase 4C-1, target e17course-staging PostgreSQL 17+.
-- ONE statement, 13 metadata checks. Not executed evidence or a runtime RLS test.
-- No instructions to run this now. SELECT deliberately remains broad in 4C-1.
-- Catalog-gated OID privilege checks return FAIL for missing objects/roles.
WITH checks(metric_name, passed) AS (
  SELECT 'batch_mentor_table_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.batch_mentors')
      AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'legacy_mutation_policies_removed', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.batch_mentors')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'batch_mentors'
      AND policyname IN ('Allow insert for authenticated users', 'Allow update for authenticated users', 'Allow delete for authenticated users')
  )
  UNION ALL
  SELECT 'exact_policy_set_and_admin_expressions', (
    SELECT count(*) = 4 AND bool_and(
      roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE' AND (
        (policyname = 'Allow select for authenticated users' AND cmd = 'SELECT' AND with_check IS NULL)
        OR (policyname = 'batch_mentors_admin_insert' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'batch_mentors_admin_update' AND cmd = 'UPDATE'
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin'
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'batch_mentors_admin_delete' AND cmd = 'DELETE' AND with_check IS NULL
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
      )
    ) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'batch_mentors'
  )
  UNION ALL
  SELECT 'legacy_select_policy_preserved_not_isolated', EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'batch_mentors'
      AND policyname = 'Allow select for authenticated users' AND cmd = 'SELECT'
      AND permissive = 'PERMISSIVE' AND roles = ARRAY['authenticated']::name[] AND with_check IS NULL
      AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g')
        IN ('app_is_lms_member', 'public.app_is_lms_member')
  )
  UNION ALL
  SELECT 'sole_mutation_trigger_active_and_bound', (
    SELECT count(*) = 1 AND bool_and(tgname = 'guard_batch_mentor_mutation_trg'
      AND tgenabled = 'O' AND tgtype = 31
      AND tgfoid = to_regprocedure('public.guard_batch_mentor_mutation()'))
    FROM pg_trigger WHERE tgrelid = to_regclass('public.batch_mentors') AND NOT tgisinternal
  )
  UNION ALL
  SELECT 'mutation_function_hardened', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_batch_mentor_mutation()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  )
  UNION ALL
  SELECT 'trigger_direct_execute_revoked', EXISTS (
    SELECT 1 FROM pg_proc p
      JOIN pg_roles a ON a.rolname = 'anon' JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE p.oid = to_regprocedure('public.guard_batch_mentor_mutation()')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
      AND NOT has_function_privilege(u.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  SELECT 'anon_direct_mutations_revoked', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'anon'
    WHERE c.oid = to_regclass('public.batch_mentors')
      AND NOT has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES')
  )
  UNION ALL
  SELECT 'authenticated_bypass_privileges_revoked', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.batch_mentors')
      AND NOT has_table_privilege(r.oid, c.oid, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(r.oid, c.oid, 'REFERENCES')
  )
  UNION ALL
  SELECT 'authenticated_admin_dml_preserved', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.batch_mentors')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND has_table_privilege(r.oid, c.oid, 'INSERT')
      AND has_table_privilege(r.oid, c.oid, 'UPDATE')
      AND has_table_privilege(r.oid, c.oid, 'DELETE')
  )
  UNION ALL
  SELECT 'service_role_dml_preserved', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'service_role'
    WHERE c.oid = to_regclass('public.batch_mentors')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND has_table_privilege(r.oid, c.oid, 'INSERT')
      AND has_table_privilege(r.oid, c.oid, 'UPDATE')
      AND has_table_privilege(r.oid, c.oid, 'DELETE')
  )
  UNION ALL
  SELECT 'phase_three_role_guard_prerequisites', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE p.oid = to_regprocedure('public.app_is_admin()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.bool'::regtype
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND has_function_privilege(u.oid, p.oid, 'EXECUTE')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.guard_users_role()')
      AND prosecdef AND prorettype = 'pg_catalog.trigger'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) AND EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.users')
      AND tgname = 'guard_users_role_trg' AND tgtype = 23 AND tgenabled = 'O'
      AND tgfoid = to_regprocedure('public.guard_users_role()')
  )
  UNION ALL
  SELECT 'browser_sql_roles_not_rls_bypass', (
    SELECT count(*) = 2 AND bool_and(NOT rolsuper AND NOT rolbypassrls)
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  )
)
SELECT '4C-1'::text AS phase, metric_name, true AS expected_value,
  COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
