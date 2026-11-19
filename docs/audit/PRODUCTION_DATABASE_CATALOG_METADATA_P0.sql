-- ============================================================================
-- AUDIT METADATA DATABASE PRODUKSI: E17 COURSE (P0 - LANGKAH 2)
-- ============================================================================
-- File: docs/audit/PRODUCTION_DATABASE_CATALOG_METADATA_P0.sql
-- Status: REVIEWED SOURCE/OFFLINE ONLY / NOT ENGINE-VALIDATED
-- JANGAN JALANKAN sebelum hasil Langkah 1 ditinjau dan Langkah 2 disetujui.
-- Sasaran: Lingkungan Supabase Produksi (PostgreSQL 17)
-- Sifat: Kueri READ-ONLY murni terhadap pg_catalog.* (Tanpa DDL/DML/State changes)
-- Hasil: 1 baris, 1 kolom JSONB bernama audit_payload
--
-- BATASAN STRUKTUR YANG DITINJAU (bukan jaminan runtime/bebas rahasia):
-- 1. Nol akses terhadap data tabel operasional (public.*, auth.*, storage.*,
--    maupun baris data riwayat migrasi supabase_migrations.*).
-- 2. Nol ekspor teks mentah (plaintext) badan fungsi (prosrc/prosqlbody),
--    nilai default (adbin), definisi constraint CHECK (conbin), argumen pemicu
--    (tgargs/tgqual), ekspresi kebijakan RLS (polqual/polwithcheck), predikat/
--    ekspresi indeks (indpred/indexprs), atau aksi aturan (ev_action/ev_qual).
--    Seluruh ekspresi digantikan oleh fingerprint hash pg_catalog.md5().
-- 3. Menghindari metadata deparser helpers (pg_get_*def, pg_get_expr, format_type)
--    yang berpotensi membocorkan literal rahasia atau mengeksekusi fungsi tipe kustom.
-- 4. Konfigurasi fungsi (proconfig) difilter HANYA untuk entri 'search_path=%'.
-- 5. Pengecekan hak akses efektif (has_*_privilege) diisolasi hanya untuk peran
--    target (anon, authenticated, service_role) yang benar-benar ada di pg_roles.
-- 6. Konstruk SQL COALESCE, CURRENT_USER, dan SESSION_USER digunakan secara murni
--    tanpa kualifikasi skema pg_catalog.
-- 7. Snapshot metadata katalog bersifat READONLY_POINT_IN_TIME berdasarkan
--    struktur kueri yang ditinjau (safe-by-reviewed-structure), BUKAN jaminan
--    server READONLY mode. Nama objek internal dan enum tidak dijamin bebas rahasia.
-- ============================================================================

