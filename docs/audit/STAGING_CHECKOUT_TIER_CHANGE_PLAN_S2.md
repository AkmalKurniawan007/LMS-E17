# DITERIMA SEBAGAI RENCANA AWAL SUMBER SAJA / SOURCE-ONLY / NOT ENGINE-VALIDATED / BLOCKED FOR APPLY

Dokumen ini adalah **draf rencana awal tertarget (S2)** untuk penyesuaian skema dan otorisasi kolom tier pendaftaran di lingkungan staging. Dokumen ini disusun berdasarkan analisis kode sumber repositori, ringkasan metadata katalog parsial per 2026-11-03, dan verifikasi sidik jari sumber koordinator. Dokumen ini **BUKAN IZIN PENERAPAN (NOT APPLY AUTHORITY)** dan **TIDAK MEMUAT KUERI SQL RUNNABLE**.

Seluruh berkas migrasi lama `supabase/migrations/20261019000004` hingga `20261019000012`, skrip preflight/diagnostik/fixture lama, serta katalog produksi P0 **TETAP JANGAN DIJALANKAN (DO NOT RUN)** tanpa review dan otorisasi terpisah. Lingkungan produksi tetap **TIDAK TERSENTUH (UNTOUCHED)**.

---

## 1. Ringkasan Eksekutif dan Kalibrasi Bukti Sumber Eksak

### 1.1 Deskripsi Gejala dan Kalibrasi Penyebab Masalah
Pada pengujian alur admin marketing di antarmuka konfirmasi pesanan (lingkungan staging), konfirmasi pembayaran pesanan manual untuk paket live mentoring (*expert* atau *complete*) terhenti sebelum mutasi dipanggil, menghasilkan galat antarmuka:
> **"Gagal memverifikasi pendaftaran batch sebelumnya."**

Berdasarkan pemeriksaan kode aktif repositori dan metadata katalog segar yang diamati:
1. **Titik Penghentian Pre-flight Kode Aplikasi:**
   Pada fungsi aksi server `confirmCheckoutOrder` (`src/app/(lms)/(dashboard)/admin/marketing/actions.ts:910–918`), aplikasi mengeksekusi kueri pembacaan awal menggunakan sesi admin:
   ```ts
   const { data: pEnroll, error: pEnrollError } = await sessionClient
     .from('enrollments')
     .select('id, user_id, batch_id, status, tier, enrollment_source, checkout_order_id')
     .eq('user_id', orderData.user_id)
     .eq('batch_id', normalizedBatchId)
     .maybeSingle()
   ```
2. **Ketiadaan Kolom `tier` pada Tabel `enrollments` Staging:**
   `[OBSERVED]` Ringkasan metadata katalog sistem PostgreSQL di staging menunjukkan tabel `public.enrollments` memiliki tepat **10 kolom** dan **tidak memiliki kolom `tier`**.
3. **Penyebab yang Sangat Menjelaskan (*Strongly Explains*):**
   `[INFERRED]` Pemanggilan proyeksi `select('... tier ...')` pada tabel yang tidak memiliki kolom tersebut menjadi penjelasan yang sangat kuat atas kegagalan kueri PostgREST (`pEnrollError !== null`). Secara *fail-closed*, baris 917–918 langsung mengembalikan `{ success: false, outcome: 'not_started', error: 'Gagal memverifikasi pendaftaran batch sebelumnya.' }` sebelum RPC mutasi `confirm_checkout_order` dipanggil.
4. **Pembedaan Konseptual: Pembeli Baru Adalah Sah:**
   `[INFERRED]` Pada pembeli baru yang belum pernah terdaftar pada batch target, kueri di atas secara normal mengembalikan `pEnroll === null` dengan `pEnrollError === null`. Tidak adanya pendaftaran sebelumnya **bukan syarat gagal** dan tidak membenarkan workaround pre-enrollment. Ketidakcocokan proyeksi kolom menjelaskan gejala dengan kuat jika aplikasi menggunakan relasi/koneksi yang sama; penyebab galat aktual belum ditangkap langsung.
5. **Kalibrasi Kesimpulan & Batasan Bukti UI:**
   - Tangkapan layar antarmuka pengguna tidak menampilkan kode galat HTTP atau SQLSTATE mentah (seperti PostgreSQL `42703 undefined_column` atau HTTP 400 Bad Request). Galat lain seperti kendala koneksi, timeout jaringan, atau evaluasi RLS pembacaan belum dapat disingkirkan secara mutlak dari tangkapan layar semata.
   - Ketiadaan kolom `tier` adalah penjelasan yang paling konsisten dan kuat, namun penambahan kolom `tier` saja **merupakan kandidat yang kompatibel secara struktural, bukan bukti atau jaminan bahwa seluruh alur konfirmasi pesanan akan otomatis sukses secara *end-to-end***.
   - Klaim terdahulu bahwa konfirmasi "gagal HANYA karena kolom tier" telah dikoreksi sebagai kesimpulan berlebihan (*overclaim*); keberhasilan operasi penuh tetap bergantung pada keutuhan otorisasi, constraint tabel, integritas data pembeli, serta validasi *post-condition*.

### 1.2 Klasifikasi Tingkat Bukti
Setiap fakta teknis dalam dokumen ini diklasifikasikan menggunakan penanda eksplisit:
- `[OBSERVED]`: Fakta yang diverifikasi langsung dari ringkasan metadata katalog segar per 2026-11-03 atau kode sumber repositori aktif saat ini.
- `[INFERRED]`: Kesimpulan teknis logis yang diturunkan dari perbandingan sumber aplikasi dan metadata katalog, namun belum divalidasi melalui eksekusi mesin basis data riil.
- `[UNKNOWN]`: Data katalog atau status runtime yang belum tertangkap oleh metadata parsial dan masih memerlukan verifikasi lebih lanjut.

---

## 2. Fakta Metadata Katalog Segar Staging vs Asumsi Historis

Metadata katalog segar dihimpun koordinator pada **2026-11-03T02:18:41.704487+00:00** melalui konektor read-only tertarget (`e17_staging_amkndigpailvxbsoisbb_metadata`):

### 2.1 Lingkungan Basis Data dan Identitas Sesi
- `[OBSERVED]` **Versi Mesin PostgreSQL:** `server_version_num = 170011` (PostgreSQL 17.11).
- `[OBSERVED]` **Peran Sesi Read-Only:** `current_role = supabase_read_only_user`, `session_role = supabase_read_only_user`.
- `[INFERRED]` **Identitas Proyek Staging:** Label `project_ref = amkndigpailvxbsoisbb` adalah parameter koneksi yang diberikan pengguna, bukan pembuktian identitas akun atau klasifikasi proyek secara independen.
- `[OBSERVED]` **Tabel Biasa Berpemilik `postgres` dengan RLS Aktif Tanpa FORCE:** Delapan tabel teramati dalam skema `public`: `audit_logs`, `batches`, `checkout_orders`, `enrollments`, `in_app_notifications`, `marketing_programs`, `users`, `video_access`.

