# Kunci Fitur Paket 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dalam satu batch campuran, Paket 2 (`expert`) terkunci dari Tugas Harian, kuis reguler, dan portofolio (gembok, aksi server, dan database), Paket 3 (`complete`/`bootcamp`) tetap penuh.

**Architecture:** Task 1 = draf SQL offline (ubah `app_can_submit_task_v1`, helper + kebijakan portofolio) dengan precheck/rollback dan uji PostgreSQL terisolasi. Task 2 = aplikasi: hak `class_assignments`, gembok UI, penjaga aksi server, portofolio memakai RPC helper Task 1. Keduanya tidak berbagi file dan bisa paralel.

**Tech Stack:** PostgreSQL 17 (Podman offline), Next.js (baca panduan lokal `node_modules/next/dist/docs/`), Supabase JS, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-02-kunci-fitur-paket2-design.md` (disetujui). Baca utuh sebelum mulai.

## Global Constraints

- Tier selalu **efektif** (`midtrans_enrollment_authority_v2` / `effectiveEnrollmentTier`); `enrollments.tier` tidak pernah ditimpa.
- Gagal tertutup: error pengecekan tier = tolak.
- Tidak mengubah: penempatan, live session, chat, video, materi, sertifikat, BNSP, Proyek Akhir (perilaku), sisi mentor/Admin, data lama.
- Tanpa database bersama/remote, `.env*`, data siswa, install, `next dev`, commit/push/deploy, subagen. Cadangkan file lama yang diubah (SHA-256), pertahankan EOL. Jangan sentuh file yang sedang berubah di luar cakupan task (lihat `git status`): `admin/batches/[batchId]/*`, `admin/marketing/orders/page.tsx`, `tests/mentoring-admin-registration.test.cjs`, `tests/admin-order-package-filter.test.cjs`, `supabase/drafts/mentoring-batch-date-cutoff/`.
- Bukti di `.superpowers/sdd/2026-12-02-kunci-fitur-paket2/` (`task-N-report.md`, log, `task-N-scoped.diff`).

## Baseline Produksi (baca-saja koordinator, 2 Des)

- `app_can_submit_task_v1(uuid)`: body MD5 `cc2d867befe8dde3c8c8065836226aee` = migrasi `20261201144138_final_project_paket3_rls_v1.sql`; owner postgres, SECURITY DEFINER, STABLE, `search_path=""`, `row_security=off`, ACL `{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}`.
- `midtrans_enrollment_authority_v2` `994aa891980cc3d10519bfa58eecf93f`, `midtrans_placement_valid_v2` `e9a75c5561362be0c77baa81bbc6ef56`, `midtrans_checkout_current_v2` `604572c0f367bfe90b146885e753891d`: semuanya sama dengan `supabase/drafts/mentoring-auto-placement/prod-baseline/*.sql`; owner postgres, invoker, ACL `{postgres=X/postgres}`, `search_path=""`.
- Kebijakan `portfolio_projects` (role `public`): INSERT `"Users can create their own portfolio_projects"` WITH CHECK `(auth.uid() = user_id)`; UPDATE `"Users can update their portfolio_projects"` USING `((auth.uid() = user_id) OR (EXISTS (SELECT 1 FROM users WHERE users.id = auth.uid() AND (users.role = 'mentor' OR users.role = 'admin'))))`, WITH CHECK NULL; DELETE pemilik saat draf; SELECT pemilik/showcase/validated/mentor/admin.
- `task_submissions`: 4 kebijakan; `lms_scope_self_submit` sudah memanggil `app_can_submit_task_v1(task_id)` (tidak perlu diganti).

## Review Focus

- Siswa dengan dua batch (Paket 2 di A, Paket 3 di B): tugas/kuis B terbuka, A terkunci; portofolio dengan `batch_id` A ditolak.
- Upgrade Paket 2→3 aktif (tier fisik `expert`, bukti upgrade sah): semua terbuka. Lulus setelah upgrade: portofolio tetap boleh.
- Pembayaran upgrade yang tidak sah/dibatalkan tidak memberi hak portofolio lulusan.
- Mentor/Admin tetap bisa memperbarui portofolio (validasi) dan menilai tugas.
- Paket 3 dan lulusan Paket 3 tidak mengalami regresi (kirim tugas, kuis, portofolio).

---

### Task 1: Draf SQL offline

**Files (hanya ini):** Create `supabase/drafts/kunci-fitur-paket2/` berisi `01_apply.sql`, `02_rollback.sql`, `local-fixture.sql` / `local-cases.sql` (atau setara), `run-isolated.sh`, `README.md` singkat.

**Interfaces:**
- Produces: `public.app_can_write_portfolio_v1(p_batch_id uuid) RETURNS boolean` — SECURITY DEFINER, STABLE, `search_path=''`, `row_security=off`, owner postgres; EXECUTE untuk `authenticated, service_role` saja (cabut PUBLIC/anon); hanya menilai `auth.uid()`; `p_batch_id NULL` = punya hak di batch mana pun, non-NULL = punya hak di batch itu; exception → `false`.
- Produces: `app_can_submit_task_v1(uuid)` — signature/atribut/ACL sama; isi baru: semua tugas (final atau tidak) butuh pendaftaran `aktif` di batch tugas dengan tier efektif `complete`/`bootcamp`.

- [ ] Fixture sintetis: tangkap definisi Produksi yang dibutuhkan dari migrasi repo yang sudah diterapkan dan `prod-baseline/` (lihat pola `supabase/drafts/final-project-rls/` dan `mentoring-auto-placement/`). Siswa: Paket 2 murni, Paket 3 murni, upgrade aktif, lulus Paket 3, lulus setelah upgrade sah, lulus dengan upgrade tidak sah (pembayaran tidak `received`), siswa dua batch campuran, mentor, admin, role NULL.
- [ ] RED pada definisi lama: Paket 2 bisa kirim tugas non-final dan membuat portofolio.
- [ ] `01_apply.sql` transaksional: precheck MD5/atribut/ACL fungsi + teks kebijakan portofolio persis seperti baseline (drift → exception tanpa perubahan); ubah body `app_can_submit_task_v1`; buat helper; ganti INSERT portofolio → WITH CHECK `auth.uid() = user_id AND (public.app_my_role() IN ('mentor','admin') OR public.app_can_write_portfolio_v1(batch_id))`; UPDATE → USING tetap, WITH CHECK `(<klausa mentor/admin lama>) OR (auth.uid() = user_id AND (public.app_my_role() IN ('mentor','admin') OR public.app_can_write_portfolio_v1(batch_id)))`. Postcheck + `NOTIFY pgrst, 'reload schema'`.
- [ ] Hak portofolio di helper: `aktif` + tier efektif Paket 3; ATAU `lulus` + `enrollments.tier IN ('complete','bootcamp')`; ATAU `lulus` + baris `checkout_bundle_placements_v2` `tier_type='complete'` untuk enrollment itu yang lolos `midtrans_placement_valid_v2(...)` dan `midtrans_checkout_current_v2(order)` ber-`payment_state='received'` dan `material_state='available'` (tanpa syarat `class_state`). Program placement harus sama dengan program batch (seperti di authority).
- [ ] `02_rollback.sql`: kembalikan body lama persis (MD5 `cc2d…aee`), kebijakan portofolio persis baseline, drop helper; precheck menolak drift.
- [ ] GREEN: semua kasus + Review Focus, RED/GREEN apply, rollback memulihkan snapshot `pg_proc`/`pg_policies`, drift ditolak. Podman: `docker.io/library/postgres:17`, `--pull=never --network=none --http-proxy=false`; gagal lingkungan → ulang sekali lalu laporkan.

### Task 2: Aplikasi (gembok + penjaga aksi server)

**Files:** `src/lib/access-tier.ts`, `src/components/layout/sidebar.tsx`, `src/app/(lms)/(dashboard)/siswa/courses/page.tsx`, `siswa/page.tsx` (Dashboard), `siswa/assignments/**`, `siswa/quiz/**`, `siswa/portfolio/**`, file siswa lain yang menampilkan/mengirim tugas/kuis reguler (sebutkan di laporan), tes baru `tests/kunci-fitur-paket2.test.cjs`, dan tes lama yang terdampak perubahan hak (sebutkan alasannya). Jangan sentuh `supabase/`.

**Interfaces:**
- Produces: `Capability` baru `'class_assignments'`: `junior` hidden, `expert` locked, `complete`/`bootcamp` granted.
- Consumes (Task 1, belum terpasang): RPC `app_can_write_portfolio_v1({ p_batch_id: string | null }) → boolean`. Error/tidak ada → anggap `false` (gagal tertutup).

- [ ] Tes RED dulu (pola tes `.cjs` yang ada, mis. `tests/tier-fail-closed-security.test.cjs`, `tests/regular-quiz-server-grading.test.cjs`): peta hak baru; kuis reguler (`quiz-actions.ts`) dan tugas non-BNSP (`assignments/bnsp-actions.ts` cabang `live_session`) memakai `class_assignments`; aksi portofolio menolak bila RPC false/error; sidebar memberi gembok untuk Tugas Harian dan Portofolio bila `getCapabilityAccess(tier,'class_assignments') === 'locked'` dan **tidak** mengubah tampilan lain.
- [ ] Sidebar: hanya saat `locked` → ikon gembok, tautan `/siswa/courses?locked=assignments` dan `/siswa/courses?locked=portfolio`; selain itu tetap seperti sekarang.
- [ ] `siswa/courses/page.tsx`: banner `locked=assignments|portfolio` mengikuti pola `locked=bnsp` (ajakan upgrade Pro Bootcamp); di daftar sesi, tugas/kuis reguler dari batch bertier efektif Paket 2 tampil dengan gembok + label **"Khusus Pro Bootcamp"** tanpa tombol kerjakan (pola `isBnsp && bnspAccess === 'locked'`).
- [ ] Halaman daftar/detail tugas & kuis: hanya memuat item dari batch Paket 3; detail dari batch Paket 2 menampilkan status terkunci, bukan form. Dashboard siswa: ringkasan tugas mendatang tanpa item batch Paket 2.
- [ ] Portofolio: halaman memakai RPC (`p_batch_id: null`) untuk menampilkan gembok vs form; aksi buat/ubah memanggil RPC dengan `batch_id` yang dikirim; hapus draf tetap. Pilihan batch hanya batch yang lolos.
- [ ] GREEN: `env -i PATH=/usr/bin:/bin HOME="$HOME" node --test tests/kunci-fitur-paket2.test.cjs` + semua tes yang menyentuh file yang diubah; bandingkan kegagalan dengan baseline berdasarkan nama tes (jalankan baseline sebelum edit). `npx tsc --noEmit -p .` bila memungkinkan offline (laporkan error lama vs baru).
