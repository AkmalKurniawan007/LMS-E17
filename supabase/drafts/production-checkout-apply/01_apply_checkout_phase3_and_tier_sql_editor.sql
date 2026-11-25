-- ==============================================================================
-- PRODUCTION SQL EDITOR BUNDLE: Checkout Phase 3 (Task 2 + Task 3) + enrollments.tier
-- Target Project: qkvjkcakxwiwmevgrgku (PostgreSQL 17.6 / 170006)
-- Generated from verified Task 2 & Task 3 source packages + post-20261104090000
-- users/guard_users_role snapshot.
--
-- CARA PAKAI:
-- 1. Pastikan sedang login sebagai postgres di Supabase Dashboard -> SQL Editor (qkvjkcakxwiwmevgrgku).
-- 2. Paste seluruh isi file ini dan klik Run (berjalan dalam 1 transaksi atomik BEGIN..COMMIT).
-- 3. Setelah berhasil, siapkan kredensial Duitku di .env.local lalu jalankan
--    02_activate_duitku_gateway_TEMPLATE.sql untuk mengaktifkan payment gateway.
-- ==============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = "$user", public;

DO $$
BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'SQL Editor apply requires postgres owner role (observed: %)', CURRENT_USER;
  END IF;
END $$;

LOCK TABLE public.users, public.checkout_orders, public.video_access, public.enrollments IN SHARE ROW EXCLUSIVE MODE;


-- [1/6] Preflight (post-20261104090000 snapshot)

-- ==============================================================================
-- Supabase Marketing Checkout Phase 3: Task 2 — Metadata Preflight Guard
-- Target Project: qkvjkcakxwiwmevgrgku
-- PostgreSQL Version Target: PostgreSQL 17.6 (server_version_num = 170006)
--
-- This preflight script is fail-closed, null-safe, and safe for operator execution.
-- It verifies the exact production schema fingerprint, absence of all prospective
-- relations/RPCs/triggers/helpers/columns, and strict aggregate equality across
-- ALL 6 security catalog sections (schemas, roles, extensions, functions,
-- default ACLs, memberships) before any DDL is applied.
-- No business rows, secrets, Auth data, or customer records are read.
-- ==============================================================================

DO $$
DECLARE
  v_server_version text;
  v_search_path text;
  v_rel_rec record;
  v_col_type text;
  v_has_col boolean;
  v_computed_md5 text;

  -- Security observed actual vs expected jsonb variables
  v_actual_schemas jsonb;
  v_expected_schemas jsonb;
  v_actual_roles jsonb;
  v_expected_roles jsonb;
  v_actual_extensions jsonb;
  v_expected_extensions jsonb;
  v_actual_functions jsonb;
  v_expected_functions jsonb;
  v_actual_default_acls jsonb;
  v_expected_default_acls jsonb;
  v_actual_memberships jsonb;
  v_expected_memberships jsonb;
BEGIN
  -- ----------------------------------------------------------------------------
  -- 1. Server Version Gate: Target PostgreSQL 17.6 (server_version_num = 170006)
  -- ----------------------------------------------------------------------------
  v_server_version := pg_catalog.current_setting('server_version_num', true);
  IF v_server_version IS DISTINCT FROM '170006' THEN
    RAISE EXCEPTION 'Preflight Gate 1 FAILED: Expected PostgreSQL 17.6 (server_version_num 170006), observed %',
      COALESCE(v_server_version, 'NULL');
  END IF;

  -- ----------------------------------------------------------------------------
  -- 2. Deparse Search Path Gate: Must match production collector search_path '"$user", public'
  -- ----------------------------------------------------------------------------
  v_search_path := pg_catalog.current_setting('search_path', true);
  IF v_search_path IS DISTINCT FROM '"$user", public' THEN
    RAISE EXCEPTION 'Preflight Gate 2 FAILED: Expected search_path ''"$user", public'', observed %',
      COALESCE(v_search_path, 'NULL');
  END IF;

  -- ----------------------------------------------------------------------------
  -- 3. Absent Prospective Relations Gate: None of the 10 prospective tables may exist
  -- ----------------------------------------------------------------------------
  IF pg_catalog.to_regclass('public.course_modules') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.course_modules already exists';
  END IF;
  IF pg_catalog.to_regclass('public.course_module_lessons') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.course_module_lessons already exists';
  END IF;
  IF pg_catalog.to_regclass('public.checkout_gateway_accounts') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.checkout_gateway_accounts already exists';
  END IF;
  IF pg_catalog.to_regclass('public.checkout_intents') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.checkout_intents already exists';
  END IF;
  IF pg_catalog.to_regclass('public.checkout_order_items') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.checkout_order_items already exists';
  END IF;
  IF pg_catalog.to_regclass('public.payment_invoices') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.payment_invoices already exists';
  END IF;
  IF pg_catalog.to_regclass('public.module_access_grants') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.module_access_grants already exists';
  END IF;
  IF pg_catalog.to_regclass('public.checkout_bundle_grants') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.checkout_bundle_grants already exists';
  END IF;
  IF pg_catalog.to_regclass('public.checkout_settlement_events') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.checkout_settlement_events already exists';
  END IF;
  IF pg_catalog.to_regclass('public.notification_outbox') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.notification_outbox already exists';
  END IF;
  IF pg_catalog.to_regclass('public.checkout_intent_keys') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight Gate 3 FAILED: Prospective relation public.checkout_intent_keys already exists';
  END IF;

  -- ----------------------------------------------------------------------------
  -- 4. Absent RPC Overloads Gate: Canonical RPCs must not exist before package deployment
  -- ----------------------------------------------------------------------------
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
      'settle_duitku_invoice_v1',
      'create_checkout_intent_v1',
      'prepare_duitku_invoice_v1',
      'record_duitku_invoice_result_v1',
      'create_modular_checkout_order',
      'confirm_modular_checkout_order',
      'compute_canonical_checkout_scope_v1',
      'lock_checkout_buyer_v1',
      'assert_canonical_checkout_scope_v1',
      'duitku_invoice_binding_v1'
    )
  ) THEN
    RAISE EXCEPTION 'Preflight Gate 4 FAILED: One or more canonical RPCs already exist in public schema';
  END IF;

  -- ----------------------------------------------------------------------------
  -- 5. Absent Prospective Guard Helpers, Triggers, and Columns
  -- ----------------------------------------------------------------------------
  -- 5a. Prospective Trigger Functions must not exist
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
      'guard_canonical_checkout_order_insert',
      'guard_canonical_checkout_order_update',
      'guard_canonical_checkout_order_delete',
      'guard_video_access_canonical_order',
      'guard_enrollments_canonical_order',
      'guard_course_module_lesson_publication',
      'guard_checkout_order_items_immutability',
      'guard_checkout_intents_immutability',
      'guard_payment_invoices_immutability',
      'guard_module_access_grants_integrity',
      'guard_checkout_settlement_events_immutability',
      'guard_checkout_gateway_accounts_immutability',
      'guard_checkout_intent_keys_immutability'
    )
  ) THEN
    RAISE EXCEPTION 'Preflight Gate 5a FAILED: Prospective guard trigger functions already exist in public schema';
  END IF;

  -- 5b. Prospective Triggers must not exist
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgname IN (
      'trg_guard_canonical_checkout_order_insert',
      'trg_guard_canonical_checkout_order_update',
      'trg_guard_canonical_checkout_order_delete',
      'trg_guard_video_access_canonical_order',
      'trg_guard_enrollments_canonical_order',
      'trg_guard_course_module_lesson_publication',
      'trg_guard_checkout_order_items_immutability',
      'trg_guard_checkout_intents_immutability',
      'trg_guard_payment_invoices_immutability',
      'trg_guard_module_access_grants_integrity',
      'trg_guard_checkout_settlement_events_immutability',
      'trg_guard_checkout_gateway_accounts_immutability',
      'trg_guard_checkout_intent_keys_immutability'
    )
  ) THEN
    RAISE EXCEPTION 'Preflight Gate 5b FAILED: Prospective triggers already exist in database';
  END IF;

  -- 5c. Prospective Columns on checkout_orders must not exist yet
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'checkout_orders'
      AND column_name IN ('order_kind', 'scope_hash', 'intent_id')
  ) THEN
    RAISE EXCEPTION 'Preflight Gate 5c FAILED: Prospective columns already exist on checkout_orders';
  END IF;

  -- ----------------------------------------------------------------------------
  -- 6. Exact Legacy Schema Shape & Type Gates:
  -- ----------------------------------------------------------------------------
  -- 6a. checkout_orders.program_id MUST be TEXT (not UUID)
  SELECT data_type INTO v_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'checkout_orders' AND column_name = 'program_id';
  IF v_col_type IS DISTINCT FROM 'text' THEN
    RAISE EXCEPTION 'Preflight Gate 6a FAILED: checkout_orders.program_id expected text, observed %',
      COALESCE(v_col_type, 'NOT FOUND');
  END IF;

  -- 6b. video_access.program_id MUST be TEXT (not UUID)
  SELECT data_type INTO v_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'video_access' AND column_name = 'program_id';
  IF v_col_type IS DISTINCT FROM 'text' THEN
    RAISE EXCEPTION 'Preflight Gate 6b FAILED: video_access.program_id expected text, observed %',
      COALESCE(v_col_type, 'NOT FOUND');
  END IF;

  -- 6c. marketing_programs.id MUST be UUID
  SELECT data_type INTO v_col_type
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'marketing_programs' AND column_name = 'id';
  IF v_col_type IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION 'Preflight Gate 6c FAILED: marketing_programs.id expected uuid, observed %',
      COALESCE(v_col_type, 'NOT FOUND');
  END IF;

  -- 6d. users MUST NOT have an updated_at column
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'updated_at'
  ) INTO v_has_col;
  IF v_has_col IS NOT DISTINCT FROM true THEN
    RAISE EXCEPTION 'Preflight Gate 6d FAILED: users table unexpectedly has updated_at column';
  END IF;

  -- 6e. enrollments MUST NOT have a tier column
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'enrollments' AND column_name = 'tier'
  ) INTO v_has_col;
  IF v_has_col IS NOT DISTINCT FROM true THEN
    RAISE EXCEPTION 'Preflight Gate 6e FAILED: enrollments table unexpectedly has tier column';
  END IF;

  -- ----------------------------------------------------------------------------
  -- 7. COMPLETE SECURITY CATALOG GATES (All 6 Observed Sections Null-Safe Equality)
  -- ----------------------------------------------------------------------------

  -- 7a. SCHEMAS: Exact name, owner, and acl
  v_expected_schemas := '[{"name":"auth","owner":"supabase_admin","acl":"{supabase_admin=UC/supabase_admin,anon=U/supabase_admin,authenticated=U/supabase_admin,service_role=U/supabase_admin,supabase_auth_admin=UC/supabase_admin,dashboard_user=UC/supabase_admin,postgres=U/supabase_admin}"},{"name":"extensions","owner":"postgres","acl":"{postgres=UC/postgres,anon=U/postgres,authenticated=U/postgres,service_role=U/postgres,dashboard_user=UC/postgres}"},{"name":"public","owner":"pg_database_owner","acl":"{pg_database_owner=UC/pg_database_owner,=U/pg_database_owner,postgres=U/pg_database_owner,anon=U/pg_database_owner,authenticated=U/pg_database_owner,service_role=U/pg_database_owner}"}]'::jsonb;
  SELECT jsonb_agg(jsonb_build_object('name',nspname,'owner',pg_catalog.pg_get_userbyid(nspowner),'acl',nspacl::text) ORDER BY nspname)
  INTO v_actual_schemas
  FROM pg_catalog.pg_namespace
  WHERE nspname IN ('public','auth','extensions');

  IF v_actual_schemas IS DISTINCT FROM v_expected_schemas THEN
    RAISE EXCEPTION 'Preflight Gate 7a FAILED: Schemas catalog drift. Expected %, observed %',
      v_expected_schemas, v_actual_schemas;
  END IF;

  -- 7b. ROLES: Exact name and all flags (login, super, inherit, create_db, bypass_rls, create_role, replication)
  v_expected_roles := '[{"name":"anon","login":false,"super":false,"inherit":true,"create_db":false,"bypass_rls":false,"create_role":false,"replication":false},{"name":"authenticated","login":false,"super":false,"inherit":true,"create_db":false,"bypass_rls":false,"create_role":false,"replication":false},{"name":"authenticator","login":true,"super":false,"inherit":false,"create_db":false,"bypass_rls":false,"create_role":false,"replication":false},{"name":"postgres","login":true,"super":false,"inherit":true,"create_db":true,"bypass_rls":true,"create_role":true,"replication":true},{"name":"service_role","login":false,"super":false,"inherit":true,"create_db":false,"bypass_rls":true,"create_role":false,"replication":false}]'::jsonb;
  SELECT jsonb_agg(jsonb_build_object('name',rolname,'super',rolsuper,'inherit',rolinherit,'create_role',rolcreaterole,'create_db',rolcreatedb,'login',rolcanlogin,'replication',rolreplication,'bypass_rls',rolbypassrls) ORDER BY rolname)
  INTO v_actual_roles
  FROM pg_catalog.pg_roles
  WHERE rolname IN ('postgres','anon','authenticated','service_role','authenticator');

  IF v_actual_roles IS DISTINCT FROM v_expected_roles THEN
    RAISE EXCEPTION 'Preflight Gate 7b FAILED: Roles catalog drift. Expected %, observed %',
      v_expected_roles, v_actual_roles;
  END IF;

  -- 7c. EXTENSIONS: Exact name, version, and schema
  v_expected_extensions := '[{"name":"pgcrypto","schema":"extensions","version":"1.3"},{"name":"uuid-ossp","schema":"extensions","version":"1.1"}]'::jsonb;
  SELECT jsonb_agg(jsonb_build_object('name',e.extname,'version',e.extversion,'schema',n.nspname) ORDER BY e.extname)
  INTO v_actual_extensions
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname IN ('pgcrypto','uuid-ossp');

  IF v_actual_extensions IS DISTINCT FROM v_expected_extensions THEN
    RAISE EXCEPTION 'Preflight Gate 7c FAILED: Extensions catalog drift. Expected %, observed %',
      v_expected_extensions, v_actual_extensions;
  END IF;

  -- 7d. FUNCTIONS: All 12 observed functions covering schema, name, arguments, result, owner, definer, config, acl, and source_md5
  v_expected_functions := '[{"schema":"auth","name":"role","arguments":"","result":"text","owner":"supabase_auth_admin","definer":false,"config":null,"acl":"{=X/supabase_auth_admin,supabase_auth_admin=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}","source_md5":"8a3e05459e07e0633d43c6fba2a2cdf4"},{"schema":"auth","name":"uid","arguments":"","result":"uuid","owner":"supabase_auth_admin","definer":false,"config":null,"acl":"{=X/supabase_auth_admin,supabase_auth_admin=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}","source_md5":"ea3b41bf29e2ad573067939329aa088e"},{"schema":"extensions","name":"digest","arguments":"bytea, text","result":"bytea","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X*/postgres,dashboard_user=X/postgres}","source_md5":"85b88685f74a398b1ff164ad33eeaaca"},{"schema":"extensions","name":"digest","arguments":"text, text","result":"bytea","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X*/postgres,dashboard_user=X/postgres}","source_md5":"95de9cf8798b911a1fe38c27bdb570de"},{"schema":"extensions","name":"uuid_generate_v4","arguments":"","result":"uuid","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X*/postgres,dashboard_user=X/postgres}","source_md5":"a3045e99488d2d755e53c33e5b0fb5d1"},{"schema":"pg_catalog","name":"gen_random_uuid","arguments":"","result":"uuid","owner":"supabase_admin","definer":false,"config":null,"acl":null,"source_md5":"69e5ed43254816bf6d614bf2f5d32363"},{"schema":"public","name":"app_is_admin","arguments":"","result":"boolean","owner":"postgres","definer":true,"config":["search_path=\"\""],"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"adedad8899b0277020c8cd5cdaf7486c"},{"schema":"public","name":"app_is_lms_member","arguments":"","result":"boolean","owner":"postgres","definer":true,"config":["search_path=public"],"acl":"{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"859119378b0d2c189628059552ed07ec"},{"schema":"public","name":"app_my_role","arguments":"","result":"user_role","owner":"postgres","definer":true,"config":["search_path=\"\""],"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"cc5a5a697ee8588d9e01fa07cd3df5c9"},{"schema":"public","name":"confirm_checkout_order","arguments":"p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone","result":"uuid","owner":"postgres","definer":true,"config":["search_path=public"],"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"e6744d023ba75a7c9feee2f86367eb73"},{"schema":"public","name":"guard_users_role","arguments":"","result":"trigger","owner":"postgres","definer":true,"config":["search_path=\"\""],"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"6b47244f0408af385a6806096866dfc3"},{"schema":"public","name":"update_updated_at_column","arguments":"","result":"trigger","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"9ec0f0d52b3f89310b9a927257695bdd"}]'::jsonb;
  SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'arguments',pg_catalog.pg_get_function_identity_arguments(p.oid),'result',pg_catalog.pg_get_function_result(p.oid),'owner',pg_catalog.pg_get_userbyid(p.proowner),'acl',p.proacl::text,'definer',p.prosecdef,'config',p.proconfig,'source_md5',md5(pg_catalog.pg_get_functiondef(p.oid))) ORDER BY n.nspname,p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid))
  INTO v_actual_functions
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE (n.nspname = 'public' AND p.proname IN ('app_is_admin','app_my_role','app_is_lms_member','confirm_checkout_order','guard_users_role','update_updated_at_column'))
     OR (n.nspname = 'auth' AND p.proname IN ('uid','role'))
     OR (n.nspname = 'extensions' AND p.proname IN ('digest','uuid_generate_v4'))
     OR (n.nspname = 'pg_catalog' AND p.proname = 'gen_random_uuid');

  IF v_actual_functions IS DISTINCT FROM v_expected_functions THEN
    RAISE EXCEPTION 'Preflight Gate 7d FAILED: Functions catalog drift. Expected %, observed %',
      v_expected_functions, v_actual_functions;
  END IF;

  -- 7e. DEFAULT ACLs: All 12 observed default ACL entries
  v_expected_default_acls := '[{"owner":"supabase_admin","schema":"public","type":"S","acl":"{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}"},{"owner":"supabase_admin","schema":"public","type":"f","acl":"{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}"},{"owner":"supabase_admin","schema":"public","type":"r","acl":"{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}"},{"owner":"supabase_admin","schema":"extensions","type":"S","acl":"{postgres=r*w*U*/supabase_admin}"},{"owner":"supabase_admin","schema":"extensions","type":"f","acl":"{postgres=X*/supabase_admin}"},{"owner":"supabase_admin","schema":"extensions","type":"r","acl":"{postgres=a*r*w*d*D*x*t*m*/supabase_admin}"},{"owner":"postgres","schema":"public","type":"S","acl":"{postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}"},{"owner":"postgres","schema":"public","type":"f","acl":"{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}"},{"owner":"postgres","schema":"public","type":"r","acl":"{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}"},{"owner":"supabase_auth_admin","schema":"auth","type":"S","acl":"{postgres=rwU/supabase_auth_admin,dashboard_user=rwU/supabase_auth_admin}"},{"owner":"supabase_auth_admin","schema":"auth","type":"f","acl":"{postgres=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}"},{"owner":"supabase_auth_admin","schema":"auth","type":"r","acl":"{postgres=arwdDxtm/supabase_auth_admin,dashboard_user=arwdDxtm/supabase_auth_admin}"}]'::jsonb;
  SELECT jsonb_agg(jsonb_build_object('owner',pg_catalog.pg_get_userbyid(d.defaclrole),'schema',n.nspname,'type',d.defaclobjtype,'acl',d.defaclacl::text) ORDER BY d.defaclrole,d.defaclnamespace,d.defaclobjtype)
  INTO v_actual_default_acls
  FROM pg_catalog.pg_default_acl d
  LEFT JOIN pg_catalog.pg_namespace n ON n.oid = d.defaclnamespace
  WHERE d.defaclnamespace = 0 OR n.nspname IN ('public','auth','extensions');

  IF v_actual_default_acls IS DISTINCT FROM v_expected_default_acls THEN
    RAISE EXCEPTION 'Preflight Gate 7e FAILED: Default ACLs catalog drift. Expected %, observed %',
      v_expected_default_acls, v_actual_default_acls;
  END IF;

  -- 7f. ROLE MEMBERSHIPS: All 16 observed membership entries
  v_expected_memberships := '[{"role":"pg_monitor","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"pg_signal_backend","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"pg_read_all_data","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"pg_create_subscription","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"anon","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"anon","member":"authenticator","grantor":"supabase_admin","admin":false,"inherit":false,"set":true},{"role":"anon","member":"supabase_realtime_admin","grantor":"supabase_admin","admin":false,"inherit":false,"set":true},{"role":"authenticated","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"authenticated","member":"authenticator","grantor":"supabase_admin","admin":false,"inherit":false,"set":true},{"role":"authenticated","member":"supabase_realtime_admin","grantor":"supabase_admin","admin":false,"inherit":false,"set":true},{"role":"service_role","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"service_role","member":"authenticator","grantor":"supabase_admin","admin":false,"inherit":false,"set":true},{"role":"service_role","member":"supabase_realtime_admin","grantor":"supabase_admin","admin":false,"inherit":false,"set":true},{"role":"authenticator","member":"postgres","grantor":"supabase_admin","admin":true,"inherit":true,"set":true},{"role":"authenticator","member":"supabase_storage_admin","grantor":"supabase_admin","admin":false,"inherit":false,"set":true},{"role":"supabase_privileged_role","member":"postgres","grantor":"supabase_admin","admin":false,"inherit":true,"set":true}]'::jsonb;
  SELECT jsonb_agg(jsonb_build_object('role',pg_catalog.pg_get_userbyid(roleid),'member',pg_catalog.pg_get_userbyid(member),'grantor',pg_catalog.pg_get_userbyid(grantor),'admin',admin_option,'inherit',inherit_option,'set',set_option) ORDER BY roleid,member,grantor)
  INTO v_actual_memberships
  FROM pg_catalog.pg_auth_members
  WHERE roleid IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('postgres','anon','authenticated','service_role','authenticator'))
     OR member IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('postgres','anon','authenticated','service_role','authenticator'));

  IF v_actual_memberships IS DISTINCT FROM v_expected_memberships THEN
    RAISE EXCEPTION 'Preflight Gate 7f FAILED: Role memberships catalog drift. Expected %, observed %',
      v_expected_memberships, v_actual_memberships;
  END IF;

  -- ----------------------------------------------------------------------------
  -- 8. Observed Production Relation MD5 Drift Verification (11 Relations)
  -- ----------------------------------------------------------------------------
  FOR v_rel_rec IN
    SELECT * FROM (VALUES
      ('users', '7083ec461a25a7a82825bcac7ec440f0'),
      ('batches', '721a9e9f5365cd098ae25fd6989c886d'),
      ('programs', 'eb8277e9fdedcf143593ca29b4803c07'),
      ('enrollments', 'd38431b10943106b61148ad4d95bb292'),
      ('video_access', '4deb2709d1898c34a869d73f8125adc5'),
      ('checkout_orders', 'a30d2c2d995d5a05c9df44b2b2e620c5'),
      ('payment_accounts', '0b74cb2ec6562107619f04c29bae1eef'),
      ('marketing_programs', '8f276b573b99eedf5910943915231ccb'),
      ('in_app_notifications', 'b8da199ed5970e73fd8497db2d2a36d7'),
      ('marketing_program_tiers', 'd1f1b366dc7712314604b2ff6543a991'),
      ('marketing_program_curriculum', '76c11d72e51a78477ccb1ff46ca52e92')
    ) AS t(relname, expected_md5)
  LOOP
    SELECT md5(jsonb_build_object(
      'schema','public','name',c.relname,'kind',c.relkind,'owner',pg_catalog.pg_get_userbyid(c.relowner),
      'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl::text,
      'columns',(SELECT jsonb_agg(jsonb_build_object('position',a.attnum,'name',a.attname,
        'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,
        'identity',a.attidentity,'generated',a.attgenerated,'default',pg_catalog.pg_get_expr(d.adbin,d.adrelid),
        'acl',a.attacl::text) ORDER BY a.attnum)
        FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
      'constraints',(SELECT jsonb_agg(jsonb_build_object('name',k.conname,'type',k.contype,
        'definition',pg_catalog.pg_get_constraintdef(k.oid,true),'validated',k.convalidated,
        'deferrable',k.condeferrable,'deferred',k.condeferred) ORDER BY k.conname)
        FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid),
      'indexes',(SELECT jsonb_agg(jsonb_build_object('name',ic.relname,
        'definition',pg_catalog.pg_get_indexdef(i.indexrelid),'valid',i.indisvalid,'ready',i.indisready,
        'unique',i.indisunique) ORDER BY ic.relname)
        FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ic ON ic.oid=i.indexrelid WHERE i.indrelid=c.oid),
      'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,
        'permissive',p.polpermissive,'roles',(SELECT jsonb_agg(CASE WHEN role_oid=0 THEN 'public'
        ELSE pg_catalog.pg_get_userbyid(role_oid)::text END ORDER BY role_oid) FROM unnest(p.polroles) role_oid),
        'using',pg_catalog.pg_get_expr(p.polqual,p.polrelid),'check',pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid))
        ORDER BY p.polname) FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid),
      'triggers',(SELECT jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,
        'definition',pg_catalog.pg_get_triggerdef(t.oid,true),'function',t.tgfoid::regprocedure::text,
        'source_md5',md5(pg_catalog.pg_get_functiondef(t.tgfoid))) ORDER BY t.tgname)
        FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal)
    )::text) INTO v_computed_md5
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_rel_rec.relname;

    IF v_computed_md5 IS DISTINCT FROM v_rel_rec.expected_md5 THEN
      RAISE EXCEPTION 'Preflight Gate 8 FAILED: Relation public.% fingerprint mismatch. Expected %, computed %',
        v_rel_rec.relname, v_rel_rec.expected_md5, COALESCE(v_computed_md5, 'NULL');
    END IF;
  END LOOP;

  RAISE NOTICE 'Supabase Marketing Checkout Phase 3 Task 2: ALL PREFLIGHT GATES PASSED (PostgreSQL 17.6, 11 production relations matched, 6 security sections matched, 0 drift).';
