-- Exact all-new-object owner/ACL assertion; inherited ordinary defaults must be gone.
DO $$ DECLARE obj record; a record; count_tables int:=0; count_functions int:=0; BEGIN
 FOR obj IN SELECT c.*,pg_get_userbyid(c.relowner) AS owner FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY(ARRAY['checkout_midtrans_activation_v2','checkout_package_evidence_v2','checkout_package_invalidations_v2','checkout_package_lifecycle_v2','checkout_pricing_v2','checkout_credit_reservations_v2','checkout_credit_release_v2','checkout_credit_consumption_v2']) LOOP
 count_tables:=count_tables+1;
 IF obj.owner<>'postgres' OR NOT obj.relrowsecurity OR NOT obj.relforcerowsecurity OR EXISTS(SELECT 1 FROM aclexplode(COALESCE(obj.relacl,acldefault('r',obj.relowner))) WHERE grantee<>obj.relowner OR is_grantable) OR (SELECT count(*) FROM aclexplode(COALESCE(obj.relacl,acldefault('r',obj.relowner))))<>8 THEN RAISE EXCEPTION 'private table owner/ACL drift %',obj.relname; END IF;
 END LOOP;
 FOR obj IN SELECT p.*,pg_get_userbyid(p.proowner) AS owner FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=ANY(ARRAY['guard_midtrans_immutable_v2','midtrans_buyer_v2','midtrans_ready_v2','midtrans_chain_v2','assert_midtrans_scope_v2','quote_midtrans_checkout_v2','create_midtrans_checkout_intent_v2','prepare_midtrans_invoice_v2','midtrans_invoice_binding_v2']) LOOP
 count_functions:=count_functions+1;
 IF obj.owner<>'postgres' THEN RAISE EXCEPTION 'routine owner drift'; END IF;
 IF (SELECT count(*) FROM aclexplode(COALESCE(obj.proacl,acldefault('f',obj.proowner)))) <> (CASE WHEN obj.proname IN ('quote_midtrans_checkout_v2','create_midtrans_checkout_intent_v2','prepare_midtrans_invoice_v2','midtrans_invoice_binding_v2') THEN 2 ELSE 1 END) THEN RAISE EXCEPTION 'routine exact ACL count drift %',obj.proname; END IF;
 FOR a IN SELECT * FROM aclexplode(COALESCE(obj.proacl,acldefault('f',obj.proowner))) LOOP
 IF a.is_grantable OR a.privilege_type<>'EXECUTE' OR NOT(a.grantee=obj.proowner OR (pg_get_userbyid(a.grantee)='authenticated' AND obj.proname IN ('quote_midtrans_checkout_v2','create_midtrans_checkout_intent_v2')) OR (pg_get_userbyid(a.grantee)='service_role' AND obj.proname IN ('prepare_midtrans_invoice_v2','midtrans_invoice_binding_v2'))) THEN RAISE EXCEPTION 'routine ACL drift %',obj.proname; END IF;
 END LOOP;
 IF obj.proname IN ('midtrans_buyer_v2','midtrans_ready_v2','midtrans_chain_v2','assert_midtrans_scope_v2') AND obj.prosecdef THEN RAISE EXCEPTION 'private helper must be invoker'; END IF;
 END LOOP;
 IF count_tables<>8 OR count_functions<>9 THEN RAISE EXCEPTION 'new object count mismatch'; END IF;
 RAISE NOTICE 'PASS all 8 private table and 9 routine owners/ACLs; no inherited client TRUNCATE or helper EXECUTE';
END $$;
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN TRUNCATE public.checkout_package_evidence_v2; RAISE EXCEPTION 'unexpected truncate success'; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS actual client TRUNCATE denied'; END;
 BEGIN PERFORM public.assert_midtrans_scope_v2('00000000-0000-0000-0000-000000000001'); RAISE EXCEPTION 'unexpected helper success'; EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS actual client helper EXECUTE denied'; END;
END $$;
ROLLBACK;
