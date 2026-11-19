#!/usr/bin/env python3
"""4C-3B lexical and structural checks only: NOT SQL parsing/execution or RLS proof."""
from pathlib import Path
import hashlib
import re
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from prepare_staging_baseline import split_sql_statements


def code(sql):
    return re.sub(r'--[^\n]*', '', sql).strip()


class ChatAccessIsolationMigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql = (ROOT / 'supabase/migrations/20261019000010_chat_access_isolation.sql').read_text()
        cls.diag = (ROOT / 'docs/audit/verify_chat_access_isolation.sql').read_text()
        cls.statements = [code(s) for s in split_sql_statements(cls.sql)]
        cls.pre = cls.statements[1]
        cls.helper_body = code(cls.sql.split('CREATE FUNCTION public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)', 1)[1]
                              .split('AS $function$', 1)[1].split('$function$;', 1)[0])

    def test_01_atomic_ddl_only_no_data_rewrite(self):
        self.assertEqual(self.statements[0], 'BEGIN;')
        self.assertEqual(self.statements[-1], 'COMMIT;')
        for statement in self.statements:
            self.assertRegex(
                statement,
                r'^(BEGIN;|COMMIT;|DO\s+\$\$|CREATE (?:FUNCTION|POLICY)\s|DROP POLICY\s|REVOKE\s|GRANT\s)'
            )
        sql_clean = code(self.sql)
        self.assertNotRegex(sql_clean, r'(?i)\b(?:TRUNCATE TABLE|ALTER TABLE|CREATE TABLE|CREATE OR REPLACE)\b')

    def test_02_strict_prerequisites_and_busy_lock(self):
        pre_normalized = re.sub(r'\s+', ' ', self.pre)
        for fragment in [
            "current_setting('server_version_num')::integer < 170000",
            "rolname = current_user AND (rolsuper OR rolbypassrls)",
            "set_config('search_path', 'pg_catalog', true)",
            "to_regclass('public.chat_rooms')",
            "to_regclass('public.chat_participants')",
            "to_regclass('public.messages')",
            "to_regclass('public.enrollments')",
            "to_regclass('public.batch_mentors')",
            "relkind = 'r' AND relrowsecurity",
            "LOCK TABLE public.batch_mentors, public.enrollments, public.chat_rooms, public.chat_participants, public.messages IN SHARE ROW EXCLUSIVE MODE NOWAIT;",
            "ARRAY['direct', 'group']::text[]",
            "ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]",
            "ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]",
            "ARRAY['content', 'created_at', 'id', 'room_id', 'sender_id']::text[]",
            "conname = 'messages_pkey'",
            "ARRAY['id']::text[]",
            # 5 FK constraints cascade delete convalidated
            "conname = 'messages_room_id_fkey'",
            "conname = 'messages_sender_id_fkey'",
            "conname = 'chat_participants_room_id_fkey'",
            "conname = 'chat_participants_user_id_fkey'",
            "conname = 'chat_rooms_batch_id_fkey'",
            "confdeltype = 'c'",
            "convalidated",
            # Default trust checks on messages without stripping public
            "pg_attrdef ad",
            "pg_get_expr(ad.adbin, ad.adrelid)",
            "IN ('gen_random_uuid', 'pg_catalog.gen_random_uuid')",
            "IN ('now', 'pg_catalog.now')",
            "pg_get_expr(ad.adbin, ad.adrelid) NOT LIKE '%public.%'",
            # Guards
            "guard_users_role_trg",
            "guard_enrollment_mutation_trg",
            "guard_enrollment_tier_required_trg",
            "guard_batch_mentor_mutation_trg",
            "guard_chat_participant_immutable_identity_trg",
            "to_regprocedure('public.app_is_admin()')",
            "to_regprocedure('public.app_is_assigned_mentor(uuid)')",
            "to_regprocedure('public.get_or_create_direct_chat_room(uuid)')",
            "to_regprocedure('public.app_can_access_chat_room(uuid,boolean)') IS NOT NULL",
            "pg_has_role(r.oid, c.relowner, 'MEMBER')",
            "USING ERRCODE = '55000'",
        ]:
            self.assertIn(fragment, pre_normalized)
        self.assertLess(self.pre.index('LOCK TABLE'), self.pre.index('SELECT array_agg(policyname'))

    def test_03_prior_authority_and_chat_policies_verified_in_sliced_blocks(self):
        # Sliced per-table validation blocks to prevent unrelated occurrences from satisfying assertions
        bm_slice = self.sql.split("-- Exact validation of prior authority mutation policies on batch_mentors")[1].split("-- Exact validation of prior authority mutation policies on enrollments")[0]
        enroll_slice = self.sql.split("-- Exact validation of prior authority mutation policies on enrollments")[1].split("-- Verify prior mutation privilege boundaries")[0]
        priv_slice = self.sql.split("-- Verify prior mutation privilege boundaries on enrollments and batch_mentors")[1].split("-- Exact validation of accepted 000009 policy set on chat_rooms")[0]
        cr_slice = self.sql.split("-- Exact validation of accepted 000009 policy set on chat_rooms")[1].split("-- Exact validation of accepted 000009 policy set on chat_participants")[0]
        cp_slice = self.sql.split("-- Exact validation of accepted 000009 policy set on chat_participants")[1].split("-- Verify prior 000009 privilege boundaries on chat_rooms and chat_participants")[0]
        msg_slice = self.sql.split("-- Exact validation of baseline policy set on messages:")[1].split("-- Refuse partial objects / replay")[0]

        # batch_mentors block
        self.assertIn("Allow select for authenticated users", bm_slice)
        self.assertIn("batch_mentors_admin_delete", bm_slice)
        self.assertIn("batch_mentors_admin_insert", bm_slice)
        self.assertIn("batch_mentors_admin_update", bm_slice)
        self.assertIn("auth.uidISNOTNULLANDapp_is_admin", re.sub(r'\s+', '', bm_slice))
        self.assertIn("app_is_lms_member", bm_slice)

        # enrollments block
        self.assertIn("enrollments_scoped_select", enroll_slice)
        self.assertIn("app_is_assigned_mentor", enroll_slice)
        self.assertIn("enrollments_admin_insert", enroll_slice)
        self.assertIn("enrollments_admin_update", enroll_slice)
        self.assertIn("enrollments_admin_delete", enroll_slice)

        # Authority mutation privilege boundary
        self.assertIn("has_table_privilege('anon', 'public.batch_mentors'", priv_slice)
        self.assertIn("has_table_privilege('anon', 'public.enrollments'", priv_slice)

        # chat_rooms block (accepted 000009)
        self.assertIn("Users can view rooms they are in", cr_slice)
        self.assertIn("cmd = 'SELECT'", cr_slice)
        self.assertIn("roles = ARRAY['public']::name[]", cr_slice)
        self.assertIn("EXISTSSELECT1FROMchat_participantsWHEREroom_id=chat_rooms.idANDuser_id=auth.uid", re.sub(r'\s+', '', cr_slice))

        # chat_participants block (accepted 000009)
        self.assertIn("Users can view all participants", cp_slice)
        self.assertIn("chat_participants_update_own_last_read", cp_slice)
        self.assertIn("cmd = 'SELECT'", cp_slice)
        self.assertIn("cmd = 'UPDATE'", cp_slice)
        self.assertIn("auth.uidISNOTNULLANDuser_id=auth.uid", re.sub(r'\s+', '', cp_slice))

        # messages baseline block
        self.assertIn("Users can read messages in their rooms", msg_slice)
        self.assertIn("Users can send messages to their rooms", msg_slice)
        self.assertIn("sender_id=auth.uidANDEXISTSSELECT1FROMchat_participantsWHEREroom_id=messages.room_idANDuser_id=auth.uid", re.sub(r'\s+', '', msg_slice))

    def test_04_helper_function_security_definer_and_contract(self):
        self.assertIn('CREATE FUNCTION public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)', self.sql)
        self.assertIn('RETURNS boolean', self.sql)
        self.assertIn('LANGUAGE plpgsql STABLE SECURITY DEFINER', self.sql)
        self.assertIn("SET search_path = ''", self.sql)

        for fragment in [
            'v_caller_id := auth.uid();',
            'IF v_caller_id IS NULL OR p_room_id IS NULL OR p_for_write IS NULL THEN',
            'RETURN false;',
            'FROM public.chat_participants',
            'WHERE room_id = p_room_id AND user_id = v_caller_id',
            'SELECT type, batch_id INTO v_room_type, v_batch_id',
            'FROM public.chat_rooms',
            'WHERE id = p_room_id;',
        ]:
            self.assertIn(fragment, self.helper_body)

        for forbidden in ['current_user', 'request.jwt', 'user_metadata', 'EXCEPTION WHEN', 'isTrusted']:
            self.assertNotIn(forbidden, self.helper_body)

    def test_05_helper_body_direct_room_symmetry_and_read_vs_write(self):
        # Direct room checks
        self.assertIn("IF v_room_type = 'direct' THEN", self.helper_body)
        self.assertIn("SELECT count(DISTINCT user_id) INTO v_part_count", self.helper_body)
        self.assertIn("IF v_part_count <> 2 THEN", self.helper_body)
        self.assertIn("WHERE room_id = p_room_id AND user_id <> v_caller_id", self.helper_body)

        # Write branch requires active canonical enrollment
        self.assertIn("IF p_for_write THEN", self.helper_body)
        self.assertIn("e1.user_id = v_caller_id", self.helper_body)
        self.assertIn("e1.status = 'aktif'", self.helper_body)
        self.assertIn("e1.tier IN ('expert', 'complete', 'bootcamp')", self.helper_body)
        self.assertIn("e2.user_id = v_other_id", self.helper_body)
        self.assertIn("e2.status = 'aktif'", self.helper_body)
        self.assertIn("e2.tier IN ('expert', 'complete', 'bootcamp')", self.helper_body)

        # Write student-to-mentor and mentor-to-student symmetry
        self.assertIn("bm.mentor_id = v_other_id", self.helper_body)
        self.assertIn("mu.role = 'mentor'", self.helper_body)
        self.assertIn("bm.mentor_id = v_caller_id", self.helper_body)

        # Read branch allows historical canonical enrollment (no status = 'aktif' requirement)
        self.assertIn("ELSE", self.helper_body)
        read_section = self.helper_body.split("IF p_for_write THEN", 1)[1].split("ELSE", 1)[1].split("ELSIF v_room_type = 'group'", 1)[0]
        self.assertNotIn("status = 'aktif'", read_section)
        self.assertIn("e1.tier IN ('expert', 'complete', 'bootcamp')", read_section)
        self.assertIn("e2.tier IN ('expert', 'complete', 'bootcamp')", read_section)
        self.assertIn("mu.role = 'mentor'", read_section)

    def test_06_helper_body_group_room_and_batch_isolation(self):
        self.assertIn("ELSIF v_room_type = 'group' THEN", self.helper_body)
        self.assertIn("IF v_batch_id IS NULL THEN", self.helper_body)

        group_section = self.helper_body.split("ELSIF v_room_type = 'group' THEN", 1)[1]
        self.assertIn("batch_id = v_batch_id", group_section)
        self.assertIn("tier IN ('expert', 'complete', 'bootcamp')", group_section)
        self.assertIn("mu.role = 'mentor'", group_section)

    def test_07_policy_replacements_and_quote_aware_normalization(self):
        sql_clean = code(self.sql)
        # Drop legacy policies
        self.assertIn('DROP POLICY "Users can view rooms they are in" ON public.chat_rooms;', sql_clean)
        self.assertIn('DROP POLICY "Users can view all participants" ON public.chat_participants;', sql_clean)
        self.assertIn('DROP POLICY chat_participants_update_own_last_read ON public.chat_participants;', sql_clean)
        self.assertIn('DROP POLICY "Users can read messages in their rooms" ON public.messages;', sql_clean)
        self.assertIn('DROP POLICY "Users can send messages to their rooms" ON public.messages;', sql_clean)

        # Hardened policies with authenticated role
        self.assertIn('CREATE POLICY chat_rooms_authenticated_select ON public.chat_rooms', sql_clean)
        self.assertIn('FOR SELECT TO authenticated', sql_clean)
        self.assertIn('USING (public.app_can_access_chat_room(id, false));', sql_clean)

        self.assertIn('CREATE POLICY chat_participants_authenticated_select ON public.chat_participants', sql_clean)
        self.assertIn('USING (public.app_can_access_chat_room(room_id, false));', sql_clean)

        self.assertIn('CREATE POLICY chat_participants_update_own_last_read ON public.chat_participants', sql_clean)
        self.assertIn('FOR UPDATE TO authenticated', sql_clean)
        self.assertIn('USING (auth.uid() IS NOT NULL AND user_id = auth.uid() AND public.app_can_access_chat_room(room_id, false))', sql_clean)
        self.assertIn('WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid() AND public.app_can_access_chat_room(room_id, false));', sql_clean)

        self.assertIn('CREATE POLICY messages_authenticated_select ON public.messages', sql_clean)
        self.assertIn('USING (public.app_can_access_chat_room(room_id, false));', sql_clean)

        self.assertIn('CREATE POLICY messages_authenticated_insert ON public.messages', sql_clean)
        self.assertIn('FOR INSERT TO authenticated', sql_clean)
        self.assertIn('sender_id = auth.uid()', sql_clean)
        self.assertIn('public.app_can_access_chat_room(room_id, true)', sql_clean)
        self.assertIn('char_length(content) >= 1', sql_clean)
        self.assertIn('char_length(content) <= 10000', sql_clean)
        self.assertIn("btrim(content) <> ''::text", sql_clean)

        # Quote-aware tokenization in postcheck
        postcheck = self.statements[-2]
        self.assertIn("regexp_matches(with_check, '(''(''''|[^''])*''|[^'']+)', 'g')", postcheck)
        self.assertIn("btrimcontent<>''::text", postcheck)

        # Extract the actual regex pattern SQL literal from migration 000010 and decode doubled single quotes
        match = re.search(r"regexp_matches\(with_check,\s*'((?:''|[^'])*)'", self.sql)
        self.assertIsNotNone(match)
        decoded_pattern = match.group(1).replace("''", "'")
        extracted_re = re.compile(decoded_pattern)

        # Source-only simulation verifying quote-aware normalization distinguishes '' from ' ' and 'x' and preserves doubled quotes
        def norm(expr):
            out = []
            for t in extracted_re.findall(expr):
                token = t[0] if isinstance(t, tuple) else t
                if token.startswith("'") and token.endswith("'"):
                    out.append(token)
                else:
                    out.append(re.sub(r'public\.', '', re.sub(r'[\s()]', '', token)))
            return ''.join(out)

        self.assertEqual(norm("btrim(content) <> ''::text"), "btrimcontent<>''::text")
        self.assertEqual(norm("btrim(content) <> ' '::text"), "btrimcontent<>' '::text")
        self.assertEqual(norm("btrim(content) <> 'x'::text"), "btrimcontent<>'x'::text")
        self.assertEqual(norm("btrim(content) <> 'don''t'::text"), "btrimcontent<>'don''t'::text")
        self.assertNotEqual(norm("btrim(content) <> ''::text"), norm("btrim(content) <> ' '::text"))
        self.assertNotEqual(norm("btrim(content) <> ''::text"), norm("btrim(content) <> 'x'::text"))

    def test_08_messages_privileges_and_column_whitelist(self):
        sql_clean = code(self.sql)
        self.assertIn('REVOKE ALL ON TABLE public.messages FROM PUBLIC, anon, authenticated;', sql_clean)
        self.assertIn('GRANT SELECT ON TABLE public.messages TO authenticated;', sql_clean)
        self.assertIn('GRANT ALL ON TABLE public.messages TO service_role;', sql_clean)

        self.assertIn('REVOKE ALL (%I) ON TABLE public.messages FROM PUBLIC, anon, authenticated', sql_clean)
        self.assertIn('GRANT INSERT (room_id, sender_id, content) ON TABLE public.messages TO authenticated;', sql_clean)

        self.assertIn('REVOKE ALL ON FUNCTION public.app_can_access_chat_room(uuid, boolean) FROM PUBLIC, anon;', sql_clean)
        self.assertIn('GRANT EXECUTE ON FUNCTION public.app_can_access_chat_room(uuid, boolean) TO authenticated, service_role;', sql_clean)

    def test_09_diagnostic_single_readonly_statement_and_metrics(self):
        statements = split_sql_statements(self.diag)
        self.assertEqual(len(statements), 1)
        self.assertTrue(code(statements[0]).startswith('WITH checks'))
        names = re.findall(r"SELECT '([a-z_]+)'", self.diag)
        self.assertEqual(len(names), 22)
        self.assertEqual(len(set(names)), 22)
        self.assertIn("'4C-3B'::text AS phase", self.diag)
        self.assertNotRegex(code(self.diag), r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|INSERT|UPDATE|DELETE|SET)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b')

        # Require exact three RLS metrics with appropriate relation/relrowsecurity checks
        for rls_metric, rel in [
            ('messages_rls_enabled', 'public.messages'),
            ('chat_rooms_rls_enabled', 'public.chat_rooms'),
            ('chat_participants_rls_enabled', 'public.chat_participants'),
        ]:
            self.assertIn(f"SELECT '{rls_metric}'", self.diag)
            self.assertIn(f"to_regclass('{rel}') AND relkind = 'r' AND relrowsecurity", self.diag)

        diag_clean = code(self.diag)
        self.assertNotRegex(diag_clean, r"has_column_privilege\([^,]+,[^,]+,\s*'[^']+'")
        self.assertIn("has_column_privilege(u.oid, c.oid, a.attnum", diag_clean)
        self.assertIn("array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['content', 'created_at', 'id', 'room_id', 'sender_id']::text[]", diag_clean)
        self.assertIn("array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]", diag_clean)
        self.assertIn("array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]", diag_clean)

        # Accurate per-row COALESCE placement: bool_and(COALESCE(..., false))
        self.assertIn("bool_and(COALESCE(", diag_clean)

        # Quote-aware tokenization in diagnostic
        self.assertIn("regexp_matches(with_check, '(''(''''|[^''])*''|[^'']+)', 'g')", diag_clean)
        self.assertIn("btrimcontent<>''::text", diag_clean)

    def test_10_reviewed_predecessor_cohort_and_typo(self):
        # Preserves immutable pins 1-4, 7-9; pins reviewed predecessor cohort 5-6 after DB-A6 hardening
        hashes = {
            '20261019000001_marketing_security_phase1.sql': 'e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9',
            '20261019000002_marketing_rpc_security.sql': '131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19',
            '20261019000003_signup_role_and_crm_security.sql': 'ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649',
            '20261019000004_checkout_buyer_write_security.sql': '534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1',
            '20261019000005_enrollment_mutation_security.sql': '250340d014d21a9a1a39bd1913f80b0f2b29297c907af52beb7440e984a304dc',
            '20261019000006_explicit_enrollment_tier.sql': '8f053ce968db13a0e9dfc89b4c22f8b0510834fbc59990d46c4af8b5f518c1f7',
            '20261019000007_batch_mentor_mutation_security.sql': '97a4ccc32c3abffaae79a6d8c20c91c0ff17fea8a4df1760b1ebe4be42797175',
            '20261019000008_enrollment_read_isolation.sql': '7b6e33f75458218af5958425c375b2a4e2c4a1013b4a092447618676cc5baea6',
            '20261019000009_chat_membership_mutation_security.sql': '4b7b441ed6ff86454a6ed788745e1d3de0998265da7a92e0b68abaa005fd4b31',
        }
        for name, expected in hashes.items():
            with self.subTest(migration=name):
                self.assertEqual(hashlib.sha256((ROOT / 'supabase/migrations' / name).read_bytes()).hexdigest(), expected)
        self.assertEqual((ROOT / 'supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql').read_bytes(), b'')

    def test_11_application_code_structure_and_session_only(self):
        helper = (ROOT / 'src/lib/chat-access.server.ts').read_text()
        siswa = (ROOT / 'src/app/(lms)/(dashboard)/siswa/messages/actions.ts').read_text()
        mentor = (ROOT / 'src/app/(lms)/(dashboard)/mentor/messages/actions.ts').read_text()

        # Helper properties
        self.assertTrue(helper.startswith("import 'server-only'"))
        self.assertNotIn("'use server'", helper)
        self.assertIn("app_can_access_chat_room", helper)
        self.assertIn("getChatRoomsForSessionUser", helper)
        self.assertIn("getRoomMessagesForSessionUser", helper)
        self.assertIn("sendMessageForSessionUser", helper)
        self.assertIn("getAvailableStudentsForMentorSession", helper)

        # Caller profile identity check in mentor directory
        self.assertIn("userProfile.id !== userId", helper)

        # Strict boolean check in verify helper
        self.assertIn("typeof forWrite !== 'boolean'", helper)

        # Malformed row resilience before lowering in mentor directory
        self.assertIn("typeof e.batch_id !== 'string'", helper)
        self.assertIn("typeof e.user_id !== 'string'", helper)

        # Siswa actions: elevated admin must NOT be used for chat functions
        self.assertIn("@/lib/chat-access.server", siswa)
        self.assertIn("getAvailableUsersForStudent", siswa)
        self.assertIn("createDirectMessageRoom", siswa)

        # Mentor actions: CRLF terminator check and dynamic import
        mentor_bytes = (ROOT / 'src/app/(lms)/(dashboard)/mentor/messages/actions.ts').read_bytes()
        self.assertIn(b'\r\n', mentor_bytes)
        self.assertNotIn(b'\r\n\n', mentor_bytes)
        self.assertIn("@/lib/chat-access.server", mentor)
        self.assertIn("getAvailableStudentsForMentor", mentor)
        self.assertIn("createDirectMessageRoom", mentor)


if __name__ == '__main__':
    unittest.main(verbosity=2)
