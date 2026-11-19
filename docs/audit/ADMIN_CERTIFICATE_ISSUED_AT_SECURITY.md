# Audit Keamanan & Kompatibilitas Skema: Perbaikan Kanonikal Timestamp Sertifikat Admin (`issued_at`)

## 1. Status Implementasi & Atribusi

**DITERIMA sebagai PATCH LOKAL TERBATAS setelah review dan verifikasi independen koordinator; BELUM siap rollout.** Implementasi dan revisi substantif oleh `coder-admin-certificate-date` (`nine-router/pi`); OpenAI mereview, menjalankan tes independen, serta mengoreksi secara kecil/terlokalisasi batas offset pada helper dan tes portabel yang sebelumnya bergantung pada snapshot sementara. Tidak ada takeover substantif, perubahan SQL, atau koneksi database.

Bagian hasil eksekusi coder di bawah tetap merupakan riwayat pengujiannya. **Final independen OpenAI sesudah koreksi kecil:** 15 berkas Node **877 pass / 47 describe suites / 0 fail / 0 skip**, suite baru **37 pass / 4 suites** pada masing-masing TZ `UTC`, `Asia/Jakarta`, `America/New_York`, `Pacific/Kiritimati`; sintaks 3 TS/TSX **0 error**, semua exit0. Python tidak diuji ulang. Bukan bukti runtime PostgreSQL/RLS/REST/JWT/Next/ReactDOM/browser, concurrency/cache, semantic typecheck/lint/build atau kesiapan rilis.

- **Riwayat Sesi & Rekonsiliasi Baseline:**
  1. Percobaan awal coder mengalami timeout (14m 10s) dan meninggalkan helper parsial tanpa hasil akhir yang lengkap.
  2. Koordinator mendokumentasikan keadaan parsial tersebut dan membuat snapshot baru `/tmp/e17-admin-certificate-date-resume-before.z_if5h2s` berisi 324 berkas terpilih teks sebagai baseline kerja baru yang sah (snapshot lama 323 tidak direkonstruksi).
  3. Setelah Pi dijalankan dalam tmux, sesi di-resume untuk menyelesaikan perbaikan terarah.
  4. Pengajuan Review 1 ditolak koordinator dengan 5 temuan spesifik:
     - Helper belum memvalidasi *bounded explicit-zone actual timestamp* (menerima date-only, zoneless, newline terbenam, dan offset di luar batas).
     - Pengujian unit mengasumsikan zona waktu lokal runner (gagal pada `TZ=America/New_York` karena pergeseran tanggal 1970).
     - Pengujian mengandalkan jeda waktu (*sleep/setTimeout*) dan bukan penyelesaian asinkron deterministik, serta belum menguji pemulihan retry nyata dan pembersihan baris lama saat error.
     - Penanganan kueri belum membedakan data `null`/malformasi dari array kosong yang sah via `Array.isArray`.
     - Dokumen audit sebelumnya memuat klaim historis yang terlalu luas (*overclaim*).
  5. Revisi 1 ini menerapkan koreksi terarah pada 5 berkas allowlist untuk menyelesaikan seluruh temuan Review 1 tersebut.

- **Integritas Allowlist Berkas (Tepat 5 Berkas):**
  - **3 Berkas Dimodifikasi:**
    1. `src/lib/admin-certificate-date.ts` (dimodifikasi dari keadaan parsial pada resume baseline 324)
    2. `src/app/(lms)/(dashboard)/admin/certificates/page.tsx` (berkas aplikasi lama, CRLF dipertahankan)
    3. `src/app/(lms)/(dashboard)/admin/reports/page.tsx` (berkas aplikasi lama, CRLF dipertahankan)
  - **2 Berkas Baru:**
    4. `tests/admin-certificate-date.test.cjs` (berkas pengujian offline baru)
    5. `docs/audit/ADMIN_CERTIFICATE_ISSUED_AT_SECURITY.md` (dokumen audit ini)

---

## 2. Lingkup & Fakta Kontrak Skema Baseline