### 2.2 Struktur Eksak Tabel `public.enrollments`
- `[OBSERVED]` **Tepat 10 Kolom Aktif (Kolom `tier` ABSEN):**
  1. `id` (`pg_catalog.uuid`, NOT NULL, default node hash `5c63b238c4469d60a57463becaf8815f`)
  2. `user_id` (`pg_catalog.uuid`, NULLABLE, no default)
  3. `batch_id` (`pg_catalog.uuid`, NULLABLE, no default)
  4. `status` (`public.enrollment_status`, NULLABLE, default node hash `e733fe8bf1e8e7267cfc48fa27264d80`)
  5. `status_reason` (`pg_catalog.text`, NULLABLE, no default)
  6. `final_grade` (`pg_catalog.numeric`, NULLABLE, no default)
  7. `attendance_percentage` (`pg_catalog.numeric`, NULLABLE, no default)
  8. `created_at` (`pg_catalog.timestamptz`, NULLABLE, default node hash `f31d09d1fa2c202be916b94e9ccd13c8`)
  9. `enrollment_source` (`pg_catalog.text`, NOT NULL, default node hash `f8dc52e2c5f8f6fb522b0b3afe126295`)
  10. `checkout_order_id` (`pg_catalog.uuid`, NULLABLE, no default)
- `[OBSERVED]` **Enam Nama Constraint:**
  `enrollments_batch_id_fkey`, `enrollments_checkout_order_id_fkey`, `enrollments_enrollment_source_check` (node text MD5 `6b161edf635af61e93fec68e19716dbe`), `enrollments_pkey`, `enrollments_user_batch_unique`, `enrollments_user_id_fkey`.
  *(Catatan: Ringkasan parsial hanya memuat nama constraint dan hash CHECK; pemetaan lengkap kolom lokal/target dan action cascade tetap parsial).*
- `[OBSERVED]` **Pemicu Pendaftaran Non-Internal:** **0 pemicu**. Tidak ada pemicu guard mutasi (`guard_enrollment_mutation_trg`) maupun pemicu tier (`guard_enrollment_tier_required_trg`).
- `[OBSERVED]` **Kebijakan RLS Warisan (Legacy Policies):** Tepat 4 nama kebijakan untuk role `authenticated` (OID 16481), node hash serialized `59e24c1a0bfa4a6356442df48687f20e`:
  1. `Allow delete for authenticated users`
  2. `Allow insert for authenticated users`
  3. `Allow select for authenticated users`
  4. `Allow update for authenticated users`
  *(Catatan Kritis: Keberadaan nama dan hash node serialized BUKAN bukti semantik klausul USING/WITH CHECK aktual, bukan bukti pemanggilan `app_is_lms_member()`, dan bukan bukti izin eksekusi efektif di runtime).*

### 2.3 Status Rutin Bernama dan Sidik Jari Sumber
Berdasarkan perbandingan sidik jari sumber yang diverifikasi koordinator (`/tmp/e17-staging-checkout-s2-reference-check.json`):
- `[OBSERVED]` **`public.confirm_checkout_order`:**
  - Tanda tangan: 4 parameter (`p_order_id`, `p_batch_id`, `p_admin_notes`, `p_expires_at`), `default_arg_count: 3`.
  - Tipe kembalian: `uuid`, non-set.
  - Sifat: `plpgsql`, `SECURITY DEFINER`, pemilik `postgres`, `search_path = public`.
  - Panjang sumber & Hash MD5 LF: **6.377 karakter**, MD5 `49c0ccb178533a17b779dc1d83904453`.
  - `[INFERRED]` **Kesesuaian Baseline:** Hash dan panjang karakter ini **cocok persis dengan definisi Baseline historis** (`docs/staging/01_public_schema_baseline.sql:261–474`). Fungsi ini di dalam basis data sudah menyeleksi dan menulis kolom `tier` (`tier = v_order.tier_type`) pada operasi INSERT/UPDATE enrollment. Nilai default masing-masing parameter (`DEFAULT NULL`) diinferensikan dari baseline, bukan diobservasi langsung per-argumen dalam ringkasan katalog. Kesesuaian ini membuktikan bahwa **penulisan ulang (rewrite) fungsi RPC tidak diperlukan secara otomatis**.
- `[OBSERVED]` **`public.guard_users_role`:**
  - Tanda tangan: 0 argumen, kembalian `trigger`.
  - Sifat: `plpgsql`, `SECURITY DEFINER`, pemilik `postgres`, `search_path = ""`.
  - Panjang sumber & Hash MD5 LF: **1.427 karakter**, MD5 `02a4b68e38355284fb30ec1af014a249`.
  - `[INFERRED]` **Kesesuaian Fase 3:** Hash dan isi fungsi ini **cocok persis dengan sumber migrasi Fase 3 yang imutabel** (`supabase/migrations/20261019000003_signup_role_and_crm_security.sql:186–235`). Fungsi ini bertindak sebagai penjaga perubahan role pada tabel `public.users`.
- `[OBSERVED]` **Pemicu `guard_users_role_trg` pada Tabel `public.users`:**
  - Status: aktif (`enabled = 'O'`), tipe 23 (BEFORE INSERT OR UPDATE FOR EACH ROW), 0 argumen, tanpa klausul WHEN, terikat ke fungsi OID 17701 (`guard_users_role`).
- `[OBSERVED]` **Helper Otorisasi Admin & Member:**
  - `app_is_admin`: 97 karakter, MD5 `80c103f90599f2e8b4f6054e619a57fd`, owner `postgres`, `search_path = ""`, kembalian `bool`. (Cocok dengan Baseline historis `01_public_schema_baseline.sql:225`).
  - `app_is_lms_member`: 54 karakter, MD5 `97cd582ca234b84a091ad691bcbaeecf`, owner `postgres`, `search_path = public`, kembalian `bool`. (Cocok dengan Baseline historis `01_public_schema_baseline.sql:237`).
  - **Dependensi Berantai Helper:** Fungsi `app_is_lms_member` pada baseline memanggil `app_my_role()` tanpa kualifikasi skema. Pada capture awal envelope dependensinya belum tertangkap; pemeriksaan tambahan koordinator pada Bab 7 kemudian menemukan `public.app_my_role()` dan mencocokkan hash badannya dengan baseline. Ini bukan pembuktian seluruh resolusi dependensi/runtime.
- `[OBSERVED]` **Objek Pengamanan Baru yang ABSEN:**
  - `public.guard_enrollment_mutation()`: **ABSEN**
  - `public.guard_enrollment_tier_required()`: **ABSEN**
  - `public.set_enrollment_tier()`: **ABSEN**

---

## 3. Analisis Ketidakcocokan Draf Migrasi Lama (Draf 000005 & 000006) vs Staging Riil

Meskipun logika keamanan pada Draf 000005 (`20261019000005_enrollment_mutation_security.sql`) dan Draf 000006 (`20261019000006_explicit_enrollment_tier.sql`) telah direview secara konseptual pada siklus DB-A6, **penerapan mentah (*blind apply*) kedua draf tersebut ke snapshot staging saat ini DITOLAK OLEH GERBANG PRECHECK SUMBER**.

