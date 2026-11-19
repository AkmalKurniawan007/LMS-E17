#!/usr/bin/env python3
"""Phase 4B-1 offline lexical/structural tests. NOT PostgreSQL execution/parsing."""
from pathlib import Path
import hashlib
import json
import re
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from prepare_staging_baseline import split_sql_statements


def uncomment(text):
    return re.sub(r'--[^\n]*', '', text).strip()


def squash(text):
    """Collapse all whitespace (including CRLF) for layout-independent matching."""
    return re.sub(r'\s+', ' ', text).strip()


def ts_code(text):
    """Strip // and /* */ comments so assertions target code, not prose."""
    text = re.sub(r'/\*.*?\*/', '', text, flags=re.S)
    return re.sub(r'(?m)(^|[^:])//[^\n]*', r'\1', text)


def function_body(sql, signature):
    """Return the uncommented $function$ body that follows the CREATE FUNCTION signature."""
    after = sql.split(f'CREATE FUNCTION {signature}', 1)[1]
    header, rest = after.split('AS $function$', 1)
    return header, uncomment(rest.split('$function$;', 1)[0])


class ExplicitEnrollmentTierMigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migration = (ROOT / 'supabase/migrations/20261019000006_explicit_enrollment_tier.sql').read_text()
        cls.verify = (ROOT / 'docs/audit/verify_explicit_enrollment_tier.sql').read_text()
        cls.access_tier = (ROOT / 'src/lib/access-tier.ts').read_text()
        cls.student_actions = (ROOT / 'src/app/(lms)/(dashboard)/admin/students/actions.ts').read_text()
        cls.import_actions = (ROOT / 'src/app/(lms)/(dashboard)/admin/students/import/actions.ts').read_text()
        cls.import_page = (ROOT / 'src/app/(lms)/(dashboard)/admin/students/import/page.tsx').read_text()
        cls.slideover = (ROOT / 'src/components/admin/AddStudentSlideover.tsx').read_text()
        cls.batch_page = (ROOT / 'src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx').read_text()
        cls.tier_actions = (ROOT / 'src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts').read_text()

    def test_01_atomic_transaction_and_fail_closed_prechecks(self):
        statements = [uncomment(s) for s in split_sql_statements(self.migration)]
        self.assertEqual(statements[0], 'BEGIN;')
        self.assertEqual(statements[-1], 'COMMIT;')
        precheck = split_sql_statements(self.migration)[1]
        self.assertIn("tgname = 'guard_enrollment_mutation_trg'", precheck)
        self.assertIn("to_regprocedure('public.guard_enrollment_mutation()')", precheck)
        self.assertIn("column_name = 'tier'", precheck)
        self.assertIn("to_regprocedure('public.guard_enrollment_tier_required()')", precheck)
        self.assertIn("to_regprocedure('public.set_enrollment_tier(uuid,text)')", precheck)
        self.assertIn("guard_enrollment_tier_required_trg", precheck)
        self.assertIn("enrollments_verified_tier_check", precheck)
        self.assertIn("attrelid = 'public.audit_logs'::regclass", precheck)
        self.assertIn("v_audit_cols <> 8", precheck)
        self.assertIn("55000", precheck)
        self.assertNotIn('CREATE OR REPLACE', self.migration)
        self.assertNotIn('CASCADE', self.migration.upper())

    def test_02_nullable_column_no_default_no_blanket_dml(self):
        sql = uncomment(self.migration)
        self.assertIn('ALTER TABLE public.enrollments ADD COLUMN tier text;', sql)
        # Metadata identifiers such as pronargdefaults/acldefault are not a tier DEFAULT.
        self.assertNotRegex(sql, r'(?i)ADD COLUMN tier\b[^;]*\bDEFAULT\b')
        self.assertNotIn('SET NOT NULL', sql.upper())
        # Remove function bodies: only the RPC may UPDATE, and only one row by id.
        top_level = re.sub(r'\$function\$.*?\$function\$', '', sql, flags=re.S)
        # Trigger timing clause and privilege queries are not DML; remove them before scanning for row writes.
        top_level = top_level.replace('BEFORE INSERT OR UPDATE ON public.enrollments', '')
        top_level = re.sub(r"has_column_privilege\([^)]+\)", '', top_level)
        # Ignore catalog privilege strings such as VALUES ('UPDATE'); forbid dynamic SQL.
        without_literals = re.sub(r"(?:E)?'(?:''|[^'])*'", "''", top_level, flags=re.I)
        # GRANT EXECUTE ON is a privilege statement, not PL/pgSQL dynamic EXECUTE.
        without_grant_execute = re.sub(r'(?i)\bGRANT\s+EXECUTE\s+ON\b', 'GRANT_PERMISSION ON', without_literals)
        self.assertNotRegex(without_grant_execute, r'(?i)\bEXECUTE\s+(?!FUNCTION\b)')
        self.assertNotRegex(without_literals, r'(?i)\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM|TRUNCATE)\b')
        self.assertEqual(len(re.findall(r'(?i)\bUPDATE public\.enrollments\b', sql)), 1)
        self.assertIn('UPDATE public.enrollments SET tier = p_tier WHERE id = p_enrollment_id;', sql)
        statements = [uncomment(x) for x in split_sql_statements(self.migration)]
        for st in statements:
            self.assertRegex(st, r'^(BEGIN;|COMMIT;|DO\s+\$\$|ALTER TABLE public\.enrollments ADD (?:COLUMN|CONSTRAINT)\s|CREATE (?:FUNCTION|TRIGGER)\s|REVOKE\s|GRANT EXECUTE\s)')
        self.assertIn("CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'))", sql)
        self.assertNotIn('junior', sql)

    def test_03_trigger_legacy_null_new_required_no_clear(self):
        sql = uncomment(self.migration)
        header, fn = function_body(self.migration, 'public.guard_enrollment_tier_required()')
        self.assertIn('RETURNS trigger', header)
        self.assertIn('SECURITY INVOKER', header)
        self.assertNotIn('SECURITY DEFINER', header)
        self.assertIn("SET search_path = ''", header)
        # Legacy NULL on UPDATE must not be coerced; no assignment to NEW.tier.
        self.assertNotRegex(fn, r'NEW\.tier\s*:?=')
        self.assertNotIn('bootcamp', fn)
        self.assertIn("TG_OP = 'INSERT' AND NEW.tier IS NULL", fn)
        self.assertIn("TG_OP = 'UPDATE' AND OLD.tier IS NOT NULL AND NEW.tier IS NULL", fn)
        self.assertIn("USING ERRCODE = '23514'", fn)
        self.assertIn('RETURN NEW;', fn)
        self.assertIn('REVOKE ALL ON FUNCTION public.guard_enrollment_tier_required() FROM PUBLIC, anon, authenticated;', sql)
        self.assertIn('BEFORE INSERT OR UPDATE ON public.enrollments', sql)
        self.assertIn('FOR EACH ROW EXECUTE FUNCTION public.guard_enrollment_tier_required();', sql)

    def test_04_rpc_security_definer_and_early_admin_guard(self):
        header, body = function_body(self.migration, 'public.set_enrollment_tier(p_enrollment_id uuid, p_tier text)')
        self.assertIn('RETURNS jsonb', header)
        self.assertIn('SECURITY DEFINER', header)
        self.assertIn("SET search_path = ''", header)
        self.assertIn('v_actor uuid := auth.uid();', body)
        guard_idx = body.find("IF v_actor IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN")
        tier_idx = body.find("p_tier IS NULL OR p_tier NOT IN")
        select_idx = body.find("SELECT tier, batch_id INTO")
        self.assertGreater(guard_idx, -1)
        self.assertGreater(select_idx, -1)
        self.assertLess(guard_idx, tier_idx)
        self.assertLess(guard_idx, select_idx, "Admin authorization guard must precede SELECT FOR UPDATE")
        self.assertLess(tier_idx, select_idx)
        # No service-role or claim-based bypass inside the RPC.
        self.assertNotIn('service_role', body)
        self.assertNotIn('current_setting', body)
        self.assertNotIn('user_metadata', body)
        self.assertIn("USING ERRCODE = '42501'", body)
        self.assertIn("p_tier IS NULL OR p_tier NOT IN ('expert', 'complete', 'bootcamp')", body)
        self.assertIn("USING ERRCODE = '22023'", body)

    def test_05_rpc_row_lock_atomic_update_and_audit_no_swallow(self):
        _, body = function_body(self.migration, 'public.set_enrollment_tier(p_enrollment_id uuid, p_tier text)')
        self.assertRegex(body, r'FROM public\.enrollments WHERE id = p_enrollment_id FOR UPDATE;')
        lock_idx = body.find('FOR UPDATE;')
        noop_idx = body.find('IS NOT DISTINCT FROM p_tier')
        upd_idx = body.find('UPDATE public.enrollments SET tier')
        audit_idx = body.find('INSERT INTO public.audit_logs')
        self.assertTrue(-1 < lock_idx < noop_idx < upd_idx < audit_idx, 'lock -> null-aware no-op -> update -> audit order')
        # Exactly one BEGIN/END block: no nested sub-block that could catch errors.
        self.assertEqual(len(re.findall(r'(?m)^\s*BEGIN\b', body)), 1)
        self.assertNotRegex(body, r'(?i)\bEXCEPTION\s+WHEN\b')
        self.assertNotRegex(body, r'(?i)\bCOMMIT\b|\bROLLBACK\b')
        self.assertNotRegex(body, r"(?i)COALESCE\(\s*v_old_tier")
        self.assertIn("IF NOT FOUND THEN", body)
        self.assertIn("USING ERRCODE = 'P0002'", body)
        self.assertIn('IF v_old_tier IS NOT DISTINCT FROM p_tier THEN', body)
        self.assertIn("'changed', false", body)
        self.assertIn('UPDATE public.enrollments SET tier = p_tier WHERE id = p_enrollment_id;', body)
        self.assertIn('INSERT INTO public.audit_logs', body)
        self.assertIn("'tier_change', 'enrollment'", body)
        sql = uncomment(self.migration)
        self.assertIn('REVOKE ALL ON FUNCTION public.set_enrollment_tier(uuid,text) FROM PUBLIC, anon;', sql)
        self.assertIn('GRANT EXECUTE ON FUNCTION public.set_enrollment_tier(uuid,text) TO authenticated;', sql)

    def test_06_ui_empty_defaults_and_explicit_payload(self):
        # No helper may silently default an enrollment tier.
        helper = ts_code(self.access_tier)
        self.assertIn("export const ENROLLMENT_TIERS = ['expert', 'complete', 'bootcamp'] as const;", helper)
        # AddStudentSlideover: required tier select with empty defaultValue
        self.assertIn('name="tier"', self.slideover)
        self.assertIn('defaultValue=""', self.slideover)
        self.assertIn('required', self.slideover)
        self.assertIn('-- Pilih Tier Secara Eksplisit --', self.slideover)

        # Bulk import page: reset tier, disabled button if invalid, alert on submit
        self.assertIn("const [selectedTier, setSelectedTier] = React.useState<EnrollmentTier | ''>('')", self.import_page)
        self.assertIn("setSelectedTier('')", self.import_page)
        self.assertIn("!isEnrollmentTier(selectedTier)", self.import_page)
        self.assertIn("processBulkImport(validStudents, selectedBatchId, selectedTier)", self.import_page)

        # Batch detail page: empty default for manual addition, unverified badge for NULL
        self.assertIn("const [selectedManualTier, setSelectedManualTier] = React.useState<EnrollmentTier | ''>('')", self.batch_page)
        self.assertIn("isEnrollmentTier(enr.tier) ? enr.tier : null", self.batch_page)
        self.assertIn("Belum diverifikasi", self.batch_page)
        self.assertIn("Verifikasi Tier", self.batch_page)

    def test_07_guarded_server_actions_pre_validation(self):
        # Manual student action: validates tier before elevated client
        auth_idx = self.student_actions.find("await verifyMarketingAdmin()")
        tier_val_idx = self.student_actions.find("if (!isEnrollmentTier(tier))")
        client_idx = self.student_actions.find("createAdminClient()")
        self.assertGreater(auth_idx, -1)
        self.assertGreater(tier_val_idx, -1)
        self.assertGreater(client_idx, -1)
        self.assertLess(tier_val_idx, client_idx, "Tier validation must precede createAdminClient")
        self.assertIn(".is('role', null)", self.student_actions, "Staff role must not be overwritten")

        # Import action: validates tier before job record or elevated processing
        import_auth_idx = self.import_actions.find("await verifyMarketingAdmin()")
        import_val_idx = self.import_actions.find("if (!isEnrollmentTier(tier))")
        import_job_idx = self.import_actions.find("bulk_import_jobs")
        self.assertGreater(import_auth_idx, -1)
        self.assertGreater(import_val_idx, -1)
        self.assertGreater(import_job_idx, -1)
        self.assertLess(import_val_idx, import_job_idx, "Tier validation must precede job insertion")
        import_code = squash(ts_code(self.import_actions))
        self.assertIn("status: 'aktif', tier, enrollment_source: 'bulk_import' })", import_code)
        self.assertNotIn('adminId', import_code)
        self.assertIn('created_by: verifiedActorId', import_code)
        manual_code = squash(ts_code(self.student_actions))
        self.assertIn("status: 'aktif', tier, enrollment_source: 'manual_admin' })", manual_code)
        self.assertNotRegex(manual_code, r"tier\s*(?:\|\||\?\?)\s*'")
        batch_code = squash(ts_code(self.batch_page))
        self.assertIn("status: 'aktif', tier: selectedManualTier, enrollment_source: 'manual_admin' }))", batch_code)
        self.assertNotRegex(batch_code, r"\|\|\s*'bootcamp'")
        self.assertNotRegex(batch_code, r"useState<[^>]*>\('bootcamp'\)")

        # Tier action: session client, RPC call, receipt validation, no retry
        tier_code = ts_code(self.tier_actions)
        self.assertTrue(tier_code.lstrip().startswith("'use server'"))
        self.assertIn("import { createClient } from '@/utils/supabase/server'", tier_code)
        self.assertNotIn("createAdminClient", tier_code)
        self.assertNotIn("'bootcamp'", tier_code)
        self.assertNotIn(".from('enrollments')", tier_code)
        self.assertNotIn(".from('audit_logs')", tier_code)
        auth_i = tier_code.find('verifyMarketingAdmin(supabase)')
        val_i = tier_code.find('!isEnrollmentTier(newTier)')
        rpc_i = tier_code.find("supabase.rpc('set_enrollment_tier'")
        self.assertTrue(-1 < auth_i < val_i < rpc_i, 'auth -> validate -> rpc order')
        self.assertEqual(tier_code.count('.rpc('), 1, 'no retry of a possibly committed mutation')
        self.assertIn("supabase.rpc('set_enrollment_tier'", self.tier_actions)
        self.assertIn("data.enrollment_id !== canonicalId", self.tier_actions)
        self.assertIn("data.changed !== (data.old_tier !== newTier)", self.tier_actions)

    def test_08_single_readonly_diagnostic_ten_metrics_safe(self):
        statements = split_sql_statements(self.verify)
        self.assertEqual(len(statements), 1)
        self.assertTrue(uncomment(statements[0]).startswith('WITH'))
        self.assertIn('checks(metric_name, passed)', statements[0])
        self.assertIn('type_safety_gate', statements[0])
        names = re.findall(r"SELECT '([a-z_]+)'", self.verify)
        self.assertEqual(len(names), 10)
        self.assertEqual(len(set(names)), 10)
        self.assertIn("'4B-1'::text AS phase", self.verify)
        self.assertNotRegex(uncomment(self.verify), r'(?i)\b(?:CREATE|ALTER|DROP|REVOKE|GRANT|SET|INSERT|UPDATE|DELETE)\s+(?:TABLE|POLICY|ROLE|INTO|FROM|ON)\b')
        # Guarded against missing relation/column/procedure
        self.assertIn("pg_attribute", self.verify)
        self.assertIn("a.attname = 'tier'", self.verify)
        self.assertIn("pg_proc", self.verify)
        self.assertIn("enrollments_verified_tier_check", self.verify)

    def test_09_previous_four_reviewed_fifth_pin_and_typo_file(self):
        expected = {
            '20261019000001_marketing_security_phase1.sql': 'e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9',
            '20261019000002_marketing_rpc_security.sql': '131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19',
            '20261019000003_signup_role_and_crm_security.sql': 'ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649',
            '20261019000004_checkout_buyer_write_security.sql': '534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1',
            '20261019000005_enrollment_mutation_security.sql': '250340d014d21a9a1a39bd1913f80b0f2b29297c907af52beb7440e984a304dc',
        }
        for filename, digest in expected.items():
            with self.subTest(filename=filename):
                self.assertEqual(hashlib.sha256((ROOT / 'supabase/migrations' / filename).read_bytes()).hexdigest(), digest)

        # Protect user typo 0-byte file
        typo_path = ROOT / 'supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql'
        self.assertTrue(typo_path.exists())
        self.assertEqual(typo_path.stat().st_size, 0)
        self.assertEqual(hashlib.sha256(typo_path.read_bytes()).hexdigest(), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')

    def test_10_migration_06_audit_logs_contract_and_upfront_lock(self):
        precheck = split_sql_statements(self.migration)[1]
        self.assertIn("170000", precheck)
        self.assertIn("180000", precheck)
        self.assertIn("SET LOCAL lock_timeout = '5s';", precheck)
        self.assertIn("LOCK TABLE public.audit_logs IN SHARE ROW EXCLUSIVE MODE NOWAIT;", precheck)
        self.assertIn("LOCK TABLE public.enrollments IN ACCESS EXCLUSIVE MODE NOWAIT;", precheck)
        self.assertIn("LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;", precheck)
        self.assertIn("v_audit_cols <> 8", precheck)
        for col_type in ['uuid', 'varchar', 'jsonb', 'timestamptz']:
            self.assertIn(f"atttypid = '{col_type}'::regtype", precheck)
        self.assertIn("has_table_privilege('postgres', 'public.audit_logs', 'INSERT')", precheck)
        self.assertIn("has_table_privilege('service_role', 'public.audit_logs', 'INSERT')", precheck)

    def test_11_migration_06_postcheck_and_acl(self):
        statements = split_sql_statements(self.migration)
        postcheck = statements[-2]
        self.assertIn("POSTCHECK GAGAL", postcheck)
        self.assertIn("attname = 'tier'", postcheck)
        self.assertIn("NOT attnotnull AND NOT atthasdef", postcheck)
        self.assertIn("enrollments_verified_tier_check", postcheck)
        self.assertIn("guard_enrollment_tier_required", postcheck)
        self.assertIn("guard_enrollment_tier_required_trg", postcheck)
        self.assertIn("set_enrollment_tier", postcheck)
        self.assertIn("has_function_privilege('anon'", postcheck)
        self.assertIn("has_function_privilege('authenticated'", postcheck)
        self.assertIn("OR NOT has_function_privilege('service_role', v_rpc_oid, 'EXECUTE')", postcheck)
        self.assertIn("aclexplode", postcheck)
        self.assertIn("has_column_privilege('authenticated', 'public.enrollments', 'tier', 'INSERT')", postcheck)
        self.assertIn("has_column_privilege('authenticated', 'public.enrollments', 'tier', 'UPDATE')", postcheck)
        self.assertIn("has_column_privilege('anon', 'public.enrollments', 'tier', 'INSERT')", postcheck)

    def test_13_prerequisite_guard_body_matches_actual_migration_five(self):
        five = (ROOT / 'supabase/migrations/20261019000005_enrollment_mutation_security.sql').read_text()
        raw = re.search(r'AS \$function\$([\s\S]*?)\$function\$;', five).group(1)
        actual_md5 = hashlib.md5(raw.replace('\r\n', '\n').encode()).hexdigest()
        precheck = split_sql_statements(self.migration)[1]
        guard = precheck.split("WHERE p.oid = to_regprocedure('public.guard_enrollment_mutation()')", 1)[1].split(') THEN', 1)[0]
        self.assertIn(f"= '{actual_md5}'", guard)
        self.assertIn("md5(replace(p.prosrc, E'\\r\\n', E'\\n'))", guard)
        self.assertLess(precheck.index('t.typoutput'), precheck.index('pg_catalog.pg_get_expr('))
        self.assertIn('pg_catalog.pg_get_expr(pg_catalog.pg_node_tree,pg_catalog.oid)', precheck)

    def test_14_self_contained_metadata_contracts(self):
        precheck = split_sql_statements(self.migration)[1]
        literal = re.search(r"\) IS DISTINCT FROM '(\[[\s\S]+?\])'::jsonb", precheck).group(1)
        rows = json.loads(literal)
        self.assertEqual([r[0] for r in rows], ['id','user_id','batch_id','status','status_reason','final_grade','attendance_percentage','created_at','enrollment_source','checkout_order_id'])
        self.assertEqual([r[1] for r in rows], list(range(1, 11)))
        self.assertTrue(all(r[4] == -1 and r[7:9] == ['', ''] for r in rows))
        for fragment in [
            'audit_logs_user_id_fkey', 'c.confkey[1]',
            "c.confupdtype = 'a' AND c.confdeltype = 'a' AND c.confmatchtype = 's'",
            'i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate',
            "a.atttypmod <> -1 OR a.attidentity <> '' OR a.attgenerated <> ''",
            "p.proconfig = ARRAY[spec.config]", "has_any_column_privilege('anon','public.enrollments'",
        ]:
            self.assertIn(fragment, precheck)
        postcheck = split_sql_statements(self.migration)[-2]
        self.assertIn('Graph policy/constraint/trigger akhir', postcheck)
        self.assertIn('IS NOT DISTINCT FROM spec.using_expression', postcheck)
        self.assertIn('IS NOT DISTINCT FROM spec.check_expression', postcheck)
        self.assertIn('p.proargtypes[0]', postcheck)
        self.assertIn('p.proargtypes[1]', postcheck)

    def test_15_diagnostic_null_is_never_ignored(self):
        self.assertNotIn('bool_and', uncomment(self.verify))
        self.assertIn(') IS NOT TRUE', self.verify)
        self.assertIn("('Allow select for authenticated users', 'r'", self.verify)
        self.assertIn('IS NOT DISTINCT FROM e.using_expression', self.verify)
        self.assertIn("has_function_privilege(to_regrole('anon')::oid", self.verify)

    def test_16_fixed_path_policy_spelling_and_diagnostic_body_consistency(self):
        self.assertIn('SET LOCAL search_path = pg_catalog;', self.migration)
        self.assertNotIn("'((auth.uid() IS NOT NULL) AND app_is_admin())'", self.migration)
        self.assertNotRegex(self.migration, r"= 'app_is_lms_member\(\)'")
        self.assertIn("'public.app_is_lms_member()'", self.migration)
        for name in ['guard_enrollment_tier_required()', 'set_enrollment_tier(p_enrollment_id uuid, p_tier text)']:
            section = self.migration.split(f'CREATE FUNCTION public.{name}', 1)[1]
            raw = re.search(r'AS \$function\$([\s\S]*?)\$function\$;', section).group(1)
            actual = hashlib.md5(raw.replace('\r\n', '\n').encode()).hexdigest()
            self.assertIn(f"= '{actual}'", self.verify)
        self.assertIn("md5(replace(p.prosrc, E'\\r\\n', E'\\n'))", self.verify)
        self.assertNotIn('md5(trim(', self.verify)
        self.assertIn("pg_catalog.pg_function_is_visible(pg_catalog.to_regprocedure('public.app_is_admin()'))", self.verify)
        self.assertIn("p.proargnames = ARRAY['p_enrollment_id','p_tier']", self.verify)
        self.assertIn('con.conkey = ARRAY[11]::smallint[]', self.verify)

    def test_12_rpc_receipt_five_fields_and_no_swallow(self):
        _, body = function_body(self.migration, 'public.set_enrollment_tier(p_enrollment_id uuid, p_tier text)')
        for field in ['enrollment_id', 'batch_id', 'old_tier', 'new_tier', 'changed']:
            self.assertIn(f"'{field}'", body)
        self.assertNotRegex(body, r'(?i)\bEXCEPTION\s+WHEN\b')


if __name__ == '__main__':
    unittest.main(verbosity=2)
