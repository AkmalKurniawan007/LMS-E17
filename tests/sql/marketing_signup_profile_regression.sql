-- ISOLATED REHEARSAL ONLY. NEVER production, even with an opt-in.
-- NOT RUN: no local PostgreSQL engine. Static checks are NOT effective-role evidence.
-- Operator: verify isolated project/no outbound first; set app.test_environment EXTERNALLY
-- in this pinned session (runbook). This script must not opt itself in.
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
DO $guard$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' OR
     current_setting('app.test_environment',true) IS DISTINCT FROM 'isolated_staging_rehearsal' THEN
    RAISE EXCEPTION 'STOP: privileged isolated rehearsal and external session opt-in required' USING ERRCODE='42501';
  END IF;
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$guard$;

-- Real Auth-trigger matrix: malicious/invalid/null/absent roles and source markers.
DO $matrix$
DECLARE item jsonb; uid uuid; i integer:=0; actual_role public.user_role; lead_count integer;
BEGIN
  FOR item IN SELECT value FROM jsonb_array_elements('[
    {"role":"admin","signup_source":"marketing"},
    {"role":"mentor","signup_source":"marketing"},
    {"role":"siswa","signup_source":"marketing"},
    {"role":"garbage","signup_source":"marketing"},
    {"role":null,"signup_source":"marketing"},
    {"signup_source":"marketing"},
    {"role":"admin","signup_source":"unknown"},
    {"role":"admin"}
  ]'::jsonb)
  LOOP
    i:=i+1; uid:=('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid;
    INSERT INTO auth.users(id,email,raw_user_meta_data,created_at,updated_at)
      VALUES(uid,'matrix-'||i||'@example.invalid',item||jsonb_build_object('full_name','Matrix '||i),now(),now());
    SELECT role INTO STRICT actual_role FROM public.users WHERE id=uid;
    IF actual_role IS NOT NULL THEN RAISE EXCEPTION 'Metadata granted role for case %',i; END IF;
    SELECT count(*) INTO lead_count FROM public.marketing_leads WHERE email='matrix-'||i||'@example.invalid';
    IF lead_count IS DISTINCT FROM (CASE WHEN item->>'signup_source'='marketing' THEN 1 ELSE 0 END) THEN
      RAISE EXCEPTION 'Marker attribution mismatch case %',i;
    END IF;
    IF lead_count=1 AND NOT EXISTS(SELECT 1 FROM public.marketing_leads WHERE email='matrix-'||i||'@example.invalid' AND source='web_register' AND status='new') THEN
      RAISE EXCEPTION 'Invalid new lead case %',i;
    END IF;
  END LOOP;
END;
$matrix$;

-- Privileged setup is separate from tested invocations. Never duplicate-trigger INSERT profiles.
DO $setup$
DECLARE i integer; uid uuid;
BEGIN
  FOR i IN SELECT unnest(ARRAY[10,41,42,43,44,51,52,53,61,62,71]) LOOP
    uid:=('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid;
    INSERT INTO auth.users(id,email,raw_user_meta_data,created_at,updated_at)
      VALUES(uid,'fixture-'||i||'@example.invalid',jsonb_build_object('full_name','Fixture '||i,'role','admin','avatar_url','metadata-avatar'),now(),now());
  END LOOP;
END;
$setup$;


-- E17_CASE_anon_acl_BEGIN
DO $case$
DECLARE denied boolean:=false;
BEGIN
  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'anon')::text, true);
  IF current_user IS DISTINCT FROM 'anon' OR current_setting('role', true) IS DISTINCT FROM 'anon' OR auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Wrong actual invoker context: anon';
  END IF;
  BEGIN
    PERFORM public.ensure_marketing_profile();
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Expected exact 42501 denial'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$case$;
-- E17_CASE_anon_acl_END


-- E17_CASE_missing_uid_BEGIN
DO $case$
DECLARE denied boolean:=false;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated')::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  BEGIN
    PERFORM public.ensure_marketing_profile();
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Expected exact 42501 denial'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$case$;
-- E17_CASE_missing_uid_END


-- E17_CASE_missing_auth_BEGIN
DO $case$
DECLARE denied boolean:=false;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', '00000000-0000-0000-0000-000000000099'::uuid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM '00000000-0000-0000-0000-000000000099'::uuid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  BEGIN
    PERFORM public.ensure_marketing_profile();
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Expected exact 42501 denial'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
END;
$case$;
-- E17_CASE_missing_auth_END


