# Marketing signup/profile database patch — bounded design

**Authorization:** User asked to fix necessary marketing database structure and selected “Siapkan SQL untuk saya jalankan di Supabase SQL Editor”. Prepare reviewed SQL files; operator applies. No assistant production writes, deploy, secret access, real Auth/email/payment, or blanket role/data changes authorized by this delivery.
**Parent spec:** `docs/superpowers/specs/2026-11-04-marketing-production-completion-design.md`.

## Intent / scope
Deliver the first incremental database patch: safe public signup and canonical own-profile creation without implicit LMS role. This is not full marketing readiness, recovery, payment, catalog, grants, WA, analytics or a declaration that the remaining modules work.

## Approaches
1. Reapply old staging migration unchanged: rejected. It is an existing user draft; its prechecks only check object existence and don't pin the actual production function definitions/CRM contract.
2. Fresh incremental patch against observed production metadata: chosen by coordinator under the user's request to prepare SQL. Preserve all historical profiles/roles and admin/service provisioning; include read-only preflight, atomic guarded migration, verification and isolated regression SQL.
3. Reset/rebuild schema or bulk demote existing siswa: rejected, destructive and would revoke legitimate legacy rights without provenance.

## Fresh observations (2026-11-04 08:59–09:xx UTC)
Metadata-only connection to pinned production `qkvjkcakxwiwmevgrgku`: role `supabase_read_only_user`, transaction_read_only on. No Auth/business rows read.
- public.users.role nullable enum public.user_role with labels admin/mentor/siswa and default siswa.
- handle_new_user currently trusts raw_user_meta_data.role and defaults siswa.
- guard_users_role currently accepts null uid as privileged, rewrites nonadmin INSERT to siswa.
- marketing signup trigger writes source `register`, but live marketing_leads_source_check allows only web_register/web_checkout_guest/whatsapp_form/imported. This independently threatens marketing signup completion.
- Auth triggers on_auth_user_created and on_marketing_signup enabled, AFTER INSERT row, type bits 5; public users guard enabled BEFORE INSERT OR UPDATE row, type bits 23.
- Canonical app_is_admin/app_my_role are postgres-owned SECURITY DEFINER with empty search_path and uid-bound queries; preserve them and existing RLS policies.
- Admin manual student creation explicitly updates canonical role via service client after valid enrollment; do not preserve metadata-role authority merely to support provisioning.

## Desired contract
- New self-service Auth users create role NULL profiles regardless of metadata role/source; invalid metadata role must not be cast or reject otherwise-valid signup. Source marker is attribution, never permission.
- No bulk UPDATE/DELETE/backfill of existing profiles/roles/leads, no email-based profile rebinding. Existing id conflict preserves canonical role/profile.
- Role guard: only trusted effective DB execution role (not SECURITY DEFINER current_user and not null auth.uid alone) or fresh uid-bound canonical admin may assign/change roles; ordinary buyer/siswa/mentor cannot. Normal unchanged-role own-profile updates stay possible under existing RLS.
- Preserve compatible function signatures, postgres ownership and trigger bindings. Fully qualified relations, empty search_path. Trigger functions not public RPC surface; own-profile RPC auth.uid-bound, authenticated/service execute only.
- CRM inserts use valid web_register; conflict updates last_activity only, not conversion/status/notes. Auth-less profile requests fail closed. Missing Auth row/email fails without creating partial profile.
- Migration is one transaction, short bounded locks/timeouts; internal exact prechecks reject stale/wrong baseline before DDL. No IF NOT EXISTS masking drift, no changing Auth-managed schema, no weakening RLS.
- Include operator backup/preflight/rehearsal/verification/recovery steps. Do not call vulnerable-baseline restoration a safe automatic rollback.

## Evidence limits / activation gate
Local PostgreSQL/psql/docker binaries were not found; no installation authorized. Static/offline checks can execute here; SQL engine/effective-role/concurrency and Auth signup/SMTP tests cannot be claimed. Provide isolated rehearsal SQL and mark the candidate NOT production-approved until PostgreSQL17/Supabase-compatible rehearsal and review pass. Never run fixture inserts into production Auth, even if followed by ROLLBACK. Runtime Task1 DAL remains read-only until a separately reviewed integration decision; this patch does not auto-enable RPC calls.
