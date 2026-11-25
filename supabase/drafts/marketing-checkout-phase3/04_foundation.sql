-- ==============================================================================
-- Supabase Marketing Checkout Phase 3: Task 2 — Foundation Schema Package
-- Target Project: qkvjkcakxwiwmevgrgku
-- PostgreSQL Version Target: PostgreSQL 17.6 (server_version_num = 170006)
--
-- Defines prospective catalog relations, immutable intent/order-item snapshots,
-- payment invoices, exact access grants, settlement events, and notification outbox.
-- Enforces fail-closed RLS, explicit column grants (preventing video_url leak),
-- mutual deferred expected-order links, RLS-aware definer guards for canonical-linked
-- legacy rows, and unconditional trigger guards.
--
-- Invariant Rules Applied:
-- 1. Forward DDL with NO masking keywords (no IF NOT EXISTS, CREATE OR REPLACE, DROP IF EXISTS).
-- 2. Explicit column grants for course_module_lessons (safe columns only, NO table SELECT).
-- 3. Default gateway account inactive with empty allowed_channels and immutability guard.
-- 4. Bigint totals with safe integer bounds (<= 9007199254740991).
-- 5. Mutual expected order link with deferred foreign key.
-- 6. Canonical order insert, update, delete, and promotion guards.
-- 7. Snapshot immutability guards on items, intents, invoices, and events.
-- 8. Single invoice attempt per order constraint (UNIQUE on order_id).
-- 9. Stable preallocated settlement & outbox UUIDs on payment_invoices.
-- 10. Distinct per-order grant provenance on module_access_grants (UNIQUE on checkout_order_id, module_id).
-- 11. Security definer read guards on legacy enrollments and video_access to prevent RLS blind-spots.
-- 12. Program & module composite consistency verification on module_access_grants.
-- 13. Canonical order update requires full fulfilled settlement event before transition to paid.
-- 14. Published child policy requires parent module to be published and match program.
-- 15. All 12 trigger helper functions owned by postgres, search_path empty, execute revoked.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- Operator creator identity assertion
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Foundation apply requires execution by database owner postgres (current_user is %)', CURRENT_USER;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. CATALOG TABLES: Modules and Lessons
-- ------------------------------------------------------------------------------

CREATE TABLE public.course_modules (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  description text,
  price_idr bigint NOT NULL CHECK (price_idr >= 0 AND price_idr <= 9007199254740991),
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT course_modules_program_sort_unique UNIQUE (program_id, sort_order),
  CONSTRAINT course_modules_id_program_unique UNIQUE (id, program_id)
);

CREATE INDEX idx_course_modules_program_published_sort
  ON public.course_modules (program_id, is_published, sort_order);

CREATE TABLE public.course_module_lessons (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  module_id uuid NOT NULL,
  program_id uuid NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  description text,
  video_url text,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT course_module_lessons_module_sort_unique UNIQUE (module_id, sort_order),
  CONSTRAINT fk_course_module_lessons_module_program
    FOREIGN KEY (module_id, program_id) REFERENCES public.course_modules(id, program_id) ON DELETE CASCADE
);

CREATE INDEX idx_course_module_lessons_module_published_sort
  ON public.course_module_lessons (module_id, is_published, sort_order);

-- ------------------------------------------------------------------------------
-- 2. GATEWAY ACCOUNTS (Trusted operator-configured metadata; NO API keys)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_gateway_accounts (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  provider text NOT NULL CHECK (provider = 'duitku'),
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  is_active boolean NOT NULL DEFAULT false,
  allowed_channels text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_gateway_accounts_unique UNIQUE (provider, merchant_code, environment)
);

-- ------------------------------------------------------------------------------
-- 3. CHECKOUT INTENTS (Durable buyer + SKU + account + channel idempotency)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_intents (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  order_kind text NOT NULL CHECK (order_kind IN ('modular', 'bundle')),
  tier_type text NOT NULL CHECK (tier_type IN ('junior', 'expert', 'complete')),
  item_module_ids uuid[],
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) >= 16 AND length(idempotency_key) <= 128),
  expected_order_id uuid NOT NULL UNIQUE,
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id) ON DELETE RESTRICT,
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  payment_method text NOT NULL CHECK (payment_method IN ('duitku', 'manual_transfer')),
  channel_code text NOT NULL CHECK (length(trim(channel_code)) > 0),
  allowed_channels_snapshot text[] NOT NULL DEFAULT ARRAY[]::text[],
  scope_hash text NOT NULL CHECK (scope_hash ~ '^[0-9a-f]{64}$'),
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'invoice_prepared', 'completed', 'cancelled', 'expired')),
  active_basket_key text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_intents_user_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT checkout_intents_kind_tier_check CHECK (
    (order_kind = 'modular' AND tier_type = 'junior') OR
    (order_kind = 'bundle' AND tier_type IN ('expert', 'complete'))
  )
);