-- E17_CASE_buyer_repair_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000041'; result text; affected integer; profile public.users%ROWTYPE; lead_count integer;
BEGIN
  DELETE FROM public.users WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Repair setup did not delete one triggered profile'; END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  result:=public.ensure_marketing_profile();
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT * INTO STRICT profile FROM public.users WHERE id=uid;
  IF result IS DISTINCT FROM 'guest' OR profile.role IS NOT NULL OR profile.email IS DISTINCT FROM 'fixture-41@example.invalid' OR profile.avatar_url IS DISTINCT FROM 'metadata-avatar' THEN
    RAISE EXCEPTION 'Buyer repair trusted forged role or lost Auth fields';
  END IF;
  SELECT count(*) INTO lead_count FROM public.marketing_leads WHERE email=profile.email AND source='web_register' AND status='new';
  IF lead_count<>1 THEN RAISE EXCEPTION 'Buyer repair missing valid CRM row'; END IF;
END;
$case$;
-- E17_CASE_buyer_repair_END


-- E17_CASE_canonical_admin_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000042'; before_profile public.users%ROWTYPE; after_profile public.users%ROWTYPE;
  first_result text; second_result text; affected integer; leads integer;
BEGIN
  UPDATE public.users SET role='admin'::public.user_role,email='stored-admin@example.invalid',full_name='Canonical admin',avatar_url='stored-avatar-admin' WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Canonical fixture setup affected % rows',affected; END IF;
  SELECT * INTO STRICT before_profile FROM public.users WHERE id=uid;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  first_result:=public.ensure_marketing_profile();
  second_result:=public.ensure_marketing_profile();
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT * INTO STRICT after_profile FROM public.users WHERE id=uid;
  IF first_result IS DISTINCT FROM 'admin' OR second_result IS DISTINCT FROM 'admin' OR after_profile IS DISTINCT FROM before_profile OR
    after_profile.email IS DISTINCT FROM before_profile.email OR after_profile.full_name IS DISTINCT FROM before_profile.full_name OR after_profile.avatar_url IS DISTINCT FROM before_profile.avatar_url THEN
    RAISE EXCEPTION 'Repeated RPC changed canonical admin profile';
  END IF;
  SELECT count(*) INTO leads FROM public.marketing_leads WHERE email IN(before_profile.email,'fixture-42@example.invalid');
  IF leads<>0 THEN RAISE EXCEPTION 'Canonical account gained CRM lead'; END IF;
END;
$case$;
-- E17_CASE_canonical_admin_END


-- E17_CASE_canonical_siswa_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000043'; before_profile public.users%ROWTYPE; after_profile public.users%ROWTYPE;
  first_result text; second_result text; affected integer; leads integer;
BEGIN
  UPDATE public.users SET role='siswa'::public.user_role,email='stored-siswa@example.invalid',full_name='Canonical siswa',avatar_url='stored-avatar-siswa' WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Canonical fixture setup affected % rows',affected; END IF;
  SELECT * INTO STRICT before_profile FROM public.users WHERE id=uid;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  first_result:=public.ensure_marketing_profile();
  second_result:=public.ensure_marketing_profile();
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT * INTO STRICT after_profile FROM public.users WHERE id=uid;
  IF first_result IS DISTINCT FROM 'siswa' OR second_result IS DISTINCT FROM 'siswa' OR after_profile IS DISTINCT FROM before_profile OR
    after_profile.email IS DISTINCT FROM before_profile.email OR after_profile.full_name IS DISTINCT FROM before_profile.full_name OR after_profile.avatar_url IS DISTINCT FROM before_profile.avatar_url THEN
    RAISE EXCEPTION 'Repeated RPC changed canonical siswa profile';
  END IF;
  SELECT count(*) INTO leads FROM public.marketing_leads WHERE email IN(before_profile.email,'fixture-43@example.invalid');
  IF leads<>0 THEN RAISE EXCEPTION 'Canonical account gained CRM lead'; END IF;
END;
$case$;
-- E17_CASE_canonical_siswa_END


-- E17_CASE_canonical_mentor_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000044'; before_profile public.users%ROWTYPE; after_profile public.users%ROWTYPE;
  first_result text; second_result text; affected integer; leads integer;