END $$;


-- [2/6] Task 2 Foundation

-- ==============================================================================
-- Supabase Marketing Checkout Phase 3: Task 2 — Foundation Schema Package
-- Target Project: qkvjkcakxwiwmevgrgku
-- PostgreSQL Version Target: PostgreSQL 17.6 (server_version_num = 170006)
--
-- Defines prospective catalog relations, immutable intent/order-item snapshots,
-- payment invoices, exact access grants, settlement events, and notification outbox.
-- Enforces fail-closed RLS, explicit column grants (preventing video_url leak),
-- mutual deferred expected-order links, RLS-aware definer guards for canonical-linked
-- legacy rows, and unconditional trigger guards.
--
-- Invariant Rules Applied:
-- 1. Forward DDL with NO masking keywords (no IF NOT EXISTS, CREATE OR REPLACE, DROP IF EXISTS).
-- 2. Explicit column grants for course_module_lessons (safe columns only, NO table SELECT).
-- 3. Default gateway account inactive with empty allowed_channels and immutability guard.
-- 4. Bigint totals with safe integer bounds (<= 9007199254740991).
-- 5. Mutual expected order link with deferred foreign key.
-- 6. Canonical order insert, update, delete, and promotion guards.
-- 7. Snapshot immutability guards on items, intents, invoices, and events.
-- 8. Single invoice attempt per order constraint (UNIQUE on order_id).
-- 9. Stable preallocated settlement & outbox UUIDs on payment_invoices.
-- 10. Distinct per-order grant provenance on module_access_grants (UNIQUE on checkout_order_id, module_id).
-- 11. Security definer read guards on legacy enrollments and video_access to prevent RLS blind-spots.
-- 12. Program & module composite consistency verification on module_access_grants.
-- 13. Canonical order update requires full fulfilled settlement event before transition to paid.
-- 14. Published child policy requires parent module to be published and match program.
-- 15. All 12 trigger helper functions owned by postgres, search_path empty, execute revoked.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- Operator creator identity assertion
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Foundation apply requires execution by database owner postgres (current_user is %)', CURRENT_USER;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. CATALOG TABLES: Modules and Lessons
-- ------------------------------------------------------------------------------

CREATE TABLE public.course_modules (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  description text,
  price_idr bigint NOT NULL CHECK (price_idr >= 0 AND price_idr <= 9007199254740991),
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT course_modules_program_sort_unique UNIQUE (program_id, sort_order),
  CONSTRAINT course_modules_id_program_unique UNIQUE (id, program_id)
);

CREATE INDEX idx_course_modules_program_published_sort
  ON public.course_modules (program_id, is_published, sort_order);

CREATE TABLE public.course_module_lessons (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  module_id uuid NOT NULL,
  program_id uuid NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  description text,
  video_url text,
  sort_order integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT course_module_lessons_module_sort_unique UNIQUE (module_id, sort_order),
  CONSTRAINT fk_course_module_lessons_module_program
    FOREIGN KEY (module_id, program_id) REFERENCES public.course_modules(id, program_id) ON DELETE CASCADE
);

CREATE INDEX idx_course_module_lessons_module_published_sort
  ON public.course_module_lessons (module_id, is_published, sort_order);

-- ------------------------------------------------------------------------------
-- 2. GATEWAY ACCOUNTS (Trusted operator-configured metadata; NO API keys)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_gateway_accounts (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  provider text NOT NULL CHECK (provider = 'duitku'),
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  is_active boolean NOT NULL DEFAULT false,
  allowed_channels text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_gateway_accounts_unique UNIQUE (provider, merchant_code, environment)
);

-- ------------------------------------------------------------------------------
-- 3. CHECKOUT INTENTS (Durable buyer + SKU + account + channel idempotency)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_intents (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  order_kind text NOT NULL CHECK (order_kind IN ('modular', 'bundle')),
  tier_type text NOT NULL CHECK (tier_type IN ('junior', 'expert', 'complete')),
  item_module_ids uuid[],
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) >= 16 AND length(idempotency_key) <= 128),
  expected_order_id uuid NOT NULL UNIQUE,
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id) ON DELETE RESTRICT,
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  payment_method text NOT NULL CHECK (payment_method IN ('duitku', 'manual_transfer')),
  channel_code text NOT NULL CHECK (length(trim(channel_code)) > 0),
  allowed_channels_snapshot text[] NOT NULL DEFAULT ARRAY[]::text[],
  scope_hash text NOT NULL CHECK (scope_hash ~ '^[0-9a-f]{64}$'),
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'invoice_prepared', 'completed', 'cancelled', 'expired')),
  active_basket_key text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_intents_user_idempotency_unique UNIQUE (user_id, idempotency_key),
  CONSTRAINT checkout_intents_kind_tier_check CHECK (
    (order_kind = 'modular' AND tier_type = 'junior') OR
    (order_kind = 'bundle' AND tier_type IN ('expert', 'complete'))
  )
);

CREATE UNIQUE INDEX idx_checkout_intents_active_basket
  ON public.checkout_intents (user_id, program_id, active_basket_key)
  WHERE (status IN ('created', 'invoice_prepared'));

