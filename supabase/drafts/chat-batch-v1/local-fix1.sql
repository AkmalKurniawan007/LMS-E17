\set ON_ERROR_ROLLBACK on
BEGIN;
CREATE FUNCTION pg_temp.ensure_rooms(actor integer, db_role name DEFAULT 'authenticated') RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub',coalesce(pg_temp.id(actor)::text,''),true);
  EXECUTE format('SET LOCAL ROLE %I',db_role);
  PERFORM public.chat_ensure_my_rooms_v1();
  RESET ROLE;
END $$;

INSERT INTO public.chat_rooms(id,type) VALUES (pg_temp.id(203),'direct');
INSERT INTO public.chat_participants(room_id,user_id) VALUES
  (pg_temp.id(202),pg_temp.id(4)),(pg_temp.id(203),pg_temp.id(4)),(pg_temp.id(203),pg_temp.id(5));
INSERT INTO public.messages(id,room_id,sender_id,content) VALUES (pg_temp.id(303),pg_temp.id(203),pg_temp.id(4),'legacy student message');
SELECT pg_temp.ok(pg_temp.probe(actor,format('SELECT 1 FROM public.messages WHERE room_id=%L',pg_temp.id(room)))=0
  AND pg_temp.probe(actor,format('SELECT 1 FROM public.chat_rooms WHERE id=%L',pg_temp.id(room)))=0
  AND pg_temp.probe(actor,format('SELECT 1 FROM public.chat_participants WHERE room_id=%L',pg_temp.id(room)))=0
  AND pg_temp.probe(actor,format('UPDATE public.chat_participants SET last_read_at=now() WHERE room_id=%L',pg_temp.id(room)))=0
  AND pg_temp.send(actor,room,actor)=-1, 'invalid direct denies reads/writes: ' || room || '/' || actor)
FROM (VALUES (202,2),(202,6),(202,4),(203,4),(203,5)) AS x(room,actor);
SELECT pg_temp.ok(pg_temp.probe(2,format('SELECT 1 WHERE public.get_or_create_direct_chat_room(%L)<>%L',pg_temp.id(6),pg_temp.id(202)))=1,
  'RPC does not reuse invalid direct');
SELECT pg_temp.ok((SELECT count(*)=3 FROM public.messages), 'legacy direct messages not deleted');
DELETE FROM public.chat_participants WHERE room_id=pg_temp.id(202) AND user_id=pg_temp.id(4);
DELETE FROM public.batch_mentors WHERE batch_id=pg_temp.id(101) AND mentor_id=pg_temp.id(2);
SELECT pg_temp.ok(pg_temp.probe(6,format('SELECT 1 FROM public.messages WHERE id=%L',pg_temp.id(302)))=0,
  'formerly valid direct closes after mentor assignment removed');

INSERT INTO public.batches(id,name) VALUES (pg_temp.id(105),'New');
INSERT INTO public.enrollments (user_id,batch_id,status,tier) VALUES
  (pg_temp.id(4),pg_temp.id(105),'aktif','expert'),(pg_temp.id(6),pg_temp.id(105),'lulus','complete'),
  (pg_temp.id(7),pg_temp.id(105),'mengundurkan diri','complete'),(pg_temp.id(8),pg_temp.id(105),'aktif','expert');
UPDATE public.enrollments SET status='lulus' WHERE user_id=pg_temp.id(4) AND batch_id=pg_temp.id(105);
INSERT INTO public.batch_mentors VALUES (pg_temp.id(105),pg_temp.id(2));
SELECT pg_temp.ok(NOT EXISTS(SELECT FROM public.chat_rooms WHERE batch_id=pg_temp.id(105)), 'batch and placement writes do not create chat');
SELECT pg_temp.ensure_rooms(actor) FROM unnest(ARRAY[NULL,1,3,7,8,9]) actor;
SELECT pg_temp.ok(NOT EXISTS(SELECT FROM public.chat_rooms WHERE batch_id=pg_temp.id(105)), 'ineligible callers create no group');
SELECT pg_temp.ok(pg_temp.probe(4,'SELECT public.chat_ensure_my_rooms_v1()','anon')=-1,'anon cannot ensure rooms');
SELECT pg_temp.ensure_rooms(4);
SELECT pg_temp.ensure_rooms(4);
SELECT pg_temp.ok((SELECT count(*)=1 FROM public.chat_rooms WHERE batch_id=pg_temp.id(105) AND name='New'), 'ensure creates one named room idempotently');
SELECT pg_temp.ok((SELECT count(*)=1 AND bool_and(user_id=pg_temp.id(4)) FROM public.chat_participants p
  JOIN public.chat_rooms r ON r.id=p.room_id WHERE r.batch_id=pg_temp.id(105)), 'ensure adds only caller once');
SELECT pg_temp.ensure_rooms(2);
SELECT pg_temp.ensure_rooms(6);
SELECT pg_temp.ok((SELECT count(*)=3 FROM public.chat_participants p JOIN public.chat_rooms r ON r.id=p.room_id
  WHERE r.batch_id=pg_temp.id(105)), 'assigned mentor and graduate can join');

SET LOCAL request.jwt.claim.sub='00000000-0000-4000-8000-000000000005';
SET LOCAL ROLE authenticated;
DO $$
DECLARE good_room uuid := pg_temp.id(201);
BEGIN
  BEGIN
    INSERT INTO public.messages(room_id,sender_id,content) VALUES (good_room,auth.uid(),'   ');
    RAISE EXCEPTION 'FAIL: blank message permitted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: blank message rejected'; END;
  BEGIN
    INSERT INTO public.messages(room_id,sender_id,content) VALUES (good_room,auth.uid(),repeat('a',10001));
    RAISE EXCEPTION 'FAIL: oversized message permitted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS: oversized message rejected'; END;
  INSERT INTO public.messages(room_id,sender_id,content) VALUES (good_room,auth.uid(),' '||repeat('a',10000)||' ');
  RAISE NOTICE 'PASS: trimmed length of 10000 permitted';
END $$;
RESET ROLE;
SELECT pg_temp.ok((SELECT NOT convalidated FROM pg_constraint WHERE conrelid='public.messages'::regclass
  AND conname='chat_batch_v1_messages_content_length'), 'message constraint is NOT VALID for historical data');
SELECT pg_temp.ok((SELECT pubinsert AND NOT pubupdate AND NOT pubdelete AND NOT pubtruncate FROM pg_publication
  WHERE pubname='supabase_realtime'), 'realtime publishes inserts only');
ROLLBACK;
\set ON_ERROR_ROLLBACK off
