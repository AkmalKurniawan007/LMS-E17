-- ============================================================================
-- UNIFIED STAGING TIER AND MODULE COMMERCE PATCH
-- Target: PostgreSQL 17 / Supabase Staging
-- Scope:
--   Part 1: Enrollments Tier Fix (S2 Targeted Checkout Hardening)
--   Part 2: Modular Course Commerce (Foundation Schema & Entitlements)
-- Execution: Single Atomic Transaction (BEGIN ... COMMIT)
-- Invariants:
--   - No unverified legacy row promotion (NULL stays NULL).
--   - No privileged exceptions in guard_enrollment_tier_required.
--   - Explicit composite FK bindings and strict ACL / RLS on commerce tables.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. TRANSACTION SETUP & SEARCH PATH SAFETY
-- ----------------------------------------------------------------------------

SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. PRE-EXECUTION PREREQUISITE ASSERTIONS
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  -- 1.1 Assert PostgreSQL 17.x strictly (>= 170000 and < 180000)
  IF current_setting('server_version_num')::integer < 170000 OR current_setting('server_version_num')::integer >= 180000 THEN
    RAISE EXCEPTION 'Requires PostgreSQL 17.x (>= 170000 and < 180000). Detected version: %', current_setting('server_version');
  END IF;

  -- 1.2 Assert prerequisite table: public.enrollments(id uuid)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    WHERE n.nspname = 'public'
      AND c.relname = 'enrollments'
      AND c.relkind = 'r'
      AND a.attname = 'id'
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND t.typname = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.enrollments(id uuid) not found';
  END IF;

  -- 1.3 Assert prerequisite table: public.users(id uuid)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    WHERE n.nspname = 'public'
      AND c.relname = 'users'
      AND c.relkind = 'r'
      AND a.attname = 'id'
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND t.typname = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.users(id uuid) not found';
  END IF;

  -- 1.4 Assert prerequisite table: public.marketing_programs(id uuid)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    WHERE n.nspname = 'public'
      AND c.relname = 'marketing_programs'
      AND c.relkind = 'r'
      AND a.attname = 'id'
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND t.typname = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.marketing_programs(id uuid) not found';
  END IF;

  -- 1.5 Assert prerequisite table: public.checkout_orders(id uuid)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    WHERE n.nspname = 'public'
      AND c.relname = 'checkout_orders'
      AND c.relkind = 'r'
      AND a.attname = 'id'
      AND a.attnum > 0
      AND NOT a.attisdropped
      AND t.typname = 'uuid'
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.checkout_orders(id uuid) not found';
  END IF;

  -- 1.6 Assert prerequisite helper function: public.app_is_admin()
  IF to_regprocedure('public.app_is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Prerequisite helper public.app_is_admin() not found';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- PART 1: ENROLLMENTS TIER FIX & MUTATION SECURITY (S2)
-- ----------------------------------------------------------------------------

-- 1.1 Add tier text column nullable without default (preserves legacy unverified NULL rows)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'tier'
      AND NOT attisdropped
  ) THEN
    ALTER TABLE public.enrollments ADD COLUMN tier text NULL;
  END IF;
END $$;

-- 1.2 Domain check constraint on tier
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_verified_tier_check'
  ) THEN
    ALTER TABLE public.enrollments ADD CONSTRAINT enrollments_verified_tier_check
      CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'));
  END IF;
END $$;

-- 1.3 Trigger Function: guard_enrollment_tier_required()
-- INVARIANT: NO PRIVILEGED EXCEPTIONS.
-- Disallows INSERT with NULL tier across all roles (including postgres/service_role).
-- Disallows UPDATE from verified tier back to NULL.
-- Preserves existing legacy NULL on unrelated column updates.
CREATE OR REPLACE FUNCTION public.guard_enrollment_tier_required()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.tier IS NULL THEN
    RAISE EXCEPTION 'Tier enrollment wajib dipilih secara eksplisit' USING ERRCODE = '23514';
  ELSIF TG_OP = 'UPDATE' AND OLD.tier IS NOT NULL AND NEW.tier IS NULL THEN
    RAISE EXCEPTION 'Tier enrollment terverifikasi tidak boleh dikosongkan' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_enrollment_tier_required() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_enrollment_tier_required_trg ON public.enrollments;
CREATE TRIGGER guard_enrollment_tier_required_trg
  BEFORE INSERT OR UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_tier_required();

