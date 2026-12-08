CREATE FUNCTION public.fixture_check(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', label; END IF; END $$;
CREATE FUNCTION public.fixture_reject(stmt text, want text, fragment text DEFAULT '') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = want AND strpos(SQLERRM, fragment) > 0 THEN RETURN; END IF;
    RAISE;
  END;
  RAISE EXCEPTION 'Unexpected success: %', stmt;
END $$;
SELECT fixture_check(to_regclass('public.registration_forms') IS NOT NULL, 'Task 1 schema exists');

CREATE FUNCTION public.fixture_answers(slug text, email text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_object_agg(q.id, CASE q.system_key WHEN 'full_name' THEN 'Nama Uji' WHEN 'email' THEN $2
   WHEN 'phone' THEN '081234567890' WHEN 'domicile' THEN 'Jakarta' WHEN 'current_status' THEN 'Umum' END)
 FROM registration_form_questions q JOIN registration_forms f ON f.id=q.form_id
 WHERE f.slug=$1 AND q.system_key IN ('full_name','email','phone','domicile','current_status')
$$;
CREATE FUNCTION public.fixture_question(slug text, key text) RETURNS uuid LANGUAGE sql AS $$
 SELECT q.id FROM registration_form_questions q JOIN registration_forms f ON f.id=q.form_id
 WHERE f.slug=$1 AND q.system_key=$2
$$;
CREATE TABLE public.fixture_values (k text PRIMARY KEY, v jsonb);
GRANT ALL ON public.fixture_values TO service_role;
SET role service_role;
SELECT fixture_reject($$ SELECT create_registration_form_v1('00000000-0000-0000-0000-000000000002','denied','No') $$,'42501');
SELECT create_registration_form_v1('00000000-0000-0000-0000-000000000001',s,'Form Uji') FROM unnest(ARRAY['main-form','race-form','quota-form','replay-form','limit-form']) s;
SELECT fixture_check((SELECT count(*)=8 FROM registration_form_questions q JOIN registration_forms f ON f.id=q.form_id WHERE f.slug='main-form'), '8 system questions');
SELECT fixture_check(get_public_registration_form_v1('missing') IS NULL AND get_public_registration_form_v1('main-form') = '{"is_open":false}', 'closed DTO reveals no definition');
SELECT fixture_reject($$ SELECT start_registration_draft_v1('main-form',1,repeat('1',64),repeat('9',64)) $$,'P0001','inactive_form');
SELECT set_registration_form_open_v1('00000000-0000-0000-0000-000000000001',id,1,true) FROM registration_forms;
SELECT fixture_check(jsonb_array_length(get_public_registration_form_v1('main-form')->'questions')=8 AND NOT (get_public_registration_form_v1('main-form') ? 'created_by'), 'open DTO contains no creator');
INSERT INTO fixture_values VALUES ('definition',get_public_registration_form_v1('main-form'));
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,2,
    (SELECT v-'questions' || jsonb_build_object('title','Not committed','is_open',false,'questions','[]'::jsonb) FROM fixture_values WHERE k='definition'))
    FROM registration_forms WHERE slug='main-form' $$,'P0001','invalid_system_questions');
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,2,
    (SELECT v || jsonb_build_object('questions', (v->'questions') || (SELECT jsonb_agg(jsonb_build_object('id',gen_random_uuid(),
      'section_id',v->'sections'->0->>'id','position',i+20,'type','file','label','Dokumen Uji','required',true,'options','[]'::jsonb))
      FROM generate_series(1,9) i)) FROM fixture_values WHERE k='definition')) FROM registration_forms WHERE slug='main-form' $$,
    'P0001','invalid_definition');
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,2,
    (SELECT v || jsonb_build_object('questions', (v->'questions') || jsonb_build_array((v->'questions'->0)||jsonb_build_object('id',gen_random_uuid())))
    FROM fixture_values WHERE k='definition')) FROM registration_forms WHERE slug='main-form' $$,'23505');
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,2,
    (SELECT v || jsonb_build_object('questions', (v->'questions') || jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),
      'section_id',v->'sections'->0->>'id','position',20,'type','dropdown','label','Pilihan Uji','required',false,'options',jsonb_build_array(chr(9)))))
      FROM fixture_values WHERE k='definition')) FROM registration_forms WHERE slug='main-form' $$,'P0001','invalid_options');
