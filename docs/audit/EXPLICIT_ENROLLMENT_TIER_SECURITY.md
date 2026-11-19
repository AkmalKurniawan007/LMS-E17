# Keamanan Tier Enrollment Eksplisit — Fase 4B-1

## 1. Status dan Gambaran Umum

- **Status:** Draf lokal fase 4B-1, disiapkan melalui tinjauan parsial OpenAI dan difinalisasi secara otonom oleh subagen `coder`.
- **Batas eksekusi:** Tidak ada SQL yang dieksekusi di database staging maupun produksi oleh asisten. Tidak ada deployment, pembuatan migrasi live, pengubahan environment/rahasia, atau instalasi paket baru.
- **Integritas repositori:** Seluruh perubahan pengguna yang sudah ada (~202 berkas) dan berkas migrasi fase 1 s.d. 5 dilindungi tanpa modifikasi atau reset. Berkas 0-byte salah ketik pengguna `supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql` dipertahankan utuh.
- **Pembagian kerja:**
  - *Partial OpenAI:* `src/lib/access-tier.ts`, `admin/students/actions.ts`, `admin/students/import/actions.ts`, `admin/students/import/page.tsx`, `AddStudentSlideover.tsx`, `admin/batches/[batchId]/page.tsx`, `admin/batches/tier-actions.ts`, draf `000006`, `tests/admin-provisioning-security.test.cjs`, `tests/enrollment-tier-action.test.cjs`, draf awal `docs/audit/verify_explicit_enrollment_tier.sql`.
  - *Finalisasi coder:* review diff terarah (tanpa koreksi logika aplikasi/migrasi yang diperlukan), perbaikan diagnostik agar kolom/fungsi yang belum ada menghasilkan FAIL bukan error, `tests/verify_explicit_enrollment_tier_migration.py` (baru), dokumen ini, pembaruan checkpoint dan prompt kelanjutan.

---

## 2. Keputusan Bisnis yang Diimplementasikan

Sesuai instruksi dan keputusan bisnis final:
1. **Admin wajib memilih tier secara eksplisit** (`expert`, `complete`, atau `bootcamp`) pada:
   - Pendaftaran manual admin (`AddStudentSlideover.tsx` & `addManualStudent`).
   - Impor massal siswa / bulk import (`import/page.tsx` & `processBulkImport`).
   - Penambahan siswa lama ke batch via halaman batch detail (`batches/[batchId]/page.tsx`).
2. **Tidak ada tier otomatis atau fallback default:**
   - Tier `junior` adalah akses materi video-only, **tidak boleh** dijadikan tier enrollment kelas batch.
   - Pilihan tanpa tier / tier tidak valid ditolak sebelum pemanggilan klien elevated atau side effects Auth/database.
3. **Legacy `NULL` = Belum diverifikasi:**
   - Baris pendaftaran lama dengan kolom `tier` bernilai `NULL` ditampilkan di UI sebagai **"Belum diverifikasi"**, bukan diasumsikan sebagai `bootcamp`.
   - Tidak ada default SQL atau backfill data massal pada skema migrasi.
4. **Preservasi Peran Staf:**
   - Penambahan siswa (manual atau impor) tidak menimpa peran akun lama yang sudah berstatus `admin` atau `mentor`; pembaruan ke `siswa` hanya dilakukan jika peran profil saat ini adalah `NULL`.

---

## 3. Rincian Implementasi dan Arsitektur

### A. Helper Konfigurasi & Tipe Data
- `src/lib/access-tier.ts`:
  - Menambahkan konstanta `ENROLLMENT_TIERS = ['expert', 'complete', 'bootcamp'] as const`.
  - Menambahkan tipe `EnrollmentTier` dan runtime type guard `isEnrollmentTier(value: unknown): value is EnrollmentTier`.
  - Fungsi resolusi akses lain dipertahankan tanpa perubahan spekulatif.

