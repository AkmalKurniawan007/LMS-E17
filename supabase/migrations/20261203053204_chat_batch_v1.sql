-- Applied to the shared Supabase database as migration 20261203053204 (chat_batch_v1) on 2026-12-03.
-- md5 of applied content: 8314016b51c8ab091a134fd4f377678d. Source: supabase/drafts/chat-batch-v1/01_apply.sql. Rollback: supabase/drafts/chat-batch-v1/02_rollback.sql (reopens legacy permissive chat access; emergency only).
-- chat_batch_v1 draft: run as postgres on the captured PostgreSQL 17 baseline.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.batches, public.batch_mentors, public.enrollments,
  public.chat_rooms, public.chat_participants, public.messages IN SHARE ROW EXCLUSIVE MODE;

DO $precheck$
DECLARE
  all_acl constant aclitem[] := '{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}';
  rooms_qual constant text := '(EXISTS ( SELECT 1 FROM chat_participants WHERE ((chat_participants.room_id = chat_rooms.id) AND (chat_participants.user_id = auth.uid()))))';
  messages_qual constant text := '(EXISTS ( SELECT 1 FROM chat_participants WHERE ((chat_participants.room_id = messages.room_id) AND (chat_participants.user_id = auth.uid()))))';
  chat constant text[] := ARRAY['chat_rooms','chat_participants','messages'];