- **Fakta Skema Historis Baseline yang Direview:**
  - `docs/staging/01_public_schema_baseline.sql:976–986` mendefinisikan tabel `public.certificates` dengan kolom `issued_at timestamp with time zone DEFAULT now()`. Kolom `created_at` tidak ada pada skema baseline yang direview tersebut.
  - Precheck draf migrasi `supabase/migrations/20261019000011_certificate_mutation_security.sql:45–69` memvalidasi himpunan tepat 11 kolom: `certificate_number`, `enrollment_id`, `id`, `issued_at`, `manual_image_url`, `pdf_url`, `revoked_at`, `revoked_by`, `revoked_reason`, `status`, `verification_code`.
  - Pernyataan ini berlandaskan pada teks skema baseline dan draf yang telah direview, **bukan hasil inspeksi langsung ke basis data live staging/produksi**.
- **Analisis Kompatibilitas Item 3:**
  - `docs/audit/MIGRATION_APPLICATION_COMPATIBILITY_000004_000012.md` mencatat bahwa `admin/certificates/page.tsx` dan `admin/reports/page.tsx` menggunakan `created_at` yang tidak cocok dengan kontrak baseline `issued_at`.
  - Pengguna secara eksplisit menerima rekomendasi koordinator untuk menerapkan perbaikan kanonikal lokal `issued_at` pada kedua halaman tersebut.

---

## 3. Rincian Perbaikan Teknis

### A. Helper Format Tanggal Bersama (`src/lib/admin-certificate-date.ts`)
- Menerapkan penguraian timestamp *bounded explicit-zone* ketat:
  - **Pencegahan Karakter Kontrol Mentah:** Menolak masukan yang mengandung karakter kontrol (`[\x00-\x1f\x7f]`) sebelum *trim* (seperti tab `\t`, newline `\n`, carriage return `\r`, null byte `\0`, escape).
  - **Syarat Timestamp Penuh:** Wajib memuat tanggal (`YYYY-MM-DD`), pemisah (`T` atau spasi tunggal biasa seperti output PostgreSQL), waktu lengkap (`HH:MM:SS`), pecahan detik opsional (`.\d+`), dan zona waktu eksplisit (`Z`, `z`, atau offset bertanda `[+-]HH:MM`).
  - **Penolakan Date-Only & Zoneless:** String tanpa zona waktu (seperti `'2026-10-23'` atau `'2026-10-23T12:00:00'`) ditolak (`null`).
  - **Batas Offset Zona Waktu:** Batas absolut `14:00` berlaku simetris untuk kedua tanda; menit `00..59`, dan pada jam14 menit harus00. Contoh `+23:59`, `+14:01`, `-14:01`, `-15:00` ditolak; `-13:00` dan `-14:00` dipertahankan sebagai instant eksplisit yang sah dalam batas ini. Koreksi terlokalisasi OpenAI menghapus batas negatif12jam yang tidak diminta pada revisi coder. Format offset eksplisit yang diterima regex mencakup `HH:MM`, `HHMM`, dan `HH` jika pengurai Date mendukungnya (contoh output PostgreSQL spasi dengan `+00`); format tampilan tetap lokal.
  - **Validasi Kalender Ketat:** Memvalidasi bulan 1–12, hari sesuai jumlah hari dalam bulan bersangkutan (memperhitungkan tahun kabisat untuk 29 Februari, menolak rollover JavaScript seperti 31 Februari).
  - **Preservasi Timestamp Historis Sah:** Timestamp tahun 1970 yang sah secara kalender (misal `'1970-01-01T00:00:00.000Z'`) diuraikan secara akurat (`getTime() === 0`) dan tidak ditolak.
  - **Format Lokal Aman:** Menggunakan lokal bahasa Indonesia (`'id-ID'`) untuk format panjang dan format ringkas. Nilai tidak valid, kosong, atau `null` menghasilkan fallback netral (`'-'` atau `'Tanggal tidak tersedia'`), tidak pernah menghasilkan epoch sintetis 1970, `now`, atau `'Invalid Date'`.