-- ------------------------------------------------------------------------------
-- 3b. CHECKOUT INTENT KEYS (Durable idempotency key bindings and alias reuse)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_intent_keys (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  intent_id uuid NOT NULL REFERENCES public.checkout_intents(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL CHECK (length(trim(idempotency_key)) >= 16 AND length(idempotency_key) <= 128),
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_intent_keys_user_idempotency_unique UNIQUE (user_id, idempotency_key)
);

CREATE INDEX idx_checkout_intent_keys_intent_id ON public.checkout_intent_keys (intent_id);

-- ------------------------------------------------------------------------------
-- 4. LEGACY CHECKOUT ORDERS ADDITIONS & MUTUAL DEFERRED FOREIGN KEY
-- ------------------------------------------------------------------------------

ALTER TABLE public.checkout_orders
  ADD COLUMN order_kind text CHECK (order_kind IS NULL OR order_kind IN ('modular', 'bundle')),
  ADD COLUMN scope_hash text CHECK (scope_hash IS NULL OR scope_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN intent_id uuid UNIQUE REFERENCES public.checkout_intents(id) ON DELETE RESTRICT;

ALTER TABLE public.checkout_intents
  ADD CONSTRAINT fk_checkout_intents_expected_order
  FOREIGN KEY (expected_order_id) REFERENCES public.checkout_orders(id)
  DEFERRABLE INITIALLY DEFERRED;

-- ------------------------------------------------------------------------------
-- 5. CHECKOUT ORDER ITEMS (Immutable modular order item snapshots)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_order_items (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  module_id uuid NOT NULL REFERENCES public.course_modules(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  price_idr bigint NOT NULL CHECK (price_idr >= 0 AND price_idr <= 9007199254740991),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT checkout_order_items_order_module_unique UNIQUE (order_id, module_id)
);

CREATE INDEX idx_checkout_order_items_order_sort
  ON public.checkout_order_items (order_id, sort_order);

-- ------------------------------------------------------------------------------
-- 6. PAYMENT INVOICES (Task 1 Strict Contract)
-- ------------------------------------------------------------------------------

CREATE TABLE public.payment_invoices (
  contract_version integer NOT NULL DEFAULT 1 CHECK (contract_version = 1),
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  merchant_order_id text NOT NULL UNIQUE CHECK (
    length(trim(merchant_order_id)) > 0 AND
    length(merchant_order_id) <= 50 AND
    merchant_order_id = trim(merchant_order_id)
  ),
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  provider_reference text CHECK (
    provider_reference IS NULL OR (
      length(trim(provider_reference)) > 0 AND
      provider_reference = trim(provider_reference)
    )
  ),
  channel_code text NOT NULL CHECK (length(trim(channel_code)) > 0),
  scope_hash text NOT NULL CHECK (scope_hash ~ '^[0-9a-f]{64}$'),
  order_kind text NOT NULL CHECK (order_kind IN ('modular', 'bundle')),
  tier_type text NOT NULL CHECK (tier_type IN ('junior', 'expert', 'complete')),
  payment_method text NOT NULL DEFAULT 'duitku',
  status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'pending', 'unknown', 'paid', 'failed', 'expired', 'cancelled', 'needs_review')),
  payment_url text,
  va_number text,
  qr_string text,
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count = 1),
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id) ON DELETE RESTRICT,
  settlement_event_id uuid NOT NULL UNIQUE DEFAULT extensions.uuid_generate_v4(),
  outbox_event_id uuid NOT NULL UNIQUE DEFAULT extensions.uuid_generate_v4(),
  fulfillment_status text NOT NULL DEFAULT 'pending' CHECK (fulfillment_status IN ('pending', 'fulfilled', 'needs_review')),
  review_reason text,
  payment_recorded boolean NOT NULL DEFAULT false,
  payment_recorded_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  paid_at timestamp with time zone,
  expires_at timestamp with time zone,
  CONSTRAINT payment_invoices_recorded_consistency CHECK (
    (payment_recorded AND status = 'paid' AND payment_recorded_at IS NOT NULL AND
      fulfillment_status IN ('fulfilled','needs_review') AND
      ((fulfillment_status = 'needs_review') = (review_reason IS NOT NULL))) OR
    (NOT payment_recorded AND status <> 'paid' AND payment_recorded_at IS NULL AND fulfillment_status = 'pending')
  ),
  CONSTRAINT payment_invoices_order_unique UNIQUE (order_id),
  CONSTRAINT payment_invoices_kind_tier_check CHECK (
    (order_kind = 'modular' AND tier_type = 'junior') OR
    (order_kind = 'bundle' AND tier_type IN ('expert', 'complete'))
  )
);

CREATE INDEX idx_payment_invoices_order_id ON public.payment_invoices (order_id);
CREATE INDEX idx_payment_invoices_user_id ON public.payment_invoices (user_id);

-- ------------------------------------------------------------------------------
-- 7. MODULE ACCESS GRANTS (Distinct per-order provenance; NEVER full program or enrollment)
-- ------------------------------------------------------------------------------

CREATE TABLE public.module_access_grants (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  module_id uuid NOT NULL REFERENCES public.course_modules(id) ON DELETE RESTRICT,
  checkout_order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  is_active boolean NOT NULL DEFAULT true,
  granted_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamp with time zone,
  CONSTRAINT module_access_grants_order_module_unique UNIQUE (checkout_order_id, module_id)
);

CREATE INDEX idx_module_access_grants_lookup
  ON public.module_access_grants (user_id, program_id, module_id, is_active);

-- ------------------------------------------------------------------------------
-- 8. CHECKOUT BUNDLE GRANTS (Auditable bundle grants & batch placement audit)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_bundle_grants (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  tier_type text NOT NULL CHECK (tier_type IN ('expert', 'complete')),
  video_access_id uuid REFERENCES public.video_access(id) ON DELETE SET NULL,
  enrollment_id uuid REFERENCES public.enrollments(id) ON DELETE SET NULL,
  fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled', 'needs_review')),
  review_reason text,
  granted_at timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);

-- ------------------------------------------------------------------------------
-- 9. CHECKOUT SETTLEMENT EVENTS (Immutable durable settlement transaction record)
-- ------------------------------------------------------------------------------

CREATE TABLE public.checkout_settlement_events (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  invoice_id uuid NOT NULL UNIQUE REFERENCES public.payment_invoices(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE RESTRICT,
  merchant_order_id text NOT NULL,
  reference text NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0 AND amount <= 9007199254740991),
  currency text NOT NULL DEFAULT 'IDR',
  merchant_code text NOT NULL,
  environment text NOT NULL,
  scope_hash text NOT NULL,
  order_kind text NOT NULL,
  tier_type text NOT NULL,
  fulfillment_status text NOT NULL CHECK (fulfillment_status IN ('fulfilled', 'needs_review')),
  grants_complete boolean NOT NULL,
  replayed boolean NOT NULL DEFAULT false,
  settled_at timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);

-- ------------------------------------------------------------------------------
-- 10. NOTIFICATION OUTBOX (Durable dispatch intent only; not claim delivered)
-- ------------------------------------------------------------------------------

CREATE TABLE public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  event_type text NOT NULL,
  event_key text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES public.checkout_orders(id) ON DELETE RESTRICT,
  invoice_id uuid REFERENCES public.payment_invoices(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('in_app', 'whatsapp', 'email')),
  recipient text NOT NULL,
  template_key text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'dead_letter')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  processed_at timestamp with time zone
);

CREATE INDEX idx_notification_outbox_pending
  ON public.notification_outbox (status, channel, created_at)
  WHERE status = 'pending';

-- ------------------------------------------------------------------------------
-- 11. UNCONDITIONAL IMMUTABILITY AND AUTHORITY GUARDS (TRIGGERS)
-- ------------------------------------------------------------------------------

-- Guard 11a: Canonical checkout_orders insertion guard
CREATE FUNCTION public.guard_canonical_checkout_order_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_intent public.checkout_intents%ROWTYPE;
BEGIN
  -- If this is an attempt to create a canonical order
  IF NEW.order_kind IS NOT NULL OR NEW.scope_hash IS NOT NULL OR NEW.intent_id IS NOT NULL THEN
    -- 1. All three canonical identifiers must be present
    IF NEW.order_kind IS NULL OR NEW.scope_hash IS NULL OR NEW.intent_id IS NULL THEN
      RAISE EXCEPTION 'Incomplete canonical order specification: order_kind, scope_hash, and intent_id are required';
    END IF;

    -- 2. Verify matching checkout_intents row
    SELECT * INTO v_intent
    FROM public.checkout_intents
    WHERE id = NEW.intent_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Canonical order references non-existent checkout intent %', NEW.intent_id;
    END IF;

    -- 3. Mutual expected-order link verification
    IF v_intent.expected_order_id IS DISTINCT FROM NEW.id THEN
      RAISE EXCEPTION 'Canonical order id % does not match intent expected_order_id %', NEW.id, v_intent.expected_order_id;
    END IF;

    -- 4. Null-safe equality verification across all core attributes
    IF NEW.user_id IS DISTINCT FROM v_intent.user_id OR
       NEW.program_id IS DISTINCT FROM v_intent.program_id::text OR
       NEW.order_kind IS DISTINCT FROM v_intent.order_kind OR
       NEW.tier_type IS DISTINCT FROM v_intent.tier_type OR
       NEW.amount IS DISTINCT FROM v_intent.amount OR
       NEW.payment_method IS DISTINCT FROM v_intent.payment_method OR
       NEW.scope_hash IS DISTINCT FROM v_intent.scope_hash OR
       NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Canonical order attributes do not match immutable checkout intent snapshot';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_canonical_checkout_order_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_insert() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_insert() TO postgres;

CREATE TRIGGER trg_guard_canonical_checkout_order_insert
  BEFORE INSERT ON public.checkout_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_canonical_checkout_order_insert();

-- Guard 11b: Canonical checkout_orders update guard
CREATE FUNCTION public.guard_canonical_checkout_order_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  -- 1. Prevent legacy-to-canonical promotion
  IF (OLD.order_kind IS NULL AND OLD.intent_id IS NULL) THEN
    IF NEW.order_kind IS NOT NULL OR NEW.scope_hash IS NOT NULL OR NEW.intent_id IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot promote legacy order % to canonical order', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  -- 2. For canonical orders: core attributes are unconditionally immutable (null-safe)
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.program_name IS DISTINCT FROM OLD.program_name OR
     NEW.tier_label IS DISTINCT FROM OLD.tier_label OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.intent_id IS DISTINCT FROM OLD.intent_id OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
    RAISE EXCEPTION 'Cannot mutate immutable canonical order core attributes (id: %)', OLD.id;
  END IF;

  -- 3. Block legacy confirm_checkout_order helper
  IF NEW.status = 'confirmed' OR NEW.confirmed_by IS NOT NULL THEN
    RAISE EXCEPTION 'Legacy confirm_checkout_order cannot confirm canonical order %; use canonical settlement or review', OLD.id;
  END IF;

  -- Mirror is an output of canonical payment/grant/event state, never buyer flags.
  IF NEW.status = 'paid' OR NEW.access_granted IS TRUE THEN
    IF NEW.status IS DISTINCT FROM 'paid' OR NEW.access_granted IS DISTINCT FROM true OR
      NOT EXISTS (SELECT 1 FROM public.payment_invoices v
        JOIN public.checkout_settlement_events e ON e.id = v.settlement_event_id AND e.invoice_id = v.id
        WHERE v.order_id = OLD.id AND v.user_id = OLD.user_id AND v.program_id::text = OLD.program_id
          AND v.scope_hash = OLD.scope_hash AND v.payment_recorded AND v.status = 'paid'
          AND v.fulfillment_status = 'fulfilled' AND e.fulfillment_status = 'fulfilled' AND e.grants_complete
          AND NEW.access_granted_at = v.payment_recorded_at) OR
      EXISTS (SELECT 1 FROM public.checkout_order_items x LEFT JOIN public.module_access_grants g
        ON g.checkout_order_id = x.order_id AND g.module_id = x.module_id
        WHERE x.order_id = OLD.id AND (g.id IS NULL OR g.user_id IS DISTINCT FROM OLD.user_id OR
          g.program_id::text IS DISTINCT FROM OLD.program_id OR NOT g.is_active OR g.expires_at IS NOT NULL))
    THEN RAISE EXCEPTION 'Canonical paid mirror requires exact durable payment/grants/event'; END IF;
  ELSIF NEW.access_granted IS DISTINCT FROM false OR NEW.access_granted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Incomplete canonical payment cannot claim access';
  END IF;

  -- 4. Status transition validation
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'pending' THEN
      IF NEW.status NOT IN ('paid', 'needs_review', 'cancelled', 'expired') THEN
        RAISE EXCEPTION 'Invalid status transition for canonical order %: from pending to %', OLD.id, NEW.status;
      END IF;

      -- Transition to paid requires a complete fulfilled settlement event with verified grants
      IF NEW.status = 'paid' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.checkout_settlement_events
          WHERE order_id = OLD.id AND fulfillment_status = 'fulfilled' AND grants_complete = true
        ) THEN
          RAISE EXCEPTION 'Canonical order % cannot transition to paid without fulfilled canonical settlement event', OLD.id;
        END IF;
      END IF;

      -- Transition to needs_review requires recorded payment or invoice in needs_review
      IF NEW.status = 'needs_review' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.payment_invoices
          WHERE order_id = OLD.id AND (status = 'needs_review' OR fulfillment_status = 'needs_review')
        ) THEN
          RAISE EXCEPTION 'Canonical order % cannot transition to needs_review without verified review invoice record', OLD.id;
        END IF;
      END IF;
    ELSIF OLD.status IN ('paid', 'needs_review') THEN
      RAISE EXCEPTION 'Cannot alter canonical order % status from settled % to %', OLD.id, OLD.status, NEW.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_canonical_checkout_order_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_update() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_update() TO postgres;

CREATE TRIGGER trg_guard_canonical_checkout_order_update
  BEFORE UPDATE ON public.checkout_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_canonical_checkout_order_update();

-- Guard 11c: Canonical checkout_orders delete guard
CREATE FUNCTION public.guard_canonical_checkout_order_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF OLD.order_kind IS NOT NULL OR OLD.intent_id IS NOT NULL THEN
    RAISE EXCEPTION 'Canonical checkout order % cannot be deleted', OLD.id;
  END IF;
  RETURN OLD;
END;
$$;

ALTER FUNCTION public.guard_canonical_checkout_order_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_canonical_checkout_order_delete() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_canonical_checkout_order_delete() TO postgres;

CREATE TRIGGER trg_guard_canonical_checkout_order_delete
  BEFORE DELETE ON public.checkout_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_canonical_checkout_order_delete();

-- Guard 11d: Video access legacy entitlement guard (SECURITY DEFINER to prevent RLS blind-spots)
CREATE FUNCTION public.guard_video_access_canonical_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot delete video_access record bound to canonical order %', OLD.order_id;
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.checkout_orders WHERE id = NEW.order_id;
    IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Canonical checkout orders cannot be linked to program-wide video_access; automated video_access grant is disabled until Task4 explicit benefit authorization (order_id: %)', NEW.order_id;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot update video_access record bound to canonical order %', OLD.order_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_video_access_canonical_order() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_video_access_canonical_order() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_video_access_canonical_order() TO postgres;

CREATE TRIGGER trg_guard_video_access_canonical_order
  BEFORE INSERT OR UPDATE OR DELETE ON public.video_access
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_video_access_canonical_order();

