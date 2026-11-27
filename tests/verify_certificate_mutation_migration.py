#!/usr/bin/env python3
"""4C-4A offline lexical/structural checks, NOT PostgreSQL parsing/runtime or RLS proof."""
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


class CertificateMutationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql_path = ROOT / 'supabase/migrations/20261019000011_certificate_mutation_security.sql'
        cls.diag_path = ROOT / 'docs/audit/verify_certificate_mutation_security.sql'
        cls.sql = cls.sql_path.read_text()
        cls.diag = cls.diag_path.read_text()
        cls.statements = [code(s) for s in split_sql_statements(cls.sql)]
        cls.pre = cls.statements[1]
        cls.post = cls.statements[-2]
        cls.body = code(cls.sql.split('AS $function$', 1)[1].split('$function$;', 1)[0])

    def test_01_atomic_ddl_only_no_data_or_schema_rewrites(self):
        self.assertEqual(self.statements[0], 'BEGIN;')
        self.assertEqual(self.statements[-1], 'COMMIT;')
        for statement in self.statements:
            self.assertRegex(
                statement,
                r'^(BEGIN;|COMMIT;|DO\s+\$\$|CREATE (?:FUNCTION|TRIGGER|POLICY)\s|DROP POLICY\s|REVOKE\s)'
            )
        sql = code(self.sql)
        self.assertNotRegex(
            sql,
            r'(?i)\b(?:INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE TABLE|ALTER TABLE|CREATE TABLE|GRANT\s)'
        )
        self.assertNotIn('CASCADE', sql.upper())
        self.assertNotIn('CREATE OR REPLACE', sql)

    def test_02_precheck_relation_locks_table_shape_and_version(self):
        self.assertIn("current_setting('server_version_num')::integer < 170000", self.pre)
        self.assertIn("USING ERRCODE = '55000'", self.pre)

        # Lock NOWAIT on certificates, enrollments, and users before policy/attribute inspection
        lock_index = self.pre.index(
            'LOCK TABLE public.certificates, public.enrollments, public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
        )
        policy_agg_index = self.pre.index('SELECT array_agg(policyname::text')
        self.assertLess(lock_index, policy_agg_index)

        # Exact 11 columns, unbounded varchar, no identity/generated columns
        self.assertIn('count(*) = 11', self.pre)
        self.assertIn(
            "ARRAY['certificate_number', 'enrollment_id', 'id', 'issued_at', 'manual_image_url', 'pdf_url', 'revoked_at', 'revoked_by', 'revoked_reason', 'status', 'verification_code']::text[]",
            self.pre
        )
        for fragment in [
            "attidentity = '' AND attgenerated = '' AND atttypmod = -1",
            "atttypid = 'pg_catalog.uuid'::regtype AND attnotnull",
            "atttypid = 'pg_catalog.uuid'::regtype AND NOT attnotnull",
            "atttypid = 'pg_catalog.varchar'::regtype AND attnotnull",
            "atttypid = 'pg_catalog.text'::regtype AND attnotnull",
            "atttypid = 'pg_catalog.timestamptz'::regtype AND NOT attnotnull",
        ]:
            self.assertIn(fragment, self.pre)

    def test_03_precheck_exact_constraints_set_and_foreign_keys(self):
        # Exactly 6 constraints in both precheck and diagnostic: 1 PK + 3 UNIQUE + 2 FK
        self.assertIn('SELECT count(*) = 6 AND bool_and(COALESCE(', self.pre)
        self.assertIn('SELECT count(*) = 6 AND bool_and(COALESCE(', self.diag)
        self.assertIn('convalidated AND NOT condeferrable AND NOT condeferred', self.pre)
        self.assertIn('convalidated AND NOT condeferrable AND NOT condeferred', self.diag)
        for con in [
            'certificates_pkey',
            'certificates_certificate_number_key',
            'certificates_enrollment_id_key',
            'certificates_verification_code_key',
            'certificates_enrollment_id_fkey',
            'certificates_revoked_by_fkey',
        ]:
            self.assertIn(f"conname = '{con}'", self.pre)
            self.assertIn(f"conname = '{con}'", self.diag)

        # Validate NO ACTION on UPDATE + DELETE, matchsimple ('s' in PostgreSQL catalog)
        expected_fk_match = "confdeltype = 'a' AND confupdtype = 'a' AND confmatchtype = 's'"
        self.assertIn(expected_fk_match, self.pre)
        self.assertIn(expected_fk_match, self.diag)

        # Explicitly verify rejection of wrong match types 'u', 'f', 'p'
        for bad_match in ["confmatchtype = 'u'", "confmatchtype = 'f'", "confmatchtype = 'p'"]:
            self.assertNotIn(bad_match, self.sql)
            self.assertNotIn(bad_match, self.diag)

        self.assertIn("confrelid = to_regclass('public.enrollments')", self.pre)
        self.assertIn("confrelid = to_regclass('public.users')", self.pre)

    def test_04_precheck_entire_baseline_policy_set(self):
        self.assertIn('v_policies IS DISTINCT FROM ARRAY[', self.pre)
        for action in ['insert', 'update', 'delete', 'select']:
            self.assertIn(f'Allow {action} for authenticated users', self.pre)
            self.assertIn(f"THEN '{action.upper()}'", self.pre)
        for fragment in [
            "permissive = 'PERMISSIVE'",
            "roles = ARRAY['authenticated']::name[]",
            'qual IS NULL',
            'with_check IS NULL',
            "COALESCE(qual, '')",
            "COALESCE(with_check, '')",
            "IN ('app_is_lms_member', 'public.app_is_lms_member')",
        ]:
            self.assertIn(fragment, self.pre)

    def test_05_precheck_phase3_role_guard_and_unconditional_triggers(self):
        # Helper app_is_admin() and trigger guard_users_role() contracts
        for fragment in [
            "to_regprocedure('public.app_is_admin()')",
            "to_regprocedure('public.guard_users_role()')",
            'p.prosecdef',
            "p.prorettype = 'pg_catalog.bool'::regtype",
            "p.prorettype = 'pg_catalog.trigger'::regtype",
            "p.pronargs = 0",
            "l.lanname = 'sql'",
            "l.lanname = 'plpgsql'",
            "('search_path=\"\"' = ANY(p.proconfig) OR 'search_path=' = ANY(p.proconfig))",
            "has_function_privilege('authenticated', 'public.app_is_admin()', 'EXECUTE')",
        ]:
            self.assertIn(fragment, self.pre)

        # Phase 3 guard_users_role_trg must be unconditional with zero trigger args
        for fragment in [
            "tg.tgname = 'guard_users_role_trg'",
            "tg.tgtype = 23",
            "tg.tgenabled = 'O'",
            "NOT tg.tgisinternal",
            "tg.tgconstraint = 0",
            "tg.tgqual IS NULL",
            "tg.tgattr::text = ''",
            "tg.tgnargs = 0",
            "octet_length(tg.tgargs) = 0",
        ]:
            self.assertIn(fragment, self.pre)
            self.assertIn(fragment, self.diag)

    def test_06_precheck_trusted_owners_and_service_role_bypass(self):
        # Migration executor BYPASSRLS
        self.assertIn("(rolsuper OR rolbypassrls)", self.pre)

        # service_role must have actual RLS bypass authority in precheck
        self.assertIn("rolname = 'service_role' AND (rolsuper OR rolbypassrls)", self.pre)

        # anon & authenticated must NOT be superuser or bypassrls
        self.assertIn("rolname IN ('anon', 'authenticated') AND (rolsuper OR rolbypassrls)", self.pre)

        # All 3 authority tables must have trusted owners in precheck
        self.assertIn("WHERE c.oid IN (\n      to_regclass('public.certificates'),\n      to_regclass('public.enrollments'),\n      to_regclass('public.users')\n    )", self.pre)

        # Functions app_is_admin and guard_users_role owners must have bypassrls in precheck
        self.assertIn("p.oid = to_regprocedure('public.app_is_admin()') AND (r.rolsuper OR r.rolbypassrls)", self.pre)
        self.assertIn("p.oid = to_regprocedure('public.guard_users_role()') AND (r.rolsuper OR r.rolbypassrls)", self.pre)

        # Browser roles must NOT own or inherit ownership of authority tables or functions in precheck
        self.assertIn("pg_has_role(r.oid, c.relowner, 'MEMBER')", self.pre)
        self.assertIn("pg_has_role(r.oid, p.proowner, 'MEMBER')", self.pre)

    def test_07_partial_or_replayed_objects_refused_before_create(self):
        self.assertIn("to_regprocedure('public.guard_certificate_mutation()') IS NOT NULL", self.pre)
        self.assertIn('AND NOT tgisinternal', self.pre)
        self.assertIn("policyname IN ('certificates_admin_insert', 'certificates_admin_update', 'certificates_admin_delete')", self.pre)
        self.assertLess(self.sql.index('Guard/trigger/policy baru certificates sudah ada'), self.sql.index('CREATE FUNCTION'))
        self.assertNotIn('IF NOT EXISTS', '\n'.join(self.statements[2:]))

    def test_08_guard_uses_real_sql_context_and_unconditional_trigger(self):
        self.assertRegex(self.sql, r"SECURITY DEFINER\s+SET search_path = ''")
        for fragment in [
            "COALESCE(NULLIF(current_setting('role', true), 'none'), session_user)",
            "NOT IN ('postgres', 'service_role', 'supabase_admin')",
            'auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false)',
            "USING ERRCODE = '42501'",
        ]:
            self.assertIn(fragment, self.body)
        for forbidden in ['current_user', 'request.jwt', 'user_metadata', 'EXCEPTION WHEN']:
            self.assertNotIn(forbidden, self.body)

        # Trigger binding
        self.assertIn('BEFORE INSERT OR UPDATE OR DELETE ON public.certificates', self.sql)
        self.assertIn('FOR EACH ROW EXECUTE FUNCTION public.guard_certificate_mutation();', self.sql)
        self.assertIn("IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;", self.body)
        self.assertIn('RETURN NEW;', self.body)

    def test_09_only_three_mutation_policies_replaced_select_untouched(self):
        dropped = re.findall(r'DROP POLICY "([^"]+)" ON public.certificates;', code(self.sql))
        self.assertEqual(
            dropped,
            [f'Allow {a} for authenticated users' for a in ['insert', 'update', 'delete']]
        )
        self.assertEqual(len(re.findall(r'CREATE POLICY certificates_admin_', self.sql)), 3)
        self.assertNotRegex(code(self.sql), r'(?i)(?:CREATE|DROP|ALTER) POLICY[^;]*\b(?:SELECT|ALL)\b')
        guard = '(auth.uid() IS NOT NULL AND public.app_is_admin())'
        for fragment in [
            f'FOR INSERT TO authenticated\n  WITH CHECK {guard}',
            f'FOR UPDATE TO authenticated\n  USING {guard}\n  WITH CHECK {guard}',
            f'FOR DELETE TO authenticated\n  USING {guard}',
        ]:
            self.assertIn(fragment, self.sql)

    def test_10_table_and_column_privileges_revocation(self):
        sql = code(self.sql)
        self.assertRegex(
            sql,
            r'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public.certificates FROM PUBLIC, anon;'
        )
        self.assertRegex(
            sql,
            r'REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN\s+ON TABLE public.certificates FROM authenticated;'
        )
        self.assertIn('REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.certificates FROM PUBLIC, anon', sql)
        self.assertIn('REVOKE REFERENCES (%1$I) ON TABLE public.certificates FROM authenticated', sql)
        self.assertIn('REVOKE ALL ON FUNCTION public.guard_certificate_mutation() FROM PUBLIC, anon, authenticated;', sql)
        self.assertNotRegex(sql, r'REVOKE[^;]*(?:INSERT|UPDATE|DELETE)[^;]*FROM authenticated;')

    def test_11_postcheck_effective_grants_and_invariance(self):
        for fragment in [
            "has_table_privilege('anon'",
            "has_any_column_privilege('anon'",
            "has_table_privilege('authenticated'",
            "has_any_column_privilege('authenticated'",
            "has_function_privilege('anon'",
            "has_function_privilege('authenticated'",
            "ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']",
            "has_table_privilege('service_role', 'public.certificates', v_privilege)",
            "has_table_privilege('authenticated', 'public.certificates', v_privilege)",
            "USING ERRCODE = '55000'",
            "v_policies IS DISTINCT FROM ARRAY[",
            "'Allow select for authenticated users', 'certificates_admin_delete',",
            "tgname = 'guard_certificate_mutation_trg'",
            "tgtype = 31 AND tgenabled = 'O'",
            "NOT tgisinternal AND tgconstraint = 0 AND tgqual IS NULL AND tgattr::text = ''",
            "tgnargs = 0 AND octet_length(tgargs) = 0",
            "to_regprocedure('public.guard_certificate_mutation()')",
            "to_regprocedure('public.app_is_admin()')",
            "to_regprocedure('public.guard_users_role()')",
            "to_regclass('public.certificates')",
            "to_regclass('public.enrollments')",
            "to_regclass('public.users')",
            "bool_and(rolsuper OR rolbypassrls) FROM pg_roles WHERE rolname = 'service_role'",
            "(r.rolsuper OR r.rolbypassrls)",
            "pg_has_role(r.oid, c.relowner, 'MEMBER')",
            "pg_has_role(r.oid, p.proowner, 'MEMBER')",
        ]:
            self.assertIn(fragment, self.post)

    def test_12_diagnostic_structure_and_unique_metrics(self):
        statements = split_sql_statements(self.diag)
        self.assertEqual(len(statements), 1)
        self.assertTrue(code(statements[0]).startswith('WITH checks'))
        names = re.findall(r"SELECT '([a-z_]+)'", self.diag)
        self.assertEqual(len(names), 18)
        self.assertEqual(len(set(names)), 18)
        self.assertIn("'4C-4A'::text AS phase", self.diag)
        self.assertIn('COALESCE(passed, false)', self.diag)
        self.assertNotRegex(
            code(self.diag),
            r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|INSERT|UPDATE|DELETE|SET)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b'
        )

        # Verify missing object gating & per-row COALESCE checks in diagnostic
        for fragment in [
            'count(*) = 4 AND bool_and',
            'count(*) = 6 AND bool_and',
            'count(*) = 1 AND bool_and',
            "NOT tgisinternal AND tgconstraint = 0 AND tgqual IS NULL AND tgattr::text = '' AND tgnargs = 0 AND octet_length(tgargs) = 0",
            "NOT tg.tgisinternal AND tg.tgconstraint = 0 AND tg.tgqual IS NULL AND tg.tgattr::text = '' AND tg.tgnargs = 0 AND octet_length(tg.tgargs) = 0",
            "confdeltype = 'a' AND confupdtype = 'a' AND confmatchtype = 's'",
            "permissive = 'PERMISSIVE'",
            "roles = ARRAY['authenticated']::name[]",
            'auth.uidISNOTNULLANDapp_is_admin',
            'legacy_select_policy_preserved_not_isolated',
            'JOIN pg_roles',
            'FROM pg_proc p',
            'FROM pg_class c',
            'has_function_privilege(a.oid, p.oid',
            'has_table_privilege(r.oid, c.oid',
            'has_any_column_privilege(r.oid, c.oid',
            "SELECT 'service_role_rls_bypass_authority'",
            "SELECT 'authority_tables_and_functions_trusted_owners'",
            "SELECT 'browser_sql_roles_not_rls_bypass'",
        ]:
            self.assertIn(fragment, self.diag)
        self.assertNotRegex(self.diag, r'has_\w+_privilege\([^\n]*to_reg')
        self.assertNotRegex(self.diag, r"has_\w+_privilege\('\w+'")
        self.assertNotIn('::regclass', self.diag)

    def test_13_existing_certificate_writers_inventory(self):
        manager_file = ROOT / 'src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx'
        admin_cert_page = ROOT / 'src/app/(lms)/(dashboard)/admin/certificates/page.tsx'

        manager_text = manager_file.read_text()
        admin_cert_text = admin_cert_page.read_text()

        # Fase 2 langkah 4: browser tidak lagi menulis tabel certificates.
        # Penerbitan lewat Server Action issueBatchCertificates (RPC admin_issue_certificate),
        # pencabutan lewat revokeCertificate (RPC admin_revoke_certificate).
        self.assertIn('issueBatchCertificates(batchId)', manager_text)
        self.assertNotIn('.insert({', manager_text)
        self.assertNotIn('Math.random', manager_text)
        self.assertIn('revokeCertificate(selectedCert.id', admin_cert_text)
        self.assertNotRegex(admin_cert_text, r"from\('certificates'\)\s*\.update")

    def test_14_reviewed_predecessor_cohort_and_typo(self):
        # Preserves immutable pins 1-4, 7-10; pins reviewed predecessor cohort 5-6 after DB-A6 hardening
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
            '20261019000010_chat_access_isolation.sql': 'a90d2e14f21ceef8a22623b393f3ec37a38303530941a3f0a47dad46802b1517',
        }
        for name, expected in hashes.items():
            with self.subTest(migration=name):
                self.assertEqual(
                    hashlib.sha256((ROOT / 'supabase/migrations' / name).read_bytes()).hexdigest(),
                    expected
                )


if __name__ == '__main__':
    unittest.main(verbosity=2)
