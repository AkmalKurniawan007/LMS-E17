# B23 Login and Checkout Display Fixes Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for this inline follow-up. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let ordinary dummy buyer login reach the requested checkout and display the package sale price when there is no discount.

**Architecture:** Keep Server Action POSTs on the exact buyer login/register routes rather than applying a navigation redirect after session creation. The action still verifies the authenticated user. Reuse the existing discount predicate to pick the checkout display price only.

**Tech Stack:** Next.js 16 App Router, Supabase SSR, React, Node test, isolated Chromium fixture.

**Spec:** [B23 diagnosis](../../audit/2026-11-22-marketing-backlog-b23-dummy.md#diagnosis-ulang-chromium--next-webpack-loopback-dummy)

## Constraints

Do not touch session validation, Next route matcher, idle timeout, LMS redirects, checkout access guard, amounts/quotes, or order writes. Do not use a new auth URL, ask users to use `reason=idle`, or change the fixture to hide an app bug. Preserve dirty files, dependencies, workbook statuses and no commit/push/deploy. Browser uses loopback only and never submits checkout.

### 1. Keep marketing authentication POSTs on the auth route

- [x] Extend the dedicated harness `tests/marketing-auth-middleware.test.cjs`: authenticated POST to exact login/register stays on route with the response cookies; GET still redirects to sanitized checkout; checkout/LMS protection and stale-session behavior remain.
- [x] Run regression RED on `src/utils/supabase/middleware.ts` (POST 307 instead of 200). Add a method guard only to the already-signed-in buyer-auth redirect; not an authorization bypass.
- [x] Run GREEN for marketing auth and relevant LMS login tests, and check the idle control in Chromium.

### 2. Display the correct bundle line price

- [x] Extend `tests/marketing-checkout-reliability.test.cjs`: render bundle summary with `original_price=0`, absent value, and valid pre-discount price; assert Total Payment stays at the sale price and a genuine discount still shows its original price.
- [x] Run RED against the original display; then update only the displayed amount in `src/app/[locale]/(marketing)/checkout/page.tsx` using `isDiscounted`. Run GREEN for all cases and scoped checkout regressions.

### 3. Verify complete flow without an order

- [x] Run a fresh verified private Next/Webpack mirror with only the intended source changes, repeat ordinary `/en` buyer login with both forms of `next`, and verify same-tab checkout, full package and nonzero line/total in Chromium. Keep idle/direct as controls, and do not click consent or submit.
- [x] Inspect the diff against the private pre-change snapshot, record actual tests in the linked B23 report, and stop owned listeners. B23 acceptance remains pending user retest.
