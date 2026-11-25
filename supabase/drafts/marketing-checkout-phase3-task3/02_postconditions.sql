-- ==============================================================================
-- Supabase Marketing Checkout Phase 3: Task 3.1 — Postconditions Verification
-- Target Project: qkvjkcakxwiwmevgrgku
-- PostgreSQL Version Target: PostgreSQL 17.6 (server_version_num = 170006)
--
-- Validates that all new Task 3 objects exist with exact signatures, owners,
-- search_path configuration, fail-closed permissions, and trigger attachments.
-- ==============================================================================

DO $$
DECLARE
  r record;
  f oid;
  role_name text;
BEGIN
  -- 1. Verify checkout_gateway_activation table footprint and RLS
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
    WHERE s.nspname = 'public'
      AND c.relname = 'checkout_gateway_activation'
      AND c.relkind = 'r'
      AND c.relrowsecurity
      AND c.relforcerowsecurity
      AND pg_catalog.pg_get_userbyid(c.relowner) = 'postgres'
  ) THEN
    RAISE EXCEPTION 'Table footprint/RLS mismatch: checkout_gateway_activation';
  END IF;

  -- 2. Verify zero table privileges on checkout_gateway_activation for client and service roles
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF pg_catalog.has_table_privilege(role_name, 'public.checkout_gateway_activation', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
       pg_catalog.has_any_column_privilege(role_name, 'public.checkout_gateway_activation', 'SELECT,INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Unexpected table privilege: %/checkout_gateway_activation', role_name;
    END IF;
  END LOOP;

  -- 3. Verify single-enabled partial unique index on checkout_gateway_activation
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_index x
    JOIN pg_catalog.pg_class c ON c.oid = x.indexrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'idx_checkout_gateway_activation_single_enabled'
      AND x.indisunique
  ) THEN
    RAISE EXCEPTION 'Single-enabled partial unique index absent on checkout_gateway_activation';
  END IF;

  -- 4. Verify function signatures, owners, search_path config, and exact EXECUTE privileges
  FOR r IN SELECT * FROM (VALUES
    ('get_checkout_gateway_readiness_v1', '', 'service'),
    ('cancel_checkout_intent_v1', 'uuid,text', 'authenticated_only'),
    ('guard_checkout_gateway_activation_immutability', '', 'private')
  ) AS x(name, args, authority) LOOP
    f := pg_catalog.to_regprocedure('public.' || r.name || '(' || r.args || ')');
    IF f IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      WHERE p.oid = f
        AND pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
        AND p.proconfig = ARRAY['search_path=""']
        AND p.prosecdef = (r.authority <> 'private')
        AND p.prorettype = CASE WHEN r.authority = 'private'
          THEN 'pg_catalog.trigger'::regtype ELSE 'pg_catalog.jsonb'::regtype END
    ) OR (
      SELECT count(*) FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = r.name
    ) <> 1 THEN
      RAISE EXCEPTION 'Exact function signature/owner/config mismatch: %', r.name;
    END IF;

    IF pg_catalog.has_function_privilege('anon', f, 'EXECUTE') OR
       pg_catalog.has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM (r.authority = 'authenticated_only') OR
       pg_catalog.has_function_privilege('service_role', f, 'EXECUTE') IS DISTINCT FROM (r.authority = 'service') OR
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_proc p,
         LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
         WHERE p.oid = f AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
       ) THEN
      RAISE EXCEPTION 'Effective EXECUTE/PUBLIC ACL mismatch: %', r.name;
    END IF;
  END LOOP;

  -- 5. Verify BEFORE ROW INSERT/UPDATE/DELETE guard (1+2+4+8+16=31)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = pg_catalog.to_regclass('public.checkout_gateway_activation')
      AND t.tgname = 'trg_guard_checkout_gateway_activation_immutability'
      AND t.tgfoid = pg_catalog.to_regprocedure('public.guard_checkout_gateway_activation_immutability()')
      AND t.tgenabled = 'O'
      AND t.tgtype = 31
  ) THEN
    RAISE EXCEPTION 'Trigger attachment/enabled/event mismatch: trg_guard_checkout_gateway_activation_immutability';
  END IF;

  -- 6. Verify core constraints on checkout_gateway_activation
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.checkout_gateway_activation'::regclass
      AND conname = 'checkout_gateway_activation_pkey'
  ) THEN
    RAISE EXCEPTION 'Primary key constraint absent on checkout_gateway_activation';
  END IF;
END $$;
