BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL search_path = pg_catalog;
DO $$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'bootcamp_apply_requires_postgres';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) <> 3
    OR EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')
      AND (rolsuper OR pg_has_role(oid,'postgres'::regrole,'MEMBER') OR rolbypassrls IS DISTINCT FROM (rolname='service_role')))
    OR pg_has_role('anon','service_role','MEMBER') OR pg_has_role('authenticated','service_role','MEMBER') THEN
    RAISE EXCEPTION 'bootcamp_api_role_drift';
  END IF;
END $$;

CREATE TABLE public.bootcamp_participant_profiles (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  phone text,
  domicile text,
  institution text,
  current_status text CHECK (current_status IN ('Pelajar','Mahasiswa','Fresh Graduate','Karyawan','Umum'))
);
ALTER TABLE public.bootcamp_participant_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bootcamp_participant_profiles FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.bootcamp_participant_profiles TO authenticated;
CREATE POLICY bootcamp_participant_profiles_admin_read ON public.bootcamp_participant_profiles
  FOR SELECT TO authenticated USING (public.app_is_admin());
CREATE POLICY bootcamp_participant_profiles_owner_read ON public.bootcamp_participant_profiles
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.bootcamp_document_requirements (
  enrollment_id uuid PRIMARY KEY REFERENCES public.enrollments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.bootcamp_document_requirements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bootcamp_document_requirements FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.bootcamp_document_requirements TO authenticated;
CREATE POLICY bootcamp_document_requirements_admin_read ON public.bootcamp_document_requirements
  FOR SELECT TO authenticated USING (public.app_is_admin());
CREATE POLICY bootcamp_document_requirements_owner_read ON public.bootcamp_document_requirements
  FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE FUNCTION public.bootcamp_import_participant_v1(
  p_actor_id uuid, p_batch_id uuid, p_user_id uuid, p_full_name text,
  p_phone text, p_domicile text, p_institution text, p_current_status text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  participant public.users%ROWTYPE;
  private_profile public.bootcamp_participant_profiles%ROWTYPE;
  field_pair record;
  values_to_fill jsonb := '{}';
  filled jsonb := '[]';
  conflicts jsonb := '[]';
  outcome text;
  enrollment_id uuid;
  existing_tier text;
  existing_status text;
BEGIN
  IF NOT EXISTS (SELECT FROM public.users u WHERE u.id = p_actor_id AND u.role = 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'bootcamp_actor_not_admin';
  END IF;
  IF NOT EXISTS (SELECT FROM public.batches b WHERE b.id = p_batch_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'bootcamp_batch_not_found';
  END IF;

  p_full_name := nullif(regexp_replace(p_full_name,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  p_phone := nullif(regexp_replace(p_phone,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  p_domicile := nullif(regexp_replace(p_domicile,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  p_institution := nullif(regexp_replace(p_institution,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  p_current_status := nullif(regexp_replace(p_current_status,'^[[:space:]]+|[[:space:]]+$','','g'),'');
  IF p_full_name IS NULL OR char_length(p_full_name) > 255
    OR p_phone IS NULL OR p_phone !~ '^([+]62|62|0)8[0-9]{7,12}$'
    OR p_domicile IS NULL OR char_length(p_domicile) > 255
    OR char_length(p_institution) > 255
    OR p_current_status IS NULL OR p_current_status NOT IN ('Pelajar','Mahasiswa','Fresh Graduate','Karyawan','Umum') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'bootcamp_invalid_profile';
  END IF;

  -- Serialize profile fills without blocking the FK's KEY SHARE in legacy enrollment inserts.
  SELECT u.* INTO participant FROM public.users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'bootcamp_user_not_found';
  END IF;
  IF participant.role IN ('admin','mentor') THEN
    outcome := 'staff_skipped';
  ELSE
    SELECT e.id, e.tier, e.status INTO enrollment_id, existing_tier, existing_status
    FROM public.enrollments e WHERE e.user_id = p_user_id AND e.batch_id = p_batch_id;
    IF FOUND THEN
      outcome := 'already_enrolled';
    ELSE
      -- The unique constraint also arbitrates inserts from paths outside this RPC.
      INSERT INTO public.enrollments AS e (user_id,batch_id,tier,status,enrollment_source)
      VALUES (p_user_id,p_batch_id,'bootcamp','aktif','bulk_import')
      ON CONFLICT ON CONSTRAINT enrollments_user_batch_unique DO NOTHING
      RETURNING e.id INTO enrollment_id;
      IF NOT FOUND THEN
        SELECT e.id, e.tier, e.status INTO enrollment_id, existing_tier, existing_status
        FROM public.enrollments e WHERE e.user_id = p_user_id AND e.batch_id = p_batch_id;
        IF NOT FOUND THEN
          RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'bootcamp_retry_enrollment';
        END IF;
        outcome := 'already_enrolled';
      ELSE
        outcome := 'enrolled';
        SELECT p.* INTO private_profile FROM public.bootcamp_participant_profiles p WHERE p.user_id = p_user_id;
        FOR field_pair IN SELECT * FROM (VALUES
          ('full_name', participant.full_name::text, p_full_name),
          ('phone', coalesce(nullif(regexp_replace(private_profile.phone,'^[[:space:]]*$',''),''),participant.phone), p_phone),
          ('domicile', coalesce(nullif(regexp_replace(private_profile.domicile,'^[[:space:]]*$',''),''),participant.domicile), p_domicile),
          ('institution', coalesce(nullif(regexp_replace(private_profile.institution,'^[[:space:]]*$',''),''),participant.institution), p_institution),
          ('current_status', private_profile.current_status, p_current_status)
        ) AS fields(name, previous, incoming) LOOP
          IF field_pair.incoming IS NOT NULL THEN
            IF field_pair.previous IS NULL OR field_pair.previous ~ '^[[:space:]]*$' THEN
              filled := filled || jsonb_build_array(field_pair.name);
              values_to_fill := values_to_fill || jsonb_build_object(field_pair.name,field_pair.incoming);
            ELSIF field_pair.previous <> field_pair.incoming THEN
              conflicts := conflicts || jsonb_build_array(jsonb_build_object('field',field_pair.name));
            END IF;
          END IF;
        END LOOP;
        IF participant.role IS NULL OR values_to_fill ? 'full_name' THEN
          UPDATE public.users SET
            role = coalesce(participant.role,'siswa'),
            full_name = coalesce(values_to_fill->>'full_name',participant.full_name)
          WHERE id = p_user_id;
        END IF;
        IF values_to_fill - 'full_name' <> '{}'::jsonb THEN
          INSERT INTO public.bootcamp_participant_profiles AS p (user_id,phone,domicile,institution,current_status)
          VALUES (p_user_id,values_to_fill->>'phone',values_to_fill->>'domicile',values_to_fill->>'institution',values_to_fill->>'current_status')
          ON CONFLICT (user_id) DO UPDATE SET
            phone = coalesce(EXCLUDED.phone,p.phone),
            domicile = coalesce(EXCLUDED.domicile,p.domicile),
            institution = coalesce(EXCLUDED.institution,p.institution),
            current_status = coalesce(EXCLUDED.current_status,p.current_status);
        END IF;
        INSERT INTO public.bootcamp_document_requirements (enrollment_id,user_id,created_by)
        VALUES (enrollment_id,p_user_id,p_actor_id);
      END IF;
    END IF;
  END IF;
  RETURN jsonb_build_object('outcome',outcome,'profile_filled',filled,'profile_conflicts',conflicts,
    'existing_tier',existing_tier,'existing_status',existing_status,'enrollment_id',enrollment_id);
END $$;

REVOKE ALL ON FUNCTION public.bootcamp_import_participant_v1(uuid,uuid,uuid,text,text,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bootcamp_import_participant_v1(uuid,uuid,uuid,text,text,text,text,text) TO service_role;

DO $$
DECLARE
  rpc constant regprocedure := 'public.bootcamp_import_participant_v1(uuid,uuid,uuid,text,text,text,text,text)'::regprocedure;
  tbl regclass;
  boundary text;
  api name;
BEGIN
  FOR tbl,boundary IN SELECT * FROM (VALUES
    ('public.bootcamp_document_requirements'::regclass,'marker'),
    ('public.bootcamp_participant_profiles'::regclass,'profile')
  ) AS t(rel,kind) LOOP
    IF EXISTS (SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE c.oid=tbl
        AND a.grantee <> c.relowner AND NOT (a.grantee='authenticated'::regrole AND a.privilege_type='SELECT' AND NOT a.is_grantable))
      OR NOT EXISTS (SELECT FROM pg_class c WHERE c.oid=tbl AND c.relowner='postgres'::regrole AND c.relrowsecurity)
      OR EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid=tbl AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL) THEN
      RAISE EXCEPTION 'bootcamp_%_acl_drift', boundary;
    END IF;
    FOREACH api IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
      IF has_table_privilege(api,tbl,'SELECT') IS DISTINCT FROM (api='authenticated')
        OR has_any_column_privilege(api,tbl,'SELECT') IS DISTINCT FROM (api='authenticated')
        OR has_any_column_privilege(api,tbl,'INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(api,tbl,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR (api<>'authenticated' AND pg_has_role(api,'authenticated','SET')) THEN
        RAISE EXCEPTION 'bootcamp_%_acl_drift: %', boundary, api;
      END IF;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid=rpc
      AND a.grantee <> p.proowner AND NOT (a.grantee='service_role'::regrole AND a.privilege_type='EXECUTE' AND NOT a.is_grantable))
    OR NOT EXISTS (SELECT FROM pg_proc p WHERE p.oid=rpc AND p.proowner='postgres'::regrole AND p.prosecdef AND p.proconfig=ARRAY['search_path=""'])
    OR has_function_privilege('anon',rpc,'EXECUTE')
    OR has_function_privilege('authenticated',rpc,'EXECUTE')
    OR NOT has_function_privilege('service_role',rpc,'EXECUTE') THEN
    RAISE EXCEPTION 'bootcamp_rpc_acl_drift';
  END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
