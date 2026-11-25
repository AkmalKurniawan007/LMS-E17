-- LOCAL DUMMY ONLY behavioral tests for list_midtrans_reconcile_candidates_v3 (closure Task 2D.1). Runner wraps in
-- BEGIN/ROLLBACK. RED before 02_list_midtrans_reconcile_candidates_v3.sql: function does not exist.
-- Requires midtrans-gateway local fixtures/tests, closure local-helpers.sql and 01_close_midtrans_invoice_v3.sql.
DO $$ BEGIN IF current_database() !~ '^e17_midtrans_closure_[a-z0-9_]+$' THEN RAISE EXCEPTION 'fresh closure local target required'; END IF; END $$;

-- Shape + ACL first (fails RED on missing function).
SELECT test.ok((SELECT proretset AND prorettype='uuid'::regtype AND provolatile='s' AND prosecdef AND proconfig=ARRAY['search_path=""'] AND proargnames=ARRAY['p_gateway_account_id','p_config_identity','p_merchant_code','p_slot','invoice_id'] AND proargmodes=ARRAY['i','i','i','i','t']::"char"[] AND proallargtypes=ARRAY['uuid','text','text','bigint','uuid']::regtype[]::oid[] FROM pg_proc WHERE oid='public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint)'::regprocedure),'exact signature, ID-only TABLE(invoice_id uuid), STABLE SECURITY DEFINER, empty search_path');
SELECT test.ok((SELECT array_agg(a::text ORDER BY a::text) FROM pg_proc p, unnest(p.proacl) a WHERE p.oid='public.list_midtrans_reconcile_candidates_v3(uuid,text,text,bigint)'::regprocedure)=ARRAY['postgres=X/postgres','service_role=X/postgres'],'exact EXECUTE ACL owner+service_role only (no PUBLIC/anon/authenticated)');
SELECT test.ok(NOT has_table_privilege('service_role','public.checkout_midtrans_closures_v2','SELECT') AND NOT has_table_privilege('service_role','public.checkout_late_payment_events_v2','SELECT') AND NOT has_table_privilege('service_role','public.checkout_pricing_v2','SELECT'),'private ledgers remain ungranted to service_role');

-- Dummy sandbox-format config identities (format of midtrans-checkout-config.server.ts; NOT real fingerprints).
SELECT 'midtrans-sandbox-v2:'||repeat('1',64) AS i1, 'midtrans-sandbox-v2:'||repeat('2',64) AS i2, 'midtrans-sandbox-v2:'||repeat('3',64) AS i3 \gset
INSERT INTO public.checkout_midtrans_activation_v2(gateway_account_id,merchant_code,environment,checkout_mode,config_identity,enabled,operator_evidence,engine_evidence,browser_evidence,provider_evidence,approval_expires_at) VALUES
 ('40000000-0000-0000-0000-000000000001','DUMMY_SANDBOX','sandbox','SNAP',:'i1',true,'DUMMY_NOT_APPROVAL','DUMMY_NOT_ENGINE_ACCEPTANCE','DUMMY_NOT_BROWSER_ACCEPTANCE','DUMMY_NOT_PROVIDER_ACCEPTANCE',clock_timestamp()+interval '1 hour'),
 ('40000000-0000-0000-0000-000000000002','DUMMY_SECOND','sandbox','SNAP',:'i2',true,'DUMMY_NOT_APPROVAL','DUMMY_NOT_ENGINE_ACCEPTANCE','DUMMY_NOT_BROWSER_ACCEPTANCE','DUMMY_NOT_PROVIDER_ACCEPTANCE',clock_timestamp()+interval '1 hour');

