# Web Marketing v0.5 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement task-by-task. Checkboxes track the work. The repository's AGENTS.md and the spec's §10 govern delegation, scope, test data, and permissions. Do not commit.

**Goal:** Verify and improve buyer signup/login/Google, email-link password recovery, and the existing Account/My Classes handoff, with coordinator-run offline checks.

**Architecture:** Reuse the existing Supabase account, verification/return-path helpers, existing link-recovery sender and completion form, and existing buyer-facing pages. LMS is a regression/authorized destination, not a new implementation surface. Keep automated and real-delivery evidence separate.

**Tech Stack:** Next.js 16.3.3 App Router, next-intl, Supabase Auth, React 19, Node's existing offline CJS tests.

**Spec:** [Web Marketing v0.5](../specs/2026-11-27-login-daftar-google-design.md)

## Global Constraints

- Respect all spec §10 rules; read `AGENTS.md` and installed Next guides. No live services, secrets, `.env*`, private exports, or student files. No account creation on live providers, DB migrations, new config, deploy, worktree, commit, push, or data changes without separate approval.
- Preserve pre-existing changes on current feature branch. In particular do not edit `src/proxy.ts`, `src/lib/marketing-catalog.server.ts`, unrelated Marketing UI, or `supabase/` as a shortcut. Use synthetic/offline fixtures; do not run `next dev` in the actual checkout where it could load environment files.
- Two entrances, one identity; canonical profile and existing access on the server, not claims supplied by the browser. No new role, LMS feature, package rule, payment behavior, provider, dependency, or public profile. No reduction in password/OTP protections.
- Run baseline, then RED/green on actual changed behavior, then coordinator diff/test review. Follow working existing behavior with regression checks instead of rewriting it. Record blockers, not fake successes. Finish UAT only after reviewed implementation and with separately approved test services; coordinator runs the local commands.

## Review Focus

- Email scanner opens link before buyer: GET must not consume proof; invalid, expired or used link cannot update password. Task 1.
- Shared Recovery sender also supports already-signed-in security settings and LMS. Do not remove existing code-delivery support from their template or change those semantics. Task 1/3.
- Email or Google signup cannot gain LMS role/credentials; locale/full module basket survives `next`, arbitrary privileged/external paths do not. Task 2.
- Active checkout placement and tier permissions can diverge. Use existing authoritative LMS guard; neither a purchase nor an active-card label is authorization. Task 3.
- Checkout focus after opening, Tab/Shift+Tab and close, and Akun Saya ownership are behavior, not just visual formatting. Tasks 2/3.

## Task 1 — Web Marketing Lupa Kata Sandi uses a link (U10)

**Files:** `src/app/[locale]/(marketing)/pembeli/lupa-password/page.tsx`; if needed `src/messages/{id,en}.json`, `src/lib/password-recovery.ts` for localized return links only, `src/app/(auth)/update-password/*` only if the existing flow needs a proven compatible fix; `tests/marketing-password-recovery.test.cjs`. Preserve `pembeli/lupa-password/actions.ts`'s `requestRecoveryCodeAction(email, next, locale)` for `AccountSecurityClient`. Existing `requestPasswordRecovery(email, {context, next, locale})` builds the origin-checked email request; `completePasswordRecovery(proof, newPassword, input)` authorizes the actual update from verified recovery proof only. Do not change the Auth template/config here.

- [ ] Add offline regression that localized buyer recovery uses link request/neutral acknowledgement, no input for email OTP or new password there, safe return context/locale survives, and tests existing link completion denial and valid POST. Run `env -i PATH="$PATH" HOME="$HOME" node --test tests/marketing-password-recovery.test.cjs` and capture the new expected failure.
- [ ] Make the existing localized entry request the shared secure link, not run the code-entry flow. Reuse localized UI where practical, and existing `/update-password` completion; keep explicit user POST, signed one-time recovery proof, no referrer, no auto-update or weaker password rule, neutral existence response, rate-limit/error UX, no token leaks. Do not change recovery behavior for LMS or logged-in account/security controls. Check link-template contract from code/docs; report any real-template prerequisite, do not install it.
- [ ] Run `env -i PATH="$PATH" HOME="$HOME" node --test tests/marketing-password-recovery.test.cjs tests/marketing-otp-account.test.cjs tests/marketing-auth-ui.test.cjs tests/marketing-buyer-account.test.cjs`. Report RED/green, files and any existing baseline failures or out-of-scope dependencies.

## Task 2 — Buyer signup/login/Google, accessible checkout (U1–U4, U8–U9)

