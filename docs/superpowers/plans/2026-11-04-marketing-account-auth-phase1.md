# Marketing account authentication — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make marketing Google/email login, signup, safe basket return and password recovery consistent and testable without activating production writes or outbound services during development.

**Architecture:** Retain the existing Supabase SSR session client and root recovery routes. Use one return-path contract, one Google OAuth/PKCE callback, and strict session/profile completion; treat external Auth and profile writes as separate partial-state boundaries. Recovery uses server-verified recovery-specific proof, never a client flag or any ordinary logged-in session.

**Tech Stack:** Existing Next16.3.3, React19.2.8, TypeScript, next-intl id/en, @supabase/ssr/@supabase/auth-js, Node node:test. No dependency installs or package changes.

**Spec:** docs/superpowers/specs/2026-11-04-marketing-production-completion-design.md (approved by user with permission to continue phased implementation).

## Global Constraints

- MCP tetap read-only/project-pinned. Pemeriksaan koordinator hanya katalog/metadata, tanpa baris bisnis, secrets, Auth rows, .env, maupun credential/token store.
- Implementasi kode bukan persetujuan migrasi produksi, mengubah koneksi aplikasi, deploy, transaksi uang nyata, atau mengirim email/WhatsApp nyata.
- Jangan commit/push/reset atau install dependencies tanpa izin. Lindungi file dirty/CRLF dan migrasi zero-byte dengan typo yang sudah ada.
- Fresh session + canonical public.users.role untuk admin. Buyer role NULL sah; tidak otomatis diberi role siswa. Mentor bukan admin dan tidak mempunyai akses global.
- Do not read src/data or private exports. Do not run existing audit/seed scripts or integration tests that access real services. No agents spawned by coder.
- Use coder nine-router/pi for implementation, independent coordinator review against fresh selected snapshot, not git HEAD; no concurrent edits to coder-owned files.
- Read AGENTS.md and installed Next docs for data-security/server-actions/route/redirect/server-client components before writing code.
- Preserve existing appearance and unrelated program/payment/learning logic. No payment/SQL/telemetry implementation in this phase; login-events and admin analytics remain separate deliverables requiring persistence review.

## Review Focus

- A 50-UUID basket must survive email/OAuth/login-register crosslinks, both locales and middleware redirects without silent truncation; malformed/duplicate/repeated parameters must not silently reduce a basket.
- OAuth error:null with missing user/session, data+error, absent error field, throw, profile failure after Auth success, and zero-row receipt are not complete login; authenticated partial states must not loop through middleware.
- Backslash/protocol-relative/double-encoded redirects and attacker-controlled Host/Origin must not become callback or recovery targets, including already-authenticated users.
- Signup with email confirmation enabled is not logged in; no ensure-profile/redirect-success without a real session. No client metadata role authority.
- An ordinary password/OAuth session or forged type=recovery flag must not permit recovery update, and an expired/replayed recovery proof must not silently retry outbound calls.

---

## Deliverable boundaries

Task1 is a complete login/return contract deliverable. Task2 is recovery, tested/reviewed separately after Task1 acceptance. Global telemetry/catalog/order/invoice/WhatsApp/report tasks are NOT silently included in either; separate plans will implement their portions of the approved full design.

### Task 1: Unified safe marketing login and profile completion

**Files:**
- Modify: src/lib/marketing-return-path.ts — safe marketing URL/parameter contract.
- Create: src/lib/marketing-auth-flow.ts — pure basket target and callback URL builders plus strict SDK receipt predicates.
- Create: src/lib/marketing-auth-flow.server.ts — session-bound profile completion DAL.
- Modify: src/app/[locale]/(marketing)/pembeli/login/page.tsx and register/page.tsx — OAuth buttons, email/session/confirmation/error states, links.
- Modify: src/components/marketing/sections/CheckoutLoginModal.tsx — same OAuth callback/profile contract, no false signup completion.
- Modify: src/app/auth/callback/route.ts — code exchange, session/profile verification, safe redirect/errors.
- Modify narrowly: src/utils/supabase/middleware.ts — locale-aware marketing route classification, preserve query+session cookies on redirects, sanitize next; partial profile error/recovery pages must remain reachable. No global role/enrollment refactor.
- Modify narrowly: src/middleware.ts — root update-password excluded from marketing i18n rewrites, like forgot-password. Preserve existing i18n/cookie behavior.
- Create: tests/marketing-auth-flow.test.cjs and tests/marketing-auth-middleware.test.cjs.
- Modify only needed regressions: tests/marketing-buyer-account.test.cjs; never weaken existing forbidden destination assertions.
- Create: docs/audit/MARKETING_AUTH_PHASE1_LOGIN.md — source/test evidence and activation prerequisites.

