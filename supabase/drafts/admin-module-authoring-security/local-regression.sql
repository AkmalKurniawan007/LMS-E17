-- LOCAL DUMMY ONLY. All authoring data rolls back.
BEGIN;
CREATE FUNCTION pg_temp.expect_error(sql text,code text,fragment text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text; msg text;
BEGIN
  BEGIN EXECUTE sql;
  EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS got=RETURNED_SQLSTATE,msg=MESSAGE_TEXT; END;
  IF got IS DISTINCT FROM code OR (fragment IS NOT NULL AND position(fragment IN msg)=0) THEN
    RAISE EXCEPTION 'Expected % / %, got % / % for %',code,fragment,got,msg,sql;
  END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',true);
-- RED on baseline: no admin API exists; after patch this succeeds under actual ACL/FORCE RLS.
SELECT public.admin_list_course_modules_v1('11111111-1111-4111-a111-111111111111');
DO $$
DECLARE p uuid:='11111111-1111-4111-a111-111111111111'; other uuid:='22222222-2222-4222-a222-222222222222'; m uuid; l uuid; m2 uuid; r jsonb; uid text; q text; n int;
BEGIN
 r:=public.admin_save_course_module_v1(p,NULL,' Module ', ' description ',150000,0,false); m:=(r->>'id')::uuid;
 IF r->>'title'<>'Module' OR (r->>'price_idr')::bigint<>150000 THEN RAISE EXCEPTION 'Bad module receipt'; END IF;
 r:=public.admin_save_course_module_lesson_v1(p,m,NULL,' Lesson ',NULL,'https://private.example.test/video',0,false); l:=(r->>'id')::uuid;
 IF r->>'module_id'<>m::text OR r->>'video_url'<>'https://private.example.test/video' THEN RAISE EXCEPTION 'Bad lesson receipt'; END IF;
 PERFORM pg_temp.expect_error(format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,%L,%L,NULL,NULL,0,true)',p,m,l,'Lesson'),'P0001','Cannot publish lesson under unpublished');
 PERFORM public.admin_save_course_module_v1(p,m,'Edited module',NULL,150000,0,true);
 PERFORM public.admin_save_course_module_lesson_v1(p,m,l,'Edited lesson',NULL,'http://private.example.test/new',0,true);
 r:=public.admin_list_course_modules_v1(p);
 IF jsonb_array_length(r)<>1 OR r->0->'lessons'->0->>'id'<>l::text OR (r->0->>'is_published')::boolean<>true THEN RAISE EXCEPTION 'List lifecycle failed'; END IF;
 -- Duplicate sort, validation bounds, scope, and null IDs independently of JS.
 PERFORM pg_temp.expect_error(format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,150000,0,false)',p,'Duplicate'),'23505','duplikat');
 PERFORM pg_temp.expect_error(format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,NULL,0,false)',p,m,'Duplicate'),'23505','duplikat');
 FOREACH q IN ARRAY ARRAY[
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,0,5,false)',p,'Bad'),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1000000001,5,false)',p,'Bad'),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1,5,false)',p,''),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1,5,false)',p,E'\t\n '),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1,5,false)',p,repeat('x',256)),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1,5,false)',p,repeat(chr(128512),128)),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,%L,1,5,false)',p,'Bad',repeat(chr(128512),2501)),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,%L,1,5,false)',p,'Bad',repeat('x',5001)),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1,-1,false)',p,'Bad'),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1,1000001,false)',p,'Bad'),
  format('SELECT public.admin_save_course_module_v1(%L,NULL,%L,NULL,1,5,NULL)',p,'Bad'),
  'SELECT public.admin_save_course_module_v1(NULL,NULL,''Bad'',NULL,1,5,false)'
 ] LOOP PERFORM pg_temp.expect_error(q,'22023'); END LOOP;
 FOREACH q IN ARRAY ARRAY['javascript:alert(1)','data:text/plain,hello','https://user:pass@example.test/x','https://example.test@evil.test','https:///missing','https://','https://white space.test','https://example.test/'||repeat('x',2048),'https://example.test\evil','https://[bad]','https://[abcd]','https://example.test:abc','https://example.test:65536','https://999.999.999.999/video','https://example.123/video','https://099.1.1.1/video','https://0x100000000/video'] LOOP
  PERFORM pg_temp.expect_error(format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,%L,3,false)',p,m,'Bad',q),'22023');
 END LOOP;
 FOREACH q IN ARRAY ARRAY[
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,NULL,1,false)',p,m,repeat('x',256)),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,NULL,1,false)',p,m,repeat(chr(128512),128)),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,%L,NULL,1,false)',p,m,'Bad',repeat(chr(128512),2501)),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,%L,1,false)',p,m,'Bad','https://example.test/'||repeat(chr(128512),1015)),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,NULL,NULL,NULL,1,false)',p,m),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,NULL,1,false)',p,m,E'\t\n '),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,%L,NULL,1,false)',p,m,'Bad',repeat('x',5001)),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,NULL,1000001,false)',p,m,'Bad'),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,NULL,1,NULL)',p,m,'Bad'),
  format('SELECT public.admin_save_course_module_lesson_v1(%L,NULL,NULL,%L,NULL,NULL,1,false)',p,'Bad')
 ] LOOP PERFORM pg_temp.expect_error(q,'22023'); END LOOP;
 -- Boundary values and normalization are accepted, not merely rejected above max.
 r:=public.admin_save_course_module_v1(p,NULL,repeat('x',255),repeat('d',5000),1000000000,1000000,true);
 PERFORM public.admin_save_course_module_lesson_v1(p,(r->>'id')::uuid,NULL,repeat('l',255),repeat('d',5000),'https://[::1]:65535/video',1000000,true);
 PERFORM public.admin_save_course_module_lesson_v1(p,(r->>'id')::uuid,NULL,'Query is not credentials',NULL,'https://example.test?email=a@b',999999,true);
 PERFORM public.admin_save_course_module_lesson_v1(p,(r->>'id')::uuid,NULL,repeat(chr(128512),127),repeat(chr(128512),2500),'https://127.0.0.1/video',999998,true);
 PERFORM public.admin_save_course_module_v1(p,(r->>'id')::uuid,'Boundary',NULL,1,1000000,false);
 PERFORM pg_temp.expect_error(format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,NULL,%L,NULL,NULL,1,false)',other,m,'Wrong'),'P0002');
 PERFORM pg_temp.expect_error(format('SELECT public.admin_save_course_module_v1(%L,%L,%L,NULL,1,0,false)',other,m,'Wrong'),'P0002');
 r:=public.admin_save_course_module_v1(p,NULL,'Second',NULL,1,1,false); m2:=(r->>'id')::uuid;
 PERFORM pg_temp.expect_error(format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,%L,%L,NULL,NULL,1,false)',p,m2,l,'Wrong'),'P0002');
 PERFORM pg_temp.expect_error(format('SELECT public.admin_archive_course_module_lesson_v1(%L,%L,%L)',p,m2,l),'P0002');
 PERFORM pg_temp.expect_error(format('SELECT public.admin_archive_course_module_v1(%L,%L)',other,m),'P0002');
 -- Even admin JWT cannot mutate tables or directly read private video.
 PERFORM pg_temp.expect_error(format('INSERT INTO public.course_modules(program_id,title,price_idr) VALUES(%L,%L,150000)',p,'Direct'),'42501');
 PERFORM pg_temp.expect_error(format('UPDATE public.course_modules SET title=%L WHERE id=%L','Direct',m),'42501');
 PERFORM pg_temp.expect_error(format('INSERT INTO public.course_module_lessons(program_id,module_id,title) VALUES(%L,%L,%L)',p,m,'Direct'),'42501');
 PERFORM pg_temp.expect_error(format('UPDATE public.course_module_lessons SET title=%L WHERE id=%L','Direct',l),'42501');
 PERFORM pg_temp.expect_error('SELECT video_url FROM public.course_module_lessons','42501');
 PERFORM pg_temp.expect_error('DELETE FROM public.course_modules','42501');
 -- Hostile search path cannot hijack fully qualified tables/helpers.
 PERFORM set_config('search_path','pg_temp,public',true);
 CREATE TEMP TABLE course_modules(id uuid,title text);
 PERFORM public.admin_list_course_modules_v1(p);
 r:=public.admin_archive_course_module_lesson_v1(p,m,l);
 IF (r->>'is_published')::boolean<>false THEN RAISE EXCEPTION 'Lesson archive failed'; END IF;
 r:=public.admin_archive_course_module_v1(p,m);
 IF (r->>'is_published')::boolean<>false THEN RAISE EXCEPTION 'Module archive failed'; END IF;
 r:=public.admin_list_course_modules_v1(p);
 IF jsonb_array_length(r)<>3 OR jsonb_array_length(r->0->'lessons')<>1 THEN RAISE EXCEPTION 'Archive deleted history'; END IF;
 -- Every operation must guard before payload/resource lookup, including unknown and empty JWT.
 FOREACH uid IN ARRAY ARRAY['','bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb','cccccccc-cccc-4ccc-accc-cccccccccccc','dddddddd-dddd-4ddd-addd-dddddddddddd','eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee'] LOOP
  PERFORM set_config('request.jwt.claim.sub',uid,true);
  PERFORM pg_temp.expect_error('SELECT public.admin_list_course_modules_v1(NULL)','42501','Admin authorization');
  PERFORM pg_temp.expect_error('SELECT public.admin_save_course_module_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL)','42501','Admin authorization');
  PERFORM pg_temp.expect_error('SELECT public.admin_archive_course_module_v1(NULL,NULL)','42501','Admin authorization');
  PERFORM pg_temp.expect_error('SELECT public.admin_save_course_module_lesson_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)','42501','Admin authorization');
  PERFORM pg_temp.expect_error('SELECT public.admin_archive_course_module_lesson_v1(NULL,NULL,NULL)','42501','Admin authorization');
  PERFORM pg_temp.expect_error('SELECT video_url FROM public.course_module_lessons','42501');
 END LOOP;
END $$;
RESET ROLE;
-- anon/service have no execution privilege, even with spoofed admin subject.
SET ROLE anon;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',true);
SELECT pg_temp.expect_error('SELECT public.admin_list_course_modules_v1(NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_save_course_module_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_archive_course_module_v1(NULL,NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_save_course_module_lesson_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_archive_course_module_lesson_v1(NULL,NULL,NULL)','42501','permission denied');
RESET ROLE;
SET ROLE service_role;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT pg_temp.expect_error('SELECT public.admin_list_course_modules_v1(NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_save_course_module_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_archive_course_module_v1(NULL,NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_save_course_module_lesson_v1(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)','42501','permission denied');
SELECT pg_temp.expect_error('SELECT public.admin_archive_course_module_lesson_v1(NULL,NULL,NULL)','42501','permission denied');
SELECT pg_temp.expect_error('UPDATE public.course_modules SET title=''Forbidden''','42501');
RESET ROLE;
ROLLBACK;
SELECT 'ADMIN_MODULE_REGRESSION_OK' AS result;