-- Guard 11e: Enrollments legacy entitlement guard (SECURITY DEFINER to prevent RLS blind-spots)
CREATE FUNCTION public.guard_enrollments_canonical_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.checkout_order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.checkout_order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot delete enrollment record bound to canonical order %', OLD.checkout_order_id;
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.checkout_order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.checkout_orders WHERE id = NEW.checkout_order_id;
    IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Canonical checkout orders cannot be linked to LMS batch enrollments; automated batch enrollment is disabled until Task4 explicit benefit authorization (order_id: %)', NEW.checkout_order_id;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.checkout_order_id IS NOT NULL THEN
      SELECT * INTO v_order FROM public.checkout_orders WHERE id = OLD.checkout_order_id;
      IF v_order.id IS NOT NULL AND (v_order.order_kind IS NOT NULL OR v_order.intent_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot update enrollment record bound to canonical order %', OLD.checkout_order_id;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_enrollments_canonical_order() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_enrollments_canonical_order() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_enrollments_canonical_order() TO postgres;

CREATE TRIGGER trg_guard_enrollments_canonical_order
  BEFORE INSERT OR UPDATE OR DELETE ON public.enrollments
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_enrollments_canonical_order();

-- Guard 11f: Course module lesson publication and composite integrity guard
CREATE FUNCTION public.guard_course_module_lesson_publication()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_mod public.course_modules%ROWTYPE;
BEGIN
  SELECT * INTO v_mod
  FROM public.course_modules
  WHERE id = NEW.module_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced course module % not found', NEW.module_id;
  END IF;

  IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN
    RAISE EXCEPTION 'Lesson program_id % does not match module program_id %', NEW.program_id, v_mod.program_id;
  END IF;

  IF NEW.is_published = true AND v_mod.is_published = false THEN
    RAISE EXCEPTION 'Cannot publish lesson under unpublished course module %', NEW.module_id;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_course_module_lesson_publication() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_course_module_lesson_publication() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_course_module_lesson_publication() TO postgres;

CREATE TRIGGER trg_guard_course_module_lesson_publication
  BEFORE INSERT OR UPDATE ON public.course_module_lessons
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_course_module_lesson_publication();

-- Guard 11g: Checkout order items immutability guard
CREATE FUNCTION public.guard_checkout_order_items_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_order_items rows cannot be deleted (order_id: %)', OLD.order_id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_order_items rows are strictly immutable (order_id: %)', OLD.order_id;
  END IF;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_order_items_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_order_items_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_order_items_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_order_items_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_order_items_immutability();

-- Guard 11h: Checkout intents immutability guard
CREATE FUNCTION public.guard_checkout_intents_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_intents rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- On UPDATE: core attributes are strictly immutable
  IF NEW.id IS DISTINCT FROM OLD.id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.item_module_ids IS DISTINCT FROM OLD.item_module_ids OR
     NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key OR
     NEW.expected_order_id IS DISTINCT FROM OLD.expected_order_id OR
     NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
     NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
     NEW.environment IS DISTINCT FROM OLD.environment OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method OR
     NEW.channel_code IS DISTINCT FROM OLD.channel_code OR
     NEW.allowed_channels_snapshot IS DISTINCT FROM OLD.allowed_channels_snapshot OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.currency IS DISTINCT FROM OLD.currency OR
     NEW.active_basket_key IS DISTINCT FROM OLD.active_basket_key OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cannot mutate immutable checkout intent core attributes (id: %)', OLD.id;
  END IF;

  -- Monotonic status transitions only
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status IN ('completed', 'cancelled', 'expired') THEN
      RAISE EXCEPTION 'Cannot alter checkout intent % status from terminal state % to %', OLD.id, OLD.status, NEW.status;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_checkout_intents_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_intents_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_intents_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_intents_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_intents
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_intents_immutability();

-- Guard 11h-2: Checkout intent keys immutability guard
CREATE FUNCTION public.guard_checkout_intent_keys_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_intent_keys rows cannot be deleted (id: %)', OLD.id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_intent_keys rows are strictly immutable (id: %)', OLD.id;
  END IF;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_intent_keys_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_intent_keys_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_intent_keys_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_intent_keys_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_intent_keys
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_intent_keys_immutability();

-- Guard 11i: Payment invoices immutability guard
CREATE FUNCTION public.guard_payment_invoices_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payment_invoices rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- Core invoice attributes are strictly immutable
  IF NEW.contract_version IS DISTINCT FROM OLD.contract_version OR
     NEW.id IS DISTINCT FROM OLD.id OR
     NEW.order_id IS DISTINCT FROM OLD.order_id OR
     NEW.user_id IS DISTINCT FROM OLD.user_id OR
     NEW.program_id IS DISTINCT FROM OLD.program_id OR
     NEW.merchant_order_id IS DISTINCT FROM OLD.merchant_order_id OR
     NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
     NEW.environment IS DISTINCT FROM OLD.environment OR
     NEW.currency IS DISTINCT FROM OLD.currency OR
     NEW.amount IS DISTINCT FROM OLD.amount OR
     NEW.channel_code IS DISTINCT FROM OLD.channel_code OR
     NEW.scope_hash IS DISTINCT FROM OLD.scope_hash OR
     NEW.order_kind IS DISTINCT FROM OLD.order_kind OR
     NEW.tier_type IS DISTINCT FROM OLD.tier_type OR
     NEW.payment_method IS DISTINCT FROM OLD.payment_method OR
     NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
     NEW.settlement_event_id IS DISTINCT FROM OLD.settlement_event_id OR
     NEW.outbox_event_id IS DISTINCT FROM OLD.outbox_event_id OR
     NEW.expires_at IS DISTINCT FROM OLD.expires_at OR
     NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Cannot mutate immutable payment invoice core attributes (id: %)', OLD.id;
  END IF;

  -- One-time provider_reference binding: once set, can never be altered
  IF OLD.provider_reference IS NOT NULL AND NEW.provider_reference IS DISTINCT FROM OLD.provider_reference THEN
    RAISE EXCEPTION 'Cannot mutate established provider_reference (id: %)', OLD.id;
  END IF;

  -- Monotonic payment_recorded: once true, cannot be set to false
  IF OLD.payment_recorded = true AND NEW.payment_recorded = false THEN
    RAISE EXCEPTION 'Cannot un-record recorded payment on invoice %', OLD.id;
  END IF;

  -- Monotonic paid status protection: once paid, status can never be un-paid
  IF OLD.status = 'paid' AND NEW.status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Cannot alter settled invoice paid status (id: %)', OLD.id;
  END IF;

  IF NEW.paid_at IS DISTINCT FROM OLD.paid_at THEN
    RAISE EXCEPTION 'No fabricated provider paid timestamp';
  END IF;
  IF OLD.payment_recorded AND (NEW.payment_recorded_at IS DISTINCT FROM OLD.payment_recorded_at OR
    NEW.review_reason IS DISTINCT FROM OLD.review_reason) THEN
    RAISE EXCEPTION 'Recorded payment provenance is immutable';
  END IF;

  -- Terminal fulfillment status immutability
  IF OLD.fulfillment_status IN ('fulfilled', 'needs_review') AND NEW.fulfillment_status IS DISTINCT FROM OLD.fulfillment_status THEN
    RAISE EXCEPTION 'Cannot alter terminal fulfillment status % on invoice %', OLD.fulfillment_status, OLD.id;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_payment_invoices_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_payment_invoices_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_payment_invoices_immutability() TO postgres;

CREATE TRIGGER trg_guard_payment_invoices_immutability
  BEFORE UPDATE OR DELETE ON public.payment_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_payment_invoices_immutability();

-- Guard 11j: Module access grants integrity guard
CREATE FUNCTION public.guard_module_access_grants_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_order public.checkout_orders%ROWTYPE;
  v_mod public.course_modules%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'module_access_grants rows cannot be deleted (id: %)', OLD.id;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Verify parent order
    SELECT * INTO v_order
    FROM public.checkout_orders
    WHERE id = NEW.checkout_order_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Grant references non-existent checkout order %', NEW.checkout_order_id;
    END IF;

    IF v_order.order_kind IS DISTINCT FROM 'modular' THEN
      RAISE EXCEPTION 'module_access_grants requires order_kind modular (order_id: %)', NEW.checkout_order_id;
    END IF;

    IF v_order.user_id IS DISTINCT FROM NEW.user_id THEN
      RAISE EXCEPTION 'Grant user_id does not match order user_id';
    END IF;

    IF v_order.program_id IS DISTINCT FROM NEW.program_id::text THEN
      RAISE EXCEPTION 'Grant program_id does not match order program_id';
    END IF;

    -- Verify course module and composite program consistency
    SELECT * INTO v_mod
    FROM public.course_modules
    WHERE id = NEW.module_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Grant references non-existent course module %', NEW.module_id;
    END IF;

    IF v_mod.program_id IS DISTINCT FROM NEW.program_id THEN
      RAISE EXCEPTION 'Grant program_id does not match module program_id';
    END IF;

    -- Verify payment invoice is recorded as paid
    IF NOT EXISTS (
      SELECT 1 FROM public.payment_invoices
      WHERE order_id = NEW.checkout_order_id AND status = 'paid' AND payment_recorded = true
    ) THEN
      RAISE EXCEPTION 'Cannot grant module access: payment is not recorded as paid on invoice for order %', NEW.checkout_order_id;
    END IF;

    -- Verify module was part of the order snapshot
    IF NOT EXISTS (
      SELECT 1 FROM public.checkout_order_items
      WHERE order_id = NEW.checkout_order_id AND module_id = NEW.module_id
    ) THEN
      RAISE EXCEPTION 'Module % was not purchased in checkout order %', NEW.module_id, NEW.checkout_order_id;
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.user_id IS DISTINCT FROM OLD.user_id OR
       NEW.program_id IS DISTINCT FROM OLD.program_id OR
       NEW.module_id IS DISTINCT FROM OLD.module_id OR
       NEW.checkout_order_id IS DISTINCT FROM OLD.checkout_order_id OR
       NEW.granted_at IS DISTINCT FROM OLD.granted_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable module access grant core attributes (id: %)', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_module_access_grants_integrity() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_module_access_grants_integrity() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_module_access_grants_integrity() TO postgres;

CREATE TRIGGER trg_guard_module_access_grants_integrity
  BEFORE INSERT OR UPDATE OR DELETE ON public.module_access_grants
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_module_access_grants_integrity();

-- Guard 11k: Checkout settlement events immutability guard
CREATE FUNCTION public.guard_checkout_settlement_events_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_settlement_events rows cannot be deleted (id: %)', OLD.id;
  ELSIF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'checkout_settlement_events rows are strictly immutable (id: %)', OLD.id;
  END IF;
  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_settlement_events_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_settlement_events_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_settlement_events_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_settlement_events_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_settlement_events
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_settlement_events_immutability();

-- Guard 11l: Checkout gateway accounts immutability guard
CREATE FUNCTION public.guard_checkout_gateway_accounts_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.checkout_intents WHERE gateway_account_id = OLD.id LIMIT 1) OR
       EXISTS (SELECT 1 FROM public.payment_invoices WHERE gateway_account_id = OLD.id LIMIT 1) THEN
      RAISE EXCEPTION 'checkout_gateway_accounts % cannot be deleted while referenced by active intents or invoices', OLD.id;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.provider IS DISTINCT FROM OLD.provider OR
       NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
       NEW.environment IS DISTINCT FROM OLD.environment OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable checkout gateway account core attributes (id: %)', OLD.id;
    END IF;
    RETURN NEW;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION public.guard_checkout_gateway_accounts_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_gateway_accounts_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_gateway_accounts_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_gateway_accounts_immutability
  BEFORE UPDATE OR DELETE ON public.checkout_gateway_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_gateway_accounts_immutability();

-- ------------------------------------------------------------------------------
-- 12. ROW LEVEL SECURITY AND PERMISSION ENFORCEMENT
-- ------------------------------------------------------------------------------

-- Enable & Force RLS on all newly defined tables
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules FORCE ROW LEVEL SECURITY;

ALTER TABLE public.course_module_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_module_lessons FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_gateway_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_gateway_accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_intents FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_intent_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_intent_keys FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_order_items FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payment_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_invoices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.module_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_access_grants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_bundle_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_bundle_grants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.checkout_settlement_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_settlement_events FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox FORCE ROW LEVEL SECURITY;

-- Explicitly revoke default privileges inherited from public
REVOKE ALL ON TABLE public.course_modules FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.course_module_lessons FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_gateway_accounts FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_intents FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_intent_keys FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_order_items FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.payment_invoices FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.module_access_grants FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_bundle_grants FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.checkout_settlement_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.notification_outbox FROM PUBLIC, anon, authenticated, service_role;

-- Table owner postgres retains full administration rights
GRANT ALL ON TABLE public.course_modules TO postgres;
GRANT ALL ON TABLE public.course_module_lessons TO postgres;
GRANT ALL ON TABLE public.checkout_gateway_accounts TO postgres;
GRANT ALL ON TABLE public.checkout_intents TO postgres;
GRANT ALL ON TABLE public.checkout_intent_keys TO postgres;
GRANT ALL ON TABLE public.checkout_order_items TO postgres;
GRANT ALL ON TABLE public.payment_invoices TO postgres;
GRANT ALL ON TABLE public.module_access_grants TO postgres;
GRANT ALL ON TABLE public.checkout_bundle_grants TO postgres;
GRANT ALL ON TABLE public.checkout_settlement_events TO postgres;
GRANT ALL ON TABLE public.notification_outbox TO postgres;

-- Service_role retains necessary SELECT rights for runtime inspection and webhook processing.
-- Direct INSERT/UPDATE/DELETE on money/grants tables are denied; mutations occur via DEFINER RPCs.
GRANT SELECT ON TABLE public.course_modules TO service_role;
GRANT SELECT ON TABLE public.course_module_lessons TO service_role;
GRANT SELECT ON TABLE public.checkout_gateway_accounts TO service_role;
GRANT SELECT ON TABLE public.checkout_intents TO service_role;
GRANT SELECT ON TABLE public.checkout_intent_keys TO service_role;
GRANT SELECT ON TABLE public.checkout_order_items TO service_role;
GRANT SELECT ON TABLE public.payment_invoices TO service_role;
GRANT SELECT ON TABLE public.module_access_grants TO service_role;
GRANT SELECT ON TABLE public.checkout_bundle_grants TO service_role;
GRANT SELECT ON TABLE public.checkout_settlement_events TO service_role;
GRANT SELECT ON TABLE public.notification_outbox TO service_role;

-- SAFE COLUMN-LEVEL SELECT GRANTS:
-- course_module_lessons: explicitly grant ONLY safe fields to anon/authenticated (NO video_url!)
GRANT SELECT (id, module_id, program_id, title, description, sort_order, is_published, created_at, updated_at)
  ON public.course_module_lessons TO anon, authenticated;

-- course_modules: grant safe columns to anon/authenticated
GRANT SELECT (id, program_id, title, description, price_idr, sort_order, is_published, created_at, updated_at)
  ON public.course_modules TO anon, authenticated;

-- Explicit read-only grants to authenticated where RLS policies permit
GRANT SELECT ON TABLE public.checkout_gateway_accounts TO authenticated;
GRANT SELECT ON TABLE public.checkout_intents TO authenticated;
GRANT SELECT ON TABLE public.checkout_intent_keys TO authenticated;
GRANT SELECT ON TABLE public.checkout_order_items TO authenticated;
GRANT SELECT ON TABLE public.payment_invoices TO authenticated;
GRANT SELECT ON TABLE public.module_access_grants TO authenticated;
GRANT SELECT ON TABLE public.checkout_bundle_grants TO authenticated;
GRANT SELECT ON TABLE public.checkout_settlement_events TO authenticated;
GRANT SELECT ON TABLE public.notification_outbox TO authenticated;

-- Policies for course_modules
CREATE POLICY course_modules_public_read ON public.course_modules
  FOR SELECT TO public
  USING (is_published = true);

CREATE POLICY course_modules_admin_all ON public.course_modules
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for course_module_lessons: SAFE READ REQUIRES PARENT MODULE TO BE PUBLISHED AND SAME PROGRAM
CREATE POLICY course_module_lessons_public_read ON public.course_module_lessons
  FOR SELECT TO public
  USING (
    is_published = true AND EXISTS (
      SELECT 1 FROM public.course_modules m
      WHERE m.id = course_module_lessons.module_id
        AND m.program_id = course_module_lessons.program_id
        AND m.is_published = true
    )
  );

CREATE POLICY course_module_lessons_admin_all ON public.course_module_lessons
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_gateway_accounts: ADMIN SELECT ONLY.
CREATE POLICY gateway_accounts_admin_read ON public.checkout_gateway_accounts
  FOR SELECT TO authenticated
  USING (public.app_is_admin());

-- Policies for checkout_intents
CREATE POLICY checkout_intents_read_own ON public.checkout_intents
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY checkout_intents_admin_all ON public.checkout_intents
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_intent_keys
CREATE POLICY checkout_intent_keys_read_own ON public.checkout_intent_keys
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY checkout_intent_keys_admin_all ON public.checkout_intent_keys
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_order_items
CREATE POLICY checkout_order_items_read_own ON public.checkout_order_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.checkout_orders o
    WHERE o.id = checkout_order_items.order_id AND o.user_id = auth.uid()
  ));

