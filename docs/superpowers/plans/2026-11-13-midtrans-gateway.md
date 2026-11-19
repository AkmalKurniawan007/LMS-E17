# Midtrans Snap Sandbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Secure canonical Midtrans Sandbox checkout for exact modular and bundle purchases, verified same-program package-difference upgrades, and truthful subsequent bundle placement.

**Architecture:** Extend the installed canonical ledger incrementally with versioned Midtrans/pricing contracts, leaving Duitku v1 semantics intact. Thin authenticated actions use a bounded server-only adapter and strict canonical orchestration; SQL commits payment and exact benefits atomically, with later audited placement. No browser callback authorizes benefits.

**Tech Stack:** Installed Next.js/React/TypeScript, Supabase PostgreSQL17, Node built-in test runner, existing approved isolated local Podman PostgreSQL17 container. No added dependencies.

**Spec:** `docs/superpowers/specs/2026-11-13-midtrans-gateway-design.md` — explicitly approved by user; authoritative over this plan.

## Global Constraints

- User model amendment 2026-11-14: coordinator remains OpenAI; use `agent: coder`, explicit `model: nine-router/subagent` for subagents. Earlier OpenAI-only subagent preference is superseded. No nested agents; preserve other global provider/model/default/credential settings. User authorized adding only the new combo model entry.
- Preserve all existing dirty user work; capture working-file baselines and compare task deltas against them, not merely HEAD. No commit, push, reset, stash, revert, dependency installation, or deployment.
- Midtrans Snap **Sandbox**, for all three marketed packages; retain existing manual transfer.
- No production migration, provider operation, real-money activation, or deployment under implementation approval. Coordinator may obtain read-only production catalog evidence; coders may not use production/network tools or read `.env`/auth stores/credentials.
- No historical foundation replay, guard bypass, caller-controlled authorization GUC, widened private-column grants, or authenticated/service direct ledger writes. Preserve both applied security/module patches and 59 historical bootcamp enrollments.
- Buyer identity is fresh verified auth before privilege; public.users role is authoritative and NULL buyer role is valid.
- Modular purchase grants only selected modules; never program-wide video, enrollment, or role promotion. Bundle materials and class placement are distinct.
- Preserve buyer → order → intent → invoice locking order, immutable snapshots, one-attempt uniqueness, effective-role restrictions, exact binding, and durable outbox.
- Default tests never initialize/reset PostgreSQL. Explicit pinned isolated dummy target only; no production data/credentials copied and no other fixture database reset.
- Read AGENTS.md and relevant installed Next.js authentication/data-security/server-actions/route-handler guides before runtime edits.

## Review Focus

- A Snap 404 or lost creation response must not authorize another dispatch or release credit; Tasks 1/3/4 assert held reservation and zero extra POSTs.
- Expired/superseded ancestor entitlement versus refunded ancestor payment: only the latter invalidates an otherwise active current package's carried credit; Tasks 1/2 test both and ancestor-revocation races.
- Late payment after verified closure/released credit must be durably recorded into review without stealing another upgrade's reservation/grants; Tasks 2/4 exercise real SQL races and application receipts.
- Existing legacy/higher ownership, NULL buyer role, and old manual modular missing-RPC behavior must remain safe/truthful; Tasks 1/5 test no downgrade, no false credit, exact safe unavailable state.
- Paid bundle materials must work before placement while LMS/BNSP remain unavailable; later placement cannot rewrite original settlement evidence or choose an arbitrary/default bootcamp batch; Tasks 2/5 test each lifecycle independently.

## Shared client-safe interface