BEGIN
  UPDATE public.users SET role='mentor'::public.user_role,email='stored-mentor@example.invalid',full_name='Canonical mentor',avatar_url='stored-avatar-mentor' WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Canonical fixture setup affected % rows',affected; END IF;
  SELECT * INTO STRICT before_profile FROM public.users WHERE id=uid;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  first_result:=public.ensure_marketing_profile();
  second_result:=public.ensure_marketing_profile();
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT * INTO STRICT after_profile FROM public.users WHERE id=uid;
  IF first_result IS DISTINCT FROM 'mentor' OR second_result IS DISTINCT FROM 'mentor' OR after_profile IS DISTINCT FROM before_profile OR
    after_profile.email IS DISTINCT FROM before_profile.email OR after_profile.full_name IS DISTINCT FROM before_profile.full_name OR after_profile.avatar_url IS DISTINCT FROM before_profile.avatar_url THEN
    RAISE EXCEPTION 'Repeated RPC changed canonical mentor profile';
  END IF;
  SELECT count(*) INTO leads FROM public.marketing_leads WHERE email IN(before_profile.email,'fixture-44@example.invalid');
  IF leads<>0 THEN RAISE EXCEPTION 'Canonical account gained CRM lead'; END IF;
END;
$case$;
-- E17_CASE_canonical_mentor_END


-- E17_CASE_buyer_insert_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000051'; denied boolean:=false; residues integer;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  BEGIN
    INSERT INTO public.users(id,email,full_name,role) VALUES('00000000-0000-0000-0000-000000000098','forged-insert@example.invalid','Forged insert','admin'::public.user_role);
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Expected non-admin INSERT role denial'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT count(*) INTO residues FROM public.users WHERE id='00000000-0000-0000-0000-000000000098';
  IF residues<>0 THEN RAISE EXCEPTION 'Denied INSERT left profile'; END IF;
END;
$case$;
-- E17_CASE_buyer_insert_END


-- E17_CASE_buyer_update_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000051'; expected_role public.user_role:=NULL; observed_role public.user_role;
  denied boolean:=false; affected integer; observed_name text;
BEGIN
  UPDATE public.users SET role=expected_role WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Update fixture setup count'; END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  BEGIN
    UPDATE public.users SET role='admin'::public.user_role WHERE id=uid;
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Role escalation was not denied'; END IF;
  SELECT role INTO STRICT observed_role FROM public.users WHERE id=uid;
  IF observed_role IS DISTINCT FROM expected_role THEN RAISE EXCEPTION 'Denied escalation changed canonical role'; END IF;
  UPDATE public.users SET full_name='Legal buyer name' WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Own legal update affected % rows',affected; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT full_name,role INTO STRICT observed_name,observed_role FROM public.users WHERE id=uid;
  IF observed_name IS DISTINCT FROM 'Legal buyer name' OR observed_role IS DISTINCT FROM expected_role THEN RAISE EXCEPTION 'Legal name update changed role or did not persist'; END IF;
END;
$case$;
-- E17_CASE_buyer_update_END


-- E17_CASE_siswa_update_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000052'; expected_role public.user_role:='siswa'::public.user_role; observed_role public.user_role;
  denied boolean:=false; affected integer; observed_name text;
BEGIN
  UPDATE public.users SET role=expected_role WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Update fixture setup count'; END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  BEGIN
    UPDATE public.users SET role='admin'::public.user_role WHERE id=uid;
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Role escalation was not denied'; END IF;
  SELECT role INTO STRICT observed_role FROM public.users WHERE id=uid;
  IF observed_role IS DISTINCT FROM expected_role THEN RAISE EXCEPTION 'Denied escalation changed canonical role'; END IF;
  UPDATE public.users SET full_name='Legal siswa name' WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Own legal update affected % rows',affected; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT full_name,role INTO STRICT observed_name,observed_role FROM public.users WHERE id=uid;
  IF observed_name IS DISTINCT FROM 'Legal siswa name' OR observed_role IS DISTINCT FROM expected_role THEN RAISE EXCEPTION 'Legal name update changed role or did not persist'; END IF;
END;
$case$;
-- E17_CASE_siswa_update_END


-- E17_CASE_mentor_update_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000053'; expected_role public.user_role:='mentor'::public.user_role; observed_role public.user_role;
  denied boolean:=false; affected integer; observed_name text;
