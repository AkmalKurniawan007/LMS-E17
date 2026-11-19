-- DRAFT: validated only against the isolated PostgreSQL 17 fixture, not production.
-- Operator must review baseline and take a database backup before authorized deployment.
BEGIN;
SET LOCAL search_path = '';
SET LOCAL lock_timeout = '5s';

-- Fail closed on an unrecognized baseline. Never repair/widen table privileges here.
DO $preflight$
DECLARE t regclass; expected text[]; actual text[]; role_name text;
BEGIN
  IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999 THEN
    RAISE EXCEPTION 'Expected PostgreSQL 17';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='postgres' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'postgres cannot bypass FORCE RLS; stop for operator review';
  END IF;
  IF pg_catalog.to_regprocedure('auth.uid()') IS NULL OR pg_catalog.to_regprocedure('public.app_is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Canonical auth helpers missing';
  END IF;
  FOREACH t IN ARRAY ARRAY['public.course_modules'::regclass,'public.course_module_lessons'::regclass] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_roles r ON r.oid=c.relowner
      WHERE c.oid=t AND r.rolname='postgres' AND c.relrowsecurity AND c.relforcerowsecurity) THEN
      RAISE EXCEPTION 'Unexpected owner/RLS/FORCE for %',t;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) a
      WHERE c.oid=t AND NOT (a.grantee='postgres'::regrole OR (a.grantee='service_role'::regrole AND a.privilege_type='SELECT' AND NOT a.is_grantable)))
      OR NOT pg_catalog.has_table_privilege('service_role',t,'SELECT') THEN
      RAISE EXCEPTION 'Unexpected table ACL for %',t;
    END IF;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF pg_catalog.has_any_column_privilege(role_name,t,'INSERT,UPDATE') OR pg_catalog.has_table_privilege(role_name,t,'DELETE,TRUNCATE') THEN
        RAISE EXCEPTION 'Unexpected direct mutation privileges for % on %',role_name,t;
      END IF;
    END LOOP;
    -- Required schema, including types/nullability; unexpected additions also require review.
    expected := ARRAY['id:uuid:true','program_id:uuid:true','title:text:true','description:text:false','sort_order:integer:true','is_published:boolean:true','created_at:timestamp with time zone:true','updated_at:timestamp with time zone:true'];
    IF t='public.course_modules'::regclass THEN expected:=expected||ARRAY['price_idr:bigint:true'];
    ELSE expected:=expected||ARRAY['module_id:uuid:true','video_url:text:false']; END IF;
    SELECT array_agg(x ORDER BY x) INTO expected FROM unnest(expected) x;
    SELECT array_agg(attname||':'||pg_catalog.format_type(atttypid,atttypmod)||':'||attnotnull::text ORDER BY attname||':'||pg_catalog.format_type(atttypid,atttypmod)||':'||attnotnull::text)
      INTO actual FROM pg_catalog.pg_attribute WHERE attrelid=t AND attnum>0 AND NOT attisdropped;
    IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Unexpected columns for %',t; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=t AND contype='c' AND convalidated
      AND pg_catalog.pg_get_constraintdef(oid)='CHECK ((length(TRIM(BOTH FROM title)) > 0))') THEN
      RAISE EXCEPTION 'Canonical title check missing for %',t;
    END IF;
    SELECT array_agg(a.attname||':'||pg_catalog.pg_get_expr(d.adbin,d.adrelid) ORDER BY a.attname)
      INTO actual FROM pg_catalog.pg_attrdef d JOIN pg_catalog.pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=t;
    IF actual IS DISTINCT FROM ARRAY['created_at:clock_timestamp()','id:extensions.uuid_generate_v4()','is_published:false','sort_order:0','updated_at:clock_timestamp()'] THEN
      RAISE EXCEPTION 'Canonical defaults changed for %',t;
    END IF;
  END LOOP;
  IF pg_catalog.has_column_privilege('anon','public.course_module_lessons','video_url','SELECT')
    OR pg_catalog.has_column_privilege('authenticated','public.course_module_lessons','video_url','SELECT') THEN
    RAISE EXCEPTION 'Unexpected private-video column grants';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_modules'::regclass AND contype='c' AND convalidated
    AND pg_catalog.pg_get_constraintdef(oid)='CHECK (((price_idr >= 0) AND (price_idr <= ''9007199254740991''::bigint)))') THEN
    RAISE EXCEPTION 'Canonical module price constraint missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_modules'::regclass AND contype='p' AND pg_catalog.pg_get_constraintdef(oid)='PRIMARY KEY (id)')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_modules'::regclass AND contype='u' AND pg_catalog.pg_get_constraintdef(oid)='UNIQUE (id, program_id)')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_modules'::regclass AND contype='u' AND pg_catalog.pg_get_constraintdef(oid)='UNIQUE (program_id, sort_order)')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_modules'::regclass AND contype='f' AND confrelid='public.marketing_programs'::regclass AND pg_catalog.pg_get_constraintdef(oid)='FOREIGN KEY (program_id) REFERENCES public.marketing_programs(id) ON DELETE RESTRICT')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_module_lessons'::regclass AND contype='p' AND pg_catalog.pg_get_constraintdef(oid)='PRIMARY KEY (id)')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_module_lessons'::regclass AND contype='u' AND pg_catalog.pg_get_constraintdef(oid)='UNIQUE (module_id, sort_order)')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.course_module_lessons'::regclass AND contype='f' AND confrelid='public.course_modules'::regclass AND pg_catalog.pg_get_constraintdef(oid)='FOREIGN KEY (module_id, program_id) REFERENCES public.course_modules(id, program_id) ON DELETE CASCADE') THEN
    RAISE EXCEPTION 'Required canonical PK/unique/FK constraints missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid='public.course_module_lessons'::regclass AND t.tgname='trg_guard_course_module_lesson_publication'
      AND t.tgtype=23 AND t.tgenabled='O' AND NOT t.tgisinternal
      AND p.oid='public.guard_course_module_lesson_publication()'::regprocedure
      AND NOT p.prosecdef AND p.proconfig=ARRAY['search_path=""']
      AND regexp_replace(lower(p.prosrc),'\s','','g')=regexp_replace(lower($guard$
DECLARE v_mod public.course_modules%ROWTYPE;
BEGIN
 SELECT * INTO v_mod FROM public.course_modules WHERE id = NEW.module_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Referenced course module % not found', NEW.module_id; END IF;
 IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN
 RAISE EXCEPTION 'Lesson program_id % does not match module program_id %', NEW.program_id, v_mod.program_id; END IF;
 IF NEW.is_published = true AND v_mod.is_published = false THEN
 RAISE EXCEPTION 'Cannot publish lesson under unpublished course module %', NEW.module_id; END IF;
 RETURN NEW;
END;
$guard$),'\s','','g')) THEN
    RAISE EXCEPTION 'Canonical publication guard missing/changed';
  END IF;
