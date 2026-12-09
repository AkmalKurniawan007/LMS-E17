CREATE FUNCTION public.fixture_check(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %',label; END IF;
  RAISE NOTICE 'PASS %',label;
END $$;

SET ROLE authenticated;
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
SELECT public.fixture_check(public.my_bootcamp_missing_documents_v1() = ARRAY['pas_foto','ijazah'], 'marked participant starts with both documents missing');
RESET ROLE;
SELECT public.fixture_check(EXISTS (SELECT FROM storage.buckets WHERE id='participant-documents' AND name=id AND public=false
 AND file_size_limit=5242880 AND allowed_mime_types=ARRAY['image/jpeg','image/png','application/pdf']), 'private bucket configuration');

SET ROLE service_role;
INSERT INTO storage.objects (bucket_id,name,metadata) VALUES
 ('participant-documents','00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000001.jpg','{"size":2097152,"mimetype":"image/jpeg"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000002.png','{"size":"1","mimetype":"image/png"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000003.jpg','{"size":2097153,"mimetype":"image/jpeg"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000004.pdf','{"size":1,"mimetype":"application/pdf"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/ijazah-a0000000-0000-4000-8000-000000000005.pdf','{"size":5242880,"mimetype":"application/pdf"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/ijazah-a0000000-0000-4000-8000-000000000006.pdf','{"size":5242881,"mimetype":"application/pdf"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/ijazah-a0000000-0000-4000-8000-000000000007.pdf','{"size":"not-numeric","mimetype":"application/pdf"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/ijazah-a0000000-0000-4000-8000-000000000008.jpg','{"size":0,"mimetype":"image/jpeg"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/ijazah-a0000000-0000-4000-8000-000000000009.jpg','{"size":1,"mimetype":"image/png"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000002/ijazah-a0000000-0000-4000-8000-00000000000a.jpg','{"size":1}'),
 ('participant-documents','00000000-0000-0000-0000-000000000004/ijazah-a0000000-0000-4000-8000-000000000001.jpg','{"size":1,"mimetype":"image/jpeg"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000006/ijazah-a0000000-0000-4000-8000-000000000001.jpg','{"size":1,"mimetype":"image/jpeg"}'),
 ('participant-documents','00000000-0000-0000-0000-000000000007/ijazah-a0000000-0000-4000-8000-000000000001.jpg','{"size":1,"mimetype":"image/jpeg"}'),
 ('other-private','00000000-0000-0000-0000-000000000002/ijazah-a0000000-0000-4000-8000-000000000099.pdf','{"size":1,"mimetype":"application/pdf"}');
DO $$
DECLARE
  u constant uuid := '00000000-0000-0000-0000-000000000002';
  bad record;
  first_path constant text := u||'/pas_foto-a0000000-0000-4000-8000-000000000001.jpg';
BEGIN
  FOR bad IN SELECT * FROM (VALUES
    (u,'pas_foto','00000000-0000-0000-0000-000000000003/pas_foto-a0000000-0000-4000-8000-000000000001.jpg','22023','other user path'),
    (u,'pas_foto',u||'/pas_foto-a0000000-0000-3000-8000-000000000001.jpg','22023','not v4'),
    (u,'pas_foto',u||'/pas_foto-A0000000-0000-4000-8000-000000000001.jpg','22023','uppercase'),
    (u,'pas_foto',first_path||'/bad','22023','path suffix'),
    (u,'other',first_path,'22023','invalid kind'),
    (u,'pas_foto',NULL,'22023','null path'),
    (u,'pas_foto',u||'/pas_foto-a0000000-0000-4000-8000-000000000099.jpg','22023','absent object'),
    (u,'ijazah',u||'/ijazah-a0000000-0000-4000-8000-000000000099.pdf','22023','object in another bucket'),
    (u,'pas_foto',u||'/pas_foto-a0000000-0000-4000-8000-000000000003.jpg','22023','pas foto over 2 MiB'),
    (u,'pas_foto',u||'/pas_foto-a0000000-0000-4000-8000-000000000004.pdf','22023','pas foto PDF'),
    (u,'ijazah',u||'/ijazah-a0000000-0000-4000-8000-000000000006.pdf','22023','ijazah over 5 MiB'),
    (u,'ijazah',u||'/ijazah-a0000000-0000-4000-8000-000000000007.pdf','22023','invalid metadata size'),
    (u,'ijazah',u||'/ijazah-a0000000-0000-4000-8000-000000000008.jpg','22023','empty object'),
    (u,'ijazah',u||'/ijazah-a0000000-0000-4000-8000-000000000009.jpg','22023','extension vs MIME'),
    (u,'ijazah',u||'/ijazah-a0000000-0000-4000-8000-00000000000a.jpg','22023','absent MIME'),
    ('00000000-0000-0000-0000-000000000004','ijazah','00000000-0000-0000-0000-000000000004/ijazah-a0000000-0000-4000-8000-000000000001.jpg','42501','inactive marked enrollment'),
    ('00000000-0000-0000-0000-000000000006','ijazah','00000000-0000-0000-0000-000000000006/ijazah-a0000000-0000-4000-8000-000000000001.jpg','42501','non-bootcamp marked enrollment'),
    ('00000000-0000-0000-0000-000000000007','ijazah','00000000-0000-0000-0000-000000000007/ijazah-a0000000-0000-4000-8000-000000000001.jpg','42501','active bootcamp without marker')
  ) t(user_id,kind,path,state,label) LOOP
    BEGIN
      PERFORM public.participant_document_record_v1(bad.user_id,bad.kind,bad.path);
      RAISE EXCEPTION 'FAIL accepted %',bad.label;
    EXCEPTION WHEN OTHERS THEN
      IF SQLSTATE <> bad.state THEN RAISE; END IF;
      RAISE NOTICE 'PASS reject %',bad.label;
    END;
  END LOOP;
END $$;
-- A commits before B and the retry, as after a lost response.
\set participant '00000000-0000-0000-0000-000000000002'
\set path_a '00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000001.jpg'
\set path_b '00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000002.png'
SELECT public.participant_document_record_v1(:'participant','pas_foto',:'path_a') AS first_result \gset
SELECT public.fixture_check(public.my_bootcamp_missing_documents_v1() = ARRAY['ijazah'], 'one remaining document');
SELECT public.fixture_check(public.participant_document_record_v1(:'participant','pas_foto',:'path_b')=:'first_result'::jsonb,
 'first confirmation wins: valid B returns original timestamp');
SELECT public.fixture_check(public.participant_document_record_v1(:'participant','pas_foto',:'path_a')=:'first_result'::jsonb,
 'retry A returns original result');
SELECT public.fixture_check(:'first_result'::jsonb = jsonb_build_object('kind','pas_foto','uploaded_at',(:'first_result'::jsonb)->'uploaded_at')
 AND (:'first_result'::jsonb)->>'uploaded_at' IS NOT NULL, 'record JSON includes only kind and uploaded_at');
SELECT public.participant_document_record_v1(:'participant','ijazah',:'participant'||'/ijazah-a0000000-0000-4000-8000-000000000005.pdf');
SELECT public.fixture_check(public.bootcamp_reminder_blocked_users_v1(ARRAY[
 '00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000004',
 '00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',
 '00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000003',NULL]::uuid[])
 = ARRAY['00000000-0000-0000-0000-000000000003']::uuid[], 'reminder only includes eligible incomplete users among mixed supplied IDs');
SELECT public.fixture_check(public.bootcamp_reminder_blocked_users_v1(ARRAY['00000000-0000-0000-0000-000000000002']::uuid[])='{}'
 AND public.bootcamp_reminder_blocked_users_v1('{}')='{}', 'reminder excludes unsupplied users and accepts empty input');
SELECT public.fixture_check(NOT has_table_privilege(current_user,'public.participant_documents','SELECT')
 AND NOT has_table_privilege(current_user,'public.bootcamp_document_requirements','SELECT'),
 'service reminder has no direct SELECT on either table');
RESET ROLE;
SELECT public.fixture_check((SELECT count(*)=2 FROM public.participant_documents) AND EXISTS (
  SELECT FROM public.participant_documents WHERE kind='pas_foto' AND size_bytes=2097152 AND mime_type='image/jpeg'
    AND storage_path LIKE '%000000000001.jpg') AND EXISTS (
  SELECT FROM public.participant_documents WHERE kind='ijazah' AND size_bytes=5242880 AND mime_type='application/pdf'),
  'A remains referenced after A/B/retry A; 2 MiB photo and 5 MiB diploma recorded');
SELECT public.fixture_check((SELECT count(*)=2 FROM storage.objects WHERE bucket_id='participant-documents' AND name IN (
 '00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000001.jpg',
 '00000000-0000-0000-0000-000000000002/pas_foto-a0000000-0000-4000-8000-000000000002.png')),
 'both valid A and B remain in private storage');

SET ROLE authenticated;
SELECT public.fixture_check((SELECT count(*)=2 FROM public.participant_documents) AND public.my_bootcamp_missing_documents_v1() = '{}', 'owner sees rows and nothing missing');
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000003';
SELECT public.fixture_check((SELECT count(*)=0 FROM public.participant_documents) AND public.my_bootcamp_missing_documents_v1() = ARRAY['pas_foto','ijazah'], 'another marked user cannot see owner rows or completion');
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
SELECT public.fixture_check((SELECT count(*)=2 FROM public.participant_documents) AND public.my_bootcamp_missing_documents_v1() = '{}', 'Admin can see rows but RPC has no other-user input');
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000004';
SELECT public.fixture_check(public.my_bootcamp_missing_documents_v1() = '{}', 'inactive marked participant exempt');
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000006';
SELECT public.fixture_check(public.my_bootcamp_missing_documents_v1() = '{}', 'other-tier marked participant exempt');
SET request.jwt.claim.sub='00000000-0000-0000-0000-000000000007';
SELECT public.fixture_check(public.my_bootcamp_missing_documents_v1() = '{}', 'unmarked active bootcamp exempt');
RESET ROLE;

-- Broad Storage policies still apply to unrelated buckets; both API roles are fenced here.
DO $$
DECLARE api text; attempt text; affected int;
BEGIN
  FOREACH api IN ARRAY ARRAY['anon','authenticated'] LOOP
    EXECUTE format('SET LOCAL ROLE %I',api);
    PERFORM public.fixture_check((SELECT count(*) FROM storage.objects)=2 AND (SELECT count(*) FROM storage.buckets)=1
      AND NOT EXISTS (SELECT FROM storage.objects WHERE bucket_id='participant-documents')
      AND NOT EXISTS (SELECT FROM storage.buckets WHERE id='participant-documents'), api||' cannot read protected Storage rows');
    FOREACH attempt IN ARRAY ARRAY[
      'insert into public.participant_documents (user_id,kind,storage_path) values (''00000000-0000-0000-0000-000000000007'',''ijazah'',''no'')',
      'update public.participant_documents set storage_path=''no''',
      'delete from public.participant_documents',
      'select public.participant_document_record_v1(null,null,null)',
      'select public.bootcamp_reminder_blocked_users_v1(''{}'')',
      'insert into storage.objects (bucket_id,name) values (''participant-documents'',''intruder'')',
      'update storage.objects set bucket_id=''participant-documents'' where bucket_id=''other-private''',
      'update storage.buckets set name=''participant-documents'' where id=''other-private'''
    ] LOOP
      BEGIN
        EXECUTE attempt;
        RAISE EXCEPTION 'FAIL % permitted: %',api,attempt;
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END LOOP;
    FOREACH attempt IN ARRAY ARRAY[
      'update storage.objects set metadata=null where bucket_id=''participant-documents''',
      'delete from storage.objects where bucket_id=''participant-documents''',
      'update storage.buckets set public=true where id=''participant-documents''',
      'delete from storage.buckets where id=''participant-documents'''
    ] LOOP
      EXECUTE attempt;
      GET DIAGNOSTICS affected = ROW_COUNT;
      PERFORM public.fixture_check(affected=0,api||' has no protected update/delete target');
    END LOOP;
    PERFORM public.fixture_check(true,api||' table writes, Storage insertion/moves and record RPC denied');
    RESET ROLE;
  END LOOP;
END $$;
