-- ============================================================================
-- DRAFT: MODULAR CHECKOUT ORDER ITEMS & MANUAL CONFIRMATION PATCH
-- Status: DRAFT / NOT ENGINE VALIDATED / DO NOT APPLY
-- Target: PostgreSQL 17 / Supabase Staging
-- Scope:
--   Part 1: checkout_orders hardening (order_kind, module_commerce_version, idempotency_key, payment_account_id)
--   Part 2: checkout_order_items immutable snapshot table
--   Part 3: Explicit ACL privileges & RLS (Direct buyer DML revoked)
--   Part 4: Transactional buyer modular checkout RPC (create_modular_checkout_order)
--   Part 5: Transactional admin modular confirmation RPC (confirm_modular_checkout_order)
-- Execution: Single Atomic Transaction (BEGIN ... COMMIT)
-- Invariants:
--   - No unified patch replay. Additive staging milestone only.
--   - No backfill of legacy orders; order_kind nullable for legacy rows.
--   - Authoritative server pricing and catalog locking (no client prices).
--   - Exact item snapshots persisted in same transaction as order.
--   - Idempotency key bound to buyer + canonical basket.
--   - Grants bound strictly to persisted items and parent order.
--   - ZERO video_access or LMS role/enrollment blanket rights minted for modular purchases.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. TRANSACTION SETUP & SEARCH PATH SAFETY
-- ----------------------------------------------------------------------------

SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';

-- ----------------------------------------------------------------------------
-- 1. PRE-EXECUTION PREREQUISITE ASSERTIONS (FAIL IF SCHEMA DRIFT)
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  -- 1.1 Assert PostgreSQL 17.x strictly (>= 170000 and < 180000)
  IF current_setting('server_version_num')::integer < 170000 OR current_setting('server_version_num')::integer >= 180000 THEN
    RAISE EXCEPTION 'Requires PostgreSQL 17.x (>= 170000 and < 180000). Detected version: %', current_setting('server_version');
  END IF;

  -- 1.2 Assert prerequisite table: public.checkout_orders(id uuid, user_id uuid, program_id text, amount numeric, status text)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'checkout_orders'
      AND c.relkind = 'r'
      AND a.attname = 'id'
      AND NOT a.attisdropped
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.checkout_orders not found in pg_catalog';
  END IF;

  -- 1.3 Assert prerequisite table: public.course_modules(id uuid, program_id uuid, price_idr bigint, is_published bool)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'course_modules'
      AND c.relkind = 'r'
      AND a.attname = 'price_idr'
      AND NOT a.attisdropped
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.course_modules(price_idr) not found in pg_catalog';
  END IF;

  -- 1.4 Assert prerequisite table: public.module_access_grants(id uuid, user_id uuid, program_id uuid, module_id uuid, checkout_order_id uuid)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'module_access_grants'
      AND c.relkind = 'r'
      AND a.attname = 'checkout_order_id'
      AND NOT a.attisdropped
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.module_access_grants(checkout_order_id) not found in pg_catalog';
  END IF;

  -- 1.5 Assert prerequisite table: public.marketing_programs(id uuid, name text, is_active bool)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'marketing_programs'
      AND c.relkind = 'r'
      AND a.attname = 'id'
      AND NOT a.attisdropped
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.marketing_programs not found in pg_catalog';
  END IF;

  -- 1.6 Assert prerequisite table: public.payment_accounts(id uuid, is_active bool)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'payment_accounts'
      AND c.relkind = 'r'
      AND a.attname = 'id'
      AND NOT a.attisdropped
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.payment_accounts not found in pg_catalog';
  END IF;

  -- 1.7 Assert prerequisite table: public.users(id uuid, role text)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'users'
      AND c.relkind = 'r'
      AND a.attname = 'role'
      AND NOT a.attisdropped
  ) THEN
    RAISE EXCEPTION 'Prerequisite table public.users(role) not found in pg_catalog';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- PART 1: CHECKOUT_ORDERS HARDENING & MODULAR MARKERS
-- ----------------------------------------------------------------------------

-- Add order_kind column: nullable, strictly no legacy backfill
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.checkout_orders'::regclass
      AND attname = 'order_kind'
      AND NOT attisdropped
  ) THEN
    ALTER TABLE public.checkout_orders
      ADD COLUMN order_kind text NULL;
  END IF;
