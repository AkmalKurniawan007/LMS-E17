# Mentoring auto-placement (stage 2) - offline draft

`01_apply.sql` is a draft, not a migration. It chains after `../mentoring-admin-foundation/01_apply.sql` and **re-creates the protected guard `public.guard_enrollments_canonical_order()`**. Do not apply to a shared database without separate approval and an independent security review.

## What it does
- `mentoring_auto_place_order_v1(order_id)` - EXECUTE for `service_role` only. Derives buyer, tier, program and batch from the DB; rechecks paid status, current rights, mapping, schedule, no-downgrade (same rules as `admin_place_checkout_bundle_v2`), registration open + ready, free seat (batch row then registration row locked, ids in order), cut-off. Earliest first session wins, tie by batch id. Idempotent per order. Returns `placed | waiting(reason) | refused(reason) | unavailable`.
- The service RPC snapshots the existing order and placement first. Replay returns the existing batch; a program with no ready, not-started batch and free seat exits before locking any buyer/order rows. A compatible upgrade may still reuse an existing enrollment without taking a seat. All new seats are subject to the locked worker's readiness, clock and capacity checks.
- The service RPC, opening registration (`set_mentoring_batch_registration_v1`, patched), and the admin queue-fill RPC share the same FIFO (verified paid time, then order id), with **at most 20 order-locking attempts per call**. If a target is beyond the slice, it remains `waiting/queue_pending`; there is no direct-to-target fallback for new seats. A fill failure never blocks opening.
- `list_mentoring_waiting_orders_v1()` (service only) returns at most five order ids, at most one viable head per mapped program with a ready batch and free seat. Snapshot-ineligible orders (e.g. unverified scope, expired rights or incompatible enrollment) are skipped rather than retried as heads. They are re-evaluated on future reads, not permanently removed.
- `get_my_mentoring_placements_v1()` - owner-only bounded status for Kelas Saya.
- Guard extension: a non-admin enrollment INSERT tied to a placement is accepted only if it consumes a one-use row in `mentoring_placement_permits` (no grants; only the definer worker inserts; exact order/enrollment/user/batch/tier; same transaction) **and** `midtrans_placement_valid_v2` passes. The admin branch is textually untouched. The draft fails closed unless the installed guard and validity function match the captured baseline md5.
- Schema change on `checkout_bundle_placements_v2`: `auto_placed boolean`, `admin_id` nullable with `CHECK (admin_id IS NOT NULL OR auto_placed)`.

Payment and financial tables are never written by placement.

## Production shape (captured read-only, `prod-baseline/prod-shapes-2.json`)
The fixture (`gen-fixture.py` -> `local-fixture.sql`) now builds the 12 captured tables from the exact production columns, constraints and ACLs, loads the real helper definitions (`lock_checkout_buyer_v1`, `assert_midtrans_scope_v2`, `assert_midtrans_core_scope_v3`, `midtrans_chain_v2`, `midtrans_checkout_current_v2`, `app_is_admin`), and uses verbatim repo-draft DDL for the v2 tables that were not captured. `01_apply.sql` fails closed unless: placement columns match exactly, the only trigger on the placement table is `immutable_v2` (BEFORE UPDATE OR DELETE, enabled), the only trigger on `enrollments` is `trg_guard_enrollments_canonical_order` (enabled), RLS is forced and there is no client ACL/policy/view, the guard / validity / stage-1 setter bodies match the captured md5, and (post-apply) every new object has the guard owner, `search_path=''` and the intended ACL.

Not reproduced offline (stand-ins or absent): production RLS policies that call `app_is_lms_member()/app_my_role()`; triggers on `checkout_orders`/`payment_invoices`/`checkout_intents`; the Core (v3) tables and `midtrans_core_material_receipt_v3` (the v3 path is not exercised); `quote_midtrans_checkout_v2` (its production definition was not captured; the repo draft does not reference placements). `guard_users_role` is the repo dump.

## Stop or resume automation
`03_kill_switch.sql` (OFF) revokes `service_role` EXECUTE on the service entry and shortlist. The shared worker checks that same privilege, so Admin can still open registration, but opening or calling the automatic queue-fill RPC does not place anyone. Explicit manual Admin placement, existing enrollments, buyer reads and payment processing are unaffected. `04_kill_switch_undo.sql` (ON) restores only those two original grants. Both scripts are offline drafts pending approval; OFF does not cancel work already in flight.

## Structural rollback (before any automatic placement only)
**After the first automatic placement, structural rollback is unsafe.** `02_rollback.sql` aborts without changing anything if any placement has `auto_placed` or a NULL `admin_id`, or a permit row exists, or the installed guard/setter is not exactly baseline-plus-reviewed-branch. Otherwise it restores the baseline guard and the stage-1 setter (md5 verified), drops the new objects, restores `admin_id NOT NULL` and drops `auto_placed`. To stop new automatic placement without undoing enrollment or payment, use OFF instead.

## Run
```sh
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh --red-without-draft   # expect FAIL
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh                       # expect ALL_CASES_PASSED
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh --queue               # 325 paid orders, held buyer locks, bounded FIFO/progress
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh --retry               # shortlist isolation, terminal/closed/full filtering, one head per program
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh --kill-switch         # actual OFF/ON scripts, Admin/manual placement and enrollment/payment preservation
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh --rollback            # apply -> rollback -> baseline fingerprint -> re-apply -> abort with auto rows; ALL_ROLLBACK_PASSED
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh --tampered-guard      # expect fail-closed error
bash supabase/drafts/mentoring-auto-placement/run-isolated.sh --tamper NAME         # NAME: enrollment-trigger-disabled placement-extra-trigger placement-extra-column placement-client-grant placement-admin-nullable setter validity view
```
Same networkless Podman PG17 model as stage 1 (needs the cached `postgres:17` image; HOME must be the user's real home for rootless Podman storage).

Retry limits: buyer and batch locks can still wait; there is no new production lock timeout. If a locking attempt errors (e.g. deadlock or configured lock timeout), its subtransaction rolls back, the call stops at that head, and the service call reports `unavailable`. Successful earlier attempts can commit at the caller's transaction boundary. The unplaced head can be tried again on the next qualifying paid trigger, Admin open/fill, or sweep; later buyers in that program do not jump it. The shortlist is capped at the oldest five eligible programs, so five persistently contended **ready** heads can still defer newer programs. The advisory scan is lock-free, but may inspect many snapshot-ineligible orders in a ready program.