**Interfaces:**
- Retain exports sanitizeMarketingReturnPath(rawNext, options), isSafeActionUrl(url), buildMarketingAuthLink(target, params), adding canonical modules input compatibly.
- Pure helper buildMarketingAuthTarget(input:{next?:string|null;program?:string|null;tier?:string|null;modules?:string|null;selectedmodules?:string|null;locale?:'id'|'en'}):string. Resolve a safe explicit next first; canonical modules is used throughout. Legacy selectedmodules is accepted only when consistent; conflict/invalid selection goes to safe landing/error, never fallback full checkout. No prices accepted.
- Pure helper buildMarketingOAuthCallbackUrl(origin:string,next:string):string constructs /auth/callback?next=... against validated browser origin (no credentials/non-http scheme/path). Server callback redirect origin uses configured NEXT_PUBLIC_SITE_URL in production, validated local-only development fallback; never trusts arbitrary forwarded host/Origin. Do not inspect env values.
- Server helper completeMarketingProfile():Promise<{ok:true;userId:string}|{ok:false;code:'UNAUTHENTICATED'|'PROFILE_UNAVAILABLE';message:string}> uses session createClient, strict auth.getUser receipt, and own users id/role read confirming canonical profile binding; NULL canonical profile role is valid. **Preflight ruling from actual production definitions:** do NOT call ensure_marketing_profile for missing profiles in this deliverable: production guard_users_role rewrites INSERT to siswa, and handle_new_user trusts raw metadata role/default siswa. Return PROFILE_UNAVAILABLE on missing profile, with safe retry after operator DB remediation. Existing valid profile succeeds without mutation. No admin client, role write or metadata promotion. A later reviewed DB contract may enable safe creation; this task cannot infer or fake its readiness.
- Create src/app/[locale]/(marketing)/pembeli/auth-actions.ts if needed as thin use-server completion action wrapping the DAL; export async actions only, no server-only utilities mixed into client bundle. Test directly as an unauthenticated callable endpoint.

- [x] **Step 1: Write failing behavioral tests**
  - Assert canonical modules roundtrip from checkout to login/register/OAuth callback for 1 and50 UUIDs in /en and default locale, no truncation; >50, malformed/duplicate/repeated conflicting selections rejected rather than checkout losing selection.
  - Assert next=//external, /%5cexternal, /\\external, /%2f%2fexternal, mixed/double encodings, control chars and forbidden LMS destination cannot become an external marketing redirect, even in authenticated middleware.
  - Mock real external boundaries only. Execute callback and handlers for OAuth failure, strict data/error envelopes, profile partial failure, and success; assert no signInWithIdToken flow/hardcoded Google client dependency remains at these entrypoints, while Google signInWithOAuth targets actual callback.
  - Test signup without session shows email confirmation and does not call profile completion or claim login success; modal behaves the same. Ensure unexpected exceptions restore loading and display safe messages, never SDK/token content.
  - Middleware mock tests preserve cookies/query/modules/locale, make buyer login profile error reachable, and leave existing LMS routes working. Root /update-password not rewritten by intl.
- [x] **Step 2: Run new tests red**
  Run node --test tests/marketing-auth-flow.test.cjs tests/marketing-auth-middleware.test.cjs. Record actual expectation failures against old code, fix harness errors before counting RED. No product edits yet.
- [x] **Step 3: Implement only the listed contracts and UI integration**
  Minimal helpers/DAL, one OAuth flow and safe errors; profile failure after successful Auth explicitly says session exists/profile incomplete and offers safe retry or sign-out without recreating Auth account. A role NULL buyer is not forced to LMS. Keep mutation receipts strict; no unbounded logs/raw token diagnostics. Runtime signup/OAuth production testing and activation are BLOCKED pending separate DB signup-role remediation; app code/UI or a public env flag cannot fix raw Supabase signup authorization. Document this gate prominently, never claim backend signup security repaired here.
- [x] **Step 4: Verify**
  Run new tests plus node --test tests/marketing-buyer-account.test.cjs tests/marketing-buyer-notifications.test.cjs tests/module-landing-flow.test.cjs tests/module-landing-program-query.test.cjs tests/marketing-security.test.cjs; run nonincremental project tsc and scoped ESLint with bounded timeout. Inspect npm scripts before claiming a full-suite command exists; repo has no standard test script. Do not run unknown live-service scripts. Record errors/timeouts instead of fixing unrelated suites.
- [x] **Step 5: Handoff, no commit**
  Report exact files, red/green commands/log paths, tests and remaining provider/origin/profile RPC/SMTP configuration gates. No live OAuth/browser/email claims. Coordinator snapshot diff + independent probes + review must accept Task1 before Task2 edits begin.

### Task 2: Root password recovery with verified proof and marketing return

