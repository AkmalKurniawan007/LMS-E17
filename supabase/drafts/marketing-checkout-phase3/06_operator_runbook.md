# Task2 checkout DB source package — operator handoff

**Prospective SOURCE ONLY. No apply/activation approval is conveyed.**

- Target observed catalog: project `qkvjkcakxwiwmevgrgku`, PostgreSQL 17.6 (`170006`).
- SQL engine / effective-role / RLS / concurrency / rollback / restore acceptance: **NOT RUN**.
- Browser/provider/private receipt acceptance: **NOT RUN**. Gateway activation: **NOT DONE**.
- No provider or notification call exists in this SQL package or offline tests.
- New bundle payments are durably `needs_review` with **no new video/enrollment grant** until explicit Task4 benefit authorization exists. Canonical-linked legacy entitlement writes are deliberately denied.
- New manual intent/payment confirmation is **unsupported** pending trusted account/approval work in Tasks3/4. Existing unrelated manual/legacy rows and NULL buyer roles are not converted/backfilled.

## Inventory and catalog binding

`00_baseline_provenance.json` and exact collectors `01_*`, `02_*` contain 11 legacy relation observations and all six security sections. `validate_provenance.cjs` hashes actual content, not declared checksums; it requires no ignored `.superpowers` artifacts. Metadata MD5 is solely a drift fingerprint, **not** payment cryptography. Duitku HMAC-SHA256 runtime is unchanged.

`00_supplemental_intent_keys.json` separately records catalog absence for the added private alias-key relation. It does not rewrite the original ten-name observation. Eleven new tables are installed, including `checkout_intent_keys`.

`03_preflight.sql` rejects wrong version/deparse context, relation/function/ACL/schema/role/membership/default-ACL/extension drift, partial new objects, helper overloads and canonical columns. Expected snapshots must be recaptured/reviewed if any drift occurs; never skip a gate, make a NULL comparison permissive or reuse another project's metadata.

`04_foundation.sql` creates immutable snapshots, private money/grant authority, safe-column lesson reads and canonical legacy guards. `05_canonical_rpc.sql` provides four entry points and four private helpers. `07_postconditions.sql` checks exact signatures, owner/search_path, effective EXECUTE/table/video-column permissions, RLS/force flags, enabled trigger attachments/event bits and core constraints. These checks are prospective, not evidence they have run.

All forward creation is new-only, owner `postgres`, without IF NOT EXISTS/CREATE OR REPLACE masking. No role upgrades, arbitrary batch assignment, enrollments.tier or users.updated_at assumptions. Legacy program_id TEXT is preserved; canonical UUID scope is separately bound.

## Transaction and replay protocol

Every public RPC first serializes on its immutable buyer's `public.users` row (`FOR UPDATE`). This protects absent keys as well as same-basket alias races. It then uses order -> intent -> invoice locking. Helper EXECUTE is private; buyers never choose another buyer ID. Session authority comes from protected PostgreSQL role plus EXECUTE ACL, not a forged JWT role/custom GUC.

Creation validates selected IDs/key/account/channel before replay. Same key or a different key for the same active basket reuses the original immutable scope; every alias key remains durably bound. Mutable catalog/account activity is consulted only for a genuinely new request. Full hash uses canonical JSONB including buyer/program/kind/tier, labels, per-item identity/title/price, account UUID/merchant/environment/allowlist/channel/total/currency. Prepare and settle recompute it from persisted rows, not two equal hash strings.

Prepare stores exactly one immutable attempt and stable settlement/outbox UUIDs before provider dispatch. `created_now=true` is returned ONLY on acknowledged fresh preparation. A repeat, UNKNOWN or lost acknowledgment returns `created_now=false`/an explicit conflict and must reconcile the same attempt—**never redispatch automatically**. Even a crash before actual provider invocation may require reconciliation/operator review; no claim of exactly-once provider calls.

Settlement validates literal00 and every binding on every replay, conditionally binds a NULL reference to the verified service receipt, records payment processing provenance, repairs its exact lifetime modular grants and missing event/outbox with stable IDs, verifies all records, then mirrors order status. Payment/grants/event/outbox/order commit together or SQL errors roll back; no exception catch that claims a failed grant succeeded. Missing/inactive/expired own-sale grants are repairable; contradictory immutable provenance rejects with no success acknowledgment. Explicit operator revocation workflows are not represented by arbitrary flag edits and need Task4 reviewed support.

`payment_recorded_at` is processing time, NOT an invented provider-paid time (`paid_at` remains unused). Expired/cancelled/review/bundle payments retain truthful recorded-payment/needs_review state on replay. Existing sent outbox delivery fields are not reset. The outbox is an in_app intent addressed to buyer UUID, **not delivered**; stable local dedupe is not exactly-once external sending.

## Task3 caller interfaces (not integrated in runtime)