BEGIN
  IF current_user <> 'postgres' OR EXISTS (
    SELECT FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY(chat)
      AND (c.relkind <> 'r' OR c.relowner <> 'postgres'::regrole OR NOT c.relrowsecurity OR c.relforcerowsecurity
        OR c.relacl IS NULL OR NOT (c.relacl @> all_acl AND c.relacl <@ all_acl))
  ) OR EXISTS (
    SELECT FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY(chat) AND a.attacl IS NOT NULL
  ) THEN RAISE EXCEPTION 'chat_batch_v1 drift: chat table owner, RLS, or table/column ACL'; END IF;

  IF EXISTS (
    WITH expected(tablename,policyname,cmd,qual,with_check) AS (VALUES
      ('chat_participants','Users can add themselves to rooms (via server)','INSERT',NULL,'(auth.uid() IS NOT NULL)'),
      ('chat_participants','Users can update their own last_read_at','UPDATE','(user_id = auth.uid())',NULL),
      ('chat_participants','Users can view all participants','SELECT','true',NULL),
      ('chat_rooms','Users can create rooms','INSERT',NULL,'(auth.uid() IS NOT NULL)'),
      ('chat_rooms','Users can view rooms they are in','SELECT',rooms_qual,NULL),
      ('messages','Users can read messages in their rooms','SELECT',messages_qual,NULL),
      ('messages','Users can send messages to their rooms','INSERT',NULL,'((sender_id = auth.uid()) AND ' || messages_qual || ')')
    ), live AS (
      SELECT tablename::text,policyname::text,cmd,
        regexp_replace(qual,'\s+',' ','g') AS qual, regexp_replace(with_check,'\s+',' ','g') AS with_check
      FROM pg_policies WHERE schemaname='public' AND tablename=ANY(chat)
    )
    (SELECT * FROM live EXCEPT SELECT * FROM expected)
    UNION ALL (SELECT * FROM expected EXCEPT SELECT * FROM live)
  ) OR EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename=ANY(chat)
      AND (roles <> '{public}'::name[] OR permissive <> 'PERMISSIVE'))
  THEN RAISE EXCEPTION 'chat_batch_v1 drift: legacy chat policies'; END IF;

  -- Exact md5(prosrc) from Production, including CRLF in the first two helpers.
  IF EXISTS (
    SELECT FROM (VALUES
      ('public.app_is_admin()', '900fe66c6d1834ba4e84da55a3222be8', false),
      ('public.app_my_role()', '6e4f6dff524d133049614584659709d5', false),
      ('public.app_is_active_student(uuid)', '99fe8af551756847492425dfac7f20d2', true),
      ('public.app_is_graduated_student(uuid)', '72b036615923923fc06539760633ae4e', true),
      ('public.app_is_assigned_mentor(uuid)', '7d15b02085ea4785e18c1e046891fa67', true)
    ) AS e(signature, body_hash, row_security_off)
    LEFT JOIN pg_proc f ON f.oid=to_regprocedure(e.signature)
    WHERE f.oid IS NULL OR md5(f.prosrc)<>e.body_hash OR f.proowner<>'postgres'::regrole
      OR f.prolang<>(SELECT oid FROM pg_language WHERE lanname='sql') OR f.provolatile<>'s' OR NOT f.prosecdef
      OR f.proconfig IS DISTINCT FROM CASE WHEN e.row_security_off THEN ARRAY['search_path=""','row_security=off'] ELSE ARRAY['search_path=""'] END
      OR NOT has_function_privilege('authenticated',f.oid,'EXECUTE') OR has_function_privilege('anon',f.oid,'EXECUTE')
  ) THEN RAISE EXCEPTION 'chat_batch_v1 drift: helper body, owner, config, or effective EXECUTE'; END IF;

  IF pg_has_role('anon','authenticated','MEMBER') OR EXISTS (
    SELECT FROM pg_roles r CROSS JOIN (VALUES ('anon'::regrole),('authenticated'::regrole)) AS actor(role_id)
    WHERE (r.rolsuper OR r.rolbypassrls OR r.rolname IN ('service_role','pg_read_all_data','pg_write_all_data','pg_maintain'))
      AND pg_has_role(actor.role_id,r.oid,'MEMBER')
  ) THEN RAISE EXCEPTION 'chat_batch_v1 drift: effective browser role privileges'; END IF;

  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
      ('app_can_access_chat_room','get_or_create_direct_chat_room','chat_ensure_my_rooms_v1',
       'chat_batch_v1_valid_pair','chat_batch_v1_can_read_participant','chat_batch_v1_sync_group'))
    OR EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.messages'::regclass AND conname='chat_batch_v1_messages_content_length')
    OR to_regclass('public.chat_batch_v1_one_group') IS NOT NULL
    OR EXISTS (SELECT FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
      WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY(chat) AND NOT i.indisprimary)
    OR EXISTS (SELECT FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal AND
        (c.relname=ANY(chat) OR c.relname IN ('batches','batch_mentors')
         OR (c.relname='enrollments' AND t.tgname <> 'trg_guard_enrollments_canonical_order')))
  THEN RAISE EXCEPTION 'chat_batch_v1 drift: unexpected routine, index, or trigger'; END IF;

  IF EXISTS (SELECT FROM public.chat_rooms WHERE (type='group') <> (batch_id IS NOT NULL)) OR EXISTS (
    SELECT FROM public.chat_rooms WHERE type='group' GROUP BY batch_id HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'chat_batch_v1 drift: malformed rooms or duplicate batch group'; END IF;

  IF EXISTS (SELECT FROM pg_publication p WHERE p.pubname='supabase_realtime' AND (
    p.puballtables OR EXISTS (SELECT FROM pg_publication_namespace n WHERE n.pnpubid=p.oid)
    OR EXISTS (SELECT FROM pg_publication_rel r WHERE r.prpubid=p.oid AND (
      r.prrelid<>'public.messages'::regclass OR r.prqual IS NOT NULL OR r.prattrs IS NOT NULL))
  )) THEN RAISE EXCEPTION 'chat_batch_v1 drift: realtime contains another table, schema, or messages projection/filter'; END IF;
END
$precheck$;

CREATE FUNCTION public.chat_batch_v1_valid_pair(p_actor uuid, p_other uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT FROM public.batch_mentors m
    JOIN public.enrollments e ON e.batch_id=m.batch_id AND e.status IN ('aktif','lulus')
    JOIN public.users mentor ON mentor.id=m.mentor_id AND mentor.role='mentor'
    JOIN public.users student ON student.id=e.user_id AND student.role='siswa'
    WHERE (m.mentor_id=p_actor AND e.user_id=p_other)
       OR (m.mentor_id=p_other AND e.user_id=p_actor)
  )
$$;

CREATE FUNCTION public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN r.type='group' AND r.batch_id IS NOT NULL THEN
        public.app_is_admin() OR public.app_is_assigned_mentor(r.batch_id)
        OR public.app_is_active_student(r.batch_id)
        OR (NOT p_for_write AND public.app_is_graduated_student(r.batch_id))
      WHEN r.type='direct' AND r.batch_id IS NULL THEN EXISTS (
        SELECT FROM public.chat_participants actor
        JOIN public.chat_participants other ON other.room_id=actor.room_id AND other.user_id<>actor.user_id
        WHERE actor.room_id=r.id AND actor.user_id=auth.uid()
          AND public.chat_batch_v1_valid_pair(actor.user_id,other.user_id)
          AND NOT EXISTS (SELECT FROM public.chat_participants extra
            WHERE extra.room_id=r.id AND extra.user_id NOT IN (actor.user_id,other.user_id))
      )
      ELSE false END
    FROM public.chat_rooms r
    WHERE r.id=p_room_id AND auth.uid() IS NOT NULL AND p_for_write IS NOT NULL
  ), false)
