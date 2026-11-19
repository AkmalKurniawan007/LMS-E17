# Audit: Marketing Auth Phase 1 — Unified Safe Login & Profile Completion

**Status: Offline implemented, unit & UI probes passing. PRODUCTION ACTIVATION BLOCKED. Awaiting review.**
**Date:** 2026-11-04 (Updated: Fix Round 5; latest evidence in section 5)
**Scope:** Task 1 of approved marketing account auth.

---

## 1. Production Blocker Summary & Safety Gates

### Critical Production Blocker:
- Production database catalog reveals:
  - `public.users.role` DEFAULT is `'siswa'`.
  - Trigger `on_auth_user_created` (AFTER INSERT row) executes `public.handle_new_user()` which assigns `COALESCE((NEW.raw_user_meta_data->>'role')::public.user_role, 'siswa'::public.user_role)`.
  - Trigger `on_marketing_signup` (AFTER INSERT row) executes `public.handle_marketing_signup()`, but its `role NULL` INSERT uses `ON CONFLICT DO NOTHING`, leaving the role set by `handle_new_user` intact.
  - `public.guard_users_role()` trigger rewrites non-admin INSERTs to `'siswa'`.
- **RULING:** Application UI, client-side metadata filtering, or public environment variable flags **CANNOT** repair backend Supabase Auth signup authorization vulnerabilities.
- **GATE:** Live production testing, real user account registration, live browser authentication, and Google OAuth activation are **STRICTLY BLOCKED** until the operator reviews and applies a database trigger/role remediation patch.
- No live Auth or DB network requests were executed during this task. Zero claims of live provider, browser, or SMTP signup verification.
- Valid historical siswa accounts must not be inferred as illegitimate or mass-demoted.

### Profile Completion DAL Contract:
- `completeMarketingProfile()` in `src/lib/marketing-auth-flow.server.ts` performs a **strictly read-only** check against the user's canonical `public.users` row.
- **`ensure_marketing_profile` is NOT invoked.** Calling this RPC under the current database triggers risks promoting marketing buyers to `siswa`.
- Missing profiles return `{ ok: false, code: 'PROFILE_UNAVAILABLE' }`. The UI presents a safe partial state with retry or sign-out options without deleting the Auth account or re-running signup mutations.
- Database query exceptions during profile lookup after valid Auth are mapped to `PROFILE_UNAVAILABLE` (not `UNAUTHENTICATED`).
- Existing profiles with `role = NULL` (canonical buyer) or `role = 'siswa'` succeed safely without mutation.

---

## 2. Modified & Created Files (Fix Round 2)

1. **`src/lib/marketing-return-path.ts`** (Modified)
   - Canonical `modules` parameter preserved up to 50 UUIDs without truncation.
   - Legacy `selectedmodules` UUID tokens canonicalized to `modules`. Legacy non-UUID slugs rejected safely with `error=invalid_selection`.
   - Repeated variants (`modules=A&MODULES=B`) and cross-parameter conflicts flagged with `error=invalid_selection`.
   - Invalid or conflicting selections on `/checkout` routed to allowlisted non-checkout landing `/belajar-mandiri/[program]?error=invalid_selection`.
   - Raw query `error` parameter cannot overwrite the `error=invalid_selection` marker.
   - `buildMarketingAuthLink` canonicalizes valid selections to `modules` and retains invalid selections as `error=invalid_selection`.
   - Retains strict open-redirect sanitization against protocol-relative URLs (`//`, `/\\`, `/%5c`, `/%2f%2f`), control characters, null bytes, and LMS escalation routes (`/admin`, `/mentor`, `/siswa`, `/api/`, `/auth/`).

2. **`src/lib/marketing-auth-flow.ts`** (Modified)
   - Pure functions with zero side-effects and zero DB dependencies.
   - `normalizeModuleSelection`: shared contract validating UUID format, uniqueness, max 50 bound, case-insensitivity, and cross-consistency between canonical and legacy inputs.
   - `buildMarketingAuthTarget`: resolves safe explicit `next` first with conflict validation; routes junior/self_paced with modules to landing; rejects conflicts or invalid selection markers to `/belajar-mandiri/[program]?error=invalid_selection`, never full checkout. Discards prices.
   - `buildMarketingOAuthCallbackUrl`: constructs `/auth/callback?next=...` against validated browser origin (http/https scheme only, no credentials, no path, no query/fragment).
   - Strict predicates:
     - `isSessionValid`: enforces non-empty `access_token` and `refresh_token`, finite positive `expires_in`, `token_type === 'bearer'`, and matching `user.id`.
     - `isAuthReceiptValid`: verifies Auth SDK envelope (`data.user.id`, `error === null`).
     - `isSignInReceiptValid`: verifies `signInWithPassword` receipt has `error === null`, valid user, and valid session.
     - `isSignUpReceiptValid`: distinguishes explicit `session === null` (confirmation required) vs valid session vs malformed receipt.
     - `isOAuthInitReceiptValid`: verifies `signInWithOAuth` receipt has `error === null`.
     - `isProfileReceiptValid`: verifies public.users profile envelope (`id === expectedUserId`, `role` in `null/admin/mentor/siswa`, `error === null`).

