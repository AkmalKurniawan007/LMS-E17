-- Fresh owned dummy only. Each scenario transaction rolled back by runner.
CREATE FUNCTION test.expect_denied(stmt text,cause text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE hit boolean:=false; BEGIN
 BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN
 IF SQLSTATE<>'P0001' OR position(cause in SQLERRM)=0 THEN RAISE; END IF; hit:=true;
 END;
 IF NOT hit THEN RAISE EXCEPTION 'FAIL missing expected denial: %',cause; END IF;
 RAISE NOTICE 'PASS exact denial: %',cause;
END $$;
GRANT EXECUTE ON FUNCTION test.expect_denied(text,text) TO authenticated,service_role;
CREATE FUNCTION test.make_node(buyer uuid,tier text,price bigint) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE q jsonb; r jsonb; v jsonb; node uuid; BEGIN
 UPDATE public.marketing_program_tiers SET price=$3 WHERE program_id='20000000-0000-0000-0000-000000000001' AND tier_type=tier;
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM set_config('request.jwt.claim.sub',buyer::text,true);
 q:=public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000001','bundle',tier,NULL);
 r:=public.create_midtrans_checkout_intent_v2('20000000-0000-0000-0000-000000000001','bundle',tier,NULL,'dummy-round1-'||gen_random_uuid(),'40000000-0000-0000-0000-000000000001',q->>'quote_hash');
 EXECUTE 'SET LOCAL ROLE service_role';
 v:=public.prepare_midtrans_invoice_v2((r->>'order_id')::uuid,'DUMMY-'||gen_random_uuid(),'40000000-0000-0000-0000-000000000001',clock_timestamp()+interval '1 hour');
 EXECUTE 'RESET ROLE';
 node:=test.seed_paid_node((r->>'order_id')::uuid,price,0,NULL);
 RETURN node;
END $$;
INSERT INTO public.users(id,email,full_name) VALUES('10000000-0000-0000-0000-000000000011','round1@invalid.test','DUMMY round1');
INSERT INTO public.programs(id,name) VALUES('70000000-0000-0000-0000-000000000001','DUMMY mapped');
INSERT INTO public.batches(id,program_id,name) VALUES('71000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','DUMMY mapped batch');
UPDATE public.marketing_programs SET lms_program_id='70000000-0000-0000-0000-000000000001' WHERE id='20000000-0000-0000-0000-000000000001';
