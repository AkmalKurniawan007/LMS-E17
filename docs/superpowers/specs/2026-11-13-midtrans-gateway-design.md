# Midtrans Snap Sandbox — canonical checkout and upgrade pricing

Date: 2026-11-13
Status: USER-APPROVED DESIGN — user selected `Sesuai, lanjut implementasi` after the OpenAI builder check and coordinator resolution of its two planning questions. Approval covers this design and local implementation/testing, NOT production migration, provider operations, real-money activation, or deployment.

## Intent and agreed product decisions

Continue the payment-gateway work so buyers can purchase the correct rights without relying on a browser callback, a mutable price, or non-transactional JavaScript writes.

Decided by the user in the preceding conversation:
- Midtrans Snap **Sandbox**, for all three marketed packages; retain existing manual transfer.
- Paket 1/junior purchases exactly the selected published modules. Paket 2/expert and Paket 3/complete purchase bundles.
- Upgrades pay the **price difference** using a valid paid package in the same program. Individual module purchases do not automatically become package credit.
- Model amendment explicitly requested/approved by the user on 2026-11-14: coordinator remains OpenAI; subagents use the 9Router combo `nine-router/subagent`. This supersedes the earlier OpenAI-only subagent preference. Only the new model entry is authorized; preserve main/default models, existing providers, URLs, credentials and model entries.

Implementation choices below are coordinator proposals, not additional decisions attributed to the user. Their approval is covered by approving this design.

## Approaches

1. Patch the existing direct-write Midtrans adapter. Rejected: it bypasses the installed canonical order specification and cannot make payment plus grants atomic.
2. Build a second, disconnected payment ledger. Rejected: duplicates pricing, idempotency, cancellation, entitlement, and audit authority.
3. **Incrementally extend the installed canonical contracts for truthful Midtrans identity**, with isolated Midtrans orchestration and versioned pricing/fulfillment evidence. Recommended: preserves the existing guarded ledger and Duitku v1 semantics rather than disguising Midtrans as Duitku. The user has delegated implementation choices; this is the coordinator's proposed approach.

This is a multi-stage payment project, not an adapter-only bugfix. No historical foundation migration is replayed.

## Scope and non-goals

In scope: canonical Midtrans quote/intent/invoice, safe Snap dispatch, authenticated buyer/admin reads and reconciliation, authoritative webhook settlement, exact modular rights, bundle materials, explicit audited admin batch placement, verified upgrade credit, safe UI routing, tests, and operator instructions.

Keep existing manual-transfer bundle flows and bank-account security intact. The current manual modular path reportedly references absent RPCs: preserving its UI is not proof it works. This project must detect that condition and show a truthful unavailable/review state; it must not pretend Midtrans solves manual modular authorization. A new canonical manual-transfer settlement subsystem is a separate follow-up, not a fake Midtrans invoice or implicit scope expansion.

Out of scope: real-money Midtrans production mode; refunds/chargebacks automation; automatic batch choice; broad role/tier refactors; CRM/chat/storage expansion; dependency installation; frontend deployment; commits/pushes; replaying prior checkout/security migrations. The two production security/module patches and 59 historical bootcamp enrollments stay intact.

## Existing baseline and mandatory inspection

Fresh production read-only metadata at 2026-11-13T16:33:27Z confirms canonical tables use RLS, the private ledger tables use FORCE RLS, account provider is constrained to Duitku, intent methods exclude Midtrans, invoice contract_version is constrained to 1, and activation channels are a Duitku allowlist. Existing video/enrollment guards reject canonical links. These must not be bypassed with direct inserts, disabled triggers, permissive grants, or caller-controlled GUCs.

Canonical function body MD5 observed at that point:
- assert_canonical_checkout_scope_v1: 49453bfabad4178a3a306cd92f3bb0c4
- create_checkout_intent_v1: 6e001f8454e41a2f4518d82373f366f4
- prepare_duitku_invoice_v1: e240ae8bb819b3b5c901577d92351a3f
- record_duitku_invoice_result_v1: 0e4233d5aa47446d922acb2f5d6f14c9
- settle_duitku_invoice_v1: ee72bb900decca577503cf614b190260
- guard_users_role: 421a58545adad2f5d801bd83e9ecaf3f