CREATE UNIQUE INDEX idx_checkout_intents_active_basket
  ON public.checkout_intents (user_id, program_id, active_basket_key)
  WHERE (status IN ('created', 'invoice_prepared'));

-- ------------------------------------------------------------------------------
-- 3b. CHECKOUT INTENT KEYS (Durable idempotency key bindings and alias reuse)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_intent_keys (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  intent_id uuid NOT NULL REFERENCES public.checkout_intents(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) >= 16 AND length(idempotency_key) <= 128),
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_intent_keys_user_idempotency_unique UNIQUE (user_id, idempotency_key)
);

CREATE INDEX idx_checkout_intent_keys_intent_id ON public.checkout_intent_keys (intent_id);

-- ------------------------------------------------------------------------------
-- 4. LEGACY CHECKOUT ORDERS ADDITIONS & MUTUAL DEFERRED FOREIGN KEY
-- ------------------------------------------------------------------------------

ALTER TABLE public.checkout_orders
  ADD COLUMN order_kind text CHECK (order_kind IS NULL OR order_kind IN ('modular', 'bundle')),
  ADD COLUMN scope_hash text CHECK (scope_hash IS NULL OR scope_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN intent_id uuid UNIQUE REFERENCES public.checkout_intents(id) ON DELETE RESTRICT;

ALTER TABLE public.checkout_intents
  ADD CONSTRAINT fk_checkout_intents_expected_order
  FOREIGN KEY (expected_order_id) REFERENCES public.checkout_orders(id)
  DEFERRABLE INITIALLY DEFERRED;

-- ------------------------------------------------------------------------------
-- 5. CHECKOUT ORDER ITEMS (Immutable modular order item snapshots)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_order_items (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  module_id uuid NOT NULL REFERENCES public.course_modules(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  price_idr bigint NOT NULL CHECK (price_idr >= 0 AND price_idr <= 9007199254740991),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_order_items_order_module_unique UNIQUE (order_id, module_id)
);

CREATE INDEX idx_checkout_order_items_order_sort
  ON public.checkout_order_items (order_id, sort_order);

-- ------------------------------------------------------------------------------
-- 6. PAYMENT INVOICES (Task 1 Strict Contract)
-- ------------------------------------------------------------------------------

CREATE TABLE public.payment_invoices (
  contract_version integer NOT NULL DEFAULT 1 CHECK (contract_version = 1),
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  merchant_order_id text NOT NULL UNIQUE CHECK (
    length(trim(merchant_order_id)) > 0 AND
    length(merchant_order_id) <= 50 AND
    merchant_order_id = trim(merchant_order_id)
  ),
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  provider_reference text CHECK (
    provider_reference IS NULL OR (
      length(trim(provider_reference)) > 0 AND
      provider_reference = trim(provider_reference)
    )
  ),
  channel_code text NOT NULL CHECK (length(trim(channel_code)) > 0),
  scope_hash text NOT NULL CHECK (scope_hash ~ '^[0-9a-f]{64}$'),
  order_kind text NOT NULL CHECK (order_kind IN ('modular', 'bundle')),
  tier_type text NOT NULL CHECK (tier_type IN ('junior', 'expert', 'complete')),
  payment_method text NOT NULL DEFAULT 'duitku',
  status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'pending', 'unknown', 'paid', 'failed', 'expired', 'cancelled', 'needs_review')),
  payment_url text,
  va_number text,
  qr_string text,
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count = 1),
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id) ON DELETE RESTRICT,
  settlement_event_id uuid NOT NULL UNIQUE DEFAULT extensions.uuid_generate_v4(),
  outbox_event_id uuid NOT NULL UNIQUE DEFAULT extensions.uuid_generate_v4(),
  fulfillment_status text NOT NULL DEFAULT 'pending' CHECK (fulfillment_status IN ('pending', 'fulfilled', 'needs_review')),
  review_reason text,
  payment_recorded boolean NOT NULL DEFAULT false,
  payment_recorded_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  paid_at timestamp with time zone,
  expires_at timestamp with time zone,
  CONSTRAINT payment_invoices_recorded_consistency CHECK (
    (payment_recorded AND status = 'paid' AND payment_recorded_at IS NOT NULL AND
      fulfillment_status IN ('fulfilled','needs_review') AND
      ((fulfillment_status = 'needs_review') = (review_reason IS NOT NULL))) OR
    (NOT payment_recorded AND status <> 'paid' AND payment_recorded_at IS NULL AND fulfillment_status = 'pending')
  ),
  CONSTRAINT payment_invoices_order_unique UNIQUE (order_id),
  CONSTRAINT payment_invoices_kind_tier_check CHECK (
    (order_kind = 'modular' AND tier_type = 'junior') OR
    (order_kind = 'bundle' AND tier_type IN ('expert', 'complete'))
  )
);

