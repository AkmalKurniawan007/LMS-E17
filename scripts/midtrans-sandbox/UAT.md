# UAT operator runbook — OFFLINE ONLY / NOT EXECUTION APPROVAL

Status: documentation for the fake-only offline operator. Writing, reading or running anything
in this repository does **not** authorize activation, checkout, payment or any other genuine
operation. This document contains no command that performs a native, database, provider,
tunnel, browser, deployment or financial action, and it deliberately names no credential,
merchant identifier, account identifier, buyer identifier or provider URL.

Companion artifacts: `uat-plan.cjs` (pure plan/authorization), `uat-runner.cjs` (offline
one-shot runner and checked private store), `uat-offline-cli.cjs` (`help`/`demo` only),
`tests/midtrans-uat-{plan,runner,offline}.test.cjs`.

## 0. What is actually proven right now

Fakes prove **only** that the offline mechanics are internally consistent: argument validation,
inertness on import/help/rejected arguments, one-shot durable slots, bounded fake-store
handling, bounded output. They prove **nothing** about genuine native actor capability, real
PostgreSQL state, effective RLS/ACL, provider authorization, purchase, payment, delivery or
reporting. Every statement below marked "later" is closed and requires a separate exact
execution approval.

## 1. Fake-only demonstration you may run offline

```sh
node scripts/midtrans-sandbox/uat-offline-cli.cjs help
E17_UAT_FAKE_TMP_ROOT=/home/akmal/.local/share/e17course/uat-fake-only/trial-b08a0e2a-8d4f-4d3d-8461-672df54b08ce \
  node scripts/midtrans-sandbox/uat-offline-cli.cjs demo
```

- The variable must hold exactly that pre-allocated `0700` scratch path. `demo` compares it to the
  built-in literal (`uat-offline-cli.cjs` `FAKE_ROOT`) and rejects anything else with a generic
  `OFFLINE_FAKE_ROOT_REJECTED`; it is not a general-purpose scratch argument, so pointing it at some
  other directory returns that rejection rather than running.
- `help`, import and every invalid/unknown/extra argument perform **zero** environment,
  filesystem, network or native work. `demo` validates its complete argument list first and
  only then reads the single explicitly supplied fake scratch variable.
- `demo` uses the accepted offline runner and its checked private store with built-in dummy
  scope, receipts, evidence and fake callbacks. Each isolated fake scenario gets a **new**
  `0700` child under that scratch, every file is retained, and no existing journal is reused
  or changed. Creating a new fake child is **not** a way to reset a genuine consumed attempt.
- Public output is a bounded JSON status with generic statuses and counters only: no
  identifier, hash, query, path, native text or fake sentinel. A fake native callback
  deliberately throws a visible sentinel to demonstrate that non-leakage.
- A `COMMITTED` demo status means a fake fixture matched. It is not approval, not a pass, and
  not evidence about production.

## 2. Preconditions that remain genuinely open (later, Main only)

None of these is satisfied by this repository, by a demo run or by any past observation.
Each needs fresh genuine evidence and its own review.

1. **Native actor and mutation descriptor.** A genuine native actor able to execute the exact
   reviewed `execute_sql` descriptor against the existing target
   `e17_production_<project>_migrations` connection. Any metadata/`database` features
   connection stays read-only; a metadata or SDK observation **never** establishes mutation
   authority or full provider ownership.
2. **Read-only capability proof.** Fresh proof of the read-only capability used for
   observation — genuine read capability, **not** role impersonation, not a service-role or
   generic-HTTP fallback, and not a claim derived from an SDK call.
3. **Unchanged source and before-state.** Reviewed source hashes, unchanged source/account
   identity, and the exact recorded before-state for the selected account and newest
   activation head. Any drift since review invalidates the proposal.
4. **Genuine buyer identity, quote and consent.** User-operated login as the designated buyer
   in the private app, account identity checked against the agreed private binding, and a
   server-authenticated canonical quote for exactly one Expert bundle at IDR899000 with
   credit 0, with explicit consent **before** purchase. Manual-observation limits recorded.
5. **Combined containment and runtime-response audit.** Re-checked combined containment,
   accessible response/log surfaces reviewed without exposing identifiers, no public broker,
   no conflicting actor, no parallel trial, no unexpected provider intent/order. Any credible
   disclosure or inability to hold the complete one-order boundary means HOLD.
6. **Real downstream consumers.** Reviewed downstream consumers (rights/bundle grants,
   notifications, outbox, reporting) and their retention semantics. A minimal local runtime
   environment does not mean all integrations are disabled.
