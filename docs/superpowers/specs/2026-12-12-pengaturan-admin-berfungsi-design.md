# Pengaturan Admin yang benar-benar berfungsi

Disetujui pengguna 12 Des 2026 ("setuju semua").

## Sumber nilai
- Satu helper server `src/lib/app-settings.server.ts` (sudah dibuat koordinator): `getAppSettings()` (cache 60 dtk, tag `app-settings`, gagal baca → bawaan aman), `parseAppSettings()`, `APP_SETTINGS_DEFAULTS`, `invalidateAppSettings()`. Dibaca dengan service role, hanya kunci non-rahasia.
- **Kunci baru** agar pengaktifan tidak mengubah perilaku diam-diam (nilai lama di Produksi: sessionTimeoutMinutes=60, gracePeriodHours=24, primaryColor=#1e3a8a, tidak pernah berlaku): `idleTimeoutMinutes` (bawaan 720 = 12 jam, batas 15–10080), `lateGraceHours` (bawaan 0, 0–168), `accentColor` (bawaan kosong = warna merek sekarang). Halaman Pengaturan memakai kunci baru; simpan membuang kunci lama `sessionTimeoutMinutes`, `gracePeriodHours`, `primaryColor`, `maxActiveDevices` (selain SMTP yang sudah dibuang).

## Perilaku
1. **Mode Maintenance**: aktif → semua halaman Course & LMS untuk non-Admin menampilkan halaman pemeliharaan (HTTP 503, `Retry-After`), kecuali: Admin terautentikasi, `/login`, rute auth/callback, `/update-password`, `/api/webhooks/*`, `/api/cron/*`, aset statis. API lain untuk non-Admin → 503 JSON. Nilai dibaca di proxy dengan cache memori per instance ±60 dtk (gagal baca → tidak maintenance).
2. **Timeout sesi**: `idleTimeoutMinutes` menggantikan konstanta 12 jam (`src/lib/session-idle.ts`) di proxy/middleware (cookie aktivitas) dan `IdleSessionWatcher` (diberikan dari server ke klien). Bawaan 12 jam.
3. **Toleransi keterlambatan tugas**: pengumpulan tugas (termasuk BNSP/proyek akhir yang memakai pengecekan deadline) diterima sampai `deadline + lateGraceHours`; pengumpulan setelah deadline ditandai "Terlambat" di siswa dan mentor (dihitung dari `submitted_at > deadline`, tanpa kolom baru). Server tetap menolak setelah batas toleransi.
4. **Maksimal Pengulangan Kuis**: nilai awal `max_retries` saat mentor/Admin membuat kuis baru; kuis dengan `max_retries` NULL memakai nilai ini saat penegakan. Kuis yang sudah punya nilai tidak berubah. Kuis BNSP tetap aturan sendiri.
5. **Zona Waktu Default**: pilihan awal saat membuat batch baru (WIB/WITA/WIT).
6. **Nama Institusi & Email Kontak**: nama pengirim email sistem (`"<Nama> <alamat EMAIL_FROM>"` — alamat pengirim tetap dari env) dan baris kontak di footer email; footer kecil di LMS.
7. **Logo Institusi URL** (https saja): logo di sidebar LMS dan halaman login LMS; kosong → logo bawaan.
8. **Warna Aksen Utama**: menimpa variabel CSS warna aksen LMS (`--color-e17-primary` dan turunannya bila ada) di layout LMS saja; kosong → warna merek sekarang. Teks di atas aksen tetap terbaca (pilih teks gelap/terang berdasarkan luminans).
9. **Dihapus dari halaman**: Maksimal Perangkat Aktif. **Disembunyikan**: Wajib Validasi Portofolio, URL Template Sertifikat (nilai tersimpan dibiarkan).
- Tetap: KKM, minimal kehadiran, bobot (dibaca SQL), lokasi kantor.
- Tanpa perubahan database/RLS.
