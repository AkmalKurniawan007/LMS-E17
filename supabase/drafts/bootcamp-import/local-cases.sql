\set ON_ERROR_STOP on
SET plpgsql.check_asserts = on;

SET ROLE service_role;
DO $$
DECLARE
  actor constant uuid := '00000000-0000-0000-0000-000000000001';
  batch constant uuid := '10000000-0000-0000-0000-000000000001';
  fresh constant uuid := '00000000-0000-0000-0000-000000000002';
  profiled constant uuid := '00000000-0000-0000-0000-000000000003';
  mentor constant uuid := '00000000-0000-0000-0000-000000000004';
  existing constant uuid := '00000000-0000-0000-0000-000000000005';
  unused constant uuid := '00000000-0000-0000-0000-000000000006';
  missing constant uuid := '00000000-0000-0000-0000-000000000099';
  r jsonb;
  bad record;
BEGIN
  r := public.bootcamp_import_participant_v1(actor,batch,fresh,' Nama Uji ', '+628123456789','Kota Uji','Instansi Uji','Pelajar');
  ASSERT r - 'enrollment_id' = '{"outcome":"enrolled","profile_filled":["full_name","phone","domicile","institution","current_status"],"profile_conflicts":[],"existing_tier":null,"existing_status":null}'::jsonb, r::text;
  ASSERT EXISTS (SELECT FROM public.enrollments WHERE id=(r->>'enrollment_id')::uuid AND user_id=fresh AND batch_id=batch
    AND tier='bootcamp' AND status='aktif' AND enrollment_source='bulk_import' AND checkout_order_id IS NULL);
  ASSERT EXISTS (SELECT FROM public.users WHERE id=fresh AND role='siswa' AND full_name='Nama Uji'
    AND phone IS NULL AND domicile IS NULL AND institution=E' \t '), 'import wrote shared profile values';
  ASSERT NOT EXISTS (SELECT FROM pg_attribute WHERE attrelid='public.users'::regclass
    AND attname='current_status' AND NOT attisdropped), 'import exposed a shared status column';

  r := public.bootcamp_import_participant_v1(actor,batch,profiled,'Nama Baru','081234567890','Kota Uji','Instansi Baru','Umum');
  ASSERT r->>'outcome' = 'enrolled';
  ASSERT r->'profile_filled' = '["domicile","current_status"]'::jsonb;
  ASSERT r->'profile_conflicts' = '[{"field":"full_name"},{"field":"phone"},{"field":"institution"}]'::jsonb;
  ASSERT EXISTS (SELECT FROM public.users WHERE id=profiled AND role='siswa' AND full_name='Nama Lama' AND phone='08111111111'
    AND domicile IS NULL AND institution='Instansi Lama');

  FOR bad IN SELECT target FROM (VALUES (actor),(mentor)) AS staff(target) LOOP
    r := public.bootcamp_import_participant_v1(actor,batch,bad.target,'Nama Baru','081234567890','Kota Uji',NULL,'Karyawan');
    ASSERT r = '{"outcome":"staff_skipped","profile_filled":[],"profile_conflicts":[],"existing_tier":null,"existing_status":null,"enrollment_id":null}'::jsonb;
  END LOOP;
  ASSERT NOT EXISTS (SELECT FROM public.users WHERE id IN (actor,mentor) AND phone IS NOT NULL);
  ASSERT NOT EXISTS (SELECT FROM public.enrollments WHERE user_id IN (actor,mentor));

  r := public.bootcamp_import_participant_v1(actor,batch,existing,'Nama Baru','081234567890','Kota Uji',NULL,'Karyawan');
  ASSERT r = '{"outcome":"already_enrolled","profile_filled":[],"profile_conflicts":[],"existing_tier":"complete","existing_status":"lulus","enrollment_id":"20000000-0000-0000-0000-000000000001"}'::jsonb;
  ASSERT EXISTS (SELECT FROM public.users WHERE id=existing AND role IS NULL AND full_name='Nama Terdaftar'
    AND phone IS NULL AND domicile IS NULL AND institution IS NULL);
  ASSERT EXISTS (SELECT FROM public.enrollments WHERE user_id=existing AND tier='complete' AND status='lulus' AND enrollment_source='manual_admin');
  ASSERT (SELECT count(*) FROM public.enrollments) = 3;

  FOR bad IN SELECT * FROM (VALUES
    (profiled,batch,unused,'Nama','081234567890','Kota',NULL,'Umum','42501'),
    (mentor,batch,unused,'Nama','081234567890','Kota',NULL,'Umum','42501'),
    (NULL,batch,unused,'Nama','081234567890','Kota',NULL,'Umum','42501'),
    (actor,missing,unused,'Nama','081234567890','Kota',NULL,'Umum','23503'),
    (actor,batch,missing,'Nama','081234567890','Kota',NULL,'Umum','23503'),
    (actor,batch,unused,E' \t','081234567890','Kota',NULL,'Umum','22023'),
    (actor,batch,unused,repeat('a',256),'081234567890','Kota',NULL,'Umum','22023'),
    (actor,batch,unused,'Nama','+628123456','Kota',NULL,'Umum','22023'),
    (actor,batch,unused,'Nama',NULL,'Kota',NULL,'Umum','22023'),
    (actor,batch,unused,'Nama','081234567890',repeat('a',256),NULL,'Umum','22023'),
    (actor,batch,unused,'Nama','081234567890',NULL,NULL,'Umum','22023'),
    (actor,batch,unused,'Nama','081234567890','Kota',repeat('a',256),'Umum','22023'),
    (actor,batch,unused,'Nama','081234567890','Kota',NULL,'Lainnya','22023'),
    (actor,batch,unused,'Nama','081234567890','Kota',NULL,NULL,'22023')
  ) AS t(actor_id,batch_id,user_id,full_name,phone,domicile,institution,current_status,code) LOOP
    BEGIN
      PERFORM public.bootcamp_import_participant_v1(bad.actor_id,bad.batch_id,bad.user_id,bad.full_name,bad.phone,
        bad.domicile,bad.institution,bad.current_status);
      RAISE EXCEPTION 'invalid row was accepted';
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE <> bad.code THEN RAISE; END IF;
    END;
  END LOOP;
  ASSERT NOT EXISTS (SELECT FROM public.enrollments WHERE user_id=unused);
