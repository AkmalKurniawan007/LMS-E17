-- PHASE 4B-0: enrollment mutation boundary BEFORE adding tier.
-- LOCAL DRAFT ONLY. Do not run without separate staging approval/review.
-- PostgreSQL 17 only (170000 <= version < 180000; MAINTAIN is PG17+).
-- Upfront ACCESS EXCLUSIVE lock on enrollments and SHARE ROW EXCLUSIVE on users with NOWAIT.
-- Requires the reviewed phase 3 users.role guard and app_is_admin helper.
-- Preserve authenticated admin session writes used by existing batch/student UI.
-- authenticated retains DML grants, but RLS AND a BEFORE trigger require app admin.
-- Trusted SQL postgres/service_role/supabase_admin remain available.
-- IMPORTANT: existing broad SELECT policy remains unchanged and is still a residual risk.
-- No tier column/default/backfill, account/row mutation, or access lifecycle rewrite here.
BEGIN;

DO $$
DECLARE
  v_version int;
  v_col_count int;
  v_policies text[];
  v_untrusted_type record;
BEGIN
  -- Transaction-local lookup path; public objects remain explicitly qualified.
  -- pg_get_expr also qualifies public helpers under this fixed path; compare that spelling.
  SET LOCAL search_path = pg_catalog;

  -- 1. PG17-only supported bound
  v_version := current_setting('server_version_num')::int;
  IF v_version < 170000 OR v_version >= 180000 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Versi PostgreSQL % di luar batasan yang didukung (17.x).', v_version
      USING ERRCODE = '55000';
  END IF;

  -- 2. Verify executor identity and separate schema privileges
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Pelaksana migrasi (%) bukan role pengelola yang disetujui (postgres).', current_user
      USING ERRCODE = '55000';
  END IF;
  IF NOT has_schema_privilege(current_user, 'public', 'CREATE')
    OR NOT has_schema_privilege(current_user, 'public', 'USAGE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Pelaksana DDL tidak memiliki izin CREATE dan USAGE pada skema public.'
      USING ERRCODE = '55000';
  END IF;

  -- 3. Verify core role flags in pg_roles (exact flags)
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'postgres' AND rolbypassrls AND rolinherit AND NOT rolsuper
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND rolbypassrls AND rolinherit AND NOT rolsuper
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'anon' AND NOT rolbypassrls AND NOT rolsuper
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'authenticated' AND NOT rolbypassrls AND NOT rolsuper
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Konfigurasi flag role Supabase inti (rolbypassrls/rolsuper/rolinherit) tidak sesuai metadata.'
      USING ERRCODE = '55000';
  END IF;

  -- 4. Verify relations exist before locking
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments')
      AND relkind = 'r' AND relrowsecurity AND NOT relforcerowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.users')
      AND relkind = 'r' AND relrowsecurity AND NOT relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: enrollments atau users bukan tabel reguler dengan RLS aktif tanpa FORCE.'
      USING ERRCODE = '55000';
  END IF;

  -- 5. Consistent alphabetical upfront locking with NOWAIT
  -- Error 55P03 (lock_not_available) indicates concurrent access -> STOP, no autoretry.
  SET LOCAL lock_timeout = '5s';
  LOCK TABLE public.enrollments IN ACCESS EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;

  -- 6. RE-CHECK UNDER LOCK: Verify trusted table owners and RLS/FORCE state
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid = 'public.enrollments'::regclass AND r.rolname = 'postgres'
      AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid = 'public.users'::regclass AND r.rolname = 'postgres'
      AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Owner atau status RLS/FORCE public.enrollments/users di bawah lock tidak sesuai snapshot.'
      USING ERRCODE = '55000';
  END IF;

  -- 7. Validate exact 10-column contract on public.enrollments under lock
  SELECT count(*) INTO v_col_count
  FROM pg_attribute
  WHERE attrelid = 'public.enrollments'::regclass AND attnum > 0 AND NOT attisdropped;
  IF v_col_count <> 10 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Jumlah kolom public.enrollments (%) bukan 10 seperti snapshot OLD.', v_col_count
      USING ERRCODE = '55000';
  END IF;

  -- Check no unexpected GENERATED or IDENTITY columns on enrollments
  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.enrollments'::regclass AND attnum > 0 AND NOT attisdropped
      AND (attgenerated <> '' OR attidentity <> '')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan kolom IDENTITY atau GENERATED pada public.enrollments.' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attrelid = 'public.enrollments'::regclass AND a.attname = 'id'
      AND a.atttypid = 'uuid'::regtype AND a.attnotnull AND a.atthasdef
      AND md5(ad.adbin::text) = '5c63b238c4469d60a57463becaf8815f'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'user_id' AND atttypid = 'uuid'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'batch_id' AND atttypid = 'uuid'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN pg_type t ON t.oid = a.atttypid
    JOIN pg_namespace tn ON tn.oid = t.typnamespace
    JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attrelid = 'public.enrollments'::regclass AND a.attname = 'status'
      AND t.typname = 'enrollment_status' AND tn.nspname = 'public'
      AND NOT a.attnotnull AND a.atthasdef
      AND md5(ad.adbin::text) = 'e733fe8bf1e8e7267cfc48fa27264d80'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'status_reason' AND atttypid = 'text'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'final_grade' AND atttypid = 'numeric'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'attendance_percentage' AND atttypid = 'numeric'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attrelid = 'public.enrollments'::regclass AND a.attname = 'created_at'
      AND a.atttypid = 'timestamptz'::regtype AND NOT a.attnotnull AND a.atthasdef
      AND md5(ad.adbin::text) = 'f31d09d1fa2c202be916b94e9ccd13c8'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attrelid = 'public.enrollments'::regclass AND a.attname = 'enrollment_source'
      AND a.atttypid = 'text'::regtype AND a.attnotnull AND a.atthasdef
      AND md5(ad.adbin::text) = 'f8dc52e2c5f8f6fb522b0b3afe126295'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'checkout_order_id' AND atttypid = 'uuid'::regtype AND NOT attnotnull AND NOT atthasdef
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kontrak 10 kolom inti public.enrollments tidak sesuai snapshot metadata.' USING ERRCODE = '55000';
  END IF;

  -- 8. First install: tier column must NOT exist yet
  IF EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'tier' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom tier sudah ada; migrasi 000005 hanya untuk skema pra-tier.' USING ERRCODE = '55000';
  END IF;

  -- 9. Check key constraints on public.enrollments
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_pkey' AND contype = 'p'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_user_id_fkey' AND contype = 'f'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_batch_id_fkey' AND contype = 'f'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_checkout_order_id_fkey' AND contype = 'f'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_user_batch_unique' AND contype = 'u'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_enrollment_source_check' AND contype = 'c' AND convalidated
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Constraint inti (PK, FK, UNIQUE, CHECK) pada enrollments tidak lengkap.' USING ERRCODE = '55000';
  END IF;

  -- 10. Type safety gate with core internal/c language verification
  SELECT t.oid, t.typname INTO v_untrusted_type
  FROM pg_catalog.pg_type t
  LEFT JOIN pg_catalog.pg_proc p_out
    ON p_out.oid = t.typoutput AND p_out.oid < 16384 AND p_out.pronamespace = 'pg_catalog'::regnamespace
  LEFT JOIN pg_catalog.pg_language l_out ON l_out.oid = p_out.prolang AND l_out.lanname IN ('internal', 'c')
  LEFT JOIN pg_catalog.pg_proc p_mod
    ON p_mod.oid = t.typmodout AND p_mod.oid < 16384 AND p_mod.pronamespace = 'pg_catalog'::regnamespace
  LEFT JOIN pg_catalog.pg_language l_mod ON l_mod.oid = p_mod.prolang AND l_mod.lanname IN ('internal', 'c')
  WHERE (p_out.oid IS NULL OR l_out.oid IS NULL)
     OR (t.typmodout != 0 AND (p_mod.oid IS NULL OR l_mod.oid IS NULL))
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan tipe data tak tepercaya di katalog (%). Operasi dibatalkan.', v_untrusted_type.typname
      USING ERRCODE = '55000';
  END IF;

  -- Reviewed OLD contract: names/namespaces/typmods/positions, not just column count.
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('id', 1, 'pg_catalog', 'uuid', true, '5c63b238c4469d60a57463becaf8815f'),
      ('user_id', 2, 'pg_catalog', 'uuid', false, NULL),
      ('batch_id', 3, 'pg_catalog', 'uuid', false, NULL),
      ('status', 4, 'public', 'enrollment_status', false, 'e733fe8bf1e8e7267cfc48fa27264d80'),
      ('status_reason', 5, 'pg_catalog', 'text', false, NULL),
      ('final_grade', 6, 'pg_catalog', 'numeric', false, NULL),
      ('attendance_percentage', 7, 'pg_catalog', 'numeric', false, NULL),
      ('created_at', 8, 'pg_catalog', 'timestamptz', false, 'f31d09d1fa2c202be916b94e9ccd13c8'),
      ('enrollment_source', 9, 'pg_catalog', 'text', true, 'f8dc52e2c5f8f6fb522b0b3afe126295'),
      ('checkout_order_id', 10, 'pg_catalog', 'uuid', false, NULL)
    ) AS spec(column_name, position, type_schema, type_name, not_null, default_hash)
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = 'public.enrollments'::regclass
      AND a.attname = spec.column_name AND NOT a.attisdropped
    LEFT JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE (
      a.attnum = spec.position AND n.nspname = spec.type_schema AND t.typname = spec.type_name
      AND a.atttypmod = -1 AND a.attnotnull = spec.not_null
      AND a.attidentity = '' AND a.attgenerated = ''
      AND a.atthasdef = (spec.default_hash IS NOT NULL)
      AND md5(d.adbin::text) IS NOT DISTINCT FROM spec.default_hash
    ) IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kontrak posisi/namespace/typmod/default enrollment berubah.' USING ERRCODE = '55000';
  END IF;

  -- PK/FK/UNIQUE/CHECK identity includes columns, target, actions and validation.
  IF (SELECT count(*) FROM pg_catalog.pg_constraint WHERE conrelid = 'public.enrollments'::regclass) <> 6 OR EXISTS (
    SELECT 1 FROM (VALUES
      ('enrollments_pkey', 'p', ARRAY['id'], NULL::text, NULL::text[], ' ', ' ', ' ', NULL::text, true),
      ('enrollments_user_batch_unique', 'u', ARRAY['user_id','batch_id'], NULL, NULL, ' ', ' ', ' ', NULL, true),
      ('enrollments_user_id_fkey', 'f', ARRAY['user_id'], 'public.users', ARRAY['id'], 'a', 'a', 's', NULL, true),
      ('enrollments_batch_id_fkey', 'f', ARRAY['batch_id'], 'public.batches', ARRAY['id'], 'a', 'a', 's', NULL, true),
      ('enrollments_checkout_order_id_fkey', 'f', ARRAY['checkout_order_id'], 'public.checkout_orders', ARRAY['id'], 'a', 'n', 's', NULL, true),
      ('enrollments_enrollment_source_check', 'c', ARRAY['enrollment_source'], NULL, NULL, ' ', ' ', ' ', '6b161edf635af61e93fec68e19716dbe', false)
    ) AS spec(name, kind, local_columns, target, target_columns, update_action, delete_action, match_type, check_hash, no_inherit)
    LEFT JOIN pg_catalog.pg_constraint c ON c.conrelid = 'public.enrollments'::regclass AND c.conname = spec.name
    WHERE (
      c.contype::text = spec.kind AND c.convalidated AND NOT c.condeferrable AND NOT c.condeferred
      AND c.connoinherit = spec.no_inherit
      AND ARRAY(SELECT a.attname::text FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY k(num, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num ORDER BY k.ord) = spec.local_columns
      AND c.confrelid = COALESCE(to_regclass(spec.target)::oid, 0::oid)
      AND CASE WHEN spec.target IS NULL THEN c.confkey IS NULL ELSE
        ARRAY(SELECT a.attname::text FROM pg_catalog.unnest(c.confkey) WITH ORDINALITY k(num, ord)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num ORDER BY k.ord) = spec.target_columns END
      AND c.confupdtype::text = spec.update_action AND c.confdeltype::text = spec.delete_action
      AND c.confmatchtype::text = spec.match_type AND md5(c.conbin::text) IS NOT DISTINCT FROM spec.check_hash
      AND CASE WHEN c.contype IN ('p','u') THEN EXISTS (
        SELECT 1 FROM pg_catalog.pg_index i WHERE i.indexrelid = c.conindid AND i.indrelid = c.conrelid
          AND i.indisunique AND i.indisprimary = (c.contype = 'p')
          AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
          AND i.indpred IS NULL AND i.indexprs IS NULL AND NOT i.indnullsnotdistinct
          AND i.indnatts = i.indnkeyatts AND i.indnkeyatts = pg_catalog.cardinality(c.conkey)
          AND ARRAY(SELECT pg_catalog.unnest(i.indkey::smallint[])) = c.conkey
      ) ELSE true END
    ) IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kontrak constraint/index enrollment berubah.' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)')
      AND p.oid < 16384 AND n.nspname = 'pg_catalog' AND l.lanname IN ('internal','c')
      AND p.prorettype = 'pg_catalog.text'::regtype
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Deparser inti tidak terverifikasi.' USING ERRCODE = '55000';
  END IF;

  -- 11. Exact baseline policy set verification on raw pg_policy (NO unsafe pg_policies view)
  SELECT array_agg(polname::text ORDER BY polname::text) INTO v_policies
  FROM pg_catalog.pg_policy
  WHERE polrelid = 'public.enrollments'::regclass;
  IF v_policies IS DISTINCT FROM ARRAY[
    'Allow delete for authenticated users', 'Allow insert for authenticated users',
    'Allow select for authenticated users', 'Allow update for authenticated users'
  ]::text[] THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy enrollments berbeda dari metadata yang direview (%). Jangan replay/bypass.', v_policies
      USING ERRCODE = '55000';
  END IF;

  -- Validate exact command, roles, permissiveness, and expressions for all 4 baseline policies
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'Allow select for authenticated users'
      AND polcmd = 'r' AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND pg_catalog.pg_get_expr(polqual, polrelid) = 'public.app_is_lms_member()' AND polwithcheck IS NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'Allow insert for authenticated users'
      AND polcmd = 'a' AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND polqual IS NULL AND pg_catalog.pg_get_expr(polwithcheck, polrelid) = 'public.app_is_lms_member()'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'Allow update for authenticated users'
      AND polcmd = 'w' AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND pg_catalog.pg_get_expr(polqual, polrelid) = 'public.app_is_lms_member()'
      AND pg_catalog.pg_get_expr(polwithcheck, polrelid) = 'public.app_is_lms_member()'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'Allow delete for authenticated users'
      AND polcmd = 'd' AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND pg_catalog.pg_get_expr(polqual, polrelid) = 'public.app_is_lms_member()' AND polwithcheck IS NULL
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Detail policy baseline (cmd, roles, permissive, qual, with_check) tidak sesuai snapshot.'
      USING ERRCODE = '55000';
  END IF;

  -- 12. Validate helper functions: prokind, language, return, secdef, search_path, owner, and body fingerprint
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.app_is_admin()')
      AND p.prokind = 'f' AND l.lanname = 'sql' AND p.prosqlbody IS NULL
      AND p.prosecdef AND p.prorettype = 'bool'::regtype AND p.pronargs = 0
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND r.rolname = 'postgres'
      AND md5(p.prosrc) = '900fe66c6d1834ba4e84da55a3222be8'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: public.app_is_admin() tidak sesuai metadata atau sidik jari yang direview.' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_users_role()')
      AND p.prokind = 'f' AND l.lanname = 'plpgsql' AND p.prosqlbody IS NULL
      AND p.prosecdef AND p.prorettype = 'trigger'::regtype AND p.pronargs = 0
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND r.rolname = 'postgres'
      AND md5(p.prosrc) = '5e1260acb32cdf73ae48e85d861fe128'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: public.guard_users_role() tidak sesuai metadata atau sidik jari yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Complete reviewed helper envelope, including the retained SELECT helper and additive ACLs.
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('public.app_is_admin()', 'sql', 'pg_catalog.bool', 's', 'search_path=""', '900fe66c6d1834ba4e84da55a3222be8', ARRAY['postgres','authenticated','service_role']),
      ('public.guard_users_role()', 'plpgsql', 'pg_catalog.trigger', 'v', 'search_path=""', '5e1260acb32cdf73ae48e85d861fe128', ARRAY['postgres','authenticated','service_role']),
      ('public.app_is_lms_member()', 'sql', 'pg_catalog.bool', 's', 'search_path=public', '3b462c87841b2383f20155b8fbe0bddb', ARRAY['PUBLIC','postgres','anon','authenticated','service_role'])
    ) spec(signature, language, return_type, volatility, config, body_hash, grantees)
    LEFT JOIN pg_catalog.pg_proc p ON p.oid = to_regprocedure(spec.signature)
    LEFT JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    LEFT JOIN pg_catalog.pg_roles owner ON owner.oid = p.proowner
    WHERE (
      p.prokind = 'f' AND p.pronamespace = 'public'::regnamespace AND owner.rolname = 'postgres'
      AND l.lanname = spec.language AND p.prorettype = to_regtype(spec.return_type)
      AND p.prosecdef AND p.pronargs = 0 AND p.pronargdefaults = 0 AND p.prosqlbody IS NULL
      AND p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames IS NULL
      AND NOT p.proretset AND NOT p.proisstrict AND NOT p.proleakproof
      AND p.provolatile::text = spec.volatility AND p.proparallel = 'u'
      AND p.proconfig = ARRAY[spec.config] AND md5(p.prosrc) = spec.body_hash
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f',p.proowner))) acl
        LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = acl.grantee
        WHERE (acl.privilege_type = 'EXECUTE' AND acl.grantor = p.proowner AND NOT acl.is_grantable
          AND (CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE gr.rolname END) = ANY(spec.grantees)) IS NOT TRUE
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.unnest(spec.grantees) AS g(name)
        WHERE NOT EXISTS (
          SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f',p.proowner))) acl
          LEFT JOIN pg_catalog.pg_roles gr ON gr.oid = acl.grantee
          WHERE (CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE gr.rolname END) = g.name
        )
      )
      AND has_function_privilege('anon', p.oid, 'EXECUTE') = (spec.signature = 'public.app_is_lms_member()')
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND has_function_privilege('service_role', p.oid, 'EXECUTE')
    ) IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Envelope body/config/argumen/ACL helper berbeda; perlu review, bukan relaksasi grant.' USING ERRCODE = '55000';
  END IF;

  -- 13. Validate phase 3 trigger: binding, type, enabled, unconditional, 0 args, non-internal
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.users'::regclass
      AND tgname = 'guard_users_role_trg' AND tgtype = 23 AND tgenabled = 'O'
      AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
      AND tgfoid = to_regprocedure('public.guard_users_role()')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_users_role_trg pada users belum memenuhi prasyarat.' USING ERRCODE = '55000';
  END IF;

  -- 14. Absence of 000005/000006 guard, triggers, and new admin policies
  IF to_regprocedure('public.guard_enrollment_mutation()') IS NOT NULL
    OR to_regprocedure('public.guard_enrollment_tier_required()') IS NOT NULL
    OR to_regprocedure('public.set_enrollment_tier(uuid,text)') IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.enrollments'::regclass AND NOT tgisinternal
    )
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_policy WHERE polrelid = 'public.enrollments'::regclass
        AND polname IN ('enrollments_admin_insert', 'enrollments_admin_update', 'enrollments_admin_delete')
    ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Objek guard/trigger/policy baru sudah ada; jangan ulang DDL.' USING ERRCODE = '55000';
  END IF;
