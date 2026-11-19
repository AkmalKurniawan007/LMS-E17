-- ============================================================================
-- MODULE COMMERCE FOUNDATION DRAFT SCHEMA
-- Status: DRAFT / NOT ENGINE VALIDATED / DO NOT APPLY
-- Target: PostgreSQL 17 / Supabase Staging
-- Scope: Package 1 (Modular Course Commerce) schema foundation
-- Note: NO DATA BACKFILL, NO OLD RIGHTS REINTERPRETATION, NO DROP CASCADE.
--       THIS SCRIPT IS AUTHORIZED AS AN ARTIFACT DRAFT ONLY.
--       DO NOT EXECUTE DIRECTLY WITHOUT PRIOR COORDINATOR / ENGINE REVIEW.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. PREDICTABLE EXECUTION & ENVIRONMENT PRECHECKS
-- ----------------------------------------------------------------------------

-- Lock timeout and safe qualified search path to prevent hijacking
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  -- 1.1 Assert PostgreSQL 17.x strictly (>= 170000 and < 180000)
  IF current_setting('server_version_num')::integer < 170000 OR current_setting('server_version_num')::integer >= 180000 THEN
    RAISE EXCEPTION 'Requires PostgreSQL 17.x (>= 170000 and < 180000). Detected version: %', current_setting('server_version');
  END IF;

  -- 1.2 Assert prerequisite table in pg_catalog: public.marketing_programs(id uuid)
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
    RAISE EXCEPTION 'Prerequisite ordinary table public.marketing_programs(id uuid) not found in pg_catalog';
  END IF;

  -- 1.3 Assert prerequisite table in pg_catalog: public.users(id uuid)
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
    RAISE EXCEPTION 'Prerequisite ordinary table public.users(id uuid) not found in pg_catalog';
  END IF;

  -- 1.4 Assert prerequisite table in pg_catalog: public.checkout_orders(id uuid)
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
    RAISE EXCEPTION 'Prerequisite ordinary table public.checkout_orders(id uuid) not found in pg_catalog';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. TABLE DEFINITIONS
-- ----------------------------------------------------------------------------

-- 2.1 Course Modules Table
-- Stores purchasable course modules belonging to marketing programs
CREATE TABLE public.course_modules (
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

CREATE INDEX idx_course_modules_program_sort ON public.course_modules(program_id, sort_order);
CREATE INDEX idx_course_modules_published ON public.course_modules(program_id, is_published);

-- 2.2 Course Module Lessons Table
-- Stores individual video lessons strictly composite-bound to their parent module and program
CREATE TABLE public.course_module_lessons (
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

CREATE INDEX idx_course_module_lessons_module_sort ON public.course_module_lessons(module_id, sort_order);
CREATE INDEX idx_course_module_lessons_published ON public.course_module_lessons(module_id, is_published);

-- 2.3 Module Access Grants Table
-- Records user entitlements to specific modules, bound to paid checkout orders.
-- UNIQUE constraint is placed on (checkout_order_id, module_id) so independent paid orders
-- for multiple modules or repeated purchases are preserved distinctly.
CREATE TABLE public.module_access_grants (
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

CREATE INDEX idx_module_access_grants_user_module ON public.module_access_grants(user_id, module_id, is_active);
CREATE INDEX idx_module_access_grants_user_program ON public.module_access_grants(user_id, program_id, is_active);
CREATE INDEX idx_module_access_grants_order ON public.module_access_grants(checkout_order_id);

-- ----------------------------------------------------------------------------
-- 3. EXPLICIT ACL PRIVILEGES (REVOKE BROAD DEFAULTS INCL SERVICE_ROLE)
-- ----------------------------------------------------------------------------

-- Revoke ALL privileges from PUBLIC, anon, authenticated, AND service_role
REVOKE ALL ON TABLE public.course_modules FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.course_module_lessons FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.module_access_grants FROM PUBLIC, anon, authenticated, service_role;

-- Grant ONLY needed explicit DML privileges to service_role (NO TRUNCATE/TRIGGER/REFERENCES/MAINTAIN)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_modules TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.course_module_lessons TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.module_access_grants TO service_role;

-- Authenticated role: catalog management permissions guarded by RLS
GRANT SELECT, INSERT, UPDATE ON TABLE public.course_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.course_module_lessons TO authenticated;

-- Authenticated role: read-only access to own access grants (never DML / mutations)
GRANT SELECT ON TABLE public.module_access_grants TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) & POLICIES
-- ----------------------------------------------------------------------------

ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules FORCE ROW LEVEL SECURITY;

ALTER TABLE public.course_module_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_module_lessons FORCE ROW LEVEL SECURITY;

ALTER TABLE public.module_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_access_grants FORCE ROW LEVEL SECURITY;

-- 4.1 course_modules policies: Admin full management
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

-- 4.2 course_module_lessons policies: Admin full management
-- Note: Raw lesson SELECT by anon or regular authenticated is intentionally blocked.
-- Safe public catalog projection (without video_url) and authorized video stream
-- are delivered exclusively via the server Data Access Layer (DAL).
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

-- 4.3 module_access_grants policies: Read-only for grant owner or admin
CREATE POLICY user_read_own_module_access_grants ON public.module_access_grants
  FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL AND (
      user_id = auth.uid()
      OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.role = 'admin')
    )
  );

