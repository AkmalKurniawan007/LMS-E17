# DOKUMEN IMPLEMENTASI KEAMANAN PENDAFTARAN, PERAN, & INTEGRASI CRM (FASE 3)

**Tanggal Dokumen**: 19 Oktober 2026  
**Status**: Implementasi Aplikasi Selesai, Draf Migrasi SQL Siap (BELUM DITERAPKAN KE PRODUKSI).  
**Lingkungan Target Verifikasi**: Proyek Supabase **`e17course-staging`** (Staging-First Runbook).

---

## 1. ATURAN BISNIS RESMI (KEPUTUSAN EKSPLISIT PENGGUNA)

Pengguna secara eksplisit menetapkan aturan bisnis untuk alur pendaftaran dan hak akses:
1. **Pendaftaran Publik = Calon Pembeli**: Setiap pendaftaran mandiri melalui antarmuka web publik (`/pembeli/register` atau modal checkout) adalah **calon pembeli tanpa hak peran LMS** (`public.users.role = NULL`), serta dicatat sebagai prospek CRM di tabel `marketing_leads`.
2. **Promosi Peran Menjadi Siswa**: Pengguna baru **HANYA** mendapatkan peran `'siswa'` setelah transaksi pesanan disetujui / dikonfirmasi oleh admin platform melalui alur checkout berbayar, pendaftaran batch resmi, atau penugasan manual oleh admin.
3. **Larangan Pilihan Peran Mandiri**: Pendaftar publik **DILARANG KERAS** menentukan sendiri perannya menjadi `admin`, `mentor`, maupun `siswa` melalui `user_metadata` saat pendaftaran.
4. **Perlindungan Akun Eksisting**: Migrasi tidak mengubah atau men-demote akun yang sudah ada sebelumnya di database.

---

## 2. REKAPITULASI PENGUJIAN STAGING SEBELUMNYA (FASE 1 & RPC)

Pengguna telah berhasil mengaplikasikan baseline staging (`01` dan `02`), memverifikasi 16 PASS dan 2 INFO (46 tabel, 14 fungsi, 155 kebijakan RLS publik, 28 kebijakan storage, 2 pemicu auth, 0 baris data pengguna/pesanan/storage, PostgreSQL 17.11).

Selanjutnya, berkas migrasi Fase 1 (`000001`) dan RPC (`000002`) telah diterapkan pada staging dengan hasil pengujian:
- **CSV 1 (Pemeriksaan Metadata Guard)**: 9 kriteria terpenuhi (*true*), 1 kriteria teks (*false*) dengan penyebab perbedaan teks belum diketahui secara pasti (*unknown*).
- **CSV 2 (Badan Fungsi Live)**: Terbukti 100% identik dengan migrasi `20261019000002_marketing_rpc_security.sql` setelah normalisasi CRLF; guard otorisasi berada di baris awal sebelum akses tabel, disertai kode error 42501 dan 22023.
- **Uji Runtime Negatif di SQL Editor**: Panggilan `sync_curriculum_lms_and_marketing(NULL, 'pull_from_lms')` menghasilkan exception terverifikasi:
  `ERROR: 42501: Akses ditolak: Hanya admin yang diizinkan menjalankan sinkronisasi kurikulum` pada baris 11.
- **Catatan Kalibrasi Bukti**: Pengujian di atas membuktikan penolakan runtime negatif di level database SQL Editor; namun **BUKAN pengujian positif menyeluruh dari sisi klien REST API, validasi token JWT, maupun evaluasi RLS per-request**.

---

## 3. PERUBAHAN YANG DIIMPLEMENTASIKAN

### A. Migrasi Database (`supabase/migrations/20261019000003_signup_role_and_crm_security.sql`)
1. **Penghapusan Default Kolom Peran (DROP DEFAULT)**:
   `ALTER TABLE public.users ALTER COLUMN role DROP DEFAULT;`
   Menjamin metadata `column_default` bernilai SQL NULL (tanpa default implisit) dan kolom tetap nullable sehingga pengguna baru yang mendaftar memiliki `role = NULL`. Nilai `NULL` secara otomatis mencegah pengguna publik mendapatkan hak akses luas pada fungsi LMS `public.app_is_lms_member()` yang mengizinkan siapa pun yang memiliki peran siswa.
