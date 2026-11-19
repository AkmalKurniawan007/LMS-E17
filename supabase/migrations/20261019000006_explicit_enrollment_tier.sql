-- PHASE 4B-1: explicit enrollment tier and audited admin assignment.
-- LOCAL DRAFT ONLY. Separate staging approval and compatible application required.
-- PostgreSQL 17 only (170000 <= version < 180000).
-- Upfront consistent alphabetical locking with NOWAIT: audit_logs (SHARE ROW EXCLUSIVE), enrollments (ACCESS EXCLUSIVE), users (SHARE ROW EXCLUSIVE).
-- Requires 000005 mutation guard and admin policies. No database execution by the assistant.
-- Existing rows become SQL NULL, with NO default or backfill. NULL is unverified,
-- not bootcamp. Consumer fail-closed work is separate and REQUIRED before rollout.
BEGIN;

DO $$
DECLARE
  v_version int;
  v_audit_cols int;
  v_pol_count int;
  v_policies text[];
BEGIN
  -- Transaction-local lookup path; public/auth objects remain explicitly qualified.
  -- pg_get_expr qualifies public helpers under this fixed path as well.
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

  -- 4. Verify prerequisite tables exist before locking
  IF to_regclass('public.audit_logs') IS NULL
    OR to_regclass('public.enrollments') IS NULL
    OR to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel public.audit_logs, public.enrollments, atau public.users tidak ditemukan.'
      USING ERRCODE = '55000';
  END IF;

  -- 5. Consistent alphabetical upfront locks with NOWAIT
  -- Error 55P03 (lock_not_available) indicates concurrent access -> STOP, no autoretry.
  SET LOCAL lock_timeout = '5s';
  LOCK TABLE public.audit_logs IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.enrollments IN ACCESS EXCLUSIVE MODE NOWAIT;
  LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;

  -- 6. RE-CHECK UNDER LOCK: Verify trusted table owners and RLS/FORCE state
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid = 'public.audit_logs'::regclass AND r.rolname = 'postgres'
      AND c.relkind = 'r' AND c.relrowsecurity AND NOT c.relforcerowsecurity
  ) OR NOT EXISTS (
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
    RAISE EXCEPTION 'PRECHECK GAGAL: Owner atau status RLS/FORCE audit_logs/enrollments/users di bawah lock tidak sesuai snapshot.'
      USING ERRCODE = '55000';
  END IF;

  -- 7. Type safety gate with core internal/c language verification (before any deparsing)
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_type t
    LEFT JOIN pg_catalog.pg_proc p_out
      ON p_out.oid = t.typoutput AND p_out.oid < 16384 AND p_out.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language l_out ON l_out.oid = p_out.prolang AND l_out.lanname IN ('internal', 'c')
    LEFT JOIN pg_catalog.pg_proc p_mod
      ON p_mod.oid = t.typmodout AND p_mod.oid < 16384 AND p_mod.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language l_mod ON l_mod.oid = p_mod.prolang AND l_mod.lanname IN ('internal', 'c')
    WHERE (p_out.oid IS NULL OR l_out.oid IS NULL)
       OR (t.typmodout != 0 AND (p_mod.oid IS NULL OR l_mod.oid IS NULL))
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ditemukan tipe data tak tepercaya di katalog. Operasi dibatalkan.'
      USING ERRCODE = '55000';
  END IF;

  -- Self-contained ten-column prerequisite: migration5's earlier commit is not a persistent gate.
  IF (
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
      a.attname, a.attnum, n.nspname, t.typname, a.atttypmod, a.attnotnull,
      a.atthasdef, a.attidentity, a.attgenerated, md5(d.adbin::text)
    ) ORDER BY a.attnum)
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'public.enrollments'::regclass AND a.attnum > 0 AND NOT a.attisdropped
  ) IS DISTINCT FROM '[
    ["id",1,"pg_catalog","uuid",-1,true,true,"","","5c63b238c4469d60a57463becaf8815f"],
    ["user_id",2,"pg_catalog","uuid",-1,false,false,"","",null],
    ["batch_id",3,"pg_catalog","uuid",-1,false,false,"","",null],
    ["status",4,"public","enrollment_status",-1,false,true,"","","e733fe8bf1e8e7267cfc48fa27264d80"],
    ["status_reason",5,"pg_catalog","text",-1,false,false,"","",null],
    ["final_grade",6,"pg_catalog","numeric",-1,false,false,"","",null],
    ["attendance_percentage",7,"pg_catalog","numeric",-1,false,false,"","",null],
    ["created_at",8,"pg_catalog","timestamptz",-1,false,true,"","","f31d09d1fa2c202be916b94e9ccd13c8"],
    ["enrollment_source",9,"pg_catalog","text",-1,true,true,"","","f8dc52e2c5f8f6fb522b0b3afe126295"],
    ["checkout_order_id",10,"pg_catalog","uuid",-1,false,false,"","",null]
  ]'::jsonb THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kontrak sepuluh kolom enrollment sebelum tier berubah.' USING ERRCODE = '55000';
  END IF;

  -- Full constraint tuples, not names alone; FK referenced columns are ordinally bound.
  IF (
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
      c.conname, c.contype,
      ARRAY(SELECT a.attname::text FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY k(num, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num ORDER BY k.ord),
      CASE WHEN c.contype = 'f' THEN ns.nspname || '.' || rc.relname ELSE NULL END,
      CASE WHEN c.contype = 'f' THEN ARRAY(SELECT a.attname::text FROM pg_catalog.unnest(c.confkey) WITH ORDINALITY k(num, ord)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num ORDER BY k.ord) ELSE NULL END,
      c.confupdtype, c.confdeltype, c.confmatchtype, c.connoinherit,
      c.convalidated, c.condeferrable, c.condeferred, md5(c.conbin::text)
    ) ORDER BY c.conname::text COLLATE "C")
    FROM pg_catalog.pg_constraint c
    LEFT JOIN pg_catalog.pg_class rc ON rc.oid = c.confrelid
    LEFT JOIN pg_catalog.pg_namespace ns ON ns.oid = rc.relnamespace
    WHERE c.conrelid = 'public.enrollments'::regclass
  ) IS DISTINCT FROM '[
    ["enrollments_batch_id_fkey","f",["batch_id"],"public.batches",["id"],"a","a","s",true,true,false,false,null],
    ["enrollments_checkout_order_id_fkey","f",["checkout_order_id"],"public.checkout_orders",["id"],"a","n","s",true,true,false,false,null],
    ["enrollments_enrollment_source_check","c",["enrollment_source"],null,null," "," "," ",false,true,false,false,"6b161edf635af61e93fec68e19716dbe"],
    ["enrollments_pkey","p",["id"],null,null," "," "," ",true,true,false,false,null],
    ["enrollments_user_batch_unique","u",["user_id","batch_id"],null,null," "," "," ",true,true,false,false,null],
    ["enrollments_user_id_fkey","f",["user_id"],"public.users",["id"],"a","a","s",true,true,false,false,null]
  ]'::jsonb THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kontrak enam constraint enrollment berubah.' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)')
      AND p.oid < 16384 AND p.pronamespace = 'pg_catalog'::regnamespace
      AND l.lanname IN ('internal','c') AND p.prorettype = 'pg_catalog.text'::regtype
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Deparser inti tidak terverifikasi.' USING ERRCODE = '55000';
  END IF;

  -- 8. Verify 000005 mutation guard function, helpers, and triggers active/bound
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_enrollment_mutation()')
      AND p.prosecdef AND p.prorettype = 'trigger'::regtype AND p.prokind = 'f'
      AND l.lanname = 'plpgsql' AND p.prosqlbody IS NULL
      AND (p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])
      AND p.pronargs = 0 AND p.pronargdefaults = 0 AND p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames IS NULL
      AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof AND p.provolatile = 'v' AND p.proparallel = 'u'
      AND r.rolname = 'postgres'
      AND md5(replace(p.prosrc, E'\r\n', E'\n')) = '39feb36cab3f2aba619ff45e0a9554d8'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Guard mutasi 000005 harus terpasang dahulu.' USING ERRCODE = '55000';
  END IF;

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
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('public.guard_users_role()')
      AND p.prokind = 'f' AND l.lanname = 'plpgsql' AND p.prosqlbody IS NULL
      AND p.prosecdef AND p.prorettype = 'trigger'::regtype AND p.pronargs = 0
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND r.rolname = 'postgres'
      AND md5(p.prosrc) = '5e1260acb32cdf73ae48e85d861fe128'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.users'::regclass
      AND tgname = 'guard_users_role_trg' AND tgtype = 23 AND tgenabled = 'O'
      AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
      AND tgfoid = to_regprocedure('public.guard_users_role()')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper atau trigger role fase 3 pada users tidak sesuai metadata.' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = to_regclass('public.enrollments')
      AND tgname = 'guard_enrollment_mutation_trg' AND tgenabled = 'O' AND tgtype = 31
      AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
      AND tgfoid = to_regprocedure('public.guard_enrollment_mutation()')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard_enrollment_mutation_trg tidak aktif/terikat.' USING ERRCODE = '55000';
  END IF;

  -- Verify full helper metadata and ACL again in this independent transaction.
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
    RAISE EXCEPTION 'PRECHECK GAGAL: Envelope body/config/argumen/ACL helper berbeda.' USING ERRCODE = '55000';
  END IF;

  -- 9. Verify exact 4 policies from 000005 on raw pg_catalog.pg_policy (NO unsafe pg_policies view)
  SELECT count(*) INTO v_pol_count FROM pg_catalog.pg_policy WHERE polrelid = 'public.enrollments'::regclass;
  IF v_pol_count <> 4 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Jumlah policy enrollments (%) bukan 4 (3 admin + 1 legacy select).', v_pol_count
      USING ERRCODE = '55000';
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
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy enrollments tidak sesuai spesifikasi 000005 eksak.' USING ERRCODE = '55000';
  END IF;

  -- 000005 ACL is part of the prerequisite, not inferred from its trigger name.
  IF has_table_privilege('anon','public.enrollments','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon','public.enrollments','INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated','public.enrollments','TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated','public.enrollments','REFERENCES')
    OR has_function_privilege('anon',to_regprocedure('public.guard_enrollment_mutation()'),'EXECUTE')
    OR has_function_privilege('authenticated',to_regprocedure('public.guard_enrollment_mutation()'),'EXECUTE')
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
      WHERE p.oid = to_regprocedure('public.guard_enrollment_mutation()') AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
    ) OR EXISTS (
      SELECT 1 FROM (VALUES ('authenticated'),('service_role'),('postgres')) r(name)
      CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) v(privilege)
      WHERE NOT has_table_privilege(r.name,'public.enrollments',v.privilege)
    ) OR EXISTS (
      SELECT 1 FROM (VALUES ('authenticated'),('service_role'),('postgres')) r(name)
      CROSS JOIN (VALUES ('public'),('auth')) n(name)
      WHERE NOT has_schema_privilege(r.name,n.name,'USAGE')
    ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: ACL enrollment/guard atau USAGE skema tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- 10. Verify no partial or already-installed 000006 objects (column_name = 'tier')
  IF EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.enrollments'::regclass
      AND attname = 'tier' AND NOT attisdropped
  ) OR to_regprocedure('public.guard_enrollment_tier_required()') IS NOT NULL
    OR to_regprocedure('public.set_enrollment_tier(uuid,text)') IS NOT NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom/fungsi tier sudah ada; review metadata, jangan replay atau backfill.' USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.enrollments'::regclass
      AND tgname = 'guard_enrollment_tier_required_trg'
  ) OR EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_verified_tier_check'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Objek tier parsial sudah ada.' USING ERRCODE = '55000';
  END IF;

  -- 11. Validate audit_logs exact 8-column contract and default hashes (Target C & A5-05)
  SELECT count(*) INTO v_audit_cols
  FROM pg_attribute
  WHERE attrelid = 'public.audit_logs'::regclass AND attnum > 0 AND NOT attisdropped;
  IF v_audit_cols <> 8 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Jumlah kolom public.audit_logs (%) bukan 8 seperti snapshot.', v_audit_cols
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attrelid = 'public.audit_logs'::regclass AND attname = 'id' AND atttypid = 'uuid'::regtype AND attnotnull AND atthasdef
      AND md5(ad.adbin::text) = '5c63b238c4469d60a57463becaf8815f'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.audit_logs'::regclass
      AND attname = 'user_id' AND atttypid = 'uuid'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.audit_logs'::regclass
      AND attname = 'action_type' AND atttypid = 'varchar'::regtype AND attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.audit_logs'::regclass
      AND attname = 'entity_type' AND atttypid = 'varchar'::regtype AND attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.audit_logs'::regclass
      AND attname = 'entity_id' AND atttypid = 'uuid'::regtype AND attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.audit_logs'::regclass
      AND attname = 'old_values' AND atttypid = 'jsonb'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.audit_logs'::regclass
      AND attname = 'new_values' AND atttypid = 'jsonb'::regtype AND NOT attnotnull AND NOT atthasdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
    WHERE a.attrelid = 'public.audit_logs'::regclass AND a.attname = 'created_at'
      AND a.atttypid = 'timestamptz'::regtype AND NOT a.attnotnull AND a.atthasdef
      AND md5(ad.adbin::text) = 'f31d09d1fa2c202be916b94e9ccd13c8'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kontrak tipe data, nullability, atau ekspresi bawaan kolom audit_logs tidak sesuai.'
      USING ERRCODE = '55000';
  END IF;

  -- Unbounded varchar/numeric typmods and ordinary columns are intentional OLD metadata.
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = 'public.audit_logs'::regclass AND a.attnum > 0 AND NOT a.attisdropped
      AND (a.atttypmod <> -1 OR a.attidentity <> '' OR a.attgenerated <> '')
  ) OR EXISTS (
    SELECT 1 FROM (VALUES
      ('id',1,'uuid'),('user_id',2,'uuid'),('action_type',3,'varchar'),('entity_type',4,'varchar'),
      ('entity_id',5,'uuid'),('old_values',6,'jsonb'),('new_values',7,'jsonb'),('created_at',8,'timestamptz')
    ) spec(name, position, type_name)
    LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = 'public.audit_logs'::regclass
      AND a.attname = spec.name AND NOT a.attisdropped
    LEFT JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    WHERE (a.attnum = spec.position AND t.typname = spec.type_name AND n.nspname = 'pg_catalog') IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Posisi/namespace/typmod/identity/generated audit_logs berubah.' USING ERRCODE = '55000';
  END IF;

  IF (SELECT count(*) FROM pg_catalog.pg_constraint WHERE conrelid = 'public.audit_logs'::regclass) <> 2
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = 'public.audit_logs'::regclass AND c.conname = 'audit_logs_pkey' AND c.contype = 'p'
        AND c.conkey = ARRAY[1]::smallint[] AND c.confrelid = 0 AND c.confkey IS NULL AND c.conbin IS NULL
        AND c.convalidated AND NOT c.condeferrable AND NOT c.condeferred AND c.connoinherit
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = c.confkey[1]
      WHERE c.conrelid = 'public.audit_logs'::regclass AND c.conname = 'audit_logs_user_id_fkey' AND c.contype = 'f'
        AND c.conkey = ARRAY[2]::smallint[] AND c.confrelid = 'public.users'::regclass
        AND pg_catalog.cardinality(c.confkey) = 1 AND a.attname = 'id'
        AND c.confupdtype = 'a' AND c.confdeltype = 'a' AND c.confmatchtype = 's' AND c.conbin IS NULL
        AND c.convalidated AND NOT c.condeferrable AND NOT c.condeferred AND c.connoinherit
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.audit_logs'::regclass AND NOT tgisinternal
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger
      WHERE tgrelid = 'public.enrollments'::regclass AND NOT tgisinternal
        AND tgname <> 'guard_enrollment_mutation_trg'
    ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Constraint audit atau inventori trigger tidak sesuai kontrak.' USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint c
    WHERE c.conrelid IN ('public.enrollments'::regclass,'public.audit_logs'::regclass) AND c.contype IN ('p','u')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_index i
        WHERE i.indexrelid = c.conindid AND i.indrelid = c.conrelid
          AND i.indisunique AND i.indisprimary = (c.contype = 'p')
          AND i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
          AND i.indpred IS NULL AND i.indexprs IS NULL AND NOT i.indnullsnotdistinct
          AND i.indnatts = i.indnkeyatts AND i.indnkeyatts = pg_catalog.cardinality(c.conkey)
          AND ARRAY(SELECT pg_catalog.unnest(i.indkey::smallint[])) = c.conkey
      )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Index PK/UNIQUE enrollment/audit tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- 10. Verify audit_logs table properties, constraints, and write privilege
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = 'public.audit_logs'::regclass
      AND relkind = 'r' AND relrowsecurity AND NOT relforcerowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.oid = 'public.audit_logs'::regclass AND r.rolname = 'postgres'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: public.audit_logs harus berupa tabel biasa dengan RLS aktif dan owner postgres.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.audit_logs'::regclass
      AND conname = 'audit_logs_pkey' AND contype = 'p'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.audit_logs'::regclass
      AND conname = 'audit_logs_user_id_fkey' AND contype = 'f'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Constraint inti (PK, FK) pada audit_logs tidak lengkap.' USING ERRCODE = '55000';
  END IF;

  IF NOT has_table_privilege('postgres', 'public.audit_logs', 'INSERT')
    OR NOT has_table_privilege('service_role', 'public.audit_logs', 'INSERT') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Jalur postgres/service_role kehilangan izin INSERT pada audit_logs.' USING ERRCODE = '55000';
  END IF;
