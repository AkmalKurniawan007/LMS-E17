-- Applied to the shared Supabase database as migration 20261128161941 (curriculum_module_link_v1).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 2434ce5dc932b6d699db99c5597d567a.
-- Shared-database apply. Run as postgres only after operator review and approved rollout.
BEGIN;
SET LOCAL search_path = '';
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF current_user <> 'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
    OR NOT has_table_privilege('service_role','public.course_module_lessons','SELECT')
    OR NOT has_table_privilege('service_role','public.course_modules','SELECT')
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r(role_name)
      WHERE has_any_column_privilege(r.role_name,'public.course_module_lessons','INSERT,UPDATE')
        OR has_table_privilege(r.role_name,'public.course_module_lessons','DELETE,TRUNCATE'))
    OR NOT has_column_privilege('service_role','public.marketing_program_curriculum','video_url','SELECT')
    OR has_column_privilege('anon','public.marketing_program_curriculum','video_url','SELECT')
    OR has_column_privilege('authenticated','public.marketing_program_curriculum','video_url','SELECT')
    OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.course_module_lessons'::regclass
      AND conname='fk_course_module_lessons_module_program' AND convalidated
      AND pg_get_constraintdef(oid)='FOREIGN KEY (module_id, program_id) REFERENCES public.course_modules(id, program_id) ON DELETE CASCADE')
    OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.marketing_program_curriculum'::regclass
      AND convalidated AND pg_get_constraintdef(oid)='FOREIGN KEY (program_session_id) REFERENCES public.program_sessions(id) ON DELETE SET NULL')
    OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.admin_list_course_modules_v1(uuid)'::regprocedure
      AND prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'Unexpected curriculum/module baseline; stop for review';
  END IF;
END $$;

ALTER TABLE public.marketing_program_curriculum ADD CONSTRAINT curriculum_id_program_unique UNIQUE(id,program_id);
ALTER TABLE public.course_module_lessons
  ADD COLUMN curriculum_source_id uuid,
  ADD CONSTRAINT curriculum_lesson_source_unique UNIQUE(curriculum_source_id),
  ADD CONSTRAINT fk_module_lesson_curriculum_source FOREIGN KEY(curriculum_source_id,program_id)
    REFERENCES public.marketing_program_curriculum(id,program_id) ON DELETE RESTRICT,
  ADD CONSTRAINT curriculum_lesson_no_separate_url CHECK(curriculum_source_id IS NULL OR video_url IS NULL);

-- Match the existing manual lesson RPC's accepted URL envelope, with a required value.
CREATE FUNCTION public.valid_curriculum_module_video_v1(url text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE authority text; host text; port text;
BEGIN
  url := regexp_replace(url,'^[[:space:]]+|[[:space:]]+$','','g');
  IF url IS NULL OR url !~* '^https?://([a-z0-9_][a-z0-9_.-]*|\[[0-9a-f:.]+\])(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
    OR url ~ '[\\[:cntrl:]]'
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(url,'') ch)>2048 THEN
    RETURN false;
  END IF;
  authority:=substring(url FROM '(?i)^https?://([^/?#]+)');
  port:=substring(authority FROM ':([0-9]+)$');
  IF port IS NOT NULL AND port::int>65535 THEN RETURN false; END IF;
  IF left(authority,1)='[' THEN
    host:=substring(authority FROM '^\[([^]]+)\]');
    RETURN family(host::inet)=6;
  END IF;
  host:=rtrim(regexp_replace(authority,':[0-9]+$',''),'.');
  IF host ~* '(^|\.)([0-9]+|0x[0-9a-f]+)$' THEN
    RETURN host ~ '^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$' AND family(host::inet)=4;
  END IF;
  RETURN true;
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.valid_curriculum_module_video_v1(text) FROM PUBLIC,anon,authenticated,service_role;