**Files:**
- Modify: src/app/(auth)/forgot-password/actions.ts and page.tsx.
- Modify: src/app/(auth)/update-password/actions.ts and update-password-form.tsx; page.tsx only if necessary for safe proof handoff.
- Create: src/lib/password-recovery.server.ts and src/lib/password-recovery.ts.
- Reuse Task1 safe return helpers and configured-origin validation; add a narrowly scoped helper export only if necessary.
- Create: tests/marketing-password-recovery.test.cjs.
- Create: docs/audit/MARKETING_AUTH_PHASE1_RECOVERY.md including private operator email-template setup instructions without keys/actual domain assumptions.

**Interfaces:**
- Retain action signatures resetPassword(prevState,formData) and updatePassword(prevState,formData), extending minimal typed state with safe return link/outcome as needed for useActionState.
- Pure resolveRecoveryReturnPath(rawNext,context:'marketing'|'lms',locale?:'id'|'en'):string returns existing appropriate login page with sanitized marketing next/locale; LMS default /login stays valid but does not accept external or arbitrary LMS destination from buyer.
- Server requestPasswordRecovery(email:string,context): strict result; validate trimmed string/email/length; use configured trusted site origin, call supabase resetPasswordForEmail only once. Respect upstream 429/rate-limit safely; UI cooldown is supplemental, not a distributed limiter. Provider's actual rate-limit/SMTP readiness is an operator gate, not inferred from mocks.
- Server completePasswordRecovery(proof,newPassword,context): strict result with known success/rejected/unknown distinctions. Accept server-verified recovery-specific proof: recommended token_hash passed to auth.verifyOtp({type:'recovery',token_hash}) on submit, bound to returned user plus fresh getUser, followed by updateUser and strict same-user receipt. Ordinary session, client type=recovery, or OAuth exchange success alone are insufficient. Never trust redirectType from client-controlled PKCE verifier storage as recovery authority. If another proof flow is chosen, demonstrate why it is recovery-specific and nonforgeable before implementing.
- Token-hash email-template activation ({{ .TokenHash }}, recovery type/next to existing root route) is a private operator prerequisite; do not alter Supabase config via SDK/MCP. Unsupported legacy/consumed proof displays request-new-link state; never silently permits unproven password update. Do not persist or log recovery codes/tokens. On ambiguous update, advise checking result/requesting new link, no automatic replay of consumed proof.

- [x] **Step 1: Write failing tests**
  Execute actions/DAL with mocked upstream: invalid FormData/File, invalid email, missing/untrusted origin no outbound, valid configured origin+safe next, provider 429 and data/error anomalies. Verify no account enumeration or unsupported fixed60minute email promise.
  Test recovery success, plain logged-in session, forged type flag, missing/replayed/expired proof, user mismatch, data+error, thrown verification/update, missing error, error:null without same-user receipt, and safe next after success. Count outbound calls; unknown does not auto-retry. Success must send marketing users to buyer login context, preserve modules/locale, LMS to /login.
- [x] **Step 2: Run red**
  node --test tests/marketing-password-recovery.test.cjs; confirm real missing-behavior expectations fail before product edits.
- [x] **Step 3: Implement minimal recovery and UI**
  Preserve root routes and unrelated account/password settings. No profile creation/role mutation/grants. Render proof errors generically without reflecting provider error_description/token. Mask account existence, show configuration absence accurately, and prevent form duplicate submits while pending.
- [x] **Step 4: Verify**
  Run recovery tests, Task1 tests and listed account/landing regressions, nonincremental project tsc and scoped lint. Build/route validation only if it can run without external writes/provider calls; report unrelated existing build errors separately. Never fabricate E2E/email delivery or actual provider activation.
- [x] **Step 5: Handoff, no commit**
  Source/offline handoff accepted by coordinator after independent findings and direct TDD fix; one Minor M1 deferred, known checkout baseline failures and lint timeout retained. See workspace task-2-report.md Final and final-fix/. No production/provider/browser approval.
  Report files/diffs, RED/GREEN, exact results and remaining operator configuration gates. Coordinator independently reviews and probes before closing Phase1 source/offline milestone. Full production/account E2E readiness remains blocked until controlled environment/provider tests.

## Self-review and execution rulings

- Coverage: Spec account/return/security requirements are covered by this phase, except durable login telemetry and admin account analytics explicitly scheduled as a later persistence deliverable; not claimed complete now. Other full-design subsystems have separate future plans.
- Five Review Focus classes are pinned to Task1/2 tests above. Strict typed result and canonical modules naming are consistent across tasks.
- User already approved design and phased implementation through coder; do not ask another generic continue question between tasks. Workspace/main-branch consent is a distinct safety choice if needed, not a request to approve product scope again.
- No skill commit/install/cleanup defaults override AGENTS.md. Dirty files are the source baseline. No safe worktree can be reconstructed from HEAD without carrying user edits; do not create a worktree or change branches without consent.
