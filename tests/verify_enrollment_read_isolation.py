#!/usr/bin/env python3
"""4C-2 lexical/structural checks only: NOT SQL parsing/execution or RLS proof."""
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


class EnrollmentReadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql = (ROOT / 'supabase/migrations/20261019000008_enrollment_read_isolation.sql').read_text()
        cls.diag = (ROOT / 'docs/audit/verify_enrollment_read_isolation.sql').read_text()
        cls.statements = [code(s) for s in split_sql_statements(cls.sql)]
        cls.pre = cls.statements[1]
        cls.body = code(cls.sql.split('AS $function$', 1)[1].split('$function$;', 1)[0])
        cls.policy = next(s for s in cls.statements if s.startswith('CREATE POLICY'))

    def test_01_atomic_ddl_no_row_or_schema_rewrite(self):
        self.assertEqual(self.statements[0], 'BEGIN;')
        self.assertEqual(self.statements[-1], 'COMMIT;')
        for statement in self.statements:
            self.assertRegex(statement, r'^(BEGIN;|COMMIT;|DO\s+\$\$|CREATE (?:FUNCTION|POLICY)\s|DROP POLICY\s|REVOKE\s|GRANT EXECUTE\s)')
        self.assertNotRegex(code(self.sql), r'(?i)\b(?:INSERT INTO|DELETE FROM|UPDATE public\.|ALTER TABLE|CREATE TABLE|TRUNCATE TABLE|CREATE OR REPLACE|CASCADE)\b')

    def test_02_strict_prerequisites_lock_and_partial_object_refusal(self):
        for text in ["current_setting('server_version_num')::integer < 170000", 'LOCK TABLE public.batch_mentors, public.enrollments IN SHARE ROW EXCLUSIVE MODE NOWAIT;',
                     "attname = 'tier'", "to_regprocedure('public.app_is_assigned_mentor(uuid)') IS NOT NULL", 'relrowsecurity',
                     'guard_users_role_trg', 'guard_enrollment_mutation_trg', 'guard_enrollment_tier_required_trg', 'guard_batch_mentor_mutation_trg',
                     'to_regprocedure(v_trigger.signature)', "t.tgenabled = 'O'", 'p.prosecdef = v_trigger.is_definer',
                     "rolname = current_user AND (rolsuper OR rolbypassrls)", "pg_has_role(r.oid, c.relowner, 'MEMBER')", "USING ERRCODE = '55000'"]:
            self.assertIn(text, self.pre)
        self.assertLess(self.pre.index('LOCK TABLE'), self.pre.index('SELECT array_agg(policyname'))

    def test_03_both_mutation_boundaries_and_effective_mentor_grants_verified(self):
        for text in ["ARRAY['enrollments', 'batch_mentors']", 'v_policies IS DISTINCT FROM ARRAY[',
                     "roles = ARRAY['authenticated']::name[]", "permissive = 'PERMISSIVE'", "cmd = 'INSERT'", "cmd = 'UPDATE'", "cmd = 'DELETE'",
                     "COALESCE(qual, '')", "COALESCE(with_check, '')", 'auth.uidISNOTNULLANDapp_is_admin',
                     "has_table_privilege('anon', 'public.batch_mentors'", "has_any_column_privilege('authenticated', 'public.batch_mentors'",
                     "has_function_privilege('authenticated', 'public.guard_batch_mentor_mutation()', 'EXECUTE')"]:
            self.assertIn(text, self.pre)

    def test_04_helper_identity_is_internal_no_arbitrary_viewer_or_recursion(self):
        self.assertIn('CREATE FUNCTION public.app_is_assigned_mentor(p_batch_id uuid)', self.sql)
        self.assertIn('LANGUAGE sql STABLE SECURITY DEFINER', self.sql)
        self.assertIn("SET search_path = ''", self.sql)
        for text in ['auth.uid() IS NOT NULL', 'FROM public.batch_mentors bm', 'JOIN public.users u ON u.id = bm.mentor_id',
                     "bm.batch_id = $1 AND bm.mentor_id = auth.uid() AND u.role = 'mentor'"]:
            self.assertIn(text, self.body)
        for text in ['enrollments', 'current_user', 'request.jwt', 'user_metadata', 'p_user_id']:
            self.assertNotIn(text, self.body)
        self.assertTrue(self.body.startswith('SELECT '))

    def test_05_select_owner_including_null_history_admin_and_assigned_mentor(self):
        self.assertIn('FOR SELECT TO authenticated', self.policy)
        self.assertIn('auth.uid() IS NOT NULL AND (', self.policy)
        self.assertIn('user_id = auth.uid() OR public.app_is_admin() OR public.app_is_assigned_mentor(batch_id)', self.policy)
        self.assertNotRegex(self.policy, r'\b(?:tier|status|app_is_lms_member)\b')

    def test_06_only_enrollment_select_replaced(self):
        drops = [s for s in self.statements if s.startswith('DROP POLICY')]
        self.assertEqual(drops, ['DROP POLICY "Allow select for authenticated users" ON public.enrollments;'])
        self.assertEqual(sum(s.startswith('CREATE POLICY') for s in self.statements), 1)
        self.assertNotRegex(code(self.sql), r'(?:CREATE|DROP|ALTER) POLICY[^;]*ON public.batch_mentors')
        self.assertNotRegex(code(self.sql), r'(?:CREATE|DROP) TRIGGER')

    def test_07_anon_table_and_column_reads_revoked_helper_acl_explicit(self):
        for text in ['REVOKE SELECT ON TABLE public.enrollments FROM PUBLIC, anon;',
                     'REVOKE SELECT (%I) ON TABLE public.enrollments FROM PUBLIC, anon',
                     'REVOKE ALL ON FUNCTION public.app_is_assigned_mentor(uuid) FROM PUBLIC, anon, authenticated;',
                     'GRANT EXECUTE ON FUNCTION public.app_is_assigned_mentor(uuid) TO authenticated, service_role;']:
            self.assertIn(text, self.sql)
        self.assertNotRegex(code(self.sql), r'REVOKE (?:INSERT|UPDATE|DELETE|SELECT)[^;]*FROM authenticated;')

    def test_08_postcheck_inherited_select_and_required_admin_dml(self):
        post = self.statements[-2]
        for text in ["has_table_privilege('anon', 'public.enrollments', 'SELECT')", "has_any_column_privilege('anon', 'public.enrollments', 'SELECT')",
                     "ARRAY['authenticated', 'service_role']", "ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']",
                     "has_function_privilege(v_role, 'public.app_is_assigned_mentor(uuid)', 'EXECUTE')", "USING ERRCODE = '55000'"]:
            self.assertIn(text, post)

    def test_09_diagnostic_one_readonly_statement_twelve_metrics(self):
        statements = split_sql_statements(self.diag)
        self.assertEqual(len(statements), 1)
        self.assertTrue(code(statements[0]).startswith('WITH checks'))
        names = re.findall(r"SELECT '([a-z_]+)'", self.diag)
        self.assertEqual(len(names), 12)
        self.assertEqual(len(set(names)), 12)
        self.assertIn("'4C-2'::text AS phase", self.diag)
        self.assertNotRegex(code(self.diag), r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|INSERT|UPDATE|DELETE|SET)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b')

    def test_10_diagnostic_missing_objects_safe_and_no_extra_policy_pass(self):
        for text in ['count(*) = 4 AND bool_and', 'p.provolatile = \'s\'', 'p.prosecdef', '(r.rolsuper OR r.rolbypassrls)',
                     'count(*) = 2 AND bool_and(COALESCE(tgenabled', '), false)) FROM pg_trigger', "pg_has_role(r.oid, c.relowner, 'MEMBER')",
                     'has_function_privilege(a.oid, p.oid', 'has_any_column_privilege(a.oid, c.oid', 'COALESCE(passed, false)']:
            self.assertIn(text, self.diag)
        self.assertNotRegex(self.diag, r'has_\w+_privilege\([^\n]*to_reg')
        self.assertNotRegex(self.diag, r"has_\w+_privilege\('\w+'")
        self.assertNotIn('::regclass', self.diag)

    def test_11_reviewed_predecessor_cohort_and_typo(self):
        # Preserves immutable pins 1-4, 7; pins reviewed predecessor cohort 5-6 after DB-A6 hardening
        hashes = {
            '20261019000001_marketing_security_phase1.sql': 'e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9',
            '20261019000002_marketing_rpc_security.sql': '131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19',
            '20261019000003_signup_role_and_crm_security.sql': 'ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649',
            '20261019000004_checkout_buyer_write_security.sql': '534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1',
            '20261019000005_enrollment_mutation_security.sql': '250340d014d21a9a1a39bd1913f80b0f2b29297c907af52beb7440e984a304dc',
            '20261019000006_explicit_enrollment_tier.sql': '8f053ce968db13a0e9dfc89b4c22f8b0510834fbc59990d46c4af8b5f518c1f7',
            '20261019000007_batch_mentor_mutation_security.sql': '97a4ccc32c3abffaae79a6d8c20c91c0ff17fea8a4df1760b1ebe4be42797175',
        }
        for name, expected in hashes.items():
            with self.subTest(migration=name): self.assertEqual(hashlib.sha256((ROOT / 'supabase/migrations' / name).read_bytes()).hexdigest(), expected)
        self.assertEqual((ROOT / 'supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql').read_bytes(), b'')

    def test_12_reminder_worker_is_not_public_action_or_client_trusted_bypass(self):
        worker = (ROOT / 'src/lib/class-reminders.server.ts').read_text()
        actions = (ROOT / 'src/app/actions/class-reminder-actions.ts').read_text()
        route = (ROOT / 'src/app/api/cron/daily-class-reminder/route.ts').read_text()
        self.assertTrue(worker.startswith("import 'server-only'"))
        self.assertNotIn("'use server'", worker)
        self.assertTrue(actions.startswith("'use server'"))
        self.assertEqual(actions.count('await verifyMarketingAdmin()'), 2)
        self.assertIn('if (!trustedCron)', route)
        self.assertIn('if (!auth.ok) return NextResponse.json', route)
        self.assertNotIn("request.headers.get('x-vercel-cron')", route)
        self.assertIn("from '@/lib/class-reminders.server'", route)
        self.assertNotIn("from '@/app/actions/class-reminder-actions'", route)


if __name__ == '__main__':
    unittest.main(verbosity=2)
