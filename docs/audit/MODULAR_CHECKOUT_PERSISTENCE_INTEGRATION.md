# Modular Checkout Persistence & Manual Confirmation Integration Audit

**Date:** 2026-11-03  
**Status:** DRAFT / NOT ENGINE VALIDATED / STAGING ONLY  
**Scope:** Milestone 1: Modular Order-Item Persistence + Manual Payment Confirmation

---

## 1. Architectural Summary & Defense-in-Depth

This milestone introduces trusted database persistence for modular course purchases (Package 1: Modular Learning), replacing unsafe client-directed notes parsing with transactional, server-authoritative snapshots.

### Core Safeguards Implemented:
1. **Server-Authoritative Pricing & Catalog Share Locking:**
   - Client sends module UUIDs only.
   - Prices, module validation, and totals are computed strictly from the active catalog in PostgreSQL (`course_modules FOR SHARE`).
   - Client cannot inject prices, discounts, or synthetic totals.

2. **Immutable Per-Order Snapshots (`checkout_order_items`):**
   - Each purchase atomically records an immutable item snapshot (`order_id`, `module_id`, `program_id`, `title`, `price_idr`, `sort_order`).
   - Bound with composite foreign keys `(program_id, module_id) REFERENCES public.course_modules(program_id, id) ON DELETE RESTRICT`.
   - Snapshot is preserved even if catalog prices change later.

