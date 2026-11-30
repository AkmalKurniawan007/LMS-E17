\set ON_ERROR_STOP on
\getenv sock PGSOCK
CREATE FUNCTION pg_temp.ok(actual boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;
CREATE FUNCTION pg_temp.id(p int, n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-4000-8000-' || lpad(p::text, 4, '0') || lpad(n::text, 8, '0'))::uuid $$;
-- Run as a role for one call; reset afterwards. Errors propagate.
CREATE FUNCTION pg_temp.as_role(r text, sub uuid, stmt text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE out jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub::text, ''), false);
  EXECUTE format('SET LOCAL ROLE %I', r);
  BEGIN EXECUTE stmt INTO out; EXCEPTION WHEN OTHERS THEN RESET ROLE; RAISE; END;
  RESET ROLE;
  RETURN out;
END $$;
CREATE FUNCTION pg_temp.svc(n int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_role('service_role', NULL, format('SELECT public.mentoring_auto_place_order_v1(%L)', pg_temp.id(5, n))) $$;
CREATE FUNCTION pg_temp.open_b(n int, cap int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_role('authenticated', pg_temp.id(1, 1), format('SELECT public.set_mentoring_batch_registration_v1(%L, true, %s)', pg_temp.id(4, n), cap)) $$;
CREATE FUNCTION pg_temp.close_b(n int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.as_role('authenticated', pg_temp.id(1, 1), format('SELECT public.set_mentoring_batch_registration_v1(%L, false, NULL)', pg_temp.id(4, n))) $$;
-- Expect a statement to fail under a role with a message matching the pattern.
CREATE FUNCTION pg_temp.rejected(r text, sub uuid, stmt text, pattern text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE accepted boolean := false; msg text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(sub::text, ''), false);
    EXECUTE format('SET LOCAL ROLE %I', r);
    EXECUTE stmt;
    accepted := true;
    RAISE SQLSTATE 'P0099';
  EXCEPTION WHEN OTHERS THEN
    IF NOT accepted THEN msg := SQLERRM; END IF;
  END;
  IF accepted THEN RAISE EXCEPTION 'FAIL (accepted): %', label; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL (wrong error "%"): %', msg, label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;
CREATE FUNCTION pg_temp.fin() RETURNS text LANGUAGE sql AS $$
  SELECT md5(concat_ws('|',
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_orders t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_intents t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.payment_invoices t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_settlement_events t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_bundle_grants t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY order_id) FROM public.checkout_bundle_materials_v2 t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_package_evidence_v2 t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY id) FROM public.checkout_package_lifecycle_v2 t),
    (SELECT string_agg(to_jsonb(t)::text, ',' ORDER BY order_id) FROM public.checkout_pricing_v2 t))) $$;
CREATE FUNCTION pg_temp.mk_batch(n int, prog int, first_off int, tz text DEFAULT 'WIB') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.batches (id, program_id, name, start_date, end_date, timezone)
    VALUES (pg_temp.id(4, n), pg_temp.id(2, prog), 'B' || n, current_date - 5, current_date + 40, tz);
  INSERT INTO public.batch_mentors VALUES (pg_temp.id(4, n), pg_temp.id(1, 2));
  INSERT INTO public.sessions (batch_id, order_number, title, format, session_type, scheduled_at, start_time, end_time, meeting_link, meeting_link_status)
  SELECT pg_temp.id(4, n), k, 'Sesi ' || k, 'online', 'online', (current_date + first_off + k - 1)::timestamp AT TIME ZONE 'UTC',
    '10:00', '11:00', 'https://meet.example.test/s' || n, 'approved' FROM generate_series(1, 4) k;
END $$;
-- A complete, internally consistent Midtrans v2 order. Hashes use the production formulas of
-- assert_midtrans_scope_v2 / midtrans_chain_v2, so the real helper functions accept it.
-- state: paid | pending | cancelled. poison: break the stored quote hash (real scope check must fail).
CREATE FUNCTION pg_temp.mk_order(n int, buyer int, mp int, tier text, paid_at timestamptz, state text DEFAULT 'paid', poison boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o uuid := pg_temp.id(5, n); i uuid := pg_temp.id(6, n); v uuid := pg_temp.id(7, n); ev uuid := pg_temp.id(8, n);
  g uuid := pg_temp.id(9, n); evid uuid := pg_temp.id(10, n); gw uuid := pg_temp.id(13, 1); act uuid := pg_temp.id(14, 1);
  u uuid := pg_temp.id(1, buyer); p uuid := pg_temp.id(3, mp); kind text := CASE WHEN tier = 'junior' THEN 'modular' ELSE 'bundle' END;
  amount bigint := 200000; q jsonb; qh text; sh text; ch text; obs uuid := pg_temp.id(11, n);
BEGIN
  INSERT INTO public.checkout_gateway_accounts (id, provider, merchant_code, environment, is_active, allowed_channels)
    VALUES (gw, 'midtrans', 'm1', 'sandbox', true, ARRAY['SNAP']) ON CONFLICT DO NOTHING;
  INSERT INTO public.checkout_midtrans_activation_v2 (id, gateway_account_id, merchant_code, environment, checkout_mode, config_identity, enabled,
    operator_evidence, engine_evidence, browser_evidence, provider_evidence, approval_expires_at)
    VALUES (act, gw, 'm1', 'sandbox', 'SNAP', 'cfg-identity-1', true, 'x', 'x', 'x', 'x', now() + interval '30 days') ON CONFLICT DO NOTHING;
  q := jsonb_build_object('user_id', u, 'program_id', p, 'program_name', 'Program ' || mp, 'tier_label', 'Paket ' || tier,
    'order_kind', kind, 'tier_type', tier, 'amount', amount, 'module_ids', '[]'::jsonb, 'items', '[]'::jsonb,
    'source', jsonb_build_object('source_evidence_id', NULL), 'gross_amount', amount, 'credit_amount', 0, 'pricing_rule', 'verified-package-difference-v1');
  qh := encode(extensions.digest(q::text, 'sha256'), 'hex');
  q := q || jsonb_build_object('quote_hash', qh);
  sh := encode(extensions.digest(jsonb_build_object('quote', q, 'gateway_account_id', gw, 'merchant_code', 'm1', 'environment', 'sandbox',
    'channel', 'SNAP', 'config_identity', 'cfg-identity-1', 'activation_id', act)::text, 'sha256'), 'hex');
  INSERT INTO public.checkout_intents (id, user_id, program_id, order_kind, tier_type, item_module_ids, idempotency_key, expected_order_id,
    gateway_account_id, merchant_code, environment, payment_method, channel_code, allowed_channels_snapshot, scope_hash, amount, status, active_basket_key)
    VALUES (i, u, p, kind, tier, '{}', 'idempotency-key-' || n || '-xxxxxxxx', o, gw, 'm1', 'sandbox', 'midtrans', 'SNAP', ARRAY['SNAP'], sh, amount,
      CASE state WHEN 'paid' THEN 'completed' ELSE 'created' END, 'basket-' || n);
  INSERT INTO public.checkout_orders (id, user_id, program_id, program_name, tier_type, tier_label, amount, payment_method, status, order_kind, scope_hash, intent_id)
    VALUES (o, u, p::text, 'Program ' || mp, tier, 'Paket ' || tier, amount, 'midtrans',
      CASE state WHEN 'paid' THEN 'paid' WHEN 'cancelled' THEN 'cancelled' ELSE 'pending' END, kind, sh, i);
  INSERT INTO public.checkout_pricing_v2 (order_id, activation_id, config_identity, quote, quote_hash, source_evidence_id, scope_hash)
    VALUES (o, act, 'cfg-identity-1', q, CASE WHEN poison THEN repeat('0', 64) ELSE qh END, NULL, sh);
  INSERT INTO public.payment_invoices (contract_version, id, order_id, user_id, program_id, merchant_order_id, merchant_code, environment, amount,
    provider_reference, channel_code, scope_hash, order_kind, tier_type, payment_method, status, gateway_account_id, settlement_event_id,
    fulfillment_status, payment_recorded, payment_recorded_at, paid_at)
    VALUES (2, v, o, u, p, 'mo-' || n, 'm1', 'sandbox', amount, CASE WHEN state = 'paid' THEN 'ref-' || n END, 'SNAP', sh, kind, tier, 'midtrans',
      CASE WHEN state = 'paid' THEN 'paid' ELSE 'pending' END, gw, ev,
      CASE WHEN state = 'paid' THEN 'fulfilled' ELSE 'pending' END, state = 'paid', CASE WHEN state = 'paid' THEN paid_at END,
      CASE WHEN state = 'paid' THEN paid_at END);
  IF state = 'paid' AND kind = 'bundle' THEN
    INSERT INTO public.checkout_settlement_events (id, invoice_id, order_id, user_id, program_id, merchant_order_id, reference, amount, currency, merchant_code,
      environment, scope_hash, order_kind, tier_type, fulfillment_status, grants_complete)
      VALUES (ev, v, o, u, p, 'mo-' || n, 'ref-' || n, amount, 'IDR', 'm1', 'sandbox', sh, 'bundle', tier, 'fulfilled', true);
    INSERT INTO public.checkout_bundle_grants (id, order_id, user_id, program_id, tier_type, fulfillment_status) VALUES (g, o, u, p, tier, 'fulfilled');
    INSERT INTO public.checkout_bundle_materials_v2 (order_id, grant_id, settlement_id, user_id, program_id, tier_type) VALUES (o, g, ev, u, p, tier);
    ch := encode(extensions.digest(jsonb_build_object('order_id', o, 'settlement_id', ev, 'grant_id', g, 'user_id', u, 'program_id', p, 'tier_type', tier,
      'gross_value', amount, 'net_paid', amount, 'carried_credit', 0, 'parent_id', NULL::uuid, 'parent_hash', NULL::text)::text, 'sha256'), 'hex');
    INSERT INTO public.checkout_package_evidence_v2 (id, user_id, program_id, order_id, settlement_id, grant_id, tier_type, gross_value, net_paid, carried_credit, parent_id, chain_hash)
      VALUES (evid, u, p, o, ev, g, tier, amount, amount, 0, NULL, ch);
    INSERT INTO public.checkout_package_lifecycle_v2 (evidence_id, state, audit_reference) VALUES (evid, 'active', 'test');
    INSERT INTO public.checkout_midtrans_observations_v2 (id, invoice_id, request, outcome) VALUES (obs, v, jsonb_build_object('transaction_status', 'settlement'), 'paid_candidate');
    INSERT INTO public.checkout_late_payment_events_v2 (invoice_id, observation_id, receipt)
      VALUES (v, obs, jsonb_build_object('material_state', 'available', 'class_state', 'awaiting_placement', 'review_reason', NULL));
  END IF;
END $$;

-- ================= base synthetic data
INSERT INTO public.users (id, email, full_name, role) VALUES
  (pg_temp.id(1, 1), 'admin@example.test', 'Admin', 'admin'), (pg_temp.id(1, 2), 'mentor@example.test', 'Mentor', 'mentor');
INSERT INTO public.users (id, email, full_name, role)
  SELECT pg_temp.id(1, k), 'u' || k || '@example.test', 'User ' || k, CASE WHEN k = 11 THEN NULL ELSE 'siswa' END::public.user_role FROM generate_series(11, 40) k;
INSERT INTO public.programs (id, name) SELECT pg_temp.id(2, k), 'Prog ' || k FROM generate_series(1, 4) k;
INSERT INTO public.marketing_programs (id, slug, name, short_name, lms_program_id) VALUES
  (pg_temp.id(3, 1), 'p1', 'P1', 'P1', pg_temp.id(2, 1)), (pg_temp.id(3, 2), 'p2', 'P2', 'P2', pg_temp.id(2, 2)),
  (pg_temp.id(3, 3), 'p-unmapped', 'PU', 'PU', NULL), (pg_temp.id(3, 4), 'p3', 'P3', 'P3', pg_temp.id(2, 3)),
  (pg_temp.id(3, 5), 'p4', 'P4', 'P4', pg_temp.id(2, 4));
SELECT pg_temp.mk_batch(1, 1, 3);   -- X1 earliest open P1
SELECT pg_temp.mk_batch(2, 1, 6);   -- X2 later P1
SELECT pg_temp.mk_batch(3, 1, -1);  -- XC cut-off passed P1
INSERT INTO public.batches (id, program_id, name, start_date, end_date) VALUES (pg_temp.id(4, 9), pg_temp.id(2, 1), 'legacy', current_date, current_date + 9);
SELECT pg_temp.mk_batch(5, 3, 3);   -- P3 fill batch
SELECT pg_temp.mk_batch(6, 4, 3);   -- P4 concurrency batch