Task 3 defines `src/lib/payments/midtrans-checkout.ts`, exported to Tasks 4/5:
- `MidtransPaymentDTO`: `contractVersion: 2`, `provider: 'midtrans'`, `environment: 'sandbox'`, UUID `orderId/programId`, `orderKind: 'modular'|'bundle'`, `tierType: 'junior'|'expert'|'complete'`, safe-integer `amount`, `currency: 'IDR'`.
- `pricing: { catalogAmount: number; creditAmount: number; ruleVersion: 'verified-package-difference-v1'; sourceOrderId: string|null }` with catalogAmount - creditAmount = amount > 0.
- `paymentState: 'awaiting_payment'|'received'|'needs_review'|'closed'`, `materialState: 'unavailable'|'available'`, `placementState: 'not_applicable'|'pending'|'active'`.
- `canPay/canReconcile: boolean`, owner-only `instructions: { mode: 'snap'; token: string; redirectUrl: string; clientKey: string }|null`, `reviewReason: safe documented enum|null`.
- `MidtransQuoteDTO`: identity/selection and the same amount/pricing, `quoteHash`, and explicit eligibility/review reasons; no service rows or private evidence.

Task 1 fixes SQL argument names/types and exact envelopes in `supabase/drafts/midtrans-gateway/contract-v2.json`; Tasks 2–5 consume that manifest rather than inventing similar signatures. The manifest may refine SQL receipt structure, not weaken this shared DTO or spec.

### Task 1: Canonical pricing, credit reservation, intent, and one-attempt preparation

**Files:**
- Create `supabase/drafts/midtrans-gateway/{00_preflight.sql,01_schema.sql,02_checkout.sql,contract-v2.json,local-fixture.sql,run-local.cjs,README.md}`.
- Create `tests/midtrans-canonical-checkout.test.cjs`, `supabase/drafts/midtrans-gateway/local-checkout-tests.sql`.
- Read-only inputs: captured fresh production metadata, installed phase3/task3 contracts, two applied 20261113 migrations, approved spec.

**Interfaces:**
- Produces authenticated `quote_midtrans_checkout_v2(p_program_id uuid,p_order_kind text,p_tier_type text,p_module_ids uuid[])` and `create_midtrans_checkout_intent_v2(p_program_id uuid,p_order_kind text,p_tier_type text,p_module_ids uuid[],p_idempotency_key text,p_gateway_account_id uuid,p_expected_quote_hash text)`.
- Produces service-only `prepare_midtrans_invoice_v2(p_order_id uuid,p_merchant_order_id text,p_gateway_account_id uuid,p_expires_at timestamptz)` and `midtrans_invoice_binding_v2(p_invoice_id uuid)`.
- Manifest names all new versioned evidence/credit/activation structures, exact result/settlement/read/cancellation signatures consumed later. New-attempt creation/preparation enforce operator-scoped readiness in SQL. Test-only activation fixtures are dummy evidence, never deployment approvals.

- [ ] Write regressions asserting missing Midtrans canonical support and unsafe direct order/price/credit/provider substitutions are rejected; include the actual expected no-write outcomes, not only source-string checks.
- [ ] Run `node --test tests/midtrans-canonical-checkout.test.cjs`, recording observed RED reasons before SQL implementation.
- [ ] Capture/review complete fresh installed catalog first; implement the incremental schema/price/intent/preparation contracts and strict drift preflight. Preserve v1 hash and behavior. Quote/creation reserve only valid sources; current source active plus intact ancestral financial provenance, not all ancestors still unexpired. Reject same/lower repurchase/owned module selection and legacy-unverified/zero-difference credit; preserve rights. Add an expected-quote mismatch test showing no dispatchable attempt is created.
- [ ] Implement guarded local fixture/runner using only a newly owned database in the approved isolated PG17 container; pin exact identity, network/ports/mount shape, target/database marker, and explicit opt-in. No remote/inherited connection variables, environment-secret dumps, implicit reset, or changes to other fixtures/cluster role memberships. Keep runner out of default tests.
- [ ] Run the source tests and explicit local runner (`node supabase/drafts/midtrans-gateway/run-local.cjs --local-dummy-only --stage checkout`), logging effective anon/buyer/other-buyer/mentor/admin/service role cases, immutable scope, exact price chain, concurrent reservation, one-attempt replay, and no redispatch authorization. Runner must specify/pin its own approved dummy database internally, not default to a connection URL.
- [ ] Self-review and write Task 1 report with exact files, interfaces, RED/GREEN evidence, SQL-engine evidence, and unrun limits. No commit. Coordinator reviews task delta and dispatches independent task review via the user-selected combo before Task 2.

