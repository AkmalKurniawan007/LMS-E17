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
  v_expected_functions := '[{"schema":"auth","name":"role","arguments":"","result":"text","owner":"supabase_auth_admin","definer":false,"config":null,"acl":"{=X/supabase_auth_admin,supabase_auth_admin=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}","source_md5":"8a3e05459e07e0633d43c6fba2a2cdf4"},{"schema":"auth","name":"uid","arguments":"","result":"uuid","owner":"supabase_auth_admin","definer":false,"config":null,"acl":"{=X/supabase_auth_admin,supabase_auth_admin=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}","source_md5":"ea3b41bf29e2ad573067939329aa088e"},{"schema":"extensions","name":"digest","arguments":"bytea, text","result":"bytea","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X*/postgres,dashboard_user=X/postgres}","source_md5":"85b88685f74a398b1ff164ad33eeaaca"},{"schema":"extensions","name":"digest","arguments":"text, text","result":"bytea","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X*/postgres,dashboard_user=X/postgres}","source_md5":"95de9cf8798b911a1fe38c27bdb570de"},{"schema":"extensions","name":"uuid_generate_v4","arguments":"","result":"uuid","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X*/postgres,dashboard_user=X/postgres}","source_md5":"a3045e99488d2d755e53c33e5b0fb5d1"},{"schema":"pg_catalog","name":"gen_random_uuid","arguments":"","result":"uuid","owner":"supabase_admin","definer":false,"config":null,"acl":null,"source_md5":"69e5ed43254816bf6d614bf2f5d32363"},{"schema":"public","name":"app_is_admin","arguments":"","result":"boolean","owner":"postgres","definer":true,"config":["search_path=\"\""],"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"adedad8899b0277020c8cd5cdaf7486c"},{"schema":"public","name":"app_is_lms_member","arguments":"","result":"boolean","owner":"postgres","definer":true,"config":["search_path=public"],"acl":"{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"859119378b0d2c189628059552ed07ec"},{"schema":"public","name":"app_my_role","arguments":"","result":"user_role","owner":"postgres","definer":true,"config":["search_path=\"\""],"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"cc5a5a697ee8588d9e01fa07cd3df5c9"},{"schema":"public","name":"confirm_checkout_order","arguments":"p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone","result":"uuid","owner":"postgres","definer":true,"config":["search_path=public"],"acl":"{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"e6744d023ba75a7c9feee2f86367eb73"},{"schema":"public","name":"guard_users_role","arguments":"","result":"trigger","owner":"postgres","definer":true,"config":["search_path=public"],"acl":"{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"fa851ea39e54830a2edd4e9ff6658e8b"},{"schema":"public","name":"update_updated_at_column","arguments":"","result":"trigger","owner":"postgres","definer":false,"config":null,"acl":"{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}","source_md5":"9ec0f0d52b3f89310b9a927257695bdd"}]'::jsonb;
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
      ('users', 'e1a4d4412210c6e5136a2bac03598e0c'),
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
