SELECT test.ok((SELECT count(*)=1 FROM public.payment_invoices WHERE contract_version=3),'only one durable Core invoice');
SELECT test.ok((SELECT channel_code='qris' AND amount=300000 AND merchant_code='DUMMY_SECOND' AND NOT payment_recorded AND provider_reference IS NULL AND status='prepared' FROM public.payment_invoices WHERE contract_version=3),'Core locks method, payable amount and exact merchant but does not mark payment');
SELECT test.ok((SELECT i.status='invoice_prepared' FROM public.checkout_intents i JOIN public.payment_invoices v ON v.order_id=i.expected_order_id WHERE v.contract_version=3),'intent updated with invoice in one transaction');
SELECT test.ok((SELECT contract_version=2 AND channel_code='SNAP' AND merchant_order_id='DUMMY-MERCHANT-001' FROM public.payment_invoices WHERE contract_version=2),'Snap invoice unchanged');
SELECT test.denied($q$UPDATE public.payment_invoices SET channel_code='gopay' WHERE contract_version=3$q$,'Core method immutable');
SELECT expires_at AS expiry, id AS invoice, order_id FROM public.payment_invoices WHERE contract_version=3 \gset
SET ROLE service_role;
SELECT test.ok((public.prepare_midtrans_core_invoice_v3(:'order_id','E17C-DUMMY-1',:'expiry','midtrans-sandbox-core-v3:'||repeat('a',64))->>'invoice_id')::uuid=:'invoice'::uuid,'lost reply recovers exact original invoice');
SELECT test.denied(format($q$SELECT public.prepare_midtrans_core_invoice_v3(%L,'E17C-REPLACEMENT',%L::timestamptz,'midtrans-sandbox-core-v3:'||repeat('a',64))$q$,:'order_id',:'expiry'),'different reference cannot replace Core attempt');
SELECT test.denied(format($q$SELECT public.midtrans_invoice_binding_v2(%L::uuid)$q$,:'invoice'),'Core cannot be accepted as Snap');
RESET ROLE;
SELECT test.ok((SELECT count(*)=1 AND bool_and(e.invoice_id=v.id AND e.event_type='invoice_prepared' AND e.recorded_at IS NOT NULL AND NOT v.payment_recorded) FROM public.checkout_midtrans_core_events_v3 e LEFT JOIN public.payment_invoices v ON v.id=e.invoice_id WHERE v.contract_version=3),'one preparation event even after concurrent preparation and replay; not income');
SELECT test.denied($q$UPDATE public.checkout_midtrans_core_events_v3 SET recorded_at=now()$q$,'preparation history cannot be overwritten');
SELECT test.denied($q$DELETE FROM public.checkout_midtrans_core_events_v3$q$,'preparation history cannot be deleted');
SELECT test.ok(NOT EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p WHERE has_table_privilege(r,'public.checkout_midtrans_core_events_v3',p)),'history not exposed or writable to app roles, including truncate');
SELECT 'CORE_PREPARE_LOCAL_OK';
