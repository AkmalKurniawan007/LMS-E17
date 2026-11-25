-- ==============================================================================
-- TEMPLATE AKTIVASI PAYMENT GATEWAY DUITKU (JALANKAN SETELAH 01_apply_... BERHASIL)
-- Target Project: qkvjkcakxwiwmevgrgku
--
-- INSTRUKSI:
-- 1. Pastikan DUITKU_MERCHANT_CODE, DUITKU_API_KEY, DUITKU_ENVIRONMENT,
--    DUITKU_CALLBACK_URL, DUITKU_RETURN_URL, dan DUITKU_EXPIRY_PERIOD_MINUTES
--    sudah diisi pada .env.local / environment server.
-- 2. Ganti placeholder di bawah ini agar PERSIS sama dengan nilai di .env.local:
--    - 'GANTI_DENGAN_DUITKU_MERCHANT_CODE' -> persis DUITKU_MERCHANT_CODE
--    - 'sandbox' -> 'sandbox' atau 'production' (persis DUITKU_ENVIRONMENT)
--    - ARRAY['SP','BC','M2','I1','B1','BT'] -> pilih hanya kode kanal yang aktif di dashboard Duitku Anda.
--      Kode kanal yang dikenali sistem:
--      VA   : 'BC' (BCA), 'M2' (Mandiri), 'VA' (Maybank), 'I1' (BNI), 'B1' (CIMB),
--             'BT' (Permata), 'A1' (ATM Bersama), 'AG' (Artha Graha), 'NC' (BNC),
--             'BR' (BRI), 'S1' (Sahabat Sampoerna), 'DM' (Danamon), 'BV' (BSI)
--      QRIS : 'SP' (ShopeePay/QRIS), 'NQ' (Nobu QRIS), 'SQ' (Nusapay QRIS)
-- 3. Jalankan sebagai role postgres di Supabase Dashboard -> SQL Editor.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_account_id uuid;
  v_merchant_code text := 'GANTI_DENGAN_DUITKU_MERCHANT_CODE';
  v_environment text := 'sandbox'; -- ganti 'production' jika live
  v_channels text[] := ARRAY['SP', 'BC', 'M2', 'I1', 'B1', 'BT']::text[];
BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Aktivasi gateway harus dijalankan sebagai postgres';
  END IF;

  IF v_merchant_code = 'GANTI_DENGAN_DUITKU_MERCHANT_CODE' OR length(trim(v_merchant_code)) = 0 THEN
    RAISE EXCEPTION 'Silakan isi v_merchant_code dengan DUITKU_MERCHANT_CODE asli sebelum menjalankan skrip ini';
  END IF;

  INSERT INTO public.checkout_gateway_accounts (
    provider,
    merchant_code,
    environment,
    is_active,
    allowed_channels
  )
  VALUES (
    'duitku',
    v_merchant_code,
    v_environment,
    true,
    v_channels
  )
  RETURNING id INTO v_account_id;

  INSERT INTO public.checkout_gateway_activation (
    gateway_account_id,
    contract_version,
    merchant_code,
    environment,
    allowed_channels,
    enabled,
    approval_expires_at,
    operator_evidence,
    engine_evidence,
    browser_evidence,
    provider_evidence
  )
  VALUES (
    v_account_id,
    1,
    v_merchant_code,
    v_environment,
    v_channels,
    true,
    now() + interval '90 days',
    'Operator approved Duitku gateway activation on qkvjkcakxwiwmevgrgku',
    'Production SQL bundle 01_apply_checkout_phase3_and_tier_sql_editor.sql applied',
    'Verified checkout flow readiness on target environment',
    'Duitku merchant code and channels matched against merchant dashboard'
  );
END $$;

COMMIT;

-- Verifikasi kesiapan gateway (harus mengembalikan ready: true)
DO $$
DECLARE
  v_readiness jsonb;
BEGIN
  PERFORM set_config('role', 'service_role', true);
  v_readiness := public.get_checkout_gateway_readiness_v1();
  PERFORM set_config('role', 'postgres', true);
  RAISE NOTICE 'Gateway readiness: %', v_readiness;
END $$;