SELECT fixture_check((SELECT title='Form Uji' AND is_open AND definition_version=2 FROM registration_forms WHERE slug='main-form'), 'invalid editor change rolls back title, status and version');
WITH src AS (SELECT get_public_registration_form_v1('limit-form') AS v),
 payload AS (SELECT v || jsonb_build_object('questions',(v->'questions') || (SELECT jsonb_agg(jsonb_build_object('id',gen_random_uuid(),
   'section_id',v->'sections'->0->>'id','position',i+20,'type','file','label','Dokumen Uji','required',i<>9,'options','[]'::jsonb,
   'archived_at',CASE WHEN i=10 THEN 'marker' END)) FROM generate_series(1,10) i)) AS v FROM src)
SELECT fixture_check(save_registration_form_v1('00000000-0000-0000-0000-000000000001',(v->>'id')::uuid,2,v)->>'definition_version'='3',
 'allows eight required plus optional and archived file questions') FROM payload;
WITH src AS (SELECT get_public_registration_form_v1('limit-form') AS v)
SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',(v->>'id')::uuid,3,
  v || jsonb_build_object('questions',(SELECT jsonb_agg(q) FROM jsonb_array_elements(v->'questions') q WHERE (q->>'position')::int<>21))) FROM src;
SELECT fixture_check((SELECT count(*)=1 FROM registration_form_questions q JOIN registration_forms f ON f.id=q.form_id
  WHERE f.slug='limit-form' AND q.position=21 AND q.archived_at IS NOT NULL), 'omitted question is retained and archived');
SELECT fixture_reject($$ SELECT set_registration_form_open_v1('00000000-0000-0000-0000-000000000001',id,1,false) FROM registration_forms WHERE slug='main-form' $$,'P0001','stale_definition');
SELECT start_registration_draft_v1('main-form',2,repeat(h,64),repeat('9',64)) FROM unnest(ARRAY['1','2','3','4','5']) h;
SELECT start_registration_draft_v1(s,2,repeat(h,64),repeat('9',64)) FROM (VALUES('race-form','a'),('replay-form','d')) t(s,h);
SELECT fixture_reject($$ SELECT prepare_registration_upload_v1('main-form',repeat('1',64),repeat('9',64),fixture_question('race-form','pas_foto'),'image/png',10) $$,'P0001','invalid_file');
SELECT fixture_reject($$ SELECT prepare_registration_upload_v1('main-form',repeat('1',64),repeat('9',64),fixture_question('main-form','pas_foto'),'application/pdf',10) $$,'P0001','invalid_file');
SELECT fixture_reject($$ SELECT prepare_registration_upload_v1('main-form',repeat('1',64),repeat('9',64),fixture_question('main-form','pas_foto'),'image/png',2097153) $$,'P0001','invalid_file');
INSERT INTO fixture_values SELECT h,prepare_registration_upload_v1(s,repeat(h,64),repeat('9',64),fixture_question(s,'pas_foto'),'image/png',10)
 FROM (VALUES('main-form','1'),('main-form','2'),('main-form','3'),('replay-form','d')) t(s,h);
SELECT fixture_check((SELECT count(*)=1 AND min(size_bytes)=10 AND min(mime_type)='image/png' FROM
 get_registration_uploads_v1('main-form',repeat('2',64),repeat('9',64),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='2')])),
 'scoped verification returns canonical metadata');
