#!/usr/bin/env python3
"""
tests/verify_signup_migration.py
Repeatable Offline Verification for Signup Role & CRM Security Migration (Phase 3)

Tests:
1. Migration 20261019000003_signup_role_and_crm_security.sql structure:
   - Precheck fail-closed assertions: enum labels, users.role udt and nullable,
     all 4 target functions to_regprocedure, 3 triggers active (O) and correctly bound.
   - ALTER TABLE public.users ALTER COLUMN role DROP DEFAULT.
   - handle_new_user ignores raw_user_meta_data role, sets role = NULL, SET search_path = ''.
   - guard_users_role uses trusted SQL role current_setting('role', true) / session_user,
     never current_user, never auth.uid() IS NULL bypass, rejects non-NULL INSERT and role change UPDATE with 42501.
   - handle_marketing_signup uses valid source 'web_register', preserves CRM fields on conflict, SET search_path = ''.
   - ensure_marketing_profile checks auth.uid() IS NULL (42501), only creates lead when role IS NULL, SET search_path = ''.
   - ACL revokes from PUBLIC and anon for trigger functions and ensure_marketing_profile.
   - Atomic transaction enclosure (BEGIN ... COMMIT).
2. Frontend signup metadata static inspection:
   - pembeli/register/page.tsx sends signup_source: 'marketing' and NO role.
   - CheckoutLoginModal.tsx sends signup_source: 'marketing' and NO role.
   - CheckoutLoginModal.tsx has NO browser-side users.upsert.
3. Verification SQL inspection (docs/audit/verify_signup_role_and_crm_security.sql):
   - Single top-level SELECT statement (zero DDL/mutations).
   - Contains all 10 expected metric identifiers in expected_metrics CTE.
4. Staging regression SQL inspection (docs/audit/staging_signup_role_regression.sql):
   - Atomic transaction starting with BEGIN; and ending with ROLLBACK;.
   - Simulates unprivileged context via SET LOCAL ROLE authenticated.
   - Uses RFC safe fixture domain @example.invalid.
"""

import os
import sys
import re
import unittest

repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(repo_root, "scripts"))
from prepare_staging_baseline import split_sql_statements