### Task 2: Atomic payment settlement, exact grants, and additive bundle placement

**Files:**
- Create `supabase/drafts/midtrans-gateway/{03_settlement.sql,04_lifecycle.sql,05_verify_read_only.sql,apply.sql,local-settlement-tests.sql,local-concurrency.cjs}`.
- Modify Task 1 manifest/runner/README and only necessary new draft schema/guard branches.
- Create `tests/midtrans-canonical-settlement.test.cjs`.

**Interfaces:**
- Consumes Task 1 binding and manifest.
- Produces strict service-only result/authoritative status/settlement/cancellation contracts specified there and fresh-admin-only `admin_place_checkout_bundle_v2(p_order_id uuid,p_batch_id uuid,p_expected_scope_hash text)`.
- Produces stable current-state owner/admin read receipt, bundle-material authority, immutable additive placement/closure evidence, and documented safe review enums consumed by Tasks 4/5.

- [ ] Write settlement regressions for trusted payment but mismatched binding, modular-wide rights, payment-without-durable-grants/outbox, released-credit late payment, and false bundle-complete state.
- [ ] Run `node --test tests/midtrans-canonical-settlement.test.cjs`; record expected RED before implementation.
- [ ] Implement atomic payment+exact grants+event+outbox, real transaction ID binding, immutable initial settlement, replay, reviewed late-payment path, source reservation consumption, and narrowly evidenced whole-session closure. No 404/local-expiry/per-method denial release. Never authorize a new dispatch from a result write.
- [ ] Implement bundle material authority without opening the canonical-video guard, and separately audited placement with mapped program/exact expert/complete/no default batch/no downgrade/no provenance overwrite. NULL→siswa is permitted only within successful fresh-admin placement; webhook/service settlement never promotes role. Re-check a canonical enrollment exception relationally; no generic bypass flag. Current-state receipt composes additive lifecycle evidence instead of rewriting historical settlement.
- [ ] Run source and explicit SQL settlement tests. Add actual two-session reservation/replay/placement/cancel-versus-settle tests and transaction-local failpoint/rollback checks without production test hooks. Assert one receipt/grant/outbox, no double credit, all-or-nothing rollback, unchanged original event after placement, and both legitimate ancestor expiry and financial invalidation cases.
- [ ] Report exact draft SQL and receipts; coordinator task review independently checks effective roles, failpoints, transition guards, v1 compatibility, and contract manifest before runtime integration. No production apply or commit.

### Task 3: Bounded Sandbox adapter, configuration, and safe DTO/receipt validation

**Files:**
- Modify `src/lib/payments/midtrans.server.ts` (small adapter/facade, remove unsafe direct fulfillment only when later callers can use canonical orchestration).
- Create `src/lib/payments/{midtrans-checkout.ts,midtrans-checkout-config.server.ts,midtrans-checkout-validation.server.ts}`.
- Create `tests/midtrans-adapter-security.test.cjs`; update conflicting old adapter expectations only with behavioral replacements.

**Interfaces:**
- Produces `getMidtransCheckoutConfig(customEnv?)`, `createSnapTransaction(config,request)`, `inquireMidtransTransaction(config,identity)`, `verifyMidtransNotificationSignature(config,payload)` and strict quote/payment/binding/preparation/result/settlement receipt parsers.
- Config is server-only with explicit Sandbox merchant/config identity, credential fingerprint binding to operator account, `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`, and a locally configured nonsecret merchant ID if needed. Either existing production flag being true is rejected; do not add a production enable switch. Document safe placeholders, never keys.