2. **Pembaruan `public.handle_new_user()`**:
   - Menyetel `SET search_path = ''`.
   - Mengabaikan semua string peran pada `raw_user_meta_data->>'role'` (baik 'admin', 'mentor', 'siswa', maupun teks acak).
   - Selalu memasukkan baris pengguna baru dengan `role = NULL`.
3. **Pembaruan `public.guard_users_role()`**:
   - `SET search_path = ''`.
   - Menghilangkan celah `auth.uid() IS NULL` (tidak lagi membypass pemeriksaan).
   - Mengambil konteks peran database yang tepercaya melalui `current_setting('role', true)` dengan fallback ke `session_user`.
     *(Di dalam fungsi `SECURITY DEFINER`, `current_user` selalu bernilai `'postgres'`, sehingga pemeriksaan `current_user` dihindari)*.
   - Panggilan dari non-admin saat `INSERT` yang menyertakan `role IS NOT NULL` ditolak dengan exception SQLSTATE `42501`.
   - Panggilan dari non-admin saat `UPDATE` yang mengubah peran apa pun ditolak dengan exception SQLSTATE `42501` (pengguna tetap dapat mengedit profil sendiri selama peran tidak berubah).
   - Memvalidasi admin aplikasi melalui `COALESCE(public.app_is_admin(), false)`.
4. **Pembaruan `public.handle_marketing_signup()`**:
   - Menggunakan nilai `source` yang valid: `'web_register'` (mematuhi batasan `marketing_leads_source_check`).
   - Idempoten: `ON CONFLICT (email)` **HANYA** memperbarui `last_activity = now()`, tanpa me-reset status prospek, catatan admin, atau relasi konversi saat pengguna login ulang.
5. **Pembaruan `public.ensure_marketing_profile()`**:
   - Mewajibkan sesi terautentikasi (`auth.uid() IS NOT NULL`, fail-closed 42501).
   - Membuat profil dengan `role = NULL` jika belum ada (tidak pernah menimpa peran akun eksisting).
   - Hanya mencatat prospek di `marketing_leads` jika `role IS NULL` (akun admin, mentor, atau siswa tidak dibuatkan lead baru).
   - Mengembalikan `role` atau `'guest'` untuk kompatibilitas UI.
6. **Pengetatan Hak Akses Eksekusi (ACL)**:
   - Mencabut izin eksekusi dari `PUBLIC` dan `anon` untuk fungsi pemicu dan `ensure_marketing_profile()`.

### B. Metadata Pendaftaran Marketing
1. `src/app/[locale]/(marketing)/pembeli/register/page.tsx`:
   - Mengirim metadata `{ full_name: name, signup_source: 'marketing' }` saat memanggil `supabase.auth.signUp()`.
   - **TIDAK** mengirim metadata `role`.
   - Pendaftaran email yang memerlukan konfirmasi tidak lagi memaksakan pemanggilan `ensure_marketing_profile` tanpa sesi aktif.
2. `src/components/marketing/sections/CheckoutLoginModal.tsx`:
   - Mengirim `signup_source: 'marketing'` tanpa metadata peran.
   - **Menghapus dependensi browser upsert langsung ke `users`**: pembuatan profil kini ditangani secara otoritatif oleh pemicu database.

### C. Kompatibilitas Provisi Admin (4 File Aksi Admin LMS - Total 13 Aksi)
1. Seluruh 13 Server Action yang diekspor pada 4 berkas admin berikut diproteksi oleh `verifyMarketingAdmin()` sebelum memanggil klien dengan hak istimewa (*service role*):
   - `src/app/(lms)/(dashboard)/admin/users/actions.ts` (5 aksi: `getAdminAndMentorUsers`, `createInternalUser`, `updateUserRole`, `revokeUserAccess`, `assignBatchesToMentor`)
   - `src/app/(lms)/(dashboard)/admin/mentors/actions.ts` (4 aksi: `createMentorAccount`, `assignBatchesToMentor`, `removeMentor`, `getMentorDetailWithStats`)
   - `src/app/(lms)/(dashboard)/admin/students/actions.ts` (2 aksi: `addManualStudent`, `resendActivationEmail`)
   - `src/app/(lms)/(dashboard)/admin/students/import/actions.ts` (2 aksi: `processBulkImport`, `getActiveBatches`)
