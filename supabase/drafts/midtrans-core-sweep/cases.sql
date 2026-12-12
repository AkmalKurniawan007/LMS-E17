\set account '10000000-0000-4000-8000-000000000001'
\set foreign_account '10000000-0000-4000-8000-000000000002'
\set cfg 'midtrans-sandbox-core-v3:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
\set foreign_cfg 'midtrans-sandbox-core-v3:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
INSERT INTO public.checkout_gateway_accounts VALUES
  (:'account', 'midtrans', 'sandbox', 'merchant', false),
  (:'foreign_account', 'midtrans', 'sandbox', 'merchant', true);
INSERT INTO public.checkout_midtrans_core_approval_v3 VALUES
  ('00000000-0000-4000-8000-000000000001', :'account', 'qris', :'cfg', false, 'fixture', now()-interval '2 years', now()-interval '1 year'),
  ('00000000-0000-4000-8000-000000000002', :'foreign_account', 'qris', :'cfg', true, 'fixture', now(), now()+interval '1 day'),
  ('00000000-0000-4000-8000-000000000003', :'account', 'qris', :'foreign_cfg', true, 'fixture', now(), now()+interval '1 day');
CREATE TEMP TABLE seed AS SELECT n,
  ('20000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid AS oid,
  ('30000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid AS iid,
  ('40000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid AS intent,
  (CASE WHEN n = 6 THEN :'foreign_account' ELSE :'account' END)::uuid AS account,
  ('00000000-0000-4000-8000-00000000000' || CASE WHEN n = 6 THEN 2 WHEN n = 8 THEN 3 ELSE 1 END)::uuid AS approval,
  CASE WHEN n = 7 THEN 'SNAP' ELSE 'qris' END AS channel,
  CASE WHEN n = 14 THEN 'other_merchant' ELSE 'merchant' END AS merchant
FROM generate_series(1, 39) n WHERE n <= 14 OR n >= 20;
INSERT INTO public.checkout_intents
  SELECT intent, oid, 'invoice_prepared', 'midtrans', 'sandbox', channel, account, merchant, 'scope', 'IDR' FROM seed;
INSERT INTO public.checkout_orders
  SELECT oid, '50000000-0000-4000-8000-000000000001', 'midtrans', CASE n WHEN 10 THEN 'cancelled' ELSE 'pending' END, 'scope', intent FROM seed;
INSERT INTO public.payment_invoices
  SELECT iid, oid, '50000000-0000-4000-8000-000000000001', account, 'scope',
    (CASE n WHEN 7 THEN 'mt2_' WHEN 12 THEN 'wrong_' ELSE 'mt3_' END) || oid, merchant, 'sandbox', channel, 'midtrans', 'IDR',
    CASE n WHEN 2 THEN 'unknown' WHEN 4 THEN 'expired' WHEN 5 THEN 'needs_review' ELSE 'pending' END,
    now() + (CASE WHEN n BETWEEN 3 AND 14 THEN -1 WHEN n = 1 THEN -2 WHEN n = 2 THEN -3 ELSE n END)*interval '1 hour',
    CASE n WHEN 1 THEN now()+interval '1 hour' WHEN 13 THEN 'infinity' ELSE now()-interval '1 hour' END,
    n = 3, CASE n WHEN 7 THEN 2 ELSE 3 END FROM seed;
INSERT INTO public.checkout_midtrans_core_intent_v3 SELECT intent, approval, '{}' FROM seed;
INSERT INTO public.checkout_midtrans_core_events_v3 SELECT iid, 'invoice_prepared', now() FROM seed WHERE n <> 9;
-- One pending Core invoice (11) has no charge. Other invalid rows have a charge.
INSERT INTO public.checkout_midtrans_core_charge_v3 SELECT iid, account, gen_random_uuid(), repeat('a',64), NULL, now() FROM seed WHERE n <> 11;

SET ROLE service_role;
DO $test$
DECLARE got integer[]; invoice_mismatch boolean;
BEGIN
  SELECT array_agg(right(s.order_id::text, 12)::integer ORDER BY s.ordinality),
    bool_or(right(s.order_id::text,12) <> right(s.invoice_id::text,12)) INTO got, invoice_mismatch
  FROM public.list_midtrans_core_reconcile_candidates_v3('10000000-0000-4000-8000-000000000001',
    'midtrans-sandbox-core-v3:' || repeat('a',64), 'merchant') WITH ORDINALITY s;
  IF got IS DISTINCT FROM ARRAY[2,1] || ARRAY(SELECT generate_series(20,37)) OR invoice_mismatch IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Unexpected candidate order, scope or bound: %',got;
  END IF;
  IF (SELECT count(*) FROM public.list_midtrans_core_reconcile_candidates_v3('10000000-0000-4000-8000-000000000002',
      'midtrans-sandbox-core-v3:' || repeat('a',64), 'merchant')) <> 1 OR
     (SELECT count(*) FROM public.list_midtrans_core_reconcile_candidates_v3('10000000-0000-4000-8000-000000000001',
      'midtrans-sandbox-core-v3:' || repeat('b',64), 'merchant')) <> 1 OR
     EXISTS (SELECT FROM public.list_midtrans_core_reconcile_candidates_v3('10000000-0000-4000-8000-000000000001',
      'midtrans-sandbox-core-v3:' || repeat('a',64), 'other_merchant')) THEN
    RAISE EXCEPTION 'Unexpected candidates for alternate gateway, config or merchant';
  END IF;
  BEGIN
    PERFORM FROM public.list_midtrans_core_reconcile_candidates_v3(NULL, 'bad', 'merchant');
    RAISE EXCEPTION 'Accepted invalid context';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END
$test$;
RESET ROLE;

SELECT format('SET ROLE %I; DO $deny$ BEGIN PERFORM FROM public.list_midtrans_core_reconcile_candidates_v3(NULL,NULL,NULL); RAISE EXCEPTION ''Unexpected EXECUTE access''; EXCEPTION WHEN insufficient_privilege THEN NULL; END $deny$; RESET ROLE;', name)
FROM unnest(ARRAY['anon','authenticated','unprivileged','postgres']) name \gexec
\echo 'candidate selection, ordering, bounding, scope and ACL passed'
