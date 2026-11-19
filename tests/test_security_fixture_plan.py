#!/usr/bin/env python3
"""Production-validator regressions, selected invariants only; no SQL/runtime proof.

Every negative case deep-copies the repository manifest. CLI tests call actual
main() with mocked file contents; no subprocess, network, SQL parser, or /tmp.
Broad loops are subcases, not additional independent runtime security scenarios.
"""
import copy
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.validate_security_fixture_plan import CALLS, SEEDS, main, validate_fixture_plan

PLAN_PATH = ROOT / "docs/audit/security_fixture_plan.json"


def scenario(plan, sid):
    return next(row for row in plan["scenarios"] if row["scenario_id"] == sid)


def set_path(plan, path, value):
    parent = plan
    for key in path[:-1]:
        parent = parent[key]
    parent[path[-1]] = value


def set_param(plan, sid, key, value):
    scenario(plan, sid)["parameters"][key] = value


def set_assertion(plan, sid, field, value, key="expected_value"):
    # Fail loudly if the intended production boundary disappears; never silent no-op.
    item = next(a for a in scenario(plan, sid)["poststate_assertions"] if a["field"] == field)
    item[key] = value


NEGATIVES = [
    ("root_array", lambda p: [], "Root"),
    ("missing_section", lambda p: p.pop("marketing_programs"), "marketing_programs"),
    ("null_collection", lambda p: p.update(checkout_orders=None), "checkout_orders"),
    ("unhashable_id", lambda p: set_path(p, ("actors", 0, "id"), []), "actors"),
    ("unhashable_role", lambda p: set_path(p, ("actors", 0, "role"), {}), "role"),
    ("unhashable_reference", lambda p: set_path(p, ("marketing_programs", 0, "lms_program_id"), {}), "lms_program_id"),
    ("unhashable_enrollment_batch", lambda p: set_path(p, ("enrollments", 0, "batch_id"), []), "batch_id"),
    ("unhashable_message_room", lambda p: set_path(p, ("chat_messages", 0, "room_id"), []), "room_id"),
    ("boolean_price", lambda p: set_path(p, ("marketing_program_tiers", 0, "price"), True), "price"),
    ("boolean_amount", lambda p: set_path(p, ("checkout_orders", 0, "amount"), True), "amount"),
    ("numeric_access_flag", lambda p: set_path(p, ("checkout_orders", 0, "access_granted"), 1), "access_granted"),
    ("numeric_moderation", lambda p: set_path(p, ("actors", 0, "portfolio_status"), 1), "portfolio_status"),
    ("numeric_opt_in", lambda p: set_path(p, ("portfolio_publication_consents", 0, "owner_opt_in"), 1), "owner_opt_in"),
    ("unknown_order_tier", lambda p: set_path(p, ("checkout_orders", 0, "tier_type"), "administrator"), "tier_type"),
    ("unknown_video_tier", lambda p: set_path(p, ("video_access_grants", 0, "tier"), "administrator"), "tier"),
    ("mismatched_grant_tier", lambda p: set_path(p, ("video_access_grants", 0, "tier"), "expert"), "mapping"),
    ("catalog_price_mismatch", lambda p: set_path(p, ("checkout_orders", 0, "amount"), 999999), "catalog"),
    ("legacy_enum_selesai", lambda p: set_path(p, ("enrollments", 0, "status"), "selesai"), "status"),
    ("legacy_enum_menunggu", lambda p: set_path(p, ("enrollments", 0, "status"), "menunggu_verifikasi"), "status"),
    ("new_seed_null_tier", lambda p: set_path(p, ("enrollments", 0, "tier"), None), "tier"),
    ("new_seed_junior_tier", lambda p: set_path(p, ("enrollments", 0, "tier"), "junior"), "tier"),
    ("dangling_order", lambda p: set_path(p, ("enrollments", 0, "checkout_order_id"), "70000000-0000-0000-9999-999999999999"), "checkout_order_id"),
    ("order_user_mismatch", lambda p: set_path(p, ("enrollments", 0, "checkout_order_id"), p["checkout_orders"][0]["id"]), "owner"),
    ("order_program_mismatch", lambda p: set_path(p, ("marketing_programs", 0, "lms_program_id"), p["lms_programs"][1]["id"]), "mapping"),
    ("global_id_collision", lambda p: set_path(p, ("lms_programs", 0, "id"), p["actors"][0]["id"]), "collision"),
    ("buyer_lms_promotion", lambda p: set_path(p, ("enrollments", 0, "user_id"), p["actors"][6]["id"]), "role-NULL"),
    ("bad_certificate_calendar", lambda p: set_path(p, ("certificates", 0, "issued_at"), "2026-02-30T10:00:00Z"), "issued_at"),
    ("date_only_timestamp", lambda p: set_path(p, ("certificates", 0, "issued_at"), "2026-10-20"), "issued_at"),
    ("zoneless_timestamp", lambda p: set_path(p, ("certificates", 0, "issued_at"), "2026-10-20T10:00:00"), "issued_at"),
    ("bad_offset", lambda p: set_path(p, ("certificates", 0, "issued_at"), "2026-10-20T10:00:00+14:01"), "issued_at"),
    ("hostname_suffix", lambda p: set_path(p, ("certificates", 0, "pdf_url"), "https://example.invalid.attacker.com/cert.pdf"), "pdf_url"),
    ("hostname_credentials", lambda p: set_path(p, ("certificates", 0, "pdf_url"), "https://user:pass@example.invalid/cert.pdf"), "pdf_url"),
    ("http_url", lambda p: set_path(p, ("certificates", 0, "pdf_url"), "http://example.invalid/cert.pdf"), "pdf_url"),
    ("bad_port", lambda p: set_path(p, ("certificates", 0, "pdf_url"), "https://example.invalid:bad/cert.pdf"), "pdf_url"),
    ("explicit_port", lambda p: set_path(p, ("certificates", 0, "pdf_url"), "https://example.invalid:443/cert.pdf"), "pdf_url"),
    ("empty_port", lambda p: set_path(p, ("certificates", 0, "pdf_url"), "https://example.invalid:/cert.pdf"), "pdf_url"),
    ("url_control", lambda p: set_path(p, ("certificates", 0, "pdf_url"), "https://example.invalid/\x00.pdf"), "pdf_url"),
    ("manual_image_external", lambda p: set_path(p, ("certificates", 0, "manual_image_url"), "https://evil.example/image.jpg"), "manual_image_url"),
    ("schema_external", lambda p: p.update({"$schema": "https://evil.example/schema"}), "$schema"),
    ("email_subdomain", lambda p: set_path(p, ("actors", 0, "email"), "a@sub.example.invalid"), "email"),
    ("actor_alias_overwrites_id", lambda p: set_path(p, ("actors", 0, "key"), p["checkout_orders"][0]["id"]), "key"),
    ("username_newline", lambda p: set_path(p, ("actors", 0, "username"), "admin-fixture\n"), "username"),
    ("username_too_long", lambda p: set_path(p, ("actors", 0, "username"), "a" * 81), "username"),
    ("duplicate_username", lambda p: set_path(p, ("actors", 0, "username"), p["actors"][1]["username"]), "duplicate"),
    ("consent_true_missing_time", lambda p: set_path(p, ("portfolio_publication_consents", 0, "consented_at"), None), "CHECK"),
    ("consent_true_withdrawn", lambda p: set_path(p, ("portfolio_publication_consents", 0, "withdrawn_at"), "2026-10-22T11:00:00Z"), "CHECK"),
    ("consent_historical_missing_withdrawal", lambda p: set_path(p, ("portfolio_publication_consents", 1, "withdrawn_at"), None), "CHECK"),
    ("recovery_empty", lambda p: p.update(stop_and_recovery_matrix=[]), "stop_and_recovery_matrix"),
    ("recovery_missing", lambda p: p["stop_and_recovery_matrix"].pop(), "stop_and_recovery_matrix"),
    ("inventory_missing", lambda p: p["staging_table_inventory"].pop(), "staging_table_inventory"),
    ("outbound_gate_reopened", lambda p: p["manifest_metadata"].update(outbound_trigger_effects_status="APPROVED"), "outbound_trigger_effects_status"),
    ("isolation_missing", lambda p: p.pop("scenario_isolation"), "scenario_isolation"),
    ("nested_prerequisite", lambda p: scenario(p, "SCEN-000004-04").update(migration_prerequisites=[{}]), "migration_prerequisites"),
    ("migration_object_dict", lambda p: scenario(p, "SCEN-000010-01").update(migration_object={"x": 1}), "migration_object"),
    ("symbol_unhashable", lambda p: scenario(p, "SCEN-000005-04").update(declared_symbols=[{"symbol": [], "type": "enrollment"}]), "symbol"),
    ("symbol_overwrites_user", lambda p: scenario(p, "SCEN-000006-04").update(declared_symbols=[{"symbol": p["actors"][0]["id"], "type": "enrollment"}], parameters={"p_enrollment_id": p["actors"][0]["id"], "p_tier": "bootcamp"}), "symbol"),
    ("missing_parameters", lambda p: scenario(p, "SCEN-000004-04").pop("parameters"), "parameters"),
    ("null_parameters", lambda p: scenario(p, "SCEN-000004-04").update(parameters=None), "parameters"),
    ("rpc_order_is_user", lambda p: set_param(p, "SCEN-000004-04", "p_order_id", p["actors"][0]["id"]), "p_order_id"),
    ("rpc_enrollment_is_user", lambda p: set_param(p, "SCEN-000006-04", "p_enrollment_id", p["actors"][0]["id"]), "p_enrollment_id"),
    ("rpc_enrollment_dangling", lambda p: set_param(p, "SCEN-000006-04", "p_enrollment_id", "70000000-0000-0000-9999-999999999999"), "p_enrollment_id"),
    ("unexpected_rpc_parameter", lambda p: set_param(p, "SCEN-000006-04", "unexpected", True), "unexpected"),
    ("fictional_confirmed_at_parameter", lambda p: set_param(p, "SCEN-000004-04", "p_confirmed_at", "2026-10-23T10:00:00Z"), "p_confirmed_at"),
    ("rpc_expiry_object", lambda p: set_param(p, "SCEN-000004-04", "p_expires_at", {}), "p_expires_at"),
    ("rpc_notes_object", lambda p: set_param(p, "SCEN-000004-04", "p_admin_notes", {}), "p_admin_notes"),
    ("message_dangling_room", lambda p: set_param(p, "SCEN-000010-02", "room_id", "70000000-0000-0000-9999-999999999999"), "room_id"),
    ("message_content_object", lambda p: set_param(p, "SCEN-000010-02", "content", {}), "content"),
    ("message_execute", lambda p: scenario(p, "SCEN-000010-02").update(operation="EXECUTE"), "operation"),
    ("unknown_target", lambda p: scenario(p, "SCEN-000010-02").update(target_object="public.nonexistent"), "target"),
    ("wrong_layer", lambda p: scenario(p, "SCEN-000010-02").update(layer="application_dal"), "layer"),
    ("scenario_invalid_status", lambda p: set_param(p, "SCEN-000005-04", "status", "selesai"), "status"),
    ("scenario_invalid_tier", lambda p: set_param(p, "SCEN-000005-04", "tier", "administrator"), "tier"),
    ("scenario_invalid_user", lambda p: set_param(p, "SCEN-000005-04", "user_id", []), "user_id"),
    ("non_denial_null_tier", lambda p: set_param(p, "SCEN-000005-04", "tier", None), "NULL tier"),
    ("table_target_unhashable", lambda p: set_param(p, "SCEN-000005-05", "target_enrollment_id", []), "target_enrollment_id"),
    ("scenario_certificate_url_external", lambda p: set_param(p, "SCEN-000011-02", "pdf_url", "https://evil.example/file.pdf"), "pdf_url"),
    ("scenario_checkout_url_external", lambda p: set_param(p, "SCEN-000004-01", "payment_proof_url", "https://evil.example/proof"), "payment_proof_url"),
    ("unknown_capability", lambda p: set_param(p, "SCEN-APP-GRANT-01", "cap", "view_videos"), "cap"),
    ("missing_capability_batch", lambda p: scenario(p, "SCEN-APP-GRANT-01")["parameters"].pop("batchId"), "batchId"),
    ("cert_lookup_id_instead_of_token", lambda p: set_param(p, "SCEN-APP-CERT-01", "rawToken", p["certificates"][0]["id"]), "rawToken"),
    ("portfolio_unknown_username", lambda p: set_param(p, "SCEN-APP-PORT-01", "rawUsername", "missing-user"), "rawUsername"),
    ("getter_fictional_name", lambda p: scenario(p, "SCEN-APP-CERT-01").update(target_object="src/lib/public-certificate.server.ts:getPublicCertificateById"), "target"),
    ("unknown_outcome", lambda p: scenario(p, "SCEN-000004-01").update(expected_outcome="EXECUTED_PASS"), "expected_outcome"),
    ("app_error_as_sqlstate", lambda p: scenario(p, "SCEN-APP-GRANT-02").update(expected_outcome="denied_42501"), "application errors"),
    ("assertions_empty", lambda p: scenario(p, "SCEN-000004-01").update(prestate_assertions=[]), "prestate_assertions"),
    ("assertion_field_unknown", lambda p: set_assertion(p, "SCEN-000004-04", "status", "unknown_field", "field"), "field"),
    ("assertion_ref_dangling", lambda p: set_assertion(p, "SCEN-000004-04", "status", "garbage", "entity_ref"), "entity_ref"),
    ("assertion_nullable_bool_string", lambda p: set_assertion(p, "SCEN-000012-05", "portfolio_status", "not-a-bool"), "expected_value"),
    ("keyset_nested_dict", lambda p: set_assertion(p, "SCEN-APP-CERT-01", "keyset", [{}]), "expected_value"),
    ("keyset_forbidden_code", lambda p: set_assertion(p, "SCEN-APP-CERT-01", "keyset", ["verification_code"]), "exact_keyset"),
    ("row_count_negative", lambda p: set_assertion(p, "SCEN-000004-01", "row_count", -1), "expected_value"),
    ("omission_of_public_name", lambda p: set_assertion(p, "SCEN-APP-CERT-01", "verification_code", "recipientName"), "omitted_key"),
    ("setup_actor_missing", lambda p: scenario(p, "SCEN-000012-04")["setup_steps"][0].pop("actor_ref"), "actor_ref"),
    ("setup_nonadmin", lambda p: scenario(p, "SCEN-000012-04")["setup_steps"][0].update(actor_ref="actor_student_a_active"), "authenticated admin"),
    ("setup_params_missing", lambda p: scenario(p, "SCEN-000012-04")["setup_steps"][0].pop("parameters"), "parameters"),
    ("setup_operation_object", lambda p: scenario(p, "SCEN-000012-04")["setup_steps"][0].update(operation={}), "operation"),
    ("setup_step_boolean", lambda p: scenario(p, "SCEN-000012-04")["setup_steps"][0].update(step_number=True), "step"),
    ("missing_chat_prerequisites", lambda p: scenario(p, "SCEN-000010-01").update(migration_prerequisites=["baseline_000001_000003"]), "migration_prerequisites"),
    ("missing_live_prerequisites", lambda p: scenario(p, "SCEN-000004-04").update(migration_prerequisites=["baseline_000001_000003", "000004"]), "migration_prerequisites"),
    ("reopen_blocked_setup", lambda p: scenario(p, "SCEN-000006-07").update(status="DESIGNED_NOT_EXECUTED", blocked_reason=None), "BLOCKED_SETUP"),
    ("anonymous_is_buyer", lambda p: scenario(p, "SCEN-000006-06").update(actor_ref="actor_buyer_role_null"), "anonymous"),
    ("coverage_all_removed", lambda p: p.update(scenarios=[p["scenarios"][0]]), "coverage"),
    ("target_draft_mismatch", lambda p: scenario(p, "SCEN-000010-01").update(migration_object="000004"), "migration_object"),
    ("query_result_wrong_entity_type", lambda p: set_assertion(p, "SCEN-000004-03", "id", p["actors"][0]["id"]), "expected_value"),
    ("keyset_duplicate", lambda p: set_assertion(p, "SCEN-APP-CERT-01", "keyset", ["recipientName", "recipientName", "certificateNumber", "programName", "batchName", "issuedAt", "status"]), "exact_keyset"),
    ("planned_symbol_bad_uuid", lambda p: scenario(p, "SCEN-000005-04").update(declared_symbols=[{"symbol": "70000000-not-a-uuid", "type": "enrollment"}]), "symbol"),
    ("planned_duplicate_declaration", lambda p: scenario(p, "SCEN-000005-04")["declared_symbols"].append(copy.deepcopy(scenario(p, "SCEN-000005-04")["declared_symbols"][0])), "symbol"),
    ("setup_service_context", lambda p: scenario(p, "SCEN-000012-04")["setup_steps"][0].update(actor_context="service_role"), "authenticated admin"),
]


class FixturePlanTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan = json.loads(PLAN_PATH.read_text(encoding="utf-8"))

    def assert_diagnostics(self, errors):
        self.assertIsInstance(errors, list)
        self.assertTrue(all(isinstance(error, str) for error in errors))

    def test_canonical_manifest(self):
        self.assertEqual(validate_fixture_plan(self.plan), [])

    def test_valid_variations(self):
        for status in ("lulus", "tidak lulus", "mengundurkan diri", "tidak_lulus", "mengundurkan_diri", "nonaktif"):
            with self.subTest(status=status):
                plan = copy.deepcopy(self.plan)
                plan["enrollments"][0]["status"] = status
                self.assertEqual(validate_fixture_plan(plan), [])
        for withdrawn in (None, "2026-10-22T11:00:00Z"):
            plan = copy.deepcopy(self.plan)
            plan["portfolio_publication_consents"][3]["withdrawn_at"] = withdrawn
            self.assertEqual(validate_fixture_plan(plan), [])
        for offset in ("+14:00", "-14:00", "-13:00"):
            plan = copy.deepcopy(self.plan)
            plan["certificates"][0]["issued_at"] = "2026-10-20T10:00:00" + offset
            self.assertEqual(validate_fixture_plan(plan), [])
        plan = copy.deepcopy(self.plan)
        set_assertion(plan, "SCEN-APP-CERT-01", "keyset", list(reversed(next(a["expected_value"] for a in scenario(plan, "SCEN-APP-CERT-01")["poststate_assertions"] if a["field"] == "keyset"))))
        self.assertEqual(validate_fixture_plan(plan), [])
        plan = copy.deepcopy(self.plan)
        extra = copy.deepcopy(scenario(plan, "SCEN-000004-03"))
        extra["scenario_id"] = "SCEN-EXTRA-ADMIN-READ"
        extra["actor_ref"] = "actor_admin"
        extra["expected_outcome"] = "allowed_all"
        extra["poststate_assertions"] = [{"entity_ref": "query_result", "field": "row_count", "operator": "equals", "expected_value": len(plan["checkout_orders"])}]
        plan["scenarios"].append(extra)
        self.assertEqual(validate_fixture_plan(plan), [])

    def test_duplicate_catalog_and_certificate_constraints(self):
        for section, key in (("marketing_program_tiers", "program_id"), ("certificates", "enrollment_id"), ("certificates", "certificate_number"), ("certificates", "verification_code")):
            with self.subTest(section=section, key=key):
                plan = copy.deepcopy(self.plan)
                row = copy.deepcopy(plan[section][0])
                row["id"] = "70000000-0000-0000-0999-999999999999"
                plan[section].append(row)
                self.assertTrue(validate_fixture_plan(plan))

    def test_direct_cardinality_and_participant_identity(self):
        plan = copy.deepcopy(self.plan)
        plan["chat_participants"].pop(0)
        self.assertTrue(validate_fixture_plan(plan))
        plan = copy.deepcopy(self.plan)
        plan["chat_participants"].append(copy.deepcopy(plan["chat_participants"][0]))
        self.assertTrue(validate_fixture_plan(plan))

    def test_all_required_call_parameters(self):
        for item in self.plan["scenarios"]:
            for key in CALLS[(item["target_object"], item["operation"])][0]:
                with self.subTest(scenario=item["scenario_id"], key=key):
                    orig = item["parameters"].pop(key)
                    try:
                        self.assertTrue(any("parameters" in e for e in validate_fixture_plan(self.plan)))
                    finally:
                        item["parameters"][key] = orig

    def test_unknown_keys_in_every_main_and_setup_call(self):
        for index, item in enumerate(self.plan["scenarios"]):
            for target in ("main", *range(len(item["setup_steps"]))):
                with self.subTest(scenario=index, target=target):
                    call = self.plan["scenarios"][index] if target == "main" else self.plan["scenarios"][index]["setup_steps"][target]
                    call["parameters"]["not_a_declared_parameter"] = True
                    try:
                        self.assertTrue(any("unexpected field" in e for e in validate_fixture_plan(self.plan)))
                    finally:
                        call["parameters"].pop("not_a_declared_parameter")

    def test_nested_shape_diagnostics_no_crashes(self):
        # These are repeated shape subcases, not hundreds of security scenarios.
        paths = []
        for section in SEEDS:
            paths += [(section, 0, key) for key in self.plan[section][0]]
        for index, item in enumerate(self.plan["scenarios"]):
            paths += [("scenarios", index, key) for key in item]
            paths += [("scenarios", index, "parameters", key) for key in item["parameters"]]
            for name in ("prestate_assertions", "poststate_assertions"):
                paths += [("scenarios", index, name, 0, key) for key in item[name][0]]
            for pos, step in enumerate(item["setup_steps"]):
                paths += [("scenarios", index, "setup_steps", pos, key) for key in step]
        self.shape_subcases = len(paths) * 4
        for path in paths:
            parent = self.plan
            for key in path[:-1]:
                parent = parent[key]
            orig = parent[path[-1]]
            for value in ([], {}, [{}], None):
                with self.subTest(path=path, shape=type(value).__name__):
                    parent[path[-1]] = value
                    self.assert_diagnostics(validate_fixture_plan(self.plan))
            parent[path[-1]] = orig

    def test_parameter_values_are_typed_not_only_present(self):
        for item in self.plan["scenarios"]:
            for key in item["parameters"]:
                orig = item["parameters"][key]
                for value in ([], {}):
                    with self.subTest(scenario=item["scenario_id"], key=key, value=value):
                        item["parameters"][key] = value
                        errors = validate_fixture_plan(self.plan)
                        self.assertTrue(any("parameters" in error for error in errors))
                item["parameters"][key] = orig

    def test_semantic_coverage_cannot_be_replaced_by_allowed_clones(self):
        plan = copy.deepcopy(self.plan)
        allowed = copy.deepcopy(scenario(plan, "SCEN-000005-04"))
        for index, item in enumerate(plan["scenarios"]):
            if item["target_object"] == "public.enrollments" and item["migration_object"] == "000005":
                replacement = copy.deepcopy(allowed)
                replacement["scenario_id"] = f"REPLACED-{index}"
                plan["scenarios"][index] = replacement
        self.assertTrue(any("coverage" in error for error in validate_fixture_plan(plan)))

    def test_portfolio_certificate_expected_values_are_minimal_typed_dtos(self):
        for value in ([1], [{"verification_code": "SECRET"}], [{"certificateNumber": "CERT-X", "programName": "Program", "batchName": "Batch", "issuedAt": None, "status": "revoked"}]):
            plan = copy.deepcopy(self.plan)
            scenario(plan, "SCEN-APP-PORT-01")["poststate_assertions"].append({"entity_ref": "portfolio_dto", "field": "certificates", "operator": "equals", "expected_value": value})
            self.assertTrue(any("expected_value" in error for error in validate_fixture_plan(plan)))
        plan = copy.deepcopy(self.plan)
        scenario(plan, "SCEN-APP-PORT-01")["poststate_assertions"].append({"entity_ref": "portfolio_dto", "field": "certificates", "operator": "equals", "expected_value": [{"certificateNumber": "CERT-X", "programName": "Program", "batchName": "Batch", "issuedAt": None, "status": "valid"}]})
        self.assertEqual(validate_fixture_plan(plan), [])

    def test_cli_real_main_with_mocked_file_contents(self):
        nested = copy.deepcopy(self.plan)
        scenario(nested, "SCEN-000004-04")["migration_prerequisites"] = [{}]
        for contents, expected in ((json.dumps(self.plan), 0), ("[]", 1), ("{bad json", 1), (json.dumps(nested), 1)):
            with self.subTest(expected=expected, prefix=contents[:20]):
                with patch("sys.argv", ["validate_security_fixture_plan.py", "fixture.json"]), patch.object(Path, "read_text", return_value=contents), patch("sys.stderr", new_callable=io.StringIO) as err, patch("sys.stdout", new_callable=io.StringIO) as out:
                    self.assertEqual(main(), expected)
                    self.assertIn("Validation PASSED" if expected == 0 else "Error" if contents == "{bad json" else "Validation FAILED", out.getvalue() if expected == 0 else err.getvalue())
        with patch("sys.argv", ["validate_security_fixture_plan.py", "missing.json"]), patch.object(Path, "read_text", side_effect=FileNotFoundError("missing fixture")), patch("sys.stderr", new_callable=io.StringIO) as err:
            self.assertEqual(main(), 1)
            self.assertIn("missing fixture", err.getvalue())


# Each named negative is an independently reported unittest, using production code.
for name, mutate, diagnostic_path in NEGATIVES:
    def make_test(mutator, expected_path):
        def test(self):
            candidate = copy.deepcopy(self.plan)
            if expected_path == "Root":
                candidate = mutator(candidate)
            else:
                mutator(candidate)
            errors = validate_fixture_plan(candidate)
            self.assert_diagnostics(errors)
            self.assertTrue(errors, "invalid mutation was accepted")
            self.assertTrue(any(expected_path in error for error in errors), (expected_path, errors))
        return test
    setattr(FixturePlanTests, "test_negative_" + name, make_test(mutate, diagnostic_path))


if __name__ == "__main__":
    unittest.main()