CREATE POLICY checkout_order_items_admin_all ON public.checkout_order_items
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for payment_invoices: Owner Read or Admin All
CREATE POLICY payment_invoices_read_own ON public.payment_invoices
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY payment_invoices_admin_all ON public.payment_invoices
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for module_access_grants: Owner Read or Admin All
CREATE POLICY module_access_grants_read_own ON public.module_access_grants
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY module_access_grants_admin_all ON public.module_access_grants
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_bundle_grants: Owner Read or Admin All
CREATE POLICY checkout_bundle_grants_read_own ON public.checkout_bundle_grants
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY checkout_bundle_grants_admin_all ON public.checkout_bundle_grants
  FOR ALL TO authenticated
  USING (public.app_is_admin())
  WITH CHECK (public.app_is_admin());

-- Policies for checkout_settlement_events: Admin Read Only
CREATE POLICY settlement_events_admin_read ON public.checkout_settlement_events
  FOR SELECT TO authenticated
  USING (public.app_is_admin());

-- Policies for notification_outbox: Admin Read Only
CREATE POLICY notification_outbox_admin_read ON public.notification_outbox
  FOR SELECT TO authenticated
  USING (public.app_is_admin());


-- [3/6] Task 2 Canonical RPCs

-- Prospective PostgreSQL17.6 source ONLY; no SQL engine acceptance or apply authorized.
-- Every entry point serializes on the immutable buyer's users row FIRST, then
-- order -> intent -> invoice. Absent request keys are covered by that same lock.
-- No provider dispatch, role conversion, arbitrary batch or legacy confirmation.
DO $$ BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Canonical source creator must be postgres';
  END IF;
END $$;

CREATE FUNCTION public.lock_checkout_buyer_v1(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Checkout buyer unavailable'; END IF;
END;
$$;

CREATE FUNCTION public.compute_canonical_checkout_scope_v1(
  p_buyer_id uuid, p_program_id uuid, p_order_kind text, p_tier_type text,
  p_gateway_account_id uuid, p_merchant_code text, p_environment text,
  p_channel_code text, p_allowed_channels text[], p_total_amount bigint,
  p_currency text, p_payment_method text, p_program_name text, p_tier_label text,
  p_items jsonb
) RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT pg_catalog.encode(extensions.digest(jsonb_build_object(
    'version', 1, 'buyer_id', p_buyer_id, 'program_id', p_program_id,
    'order_kind', p_order_kind, 'tier_type', p_tier_type,
    'program_name', p_program_name, 'tier_label', p_tier_label,
    'gateway_account_id', p_gateway_account_id, 'merchant_code', p_merchant_code,
    'environment', p_environment, 'channel_code', p_channel_code,
    'allowed_channels', (SELECT jsonb_agg(c ORDER BY c) FROM unnest(p_allowed_channels) c),
    'amount', p_total_amount, 'currency', p_currency,
    'payment_method', p_payment_method, 'items', p_items
  )::text, 'sha256'), 'hex');
$$;

-- Caller holds buyer serialization. Rebuild from actual immutable rows, never
-- from a caller-supplied hash or current mutable catalog prices/publication.
CREATE FUNCTION public.assert_canonical_checkout_scope_v1(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  items jsonb;
  ids uuid[];
  total numeric;
  n integer;
  h text;
BEGIN
  SELECT * INTO o FROM public.checkout_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.intent_id IS NULL THEN RAISE EXCEPTION 'Canonical order unavailable'; END IF;
  SELECT * INTO i FROM public.checkout_intents WHERE id = o.intent_id;
  IF NOT FOUND OR i.expected_order_id IS DISTINCT FROM o.id OR
    i.user_id IS DISTINCT FROM o.user_id OR i.program_id::text IS DISTINCT FROM o.program_id OR
    i.order_kind IS DISTINCT FROM o.order_kind OR i.tier_type IS DISTINCT FROM o.tier_type OR
    i.payment_method IS DISTINCT FROM o.payment_method OR i.amount IS DISTINCT FROM o.amount OR
    i.currency IS DISTINCT FROM 'IDR' OR i.gateway_account_id IS NULL OR
    i.channel_code IS NULL OR NOT COALESCE(i.channel_code = ANY(i.allowed_channels_snapshot), false)
  THEN RAISE EXCEPTION 'Contradictory persisted checkout scope'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.checkout_gateway_accounts a
    WHERE a.id = i.gateway_account_id AND a.provider = 'duitku'
      AND a.merchant_code = i.merchant_code AND a.environment = i.environment)
  THEN RAISE EXCEPTION 'Persisted account identity mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM public.checkout_order_items x
    LEFT JOIN public.course_modules m ON m.id = x.module_id
    WHERE x.order_id = o.id AND (x.program_id IS DISTINCT FROM i.program_id
      OR m.program_id IS DISTINCT FROM i.program_id))
  THEN RAISE EXCEPTION 'Cross-program item snapshot'; END IF;
  SELECT count(*), sum(x.price_idr), array_agg(x.module_id ORDER BY x.module_id),
    COALESCE(jsonb_agg(jsonb_build_object('module_id',x.module_id,'program_id',x.program_id,
      'title',x.title,'price_idr',x.price_idr,'sort_order',x.sort_order) ORDER BY x.module_id),'[]'::jsonb)
    INTO n,total,ids,items FROM public.checkout_order_items x WHERE x.order_id = o.id;
  IF i.order_kind = 'modular' THEN
    IF n < 1 OR n > 50 OR ids IS DISTINCT FROM i.item_module_ids OR total IS DISTINCT FROM i.amount::numeric
    THEN RAISE EXCEPTION 'Invalid immutable modular basket'; END IF;
  ELSIF i.order_kind = 'bundle' THEN
    IF n <> 0 OR i.item_module_ids IS DISTINCT FROM '{}'::uuid[]
    THEN RAISE EXCEPTION 'Invalid immutable bundle basket'; END IF;
  ELSE RAISE EXCEPTION 'Invalid order kind'; END IF;
  h := public.compute_canonical_checkout_scope_v1(i.user_id,i.program_id,i.order_kind,i.tier_type,
    i.gateway_account_id,i.merchant_code,i.environment,i.channel_code,i.allowed_channels_snapshot,
    i.amount,i.currency,i.payment_method,o.program_name,o.tier_label,items);
  IF h IS DISTINCT FROM i.scope_hash OR h IS DISTINCT FROM o.scope_hash
  THEN RAISE EXCEPTION 'Persisted scope hash mismatch'; END IF;
  RETURN jsonb_build_object('scope_hash',h,'items',items);
END;
$$;

-- Exact immutable provider-request envelope. Result RPC compares JSONB equality
-- (missing/extra/null/wrong fields reject), not an arbitrary caller ID alone.
CREATE FUNCTION public.duitku_invoice_binding_v1(p_invoice_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('contract_version',v.contract_version,'id',v.id,
    'order_id',v.order_id,'user_id',v.user_id,'program_id',v.program_id,
    'merchant_order_id',v.merchant_order_id,'merchant_code',v.merchant_code,
    'environment',v.environment,'currency',v.currency,'amount',v.amount,
    'channel_code',v.channel_code,'scope_hash',v.scope_hash,
    'order_kind',v.order_kind,'tier_type',v.tier_type,'gateway_account_id',v.gateway_account_id,
    'expires_at',to_char(v.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'settlement_event_id',v.settlement_event_id,'outbox_event_id',v.outbox_event_id)
  FROM public.payment_invoices v WHERE v.id = p_invoice_id;
$$;

CREATE FUNCTION public.create_checkout_intent_v1(
  p_program_id uuid, p_order_kind text, p_tier_type text, p_module_ids uuid[] DEFAULT NULL,
  p_payment_method text DEFAULT 'duitku', p_channel_code text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL, p_gateway_account_id uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_buyer_id uuid;
  ids uuid[] := '{}';
  channel text;
  request_key text;
  basket text;
  v_new_intent_id uuid;
  v_new_order_id uuid;
  i public.checkout_intents%ROWTYPE;
  o public.checkout_orders%ROWTYPE;
  a public.checkout_gateway_accounts%ROWTYPE;
  p public.marketing_programs%ROWTYPE;
  t public.marketing_program_tiers%ROWTYPE;
  items jsonb := '[]';
  v_total_amount numeric;
  n integer;
  label text;
  h text;
  replay boolean := false;
BEGIN
  v_buyer_id := auth.uid();
  IF v_buyer_id IS NULL OR p_program_id IS NULL OR p_gateway_account_id IS NULL
  THEN RAISE EXCEPTION 'Authenticated buyer, program and explicit account required'; END IF;
  IF p_idempotency_key IS NULL OR length(btrim(p_idempotency_key)) NOT BETWEEN 16 AND 128
    OR length(p_idempotency_key) > 128 THEN RAISE EXCEPTION 'Invalid request key'; END IF;
  request_key := btrim(p_idempotency_key);
  IF p_order_kind IS NULL OR p_tier_type IS NULL OR NOT (
    (p_order_kind = 'modular' AND p_tier_type = 'junior') OR
    (p_order_kind = 'bundle' AND p_tier_type IN ('expert','complete')))
  THEN RAISE EXCEPTION 'Invalid kind/tier'; END IF;
  IF p_payment_method IS DISTINCT FROM 'duitku'
  THEN RAISE EXCEPTION 'Manual transfer checkout is unsupported pending trusted manual authorization'; END IF;
  IF p_channel_code IS NULL OR p_channel_code !~ '^[A-Z0-9]{2,8}$'
  THEN RAISE EXCEPTION 'Explicit canonical channel required'; END IF;
  channel := p_channel_code;
  IF p_order_kind = 'modular' THEN
    IF p_module_ids IS NULL OR cardinality(p_module_ids) NOT BETWEEN 1 AND 50
      OR array_ndims(p_module_ids) IS DISTINCT FROM 1 OR array_position(p_module_ids,NULL) IS NOT NULL
    THEN RAISE EXCEPTION 'Invalid module selection'; END IF;
    IF cardinality(p_module_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_module_ids) x)
    THEN RAISE EXCEPTION 'Duplicate module selection is rejected'; END IF;
    SELECT array_agg(x ORDER BY x) INTO ids FROM unnest(p_module_ids) x;
  ELSIF p_module_ids IS NOT NULL AND cardinality(p_module_ids) <> 0
  THEN RAISE EXCEPTION 'Bundle cannot select modules'; END IF;
  basket := encode(extensions.digest(jsonb_build_object('buyer',v_buyer_id,'program',p_program_id,
    'kind',p_order_kind,'tier',p_tier_type,'modules',ids,'account',p_gateway_account_id,
    'channel',channel,'method',p_payment_method)::text,'sha256'),'hex');
  PERFORM public.lock_checkout_buyer_v1(v_buyer_id);
  SELECT k.intent_id INTO v_new_intent_id FROM public.checkout_intent_keys k
    WHERE k.user_id = v_buyer_id AND k.idempotency_key = request_key;
  IF FOUND THEN
    SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = v_new_intent_id;
    IF i.active_basket_key IS DISTINCT FROM basket
    THEN RAISE EXCEPTION 'Idempotency key reuse with different parameters is forbidden'; END IF;
    replay := true;
  ELSE
    SELECT * INTO i FROM public.checkout_intents
      WHERE user_id = v_buyer_id AND program_id = p_program_id AND active_basket_key = basket
        AND status IN ('created','invoice_prepared');
    IF FOUND THEN
      v_new_intent_id := i.id;
      INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key)
        VALUES(i.id,v_buyer_id,request_key);
      replay := true;
    END IF;
  END IF;
  IF replay THEN
    SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = i.expected_order_id FOR UPDATE;
    PERFORM 1 FROM public.checkout_intents WHERE id = i.id FOR UPDATE;
    PERFORM public.assert_canonical_checkout_scope_v1(o.id);
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.module_id),'[]'::jsonb)
      INTO items FROM public.checkout_order_items x WHERE x.order_id = o.id;
    RETURN jsonb_build_object('is_idempotent_replay',true,'intent_id',i.id,'order_id',o.id,
      'user_id',i.user_id,'program_id',i.program_id,'order_kind',i.order_kind,'tier_type',i.tier_type,
      'amount',i.amount,'currency',i.currency,'status',o.status,'scope_hash',i.scope_hash,'items',items);
  END IF;
  SELECT * INTO a FROM public.checkout_gateway_accounts
    WHERE id = p_gateway_account_id AND provider = 'duitku' AND is_active;
  IF NOT FOUND OR NOT COALESCE(channel = ANY(a.allowed_channels),false) OR
    EXISTS(SELECT 1 FROM unnest(a.allowed_channels) c WHERE c IS NULL OR c !~ '^[A-Z0-9]{2,8}$') OR
    a.merchant_code IS DISTINCT FROM btrim(a.merchant_code)
  THEN RAISE EXCEPTION 'Account/channel not ready'; END IF;
  SELECT * INTO p FROM public.marketing_programs WHERE id = p_program_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Program unavailable'; END IF;
  IF p_order_kind = 'modular' THEN
    SELECT count(*),sum(m.price_idr),COALESCE(jsonb_agg(jsonb_build_object(
      'module_id',m.id,'program_id',m.program_id,'title',m.title,'price_idr',m.price_idr,
      'sort_order',m.sort_order) ORDER BY m.id),'[]'::jsonb) INTO n,v_total_amount,items
      FROM public.course_modules m WHERE m.id = ANY(ids) AND m.program_id = p_program_id AND m.is_published;
    IF n <> cardinality(ids) THEN RAISE EXCEPTION 'Invalid/unpublished module selection'; END IF;
    label := 'Paket Belajar Mandiri';
  ELSE
    SELECT * INTO t FROM public.marketing_program_tiers
      WHERE program_id = p_program_id AND tier_type = p_tier_type AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Tier unavailable'; END IF;
    v_total_amount := t.price; label := t.label;
  END IF;
  IF v_total_amount IS NULL OR v_total_amount <= 0 OR v_total_amount > 9007199254740991
  THEN RAISE EXCEPTION 'Positive safe integer total required'; END IF;
  h := public.compute_canonical_checkout_scope_v1(v_buyer_id,p_program_id,p_order_kind,p_tier_type,
    a.id,a.merchant_code,a.environment,channel,a.allowed_channels,v_total_amount::bigint,'IDR',p_payment_method,p.name,label,items);
  v_new_intent_id := extensions.uuid_generate_v4(); v_new_order_id := extensions.uuid_generate_v4();
  INSERT INTO public.checkout_intents(id,user_id,program_id,order_kind,tier_type,item_module_ids,
    idempotency_key,expected_order_id,gateway_account_id,merchant_code,environment,payment_method,
    channel_code,allowed_channels_snapshot,scope_hash,amount,currency,status,active_basket_key)
  VALUES(v_new_intent_id,v_buyer_id,p_program_id,p_order_kind,p_tier_type,ids,request_key,v_new_order_id,
    a.id,a.merchant_code,a.environment,p_payment_method,channel,a.allowed_channels,h,v_total_amount,'IDR','created',basket);
  INSERT INTO public.checkout_intent_keys(intent_id,user_id,idempotency_key) VALUES(v_new_intent_id,v_buyer_id,request_key);
  INSERT INTO public.checkout_orders(id,user_id,program_id,program_name,tier_type,tier_label,amount,
    payment_method,status,order_kind,scope_hash,intent_id)
  VALUES(v_new_order_id,v_buyer_id,p_program_id::text,p.name,p_tier_type,label,v_total_amount,p_payment_method,'pending',p_order_kind,h,v_new_intent_id);
  INSERT INTO public.checkout_order_items(order_id,module_id,program_id,title,price_idr,sort_order)
  SELECT v_new_order_id,(x->>'module_id')::uuid,p_program_id,x->>'title',(x->>'price_idr')::bigint,
    (x->>'sort_order')::integer FROM jsonb_array_elements(items) x;
  PERFORM public.assert_canonical_checkout_scope_v1(v_new_order_id);
  RETURN jsonb_build_object('is_idempotent_replay',false,'intent_id',v_new_intent_id,'order_id',v_new_order_id,
    'user_id',v_buyer_id,'program_id',p_program_id,'order_kind',p_order_kind,'tier_type',p_tier_type,
    'amount',v_total_amount,'currency','IDR','status','pending','scope_hash',h,'items',items);
