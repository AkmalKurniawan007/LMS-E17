# Kurikulum → Modul Paket 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enter each full video once and place selected Curriculum sessions into Admin-created modules with no fixed module count.

**Architecture:** Keep existing module, lesson, sale and access IDs/flows. Store an optional same-program Curriculum reference on a module lesson; authorized playback resolves the current full URL, while legacy lessons keep their own URLs. Use an explicit Admin placement save separate from bulk curriculum editing so stale listings and a failed save cannot detach video or report fake success.

**Tech Stack:** Next App Router, React, Supabase/PostgreSQL 17, repo-local node:test mocks and disposable PG.

**Spec:** `docs/superpowers/specs/2026-11-28-kurikulum-modul-paket-1-design.md`

## Global constraints

Only project-local files/disposable synthetic DB; do not apply DDL to shared DB, sync production-backed localhost, commit/push/deploy or modify real placements. Preserve dirty user work, `ARCHIVED`/draft, public URL projection and existing sale/grant behavior. Read installed Next layout/server actions/data security docs before code. No new dependency, no auto-dedup of old videos, no change to LMS sync semantics. Tests must not read env/student data.

## Review focus

A published move confirmed against old state cannot overwrite a newer placement; a missing/foreign/invalid source cannot fall back to public preview or legacy URL; existing rights and URLs still work; admin errors cannot appear successful; draft/archived state is not promoted automatically. Existing shared DB schema/app revisions need a separate rollout discussion.

## Task 1 — Offline persistence and private playback

- [ ] Snapshot touched files, run relevant existing Node suites/fixture baseline. Write RED PG cases for same-program and unique binding, anonymous/non-admin denial, no confirmation for draft move vs explicit true for published move/detach, stale expected placement, repeat and fold old rows unchanged, source clear/delete restriction, no direct public access. Write RED playback tests against both `src/lib/marketing-learning.server.ts` and `src/lib/module-commerce.server.ts` for fresh updated source URL only after existing authorization, unchanged old video, mismatched/invalid source and no preview fallback. Run and record RED.
- [ ] Implement SQL draft and isolated runner under `supabase/drafts/curriculum-module-link/`, against checked-in phase3 structure and actual admin-module-authoring hardening migration, no historical rewrite. Add nullable unique source ref on `course_module_lessons`, composite FK to source `(id,program_id)`, no link+separate video URL, preserve ownership/ACL. Add `admin_set_curriculum_module_v1` with persisted Admin check, program/module/source binding, expected old placement state, publication-aware confirmation, serialized assignment and collision-free appended sort; keep new links as drafts. For moves, retain publication only if destination is published; a draft destination requires explicit publication later. Scope edits/deletes to the reference-only lesson; do not delete source or old manual lessons. Protect linked source from delete/clear; ordinary valid source edit is reflected. Prefer existing admin-list RPC projection extended with safe source ID instead of duplicate listing. Add trigger/FK protections only as required, no provider or grant changes.
- [ ] Resolve linked URL via existing private read boundary, using the smallest shared implementation; program and source are verified again, fail closed if missing/invalid and no preview fallback. Do not expose the source ref or URL in public catalog/syllabus metadata. Run PG and Node GREEN; independent review at final stage.

## Task 2 — Single-entry Admin UI

- [ ] Write RED runtime tests for dynamic zero/two/four options, link current session and program, no change on menu open/cancel, draft vs published confirmation, data/request error, and legacy rows still working. Existing curriculum-save handler must honor result errors now that a linked URL can be rejected; check delete errors too.
- [ ] Reuse `getAdminCourseModulesAction`/existing Admin loader for editor choices, validate read/write receipts. In `programs/page.tsx` use native select with visible per-session label plus explicit **Simpan modul**; don't save a blank/default list when loading failed. Newly saved Full video becomes eligible (if only a local value, tell Admin to save Curriculum first). Confirm if old lesson is published: name source/target, explain access removed from old module, and say whether target is draft. In `ModuleCurriculumEditor.tsx` show linked rows with **Dari Kurikulum**, keep publish control, no independent URL input or legacy archive bypass on linked rows; placement is changed from Curriculum. Ensure both views reflect a successful change using the existing reload mechanism without discarding unrelated unsaved edits. Style as existing UI; no visual redesign or drag/drop.
- [ ] Run focused PG and Node suites and adjacent authoring, public projection, module commerce, marketing learning, LMS Siswa video, and checkout readers. Compare baseline names exactly and inspect `git diff --check`. Report test evidence, schema readiness and remaining authenticated browser test on isolated runtime; no shared sync without permission.

## Review follow-up — offline only

- Linked bundle playback inherits the legacy source's tier check. A separately verified paid module receipt permits playback even if the source tier excludes the buyer, including for archived modules with published lessons. Syllabus returns one route: unlocked Curriculum where possible, otherwise the independently purchased module entry. Public DTOs still omit the source key.
- A linked source's LMS session identity cannot change. Pull sync prefers the exact LMS identity, may adopt only an unlinked unmapped positional row, and reports guarded/partial failures instead of bypassing the RPC. Preserve the installed RPC's permission and push branch; the draft refuses unknown function definitions for operator review.
- Linked edits submit their original lesson/module/publication/timestamp to an atomic guarded writer. Both Admin tabs invalidate in-flight module-list reads on successful writes while keeping local drafts.
- **NO SYNC/RUN against shared or production-backed environments.** Browser and actual PostgREST verification remain required and separately authorized.

## Review round 1 — hold, corrections delegated

