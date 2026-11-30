-- Shared-database rollback for 02_shared_apply.sql. Run as postgres.
-- Aborts if any Kurikulum -> Modul placement exists (its data would be lost).
-- Restores the captured sync, list and manual-save definitions (02 also patches the manual save RPC).
BEGIN;
SET LOCAL search_path = '';
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF current_user <> 'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN
    RAISE EXCEPTION 'Rollback must run as postgres on PostgreSQL 17';
  END IF;
END $$;

LOCK TABLE public.course_module_lessons, public.marketing_program_curriculum IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE n bigint;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.course_module_lessons'::regclass
    AND attname='curriculum_source_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'curriculum_source_id is absent; 02 is not applied (or partly rolled back). Stop for review';
  END IF;
  EXECUTE 'SELECT count(*) FROM public.course_module_lessons WHERE curriculum_source_id IS NOT NULL' INTO n;
  IF n > 0 THEN
    RAISE EXCEPTION 'Rollback aborted: % linked Kurikulum module placement(s) exist', n;
  END IF;
END $$;

DROP TRIGGER trg_guard_curriculum_module_unpublish ON public.course_module_lessons;
DROP TRIGGER trg_guard_curriculum_module_source ON public.marketing_program_curriculum;

-- Captured pre-02 definitions (byte-exact, including the sync body's CRLF line endings).
CREATE OR REPLACE FUNCTION public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text DEFAULT 'pull_from_lms'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_lms_id uuid;
  v_count integer := 0;
  r_sess RECORD;
  r_curr RECORD;
BEGIN
 IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(),false) THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 IF p_direction IS NULL OR p_direction NOT IN ('pull_from_lms','push_to_lms') THEN RAISE EXCEPTION 'Invalid direction' USING ERRCODE='22023'; END IF;
  SELECT lms_program_id INTO v_lms_id
  FROM public.marketing_programs
  WHERE id = p_marketing_program_id;

  IF v_lms_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Program marketing belum dipetakan ke program LMS (lms_program_id kosong)');
  END IF;

  IF p_direction = 'pull_from_lms' THEN
    FOR r_sess IN
      SELECT id, title, description, order_number, video_url, preview_video_url, duration
      FROM public.program_sessions
      WHERE program_id = v_lms_id
      ORDER BY order_number ASC
    LOOP
      IF EXISTS (SELECT 1 FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number)) THEN
        UPDATE public.marketing_program_curriculum
        SET
          program_session_id = r_sess.id,
          title = r_sess.title,
          description = COALESCE(r_sess.description, description),
          duration = COALESCE(r_sess.duration, duration),
          video_url = COALESCE(r_sess.video_url, video_url),
          preview_video_url = COALESCE(r_sess.preview_video_url, preview_video_url),
          sort_order = r_sess.order_number,
          updated_at = now()
        WHERE program_id = p_marketing_program_id
          AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number);
      ELSE
        INSERT INTO public.marketing_program_curriculum (
          program_id,
          program_session_id,
          title,
          description,
          duration,
          video_url,
          preview_video_url,
          sort_order,
          access_tiers
        ) VALUES (
          p_marketing_program_id,
          r_sess.id,
          r_sess.title,
          r_sess.description,
          COALESCE(r_sess.duration, '15:00'),
          r_sess.video_url,
          r_sess.preview_video_url,
          r_sess.order_number,
          ARRAY['junior', 'expert', 'bootcamp']::text[]
        );
      END IF;
      v_count := v_count + 1;
    END LOOP;
  ELSIF p_direction = 'push_to_lms' THEN
    FOR r_curr IN
      SELECT id, title, description, sort_order, video_url, preview_video_url, duration, program_session_id
      FROM public.marketing_program_curriculum
      WHERE program_id = p_marketing_program_id
      ORDER BY sort_order ASC
    LOOP
      IF r_curr.program_session_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.program_sessions WHERE id = r_curr.program_session_id) THEN
        UPDATE public.program_sessions
        SET
          title = r_curr.title,
          description = COALESCE(r_curr.description, description),
          duration = COALESCE(r_curr.duration, duration),
          video_url = COALESCE(r_curr.video_url, video_url),
          preview_video_url = COALESCE(r_curr.preview_video_url, preview_video_url),
          order_number = r_curr.sort_order
        WHERE id = r_curr.program_session_id;
      ELSIF EXISTS (SELECT 1 FROM public.program_sessions WHERE program_id = v_lms_id AND order_number = r_curr.sort_order) THEN
        UPDATE public.program_sessions
        SET
          title = r_curr.title,
          description = COALESCE(r_curr.description, description),
          duration = COALESCE(r_curr.duration, duration),
          video_url = COALESCE(r_curr.video_url, video_url),
          preview_video_url = COALESCE(r_curr.preview_video_url, preview_video_url)
        WHERE program_id = v_lms_id AND order_number = r_curr.sort_order;

        UPDATE public.marketing_program_curriculum
        SET program_session_id = (SELECT id FROM public.program_sessions WHERE program_id = v_lms_id AND order_number = r_curr.sort_order LIMIT 1)
        WHERE id = r_curr.id;
      ELSE
        INSERT INTO public.program_sessions (
          program_id,
          order_number,
          title,
          description,
          format,
          video_url,
          preview_video_url,
          duration
        ) VALUES (
          v_lms_id,
          r_curr.sort_order,
          r_curr.title,
          r_curr.description,
          'online',
          r_curr.video_url,
          r_curr.preview_video_url,
          r_curr.duration
        ) RETURNING id INTO r_sess.id;

        UPDATE public.marketing_program_curriculum
        SET program_session_id = r_sess.id
        WHERE id = r_curr.id;
      END IF;
      v_count := v_count + 1;
    END LOOP;
  END IF;

  UPDATE public.marketing_programs
  SET
    sessions_count = (SELECT COUNT(*) FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id),
    updated_at = now()
  WHERE id = p_marketing_program_id;

  RETURN jsonb_build_object('success', true, 'direction', p_direction, 'synced_count', v_count);
