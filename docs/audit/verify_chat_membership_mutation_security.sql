-- LOCAL DRAFT, READ-ONLY PostgreSQL 17+: one statement, 15 target metadata checks.
-- NOT run now; no SQL/RLS/JWT/browser runtime execution performed.
WITH checks(metric_name, passed) AS (
  SELECT 'chat_rooms_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_rooms') AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'chat_participants_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_participants') AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'chat_rooms_exact_policy_set', (
    SELECT count(*) = 1 AND bool_and(
      roles = ARRAY['public']::name[] AND permissive = 'PERMISSIVE'
      AND cmd = 'SELECT' AND policyname = 'Users can view rooms they are in'
    ) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
  )
  UNION ALL
  SELECT 'chat_rooms_view_policy_expression', (
    SELECT count(*) = 1 AND bool_and(
      with_check IS NULL
      AND replace(replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', ''), 'chat_participants.', '')
        = 'EXISTSSELECT1FROMchat_participantsWHEREroom_id=chat_rooms.idANDuser_id=auth.uid'
    ) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
      AND policyname = 'Users can view rooms they are in'
  )
  UNION ALL
  SELECT 'chat_participants_exact_policy_set', (
    SELECT count(*) = 2 AND bool_and(
      permissive = 'PERMISSIVE' AND (
        (policyname = 'Users can view all participants' AND cmd = 'SELECT' AND roles = ARRAY['public']::name[]
          AND with_check IS NULL AND regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g') = 'true')
        OR (policyname = 'chat_participants_update_own_last_read' AND cmd = 'UPDATE' AND roles = ARRAY['authenticated']::name[])
      )
    ) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
  )
  UNION ALL
  SELECT 'chat_participants_update_policy_expression', (
    SELECT count(*) = 1 AND bool_and(
      replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULLANDuser_id=auth.uid'
      AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.', '') = 'auth.uidISNOTNULLANDuser_id=auth.uid'
    ) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'chat_participants_update_own_last_read'
  )
  UNION ALL
  SELECT 'rpc_get_or_create_direct_chat_room_definition', EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.get_or_create_direct_chat_room(uuid)')
      AND p.prosecdef AND p.provolatile = 'v'
      AND p.prorettype = 'pg_catalog.uuid'::regtype
      AND l.lanname = 'plpgsql'
      AND (r.rolsuper OR r.rolbypassrls)
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  )
  UNION ALL
  SELECT 'rpc_acl_authenticated_and_service_not_anon', EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles a ON a.rolname = 'anon'
    JOIN pg_roles u ON u.rolname = 'authenticated'
    JOIN pg_roles s ON s.rolname = 'service_role'
    WHERE p.oid = to_regprocedure('public.get_or_create_direct_chat_room(uuid)')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
      AND has_function_privilege(u.oid, p.oid, 'EXECUTE')
      AND has_function_privilege(s.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  SELECT 'immutable_identity_trigger_active', (
    SELECT count(*) = 1 AND bool_and(
      t.tgname = 'guard_chat_participant_immutable_identity_trg'
      AND t.tgtype = 19 AND t.tgenabled = 'O'
      AND t.tgfoid = to_regprocedure('public.guard_chat_participant_immutable_identity()')
      AND p.oid = to_regprocedure('public.guard_chat_participant_immutable_identity()')
      AND p.prorettype = 'pg_catalog.trigger'::regtype
      AND NOT p.prosecdef AND l.lanname = 'plpgsql'
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
      AND NOT has_function_privilege(u.oid, p.oid, 'EXECUTE')
    )
    FROM pg_trigger t
    JOIN pg_proc p ON p.oid = t.tgfoid
    JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_roles a ON a.rolname = 'anon'
    JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE t.tgrelid = to_regclass('public.chat_participants')
      AND NOT t.tgisinternal
  )
  UNION ALL
  SELECT 'anon_chat_rooms_privileges_revoked', (
    SELECT count(*) = 5
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]
      AND bool_and(
        NOT has_table_privilege(a_role.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(a_role.oid, c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES')
      )
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles a_role ON a_role.rolname = 'anon'
    WHERE c.oid = to_regclass('public.chat_rooms')
  )
  UNION ALL
  SELECT 'anon_chat_participants_privileges_revoked', (
    SELECT count(*) = 4
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]
      AND bool_and(
        NOT has_table_privilege(a_role.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(a_role.oid, c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES')
      )
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles a_role ON a_role.rolname = 'anon'
    WHERE c.oid = to_regclass('public.chat_participants')
  )
  UNION ALL
  SELECT 'authenticated_chat_rooms_select_only', (
    SELECT count(*) = 5
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]
      AND bool_and(
        has_table_privilege(u.oid, c.oid, 'SELECT')
        AND NOT has_table_privilege(u.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(u.oid, c.oid, a.attnum, 'INSERT,UPDATE,REFERENCES')
      )
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.chat_rooms')
  )
  UNION ALL
  SELECT 'authenticated_chat_participants_select_and_last_read_only', (
    SELECT count(*) = 4
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]
      AND bool_and(
        has_table_privilege(u.oid, c.oid, 'SELECT')
        AND NOT has_table_privilege(u.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(u.oid, c.oid, a.attnum, 'INSERT,REFERENCES')
        AND CASE
          WHEN a.attname = 'last_read_at' THEN has_column_privilege(u.oid, c.oid, a.attnum, 'UPDATE')
          ELSE NOT has_column_privilege(u.oid, c.oid, a.attnum, 'UPDATE')
        END
      )
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.chat_participants')
  )
  UNION ALL
  SELECT 'service_role_chat_privileges_preserved', (
    SELECT count(*) = 2 AND bool_and(
      has_table_privilege(s.oid, c.oid, 'SELECT')
      AND has_table_privilege(s.oid, c.oid, 'INSERT')
      AND has_table_privilege(s.oid, c.oid, 'UPDATE')
      AND has_table_privilege(s.oid, c.oid, 'DELETE')
    ) FROM pg_class c
    JOIN pg_roles s ON s.rolname = 'service_role'
    WHERE c.oid IN (to_regclass('public.chat_rooms'), to_regclass('public.chat_participants'))
  )
  UNION ALL
  SELECT 'browser_roles_not_rls_bypass', (
    SELECT count(*) = 2 AND bool_and(NOT rolsuper AND NOT rolbypassrls)
    FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_roles r
    JOIN pg_class c ON c.oid IN (
      to_regclass('public.chat_rooms'), to_regclass('public.chat_participants'),
      to_regclass('public.enrollments'), to_regclass('public.batch_mentors')
    )
    WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
  )
)
SELECT '4C-3A'::text AS phase, metric_name, true AS expected_value, COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