WITH
  expected_schemas_status AS (
    SELECT
      exp.schema_name,
      (n.oid IS NOT NULL) AS is_present,
      n.oid AS schema_oid
    FROM (
      VALUES ('public'), ('auth'), ('storage'), ('supabase_migrations')
    ) AS exp(schema_name)
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = exp.schema_name
    ORDER BY exp.schema_name
  ),

  target_schemas AS (
    SELECT
      n.oid AS schema_oid,
      n.nspname AS schema_name,
      n.nspowner AS owner_oid,
      ro.rolname AS owner_name,
      n.nspacl AS acl
    FROM pg_catalog.pg_namespace n
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = n.nspowner
    WHERE n.nspname IN ('public', 'auth', 'storage', 'supabase_migrations')
    ORDER BY n.nspname
  ),

  target_roles AS (
    SELECT
      r.oid AS role_oid,
      r.rolname AS role_name
    FROM pg_catalog.pg_roles r
    WHERE r.rolname IN ('anon', 'authenticated', 'service_role')
    ORDER BY r.rolname
  ),

  expected_roles_status AS (
    SELECT
      exp.rolname AS role_name,
      (r.oid IS NOT NULL) AS is_present,
      r.oid AS role_oid
    FROM (
      VALUES ('anon'), ('authenticated'), ('service_role')
    ) AS exp(rolname)
    LEFT JOIN pg_catalog.pg_roles r ON r.rolname = exp.rolname
    ORDER BY exp.rolname
  ),

  extensions_inventory AS (
    SELECT
      e.oid AS extension_oid,
      e.extname AS extension_name,
      e.extversion AS installed_version,
      n.nspname AS schema_name,
      e.extrelocatable AS is_relocatable,
      ro.rolname AS owner_name
    FROM pg_catalog.pg_extension e
    JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = e.extowner
    ORDER BY e.extname
  ),

  roles_inventory AS (
    SELECT
      r.oid AS role_oid,
      r.rolname AS role_name,
      r.rolcanlogin AS can_login,
      r.rolsuper AS is_superuser,
      r.rolinherit AS inherits_privileges,
      r.rolcreatedb AS can_create_db,
      r.rolcreaterole AS can_create_role,
      r.rolreplication AS can_replicate,
      r.rolbypassrls AS can_bypass_rls,
      r.rolconnlimit AS connection_limit
    FROM pg_catalog.pg_roles r
    ORDER BY r.rolname
  ),

  role_memberships AS (
    SELECT
      m.roleid AS parent_role_oid,
      pr.rolname AS parent_role_name,
      m.member AS member_role_oid,
      mr.rolname AS member_role_name,
      m.grantor AS grantor_oid,
      gr.rolname AS grantor_name,
      m.admin_option,
      m.inherit_option,
      m.set_option
    FROM pg_catalog.pg_auth_members m
    LEFT JOIN pg_catalog.pg_roles pr ON pr.oid = m.roleid
    LEFT JOIN pg_catalog.pg_roles mr ON mr.oid = m.member
    LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = m.grantor
    ORDER BY pr.rolname, mr.rolname, gr.rolname, m.grantor
  ),

  relations_inventory AS (
    SELECT
      c.oid AS relation_oid,
      ts.schema_name,
      c.relname AS relation_name,
      c.relkind AS relation_kind,
      c.relowner AS owner_oid,
      ro.rolname AS owner_name,
      c.relrowsecurity AS row_security_enabled,
      c.relforcerowsecurity AS row_security_forced,
      c.relispartition AS is_partition,
      c.relpersistence AS persistence,
      CASE
        WHEN c.reloptions IS NULL THEN '[]'::jsonb
        ELSE COALESCE(
          (
            SELECT pg_catalog.jsonb_agg(opt ORDER BY opt)
            FROM pg_catalog.unnest(c.reloptions) AS opt
            WHERE opt LIKE 'security_invoker=%' OR opt LIKE 'security_barrier=%'
          ),
          '[]'::jsonb
        )
      END AS security_reloptions
    FROM pg_catalog.pg_class c
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = c.relowner
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    ORDER BY ts.schema_name, c.relname, c.oid
  ),

  columns_inventory AS (
    SELECT
      ts.schema_name,
      c.relname AS table_name,
      c.oid AS table_oid,
      a.attnum AS position,
      a.attname AS column_name,
      a.atttypid AS type_oid,
      tn.nspname AS type_schema,
      t.typname AS type_name,
      t.typtype AS type_kind,
      a.atttypmod AS type_mod,
      a.attndims AS ndims,
      a.attnotnull AS not_null,
      a.attidentity AS identity_type,
      a.attgenerated AS generated_type,
      a.attcollation AS collation_oid,
      a.atthasdef AS default_present,
      CASE
        WHEN a.atthasdef AND ad.adbin IS NOT NULL THEN pg_catalog.md5(ad.adbin::text)
        ELSE NULL
      END AS default_expr_hash,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'role_name', tr.role_name,
              'can_select', pg_catalog.has_column_privilege(tr.role_oid, c.oid, a.attname, 'SELECT'),
              'can_insert', pg_catalog.has_column_privilege(tr.role_oid, c.oid, a.attname, 'INSERT'),
              'can_update', pg_catalog.has_column_privilege(tr.role_oid, c.oid, a.attname, 'UPDATE'),
              'can_references', pg_catalog.has_column_privilege(tr.role_oid, c.oid, a.attname, 'REFERENCES')
            )
            ORDER BY tr.role_name
          ),
          '[]'::jsonb
        )
        FROM target_roles tr
      ) AS effective_privileges,
      CASE
        WHEN a.attacl IS NULL THEN '[]'::jsonb
        ELSE COALESCE(
          (
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'grantor_oid', ax.grantor,
                'grantor_name', gro.rolname,
                'grantee_oid', ax.grantee,
                'grantee_name', CASE WHEN ax.grantee = 0 THEN 'PUBLIC' ELSE ge.rolname END,
                'privilege_type', ax.privilege_type,
                'is_grantable', ax.is_grantable
              )
              ORDER BY ax.grantee, ax.privilege_type, ax.grantor, ax.is_grantable
            )
            FROM pg_catalog.aclexplode(a.attacl) ax
            LEFT JOIN pg_catalog.pg_roles gro ON gro.oid = ax.grantor
            LEFT JOIN pg_catalog.pg_roles ge ON ge.oid = ax.grantee
          ),
          '[]'::jsonb
        )
      END AS explicit_acl
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
    LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attnum > 0
      AND NOT a.attisdropped
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    ORDER BY ts.schema_name, c.relname, a.attnum
  ),

  enums_inventory AS (
    SELECT
      tn.nspname AS schema_name,
      t.typname AS enum_name,
      t.oid AS type_oid,
      e.enumsortorder AS sort_order,
      e.enumlabel AS label
    FROM pg_catalog.pg_enum e
    JOIN pg_catalog.pg_type t ON t.oid = e.enumtypid
    JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
    WHERE tn.nspname IN ('public', 'auth', 'storage', 'supabase_migrations')
    ORDER BY tn.nspname, t.typname, e.enumsortorder
  ),

  domains_and_custom_types AS (
    SELECT
      tn.nspname AS schema_name,
      t.typname AS type_name,
      t.oid AS type_oid,
      t.typtype AS type_kind,
      btn.nspname AS base_type_schema,
      bt.typname AS base_type_name,
      t.typnotnull AS is_not_null,
      t.typtypmod AS type_mod,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'constraint_name', con.conname,
              'validated', con.convalidated,
              'check_expr_hash', CASE WHEN con.conbin IS NOT NULL THEN pg_catalog.md5(con.conbin::text) ELSE NULL END
            )
            ORDER BY con.conname
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.pg_constraint con
        WHERE con.contypid = t.oid
      ) AS domain_constraints
    FROM pg_catalog.pg_type t
    JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
    LEFT JOIN pg_catalog.pg_type bt ON bt.oid = t.typbasetype
    LEFT JOIN pg_catalog.pg_namespace btn ON btn.oid = bt.typnamespace
    WHERE tn.nspname IN ('public', 'auth', 'storage', 'supabase_migrations')
      AND t.typtype IN ('d', 'c', 'b', 'r', 'm')
    ORDER BY tn.nspname, t.typname
  ),

  constraints_inventory AS (
    SELECT
      ts.schema_name,
      c.relname AS table_name,
      c.oid AS table_oid,
      con.conname AS constraint_name,
      con.contype AS constraint_type,
      con.convalidated AS is_validated,
      con.condeferrable AS is_deferrable,
      con.condeferred AS is_initially_deferred,
      con.connoinherit AS no_inherit,
      con.confupdtype AS fk_update_type,
      con.confdeltype AS fk_delete_type,
      con.confmatchtype AS fk_match_type,
      ft_ns.nspname AS foreign_table_schema,
      ft.relname AS foreign_table_name,
      con.confrelid AS foreign_table_oid,
      con.conkey AS conkey_positions,
      con.confkey AS confkey_positions,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'ordinal', ck.ord,
              'attnum', ck.attnum,
              'column_name', la.attname
            )
            ORDER BY ck.ord
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ck(attnum, ord)
        LEFT JOIN pg_catalog.pg_attribute la ON la.attrelid = con.conrelid AND la.attnum = ck.attnum
      ) AS local_columns_mapping,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'ordinal', k.ord,
              'local_attnum', k.local_attnum,
              'local_column_name', la.attname,
              'foreign_attnum', k.foreign_attnum,
              'foreign_column_name', fa.attname
            )
            ORDER BY k.ord
          ),
          '[]'::jsonb
        )
        FROM (
          SELECT
            ck.ord,
            ck.attnum AS local_attnum,
            fk.attnum AS foreign_attnum
          FROM pg_catalog.unnest(con.conkey) WITH ORDINALITY AS ck(attnum, ord)
          LEFT JOIN pg_catalog.unnest(con.confkey) WITH ORDINALITY AS fk(attnum, ord) ON fk.ord = ck.ord
        ) k
        LEFT JOIN pg_catalog.pg_attribute la ON la.attrelid = con.conrelid AND la.attnum = k.local_attnum
        LEFT JOIN pg_catalog.pg_attribute fa ON fa.attrelid = con.confrelid AND fa.attnum = k.foreign_attnum
        WHERE con.contype = 'f'
      ) AS fk_columns_mapping,
      (con.conbin IS NOT NULL) AS check_expr_present,
      CASE
        WHEN con.conbin IS NOT NULL THEN pg_catalog.md5(con.conbin::text)
        ELSE NULL
      END AS check_expr_hash
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_class ft ON ft.oid = con.confrelid
    LEFT JOIN pg_catalog.pg_namespace ft_ns ON ft_ns.oid = ft.relnamespace
    WHERE con.conrelid != 0
    ORDER BY ts.schema_name, c.relname, con.conname
  ),

  indexes_inventory AS (
    SELECT
      ts.schema_name,
      c.relname AS table_name,
      c.oid AS table_oid,
      ic.relname AS index_name,
      ic.oid AS index_oid,
      am.amname AS access_method,
      i.indnatts AS total_column_count,
      i.indnkeyatts AS key_column_count,
      (i.indnatts - i.indnkeyatts) AS include_column_count,
      i.indisunique AS is_unique,
      i.indisprimary AS is_primary,
      i.indisvalid AS is_valid,
      i.indisready AS is_ready,
      i.indislive AS is_live,
      i.indnullsnotdistinct AS nulls_not_distinct,
      i.indkey::text AS indkey_positions,
      i.indclass::text AS indclass_oids,
      i.indcollation::text AS indcollation_oids,
      i.indoption::text AS indoption_flags,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'ordinal', ik.ord,
              'attnum', ik.attnum,
              'column_name', CASE WHEN ik.attnum = 0 THEN '<expression>' ELSE ia.attname END,
              'is_key', (ik.ord <= i.indnkeyatts),
              'is_include', (ik.ord > i.indnkeyatts),
              'is_expression', (ik.attnum = 0)
            )
            ORDER BY ik.ord
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.unnest(i.indkey::smallint[]) WITH ORDINALITY AS ik(attnum, ord)
        LEFT JOIN pg_catalog.pg_attribute ia ON ia.attrelid = i.indrelid AND ia.attnum = ik.attnum
      ) AS columns_mapping,
      (i.indpred IS NOT NULL) AS predicate_present,
      CASE
        WHEN i.indpred IS NOT NULL THEN pg_catalog.md5(i.indpred::text)
        ELSE NULL
      END AS predicate_hash,
      (i.indexprs IS NOT NULL) AS expression_present,
      CASE
        WHEN i.indexprs IS NOT NULL THEN pg_catalog.md5(i.indexprs::text)
        ELSE NULL
      END AS expression_hash
    FROM pg_catalog.pg_index i
    JOIN pg_catalog.pg_class c ON c.oid = i.indrelid
    JOIN pg_catalog.pg_class ic ON ic.oid = i.indexrelid
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    JOIN pg_catalog.pg_am am ON am.oid = ic.relam
    ORDER BY ts.schema_name, c.relname, ic.relname
  ),

  policies_inventory AS (
    SELECT
      ts.schema_name,
      c.relname AS table_name,
      p.polname AS policy_name,
      p.polcmd AS command,
      p.polpermissive AS is_permissive,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            CASE
              WHEN role_oid = 0 THEN 'PUBLIC'
              ELSE COALESCE(r.rolname, role_oid::text)
            END
            ORDER BY (CASE WHEN role_oid = 0 THEN 'PUBLIC' ELSE COALESCE(r.rolname, role_oid::text) END)
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.unnest(p.polroles) AS role_oid
        LEFT JOIN pg_catalog.pg_roles r ON r.oid = role_oid
      ) AS roles,
      (p.polqual IS NOT NULL) AS using_expr_present,
      CASE
        WHEN p.polqual IS NOT NULL THEN pg_catalog.md5(p.polqual::text)
        ELSE NULL
      END AS using_expr_hash,
      (p.polwithcheck IS NOT NULL) AS with_check_expr_present,
      CASE
        WHEN p.polwithcheck IS NOT NULL THEN pg_catalog.md5(p.polwithcheck::text)
        ELSE NULL
      END AS with_check_expr_hash
    FROM pg_catalog.pg_policy p
    JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    ORDER BY ts.schema_name, c.relname, p.polname
  ),

  schema_privileges AS (
    SELECT
      ts.schema_name,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'grantor_oid', ax.grantor,
              'grantor_name', gro.rolname,
              'grantee_oid', ax.grantee,
              'grantee_name', CASE WHEN ax.grantee = 0 THEN 'PUBLIC' ELSE ge.rolname END,
              'privilege_type', ax.privilege_type,
              'is_grantable', ax.is_grantable
            )
            ORDER BY ax.grantee, ax.privilege_type, ax.grantor, ax.is_grantable
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.aclexplode(
          COALESCE(ts.acl, pg_catalog.acldefault('n'::"char", ts.owner_oid))
        ) ax
        LEFT JOIN pg_catalog.pg_roles gro ON gro.oid = ax.grantor
        LEFT JOIN pg_catalog.pg_roles ge ON ge.oid = ax.grantee
      ) AS exploded_acl,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'role_name', tr.role_name,
              'can_usage', pg_catalog.has_schema_privilege(tr.role_oid, ts.schema_oid, 'USAGE'),
              'can_create', pg_catalog.has_schema_privilege(tr.role_oid, ts.schema_oid, 'CREATE')
            )
            ORDER BY tr.role_name
          ),
          '[]'::jsonb
        )
        FROM target_roles tr
      ) AS effective_privileges
    FROM target_schemas ts
    ORDER BY ts.schema_name
  ),

  relation_privileges AS (
    SELECT
      ts.schema_name,
      c.relname AS relation_name,
      c.relkind AS relation_kind,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'grantor_oid', ax.grantor,
              'grantor_name', gro.rolname,
              'grantee_oid', ax.grantee,
              'grantee_name', CASE WHEN ax.grantee = 0 THEN 'PUBLIC' ELSE ge.rolname END,
              'privilege_type', ax.privilege_type,
              'is_grantable', ax.is_grantable
            )
            ORDER BY ax.grantee, ax.privilege_type, ax.grantor, ax.is_grantable
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.aclexplode(
          COALESCE(
            c.relacl,
            pg_catalog.acldefault(
              CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END,
              c.relowner
            )
          )
        ) ax
        LEFT JOIN pg_catalog.pg_roles gro ON gro.oid = ax.grantor
        LEFT JOIN pg_catalog.pg_roles ge ON ge.oid = ax.grantee
      ) AS exploded_acl,
      CASE
        WHEN c.relkind = 'S' THEN (
          SELECT COALESCE(
            pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'role_name', tr.role_name,
                'can_usage', pg_catalog.has_sequence_privilege(tr.role_oid, c.oid, 'USAGE'),
                'can_select', pg_catalog.has_sequence_privilege(tr.role_oid, c.oid, 'SELECT'),
                'can_update', pg_catalog.has_sequence_privilege(tr.role_oid, c.oid, 'UPDATE')
              )
              ORDER BY tr.role_name
            ),
            '[]'::jsonb
          )
          FROM target_roles tr
        )
        ELSE (
          SELECT COALESCE(
            pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'role_name', tr.role_name,
                'can_select', pg_catalog.has_table_privilege(tr.role_oid, c.oid, 'SELECT'),
                'can_insert', pg_catalog.has_table_privilege(tr.role_oid, c.oid, 'INSERT'),
                'can_update', pg_catalog.has_table_privilege(tr.role_oid, c.oid, 'UPDATE'),
                'can_delete', pg_catalog.has_table_privilege(tr.role_oid, c.oid, 'DELETE'),
                'can_truncate', pg_catalog.has_table_privilege(tr.role_oid, c.oid, 'TRUNCATE'),
                'can_references', pg_catalog.has_table_privilege(tr.role_oid, c.oid, 'REFERENCES'),
                'can_trigger', pg_catalog.has_table_privilege(tr.role_oid, c.oid, 'TRIGGER')
              )
              ORDER BY tr.role_name
            ),
            '[]'::jsonb
          )
          FROM target_roles tr
        )
      END AS effective_privileges
    FROM pg_catalog.pg_class c
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    ORDER BY ts.schema_name, c.relname, c.oid
  ),

  default_acl_inventory AS (
    SELECT
      da.oid AS default_acl_oid,
      da.defaclnamespace AS schema_oid,
      CASE
        WHEN da.defaclnamespace = 0 THEN 'GLOBAL'
        ELSE n.nspname
      END AS schema_name,
      da.defaclrole AS owner_role_oid,
      ro.rolname AS owner_role_name,
      da.defaclobjtype AS object_type,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'grantor_oid', ax.grantor,
              'grantor_name', gro.rolname,
              'grantee_oid', ax.grantee,
              'grantee_name', CASE WHEN ax.grantee = 0 THEN 'PUBLIC' ELSE ge.rolname END,
              'privilege_type', ax.privilege_type,
              'is_grantable', ax.is_grantable
            )
            ORDER BY ax.grantee, ax.privilege_type, ax.grantor, ax.is_grantable
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.aclexplode(da.defaclacl) ax
        LEFT JOIN pg_catalog.pg_roles gro ON gro.oid = ax.grantor
        LEFT JOIN pg_catalog.pg_roles ge ON ge.oid = ax.grantee
      ) AS grants
    FROM pg_catalog.pg_default_acl da
    LEFT JOIN pg_catalog.pg_namespace n ON n.oid = da.defaclnamespace
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = da.defaclrole
    WHERE da.defaclnamespace = 0 OR n.nspname IN ('public', 'auth', 'storage', 'supabase_migrations')
    ORDER BY schema_name, da.defaclobjtype, ro.rolname, da.oid
  ),

  routines_inventory AS (
    SELECT
      p.oid AS routine_oid,
      ts.schema_name,
      p.proname AS routine_name,
      p.prokind AS routine_kind,
      l.lanname AS language_name,
      p.proowner AS owner_oid,
      ro.rolname AS owner_name,
      p.prosecdef AS is_security_definer,
      p.provolatile AS volatility,
      p.proparallel AS parallel_safety,
      p.proisstrict AS is_strict,
      p.proleakproof AS is_leakproof,
      p.proretset AS returns_set,
      p.prorettype AS return_type_oid,
      rtn.nspname AS return_type_schema,
      rt.typname AS return_type_name,
      p.pronargs AS num_args,
      p.pronargdefaults AS num_defaults,
      (p.proargdefaults IS NOT NULL) AS defaults_present,
      CASE
        WHEN p.proargdefaults IS NOT NULL THEN pg_catalog.md5(p.proargdefaults::text)
        ELSE NULL
      END AS defaults_hash,
      p.proargtypes::text AS input_arg_type_oids,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'position', arg.ord,
              'name', arg.arg_name,
              'mode', arg.arg_mode,
              'is_input', arg.is_input,
              'type_oid', arg.type_oid,
              'type_schema', at_ns.nspname,
              'type_name', at.typname
            )
            ORDER BY arg.ord
          ),
          '[]'::jsonb
        )
        FROM (
          SELECT
            u.ord,
            u.type_oid,
            CASE
              WHEN p.proargnames IS NOT NULL AND pg_catalog.array_length(p.proargnames, 1) IS NOT NULL THEN
                p.proargnames[pg_catalog.array_lower(p.proargnames, 1) + u.ord::integer - 1]
              ELSE NULL
            END AS arg_name,
            CASE
              WHEN p.proargmodes IS NOT NULL AND pg_catalog.array_length(p.proargmodes, 1) IS NOT NULL THEN
                CASE p.proargmodes[pg_catalog.array_lower(p.proargmodes, 1) + u.ord::integer - 1]
                  WHEN 'i' THEN 'IN'
                  WHEN 'o' THEN 'OUT'
                  WHEN 'b' THEN 'INOUT'
                  WHEN 'v' THEN 'VARIADIC'
                  WHEN 't' THEN 'TABLE'
                  ELSE p.proargmodes[pg_catalog.array_lower(p.proargmodes, 1) + u.ord::integer - 1]::text
                END
              ELSE 'IN'
            END AS arg_mode,
            CASE
              WHEN p.proargmodes IS NOT NULL AND pg_catalog.array_length(p.proargmodes, 1) IS NOT NULL THEN
                p.proargmodes[pg_catalog.array_lower(p.proargmodes, 1) + u.ord::integer - 1] IN ('i', 'b', 'v')
              ELSE true
            END AS is_input
          FROM pg_catalog.unnest(
            COALESCE(p.proallargtypes, p.proargtypes::oid[])
          ) WITH ORDINALITY AS u(type_oid, ord)
        ) arg
        LEFT JOIN pg_catalog.pg_type at ON at.oid = arg.type_oid
        LEFT JOIN pg_catalog.pg_namespace at_ns ON at_ns.oid = at.typnamespace
      ) AS arguments_detail,
      CASE
        WHEN p.proconfig IS NULL THEN '[]'::jsonb
        ELSE COALESCE(
          (
            SELECT pg_catalog.jsonb_agg(cfg ORDER BY cfg)
            FROM pg_catalog.unnest(p.proconfig) AS cfg
            WHERE cfg LIKE 'search_path=%'
          ),
          '[]'::jsonb
        )
      END AS search_path_config,
      pg_catalog.length(p.prosrc) AS body_char_length,
      CASE
        WHEN p.prosrc IS NOT NULL THEN pg_catalog.md5(p.prosrc)
        ELSE NULL
      END AS body_hash,
      CASE
        WHEN p.prosqlbody IS NOT NULL THEN pg_catalog.md5(p.prosqlbody::text)
        ELSE NULL
      END AS sqlbody_hash
    FROM pg_catalog.pg_proc p
    JOIN target_schemas ts ON ts.schema_oid = p.pronamespace
    JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    JOIN pg_catalog.pg_type rt ON rt.oid = p.prorettype
    JOIN pg_catalog.pg_namespace rtn ON rtn.oid = rt.typnamespace
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = p.proowner
    ORDER BY ts.schema_name, p.proname, p.oid
  ),

  routine_privileges AS (
    SELECT
      ts.schema_name,
      p.proname AS routine_name,
      p.oid AS routine_oid,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'grantor_oid', ax.grantor,
              'grantor_name', gro.rolname,
              'grantee_oid', ax.grantee,
              'grantee_name', CASE WHEN ax.grantee = 0 THEN 'PUBLIC' ELSE ge.rolname END,
              'privilege_type', ax.privilege_type,
              'is_grantable', ax.is_grantable
            )
            ORDER BY ax.grantee, ax.privilege_type, ax.grantor, ax.is_grantable
          ),
          '[]'::jsonb
        )
        FROM pg_catalog.aclexplode(
          COALESCE(p.proacl, pg_catalog.acldefault('f'::"char", p.proowner))
        ) ax
        LEFT JOIN pg_catalog.pg_roles gro ON gro.oid = ax.grantor
        LEFT JOIN pg_catalog.pg_roles ge ON ge.oid = ax.grantee
      ) AS exploded_acl,
      (
        SELECT COALESCE(
          pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'role_name', tr.role_name,
              'can_execute', pg_catalog.has_function_privilege(tr.role_oid, p.oid, 'EXECUTE')
            )
            ORDER BY tr.role_name
          ),
          '[]'::jsonb
        )
        FROM target_roles tr
      ) AS effective_privileges
    FROM pg_catalog.pg_proc p
    JOIN target_schemas ts ON ts.schema_oid = p.pronamespace
    ORDER BY ts.schema_name, p.proname, p.oid
  ),

  triggers_inventory AS (
    SELECT
      ts.schema_name,
      c.relname AS table_name,
      c.oid AS table_oid,
      trig.tgname AS trigger_name,
      trig.tgenabled AS enabled,
      trig.tgisinternal AS is_internal,
      trig.tgtype AS trigger_type_bits,
      fn_ns.nspname AS function_schema,
      fn.proname AS function_name,
      trig.tgfoid AS function_oid,
      trig.tgnargs AS num_args,
      CASE
        WHEN trig.tgargs IS NOT NULL AND trig.tgnargs > 0 THEN pg_catalog.md5(trig.tgargs)
        ELSE NULL
      END AS args_hash,
      (trig.tgqual IS NOT NULL) AS qual_present,
      CASE
        WHEN trig.tgqual IS NOT NULL THEN pg_catalog.md5(trig.tgqual::text)
        ELSE NULL
      END AS qual_hash
    FROM pg_catalog.pg_trigger trig
    JOIN pg_catalog.pg_class c ON c.oid = trig.tgrelid
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_proc fn ON fn.oid = trig.tgfoid
    LEFT JOIN pg_catalog.pg_namespace fn_ns ON fn_ns.oid = fn.pronamespace
    ORDER BY ts.schema_name, c.relname, trig.tgname
  ),

  rules_inventory AS (
    SELECT
      ts.schema_name,
      c.relname AS table_name,
      c.oid AS table_oid,
      rw.rulename AS rule_name,
      rw.ev_type AS event_type,
      rw.ev_enabled AS enabled,
      rw.is_instead,
      (rw.ev_qual IS NOT NULL) AS qual_present,
      CASE
        WHEN rw.ev_qual IS NOT NULL THEN pg_catalog.md5(rw.ev_qual::text)
        ELSE NULL
      END AS qual_hash,
      (rw.ev_action IS NOT NULL) AS action_present,
      CASE
        WHEN rw.ev_action IS NOT NULL THEN pg_catalog.md5(rw.ev_action::text)
        ELSE NULL
      END AS action_hash
    FROM pg_catalog.pg_rewrite rw
    JOIN pg_catalog.pg_class c ON c.oid = rw.ev_class
    JOIN target_schemas ts ON ts.schema_oid = c.relnamespace
    ORDER BY ts.schema_name, c.relname, rw.rulename
  ),

  aggregated_sections AS (
    SELECT
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name), '[]'::jsonb) FROM expected_schemas_status r) AS expected_schemas,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name), '[]'::jsonb) FROM target_schemas r) AS schemas,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.role_name), '[]'::jsonb) FROM expected_roles_status r) AS expected_roles,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.extension_name), '[]'::jsonb) FROM extensions_inventory r) AS extensions,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.role_name), '[]'::jsonb) FROM roles_inventory r) AS roles,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.parent_role_name, r.member_role_name, r.grantor_name, r.grantor_oid), '[]'::jsonb) FROM role_memberships r) AS role_memberships,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.relation_name, r.relation_oid), '[]'::jsonb) FROM relations_inventory r) AS relations,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.table_name, r.position), '[]'::jsonb) FROM columns_inventory r) AS columns,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.enum_name, r.sort_order), '[]'::jsonb) FROM enums_inventory r) AS enums,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.type_name), '[]'::jsonb) FROM domains_and_custom_types r) AS domains_and_custom_types,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.table_name, r.constraint_name), '[]'::jsonb) FROM constraints_inventory r) AS constraints,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.table_name, r.index_name), '[]'::jsonb) FROM indexes_inventory r) AS indexes,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.table_name, r.policy_name), '[]'::jsonb) FROM policies_inventory r) AS policies,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name), '[]'::jsonb) FROM schema_privileges r) AS schema_privileges,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.relation_name, r.relation_kind), '[]'::jsonb) FROM relation_privileges r) AS relation_privileges,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.routine_name, r.routine_oid), '[]'::jsonb) FROM routine_privileges r) AS routine_privileges,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.object_type, r.owner_role_name, r.default_acl_oid), '[]'::jsonb) FROM default_acl_inventory r) AS default_acls,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.routine_name, r.routine_oid), '[]'::jsonb) FROM routines_inventory r) AS routines,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.table_name, r.trigger_name), '[]'::jsonb) FROM triggers_inventory r) AS triggers,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.schema_name, r.table_name, r.rule_name), '[]'::jsonb) FROM rules_inventory r) AS rules
  )

