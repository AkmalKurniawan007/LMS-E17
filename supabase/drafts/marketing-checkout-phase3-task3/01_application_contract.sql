-- ==============================================================================
-- Supabase Marketing Checkout Phase 3: Task 3.1 — Application Contract Supplement
-- Target Project: qkvjkcakxwiwmevgrgku
-- PostgreSQL Version Target: PostgreSQL 17.6 (server_version_num = 170006)
--
-- Defines durable gateway operator activation approval storage, service-only
-- gateway readiness assessment, and safe order cancellation with invoice-aware
-- review containment.
--
-- Invariants:
-- 1. Forward DDL with NO masking keywords (no IF NOT EXISTS, CREATE OR REPLACE, DROP IF EXISTS).
-- 2. Owner postgres with fail-closed RLS and zero client/service direct table permissions.
-- 3. Empty activation table by default; no approval rows seeded or client write path.
-- 4. Immutable approval binding: changes to account/merchant/env/channels/evidence require new record.
-- 5. Finite expiry strictly enforced via pg_catalog.isfinite; cannot be extended on an existing approval record.
-- 6. At most one enabled approval per gateway account via partial UNIQUE index; channel array must be unique.
-- 7. Readiness receipt exposes only safe eligible account DTO, NEVER evidence strings.
-- 8. Readiness validates complete canonical backend: RLS/force, zero direct mutations, exact function ACLs, safe video URL.
-- 9. Buyer serialization locks users row FIRST, then order -> intent -> invoice.
-- 10. Cancellation restricted to authenticated buyer or canonical DB admin (role='admin' in public.users); no service-role bypass.
-- 11. Existing invoice (prepared/unknown) ALWAYS returns requires_review, never claims provider cancelled.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- Operator creator identity assertion
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Application contract apply requires database owner postgres (current_user is %)', CURRENT_USER;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- Preflight absence checks for new Task 3 objects and all overloads
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.checkout_gateway_activation') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: checkout_gateway_activation already exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'get_checkout_gateway_readiness_v1',
        'cancel_checkout_intent_v1',
        'guard_checkout_gateway_activation_immutability'
      )
  ) THEN
    RAISE EXCEPTION 'Preflight failed: prospective Task 3 function name overload already exists';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. GATEWAY ACTIVATION APPROVAL TABLE (Owner-only durable operator approvals)
-- ------------------------------------------------------------------------------
CREATE TABLE public.checkout_gateway_activation (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id) ON DELETE RESTRICT,
  contract_version integer NOT NULL DEFAULT 1 CHECK (contract_version = 1),
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  allowed_channels text[] NOT NULL CHECK (
    cardinality(allowed_channels) > 0 AND
    array_ndims(allowed_channels) = 1 AND
    array_position(allowed_channels, NULL) IS NULL AND
    allowed_channels <@ ARRAY['BC','M2','VA','I1','B1','BT','A1','AG','NC','BR','S1','DM','BV','SP','NQ','SQ']::text[]
  ),
  enabled boolean NOT NULL DEFAULT false,
  approval_expires_at timestamp with time zone NOT NULL CHECK (
    approval_expires_at > created_at AND
    pg_catalog.isfinite(approval_expires_at) AND
    pg_catalog.isfinite(created_at)
  ),
  operator_evidence text NOT NULL CHECK (length(trim(operator_evidence)) > 0),
  engine_evidence text NOT NULL CHECK (length(trim(engine_evidence)) > 0),
  browser_evidence text NOT NULL CHECK (length(trim(browser_evidence)) > 0),
  provider_evidence text NOT NULL CHECK (length(trim(provider_evidence)) > 0),
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.checkout_gateway_activation OWNER TO postgres;
ALTER TABLE public.checkout_gateway_activation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_gateway_activation FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.checkout_gateway_activation FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.checkout_gateway_activation TO postgres;

CREATE INDEX idx_checkout_gateway_activation_account
  ON public.checkout_gateway_activation (gateway_account_id, enabled);

-- Enforce at most one enabled approval record per gateway account
CREATE UNIQUE INDEX idx_checkout_gateway_activation_single_enabled
  ON public.checkout_gateway_activation (gateway_account_id)
  WHERE (enabled IS TRUE);

