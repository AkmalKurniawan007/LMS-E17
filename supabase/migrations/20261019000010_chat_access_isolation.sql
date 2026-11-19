-- PHASE 4C-3B LOCAL DRAFT ONLY. Do not execute without separate rollout approval.
-- Trusted chat read/send/room-list/participant SELECT isolation and canonical mentor contact directory.
-- Requires phase 3 and drafts 000005/000006/000007/000008/000009; not a rollout instruction.
-- Implements STABLE SECURITY DEFINER helper app_can_access_chat_room(uuid, boolean) with empty search_path.
-- Replaces chat_rooms SELECT, chat_participants SELECT/UPDATE, and messages SELECT/INSERT with authenticated isolation policies.
-- Revokes ordinary direct messages mutations, granting authenticated SELECT and whitelisted INSERT (room_id, sender_id, content).
-- Allows historical canonical enrollment chat read while restricting writes to active canonical students and current assigned mentors.
BEGIN;

DO $$
DECLARE
  v_policies text[];
  v_trigger record;
  v_col record;
BEGIN
  IF current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Draf ini memerlukan PostgreSQL 17+ (MAINTAIN).' USING ERRCODE = '55000';
  END IF;

  -- Migration executor must be a trusted superuser or bypassrls role
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Pembuat RPC/helper harus role migrasi tepercaya dengan BYPASSRLS.' USING ERRCODE = '55000';
  END IF;

  -- Evaluate expressions under a controlled pg_catalog search_path locally
  PERFORM set_config('search_path', 'pg_catalog', true);

  -- Verify all authoritative dependency tables and chat tables exist and have RLS enabled
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_rooms') AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_participants') AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.messages') AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments') AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.batch_mentors') AND relkind = 'r' AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel chat_rooms, chat_participants, messages, enrollments, dan batch_mentors harus ada dengan RLS aktif.' USING ERRCODE = '55000';
  END IF;

  -- Lock authority dependencies and chat tables NOWAIT before inspecting metadata
  LOCK TABLE public.batch_mentors, public.enrollments, public.chat_rooms, public.chat_participants, public.messages IN SHARE ROW EXCLUSIVE MODE NOWAIT;

  -- Verify enum chat_room_type labels exactly ('direct', 'group')
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum
    WHERE enumtypid = 'public.chat_room_type'::regtype
    HAVING array_agg(enumlabel::text ORDER BY enumsortorder) = ARRAY['direct', 'group']::text[]
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Enum chat_room_type tidak sesuai baseline (direct, group).' USING ERRCODE = '55000';
  END IF;

  -- Verify exact column set, data types, and nullability for chat_rooms (5 columns)
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.chat_rooms')
      AND attnum > 0 AND NOT attisdropped
    HAVING array_agg(attname::text ORDER BY attname::text) = ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]
      AND bool_and(
        CASE attname
          WHEN 'id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
          WHEN 'type' THEN atttypid = 'public.chat_room_type'::regtype AND attnotnull
          WHEN 'name' THEN atttypid = 'pg_catalog.text'::regtype AND NOT attnotnull
          WHEN 'batch_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull
          WHEN 'created_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
          ELSE false END
      )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom chat_rooms tidak sesuai baseline yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify exact column set, data types, and nullability for chat_participants (4 columns)
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.chat_participants')
      AND attnum > 0 AND NOT attisdropped
    HAVING array_agg(attname::text ORDER BY attname::text) = ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]
      AND bool_and(
        CASE attname
          WHEN 'room_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
          WHEN 'user_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
          WHEN 'joined_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
          WHEN 'last_read_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
          ELSE false END
      )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom chat_participants tidak sesuai baseline yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify exact column set, data types, and nullability for messages (5 columns matching baseline)
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.messages')
      AND attnum > 0 AND NOT attisdropped
    HAVING array_agg(attname::text ORDER BY attname::text) = ARRAY['content', 'created_at', 'id', 'room_id', 'sender_id']::text[]
      AND bool_and(
        CASE attname
          WHEN 'id' THEN atttypid = 'pg_catalog.uuid'::regtype AND attnotnull
          WHEN 'room_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull
          WHEN 'sender_id' THEN atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull
          WHEN 'content' THEN atttypid = 'pg_catalog.text'::regtype AND attnotnull
          WHEN 'created_at' THEN atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull
          ELSE false END
      )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom messages tidak sesuai baseline yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify Primary Key key columns on all three chat tables
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.chat_rooms')
      AND con.contype = 'p' AND con.conname = 'chat_rooms_pkey'
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['id']::text[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.chat_participants')
      AND con.contype = 'p' AND con.conname = 'chat_participants_pkey'
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['room_id', 'user_id']::text[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.messages')
      AND con.contype = 'p' AND con.conname = 'messages_pkey'
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['id']::text[]
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Primary key key columns chat_rooms, chat_participants, atau messages tidak sesuai baseline.' USING ERRCODE = '55000';
  END IF;

  -- Verify Foreign Key key mappings, delete cascade action ('c'), and validation on chat tables (5 total FKs)
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.chat_participants')
      AND con.conname = 'chat_participants_room_id_fkey'
      AND con.confrelid = to_regclass('public.chat_rooms')
      AND con.contype = 'f' AND con.confdeltype = 'c' AND con.convalidated
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['room_id']::text[]
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)
      ) = ARRAY['id']::text[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.chat_participants')
      AND con.conname = 'chat_participants_user_id_fkey'
      AND con.confrelid = to_regclass('public.users')
      AND con.contype = 'f' AND con.confdeltype = 'c' AND con.convalidated
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['user_id']::text[]
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)
      ) = ARRAY['id']::text[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.chat_rooms')
      AND con.conname = 'chat_rooms_batch_id_fkey'
      AND con.confrelid = to_regclass('public.batches')
      AND con.contype = 'f' AND con.confdeltype = 'c' AND con.convalidated
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['batch_id']::text[]
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)
      ) = ARRAY['id']::text[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.messages')
      AND con.conname = 'messages_room_id_fkey'
      AND con.confrelid = to_regclass('public.chat_rooms')
      AND con.contype = 'f' AND con.confdeltype = 'c' AND con.convalidated
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['room_id']::text[]
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)
      ) = ARRAY['id']::text[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = to_regclass('public.messages')
      AND con.conname = 'messages_sender_id_fkey'
      AND con.confrelid = to_regclass('public.users')
      AND con.contype = 'f' AND con.confdeltype = 'c' AND con.convalidated
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.conkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
      ) = ARRAY['sender_id']::text[]
      AND (
        SELECT array_agg(a.attname::text ORDER BY array_position(con.confkey, a.attnum))
        FROM pg_attribute a WHERE a.attrelid = con.confrelid AND a.attnum = ANY(con.confkey)
      ) = ARRAY['id']::text[]
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Foreign key mapping/confdeltype/validation tabel chat/messages tidak sesuai baseline.' USING ERRCODE = '55000';
  END IF;

  -- Verify expected default values on messages: id must default to builtin gen_random_uuid(), created_at to builtin now()
  -- Compare exact pg_catalog/unqualified names under controlled search_path; reject public-schema shadow functions
  IF NOT EXISTS (
    SELECT 1 FROM pg_attrdef ad
    JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
    WHERE ad.adrelid = to_regclass('public.messages')
      AND a.attname = 'id'
      AND regexp_replace(pg_get_expr(ad.adbin, ad.adrelid), '[[:space:]()]', '', 'g') IN ('gen_random_uuid', 'pg_catalog.gen_random_uuid')
      AND pg_get_expr(ad.adbin, ad.adrelid) NOT LIKE '%public.%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attrdef ad
    JOIN pg_attribute a ON a.attrelid = ad.adrelid AND a.attnum = ad.adnum
    WHERE ad.adrelid = to_regclass('public.messages')
      AND a.attname = 'created_at'
      AND regexp_replace(pg_get_expr(ad.adbin, ad.adrelid), '[[:space:]()]', '', 'g') IN ('now', 'pg_catalog.now')
      AND pg_get_expr(ad.adbin, ad.adrelid) NOT LIKE '%public.%'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Default kolom id atau created_at pada messages tidak sesuai baseline builtin pg_catalog (gen_random_uuid(), now()).' USING ERRCODE = '55000';
  END IF;

  -- Verify prerequisites from prior authoritative foundation phases (000003, 000005, 000006, 000007, 000008, 000009)
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.enrollments')
      AND attname = 'tier' AND NOT attisdropped AND atttypid = 'pg_catalog.text'::regtype
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Kolom tier pada enrollments (000006) belum ada.' USING ERRCODE = '55000';
  END IF;

  FOR v_trigger IN SELECT * FROM (VALUES
    ('public.users', 'guard_users_role_trg', 'public.guard_users_role()', 23, true),
    ('public.enrollments', 'guard_enrollment_mutation_trg', 'public.guard_enrollment_mutation()', 31, true),
    ('public.enrollments', 'guard_enrollment_tier_required_trg', 'public.guard_enrollment_tier_required()', 23, false),
    ('public.batch_mentors', 'guard_batch_mentor_mutation_trg', 'public.guard_batch_mentor_mutation()', 31, true),
    ('public.chat_participants', 'guard_chat_participant_immutable_identity_trg', 'public.guard_chat_participant_immutable_identity()', 19, false)
  ) AS required_guards(relname, trigger_name, signature, trigger_type, is_definer) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = to_regclass(v_trigger.relname) AND t.tgname = v_trigger.trigger_name
        AND t.tgtype = v_trigger.trigger_type AND t.tgenabled = 'O'
        AND p.oid = to_regprocedure(v_trigger.signature)
        AND p.prorettype = 'pg_catalog.trigger'::regtype AND p.prosecdef = v_trigger.is_definer
        AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
    ) THEN
      RAISE EXCEPTION 'PRECHECK GAGAL: Guard prasyarat % tidak sesuai metadata.', v_trigger.trigger_name USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- Verify exact trigger counts
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.batch_mentors') AND NOT tgisinternal) <> 1
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.enrollments') AND NOT tgisinternal) <> 2
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.chat_participants') AND NOT tgisinternal) <> 1
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.chat_rooms') AND NOT tgisinternal) <> 0
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.messages') AND NOT tgisinternal) <> 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ada trigger non-internal tambahan pada tabel chat atau otoritatif.' USING ERRCODE = '55000';
  END IF;

  -- Verify helper prerequisites
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_admin()')
      AND prosecdef AND prorettype = 'pg_catalog.bool'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_assigned_mentor(uuid)')
      AND prosecdef AND provolatile = 's' AND prorettype = 'pg_catalog.bool'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.get_or_create_direct_chat_room(uuid)')
      AND prosecdef AND provolatile = 'v' AND prorettype = 'pg_catalog.uuid'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper prasyarat 000003/000008/000009 tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- Exact validation of prior authority mutation policies on batch_mentors (commands/roles/permissive/expressions)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'batch_mentors';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Allow select for authenticated users', 'batch_mentors_admin_delete',
    'batch_mentors_admin_insert', 'batch_mentors_admin_update'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'batch_mentors'
    AND NOT (
      roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE'
      AND (
        (policyname = 'Allow select for authenticated users' AND cmd = 'SELECT' AND with_check IS NULL
          AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g') IN ('app_is_lms_member', 'public.app_is_lms_member'))
        OR (policyname = 'batch_mentors_admin_insert' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'batch_mentors_admin_update' AND cmd = 'UPDATE'
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin'
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'batch_mentors_admin_delete' AND cmd = 'DELETE' AND with_check IS NULL
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
      )
    )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy batch_mentors tidak sesuai fondasi 000007 (commands/roles/expressions).' USING ERRCODE = '55000';
  END IF;

  -- Exact validation of prior authority mutation policies on enrollments (commands/roles/permissive/expressions)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'enrollments';
  IF v_policies IS DISTINCT FROM ARRAY[
    'enrollments_admin_delete', 'enrollments_admin_insert',
    'enrollments_admin_update', 'enrollments_scoped_select'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'enrollments'
    AND NOT (
      roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE'
      AND (
        (policyname = 'enrollments_scoped_select' AND cmd = 'SELECT' AND with_check IS NULL
          AND replace(replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'),
            'public.app_is_admin', 'app_is_admin'), 'public.app_is_assigned_mentor', 'app_is_assigned_mentor')
            = 'auth.uidISNOTNULLANDuser_id=auth.uidORapp_is_adminORapp_is_assigned_mentorbatch_id')
        OR (policyname = 'enrollments_admin_insert' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'enrollments_admin_update' AND cmd = 'UPDATE'
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin'
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
        OR (policyname = 'enrollments_admin_delete' AND cmd = 'DELETE' AND with_check IS NULL
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.app_is_admin', 'app_is_admin') = 'auth.uidISNOTNULLANDapp_is_admin')
      )
    )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy enrollments tidak sesuai isolasi baca 000008 (commands/roles/expressions).' USING ERRCODE = '55000';
  END IF;

  -- Verify prior mutation privilege boundaries on enrollments and batch_mentors
  IF has_table_privilege('anon', 'public.batch_mentors', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.batch_mentors', 'INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.batch_mentors', 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.batch_mentors', 'REFERENCES')
    OR has_table_privilege('anon', 'public.enrollments', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('anon', 'public.enrollments', 'INSERT,UPDATE,REFERENCES')
    OR has_table_privilege('authenticated', 'public.enrollments', 'TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege('authenticated', 'public.enrollments', 'REFERENCES') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Fondasi mutasi enrollment/mentor mengalami drift privilege.' USING ERRCODE = '55000';
  END IF;

  -- Exact validation of accepted 000009 policy set on chat_rooms (commands/roles/permissive/expressions)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms';
  IF v_policies IS DISTINCT FROM ARRAY['Users can view rooms they are in']::text[]
     OR NOT EXISTS (
       SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
         AND policyname = 'Users can view rooms they are in' AND cmd = 'SELECT' AND roles = ARRAY['public']::name[]
         AND permissive = 'PERMISSIVE' AND with_check IS NULL
         AND replace(replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', ''), 'chat_participants.', '')
           = 'EXISTSSELECT1FROMchat_participantsWHEREroom_id=chat_rooms.idANDuser_id=auth.uid'
     ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy chat_rooms tidak sesuai accepted 000009.' USING ERRCODE = '55000';
  END IF;

  -- Exact validation of accepted 000009 policy set on chat_participants (commands/roles/permissive/expressions)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Users can view all participants',
    'chat_participants_update_own_last_read'
  ]::text[] OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'Users can view all participants' AND cmd = 'SELECT' AND roles = ARRAY['public']::name[]
      AND permissive = 'PERMISSIVE' AND with_check IS NULL
      AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g') = 'true'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'chat_participants_update_own_last_read' AND cmd = 'UPDATE' AND roles = ARRAY['authenticated']::name[]
      AND permissive = 'PERMISSIVE'
      AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULLANDuser_id=auth.uid'
      AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULLANDuser_id=auth.uid'
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy chat_participants tidak sesuai accepted 000009.' USING ERRCODE = '55000';
  END IF;

  -- Verify prior 000009 privilege boundaries on chat_rooms and chat_participants
  IF has_table_privilege('anon', 'public.chat_rooms', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_table_privilege('anon', 'public.chat_participants', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_table_privilege('authenticated', 'public.chat_rooms', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_table_privilege('authenticated', 'public.chat_participants', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_column_privilege('authenticated', 'public.chat_participants', 'room_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.chat_participants', 'user_id', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.chat_participants', 'joined_at', 'UPDATE')
     OR NOT has_column_privilege('authenticated', 'public.chat_participants', 'last_read_at', 'UPDATE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Privilege chat_rooms atau chat_participants tidak sesuai fondasi 000009.' USING ERRCODE = '55000';
  END IF;

  -- Exact validation of baseline policy set on messages:
  -- In baseline, exactly 2 policies exist, both with roles = ARRAY['public']::name[] (no TO clause)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Users can read messages in their rooms',
    'Users can send messages to their rooms'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages'
    AND NOT (
      permissive = 'PERMISSIVE' AND roles = ARRAY['public']::name[]
      AND (
        (policyname = 'Users can read messages in their rooms' AND cmd = 'SELECT' AND with_check IS NULL
          AND replace(replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', ''), 'chat_participants.', '')
            = 'EXISTSSELECT1FROMchat_participantsWHEREroom_id=messages.room_idANDuser_id=auth.uid')
        OR
        (policyname = 'Users can send messages to their rooms' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.', ''), 'chat_participants.', '')
            = 'sender_id=auth.uidANDEXISTSSELECT1FROMchat_participantsWHEREroom_id=messages.room_idANDuser_id=auth.uid')
      )
    )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy baseline messages tidak sesuai snapshot yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Refuse partial objects / replay
  IF to_regprocedure('public.app_can_access_chat_room(uuid,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper app_can_access_chat_room sudah ada; jangan overwrite/replay.' USING ERRCODE = '55000';
  END IF;

  -- Verify application SQL roles
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')) <> 3
    OR EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('anon', 'authenticated') AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: SQL role aplikasi tidak sesuai batasan RLS yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify browser roles do not own or inherit table owner role
  IF EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.chat_rooms'), to_regclass('public.chat_participants'),
      to_regclass('public.messages'), to_regclass('public.enrollments'), to_regclass('public.batch_mentors')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Role browser memiliki/mewarisi role owner tabel chat/authoritative dan dapat melewati RLS.' USING ERRCODE = '55000';
  END IF;
END $$;

-- 1. Helper function app_can_access_chat_room(p_room_id uuid, p_for_write boolean)
-- STABLE SECURITY DEFINER with empty search_path.
-- Internal identity via auth.uid(), raw table reads to prevent recursive RLS.
CREATE FUNCTION public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_caller_id uuid;
  v_room_type public.chat_room_type;
  v_batch_id uuid;
  v_part_count integer;
  v_other_id uuid;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL OR p_room_id IS NULL OR p_for_write IS NULL THEN
    RETURN false;
  END IF;

  -- Caller MUST be an existing participant in this room
  IF NOT EXISTS (
    SELECT 1 FROM public.chat_participants
    WHERE room_id = p_room_id AND user_id = v_caller_id
  ) THEN
    RETURN false;
  END IF;

  -- Look up room type and batch_id
  SELECT type, batch_id INTO v_room_type, v_batch_id
  FROM public.chat_rooms
  WHERE id = p_room_id;

  IF v_room_type IS NULL THEN
    RETURN false;
  END IF;

  -- Branch on room type
  IF v_room_type = 'direct' THEN
    -- Direct room MUST have EXACTLY 2 distinct participants
    SELECT count(DISTINCT user_id) INTO v_part_count
    FROM public.chat_participants
    WHERE room_id = p_room_id;

    IF v_part_count <> 2 THEN
      -- Deny malformed rooms (e.g. 1 or 3+ participants) without mutating or cleaning
      RETURN false;
    END IF;

    -- Identify the counterpart
    SELECT user_id INTO v_other_id
    FROM public.chat_participants
    WHERE room_id = p_room_id AND user_id <> v_caller_id
    LIMIT 1;

    IF v_other_id IS NULL OR v_other_id = v_caller_id THEN
      RETURN false;
    END IF;

    -- Check WRITE vs READ authority
    IF p_for_write THEN
      -- WRITE requires active enrollment ('aktif') with canonical tier
      -- Option 1 (peer-to-peer write): both caller and counterpart have active canonical enrollment in the same batch
      IF EXISTS (
        SELECT 1
        FROM public.enrollments e1
        JOIN public.enrollments e2 ON e2.batch_id = e1.batch_id
        WHERE e1.user_id = v_caller_id
          AND e1.status = 'aktif'
          AND e1.tier IN ('expert', 'complete', 'bootcamp')
          AND e2.user_id = v_other_id
          AND e2.status = 'aktif'
          AND e2.tier IN ('expert', 'complete', 'bootcamp')
      ) THEN
        RETURN true;
      END IF;

      -- Option 2 (student-to-mentor write): caller is active canonical student, counterpart is assigned mentor with users.role='mentor'
      IF EXISTS (
        SELECT 1
        FROM public.enrollments e
        JOIN public.batch_mentors bm ON bm.batch_id = e.batch_id
        JOIN public.users mu ON mu.id = bm.mentor_id
        WHERE e.user_id = v_caller_id
          AND e.status = 'aktif'
          AND e.tier IN ('expert', 'complete', 'bootcamp')
          AND bm.mentor_id = v_other_id
          AND mu.role = 'mentor'
      ) THEN
        RETURN true;
      END IF;

      -- Option 3 (mentor-to-student write): caller is assigned mentor with users.role='mentor', counterpart is active canonical student
      IF EXISTS (
        SELECT 1
        FROM public.batch_mentors bm
        JOIN public.users mu ON mu.id = bm.mentor_id
        JOIN public.enrollments e ON e.batch_id = bm.batch_id
        WHERE bm.mentor_id = v_caller_id
          AND mu.role = 'mentor'
          AND e.user_id = v_other_id
          AND e.status = 'aktif'
          AND e.tier IN ('expert', 'complete', 'bootcamp')
      ) THEN
        RETURN true;
      END IF;

      RETURN false;
    ELSE
      -- READ allows historical class authority: canonical tier enrollment even if inactive
      -- Option 1 (peer-to-peer read): both caller and counterpart have canonical enrollments in the same batch (any status)
      IF EXISTS (
        SELECT 1
        FROM public.enrollments e1
        JOIN public.enrollments e2 ON e2.batch_id = e1.batch_id
        WHERE e1.user_id = v_caller_id
          AND e1.tier IN ('expert', 'complete', 'bootcamp')
          AND e2.user_id = v_other_id
          AND e2.tier IN ('expert', 'complete', 'bootcamp')
      ) THEN
        RETURN true;
      END IF;

      -- Option 2 (student-to-mentor read): caller has canonical enrollment (any status), counterpart is CURRENT mentor assigned to same batch
      IF EXISTS (
        SELECT 1
        FROM public.enrollments e
        JOIN public.batch_mentors bm ON bm.batch_id = e.batch_id
        JOIN public.users mu ON mu.id = bm.mentor_id
        WHERE e.user_id = v_caller_id
          AND e.tier IN ('expert', 'complete', 'bootcamp')
          AND bm.mentor_id = v_other_id
          AND mu.role = 'mentor'
      ) THEN
        RETURN true;
      END IF;

      -- Option 3 (mentor-to-student read): caller is CURRENT mentor assigned to batch, counterpart has canonical enrollment (any status)
      IF EXISTS (
        SELECT 1
        FROM public.batch_mentors bm
        JOIN public.users mu ON mu.id = bm.mentor_id
        JOIN public.enrollments e ON e.batch_id = bm.batch_id
        WHERE bm.mentor_id = v_caller_id
          AND mu.role = 'mentor'
          AND e.user_id = v_other_id
          AND e.tier IN ('expert', 'complete', 'bootcamp')
      ) THEN
        RETURN true;
      END IF;

      RETURN false;
    END IF;

  ELSIF v_room_type = 'group' THEN
    -- Group room MUST have a non-null batch_id
    IF v_batch_id IS NULL THEN
      RETURN false;
    END IF;

    IF p_for_write THEN
      -- WRITE requires active canonical enrollment in THIS batch, OR current mentor assigned to THIS batch
      IF EXISTS (
        SELECT 1 FROM public.enrollments
        WHERE user_id = v_caller_id
          AND batch_id = v_batch_id
          AND status = 'aktif'
          AND tier IN ('expert', 'complete', 'bootcamp')
      ) THEN
        RETURN true;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.batch_mentors bm
        JOIN public.users mu ON mu.id = bm.mentor_id
        WHERE bm.batch_id = v_batch_id
          AND bm.mentor_id = v_caller_id
          AND mu.role = 'mentor'
      ) THEN
        RETURN true;
      END IF;

      RETURN false;
    ELSE
      -- READ requires canonical enrollment (any status) in THIS batch, OR current mentor assigned to THIS batch
      IF EXISTS (
        SELECT 1 FROM public.enrollments
        WHERE user_id = v_caller_id
          AND batch_id = v_batch_id
          AND tier IN ('expert', 'complete', 'bootcamp')
      ) THEN
        RETURN true;
      END IF;

      IF EXISTS (
        SELECT 1 FROM public.batch_mentors bm
        JOIN public.users mu ON mu.id = bm.mentor_id
        WHERE bm.batch_id = v_batch_id
          AND bm.mentor_id = v_caller_id
          AND mu.role = 'mentor'
      ) THEN
        RETURN true;
      END IF;

      RETURN false;
    END IF;

  ELSE
    RETURN false;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.app_can_access_chat_room(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_can_access_chat_room(uuid, boolean) TO authenticated, service_role;

-- 2. Drop legacy SELECT policies on chat_rooms and chat_participants
DROP POLICY "Users can view rooms they are in" ON public.chat_rooms;
DROP POLICY "Users can view all participants" ON public.chat_participants;

-- 3. Create hardened authenticated SELECT policies on chat_rooms and chat_participants
CREATE POLICY chat_rooms_authenticated_select ON public.chat_rooms
  FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(id, false));

CREATE POLICY chat_participants_authenticated_select ON public.chat_participants
  FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(room_id, false));

-- 4. Replace chat_participants UPDATE policy to also check helper(room_id, false)
DROP POLICY chat_participants_update_own_last_read ON public.chat_participants;

CREATE POLICY chat_participants_update_own_last_read ON public.chat_participants
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND user_id = auth.uid() AND public.app_can_access_chat_room(room_id, false))
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid() AND public.app_can_access_chat_room(room_id, false));

-- 5. Drop baseline policies on messages
DROP POLICY "Users can read messages in their rooms" ON public.messages;
DROP POLICY "Users can send messages to their rooms" ON public.messages;

-- 6. Create hardened authenticated policies on messages
CREATE POLICY messages_authenticated_select ON public.messages
  FOR SELECT TO authenticated
  USING (public.app_can_access_chat_room(room_id, false));

CREATE POLICY messages_authenticated_insert ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.app_can_access_chat_room(room_id, true)
    AND char_length(content) >= 1
    AND char_length(content) <= 10000
    AND btrim(content) <> ''::text
  );

-- 7. Privileges management on messages:
-- Revoke all table and column privileges from PUBLIC, anon, authenticated
REVOKE ALL ON TABLE public.messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.messages TO authenticated;
GRANT ALL ON TABLE public.messages TO service_role;

DO $$
DECLARE v_col record;
BEGIN
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.messages'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    EXECUTE format('REVOKE ALL (%I) ON TABLE public.messages FROM PUBLIC, anon, authenticated', v_col.attname);
  END LOOP;
END $$;

-- Grant INSERT ONLY on whitelisted columns to authenticated
GRANT INSERT (room_id, sender_id, content) ON TABLE public.messages TO authenticated;

-- 8. Strict fail-closed postchecks
DO $$
DECLARE
  v_policies text[];
  v_priv text;
  v_col record;
BEGIN
  -- anon has no table privileges on chat_rooms, chat_participants, or messages
  IF has_table_privilege('anon', 'public.chat_rooms', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_table_privilege('anon', 'public.chat_participants', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_table_privilege('anon', 'public.messages', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_function_privilege('anon', 'public.app_can_access_chat_room(uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses tabel/fungsi anon masih tersisa pada chat/messages.' USING ERRCODE = '55000';
  END IF;

  -- authenticated has table SELECT on messages, no mutation table privileges
  IF NOT has_table_privilege('authenticated', 'public.messages', 'SELECT')
     OR has_table_privilege('authenticated', 'public.messages', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses authenticated pada tabel messages tidak sesuai (harus SELECT saja).' USING ERRCODE = '55000';
  END IF;

  -- authenticated has table SELECT on chat_rooms, no mutation table privileges
  IF NOT has_table_privilege('authenticated', 'public.chat_rooms', 'SELECT')
     OR has_table_privilege('authenticated', 'public.chat_rooms', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses authenticated pada chat_rooms tidak sesuai (harus SELECT saja).' USING ERRCODE = '55000';
  END IF;

  -- authenticated has table SELECT on chat_participants, no table INSERT/UPDATE/DELETE
  IF NOT has_table_privilege('authenticated', 'public.chat_participants', 'SELECT')
     OR has_table_privilege('authenticated', 'public.chat_participants', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses authenticated pada tabel chat_participants tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- Verify effective column privileges for EVERY column on messages:
  -- Neither anon nor authenticated may have UPDATE or REFERENCES on ANY column; anon may not have SELECT or INSERT on ANY column.
  -- authenticated may ONLY have INSERT on room_id, sender_id, content; NOT on id or created_at.
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.messages'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    IF has_column_privilege('anon', 'public.messages', v_col.attname, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_column_privilege('authenticated', 'public.messages', v_col.attname, 'UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Kolom % pada messages memiliki hak anon atau UPDATE/REFERENCES.', v_col.attname USING ERRCODE = '55000';
    END IF;

    IF v_col.attname IN ('room_id', 'sender_id', 'content') THEN
      IF NOT has_column_privilege('authenticated', 'public.messages', v_col.attname, 'INSERT') THEN
        RAISE EXCEPTION 'POSTCHECK GAGAL: authenticated harus memiliki izin INSERT pada kolom %.', v_col.attname USING ERRCODE = '55000';
      END IF;
    ELSE
      IF has_column_privilege('authenticated', 'public.messages', v_col.attname, 'INSERT') THEN
        RAISE EXCEPTION 'POSTCHECK GAGAL: authenticated tidak boleh memiliki izin INSERT pada kolom %.', v_col.attname USING ERRCODE = '55000';
      END IF;
    END IF;
  END LOOP;

  -- Verify effective column privileges on chat_rooms:
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.chat_rooms'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    IF has_column_privilege('anon', 'public.chat_rooms', v_col.attname, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_column_privilege('authenticated', 'public.chat_rooms', v_col.attname, 'INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Kolom % pada chat_rooms memiliki hak mutasi/SELECT yang dilarang.', v_col.attname USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- Verify effective column privileges on chat_participants:
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.chat_participants'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    IF has_column_privilege('anon', 'public.chat_participants', v_col.attname, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_column_privilege('authenticated', 'public.chat_participants', v_col.attname, 'INSERT,REFERENCES') THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Kolom % pada chat_participants memiliki hak anon/INSERT/REFERENCES.', v_col.attname USING ERRCODE = '55000';
    END IF;

    IF v_col.attname = 'last_read_at' THEN
      IF NOT has_column_privilege('authenticated', 'public.chat_participants', v_col.attname, 'UPDATE') THEN
        RAISE EXCEPTION 'POSTCHECK GAGAL: authenticated harus memiliki izin UPDATE pada kolom last_read_at.', v_col.attname USING ERRCODE = '55000';
      END IF;
    ELSE
      IF has_column_privilege('authenticated', 'public.chat_participants', v_col.attname, 'UPDATE') THEN
        RAISE EXCEPTION 'POSTCHECK GAGAL: authenticated tidak boleh memiliki izin UPDATE pada kolom %.', v_col.attname USING ERRCODE = '55000';
      END IF;
    END IF;
  END LOOP;

  -- authenticated has EXECUTE on app_can_access_chat_room, anon effectively denied
  IF NOT has_function_privilege('authenticated', 'public.app_can_access_chat_room(uuid,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_can_access_chat_room(uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak EXECUTE pada app_can_access_chat_room tidak sesuai batasan.' USING ERRCODE = '55000';
  END IF;

  -- service_role has required privileges
  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('service_role', 'public.chat_rooms', v_priv)
       OR NOT has_table_privilege('service_role', 'public.chat_participants', v_priv)
       OR NOT has_table_privilege('service_role', 'public.messages', v_priv) THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: service_role kehilangan hak % pada tabel chat/messages.', v_priv USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', 'public.app_can_access_chat_room(uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: service_role kehilangan hak EXECUTE pada app_can_access_chat_room.' USING ERRCODE = '55000';
  END IF;

  -- Verify remaining policy sets:
  -- chat_rooms: exactly 1 policy (chat_rooms_authenticated_select with authenticated)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms';
  IF v_policies IS DISTINCT FROM ARRAY['chat_rooms_authenticated_select']::text[]
     OR NOT EXISTS (
       SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
         AND policyname = 'chat_rooms_authenticated_select' AND cmd = 'SELECT' AND roles = ARRAY['authenticated']::name[]
         AND permissive = 'PERMISSIVE' AND with_check IS NULL
         AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'app_can_access_chat_roomid,false'
     ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy chat_rooms setelah migrasi tidak sesuai (commands/roles/expressions).' USING ERRCODE = '55000';
  END IF;

  -- chat_participants: exactly 2 policies (chat_participants_authenticated_select, chat_participants_update_own_last_read)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants';
  IF v_policies IS DISTINCT FROM ARRAY[
    'chat_participants_authenticated_select',
    'chat_participants_update_own_last_read'
  ]::text[] OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'chat_participants_authenticated_select' AND cmd = 'SELECT' AND roles = ARRAY['authenticated']::name[]
      AND permissive = 'PERMISSIVE' AND with_check IS NULL
      AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'app_can_access_chat_roomroom_id,false'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'chat_participants_update_own_last_read' AND cmd = 'UPDATE' AND roles = ARRAY['authenticated']::name[]
      AND permissive = 'PERMISSIVE'
      AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULLANDuser_id=auth.uidANDapp_can_access_chat_roomroom_id,false'
      AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULLANDuser_id=auth.uidANDapp_can_access_chat_roomroom_id,false'
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy chat_participants setelah migrasi tidak sesuai (commands/roles/expressions).' USING ERRCODE = '55000';
  END IF;

  -- messages: exactly 2 policies (messages_authenticated_insert, messages_authenticated_select)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages';
  IF v_policies IS DISTINCT FROM ARRAY[
    'messages_authenticated_insert',
    'messages_authenticated_select'
  ]::text[] OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages'
      AND policyname = 'messages_authenticated_select' AND cmd = 'SELECT' AND roles = ARRAY['authenticated']::name[]
      AND permissive = 'PERMISSIVE' AND with_check IS NULL
      AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'app_can_access_chat_roomroom_id,false'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages'
      AND policyname = 'messages_authenticated_insert' AND cmd = 'INSERT' AND roles = ARRAY['authenticated']::name[]
      AND permissive = 'PERMISSIVE' AND qual IS NULL
      AND (
        SELECT string_agg(
          CASE
            WHEN token LIKE '''%''' THEN token
            ELSE replace(regexp_replace(token, '[[:space:]()]', '', 'g'), 'public.', '')
          END,
          '' ORDER BY ord
        )
        FROM regexp_matches(with_check, '(''(''''|[^''])*''|[^'']+)', 'g') WITH ORDINALITY AS t(m, ord)
        CROSS JOIN LATERAL (SELECT t.m[1] AS token) tok
      ) = $p$sender_id=auth.uidANDapp_can_access_chat_roomroom_id,trueANDchar_lengthcontent>=1ANDchar_lengthcontent<=10000ANDbtrimcontent<>''::text$p$
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy messages setelah migrasi tidak sesuai (commands/roles/expressions).' USING ERRCODE = '55000';
  END IF;

  -- Verify helper function definition metadata
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.app_can_access_chat_room(uuid,boolean)')
      AND p.prosecdef AND p.provolatile = 's'
      AND p.prorettype = 'pg_catalog.bool'::regtype
      AND l.lanname = 'plpgsql'
      AND (r.rolsuper OR r.rolbypassrls)
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Metadata helper app_can_access_chat_room tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- Verify triggers on messages and chat_rooms (0 non-internal) and chat_participants (1 immutable identity trigger)
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.messages') AND NOT tgisinternal) <> 0
     OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.chat_rooms') AND NOT tgisinternal) <> 0
     OR NOT EXISTS (
       SELECT 1 FROM pg_trigger t
       JOIN pg_proc p ON p.oid = t.tgfoid
       JOIN pg_language l ON l.oid = p.prolang
       WHERE t.tgrelid = to_regclass('public.chat_participants')
         AND t.tgname = 'guard_chat_participant_immutable_identity_trg'
         AND t.tgtype = 19 AND t.tgenabled = 'O'
         AND t.tgfoid = to_regprocedure('public.guard_chat_participant_immutable_identity()')
         AND p.oid = to_regprocedure('public.guard_chat_participant_immutable_identity()')
         AND p.prorettype = 'pg_catalog.trigger'::regtype
         AND NOT p.prosecdef AND l.lanname = 'plpgsql'
         AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
     ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Trigger pada tabel chat tidak sesuai setelah migrasi.' USING ERRCODE = '55000';
  END IF;
END $$;

COMMIT;