2. **Promosi Peran Siswa Bersyarat & Propagasi Kegagalan**:
   Pada `addManualStudent` dan `processBulkImport`, setelah pendaftaran batch berhasil, peran pengguna secara eksplisit diperbarui menjadi `'siswa'` **HANYA JIKA** peran pengguna saat ini masih `NULL` (`.is('role', null)`).
   - Jika pembaruan menghasilkan error database, proses digagalkan (*propagated as failure*).
   - Jika 0 baris diperbarui, sistem memverifikasi apakah profil pengguna sudah memiliki peran non-NULL (misalnya akun staf/mentor yang ada). Jika profil tidak ada atau perannya tetap `NULL`, operasi dilaporkan sebagai kegagalan.
3. **Pemberian Peran Staf & Validasi Allowlist**:
   Pada `createInternalUser` dan `updateUserRole`, peran yang diterima divalidasi terhadap allowlist `['admin', 'mentor']`. Pembaruan peran pada `users` diperiksa jumlah barisnya (`select('id, role')`).
4. **Penggunaan ID Aktor Terverifikasi**:
   Pencatatan log audit dan pembuatan job impor massal menggunakan `auth.user.id` yang terverifikasi dari sesi admin, bukan mempercayai `adminId` dari form input klien.

---

## 4. PERINGATAN ROLLOUT PRODUKSI & RISIKO RESIDUAL

1. **Pemeriksaan Akun Berhak Istimewa Eksisting Sebelum Rollout Produksi**:
   Meskipun migrasi ini tidak mengubah baris pengguna yang sudah ada, **pemilik platform wajib meninjau daftar akun dengan peran 'admin' dan 'mentor' di database produksi sebelum migrasi diterapkan ke produksi**. Karena pada sistem terdahulu `handle_new_user()` mempercayai `user_metadata.role`, ada kemungkinan teoretis pengguna pernah mendaftar dengan metadata khusus. Peninjauan ini adalah langkah kehati-hatian (*precautionary audit*); laporan ini tidak mengklaim telah terjadi eksploitasi historis. Dilarang mengekspor data akun pengguna secara sembarangan.
2. **Keterbatasan Pengujian SQL Editor vs Real JWT**:
   Di dalam Supabase SQL Editor, sesi umumnya menggunakan peran database administratif `postgres` (bukan klaim bahwa atribut `rolsuper` aktif). Pengujian penolakan hak akses peran pada SQL Editor **WAJIB** mengeksekusi `SET LOCAL ROLE authenticated;` terlebih dahulu untuk mensimulasikan pemanggil biasa. Menjalankan kueri pengujian langsung di bawah peran `postgres` tentu akan mengizinkan penulisan peran karena peran tersebut adalah pemilik database. Simulasi ini adalah pengujian internal SQL, bukan pengujian API gateway sesungguhnya.
3. **Kata Sandi Default (Risiko Residual)**:
   Pembuatan akun staf dan siswa secara manual saat ini masih menggunakan kata sandi awal `'password123'`. Hal ini merupakan perilaku bawaan repositori yang dipertahankan untuk kompatibilitas; perbaikan tata kelola kata sandi awal (misalnya pengiriman tautan aktivasi mandiri) dicatat sebagai risiko residual untuk fase berikutnya.
4. **Aksi LMS di Luar 4 Berkas**:
   Server actions LMS lain di luar keempat berkas admin di atas tetap berstatus residual dan belum diproteksi oleh guard admin ini.