DO $$ BEGIN
 FOR i IN 1..6 LOOP
   PERFORM * FROM get_registration_uploads_v1('main-form',repeat('4',64),repeat('9',64),'{}');
 END LOOP;
END $$;
SELECT fixture_reject($$ SELECT * FROM get_registration_uploads_v1('main-form',repeat('4',64),repeat('9',64),'{}') $$,'P0001','rate_limited');
SELECT fixture_reject($$ SELECT get_registration_uploads_v1('main-form',repeat('4',64),repeat('9',64),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='1')]) $$,'P0001','invalid_upload');
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('4',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='d')]) $$,'P0001','invalid_upload');
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('2',64),repeat('9',64),'{}','{}') $$,'P0001','invalid_answers');
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('1',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='1')]) $$,'P0001','invalid_upload');
SELECT fixture_check((SELECT count(*)=0 FROM registration_responses), 'failed submit is atomic');
RESET ROLE;
INSERT INTO storage.objects(bucket_id,name,metadata)
 SELECT 'registration-files',v->>'storage_path',jsonb_build_object('size',CASE WHEN k='1' THEN 9 ELSE 10 END,'mimetype','image/png') FROM fixture_values WHERE k IN ('1','2','3','d');
UPDATE registration_upload_grants SET expires_at=clock_timestamp()-interval '4 hours' WHERE id=(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='3');
CREATE FUNCTION public.fixture_reject_link() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected_link_failure'; END $$;
CREATE TRIGGER fixture_reject_link BEFORE INSERT ON public.registration_response_files FOR EACH ROW EXECUTE FUNCTION public.fixture_reject_link();
SET role service_role;
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('2',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='2')]) $$,'P0001','injected_link_failure');
SELECT fixture_check((SELECT count(*)=0 FROM registration_responses),'post-insert link failure rolls back response');
RESET ROLE;
DROP TRIGGER fixture_reject_link ON public.registration_response_files;
SET role service_role;
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('1',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='1')]) $$,'P0001','invalid_upload');
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('3',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='3')]) $$,'P0001','invalid_upload');
SELECT fixture_check((SELECT count(*)=0 FROM registration_responses), 'bad/expired file never creates response');
SELECT fixture_check(submit_registration_v1('main-form',2,repeat('2',64),repeat('9',64),fixture_answers('main-form',' TESTING@EXAMPLE.INVALID '),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='2')])->>'status'='submitted','valid response plus file committed');
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('2',64),repeat('9',64),fixture_answers('main-form','replay@example.invalid'),'{}') $$,'P0001','inactive_draft');
SELECT fixture_check(submit_registration_v1('main-form',2,repeat('5',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),'{}')->>'status'='duplicate','normalized duplicate');
SELECT start_registration_draft_v1('main-form',2,repeat('6',64),repeat('8',64));
SELECT fixture_check(submit_registration_v1('main-form',2,repeat('6',64),repeat('8',64),fixture_answers('main-form', E' \tTeStInG@Example.Invalid \n'),'{}')->>'status'='email_rate_limited','email quota shared across sources and normalized variants');
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('6',64),repeat('8',64),fixture_answers('main-form','testing@example.invalid'),'{}') $$,'P0001','inactive_draft');
RESET ROLE;
SELECT fixture_check((SELECT count(*)=1 AND bool_and(subject ~ '^[a-f0-9]{64}$' AND subject <> encode(sha256(convert_to('testing@example.invalid','UTF8')),'hex'))
 FROM registration_rate_limits WHERE scope='submit_email'), 'email quota stores only a keyed digest');
UPDATE registration_rate_limits SET expires_at=clock_timestamp()-interval '1 second' WHERE scope='submit_email';
INSERT INTO registration_rate_limits(form_id,scope,subject,attempts,expires_at)
 SELECT id,'submit_source',repeat('7',64),20,clock_timestamp()+interval '1 minute' FROM registration_forms WHERE slug='main-form';
