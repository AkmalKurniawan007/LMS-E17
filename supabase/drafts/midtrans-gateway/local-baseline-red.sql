-- Run in transaction against installed baseline BEFORE incremental SQL. Rolls back.
INSERT INTO public.users(id,email,full_name) VALUES('10000000-0000-0000-0000-000000000099','dummy-red@invalid.test','DUMMY RED');
INSERT INTO public.marketing_programs(id,slug,name,short_name) VALUES('20000000-0000-0000-0000-000000000099','dummy-red','DUMMY RED','RED');
INSERT INTO public.marketing_program_tiers(program_id,tier_type,label,price) VALUES('20000000-0000-0000-0000-000000000099','expert','DUMMY RED',300000);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000099',true);
DO $$ BEGIN
 BEGIN
 INSERT INTO public.checkout_orders(user_id,program_id,program_name,tier_type,tier_label,amount,order_kind,scope_hash,intent_id) VALUES('10000000-0000-0000-0000-000000000099','20000000-0000-0000-0000-000000000099','DUMMY RED','expert','DUMMY RED',1,'bundle',repeat('0',64),'50000000-0000-0000-0000-000000000099');
 RAISE EXCEPTION 'unsafe direct canonical order unexpectedly accepted';
 EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
 IF SQLERRM='unsafe direct canonical order unexpectedly accepted' THEN RAISE; END IF;
 RAISE NOTICE 'baseline direct canonical order denied: %',SQLERRM;
 END;
 IF EXISTS(SELECT 1 FROM public.checkout_orders WHERE user_id='10000000-0000-0000-0000-000000000099') THEN RAISE EXCEPTION 'denied write persisted'; END IF;
 RAISE NOTICE 'baseline no-write verified under authenticated';
END $$;
-- Expected RED missing function, not unsafe callback/settlement proof.
SELECT public.quote_midtrans_checkout_v2('20000000-0000-0000-0000-000000000099','bundle','expert',NULL);
