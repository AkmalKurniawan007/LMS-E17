#!/usr/bin/env python3
"""Phase 4A lexical/structural checks ONLY: not a PostgreSQL parser or runtime test."""
import hashlib
from pathlib import Path
import re
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from prepare_staging_baseline import split_sql_statements


def uncomment(text):
    return re.sub(r'--[^\n]*', '', text).strip()


class CheckoutWriteMigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migration = (ROOT / 'supabase/migrations/20261019000004_checkout_buyer_write_security.sql').read_text()
        cls.verify = (ROOT / 'docs/audit/verify_checkout_buyer_write_security.sql').read_text()
        cls.fixture = (ROOT / 'docs/audit/staging_checkout_write_regression.sql').read_text()

    def test_01_atomic_ddl_only_no_data_rewrite(self):
        statements = [uncomment(s) for s in split_sql_statements(self.migration)]
        self.assertEqual(statements[0], 'BEGIN;')
        self.assertEqual(statements[-1], 'COMMIT;')
        for statement in statements:
            self.assertRegex(statement, r'^(BEGIN;|COMMIT;|DO\s+\$\$|REVOKE\s|DROP POLICY\s)')
        self.assertNotRegex(uncomment(self.migration), r'(?i)\b(?:INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE TABLE|ALTER TABLE|CREATE TABLE)\b')
        self.assertNotIn('CASCADE', uncomment(self.migration).upper())

    def test_02_table_and_column_privileges_revoked(self):
        sql = uncomment(self.migration)
        self.assertRegex(sql, r'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public\.checkout_orders FROM PUBLIC, anon, authenticated;')
        self.assertIn('FROM pg_attribute', sql)
        self.assertIn('NOT a.attisdropped', sql)
        self.assertIn('REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I)', sql)
        self.assertIn('v_column.attname', sql)

    def test_03_remove_only_buyer_write_policies(self):
        dropped = re.findall(r'DROP POLICY IF EXISTS (\w+)', self.migration)
        self.assertEqual(dropped, ['orders_user_insert', 'orders_user_update_pending'])
        self.assertNotIn('GRANT ', uncomment(self.migration))

    def test_04_fail_closed_effective_privileges_and_preserve_trusted_path(self):
        sql = self.migration
        self.assertIn("ARRAY['anon', 'authenticated']", sql)
        self.assertIn("has_any_column_privilege(v_role, 'public.checkout_orders', 'INSERT,UPDATE,REFERENCES')", sql)
        for role, privilege in [('authenticated', 'SELECT'), ('service_role', 'SELECT'), ('service_role', 'INSERT'), ('service_role', 'UPDATE')]:
            self.assertIn(f"has_table_privilege('{role}', 'public.checkout_orders', '{privilege}')", sql)
        self.assertIn('AND prosecdef', sql)
        self.assertIn('has_function_privilege', sql)
        self.assertIn('55000', sql)

    def test_05_diagnostic_is_one_readonly_statement_with_nine_metrics(self):
        statements = split_sql_statements(self.verify)
        self.assertEqual(len(statements), 1)
        self.assertTrue(uncomment(statements[0]).startswith('WITH checks'))
        names = re.findall(r"SELECT '([a-z_]+)'", self.verify)
        self.assertEqual(len(names), 9)
        self.assertEqual(len(set(names)), 9)
        self.assertNotRegex(uncomment(self.verify), r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|SET|INSERT|UPDATE|DELETE)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b')

    def test_06_regression_enclosure_never_commits(self):
        statements = [uncomment(s) for s in split_sql_statements(self.fixture)]
        self.assertEqual(statements[0], 'BEGIN;')
        self.assertEqual(statements[-1], 'ROLLBACK;')
        self.assertNotIn('COMMIT;', statements)
        result_sets = [s for s in statements if s.startswith('SELECT ')]
        self.assertEqual(len(result_sets), 1)
        self.assertIn("'PASS'::text AS status, '4A'::text AS phase, 8 AS skenario_database_internal", result_sets[0])

    def test_07_fixture_empty_guard_fictional_roles_and_claims(self):
        first_do = split_sql_statements(self.fixture)[1]
        for table in ['auth.users', 'public.users', 'public.marketing_leads', 'public.checkout_orders']:
            self.assertIn(f'EXISTS (SELECT 1 FROM {table})', first_do)
        self.assertIn('@example.invalid', self.fixture)
        self.assertIn('SET LOCAL ROLE authenticated;', self.fixture)
        self.assertIn('SET LOCAL ROLE anon;', self.fixture)
        self.assertIn('SET LOCAL ROLE service_role;', self.fixture)
        self.assertEqual(self.fixture.count('PERFORM set_config(\'request.jwt.claim.sub\', \'\', true);'), 3)
        self.assertEqual(self.fixture.count('PERFORM set_config(\'request.jwt.claim.role\', \'\', true);'), 3)
        self.assertIn('EXCEPTION WHEN insufficient_privilege', self.fixture)

    def test_08_previous_security_migrations_untouched(self):
        expected = {
            '20261019000001_marketing_security_phase1.sql': 'e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9',
            '20261019000002_marketing_rpc_security.sql': '131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19',
            '20261019000003_signup_role_and_crm_security.sql': 'ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649',
        }
        for filename, digest in expected.items():
            with self.subTest(filename=filename):
                actual = hashlib.sha256((ROOT / 'supabase/migrations' / filename).read_bytes()).hexdigest()
                self.assertEqual(actual, digest)


if __name__ == '__main__':
    unittest.main(verbosity=2)