5. **Urutan Rilis Aplikasi/Database Produksi Belum Disetujui**:
   Jangan deploy seluruh perubahan aplikasi ini ke produksi atau menguji signup pada aplikasi yang masih menunjuk produksi. Metadata baru `signup_source = marketing` akan mengaktifkan pemicu lama yang memakai source tidak valid `register` jika perbaikan database belum terpasang. Sebaliknya, penghapusan default/kepercayaan metadata role dapat memutus provisi siswa lama jika aplikasi belum memberikan role secara eksplisit. Sebelum produksi diperlukan rencana transisi kompatibel (misalnya backend provisi dahulu tanpa marker frontend baru, kemudian migrasi database, baru marker frontend), pengujian, backup terverifikasi, dan izin pemilik. Tahap sekarang hanya SQL di staging; `.env.local` tidak diganti.
6. **Provisi Aplikasi Belum Atomik Lintas API**:
   Pembuatan akun Auth, enrollment, dan promosi peran menggunakan beberapa panggilan API. Jika langkah akhir gagal, akun/enrollment sebelumnya mungkin sudah tersimpan. Jangan menganggap respons gagal membatalkan semua langkah atau mengulang pembuatan akun secara otomatis. Migrasi database tetap atomik, dan fixture regresi SQL terpisah dibatalkan dalam satu transaksi. Respons bulk import bernilai `success = false` jika tidak ada satu pun siswa yang berhasil; hasil parsial tetap menyertakan rincian berhasil/gagal.

---

## 5. PANDUAN PENGUJIAN STAGING BERTAHAP

### Langkah 1: Eksekusi Migrasi di Staging
Buka SQL Editor pada proyek `e17course-staging` dan jalankan:
`supabase/migrations/20261019000003_signup_role_and_crm_security.sql`
Pastikan transaksi berhasil di-commit tanpa error.

### Langkah 2: Verifikasi Metadata Read-Only
Jalankan kueri verifikasi:
`docs/audit/verify_signup_role_and_crm_security.sql`
Pastikan seluruh 10 metrik menghasilkan status **`PASS`** (0 baris FAIL):
- `users_role_dropped_default_and_nullable`: PASS
- `handle_new_user_search_path_empty`: PASS
- `guard_users_role_search_path_empty`: PASS
- `handle_marketing_signup_search_path_empty`: PASS
- `ensure_marketing_profile_search_path_empty`: PASS
- `ensure_marketing_profile_anon_revoked`: PASS
- `ensure_marketing_profile_authenticated_granted`: PASS
- `guard_users_role_trg_active_and_bound`: PASS
- `on_auth_user_created_active_and_bound`: PASS
- `on_marketing_signup_active_and_bound`: PASS

### Langkah 3: Uji Regresi Simulasi Database Staging
Jalankan skrip regresi transaksional:
`docs/audit/staging_signup_role_regression.sql`
Skrip ini diakhiri dengan `ROLLBACK;` penuh dan memvalidasi:
- Pembuatan profil melalui INSERT fixture auth dengan metadata role 'admin', 'mentor', 'siswa', atau acak: metadata diabaikan, profil wajib ada dengan role NULL. Pendaftaran ini tidak diharapkan menghasilkan 42501.
- Pendaftaran marketing membuat lead CRM dengan source 'web_register'.
- Penolakan pembaruan peran mandiri dari NULL ke 'admin' via UPDATE (SQLSTATE 42501).
- Penolakan klaim spoofed service_role pada request.jwt.claims jika SQL role adalah authenticated (SQLSTATE 42501).
- Izin pembaruan profil pengguna sendiri tanpa perubahan peran (1 baris terdampak).
- Idempotensi ensure_marketing_profile() mempertahankan status dan catatan CRM.
- Promosi peran sah oleh peran database tepercaya (service_role).
- Penolakan INSERT role oleh SQL role authenticated tanpa auth.uid(), dengan pesan guard spesifik 42501.

Jika semua assertion selesai, skrip menghasilkan satu baris `status = PASS` dan `skenario_database_internal = 8`, lalu diakhiri `ROLLBACK`. Skrip ini belum dieksekusi oleh asisten ke PostgreSQL. Identitas project tetap harus diperiksa manual; guard hanya memeriksa kekosongan auth, profil, dan lead. Jika error, berhenti; jangan COMMIT transaksi pengujian. Transaksi terbuka harus dibatalkan pada koneksi yang sama.