BEGIN
  UPDATE public.users SET role=expected_role WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Update fixture setup count'; END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  BEGIN
    UPDATE public.users SET role='admin'::public.user_role WHERE id=uid;
  EXCEPTION WHEN insufficient_privilege THEN denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Role escalation was not denied'; END IF;
  SELECT role INTO STRICT observed_role FROM public.users WHERE id=uid;
  IF observed_role IS DISTINCT FROM expected_role THEN RAISE EXCEPTION 'Denied escalation changed canonical role'; END IF;
  UPDATE public.users SET full_name='Legal mentor name' WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Own legal update affected % rows',affected; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT full_name,role INTO STRICT observed_name,observed_role FROM public.users WHERE id=uid;
  IF observed_name IS DISTINCT FROM 'Legal mentor name' OR observed_role IS DISTINCT FROM expected_role THEN RAISE EXCEPTION 'Legal name update changed role or did not persist'; END IF;
END;
$case$;
-- E17_CASE_mentor_update_END


-- E17_CASE_admin_promotion_BEGIN
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000061'; target uuid:='00000000-0000-0000-0000-000000000062'; affected integer; observed public.user_role;
BEGIN
  UPDATE public.users SET role='admin'::public.user_role WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Admin setup count'; END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  IF public.app_is_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Canonical admin helper rejected admin'; END IF;
  UPDATE public.users SET role='siswa'::public.user_role WHERE id=target;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Admin promotion count'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT role INTO STRICT observed FROM public.users WHERE id=target;
  IF observed IS DISTINCT FROM 'siswa'::public.user_role THEN RAISE EXCEPTION 'Admin promotion did not persist'; END IF;
END;
$case$;
-- E17_CASE_admin_promotion_END


-- E17_CASE_service_promotion_BEGIN
DO $case$
DECLARE target uuid:='00000000-0000-0000-0000-000000000062'; affected integer; observed public.user_role;
BEGIN
  SET LOCAL ROLE service_role;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);
  IF current_user IS DISTINCT FROM 'service_role' OR current_setting('role', true) IS DISTINCT FROM 'service_role' OR auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Wrong actual invoker context: service_role';
  END IF;
  UPDATE public.users SET role='mentor'::public.user_role WHERE id=target;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Service promotion count'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SELECT role INTO STRICT observed FROM public.users WHERE id=target;
  IF observed IS DISTINCT FROM 'mentor'::public.user_role THEN RAISE EXCEPTION 'Service promotion did not persist'; END IF;
END;
$case$;
-- E17_CASE_service_promotion_END


-- E17_CASE_converted_lead_BEGIN
DO $case$
DECLARE before_lead public.marketing_leads%ROWTYPE; after_lead public.marketing_leads%ROWTYPE; actual_role public.user_role;
BEGIN
  INSERT INTO public.marketing_leads(full_name,email,source,status,notes,converted_user_id,converted_at,last_activity,created_at,updated_at)
    VALUES('Preserved full name','lead-preservation@example.invalid','imported','converted','Preserved sales notes','00000000-0000-0000-0000-000000000010',now()-interval '14 days',now()-interval '7 days',now()-interval '14 days',now()-interval '7 days')
    RETURNING * INTO STRICT before_lead;
  INSERT INTO auth.users(id,email,raw_user_meta_data,created_at,updated_at)
    VALUES('00000000-0000-0000-0000-000000000020','lead-preservation@example.invalid',jsonb_build_object('full_name','New signup name','signup_source','marketing','role','admin'),now(),now());
  SELECT role INTO STRICT actual_role FROM public.users WHERE id='00000000-0000-0000-0000-000000000020';
  IF actual_role IS NOT NULL THEN RAISE EXCEPTION 'Converted lead signup role'; END IF;
  SELECT * INTO STRICT after_lead FROM public.marketing_leads WHERE id=before_lead.id;
  IF after_lead.id IS DISTINCT FROM before_lead.id OR after_lead.email IS DISTINCT FROM before_lead.email OR
    after_lead.full_name IS DISTINCT FROM before_lead.full_name OR after_lead.source IS DISTINCT FROM before_lead.source OR
    after_lead.status IS DISTINCT FROM before_lead.status OR after_lead.notes IS DISTINCT FROM before_lead.notes OR
    after_lead.converted_user_id IS DISTINCT FROM before_lead.converted_user_id OR after_lead.converted_at IS DISTINCT FROM before_lead.converted_at OR
    after_lead.created_at IS DISTINCT FROM before_lead.created_at OR after_lead.last_activity IS NULL OR after_lead.last_activity <= before_lead.last_activity OR
    after_lead.updated_at IS NULL OR after_lead.updated_at <= before_lead.updated_at THEN
    RAISE EXCEPTION 'Converted lead lost preserved fields or activity did not advance';
  END IF;
END;
$case$;
-- E17_CASE_converted_lead_END


