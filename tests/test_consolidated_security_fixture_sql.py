#!/usr/bin/env python3
"""tests/test_consolidated_security_fixture_sql.py
Comprehensive Offline Unit Tests for Consolidated Security Fixture SQL

Verifies:
1. Single closed transaction: starts with BEGIN;, ends with ROLLBACK;, zero COMMIT statements.
2. No forbidden statements (DISABLE TRIGGER, session_replication_role, relaxing grants/policies).
3. Fail-closed staging precheck covering all 17 operational tables and 000004-000012 metadata.
4. Deterministic seeding integrity for all 34 manifest entity UUIDs and 9 actors.
5. Scenario isolation: all SQL scenarios have SAVEPOINT and matching ROLLBACK TO SAVEPOINT.
6. Negative fail-closed assertions (42501, 23514, 22023, 0 rows, KEAMANAN GAGAL).
7. 5 BLOCKED_SETUP scenarios documented with exact blocked reasons from manifest.
8. Privileged final verification DO block before final ROLLBACK.
"""

import json
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
PLAN_PATH = ROOT / "docs/audit/security_fixture_plan.json"
SQL_PATH = ROOT / "docs/audit/staging_consolidated_security_fixture.sql"


class ConsolidatedSecurityFixtureSQLTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not PLAN_PATH.exists():
            raise FileNotFoundError(f"Missing plan manifest: {PLAN_PATH}")
        if not SQL_PATH.exists():
            raise FileNotFoundError(f"Missing SQL fixture: {SQL_PATH}")

        with open(PLAN_PATH, "r", encoding="utf-8") as f:
            cls.plan = json.load(f)
        with open(SQL_PATH, "r", encoding="utf-8") as f:
            cls.sql = f.read()

        # Non-comment, non-empty lines
        cls.code_lines = [
            line.strip()
            for line in cls.sql.splitlines()
            if line.strip() and not line.strip().startswith("--")
        ]

    def test_01_transaction_boundary_and_zero_commit(self):
        """Verifies single BEGIN; at start, single ROLLBACK; at end, and zero COMMIT."""
        self.assertTrue(len(self.code_lines) >= 2)
        self.assertEqual(
            self.code_lines[0],
            "BEGIN;",
            "First executable SQL statement must be 'BEGIN;'",
        )
        self.assertEqual(
            self.code_lines[-1],
            "ROLLBACK;",
            "Final executable SQL statement must be 'ROLLBACK;'",
        )

        # Zero COMMIT statements anywhere (including case-insensitive regex word boundary)
        commit_matches = re.findall(r"\bCOMMIT\b", self.sql, re.IGNORECASE)
        self.assertEqual(
            commit_matches,
            [],
            f"Found forbidden COMMIT statements: {commit_matches}",
        )

        # Ensure no un-isolated BEGIN; or standalone ROLLBACK; inside the file
        begin_count = sum(1 for line in self.code_lines if line == "BEGIN;")
        self.assertEqual(
            begin_count,
            1,
            f"Expected exactly 1 top-level BEGIN;, found {begin_count}",
        )

        # Top-level ROLLBACK; (not ROLLBACK TO SAVEPOINT) should be exactly 1 at the end
        rollback_count = sum(
            1 for line in self.code_lines if re.match(r"^ROLLBACK\s*;\s*$", line)
        )
        self.assertEqual(
            rollback_count,
            1,
            f"Expected exactly 1 top-level ROLLBACK;, found {rollback_count}",
        )

    def test_02_forbidden_security_operations_absent(self):
        """Verifies absence of trigger disable, replication bypass, or policy loosening."""
        forbidden_patterns = [
            (r"DISABLE\s+TRIGGER", "DISABLE TRIGGER statement detected"),
            (r"session_replication_role", "session_replication_role manipulation detected"),
            (r"\breplica\b", "replica mode reference detected"),
            (
                r"GRANT\s+.*?\s+TO\s+(authenticated|anon|public)",
                "Privilege escalation GRANT to unprivileged role detected",
            ),
            (r"DROP\s+POLICY", "DROP POLICY statement detected"),
            (r"ALTER\s+TABLE\s+.*?\s+DISABLE\s+ROW\s+LEVEL\s+SECURITY", "RLS disable detected"),
        ]
        for pattern, desc in forbidden_patterns:
            matches = re.findall(pattern, self.sql, re.IGNORECASE)
            self.assertEqual(matches, [], f"{desc}: {matches}")

    def test_03_precheck_staging_inventory_coverage_and_fail_closed(self):
        """Verifies clean staging precheck for all 17 inventory tables with ERRCODE 55000."""
        # Find precheck DO block
        inventory = self.plan.get("staging_table_inventory", [])
        self.assertEqual(
            len(inventory),
            17,
            "Manifest staging_table_inventory must contain 17 tables",
        )

        # Every table must appear in the precheck DO block array
        for table in inventory:
            self.assertIn(
                f"'{table}'",
                self.sql,
                f"Operational table {table} missing from staging precheck",
            )

        # Precheck must fail closed with 55000
        self.assertIn("ERRCODE = '55000'", self.sql)
        self.assertIn("PRECHECK GAGAL: Staging tidak bersih", self.sql)

    def test_04_precheck_metadata_drafts_000004_to_000012(self):
        """Verifies metadata precheck validates artifacts of migrations 000004-000012."""
        required_metadata_tokens = [
            "confirm_checkout_order",
            "guard_enrollment_mutation_trg",
            "enrollments",
            "tier",
            "set_enrollment_tier",
            "guard_enrollment_tier_required_trg",
            "guard_batch_mentor_mutation_trg",
            "app_is_assigned_mentor",
            "get_or_create_direct_chat_room",
            "guard_chat_participant_immutable_identity_trg",
            "app_can_access_chat_room",
            "guard_certificate_mutation_trg",
            "portfolio_publication_consents",
            "set_my_portfolio_publication_opt_in",
            "set_portfolio_publication_suspension",
            "guard_users_portfolio_moderation_trg",
        ]
        for token in required_metadata_tokens:
            self.assertIn(
                token,
                self.sql,
                f"Metadata precheck missing validation token: {token}",
            )

    def test_05_deterministic_seeding_integrity(self):
        """Verifies all 34 primary entity UUIDs and 9 actors are seeded with valid attributes."""
        # Collect all primary UUIDs from manifest seed collections
        expected_uuids = set()
        for a in self.plan["actors"]:
            expected_uuids.add(a["id"])
        for p in self.plan["lms_programs"]:
            expected_uuids.add(p["id"])
        for mp in self.plan["marketing_programs"]:
            expected_uuids.add(mp["id"])
            expected_uuids.add(mp["lms_program_id"])
        for b in self.plan["lms_batches"]:
            expected_uuids.add(b["id"])
            expected_uuids.add(b["program_id"])
        for t in self.plan["marketing_program_tiers"]:
            expected_uuids.add(t["id"])
            expected_uuids.add(t["program_id"])
        for o in self.plan["checkout_orders"]:
            expected_uuids.add(o["id"])
            expected_uuids.add(o["user_id"])
            expected_uuids.add(o["program_id"])
        for v in self.plan["video_access_grants"]:
            expected_uuids.add(v["id"])
            expected_uuids.add(v["user_id"])
            expected_uuids.add(v["program_id"])
            expected_uuids.add(v["order_id"])
            expected_uuids.add(v["granted_by"])
        for bm in self.plan["batch_mentors"]:
            expected_uuids.add(bm["batch_id"])
            expected_uuids.add(bm["mentor_id"])
        for e in self.plan["enrollments"]:
            expected_uuids.add(e["id"])
            expected_uuids.add(e["user_id"])
            expected_uuids.add(e["batch_id"])
            if e.get("checkout_order_id"):
                expected_uuids.add(e["checkout_order_id"])
        for r in self.plan["chat_rooms"]:
            expected_uuids.add(r["id"])
            if r.get("batch_id"):
                expected_uuids.add(r["batch_id"])
        for cp in self.plan["chat_participants"]:
            expected_uuids.add(cp["room_id"])
            expected_uuids.add(cp["user_id"])
        for m in self.plan["chat_messages"]:
            expected_uuids.add(m["id"])
            expected_uuids.add(m["room_id"])
            expected_uuids.add(m["sender_id"])
        for c in self.plan["certificates"]:
            expected_uuids.add(c["id"])
            expected_uuids.add(c["enrollment_id"])
            if c.get("revoked_by"):
                expected_uuids.add(c["revoked_by"])
        for pc in self.plan["portfolio_publication_consents"]:
            expected_uuids.add(pc["user_id"])

        self.assertEqual(len(expected_uuids), 34)

        # Ensure all 34 UUIDs are present in the SQL text
        for uid in expected_uuids:
            self.assertIn(
                uid,
                self.sql,
                f"Seeding UUID {uid} missing in consolidated fixture SQL",
            )

        # Actor specifics
        for actor in self.plan["actors"]:
            self.assertIn(actor["id"], self.sql)
            self.assertIn(actor["email"], self.sql)
            self.assertTrue(actor["email"].endswith("@example.invalid"))
            self.assertIn(actor["username"], self.sql)

    def test_06_scenario_savepoint_isolation_and_coverage(self):
        """Verifies all 46 SQL scenarios are implemented with matching SAVEPOINT and ROLLBACK."""
        sql_scenarios = [s for s in self.plan["scenarios"] if s["layer"] == "sql_database"]
        self.assertEqual(
            len(sql_scenarios),
            46,
            "Plan manifest must define exactly 46 SQL scenarios (41 active + 5 blocked)",
        )

        for s in sql_scenarios:
            sid = s["scenario_id"]
            sp_name = sid.replace("SCEN-", "scen_").replace("-", "_").lower()

            # Verify scenario comment / header exists
            self.assertIn(
                sid,
                self.sql,
                f"Scenario ID {sid} missing from consolidated SQL",
            )

            # Verify SAVEPOINT scen_xxx; exists
            sp_pattern = rf"SAVEPOINT\s+{re.escape(sp_name)}\s*;"
            sp_match = re.search(sp_pattern, self.sql, re.IGNORECASE)
            self.assertIsNotNone(
                sp_match,
                f"Missing 'SAVEPOINT {sp_name};' for scenario {sid}",
            )

            # Verify ROLLBACK TO SAVEPOINT scen_xxx; exists
            rb_pattern = rf"ROLLBACK\s+TO\s+SAVEPOINT\s+{re.escape(sp_name)}\s*;"
            rb_match = re.search(rb_pattern, self.sql, re.IGNORECASE)
            self.assertIsNotNone(
                rb_match,
                f"Missing 'ROLLBACK TO SAVEPOINT {sp_name};' for scenario {sid}",
            )

            # Verify SAVEPOINT appears before ROLLBACK TO SAVEPOINT
            self.assertTrue(
                sp_match.start() < rb_match.start(),
                f"SAVEPOINT must precede ROLLBACK TO SAVEPOINT for {sid}",
            )

    def test_07_fail_closed_negative_assertions_defined(self):
        """Verifies negative scenarios check specific SQLSTATE codes or zero rows and fail closed."""
        negative_scenarios = [
            (
                "SCEN-000004-01",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000004-02",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000005-01",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000005-02",
                ["v_rows", "ROW_COUNT"],
            ),
            (
                "SCEN-000005-03",
                ["v_rows", "ROW_COUNT"],
            ),
            (
                "SCEN-000006-02",
                ["check_violation", "23514"],
            ),
            (
                "SCEN-000006-03",
                ["check_violation", "23514"],
            ),
            (
                "SCEN-000006-04",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000006-05",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000006-06",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000007-01",
                ["v_rows", "ROW_COUNT"],
            ),
            (
                "SCEN-000007-02",
                ["v_rows", "ROW_COUNT"],
            ),
            (
                "SCEN-000009-03",
                ["22023"],
            ),
            (
                "SCEN-000009-04",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000009-05",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000010-02",
                ["v_rows", "ROW_COUNT"],
            ),
            (
                "SCEN-000010-03A",
                ["v_rows", "ROW_COUNT"],
            ),
            (
                "SCEN-000010-03B",
                ["v_rows", "ROW_COUNT"],
            ),
            (
                "SCEN-000011-01",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000012-03",
                ["insufficient_privilege", "42501"],
            ),
            (
                "SCEN-000012-05",
                ["insufficient_privilege", "42501"],
            ),
        ]

        for sid, expected_tokens in negative_scenarios:
            sp_name = sid.replace("SCEN-", "scen_").replace("-", "_").lower()
            block_pattern = (
                rf"SAVEPOINT\s+{re.escape(sp_name)}\s*;(.*?)ROLLBACK\s+TO\s+SAVEPOINT\s+{re.escape(sp_name)}\s*;"
            )
            block_match = re.search(block_pattern, self.sql, re.DOTALL | re.IGNORECASE)
            self.assertIsNotNone(
                block_match,
                f"Could not extract block for {sid}",
            )
            block_text = block_match.group(1)

            # Must contain at least one of the expected error or rowcount tokens
            matched = any(tok in block_text for tok in expected_tokens)
            self.assertTrue(
                matched,
                f"Negative scenario {sid} does not check any of {expected_tokens}",
            )

            # Must fail closed with KEAMANAN GAGAL if check fails
            self.assertIn(
                "KEAMANAN GAGAL",
                block_text,
                f"Scenario {sid} missing fail-closed KEAMANAN GAGAL exception",
            )

    def test_08_blocked_setup_scenarios_documented(self):
        """Verifies 5 BLOCKED_SETUP scenarios contain exact blocked reasons from manifest."""
        blocked_scenarios = [s for s in self.plan["scenarios"] if s.get("status") == "BLOCKED_SETUP"]
        self.assertEqual(len(blocked_scenarios), 5)

        for s in blocked_scenarios:
            sid = s["scenario_id"]
            reason = s["blocked_reason"]
            self.assertIn(
                sid,
                self.sql,
                f"Blocked scenario {sid} missing from SQL",
            )
            self.assertIn(
                reason,
                self.sql,
                f"Blocked scenario {sid} does not document exact blocked_reason: {reason}",
            )

    def test_09_final_verification_before_rollback(self):
        """Verifies privileged final check validates all 17 tables before final ROLLBACK."""
        self.assertIn("VERIFIKASI FINAL GAGAL", self.sql)
        inventory = self.plan["staging_table_inventory"]
        for table in inventory:
            self.assertIn(f"('{table}'", self.sql)


if __name__ == "__main__":
    unittest.main()
