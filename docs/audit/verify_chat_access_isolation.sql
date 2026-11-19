-- LOCAL DRAFT, READ-ONLY PostgreSQL 17+: one statement, 22 target metadata checks.
-- NOT run now; no SQL/RLS/JWT/browser runtime execution performed.
WITH checks(metric_name, passed) AS (
  SELECT 'messages_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.messages') AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'chat_rooms_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_rooms') AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'chat_participants_rls_enabled', EXISTS (
    SELECT 1 FROM pg_class WHERE oid = to_regclass('public.chat_participants') AND relkind = 'r' AND relrowsecurity
  )
  UNION ALL
  SELECT 'messages_exact_policy_set', (
    SELECT count(*) = 2 AND bool_and(COALESCE(
      roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE'
      AND (
        (policyname = 'messages_authenticated_select' AND cmd = 'SELECT')
        OR (policyname = 'messages_authenticated_insert' AND cmd = 'INSERT')
      ),
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages'
  )
  UNION ALL
  SELECT 'messages_select_policy_expression', (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      with_check IS NULL
      AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '')
        = 'app_can_access_chat_roomroom_id,false',
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages'
      AND policyname = 'messages_authenticated_select'
  )
  UNION ALL
  SELECT 'messages_insert_policy_expression', (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      qual IS NULL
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
      ) = $expr$sender_id=auth.uidANDapp_can_access_chat_roomroom_id,trueANDchar_lengthcontent>=1ANDchar_lengthcontent<=10000ANDbtrimcontent<>''::text$expr$,
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'messages'
      AND policyname = 'messages_authenticated_insert'
  )
  UNION ALL
  SELECT 'chat_rooms_exact_policy_set', (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE'
      AND cmd = 'SELECT' AND policyname = 'chat_rooms_authenticated_select',
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
  )
  UNION ALL
  SELECT 'chat_rooms_select_policy_expression', (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      with_check IS NULL
      AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '')
        = 'app_can_access_chat_roomid,false',
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_rooms'
      AND policyname = 'chat_rooms_authenticated_select'
  )
  UNION ALL
  SELECT 'chat_participants_exact_policy_set', (
    SELECT count(*) = 2 AND bool_and(COALESCE(
      permissive = 'PERMISSIVE' AND roles = ARRAY['authenticated']::name[]
      AND (
        (policyname = 'chat_participants_authenticated_select' AND cmd = 'SELECT')
        OR (policyname = 'chat_participants_update_own_last_read' AND cmd = 'UPDATE')
      ),
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
  )
  UNION ALL
  SELECT 'chat_participants_select_policy_expression', (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      with_check IS NULL
      AND replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '')
        = 'app_can_access_chat_roomroom_id,false',
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'chat_participants_authenticated_select'
  )
  UNION ALL
  SELECT 'chat_participants_update_policy_expression', (
    SELECT count(*) = 1 AND bool_and(COALESCE(
      replace(regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g'), 'public.', '')
        = 'auth.uidISNOTNULLANDuser_id=auth.uidANDapp_can_access_chat_roomroom_id,false'
      AND replace(regexp_replace(COALESCE(with_check, ''), '[[:space:]()]', '', 'g'), 'public.', '')
        = 'auth.uidISNOTNULLANDuser_id=auth.uidANDapp_can_access_chat_roomroom_id,false',
      false
    )) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'chat_participants'
      AND policyname = 'chat_participants_update_own_last_read'
  )
  UNION ALL
  SELECT 'helper_app_can_access_chat_room_definition', EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_language l ON l.oid = p.prolang
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = to_regprocedure('public.app_can_access_chat_room(uuid,boolean)')
      AND p.prosecdef AND p.provolatile = 's'
      AND p.prorettype = 'pg_catalog.bool'::regtype
      AND l.lanname = 'plpgsql'
      AND (r.rolsuper OR r.rolbypassrls)
      AND ('search_path=""' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))
  )
  UNION ALL
  SELECT 'helper_acl_authenticated_and_service_not_anon', EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_roles a ON a.rolname = 'anon'
    JOIN pg_roles u ON u.rolname = 'authenticated'
    JOIN pg_roles s ON s.rolname = 'service_role'
    WHERE p.oid = to_regprocedure('public.app_can_access_chat_room(uuid,boolean)')
      AND NOT has_function_privilege(a.oid, p.oid, 'EXECUTE')
      AND has_function_privilege(u.oid, p.oid, 'EXECUTE')
      AND has_function_privilege(s.oid, p.oid, 'EXECUTE')
  )
  UNION ALL
  SELECT 'anon_messages_privileges_revoked', (
    SELECT to_regclass('public.messages') IS NOT NULL
      AND count(*) = 5
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['content', 'created_at', 'id', 'room_id', 'sender_id']::text[]
      AND bool_and(COALESCE(
        NOT has_table_privilege(a_role.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(a_role.oid, c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES'),
        false
      ))
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles a_role ON a_role.rolname = 'anon'
    WHERE c.oid = to_regclass('public.messages')
  )
  UNION ALL
  SELECT 'anon_chat_rooms_privileges_revoked', (
    SELECT to_regclass('public.chat_rooms') IS NOT NULL
      AND count(*) = 5
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]
      AND bool_and(COALESCE(
        NOT has_table_privilege(a_role.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(a_role.oid, c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES'),
        false
      ))
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles a_role ON a_role.rolname = 'anon'
    WHERE c.oid = to_regclass('public.chat_rooms')
  )
  UNION ALL
  SELECT 'anon_chat_participants_privileges_revoked', (
    SELECT to_regclass('public.chat_participants') IS NOT NULL
      AND count(*) = 4
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]
      AND bool_and(COALESCE(
        NOT has_table_privilege(a_role.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(a_role.oid, c.oid, a.attnum, 'SELECT,INSERT,UPDATE,REFERENCES'),
        false
      ))
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles a_role ON a_role.rolname = 'anon'
    WHERE c.oid = to_regclass('public.chat_participants')
  )
  UNION ALL
  SELECT 'authenticated_messages_privileges_select_and_whitelisted_insert_only', (
    SELECT to_regclass('public.messages') IS NOT NULL
      AND count(*) = 5
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['content', 'created_at', 'id', 'room_id', 'sender_id']::text[]
      AND bool_and(COALESCE(
        has_table_privilege(u.oid, c.oid, 'SELECT')
        AND NOT has_table_privilege(u.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(u.oid, c.oid, a.attnum, 'UPDATE,REFERENCES')
        AND CASE
          WHEN a.attname IN ('room_id', 'sender_id', 'content') THEN has_column_privilege(u.oid, c.oid, a.attnum, 'INSERT')
          ELSE NOT has_column_privilege(u.oid, c.oid, a.attnum, 'INSERT')
        END,
        false
      ))
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.messages')
  )
  UNION ALL
  SELECT 'authenticated_chat_rooms_privileges_select_only', (
    SELECT to_regclass('public.chat_rooms') IS NOT NULL
      AND count(*) = 5
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]
      AND bool_and(COALESCE(
        has_table_privilege(u.oid, c.oid, 'SELECT')
        AND NOT has_table_privilege(u.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(u.oid, c.oid, a.attnum, 'INSERT,UPDATE,REFERENCES'),
        false
      ))
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.chat_rooms')
  )
  UNION ALL
  SELECT 'authenticated_chat_participants_privileges_select_and_last_read_update_only', (
    SELECT to_regclass('public.chat_participants') IS NOT NULL
      AND count(*) = 4
      AND array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]
      AND bool_and(COALESCE(
        has_table_privilege(u.oid, c.oid, 'SELECT')
        AND NOT has_table_privilege(u.oid, c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        AND NOT has_column_privilege(u.oid, c.oid, a.attnum, 'INSERT,REFERENCES')
        AND CASE
          WHEN a.attname = 'last_read_at' THEN has_column_privilege(u.oid, c.oid, a.attnum, 'UPDATE')
          ELSE NOT has_column_privilege(u.oid, c.oid, a.attnum, 'UPDATE')
        END,
        false
      ))
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_roles u ON u.rolname = 'authenticated'
    WHERE c.oid = to_regclass('public.chat_participants')
  )
  UNION ALL
  SELECT 'service_role_chat_privileges_preserved', (
    SELECT count(*) = 3 AND bool_and(COALESCE(
      has_table_privilege(s.oid, c.oid, 'SELECT')
      AND has_table_privilege(s.oid, c.oid, 'INSERT')
      AND has_table_privilege(s.oid, c.oid, 'UPDATE')
      AND has_table_privilege(s.oid, c.oid, 'DELETE'),
      false
    )) FROM pg_class c
    JOIN pg_roles s ON s.rolname = 'service_role'
    WHERE c.oid IN (to_regclass('public.chat_rooms'), to_regclass('public.chat_participants'), to_regclass('public.messages'))
  )
  UNION ALL
  SELECT 'no_noninternal_triggers_on_messages_or_rooms', (
    to_regclass('public.messages') IS NOT NULL
    AND to_regclass('public.chat_rooms') IS NOT NULL
    AND to_regclass('public.chat_participants') IS NOT NULL
    AND (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.messages') AND NOT tgisinternal) = 0
    AND (SELECT count(*) FROM pg_trigger WHERE tgrelid = to_regclass('public.chat_rooms') AND NOT tgisinternal) = 0
    AND (SELECT count(*) = 1 AND bool_and(COALESCE(
      t.tgname = 'guard_chat_participant_immutable_identity_trg'
      AND t.tgtype = 19 AND t.tgenabled = 'O'
      AND t.tgfoid = to_regprocedure('public.guard_chat_participant_immutable_identity()')
      AND p.oid = to_regprocedure('public.guard_chat_participant_immutable_identity()'),
      false
    )) FROM pg_trigger t
      JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = to_regclass('public.chat_participants') AND NOT t.tgisinternal)
  )
  UNION ALL
  SELECT 'browser_roles_not_rls_bypass', (
    to_regclass('public.chat_rooms') IS NOT NULL
    AND to_regclass('public.chat_participants') IS NOT NULL
    AND to_regclass('public.messages') IS NOT NULL
    AND to_regclass('public.enrollments') IS NOT NULL
    AND to_regclass('public.batch_mentors') IS NOT NULL
    AND (
      SELECT count(*) = 2 AND bool_and(COALESCE(NOT rolsuper AND NOT rolbypassrls, false))
      FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_roles r
      JOIN pg_class c ON c.oid IN (
        to_regclass('public.chat_rooms'), to_regclass('public.chat_participants'),
        to_regclass('public.messages'), to_regclass('public.enrollments'), to_regclass('public.batch_mentors')
      )
      WHERE r.rolname IN ('anon', 'authenticated') AND pg_has_role(r.oid, c.relowner, 'MEMBER')
    )
  )
)
SELECT '4C-3B'::text AS phase, metric_name, true AS expected_value, COALESCE(passed, false) AS actual_value,
  CASE WHEN passed THEN 'PASS' ELSE 'FAIL' END AS match_status
FROM checks ORDER BY metric_name;
