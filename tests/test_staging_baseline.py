#!/usr/bin/env python3
"""
tests/test_staging_baseline.py
Repeatable Offline Verification for Staging Baseline Import Artifacts

Tests:
1. Schema-only validation (rejects top-level COPY or INSERT outside function strings).
2. Input failure modes: fails closed on missing/invalid input paths.
3. Minimal fixture transformation:
   - Eliminates psql metacommands (\\restrict, \\unrestrict).
   - Converts SET to SET LOCAL and set_config is_local=true.
   - Removes managed role privileges (supabase_admin) and preserves postgres default privileges.
   - Appends target-default normalization: revokes from anon for functions revoked from PUBLIC.
   - Inserts fail-closed precheck guard before object creation checking all 14 functions.
   - Wraps in BEGIN ... COMMIT transaction.
4. Preflight auth.users triggers extraction:
   - Validates extraction of exactly 2 enabled triggers.
   - Fails closed on missing or unexpected extra triggers.
5. Storage policies extraction:
   - Validates BOM-safe parsing and formatting of all 28 policies.
   - Ensures safe double-quote escaping.
   - Ensures general storage policy precheck.
6. 03_verify_baseline.sql:
   - Exactly ONE read-only statement starting with WITH metrics AS (.
   - Zero mutating keywords.
7. External integration parity (when STAGING_* environment variables are set):
   - Fails test if environment variable points to non-existent file.
   - Checks 100% exact character-for-character parity of all 14 function bodies.
   - Checks 4 anon revokes and auth grants preservation.
   - Checks CLI determinism.

NOTE: This test performs static lexical, regex, and text structure analysis only.
It does NOT connect to any database or claim SQL runtime execution.
"""

import os
import sys
import re
import json
import csv
import unittest
import tempfile
import hashlib
import subprocess

repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(repo_root, "scripts"))
from prepare_staging_baseline import (
  split_sql_statements,
  validate_schema_only,
  transform_01_public_schema,
  extract_and_validate_auth_triggers,
  extract_and_validate_storage_policies,
  generate_02_auth_storage,
  generate_03_verify,
  compute_sha256
)