END $$;
RESET ROLE;

DO $$
BEGIN
  ASSERT (SELECT array_agg(user_id ORDER BY user_id) FROM public.bootcamp_document_requirements
    WHERE created_by='00000000-0000-0000-0000-000000000001') =
    ARRAY['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[];
  ASSERT (SELECT count(*) FROM public.bootcamp_document_requirements) = 2;
  ASSERT (SELECT count(*) FROM public.bootcamp_participant_profiles) = 2;
  ASSERT EXISTS (SELECT FROM public.bootcamp_participant_profiles WHERE user_id='00000000-0000-0000-0000-000000000003'
    AND phone IS NULL AND domicile='Kota Uji' AND institution IS NULL AND current_status='Umum'), 'legacy values were copied';
  BEGIN
    UPDATE public.bootcamp_participant_profiles SET current_status='Lainnya' WHERE user_id='00000000-0000-0000-0000-000000000002';
    RAISE EXCEPTION 'private status constraint accepted invalid status';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $$;

-- Simulate PostgREST role & claims. Admin can read all but cannot write markers or run the RPC.
SET ROLE authenticated;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001"}';
DO $$
BEGIN
  ASSERT (SELECT count(*) FROM public.bootcamp_document_requirements) = 2;
  ASSERT (SELECT count(*) FROM public.bootcamp_participant_profiles) = 2;
  BEGIN
    DELETE FROM public.bootcamp_document_requirements;
    RAISE EXCEPTION 'authenticated was allowed to delete markers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.bootcamp_import_participant_v1('00000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006','Nama','081234567890','Kota',NULL,'Umum');
    RAISE EXCEPTION 'authenticated was allowed to call RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002"}';
DO $$
BEGIN
  ASSERT (SELECT array_agg(user_id) FROM public.bootcamp_document_requirements) =
    ARRAY['00000000-0000-0000-0000-000000000002']::uuid[];
  ASSERT (SELECT count(*) FROM public.bootcamp_participant_profiles) = 1;
  ASSERT EXISTS (SELECT FROM public.bootcamp_participant_profiles WHERE user_id='00000000-0000-0000-0000-000000000002'
    AND phone='+628123456789' AND domicile='Kota Uji' AND institution='Instansi Uji' AND current_status='Pelajar');
END $$;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000004"}';
DO $$ BEGIN
  ASSERT NOT EXISTS (SELECT FROM public.bootcamp_document_requirements);
  ASSERT NOT EXISTS (SELECT FROM public.bootcamp_participant_profiles);
  ASSERT NOT EXISTS (SELECT FROM public.enrollments WHERE user_id='00000000-0000-0000-0000-000000000002');
END $$;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000008"}';
DO $$ BEGIN
  ASSERT EXISTS (SELECT FROM public.enrollments WHERE user_id='00000000-0000-0000-0000-000000000002');
  ASSERT NOT EXISTS (SELECT FROM public.bootcamp_participant_profiles);
END $$;
SET request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000005"}';
DO $$ BEGIN ASSERT NOT EXISTS (SELECT FROM public.bootcamp_participant_profiles); END $$;
RESET ROLE;
RESET request.jwt.claims;
SET ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM 1 FROM public.bootcamp_document_requirements;
    RAISE EXCEPTION 'anon was allowed to read markers';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM public.bootcamp_import_participant_v1('00000000-0000-0000-0000-000000000001',
      '10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006','Nama','081234567890','Kota',NULL,'Umum');
    RAISE EXCEPTION 'anon was allowed to call RPC';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$
DECLARE
  api text;
  statement text;
BEGIN
  FOREACH api IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    EXECUTE format('SET LOCAL ROLE %I',api);
    FOREACH statement IN ARRAY ARRAY[
      'INSERT INTO public.bootcamp_participant_profiles(user_id) VALUES (gen_random_uuid())',
      'UPDATE public.bootcamp_participant_profiles SET phone=NULL',
      'DELETE FROM public.bootcamp_participant_profiles',
      'TRUNCATE public.bootcamp_participant_profiles'
    ] LOOP
      BEGIN
        EXECUTE statement;
        RAISE EXCEPTION '% unexpectedly allowed: %',api,statement;
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END LOOP;
    IF api<>'authenticated' THEN
      BEGIN
        PERFORM phone FROM public.bootcamp_participant_profiles;
        RAISE EXCEPTION '% unexpectedly allowed to read private profiles',api;
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END IF;
    RESET ROLE;
  END LOOP;
END $$;
\echo 'PASS RPC, profile, guards, validation, direct ACL, and RLS'