**Files to inspect/target only as needed:** `src/app/[locale]/(marketing)/pembeli/{login,register}/page.tsx`, `pembeli/auth-actions.ts`, `src/app/(auth)/login/{page.tsx,actions.ts}`, `src/app/api/auth/google/{route.ts,callback/route.ts}`, `src/utils/supabase/middleware.ts`, `src/lib/{marketing-auth-flow,marketing-auth-flow.server,marketing-return-path,lms-auth-redirect,google-oauth.server,marketing-otp}.ts`, `src/components/marketing/{MarketingHeader,sections/CheckoutLoginModal}.tsx`, `src/messages/{id,en}.json`. Do not modify recovery contracts from Task 1 except for a documented integration defect. Reuse canonical authenticated profile/role and safe return-path helpers.

- [ ] Capture RED cases for missing spec behavior using `tests/marketing-auth-{flow,ui,middleware}.test.cjs`, `tests/google-direct-oauth.test.cjs`, and `tests/lms-login-auth.test.cjs`. Keep successful existing scenarios; spot-check `tests/marketing-signup-db-patch.test.cjs` for profile contract, which alone is source-level evidence. No SQL deployment or role rewrite.
- [ ] Verify email path stays inactive until OTP verifiably succeeds, enables correction/resend with limits, no fake success. Verify Google receipt's verified email plus authoritative account identity, no untrusted account linking or forced additional OTP. Keep exact safe program/paket/modul and locale; same allowed post-login results for both entrances, staff dashboards, buyer Kelas Saya fallback; preserve 12h idle rate/session policies. Scope to demonstrated deficits. Keep known duplicate-email assistance without role/provider detail. Change header text and ensure modal keyboard focus, associated labels, live errors, Escape and restoration. No redesign.
- [ ] Run relevant touched suites, including `tests/marketing-signup-db-patch.test.cjs`, `tests/marketing-otp-account.test.cjs`, `tests/midtrans-checkout-ui-security.test.cjs`, plus Task 1 integration regressions. Distinguish offline profile tests from DB-engine proof. If baseline migration required, report blocker rather than replaying SQL.

## Task 3 — Kelas Saya / Akun Saya boundaries (U5–U8, U11)

**Files:** `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx`, `src/app/(lms)/(dashboard)/siswa/courses/page.tsx` (read existing destination), `src/app/[locale]/(marketing)/pembeli/akun/{page.tsx,AccountFormClient.tsx,AccountSecurityClient.tsx,actions.ts}`, `src/lib/{marketing-account.server,learner-cards.server}.ts` and `src/utils/marketing-auth.ts` (read/reuse). Regress with `tests/marketing-buyer-account.test.cjs`, `tests/marketing-learning-access.test.cjs`, `tests/midtrans-fix1-auth-cards.test.cjs`, `tests/midtrans-learning-rights.test.cjs`.

- [ ] Add RED regression for A11’s active card dead CTA and verify emitted link points to an existing authorized class destination, with no link granting access to an unplaced or Package-1-only buyer. Verify ownership guards on Akun Saya and no active credential changes outside Auth verification.
- [ ] Apply the smallest CTA repair under the existing authority; no new LMS route or batch policy. Keep Akun Saya private and fix only proven defects within spec (e.g. form labels), preserve email/Google controls and links. Assert own data remains own after reloading.
- [ ] Run scoped tests, including unchanged U7/U10 account identity and legacy access. Review ID and EN behavior and lack of extra/hidden privilege.

## Task 4 — Offline autopilot and evidence

**Files:** `package.json` only if a dedicated single-command script is useful (no new dependencies); verification artifacts in plan's git-ignored `.superpowers/sdd/2026-11-27-web-marketing-v05/`. No persistent worker or scheduler.

- [ ] Run scoped offline suites in one invocation under a clean process environment; optionally expose the same invocation as `test:marketing-auth` if it only uses existing suites. No backend/browser setup required from user for offline suite. Review final diff against saved dirty baseline; run scoped TypeScript and whitespace review and report out-of-scope baseline failures without modifying them.
- [ ] If safe existing isolated browser fixture can run without `.env*` / credentials, use it for keyboard and journey smoke. Never substitute it for real email/Google; no local backend setup that changes external state. Actual test inbox/client/baseline unavailable → mark affected UAT blocked and state one next prerequisite. Do not create/enter credentials or configure external providers on user’s behalf without explicit authorization.
- [ ] Final U1–U11 status matrix: executed commands and counts, source/mock/DB/browser/email distinction, unresolved audit items. No commit, release, or payment activation.
