# Perbaikan Absen LMS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tegakkan Klik Absen hanya saat sesi berlangsung dan tampilkan rata-rata kehadiran Admin berdasarkan data presensi yang tersedia.

**Architecture:** Perketat policy INSERT mandiri yang sudah ada, tanpa mengubah policy mentor/Admin. Tambah fungsi baca agregat Admin. Halaman Laporan memanggilnya lewat sesi Admin dengan hasil angka, data kosong, atau pesan tidak tersedia.

**Tech Stack:** PostgreSQL 17/Supabase RLS, Next.js App Router, `node --test`, Podman `--network none --pull never`.

**Spec:** `docs/superpowers/specs/2026-12-07-perbaikan-absen-lms-design.md`.

## Global Constraints

Tidak mengubah data presensi lama, aturan mulai sesi, nilai, kelulusan, sertifikat, pembayaran, atau jadwal. Tidak ada akses database remote dari subagen, `.env*`, rahasia, commit, push, deploy, atau `next dev` di checkout. Terapkan ke database asli hanya setelah izin terpisah. Simpan salinan dan SHA256 sebelum mengubah file yang sudah ada; pertahankan CRLF/LF. Simpan bukti, perintah/exit dan `scoped.diff` per pekerja di `.superpowers/sdd/2026-12-07-perbaikan-absen-lms/`.

## Review Focus

- Status sesi kosong atau tidak berjalan tidak dapat dipakai untuk absen mandiri, tetapi mentor yang ditugaskan tetap bisa memakai jalur pencatatan manual (tugas A).
- Sesi berlangsung di batch berbeda tidak membuka hak absen; kebijakan yang sudah ada tetap menyaring identitas, sumber catatan, dan keaktifan (A).
- Pendaftaran dengan pembagi nol tidak disulap menjadi 0%; siswa yang memang absen pada sesi berlangsung tetap bernilai 0% (A dan B).
- Nilai lama yang sudah tersimpan diprioritaskan; apabila NULL hitung dari catatan hadir; sesi hanya dihitung sekali sesuai aturan rekap detail (A).
- Gagal baca, akses non-Admin, respons rusak, atau migrasi belum terpasang ditampilkan sebagai tidak tersedia (A dan B).

## Tugas A — SQL, fixture dan review izin

**Files:** Buat `supabase/drafts/lms-attendance-consistency/{00_preflight_read_only.sql,01_apply.sql,02_rollback.sql,local-fixture.sql,local-cases.sql,run-isolated.sh}`. Jika perlu dokumentasi, tambahkan `README.md` di folder draf. Jangan menyentuh `src/` atau `tests/`.

**Interfaces:** Modifikasi policy `public.attendances.lms_scope_self_checkin` untuk mempertahankan kondisi lama dan mengharuskan `public.sessions.status = 'ongoing'` pada sesi yang sama. Tambah `public.admin_average_attendance_v1()` → scalar `integer` (0–100, bulat), `NULL` jika tidak ada nilai untuk dirata-rata. Fungsi hanya baca, `SECURITY INVOKER`, path pencarian dikunci, periksa `public.app_is_admin()` fail-closed, `anon` dan `PUBLIC` tidak mendapat `EXECUTE`, hanya sesi `authenticated` yang lulus penjagaan Admin. Hasil global mencakup setiap pendaftaran yang memiliki nilai tersimpan atau sejumlah sesi berlangsung. Definisi berlangsung mengikuti `src/lib/attendance-recap.ts` (`started_at`, `ended_at`, status bukan `not_started`/`cancelled`, atau ada baris presensi). Pertahankan pembulatan per pendaftaran (dua desimal) sebelum membulatkan rata-rata global. Tidak mengembalikan data pribadi.