3. **`src/lib/marketing-auth-flow.server.ts`** (Modified)
   - `completeMarketingProfile()` DAL helper with `server-only`.
   - Uses session `createClient` from `@/utils/supabase/server`.
   - Strict `getUser()` receipt check (`error === null`, user ID non-empty); auth failure throws map to `UNAUTHENTICATED`.
   - Profile query exceptions after verified Auth map to `PROFILE_UNAVAILABLE`.
   - Read-only lookup in `public.users(id, role)`. Does NOT call `ensure_marketing_profile` or mutate records.

4. **`src/app/[locale]/(marketing)/pembeli/auth-actions.ts`** (Created)
   - Thin `use server` action wrapper exporting `completeMarketingProfileAction()`.
   - Direct unauthenticated call verified to return typed rejection `{ ok: false, code: 'UNAUTHENTICATED' }`.

5. **`src/app/[locale]/(marketing)/pembeli/login/page.tsx`** (Modified, CRLF restored)
   - Replaced Google ID-token / `@react-oauth/google` dependency with native Supabase PKCE `signInWithOAuth` targeting `/auth/callback?next=...`.
   - Binds profile completion action result `userId` to authenticated sign-in identity.
   - Method-appropriate receipt validation with safe generic errors and loading restoration.
   - Signout errors/throws handled gracefully without false logout UI.
   - English forgot-password link uses real root route `/forgot-password`, retaining localized target.
   - Partial profile unavailable error state with retry and sign-out without creating new Auth accounts.

6. **`src/app/[locale]/(marketing)/pembeli/register/page.tsx`** (Modified, CRLF restored)
   - Validates signup receipt: unconfirmed signup (`session: null`) displays confirmation notification without calling profile completion or navigating.
   - Immediate session verifies canonical profile and binds identity; missing profile enters persistent partial profile state with retry and sign-out, hiding/disabling signup form.
   - Safe generic errors and loading restoration on OAuth errors/throws.

7. **`src/components/marketing/sections/CheckoutLoginModal.tsx`** (Modified, CRLF restored)
   - Resolves effective modules without discarding conflict between canonical and legacy parameters.
   - Binds signin/signup identity to profile completion action result.
   - Handles unconfirmed signup (`session: null`) safely.
   - Enters partial profile state with retry and signout on `PROFILE_UNAVAILABLE`.

8. **`src/app/auth/callback/route.ts`** (Modified, CRLF restored)
   - Fails closed with HTTP 500 if production redirect origin is unconfigured or invalid.
   - Validates required SDK Session fields and binds session identity to exchange `user.id`, `getUser()`, and canonical profile.
   - Recoverable error redirects to localized login page.

9. **`src/utils/supabase/middleware.ts`** (Modified, CRLF restored)
   - Normalizes `/en` or `/id` prefix before route classification.
   - Preserves all refreshed/session and idle cookies on every redirect response via `redirectWithCookies`.
   - Excludes auth pages with `error` or `reason=idle` from immediate authenticated redirection loop.
   - Strictly sanitizes `next` query parameter.

10. **`src/middleware.ts`** (Modified, CRLF restored)
    - Excluded root `/update-password` from marketing i18n rewrites, matching `/forgot-password`.

11. **`tests/marketing-auth-flow.test.cjs`** (Modified)
    - Current Node test count: 95 (89 leaf cases + 6 grouping tests), covering module selection normalization, return paths, target builders, receipt predicates, DAL contracts, route handler rules, identity bindings, and independent path/query/outer-context reconciliation.

12. **`tests/marketing-auth-middleware.test.cjs`** (Modified)
    - Current Node test count: 6 (5 behavioral cases + 1 grouping test), verifying route classification, next parameter sanitization, cookie preservation, and partial state reachability.