### 3.1 Penolakan oleh Gerbang Sidik Jari Helper (*Helper Hash Gate Rejection*)
- `[INFERRED]` Gerbang precheck sumber pada Draf 000005 (baris 310–335) dan Draf 000006 (baris 225–260) mematok hash badan helper DB-A6:
  * `app_is_admin` diwajibkan memiliki MD5 `900fe66c6d1834ba4e84da55a3222be8` (DB-A6). Di staging riil, hash teramati adalah MD5 `80c103f90599f2e8b4f6054e619a57fd` (Baseline).
  * `app_is_lms_member` diwajibkan memiliki MD5 `3b462c87841b2383f20155b8fbe0bddb` (DB-A6). Di staging riil, hash teramati adalah MD5 `97cd582ca234b84a091ad691bcbaeecf` (Baseline).
  * `guard_users_role` diwajibkan memiliki MD5 `5e1260acb32cdf73ae48e85d861fe128` (DB-A6). Di staging riil, hash teramati adalah MD5 `02a4b68e38355284fb30ec1af014a249` (Fase 3).
- **Batasan Penarikan Kesimpulan:**
  Pernyataan bahwa eksekusi pasti gagal pada baris tertentu adalah analisis teks precheck sumber jika snapshot tidak berubah; **kegagalan runtime aktual, urutan kegagalan pertama, atau evaluasi pelaksana belum diuji pada mesin basis data**.
  Fungsi helper yang terpasang cocok dengan sumber baseline/fase 3 yang diketahui. Capture awal hanya memuat sebagian envelope; capture tambahan Bab 7 melengkapi properti/ACL terpilih, bukan validasi perilaku runtime atau seluruh dependensi efektif.

### 3.2 Risiko Pemisahan Transaksi (*Split Transactions*)
- Draf 000005 dan Draf 000006 dirancang sebagai dua berkas migrasi terpisah, masing-masing dengan blok `BEGIN ... COMMIT` independen.
- Jika Draf 000005 diterapkan dan berhasil commit namun Draf 000006 gagal, basis data akan berada pada status perantara (*intermediate state*): mutasi pendaftaran dikunci oleh guard 000005, namun kolom `tier` belum ada. Hal ini memperparah kegagalan checkout tanpa menyelesaikan masalah.

### 3.3 Prinsip Imutabilitas Migrasi Lama
- Berkas migrasi historis `000005` dan `000006` berstatus beku (*frozen/immutable*) di repositori dan tidak boleh diubah hanya demi meloloskan eksekusi ad-hoc.
- Diperlukan rancangan kohort adaptasi tertarget baru (S2) dalam satu transaksi atomik yang disesuaikan dengan fakta metadata staging riil.

---

## 4. Kohort Perubahan Skema dan Otorisasi Terkecil yang Koheren (Smallest Coherent Cohort)

### 4.1 Mengapa Opsi Penambahan Kolom Saja (Opsi A) DITOLAK
Menambahkan kolom `tier` saja secara langsung tanpa pengamanan otorisasi ditolak karena:
1. **Risiko Bersyarat Berdasarkan Sumber dan Ketiadaan Guard:**
   `[INFERRED]` Berdasarkan kode sumber baseline, kebijakan RLS warisan `enrollments` ditujukan untuk `authenticated`. Jika kebijakan tersebut aktif dan tanpa pemicu guard mutasi, terdapat risiko kondisional bahwa penulis terautentikasi non-admin dapat memodifikasi pendaftaran secara langsung. *(Ini adalah analisis risiko arsitektur berdasarkan ketiadaan guard, bukan bukti eksploitasi aktif atau bukti hak akses efektif di staging).*
2. **Ketiadaan Integritas Domain Nilai:**
   Kolom teks tanpa batasan domain memungkinkan penulisan nilai tier sembarang yang merusak logika peringkat otorisasi aplikasi.
3. **Domain CHECK Tidak Menolak Nilai NULL:**
   Constraint domain `tier IS NULL OR tier IN (...)` secara inheren mengizinkan nilai `NULL`. Oleh karena itu, pemicu guard tier **mutlak diperlukan** untuk menolak `INSERT` dengan tier `NULL` dan melindungi integritas baris yang sudah terverifikasi.
4. **Penolakan Pre-flight untuk Pendaftar Warisan:**
   Jika pembeli memiliki baris pendaftaran warisan dengan `tier IS NULL`, aksi M1 tetap menolak pre-flight pada baris 937 (`Data pendaftaran kelas live sebelumnya tidak valid`).

### 4.2 Struktur Kohort Adaptasi Tertarget yang Direkomendasikan
Kandidat kohort perubahan koheren mencakup elemen berikut beserta normalisasi ACL dan kebijakan pada Bab 6 dalam **SATU TRANSAKSI ATOMIK**; belum merupakan patch siap diterapkan:

1. **Penambahan Kolom `tier` Biasa (Nullable) Tanpa Nilai Bawaan:**
   - Kolom `tier` bertipe `text`, nullable, diposisikan pada urutan atribut ke-11.
   - **TIDAK ADA EKSPRESI DEFAULT (`atthasdef = false` pada katalog).**
   - **Prinsip Non-Promosi:** Baris pendaftaran lama yang sudah ada di basis data tetap bernilai `NULL` (*unverified*). Tidak ada `DEFAULT 'bootcamp'`, tidak ada `DEFAULT 'junior'`, dan tidak ada pembaruan massal (*mass backfill*).
2. **Penegakan Batasan Nilai Domain (*CHECK Constraint*):**
   - Batasan domain kanonikal: `tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp')`.
3. **Pemasangan Guard Otorisasi Tier Eksak (`guard_enrollment_tier_required`):**
   - Sesuai spesifikasi Draf 000006 baris 479–494: **TIDAK MEMILIKI PENGECUALIAN PERAN ISTIMEWA (NO PRIVILEGED EXCEPTIONS)**.
   - Pemicu BEFORE INSERT OR UPDATE FOR EACH ROW pada `public.enrollments`.
   - **Aturan INSERT:** Seluruh operasi INSERT yang menyertakan `NEW.tier IS NULL` **WAJIB DITOLAK** dengan SQLSTATE `23514 (check_violation)`, terlepas apakah pemanggil adalah pengguna biasa, admin, maupun peran pemelihara (`postgres`, `service_role`).
   - **Aturan UPDATE:** Perubahan kolom `tier` yang sudah terverifikasi kembali menjadi `NULL` (`OLD.tier IS NOT NULL AND NEW.tier IS NULL`) **WAJIB DITOLAK** dengan SQLSTATE `23514`, terlepas dari peran pemanggil.
   - **Preservasi Baris Warisan:** Pembaruan kolom lain pada baris lama yang memang sudah bernilai `NULL` (`OLD.tier IS NULL AND NEW.tier IS NULL`) **TIDAK DITOLAK OLEH GUARD TIER**; tetap harus lolos guard mutasi, RLS, grants, dan constraint lain. Ini bukan izin mutasi bagi siswa biasa.
   - *Peringatan:* Dilarang keras menyalin pengecualian peran tepercaya dari guard mutasi ke dalam guard tier ini.
4. **Pemasangan Guard Otorisasi Mutasi Admin (`guard_enrollment_mutation` setara 000005):**
   - Sesuai Draf 000005 baris 420–440: Evaluasi peran efektif membedakan konteks pemelihara database tepercaya (`postgres`, `service_role`, `supabase_admin`) dari sesi terautentikasi aplikasi.
   - Untuk pemanggil aplikasi terautentikasi, mutasi (INSERT, UPDATE, DELETE) **HANYA diizinkan jika `auth.uid() IS NOT NULL` dan `public.app_is_admin() = true`**.
   - Dilarang mengandalkan `current_user` di dalam fungsi `SECURITY DEFINER` karena nilainya akan selalu merefleksikan pemilik fungsi (`postgres`), bukan pemanggil sesi.
