-- ============================================================================
-- AUDIT DEFINISI STRUKTURAL DATABASE STAGING: E17 COURSE (DB-A3)
-- ============================================================================
-- File: docs/audit/STAGING_DATABASE_DEFINITION_AUDIT_DB_A3.sql
-- Sasaran: Lingkungan Supabase e17course-staging (PostgreSQL 17)
-- Sifat: Kueri READ-ONLY murni katalog sistem pg_catalog.* (Tanpa DDL/DML/State)
-- Hasil: 1 baris, 1 kolom JSONB bernama definition_audit_payload
--
-- JAMINAN PRIVASI, KEAMANAN & INTEGRITAS:
-- 1. Nol akses terhadap baris data operasional aplikasi (public.users, pesanan, dsb.).
-- 2. Whitelist ketat: HANYA mengekstrak target terotorisasi (9 fungsi, 11 tabel
--    kebijakan RLS, 2 CHECK constraint, 5 DEFAULT ekspresi, 1 view, 1 trigger,
--    dan penemuan katalog riwayat migrasi supabase_migrations).
-- 3. Identitas signature rutin: memvalidasi nama skema dan tipe argumen masukan
--    secara presisi terhadap pg_catalog (bukan sekadar typname), memvalidasi prokind = 'f',
--    serta mengekstrak metadata tipe return.
-- 4. Badan fungsi (prosrc) diekspor sebagai SOURCE BODY ONLY untuk SQL/PLpgSQL
--    terpilih. pg_get_functiondef dihindari untuk mencegah paparan rahasia proconfig.
--    Konfigurasi fungsi (proconfig) difilter HANYA untuk entri 'search_path=%'.
--    Nilai bawaan argumen fungsi tidak diekspor sebagai parse-tree mentah.
-- 5. Bounded source_body_char_length dan source_body_hash disertakan di bawah guard
--    otorisasi yang sama untuk mendukung verifikasi transport data.
-- 6. Status tabel kebijakan RLS: ke-11 tabel target dipetakan secara terpisah dalam
--    policy_tables_status untuk mencatat eksistensi relasi, hitungan kebijakan,
--    dan status (TABLE_MISSING / NO_POLICIES / BLOCKED / PRESENT).
-- 7. Perlindungan deparsing fail-closed: Kueri menjalankan katalog preflight gate
--    di dalam pernyataan yang sama untuk memeriksa bahwa seluruh typoutput dan
--    typmodout di pg_type terikat pada rutin bootstrap core pg_catalog (OID < 16384,
--    skema pg_catalog, bahasa internal/c). Jika ditemukan tipe tak dikenal/tak tepercaya,
--    seluruh pemanggilan deparser (pg_get_expr, pg_get_viewdef, pg_get_triggerdef)
--    dibatalkan dan bernilai NULL (status BLOCKED) dengan metadata aman tetap diekspor.
-- 8. Setiap pemanggilan helper deparser dibungkus langsung dalam CASE WHEN gate.preflight_passed.
-- 9. Pemicu (trigger) diverifikasi: jika tgnargs != 0 (ada argumen tak terduga), teks
--    definisi diblokir untuk mencegah kebocoran argumen kredensial.
-- 10. Riwayat migrasi HANYA discovery metadata katalog pg_namespace, pg_class, pg_attribute;
--    TIDAK PERNAH membaca baris fisik tabel supabase_migrations.schema_migrations.
-- 11. Konstruk SQL COALESCE, CURRENT_USER, SESSION_USER digunakan secara murni tanpa
--    kualifikasi skema pg_catalog.
-- 12. SENSITIVITAS TINGGI: Definisi teks plaintext fungsi, predikat RLS, view, default,
--    dan trigger mengandung logika bisnis. Operator WAJIB meninjau secara lokal dan
--    meredaksi informasi rahasia sebelum membagikan hasil ekspor.
-- ============================================================================

