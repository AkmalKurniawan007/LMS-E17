-- ====================================================================
-- DIAGNOSTIK READ-ONLY: marketing_security_preflight.sql
-- FASE 1: PRA-SYARAT PEMERIKSAAN METADATA SEBELUM APLIKASI KEAMANAN
--
-- PANDUAN PENGGUNA:
-- 1. Kueri ini bersifat 100% READ-ONLY (SELECT murni tanpa mutasi/SET ROLE/transaksi).
-- 2. Menghasilkan TEPAT SATU RESULT SET dengan kolom:
--      category text, object_name text, detail jsonb
-- 3. Dapat disalin ke SQL Editor Supabase dan diekspor langsung sebagai berkas CSV.
-- 4. Kueri ini HANYA membaca metadata sistem katalog (pg_catalog, information_schema).
--    TIDAK mengambil data baris pengguna, transaksi pesanan, nomor telepon, atau data PII.
-- 5. PERINGATAN REDAKSI: Output definisi fungsi (pg_proc) memuat kode sumber PL/pgSQL.
--    Jika ada kredensial atau rahasia yang pernah di-hardcode di dalam fungsi database,
--    harap lakukan redaksi (sensor) sebelum membagikan hasil ekspor CSV ke tim lain.
--
-- JANGAN MENJALANKAN MIGRASI MUTASI SEBELUM HASIL PREFLIGHT INI DIVERIFIKASI!
-- ====================================================================

-- 1. Versi Database Mesin PostgreSQL
SELECT 
  'system'::text AS category,
  'postgresql_version'::text AS object_name,
  jsonb_build_object(
    'version', version(),
    'server_version_num', current_setting('server_version_num')
  ) AS detail

UNION ALL

-- 2. Status Row Level Security (RLS) pada Tabel Terkait
SELECT
  'table_rls_status'::text AS category,
  (n.nspname || '.' || c.relname)::text AS object_name,
  jsonb_build_object(
    'schema', n.nspname,
    'table_name', c.relname,
    'rls_enabled', c.relrowsecurity,
    'rls_forced', c.relforcerowsecurity
  ) AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE (
  (n.nspname = 'public' AND c.relname IN (
    'payment_accounts',
    'checkout_orders',
    'video_access',
    'marketing_leads',
    'marketing_page_views',
    'marketing_programs',
    'marketing_program_tiers',
    'marketing_program_curriculum',
    'users',
    'enrollments',
    'batches'
  ))
  OR (n.nspname = 'storage' AND c.relname = 'objects')
)
AND c.relkind = 'r'

UNION ALL

-- 3. Metadata View marketing_leads_crm (Definition, Reloptions, Security Invoker)
SELECT
  'view_crm'::text AS category,
  (n.nspname || '.' || c.relname)::text AS object_name,
  jsonb_build_object(
    'schema', n.nspname,
    'view_name', c.relname,
    'reloptions', c.reloptions,
    'is_security_invoker', (c.reloptions IS NOT NULL AND 'security_invoker=true' = ANY(c.reloptions)),
    'definition', pg_get_viewdef(c.oid, true)
  ) AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname = 'marketing_leads_crm' AND c.relkind = 'v'

UNION ALL

-- 4. Pemicu Aktif (Triggers) & Definisi Fungsi Pemicu Terkait
SELECT
  'trigger_definition'::text AS category,
  (n.nspname || '.' || c.relname || '.' || tg.tgname)::text AS object_name,
  jsonb_build_object(
    'table_schema', n.nspname,
    'table_name', c.relname,
    'trigger_name', tg.tgname,
    'tgenabled', tg.tgenabled,
    'timing_type', tg.tgtype,
    'function_schema', n_proc.nspname,
    'function_name', p.proname,
    'trigger_def', pg_get_triggerdef(tg.oid, true),
    'function_def', pg_get_functiondef(p.oid)
  ) AS detail
FROM pg_trigger tg
JOIN pg_class c ON c.oid = tg.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = tg.tgfoid
JOIN pg_namespace n_proc ON n_proc.oid = p.pronamespace
WHERE NOT tg.tgisinternal
  AND (
    (n.nspname = 'public' AND c.relname IN ('users', 'checkout_orders', 'marketing_leads', 'enrollments'))
    OR (n.nspname = 'auth' AND c.relname = 'users')
  )

UNION ALL

