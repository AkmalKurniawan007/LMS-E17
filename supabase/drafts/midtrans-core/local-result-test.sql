-- LOCAL DUMMY ONLY; the receipt is synthetic, NOT proof of money received.
SELECT order_id, id AS invoice_id, merchant_order_id, scope_hash FROM public.payment_invoices WHERE contract_version=3 \gset
\set txn 'fbce923d-a376-4352-9c22-600277f69cbc'
SELECT jsonb_build_object('method','qris','qrUrl','https://api.sandbox.midtrans.com/v2/qris/'||:'txn'||'/qr-code') AS instructions \gset
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SELECT test.ok(public.get_midtrans_core_checkout_v3(:'order_id')->'instructions'='null'::jsonb,'prepared but not charged exposes no payment instruction');
RESET ROLE;
SELECT test.ok(NOT has_function_privilege('authenticated','public.record_midtrans_core_charge_v3(uuid,text,text,uuid,text,jsonb)','EXECUTE'),'buyer cannot record a charge receipt');
SET ROLE service_role;
SELECT test.denied(format('SELECT public.record_midtrans_core_charge_v3(%L,%L,%L,%L,%L,%L)',:'invoice_id',:'scope_hash','wrong-order',:'txn',repeat('a',64),:'instructions'),'wrong charge reference cannot persist instructions');
SELECT test.denied(format('SELECT public.record_midtrans_core_charge_v3(%L,%L,%L,%L,%L,%L)',:'invoice_id',:'scope_hash',:'merchant_order_id',:'txn',repeat('a',64),jsonb_set(:'instructions','{qrUrl}','"https://outside.invalid"')),'unbound QR cannot persist');
SELECT test.ok(public.record_midtrans_core_charge_v3(:'invoice_id',:'scope_hash',:'merchant_order_id',:'txn',repeat('a',64),:'instructions'),'first exact charge receipt persists');
SELECT test.ok(NOT public.record_midtrans_core_charge_v3(:'invoice_id',:'scope_hash',:'merchant_order_id',:'txn',repeat('a',64),:'instructions'),'same receipt is a replay');
SELECT test.denied(format('SELECT public.record_midtrans_core_charge_v3(%L,%L,%L,%L,%L,%L)',:'invoice_id',:'scope_hash',:'merchant_order_id',:'txn',repeat('b',64),:'instructions'),'a replay cannot mutate proof digest');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
SELECT test.denied(format('SELECT public.get_midtrans_core_checkout_v3(%L)',:'order_id'),'wrong buyer cannot obtain QR');
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',false);
SELECT test.ok(public.get_midtrans_core_checkout_v3(:'order_id')->'instructions'=:'instructions'::jsonb,'exact order owner sees one durable instruction');
RESET ROLE;
SELECT test.ok((SELECT count(*)=2 FROM public.checkout_midtrans_core_events_v3 WHERE invoice_id=:'invoice_id'),'append only: prepared and instructions recorded');
SELECT test.denied($q$DELETE FROM public.checkout_midtrans_core_charge_v3$q$,'cannot delete immutable provider instructions');
SELECT test.ok((SELECT NOT payment_recorded AND status='prepared' AND provider_reference IS NULL FROM public.payment_invoices WHERE id=:'invoice_id'),'instructions are not payment');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_settlement_events WHERE invoice_id=:'invoice_id'),'no settlement evidence minted');
SELECT 'CORE_RESULT_LOCAL_OK';
