# PANDUAN IMPOR BASELINE STAGING: E17 COURSE

**Dokumen**: Panduan Langkah demi Langkah Eksekusi Baseline Staging  
**Sasaran Lingkungan**: Proyek Supabase **`e17course-staging`** BARU & BERSIH (FRESH STAGING ONLY)  
**Tujuan**: Mereproduksi skema baseline produksi secara persis di lingkungan staging terisolasi agar pengujian perbaikan keamanan (Fase 1 dan Fase 2) dapat dilakukan tanpa risiko merusak database produksi.

---

## 1. PERINGATAN PENTING & BATASAN KEAMANAN

1. **DILARANG MENJALANKAN DI PRODUKSI**:
   Skrip di dalam direktori `docs/staging/` dirancang khusus untuk proyek staging yang baru dibuat. Guard kekosongan di dalam skrip akan menggagalkan eksekusi jika database target sudah memiliki tabel aplikasi, namun **pengguna tetap wajib memeriksa secara manual bahwa proyek yang aktif di dashboard Supabase adalah `e17course-staging`**, bukan proyek produksi.
2. **BASELINE MEMUAT KERENTANAN ASLI PRODUKSI SECARA SENGAJA**:
   Baseline ini mereproduksi kondisi awal produksi apa adanya, termasuk:
   - RPC `public.sync_curriculum_lms_and_marketing` yang masih dapat dieksekusi publik tanpa guard peran admin.
   - Pemicu signup yang belum menangani sinkronisasi peran CRM secara tuntas.
   - Kebijakan RLS `payment_accounts` yang mengizinkan ALL bagi pengguna login.
   - Kebijakan `storage.objects` yang masih terbuka untuk seluruh akun login.
   **Dilarang memasukkan akun atau data pengguna riil ke lingkungan staging ini sebelum seluruh migrasi perbaikan diaplikasikan!**
3. **TIDAK ADA DATA PENGGUNA ATAU KREDENSIAL YANG DIIMPOR**:
   Skrip baseline hanya memuat skema (tabel, enum, view, fungsi, indeks, trigger, RLS policy). Tidak ada baris tabel pengguna (`public.users`, `auth.users`), pesanan, slip pembayaran, atau token rahasia yang disalin dari produksi.
4. **BATASAN SQL EDITOR & PERILAKU TRANSAKSI ATOMIK**:
   Berkas `01_public_schema_baseline.sql` berukuran ~149 KB (terdiri atas 46 tabel dan 155 kebijakan RLS). Kemampuan Supabase SQL Editor mengeksekusi berkas besar bervariasi bergantung pada latensi jaringan dan batas editor browser:
   - Coba jalankan seluruh skrip sekaligus dalam satu tab.
   - Jika terjadi batas memori editor browser atau timeout, laporkan error kepada koordinator dan **JANGAN mencoba menjalankan potongan parsial secara mandiri**.
   - Seluruh perintah diapit `BEGIN; ... COMMIT;`. Jika terjadi error sintaks atau precheck gagal, transaksi PostgreSQL menjadi *aborted* dan perubahan tidak dapat di-commit. `ROLLBACK;` membatalkan transaksi tersebut; ini bukan perintah menyimpan perubahan. Jangan menganggap server pool otomatis melakukan pembersihan tanpa verifikasi.
5. **STATUS LINGKUNGAN BUKAN REPLIKA PENUH SISTEM**:
   Keberhasilan eksekusi baseline skema dan storage policy **TIDAK serta-merta berarti lingkungan produksi terklon 100%**. Objek berkas fisik dan konfigurasi bucket eksternal lain (`avatars`, `bulk-imports`, `certificates`, dsb.) tidak diprovisi dalam fase ini kecuali bucket uji `payment-proofs`.

---

## 2. URUTAN LANGKAH EKSEKUSI DI SUPABASE SQL EDITOR

Pastikan Anda telah masuk ke dashboard Supabase pada proyek **`e17course-staging`**.

### Langkah 1: Eksekusi `01_public_schema_baseline.sql`
1. Buka menu **SQL Editor** pada proyek `e17course-staging`.
2. Buat tab kueri baru dan salin seluruh isi berkas:
   `docs/staging/01_public_schema_baseline.sql`
3. Klik tombol **Run**.
4. **Verifikasi Hasil**:
   - Pastikan muncul pesan sukses: `Success. No rows returned` (atau hasil commit transaksi).
   - Jika muncul error `PRECHECK GAGAL`, pastikan skema `public` belum memuat tabel apa pun.

### Langkah 2: Eksekusi `02_auth_storage_baseline.sql`
1. Setelah Langkah 1 berhasil di-commit, buat tab kueri baru.
2. Salin seluruh isi berkas:
   `docs/staging/02_auth_storage_baseline.sql`
3. Klik tombol **Run**.
4. **Verifikasi Hasil**:
   - Skrip akan memverifikasi bahwa `public.users` sudah ada, `auth.users` dan `public.users` masih berstatus 0 baris, lalu memasang 2 trigger pada `auth.users`, membuat bucket uji `payment-proofs`, dan memulihkan 28 kebijakan RLS pada `storage.objects`.

### Langkah 3: Eksekusi Verifikasi Read-Only `03_verify_baseline.sql`
1. Buka tab kueri baru.
2. Salin seluruh isi berkas:
   `docs/staging/03_verify_baseline.sql`
3. Klik tombol **Run**.
4. **Kriteria Kelulusan Verifikasi**:
   Periksa kolom `match_status` pada hasil kueri:
   - **0 baris FAIL** (tidak boleh ada satupun baris bertanda `FAIL`).
   - 16 metrik bertanda status **`PASS`**:
     - `enums_count`: 9
     - `public_tables_count`: 46
     - `public_views_count`: 1 (`marketing_leads_crm`)
     - `public_functions_count`: 14
     - `public_policies_count`: 155
     - `public_triggers_count`: 5
     - `auth_triggers_count`: 2
     - `storage_policies_count`: 28
     - `payment_proofs_bucket_exists`: 1
     - `storage_objects_rows`: 0
     - Seluruh baris tabel bisnis (`auth_users`, `public_users`, `checkout_orders`, `marketing_leads`, `enrollments`, `video_access`): **0**.
   - 2 metrik sistem bertanda status **`INFO`** (`postgresql_version`, `extensions_installed`).

---

## 3. HASIL VERIFIKASI OFFLINE & BATASAN PENGUJIAN

Pengujian integritas terhadap berkas-berkas baseline ini dijalankan secara offline menggunakan modul uji Python:
- Perintah eksekusi uji paritas eksternal:
  ```bash
  STAGING_DUMP_PATH="/path/to/dump.sql" \
  STAGING_PREFLIGHT_PATH="/path/to/preflight.csv" \
  STAGING_POLICIES_PATH="/path/to/policies.csv" \
  python3 tests/test_staging_baseline.py
  ```
- **Batasan Evaluasi**: Pengujian offline memvalidasi struktur teks, integritas leksikal, regex, tokenisasi pernyataan SQL, dan paritas karakter demi karakter dari 14 badan fungsi. **Pengujian ini tidak mengeksekusi pernyataan DDL ke mesin PostgreSQL live**, sehingga evaluasi runtime aktual akan terjadi pada Langkah 1-3 di atas di Supabase SQL Editor staging.
