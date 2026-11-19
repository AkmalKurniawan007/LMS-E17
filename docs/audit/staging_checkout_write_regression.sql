-- PHASE 4A ONLY: e17course-staging, after migration 000004, separate permission required.
-- DRAFT: not executed by the assistant. Run whole BEGIN ... ROLLBACK, never fragments.
-- Requires empty auth.users, public.users, marketing_leads, checkout_orders.
-- Do not delete data to satisfy this guard. Verify dashboard project manually.
-- Fictional fixtures; SQL role/JWT-claim simulation, NOT actual signed JWT/REST/login.
-- No enrollment or confirm RPC positive test: missing tier is a separate blocker.
-- On error: stop, never COMMIT; any open transaction must be rolled back on the same connection.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM public.users)
    OR EXISTS (SELECT 1 FROM public.marketing_leads) OR EXISTS (SELECT 1 FROM public.checkout_orders) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Auth/profil/lead/order harus kosong; jangan hapus data untuk memaksa fixture.';
  END IF;
  IF has_table_privilege('authenticated', 'public.checkout_orders', 'INSERT,UPDATE,DELETE')
    OR has_any_column_privilege('authenticated', 'public.checkout_orders', 'INSERT,UPDATE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Migrasi 000004 belum memenuhi target izin pembeli.';
  END IF;
END $$;

-- IDs are fixed fictional identifiers inside this rolled-back transaction.
INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data) VALUES
  ('40000000-0000-0000-0000-000000000001', 'phase4a_buyer_a@example.invalid', '{"full_name":"Fixture Buyer A"}', '{}'),
  ('40000000-0000-0000-0000-000000000002', 'phase4a_buyer_b@example.invalid', '{"full_name":"Fixture Buyer B"}', '{}'),
  ('40000000-0000-0000-0000-000000000003', 'phase4a_admin@example.invalid', '{"full_name":"Fixture Admin"}', '{}');
UPDATE public.users SET role = 'admin' WHERE id = '40000000-0000-0000-0000-000000000003';

INSERT INTO public.marketing_programs (id, slug, name, short_name, description, is_active)
VALUES ('40000000-0000-0000-0000-000000000010', 'phase4a-fictional-fixture', 'Fixture Program', 'Fixture', 'Fictional regression fixture', true);
INSERT INTO public.marketing_program_tiers (id, program_id, tier_type, label, price, is_active)
VALUES ('40000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000010', 'expert', 'Fixture Expert', 800000, true);

INSERT INTO public.checkout_orders (id, user_id, program_id, program_name, tier_type, tier_label, amount)
VALUES
  ('40000000-0000-0000-0000-000000000021', '40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000010', 'Fixture Program', 'expert', 'Fixture Expert', 800000),
  ('40000000-0000-0000-0000-000000000022', '40000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000010', 'Fixture Program', 'expert', 'Fixture Expert', 800000);

SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"40000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
END $$;

DO $$
DECLARE
  v_denied boolean;
