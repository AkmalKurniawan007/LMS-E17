-- Offline draft. Apply only after approved preflight and independent review, as postgres.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL search_path=pg_catalog, public;

CREATE TABLE public.registration_forms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,60}$'),
 title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
 description text NOT NULL DEFAULT '' CHECK (length(description)<=5000),
 theme_color text NOT NULL DEFAULT '#243B53' CHECK (theme_color ~ '^#[0-9a-fA-F]{6}$'),
 header_image_path text CHECK (header_image_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.(jpg|png)$' AND split_part(header_image_path,'/',1)=id::text),
 is_open boolean NOT NULL DEFAULT false,
 definition_version integer NOT NULL DEFAULT 1 CHECK (definition_version>0),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.registration_form_sections (
 id uuid PRIMARY KEY,
 form_id uuid NOT NULL REFERENCES public.registration_forms(id),
 position integer NOT NULL CHECK (position BETWEEN 0 AND 10000),
 title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
 description text NOT NULL DEFAULT '' CHECK (length(description)<=5000),
 archived_at timestamptz,
 UNIQUE(form_id,id)
);
CREATE TABLE public.registration_form_questions (
 id uuid PRIMARY KEY,
 form_id uuid NOT NULL,
 section_id uuid NOT NULL,
 position integer NOT NULL CHECK (position BETWEEN 0 AND 10000),
 type text NOT NULL CHECK (type IN ('short_text','paragraph','multiple_choice','dropdown','checkboxes','date','phone','email','file')),
 label text NOT NULL CHECK (length(label) BETWEEN 1 AND 200),
 help_text text NOT NULL DEFAULT '' CHECK (length(help_text)<=1000),
 required boolean NOT NULL,
 options jsonb NOT NULL,
 system_key text CHECK (system_key IN ('full_name','email','phone','domicile','current_status','institution','pas_foto','ijazah')),
 archived_at timestamptz,
 UNIQUE(form_id,id), UNIQUE(form_id,system_key),
 FOREIGN KEY(form_id,section_id) REFERENCES public.registration_form_sections(form_id,id)
);
CREATE TABLE public.registration_responses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 form_id uuid NOT NULL REFERENCES public.registration_forms(id),
 email_normalized text NOT NULL CHECK (length(email_normalized)<=254 AND email_normalized=lower(email_normalized)
   AND email_normalized ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 answers jsonb NOT NULL CHECK (jsonb_typeof(answers)='object'),
 definition_snapshot jsonb NOT NULL,
 status text NOT NULL DEFAULT 'baru' CHECK (status IN ('baru','diterima','ditolak','didaftarkan')),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reviewed_by uuid,
 reviewed_at timestamptz,
 UNIQUE(form_id,email_normalized), UNIQUE(form_id,id)
);
CREATE INDEX registration_responses_form_status_time ON public.registration_responses(form_id,status,submitted_at DESC);
CREATE TABLE public.registration_submission_drafts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 form_id uuid NOT NULL REFERENCES public.registration_forms(id),
 definition_version integer NOT NULL,
 token_hash text UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
 source_hash text CHECK (source_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 CHECK ((consumed_at IS NULL AND token_hash IS NOT NULL AND source_hash IS NOT NULL)
     OR (consumed_at IS NOT NULL AND token_hash IS NULL AND source_hash IS NULL)),
 UNIQUE(form_id,id)
);
CREATE INDEX registration_drafts_expiry ON public.registration_submission_drafts(expires_at);
CREATE TABLE public.registration_upload_grants (
 id uuid PRIMARY KEY,
 draft_id uuid NOT NULL,
 form_id uuid NOT NULL,
 question_id uuid NOT NULL,
 storage_path text NOT NULL UNIQUE,
 mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','application/pdf')),
 size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
 expires_at timestamptz NOT NULL,
 response_id uuid,
 FOREIGN KEY(form_id,draft_id) REFERENCES public.registration_submission_drafts(form_id,id),
 FOREIGN KEY(form_id,question_id) REFERENCES public.registration_form_questions(form_id,id),
 FOREIGN KEY(form_id,response_id) REFERENCES public.registration_responses(form_id,id)
);
CREATE INDEX registration_grants_draft ON public.registration_upload_grants(draft_id);
CREATE INDEX registration_grants_orphans ON public.registration_upload_grants(expires_at,id) WHERE response_id IS NULL;
CREATE TABLE public.registration_response_files (
 id uuid PRIMARY KEY REFERENCES public.registration_upload_grants(id),
 form_id uuid NOT NULL,
 response_id uuid NOT NULL,
 question_id uuid NOT NULL,
 storage_path text NOT NULL UNIQUE,
 mime_type text NOT NULL,
 size_bytes integer NOT NULL,
 UNIQUE(response_id,question_id),
 FOREIGN KEY(form_id,response_id) REFERENCES public.registration_responses(form_id,id),
 FOREIGN KEY(form_id,question_id) REFERENCES public.registration_form_questions(form_id,id)
);
CREATE TABLE public.registration_rate_limits (
 form_id uuid NOT NULL REFERENCES public.registration_forms(id),
 scope text NOT NULL,
 subject text NOT NULL,
 attempts integer NOT NULL,
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(form_id,scope,subject)
);
CREATE INDEX registration_rate_limits_expiry ON public.registration_rate_limits(expires_at);
CREATE TABLE public.registration_rate_key (
 singleton boolean PRIMARY KEY CHECK (singleton),
 secret bytea NOT NULL CHECK (octet_length(secret)=32)
);
INSERT INTO public.registration_rate_key VALUES
 (true,decode(replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'hex'));

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['registration_forms','registration_form_sections','registration_form_questions','registration_responses',
 'registration_response_files','registration_submission_drafts','registration_upload_grants','registration_rate_limits','registration_rate_key'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role',t);
   IF t NOT IN ('registration_submission_drafts','registration_upload_grants','registration_rate_limits','registration_rate_key') THEN
     EXECUTE format('GRANT SELECT ON public.%I TO authenticated, service_role',t);
     EXECUTE format('CREATE POLICY registration_admin_read ON public.%I FOR SELECT TO authenticated USING ((SELECT public.app_is_admin()))',t);
   END IF;
 END LOOP;
END $$;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES
 ('registration-files','registration-files',false,5242880,ARRAY['image/jpeg','image/png','application/pdf']),
 ('registration-headers','registration-headers',false,2097152,ARRAY['image/jpeg','image/png']);
-- AND these boundaries with any permissive policies; leave all existing buckets untouched.
CREATE POLICY e17_registration_bucket_boundary ON storage.objects AS RESTRICTIVE FOR ALL TO PUBLIC
 USING (bucket_id NOT IN ('registration-files','registration-headers'))
 WITH CHECK (bucket_id NOT IN ('registration-files','registration-headers'));
CREATE POLICY e17_registration_bucket_boundary ON storage.buckets AS RESTRICTIVE FOR ALL TO PUBLIC
 USING (id NOT IN ('registration-files','registration-headers') AND name NOT IN ('registration-files','registration-headers'))
 WITH CHECK (id NOT IN ('registration-files','registration-headers') AND name NOT IN ('registration-files','registration-headers'));

CREATE FUNCTION public.registration_system_questions_v1()
RETURNS TABLE(system_key text,type text,label text,required boolean,options jsonb)
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 VALUES ('full_name','short_text','Nama Lengkap',true,'[]'::jsonb), ('email','email','Email',true,'[]'),
 ('phone','phone','WhatsApp',true,'[]'), ('domicile','short_text','Domisili',true,'[]'),
 ('current_status','multiple_choice','Status Saat Ini',true,'["Pelajar","Mahasiswa","Fresh Graduate","Karyawan","Umum"]'),
 ('institution','short_text','Asal Instansi/Universitas',false,'[]'), ('pas_foto','file','Pas Foto',false,'[]'),
 ('ijazah','file','Ijazah Terakhir',false,'[]')
$$;

CREATE FUNCTION public.registration_require_admin_v1(p_actor_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF NOT EXISTS (SELECT FROM public.users WHERE id=p_actor_id AND role='admin') THEN
   RAISE EXCEPTION 'registration_admin_required' USING ERRCODE='42501';
 END IF;
END $$;

CREATE FUNCTION public.create_registration_form_v1(p_actor_id uuid,p_slug text,p_title text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE; s uuid := gen_random_uuid();
BEGIN
 PERFORM public.registration_require_admin_v1(p_actor_id);
 INSERT INTO public.registration_forms(slug,title,created_by) VALUES (btrim(p_slug),btrim(p_title),p_actor_id) RETURNING * INTO f;
 INSERT INTO public.registration_form_sections(id,form_id,position,title) VALUES (s,f.id,0,'Data Peserta');
 INSERT INTO public.registration_form_questions(id,form_id,section_id,position,type,label,required,options,system_key)
 SELECT gen_random_uuid(),f.id,s,ordinality-1,type,label,required,options,system_key
 FROM public.registration_system_questions_v1() WITH ORDINALITY;
 RETURN jsonb_build_object('id',f.id,'slug',f.slug,'definition_version',f.definition_version);
END $$;

CREATE FUNCTION public.registration_definition_v1(p_form_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',f.id,'slug',f.slug,'title',f.title,'description',f.description,'theme_color',f.theme_color,
   'has_header',f.header_image_path IS NOT NULL,'is_open',f.is_open,'definition_version',f.definition_version,
   'sections',coalesce((SELECT jsonb_agg(to_jsonb(s)-'form_id' ORDER BY s.position,s.id) FROM public.registration_form_sections s
      WHERE s.form_id=f.id AND s.archived_at IS NULL),'[]'),
   'questions',coalesce((SELECT jsonb_agg(to_jsonb(q)-'form_id' ORDER BY q.position,q.id) FROM public.registration_form_questions q
      WHERE q.form_id=f.id AND q.archived_at IS NULL),'[]'))
 FROM public.registration_forms f WHERE f.id=p_form_id
$$;

CREATE FUNCTION public.get_public_registration_form_v1(p_slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN f.is_open THEN public.registration_definition_v1(f.id) ELSE '{"is_open":false}'::jsonb END
 FROM public.registration_forms f WHERE f.slug=p_slug
$$;

CREATE FUNCTION public.save_registration_form_v1(p_actor_id uuid,p_form_id uuid,p_expected_version integer,p_definition jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE; item record; path text;
BEGIN
 PERFORM public.registration_require_admin_v1(p_actor_id);
 SELECT * INTO f FROM public.registration_forms WHERE id=p_form_id FOR UPDATE;
 IF NOT FOUND OR f.definition_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'stale_definition'; END IF;
 IF jsonb_typeof(p_definition->'sections') IS DISTINCT FROM 'array' OR jsonb_typeof(p_definition->'questions') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_definition->'is_open') IS DISTINCT FROM 'boolean'
    OR octet_length(p_definition::text)>1048576 THEN RAISE EXCEPTION 'invalid_definition'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(p_definition->'sections') a WHERE a->>'archived_at' IS NULL) NOT BETWEEN 1 AND 20
    OR (SELECT count(*) FROM jsonb_array_elements(p_definition->'questions') a WHERE a->>'archived_at' IS NULL)>80
    OR (SELECT count(*) FROM jsonb_to_recordset(p_definition->'questions') q(type text,required boolean,archived_at text)
        WHERE q.archived_at IS NULL AND q.type='file' AND q.required)>8
    OR EXISTS (SELECT FROM jsonb_to_recordset(p_definition->'sections') s(id uuid) GROUP BY id HAVING id IS NULL OR count(*)>1)
    OR EXISTS (SELECT FROM jsonb_to_recordset(p_definition->'questions') q(id uuid) GROUP BY id HAVING id IS NULL OR count(*)>1) THEN
   RAISE EXCEPTION 'invalid_definition';
 END IF;
 path := CASE WHEN p_definition ? 'header_image_path' THEN p_definition->>'header_image_path' ELSE f.header_image_path END;
 IF path IS DISTINCT FROM f.header_image_path AND path IS NOT NULL AND NOT EXISTS (
   SELECT FROM storage.objects o WHERE o.bucket_id='registration-headers' AND o.name=path
     AND o.metadata->>'mimetype'=CASE WHEN path LIKE '%.jpg' THEN 'image/jpeg' WHEN path LIKE '%.png' THEN 'image/png' END
     AND CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,7}$' THEN (o.metadata->>'size')::int BETWEEN 1 AND 2097152 ELSE false END
 ) THEN RAISE EXCEPTION 'invalid_header'; END IF;
 UPDATE public.registration_forms SET title=btrim(p_definition->>'title'), description=btrim(coalesce(p_definition->>'description','')),
   theme_color=p_definition->>'theme_color', slug=btrim(p_definition->>'slug'), header_image_path=path,
   is_open=(p_definition->>'is_open')::boolean,definition_version=definition_version+1,updated_at=clock_timestamp()
   WHERE id=f.id RETURNING * INTO f;
 -- Omission archives instead of deleting even unreferenced IDs; clients can send only active rows.
 UPDATE public.registration_form_sections s SET archived_at=clock_timestamp() WHERE s.form_id=f.id AND s.archived_at IS NULL
   AND NOT EXISTS (SELECT FROM jsonb_to_recordset(p_definition->'sections') x(id uuid,archived_at text) WHERE x.id=s.id AND x.archived_at IS NULL);
 UPDATE public.registration_form_questions q SET archived_at=clock_timestamp() WHERE q.form_id=f.id AND q.archived_at IS NULL
   AND NOT EXISTS (SELECT FROM jsonb_to_recordset(p_definition->'questions') x(id uuid,archived_at text) WHERE x.id=q.id AND x.archived_at IS NULL);
 FOR item IN SELECT * FROM jsonb_to_recordset(p_definition->'sections') x(id uuid,position int,title text,description text,archived_at text)
             WHERE archived_at IS NULL LOOP
   INSERT INTO public.registration_form_sections AS s(id,form_id,position,title,description)
     VALUES (item.id,f.id,item.position,btrim(item.title),btrim(coalesce(item.description,'')))
     ON CONFLICT(id) DO UPDATE SET position=excluded.position,title=excluded.title,description=excluded.description,archived_at=NULL
     WHERE s.form_id=f.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'invalid_section_id'; END IF;
 END LOOP;
 FOR item IN SELECT * FROM jsonb_to_recordset(p_definition->'questions') x(id uuid,section_id uuid,position int,type text,label text,help_text text,
                 required boolean,options jsonb,system_key text,archived_at text) WHERE archived_at IS NULL LOOP
   IF NOT EXISTS (SELECT FROM public.registration_form_sections s WHERE s.form_id=f.id AND s.id=item.section_id AND s.archived_at IS NULL)
      OR jsonb_typeof(item.options) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'invalid_question'; END IF;
   IF item.type IN ('multiple_choice','dropdown','checkboxes') THEN
     IF jsonb_array_length(item.options) NOT BETWEEN 1 AND 20 OR EXISTS (
       SELECT FROM jsonb_array_elements(item.options) a WHERE jsonb_typeof(a)<>'string' OR length(a#>>'{}') NOT BETWEEN 1 AND 200
         OR a#>>'{}' ~ '^[[:space:]]|[[:space:]]$') OR EXISTS (SELECT FROM jsonb_array_elements(item.options) a GROUP BY a HAVING count(*)>1)
     THEN RAISE EXCEPTION 'invalid_options'; END IF;
   ELSIF item.options <> '[]' THEN RAISE EXCEPTION 'invalid_options'; END IF;
   INSERT INTO public.registration_form_questions AS q(id,form_id,section_id,position,type,label,help_text,required,options,system_key)
     VALUES (item.id,f.id,item.section_id,item.position,item.type,btrim(item.label),btrim(coalesce(item.help_text,'')),item.required,item.options,item.system_key)
     ON CONFLICT(id) DO UPDATE SET section_id=excluded.section_id,position=excluded.position,type=excluded.type,label=excluded.label,
        help_text=excluded.help_text,required=excluded.required,options=excluded.options,archived_at=NULL
     WHERE q.form_id=f.id AND q.system_key IS NOT DISTINCT FROM excluded.system_key;
   IF NOT FOUND THEN RAISE EXCEPTION 'invalid_question_id'; END IF;
 END LOOP;
 IF EXISTS (SELECT FROM public.registration_system_questions_v1() x LEFT JOIN public.registration_form_questions q
              ON q.form_id=f.id AND q.system_key=x.system_key AND q.archived_at IS NULL
   WHERE q.id IS NULL OR q.type<>x.type OR (x.system_key IN ('full_name','email','current_status') AND NOT q.required)
     OR (x.system_key='current_status' AND NOT (q.options @> x.options AND x.options @> q.options))) THEN
   RAISE EXCEPTION 'invalid_system_questions';
 END IF;
 RETURN jsonb_build_object('id',f.id,'slug',f.slug,'is_open',f.is_open,'definition_version',f.definition_version);
END $$;

CREATE FUNCTION public.set_registration_form_open_v1(p_actor_id uuid,p_form_id uuid,p_expected_version integer,p_is_open boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE;
BEGIN
 PERFORM public.registration_require_admin_v1(p_actor_id);
 UPDATE public.registration_forms SET is_open=p_is_open,definition_version=definition_version+1,updated_at=clock_timestamp()
 WHERE id=p_form_id AND definition_version=p_expected_version RETURNING * INTO f;
 IF NOT FOUND THEN RAISE EXCEPTION 'stale_definition'; END IF;
 RETURN jsonb_build_object('id',f.id,'slug',f.slug,'is_open',f.is_open,'definition_version',f.definition_version);
END $$;

CREATE FUNCTION public.registration_rate_take_v1(p_form_id uuid,p_scope text,p_subject text,p_max int) RETURNS boolean
LANGUAGE sql SET search_path='' AS $$
 WITH taken AS (
   INSERT INTO public.registration_rate_limits AS r(form_id,scope,subject,attempts,expires_at)
     VALUES (p_form_id,p_scope,p_subject,1,clock_timestamp()+interval '1 minute')
   ON CONFLICT(form_id,scope,subject) DO UPDATE SET
     attempts=CASE WHEN r.expires_at<=clock_timestamp() THEN 1 ELSE r.attempts+1 END,
     expires_at=CASE WHEN r.expires_at<=clock_timestamp() THEN clock_timestamp()+interval '1 minute' ELSE r.expires_at END
   WHERE r.expires_at<=clock_timestamp() OR r.attempts<p_max RETURNING 1
 ) SELECT EXISTS (SELECT FROM taken)
$$;

CREATE FUNCTION public.registration_lock_form_v1(p_slug text) RETURNS public.registration_forms
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE;
BEGIN
 SELECT * INTO f FROM public.registration_forms WHERE slug=p_slug FOR SHARE;
 IF NOT FOUND OR NOT f.is_open THEN RAISE EXCEPTION 'inactive_form'; END IF;
 RETURN f;
END $$;

CREATE FUNCTION public.registration_lock_draft_v1(p_form_id uuid,p_version int,p_token_hash text,p_source_hash text)
RETURNS public.registration_submission_drafts LANGUAGE plpgsql SET search_path='' AS $$
DECLARE d public.registration_submission_drafts%ROWTYPE;
BEGIN
 SELECT * INTO d FROM public.registration_submission_drafts WHERE token_hash=p_token_hash AND source_hash=p_source_hash AND form_id=p_form_id FOR UPDATE;
 IF NOT FOUND OR d.consumed_at IS NOT NULL OR d.definition_version<>p_version OR d.expires_at<=clock_timestamp() THEN
   RAISE EXCEPTION 'inactive_draft';
 END IF;
 RETURN d;
END $$;

CREATE FUNCTION public.start_registration_draft_v1(p_slug text,p_expected_version integer,p_token_hash text,p_source_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE; expiry timestamptz;
BEGIN
 f := public.registration_lock_form_v1(p_slug);
 IF f.definition_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'stale_definition'; END IF;
 IF p_source_hash IS NULL OR p_source_hash !~ '^[0-9a-f]{64}$' OR p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
   RAISE EXCEPTION 'invalid_hash'; END IF;
 IF NOT public.registration_rate_take_v1(f.id,'draft_source',p_source_hash,30) THEN RETURN '{"status":"rate_limited"}'; END IF;
 INSERT INTO public.registration_submission_drafts(form_id,definition_version,token_hash,source_hash,expires_at)
 VALUES (f.id,f.definition_version,p_token_hash,p_source_hash,clock_timestamp()+interval '30 minutes') RETURNING expires_at INTO expiry;
 RETURN jsonb_build_object('status','created','expires_at',expiry);
END $$;

CREATE FUNCTION public.prepare_registration_upload_v1(p_slug text,p_token_hash text,p_source_hash text,p_question_id uuid,p_mime_type text,p_size_bytes integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE; d public.registration_submission_drafts%ROWTYPE; q public.registration_form_questions%ROWTYPE;
 g public.registration_upload_grants%ROWTYPE;
BEGIN
 f := public.registration_lock_form_v1(p_slug);
 d := public.registration_lock_draft_v1(f.id,f.definition_version,p_token_hash,p_source_hash);
 SELECT * INTO q FROM public.registration_form_questions WHERE id=p_question_id AND form_id=f.id AND archived_at IS NULL AND type='file';
 IF NOT FOUND OR p_mime_type IS NULL OR p_size_bytes IS NULL OR p_mime_type NOT IN ('image/jpeg','image/png','application/pdf')
   OR p_size_bytes NOT BETWEEN 1 AND 5242880 OR (q.system_key='pas_foto' AND (p_mime_type='application/pdf' OR p_size_bytes>2097152)) THEN
   RAISE EXCEPTION 'invalid_file';
 END IF;
 IF NOT public.registration_rate_take_v1(f.id,'upload_source',p_source_hash,60) THEN RETURN '{"status":"rate_limited"}'; END IF;
 IF NOT public.registration_rate_take_v1(f.id,'upload_draft',d.id::text,8) THEN RETURN '{"status":"rate_limited"}'; END IF;
 IF (SELECT count(*)>=8 OR coalesce(sum(size_bytes),0)+p_size_bytes>20971520 FROM public.registration_upload_grants WHERE draft_id=d.id) THEN
   RETURN '{"status":"draft_limit"}';
 END IF;
 g.id := gen_random_uuid();
 INSERT INTO public.registration_upload_grants(id,draft_id,form_id,question_id,storage_path,mime_type,size_bytes,expires_at)
 VALUES (g.id,d.id,f.id,q.id,f.id::text||'/'||d.id::text||'/'||g.id::text,p_mime_type,p_size_bytes,
   least(d.expires_at,clock_timestamp()+interval '15 minutes')) RETURNING * INTO g;
 RETURN jsonb_build_object('status','created','id',g.id,'question_id',g.question_id,'storage_path',g.storage_path,'expires_at',g.expires_at);
END $$;

CREATE FUNCTION public.registration_valid_uploads_v1(p_draft_id uuid,p_upload_ids uuid[]) RETURNS SETOF public.registration_upload_grants
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE n int; questions int; bytes bigint;
BEGIN
 IF p_upload_ids IS NULL OR cardinality(p_upload_ids)>8 THEN RAISE EXCEPTION 'invalid_upload'; END IF;
 RETURN QUERY SELECT g.* FROM public.registration_upload_grants g JOIN public.registration_form_questions q
   ON q.id=g.question_id AND q.form_id=g.form_id AND q.archived_at IS NULL AND q.type='file'
 WHERE g.id=ANY(p_upload_ids) AND g.draft_id=p_draft_id AND g.response_id IS NULL AND g.expires_at>clock_timestamp();
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>cardinality(p_upload_ids) THEN RAISE EXCEPTION 'invalid_upload'; END IF;
 SELECT count(DISTINCT question_id),coalesce(sum(size_bytes),0) INTO questions,bytes FROM public.registration_upload_grants WHERE id=ANY(p_upload_ids);
 IF questions<>n OR bytes>20971520 THEN RAISE EXCEPTION 'invalid_upload'; END IF;
END $$;

CREATE FUNCTION public.get_registration_uploads_v1(p_slug text,p_token_hash text,p_source_hash text,p_upload_ids uuid[])
RETURNS TABLE(id uuid,question_id uuid,storage_path text,mime_type text,size_bytes int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE; d public.registration_submission_drafts%ROWTYPE;
BEGIN
 f := public.registration_lock_form_v1(p_slug);
 d := public.registration_lock_draft_v1(f.id,f.definition_version,p_token_hash,p_source_hash);
 RETURN QUERY SELECT g.id,g.question_id,g.storage_path,g.mime_type,g.size_bytes FROM public.registration_valid_uploads_v1(d.id,p_upload_ids) g;
 IF NOT public.registration_rate_take_v1(f.id,'verify_source',p_source_hash,20) THEN RAISE EXCEPTION 'rate_limited'; END IF;
 IF NOT public.registration_rate_take_v1(f.id,'verify_draft',d.id::text,6) THEN RAISE EXCEPTION 'rate_limited'; END IF;
END $$;
CREATE FUNCTION public.submit_registration_v1(p_slug text,p_expected_version integer,p_token_hash text,p_source_hash text,p_answers jsonb,p_upload_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.registration_forms%ROWTYPE; d public.registration_submission_drafts%ROWTYPE; q public.registration_form_questions%ROWTYPE;
 g public.registration_upload_grants%ROWTYPE; answer jsonb; value text; normalized jsonb:='{}'; email text; email_key text; rid uuid; upload_questions uuid[]:='{}';
BEGIN
 f := public.registration_lock_form_v1(p_slug);
 IF f.definition_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'stale_definition'; END IF;
 d := public.registration_lock_draft_v1(f.id,f.definition_version,p_token_hash,p_source_hash);
 IF jsonb_typeof(p_answers) IS DISTINCT FROM 'object' OR octet_length(p_answers::text)>1048576 THEN RAISE EXCEPTION 'invalid_answers'; END IF;
 -- The server has verified the bytes. Recheck canonical catalog metadata and keep its row stable until commit.
 FOR g IN SELECT * FROM public.registration_valid_uploads_v1(d.id,p_upload_ids) LOOP
   PERFORM FROM storage.objects o WHERE o.bucket_id='registration-files' AND o.name=g.storage_path
     AND o.metadata->>'size'=g.size_bytes::text AND o.metadata->>'mimetype'=g.mime_type FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'invalid_upload'; END IF;
   upload_questions:=array_append(upload_questions,g.question_id);
 END LOOP;
 FOR q IN SELECT * FROM public.registration_form_questions WHERE form_id=f.id AND archived_at IS NULL LOOP
   answer:=p_answers->q.id::text;
   IF q.type='file' THEN
     IF q.required AND NOT q.id=ANY(upload_questions) THEN RAISE EXCEPTION 'invalid_answers'; END IF;
     CONTINUE;
   END IF;
   IF jsonb_typeof(answer)='string' THEN
     value:=regexp_replace(answer#>>'{}','^[[:space:]]+|[[:space:]]+$','','g');
     IF value='' THEN answer:=NULL; END IF;
   END IF;
   IF answer IS NULL OR answer='null' OR (q.type='checkboxes' AND answer='[]') THEN
     IF q.required THEN RAISE EXCEPTION 'invalid_answers'; END IF;
     CONTINUE;
   END IF;
   IF q.type='checkboxes' THEN
     IF jsonb_typeof(answer)<>'array' OR NOT q.options @> answer OR
       EXISTS (SELECT FROM jsonb_array_elements(answer) a GROUP BY a HAVING count(*)>1) THEN RAISE EXCEPTION 'invalid_answers'; END IF;
   ELSE
     IF jsonb_typeof(answer)<>'string' THEN RAISE EXCEPTION 'invalid_answers'; END IF;
     IF (q.type IN ('multiple_choice','dropdown') AND NOT (q.options ? value))
        OR (q.type='email' AND (length(value)>254 OR value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
        OR (q.type='phone' AND value !~ '^(\+62|62|0)8[0-9]{7,12}$')
        OR (q.type='date' AND (value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR NOT pg_input_is_valid(value,'date')))
        OR (q.type='paragraph' AND length(value)>5000) OR (q.type='short_text' AND length(value)>1000) THEN
       RAISE EXCEPTION 'invalid_answers';
     END IF;
     IF q.type='email' THEN value:=lower(value); END IF;
     IF q.system_key='email' THEN email:=value; END IF;
     answer:=to_jsonb(value);
   END IF;
   normalized:=normalized || jsonb_build_object(q.id::text,answer);
 END LOOP;
 IF d.expires_at<=clock_timestamp() OR EXISTS (SELECT FROM public.registration_upload_grants WHERE id=ANY(p_upload_ids) AND expires_at<=clock_timestamp()) THEN
   RAISE EXCEPTION 'invalid_upload'; END IF;
 IF NOT public.registration_rate_take_v1(f.id,'submit_source',p_source_hash,20) THEN RETURN '{"status":"rate_limited"}'; END IF;
 -- Fixed-length keyed digest of form + normalized email; no raw email or unkeyed lookup hash in the counter.
 SELECT encode(sha256(k.secret||sha256(convert_to(f.id::text||':'||email,'UTF8'))),'hex') INTO STRICT email_key
 FROM public.registration_rate_key k WHERE k.singleton;
 UPDATE public.registration_submission_drafts SET consumed_at=clock_timestamp(),token_hash=NULL,source_hash=NULL WHERE id=d.id;
 IF NOT public.registration_rate_take_v1(f.id,'submit_email',email_key,2) THEN RETURN '{"status":"email_rate_limited"}'; END IF;
 INSERT INTO public.registration_responses(form_id,email_normalized,answers,definition_snapshot)
 VALUES (f.id,email,normalized,public.registration_definition_v1(f.id))
 ON CONFLICT(form_id,email_normalized) DO NOTHING RETURNING id INTO rid;
 IF rid IS NULL THEN RETURN '{"status":"duplicate"}'; END IF;
 UPDATE public.registration_upload_grants SET response_id=rid WHERE id=ANY(p_upload_ids);
 INSERT INTO public.registration_response_files(id,form_id,response_id,question_id,storage_path,mime_type,size_bytes)
 SELECT id,form_id,response_id,question_id,storage_path,mime_type,size_bytes FROM public.registration_upload_grants WHERE id=ANY(p_upload_ids);
 RETURN jsonb_build_object('status','submitted','id',rid);
END $$;

CREATE FUNCTION public.set_registration_response_status_v1(p_actor_id uuid,p_form_id uuid,p_response_ids uuid[],p_status text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;
BEGIN
 PERFORM public.registration_require_admin_v1(p_actor_id);
 IF p_status IS NULL OR p_status NOT IN ('baru','diterima','ditolak') OR p_response_ids IS NULL OR cardinality(p_response_ids) NOT BETWEEN 1 AND 100 THEN
   RAISE EXCEPTION 'invalid_status'; END IF;
 UPDATE public.registration_responses SET status=p_status, reviewed_by=p_actor_id, reviewed_at=clock_timestamp()
 WHERE form_id=p_form_id AND id=ANY(p_response_ids) AND status<>'didaftarkan';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>cardinality(p_response_ids) THEN RAISE EXCEPTION 'invalid_response_ids'; END IF;
 RETURN n;
END $$;

CREATE FUNCTION public.list_registration_orphans_v1(p_limit integer)
RETURNS TABLE(id uuid,storage_path text) LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT g.id,g.storage_path FROM public.registration_upload_grants g
 WHERE g.response_id IS NULL AND g.expires_at <= statement_timestamp()-interval '3 hours'
   AND NOT EXISTS (SELECT FROM public.registration_response_files rf WHERE rf.id=g.id)
 ORDER BY g.expires_at,g.id LIMIT greatest(0,least(coalesce(p_limit,0),100))
$$;

CREATE FUNCTION public.finalize_registration_orphans_v1(p_upload_ids uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int;
BEGIN
 IF p_upload_ids IS NULL OR cardinality(p_upload_ids)>100 THEN RAISE EXCEPTION 'invalid_upload'; END IF;
 DELETE FROM public.registration_upload_grants g WHERE g.id=ANY(p_upload_ids) AND g.response_id IS NULL
   AND g.expires_at <= statement_timestamp()-interval '3 hours'
   AND NOT EXISTS (SELECT FROM public.registration_response_files rf WHERE rf.id=g.id)
   AND NOT EXISTS (SELECT FROM storage.objects o WHERE o.bucket_id='registration-files' AND o.name=g.storage_path);
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;

CREATE FUNCTION public.prune_registration_metadata_v1(p_limit integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n int; m int; bound int:=greatest(0,least(coalesce(p_limit,0),100));
BEGIN
 WITH expired AS (SELECT r.ctid FROM public.registration_rate_limits r WHERE expires_at<=statement_timestamp()
   ORDER BY expires_at LIMIT bound FOR UPDATE SKIP LOCKED)
 DELETE FROM public.registration_rate_limits r USING expired x WHERE r.ctid=x.ctid;
 GET DIAGNOSTICS n=ROW_COUNT;
 WITH expired AS (SELECT d.id FROM public.registration_submission_drafts d WHERE expires_at<=statement_timestamp()
   AND NOT EXISTS (SELECT FROM public.registration_upload_grants g WHERE g.draft_id=d.id)
   ORDER BY expires_at LIMIT bound FOR UPDATE SKIP LOCKED)
 DELETE FROM public.registration_submission_drafts d USING expired x WHERE d.id=x.id;
 GET DIAGNOSTICS m=ROW_COUNT;
 RETURN jsonb_build_object('rate_rows',n,'draft_rows',m);
END $$;

DO $$
DECLARE fn regprocedure; allowed boolean; t text; api name; perm text; r record;
BEGIN
 IF current_user <> 'postgres' OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
       AND (rolsuper OR rolbypassrls IS DISTINCT FROM (rolname='service_role') OR pg_has_role(oid,'postgres'::regrole,'MEMBER')))
    OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER') THEN
   RAISE EXCEPTION 'registration_api_role_drift';
 END IF;
 FOREACH t IN ARRAY ARRAY['registration_forms','registration_form_sections','registration_form_questions','registration_responses',
    'registration_response_files','registration_submission_drafts','registration_upload_grants','registration_rate_limits','registration_rate_key'] LOOP
   allowed := t IN ('registration_forms','registration_form_sections','registration_form_questions','registration_responses','registration_response_files');
   SELECT c.oid,c.relowner,c.relacl,c.relrowsecurity INTO STRICT r FROM pg_class c WHERE c.oid=format('public.%I',t)::regclass;
   IF r.relowner <> 'postgres'::regrole OR NOT r.relrowsecurity OR EXISTS (
     SELECT FROM aclexplode(r.relacl) a WHERE a.grantee <> r.relowner AND
       NOT (allowed AND a.grantee IN ('authenticated'::regrole,'service_role'::regrole) AND a.privilege_type='SELECT' AND NOT a.is_grantable)
   ) THEN RAISE EXCEPTION 'registration_table_acl_drift: %',t; END IF;
   FOREACH api IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
     IF has_table_privilege(api,r.oid,'SELECT') IS DISTINCT FROM (allowed AND api <> 'anon')
         OR has_any_column_privilege(api,r.oid,'SELECT') IS DISTINCT FROM (allowed AND api <> 'anon')
         OR has_any_column_privilege(api,r.oid,'INSERT,UPDATE,REFERENCES') THEN
       RAISE EXCEPTION 'registration_table_acl_drift: % (%)',t,api;
     END IF;
     FOREACH perm IN ARRAY ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
       IF has_table_privilege(api,r.oid,perm) THEN RAISE EXCEPTION 'registration_table_acl_drift: % (% %)',t,api,perm; END IF;
     END LOOP;
   END LOOP;
 END LOOP;
 FOREACH fn IN ARRAY ARRAY[
  'public.registration_system_questions_v1()', 'public.registration_require_admin_v1(uuid)', 'public.registration_definition_v1(uuid)',
  'public.registration_rate_take_v1(uuid,text,text,integer)', 'public.registration_lock_form_v1(text)',
  'public.registration_lock_draft_v1(uuid,integer,text,text)', 'public.registration_valid_uploads_v1(uuid,uuid[])'
 ]::regprocedure[] LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',fn);
   SELECT p.proowner,p.proacl INTO STRICT r FROM pg_proc p WHERE p.oid=fn;
   IF r.proowner <> 'postgres'::regrole OR EXISTS (SELECT FROM aclexplode(r.proacl) a WHERE a.grantee <> r.proowner)
      OR has_function_privilege('anon',fn,'EXECUTE') OR has_function_privilege('authenticated',fn,'EXECUTE')
      OR has_function_privilege('service_role',fn,'EXECUTE') THEN
     RAISE EXCEPTION 'registration_function_acl_drift: %',fn;
   END IF;
 END LOOP;
 FOREACH fn IN ARRAY ARRAY[
  'public.create_registration_form_v1(uuid,text,text)', 'public.save_registration_form_v1(uuid,uuid,integer,jsonb)',
  'public.set_registration_form_open_v1(uuid,uuid,integer,boolean)', 'public.get_public_registration_form_v1(text)',
  'public.start_registration_draft_v1(text,integer,text,text)', 'public.prepare_registration_upload_v1(text,text,text,uuid,text,integer)',
  'public.get_registration_uploads_v1(text,text,text,uuid[])', 'public.submit_registration_v1(text,integer,text,text,jsonb,uuid[])',
  'public.set_registration_response_status_v1(uuid,uuid,uuid[],text)', 'public.list_registration_orphans_v1(integer)',
  'public.finalize_registration_orphans_v1(uuid[])', 'public.prune_registration_metadata_v1(integer)'
 ]::regprocedure[] LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role',fn);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',fn);
   SELECT p.proowner,p.proacl,p.prosecdef INTO STRICT r FROM pg_proc p WHERE p.oid=fn;
   IF r.proowner <> 'postgres'::regrole OR NOT r.prosecdef OR EXISTS (
     SELECT FROM aclexplode(r.proacl) a WHERE a.grantee <> r.proowner
       AND NOT (a.grantee = 'service_role'::regrole AND a.privilege_type='EXECUTE' AND NOT a.is_grantable))
      OR has_function_privilege('anon',fn,'EXECUTE') OR has_function_privilege('authenticated',fn,'EXECUTE')
      OR NOT has_function_privilege('service_role',fn,'EXECUTE') THEN
     RAISE EXCEPTION 'registration_function_acl_drift: %',fn;
   END IF;
 END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