- [ ] Write tests that fail on altered status/fraud, fractional/unsafe amount, invalid Sandbox URLs/token correspondence, wrong configured account, overlarge/redirecting/timeout responses, absent/contradictory fields, and DTO privacy leakage.
- [ ] Run `node --test tests/midtrans-adapter-security.test.cjs` and record RED.
- [ ] Finish official-doc facts before freezing behavior: currency omission allowed only by documented IDR Core API semantics; present non-IDR/merchant mismatch rejected; optional non-card fraud absent allowed, capture requires accept; DANA candidates remain untrusted until independent canonical binding. GET404 means session may exist. Support documented provider states; unknown states review, not paid.
- [ ] Implement exact bounded authenticated Sandbox transport, no automatic create retries, safe integer decimal parsing without rounding, explicit versioned receipt validation, extensible external JSON, and client DTOs containing no raw private rows/server key. Pin signature inputs without trimming/mutating provider bytes.
- [ ] Rerun adapter/config/validation tests and relevant existing Duitku adapter tests. Report no provider transaction/browser acceptance; coordinator reviews delta and requests task review.

### Task 4: Canonical orchestration, reconciliation, cancellation, and webhook

**Files:**
- Create `src/lib/payments/{midtrans-checkout.server.ts,midtrans-fulfillment.server.ts}`.
- Modify `src/app/api/webhooks/midtrans/route.ts`, retire unsafe fulfillment implementation in `midtrans.server.ts` with no remaining unsafe callers.
- Create `tests/{midtrans-checkout-application.test.cjs,midtrans-webhook-security.test.cjs}`; replace unsafe tests in `tests/midtrans-checkout.test.cjs`.

**Interfaces:**
- Consumes Tasks 1–3 SQL/DTO/adapter contracts.
- Produces authenticated wrappers `getMidtransCheckoutQuote`, `startMidtransCheckout`, `getOwnedMidtransPayment`, `getAdminMidtransPayment`, `reconcileMidtransPayment`, `cancelMidtransCheckout`, and server-only `processMidtransNotification`; input identities derive from verified sessions, not caller-supplied buyer/admin flags.

- [ ] Add RED behavioral tests for auth-before-service, bad prepare/settlement receipts, exact created_now dispatch authorization, lost acknowledgement/persistence, no re-POST on revisit or404, authoritative inquiry mismatch, and swallowed fulfillment errors.
- [ ] Run both new test files and record RED before implementation.
- [ ] Implement strict DB orchestration: one prepared attempt, validate complete receipt before one create POST, persist unknown safely on ambiguity, resume only same instructions/attempt. Authenticated reads/reconcile/cancel never create an invoice. Query trusted configured provider status and bind canonical identity/amount/currency/transaction before a single settlement RPC; do not perform JavaScript grant/order repair writes.
- [ ] Implement webhook bounded parsing/signature and account lookup, authoritative inquiry, durable processing/replay, normal unknown-field tolerance, privacy-safe logging, and 503 on recoverable inquiry/SQL failures. Keep work within provider timeout; no unpersisted fire-and-forget settlement or false200.
- [ ] Test real SQL receipt scenarios through adapter/orchestrator mocks plus retain Duitku routing/webhook regressions. Explicitly cover cancellation losing to payment and released-source late payment with needs_review/no grants. Coordinator task review checks all unsafe direct Midtrans writes are absent before UI wiring.

### Task 5: Buyer/admin UI, exact learner authorization, and truthful manual availability

**Files:**
- Modify `src/app/[locale]/(marketing)/checkout/{actions.ts,page.tsx}`, `src/components/marketing/checkout/MidtransPaymentPanel.tsx`, `src/app/[locale]/(marketing)/pembeli/payment/[orderId]/page.tsx`, `src/lib/payments/checkout-routing.ts`.
- Narrow modifications to admin marketing `actions.ts`, `orders/page.tsx`, plus new `bundle-placement-actions.ts` if needed for separate canonical placement.
- Modify `src/lib/marketing-learning.server.ts` and buyer `kelas-saya/page.tsx` only for explicit material authority/current-state presentation.
- Create `tests/{midtrans-checkout-ui-security.test.cjs,midtrans-learning-rights.test.cjs}`; update existing Midtrans UI tests with replaced unsafe behavioral expectations.