CREATE INDEX idx_payment_invoices_order_id ON public.payment_invoices (order_id);
CREATE INDEX idx_payment_invoices_user_id ON public.payment_invoices (user_id);

-- ------------------------------------------------------------------------------
-- 7. MODULE ACCESS GRANTS (Distinct per-order provenance; NEVER full program or enrollment)
-- ------------------------------------------------------------------------------

CREATE TABLE public.module_access_grants (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  module_id uuid NOT NULL REFERENCES public.course_modules(id) ON DELETE RESTRICT,
  checkout_order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  granted_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamp with time zone,
  CONSTRAINT module_access_grants_order_module_unique UNIQUE (checkout_order_id, module_id)
);

CREATE INDEX idx_module_access_grants_lookup
  ON public.module_access_grants (user_id, program_id, module_id, is_active);

-- ------------------------------------------------------------------------------
-- 8. CHECKOUT BUNDLE GRANTS (Auditable bundle grants & batch placement audit)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_bundle_grants (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  tier_type text NOT NULL CHECK (tier_type IN ('expert', 'complete')),
  video_access_id uuid REFERENCES public.video_access(id) ON DELETE SET NULL,
  enrollment_id uuid REFERENCES public.enrollments(id) ON DELETE SET NULL,
  fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled', 'needs_review')),
  review_reason text,
  granted_at timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);

-- ------------------------------------------------------------------------------
-- 9. CHECKOUT SETTLEMENT EVENTS (Immutable durable settlement transaction record)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_settlement_events (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  invoice_id uuid NOT NULL UNIQUE REFERENCES public.payment_invoices(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  merchant_order_id text NOT NULL,
  reference text NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  currency text NOT NULL DEFAULT 'IDR',
  merchant_code text NOT NULL,
  environment text NOT NULL,
  scope_hash text NOT NULL,
  order_kind text NOT NULL,
  tier_type text NOT NULL,
  fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled', 'needs_review')),
  grants_complete boolean NOT NULL,
  replayed boolean NOT NULL DEFAULT false,
  settled_at timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);

-- ------------------------------------------------------------------------------
-- 10. NOTIFICATION OUTBOX (Durable dispatch intent only; not claim delivered)
-- ------------------------------------------------------------------------------

CREATE TABLE public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  event_type text NOT NULL,
  event_key text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  invoice_id uuid REFERENCES public.payment_invoices(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('in_app', 'whatsapp', 'email')),
  recipient text NOT NULL,
  template_key text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  processed_at timestamp with time zone
);

CREATE INDEX idx_notification_outbox_pending
  ON public.notification_outbox (status, channel, created_at)
  WHERE status = 'pending';

-- ------------------------------------------------------------------------------
-- 11. UNCONDITIONAL IMMUTABILITY AND AUTHORITY GUARDS (TRIGGERS)
-- ------------------------------------------------------------------------------

-- Guard 11a: Canonical checkout_orders insertion guard
CREATE FUNCTION public.guard_canonical_checkout_order_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_intent public.checkout_intents%ROWTYPE;
BEGIN
  -- If this is an attempt to create a canonical order
  IF NEW.order_kind IS NOT NULL OR NEW.scope_hash IS NOT NULL OR NEW.intent_id IS NOT NULL THEN
    -- 1. All three canonical identifiers must be present
    IF NEW.order_kind IS NULL OR NEW.scope_hash IS NULL OR NEW.intent_id IS NULL THEN
      RAISE EXCEPTION 'Incomplete canonical order specification: order_kind, scope_hash, and intent_id are required';
    END IF;

    -- 2. Verify matching checkout_intents row
    SELECT * INTO v_intent
    FROM public.checkout_intents
    WHERE id = NEW.intent_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Canonical order references non-existent checkout intent %', NEW.intent_id;
    END IF;

    -- 3. Mutual expected-order link verification
    IF v_intent.expected_order_id IS DISTINCT FROM NEW.id THEN
      RAISE EXCEPTION 'Canonical order id % does not match intent expected_order_id %', NEW.id, v_intent.expected_order_id;
    END IF;

    -- 4. Null-safe equality verification across all core attributes
    IF NEW.user_id IS DISTINCT FROM v_intent.user_id OR
       NEW.program_id IS DISTINCT FROM v_intent.program_id::text OR
       NEW.order_kind IS DISTINCT FROM v_intent.order_kind OR
       NEW.tier_type IS DISTINCT FROM v_intent.tier_type OR
       NEW.amount IS DISTINCT FROM v_intent.amount OR
       NEW.payment_method IS DISTINCT FROM v_intent.payment_method OR
       NEW.scope_hash IS DISTINCT FROM v_intent.scope_hash OR
       NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Canonical order attributes do not match immutable checkout intent snapshot';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_canonical_checkout_order_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_insert() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_insert() TO postgres;

