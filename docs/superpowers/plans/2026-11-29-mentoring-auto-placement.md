# Mentoring auto-placement (Paket 2/3) Implementation Plan

> **For agentic workers:** subagent-driven, test-first. No commit/deploy; no shared DDL or data change without coordinator.

**Goal:** A verified paid Paket 2/3 (`expert`/`complete`) order is placed automatically into an open, ready mentoring batch of its mapped LMS program; otherwise it waits and is placed when Admin opens a suitable batch. Kelas Saya → **Masuk Kelas** opens that exact batch.

**Spec:** `docs/superpowers/specs/2026-11-28-mentoring-cohort-automation-design.md` (stages 2–3). Builds on stage 1 draft `supabase/drafts/mentoring-admin-foundation/` (offline-passed, not yet installed).

**Production baseline (read-only, 2026-11-29):** `.superpowers/sdd/2026-11-29-mentoring-auto-placement/prod-baseline/` holds the installed `admin_place_checkout_bundle_v2`, `midtrans_placement_valid_v2`, `settle_midtrans_invoice_v2`, `apply_midtrans_core_observation_v3`, `guard_enrollments_canonical_order`, `midtrans_enrollment_authority_v2` and key table shapes. Stage-1 objects are absent. React.JS Marketing currently maps to LMS "Desain UI/UX"; user chose a new dedicated LMS program (user does it in Admin UI).

## Rulings (from spec defaults)