3. **Buyer Idempotency & Concurrency Serialization:**
   - Transactional advisory lock: `pg_advisory_xact_lock(hashtext('modular_checkout:' || v_buyer_id || ':' || p_program_id))`.
   - Partial unique index: `uq_checkout_orders_user_idempotency` on `(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
   - Same `requestKey` + same canonical basket: returns existing order and snapshot (`is_idempotent_replay: true`).
   - Same `requestKey` + changed basket: strictly rejected with conflict exception.
   - Concurrent overlapping pending orders for the same program are rejected.

4. **Direct Client DML Elimination (ACL + RLS):**
   - Direct `INSERT`, `UPDATE`, `DELETE` revoked from `PUBLIC`, `anon`, and `authenticated` on both `checkout_orders` and `checkout_order_items`.
   - Read access granted via RLS policies (`user_read_own_order_items`), allowing buyers to select their own orders and items.
   - Order mutation is accessible exclusively through PostgreSQL `SECURITY DEFINER` RPCs or authorized server actions.

5. **Admin Confirmation & Entitlement Boundary:**
   - Admin confirmation RPC (`confirm_modular_checkout_order`) requires fresh `public.users.role = 'admin'` identity.
   - Grants individual `module_access_grants` strictly matching persisted item snapshots.
   - Status transition and grants insertion occur atomically in the same database transaction.
   - Duplicate confirmation verifies complete matching active grants before returning `already_confirmed`.
   - Incomplete prior state fails closed to manual review (`requires_review`).
   - **ZERO blanket access rights:** No rows are written to `video_access`, no LMS `enrollments` are created, and user role is NOT upgraded to `siswa`.

6. **Termination of Notes Authority in Fulfillment:**
   - Duitku gateway fulfillment engine (`fulfillDuitkuOrder`) fails closed for modular orders.
   - Notes parsing for grant creation is completely removed.
   - Gateway webhook route is gated until Duitku modular integration milestone.

---

## 2. Database Artifacts & DDL Schema

- **Draft Migration File:** `docs/staging/STAGING_MODULAR_ORDER_ITEMS_PATCH.sql`
- **Execution Mode:** Single Atomic Transaction (`BEGIN ... COMMIT`).
- **Target Engine:** PostgreSQL 17.x (`>= 170000 AND < 180000`).
- **Engine Validation Status:** NOT ENGINE VALIDATED (Local environment lacks Docker / PostgreSQL engine; gated until isolated engine validation).

### Table Additions & Schema Alterations:
- `public.checkout_orders`:
  - `order_kind text NULL` (CHECK `order_kind IS NULL OR order_kind IN ('legacy_bundle', 'modular')`)
  - `module_commerce_version integer NULL`
  - `idempotency_key text NULL` (CHECK `16 <= char_length <= 128`)
  - `payment_account_id uuid NULL REFERENCES public.payment_accounts(id) ON DELETE RESTRICT`
  - Indexes: `uq_checkout_orders_user_idempotency`, `idx_checkout_orders_order_kind`
- `public.checkout_order_items`:
  - Columns: `id`, `order_id`, `module_id`, `program_id`, `title`, `price_idr`, `sort_order`, `created_at`
  - Constraints: `uq_checkout_order_items_order_module`, `fk_checkout_order_items_composite_module`
  - ACL: `REVOKE ALL`, `GRANT SELECT, INSERT, UPDATE, DELETE TO service_role`, `GRANT SELECT TO authenticated`
  - RLS: Enabled & forced; `user_read_own_order_items` policy.
- PostgreSQL Functions:
  - `public.create_modular_checkout_order(text, uuid[], text, uuid, text)` (SECURITY DEFINER)
  - `public.confirm_modular_checkout_order(uuid, text, timestamptz, text)` (SECURITY DEFINER)

---

## 3. Preparation for Next Milestone (Duitku Modular Gateway Integration)

How the next Duitku payment gateway integration will use this immutable foundation:
1. **Immutable Item Details for Duitku Invoices:**
   - When calling Duitku `createInvoice`, `itemDetails` array can be constructed directly from persisted `checkout_order_items` snapshots.
   - The invoice sum will match the database `amount` and items sum exactly, satisfying Duitku's strict `paymentAmount == sum(itemDetails.price * quantity)` invariant.
2. **Deterministic Fulfillment:**
   - On valid signed webhook callback with status `00` (SUCCESS), the fulfillment worker queries persisted `checkout_order_items` for the `order_id` (NOT notes).
   - Module access grants will be inserted directly from the validated snapshots, using the same transactional pattern proven in `confirm_modular_checkout_order`.

---

## 4. Verification & Regression Test Log

| Test Suite | Tests Run | Result | Focus |
|---|---|---|---|
| `modular-checkout-integration.test.cjs` | 26 | PASS | DDL audit, RequestKey bounds, RPC error envelopes, server actions, idempotency, gateway fail-closed |
| `checkout-confirmation-flow.test.cjs` | 38 | PASS | Legacy bundle confirmation flows, downgrade protection, strict pre-flight bindings |
| `checkout-write-security.test.cjs` | 55 | PASS | Buyer write isolation, catalogue pricing, upgrade formula, pending reuse |
| `module-commerce-server.test.cjs` | 45 | PASS | Safe public projection, video read RBAC, authoritative quote engine |
| `module-commerce-ui.test.cjs` | 26 | PASS | Dynamic price sum, client selection, quote engine pure calculations |
| `duitku-webhook.test.cjs` | 19 | PASS | Webhook signature, tampered resultCode protection, fail-closed modular route |
| `duitku-payment-adapter.test.cjs` | 54 | PASS | HMAC-SHA256 vectors, timing-safe checks, invoice validation |
| **Total Automated Tests** | **263** | **263 PASS** | Zero regressions across checkout, pricing, and fulfillment |

---

## 5. SQL Apply Blockers & Gating Notice

1. **Local Engine Absence:** The staging environment currently does not have an active `psql` client or Docker daemon to execute migrations against PostgreSQL 17.
2. **Coordination Gate:** `STAGING_MODULAR_ORDER_ITEMS_PATCH.sql` is committed as a reviewed draft artifact. It must NOT be applied to staging/production without coordinator approval and engine verification.
3. **Application Fallback Behavior:** If the RPCs are absent in the database catalog, the application cleanly catches error `42883` and renders actionable guidance: `"Pembaruan database diperlukan: skema modular order items belum diaplikasikan di server."` It strictly avoids falling back to whole-tier checkout.