13. **`tests/marketing-auth-ui.test.cjs`** (Modified)
    - Current Node test count: 78 (72 leaf probes + 6 grouping tests). These are mocked component-handler & render-state probes (offline harness without DOM/real React lifecycle), covering:
      - Login page: root forgot-password localized link, malformed envelope rejection, signIn/action ID mismatch rejection entering recovery, valid session navigation, OAuth loading restoration, signout failure retaining partial recovery.
      - Register page: confirmation-pending without session, malformed signup rejection, immediate session with missing profile entering partial recovery sequence bound to initial ID, OAuth failure/throw restoring loading, executed locale crosslink roundtrip preserving valid selections in id/en, invalid modules crosslink carrying rejection landing.
      - CheckoutLoginModal: conflicting query selection safe rejection, sign-in identity mismatch, confirmation-pending signup, missing profile partial recovery with retry identity binding.
      - Boundary probes strengthened in fix5: All 3 signout handlers (Login, Register, Modal) execute malformed `{}`, error object, throw, and success `error: null`; failures assert fresh enabled retry/signout controls after re-render, generic error text, no navigation, and preserved partial state. Register/modal retain signupCount 1 and hidden forms on failure; success restores forms and removes retry without recreating signup or closing/navigating checkout.
      - Executed login->register->submit chain captures actual signup `options.emailRedirectTo` for 1 and 50 UUIDs in id/en, asserting `/auth/callback`, exact decoded localized `next`, all IDs, and agreement with completion push. Modal OAuth error/malformed/throw/valid and prop/query conflict probes remain.
      - Register AND actual modal execute both initial malformed completion (`ok: 'yes'`) and initial wrong-ID completion after signup A; each refuses malformed retry and identity B, then accepts A with original localized target. Fresh render assertions verify hidden form, enabled retry, no premature close/navigation, and signupCount 1 at each stage.
      - 48 executed context-matrix cases compare page completion push, actual OAuth `redirectTo` decoded `next`, rendered crosslink `next`, and actual authenticated middleware consumption of that `next` (default/en/id; next containing the same 50 IDs or omitting modules).

14. **`tests/marketing-buyer-account.test.cjs`** (Modified)
    - Narrowly updated stale legacy non-UUID assertions to safe rejection while preserving all forbidden-destination assertions.

---

## 3. Historical Fix Round 3 Test Evidence (superseded by section 5)

```
Coordinator Independent Probes (/tmp/e17-auth-fix2-independent.cjs + /tmp/e17-auth-fix3-extra.cjs):
- 28 total probes, 28 PASS, 0 FAIL (100% PASS).
Log Paths: /tmp/e17-auth-fix3-independent-19.log, /tmp/e17-auth-fix3-independent-extra9.log

Covering Suite Summary:
- tests/marketing-auth-flow.test.cjs:        58 PASS, 0 FAIL
- tests/marketing-auth-middleware.test.cjs:   6 PASS, 0 FAIL
- tests/marketing-auth-ui.test.cjs:          19 PASS, 0 FAIL
Total Covering: 83 tests, 83 PASS, 0 FAIL (100% PASS).
Log Path: /tmp/e17-auth-fix3-covering.log

Regression Suite Summary:
- tests/marketing-auth-flow.test.cjs:        58 PASS, 0 FAIL
- tests/marketing-auth-middleware.test.cjs:   6 PASS, 0 FAIL
- tests/marketing-auth-ui.test.cjs:          19 PASS, 0 FAIL
- tests/marketing-buyer-account.test.cjs:    23 PASS, 0 FAIL
- tests/marketing-buyer-notifications.test.cjs: 19 PASS, 0 FAIL
- tests/module-landing-program-query.test.cjs:   5 PASS, 0 FAIL
- tests/marketing-security.test.cjs:         53 PASS, 0 FAIL
- tests/module-landing-flow.test.cjs:        44 PASS, 1 FAIL (5.2 pre-existing baseline)
Total Regression: 220 tests, 218 PASS, 2 FAIL (1 leaf failure in 5.2 + its parent suite 5).
Log Path: /tmp/e17-auth-fix3-regression.log

TypeScript Compile (tsc --noEmit --incremental false):
- PASS (0 errors).
Log Path: /tmp/e17-auth-fix3-tsc.log

Scoped ESLint:
- Exit code 124 (timed out after 90s).
Log Path: /tmp/e17-auth-fix3-eslint.log
```