$$;

-- Preserve the own-row exception only for groups; invalid direct rooms expose no receipt rows.
CREATE FUNCTION public.chat_batch_v1_can_read_participant(p_room_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $$
  SELECT public.app_can_access_chat_room(p_room_id,false) OR EXISTS (
    SELECT FROM public.chat_rooms r JOIN public.chat_participants p ON p.room_id=r.id
    WHERE r.id=p_room_id AND r.type='group' AND p.user_id=p_user_id AND p_user_id=auth.uid()
  )
$$;

CREATE FUNCTION public.get_or_create_direct_chat_room(p_counterpart_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $$
DECLARE
  actor uuid := auth.uid();
  room uuid;
BEGIN
  IF actor IS NULL OR p_counterpart_id IS NULL OR actor=p_counterpart_id THEN
    RAISE EXCEPTION 'Direct chat is not available for this pair' USING ERRCODE='42501';
  END IF;

  -- Lock both call directions through COMMIT, then check the current assignment.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'chat_batch_v1:' || least(actor,p_counterpart_id)::text || ':' || greatest(actor,p_counterpart_id)::text, 0));
  IF NOT public.chat_batch_v1_valid_pair(actor,p_counterpart_id) THEN
    RAISE EXCEPTION 'Direct chat is not available for this pair' USING ERRCODE='42501';
  END IF;

  SELECT r.id INTO room FROM public.chat_rooms r
  JOIN public.chat_participants a ON a.room_id=r.id AND a.user_id=actor
  JOIN public.chat_participants b ON b.room_id=r.id AND b.user_id=p_counterpart_id
  WHERE r.type='direct' AND public.app_can_access_chat_room(r.id,false)
  ORDER BY r.created_at, r.id LIMIT 1;
  IF FOUND THEN RETURN room; END IF;

  -- A fixed transaction snapshot could miss a room committed while this caller waited.
  IF pg_catalog.current_setting('transaction_isolation') NOT IN ('read committed','read uncommitted') THEN
    RAISE EXCEPTION 'Creating a direct room requires read committed' USING ERRCODE='40001';
  END IF;
  INSERT INTO public.chat_rooms(type) VALUES ('direct') RETURNING id INTO room;
  INSERT INTO public.chat_participants(room_id,user_id) VALUES (room,actor),(room,p_counterpart_id);
  RETURN room;
END
$$;

CREATE UNIQUE INDEX chat_batch_v1_one_group ON public.chat_rooms(batch_id) WHERE type='group';

CREATE FUNCTION public.chat_ensure_my_rooms_v1()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $$
DECLARE
  actor uuid := auth.uid();
  my_batches uuid[];
BEGIN
  IF actor IS NULL THEN RETURN; END IF;
  SELECT array_agg(b.id) INTO my_batches FROM public.batches b
  WHERE public.app_is_assigned_mentor(b.id) OR public.app_is_active_student(b.id) OR public.app_is_graduated_student(b.id);
  IF my_batches IS NULL THEN RETURN; END IF;

  INSERT INTO public.chat_rooms(type,name,batch_id)
  SELECT 'group', b.name, b.id FROM public.batches b WHERE b.id=ANY(my_batches) ORDER BY b.id
  ON CONFLICT (batch_id) WHERE type='group' DO NOTHING;

  -- Separate command: at READ COMMITTED, see the winning room after a concurrent insert.
  INSERT INTO public.chat_participants(room_id,user_id)
  SELECT r.id,actor FROM public.chat_rooms r WHERE r.type='group' AND r.batch_id=ANY(my_batches)
    AND (public.app_is_assigned_mentor(r.batch_id) OR public.app_is_active_student(r.batch_id) OR public.app_is_graduated_student(r.batch_id))
  ORDER BY r.batch_id ON CONFLICT DO NOTHING;
END
$$;