5. **Preservasi Objek Aktif:**
   - Mempertahankan fungsi `confirm_checkout_order` 4-argumen (MD5 `49c0ccb1...`).
   - Mempertahankan fungsi `guard_users_role` Fase 3 (MD5 `02a4b68e...`) dan pemicunya pada `users`.
   - Mempertahankan helper `app_is_admin` dan `app_is_lms_member` Baseline.
   - Mempertahankan kebijakan pembacaan warisan `Allow select for authenticated users` (resiko residual diakui; pengetatan isolasi pembacaan Draf 000008 dipisahkan).

---

## 5. Analisis Dampak Konsumen dan Penulis Pendaftaran (*Impact Matrix*)

Matriks berikut adalah penilaian kompatibilitas **sumber secara bersyarat**, bukan hasil eksekusi atau inventori seluruh penulis/consumer. Untuk baris existing, dukungan tier kanonikal mengandaikan tier sudah diverifikasi secara sah; penambahan kolom tidak mengisi tier baris lama.

| Konsumen / Penulis Pendaftaran | Sumber Kode Repositori | Status Perilaku Saat Ini | Dampak Pemasangan Kohort Baru | Penyesuaian / Biaya Operasional yang Dibutuhkan |
|---|---|---|---|---|
| **Aksi Konfirmasi Checkout Admin Marketing (M1)** | `actions.ts:712–1205` | Gagal pre-flight pada select `tier` (`not_started`). | **Kandidat Kompatibel Secara Struktural.** Kueri pre-flight membaca tier. RPC menulis `tier = v_order.tier_type` (memenuhi guard tier). Post-reads memvalidasi integritas enrollment. | Bukan jaminan sukses otomatis; alur tetap tunduk pada validasi video expiry, downgrade guard, dan receipt verification. |
| **Pendaftar Baru Live Mentoring** | `actions.ts:1115–1120` | Terhenti pre-flight. | **Kandidat kompatibel.** Baseline dirancang membuat baris pendaftaran baru dengan `tier = 'expert'\|'complete'`, `status = 'aktif'`, `enrollment_source = 'marketing'`, `checkout_order_id = orderId`. | Berhasil jika seluruh post-reads dan verifikasi pengguna terpenuhi. |
| **Pendaftar Aktif Manual Admin Lama** | `actions.ts:1106–1113` | Terhenti pre-flight jika membeli tier live lebih tinggi. | **Kandidat kompatibel bila prior aktif dan tier kanonikal.** M1 baris 925–943 memvalidasi baris lama; RPC mempertahankan/menaikkan tier menurut peringkat; post-reads mempertahankan ID lama, `source = 'manual_admin'`, dan `checkout_order_id` lama. | Preservasi *provenance* data lama tetap terjaga. |
| **Pendaftar Warisan Tanpa Tier (`tier IS NULL`)** | `actions.ts:937` | Terhenti pre-flight. | **Ditolak Secara Sengaja (*Fail-Closed*).** M1 menolak konfirmasi (`Data pendaftaran kelas live sebelumnya tidak valid`). | Memerlukan verifikasi administratif manual sebelum konfirmasi; bukan jalan pintas backfill. |
| **Modul Pendaftaran Manual Admin LMS** | `admin/students/actions.ts:59–70` | `[OBSERVED]` Kode aktif **SUDAH menyertakan kolom `tier`** pada panggilan `.insert({ user_id, batch_id, status: 'aktif', tier, enrollment_source: 'manual_admin' })`. | **Payload tier kompatibel secara sumber.** Nilai kanonikal memenuhi aturan NULL/domain, bukan seluruh otorisasi/constraint. | Belum perlu rewrite untuk menambahkan field tier. Jalur Auth → profil/enrollment → video tetap multi-request; receipt enrollment hanya memeriksa error dan video upsert tidak diverifikasi. Bukan penerimaan keamanan/runtime seluruh jalur. |
| **Jalur Impor Massal Siswa (*Bulk Import*)** | `students/import/actions.ts:288–296` | `[OBSERVED]` Kode aktif **SUDAH menyertakan kolom `tier`** pada `.insert({ ..., tier, enrollment_source: 'bulk_import' })` dengan seleksi ketat 6 field receipt. | **Payload tier kompatibel secara sumber.** Nilai kanonikal memenuhi aturan NULL/domain; receipt 6-field tetap wajib. | Identitas/peran, batch, job, dan receipt tetap harus lolos. Auth/job/enrollment tidak menjadi satu transaksi oleh perubahan ini; jangan impor ulang otomatis bila hasil tidak pasti. |
| **Pembaruan Tier Siswa di Batch LMS (*Set Student Tier*)** | `admin/batches/tier-actions.ts:21–25` | `[OBSERVED]` Fungsi `updateStudentTier` memanggil `supabase.rpc('set_enrollment_tier', ...)`. Di staging, RPC ini **ABSEN**. | **TIDAK DAPAT DIGUNAKAN (TERDAMPAK).** Jika RPC `set_enrollment_tier` ditunda dari kohort ini, antarmuka admin LMS untuk menetapkan tier siswa pada batch tetap tidak berfungsi. | **Biaya Operasional Terlihat:** Admin tidak dapat memperbarui tier siswa via UI batch sampai keputusan RPC ini diselesaikan. |
| **Pengguna Biasa (Non-Admin Authenticated)** | RLS / Pemicu Baru | Berisiko menulis via kebijakan warisan. | **Target desain:** DML sesi biasa non-admin ditolak oleh guard mutasi/RLS setelah terpasang dan diuji. | Belum menjadi bukti staging aman/eksploitasi tertutup; elevated writers dan hak non-DML perlu pemeriksaan terpisah. |

**Consumer legacy dan kelengkapan inventori:** `src/lib/access-tier.server.ts` menolak enrollment NULL/invalid untuk batch tertentu; tanpa batch hanya tier enrollment kanonikal yang dihitung, lalu dapat memakai video aktif/belum kedaluwarsa sebagai junior saja. Penambahan kolom bukan promosi akses siswa lama. Consumer halaman kelas/tugas/proyek, pengingat, serta penulis administratif/SQL elevated lain belum diverifikasi menyeluruh dalam S2; inventori terarah dan dampak NULL masih menjadi gate, bukan klaim seluruh LMS kompatibel. Chat/sertifikat/portofolio dan draf 7–12 tidak otomatis masuk kohort.

### 5.1 Detail Kontrak Keamanan M1 yang Wajib Dipertahankan
1. **Preservasi Hak Video Junior:** Pembelian mandiri paket Junior (`actions.ts:805–809`) tidak membuat enrollment (`batch_id = null`, RPC return `NULL`). Hak akses video yang sudah ada sebelumnya dengan label lebih tinggi tetap dipertahankan (tidak diturunkan ke junior).
2. **Pencegahan Downgrade Video Live:** Pada pembelian live mentoring, jika pengguna sudah memiliki hak video berperingkat lebih tinggi dari expert (misalnya `bootcamp` rank 4), transaksi ditolak pre-RPC (`actions.ts:887–894`).
3. **Penolakan Finite ke Lifetime:** Permintaan akses seumur hidup ditolak jika pengguna sudah memiliki hak video terbatas (*finite*) (`actions.ts:896–903`).
4. **Fleksibilitas Pemendekan Finite:** Jika pesanan mengirim tanggal batas finite baru, durasi dapat memendek dan diverifikasi secara persis pada post-reads (`actions.ts:1049–1070`).
5. **Verifikasi Role Kanonikal Siswa:** Pembelian live mentoring mewajibkan pembeli memiliki role `'admin'`, `'mentor'`, atau `'siswa'` pada `public.users` (`actions.ts:1123–1138`).