WITH
  target_routines_spec AS (
    SELECT
      t.target_schema,
      t.target_name,
      t.target_signature,
      t.target_arg_types
    FROM (
      VALUES
        ('public', 'confirm_checkout_order', 'public.confirm_checkout_order(uuid,uuid,text,timestamptz)', '[{"name":"uuid","schema":"pg_catalog"},{"name":"uuid","schema":"pg_catalog"},{"name":"text","schema":"pg_catalog"},{"name":"timestamptz","schema":"pg_catalog"}]'::jsonb),
        ('public', 'ensure_marketing_profile', 'public.ensure_marketing_profile()', '[]'::jsonb),
        ('public', 'guard_users_role', 'public.guard_users_role()', '[]'::jsonb),
        ('public', 'app_is_admin', 'public.app_is_admin()', '[]'::jsonb),
        ('public', 'app_my_role', 'public.app_my_role()', '[]'::jsonb),
        ('public', 'app_is_lms_member', 'public.app_is_lms_member()', '[]'::jsonb),
        ('public', 'get_user_role', 'public.get_user_role(uuid)', '[{"name":"uuid","schema":"pg_catalog"}]'::jsonb),
        ('public', 'generate_certificate_number', 'public.generate_certificate_number(varchar,int4)', '[{"name":"varchar","schema":"pg_catalog"},{"name":"int4","schema":"pg_catalog"}]'::jsonb),
        ('public', 'sync_curriculum_lms_and_marketing', 'public.sync_curriculum_lms_and_marketing(uuid,text)', '[{"name":"uuid","schema":"pg_catalog"},{"name":"text","schema":"pg_catalog"}]'::jsonb)
    ) AS t(target_schema, target_name, target_signature, target_arg_types)
  ),

  target_policy_tables AS (
    SELECT
      t.target_schema,
      t.target_table
    FROM (
      VALUES
        ('public', 'users'),
        ('public', 'enrollments'),
        ('public', 'checkout_orders'),
        ('public', 'batch_mentors'),
        ('public', 'certificates'),
        ('public', 'chat_rooms'),
        ('public', 'chat_participants'),
        ('public', 'messages'),
        ('public', 'bulk_import_jobs'),
        ('public', 'video_access'),
        ('public', 'marketing_leads')
    ) AS t(target_schema, target_table)
  ),

  target_checks_spec AS (
    SELECT
      c.target_schema,
      c.target_table,
      c.target_constraint
    FROM (
      VALUES
        ('public', 'enrollments', 'enrollments_enrollment_source_check'),
        ('public', 'marketing_program_tiers', 'marketing_program_tiers_tier_type_check')
    ) AS c(target_schema, target_table, target_constraint)
  ),

  target_defaults_spec AS (
    SELECT
      d.target_schema,
      d.target_table,
      d.target_column
    FROM (
      VALUES
        ('public', 'users', 'portfolio_status'),
        ('public', 'users', 'role'),
        ('public', 'enrollments', 'status'),
        ('public', 'enrollments', 'enrollment_source'),
        ('public', 'certificates', 'issued_at')
    ) AS d(target_schema, target_table, target_column)
  ),

  target_views_spec AS (
    SELECT
      v.target_schema,
      v.target_view
    FROM (
      VALUES
        ('public', 'marketing_leads_crm')
    ) AS v(target_schema, target_view)
  ),

  target_triggers_spec AS (
    SELECT
      tr.target_schema,
      tr.target_table,
      tr.target_trigger
    FROM (
      VALUES
        ('public', 'users', 'guard_users_role_trg')
    ) AS tr(target_schema, target_table, target_trigger)
  ),

  trusted_core_procs AS (
    SELECT
      p.oid AS proc_oid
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
      (NOT EXISTS (SELECT 1 FROM untrusted_types)) AS preflight_passed,
      COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'type_oid', ut.type_oid,
              'type_schema', ut.type_schema,
              'type_name', ut.type_name,
              'output_proc_oid', ut.output_proc_oid,
              'typmodout_proc_oid', ut.typmodout_proc_oid,
              'untrusted_output', ut.untrusted_output,
              'untrusted_typmodout', ut.untrusted_typmodout
            )
            ORDER BY ut.type_schema, ut.type_name, ut.type_oid
          )
          FROM untrusted_types ut
        ),
        '[]'::jsonb
      ) AS untrusted_types_list,
      COALESCE(
        (
          SELECT pg_catalog.jsonb_array_length(pg_catalog.jsonb_agg(t.oid ORDER BY t.oid))
          FROM pg_catalog.pg_type t
        ),
        0
      ) AS total_types_checked
  ),

  routines_definition AS (
    SELECT
      spec.target_schema,
      spec.target_name,
      spec.target_signature,
      pg_catalog.jsonb_array_length(spec.target_arg_types) AS target_arg_count,
      CASE
        WHEN p.oid IS NULL THEN 'MISSING'
        WHEN p.prokind != 'f' THEN 'UNSUPPORTED_ROUTINE_KIND'
        WHEN p.prosqlbody IS NOT NULL THEN 'UNSUPPORTED_SQL_STANDARD_BODY'
        WHEN l.lanname NOT IN ('sql', 'plpgsql') THEN 'UNSUPPORTED_LANGUAGE'
        ELSE 'PRESENT'
      END AS status,
      p.oid AS routine_oid,
      p.prokind AS routine_kind,
      (p.prokind = 'f') AS is_ordinary_function,
      l.lanname AS language_name,
      p.prosecdef AS is_security_definer,
      p.provolatile AS volatility,
      p.proparallel AS parallel_safety,
      p.proisstrict AS is_strict,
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
      CASE
        WHEN p.oid IS NULL THEN '[]'::jsonb
        ELSE (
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
        )
      END AS arguments_detail,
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
      CASE
        WHEN p.oid IS NOT NULL AND p.prokind = 'f' AND p.prosqlbody IS NULL AND l.lanname IN ('sql', 'plpgsql') THEN
          pg_catalog.length(p.prosrc)
        ELSE NULL
      END AS source_body_char_length,
      CASE
        WHEN p.oid IS NOT NULL AND p.prokind = 'f' AND p.prosqlbody IS NULL AND l.lanname IN ('sql', 'plpgsql') THEN
          pg_catalog.md5(p.prosrc)
        ELSE NULL
      END AS source_body_hash,
      CASE
        WHEN p.oid IS NOT NULL AND p.prokind = 'f' AND p.prosqlbody IS NULL AND l.lanname IN ('sql', 'plpgsql') THEN
          p.prosrc
        ELSE NULL
      END AS source_body,
      'SOURCE_BODY_ONLY' AS source_type,
      'SOURCE BODY ONLY: raw SQL/PLpgSQL body (routine source text). Not full CREATE FUNCTION DDL. Search path filtered; raw routine config connection settings excluded.' AS notice
    FROM target_routines_spec spec
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.target_schema
    LEFT JOIN pg_catalog.pg_proc p ON p.pronamespace = n.oid
      AND p.proname = spec.target_name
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
    ORDER BY spec.target_schema, spec.target_name, spec.target_signature
  ),

  policy_tables_status AS (
    SELECT
      tpt.target_schema AS schema_name,
      tpt.target_table AS table_name,
      (n.oid IS NOT NULL) AS schema_exists,
      (c.oid IS NOT NULL) AS table_exists,
      c.oid AS table_oid,
      COALESCE(c.relrowsecurity, false) AS row_security_enabled,
      COALESCE(c.relforcerowsecurity, false) AS row_security_forced,
      COALESCE(
        (
          SELECT pg_catalog.jsonb_array_length(pg_catalog.jsonb_agg(pol.oid ORDER BY pol.oid))
          FROM pg_catalog.pg_policy pol
          WHERE pol.polrelid = c.oid
        ),
        0
      ) AS policy_count,
      CASE
        WHEN n.oid IS NULL THEN 'SCHEMA_MISSING'
        WHEN c.oid IS NULL THEN 'TABLE_MISSING'
        WHEN NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy pol WHERE pol.polrelid = c.oid) THEN 'NO_POLICIES'
        WHEN NOT gate.preflight_passed THEN 'BLOCKED'
        ELSE 'PRESENT'
      END AS status
    FROM target_policy_tables tpt
    CROSS JOIN type_safety_gate gate
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = tpt.target_schema
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid
      AND c.relname = tpt.target_table
      AND c.relkind IN ('r', 'p')
    ORDER BY tpt.target_schema, tpt.target_table
  ),

  policies_definition AS (
    SELECT
      tpt.target_schema AS schema_name,
      tpt.target_table AS table_name,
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
      (p.polwithcheck IS NOT NULL) AS with_check_expr_present,
      CASE
        WHEN gate.preflight_passed AND p.polqual IS NOT NULL THEN
          pg_catalog.pg_get_expr(p.polqual, p.polrelid)
        ELSE NULL
      END AS using_expr,
      CASE
        WHEN gate.preflight_passed AND p.polwithcheck IS NOT NULL THEN
          pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid)
        ELSE NULL
      END AS with_check_expr,
      CASE
        WHEN NOT gate.preflight_passed THEN 'BLOCKED'
        ELSE 'PRESENT'
      END AS status
    FROM target_policy_tables tpt
    JOIN pg_catalog.pg_namespace n ON n.nspname = tpt.target_schema
    JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = tpt.target_table
    JOIN pg_catalog.pg_policy p ON p.polrelid = c.oid
    CROSS JOIN type_safety_gate gate
    ORDER BY tpt.target_schema, tpt.target_table, p.polname
  ),

  check_constraints_definition AS (
    SELECT
      spec.target_schema AS schema_name,
      spec.target_table AS table_name,
      spec.target_constraint AS constraint_name,
      (n.oid IS NOT NULL) AS schema_exists,
      (c.oid IS NOT NULL) AS table_exists,
      (con.oid IS NOT NULL) AS constraint_exists,
      (con.conbin IS NOT NULL) AS check_expr_present,
      con.convalidated AS is_validated,
      CASE
        WHEN n.oid IS NULL THEN 'SCHEMA_MISSING'
        WHEN c.oid IS NULL THEN 'TABLE_MISSING'
        WHEN con.oid IS NULL THEN 'CONSTRAINT_MISSING'
        WHEN con.conbin IS NULL THEN 'EXPRESSION_ABSENT'
        WHEN NOT gate.preflight_passed THEN 'BLOCKED'
        ELSE 'PRESENT'
      END AS status,
      CASE
        WHEN gate.preflight_passed AND con.conbin IS NOT NULL THEN
          pg_catalog.pg_get_expr(con.conbin, con.conrelid)
        ELSE NULL
      END AS check_expr
    FROM target_checks_spec spec
    CROSS JOIN type_safety_gate gate
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.target_schema
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = spec.target_table
    LEFT JOIN pg_catalog.pg_constraint con ON con.conrelid = c.oid
      AND con.conname = spec.target_constraint
      AND con.contype = 'c'
    ORDER BY spec.target_schema, spec.target_table, spec.target_constraint
  ),

  default_expressions_definition AS (
    SELECT
      spec.target_schema AS schema_name,
      spec.target_table AS table_name,
      spec.target_column AS column_name,
      (n.oid IS NOT NULL) AS schema_exists,
      (c.oid IS NOT NULL) AS table_exists,
      (a.attname IS NOT NULL) AS column_exists,
      COALESCE(a.atthasdef, false) AS default_present,
      CASE
        WHEN n.oid IS NULL THEN 'SCHEMA_MISSING'
        WHEN c.oid IS NULL THEN 'TABLE_MISSING'
        WHEN a.attname IS NULL THEN 'COLUMN_MISSING'
        WHEN NOT COALESCE(a.atthasdef, false) AND ad.adbin IS NULL THEN 'DEFAULT_ABSENT'
        WHEN COALESCE(a.atthasdef, false) AND ad.adbin IS NULL THEN 'CATALOG_INCONSISTENT'
        WHEN NOT COALESCE(a.atthasdef, false) AND ad.adbin IS NOT NULL THEN 'CATALOG_INCONSISTENT'
        WHEN NOT gate.preflight_passed THEN 'BLOCKED'
        ELSE 'PRESENT'
      END AS status,
      CASE
        WHEN gate.preflight_passed AND ad.adbin IS NOT NULL THEN
          pg_catalog.pg_get_expr(ad.adbin, ad.adrelid)
        ELSE NULL
      END AS default_expr
    FROM target_defaults_spec spec
    CROSS JOIN type_safety_gate gate
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.target_schema
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = spec.target_table
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
      AND a.attname = spec.target_column
      AND a.attnum > 0
      AND NOT a.attisdropped
    LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = a.attrelid
      AND ad.adnum = a.attnum
    ORDER BY spec.target_schema, spec.target_table, spec.target_column
  ),

  view_definitions AS (
    SELECT
      spec.target_schema AS schema_name,
      spec.target_view AS view_name,
      (n.oid IS NOT NULL) AS schema_exists,
      (c.oid IS NOT NULL) AS view_exists,
      c.oid AS view_oid,
      c.relkind AS relation_kind,
      CASE
        WHEN n.oid IS NULL THEN 'SCHEMA_MISSING'
        WHEN c.oid IS NULL THEN 'VIEW_MISSING'
        WHEN NOT gate.preflight_passed THEN 'BLOCKED'
        ELSE 'PRESENT'
      END AS status,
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
      END AS security_reloptions,
      CASE
        WHEN gate.preflight_passed AND c.oid IS NOT NULL THEN
          pg_catalog.pg_get_viewdef(c.oid, true)
        ELSE NULL
      END AS view_definition
    FROM target_views_spec spec
    CROSS JOIN type_safety_gate gate
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.target_schema
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid
      AND c.relname = spec.target_view
      AND c.relkind = 'v'
    ORDER BY spec.target_schema, spec.target_view
  ),

  trigger_definitions AS (
    SELECT
      spec.target_schema AS schema_name,
      spec.target_table AS table_name,
      spec.target_trigger AS trigger_name,
      (n.oid IS NOT NULL) AS schema_exists,
      (c.oid IS NOT NULL) AS table_exists,
      (trig.oid IS NOT NULL) AS trigger_exists,
      trig.oid AS trigger_oid,
      trig.tgenabled AS enabled,
      trig.tgisinternal AS is_internal,
      trig.tgtype AS trigger_type_bits,
      trig.tgnargs AS num_args,
      (trig.tgnargs != 0) AS args_mismatch,
      fn_ns.nspname AS function_schema,
      fn.proname AS function_name,
      trig.tgfoid AS function_oid,
      rt.typname AS function_return_type,
      (rt.typname = 'trigger') AS is_trigger_function,
      CASE
        WHEN n.oid IS NULL THEN 'SCHEMA_MISSING'
        WHEN c.oid IS NULL THEN 'TABLE_MISSING'
        WHEN trig.oid IS NULL THEN 'TRIGGER_MISSING'
        WHEN trig.tgnargs != 0 THEN 'BLOCKED_UNEXPECTED_ARGS'
        WHEN NOT gate.preflight_passed THEN 'BLOCKED'
        ELSE 'PRESENT'
      END AS status,
      CASE
        WHEN gate.preflight_passed AND trig.oid IS NOT NULL AND trig.tgnargs = 0 THEN
          pg_catalog.pg_get_triggerdef(trig.oid, true)
        ELSE NULL
      END AS trigger_definition,
      'Non-internal application triggers only. Function returning trigger is not an ordinary business RPC. Raw trigger arguments are blocked to prevent credential leakage.' AS notice
    FROM target_triggers_spec spec
    CROSS JOIN type_safety_gate gate
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = spec.target_schema
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = spec.target_table
    LEFT JOIN pg_catalog.pg_trigger trig ON trig.tgrelid = c.oid
      AND trig.tgname = spec.target_trigger
      AND NOT trig.tgisinternal
    LEFT JOIN pg_catalog.pg_proc fn ON fn.oid = trig.tgfoid
    LEFT JOIN pg_catalog.pg_namespace fn_ns ON fn_ns.oid = fn.pronamespace
    LEFT JOIN pg_catalog.pg_type rt ON rt.oid = fn.prorettype
    ORDER BY spec.target_schema, spec.target_table, spec.target_trigger
  ),

  migration_history_discovery AS (
    SELECT
      (ns.oid IS NOT NULL) AS schema_exists,
      (c.oid IS NOT NULL) AS table_exists,
      c.oid AS table_oid,
      COALESCE(
        (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'position', a.attnum,
              'column_name', a.attname,
              'type_schema', tn.nspname,
              'type_name', t.typname,
              'not_null', a.attnotnull
            )
            ORDER BY a.attnum
          )
          FROM pg_catalog.pg_attribute a
          JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
          JOIN pg_catalog.pg_namespace tn ON tn.oid = t.typnamespace
          WHERE a.attrelid = c.oid
            AND a.attnum > 0
            AND NOT a.attisdropped
        ),
        '[]'::jsonb
      ) AS columns,
      'CATALOG_DISCOVERY_ONLY: catalog discovery for supabase_migrations.schema_migrations existence and column types only. No rows or migration versions are queried or assumed.' AS discovery_notice
    FROM (SELECT 1 AS dummy) AS d
    LEFT JOIN pg_catalog.pg_namespace ns ON ns.nspname = 'supabase_migrations'
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = ns.oid
      AND c.relname = 'schema_migrations'
      AND c.relkind = 'r'
  ),

  aggregated_sections AS (
    SELECT
      (
        SELECT pg_catalog.jsonb_build_object(
          'preflight_passed', gate.preflight_passed,
          'total_types_checked', gate.total_types_checked,
          'untrusted_types_count', pg_catalog.jsonb_array_length(gate.untrusted_types_list),
          'untrusted_types_list', gate.untrusted_types_list,
          'gate_policy', 'FAIL_CLOSED: Any non-core pg_type typoutput or nonzero typmodout routine disables all deparse expression extraction while emitting safe metadata.'
        )
        FROM type_safety_gate gate
      ) AS preflight_gate,
      (SELECT COALESCE(pg_catalog.jsonb_agg(r ORDER BY r.target_schema, r.target_name, r.target_signature), '[]'::jsonb) FROM routines_definition r) AS routines,
      (SELECT COALESCE(pg_catalog.jsonb_agg(pt ORDER BY pt.schema_name, pt.table_name), '[]'::jsonb) FROM policy_tables_status pt) AS policy_tables,
      (SELECT COALESCE(pg_catalog.jsonb_agg(p ORDER BY p.schema_name, p.table_name, p.policy_name), '[]'::jsonb) FROM policies_definition p) AS policies,
      (SELECT COALESCE(pg_catalog.jsonb_agg(c ORDER BY c.schema_name, c.table_name, c.constraint_name), '[]'::jsonb) FROM check_constraints_definition c) AS check_constraints,
      (SELECT COALESCE(pg_catalog.jsonb_agg(d ORDER BY d.schema_name, d.table_name, d.column_name), '[]'::jsonb) FROM default_expressions_definition d) AS default_expressions,
      (SELECT COALESCE(pg_catalog.jsonb_agg(v ORDER BY v.schema_name, v.view_name), '[]'::jsonb) FROM view_definitions v) AS view_definitions,
      (SELECT COALESCE(pg_catalog.jsonb_agg(t ORDER BY t.schema_name, t.table_name, t.trigger_name), '[]'::jsonb) FROM trigger_definitions t) AS trigger_definitions,
      (
        SELECT pg_catalog.jsonb_build_object(
          'schema_exists', m.schema_exists,
          'table_exists', m.table_exists,
          'table_oid', m.table_oid,
          'columns_count', pg_catalog.jsonb_array_length(m.columns),
          'columns', m.columns,
          'discovery_notice', m.discovery_notice
        )
        FROM migration_history_discovery m
      ) AS migration_history_discovery
  )