### B. Alur Pendaftaran Manual Siswa
- `src/app/(lms)/(dashboard)/admin/students/actions.ts` (`addManualStudent`):
  - Membaca kolom `tier` dari `FormData`.
  - Validasi ketat `isEnrollmentTier(tier)` dilakukan sebelum inisialisasi `createAdminClient()`, pembuatan akun Auth, kueri batch, maupun penulisan baris database.
  - Memasukkan nilai `tier` eksplisit dan `enrollment_source = 'manual_admin'`.
  - Menyesuaikan catatan pada `video_access` sesuai tier pilihan.
- `src/components/admin/AddStudentSlideover.tsx`:
  - Menambahkan elemen `<select name="tier" required defaultValue="">` dengan opsi eksplisit dari `ENROLLMENT_TIERS`.

### C. Alur Impor Massal (Bulk Import)
- `src/app/(lms)/(dashboard)/admin/students/import/actions.ts` (`processBulkImport`):
  - Mengubah parameter ketiga dari dummy `adminId` menjadi `tier: EnrollmentTier`.
  - Validasi runtime `isEnrollmentTier(tier)` mendahului pembuatan job batch maupun pemanggilan Auth admin.
  - Identitas aktor pencatat `bulk_import_jobs.created_by` diambil langsung dari sesi terverifikasi `auth.user.id`, bukan parameter klien.
  - Setiap baris valid di-insert dengan `tier` dan `enrollment_source = 'bulk_import'`.
- `src/app/(lms)/(dashboard)/admin/students/import/page.tsx`:
  - Menyediakan dropdown pilihan tier dengan state `selectedTier` kosong secara default dan di-reset setiap kali pengguna memilih file baru.
  - Tombol pemrosesan di-disable bila tier belum dipilih, dan validasi sisi klien menampilkan peringatan jika belum valid.

### D. Penambahan Siswa Lama & Pengelolaan Tier Batch
- `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx`:
  - Modal penambahan siswa lama ke batch mewajibkan pemilihan tier eksplisit (`selectedManualTier`).
  - Mapping baris enrollment: `enr.tier` yang tidak valid atau `NULL` dipetakan ke `null` (bukan string 'bootcamp').
  - Kolom tabel menampilkan badge netral slate `"Belum diverifikasi"` untuk enrollment bertier `NULL`.
  - Filter tabel menyediakan opsi khusus `"Belum diverifikasi"` di samping tiga tier resmi.
  - Tombol aksi baris dinamis: menampilkan `"Verifikasi Tier"` untuk tier `NULL` dan `"Ubah Tier"` untuk tier yang sudah terverifikasi.
  - Modal pengubahan tier tidak lagi berasumsi `bootcamp` saat membuka data dengan tier `NULL`; tombol simpan dinonaktifkan jika belum memilih tier valid.

### E. Server Action Pengubahan Tier yang Aman
- `src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts` (`updateStudentTier`):
  - Ditulis ulang sepenuhnya menggunakan session client `createClient()` (bukan elevated `createAdminClient()`).
  - Otorisasi admin diverifikasi melalui `verifyMarketingAdmin(supabase)`.
  - Validasi format UUID dan keabsahan tier via `isEnrollmentTier(newTier)`.
  - Memanggil RPC tersentralisasi `public.set_enrollment_tier`.
  - Memeriksa struktur receipt JSON yang dikembalikan RPC; kegagalan atau respons cacat mengembalikan error tanpa melakukan retry otomatis (menghindari duplikasi mutasi yang mungkin sudah ter-commit).
  - Mengakomodasi transisi `NULL -> bootcamp` sebagai perubahan nyata yang sah, bukan no-op warisan.