Before drafting SQL, collect a complete scoped metadata baseline: columns/defaults, constraints, indexes, owners, relation and column ACLs, policies, trigger definitions, routine definitions/ACLs, and relevant enums/dependencies. The hashes above are observations, not a substitute for that baseline. No customer rows or secrets are needed. Preflight must stop on unexpected drift, including private-column grants. Metadata snapshots are not a full data backup.

## User-visible flow

The checkout shows the database quote before payment:

```text
Paket tujuan                     Rp500.000
Kredit paket lama yang tervalidasi −Rp300.000
Total yang dibayar                Rp200.000
Metode: Midtrans Snap — SANDBOX (uang uji coba)
[Bayar melalui Snap]
```

The receipt separates:
- payment: awaiting / received / requires investigation;
- materials: unavailable / available;
- class: not applicable / waiting for admin placement / active.

For a paid bundle awaiting placement: `Pembayaran diterima · materi tersedia · menunggu penempatan kelas`. Do not label all benefits active, show another pay button, or treat ordinary placement waiting as an unexplained payment failure. The buyer can revisit the same owned payment page and reconcile without a new dispatch.

## Canonical quote, ownership, and upgrade-credit rules

All amounts are positive safe-integer IDR; no float rounding. The database owns catalog prices and eligible credit. A client supplies program/tier/selected IDs, an idempotency key, and an expected quote digest—not an authoritative amount, buyer ID, credit, or entitlement list. Re-check the expected quote before a new attempt; price/source changes require showing a new quote, not charging silently. Existing-attempt recovery returns its original immutable amount/breakdown.

Coordinator proposals:
1. Reject an explicitly selected already-owned module rather than silently dropping it or charging twice. Include valid existing bundle-wide material ownership when checking module ownership. Do not block a bundle upgrade just because some individual modules are owned; those modules confer no automatic credit.
2. Reject same/lower package repurchase when valid same/higher package ownership already covers it. Do not reinterpret legacy `bootcamp` as a purchasable fourth package or downgrade higher rights.
3. Eligible credit requires a verified paid **bundle/package** provenance chain in the same buyer/program plus currently valid rights for the **current source package**. Earlier ancestors need intact financial provenance, not still-active original entitlements: normal expiry or documented supersession after a valid upgrade does not erase carried-forward value. A refund, financial/fraud revocation, or unresolved invalidation anywhere in that chain makes it ineligible for new credit until reviewed, even if the current grant remains active. Unknown revocation reasons fail closed. A mutable `paid` label, role, enrollment default, raw historical amount, individual modules, or zero-value/manual access grant is insufficient.
4. Credit basis is the proven package value carried by that chain, not merely its last net installment and not a sum of unrelated paid orders. Example: 300k package upgraded to 500k with a 200k payment has a 500k proven package basis for a later legitimate upgrade. Store gross target price, credit amount, net payable, pricing-rule version, source order/grant/settlement IDs, and parent-chain digest in the immutable scope snapshot.
5. Reserve one eligible source for one outstanding upgrade; enforce this across request keys and payment accounts/providers under the buyer lock. Consume it exactly once when the upgrade settles. Pending payment is not a second eligible source. Concurrent/replayed requests cannot double-spend credit. Release is allowed atomically before any invoice/dispatch authorization exists (cancellation must prevent subsequent preparation), or after independently verified closure of the **whole payable Snap session**, with authoritative no-payment evidence and an immutable closure receipt. An individual failed/denied Core transaction, local expiry, 404, elapsed deadline, or an operator's unsupported assertion is not closure. If whole-session closure cannot be proved with supported provider semantics, retain the reservation in review rather than allow another discounted charge. Operator recovery needs bound provider closure evidence, not a bypass flag.
6. Re-check eligibility and exact reservation ownership at settlement. If the current source has expired, financial provenance has been invalidated, or the reservation was released/reassigned/consumed elsewhere after dispatch, record the authoritative payment but withhold new rights into `needs_review`; never reclaim a released source, undo another valid upgrade, lose the payment record, forge a grant, or charge again automatically. This applies to late successful payment on an order locally/provider-marked cancelled: a versioned late-payment evidence path must durably record the money and outbox without double-spending credit. No automatic refund or free replacement is implied. Subsequent invalidation does not silently rewrite historical settlements or revoke unrelated existing rights; refund/chargeback resolution remains an audited follow-up.
7. Historical manual packages without sufficient immutable payment evidence need explicit admin verification before automatic credit. Preserve their existing access and show `Kredit upgrade memerlukan verifikasi admin`; do not silently charge full price or invent a migration backfill. Implement a narrow audited attestation only if the scoped historical evidence can support it; otherwise retain this honest review boundary.
8. A non-positive price difference is not sent to Midtrans as a zero/negative charge and does not mint a free package through the paid-settlement RPC. Return an explicit admin-review state. Free-upgrade policy is not presumed.