- [ ] Buat baseline lokal minimal sesuai definisi dan izin Produksi yang dibaca koordinator. Uji merah dengan menegaskan katalog belum punya syarat saat sesi berlangsung dan fungsi ringkasan belum ada; jangan jalankan alur presensi terhadap baseline yang belum dilindungi.
- [ ] Tulis uji kebijakan versi tetap dengan data buatan: siswa yang tepat di sesi berjalan boleh; siswa di luar batch, sesi belum mulai/selesai, dan pendaftaran lulus tidak boleh; mentor batch/Admin masih boleh mencatat manual. Pastikan anon tidak dapat menjalankan ringkasan, non-Admin tak bisa memperoleh hasil, dan tidak ada hak tambahan pada tabel.
- [ ] Tulis uji hitungan: dua pendaftaran satu sesi berlangsung, hanya satu hadir tanpa nilai tersimpan → 50%; batch tanpa sesi tidak menurunkan hasil; pembagi nol total → NULL; 0% nyata → 0; nilai tersimpan yang ada dipakai; status sesi, timestamp, atau adanya presensi mengikuti prioritas di rekap detail. Uji case pembagi dan deduplikasi.
- [ ] Buat SQL apply/rollback transaksional. Preflight menolak jika objek/kondisi awal tidak cocok dan jika ada policy INSERT/ALL siswa efektif yang tidak dikenal; jangan menerapkan migrasi lama atau backfill. Rollback menolak bila definisi baru sudah berubah, mengembalikan policy sebelumnya, dan melepas fungsi baru saja.
- [ ] Jalankan `bash supabase/drafts/lms-attendance-consistency/run-isolated.sh` dengan image lokal Postgres `17`, jaringan dimatikan, data sintetis. Catat RED, GREEN, hasil rollback dan penerapan ulang, exit code. Harus lulus sebelum review independen.

## Tugas B — Kartu kehadiran Admin

**Files:** Edit `src/app/(lms)/(dashboard)/admin/reports/attendance/actions.ts`, `src/app/(lms)/(dashboard)/admin/reports/page.tsx`, dan `src/lib/attendance-recap.ts` (validasi nilai tersimpan 0–100 saja). Tambah `tests/admin-average-attendance.test.cjs`. Jangan sentuh draf SQL.

**Interfaces:** `getAverageAttendance(): Promise<{ data: number | null; error: string | null }>` di `attendance/actions.ts`. Gunakan `verifyAdminSensitiveRead()` dan `auth.sessionClient.rpc('admin_average_attendance_v1')`, bukan klien admin/service role. Terima hanya angka bulat 0–100 atau `null` dengan amplop respons sukses. Kartu laporan global menampilkan `N%` (termasuk `0%` jika benar), `Belum ada data` untuk null sah, `Tidak tersedia` jika gagal. Tidak memengaruhi kartu lain atau menambahkan input.

- [ ] Tulis tes dengan pola loader tiruan tes yang sudah ada: role ditolak sebelum RPC, sukses 0/angka/null, error respons, respons rusak, dan kartu memanggil action scalar bukan merata-rata persentase kosong. Uji merah memakai `env -i PATH=/usr/bin:/bin HOME="$HOME" node --test tests/admin-average-attendance.test.cjs`.
- [ ] Uji dan selaraskan rekap detail: nilai tersimpan di luar 0–100 memakai fallback seperti SQL; nilai valid termasuk 0 tetap dipakai. Tambah action di file yang sudah ada dan ubah hanya data kehadiran serta tampilan kartu; biarkan pilihan/ekspor laporan yang lain tetap.
- [ ] Jalankan kembali tes baru bersama `tests/lms-phase2-progress-attendance-chat.test.cjs`, `tests/lms-uat-fixes.test.cjs`, dan `tests/attendance-source-label.test.cjs` lewat `env -i PATH=/usr/bin:/bin HOME="$HOME" node --test ...`.

## Pemeriksaan koordinator

- [ ] Tinjau duplikasi hitungan dengan rekap detail, otorisasi, dan frasa kartu. Lakukan review independen karena perubahan izin database.
- [ ] Jalankan ulang tes SQL dan Node, bandingkan nama kegagalan terhadap baseline, periksa diff dan status deploy. Tidak ada penerapan/push yang menyebabkan kode baru aktif selama database Produksi belum sesuai.
- [ ] Laporkan hasil uji terisolasi, batasan rollback (jangan jalankan setelah ada perubahan definisi berikutnya), serta minta izin terpisah sebelum migrasi Produksi. Sinkronkan file localhost hanya jika versi sumber cocok dan setelah izin.
