-- ============================================================================
-- PREFLIGHT METADATA AUDIT: ENROLLMENT & TIER HARDENING (DB-A6)
-- ============================================================================
-- File: docs/audit/ENROLLMENT_TIER_PREFLIGHT_DB_A6.sql
-- Target: Expected Supabase staging database (e17course-staging, PostgreSQL 17)
-- Nature: READ-ONLY system catalog query (pg_catalog.* only; no DDL/DML/state mutation)
-- Result: 1 row, 1 JSONB column named preflight_payload
--
-- PRIVACY, INTEGRITY & SECURITY ASSURANCES:
-- 1. ZERO data-row queries: Never scans application rows (users, enrollments, audit_logs).
-- 2. Scoped catalog whitelist: Gathers only objects relevant to migrations 000005 & 000006:
--    - Tables: public.enrollments, public.users, public.audit_logs
--    - Helper / guard / RPC routines: app_is_admin, app_is_lms_member, guard_users_role,
--      guard_enrollment_mutation, guard_enrollment_tier_required, set_enrollment_tier
--    - Target triggers: guard_users_role_trg, guard_enrollment_mutation_trg,
--      guard_enrollment_tier_required_trg, plus full non-internal trigger inventory
--    - Relevant roles & multi-hop memberships: postgres, service_role, authenticated, anon, supabase_admin
--    - Table, column (tier), routine privileges, and default ACLs (including global defaclnamespace = 0)
-- 3. Fail-closed deparser safety gate: Checks pg_type for any untrusted typoutput or
--    typmodout not in core pg_catalog (OID < 16384, language internal/c). If untrusted types exist,
--    deparsing is aborted (status BLOCKED) and expression fields evaluate to NULL.
-- 4. Reduced content exposure, NOT a guarantee of secret-free metadata:
--    - Routine bodies are hashed (MD5), NOT exported as raw text (prosrc omitted).
--    - Deparsed catalog expressions/names can contain sensitive literals; operator review required.
--    - Trigger argument vector (tgargs) is never extracted.
--    - proconfig is filtered strictly to search_path entries.
-- 5. Target tables/routines/triggers/roles and named enrollment/audit constraints
--    have explicit missing status. Actual columns/indexes/policies are collections;
--    compare their full inventory with the reviewed contract, not counts alone.
-- 6. DRAFT / DO NOT RUN: separate operator authorization/review is still required.
--    NOT approval to execute this query or apply migrations. Operational gates remain external.
-- ============================================================================

