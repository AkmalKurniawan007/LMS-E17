-- PostgreSQL 17; synthetic IDs only. Placement payment guard is not simulated.
-- Roles are cluster-wide; fixture databases share the same isolated cluster.
DO $$ BEGIN
  IF to_regrole('anon') IS NULL THEN CREATE ROLE anon; END IF;
  IF to_regrole('authenticated') IS NULL THEN CREATE ROLE authenticated; END IF;
  IF to_regrole('service_role') IS NULL THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE TYPE public.user_role AS ENUM ('admin','mentor','siswa');
CREATE TYPE public.enrollment_status AS ENUM ('aktif','lulus','tidak lulus','mengundurkan diri','tidak_lulus','mengundurkan_diri','nonaktif');
CREATE TYPE public.chat_room_type AS ENUM ('direct','group');
CREATE TABLE public.users (id uuid PRIMARY KEY, role public.user_role);
CREATE TABLE public.batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), program_id uuid, name varchar NOT NULL,
  start_date date, end_date date, timezone varchar, quiz_weight numeric, task_weight numeric,
  created_at timestamptz DEFAULT now(), status varchar, certificate_template_url text
);
CREATE TABLE public.batch_mentors (
  batch_id uuid REFERENCES public.batches, mentor_id uuid REFERENCES public.users,
  PRIMARY KEY (batch_id,mentor_id)
);
CREATE TABLE public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES public.users,
  batch_id uuid REFERENCES public.batches, status public.enrollment_status, status_reason text,
  final_grade numeric, attendance_percentage numeric, created_at timestamptz DEFAULT now(),
  enrollment_source text, checkout_order_id uuid, tier text
);
CREATE TABLE public.chat_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type public.chat_room_type NOT NULL, name text,
  batch_id uuid REFERENCES public.batches ON DELETE CASCADE, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.chat_participants (
  room_id uuid REFERENCES public.chat_rooms ON DELETE CASCADE,
  user_id uuid REFERENCES public.users ON DELETE CASCADE,
  joined_at timestamptz DEFAULT now(), last_read_at timestamptz DEFAULT now(), PRIMARY KEY (room_id,user_id)
);
CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), room_id uuid REFERENCES public.chat_rooms ON DELETE CASCADE,
  sender_id uuid REFERENCES public.users ON DELETE CASCADE, content text NOT NULL, created_at timestamptz DEFAULT now()
);
GRANT ALL ON public.chat_rooms, public.chat_participants, public.messages TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE, MAINTAIN ON public.batches, public.batch_mentors, public.enrollments TO anon, authenticated;
GRANT ALL ON public.batches, public.batch_mentors, public.enrollments TO service_role;
ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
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
-- Preserve the CRLF bytes in Production prosrc even though this file uses LF.
CREATE OR REPLACE FUNCTION public.app_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS E'\r\n  select coalesce((select u.role = ''admin'' from public.users u where u.id = auth.uid()), false)\r\n';
CREATE OR REPLACE FUNCTION public.app_my_role() RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS E'\r\n  select u.role from public.users u where u.id = auth.uid()\r\n';
CREATE OR REPLACE FUNCTION public.app_is_active_student(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $function$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'aktif'
  );
