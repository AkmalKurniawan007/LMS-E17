# Midtrans Sandbox setup — confirmed production database, closed by default

## User intent and chosen target

The user requests database SQL setup, their Midtrans Sandbox configuration, and payment notification reception so they can test the completed local feature. They initially chose existing staging; its native metadata connection returned `Database is possibly not accessible at the moment`. They then explicitly chose their production E17LMS database and confirmed project reference `qkvjkcakxwiwmevgrgku`. This supersedes the previous no-production-operation restriction ONLY for this requested, guarded setup. It does not authorize real-money mode, deployment, unrelated security rewrites or opening Sandbox purchases to ordinary customers.

## Approaches

- Existing staging: originally recommended; inaccessible on the first read-only attempt. Do not claim it is paused without evidence.
- New dedicated Sandbox project: best isolation but not chosen by the user.
- **Chosen: existing production schema with inactive gateway configuration; local isolated application/notification harness.** Greater care is required: Sandbox orders in this database are not real revenue, and successful fake payments can grant real learning rights. No general activation, test settlement, new demo users or placement without resolving controlled-test safety and genuine provider readiness. An inactive schema installation is separate from account activation and end-to-end acceptance.

## Existing feature authority

The local feature is accepted with debt, not production-ready. Its immutable 498-file candidate and prior SQL hashes live under `.superpowers/sdd/2026-11-13-midtrans-gateway/`. Preserve its core runtime/SQL unmodified unless a demonstrated issue is separately reviewed. Use `supabase/drafts/midtrans-gateway/apply.sql`, whose client-side includes are `00_preflight.sql` through `04_lifecycle.sql`, plus `05_verify_read_only.sql`. No foundation replay or rebaselining to make unexpected drift pass.

## Current read-only observations, not execution acceptance

Native production metadata, 2026-11-15T15:56:43Z and 16:02:49Z: PG17.6; metadata executor `supabase_read_only_user`, read-only on; postgres NOSUPERUSER BYPASSRLS; core tables present; Midtrans v2 entrypoints absent; gateway accounts 0; users 41; enrollments 59; orders 10. Enrollment guard definition MD5 `006809484d3cb39998e3b7551c37c376`. These are initial observations, not the full preflight or successful installation.

Installed legacy metadata includes broad LMS-member policies and self-registration chat-participant policies; `app_can_access_chat_room` was absent from the selected function inventory. Earlier chat draft assumptions must not be treated as installed defenses. Effective grants/triggers/roles need examination before any production readiness claim. Do not automatically install the old chat draft or rewrite all RLS under this setup.

## Database setup design

1. Preserve exact dirty-working source hashes, capture fresh scoped catalog plus non-identifying counts/digests, and compare with reviewed baseline. Read-only metadata connection only for reads.
2. Build native migration input CLIENT-SIDE from reviewed psql includes; no server filesystem reads or psql commands in SQL passed to native APIs. Preserve the preflight and atomic transaction. Production safety framing: inside BEGIN set LOCAL lock_timeout='5s' and statement_timeout='60s'; immediately before COMMIT issue NOTIFY pgrst, 'reload schema'. These are bounded transaction-local operation settings/cache notification, not role/auth GUCs or edits to frozen core SQL. Document/hash/review the exact framed payload.
3. Use only the pinned native `apply_migration` tool on the pinned migration connection. No DDL through `execute_sql`, SQL editor automation, role escalation or generic HTTP substitute. Normal native SDK authentication is allowed; never manually inspect auth stores or log tokens.
4. Verify all source hashes immediately before submission; persist an attempt receipt before calling. Never auto-retry unknown outcomes or already installed v2 objects. Full preflight/collector mismatch stops execution. Do not regenerate trusted expectations from live drift.
5. Schema-only install must leave accounts/activation closed, avoid modifying old customer/payment/enrollment rows, and preserve all 15v1 functions. Verify actual postconditions and counts/digests. Differences caused by concurrent production activity require investigation, not false unchanged claims.

## Sandbox configuration and local notifications

- The user's own Midtrans Sandbox merchant/account and keys are required. Do not invent ownership evidence or reuse DUMMY approvals. No account creation/acceptance of terms on the user's behalf. Never request keys/passwords in chat or screenshots.
- Current code consumes `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`, `MIDTRANS_MERCHANT_ID`, `MIDTRANS_GATEWAY_ACCOUNT_ID`; production flags must be false; keys must be Sandbox-prefixed. Never expose server key/config fingerprint in browser, logs or SQL evidence.
- Prepare a private, explicitly loaded Sandbox profile and placeholder template. Never read/copy/overwrite `.env.local` or real credential files during implementation. Actual credential-consuming execution requires user-populated private configuration. Disable unrelated outbound integrations in the test runtime.
- Do not start Next in the original repo and let it load `.env.local`. A fresh isolated runtime copy may include only needed application files/assets; exclude every `.env*`, auth store, .git, .pi, evidence and private documents; dependency linking must not introduce secret fallback. No installs, builds or servers without the necessary safety checks.
- Existing POST `/api/webhooks/midtrans` remains the authority: HMAC/bound authenticated inquiry/durable processing precedes successful ACK. A local forwarding proxy must expose ONLY this exact POST path, limit bytes, bound time, avoid logging payload/header/query secrets, and return 503 on forwarding failure. It must not expose the entire dev application.
- Public HTTPS transport/domain and merchant Dashboard notification setting still need actual configuration. Never claim a tunnel/URL/Dashboard change exists if not actually performed; no dependency download or tunnel startup as an offline test.

## Success tiers and stop conditions

Track separately: operator tooling tested; schema installed and verified; inactive account configured; private credentials validated; public notification endpoint reachable; merchant Dashboard updated; genuine Sandbox lifecycle tested; authenticated browser acceptance. Later tiers cannot be inferred from earlier ones.

Stop on schema drift, ambiguous native outcome, unknown target/account ownership, missing credential/public endpoint access, or inability to confine production Sandbox tests. No real money, public activation, destructive cleanup, user-data reset, commit/push, model/provider/settings changes or deployment. All agents must be `coder` with explicit `nine-router/subagent`, no nested agents. Main remains OpenAI coordinator and only performs authorized native operations after review.