### F. Draf Migrasi Skema Database
- `supabase/migrations/20261019000006_explicit_enrollment_tier.sql`:
  - Diapit transaksi atomik `BEGIN ... COMMIT`.
  - **Precheck Fail-Closed:**
    - Memverifikasi trigger guard mutasi 000005 (`guard_enrollment_mutation_trg`) sudah aktif.
    - Memverifikasi kolom `tier` dan fungsi RPC/trigger tier belum ada (mencegah overwrite atau replay).
    - Memverifikasi keberadaan enam kolom wajib pada tabel `audit_logs`.
  - **Penambahan Kolom:**
    - `ALTER TABLE public.enrollments ADD COLUMN tier text;` (nullable, tanpa default).
    - `CHECK (tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp'))` (mengecualikan junior).
  - **Trigger Guard Konsistensi Tier:**
    - Fungsi `guard_enrollment_tier_required()`: `SECURITY INVOKER`, `search_path = ''`.
    - `INSERT` mewajibkan `NEW.tier IS NOT NULL` (SQLSTATE `23514`).
    - `UPDATE` melarang `OLD.tier IS NOT NULL AND NEW.tier IS NULL` (SQLSTATE `23514`).
    - Baris lama dengan tier `NULL` diizinkan menerima update non-tier (misalnya absensi/status) tanpa terblokir atau terkonversi otomatis.
    - Izin `EXECUTE` fungsi trigger dicabut dari `PUBLIC`, `anon`, dan `authenticated`.
  - **RPC Otoritatif Penetapan Tier:**
    - Fungsi `public.set_enrollment_tier(p_enrollment_id uuid, p_tier text)`: `SECURITY DEFINER`, `search_path = ''`.
    - Guard awal memeriksa `auth.uid()` dan `public.app_is_admin()` sebelum membaca baris atau melakukan penguncian (SQLSTATE `42501`).
    - Validasi tier menolak nilai selain `expert`, `complete`, atau `bootcamp` (SQLSTATE `22023`).
    - Mengunci baris sasaran menggunakan `SELECT ... FOR UPDATE`.
    - Pengecekan no-op aman terhadap NULL menggunakan operator `IS NOT DISTINCT FROM`.
    - `UPDATE public.enrollments` dan `INSERT INTO public.audit_logs` dieksekusi dalam satu transaksi atomik tanpa blok `EXCEPTION` yang menelan kegagalan (memastikan rollback penuh jika penulisan audit gagal).
    - Hak akses: `REVOKE ALL` dari `PUBLIC` dan `anon`; `GRANT EXECUTE` kepada `authenticated`.

### G. Diagnostik Metadata Read-Only
- `docs/audit/verify_explicit_enrollment_tier.sql`:
  - Satu kueri read-only tunggal yang menghasilkan tepat 10 metrik berurutan (fase `4B-1`).
  - Seluruh pengecekan hak privilege (`has_column_privilege` dan `has_function_privilege`) dikemas aman melalui subquery `pg_attribute` dan `pg_proc` agar mengevaluasi ke `false` (FAIL) secara anggun tanpa melempar error PostgreSQL jika kolom/fungsi belum ada.

---

## 4. Batasan Keamanan yang BELUM Ditutup (Blocker Rollout Fase 4B-2)

Pemberian skema `tier` dan perlindungan alur pendaftaran admin **TIDAK** otomatis menyelesaikan celah otorisasi konsumen lama:
1. **Fail-Closed Konsumen Tier NULL Masih Terbuka (Blocker Utama):**
   - `src/lib/access-tier.server.ts` masih mengasumsikan tier `bootcamp` untuk enrollment tanpa order checkout.
   - `(lms)/layout.tsx` masih memberikan izin kelas penuh bila enrollment ditemukan tanpa verifikasi tier.
   - `src/utils/marketing-auth.ts` masih fallback ke string `'bootcamp'` jika tier kosong.
   - Konsumen dashboard siswa dan komponen BNSP masih perlu diaudit agar menahan hak tier pada baris `NULL`.
2. **Read Isolation SELECT Masih Luas:**
   - Policy SELECT pada `enrollments` masih generik `app_is_lms_member()`; isolasi per-siswa/per-batch belum diimplementasikan.
3. **Snapshot `batch_mentors` Belum Di-harden:**
   - Hubungan mentor-ke-batch belum menjadi sumber otorisasi tepercaya karena mutasi tabel snapshot tersebut masih terbuka luas.
4. **Lifecycle Transaksi Checkout:**
   - Persetujuan/pencabutan akses marketing multi-API, pencegahan duplikasi order konkuren, dan revalidasi harga katalog saat konfirmasi tetap merupakan risiko terbuka residual.
   - `updateOrderStatus` di `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` masih memakai `existingEn.tier || 'bootcamp'` dan meng-insert `tier: orderData.tier_type` yang dapat bernilai `junior`; sesudah 000006 insert seperti itu akan ditolak CHECK. RPC historis `confirm_checkout_order` juga merujuk kolom tier. Keduanya belum diubah pada tahap ini (di luar lingkup 4B-1).

