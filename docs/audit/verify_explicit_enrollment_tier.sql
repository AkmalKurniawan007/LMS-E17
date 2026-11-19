-- READ-ONLY DRAFT, DO NOT RUN: phase 4B-1, target e17course-staging, PostgreSQL 17.x.
-- Expected helper spelling follows catalog visibility; no session settings are changed.
-- Target 10 PASS AFTER an independently approved rollout. Not execution instructions.
-- Metadata only: does not prove data backfill history, all consumer access, JWT/RLS,
-- concurrent RPC behavior, or audit rollback. No fixture/data is created here.
-- Includes fail-closed core procedure and type safety gate before constraint/expression evaluation.
-- Avoids hidden information_schema.column_default deparse by querying pg_attribute directly.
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
    SELECT 'tier_nullable_text_without_default', EXISTS (
      SELECT 1 FROM pg_attribute a
      WHERE a.attrelid = to_regclass('public.enrollments')
        AND a.attname = 'tier' AND NOT a.attisdropped
        AND a.atttypid = 'pg_catalog.text'::regtype AND a.atttypmod = -1 AND a.attnum = 11
        AND NOT a.attnotnull AND NOT a.atthasdef
        AND a.attidentity = '' AND a.attgenerated = ''
    )
    UNION ALL
    SELECT 'verified_tier_constraint_present', (
      SELECT
        CASE
          WHEN gate.preflight_passed THEN
            EXISTS (
              SELECT 1 FROM pg_catalog.pg_constraint con
              WHERE con.conrelid = to_regclass('public.enrollments')
                AND con.conname = 'enrollments_verified_tier_check'
                AND con.contype = 'c' AND con.convalidated
                AND NOT con.condeferrable AND NOT con.condeferred AND NOT con.connoinherit
                AND con.conkey = ARRAY[11]::smallint[]
                AND pg_catalog.pg_get_expr(con.conbin, con.conrelid) = '((tier IS NULL) OR (tier = ANY (ARRAY[''expert''::text, ''complete''::text, ''bootcamp''::text])))'
            )
          ELSE false
        END
      FROM type_safety_gate gate
    )
    UNION ALL
    SELECT 'tier_required_trigger_active_and_bound', EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.enrollments')
        AND tgname = 'guard_enrollment_tier_required_trg' AND tgenabled = 'O' AND tgtype = 23
        AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
        AND tgfoid = to_regprocedure('public.guard_enrollment_tier_required()')
    )
    UNION ALL
    SELECT 'tier_required_function_invoker_hardened', EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = to_regprocedure('public.guard_enrollment_tier_required()')
        AND NOT p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype AND p.prokind = 'f'
        AND (p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])
        AND r.rolname = 'postgres'
        AND p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'plpgsql')
        AND p.prosqlbody IS NULL AND p.pronargs = 0 AND p.pronargdefaults = 0
        AND p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames IS NULL
        AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof
        AND p.provolatile = 'v' AND p.proparallel = 'u'
        AND md5(replace(p.prosrc, E'\r\n', E'\n')) = '7e66d86712299558f0e9a4b66ab34137'
    )
    UNION ALL
    SELECT 'tier_trigger_direct_execute_revoked', (
      SELECT
        NOT has_function_privilege(to_regrole('anon')::oid, p.oid, 'EXECUTE')
        AND NOT has_function_privilege(to_regrole('authenticated')::oid, p.oid, 'EXECUTE')
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner)))
          WHERE grantee = 0 AND privilege_type = 'EXECUTE'
        )
      FROM pg_proc p
      WHERE p.oid = to_regprocedure('public.guard_enrollment_tier_required()')
    )
    UNION ALL
    SELECT 'tier_rpc_definer_hardened', EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = to_regprocedure('public.set_enrollment_tier(uuid,text)')
        AND p.prosecdef AND p.prorettype = 'pg_catalog.jsonb'::regtype AND p.prokind = 'f'
        AND (p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])
        AND r.rolname = 'postgres'
        AND p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'plpgsql')
        AND p.prosqlbody IS NULL AND p.pronargs = 2 AND p.pronargdefaults = 0
        AND p.proargtypes[0] = 'pg_catalog.uuid'::regtype AND p.proargtypes[1] = 'pg_catalog.text'::regtype
        AND p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames = ARRAY['p_enrollment_id','p_tier']
        AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof
        AND p.provolatile = 'v' AND p.proparallel = 'u'
        AND md5(replace(p.prosrc, E'\r\n', E'\n')) = 'bf3dc573603ddd86eee1a548ac247b07'
    )
    UNION ALL
    SELECT 'tier_rpc_acl_restricted', (
      SELECT
        NOT has_function_privilege(to_regrole('anon')::oid, p.oid, 'EXECUTE')
        AND NOT EXISTS (
          SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner)))
          WHERE grantee = 0 AND privilege_type = 'EXECUTE'
        )
        AND has_function_privilege(to_regrole('authenticated')::oid, p.oid, 'EXECUTE')
        AND has_function_privilege(to_regrole('service_role')::oid, p.oid, 'EXECUTE')
      FROM pg_proc p
      WHERE p.oid = to_regprocedure('public.set_enrollment_tier(uuid,text)')
    )
    UNION ALL
    SELECT 'mutation_guard_still_active', EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.enrollments')
        AND tgname = 'guard_enrollment_mutation_trg' AND tgenabled = 'O' AND tgtype = 31
        AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
        AND tgfoid = to_regprocedure('public.guard_enrollment_mutation()')
    )
    UNION ALL
    SELECT 'admin_mutation_policies_and_rls_present', (
      SELECT
            policies_valid
            AND EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_roles r ON r.oid = c.relowner
              WHERE c.oid = to_regclass('public.enrollments')
                AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
                AND r.rolname = 'postgres'
            )
      FROM policy_verification
    )
    UNION ALL
    SELECT 'admin_tier_dml_preserved_anon_mutations_revoked', (
      SELECT
        has_column_privilege(to_regrole('authenticated')::oid, a.attrelid, a.attnum, 'INSERT')
        AND has_column_privilege(to_regrole('authenticated')::oid, a.attrelid, a.attnum, 'UPDATE')
        AND NOT has_table_privilege(to_regrole('anon')::oid, a.attrelid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_any_column_privilege(to_regrole('anon')::oid, a.attrelid, 'INSERT,UPDATE,REFERENCES')
        AND NOT has_table_privilege(to_regrole('authenticated')::oid, a.attrelid, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      FROM pg_attribute a
      WHERE a.attrelid = to_regclass('public.enrollments')
        AND a.attname = 'tier'
        AND a.attnum > 0
        AND NOT a.attisdropped
    )
  )
SELECT '4B-1'::text AS phase, metric_name, true AS expected_value,
  COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