CREATE TRIGGER trg_guard_canonical_checkout_order_insert
  BEFORE INSERT ON public.checkout_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_canonical_checkout_order_insert();

-- Guard 11b: Canonical checkout_orders update guard
CREATE FUNCTION public.guard_canonical_checkout_order_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- 1. Prevent legacy-to-canonical promotion
  IF (OLD.order_kind IS NULL AND OLD.intent_id IS NULL) THEN
    IF NEW.order_kind IS NOT NULL OR NEW.scope_hash IS NOT NULL OR NEW.intent_id IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot promote legacy order % to canonical order', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  -- 2. For canonical orders: core attributes are unconditionally immutable (null-safe)
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.program_name IS DISTINCT FROM OLD.program_name OR
     NEW.tier_label IS DISTINCT FROM OLD.tier_label OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.intent_id IS DISTINCT FROM OLD.intent_id OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
    RAISE EXCEPTION 'Cannot mutate immutable canonical order core attributes (id: %)', OLD.id;
  END IF;

  -- 3. Block legacy confirm_checkout_order helper
  IF NEW.status = 'confirmed' OR NEW.confirmed_by IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy confirm_checkout_order cannot confirm canonical order %; use canonical settlement or review', OLD.id;
  END IF;

  -- Mirror is an output of canonical payment/grant/event state, never buyer flags.
  IF NEW.status = 'paid' OR NEW.access_granted IS TRUE THEN
    IF NEW.status IS DISTINCT FROM 'paid' OR NEW.access_granted IS DISTINCT FROM true OR
      NOT EXISTS (SELECT 1 FROM public.payment_invoices v
        JOIN public.checkout_settlement_events e ON e.id = v.settlement_event_id AND e.invoice_id = v.id
        WHERE v.order_id = OLD.id AND v.user_id = OLD.user_id AND v.program_id::text = OLD.program_id
          AND v.scope_hash = OLD.scope_hash AND v.payment_recorded AND v.status = 'paid'
          AND v.fulfillment_status = 'fulfilled' AND e.fulfillment_status = 'fulfilled' AND e.grants_complete
          AND NEW.access_granted_at = v.payment_recorded_at) OR
      EXISTS (SELECT 1 FROM public.checkout_order_items x LEFT JOIN public.module_access_grants g
        ON g.checkout_order_id = x.order_id AND g.module_id = x.module_id
        WHERE x.order_id = OLD.id AND (g.id IS NULL OR g.user_id IS DISTINCT FROM OLD.user_id OR
          g.program_id::text IS DISTINCT FROM OLD.program_id OR NOT g.is_active OR g.expires_at IS NOT NULL))
    THEN RAISE EXCEPTION 'Canonical paid mirror requires exact durable payment/grants/event'; END IF;
  ELSIF NEW.access_granted IS DISTINCT FROM false OR NEW.access_granted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Incomplete canonical payment cannot claim access';
  END IF;

  -- 4. Status transition validation
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'pending' THEN
      IF NEW.status NOT IN ('paid', 'needs_review', 'cancelled', 'expired') THEN
        RAISE EXCEPTION 'Invalid status transition for canonical order %: from pending to %', OLD.id, NEW.status;
      END IF;

      -- Transition to paid requires a complete fulfilled settlement event with verified grants
      IF NEW.status = 'paid' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.checkout_settlement_events
          WHERE order_id = OLD.id AND fulfillment_status = 'fulfilled' AND grants_complete = true
        ) THEN
          RAISE EXCEPTION 'Canonical order % cannot transition to paid without fulfilled canonical settlement event', OLD.id;
        END IF;
      END IF;

      -- Transition to needs_review requires recorded payment or invoice in needs_review
      IF NEW.status = 'needs_review' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.payment_invoices
          WHERE order_id = OLD.id AND (status = 'needs_review' OR fulfillment_status = 'needs_review')
        ) THEN
          RAISE EXCEPTION 'Canonical order % cannot transition to needs_review without verified review invoice record', OLD.id;
        END IF;
      END IF;
    ELSIF OLD.status IN ('paid', 'needs_review') THEN
      RAISE EXCEPTION 'Cannot alter canonical order % status from settled % to %', OLD.id, OLD.status, NEW.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_canonical_checkout_order_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_update() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_update() TO postgres;

CREATE TRIGGER trg_guard_canonical_checkout_order_update
  BEFORE UPDATE ON public.checkout_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_canonical_checkout_order_update();

