# Chat Batch Otomatis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grup chat otomatis per batch dengan anggota otomatis, chat personal mentor↔siswa, dan izin chat yang aman — sebagai satu migrasi `chat_batch_v1` (draf offline dulu).

**Architecture:** Task 1 = draf SQL + uji PostgreSQL terisolasi (fungsi akses, RPC ruang personal, trigger grup & anggota, backfill, RLS/grant, realtime, precheck/rollback). Task 2 = verifikasi kontrak aplikasi (pemanggil RPC dan kueri chat) + tes Node; ubah aplikasi hanya bila kontrak tidak cocok. File tidak tumpang tindih → paralel.

**Tech Stack:** PostgreSQL 17 (Podman offline), Next.js, Supabase JS, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-03-chat-batch-otomatis-design.md` (disetujui pengguna 3 Des). Baseline Produksi: `supabase/drafts/chat-batch-v1/prod-baseline.md`.

## Global Constraints
- Tanpa database bersama/remote, `.env*`, data nyata, install, `next dev`, commit/push/deploy, subagen. Cadangkan file lama yang diubah (SHA-256), pertahankan EOL.
- Gagal tertutup. Jangan melemahkan pemeriksaan lain (RLS lms_scope_*, guard enrollments).
- Trigger chat tidak boleh membuat INSERT/UPDATE `enrollments`/`batches`/`batch_mentors` gagal.
- Hak chat dibaca dari fungsi akses, bukan hanya dari baris peserta.
- Bukti di `.superpowers/sdd/2026-12-03-chat-batch/` (`task-N-report.md`, log, `task-N-scoped.diff`).

## Review Focus
- Siswa `mengundurkan diri`/`nonaktif`/`tidak lulus` dan pembeli role NULL: tidak bisa baca/kirim grup walau masih punya baris peserta.
- Mentor yang dicopot dari `batch_mentors`: kehilangan akses grup.
- Siswa lulus: baca grup ya, kirim tidak; chat personal dengan mentor batch lamanya tetap bisa dibaca.
- Dua permintaan `get_or_create_direct_chat_room` bersamaan untuk pasangan sama → satu ruang.
- Pengguna mencoba INSERT `chat_participants`/`chat_rooms` atau `messages` dengan `sender_id` orang lain langsung via REST → ditolak; anon tidak punya akses apa pun.

---

### Task 1: Draf SQL `chat_batch_v1` + uji offline

**Files (hanya ini):** `supabase/drafts/chat-batch-v1/` (`01_apply.sql`, `02_rollback.sql`, fixture/cases, `run-isolated.sh`, `README.md`). Jangan ubah `prod-baseline.md` kecuali menambah catatan di bagian akhir.

**Interfaces (Produces, dipakai aplikasi — jangan ubah nama/argumen/tipe):**
- `public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean) RETURNS boolean` — EXECUTE untuk authenticated, service_role saja.
- `public.get_or_create_direct_chat_room(p_counterpart_id uuid) RETURNS uuid` — EXECUTE untuk authenticated saja (service_role boleh); error/ditolak → exception.

- [ ] Fixture sintetis dari baseline (tabel chat persis, kebijakan lama persis, helper persis, enum). Pengguna: admin, 2 mentor (satu di batch A, satu dicopot), siswa aktif Paket 2, siswa aktif Paket 3, siswa lulus, siswa mengundurkan diri, role NULL, siswa batch lain, anon.
- [ ] RED pada baseline: fungsi tidak ada; siswa batch lain bisa memasukkan diri ke grup A lewat INSERT peserta lalu membaca pesan; batch baru tidak punya grup.
- [ ] `01_apply.sql` transaksional dengan precheck drift (kebijakan lama persis, ACL, fungsi baru belum ada, tidak ada grup ganda) lalu: fungsi akses; RPC ruang personal (pasangan mentor↔siswa yang berbagi batch, siswa aktif/lulus; kunci anti-dobel, mis. advisory lock per pasangan); indeks unik parsial satu grup per batch; trigger AFTER INSERT batches (buat grup); trigger AFTER INSERT/UPDATE enrollments dan AFTER INSERT batch_mentors (tambah peserta ON CONFLICT DO NOTHING; pastikan grup ada); backfill grup + peserta (aktif/lulus + mentor); ganti kebijakan chat sesuai spec §5 (role `authenticated`); REVOKE INSERT/UPDATE/DELETE/TRUNCATE dll. dari anon/authenticated pada chat_rooms & chat_participants, messages hanya SELECT/INSERT untuk authenticated, `UPDATE(last_read_at)` untuk authenticated di chat_participants; cabut semua dari anon; tambahkan `public.messages` ke publication `supabase_realtime` (bila publication ada dan belum memuat). Postcheck + `NOTIFY pgrst, 'reload schema'`.
- [ ] `02_rollback.sql`: kembalikan kebijakan & ACL persis baseline, hapus fungsi/trigger/indeks baru, keluarkan messages dari publication bila apply yang menambahkannya; ruang/peserta hasil backfill boleh tetap (catat). Precheck menolak drift.
- [ ] GREEN: semua kasus + Review Focus, RED→GREEN, rollback memulihkan snapshot kebijakan/ACL/fungsi, drift ditolak. Podman `docker.io/library/postgres:17`, `--pull=never --network=none --http-proxy=false`; stub skema `auth` (`auth.uid()` dari setting) dan role anon/authenticated/service_role di fixture. Gagal lingkungan → ulang sekali lalu laporkan.

### Task 2: Kontrak aplikasi chat

**Files:** baca `src/lib/chat-access.server.ts`, `src/lib/chat-membership.server.ts`, `src/app/(lms)/(dashboard)/{siswa,mentor}/messages/**`, `src/app/[locale]/(marketing)/pembeli/riwayat-chat/**`. Ubah hanya bila tidak cocok dengan Interfaces Task 1 / kebijakan spec §5; tes baru `tests/chat-batch-contract.test.cjs`. Jangan sentuh `supabase/`.

- [ ] Petakan semua kueri/aksi chat dan nyatakan untuk masing-masing: tetap berfungsi di bawah kebijakan baru (role authenticated, peserta tidak bisa ditulis browser, messages INSERT hanya room_id/sender_id/content) atau perlu ubah. Perhatikan: kontak yang bisa diajak chat personal (daftar siswa untuk mentor, daftar mentor untuk siswa) harus selaras dengan aturan RPC; realtime `postgres_changes` INSERT messages; update `last_read_at`.
- [ ] Tes RED→GREEN untuk perubahan apa pun; bila tidak ada perubahan, tes kontrak yang mengunci nama RPC/argumen dan bentuk insert pesan. Jalankan tes chat yang ada (`rg -l "chat" tests`) baseline vs sesudah, bandingkan nama kegagalan.