SET ROLE service_role;
SELECT fixture_reject('SELECT * FROM registration_rate_key','42501');
SELECT start_registration_draft_v1('main-form',2,repeat('ab',32),repeat('7',64));
SELECT fixture_check(submit_registration_v1('main-form',2,repeat('ab',32),repeat('7',64),fixture_answers('main-form','testing@example.invalid'),'{}')->>'status'='rate_limited','source quota reports a distinct status');
SELECT start_registration_draft_v1('main-form',2,repeat('0',64),repeat('8',64));
SELECT fixture_check(submit_registration_v1('main-form',2,repeat('0',64),repeat('8',64),fixture_answers('main-form','testing@example.invalid'),'{}')->>'status'='duplicate','email window resets');
SELECT fixture_check((SELECT count(*)=1 FROM registration_response_files) AND (SELECT count(*)=1 FROM registration_responses),'exactly one response and file');
SELECT fixture_reject($$ SELECT set_registration_response_status_v1('00000000-0000-0000-0000-000000000001',form_id,ARRAY[id],'didaftarkan') FROM registration_responses $$,'P0001','invalid_status');
SELECT set_registration_response_status_v1('00000000-0000-0000-0000-000000000001',form_id,ARRAY[id],'diterima') FROM registration_responses;
SELECT fixture_check((SELECT status='diterima' FROM registration_responses),'allowed status saved');
SELECT fixture_check((SELECT array_agg(id) FROM list_registration_orphans_v1(20))=ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='3')],'cleanup lists only expired unattached grant');
SELECT fixture_check(finalize_registration_orphans_v1(ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='3')])=0,'cannot prune before Storage removal');
RESET ROLE;
DELETE FROM storage.objects WHERE bucket_id='registration-files' AND name=(SELECT v->>'storage_path' FROM fixture_values WHERE k='3');
SET role service_role;
SELECT fixture_check(finalize_registration_orphans_v1(ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='3')])=1,'prunes deleted orphan');
SELECT set_registration_form_open_v1('00000000-0000-0000-0000-000000000001',id,2,false) FROM registration_forms WHERE slug='main-form';
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',2,repeat('4',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),'{}') $$,'P0001','inactive_form');
SELECT set_registration_form_open_v1('00000000-0000-0000-0000-000000000001',id,3,true) FROM registration_forms WHERE slug='main-form';
SELECT fixture_reject($$ SELECT submit_registration_v1('main-form',4,repeat('4',64),repeat('9',64),fixture_answers('main-form','testing@example.invalid'),'{}') $$,'P0001','inactive_draft');
SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,4,
 (SELECT v || jsonb_build_object('questions', (SELECT jsonb_agg(CASE WHEN q->>'system_key'='full_name' THEN q || '{"label":"Nama Baru"}' ELSE q END) FROM jsonb_array_elements(v->'questions') AS q)) FROM fixture_values WHERE k='definition'))
 FROM registration_forms WHERE slug='main-form';
SELECT fixture_check((SELECT definition_snapshot->>'definition_version'='2' AND definition_snapshot->'questions' @> '[{"label":"Nama Lengkap"}]' FROM registration_responses),'snapshot preserves old version and labels');
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,5,
    get_public_registration_form_v1('main-form')-'is_open') FROM registration_forms WHERE slug='main-form' $$,'P0001','invalid_definition');
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,5,
    get_public_registration_form_v1('main-form')||'{"title":"Bad title","is_open":"false"}') FROM registration_forms WHERE slug='main-form' $$,'P0001','invalid_definition');
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,5,
    get_public_registration_form_v1('main-form')||'{"title":"Bad title","is_open":null}') FROM registration_forms WHERE slug='main-form' $$,'P0001','invalid_definition');
SELECT fixture_reject($$ SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,4,
    get_public_registration_form_v1('main-form')||'{"title":"Stale title","is_open":false}') FROM registration_forms WHERE slug='main-form' $$,'P0001','stale_definition');
