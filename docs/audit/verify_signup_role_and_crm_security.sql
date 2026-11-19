-- ====================================================================
-- DIAGNOSTIK VERIFIKASI READ-ONLY: verify_signup_role_and_crm_security.sql
-- FASE 3: VERIFIKASI KEAMANAN PERAN PENDAFTARAN & INTEGRASI CRM
--
-- TARGET: Proyek Supabase 'e17course-staging' (SETELAH 20261019000003 DIAPLIKASIKAN)
-- SIFAT: 100% READ-ONLY (Tepat satu kueri SELECT murni, zero mutations)
-- HASIL: TEPAT 10 BARIS RESULT SET (Expected-driven scalar evaluation)
--        Kolom: category, metric_name, expected_value, actual_value, match_status, detail
--
-- DESAIN RESILIENT:
-- Menggunakan daftar target ekspektasi tetap (expected-driven table) dengan scalar
-- subqueries. Jika objek, trigger, atau fungsi hilang di database target, metrik
-- TIDAK AKAN HILANG melainkan bernilai 'missing'/'false' dan menghasilkan status 'FAIL'.
-- ====================================================================

WITH expected_metrics AS (
  SELECT * FROM (VALUES
    ('column_default',   'users_role_dropped_default_and_nullable',         'true', 'Default role harus dilepas dan kolom tetap nullable (YES)'),
    ('function_config',  'handle_new_user_search_path_empty',                'true', 'search_path harus kosong pada public.handle_new_user()'),
    ('function_config',  'guard_users_role_search_path_empty',               'true', 'search_path harus kosong pada public.guard_users_role()'),
    ('function_config',  'handle_marketing_signup_search_path_empty',        'true', 'search_path harus kosong pada public.handle_marketing_signup()'),
    ('function_config',  'ensure_marketing_profile_search_path_empty',       'true', 'search_path harus kosong pada public.ensure_marketing_profile()'),
    ('function_acl',     'ensure_marketing_profile_anon_revoked',            'true', 'Izin EXECUTE peran anon harus dicabut dari ensure_marketing_profile()'),
    ('function_acl',     'ensure_marketing_profile_authenticated_granted',   'true', 'Izin EXECUTE peran authenticated harus diberikan ke ensure_marketing_profile()'),
    ('trigger_binding',  'guard_users_role_trg_active_and_bound',            'true', 'Trigger guard_users_role_trg aktif (O) dan terikat ke public.guard_users_role'),
    ('trigger_binding',  'on_auth_user_created_active_and_bound',            'true', 'Trigger on_auth_user_created aktif (O) dan terikat ke public.handle_new_user'),
    ('trigger_binding',  'on_marketing_signup_active_and_bound',             'true', 'Trigger on_marketing_signup aktif (O) dan terikat ke public.handle_marketing_signup')
  ) AS t(category, metric_name, expected_value, description)
),
evaluations AS (
  SELECT
    metric_name,
    CASE metric_name
      -- 1. users.role default dropped and nullable
      WHEN 'users_role_dropped_default_and_nullable' THEN (
        SELECT CASE 
          WHEN count(*) = 1 AND bool_and(column_default IS NULL AND is_nullable = 'YES'
            AND udt_schema = 'public' AND udt_name = 'user_role') THEN 'true'
          ELSE 'false'
        END
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'role'
      )

      -- 2. handle_new_user search_path empty
      WHEN 'handle_new_user_search_path_empty' THEN (
        SELECT COALESCE((
          SELECT CASE WHEN 'search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig) THEN 'true' ELSE 'false' END
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'handle_new_user' AND pg_get_function_identity_arguments(p.oid) = ''
        ), 'missing')
      )

      -- 3. guard_users_role search_path empty
      WHEN 'guard_users_role_search_path_empty' THEN (
        SELECT COALESCE((
          SELECT CASE WHEN 'search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig) THEN 'true' ELSE 'false' END
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'guard_users_role' AND pg_get_function_identity_arguments(p.oid) = ''
        ), 'missing')
      )

      -- 4. handle_marketing_signup search_path empty
      WHEN 'handle_marketing_signup_search_path_empty' THEN (
        SELECT COALESCE((
          SELECT CASE WHEN 'search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig) THEN 'true' ELSE 'false' END
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'handle_marketing_signup' AND pg_get_function_identity_arguments(p.oid) = ''
        ), 'missing')
      )

      -- 5. ensure_marketing_profile search_path empty
      WHEN 'ensure_marketing_profile_search_path_empty' THEN (
        SELECT COALESCE((
          SELECT CASE WHEN 'search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig) THEN 'true' ELSE 'false' END
          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = 'ensure_marketing_profile' AND pg_get_function_identity_arguments(p.oid) = ''
        ), 'missing')
      )

      -- 6. ensure_marketing_profile anon revoked
      WHEN 'ensure_marketing_profile_anon_revoked' THEN (
        CASE 
          WHEN to_regprocedure('public.ensure_marketing_profile()') IS NULL THEN 'missing'
          WHEN has_function_privilege('anon', 'public.ensure_marketing_profile()', 'EXECUTE') THEN 'false'
          ELSE 'true'
        END
      )

      -- 7. ensure_marketing_profile authenticated granted
      WHEN 'ensure_marketing_profile_authenticated_granted' THEN (
        CASE 
          WHEN to_regprocedure('public.ensure_marketing_profile()') IS NULL THEN 'missing'
          WHEN has_function_privilege('authenticated', 'public.ensure_marketing_profile()', 'EXECUTE') THEN 'true'
          ELSE 'false'
        END
      )

      -- 8. guard_users_role_trg active and bound
      WHEN 'guard_users_role_trg_active_and_bound' THEN (
        SELECT CASE 
          WHEN count(*) = 1 THEN 'true'
          ELSE 'false'
        END
        FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid
        JOIN pg_namespace np ON np.oid = p.pronamespace
        WHERE n.nspname = 'public' AND c.relname = 'users'
          AND tg.tgname = 'guard_users_role_trg' AND tg.tgenabled = 'O' AND tg.tgtype = 23
          AND np.nspname = 'public' AND p.proname = 'guard_users_role'
      )

      -- 9. on_auth_user_created active and bound
      WHEN 'on_auth_user_created_active_and_bound' THEN (
        SELECT CASE 
          WHEN count(*) = 1 THEN 'true'
          ELSE 'false'
        END
        FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid
        JOIN pg_namespace np ON np.oid = p.pronamespace
        WHERE n.nspname = 'auth' AND c.relname = 'users'
          AND tg.tgname = 'on_auth_user_created' AND tg.tgenabled = 'O' AND tg.tgtype = 5
          AND np.nspname = 'public' AND p.proname = 'handle_new_user'
      )

      -- 10. on_marketing_signup active and bound
      WHEN 'on_marketing_signup_active_and_bound' THEN (
        SELECT CASE 
          WHEN count(*) = 1 THEN 'true'
          ELSE 'false'
        END
        FROM pg_trigger tg
        JOIN pg_class c ON c.oid = tg.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = tg.tgfoid
        JOIN pg_namespace np ON np.oid = p.pronamespace
        WHERE n.nspname = 'auth' AND c.relname = 'users'
          AND tg.tgname = 'on_marketing_signup' AND tg.tgenabled = 'O' AND tg.tgtype = 5
          AND np.nspname = 'public' AND p.proname = 'handle_marketing_signup'
      )
    END AS actual_value
  FROM expected_metrics
)
SELECT
  em.category,
  em.metric_name,
  em.expected_value,
  ev.actual_value,
  CASE
    WHEN ev.actual_value = em.expected_value THEN 'PASS'
    ELSE 'FAIL'
  END AS match_status,
  jsonb_build_object(
    'description', em.description,
    'expected', em.expected_value,
    'actual', ev.actual_value
  ) AS detail
FROM expected_metrics em
JOIN evaluations ev ON ev.metric_name = em.metric_name
ORDER BY em.category, em.metric_name;
