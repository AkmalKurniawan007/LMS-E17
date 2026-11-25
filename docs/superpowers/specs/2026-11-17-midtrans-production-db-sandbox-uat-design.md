# Controlled Midtrans Sandbox UAT on the existing production database

Status: DESIGN v3 APPROVED FOR OFFLINE PREPARATION ONLY — user selected approve_uat_design_v3_offline_preparation_only after reading the scope/risks. Approval covers planning and fake-only operator implementation/tests/review; actual execution is NOT approved. Independent rereview2 supports conditional design approval; Main corrected its two minor wording findings. Genuine operational prerequisites are not passes. No activation or financial operation authorized by this document. The exact user-approved draft remains preserved under design-review3-candidate/hash; this header records the later approval, not a new execution grant.

## Intent and approved inputs

Finish genuine Midtrans payment verification without mistaking source/unit tests or Dashboard sample callbacks for a successful purchase. User selected the existing production database for a bounded Sandbox trial, a dedicated existing test buyer, and a NEW OutSystems Developer / Expert (Mentoring Plus) purchase at canonical IDR899000. Staging was offered as the safer alternative and remains inaccessible on a fresh read-only probe. Buyer identifiers remain in Main's private operations receipt; no passwords, session tokens, keys or identifiers in public review material.

Read-only preflight2026-11-17T09:45:24.046562Z found exactly one designated buyer, roleNULL retained (valid buyer, not admin/mentor), one active selected program/price, and zero relevant active video rights, Expert-or-higher enrollment, fulfilled bundle grant, paid/confirmed bundle order or prior package evidence. Actual buyer-browser authentication remains unverified.

## Approaches

1. **Isolated staging:** preferred for avoiding production audit/reporting effects, but currently inaccessible and needs separate setup/credentials/schema/test-account approvals. User did not select this approach.
2. **Existing production database, private-app controlled Sandbox trial:** selected. Faster because schema, runtime/account/profile and designated buyer exist. Account activation is NOT scoped to a buyer/program; trial records persist and may affect production reporting/outbox. Selecting this approach does not waive the constraints or approve execution.
3. An unconditional200/sample-ID exemption, fabricated invoice/paid receipt, direct entitlement insert, JWT impersonation or weakened guard is rejected, not a testing alternative.

## Scope and limits

- ONE designated buyer, ONE new Expert purchase, selected program, bundle kind, no modules, canonical amount899000, credit0. Fresh quote must independently agree; never force a client amount or change catalog prices.
- At most ONE new canonical order, ONE invoice and ONE permitted Snap create dispatch with the same persisted request key. On ambiguous create/result or any mismatch, stop and reconcile that same attempt; no redispatch, replacement order, sessionStorage clearing or second invoice to get a green result.
- One genuine Sandbox simulator payment, not a real bank/card payment. Prefer BCA virtual-account simulator if the returned Snap offers it; use only the actual documented Sandbox simulator. Do not invent card/OTP data or switch methods after an ambiguous payable attempt.
- Observe the normal webhook plus at most one deliberate buyer status reconciliation if necessary. Normal provider retries may occur; no manual signed-payload replay or new charge. Refund, cancellation/expiry lifecycle experiments, upgrade-credit/race tests, Complete/Junior purchases and admin cohort placement are outside this trial.
- No source/application behavior change is presumed. Any discovered bug or required isolation change must be separately briefed, implemented with tests and reviewed; never patch around it during live execution.

## Explicit safety boundary before activation

Existing source enforces account-wide readiness using `checkout_gateway_accounts.is_active` and the newest immutable `checkout_midtrans_activation_v2` row, not a per-buyer allowlist. Public authenticated RPCs can quote and create canonical intents when activation permits; invoice preparation and provider dispatch require the privileged application path. A loopback-only UI is NOT proof that every production-facing application/worker is isolated.

### I1 — Combined existing-control admission, including order creation

The criterion covers ordinary-customer direct RPC intent/order creation AND payment dispatch, preserving the complete one-buyer/one-program/one-order bound. This is controlled operational containment under trusted-host/exclusive-operator assumptions, NOT a database-enforced buyer allowlist. A hidden UUID alone is not authorization.

