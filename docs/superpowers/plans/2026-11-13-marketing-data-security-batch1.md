# Marketing Data Security Batch 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development; implement the scoped task, no nested agents.

**Goal:** Close batch-1 privacy/configuration holes without breaking legitimate catalog, playback and admin operations.
**Architecture:** Least-privilege SQL and Storage policies; canonical session verification before server-only privileged reads; notifications internally dispatched, never generic public writes.
**Tech Stack:** Next.js installed-version guides, TypeScript, Supabase PostgreSQL17/RLS, node:test.
**Spec:** `docs/superpowers/specs/2026-11-13-marketing-data-security-batch1-design.md`

## Global Constraints
- No production/staging DB/provider writes, migrations applied, commit/push/reset/stash/deploy, dependency installs, secret reads, env printing or model/provider changes. User-approved exception: isolated local PostgreSQL17 dummy fixtures; read-only production metadata probes are not deployment.
- Preserve all pre-existing dirty/untracked code; use before snapshots for comparison. Existing workspace intentionally contains application changes not present in HEAD; work in place, do not reconstruct from HEAD or create worktree without consent.
- SQL is a NEW unapplied draft, not replay of old migration packages. No Phase3 trigger/ACL changes or enrollment tier changes.
- Coder cannot spawn other agents. Coordinator reviews/tests and controls production handoff.
- Canonical roles come from `public.users`; buyer role NULL. Never use user metadata or aliases to authorize.

## Review Focus
- Unexpected inherited/column grants and OR-composed old policies must not retain backdoor access (Task1).
- SQL applied before code can break legacy student bulk video fetch: provide explicit deploy order and safe adapter (Task2).
- New public column added later stays private; grant safe column allowlist only (Task1).
- Auth DB error with data / noncanonical UUID must not create service client or query private CRM (Task2).
- Buyers with NULL role can access their notifications but cannot mutate recipient or content (Tasks1/2).

### Task 1: Database, Storage and RPC boundaries
**Create:** `supabase/drafts/marketing-data-security-batch1/{01_apply.sql,02_verify_read_only.sql,README.md}`; isolated regression fixture; `tests/marketing-data-security-batch1-sql.test.cjs`.
**Consumes:** spec; current production baseline supplied by coordinator; historical migrations only as reference.
**Produces:** single transactional SQL patch with preflight/postconditions; verification read-only collector; executable isolated role tests/operator instructions, NOT applied.
- [x] Write tests pinning new patch transaction, preflight, effective privilege invariants, projection allowlist, notification owner scope, scoped Storage policies and sync guard.
- [x] RED recorded in initial handoff; coordinator additionally reproduced production helper-ACL and Storage-owner preflight defects before fixing.
- [x] Implement scoped boundaries; preserve existing rows/objects/canonical helpers. Policy metadata bundled beside draft; production owner/helper ACL corrections reviewed separately.
- [x] Explicit approved PG17.12 dummy runner GREEN, preflight rollback and effective-role tests executed; default Node tests do not reset schemas.

### Task 2: Compatible application privacy boundaries
**Modify:** `src/app/(lms)/(dashboard)/admin/marketing/leads-actions.ts`, `src/app/actions/notification-actions.ts`, `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` (imports only unless justified), `src/lib/class-reminders.server.ts` (imports), `src/app/(lms)/(dashboard)/siswa/video/page.tsx`.
**Create:** `src/lib/notifications.server.ts`; minimal student safe catalog action if existing helpers need a bridge; `tests/marketing-data-security-batch1-runtime.test.cjs`.
**Additional scoped edits from independent preflight:** `program-actions.ts` guarded admin private RETURNING compatibility; `marketing-learning.server.ts` narrow explicit expired/inactive video-grant precedence over paid-order fallback; relevant tests. Details binding in spec's Independent preflight review rulings.
**Consumes:** existing canonical guard `verifyMarketingAdmin`, learner syllabus and `fetchAuthorizedVideoAction`, SQL safe grants from Task1.
**Produces:** same admin CRM result interface after canonical authorization; notification write helpers internal only; student video portal obtains no bulk private URLs and fetches authorized current lesson.
- [x] Runtime negative/positive tests cover auth/error envelopes/service-client timing, exported-action/callsites, safe catalog/per-lesson races; role-NULL notification boundary covered by effective-role SQL. Coordinator added RED/GREEN unsafe legacy iframe URL case.
- [x] Scoped runtime edits complete; public CRM submission is write-only without anonymous privileged service writes.
- [x] Focused related suites executed: 133pass/0fail/1opt-in-skip jointly with module task. Full suite also executed; five baseline failing harness files remain (104fail), not weakened or hidden.
- [x] Initial implementation-report preserved; coordinator final-source.diff and docs/audit/2026-11-13-security-and-module-fix-status.md provide current diff/evidence/limitations.

### Coordinator verification
- [x] Review actual delta against preserved working-file snapshots, not HEAD alone; canonical helpers/user work preserved. Independent final re-review still pending due service quota.
- [x] Focused tests, both SQL runners, combined two-order integration, Windows typecheck and full Node suite executed; full-suite baseline file/count distribution unchanged, not a global-green claim.
- [x] Originally delivered UNAPPLIED; after explicit user approval, applied to production as20261113152205_marketing_data_security_batch1_v1. Metadata backup, hosted Storage-policy application, both collectors, invariant comparison and live anonymous API checks succeeded. Do not replay. See docs/audit/2026-11-13-production-security-migration-results.md.
- [x] Residuals, unverified browser/production/concurrency and remaining out-of-scope security listed in handoff report.
