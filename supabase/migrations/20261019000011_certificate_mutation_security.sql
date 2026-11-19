-- PHASE 4C-4A: trusted certificate mutation foundation BEFORE public DTO/consent.
-- LOCAL DRAFT ONLY. Do not run without separate staging/compatibility approval.
-- Requires reviewed phase 3 admin helper/users.role guard; PostgreSQL 17+.
-- Does not require or execute drafts 000004 through 000010.
-- Preserve the existing SELECT policy and authenticated admin session DML.
-- No row/role/tier/backfill changes; no certificate schema/eligibility changes.
BEGIN;

DO $$
DECLARE v_policies text[];
BEGIN
  IF current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Draf ini memerlukan PostgreSQL 17+ (MAINTAIN).' USING ERRCODE = '55000';
  END IF;

  -- Migration executor, NOT application caller: executor must bypass table RLS.
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Pembuat RPC/helper/guard harus role migrasi tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  -- Role service_role must have actual RLS bypass authority, not just table grants
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Role service_role harus memiliki otoritas bypass RLS (rolsuper atau rolbypassrls).' USING ERRCODE = '55000';
  END IF;

  -- Verify all authority tables exist with RLS enabled
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.certificates')
      AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments')
      AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users')
      AND relkind = 'r' AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel certificates, enrollments, dan users harus ada dengan RLS aktif.' USING ERRCODE = '55000';
  END IF;

  -- Serialize relation DDL/writes on certificates, enrollments, and users before inspecting metadata.
  -- Busy table => stop immediately (SQLSTATE 55P03), not wait indefinitely.
  LOCK TABLE public.certificates, public.enrollments, public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;

  -- Verify exact column set, types, nullability, unbounded varchar, and no generated/identity columns (11 columns)
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.certificates')
      AND attnum > 0 AND NOT attisdropped
    HAVING count(*) = 11
      AND array_agg(attname::text ORDER BY attname::text) = ARRAY['certificate_number', 'enrollment_id', 'id', 'issued_at', 'manual_image_url', 'pdf_url', 'revoked_at', 'revoked_by', 'revoked_reason', 'status', 'verification_code']::text[]
      AND bool_and(COALESCE(
        attidentity = '' AND attgenerated = '' AND atttypmod = -1 AND (
          CASE attname
            WHEN 'id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
            WHEN 'enrollment_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull
            WHEN 'certificate_number' THEN atttypid = 'pg_catalog.varchar'::regtype AND attnotnull
            WHEN 'verification_code' THEN atttypid = 'pg_catalog.varchar'::regtype AND attnotnull
            WHEN 'pdf_url' THEN atttypid = 'pg_catalog.text'::regtype AND attnotnull
            WHEN 'issued_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'status' THEN atttypid = 'pg_catalog.varchar'::regtype AND attnotnull
            WHEN 'revoked_reason' THEN atttypid = 'pg_catalog.text'::regtype AND NOT attnotnull
            WHEN 'revoked_by' THEN atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull
            WHEN 'revoked_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
            WHEN 'manual_image_url' THEN atttypid = 'pg_catalog.text'::regtype AND NOT attnotnull
            ELSE false END
        ), false))
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom certificates berbeda dari snapshot yang direview (harus tepat 11 kolom, varchar unbounded, tanpa generated/identity).' USING ERRCODE = '55000';
  END IF;

  -- Verify exact constraint set on certificates: exactly 6 constraints (1 PK, 3 UNIQUE, 2 validated NO-ACTION nondeferrable FKs with MATCH SIMPLE 's')
  IF (
    SELECT count(*) = 6 AND bool_and(COALESCE(
      convalidated AND NOT condeferrable AND NOT condeferred AND (
        (conname = 'certificates_pkey' AND contype = 'p'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['id']::text[])
        OR (conname = 'certificates_certificate_number_key' AND contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['certificate_number']::text[])
        OR (conname = 'certificates_enrollment_id_key' AND contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['enrollment_id']::text[])
        OR (conname = 'certificates_verification_code_key' AND contype = 'u'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['verification_code']::text[])
        OR (conname = 'certificates_enrollment_id_fkey' AND contype = 'f'
          AND confrelid = to_regclass('public.enrollments')
          AND confdeltype = 'a' AND confupdtype = 'a' AND confmatchtype = 's'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['enrollment_id']::text[]
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)) = ARRAY['id']::text[])
        OR (conname = 'certificates_revoked_by_fkey' AND contype = 'f'
          AND confrelid = to_regclass('public.users')
          AND confdeltype = 'a' AND confupdtype = 'a' AND confmatchtype = 's'
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)) = ARRAY['revoked_by']::text[]
          AND (SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
               FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)) = ARRAY['id']::text[])
      ), false))
    FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.certificates')
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Constraint certificates tidak sesuai baseline (harus tepat 1 PK, 3 UNIQUE, 2 validated NO-ACTION FK nondeferrable MATCH SIMPLE s).' USING ERRCODE = '55000';
  END IF;

  -- Policy names alone are insufficient: verify commands, roles, and expressions too.
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Allow delete for authenticated users', 'Allow insert for authenticated users',
    'Allow select for authenticated users', 'Allow update for authenticated users'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates'
      AND NOT (
        permissive = 'PERMISSIVE' AND roles = ARRAY['authenticated']::name[]
        AND cmd = CASE policyname
          WHEN 'Allow insert for authenticated users' THEN 'INSERT'
          WHEN 'Allow update for authenticated users' THEN 'UPDATE'
          WHEN 'Allow delete for authenticated users' THEN 'DELETE'
          WHEN 'Allow select for authenticated users' THEN 'SELECT'
          ELSE 'UNEXPECTED' END
        AND CASE WHEN cmd = 'INSERT' THEN qual IS NULL ELSE
          regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g')
            IN ('app_is_lms_member', 'public.app_is_lms_member') END
        AND CASE WHEN cmd IN ('INSERT', 'UPDATE') THEN
          regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g')
            IN ('app_is_lms_member', 'public.app_is_lms_member')
          ELSE with_check IS NULL END
      )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy certificates berubah/bertambah. Periksa read-only; jangan replay/bypass.' USING ERRCODE = '55000';
  END IF;

  -- Verify phase 3 admin helper and users.role guard metadata and unconditional binding
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.app_is_admin()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.bool'::regtype
      AND p.pronargs = 0 AND l.lanname = 'sql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_users_role()')
      AND p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND p.pronargs = 0 AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger tg
    WHERE tg.tgrelid = to_regclass('public.users')
      AND tg.tgname = 'guard_users_role_trg' AND tg.tgtype = 23 AND tg.tgenabled = 'O'
      AND NOT tg.tgisinternal AND tg.tgconstraint = 0 AND tg.tgqual IS NULL AND tg.tgattr::text = ''
      AND tg.tgnargs = 0 AND octet_length(tg.tgargs) = 0
      AND tg.tgfoid = to_regprocedure('public.guard_users_role()')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper admin/guard role fase 3 belum memenuhi metadata prasyarat.' USING ERRCODE = '55000';
  END IF;

  -- Verify SQL roles and ensure browser roles do not bypass RLS
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')) <> 3
    OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated') AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: SQL role aplikasi tidak sesuai batas RLS yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify all 3 authority tables have trusted owners with RLS bypass
  IF (
    SELECT bool_and(COALESCE(r.rolsuper OR r.rolbypassrls, false))
    FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid IN (
      to_regclass('public.certificates'),
      to_regclass('public.enrollments'),
      to_regclass('public.users')
    )
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Owner tabel certificates, enrollments, atau users bukan role tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  -- Trusted owners check: browser roles must NOT own or inherit ownership of authority tables or functions
  IF EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.certificates'),
      to_regclass('public.enrollments'),
      to_regclass('public.users')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) OR EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_proc p ON p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, p.proowner, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Role browser memiliki/mewarisi role owner tabel atau helper prasyarat dan dapat melewati RLS.' USING ERRCODE = '55000';
  END IF;

  -- Authority functions owners must have actual RLS bypass authority (rolsuper or rolbypassrls)
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.app_is_admin()') AND (r.rolsuper OR r.rolbypassrls)
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.guard_users_role()') AND (r.rolsuper OR r.rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Owner helper admin atau guard role fase 3 bukan role tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.app_is_admin()', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Admin session tidak dapat menjalankan helper policy app_is_admin.' USING ERRCODE = '55000';
  END IF;

  -- Reject partial or replayed objects
  IF to_regprocedure('public.guard_certificate_mutation()') IS NOT NULL OR EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.certificates') AND NOT tgisinternal
  ) OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates'
      AND policyname IN ('certificates_admin_insert', 'certificates_admin_update', 'certificates_admin_delete')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Guard/trigger/policy baru certificates sudah ada; jangan overwrite atau replay DDL.' USING ERRCODE = '55000';
  END IF;
