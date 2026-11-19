# Duitku Webhook, Fulfillment Engine, and Unified SQL Patch Handoff

## 1. Executive Summary

This deliverable provides the production-grade Duitku webhook receiver, atomic fulfillment engine, unified staging SQL patch, and automated offline test suite for the E17 course platform.

All 391 pre-existing baseline repository files were **strictly frozen** (no existing files modified). Exactly **5 new files** were authored:

1. `src/app/api/webhooks/duitku/route.ts` - Next.js App Router POST webhook receiver.
2. `src/lib/payments/duitku-fulfillment.server.ts` - Atomic, idempotent order fulfillment engine.
3. `docs/staging/STAGING_UNIFIED_TIER_AND_MODULE_COMMERCE_PATCH.sql` - Atomic transaction PostgreSQL 17 patch combining the S2 Enrollments Tier Fix and Modular Course Commerce schema foundation.
4. `tests/duitku-webhook.test.cjs` - Offline Node.js test runner covering 19 unit tests across 5 security test suites.
5. `docs/audit/DUITKU_WEBHOOK_AND_UNIFIED_SQL_HANDOFF.md` - Technical handoff documentation.

---

## 2. Duitku Webhook Receiver (`src/app/api/webhooks/duitku/route.ts`)

### 2.1 Request & Payload Processing
- Handles incoming `POST` callbacks encoded as `application/x-www-form-urlencoded`.
- Employs fail-closed body parsing via `parseCallbackPayload()` rejecting duplicate keys (parameter pollution protection) and payloads exceeding 16KB.
- Extracts `merchantOrderId`, `amount`, `reference`, `resultCode`, `signature`, and `paymentCode`.

### 2.2 Critical Security Protocol: Mandatory Status API Re-Query
- **Cryptographic Asymmetry**: In Duitku's specification, the HMAC-SHA256 signature signs ONLY `merchantCode + amount + merchantOrderId`. It **DOES NOT SIGN** `resultCode`, `reference`, or `paymentCode`.
- **Attack Prevention**: An attacker could capture a valid callback signature and tamper with `resultCode` from `01` (failed) to `00` (success). To eliminate this vulnerability, `verifyCallback()` flags `requiresStatusVerification: true`.
- **Status API Gate**: The route re-queries Duitku's server-to-server transaction status endpoint (`checkTransactionStatus()`). Only when `statusCode === '00'` (`status === 'SUCCESS'`, `isPaid === true`) is fulfillment dispatched.
- Mismatched or tampered statuses (`01` PENDING, `02` CANCELED) return HTTP 400 with immediate fulfillment refusal.

### 2.3 Reliability & Idempotency
- **Already Paid Orders**: If `checkout_orders.status === 'paid'`, the route acknowledges the callback immediately with HTTP 200 `OK` without duplicate grant minting or provider status inquiry.
- **Failed Notifications (`resultCode === '01'`)**: Acknowledged with HTTP 200 `OK` to halt unnecessary provider retries.
- **Temporary Failures**: Database fetch errors or provider gateway timeouts return HTTP 500 so Duitku's retry queue remains active.

---

## 3. Atomic Fulfillment Engine (`src/lib/payments/duitku-fulfillment.server.ts`)

### 3.1 Order State Transition
- Conditional SQL update:
  ```sql
  UPDATE checkout_orders
  SET status = 'paid', confirmed_at = now(), access_granted = true, access_granted_at = now(), updated_at = now()
  WHERE id = :orderId AND status IN ('pending', 'confirmed')
  ```
- Protects against concurrent webhook races. If parallel requests arrive, only one process transitions the row; the second cleanly receives `already_paid`.
- Orders in terminal states (`cancelled`, `rejected`) fail closed.

### 3.2 Modular Orders (Package 1 with Module IDs)
- Inspects `checkout_orders.notes` for modular patterns: `[Modular: <uuid1>, <uuid2>]` or JSON payload.
- Mints entitlement rows into `public.module_access_grants` (`user_id`, `program_id`, `module_id`, `checkout_order_id`, `is_active: true`).
- Enforces idempotent `upsert` on conflict `(checkout_order_id, module_id)`.
- Does not grant whole-program `video_access`.

### 3.3 Full Bundle Orders (Packages 2 & 3 or Full Package 1)
- Mints or updates `public.video_access` with canonical video tier (`'expert'` for expert/complete/bootcamp, `'junior'` for junior).
- Idempotent `upsert` on conflict `(user_id, program_id)`.
- For live mentoring tiers (Packages 2 & 3):
  - Elevates user role to `'siswa'` if currently `NULL`.
  - Resolves target `batch_id` from notes (`[Batch: <uuid>]`) or queries the latest active batch from `marketing_programs` $\to$ `batches`.
  - Creates or rank-upgrades `public.enrollments` with explicit `tier` (`expert` or `complete`).
- Emits in-app user notifications for confirmation.

---

## 4. Unified Staging SQL Patch (`docs/staging/STAGING_UNIFIED_TIER_AND_MODULE_COMMERCE_PATCH.sql`)

Enclosed in a single atomic transaction (`BEGIN; ... COMMIT;`), combining S2 checkout fixes with the modular course commerce foundation.

### 4.1 Part 1: S2 Enrollments Tier Fix & Guard Triggers
1. **Column Addition**:
   - `ALTER TABLE public.enrollments ADD COLUMN tier text NULL;`
   - Strict non-promotion invariant: `atthasdef = false`. Pre-existing legacy rows remain `NULL`.