---

## 4. FIX ROUND 4 Resolution Evidence

**Date:** 2026-11-04 (Fix Round 4)
**Implementer:** coder (nine-router/pi subagent)

### Applied Fixes:
1. **Modal Props vs Legacy/Canonical Query Basket Reconciliation (`CheckoutLoginModal.tsx`, `marketing-return-path.ts`):**
   - Reconciles `modulesProp` with parsed query basket BEFORE precedence via `reconcileModalBasket`.
   - Prop A vs query B (legacy `selectedmodules` or canonical `modules`) rejected to safe non-checkout landing with `invalid_selection`.
   - Explicit blank prop `""`, whitespace, and malformed props rejected with `invalid_selection`. Matching selections and 50 UUIDs pass.
2. **Shared Compatible-Context Explicit-Next Basket Reconciliation (`marketing-return-path.ts`, `marketing-auth-flow.ts`):**
   - Implemented `reconcileAuthContext` shared between `buildMarketingAuthTarget` and `buildMarketingAuthLink`.
   - Safe explicit routing priority preserved when outer context and next context are compatible.
   - Differing explicit programs (e.g. outer `p` vs next `q`) or non-equivalent tiers (e.g. `junior` vs `complete`) rejected to safe non-checkout landing with `invalid_selection`. Never attaches outer modules to conflicting target.
3. **Strict Completion Success Receipt & Persistent Recovery State (`register/page.tsx`, `login/page.tsx`, `CheckoutLoginModal.tsx`, `marketing-auth-flow.ts`):**
   - Enforced `isCompletionSuccessReceipt` (`res.ok === true && typeof res.userId === 'string' && res.userId.trim() !== ''`) across all initial and retry completion callsites.
   - Truthy non-boolean `ok` (e.g. `{ ok: 'yes' }`) rejected.
   - Initial signup identity mismatch (`profileResult.userId !== authUserId`) enters persistent recovery state (`profileUnavailable: true`), hiding the signup form and maintaining `signupCount === 1`.
   - Recovery UI text genericized ("Profil Belum Terverifikasi", no operator processing claims).
4. **Mocked Component-Handler & Render-State Probes (`tests/marketing-auth-ui.test.cjs`):**
   - Historical fix4 count: 21 leaf probes. Fix5 below strengthens the formerly incomplete post-action assertions, captures email callback options, and actually executes both initial completion-failure variants in register and modal. Do not treat the historical count as current verification.

---

## 5. Fix Round 5 — Historical Offline Evidence (latest checkpoint: Section 6)

### Localized source correction
- Only `reconcileAuthContext` in `src/lib/marketing-return-path.ts` changed at runtime. It derives path program and query program independently, strips either `/en` or `/id` only at segment boundaries, and rejects their contradictions before reconciliation with outer context. Both `/belajar-mandiri/[program]` and `/program/[program]` are covered, including encoded slugs.
- Modular routing implies junior; a conflicting query tier cannot mask it. Equivalent `self_paced` remains compatible. Compatible explicit routing retains exact module IDs. Target and crosslink continue sharing the same reconciler; no catalog, DAL, cookie/origin, role, or checkout rewrite.
- Test matrix covers compatible checkout program/tier, incompatible program/tier, modular/program path-query contradictions, encoded program routing and modular-tier contradiction. Each success retains explicit path and exact 50 IDs; each rejection has `invalid_selection` and is non-checkout.
- Full rejected crosslinks intentionally stay reachable (middleware HTTP 200 due to outer `error`). The matrix asserts this, then separately passes the link's exact `next` to an authenticated next-consuming request and asserts the real HTTP 307 destination agrees. This is not a claim that full error crosslinks immediately redirect.

### Executed results (counts include Node grouping/parent tests)
| Verification | Result | Log |
| --- | --- | --- |
| Initial focused source RED, before runtime edit | exit 1; 31 tests, 13 pass / 18 fail (17 leaf failures + parent) | `/tmp/e17-auth-fix5-context-red.log` |
| Same initial focused tests GREEN | exit 0; 31/31 pass | `/tmp/e17-auth-fix5-context-green.log` |
| Strengthened existing UI assertions, already-working behavior | exit 0; 10/10 pass; no invented RED | `/tmp/e17-auth-fix5-ui-strengthened.log` |
| Boundary probes including new 48-case context matrix | exit 0; 59/59 pass | `/tmp/e17-auth-fix5-ui-matrix.log` |
| Covering: flow + middleware + UI | exit 0; **179/179 pass** (95 + 6 + 78) | `/tmp/e17-auth-fix5-covering.log` |
| Scoped regression: original 8 files | exit 1; **314 pass / 2 fail**, 316 total | `/tmp/e17-auth-fix5-regression.log` |
| `timeout 180s node node_modules/typescript/bin/tsc --noEmit --incremental false` | exit 0; no diagnostics | `/tmp/e17-auth-fix5-tsc.log` |
| Scoped ESLint, 90 seconds | exit 124; timed out, no lint-pass claim or guessed cause | `/tmp/e17-auth-fix5-eslint.log` |

