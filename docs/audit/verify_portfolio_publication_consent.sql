-- READ-ONLY LOCAL DRAFT: phase 4C-4C1, target e17course-staging PostgreSQL 17+.
-- ONE statement, 20 metadata checks. Design-time target specifications, NOT executed runtime proof.
-- Strictly read-only; zero database mutations.
-- Metadata inspection cannot certify full-body function behavior or historical consent authenticity.
-- Catalog-gated OID privilege checks return FAIL for missing objects/roles without runtime error.
WITH checks(metric_name, passed) AS (
  -- 1. Table portfolio_publication_consents exists with RLS enabled
  SELECT 'consents_table_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.portfolio_publication_consents')
      AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  -- 2. Exact 6 columns, types, nullability, defaults on portfolio_publication_consents
  SELECT 'consents_exact_columns_and_types', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.portfolio_publication_consents')
      AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.portfolio_publication_consents')
      AND attnum > 0 AND NOT attisdropped
    HAVING count(*) = 6
      AND array_agg(attname::text ORDER BY attname::text) = ARRAY[
        'consent_version', 'consented_at', 'owner_opt_in',
        'updated_at', 'user_id', 'withdrawn_at'
      ]::text[]
      AND bool_and(COALESCE(
        attidentity = '' AND attgenerated = '' AND atttypmod = -1 AND (
          CASE attname
            WHEN 'user_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
            WHEN 'owner_opt_in' THEN atttypid = 'pg_catalog.bool'::regtype AND attnotnull
            WHEN 'consented_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'withdrawn_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'consent_version' THEN atttypid = 'pg_catalog.text'::regtype AND NOT attnotnull
            WHEN 'updated_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND attnotnull
            ELSE false END
        ), false))
  )
  UNION ALL
  -- 3. Exact 3 constraints on portfolio_publication_consents (1 PK, 1 validated FK CASCADE MATCH SIMPLE s, 1 CHECK)
  SELECT 'consents_exact_constraints_set', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.portfolio_publication_consents')
      AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 3 AND bool_and(COALESCE(
      convalidated AND NOT condeferrable AND NOT condeferred AND (
        (conname = 'portfolio_publication_consents_pkey' AND contype = 'p'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['user_id']::text[])
        OR (conname = 'portfolio_publication_consents_user_id_fkey' AND contype = 'f'
          AND confrelid = to_regclass('public.users')
          AND confdeltype = 'c' AND confupdtype = 'a' AND confmatchtype = 's'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['user_id']::text[]
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)) = ARRAY['id']::text[])
        OR (conname = 'portfolio_publication_consents_state_check' AND contype = 'c')
      ), false))
    FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.portfolio_publication_consents')
  )
  UNION ALL
  -- 4. Exactly one SELECT policy for authenticated on portfolio_publication_consents
  SELECT 'consents_exact_policy_set', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.portfolio_publication_consents')
      AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      policyname = 'portfolio_publication_consents_select'
      AND cmd = 'SELECT'
      AND roles = ARRAY['authenticated']::name[]
      AND permissive = 'PERMISSIVE'
      AND with_check IS NULL
      AND qual LIKE '%auth.uid() IS NOT NULL%'
      AND qual LIKE '%user_id = auth.uid()%'
      AND qual LIKE '%app_is_admin()%',
      false
    ))
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'portfolio_publication_consents'
  )
  UNION ALL
  -- 5. anon table and column privileges completely revoked on portfolio_publication_consents
  SELECT 'consents_anon_privileges_revoked', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'anon'
    WHERE c.oid = to_regclass('public.portfolio_publication_consents')
      AND NOT has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
  )
  UNION ALL
  -- 6. authenticated has ONLY SELECT privilege on portfolio_publication_consents
  SELECT 'consents_authenticated_select_only', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.portfolio_publication_consents')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND NOT has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES')
  )
  UNION ALL
  -- 7. service_role has SELECT/INSERT/UPDATE/DELETE on portfolio_publication_consents
  SELECT 'consents_service_role_dml_preserved', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'service_role'
    WHERE c.oid = to_regclass('public.portfolio_publication_consents')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND has_table_privilege(r.oid, c.oid, 'INSERT')
      AND has_table_privilege(r.oid, c.oid, 'UPDATE')
      AND has_table_privilege(r.oid, c.oid, 'DELETE')
  )
  UNION ALL
  -- 8. users table RLS enabled, shape preserved (14 cols, id uuid PK, role nullable no default, portfolio_status bool default true)
  SELECT 'users_table_rls_and_shape_preserved', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users')
      AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.users')
      AND attnum > 0 AND NOT attisdropped
    HAVING count(*) = 14
      AND array_agg(attname::text ORDER BY attname::text) = ARRAY[
        'avatar_url', 'bio', 'birth_date', 'created_at', 'domicile',
        'email', 'full_name', 'id', 'institution', 'phone',
        'portfolio_status', 'role', 'tagline', 'username'
      ]::text[]
      AND bool_and(COALESCE(
        attidentity = '' AND attgenerated = '' AND (
          CASE attname
            WHEN 'id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
            WHEN 'role' THEN atttypid = 'public.user_role'::regtype AND NOT attnotnull
            WHEN 'portfolio_status' THEN atttypid = 'pg_catalog.bool'::regtype AND NOT attnotnull
            ELSE true END
        ), false))
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role'
      AND column_default IS NOT NULL
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'portfolio_status'
      AND column_default LIKE '%true%'
  )
  UNION ALL
  -- 9. users baseline 6 policies preserved
  SELECT 'users_exact_policies_preserved', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users')
      AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 6 AND bool_and(COALESCE(
      permissive = 'PERMISSIVE' AND roles = ARRAY['authenticated']::name[] AND (
        (policyname = 'users_delete_admin' AND cmd = 'DELETE' AND with_check IS NULL
          AND qual LIKE '%app_is_admin()%')
        OR (policyname = 'users_insert_own_or_admin' AND cmd = 'INSERT' AND qual IS NULL
          AND with_check LIKE '%app_is_admin()%' AND with_check LIKE '%id = auth.uid()%' AND with_check LIKE '%role IS NULL%')
        OR (policyname = 'users_select_own' AND cmd = 'SELECT' AND with_check IS NULL
          AND qual LIKE '%id = auth.uid()%')
        OR (policyname = 'users_select_staff' AND cmd = 'SELECT' AND with_check IS NULL
          AND qual LIKE '%app_my_role()%' AND qual LIKE '%admin%' AND qual LIKE '%mentor%')
        OR (policyname = 'users_update_admin' AND cmd = 'UPDATE'
          AND qual LIKE '%app_is_admin()%' AND with_check LIKE '%app_is_admin()%')
        OR (policyname = 'users_update_own' AND cmd = 'UPDATE'
          AND qual LIKE '%id = auth.uid()%' AND with_check LIKE '%id = auth.uid()%' AND with_check LIKE '%role IS DISTINCT FROM%')
      ), false))
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users'
  )
  UNION ALL
  -- 10. users dangerous privileges (TRUNCATE, TRIGGER, REFERENCES, MAINTAIN) revoked from anon and authenticated
  SELECT 'users_dangerous_privileges_revoked', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles a ON a.rolname = 'anon' JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.users')
      AND NOT has_table_privilege(a.oid, c.oid, 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
      AND NOT has_any_column_privilege(a.oid, c.oid, 'REFERENCES')
      AND NOT has_table_privilege(u.oid, c.oid, 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')
      AND NOT has_any_column_privilege(u.oid, c.oid, 'REFERENCES')
  )
  UNION ALL
  -- 11. users authenticated DML preserved
  SELECT 'users_authenticated_dml_preserved', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.users')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND has_table_privilege(r.oid, c.oid, 'INSERT')
      AND has_table_privilege(r.oid, c.oid, 'UPDATE')
      AND has_table_privilege(r.oid, c.oid, 'DELETE')
  )
  UNION ALL
  -- 12. users service_role DML preserved
  SELECT 'users_service_role_dml_preserved', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'service_role'
    WHERE c.oid = to_regclass('public.users')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND has_table_privilege(r.oid, c.oid, 'INSERT')
      AND has_table_privilege(r.oid, c.oid, 'UPDATE')
      AND has_table_privilege(r.oid, c.oid, 'DELETE')
  )
  UNION ALL
  -- 13. users triggers: exactly two non-internal triggers (role guard and portfolio moderation guard)
  SELECT 'users_triggers_exact_two_unconditional', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users')
      AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 2 AND bool_and(COALESCE(
      tgtype = 23 AND tgenabled = 'O' AND NOT tgisinternal AND tgconstraint = 0
      AND tgqual IS NULL AND tgattr::text = '' AND tgnargs = 0 AND octet_length(tgargs) = 0
      AND (
        (tgname = 'guard_users_role_trg' AND tgfoid = to_regprocedure('public.guard_users_role()'))
        OR
        (tgname = 'guard_users_portfolio_moderation_trg' AND tgfoid = to_regprocedure('public.guard_users_portfolio_moderation()'))
      ), false))
    FROM pg_trigger WHERE tgrelid = to_regclass('public.users') AND NOT tgisinternal
  )
  UNION ALL
  -- 14. guard_users_portfolio_moderation function hardened (SECDEF, search_path empty, trigger)
  SELECT 'guard_portfolio_moderation_function_hardened', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.guard_users_portfolio_moderation()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND p.pronargs = 0 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND (r.rolsuper OR r.rolbypassrls)
  )
  UNION ALL
  -- 15. guard_users_portfolio_moderation direct execute revoked from anon and authenticated
  SELECT 'guard_portfolio_moderation_execute_revoked', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles a ON a.rolname = 'anon' JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE p.oid = to_regprocedure('public.guard_users_portfolio_moderation()')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
      AND NOT has_function_privilege(u.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  -- 16. set_my_portfolio_publication_opt_in RPC hardened and authenticated EXECUTE only
  SELECT 'set_my_opt_in_rpc_hardened_and_acl', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_roles r ON r.oid = p.proowner
      JOIN pg_roles a ON a.rolname = 'anon' JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE p.oid = to_regprocedure('public.set_my_portfolio_publication_opt_in(boolean)')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.jsonb'::regtype
      AND p.pronargs = 1 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND (r.rolsuper OR r.rolbypassrls)
      AND has_function_privilege(u.oid, p.oid, 'EXECUTE')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  -- 17. set_portfolio_publication_suspension RPC hardened and authenticated EXECUTE only
  SELECT 'set_suspension_rpc_hardened_and_acl', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_roles r ON r.oid = p.proowner
      JOIN pg_roles a ON a.rolname = 'anon' JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE p.oid = to_regprocedure('public.set_portfolio_publication_suspension(uuid,boolean)')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.jsonb'::regtype
      AND p.pronargs = 2 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND (r.rolsuper OR r.rolbypassrls)
      AND has_function_privilege(u.oid, p.oid, 'EXECUTE')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  -- 18. Authority tables and functions have trusted owners with RLS bypass and no browser role ownership/inheritance
  SELECT 'authority_tables_and_functions_trusted_owners', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.portfolio_publication_consents') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_admin()')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.guard_users_role()')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.guard_users_portfolio_moderation()')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.set_my_portfolio_publication_opt_in(boolean)')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.set_portfolio_publication_suspension(uuid,boolean)')
  ) AND (
    SELECT bool_and(COALESCE(r.rolsuper OR r.rolbypassrls, false))
    FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid IN (
      to_regclass('public.users'),
      to_regclass('public.portfolio_publication_consents')
    )
  ) AND (
    SELECT bool_and(COALESCE(r.rolsuper OR r.rolbypassrls, false))
    FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()'),
      to_regprocedure('public.guard_users_portfolio_moderation()'),
      to_regprocedure('public.set_my_portfolio_publication_opt_in(boolean)'),
      to_regprocedure('public.set_portfolio_publication_suspension(uuid,boolean)')
    )
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.users'),
      to_regclass('public.portfolio_publication_consents')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_proc p ON p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()'),
      to_regprocedure('public.guard_users_portfolio_moderation()'),
      to_regprocedure('public.set_my_portfolio_publication_opt_in(boolean)'),
      to_regprocedure('public.set_portfolio_publication_suspension(uuid,boolean)')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, p.proowner, 'MEMBER')
  )
  UNION ALL
  -- 19. service_role has actual RLS bypass authority (rolsuper or rolbypassrls)
  SELECT 'service_role_rls_bypass_authority', EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND (rolsuper OR rolbypassrls)
  )
  UNION ALL
  -- 20. Browser SQL roles (anon, authenticated) do not have rolsuper or rolbypassrls
  SELECT 'browser_sql_roles_not_rls_bypass', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.portfolio_publication_consents') AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 2 AND bool_and(COALESCE(NOT rolsuper AND NOT rolbypassrls, false))
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.users'),
      to_regclass('public.portfolio_publication_consents')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  )
)
SELECT '4C-4C1'::text AS phase, metric_name, true AS expected_value,
  COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