END;
$$;

CREATE FUNCTION public.prepare_duitku_invoice_v1(
  p_order_id uuid, p_merchant_order_id text, p_channel_code text,
  p_gateway_account_id uuid, p_expires_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  buyer uuid;
  o public.checkout_orders%ROWTYPE;
  v_intent public.checkout_intents%ROWTYPE;
  v public.payment_invoices%ROWTYPE;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  SELECT user_id INTO buyer FROM public.checkout_orders WHERE id = p_order_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;
  SELECT * INTO STRICT v_intent FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  PERFORM public.assert_canonical_checkout_scope_v1(o.id);
  IF p_gateway_account_id IS DISTINCT FROM v_intent.gateway_account_id OR
    p_channel_code IS DISTINCT FROM v_intent.channel_code OR p_merchant_order_id IS NULL OR
    p_merchant_order_id IS DISTINCT FROM btrim(p_merchant_order_id) OR length(p_merchant_order_id) NOT BETWEEN 1 AND 50
  THEN RAISE EXCEPTION 'Contradictory invoice request binding'; END IF;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id = o.id FOR UPDATE;
  IF FOUND THEN
    IF p_merchant_order_id IS DISTINCT FROM v.merchant_order_id OR p_expires_at IS DISTINCT FROM v.expires_at
    THEN RAISE EXCEPTION 'Existing/UNKNOWN attempt must reconcile, never mint another charge'; END IF;
    RETURN to_jsonb(v) || jsonb_build_object('created_now', false,'binding',public.duitku_invoice_binding_v1(v.id));
  END IF;
  IF o.status IS DISTINCT FROM 'pending' OR v_intent.status IS DISTINCT FROM 'created' OR
    v_intent.payment_method IS DISTINCT FROM 'duitku' OR p_expires_at IS NULL OR
    p_expires_at <= clock_timestamp() OR p_expires_at > clock_timestamp() + interval '24 hours' OR
    NOT EXISTS(SELECT 1 FROM public.checkout_gateway_accounts a WHERE a.id = v_intent.gateway_account_id
      AND a.is_active AND COALESCE(p_channel_code = ANY(a.allowed_channels),false))
  THEN RAISE EXCEPTION 'Order/account not ready for a new provider attempt'; END IF;
  INSERT INTO public.payment_invoices(order_id,user_id,program_id,merchant_order_id,merchant_code,environment,
    amount,channel_code,scope_hash,order_kind,tier_type,gateway_account_id,expires_at,status)
  VALUES(o.id,o.user_id,v_intent.program_id,p_merchant_order_id,v_intent.merchant_code,v_intent.environment,
    v_intent.amount,v_intent.channel_code,v_intent.scope_hash,v_intent.order_kind,v_intent.tier_type,
    v_intent.gateway_account_id,p_expires_at,'prepared') RETURNING * INTO v;
  UPDATE public.checkout_intents SET status = 'invoice_prepared',updated_at = clock_timestamp() WHERE id = v_intent.id;
  RETURN to_jsonb(v) || jsonb_build_object('created_now', true,'binding',public.duitku_invoice_binding_v1(v.id));
END;
$$;

CREATE FUNCTION public.record_duitku_invoice_result_v1(
  p_invoice_id uuid, p_binding jsonb, p_provider_reference text, p_status text,
  p_instructions jsonb DEFAULT '{}'::jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v public.payment_invoices%ROWTYPE;
  buyer uuid;
  oid uuid;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('pending','unknown','failed','needs_review')
  THEN RAISE EXCEPTION 'Invoice creation cannot mark paid or accept an unknown state'; END IF;
  IF p_instructions IS NULL OR jsonb_typeof(p_instructions) IS DISTINCT FROM 'object' OR
    (p_instructions - ARRAY['payment_url','va_number','qr_string']) <> '{}'::jsonb OR
    EXISTS(SELECT 1 FROM jsonb_each(p_instructions) x WHERE jsonb_typeof(x.value) IS DISTINCT FROM 'string'
      OR length(x.value #>> '{}') > 8192)
  THEN RAISE EXCEPTION 'Invalid bounded instruction envelope'; END IF;
  IF p_provider_reference IS NOT NULL AND (p_provider_reference IS DISTINCT FROM btrim(p_provider_reference)
    OR length(p_provider_reference) NOT BETWEEN 1 AND 256)
  THEN RAISE EXCEPTION 'Invalid provider reference'; END IF;
  IF p_status = 'pending' AND p_provider_reference IS NULL
  THEN RAISE EXCEPTION 'Acknowledged provider creation requires verified reference'; END IF;
  SELECT user_id,order_id INTO buyer,oid FROM public.payment_invoices WHERE id = p_invoice_id;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  PERFORM 1 FROM public.checkout_orders WHERE id = oid FOR UPDATE;
  PERFORM 1 FROM public.checkout_intents WHERE expected_order_id = oid FOR UPDATE;
  SELECT * INTO STRICT v FROM public.payment_invoices WHERE id = p_invoice_id FOR UPDATE;
  IF p_binding IS DISTINCT FROM public.duitku_invoice_binding_v1(p_invoice_id)
  THEN RAISE EXCEPTION 'Provider result does not bind actual persisted attempt'; END IF;
  PERFORM public.assert_canonical_checkout_scope_v1(oid);
  IF v.provider_reference IS NOT NULL AND p_provider_reference IS NOT NULL AND
    v.provider_reference IS DISTINCT FROM p_provider_reference
  THEN RAISE EXCEPTION 'Contradictory provider reference'; END IF;
  IF v.payment_recorded OR v.status IN ('paid','cancelled','expired','needs_review','failed') THEN
    RETURN to_jsonb(v) || jsonb_build_object('ignored_terminal_result',true,'binding',p_binding);
  END IF;
  UPDATE public.payment_invoices SET provider_reference = COALESCE(provider_reference,p_provider_reference),
    payment_url = COALESCE(p_instructions->>'payment_url',payment_url),
    va_number = COALESCE(p_instructions->>'va_number',va_number),qr_string = COALESCE(p_instructions->>'qr_string',qr_string),
    status = p_status,updated_at = clock_timestamp() WHERE id = p_invoice_id RETURNING * INTO v;
  RETURN to_jsonb(v) || jsonb_build_object('ignored_terminal_result',false,'binding',p_binding);
END;
$$;

CREATE FUNCTION public.settle_duitku_invoice_v1(
  p_invoice_id uuid, p_order_id uuid, p_merchant_order_id text, p_reference text,
  p_amount bigint, p_currency text, p_merchant_code text, p_environment text,
  p_scope_hash text, p_status_code text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  buyer uuid;
  oid uuid;
  v_invoice public.payment_invoices%ROWTYPE;
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  e public.checkout_settlement_events%ROWTYPE;
  b public.notification_outbox%ROWTYPE;
  x record;
  v_replayed boolean;
  outcome text;
  reason text;
  recorded_at timestamptz;
  expected_payload jsonb;
BEGIN
  IF current_setting('role',true) IS DISTINCT FROM 'service_role'
  THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_status_code IS DISTINCT FROM '00' OR p_amount IS NULL OR p_amount <= 0 OR p_amount > 9007199254740991 OR
    p_invoice_id IS NULL OR p_order_id IS NULL OR p_reference IS NULL OR
    p_reference IS DISTINCT FROM btrim(p_reference) OR length(p_reference) NOT BETWEEN 1 AND 256
  THEN RAISE EXCEPTION 'Strict authoritative success binding required'; END IF;
  SELECT user_id,order_id INTO buyer,oid FROM public.payment_invoices WHERE id = p_invoice_id;
  IF oid IS DISTINCT FROM p_order_id THEN RAISE EXCEPTION 'Invoice/order mismatch'; END IF;
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = oid FOR UPDATE;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  SELECT * INTO STRICT v_invoice FROM public.payment_invoices WHERE id = p_invoice_id FOR UPDATE;
  PERFORM public.assert_canonical_checkout_scope_v1(oid);
  IF v_invoice.contract_version IS DISTINCT FROM 1 OR
    v_invoice.user_id IS DISTINCT FROM i.user_id OR v_invoice.program_id IS DISTINCT FROM i.program_id OR
    v_invoice.order_kind IS DISTINCT FROM i.order_kind OR v_invoice.tier_type IS DISTINCT FROM i.tier_type OR
    v_invoice.gateway_account_id IS DISTINCT FROM i.gateway_account_id OR v_invoice.channel_code IS DISTINCT FROM i.channel_code OR
    v_invoice.currency IS DISTINCT FROM i.currency OR v_invoice.amount IS DISTINCT FROM i.amount OR
    v_invoice.merchant_code IS DISTINCT FROM i.merchant_code OR v_invoice.environment IS DISTINCT FROM i.environment OR
    v_invoice.scope_hash IS DISTINCT FROM i.scope_hash OR v_invoice.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR
    v_invoice.amount IS DISTINCT FROM p_amount OR v_invoice.currency IS DISTINCT FROM p_currency OR
    v_invoice.merchant_code IS DISTINCT FROM p_merchant_code OR v_invoice.environment IS DISTINCT FROM p_environment OR
    v_invoice.scope_hash IS DISTINCT FROM p_scope_hash OR
    (v_invoice.provider_reference IS NOT NULL AND v_invoice.provider_reference IS DISTINCT FROM p_reference)
  THEN RAISE EXCEPTION 'Provider payment contradicts persisted invoice scope'; END IF;
  v_replayed := v_invoice.payment_recorded;
  IF v_replayed THEN
    outcome := v_invoice.fulfillment_status; reason := v_invoice.review_reason;
    recorded_at := v_invoice.payment_recorded_at;
    IF outcome NOT IN ('fulfilled','needs_review') OR recorded_at IS NULL
    THEN RAISE EXCEPTION 'Contradictory durable payment provenance'; END IF;
  ELSE
    recorded_at := clock_timestamp();
    outcome := 'fulfilled'; reason := NULL;
    IF i.order_kind = 'bundle' THEN outcome := 'needs_review'; reason := 'explicit_bundle_benefit_authorization_required'; END IF;
    IF v_invoice.status IN ('cancelled','expired','needs_review','failed') OR
      o.status IN ('cancelled','expired','rejected','needs_review') OR i.status IN ('cancelled','expired') OR
      v_invoice.expires_at IS NULL OR v_invoice.expires_at <= recorded_at
    THEN outcome := 'needs_review'; reason := 'late_cancelled_or_review_payment'; END IF;
    UPDATE public.payment_invoices SET provider_reference = COALESCE(provider_reference,p_reference),
      status = 'paid',payment_recorded = true,payment_recorded_at = recorded_at,
      fulfillment_status = outcome,review_reason = reason,updated_at = recorded_at
      WHERE id = p_invoice_id RETURNING * INTO v_invoice;
  END IF;
  IF outcome = 'fulfilled' THEN
    IF i.order_kind IS DISTINCT FROM 'modular' THEN RAISE EXCEPTION 'Invalid fulfilled benefit scope'; END IF;
    FOR x IN SELECT module_id FROM public.checkout_order_items WHERE order_id = oid ORDER BY module_id LOOP
      IF EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id = oid AND g.module_id = x.module_id
        AND (g.user_id IS DISTINCT FROM i.user_id OR g.program_id IS DISTINCT FROM i.program_id OR g.granted_at IS DISTINCT FROM recorded_at))
      THEN RAISE EXCEPTION 'Contradictory grant provenance'; END IF;
      INSERT INTO public.module_access_grants(user_id,program_id,module_id,checkout_order_id,is_active,granted_at,expires_at)
        VALUES(i.user_id,i.program_id,x.module_id,oid,true,recorded_at,NULL)
        ON CONFLICT (checkout_order_id, module_id) DO UPDATE SET is_active = true, expires_at = NULL;
    END LOOP;
    IF EXISTS(SELECT 1 FROM public.module_access_grants g WHERE g.checkout_order_id = oid AND
      (g.user_id IS DISTINCT FROM i.user_id OR g.program_id IS DISTINCT FROM i.program_id OR NOT g.is_active OR g.expires_at IS NOT NULL OR
      NOT EXISTS(SELECT 1 FROM public.checkout_order_items t WHERE t.order_id = oid AND t.module_id = g.module_id))) OR
      (SELECT count(*) FROM public.module_access_grants WHERE checkout_order_id = oid) IS DISTINCT FROM
      (SELECT count(*) FROM public.checkout_order_items WHERE order_id = oid)
    THEN RAISE EXCEPTION 'Exact grants incomplete'; END IF;
  ELSE
    IF EXISTS(SELECT 1 FROM public.module_access_grants WHERE checkout_order_id = oid)
    THEN RAISE EXCEPTION 'Review payment has contradictory grants'; END IF;
  END IF;
  -- Stable identities originate in the immutable invoice, so missing local event
  -- and outbox can be rebuilt without inventing another payment or send identity.
  INSERT INTO public.checkout_settlement_events(id,invoice_id,order_id,user_id,program_id,merchant_order_id,reference,
    amount,currency,merchant_code,environment,scope_hash,order_kind,tier_type,fulfillment_status,grants_complete,settled_at)
  VALUES(v_invoice.settlement_event_id,p_invoice_id,oid,i.user_id,i.program_id,p_merchant_order_id,p_reference,
    p_amount,p_currency,p_merchant_code,p_environment,p_scope_hash,i.order_kind,i.tier_type,outcome,outcome='fulfilled',recorded_at)
  ON CONFLICT (invoice_id) DO NOTHING;
  SELECT * INTO STRICT e FROM public.checkout_settlement_events WHERE invoice_id = p_invoice_id;
  IF e.id IS DISTINCT FROM v_invoice.settlement_event_id OR e.order_id IS DISTINCT FROM oid OR e.user_id IS DISTINCT FROM i.user_id OR
    e.program_id IS DISTINCT FROM i.program_id OR e.reference IS DISTINCT FROM p_reference OR e.amount IS DISTINCT FROM p_amount OR
    e.currency IS DISTINCT FROM p_currency OR e.merchant_order_id IS DISTINCT FROM p_merchant_order_id OR e.scope_hash IS DISTINCT FROM p_scope_hash OR
    e.merchant_code IS DISTINCT FROM p_merchant_code OR e.environment IS DISTINCT FROM p_environment OR
    e.order_kind IS DISTINCT FROM i.order_kind OR e.tier_type IS DISTINCT FROM i.tier_type OR
    e.fulfillment_status IS DISTINCT FROM outcome OR e.grants_complete IS DISTINCT FROM (outcome='fulfilled') OR e.settled_at IS DISTINCT FROM recorded_at
  THEN RAISE EXCEPTION 'Contradictory settlement event'; END IF;
  expected_payload := jsonb_build_object('invoice_id',p_invoice_id,'order_id',oid,'fulfillment_status',outcome);
  INSERT INTO public.notification_outbox(id,event_type,event_key,user_id,order_id,invoice_id,channel,recipient,template_key,payload)
  VALUES(v_invoice.outbox_event_id,'payment_settled','settlement:'||p_invoice_id::text,i.user_id,oid,p_invoice_id,
    'in_app',i.user_id::text,'payment_settled_v1',expected_payload)
  ON CONFLICT (event_key) DO NOTHING;
  SELECT * INTO STRICT b FROM public.notification_outbox WHERE event_key = 'settlement:'||p_invoice_id::text;
  IF b.id IS DISTINCT FROM v_invoice.outbox_event_id OR b.user_id IS DISTINCT FROM i.user_id OR b.order_id IS DISTINCT FROM oid OR
    b.invoice_id IS DISTINCT FROM p_invoice_id OR b.event_type IS DISTINCT FROM 'payment_settled' OR b.channel IS DISTINCT FROM 'in_app' OR
    b.recipient IS DISTINCT FROM i.user_id::text OR b.template_key IS DISTINCT FROM 'payment_settled_v1' OR b.payload IS DISTINCT FROM expected_payload
  THEN RAISE EXCEPTION 'Contradictory outbox provenance'; END IF;
  UPDATE public.checkout_orders SET status = CASE WHEN outcome='fulfilled' THEN 'paid' ELSE 'needs_review' END,
    access_granted = outcome='fulfilled',access_granted_at = CASE WHEN outcome='fulfilled' THEN recorded_at ELSE NULL END,
    updated_at = clock_timestamp() WHERE id = oid;
  IF i.status IN ('created','invoice_prepared') THEN
    UPDATE public.checkout_intents SET status = 'completed',updated_at = clock_timestamp() WHERE id = i.id;
  END IF;
  RETURN jsonb_build_object('contract_version',1,'invoice_id',p_invoice_id,'order_id',oid,'user_id',i.user_id,'program_id',i.program_id,
    'merchant_order_id',p_merchant_order_id,'reference',p_reference,'amount',p_amount,'currency',p_currency,
    'merchant_code',p_merchant_code,'environment',p_environment,'scope_hash',p_scope_hash,'order_kind',i.order_kind,'tier_type',i.tier_type,
    'payment_recorded',true,'fulfillment_status',outcome,'grants_complete',outcome='fulfilled','replayed',v_replayed,
    'settlement_event_id',v_invoice.settlement_event_id,'outbox_event_id',v_invoice.outbox_event_id);
END;
$$;

ALTER FUNCTION public.lock_checkout_buyer_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.lock_checkout_buyer_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.compute_canonical_checkout_scope_v1(uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.compute_canonical_checkout_scope_v1(uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.assert_canonical_checkout_scope_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.assert_canonical_checkout_scope_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.duitku_invoice_binding_v1(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.duitku_invoice_binding_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid) TO authenticated,service_role;
ALTER FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamptz) TO service_role;
ALTER FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb) TO service_role;
ALTER FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text) TO service_role;


-- [4/6] Task 2 Postconditions

-- Prospective engine postconditions; this script has NOT been executed here.
DO $$
DECLARE
  n text;
  r record;
  f oid;
  role_name text;
BEGIN
  FOREACH n IN ARRAY ARRAY['course_modules','course_module_lessons','checkout_gateway_accounts',
    'checkout_intents','checkout_intent_keys','checkout_order_items','payment_invoices',
    'module_access_grants','checkout_bundle_grants','checkout_settlement_events','notification_outbox'] LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace s ON s.oid=c.relnamespace
      WHERE s.nspname='public' AND c.relname=n AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity
        AND pg_catalog.pg_get_userbyid(c.relowner)='postgres') THEN RAISE EXCEPTION 'Table footprint mismatch: %',n; END IF;
    FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF pg_catalog.has_table_privilege(role_name,'public.'||n,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      THEN RAISE EXCEPTION 'Unexpected direct mutation privilege: %/%',role_name,n; END IF;
    END LOOP;
  END LOOP;
  IF pg_catalog.has_column_privilege('anon','public.course_module_lessons','video_url','SELECT') OR
    pg_catalog.has_column_privilege('authenticated','public.course_module_lessons','video_url','SELECT')
  THEN RAISE EXCEPTION 'Paid video column exposed'; END IF;
  FOR r IN SELECT * FROM (VALUES
    ('lock_checkout_buyer_v1','uuid','private'),
    ('compute_canonical_checkout_scope_v1','uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb','private'),
    ('assert_canonical_checkout_scope_v1','uuid','private'),('duitku_invoice_binding_v1','uuid','private'),
    ('create_checkout_intent_v1','uuid,text,text,uuid[],text,text,text,uuid','buyer'),
    ('prepare_duitku_invoice_v1','uuid,text,text,uuid,timestamptz','service'),
    ('record_duitku_invoice_result_v1','uuid,jsonb,text,text,jsonb','service'),
    ('settle_duitku_invoice_v1','uuid,uuid,text,text,bigint,text,text,text,text,text','service'),
    ('guard_canonical_checkout_order_insert','','private'),('guard_canonical_checkout_order_update','','private'),
    ('guard_canonical_checkout_order_delete','','private'),('guard_video_access_canonical_order','','private'),
    ('guard_enrollments_canonical_order','','private'),('guard_course_module_lesson_publication','','private'),
    ('guard_checkout_order_items_immutability','','private'),('guard_checkout_intents_immutability','','private'),
    ('guard_checkout_intent_keys_immutability','','private'),('guard_payment_invoices_immutability','','private'),
    ('guard_module_access_grants_integrity','','private'),('guard_checkout_settlement_events_immutability','','private'),
    ('guard_checkout_gateway_accounts_immutability','','private')
  ) AS x(name,args,authority) LOOP
    f:=pg_catalog.to_regprocedure('public.'||r.name||'('||r.args||')');
    IF f IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=f
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres' AND p.proconfig=ARRAY['search_path=""']) OR
      (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace s ON s.oid=p.pronamespace
        WHERE s.nspname='public' AND p.proname=r.name) <> 1
    THEN RAISE EXCEPTION 'Exact function signature/owner/config mismatch: %',r.name; END IF;
    IF pg_catalog.has_function_privilege('anon',f,'EXECUTE') OR
      pg_catalog.has_function_privilege('authenticated',f,'EXECUTE') IS DISTINCT FROM (r.authority='buyer') OR
      pg_catalog.has_function_privilege('service_role',f,'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer','service')) OR
      EXISTS(SELECT 1 FROM pg_catalog.pg_proc p,
        LATERAL pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
        WHERE p.oid=f AND a.grantee=0 AND a.privilege_type='EXECUTE')
    THEN RAISE EXCEPTION 'Effective EXECUTE/PUBLIC ACL mismatch: %',r.name; END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
    ('checkout_orders','guard_canonical_checkout_order_insert',7),
    ('checkout_orders','guard_canonical_checkout_order_update',19),
    ('checkout_orders','guard_canonical_checkout_order_delete',11),
    ('video_access','guard_video_access_canonical_order',31),
    ('enrollments','guard_enrollments_canonical_order',31),
    ('course_module_lessons','guard_course_module_lesson_publication',23),
    ('checkout_order_items','guard_checkout_order_items_immutability',27),
    ('checkout_intents','guard_checkout_intents_immutability',27),
    ('checkout_intent_keys','guard_checkout_intent_keys_immutability',27),
    ('payment_invoices','guard_payment_invoices_immutability',27),
    ('module_access_grants','guard_module_access_grants_integrity',31),
    ('checkout_settlement_events','guard_checkout_settlement_events_immutability',27),
    ('checkout_gateway_accounts','guard_checkout_gateway_accounts_immutability',27)
  ) AS x(rel,fn,bits) LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t WHERE
      t.tgrelid=pg_catalog.to_regclass('public.'||r.rel) AND t.tgname='trg_'||r.fn AND
      t.tgfoid=pg_catalog.to_regprocedure('public.'||r.fn||'()') AND t.tgenabled='O' AND t.tgtype=r.bits)
    THEN RAISE EXCEPTION 'Trigger attachment/enabled/event mismatch: %',r.fn; END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.checkout_intents'::regclass
    AND conname='fk_checkout_intents_expected_order' AND convalidated AND condeferrable AND condeferred) OR
    NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid='public.payment_invoices'::regclass
      AND conname='payment_invoices_recorded_consistency' AND convalidated)
  THEN RAISE EXCEPTION 'Canonical integrity constraints absent'; END IF;