---

## 6. Rencana Perubahan Objek Basis Data dan Normalisasi Hak Akses (PLAN ONLY)

*(Rencana konseptual operasional — **BUKAN KODE SQL RUNNABLE ATAU PERINTAH EKSEKUSI**)*

### 6.1 Normalisasi Hak Akses Tabel dan Kolom (Setara Draf 000005:463–482)
Dalam transaksi kohort yang sama, setelah precheck segar di bawah lock, hak akses eksplisit direncanakan dinormalisasi; bukan perubahan izin terpisah yang boleh commit lebih dahulu:
1. **Pencabutan Hak DML Publik dan Anon:**
   - Mencabut seluruh hak DML (`INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`), serta hak `REFERENCES`, `TRIGGER`, dan `MAINTAIN` dari role `anon` dan `PUBLIC` pada tabel `public.enrollments`.
   - Mencabut hak level kolom INSERT/UPDATE/REFERENCES untuk `anon` dan `PUBLIC`, serta REFERENCES kolom dari `authenticated`, sesuai sumber 000005. Snapshot tanpa ACL kolom bukan alasan menghapus pemeriksaan segar.
2. **Pembatasan Hak Role `authenticated`:**
   - Membatasi hak role `authenticated` hanya pada operasi `SELECT`, `INSERT`, `UPDATE`, `DELETE` yang diatur ketat oleh RLS admin dan pemicu guard mutasi.
   - Mencabut hak berbahaya seperti `TRUNCATE`, `REFERENCES`, `TRIGGER`, dan `MAINTAIN` dari `authenticated`.
3. **Sifat Aditif Hak Akses:**
   - Hak akses tabel dan kolom di PostgreSQL bersifat aditif; jika suatu role memiliki hak di level tabel, pencabutan di level kolom tidak menegasikan hak tabel tersebut. Grantee 0 merefleksikan peran semu `PUBLIC`.
4. **Keamanan Eksekusi Rutin (*Routine Privileges*):**
   - Untuk dua guard baru, kandidat owner adalah `postgres`, sesuai kohort sumber; ini gate pelaksana/rancangan tertentu, bukan syarat universal semua RPC.
   - Dua guard baru menggunakan `search_path = ''` dengan referensi berkualifikasi. Guard mutasi SECURITY DEFINER; guard tier SECURITY INVOKER. Jangan mengubah konfigurasi helper/RPC yang dipertahankan hanya untuk menyamai pin lama.
   - Mencabut hak `EXECUTE` pada fungsi guard (`guard_enrollment_mutation`, `guard_enrollment_tier_required`) dari `PUBLIC`, `anon`, dan `authenticated` langsung. Pemicu dijalankan oleh mesin basis data saat DML terjadi.
   - Mempertahankan hak eksekusi RPC `confirm_checkout_order` sesuai konfigurasi baseline yang disetujui.
5. **Batas Hak Istimewa `service_role`:**
   - Hak `BYPASS RLS` pada `service_role` tidak otomatis memberikan hak DML tanpa GRANT tabel, dan **tidak melompati eksekusi pemicu BEFORE** pada tabel.

### 6.2 Perubahan Struktural Tabel `public.enrollments`
1. **Penguncian Upfront Berbatas Waktu:**
   - Usulan: kunci ACCESS EXCLUSIVE pada `enrollments` dan SHARE ROW EXCLUSIVE pada `users`, permintaan awal NOWAIT, dengan lock timeout lokal pendek (kandidat 5 detik). Urutan/timeout final perlu uji isolasi dan persetujuan patch; ini uraian, bukan perintah siap dijalankan.
2. **Penambahan Kolom `tier`:**
   - Menambahkan kolom `tier text NULL` tanpa default.
3. **Penambahan Batasan Domain:**
   - Menambahkan CHECK constraint `enrollments_verified_tier_check`:
     `CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'))`.
4. **Pemasangan Pemicu Guard Tier:**
   - Membuat fungsi pemicu `public.guard_enrollment_tier_required()` (tanpa pengecualian peran istimewa).
   - Mengikat pemicu `guard_enrollment_tier_required_trg` (BEFORE INSERT OR UPDATE) pada `enrollments`.
5. **Pemasangan Pemicu Guard Mutasi Admin:**
   - Membuat fungsi pemicu `public.guard_enrollment_mutation()` (mengevaluasi `auth.uid()` dan `app_is_admin()`).
   - Mengikat pemicu `guard_enrollment_mutation_trg` (BEFORE INSERT OR UPDATE OR DELETE) pada `enrollments`.
6. **Penyesuaian Kebijakan RLS:**
   - Menghapus 3 kebijakan DML permisif warisan: `Allow insert for authenticated users`, `Allow update for authenticated users`, `Allow delete for authenticated users`.
   - Memasang 3 kebijakan mutasi admin eksplisit: `enrollments_admin_insert`, `enrollments_admin_update`, `enrollments_admin_delete` (`((auth.uid() IS NOT NULL) AND public.app_is_admin())`).
   - Mempertahankan kebijakan pembacaan warisan: `Allow select for authenticated users` (resiko residual diakui).

### 6.3 Keputusan Terhadap RPC `set_enrollment_tier`
- **Opsi Ditunda (Rekomendasi Utama):** Dipisahkan dari kohort darurat checkout ini. Dampak: antarmuka admin LMS untuk menetapkan tier siswa pada batch tetap tidak dapat digunakan (`updateStudentTier` gagal). Namun, kohort checkout pembeli baru menjadi lebih ramping dan tidak terikat pada verifikasi skema tabel `audit_logs`.
- **Opsi Disertakan:** Memerlukan verifikasi lengkap tabel `public.audit_logs` (8 kolom, constraint, indeks, dan izin INSERT) sebelum proposal DDL disusun.

---

### 6.4 Gerbang di Bawah Lock dan Sebelum COMMIT (PROPOSED NOT RUN)
Precheck wajib menolak drift jumlah/tipe kolom, constraint/indeks, policy, trigger, role/ACL, serta envelope helper/RPC dari baseline yang disetujui. Postcheck kandidat: tepat 11 kolom dan 7 constraint dengan isi/binding yang benar (bukan count saja), tier posisi 11 nullable text tanpa default/identity/generated, dua trigger aktif O/0-arg/tanpa WHEN dengan bitmask 31 mutasi dan 23 tier, empat policy tepat (3 admin DML + SELECT yang dipertahankan), ACL tabel/kolom/fungsi sesuai, dan helper/RPC/trigger role lama tidak berubah. Bandingkan envelope/owner/config/grants serta body, bukan hash body saja. Lock tabel tidak mengunci semua role/fungsi/ACL global: diperlukan maintenance freeze dan pemeriksaan segar; drift/missing/NULL/ambiguitas harus STOP, bukan bypass gate.