-- Guard 11c: Canonical checkout_orders delete guard
CREATE FUNCTION public.guard_canonical_checkout_order_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF OLD.order_kind IS NOT NULL OR OLD.intent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Canonical checkout order % cannot be deleted', OLD.id;
  END IF;
  RETURN OLD;
END;
$$;

ALTER FUNCTION public.guard_canonical_checkout_order_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_delete() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_delete() TO postgres;

CREATE TRIGGER trg_guard_canonical_checkout_order_delete
  BEFORE DELETE ON public.checkout_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_canonical_checkout_order_delete();

-- Guard 11d: Video access legacy entitlement guard (SECURITY DEFINER to prevent RLS blind-spots)
CREATE FUNCTION public.guard_video_access_canonical_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot delete video_access record bound to canonical order %', OLD.order_id;
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.checkout_orders WHERE id = NEW.order_id;
    IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Canonical checkout orders cannot be linked to program-wide video_access; automated video_access grant is disabled until Task4 explicit benefit authorization (order_id: %)', NEW.order_id;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot update video_access record bound to canonical order %', OLD.order_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_video_access_canonical_order() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_video_access_canonical_order() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_video_access_canonical_order() TO postgres;

CREATE TRIGGER trg_guard_video_access_canonical_order
  BEFORE INSERT OR UPDATE OR DELETE ON public.video_access
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_video_access_canonical_order();

-- Guard 11e: Enrollments legacy entitlement guard (SECURITY DEFINER to prevent RLS blind-spots)
CREATE FUNCTION public.guard_enrollments_canonical_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.checkout_order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.checkout_order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot delete enrollment record bound to canonical order %', OLD.checkout_order_id;
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.checkout_order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.checkout_orders WHERE id = NEW.checkout_order_id;
    IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Canonical checkout orders cannot be linked to LMS batch enrollments; automated batch enrollment is disabled until Task4 explicit benefit authorization (order_id: %)', NEW.checkout_order_id;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.checkout_order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.checkout_order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot update enrollment record bound to canonical order %', OLD.checkout_order_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_enrollments_canonical_order() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_enrollments_canonical_order() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_enrollments_canonical_order() TO postgres;

CREATE TRIGGER trg_guard_enrollments_canonical_order
  BEFORE INSERT OR UPDATE OR DELETE ON public.enrollments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_enrollments_canonical_order();

-- Guard 11f: Course module lesson publication and composite integrity guard
CREATE FUNCTION public.guard_course_module_lesson_publication()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_mod public.course_modules%ROWTYPE;
BEGIN
  SELECT * INTO v_mod
  FROM public.course_modules
  WHERE id = NEW.module_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced course module % not found', NEW.module_id;
  END IF;

  IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN
    RAISE EXCEPTION 'Lesson program_id % does not match module program_id %', NEW.program_id, v_mod.program_id;
  END IF;

  IF NEW.is_published = true AND v_mod.is_published = false THEN
    RAISE EXCEPTION 'Cannot publish lesson under unpublished course module %', NEW.module_id;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_course_module_lesson_publication() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_course_module_lesson_publication() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_course_module_lesson_publication() TO postgres;

CREATE TRIGGER trg_guard_course_module_lesson_publication
  BEFORE INSERT OR UPDATE ON public.course_module_lessons
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_course_module_lesson_publication();

-- Guard 11g: Checkout order items immutability guard
CREATE FUNCTION public.guard_checkout_order_items_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_order_items rows cannot be deleted (order_id: %)', OLD.order_id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_order_items rows are strictly immutable (order_id: %)', OLD.order_id;
  END IF;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_order_items_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_order_items_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_order_items_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_order_items_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_order_items_immutability();

-- Guard 11h: Checkout intents immutability guard
CREATE FUNCTION public.guard_checkout_intents_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_intents rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- On UPDATE: core attributes are strictly immutable
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.item_module_ids IS DISTINCT FROM OLD.item_module_ids OR
     NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key OR
     NEW.expected_order_id IS DISTINCT FROM OLD.expected_order_id OR
     NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
     NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
     NEW.environment IS DISTINCT FROM OLD.environment OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method OR
     NEW.channel_code IS DISTINCT FROM OLD.channel_code OR
     NEW.allowed_channels_snapshot IS DISTINCT FROM OLD.allowed_channels_snapshot OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.currency IS DISTINCT FROM OLD.currency OR
     NEW.active_basket_key IS DISTINCT FROM OLD.active_basket_key OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cannot mutate immutable checkout intent core attributes (id: %)', OLD.id;
  END IF;

  -- Monotonic status transitions only
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('completed', 'cancelled', 'expired') THEN
      RAISE EXCEPTION 'Cannot alter checkout intent % status from terminal state % to %', OLD.id, OLD.status, NEW.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_checkout_intents_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_intents_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_intents_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_intents_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_intents
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_intents_immutability();

