# Marketing Auth Task 1 Fix Round 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve remaining Task 1 review findings without adding personal-data fields or activating production signup.

**Architecture:** Retain the existing Supabase session-bound read-only profile DAL and trusted callback origin. Centralize method-appropriate Auth receipt validation and module-selection normalization, then use them consistently in callback, login/register, modal, and cross-links. Existing profile completion means verifying a canonical users row, not requiring more personal information.

**Tech Stack:** Existing Next.js/next-intl, React, Supabase SSR, TypeScript, offline Node CJS tests; no new dependencies.

**Spec:** `.superpowers/sdd/2026-11-04-marketing-account-auth-phase1/task-1-brief.md`, supplemented by the fix-round-2 brief in that directory and the scoped re-review findings in this conversation. This repairs the previously approved Task 1, not Task 2 or a new registration feature.

## Global Constraints
- User authorized fixes in the current dirty checkout; preserve all prior work. Selected byte snapshot: `/tmp/e17-auth-fix2-before.mwn_jdbj`; review against this snapshot, NOT HEAD.
- No commits/push/reset/deploy/DB migrations, dependencies, secrets/.env/auth stores/src/data reads, or real DB/Auth/network requests.
- Production signup/Google/SMTP activation remains BLOCKED by the documented DB role-authority issue. No ensure_marketing_profile, profile INSERT, admin client, role writes, or metadata promotion.
- Canonical buyer role NULL remains valid; existing profile lookup stays read-only and session-bound. No unrelated LMS role/enrollment or checkout/order rewrite.
- Preserve CRLF in existing login/register/modal/callback/middleware files.

## Review Focus
- Empty or wrong-user sessions must not pass callback or UI success; use actual Session fields, not truthiness.
- Missing error/session properties must not look like successful login or confirmation-pending signup.
- Cased/repeated/conflicting selections must never be silently selected or dropped by cross-links or modal precedence.
- One and 50 valid UUIDs in canonical/legacy inputs must roundtrip in both locales, canonicalized to modules.
- Partial-profile retries/signout must never re-run signup or reflect provider/token payloads; recovery links must point to the existing root route.

### Task 1: Complete remaining authentication fixes (single coupled review gate)

**Files:** Existing Task 1 helpers/DAL, callback, login/register, CheckoutLoginModal, auth-actions; narrow middleware only if tests expose a regression; `tests/marketing-auth-flow.test.cjs`, `tests/marketing-auth-middleware.test.cjs`, optional new `tests/marketing-auth-ui.test.cjs`, necessary stale selection assertions in `tests/marketing-buyer-account.test.cjs`; audit and report. Do not change checkout/order consumers to mask defects.

**Interfaces:** Retain public return-path/helper APIs. Add typed receipt predicates as needed for password/exchange success, signup with explicit null session vs valid session, and OAuth initiation. A valid Session requires nonempty access_token/refresh_token, finite positive expires_in, token_type='bearer', and user.id matching receipt.user.id. Bind verified getUser and canonical profile to that same ID; bind completion-action userId to the initiating UI identity. No JWT decoding or token logging.

- [ ] Add regression tests first, and run them RED against fix1. Pin malformed session {}, mismatched session.user, missing error, empty signup ID, missing signup session, action-ID mismatch, malformed OAuth result, no-session valid confirmation, partial-profile recovery, and root forgot-password link.
- [ ] Add selection tests first: case-insensitive key normalization; repeated variants rejected; canonical/legacy conflicts retained as rejection through cross-links and modal; invalid modules never become full checkout; valid legacy UUIDs become canonical modules in explicit next and 50-item roundtrips. Legacy non-UUID slugs cannot be resolved without a catalog: reject safely rather than passing them to checkout. Update only stale legacy-preservation expectations, retaining all forbidden-destination assertions.
- [ ] Implement validators and one shared selection contract. Invalid/repeated/conflicting selection goes to an allowlisted non-checkout landing with an invalid_selection marker that raw error cannot overwrite. Outer selection must not contradict explicit next; valid next has routing priority without silently erasing a provided basket. UUID IDs compare case-insensitively; consistent aliases represent the same selected IDs. Preserve all 1–50 IDs, reject duplicates and >50.
- [ ] Integrate strict receipts into callback/login/register/modal. Use generic safe errors, restore loading on rejected receipts/throws, allow confirmation-pending only for valid signup user with session explicitly null. Missing canonical profile offers read-only retry and signout on register/modal as on login; hide/disable signup while in partial-profile state. A failed signout must not claim success. Map profile lookup throws after verified Auth to PROFILE_UNAVAILABLE rather than pretending the user is logged out.
- [ ] Fix English forgot-password link to existing `/forgot-password`, retaining the localized safe next (derive target from context if needed). Do not create recovery pages or implement Task 2.
- [ ] Execute actual callback GET, updateSession, thin unauthenticated server action, and React handler/render-state tests. Mock external boundaries only; do not stub helpers under test. Use synthetic complete Auth receipts. Static assertions are only for static invariants. Include cookie, default/en locale, 1/50 UUIDs, negative SDK receipts, and safe failure state coverage.
- [ ] Run known offline scoped tests, nonincremental tsc, and bounded scoped ESLint. Preserve/report known module-landing-flow 5.2 leaf+parent baseline failure; do not weaken it. No full-suite/ready claims from regex or report alone.
- [ ] Update audit accurately and append fix-round-2 evidence/report with exact commands, counts, log paths, files, and remaining production blocker. Main coordinator reviews snapshot diff and verifies independently before acceptance.