Genuine evidence, with limits:
- User confirmed the current Midtrans code is local only, never publicly deployed. This is user/operator attestation, not an independent audit of every hosted service.
- Native metadata: account RLS/FORCE RLS enabled; sole authenticated SELECT policy is admin-only app_is_admin(), whose actual definition uses authoritative public.users role. Authenticated is not superuser/BYPASSRLS; the designated NULL-role buyer is not admin. Activation has no customer policies. Table-level SELECT did not mean ordinary-buyer row access.
- Actual legacy readiness is service-only and filters provider=duitku; it is not a Midtrans discovery endpoint. Inspected quote/current-payment result shapes do not return accountId/configIdentity. Intent creation requires an explicit nonnull account UUID, with no default-account lookup; authenticated intent EXECUTE remains consequential if that identifier is disclosed.
- Main's safe audit found zero bound account-UUID literals in all296 pinned app/public/message/root-config manifest files, with source bytes matching the runtime manifest. Four student assets and repository env files were never read. This is not a runtime-response/log/other-repository/deployed-artifact audit.

Before activation, revalidate these facts, check relevant accessible response/log surfaces without exposing identifiers, confirm no other public broker has the genuine binding, and record any known identifier exposure. Only the owned loopback app may serve this trial; public tunnel stays notification-only and strips Server Action/auth/cookie headers. Trusted admins/operators must not publish identifiers or run parallel trials. Ordinary customers must have neither an account-discovery route nor public privileged broker. Independent review must accept the combined evidence, not merely the UUID's secrecy.

Any credible disclosure, public broker, conflicting actor, unexpected Midtrans intent/order, or inability to support the complete one-order boundary means HOLD/disable new attempts and return for separately approved isolation/staging work. Do not redefine the cap as only Main's writes, add a SQL guard automatically, revoke customer privileges, or claim hard isolation. No additional DDL is presumed necessary or authorized.

### I2 — Concrete first-admission contract

Original spec line144 permits scoped controlled acceptance without relaxing normal SQL guards. The first immutable record admits only these genuine PRE-ACCEPTANCE facts, independently reviewed and explicitly approved for this limited trial. Nonempty strings alone are insufficient; write no evidence fields until their facts/receipts exist. No DUMMY, fabricated PASS or pending placeholder replaces evidence.

| Field | Required before native enable | Explicit limitation |
|---|---|---|
| operator_evidence | Approved revised design AND later exact execution receipt; private buyer binding, SKU899000/credit0,15-minute window, one-order/create cap, retained-data/report consent, containment assumptions, recovery owner and shutdown obligations | Not general release/live-money approval; choices/fallback approval are not mutation permission |
| engine_evidence | Accepted scoped source/SQL proofs with enumerated debt; fresh source/hash/native readonly state/ACL/guard checks; reviewed fake-only operator enable/disable/unknown tests; private genuine native-executor capability proof | Not whole-app green or real provider success |
| browser_evidence | Genuine user-operated designated-buyer login in private app; account identity checked against agreed private identifier; server-authenticated exact SKU899000/credit0 quote and consent BEFORE purchase; manual-observation limits recorded | Not completed purchase, Snap/client compatibility, or independently inspected session/token |
| provider_evidence | User-confirmed genuine Sandbox Dashboard/configuration and private merchant/account binding/provenance checks; supplied private credentials, fixed Sandbox URLs/false flags; the actual one bounded Basic-auth-sent API404 response (providerAuthenticated:false, NOT proven API authorization) and callback transport observations; fresh HTTPS/TLS1.2 and Dashboard Save | Not complete ownership/permissions, exact old503exception/full signature proof, successful Snap create, payment or durable200 |

Reviewer and user must explicitly accept this limited noncircular mapping. First401/403 or mismatch stops, never key regeneration/create retry. Posttrial results are separate immutable evidence; failure/unknown does not retroactively turn authorization into PASS. If genuine limited admission cannot meet the unchanged gate, HOLD and resolve the conflict, never weaken schema/string checks or guards.

## Ordered stages

### A — Nonfinancial readiness, no activation