-- Guard 11h-2: Checkout intent keys immutability guard
CREATE FUNCTION public.guard_checkout_intent_keys_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_intent_keys rows cannot be deleted (id: %)', OLD.id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_intent_keys rows are strictly immutable (id: %)', OLD.id;
  END IF;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_intent_keys_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_intent_keys_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_intent_keys_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_intent_keys_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_intent_keys
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_intent_keys_immutability();

-- Guard 11i: Payment invoices immutability guard
CREATE FUNCTION public.guard_payment_invoices_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_invoices rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- Core invoice attributes are strictly immutable
  IF NEW.contract_version IS DISTINCT FROM OLD.contract_version OR
     NEW.id IS DISTINCT FROM OLD.id OR
     NEW.order_id IS DISTINCT FROM OLD.order_id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.merchant_order_id IS DISTINCT FROM OLD.merchant_order_id OR
     NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
     NEW.environment IS DISTINCT FROM OLD.environment OR
     NEW.currency IS DISTINCT FROM OLD.currency OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.channel_code IS DISTINCT FROM OLD.channel_code OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method OR
     NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
     NEW.settlement_event_id IS DISTINCT FROM OLD.settlement_event_id OR
     NEW.outbox_event_id IS DISTINCT FROM OLD.outbox_event_id OR
     NEW.expires_at IS DISTINCT FROM OLD.expires_at OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cannot mutate immutable payment invoice core attributes (id: %)', OLD.id;
  END IF;

  -- One-time provider_reference binding: once set, can never be altered
  IF OLD.provider_reference IS NOT NULL AND NEW.provider_reference IS DISTINCT FROM OLD.provider_reference THEN
    RAISE EXCEPTION 'Cannot mutate established provider_reference (id: %)', OLD.id;
  END IF;

  -- Monotonic payment_recorded: once true, cannot be set to false
  IF OLD.payment_recorded = true AND NEW.payment_recorded = false THEN
    RAISE EXCEPTION 'Cannot un-record recorded payment on invoice %', OLD.id;
  END IF;

  -- Monotonic paid status protection: once paid, status can never be un-paid
  IF OLD.status = 'paid' AND NEW.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Cannot alter settled invoice paid status (id: %)', OLD.id;
  END IF;

  IF NEW.paid_at IS DISTINCT FROM OLD.paid_at THEN
    RAISE EXCEPTION 'No fabricated provider paid timestamp';
  END IF;
  IF OLD.payment_recorded AND (NEW.payment_recorded_at IS DISTINCT FROM OLD.payment_recorded_at OR
    NEW.review_reason IS DISTINCT FROM OLD.review_reason) THEN
    RAISE EXCEPTION 'Recorded payment provenance is immutable';
  END IF;

  -- Terminal fulfillment status immutability
  IF OLD.fulfillment_status IN ('fulfilled', 'needs_review') AND NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    RAISE EXCEPTION 'Cannot alter terminal fulfillment status % on invoice %', OLD.fulfillment_status, OLD.id;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_payment_invoices_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_payment_invoices_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_payment_invoices_immutability() TO postgres;

CREATE TRIGGER trg_guard_payment_invoices_immutability
  BEFORE UPDATE OR DELETE ON public.payment_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_payment_invoices_immutability();