-- ------------------------------------------------------------------------------
-- 2. ACTIVATION IMMUTABILITY TRIGGER
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.guard_checkout_gateway_activation_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_gateway_activation rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- Apply to new approvals too: an invalid immutable enabled row cannot later
  -- be corrected/deleted, so reject duplicates before initial persistence.
  IF cardinality(NEW.allowed_channels) IS DISTINCT FROM (SELECT count(DISTINCT c) FROM unnest(NEW.allowed_channels) c) THEN
    RAISE EXCEPTION 'Duplicate channel code in allowed_channels';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
       NEW.contract_version IS DISTINCT FROM OLD.contract_version OR
       NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
       NEW.environment IS DISTINCT FROM OLD.environment OR
       NEW.allowed_channels IS DISTINCT FROM OLD.allowed_channels OR
       NEW.operator_evidence IS DISTINCT FROM OLD.operator_evidence OR
       NEW.engine_evidence IS DISTINCT FROM OLD.engine_evidence OR
       NEW.browser_evidence IS DISTINCT FROM OLD.browser_evidence OR
       NEW.provider_evidence IS DISTINCT FROM OLD.provider_evidence OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable gateway activation approval binding (id: %)', OLD.id;
    END IF;

    -- Finite expiry cannot be extended on an existing approval record; new approval record required
    IF NEW.approval_expires_at > OLD.approval_expires_at THEN
      RAISE EXCEPTION 'Cannot extend approval expiry on existing record %; new approval record required', OLD.id;
    END IF;

    NEW.updated_at := pg_catalog.clock_timestamp();
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_checkout_gateway_activation_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_gateway_activation_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_gateway_activation_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_gateway_activation_immutability
  BEFORE INSERT OR UPDATE OR DELETE ON public.checkout_gateway_activation
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_gateway_activation_immutability();

-- ------------------------------------------------------------------------------
-- 3. GATEWAY READINESS RPC (Service-only, SECURITY DEFINER)
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.get_checkout_gateway_readiness_v1()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_accounts jsonb := '[]'::jsonb;
  v_rec record;
  v_channels text[];
  v_known_channels text[] := ARRAY['BC','M2','VA','I1','B1','BT','A1','AG','NC','BR','S1','DM','BV','SP','NQ','SQ']::text[];
  t record;
  r record;
  f oid;
  role_name text;
