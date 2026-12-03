-- Restores the captured permissions, including the pre-existing broad browser access.
-- Do not roll back in a live environment without explicitly accepting that exposure.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.batches, public.batch_mentors, public.enrollments,
  public.chat_rooms, public.chat_participants, public.messages IN SHARE ROW EXCLUSIVE MODE;

-- Keep this fingerprint query in sync with 01_apply.sql. Never include data rows.
CREATE TEMP VIEW chat_batch_v1_catalog AS
WITH rels AS (
  SELECT oid,relname,relowner,relrowsecurity,relforcerowsecurity,relacl FROM pg_class
  WHERE relnamespace='public'::regnamespace AND relname IN ('chat_rooms','chat_participants','messages')
)
SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY relname) FROM rels r),
  (SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p
   WHERE schemaname='public' AND tablename IN (SELECT relname FROM rels)),
  (SELECT jsonb_agg(to_jsonb(a) ORDER BY attrelid,attnum) FROM pg_attribute a
   WHERE attrelid IN (SELECT oid FROM rels) AND attnum>0),
  (SELECT jsonb_agg(to_jsonb(f) ORDER BY oid) FROM pg_proc f WHERE pronamespace='public'::regnamespace
   AND proname IN ('app_can_access_chat_room','get_or_create_direct_chat_room','chat_ensure_my_rooms_v1',
    'chat_batch_v1_valid_pair','chat_batch_v1_can_read_participant')),
  (SELECT to_jsonb(c) FROM pg_constraint c WHERE conrelid='public.messages'::regclass
   AND conname='chat_batch_v1_messages_content_length'),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY oid) FROM pg_trigger t WHERE NOT tgisinternal AND tgrelid IN (
    SELECT oid FROM rels UNION ALL SELECT unnest(ARRAY['public.batches','public.batch_mentors','public.enrollments']::regclass[])::oid)),
  (SELECT jsonb_agg(jsonb_build_array(to_jsonb(i),pg_get_indexdef(indexrelid)) ORDER BY indexrelid)
   FROM pg_index i WHERE indrelid IN (SELECT oid FROM rels)),
  (SELECT to_jsonb(p) FROM pg_publication p WHERE pubname='supabase_realtime'),
  (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.prrelid) FROM pg_publication_rel r JOIN pg_publication p ON p.oid=r.prpubid
   WHERE p.pubname='supabase_realtime'),
  (SELECT jsonb_agg(n.pnnspid ORDER BY n.pnnspid) FROM pg_publication_namespace n JOIN pg_publication p ON p.oid=n.pnpubid
   WHERE p.pubname='supabase_realtime')
)::text) AS fingerprint;

DO $precheck$
DECLARE
  marker text := obj_description(to_regclass('public.chat_batch_v1_one_group'),'pg_class');
  added text := split_part(marker, ':', 2);
  old_publish text := split_part(marker, ':', 3);
  fingerprint text;
BEGIN
  SELECT c.fingerprint INTO fingerprint FROM pg_temp.chat_batch_v1_catalog c;
  IF current_user <> 'postgres' OR marker IS NULL OR added NOT IN ('true','false')
    OR marker <> 'chat_batch_v1:' || added || ':' || old_publish || ':' || md5(fingerprint || ':' || added || ':' || old_publish)
  THEN RAISE EXCEPTION 'chat_batch_v1 drift: applied catalog or rollback marker differs'; END IF;

  IF added='true' THEN ALTER PUBLICATION supabase_realtime DROP TABLE public.messages; END IF;
  IF old_publish<>'absent' THEN
    EXECUTE format('ALTER PUBLICATION supabase_realtime SET (publish=%L)',old_publish);
  END IF;
END
$precheck$;
DROP VIEW pg_temp.chat_batch_v1_catalog;

DROP POLICY chat_batch_v1_rooms_read ON public.chat_rooms;
DROP POLICY chat_batch_v1_participants_read ON public.chat_participants;
DROP POLICY chat_batch_v1_participants_read_receipt ON public.chat_participants;
DROP POLICY chat_batch_v1_messages_read ON public.messages;
DROP POLICY chat_batch_v1_messages_send ON public.messages;

REVOKE UPDATE(last_read_at) ON public.chat_participants FROM authenticated;
REVOKE INSERT(room_id,sender_id,content) ON public.messages FROM authenticated;
GRANT ALL ON public.chat_rooms, public.chat_participants, public.messages TO anon, authenticated;

CREATE POLICY "Users can add themselves to rooms (via server)" ON public.chat_participants FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Users can update their own last_read_at" ON public.chat_participants FOR UPDATE USING (user_id = auth.uid());
CREATE POLICY "Users can view all participants" ON public.chat_participants FOR SELECT USING (true);
CREATE POLICY "Users can create rooms" ON public.chat_rooms FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Users can view rooms they are in" ON public.chat_rooms FOR SELECT USING (EXISTS (
  SELECT 1 FROM public.chat_participants WHERE chat_participants.room_id = chat_rooms.id AND chat_participants.user_id = auth.uid()
));
CREATE POLICY "Users can read messages in their rooms" ON public.messages FOR SELECT USING (EXISTS (
  SELECT 1 FROM public.chat_participants WHERE chat_participants.room_id = messages.room_id AND chat_participants.user_id = auth.uid()
));
CREATE POLICY "Users can send messages to their rooms" ON public.messages FOR INSERT WITH CHECK (sender_id = auth.uid() AND EXISTS (
  SELECT 1 FROM public.chat_participants WHERE chat_participants.room_id = messages.room_id AND chat_participants.user_id = auth.uid()
));

ALTER TABLE public.messages DROP CONSTRAINT chat_batch_v1_messages_content_length;
DROP FUNCTION public.chat_ensure_my_rooms_v1();
DROP FUNCTION public.get_or_create_direct_chat_room(uuid);
DROP FUNCTION public.chat_batch_v1_can_read_participant(uuid,uuid);
DROP FUNCTION public.app_can_access_chat_room(uuid,boolean);
DROP FUNCTION public.chat_batch_v1_valid_pair(uuid,uuid);
DROP INDEX public.chat_batch_v1_one_group;

NOTIFY pgrst, 'reload schema';
COMMIT;