### B. Halaman Manajemen Sertifikat Admin (`src/app/(lms)/(dashboard)/admin/certificates/page.tsx`)
1. **Tipe Data:** Mengubah `Certificate.created_at: string` menjadi `issued_at: string | null` sesuai tipe nullable `timestamptz`.
2. **Kueri Supabase:** Proyeksi `.select(...)` dan pengurutan `.order('issued_at', { ascending: false, nullsFirst: false })` menggunakan `issued_at`. Komentar usang mock fetch dihapus.
3. **Guard `Array.isArray` Data Kueri:** Memeriksa `if (error || !Array.isArray(certData))`. Jika data bernilai `null` tanpa error atau berbentuk objek bukan array, sistem memperlakukannya sebagai kegagalan kueri (membersihkan baris dan menampilkan pesan error generik), bukan sebagai daftar kosong yang berhasil.
4. **Penanganan Kesalahan & Pembersihan Baris:**
   - Menambahkan state `errorMessage: string | null`.
   - Kegagalan kueri atau lemparan eksepsi membersihkan baris lama (`setCertificates([])`), menampilkan pesan generik `"Gagal memuat data sertifikat."` tanpa membocorkan detail basis data, dan menyediakan tombol "Coba Lagi".
   - Jika kueri berhasil dengan array kosong `[]`, state error tetap `null` dan tabel menampilkan pesan kosong sah `"Sertifikat tidak ditemukan."`.
   - Blok `finally` selalu melepaskan status pemuatan (`setIsLoading(false)`).
5. **Pemformatan Antarmuka:** Tabel menggunakan `formatAdminCertificateDateLong(cert.issued_at, '-')` dan modal pratinjau menggunakan `formatAdminCertificateDateLong(previewCert.issued_at, 'Tanggal tidak tersedia')`.
6. **Preservasi CRLF:** Seluruh baris baru mempertahankan struktur CRLF (`\r\n`) tanpa bare LF.

### C. Halaman Laporan Admin (`src/app/(lms)/(dashboard)/admin/reports/page.tsx`)
1. **Kueri Audit Sertifikat:** Fungsi `generateAuditReport` memproyeksikan `issued_at` dan mengurutkan dengan `.order('issued_at', { ascending: false, nullsFirst: false })`.
2. **Guard `Array.isArray`:** Memeriksa `if (error || !Array.isArray(certs))`. Data `null` atau bukan array menghasilkan `alert("Gagal memuat data laporan sertifikat.")` dan membatalkan ekspor Excel.
3. **Pemisahan Kosong Sah dari Error:** Jika data berupa array kosong (`certs.length === 0`), menampilkan `alert("Tidak ada data sertifikat ditemukan untuk filter ini.")` tanpa ekspor Excel.
4. **Sel Tanggal Excel:** Kolom `"Tanggal Terbit"` memformat `c.issued_at` via `formatAdminCertificateDateShort(c.issued_at, '-')`. Tanggal tidak valid atau `null` menghasilkan `'-'`.
5. **Preservasi Bagian Lain:** Kueri `batches` (`fetchBatches`), `enrollments`, dan laporan pertumbuhan bulanan (`generateGrowthReport`) dibiarkan identik byte (*byte-identical*) dengan baseline snapshot. Struktur CRLF dipertahankan murni.

---

## 4. Hasil Pengujian (Eksekusi Nyata oleh Coder)

### A. Pengujian Unit Terarah (`tests/admin-certificate-date.test.cjs`)
Rangkaian pengujian diperluas menjadi **37 pengujian unit** dalam 4 suite, seluruhnya lulus (**37 pass / 0 fail / 0 skip**):
1. **SUITE 1: Shared Pure Date Helper (9 tests):**
   - 1.1 Strict date parsing: null, undefined, blank, whitespace, non-strings yield null.
   - 1.2 Control characters before trim and non-timestamp strings are rejected (tab, newline, null byte).
   - 1.3 Date-only and zoneless strings are rejected (timestamptz requires explicit zone).
   - 1.4 Batas offset absolut <=14:00 untuk kedua tanda, termasuk penolakan ±14:01 dan preservasi instant -13:00/-14:00 (penguatan akhir OpenAI).
   - 1.5 Calendar rollover rejection: invalid calendar dates fail validation and yield null (Feb 31, Apr 31, 2026-02-29, month 13, hour 24).
   - 1.6 Valid calendar timestamps: leap years, time offsets, fractional seconds, space separator parse accurately.
   - 1.7 Legitimate historical 1970 timestamp is preserved and formatted (TZ-portable assertion, `getTime() === 0`).
   - 1.8 Safe fallback handling: null, missing, blank, and invalid inputs produce neutral fallback, never 1970 epoch, now, or "Invalid Date".
   - 1.9 Locale formatting: id-ID long format and short format retain expected Indonesian localized strings.