END $$;

CREATE FUNCTION public.guard_certificate_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_effective_role text;
BEGIN
  -- Definer owner is NOT caller authority. Never use JWT role text as SQL authority.
  v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);
  IF v_effective_role NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
      RAISE EXCEPTION 'Akses ditolak: Mutasi sertifikat hanya boleh dilakukan oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_certificate_mutation() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_certificate_mutation_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.certificates
  FOR EACH ROW EXECUTE FUNCTION public.guard_certificate_mutation();

DROP POLICY "Allow insert for authenticated users" ON public.certificates;
DROP POLICY "Allow update for authenticated users" ON public.certificates;
DROP POLICY "Allow delete for authenticated users" ON public.certificates;

CREATE POLICY certificates_admin_insert ON public.certificates
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());

CREATE POLICY certificates_admin_update ON public.certificates
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin())
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());

CREATE POLICY certificates_admin_delete ON public.certificates
  FOR DELETE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin());

-- TRUNCATE bypasses row triggers/RLS. Preserve authenticated IUD for admin UI.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.certificates FROM PUBLIC, anon;

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.certificates FROM authenticated;

DO $$
DECLARE v_column record;
BEGIN
  FOR v_column IN SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.certificates'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.certificates FROM PUBLIC, anon',
      v_column.attname
    );
    EXECUTE format(
      'REVOKE REFERENCES (%1$I) ON TABLE public.certificates FROM authenticated', v_column.attname
    );
  END LOOP;
