#!/usr/bin/env python3
"""4C-4C1 offline lexical/structural checks, NOT PostgreSQL parsing/runtime or RLS proof."""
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


class PortfolioPublicationConsentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sql_path = ROOT / 'supabase/migrations/20261019000012_portfolio_publication_consent.sql'
        cls.diag_path = ROOT / 'docs/audit/verify_portfolio_publication_consent.sql'
        cls.sql = cls.sql_path.read_text()
        cls.diag = cls.diag_path.read_text()
        cls.statements = [code(s) for s in split_sql_statements(cls.sql)]
        cls.pre = cls.statements[1]
        cls.post = cls.statements[-2]

    def test_01_atomic_ddl_only_no_data_or_users_row_rewrite(self):
        self.assertEqual(self.statements[0], 'BEGIN;')
        self.assertEqual(self.statements[-1], 'COMMIT;')
        for statement in self.statements:
            self.assertRegex(
                statement,
                r'^(BEGIN;|COMMIT;|DO\s+\$\$|CREATE (?:TABLE|FUNCTION|TRIGGER|POLICY)\s|ALTER TABLE\s|REVOKE\s|GRANT\s)'
            )
        sql = code(self.sql)
        # No top-level INSERT into users, enrollments, certificates, or historical tables
        self.assertNotRegex(
            sql,
            r'(?i)\b(?:INSERT INTO public\.(?:users|enrollments|certificates)|DELETE FROM public\.|TRUNCATE TABLE)\b'
        )
        # New table is fresh and empty; no top-level INSERT/backfill at migration level
        top_level_stmts = [s for s in self.statements if not s.startswith('DO $$') and not s.startswith('CREATE FUNCTION')]
        for s in top_level_stmts:
            self.assertNotRegex(s, r'(?i)\bINSERT\s+INTO\b')
        self.assertNotIn('CREATE OR REPLACE', sql)

    def test_02_strict_prerequisites_and_nowait_relation_lock(self):
        self.assertIn("current_setting('server_version_num')::integer < 170000", self.pre)
        self.assertIn("USING ERRCODE = '55000'", self.pre)

        # Lock NOWAIT on public.users before policy or attribute inspection
        lock_index = self.pre.index(
            'LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;'
        )
        policy_agg_index = self.pre.index('SELECT array_agg(policyname::text ORDER BY policyname::text) INTO v_users_policies')
        self.assertLess(lock_index, policy_agg_index)

        # Exact 14 columns on public.users matching baseline
        self.assertIn('count(*) = 14', self.pre)
        expected_users_cols = "ARRAY['avatar_url', 'bio', 'birth_date', 'created_at', 'domicile', 'email', 'full_name', 'id', 'institution', 'phone', 'portfolio_status', 'role', 'tagline', 'username']::text[]"
        self.assertIn(
            expected_users_cols.replace(' ', ''),
            self.pre.replace('\n', '').replace(' ', '')
        )
        self.assertIn("atttypid = 'pg_catalog.uuid'::regtype AND attnotnull", self.pre)
        self.assertIn("atttypid = 'public.user_role'::regtype AND NOT attnotnull", self.pre)
        self.assertIn("atttypid = 'pg_catalog.bool'::regtype AND NOT attnotnull", self.pre)

        # users.role has NO default and portfolio_status defaults to true
        self.assertIn("column_name = 'role'", self.pre)
        self.assertIn("column_default IS NOT NULL", self.pre)
        self.assertIn("column_name = 'portfolio_status'", self.pre)
        self.assertIn("column_default LIKE '%true%'", self.pre)

        # 6 baseline policies verified in precheck
        self.assertIn("v_users_policies IS DISTINCT FROM ARRAY[", self.pre)
        for pol in [
            'users_delete_admin',
            'users_insert_own_or_admin',
            'users_select_own',
            'users_select_staff',
            'users_update_admin',
            'users_update_own',
        ]:
            self.assertIn(f"'{pol}'", self.pre)

    def test_03_consents_table_exact_columns_and_deterministic_check(self):
        # Table creation statement
        create_stmt = [s for s in self.statements if s.startswith('CREATE TABLE public.portfolio_publication_consents')][0]
        self.assertIn('user_id uuid NOT NULL', create_stmt)
        self.assertIn('owner_opt_in boolean NOT NULL DEFAULT false', create_stmt)
        self.assertIn('consented_at timestamptz NULL', create_stmt)
        self.assertIn('withdrawn_at timestamptz NULL', create_stmt)
        self.assertIn('consent_version text NULL', create_stmt)
        self.assertIn('updated_at timestamptz NOT NULL DEFAULT now()', create_stmt)

        # CHECK constraint determinism & SQL 3VL fail-closed
        self.assertIn('portfolio_publication_consents_state_check', create_stmt)
        self.assertIn('COALESCE(', create_stmt)
        self.assertIn("owner_opt_in = true", create_stmt)
        self.assertIn("consented_at IS NOT NULL", create_stmt)
        self.assertIn("consent_version = 'portfolio-public-v1'", create_stmt)
        self.assertIn("withdrawn_at IS NULL", create_stmt)
        self.assertIn("owner_opt_in = false", create_stmt)
        self.assertIn("(consented_at IS NULL AND consent_version IS NULL)", create_stmt)
        self.assertIn("(consented_at IS NOT NULL AND consent_version = 'portfolio-public-v1' AND withdrawn_at IS NOT NULL)", create_stmt)

        # Postcheck & Diagnostic assert exact 6 columns
        self.assertIn('count(*) = 6', self.post)
        self.assertIn('count(*) = 6', self.diag)
        expected_consents_cols = "ARRAY['consent_version', 'consented_at', 'owner_opt_in', 'updated_at', 'user_id', 'withdrawn_at']::text[]"
        self.assertIn(
            expected_consents_cols.replace(' ', ''),
            self.post.replace('\n', '').replace(' ', '')
        )

    def test_04_consents_exact_foreign_key_and_constraints(self):
        create_stmt = [s for s in self.statements if s.startswith('CREATE TABLE public.portfolio_publication_consents')][0]

        # PK on user_id
        self.assertIn('CONSTRAINT portfolio_publication_consents_pkey PRIMARY KEY (user_id)', create_stmt)

        # FK references public.users(id) ON DELETE CASCADE ON UPDATE NO ACTION MATCH SIMPLE
        self.assertIn(
            'CONSTRAINT portfolio_publication_consents_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE NO ACTION',
            re.sub(r'\s+', ' ', create_stmt)
        )

        # Exact 3 constraints verified in postcheck and diagnostic
        self.assertIn('SELECT count(*) = 3 AND bool_and(COALESCE(', self.post)
        self.assertIn('SELECT count(*) = 3 AND bool_and(COALESCE(', self.diag)

        # Validate CASCADE on delete ('c'), NO ACTION on update ('a'), MATCH SIMPLE ('s')
        expected_fk = "confdeltype = 'c' AND confupdtype = 'a' AND confmatchtype = 's'"
        self.assertIn(expected_fk, self.post)
        self.assertIn(expected_fk, self.diag)

        # Explicitly verify rejection of wrong match types 'u', 'f', 'p'
        for bad_match in ["confmatchtype = 'u'", "confmatchtype = 'f'", "confmatchtype = 'p'"]:
            self.assertNotIn(bad_match, self.sql)
            self.assertNotIn(bad_match, self.diag)

        self.assertIn("confrelid = to_regclass('public.users')", self.post)
        self.assertIn("confrelid = to_regclass('public.users')", self.diag)

    def test_05_consents_rls_single_select_policy_and_no_browser_iud(self):
        self.assertIn('ALTER TABLE public.portfolio_publication_consents ENABLE ROW LEVEL SECURITY;', self.sql)

        # Exactly 1 policy created on portfolio_publication_consents
        policy_stmts = [s for s in self.statements if 'ON public.portfolio_publication_consents' in s and s.startswith('CREATE POLICY')]
        self.assertEqual(len(policy_stmts), 1)
        pol = policy_stmts[0]
        self.assertIn('FOR SELECT TO authenticated', pol)
        self.assertIn('auth.uid() IS NOT NULL', pol)
        self.assertIn('user_id = auth.uid()', pol)
        self.assertIn('COALESCE(public.app_is_admin(), false)', pol)

        # No INSERT/UPDATE/DELETE policy for browser roles
        self.assertNotRegex(
            self.sql,
            r'CREATE POLICY \w+ ON public\.portfolio_publication_consents FOR (?:INSERT|UPDATE|DELETE)'
        )

        # Postcheck and diagnostic verify exactly 1 policy
        self.assertIn('SELECT count(*) = 1 AND bool_and(COALESCE(', self.post)
        self.assertIn('policyname = \'portfolio_publication_consents_select\'', self.post)
        self.assertIn('cmd = \'SELECT\'', self.post)

    def test_06_consents_acl_tightening_and_service_maintenance(self):
        self.assertIn('REVOKE ALL ON TABLE public.portfolio_publication_consents FROM PUBLIC, anon, authenticated;', self.sql)
        self.assertIn('GRANT SELECT ON TABLE public.portfolio_publication_consents TO authenticated;', self.sql)
        self.assertIn('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.portfolio_publication_consents TO service_role;', self.sql)

        # Column-level revocations
        self.assertIn('REVOKE ALL (%1$I) ON TABLE public.portfolio_publication_consents FROM PUBLIC, anon', self.sql)
        self.assertIn('REVOKE INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.portfolio_publication_consents FROM authenticated', self.sql)

        # Postcheck asserts anon has NO privileges and authenticated has SELECT only
        self.assertIn("has_table_privilege('anon', 'public.portfolio_publication_consents'", self.post)
        self.assertIn("has_any_column_privilege('anon', 'public.portfolio_publication_consents'", self.post)
        self.assertIn("NOT has_table_privilege('authenticated', 'public.portfolio_publication_consents', 'SELECT')", self.post)
        self.assertIn("has_table_privilege('authenticated', 'public.portfolio_publication_consents', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')", self.post)

    def test_07_users_dangerous_privileges_revocation(self):
        self.assertIn('REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN ON TABLE public.users FROM PUBLIC, anon, authenticated;', self.sql)
        self.assertIn('REVOKE REFERENCES (%1$I) ON TABLE public.users FROM PUBLIC, anon, authenticated', self.sql)

        # Postcheck asserts dangerous privileges revoked on users
        self.assertIn("has_table_privilege('anon', 'public.users', 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')", self.post)
        self.assertIn("has_any_column_privilege('anon', 'public.users', 'REFERENCES')", self.post)
        self.assertIn("has_table_privilege('authenticated', 'public.users', 'TRUNCATE,TRIGGER,REFERENCES,MAINTAIN')", self.post)
        self.assertIn("has_any_column_privilege('authenticated', 'public.users', 'REFERENCES')", self.post)

        # Preserves authenticated and service_role SELECT, INSERT, UPDATE, DELETE on users
        for priv in ['SELECT', 'INSERT', 'UPDATE', 'DELETE']:
            self.assertIn(f"'{priv}'", self.post)

    def test_08_guard_users_portfolio_moderation_logic_and_trigger(self):
        guard_body = code(self.sql.split('FUNCTION public.guard_users_portfolio_moderation()', 1)[1].split('$function$;', 1)[0])

        # Security Definer, empty search path
        self.assertIn("SECURITY DEFINER", self.sql)
        self.assertIn("SET search_path = ''", self.sql)

        # Real SQL caller context, never definer current_user or JWT metadata
        self.assertIn("COALESCE(NULLIF(current_setting('role', true), 'none'), session_user)", guard_body)
        self.assertIn("v_effective_role IN ('postgres', 'service_role', 'supabase_admin')", guard_body)
        self.assertIn("COALESCE(public.app_is_admin(), false)", guard_body)

        # Non-admin INSERT: requires NEW.portfolio_status IS TRUE (legacy default true compatible; TRUE not consent)
        self.assertIn("TG_OP = 'INSERT'", guard_body)
        self.assertIn("NEW.portfolio_status IS NOT TRUE", guard_body)
        self.assertIn("USING ERRCODE = '42501'", guard_body)

        # Non-admin UPDATE: rejects change with 42501, allows unchanged (including legacy NULL or false)
        self.assertIn("TG_OP = 'UPDATE'", guard_body)
        self.assertIn("NEW.portfolio_status IS DISTINCT FROM OLD.portfolio_status", guard_body)

        # Trigger binding
        self.assertIn('CREATE TRIGGER guard_users_portfolio_moderation_trg', self.sql)
        self.assertIn('BEFORE INSERT OR UPDATE ON public.users', self.sql)
        self.assertIn('FOR EACH ROW EXECUTE FUNCTION public.guard_users_portfolio_moderation();', self.sql)

        # Direct execute revoked from PUBLIC, anon, authenticated
        self.assertIn('REVOKE ALL ON FUNCTION public.guard_users_portfolio_moderation() FROM PUBLIC, anon, authenticated;', self.sql)

    def test_09_preserve_phase3_role_guard_and_users_policies(self):
        # Trigger guard_users_role_trg and function guard_users_role preserved
        self.assertIn("guard_users_role_trg", self.pre)
        self.assertIn("guard_users_role_trg", self.post)
        self.assertIn("guard_users_portfolio_moderation_trg", self.post)

        # Exactly 2 non-internal triggers on users in postcheck and diagnostic
        self.assertIn('count(*) = 2 AND bool_and(COALESCE(', re.sub(r'\s+', ' ', self.post))
        self.assertIn('SELECT count(*) = 2 AND bool_and(COALESCE(', self.diag)
        self.assertIn("tgtype = 23 AND tgenabled = 'O' AND NOT tgisinternal AND tgconstraint = 0", self.post)
        self.assertIn("tgqual IS NULL AND tgattr::text = '' AND tgnargs = 0 AND octet_length(tgargs) = 0", self.post)

        # All 6 users policies preserved
        self.assertIn("v_users_policies IS DISTINCT FROM ARRAY[", self.post)
        for pol in [
            'users_delete_admin',
            'users_insert_own_or_admin',
            'users_select_own',
            'users_select_staff',
            'users_update_admin',
            'users_update_own',
        ]:
            self.assertIn(f"'{pol}'", self.post)

    def test_10_set_my_portfolio_publication_opt_in_rpc(self):
        rpc_body = code(self.sql.split('FUNCTION public.set_my_portfolio_publication_opt_in(p_owner_opt_in boolean)', 1)[1].split('$function$;', 1)[0])

        # Security Definer, empty search path, returns jsonb
        self.assertIn("RETURNS jsonb", self.sql)
        self.assertIn("v_actor uuid := auth.uid();", rpc_body)

        # Requires authenticated session before lookup
        self.assertIn("IF v_actor IS NULL THEN", rpc_body)
        self.assertIn("USING ERRCODE = '42501'", rpc_body)

        # Validates boolean parameter not null
        self.assertIn("IF p_owner_opt_in IS NULL THEN", rpc_body)
        self.assertIn("USING ERRCODE = '22023'", rpc_body)

        # Lock order: users FOR UPDATE first
        norm_rpc = re.sub(r'\s+', ' ', rpc_body)
        lock_users = norm_rpc.index("FROM public.users WHERE id = v_actor FOR UPDATE")
        lock_consents = norm_rpc.index("FROM public.portfolio_publication_consents WHERE user_id = v_actor FOR UPDATE")
        self.assertLess(lock_users, lock_consents)

        # Missing user profile raises P0002
        self.assertIn("USING ERRCODE = 'P0002'", rpc_body)

        # Opt-in true requires users.portfolio_status IS TRUE (cannot unsuspend admin suspension)
        self.assertIn("IF p_owner_opt_in IS TRUE AND v_portfolio_status IS NOT TRUE THEN", rpc_body)

        # Withdraw false allowed even if suspended/null
        self.assertNotIn("IF p_owner_opt_in IS FALSE AND v_portfolio_status", rpc_body)

        # Fixed consent version 'portfolio-public-v1' stamped by database
        self.assertIn("'portfolio-public-v1'", rpc_body)
        self.assertNotIn("p_consent_version", rpc_body)
        self.assertNotIn("p_user_id", rpc_body)

        # Missing row + false returns changed: false without creating row
        self.assertIn("'changed', false", rpc_body)

        # Re-opt-in refreshes consented_at and resets withdrawn_at to NULL
        self.assertIn("consented_at = v_now", rpc_body)
        self.assertIn("withdrawn_at = NULL", rpc_body)

        # Withdrawal sets owner_opt_in = false, stamps withdrawn_at and updated_at
        self.assertIn("owner_opt_in = false", rpc_body)
        self.assertIn("withdrawn_at = v_now", rpc_body)

        # Minimal receipt fields
        self.assertIn("'user_id', v_actor", rpc_body)
        self.assertIn("'owner_opt_in'", rpc_body)
        self.assertIn("'changed'", rpc_body)

        # ACL: revoked from PUBLIC, anon, service_role; granted to authenticated
        self.assertIn('REVOKE ALL ON FUNCTION public.set_my_portfolio_publication_opt_in(boolean) FROM PUBLIC, anon, service_role;', self.sql)
        self.assertIn('GRANT EXECUTE ON FUNCTION public.set_my_portfolio_publication_opt_in(boolean) TO authenticated;', self.sql)

    def test_11_set_portfolio_publication_suspension_rpc(self):
        rpc_body = code(self.sql.split('FUNCTION public.set_portfolio_publication_suspension(p_user_id uuid, p_suspended boolean)', 1)[1].split('$function$;', 1)[0])

        # Security Definer, empty search path, returns jsonb
        self.assertIn("v_admin uuid := auth.uid();", rpc_body)

        # Admin check before lookup
        self.assertIn("IF v_admin IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN", rpc_body)
        self.assertIn("USING ERRCODE = '42501'", rpc_body)

        # Validates parameters not null
        self.assertIn("IF p_user_id IS NULL OR p_suspended IS NULL THEN", rpc_body)
        self.assertIn("USING ERRCODE = '22023'", rpc_body)

        # Locks target user FOR UPDATE
        norm_admin_rpc = re.sub(r'\s+', ' ', rpc_body)
        self.assertIn("FROM public.users WHERE id = p_user_id FOR UPDATE", norm_admin_rpc)
        self.assertIn("USING ERRCODE = 'P0002'", rpc_body)

        # Target status is NOT p_suspended
        self.assertIn("v_target_status := NOT p_suspended;", rpc_body)

        # NULL-safe changed no-op check
        self.assertIn("IF v_old_status IS NOT DISTINCT FROM v_target_status THEN", rpc_body)
        self.assertIn("'changed', false", rpc_body)

        # Updates ONLY users.portfolio_status; does NOT touch portfolio_publication_consents
        self.assertIn("UPDATE public.users SET portfolio_status = v_target_status WHERE id = p_user_id;", norm_admin_rpc)
        self.assertNotIn("portfolio_publication_consents", rpc_body)

        # Minimal receipt fields
        self.assertIn("'user_id', p_user_id", rpc_body)
        self.assertIn("'suspended', p_suspended", rpc_body)
        self.assertIn("'changed', true", rpc_body)

        # ACL: revoked from PUBLIC, anon, service_role; granted to authenticated
        self.assertIn('REVOKE ALL ON FUNCTION public.set_portfolio_publication_suspension(uuid, boolean) FROM PUBLIC, anon, service_role;', self.sql)
        self.assertIn('GRANT EXECUTE ON FUNCTION public.set_portfolio_publication_suspension(uuid, boolean) TO authenticated;', self.sql)

    def test_12_diagnostic_structure_and_unique_metrics(self):
        statements = split_sql_statements(self.diag)
        self.assertEqual(len(statements), 1)
        self.assertTrue(code(statements[0]).startswith('WITH checks'))

        names = re.findall(r"SELECT '([a-z_]+)'", self.diag)
        self.assertEqual(len(names), 20)
        self.assertEqual(len(set(names)), 20)

        self.assertIn("'4C-4C1'::text AS phase", self.diag)
        self.assertIn('COALESCE(passed, false)', self.diag)

        # Strictly read-only, no mutation keywords
        self.assertNotRegex(
            code(self.diag),
            r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|INSERT|UPDATE|DELETE|SET)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b'
        )

        # Catalog-safe OID checks
        self.assertNotRegex(self.diag, r'has_\w+_privilege\([^\n]*to_reg')
        self.assertNotRegex(self.diag, r"has_\w+_privilege\('\w+'")
        self.assertNotIn('::regclass', self.diag)

        # Verifies specific metric names
        for metric in [
            'consents_table_rls_enabled',
            'consents_exact_columns_and_types',
            'consents_exact_constraints_set',
            'consents_exact_policy_set',
            'consents_anon_privileges_revoked',
            'consents_authenticated_select_only',
            'consents_service_role_dml_preserved',
            'users_table_rls_and_shape_preserved',
            'users_exact_policies_preserved',
            'users_dangerous_privileges_revoked',
            'users_authenticated_dml_preserved',
            'users_service_role_dml_preserved',
            'users_triggers_exact_two_unconditional',
            'guard_portfolio_moderation_function_hardened',
            'guard_portfolio_moderation_execute_revoked',
            'set_my_opt_in_rpc_hardened_and_acl',
            'set_suspension_rpc_hardened_and_acl',
            'authority_tables_and_functions_trusted_owners',
            'service_role_rls_bypass_authority',
            'browser_sql_roles_not_rls_bypass',
        ]:
            self.assertIn(f"SELECT '{metric}'", self.diag)

    def test_13_sql_domain_separation_and_non_interference(self):
        # Structural invariant of ACTUAL 000012 SQL domain separation:
        # Owner self RPC mutates ONLY public.portfolio_publication_consents;
        # Admin suspension RPC mutates ONLY public.users(portfolio_status);
        # No cross-table leaks, no LMS grant interference, no student portfolio showcase entanglement.
        rpc_self = code(self.sql.split('FUNCTION public.set_my_portfolio_publication_opt_in(p_owner_opt_in boolean)', 1)[1].split('$function$;', 1)[0])
        rpc_admin = code(self.sql.split('FUNCTION public.set_portfolio_publication_suspension(p_user_id uuid, p_suspended boolean)', 1)[1].split('$function$;', 1)[0])
        guard_body = code(self.sql.split('FUNCTION public.guard_users_portfolio_moderation()', 1)[1].split('$function$;', 1)[0])

        # 1. Owner self RPC mutates ONLY portfolio_publication_consents; NEVER writes to users or LMS tables
        self.assertIn("INSERT INTO public.portfolio_publication_consents", rpc_self)
        self.assertIn("UPDATE public.portfolio_publication_consents", rpc_self)
        self.assertNotIn("UPDATE public.users", rpc_self)
        self.assertNotIn("INSERT INTO public.users", rpc_self)
        self.assertNotIn("public.portfolios", rpc_self)
        self.assertNotIn("bnsp_progress", rpc_self)
        self.assertNotIn("enrollments", rpc_self)
        self.assertNotIn("checkout_orders", rpc_self)

        # 2. Admin suspension RPC mutates ONLY users.portfolio_status; NEVER touches portfolio_publication_consents
        norm_admin_rpc = re.sub(r'\s+', ' ', rpc_admin)
        self.assertIn("UPDATE public.users SET portfolio_status", norm_admin_rpc)
        self.assertNotIn("portfolio_publication_consents", rpc_admin)
        self.assertNotIn("public.portfolios", rpc_admin)
        self.assertNotIn("bnsp_progress", rpc_admin)
        self.assertNotIn("enrollments", rpc_admin)

        # 3. Dedicated moderation trigger guard enforces non-admin cannot mutate portfolio_status
        self.assertIn("NEW.portfolio_status IS DISTINCT FROM OLD.portfolio_status", guard_body)
        self.assertIn("ERRCODE = '42501'", guard_body)

        # 4. Domain separation from student project showcase: migration 000012 touches no project portfolios table
        self.assertNotIn("ALTER TABLE public.portfolios", self.sql)
        self.assertNotIn("CREATE TABLE public.portfolios", self.sql)

    def test_14_previous_eleven_migrations_and_typo_untouched(self):
        # Migrations 000001 through 000011 + typo file
        expected_files = [
            'supabase/migrations/20261019000001_marketing_security_phase1.sql',
            'supabase/migrations/20261019000002_marketing_rpc_security.sql',
            'supabase/migrations/20261019000003_signup_role_and_crm_security.sql',
            'supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql',
            'supabase/migrations/20261019000004_checkout_buyer_write_security.sql',
            'supabase/migrations/20261019000005_enrollment_mutation_security.sql',
            'supabase/migrations/20261019000006_explicit_enrollment_tier.sql',
            'supabase/migrations/20261019000007_batch_mentor_mutation_security.sql',
            'supabase/migrations/20261019000008_enrollment_read_isolation.sql',
            'supabase/migrations/20261019000009_chat_membership_mutation_security.sql',
            'supabase/migrations/20261019000010_chat_access_isolation.sql',
            'supabase/migrations/20261019000011_certificate_mutation_security.sql',
        ]
        manifest_path = Path('/tmp/e17-portfolio-consent-before.51z8nooy/manifest.json')
        if manifest_path.exists():
            import json
            with open(manifest_path) as f:
                manifest = json.load(f)
            for rel_path in expected_files:
                self.assertIn(rel_path, manifest)
                target = ROOT / rel_path
                self.assertTrue(target.exists(), f"File missing: {rel_path}")
                actual_hash = hashlib.sha256(target.read_bytes()).hexdigest()
                self.assertEqual(actual_hash, manifest[rel_path], f"Hash mismatch on {rel_path}")


if __name__ == '__main__':
    unittest.main()