END $$;

-- Nullable by design for legacy rows. No DEFAULT, UPDATE, or blanket promotion.
ALTER TABLE public.enrollments ADD COLUMN tier text;
ALTER TABLE public.enrollments ADD CONSTRAINT enrollments_verified_tier_check
  CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'));

CREATE FUNCTION public.guard_enrollment_tier_required()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.tier IS NULL THEN
    RAISE EXCEPTION 'Tier enrollment wajib dipilih secara eksplisit' USING ERRCODE = '23514';
  ELSIF TG_OP = 'UPDATE' AND OLD.tier IS NOT NULL AND NEW.tier IS NULL THEN
    RAISE EXCEPTION 'Tier enrollment terverifikasi tidak boleh dikosongkan' USING ERRCODE = '23514';
  END IF;
  -- Existing NULL stays NULL on unrelated updates; it does not acquire any tier.
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_enrollment_tier_required() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_enrollment_tier_required_trg
  BEFORE INSERT OR UPDATE ON public.enrollments
  FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_tier_required();

-- Admin assignment/review: lock, tier update, and audit insert share ONE transaction.
-- No service-role/NULL-UID bypass for this RPC; trusted provisioning uses normal SQL DML.
CREATE FUNCTION public.set_enrollment_tier(p_enrollment_id uuid, p_tier text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_old_tier text;
  v_batch_id uuid;
  v_actor uuid := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya admin yang boleh menetapkan tier enrollment' USING ERRCODE = '42501';
  END IF;
  IF p_tier IS NULL OR p_tier NOT IN ('expert', 'complete', 'bootcamp') THEN
    RAISE EXCEPTION 'Tier enrollment tidak valid' USING ERRCODE = '22023';
  END IF;
  SELECT tier, batch_id INTO v_old_tier, v_batch_id
  FROM public.enrollments WHERE id = p_enrollment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;
  -- NULL is not bootcamp, so NULL -> bootcamp MUST update and audit.
  IF v_old_tier IS NOT DISTINCT FROM p_tier THEN
    RETURN jsonb_build_object('enrollment_id', p_enrollment_id, 'batch_id', v_batch_id,
      'old_tier', v_old_tier, 'new_tier', p_tier, 'changed', false);
  END IF;
  UPDATE public.enrollments SET tier = p_tier WHERE id = p_enrollment_id;
  INSERT INTO public.audit_logs (user_id, action_type, entity_type, entity_id, old_values, new_values)
  VALUES (v_actor, 'tier_change', 'enrollment', p_enrollment_id,
    jsonb_build_object('tier', v_old_tier), jsonb_build_object('tier', p_tier));
  RETURN jsonb_build_object('enrollment_id', p_enrollment_id, 'batch_id', v_batch_id,
    'old_tier', v_old_tier, 'new_tier', p_tier, 'changed', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.set_enrollment_tier(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_enrollment_tier(uuid,text) TO authenticated;

DO $$
DECLARE
  v_trg_fn_oid oid;
  v_trg_fn_owner oid;
  v_rpc_oid oid;
  v_rpc_owner oid;
BEGIN
  v_trg_fn_oid := to_regprocedure('public.guard_enrollment_tier_required()');
  v_rpc_oid := to_regprocedure('public.set_enrollment_tier(uuid,text)');

  -- Type safety gate before postcheck deparsing
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_type t
    LEFT JOIN pg_catalog.pg_proc p_out
      ON p_out.oid = t.typoutput AND p_out.oid < 16384 AND p_out.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language l_out ON l_out.oid = p_out.prolang AND l_out.lanname IN ('internal', 'c')
    LEFT JOIN pg_catalog.pg_proc p_mod
      ON p_mod.oid = t.typmodout AND p_mod.oid < 16384 AND p_mod.pronamespace = 'pg_catalog'::regnamespace
    LEFT JOIN pg_catalog.pg_language l_mod ON l_mod.oid = p_mod.prolang AND l_mod.lanname IN ('internal', 'c')
    WHERE (p_out.oid IS NULL OR l_out.oid IS NULL)
       OR (t.typmodout != 0 AND (p_mod.oid IS NULL OR l_mod.oid IS NULL))
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Ditemukan tipe data tak tepercaya di katalog sebelum deparse postcheck.'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE p.oid = to_regprocedure('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)')
      AND p.oid < 16384 AND p.pronamespace = 'pg_catalog'::regnamespace
      AND l.lanname IN ('internal','c') AND p.prorettype = 'pg_catalog.text'::regtype
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Deparser inti tidak terverifikasi.' USING ERRCODE = '55000';
  END IF;

  -- Verify column tier: nullable, text, no default, no identity, no generated
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.enrollments'::regclass AND attname = 'tier' AND NOT attisdropped
      AND atttypid = 'pg_catalog.text'::regtype AND atttypmod = -1 AND attnum = 11
      AND NOT attnotnull AND NOT atthasdef AND attidentity = '' AND attgenerated = ''
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Kolom tier tidak sesuai spesifikasi nullable text tanpa nilai awal.' USING ERRCODE = '55000';
  END IF;

  -- Verify constraint enrollments_verified_tier_check exists, validated, and exact expression
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = 'public.enrollments'::regclass AND con.conname = 'enrollments_verified_tier_check'
      AND con.contype = 'c' AND con.convalidated
      AND NOT con.condeferrable AND NOT con.condeferred AND NOT con.connoinherit
      AND con.conkey = ARRAY[11]::smallint[]
      AND pg_catalog.pg_get_expr(con.conbin, con.conrelid) = '((tier IS NULL) OR (tier = ANY (ARRAY[''expert''::text, ''complete''::text, ''bootcamp''::text])))'
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Constraint enrollments_verified_tier_check tidak terpasang/tervalidasi atau ekspresi salah.'
      USING ERRCODE = '55000';
  END IF;

  -- Verify guard_enrollment_tier_required function attributes and owner
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = v_trg_fn_oid
      AND NOT p.prosecdef AND p.prorettype = 'trigger'::regtype AND p.prokind = 'f'
      AND (p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])
      AND p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'plpgsql')
      AND p.prosqlbody IS NULL AND p.pronargs = 0 AND p.pronargdefaults = 0
      AND p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames IS NULL
      AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof AND p.provolatile = 'v' AND p.proparallel = 'u'
      AND md5(replace(p.prosrc, E'\r\n', E'\n')) = '7e66d86712299558f0e9a4b66ab34137'
      AND r.rolname = 'postgres'
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: public.guard_enrollment_tier_required() tidak sesuai konfigurasi atau owner bukan postgres.'
      USING ERRCODE = '55000';
  END IF;

  SELECT proowner INTO v_trg_fn_owner FROM pg_proc WHERE oid = v_trg_fn_oid;

  -- Verify guard_enrollment_tier_required_trg trigger: active, tgtype=23, bound
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.enrollments'::regclass AND tgname = 'guard_enrollment_tier_required_trg'
      AND tgenabled = 'O' AND tgtype = 23 AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
      AND tgfoid = v_trg_fn_oid
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Trigger guard_enrollment_tier_required_trg tidak terpasang dengan benar.' USING ERRCODE = '55000';
  END IF;

  -- Verify set_enrollment_tier RPC: secdef, return jsonb, search_path='', owner postgres
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = v_rpc_oid
      AND p.prosecdef AND p.prorettype = 'jsonb'::regtype AND p.prokind = 'f'
      AND (p.proconfig = ARRAY['search_path=""'] OR p.proconfig = ARRAY['search_path='])
      AND p.prolang = (SELECT oid FROM pg_catalog.pg_language WHERE lanname = 'plpgsql')
      AND p.prosqlbody IS NULL AND p.pronargs = 2 AND p.pronargdefaults = 0
      AND p.proargtypes[0] = 'pg_catalog.uuid'::regtype AND p.proargtypes[1] = 'pg_catalog.text'::regtype
      AND p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames = ARRAY['p_enrollment_id','p_tier']
      AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof AND p.provolatile = 'v' AND p.proparallel = 'u'
      AND md5(replace(p.prosrc, E'\r\n', E'\n')) = 'bf3dc573603ddd86eee1a548ac247b07'
      AND r.rolname = 'postgres'
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: public.set_enrollment_tier(uuid,text) tidak sesuai konfigurasi atau owner bukan postgres.'
      USING ERRCODE = '55000';
  END IF;

  SELECT proowner INTO v_rpc_owner FROM pg_proc WHERE oid = v_rpc_oid;

  -- Verify privileges for guard: anon revoked, authenticated revoked, PUBLIC (grantee=0) revoked
  IF has_function_privilege('anon', v_trg_fn_oid, 'EXECUTE')
    OR has_function_privilege('authenticated', v_trg_fn_oid, 'EXECUTE')
    OR (SELECT proacl FROM pg_proc WHERE oid = v_trg_fn_oid) IS NULL
    OR EXISTS (
      SELECT 1 FROM pg_catalog.aclexplode((SELECT proacl FROM pg_proc WHERE oid = v_trg_fn_oid))
      WHERE grantee = 0 AND privilege_type = 'EXECUTE'
    ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Izin EXECUTE guard_enrollment_tier_required masih terbuka.' USING ERRCODE = '55000';
  END IF;

  -- Verify additive effective rights, including the reviewed service path; never infer from default ACLs.
  IF has_function_privilege('anon', v_rpc_oid, 'EXECUTE')
    OR NOT has_function_privilege('authenticated', v_rpc_oid, 'EXECUTE')
    OR NOT has_function_privilege('service_role', v_rpc_oid, 'EXECUTE')
    OR (SELECT proacl FROM pg_proc WHERE oid = v_rpc_oid) IS NULL
    OR EXISTS (
      SELECT 1 FROM pg_catalog.aclexplode((SELECT proacl FROM pg_proc WHERE oid = v_rpc_oid))
      WHERE grantee = 0 AND privilege_type = 'EXECUTE'
    ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: ACL set_enrollment_tier tidak sesuai (tolak anon/PUBLIC, pertahankan authenticated/service_role).'
      USING ERRCODE = '55000';
  END IF;

  -- Verify column tier permissions on enrollments: authenticated has insert/update, anon has none
  IF NOT has_column_privilege('authenticated', 'public.enrollments', 'tier', 'INSERT')
    OR NOT has_column_privilege('authenticated', 'public.enrollments', 'tier', 'UPDATE')
    OR has_column_privilege('anon', 'public.enrollments', 'tier', 'INSERT')
    OR has_column_privilege('anon', 'public.enrollments', 'tier', 'UPDATE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Privilege kolom tier tidak sesuai (anon tidak boleh mutasi, authenticated boleh).'
      USING ERRCODE = '55000';
  END IF;

  -- Exact final graph, including legacy SELECT; NULL comparisons are failures per row.
  IF (SELECT count(*) FROM pg_catalog.pg_policy WHERE polrelid = 'public.enrollments'::regclass) <> 4 OR EXISTS (
    SELECT 1 FROM (VALUES
      ('enrollments_admin_insert','a',NULL::text,'((auth.uid() IS NOT NULL) AND public.app_is_admin())'),
      ('enrollments_admin_update','w','((auth.uid() IS NOT NULL) AND public.app_is_admin())','((auth.uid() IS NOT NULL) AND public.app_is_admin())'),
      ('enrollments_admin_delete','d','((auth.uid() IS NOT NULL) AND public.app_is_admin())',NULL::text),
      ('Allow select for authenticated users','r','public.app_is_lms_member()',NULL::text)
    ) spec(name, command, using_expression, check_expression)
    LEFT JOIN pg_catalog.pg_policy p ON p.polrelid = 'public.enrollments'::regclass AND p.polname = spec.name
    WHERE (
      p.oid IS NOT NULL AND p.polcmd::text = spec.command AND p.polpermissive
      AND p.polroles = ARRAY[to_regrole('authenticated')::oid]
      AND pg_catalog.pg_get_expr(p.polqual,p.polrelid) IS NOT DISTINCT FROM spec.using_expression
      AND pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid) IS NOT DISTINCT FROM spec.check_expression
    ) IS NOT TRUE
  ) OR (SELECT count(*) FROM pg_catalog.pg_constraint WHERE conrelid = 'public.enrollments'::regclass) <> 7
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.enrollments'::regclass AND NOT tgisinternal
        AND tgname NOT IN ('guard_enrollment_mutation_trg','guard_enrollment_tier_required_trg')
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.audit_logs'::regclass AND NOT tgisinternal
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger
      WHERE tgrelid = 'public.enrollments'::regclass AND tgname = 'guard_enrollment_mutation_trg'
        AND tgtype = 31 AND tgenabled = 'O' AND NOT tgisinternal AND tgnargs = 0 AND tgqual IS NULL
        AND tgfoid = to_regprocedure('public.guard_enrollment_mutation()')
    ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Graph policy/constraint/trigger akhir berubah.' USING ERRCODE = '55000';
  END IF;
END $$;

COMMIT;