-- 5. Struktur Kolom Information Schema (Memastikan Kolom tier, payment_proof_url, dll.)
SELECT
  'column_metadata'::text AS category,
  (table_schema || '.' || table_name || '.' || column_name)::text AS object_name,
  jsonb_build_object(
    'table_schema', table_schema,
    'table_name', table_name,
    'column_name', column_name,
    'ordinal_position', ordinal_position,
    'data_type', data_type,
    'udt_name', udt_name,
    'is_nullable', is_nullable,
    'column_default', column_default
  ) AS detail
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'enrollments',
    'checkout_orders',
    'users',
    'marketing_programs',
    'marketing_program_tiers',
    'marketing_program_curriculum'
  )

UNION ALL

-- 6. Batasan Tabel (Constraints: CHECK, FK, UNIQUE, PK)
SELECT
  'constraint_metadata'::text AS category,
  (n.nspname || '.' || c.relname || '.' || con.conname)::text AS object_name,
  jsonb_build_object(
    'table_schema', n.nspname,
    'table_name', c.relname,
    'constraint_name', con.conname,
    'constraint_type', con.contype,
    'definition', pg_get_constraintdef(con.oid, true)
  ) AS detail
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('checkout_orders', 'enrollments', 'users', 'payment_accounts')

UNION ALL

-- 7. Hak Akses Tabel (Table Privileges: SELECT, INSERT, UPDATE, DELETE)
SELECT
  'table_privilege'::text AS category,
  (table_schema || '.' || table_name || '.' || grantee || '.' || privilege_type)::text AS object_name,
  jsonb_build_object(
    'grantee', grantee,
    'table_schema', table_schema,
    'table_name', table_name,
    'privilege_type', privilege_type,
    'is_grantable', is_grantable
  ) AS detail
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name IN ('checkout_orders', 'users', 'payment_accounts', 'marketing_leads', 'marketing_leads_crm')
  AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')

UNION ALL

-- 8. Hak Akses Kolom (Column Privileges: Verifikasi Potensi Update Bebas pada payment_proof_url/amount)
SELECT
  'column_privilege'::text AS category,
  (table_schema || '.' || table_name || '.' || column_name || '.' || grantee || '.' || privilege_type)::text AS object_name,
  jsonb_build_object(
    'grantee', grantee,
    'table_schema', table_schema,
    'table_name', table_name,
    'column_name', column_name,
    'privilege_type', privilege_type,
    'is_grantable', is_grantable
  ) AS detail
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name IN ('checkout_orders', 'users', 'payment_accounts')
  AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')

UNION ALL

-- 9. Hak Akses Skema public (Verifikasi Izin CREATE pada skema public)
SELECT
  'schema_privilege'::text AS category,
  ('public.' || r.rolname)::text AS object_name,
  jsonb_build_object(
    'schema_name', 'public',
    'role_name', r.rolname,
    'can_create', has_schema_privilege(r.rolname, 'public', 'CREATE'),
    'can_usage', has_schema_privilege(r.rolname, 'public', 'USAGE')
  ) AS detail
FROM (
  VALUES ('anon'), ('authenticated'), ('service_role')
) AS r(rolname)

UNION ALL

-- PUBLIC adalah pseudo-role ACL (grantee = 0), bukan role login untuk has_schema_privilege.
SELECT
  'schema_privilege'::text,
  'public.PUBLIC'::text,
  jsonb_build_object(
    'schema_name', 'public',
    'role_name', 'PUBLIC',
    'can_create', COALESCE(bool_or(a.privilege_type = 'CREATE'), false),
    'can_usage', COALESCE(bool_or(a.privilege_type = 'USAGE'), false)
  )
FROM pg_namespace n
CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) AS a
WHERE n.nspname = 'public' AND a.grantee = 0

UNION ALL

-- 10. Hak Akses & Konfigurasi Fungsi Database (Functions ACL, search_path, Security Definer)
SELECT
  'function_metadata'::text AS category,
  (n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')')::text AS object_name,
  jsonb_build_object(
    'schema', n.nspname,
    'function_name', p.proname,
    'arguments', pg_get_function_identity_arguments(p.oid),
    'security_definer', p.prosecdef,
    'configuration', p.proconfig,
    'owner', pg_get_userbyid(p.proowner),
    'permissions', p.proacl::text[],
    'definition', pg_get_functiondef(p.oid)
  ) AS detail
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'sync_curriculum_lms_and_marketing',
    'confirm_checkout_order',
    'ensure_marketing_profile',
    'guard_users_role',
    'app_is_admin',
    'app_my_role'
  )

ORDER BY category, object_name;