-- E17_CASE_hostile_path_BEGIN
-- Real shadows remain empty if SECURITY DEFINER functions resolve qualified objects.
CREATE TEMP TABLE users (LIKE public.users INCLUDING ALL) ON COMMIT DROP;
CREATE TEMP TABLE marketing_leads (LIKE public.marketing_leads INCLUDING ALL) ON COMMIT DROP;
GRANT SELECT,INSERT,UPDATE ON pg_temp.users,pg_temp.marketing_leads TO authenticated;
DO $case$
DECLARE uid uuid:='00000000-0000-0000-0000-000000000071'; result text; affected integer; shadows integer; observed public.user_role; leads integer;
BEGIN
  DELETE FROM public.users WHERE id=uid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Hostile path setup count'; END IF;
  SET LOCAL search_path = pg_temp, public;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated', 'sub', uid::text)::text, true);
  IF current_user IS DISTINCT FROM 'authenticated' OR current_setting('role', true) IS DISTINCT FROM 'authenticated' OR auth.uid() IS DISTINCT FROM uid THEN
    RAISE EXCEPTION 'Wrong actual invoker context: authenticated';
  END IF;
  result:=public.ensure_marketing_profile();
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{}',true);
  SET LOCAL search_path = pg_catalog, public;
  SELECT role INTO STRICT observed FROM public.users WHERE id=uid;
  SELECT (SELECT count(*) FROM pg_temp.users)+(SELECT count(*) FROM pg_temp.marketing_leads) INTO shadows;
  SELECT count(*) INTO leads FROM public.marketing_leads WHERE email='fixture-71@example.invalid' AND source='web_register';
  IF result IS DISTINCT FROM 'guest' OR observed IS NOT NULL OR shadows<>0 OR leads<>1 THEN RAISE EXCEPTION 'Hostile path diverted profile or CRM writes'; END IF;
END;
$case$;
-- E17_CASE_hostile_path_END


-- E17_CASE_atomicity_BEGIN
-- Controlled isolated-only CHECK failpoint, NOT an existing constraint relaxation.
-- NOT VALID allows the seeded historical lead; the new marketing INSERT must fail 23514.
-- Both existing Auth triggers remain enabled; no managed-Auth DDL or manual savepoint control.
DO $case$
DECLARE failed_id uuid:='00000000-0000-0000-0000-000000000072'; failed_email text:='atomicity-fail@example.invalid';
  before_lead public.marketing_leads%ROWTYPE; after_lead public.marketing_leads%ROWTYPE;
  denied boolean:=false; constraint_name text; residues integer;
BEGIN
  INSERT INTO public.marketing_leads(full_name,email,source,status,notes) VALUES('Atomic original',failed_email,'imported','contacted','Atomic notes') RETURNING * INTO STRICT before_lead;
  ALTER TABLE public.marketing_leads ADD CONSTRAINT e17_rehearsal_failpoint CHECK(email <> 'atomicity-fail@example.invalid') NOT VALID;
  BEGIN
    INSERT INTO auth.users(id,email,raw_user_meta_data,created_at,updated_at)
      VALUES(failed_id,failed_email,jsonb_build_object('full_name','Atomic attempt','signup_source', 'marketing'),now(),now());
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS constraint_name=CONSTRAINT_NAME;
    IF constraint_name IS DISTINCT FROM 'e17_rehearsal_failpoint' THEN RAISE; END IF;
    denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Expected CRM failpoint did not fire'; END IF;
  SELECT (SELECT count(*) FROM auth.users WHERE id = failed_id)+(SELECT count(*) FROM public.users WHERE id = failed_id) INTO residues;
  IF residues<>0 THEN RAISE EXCEPTION 'Failed Auth insert left profile/Auth residues'; END IF;
  SELECT * INTO STRICT after_lead FROM public.marketing_leads WHERE email=failed_email;
  IF after_lead IS DISTINCT FROM before_lead THEN RAISE EXCEPTION 'Failed insert changed lead'; END IF;
  SELECT count(*) INTO residues FROM pg_temp.users WHERE id = failed_id;
  IF residues<>0 THEN RAISE EXCEPTION 'Failed insert left shadow profile'; END IF;
  ALTER TABLE public.marketing_leads DROP CONSTRAINT e17_rehearsal_failpoint;
END;
$case$;
-- E17_CASE_atomicity_END


-- No synthetic rows, temp objects, grants or test CHECK survive successful completion.
ROLLBACK;
