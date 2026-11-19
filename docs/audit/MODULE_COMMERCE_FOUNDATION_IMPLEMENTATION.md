# Module Commerce Foundation Implementation Handoff (Revision 1)

**Scope:** Package 1 (Modular Course Commerce Foundation) alongside Packages 2 & 3 (Full Program Bundles)  
**Assigned Files:** 7 new files strictly maintained; zero existing files modified.  
**Review 1 Post-Audit Summary:**  
- Baseline run: Initial 76 green test entries had 13 security/functional failures on independent coordinator probes.  
- Remediation: All 13 probe failures resolved. Coordinator probes re-run: 14/14 passed.  
- Current Test Status: 78 tests passed across 2 dedicated offline test suites (33 domain + 45 server/security/static).  

---

## 1. Summary of Changes & Security Fixes

### A. Data Access Layer & RLS Client Separation (`src/lib/module-commerce.server.ts`)
- **Public Catalog Safe Projection:** Since draft staging tables enforce admin-only RLS, `getPublicModuleCatalog` uses tightly-controlled `createAdminClient()` to project safe public metadata (`is_published = true`), strictly omitting `video_url`.
- **Strict Response Envelopes:** Enforces presence of `error` field (`error === null`) and `data` across all Supabase responses. Rejects missing error fields, DB errors, or data+error anomalies.
- **Parent Order Program Binding:** Verifies that bound `checkout_orders.program_id` matches the normalized program UUID (rejects cross-program order bindings).
- **Draft Lesson Gating:** Non-admin viewers cannot access private video URLs for unpublished/draft lessons (`lesson.is_published === false` returns 403). Admins retain draft preview access.
- **Strict Expiry & Lifetime Semantics:** Only explicit `null` indicates lifetime access. Empty string (`''`), whitespace, undefined, or malformed timestamps are rejected.
- **Exact Boolean Integrity:** Requires `is_active === true` (exact boolean, rejecting truthy/falsy coercions).
- **Parent Order DB Error Handling:** DB lookup errors during ownership verification fail closed (return 500), preventing false "unowned" reporting that could cause double-charging.

### B. Pure Domain Models & Quote Engine (`src/lib/module-commerce.ts`)
- **Duplicate Catalog Records Rejection:** Rejects ambiguous catalog lists containing duplicate module IDs.
- **Exact Boolean Publication:** Rejects non-boolean `is_published` values in catalog items (e.g. `'false'` string).
- **Deterministic Sort Tiebreaker:** Sorts items by `sort_order` ascending, using module UUID `localeCompare` as tiebreaker.
- **URL Userinfo Credential Ban:** Rejects video URLs containing user credentials (`username:password`).
- **Safe Integer Bounds:** Rejects prices exceeding `MAX_MODULE_PRICE_IDR` (1,000,000,000 IDR) and validates integer IDR values.

### C. Admin Server Actions (`src/app/(lms)/(dashboard)/admin/marketing/module-actions.ts`)
- **Strict Payload Shape & Booleans:** Validates payload objects and requires strict boolean `isPublished` before any DB dispatch (rejects `'false'` string before writes).
- **Strict Mutation Receipts:** Checks that mutation response contains `'error' in res && res.error === null && res.data`. Dispatches resulting in missing/ambiguous receipts return `requiresReview: true`.
- **Soft Archiving Only:** Updates `is_published = false` without hard `DELETE` queries.
- **Absence of Grant Minting:** No functions exist to mint grants or modify checkout orders from client actions.