WITH RECURSIVE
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
      t.oid AS type_oid,
      t.typname AS type_name,
      tn.nspname AS type_schema,
      t.typoutput AS output_proc_oid,
      t.typmodout AS typmodout_proc_oid,
      (tcp_out.proc_oid IS NULL) AS untrusted_output,
      (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL) AS untrusted_typmodout
    FROM pg_catalog.pg_type t
    JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
    LEFT JOIN trusted_core_procs tcp_out ON tcp_out.proc_oid = t.typoutput
    LEFT JOIN trusted_core_procs tcp_mod ON tcp_mod.proc_oid = t.typmodout
    WHERE tcp_out.proc_oid IS NULL
       OR (t.typmodout != 0 AND tcp_mod.proc_oid IS NULL)
  ),

  type_safety_gate AS (
    SELECT
      (NOT EXISTS (SELECT 1 FROM untrusted_types))
        AND EXISTS (
          SELECT 1 FROM trusted_core_procs
          WHERE proc_oid = pg_catalog.to_regprocedure('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)')
        )
        AND pg_catalog.current_setting('server_version_num')::int >= 170000
        AND pg_catalog.current_setting('server_version_num')::int < 180000 AS preflight_passed,
      COALESCE(
        (SELECT pg_catalog.count(*) FROM untrusted_types),
        0
      ) AS untrusted_types_count,
      COALESCE(
        (SELECT pg_catalog.count(*) FROM pg_catalog.pg_type),
        0
      ) AS total_types_checked
  ),

  meta_info AS (
    SELECT
      'DB-A6'::text AS preflight_version,
      'e17course-staging (operator attestation required)'::text AS expected_target_environment,
      pg_catalog.current_database()::text AS database_name,
      pg_catalog.current_setting('server_version_num')::int AS server_version_num,
      pg_catalog.current_setting('server_version')::text AS server_version,
      pg_catalog.current_setting('search_path')::text AS session_search_path,
      current_user::text AS current_user_name,
      session_user::text AS session_user_name,
      pg_catalog.clock_timestamp() AS captured_at
  ),

  target_tables_spec AS (
    SELECT target_schema, target_table
    FROM (
      VALUES
        ('public', 'enrollments'),
        ('public', 'users'),
        ('public', 'audit_logs')
    ) AS t(target_schema, target_table)
  ),

  tables_metadata AS (
    SELECT
      spec.target_schema,
      spec.target_table,
      CASE
        WHEN c.oid IS NULL THEN 'ABSENT'
        WHEN c.relkind <> 'r' THEN 'UNSUPPORTED_RELKIND'
        ELSE 'PRESENT'
      END AS status,
      c.oid AS relation_oid,
      c.relkind::text AS relation_kind,
      c.relrowsecurity AS row_security_enabled,
      c.relforcerowsecurity AS row_security_forced,
      c.relpersistence::text AS persistence,
      r.rolname AS owner_name
    FROM target_tables_spec spec
    LEFT JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
  ),

  columns_metadata AS (
    SELECT
      spec.target_schema,
      spec.target_table,
      a.attname AS column_name,
      a.attnum AS column_position,
      t.typname AS data_type,
      tn.nspname AS type_schema,
      a.atttypmod AS type_mod,
      a.attnotnull AS not_null,
      a.atthasdef AS default_present,
      CASE
        WHEN a.atthasdef AND ad.adbin IS NOT NULL THEN pg_catalog.md5(ad.adbin::text)
        ELSE NULL
      END AS default_expr_hash,
      a.attidentity::text AS identity_type,
      a.attgenerated::text AS generated_type
    FROM target_tables_spec spec
    JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    JOIN pg_catalog.pg_attribute a
      ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
    LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
  ),

  constraints_metadata AS (
    SELECT
      spec.target_schema,
      spec.target_table,
      con.conname AS constraint_name,
      con.contype::text AS constraint_type,
      con.convalidated AS is_validated,
      con.condeferrable AS is_deferrable,
      con.condeferred AS is_deferred,
      con.conkey AS key_column_positions,
      con.conindid AS supporting_index_oid,
      CASE WHEN con.conbin IS NOT NULL THEN pg_catalog.md5(con.conbin::text)
        ELSE NULL END AS stored_expression_hash,
      ref_ns.nspname AS foreign_table_schema,
      ref_c.relname AS foreign_table_name,
      con.confkey AS foreign_key_column_positions,
      con.confupdtype::text AS foreign_update_action,
      con.confdeltype::text AS foreign_delete_action,
      con.confmatchtype::text AS foreign_match_type,
      con.connoinherit AS no_inherit,
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'ordinal', k.ord, 'local_column', la.attname, 'referenced_column', ra.attname
        ) ORDER BY k.ord)
        FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
        LEFT JOIN pg_catalog.pg_attribute la ON la.attrelid = con.conrelid AND la.attnum = k.attnum
        LEFT JOIN pg_catalog.pg_attribute ra ON ra.attrelid = con.confrelid AND ra.attnum = con.confkey[k.ord::int]
      ) AS column_mapping,
      CASE
        WHEN gate.preflight_passed AND con.conbin IS NOT NULL THEN
          pg_catalog.pg_get_expr(con.conbin, con.conrelid)
        ELSE NULL
      END AS check_expression,
      CASE
        WHEN gate.preflight_passed THEN 'PRESENT'
        ELSE 'BLOCKED'
      END AS deparse_status
    FROM target_tables_spec spec
    CROSS JOIN type_safety_gate gate
    JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    JOIN pg_catalog.pg_constraint con ON con.conrelid = c.oid
    LEFT JOIN pg_catalog.pg_class ref_c ON ref_c.oid = con.confrelid
    LEFT JOIN pg_catalog.pg_namespace ref_ns ON ref_ns.oid = ref_c.relnamespace
  ),

  expected_constraints_metadata AS (
    SELECT spec.table_name, spec.constraint_name, spec.expected_kind,
      CASE WHEN c.oid IS NULL THEN 'ABSENT'
        WHEN c.contype::text <> spec.expected_kind THEN 'UNSUPPORTED_CONSTRAINT_KIND'
        ELSE 'PRESENT' END AS status,
      c.oid AS constraint_oid, c.contype::text AS actual_kind
    FROM (VALUES
      ('enrollments','enrollments_pkey','p'),
      ('enrollments','enrollments_user_id_fkey','f'),
      ('enrollments','enrollments_batch_id_fkey','f'),
      ('enrollments','enrollments_checkout_order_id_fkey','f'),
      ('enrollments','enrollments_user_batch_unique','u'),
      ('enrollments','enrollments_enrollment_source_check','c'),
      ('enrollments','enrollments_verified_tier_check','c'),
      ('audit_logs','audit_logs_pkey','p'),
      ('audit_logs','audit_logs_user_id_fkey','f')
    ) AS spec(table_name, constraint_name, expected_kind)
    LEFT JOIN pg_catalog.pg_constraint c
      ON c.conrelid = pg_catalog.to_regclass('public.' || spec.table_name)
      AND c.conname = spec.constraint_name
  ),

  indexes_metadata AS (
    SELECT
      spec.target_schema,
      spec.target_table,
      idx_c.relname AS index_name,
      i.indisunique AS is_unique,
      i.indisprimary AS is_primary,
      i.indisready AS is_ready,
      i.indisvalid AS is_valid,
      i.indislive AS is_live,
      i.indimmediate AS is_immediate,
      i.indnullsnotdistinct AS nulls_not_distinct,
      i.indkey AS key_column_positions,
      i.indnkeyatts AS num_key_attributes,
      i.indnatts AS num_all_attributes,
      (
        SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'ordinal', k.ord, 'column_position', k.attnum, 'column_name', a.attname,
          'is_key', k.ord <= i.indnkeyatts, 'is_expression', k.attnum = 0
        ) ORDER BY k.ord)
        FROM pg_catalog.unnest(i.indkey::smallint[]) WITH ORDINALITY AS k(attnum, ord)
        LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
      ) AS key_and_include_columns,
      CASE WHEN gate.preflight_passed AND i.indexprs IS NOT NULL THEN
        pg_catalog.pg_get_expr(i.indexprs, i.indrelid) ELSE NULL END AS index_expressions,
      CASE WHEN NOT gate.preflight_passed THEN 'BLOCKED' ELSE 'PRESENT' END AS deparse_status,
      CASE
        WHEN gate.preflight_passed AND i.indpred IS NOT NULL THEN
          pg_catalog.pg_get_expr(i.indpred, i.indrelid)
        ELSE NULL
      END AS partial_predicate
    FROM target_tables_spec spec
    CROSS JOIN type_safety_gate gate
    JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    JOIN pg_catalog.pg_index i ON i.indrelid = c.oid
    JOIN pg_catalog.pg_class idx_c ON idx_c.oid = i.indexrelid
  ),

  policies_metadata AS (
    SELECT
      spec.target_schema,
      spec.target_table,
      pol.polname AS policy_name,
      pol.polcmd::text AS command,
      pol.polpermissive AS is_permissive,
      COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(
            CASE
              WHEN r_oid = 0 THEN 'PUBLIC'
              ELSE COALESCE(r.rolname, r_oid::text)
            END
            ORDER BY r_oid
          )
          FROM pg_catalog.unnest(pol.polroles) AS r_oid
          LEFT JOIN pg_catalog.pg_roles r ON r.oid = r_oid
        ),
        '["PUBLIC"]'::jsonb
      ) AS roles,
      (pol.polqual IS NOT NULL) AS using_expr_present,
      (pol.polwithcheck IS NOT NULL) AS with_check_expr_present,
      CASE
        WHEN gate.preflight_passed AND pol.polqual IS NOT NULL THEN
          pg_catalog.pg_get_expr(pol.polqual, pol.polrelid)
        ELSE NULL
      END AS using_expression,
      CASE
        WHEN gate.preflight_passed AND pol.polwithcheck IS NOT NULL THEN
          pg_catalog.pg_get_expr(pol.polwithcheck, pol.polrelid)
        ELSE NULL
      END AS with_check_expression,
      CASE
        WHEN NOT gate.preflight_passed THEN 'BLOCKED'
        ELSE 'PRESENT'
      END AS deparse_status
    FROM target_tables_spec spec
    CROSS JOIN type_safety_gate gate
    JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    JOIN pg_catalog.pg_policy pol ON pol.polrelid = c.oid
  ),

  target_routines_spec AS (
    SELECT target_schema, target_name, target_signature, target_arg_types
    FROM (
      VALUES
        ('public', 'app_is_admin', 'public.app_is_admin()', '[]'::jsonb),
        ('public', 'app_is_lms_member', 'public.app_is_lms_member()', '[]'::jsonb),
        ('public', 'guard_users_role', 'public.guard_users_role()', '[]'::jsonb),
        ('public', 'guard_enrollment_mutation', 'public.guard_enrollment_mutation()', '[]'::jsonb),
        ('public', 'guard_enrollment_tier_required', 'public.guard_enrollment_tier_required()', '[]'::jsonb),
        ('public', 'set_enrollment_tier', 'public.set_enrollment_tier(uuid,text)', '[{"name":"uuid","schema":"pg_catalog"},{"name":"text","schema":"pg_catalog"}]'::jsonb)
    ) AS r(target_schema, target_name, target_signature, target_arg_types)
  ),

  routines_metadata AS (
    SELECT
      spec.target_schema,
      spec.target_name,
      spec.target_signature,
      CASE
        WHEN p.oid IS NULL THEN 'ABSENT'
        WHEN p.prokind <> 'f' THEN 'UNSUPPORTED_ROUTINE_KIND'
        WHEN p.prosqlbody IS NOT NULL THEN 'UNSUPPORTED_SQL_BODY'
        WHEN l.lanname NOT IN ('sql', 'plpgsql') THEN 'UNSUPPORTED_LANGUAGE'
        ELSE 'PRESENT'
      END AS status,
      p.oid AS routine_oid,
      p.prokind::text AS routine_kind,
      l.lanname AS language_name,
      p.prosecdef AS is_security_definer,
      p.provolatile::text AS volatility,
      p.proisstrict AS is_strict,
      p.proretset AS returns_set,
      p.proleakproof AS is_leakproof,
      p.proparallel::text AS parallel_safety,
      p.pronargdefaults AS num_default_args,
      p.proargnames AS argument_names,
      p.proargmodes AS argument_modes,
      p.proallargtypes AS all_argument_type_oids,
      pg_catalog.cardinality(p.proconfig) AS config_entry_count,
      rt.typname AS return_type_name,
      rtn.nspname AS return_type_schema,
      p.pronargs AS num_args,
      r.rolname AS owner_name,
      COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(cfg ORDER BY cfg)
          FROM pg_catalog.unnest(p.proconfig) AS cfg
          WHERE cfg LIKE 'search_path=%'
        ),
        '[]'::jsonb
      ) AS search_path_config,
      CASE
        WHEN p.oid IS NOT NULL THEN pg_catalog.md5(p.prosrc)
        ELSE NULL
      END AS source_body_hash,
      CASE
        WHEN p.oid IS NOT NULL THEN pg_catalog.length(p.prosrc)
        ELSE NULL
      END AS source_body_char_length
    FROM target_routines_spec spec
    LEFT JOIN pg_catalog.pg_proc p
      ON p.proname = spec.target_name
     AND p.pronamespace = (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = spec.target_schema)
     AND p.oid = pg_catalog.to_regprocedure(spec.target_signature)
     AND p.pronargs = pg_catalog.jsonb_array_length(spec.target_arg_types)
     AND COALESCE(
       (
         SELECT pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'name', at.typname,
             'schema', at_ns.nspname
           )
           ORDER BY u.ord
         )
         FROM pg_catalog.unnest(p.proargtypes::oid[]) WITH ORDINALITY AS u(type_oid, ord)
         JOIN pg_catalog.pg_type at ON at.oid = u.type_oid
         JOIN pg_catalog.pg_namespace at_ns ON at_ns.oid = at.typnamespace
       ),
       '[]'::jsonb
     ) = spec.target_arg_types
    LEFT JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    LEFT JOIN pg_catalog.pg_type rt ON rt.oid = p.prorettype
    LEFT JOIN pg_catalog.pg_namespace rtn ON rtn.oid = rt.typnamespace
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
  ),

  target_triggers_spec AS (
    SELECT target_schema, target_table, target_trigger
    FROM (
      VALUES
        ('public', 'users', 'guard_users_role_trg'),
        ('public', 'enrollments', 'guard_enrollment_mutation_trg'),
        ('public', 'enrollments', 'guard_enrollment_tier_required_trg')
    ) AS trg(target_schema, target_table, target_trigger)
  ),

  expected_triggers_metadata AS (
    SELECT
      spec.target_schema,
      spec.target_table,
      spec.target_trigger,
      CASE
        WHEN tg.oid IS NULL THEN 'ABSENT'
        ELSE 'PRESENT'
      END AS status,
      tg.oid AS trigger_oid,
      tg.tgenabled::text AS enabled_state,
      tg.tgtype::int AS type_bits,
      tg.tgisinternal AS is_internal,
      tg.tgnargs AS num_args,
      fn.nspname AS function_schema,
      p.proname AS function_name,
      (tg.tgqual IS NOT NULL) AS has_when_condition,
      CASE
        WHEN tg.tgqual IS NOT NULL THEN
          pg_catalog.md5(tg.tgqual::text)
        ELSE NULL
      END AS when_condition_hash
    FROM target_triggers_spec spec
    CROSS JOIN type_safety_gate gate
    LEFT JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    LEFT JOIN pg_catalog.pg_trigger tg
      ON tg.tgrelid = c.oid AND tg.tgname = spec.target_trigger
    LEFT JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
    LEFT JOIN pg_catalog.pg_namespace fn ON fn.oid = p.pronamespace
  ),

  full_trigger_inventory AS (
    SELECT
      spec.target_schema,
      spec.target_table,
      tg.tgname AS trigger_name,
      tg.tgenabled::text AS enabled_state,
      tg.tgtype::int AS type_bits,
      tg.tgisinternal AS is_internal,
      tg.tgnargs AS num_args,
      fn.nspname AS function_schema,
      p.proname AS function_name,
      (tg.tgqual IS NOT NULL) AS has_when_condition,
      CASE
        WHEN tg.tgqual IS NOT NULL THEN
          pg_catalog.md5(tg.tgqual::text)
        ELSE NULL
      END AS when_condition_hash
    FROM target_tables_spec spec
    CROSS JOIN type_safety_gate gate
    JOIN pg_catalog.pg_class c
      ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    JOIN pg_catalog.pg_trigger tg
      ON tg.tgrelid = c.oid AND NOT tg.tgisinternal
    LEFT JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
    LEFT JOIN pg_catalog.pg_namespace fn ON fn.oid = p.pronamespace
  ),

  target_roles_spec AS (
    SELECT target_role
    FROM (
      VALUES
        ('postgres'),
        ('service_role'),
        ('authenticated'),
        ('anon'),
        ('supabase_admin')
    ) AS r(target_role)
    UNION
    SELECT current_user::text
  ),

  roles_metadata AS (
    SELECT
      spec.target_role,
      CASE
        WHEN r.oid IS NULL THEN 'ABSENT'
        ELSE 'PRESENT'
      END AS status,
      r.oid AS role_oid,
      r.rolcanlogin AS can_login,
      r.rolsuper AS is_superuser,
      r.rolbypassrls AS can_bypass_rls,
      r.rolinherit AS inherits_privileges,
      r.rolconnlimit AS connection_limit
    FROM target_roles_spec spec
    LEFT JOIN pg_catalog.pg_roles r ON r.rolname = spec.target_role
  ),

  recursive_memberships AS (
    -- Relevant roots only. Edge options are NOT propagated as effective rights.
    SELECT r.oid AS root_oid, r.oid AS role_oid, ARRAY[r.oid] AS path, 0 AS depth
    FROM target_roles_spec spec
    JOIN pg_catalog.pg_roles r ON r.rolname = spec.target_role
    UNION ALL
    SELECT rm.root_oid, m.roleid, rm.path || m.roleid, rm.depth + 1
    FROM recursive_memberships rm
    JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid
    WHERE rm.depth < 10 AND NOT (m.roleid = ANY(rm.path))
  ),

  membership_status AS (
    SELECT 10 AS depth_limit,
      EXISTS (
        SELECT 1 FROM recursive_memberships rm
        JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid
        WHERE rm.depth = 10 AND NOT (m.roleid = ANY(rm.path))
      ) AS traversal_truncated,
      EXISTS (
        SELECT 1 FROM recursive_memberships rm
        JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid
        WHERE m.roleid = ANY(rm.path)
      ) AS cycle_encountered,
      'RAW_RELEVANT_EDGES_NOT_EFFECTIVE_AUTHORIZATION'::text AS interpretation
  ),

  memberships_metadata AS (
    SELECT DISTINCT
      pr.rolname AS parent_role_name, mr.rolname AS member_role_name,
      gr.rolname AS grantor_role_name,
      m.admin_option AS edge_admin_option,
      m.inherit_option AS edge_inherit_option,
      m.set_option AS edge_set_option
    FROM recursive_memberships rm
    JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid
    JOIN pg_catalog.pg_roles pr ON pr.oid = m.roleid
    JOIN pg_catalog.pg_roles mr ON mr.oid = m.member
    LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = m.grantor
  ),

  ancestor_roles_metadata AS (
    SELECT r.oid AS role_oid, r.rolname AS role_name,
      r.rolsuper AS is_superuser, r.rolbypassrls AS can_bypass_rls,
      r.rolinherit AS inherits_privileges, r.rolcanlogin AS can_login
    FROM pg_catalog.pg_roles r
    WHERE r.oid IN (
      SELECT role_oid FROM recursive_memberships
      UNION
      SELECT m.roleid FROM recursive_memberships rm
      JOIN pg_catalog.pg_auth_members m ON m.member = rm.role_oid
    )
  ),

  schemas_metadata AS (
    SELECT spec.schema_name,
      CASE WHEN n.oid IS NULL THEN 'ABSENT' ELSE 'PRESENT' END AS status,
      n.oid AS schema_oid, owner.rolname AS owner_name,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'grantee_oid', a.grantee, 'grantor_oid', a.grantor,
          'privilege_type', a.privilege_type, 'is_grantable', a.is_grantable
        ) ORDER BY a.grantee, a.grantor, a.privilege_type)
        FROM pg_catalog.aclexplode(COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) a
      ), '[]'::jsonb) AS acl,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'role_name', rs.target_role,
          'status', CASE WHEN rr.oid IS NULL THEN 'ROLE_MISSING' WHEN n.oid IS NULL THEN 'SCHEMA_MISSING' ELSE 'PRESENT' END,
          'has_create', CASE WHEN rr.oid IS NOT NULL AND n.oid IS NOT NULL THEN
            pg_catalog.has_schema_privilege(rr.oid, n.oid, 'CREATE') ELSE NULL END,
          'has_usage', CASE WHEN rr.oid IS NOT NULL AND n.oid IS NOT NULL THEN
            pg_catalog.has_schema_privilege(rr.oid, n.oid, 'USAGE') ELSE NULL END
        ) ORDER BY rs.target_role)
        FROM target_roles_spec rs LEFT JOIN pg_catalog.pg_roles rr ON rr.rolname = rs.target_role
      ), '[]'::jsonb) AS effective_privileges
    FROM (VALUES ('public'), ('auth'), ('pg_catalog')) AS spec(schema_name)
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.schema_name
    LEFT JOIN pg_catalog.pg_roles owner ON owner.oid = n.nspowner
  ),

  actual_acls AS (
    SELECT spec.target_schema, spec.target_table AS object_name, 'TABLE'::text AS object_kind,
      NULL::text AS column_name, a.grantee, a.grantor, a.privilege_type, a.is_grantable
    FROM target_tables_spec spec
    JOIN pg_catalog.pg_class c ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) a
    UNION ALL
    SELECT spec.target_schema, spec.target_table, 'COLUMN'::text,
      att.attname::text, a.grantee, a.grantor, a.privilege_type, a.is_grantable
    FROM target_tables_spec spec
    JOIN pg_catalog.pg_class c ON c.oid = pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table)
    JOIN pg_catalog.pg_attribute att ON att.attrelid = c.oid AND att.attnum > 0 AND NOT att.attisdropped
    CROSS JOIN LATERAL pg_catalog.aclexplode(att.attacl) a
    UNION ALL
    SELECT rm.target_schema, rm.target_signature, 'FUNCTION'::text,
      NULL::text, a.grantee, a.grantor, a.privilege_type, a.is_grantable
    FROM routines_metadata rm
    JOIN pg_catalog.pg_proc p ON p.oid = rm.routine_oid
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
  ),

  privileges_metadata AS (
    SELECT
      pg_catalog.jsonb_build_object(
        'table_privileges', COALESCE(
          (
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'table_schema', spec.target_schema,
                'table_name', spec.target_table,
                'role_name', r.target_role,
                'status', CASE
                  WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NULL THEN 'TABLE_MISSING'
                  WHEN pg_catalog.to_regrole(r.target_role) IS NULL THEN 'ROLE_MISSING'
                  ELSE 'PRESENT'
                END,
                'has_select', CASE WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'SELECT') ELSE NULL END,
                'has_insert', CASE WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'INSERT') ELSE NULL END,
                'has_update', CASE WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'UPDATE') ELSE NULL END,
                'has_delete', CASE WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'DELETE') ELSE NULL END,
                'has_truncate', CASE WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'TRUNCATE') ELSE NULL END,
                'has_references', CASE WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'REFERENCES') ELSE NULL END,
                'has_trigger', CASE WHEN pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'TRIGGER') ELSE NULL END,
                'has_maintain', CASE
                  WHEN pg_catalog.current_setting('server_version_num')::int >= 170000 AND pg_catalog.to_regclass(spec.target_schema || '.' || spec.target_table) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL
                  THEN pg_catalog.has_table_privilege(r.target_role, spec.target_schema || '.' || spec.target_table, 'MAINTAIN')
                  ELSE false
                END
              )
              ORDER BY spec.target_schema, spec.target_table, r.target_role
            )
            FROM target_tables_spec spec
            CROSS JOIN target_roles_spec r
          ),
          '[]'::jsonb
        ),
        'column_privileges_tier', COALESCE(
          (
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'table_schema', 'public',
                'table_name', 'enrollments',
                'column_name', 'tier',
                'role_name', r.target_role,
                'status', CASE
                  WHEN pg_catalog.to_regclass('public.enrollments') IS NULL THEN 'TABLE_MISSING'
                  WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = pg_catalog.to_regclass('public.enrollments') AND attname = 'tier' AND NOT attisdropped) THEN 'COLUMN_MISSING'
                  WHEN pg_catalog.to_regrole(r.target_role) IS NULL THEN 'ROLE_MISSING'
                  ELSE 'PRESENT'
                END,
                'has_select', CASE WHEN pg_catalog.to_regclass('public.enrollments') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = pg_catalog.to_regclass('public.enrollments') AND attname = 'tier' AND NOT attisdropped) AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_column_privilege(r.target_role, 'public.enrollments', 'tier', 'SELECT') ELSE NULL END,
                'has_insert', CASE WHEN pg_catalog.to_regclass('public.enrollments') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = pg_catalog.to_regclass('public.enrollments') AND attname = 'tier' AND NOT attisdropped) AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_column_privilege(r.target_role, 'public.enrollments', 'tier', 'INSERT') ELSE NULL END,
                'has_update', CASE WHEN pg_catalog.to_regclass('public.enrollments') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = pg_catalog.to_regclass('public.enrollments') AND attname = 'tier' AND NOT attisdropped) AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_column_privilege(r.target_role, 'public.enrollments', 'tier', 'UPDATE') ELSE NULL END,
                'has_references', CASE WHEN pg_catalog.to_regclass('public.enrollments') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid = pg_catalog.to_regclass('public.enrollments') AND attname = 'tier' AND NOT attisdropped) AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_column_privilege(r.target_role, 'public.enrollments', 'tier', 'REFERENCES') ELSE NULL END
              )
              ORDER BY r.target_role
            )
            FROM target_roles_spec r
          ),
          '[]'::jsonb
        ),
        'routine_privileges', COALESCE(
          (
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'routine_signature', rspec.target_signature,
                'role_name', r.target_role,
                'status', CASE
                  WHEN pg_catalog.to_regprocedure(rspec.target_signature) IS NULL THEN 'ROUTINE_MISSING'
                  WHEN pg_catalog.to_regrole(r.target_role) IS NULL THEN 'ROLE_MISSING'
                  ELSE 'PRESENT'
                END,
                'has_execute', CASE WHEN pg_catalog.to_regprocedure(rspec.target_signature) IS NOT NULL AND pg_catalog.to_regrole(r.target_role) IS NOT NULL THEN pg_catalog.has_function_privilege(r.target_role, pg_catalog.to_regprocedure(rspec.target_signature), 'EXECUTE') ELSE NULL END
              )
              ORDER BY rspec.target_signature, r.target_role
            )
            FROM target_routines_spec rspec
            CROSS JOIN target_roles_spec r
          ),
          '[]'::jsonb
        ),
        'default_acls', COALESCE(
          (
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'defacl_oid', da.oid,
                'schema_name', COALESCE(n.nspname, 'GLOBAL'),
                'owner_role', ro.rolname,
                'object_type', da.defaclobjtype::text,
                'raw_acl', da.defaclacl::text
              )
              ORDER BY COALESCE(n.nspname, 'GLOBAL'), ro.rolname, da.defaclobjtype
            )
            FROM pg_catalog.pg_default_acl da
            LEFT JOIN pg_catalog.pg_namespace n ON n.oid = da.defaclnamespace
            JOIN pg_catalog.pg_roles ro ON ro.oid = da.defaclrole
            WHERE n.nspname = 'public' OR da.defaclnamespace = 0
          ),
          '[]'::jsonb
        )
      ) AS privileges_payload
  )