SELECT fixture_check((SELECT title='Form Uji' AND is_open AND definition_version=5 FROM registration_forms WHERE slug='main-form'), 'invalid and stale edit do not change definition or status');
SELECT fixture_check((SELECT save_registration_form_v1('00000000-0000-0000-0000-000000000001',id,4,
    get_public_registration_form_v1('limit-form')||'{"title":"Judul tertutup","is_open":false}') @> '{"is_open":false,"definition_version":5}'
    FROM registration_forms WHERE slug='limit-form'), 'one editor save returns authoritative status and advances once');
SELECT fixture_check((SELECT title='Judul tertutup' AND NOT is_open AND definition_version=5 FROM registration_forms WHERE slug='limit-form'), 'editor save persists title and close together');
SELECT fixture_reject($$ SELECT start_registration_draft_v1('main-form',4,repeat('e',64),repeat('9',64)) $$,'P0001','stale_definition');
SELECT start_registration_draft_v1('main-form',5,repeat('e',64),repeat('9',64));
SELECT fixture_reject($$ SELECT prepare_registration_upload_v1('main-form',repeat('e',64),repeat('8',64),fixture_question('main-form','ijazah'),'application/pdf',10) $$,'P0001','inactive_draft');
SELECT fixture_check(bool_and(x->>'status'='created'),'four 5 MiB grants allowed') FROM (SELECT prepare_registration_upload_v1('main-form',repeat('e',64),repeat('9',64),fixture_question('main-form','ijazah'),'application/pdf',5242880) AS x FROM generate_series(1,4)) a;
SELECT fixture_check(prepare_registration_upload_v1('main-form',repeat('e',64),repeat('9',64),fixture_question('main-form','ijazah'),'application/pdf',1)->>'status'='draft_limit','total issue cap 20 MiB');
SELECT start_registration_draft_v1('main-form',5,repeat('f',64),repeat('9',64));
SELECT fixture_check(bool_and(x->>'status'='created'),'eight grants allowed') FROM (SELECT prepare_registration_upload_v1('main-form',repeat('f',64),repeat('9',64),fixture_question('main-form','ijazah'),'application/pdf',1) AS x FROM generate_series(1,8)) a;
SELECT fixture_check(prepare_registration_upload_v1('main-form',repeat('f',64),repeat('9',64),fixture_question('main-form','ijazah'),'application/pdf',1)->>'status'='rate_limited','per-draft issuance rate cap');
RESET ROLE;
UPDATE registration_submission_drafts SET expires_at=clock_timestamp()-interval '1 second' WHERE token_hash=repeat('4',64);
SET ROLE service_role;
SELECT fixture_check((prune_registration_metadata_v1(100)->>'draft_rows')::int=1,'prune only expired grant-free draft');
SELECT fixture_reject($$ SELECT prepare_registration_upload_v1('main-form',repeat('4',64),repeat('9',64),fixture_question('main-form','ijazah'),'application/pdf',1) $$,'P0001','inactive_draft');
RESET ROLE;

-- Logged-out + real API role with four deterministic identity claims.
SET role anon;
SELECT fixture_reject('SELECT * FROM registration_responses','42501');
SELECT fixture_reject($$ SELECT get_public_registration_form_v1('main-form') $$,'42501');
SELECT fixture_reject($$ INSERT INTO storage.objects(bucket_id,name) VALUES ('registration-files','blocked') $$,'42501');
SELECT fixture_check((SELECT count(*)=0 FROM storage.objects WHERE bucket_id IN ('registration-files','registration-headers')),'anonymous storage read blocked');
RESET ROLE;
SET role authenticated;
DO $$ DECLARE n text; t text; BEGIN
 FOREACH n IN ARRAY ARRAY['2','3','4','5'] LOOP
   PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000'||n,false);
   FOREACH t IN ARRAY ARRAY['registration_forms','registration_form_sections','registration_form_questions','registration_responses','registration_response_files'] LOOP
     EXECUTE format('SELECT fixture_check((SELECT count(*)=0 FROM %I),%L)', t, 'non-admin SELECT: '||t);
     PERFORM fixture_reject(format('INSERT INTO %I DEFAULT VALUES',t),'42501');
     PERFORM fixture_reject(format('UPDATE %I SET id=id',t),'42501');
     PERFORM fixture_reject(format('DELETE FROM %I',t),'42501');
   END LOOP;
 END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
