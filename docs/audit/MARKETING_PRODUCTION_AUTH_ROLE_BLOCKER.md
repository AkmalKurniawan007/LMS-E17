# Production signup/profile role blocker — source/catalog only

**Status: BLOCKS production signup/Google OAuth activation and tests with real accounts.** No remediation applied, no account created, no business/Auth rows read, no exploitation attempted.

## Evidence from pinned read-only production MCP

Two additional metadata calls after the four-query initial packet:

At `2026-11-04T03:11:18.334392+00:00`, pg_get_functiondef returned:
- public.ensure_marketing_profile(): auth.uid-bound, reads auth.users within its definition, inserts public.users with roleNULL ON CONFLICT(id) DO NOTHING, then reads canonical role; NULL role creates/upserts marketing_leads; returns COALESCE(v_role,'guest'). **The coordinator read this SQL source, not the auth.users/lead data it references.**
- public.guard_users_role(): SECURITY DEFINER; if auth.uid NULL return NEW; canonical admin may mutate; otherwise INSERT sets NEW.role:='siswa', UPDATE prevents role changes. The enabled BEFORE INSERT OR UPDATE trigger binding was already observed.
- app_my_role/app_is_admin use canonical public.users/auth.uid and empty search_path. Do not rewrite these just to match staging/historical hashes.
- public.user_role enum labels admin, mentor, siswa.

At `2026-11-04T03:12:03.157317+00:00`:
- public.handle_new_user() INSERTs public.users(id,email,full_name,role); role expression is COALESCE((NEW.raw_user_meta_data->>'role')::public.user_role,'siswa'::public.user_role).
- auth.users has enabled O bindings: on_auth_user_created -> public.handle_new_user and on_marketing_signup -> public.handle_marketing_signup.

Follow-up metadata at `2026-11-04T03:18:40.437747+00:00`:
- Both Auth triggers have type_bits5 (row AFTER INSERT), zero args/no WHEN, ownerpostgres SECURITY DEFINER; handle_new_user has no explicit search_path config, handle_marketing_signup search_path=public. public users role guard type_bits23, zero args/no WHEN, enabledO.
- public.users.role is nullable but has DEFAULT 'siswa'::user_role. Existing profile unique constraints users_pkey(id), users_email_key(email), users_username_key(username) are validated. This is schema evidence, not existing-user classification.
- handle_marketing_signup() only runs its body when metadata.signup_source='marketing'; inserts public.users with roleNULL ON CONFLICT(id) DO NOTHING, and creates/upserts marketing_leads by email. It does not replace a conflicting profile role or remove the metadata authority in handle_new_user. No lead/profile records read.
- Total production metadata calls observed in the expanded packet: seven (initial4 + role definitions + signup binding/definition + envelope/default follow-up).

## Interpretation and limits

Function source and bindings conflict with required buyer roleNULL/no metadata-role authority. The profile RPC's INSERT NULL is not sufficient to establish NULL profile creation because the BEFORE trigger can rewrite it. The signup trigger source has an untrusted metadata-role/default-siswa path requiring urgent remediation review. Trigger execution context/order, duplicate inserts, role guard interactions and all signup behavior still require SQL-engine tests; no runtime privilege exploit has been demonstrated.

Do not infer legacy siswa accounts are fraudulent or mass-demote/backfill them. No business user roles were inspected. Do not automatically change elevated-role signup behavior without preserving explicit canonical-admin provisioning flows and existing legitimate accounts.

## Immediate development ruling

- Continue authorized source/offline account-login work, without real Auth/OAuth/email requests during tests.
- Login completion checks existing own canonical profile read-only. Missing/inconsistent profile returns PROFILE_UNAVAILABLE; no automatic ensure_marketing_profile call under this unsafe contract. Retry is read-only until reviewed DB remediation is applied by operator.
- Do not call source complete merely because role reads as siswa after signup; application tests cannot prove DB preserved buyerNULL.
- No app UI, metadata filtering, feature flag, or OAuth button refactor fixes direct raw Supabase signup authorization. Production activation remains blocked even if unit/tsc tests pass.
- Prepare a separately scoped, baseline-specific SQL source patch/preflight after reviewing handle_marketing_signup and all affected writer/trigger contracts; no old staging SQL replay, no blanket role changes. Validate PostgreSQL17 roles/triggers/failures, backup/recovery and compatibility; ask operator before production apply.
- No changes to .env, Supabase Auth config, schema, grants, or data made during this discovery.
