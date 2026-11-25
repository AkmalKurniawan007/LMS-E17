# Task 3.1 Checkout DB Source Package — Operator Supplement

**Prospective SOURCE ONLY. No apply/activation approval is conveyed.**

- Target observed catalog: project `qkvjkcakxwiwmevgrgku`, PostgreSQL 17.6 (`170006`).
- SQL engine / effective-role / RLS / concurrency / rollback / restore acceptance: **NOT RUN**.
- Browser/provider/private receipt acceptance: **NOT RUN**. Gateway activation: **NOT DONE**.
- No provider or notification call exists in this SQL package or offline tests.
- **Evidence Attestation Notice:** Owner evidence, operator evidence, engine evidence, browser evidence, and provider evidence strings stored in activation records are operator assertions, NOT cryptographic server or database attestations.

## Supplement Overview

This package supplements the immutable Task 2 foundation schema (`supabase/drafts/marketing-checkout-phase3/`) with:
1. `checkout_gateway_activation`: Private owner-only table storing durable operator approval records with strict finite expiry and partial uniqueness.
2. `get_checkout_gateway_readiness_v1()`: Service-only RPC evaluating complete canonical backend readiness (tables, RLS/force, direct mutations, function ACLs, safe video URL) and active approved gateway accounts.
3. `cancel_checkout_intent_v1(uuid, text)`: Authenticated buyer or canonical DB admin (`public.users.role = 'admin'`) RPC providing invoice-aware safe cancellation and replay.
4. `apply.sql`: Unified operator composition script applying both Task 2 foundation and Task 3 supplement in a single atomic transaction.
5. `02_postconditions.sql`: Formal postconditions verifying the presence, signatures, ACLs, and trigger attachments of all supplement objects.

## Security and Invariant Contracts