-- Guard 11j: Module access grants integrity guard
CREATE FUNCTION public.guard_module_access_grants_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
  v_mod public.course_modules%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'module_access_grants rows cannot be deleted (id: %)', OLD.id;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Verify parent order
    SELECT * INTO v_order
    FROM public.checkout_orders
    WHERE id = NEW.checkout_order_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Grant references non-existent checkout order %', NEW.checkout_order_id;
    END IF;

    IF v_order.order_kind IS DISTINCT FROM 'modular' THEN
      RAISE EXCEPTION 'module_access_grants requires order_kind modular (order_id: %)', NEW.checkout_order_id;
    END IF;

    IF v_order.user_id IS DISTINCT FROM NEW.user_id THEN
      RAISE EXCEPTION 'Grant user_id does not match order user_id';
    END IF;

    IF v_order.program_id IS DISTINCT FROM NEW.program_id::text THEN
      RAISE EXCEPTION 'Grant program_id does not match order program_id';
    END IF;

    -- Verify course module and composite program consistency
    SELECT * INTO v_mod
    FROM public.course_modules
    WHERE id = NEW.module_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Grant references non-existent course module %', NEW.module_id;
    END IF;

    IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN
      RAISE EXCEPTION 'Grant program_id does not match module program_id';
    END IF;

    -- Verify payment invoice is recorded as paid
    IF NOT EXISTS (
      SELECT 1 FROM public.payment_invoices
      WHERE order_id = NEW.checkout_order_id AND status = 'paid' AND payment_recorded = true
    ) THEN
      RAISE EXCEPTION 'Cannot grant module access: payment is not recorded as paid on invoice for order %', NEW.checkout_order_id;
    END IF;

    -- Verify module was part of the order snapshot
    IF NOT EXISTS (
      SELECT 1 FROM public.checkout_order_items
      WHERE order_id = NEW.checkout_order_id AND module_id = NEW.module_id
    ) THEN
      RAISE EXCEPTION 'Module % was not purchased in checkout order %', NEW.module_id, NEW.checkout_order_id;
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.user_id IS DISTINCT FROM OLD.user_id OR
       NEW.program_id IS DISTINCT FROM OLD.program_id OR
       NEW.module_id IS DISTINCT FROM OLD.module_id OR
       NEW.checkout_order_id IS DISTINCT FROM OLD.checkout_order_id OR
       NEW.granted_at IS DISTINCT FROM OLD.granted_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable module access grant core attributes (id: %)', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_module_access_grants_integrity() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_module_access_grants_integrity() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_module_access_grants_integrity() TO postgres;

CREATE TRIGGER trg_guard_module_access_grants_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.module_access_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_module_access_grants_integrity();

-- Guard 11k: Checkout settlement events immutability guard
CREATE FUNCTION public.guard_checkout_settlement_events_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_settlement_events rows cannot be deleted (id: %)', OLD.id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_settlement_events rows are strictly immutable (id: %)', OLD.id;
  END IF;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_settlement_events_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_settlement_events_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_settlement_events_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_settlement_events_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_settlement_events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_settlement_events_immutability();

-- Guard 11l: Checkout gateway accounts immutability guard
CREATE FUNCTION public.guard_checkout_gateway_accounts_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.checkout_intents WHERE gateway_account_id = OLD.id LIMIT 1) OR
       EXISTS (SELECT 1 FROM public.payment_invoices WHERE gateway_account_id = OLD.id LIMIT 1) THEN
      RAISE EXCEPTION 'checkout_gateway_accounts % cannot be deleted while referenced by active intents or invoices', OLD.id;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.provider IS DISTINCT FROM OLD.provider OR
       NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
       NEW.environment IS DISTINCT FROM OLD.environment OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable checkout gateway account core attributes (id: %)', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_gateway_accounts_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_gateway_accounts_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_gateway_accounts_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_gateway_accounts_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_gateway_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_gateway_accounts_immutability();

-- ------------------------------------------------------------------------------
-- 12. ROW LEVEL SECURITY AND PERMISSION ENFORCEMENT
-- ------------------------------------------------------------------------------

-- Enable & Force RLS on all newly defined tables
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules FORCE ROW LEVEL SECURITY;

ALTER TABLE public.course_module_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_module_lessons FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_gateway_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_gateway_accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_intents FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_intent_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_intent_keys FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_order_items FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payment_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.module_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_access_grants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_bundle_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_bundle_grants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_settlement_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_settlement_events FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox FORCE ROW LEVEL SECURITY;

-- Explicitly revoke default privileges inherited from public
REVOKE ALL ON TABLE public.course_modules FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.course_module_lessons FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_gateway_accounts FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_intents FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_intent_keys FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_order_items FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.payment_invoices FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.module_access_grants FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_bundle_grants FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_settlement_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.notification_outbox FROM PUBLIC, anon, authenticated, service_role;

-- Table owner postgres retains full administration rights
GRANT ALL ON TABLE public.course_modules TO postgres;
GRANT ALL ON TABLE public.course_module_lessons TO postgres;
GRANT ALL ON TABLE public.checkout_gateway_accounts TO postgres;
GRANT ALL ON TABLE public.checkout_intents TO postgres;
GRANT ALL ON TABLE public.checkout_intent_keys TO postgres;
GRANT ALL ON TABLE public.checkout_order_items TO postgres;
GRANT ALL ON TABLE public.payment_invoices TO postgres;
GRANT ALL ON TABLE public.module_access_grants TO postgres;
GRANT ALL ON TABLE public.checkout_bundle_grants TO postgres;
GRANT ALL ON TABLE public.checkout_settlement_events TO postgres;
GRANT ALL ON TABLE public.notification_outbox TO postgres;