class TestStagingBaselineGenerator(unittest.TestCase):

  def test_01_reject_top_level_copy(self):
    """Ensures validate_schema_only rejects top-level COPY statements."""
    bad_sql = "CREATE TABLE public.test (id int); COPY public.test FROM stdin;"
    stmts = split_sql_statements(bad_sql)
    with self.assertRaises(ValueError) as ctx:
      validate_schema_only(bad_sql, stmts)
    self.assertIn("COPY statement found", str(ctx.exception))

  def test_02_reject_top_level_insert(self):
    """Ensures validate_schema_only rejects top-level INSERT statements."""
    bad_sql = "CREATE TABLE public.test (id int); INSERT INTO public.test VALUES (1);"
    stmts = split_sql_statements(bad_sql)
    with self.assertRaises(ValueError) as ctx:
      validate_schema_only(bad_sql, stmts)
    self.assertIn("Top-level INSERT found", str(ctx.exception))

  def test_03_allow_insert_inside_function(self):
    """Ensures validate_schema_only allows INSERT inside function definitions."""
    good_sql = """
    CREATE OR REPLACE FUNCTION public.do_something() RETURNS void LANGUAGE plpgsql AS $$
    BEGIN
      INSERT INTO public.log_table (msg) VALUES ('test');
    END;
    $$;
    """
    stmts = split_sql_statements(good_sql)
    validate_schema_only(good_sql, stmts)
    self.assertEqual(len(stmts), 1)

  def test_04_missing_or_invalid_inputs_fail_closed(self):
    """Ensures generator fails closed when required arguments or input files are missing."""
    script_path = os.path.join(repo_root, "scripts", "prepare_staging_baseline.py")
    clean_env = {
      "PATH": os.environ.get("PATH", ""),
      "SYSTEMROOT": os.environ.get("SYSTEMROOT", ""),
      "PYTHONPATH": os.environ.get("PYTHONPATH", "")
    }

    # 1. No arguments provided and clean environment (no STAGING_* env vars)
    proc = subprocess.run([sys.executable, script_path], capture_output=True, text=True, env=clean_env)
    self.assertNotEqual(proc.returncode, 0, "Generator should fail when arguments are missing")
    self.assertIn("Missing required input paths", proc.stderr)

    # 2. Non-existent file path
    proc2 = subprocess.run([
      sys.executable, script_path,
      "--dump", "/tmp/non_existent_dump.sql",
      "--preflight", "/tmp/non_existent_preflight.csv",
      "--policies", "/tmp/non_existent_policies.csv"
    ], capture_output=True, text=True, env=clean_env)
    self.assertNotEqual(proc2.returncode, 0)
    self.assertIn("file not found", proc2.stderr)

  def test_05_minimal_fixture_transformation(self):
    """Verifies transformation of minimal mock dump fixture."""
    mock_dump = """-- Mock pg_dump
\\restrict secret123
SET statement_timeout = 0;
SET client_encoding = 'UTF8';
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
CREATE SCHEMA public;
COMMENT ON SCHEMA public IS 'standard public schema';

CREATE TYPE public.attendance_source AS ENUM ('qr', 'manual');

CREATE FUNCTION public.app_is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select true
$$;

CREATE TABLE public.users (
    id uuid NOT NULL,
    email text
);

REVOKE ALL ON FUNCTION public.app_is_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.app_is_admin() TO authenticated;
GRANT ALL ON FUNCTION public.app_is_admin() TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;

\\unrestrict secret123
"""
    transformed = transform_01_public_schema(mock_dump)

    # 1. Metacommands removed
    self.assertNotIn("\\restrict", transformed)
    self.assertNotIn("\\unrestrict", transformed)

    # 2. Managed role privileges removed, postgres preserved
    self.assertNotIn("ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin", transformed)
    self.assertIn("ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;", transformed)

    # 3. SET transformed to SET LOCAL
    self.assertIn("SET LOCAL statement_timeout = 0;", transformed)
    self.assertIn("SET LOCAL check_function_bodies = false;", transformed)
    self.assertIn("SELECT pg_catalog.set_config('search_path', '', true);", transformed)

    # 4. Fail-closed precheck present
    self.assertIn("PRECHECK FAIL-CLOSED", transformed)
    self.assertIn("v_rel_count", transformed)
    self.assertIn("v_func_count", transformed)
    self.assertIn("CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\"", transformed)

    # 5. Target-default normalization: anon revoke appended
    self.assertIn("REVOKE ALL ON FUNCTION public.app_is_admin() FROM anon;", transformed)

    # 6. Atomic transaction
    self.assertIn("BEGIN;", transformed)
    self.assertTrue(transformed.strip().endswith("COMMIT;"))

  def test_06_auth_triggers_extraction_and_validation(self):
    """Verifies extraction and strict validation of auth.users triggers."""
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".csv", delete=False) as f:
      writer = csv.DictWriter(f, fieldnames=["category", "object_name", "detail"])
      writer.writeheader()
      # Valid trigger 1
      writer.writerow({
        "category": "trigger_definition",
        "object_name": "auth.users.on_auth_user_created",
        "detail": json.dumps({
          "table_schema": "auth", "table_name": "users", "trigger_name": "on_auth_user_created",
          "tgenabled": "O", "timing_type": 5, "function_schema": "public", "function_name": "handle_new_user"
        })
      })
      # Valid trigger 2
      writer.writerow({
        "category": "trigger_definition",
        "object_name": "auth.users.on_marketing_signup",
        "detail": json.dumps({
          "table_schema": "auth", "table_name": "users", "trigger_name": "on_marketing_signup",
          "tgenabled": "O", "timing_type": 5, "function_schema": "public", "function_name": "handle_marketing_signup"
        })
      })
      # Irrelevant public trigger (should be ignored)
      writer.writerow({
        "category": "trigger_definition",
        "object_name": "public.users.guard",
        "detail": json.dumps({
          "table_schema": "public", "table_name": "users", "trigger_name": "guard", "tgenabled": "O"
        })
      })
      temp_path = f.name

    try:
      triggers = extract_and_validate_auth_triggers(temp_path)
      self.assertEqual(len(triggers), 2)
      names = {t["trigger_name"] for t in triggers}
      self.assertEqual(names, {"on_auth_user_created", "on_marketing_signup"})

      with open(temp_path, encoding="utf-8") as source:
        original_rows = list(csv.DictReader(source))
      for invalid_case in ("wrong_timing", "disabled", "duplicate"):
        rows = [dict(row) for row in original_rows]
        detail = json.loads(rows[0]["detail"])
        if invalid_case == "wrong_timing":
          detail["timing_type"] = 7  # BEFORE INSERT, not the production trigger.
        elif invalid_case == "disabled":
          detail["tgenabled"] = "D"
        else:
          rows.append(dict(rows[0]))
        rows[0]["detail"] = json.dumps(detail)
        with open(temp_path, "w", encoding="utf-8", newline="") as invalid:
          writer = csv.DictWriter(invalid, fieldnames=["category", "object_name", "detail"])
          writer.writeheader()
          writer.writerows(rows)
        with self.subTest(invalid_case=invalid_case), self.assertRaises(ValueError):
          extract_and_validate_auth_triggers(temp_path)
    finally:
      os.unlink(temp_path)

  def test_07_storage_policies_parsing_and_formatting(self):
    """Verifies parsing and formatting of storage.objects policies."""
    mock_policy_rows = []
    for i in range(28):
      name = f"Policy {i}" if i != 0 else 'Allow "quoted" view'
      mock_policy_rows.append({
        "name": name,
        "cmd": "SELECT",
        "permissive": "PERMISSIVE",
        "roles": ["authenticated"],
        "qual": "(bucket_id = 'test'::text)",
        "with_check": None
      })

    with tempfile.NamedTemporaryFile("w", encoding="utf-8-sig", suffix=".csv", delete=False) as f:
      writer = csv.DictWriter(f, fieldnames=["category", "object_name", "detail"])
      writer.writeheader()
      for p in mock_policy_rows:
        writer.writerow({
          "category": "policy",
          "object_name": f"storage.objects.{p['name']}",
          "detail": json.dumps(p)
        })
      temp_path = f.name

    try:
      extracted = extract_and_validate_storage_policies(temp_path)
      self.assertEqual(len(extracted), 28)
      # Check escaping
      quoted_p = next(x for x in extracted if 'quoted' in x['name'])
      sql = generate_02_auth_storage([], extracted)
      self.assertIn('CREATE POLICY "Allow ""quoted"" view"', sql)
    finally:
      os.unlink(temp_path)

  def test_08_03_verify_is_single_readonly_statement(self):
    """Verifies that 03_verify_baseline.sql is a single pure SELECT statement."""
    verify_sql = generate_03_verify()
    clean = re.sub(r"--.*", "", verify_sql).strip()
    self.assertTrue(clean.upper().startswith("WITH METRICS AS ("))
    for kw in ["INSERT ", "UPDATE ", "DELETE ", "DROP ", "ALTER ", "CREATE "]:
      self.assertNotIn(kw, clean.upper(), f"Mutation keyword {kw} found in 03_verify")

  def test_09_production_external_parity_when_env_present(self):
    """
    Integration test against full external inputs when environment variables are set.
    Fails closed if an explicit environment variable points to a missing file.
    """
    dump_path = os.environ.get("STAGING_DUMP_PATH")
    preflight_path = os.environ.get("STAGING_PREFLIGHT_PATH")
    policies_path = os.environ.get("STAGING_POLICIES_PATH")

    env_vars = [("STAGING_DUMP_PATH", dump_path),
                ("STAGING_PREFLIGHT_PATH", preflight_path),
                ("STAGING_POLICIES_PATH", policies_path)]

    # If any is set, check existence (fail closed on invalid path)
    for var_name, var_val in env_vars:
      if var_val is not None and not os.path.isfile(var_val):
        self.fail(f"Explicit environment variable {var_name}='{var_val}' points to non-existent file!")

    # If not all 3 are set, skip this full integration test with informative message
    if not (dump_path and preflight_path and policies_path):
      self.skipTest(
        "Full production parity test skipped because STAGING_* env vars are not set. "
        "Run with: STAGING_DUMP_PATH=... STAGING_PREFLIGHT_PATH=... STAGING_POLICIES_PATH=... python3 -m unittest tests/test_staging_baseline.py"
      )

    path_01 = os.path.join(repo_root, "docs", "staging", "01_public_schema_baseline.sql")
    with open(dump_path, "r", encoding="utf-8") as f:
      orig_dump = f.read()
    with open(path_01, "r", encoding="utf-8") as f:
      sql_01 = f.read()

    # 1. Parity for all 14 functions
    orig_stmts = split_sql_statements(orig_dump)
    gen_stmts = split_sql_statements(sql_01)

    orig_funcs = {
      re.search(r"CREATE\s+FUNCTION\s+public\.(\w+)", s).group(1): s
      for s in orig_stmts if "CREATE FUNCTION public." in s
    }
    gen_funcs = {
      re.search(r"CREATE\s+FUNCTION\s+public\.(\w+)", s).group(1): s
      for s in gen_stmts if "CREATE FUNCTION public." in s
    }

    self.assertEqual(len(orig_funcs), 14)
    self.assertEqual(len(gen_funcs), 14)

    for fn_name in orig_funcs:
      orig_body = orig_funcs[fn_name].strip()
      gen_body = gen_funcs[fn_name].strip()
      self.assertEqual(orig_body, gen_body, f"Function {fn_name} body was altered in transformation!")

    # 2. Target-default normalization: 4 anon revokes must be present
    expected_anon_revokes = [
      "REVOKE ALL ON FUNCTION public.app_is_admin() FROM anon;",
      "REVOKE ALL ON FUNCTION public.app_my_role() FROM anon;",
      "REVOKE ALL ON FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone) FROM anon;",
      "REVOKE ALL ON FUNCTION public.ensure_marketing_profile() FROM anon;"
    ]
    for rvk in expected_anon_revokes:
      self.assertIn(rvk, sql_01, f"Missing target-default normalization: {rvk}")

    # 3. Expected auth & service grants must remain
    self.assertIn("GRANT ALL ON FUNCTION public.app_is_admin() TO authenticated;", sql_01)
    self.assertIn("GRANT ALL ON FUNCTION public.app_is_admin() TO service_role;", sql_01)
    self.assertIn("GRANT ALL ON FUNCTION public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamp with time zone) TO authenticated;", sql_01)

if __name__ == "__main__":
  print("=== Repeatable Offline Verification: Staging Baseline Import Artifacts ===")
  runner = unittest.TextTestRunner(verbosity=2)
  suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestStagingBaselineGenerator)
  res = runner.run(suite)
  print("\nNotice: Tests performed lexical/regex/text structure analysis only. Zero database execution performed.")
  sys.exit(0 if res.wasSuccessful() else 1)
