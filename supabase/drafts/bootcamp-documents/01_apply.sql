BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;
DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'documents_apply_requires_postgres';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) <> 3
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND (rolsuper OR pg_has_role(oid,'postgres'::regrole,'MEMBER') OR rolbypassrls IS DISTINCT FROM (rolname='service_role')))
    OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER') THEN
    RAISE EXCEPTION 'documents_api_role_drift';
  END IF;
  IF EXISTS (SELECT FROM pg_class c WHERE c.oid IN ('storage.objects'::regclass,'storage.buckets'::regclass)
      AND (NOT c.relrowsecurity OR pg_has_role('anon',c.relowner,'MEMBER') OR pg_has_role('authenticated',c.relowner,'MEMBER'))) THEN
    RAISE EXCEPTION 'documents_storage_rls_drift';
  END IF;
  IF EXISTS (SELECT FROM pg_class c WHERE c.oid IN ('storage.objects'::regclass,'storage.buckets'::regclass)
      AND (has_table_privilege('anon',c.oid,'TRUNCATE') OR has_table_privilege('authenticated',c.oid,'TRUNCATE')))
    OR NOT has_table_privilege('postgres','storage.objects','SELECT') OR NOT has_table_privilege('postgres','storage.objects','UPDATE') THEN
    RAISE EXCEPTION 'documents_storage_acl_drift';
  END IF;
  -- PostgREST must not discover an overload, including between preflight and apply.
  IF EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
      AND p.proname IN ('participant_document_record_v1','my_bootcamp_missing_documents_v1','bootcamp_reminder_blocked_users_v1')) THEN
    RAISE EXCEPTION 'documents_rpc_name_conflict';
  END IF;
END $$;

CREATE TABLE public.participant_documents (
  user_id uuid REFERENCES public.users(id) ON DELETE CASCADE,
  kind text CHECK (kind IN ('pas_foto','ijazah')),
  storage_path text NOT NULL,
  mime_type text,
  size_bytes int,
  uploaded_at timestamptz DEFAULT now(),
  PRIMARY KEY(user_id,kind)
);
ALTER TABLE public.participant_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.participant_documents FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.participant_documents TO authenticated;
CREATE POLICY participant_documents_owner_read ON public.participant_documents
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY participant_documents_admin_read ON public.participant_documents
  FOR SELECT TO authenticated USING ((SELECT public.app_is_admin()));

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('participant-documents','participant-documents',false,5242880,ARRAY['image/jpeg','image/png','application/pdf']);
-- Restrictive policies compose with every permissive policy without changing access to other buckets.
CREATE POLICY e17_participant_documents_boundary ON storage.objects AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (bucket_id IS DISTINCT FROM 'participant-documents') WITH CHECK (bucket_id IS DISTINCT FROM 'participant-documents');
CREATE POLICY e17_participant_documents_boundary ON storage.buckets AS RESTRICTIVE FOR ALL TO PUBLIC
  USING (id <> 'participant-documents' AND name <> 'participant-documents')
  WITH CHECK (id <> 'participant-documents' AND name <> 'participant-documents');

CREATE FUNCTION public.participant_document_record_v1(p_user_id uuid,p_kind text,p_path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  object_size text;
  object_mime text;
  size_bytes int;
  stored_at timestamptz;
BEGIN
  IF p_user_id IS NULL OR p_kind IS NULL OR p_kind NOT IN ('pas_foto','ijazah') OR p_path IS NULL
    OR p_path COLLATE pg_catalog."C" !~ ('^'||p_user_id::text||'/'||p_kind||'-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|pdf)$') THEN
    RAISE EXCEPTION 'documents_invalid_path' USING ERRCODE='22023';
  END IF;

  -- Serialize first and subsequent confirmations for one participant; compatible with users FK KEY SHARE.
  PERFORM FROM public.users u WHERE u.id=p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT FROM public.bootcamp_document_requirements m JOIN public.enrollments e ON e.id=m.enrollment_id AND e.user_id=m.user_id
    WHERE m.user_id=p_user_id AND e.status='aktif' AND e.tier='bootcamp'
  ) THEN
    RAISE EXCEPTION 'documents_not_required' USING ERRCODE='42501';
  END IF;
  SELECT o.metadata->>'size',o.metadata->>'mimetype' INTO object_size,object_mime
  FROM storage.objects o WHERE o.bucket_id='participant-documents' AND o.name=p_path FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'documents_object_not_found' USING ERRCODE='22023';
  END IF;
  -- Check before casting: corrupt, empty or oversized metadata cannot be recorded.
  IF object_size IS NULL OR object_size COLLATE pg_catalog."C" !~ '^[1-9][0-9]{0,6}$'
    OR object_mime IS DISTINCT FROM (CASE right(p_path,3) WHEN 'jpg' THEN 'image/jpeg' WHEN 'png' THEN 'image/png' ELSE 'application/pdf' END)
    OR (p_kind='pas_foto' AND object_mime='application/pdf') THEN
    RAISE EXCEPTION 'documents_invalid_metadata' USING ERRCODE='22023';
  END IF;
  size_bytes := object_size::int;
  IF size_bytes > (CASE WHEN p_kind='pas_foto' THEN 2097152 ELSE 5242880 END) THEN
    RAISE EXCEPTION 'documents_invalid_metadata' USING ERRCODE='22023';
  END IF;
  -- A valid confirmation or retry never replaces the first committed object.
  SELECT d.uploaded_at INTO stored_at FROM public.participant_documents d WHERE d.user_id=p_user_id AND d.kind=p_kind;
  IF NOT FOUND THEN
    INSERT INTO public.participant_documents AS d (user_id,kind,storage_path,mime_type,size_bytes,uploaded_at)
      VALUES (p_user_id,p_kind,p_path,object_mime,size_bytes,clock_timestamp())
      RETURNING d.uploaded_at INTO stored_at;
  END IF;
  RETURN jsonb_build_object('kind',p_kind,'uploaded_at',stored_at);