**Interfaces:**
- Consumes Tasks 2/4 current-state DTO and exact admin placement API. Exposes only async Server Actions with own auth/argument validation.

- [ ] Write RED tests for amount/discount substitution, canonical→Duitku misrouting, callbacks granting rights, wrong payment/material/placement labels, arbitrary/default batch choice, module→program-wide access, and misleading manual modular availability.
- [ ] Run new focused UI/authorization tests and record RED.
- [ ] Wire database quote/breakdown and Sandbox-only Snap instructions. Browser callbacks only trigger server refresh/reconcile; state resets prevent stale instructions/another buyer's data. Show authoritative stored amount, continue same attempt, and specific review reasons; no extra pay button for recorded payment.
- [ ] Add explicit fresh-admin batch placement separate from payment reconciliation/manual confirmation, validating actual mapped program and exact tier in SQL. No automatic first-batch selection for canonical placement. Display composed lifecycle, preserving historical evidence and roles.
- [ ] Authorize bundle materials via explicit valid canonical grant without needing enrollment/role promotion. Keep modular exact and existing independent grant expiry/revocation fail-closed behavior; no broadened private-video query/ACL. Retain existing manual transfer paths; if missing manual modular RPC is detected, return explicit unavailable/review instead of fake success or silently creating Midtrans.
- [ ] Run focused Midtrans plus affected learning/module/auth/security and Duitku tests; Windows-native TypeScript check. Coordinator scoped review and independent task review before final integration.

### Task 6: Whole-feature verification and operator handoff

**Files:**
- Complete draft README/runbook/collector and task evidence; create `docs/audit/2026-11-13-midtrans-gateway-status.md`.
- Only narrow reviewed corrections in scoped implementation files; substantive corrections return to owning coder.

**Interfaces:** consumes all preceding contracts; produces exact readiness/evidence/remaining-limit report, not implied production authorization.

- [ ] Re-run explicit pinned local engine suite with the complete incremental draft, role/ACL checks, real concurrency/failpoints, and protected canonical/security/module invariants.
- [ ] Run all new/affected focused tests plus retained Duitku tests. Run `node --test tests/*.test.cjs` with a bounded command timeout and record full summary; compare historical 104 failures by file/reason, not count alone. Run Windows `node.exe node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false`; no full build/lint claim unless actually run.
- [ ] Generate snapshot-relative final diff and scoped hashes; independent whole-feature security/spec/quality review via the user-selected combo plus OpenAI coordinator review. Resolve findings with targeted RED/GREEN and rerun affected evidence. Preserve all reports; do not delete audit artifacts or user changes.
- [ ] Document operator configuration and closed-by-default account/activation. Separate source/mock, SQL-engine, authenticated-browser, and real provider Sandbox evidence. For controlled acceptance, require explicit scope/operator permission; no fake evidence placeholders or enabling guarded checkout before the approved evidence path.
- [ ] Report completed coder work, coordinator direct corrections (or none), exact executed tests/results, remaining global-suite failures, missing browser/provider/deploy/legacy manual modular acceptance. Request separate scoped migration/provider acceptance permission only when reviewed draft is ready; no automatic production writes.

## Plan self-review

Coverage: agreed package/provider/manual scope, verified upgrade rules, exact rights, additive placement, SQL security/idempotency, bounded transport, authoritative inquiry, honest UI, evidence and rollout gates are assigned above. Shared interfaces flow manifest → adapter/validators → orchestrator → UI; each task gate preserves earlier versions. Review Focus cases are assigned to explicit test steps. Commit/worktree/dependency setup suggestions from generic skills are overridden by the existing dirty-workspace preservation/no-commit/no-install constraints; no clean-HEAD assertion is made.

Execution method is project-required coder delegation with the user's explicit `nine-router/subagent` model override; coordinator remains OpenAI. The earlier OpenAI-only subagent requirement was superseded by the user's 2026-11-14 request and model-entry approval. User already approved design and explicitly selected `lanjut implementasi`; no further execution-method vote is needed. The ledger tracks task gates and actual results.
