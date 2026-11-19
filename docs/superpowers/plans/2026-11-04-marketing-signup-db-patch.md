# Marketing signup/profile SQL patch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare a production-baseline-pinned SQL candidate that removes signup role authority and fixes CRM source mismatch without changing historical users.
**Architecture:** Read-only metadata inspection → atomic incremental guarded patch for four existing functions/default/ACLs → read-only postcheck plus isolated effective-role regression SQL → operator runbook. Existing app completion remains read-only.
**Tech Stack:** PostgreSQL17/Supabase Auth/RLS; existing Node22 node:test; no installs.
**Spec:** `docs/superpowers/specs/2026-11-04-marketing-signup-db-patch-design.md`.

## Global Constraints
- Production MCP remains read-only/project-pinned; metadata/catalog only, no business/Auth rows or secrets/.env/auth-store/src/data.
- User chose operator SQL Editor execution. No assistant DB apply/network Auth/outbound/real payments/deploy/commit/push/reset/install/branch switch.
- Preserve dirty user work, zero-byte typo migration and original staging draft byte-for-byte. Coordinator snapshots selected existing files; coder creates only the named new artifacts and assigned report.
- Public buyer role NULL is valid; metadata never grants LMS role. Preserve historical roles, enrollment/access and CRM conversion/status/notes. No blanket backfill, data wipe, RLS weakening or new personal data.
- Coder implementation uses nine-router/pi, no nested agents. Coordinator independently reviews and verifies. Existing app/Task1/recovery/checkout sources not edited.
- Installed Next docs read before app code; no app code changes are planned. Inspect existing admin creation flow for compatibility without changing it.
- Lack of local PostgreSQL is an explicit engine-test gap, not a reason to imply SQL-engine/effective-role tests passed. Candidate NOT production-approved until rehearsal/review.

## Review Focus
- Forged metadata roles (admin/mentor/siswa/garbage), absent marketing marker and Auth session role context must not grant privileges or abort otherwise-valid signup.
- SECURITY DEFINER identity vs actual caller: SET LOCAL ROLE authenticated/anon/service_role, null uid and hostile search_path; current_user owner/null uid never sufficient privilege.
- Canonical existing admin/service provisioning allowed, ordinary mentor/buyer/siswa denied role changes, normal unchanged-role updates remain permitted by RLS.
- Two Auth triggers, CRM source constraint, existing-profile/lead conflicts: no duplicate failure or resets/rebinding, invalid source register removed.
- Drift/rerun/timeout/abort and postcondition diagnostics fail closed, historical data untouched; static tests distinguished from SQL-engine rehearsal.

---

### Task 1: Bounded signup/profile SQL candidate with operator handoff

**Files — create only:**
- `supabase/migrations/20261104090000_marketing_signup_profile_security.sql`
- `docs/audit/sql/marketing_signup_profile_preflight.sql`
- `docs/audit/sql/marketing_signup_profile_verify.sql`
- `tests/sql/marketing_signup_profile_regression.sql`
- `tests/marketing-signup-db-patch.test.cjs`
- `docs/audit/MARKETING_SIGNUP_DB_PATCH.md`

**Interfaces:** Retain trigger functions `public.handle_new_user()`, `public.guard_users_role()`, `public.handle_marketing_signup()` returning trigger; `public.ensure_marketing_profile()` returning text. Keep uid-bound compatible guest/canonical role return. Preserve existing bindings/RLS/admin helper definitions and ownership. Consume metadata baseline at plan workspace `production-baseline.md` and existing staging draft as reference, not as applied state.

- [x] **Step 1: Write focused offline failing contract tests.** Missing new artifacts fail expected assertions. Cover atomicity/no bulk data operations, exact baseline preconditions/default/enum/columns/constraints/helper security/trigger bindings and unexpected-trigger/overload drift, fully qualified search_path, no metadata role authority, valid CRM source/only last_activity conflict update, caller identity guard, ACL nonpublic RPC, independent pre/post diagnostic scripts and explicit operator gates. These tests are static, not a substitute for engine behavior.
- [x] **Step 2: Run RED.** `node --test tests/marketing-signup-db-patch.test.cjs`; record genuine missing-contract failures, no harness error counted as product failure.
- [x] **Step 3: Implement the exact new SQL artifacts.** Internal migration preflight must pin observed live function hashes/ownership/security/ACL and relevant enum/schema/CRM checks, trigger type/binding/enabled/args/WHEN, preserved canonical admin helpers and RLS. Read-only preflight returns actionable pass/fail metadata without business rows. Patch role default/four function bodies/necessary ACLs only. SQL transaction + bounded lock/statement timeouts; fail closed on drift/repeated apply, not silently skip. Document SQL Editor/project verification and backup/recovery route.
- [x] **Step 4: Add isolated regression SQL.** Fixtures @example.invalid, synthetic UUIDs; BEGIN/ROLLBACK; explicit SET LOCAL ROLE authenticated/anon/service_role and request JWT claims. Test public signup malicious/invalid/absent role/source, valid CRM attribution/idempotency, NULL buyer profile repair, forged role on repair, ordinary profile updates, role change denial, fresh canonical admin/service promotion, missing uid/auth row rejection, existing-role/profile and converted-lead preservation, both Auth trigger execution and an exception path. Never run this against production; no outbound Auth APIs. Add concurrency/replay test guidance if no local engine available; do not fake a two-session execution claim.
- [x] **Step 5: Verify and hand off candidate.** Source-only approval recorded in `.superpowers/sdd/2026-11-04-marketing-signup-db-patch/review-openai-f8/reviewer-report.md`; external engine/restore rehearsal and operator apply remain NOT RUN / NOT APPLIED. Run `node --test tests/marketing-signup-db-patch.test.cjs`; inspect `tests/verify_signup_migration.py` imports and run only if confirmed offline; run existing 3 auth covering suites to ensure unchanged baseline. Local SQL engine execution only if already available and isolated, otherwise record NOT RUN. Runbook in Indonesian with exact file order, NOT APPLIED status, rehearsal/backup/review prerequisites, expected pre/post output, stop-on-error/ROLLBACK procedure; no instruction to run synthetic Auth inserts on production, no claim of complete marketing readiness. Coordinator reviews fresh files and reruns relevant tests; acceptance is source candidate only, not apply authorization or activation.