-- 1.4 Trigger Function: guard_enrollment_mutation()
-- Enforces that authenticated mutations require valid admin identity.
-- Trusted maintenance roles (postgres, service_role, supabase_admin) execute system provisioning.
CREATE OR REPLACE FUNCTION public.guard_enrollment_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_effective_role text;
BEGIN
  v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);
  IF v_effective_role NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
      RAISE EXCEPTION 'Akses ditolak: Perubahan enrollment hanya boleh dilakukan oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_enrollment_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_enrollment_mutation_trg ON public.enrollments;
CREATE TRIGGER guard_enrollment_mutation_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_mutation();

-- 1.5 RLS Policy Normalization on public.enrollments
DROP POLICY IF EXISTS "Allow insert for authenticated users" ON public.enrollments;
DROP POLICY IF EXISTS "Allow update for authenticated users" ON public.enrollments;
DROP POLICY IF EXISTS "Allow delete for authenticated users" ON public.enrollments;

DROP POLICY IF EXISTS enrollments_admin_insert ON public.enrollments;
CREATE POLICY enrollments_admin_insert ON public.enrollments
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());

DROP POLICY IF EXISTS enrollments_admin_update ON public.enrollments;
CREATE POLICY enrollments_admin_update ON public.enrollments
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin())
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());

DROP POLICY IF EXISTS enrollments_admin_delete ON public.enrollments;
CREATE POLICY enrollments_admin_delete ON public.enrollments
  FOR DELETE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin());

-- 1.6 ACL Normalization on public.enrollments
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.enrollments FROM PUBLIC, anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.enrollments FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.enrollments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.enrollments TO service_role;

DO $$
DECLARE
  v_column record;
BEGIN
  FOR v_column IN SELECT attname FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.enrollments'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.enrollments FROM PUBLIC, anon',
      v_column.attname
    );
    EXECUTE format(
      'REVOKE REFERENCES (%1$I) ON TABLE public.enrollments FROM authenticated',
      v_column.attname
    );
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- PART 2: MODULAR COURSE COMMERCE SCHEMA FOUNDATION
-- ----------------------------------------------------------------------------

-- 2.1 Course Modules Table
CREATE TABLE IF NOT EXISTS public.course_modules (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text,
  price_idr bigint NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT chk_course_modules_title_len CHECK (char_length(trim(title)) >= 1 AND char_length(title) <= 255),
  CONSTRAINT chk_course_modules_desc_len CHECK (description IS NULL OR char_length(description) <= 5000),
  CONSTRAINT chk_course_modules_price_idr CHECK (price_idr > 0 AND price_idr <= 1000000000),
  CONSTRAINT chk_course_modules_sort_order CHECK (sort_order >= 0 AND sort_order <= 1000000),
  CONSTRAINT uq_course_modules_program_id UNIQUE (program_id, id)
);