---

## 5. Bukti Pengujian Nyata yang Dijalankan

Pengujian dijalankan secara lokal di lingkungan WSL tanpa ketergantungan jaringan atau koneksi database hidup:

| Perintah Pengujian | Hasil Aktual | Catatan Batas Bukti |
|---|---|---|
| `node --test tests/checkout-write-security.test.cjs` | 41 pass, 0 fail | Mock runtime: katalog, harga, sanitasi input, upgrade formula |
| `node --test tests/marketing-security.test.cjs` | 42 pass, 0 fail | Mock runtime: auth guard, entrypoints admin, upload bukti |
| `node --test tests/admin-provisioning-security.test.cjs` | 36 pass, 0 fail | Mock runtime: penolakan peran, validasi tier sebelum Auth, preservasi role staf |
| `node --test tests/enrollment-tier-action.test.cjs` | 19 pass, 0 fail | Mock runtime: otorisasi Server Action, pemanggilan RPC, receipt JSON, tanpa retry |
| **Total Runner Node** | **138 pass, 0 fail** | Eksekusi TypeScript asli via transpilasi; bukan Postgres runtime |
| `python3 tests/verify_explicit_enrollment_tier_migration.py` | 9 pass | Uji leksikal/struktural migrasi 000006, UI payload, Server Actions, & diagnostik |
| `python3 tests/verify_enrollment_mutation_migration.py` | 10 pass | Regresi statis fondasi mutasi fase 4B-0 |
| `python3 tests/verify_checkout_write_migration.py` | 8 pass | Regresi statis penulisan order fase 4A |
| `python3 tests/verify_signup_migration.py` | 11 pass | Regresi statis fase 3 signup & CRM |
| Pemeriksaan transpilasi sintaks TypeScript (7 berkas) | 0 error diagnostik | Sintaks TS/TSX valid; bukan semantic typecheck/full build |

---

## 6. Rencana Pengujian Staging Masa Depan (Bukan Perintah Eksekusi)

Draf migrasi `000004`, `000005`, dan `000006` belum pernah diterapkan di lingkungan staging nyata. Bila persetujuan rollout terpisah diberikan di masa mendatang:
1. **Urutan Dependensi:**
   - `20261019000005_enrollment_mutation_security.sql` harus terpasang dan diverifikasi 10 PASS sebelum `20261019000006_explicit_enrollment_tier.sql` dapat dijalankan (ditegakkan oleh precheck 000005).
2. **Catatan Kritis Mengenai Fixture Lama:**
   - Berkas fixture `docs/audit/staging_enrollment_mutation_regression.sql` (fase 4B-0) sengaja menguji `enrollments` tanpa kolom `tier` (desain pra-000006).
   - **JANGAN** menjalankan fixture 4B-0 lama setelah 000006 diterapkan tanpa penyesuaian tier eksplisit pada baris fixture.
   - Jangan mengubah checksum atau isi artefak lama secara diam-diam.
3. **Kebutuhan Fixture Konsolidasi Masa Depan:**
   - Pengujian staging berikutnya memerlukan rancangan fixture terpadu (diapit `BEGIN ... ROLLBACK`) yang mencakup:
     - Penolakan mutasi `INSERT INTO enrollments` jika `tier IS NULL` (pembuktian trigger 23514).
     - Kemampuan memperbarui kolom non-tier pada baris legacy dengan `tier IS NULL` tanpa memicu error.
     - Eksekusi RPC `public.set_enrollment_tier` oleh admin untuk transisi `NULL -> bootcamp` dan verifikasi penulisan log audit atomik.
     - Pengujian pembatalan transaksi (rollback) jika penulisan audit gagal.
     - Penolakan RPC terhadap aktor non-admin, anon, atau klaim JWT palsu (SQLSTATE 42501).
     - Verifikasi tabel kembali bersih dan kosong setelah `ROLLBACK`.