END $$;

DO $$
DECLARE
  v_privilege text;
  v_policies text[];
BEGIN
  IF has_table_privilege('anon', 'public.certificates', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.certificates', 'INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.certificates', 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.certificates', 'REFERENCES') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Izin mutasi anon atau bypass RLS masih tersedia, termasuk inherited grants.' USING ERRCODE = '55000';
  END IF;

  IF has_function_privilege('anon', 'public.guard_certificate_mutation()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.guard_certificate_mutation()', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: EXECUTE guard certificate masih tersedia bagi browser.' USING ERRCODE = '55000';
  END IF;

  -- Role service_role must retain actual RLS bypass authority
  IF (SELECT count(*) = 1 AND bool_and(rolsuper OR rolbypassrls) FROM pg_roles WHERE rolname = 'service_role') IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Role service_role kehilangan otoritas bypass RLS.' USING ERRCODE = '55000';
  END IF;

  -- Verify all 3 authority tables retain trusted owners with RLS bypass
  IF (
    SELECT bool_and(COALESCE(r.rolsuper OR r.rolbypassrls, false))
    FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid IN (
      to_regclass('public.certificates'),
      to_regclass('public.enrollments'),
      to_regclass('public.users')
    )
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Owner tabel otoritas bukan role tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  -- Verify all 3 authority functions retain trusted owners with RLS bypass
  IF (
    SELECT bool_and(COALESCE(r.rolsuper OR r.rolbypassrls, false))
    FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()'),
      to_regprocedure('public.guard_certificate_mutation()')
    )
  ) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Owner fungsi otoritas bukan role tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  -- Verify browser roles do not own or inherit ownership of any authority table or function
  IF EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.certificates'),
      to_regclass('public.enrollments'),
      to_regclass('public.users')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) OR EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_proc p ON p.oid IN (
      to_regprocedure('public.app_is_admin()'),
      to_regprocedure('public.guard_users_role()'),
      to_regprocedure('public.guard_certificate_mutation()')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, p.proowner, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Role browser memiliki/mewarisi role owner tabel atau fungsi otoritas.' USING ERRCODE = '55000';
  END IF;

  FOREACH v_privilege IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('authenticated', 'public.certificates', v_privilege)
      OR NOT has_table_privilege('service_role', 'public.certificates', v_privilege) THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Jalur admin session atau service_role kehilangan izin %.', v_privilege USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- Invariance check: exact policy set and expressions
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Allow select for authenticated users', 'certificates_admin_delete',
    'certificates_admin_insert', 'certificates_admin_update'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'certificates'
      AND NOT (
        roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE' AND (
          (policyname = 'Allow select for authenticated users' AND cmd = 'SELECT' AND with_check IS NULL
            AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g') IN ('app_is_lms_member', 'public.app_is_lms_member'))
          OR (policyname = 'certificates_admin_insert' AND cmd = 'INSERT' AND qual IS NULL
            AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
          OR (policyname = 'certificates_admin_update' AND cmd = 'UPDATE'
            AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin'
            AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
          OR (policyname = 'certificates_admin_delete' AND cmd = 'DELETE' AND with_check IS NULL
            AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        )
      )
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy set certificates setelah mutasi tidak sesuai spesifikasi.' USING ERRCODE = '55000';
  END IF;

  -- Invariance check: exact unconditional trigger definition without args
  IF (SELECT count(*) = 1 AND bool_and(COALESCE(
        tgname = 'guard_certificate_mutation_trg' AND tgtype = 31 AND tgenabled = 'O'
        AND NOT tgisinternal AND tgconstraint = 0 AND tgqual IS NULL AND tgattr::text = '' AND tgnargs = 0 AND octet_length(tgargs) = 0
        AND tgfoid = to_regprocedure('public.guard_certificate_mutation()'),
        false
      )) FROM pg_trigger WHERE tgrelid = to_regclass('public.certificates') AND NOT tgisinternal) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Trigger guard_certificate_mutation_trg tidak aktif atau tidak terikat tanpa syarat dengan benar.' USING ERRCODE = '55000';
  END IF;

  -- Invariance check: trigger function attributes and trusted owner
  IF (SELECT count(*) = 1 AND bool_and(COALESCE(
        p.prosecdef AND p.prorettype = 'pg_catalog.trigger'::regtype
        AND p.pronargs = 0 AND l.lanname = 'plpgsql'
        AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
        AND (r.rolsuper OR r.rolbypassrls),
        false
      )) FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = to_regprocedure('public.guard_certificate_mutation()')) IS NOT TRUE THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Atribut guard_certificate_mutation atau owner tepercaya tidak memenuhi konfigurasi.' USING ERRCODE = '55000';
  END IF;
END $$;

COMMIT;