SELECT
  pg_catalog.jsonb_build_object(
    'meta', pg_catalog.jsonb_build_object(
      'format_version', '1.0.0',
      'audit_phase', 'P0_CATALOG',
      'captured_at', pg_catalog.statement_timestamp(),
      'server_version', pg_catalog.version(),
      'server_version_num', pg_catalog.current_setting('server_version_num'),
      'current_database', pg_catalog.current_database(),
      'execution_current_user', CURRENT_USER,
      'execution_session_user', SESSION_USER,
      'intended_schema_scope', pg_catalog.jsonb_build_array('public', 'auth', 'storage', 'supabase_migrations'),
      'snapshot_nature', 'READONLY_POINT_IN_TIME',
      'notice', 'Database name postgres does not verify Supabase project identity. Verify production project ref manually. Metadata contains internal object names and ACLs - do not publish publicly.'
    ),
    'counts', pg_catalog.jsonb_build_object(
      'expected_schemas_count', pg_catalog.jsonb_array_length(sec.expected_schemas),
      'schemas_count', pg_catalog.jsonb_array_length(sec.schemas),
      'expected_roles_count', pg_catalog.jsonb_array_length(sec.expected_roles),
      'extensions_count', pg_catalog.jsonb_array_length(sec.extensions),
      'roles_count', pg_catalog.jsonb_array_length(sec.roles),
      'role_memberships_count', pg_catalog.jsonb_array_length(sec.role_memberships),
      'relations_count', pg_catalog.jsonb_array_length(sec.relations),
      'columns_count', pg_catalog.jsonb_array_length(sec.columns),
      'enums_count', pg_catalog.jsonb_array_length(sec.enums),
      'domains_and_custom_types_count', pg_catalog.jsonb_array_length(sec.domains_and_custom_types),
      'constraints_count', pg_catalog.jsonb_array_length(sec.constraints),
      'indexes_count', pg_catalog.jsonb_array_length(sec.indexes),
      'policies_count', pg_catalog.jsonb_array_length(sec.policies),
      'schema_privileges_count', pg_catalog.jsonb_array_length(sec.schema_privileges),
      'relation_privileges_count', pg_catalog.jsonb_array_length(sec.relation_privileges),
      'routine_privileges_count', pg_catalog.jsonb_array_length(sec.routine_privileges),
      'default_acls_count', pg_catalog.jsonb_array_length(sec.default_acls),
      'routines_count', pg_catalog.jsonb_array_length(sec.routines),
      'triggers_count', pg_catalog.jsonb_array_length(sec.triggers),
      'rules_count', pg_catalog.jsonb_array_length(sec.rules)
    ),
    'expected_schemas', sec.expected_schemas,
    'expected_roles', sec.expected_roles,
    'schemas', sec.schemas,
    'extensions', sec.extensions,
    'roles', sec.roles,
    'role_memberships', sec.role_memberships,
    'relations', sec.relations,
    'columns', sec.columns,
    'enums', sec.enums,
    'domains_and_custom_types', sec.domains_and_custom_types,
    'constraints', sec.constraints,
    'indexes', sec.indexes,
    'policies', sec.policies,
    'schema_privileges', sec.schema_privileges,
    'relation_privileges', sec.relation_privileges,
    'routine_privileges', sec.routine_privileges,
    'default_acls', sec.default_acls,
    'routines', sec.routines,
    'triggers', sec.triggers,
    'rules', sec.rules
  ) AS audit_payload
FROM aggregated_sections sec;
