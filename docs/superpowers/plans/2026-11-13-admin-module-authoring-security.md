# Admin Module Authoring Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. No nested agents.

**Goal:** Admin can manage modules/lessons without opening direct table privileges.
**Architecture:** Five narrow admin-only database RPCs, session action authentication and strict receipts; preserve canonical table ACL/RLS/triggers.
**Tech Stack:** Installed Next.js/TypeScript, PostgreSQL17 via isolated Podman, node:test.
**Spec:** docs/superpowers/specs/2026-11-13-admin-module-authoring-security-design.md

## Global Constraints
- OpenAI coding only per explicit user request; no nine-router, no global provider/model/profile changes.
- Preserve dirty worktree, no commit/push/reset/stash/install/deploy, no .env/secret reads.
- No production/staging writes or credentialed runtime connections. Read-only approved metadata probes only. Local dummy container e17-module-authoring-pg; runner fixed to e17_module_authoring, coordinator may create separate fresh dummy review DBs inside the same isolated container. Networknone/no host ports.
- Do not touch security batch1 files or fixtures: separate worker/main handles them. No edits to module-commerce validators/private learner auth/public catalog helper or canonical Phase3 bundles.

## Review Focus
- Missing RPC gives actionable error rather than blanket GRANT suggestion (Task2).
- Parent publication change races lesson write: preserve guard/parent locking (Task1).
- Strict RPC response identity/envelope and unauthorized no-call (Task2).
- FORCE RLS and table ACL unchanged even though new definer can write (Task1).
- New DB APIs must enforce validation even if callers bypass JS (Task1).

### Task 1: Scoped admin RPC patch
**Create:** supabase/drafts/admin-module-authoring-security/{01_apply.sql,02_verify_read_only.sql,README.md}; isolated fixtures+runner; tests/admin-module-authoring-sql.test.cjs.
**Consumes:** exact RPC names/spec; installed production metadata in task brief; original foundation schema as reference, not replay.
**Produces:** five admin-only APIs, transactional preflight/postconditions, local role test receipt.
- [x] Source/engine RED recorded by initial coder; coordinator reproduced review defects RED before localized fixes.
- [x] Scoped SQL complete: guard-before-resource, UTF-16 new-input limits, conventional validated IP hosts, locking/projections, no reparent/delete or broadened table ACL.
- [x] Fixture/apply/regression and unknown-baseline rollback executed in pinned dummy container; forbidden roles, lifecycle, scope/input and catalog invariants pass.

### Task 2: Server Action compatibility
**Modify:** src/app/(lms)/(dashboard)/admin/marketing/module-actions.ts only runtime file; tests/module-commerce-server.test.cjs and tests/module-commerce-ui.test.cjs only if actual mocks require contract update. Create tests/admin-module-authoring-runtime.test.cjs.
**Consumes:** Task1 RPC signatures. Preserve existing exported action interfaces and result shape.
**Produces:** no direct .from(module tables) calls for admin private read/mutations; strict admin gate then .rpc, validated receipt and stable revalidation.
- [x] Runtime tests cover unavailable direct table access, denied roles and malformed/missing RPC receipts. Legacy-row read/archive compatibility reproduced RED and fixed separately from strict new-save validation.
- [x] RPC substitutions, normalized payload, ID/parent/envelope receipt checks and actionable missing-patch feedback complete.
- [x] New/relevant tests executed without weakening auth; combined focused133pass/0fail/1skip. Old full-suite harness failures remain explicitly reported.
- [x] Initial implementation-report preserved; coordinator follow-up in docs/audit/2026-11-13-security-and-module-fix-status.md and task ledger.

### Coordinator
- [x] Delta reviewed against snapshots. Independent initial OpenAI review's two Important findings corrected; final coordinator rereview complete. Independent rereview of the revision remains unavailable because of service quota.
- [x] Fresh review DB plus two new combined dummy DBs tested; both patches/collectors/regression suites pass in both SQL apply orders.
- [x] Full suite2866total/2761pass/104fail/1skip and Windows tsc exit0 recorded. After explicit user approval, applied production migration20261113150102_admin_module_authoring_security_v1; catalogs/ACL/cache/anonymous denial verified. Subsequent security migration preserved module invariants. No authenticated browser lifecycle acceptance claimed; see docs/audit/2026-11-13-production-security-migration-results.md.
