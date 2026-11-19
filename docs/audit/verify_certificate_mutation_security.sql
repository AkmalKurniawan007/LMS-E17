-- READ-ONLY LOCAL DRAFT: phase 4C-4A, target e17course-staging PostgreSQL 17+.
-- ONE statement, 18 metadata checks. Design-time target specifications, NOT executed runtime proof.
-- No instructions to run this now. SELECT deliberately remains broad in 4C-4A.
-- Metadata inspection cannot certify full-body function behavior or historical certificate authenticity.
-- Catalog-gated OID privilege checks return FAIL for missing objects/roles.
WITH checks(metric_name, passed) AS (
  SELECT 'certificate_table_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'certificate_exact_columns_and_types', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.certificates')
      AND attnum > 0 AND NOT attisdropped
    HAVING count(*) = 11
      AND array_agg(attname::text ORDER BY attname::text) = ARRAY[
        'certificate_number', 'enrollment_id', 'id', 'issued_at',
        'manual_image_url', 'pdf_url', 'revoked_at', 'revoked_by',
        'revoked_reason', 'status', 'verification_code'
      ]::text[]
      AND bool_and(COALESCE(
        attidentity = '' AND attgenerated = '' AND atttypmod = -1 AND (
          CASE attname
            WHEN 'id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
            WHEN 'enrollment_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull
            WHEN 'certificate_number' THEN atttypid = 'pg_catalog.varchar'::regtype AND attnotnull
            WHEN 'verification_code' THEN atttypid = 'pg_catalog.varchar'::regtype AND attnotnull
            WHEN 'pdf_url' THEN atttypid = 'pg_catalog.text'::regtype AND attnotnull
            WHEN 'issued_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'status' THEN atttypid = 'pg_catalog.varchar'::regtype AND attnotnull
            WHEN 'revoked_reason' THEN atttypid = 'pg_catalog.text'::regtype AND NOT attnotnull
            WHEN 'revoked_by' THEN atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull
            WHEN 'revoked_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'manual_image_url' THEN atttypid = 'pg_catalog.text'::regtype AND NOT attnotnull
            ELSE false END
        ), false))
  )
  UNION ALL
  SELECT 'certificate_exact_constraints_set', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 6 AND bool_and(COALESCE(
      convalidated AND NOT condeferrable AND NOT condeferred AND (
        (conname = 'certificates_pkey' AND contype = 'p'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['id']::text[])
        OR (conname = 'certificates_certificate_number_key' AND contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['certificate_number']::text[])
        OR (conname = 'certificates_enrollment_id_key' AND contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['enrollment_id']::text[])
        OR (conname = 'certificates_verification_code_key' AND contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['verification_code']::text[])
        OR (conname = 'certificates_enrollment_id_fkey' AND contype = 'f'
          AND confrelid = to_regclass('public.enrollments')
          AND confdeltype = 'a' AND confupdtype = 'a' AND confmatchtype = 's'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['enrollment_id']::text[]
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)) = ARRAY['id']::text[])
        OR (conname = 'certificates_revoked_by_fkey' AND contype = 'f'
          AND confrelid = to_regclass('public.users')
          AND confdeltype = 'a' AND confupdtype = 'a' AND confmatchtype = 's'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['revoked_by']::text[]
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)) = ARRAY['id']::text[])
      ), false))
    FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.certificates')
  )
  UNION ALL
  SELECT 'legacy_mutation_policies_removed', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates'
      AND policyname IN (
        'Allow insert for authenticated users',
        'Allow update for authenticated users',
        'Allow delete for authenticated users'
      )
  )
  UNION ALL
  SELECT 'exact_certificate_policy_set_and_admin_expressions', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 4 AND bool_and(COALESCE(
      roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE' AND (
        (policyname = 'Allow select for authenticated users' AND cmd = 'SELECT' AND with_check IS NULL
          AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g') IN ('app_is_lms_member', 'public.app_is_lms_member'))
        OR (policyname = 'certificates_admin_insert' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'certificates_admin_update' AND cmd = 'UPDATE'
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin'
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'certificates_admin_delete' AND cmd = 'DELETE' AND with_check IS NULL
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
      ), false))
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates'
  )
  UNION ALL
  SELECT 'legacy_select_policy_preserved_not_isolated', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates'
      AND policyname = 'Allow select for authenticated users' AND cmd = 'SELECT'
      AND permissive = 'PERMISSIVE' AND roles = ARRAY['authenticated']::name[] AND with_check IS NULL
      AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g')
        IN ('app_is_lms_member', 'public.app_is_lms_member')
  )
  UNION ALL
  SELECT 'sole_mutation_trigger_unconditional_and_bound', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      tgname = 'guard_certificate_mutation_trg' AND tgtype = 31 AND tgenabled = 'O'
      AND NOT tgisinternal AND tgconstraint = 0 AND tgqual IS NULL AND tgattr::text = '' AND tgnargs = 0 AND octet_length(tgargs) = 0
      AND tgfoid = to_regprocedure('public.guard_certificate_mutation()'),
      false
    ))
    FROM pg_trigger WHERE tgrelid = to_regclass('public.certificates') AND NOT tgisinternal
  )
  UNION ALL
  SELECT 'mutation_function_hardened', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_certificate_mutation()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND p.pronargs = 0 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  )
  UNION ALL
  SELECT 'mutation_function_trusted_owner', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.guard_certificate_mutation()')
      AND (r.rolsuper OR r.rolbypassrls)
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_proc p ON p.oid = to_regprocedure('public.guard_certificate_mutation()')
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, p.proowner, 'MEMBER')
  )
  UNION ALL
  SELECT 'trigger_direct_execute_revoked', EXISTS (
    SELECT 1 FROM pg_proc p
      JOIN pg_roles a ON a.rolname = 'anon' JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE p.oid = to_regprocedure('public.guard_certificate_mutation()')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
      AND NOT has_function_privilege(u.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  SELECT 'anon_direct_mutations_revoked', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'anon'
    WHERE c.oid = to_regclass('public.certificates')
      AND NOT has_table_privilege(r.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(r.oid, c.oid, 'INSERT,UPDATE,REFERENCES')
  )
  UNION ALL
  SELECT 'authenticated_bypass_privileges_revoked', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.certificates')
      AND NOT has_table_privilege(r.oid, c.oid, 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      AND NOT has_any_column_privilege(r.oid, c.oid, 'REFERENCES')
  )
  UNION ALL
  SELECT 'authenticated_admin_dml_preserved', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.certificates')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND has_table_privilege(r.oid, c.oid, 'INSERT')
      AND has_table_privilege(r.oid, c.oid, 'UPDATE')
      AND has_table_privilege(r.oid, c.oid, 'DELETE')
  )
  UNION ALL
  SELECT 'service_role_dml_preserved', EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_roles r ON r.rolname = 'service_role'
    WHERE c.oid = to_regclass('public.certificates')
      AND has_table_privilege(r.oid, c.oid, 'SELECT')
      AND has_table_privilege(r.oid, c.oid, 'INSERT')
      AND has_table_privilege(r.oid, c.oid, 'UPDATE')
      AND has_table_privilege(r.oid, c.oid, 'DELETE')
  )
  UNION ALL
  SELECT 'service_role_rls_bypass_authority', EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND (rolsuper OR rolbypassrls)
  )
  UNION ALL
  SELECT 'phase_three_role_guard_prerequisites', EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE p.oid = to_regprocedure('public.app_is_admin()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.bool'::regtype
      AND p.pronargs = 0 AND l.lanname = 'sql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND has_function_privilege(u.oid, p.oid, 'EXECUTE')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_users_role()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND p.pronargs = 0 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  ) AND EXISTS (
    SELECT 1 FROM pg_trigger tg
    WHERE tg.tgrelid = to_regclass('public.users')
      AND tg.tgname = 'guard_users_role_trg' AND tg.tgtype = 23 AND tg.tgenabled = 'O'
      AND NOT tg.tgisinternal AND tg.tgconstraint = 0 AND tg.tgqual IS NULL AND tg.tgattr::text = '' AND tg.tgnargs = 0 AND octet_length(tg.tgargs) = 0
      AND tg.tgfoid = to_regprocedure('public.guard_users_role()')
  )
  UNION ALL
  SELECT 'authority_tables_and_functions_trusted_owners', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_admin()')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.guard_users_role()')
  ) AND EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.guard_certificate_mutation()')
  ) AND (
    SELECT bool_and(COALESCE(r.rolsuper OR r.rolbypassrls, false))
    FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid IN (
      to_regclass('public.certificates'),
      to_regclass('public.enrollments'),
      to_regclass('public.users')
    )
  ) AND (
    SELECT bool_and(COALESCE(r.rolsuper OR r.rolbypassrls, false))
    FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()'),
      to_regprocedure('public.guard_certificate_mutation()')
    )
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.certificates'),
      to_regclass('public.enrollments'),
      to_regclass('public.users')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_proc p ON p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()'),
      to_regprocedure('public.guard_certificate_mutation()')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, p.proowner, 'MEMBER')
  )
  UNION ALL
  SELECT 'browser_sql_roles_not_rls_bypass', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments') AND relkind = 'r' AND relrowsecurity
  ) AND EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users') AND relkind = 'r' AND relrowsecurity
  ) AND (
    SELECT count(*) = 2 AND bool_and(COALESCE(NOT rolsuper AND NOT rolbypassrls, false))
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.certificates'),
      to_regclass('public.enrollments'),
      to_regclass('public.users')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  )
)
SELECT '4C-4A'::text AS phase, metric_name, true AS expected_value,
  COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
