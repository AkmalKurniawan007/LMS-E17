# Admin Payment WhatsApp Notification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send ONE WhatsApp message (via Fonnte) to admin numbers for every Midtrans `payment_settled` outbox event, without affecting the payment webhook.

**Architecture:** New DB table + two service-role-only SECURITY DEFINER RPCs track delivery per outbox event (claim with SKIP LOCKED, complete with backoff). A server-only drain function claims, formats, sends via a provider adapter and completes. Triggered by Next.js `after()` in the Midtrans webhook route only on HTTP 200, plus a protected cron route as backup.

**Tech Stack:** Next.js 16 (App Router, read `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`), TypeScript, Supabase Postgres 17, node:test (`.cjs` tests using existing TS harness patterns, e.g. `tests/midtrans-task4-fixtures.cjs`).

**Spec:** `docs/superpowers/specs/2026-11-20-admin-payment-whatsapp-design.md`

## Global Constraints
- Do not change existing payment tables, outbox table, settlement/checkout SQL, Midtrans lib logic, or the webhook response semantics.
- No buyer PII in WhatsApp messages (no name/email/phone). Order shown as `#` + first 8 chars of order UUID.
- Tokens/target numbers never logged, never in errors, never in DB rows. Error codes are a closed set: `timeout`, `network`, `http_<3 digits>`, `provider_rejected`, `config_missing`, `invalid_response`, `other`.
- Env: `WHATSAPP_PROVIDER=fonnte`, `FONNTE_TOKEN`, `FONNTE_ADMIN_TARGETS` (comma-separated `62…` numbers). Missing config → no send, claimed rows completed as failed `config_missing` (retried later), never throws into webhook.
- Fonnte: `POST https://api.fonnte.com/send`, header `Authorization: <token>`, form fields `target`, `message`; success = HTTP 200 and JSON `status === true`; timeout 10 s; one call per claim, no in-call retry.
- Backoff after failure: 1, 5, 15, 60 minutes; attempts ≥ 5 → `dead_letter`. Stale `processing` (> 5 min) is reclaimable.
- No backfill: migration marks existing `payment_settled` events as `skipped`.
- Production DDL is NOT applied by implementers; Main applies it later only with explicit user approval.
- Never delete files; no repo-wide recursive searches (slow /mnt/c); no commits; no installs; no network in tests.

## Review Focus
- Webhook returning 400/503 or throwing must NOT trigger drain; drain failure must never change the webhook response.
- Two concurrent drains (after() + cron) must not double-claim the same event (SKIP LOCKED + status check).
- Malformed/empty `FONNTE_ADMIN_TARGETS` or token → `config_missing`, no network call.
- Fonnte HTTP 200 with `status:false` → `provider_rejected` (not sent).
- Program/tier names containing newlines or very long text must not break the message (trim, single-line, ≤ 120 chars).

---

### Task 1: Database draft — deliveries table and RPCs (local PG tests only)

**Files:**
- Create: `supabase/drafts/admin-whatsapp/01_admin_whatsapp_deliveries.sql` (single transaction; idempotency guards only via `IF NOT EXISTS` where safe)
- Create: `supabase/drafts/admin-whatsapp/local-test.sql`, `supabase/drafts/admin-whatsapp/run-local.cjs`
- Test: `tests/admin-whatsapp-sql-source.test.cjs` (static checks on the SQL text)

**Interfaces (Produces):**
- Table `public.admin_whatsapp_deliveries(outbox_event_id uuid PRIMARY KEY REFERENCES public.notification_outbox(id) ON DELETE RESTRICT, status text NOT NULL CHECK (status IN ('processing','sent','failed','dead_letter','skipped')), attempts int NOT NULL DEFAULT 0, next_attempt_at timestamptz, last_error text CHECK (last_error ~ '^[a-z0-9_]{1,40}$'), provider_ref text CHECK (length(provider_ref) <= 64), claimed_at timestamptz, sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp())`; RLS ENABLE + FORCE; policy SELECT to authenticated USING `public.app_is_admin()`; REVOKE ALL from PUBLIC, anon, authenticated, service_role then GRANT SELECT to authenticated (policy-gated).
- Backfill-skip: `INSERT ... SELECT id,'skipped' FROM notification_outbox WHERE event_type='payment_settled' ON CONFLICT DO NOTHING`.
- `public.claim_admin_whatsapp_deliveries_v1(p_limit int) RETURNS TABLE(delivery_id uuid, program_name text, tier_label text, amount bigint, order_ref text, settled_at timestamptz, environment text, attempts int)` — SECURITY DEFINER, `SET search_path=''`, p_limit clamped 1..20; selects `payment_settled` outbox rows with no delivery row (insert `processing`), or delivery `failed` with `next_attempt_at <= now()`, or `processing` with `claimed_at < now()-interval '5 minutes'`; uses `FOR UPDATE SKIP LOCKED`; increments attempts; joins `checkout_orders` (program_name, tier_label, amount) and `payment_invoices` (environment, paid_at/created_at fallback); `order_ref = left(order_id::text,8)`.
- `public.complete_admin_whatsapp_delivery_v1(p_delivery_id uuid, p_ok boolean, p_provider_ref text, p_error_code text) RETURNS text` — only updates a row in `processing`; ok → `sent`, `sent_at`; fail → `failed` with backoff (1/5/15/60 min by attempts) or `dead_letter` when attempts ≥ 5; returns resulting status. Rejects invalid error code.
- EXECUTE: REVOKE from PUBLIC/anon/authenticated; GRANT to service_role only.

