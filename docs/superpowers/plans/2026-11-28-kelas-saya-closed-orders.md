# Kelas Saya: sembunyikan pesanan terminal Implementation Plan

> For agentic workers: use subagent-driven development, with tests first. Do not commit or deploy.

**Goal:** Keep verified expired or definitively closed unpaid Midtrans orders out of the buyer's Kelas Saya view, without deleting the record or hiding uncertain/paid rights.

**Architecture:** Buyer UI only, based on the existing owner-bound canonical payment DTO and persisted order status. Use the existing closed-state predicate; do not change the projection/ownership authority or financial lifecycle. Compared with DB deletion or hiding by browser time, the view filter preserves audit data and pending/ambiguous cases. A same-tab checkout intent retry after verified expiry is a separate follow-up; do not reset or rotate payment keys in this task.

**Tech stack:** Next App Router/React, installed project guides, Node's existing offline TSX test harness.

## Task 1: Only hide verified terminal unpaid orders

- [ ] In `tests/midtrans-fix1-auth-cards.test.cjs`, add offline failing buyer-page cases for canonical raw `expired` and `cancelled` with `isMidtransPaymentClosed` true. Include controls for pending/live, paid (even when raw and canonical status disagree), no verified DTO, review reason and a legacy manual rejection card. Ensure the comparison is based on actual rendered cards, not source regex alone. Record RED against old UI.
- [ ] In `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx`, add `expired` to the local status union as needed. Filter only the `canonicalOrders` rendered collection when persisted status is expired/cancelled and existing verified DTO passes `isMidtransPaymentClosed`. Keep access/placement/header, order projection API, direct payment URLs, Admin history and legacy/manual flows unchanged. No timers, new route, async effect, translation, DB write, deletion or migration.
- [ ] Run focused tests and scoped diff checks; run adjacent learner/payment/UI suites in clean env, note same known Snap panel harness failures; compare against immediate pre-task baseline. Coordinator independently reviews and verifies before any sync of source to controlled localhost. No live payment test authorized.