---

## 7. Metadata Tambahan Koordinator dan Gerbang yang Masih Terbuka

### 7.1 Capture Tambahan yang Benar-Benar Dijalankan
Koordinator menyimpan hasil SELECT katalog tambahan dengan timestamp **2026-11-03T02:43:49.946775+00:00**, PG170011, current/session `supabase_read_only_user`, pada `/tmp/e17-staging-checkout-s2-additional-live-metadata.json`. Ini capture terpisah, bukan satu snapshot atomik dengan capture 02:18. Hasil tool lengkap didekode dari berkas keluaran; bukan pembacaan baris bisnis/audit atau definisi rutin mentah.

- `[OBSERVED]` ACL tabel enrollment memberikan delapan privilege SELECT/INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER/MAINTAIN kepada masing-masing `postgres`, `anon`, `authenticated`, dan `service_role`; tidak ditemukan ACL kolom eksplisit. Ini bukti grants katalog, **bukan hasil mencoba DML/eksploitasi atau bukti RLS mengizinkan baris tertentu**. TRUNCATE tidak dilindungi RLS; hak ini harus dinormalisasi, bukan dianggap aman oleh policy admin.
- `[OBSERVED]` Skema public dimiliki `pg_database_owner`; PUBLIC memiliki USAGE. Pemeriksaan USAGE dan CREATE dilakukan terpisah: `postgres` true/true, `anon`, `authenticated`, `service_role`, dan reader true/false. Ini bukan daftar seluruh role/SET ROLE yang mungkin.
- `[OBSERVED]` Ada lima indeks enrollment: `enrollments_pkey`, `enrollments_user_batch_unique`, `idx_enrollments_batch`, `idx_enrollments_source`, `idx_enrollments_user_batch`. Semua valid/ready/live; tanpa expression/predicate; unique user/batch memakai atribut 2/3, immediate, NULLS DISTINCT. Belum pembuktian seluruh dependency/opclass runtime.
- `[OBSERVED]` Audit memiliki delapan kolom `id,user_id,action_type,entity_type,entity_id,old_values,new_values,created_at`, bertipe UUID/UUID/varchar/varchar/UUID/jsonb/jsonb/timestamptz; NOT NULL pada id/action_type/entity_type/entity_id. Helper privilege menunjukkan INSERT tersedia bagi postgres/service_role **dan juga anon/authenticated**. Ini tidak membuktikan RLS audit mengizinkannya; constraint/trigger/policy audit dan sukses penulisan belum diuji.
- `[OBSERVED]` Enum enrollment_status: `aktif`, `lulus`, `tidak lulus`, `mengundurkan diri`, `tidak_lulus`, `mengundurkan_diri`, `nonaktif`; user_role: `admin`, `mentor`, `siswa`. Tidak ada perubahan enum direncanakan.
- `[OBSERVED]` Lima rutin terpilih ditemukan masing-masing satu: app_is_admin, app_is_lms_member, app_my_role, confirm_checkout_order, guard_users_role. Semua ordinary non-set DEFINER milik postgres; helper stable, RPC/role guard volatile; satu konfigurasi search_path, tanpa konfigurasi non-search_path. RPC tetap bertipe UUID/UUID/text/timestamptz → UUID, tiga default (hash node teks saja, bukan nilai per default yang dideparse).
- `[OBSERVED]` ACL EXECUTE helper admin, app_my_role, RPC, dan role guard berisi postgres/authenticated/service_role, tanpa PUBLIC/anon eksplisit; app_is_lms_member juga PUBLIC/anon. Ini ACL, bukan bukti semua effective EXECUTE/resolusi overload/API.
- `[OBSERVED]` app_my_role memiliki MD5 LF `7301c7def230027ca28c5bd1d46c9e96`, 61 karakter pada baseline; koordinator mencocokkan sumber itu ke capture baru. Empat fingerprint rutin terdahulu tetap sama pada capture tambahan. Hash tidak membuktikan semantik/full DDL.
- `[OBSERVED]` Default ACL public untuk objek baru milik postgres memberi EXECUTE pada anon/authenticated/service_role; default table ACL juga luas. Default global bawaan PostgreSQL dapat menambah PUBLIC. Maka dua guard baru wajib punya pencabutan eksplisit dan postcheck seluruh grantee, bukan menganggap CREATE menghasilkan ACL tertutup. Tidak direncanakan mengubah default ACL global dalam S2.
- `[OBSERVED]` postgres, service_role, dan reader memiliki BYPASSRLS (bukan superuser); anon/authenticated tidak. Reader tidak memiliki DML enrollment pada helper privilege. Grant OAuth/read_only tetap bukan otorisasi membaca data bisnis. Capture membership hanya edge yang menyentuh role terpilih, **bukan closure seluruh role atau kemampuan SET ROLE**.

### 7.2 Gate yang Masih BLOCKED
1. Semantik policy aktif dan binding/dependency penuh, constraint FK/CHECK/default yang baru diketahui sebagai nama/hash, indeks/opclass/collation serta objek dependency lain yang diperlukan patch; jangan menganggap hash node serialized sebagai AST ternormalisasi.
2. Envelope/effective privilege pelaksana DDL dan role tambahan, membership closure bila diperlukan, dependensi auth/helper/SQL writers, serta pemeriksaan drift di bawah lock. Nilai default RPC per argumen masih inferensi baseline; hash node default tidak menafsirkannya.
3. Inventori penulis/consumer terarah dan uji dampak legacy NULL/elevated writers; matriks sumber S2 tidak menyelesaikan keseluruhan LMS.
4. Keputusan scope setter admin. Jika disertakan: audit constraint/index/trigger/policy/default/INSERT dependency dan tes atomisitas audit; delapan kolom plus INSERT ACL bukan kesiapan runtime. Jika ditunda: UI setter dan penanganan legacy NULL tetap tertahan; tidak boleh workaround update/backfill tanpa rencana administratif terverifikasi.
5. SQL konkret/recovery belum dibuat atau disetujui; belum ada validasi patch pada PG17 terisolasi, backup teruji, maintenance/writefreeze, ataupun alat DDL/write authority. **Metadata yang sudah dilengkapi tidak menutup gate operasional dan pengujian ini.**

---

## 8. Usulan Skenario Pengujian Mesin PG17 Terisolasi (*Proposed Not Run*)

*(Daftar skenario verifikasi offline/terisolasi — **BELUM DIJALANKAN / PROPOSED NOT RUN**)*

Skenario pengujian terarah diusulkan untuk dieksekusi pada lingkungan mesin PG17 terisolasi sebelum persetujuan penerapan:

1. **Kasus Pembeli Baru Live Mentoring (Expert / Complete):**
   - Pembeli baru tanpa pendaftaran lama (`pEnroll === null`). RPC membuat baris enrollment baru dengan tier kanonikal; post-reads memvalidasi integritas; status pesanan beralih ke `confirmed` (dan `paid` jika diminta).
2. **Kasus Upgrade Pendaftar Aktif Manual Admin:**
   - Pengguna dengan pendaftaran aktif `manual_admin` tier `expert` membeli `complete`. RPC menaikkan tier; post-reads memastikan ID lama, source `manual_admin`, dan `checkout_order_id` lama tetap dipertahankan.