The quote, intent scope, binding, and settlement must all agree on these pricing fields. Changes must not change the v1 Duitku hash algorithm or reinterpret its historical receipts.

## Server/application boundaries

Thin authenticated Server Actions call server-only orchestration. Obtain fresh verified identity before any service client or privileged lookup. Canonical public.users role is authoritative; NULL buyer role is valid. Return only explicit safe buyer/admin DTOs; no complete private rows, server keys, signed provider payloads, other buyers' data, or contact/video fields.

Responsibility map:
- `src/lib/payments/midtrans.server.ts`: bounded low-level Sandbox Snap/status/signature transport, or a small compatibility facade over a focused adapter.
- New `midtrans-checkout-config.server.ts`, `midtrans-checkout-validation.server.ts`, `midtrans-checkout.server.ts`, `midtrans-fulfillment.server.ts`, and a pure DTO/types module: respectively configuration, strict envelopes/bindings, checkout/reads/reconciliation/cancellation, atomic-settlement bridge, and client-safe contracts.
- Marketing checkout actions/page and `MidtransPaymentPanel.tsx`: database quote and safe new/continue/reconcile states; callbacks only refresh/query server state.
- Midtrans webhook route: bounded body/signature check, canonical lookup, authoritative inquiry, durable settlement, meaningful retry response.
- Buyer payment page and `checkout-routing.ts`: route by actual provider/method, not merely “canonical means Duitku.”
- Narrow admin marketing payment read/actions/orders page: safe current-state DTO, reconciliation, and **separate** explicit bundle placement; no manual “mark Midtrans paid” control.
- `marketing-learning.server.ts` and buyer library: authorize exact module or explicit bundle-material grant; no paid-label fallback for a canonical modular purchase.

No broad rewrite of access-tier helpers, Duitku orchestration, or legacy confirmation handlers.

## Database contract direction

Use an incremental, unapplied draft patch with strict baseline preflight and a read-only postcondition collector. The patch may introduce contract v2 for Midtrans/pricing while retaining v1 unchanged for Duitku. Widen only provider/method/version constraints and shared guards that genuinely require version-aware validation; preserve their existing deny-by-default invariants. Do not use Duitku account/channel aliases or put a Snap token into provider_reference.

Expected new public interfaces (exact typed receipt schema to be fixed in the implementation plan before coding):
- authenticated `quote_midtrans_checkout_v2(program, kind, tier, module_ids)` and `create_midtrans_checkout_intent_v2(program, kind, tier, module_ids, request_key, gateway_account_id, expected_quote_hash)`; buyer derived from auth.uid().
- service-only `prepare_midtrans_invoice_v2(order_id, merchant_order_id, gateway_account_id, expires_at)`, private binding/result/status-observation and atomic settlement routines.
- owner/admin safe payment reads; canonical-admin-only `admin_place_checkout_bundle_v2(order_id, batch_id, expected_scope_hash)`.
- private, immutable pricing/credit evidence and durable source reservation/consumption; private Snap instructions with minimal owner delivery; additive audited placement/lifecycle receipts.

Preserve buyer → order → intent → invoice locking order, immutable binding, mutually checked order/intent IDs, one provider attempt per order, durable request-key aliases, and scope validation on every privileged boundary. New-attempt readiness/activation must be enforced inside database creation/preparation, not only the UI. Existing dispatched attempts remain reconcilable when new-attempt activation expires.

