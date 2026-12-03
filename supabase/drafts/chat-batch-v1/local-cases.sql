SELECT pg_temp.ok(pg_temp.join_group(9)=-1, 'new contract must deny writing foreign membership');
SELECT pg_temp.ok(to_regprocedure('public.app_can_access_chat_room(uuid,boolean)') IS NOT NULL
  AND to_regprocedure('public.get_or_create_direct_chat_room(uuid)') IS NOT NULL, 'both RPCs installed');
SELECT pg_temp.ok((SELECT count(*)=2 FROM public.chat_rooms WHERE type='group'), 'one group per existing batch');
SELECT pg_temp.ok((SELECT count(*)=1 FROM public.chat_rooms WHERE batch_id=pg_temp.id(102) AND name='B'), 'missing group backfilled');
SELECT pg_temp.ok((SELECT name='Existing A' FROM public.chat_rooms WHERE id=pg_temp.id(201)), 'old group kept');
SELECT pg_temp.ok((SELECT count(*)=4 FROM public.chat_participants WHERE room_id=pg_temp.id(201) AND user_id IN
  (pg_temp.id(2),pg_temp.id(4),pg_temp.id(5),pg_temp.id(6))), 'mentor and active/graduated members backfilled');
SELECT pg_temp.ok(pg_temp.group_message(u)=r AND pg_temp.send(u,201,u)=w, 'group access: ' || label)
FROM (VALUES (1,1,1,'admin without membership'),(2,1,1,'assigned mentor'),(3,0,-1,'removed mentor with stale row'),
  (4,1,1,'active Paket 2'),(5,1,1,'active Paket 3'),(6,1,-1,'graduate read-only'),(7,0,-1,'withdrawn'),
  (8,0,-1,'null role'),(9,0,-1,'different batch'),(10,0,-1,'inactive'),(11,0,-1,'failed spaced'),
  (12,0,-1,'failed legacy'),(13,0,-1,'withdrawn legacy'),(NULL,0,-1,'no JWT')) x(u,r,w,label);
SELECT pg_temp.ok(pg_temp.probe(6,format('SELECT 1 FROM public.messages WHERE id=%L',pg_temp.id(302)))=1,
  'graduate can still read old direct chat');
SELECT pg_temp.ok(pg_temp.probe(1,format('SELECT 1 FROM public.messages WHERE id=%L',pg_temp.id(302)))=0,
  'admin cannot read unrelated direct chat');
SELECT pg_temp.ok(pg_temp.send(1,202,1)=-1 AND pg_temp.send(2,202,2)=1,'direct: only participants can send');
SELECT pg_temp.ok(pg_temp.send(4,201,5)=-1, 'spoofed sender rejected');
SELECT pg_temp.ok(pg_temp.probe(4,'INSERT INTO public.chat_rooms(type) VALUES (''direct'')')=-1, 'browser room creation rejected');
SELECT pg_temp.ok(pg_temp.probe(4,format('INSERT INTO public.messages(room_id,sender_id,content,created_at) VALUES (%L,%L,''x'',now())',
  pg_temp.id(201),pg_temp.id(4)))=-1, 'browser cannot override server message timestamps');
SELECT pg_temp.ok(pg_temp.probe(4,format('UPDATE public.chat_participants SET last_read_at=now() WHERE room_id=%L AND user_id=%L',
  pg_temp.id(201),pg_temp.id(4)))=1, 'self last_read_at update allowed');
SELECT pg_temp.ok(pg_temp.probe(4,format('UPDATE public.chat_participants SET last_read_at=now() WHERE user_id=%L',pg_temp.id(5)))=0,
  'other last_read_at update rejected');
SELECT pg_temp.ok(pg_temp.probe(4,'UPDATE public.chat_participants SET joined_at=now()')=-1, 'other column update denied');
SELECT pg_temp.ok(pg_temp.probe(3,format('SELECT 1 FROM public.chat_participants WHERE room_id=%L',pg_temp.id(201)))=1,
  'revoked actor can only read own participant row');
SELECT pg_temp.ok(pg_temp.probe(4,format('SELECT 1 FROM public.chat_rooms WHERE id=%L',pg_temp.id(201)))=1
  AND pg_temp.probe(9,format('SELECT 1 FROM public.chat_rooms WHERE id=%L',pg_temp.id(201)))=0, 'room listing follows access');
SELECT pg_temp.ok(pg_temp.probe(4,format('SELECT 1 WHERE public.app_can_access_chat_room(%L,NULL)',pg_temp.id(201)))=0
  AND pg_temp.probe(1,'SELECT 1 WHERE public.app_can_access_chat_room(NULL,false)')=0, 'NULL RPC inputs fail closed');
SELECT pg_temp.ok(pg_temp.probe(2,stmt,'anon')=-1, 'anon denied: ' || stmt) FROM (VALUES
  ('SELECT 1 FROM public.chat_rooms'),('SELECT 1 FROM public.chat_participants'),('SELECT 1 FROM public.messages'),
  ('SELECT public.app_can_access_chat_room(NULL,false)'),('SELECT public.get_or_create_direct_chat_room(NULL)')) v(stmt);
SELECT pg_temp.ok(pg_temp.probe(2,format('SELECT 1 WHERE public.get_or_create_direct_chat_room(%L)=%L',pg_temp.id(6),pg_temp.id(202)))=1,
  'RPC reuses legacy direct room for graduate');
SELECT pg_temp.ok(pg_temp.probe(a,format('SELECT public.get_or_create_direct_chat_room(%L)',pg_temp.id(b)))=-1,
  'direct RPC denies: ' || label) FROM (VALUES (2,7,'withdrawn'),(2,9,'other batch'),(2,8,'null role'),(3,4,'removed mentor'),
    (4,5,'two students'),(2,3,'two mentors'),(2,2,'self'),(1,4,'admin'),(2,NULL,'null counterpart'),(NULL,2,'missing actor')) x(a,b,label);
SELECT pg_temp.ok(pg_temp.probe(4,format('SELECT public.get_or_create_direct_chat_room(%L)',pg_temp.id(2)))=1,
  'student can initiate direct RPC');

SELECT pg_temp.ok(pg_temp.probe(2,'DELETE FROM public.chat_rooms WHERE batch_id=(SELECT id FROM public.batches WHERE name=''B'')','service_role')=1,
  'service_role retains maintenance rights');
UPDATE public.enrollments SET batch_id=pg_temp.id(102),status='aktif' WHERE user_id=pg_temp.id(5);
UPDATE public.enrollments SET status='aktif' WHERE user_id=pg_temp.id(7);
SELECT pg_temp.ok(pg_temp.group_message(5)=0 AND pg_temp.send(5,201,5)=-1 AND pg_temp.send(7,201,7)=1,
  'move and activation change rights without deleting old participants');
DELETE FROM public.batch_mentors WHERE batch_id=pg_temp.id(101) AND mentor_id=pg_temp.id(2);
SELECT pg_temp.ok(pg_temp.group_message(2)=0 AND pg_temp.send(2,201,2)=-1, 'deleting mentor assignment closes group even with old member row');
INSERT INTO public.batch_mentors VALUES (pg_temp.id(101),pg_temp.id(2));
SELECT pg_temp.ok((SELECT count(*)=2 FROM public.messages), 'original messages unchanged');
SELECT pg_temp.ok((SELECT count(*)=1 FROM pg_publication_tables WHERE pubname='supabase_realtime'
  AND schemaname='public' AND tablename='messages'), 'messages published for realtime');

SELECT pg_temp.ok(NOT EXISTS (SELECT FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'chat_batch_v1%'),
  'no chat trigger installed');