1. Verify protected source/candidate hashes and current financial gate counts. Preserve prior migration/transfer/account/binding; never replay them.
2. User genuinely logs into the private E17Course app as the designated buyer. Main does not read cookies/auth stores or impersonate auth.uid/JWT/role. Verify displayed account and readonly quote for the exact SKU, amount899000, credit0 and current quote consent. Do not click purchase yet.
3. Confirm actual backend service lookup/required RPC permissions, catalog stability, absent prior ownership/attempts and private app surface. Current one-GET SDK check establishes only an absent-invoice read, not every RPC/ACL.
4. Inspect reporting/outbox effects. Sandbox-paid test records may appear as sales in production reports if existing queries do not exclude the environment. Normal notifications/outbox for the dedicated test buyer may be generated; do not claim all integrations are disabled merely because the local runtime has a minimal environment. Any risk of messages/rights for other users blocks the trial.
5. Prepare and independently review fake-only-tested guarded activation/deactivation operator material, exact allowed effects and source/approval bindings. Main alone loads actual secrets and binds native operations. No implementation approval implies actual dispatch approval.
6. AFTER design approval, offline implementation/review and genuine preflight including stageB's fresh callback/Save, collect complete admission facts and exact native artifacts. Present exact effects and one-attempt/provider/retained-data consequences, then obtain separate explicit execution approval BEFORE stageC. This is not a requirement to implement operators before approving the design.

### B — Fresh callback window

The old temporary URL was planned to expire2026-11-17T09:54:24.049Z (16:54 WIB). Never rush a financial attempt before expiry or assume that URL remains live. Once other preflight is ready and the nonfinancial tunnel work is authorized, Main provisions a fresh owned notification-only tunnel if needed, before seeking exact activation/financial approval; it forwards only exact POST `/api/webhooks/midtrans` via loopback8788, never the full app3100. Recheck bounded actual HTTPS/forcedTLS1.2 behavior, get user Sandbox Dashboard Save confirmation, and preserve the prior URL privately for rollback.

Require at least105minutes known callback lifetime when enabling the15-minute new-attempt window, and at least90minutes at the monitored checkout-submit/dispatch decision. Once the actual invoice exists, verify callback cutoff minus stored invoice expiry is at least30minutes BEFORE simulator action. These are operational checks, not a claim the existing adapter enforces tunnel lifetime. Preserve accepted approximately1hour Snap expiry. Margin is not provider-closure/retry-completion proof. On timing/readiness failure, withhold simulator action, disable new attempts and hand off the existing attempt; never replace the invoice.

Before initial dispatch, name the user/operator responsible for the one existing attempt and its private identifiers/state. Genuine owner read/reconciliation must be available, with static/engine proof it survives new-attempt expiry; verify actual same-invoice read after shutdown when the invoice exists. Keep private backend available for handoff. Normal trial allows at most one deliberate buyer reconciliation. If still unknown, further bound inquiry/reconciliation requires separate explicit approval; record that pending permission rather than imply unlimited recovery. Owner must acknowledge the unresolved/payable possibility and no-second-charge rule before temporary callback cutoff/handoff. A replacement URL is not assumed to redirect old scheduled retries. If no viable recovery owner/path is available up front, HOLD initial dispatch.

### C — Native activation and single checkout

Proposed native configuration effects, subject to reviewed exact payload/executor proof and explicit approval:
- Activate ONLY the already-created genuine Sandbox/SNAP Midtrans account (one row, guarded original inactive state/binding).
- Append ONE genuine enabled `checkout_midtrans_activation_v2` authorization bound to the unchanged financial configIdentity, merchant/account and truthful evidence. Proposal: new-attempt approval expires no later than15minutes after activation; no automatic extension.
- Leave `checkout_gateway_activation`, all Duitku/manual-transfer settings and existing identities unchanged. No DDL, grants/RLS/trigger/role edits or production provider mode.

Main uses only the pinned native database connection/authorized executor, checked source and private scope/approval receipts, durable pre-dispatch intent and separate reconciliation. A failed/unknown write is reconciled, never blindly replayed. Configuration identity/private credential material must never appear in public logs, reviewer documents or chat. Native metadata stays read-only; no genericHTTP substitute for native mutations.