No authenticated/service direct writes to private ledger, evidence, or grant tables. SECURITY DEFINER routines use empty search_path, explicit effective-role/auth checks, postgres ownership, and explicit EXECUTE ACLs; they are not public backdoors. SQL settlement atomically writes payment provenance, exact grants, event, and durable outbox. Malformed/contradictory receipts fail closed, without JavaScript repair writes.

## Snap dispatch and authoritative status

Only an exact valid `created_now=true` preparation receipt authorizes one Snap request. Persist an attempt before network dispatch. A timeout, lost acknowledgement, malformed successful response, or failure to persist its result leaves an UNKNOWN/reviewable attempt; never issue a replacement or redispatch automatically. A Get Status 404 is not proof that a Snap session was never created. Some lost-token cases may require operator recovery; do not promise automatic recovery the provider cannot support.

Keep `provider=midtrans`, `environment=sandbox`, and checkout mode `SNAP` truthful and immutable. Require explicit account identity/configuration, with keys read server-side only. A Midtrans merchant ID/configuration field may need local operator setup; never request or print credentials in chat. Refuse production flags/endpoints in this work.

Use exact trusted Sandbox endpoints and script origin, bounded transport/body/timeout, no redirects to arbitrary hosts, no URL credentials, and validated token/redirect correspondence. Token and redirect are payment instructions, never transaction IDs.

Signature verification is an entry check: the signature covers order_id + status_code + gross_amount + server key, not every fulfillment-relevant callback field. Resolve the stored invoice/configuration and make an authenticated provider status inquiry. Validate stored merchant order, exact IDR amount, currency semantics, account/environment, transaction identity, and documented transaction/fraud status. Bind an actual successful payment transaction ID at authoritative settlement. Where a payment method requires transaction-ID inquiry, any callback candidate remains untrusted until the authenticated response independently matches the canonical order/account/amount; do not fetch arbitrary URLs or authorize from the candidate alone.

Do not infer paid from HTTP 200, callback `status_code=200`, client onSuccess, capture without the documented accepted fraud result, or a signed callback's unbound status. Denial, expiry, cancellation, refund, fraud challenge, missing/contradictory fields, and out-of-order notifications need documented explicit handling. Unknown data is not paid.

Acknowledge completed durable processing/replay honestly. Recoverable inquiry/settlement errors return 503 for provider retry; do not catch and return success after losing a payment. The provider retries only a bounded number of times, so buyer/admin reconciliation is also required. Budget webhook work to respond ideally within 5 seconds and before the documented 15-second provider timeout. External provider JSON tolerates unknown additional fields, while required values remain validated; internal canonical receipts stay versioned and strict. Cancellation is status-aware provider reconciliation, not overwriting notes/token or treating local cancellation as provider cancellation. A paid/cancel race must preserve verified payment and avoid a second charge.

Official documentation downloaded by the coordinator (HTTP 200, retrieval/hash manifest in task preflight directory): Get Transaction Status, HTTPS Notifications, Snap integration. This is documentation evidence, not a provider transaction. The coordinator's `preflight/official-contract-notes.md` records established 404, signature, retry, out-of-order, extensible-body, and IDR facts. The Core API documents gross_amount as IDR: an omitted currency may be accepted only for that explicit bound IDR contract; any present non-IDR currency is rejected. A present merchant_id must match the configured identity; an omitted field still requires binding to the exact trusted authenticated server configuration/account, never callback identity. Documented absent fraud_status is allowed for non-card settlement; capture requires an accepted fraud result, and any present denial/challenge/unknown result cannot fulfill. Before freezing adapter tests, finish checking transaction identity across Snap attempts, payment-type-specific DANA inquiry, whole-session expiry/cancellation semantics, and credential-identity/rotation handling. Do not invent permissive defaults.

## Exact fulfillment and later placement

Modular settlement creates grants only for the immutable purchased modules. No program-wide video_access, enrollment, batch selection, or role promotion.