BEGIN
  IF current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  -- 1. Canonical backend presence, RLS/force, and zero direct mutation privileges on all 12 tables
  FOR t IN SELECT * FROM (VALUES
    ('course_modules'),
    ('course_module_lessons'),
    ('checkout_gateway_accounts'),
    ('checkout_intents'),
    ('checkout_intent_keys'),
    ('checkout_order_items'),
    ('payment_invoices'),
    ('module_access_grants'),
    ('checkout_bundle_grants'),
    ('checkout_settlement_events'),
    ('notification_outbox'),
    ('checkout_gateway_activation')
  ) AS rel(relname) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
      WHERE s.nspname = 'public'
        AND c.relname = t.relname
        AND c.relkind = 'r'
        AND c.relrowsecurity
        AND c.relforcerowsecurity
        AND pg_catalog.pg_get_userbyid(c.relowner) = 'postgres'
    ) THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;

    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF pg_catalog.has_table_privilege(role_name, 'public.' || t.relname, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
         pg_catalog.has_any_column_privilege(role_name, 'public.' || t.relname, 'INSERT,UPDATE,REFERENCES') OR
         (t.relname = 'checkout_gateway_activation' AND
           pg_catalog.has_any_column_privilege(role_name, 'public.' || t.relname, 'SELECT')) THEN
        RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
      END IF;
    END LOOP;
  END LOOP;

  -- 2. Safe lesson video_url column: SELECT denied to anon and authenticated
  IF pg_catalog.has_column_privilege('anon', 'public.course_module_lessons', 'video_url', 'SELECT') OR
     pg_catalog.has_column_privilege('authenticated', 'public.course_module_lessons', 'video_url', 'SELECT') THEN
    RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
  END IF;

  -- 3. Comprehensive procedure check: signatures, owners, search_path, single overload, and effective EXECUTE ACL
  FOR r IN SELECT * FROM (VALUES
    ('lock_checkout_buyer_v1', 'uuid', 'private'),
    ('compute_canonical_checkout_scope_v1', 'uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb', 'private'),
    ('assert_canonical_checkout_scope_v1', 'uuid', 'private'),
    ('duitku_invoice_binding_v1', 'uuid', 'private'),
    ('create_checkout_intent_v1', 'uuid,text,text,uuid[],text,text,text,uuid', 'buyer'),
    ('prepare_duitku_invoice_v1', 'uuid,text,text,uuid,timestamptz', 'service'),
    ('record_duitku_invoice_result_v1', 'uuid,jsonb,text,text,jsonb', 'service'),
    ('settle_duitku_invoice_v1', 'uuid,uuid,text,text,bigint,text,text,text,text,text', 'service'),
    ('cancel_checkout_intent_v1', 'uuid,text', 'authenticated_only'),
    ('get_checkout_gateway_readiness_v1', '', 'service'),
    ('guard_canonical_checkout_order_insert', '', 'private'),
    ('guard_canonical_checkout_order_update', '', 'private'),
    ('guard_canonical_checkout_order_delete', '', 'private'),
    ('guard_video_access_canonical_order', '', 'private'),
    ('guard_enrollments_canonical_order', '', 'private'),
    ('guard_course_module_lesson_publication', '', 'private'),
    ('guard_checkout_order_items_immutability', '', 'private'),
    ('guard_checkout_intents_immutability', '', 'private'),
    ('guard_checkout_intent_keys_immutability', '', 'private'),
    ('guard_payment_invoices_immutability', '', 'private'),
    ('guard_module_access_grants_integrity', '', 'private'),
    ('guard_checkout_settlement_events_immutability', '', 'private'),
    ('guard_checkout_gateway_accounts_immutability', '', 'private'),
    ('guard_checkout_gateway_activation_immutability', '', 'private')
  ) AS x(name, args, authority) LOOP
    f := pg_catalog.to_regprocedure('public.' || r.name || '(' || r.args || ')');
    IF f IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      WHERE p.oid = f
        AND pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
        AND p.proconfig = ARRAY['search_path=""']
        AND p.prosecdef = (r.name IN (
          'lock_checkout_buyer_v1','assert_canonical_checkout_scope_v1','duitku_invoice_binding_v1',
          'create_checkout_intent_v1','prepare_duitku_invoice_v1','record_duitku_invoice_result_v1',
          'settle_duitku_invoice_v1','cancel_checkout_intent_v1','get_checkout_gateway_readiness_v1',
          'guard_video_access_canonical_order','guard_enrollments_canonical_order'))
        AND p.prorettype = CASE
          WHEN r.name LIKE 'guard_%' THEN 'pg_catalog.trigger'::regtype
          WHEN r.name = 'lock_checkout_buyer_v1' THEN 'pg_catalog.void'::regtype
          WHEN r.name = 'compute_canonical_checkout_scope_v1' THEN 'pg_catalog.text'::regtype
          ELSE 'pg_catalog.jsonb'::regtype END
    ) OR (
      SELECT count(*) FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = r.name
    ) <> 1 THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;

    IF pg_catalog.has_function_privilege('anon', f, 'EXECUTE') OR
       pg_catalog.has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer', 'authenticated_only')) OR
       pg_catalog.has_function_privilege('service_role', f, 'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer', 'service')) OR
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_proc p,
         LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
         WHERE p.oid = f AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
       ) THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;
  END LOOP;

  -- 4. Eligible operator activation records joined with active gateway accounts
  FOR v_rec IN
    SELECT
      act.id AS activation_id,
      act.gateway_account_id,
      act.merchant_code,
      act.environment,
      act.allowed_channels AS act_channels,
      act.approval_expires_at,
      acc.allowed_channels AS acc_channels
    FROM public.checkout_gateway_activation act
    JOIN public.checkout_gateway_accounts acc ON acc.id = act.gateway_account_id
    WHERE act.enabled IS TRUE
      AND act.approval_expires_at > pg_catalog.clock_timestamp()
      AND pg_catalog.isfinite(act.approval_expires_at)
      AND pg_catalog.isfinite(act.created_at)
      AND length(pg_catalog.btrim(act.operator_evidence)) > 0
      AND length(pg_catalog.btrim(act.engine_evidence)) > 0
      AND length(pg_catalog.btrim(act.browser_evidence)) > 0
      AND length(pg_catalog.btrim(act.provider_evidence)) > 0
      AND acc.provider = 'duitku'
      AND acc.is_active IS TRUE
      AND acc.merchant_code = act.merchant_code
      AND acc.environment = act.environment
    ORDER BY act.created_at ASC, act.id ASC
  LOOP
    -- Ensure channels are non-empty, unique without duplicates, subset of known VA/QRIS codes, and allowed by the gateway account
    IF v_rec.act_channels IS NOT NULL AND cardinality(v_rec.act_channels) > 0
       AND cardinality(v_rec.act_channels) = (SELECT count(DISTINCT c) FROM unnest(v_rec.act_channels) c)
       AND v_rec.act_channels <@ v_known_channels
       AND v_rec.act_channels <@ v_rec.acc_channels THEN
      SELECT array_agg(DISTINCT c ORDER BY c)
      INTO v_channels
      FROM unnest(v_rec.act_channels) c;

      IF v_channels IS NOT NULL AND cardinality(v_channels) > 0 THEN
        v_accounts := v_accounts || jsonb_build_array(jsonb_build_object(
          'gateway_account_id', v_rec.gateway_account_id,
          'merchant_code', v_rec.merchant_code,
          'environment', v_rec.environment,
          'allowed_channels', to_jsonb(v_channels),
          'activation_id', v_rec.activation_id,
          'approval_expires_at', to_char(v_rec.approval_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        ));
      END IF;
    END IF;
  END LOOP;

  IF jsonb_array_length(v_accounts) = 0 THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'ready', false,
      'supported_order_kinds', jsonb_build_array('modular'),
      'accounts', '[]'::jsonb
    );
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'ready', true,
    'supported_order_kinds', jsonb_build_array('modular'),
    'accounts', v_accounts
  );
