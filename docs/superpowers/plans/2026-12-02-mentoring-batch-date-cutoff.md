# Batas Tanggal Mulai Batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Penempatan otomatis berhenti mulai pukul 00.00 pada tanggal mulai batch dalam WIB/WITA/WIT; tidak mengubah jalur Admin/manual.

**Architecture:** Ubah satu fungsi readiness bersama melalui draf SQL dengan precheck, rollback, dan uji PostgreSQL tanpa jaringan. Selaraskan teks UI yang membaca kode `cutoff_passed`, tanpa mengubah client action.

**Tech Stack:** PostgreSQL 17 / Podman lokal, Next.js Client Components, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-02-mentoring-batch-date-cutoff-design.md` (disetujui untuk draf offline, tidak untuk apply/deploy).

## Global Constraints

- Tidak ada akses/migrasi/penulisan ke database bersama oleh implementer. Gunakan image `docker.io/library/postgres:17` yang ada, `--pull=never --network=none --http-proxy=false`. Tidak ada install, sudo, perbaikan penyimpanan Podman, `.env*`, data nyata, `next dev`, subagen tambahan, commit/push/deploy.
- Predikat waktu memakai tanggal lokal dari zona batch. 00.00 pada `start_date` harus menolak; sebelum hari mulai boleh jika semua syarat lama lulus. Pengaman sesi yang sudah dimulai, validitas jadwal/link, kuota, status, mapping, mentor, hak pembayaran, urutan dan pemeriksaan akses tidak diubah.
- Fungsi target `public.mentoring_registration_readiness_v1(uuid,integer)` sudah ada, owner `postgres`, ACL `{postgres=X/postgres}`, STABLE, SECURITY INVOKER, `search_path=pg_catalog, pg_temp`, `RETURNS text`. MD5 isi Produksi `f8f87a124503bc7a7742e4680b08bdb7`, cocok dgn `supabase/migrations/20261129055334_mentoring_batch_registration_v1.sql`. Gunakan catatan baseline koordinator saja.
- Draf baru; jangan mengubah file migrasi yang sudah dipasang atau draf/fixture lama. Jalur penempatan Admin dan filter Order Pendaftaran tidak disentuh. Cadangkan setiap file lama yang diubah, SHA-256, pertahankan CRLF/LF.

## Review Focus

- Hari mulai lokal WIB/WITA/WIT menutup meskipun kalender UTC masih hari sebelumnya dan sesi pertama masih akan datang.
- Sebelum hari mulai tetap bisa; kondisi defensif sesi ditandai mulai, jadwal invalid, dan readiness lain tetap menolak.
- Precheck menolak body/ACL drift; apply tidak menyentuh objek lain atau data; rollback mengembalikan fingerprint asli. Bukaan antrean setelah rollback harus dipertimbangkan sebelum penerapan nyata.
- Pesan Admin menjelaskan tanggal dengan benar; tombol dan kode readiness lama tetap kompatibel.
- Status akhir selalu offline sampai izin Produksi dan review independen berikutnya.

## Task 1: Draf dan uji RED/GREEN

**Files allowed:** file baru di `supabase/drafts/mentoring-batch-date-cutoff/` (SQL apply/rollback, tes/runner, README bila perlu); `src/app/(lms)/(dashboard)/admin/batches/[batchId]/mentoring-registration.tsx`; `tests/mentoring-admin-registration.test.cjs`; evidence di workspace SDD. Jangan mengubah file atau fixture lain.

- [x] Siapkan uji dengan fixture lokal yang sudah ada dan definisi applied stage 1 (body sama dengan Produksi). Uji ready sebelum tanggal, cutoff saat tanggal mulai semasa sesi pertama masih di depan, dan opsi timezone; uji pengaman sesi mulai/fixture rusak/rollback/ACL. Untuk boundary tetap, gunakan teknik clock pinning **hanya di fixture** atau pengujian deterministik kondisi kalender terpisah dari uji fungsi nyata yang memakai tanggal relatif. Laporkan yang benar-benar diuji.
- [x] Jalankan tes baru pada definisi lama; harapkan RED karena batch hari mulai dengan sesi pertama di masa depan masih `ready`. Podman tanpa jaringan; bila gagal karena lingkungan, coba sekali setelah kegagalan perintah dan laporkan blocker tanpa memperbaiki Podman atau menyatakan tes lulus.
- [x] Buat apply dan rollback transactional dengan precheck drift, perubahan hanya di body readiness, tanpa perubahan ACL/owner/dataset. Tambah uji pesan Admin (RED sebelum teks diubah), baca guide Next.js lokal lalu ubah pesan saja.
- [x] Jalankan PostgreSQL offline (GREEN, rollback dan drift) dan `env -i PATH=/usr/bin:/bin HOME="$HOME" node --test tests/mentoring-admin-registration.test.cjs tests/mentoring-auto-placement.test.cjs` (tidak remote). Simpan log, `scoped.diff`, dan laporan perintah/exit. Jangan membuat file migrasi final atau menerapkan database bersama.
