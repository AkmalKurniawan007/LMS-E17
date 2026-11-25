-- LOCAL DUMMY ONLY. Behavioral regression for 01_admin_whatsapp_deliveries.sql. Whole run rolls back.
-- now() is constant inside this transaction, so backoff timestamps are asserted exactly.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() !~ '^e17_admin_wa_[a-z0-9_]+$' THEN RAISE EXCEPTION 'fresh admin-wa local target required'; END IF; END $$;

CREATE FUNCTION awt_test.ok(p boolean, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', p_label; END IF; RAISE NOTICE 'PASS: %', p_label; END $$;
CREATE FUNCTION awt_test.expect_error(p_sql text, p_state text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state THEN RAISE NOTICE 'PASS: % (%)', p_label, SQLSTATE; RETURN; END IF;
    RAISE EXCEPTION 'FAIL: % wrong error % %', p_label, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL: % unexpectedly succeeded', p_label;
END $$;
GRANT USAGE ON SCHEMA awt_test TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION awt_test.ok(boolean,text), awt_test.expect_error(text,text,text) TO anon, authenticated, service_role;

CREATE TEMP TABLE claim_out(delivery_id uuid, program_name text, tier_label text, amount bigint, order_ref text, settled_at timestamptz, environment text, attempts int);
CREATE TEMP TABLE done_out(status text);
GRANT ALL ON TABLE claim_out, done_out TO service_role;

-- 1. No backfill: pre-existing events are skipped, never claimable.
SELECT awt_test.ok((SELECT count(*) = 2 FROM public.admin_whatsapp_deliveries d JOIN awt_test.pre p ON p.id = d.outbox_event_id WHERE d.status = 'skipped' AND d.attempts = 0), 'pre-existing payment_settled events marked skipped');
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(20);
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 0 FROM claim_out), 'skipped events not claimed');

-- 2. ACL: function EXECUTE + table privileges.
SELECT awt_test.ok(NOT has_function_privilege(r, 'public.claim_admin_whatsapp_deliveries_v1(int)', 'EXECUTE')
  AND NOT has_function_privilege(r, 'public.complete_admin_whatsapp_delivery_v1(uuid,boolean,text,text)', 'EXECUTE'), 'no EXECUTE for '||r)