### 1. checkout_gateway_activation
- Owner: `postgres`.
- Fail-closed RLS: `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
- Permissions: Direct table permissions are `REVOKED` from `PUBLIC`, `anon`, `authenticated`, and `service_role`. Only the database owner (`postgres`) can access this table directly.
- Finite Expiry: `approval_expires_at` and `created_at` are strictly validated using `pg_catalog.isfinite`. Infinity timestamps are rejected.
- Single Active Approval: Partial UNIQUE index `idx_checkout_gateway_activation_single_enabled` enforces at most one enabled approval record per gateway account. Existing approvals must be explicitly revoked/disabled before enabling a new record.
- Immutability: Governed by `guard_checkout_gateway_activation_immutability()`. Deletions are forbidden. Mutations to `gateway_account_id`, `merchant_code`, `environment`, `allowed_channels`, `contract_version`, or evidence fields are forbidden. Expiry cannot be extended on an existing record.
- Non-duplicate Channels: `allowed_channels` array must contain unique known normalized VA/QRIS codes without duplicate entries.
- Default State: `enabled = false` by default. Table is completely empty on installation; no approval insertion scripts or seeds exist.

### 2. get_checkout_gateway_readiness_v1()
- Execution: `service_role` only. `REVOKE ALL` from `PUBLIC`, `anon`, `authenticated`.
- Definer: `SECURITY DEFINER SET search_path = ''`, owned by `postgres`.
- Complete Backend Validation: Verifies that:
  - All 12 canonical tables exist, have RLS enabled and forced, are owned by `postgres`, and have zero direct mutation privileges granted to `anon`, `authenticated`, or `service_role`.
  - `course_module_lessons.video_url` column SELECT is denied to `anon` and `authenticated`.
  - All 24 canonical procedures and helpers have exact signatures, single overload, owner `postgres`, empty `search_path`, and exact effective EXECUTE ACLs.
- Receipt:
  ```json
  {
    "contract_version": 1,
    "ready": boolean,
    "supported_order_kinds": ["modular"],
    "accounts": [
      {
        "gateway_account_id": "uuid",
        "merchant_code": "string",
        "environment": "sandbox" | "production",
        "allowed_channels": ["string"],
        "activation_id": "uuid",
        "approval_expires_at": "ISO-8601"
      }
    ]
  }
  ```
- Fails closed: If backend is incomplete, permissions leaked, or zero active approved accounts exist, returns `ready: false` and `accounts: []`.
- Evidence Privacy: `operator_evidence`, `engine_evidence`, `browser_evidence`, and `provider_evidence` are strictly NEVER included in the receipt.

### 3. cancel_checkout_intent_v1(p_order_id uuid, p_expected_scope_hash text)
- Execution: `authenticated` buyer or DB canonical admin (`public.users.role = 'admin'`). `REVOKE ALL` from `PUBLIC`, `anon`, and `service_role`. Zero service-role bypass; non-null `auth.uid()` required unconditionally.
- Definer: `SECURITY DEFINER SET search_path = ''`, owned by `postgres`.
- Lock Hierarchy: Serializes on the buyer's `public.users` row first (`public.lock_checkout_buyer_v1`), then locks `checkout_orders` -> `checkout_intents` -> `payment_invoices`.
- Scope Assertion: Recomputes and verifies scope hash against `p_expected_scope_hash`.
- Invoice Cancellation Safety:
  - If ANY invoice exists (including `prepared` or `unknown`), cancellation is REFUSED: returns `cancelled: false`, `outcome: 'requires_review'`, `replayed: false`, `invoice_id: v.id`. NO mutations occur.
  - If no invoice exists and order/intent are `pending`/`created`, atomically cancels order and intent, returning `cancelled: true`, `outcome: 'cancelled'`, `replayed: false`, `invoice_id: null`.
  - Replay of no-invoice cancellation is truthful: returns `cancelled: true`, `outcome: 'cancelled'`, `replayed: true`, `invoice_id: null`.
  - Paid, rejected, confirmed, or review states cannot be cancelled: returns `cancelled: false`, `outcome: 'requires_review'`.

## Baseline and reversal limits

- The combined `apply.sql` is for the ORIGINAL metadata-pinned pre-Task2 baseline only. It is not an upgrade script for a database where Task2 has already been installed; that case must stop for a separately reviewed metadata-bound upgrade.
- Original Task2 `08_empty_teardown.sql` alone is NOT a reversal for this supplement. New activation-table FK/function dependencies require a separately reviewed Task3-aware empty reversal/restore rehearsal first. Do not bypass RESTRICT or drop history to force the old teardown. This rehearsal has NOT run and is an activation gate.
- Readiness checks structural signatures/security modes/return types, table and column privileges, and owner-controlled unexpired approvals. These checks are not PostgreSQL execution/concurrency/restore receipts or cryptographic operator attestation; evidence identifiers must refer to independently verified private receipts.

## Application TTL and expiry presentation

- Runtime application configuration accepts only **2–1440 whole minutes**. A one-minute setting is rejected before creating an intent/attempt: asynchronous preparation would otherwise leave fewer than one whole provider minute.
- Immediately before dispatch, the application floors remaining minutes against the immutable persisted deadline. Slow preparation can still fail closed to UNKNOWN/review; it never extends the deadline or retries a prepared attempt. Keep valid adapter configuration for existing-invoice reconciliation when revoking creation approval.
- Buyer instructions expire reactively using a cleaned-up local deadline timer plus focus/visibility rechecks; stale link/copy handlers also check the current time. These are read-only safeguards, not provider cancellation or browser/provider receipts. Duitku can enforce an earlier deadline because remaining whole minutes are rounded down.
- Duplicate approval channels are rejected on initial INSERT as well as UPDATE; the supplement trigger postcondition therefore checks BEFORE ROW INSERT/UPDATE/DELETE (`tgtype = 31`). No approval row was inserted here.

## Operator Application Flow

1. Attest actual project and credentials (`qkvjkcakxwiwmevgrgku` PG 17.6).
2. Set operator variable: `\set checkout_task3_operator_authorized true`.
3. Run `apply.sql` with psql:
   ```bash
   psql -v ON_ERROR_STOP=1 -v checkout_task3_operator_authorized=true -f supabase/drafts/marketing-checkout-phase3-task3/apply.sql
   ```
4. The script executes within a single transaction:
   - Verifies operator identity and target project ref.
   - Acquires maintenance locks on `users`, `checkout_orders`, `video_access`, `enrollments`.
   - Runs Task 2 preflight (`03_preflight.sql`).
   - Applies Task 2 foundation schema (`04_foundation.sql`).
   - Applies Task 2 canonical RPCs (`05_canonical_rpc.sql`).
   - Runs Task 2 postconditions (`07_postconditions.sql`).
   - Runs Task 3 absence preflight and creates application contract (`01_application_contract.sql`).
   - Runs Task 3 postconditions (`02_postconditions.sql`).
   - Commits transaction atomically. Any failure rolls back the entire application.