-- A transactional, one-use permit for binding a source to the blueprint just inserted by Push.
-- Direct Admin writes cannot mint permits; no session GUC or caller-supplied token is trusted.
CREATE TABLE public.curriculum_module_push_permits (
  curriculum_id uuid PRIMARY KEY,
  new_session_id uuid NOT NULL
);
REVOKE ALL ON public.curriculum_module_push_permits FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.guard_curriculum_module_source_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (NEW.program_session_id IS DISTINCT FROM OLD.program_session_id OR
      (NEW.video_url IS DISTINCT FROM OLD.video_url AND NOT public.valid_curriculum_module_video_v1(NEW.video_url)))
    AND EXISTS (SELECT 1 FROM public.course_module_lessons WHERE curriculum_source_id=OLD.id) THEN
    IF NEW.program_session_id IS DISTINCT FROM OLD.program_session_id THEN
      IF (to_jsonb(NEW) - ARRAY['program_session_id','updated_at']) IS NOT DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['program_session_id','updated_at']) THEN
        IF OLD.program_session_id IS NULL AND NEW.program_session_id IS NOT NULL THEN
          DELETE FROM public.curriculum_module_push_permits
          WHERE curriculum_id=OLD.id AND new_session_id=NEW.program_session_id;
          IF FOUND THEN RETURN NEW; END IF;
        ELSIF NEW.program_session_id IS NULL AND NOT EXISTS (
          SELECT 1 FROM public.program_sessions WHERE id=OLD.program_session_id
        ) THEN
          -- The validated FK sets this to NULL after the referenced row is actually deleted.
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'Sesi LMS sumber video Paket 1 tidak dapat diganti dengan sesi lain.' USING ERRCODE='23514';
    END IF;
    RAISE EXCEPTION 'Video Full yang terhubung ke modul harus memiliki URL yang valid. Lepaskan dari modul terlebih dahulu jika ingin mengosongkannya.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_curriculum_module_source_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_curriculum_module_source BEFORE UPDATE OF video_url,program_session_id ON public.marketing_program_curriculum
FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_module_source_v1();

