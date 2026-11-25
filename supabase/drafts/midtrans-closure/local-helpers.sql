-- LOCAL DUMMY ONLY test helpers for close_midtrans_invoice_v3. Run as local postgres owner, after
-- midtrans-gateway local-checkout-tests.sql (test schema, dummy users/program/accounts/activation exist).
-- Normalized mock observations, never authenticated provider proof.
DO $$ BEGIN IF current_database() !~ '^e17_midtrans_closure_[a-z0-9_]+$' THEN RAISE EXCEPTION 'fresh closure local target required'; END IF; END $$;
-- Fresh buyer + prepared v2 invoice. root=true first pays an expert root so tier 'complete' carries a credit reservation.
CREATE FUNCTION test.cfix(n int,tier text DEFAULT 'expert',root boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE u uuid:=('1c000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid; r jsonb; p jsonb; ro jsonb; ri uuid;
BEGIN
 INSERT INTO public.users(id,email,full_name) VALUES(u,'dummy-closure-'||n||'@invalid.test','DUMMY closure '||n);
 IF root THEN
 ro:=test.cintent(u,n,'expert'); ri:=test.cprepare((ro->>'order_id')::uuid,'CLS-'||n||'-ROOT');
 PERFORM test.csettle(ri,test.cobs(ri,'settlement'));
 END IF;
 r:=test.cintent(u,n,tier);
 RETURN jsonb_build_object('user_id',u,'order_id',r->>'order_id','scope_hash',r->>'scope_hash','invoice_id',test.cprepare((r->>'order_id')::uuid,'CLS-'||n||'-'||tier));
END $$;
CREATE FUNCTION test.cintent(u uuid,n int,tier text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 r:=public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle',tier,NULL,'dummy-closure-'||n||'-'||tier,'40000000-0000-0000-0000-000000000001',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle',tier,NULL)->>'quote_hash');
 EXECUTE 'RESET ROLE';
 RETURN r;
END $$;
CREATE FUNCTION test.cprepare(o uuid,mo text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
 EXECUTE 'SET LOCAL ROLE service_role';
 r:=public.prepare_midtrans_invoice_v2(o,mo,'40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour');
 EXECUTE 'RESET ROLE';
 RETURN (r#>>'{binding,invoice_id}')::uuid;
END $$;
-- Records a normalized observation through the real service RPC; observed_at controllable (past only).
CREATE FUNCTION test.cobs(inv uuid,st text,at timestamptz DEFAULT clock_timestamp(),fraud text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE req jsonb; r jsonb;
BEGIN
 SELECT jsonb_build_object('contract_version',2,'invoice_id',v.id,'order_id',v.order_id,'scope_hash',v.scope_hash,'gateway_account_id',v.gateway_account_id,'config_identity',p.config_identity,'merchant_order_id',v.merchant_order_id,'merchant_code',v.merchant_code,'environment','sandbox','amount',v.amount,'currency','IDR',
 'transaction_id',CASE WHEN st='not_found' THEN NULL ELSE 'DUMMY_CLS_TX_'||replace(v.id::text,'-','') END,'transaction_status',st,'fraud_status',fraud,'payment_type',CASE WHEN st='not_found' THEN NULL ELSE 'bank_transfer' END,'observed_at',to_jsonb(at),'response_digest',repeat('c',64))
 INTO STRICT req FROM public.payment_invoices v JOIN public.checkout_pricing_v2 p ON p.order_id=v.order_id WHERE v.id=inv;
 EXECUTE 'SET LOCAL ROLE service_role';
 r:=public.record_midtrans_status_observation_v2(inv,req);
 EXECUTE 'RESET ROLE';
 RETURN (r->>'observation_id')::uuid;
END $$;
CREATE FUNCTION test.cclose(inv uuid,obs uuid,kind text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN EXECUTE 'SET LOCAL ROLE service_role'; r:=public.close_midtrans_invoice_v3(inv,obs,kind); EXECUTE 'RESET ROLE'; RAISE NOTICE 'close %: %',kind,r; RETURN r; END $$;
CREATE FUNCTION test.csettle(inv uuid,obs uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN EXECUTE 'SET LOCAL ROLE service_role'; r:=public.settle_midtrans_invoice_v2(inv,obs); EXECUTE 'RESET ROLE'; RETURN r; END $$;
-- Simulates wall-clock passage past invoice expiry. Owner-only, test-local: the immutable-invoice guard
-- forbids changing expires_at, so triggers are skipped for this single dummy UPDATE (superuser local only).
CREATE FUNCTION test.cexpire(inv uuid,at timestamptz) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM set_config('session_replication_role','replica',true);
 UPDATE public.payment_invoices SET expires_at=at WHERE id=inv;
 PERFORM set_config('session_replication_role','origin',true);
END $$;
CREATE FUNCTION test.cnot(r jsonb,reason text,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM test.ok(r->>'outcome'='not_eligible' AND r->>'reason'=reason AND r->'closure_id'='null'::jsonb AND NOT (r->>'replayed')::boolean AND NOT (r->>'reservation_released')::boolean AND (r->>'contract_version')::int=3,label||' -> not_eligible '||reason); END $$;
CREATE FUNCTION test.cuntouched(f jsonb,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM test.ok(NOT EXISTS(SELECT 1 FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=(f->>'invoice_id')::uuid) AND (SELECT status='pending' FROM public.checkout_orders WHERE id=(f->>'order_id')::uuid) AND (SELECT status='invoice_prepared' FROM public.checkout_intents WHERE expected_order_id=(f->>'order_id')::uuid),label||' no writes'); END $$;
-- fix1: observation with explicit transaction_id (NULL -> JSON null) and optional JSON-null merchant_code.
CREATE FUNCTION test.cobsx(inv uuid,st text,at timestamptz,tx text,null_merchant boolean DEFAULT false) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE req jsonb; r jsonb;
BEGIN
 SELECT jsonb_build_object('contract_version',2,'invoice_id',v.id,'order_id',v.order_id,'scope_hash',v.scope_hash,'gateway_account_id',v.gateway_account_id,'config_identity',p.config_identity,'merchant_order_id',v.merchant_order_id,'merchant_code',CASE WHEN null_merchant THEN NULL ELSE v.merchant_code END,'environment','sandbox','amount',v.amount,'currency','IDR',
 'transaction_id',tx,'transaction_status',st,'fraud_status',NULL,'payment_type',CASE WHEN tx IS NULL THEN NULL ELSE 'bank_transfer' END,'observed_at',to_jsonb(at),'response_digest',repeat('d',64))
 INTO STRICT req FROM public.payment_invoices v JOIN public.checkout_pricing_v2 p ON p.order_id=v.order_id WHERE v.id=inv;
 EXECUTE 'SET LOCAL ROLE service_role';
 r:=public.record_midtrans_status_observation_v2(inv,req);
 EXECUTE 'RESET ROLE';
 RETURN (r->>'observation_id')::uuid;
END $$;
-- fix1 non-raising predicates (soft collection so every RED case is reported).
CREATE FUNCTION test.isnot(r jsonb,reason text) RETURNS boolean LANGUAGE sql AS $$
 SELECT r->>'outcome'='not_eligible' AND r->>'reason'=reason AND r->'closure_id'='null'::jsonb AND NOT (r->>'replayed')::boolean AND NOT (r->>'reservation_released')::boolean
$$;
CREATE FUNCTION test.isuntouched(f jsonb) RETURNS boolean LANGUAGE sql AS $$
 SELECT NOT EXISTS(SELECT 1 FROM public.checkout_midtrans_closures_v2 WHERE invoice_id=(f->>'invoice_id')::uuid)
 AND NOT EXISTS(SELECT 1 FROM public.checkout_credit_release_v2 l JOIN public.checkout_credit_reservations_v2 r ON r.id=l.reservation_id WHERE r.order_id=(f->>'order_id')::uuid)
 AND (SELECT status='pending' FROM public.checkout_orders WHERE id=(f->>'order_id')::uuid)
 AND (SELECT status='invoice_prepared' FROM public.checkout_intents WHERE expected_order_id=(f->>'order_id')::uuid)
$$;
-- Mature invoice: expiry 40 minutes ago (DB grace passed).
CREATE FUNCTION test.cmature(inv uuid) RETURNS timestamptz LANGUAGE plpgsql AS $$
DECLARE e timestamptz:=clock_timestamp()-interval '40 minutes'; BEGIN PERFORM test.cexpire(inv,e); RETURN e; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO anon,authenticated,service_role;
SELECT 'closure helpers ready';