SELECT
  pg_catalog.jsonb_build_object(
    'meta', pg_catalog.jsonb_build_object(
      'format_version', '1.0.0',
      'captured_at', pg_catalog.statement_timestamp(),
      'server_version', pg_catalog.version(),
      'server_version_num', pg_catalog.current_setting('server_version_num'),
      'current_database', pg_catalog.current_database(),
      'execution_current_user', CURRENT_USER,
      'execution_session_user', SESSION_USER,
      'snapshot_nature', 'READONLY_POINT_IN_TIME_DEFINITION_AUDIT',
      'preflight_passed', (sec.preflight_gate->>'preflight_passed')::boolean,
      'target_counts_summary', pg_catalog.jsonb_build_object(
        'routines_target_count', 9,
        'policy_tables_target_count', 11,
        'check_constraints_target_count', 2,
        'default_expressions_target_count', 5,
        'view_definitions_target_count', 1,
        'trigger_definitions_target_count', 1
      ),
      'notice', 'Database name postgres does not verify Supabase project identity. Verify project ref manually. Target definitions contain sensitive business logic and plaintext expressions. Operator must preview locally and redact before sharing. No execution history proof.'
    ),
    'preflight_gate', sec.preflight_gate,
    'counts', pg_catalog.jsonb_build_object(
      'routines_count', pg_catalog.jsonb_array_length(sec.routines),
      'policy_tables_count', pg_catalog.jsonb_array_length(sec.policy_tables),
      'policies_count', pg_catalog.jsonb_array_length(sec.policies),
      'check_constraints_count', pg_catalog.jsonb_array_length(sec.check_constraints),
      'default_expressions_count', pg_catalog.jsonb_array_length(sec.default_expressions),
      'view_definitions_count', pg_catalog.jsonb_array_length(sec.view_definitions),
      'trigger_definitions_count', pg_catalog.jsonb_array_length(sec.trigger_definitions),
      'migration_history_columns_count', pg_catalog.jsonb_array_length(sec.migration_history_discovery->'columns')
    ),
    'routines', sec.routines,
    'policy_tables', sec.policy_tables,
    'policies', sec.policies,
    'check_constraints', sec.check_constraints,
    'default_expressions', sec.default_expressions,
    'view_definitions', sec.view_definitions,
    'trigger_definitions', sec.trigger_definitions,
    'migration_history_discovery', sec.migration_history_discovery
  ) AS definition_audit_payload
FROM aggregated_sections sec;