END $$;

-- Add module_commerce_version column
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.checkout_orders'::regclass
      AND attname = 'module_commerce_version'
      AND NOT attisdropped
  ) THEN
    ALTER TABLE public.checkout_orders
      ADD COLUMN module_commerce_version integer NULL;
  END IF;
END $$;

-- Add idempotency_key column
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.checkout_orders'::regclass
      AND attname = 'idempotency_key'
      AND NOT attisdropped
  ) THEN
    ALTER TABLE public.checkout_orders
      ADD COLUMN idempotency_key text NULL;
  END IF;
END $$;

-- Add payment_account_id column with FK
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.checkout_orders'::regclass
      AND attname = 'payment_account_id'
      AND NOT attisdropped
  ) THEN
    ALTER TABLE public.checkout_orders
      ADD COLUMN payment_account_id uuid NULL REFERENCES public.payment_accounts(id) ON DELETE RESTRICT;
  END IF;
END $$;

-- Enforce check constraints on added columns
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.checkout_orders'::regclass
      AND conname = 'chk_checkout_orders_order_kind'
  ) THEN
    ALTER TABLE public.checkout_orders
      ADD CONSTRAINT chk_checkout_orders_order_kind
      CHECK (order_kind IS NULL OR order_kind IN ('legacy_bundle', 'modular'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.checkout_orders'::regclass
      AND conname = 'chk_checkout_orders_mc_version'
  ) THEN
    ALTER TABLE public.checkout_orders
      ADD CONSTRAINT chk_checkout_orders_mc_version
      CHECK (module_commerce_version IS NULL OR module_commerce_version >= 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.checkout_orders'::regclass
      AND conname = 'chk_checkout_orders_idempotency_len'
  ) THEN
    ALTER TABLE public.checkout_orders
      ADD CONSTRAINT chk_checkout_orders_idempotency_len
      CHECK (idempotency_key IS NULL OR (char_length(idempotency_key) >= 16 AND char_length(idempotency_key) <= 128));
  END IF;
END $$;

-- Unique partial index for idempotency: prevents buyer race conditions
CREATE UNIQUE INDEX IF NOT EXISTS uq_checkout_orders_user_idempotency
  ON public.checkout_orders(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_checkout_orders_order_kind
  ON public.checkout_orders(order_kind)
  WHERE order_kind IS NOT NULL;

-- ----------------------------------------------------------------------------
-- PART 2: CHECKOUT_ORDER_ITEMS IMMUTABLE SNAPSHOT TABLE
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.checkout_order_items (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  module_id uuid NOT NULL,
  program_id uuid NOT NULL,
  title text NOT NULL,
  price_idr bigint NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT chk_checkout_order_items_title_len CHECK (char_length(trim(title)) >= 1 AND char_length(title) <= 255),
  CONSTRAINT chk_checkout_order_items_price_idr CHECK (price_idr > 0 AND price_idr <= 1000000000),
  CONSTRAINT chk_checkout_order_items_sort_order CHECK (sort_order >= 0 AND sort_order <= 1000000),
  CONSTRAINT uq_checkout_order_items_order_module UNIQUE (order_id, module_id),
  CONSTRAINT fk_checkout_order_items_composite_module FOREIGN KEY (program_id, module_id)
    REFERENCES public.course_modules(program_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_checkout_order_items_order_id ON public.checkout_order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_checkout_order_items_module_id ON public.checkout_order_items(module_id);

-- ----------------------------------------------------------------------------
-- PART 3: ACL & RLS HARDENING (REMOVE DIRECT CLIENT DML)
-- ----------------------------------------------------------------------------

-- 3.1 ACL for checkout_order_items
REVOKE ALL ON TABLE public.checkout_order_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.checkout_order_items TO service_role;
GRANT SELECT ON TABLE public.checkout_order_items TO authenticated;

-- 3.2 Revoke direct client DML on checkout_orders so buyers cannot forge amount or status
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.checkout_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.checkout_orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.checkout_orders TO service_role;

-- 3.3 RLS on checkout_order_items
ALTER TABLE public.checkout_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_order_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_read_own_order_items ON public.checkout_order_items;
CREATE POLICY user_read_own_order_items ON public.checkout_order_items
  FOR SELECT TO authenticated
  USING (
    auth.uid() IS NOT NULL AND (
      EXISTS (
        SELECT 1 FROM public.checkout_orders o
        WHERE o.id = checkout_order_items.order_id
          AND o.user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = auth.uid() AND u.role = 'admin'
      )
    )
  );

-- ----------------------------------------------------------------------------
-- PART 4: TRANSACTIONAL BUYER MODULAR CHECKOUT RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_modular_checkout_order(
  p_program_id text,
  p_module_ids uuid[],
  p_payment_method text,
  p_payment_account_id uuid,
  p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_buyer_id uuid;
  v_program_uuid uuid;
  v_program_name text;
  v_order_id uuid;
  v_existing_order record;
  v_existing_item_ids uuid[];
  v_sorted_input_ids uuid[];
  v_item_count integer;
  v_total_amount bigint;
  v_account_exists boolean;
  v_conflict_grant record;
  v_order_items_json jsonb;
BEGIN
  -- 1. Fresh canonical user identity (auth.uid())
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: Autentikasi diperlukan untuk melakukan checkout';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_buyer_id) THEN
    RAISE EXCEPTION 'User profile tidak ditemukan';
  END IF;

  -- 2. Validate input parameters
  IF p_program_id IS NULL OR trim(p_program_id) = '' THEN
    RAISE EXCEPTION 'Program ID tidak boleh kosong';
  END IF;

  BEGIN
    v_program_uuid := p_program_id::uuid;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'Format Program ID tidak valid';
  END;

  IF p_module_ids IS NULL OR array_length(p_module_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Daftar modul yang dipilih tidak boleh kosong';
  END IF;

  v_item_count := array_length(p_module_ids, 1);
  IF v_item_count < 1 OR v_item_count > 50 THEN
    RAISE EXCEPTION 'Jumlah modul yang dipilih harus antara 1 dan 50 (diterima: %)', v_item_count;
  END IF;

  -- Verify no duplicates in input array
  SELECT array_agg(DISTINCT id ORDER BY id) INTO v_sorted_input_ids
  FROM unnest(p_module_ids) AS id;

  IF array_length(v_sorted_input_ids, 1) <> v_item_count THEN
    RAISE EXCEPTION 'Modul duplikat terdeteksi dalam pilihan checkout';
  END IF;

  IF p_payment_method IS NULL OR trim(p_payment_method) <> 'manual_transfer' THEN
    RAISE EXCEPTION 'Metode pembayaran untuk paket modular pada milestone ini hanya mendukung transfer manual (manual_transfer)';
  END IF;

  IF p_payment_account_id IS NULL THEN
    RAISE EXCEPTION 'Rekening tujuan pembayaran harus dipilih';
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 16 OR char_length(p_idempotency_key) > 128 THEN
    RAISE EXCEPTION 'Kunci idempotensi (requestKey) harus berupa string berukuran 16-128 karakter';
  END IF;

  -- 3. Concurrency Lock: transaction-scoped advisory lock for this buyer & program
  PERFORM pg_advisory_xact_lock(hashtext('modular_checkout:' || v_buyer_id::text || ':' || p_program_id));

  -- 4. Verify selected manual payment account is active
  SELECT is_active INTO v_account_exists
  FROM public.payment_accounts
  WHERE id = p_payment_account_id AND is_active = true;

  IF v_account_exists IS NOT TRUE THEN
    RAISE EXCEPTION 'Rekening pembayaran tidak ditemukan atau sudah tidak aktif';
  END IF;

  -- 5. Idempotency Check: Same request key bound to buyer
  SELECT id, user_id, program_id, amount, status, order_kind, created_at
  INTO v_existing_order
  FROM public.checkout_orders
  WHERE user_id = v_buyer_id AND idempotency_key = trim(p_idempotency_key);

  IF v_existing_order.id IS NOT NULL THEN
    -- Check canonical basket match
    SELECT array_agg(module_id ORDER BY module_id) INTO v_existing_item_ids
    FROM public.checkout_order_items
    WHERE order_id = v_existing_order.id;

    IF v_existing_order.program_id = p_program_id AND v_existing_item_ids = v_sorted_input_ids THEN
      -- EXACT SAME REQUEST: Return same order and snapshot even after catalog price changes
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'module_id', i.module_id,
          'program_id', i.program_id,
          'title', i.title,
          'price_idr', i.price_idr,
          'sort_order', i.sort_order
        ) ORDER BY i.sort_order
      ) INTO v_order_items_json
      FROM public.checkout_order_items i
      WHERE i.order_id = v_existing_order.id;

      RETURN jsonb_build_object(
        'order_id', v_existing_order.id,
        'user_id', v_existing_order.user_id,
        'program_id', v_existing_order.program_id,
        'amount', v_existing_order.amount,
        'status', v_existing_order.status,
        'order_kind', v_existing_order.order_kind,
        'is_idempotent_replay', true,
        'items', COALESCE(v_order_items_json, '[]'::jsonb)
      );
    ELSE
      -- CHANGED PAYLOAD FOR SAME KEY: Must strictly reject
      RAISE EXCEPTION 'Idempotency conflict: Kunci permintaan telah digunakan dengan data modul atau program yang berbeda';
    END IF;
  END IF;

  -- 6. Reject overlapping pending orders for the same program to prevent duplicate pending charges
  IF EXISTS (
    SELECT 1 FROM public.checkout_orders
    WHERE user_id = v_buyer_id
      AND program_id = p_program_id
      AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Terdapat pesanan tertunda yang belum diselesaikan untuk program ini. Silakan selesaikan atau batalkan pesanan sebelumnya terlebih dahulu.';
  END IF;

  -- 7. Validate marketing program exists and active
  SELECT name INTO v_program_name
  FROM public.marketing_programs
  WHERE id = v_program_uuid AND is_active = true;

  IF v_program_name IS NULL THEN
    RAISE EXCEPTION 'Program tidak ditemukan atau belum aktif';
  END IF;

  -- 8. Catalog row locking (FOR SHARE) & authoritative server price aggregation
  -- Fails closed if any module does not exist, belongs to different program, or is not published
  SELECT count(*), coalesce(sum(price_idr), 0)
  INTO v_item_count, v_total_amount
  FROM public.course_modules
  WHERE program_id = v_program_uuid
    AND id = ANY(p_module_ids)
    AND is_published = true
  FOR SHARE;

  IF v_item_count <> array_length(p_module_ids, 1) THEN
    RAISE EXCEPTION 'Satu atau lebih modul tidak ditemukan, tidak aktif, atau tidak termasuk dalam program ini';
  END IF;

  IF v_total_amount <= 0 OR v_total_amount > 1000000000 THEN
    RAISE EXCEPTION 'Kalkulasi total harga katalog tidak valid (% IDR)', v_total_amount;
  END IF;

  -- 9. Ownership Verification (Legacy Video Access & Bound Paid Module Grants)
  -- 9.1 Full program legacy access check
  IF EXISTS (
    SELECT 1 FROM public.video_access
    WHERE user_id = v_buyer_id
      AND program_id = p_program_id
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > clock_timestamp())
  ) THEN
    RAISE EXCEPTION 'Pengguna telah memiliki akses penuh ke seluruh video program ini';
  END IF;

  -- 9.2 Individual module grant check
  SELECT g.module_id INTO v_conflict_grant
  FROM public.module_access_grants g
  JOIN public.checkout_orders o ON o.id = g.checkout_order_id
  WHERE g.user_id = v_buyer_id
    AND g.program_id = v_program_uuid
    AND g.module_id = ANY(p_module_ids)
    AND g.is_active = true
    AND o.status IN ('confirmed', 'paid')
    AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp())
  LIMIT 1;

  IF v_conflict_grant.module_id IS NOT NULL THEN
    RAISE EXCEPTION 'Pengguna telah memiliki hak akses aktif untuk salah satu modul yang dipilih (ID: %)', v_conflict_grant.module_id;
  END IF;

  -- 10. Atomic Single Transaction INSERT: checkout_orders + checkout_order_items
  v_order_id := pg_catalog.gen_random_uuid();

  INSERT INTO public.checkout_orders (
    id,
    user_id,
    program_id,
    program_name,
    tier_type,
    tier_label,
    amount,
    payment_method,
    status,
    notes,
    payment_account_id,
    order_kind,
    module_commerce_version,
    idempotency_key,
    created_at,
    updated_at
  ) VALUES (
    v_order_id,
    v_buyer_id,
    p_program_id,
    v_program_name,
    'junior',
    'Modular (' || v_item_count || ' Modul)',
    v_total_amount,
    p_payment_method,
    'pending',
    'Selected account: ' || p_payment_account_id::text,
    p_payment_account_id,
    'modular',
    1,
    trim(p_idempotency_key),
    clock_timestamp(),
    clock_timestamp()
  );

  INSERT INTO public.checkout_order_items (
    order_id,
    module_id,
    program_id,
    title,
    price_idr,
    sort_order,
    created_at
  )
  SELECT
    v_order_id,
    m.id,
    m.program_id,
    m.title,
    m.price_idr,
    m.sort_order,
    clock_timestamp()
  FROM public.course_modules m
  WHERE m.program_id = v_program_uuid
    AND m.id = ANY(p_module_ids)
  ORDER BY m.sort_order;

  -- 11. Build and return structured authoritative order receipt
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', i.id,
      'module_id', i.module_id,
      'program_id', i.program_id,
      'title', i.title,
      'price_idr', i.price_idr,
      'sort_order', i.sort_order
    ) ORDER BY i.sort_order
  ) INTO v_order_items_json
  FROM public.checkout_order_items i
  WHERE i.order_id = v_order_id;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'user_id', v_buyer_id,
    'program_id', p_program_id,
    'amount', v_total_amount,
    'status', 'pending',
    'order_kind', 'modular',
    'is_idempotent_replay', false,
    'items', COALESCE(v_order_items_json, '[]'::jsonb)
  );
