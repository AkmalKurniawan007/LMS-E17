\echo RED: baseline characteristics before asserting desired behavior
SELECT pg_temp.ok(to_regprocedure('public.app_can_access_chat_room(uuid,boolean)') IS NULL
  AND to_regprocedure('public.get_or_create_direct_chat_room(uuid)') IS NULL, 'both RPCs absent');
SELECT pg_temp.ok(pg_temp.group_message(9)=0, 'other batch has no access before self-enrollment');
BEGIN;
SELECT set_config('request.jwt.claim.sub',pg_temp.id(9)::text,true);
SET LOCAL ROLE authenticated;
INSERT INTO public.chat_participants (room_id,user_id) VALUES (pg_temp.id(201),pg_temp.id(9));
SELECT pg_temp.ok((SELECT count(*)=1 FROM public.messages WHERE id=pg_temp.id(301)), 'baseline allows foreign membership and then reads');
ROLLBACK;
INSERT INTO public.batches (id,name) VALUES (pg_temp.id(103),'C');
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM public.chat_rooms WHERE batch_id=pg_temp.id(103)), 'baseline does not create room for new batch');
SELECT pg_temp.ok(pg_temp.join_group(9)=-1, 'new contract must deny writing foreign membership');