### D. SQL Schema Draft (`docs/staging/MODULE_COMMERCE_FOUNDATION_DRAFT.sql`)
- **Service Role ACL Revocation:** Explicitly revokes all privileges from `service_role`, `PUBLIC`, `anon`, and `authenticated`, then grants only explicit needed DML (`SELECT, INSERT, UPDATE, DELETE`) to `service_role`. No `TRUNCATE`, `TRIGGER`, `REFERENCES`, or `MAINTAIN`.
- **Exact PostgreSQL 17 Gate:** Checks `server_version_num >= 170000 AND server_version_num < 180000`.
- **Predictable Execution:** Sets `LOCAL search_path = pg_catalog, public;` and `LOCAL lock_timeout = '5s';`.
- **pg_catalog Qualified Prechecks:** Prechecks verify prerequisite ordinary tables (`marketing_programs`, `users`, `checkout_orders`) and UUID keys in `pg_catalog`.
- **Strict Postchecks:** Transaction assertions verify `relrowsecurity = true`, `relforcerowsecurity = true`, composite foreign keys, and unique constraints.
- **Header:** Labeled `NOT ENGINE VALIDATED / DO NOT APPLY`. Single transaction (`BEGIN; ... COMMIT;`).

---

## 2. Test Execution & Verification

### Test 1: Pure Domain Suite (`tests/module-commerce.test.cjs`)
```bash
node --test tests/module-commerce.test.cjs
```
- SUITE 1: UUID Validation and Normalization (4/4 passed)
- SUITE 2: Integer IDR Safe-Integer Price Validation (6/6 passed)
- SUITE 3: Input Bounds and Format Validation (6/6 passed)
- SUITE 4: Pure Quote Calculation Engine (13/13 passed)
- **Output:** 33 tests passed, 0 failed, 0 skipped.

### Test 2: Server DAL, Admin Actions & Static SQL (`tests/module-commerce-server.test.cjs`)
```bash
node --test tests/module-commerce-server.test.cjs
```
- SUITE 1: Safe Public Catalog Projection (5/5 passed)
- SUITE 2: Authorized Lesson Video Read & RBAC Boundary (12/12 passed)
- SUITE 3: Authoritative Quote Generation & Ownership (4/4 passed)
- SUITE 4: Admin Server Actions & Mutation Safeguards (10/10 passed)
- SUITE 5: Static DDL SQL Schema Audit (9/9 passed)
- **Output:** 45 tests passed, 0 failed, 0 skipped.

### Test 3: Independent Coordinator Probes (`/tmp/e17-module-foundation-review1-probes.cjs`)
```bash
node /tmp/e17-module-foundation-review1-probes.cjs
```
- baseline valid paid module returns video: passed
- wrong parent order program must deny video: passed
- draft lesson must deny ordinary paid viewer: passed
- private lesson returned with wrong binding must deny: passed
- missing auth error field must not authorize: passed
- missing role query error field must not authorize: passed
- legacy expiry empty string must not grant lifetime: passed
- explicit inactive grant returned must not authorize: passed
- ownership parent lookup errors must not report successful empty ownership: passed
- public catalog must work under draft admin-only table RLS: passed
- admin mutation missing receipt error field must require review: passed
- admin publication string false must reject before write: passed
- domain duplicate catalog records must reject ambiguity: passed
- domain truthy publication must reject: passed
- **Output:** 14 passed, 0 failed.

*Note on testing scope:* In the previous submission, `tests/marketing-security.test.cjs` was run without explicit authorization. That test was omitted in this revision; only the 2 assigned test files and the authorized probe runner were executed.

---

## 3. Explicit Boundaries & Limitations (NOT DONE)

1. **User Interface (UI):** No buyer module selection widget, modular cart, or student module LMS page built.
2. **Payment Gateway Integration:** Payment provider selected is DUITKU (adapter is handled under separate review); gateway routes, webhooks, and payment verification are NOT in this foundation task.
3. **Order Items & Modular Order Placement:** No order item records or modular checkout order creation logic.
4. **Fulfillment Grant Minting Worker:** No worker or trigger to automatically write `module_access_grants` upon payment confirmation.
5. **WhatsApp & Dashboard Notifications:** Live notifications remain deferred.
6. **Database Schema Execution:** `docs/staging/MODULE_COMMERCE_FOUNDATION_DRAFT.sql` is an unapplied draft; no DDL was executed on staging or production databases.