$function$;
CREATE OR REPLACE FUNCTION public.app_is_graduated_student(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $function$
  SELECT public.app_my_role() = 'siswa' AND EXISTS (
    SELECT FROM public.enrollments e WHERE e.batch_id = p_batch_id AND e.user_id = auth.uid() AND e.status = 'lulus'
  );
$function$;
CREATE OR REPLACE FUNCTION public.app_is_assigned_mentor(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET row_security TO 'off' AS $function$
  SELECT public.app_my_role() = 'mentor' AND EXISTS (
    SELECT FROM public.batch_mentors m WHERE m.batch_id = p_batch_id AND m.mentor_id = auth.uid()
  );
$function$;
CREATE OR REPLACE FUNCTION public.app_can_manage_batch(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT public.app_is_admin() OR public.app_is_assigned_mentor(p_batch_id);
$function$;
CREATE OR REPLACE FUNCTION public.app_can_view_batch(p_batch_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO '' AS $function$
  SELECT public.app_can_manage_batch(p_batch_id) OR public.app_is_active_student(p_batch_id) OR public.app_is_graduated_student(p_batch_id);
$function$;
REVOKE ALL ON FUNCTION public.app_is_admin(), public.app_my_role(), public.app_is_active_student(uuid),
  public.app_is_graduated_student(uuid), public.app_is_assigned_mentor(uuid), public.app_can_manage_batch(uuid),
  public.app_can_view_batch(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_is_admin(), public.app_my_role(), public.app_is_active_student(uuid),
  public.app_is_graduated_student(uuid), public.app_is_assigned_mentor(uuid), public.app_can_manage_batch(uuid),
  public.app_can_view_batch(uuid) TO authenticated, service_role;
ALTER TABLE public.batch_mentors ENABLE ROW LEVEL SECURITY;
CREATE POLICY lms_scope_admin ON public.batch_mentors FOR ALL USING (public.app_is_admin());
CREATE POLICY lms_scope_batch_read ON public.batch_mentors FOR SELECT USING (public.app_can_view_batch(batch_id));
CREATE PUBLICATION supabase_realtime;

CREATE FUNCTION pg_temp.id(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
INSERT INTO public.users SELECT pg_temp.id(n), r::public.user_role FROM (VALUES
  (1,'admin'),(2,'mentor'),(3,'mentor'),(4,'siswa'),(5,'siswa'),(6,'siswa'),(7,'siswa'),(8,NULL),
  (9,'siswa'),(10,'siswa'),(11,'siswa'),(12,'siswa'),(13,'siswa')) AS u(n,r);
INSERT INTO public.batches (id,name) VALUES (pg_temp.id(101),'A'),(pg_temp.id(102),'B');
INSERT INTO public.batch_mentors VALUES (pg_temp.id(101),pg_temp.id(2));
INSERT INTO public.enrollments (user_id,batch_id,status,tier)
SELECT pg_temp.id(u),pg_temp.id(b),s::public.enrollment_status,t FROM (VALUES
  (4,101,'aktif','expert'),(5,101,'aktif','complete'),(6,101,'lulus','complete'),
  (7,101,'mengundurkan diri','complete'),(8,101,'aktif','expert'),(9,102,'aktif','expert'),
  (10,101,'nonaktif','expert'),(11,101,'tidak lulus','complete'),(12,101,'tidak_lulus','complete'),
  (13,101,'mengundurkan_diri','complete')) AS e(u,b,s,t);
INSERT INTO public.chat_rooms (id,type,name,batch_id) VALUES (pg_temp.id(201),'group','Existing A',pg_temp.id(101)),
  (pg_temp.id(202),'direct',NULL,NULL);
-- Stale participant rows must not grant access to group A.
INSERT INTO public.chat_participants (room_id,user_id) SELECT pg_temp.id(201),pg_temp.id(n)
  FROM unnest(ARRAY[3,7,8,10,11,12,13]) n;
INSERT INTO public.chat_participants (room_id,user_id) VALUES
  (pg_temp.id(202),pg_temp.id(2)),(pg_temp.id(202),pg_temp.id(6));
INSERT INTO public.messages (id,room_id,sender_id,content) VALUES
  (pg_temp.id(301),pg_temp.id(201),pg_temp.id(2),'group message'),
  (pg_temp.id(302),pg_temp.id(202),pg_temp.id(2),'direct message');

CREATE FUNCTION pg_temp.ok(value boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;
-- Assert the raw source matches the coordinator's read-only Production capture.
SELECT pg_temp.ok(md5(prosrc)=expected, 'fixture helper matches Production: ' || h.signature)
FROM (VALUES ('public.app_is_admin()', '900fe66c6d1834ba4e84da55a3222be8'),
             ('public.app_my_role()', '6e4f6dff524d133049614584659709d5')) h(signature,expected)
LEFT JOIN pg_proc ON oid=to_regprocedure(h.signature);

-- As the authenticated or anon database role, return row count (-1 for permission denial).
-- The subtransaction also isolates any writes used to probe rights.
CREATE FUNCTION pg_temp.probe(actor integer, stmt text, db_role name DEFAULT 'authenticated')
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE affected integer;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(pg_temp.id(actor)::text,''), true);
    EXECUTE format('SET LOCAL ROLE %I',db_role);
    EXECUTE stmt;
    GET DIAGNOSTICS affected = ROW_COUNT;
    RAISE SQLSTATE 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
    WHEN insufficient_privilege THEN affected := -1;
  END;
  RETURN affected;
END $$;
CREATE FUNCTION pg_temp.group_message(actor integer) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.probe(actor, format('SELECT 1 FROM public.messages WHERE id=%L',pg_temp.id(301)))
$$;
CREATE FUNCTION pg_temp.send(actor integer, room integer, sender integer) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.probe(actor, format('INSERT INTO public.messages (room_id,sender_id,content) VALUES (%L,%L,%L)',
    pg_temp.id(room),pg_temp.id(sender),'synthetic new message'))
$$;
CREATE FUNCTION pg_temp.join_group(actor integer) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.probe(actor,format('INSERT INTO public.chat_participants(room_id,user_id) VALUES (%L,%L)',
    pg_temp.id(201),pg_temp.id(actor)))
$$;
-- Independent rollback observer; ignores rows deliberately retained by rollback.
CREATE FUNCTION pg_temp.catalog() RETURNS jsonb LANGUAGE sql AS $$
  WITH rels AS (SELECT oid,relname,relacl,relrowsecurity,relforcerowsecurity FROM pg_class
    WHERE relnamespace='public'::regnamespace AND relname IN
      ('chat_rooms','chat_participants','messages','batches','batch_mentors','enrollments'))
  SELECT jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p
     WHERE schemaname='public' AND tablename IN (SELECT relname FROM rels)),
    (SELECT jsonb_agg(jsonb_build_array(relname,relrowsecurity,relforcerowsecurity,
      (SELECT jsonb_agg(a::text ORDER BY a::text) FROM unnest(relacl) a)) ORDER BY relname) FROM rels),
    (SELECT jsonb_agg(jsonb_build_array(relname,attname,attacl) ORDER BY relname,attnum)
     FROM pg_attribute JOIN rels ON oid=attrelid WHERE attnum>0 AND NOT attisdropped),
    (SELECT jsonb_agg(to_jsonb(f) ORDER BY oid) FROM pg_proc f WHERE pronamespace='public'::regnamespace),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY tgrelid,tgname) FROM pg_trigger t WHERE tgrelid IN (SELECT oid FROM rels)),
    (SELECT jsonb_agg(pg_get_indexdef(indexrelid) ORDER BY indexrelid) FROM pg_index WHERE indrelid IN (SELECT oid FROM rels)),
    (SELECT jsonb_agg(to_jsonb(c) ORDER BY oid) FROM pg_constraint c WHERE conrelid IN (SELECT oid FROM rels)),
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY pubname) FROM pg_publication p),
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY pubname,schemaname,tablename) FROM pg_publication_tables t)
  )
$$;