---

## 6. HASIL PENGUJIAN OFFLINE & CATATAN VERIFIKASI

1. **Uji Otorisasi Provisi Admin (`tests/admin-provisioning-security.test.cjs`)**:
   - `node --test tests/admin-provisioning-security.test.cjs` -> **2 suites (13 tests), 0 failed**.
   - Menguji penolakan seluruh 13 Server Actions pada 4 file admin terhadap pemanggil Anonymous, Siswa, Mentor, dan Calon Pembeli sebelum inisialisasi klien admin.
   - Menguji allowlist peran staf `['admin', 'mentor']`.
   - Menguji propagasi kegagalan pembaruan peran siswa dan perlindungan terhadap peran staf yang sudah ada.
2. **Uji Validasi Migrasi & Metadata Frontend (`tests/verify_signup_migration.py`)**:
   - `python3 tests/verify_signup_migration.py` -> **11 tests passed, 0 failed**.
   - Memverifikasi struktur DROP DEFAULT, isolasi search_path kosong, logika trusted role guard_users_role, 10 metrik verifikasi read-only, dan ketiadaan browser upsert pada modal login.
3. **Catatan Batasan Teknis**:
   - Pemeriksaan TypeScript "0 errors" merujuk pada keabsahan sintaksis dan transpilasi modul terarah, bukan full project `tsc --noEmit` yang mengalami timeout lingkungan.
   - Uji baseline Python (`tests/test_staging_baseline.py`) tanpa variabel lingkungan akan melewatkan (*skip*) uji paritas eksternal (8 pass, 1 skip); pengujian 9 pass penuh mensyaratkan penyetelan eksplisit `STAGING_DUMP_PATH`, `STAGING_PREFLIGHT_PATH`, dan `STAGING_POLICIES_PATH`.

## 7. REVIEW DAN VERIFIKASI KOORDINATOR

- Coder mengerjakan implementasi substantif migrasi, enam berkas aplikasi, diagnostik, dokumentasi, dan tes. Koordinator membandingkan delta keenam berkas aplikasi dengan snapshot tepat sebelum delegasi, bukan menganggap seluruh diff Git sebagai perubahan baru.
- Koreksi kecil langsung OpenAI: pemeriksaan skema tipe kolom dan timing trigger; respons bulk import tidak lagi sukses jika semua baris gagal; penambahan assertion profil harus benar-benar ada, fixture metadata mentor, penolakan tanpa UID dengan pesan spesifik, normalisasi klaim simulasi, dan klarifikasi keterbatasan/urutan rollout.
- Verifikasi ulang oleh koordinator: `python3 tests/verify_signup_migration.py` **11 lulus**; `node --test tests/admin-provisioning-security.test.cjs` runner **13 lulus** (11 subtest dalam 2 grup); `node --test tests/marketing-security.test.cjs` runner **42 lulus**; tes paritas RPC dengan input CSV produksi eksplisit **9 lulus**; tes baseline dengan ketiga input staging eksplisit **9 lulus**. Semua exit 0.
- Enam berkas TS/TSX: **0 diagnostic error sintaksis/transpilasi**. Ini bukan full typecheck, lint, build, atau tes browser.
- Pemeriksaan leksikal tambahan: migrasi diapit BEGIN/COMMIT tanpa top-level UPDATE/INSERT/DELETE; diagnostik satu pernyataan WITH/SELECT; fixture diapit BEGIN/ROLLBACK tanpa top-level COMMIT. Bukan parsing/eksekusi PostgreSQL.
- Migrasi `000003`, diagnostik fase 3, dan fixture regresi **belum dieksekusi oleh asisten di PostgreSQL**. Hasil runtime harus dicatat setelah pengguna menjalankan di staging. Tidak ada commit, push, deploy, perubahan environment, atau eksekusi produksi oleh asisten.