CREATE INDEX IF NOT EXISTS idx_course_modules_program_sort ON public.course_modules(program_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_course_modules_published ON public.course_modules(program_id, is_published);

-- 2.2 Course Module Lessons Table
CREATE TABLE IF NOT EXISTS public.course_module_lessons (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  program_id uuid NOT NULL,
  module_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  video_url text,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT chk_course_module_lessons_title_len CHECK (char_length(trim(title)) >= 1 AND char_length(title) <= 255),
  CONSTRAINT chk_course_module_lessons_desc_len CHECK (description IS NULL OR char_length(description) <= 5000),
  CONSTRAINT chk_course_module_lessons_video_len CHECK (video_url IS NULL OR char_length(video_url) <= 2048),
  CONSTRAINT chk_course_module_lessons_sort_order CHECK (sort_order >= 0 AND sort_order <= 1000000),
  CONSTRAINT fk_course_module_lessons_composite FOREIGN KEY (program_id, module_id)
    REFERENCES public.course_modules(program_id, id) ON DELETE RESTRICT,
  CONSTRAINT uq_course_module_lessons_module_id UNIQUE (module_id, id)
);

CREATE INDEX IF NOT EXISTS idx_course_module_lessons_module_sort ON public.course_module_lessons(module_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_course_module_lessons_published ON public.course_module_lessons(module_id, is_published);

-- 2.3 Module Access Grants Table
CREATE TABLE IF NOT EXISTS public.module_access_grants (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL,
  module_id uuid NOT NULL,
  checkout_order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT fk_module_access_grants_composite FOREIGN KEY (program_id, module_id)
    REFERENCES public.course_modules(program_id, id) ON DELETE RESTRICT,
  CONSTRAINT uq_module_access_grants_order_module UNIQUE (checkout_order_id, module_id)
);

CREATE INDEX IF NOT EXISTS idx_module_access_grants_user_module ON public.module_access_grants(user_id, module_id, is_active);
CREATE INDEX IF NOT EXISTS idx_module_access_grants_user_program ON public.module_access_grants(user_id, program_id, is_active);
CREATE INDEX IF NOT EXISTS idx_module_access_grants_order ON public.module_access_grants(checkout_order_id);

-- 2.4 Explicit ACL Privileges for Modular Tables
REVOKE ALL ON TABLE public.course_modules FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.course_module_lessons FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.module_access_grants FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_modules TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_module_lessons TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.module_access_grants TO service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.course_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.course_module_lessons TO authenticated;
GRANT SELECT ON TABLE public.module_access_grants TO authenticated;

-- 2.5 Row Level Security (RLS) & Policies on Modular Tables
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules FORCE ROW LEVEL SECURITY;

ALTER TABLE public.course_module_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_module_lessons FORCE ROW LEVEL SECURITY;

ALTER TABLE public.module_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_access_grants FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_manage_course_modules ON public.course_modules;
CREATE POLICY admin_manage_course_modules ON public.course_modules
  FOR ALL TO authenticated
  USING (
    auth.uid() IS NOT NULL AND
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin')
  )
  WITH CHECK (
    auth.uid() IS NOT NULL AND
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin')
  );

DROP POLICY IF EXISTS admin_manage_course_module_lessons ON public.course_module_lessons;
CREATE POLICY admin_manage_course_module_lessons ON public.course_module_lessons
  FOR ALL TO authenticated
  USING (
    auth.uid() IS NOT NULL AND
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin')
  )
  WITH CHECK (
    auth.uid() IS NOT NULL AND
    EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin')
  );

DROP POLICY IF EXISTS user_read_own_module_access_grants ON public.module_access_grants;
CREATE POLICY user_read_own_module_access_grants ON public.module_access_grants
  FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL AND (
      user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin')
    )
  );

-- ----------------------------------------------------------------------------
-- 3. STRICT POST-PATCH ASSERTIONS
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  v_rls_forced_count integer;
BEGIN
  -- 3.1 Assert column tier on enrollments
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'tier'
      AND atttypid = 'pg_catalog.text'::regtype
      AND NOT attnotnull
      AND NOT atthasdef
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Assertion failed: public.enrollments.tier nullable text column not found or has default';
  END IF;

  -- 3.2 Assert enrollments_verified_tier_check constraint
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_verified_tier_check'
      AND contype = 'c'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: enrollments_verified_tier_check constraint missing';
  END IF;

  -- 3.3 Assert guard triggers on enrollments
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.enrollments'::regclass
      AND tgname = 'guard_enrollment_tier_required_trg'
      AND tgenabled = 'O'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.enrollments'::regclass
      AND tgname = 'guard_enrollment_mutation_trg'
      AND tgenabled = 'O'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: Enrollment guard triggers not installed or disabled';
  END IF;

  -- 3.4 Assert RLS enabled & forced on all three modular tables
  SELECT count(*) INTO v_rls_forced_count
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('course_modules', 'course_module_lessons', 'module_access_grants')
    AND c.relrowsecurity = true
    AND c.relforcerowsecurity = true;

  IF v_rls_forced_count <> 3 THEN
    RAISE EXCEPTION 'Assertion failed: Expected 3 modular tables with RLS enabled & forced, found %', v_rls_forced_count;
  END IF;

  -- 3.5 Assert composite foreign keys
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'fk_course_module_lessons_composite' AND contype = 'f'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'fk_module_access_grants_composite' AND contype = 'f'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: Composite foreign key constraints missing on modular tables';
  END IF;

  -- 3.6 Assert unique constraints
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'uq_module_access_grants_order_module' AND contype = 'u'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'uq_course_modules_program_id' AND contype = 'u'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'uq_course_module_lessons_module_id' AND contype = 'u'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: Unique constraints missing on modular tables';
  END IF;
END $$;

COMMIT;