2. **Domain Constraint**:
   - `CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'))`.
3. **Trigger Function `guard_enrollment_tier_required()`**:
   - `SECURITY INVOKER`, `search_path = ''`.
   - **NO privileged exceptions**: All INSERTs with `NEW.tier IS NULL` throw SQLSTATE `23514`. All UPDATEs setting verified tiers to `NULL` throw SQLSTATE `23514`. Existing `NULL` rows remain unchanged on non-tier updates.
4. **Trigger Function `guard_enrollment_mutation()`**:
   - `SECURITY DEFINER`, `search_path = ''`.
   - Distinguishes trusted system workers (`postgres`, `service_role`, `supabase_admin`) from authenticated application sessions (requires `auth.uid() IS NOT NULL` and `app_is_admin() = true`).
5. **RLS & ACL Normalization**:
   - Drops legacy permissive mutation policies.
   - Installs admin-only INSERT/UPDATE/DELETE policies.
   - Revokes dangerous privileges (`TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`, and column-level mutations) from `anon` and `PUBLIC`.

### 4.2 Part 2: Modular Course Commerce Foundation
1. **Tables Created**:
   - `course_modules`: Purchasable modules with IDR pricing check constraint (`price_idr > 0 AND price_idr <= 1000000000`) and unique constraint on `(program_id, id)`.
   - `course_module_lessons`: Individual lessons bound via composite foreign key `(program_id, module_id) REFERENCES course_modules(program_id, id) ON DELETE RESTRICT`.
   - `module_access_grants`: Granted module access rows bound via composite FK to `course_modules` and FK to `checkout_orders(id)`. Unique on `(checkout_order_id, module_id)`.
2. **Explicit ACL Restrictions**:
   - Broad default privileges revoked from `PUBLIC, anon, authenticated, service_role`.
   - Selective DML granted to `service_role`.
   - Authenticated users receive catalog management (guarded by admin RLS) and read-only access to own `module_access_grants`.
3. **RLS & Assertions**:
   - Row Level Security is enabled and forced (`FORCE ROW LEVEL SECURITY`) on all three tables.
   - Pre-commit assertion block validates version 17.x, constraint existence, trigger activation, and forced RLS.

---

## 5. Verification Test Suite (`tests/duitku-webhook.test.cjs`)

The test suite runs 100% offline without network calls or database writes, transpiling TypeScript modules in an isolated CommonJS harness:

```bash
node --test tests/duitku-webhook.test.cjs
```

### Test Results Breakdown (19 Tests Across 5 Suites):
- **Suite 1: Signature Verification & Input Bounds** (5 tests):
  - Valid HMAC-SHA256 signature accepted.
  - Invalid signature rejected (HTTP 400).
  - Obsolete 32-character MD5 rejected (HTTP 400).
  - Duplicate form parameter pollution rejected (HTTP 400).
  - Amount mismatch against stored order rejected (HTTP 400).
- **Suite 2: Mandated Status Verification & Tampered ResultCode Protection** (3 tests):
  - Proves signature does not sign `resultCode`.
  - Rejects callback with tampered `resultCode=00` when status inquiry returns `PENDING` (`01`).
  - Rejects callback with tampered `resultCode=00` when status inquiry returns `CANCELED` (`02`).
- **Suite 3: Atomic Fulfillment Engine** (5 tests):
  - Module ID extraction from bracketed tags and JSON.
  - Package 1 modular fulfillment writes `module_access_grants`.
  - Package 2 bundle fulfillment writes `video_access`, updates user role, and enrolls in batch.
  - Package 3 bundle fulfillment upgrades lower-tier enrollment.
  - Rejection of terminal status orders (`cancelled`, `rejected`).
- **Suite 4: Duplicate Webhook Idempotency** (2 tests):
  - Clean HTTP 200 `OK` on already paid orders without duplicate writes or status inquiries.
  - Fulfillment engine returns `already_paid` outcome.
- **Suite 5: Webhook Pipeline & Error Handling** (4 tests):
  - End-to-end payment success flow.
  - Missing database order returns HTTP 404.
  - Gateway status network timeout returns HTTP 500 (triggering provider retries).
  - Non-POST requests return HTTP 405.

Both test files execute cleanly:
- `node --test tests/duitku-webhook.test.cjs`: **19 pass / 0 fail**
- `node --test tests/duitku-payment-adapter.test.cjs`: **54 pass / 0 fail**
- Combined coverage: **73 offline unit tests passing**.

---

## 6. Staging Deployment Checklist for Coordinator

1. **Database Patch Execution**:
   - Review and execute `docs/staging/STAGING_UNIFIED_TIER_AND_MODULE_COMMERCE_PATCH.sql` inside staging Supabase SQL Editor.
   - Verify transaction commits cleanly without assertion errors.
2. **Environment Variables**:
   - Ensure `DUITKU_MERCHANT_CODE`, `DUITKU_API_KEY`, `DUITKU_ENVIRONMENT` (`sandbox`), `DUITKU_CALLBACK_URL` (`https://<domain>/api/webhooks/duitku`) are set in staging deployment configuration.
3. **Gateway Simulation**:
   - Point Duitku sandbox merchant callback URL to staging route.
   - Run simulated payment via Duitku sandbox bank simulator and verify order status transitions to `paid` with access granted.
