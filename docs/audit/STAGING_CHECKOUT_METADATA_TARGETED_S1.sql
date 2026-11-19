-- ============================================================================
-- AUDIT METADATA TERTARGET STAGING CHECKOUT CONFIRMATION (S1)
-- ============================================================================
-- Berkas: docs/audit/STAGING_CHECKOUT_METADATA_TARGETED_S1.sql
-- Status: REVIEWED SOURCE-ONLY / NOT ENGINE-VALIDATED / NOT APPLY AUTHORITY
-- Sifat: Kueri READ-ONLY murni terhadap katalog sistem pg_catalog.*
-- BUKAN IZIN PENERAPAN (NOT APPLY AUTHORITY) / TIDAK ADA PERUBAHAN DB
-- ============================================================================
-- CAKUPAN SUMBER DAN BATASAN (SOURCE SCOPE & LIMITATIONS):
-- 1. Nol akses terhadap data bisnis atau tabel log operasional (public.*, auth.*, storage.*).
-- 2. HANYA membaca katalog sistem pg_catalog.* (pg_class, pg_attribute, pg_proc, dsb.).
-- 3. Nol eksposisi badan fungsi mentah (raw prosrc): diekstrak HANYA sebagai MD5 LF-normalized.
-- 4. Nol eksposisi nilai bawaan mentah (raw default/adbin): diekstrak HANYA sebagai hash MD5 node tree.
-- 5. Hash node tree (conbin, adbin, indpred, indexprs, polqual, polwithcheck, tgqual, prosqlbody)
--    dihitung langsung dari representasi teks serial internal pg_node_tree tanpa deparsing;
--    ini BUKAN representasi AST yang ternormalisasi LF.
-- 6. Nol pemanggilan fungsi deparser (pg_get_expr, pg_get_triggerdef, pg_get_constraintdef).
-- 7. Konfigurasi fungsi (proconfig) difilter HANYA untuk entri 'search_path=%'.
-- 8. Ekstraksi ACL eksplisit melalui aclexplode(); grantee 0 dipetakan ke PUBLIC;
--    unmapped non-zero grantee dipetakan ke UNKNOWN_GRANTEE_OID_<oid>.
-- 9. Bebas dari fungsi hak istimewa yang memicu galat peran tidak ada (no has_*_privilege).
-- 10. Mencakup metadata izin schema public (USAGE/CREATE) dan peran yang relevan.
-- 11. Kueri READ-ONLY murni pada katalog BUKAN gerbang izin yang ditegakkan server dan
--     TIDAK membuktikan validasi mesin PostgreSQL (NOT ENGINE-VALIDATED).
-- 12. Menghasilkan TEPAT SATU baris dan SATU kolom bertipe JSONB.
-- ============================================================================