REVOKE ALL ON FUNCTION public.app_can_access_chat_room(uuid,boolean), public.get_or_create_direct_chat_room(uuid),
  public.chat_ensure_my_rooms_v1(), public.chat_batch_v1_valid_pair(uuid,uuid),
  public.chat_batch_v1_can_read_participant(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_can_access_chat_room(uuid,boolean), public.chat_ensure_my_rooms_v1() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_chat_room(uuid),
  public.chat_batch_v1_can_read_participant(uuid,uuid) TO authenticated;

INSERT INTO public.chat_rooms(type,name,batch_id)
SELECT 'group', name, id FROM public.batches ON CONFLICT (batch_id) WHERE type='group' DO NOTHING;
INSERT INTO public.chat_participants(room_id,user_id)
SELECT r.id, a.user_id FROM public.chat_rooms r JOIN (
  SELECT batch_id,mentor_id AS user_id FROM public.batch_mentors
  UNION ALL
  SELECT batch_id,user_id FROM public.enrollments WHERE status IN ('aktif','lulus')
) a ON a.batch_id=r.batch_id AND a.user_id IS NOT NULL WHERE r.type='group' ON CONFLICT DO NOTHING;

DROP POLICY "Users can add themselves to rooms (via server)" ON public.chat_participants;
DROP POLICY "Users can update their own last_read_at" ON public.chat_participants;
DROP POLICY "Users can view all participants" ON public.chat_participants;
DROP POLICY "Users can create rooms" ON public.chat_rooms;
DROP POLICY "Users can view rooms they are in" ON public.chat_rooms;
DROP POLICY "Users can read messages in their rooms" ON public.messages;
DROP POLICY "Users can send messages to their rooms" ON public.messages;

CREATE POLICY chat_batch_v1_rooms_read ON public.chat_rooms FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(id,false));
CREATE POLICY chat_batch_v1_participants_read ON public.chat_participants FOR SELECT TO authenticated
  USING (public.chat_batch_v1_can_read_participant(room_id,user_id));
CREATE POLICY chat_batch_v1_participants_read_receipt ON public.chat_participants FOR UPDATE TO authenticated
  USING (user_id=auth.uid() AND public.chat_batch_v1_can_read_participant(room_id,user_id))
  WITH CHECK (user_id=auth.uid() AND public.chat_batch_v1_can_read_participant(room_id,user_id));
CREATE POLICY chat_batch_v1_messages_read ON public.messages FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(room_id,false));
CREATE POLICY chat_batch_v1_messages_send ON public.messages FOR INSERT TO authenticated
  WITH CHECK (sender_id=auth.uid() AND public.app_can_access_chat_room(room_id,true));

REVOKE ALL ON public.chat_rooms, public.chat_participants, public.messages FROM anon, authenticated;
GRANT SELECT ON public.chat_rooms, public.chat_participants, public.messages TO authenticated;
GRANT UPDATE(last_read_at) ON public.chat_participants TO authenticated;
GRANT INSERT(room_id,sender_id,content) ON public.messages TO authenticated;
ALTER TABLE public.messages ADD CONSTRAINT chat_batch_v1_messages_content_length
  CHECK (char_length(btrim(content)) BETWEEN 1 AND 10000) NOT VALID;

-- Keep this fingerprint query in sync with 02_rollback.sql. Never include data rows.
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

DO $postcheck$
DECLARE
  old_publish text;
  added boolean := false;
  fingerprint text;
  expected_table_acl constant aclitem[] := '{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}';
