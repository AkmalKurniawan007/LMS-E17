# Marketing checkout reliability — Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans for the user-authorized direct takeover. Preserve current dirty work; no commit scripts or fresh worktree.

**Goal:** Correct the existing checkout's selection, loading, submit uncertainty and payment-detail integrity before connecting durable invoices/gateway fulfillment.
**Architecture:** Retain Next/Supabase, the existing manual bundle path and session-bound modular RPC boundary; add pure shared validation/outcome helpers and execute real UI/DAL with mocked external boundaries. Fail closed on unsupported gateway/configuration rather than creating a manual order labelled as Duitku. No runtime deployment or DB application.
**Tech Stack:** Existing Next.js/React/TypeScript/Supabase; Node node:test. No installs.
**Spec:** docs/superpowers/specs/2026-11-04-marketing-production-completion-design.md Sections4,6,7,10,11 (already approved). Latest user: continue/fix checkout, no repeated design approval; prior OpenAI takeover covers remaining marketing source work.

## Global Constraints
- No DB apply, deploy, connection/env switch, real Auth/email/payment/WA, dependency installation, commit/push/reset, secrets/.env/src/data/private exports/customer/Auth-row reads.
- Production MCP metadata-only/read-only, pinned qkvjkcakxwiwmevgrgku. No historical-role/grant reinterpretation or blanket backfill.
- Preserve dirty files, CRLF, existing SQL drafts and completed auth/SQL source deliverables. Raw28-file baseline in this plan's workspace before/snapshot +sha256.json; HEAD is not baseline.
- Actual metadata2026-11-05: PG170006, supabase_read_only_user/read_onlyon; invoice/items/modules/lessons/grants/outbox tables absent, structured order fields absent. RPC inventory contains only existing confirm_checkout_order; modular create/confirm absent. NOT a full apply-preflight fingerprint.
- Public Duitku docs read2026-11-05 specify HMAC-SHA256 (old MD5 obsolete). Preserve verified adapter protocol; do not rewrite it from old memory. Public docs fetch was not a payment API request.
- Source/mocked receipt tests are not DB transaction/effective-role/concurrency or provider/browser acceptance. A usable source interface does not mean the missing backend exists.

## Review Focus
- Duplicate/mixed-case/legacy/invalid selections and query navigation must never silently become a full bundle or lose one of50 IDs.
- A lost mutation acknowledgment, SDK error envelope, missing error field or malformed/wrong-user/basket receipt must not allow automatic resubmission or claim rollback/success.
- A failed/stale catalog/auth/pending/payment-account read must not leave an eternal spinner or replace authority with static program/pricing/empty ownership.
- Payment details must not substitute the first available bank account, display manual instructions for a gateway order, or claim access merely from paid/confirmed status.
- Independent tabs/processes, refresh persistence, exact invoice/reference/account/environment binding and atomic grants require DB-backed primitives; a React ref or in-memory Set is not durable financial idempotency.

## Ordered deliverables

### Task 1: Checkout validation, strict modular receipt and submit containment
**Files:** new src/lib/checkout-flow.ts; modify src/lib/modular-checkout.ts,src/lib/modular-checkout.server.ts; narrowly modify src/app/[locale]/(marketing)/checkout/page.tsx and legacy marketing/actions.ts getUserPendingOrder/createCheckoutOrder boundaries. New tests/marketing-checkout-reliability.test.cjs; update existing checkout fixtures/assertions only where new contract requires. Preserve unrelated admin/role/auth code.
**Interfaces:** parseCheckoutQuery(search) returns canonical program/tier/modules plus invalidSelection flag; strict modular creation receipt binds order/user/program/kind/item snapshots and exact1–50 IDs with safe integer sum/boolean replay. CreateModularOrderResult failure adds outcome not_started/rejected/unknown and UNKNOWN code; post-dispatch transport/malformed receipt defaults unknown, trusted SQL rejection/missing RPC classified separately. getUserPendingOrder returns checked success/order rather than null-on-error; legacy create refuses junior-as-bundle/gateway and requires canonical active manual account. Client success navigation requires strict success+UUID; unknown/transport loss keeps a persistent in-component recovery barrier and no automatic second create. Ref guard serializes same-render clicks; it is not advertised as durable DB idempotency. Existing bundle database durability remains an explicit next gate, not faked.
- [x] Write/run RED tests for original duplicate/legacy input; strict Auth/RPC data+error/missing/mismatched/malformed receipts; real handler duplicate click and UNKNOWN retention; throw/failure/finally loading paths.
- [x] Implement minimal source corrections. Remove checkout static program fallback; explicitly select/filter active safe public program/tier columns; catch/finally and stale-result protection. No raw provider error reflection. Keep hooks unconditional. Gateway choice must not call legacy manual order creation until an actual invoice path exists.
- [x] Run new tests GREEN and the12-file checkout baseline suite. Replace obsolete module-landing5.2 blanket-block expectation only with equivalent/stronger actual behavior asserting modular-only routing, validated selection, missing-backend/unknown containment and no full-bundle fallback; never simply delete safety coverage.