END $$;


-- [5/6] Task 3 Application Contract

-- ==============================================================================
-- Supabase Marketing Checkout Phase 3: Task 3.1 — Application Contract Supplement
-- Target Project: qkvjkcakxwiwmevgrgku
-- PostgreSQL Version Target: PostgreSQL 17.6 (server_version_num = 170006)
--
-- Defines durable gateway operator activation approval storage, service-only
-- gateway readiness assessment, and safe order cancellation with invoice-aware
-- review containment.
--
-- Invariants:
-- 1. Forward DDL with NO masking keywords (no IF NOT EXISTS, CREATE OR REPLACE, DROP IF EXISTS).
-- 2. Owner postgres with fail-closed RLS and zero client/service direct table permissions.
-- 3. Empty activation table by default; no approval rows seeded or client write path.
-- 4. Immutable approval binding: changes to account/merchant/env/channels/evidence require new record.
-- 5. Finite expiry strictly enforced via pg_catalog.isfinite; cannot be extended on an existing approval record.
-- 6. At most one enabled approval per gateway account via partial UNIQUE index; channel array must be unique.
-- 7. Readiness receipt exposes only safe eligible account DTO, NEVER evidence strings.
-- 8. Readiness validates complete canonical backend: RLS/force, zero direct mutations, exact function ACLs, safe video URL.
-- 9. Buyer serialization locks users row FIRST, then order -> intent -> invoice.
-- 10. Cancellation restricted to authenticated buyer or canonical DB admin (role='admin' in public.users); no service-role bypass.
-- 11. Existing invoice (prepared/unknown) ALWAYS returns requires_review, never claims provider cancelled.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- Operator creator identity assertion
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF CURRENT_USER IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Application contract apply requires database owner postgres (current_user is %)', CURRENT_USER;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- Preflight absence checks for new Task 3 objects and all overloads
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.checkout_gateway_activation') IS NOT NULL THEN
    RAISE EXCEPTION 'Preflight failed: checkout_gateway_activation already exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'get_checkout_gateway_readiness_v1',
        'cancel_checkout_intent_v1',
        'guard_checkout_gateway_activation_immutability'
      )
  ) THEN
    RAISE EXCEPTION 'Preflight failed: prospective Task 3 function name overload already exists';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 1. GATEWAY ACTIVATION APPROVAL TABLE (Owner-only durable operator approvals)
-- ------------------------------------------------------------------------------
CREATE TABLE public.checkout_gateway_activation (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  gateway_account_id uuid NOT NULL REFERENCES public.checkout_gateway_accounts(id) ON DELETE RESTRICT,
  contract_version integer NOT NULL DEFAULT 1 CHECK (contract_version = 1),
  merchant_code text NOT NULL CHECK (length(trim(merchant_code)) > 0),
  environment text NOT NULL CHECK (environment IN ('sandbox', 'production')),
  allowed_channels text[] NOT NULL CHECK (
    cardinality(allowed_channels) > 0 AND
    array_ndims(allowed_channels) = 1 AND
    array_position(allowed_channels, NULL) IS NULL AND
    allowed_channels <@ ARRAY['BC','M2','VA','I1','B1','BT','A1','AG','NC','BR','S1','DM','BV','SP','NQ','SQ']::text[]
  ),
  enabled boolean NOT NULL DEFAULT false,
  approval_expires_at timestamp with time zone NOT NULL CHECK (
    approval_expires_at > created_at AND
    pg_catalog.isfinite(approval_expires_at) AND
    pg_catalog.isfinite(created_at)
  ),
  operator_evidence text NOT NULL CHECK (length(trim(operator_evidence)) > 0),
  engine_evidence text NOT NULL CHECK (length(trim(engine_evidence)) > 0),
  browser_evidence text NOT NULL CHECK (length(trim(browser_evidence)) > 0),
  provider_evidence text NOT NULL CHECK (length(trim(provider_evidence)) > 0),
  created_at timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamp with time zone NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.checkout_gateway_activation OWNER TO postgres;
ALTER TABLE public.checkout_gateway_activation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_gateway_activation FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.checkout_gateway_activation FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON TABLE public.checkout_gateway_activation TO postgres;

CREATE INDEX idx_checkout_gateway_activation_account
  ON public.checkout_gateway_activation (gateway_account_id, enabled);

-- Enforce at most one enabled approval record per gateway account
CREATE UNIQUE INDEX idx_checkout_gateway_activation_single_enabled
  ON public.checkout_gateway_activation (gateway_account_id)
  WHERE (enabled IS TRUE);

-- ------------------------------------------------------------------------------
-- 2. ACTIVATION IMMUTABILITY TRIGGER
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.guard_checkout_gateway_activation_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'checkout_gateway_activation rows cannot be deleted (id: %)', OLD.id;
  END IF;

  -- Apply to new approvals too: an invalid immutable enabled row cannot later
  -- be corrected/deleted, so reject duplicates before initial persistence.
  IF cardinality(NEW.allowed_channels) IS DISTINCT FROM (SELECT count(DISTINCT c) FROM unnest(NEW.allowed_channels) c) THEN
    RAISE EXCEPTION 'Duplicate channel code in allowed_channels';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR
       NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id OR
       NEW.contract_version IS DISTINCT FROM OLD.contract_version OR
       NEW.merchant_code IS DISTINCT FROM OLD.merchant_code OR
       NEW.environment IS DISTINCT FROM OLD.environment OR
       NEW.allowed_channels IS DISTINCT FROM OLD.allowed_channels OR
       NEW.operator_evidence IS DISTINCT FROM OLD.operator_evidence OR
       NEW.engine_evidence IS DISTINCT FROM OLD.engine_evidence OR
       NEW.browser_evidence IS DISTINCT FROM OLD.browser_evidence OR
       NEW.provider_evidence IS DISTINCT FROM OLD.provider_evidence OR
       NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Cannot mutate immutable gateway activation approval binding (id: %)', OLD.id;
    END IF;

    -- Finite expiry cannot be extended on an existing approval record; new approval record required
    IF NEW.approval_expires_at > OLD.approval_expires_at THEN
      RAISE EXCEPTION 'Cannot extend approval expiry on existing record %; new approval record required', OLD.id;
    END IF;

    NEW.updated_at := pg_catalog.clock_timestamp();
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_checkout_gateway_activation_immutability() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_checkout_gateway_activation_immutability() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.guard_checkout_gateway_activation_immutability() TO postgres;

CREATE TRIGGER trg_guard_checkout_gateway_activation_immutability
  BEFORE INSERT OR UPDATE OR DELETE ON public.checkout_gateway_activation
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_checkout_gateway_activation_immutability();

-- ------------------------------------------------------------------------------
-- 3. GATEWAY READINESS RPC (Service-only, SECURITY DEFINER)
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.get_checkout_gateway_readiness_v1()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_accounts jsonb := '[]'::jsonb;
  v_rec record;
  v_channels text[];
  v_known_channels text[] := ARRAY['BC','M2','VA','I1','B1','BT','A1','AG','NC','BR','S1','DM','BV','SP','NQ','SQ']::text[];
  t record;
  r record;
  f oid;
  role_name text;
BEGIN
  IF current_setting('role', true) IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role required';
  END IF;

  -- 1. Canonical backend presence, RLS/force, and zero direct mutation privileges on all 12 tables
  FOR t IN SELECT * FROM (VALUES
    ('course_modules'),
    ('course_module_lessons'),
    ('checkout_gateway_accounts'),
    ('checkout_intents'),
    ('checkout_intent_keys'),
    ('checkout_order_items'),
    ('payment_invoices'),
    ('module_access_grants'),
    ('checkout_bundle_grants'),
    ('checkout_settlement_events'),
    ('notification_outbox'),
    ('checkout_gateway_activation')
  ) AS rel(relname) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
      WHERE s.nspname = 'public'
        AND c.relname = t.relname
        AND c.relkind = 'r'
        AND c.relrowsecurity
        AND c.relforcerowsecurity
        AND pg_catalog.pg_get_userbyid(c.relowner) = 'postgres'
    ) THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;

    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF pg_catalog.has_table_privilege(role_name, 'public.' || t.relname, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
         pg_catalog.has_any_column_privilege(role_name, 'public.' || t.relname, 'INSERT,UPDATE,REFERENCES') OR
         (t.relname = 'checkout_gateway_activation' AND
           pg_catalog.has_any_column_privilege(role_name, 'public.' || t.relname, 'SELECT')) THEN
        RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
      END IF;
    END LOOP;
  END LOOP;

  -- 2. Safe lesson video_url column: SELECT denied to anon and authenticated
  IF pg_catalog.has_column_privilege('anon', 'public.course_module_lessons', 'video_url', 'SELECT') OR
     pg_catalog.has_column_privilege('authenticated', 'public.course_module_lessons', 'video_url', 'SELECT') THEN
    RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
  END IF;

  -- 3. Comprehensive procedure check: signatures, owners, search_path, single overload, and effective EXECUTE ACL
  FOR r IN SELECT * FROM (VALUES
    ('lock_checkout_buyer_v1', 'uuid', 'private'),
    ('compute_canonical_checkout_scope_v1', 'uuid,uuid,text,text,uuid,text,text,text,text[],bigint,text,text,text,text,jsonb', 'private'),
    ('assert_canonical_checkout_scope_v1', 'uuid', 'private'),
    ('duitku_invoice_binding_v1', 'uuid', 'private'),
    ('create_checkout_intent_v1', 'uuid,text,text,uuid[],text,text,text,uuid', 'buyer'),
    ('prepare_duitku_invoice_v1', 'uuid,text,text,uuid,timestamptz', 'service'),
    ('record_duitku_invoice_result_v1', 'uuid,jsonb,text,text,jsonb', 'service'),
    ('settle_duitku_invoice_v1', 'uuid,uuid,text,text,bigint,text,text,text,text,text', 'service'),
    ('cancel_checkout_intent_v1', 'uuid,text', 'authenticated_only'),
    ('get_checkout_gateway_readiness_v1', '', 'service'),
    ('guard_canonical_checkout_order_insert', '', 'private'),
    ('guard_canonical_checkout_order_update', '', 'private'),
    ('guard_canonical_checkout_order_delete', '', 'private'),
    ('guard_video_access_canonical_order', '', 'private'),
    ('guard_enrollments_canonical_order', '', 'private'),
    ('guard_course_module_lesson_publication', '', 'private'),
    ('guard_checkout_order_items_immutability', '', 'private'),
    ('guard_checkout_intents_immutability', '', 'private'),
    ('guard_checkout_intent_keys_immutability', '', 'private'),
    ('guard_payment_invoices_immutability', '', 'private'),
    ('guard_module_access_grants_integrity', '', 'private'),
    ('guard_checkout_settlement_events_immutability', '', 'private'),
    ('guard_checkout_gateway_accounts_immutability', '', 'private'),
    ('guard_checkout_gateway_activation_immutability', '', 'private')
  ) AS x(name, args, authority) LOOP
    f := pg_catalog.to_regprocedure('public.' || r.name || '(' || r.args || ')');
    IF f IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      WHERE p.oid = f
        AND pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
        AND p.proconfig = ARRAY['search_path=""']
        AND p.prosecdef = (r.name IN (
          'lock_checkout_buyer_v1','assert_canonical_checkout_scope_v1','duitku_invoice_binding_v1',
          'create_checkout_intent_v1','prepare_duitku_invoice_v1','record_duitku_invoice_result_v1',
          'settle_duitku_invoice_v1','cancel_checkout_intent_v1','get_checkout_gateway_readiness_v1',
          'guard_video_access_canonical_order','guard_enrollments_canonical_order'))
        AND p.prorettype = CASE
          WHEN r.name LIKE 'guard_%' THEN 'pg_catalog.trigger'::regtype
          WHEN r.name = 'lock_checkout_buyer_v1' THEN 'pg_catalog.void'::regtype
          WHEN r.name = 'compute_canonical_checkout_scope_v1' THEN 'pg_catalog.text'::regtype
          ELSE 'pg_catalog.jsonb'::regtype END
    ) OR (
      SELECT count(*) FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = r.name
    ) <> 1 THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;

    IF pg_catalog.has_function_privilege('anon', f, 'EXECUTE') OR
       pg_catalog.has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer', 'authenticated_only')) OR
       pg_catalog.has_function_privilege('service_role', f, 'EXECUTE') IS DISTINCT FROM (r.authority IN ('buyer', 'service')) OR
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_proc p,
         LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
         WHERE p.oid = f AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
       ) THEN
      RETURN jsonb_build_object('contract_version', 1, 'ready', false, 'supported_order_kinds', jsonb_build_array('modular'), 'accounts', '[]'::jsonb);
    END IF;
  END LOOP;

  -- 4. Eligible operator activation records joined with active gateway accounts
  FOR v_rec IN
    SELECT
      act.id AS activation_id,
      act.gateway_account_id,
      act.merchant_code,
      act.environment,
      act.allowed_channels AS act_channels,
      act.approval_expires_at,
      acc.allowed_channels AS acc_channels
    FROM public.checkout_gateway_activation act
    JOIN public.checkout_gateway_accounts acc ON acc.id = act.gateway_account_id
    WHERE act.enabled IS TRUE
      AND act.approval_expires_at > pg_catalog.clock_timestamp()
      AND pg_catalog.isfinite(act.approval_expires_at)
      AND pg_catalog.isfinite(act.created_at)
      AND length(pg_catalog.btrim(act.operator_evidence)) > 0
      AND length(pg_catalog.btrim(act.engine_evidence)) > 0
      AND length(pg_catalog.btrim(act.browser_evidence)) > 0
      AND length(pg_catalog.btrim(act.provider_evidence)) > 0
      AND acc.provider = 'duitku'
      AND acc.is_active IS TRUE
      AND acc.merchant_code = act.merchant_code
      AND acc.environment = act.environment
    ORDER BY act.created_at ASC, act.id ASC
  LOOP
    -- Ensure channels are non-empty, unique without duplicates, subset of known VA/QRIS codes, and allowed by the gateway account
    IF v_rec.act_channels IS NOT NULL AND cardinality(v_rec.act_channels) > 0
       AND cardinality(v_rec.act_channels) = (SELECT count(DISTINCT c) FROM unnest(v_rec.act_channels) c)
       AND v_rec.act_channels <@ v_known_channels
       AND v_rec.act_channels <@ v_rec.acc_channels THEN
      SELECT array_agg(DISTINCT c ORDER BY c)
      INTO v_channels
      FROM unnest(v_rec.act_channels) c;

      IF v_channels IS NOT NULL AND cardinality(v_channels) > 0 THEN
        v_accounts := v_accounts || jsonb_build_array(jsonb_build_object(
          'gateway_account_id', v_rec.gateway_account_id,
          'merchant_code', v_rec.merchant_code,
          'environment', v_rec.environment,
          'allowed_channels', to_jsonb(v_channels),
          'activation_id', v_rec.activation_id,
          'approval_expires_at', to_char(v_rec.approval_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        ));
      END IF;
    END IF;
  END LOOP;

  IF jsonb_array_length(v_accounts) = 0 THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'ready', false,
      'supported_order_kinds', jsonb_build_array('modular'),
      'accounts', '[]'::jsonb
    );
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'ready', true,
    'supported_order_kinds', jsonb_build_array('modular'),
    'accounts', v_accounts
  );
