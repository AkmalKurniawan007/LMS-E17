# Checkout Phase3 Task2 — DB Source Package Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development. Task2 implementation goes to coder nine-router/pi; OpenAI owns metadata, review and verification. No commits or DB execution.

**Goal:** Produce reviewable, metadata-bound PostgreSQL17 source for immutable checkout/invoice settlement without activating any gateway or changing existing application runtime.

**Architecture:** New-only operator-controlled SQL package outside automatic migrations, pinned to the observed production catalog. Canonical order intent snapshots and one locked settlement transaction own payment/grant/event/outbox; new payment tables deny direct browser mutation. Preserve legacy rows and rights, not legacy write authority over new canonical orders.

**Tech Stack:** PostgreSQL17/Supabase catalog and PL/pgSQL; offline Node CJS source tests; synthetic SQL acceptance fixtures for later operator-authorized isolated execution.

**Spec:** docs/superpowers/specs/2026-11-04-marketing-production-completion-design.md sections 4,6,7,10,11; docs/superpowers/plans/2026-11-05-marketing-checkout-phase3.md Task2 and Task1 v1 contract.

## Global Constraints
- New source only; no DB apply/DDL execution, provider requests, Auth/customer/business-row reads, secrets/.env, install, build, commit, push, deployment or configuration switches.
- Production metadata target qkvjkcakxwiwmevgrgku; read-only role supabase_read_only_user, PG170006. Source is NOT engine-accepted or deploy-approved.
- checkout_orders.program_id TEXT, video_access.program_id TEXT; marketing_programs.id UUID; enrollments has NO tier column. users.role NULL is valid and users has NO updated_at.
- Preserve all dirty work, Task1/Phase2 runtime, immutable snapshots and historical SQL/typo migration. New SQL in supabase/drafts/marketing-checkout-phase3/ only, not automatic migrations.
- No catalog/video/buyer grant widening, notes authority, arbitrary first batch, role upgrades, blind charge retry or paid SELECT bypass.
- Preserve Task1 invoice and settle receipt exactly. Offline source tests do not prove SQL atomicity, effective privileges, concurrency, browser or provider behavior.

## Review Focus
1. NULL/missing catalog, dependencies, policies, ACLs, overloads and extra drift must stop preflight, never slip through SQL NULL comparisons.
2. Concurrent buyer intents and invoice attempts must bind buyer+exact SKU snapshot+gateway account+channel, serialize same basket, and keep UNKNOWN attempts instead of issuing another charge.
3. Late/cancelled/stale scope payment must durably record paid/needs_review without claiming grants; replay must reverify/repair exact grant/event/outbox independently of paid flags.
4. Definer EXECUTE and object/column/default privileges, function shadowing, role inheritance and old order mutation paths must not expose new payment/grant authority to buyer/mentor/anon.
5. Preserve historical/admin/mentor/siswa/manual rights and NULL roles; modular never receives bundle grant/enrollment; bundle cannot fabricate batches or enrollments.tier.

## Files and ownership
Coordinator-owned evidence: `.superpowers/sdd/2026-11-05-marketing-checkout-phase3/task2/metadata/` collectors and read-only observations; baseline source hashes and ledger. Coder reads, does not modify these.

Coder creates:
- `supabase/drafts/marketing-checkout-phase3/` with reviewed baseline JSON/catalog collectors, preflight SQL, foundation SQL, canonical RPC SQL, operator-only orchestration/runbook and synthetic SQL fixtures. Split by responsibility, new-only files.
- `tests/marketing-checkout-phase3-db-source.test.cjs` for offline package contracts; a second task-specific test file is allowed only if useful and listed in report.
- `.superpowers/sdd/2026-11-05-marketing-checkout-phase3/task2/implementation/` RED/GREEN logs and report.
No other existing source edits.

## Task2-A: Pin baseline and fail-closed foundation
Consumes: coordinator relation catalog JSON + exact collector query; security catalog observation and collector; Task1 strict payment_invoices fields.
Produces: operator preflight rejecting partial/existing new namespace, relation/helper/role/schema/default ACL/extension mismatch; catalog module/lesson and immutable intent/items/account/invoice/payment/grant/event/outbox foundation.