### Task 2: Honest payment detail routing and account binding
**Files:** payment/[orderId]/page.tsx; pure checkout-flow helpers; new tests fromTask1 expanded. Narrow getOrderForPayment edits for strict own-session receipt and public output whitelist; do not change admin confirmation/legacy entitlements.
**Interfaces:** resolveManualPaymentAccount(order,accounts) returns exact structured account or strictly parsed legacy Selected account UUID, no first-account fallback and no account-type mismatch; gateway orders return no manual destination. Paid/confirmed display distinguishes verified access_granted true from payment-recorded/access-review state. Link navigation preserves locale. Failed load has retry-safe generic state, not false not-found or eternal spinner.
- [x] RED exact/missing/inactive/malformed account, legacy upgrade notes parsing, gateway no manual UI, paid-without-grant, rejected/expired states and fetch throw/stale request tests.
- [x] Implement and verify GREEN; preserve manual proof flow/appearance and no new storage/public-file policy changes.

### Task 3: Source handoff and downstream checkout persistence queue
**Files:** docs/audit/MARKETING_CHECKOUT_PHASE2.md, workspace reports/snapshots. No production SQL creation/application disguised as this reliability patch.
- [x] Run combined new+checkout regression, auth regression as relevant, nonincremental tsc and bounded scoped lint; record all failures/timeouts. No npmtest script/build/env loads/global unknown scripts.
- [x] Independent final selected-source review once, direct TDD Important fix pass, Minor items visible. Preserve original review verdict and raw snapshots.
- [x] Record remaining mandatory stages for the user's full checkout request: reviewed metadata-bound catalog/items/order/invoice/outbox migration and isolated PG17 roles/races/restore tests; durable buyer+exact basket+payment method/account intent and immutable snapshots for bundle/modular; invoice attempt persistence before provider call, UNKNOWN reconciliation/no new charge; verified stored reference/env/account+provider status; one transactional payment/grant/event primitive for both gateway/manual, replay repairs/needs_review, no arbitrary batch/role grants; safe payment invoice UI/admin reconciliation. Then operator SQL apply and isolated provider/browser tests before activation. These are **unfinished**, not declared solved by reliability changes.

## Scope/self-review rulings
- User asked to keep going, not reopen architecture/provider choices. Native takeover retained; no coder implementation loop.
- This plan is the first independently testable checkout correction, not all checkout acceptance. The absent transaction schema cannot safely be invented as applied or bypassed with service-role multi-writes. Later persistence/gateway stages remain an explicit queue under the approved parent design; no full-checkout-ready claim.
- Final reliability checkpoint: independent historical CHANGES REQUIRED (3Important/2Minor), all addressed directly with executed correction tests; coordinator source acceptance, not independent re-APPROVED.131dedicated/961combined PASS, fresh tsc0; lint90s timeout/unaccepted. Details and every declined behavior adjudication in workspace final-fix/coordinator-report.md. This does NOT complete the remaining full checkout/database/invoice/gateway queue.
- No forced upgrade policy redesign, pricing benefit changes, fake live invoice/reference, secret configuration, SQL engine install or edits to historical approved signup patch.