- Placement is a separate step after durable settlement; a placement failure never affects payment state. It is triggered (a) by server code after a Midtrans settlement/reconcile result is paid, and (b) by the Admin opening registration (fills that program's queue). Both are idempotent; manual Admin placement stays as the exception path and goes through the same validity checks.
- Eligible batch: stage-1 registration open + readiness still valid at placement time, same LMS program as the order's mapped program, free seats (active enrollments < capacity), first live session not yet started. Choose the earliest first session, tie by batch id.
- Queue order: verified paid time, then order id. Lock the registration row for capacity checks. At most one effective placement per order; replay/upgrade never duplicates or downgrades tier.
- Paket 1 (`junior`) never placed. No certificate/BNSP grants.
- Webhook/reconcile run without an admin session; user approved option B: one-use permit table (no grants), minted only by the definer worker and consumed by the guard for the exact order/enrollment/user/batch/tier, with `midtrans_placement_valid_v2` still required. Admin path unchanged.
- User decision (2026-11-29): placed enrollments stay immutable this phase (no admin withdraw/move); existing admin actions must show a clear message instead of a raw DB error. Move/withdraw is a separate future feature.

## Round 1 result

Offline Task 1+2 done (PG `ALL_CASES_PASSED`, 18/18 new Node, full-suite failing names unchanged). Independent review HOLD: missing rollback, fixture used repo shapes instead of Production, systemic immutability, plus minors (retry, FIFO, authority_at timing, IANA timezones, SQL limit). Coordinator captured Production shapes and helper definitions read-only into `prod-baseline/prod-shapes-2.json`: 0 placement rows, stage-1 absent, single enrollments trigger. Round 2 delegated.

## Round 2 result

Rollback (`02_rollback.sql`) and fail-closed checks against real Production shapes (8 tamper cases) added; Admin status writers show a clear message; retry, FIFO, lock-time authority, IANA zones and SQL limit done. Coordinator reran PG GREEN (`ALL_CASES_PASSED`, 93 PASS) and `--rollback` (`ALL_ROLLBACK_PASSED`). Production read-only: grade/attendance recalc and graduation functions are not installed, so no current writer hits the lock; `quote_midtrans_checkout_v2` captured and reviewed (auto rows behave like manual for upgrades). Re-review HOLD (narrow): queue-up-to-target can run up to 500 placements per owner reconcile/webhook call (lock amplification), and the retry list can starve behind unplaceable heads. Round 3 delegated: early exit when no seat, bounded FIFO per call (no >500 bypass), one waiting order per placeable program for retries, kill switch (revoke/regrant service EXECUTE), README states rollback impossible after first auto placement.

## Round 3 result and Core v3 gate

Independent re-review cleared the queue blockers for the initial dedicated-program pilot. Coordinator independently reran all five disposable PG modes (main, queue, retry, OFF/ON, rollback): all passed; targeted Node 208/208. Full Node re-run did not finish, so no new baseline-parity claim. Limit: five persistently contended ready heads can delay a sixth; OFF does not interrupt work already in flight. No coordinator product edits or shared changes.

Before browser UAT, prove actual Core v3 synthetic settlement → receipt → queue/placement, not v2/Snap fixtures or mocked Core results alone. Use real versioned SQL in isolated PG, check owner projection, replay, pending/mismatch/invalid facts fail closed, authority under service/Admin contexts, lock semantics, and financial fingerprints. Then isolated browser for paid → waiting → Admin open → one exact owned batch and safe same-account sign-in; keep Paket 1, wrong batch, and Paket 3-only project boundaries explicit (stage 4 is separate). No shared rollout or Sandbox payment authorized here.

## Browser UAT follow-up (user asleep; autonomy for fixes 1 and 2)

User granted authority to confirm routine steps for: (1) exact batch lost in LMS login return (`next` dropped `?batch=`), (2) Paket 3 Kelas Saya stuck loading. Ruling: fixes remain offline + isolated browser UAT; no shared DB install, no localhost:3000 sync (mentoring SQL not installed there, partial sync could break it), no payment, no mapping change. Report to user when done.

Result: Fix 1 in `src/utils/supabase/middleware.ts` (anonymous LMS dashboard redirect puts sanitized path+query in `next` via existing `sanitizeLmsAreaNextPath`; no stray params) with RED→GREEN tests; coordinator reran focused 5/5. Fix 2: Paket 3 stall did not recur with captured action payload in reused and fresh contexts; no product change, root cause of the single earlier occurrence not established. Coordinator independently reran full isolated browser UAT `run.sh`: exit 0, all 12 cases PASS (Paket 2 waiting, Admin open, exact links, denial, anonymous redirect, synthetic login return to exact batch, Paket 3 reused+fresh, Paket 1 materials only). Targeted Node 540/551 with the same 11 named baseline failures. No leftover containers/processes. Still not installed on shared DB or localhost.

## Shared rollout (user-approved 2026-11-29)

- Read-only preflight: React.JS Marketing → new LMS program "Frontend Development – React.JS" (active); Batch Bulan Desember WIB 29 Nov–19 Des, 1 mentor, 4 online sessions 30 Nov 10:00 → 3 Des, approved https links, not started. React.JS orders: 1 paid bundle `expert` (Sandbox UAT), 1 expired; 0 placements.
- Applied `20261129055334 mentoring_batch_registration_v1` (stage-1 draft) and `20261129055337 mentoring_auto_placement_v1` (draft preflights passed). Post-check: guard calls the permit consume, secdef + empty search_path; service-only ACL on auto-place/shortlist, authenticated only on admin/buyer RPCs, no anon; both new tables RLS with postgres-only ACL; `admin_id` nullable + `auto_placed`; 0 placements/registrations.
- Synced 16 app files to controlled localhost (runtime copies matched pre-change snapshots or HEAD; all `@/` imports identical in runtime; backups in `shared-rollout/runtime-backup/`). Anonymous smoke: login 200, exact `?batch=` kept inside `next`, Kelas Saya ID/EN 200, webhook GET 405.
- Rollback (`02_rollback.sql`) valid only until first automatic placement; afterwards use `03_kill_switch.sql`. Opening registration will place the existing paid Sandbox `expert` order (expected UAT candidate).
- User opened registration (capacity 30): read-only check shows 1 auto placement, 1 active `expert` enrollment, 0 leftover permits; Kelas Saya card showed kelas aktif + Masuk Kelas.
- `/siswa/courses?batch=` rendered empty: sessions query embeds `quizzes(is_bnsp)`/`tasks(is_bnsp)`, columns absent in Production (repo migrations 20261013000001/20261126100000 never applied) → PostgREST error → page stuck. Pre-existing schema drift, not from placement. With user approval applied `quiz_task_is_bnsp_flag` (additive `is_bnsp boolean NOT NULL DEFAULT false` on quizzes/tasks; 3 and 7 existing rows default false). Reversible by dropping the columns while no row is flagged.
- Separate finding: Production SELECT policies on sessions/materials/quizzes/tasks/batches/programs are `app_is_lms_member()` (any LMS member, not batch-scoped). Pre-existing; needs its own hardening task.

## Task 1 — DB placement contract (isolated PG only)

- [ ] RED cases first: open/ready batch → placed with correct tier; none open → stays waiting with reason; full/closed/cut-off; two candidates for one seat concurrently → exactly one placed; webhook replay/reconcile repeat → no duplicate; already-placed account/upgrade expert→complete keeps one enrollment, no downgrade; junior/unpaid/cancelled/wrong program refused; opening registration fills queue in paid-time order up to capacity; non-admin/anon denied; service-role path cannot place arbitrary user/batch.
- [ ] Implement minimal SECURITY DEFINER functions reusing `midtrans_placement_valid_v2` / the canonical enrollment guard invariants rather than bypassing them. Expose only bounded status (placed batch id or waiting reason). Fold stage-1 draft in as a prerequisite in the same draft directory chain.

## Task 2 — server wiring + buyer UI

- [ ] Call auto-placement after a verified paid transition in the Midtrans webhook and reconcile paths (best effort, logged, never changes HTTP/financial result); call queue fill after Admin opens registration.
- [ ] Kelas Saya card: "Menunggu jadwal kelas" when waiting; **Masuk Kelas** links to the exact placed batch. LMS siswa course page honors a requested batch only if the user is enrolled in it (server check); otherwise deny, no silent redirect to another batch.
- [ ] Tests: existing midtrans-learning-rights, midtrans-core-application, marketing-learning-access, chat-access-isolation, marketing-auth-flow, lms-login-auth plus new ones. Isolated PG + Node only; report baseline-equal failures by name.