FROM unnest(ARRAY['anon','authenticated']) r;
SELECT awt_test.ok(has_function_privilege('service_role', 'public.claim_admin_whatsapp_deliveries_v1(int)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.complete_admin_whatsapp_delivery_v1(uuid,boolean,text,text)', 'EXECUTE'), 'service_role EXECUTE');
SELECT awt_test.ok(NOT has_function_privilege('public', 'public.claim_admin_whatsapp_deliveries_v1(int)', 'EXECUTE'), 'no PUBLIC EXECUTE claim');
SELECT awt_test.ok(NOT has_function_privilege('public', 'public.complete_admin_whatsapp_delivery_v1(uuid,boolean,text,text)', 'EXECUTE'), 'no PUBLIC EXECUTE complete');
SELECT awt_test.ok(NOT has_table_privilege(r, 'public.admin_whatsapp_deliveries', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'), 'no table privilege for '||r)
FROM unnest(ARRAY['anon','service_role']) r;
SELECT awt_test.ok(has_table_privilege('authenticated', 'public.admin_whatsapp_deliveries', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.admin_whatsapp_deliveries', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'), 'authenticated SELECT only');
SELECT awt_test.ok((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid = 'public.admin_whatsapp_deliveries'::regclass), 'RLS enabled + forced');
SELECT awt_test.ok((SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.claim_admin_whatsapp_deliveries_v1(int)'::regprocedure), 'claim definer + empty search_path');
SELECT awt_test.ok((SELECT prosecdef AND proconfig = ARRAY['search_path=""'] FROM pg_proc WHERE oid = 'public.complete_admin_whatsapp_delivery_v1(uuid,boolean,text,text)'::regprocedure), 'complete definer + empty search_path');

SET LOCAL ROLE anon;
SELECT awt_test.expect_error('SELECT public.claim_admin_whatsapp_deliveries_v1(1)', '42501', 'anon cannot claim');
SELECT awt_test.expect_error($q$SELECT public.complete_admin_whatsapp_delivery_v1(gen_random_uuid(), true, NULL, NULL)$q$, '42501', 'anon cannot complete');
SELECT awt_test.expect_error('SELECT 1 FROM public.admin_whatsapp_deliveries', '42501', 'anon cannot read table');
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
SELECT awt_test.expect_error('SELECT public.claim_admin_whatsapp_deliveries_v1(1)', '42501', 'authenticated cannot claim');
SELECT awt_test.expect_error($q$SELECT public.complete_admin_whatsapp_delivery_v1('00000000-0000-4000-8000-000000000000', true, NULL, NULL)$q$, '42501', 'authenticated cannot complete');
SELECT awt_test.ok((SELECT count(*) = 0 FROM public.admin_whatsapp_deliveries), 'non-admin authenticated sees 0 rows');
SELECT awt_test.expect_error($q$UPDATE public.admin_whatsapp_deliveries SET status = 'sent'$q$, '42501', 'authenticated cannot update');
SET LOCAL request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
SELECT awt_test.ok((SELECT count(*) = 2 FROM public.admin_whatsapp_deliveries), 'admin authenticated sees rows');
RESET ROLE;
RESET request.jwt.claims;
SET LOCAL ROLE service_role;
SELECT awt_test.expect_error('SELECT 1 FROM public.admin_whatsapp_deliveries', '42501', 'service_role cannot read table directly');
SELECT awt_test.expect_error($q$INSERT INTO public.admin_whatsapp_deliveries(outbox_event_id,status) VALUES (gen_random_uuid(),'sent')$q$, '42501', 'service_role cannot insert directly');
RESET ROLE;

-- 3. Happy path: claim returns message data only; complete ok -> sent; idempotent; not re-claimed.
CREATE TEMP TABLE ev(n int PRIMARY KEY, id uuid);
GRANT SELECT ON TABLE ev TO service_role;
INSERT INTO ev VALUES (1, awt_test.make_event(101, E'Program\nWith Newline', 'Tier', 899000, '2026-11-20 02:59:00+00'));
INSERT INTO ev VALUES (2, awt_test.make_event(102, 'Not Settled', 'x', 1000, now(), 'payment_failed_other'));
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(5);
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 1 FROM claim_out), 'only new payment_settled claimed (other event types ignored)');
SELECT awt_test.ok((SELECT c.delivery_id = (SELECT id FROM ev WHERE n = 1) AND c.program_name = E'Program\nWith Newline' AND c.tier_label = 'Tier'
  AND c.amount = 899000 AND c.environment = 'sandbox' AND c.attempts = 1 AND c.settled_at = '2026-11-20 02:59:00+00'
  AND c.order_ref = left((SELECT o.order_id::text FROM public.notification_outbox o WHERE o.id = c.delivery_id), 8) AND length(c.order_ref) = 8 FROM claim_out c), 'claim row data exact');
SELECT awt_test.ok((SELECT position('SECRETNAME' IN row_to_json(c)::text) = 0 AND position('buyer@' IN row_to_json(c)::text) = 0 AND position('628000000001' IN row_to_json(c)::text) = 0 FROM claim_out c), 'claim row has no buyer PII');
SELECT awt_test.ok((SELECT d.status = 'processing' AND d.attempts = 1 AND d.claimed_at = now() FROM public.admin_whatsapp_deliveries d WHERE d.outbox_event_id = (SELECT id FROM ev WHERE n = 1)), 'row processing attempts=1');
SELECT awt_test.ok(NOT EXISTS (SELECT 1 FROM public.admin_whatsapp_deliveries WHERE outbox_event_id = (SELECT id FROM ev WHERE n = 2)), 'non-settled event has no delivery row');
TRUNCATE claim_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(5);
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 0 FROM claim_out), 'fresh processing not re-claimed');
SET LOCAL ROLE service_role;
INSERT INTO done_out SELECT public.complete_admin_whatsapp_delivery_v1((SELECT id FROM ev WHERE n = 1), true, 'fonnte-123', NULL);
INSERT INTO done_out SELECT public.complete_admin_whatsapp_delivery_v1((SELECT id FROM ev WHERE n = 1), false, NULL, 'timeout');
INSERT INTO done_out SELECT public.complete_admin_whatsapp_delivery_v1('00000000-0000-4000-8000-0000000000ff', true, NULL, NULL);
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(5);
RESET ROLE;
SELECT awt_test.ok((SELECT array_agg(status ORDER BY ctid) = ARRAY['sent','sent','not_found'] FROM done_out), 'complete ok -> sent; repeat no-op returns sent; unknown -> not_found');
SELECT awt_test.ok((SELECT d.status = 'sent' AND d.sent_at = now() AND d.provider_ref = 'fonnte-123' AND d.last_error IS NULL FROM public.admin_whatsapp_deliveries d WHERE d.outbox_event_id = (SELECT id FROM ev WHERE n = 1)), 'sent row fields');
SELECT awt_test.ok((SELECT count(*) = 0 FROM claim_out), 'sent not re-claimed');

