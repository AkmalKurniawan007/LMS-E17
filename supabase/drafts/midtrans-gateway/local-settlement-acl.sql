-- Actual effective privilege matrix, including explicit helper boundaries.
DO $$ DECLARE f record; r text; allowed boolean; uid uuid; n text; before_count bigint; after_count bigint; BEGIN
 FOR f IN SELECT p.oid,p.proname,p.prosecdef,p.proowner,p.proconfig FROM pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE s.nspname='public' AND (p.proname LIKE '%midtrans%v2' OR p.proname IN ('assert_midtrans_scope_v2','admin_place_checkout_bundle_v2','get_checkout_enrollment_authority_v2','service_checkout_enrollment_authority_v2')) LOOP
 PERFORM test.ok(f.proowner='postgres'::regrole AND array_to_string(f.proconfig,',')='search_path=""','exact function owner/search_path '||f.proname);
 PERFORM test.ok(NOT EXISTS(SELECT 1 FROM aclexplode(coalesce((SELECT proacl FROM pg_proc WHERE oid=f.oid),acldefault('f',f.proowner))) WHERE grantee=0),'no PUBLIC execute '||f.proname);
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 allowed:=(r='authenticated' AND f.proname IN ('quote_midtrans_checkout_v2','create_midtrans_checkout_intent_v2','get_midtrans_checkout_v2','cancel_midtrans_checkout_v2','admin_place_checkout_bundle_v2','get_checkout_enrollment_authority_v2')) OR (r='service_role' AND f.proname IN ('prepare_midtrans_invoice_v2','midtrans_invoice_binding_v2','record_midtrans_invoice_result_v2','record_midtrans_status_observation_v2','settle_midtrans_invoice_v2','record_midtrans_whole_snap_closure_v2','service_checkout_enrollment_authority_v2'));
 PERFORM test.ok(has_function_privilege(r,f.oid,'EXECUTE')=allowed,'exact function ACL '||r||' '||f.proname);
 END LOOP; END LOOP;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
 FOREACH uid IN ARRAY ARRAY['10000000-0000-0000-0000-000000000001'::uuid,'10000000-0000-0000-0000-000000000002'::uuid,'10000000-0000-0000-0000-000000000003'::uuid,'10000000-0000-0000-0000-000000000004'::uuid] LOOP
 PERFORM set_config('request.jwt.claim.sub',uid::text,true);
 FOREACH n IN ARRAY ARRAY['checkout_midtrans_activation_v2','checkout_package_evidence_v2','checkout_package_invalidations_v2','checkout_package_lifecycle_v2','checkout_pricing_v2','checkout_credit_reservations_v2','checkout_credit_release_v2','checkout_credit_consumption_v2','checkout_midtrans_results_v2','checkout_midtrans_observations_v2','checkout_bundle_materials_v2','checkout_late_payment_events_v2','checkout_bundle_placements_v2','checkout_midtrans_closures_v2'] LOOP
 EXECUTE format('SELECT count(*) FROM public.%I',n) INTO before_count;
 EXECUTE format('SET LOCAL ROLE %I',r);
 BEGIN EXECUTE format('DELETE FROM public.%I',n); RAISE EXCEPTION 'unexpected private deletion %',n; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE format('INSERT INTO public.%I DEFAULT VALUES',n); RAISE EXCEPTION 'unexpected private insert %',n; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE format('UPDATE public.%I SET created_at=created_at',n); RAISE EXCEPTION 'unexpected private update %',n; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE format('TRUNCATE public.%I',n); RAISE EXCEPTION 'unexpected private truncate %',n; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 EXECUTE 'RESET ROLE';
 EXECUTE format('SELECT count(*) FROM public.%I',n) INTO after_count;
 PERFORM test.ok(before_count=after_count,'effective direct writes denied/no write '||r||' '||uid||' '||n);
 END LOOP; END LOOP; END LOOP;
 END $$;