- [ ] Step 1: write `tests/admin-whatsapp-sql-source.test.cjs` asserting the above (SECURITY DEFINER, search_path '', grants, no ALTER of existing tables, no DROP/DELETE/TRUNCATE) → run → FAIL (file absent).
- [ ] Step 2: write the SQL; static test GREEN.
- [ ] Step 3: `run-local.cjs` using the existing local podman PG17.12 container `bd2ff3ee1596…` (start it if exited; network none; fresh DB name `e17_admin_wa_<ts>`; never drop/reuse): load `supabase/drafts/midtrans-gateway/local-fixture.sql`, then `supabase/drafts/midtrans-gateway/apply.sql` path as that harness does (or the minimal tables needed), then the new SQL, then `local-test.sql` covering: claim/complete happy path, skip of pre-existing events, SKIP LOCKED (two sessions), backoff timestamps, dead_letter at 5, stale processing reclaim, invalid error code rejected, ACL (anon/authenticated cannot execute; service_role can). Save output under `.superpowers/sdd/2026-11-20-admin-whatsapp/`.
- [ ] Step 4: report RED→GREEN logs.

### Task 2: App sender, drain, routes

**Files:**
- Create: `src/lib/notifications/whatsapp-sender.server.ts`, `src/lib/notifications/admin-payment-whatsapp.server.ts`, `src/app/api/cron/admin-payment-whatsapp/route.ts`
- Modify: `src/app/api/webhooks/midtrans/route.ts` (only: call `after()` when response status is 200)
- Test: `tests/admin-payment-whatsapp.test.cjs`

**Interfaces:**
- Consumes: RPC names/shapes from Task 1.
- Produces: `sendWhatsappText(text: string, deps?: {fetch?, env?}): Promise<{ok: true, providerRef: string|null} | {ok: false, code: ErrorCode}>`; `formatAdminPaymentMessage(row): string` (exact format from spec example; amount `Rp899.000` id-ID; time `dd MMM yyyy HH:mm WIB`; header `(Sandbox)` when environment='sandbox'); `drainAdminPaymentWhatsapp(opts?: {limit?: number, deps?}): Promise<{claimed: number, sent: number, failed: number}>` — never throws.
- Cron route: GET/POST, auth exactly like `src/app/api/cron/daily-class-reminder/route.ts` (CRON_SECRET bearer/query, else admin POST same-origin); returns counts only.

- [ ] Step 1: failing tests (fake fetch + fake RPC client) for: format (incl. newline/long names), success, HTTP 500 → `http_500`, 200 with status:false → `provider_rejected`, timeout, missing config → no fetch + complete(config_missing), token/targets never in any output/error, webhook route calls drain only on 200 (inject), drain errors don't change webhook response.
- [ ] Step 2: implement; GREEN; run related existing suites (`tests/midtrans-webhook-security.test.cjs`, `tests/midtrans-checkout.test.cjs`, `tests/midtrans-adapter-security.test.cjs`) — no new failures; tsc no new errors in src.

### Task 3: Private runtime env pass-through (ops script)

**Files:**
- Create: `.superpowers/sdd/2026-11-20-admin-whatsapp/main-l1d-runtime.cjs` (copy of `.superpowers/sdd/2026-11-19-midtrans-sandbox-uat-live-e/main-l1c-runtime.cjs`; evidence names `main-l1d-*`)

- [ ] Step 1: in the existing spawn wrapper (where `SWC_NATIVE_BINDING_CACHE` is added), read `/home/akmal/.config/e17course/fonnte.env` via `setup-io.cjs` `readPrivateFile` (0600, owner, no symlink), parse exactly `FONNTE_TOKEN` and `FONNTE_ADMIN_TARGETS`, add them plus `WHATSAPP_PROVIDER=fonnte` to the child env; if file missing/invalid → do not add (app reports config_missing). Never print values.
- [ ] Step 2: `node --check`; fake-file test inside the fake scratch root only (`/home/akmal/.local/share/e17course/uat-fake-only/trial-b08a0e2a-8d4f-4d3d-8461-672df54b08ce`).

### After tasks (Main only)
Independent review → user approval to apply migration to production (apply_migration) → verify ACL/RLS read-only → Sandbox trial with new buyer → WA arrives → disable → commit.