END $$;

CREATE FUNCTION public.guard_enrollment_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_effective_role text;
BEGIN
  -- SECURITY DEFINER owner is not the caller. Use the actual SQL role context.
  -- request.jwt.claims.role alone is never a trusted SQL role, nor is a NULL uid.
  v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);
  IF v_effective_role NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
      RAISE EXCEPTION 'Akses ditolak: Perubahan enrollment hanya boleh dilakukan oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_enrollment_mutation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_enrollment_mutation_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_mutation();

DROP POLICY "Allow insert for authenticated users" ON public.enrollments;
DROP POLICY "Allow update for authenticated users" ON public.enrollments;
DROP POLICY "Allow delete for authenticated users" ON public.enrollments;

CREATE POLICY enrollments_admin_insert ON public.enrollments
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());
CREATE POLICY enrollments_admin_update ON public.enrollments
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin())
  WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin());
CREATE POLICY enrollments_admin_delete ON public.enrollments
  FOR DELETE TO authenticated
  USING (auth.uid() IS NOT NULL AND public.app_is_admin());

-- RLS does not protect TRUNCATE; maintenance/trigger privileges are not application needs.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.enrollments FROM PUBLIC, anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
  ON TABLE public.enrollments FROM authenticated;
DO $$
DECLARE v_column record;
BEGIN
  FOR v_column IN SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.enrollments'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.enrollments FROM PUBLIC, anon',
      v_column.attname
    );
    EXECUTE format(
      'REVOKE REFERENCES (%1$I) ON TABLE public.enrollments FROM authenticated', v_column.attname
    );
  END LOOP;