CREATE FUNCTION public.push_linked_curriculum_module_source_v1(p_program_id uuid,p_curriculum_id uuid,p_lms_id uuid,p_snapshot jsonb)
RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE src public.marketing_program_curriculum%ROWTYPE; new_id uuid; destination_ids uuid[];
BEGIN
  SELECT * INTO src FROM public.marketing_program_curriculum
  WHERE id=p_curriculum_id AND program_id=p_program_id FOR UPDATE;
  -- The legacy branch consumes the cursor row. Compare values, not just the mutable timestamp.
  IF NOT FOUND OR to_jsonb(src) IS DISTINCT FROM p_snapshot THEN
    RAISE EXCEPTION 'Kurikulum berubah. Muat ulang sebelum mendorong ke LMS.' USING ERRCODE='40001';
  END IF;
  -- Match the legacy exact/position branches, including every row in a duplicate slot.
  -- Lock the FK targets against new mappings, then the current sources against placement.
  destination_ids := ARRAY(
    SELECT s.id FROM public.program_sessions s
    WHERE s.id=src.program_session_id OR (s.program_id=p_lms_id AND s.order_number=src.sort_order AND
      NOT EXISTS (SELECT 1 FROM public.program_sessions exact WHERE exact.id=src.program_session_id))
    ORDER BY s.id FOR UPDATE OF s
  );
  PERFORM 1 FROM public.marketing_program_curriculum c
  WHERE c.program_session_id=ANY(destination_ids) ORDER BY c.id FOR UPDATE OF c;
  IF NOT EXISTS (SELECT 1 FROM public.course_module_lessons WHERE curriculum_source_id=src.id) THEN
    -- Read protection after the locks: a placement committed while waiting must be visible.
    IF EXISTS (
      SELECT 1 FROM public.marketing_program_curriculum c
      JOIN public.course_module_lessons l ON l.curriculum_source_id=c.id
      WHERE c.program_session_id=ANY(destination_ids)
    ) THEN
      RAISE EXCEPTION 'Sesi LMS tujuan digunakan oleh video Paket 1 lain. Periksa pemetaan atau urutan Kurikulum.' USING ERRCODE='23514';
    END IF;
    RETURN false;
  END IF;
  PERFORM 1 FROM public.marketing_programs WHERE id=p_program_id AND lms_program_id=p_lms_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pemetaan program LMS telah berubah. Muat ulang sebelum mendorong Kurikulum.' USING ERRCODE='40001'; END IF;
  IF src.sort_order IS NULL OR NOT public.valid_curriculum_module_video_v1(src.video_url) THEN
    RAISE EXCEPTION 'Urutan sesi dan URL Video Full Paket 1 harus valid sebelum mendorong ke LMS.' USING ERRCODE='23514';
  END IF;
  IF src.program_session_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.marketing_program_curriculum c JOIN public.course_module_lessons l ON l.curriculum_source_id=c.id
      WHERE c.program_session_id=src.program_session_id AND c.id<>src.id) THEN
      RAISE EXCEPTION 'Sesi LMS sumber digunakan oleh lebih dari satu video Paket 1. Periksa pemetaan Kurikulum.' USING ERRCODE='23514';
    END IF;
    UPDATE public.program_sessions SET title=src.title,description=coalesce(src.description,description),
      duration=coalesce(src.duration,duration),video_url=src.video_url,
      preview_video_url=coalesce(src.preview_video_url,preview_video_url),order_number=src.sort_order
    WHERE id=src.program_session_id AND program_id=p_lms_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Sesi sumber video Paket 1 tidak berada di program LMS yang dikonfigurasi.' USING ERRCODE='23514'; END IF;
    RETURN true;
  END IF;
  IF EXISTS (SELECT 1 FROM public.program_sessions WHERE program_id=p_lms_id AND order_number=src.sort_order) THEN
    RAISE EXCEPTION 'Urutan sesi % sudah terisi di LMS. Video Paket 1 hanya dapat disalin ke slot baru yang kosong.',src.sort_order USING ERRCODE='23514';
  END IF;
  INSERT INTO public.program_sessions(program_id,order_number,title,description,format,video_url,preview_video_url,duration)
  VALUES(p_lms_id,src.sort_order,src.title,src.description,'online',src.video_url,src.preview_video_url,src.duration)
  RETURNING id INTO new_id;
  INSERT INTO public.curriculum_module_push_permits(curriculum_id,new_session_id) VALUES(src.id,new_id);
  UPDATE public.marketing_program_curriculum SET program_session_id=new_id WHERE id=src.id;
  IF EXISTS (SELECT 1 FROM public.curriculum_module_push_permits WHERE curriculum_id=src.id) THEN
    RAISE EXCEPTION 'Penautan sesi LMS baru tidak dapat diverifikasi' USING ERRCODE='23514';
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.push_linked_curriculum_module_source_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- Preserve the installed auth/ACL and sync; replace only reviewed branches.
-- The shared body is CRLF and has compact auth checks, so normalize line endings first and
-- require every replacement to hit exactly once. Anything else aborts the whole transaction.
CREATE FUNCTION pg_temp.replace_once(src text, from_text text, to_text text, label text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  n := (length(src) - length(replace(src, from_text, ''))) / length(from_text);
  IF n <> 1 THEN
    RAISE EXCEPTION 'Sync patch "%" matched % times (expected exactly 1); stop for review', label, n;
  END IF;
  RETURN replace(src, from_text, to_text);
END $$;

DO $patch_sync$
DECLARE definition text; body text; original text; patched text; before_acl aclitem[]; before_owner oid; before_cfg text[];
  fn regprocedure := 'public.sync_curriculum_lms_and_marketing(uuid,text)'::regprocedure;
BEGIN
  SELECT pg_get_functiondef(oid), prosrc, proacl, proowner, proconfig INTO definition, body, before_acl, before_owner, before_cfg
  FROM pg_proc WHERE oid=fn AND prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""'];
  IF body IS NULL OR body NOT ILIKE '%app_is_admin()%' OR body NOT ILIKE '%auth.uid()%'
    OR has_function_privilege('anon',fn,'EXECUTE')
    OR NOT has_function_privilege('authenticated',fn,'EXECUTE') THEN
    RAISE EXCEPTION 'Unrecognized guarded curriculum sync body; stop for review';
  END IF;
  IF strpos(definition, body)=0 THEN RAISE EXCEPTION 'Sync definition does not contain its body'; END IF;
  patched := replace(replace(body, E'\r\n', E'\n'), E'\r', E'\n');

  original := $from$IF EXISTS (SELECT 1 FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number)) THEN$from$;
  patched := pg_temp.replace_once(patched, original, $to$WITH candidate AS (
        SELECT c.id FROM public.marketing_program_curriculum c
        WHERE c.program_id = p_marketing_program_id AND (
          c.program_session_id = r_sess.id OR (c.program_session_id IS NULL AND c.sort_order = r_sess.order_number
            AND NOT EXISTS (SELECT 1 FROM public.course_module_lessons l WHERE l.curriculum_source_id=c.id)))
        ORDER BY (c.program_session_id IS NOT DISTINCT FROM r_sess.id) DESC, c.id
        LIMIT 1 FOR UPDATE OF c
      )$to$, 'pull match');
  patched := pg_temp.replace_once(patched, 'AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number);',
    'AND id = (SELECT id FROM candidate);', 'pull update predicate');
  patched := pg_temp.replace_once(patched, E'      ELSE\n        INSERT INTO public.marketing_program_curriculum (',
    E'      IF NOT FOUND THEN\n        INSERT INTO public.marketing_program_curriculum (', 'pull insert branch');
  patched := pg_temp.replace_once(patched, 'SELECT id, title, description, sort_order, video_url, preview_video_url, duration, program_session_id',
    'SELECT *', 'push row projection');
  patched := pg_temp.replace_once(patched, E'  r_sess RECORD;', E'  r_sess RECORD;\n  v_new_session_id uuid;', 'declare session id');
  -- The historical blueprint schema has no unique slot constraint. Serialize Push with blueprint writers.
  original := $from$ELSIF p_direction = 'push_to_lms' THEN$from$;
  patched := pg_temp.replace_once(patched, original, original || $push$
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'Dorong ke LMS memerlukan transaksi Read Committed.' USING ERRCODE='25000';
    END IF;
    LOCK TABLE public.program_sessions IN SHARE ROW EXCLUSIVE MODE;$push$, 'push lock');
  patched := pg_temp.replace_once(patched, 'IF r_curr.program_session_id IS NOT NULL AND EXISTS',
$push$IF public.push_linked_curriculum_module_source_v1(p_marketing_program_id,r_curr.id,v_lms_id,to_jsonb(r_curr)) THEN
        v_count := v_count + 1;
        CONTINUE;
      END IF;
      IF r_curr.program_session_id IS NOT NULL AND EXISTS$push$, 'push linked branch');
  patched := pg_temp.replace_once(patched, 'RETURNING id INTO r_sess.id;', 'RETURNING id INTO v_new_session_id;', 'push returning');
  patched := pg_temp.replace_once(patched, E'SET program_session_id = r_sess.id\n        WHERE id = r_curr.id;',
    E'SET program_session_id = v_new_session_id\n        WHERE id = r_curr.id;', 'push mapping update');
  IF patched = replace(replace(body, E'\r\n', E'\n'), E'\r', E'\n') OR strpos(patched, E'\r')<>0 THEN
    RAISE EXCEPTION 'Sync patch produced an unexpected body';
  END IF;
  EXECUTE pg_temp.replace_once(definition, body, patched, 'definition body');

  -- Fail closed if replacing the function changed anything except its body.
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=fn AND prosecdef AND proowner=before_owner
      AND proconfig IS NOT DISTINCT FROM before_cfg AND proacl IS NOT DISTINCT FROM before_acl
      AND prosrc LIKE '%push_linked_curriculum_module_source_v1%' AND prosrc LIKE '%app_is_admin()%' AND prosrc LIKE '%auth.uid()%')
    OR has_function_privilege('anon',fn,'EXECUTE') OR NOT has_function_privilege('authenticated',fn,'EXECUTE') THEN
    RAISE EXCEPTION 'Sync owner/ACL/security attributes changed; stop for review';
  END IF;