Six additional encoded-contradiction cases were added after the initial RED/GREEN; the final covering/regression runs include all 36 focused leaf context cases plus their grouping test. The scoped failures are the unchanged known `module-landing-flow.test.cjs` **5.2 Modular tier order submission is strictly BLOCKED at handler and button level**, plus parent **Suite 5**. No other scoped failure occurred. Exact commands, lint scope, and changed-file list are appended to `task-1-report.md`.

### Independent-probe limitation after interrupted session
- Attempts to rerun `/tmp/e17-auth-fix2-independent.cjs`, `/tmp/e17-auth-fix3-extra.cjs`, `/tmp/e17-auth-fix4-extra.cjs`, and optional `/tmp/e17-auth-fix5-extra.cjs` with `"$PWD" "$PWD"` each exited 1 with `MODULE_NOT_FOUND`: those pre-interruption files are absent in the resumed environment. No probe assertions ran. Logs: `/tmp/e17-auth-fix5-independent-19.log`, `...-independent-extra9.log`, `...-independent-extra7.log`, `...-independent-context5.log`.
- The previously reported 35 PASS are historical coordinator evidence, NOT a new fix5 rerun. Independent review/rerun remains pending; do not infer success from missing scripts.
- The pre-interruption snapshot `/tmp/e17-auth-fix5-before.zrgxfg2f` is also absent now. No snapshot was modified or recreated, and no byte-for-byte snapshot comparison is claimed. Existing user changes and CRLF runtime pages were not edited during this round.
- No real browser/Auth/OAuth/email/SMTP, network/DB, secret/configuration, installation, commit, push, migration, or deploy verification was performed. Production activation remains blocked by the existing DB signup-role gate. At that checkpoint evidence was offline-only and awaiting coordinator acceptance.

## 6. Direct takeover — final Task1 source corrections

The user authorized OpenAI implementation to reduce repeated coder rounds. A fresh reviewer of the durable 19-file checkpoint found two Important gaps (`takeover-checkpoint/task1-review.md`, CHANGES REQUIRED; static only). OpenAI verified and corrected them in one direct TDD pass, without pretending the historical reviewer verdict was APPROVED:

- Authenticated buyer login/register now reconcile the **original outer query plus next** through the page's shared parser/target, before middleware skips the page. Compatible basket/context preserves every ID; conflicting program/tier/modules and repeated/invalid selection reject to a non-checkout target. Error/idle recovery bypass and session/idle cookies remain; unrelated LMS/default-role routing is preserved.
- Immediately after strict Auth signup success, register and modal mark the initiating user's profile unresolved **before** awaiting completion. A rejected browser-to-server-action transport leaves persistent recovery, signup form hidden, retry/sign-out enabled, and no navigation/close or repeated signup. Retry malformed/wrong-ID results remain rejected; matching ID succeeds. Modal sign-in completion has the same protection.
- Fresh covering **289/289 PASS**; executed original-query matrix default/en/id × login/register × 1/50 IDs × eight scenarios, plus register/modal throw→malformed→wrong-ID→matching-ID state sequences. Durable evidence: `takeover-task1-fix/red.log` and `green.log` under the Phase1 workspace. All three edited runtime files retain CRLF.
- Coordinator accepted this corrected source-contract gate using the independent findings and executed regressions, not another coder/re-review loop. Final Phase1 combined regression: **424 PASS / 2 unchanged baseline FAIL**, 426 total (same 5.2 leaf and Suite5 parent). Nonincremental TypeScript exit0. Recovery's scoped lint timed out90s; no full Phase1 lint-clean claim.
- Root recovery source/offline evidence is separately documented in `MARKETING_AUTH_PHASE1_RECOVERY.md`. No SQL/production activation, real browser/Auth/email/payment call, deployment, install or commit occurred. Broader marketing completion is not implied.