WITH
  target_tables_spec AS (
    SELECT schema_name, table_name, is_mandatory
    FROM (VALUES
      ('public', 'users', true),
      ('public', 'enrollments', true),
      ('public', 'checkout_orders', true),
      ('public', 'video_access', true),
      ('public', 'marketing_programs', true),
      ('public', 'batches', true),
      ('public', 'audit_logs', true),
      ('public', 'in_app_notifications', false),
      ('public', 'notifications', false)
    ) AS t(schema_name, table_name, is_mandatory)
  ),

  target_named_functions_spec AS (
    SELECT function_name, is_helper
    FROM (VALUES
      ('confirm_checkout_order', false),
      ('app_is_admin', true),
      ('app_is_lms_member', true),
      ('guard_users_role', true),
      ('guard_enrollment_mutation', true),
      ('guard_enrollment_tier_required', true),
      ('set_enrollment_tier', true)
    ) AS t(function_name, is_helper)
  ),

  system_identity AS (
    SELECT
      pg_catalog.current_database() AS current_database,
      pg_catalog.current_setting('server_version_num')::integer AS server_version_num,
      pg_catalog.clock_timestamp() AS query_timestamp,
      CURRENT_USER AS current_user_name,
      SESSION_USER AS session_user_name
  ),

  roles_metadata AS (
    SELECT
      r.rolname,
      r.rolsuper,
      r.rolinherit,
      r.rolcreaterole,
      r.rolcreatedb,
      r.rolcanlogin,
      r.rolreplication,
      r.rolbypassrls
    FROM pg_catalog.pg_roles r
    WHERE r.rolname IN ('postgres', 'authenticated', 'anon', 'service_role')
       OR r.rolname IN (CURRENT_USER, SESSION_USER)
  ),

  scoped_role_memberships AS (
    SELECT
      mr.rolname AS member_role,
      rr.rolname AS granted_role,
      gr.rolname AS grantor_role,
      pam.admin_option
    FROM pg_catalog.pg_auth_members pam
    JOIN pg_catalog.pg_roles mr ON mr.oid = pam.member
    JOIN pg_catalog.pg_roles rr ON rr.oid = pam.roleid
    LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = pam.grantor
    WHERE mr.rolname IN ('postgres', 'authenticated', 'anon', 'service_role', CURRENT_USER, SESSION_USER)
       OR rr.rolname IN ('postgres', 'authenticated', 'anon', 'service_role', CURRENT_USER, SESSION_USER)
  ),

  schemas_metadata AS (
    SELECT
      n.nspname AS schema_name,
      ro.rolname AS schema_owner,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'grantee', CASE
              WHEN acl.grantee = 0 THEN 'PUBLIC'
              WHEN r.rolname IS NOT NULL THEN r.rolname
              ELSE 'UNKNOWN_GRANTEE_OID_' || acl.grantee::text
            END,
            'grantor', gr.rolname,
            'privilege_type', acl.privilege_type,
            'is_grantable', acl.is_grantable
          ) ORDER BY acl.grantee, acl.privilege_type
        )
        FROM pg_catalog.aclexplode(COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) acl
        LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
        LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = acl.grantor
        WHERE acl.grantee = 0
           OR r.rolname IN ('postgres', 'authenticated', 'anon', 'service_role', CURRENT_USER, SESSION_USER)
      ), '[]'::jsonb) AS schema_grants
    FROM pg_catalog.pg_namespace n
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = n.nspowner
    WHERE n.nspname = 'public'
  ),

  resolved_target_tables AS (
    SELECT
      spec.schema_name,
      spec.table_name,
      spec.is_mandatory,
      c.oid AS table_oid,
      CASE WHEN c.oid IS NULL THEN 'MISSING' ELSE 'PRESENT' END AS status,
      c.relkind,
      ro.rolname AS table_owner,
      c.relrowsecurity AS row_security_enabled,
      c.relforcerowsecurity AS force_row_security
    FROM target_tables_spec spec
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.schema_name
    LEFT JOIN pg_catalog.pg_class c ON c.relname = spec.table_name
                                  AND c.relnamespace = n.oid
                                  AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = c.relowner
  ),

  columns_metadata AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      a.attname AS column_name,
      a.attnum AS column_position,
      tn.nspname AS type_schema,
      t.typname AS type_name,
      a.atttypmod AS type_modifier,
      a.attnotnull AS is_not_null,
      a.atthasdef AS has_default,
      a.attidentity AS identity_type,
      a.attgenerated AS generated_type,
      CASE
        WHEN ad.adbin IS NOT NULL THEN pg_catalog.md5(ad.adbin::text)
        ELSE NULL
      END AS default_tree_hash
    FROM resolved_target_tables tbl
    JOIN pg_catalog.pg_attribute a ON a.attrelid = tbl.table_oid
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
    LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attnum > 0 AND NOT a.attisdropped
  ),

  constraints_metadata AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      c.conname AS constraint_name,
      c.contype AS constraint_type,
      ARRAY(
        SELECT a.attname::text
        FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY k(num, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num
        ORDER BY k.ord
      ) AS constraint_columns,
      CASE
        WHEN c.contype = 'f' THEN rns.nspname || '.' || rc.relname
        ELSE NULL
      END AS referenced_table,
      CASE
        WHEN c.contype = 'f' THEN ARRAY(
          SELECT ra.attname::text
          FROM pg_catalog.unnest(c.confkey) WITH ORDINALITY k(num, ord)
          JOIN pg_catalog.pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = k.num
          ORDER BY k.ord
        )
        ELSE NULL
      END AS referenced_columns,
      c.confupdtype AS update_action,
      c.confdeltype AS delete_action,
      c.confmatchtype AS match_type,
      c.condeferrable AS is_deferrable,
      c.condeferred AS is_deferred,
      c.convalidated AS is_validated,
      c.connoinherit AS is_no_inherit,
      CASE
        WHEN c.conbin IS NOT NULL THEN pg_catalog.md5(c.conbin::text)
        ELSE NULL
      END AS expr_tree_hash
    FROM resolved_target_tables tbl
    JOIN pg_catalog.pg_constraint c ON c.conrelid = tbl.table_oid
    LEFT JOIN pg_catalog.pg_class rc ON rc.oid = c.confrelid
    LEFT JOIN pg_catalog.pg_namespace rns ON rns.oid = rc.relnamespace
  ),

  indexes_metadata AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      ic.relname AS index_name,
      i.indisunique AS is_unique,
      i.indisprimary AS is_primary,
      i.indisvalid AS is_valid,
      i.indisready AS is_ready,
      i.indislive AS is_live,
      i.indimmediate AS is_immediate,
      i.indnatts AS total_attributes,
      i.indnkeyatts AS key_attributes,
      ARRAY(
        SELECT k::smallint
        FROM pg_catalog.unnest(i.indkey::smallint[]) k
      ) AS key_positions,
      ARRAY(
        SELECT CASE
          WHEN k.num = 0 THEN '<expression>'
          ELSE COALESCE(a.attname::text, '<attnum:' || k.num::text || '>')
        END
        FROM pg_catalog.unnest(i.indkey::smallint[]) WITH ORDINALITY k(num, ord)
        LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = tbl.table_oid AND a.attnum = k.num
        ORDER BY k.ord
      ) AS indexed_columns,
      CASE
        WHEN i.indpred IS NOT NULL THEN pg_catalog.md5(i.indpred::text)
        ELSE NULL
      END AS predicate_tree_hash,
      CASE
        WHEN i.indexprs IS NOT NULL THEN pg_catalog.md5(i.indexprs::text)
        ELSE NULL
      END AS exprs_tree_hash
    FROM resolved_target_tables tbl
    JOIN pg_catalog.pg_index i ON i.indrelid = tbl.table_oid
    JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
  ),

  policies_metadata AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      pol.polname AS policy_name,
      pol.polcmd AS command,
      pol.polpermissive AS is_permissive,
      ARRAY(
        SELECT CASE
          WHEN rol_oid = 0 THEN 'PUBLIC'
          WHEN r.rolname IS NOT NULL THEN r.rolname
          ELSE 'UNKNOWN_ROLE_OID_' || rol_oid::text
        END
        FROM pg_catalog.unnest(pol.polroles) AS rol_oid
        LEFT JOIN pg_catalog.pg_roles r ON r.oid = rol_oid
      ) AS roles,
      (pol.polqual IS NOT NULL) AS has_using_qual,
      CASE
        WHEN pol.polqual IS NOT NULL THEN pg_catalog.md5(pol.polqual::text)
        ELSE NULL
      END AS using_qual_tree_hash,
      (pol.polwithcheck IS NOT NULL) AS has_with_check,
      CASE
        WHEN pol.polwithcheck IS NOT NULL THEN pg_catalog.md5(pol.polwithcheck::text)
        ELSE NULL
      END AS with_check_tree_hash
    FROM resolved_target_tables tbl
    JOIN pg_catalog.pg_policy pol ON pol.polrelid = tbl.table_oid
  ),

  triggers_metadata AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      tr.tgname AS trigger_name,
      tr.tgenabled AS enabled_flag,
      tr.tgtype AS trigger_type,
      tr.tgisinternal AS is_internal,
      fn_ns.nspname AS function_schema,
      p.proname AS function_name,
      tr.tgfoid AS function_oid,
      tr.tgnargs AS num_args,
      pg_catalog.octet_length(tr.tgargs) AS args_length,
      CASE
        WHEN tr.tgqual IS NOT NULL THEN pg_catalog.md5(tr.tgqual::text)
        ELSE NULL
      END AS when_tree_hash
    FROM resolved_target_tables tbl
    JOIN pg_catalog.pg_trigger tr ON tr.tgrelid = tbl.table_oid
    LEFT JOIN pg_catalog.pg_proc p ON p.oid = tr.tgfoid
    LEFT JOIN pg_catalog.pg_namespace fn_ns ON fn_ns.oid = p.pronamespace
    WHERE NOT tr.tgisinternal
  ),

  table_grants_metadata AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      CASE
        WHEN acl.grantee = 0 THEN 'PUBLIC'
        WHEN r.rolname IS NOT NULL THEN r.rolname
        ELSE 'UNKNOWN_GRANTEE_OID_' || acl.grantee::text
      END AS grantee,
      gr.rolname AS grantor,
      acl.privilege_type,
      acl.is_grantable
    FROM resolved_target_tables tbl
    JOIN pg_catalog.pg_class c ON c.oid = tbl.table_oid
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))) acl
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
    LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = acl.grantor
    WHERE (acl.grantee = 0 OR r.rolname IN ('postgres', 'authenticated', 'anon', 'service_role', CURRENT_USER, SESSION_USER))
  ),

  column_grants_metadata AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      a.attname AS column_name,
      CASE
        WHEN acl.grantee = 0 THEN 'PUBLIC'
        WHEN r.rolname IS NOT NULL THEN r.rolname
        ELSE 'UNKNOWN_GRANTEE_OID_' || acl.grantee::text
      END AS grantee,
      gr.rolname AS grantor,
      acl.privilege_type,
      acl.is_grantable
    FROM resolved_target_tables tbl
    JOIN pg_catalog.pg_attribute a ON a.attrelid = tbl.table_oid AND a.attnum > 0 AND NOT a.attisdropped
    CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) acl
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
    LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = acl.grantor
    WHERE a.attacl IS NOT NULL
      AND (acl.grantee = 0 OR r.rolname IN ('postgres', 'authenticated', 'anon', 'service_role', CURRENT_USER, SESSION_USER))
  ),

  functions_candidate AS (
    SELECT
      p.oid AS routine_oid,
      n.nspname AS schema_name,
      p.proname AS routine_name,
      p.prokind AS routine_kind,
      (p.prokind = 'f') AS is_ordinary_function,
      l.lanname AS language_name,
      ro.rolname AS routine_owner,
      p.prosecdef AS is_security_definer,
      p.provolatile AS volatility,
      p.proparallel AS parallel_safety,
      p.proisstrict AS is_strict,
      p.proleakproof AS is_leakproof,
      p.proretset AS returns_set,
      rtn.nspname AS return_type_schema,
      rt.typname AS return_type_name,
      p.prorettype AS return_type_oid,
      p.pronargs AS num_args,
      p.pronargdefaults AS default_count,
      (p.proargdefaults IS NOT NULL) AS has_defaults,
      CASE
        WHEN p.proargdefaults IS NOT NULL THEN pg_catalog.md5(p.proargdefaults::text)
        ELSE NULL
      END AS defaults_tree_hash,
      CASE
        WHEN p.proconfig IS NULL THEN NULL
        ELSE (
          SELECT pg_catalog.jsonb_agg(cfg)
          FROM pg_catalog.unnest(p.proconfig) AS cfg
          WHERE cfg LIKE 'search_path=%'
        )
      END AS safe_search_path_config,
      CASE
        WHEN p.prosqlbody IS NOT NULL THEN 'sql_standard_body'
        WHEN l.lanname IN ('c', 'internal') THEN 'internal_symbol'
        WHEN p.prosrc IS NOT NULL THEN 'source_text'
        ELSE 'none'
      END AS body_kind,
      CASE
        WHEN p.prosqlbody IS NOT NULL THEN pg_catalog.md5(p.prosqlbody::text)
        ELSE NULL
      END AS body_sql_standard_tree_hash,
      CASE
        WHEN p.prosrc IS NOT NULL THEN pg_catalog.length(pg_catalog.replace(p.prosrc, E'\r\n', E'\n'))
        ELSE NULL
      END AS body_source_char_length,
      CASE
        WHEN p.prosrc IS NOT NULL THEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n'))
        ELSE NULL
      END AS body_source_md5_normalized_lf,
      CASE
        WHEN p.proallargtypes IS NOT NULL THEN (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'position', k.ord,
              'name', CASE WHEN p.proargnames IS NOT NULL AND pg_catalog.cardinality(p.proargnames) >= k.ord THEN p.proargnames[k.ord] ELSE NULL END,
              'mode', CASE WHEN p.proargmodes IS NOT NULL AND pg_catalog.cardinality(p.proargmodes) >= k.ord THEN p.proargmodes[k.ord]::text ELSE 'i' END,
              'type_oid', k.type_oid,
              'type_name', at.typname,
              'type_schema', at_ns.nspname
            ) ORDER BY k.ord
          )
          FROM pg_catalog.unnest(p.proallargtypes) WITH ORDINALITY k(type_oid, ord)
          LEFT JOIN pg_catalog.pg_type at ON at.oid = k.type_oid
          LEFT JOIN pg_catalog.pg_namespace at_ns ON at_ns.oid = at.typnamespace
        )
        ELSE (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'position', k.ord,
              'name', CASE WHEN p.proargnames IS NOT NULL AND pg_catalog.cardinality(p.proargnames) >= k.ord THEN p.proargnames[k.ord] ELSE NULL END,
              'mode', 'i',
              'type_oid', k.type_oid,
              'type_name', at.typname,
              'type_schema', at_ns.nspname
            ) ORDER BY k.ord
          )
          FROM pg_catalog.unnest(p.proargtypes) WITH ORDINALITY k(type_oid, ord)
          LEFT JOIN pg_catalog.pg_type at ON at.oid = k.type_oid
          LEFT JOIN pg_catalog.pg_namespace at_ns ON at_ns.oid = at.typnamespace
        )
      END AS arguments,
      CASE
        WHEN p.proname = 'confirm_checkout_order' THEN
          CASE
            WHEN p.pronargs = 4 AND pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '49c0ccb178533a17b779dc1d83904453'
              THEN 'SIGNATURE_4ARG_BODY_MATCHES_BASELINE'
            WHEN p.pronargs = 4 AND pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '1500f3ee0b2fa934ff4e320d651040ff'
              THEN 'SIGNATURE_4ARG_BODY_MATCHES_FIX15'
            WHEN p.pronargs = 3 AND pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = 'f0130878b58eed0d0d6fdba51b127611'
              THEN 'SIGNATURE_3ARG_BODY_MATCHES_20261013'
            WHEN p.pronargs = 3 AND pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '4613eb8c90b7ae59c2cec5d63e806d30'
              THEN 'SIGNATURE_3ARG_BODY_MATCHES_20261001'
            WHEN p.pronargs = 4 AND pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) IS NOT NULL
              THEN 'SIGNATURE_4ARG_UNKNOWN_BODY'
            WHEN p.pronargs = 3 AND pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) IS NOT NULL
              THEN 'SIGNATURE_3ARG_UNKNOWN_BODY'
            ELSE 'NO_HISTORICAL_REFERENCE_BODY_MATCH'
          END
        WHEN p.proname = 'app_is_admin' THEN
          CASE
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '900fe66c6d1834ba4e84da55a3222be8' THEN 'BODY_MATCHES_DB_A6_HELPER'
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '80c103f90599f2e8b4f6054e619a57fd' THEN 'BODY_MATCHES_BASELINE_HELPER'
            ELSE 'NO_HISTORICAL_REFERENCE_BODY_MATCH'
          END
        WHEN p.proname = 'guard_users_role' THEN
          CASE
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '5e1260acb32cdf73ae48e85d861fe128' THEN 'BODY_MATCHES_DB_A6_HELPER'
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = 'daada6c5e5dd856ae387526659222ab5' THEN 'BODY_MATCHES_BASELINE_HELPER'
            ELSE 'NO_HISTORICAL_REFERENCE_BODY_MATCH'
          END
        WHEN p.proname = 'app_is_lms_member' THEN
          CASE
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '3b462c87841b2383f20155b8fbe0bddb' THEN 'BODY_MATCHES_DB_A6_HELPER'
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '97cd582ca234b84a091ad691bcbaeecf' THEN 'BODY_MATCHES_BASELINE_HELPER'
            ELSE 'NO_HISTORICAL_REFERENCE_BODY_MATCH'
          END
        WHEN p.proname = 'guard_enrollment_mutation' THEN
          CASE
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '39feb36cab3f2aba619ff45e0a9554d8' THEN 'BODY_MATCHES_DRAFT5_GUARD'
            ELSE 'NO_HISTORICAL_REFERENCE_BODY_MATCH'
          END
        WHEN p.proname = 'guard_enrollment_tier_required' THEN
          CASE
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = '7e66d86712299558f0e9a4b66ab34137' THEN 'BODY_MATCHES_DRAFT6_GUARD'
            ELSE 'NO_HISTORICAL_REFERENCE_BODY_MATCH'
          END
        WHEN p.proname = 'set_enrollment_tier' THEN
          CASE
            WHEN pg_catalog.md5(pg_catalog.replace(p.prosrc, E'\r\n', E'\n')) = 'bf3dc573603ddd86eee1a548ac247b07' THEN 'BODY_MATCHES_DRAFT6_RPC'
            ELSE 'NO_HISTORICAL_REFERENCE_BODY_MATCH'
          END
        ELSE 'NOT_ANALYSED'
      END AS fingerprint_match
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    JOIN pg_catalog.pg_roles ro ON ro.oid = p.proowner
    JOIN pg_catalog.pg_type rt ON rt.oid = p.prorettype
    JOIN pg_catalog.pg_namespace rtn ON rtn.oid = rt.typnamespace
    WHERE n.nspname = 'public'
      AND (
        p.proname = 'confirm_checkout_order'
        OR p.proname IN (
          'app_is_admin',
          'app_is_lms_member',
          'guard_users_role',
          'guard_enrollment_mutation',
          'guard_enrollment_tier_required',
          'set_enrollment_tier'
        )
      )
  ),

  function_grants_metadata AS (
    SELECT
      fn.routine_oid,
      fn.schema_name,
      fn.routine_name,
      CASE
        WHEN acl.grantee = 0 THEN 'PUBLIC'
        WHEN r.rolname IS NOT NULL THEN r.rolname
        ELSE 'UNKNOWN_GRANTEE_OID_' || acl.grantee::text
      END AS grantee,
      gr.rolname AS grantor,
      acl.privilege_type,
      acl.is_grantable
    FROM functions_candidate fn
    JOIN pg_catalog.pg_proc p ON p.oid = fn.routine_oid
    CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) acl
    LEFT JOIN pg_catalog.pg_roles r ON r.oid = acl.grantee
    LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = acl.grantor
    WHERE (acl.grantee = 0 OR r.rolname IN ('postgres', 'authenticated', 'anon', 'service_role', CURRENT_USER, SESSION_USER))
  ),

  named_functions_status AS (
    SELECT
      spec.function_name,
      spec.is_helper,
      CASE
        WHEN EXISTS (SELECT 1 FROM functions_candidate fn WHERE fn.routine_name = spec.function_name) THEN 'PRESENT'
        ELSE 'MISSING'
      END AS status,
      (
        SELECT pg_catalog.count(*)::integer
        FROM functions_candidate fn
        WHERE fn.routine_name = spec.function_name
      ) AS overload_count
    FROM target_named_functions_spec spec
  ),

  assembled_tables AS (
    SELECT
      tbl.schema_name,
      tbl.table_name,
      tbl.is_mandatory,
      tbl.status,
      tbl.relkind,
      tbl.table_owner,
      tbl.row_security_enabled,
      tbl.force_row_security,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'name', col.column_name,
            'position', col.column_position,
            'type_schema', col.type_schema,
            'type_name', col.type_name,
            'typmod', col.type_modifier,
            'not_null', col.is_not_null,
            'has_default', col.has_default,
            'identity', col.identity_type,
            'generated', col.generated_type,
            'default_hash', col.default_tree_hash
          ) ORDER BY col.column_position
        )
        FROM columns_metadata col
        WHERE col.schema_name = tbl.schema_name AND col.table_name = tbl.table_name
      ), '[]'::jsonb) AS columns,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'name', cst.constraint_name,
            'type', cst.constraint_type,
            'columns', cst.constraint_columns,
            'referenced_table', cst.referenced_table,
            'referenced_columns', cst.referenced_columns,
            'update_action', cst.update_action,
            'delete_action', cst.delete_action,
            'match_type', cst.match_type,
            'deferrable', cst.is_deferrable,
            'deferred', cst.is_deferred,
            'validated', cst.is_validated,
            'no_inherit', cst.is_no_inherit,
            'expr_tree_hash', cst.expr_tree_hash
          ) ORDER BY cst.constraint_name
        )
        FROM constraints_metadata cst
        WHERE cst.schema_name = tbl.schema_name AND cst.table_name = tbl.table_name
      ), '[]'::jsonb) AS constraints,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'name', idx.index_name,
            'is_unique', idx.is_unique,
            'is_primary', idx.is_primary,
            'is_valid', idx.is_valid,
            'is_ready', idx.is_ready,
            'is_live', idx.is_live,
            'is_immediate', idx.is_immediate,
            'total_attributes', idx.total_attributes,
            'key_attributes', idx.key_attributes,
            'key_positions', idx.key_positions,
            'indexed_columns', idx.indexed_columns,
            'predicate_tree_hash', idx.predicate_tree_hash,
            'exprs_tree_hash', idx.exprs_tree_hash
          ) ORDER BY idx.index_name
        )
        FROM indexes_metadata idx
        WHERE idx.schema_name = tbl.schema_name AND idx.table_name = tbl.table_name
      ), '[]'::jsonb) AS indexes,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'name', pol.policy_name,
            'command', pol.command,
            'is_permissive', pol.is_permissive,
            'roles', pol.roles,
            'has_using_qual', pol.has_using_qual,
            'using_qual_tree_hash', pol.using_qual_tree_hash,
            'has_with_check', pol.has_with_check,
            'with_check_tree_hash', pol.with_check_tree_hash
          ) ORDER BY pol.policy_name
        )
        FROM policies_metadata pol
        WHERE pol.schema_name = tbl.schema_name AND pol.table_name = tbl.table_name
      ), '[]'::jsonb) AS policies,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'name', trg.trigger_name,
            'enabled', trg.enabled_flag,
            'type', trg.trigger_type,
            'is_internal', trg.is_internal,
            'function_schema', trg.function_schema,
            'function_name', trg.function_name,
            'function_oid', trg.function_oid,
            'num_args', trg.num_args,
            'args_length', trg.args_length,
            'when_tree_hash', trg.when_tree_hash
          ) ORDER BY trg.trigger_name
        )
        FROM triggers_metadata trg
        WHERE trg.schema_name = tbl.schema_name AND trg.table_name = tbl.table_name
      ), '[]'::jsonb) AS triggers,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'grantee', tg.grantee,
            'grantor', tg.grantor,
            'privilege_type', tg.privilege_type,
            'is_grantable', tg.is_grantable
          ) ORDER BY tg.grantee, tg.privilege_type
        )
        FROM table_grants_metadata tg
        WHERE tg.schema_name = tbl.schema_name AND tg.table_name = tbl.table_name
      ), '[]'::jsonb) AS table_grants,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'column_name', cg.column_name,
            'grantee', cg.grantee,
            'grantor', cg.grantor,
            'privilege_type', cg.privilege_type,
            'is_grantable', cg.is_grantable
          ) ORDER BY cg.column_name, cg.grantee, cg.privilege_type
        )
        FROM column_grants_metadata cg
        WHERE cg.schema_name = tbl.schema_name AND cg.table_name = tbl.table_name
      ), '[]'::jsonb) AS column_grants
    FROM resolved_target_tables tbl
  ),

  assembled_functions AS (
    SELECT
      fn.schema_name,
      fn.routine_name,
      fn.routine_oid,
      fn.routine_kind,
      fn.is_ordinary_function,
      fn.language_name,
      fn.routine_owner,
      fn.is_security_definer,
      fn.volatility,
      fn.parallel_safety,
      fn.is_strict,
      fn.is_leakproof,
      fn.returns_set,
      fn.return_type_schema,
      fn.return_type_name,
      fn.return_type_oid,
      fn.num_args,
      fn.arguments,
      fn.default_count,
      fn.has_defaults,
      fn.defaults_tree_hash,
      fn.safe_search_path_config,
      fn.body_kind,
      fn.body_sql_standard_tree_hash,
      fn.body_source_char_length,
      fn.body_source_md5_normalized_lf,
      fn.fingerprint_match,
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'grantee', fg.grantee,
            'grantor', fg.grantor,
            'privilege_type', fg.privilege_type,
            'is_grantable', fg.is_grantable
          ) ORDER BY fg.grantee, fg.privilege_type
        )
        FROM function_grants_metadata fg
        WHERE fg.routine_oid = fn.routine_oid
      ), '[]'::jsonb) AS grants
    FROM functions_candidate fn
  ),

  targeted_diagnostic_summary AS (
    SELECT
      pg_catalog.jsonb_build_object(
        'enrollments_tier_assessment', pg_catalog.jsonb_build_object(
          'has_tier_column', EXISTS (
            SELECT 1 FROM columns_metadata WHERE schema_name = 'public' AND table_name = 'enrollments' AND column_name = 'tier'
          ),
          'column_count', (
            SELECT pg_catalog.count(*)::integer FROM columns_metadata WHERE schema_name = 'public' AND table_name = 'enrollments'
          ),
          'has_ten_columns_and_no_tier', (
            (SELECT pg_catalog.count(*)::integer FROM columns_metadata WHERE schema_name = 'public' AND table_name = 'enrollments') = 10
            AND NOT EXISTS (SELECT 1 FROM columns_metadata WHERE schema_name = 'public' AND table_name = 'enrollments' AND column_name = 'tier')
          ),
          'tier6_object_inventory', (
            SELECT COALESCE(pg_catalog.jsonb_agg(obj_name ORDER BY obj_name), '[]'::jsonb)
            FROM (
              SELECT 'column:enrollments.tier' AS obj_name
              WHERE EXISTS (SELECT 1 FROM columns_metadata WHERE schema_name = 'public' AND table_name = 'enrollments' AND column_name = 'tier')
              UNION ALL
              SELECT 'constraint:enrollments_verified_tier_check' AS obj_name
              WHERE EXISTS (SELECT 1 FROM constraints_metadata WHERE schema_name = 'public' AND table_name = 'enrollments' AND constraint_name = 'enrollments_verified_tier_check')
              UNION ALL
              SELECT 'function:guard_enrollment_tier_required()' AS obj_name
              WHERE EXISTS (SELECT 1 FROM functions_candidate WHERE routine_name = 'guard_enrollment_tier_required')
              UNION ALL
              SELECT 'trigger:guard_enrollment_tier_required_trg' AS obj_name
              WHERE EXISTS (SELECT 1 FROM triggers_metadata WHERE table_name = 'enrollments' AND trigger_name = 'guard_enrollment_tier_required_trg')
              UNION ALL
              SELECT 'function:set_enrollment_tier(uuid,text)' AS obj_name
              WHERE EXISTS (SELECT 1 FROM functions_candidate WHERE routine_name = 'set_enrollment_tier')
            ) p
          )
        ),
        'guard5_enrollment_mutation_assessment', pg_catalog.jsonb_build_object(
          'candidate_count', (
            SELECT pg_catalog.count(*)::integer FROM functions_candidate WHERE routine_name = 'guard_enrollment_mutation'
          ),
          'candidate_status', CASE
            WHEN (SELECT pg_catalog.count(*) FROM functions_candidate WHERE routine_name = 'guard_enrollment_mutation') = 0 THEN 'MISSING'
            WHEN (SELECT pg_catalog.count(*) FROM functions_candidate WHERE routine_name = 'guard_enrollment_mutation') = 1 THEN 'PRESENT_SINGLE'
            ELSE 'AMBIGUOUS_OVERLOADS'
          END,
          'trigger_candidate_count', (
            SELECT pg_catalog.count(*)::integer FROM triggers_metadata WHERE table_name = 'enrollments' AND trigger_name = 'guard_enrollment_mutation_trg'
          ),
          'trigger_status', CASE
            WHEN (SELECT pg_catalog.count(*) FROM triggers_metadata WHERE table_name = 'enrollments' AND trigger_name = 'guard_enrollment_mutation_trg') = 0 THEN 'MISSING'
            WHEN (SELECT pg_catalog.count(*) FROM triggers_metadata WHERE table_name = 'enrollments' AND trigger_name = 'guard_enrollment_mutation_trg') = 1 THEN 'PRESENT_SINGLE'
            ELSE 'AMBIGUOUS_MULTIPLE'
          END,
          'trigger_enabled_flags', (
            SELECT COALESCE(pg_catalog.jsonb_agg(tr.enabled_flag ORDER BY tr.trigger_name), '[]'::jsonb)
            FROM triggers_metadata tr
            WHERE tr.table_name = 'enrollments' AND tr.trigger_name = 'guard_enrollment_mutation_trg'
          ),
          'candidate_body_hashes', (
            SELECT COALESCE(pg_catalog.jsonb_agg(fn.body_source_md5_normalized_lf ORDER BY fn.routine_oid), '[]'::jsonb)
            FROM functions_candidate fn
            WHERE fn.routine_name = 'guard_enrollment_mutation'
          ),
          'has_matching_draft5_body', EXISTS (
            SELECT 1 FROM functions_candidate fn
            WHERE fn.routine_name = 'guard_enrollment_mutation'
              AND fn.body_source_md5_normalized_lf = '39feb36cab3f2aba619ff45e0a9554d8'
          )
        ),
        'enrollments_policies_assessment', pg_catalog.jsonb_build_object(
          'policy_count', (
            SELECT pg_catalog.count(*)::integer FROM policies_metadata WHERE table_name = 'enrollments'
          ),
          'policy_names', (
            SELECT COALESCE(pg_catalog.jsonb_agg(pol.policy_name ORDER BY pol.policy_name), '[]'::jsonb)
            FROM policies_metadata pol WHERE pol.table_name = 'enrollments'
          ),
          'has_legacy_select_policy_name', EXISTS (
            SELECT 1 FROM policies_metadata WHERE table_name = 'enrollments' AND policy_name = 'Allow select for authenticated users'
          ),
          'has_three_admin_mutation_policy_names', (
            EXISTS (SELECT 1 FROM policies_metadata WHERE table_name = 'enrollments' AND policy_name = 'enrollments_admin_insert')
            AND EXISTS (SELECT 1 FROM policies_metadata WHERE table_name = 'enrollments' AND policy_name = 'enrollments_admin_update')
            AND EXISTS (SELECT 1 FROM policies_metadata WHERE table_name = 'enrollments' AND policy_name = 'enrollments_admin_delete')
          )
        ),
        'confirm_checkout_order_assessment', pg_catalog.jsonb_build_object(
          'overload_count', (
            SELECT pg_catalog.count(*)::integer FROM functions_candidate WHERE routine_name = 'confirm_checkout_order'
          ),
          'candidate_signatures', (
            SELECT COALESCE(pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'oid', fn.routine_oid,
                'num_args', fn.num_args,
                'default_count', fn.default_count,
                'security_definer', fn.is_security_definer,
                'safe_search_path', fn.safe_search_path_config,
                'body_md5', fn.body_source_md5_normalized_lf,
                'fingerprint_match', fn.fingerprint_match
              ) ORDER BY fn.num_args, fn.routine_oid
            ), '[]'::jsonb)
            FROM functions_candidate fn
            WHERE fn.routine_name = 'confirm_checkout_order'
          ),
          'has_4arg_baseline_body_match', EXISTS (
            SELECT 1 FROM functions_candidate
            WHERE routine_name = 'confirm_checkout_order'
              AND num_args = 4
              AND body_source_md5_normalized_lf = '49c0ccb178533a17b779dc1d83904453'
          ),
          'has_4arg_fix15_body_match', EXISTS (
            SELECT 1 FROM functions_candidate
            WHERE routine_name = 'confirm_checkout_order'
              AND num_args = 4
              AND body_source_md5_normalized_lf = '1500f3ee0b2fa934ff4e320d651040ff'
          ),
          'has_3arg_legacy_body_match', EXISTS (
            SELECT 1 FROM functions_candidate
            WHERE routine_name = 'confirm_checkout_order'
              AND num_args = 3
              AND (
                body_source_md5_normalized_lf = 'f0130878b58eed0d0d6fdba51b127611'
                OR body_source_md5_normalized_lf = '4613eb8c90b7ae59c2cec5d63e806d30'
              )
          )
        ),
        'audit_logs_assessment', pg_catalog.jsonb_build_object(
          'table_exists', EXISTS (SELECT 1 FROM resolved_target_tables WHERE table_name = 'audit_logs' AND status = 'PRESENT'),
          'column_count', (SELECT pg_catalog.count(*)::integer FROM columns_metadata WHERE table_name = 'audit_logs'),
          'has_eight_columns', (
            (SELECT pg_catalog.count(*)::integer FROM columns_metadata WHERE table_name = 'audit_logs') = 8
          ),
          'has_postgres_insert', EXISTS (
            SELECT 1 FROM table_grants_metadata WHERE table_name = 'audit_logs' AND grantee = 'postgres' AND privilege_type = 'INSERT'
          ),
          'has_service_role_insert', EXISTS (
            SELECT 1 FROM table_grants_metadata WHERE table_name = 'audit_logs' AND grantee = 'service_role' AND privilege_type = 'INSERT'
          )
        ),
        'supporting_tables_assessment', pg_catalog.jsonb_build_object(
          'video_access_exists', EXISTS (SELECT 1 FROM resolved_target_tables WHERE table_name = 'video_access' AND status = 'PRESENT'),
          'marketing_programs_exists', EXISTS (SELECT 1 FROM resolved_target_tables WHERE table_name = 'marketing_programs' AND status = 'PRESENT'),
          'batches_exists', EXISTS (SELECT 1 FROM resolved_target_tables WHERE table_name = 'batches' AND status = 'PRESENT'),
          'in_app_notifications_exists', EXISTS (SELECT 1 FROM resolved_target_tables WHERE table_name = 'in_app_notifications' AND status = 'PRESENT'),
          'notifications_exists', EXISTS (SELECT 1 FROM resolved_target_tables WHERE table_name = 'notifications' AND status = 'PRESENT')
        )
      ) AS diagnostic_summary
  )

