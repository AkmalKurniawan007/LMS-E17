-- Read-only postconditions after local engine tests. Also operator collector.
SELECT p.oid::regprocedure,md5(p.prosrc),p.prosecdef,p.proconfig,p.proacl FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE '%midtrans%v2' OR p.proname LIKE '%checkout%v1') ORDER BY 1::text;
SELECT relname,relrowsecurity,relforcerowsecurity,relacl FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('checkout_midtrans_activation_v2','checkout_pricing_v2','checkout_credit_reservations_v2','checkout_package_evidence_v2');
SELECT count(*) AS task2_routines_must_be_zero FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('settle_midtrans_invoice_v2','record_midtrans_invoice_result_v2','admin_place_checkout_bundle_v2');