3. **Kasus Proteksi Penurunan Tier (*No Downgrade*):**
   - Pengguna dengan pendaftaran aktif `complete` membeli `expert`. Pendaftaran tetap mempertahankan tier `complete`.
4. **Kasus Penolakan Pendaftar Warisan Tanpa Tier (`tier IS NULL`):**
   - Pengguna memiliki baris pendaftaran lama dengan `tier IS NULL`. Pre-flight M1 menolak konfirmasi sebelum RPC dipanggil (*fail-closed*).
5. **Kasus Penolakan Pendaftaran Tidak Aktif:**
   - Pendaftaran lama berstatus `'nonaktif'` atau `'mengundurkan diri'`. Pre-flight M1 menolak konfirmasi sebelum RPC.
6. **Kasus Pembelian Mandiri Paket Junior:**
   - Pembelian paket Junior tanpa batch (`batch_id = null`). RPC mengembalikan `NULL` (tidak membuat enrollment); hak video diterbitkan/dipertahankan; role pengguna tidak wajib `'siswa'`.
7. **Kasus Matriks Respon dan Kegagalan Penerimaan (*Receipt Failure Matrix*):**
   - Menguji respon RPC: junior NULL sah vs live UUID, explicit `error: null`, error terisi, throw, error hilang/malformed, data+error bersamaan, dan receipt terkait yang hilang/rusak/nol baris. Jangan menyamakan semua bentuk respons.
   - Menguji kegagalan pembaruan `paid` setelah RPC commit (`outcome: 'requires_review'`).
   - Menguji kegagalan cache revalidation setelah verifikasi sukses (menghasilkan *warning*, bukan izin mencoba ulang).
8. **Kasus Otorisasi Sesi dan DML Langsung:**
   - Mencoba INSERT/UPDATE pendaftaran langsung dari sesi `siswa`, `mentor`, `anon`, atau tanpa UID -> wajib ditolak oleh guard mutasi / RLS.
   - Mencoba INSERT dengan `tier IS NULL` oleh admin atau role pemelihara -> wajib ditolak oleh guard tier (SQLSTATE 23514).
   - Mencoba pembaruan kolom non-tier pada baris lama dengan `tier IS NULL` memakai admin/pemelihara yang sah -> tidak ditolak guard tier; tetap wajib lolos otorisasi/constraint. Siswa biasa tidak mendapat izin ini.
   - Uji tier invalid/domain, verified→NULL, admin tanpa penugasan mentor/enrollment, serta jalur service_role tanpa asumsi bypass trigger. Jika setter dimasukkan, usulkan fault audit/constraint dan buktikan update+SQL audit satu transaksi; fault notifikasi/RPC harus diuji terpisah. Semua PROPOSED NOT RUN.
9. **Analisis Konkurensi Pesanan yang Sama (*Same-Order Race*):**
   - Dua request konfirmasi untuk pesanan yang sama diproses paralel. Request kedua tertahan pada klausul `SELECT ... FOR UPDATE`.
   - **Kondisi Kritis:** Penolakan request kedua (`"Pesanan sudah diproses"`) **hanya terjadi jika request pertama berhasil melakukan COMMIT**. Jika transaksi pertama terbukti rollback, request berikut dapat mengevaluasi pesanan yang masih pending. Timeout/disconnect klien saja tidak membuktikan rollback; bila transaksi pertama tetap commit, hasilnya berbeda dan wajib diperiksa.
10. **Analisis Konkurensi Lintas Pesanan / Hak Bersama (*Cross-Order Concurrency*):**
    - Dua pesanan berbeda dari pembeli yang sama untuk program yang sama diproses bersamaan.
    - **Batasan Deteksi:** Pengecekan *post-read* aplikasi **tidak menjamin dapat mendeteksi seluruh kemungkinan interleaving atau penimpaan yang terjadi setelah pembacaan dilakukan**. Risiko race condition tetap ada; sistem mengembalikan `outcome: 'requires_review'` jika terdeteksi anomali.
    - **Batasan Penguncian UI:** Penguncian state modal (`isLockedRef`, `isMutationLocked`) hanya berada di memori komponen React yang sedang dimount; **bukan penguncian tahan lama lintas reload halaman, lintas tab browser, atau di tingkat server**.

---

## 9. Rencana Rollout, Pemulihan, dan Batasan Kewenangan Alat (*Rollout & Recovery*)

### 9.1 Prasyarat Penerapan DDL dan Jendela Pemeliharaan
0. **Persetujuan SQL Aktual:** Pengguna harus meninjau dan menyetujui patch SQL konkret beserta dampak/recovery sebelum perubahan DB apa pun. Penerimaan laporan sumber ini bukan persetujuan SQL maupun pembukaan mode tulis.
1. **Pengujian Mesin Terisolasi Adalah Gerbang Pra-Penerapan (*Pre-Apply Gate*):** Pengujian skenario pada Bab 8 pada lingkungan mesin PostgreSQL 17 terisolasi wajib dilakukan **sebelum** penerapan ke staging riil diizinkan.
2. **Ketersediaan Cadangan Riil yang Diverifikasi:** Cadangan basis data staging harus diverifikasi keberadaannya dan diuji kemampuan pemulihannya. Jangan mengasumsikan paket gratis (*free plan*) memiliki backup otomatis yang dapat dipulihkan tanpa verifikasi.
3. **Jendela Pemeliharaan dan Pembekuan Aktivitas:**
   - Pembekuan aktivitas pengguna (*user freeze*) disyaratkan untuk meminimalkan konflik kunci.
   - **Batasan Pembekuan:** Pembekuan aktivitas pengguna **tidak secara otomatis membekukan peran global, fungsi sistem, konfigurasi ACL, atau dependensi eksternal**.
4. **Batas Waktu Penguncian Singkat (*Bounded Lock Timeout*):**
   - `LOCK TABLE ... NOWAIT` hanya berlaku untuk perintah penguncian eksplisit awal. Operasi selanjutnya atau lock implisit dari dependensi tetap dapat mengalami penundaan. Konfigurasi `SET LOCAL lock_timeout = '5s'` membatasi durasi tunggu, namun tidak menjamin dampak nol terhadap sistem yang sedang berjalan.

### 9.2 Protokol Penanganan Kegagalan dan Pemulihan (*Recovery Protocols*)
- **Kegagalan Sebelum COMMIT:**
  SQL ERROR yang tidak ditangkap membatalkan transaksi; bukan berarti setiap warning/galat lokal atau exception yang ditangkap otomatis membatalkannya. Harus ada rollback terkonfirmasi dan pemeriksaan state; kehilangan koneksi bukan bukti full rollback. Kontrak transaksi alat DDL nantinya juga harus diverifikasi, tidak diasumsikan dari alat SELECT sekarang.
- **Kondisi Terputus Koneksi (Disconnect UNKNOWN):**
  Jika koneksi terputus saat menunggu konfirmasi COMMIT, status basis data diklasifikasikan sebagai **UNKNOWN**.
  - **Dilarang keras melakukan eksekusi ulang secara buta (*no blind retry*).**
  - **Dilarang keras menjalankan skrip drop kolom secara sembrono.**
  - Administrator wajib memeriksa status katalog secara terpisah melalui kueri read-only setelah koneksi pulih.