SELECT
  pg_catalog.jsonb_build_object(
    'meta', (SELECT pg_catalog.to_jsonb(m) FROM meta_info m),
    'type_safety_gate', (SELECT pg_catalog.to_jsonb(g) FROM type_safety_gate g),
    'section_counts', pg_catalog.jsonb_build_object(
      'total_tables_checked', (SELECT pg_catalog.count(*) FROM target_tables_spec),
      'tables_present', (SELECT pg_catalog.count(*) FROM tables_metadata WHERE status = 'PRESENT'),
      'total_columns_checked', (SELECT pg_catalog.count(*) FROM columns_metadata),
      'total_constraints_checked', (SELECT pg_catalog.count(*) FROM constraints_metadata),
      'total_indexes_checked', (SELECT pg_catalog.count(*) FROM indexes_metadata),
      'total_policies_checked', (SELECT pg_catalog.count(*) FROM policies_metadata),
      'target_routines_present', (SELECT pg_catalog.count(*) FROM routines_metadata WHERE status = 'PRESENT'),
      'target_routines_absent', (SELECT pg_catalog.count(*) FROM routines_metadata WHERE status = 'ABSENT'),
      'target_triggers_present', (SELECT pg_catalog.count(*) FROM expected_triggers_metadata WHERE status = 'PRESENT'),
      'target_triggers_absent', (SELECT pg_catalog.count(*) FROM expected_triggers_metadata WHERE status = 'ABSENT'),
      'non_internal_triggers_found', (SELECT pg_catalog.count(*) FROM full_trigger_inventory)
    ),
    'tables', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) ORDER BY t.target_schema, t.target_table) FROM tables_metadata t), '[]'::jsonb),
    'columns', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) ORDER BY c.target_schema, c.target_table, c.column_position) FROM columns_metadata c), '[]'::jsonb),
    'constraints', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(cn) ORDER BY cn.target_schema, cn.target_table, cn.constraint_name) FROM constraints_metadata cn), '[]'::jsonb),
    'expected_constraints', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ec) ORDER BY ec.table_name, ec.constraint_name) FROM expected_constraints_metadata ec), '[]'::jsonb),
    'indexes', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.target_schema, i.target_table, i.index_name) FROM indexes_metadata i), '[]'::jsonb),
    'policies', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) ORDER BY p.target_schema, p.target_table, p.policy_name) FROM policies_metadata p), '[]'::jsonb),
    'routines', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) ORDER BY r.target_schema, r.target_name) FROM routines_metadata r), '[]'::jsonb),
    'expected_triggers', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(tr) ORDER BY tr.target_schema, tr.target_table, tr.target_trigger) FROM expected_triggers_metadata tr), '[]'::jsonb),
    'trigger_inventory', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ti) ORDER BY ti.target_schema, ti.target_table, ti.trigger_name) FROM full_trigger_inventory ti), '[]'::jsonb),
    'roles', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(rl) ORDER BY rl.target_role) FROM roles_metadata rl), '[]'::jsonb),
    'memberships', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(mb) ORDER BY mb.parent_role_name, mb.member_role_name, mb.grantor_role_name) FROM memberships_metadata mb), '[]'::jsonb),
    'membership_status', (SELECT pg_catalog.to_jsonb(ms) FROM membership_status ms),
    'ancestor_roles', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ar) ORDER BY ar.role_name) FROM ancestor_roles_metadata ar), '[]'::jsonb),
    'schemas', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) ORDER BY s.schema_name) FROM schemas_metadata s), '[]'::jsonb),
    'actual_acls', COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a) ORDER BY a.target_schema, a.object_kind, a.object_name, a.column_name, a.grantee, a.grantor, a.privilege_type) FROM actual_acls a), '[]'::jsonb),
    'privileges', (SELECT privileges_payload FROM privileges_metadata)
  ) AS preflight_payload;