- `create_checkout_intent_v1(uuid,text,text,uuid[],text,text,text,uuid)`: authenticated session; program/kind/tier/modules/method/channel/request-key/**explicit** gateway-account ID. Only Duitku currently supported. Returns original intent/order/items/amount/scope on replay.
- `prepare_duitku_invoice_v1(uuid,text,text,uuid,timestamptz)`: service-only; exact order/merchant-order/channel/account/explicit expiry (new attempt >now and <=24h). Returns invoice row + immutable `binding` JSONB + `created_now`. Retry must reuse original expiry/merchant ID. The application must align expiry with verified provider configuration; SQL does not invent callback/return URLs or sandbox settings.
- `record_duitku_invoice_result_v1(uuid,jsonb,text,text,jsonb)`: service-only invoice ID, exact prepare `binding`, verified reference or NULL for UNKNOWN, state pending|unknown|failed|needs_review, bounded `{payment_url?,va_number?,qr_string?}`. Pending success needs verified reference. Terminal results are preserved. SQL binding checks do not replace adapter receipt/URL/channel verification; Task3 must validate actual provider response before persisting/serving instructions.
- `settle_duitku_invoice_v1(uuid,uuid,text,text,bigint,text,text,text,text,text)`: exact Task1 named params, positive JS-safe IDR integer and literal status00. Task1 verifies HMAC + authoritative provider status; SQL revalidates persisted scope and returns its strict v1 receipt. No generic authenticated grant API or paid-flag shortcut.

The existing legacy modular create/confirm RPC callers are NOT made operational by an alias. Task3 must explicitly migrate callers/readiness/reconciliation/cancellation; Task4 must supply exact manual/bundle access/benefit authorization, proof lifecycle and provider worker. No TS runtime file changed here.

## Isolated rehearsal, entirely separate from source tests

Operator must provision a **disposable, rowless schema-only clone** with the captured PG17.6/Supabase roles/helpers/policies, verify the baseline and archive its schema/catalog. Do not synthesize weaker helpers or skip exact preflight to make fixtures pass. Source here does not provide a substitute for the actual approved helper bodies. No production/customer/Auth rows are used in fixtures.

Only after separate engine authorization, run `fixtures/run-isolated.cjs` with ALL explicit arguments: `--approved-isolated-run --host 127.0.0.1 --port <isolated-port> --database checkout_task2_synthetic --user postgres`. There is no implicit DSN, environment discovery or connection in source tests. The runner rejects missing/wrong target inputs before spawning psql; SQL also asserts current_database. Local host/name/opt-in fences prevent common accidents, not cryptographic server identity attestation—operator must attest the actual isolated connection separately.

Single-session fixtures use exact synthetic UUIDs and ASSERTs for NULL buyer, private URL/ACL, duplicate selection, forged role, changed-catalog idempotency/alias binding, UNKNOWN/no redispatch, wrong result scope, injected grant failure rollback, NULL reference settlement, non00 paid replay, exact grant/event/outbox repair and rollback cleanup. Additional edge/role/shadow/restore coverage must be completed and receipts reviewed before acceptance; source assertions do not certify it.

`--with-concurrency` additionally runs three real two-connection cases: intent, preparation, settlement. A emits an IPC barrier while its transaction holds the buyer lock; B must hit lock_timeout, then retries after A commits. Final SQL ASSERTs require one intent/order/invoice/grant/event/outbox and two bound request keys. No timing sleeps or JS database simulation. This opt-in mode commits synthetic ledger rows; **restore/destroy the disposable DB** before rerunning. Do not delete money history for cleanup. None of these engine scenarios has run in this task.

## Future operator application (NOT authorized now)

1. Obtain reviewed source + isolated acceptance + private browser/provider receipts + operator activation approval. Capture schema-only backup and tested restore receipt; stop other DDL writers for the maintenance window.
2. Independently attest actual project/connection/role. `app.target_project_ref='qkvjkcakxwiwmevgrgku'` is an **advisory** operator assertion, not server identity.
3. Use `apply.sql` with explicit psql variable `checkout_task2_operator_authorized=true`, no implicit connection. It uses ON_ERROR_STOP, maintenance locks and ONE transaction: preflight -> foundation -> RPC -> postconditions -> commit. Any failure aborts all DDL. Never apply files separately to work around a gate.
4. Operator-provision account metadata only after separate authorization. Account default `is_active = false`, allowlist empty; do not use broad invented channels, store API keys in SQL or silently choose a first account. Later activation must agree with real server config and provider evidence.

## Rollback / restore / forward-fix

- Failed application transaction: ROLLBACK; verify no partial objects and exact baseline manifests again.
- **EMPTY-ledger** reversal only: `08_empty_teardown.sql` requires owner + explicit operator approval, refuses ANY new table/canonical-order row, drops only exact new footprint with RESTRICT, then runs original baseline preflight as restore comparison. NOT RUN here.
- ANY intent/payment/grant/event/outbox/history: **forward-fix**, never DROP CASCADE or destructive teardown. Preserve immutable invoice/payment identities and reviewed audit trail; stop new dispatch and reconcile uncertain attempts first. Restore only from operator-approved schema/data backup into an isolated target, compare ledger counts/IDs/scope hashes/ACLs, test replay and failpoint rollback, obtain a restore receipt before any production cutover.

Known legacy activation dependencies remain: broadly writable payment_accounts, legacy curriculum.video_url exposure, and historical LMS access policies must be reconciled with reviewed operator ACL/RLS gates. This narrowly guards NEW canonical paths; it does not assert a repeat full account/auth/security audit or rewrite unrelated historical rights.