Coordinator initial rerun: `evidence/coordinator-node.tap` 283 pass, 0 fail, 1 skip; `evidence/coordinator-pg.log` both disposable PG regressions passed. Independent source review raised five cases not cleared by those tests: bundle tier bypass and duplicate playlist entry, archive breaking owned linked playback, LMS reorder re-binding a paid source and false sync success, stale Admin edit re-publishing a moved draft, and tab load racing a save. Those fixes and regressions are delegated; no product code correction by coordinator yet. Require re-review before isolated browser/PostgREST gate; no shared sync/deploy. The absence of a local PostgREST runtime means PG-only results do not demonstrate the correct REST relationship or release order.

## Review round 2 — hold, two remaining compatibility cases

Coordinator rerun: `round-2/evidence/coordinator-node.tap` 324 pass, 0 fail, 1 skip; `round-2/evidence/coordinator-pg.log` both isolated PG regressions passed. Independent review cleared archive parity, known tier bypass and duplicate learner entries, Pull reorder, stale edit and tab race. Two blockers remain delegated: the older playback reader's manual-video pre-gate can wrongly deny valid bundle-only authorization of a linked lesson, and the LMS identity guard must allow safe explicit Push/blueprint maintenance or clearly surface rejected writes; it cannot silently report success or require forfeiting a paid link to perform routine sync. No shared database, runtime sync, or browser check yet.

## Rounds 3–4 — offline accepted; runtime gate open

Round 3 made linked playback defer to canonical authority without a legacy grant, guarded Push for a new blueprint in a free slot, preserved a paid link when its blueprint is genuinely deleted, and surfaced actual Admin blueprint errors. Coordinator Node in `round-3/evidence/coordinator-node.tap`: 330 pass, 0 fail, 1 skip; scoped diff check clear. Adjacent round-3 candidate replay recorded 157 pass with the same 22 pre-existing failure entries. Round 4 changed only SQL draft and synthetic regression, rejecting a stale Push cursor and rechecking published placement after locking the target. Coordinator independently reran both PG regressions successfully (`round-4/evidence/coordinator-pg.log`), both candidate hashes matched, and independent re-review cleared the race. No coordinator product edits and no rerun of unchanged Node code after round 4.

**Do not sync or deploy** until real PostgREST schema-cache/relations and authenticated Admin/buyer flows pass in an isolated fixture. Rollout must review installed DDL, lock contention, schema-first ordering and rollback before and after links exist. No change to shared DB, controlled localhost or actual access/lesson data.

## Isolated UAT — approved, not shared rollout

- [x] Verify the actual named composite embed via isolated PostgREST and confirm anonymous and ordinary REST users cannot read private URLs. Verify the draft's Admin RPC path with a dummy Admin and non-Admin. Passed PostgREST 14.1/PostgreSQL 17.12; coordinator independently reran the disposable reproducer. REST 2/4 lists, draft/publish and failed unconfirmed move passed; Node legacy buyer/manual and denied unowned, Admin current Full change passed. See `.superpowers/sdd/2026-11-28-kurikulum-modul-paket-1/isolated-uat/report.md`. These checks use synthetic Auth and are not browser/media evidence.
- [x] Use Chromium on an isolated copy at a separate loopback port with synthetic Auth and real PostgREST reads/writes. Admin dynamic 2/4 options, one-source draft/publish, and canceled move passed. Canonical buyer in ID and EN played persisted owned manual and linked local clips, saw the new source, and received a direct locked-action denial without a private URL. The isolated Next dev numeric host reproduced a self-307; matching the explicit Next bind and request host to `localhost` returned 200, no Location, and an internal `/id` rewrite without product changes. See `isolated-uat/{phase-b,indonesian-loopback}.md` under the feature evidence. This is not verification of deployed ingress, actual Auth/provider/media, or port 3000.
- [x] Verify evidence independently and tear down only test resources. Coordinator fresh `run-phase-b.sh localhost id` exit 0 and ID 200/no Location, all 362 input digests matched, and both container IDs and the socket were cleared. `isolated-uat/coordinator-localhost-id-summary.log` captures filtered results. Coordinator did not edit product code. No shared migration or release.

## Shared rollout (user-approved "cek database lalu pasang")

- Read-only baseline: feature absent, 0 module lessons, ACL/constraints matched preflight; installed sync RPC differed from repo (CRLF, compact checks). Captured definitions in `shared-rollout/before-*.sql`; md5 of all four re-verified immediately before apply.
- Subagents: gemini-4-hydrogen (3 attempts) and gemini-3.8-flash failed with exit 1 and no output; user switched to claude-sonnet-5-5, which produced `02_shared_apply.sql` (CRLF-tolerant, exact-once patching) and `03_shared_rollback.sql` (only while no links exist). Coordinator reran `run-local.sh --shared-baseline`: exit 0, admin + link regressions, rollback-equals-baseline and rollback-abort-with-links passed.
- Applied migration `20261128161941 curriculum_module_link_v1` (02, sha256 a9b9c184…). Post-check: column, 4 constraints, 2 triggers, patched sync with auth intact, anon has no EXECUTE/column read, 0 lessons.
- Synced the 8 feature source files to the controlled localhost runtime (all runtime copies were byte-identical to pre-task snapshots; backups in `shared-rollout/runtime-backup/`). Anonymous smoke: /login 200, Admin route 307 to login, kelas routes redirect as before.
- Not done: authenticated user browser check on localhost, no link created, no mapping/Tarik/Dorong. Rollback = `03_shared_rollback.sql` only before any link exists; after links, roll forward.