END;
$$;

ALTER FUNCTION public.get_checkout_gateway_readiness_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_checkout_gateway_readiness_v1() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_checkout_gateway_readiness_v1() TO service_role;

-- ------------------------------------------------------------------------------
-- 4. CANCEL CHECKOUT INTENT RPC (Authenticated Buyer or DB Admin, SECURITY DEFINER)
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.cancel_checkout_intent_v1(
  p_order_id uuid,
  p_expected_scope_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_is_admin boolean;
  v_buyer_id uuid;
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  v public.payment_invoices%ROWTYPE;
  v_invoice_exists boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_expected_scope_hash IS NULL OR p_expected_scope_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid cancellation parameters';
  END IF;

  -- Authority: Non-null authenticated session required unconditionally; no service_role bypass
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user required';
  END IF;

  -- 1. Discover authorized buyer from order
  SELECT user_id INTO v_buyer_id FROM public.checkout_orders WHERE id = p_order_id;
  IF NOT FOUND OR v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Canonical order unavailable';
  END IF;

  -- Canonical admin check via public.users role = 'admin'
  SELECT (role = 'admin') INTO v_is_admin FROM public.users WHERE id = v_caller_id;

  IF v_caller_id IS DISTINCT FROM v_buyer_id AND NOT COALESCE(v_is_admin, false) THEN
    RAISE EXCEPTION 'Unauthorized to cancel this order';
  END IF;

  -- 2. Lock hierarchy: durable buyer -> order -> intent -> invoice
  PERFORM public.lock_checkout_buyer_v1(v_buyer_id);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;
  IF o.intent_id IS NULL THEN
    RAISE EXCEPTION 'Canonical order intent unavailable';
  END IF;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id = p_order_id FOR UPDATE;
  v_invoice_exists := FOUND;

  -- 3. Scope hash validation
  PERFORM public.assert_canonical_checkout_scope_v1(p_order_id);
  IF p_expected_scope_hash IS DISTINCT FROM o.scope_hash OR p_expected_scope_hash IS DISTINCT FROM i.scope_hash THEN
    RAISE EXCEPTION 'Contradictory cancellation scope hash';
  END IF;

  -- 4. ANY existing invoice returns requires_review, cancelled=false, no mutations
  IF v_invoice_exists THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', v.id
    );
  END IF;

  -- 5. No-invoice idempotent replay check
  IF o.status = 'cancelled' AND i.status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', true,
      'outcome', 'cancelled',
      'replayed', true,
      'invoice_id', NULL
    );
  END IF;

  -- 6. Paid/needs_review cannot be cancelled
  IF o.status IN ('paid', 'needs_review', 'rejected', 'confirmed') OR i.status IN ('completed') THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  -- 7. No-invoice pending order cancellation
  IF o.status = 'pending' AND i.status = 'created' THEN
    UPDATE public.checkout_intents
    SET status = 'cancelled', updated_at = pg_catalog.clock_timestamp()
    WHERE id = i.id;

    UPDATE public.checkout_orders
    SET status = 'cancelled', updated_at = pg_catalog.clock_timestamp()
    WHERE id = o.id;

    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', true,
      'outcome', 'cancelled',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  -- 8. Fallback for expired or unhandled state
  IF o.status = 'expired' OR i.status = 'expired' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  RAISE EXCEPTION 'Contradictory persisted order/intent state (order: %, intent: %)', o.status, i.status;
END;
$$;

ALTER FUNCTION public.cancel_checkout_intent_v1(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cancel_checkout_intent_v1(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_checkout_intent_v1(uuid, text) TO authenticated;
