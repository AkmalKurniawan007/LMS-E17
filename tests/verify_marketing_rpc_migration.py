#!/usr/bin/env python3
"""
tests/verify_marketing_rpc_migration.py
Repeatable Offline Parity & Security Verification for Marketing RPC Migration

Verifies that `supabase/migrations/20261019000002_marketing_rpc_security.sql`:
1. Preserves exact business logic, signature, and defaults from the confirmed production schema.
2. Applies required security hardening:
   - SET search_path = ''
   - Earliest BEGIN auth.uid() and public.app_is_admin() check (SQLSTATE 42501)
   - Parameter direction validation against allowlist (SQLSTATE 22023)
   - Revocation of execute privileges from PUBLIC and anon
   - Explicit grants only to authenticated and service_role
   - Atomic transaction wrapper (BEGIN ... COMMIT)
   - Precondition check on public.app_is_admin()

Runs offline with zero network and zero database mutations.
"""

import os
import sys
import re
import json
import csv
import unittest

# Sanitized production definition fixture extracted from confirmed production export CSV
# (Used as fallback if external downloads CSV path is not mounted / relocated)
PROD_FUNCTION_FIXTURE = """CREATE OR REPLACE FUNCTION public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text DEFAULT 'pull_from_lms'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
  v_lms_id uuid;
  v_count integer := 0;
  r_sess RECORD;
  r_curr RECORD;
BEGIN
  SELECT lms_program_id INTO v_lms_id
  FROM public.marketing_programs
  WHERE id = p_marketing_program_id;

  IF v_lms_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Program marketing belum dipetakan ke program LMS (lms_program_id kosong)');
  END IF;

  IF p_direction = 'pull_from_lms' THEN
    FOR r_sess IN
      SELECT id, title, description, order_number, video_url, preview_video_url, duration
      FROM public.program_sessions
      WHERE program_id = v_lms_id
      ORDER BY order_number ASC
    LOOP
      IF EXISTS (SELECT 1 FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number)) THEN
        UPDATE public.marketing_program_curriculum
        SET
          program_session_id = r_sess.id,
          title = r_sess.title,
          description = COALESCE(r_sess.description, description),
          duration = COALESCE(r_sess.duration, duration),
          video_url = COALESCE(r_sess.video_url, video_url),
          preview_video_url = COALESCE(r_sess.preview_video_url, preview_video_url),
          sort_order = r_sess.order_number,
          updated_at = now()
        WHERE program_id = p_marketing_program_id
          AND (program_session_id = r_sess.id OR sort_order = r_sess.order_number);
      ELSE
        INSERT INTO public.marketing_program_curriculum (
          program_id,
          program_session_id,
          title,
          description,
          duration,
          video_url,
          preview_video_url,
          sort_order,
          access_tiers
        ) VALUES (
          p_marketing_program_id,
          r_sess.id,
          r_sess.title,
          r_sess.description,
          COALESCE(r_sess.duration, '15:00'),
          r_sess.video_url,
          r_sess.preview_video_url,
          r_sess.order_number,
          ARRAY['junior', 'expert', 'bootcamp']::text[]
        );
      END IF;
      v_count := v_count + 1;
    END LOOP;
  ELSIF p_direction = 'push_to_lms' THEN
    FOR r_curr IN
      SELECT id, title, description, sort_order, video_url, preview_video_url, duration, program_session_id
      FROM public.marketing_program_curriculum
      WHERE program_id = p_marketing_program_id
      ORDER BY sort_order ASC
    LOOP
      IF r_curr.program_session_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.program_sessions WHERE id = r_curr.program_session_id) THEN
        UPDATE public.program_sessions
        SET
          title = r_curr.title,
          description = COALESCE(r_curr.description, description),
          duration = COALESCE(r_curr.duration, duration),
          video_url = COALESCE(r_curr.video_url, video_url),
          preview_video_url = COALESCE(r_curr.preview_video_url, preview_video_url),
          order_number = r_curr.sort_order
        WHERE id = r_curr.program_session_id;
      ELSIF EXISTS (SELECT 1 FROM public.program_sessions WHERE program_id = v_lms_id AND order_number = r_curr.sort_order) THEN
        UPDATE public.program_sessions
        SET
          title = r_curr.title,
          description = COALESCE(r_curr.description, description),
          duration = COALESCE(r_curr.duration, duration),
          video_url = COALESCE(r_curr.video_url, video_url),
          preview_video_url = COALESCE(r_curr.preview_video_url, preview_video_url)
        WHERE program_id = v_lms_id AND order_number = r_curr.sort_order;

        UPDATE public.marketing_program_curriculum
        SET program_session_id = (SELECT id FROM public.program_sessions WHERE program_id = v_lms_id AND order_number = r_curr.sort_order LIMIT 1)
        WHERE id = r_curr.id;
      ELSE
        INSERT INTO public.program_sessions (
          program_id,
          order_number,
          title,
          description,
          format,
          video_url,
          preview_video_url,
          duration
        ) VALUES (
          v_lms_id,
          r_curr.sort_order,
          r_curr.title,
          r_curr.description,
          'online',
          r_curr.video_url,
          r_curr.preview_video_url,
          r_curr.duration
        ) RETURNING id INTO r_sess.id;

        UPDATE public.marketing_program_curriculum
        SET program_session_id = r_sess.id
        WHERE id = r_curr.id;
      END IF;
      v_count := v_count + 1;
    END LOOP;
  END IF;

  UPDATE public.marketing_programs
  SET
    sessions_count = (SELECT COUNT(*) FROM public.marketing_program_curriculum WHERE program_id = p_marketing_program_id),
    updated_at = now()
  WHERE id = p_marketing_program_id;

  RETURN jsonb_build_object('success', true, 'direction', p_direction, 'synced_count', v_count);
END;
$function$"""