-- 4. Invalid error codes rejected (no state change).
INSERT INTO ev VALUES (3, awt_test.make_event(103));
TRUNCATE claim_out; TRUNCATE done_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(1);
SELECT awt_test.expect_error(format('SELECT public.complete_admin_whatsapp_delivery_v1(%L, false, NULL, %L)', (SELECT id FROM ev WHERE n = 3), c), '22023', 'reject error code '||coalesce(c,'NULL'))
FROM unnest(ARRAY[NULL, '', 'Timeout', 'http_5000', 'http_50', 'token=abc', 'other ', 'provider_rejected;drop', repeat('a', 41)]) c;
SELECT awt_test.expect_error(format('SELECT public.complete_admin_whatsapp_delivery_v1(%L, NULL, NULL, NULL)', (SELECT id FROM ev WHERE n = 3)), '22023', 'reject NULL p_ok');
RESET ROLE;
SELECT awt_test.ok((SELECT d.status = 'processing' AND d.attempts = 1 FROM public.admin_whatsapp_deliveries d WHERE d.outbox_event_id = (SELECT id FROM ev WHERE n = 3)), 'rejected codes left row unchanged');

-- 5. Backoff ladder 1/5/15/60 min and dead_letter at attempt 5 (simulate time by moving next_attempt_at back as owner).
CREATE TEMP TABLE ladder(attempt int, status text, next_at timestamptz, err text);
DO $$
DECLARE v uuid := (SELECT id FROM ev WHERE n = 3); i int; v_status text; v_codes text[] := ARRAY['timeout','http_500','network','provider_rejected','config_missing'];
BEGIN
  FOR i IN 1..5 LOOP
    IF i > 1 THEN
      UPDATE public.admin_whatsapp_deliveries SET next_attempt_at = now() - interval '1 second' WHERE outbox_event_id = v;
      SET LOCAL ROLE service_role;
      PERFORM 1 FROM public.claim_admin_whatsapp_deliveries_v1(1) c WHERE c.delivery_id = v AND c.attempts = i;
      IF NOT FOUND THEN RESET ROLE; RAISE EXCEPTION 'FAIL: retry claim % not returned', i; END IF;
      RESET ROLE;
    END IF;
    SET LOCAL ROLE service_role;
    v_status := public.complete_admin_whatsapp_delivery_v1(v, false, NULL, v_codes[i]);
    RESET ROLE;
    INSERT INTO ladder SELECT d.attempts, d.status, d.next_attempt_at, d.last_error FROM public.admin_whatsapp_deliveries d WHERE d.outbox_event_id = v;
    IF v_status IS DISTINCT FROM (SELECT status FROM ladder WHERE attempt = i) THEN RAISE EXCEPTION 'FAIL: return status mismatch %', i; END IF;
  END LOOP;
