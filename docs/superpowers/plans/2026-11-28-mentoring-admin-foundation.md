# Fondasi Admin Batch Mentoring Implementation Plan

> **For agentic workers:** use subagent-driven development and test-first. Do not commit, deploy, change Production mappings, or apply DDL to a shared database.

**Goal:** Admin can explicitly open/close a qualifying mentoring batch for future automatic enrollment; all current batches and payment/enrollment flows are unchanged unless a later phase uses the new configuration.

**Architecture:** Add an opt-in registration record keyed to one existing batch behind a small authenticated-admin database contract. Reuse existing batch, mentor and session data. Add a compact card to Admin's existing batch detail, not a new dashboard. No enrollment consumer in stage 1.

**Tech Stack:** PostgreSQL/Supabase, Next.js App Router, existing Node tests and disposable Postgres fixture conventions.

**Spec:** `docs/superpowers/specs/2026-11-28-mentoring-cohort-automation-design.md`, stage 1 only.

## Scope and preflight

- Read-only Production checkpoint: Marketing React.JS → LMS Desain UI/UX, 2 related orders (1 paid), 0 canonical placements and 0 enrollments referencing these orders. UI/UX has 2 batches, 6 batch sessions and 5 curriculum sessions. No active LMS program named React matched. Preserve UI/UX batches and curriculum; propose a dedicated React.JS program and separate approval for mapping/data changes, not a seed or sync in this patch.
- Keep existing manual enrollment, current batch kinds, Mentor, chat, BNSP, auth, webhook, checkout, and Kelas Saya behavior untouched. No automatic placement, background job, receipt processing, roster grant, new credential, or schedulers. No current runtime mirror updates during implementation.
- Draft SQL in `supabase/drafts/mentoring-admin-foundation/`; do not add or run shared migration in this stage. Compile and execute contract only in isolated disposable PostgreSQL with synthetic data. No env files/real IDs. Preserve dirty checkout; use scoped snapshots, not a worktree, stash or reset.

## Task 1: DB authority for open/close

- [ ] Before code, build isolated PostgreSQL cases for authorization, missing/unknown batch, no valid mentor, invalid timezone, incomplete/surplus/duplicate online sessions, local date/time cutoff, pending or non-HTTPS meeting link, invalid/overlapping time ranges, capacity invalid or below current active enrollment count, and a valid open → read → close cycle. Prove old batches have no row/changes. Use synthetic storage only. Record RED.
- [ ] Introduce minimal persisted config (one opt-in row per batch, positive capacity, explicit open/closed flag) and admin-only authenticated read and mutation. Suggested API: `get_mentoring_batch_registration_v1(p_batch_id uuid)` and `set_mentoring_batch_registration_v1(p_batch_id uuid,p_open boolean,p_capacity integer)`. Return only bounded config/readiness information, no payment/user details or meeting URLs. Use `auth.uid()` with role read from persisted profile and fixed search path, no write grants to anon/authenticated on the config table, no client-provided proof, no authority from query state. Keep stable typed failure codes for UI.
- [ ] Reuse the batch status (`akan_datang`/`berjalan`), date range and WIB/WITA/WIT mapping. Require referenced valid mentor assignment and a mapped program; do not modify mappings. On open, validate exactly four noncancelled online sessions with distinct ordered slots, date and local start/end, approved valid HTTPS links, within batch dates, ordered/non-overlapping, none already started; cut off at earliest actual local start, not date midnight or browser time. Inspect stored schedule semantics: existing Admin uses separate `scheduled_at` for date and `start_time`/`end_time` local; document exact conversion and pin with WITA/WIT tests. Offline content and system project placeholders aren't live sessions. Close must remain possible even after schedule/mentor configuration changes. Do not erase capacity or enrollment history on close. Re-evaluate readiness for read; a configured open flag is not a permanent authorization if sessions or mentor change. Future automatic placement must revalidate at the point of enrollment; not implemented here.
- [ ] Run isolated checks to GREEN, record setup and authorization/legacy behavior. No real DB writes.

## Task 2: Wire Admin batch detail

- [ ] In a focused test use actual new Admin registration component with mocked RPC or server actions and assert read closed/draft, invalid capacity, missing schedule feedback, successful open/close, failed/stale response does not show success. Preserve existing batch detail render.
- [ ] Add a small Admin **Pendaftaran mentoring** card to `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx` with adjacent colocated component if appropriate. Reuse app UI tokens, accessible capacity label, status text, and explicit **Buka Pendaftaran** / **Tutup Pendaftaran** buttons. Preserve current forms/roles. Fail closed if the draft RPC isn't available; don't pretend an old batch is open. Make phase limitation clear, e.g. 'Pengaturan batch saja. Belum menempatkan pembeli secara otomatis.' Do not require changes to create batch or overhaul schedule views unless isolated date-format issue demonstrably prevents opening.
- [x] Run focused tests and adjacent offline batch/auth/learning tests. Record scoped diff, baseline/RED/GREEN and limitations for independent review. Do not claim authenticated browser or Production readiness from fixture tests.

## Offline handoff

Round 2 fixed date-token round trips and meeting-link approval in both Admin editors. Independent re-review found no remaining offline blocker. Coordinator reran 55 isolated PostgreSQL assertions, 16/16 focused Node cases each in Los Angeles, Makassar and Jayapura, and 362/362 combined Node tests; scoped whitespace check passed. Evidence: `.superpowers/sdd/2026-11-28-mentoring-admin-foundation/round-2/coordinator-*.tap`. Coordinator made no product-code corrections. Full type check not cleared (coder run: existing missing `@google/genai`); authenticated end-to-end and live Supabase remain untested. No runtime sync, program mapping update, shared SQL application, automatic placement, or deployment. Mentor agenda and reminder timezone consistency remains a separate pilot gate.