END
$preflight$;

-- Snapshot all table security/integrity metadata; postcondition ensures no changes.
CREATE TEMP TABLE admin_module_baseline ON COMMIT DROP AS
SELECT c.oid,c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.relowner,
  (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0) attributes,
  (SELECT jsonb_agg(to_jsonb(k) ORDER BY k.oid) FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid) constraints,
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid) triggers,
  (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid) policies
FROM pg_catalog.pg_class c WHERE c.oid IN ('public.course_modules'::regclass,'public.course_module_lessons'::regclass);

CREATE OR REPLACE FUNCTION public.admin_list_course_modules_v1(p_program_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
END $$;
ALTER FUNCTION public.admin_list_course_modules_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_course_modules_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_list_course_modules_v1(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_course_module_v1(p_program_id uuid,p_module_id uuid,p_title text,p_description text,p_price_idr bigint,p_sort_order integer,p_is_published boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.course_modules%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  p_title:=regexp_replace(p_title,'^[[:space:]]+|[[:space:]]+$','','g');
  p_description:=nullif(regexp_replace(p_description,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  IF p_program_id IS NULL OR p_title IS NULL OR length(p_title) NOT BETWEEN 1 AND 255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_title,'') ch)>255
    OR (SELECT coalesce(sum(CASE WHEN ascii(ch)>65535 THEN 2 ELSE 1 END),0) FROM regexp_split_to_table(p_description,'') ch)>5000
    OR p_price_idr IS NULL OR p_price_idr NOT BETWEEN 1 AND 1000000000
    OR p_sort_order IS NULL OR p_sort_order NOT BETWEEN 0 AND 1000000 OR p_is_published IS NULL THEN
    RAISE EXCEPTION 'Invalid module payload (title/description/price/sort/publication)' USING ERRCODE='22023';
  END IF;
  -- Shared program lock prevents deletion, without serializing all authoring operations.
  PERFORM 1 FROM public.marketing_programs WHERE id=p_program_id FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program tidak ditemukan' USING ERRCODE='P0002'; END IF;
  IF p_module_id IS NULL THEN
    INSERT INTO public.course_modules(program_id,title,description,price_idr,sort_order,is_published)
      VALUES(p_program_id,p_title,p_description,p_price_idr,p_sort_order,p_is_published) RETURNING * INTO r;
  ELSE
    PERFORM 1 FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Modul tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
    UPDATE public.course_modules SET title=p_title,description=p_description,price_idr=p_price_idr,sort_order=p_sort_order,is_published=p_is_published,updated_at=clock_timestamp()
      WHERE id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'title',r.title,'description',r.description,'price_idr',r.price_idr,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Urutan modul duplikat dalam program' USING ERRCODE='23505';
END $$;
ALTER FUNCTION public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_archive_course_module_v1(p_program_id uuid,p_module_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.course_modules%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_program_id IS NULL OR p_module_id IS NULL THEN RAISE EXCEPTION 'Program/module ID required' USING ERRCODE='22023'; END IF;
  -- Same parent lock used by lesson saves; no hard deletion or history mutation.
  SELECT * INTO r FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Modul tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
  UPDATE public.course_modules SET is_published=false,updated_at=clock_timestamp() WHERE id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'title',r.title,'description',r.description,'price_idr',r.price_idr,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
END $$;
ALTER FUNCTION public.admin_archive_course_module_v1(uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_archive_course_module_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_archive_course_module_v1(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_course_module_lesson_v1(p_program_id uuid,p_module_id uuid,p_lesson_id uuid,p_title text,p_description text,p_video_url text,p_sort_order integer,p_is_published boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
END $$;
ALTER FUNCTION public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_archive_course_module_lesson_v1(p_program_id uuid,p_module_id uuid,p_lesson_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.course_module_lessons%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR public.app_is_admin() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Admin authorization required' USING ERRCODE='42501'; END IF;
  IF p_program_id IS NULL OR p_module_id IS NULL OR p_lesson_id IS NULL THEN RAISE EXCEPTION 'Program/module/lesson ID required' USING ERRCODE='22023'; END IF;
  PERFORM 1 FROM public.course_modules WHERE id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Modul induk tidak ditemukan atau tidak cocok dengan program' USING ERRCODE='P0002'; END IF;
  SELECT * INTO r FROM public.course_module_lessons WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pelajaran tidak ditemukan atau tidak cocok dengan modul/program' USING ERRCODE='P0002'; END IF;
  UPDATE public.course_module_lessons SET is_published=false,updated_at=clock_timestamp() WHERE id=p_lesson_id AND module_id=p_module_id AND program_id=p_program_id RETURNING * INTO r;
  RETURN jsonb_build_object('id',r.id,'program_id',r.program_id,'module_id',r.module_id,'title',r.title,'description',r.description,'video_url',r.video_url,'sort_order',r.sort_order,'is_published',r.is_published,'created_at',r.created_at,'updated_at',r.updated_at);
END $$;
ALTER FUNCTION public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.admin_archive_course_module_lesson_v1(uuid,uuid,uuid) TO authenticated;

DO $postcondition$
DECLARE f record;
BEGIN
  IF (SELECT count(*) FROM pg_catalog.pg_proc WHERE pronamespace='public'::regnamespace
    AND proname IN ('admin_list_course_modules_v1','admin_save_course_module_v1','admin_archive_course_module_v1','admin_save_course_module_lesson_v1','admin_archive_course_module_lesson_v1'))<>5 THEN
    RAISE EXCEPTION 'Unexpected authoring API overloads; operator review required';
  END IF;
  FOR f IN SELECT * FROM pg_catalog.pg_proc WHERE pronamespace='public'::regnamespace
    AND proname IN ('admin_list_course_modules_v1','admin_save_course_module_v1','admin_archive_course_module_v1','admin_save_course_module_lesson_v1','admin_archive_course_module_lesson_v1') LOOP
    IF pg_catalog.has_function_privilege('anon',f.oid,'EXECUTE') OR pg_catalog.has_function_privilege('service_role',f.oid,'EXECUTE')
      OR NOT pg_catalog.has_function_privilege('authenticated',f.oid,'EXECUTE')
      OR EXISTS(SELECT 1 FROM pg_catalog.aclexplode(f.proacl) a WHERE a.grantee NOT IN ('postgres'::regrole,'authenticated'::regrole) OR a.is_grantable) THEN
      RAISE EXCEPTION 'Unexpected authoring API ACL; operator review required';
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_temp.admin_module_baseline b JOIN pg_catalog.pg_class c ON c.oid=b.oid
    WHERE c.relacl IS DISTINCT FROM b.relacl OR c.relrowsecurity IS DISTINCT FROM b.relrowsecurity
      OR c.relforcerowsecurity IS DISTINCT FROM b.relforcerowsecurity OR c.relowner IS DISTINCT FROM b.relowner
      OR b.attributes IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attnum) FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0)
      OR b.constraints IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(k) ORDER BY k.oid) FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid)
      OR b.triggers IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid)
      OR b.policies IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid)
  ) THEN RAISE EXCEPTION 'Table security/integrity baseline changed; rolling back'; END IF;
END $postcondition$;
NOTIFY pgrst, 'reload schema';
COMMIT;