BEGIN
  -- 1. Owner SELECT remains possible, while buyer B's order is invisible.
  IF (SELECT count(*) FROM public.checkout_orders) <> 1
    OR NOT EXISTS (SELECT 1 FROM public.checkout_orders WHERE id = '40000000-0000-0000-0000-000000000021')
    OR EXISTS (SELECT 1 FROM public.checkout_orders WHERE id = '40000000-0000-0000-0000-000000000022') THEN
    RAISE EXCEPTION 'UJI 1 GAGAL: Pembacaan order pemilik/isolasi A-B tidak sesuai.';
  END IF;

  -- 2. Even an own pending order cannot be directly inserted with a forged amount/access flag.
  v_denied := false;
  BEGIN
    INSERT INTO public.checkout_orders (user_id, program_id, program_name, tier_type, tier_label, amount, access_granted)
    VALUES ('40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000010', 'Fixture Program', 'complete', 'Forged', 1, true);
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'UJI 2 GAGAL: INSERT langsung pembeli tidak ditolak.'; END IF;

  -- 3. Explicit column UPDATE must fail too (column ACLs cannot bypass the table revoke).
  v_denied := false;
  BEGIN
    UPDATE public.checkout_orders SET amount = 1 WHERE id = '40000000-0000-0000-0000-000000000021';
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'UJI 3 GAGAL: UPDATE harga langsung tidak ditolak.'; END IF;

  -- 4. Status, owner, tier and access are not buyer-writable.
  v_denied := false;
  BEGIN
    UPDATE public.checkout_orders SET status = 'confirmed', access_granted = true,
      tier_type = 'complete', user_id = '40000000-0000-0000-0000-000000000002'
    WHERE id = '40000000-0000-0000-0000-000000000021';
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'UJI 4 GAGAL: UPDATE state/access langsung tidak ditolak.'; END IF;

  -- 5. Direct DELETE is not the supported cancellation pathway.
  v_denied := false;
  BEGIN
    DELETE FROM public.checkout_orders WHERE id = '40000000-0000-0000-0000-000000000021';
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'UJI 5 GAGAL: DELETE langsung tidak ditolak.'; END IF;
END $$;
RESET ROLE;

-- 6. Anonymous SQL role cannot insert an order either.
SET LOCAL ROLE anon;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{}', true);
END $$;
DO $$
DECLARE v_denied boolean := false;
BEGIN
  BEGIN
    INSERT INTO public.checkout_orders (program_id, program_name, tier_type, tier_label, amount)
    VALUES ('40000000-0000-0000-0000-000000000010', 'Fixture Program', 'expert', 'Fixture Expert', 1);
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'UJI 6 GAGAL: INSERT anon tidak ditolak.'; END IF;
END $$;
RESET ROLE;

-- 7. Application admin still reads via RLS, but direct JWT table writes are also revoked.
-- Its approved mutations must use authorized Server Actions or the guarded SECURITY DEFINER RPC.
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"40000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
END $$;
DO $$
DECLARE v_denied boolean := false;
BEGIN
  IF (SELECT count(*) FROM public.checkout_orders) <> 2 THEN
    RAISE EXCEPTION 'UJI 7 GAGAL: Admin tidak dapat membaca order fixture.';
  END IF;
  BEGIN
    UPDATE public.checkout_orders SET amount = 2 WHERE id = '40000000-0000-0000-0000-000000000021';
  EXCEPTION WHEN insufficient_privilege THEN v_denied := true;
  END;
  IF NOT v_denied THEN RAISE EXCEPTION 'UJI 7 GAGAL: Jalur tulis langsung authenticated masih terbuka.'; END IF;
END $$;
RESET ROLE;

-- 8. Trusted SQL service_role retains its write pathway; no buyer claim controls this role.
SET LOCAL ROLE service_role;
DO $$
DECLARE v_count int;
BEGIN
  INSERT INTO public.checkout_orders (id, user_id, program_id, program_name, tier_type, tier_label, amount)
  VALUES ('40000000-0000-0000-0000-000000000023', '40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000010', 'Fixture Program', 'expert', 'Fixture Expert', 800000);
  UPDATE public.checkout_orders SET notes = 'Trusted fixture write'
  WHERE id = '40000000-0000-0000-0000-000000000023';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'UJI 8 GAGAL: Jalur SQL service_role tidak memperbarui satu order.'; END IF;
END $$;
RESET ROLE;

-- Ensure no rejected mutation actually altered the authoritative fixture state.
DO $$
BEGIN
  IF (SELECT count(*) FROM public.checkout_orders) <> 3 OR EXISTS (
    SELECT 1 FROM public.checkout_orders WHERE amount <> 800000 OR status <> 'pending' OR access_granted
  ) THEN RAISE EXCEPTION 'REGRESI GAGAL: Mutasi yang ditolak mengubah fixture.'; END IF;
END $$;

-- This row proves assertions reached completion, NOT that the next ROLLBACK already ran.
SELECT 'PASS'::text AS status, '4A'::text AS phase, 8 AS skenario_database_internal;
ROLLBACK;