END $$;
SELECT awt_test.ok((SELECT array_agg(status ORDER BY attempt) = ARRAY['failed','failed','failed','failed','dead_letter'] FROM ladder), 'failed x4 then dead_letter at attempts=5');
SELECT awt_test.ok((SELECT array_agg(next_at - now() ORDER BY attempt) FILTER (WHERE attempt < 5) = ARRAY[interval '1 minute', interval '5 minutes', interval '15 minutes', interval '60 minutes'] FROM ladder), 'backoff 1/5/15/60 minutes exact');
SELECT awt_test.ok((SELECT next_at IS NULL AND err = 'config_missing' FROM ladder WHERE attempt = 5), 'dead_letter has no next_attempt_at, last_error kept');
UPDATE public.admin_whatsapp_deliveries SET next_attempt_at = now() - interval '1 day', claimed_at = now() - interval '1 day' WHERE outbox_event_id = (SELECT id FROM ev WHERE n = 3);
TRUNCATE claim_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(20);
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 0 FROM claim_out), 'dead_letter never re-claimed');

-- 6. Failed not yet due is not claimed; stale processing (>5 min) reclaimed; 4-minute processing not reclaimed.
INSERT INTO ev VALUES (4, awt_test.make_event(104)), (5, awt_test.make_event(105)), (6, awt_test.make_event(106));
TRUNCATE claim_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(3);
SELECT public.complete_admin_whatsapp_delivery_v1((SELECT id FROM ev WHERE n = 4), false, NULL, 'http_429');
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 3 FROM claim_out), 'three new claimed');
UPDATE public.admin_whatsapp_deliveries SET claimed_at = now() - interval '6 minutes' WHERE outbox_event_id = (SELECT id FROM ev WHERE n = 5);
UPDATE public.admin_whatsapp_deliveries SET claimed_at = now() - interval '4 minutes' WHERE outbox_event_id = (SELECT id FROM ev WHERE n = 6);
TRUNCATE claim_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(20);
RESET ROLE;
SELECT awt_test.ok((SELECT array_agg(delivery_id) = ARRAY[(SELECT id FROM ev WHERE n = 5)] FROM claim_out), 'only stale processing reclaimed (failed-not-due and fresh processing skipped)');
SELECT awt_test.ok((SELECT attempts = 2 FROM claim_out), 'stale reclaim increments attempts');
SELECT awt_test.ok((SELECT d.claimed_at = now() AND d.status = 'processing' FROM public.admin_whatsapp_deliveries d WHERE d.outbox_event_id = (SELECT id FROM ev WHERE n = 5)), 'stale reclaim refreshes claimed_at');

-- 7. p_limit clamp 1..20 (NULL/0/negative -> 1; 100 -> 20).
INSERT INTO ev SELECT 100 + g, awt_test.make_event(200 + g) FROM generate_series(1, 25) g;
TRUNCATE claim_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(0);
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 1 FROM claim_out), 'p_limit 0 clamped to 1');
TRUNCATE claim_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(NULL);
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 1 FROM claim_out), 'p_limit NULL clamped to 1');
TRUNCATE claim_out;
SET LOCAL ROLE service_role;
INSERT INTO claim_out SELECT * FROM public.claim_admin_whatsapp_deliveries_v1(100);
RESET ROLE;
SELECT awt_test.ok((SELECT count(*) = 20 FROM claim_out), 'p_limit 100 clamped to 20');

-- 8. Existing objects untouched: outbox rows unchanged by claim/complete.
SELECT awt_test.ok((SELECT bool_and(o.status = 'pending' AND o.attempts = 0 AND o.processed_at IS NULL) FROM public.notification_outbox o), 'notification_outbox rows unmodified');

SELECT 'ADMIN_WA_LOCAL_TEST_OK';
ROLLBACK;
