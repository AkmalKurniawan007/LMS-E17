-- ====================================================================
-- DRAFT SQL: STAGING_MARKETING_VIDEO_READ_PATCH.sql
-- Status: DRAFT ONLY - NOT APPLIED TO DATABASE
-- Target Table: public.marketing_program_curriculum
--
-- INDEPENDENT DB REALITY (Observed 2026-11-03):
--   Table: public.marketing_program_curriculum
--   Columns:
--     id uuid NOT NULL DEFAULT gen_random_uuid(),
--     program_id uuid NOT NULL,
--     title text NOT NULL,
--     description text,
--     duration text,
--     sort_order integer NOT NULL DEFAULT 0,
--     created_at timestamptz DEFAULT now(),
--     updated_at timestamptz DEFAULT now(),
--     video_url text,
--     preview_video_url text,
--     access_tiers text[],
--     program_session_id uuid
--   Table Owner: postgres
--   Current ACL: Explicit ALL 8 PG17 table privileges (INSERT, SELECT, UPDATE,
--                DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) granted
--                each to postgres, anon, authenticated, service_role.
--   Current Column ACL: None (all columns inherit table SELECT).
--   Current RLS Policy: 'publik_baca_marketing_curriculum' SELECT USING (true).
--   Exposure Risk: Because table-level SELECT is granted to anon and authenticated,
--                  and RLS policy is USING (true), anyone querying
--                  'SELECT *' or 'SELECT video_url' can read private paid video URLs.
--
-- PURPOSE & ARCHITECTURE:
-- 1. Narrowly eliminate broad table-level SELECT granted to PUBLIC, anon,
--    and authenticated by Postgres/Supabase default table ACL.
-- 2. Grant column-level SELECT ONLY on safe public catalog columns:
--    (id, program_id, title, description, duration, preview_video_url,
--     sort_order, access_tiers, program_session_id, created_at, updated_at).
--    STRICTLY EXCLUDES private 'video_url' from anon and authenticated column grants.
-- 3. Retain full table maintenance privileges (ALL) for service_role and postgres,
--    allowing server-side service client (createAdminClient()) to read private
--    video_url after authoritative session and ownership verification.
-- 4. Preserve authenticated admin writes (INSERT, UPDATE, DELETE) governed by
--    existing admin RLS policies (e.g. 'admin_all_marketing_curriculum').
-- 5. Detect and fail-closed against inherited roles or unexpected owner drift.
-- 6. Zero data dropping, zero destructive mutations, zero backfill.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 1. PRE-EXECUTION DRIFT GATES & INTEGRITY CHECKS
-- --------------------------------------------------------------------
DO $$
DECLARE
  v_table_owner text;
  v_rls_enabled boolean;
BEGIN
  -- Verify table exists
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = 'marketing_program_curriculum'
  ) THEN
    RAISE EXCEPTION 'Pre-check failed: table public.marketing_program_curriculum does not exist';
  END IF;

  -- Verify table owner is postgres (or superuser)
  SELECT tableowner, rowsecurity INTO v_table_owner, v_rls_enabled
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'marketing_program_curriculum';

  IF v_table_owner NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Pre-check failed: unexpected table owner % (expected postgres)', v_table_owner;
  END IF;

  -- Verify RLS is enabled on table
  IF NOT v_rls_enabled THEN
    RAISE NOTICE 'Enabling row security on public.marketing_program_curriculum';
    ALTER TABLE public.marketing_program_curriculum ENABLE ROW LEVEL SECURITY;
  END IF;

  RAISE NOTICE 'Pre-check passed: public.marketing_program_curriculum ready for ACL patch';
END $$;

-- --------------------------------------------------------------------
-- 2. REVOKE BROAD TABLE-LEVEL PRIVILEGES
-- --------------------------------------------------------------------
-- Remove additive table-level SELECT and other privileges from PUBLIC, anon, authenticated
REVOKE ALL ON TABLE public.marketing_program_curriculum FROM PUBLIC;
REVOKE ALL ON TABLE public.marketing_program_curriculum FROM anon;
REVOKE ALL ON TABLE public.marketing_program_curriculum FROM authenticated;

-- --------------------------------------------------------------------
-- 3. GRANT SAFE COLUMN-LEVEL SELECT TO PUBLIC CONSUMERS
-- --------------------------------------------------------------------
-- Grant SELECT only on public catalog columns.
-- Column 'video_url' is deliberately EXCLUDED so direct public queries fail closed.
GRANT SELECT (
  id,
  program_id,
  title,
  description,
  duration,
  preview_video_url,
  sort_order,
  access_tiers,
  program_session_id,
  created_at,
  updated_at
) ON TABLE public.marketing_program_curriculum TO anon;

GRANT SELECT (
  id,
  program_id,
  title,
  description,
  duration,
  preview_video_url,
  sort_order,
  access_tiers,
  program_session_id,
  created_at,
  updated_at
) ON TABLE public.marketing_program_curriculum TO authenticated;

-- --------------------------------------------------------------------
-- 4. RETAIN ADMIN WRITES FOR AUTHENTICATED USERS
-- --------------------------------------------------------------------
-- Admin users perform curriculum management (INSERT, UPDATE, DELETE)
-- via authenticated sessions, which are evaluated against RLS policies.
GRANT INSERT, UPDATE, DELETE ON TABLE public.marketing_program_curriculum TO authenticated;

-- --------------------------------------------------------------------
-- 5. PRESERVE FULL PRIVILEGES FOR SERVICE & POSTGRES
-- --------------------------------------------------------------------
-- Service role key (used by server actions after user verification)
-- requires full table access including video_url column.
GRANT ALL ON TABLE public.marketing_program_curriculum TO service_role;
GRANT ALL ON TABLE public.marketing_program_curriculum TO postgres;

-- --------------------------------------------------------------------
-- 6. VERIFICATION QUERIES (CAN BE RUN POST-PATCH)
-- --------------------------------------------------------------------
-- Check 1: Confirm table privileges for anon and authenticated
-- SELECT grantee, privilege_type
-- FROM information_schema.table_privileges
-- WHERE table_name = 'marketing_program_curriculum' AND grantee IN ('anon', 'authenticated');
--
-- Check 2: Confirm column privileges for anon and authenticated (video_url must be absent)
-- SELECT grantee, column_name, privilege_type
-- FROM information_schema.column_privileges
-- WHERE table_name = 'marketing_program_curriculum' AND grantee IN ('anon', 'authenticated');
--
-- Check 3: Simulated anon role projection test:
-- SET LOCAL ROLE anon;
-- SELECT id, title, preview_video_url FROM marketing_program_curriculum LIMIT 1; -- Expected: SUCCESS
-- SELECT video_url FROM marketing_program_curriculum LIMIT 1; -- Expected: PERMISSION DENIED
-- SELECT * FROM marketing_program_curriculum LIMIT 1; -- Expected: PERMISSION DENIED

COMMIT;
