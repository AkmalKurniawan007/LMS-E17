-- ============================================================================
-- AUDIT METADATA DATABASE PRODUKSI: IDENTITAS & VERSI (P0 - LANGKAH 1)
-- ============================================================================
-- File: docs/audit/PRODUCTION_DATABASE_IDENTITY_METADATA_P0.sql
-- Status: REVIEWED SOURCE/OFFLINE ONLY / NOT ENGINE-VALIDATED
-- Handoff: Langkah 1 saja; Langkah 2 menunggu review hasil identitas.
-- Sasaran: Lingkungan Supabase Produksi (PostgreSQL 17)
-- Sifat: Kueri READ-ONLY murni terhadap pg_catalog.* (Tanpa DDL/DML/State changes)
-- Hasil: 1 baris, 1 kolom JSONB bernama identity_payload
--
-- BATASAN STRUKTUR YANG DITINJAU (bukan jaminan runtime/bebas rahasia):
-- 1. Nol akses terhadap data tabel operasional bisnis maupun baris riwayat migrasi.
-- 2. Tidak memilih field host jaringan, alamat IP, password, token, atau kredensial.
-- 3. Menggunakan fungsi dan relasi katalog pg_catalog.* bawaan murni.
-- 4. Kueri ini digunakan untuk Langkah 1 (pemeriksaan identitas & kompatibilitas PG17).
--    JIKA proyek bukan produksi atau versi bukan PG17 (17.x), eksekusi HARUS DIHENTIKAN.
--    Pemeriksaan ini BUKAN jaminan otomatis bahwa kueri berikutnya dapat diparse
--    pada versi PostgreSQL non-17.
-- 5. Nama database postgres TIDAK MEMBUKTIKAN identitas proyek Supabase. Pengguna
--    wajib memverifikasi project ref di dashboard Supabase secara lokal.
-- ============================================================================

WITH
  server_info AS (
    SELECT
      pg_catalog.statement_timestamp() AS captured_at,
      pg_catalog.version() AS server_version,
      pg_catalog.current_setting('server_version_num')::integer AS server_version_num,
      pg_catalog.current_database() AS current_database,
      CURRENT_USER AS execution_current_user,
      SESSION_USER AS execution_session_user,
      (pg_catalog.current_setting('server_version_num')::integer >= 170000) AS is_pg17_or_higher,
      (pg_catalog.current_setting('server_version_num')::integer >= 170000 AND pg_catalog.current_setting('server_version_num')::integer < 180000) AS is_supported_pg17,
      CASE
        WHEN pg_catalog.current_setting('server_version_num')::integer >= 170000 AND pg_catalog.current_setting('server_version_num')::integer < 180000 THEN 'COMPATIBLE_PG17'
        WHEN pg_catalog.current_setting('server_version_num')::integer >= 180000 THEN 'UNSUPPORTED_FUTURE_PG18_PLUS'
        ELSE 'INCOMPATIBLE_BELOW_PG17'
      END AS pg17_compatibility_status
  ),

  expected_roles AS (
    SELECT exp.rolname AS role_name
    FROM (
      VALUES
        ('anon'),
        ('authenticated'),
        ('service_role'),
        ('postgres'),
        ('authenticator'),
        ('supabase_admin'),
        ('dashboard_user')
    ) AS exp(rolname)
  ),

  roles_check AS (
    SELECT
      er.role_name,
      (r.oid IS NOT NULL) AS is_present,
      r.oid AS role_oid,
      r.rolcanlogin AS can_login,
      r.rolsuper AS is_superuser,
      r.rolinherit AS inherits_privileges,
      r.rolbypassrls AS can_bypass_rls
    FROM expected_roles er
    LEFT JOIN pg_catalog.pg_roles r ON r.rolname = er.role_name
    ORDER BY er.role_name
  ),

  migration_schema_check AS (
    SELECT
      n.oid AS schema_oid,
      n.nspname AS schema_name,
      n.nspowner AS owner_oid,
      ro.rolname AS owner_name
    FROM pg_catalog.pg_namespace n
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = n.nspowner
    WHERE n.nspname = 'supabase_migrations'
    ORDER BY n.nspname
  ),

  migration_tables_check AS (
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      c.oid AS table_oid,
      c.relkind AS relation_kind,
      c.relowner AS owner_oid,
      ro.rolname AS owner_name,
      c.relpersistence AS persistence
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_roles ro ON ro.oid = c.relowner
    WHERE (n.nspname = 'supabase_migrations' AND c.relname = 'schema_migrations')
       OR (n.nspname = 'public' AND c.relname = 'schema_migrations')
    ORDER BY n.nspname, c.relname
  ),

  migration_columns_check AS (
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      a.attnum AS position,
      a.attname AS column_name,
      a.atttypid AS type_oid,
      t.typname AS type_name,
      a.attnotnull AS not_null
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    WHERE ((n.nspname = 'supabase_migrations' AND c.relname = 'schema_migrations')
        OR (n.nspname = 'public' AND c.relname = 'schema_migrations'))
      AND a.attnum > 0
      AND NOT a.attisdropped
    ORDER BY n.nspname, c.relname, a.attnum
  )

