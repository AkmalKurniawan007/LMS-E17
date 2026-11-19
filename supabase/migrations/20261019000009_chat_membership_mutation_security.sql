-- PHASE 4C-3A LOCAL DRAFT ONLY. Do not execute without separate rollout approval.
-- Trusted chat membership mutation foundation + compatible direct-room creation.
-- Requires phase 3 and drafts 000005/000006/000007/000008; not a rollout instruction.
-- Revokes ordinary direct room/participant mutations from browser roles.
-- Enforces own last_read_at update only on chat_participants with immutable identity guard.
-- Provides atomic, symmetric, class-contact-guarded SECURITY DEFINER RPC get_or_create_direct_chat_room.
-- Preserves legacy SELECT policies with public role scope; broad participant SELECT remains a documented residual.
BEGIN;

DO $$
DECLARE
  v_table text;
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

  -- Both chat tables and authoritative dependency tables must exist and have RLS enabled
  IF NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_rooms') AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_participants') AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.enrollments') AND relkind = 'r' AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.batch_mentors') AND relkind = 'r' AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Tabel chat_rooms, chat_participants, enrollments, dan batch_mentors harus ada dengan RLS aktif.' USING ERRCODE = '55000';
  END IF;

  -- Lock authority dependencies and chat tables NOWAIT before inspecting metadata
  LOCK TABLE public.batch_mentors, public.enrollments, public.chat_rooms, public.chat_participants IN SHARE ROW EXCLUSIVE MODE NOWAIT;

  -- Verify enum chat_room_type labels exactly ('direct', 'group')
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum
    WHERE enumtypid = 'public.chat_room_type'::regtype
    HAVING array_agg(enumlabel::text ORDER BY enumsortorder) = ARRAY['direct', 'group']::text[]
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Enum chat_room_type tidak sesuai baseline (direct, group).' USING ERRCODE = '55000';
  END IF;

  -- Verify exact column set, data types, and nullability for chat_rooms (5 columns matching baseline)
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

  -- Verify exact column set, data types, and nullability for chat_participants (4 columns matching baseline)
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

  -- Verify Primary Key key columns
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
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Primary key key columns chat_rooms atau chat_participants tidak sesuai baseline.' USING ERRCODE = '55000';
  END IF;

  -- Verify Foreign Key key mappings, delete cascade action ('c'), and validation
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
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Foreign key mapping/confdeltype/validation tabel chat tidak sesuai baseline.' USING ERRCODE = '55000';
  END IF;

  -- Verify prerequisites from prior authoritative foundation phases (000003, 000005, 000006, 000007, 000008)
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
    ('public.batch_mentors', 'guard_batch_mentor_mutation_trg', 'public.guard_batch_mentor_mutation()', 31, true)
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

  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.batch_mentors') AND NOT tgisinternal) <> 1
    OR (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.enrollments') AND NOT tgisinternal) <> 2 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ada trigger tambahan pada batch_mentors atau enrollments.' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_admin()')
      AND prosecdef AND prorettype = 'pg_catalog.bool'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc WHERE oid = to_regprocedure('public.app_is_assigned_mentor(uuid)')
      AND prosecdef AND provolatile = 's' AND prorettype = 'pg_catalog.bool'::regtype
      AND ('search_path=""' = ANY(proconfig) OR 'search_path=' = ANY(proconfig))
  ) OR NOT has_function_privilege('authenticated', 'public.app_is_admin()', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.app_is_assigned_mentor(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Helper admin/assigned mentor prasyarat tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- Exact validation of prior authority mutation policies on batch_mentors:
  -- Must have exactly 4 policies: Allow select for authenticated users, batch_mentors_admin_insert, batch_mentors_admin_update, batch_mentors_admin_delete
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

  -- Exact validation of prior authority mutation policies on enrollments:
  -- Must have exactly 4 policies: enrollments_admin_delete, enrollments_admin_insert, enrollments_admin_update, enrollments_scoped_select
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

  -- Refuse partial objects / replay
  IF to_regprocedure('public.get_or_create_direct_chat_room(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: RPC get_or_create_direct_chat_room sudah ada; jangan overwrite/replay.' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.guard_chat_participant_immutable_identity()') IS NOT NULL THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Trigger guard chat_participants sudah ada; jangan overwrite/replay.' USING ERRCODE = '55000';
  END IF;

  -- Verify baseline policy set on chat_rooms:
  -- In baseline, policies have NO "TO" clause, so roles = ARRAY['public']::name[]!
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Users can create rooms', 'Users can view rooms they are in'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
    AND NOT (
      permissive = 'PERMISSIVE' AND roles = ARRAY['public']::name[]
      AND (
        (policyname = 'Users can create rooms' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULL')
        OR
        (policyname = 'Users can view rooms they are in' AND cmd = 'SELECT' AND with_check IS NULL
          AND replace(replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', ''), 'chat_participants.', '') = 'EXISTSSELECT1FROMchat_participantsWHEREroom_id=chat_rooms.idANDuser_id=auth.uid')
      )
    )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy baseline chat_rooms tidak sesuai snapshot yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify baseline policy set on chat_participants:
  -- In baseline, policies have NO "TO" clause, so roles = ARRAY['public']::name[]!
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Users can add themselves to rooms (via server)',
    'Users can update their own last_read_at',
    'Users can view all participants'
  ]::text[] OR EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
    AND NOT (
      permissive = 'PERMISSIVE' AND roles = ARRAY['public']::name[]
      AND (
        (policyname = 'Users can add themselves to rooms (via server)' AND cmd = 'INSERT' AND qual IS NULL
          AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULL')
        OR
        (policyname = 'Users can update their own last_read_at' AND cmd = 'UPDATE' AND with_check IS NULL
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'user_id=auth.uid')
        OR
        (policyname = 'Users can view all participants' AND cmd = 'SELECT' AND with_check IS NULL
          AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'true')
      )
    )
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Policy baseline chat_participants tidak sesuai snapshot yang direview.' USING ERRCODE = '55000';
  END IF;

  -- Verify no non-internal triggers exist on chat_rooms or chat_participants
  IF (SELECT count(*) FROM pg_trigger WHERE tgrelid IN (to_regclass('public.chat_rooms'), to_regclass('public.chat_participants')) AND NOT tgisinternal) <> 0 THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Ada trigger non-internal pada tabel chat yang belum direview.' USING ERRCODE = '55000';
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
      to_regclass('public.enrollments'), to_regclass('public.batch_mentors')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'PRECHECK GAGAL: Role browser memiliki/mewarisi role owner tabel chat/authoritative dan dapat melewati RLS.' USING ERRCODE = '55000';
  END IF;
END $$;

-- 1. Drop loose INSERT policies and unconstrained UPDATE policy
DROP POLICY "Users can create rooms" ON public.chat_rooms;
DROP POLICY "Users can add themselves to rooms (via server)" ON public.chat_participants;
DROP POLICY "Users can update their own last_read_at" ON public.chat_participants;

-- 2. Create hardened UPDATE policy for chat_participants: authenticated only, with matching WITH CHECK
CREATE POLICY chat_participants_update_own_last_read ON public.chat_participants
  FOR UPDATE TO authenticated
  USING (auth.uid() IS NOT NULL AND user_id = auth.uid())
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());

-- 3. Create immutable identity trigger for chat_participants (invoker, room_id, user_id, joined_at cannot be mutated)
CREATE FUNCTION public.guard_chat_participant_immutable_identity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.room_id IS DISTINCT FROM OLD.room_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.joined_at IS DISTINCT FROM OLD.joined_at THEN
    RAISE EXCEPTION 'Kolom identitas chat_participants tidak boleh diubah' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_chat_participant_immutable_identity() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_chat_participant_immutable_identity_trg
  BEFORE UPDATE ON public.chat_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_chat_participant_immutable_identity();

-- 4. Table grant adjustments:
-- chat_rooms: authenticated only gets SELECT. Direct mutations revoked. service_role keeps maintenance.
REVOKE ALL ON TABLE public.chat_rooms FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.chat_rooms TO authenticated;
GRANT ALL ON TABLE public.chat_rooms TO service_role;

-- chat_participants: authenticated gets SELECT on table. Table UPDATE revoked. service_role keeps maintenance.
REVOKE ALL ON TABLE public.chat_participants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.chat_participants TO authenticated;
GRANT ALL ON TABLE public.chat_participants TO service_role;

-- 5. Revoke ALL column privileges from PUBLIC, anon, AND authenticated on both tables
DO $$
DECLARE v_col record;
BEGIN
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.chat_rooms'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    EXECUTE format('REVOKE ALL (%I) ON TABLE public.chat_rooms FROM PUBLIC, anon, authenticated', v_col.attname);
  END LOOP;
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.chat_participants'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    EXECUTE format('REVOKE ALL (%I) ON TABLE public.chat_participants FROM PUBLIC, anon, authenticated', v_col.attname);
  END LOOP;
END $$;

-- 6. Grant ONLY authenticated UPDATE on last_read_at
GRANT UPDATE (last_read_at) ON TABLE public.chat_participants TO authenticated;

-- 7. Guarded SECURITY DEFINER RPC for getting or creating direct room
CREATE FUNCTION public.get_or_create_direct_chat_room(p_counterpart_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_caller_id uuid;
  v_user_min uuid;
  v_user_max uuid;
  v_room_id uuid;
  v_is_eligible boolean := false;
BEGIN
  v_caller_id := auth.uid();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: pemanggil tidak terautentikasi' USING ERRCODE = '42501';
  END IF;

  IF p_counterpart_id IS NULL OR p_counterpart_id = v_caller_id THEN
    RAISE EXCEPTION 'Target chat tidak valid' USING ERRCODE = '22023';
  END IF;

  -- Verify both profiles exist
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_caller_id)
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_counterpart_id) THEN
    RAISE EXCEPTION 'Profil pengguna tidak ditemukan' USING ERRCODE = 'P0002';
  END IF;

  -- Serialize concurrent creations for this ordered pair BEFORE evaluating eligibility
  v_user_min := LEAST(v_caller_id, p_counterpart_id);
  v_user_max := GREATEST(v_caller_id, p_counterpart_id);
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(v_user_min::text),
    pg_catalog.hashtext(v_user_max::text)
  );

  -- Authoritative contact eligibility check under the lock:
  -- Option 1 (peer-to-peer): Both caller and counterpart have active enrollments with canonical tiers in the same batch
  SELECT EXISTS (
    SELECT 1
    FROM public.enrollments e1
    JOIN public.enrollments e2 ON e2.batch_id = e1.batch_id
    WHERE e1.user_id = v_caller_id
      AND e1.status = 'aktif'
      AND e1.tier IN ('expert', 'complete', 'bootcamp')
      AND e2.user_id = p_counterpart_id
      AND e2.status = 'aktif'
      AND e2.tier IN ('expert', 'complete', 'bootcamp')
  ) INTO v_is_eligible;

  -- Option 2 (student-to-mentor): Caller is active student with canonical tier, counterpart is assigned mentor with role='mentor'
  IF NOT v_is_eligible THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.enrollments e
      JOIN public.batch_mentors bm ON bm.batch_id = e.batch_id
      JOIN public.users mu ON mu.id = bm.mentor_id
      WHERE e.user_id = v_caller_id
        AND e.status = 'aktif'
        AND e.tier IN ('expert', 'complete', 'bootcamp')
        AND bm.mentor_id = p_counterpart_id
        AND mu.role = 'mentor'
    ) INTO v_is_eligible;
  END IF;

  -- Option 3 (mentor-to-student): Caller is assigned mentor with role='mentor', counterpart is active student with canonical tier
  IF NOT v_is_eligible THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.batch_mentors bm
      JOIN public.users mu ON mu.id = bm.mentor_id
      JOIN public.enrollments e ON e.batch_id = bm.batch_id
      WHERE bm.mentor_id = v_caller_id
        AND mu.role = 'mentor'
        AND e.user_id = p_counterpart_id
        AND e.status = 'aktif'
        AND e.tier IN ('expert', 'complete', 'bootcamp')
    ) INTO v_is_eligible;
  END IF;

  IF NOT v_is_eligible THEN
    RAISE EXCEPTION 'Akses ditolak: pengguna tidak memenuhi syarat kontak kelas' USING ERRCODE = '42501';
  END IF;

  -- Recheck for existing direct room with EXACTLY these two participants
  SELECT cp.room_id INTO v_room_id
  FROM public.chat_participants cp
  JOIN public.chat_rooms cr ON cr.id = cp.room_id
  WHERE cr.type = 'direct'
  GROUP BY cp.room_id
  HAVING count(*) = 2
     AND bool_and(cp.user_id IN (v_caller_id, p_counterpart_id))
  ORDER BY min(cr.created_at) ASC, cp.room_id ASC
  LIMIT 1;

  IF v_room_id IS NOT NULL THEN
    RETURN v_room_id;
  END IF;

  -- Atomic direct room creation
  v_room_id := pg_catalog.gen_random_uuid();

  INSERT INTO public.chat_rooms (id, type, name, batch_id, created_at)
  VALUES (v_room_id, 'direct', NULL, NULL, pg_catalog.now());

  INSERT INTO public.chat_participants (room_id, user_id, joined_at, last_read_at)
  VALUES
    (v_room_id, v_caller_id, pg_catalog.now(), pg_catalog.now()),
    (v_room_id, p_counterpart_id, pg_catalog.now(), pg_catalog.now());

  RETURN v_room_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_or_create_direct_chat_room(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_chat_room(uuid) TO authenticated, service_role;

-- 8. Strict fail-closed postchecks
DO $$
DECLARE
  v_policies text[];
  v_priv text;
  v_col record;
BEGIN
  -- anon has no table privileges on chat_rooms or chat_participants
  IF has_table_privilege('anon', 'public.chat_rooms', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_table_privilege('anon', 'public.chat_participants', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR has_function_privilege('anon', 'public.get_or_create_direct_chat_room(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.guard_chat_participant_immutable_identity()', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses tabel/fungsi anon masih tersisa pada chat.' USING ERRCODE = '55000';
  END IF;

  -- authenticated has table SELECT on chat_rooms, no mutation table privileges
  IF NOT has_table_privilege('authenticated', 'public.chat_rooms', 'SELECT')
     OR has_table_privilege('authenticated', 'public.chat_rooms', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses authenticated pada chat_rooms tidak sesuai (harus SELECT saja).' USING ERRCODE = '55000';
  END IF;

  -- authenticated has table SELECT on chat_participants, no table INSERT/UPDATE/DELETE/etc
  IF NOT has_table_privilege('authenticated', 'public.chat_participants', 'SELECT')
     OR has_table_privilege('authenticated', 'public.chat_participants', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak akses authenticated pada tabel chat_participants tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- Verify effective column privileges for EVERY column on chat_rooms:
  -- Neither anon nor authenticated may have INSERT, UPDATE, or REFERENCES on ANY column; anon may not have SELECT on ANY column.
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.chat_rooms'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    IF has_column_privilege('anon', 'public.chat_rooms', v_col.attname, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_column_privilege('authenticated', 'public.chat_rooms', v_col.attname, 'INSERT,UPDATE,REFERENCES') THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Kolom % pada chat_rooms memiliki hak mutasi/SELECT yang dilarang.', v_col.attname USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- Verify effective column privileges for EVERY column on chat_participants:
  -- Neither anon nor authenticated may have INSERT or REFERENCES; anon may not have SELECT or UPDATE.
  -- authenticated may ONLY have UPDATE on last_read_at, NOT on room_id, user_id, joined_at.
  FOR v_col IN SELECT attname FROM pg_attribute WHERE attrelid = 'public.chat_participants'::regclass AND attnum > 0 AND NOT attisdropped LOOP
    IF has_column_privilege('anon', 'public.chat_participants', v_col.attname, 'SELECT,INSERT,UPDATE,REFERENCES')
       OR has_column_privilege('authenticated', 'public.chat_participants', v_col.attname, 'INSERT,REFERENCES') THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: Kolom % pada chat_participants memiliki hak anon/INSERT/REFERENCES.', v_col.attname USING ERRCODE = '55000';
    END IF;

    IF v_col.attname = 'last_read_at' THEN
      IF NOT has_column_privilege('authenticated', 'public.chat_participants', v_col.attname, 'UPDATE') THEN
        RAISE EXCEPTION 'POSTCHECK GAGAL: authenticated harus memiliki izin UPDATE pada kolom last_read_at.' USING ERRCODE = '55000';
      END IF;
    ELSE
      IF has_column_privilege('authenticated', 'public.chat_participants', v_col.attname, 'UPDATE') THEN
        RAISE EXCEPTION 'POSTCHECK GAGAL: authenticated tidak boleh memiliki izin UPDATE pada kolom %.', v_col.attname USING ERRCODE = '55000';
      END IF;
    END IF;
  END LOOP;

  -- authenticated has EXECUTE on get_or_create_direct_chat_room, NOT on trigger function
  IF NOT has_function_privilege('authenticated', 'public.get_or_create_direct_chat_room(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.guard_chat_participant_immutable_identity()', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Hak EXECUTE authenticated pada fungsi chat tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- service_role has required privileges
  FOREACH v_priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
    IF NOT has_table_privilege('service_role', 'public.chat_rooms', v_priv)
       OR NOT has_table_privilege('service_role', 'public.chat_participants', v_priv) THEN
      RAISE EXCEPTION 'POSTCHECK GAGAL: service_role kehilangan hak % pada tabel chat.', v_priv USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', 'public.get_or_create_direct_chat_room(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: service_role kehilangan hak EXECUTE pada get_or_create_direct_chat_room.' USING ERRCODE = '55000';
  END IF;

  -- Verify remaining policy sets:
  -- chat_rooms: exactly 1 policy (retained baseline SELECT with roles = ARRAY['public']::name[])
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms';
  IF v_policies IS DISTINCT FROM ARRAY['Users can view rooms they are in']::text[]
     OR NOT EXISTS (
       SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
         AND policyname = 'Users can view rooms they are in' AND cmd = 'SELECT' AND roles = ARRAY['public']::name[]
     ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy chat_rooms setelah migrasi tidak sesuai (harus 1 SELECT policy public).' USING ERRCODE = '55000';
  END IF;

  -- chat_participants: exactly 2 policies (retained baseline SELECT with public, new UPDATE with authenticated)
  SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_policies
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants';
  IF v_policies IS DISTINCT FROM ARRAY[
    'Users can view all participants',
    'chat_participants_update_own_last_read'
  ]::text[] OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'Users can view all participants' AND cmd = 'SELECT' AND roles = ARRAY['public']::name[]
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'chat_participants_update_own_last_read' AND cmd = 'UPDATE' AND roles = ARRAY['authenticated']::name[]
  ) THEN
    RAISE EXCEPTION 'POSTCHECK GAGAL: Policy chat_participants setelah migrasi tidak sesuai.' USING ERRCODE = '55000';
  END IF;

  -- Verify trigger on chat_participants with explicit binding to guard_chat_participant_immutable_identity
  IF NOT EXISTS (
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
    RAISE EXCEPTION 'POSTCHECK GAGAL: Trigger guard_chat_participant_immutable_identity_trg tidak aktif/sesuai.' USING ERRCODE = '55000';
  END IF;
END $$;

COMMIT;
