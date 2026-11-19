-- READ-ONLY DRAFT, DO NOT RUN: phase 4B-0, target e17course-staging, PostgreSQL 17.x.
-- Expected helper spelling follows catalog visibility; no session settings are changed.
-- Exactly 10 metadata checks; not a full RLS runtime/REST/JWT/application test.
-- Includes fail-closed core procedure and type safety gate before expression evaluation.
-- authenticated DML grants intentionally stay TRUE: admin and students share this
-- SQL role, so the RLS admin boundary + BEFORE trigger distinguish application roles.
-- The broad legacy SELECT policy remains a residual risk; no isolation claim here.
WITH
  trusted_core_procs AS (
    SELECT p.oid AS proc_oid
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid < 16384
      AND n.nspname = 'pg_catalog'
      AND l.lanname IN ('internal', 'c')
  ),

  untrusted_types AS (
    SELECT
      t.oid AS type_oid
    FROM pg_catalog.pg_type t
    LEFT JOIN trusted_core_procs tcp_out ON tcp_out.proc_oid = t.typoutput
    LEFT JOIN trusted_core_procs tcp_mod ON tcp_mod.proc_oid = t.typmodout
    WHERE tcp_out.proc_oid IS NULL
       OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)
  ),

  type_safety_gate AS (
    SELECT
      (NOT EXISTS (SELECT 1 FROM untrusted_types)) AND EXISTS (
        SELECT 1 FROM trusted_core_procs WHERE proc_oid = pg_catalog.to_regprocedure('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)')
      ) AND pg_catalog.current_setting('server_version_num')::int >= 170000
        AND pg_catalog.current_setting('server_version_num')::int < 180000 AS preflight_passed
  ),

  expected_policies(policy_name, command, using_expression, check_expression) AS (
    VALUES
      ('enrollments_admin_insert', 'a', NULL::text,
        CASE WHEN pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_admin()'))
          THEN '((auth.uid() IS NOT NULL) AND app_is_admin())' ELSE '((auth.uid() IS NOT NULL) AND public.app_is_admin())' END),
      ('enrollments_admin_update', 'w',
        CASE WHEN pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_admin()'))
          THEN '((auth.uid() IS NOT NULL) AND app_is_admin())' ELSE '((auth.uid() IS NOT NULL) AND public.app_is_admin())' END,
        CASE WHEN pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_admin()'))
          THEN '((auth.uid() IS NOT NULL) AND app_is_admin())' ELSE '((auth.uid() IS NOT NULL) AND public.app_is_admin())' END),
      ('enrollments_admin_delete', 'd',
        CASE WHEN pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_admin()'))
          THEN '((auth.uid() IS NOT NULL) AND app_is_admin())' ELSE '((auth.uid() IS NOT NULL) AND public.app_is_admin())' END, NULL::text),
      ('Allow select for authenticated users', 'r',
        CASE WHEN pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_lms_member()'))
          THEN 'app_is_lms_member()' ELSE 'public.app_is_lms_member()' END, NULL::text)
  ),

  policy_verification AS (
    SELECT gate.preflight_passed
      AND (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid = to_regclass('public.enrollments')) = 4
      AND NOT EXISTS (
        SELECT 1 FROM expected_policies e
        LEFT JOIN pg_catalog.pg_policy pol
          ON pol.polrelid = to_regclass('public.enrollments') AND pol.polname = e.policy_name
        WHERE (
          pol.oid IS NOT NULL AND pol.polcmd::text = e.command
          AND pol.polroles = ARRAY[to_regrole('authenticated')::oid] AND pol.polpermissive
          AND (CASE WHEN gate.preflight_passed AND pol.oid IS NOT NULL THEN
            pg_catalog.pg_get_expr(pol.polqual, pol.polrelid) ELSE NULL END) IS NOT DISTINCT FROM e.using_expression
          AND (CASE WHEN gate.preflight_passed AND pol.oid IS NOT NULL THEN
            pg_catalog.pg_get_expr(pol.polwithcheck, pol.polrelid) ELSE NULL END) IS NOT DISTINCT FROM e.check_expression
        ) IS NOT TRUE
      ) AS policies_valid
    FROM type_safety_gate gate
  ),

  checks(metric_name, passed) AS (
    SELECT 'enrollment_rls_enabled', EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_roles r ON r.oid = c.relowner
      WHERE c.oid = to_regclass('public.enrollments')
        AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
        AND r.rolname = 'postgres'
    )
    UNION ALL
    SELECT 'legacy_mutation_policies_removed', NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_policy pol
      WHERE pol.polrelid = to_regclass('public.enrollments')
        AND pol.polname IN ('Allow insert for authenticated users', 'Allow update for authenticated users', 'Allow delete for authenticated users')
    )
    UNION ALL
    SELECT 'admin_mutation_policies_present', (
      SELECT policies_valid FROM policy_verification
    )
    UNION ALL
    SELECT 'mutation_trigger_active_and_bound', EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.enrollments')
        AND tgname = 'guard_enrollment_mutation_trg' AND tgenabled = 'O' AND tgtype = 31
        AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
        AND tgfoid = to_regprocedure('public.guard_enrollment_mutation()')
    )
    UNION ALL
    SELECT 'mutation_function_hardened', EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = to_regprocedure('public.guard_enrollment_mutation()')
        AND p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype AND p.prokind = 'f'
        AND (p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])
        AND r.rolname = 'postgres'
        AND p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'plpgsql')
        AND p.prosqlbody IS NULL AND p.pronargs = 0 AND p.pronargdefaults = 0
        AND p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames IS NULL
        AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof
        AND p.provolatile = 'v' AND p.proparallel = 'u'
        AND md5(replace(p.prosrc, E'\r\n', E'\n')) = '39feb36cab3f2aba619ff45e0a9554d8'
    )
    UNION ALL
    SELECT 'trigger_direct_execute_revoked', (
      SELECT
        NOT has_function_privilege(to_regrole('anon')::oid, p.oid, 'EXECUTE')
        AND NOT has_function_privilege(to_regrole('authenticated')::oid, p.oid, 'EXECUTE')
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner)))
          WHERE grantee = 0 AND privilege_type = 'EXECUTE'
        )
      FROM pg_proc p
      WHERE p.oid = to_regprocedure('public.guard_enrollment_mutation()')
    )
    UNION ALL
    SELECT 'anon_direct_mutations_revoked',
      NOT has_table_privilege(to_regrole('anon')::oid, to_regclass('public.enrollments'), 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(to_regrole('anon')::oid, to_regclass('public.enrollments'), 'INSERT,UPDATE,REFERENCES')
    UNION ALL
    SELECT 'authenticated_rls_bypass_privileges_revoked',
      NOT has_table_privilege(to_regrole('authenticated')::oid, to_regclass('public.enrollments'), 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(to_regrole('authenticated')::oid, to_regclass('public.enrollments'), 'REFERENCES')
    UNION ALL
    SELECT 'authenticated_admin_dml_preserved',
      has_table_privilege(to_regrole('authenticated')::oid, to_regclass('public.enrollments'), 'SELECT')
      AND has_table_privilege(to_regrole('authenticated')::oid, to_regclass('public.enrollments'), 'INSERT')
      AND has_table_privilege(to_regrole('authenticated')::oid, to_regclass('public.enrollments'), 'UPDATE')
      AND has_table_privilege(to_regrole('authenticated')::oid, to_regclass('public.enrollments'), 'DELETE')
    UNION ALL
    SELECT 'service_role_dml_preserved',
      has_table_privilege(to_regrole('service_role')::oid, to_regclass('public.enrollments'), 'SELECT')
      AND has_table_privilege(to_regrole('service_role')::oid, to_regclass('public.enrollments'), 'INSERT')
      AND has_table_privilege(to_regrole('service_role')::oid, to_regclass('public.enrollments'), 'UPDATE')
      AND has_table_privilege(to_regrole('service_role')::oid, to_regclass('public.enrollments'), 'DELETE')
  )
SELECT '4B-0'::text AS phase, metric_name, true AS expected_value,
  COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