After observed activation, user performs exactly one ordinary authenticated checkout in the private app. Server canonical quote, scope, invoice and `created_now` guards own authority. Snap create must use the existing bounded adapter and physical Sandbox endpoints. Unexpected401/403, merchant/account/amount/currency mismatch, unknown outcome or partial persistence stops the trial. Do not regenerate keys, retry create, fake provider evidence or mark paid manually.

### D — Verification and shutdown

Verify actual returned invoice/instructions, authenticated inquiry, amount/account/merchant/environment/transaction binding and durable settlement. A client redirect or Dashboard settlement sample is never authority.

Expected successful first Expert purchase: one durable payment/settlement/outbox/appropriate bundle evidence, gross899000/net899000/credit0, idempotent revisit/reconciliation without a second provider attempt, and current rights derived from canonical evidence. Class placement remains pending/separate; no admin placement or new live-class enrollment is authorized by this test. Record actual states rather than forcing expected labels.

Close new-attempt readiness promptly on success, failure or expiry. Proposed shutdown: append a disabled immutable activation receipt and restore ONLY the test Midtrans account to inactive, with exact before/after guards. Never update/delete the original activation or paid history. Expiry independently blocks new attempts if the operator session fails, but the planned explicit account deactivation is still required and must be reconciled.

Keep already-dispatched invoices reconcilable under immutable bindings after new-attempt expiry/deactivation, per the existing design. Do not claim a pending/unknown Snap is cancelled, refunded or unpayable just because activation/tunnel stopped. If ambiguity remains, disable new attempts, preserve identifiers privately and seek separately authorized bound inquiry/recovery; do not abandon a possibly payable invoice or create another charge.

Restore the user's prior Sandbox notification setting at the safe handoff agreed with the user, without losing notifications for any outstanding trial. Stop only owned tunnel/proxy processes when safe; preserve failed/runtime/evidence directories. No cleanup/reset of production records.

## Retained data and risks

Even Sandbox produces durable production intent/key/order/invoice/pricing/provider-status/result/settlement/bundle-material/package/lifecycle/outbox/audit rows as the path warrants. They are NOT deleted to clean reports. No real money under physical Sandbox boundaries, but test-buyer rights and production totals can change.

Concrete current-source consequence: admin/marketing/actions.ts getOrderStats counts by status and sums confirmed/paid amounts without provider/environment filtering. A visible successful paid trial therefore contributes ONE paid order and IDR899000 revenue under that query. Deployed-version behavior/effective row visibility are not independently verified. Exact execution approval must explicitly accept this retained consequence. No report patch/order erasure is in scope.

Settlement inserts an in_app notification_outbox row for the bound buyer. Order/class states depend on actual fulfillment: paid/awaiting_placement on successful fulfilled bundle, needs_review otherwise. No admin placement is authorized. Native metadata found no noninternal outbox trigger and only canonical guards/updated_at on checkout_orders; searched app/script paths showed no outbox consumer. This does not prove external consumers/jobs absent. Before execution, inspect/obtain genuine owner confirmation of deployed consumers and recipients; unexpected other-user messages/rights block the trial. Durable outbox creation is not notification delivery. Existing SMTP fallback can log recipients: no raw recipient/payload logs and no all-integrations-disabled claim.

Protect other users' historical rows, roles, enrollments, ownership, payments and snapshots with scoped before/after checks. If concrete reporting pollution, downstream effects or combined operational-containment limits are unacceptable, choose staging/isolation rather than invent exceptions.

## Acceptance and exclusions

Success requires recorded genuine Sandbox provider instructions/payment, authenticated reconciliation, durable acknowledgement and correct selected-buyer evidence, plus observed new-attempt shutdown. Failure/unknown is an honest result, not a reason for another create. Do not claim merchant/client/signature ownership or full permissions from format checks/404/status correlation alone.

This one trial does NOT establish full release readiness: other tiers, upgrade differences, refund/expiry/cancel/late-payment/races, browser matrices, admin placement/learning acceptance, historical suite debt and generic7-binding/cache orchestration debt remain. No live-money activation or deployment is authorized.