7. **Fresh authorized tunnel / Dashboard Save / timing.** Newly authorized notification
   transport, Dashboard Save, and timing that satisfies the clocks in §3. The old public
   callback is dead; runtime liveness and Dashboard Saved state are not independently current.
8. **Recovery owner and path named up front.** The named owner must be reachable and able to
   read/reconcile the single existing attempt after shutdown, and must acknowledge the
   unresolved/payable possibility and the no-second-charge rule. No viable recovery owner or
   path means HOLD before initial dispatch.
9. **Reviewed private PRE_ACCEPTANCE receipts plus exact SQL and exact approval.** Each
   admission category carries its required facts and explicit limitations; non-empty strings
   are not evidence. The exact reviewed SQL, the exact scope, the pinned hashes and the exact
   later execution approval must all be presented together.

**Never replay:** the original migration, credential transfer, account creation or account
binding. Preserve all prior manifests, receipts, candidates and review debt.

## 3. Clocks and quantities (enforced before any dispatch)

- New-attempt authorization is valid for **at most 15 minutes**; there is no automatic
  extension and no re-enablement by expiry.
- Callback budget: **≥105 minutes** remaining at enable, **≥90 minutes** at monitored submit.
- Simulator gate: **callback cutoff − invoice expiry ≥ 30 minutes**, with a known unexpired
  invoice. Establish the actual invoice-expiry margin **before** the simulator, not during.
- Exactly one attempt per phase slot: one enable, one separately authorized shutdown.
- Amount IDR899000, credit 0, bundle/expert, one dedicated buyer, one program.

## 4. Separate existing-attempt clocks and recovery (do not conflate)

These are deliberately distinct from §2/§3: the new-attempt window governs new readiness, the
attempt/invoice clocks govern recovery of the **already-existing** attempt.

- **Invoice expiry vs simulator.** The invoice can remain payable after the account is
  disabled and after the callback transport expires. Callback expiry or a disabled account
  does **not** cancel a possibly payable invoice.
- **Timeout, lost response or an absent row is not proof of rollback.** A durable attempt
  consumes its phase slot; there is **no** automatic replay, even after a negative
  reconciliation. Missing rows alone stay INDETERMINATE.
- **Limited normal reconciliation.** At most one deliberate buyer status reconciliation is in
  scope; normal provider retries may also occur. Any **additional** inquiry or reconciliation
  beyond that requires its own explicit permission recorded in advance.
- **Unknown-write reconciliation first.** Resolve an unknown write by independent committed
  read-only observation **before** proposing any new write. A new write is never automatic.
- **Same-attempt shutdown, safely.** Shutdown is separately authorized and guarded to the same
  known state: append one disabled immutable activation receipt and restore the prior
  notification state (prior URL or prior absence) with exact before/after guards. Never
  update or delete the original activation or any paid history, and never treat shutdown as a
  new enablement permission.
- **Handoff.** Keep the private backend and the named owner available for handoff; a
  replacement callback URL is not assumed to redirect already-scheduled provider retries.
- **No repair, no cohort.** No manual "paid" marking, no manual rights/entitlement repair, no
  admin placement or cohort enrollment, and no claim that "all integrations are disabled".

## 5. Retained effects you must disclose before any approval (current source)

Applied only if a genuine paid Sandbox success becomes visible to current-source queries:

- The current admin/marketing statistics path counts by status and sums confirmed/paid amounts
  without provider/environment filtering. A visible successful paid trial therefore
  contributes **+1 paid** order and **IDR899000** revenue under that query.
- Sandbox still produces **persistent** production rows (intent/key/order/invoice/pricing/
  provider-status/result/settlement/bundle-material/package/lifecycle/audit and a possible
  in-app outbox row). These rows are retained; they are not deleted, patched or rebaselined to
  clean up reporting.
- The in-app outbox row is **not** proof of delivery, and its absence is not proof that no
  external consumer exists. Externally deployed behavior and effective row visibility are not
  independently verified.
- Acceptance tiers remain separate: source, configuration, schema, transport, provider and
  payment each have their own evidence. No tier implies another.

## 6. Accountability

- **Main only:** all genuine native/DB/provider/tunnel/browser execution, secret handling,
  exact execution approval, protected-hash and workbook verification, and any workflow
  transaction. This runbook grants nothing.
- **Offline worker:** fake-only fixtures, the offline runner/store, this CLI, tests and this
  documentation. No additional agent, no commit/push/reset/cleanup/install.
- Every requested change stays bounded; if a candidate native entrypoint or an application
  change turns out to be necessary, stop and brief that bounded follow-up rather than
  widening this scope.
