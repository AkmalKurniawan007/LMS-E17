DO $$ BEGIN
  IF current_database() <> 'e17_module_authoring' OR current_user <> 'postgres'
    OR current_setting('unix_socket_directories') <> '/fixture' OR current_setting('listen_addresses') <> '' THEN
    RAISE EXCEPTION 'Refusing: networkless disposable curriculum-module fixture required';
  END IF;
END $$;
BEGIN;
CREATE FUNCTION pg_temp.assert(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',label; END IF; END $$;
CREATE FUNCTION pg_temp.expect_link_error(stmt text, code text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=code THEN RETURN; END IF; RAISE; END;
  RAISE EXCEPTION 'Expected % for %',code,stmt;
END $$;
SELECT '11111111-1111-4111-a111-111111111111' AS program, '22222222-2222-4222-a222-222222222222' AS foreign_program,
  '33333333-3333-4333-a333-333333333333' AS source_id, '44444444-4444-4444-a444-444444444444' AS m1,
  '55555555-5555-4555-a555-555555555555' AS m2, '66666666-6666-4666-a666-666666666666' AS draft_module,
  '77777777-7777-4777-a777-777777777777' AS foreign_module, '88888888-8888-4888-a888-888888888888' AS manual_id \gset
INSERT INTO public.marketing_program_curriculum(id,program_id,title,video_url,preview_video_url)
VALUES (:'source_id',:'program','Full session','https://video.example/full','https://video.example/preview');
INSERT INTO public.course_modules(id,program_id,title,price_idr,sort_order,is_published) VALUES
  (:'m1',:'program','A',100,1,true),(:'m2',:'program','B',100,2,true),(:'draft_module',:'program','C',100,3,false),(:'foreign_module',:'foreign_program','F',100,1,true);
INSERT INTO public.course_module_lessons(id,module_id,program_id,title,video_url,sort_order,is_published)
VALUES (:'manual_id',:'m1',:'program','Manual','https://video.example/manual',7,true);
SELECT format('SELECT public.admin_set_curriculum_module_v1(%L,%L,%L,null,null,null,null,true,false)', :'program', :'source_id', :'m1') AS attach \gset
SET LOCAL ROLE anon;
SELECT pg_temp.assert(NOT has_column_privilege(current_user,'public.course_module_lessons','curriculum_source_id','SELECT'), 'anon sees source ref');
SELECT pg_temp.expect_link_error(:'attach','42501');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-accc-cccccccccccc',true);
SELECT pg_temp.expect_link_error(:'attach','42501');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',true);
SELECT pg_temp.expect_link_error(format('SELECT public.admin_set_curriculum_module_v1(%L,%L,%L,null,null,null,null,true,false)', :'program', :'source_id', :'foreign_module'),'P0002');
:attach \gset attached_
SELECT public.admin_list_course_modules_v1(:'program')->0->'lessons'->1->>'curriculum_source_id' AS listed \gset
SELECT pg_temp.assert(:'listed'=:'source_id','Admin list did not include reference');
SELECT public.admin_set_curriculum_module_v1(:'program', :'source_id', :'m1',
  (:'attached_admin_set_curriculum_module_v1'::jsonb#>>'{placement,id}')::uuid, :'m1', false,
  (:'attached_admin_set_curriculum_module_v1'::jsonb#>>'{placement,updated_at}')::timestamptz, true, false) AS repeat \gset
SELECT pg_temp.assert(:'repeat'::jsonb=:'attached_admin_set_curriculum_module_v1'::jsonb,'Same-module save not idempotent');
SELECT :'repeat'::jsonb#>>'{placement,id}' AS lesson_id, :'repeat'::jsonb#>>'{placement,updated_at}' AS stamp \gset
SELECT pg_temp.assert(NOT (:'repeat'::jsonb#>>'{placement,is_published}')::boolean,'New link automatically published');
RESET ROLE;
SELECT pg_temp.assert((SELECT sort_order=8 AND video_url IS NULL FROM public.course_module_lessons WHERE id=:'lesson_id'),'Link did not append as reference only');
SELECT pg_temp.expect_link_error(format('INSERT INTO public.course_module_lessons(module_id,program_id,title,curriculum_source_id) VALUES(%L,%L,%L,%L)', :'m2', :'program', 'Duplicate', :'source_id'),'23505');
SELECT pg_temp.expect_link_error(format('UPDATE public.course_module_lessons SET video_url=%L WHERE id=%L', 'https://video.example/bad-copy', :'lesson_id'),'23514');
SELECT pg_temp.expect_link_error(format('UPDATE public.marketing_program_curriculum SET video_url=null WHERE id=%L', :'source_id'),'23514');
SELECT pg_temp.expect_link_error(format('UPDATE public.marketing_program_curriculum SET video_url=%L WHERE id=%L', 'https://u:p@video.example/invalid', :'source_id'),'23514');
SELECT pg_temp.expect_link_error(format('DELETE FROM public.marketing_program_curriculum WHERE id=%L', :'source_id'),'23503');
UPDATE public.marketing_program_curriculum SET video_url='https://video.example/current' WHERE id=:'source_id';
SET LOCAL ROLE authenticated;
SELECT public.admin_set_curriculum_module_v1(:'program',:'source_id',:'m2',:'lesson_id',:'m1',false,:'stamp',true,false)#>>'{placement,updated_at}' AS draft_stamp \gset
SELECT pg_temp.expect_link_error(format('SELECT public.admin_save_course_module_lesson_v1(%L,%L,%L,%L,null,null,0,true)', :'program', :'m2', :'lesson_id', 'Publish without receipt'),'40001');
SELECT public.admin_save_linked_curriculum_module_lesson_v1(:'program',:'m2',:'lesson_id','Publish linked',null,0,true,:'draft_stamp',false)->>'updated_at' AS published_stamp \gset
SELECT pg_temp.expect_link_error(format('SELECT public.admin_save_linked_curriculum_module_lesson_v1(%L,%L,%L,%L,null,0,true,%L,false)', :'program', :'m2', :'lesson_id', 'Same-module stale', :'draft_stamp'),'40001');
SELECT pg_temp.expect_link_error(format('SELECT public.admin_archive_course_module_lesson_v1(%L,%L,%L)', :'program', :'m2', :'lesson_id'),'23514');
SELECT pg_temp.expect_link_error(format('SELECT public.admin_set_curriculum_module_v1(%L,%L,%L,%L,%L,true,%L,true,false)', :'program', :'source_id', :'m1', :'lesson_id', :'m2', :'published_stamp'),'23514');
SELECT pg_temp.expect_link_error(format('SELECT public.admin_set_curriculum_module_v1(%L,%L,null,%L,%L,true,%L,null,false)', :'program', :'source_id', :'lesson_id', :'m2', :'published_stamp'),'23514');
SELECT pg_temp.expect_link_error(format('SELECT public.admin_set_curriculum_module_v1(%L,%L,%L,%L,%L,true,%L,true,true)', :'program', :'source_id', :'m1', :'lesson_id', :'m2', :'stamp'),'40001');
SELECT pg_temp.expect_link_error(format('SELECT public.admin_set_curriculum_module_v1(%L,%L,%L,%L,%L,true,%L,true,true)', :'program', :'source_id', :'draft_module', :'lesson_id', :'m2', :'published_stamp'),'40001');
SELECT public.admin_archive_course_module_v1(:'program',:'m2');
SELECT public.admin_set_curriculum_module_v1(:'program',:'source_id',:'m1',:'lesson_id',:'m2',true,:'published_stamp',true,true) AS moved \gset
SELECT pg_temp.assert((:'moved'::jsonb#>>'{placement,is_published}')::boolean,'Archived parent made child unmanageable or changed retained publication');
SELECT public.admin_set_curriculum_module_v1(:'program',:'source_id',:'draft_module',:'lesson_id',:'m1',true,(:'moved'::jsonb#>>'{placement,updated_at}')::timestamptz,false,true) AS demoted \gset
SELECT pg_temp.assert(NOT (:'demoted'::jsonb#>>'{placement,is_published}')::boolean,'Draft destination remained published');
SELECT public.admin_save_course_module_v1(:'program',:'draft_module','Now published',null,100,3,true);
SELECT pg_temp.expect_link_error(format('SELECT public.admin_save_linked_curriculum_module_lesson_v1(%L,%L,%L,%L,null,0,true,%L,true)', :'program', :'m1', :'lesson_id', 'Stale old parent', :'moved'::jsonb#>>'{placement,updated_at}'),'40001');
SELECT pg_temp.expect_link_error(format('SELECT public.admin_save_linked_curriculum_module_lesson_v1(%L,%L,%L,%L,null,0,true,%L,true)', :'program', :'draft_module', :'lesson_id', 'Retargeted stale form', :'moved'::jsonb#>>'{placement,updated_at}'),'40001');
SELECT public.admin_set_curriculum_module_v1(:'program',:'source_id',null,:'lesson_id',:'draft_module',false,(:'demoted'::jsonb#>>'{placement,updated_at}')::timestamptz,null,false) AS removed \gset
SELECT pg_temp.assert(:'removed'::jsonb->'placement'='null'::jsonb,'Draft detach receipt incorrect');
:attach \gset attached_
SELECT :'attached_admin_set_curriculum_module_v1'::jsonb#>>'{placement,id}' AS attached_id, :'attached_admin_set_curriculum_module_v1'::jsonb#>>'{placement,updated_at}' AS attached_stamp \gset
SELECT public.admin_save_linked_curriculum_module_lesson_v1(:'program',:'m1',:'attached_id','Publish linked',null,8,true,:'attached_stamp',false)->>'updated_at' AS republished_stamp \gset
SELECT public.admin_set_curriculum_module_v1(:'program',:'source_id',null,:'attached_id',:'m1',true,:'republished_stamp',null,true) AS removed_published \gset
SELECT pg_temp.assert(:'removed_published'::jsonb->'placement'='null'::jsonb,'Confirmed publication detach failed');
RESET ROLE;
-- After detach the cross-program FK is tested independently of the unique ref.
SELECT pg_temp.expect_link_error(format('INSERT INTO public.course_module_lessons(module_id,program_id,title,curriculum_source_id) VALUES(%L,%L,%L,%L)', :'foreign_module', :'foreign_program', 'Foreign', :'source_id'),'23503');
SELECT pg_temp.assert((SELECT title='Manual' AND is_published AND sort_order=7 AND video_url='https://video.example/manual' AND curriculum_source_id IS NULL FROM public.course_module_lessons WHERE id=:'manual_id'),'Manual row changed');
SELECT pg_temp.assert((SELECT video_url='https://video.example/current' FROM public.marketing_program_curriculum WHERE id=:'source_id'),'Source lost on detach');
SELECT pg_temp.assert(NOT has_column_privilege('authenticated','public.course_module_lessons','curriculum_source_id','SELECT') AND NOT has_column_privilege('authenticated','public.marketing_program_curriculum','video_url','SELECT'),'Private columns leaked');
ROLLBACK;
-- A second connection within the same networkless fixture starts with a stale snapshot.
CREATE EXTENSION dblink;
INSERT INTO public.marketing_program_curriculum(id,program_id,title,video_url) VALUES (:'source_id',:'program','Concurrent session','https://video.example/full');
INSERT INTO public.course_modules(id,program_id,title,price_idr,sort_order,is_published) VALUES (:'m1',:'program','A',100,1,true);
SELECT dblink_connect('stale', 'host=/fixture dbname=e17_module_authoring user=postgres');
SELECT dblink_exec('stale', 'BEGIN ISOLATION LEVEL REPEATABLE READ');
SELECT * FROM dblink('stale','SELECT count(*) FROM public.course_module_lessons') AS t(n bigint);
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',true);
:attach \gset attached_
COMMIT;
DO $$
BEGIN
  BEGIN
    PERFORM dblink_exec('stale', 'UPDATE public.marketing_program_curriculum SET video_url=null');
  EXCEPTION WHEN serialization_failure THEN RETURN;
  END;
  RAISE EXCEPTION 'Stale transaction cleared a newly-linked video';
END $$;
SELECT dblink_exec('stale', 'ROLLBACK');
SELECT dblink_disconnect('stale');
\echo linked identity and real sync RPC
BEGIN;
CREATE FUNCTION pg_temp.assert(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',label; END IF; END $$;
CREATE FUNCTION pg_temp.expect_link_error(stmt text, code text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=code THEN RETURN; END IF; RAISE; END;
  RAISE EXCEPTION 'Expected % for %',code,stmt;
END $$;
SELECT '11111111-0000-4000-a111-111111111111' AS lms, '22222222-0000-4000-a222-222222222222' AS sess_a,
  '33333333-0000-4000-a333-333333333333' AS sess_b, '44444444-0000-4000-a444-444444444444' AS mapped \gset
UPDATE public.marketing_programs SET lms_program_id=:'lms' WHERE id=:'program';
UPDATE public.marketing_program_curriculum SET sort_order=2 WHERE id=:'source_id';
INSERT INTO public.program_sessions(id,program_id,title,order_number,video_url) VALUES
  (:'sess_a',:'lms','LMS A',1,'https://video.example/a'),(:'sess_b',:'lms','LMS B',2,'https://video.example/b');
INSERT INTO public.marketing_program_curriculum(id,program_id,title,program_session_id,sort_order,video_url) VALUES
  (:'mapped',:'program','Mapped to A',:'sess_a',2,'https://video.example/original-a');
SELECT pg_temp.expect_link_error(format('UPDATE public.marketing_program_curriculum SET program_session_id=%L WHERE id=%L',:'sess_b',:'source_id'),'23514');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-accc-cccccccccccc',true);
SELECT pg_temp.expect_link_error(format('SELECT public.sync_curriculum_lms_and_marketing(%L,%L)',:'program','pull_from_lms'),'42501');
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',true);
SELECT public.admin_set_curriculum_module_v1(:'program',:'mapped',:'m1',null,null,null,null,true,false);
SELECT public.sync_curriculum_lms_and_marketing(:'program','pull_from_lms');
RESET ROLE;
SELECT pg_temp.assert((SELECT program_session_id IS NULL AND video_url='https://video.example/full' FROM public.marketing_program_curriculum WHERE id=:'source_id'),'Positional pull substituted linked unmapped Full');
SELECT pg_temp.assert((SELECT program_session_id=:'sess_a' AND sort_order=1 AND video_url='https://video.example/a' FROM public.marketing_program_curriculum WHERE id=:'mapped'),'Mapped source did not follow exact LMS session');
SELECT pg_temp.assert((SELECT count(*)=1 FROM public.marketing_program_curriculum WHERE program_id=:'program' AND program_session_id=:'sess_b'),'Expected a separate session B');
UPDATE public.program_sessions SET order_number=3-order_number WHERE program_id=:'lms';
SET LOCAL ROLE authenticated;
SELECT public.sync_curriculum_lms_and_marketing(:'program','pull_from_lms');
RESET ROLE;
SELECT pg_temp.assert((SELECT program_session_id=:'sess_a' AND sort_order=2 AND video_url='https://video.example/a' FROM public.marketing_program_curriculum WHERE id=:'mapped'),'Reorder substituted a different LMS session');
-- Seed pre-existing invalid LMS data without firing the actual blueprint mirror trigger.
SET LOCAL session_replication_role=replica;
UPDATE public.program_sessions SET video_url=' ' WHERE id=:'sess_a';
SET LOCAL session_replication_role=origin;
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_link_error(format('SELECT public.sync_curriculum_lms_and_marketing(%L,%L)',:'program','pull_from_lms'),'23514');
RESET ROLE;
SELECT pg_temp.assert((SELECT video_url='https://video.example/a' FROM public.marketing_program_curriculum WHERE id=:'mapped'),'Invalid pull replaced Full');
ROLLBACK;
\echo linked standalone push and genuine blueprint deletion
BEGIN;
CREATE FUNCTION pg_temp.assert(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',label; END IF; END $$;
CREATE FUNCTION pg_temp.expect_link_error(stmt text, code text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN IF SQLSTATE=code THEN RETURN; END IF; RAISE; END;
  RAISE EXCEPTION 'Expected % for %',code,stmt;
END $$;
UPDATE public.marketing_programs SET lms_program_id=:'lms' WHERE id=:'program';
UPDATE public.marketing_program_curriculum SET sort_order=1 WHERE id=:'source_id';
UPDATE public.course_module_lessons SET is_published=true WHERE curriculum_source_id=:'source_id';
INSERT INTO public.program_sessions(id,program_id,title,order_number,video_url) VALUES (:'sess_a',:'lms','Occupied slot',1,'https://video.example/occupied');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',true);
SELECT pg_temp.expect_link_error(format('SELECT public.sync_curriculum_lms_and_marketing(%L,%L)',:'program','push_to_lms'),'23514');
RESET ROLE;
SELECT pg_temp.assert((SELECT title='Occupied slot' AND video_url='https://video.example/occupied' FROM public.program_sessions WHERE id=:'sess_a'),'Occupied blueprint was mutated');
SELECT pg_temp.assert((SELECT program_session_id IS NULL AND video_url='https://video.example/full' FROM public.marketing_program_curriculum WHERE id=:'source_id'),'Occupied push altered linked source');
DELETE FROM public.program_sessions WHERE id=:'sess_a';
SET LOCAL ROLE authenticated;
SELECT public.sync_curriculum_lms_and_marketing(:'program','push_to_lms');
RESET ROLE;
SELECT program_session_id AS new_blueprint FROM public.marketing_program_curriculum WHERE id=:'source_id' \gset
SELECT pg_temp.assert((SELECT program_id=:'lms' AND order_number=1 AND video_url='https://video.example/full' FROM public.program_sessions WHERE id=:'new_blueprint'),'Standalone push did not create exact blueprint');
SELECT pg_temp.assert(NOT EXISTS(SELECT FROM public.curriculum_module_push_permits),'Push left a reusable binding permit');
INSERT INTO public.marketing_program_curriculum(id,program_id,title,sort_order,video_url) VALUES
  (:'mapped',:'program','Unmapped positional collision',1,'https://video.example/wrong');
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_link_error(format('SELECT public.push_linked_curriculum_module_source_v1(%L,%L,%L,null)',:'program',:'source_id',:'lms'),'42501');
SELECT pg_temp.expect_link_error(format('SELECT public.sync_curriculum_lms_and_marketing(%L,%L)',:'program','push_to_lms'),'23514');
RESET ROLE;
SELECT pg_temp.assert((SELECT video_url='https://video.example/full' FROM public.marketing_program_curriculum WHERE id=:'source_id'),'Legacy positional Push overwrote a linked source');
DELETE FROM public.marketing_program_curriculum WHERE id=:'mapped';
SELECT pg_temp.expect_link_error(format('UPDATE public.marketing_program_curriculum SET program_session_id=null WHERE id=%L',:'source_id'),'23514');
INSERT INTO public.program_sessions(id,program_id,title,order_number,video_url) VALUES (:'sess_b',:'lms','Other slot',2,'https://video.example/occupied');
SELECT pg_temp.expect_link_error(format('UPDATE public.marketing_program_curriculum SET program_session_id=%L WHERE id=%L',:'sess_b',:'source_id'),'23514');
SELECT pg_temp.expect_link_error(format('UPDATE public.program_sessions SET video_url=%L WHERE id=%L',' ',:'new_blueprint'),'23514');
UPDATE public.program_sessions SET order_number=3 WHERE id=:'new_blueprint';
SET LOCAL ROLE authenticated;
SELECT public.sync_curriculum_lms_and_marketing(:'program','pull_from_lms');
RESET ROLE;
SELECT pg_temp.assert((SELECT program_session_id=:'new_blueprint' AND sort_order=3 AND video_url='https://video.example/full' FROM public.marketing_program_curriculum WHERE id=:'source_id'),'Pull after reorder swapped the linked identity');
DELETE FROM public.program_sessions WHERE id=:'new_blueprint';
SELECT pg_temp.assert((SELECT c.program_session_id IS NULL AND c.video_url='https://video.example/full' AND l.is_published AND l.video_url IS NULL
 FROM public.marketing_program_curriculum c JOIN public.course_module_lessons l ON l.curriculum_source_id=c.id AND l.program_id=c.program_id
 WHERE c.id=:'source_id'),'Blueprint delete changed linked video or rights');
ROLLBACK;
\echo Push must not use a stale cursor row after waiting for the source lock
BEGIN;
UPDATE public.marketing_programs SET lms_program_id=:'lms' WHERE id=:'program';
INSERT INTO public.program_sessions(id,program_id,title,order_number,video_url) VALUES
  (:'sess_a',:'lms','Paid blueprint A',1,'https://video.example/full'),
  (:'sess_b',:'lms','Safe blueprint B',3,'https://video.example/safe');
UPDATE public.marketing_program_curriculum SET sort_order=2 WHERE id=:'source_id';
-- Recreate the pre-existing mapped and published A baseline from before the draft guard.
SET LOCAL session_replication_role=replica;
UPDATE public.marketing_program_curriculum SET program_session_id=:'sess_a' WHERE id=:'source_id';
SET LOCAL session_replication_role=origin;
UPDATE public.course_module_lessons SET is_published=true WHERE curriculum_source_id=:'source_id';
INSERT INTO public.marketing_program_curriculum(id,program_id,title,sort_order,video_url) VALUES
  (:'mapped',:'program','Unmapped source B',1,'https://video.example/wrong');
COMMIT;
CREATE FUNCTION pg_temp.assert(ok boolean, label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION '%',label; END IF; END $$;
CREATE FUNCTION pg_temp.wait_for_push(pid integer) RETURNS void LANGUAGE plpgsql AS $$
DECLARE deadline timestamptz := clock_timestamp()+interval '5 seconds';
BEGIN
  WHILE NOT (pg_backend_pid()=ANY(pg_blocking_pids(pid))) LOOP
    IF clock_timestamp()>deadline THEN RAISE EXCEPTION 'Push did not wait for the expected Curriculum lock'; END IF;
    PERFORM pg_sleep(0.01);
  END LOOP;
END $$;
SELECT dblink_connect('push', 'host=/fixture dbname=e17_module_authoring user=postgres');
SELECT pid AS push_pid FROM dblink('push','SELECT pg_backend_pid()') AS t(pid integer) \gset
SELECT dblink_exec('push', 'SET statement_timeout=''15s''');
SELECT dblink_exec('push', 'SET ROLE authenticated');
SELECT dblink_exec('push', 'SET request.jwt.claim.sub=''aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa''');
SELECT format('SELECT public.sync_curriculum_lms_and_marketing(%L,%L)',:'program','push_to_lms') AS push_sql \gset
BEGIN;
SELECT id FROM public.marketing_program_curriculum WHERE id=:'mapped' FOR UPDATE;
SELECT dblink_send_query('push', :'push_sql');
SELECT pg_temp.wait_for_push(:push_pid);
-- The cursor already saw B at slot 1 (A's blueprint); change it without touching updated_at.
UPDATE public.marketing_program_curriculum SET sort_order=3, preview_video_url='https://video.example/b-preview' WHERE id=:'mapped';
COMMIT;
CREATE FUNCTION pg_temp.push_result() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM result FROM dblink_get_result('push') AS t(result jsonb);
  RETURN '00000';
EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE;
END $$;
SELECT pg_temp.push_result() AS push_status \gset
SELECT dblink_disconnect('push');
SELECT :'push_status' AS stale_push_sqlstate, c.video_url AS paid_full, s.video_url AS blueprint_full
FROM public.marketing_program_curriculum c JOIN public.program_sessions s ON s.id=c.program_session_id WHERE c.id=:'source_id';
SELECT pg_temp.assert((SELECT c.video_url='https://video.example/full' AND l.is_published AND l.video_url IS NULL
  FROM public.marketing_program_curriculum c JOIN public.course_module_lessons l ON l.curriculum_source_id=c.id
  WHERE c.id=:'source_id' AND c.program_session_id=:'sess_a'),'Stale Push changed the published linked Full');
SELECT pg_temp.assert(:'push_status'='40001','Stale Push must reject the cursor snapshot with 40001');
SELECT pg_temp.assert((SELECT title='Paid blueprint A' AND order_number=1 AND video_url='https://video.example/full'
  FROM public.program_sessions WHERE id=:'sess_a'),'Stale Push mutated blueprint A');
SELECT pg_temp.assert((SELECT title='Safe blueprint B' AND order_number=3 AND video_url='https://video.example/safe'
  FROM public.program_sessions WHERE id=:'sess_b') AND (SELECT program_session_id IS NULL AND sort_order=3
  AND preview_video_url='https://video.example/b-preview' FROM public.marketing_program_curriculum WHERE id=:'mapped')
  AND (SELECT count(*)=2 FROM public.program_sessions WHERE program_id=:'lms'),'Stale Push left collateral writes');
\echo Push also checks a placement committed while waiting on a destination source
BEGIN;
DELETE FROM public.course_module_lessons WHERE curriculum_source_id=:'source_id';
UPDATE public.marketing_program_curriculum SET sort_order=1 WHERE id=:'mapped';
COMMIT;
SELECT dblink_connect('push', 'host=/fixture dbname=e17_module_authoring user=postgres');
SELECT pid AS push_pid FROM dblink('push','SELECT pg_backend_pid()') AS t(pid integer) \gset
SELECT dblink_exec('push', 'SET statement_timeout=''15s''');
SELECT dblink_exec('push', 'SET ROLE authenticated');
SELECT dblink_exec('push', 'SET request.jwt.claim.sub=''aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa''');
BEGIN;
SELECT id FROM public.marketing_program_curriculum WHERE id=:'source_id' FOR UPDATE;
SELECT dblink_send_query('push', :'push_sql');
SELECT pg_temp.wait_for_push(:push_pid);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',true);
:attach \gset concurrent_
SELECT public.admin_save_linked_curriculum_module_lesson_v1(:'program',:'m1',
  (:'concurrent_admin_set_curriculum_module_v1'::jsonb#>>'{placement,id}')::uuid,'Paid A',null,0,true,
  (:'concurrent_admin_set_curriculum_module_v1'::jsonb#>>'{placement,updated_at}')::timestamptz,false);
COMMIT;
SELECT pg_temp.push_result() AS push_status \gset
SELECT dblink_disconnect('push');
SELECT :'push_status' AS concurrent_placement_push_sqlstate;
SELECT pg_temp.assert(:'push_status'='23514','Push failed to reject the concurrently linked destination');
SELECT pg_temp.assert((SELECT c.video_url='https://video.example/full' AND s.video_url=c.video_url AND l.is_published
  FROM public.marketing_program_curriculum c JOIN public.course_module_lessons l ON l.curriculum_source_id=c.id
  JOIN public.program_sessions s ON s.id=c.program_session_id WHERE c.id=:'source_id' AND s.id=:'sess_a'),
  'Push changed the concurrently linked Full or its blueprint');
SELECT 'CURRICULUM_MODULE_LINK_REGRESSION_OK';
