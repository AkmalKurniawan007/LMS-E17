-- PHASE 4A: close direct buyer writes to checkout_orders.
-- DRAFT ONLY: not executed by the assistant. Staging first; separate approval required.
-- Deploy/test the compatible createCheckoutOrder server implementation BEFORE this DDL.
-- All buyer writes (create/reuse/cancel/proof) must run through authenticated,
-- ownership-checked Server Actions. Trusted SQL/service_role and admin RPC remain available.
-- Target engine: PostgreSQL 17+ (staging reports 17.11; MAINTAIN is PG17+).
-- This does NOT add enrollments.tier or fix the admin access lifecycle.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'checkout_orders'
      AND c.relkind = 'r' AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: checkout_orders harus berupa tabel dengan RLS aktif.'
      USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone)') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Signature RPC konfirmasi staging tidak sesuai snapshot.'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public'
      AND tablename = 'checkout_orders' AND policyname = 'orders_user_read_own'
      AND cmd = 'SELECT'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public'
      AND tablename = 'checkout_orders' AND policyname = 'orders_admin_all' AND cmd = 'ALL'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy pembacaan/pengelolaan admin perlu ditinjau.'
      USING ERRCODE = '55000';
  END IF;
END $$;

-- Table grants and column grants are independent. Revoke both; RLS is not a
-- substitute for column integrity. Do not use CASCADE or modify any existing row.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.checkout_orders FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_column record;
BEGIN
  FOR v_column IN
    SELECT a.attname FROM pg_attribute a
    WHERE a.attrelid = 'public.checkout_orders'::regclass
      AND a.attnum > 0 AND NOT a.attisdropped
  LOOP
    EXECUTE format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.checkout_orders FROM PUBLIC, anon, authenticated',
      v_column.attname
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS orders_user_insert ON public.checkout_orders;
DROP POLICY IF EXISTS orders_user_update_pending ON public.checkout_orders;

-- Fail closed on unexpected inherited privileges instead of silently claiming
-- security. Preserve SELECT, admin policy, trusted writes, and the admin RPC.
DO $$
DECLARE
  v_role text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(v_role, 'public.checkout_orders', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_any_column_privilege(v_role, 'public.checkout_orders', 'INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Role % masih mempunyai izin mutasi langsung/inherited.', v_role
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF NOT has_table_privilege('authenticated', 'public.checkout_orders', 'SELECT')
    OR NOT has_table_privilege('service_role', 'public.checkout_orders', 'SELECT')
    OR NOT has_table_privilege('service_role', 'public.checkout_orders', 'INSERT')
    OR NOT has_table_privilege('service_role', 'public.checkout_orders', 'UPDATE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Izin baca atau jalur service_role tidak sesuai baseline.'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = 'public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone)'::regprocedure
      AND prosecdef
  ) OR NOT has_function_privilege(
    'authenticated', 'public.confirm_checkout_order(uuid,uuid,text,timestamp with time zone)', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: RPC admin harus tetap SECURITY DEFINER dan dapat dipanggil authenticated.'
      USING ERRCODE = '55000';
  END IF;
END $$;

COMMIT;