class TestSignupMigrationVerification(unittest.TestCase):
  @classmethod
  def setUpClass(cls):
    cls.migration_path = os.path.join(
      repo_root, "supabase", "migrations", "20261019000003_signup_role_and_crm_security.sql"
    )
    with open(cls.migration_path, "r", encoding="utf-8") as f:
      cls.migration_sql = f.read()

    cls.register_page_path = os.path.join(
      repo_root, "src", "app", "[locale]", "(marketing)", "pembeli", "register", "page.tsx"
    )
    with open(cls.register_page_path, "r", encoding="utf-8") as f:
      cls.register_code = f.read()

    cls.modal_page_path = os.path.join(
      repo_root, "src", "components", "marketing", "sections", "CheckoutLoginModal.tsx"
    )
    with open(cls.modal_page_path, "r", encoding="utf-8") as f:
      cls.modal_code = f.read()

    cls.verify_sql_path = os.path.join(
      repo_root, "docs", "audit", "verify_signup_role_and_crm_security.sql"
    )
    with open(cls.verify_sql_path, "r", encoding="utf-8") as f:
      cls.verify_sql = f.read()

    cls.regression_sql_path = os.path.join(
      repo_root, "docs", "audit", "staging_signup_role_regression.sql"
    )
    with open(cls.regression_sql_path, "r", encoding="utf-8") as f:
      cls.regression_sql = f.read()

  def test_01_atomic_transaction_and_prechecks(self):
    """Verifies atomic BEGIN ... COMMIT and fail-closed precheck block."""
    lines = [l.strip() for l in self.migration_sql.splitlines() if l.strip() and not l.strip().startswith("--")]
    self.assertEqual(lines[0], "BEGIN;", "Migration must start with BEGIN;")
    self.assertEqual(lines[-1], "COMMIT;", "Migration must end with COMMIT;")

    # Enum labels checked
    self.assertIn("user_role", self.migration_sql)
    self.assertIn("'admin', 'mentor', 'siswa'", self.migration_sql)

    # users.role udt and nullable checked
    self.assertIn("is_nullable", self.migration_sql)
    self.assertIn("udt_name", self.migration_sql)
    self.assertIn("v_role_schema IS DISTINCT FROM 'public'", self.migration_sql)
    self.assertIn("tg.tgtype = 23", self.migration_sql)
    self.assertEqual(self.migration_sql.count("tg.tgtype = 5"), 2)

    # Constraint checked
    self.assertIn("marketing_leads_source_check", self.migration_sql)

    # 4 functions to_regprocedure checked
    self.assertIn("to_regprocedure('public.handle_new_user()')", self.migration_sql)
    self.assertIn("to_regprocedure('public.guard_users_role()')", self.migration_sql)
    self.assertIn("to_regprocedure('public.handle_marketing_signup()')", self.migration_sql)
    self.assertIn("to_regprocedure('public.ensure_marketing_profile()')", self.migration_sql)

    # 3 triggers checked enabled ('O') and bound
    self.assertIn("guard_users_role_trg", self.migration_sql)
    self.assertIn("on_auth_user_created", self.migration_sql)
    self.assertIn("on_marketing_signup", self.migration_sql)
    self.assertIn("tgenabled = 'O'", self.migration_sql)

  def test_02_alter_users_role_drop_default(self):
    """Verifies users.role default is dropped via DROP DEFAULT (guaranteeing SQL NULL metadata)."""
    pattern = r"ALTER\s+TABLE\s+public\.users\s+ALTER\s+COLUMN\s+role\s+DROP\s+DEFAULT\s*;"
    match = re.search(pattern, self.migration_sql, re.IGNORECASE)
    self.assertIsNotNone(match, "ALTER TABLE public.users ALTER COLUMN role DROP DEFAULT missing")

  def test_03_handle_new_user_definition(self):
    """Verifies handle_new_user sets role NULL, ignores user_metadata.role, sets search_path = ''."""
    self.assertIn("SET search_path = ''", self.migration_sql)
    func_pattern = r"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.handle_new_user\s*\(\s*\)\s*RETURNS\s+trigger.*?AS\s+\$function\$(.*?)\$function\$;"
    match = re.search(func_pattern, self.migration_sql, re.DOTALL)
    self.assertIsNotNone(match, "handle_new_user function not found")
    body = match.group(1)

    self.assertIn("NULL", body)
    self.assertNotIn("raw_user_meta_data->>'role'", body)
    self.assertNotIn("user_metadata->>'role'", body)

  def test_04_guard_users_role_security_logic(self):
    """Verifies guard_users_role security properties and trusted role context."""
    func_pattern = r"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.guard_users_role\s*\(\s*\)\s*RETURNS\s+trigger.*?AS\s+\$function\$(.*?)\$function\$;"
    match = re.search(func_pattern, self.migration_sql, re.DOTALL)
    self.assertIsNotNone(match, "guard_users_role function not found")
    body = match.group(1)

    # Trusted role context
    self.assertIn("current_setting('role', true)", body)
    self.assertIn("session_user", body)
    self.assertIn("service_role", body)
    self.assertIn("public.app_is_admin()", body)

    # Never trust current_user in SECURITY DEFINER
    self.assertNotIn("current_user = 'postgres'", body)
    self.assertNotIn("current_user =", body)

    # Never allow auth.uid() is null to bypass
    self.assertNotIn("if auth.uid() is null then\n    return new;", body.lower())
    self.assertNotIn("if auth.uid() is null then return new;", body.lower())

    # Reject non-admin INSERT with non-NULL role
    self.assertIn("TG_OP = 'INSERT'", body)
    self.assertIn("NEW.role IS NOT NULL", body)
    self.assertIn("42501", body)

    # Reject non-admin UPDATE changing role
    self.assertIn("TG_OP = 'UPDATE'", body)
    self.assertIn("NEW.role IS DISTINCT FROM OLD.role", body)

  def test_05_handle_marketing_signup_valid_source_and_idempotency(self):
    """Verifies handle_marketing_signup uses valid 'web_register' source and idempotent update."""
    func_pattern = r"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.handle_marketing_signup\s*\(\s*\)\s*RETURNS\s+trigger.*?AS\s+\$function\$(.*?)\$function\$;"
    match = re.search(func_pattern, self.migration_sql, re.DOTALL)
    self.assertIsNotNone(match, "handle_marketing_signup function not found")
    body = match.group(1)

    self.assertIn("'web_register'", body)
    self.assertNotIn("'register'", body)

    self.assertIn("ON CONFLICT (email) DO UPDATE SET", body)
    self.assertIn("last_activity = now()", body)
    self.assertNotIn("status = 'new'", body.split("ON CONFLICT")[1])

  def test_06_ensure_marketing_profile_guards_and_return(self):
    """Verifies ensure_marketing_profile guards auth.uid(), creates lead for NULL role, returns compatible value."""
    func_pattern = r"CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.ensure_marketing_profile\s*\(\s*\)\s*RETURNS\s+text.*?AS\s+\$function\$(.*?)\$function\$;"
    match = re.search(func_pattern, self.migration_sql, re.DOTALL)
    self.assertIsNotNone(match, "ensure_marketing_profile function not found")
    body = match.group(1)

    self.assertIn("IF v_uid IS NULL THEN", body)
    self.assertIn("42501", body)
    self.assertIn("IF v_role IS NULL THEN", body)
    self.assertIn("RETURN COALESCE(v_role, 'guest');", body)

  def test_07_acl_revocations_and_grants(self):
    """Verifies proper ACL management on the four functions."""
    self.assertIn("REVOKE ALL ON FUNCTION public.ensure_marketing_profile() FROM PUBLIC, anon;", self.migration_sql)
    self.assertIn("GRANT EXECUTE ON FUNCTION public.ensure_marketing_profile() TO authenticated, service_role;", self.migration_sql)
    self.assertIn("REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;", self.migration_sql)
    self.assertIn("REVOKE ALL ON FUNCTION public.handle_marketing_signup() FROM PUBLIC, anon;", self.migration_sql)
    self.assertIn("REVOKE ALL ON FUNCTION public.guard_users_role() FROM PUBLIC, anon;", self.migration_sql)

  def test_08_marketing_register_page_metadata(self):
    """Verifies register page sends signup_source: 'marketing' and NO role."""
    self.assertIn("signup_source: 'marketing'", self.register_code)
    self.assertNotIn("role: 'admin'", self.register_code)
    self.assertNotIn("role: 'mentor'", self.register_code)
    self.assertNotIn("role: 'siswa'", self.register_code)

  def test_09_checkout_login_modal_metadata_and_no_browser_upsert(self):
    """Verifies CheckoutLoginModal sends signup_source: 'marketing' and has NO users.upsert."""
    self.assertIn("signup_source: 'marketing'", self.modal_code)
    self.assertNotIn("from(\"users\").upsert", self.modal_code)
    self.assertNotIn("from('users').upsert", self.modal_code)
    self.assertNotIn("role: 'siswa'", self.modal_code)

  def test_10_verify_sql_is_single_readonly_statement_with_10_metrics(self):
    """Verifies verify_signup_role_and_crm_security.sql has exactly 1 SELECT statement and 10 expected metrics."""
    stmts = split_sql_statements(self.verify_sql)
    self.assertEqual(len(stmts), 1, "Verification SQL must be exactly one statement")

    clean_sql = re.sub(r"--.*", "", stmts[0]).strip()
    self.assertTrue(clean_sql.upper().startswith("WITH EXPECTED_METRICS AS ("))
    for kw in ["INSERT ", "UPDATE ", "DELETE ", "DROP ", "ALTER ", "CREATE "]:
      self.assertNotIn(kw, clean_sql.upper(), f"Mutation keyword {kw} found in verification SQL")

    expected_10 = [
      'users_role_dropped_default_and_nullable',
      'handle_new_user_search_path_empty',
      'guard_users_role_search_path_empty',
      'handle_marketing_signup_search_path_empty',
      'ensure_marketing_profile_search_path_empty',
      'ensure_marketing_profile_anon_revoked',
      'ensure_marketing_profile_authenticated_granted',
      'guard_users_role_trg_active_and_bound',
      'on_auth_user_created_active_and_bound',
      'on_marketing_signup_active_and_bound'
    ]
    for metric in expected_10:
      self.assertIn(metric, clean_sql, f"Missing expected metric: {metric}")

  def test_11_regression_sql_structure_and_safe_fixture(self):
    """Verifies staging_signup_role_regression.sql is enclosed in BEGIN...ROLLBACK and uses @example.invalid."""
    self.assertIn("BEGIN;", self.regression_sql)
    self.assertTrue(self.regression_sql.strip().endswith("ROLLBACK;"), "Regression script must end with ROLLBACK;")
    self.assertIn("@example.invalid", self.regression_sql)
    self.assertIn("SET LOCAL ROLE authenticated;", self.regression_sql)
    self.assertIn("SET LOCAL ROLE service_role;", self.regression_sql)
    self.assertIn("IS DISTINCT FROM", self.regression_sql)

if __name__ == '__main__':
  print("=== Repeatable Offline Verification: Signup Role & CRM Security Migration ===")
  runner = unittest.TextTestRunner(verbosity=2)
  suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestSignupMigrationVerification)
  res = runner.run(suite)
  print("\nNotice: Tests performed lexical/regex/text structure analysis only. Zero database execution performed.")
  sys.exit(0 if res.wasSuccessful() else 1)