-- Service_role retains necessary SELECT rights for runtime inspection and webhook processing.
-- Direct INSERT/UPDATE/DELETE on money/grants tables are denied; mutations occur via DEFINER RPCs.
GRANT SELECT ON TABLE public.course_modules TO service_role;
GRANT SELECT ON TABLE public.course_module_lessons TO service_role;
GRANT SELECT ON TABLE public.checkout_gateway_accounts TO service_role;
GRANT SELECT ON TABLE public.checkout_intents TO service_role;
GRANT SELECT ON TABLE public.checkout_intent_keys TO service_role;
GRANT SELECT ON TABLE public.checkout_order_items TO service_role;
GRANT SELECT ON TABLE public.payment_invoices TO service_role;
GRANT SELECT ON TABLE public.module_access_grants TO service_role;
GRANT SELECT ON TABLE public.checkout_bundle_grants TO service_role;
GRANT SELECT ON TABLE public.checkout_settlement_events TO service_role;
GRANT SELECT ON TABLE public.notification_outbox TO service_role;

-- SAFE COLUMN-LEVEL SELECT GRANTS:
-- course_module_lessons: explicitly grant ONLY safe fields to anon/authenticated (NO video_url!)
GRANT SELECT (id, module_id, program_id, title, description, sort_order, is_published, created_at, updated_at)
  ON public.course_module_lessons TO anon, authenticated;

-- course_modules: grant safe columns to anon/authenticated
GRANT SELECT (id, program_id, title, description, price_idr, sort_order, is_published, created_at, updated_at)
  ON public.course_modules TO anon, authenticated;

-- Explicit read-only grants to authenticated where RLS policies permit
GRANT SELECT ON TABLE public.checkout_gateway_accounts TO authenticated;
GRANT SELECT ON TABLE public.checkout_intents TO authenticated;
GRANT SELECT ON TABLE public.checkout_intent_keys TO authenticated;
GRANT SELECT ON TABLE public.checkout_order_items TO authenticated;
GRANT SELECT ON TABLE public.payment_invoices TO authenticated;
GRANT SELECT ON TABLE public.module_access_grants TO authenticated;
GRANT SELECT ON TABLE public.checkout_bundle_grants TO authenticated;
GRANT SELECT ON TABLE public.checkout_settlement_events TO authenticated;
GRANT SELECT ON TABLE public.notification_outbox TO authenticated;

-- Policies for course_modules
CREATE POLICY course_modules_public_read ON public.course_modules
  FOR SELECT TO public
  USING (is_published = true);

CREATE POLICY course_modules_admin_all ON public.course_modules
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for course_module_lessons: SAFE READ REQUIRES PARENT MODULE TO BE PUBLISHED AND SAME PROGRAM
CREATE POLICY course_module_lessons_public_read ON public.course_module_lessons
  FOR SELECT TO public
  USING (
    is_published = true AND EXISTS (
      SELECT 1 FROM public.course_modules m
      WHERE m.id = course_module_lessons.module_id
        AND m.program_id = course_module_lessons.program_id
        AND m.is_published = true
    )
  );

CREATE POLICY course_module_lessons_admin_all ON public.course_module_lessons
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_gateway_accounts: ADMIN SELECT ONLY.
CREATE POLICY gateway_accounts_admin_read ON public.checkout_gateway_accounts
  FOR SELECT TO authenticated
  USING (public.app_is_admin());

-- Policies for checkout_intents
CREATE POLICY checkout_intents_read_own ON public.checkout_intents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY checkout_intents_admin_all ON public.checkout_intents
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_intent_keys
CREATE POLICY checkout_intent_keys_read_own ON public.checkout_intent_keys
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY checkout_intent_keys_admin_all ON public.checkout_intent_keys
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_order_items
CREATE POLICY checkout_order_items_read_own ON public.checkout_order_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.checkout_orders o
    WHERE o.id = checkout_order_items.order_id AND o.user_id = auth.uid()
  ));

CREATE POLICY checkout_order_items_admin_all ON public.checkout_order_items
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for payment_invoices: Owner Read or Admin All
CREATE POLICY payment_invoices_read_own ON public.payment_invoices
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY payment_invoices_admin_all ON public.payment_invoices
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for module_access_grants: Owner Read or Admin All
CREATE POLICY module_access_grants_read_own ON public.module_access_grants
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY module_access_grants_admin_all ON public.module_access_grants
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_bundle_grants: Owner Read or Admin All
CREATE POLICY checkout_bundle_grants_read_own ON public.checkout_bundle_grants
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY checkout_bundle_grants_admin_all ON public.checkout_bundle_grants
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_settlement_events: Admin Read Only
CREATE POLICY settlement_events_admin_read ON public.checkout_settlement_events
  FOR SELECT TO authenticated
  USING (public.app_is_admin());

-- Policies for notification_outbox: Admin Read Only
CREATE POLICY notification_outbox_admin_read ON public.notification_outbox
  FOR SELECT TO authenticated
  USING (public.app_is_admin());