SELECT fixture_check((SELECT count(*)=1 FROM registration_responses) AND (SELECT count(*)=1 FROM registration_response_files),'Admin can read responses and links');
SELECT fixture_reject('SELECT * FROM registration_upload_grants','42501');
SELECT fixture_reject('UPDATE registration_responses SET status=''ditolak''','42501');
SELECT fixture_reject('TRUNCATE registration_rate_limits','42501');
SELECT fixture_reject($$ SELECT create_registration_form_v1('00000000-0000-0000-0000-000000000001','blocked','Blocked') $$,'42501');
SELECT fixture_check((SELECT count(*)=0 FROM storage.objects WHERE bucket_id IN ('registration-files','registration-headers')),'Admin session direct Storage reads blocked');
SELECT fixture_reject($$ UPDATE storage.buckets SET id='registration-headers', public=true WHERE id='other-private' $$,'42501');
SELECT fixture_check((SELECT count(*)=0 FROM storage.buckets WHERE id IN ('registration-files','registration-headers')),'cannot see protected bucket rows directly');
SELECT fixture_reject($$ UPDATE storage.objects SET bucket_id='registration-files' WHERE bucket_id='other-private' $$,'42501');
SELECT fixture_reject($$ UPDATE storage.objects SET bucket_id='registration-headers' WHERE bucket_id='other-private' $$,'42501');
WITH d AS (DELETE FROM storage.objects WHERE bucket_id='registration-files' RETURNING id) SELECT fixture_check(count(*)=0,'direct protected Storage delete blocked') FROM d;
SELECT fixture_check((SELECT count(*)=1 FROM storage.objects WHERE bucket_id='other-private'),'existing permissive storage behavior preserved');
RESET ROLE;

-- Keep just the attached file before running rollback guard and races.
DELETE FROM storage.objects WHERE bucket_id='registration-files' AND name IN (SELECT v->>'storage_path' FROM fixture_values WHERE k IN ('1','d'));
UPDATE registration_rate_limits SET attempts=29, expires_at=clock_timestamp()+interval '5 minutes'
 WHERE form_id=(SELECT id FROM registration_forms WHERE slug='quota-form') AND scope='draft_source';
SET role service_role;
SELECT start_registration_draft_v1('quota-form',2,repeat('7',64),repeat('8',64));
RESET ROLE;
UPDATE registration_rate_limits SET attempts=29, expires_at=clock_timestamp()+interval '5 minutes'
 WHERE form_id=(SELECT id FROM registration_forms WHERE slug='quota-form') AND scope='draft_source';
CREATE FUNCTION public.fixture_submit_race() RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
 RETURN submit_registration_v1('replay-form',2,repeat('d',64),repeat('9',64),fixture_answers('replay-form','race@example.invalid'),ARRAY[(SELECT (v->>'id')::uuid FROM fixture_values WHERE k='d')]);
END $$;
CREATE FUNCTION public.fixture_restore_race_file() RETURNS void LANGUAGE sql AS $$
 INSERT INTO storage.objects(bucket_id,name,metadata) SELECT 'registration-files',v->>'storage_path','{"size":10,"mimetype":"image/png"}' FROM fixture_values WHERE k='d'
$$;
\echo 'PASS: sequential editor, submission, response status, cleanup and ACL cases'