END $patch_sync$;
DROP FUNCTION pg_temp.replace_once(text,text,text,text);

CREATE FUNCTION public.guard_curriculum_module_unpublish_v1()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.curriculum_source_id IS NOT NULL AND OLD.is_published AND NOT NEW.is_published AND OLD.module_id=NEW.module_id THEN
    RAISE EXCEPTION 'Atur pelepasan atau pemindahan video dari tab Kurikulum.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_curriculum_module_unpublish_v1() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER trg_guard_curriculum_module_unpublish BEFORE UPDATE OF is_published ON public.course_module_lessons
FOR EACH ROW EXECUTE FUNCTION public.guard_curriculum_module_unpublish_v1();

CREATE FUNCTION public.admin_set_curriculum_module_v1(
  p_program_id uuid,p_curriculum_id uuid,p_target_module_id uuid,
  p_expected_lesson_id uuid,p_expected_module_id uuid,p_expected_published boolean,p_expected_updated_at timestamptz,
  p_expected_target_published boolean,p_confirm_published boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE src public.marketing_program_curriculum%ROWTYPE; placement public.course_module_lessons%ROWTYPE;
  old_module_id uuid; target_published boolean; next_sort integer;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501';
  END IF;
  IF p_program_id IS NULL OR p_curriculum_id IS NULL OR p_confirm_published IS NULL THEN
    RAISE EXCEPTION 'Data penempatan modul tidak lengkap' USING ERRCODE='22023';
  END IF;
  -- Serialize all placement operations for this source and coordinate with source edits/deletes.
  SELECT * INTO src FROM public.marketing_program_curriculum WHERE id=p_curriculum_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sesi tidak ditemukan dalam program ini' USING ERRCODE='P0002'; END IF;
  SELECT module_id INTO old_module_id FROM public.course_module_lessons WHERE curriculum_source_id=src.id;
  -- Same parent-before-child lock as authoring; stable order prevents crossed moves deadlocking.
  PERFORM 1 FROM public.course_modules WHERE program_id=p_program_id AND id IN(old_module_id,p_target_module_id) ORDER BY id FOR UPDATE;
  SELECT * INTO placement FROM public.course_module_lessons WHERE curriculum_source_id=src.id AND program_id=p_program_id FOR UPDATE;
  IF placement.id IS DISTINCT FROM p_expected_lesson_id OR placement.module_id IS DISTINCT FROM p_expected_module_id
    OR placement.is_published IS DISTINCT FROM p_expected_published OR placement.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Penempatan video telah berubah. Muat ulang daftar modul sebelum mencoba lagi.' USING ERRCODE='40001';
  END IF;
  IF p_target_module_id IS NOT NULL THEN
    SELECT is_published INTO target_published FROM public.course_modules WHERE id=p_target_module_id AND program_id=p_program_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Modul tujuan tidak ditemukan dalam program ini' USING ERRCODE='P0002'; END IF;
  END IF;
  IF target_published IS DISTINCT FROM p_expected_target_published THEN
    RAISE EXCEPTION 'Status modul tujuan telah berubah. Muat ulang daftar modul sebelum mencoba lagi.' USING ERRCODE='40001';
  END IF;
  IF placement.module_id IS DISTINCT FROM p_target_module_id THEN
    IF placement.is_published AND NOT p_confirm_published THEN
      RAISE EXCEPTION 'Konfirmasi dampak pada pembeli modul lama diperlukan' USING ERRCODE='23514';
    END IF;
    IF p_target_module_id IS NULL THEN
      DELETE FROM public.course_module_lessons WHERE id=placement.id;
      placement := NULL;
    ELSE
      IF NOT public.valid_curriculum_module_video_v1(src.video_url) THEN
        RAISE EXCEPTION 'Simpan URL Video Full yang valid di Kurikulum sebelum memilih modul.' USING ERRCODE='23514';
      END IF;
      SELECT greatest(coalesce(max(sort_order),-1),-1)+1 INTO next_sort
      FROM public.course_module_lessons WHERE module_id=p_target_module_id;
      IF placement.id IS NULL THEN
        -- A new row version rejects a concurrent URL clear with a stale REPEATABLE READ snapshot.
        UPDATE public.marketing_program_curriculum SET updated_at=src.updated_at WHERE id=src.id AND program_id=p_program_id;
        INSERT INTO public.course_module_lessons(module_id,program_id,title,sort_order,curriculum_source_id)
        VALUES(p_target_module_id,p_program_id,coalesce(nullif(left(regexp_replace(src.title,'^[[:space:]]+|[[:space:]]+$','','g'),120),''),'Sesi Kurikulum'),next_sort,src.id)
        RETURNING * INTO placement;
      ELSE
        UPDATE public.course_module_lessons SET module_id=p_target_module_id,sort_order=next_sort,
          is_published=placement.is_published AND target_published,updated_at=clock_timestamp()
        WHERE id=placement.id RETURNING * INTO placement;
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('program_id',p_program_id,'curriculum_source_id',p_curriculum_id,
    'placement',CASE WHEN placement.id IS NOT NULL THEN jsonb_build_object('id',placement.id,'module_id',placement.module_id,
      'is_published',placement.is_published,'updated_at',placement.updated_at) END);
END $$;
REVOKE ALL ON FUNCTION public.admin_set_curriculum_module_v1(uuid,uuid,uuid,uuid,uuid,boolean,timestamptz,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_curriculum_module_v1(uuid,uuid,uuid,uuid,uuid,boolean,timestamptz,boolean,boolean) TO authenticated;

-- Keep the installed manual writer and its ACL, but do not allow it to bypass linked edit receipts.
DO $patch_edit$
DECLARE definition text; original text := '    UPDATE public.course_module_lessons SET title=p_title';
BEGIN
  SELECT pg_get_functiondef(oid) INTO definition FROM pg_proc
    WHERE oid='public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean)'::regprocedure
      AND prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""'];
  IF definition IS NULL OR strpos(definition,original)=0 THEN RAISE EXCEPTION 'Unrecognized manual lesson save RPC'; END IF;
  EXECUTE replace(definition,original,$guard$    IF EXISTS (SELECT 1 FROM public.course_module_lessons WHERE id=p_lesson_id AND curriculum_source_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Data video Kurikulum telah berubah. Buka ulang formulir edit.' USING ERRCODE='40001';
    END IF;
$guard$ || original);
END $patch_edit$;

CREATE FUNCTION public.admin_save_linked_curriculum_module_lesson_v1(
  p_program_id uuid,p_module_id uuid,p_lesson_id uuid,p_title text,p_description text,p_sort_order integer,
  p_is_published boolean,p_expected_updated_at timestamptz,p_expected_published boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.course_module_lessons%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501';
  END IF;
  p_title:=regexp_replace(p_title,'^[[:space:]]+|[[:space:]]+$','','g');
  p_description:=nullif(regexp_replace(p_description,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  IF p_program_id IS NULL OR p_module_id IS NULL OR p_lesson_id IS NULL OR p_expected_updated_at IS NULL OR p_expected_published IS NULL
    OR p_title IS NULL OR length(p_title) NOT BETWEEN 1 AND 255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_title,'') ch)>255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_description,'') ch)>5000
    OR p_sort_order IS NULL OR p_sort_order NOT BETWEEN 0 AND 1000000 OR p_is_published IS NULL THEN
    RAISE EXCEPTION 'Data edit video Kurikulum tidak valid' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
  UPDATE public.course_module_lessons SET title=p_title,description=p_description,sort_order=p_sort_order,
    is_published=p_is_published,updated_at=clock_timestamp()
  WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id AND curriculum_source_id IS NOT NULL
    AND updated_at=p_expected_updated_at AND is_published=p_expected_published RETURNING * INTO r;
  IF NOT FOUND THEN RAISE EXCEPTION 'Data video Kurikulum telah berubah. Buka ulang formulir edit.' USING ERRCODE='40001'; END IF;
  RETURN to_jsonb(r);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Urutan pelajaran duplikat dalam modul' USING ERRCODE='23505';
END $$;
REVOKE ALL ON FUNCTION public.admin_save_linked_curriculum_module_lesson_v1(uuid,uuid,uuid,text,text,integer,boolean,timestamptz,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_linked_curriculum_module_lesson_v1(uuid,uuid,uuid,text,text,integer,boolean,timestamptz,boolean) TO authenticated;

-- Preserve the installed list RPC's ACL/ownership and projection, adding just the Admin reference.
CREATE OR REPLACE FUNCTION public.admin_list_course_modules_v1(p_program_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_program_id IS NULL THEN RAISE EXCEPTION 'Program ID required' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.marketing_programs WHERE id=p_program_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program tidak ditemukan' USING ERRCODE='P0002'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.sort_order,m.id),'[]'::jsonb) INTO result FROM (
    SELECT c.id,c.program_id,c.title,c.description,c.price_idr,c.sort_order,c.is_published,c.created_at,c.updated_at,
      (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.sort_order,l.id),'[]'::jsonb) FROM (
        SELECT x.id,x.program_id,x.module_id,x.title,x.description,x.video_url,x.sort_order,x.is_published,x.created_at,x.updated_at,x.curriculum_source_id
        FROM public.course_module_lessons x WHERE x.module_id=c.id AND x.program_id=p_program_id
      ) l) AS lessons
    FROM public.course_modules c WHERE c.program_id=p_program_id
  ) m;
  RETURN result;
END $$;

DO $$
BEGIN
  IF has_column_privilege('anon','public.course_module_lessons','curriculum_source_id','SELECT')
    OR has_column_privilege('authenticated','public.course_module_lessons','curriculum_source_id','SELECT') THEN
    RAISE EXCEPTION 'Unexpected source reference privilege';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