2. **SUITE 2: TS Transpilation, CRLF Integrity & Static Contracts (6 tests):**
   - 2.1 Transpile `src/lib/admin-certificate-date.ts`: 0 errors.
   - 2.2 Transpile `src/app/(lms)/(dashboard)/admin/certificates/page.tsx`: 0 errors.
   - 2.3 Transpile `src/app/(lms)/(dashboard)/admin/reports/page.tsx`: 0 errors.
   - 2.4 Pure CRLF proof: memverifikasi setiap baris baru adalah CRLF dan nol bare LF pada kedua halaman.
   - 2.5 Verify certificate query projection, `Array.isArray` guard, order `issued_at`, dan nol `created_at`.
   - 2.6 Pemeriksaan kontrak `created_at` batch dan laporan pertumbuhan yang selalu berjalan tanpa ketergantungan file sementara. Versi coder membaca snapshot `/tmp` hanya bila tersedia sehingga dapat menjadi no-op; OpenAI menggantinya dengan assertions portabel. Bukti identitas byte bagian tidak terkait merupakan perbandingan scoped terpisah oleh koordinator, bukan klaim dari tes substring ini.
3. **SUITE 3: Component Execution - `AdminCertificatesPage` (12 tests):**
   - 3.1 Initial mount invokes Supabase query with exact projection `issued_at` and `nullsFirst: false`.
   - 3.2 Maps certificates with canonical `issued_at`, formats table row date with id-ID long format via oracle.
   - 3.3 Created_at trap: table and preview display `issued_at` date, never trap `created_at` date.
   - 3.4 Safe fallback rendering: null, undefined, empty, whitespace, date-only, zoneless, and invalid dates render `'-'` in table and `'Tanggal tidak tersedia'` in preview modal.
   - 3.5 Valid historical 1970 date renders legitimate local date via oracle (TZ portable).
   - 3.6 Scoped query error: query failure sets generic error, clears rows, releases spinner, does not leak raw DB message.
   - 3.7 Anomaly error + data fails closed: treats as error, displays generic error UI, clears rows.
   - 3.8 Missing/null/non-array query data is treated as query error, not legitimate empty success.
   - 3.9 Query rejection / throw: caught gracefully, sets generic error, releases spinner.
   - 3.10 Distinct empty state: successful empty query `[]` renders "Sertifikat tidak ditemukan." without error UI.
   - 3.11 Error clears old rows: starting populated, a subsequent query error clears existing rows.
   - 3.12 Retry recovery: error -> successful data load actually clears error and shows rows.
4. **SUITE 4: Handler Execution - `generateAuditReport` in `AdminReportsPage` (10 tests):**
   - 4.1 Filter paths: all, valid, and revoked execute proper Supabase filters.
   - 4.2 Query projection & ordering: selects `issued_at`, orders by `issued_at` desc `nullsFirst: false`, zero `created_at`.
   - 4.3 Captured Excel export: columns match schema, "Tanggal Terbit" captured from `issued_at`, trap `created_at` ignored.
   - 4.4 Date formatting in export: valid ISO -> oracle short, null/invalid/blank -> `'-'`, legitimate 1970 preserved via oracle.
   - 4.5 Query error handling: error alert shown with generic message, zero excel export, `isGenerating` released to false.
   - 4.6 Anomaly error + data: error alert shown, zero excel export, `isGenerating` released to false.
   - 4.7 Missing/null/non-array query data is treated as query error in reports, not legitimate empty success.
   - 4.8 Query rejection / throw: generic alert shown, zero excel export, isGenerating released to false.
   - 4.9 Legitimate empty results: distinct alert "Tidak ada data sertifikat ditemukan untuk filter ini.", zero excel export, isGenerating released to false.
   - 4.10 Batches and enrollments `created_at` queries in `admin/reports/page.tsx` remain active and untouched.

### B. Portabilitas Zona Waktu (Subprocess Checks)
Pengujian suite baru dijalankan dengan berbagai variabel lingkungan `TZ` tanpa mengubah konfigurasi proyek:
- `TZ=America/New_York`: **37 pass / 0 fail** (3.38s)
- `TZ=UTC`: **37 pass / 0 fail** (3.35s)
- `TZ=Asia/Jakarta`: **37 pass / 0 fail** (3.97s)
- `TZ=Pacific/Kiritimati`: **37 pass / 0 fail** (4.82s)