SELECT
  pg_catalog.jsonb_build_object(
    'metadata_contract', pg_catalog.jsonb_build_object(
      'query_label', 'STAGING_CHECKOUT_METADATA_TARGETED_S1',
      'nature', 'READ_ONLY_CATALOG_SELECT_ONLY',
      'engine_validation', 'SOURCE_ONLY_NOT_ENGINE_VALIDATED',
      'execution_authority', 'NOT_APPLY_AUTHORITY_REQUIRES_SEPARATE_APPROVAL',
      'source_scope_and_limitations', 'CATALOG_METADATA_ONLY_ZERO_BUSINESS_ROWS_READ_NO_RAW_PROSRC_NO_RAW_DEFAULTS_SERIALIZED_NODE_TEXT_HASHES_ONLY_NOT_AST_NOT_SERVER_ENFORCED_READONLY_GATE'
    ),
    'database_identity', (
      SELECT pg_catalog.jsonb_build_object(
        'current_database', si.current_database,
        'server_version_num', si.server_version_num,
        'is_postgresql_17', (si.server_version_num >= 170000 AND si.server_version_num < 180000),
        'query_timestamp', si.query_timestamp,
        'current_user', si.current_user_name,
        'session_user', si.session_user_name,
        'identity_caveat', 'Database name and version are catalog properties; they do NOT independently authenticate project classification.'
      ) FROM system_identity si
    ),
    'roles_and_privileges', pg_catalog.jsonb_build_object(
      'roles', (
        SELECT COALESCE(pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'rolname', r.rolname,
            'rolsuper', r.rolsuper,
            'rolinherit', r.rolinherit,
            'rolcreaterole', r.rolcreaterole,
            'rolcreatedb', r.rolcreatedb,
            'rolcanlogin', r.rolcanlogin,
            'rolreplication', r.rolreplication,
            'rolbypassrls', r.rolbypassrls
          ) ORDER BY r.rolname
        ), '[]'::jsonb)
        FROM roles_metadata r
      ),
      'role_memberships', (
        SELECT COALESCE(pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'member_role', pam.member_role,
            'granted_role', pam.granted_role,
            'grantor_role', pam.grantor_role,
            'admin_option', pam.admin_option
          ) ORDER BY pam.member_role, pam.granted_role
        ), '[]'::jsonb)
        FROM scoped_role_memberships pam
      )
    ),
    'schemas_metadata', (
      SELECT COALESCE(pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'schema_name', sm.schema_name,
          'schema_owner', sm.schema_owner,
          'schema_grants', sm.schema_grants
        ) ORDER BY sm.schema_name
      ), '[]'::jsonb)
      FROM schemas_metadata sm
    ),
    'named_functions_status', (
      SELECT COALESCE(pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'function_name', nfs.function_name,
          'is_helper', nfs.is_helper,
          'status', nfs.status,
          'overload_count', nfs.overload_count
        ) ORDER BY nfs.is_helper, nfs.function_name
      ), '[]'::jsonb)
      FROM named_functions_status nfs
    ),
    'tables_metadata', (
      SELECT COALESCE(pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'schema_name', ast.schema_name,
          'table_name', ast.table_name,
          'is_mandatory', ast.is_mandatory,
          'status', ast.status,
          'relkind', ast.relkind,
          'table_owner', ast.table_owner,
          'row_security_enabled', ast.row_security_enabled,
          'force_row_security', ast.force_row_security,
          'columns', ast.columns,
          'constraints', ast.constraints,
          'indexes', ast.indexes,
          'policies', ast.policies,
          'triggers', ast.triggers,
          'table_grants', ast.table_grants,
          'column_grants', ast.column_grants
        ) ORDER BY ast.is_mandatory DESC, ast.table_name
      ), '[]'::jsonb)
      FROM assembled_tables ast
    ),
    'functions_metadata', (
      SELECT COALESCE(pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'schema_name', asf.schema_name,
          'routine_name', asf.routine_name,
          'routine_oid', asf.routine_oid,
          'routine_kind', asf.routine_kind,
          'is_ordinary_function', asf.is_ordinary_function,
          'language', asf.language_name,
          'owner', asf.routine_owner,
          'is_security_definer', asf.is_security_definer,
          'volatility', asf.volatility,
          'parallel_safety', asf.parallel_safety,
          'is_strict', asf.is_strict,
          'is_leakproof', asf.is_leakproof,
          'returns_set', asf.returns_set,
          'return_type_schema', asf.return_type_schema,
          'return_type_name', asf.return_type_name,
          'num_args', asf.num_args,
          'arguments', asf.arguments,
          'default_count', asf.default_count,
          'has_defaults', asf.has_defaults,
          'defaults_tree_hash', asf.defaults_tree_hash,
          'safe_search_path_config', asf.safe_search_path_config,
          'body_kind', asf.body_kind,
          'body_sql_standard_tree_hash', asf.body_sql_standard_tree_hash,
          'body_source_char_length', asf.body_source_char_length,
          'body_source_md5_normalized_lf', asf.body_source_md5_normalized_lf,
          'fingerprint_match', asf.fingerprint_match,
          'grants', asf.grants
        ) ORDER BY asf.routine_name, asf.num_args, asf.routine_oid
      ), '[]'::jsonb)
      FROM assembled_functions asf
    ),
    'targeted_diagnostic_summary', (
      SELECT tds.diagnostic_summary FROM targeted_diagnostic_summary tds
    )
  ) AS targeted_metadata_s1_payload;