## Review/approval checklist

- [x] Independent builder/safety review2 supports conditional design approval; no new critical/important design finding. Main corrected minor approval sequencing and fulfillment-dependent class-state wording against actual SQL. This is not operational acceptance.
- [x] DESIGN-level material findings resolved; user explicitly approved conditional DESIGN v3 for planning/fake-only operator implementation/tests/review. Future operational facts/operator artifacts must genuinely pass before separate exact execution approval. This checkbox is not native/financial authorization.
- [ ] Invoke writing-plans only AFTER user design approval. Explicit approve_openai_scoped_sandbox_uat_preparation permits temporary OpenAI subagents for this review and, after design approval, fake-only offline operator implementation/tests/review for thisONEUAT. Not core-payment changes, native execution, activation/financial operations, DDL or deploy approval; main/provider settings unchanged. Other substantive work defaults to coder/nine-router/pi unless separately authorized.
- [ ] Fresh exact execution approval after reviewed artifacts and prerequisites; no activation/financial dispatch before that gate.

## Addendum v4 — controlled second attempt (2026-11-19, user-approved direction `plan_a_inquiry_addendum_new_buyer`)

Trial 1 facts (genuine): enable COMMITTED 03:24:52Z, buyer order+invoice created 03:31Z, Snap create outcome `unknown` (no token/redirect persisted, cause unproven), activation expired 03:34Z, separately approved disable COMMITTED 03:59:30Z. One separately authorized bound status inquiry (07:33:05Z, no retry, no provider write) for the trial-1 merchant order returned Midtrans `status_code 404` (transaction does not exist); the 60-minute Snap expiry and invoice expiry (04:31Z) both elapsed. Trial-1 records stay as-is (no cancel, no repair, no deletion).

Second attempt rules (everything in v3 still applies unless changed here):
- Trial 2 is ONE new attempt with ONE NEW dedicated buyer account that has no prior Midtrans order/invoice/rights (fresh read-only check); the trial-1 buyer's pending order is left untouched. Same program/tier/amount/credit; same Sandbox account.
- The engine admission fact `NO_PRIOR_ATTEMPT` is only truthful when no prior attempt exists. For trial 2 it is replaced by `PRIOR_ATTEMPT_RECONCILED`, which may be asserted ONLY when every earlier attempt on this account has: (a) its activation closed by an own disabled head, (b) no Midtrans provider transaction per a bound inquiry, and (c) all its invoices expired. All other facts/limitations unchanged. Absence of rows is still never rollback proof; this fact relies on the bound inquiry, not on absence.
- Enable from the existing own disabled head (legacy/disabled-head path) under the same 15-minute window, ≥105-minute callback budget, separate exact execution approval and separately approved shutdown.
- Diagnostics: run the runtime with the reviewed sanitized `MIDTRANS_DIAG create <code>` persistence so a repeated failure yields a closed-set cause. No change to validation, timeouts or redirect acceptance in this attempt.
- If trial 2 again ends `unknown`, stop: disable, bound inquiry, and return for design/code review. No third attempt without a new decision.

## Addendum v5 — post-change regression attempt (2026-11-20, user request "coba checkout midtrans sandbox sekali lagi")

Context: trial 3 (2026-11-19) PAID end-to-end; afterwards Duitku was removed from the app (commit 236fc39). Trial 4 is
ONE regression attempt to confirm the Midtrans checkout still works after that change. All v3/v4 rules apply except:
- New dedicated buyer account with no prior orders/invoices/rights (fresh read-only check).
- `PRIOR_ATTEMPT_RECONCILED` (engine fact) is truthful for trial 4 only if EVERY earlier attempt on this account is
  closed by an own disabled head AND has a terminal reconciled outcome: either (a) bound inquiry provider 404 and all
  its invoices expired (trials 1–2), or (b) settled with durable 200 ACK, invoice paid/fulfilled and bundle evidence
  recorded (trial 3). No earlier invoice may be unexpired and unpaid.
- Same 15-minute enable window, ≥105-minute callback budget, separate exact execution approval, mandatory shutdown.
