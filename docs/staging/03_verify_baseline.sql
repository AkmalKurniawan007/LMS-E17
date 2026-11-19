-- ====================================================================
-- STAGING BASELINE VERIFIKASI: 03_verify_baseline.sql
-- TARGET: Supabase Project 'e17course-staging'
--
-- SIFAT: 100% READ-ONLY (Tepat satu kueri SELECT murni, zero mutations)
-- HASIL: TEPAT SATU RESULT SET dengan kolom:
--        category, metric_name, expected_value, actual_value, match_status, detail
--
-- KRITERIA KELULUSAN STAGING BASELINE:
-- - 0 baris dengan match_status = 'FAIL'.
-- - 16 metrik bertanda status 'PASS'.
-- - 2 metrik sistem bertanda status 'INFO' (informational: version & extensions).
-- ====================================================================

WITH metrics AS (
  -- 1. Enum Types (Expected: 9)
  SELECT
    'schema_objects'::text AS category,
    'enums_count'::text AS metric_name,
    '9'::text AS expected_value,
    (SELECT count(*)::text FROM pg_type t
     JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public'
       AND t.typname IN (
         'attendance_source', 'certificate_status', 'chat_room_type',
         'enrollment_status', 'material_type', 'question_type',
         'session_format', 'user_role', 'weight_request_status'
       )) AS actual_value,
    'Enum types di skema public'::text AS description

  UNION ALL

  -- 2. Tables in public (Expected: 46)
  SELECT
    'schema_objects',
    'public_tables_count',
    '46',
    (SELECT count(*)::text FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'),
    'Tabel fisik pada skema public'

  UNION ALL

  -- 3. Views in public (Expected: 1 - marketing_leads_crm)
  SELECT
    'schema_objects',
    'public_views_count',
    '1',
    (SELECT count(*)::text FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'v'),
    'SQL view marketing_leads_crm'

  UNION ALL

  -- 4. Functions in public (Expected: 14)
  SELECT
    'schema_objects',
    'public_functions_count',
    '14',
    (SELECT count(*)::text FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'),
    'Fungsi database pada skema public'

  UNION ALL

  -- 5. RLS Policies on public tables (Expected: 155)
  SELECT
    'security_policies',
    'public_policies_count',
    '155',
    (SELECT count(*)::text FROM pg_policies WHERE schemaname = 'public'),
    'Row Level Security policies pada tabel public'

  UNION ALL

  -- 6. Triggers on public tables (Expected: 5 non-internal)
  SELECT
    'triggers',
    'public_triggers_count',
    '5',
    (SELECT count(*)::text FROM pg_trigger tg
     JOIN pg_class c ON c.oid = tg.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND NOT tg.tgisinternal),
    'Pemicu non-internal pada tabel public'

  UNION ALL

  -- 7. Triggers on auth.users (Expected: 2)
  SELECT
    'triggers',
    'auth_triggers_count',
    '2',
    (SELECT count(*)::text FROM pg_trigger tg
     JOIN pg_class c ON c.oid = tg.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'auth' AND c.relname = 'users'
       AND tg.tgname IN ('on_auth_user_created', 'on_marketing_signup')),
    'Pemicu kustom pada tabel auth.users'

  UNION ALL

  -- 8. Storage RLS Policies (Expected: 28 on storage.objects)
  SELECT
    'security_policies',
    'storage_policies_count',
    '28',
    (SELECT count(*)::text FROM pg_policies
     WHERE schemaname = 'storage' AND tablename = 'objects'),
    'Kebijakan RLS pada tabel storage.objects'

  UNION ALL

  -- 9. Storage Bucket Test (Expected: 1 bucket 'payment-proofs')
  SELECT
    'storage',
    'payment_proofs_bucket_exists',
    '1',
    (SELECT count(*)::text FROM storage.buckets WHERE id = 'payment-proofs'),
    'Bucket storage uji staging payment-proofs'

  UNION ALL

  -- 10. Storage Objects Count (Expected: 0 on fresh staging)
  SELECT
    'storage',
    'storage_objects_rows',
    '0',
    (SELECT count(*)::text FROM storage.objects),
    'Jumlah berkas pada storage.objects (wajib 0 pada baseline awal)'

  UNION ALL

  -- 11. Auth Users Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'auth_users_rows',
    '0',
    (SELECT count(*)::text FROM auth.users),
    'Jumlah akun pada auth.users (wajib 0 pada baseline awal)'

  UNION ALL

  -- 12. Public Users Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'public_users_rows',
    '0',
    (SELECT count(*)::text FROM public.users),
    'Jumlah baris data pada public.users (wajib 0 pada baseline awal)'

  UNION ALL

  -- 13. Checkout Orders Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'checkout_orders_rows',
    '0',
    (SELECT count(*)::text FROM public.checkout_orders),
    'Jumlah baris data pada public.checkout_orders'

  UNION ALL

  -- 14. Marketing Leads Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'marketing_leads_rows',
    '0',
    (SELECT count(*)::text FROM public.marketing_leads),
    'Jumlah baris data pada public.marketing_leads'

  UNION ALL

  -- 15. Enrollments Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'enrollments_rows',
    '0',
    (SELECT count(*)::text FROM public.enrollments),
    'Jumlah baris data pada public.enrollments'

  UNION ALL

  -- 16. Video Access Row Count (Expected: 0)
  SELECT
    'data_cleanliness',
    'video_access_rows',
    '0',
    (SELECT count(*)::text FROM public.video_access),
    'Jumlah baris data pada public.video_access'

  UNION ALL

  -- 17. Database Server Version (Informational)
  SELECT
    'system_info',
    'postgresql_version',
    'INFO',
    split_part(version(), ' ', 2),
    version()

  UNION ALL

  -- 18. Installed Extensions (Informational)
  SELECT
    'system_info',
    'extensions_installed',
    'INFO',
    (SELECT count(*)::text FROM pg_extension),
    (SELECT string_agg(extname, ', ' ORDER BY extname) FROM pg_extension)
)
SELECT
  category,
  metric_name,
  expected_value,
  actual_value,
  CASE
    WHEN expected_value = 'INFO' THEN 'INFO'
    WHEN expected_value = actual_value THEN 'PASS'
    ELSE 'FAIL'
  END AS match_status,
  jsonb_build_object(
    'description', description,
    'expected', expected_value,
    'actual', actual_value
  ) AS detail
FROM metrics
ORDER BY
  CASE category
    WHEN 'schema_objects' THEN 1
    WHEN 'security_policies' THEN 2
    WHEN 'triggers' THEN 3
    WHEN 'storage' THEN 4
    WHEN 'data_cleanliness' THEN 5
    ELSE 6
  END,
  metric_name;