END $$;

DO $$
DECLARE
  v_privilege text;
  v_pol_count int;
  v_fn_oid oid;
  v_fn_owner oid;
BEGIN
  v_fn_oid := to_regprocedure('public.guard_enrollment_mutation()');

  -- Re-gate this deparse region; table locks do not protect global catalog DDL.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_type t
    LEFT JOIN pg_catalog.pg_proc po ON po.oid = t.typoutput AND po.oid < 16384 AND po.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language lo ON lo.oid = po.prolang AND lo.lanname IN ('internal','c')
    LEFT JOIN pg_catalog.pg_proc pm ON pm.oid = t.typmodout AND pm.oid < 16384 AND pm.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language lm ON lm.oid = pm.prolang AND lm.lanname IN ('internal','c')
    WHERE po.oid IS NULL OR lo.oid IS NULL OR (t.typmodout <> 0 AND (pm.oid IS NULL OR lm.oid IS NULL))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)')
      AND p.oid < 16384 AND p.pronamespace = 'pg_catalog'::regnamespace
      AND l.lanname IN ('internal','c') AND p.prorettype = 'pg_catalog.text'::regtype
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Gate output/typmod/deparser diblokir.' USING ERRCODE = '55000';
  END IF;

  -- Verify guard function attributes and owner
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = v_fn_oid
      AND p.prosecdef AND p.prorettype = 'trigger'::regtype AND p.prokind = 'f' AND p.prosqlbody IS NULL
      AND (p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])
      AND p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'plpgsql')
      AND p.pronargs = 0 AND p.pronargdefaults = 0 AND p.proallargtypes IS NULL AND p.proargmodes IS NULL
      AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof
      AND p.provolatile = 'v' AND p.proparallel = 'u'
      AND md5(replace(p.prosrc, E'\r\n', E'\n')) = '39feb36cab3f2aba619ff45e0a9554d8'
      AND r.rolname = 'postgres'
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: public.guard_enrollment_mutation() belum terpasang dengan benar atau owner bukan postgres.'
      USING ERRCODE = '55000';
  END IF;

  SELECT proowner INTO v_fn_owner FROM pg_proc WHERE oid = v_fn_oid;

  -- Verify trigger binding and attributes
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.enrollments'::regclass
      AND tgname = 'guard_enrollment_mutation_trg' AND tgenabled = 'O' AND tgtype = 31
      AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
      AND tgfoid = v_fn_oid
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Trigger guard_enrollment_mutation_trg tidak terpasang dengan benar.' USING ERRCODE = '55000';
  END IF;

  -- Verify exact 4 policies on raw pg_catalog.pg_policy
  SELECT count(*) INTO v_pol_count FROM pg_catalog.pg_policy WHERE polrelid = 'public.enrollments'::regclass;
  IF v_pol_count <> 4 THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Jumlah policy enrollments (%) bukan 4.', v_pol_count USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'enrollments_admin_insert' AND polcmd = 'a'
      AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND polqual IS NULL AND pg_catalog.pg_get_expr(polwithcheck, polrelid) = '((auth.uid() IS NOT NULL) AND public.app_is_admin())'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'enrollments_admin_update' AND polcmd = 'w'
      AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND pg_catalog.pg_get_expr(polqual, polrelid) = '((auth.uid() IS NOT NULL) AND public.app_is_admin())'
      AND pg_catalog.pg_get_expr(polwithcheck, polrelid) = '((auth.uid() IS NOT NULL) AND public.app_is_admin())'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'enrollments_admin_delete' AND polcmd = 'd'
      AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND pg_catalog.pg_get_expr(polqual, polrelid) = '((auth.uid() IS NOT NULL) AND public.app_is_admin())' AND polwithcheck IS NULL
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy
    WHERE polrelid = 'public.enrollments'::regclass
      AND polname = 'Allow select for authenticated users' AND polcmd = 'r'
      AND polroles = ARRAY[to_regrole('authenticated')::oid] AND polpermissive
      AND pg_catalog.pg_get_expr(polqual, polrelid) = 'public.app_is_lms_member()' AND polwithcheck IS NULL
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy enrollments tidak sesuai spesifikasi admin/select eksak.' USING ERRCODE = '55000';
  END IF;

  -- Verify direct execution revoked: check anon/authenticated roles AND check PUBLIC pseudo-grantee (grantee=0) via aclexplode
  IF has_function_privilege('anon', v_fn_oid, 'EXECUTE')
    OR has_function_privilege('authenticated', v_fn_oid, 'EXECUTE')
    OR EXISTS (
      SELECT 1 FROM pg_catalog.aclexplode(COALESCE((SELECT proacl FROM pg_proc WHERE oid = v_fn_oid), pg_catalog.acldefault('f', v_fn_owner)))
      WHERE grantee = 0 AND privilege_type = 'EXECUTE'
    ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Izin EXECUTE guard_enrollment_mutation masih terbuka untuk anon, authenticated, atau PUBLIC.'
      USING ERRCODE = '55000';
  END IF;

  -- Verify privileges on enrollments
  IF has_table_privilege('anon', 'public.enrollments', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.enrollments', 'INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.enrollments', 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.enrollments', 'REFERENCES') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Izin mutasi anon atau bypass RLS masih tersedia (termasuk inherited).' USING ERRCODE = '55000';
  END IF;

  FOREACH v_privilege IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('authenticated', 'public.enrollments', v_privilege)
      OR NOT has_table_privilege('service_role', 'public.enrollments', v_privilege) THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Jalur authenticated admin/service_role kehilangan izin %.', v_privilege USING ERRCODE = '55000';
    END IF;
  END LOOP;
END $$;

COMMIT;