- **Batasan Pasca-Penulisan Data Baru (*Post-Write Recovery Limits*):**
  Setelah data pendaftaran baru yang memiliki nilai tier berhasil ditulis, administrator **TIDAK DAPAT melakukan `DROP COLUMN tier` secara buta atau mengembalikan ACL lama yang tidak aman**, karena tindakan tersebut akan merusak integritas data pembeli yang sah.
  Pemulihan via restore backup memiliki risiko konkurensi data, efek samping sistem eksternal (notifikasi/email), dan transaksi RPC yang tidak dapat dibatalkan secara sepihak.

**Batas atomisitas aplikasi:** Transaksi RPC tidak mencakup preflight/post-read Node, perubahan paid terpisah, Auth/jobs, notifikasi di luar transaksi, cache atau filesystem. Terutama setelah dispatch/commit ambigu, jangan retry/revoke hak bersama secara otomatis. Keberhasilan SQL tidak berarti seluruh proses selesai.

### 9.3 Batasan Kewenangan Alat MCP dan Lingkungan
- Dokumen/deskripsi alat MCP menyebutkan rekomendasi penggunaan `apply_migration` untuk operasi DDL.
- Namun, alat database yang saat ini diekspos pada sesi koordinasi **hanya `execute_sql`; URL konektornya memakai `read_only=true`**. Alat `apply_migration` **tidak diekspos**.
- **Koreksi Transparansi:** Dalam sesi ini, **TIDAK PERNAH ADA PERCOBAAN DDL YANG DIJALANKAN KE BASIS DATA**. Tidak ada galat DDL mesin yang diobservasi secara langsung; batasan ini murni berasal dari kebijakan dan konfigurasi konektor MCP.
- Penerapan konkret di masa depan membutuhkan otorisasi tulis khusus dan pembukaan alat DDL yang disetujui pengguna secara terpisah. Subagen dilarang mengeksekusi DDL atau mengubah konfigurasi konektor MCP.

---

## 10. Rekomendasi Tindakan Koordinasi Berikutnya

1. **Pertahankan Status TAHAN (HOLD) Konfirmasi Live Mentoring:**
   Tetap hentikan sementara konfirmasi pesanan untuk paket **Expert** dan **Complete** pada antarmuka admin marketing di lingkungan staging.
2. **Jangan Melakukan Workaround Manual Sembarangan:**
   Jangan mendaftarkan siswa secara manual tanpa koordinasi, karena baris baru tanpa tier tetap akan ditolak oleh sistem.
3. **Penyelesaian Gerbang Metadata yang Belum Terjawab:**
   Menyelesaikan daftar gerbang metadata pada Bab 7 sebelum proposal SQL konkret disusun.
4. **Keputusan Mengenai RPC `set_enrollment_tier`:**
   Menentukan apakah antarmuka admin penetapan tier batch akan ditunda fungsinya sementara waktu atau dipaketkan dengan verifikasi tabel audit.
5. **Basis Data Produksi Tetap Terisolasi:**
   Seluruh tindakan dibatasi secara ketat untuk lingkungan staging. Dilarang menerapkan perubahan apapun ke basis data produksi.

---

## 11. Atribusi dan Batasan Pelaksanaan

- **Penyusun Dokumen:** Subagen Coder (`coder` / `nine-router/pi`), beroperasi dalam mode mandiri (*standalone*) sesuai kebijakan `AGENTS.md`.
- **Integritas Berkas Repositori:**
  - Tepat **satu berkas baru** yang dibuat: `docs/audit/STAGING_CHECKOUT_TIER_CHANGE_PLAN_S2.md`.
  - Dari 376 berkas yang dipantau, 374 berkas dibekukan tanpa perubahan, dengan 2 berkas koordinasi utama yang diizinkan untuk diedit oleh koordinator (`PROGRES_KEAMANAN_MARKETING_CHECKPOINT.md` dan `PROMPT_LANJUT_KEAMANAN_MARKETING.md`).
- **Atribusi Bukti Sidik Jari Sumber:**
  Pencocokan 4 sidik jari rutin (`confirm_checkout_order`, `guard_users_role`, `app_is_admin`, `app_is_lms_member`) diatribusikan secara langsung ke verifikasi sidik jari koordinator pada `/tmp/e17-staging-checkout-s2-reference-check.json`.
- **Pemeriksaan yang Benar-Benar Dijalankan oleh Subagen:**
  - Pembacaan berkas panduan Next.js (`node_modules/next/dist/docs/01-app/02-guides/data-security.md`).
  - Pembacaan laporan kompatibilitas (`docs/audit/STAGING_CHECKOUT_ENROLLMENT_TIER_COMPATIBILITY_REVIEW.md`).
  - Pembacaan sumber kode aktif M1 (`actions.ts:712–1205`), helper (`checkout-confirmation.ts`), pendaftaran siswa manual (`admin/students/actions.ts:50–80`), impor massal siswa (`students/import/actions.ts:280–310`), dan aksi tier batch (`batches/tier-actions.ts`).
  - Pembacaan ringkasan metadata segar `/tmp/e17-staging-checkout-s2-live-refresh.json` dan referensi koordinator `/tmp/e17-staging-checkout-s2-reference-check.json`.
  - Pembacaan berkas migrasi Fase 3, draf 000005, 000006, dan Baseline historis.
  - Perintah lokal: `ls`, `read`, `write`, `git status --porcelain`.
- **Verifikasi aktual koordinator:** Script lokal `/tmp/e17-staging-checkout-s2-review-check.py` menghasilkan **21 pemeriksaan konsistensi katalog/sumber dan preservasi PASS, 0 FAIL**. Di dalamnya ada lima pencocokan badan sumber LF ke katalog dan perbandingan 376 hash baseline (374 sama + 2 koordinasi yang diizinkan). Ini bukan 21 skenario DB, suite regresi aplikasi, parser SQL, validasi engine patch, RLS efektif, atau E2E. Capture metadata SELECT sukses hanya membuktikan eksekusi kueri katalog itu.
- **Review dan koreksi langsung koordinator:** Pengajuan pertama ditolak (termasuk klaim percobaan DDL fiktif dan pengecualian guard tier); coder merevisi laporan. Setelah coder selesai, koordinator mengoreksi dokumentasi lokal: diagnosis bersyarat, batas kompatibilitas/otorisasi legacy NULL, ACL kolom dan guard INVOKER/DEFINER, mengembalikan gate pre/postcheck yang terhapus, menghapus perintah lock runnable, serta memasukkan capture metadata tambahan dan batas buktinya. Tidak ada implementasi aplikasi/SQL/migrasi/tes yang diubah. Arsip pengajuan 1/2 dipertahankan, bukan diganti dengan versi final.
- **Batasan Ketat (Hal yang TIDAK Dijalankan):**
  - Nol kueri DDL atau DML yang dieksekusi terhadap basis data staging atau produksi.
  - Nol eksekusi pengujian runtime aplikasi, browser, suite pengujian Node/Python, lint, tsc, atau build.
  - Nol pembacaan berkas kredensial `.env`, tabel `auth.*`, penyimpanan sesi, maupun data log pengguna riil.
  - Seluruh skenario pengujian pada Bab 8 berstatus **BELUM DIJALANKAN (PROPOSED NOT RUN)**.