- [ ] Add offline package tests first; run clean product RED (missing package is expected, not harness errors).
- [ ] Copy provenance and baseline into reviewable package; build null-safe exact metadata preflight with version, deparse context, helper/overload and role/default ACL gates. MD5 is only a catalog drift fingerprint, not payment cryptography.
- [ ] Define new-only immutable tables/constraints/unique indexes with explicit RLS, object/column ACL reset after default privilege expansion and precise session authority. Keep new canonical order additions nullable for untouched legacy rows, without retyping legacy program_id.
- [ ] Make canonical order updates inaccessible through old mutable order policies/helpers; do not break unrelated legacy rows/helpers to achieve this.
- [ ] Tests cover omitted/extra metadata fields, NULL-vs-empty drift, overloads, manifest mismatch, documented actual legacy types and required privilege guards.

## Task2-B: Canonical transactional RPCs
Consumes: foundation, authenticated session for intent creation, service-only invoice preparation/result/settlement; trusted configured gateway account metadata without API keys.
Produces these public signatures/roles (exact SQL types documented by coder in package):
- `create_checkout_intent_v1`: authenticated buyer, identity derived from auth.uid(), exact server-priced modular/bundle basket plus durable idempotency key/account/channel. No client authoritative price/scope/buyer/grants.
- `prepare_duitku_invoice_v1`: service-only persisted immutable attempt BEFORE adapter.createInvoice; repeat returns same attempt, UNKNOWN cannot mint another one.
- `record_duitku_invoice_result_v1`: service-only checked reference/receipt or UNKNOWN state, conditional reference binding; invoice creation never means paid.
- `settle_duitku_invoice_v1(p_invoice_id,p_order_id,p_merchant_order_id,p_reference,p_amount,p_currency,p_merchant_code,p_environment,p_scope_hash,p_status_code)`: service-only one canonical transaction; Task1 receipt exact.

- [ ] Add source-contract tests and externally gated synthetic SQL assertions before implementation.
- [ ] Implement locks/constraints for same intent/account/channel/scope, safe integer IDR and canonical scope hash; immutable snapshots bind exact items/program/tier/buyer/account/channel.
- [ ] Implement settle under invoice+order locks, reject wrong provider bindings, conditionally bind NULL reference, reverify persisted scope, paid/needs_review vs fulfilled, exact local replay repair, stable settlement/outbox UUIDs. Never catch arbitrary SQL write failures and claim paid/fulfilled.
- [ ] Grants only from immutable snapshots. Modular grants exact module IDs, no full-program video_access/enrollment/role. Bundle exact tier material grant; absent explicit verified enrollment mapping is needs_review (not first batch). No new enrollments.tier assumption.
- [ ] Store payment event and outbox atomically; outbox is durable dispatch intent, no real send, contact/provider worker is Task4.
- [ ] Document future Task3 caller DTOs and manual/cancel integration requirements without editing runtime or enabling gateway.

## Task2-C: Operator-only acceptance package and review
- [ ] Include opt-in isolated synthetic transaction/rollback/role/NULL scope/reference/replay/missing-grant/late payment/concurrency/failpoint acceptance fixtures. No fixture may execute automatically, use real rows, weaken the production preflight or make a caller-controlled GUC an authorization proof.
- [ ] Run only explicit new source tests plus Task1's three payment test files; bounded fresh nonincremental tsc if needed. No DB engine is run in this task.
- [ ] State engine/effective-role/RLS/concurrency/restore/browser/provider acceptance as NOT RUN and hard activation blockers.
- [ ] OpenAI reviews new files against clean new-only baseline, audits invariants and reruns explicit tests. Correct minor issues directly; return substantive findings to coder. Preserve all immutable evidence.

## Execution rulings
- Approved parent design + explicit user request to continue Task2 authorize source implementation, not a new design approval loop or DB apply.
- Existing checkout is heavily dirty/untracked and contains the approved Task1/Phase2 source. Use new-only task-owned paths in place; do not stash/reset/copy a stale HEAD into a worktree or commit user work to create isolation. Isolation here is enforced by file allowlist and baseline hashes.
- Source package belongs in drafts (not auto-discovery migrations). Reviewable source completion and real SQL acceptance are separate statuses.