def normalize_sql(sql_str):
  """Removes SQL comments and standardizes whitespace."""
  clean = re.sub(r'--.*', '', sql_str)
  return re.sub(r'\s+', ' ', clean.strip())

class TestMarketingRpcMigration(unittest.TestCase):
  @classmethod
  def setUpClass(cls):
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cls.migration_path = os.path.join(repo_root, 'supabase', 'migrations', '20261019000002_marketing_rpc_security.sql')

    with open(cls.migration_path, 'r', encoding='utf-8') as f:
      cls.migration_sql = f.read()

    # Default to the portable fixture; external snapshots must be explicitly supplied.
    external_csv = os.environ.get('CSV_PATH')
    cls.prod_def = PROD_FUNCTION_FIXTURE
    cls.source_label = 'embedded fixture'

    if external_csv is not None:
      with open(external_csv, 'r', encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
          if (row.get('category') == 'function'
              and row.get('object_name', '').startswith('public.sync_curriculum_lms_and_marketing(')):
            detail = json.loads(row['detail'])
            cls.prod_def = detail['definition']
            cls.source_label = f'external CSV ({external_csv})'
            break
        else:
          raise ValueError('Explicit CSV_PATH does not contain the expected production function; refusing fixture fallback.')

  def test_01_signature_and_attributes(self):
    """Verifies function signature, return type, language, and security attributes."""
    sig_pattern = r'CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.sync_curriculum_lms_and_marketing\s*\(\s*p_marketing_program_id\s+uuid\s*,\s*p_direction\s+text\s+DEFAULT\s+\'pull_from_lms\'::text\s*\)\s*RETURNS\s+jsonb\s*LANGUAGE\s+plpgsql\s*SECURITY\s+DEFINER\s*SET\s+search_path\s*=\s*\'\''
    match = re.search(sig_pattern, self.migration_sql, re.IGNORECASE)
    self.assertIsNotNone(match, 'Function signature, return type, SECURITY DEFINER, or SET search_path = \'\' mismatch')

  def test_02_precondition_do_block(self):
    """Verifies DO block asserting existence of public.app_is_admin."""
    self.assertIn("to_regprocedure('public.app_is_admin()') IS NULL", self.migration_sql)
    self.assertIn("ERRCODE = '42883'", self.migration_sql)

  def test_03_auth_guard_at_earliest_begin(self):
    """Verifies admin authorization check runs before any table reads or mutations."""
    function_body = re.search(r'AS\s+\$function\$(.*?)\$function\$', self.migration_sql, re.DOTALL).group(1)
    begin_idx = function_body.find('BEGIN')
    self.assertGreater(begin_idx, -1, 'Function BEGIN keyword not found')

    body_from_begin = function_body[begin_idx:]
    auth_check_pattern = r'IF\s+auth\.uid\(\)\s+IS\s+NULL\s+OR\s+NOT\s+COALESCE\(public\.app_is_admin\(\),\s*false\)\s+THEN\s*RAISE\s+EXCEPTION\s+.*?USING\s+ERRCODE\s*=\s*\'42501\';'
    match = re.search(auth_check_pattern, body_from_begin, re.IGNORECASE | re.DOTALL)
    self.assertIsNotNone(match, 'Admin authorization guard with SQLSTATE 42501 missing at earliest BEGIN')

    # Ensure auth check is strictly BEFORE table queries (SELECT lms_program_id)
    auth_check_idx = match.start()
    query_idx = body_from_begin.find('SELECT lms_program_id INTO v_lms_id')
    self.assertGreater(query_idx, auth_check_idx, 'SELECT occurred before auth guard was evaluated')

  def test_04_direction_allowlist_validation(self):
    """Verifies p_direction allowlist validation with SQLSTATE 22023."""
    pattern = r'IF\s+p_direction\s+IS\s+NULL\s+OR\s+p_direction\s+NOT\s+IN\s*\(\'pull_from_lms\',\s*\'push_to_lms\'\)\s+THEN\s*RAISE\s+EXCEPTION\s+.*?USING\s+ERRCODE\s*=\s*\'22023\';'
    match = re.search(pattern, self.migration_sql, re.IGNORECASE | re.DOTALL)
    self.assertIsNotNone(match, 'Parameter direction allowlist check with SQLSTATE 22023 missing')

  def test_05_exact_pull_from_lms_business_logic(self):
    """Verifies normalized SQL text parity for pull_from_lms loop logic."""
    prod_pull = re.search(r"IF p_direction = 'pull_from_lms' THEN(.*?)ELSIF p_direction = 'push_to_lms'", self.prod_def, re.DOTALL).group(1)
    mig_pull = re.search(r"IF p_direction = 'pull_from_lms' THEN(.*?)ELSIF p_direction = 'push_to_lms'", self.migration_sql, re.DOTALL).group(1)
    self.assertEqual(normalize_sql(prod_pull), normalize_sql(mig_pull), 'pull_from_lms business logic differed from production baseline')

  def test_06_exact_push_to_lms_business_logic(self):
    """Verifies normalized SQL text parity for push_to_lms loop logic."""
    prod_push = re.search(r"ELSIF p_direction = 'push_to_lms' THEN(.*?)END IF;\s*UPDATE public\.marketing_programs", self.prod_def, re.DOTALL).group(1)
    mig_push = re.search(r"ELSIF p_direction = 'push_to_lms' THEN(.*?)END IF;(?:\s*--.*?\n)?\s*UPDATE public\.marketing_programs", self.migration_sql, re.DOTALL).group(1)
    self.assertEqual(normalize_sql(prod_push), normalize_sql(mig_push), 'push_to_lms business logic differed from production baseline')

  def test_07_exact_post_sync_update_and_return(self):
    """Verifies sessions_count update and jsonb return statement parity."""
    prod_tail = re.search(r"UPDATE public\.marketing_programs\s+SET\s+sessions_count = .*?RETURN jsonb_build_object\([^)]+\);", self.prod_def, re.DOTALL).group(0)
    mig_tail = re.search(r"UPDATE public\.marketing_programs\s+SET\s+sessions_count = .*?RETURN jsonb_build_object\([^)]+\);", self.migration_sql, re.DOTALL).group(0)
    self.assertEqual(normalize_sql(prod_tail), normalize_sql(mig_tail), 'Final marketing_programs update or return statement differed')

  def test_08_acl_revocation_and_grant(self):
    """Verifies revocation of PUBLIC/anon execute permissions and grant to authenticated/service_role."""
    self.assertRegex(
      self.migration_sql,
      r'REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.sync_curriculum_lms_and_marketing\s*\(\s*uuid\s*,\s*text\s*\)\s+FROM\s+PUBLIC\s*,\s*anon\s*;',
      'Missing REVOKE ALL FROM PUBLIC, anon'
    )
    self.assertRegex(
      self.migration_sql,
      r'GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.sync_curriculum_lms_and_marketing\s*\(\s*uuid\s*,\s*text\s*\)\s+TO\s+authenticated\s*,\s*service_role\s*;',
      'Missing GRANT EXECUTE TO authenticated, service_role'
    )

  def test_09_atomic_transaction_enclosure(self):
    """Verifies the migration script is safely enclosed in BEGIN ... COMMIT."""
    lines = [line.strip() for line in self.migration_sql.splitlines() if line.strip() and not line.strip().startswith('--')]
    self.assertEqual(lines[0], 'BEGIN;', 'Migration must start with BEGIN;')
    self.assertEqual(lines[-1], 'COMMIT;', 'Migration must end with COMMIT;')

if __name__ == '__main__':
  print('=== Repeatable Offline Verification: Marketing RPC Migration ===')
  runner = unittest.TextTestRunner(verbosity=2)
  suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestMarketingRpcMigration)
  res = runner.run(suite)
  print(f'\nBaseline Source: {TestMarketingRpcMigration.source_label}')
  print('Limitations: Normalized SQL text parity and security structure checked; PostgreSQL parsing/runtime NOT tested.')
  sys.exit(0 if res.wasSuccessful() else 1)