Bundle settlement authorizes bundle-wide **materials** from explicit paid canonical bundle evidence immediately, independently of batch placement. Prefer using the existing bundle-grant authority with a versioned material state and updating the server authorization resolver, avoiding any weakening of the legacy canonical-video guard solely for convenience. Preserve existing independent/higher/legacy rights and provenance; never overwrite another order's grant to manufacture ownership.

Live class/BNSP privileges require an explicit valid mapped LMS batch, selected by a fresh canonical admin. The placement RPC revalidates the marketing→LMS program mapping, buyer, source payment/benefits, batch availability, exact expert/complete tier, and concurrency. Never pick the first batch, inherit default bootcamp, reparent a prior enrollment, or downgrade higher tiers. Reuse/upgrade a compatible existing enrollment only with explicit immutable placement authorization, preserving its original provenance and adding the new audit link. An admin may promote a NULL buyer to siswa **only as part of successful explicit batch placement**, not from a webhook or service-key shortcut; preserve admin/mentor/higher independent roles.

Historical settlement events and initial fulfillment evidence remain immutable. Placement adds a new activation receipt/event; current-state reads derive the combined lifecycle. If a materialized order state advances after placement, a version-aware guard must require that immutable activation proof—never rewrite the original settlement result. All new entitlement guard exceptions must be relationally proven, narrow, effective-role tested, and impossible through client-controlled settings or broad service DML.

## Acceptance and evidence gates

1. Observed RED → GREEN for unsafe callback tampering, direct-order bypass, wrong amount/account/environment/order/transaction, malformed receipt, price/credit substitution, duplicate dispatch, modular-wide video/role promotion, and false bundle-active UI.
2. Focused adapter/orchestrator/UI tests: bounded I/O, exact integer decimal parsing, strict DTOs, Sandbox URL/token/config readiness, UNKNOWN recovery/no redispatch, status/fraud matrix, cancellation races, ownership/routing, upgrade chain/reservation, and retained Duitku regressions.
3. Actual isolated PostgreSQL tests on a freshly created, uniquely named dummy database in an already approved local isolated PG17 container (or separately approved alternative). No production credentials/data copied; no reset of other databases. Pin container identity/isolation and exact database; missing/remote/inherited targets fail closed. Run effective roles, RLS/FORCE/ACL and private-column checks, direct-write denials, real two-session duplicate/credit/placement/cancellation races, replay, and rollback/outbox failpoints. Default Node tests never create/reset a database.
4. Coordinator scoped diff review against captured dirty working-file snapshots, fresh independent subagent review through the user-selected combo plus OpenAI coordinator review, targeted regressions, and Windows-native typecheck. Full-suite historical failures remain distinguished from new regressions; no fabricated global-green/build/browser claim.
5. Only after code/SQL review: separately scoped production migration approval and operator configuration/activation. Activation evidence separates mock/source, SQL-engine, authenticated browser, and genuine provider Sandbox acceptance. No false evidence placeholders or unconditional checkout enablement. A controlled Sandbox acceptance path must have explicit scope/operator permission and must not relax normal database activation guards.
6. Verify actual Sandbox transaction lifecycle for modular and both bundles, positive upgrade difference, duplicate/replayed callbacks and buyer revisits; then verify explicit admin placement and exact learner access. Until this and frontend deployment are done, report those limits rather than declaring production-ready.

## Builder check and approval boundary

Fresh OpenAI reviewer report: `.superpowers/sdd/2026-11-13-midtrans-gateway/preflight/design-builder-check.md`. Its two material questions were ancestral entitlement validity and reservation release/late payment. Coordinator proposals resolving both are explicitly recorded in upgrade rules 3, 5, and 6; they are not attributed to a user decision. No implementation or tests were performed by the reviewer.

User approved this document by selecting `Sesuai, lanjut implementasi` in the design question. That covers the product design and listed coordinator proposals, not production migration, provider operations, real-money activation, or deployment. Proceed with the implementation plan and bounded coder tasks using the user-selected `nine-router/subagent` override and preserved working-file baselines.

## Deliverables and present status

Deliver reviewed source/tests, incremental draft SQL/collector/guarded local runner, design/plan/ledger, observed test artifacts, and a Sandbox operator/readiness runbook. Preserve before snapshots and the two applied migrations. No implementation, migration, provider transaction, or deployment is claimed by this document.