-- STRICT ENFORCEMENT NOTE ON GRANT MUTATION:
-- There is NO INSERT, UPDATE, or DELETE policy for authenticated or anon roles.
-- module_access_grants rows CANNOT be minted from any client action.
-- Grant creation is reserved strictly for authoritative order fulfillment via service_role.

-- ----------------------------------------------------------------------------
-- 5. FUTURE FULFILLMENT & MUTATION BINDING GATES (DOCUMENTATION)
-- ----------------------------------------------------------------------------

-- In future fulfillment workflows (payment webhook / confirmation), the service
-- role worker MUST enforce the following invariant gates before inserting a grant:
-- 1. checkout_orders.status IN ('confirmed', 'paid')
-- 2. checkout_orders.user_id = module_access_grants.user_id
-- 3. checkout_orders.program_id matches the module's program_id
-- 4. Future payment fulfillment must snapshot order items and perform atomic fulfillment.
-- Note: Parent order state is not database-enforced by grant FK; application fulfillment
-- boundary must verify parent order status and binding idempotently.

-- ----------------------------------------------------------------------------
-- 6. STRICT POST-CREATION ASSERTIONS
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  v_count integer;
BEGIN
  -- 6.1 Assert RLS enabled & forced on all three tables
  SELECT count(*) INTO v_count
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('course_modules', 'course_module_lessons', 'module_access_grants')
    AND c.relrowsecurity = true
    AND c.relforcerowsecurity = true;

  IF v_count <> 3 THEN
    RAISE EXCEPTION 'Assertion failed: All 3 new tables must have relrowsecurity=true and relforcerowsecurity=true, found: %', v_count;
  END IF;

  -- 6.2 Assert composite foreign keys exist
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'fk_course_module_lessons_composite' AND contype = 'f'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: fk_course_module_lessons_composite not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'fk_module_access_grants_composite' AND contype = 'f'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: fk_module_access_grants_composite not found';
  END IF;

  -- 6.3 Assert UNIQUE(checkout_order_id, module_id) on module_access_grants
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'uq_module_access_grants_order_module' AND contype = 'u'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: uq_module_access_grants_order_module not found';
  END IF;

  -- 6.4 Assert positive price safe check constraint
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conname = 'chk_course_modules_price_idr' AND contype = 'c'
  ) THEN
    RAISE EXCEPTION 'Assertion failed: chk_course_modules_price_idr not found';
  END IF;
END $$;

COMMIT;