END;
$function$;
CREATE OR REPLACE FUNCTION public.admin_list_course_modules_v1(p_program_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_program_id IS NULL THEN RAISE EXCEPTION 'Program ID required' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.marketing_programs WHERE id=p_program_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program tidak ditemukan' USING ERRCODE='P0002'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.sort_order,m.id),'[]'::jsonb) INTO result FROM (
    SELECT c.id,c.program_id,c.title,c.description,c.price_idr,c.sort_order,c.is_published,c.created_at,c.updated_at,
      (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.sort_order,l.id),'[]'::jsonb) FROM (
        SELECT x.id,x.program_id,x.module_id,x.title,x.description,x.video_url,x.sort_order,x.is_published,x.created_at,x.updated_at
        FROM public.course_module_lessons x WHERE x.module_id=c.id AND x.program_id=p_program_id
      ) l) AS lessons
    FROM public.course_modules c WHERE c.program_id=p_program_id
  ) m;
  RETURN result;
END $function$;
CREATE OR REPLACE FUNCTION public.admin_save_course_module_lesson_v1(p_program_id uuid, p_module_id uuid, p_lesson_id uuid, p_title text, p_description text, p_video_url text, p_sort_order integer, p_is_published boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r public.course_module_lessons%ROWTYPE; authority text; port text; host text;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  p_title:=regexp_replace(p_title,'^[[:space:]]+|[[:space:]]+$','','g');
  p_description:=nullif(regexp_replace(p_description,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  p_video_url:=nullif(regexp_replace(p_video_url,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  IF p_program_id IS NULL OR p_module_id IS NULL OR p_title IS NULL OR length(p_title) NOT BETWEEN 1 AND 255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_title,'') ch)>255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_description,'') ch)>5000
    OR p_sort_order IS NULL OR p_sort_order NOT BETWEEN 0 AND 1000000 OR p_is_published IS NULL
    OR (p_video_url IS NOT NULL AND ((SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_video_url,'') ch)>2048 OR p_video_url !~* '^https?://([a-z0-9_][a-z0-9_.-]*|\[[0-9a-f:.]+\])(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
      OR p_video_url ~ '[\\[:cntrl:]]')) THEN
    RAISE EXCEPTION 'Invalid lesson payload (title/description/video URL/sort/publication)' USING ERRCODE='22023';
  END IF;
  IF p_video_url IS NOT NULL THEN
    authority:=substring(p_video_url FROM '(?i)^https?://([^/?#]+)');
    port:=substring(authority FROM ':([0-9]+)$');
    IF port IS NOT NULL AND port::integer>65535 THEN RAISE EXCEPTION 'Invalid video URL port' USING ERRCODE='22023'; END IF;
    IF left(authority,1)='[' THEN
      host:=substring(authority FROM '^\[([^]]+)\]');
      BEGIN
        IF family(host::inet)<>6 THEN RAISE EXCEPTION 'Not IPv6'; END IF;
      EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid video URL host' USING ERRCODE='22023'; END;
    ELSE
      host:=rtrim(regexp_replace(authority,':[0-9]+$',''),'.');
      -- WHATWG treats a numeric final label as an IPv4 address, not a domain.
      -- Accept conventional dotted-decimal IPv4 only (no ambiguous octal/hex).
      IF host ~* '(^|\.)([0-9]+|0x[0-9a-f]+)$' THEN
        BEGIN
          IF host !~ '^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$' OR family(host::inet)<>4 THEN
            RAISE EXCEPTION 'Invalid IPv4';
          END IF;
        EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Invalid video URL host' USING ERRCODE='22023'; END;
      END IF;
    END IF;
  END IF;
  -- Lock the parent BEFORE the lesson: serializes with module publish/archive.
  -- Existing invoker trigger still validates publication during INSERT/UPDATE.
  PERFORM 1 FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Modul induk tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
  IF p_lesson_id IS NULL THEN
    INSERT INTO public.course_module_lessons(program_id,module_id,title,description,video_url,sort_order,is_published)
      VALUES(p_program_id,p_module_id,p_title,p_description,p_video_url,p_sort_order,p_is_published) RETURNING * INTO r;
  ELSE
    PERFORM 1 FROM public.course_module_lessons WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pelajaran tidak ditemukan atau tidak cocok dengan modul/program' USING ERRCODE='P0002'; END IF;
    UPDATE public.course_module_lessons SET title=p_title,description=p_description,video_url=p_video_url,sort_order=p_sort_order,is_published=p_is_published,updated_at=clock_timestamp()
      WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'module_id',r.module_id,'title',r.title,'description',r.description,'video_url',r.video_url,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Urutan pelajaran duplikat dalam modul' USING ERRCODE='23505';
