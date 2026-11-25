// Future isolated two-connection SQL, executed only by explicit operator harness.
const U='e1710000-0000-4000-8000-000000000001';
const P='e1710000-0000-4000-8000-000000000010';
const M='e1710000-0000-4000-8000-000000000011';
const A='e1710000-0000-4000-8000-000000000012';
const guard=`DO $$ BEGIN IF current_database() IS DISTINCT FROM 'checkout_task2_synthetic' THEN RAISE EXCEPTION 'Disposable synthetic database required'; END IF; END $$;`;
const seed=`${guard}
BEGIN;
CREATE SCHEMA checkout_task2_concurrency;
CREATE TABLE checkout_task2_concurrency.context(k text PRIMARY KEY,v jsonb NOT NULL);
GRANT USAGE ON SCHEMA checkout_task2_concurrency TO authenticated,service_role;
GRANT SELECT,INSERT ON checkout_task2_concurrency.context TO authenticated,service_role;
INSERT INTO public.users(id,email,full_name,role) VALUES('${U}','concurrency@example.invalid','Synthetic concurrent buyer',NULL);
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES('${P}','task2-concurrency','Concurrency','Concurrency');
INSERT INTO public.course_modules(id,program_id,title,price_idr,is_published) VALUES('${M}','${P}','Concurrent module',1000,true);
INSERT INTO public.checkout_gateway_accounts(id,provider,merchant_code,environment,is_active,allowed_channels)
VALUES('${A}','duitku','CONCURRENT','sandbox',true,ARRAY['VC']);
INSERT INTO checkout_task2_concurrency.context VALUES('expiry',to_jsonb(clock_timestamp()+interval '1 hour'));
COMMIT;`;
const buyer=`SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','${U}',true);
SELECT set_config('request.jwt.claims','{"sub":"${U}","role":"authenticated"}',true);`;
const create=key=>`public.create_checkout_intent_v1('${P}','modular','junior',ARRAY['${M}'::uuid],'duitku','VC','${key}','${A}')`;
const prepare=`public.prepare_duitku_invoice_v1((SELECT (v->>'order_id')::uuid FROM checkout_task2_concurrency.context WHERE k='order'),
'CONCURRENT-MERCHANT-ORDER','VC','${A}',(SELECT (v #>> '{}')::timestamptz FROM checkout_task2_concurrency.context WHERE k='expiry'))`;
const settle=`public.settle_duitku_invoice_v1((a->>'id')::uuid,(a->>'order_id')::uuid,a->>'merchant_order_id',
'CONCURRENT-REFERENCE',(a->>'amount')::bigint,'IDR','CONCURRENT','sandbox',a->>'scope_hash','00')`;
const expectBlocked=(role,call)=>`${guard} BEGIN; SET LOCAL lock_timeout='300ms'; ${role}
DO $$ DECLARE a jsonb; BEGIN
 SELECT v INTO a FROM checkout_task2_concurrency.context WHERE k='attempt';
 BEGIN PERFORM ${call}; RAISE SQLSTATE 'Z0001' USING MESSAGE='Expected buyer lock was not acquired';
 EXCEPTION WHEN lock_not_available THEN NULL; END;
END $$; ROLLBACK;`;
const stages=[
 {first:`${guard} BEGIN; ${buyer} INSERT INTO checkout_task2_concurrency.context VALUES('order',${create('concurrent-request-key-001')});`,
  blocked:expectBlocked(buyer,create('concurrent-request-key-002')),
  retry:`${guard} BEGIN; ${buyer}
DO $$ DECLARE r jsonb; BEGIN r:=${create('concurrent-request-key-002')};
 ASSERT r->>'order_id'=(SELECT v->>'order_id' FROM checkout_task2_concurrency.context WHERE k='order'); END $$; COMMIT;`},
 {first:`${guard} BEGIN; SET LOCAL ROLE service_role; INSERT INTO checkout_task2_concurrency.context VALUES('attempt',${prepare});`,
  blocked:expectBlocked('SET LOCAL ROLE service_role;',prepare),
  retry:`${guard} BEGIN; SET LOCAL ROLE service_role;
DO $$ DECLARE r jsonb; BEGIN r:=${prepare}; ASSERT NOT (r->>'created_now')::boolean;
 ASSERT r->>'id'=(SELECT v->>'id' FROM checkout_task2_concurrency.context WHERE k='attempt'); END $$; COMMIT;`},
 {first:`${guard} BEGIN; SET LOCAL ROLE service_role;
DO $$ DECLARE a jsonb; r jsonb; BEGIN SELECT v INTO STRICT a FROM checkout_task2_concurrency.context WHERE k='attempt';
 r:=${settle}; ASSERT NOT (r->>'replayed')::boolean; INSERT INTO checkout_task2_concurrency.context VALUES('receipt',r); END $$;`,
  blocked:expectBlocked('SET LOCAL ROLE service_role;',settle),
  retry:`${guard} BEGIN; SET LOCAL ROLE service_role;
DO $$ DECLARE a jsonb; r jsonb; BEGIN SELECT v INTO STRICT a FROM checkout_task2_concurrency.context WHERE k='attempt';
 r:=${settle}; ASSERT (r->>'replayed')::boolean AND (r->>'grants_complete')::boolean;
 ASSERT r->>'settlement_event_id'=(SELECT v->>'settlement_event_id' FROM checkout_task2_concurrency.context WHERE k='receipt'); END $$; COMMIT;`}
];
const assertions=`${guard} DO $$ BEGIN
 ASSERT (SELECT count(*) FROM public.checkout_intents WHERE user_id='${U}')=1;
 ASSERT (SELECT count(*) FROM public.checkout_intent_keys WHERE user_id='${U}')=2;
 ASSERT (SELECT count(*) FROM public.checkout_orders WHERE user_id='${U}')=1;
 ASSERT (SELECT count(*) FROM public.payment_invoices WHERE user_id='${U}')=1;
 ASSERT (SELECT count(*) FROM public.module_access_grants WHERE user_id='${U}')=1;
 ASSERT (SELECT count(*) FROM public.checkout_settlement_events WHERE user_id='${U}')=1;
 ASSERT (SELECT count(*) FROM public.notification_outbox WHERE user_id='${U}')=1;
END $$;`;
module.exports={seed,stages,assertions};