BEGIN
  SELECT concat_ws(',',CASE WHEN pubinsert THEN 'insert' END, CASE WHEN pubupdate THEN 'update' END,
    CASE WHEN pubdelete THEN 'delete' END, CASE WHEN pubtruncate THEN 'truncate' END)
  INTO old_publish FROM pg_publication WHERE pubname='supabase_realtime';
  IF FOUND THEN
    ALTER PUBLICATION supabase_realtime SET (publish='insert');
    IF NOT EXISTS (SELECT FROM pg_publication_tables
      WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='messages') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
      added := true;
    END IF;
  END IF;

  IF EXISTS (SELECT FROM public.batches b WHERE NOT EXISTS (
      SELECT FROM public.chat_rooms r WHERE r.type='group' AND r.batch_id=b.id))
    OR EXISTS (
      SELECT r.id, a.user_id FROM public.chat_rooms r JOIN (
        SELECT batch_id,mentor_id AS user_id FROM public.batch_mentors
        UNION ALL SELECT batch_id,user_id FROM public.enrollments WHERE status IN ('aktif','lulus')
      ) a ON a.batch_id=r.batch_id AND a.user_id IS NOT NULL WHERE r.type='group'
      EXCEPT SELECT room_id,user_id FROM public.chat_participants
    ) OR (old_publish IS NOT NULL AND (
      NOT EXISTS (SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='messages')
      OR NOT EXISTS (SELECT FROM pg_publication WHERE pubname='supabase_realtime'
        AND pubinsert AND NOT pubupdate AND NOT pubdelete AND NOT pubtruncate)
    ))
  THEN RAISE EXCEPTION 'chat_batch_v1 postcheck: incomplete backfill or realtime publication'; END IF;

  IF EXISTS (
    SELECT FROM pg_class c WHERE c.oid IN ('public.chat_rooms'::regclass,'public.chat_participants'::regclass,'public.messages'::regclass)
    AND (c.relacl IS NULL OR NOT (c.relacl @> expected_table_acl AND c.relacl <@ expected_table_acl))
  ) OR EXISTS (
    SELECT FROM pg_attribute a WHERE a.attrelid IN ('public.chat_rooms'::regclass,'public.chat_participants'::regclass,'public.messages'::regclass)
    AND a.attacl IS DISTINCT FROM CASE
      WHEN a.attrelid='public.chat_participants'::regclass AND a.attname='last_read_at' THEN '{authenticated=w/postgres}'::aclitem[]
      WHEN a.attrelid='public.messages'::regclass AND a.attname IN ('room_id','sender_id','content') THEN '{authenticated=a/postgres}'::aclitem[]
      ELSE NULL END
  ) OR EXISTS (
    SELECT FROM (VALUES
      ('public.app_can_access_chat_room(uuid,boolean)'::regprocedure,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'::aclitem[]),
      ('public.get_or_create_direct_chat_room(uuid)'::regprocedure,'{postgres=X/postgres,authenticated=X/postgres}'::aclitem[]),
      ('public.chat_ensure_my_rooms_v1()'::regprocedure,'{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}'::aclitem[]),
      ('public.chat_batch_v1_valid_pair(uuid,uuid)'::regprocedure,'{postgres=X/postgres}'::aclitem[]),
      ('public.chat_batch_v1_can_read_participant(uuid,uuid)'::regprocedure,'{postgres=X/postgres,authenticated=X/postgres}'::aclitem[])
    ) ACL(routine, expected) JOIN pg_proc f ON f.oid=acl.routine
    WHERE f.proacl IS NULL OR NOT (f.proacl @> acl.expected AND f.proacl <@ acl.expected)
  ) THEN RAISE EXCEPTION 'chat_batch_v1 postcheck: unexpected table, column or routine ACL'; END IF;

  -- Check effective rights as well as the direct ACL rows above.
  IF EXISTS (
    SELECT FROM pg_class c CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),
      ('REFERENCES'),('TRIGGER'),('MAINTAIN')) AS p(priv)
    WHERE c.oid IN ('public.chat_rooms'::regclass,'public.chat_participants'::regclass,'public.messages'::regclass)
      AND (has_table_privilege('anon',c.oid,p.priv) OR has_table_privilege('authenticated',c.oid,p.priv)<>(p.priv='SELECT'))
  ) OR EXISTS (
    SELECT FROM pg_attribute a CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('REFERENCES')) AS p(priv)
    WHERE a.attnum>0 AND NOT a.attisdropped
      AND a.attrelid IN ('public.chat_rooms'::regclass,'public.chat_participants'::regclass,'public.messages'::regclass)
      AND (has_column_privilege('anon',a.attrelid,a.attnum,p.priv)
           OR has_column_privilege('authenticated',a.attrelid,a.attnum,p.priv)<>(p.priv='SELECT'
             OR (p.priv='UPDATE' AND a.attrelid='public.chat_participants'::regclass AND a.attname='last_read_at')
             OR (p.priv='INSERT' AND a.attrelid='public.messages'::regclass AND a.attname IN ('room_id','sender_id','content'))))
  ) THEN RAISE EXCEPTION 'chat_batch_v1 postcheck: unexpected effective browser privileges'; END IF;

  -- Keep old publication flags and membership ownership for an exact rollback.
  old_publish := coalesce(old_publish,'absent');
  SELECT c.fingerprint INTO fingerprint FROM pg_temp.chat_batch_v1_catalog c;
  EXECUTE format('COMMENT ON INDEX public.chat_batch_v1_one_group IS %L',
    'chat_batch_v1:' || added::text || ':' || old_publish || ':' || md5(fingerprint || ':' || added::text || ':' || old_publish));
END
$postcheck$;
DROP VIEW pg_temp.chat_batch_v1_catalog;
NOTIFY pgrst, 'reload schema';
COMMIT;