END;
$$;

ALTER FUNCTION public.get_checkout_gateway_readiness_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_checkout_gateway_readiness_v1() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_checkout_gateway_readiness_v1() TO service_role;

-- ------------------------------------------------------------------------------
-- 4. CANCEL CHECKOUT INTENT RPC (Authenticated Buyer or DB Admin, SECURITY DEFINER)
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.cancel_checkout_intent_v1(
  p_order_id uuid,
  p_expected_scope_hash text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_is_admin boolean;
  v_buyer_id uuid;
  o public.checkout_orders%ROWTYPE;
  i public.checkout_intents%ROWTYPE;
  v public.payment_invoices%ROWTYPE;
  v_invoice_exists boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_expected_scope_hash IS NULL OR p_expected_scope_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid cancellation parameters';
  END IF;

  -- Authority: Non-null authenticated session required unconditionally; no service_role bypass
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated user required';
  END IF;

  -- 1. Discover authorized buyer from order
  SELECT user_id INTO v_buyer_id FROM public.checkout_orders WHERE id = p_order_id;
  IF NOT FOUND OR v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Canonical order unavailable';
  END IF;

  -- Canonical admin check via public.users role = 'admin'
  SELECT (role = 'admin') INTO v_is_admin FROM public.users WHERE id = v_caller_id;

  IF v_caller_id IS DISTINCT FROM v_buyer_id AND NOT COALESCE(v_is_admin, false) THEN
    RAISE EXCEPTION 'Unauthorized to cancel this order';
  END IF;

  -- 2. Lock hierarchy: durable buyer -> order -> intent -> invoice
  PERFORM public.lock_checkout_buyer_v1(v_buyer_id);
  SELECT * INTO STRICT o FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;
  IF o.intent_id IS NULL THEN
    RAISE EXCEPTION 'Canonical order intent unavailable';
  END IF;
  SELECT * INTO STRICT i FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  SELECT * INTO v FROM public.payment_invoices WHERE order_id = p_order_id FOR UPDATE;
  v_invoice_exists := FOUND;

  -- 3. Scope hash validation
  PERFORM public.assert_canonical_checkout_scope_v1(p_order_id);
  IF p_expected_scope_hash IS DISTINCT FROM o.scope_hash OR p_expected_scope_hash IS DISTINCT FROM i.scope_hash THEN
    RAISE EXCEPTION 'Contradictory cancellation scope hash';
  END IF;

  -- 4. ANY existing invoice returns requires_review, cancelled=false, no mutations
  IF v_invoice_exists THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', v.id
    );
  END IF;

  -- 5. No-invoice idempotent replay check
  IF o.status = 'cancelled' AND i.status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', true,
      'outcome', 'cancelled',
      'replayed', true,
      'invoice_id', NULL
    );
  END IF;

  -- 6. Paid/needs_review cannot be cancelled
  IF o.status IN ('paid', 'needs_review', 'rejected', 'confirmed') OR i.status IN ('completed') THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  -- 7. No-invoice pending order cancellation
  IF o.status = 'pending' AND i.status = 'created' THEN
    UPDATE public.checkout_intents
    SET status = 'cancelled', updated_at = pg_catalog.clock_timestamp()
    WHERE id = i.id;

    UPDATE public.checkout_orders
    SET status = 'cancelled', updated_at = pg_catalog.clock_timestamp()
    WHERE id = o.id;

    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', true,
      'outcome', 'cancelled',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  -- 8. Fallback for expired or unhandled state
  IF o.status = 'expired' OR i.status = 'expired' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'order_id', o.id,
      'user_id', v_buyer_id,
      'intent_id', i.id,
      'scope_hash', o.scope_hash,
      'cancelled', false,
      'outcome', 'requires_review',
      'replayed', false,
      'invoice_id', NULL
    );
  END IF;

  RAISE EXCEPTION 'Contradictory persisted order/intent state (order: %, intent: %)', o.status, i.status;
END;
$$;

ALTER FUNCTION public.cancel_checkout_intent_v1(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cancel_checkout_intent_v1(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_checkout_intent_v1(uuid, text) TO authenticated;


-- [6/6] Task 3 Postconditions

-- ==============================================================================
-- Supabase Marketing Checkout Phase 3: Task 3.1 — Postconditions Verification
-- Target Project: qkvjkcakxwiwmevgrgku
-- PostgreSQL Version Target: PostgreSQL 17.6 (server_version_num = 170006)
--
-- Validates that all new Task 3 objects exist with exact signatures, owners,
-- search_path configuration, fail-closed permissions, and trigger attachments.
-- ==============================================================================

DO $$
DECLARE
  r record;
  f oid;
  role_name text;
BEGIN
  -- 1. Verify checkout_gateway_activation table footprint and RLS
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
    WHERE s.nspname = 'public'
      AND c.relname = 'checkout_gateway_activation'
      AND c.relkind = 'r'
      AND c.relrowsecurity
      AND c.relforcerowsecurity
      AND pg_catalog.pg_get_userbyid(c.relowner) = 'postgres'
  ) THEN
    RAISE EXCEPTION 'Table footprint/RLS mismatch: checkout_gateway_activation';
  END IF;

  -- 2. Verify zero table privileges on checkout_gateway_activation for client and service roles
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF pg_catalog.has_table_privilege(role_name, 'public.checkout_gateway_activation', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR
       pg_catalog.has_any_column_privilege(role_name, 'public.checkout_gateway_activation', 'SELECT,INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'Unexpected table privilege: %/checkout_gateway_activation', role_name;
    END IF;
  END LOOP;

  -- 3. Verify single-enabled partial unique index on checkout_gateway_activation
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_index x
    JOIN pg_catalog.pg_class c ON c.oid = x.indexrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'idx_checkout_gateway_activation_single_enabled'
      AND x.indisunique
  ) THEN
    RAISE EXCEPTION 'Single-enabled partial unique index absent on checkout_gateway_activation';
  END IF;

  -- 4. Verify function signatures, owners, search_path config, and exact EXECUTE privileges
  FOR r IN SELECT * FROM (VALUES
    ('get_checkout_gateway_readiness_v1', '', 'service'),
    ('cancel_checkout_intent_v1', 'uuid,text', 'authenticated_only'),
    ('guard_checkout_gateway_activation_immutability', '', 'private')
  ) AS x(name, args, authority) LOOP
    f := pg_catalog.to_regprocedure('public.' || r.name || '(' || r.args || ')');
    IF f IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_proc p
      WHERE p.oid = f
        AND pg_catalog.pg_get_userbyid(p.proowner) = 'postgres'
        AND p.proconfig = ARRAY['search_path=""']
        AND p.prosecdef = (r.authority <> 'private')
        AND p.prorettype = CASE WHEN r.authority = 'private'
          THEN 'pg_catalog.trigger'::regtype ELSE 'pg_catalog.jsonb'::regtype END
    ) OR (
      SELECT count(*) FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = r.name
    ) <> 1 THEN
      RAISE EXCEPTION 'Exact function signature/owner/config mismatch: %', r.name;
    END IF;

    IF pg_catalog.has_function_privilege('anon', f, 'EXECUTE') OR
       pg_catalog.has_function_privilege('authenticated', f, 'EXECUTE') IS DISTINCT FROM (r.authority = 'authenticated_only') OR
       pg_catalog.has_function_privilege('service_role', f, 'EXECUTE') IS DISTINCT FROM (r.authority = 'service') OR
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_proc p,
         LATERAL pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) a
         WHERE p.oid = f AND a.grantee = 0 AND a.privilege_type = 'EXECUTE'
       ) THEN
      RAISE EXCEPTION 'Effective EXECUTE/PUBLIC ACL mismatch: %', r.name;
    END IF;
  END LOOP;

  -- 5. Verify BEFORE ROW INSERT/UPDATE/DELETE guard (1+2+4+8+16=31)
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid = pg_catalog.to_regclass('public.checkout_gateway_activation')
      AND t.tgname = 'trg_guard_checkout_gateway_activation_immutability'
      AND t.tgfoid = pg_catalog.to_regprocedure('public.guard_checkout_gateway_activation_immutability()')
      AND t.tgenabled = 'O'
      AND t.tgtype = 31
  ) THEN
    RAISE EXCEPTION 'Trigger attachment/enabled/event mismatch: trg_guard_checkout_gateway_activation_immutability';
  END IF;

  -- 6. Verify core constraints on checkout_gateway_activation
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.checkout_gateway_activation'::regclass
      AND conname = 'checkout_gateway_activation_pkey'
  ) THEN
    RAISE EXCEPTION 'Primary key constraint absent on checkout_gateway_activation';
  END IF;
END $$;



-- ==============================================================================
-- STEP 7: Tambah kolom public.enrollments.tier + backfill baris legacy -> 'bootcamp'
-- (Dijalankan SETELAH Task 2+3 postconditions agar Preflight Gate 6e tetap lolos)
-- ==============================================================================
ALTER TABLE public.enrollments
  ADD COLUMN tier text NOT NULL DEFAULT 'bootcamp';

ALTER TABLE public.enrollments
  ADD CONSTRAINT enrollments_tier_check
  CHECK (tier IN ('expert', 'complete', 'bootcamp'));

UPDATE public.enrollments
SET tier = 'bootcamp'
WHERE tier IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = 'public.enrollments'::regclass
      AND a.attname = 'tier'
      AND NOT a.attisdropped
      AND a.attnotnull
  ) THEN
    RAISE EXCEPTION 'Postcondition FAILED: public.enrollments.tier tidak ditemukan atau nullable';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.enrollments'::regclass
      AND conname = 'enrollments_tier_check'
      AND convalidated
  ) THEN
    RAISE EXCEPTION 'Postcondition FAILED: enrollments_tier_check tidak aktif';
  END IF;

  IF pg_catalog.to_regprocedure('public.confirm_checkout_order(uuid,uuid,text,timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'Postcondition FAILED: public.confirm_checkout_order tidak ditemukan';
  END IF;
END $$;

COMMIT;
