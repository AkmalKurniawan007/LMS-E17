# Midtrans Sandbox Setup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare and, where genuine prerequisites permit, execute guarded Midtrans Sandbox SQL/configuration/notification setup for the user's explicitly confirmed production project without enabling ordinary-customer Sandbox payments.

**Architecture:** Keep the reviewed Midtrans implementation frozen; add thin, tested operator tooling and isolated local notification/configuration tooling. Main alone performs authorized real native operations after scoped review. Treat schema installation, account activation and real Sandbox acceptance as distinct gates.

**Tech Stack:** Existing Node.js, Pi native Supabase MCP client, PostgreSQL17, existing Next.js and node:test; no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-15-midtrans-sandbox-setup-design.md`.

## Global Constraints

- Target is exactly `qkvjkcakxwiwmevgrgku`, user-confirmed production E17LMS; Midtrans is Sandbox only.
- Native DDL only through `apply_migration` on `e17_production_qkvjkcakxwiwmevgrgku_migrations`; metadata connection is read-only. No escalation/fallback, server files or shell via SQL.
- Preserve all dirty user work and original 498-file candidate. No edits to accepted core SQL/runtime, foundation replay, expected-catalog regeneration from drift or broad RLS changes.
- No external network/DB/provider/real-app/tunnel execution by implementers. Task2 may use ephemeral 127.0.0.1-only fake HTTP servers for automated proxy tests with dummy inputs/scrubbed env; never Next, real credentials or database clients. Main may execute actual setup separately after scoped review and genuine prerequisites.
- Never read/print/copy real `.env` files, user auth stores, server keys or passwords. Normal native client authentication is not permission to inspect credential stores manually.
- No dummy ownership/activation attestations, public gateway activation, production-key mode, test settlements/placement/customer edits, dependency/system installs, builds, commits/push, cleanup, worktrees, deployments or provider/model/settings changes. User explicitly authorized Main's privately downloaded official cloudflared binary and subsequently approved required official Linux runtime binary dependencies in a private folder. No npm/system install or project node_modules modification; versions/integrity must match existing project lock and official registry. Worker downloads remain prohibited.
- Implementation/review agents: `coder`, explicit `nine-router/subagent`, no nested agents; one source writer at a time.

## Review Focus

1. Wrong project, writable metadata URL, false-success/native error envelopes: reject before side effect. Task1 tests.
2. Missing/changed SQL include, rejected preflight, unknown outcome/replay: no dispatch/retry or trusting refreshed golden. Task1 tests.
3. Hidden `.env.local` loading or inherited production secrets: isolated profile/runtime, fake-sentinel tests. Task2 tests.
4. Public proxy forwarding cookies/other paths, oversized body, lost/timeout ACK: exact path-only, bounded data/time, 503 failure. Task2 tests.
5. Genuine merchant/HTTPS/role/activation evidence absent: report incomplete gate, never fabricate successful setup. Task3 reconciliation.

### Task 1: Pinned native schema operator package (offline implementation)

**Files:** Create `scripts/midtrans-sandbox/operator-core.cjs`, `scripts/midtrans-sandbox/production-operator.mjs`, `tests/midtrans-sandbox-operator.test.cjs`; scoped evidence/report under `.superpowers/sdd/2026-11-15-midtrans-sandbox-setup/`.

**Interfaces:** Offline source bundling consumes `supabase/drafts/midtrans-gateway/apply.sql`, its exact five includes, and original accepted frozen SHA manifest. Explicit native actions produce saved sanitized source/payload hashes, metadata snapshots, preflight diagnostics, a pre-submission attempt receipt and native result. No account activation action. An explicit Main review receipt and exact project confirmation are required before actual schema submission.

- [ ] Write behavioral failing tests: wrong reference/origin/role mode; missing/changed/unlisted include; SQL psql directive rejection; immutable source/hash binding; native failure envelope; prior/ambiguous attempt blocks dispatch; empty account/activation gates remain closed.
- [ ] Run tests with scrubbed environment and save actual RED; distinguish import/syntax errors from behavioral RED.
- [ ] Implement minimal offline bundler and mockable native operator using existing native production operator pattern. Expand includes client-side; preserve full preflight/transaction. No shortened/weakened gate. Document any added cache notify in submitted payload. Bind all hashes to accepted manifest and source snapshot.
- [ ] Implement fresh read-only snapshot/catalog comparison with existing reviewed queries; clearly separate metadata comparison from actual migration executor role proof. Do not claim read-only executor ran postgres-only preflight. Verify/postcondition mode runs existing read-only collector, with no DDL fallback.
- [ ] Actual CLI native execution is opt-in; require target binding and approval manifest for mutation; durable attempt written before dispatch; no automatic retry. No network on import/help/tests. No raw response error/payload containing secrets in stdout.
- [ ] Run complete new tests and `node --check` on new scripts. Record exact paths/hashes/tests and remaining operational gates; no real MCP call.
- [ ] Main freezes diff, reviews, reruns relevant tests and dispatches independent combo review before using operator.

### Task 2: Private Sandbox profile and notification-only local harness

**Files:** Create focused files under `scripts/midtrans-sandbox/` for profile template/validation, isolated runtime preparation and webhook forwarding; corresponding new `tests/midtrans-sandbox-*.test.cjs` and an Indonesian operator guide. Exact additional paths frozen in Task2 brief after Task1 review.

**Interfaces:** Profile names follow existing Midtrans config; no secrets in tracked templates. Explicit private file input only; isolated runtime root has no `.env*` or ambient integration credentials. Forwarder accepts only POST `/api/webhooks/midtrans` to loopback application, preserving raw payload and upstream durable status.

- [ ] Confirm needed account access and public HTTPS transport without collecting secrets in chat. Read installed Next guides before code, including environment loading/CLI behavior.
- [ ] Behavioral RED tests use fake sentinels: forbid production flags/live prefixes, untrusted upstream, secret output, default env fallback, forbidden copy paths, other methods/routes, payload >65536 bytes, forwarding failure/timeouts/abort.
- [ ] Implement no-dependency, closed-default profile initialization/validation and isolated runtime preparation. Do not run original repo devserver. Keep unrelated integrations disabled.
- [ ] Implement exact-path loopback forwarder with bounded bytes/time, no payload/header/cookie/query logging, no successful ACK on upstream failure. No public tunnel or merchant dashboard change in offline tests.
- [ ] Run focused tests; freeze/review implementation independently before execution. Do not assert full application compile/browser/provider acceptance.

### Task 3: Coordinator-controlled real operations and truthful reconciliation

**Files:** New immutable evidence and Indonesian setup status under this plan's workspace; update operator guide only with actually verified facts.

- [ ] Read task review reports and verify source hashes/guards; collect fresh production metadata through pinned native read-only connection. Inventory actual ACL/guards/native policies relevant to safe controlled tests.
- [ ] If exact trusted preflight/source/role requirements hold, submit schema-only migration once via native `apply_migration`. Otherwise stop with exact discrepancy; do not repair baseline to pass.
- [ ] Reconcile native receipt/actual schema and existing collector, all15v1 hashes and old data counts/digests. Unknown outcome means inspect, not resubmit. Keep account activation absent.
- [ ] Have user populate private Sandbox config, then validate without displaying values. Provision only a genuinely identified inactive Sandbox account through a separately reviewed bound data operation, without generated-ID hardcoding or secrets in SQL.
- [ ] Configure existing-user-authorized public HTTPS transport and notification URL only when local harness safely isolated. Report required Dashboard user actions when authentication/capability is unavailable; never pretend to do them.
- [ ] Keep settlement/placement and general activation blocked until safe controlled-test scope and genuine merchant/provider/browser/effective-role gates are satisfied. If prerequisites are missing, provide completed deliverables and precise blockers rather than claim full completion.

## Plan self-review

Tasks share only the operator folder: serialize writers. Task1 deliberately has no key/account provisioning or activation; Task2 does not call native tools; Task3 consumes reviewed outputs and is the only real-operation stage. Existing user authorization removes repetitive implementation approval prompts, but not security-sensitive missing-account/transport decisions. No commit steps: project/user preservation rules override skill defaults.