END;
$$;

-- Explicit Function Permissions
REVOKE ALL ON FUNCTION public.create_modular_checkout_order(text, uuid[], text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_modular_checkout_order(text, uuid[], text, uuid, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- PART 5: TRANSACTIONAL ADMIN MODULAR CONFIRMATION RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.confirm_modular_checkout_order(
  p_order_id uuid,
  p_admin_notes text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL,
  p_target_status text DEFAULT 'confirmed'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_admin_id uuid;
  v_order record;
  v_items_count integer;
  v_items_sum bigint;
  v_existing_grants_count integer;
  v_grant_item record;
  v_now timestamptz;
BEGIN
  -- 1. Verify fresh admin authorization via public.users
  v_admin_id := auth.uid();
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: Autentikasi sesi admin diperlukan';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_admin_id AND role = 'admin') THEN
    RAISE EXCEPTION 'Forbidden: Hak akses administrator diperlukan untuk mengonfirmasi pesanan';
  END IF;

  -- 2. Validate target status
  IF p_target_status NOT IN ('confirmed', 'paid') THEN
    RAISE EXCEPTION 'Target status tidak valid (harus confirmed atau paid)';
  END IF;

  -- 3. Lock exact order record FOR UPDATE
  SELECT * INTO v_order
  FROM public.checkout_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Pesanan tidak ditemukan: %', p_order_id;
  END IF;

  -- 4. Require trusted modular order kind
  IF v_order.order_kind IS DISTINCT FROM 'modular' THEN
    RAISE EXCEPTION 'Pesanan bukan merupakan pesanan modular yang valid (order_kind: %)', v_order.order_kind;
  END IF;

  IF v_order.payment_method <> 'manual_transfer' THEN
    RAISE EXCEPTION 'Konfirmasi manual hanya berlaku untuk metode pembayaran transfer manual (manual_transfer)';
  END IF;

  IF v_order.user_id IS NULL THEN
    RAISE EXCEPTION 'Pesanan tidak memiliki user_id yang valid';
  END IF;

  -- 5. Duplicate call & terminal state idempotency checks
  IF v_order.status IN ('confirmed', 'paid') THEN
    -- Check if all items already have exact matching active grants
    SELECT count(*) INTO v_items_count
    FROM public.checkout_order_items
    WHERE order_id = p_order_id;

    SELECT count(*) INTO v_existing_grants_count
    FROM public.module_access_grants
    WHERE checkout_order_id = p_order_id
      AND user_id = v_order.user_id
      AND is_active = true;

    IF v_items_count > 0 AND v_items_count = v_existing_grants_count THEN
      -- COMPLETE PRIOR CONFIRMATION: Return already confirmed receipt cleanly
      RETURN jsonb_build_object(
        'order_id', v_order.id,
        'user_id', v_order.user_id,
        'status', v_order.status,
        'access_granted', v_order.access_granted,
        'already_confirmed', true,
        'message', 'Pesanan telah dikonfirmasi sebelumnya dengan hak akses lengkap'
      );
    ELSE
      -- INCOMPLETE PRIOR STATE: Fail closed to manual review, never blindly skip
      RAISE EXCEPTION 'Status pesanan telah % tetapi hak akses modul tidak lengkap (% item vs % grant aktif). Peninjauan manual diperlukan.',
        v_order.status, v_items_count, v_existing_grants_count;
    END IF;
  END IF;

  IF v_order.status <> 'pending' THEN
    RAISE EXCEPTION 'Pesanan dengan status % tidak dapat dikonfirmasi', v_order.status;
  END IF;

  IF v_order.payment_proof_url IS NULL OR length(trim(v_order.payment_proof_url)) = 0 THEN
    RAISE EXCEPTION 'Bukti pembayaran belum diunggah untuk pesanan ini';
  END IF;

  -- 6. Lock and validate persisted order items snapshots
  SELECT count(*), coalesce(sum(price_idr), 0)
  INTO v_items_count, v_items_sum
  FROM public.checkout_order_items
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF v_items_count < 1 THEN
    RAISE EXCEPTION 'Item pesanan modular tidak ditemukan dalam snapshot checkout_order_items';
  END IF;

  IF v_items_sum <> v_order.amount THEN
    RAISE EXCEPTION 'Ketidaksesuaian nominal: total snapshot modul (% IDR) tidak sesuai dengan total tagihan pesanan (% IDR)',
      v_items_sum, v_order.amount;
  END IF;

  -- 7. Grant individual module access from persisted snapshots
  v_now := clock_timestamp();

  FOR v_grant_item IN
    SELECT module_id, program_id
    FROM public.checkout_order_items
    WHERE order_id = p_order_id
    ORDER BY sort_order
  LOOP
    INSERT INTO public.module_access_grants (
      user_id,
      program_id,
      module_id,
      checkout_order_id,
      is_active,
      expires_at,
      created_at
    ) VALUES (
      v_order.user_id,
      v_grant_item.program_id,
      v_grant_item.module_id,
      v_order.id,
      true,
      p_expires_at,
      v_now
    )
    ON CONFLICT (checkout_order_id, module_id)
    DO UPDATE SET
      is_active = true,
      expires_at = EXCLUDED.expires_at;
  END LOOP;

  -- 8. Update order status and access flags atomically in SAME transaction
  UPDATE public.checkout_orders
  SET
    status = p_target_status,
    confirmed_by = v_admin_id,
    confirmed_at = v_now,
    access_granted = true,
    access_granted_at = v_now,
    admin_notes = COALESCE(p_admin_notes, admin_notes),
    updated_at = v_now
  WHERE id = p_order_id;

  -- STRICT INVARIANT: ZERO video_access, ZERO enrollments, ZERO users.role elevation!

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'user_id', v_order.user_id,
    'status', p_target_status,
    'access_granted', true,
    'granted_items_count', v_items_count,
    'already_confirmed', false,
    'confirmed_at', v_now
  );
END;
$$;

-- Explicit Function Permissions
REVOKE ALL ON FUNCTION public.confirm_modular_checkout_order(uuid, text, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_modular_checkout_order(uuid, text, timestamptz, text) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. POST-CREATION ASSERTIONS IN TRANSACTION
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  -- 6.1 Assert checkout_orders columns added
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.checkout_orders'::regclass
      AND attname = 'order_kind'
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Post-assertion failed: checkout_orders.order_kind missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.checkout_orders'::regclass
      AND attname = 'module_commerce_version'
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Post-assertion failed: checkout_orders.module_commerce_version missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.checkout_orders'::regclass
      AND attname = 'idempotency_key'
      AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'Post-assertion failed: checkout_orders.idempotency_key missing';
  END IF;

  -- 6.2 Assert checkout_order_items table exists
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'checkout_order_items'
      AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'Post-assertion failed: public.checkout_order_items table missing';
  END IF;

  -- 6.3 Assert RPCs exist
  IF to_regprocedure('public.create_modular_checkout_order(text, uuid[], text, uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'Post-assertion failed: public.create_modular_checkout_order procedure missing';
  END IF;

  IF to_regprocedure('public.confirm_modular_checkout_order(uuid, text, timestamptz, text)') IS NULL THEN
    RAISE EXCEPTION 'Post-assertion failed: public.confirm_modular_checkout_order procedure missing';
  END IF;
END $$;

COMMIT;