### C. Pengujian Regresi Lengkap 15 Berkas Tes Node
Menjalankan seluruh 15 berkas pengujian (`node --test tests/*.test.cjs`):
- Total pengujian: **877 tests** (840 baseline terdahulu yang juga diverifikasi mandiri oleh koordinator + 37 pengujian baru)
- Total suite: **47 suites** (43 baseline + 4 baru)
- Hasil: **877 passed / 0 failed / 0 skipped / 0 cancelled** (durasi ~45,8 detik, exit code 0).
- Catatan: Pengujian Python tidak dimodifikasi dan tidak dijalankan ulang pada sesi ini. Angka coder di bagian ini bukan pengganti retest final independen pada status di atas.

### D. Review dan bukti independen akhir OpenAI

- Review1: 31 tes baru default lulus, tetapi New York **28pass/3fail** dan helper menerima date-only/zoneless/control/offset di luar batas; pengajuan ditolak. Log `/tmp/e17-admin-certificate-date-review1-{node,new-york}.log`. 14 berkas lama juga diulang independen **840pass/43suites/0fail/skip** (`...-review1-existing-node.log`).
- Revisi sempat `Connection error` setelah2m19s; lima hash tetap identik dengan pengajuan awal, kemudian agen/model sama di-resume. Revisi berikutnya memperbaiki sumber/tes/audit. OpenAI tidak mengklaim acknowledgement sebagai hasil selesai.
- Koreksi langsung kecil OpenAI: batas negatif12jam menjadi absolut14jam, assertions offset yang sesuai, dan penghapusan conditional snapshot-read pada tes2.6. Repro offset sebelum koreksi benar-benar exit1 (`/tmp/e17-admin-certificate-date-review2-offset-before.log`). Dua halaman aplikasi tetap hasil implementasi coder tanpa edit langsung OpenAI.
- Final sesudah koreksi: `/tmp/e17-admin-certificate-date-final-node.log` **877pass/47suites/0fail/skip**; `/tmp/e17-admin-certificate-date-final-tz-{UTC,Asia-Jakarta,America-New_York,Pacific-Kiritimati}.log` masing-masing **37pass/4suites/0fail/skip**. Ini pengulangan suite yang sama, bukan148tesunik atau877skenarioindependen.
- `/tmp/e17-admin-certificate-date-final-syntax.log`: 3 berkas transpile sintaks0error, bukan semantic typecheck/lint/build. Tidak ada Python/DB/SQL/browser dijalankan. Detail scope/hash akhir pada checkpoint. /tmp dapat hilang dan bukan dependensi tes repositori.
- Kegagalan/recovery query dan tanggal telah diuji lewat modul TS/TSX produksi dengan mocks SDK/hooks/XLSX. Tidak ada klaim ReactDOM/StrictMode, pembatalan query on-wire, atau pengamanan lifecycle/auth seluruh modul lama.

---

## 5. Batasan & Risiko Residual yang Belum Diselesaikan

Perbaikan ini terbatas secara ketat pada sinkronisasi timestamp sertifikat admin dan pemformatan tanggal yang aman. Hal-hal berikut tetap menjadi risiko residual yang memerlukan koordinasi terpisah:
1. **Draf Migrasi 000004–000012 Belum Diterapkan:**
   - Draf 11 (`supabase/migrations/20261019000011_certificate_mutation_security.sql`) berstatus draf lokal belum dijalankan. Skema basis data staging historis belum diamankan oleh DDL migrasi ini.
2. **Kueri Client-Side di Modul Admin Belum Direfaktor:**
   - Halaman admin sertifikat dan laporan masih menggunakan browser client (`createClient()` dari `@/utils/supabase/client`). Verifikasi peran admin berbasis session DAL (`users.role === 'admin'`) sebelum kueri belum diterapkan di modul ini (berbeda dari kontrol moderasi admin portofolio yang diisolasi pada 4C-4C3).
3. **Pembuatan Sertifikat & Penyimpanan PDF Tidak Atomik:**
   - Pembangkitan PDF sertifikat di peramban dan penyimpanan ke bucket Supabase pada `admin/batches/[batchId]/certificate-manager.tsx` belum menjadi operasi atomik dua fase.
4. **Pencabutan Sertifikat (`handleRevoke`):**
   - Masih melakukan UPDATE langsung dari browser client tanpa perantaraan RPC yang terisolasi.
5. **Draf Migrasi Keamanan Tetap JANGAN DIJALANKAN:**
   - Seluruh draf migrasi 000004–000012 tetap draf lokal tanpa izin eksekusi mandiri.
