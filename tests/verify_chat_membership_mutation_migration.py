#!/usr/bin/env python3
"""4C-3A lexical and structural checks only: NOT SQL parsing/execution or RLS proof."""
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


class ChatMembershipMutationMigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql = (ROOT / 'supabase/migrations/20261019000009_chat_membership_mutation_security.sql').read_text()
        cls.diag = (ROOT / 'docs/audit/verify_chat_membership_mutation_security.sql').read_text()
        cls.statements = [code(s) for s in split_sql_statements(cls.sql)]
        cls.pre = cls.statements[1]
        cls.rpc_body = code(cls.sql.split('CREATE FUNCTION public.get_or_create_direct_chat_room(p_counterpart_id uuid)', 1)[1]
                            .split('AS $function$', 1)[1].split('$function$;', 1)[0])
        cls.trigger_body = code(cls.sql.split('CREATE FUNCTION public.guard_chat_participant_immutable_identity()', 1)[1]
                                .split('AS $function$', 1)[1].split('$function$;', 1)[0])

    def test_01_atomic_ddl_only_no_data_rewrite(self):
        self.assertEqual(self.statements[0], 'BEGIN;')
        self.assertEqual(self.statements[-1], 'COMMIT;')
        for statement in self.statements:
            self.assertRegex(
                statement,
                r'^(BEGIN;|COMMIT;|DO\s+\$\$|CREATE (?:FUNCTION|TRIGGER|POLICY)\s|DROP POLICY\s|REVOKE\s|GRANT\s)'
            )
        sql_clean = code(self.sql)
        self.assertNotRegex(sql_clean, r'(?i)\b(?:TRUNCATE TABLE|ALTER TABLE|CREATE TABLE|CREATE OR REPLACE)\b')

    def test_02_strict_prerequisites_and_busy_lock(self):
        pre_normalized = re.sub(r'\s+', ' ', self.pre)
        for fragment in [
            "current_setting('server_version_num')::integer < 170000",
            "to_regclass('public.chat_rooms')",
            "to_regclass('public.chat_participants')",
            "to_regclass('public.enrollments')",
            "to_regclass('public.batch_mentors')",
            "relkind = 'r' AND relrowsecurity",
            "LOCK TABLE public.batch_mentors, public.enrollments, public.chat_rooms, public.chat_participants IN SHARE ROW EXCLUSIVE MODE NOWAIT;",
            "ARRAY['direct', 'group']::text[]",
            "ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]",
            "ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]",
            "atttypid = 'pg_catalog.uuid'::regtype AND attnotnull",
            "atttypid = 'public.chat_room_type'::regtype AND attnotnull",
            "atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull",
            "conname = 'chat_rooms_pkey'",
            "ARRAY['id']::text[]",
            "conname = 'chat_participants_pkey'",
            "ARRAY['room_id', 'user_id']::text[]",
            "conname = 'chat_participants_room_id_fkey'",
            "conname = 'chat_participants_user_id_fkey'",
            "conname = 'chat_rooms_batch_id_fkey'",
            "confdeltype = 'c'",
            "convalidated",
            "attname = 'tier'",
            "guard_users_role_trg",
            "guard_enrollment_mutation_trg",
            "guard_enrollment_tier_required_trg",
            "guard_batch_mentor_mutation_trg",
            "to_regprocedure('public.app_is_admin()')",
            "to_regprocedure('public.app_is_assigned_mentor(uuid)')",
            # Exact validation of prior authority mutation policies on batch_mentors
            "roles = ARRAY['authenticated']::name[] AND permissive = 'PERMISSIVE'",
            "cmd = 'INSERT' AND qual IS NULL",
            "cmd = 'DELETE' AND with_check IS NULL",
            "auth.uidISNOTNULLANDapp_is_admin",
            "app_is_lms_member",
            # Exact validation of prior authority mutation policies on enrollments
            "enrollments_scoped_select",
            "auth.uidISNOTNULLANDuser_id=auth.uidORapp_is_adminORapp_is_assigned_mentorbatch_id",
            "to_regprocedure('public.get_or_create_direct_chat_room(uuid)') IS NOT NULL",
            "to_regprocedure('public.guard_chat_participant_immutable_identity()') IS NOT NULL",
            "rolname = current_user AND (rolsuper OR rolbypassrls)",
            "pg_has_role(r.oid, c.relowner, 'MEMBER')",
            "USING ERRCODE = '55000'",
        ]:
            self.assertIn(fragment, pre_normalized)
        self.assertLess(self.pre.index('LOCK TABLE'), self.pre.index('SELECT array_agg(policyname'))

    def test_03_baseline_policy_and_grants_verified_before_mutation(self):
        pre_normalized = re.sub(r'\s+', ' ', self.pre)
        for fragment in [
            "ARRAY[ 'Users can create rooms', 'Users can view rooms they are in' ]",
            "ARRAY[ 'Users can add themselves to rooms (via server)', 'Users can update their own last_read_at', 'Users can view all participants' ]",
            "permissive = 'PERMISSIVE'",
            "roles = ARRAY['public']::name[]",
            "auth.uidISNOTNULL",
            "user_id=auth.uid",
            "with_check IS NULL",
            "EXISTSSELECT1FROMchat_participantsWHEREroom_id=chat_rooms.idANDuser_id=auth.uid",
            "count(*) FROM pg_trigger WHERE tgrelid IN (to_regclass('public.chat_rooms'), to_regclass('public.chat_participants')) AND NOT tgisinternal) <> 0",
        ]:
            self.assertIn(fragment, pre_normalized)

    def test_04_rpc_security_definer_empty_search_path_and_identity(self):
        self.assertIn('CREATE FUNCTION public.get_or_create_direct_chat_room(p_counterpart_id uuid)', self.sql)
        self.assertIn('RETURNS uuid', self.sql)
        self.assertIn('LANGUAGE plpgsql SECURITY DEFINER', self.sql)
        self.assertIn("SET search_path = ''", self.sql)
        for fragment in [
            'v_caller_id := auth.uid();',
            'IF v_caller_id IS NULL THEN',
            "RAISE EXCEPTION 'Akses ditolak: pemanggil tidak terautentikasi' USING ERRCODE = '42501';",
            'IF p_counterpart_id IS NULL OR p_counterpart_id = v_caller_id THEN',
            "RAISE EXCEPTION 'Target chat tidak valid' USING ERRCODE = '22023';",
            'FROM public.users WHERE id = v_caller_id',
            'FROM public.users WHERE id = p_counterpart_id',
            "RAISE EXCEPTION 'Profil pengguna tidak ditemukan' USING ERRCODE = 'P0002';",
        ]:
            self.assertIn(fragment, self.rpc_body)

        # Pair advisory lock MUST occur BEFORE authoritative eligibility check
        self.assertLess(
            self.rpc_body.index('pg_catalog.pg_advisory_xact_lock'),
            self.rpc_body.index('SELECT EXISTS')
        )

        for forbidden in ['current_user', 'request.jwt', 'user_metadata', 'EXCEPTION WHEN', 'isTrusted']:
            self.assertNotIn(forbidden, self.rpc_body)

    def test_05_eligibility_peer_and_mentor_student_symmetry(self):
        # Peer-to-peer
        self.assertIn("e1.user_id = v_caller_id", self.rpc_body)
        self.assertIn("e1.status = 'aktif'", self.rpc_body)
        self.assertIn("e1.tier IN ('expert', 'complete', 'bootcamp')", self.rpc_body)
        self.assertIn("e2.user_id = p_counterpart_id", self.rpc_body)
        self.assertIn("e2.status = 'aktif'", self.rpc_body)
        self.assertIn("e2.tier IN ('expert', 'complete', 'bootcamp')", self.rpc_body)
        self.assertIn("e2.batch_id = e1.batch_id", self.rpc_body)

        # Student-to-mentor
        self.assertIn("bm.mentor_id = p_counterpart_id", self.rpc_body)
        self.assertIn("mu.role = 'mentor'", self.rpc_body)

        # Mentor-to-student
        self.assertIn("bm.mentor_id = v_caller_id", self.rpc_body)
        self.assertIn("e.user_id = p_counterpart_id", self.rpc_body)

        # Error code on ineligible
        self.assertIn("RAISE EXCEPTION 'Akses ditolak: pengguna tidak memenuhi syarat kontak kelas' USING ERRCODE = '42501';", self.rpc_body)

    def test_06_exact_two_participant_reuse_and_advisory_lock(self):
        for fragment in [
            'v_user_min := LEAST(v_caller_id, p_counterpart_id);',
            'v_user_max := GREATEST(v_caller_id, p_counterpart_id);',
            'pg_catalog.pg_advisory_xact_lock(',
            'pg_catalog.hashtext(v_user_min::text)',
            'pg_catalog.hashtext(v_user_max::text)',
            "cr.type = 'direct'",
            'HAVING count(*) = 2',
            'bool_and(cp.user_id IN (v_caller_id, p_counterpart_id))',
            'ORDER BY min(cr.created_at) ASC, cp.room_id ASC',
            'LIMIT 1;',
            'v_room_id := pg_catalog.gen_random_uuid();',
            "INSERT INTO public.chat_rooms (id, type, name, batch_id, created_at)",
            "VALUES (v_room_id, 'direct', NULL, NULL, pg_catalog.now());",
            "INSERT INTO public.chat_participants (room_id, user_id, joined_at, last_read_at)",
            "(v_room_id, v_caller_id, pg_catalog.now(), pg_catalog.now()),",
            "(v_room_id, p_counterpart_id, pg_catalog.now(), pg_catalog.now());",
            'RETURN v_room_id;',
        ]:
            self.assertIn(fragment, self.rpc_body)

    def test_07_privileges_revocations_and_last_read_guard(self):
        sql_clean = code(self.sql)
        self.assertIn('DROP POLICY "Users can create rooms" ON public.chat_rooms;', sql_clean)
        self.assertIn('DROP POLICY "Users can add themselves to rooms (via server)" ON public.chat_participants;', sql_clean)
        self.assertIn('DROP POLICY "Users can update their own last_read_at" ON public.chat_participants;', sql_clean)
        self.assertIn('CREATE POLICY chat_participants_update_own_last_read ON public.chat_participants', sql_clean)
        self.assertIn('FOR UPDATE TO authenticated', sql_clean)
        self.assertIn('USING (auth.uid() IS NOT NULL AND user_id = auth.uid())', sql_clean)
        self.assertIn('WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());', sql_clean)

        # Immutable identity trigger is BEFORE UPDATE FOR EACH ROW -> tgtype = 19 (ROW 1 + BEFORE 2 + UPDATE 16)
        self.assertIn('CREATE FUNCTION public.guard_chat_participant_immutable_identity()', sql_clean)
        self.assertNotIn('SECURITY DEFINER', self.sql.split('CREATE FUNCTION public.guard_chat_participant_immutable_identity()')[1].split('AS $function$')[0])
        self.assertIn('BEFORE UPDATE ON public.chat_participants', sql_clean)
        self.assertIn('FOR EACH ROW', sql_clean)
        self.assertIn('NEW.room_id IS DISTINCT FROM OLD.room_id', self.trigger_body)
        self.assertIn('NEW.user_id IS DISTINCT FROM OLD.user_id', self.trigger_body)
        self.assertIn('NEW.joined_at IS DISTINCT FROM OLD.joined_at', self.trigger_body)
        self.assertIn("USING ERRCODE = '42501'", self.trigger_body)

        # Trigger tgtype in postcheck MUST be 19 (BEFORE UPDATE ROW), NOT 23 (BEFORE INSERT OR UPDATE ROW)
        postcheck_trigger = self.sql.split('guard_chat_participant_immutable_identity_trg')[2]
        self.assertIn('t.tgtype = 19', postcheck_trigger)
        self.assertNotIn('t.tgtype = 23', postcheck_trigger)
        self.assertIn("t.tgfoid = to_regprocedure('public.guard_chat_participant_immutable_identity()')", postcheck_trigger)
        self.assertIn("p.oid = to_regprocedure('public.guard_chat_participant_immutable_identity()')", postcheck_trigger)

        # Grants
        self.assertIn('REVOKE ALL ON TABLE public.chat_rooms FROM PUBLIC, anon, authenticated;', sql_clean)
        self.assertIn('GRANT SELECT ON TABLE public.chat_rooms TO authenticated;', sql_clean)
        self.assertIn('GRANT ALL ON TABLE public.chat_rooms TO service_role;', sql_clean)

        self.assertIn('REVOKE ALL ON TABLE public.chat_participants FROM PUBLIC, anon, authenticated;', sql_clean)
        self.assertIn('GRANT SELECT ON TABLE public.chat_participants TO authenticated;', sql_clean)
        self.assertIn('GRANT ALL ON TABLE public.chat_participants TO service_role;', sql_clean)

        # Column grants revocation from PUBLIC, anon, AND authenticated
        self.assertIn('REVOKE ALL (%I) ON TABLE public.chat_rooms FROM PUBLIC, anon, authenticated', sql_clean)
        self.assertIn('REVOKE ALL (%I) ON TABLE public.chat_participants FROM PUBLIC, anon, authenticated', sql_clean)
        self.assertIn('GRANT UPDATE (last_read_at) ON TABLE public.chat_participants TO authenticated;', sql_clean)

        # RPC grants
        self.assertIn('REVOKE ALL ON FUNCTION public.get_or_create_direct_chat_room(uuid) FROM PUBLIC, anon, authenticated;', sql_clean)
        self.assertIn('GRANT EXECUTE ON FUNCTION public.get_or_create_direct_chat_room(uuid) TO authenticated, service_role;', sql_clean)

    def test_08_diagnostic_single_readonly_statement_and_metrics(self):
        statements = split_sql_statements(self.diag)
        self.assertEqual(len(statements), 1)
        self.assertTrue(code(statements[0]).startswith('WITH checks'))
        names = re.findall(r"SELECT '([a-z_]+)'", self.diag)
        self.assertEqual(len(names), 15)
        self.assertEqual(len(set(names)), 15)
        self.assertIn("'4C-3A'::text AS phase", self.diag)
        self.assertNotRegex(code(self.diag), r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|INSERT|UPDATE|DELETE|SET)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b')

        # Safety: check that has_column_privilege does not take string literal column names
        diag_clean = code(self.diag)
        self.assertNotRegex(diag_clean, r"has_column_privilege\([^,]+,[^,]+,\s*'[^']+'")
        self.assertIn("has_column_privilege(u.oid, c.oid, a.attnum", diag_clean)

        # Verify exact column names array check in privilege metrics
        self.assertIn("array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['batch_id', 'created_at', 'id', 'name', 'type']::text[]", diag_clean)
        self.assertIn("array_agg(a.attname::text ORDER BY a.attname::text) = ARRAY['joined_at', 'last_read_at', 'room_id', 'user_id']::text[]", diag_clean)

        # Verify immutable identity trigger tgtype = 19 and explicit binding to guard function
        self.assertIn("t.tgtype = 19", diag_clean)
        self.assertIn("t.tgfoid = to_regprocedure('public.guard_chat_participant_immutable_identity()')", diag_clean)
        self.assertIn("p.oid = to_regprocedure('public.guard_chat_participant_immutable_identity()')", diag_clean)

        # Verify chat_participants SELECT policy checks qual 'true' and with_check NULL
        self.assertIn("policyname = 'Users can view all participants' AND cmd = 'SELECT'", diag_clean)
        self.assertIn("regexp_replace(COALESCE(qual, ''), '[[:space:]()]', '', 'g') = 'true'", diag_clean)

    def test_09_reviewed_predecessor_cohort_and_typo(self):
        # Preserves immutable pins 1-4, 7-8; pins reviewed predecessor cohort 5-6 after DB-A6 hardening
        hashes = {
            '20261019000001_marketing_security_phase1.sql': 'e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9',
            '20261019000002_marketing_rpc_security.sql': '131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19',
            '20261019000003_signup_role_and_crm_security.sql': 'ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649',
            '20261019000004_checkout_buyer_write_security.sql': '534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1',
            '20261019000005_enrollment_mutation_security.sql': '250340d014d21a9a1a39bd1913f80b0f2b29297c907af52beb7440e984a304dc',
            '20261019000006_explicit_enrollment_tier.sql': '8f053ce968db13a0e9dfc89b4c22f8b0510834fbc59990d46c4af8b5f518c1f7',
            '20261019000007_batch_mentor_mutation_security.sql': '97a4ccc32c3abffaae79a6d8c20c91c0ff17fea8a4df1760b1ebe4be42797175',
            '20261019000008_enrollment_read_isolation.sql': '7b6e33f75458218af5958425c375b2a4e2c4a1013b4a092447618676cc5baea6',
        }
        for name, expected in hashes.items():
            with self.subTest(migration=name):
                self.assertEqual(hashlib.sha256((ROOT / 'supabase/migrations' / name).read_bytes()).hexdigest(), expected)
        self.assertEqual((ROOT / 'supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql').read_bytes(), b'')

    def test_10_application_server_only_helper_and_actions_wrappers(self):
        helper = (ROOT / 'src/lib/chat-membership.server.ts').read_text()
        siswa = (ROOT / 'src/app/(lms)/(dashboard)/siswa/messages/actions.ts').read_text()
        mentor = (ROOT / 'src/app/(lms)/(dashboard)/mentor/messages/actions.ts').read_text()

        # Helper properties
        self.assertTrue(helper.startswith("import 'server-only'"))
        self.assertNotIn("'use server'", helper)
        self.assertIn("try {", helper)
        self.assertIn("catch {", helper)
        self.assertIn("p_counterpart_id: targetUserId", helper)
        self.assertIn("authError || !authData?.user", helper)
        self.assertIn("callerId === targetUserId", helper)
        self.assertIn("get_or_create_direct_chat_room", helper)

        # Siswa actions
        self.assertIn("@/lib/chat-membership.server", siswa)
        self.assertIn("export async function createDirectMessageRoom(otherUserId: string)", siswa)
        self.assertIn("createDirectChatRoomForSessionUser(otherUserId)", siswa)
        # getAvailableUsersForStudent must remain intact
        self.assertIn("export async function getAvailableUsersForStudent()", siswa)
        self.assertIn("isEnrollmentTier(e.tier)", siswa)

        # Mentor actions
        self.assertIn("@/lib/chat-membership.server", mentor)
        self.assertIn("export async function createDirectMessageRoom(studentId: string)", mentor)
        self.assertIn("createDirectChatRoomForSessionUser(studentId)", mentor)
        self.assertNotIn("get_direct_room_id", mentor)


if __name__ == '__main__':
    unittest.main(verbosity=2)