SELECT
  pg_catalog.jsonb_build_object(
    'meta', pg_catalog.jsonb_build_object(
      'status', 'REVIEWED_SOURCE_ONLY / NOT_ENGINE_VALIDATED',
      'query_name', 'PRODUCTION_DATABASE_IDENTITY_METADATA_P0',
      'snapshot_nature', 'READONLY_POINT_IN_TIME',
      'captured_at', s.captured_at,
      'server_version', s.server_version,
      'server_version_num', s.server_version_num,
      'is_pg17_or_higher', s.is_pg17_or_higher,
      'is_supported_pg17', s.is_supported_pg17,
      'pg17_compatibility_status', s.pg17_compatibility_status,
      'current_database', s.current_database,
      'execution_current_user', CURRENT_USER,
      'execution_session_user', SESSION_USER,
      'notice', 'Database name postgres does not authenticate Supabase project identity. Verify production project ref manually. If pg17_compatibility_status is not COMPATIBLE_PG17 or project is incorrect, STOP immediately. Do NOT run catalog query.'
    ),
    'roles_check', COALESCE(
      (
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'role_name', rc.role_name,
            'is_present', rc.is_present,
            'role_oid', rc.role_oid,
            'can_login', rc.can_login,
            'is_superuser', rc.is_superuser,
            'inherits_privileges', rc.inherits_privileges,
            'can_bypass_rls', rc.can_bypass_rls
          )
          ORDER BY rc.role_name
        )
        FROM roles_check rc
      ),
      '[]'::jsonb
    ),
    'migration_tracking_catalog', pg_catalog.jsonb_build_object(
      'supabase_migrations_schema_present', EXISTS (SELECT 1 FROM migration_schema_check),
      'tracking_schemas', COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'schema_oid', sc.schema_oid,
              'schema_name', sc.schema_name,
              'owner_name', sc.owner_name
            )
            ORDER BY sc.schema_name
          )
          FROM migration_schema_check sc
        ),
        '[]'::jsonb
      ),
      'tracking_tables', COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'schema_name', mt.schema_name,
              'table_name', mt.table_name,
              'table_oid', mt.table_oid,
              'relation_kind', mt.relation_kind,
              'owner_name', mt.owner_name,
              'persistence', mt.persistence
            )
            ORDER BY mt.schema_name, mt.table_name
          )
          FROM migration_tables_check mt
        ),
        '[]'::jsonb
      ),
      'tracking_columns', COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'schema_name', mc.schema_name,
              'table_name', mc.table_name,
              'position', mc.position,
              'column_name', mc.column_name,
              'type_oid', mc.type_oid,
              'type_name', mc.type_name,
              'not_null', mc.not_null
            )
            ORDER BY mc.schema_name, mc.table_name, mc.position
          )
          FROM migration_columns_check mc
        ),
        '[]'::jsonb
      )
    )
  ) AS identity_payload
FROM server_info s;
