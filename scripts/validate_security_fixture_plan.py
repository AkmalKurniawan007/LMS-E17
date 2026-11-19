#!/usr/bin/env python3
"""Bounded offline checks of fictional data and scenario descriptors.

No SQL, network, subprocess, database/policy simulator, or runtime security proof.
Field/operation registries intentionally cover this plan, not every database API.
"""
from __future__ import annotations

import argparse
from datetime import date, datetime
import json
import math
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
import uuid

PREFIX = "70000000-"
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
UUID_RE = re.compile(r"70000000-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\Z")
USERNAME_RE = re.compile(r"[a-z0-9-]{1,80}\Z")
TIME_RE = re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})\Z")
DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}\Z")
MIGRATIONS = tuple(f"{n:06}" for n in range(4, 13))
BASELINE = "baseline_000001_000003"
DEPENDENCIES = {
    "000006": ("000005",), "000008": ("000005", "000006", "000007"),
    "000009": ("000008",), "000010": ("000009",),
}
TABLES = (
    "auth.users", "public.users", "public.programs", "public.marketing_programs",
    "public.batches", "public.marketing_program_tiers", "public.checkout_orders",
    "public.video_access", "public.batch_mentors", "public.enrollments",
    "public.chat_rooms", "public.chat_participants", "public.messages",
    "public.certificates", "public.portfolio_publication_consents",
    "public.audit_logs", "public.marketing_leads",
)
CERT_KEYS = ("recipientName", "certificateNumber", "programName", "batchName", "issuedAt", "status")
PORT_KEYS = ("fullName", "tagline", "bio", "certificates")
PORT_CERT_KEYS = ("certificateNumber", "programName", "batchName", "issuedAt", "status")
ISOLATION = {"baseline": "canonical_manifest", "per_scenario": "rollback_to_seeded_baseline", "fixture_end": "rollback_without_commit"}
ENUMS = {
    "role": ("admin", "mentor", "siswa"),
    "enrollment_tier": ("expert", "complete", "bootcamp"),
    "marketing_tier": ("junior", "expert", "complete"),
    "order_tier": ("junior", "expert", "complete", "bootcamp"),
    "video_tier": ("junior", "expert"),
    "enrollment_status": ("aktif", "lulus", "tidak lulus", "mengundurkan diri", "tidak_lulus", "mengundurkan_diri", "nonaktif"),
    "enrollment_source": ("manual_admin", "web_checkout", "bulk_import", "marketing"),
    "order_status": ("pending", "confirmed", "rejected"),
    "room_type": ("direct", "group"), "certificate_status": ("valid", "revoked"),
    "capability": ("video_materi", "live_session", "bnsp_exam", "bnsp_certificate", "bootcamp_full"),
    "lookup_state": ("found", "not_found", "unavailable"),
    "public_valid_status": ("valid",),
    "filter": ("all_rows", "all_visible_rows", "own_row"),
    "scenario_status": ("DESIGNED_NOT_EXECUTED", "BLOCKED_SETUP"),
    "setup_requirement": ("none", "legacy_pre_000006", "audit_fault_injection", "malformed_room", "cross_batch_membership"),
    "outcome": (
        "allowed", "allowed_with_receipt", "allowed_own_only", "allowed_assigned_batch_only",
        "allowed_all", "allowed_read_history", "allowed_room_reuse", "allowed_new_room_dynamic",
        "allowed_null_preserved", "allowed_audit_logged", "allowed_dto_six_fields",
        "allowed_dto_revoked_omission", "allowed_dto_public_portfolio", "allowed_independent_grant_no_lms",
        "denied_42501", "denied_42501_via_trigger", "denied_23514", "denied_22023",
        "denied_zero_rows", "denied_zero_rows_or_42501", "denied_raw_restricted", "opt_out_default_no_row",
        "dto_not_found_withdrawn", "dto_not_found_suspended", "app_error_forbidden_tier_access", "rollback_on_fault",
    ),
}
# Every declared field is required unless explicitly listed as optional below.
SEEDS = {
    "actors": ("user", {"id": "uuid", "key": "actor_key", "username": "username", "email": "email", "full_name": "text", "role": "role?", "portfolio_status": "bool?", "notes": "string"}),
    "lms_programs": ("lms_program", {"id": "uuid", "name": "text", "description": "string?", "is_active": "bool"}),
    "marketing_programs": ("marketing_program", {"id": "uuid", "slug": "username", "name": "text", "short_name": "text", "description": "string?", "is_active": "bool", "lms_program_id": "ref:lms_program"}),
    "lms_batches": ("batch", {"id": "uuid", "program_id": "ref:lms_program", "name": "text", "status": "text", "start_date": "date?", "end_date": "date?", "timezone": "text"}),
    "marketing_program_tiers": ("marketing_tier_row", {"id": "uuid", "program_id": "ref:marketing_program", "tier_type": "marketing_tier", "label": "text", "price": "count", "is_active": "bool"}),
    "checkout_orders": ("order", {"id": "uuid", "user_id": "ref:user", "program_id": "ref:marketing_program", "program_name": "text", "tier_type": "order_tier", "tier_label": "text", "amount": "positive_int", "payment_method": "text", "status": "order_status", "access_granted": "bool", "payment_proof_url": "url?"}),
    "video_access_grants": ("grant", {"id": "uuid", "user_id": "ref:user", "program_id": "ref:marketing_program", "tier": "video_tier", "order_id": "ref:order?", "granted_by": "ref:user?", "is_active": "bool", "notes": "string"}),
    "batch_mentors": ("assignment", {"batch_id": "ref:batch", "mentor_id": "ref:user"}),
    "enrollments": ("enrollment", {"id": "uuid", "user_id": "ref:user", "batch_id": "ref:batch", "status": "enrollment_status", "tier": "enrollment_tier", "enrollment_source": "enrollment_source", "checkout_order_id": "ref:order?"}),
    "chat_rooms": ("room", {"id": "uuid", "type": "room_type", "name": "string?", "batch_id": "ref:batch?", "created_at": "timestamp", "notes": "string"}),
    "chat_participants": ("participant", {"room_id": "ref:room", "user_id": "ref:user", "joined_at": "timestamp", "last_read_at": "timestamp?"}),
    "chat_messages": ("message", {"id": "uuid", "room_id": "ref:room", "sender_id": "ref:user", "content": "text", "created_at": "timestamp"}),
    "certificates": ("certificate", {"id": "uuid", "enrollment_id": "ref:enrollment", "certificate_number": "text", "verification_code": "text", "pdf_url": "url", "issued_at": "timestamp?", "status": "certificate_status", "revoked_at": "timestamp?", "revoked_by": "ref:user?", "revoked_reason": "text?", "manual_image_url": "url?"}),
    "portfolio_publication_consents": ("consent", {"user_id": "ref:user", "owner_opt_in": "bool", "consented_at": "timestamp?", "withdrawn_at": "timestamp?", "consent_version": "string?", "updated_at": "timestamp"}),
}
OPTIONAL_SEED_FIELDS = {"notes", "description"}
CERT_TARGET = "src/lib/public-certificate.server.ts:getPublicCertificate"
PORT_TARGET = "src/lib/public-portfolio.server.ts:getPublicPortfolio"
CAP_TARGET = "src/lib/access-tier.server.ts:requireCapability"
CONFIRM = "public.confirm_checkout_order"
SET_TIER = "public.set_enrollment_tier"
CHAT_RPC = "public.get_or_create_direct_chat_room"
SELF_CONSENT = "public.set_my_portfolio_publication_opt_in"
MODERATE = "public.set_portfolio_publication_suspension"
# Descriptor names such as target_enrollment_id/new_tier are planning fields,
# not additional SQL columns or executable statements.
CALLS = {
    (CONFIRM, "EXECUTE"): ({"p_order_id": "ref:order", "p_batch_id": "ref:batch?"}, {"p_admin_notes": "string?", "p_expires_at": "timestamp?"}),
    (SET_TIER, "EXECUTE"): ({"p_enrollment_id": "ref:enrollment", "p_tier": "enrollment_tier"}, {}),
    (CHAT_RPC, "EXECUTE"): ({"p_counterpart_id": "ref:user"}, {}),
    (SELF_CONSENT, "EXECUTE"): ({"p_owner_opt_in": "bool"}, {}),
    (MODERATE, "EXECUTE"): ({"p_user_id": "ref:user", "p_suspended": "bool"}, {}),
    (CERT_TARGET, "EXECUTE"): ({"rawToken": "certificate_token"}, {}),
    (PORT_TARGET, "EXECUTE"): ({"rawUsername": "actor_username"}, {}),
    (CAP_TARGET, "EXECUTE"): ({"userId": "ref:user", "batchId": "ref:batch?", "cap": "capability"}, {}),
    ("public.checkout_orders", "INSERT"): ({"id": "new:order", "user_id": "ref:user", "program_id": "ref:marketing_program", "program_name": "text", "tier_type": "marketing_tier", "tier_label": "text", "amount": "positive_int"}, {"payment_method": "text", "payment_proof_url": "url?", "status": "order_status", "access_granted": "bool"}),
    ("public.checkout_orders", "UPDATE"): ({"target_order_id": "ref:order", "new_amount": "positive_int"}, {}),
    ("public.checkout_orders", "SELECT"): ({"filter": "filter"}, {}),
    ("public.enrollments", "INSERT"): ({"id": "new:enrollment", "user_id": "ref:user", "batch_id": "ref:batch", "status": "enrollment_status", "tier": "enrollment_tier?", "enrollment_source": "enrollment_source"}, {"checkout_order_id": "ref:order?"}),
    ("public.enrollments", "UPDATE"): ({"target_enrollment_id": "ref:enrollment"}, {"new_final_grade": "number", "attendance_percentage": "number", "new_tier": "enrollment_tier?", "status": "enrollment_status"}),
    ("public.enrollments", "DELETE"): ({"target_enrollment_id": "ref:enrollment"}, {}),
    ("public.enrollments", "SELECT"): ({"filter": "filter"}, {}),
    ("public.batch_mentors", "INSERT"): ({"batch_id": "ref:batch", "mentor_id": "ref:user"}, {}),
    ("public.batch_mentors", "DELETE"): ({"batch_id": "ref:batch", "mentor_id": "ref:user"}, {}),
    ("public.chat_rooms", "INSERT"): ({"id": "new:room", "type": "room_type"}, {"batch_id": "ref:batch?", "name": "string?"}),
    ("public.messages", "INSERT"): ({"room_id": "ref:room", "sender_id": "ref:user", "content": "text"}, {}),
    ("public.messages", "SELECT"): ({"room_id": "ref:room"}, {}),
    ("public.certificates", "INSERT"): ({"id": "new:certificate", "enrollment_id": "ref:enrollment", "certificate_number": "text", "verification_code": "text", "pdf_url": "url", "issued_at": "timestamp?"}, {"status": "certificate_status", "manual_image_url": "url?", "revoked_at": "timestamp?", "revoked_by": "ref:user?", "revoked_reason": "text?"}),
    ("public.certificates", "SELECT"): ({"filter": "filter"}, {}),
    ("public.portfolio_publication_consents", "SELECT"): ({"filter": "filter"}, {}),
    ("public.users", "UPDATE"): ({"target_user_id": "ref:user"}, {"new_role": "role?", "portfolio_status": "bool?"}),
}


