#!/usr/bin/env python3
"""Phase 4B-0 offline lexical/structural tests. NOT PostgreSQL execution/parsing."""
from pathlib import Path
import hashlib
import re
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from prepare_staging_baseline import split_sql_statements


def uncomment(text):
    return re.sub(r'--[^\n]*', '', text).strip()


class EnrollmentMutationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migration = (ROOT / 'supabase/migrations/20261019000005_enrollment_mutation_security.sql').read_text()
        cls.verify = (ROOT / 'docs/audit/verify_enrollment_mutation_security.sql').read_text()
        cls.fixture = (ROOT / 'docs/audit/staging_enrollment_mutation_regression.sql').read_text()

    def test_01_atomic_schema_only_no_tier_or_row_rewrite(self):
        statements = [uncomment(s) for s in split_sql_statements(self.migration)]
        self.assertEqual(statements[0], 'BEGIN;')
        self.assertEqual(statements[-1], 'COMMIT;')
        for s in statements:
            self.assertRegex(s, r'^(BEGIN;|COMMIT;|DO\s+\$\$|CREATE (?:FUNCTION|TRIGGER|POLICY)\s|DROP POLICY\s|REVOKE\s)')
        sql = uncomment(self.migration)
        self.assertNotRegex(sql, r'(?i)\b(?:INSERT INTO|UPDATE public\.|DELETE FROM|ALTER TABLE|CREATE TABLE|TRUNCATE TABLE)\b')
        self.assertNotIn('CASCADE', sql.upper())
        self.assertNotIn('bootcamp', sql)
        self.assertNotIn('ADD COLUMN', sql.upper())

    def test_02_fail_closed_prechecks_and_no_overwrite(self):
        precheck = split_sql_statements(self.migration)[1]
        for policy in ['Allow delete for authenticated users', 'Allow insert for authenticated users', 'Allow select for authenticated users', 'Allow update for authenticated users']:
            self.assertIn(policy, precheck)
        self.assertIn('v_policies IS DISTINCT FROM ARRAY[', precheck)
        self.assertIn('relrowsecurity', precheck)
        self.assertIn("to_regprocedure('public.guard_users_role()')", precheck)
        self.assertIn("to_regprocedure('public.app_is_admin()')", precheck)
        self.assertIn('NOT tgisinternal', precheck)
        self.assertIn('55000', precheck)
        self.assertNotIn('CREATE OR REPLACE', self.migration)

    def test_03_admin_policies_guard_both_old_and_new_rows(self):
        sql = uncomment(self.migration)
        dropped = re.findall(r'DROP POLICY "([^"]+)"', sql)
        self.assertEqual(dropped, ['Allow insert for authenticated users', 'Allow update for authenticated users', 'Allow delete for authenticated users'])
        self.assertEqual(len(re.findall(r'CREATE POLICY enrollments_admin_', sql)), 3)
        guard = '(auth.uid() IS NOT NULL AND public.app_is_admin())'
        self.assertIn(f'FOR INSERT TO authenticated\n  WITH CHECK {guard}', sql)
        self.assertIn(f'FOR UPDATE TO authenticated\n  USING {guard}\n  WITH CHECK {guard}', sql)
        self.assertIn(f'FOR DELETE TO authenticated\n  USING {guard}', sql)
        # Admin policy creation statements must not use the legacy app_is_lms_member helper
        admin_section = sql[sql.find('CREATE POLICY enrollments_admin_'):sql.find('REVOKE INSERT, UPDATE')]
        self.assertNotIn('app_is_lms_member()', admin_section)

    def test_04_security_definer_never_trusts_owner_or_claimed_role(self):
        fn = self.migration.split('AS $function$')[1].split('$function$;')[0]
        self.assertIn("COALESCE(NULLIF(current_setting('role', true), 'none'), session_user)", fn)
        self.assertIn("NOT IN ('postgres', 'service_role', 'supabase_admin')", fn)
        self.assertIn('auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false)', fn)
        self.assertIn("USING ERRCODE = '42501'", fn)
        self.assertNotIn('current_user', fn)
        self.assertNotIn("current_setting('request.jwt.claims", fn)
        self.assertNotIn('user_metadata', fn)
        self.assertRegex(self.migration, r"SECURITY DEFINER\s+SET search_path = ''")

    def test_05_trigger_covers_all_mutations_and_delete_returns_old(self):
        self.assertIn('BEFORE INSERT OR UPDATE OR DELETE ON public.enrollments', self.migration)
        self.assertIn('FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_mutation()', self.migration)
        self.assertIn("IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;", self.migration)
        self.assertIn('RETURN NEW;', self.migration)
        self.assertIn('tgtype = 31', self.verify)
        self.assertIn('tgtype = 31', self.fixture)

    def test_06_revoke_rls_bypasses_and_preserve_admin_session_dml(self):
        sql = uncomment(self.migration)
        self.assertIn('REVOKE ALL ON FUNCTION public.guard_enrollment_mutation() FROM PUBLIC, anon, authenticated;', sql)
        self.assertRegex(sql, r'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public.enrollments FROM PUBLIC, anon;')
        self.assertRegex(sql, r'REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public.enrollments FROM authenticated;')
        self.assertIn('REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I)', sql)
        self.assertIn('REVOKE REFERENCES (%1$I) ON TABLE public.enrollments FROM authenticated', sql)
        self.assertIn("ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']", sql)
        self.assertIn("has_table_privilege('authenticated', 'public.enrollments', v_privilege)", sql)
        self.assertIn("has_table_privilege('service_role', 'public.enrollments', v_privilege)", sql)
        self.assertNotIn('GRANT ', sql)

    def test_07_single_readonly_diagnostic_has_ten_metrics(self):
        statements = split_sql_statements(self.verify)
        self.assertEqual(len(statements), 1)
        self.assertTrue(uncomment(statements[0]).startswith('WITH'))
        self.assertIn('checks(metric_name, passed)', statements[0])
        self.assertIn('type_safety_gate', statements[0])
        names = re.findall(r"SELECT '([a-z_]+)'", self.verify)
        self.assertEqual(len(names), 10)
        self.assertEqual(len(set(names)), 10)
        self.assertIn("'4B-0'::text AS phase", self.verify)
        self.assertNotRegex(uncomment(self.verify), r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|SET|INSERT|UPDATE|DELETE)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b')

    def test_11_upfront_lock_nowait_and_pg17_bound(self):
        precheck = split_sql_statements(self.migration)[1]
        self.assertIn("170000", precheck)
        self.assertIn("180000", precheck)
        self.assertIn("server_version_num", precheck)
        self.assertIn("SET LOCAL lock_timeout = '5s';", precheck)
        self.assertIn("LOCK TABLE public.enrollments IN ACCESS EXCLUSIVE MODE NOWAIT;", precheck)
        self.assertIn("LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;", precheck)
        # Lock must precede any policy/trigger changes
        sql = uncomment(self.migration)
        lock_idx = sql.find("LOCK TABLE public.enrollments IN ACCESS EXCLUSIVE MODE NOWAIT;")
        drop_idx = sql.find("DROP POLICY")
        self.assertGreater(lock_idx, -1)
        self.assertGreater(drop_idx, -1)
        self.assertLess(lock_idx, drop_idx, "Upfront table lock must precede policy modifications")

    def test_12_type_safety_gate_and_exact_policy_structure(self):
        precheck = split_sql_statements(self.migration)[1]
        self.assertIn("typoutput", precheck)
        self.assertIn("typmodout", precheck)
        self.assertIn("16384", precheck)
        self.assertIn("pg_catalog", precheck)
        self.assertIn("lanname IN ('internal', 'c')", precheck)
        self.assertIn("polroles = ARRAY[to_regrole('authenticated')::oid]", precheck)
        self.assertIn("polpermissive", precheck)
        self.assertIn("app_is_lms_member()", precheck)
        self.assertIn("polqual IS NULL AND pg_catalog.pg_get_expr(polwithcheck, polrelid) = 'public.app_is_lms_member()'", precheck)

    def test_13_helper_and_trigger_exact_binding_and_fingerprints(self):
        precheck = split_sql_statements(self.migration)[1]
        self.assertIn("900fe66c6d1834ba4e84da55a3222be8", precheck)
        self.assertIn("5e1260acb32cdf73ae48e85d861fe128", precheck)
        self.assertIn("tgtype = 23", precheck)
        self.assertIn("tgenabled = 'O'", precheck)
        self.assertIn("NOT tgisinternal", precheck)
        self.assertIn("tgnargs = 0", precheck)
        self.assertIn("tgqual IS NULL", precheck)
        self.assertIn("rolname = 'postgres'", precheck)
        self.assertIn("rolbypassrls", precheck)

    def test_14_postcheck_thoroughness(self):
        statements = split_sql_statements(self.migration)
        # Last statement before COMMIT is the postcheck DO block
        postcheck = statements[-2]
        self.assertIn("POSTCHECK GAGAL", postcheck)
        self.assertIn("guard_enrollment_mutation_trg", postcheck)
        self.assertIn("tgtype = 31", postcheck)
        self.assertIn("v_pol_count <> 4", postcheck)
        self.assertIn("enrollments_admin_insert", postcheck)
        self.assertIn("enrollments_admin_update", postcheck)
        self.assertIn("enrollments_admin_delete", postcheck)
        self.assertIn("Allow select for authenticated users", postcheck)
        self.assertIn("has_function_privilege('anon'", postcheck)
        self.assertIn("has_function_privilege('authenticated'", postcheck)
        self.assertIn("aclexplode", postcheck)
        self.assertIn("has_table_privilege('authenticated'", postcheck)
        self.assertIn("has_table_privilege('service_role'", postcheck)

    def test_15_complete_column_constraint_and_helper_envelopes(self):
        precheck = split_sql_statements(self.migration)[1]
        for fragment in [
            'a.atttypmod = -1 AND a.attnotnull = spec.not_null',
            "a.attidentity = '' AND a.attgenerated = ''",
            'c.connoinherit = spec.no_inherit',
            'c.confupdtype::text = spec.update_action',
            'c.confdeltype::text = spec.delete_action',
            'c.convalidated AND NOT c.condeferrable AND NOT c.condeferred',
            'i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate',
            'WITH ORDINALITY k(num, ord)',
            "('public.app_is_lms_member()', 'sql', 'pg_catalog.bool'",
            'p.proconfig = ARRAY[spec.config]',
            'p.proallargtypes IS NULL AND p.proargmodes IS NULL AND p.proargnames IS NULL',
            "acl.privilege_type = 'EXECUTE' AND acl.grantor = p.proowner AND NOT acl.is_grantable",
            'IS NOT TRUE',
        ]:
            self.assertIn(fragment, precheck)
        postcheck = split_sql_statements(self.migration)[-2]
        self.assertIn('t.typoutput', postcheck)
        self.assertIn('t.typmodout', postcheck)
        self.assertLess(postcheck.index('t.typoutput'), postcheck.index('pg_catalog.pg_get_expr('))
        self.assertIn('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)', postcheck)

    def test_16_diagnostic_four_policy_null_and_missing_role_guards(self):
        self.assertNotIn('bool_and', uncomment(self.verify))
        self.assertIn('expected_policies(policy_name, command, using_expression, check_expression)', self.verify)
        self.assertIn("('Allow select for authenticated users', 'r',", self.verify)
        self.assertIn("pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_lms_member()'))", self.verify)
        self.assertIn("THEN 'app_is_lms_member()' ELSE 'public.app_is_lms_member()' END", self.verify)
        self.assertIn(') IS NOT TRUE', self.verify)
        self.assertIn('IS NOT DISTINCT FROM e.using_expression', self.verify)
        self.assertIn('IS NOT DISTINCT FROM e.check_expression', self.verify)
        for role in ['anon', 'authenticated', 'service_role']:
            self.assertIn(f"to_regrole('{role}')::oid", self.verify)

    def test_17_fixed_path_policy_spelling_and_diagnostic_body_consistency(self):
        self.assertIn('SET LOCAL search_path = pg_catalog;', self.migration)
        self.assertNotRegex(self.migration, r"= 'app_is_lms_member\(\)'")
        self.assertNotIn("'((auth.uid() IS NOT NULL) AND app_is_admin())'", self.migration)
        self.assertIn("'((auth.uid() IS NOT NULL) AND public.app_is_admin())'", self.migration)
        raw = re.search(r'AS \$function\$([\s\S]*?)\$function\$;', self.migration).group(1)
        actual = hashlib.md5(raw.replace('\r\n', '\n').encode()).hexdigest()
        self.assertIn(f"= '{actual}'", self.verify)
        self.assertIn("md5(replace(p.prosrc, E'\\r\\n', E'\\n'))", self.verify)
        self.assertNotIn('md5(trim(', self.verify)
        self.assertIn("p.proconfig = ARRAY['search_path=\"\"']", self.verify)

    def test_08_fixture_never_commits_and_requires_empty_staging(self):
        statements = [uncomment(s) for s in split_sql_statements(self.fixture)]
        self.assertEqual(statements[0], 'BEGIN;')
        self.assertEqual(statements[-1], 'ROLLBACK;')
        self.assertNotIn('COMMIT;', statements)
        for table in ['auth.users', 'public.users', 'public.marketing_leads', 'public.enrollments']:
            self.assertIn(f'EXISTS (SELECT 1 FROM {table})', statements[1])
        result_sets = [s for s in statements if s.startswith('SELECT ')]
        self.assertEqual(len(result_sets), 1)
        self.assertIn("'4B-0'::text AS phase, 12 AS skenario_database_internal", result_sets[0])
        self.assertIn('@example.invalid', self.fixture)

    def test_09_fixture_exercises_non_admin_admin_trusted_and_policy_defense(self):
        for role in ['authenticated', 'service_role']:
            self.assertIn(f'SET LOCAL ROLE {role};', self.fixture)
        self.assertIn('ROW_COUNT', self.fixture)
        self.assertIn('EXCEPTION WHEN insufficient_privilege', self.fixture)
        self.assertIn("'role', 'authenticated'", self.fixture)
        self.assertIn('"role":"service_role"', self.fixture)
        self.assertIn("('{}'::jsonb)", self.fixture)
        self.assertIn("set_config('request.jwt.claim.sub', '', true)", self.fixture)
        self.assertIn("set_config('request.jwt.claim.role', '', true)", self.fixture)
        self.assertIn('CREATE POLICY fixture_enrollment_wide_update', self.fixture)
        self.assertIn('CREATE POLICY fixture_enrollment_wide_delete', self.fixture)
        self.assertIn('DROP POLICY fixture_enrollment_wide_update', self.fixture)
        self.assertIn('DROP POLICY fixture_enrollment_wide_delete', self.fixture)
        self.assertIn('v_rows <> 1', self.fixture)

    def test_10_previous_four_migrations_untouched(self):
        expected = {
            '20261019000001_marketing_security_phase1.sql': 'e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9',
            '20261019000002_marketing_rpc_security.sql': '131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19',
            '20261019000003_signup_role_and_crm_security.sql': 'ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649',
            '20261019000004_checkout_buyer_write_security.sql': '534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1',
        }
        for filename, digest in expected.items():
            with self.subTest(filename=filename):
                self.assertEqual(hashlib.sha256((ROOT / 'supabase/migrations' / filename).read_bytes()).hexdigest(), digest)


if __name__ == '__main__':
    unittest.main(verbosity=2)