CREATE TABLE test.cand(n int PRIMARY KEY, invoice_id uuid NOT NULL UNIQUE, order_id uuid NOT NULL, eligible boolean NOT NULL, label text NOT NULL);
CREATE FUNCTION test.cadd(n int,exp_at timestamptz,eligible boolean,label text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE f jsonb:=test.cfix(n); BEGIN
 PERFORM test.cexpire((f->>'invoice_id')::uuid,exp_at);
 INSERT INTO test.cand VALUES(n,(f->>'invoice_id')::uuid,(f->>'order_id')::uuid,eligible,label);
 RETURN f;
END $$;
-- Owner-only test-local forced state (triggers skipped) to isolate each filter on otherwise-valid rows.
CREATE FUNCTION test.cforce(stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('session_replication_role','replica',true); EXECUTE stmt; PERFORM set_config('session_replication_role','origin',true); END $$;
CREATE FUNCTION test.clist(a uuid,c text,m text,s bigint) RETURNS uuid[] LANGUAGE plpgsql AS $$
DECLARE r uuid[]; BEGIN
 EXECUTE 'SET LOCAL ROLE service_role';
 SELECT array_agg(x.invoice_id ORDER BY x.ord) INTO r FROM public.list_midtrans_reconcile_candidates_v3(a,c,m,s) WITH ORDINALITY x(invoice_id,ord);
 EXECUTE 'RESET ROLE';
 RETURN COALESCE(r,'{}');
END $$;
-- Independent expectation: eligible fixtures ranked (expires_at,id), cyclic from slot % count, at most 20.
CREATE FUNCTION test.cexp(s bigint) RETURNS uuid[] LANGUAGE plpgsql AS $$
DECLARE e uuid[]; r uuid[]:='{}'; n int; BEGIN
 SELECT array_agg(c.invoice_id ORDER BY v.expires_at,v.id) INTO e FROM test.cand c JOIN public.payment_invoices v ON v.id=c.invoice_id WHERE c.eligible;
 n:=COALESCE(cardinality(e),0);
 FOR k IN 0..LEAST(20,n)-1 LOOP r:=r||e[(((s%n)+k)%n+1)::int]; END LOOP;
 RETURN r;
END $$;
CREATE FUNCTION test.csnap() RETURNS text LANGUAGE sql AS $$
 SELECT md5(concat_ws('|',
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.payment_invoices t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_orders t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_intents t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_gateway_accounts t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_midtrans_closures_v2 t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_late_payment_events_v2 t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_midtrans_observations_v2 t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_credit_release_v2 t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.checkout_settlement_events t),
 (SELECT string_agg(t::text,',' ORDER BY t::text) FROM public.notification_outbox t)))
$$;
-- Prepared invoice bound to account 2 / DUMMY_SECOND / i2.
CREATE FUNCTION test.cfix2(n int) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE u uuid:=('1c000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid; r jsonb; p jsonb; BEGIN
 INSERT INTO public.users(id,email,full_name) VALUES(u,'dummy-closure-'||n||'@invalid.test','DUMMY closure '||n);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 r:=public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL,'dummy-closure-'||n||'-acct2','40000000-0000-0000-0000-000000000002',public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle','expert',NULL)->>'quote_hash');
 EXECUTE 'SET LOCAL ROLE service_role';
 p:=public.prepare_midtrans_invoice_v2((r->>'order_id')::uuid,'CLS-'||n||'-ACCT2','40000000-0000-0000-0000-000000000002',clock_timestamp()+interval '1 hour');
 EXECUTE 'RESET ROLE';
 RETURN jsonb_build_object('order_id',r->>'order_id','invoice_id',p#>>'{binding,invoice_id}','config_identity',r->>'config_identity');
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test TO anon,authenticated,service_role;

SELECT clock_timestamp() AS base \gset
-- 24 eligible: n=101..123 with distinct expiries (110/111 tie -> id tiebreak), plus grace-just-passed n=131.
SELECT test.cadd(n,:'base'::timestamptz-interval '20 minutes'-make_interval(mins=>CASE WHEN n=111 THEN 10 ELSE n-100 END),true,'eligible '||n) FROM generate_series(101,123) n;
SELECT test.cforce(format('UPDATE public.payment_invoices SET status=%L WHERE id=%L',x.s,c.invoice_id)) FROM test.cand c JOIN (VALUES(105,'pending'),(106,'unknown')) x(n,s) ON x.n=c.n;
SELECT test.cadd(131,:'base'::timestamptz-interval '16 minutes',true,'grace passed (16m)');
-- Ineligible within the exact account/config/merchant context. Several are OLDER than all eligible rows.
SELECT test.cadd(130,:'base'::timestamptz-interval '14 minutes',false,'within grace (14m)');
SELECT test.cadd(132,:'base'::timestamptz-interval '30 days',false,'null expiry');
SELECT test.cforce(format('UPDATE public.payment_invoices SET expires_at=NULL WHERE id=%L',invoice_id)) FROM test.cand WHERE n=132;
SELECT test.cadd(133,'-infinity',false,'non-finite expiry');
SELECT test.cadd(134,:'base'::timestamptz-interval '10 days',false,'closed via close_midtrans_invoice_v3');
SELECT test.ok(test.cclose(invoice_id,test.cobs(invoice_id,'expire',clock_timestamp()-interval '1 minute'),'provider_expired')->>'outcome'='closed','fixture 134 closed') FROM test.cand WHERE n=134;
SELECT test.cadd(135,:'base'::timestamptz-interval '9 days',false,'paid normally');
SELECT test.ok(test.csettle(invoice_id,test.cobs(invoice_id,'settlement'))->>'payment_recorded'='true','fixture 135 paid') FROM test.cand WHERE n=135;
SELECT test.cadd(136,:'base'::timestamptz-interval '8 days',false,'closed then late payment');
SELECT test.cclose(invoice_id,test.cobs(invoice_id,'expire',clock_timestamp()-interval '2 minutes'),'provider_expired') FROM test.cand WHERE n=136;
SELECT test.csettle(invoice_id,test.cobs(invoice_id,'settlement',clock_timestamp()-interval '1 minute')) FROM test.cand WHERE n=136;
SELECT test.ok(EXISTS(SELECT 1 FROM public.checkout_late_payment_events_v2 l JOIN test.cand c ON c.invoice_id=l.invoice_id WHERE c.n=136),'fixture 136 late receipt recorded');
SELECT test.cadd(137,:'base'::timestamptz-interval '7 days',false,'closure row only (order still pending)');
INSERT INTO public.checkout_midtrans_closures_v2(invoice_id,observation_id,request) SELECT invoice_id,test.cobs(invoice_id,'cancel',clock_timestamp()),'{"dummy":"legacy"}' FROM test.cand WHERE n=137;
SELECT test.cadd(138,:'base'::timestamptz-interval '6 days',false,'late receipt only (order still pending)');
INSERT INTO public.checkout_late_payment_events_v2(invoice_id,observation_id,receipt) SELECT invoice_id,test.cobs(invoice_id,'pending',clock_timestamp()),'{"dummy":true}' FROM test.cand WHERE n=138;
SELECT test.cadd(139,:'base'::timestamptz-interval '5 days',false,'invoice failed');
SELECT test.cadd(140,:'base'::timestamptz-interval '5 days',false,'invoice expired');
SELECT test.cadd(141,:'base'::timestamptz-interval '5 days',false,'order cancelled');
SELECT test.cadd(142,:'base'::timestamptz-interval '5 days',false,'intent created');
SELECT test.cadd(143,:'base'::timestamptz-interval '5 days',false,'intent completed');
SELECT test.cadd(144,:'base'::timestamptz-interval '5 days',false,'invoice rebound to account 2 (cross-binding)');
SELECT test.cadd(145,:'base'::timestamptz-interval '5 days',false,'invoice merchant rebound only');
SELECT test.cforce(format(x.q,c.invoice_id,c.order_id)) FROM test.cand c JOIN (VALUES
 (139,'UPDATE public.payment_invoices SET status=''failed'' WHERE id=%L AND %L IS NOT NULL'),
 (140,'UPDATE public.payment_invoices SET status=''expired'' WHERE id=%L AND %L IS NOT NULL'),
 (141,'UPDATE public.checkout_orders SET status=''cancelled'' WHERE %2$L IS NOT NULL AND id=%2$L AND %1$L IS NOT NULL'),
 (142,'UPDATE public.checkout_intents SET status=''created'' WHERE %1$L IS NOT NULL AND expected_order_id=%2$L'),
 (143,'UPDATE public.checkout_intents SET status=''completed'' WHERE %1$L IS NOT NULL AND expected_order_id=%2$L'),
 (144,'UPDATE public.payment_invoices SET gateway_account_id=''40000000-0000-0000-0000-000000000002'',merchant_code=''DUMMY_SECOND'' WHERE id=%L AND %L IS NOT NULL'),
 (145,'UPDATE public.payment_invoices SET merchant_code=''DUMMY_SECOND'' WHERE id=%L AND %L IS NOT NULL')) x(n,q) ON x.n=c.n;
-- Legacy v1 (non-Midtrans) invoice on account 1 / DUMMY_SANDBOX, long expired.
INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,payment_method,status) VALUES('5d000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','DUMMY legacy','expert','DUMMY',300000,'duitku','pending');
INSERT INTO public.payment_invoices(id,order_id,user_id,program_id,merchant_order_id,merchant_code,environment,amount,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,status,expires_at) VALUES('5d000000-0000-0000-0000-0000000000a1','5d000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','DUMMY-LEGACY-CAND','DUMMY_SANDBOX','sandbox',300000,'SNAP',repeat('a',64),'bundle','expert','40000000-0000-0000-0000-000000000001','pending',:'base'::timestamptz-interval '30 days');
-- Pre-existing fixture order (local-checkout-tests) priced under the OLD immutable identity: mature it; stays excluded.
SELECT test.cforce(format('UPDATE public.payment_invoices SET expires_at=%L WHERE merchant_order_id=''DUMMY-MERCHANT-001''',:'base'::timestamptz-interval '30 days'));
-- Account 2 eligible invoice (own context only).
SELECT test.cfix2(150) AS a2 \gset
SELECT test.cexpire((:'a2'::jsonb->>'invoice_id')::uuid,:'base'::timestamptz-interval '1 hour');
SELECT test.ok(:'a2'::jsonb->>'config_identity'=:'i2','account 2 fixture priced under i2');
SELECT test.ok((SELECT count(*)=24 FROM test.cand WHERE eligible) AND (SELECT count(*)=15 FROM test.cand WHERE NOT eligible),'fixture counts 24 eligible / 15 ineligible');
SELECT test.ok((SELECT count(DISTINCT p.config_identity)=1 AND min(p.config_identity)=:'i1' FROM test.cand c JOIN public.checkout_pricing_v2 p ON p.order_id=c.order_id),'all account-1 fixtures priced under i1');

SELECT test.csnap() AS snap0 \gset
-- Rotation over a stable eligible set (24 > 20).
SELECT test.ok(cardinality(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',0))=20,'bounded to 20');
SELECT test.ok(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',s)=test.cexp(s),'slot '||s||' cyclic rank order') FROM unnest(ARRAY[0,1,5,19,20,23,24,25,47,48,1000003,9223372036854775807]::bigint[]) s;
SELECT test.ok(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',7)=test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',7),'same slot deterministic');
SELECT test.ok(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',0)=test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',24),'slot wraps modulo eligible count');
SELECT test.ok((SELECT count(DISTINCT x)=24 FROM unnest(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',0)||test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',20)) x),'advancing slots reach IDs outside the initial batch (all 24 covered)');
-- Ranks: 123..112 (0..11), tie 110/111 by id (12,13), 109..101 (14..22), 131 (23).
SELECT test.ok((SELECT array_agg(c.n ORDER BY x.o) FROM unnest(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',20)) WITH ORDINALITY x(id,o) JOIN test.cand c ON c.invoice_id=x.id WHERE x.o IN (1,2,3,4,5,20))=ARRAY[103,102,101,131,123,108]::int[],'slot 20 starts at rank 20 and wraps to oldest');
SELECT test.ok((SELECT array_agg(c.n ORDER BY c.invoice_id) FROM test.cand c WHERE c.n IN (110,111))=(SELECT array_agg(c.n ORDER BY x.o) FROM unnest(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',12)) WITH ORDINALITY x(id,o) JOIN test.cand c ON c.invoice_id=x.id WHERE x.o IN (1,2)),'equal expiry tie broken by id');
SELECT test.ok(test.csnap()=:'snap0','no row changes after listing (active phase)');
SELECT test.ok((test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',s))[1]<>(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',s+1))[1],'first position advances at slot '||s) FROM generate_series(0,30) s;
SELECT test.ok(NOT EXISTS(SELECT 1 FROM generate_series(0,30) s CROSS JOIN LATERAL unnest(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',s)) x(id) JOIN test.cand c ON c.invoice_id=x.id WHERE NOT c.eligible),'no ineligible ID at any slot (grace/expiry/closed/paid/late/status/cross-binding)');
SELECT test.ok(NOT EXISTS(SELECT 1 FROM generate_series(0,30) s CROSS JOIN LATERAL unnest(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',s)) x(id) WHERE x.id IN ('5d000000-0000-0000-0000-0000000000a1',(:'a2'::jsonb->>'invoice_id')::uuid,(SELECT id FROM public.payment_invoices WHERE merchant_order_id='DUMMY-MERCHANT-001'))),'legacy v1, account-2 and old-identity invoices never listed');
-- Exact context isolation; stable empty sets.
SELECT test.ok(test.clist('40000000-0000-0000-0000-000000000002',:'i2','DUMMY_SECOND',s)=ARRAY[(:'a2'::jsonb->>'invoice_id')::uuid],'account 2 own context slot '||s) FROM unnest(ARRAY[0,1,9223372036854775807]::bigint[]) s;
SELECT test.ok(test.clist(a::uuid,c,m,s)='{}','mismatched context '||l||' slot '||s||' empty') FROM (VALUES
 ('40000000-0000-0000-0000-000000000001',:'i2','DUMMY_SANDBOX','acct1+i2'),
 ('40000000-0000-0000-0000-000000000001',:'i3','DUMMY_SANDBOX','acct1+unknown identity'),
 ('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SECOND','acct1+foreign merchant'),
 ('40000000-0000-0000-0000-000000000002',:'i1','DUMMY_SANDBOX','acct2+i1+merchant1'),
 ('40000000-0000-0000-0000-000000000002',:'i1','DUMMY_SECOND','acct2+i1'),
 ('40000000-0000-0000-0000-000000000002',:'i2','DUMMY_SANDBOX','acct2+merchant1'),
 ('4fffffff-0000-0000-0000-000000000009',:'i1','DUMMY_SANDBOX','unknown account')) x(a,c,m,l), unnest(ARRAY[0,3,9223372036854775807]::bigint[]) s;
SELECT test.ok(test.csnap()=:'snap0','no row changes after all active-phase listings');
-- Gateway account deactivated + newer disabled activation: existing invoices remain reconcilable.
UPDATE public.checkout_gateway_accounts SET is_active=false WHERE id='40000000-0000-0000-0000-000000000001';
INSERT INTO public.checkout_midtrans_activation_v2(gateway_account_id,merchant_code,environment,checkout_mode,config_identity,enabled,operator_evidence,engine_evidence,browser_evidence,provider_evidence,approval_expires_at) VALUES('40000000-0000-0000-0000-000000000001','DUMMY_SANDBOX','sandbox','SNAP',:'i3',false,'DUMMY_NOT_APPROVAL','DUMMY_NOT_ENGINE_ACCEPTANCE','DUMMY_NOT_BROWSER_ACCEPTANCE','DUMMY_NOT_PROVIDER_ACCEPTANCE',clock_timestamp()+interval '1 hour');
SELECT test.csnap() AS snap1 \gset
SELECT test.ok(test.clist('40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX',s)=test.cexp(s),'inactive account still listed slot '||s) FROM unnest(ARRAY[0,13]::bigint[]) s;
SELECT test.ok(test.clist('40000000-0000-0000-0000-000000000001',:'i3','DUMMY_SANDBOX',0)='{}','current activation identity does not rebind old pricing');
SELECT test.ok(test.csnap()=:'snap1','no row changes after listing (inactive phase)');
-- Invalid arguments raise (service_role).
SET ROLE service_role;
SELECT test.denied(format('SELECT * FROM public.list_midtrans_reconcile_candidates_v3(%s,%s,%s,%s)',a,c,m,s),'invalid args '||l) FROM (VALUES
 ('NULL',quote_literal(:'i1'),'''DUMMY_SANDBOX''','0','null account'),
 ('''40000000-0000-0000-0000-000000000001''','NULL','''DUMMY_SANDBOX''','0','null identity'),
 ('''40000000-0000-0000-0000-000000000001''','''DUMMY_ONLY_NOT_ACCEPTANCE''','''DUMMY_SANDBOX''','0','identity format'),
 ('''40000000-0000-0000-0000-000000000001''',quote_literal(upper(:'i1')),'''DUMMY_SANDBOX''','0','identity uppercase'),
 ('''40000000-0000-0000-0000-000000000001''',quote_literal(:'i1'||'0'),'''DUMMY_SANDBOX''','0','identity length'),
 ('''40000000-0000-0000-0000-000000000001''',quote_literal(:'i1'),'NULL','0','null merchant'),
 ('''40000000-0000-0000-0000-000000000001''',quote_literal(:'i1'),'''DUMMY SANDBOX''','0','merchant charset'),
 ('''40000000-0000-0000-0000-000000000001''',quote_literal(:'i1'),'''''','0','empty merchant'),
 ('''40000000-0000-0000-0000-000000000001''',quote_literal(:'i1'),'''DUMMY_SANDBOX''','-1','negative slot'),
 ('''40000000-0000-0000-0000-000000000001''',quote_literal(:'i1'),'''DUMMY_SANDBOX''','NULL','null slot')) x(a,c,m,s,l);
RESET ROLE;
-- Denied roles.
SET ROLE anon;
SELECT test.denied(format('SELECT * FROM public.list_midtrans_reconcile_candidates_v3(%L,%L,%L,0)','40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX'),'anon denied');
RESET ROLE;
SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true); SELECT set_config('request.jwt.claim.role','service_role',true);
SELECT test.denied(format('SELECT * FROM public.list_midtrans_reconcile_candidates_v3(%L,%L,%L,0)','40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX'),'authenticated admin with service_role claim denied');
RESET ROLE;
SELECT test.denied(format('SELECT * FROM public.list_midtrans_reconcile_candidates_v3(%L,%L,%L,0)','40000000-0000-0000-0000-000000000001',:'i1','DUMMY_SANDBOX'),'owner without effective service_role denied');
SET ROLE service_role;
SELECT test.denied('SELECT count(*) FROM public.checkout_midtrans_closures_v2','service_role still cannot read closure ledger');
SELECT test.denied('SELECT count(*) FROM public.checkout_late_payment_events_v2','service_role still cannot read late receipts');
RESET ROLE;
SELECT test.ok(test.csnap()=:'snap1','no row changes after denied/invalid calls');
SELECT 'CANDIDATES_LOCAL_TEST_OK';