def _uuid(value):
    return isinstance(value, str) and UUID_RE.fullmatch(value) is not None


def validate_fixture_plan(plan: object) -> list[str]:
    """Return diagnostics for selected local invariants; never infer runtime PASS."""
    errors: list[str] = []
    registry: dict[str, str] = {}
    rows_by_id: dict[str, dict] = {}
    tokens: set[str] = set()
    usernames: set[str] = set()
    planned: set[str] = set()

    def fail(path, reason):
        errors.append(f"{path}: {reason}")

    def check(value, kind, path, entities=None):
        nullable = kind.endswith("?")
        if value is None and nullable:
            return
        base = kind.rstrip("?")
        ok = False
        if base in ENUMS:
            ok = isinstance(value, str) and value in ENUMS[base]
        elif base in ("string", "text"):
            ok = isinstance(value, str) and (base == "string" or bool(value.strip()))
            if ok and CONTROL.search(value):
                ok = False
        elif base == "actor_key":
            ok = isinstance(value, str) and re.fullmatch(r"actor_[a-z0-9_]{1,100}", value) is not None
        elif base == "bool":
            ok = type(value) is bool
        elif base in ("int", "count", "positive_int"):
            ok = type(value) is int and (base == "int" or value >= (1 if base == "positive_int" else 0))
        elif base == "number":
            ok = type(value) in (int, float)
            if ok:
                try:
                    ok = math.isfinite(value)
                except OverflowError:
                    ok = False
        elif base in ("uuid", "username", "email", "date", "timestamp", "url"):
            if isinstance(value, str) and not CONTROL.search(value):
                if base == "uuid":
                    ok = _uuid(value)
                elif base == "username":
                    ok = USERNAME_RE.fullmatch(value) is not None
                elif base == "email":
                    ok = value.count("@") == 1 and value.endswith("@example.invalid") and bool(value.split("@")[0].strip()) and not any(c.isspace() for c in value)
                elif base == "url":
                    try:
                        parsed = urlsplit(value)
                        ok = parsed.scheme == "https" and parsed.netloc == "example.invalid" and parsed.hostname == "example.invalid" and parsed.port is None and parsed.username is None and parsed.password is None
                    except ValueError:
                        ok = False
                elif base == "date":
                    try:
                        ok = DATE_RE.fullmatch(value) is not None and bool(date.fromisoformat(value))
                    except ValueError:
                        ok = False
                elif base == "timestamp":
                    try:
                        if TIME_RE.fullmatch(value):
                            instant = datetime.fromisoformat(value)
                            offset = instant.utcoffset()
                            ok = offset is not None and abs(offset.total_seconds()) <= 14 * 3600
                    except ValueError:
                        ok = False
        elif base.startswith(("ref:", "new:")):
            expected_type = base.split(":", 1)[1]
            ok = _uuid(value) and (entities if entities is not None else registry).get(value) == expected_type
            if base.startswith("new:"):
                ok = ok and value in planned
        elif base == "certificate_token":
            ok = isinstance(value, str) and value in tokens
        elif base == "actor_username":
            ok = isinstance(value, str) and value in usernames
        elif base == "string_list":
            ok = isinstance(value, list) and all(isinstance(x, str) and bool(x) for x in value)
        elif base == "portfolio_certificates":
            ok = isinstance(value, list)
            if ok:
                for index, item in enumerate(value):
                    obj(item, {"certificateNumber": "text", "programName": "text", "batchName": "text", "issuedAt": "timestamp?", "status": "public_valid_status"}, {}, f"{path}[{index}]", entities)
        elif base == "list":
            ok = isinstance(value, list)
        elif base == "sqlstate":
            ok = isinstance(value, str) and re.fullmatch(r"[0-9A-Z]{5}", value) is not None
        if not ok:
            fail(path, f"expected {kind}; got {type(value).__name__}")

    def obj(value, required, optional, path, entities=None):
        if not isinstance(value, dict):
            fail(path, "expected object")
            return False
        for field, kind in required.items():
            if field not in value:
                fail(f"{path}.{field}", "missing required field")
            else:
                check(value[field], kind, f"{path}.{field}", entities)
        for field in value:
            if field in optional:
                check(value[field], optional[field], f"{path}.{field}", entities)
            elif field not in required:
                fail(f"{path}.{field}", "unexpected field")
        return True

    if not isinstance(plan, dict):
        return ["Root element must be a JSON object"]
    required_top = set(SEEDS) | {"manifest_metadata", "staging_table_inventory", "scenario_isolation", "scenarios", "stop_and_recovery_matrix"}
    for key in sorted(required_top - plan.keys()):
        fail(key, "missing required section")
    for key in plan.keys() - required_top - {"$schema"}:
        fail(str(key), "unexpected section")
    if errors:
        return errors
    if "$schema" in plan:
        check(plan["$schema"], "url", "$schema")
    meta = plan["manifest_metadata"]
    obj(meta, {k: "text" for k in ("version", "name", "description", "target_project_identifier", "base_uuid_namespace", "fictional_email_domain", "fictional_url_domain", "safety_declaration", "outbound_trigger_effects_status")}, {}, "manifest_metadata")
    if isinstance(meta, dict):
        for key, expected in {"target_project_identifier": "e17course-staging", "base_uuid_namespace": "70000000-0000-0000-0000-000000000000", "fictional_email_domain": "@example.invalid", "fictional_url_domain": "https://example.invalid", "outbound_trigger_effects_status": "BLOCKED_PENDING_REVIEW"}.items():
            if meta.get(key) != expected:
                fail(f"manifest_metadata.{key}", f"must equal {expected}")
    inventory = plan["staging_table_inventory"]
    if not isinstance(inventory, list) or not all(isinstance(x, str) for x in inventory):
        fail("staging_table_inventory", "expected list of qualified table strings")
    elif len(inventory) != len(TABLES) or set(inventory) != set(TABLES):
        fail("staging_table_inventory", "must contain each of the 17 reviewed tables exactly once")
    if plan["scenario_isolation"] != ISOLATION:
        fail("scenario_isolation", "must require canonical seeded baseline, per-scenario rollback, and final rollback without commit")

    # Collect only safely typed IDs first. No malformed value is ever a dict/set key.
    for section, (etype, schema) in SEEDS.items():
        rows = plan[section]
        if not isinstance(rows, list) or not rows:
            fail(section, "expected non-empty array")
            continue
        for index, row in enumerate(rows):
            path = f"{section}[{index}]"
            if not isinstance(row, dict):
                fail(path, "expected object")
                continue
            if "id" in schema:
                identity = row.get("id")
                if _uuid(identity):
                    if identity in registry:
                        fail(f"{path}.id", "Global UUID collision")
                    else:
                        registry[identity] = etype
                        rows_by_id[identity] = row
    # Seed schemas validate every declared scalar and reference, not only examples.
    for section, (_, schema) in SEEDS.items():
        rows = plan[section]
        if not isinstance(rows, list):
            continue
        required = {k: v for k, v in schema.items() if k not in OPTIONAL_SEED_FIELDS}
        optional = {k: v for k, v in schema.items() if k in OPTIONAL_SEED_FIELDS}
        for index, row in enumerate(rows):
            obj(row, required, optional, f"{section}[{index}]")
    if errors:
        return errors

    def unique(rows, fields, path):
        seen = set()
        for index, row in enumerate(rows):
            key = tuple(row[field] for field in fields)
            if key in seen:
                fail(f"{path}[{index}]", "duplicate " + ",".join(fields))
            seen.add(key)

    actors = {row["id"]: row for row in plan["actors"]}
    actor_keys = {row["key"]: row for row in plan["actors"]}
    for field in ("key", "username", "email"):
        unique(plan["actors"], (field,), "actors")
    usernames.update(row["username"] for row in actors.values())
    batches = {row["id"]: row for row in plan["lms_batches"]}
    marketing = {row["id"]: row for row in plan["marketing_programs"]}
    orders = {row["id"]: row for row in plan["checkout_orders"]}
    enrollments = {row["id"]: row for row in plan["enrollments"]}
    rooms = {row["id"]: row for row in plan["chat_rooms"]}
    consent_rows = {row["user_id"]: row for row in plan["portfolio_publication_consents"]}
    catalog = {(row["program_id"], row["tier_type"]): row for row in plan["marketing_program_tiers"]}
    for section, fields in (("marketing_programs", ("slug",)), ("marketing_program_tiers", ("program_id", "tier_type")), ("batch_mentors", ("batch_id", "mentor_id")), ("enrollments", ("user_id", "batch_id")), ("chat_participants", ("room_id", "user_id")), ("portfolio_publication_consents", ("user_id",))):
        unique(plan[section], fields, section)
    for field in ("enrollment_id", "certificate_number", "verification_code"):
        unique(plan["certificates"], (field,), "certificates")
    for index, order in enumerate(orders.values()):
        tier = catalog.get((order["program_id"], order["tier_type"]))
        if tier is None or tier["price"] != order["amount"] or not tier["is_active"]:
            fail(f"checkout_orders[{index}]", "plan order must match a declared active catalog tier and price (no historical discount modeled)")
    for index, grant in enumerate(plan["video_access_grants"]):
        if grant["order_id"] is not None:
            order = orders[grant["order_id"]]
            if grant["user_id"] != order["user_id"] or grant["program_id"] != order["program_id"]:
                fail(f"video_access_grants[{index}]", "grant/order user and marketing program must match")
            if grant["tier"] != ("junior" if order["tier_type"] == "junior" else "expert"):
                fail(f"video_access_grants[{index}].tier", "does not match order/video tier mapping")
        if grant["granted_by"] is not None and actors[grant["granted_by"]]["role"] != "admin":
            fail(f"video_access_grants[{index}].granted_by", "must reference admin")
    for index, row in enumerate(plan["batch_mentors"]):
        if actors[row["mentor_id"]]["role"] != "mentor":
            fail(f"batch_mentors[{index}]", "assignment must reference current mentor")
    for index, row in enumerate(enrollments.values()):
        if actors[row["user_id"]]["role"] is None:
            fail(f"enrollments[{index}]", "this fixture's role-NULL buyers must have zero LMS enrollments")
        if row["checkout_order_id"] is not None:
            order = orders[row["checkout_order_id"]]
            if order["user_id"] != row["user_id"] or marketing[order["program_id"]]["lms_program_id"] != batches[row["batch_id"]]["program_id"]:
                fail(f"enrollments[{index}]", "checkout owner or marketing-to-LMS batch mapping mismatch")
    parts = {(row["room_id"], row["user_id"]) for row in plan["chat_participants"]}
    for index, room in enumerate(rooms.values()):
        if room["type"] == "direct":
            if room["batch_id"] is not None or sum(rid == room["id"] for rid, _ in parts) != 2:
                fail(f"chat_rooms[{index}]", "direct room requires null batch and exactly two distinct participants")
        elif room["batch_id"] is None:
            fail(f"chat_rooms[{index}]", "group requires declared batch")
    for index, message in enumerate(plan["chat_messages"]):
        if (message["room_id"], message["sender_id"]) not in parts:
            fail(f"chat_messages[{index}]", "sender must be participant (historical message is not proof of current send authority)")
    for index, cert in enumerate(plan["certificates"]):
        tokens.update((cert["certificate_number"], cert["verification_code"]))
        if cert["status"] == "revoked":
            if cert["revoked_at"] is None or cert["revoked_by"] is None or not cert["revoked_reason"] or actors[cert["revoked_by"]]["role"] != "admin":
                fail(f"certificates[{index}]", "revoked plan certificate requires timestamp, admin and reason")
        elif any(cert[k] is not None for k in ("revoked_at", "revoked_by", "revoked_reason")):
            fail(f"certificates[{index}]", "valid certificate must not carry revocation evidence")
    for index, consent in enumerate(consent_rows.values()):
        c, w, v = consent["consented_at"], consent["withdrawn_at"], consent["consent_version"]
        valid = (c is not None and v == "portfolio-public-v1" and w is None) if consent["owner_opt_in"] else ((c is None and v is None) or (c is not None and v == "portfolio-public-v1" and w is not None))
        if not valid:
            fail(f"portfolio_publication_consents[{index}]", "violates selected 000012 consent CHECK branches")
    if errors:
        return errors

    # Typed entities; synthetic fields below are explicit harness assertions, not DB columns.
    entity_types = dict(registry)
    entity_types.update({key: "user" for key in actor_keys})
    entity_types.update({f"consent:{key}": "consent" for key in actors})
    entity_types.update({name: "table" for name in TABLES})
    fields_by_type = {etype: dict(schema) for _, (etype, schema) in SEEDS.items()}
    for etype in fields_by_type:
        fields_by_type[etype]["row_count"] = "count"
    fields_by_type["enrollment"]["tier"] = "enrollment_tier?"  # DB permits legacy NULL, unlike new seed rows
    fields_by_type["user"]["lms_enrollment_count"] = "count"
    fields_by_type["consent"]["consent_row_exists"] = "bool"
    fields_by_type.update({
        "table": {"row_count": "count"}, "session": {"auth_uid": "ref:user?", "caller_uid": "ref:user"},
        "lookup_wrapper": {"state": "lookup_state"},
        "certificate_dto": {"recipientName": "text", "certificateNumber": "text", "programName": "text", "batchName": "text", "issuedAt": "timestamp?", "status": "certificate_status", "keyset": "string_list"},
        "portfolio_dto": {"fullName": "text", "tagline": "string?", "bio": "string?", "certificates": "portfolio_certificates", "keyset": "string_list"},
        "portfolio_certificate_dto": {"certificateNumber": "text", "programName": "text", "batchName": "text", "issuedAt": "timestamp?", "status": "public_valid_status", "keyset": "string_list"},
        "capability_result": {"tier": "order_tier", "enrollmentId": "ref:enrollment?"},
        "operation_result": {"error": "text", "sqlstate": "sqlstate", "row_count": "count"},
        "room_result": {"id": "ref:room", "is_valid_uuid": "bool", "participant_count": "count"},
        "malformed_room": {"participant_count": "count"},
        "confirm_receipt": {"returned_uuid": "ref:enrollment?"},
        "moderation_receipt": {"user_id": "ref:user", "suspended": "bool", "changed": "bool"},
        "consent_receipt": {"user_id": "ref:user", "owner_opt_in": "bool", "changed": "bool"},
        "tier_receipt": {"enrollment_id": "ref:enrollment", "batch_id": "ref:batch", "old_tier": "enrollment_tier?", "new_tier": "enrollment_tier", "changed": "bool"},
        "query_result": {"row_count": "count", "id": "uuid"},
    })
    scenarios = plan["scenarios"]
    if not isinstance(scenarios, list) or not scenarios:
        fail("scenarios", "expected non-empty array")
        return errors
    ids = set()
    coverage = set()
    for index, scenario in enumerate(scenarios):
        path = f"scenarios[{index}]"
        start_errors = len(errors)
        required = {"scenario_id": "text", "migration_object": "string", "layer": "string", "actor_context": "string", "actor_ref": "string?", "target_object": "text", "operation": "text", "expected_outcome": "outcome", "expected_authority_check": "text", "status": "scenario_status", "blocked_reason": "text?", "description": "text"}
        # Validate compound fields separately, never feeding them to hash operations.
        compounds = {"parameters", "setup_steps", "prestate_assertions", "poststate_assertions", "migration_prerequisites", "declared_symbols"}
        if not isinstance(scenario, dict):
            fail(path, "expected object")
            continue
        obj({k: v for k, v in scenario.items() if k not in compounds}, required, {"isolation": "text", "setup_requirement": "setup_requirement"}, path)
        for key in compounds - scenario.keys():
            fail(f"{path}.{key}", "missing required field")
        sid = scenario.get("scenario_id")
        if isinstance(sid, str):
            if sid in ids:
                fail(f"{path}.scenario_id", "duplicate identifier")
            ids.add(sid)
        if len(errors) != start_errors:
            continue
        target, op, layer = scenario["target_object"], scenario["operation"], scenario["layer"]
        outcome, status = scenario["expected_outcome"], scenario["status"]
        requirement = scenario.get("setup_requirement", "none")
        migration = scenario["migration_object"]
        target_draft = {
            "public.checkout_orders": ("000004",), CONFIRM: ("000004",),
            "public.enrollments": ("000008",) if op == "SELECT" else ("000005", "000006"),
            SET_TIER: ("000006",), "public.batch_mentors": ("000007",),
            CHAT_RPC: ("000009",), "public.chat_rooms": ("000009",),
            "public.messages": ("000010",), "public.certificates": ("000011",),
            SELF_CONSENT: ("000012",), MODERATE: ("000012",),
            "public.users": ("000012",), "public.portfolio_publication_consents": ("000012",),
            CERT_TARGET: ("000011",), PORT_TARGET: ("000012",), CAP_TARGET: ("000004",),
        }.get(target, ())
        if migration not in MIGRATIONS or migration not in target_draft:
            fail(f"{path}.migration_object", "unknown or mismatched draft for target/operation")
        if layer not in ("sql_database", "application_dal") or (target.startswith("src/") != (layer == "application_dal")):
            fail(f"{path}.layer", "target/layer mismatch")
        actor = None
        if scenario["actor_context"] == "anonymous":
            if scenario["actor_ref"] is not None:
                fail(f"{path}.actor_ref", "anonymous context requires null actor")
        elif scenario["actor_context"] == "authenticated":
            actor = actor_keys.get(scenario["actor_ref"]) or actors.get(scenario["actor_ref"])
            if actor is None:
                fail(f"{path}.actor_ref", "unknown authenticated actor")
        else:
            fail(f"{path}.actor_context", "only explicit authenticated or anonymous main contexts are modeled")
        if scenario.get("isolation", "restore_seeded_baseline") != "restore_seeded_baseline":
            fail(f"{path}.isolation", "must restore seeded baseline before next scenario")
        if requirement != "none" and status != "BLOCKED_SETUP":
            fail(f"{path}.status", "unapproved setup requirement must remain BLOCKED_SETUP")
        if (status == "BLOCKED_SETUP") != (scenario["blocked_reason"] is not None):
            fail(f"{path}.blocked_reason", "required only for BLOCKED_SETUP")
        if layer == "application_dal" and (outcome.startswith("denied_") or outcome == "rollback_on_fault"):
            fail(f"{path}.expected_outcome", "application errors are not SQLSTATE/RLS outcomes")

        local_types = dict(entity_types)
        planned = set()
        symbols = scenario.get("declared_symbols")
        if not isinstance(symbols, list):
            fail(f"{path}.declared_symbols", "expected array")
        else:
            for pos, symbol in enumerate(symbols):
                sym_path = f"{path}.declared_symbols[{pos}]"
                before = len(errors)
                obj(symbol, {"symbol": "uuid", "type": "text"}, {"origin": "text"}, sym_path)
                if len(errors) != before:
                    continue
                identity, etype = symbol["symbol"], symbol["type"]
                origin = symbol.get("origin", "operation_insert" if op == "INSERT" else "blocked_setup")
                if etype not in ("enrollment", "certificate", "order", "room") or origin not in ("operation_insert", "blocked_setup"):
                    fail(sym_path, "unknown planned type/origin")
                elif identity in local_types:
                    fail(sym_path, "planned symbol cannot collide with or overwrite any existing entity")
                elif origin == "blocked_setup" and (status != "BLOCKED_SETUP" or requirement == "none"):
                    fail(sym_path, "blocked symbol requires BLOCKED_SETUP")
                elif origin == "operation_insert" and (op != "INSERT" or not isinstance(scenario.get("parameters"), dict) or scenario["parameters"].get("id") != identity):
                    fail(sym_path, "operation_insert symbol must be the main INSERT payload id")
                else:
                    local_types[identity] = etype
                    if origin == "operation_insert":
                        planned.add(identity)
        # Result symbols exist only for the actual call being described.
        local_types.update({"session": "session", "operation_result": "operation_result"})
        if op == "SELECT":
            row_kind = {"public.checkout_orders": "order", "public.enrollments": "enrollment", "public.messages": "message", "public.certificates": "certificate", "public.portfolio_publication_consents": "consent"}.get(target)
            result_kind = f"query_result_{row_kind}" if row_kind else "query_result"
            fields_by_type[result_kind] = {"row_count": "count", "id": f"ref:{row_kind}" if row_kind != "consent" and row_kind else "uuid"}
            local_types["query_result"] = result_kind
        if target == CERT_TARGET:
            local_types.update({"certificate_lookup_result": "lookup_wrapper", "dto_result": "certificate_dto"})
        if target == PORT_TARGET:
            local_types["portfolio_lookup_result"] = "lookup_wrapper"
            if outcome == "allowed_dto_public_portfolio":
                local_types.update({"portfolio_dto": "portfolio_dto", "portfolio_certificate_dto": "portfolio_certificate_dto"})
        if target == CAP_TARGET:
            local_types["capability_result"] = "capability_result"
        if target == CHAT_RPC:
            local_types["result_room_uuid"] = "room_result"
        receipt_type = {CONFIRM: "confirm_receipt", MODERATE: "moderation_receipt", SELF_CONSENT: "consent_receipt", SET_TIER: "tier_receipt"}.get(target)
        if receipt_type:
            local_types["rpc_result"] = receipt_type
        if requirement == "malformed_room":
            local_types["malformed_room"] = "malformed_room"

        def call(call_target, call_op, params, call_path, is_setup=False):
            if not isinstance(call_target, str) or not isinstance(call_op, str) or (call_target, call_op) not in CALLS:
                fail(call_path, "unknown target/operation pair")
                return
            needed, optional = CALLS[(call_target, call_op)]
            before = len(errors)
            obj(params, needed, optional, f"{call_path}.parameters", local_types)
            # Relational checks only run after the entire parameter shape is valid.
            if len(errors) != before:
                return
            if call_target in ("public.enrollments", "public.users") and call_op == "UPDATE":
                if not any(k in params for k in optional):
                    fail(f"{call_path}.parameters", "UPDATE requires explicit changed field")
            if call_target == "public.enrollments" and call_op in ("INSERT", "UPDATE"):
                key = "tier" if call_op == "INSERT" else "new_tier"
                if key in params and params[key] is None:
                    if is_setup or outcome != "denied_23514":
                        fail(f"{call_path}.parameters.{key}", "NULL tier payload permitted only for explicit denied_23514 scenario")
                if call_op == "INSERT" and params.get("id") in rows_by_id:
                    fail(f"{call_path}.parameters.id", "INSERT must not collide with seed")
            # Same-owner/program relationships for modeled checkout descriptors.
            if call_target == CONFIRM:
                order = orders.get(params.get("p_order_id")) if isinstance(params.get("p_order_id"), str) else None
                batch = batches.get(params.get("p_batch_id")) if isinstance(params.get("p_batch_id"), str) else None
                if order and order["tier_type"] != "junior" and (not batch or batch["program_id"] != marketing[order["program_id"]]["lms_program_id"]):
                    fail(f"{call_path}.parameters.p_batch_id", "live confirmation requires matching marketing-to-LMS batch")
        call(target, op, scenario.get("parameters"), path)
        setup = scenario.get("setup_steps")
        if not isinstance(setup, list):
            fail(f"{path}.setup_steps", "expected array")
        else:
            for pos, step in enumerate(setup):
                step_path = f"{path}.setup_steps[{pos}]"
                if not isinstance(step, dict):
                    fail(step_path, "expected object")
                    continue
                obj({k: v for k, v in step.items() if k != "parameters"}, {"step_number": "positive_int", "actor_ref": "text", "target_object": "text", "operation": "text", "description": "text"}, {"actor_context": "text"}, step_path)
                if type(step.get("step_number")) is not int or step["step_number"] != pos + 1:
                    fail(step_path, "setup steps must be sequential positive integers")
                setup_actor = actor_keys.get(step.get("actor_ref")) if isinstance(step.get("actor_ref"), str) else None
                if not setup_actor or setup_actor["role"] != "admin" or step.get("actor_context", "authenticated") != "authenticated":
                    fail(step_path, "modeled setup must name authenticated admin, not implicit elevation")
                call(step.get("target_object"), step.get("operation"), step.get("parameters"), step_path, True)

        for list_name in ("prestate_assertions", "poststate_assertions"):
            assertions = scenario.get(list_name)
            if not isinstance(assertions, list) or not assertions:
                fail(f"{path}.{list_name}", "expected non-empty array")
                continue
            for pos, assertion in enumerate(assertions):
                ass_path = f"{path}.{list_name}[{pos}]"
                if not isinstance(assertion, dict) or set(assertion) != {"entity_ref", "field", "operator", "expected_value"}:
                    fail(ass_path, "expected exactly entity_ref/field/operator/expected_value")
                    continue
                ref, field, operator, value = (assertion[k] for k in ("entity_ref", "field", "operator", "expected_value"))
                if not all(isinstance(v, str) for v in (ref, field, operator)):
                    fail(ass_path, "entity_ref/field/operator must be strings")
                    continue
                indexed = re.fullmatch(r"query_result\[(0|[1-9][0-9]*)\]", ref)
                etype = local_types.get("query_result" if indexed else ref)
                fields = fields_by_type.get(etype, {})
                if not etype:
                    fail(f"{ass_path}.entity_ref", "unknown or unavailable typed entity")
                    continue
                if operator == "omitted_key":
                    keys = CERT_KEYS if etype == "certificate_dto" else PORT_KEYS if etype == "portfolio_dto" else PORT_CERT_KEYS if etype == "portfolio_certificate_dto" else None
                    if keys is None or field in keys or value != field:
                        fail(ass_path, "omitted_key must name absent property of correct DTO (absence is not null)")
                    continue
                if field not in fields:
                    fail(f"{ass_path}.field", f"unknown field for {etype}")
                    continue
                kind = fields[field]
                if operator in ("equals", "not_equals"):
                    check(value, kind, f"{ass_path}.expected_value", local_types)
                elif operator in ("is_null", "is_not_null"):
                    check(value, "bool", f"{ass_path}.expected_value")
                    if operator == "is_null" and not kind.endswith("?"):
                        fail(ass_path, "is_null requires nullable field")
                elif operator in ("evaluates_true", "evaluates_false"):
                    check(value, "bool", f"{ass_path}.expected_value")
                    if kind != "bool":
                        fail(ass_path, "predicate operator requires boolean field")
                elif operator == "row_count":
                    check(value, "count", f"{ass_path}.expected_value")
                    if field != "row_count":
                        fail(ass_path, "row_count operator requires row_count field")
                elif operator == "contains":
                    if kind == "portfolio_certificates":
                        check([value], kind, f"{ass_path}.expected_value", local_types)
                    elif kind != "list" or not isinstance(value, (str, int, float, bool, dict, list)):
                        fail(ass_path, "contains only models a JSON member of a list field")
                elif operator == "exact_keyset":
                    check(value, "string_list", f"{ass_path}.expected_value")
                    if isinstance(value, list) and all(isinstance(v, str) for v in value):
                        keys = CERT_KEYS if etype == "certificate_dto" else PORT_KEYS if etype == "portfolio_dto" else PORT_CERT_KEYS if etype == "portfolio_certificate_dto" else None
                        if field != "keyset" or keys is None or len(value) != len(keys) or set(value) != set(keys):
                            fail(ass_path, "exact_keyset must match source DTO keys exactly, no duplicates")
                else:
                    fail(f"{ass_path}.operator", "unknown assertion operator")
        prereqs = scenario.get("migration_prerequisites")
        if not isinstance(prereqs, list) or not prereqs or not all(isinstance(x, str) and x in (*MIGRATIONS, BASELINE) for x in prereqs):
            fail(f"{path}.migration_prerequisites", "expected reviewed prerequisite identifiers")
        else:
            roots = {BASELINE, migration} if migration in MIGRATIONS else {BASELINE}
            if target == CAP_TARGET:
                roots.add("000006")  # helper selects enrollments.tier, including video-only path
            params = scenario.get("parameters")
            if target == CONFIRM and isinstance(params, dict):
                order = orders.get(params.get("p_order_id")) if isinstance(params.get("p_order_id"), str) else None
                if order and order["tier_type"] != "junior":
                    roots.add("000006")
            changed = True
            while changed:
                new_roots = roots | {dep for root in roots for dep in DEPENDENCIES.get(root, ())}
                changed = new_roots != roots
                roots = new_roots
            missing = roots - set(prereqs)
            if missing:
                fail(f"{path}.migration_prerequisites", "missing required " + ",".join(sorted(missing)))
            if len(set(prereqs)) != len(prereqs):
                fail(f"{path}.migration_prerequisites", "duplicate prerequisite")
        # Coverage is a contract over selected semantic variants, never execution proof.
        if len(errors) == start_errors:
            role = actor["role"] if actor else "anonymous"
            if target == "public.enrollments" and migration == "000005":
                coverage.add(("enrollment", "admin" if role == "admin" else "nonadmin", op, "allow" if outcome == "allowed" else "deny"))
            if target == SET_TIER and outcome.startswith("denied_"):
                coverage.add(("tier_rpc", "anonymous" if actor is None else "nonadmin"))
            if target == "public.enrollments" and outcome == "denied_23514":
                coverage.add(("null_tier", op))
            if target == "public.enrollments" and op == "SELECT":
                coverage.add(("enrollment_read", role, outcome))
            if target == "public.checkout_orders":
                coverage.add(("checkout", op, outcome))
            if target == CONFIRM and outcome == "allowed_with_receipt":
                coverage.add(("confirm",))
            if target == "public.batch_mentors":
                coverage.add(("assignment", "admin" if role == "admin" else "nonadmin", op))
            if target == CHAT_RPC:
                coverage.add(("chat_rpc", outcome))
            if target == "public.messages":
                coverage.add(("chat_access", op, outcome))
            if target == "public.certificates":
                coverage.add(("certificate", op, "admin" if role == "admin" else "nonadmin"))
            if target in (SELF_CONSENT, MODERATE, "public.users", "public.portfolio_publication_consents"):
                coverage.add(("publication", target, op, outcome))
            if target in (CERT_TARGET, PORT_TARGET, CAP_TARGET):
                coverage.add(("application", target, outcome))
            if status == "BLOCKED_SETUP":
                coverage.add(("blocked_setup", requirement))
    expected_coverage = {
        *(("enrollment", role, op, result) for role, result in (("admin", "allow"), ("nonadmin", "deny")) for op in ("INSERT", "UPDATE", "DELETE")),
        ("tier_rpc", "nonadmin"), ("tier_rpc", "anonymous"), ("null_tier", "INSERT"), ("null_tier", "UPDATE"),
        ("enrollment_read", "siswa", "allowed_own_only"), ("enrollment_read", "admin", "allowed_all"), ("enrollment_read", "mentor", "allowed_assigned_batch_only"), ("enrollment_read", "mentor", "denied_zero_rows"),
        ("checkout", "INSERT", "denied_42501"), ("checkout", "UPDATE", "denied_42501"), ("checkout", "SELECT", "allowed_own_only"), ("confirm",),
        ("assignment", "nonadmin", "INSERT"), ("assignment", "nonadmin", "DELETE"), ("assignment", "admin", "INSERT"), ("assignment", "admin", "DELETE"),
        *(("chat_rpc", outcome) for outcome in ("allowed_room_reuse", "allowed_new_room_dynamic", "denied_22023", "denied_42501")),
        ("chat_access", "SELECT", "allowed_read_history"), ("chat_access", "INSERT", "denied_zero_rows_or_42501"),
        ("certificate", "INSERT", "admin"), ("certificate", "INSERT", "nonadmin"), ("certificate", "SELECT", "nonadmin"),
        ("publication", SELF_CONSENT, "EXECUTE", "allowed_with_receipt"), ("publication", SELF_CONSENT, "EXECUTE", "denied_42501"),
        ("publication", MODERATE, "EXECUTE", "allowed_with_receipt"), ("publication", "public.users", "UPDATE", "denied_42501_via_trigger"),
        ("publication", "public.portfolio_publication_consents", "SELECT", "opt_out_default_no_row"),
        *(("application", target, outcome) for target, outcomes in ((CERT_TARGET, ("allowed_dto_six_fields", "allowed_dto_revoked_omission")), (PORT_TARGET, ("allowed_dto_public_portfolio", "dto_not_found_withdrawn", "dto_not_found_suspended")), (CAP_TARGET, ("allowed_independent_grant_no_lms", "app_error_forbidden_tier_access"))) for outcome in outcomes),
        *(("blocked_setup", requirement) for requirement in ENUMS["setup_requirement"] if requirement != "none"),
    }
    for missing in sorted(expected_coverage - coverage):
        fail("scenarios.coverage", "missing semantic variant " + repr(missing))
    matrix = plan["stop_and_recovery_matrix"]
    if not isinstance(matrix, list):
        fail("stop_and_recovery_matrix", "expected array")
    else:
        found = []
        for index, row in enumerate(matrix):
            before = len(errors)
            obj(row, {k: "text" for k in ("condition_id", "condition_name", "trigger_signal", "immediate_action", "transaction_handling", "recovery_procedure")}, {}, f"stop_and_recovery_matrix[{index}]")
            if len(errors) == before:
                found.append(row["condition_id"])
        if len(found) != 8 or set(found) != {f"RECOV-{n:02}" for n in range(1, 9)}:
            fail("stop_and_recovery_matrix", "must contain each RECOV-01 through RECOV-08 exactly once")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate bounded offline fictional fixture/scenario design (no database proof).")
    parser.add_argument("plan_path", type=Path)
    args = parser.parse_args()
    try:
        data = json.loads(args.plan_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, json.JSONDecodeError) as exc:
        sys.stderr.write(f"Error reading fixture plan: {exc}\n")
        return 1
    errors = validate_fixture_plan(data)
    if errors:
        sys.stderr.write(f"Validation FAILED with {len(errors)} diagnostic(s):\n" + "".join(f"  - {message}\n" for message in errors))
        return 1
    print(f"Validation PASSED: {args.plan_path}; bounded selected offline checks only, NOT runtime DB security proof.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
