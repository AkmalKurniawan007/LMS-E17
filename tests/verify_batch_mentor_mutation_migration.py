#!/usr/bin/env python3
"""4C-1 offline lexical/structural checks, NOT PostgreSQL parsing/runtime or RLS proof."""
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


class BatchMentorMutationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql = (ROOT / 'supabase/migrations/20261019000007_batch_mentor_mutation_security.sql').read_text()
        cls.diag = (ROOT / 'docs/audit/verify_batch_mentor_mutation_security.sql').read_text()
        cls.statements = [code(s) for s in split_sql_statements(cls.sql)]
        cls.pre = cls.statements[1]
        cls.body = code(cls.sql.split('AS $function$', 1)[1].split('$function$;', 1)[0])

    def test_01_atomic_ddl_only_no_data_or_enrollment_changes(self):
        self.assertEqual(self.statements[0], 'BEGIN;')
        self.assertEqual(self.statements[-1], 'COMMIT;')
        for statement in self.statements:
            self.assertRegex(statement, r'^(BEGIN;|COMMIT;|DO\s+\$\$|CREATE (?:FUNCTION|TRIGGER|POLICY)\s|DROP POLICY\s|REVOKE\s)')
        sql = code(self.sql)
        self.assertNotRegex(sql, r'(?i)\b(?:INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE TABLE|ALTER TABLE|CREATE TABLE|GRANT\s)')
        self.assertNotIn('public.enrollments', sql)
        self.assertNotIn('CASCADE', sql.upper())
        self.assertNotIn('CREATE OR REPLACE', sql)

    def test_02_precheck_table_shape_rls_and_postgres_version(self):
        for fragment in ["current_setting('server_version_num')::integer < 170000", "to_regclass('public.batch_mentors')",
                         "relkind = 'r' AND relrowsecurity", "ARRAY['batch_id', 'mentor_id']::text[]",
                         "atttypid = 'pg_catalog.uuid'::regtype AND attnotnull"]:
            self.assertIn(fragment, self.pre)
        self.assertIn("USING ERRCODE = '55000'", self.pre)
        lock = self.pre.index('LOCK TABLE public.batch_mentors IN SHARE ROW EXCLUSIVE MODE NOWAIT;')
        self.assertLess(lock, self.pre.index('SELECT array_agg(policyname::text'))

    def test_03_precheck_entire_policy_set_commands_roles_and_expressions(self):
        self.assertIn('v_policies IS DISTINCT FROM ARRAY[', self.pre)
        for action in ['insert', 'update', 'delete', 'select']:
            self.assertIn(f'Allow {action} for authenticated users', self.pre)
            self.assertIn(f"THEN '{action.upper()}'", self.pre)
        for fragment in ["permissive = 'PERMISSIVE'", "roles = ARRAY['authenticated']::name[]", 'qual IS NULL',
                         'with_check IS NULL', "COALESCE(qual, '')", "COALESCE(with_check, '')",
                         "IN ('app_is_lms_member', 'public.app_is_lms_member')"]:
            self.assertIn(fragment, self.pre)

    def test_04_admin_role_guard_and_browser_sql_prerequisites(self):
        for fragment in ["to_regprocedure('public.app_is_admin()')", "to_regprocedure('public.guard_users_role()')",
                         'prosecdef', "'search_path=\"\"' = ANY(proconfig)", "tgname = 'guard_users_role_trg'",
                         "tgtype = 23 AND tgenabled = 'O'", '(rolsuper OR rolbypassrls)',
                         "rolname IN ('anon', 'authenticated', 'service_role')",
                         "has_function_privilege('authenticated', 'public.app_is_admin()', 'EXECUTE')"]:
            self.assertIn(fragment, self.pre)

    def test_05_partial_or_replayed_guard_fails_before_create(self):
        self.assertIn("to_regprocedure('public.guard_batch_mentor_mutation()') IS NOT NULL", self.pre)
        self.assertIn('AND NOT tgisinternal', self.pre)
        self.assertLess(self.sql.index('Guard/trigger batch_mentors sudah ada'), self.sql.index('CREATE FUNCTION'))
        self.assertNotIn('IF NOT EXISTS', '\n'.join(self.statements[2:]))

    def test_06_only_three_mutation_policies_replaced_select_untouched(self):
        dropped = re.findall(r'DROP POLICY "([^"]+)" ON public.batch_mentors;', code(self.sql))
        self.assertEqual(dropped, [f'Allow {a} for authenticated users' for a in ['insert', 'update', 'delete']])
        self.assertEqual(len(re.findall(r'CREATE POLICY batch_mentors_admin_', self.sql)), 3)
        self.assertNotRegex(code(self.sql), r'(?i)(?:CREATE|DROP|ALTER) POLICY[^;]*\b(?:SELECT|ALL)\b')
        guard = '(auth.uid() IS NOT NULL AND public.app_is_admin())'
        for fragment in [f'FOR INSERT TO authenticated\n  WITH CHECK {guard}',
                         f'FOR UPDATE TO authenticated\n  USING {guard}\n  WITH CHECK {guard}',
                         f'FOR DELETE TO authenticated\n  USING {guard}']:
            self.assertIn(fragment, self.sql)

    def test_07_guard_uses_real_sql_context_not_definer_or_jwt(self):
        self.assertRegex(self.sql, r"SECURITY DEFINER\s+SET search_path = ''")
        for fragment in ["COALESCE(NULLIF(current_setting('role', true), 'none'), session_user)",
                         "NOT IN ('postgres', 'service_role', 'supabase_admin')",
                         'auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false)', "USING ERRCODE = '42501'"]:
            self.assertIn(fragment, self.body)
        for forbidden in ['current_user', 'request.jwt', 'user_metadata', 'EXCEPTION WHEN']:
            self.assertNotIn(forbidden, self.body)

    def test_08_trigger_covers_old_new_and_all_row_mutations(self):
        self.assertIn('BEFORE INSERT OR UPDATE OR DELETE ON public.batch_mentors', self.sql)
        self.assertIn('FOR EACH ROW EXECUTE FUNCTION public.guard_batch_mentor_mutation();', self.sql)
        self.assertIn("IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;", self.body)
        self.assertIn('RETURN NEW;', self.body)
        self.assertIn('tgtype = 31', self.diag)

    def test_09_anon_and_rls_bypass_table_column_privileges_revoked(self):
        sql = code(self.sql)
        self.assertRegex(sql, r'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public.batch_mentors FROM PUBLIC, anon;')
        self.assertRegex(sql, r'REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public.batch_mentors FROM authenticated;')
        self.assertIn('REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I)', sql)
        self.assertIn('REVOKE REFERENCES (%1$I) ON TABLE public.batch_mentors FROM authenticated', sql)
        self.assertIn('REVOKE ALL ON FUNCTION public.guard_batch_mentor_mutation() FROM PUBLIC, anon, authenticated;', sql)
        self.assertNotRegex(sql, r'REVOKE[^;]*(?:INSERT|UPDATE|DELETE)[^;]*FROM authenticated;')

    def test_10_postcheck_effective_grants_not_only_direct_acl(self):
        post = self.statements[-2]
        for fragment in ["has_table_privilege('anon'", "has_any_column_privilege('anon'",
                         "has_table_privilege('authenticated'", "has_any_column_privilege('authenticated'",
                         "has_function_privilege('anon'", "has_function_privilege('authenticated'",
                         "ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']",
                         "has_table_privilege('service_role', 'public.batch_mentors', v_privilege)",
                         "has_table_privilege('authenticated', 'public.batch_mentors', v_privilege)", "USING ERRCODE = '55000'"]:
            self.assertIn(fragment, post)

    def test_11_diagnostic_one_readonly_statement_thirteen_unique_checks(self):
        statements = split_sql_statements(self.diag)
        self.assertEqual(len(statements), 1)
        self.assertTrue(code(statements[0]).startswith('WITH checks'))
        names = re.findall(r"SELECT '([a-z_]+)'", self.diag)
        self.assertEqual(len(names), 13)
        self.assertEqual(len(set(names)), 13)
        self.assertIn("'4C-1'::text AS phase", self.diag)
        self.assertIn('COALESCE(passed, false)', self.diag)
        self.assertNotRegex(code(self.diag), r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|INSERT|UPDATE|DELETE|SET)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b')

    def test_12_diagnostic_rejects_extra_policies_and_uses_safe_catalog_oids(self):
        for fragment in ['count(*) = 4 AND bool_and', 'count(*) = 1 AND bool_and', 'AND NOT tgisinternal',
                         "permissive = 'PERMISSIVE'", "roles = ARRAY['authenticated']::name[]",
                         'auth.uidISNOTNULLANDapp_is_admin', 'legacy_select_policy_preserved_not_isolated',
                         'JOIN pg_roles', 'FROM pg_proc p', 'FROM pg_class c', 'has_function_privilege(a.oid, p.oid',
                         'has_table_privilege(r.oid, c.oid', 'has_any_column_privilege(r.oid, c.oid']:
            self.assertIn(fragment, self.diag)
        self.assertNotRegex(self.diag, r'has_\w+_privilege\([^\n]*to_reg')
        self.assertNotRegex(self.diag, r"has_\w+_privilege\('\w+'")
        self.assertNotIn('::regclass', self.diag)

    def test_13_existing_elevated_assignment_writers_check_admin_before_effects(self):
        for relative, functions in [
            ('admin/mentors/actions.ts', ['assignBatchesToMentor', 'removeMentor']),
            ('admin/users/actions.ts', ['assignBatchesToMentor']),
        ]:
            text = (ROOT / 'src/app/(lms)/(dashboard)' / relative).read_text()
            for name in functions:
                with self.subTest(file=relative, function=name):
                    section = text.split(f'export async function {name}(', 1)[1].split('export async function ', 1)[0]
                    self.assertLess(section.index('await verifyMarketingAdmin()'), section.index('createAdminClient()'))
                    self.assertIn('if (!auth.ok) return', section)
                    self.assertIn(".from('batch_mentors')", section)

    def test_14_reviewed_predecessor_cohort_and_typo(self):
        # Preserves immutable pins 1-4, pins reviewed predecessor cohort 5-6 after DB-A6 hardening
        hashes = {
            '20261019000001_marketing_security_phase1.sql': 'e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9',
            '20261019000002_marketing_rpc_security.sql': '131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19',
            '20261019000003_signup_role_and_crm_security.sql': 'ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649',
            '20261019000004_checkout_buyer_write_security.sql': '534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1',
            '20261019000005_enrollment_mutation_security.sql': '250340d014d21a9a1a39bd1913f80b0f2b29297c907af52beb7440e984a304dc',
            '20261019000006_explicit_enrollment_tier.sql': '8f053ce968db13a0e9dfc89b4c22f8b0510834fbc59990d46c4af8b5f518c1f7',
        }
        for name, expected in hashes.items():
            with self.subTest(migration=name):
                self.assertEqual(hashlib.sha256((ROOT / 'supabase/migrations' / name).read_bytes()).hexdigest(), expected)
        self.assertEqual((ROOT / 'supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql').read_bytes(), b'')


if __name__ == '__main__':
    unittest.main(verbosity=2)