END $$;

CREATE FUNCTION public.my_bootcamp_missing_documents_v1()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH me AS (SELECT auth.uid() AS id)
  SELECT ARRAY(
    SELECT required.kind
    FROM me CROSS JOIN (VALUES ('pas_foto',1),('ijazah',2)) required(kind,position)
    WHERE EXISTS (
      SELECT FROM public.bootcamp_document_requirements m JOIN public.enrollments e ON e.id=m.enrollment_id AND e.user_id=m.user_id
      WHERE m.user_id=me.id AND e.status='aktif' AND e.tier='bootcamp'
    ) AND NOT EXISTS (SELECT FROM public.participant_documents d WHERE d.user_id=me.id AND d.kind=required.kind)
    ORDER BY required.position
  );
$$;

CREATE FUNCTION public.bootcamp_reminder_blocked_users_v1(p_user_ids uuid[])
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT ARRAY(
    SELECT DISTINCT supplied.id FROM unnest(p_user_ids) supplied(id)
    WHERE EXISTS (
      SELECT FROM public.bootcamp_document_requirements m JOIN public.enrollments e ON e.id=m.enrollment_id AND e.user_id=m.user_id
      WHERE m.user_id=supplied.id AND e.status='aktif' AND e.tier='bootcamp'
    ) AND EXISTS (
      SELECT FROM (VALUES ('pas_foto'),('ijazah')) required(kind)
      WHERE NOT EXISTS (SELECT FROM public.participant_documents d WHERE d.user_id=supplied.id AND d.kind=required.kind)
    ) ORDER BY supplied.id
  );
$$;

REVOKE ALL ON FUNCTION public.participant_document_record_v1(uuid,text,text),public.my_bootcamp_missing_documents_v1(),
  public.bootcamp_reminder_blocked_users_v1(uuid[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.participant_document_record_v1(uuid,text,text),public.bootcamp_reminder_blocked_users_v1(uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.my_bootcamp_missing_documents_v1() TO authenticated, service_role;

DO $$
DECLARE
  docs constant regclass := 'public.participant_documents'::regclass;
  record_rpc constant regprocedure := 'public.participant_document_record_v1(uuid,text,text)'::regprocedure;
  missing_rpc constant regprocedure := 'public.my_bootcamp_missing_documents_v1()'::regprocedure;
  reminder_rpc constant regprocedure := 'public.bootcamp_reminder_blocked_users_v1(uuid[])'::regprocedure;
  api name;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_class c WHERE c.oid=docs AND c.relowner='postgres'::regrole AND c.relrowsecurity)
    OR EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid=docs
      AND a.grantee <> c.relowner AND NOT (a.grantee='authenticated'::regrole AND a.privilege_type='SELECT' AND NOT a.is_grantable)) THEN
    RAISE EXCEPTION 'documents_table_acl_drift';
  END IF;
  FOREACH api IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
    IF has_table_privilege(api,docs,'SELECT') IS DISTINCT FROM (api='authenticated')
      OR has_any_column_privilege(api,docs,'SELECT') IS DISTINCT FROM (api='authenticated')
      OR has_any_column_privilege(api,docs,'INSERT,UPDATE,REFERENCES')
      OR has_table_privilege(api,docs,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
      RAISE EXCEPTION 'documents_table_acl_drift: %', api;
    END IF;
    IF has_function_privilege(api,record_rpc,'EXECUTE') IS DISTINCT FROM (api='service_role')
      OR has_function_privilege(api,reminder_rpc,'EXECUTE') IS DISTINCT FROM (api='service_role')
      OR has_function_privilege(api,missing_rpc,'EXECUTE') IS DISTINCT FROM (api<>'anon')
      OR (api<>'anon' AND NOT has_schema_privilege(api,'public','USAGE')) THEN
      RAISE EXCEPTION 'documents_rpc_acl_drift: %', api;
    END IF;
  END LOOP;
  IF NOT has_schema_privilege('authenticated','auth','USAGE')
    OR NOT coalesce(has_function_privilege('authenticated',to_regprocedure('auth.uid()'),'EXECUTE'),false)
    OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN (record_rpc,missing_rpc,reminder_rpc) AND p.proowner='postgres'::regrole
      AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'] AND (p.oid<>reminder_rpc OR p.provolatile='s')) <> 3
    OR EXISTS (SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid IN (record_rpc,missing_rpc,reminder_rpc)
      AND a.grantee <> p.proowner AND NOT (a.grantor=p.proowner AND a.privilege_type='EXECUTE' AND NOT a.is_grantable
        AND (a.grantee='service_role'::regrole OR (p.oid=missing_rpc AND a.grantee='authenticated'::regrole)))) THEN
    RAISE EXCEPTION 'documents_rpc_acl_drift';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