END $function$;

REVOKE ALL ON FUNCTION public.sync_curriculum_lms_and_marketing(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sync_curriculum_lms_and_marketing(uuid,text) TO authenticated,service_role;
REVOKE ALL ON FUNCTION public.admin_list_course_modules_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_list_course_modules_v1(uuid) TO authenticated;

DROP FUNCTION public.admin_save_linked_curriculum_module_lesson_v1(uuid,uuid,uuid,text,text,integer,boolean,timestamptz,boolean);
DROP FUNCTION public.admin_set_curriculum_module_v1(uuid,uuid,uuid,uuid,uuid,boolean,timestamptz,boolean,boolean);
DROP FUNCTION public.guard_curriculum_module_unpublish_v1();
DROP FUNCTION public.push_linked_curriculum_module_source_v1(uuid,uuid,uuid,jsonb);
DROP FUNCTION public.guard_curriculum_module_source_v1();
DROP TABLE public.curriculum_module_push_permits;
DROP FUNCTION public.valid_curriculum_module_video_v1(text);

ALTER TABLE public.course_module_lessons
  DROP CONSTRAINT curriculum_lesson_no_separate_url,
  DROP CONSTRAINT fk_module_lesson_curriculum_source,
  DROP CONSTRAINT curriculum_lesson_source_unique,
  DROP COLUMN curriculum_source_id;
ALTER TABLE public.marketing_program_curriculum DROP CONSTRAINT curriculum_id_program_unique;

DO $$
BEGIN
  IF has_function_privilege('anon','public.sync_curriculum_lms_and_marketing(uuid,text)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.sync_curriculum_lms_and_marketing(uuid,text)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.sync_curriculum_lms_and_marketing(uuid,text)','EXECUTE')
    OR has_function_privilege('anon','public.admin_list_course_modules_v1(uuid)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.admin_list_course_modules_v1(uuid)','EXECUTE')
    OR has_function_privilege('service_role','public.admin_list_course_modules_v1(uuid)','EXECUTE')
    OR EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
      AND p.oid IN ('public.sync_curriculum_lms_and_marketing(uuid,text)'::regprocedure,'public.admin_list_course_modules_v1(uuid)'::regprocedure)
      AND EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0)) THEN
    RAISE EXCEPTION 'Restored function ACL is not the captured baseline';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
