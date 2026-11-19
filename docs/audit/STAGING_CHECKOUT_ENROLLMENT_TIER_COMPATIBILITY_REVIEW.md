# DITERIMA SEBAGAI LAPORAN SUMBER SAJA / SOURCE-ONLY / NOT ENGINE-VALIDATED / BLOCKED FOR APPLY

Penerimaan analisis ini bukan izin kueri metadata, perubahan aplikasi, pengujian runtime, migrasi, atau deployment. Draf 000004–000012, preflight/diagnostik/fixture lama dan katalog produksi P0 tetap JANGAN DIJALANKAN tanpa review serta izin terpisah.

# Tinjauan Kompatibilitas Penyesuaian Staging: Kolom Tier Enrollments dan Konfirmasi Pesanan Checkout Admin Marketing

## 1. Ringkasan Eksekutif dan Bukti Sumber Eksak

### 1.1 Diagnosis Masalah dan Batasan Penarikan Kesimpulan
Pada pengujian alur pembelian admin di lingkungan staging dengan alur transfer manual, proses konfirmasi pembayaran pesanan paket live mentoring (*expert* atau *complete*) berhenti sebelum mutasi dipanggil, dengan pesan galat antarmuka:
> **"Gagal memverifikasi pendaftaran batch sebelumnya."**

Berdasarkan pemeriksaan sumber kode repositori dan metadata skema parsial yang dilaporkan pengguna:
1. Fungsi aksi server `confirmCheckoutOrder` pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:712–1205` menjalankan pemeriksaan awal (*pre-flight verification*) terhadap riwayat pendaftaran kelas (*enrollment*) pengguna untuk batch target melalui pemanggilan `sessionClient.from('enrollments').select('id, user_id, batch_id, status, tier, enrollment_source, checkout_order_id')` pada baris 910–918.
2. Definisi skema tabel `public.enrollments` di lingkungan staging yang dilaporkan pengguna di ruang percakapan hanya memiliki **10 kolom** dan **tidak memiliki kolom `tier`**.
3. **Penyebab yang Sangat Menjelaskan (*Strongly Explains*):** Permintaan kolom `tier` dalam proyeksi `select()` pada tabel yang tidak memiliki kolom tersebut menjadi penjelasan yang sangat kuat atas kegagalan kueri basis data (`pEnrollError !== null`), yang secara *fail-closed* mengembalikan status `outcome: 'not_started'` pada baris 917–918 sebelum pemanggilan RPC mutasi `confirm_checkout_order`.
4. **Batasan Bukti Diagnosis:** 
   - Tangkapan layar antarmuka pengguna tidak menampilkan kode galat PostgREST/Postgres aktual (misalnya kode HTTP 400 Bad Request atau SQLSTATE `42703 undefined_column`). Galat kueri lain (seperti kendala koneksi, timeout, izin RLS pembacaan, atau resolusi skema) belum dapat disingkirkan sepenuhnya oleh tangkapan layar semata. Kesimpulan ini berlaku dengan asumsi koneksi sesi aplikasi mengarah ke relasi/skema yang sama dengan metadata DDL parsial pengguna.
   - Pengecekan pre-flight pada cabang kode ini tidak melakukan operasi penulisan (*no write in this action path*), tetapi penghentian lokal ini **bukan bukti langsung atas status rollback atau kepastian status basis data global/live** dari percobaan sebelumnya maupun dari request paralel lain.
5. **Pembedaan Konseptual Krusial:** Ketiadaan pendaftaran sebelumnya bagi pembeli baru adalah hasil normal dan sah (`pEnroll === null` dengan `pEnrollError === null`). Kesalahan yang terjadi **bukan** karena pembeli belum terdaftar sebelumnya (*pre-enrolled*), melainkan karena kueri basis data mengembalikan galat (`pEnrollError !== null`).

### 1.2 Pembedaan Kelas Bukti
Bukti dalam laporan ini diklasifikasikan secara ketat:
- **USER-SUPPLIED PARTIAL DDL:** Metadata skema tabel `public.enrollments` yang dibagikan pengguna di ruang percakapan (10 kolom: `id`, `user_id`, `batch_id`, `status`, `status_reason`, `final_grade`, `attendance_percentage`, `created_at`, `enrollment_source`, `checkout_order_id`; 6 constraint: PK, UNIQUE user+batch, 3 FK, CHECK source; 3 indeks). Informasi ini diperlakukan sebagai metadata deklaratif parsial dan belum diverifikasi secara independen; **bukan** tangkapan katalog terotentikasi dari PostgreSQL staging, serta tidak mencakup data baris, konfigurasi RLS aktif, *grants*, daftar pemicu (*triggers*), maupun riwayat migrasi aktif.
- **CURRENT REPOSITORY SOURCE:** Kode aplikasi aktif pada repositori, khususnya batas otorisasi dan validasi pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:712–1205`, antarmuka modal pada `src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx`, tipe dan helper murni pada `src/lib/checkout-confirmation.ts`, dan otorisasi pembacaan sensitif pada `src/lib/sensitive-read-auth.server.ts`.
- **HISTORICAL BASELINE & RPC:** Definisi SQL historis pada `docs/staging/01_public_schema_baseline.sql:261–474` dan draf migrasi terkait (`20261001_marketing_auth_and_checkout.sql`, `20261013000002_update_confirm_checkout_order.sql`, `20261015000001_fix_junior_video_access_confirm_order.sql`). Baseline memuat definisi fungsi `confirm_checkout_order` 4-argumen yang sudah menyeleksi dan menulis kolom `tier`.
- **MOCKS & STATIC TEST HARNESS:** Pengujian lokal pada `tests/checkout-confirmation-flow.test.cjs` dan `tests/admin-order-confirmation-ui.test.cjs` yang berjalan dalam isolasi Node.js VM dengan tiruan (*mock*) modul aplikasi; **bukan** eksekusi terhadap mesin basis data PostgreSQL atau lingkungan browser/HTTP langsung.
- **ACTUAL STAGING DB: UNKNOWN.** Definisi *live* fungsi `confirm_checkout_order`, status tabel lain, kebijakan RLS terkini, pemicu aktif, serta keberadaan baris pada staging **tetap tidak diketahui (*UNKNOWN*)**.

### 1.3 Catatan Artefak Antarmuka Pengguna (UI Mapping Caveat)
Sebelum galat verifikasi pendaftaran muncul, tangkapan layar antarmuka pengguna sempat menampilkan peringatan:
> *"Paket ini belum dipetakan ke program LMS (lms_program_id kosong). Harap edit marketing program ini terlebih dahulu."*

Pemeriksaan sumber lokal mengungkapkan perilaku berikut:
- Pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:1206–1238`, fungsi `getProgramBatches` mengembalikan `{ success: false, error: ... }` apabila kueri program marketing atau kueri tabel `batches` mengalami galat.
- Pada `src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx:105–115`, pemanggilan `getProgramBatches(order.program_id)` hanya memperbarui state `lmsProgramId` jika `res.success === true`. Jika terjadi kegagalan (misal kendala izin baca tabel atau jaringan), blok pembaruan dilewati dan state `lmsProgramId` tetap bernilai awal `null`.
- Pada `orders/page.tsx:356–366`, kondisi `!lmsProgramId` langsung merender pesan "belum dipetakan", meskipun kolom `marketing_programs.lms_program_id` di basis data sebenarnya sudah terisi.
- **Batasan Observasi:** Temuan ini adalah analisis kemungkinan sumber bahwa kegagalan `getProgramBatches` dapat memunculkan pesan "belum dipetakan"; hal ini **bukan bukti definitif** bahwa tangkapan layar pengguna sebelumnya pasti disebabkan oleh galat tersebut, dan **bukan izin otomatis** untuk mengubah kode UI.

---

## 2. Alur Kontrak Ketat: Request/Preflight → RPC → Post-Reads → Paid Update

Paket keamanan M1 (`docs/audit/MARKETING_ORDER_CONFIRMATION_M1.md`) menetapkan kontrak berjenjang yang ketat pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:712–1205` untuk mencegah status sukses palsu (*false positive*):

```
[Request Klien]
      │
      ▼
1. Otorisasi Sesi Admin Sensitif (Baris 732–737)
   - Fresh session auth.getUser() via sessionClient
   - Verifikasi role kanonikal 'admin' di public.users via verifySensitiveReadAuth()
   - Menolak alias peran dalam cakupan helper otorisasi pembacaan sensitif ini
      │
      ▼
2. Validasi Parameter Input (Baris 739–762; tier/batch pada 790–804)
   - Validasi orderId (UUID valid), targetStatus ('confirmed' | 'paid')
   - Validasi catatan admin (tipe, trim, maksimum 2000 karakter; bukan sanitasi karakter kontrol)
   - Validasi tanggal expiry (format kalender tanpa rollover, expiry > waktu sekarang)
      │
      ▼
3. Preflight Read: checkout_orders (Baris 765–812)
   - Order berstatus 'pending', user_id UUID valid, program_id non-kosong
   - payment_proof_url string non-kosong (Format/keberadaan string bukti, BUKAN verifikasi transfer bank)
   - Validasi tier_type ('junior' -> batchId wajib NULL; 'expert'|'complete' -> batchId wajib non-null)
      │
      ▼
4. Preflight Read: Binding LMS untuk Live Mentoring (Baris 814–850)
   - Memastikan marketing_programs.lms_program_id valid dan cocok dengan batches.program_id
      │
      ▼
5. Preflight Read: video_access Sebelumnya (Baris 852–905)
   - Verifikasi data hak akses video lama (user_id, program_id, tier, is_active, expires_at)
   - Downgrade Guard: Jika pembelian live dan prior video tier rank > expert rank (misal bootcamp), TOLAK pre-RPC
   - Expiry Guard: Jika permintaan lifetime (expiresAt == null) namun prior video memiliki batas kedaluwarsa (finite),
     TOLAK pre-RPC karena baseline SQL mempertahankan tanggal finite via COALESCE
      │
      ▼
6. Preflight Read: enrollments Sebelumnya (Baris 906–943) ──► [TITIK KEGAGALAN STAGING]
   - Kueri baris 910–918: user_id + normalizedBatchId
   - Jika relasi aktual tidak memiliki 'tier', permintaan kolom dapat gagal -> RETURN 'not_started' (917–918)
   - Jika pEnroll === null: Pembeli baru, valid, lanjut ke RPC
   - Jika pEnroll !== null (Baris 925–943):
     * Wajib valid UUID, status in allowlist, canonical tier, source in allowlist, checkout_order_id nullable
     * Jika pEnroll.status !== 'aktif' -> TOLAK pre-RPC ('Pendaftaran kelas yang sudah ada tidak aktif')
     * Jika pEnroll.tier == null -> TOLAK pre-RPC ('Data pendaftaran kelas live sebelumnya tidak valid')
      │
      ▼
7. Pemanggilan RPC: confirm_checkout_order (Baris 947–987)
   - mutationMayHaveStarted = true
   - Parameter: p_order_id, p_batch_id, p_admin_notes, p_expires_at
   - Evaluasi Receipt RPC:
     * Junior: rpcData wajib tepat NULL
     * Live (expert/complete): rpcData wajib berupa UUID valid (ID enrollment yang dibuat/di-update)
     * Jika throw / error != null / receipt malformed / tipe data salah -> RETURN 'requires_review'
     * Kunci antarmuka modal (memory lock); dilarang konfirmasi ulang otomatis
      │
      ▼
8. Post-Condition Reads via sessionClient (Baris 987–1139)
   - checkout_orders (Baris 988–1008): status == 'confirmed', access_granted == true, confirmed_by == adminId
   - video_access (Baris 1010–1070):
     * is_active == true, order_id == orderId, id cocok dengan row lama jika ada
     * Tier video rank >= required rank (junior: mempertahankan tier lama jika lebih tinggi; live: minimal expert)
     * Expiry cocok persis dengan permintaan; bukan extend-only, tanggal finite dapat memendek
   - enrollments (Baris 1072–1121, Live Tiers ONLY):
     * id == rpcData (UUID dari RPC), batch_id cocok, status == 'aktif', tier rank >= required rank
     * Preservasi Provenance Baris Lama (Baris 1106–1113): Jika ada pendaftaran sebelumnya, ID, enrollment_source
       (termasuk 'manual_admin', 'web_checkout', 'bulk_import', 'marketing'), dan checkout_order_id LAMA WAJIB TETAP
     * Provenance Baris Baru (Baris 1115–1120): Jika pendaftaran baru, enrollment_source WAJIB 'marketing' dan
       checkout_order_id WAJIB persis orderId saat ini
   - users (Baris 1123–1138, Live Tiers ONLY):
     * role pembeli tervalidasi in ['admin', 'mentor', 'siswa'] (Paket Junior TIDAK memeriksa role siswa; role NULL diizinkan)
      │
      ▼
9. Pembaruan Status 'paid' Bersyarat (Baris 1141–1175)
   - Dijalankan HANYA JIKA targetStatus === 'paid' dan seluruh post-reads berhasil
   - Eksekusi via adminClient terisolasi dengan filter ketat:
     id == orderId, status == 'confirmed', user_id == buyerId, confirmed_by == adminId, access_granted == true
   - Verifikasi receipt 1-row update; jika gagal -> RETURN 'requires_review'
      │
      ▼
[Selesai Terverifikasi: outcome = 'confirmed'] (Baris 1187–1193)
   - Cache gagal setelah sukses terverifikasi hanya warning (1176–1185), bukan izin replay.
```

### Karakteristik Status `not_started` dan Batasan Lock Antarmuka
- Galat verifikasi `enrollments` sebelum RPC menghasilkan kembalian `{ success: false, outcome: 'not_started', error: 'Gagal memverifikasi pendaftaran batch sebelumnya.' }`.
- Status `not_started` membuktikan bahwa pemanggilan mutasi pada *request* spesifik ini tidak dijalankan (`mutationMayHaveStarted` bernilai `false`).
- **Peringatan Keamanan M1:** Berhentinya eksekusi pada cabang *pre-flight* **tidak membuktikan status basis data bersih atau di-rollback** dari percobaan-percobaan sebelumnya atau dari *request* paralel lain yang mungkin telah mencapai titik mutasi.
- **Batasan Penguncian UI:** Penguncian modal dan state review pada `orders/page.tsx` (`isLockedRef.current = true`, `isMutationLocked = true`, `reviewWarning`) hanya berada di memori komponen React yang sedang dimount; **bukan** penguncian durable lintas reload halaman, lintas tab browser, atau di tingkat server.

---

## 3. Analisis Tier, Nullability, Domain Nilai, dan Status Enrollment Warisan (*Legacy*)

### 3.1 Domain Nilai dan Pemetaan Hak Akses
Sistem hak akses membedakan domain tier untuk entitas yang berbeda:
1. **Tier Pembelian Checkout (`checkout_orders.tier_type`):**
   - Didukung oleh pembungkus konfirmasi: `'junior'`, `'expert'`, `'complete'`.
   - Paket `'bootcamp'` **bukan** produk pembelian langsung di checkout saat ini, melainkan tier hak akses internal LMS.
2. **Tier Hak Akses Video (`public.video_access.tier`):**
   - Kanonikal yang diterbitkan checkout: `'junior'` (untuk paket junior), `'expert'` (untuk paket expert dan complete).
   - Label historis yang didukung: `'complete'`, `'bootcamp'` (dipertahankan jika sudah dimiliki sebelumnya dan memenuhi peringkat). Pembelian paket junior diizinkan mempertahankan tier video lama yang lebih tinggi tanpa mengalami downgrade paksa ke junior.
3. **Tier Pendaftaran Kelas (`public.enrollments.tier`):**
   - Kanonikal: `'expert'`, `'complete'`, `'bootcamp'`.
   - Paket `'junior'` bersifat *self-paced video-only*, tidak menggunakan alokasi batch dan **tidak boleh dibuatkan baris enrollment**.

### 3.2 Otorisasi Peran Sensitif Tanpa Perluasan Alias
- Autentikasi pembacaan sensitif pada `src/lib/sensitive-read-auth.server.ts` hanya menerima peran kanonikal `'admin'` dan `'mentor'` untuk endpoint sensitif tersebut.
- Penolakan alias seperti `'superadmin'` atau `'super_admin'` berlaku dalam cakupan validasi fungsi pembantu otorisasi pembacaan sensitif ini; hal ini bukan klaim penolakan otomatis seluruh alias secara global di semua subsistem eksternal.

### 3.3 Status Baris Pendaftaran Warisan (*Legacy Rows*) dan Perlindungan Data
Jika kolom `tier` ditambahkan ke tabel `public.enrollments`:
- **Prinsip Non-Promosi / Tanpa Nilai Bawaan:** Nilai awal seluruh baris lama yang sudah ada di basis data wajib berupa `NULL` (*unverified*). Tidak boleh ada penetapan `DEFAULT 'bootcamp'`, `DEFAULT 'junior'`, atau *backfill* massal sepihak.
- **Strategi Usang yang Ditolak:** Strategi penambahan kolom dengan nilai bawaan `DEFAULT 'bootcamp'` dan pembaruan massal `UPDATE enrollments SET tier = 'bootcamp' WHERE tier IS NULL;` pada draf migrasi historis `supabase/migrations/20261013000001_add_tier_system.sql` telah **ditolak sebagai strategi untuk kohort ini** pada review arsitektur DB-A5 dan DB-A6. Dokumen ini menegaskan larangan mengeksekusi migrasi usang tersebut tanpa otorisasi terpisah.
- **Konsekuensi Logis pada Aksi M1:**
  - Pada `actions.ts:925–935`, kueri pendaftaran sebelumnya mensyaratkan:
    ```ts
    typeof pEnroll.tier === 'string' && CANONICAL_ENROLLMENT_TIERS.has(pEnroll.tier)
    ```
  - Jika seorang siswa telah memiliki baris pendaftaran lama dengan `tier IS NULL`, aksi konfirmasi akan menolak transaksi pada baris 937 dengan pesan:
    > *"Data pendaftaran kelas live sebelumnya tidak valid."*
  - Penolakan ini adalah fitur keamanan yang disengaja (*fail-closed*), bukan kutu (*bug*): sistem menolak meng-upgrade pendaftaran lama yang belum terverifikasi secara administratif.
  - Penanganan baris warisan bernilai `NULL` memerlukan telaah administratif dan verifikasi kelayakan terlebih dahulu; tidak boleh menetapkan tier sembarangan hanya agar pengujian lolos, dan tidak boleh melakukan penghapusan/pencabutan hak siswa lama secara sembrono.
- **Penanganan Pendaftaran Tidak Aktif:**
  - Pada `actions.ts:938–941`, jika pendaftaran lama memiliki status selain `'aktif'` (misalnya `'nonaktif'`, `'lulus'`, `'mengundurkan diri'`), transaksi ditolak pre-RPC:
    > *"Pendaftaran kelas yang sudah ada tidak aktif. Periksa pendaftaran sebelum konfirmasi pembayaran."*
  - Penolakan pre-RPC ini konsisten dengan fakta bahwa RPC konfirmasi rujukan **tidak melakukan reaktivasi** terhadap baris pendaftaran nonaktif.

---

## 4. Evaluasi Kompatibilitas Opsi Penyesuaian Basis Data Staging

### 4.1 Opsi A: Penambahan Kolom `tier` Secara Ad-Hoc Tanpa Pengamanan
*(Menambahkan kolom `tier text` secara langsung tanpa skrip terkelola)*

- **Dampak pada Titik Kegagalan Saat Ini:**
  - Penambahan kolom yang tepat dapat menghilangkan penyebab galat kolom hilang pada kueri 910–918; tidak menjamin sukses karena izin, koneksi, dan kontrak hasil tetap perlu diverifikasi. Ketiadaan baris lama sendiri sah (`pEnroll === null`, error eksplisit null).
- **Mengapa Opsi Ini TIDAK Membuktikan Alur Sukses Secara End-to-End:**
  1. **Status RPC Live Masih UNKNOWN:** Jika fungsi `confirm_checkout_order` yang aktif di basis data staging adalah versi lama (misalnya versi `20261001` yang hanya menerima 3 argumen tanpa `p_expires_at` dan tidak menulis tier), pemanggilan RPC dari aplikasi akan gagal karena ketidaksesuaian tanda tangan (*signature mismatch*) atau gagal memenuhi *post-condition*.
  2. **Ketiadaan Constraint Domain:** Nilai teks sembarang dapat masuk ke kolom `tier`.
  3. **Guard Tidak Otomatis Terpasang:** Penambahan kolom tidak memasang guard/ACL/RLS. DDL parsial tidak membuktikan proteksi aktual ada atau jalur non-admin terbuka.
  4. **Konflik dengan Kontrak Draf 000006:** Draf `20261019000006_explicit_enrollment_tier.sql:105–130` memuat kontrak 10-kolom eksak pada `public.enrollments`. Keberadaan kolom `tier` ad-hoc akan menyebabkan pemeriksaan 10-kolom tersebut gagal (*trip*) sebelum pemeriksaan keberadaan tier pada baris 324–340 tercapai.
  5. **Kegagalan untuk Siswa Terdaftar Lama:** Jika pembeli telah memiliki pendaftaran di batch tersebut dengan nilai `NULL`, M1 tetap menolak transaksi pada tahap pre-flight.

### 4.2 Opsi B: Menerapkan Draf 000006 Saja Secara Mandiri
*(`supabase/migrations/20261019000006_explicit_enrollment_tier.sql`)*

- **Evaluasi Teknis:** **KONDISIONAL — KONTRAK 000005 YANG HILANG/TIDAK COCOK DITOLAK OLEH PRECHECK SUMBER; STATUS LIVE UNKNOWN.**
- **Dasar Penilaian:** Metadata DDL parsial pengguna tidak mengungkap apakah objek pengamanan Draf 000005 sudah pernah terpasang sebagian atau belum sama sekali di staging.
- **Rangkaian Pre-Check Eksak pada Draf 000006:**
  1. Baris 21–25: Batasan versi PostgreSQL `170000 <= v_version < 180000`.
  2. Baris 29–36: Pelaksana DDL wajib `postgres`, dengan hak `CREATE` dan `USAGE` pada skema `public`.
  3. Baris 40–50: Verifikasi flag peran inti Supabase (`postgres`, `service_role`, `anon`, `authenticated`).
  4. Baris 53–58: Verifikasi keberadaan tabel prasyarat (`audit_logs`, `enrollments`, `users`).
  5. Baris 61–63: Penguncian upfront NOWAIT (`audit_logs` SHARE ROW EXCLUSIVE, `enrollments` ACCESS EXCLUSIVE, `users` SHARE ROW EXCLUSIVE) dengan batas waktu 5 detik.
  6. Baris 65–86: Verifikasi pemilik tabel (`postgres`) dan status RLS aktif tanpa FORCE di bawah lock.
  7. Baris 88–103: Gate keamanan tipe katalog (validasi `internal`/`c` pada fungsi output tipe data sebelum deparsing).
  8. Baris 105–130: Kontrak 10-kolom eksak pada `public.enrollments` (nama, posisi, tipe data, nullability, dan hash nilai bawaan).
  9. Baris 132–157: Kontrak 6 constraint eksak pada `public.enrollments`.
  10. Baris 159–166: Verifikasi deparser inti `pg_catalog.pg_get_expr`.
  11. Baris 168–182: Verifikasi fungsi pemicu `guard_enrollment_mutation()` dari Draf 000005.
  12. Baris 184–213: Verifikasi helper `app_is_admin()`, `guard_users_role()`, dan pemicu peran fase 3 pada `users`.
  13. Baris 214–222: Verifikasi pemicu `guard_enrollment_mutation_trg` pada `enrollments` (aktif dan terikat).
  14. Baris 224–263: Verifikasi envelope, body hash, config, dan ACL ketiga helper (`app_is_admin`, `guard_users_role`, `app_is_lms_member`).
  15. Baris 265–298: Verifikasi **tepat 4 kebijakan RLS** pada `enrollments`: 3 kebijakan admin (`enrollments_admin_insert`, `enrollments_admin_update`, `enrollments_admin_delete`) + 1 kebijakan select warisan (`Allow select for authenticated users` dengan ekspresi `public.app_is_lms_member()`).
  16. Baris 301–321: Verifikasi pencabutan hak DML anon/PUBLIC, hak terbatas authenticated, dan izin eksekusi guard.
  17. Baris 324–340: Verifikasi ketiadaan kolom `tier`, ketiadaan fungsi `guard_enrollment_tier_required()`, `set_enrollment_tier()`, pemicu tier, dan constraint `enrollments_verified_tier_check`.
  18. Baris 342–472: Kontrak 8-kolom eksak tabel `public.audit_logs`, constraint, indeks, serta izin INSERT jalur pengelola.
- **Kesimpulan:** Jika status migrasi basis data staging belum memiliki kontrak 000005 secara lengkap, Draf 000006 akan gagal pada salah satu gerbang pre-check di atas (bukan hanya satu titik). Oleh karena itu, 000006 tidak dapat diterapkan secara mandiri tanpa verifikasi status 000005.

### 4.3 Opsi C: Menerapkan Kohort Terjaga Draf 000005 + Draf 000006
*(`000005_enrollment_mutation_security.sql` diikuti `000006_explicit_enrollment_tier.sql`)*

- **Struktur Perubahan:**
  - Draf 000005 memasang pemicu `guard_enrollment_mutation()`, mencabut hak DML publik/anon, dan mengonfigurasi RLS mutasi admin.
  - Draf 000006 menambahkan kolom `tier text` (nullable, tanpa nilai bawaan), *CHECK constraint* `tier IS NULL OR tier IN ('expert', 'complete', 'bootcamp')`, pemicu `guard_enrollment_tier_required_trg` (menolak INSERT dengan tier NULL dan menolak UPDATE tier terverifikasi menjadi NULL), serta fungsi RPC `set_enrollment_tier()`.
- **Evaluasi Ketercukupan Terhadap Alur Konfirmasi Checkout:**
  - **Kesesuaian Baseline adalah SALAH SATU Kandidat Kompatibel:** Definisi fungsi Baseline (`01_public_schema_baseline.sql:261–474`) adalah salah satu implementasi yang kompatibel dengan penulisan tier eksplisit; implementasi lain yang direview juga dapat memenuhi kontrak jika menyediakan penulisan tier dan kembalian yang sesuai.
  - **Identitas Kode Fungsi Saja TIDAK Menjamin Keberhasilan Operasi Penuh:** Keberadaan fungsi yang cocok tidak otomatis menjamin seluruh alur berhasil. Faktor-faktor lain seperti evaluasi RLS runtime, constraint tabel, pemicu lain, hak owner dan grants eksekusi, notifikasi in-app, penulisan SQL audit, verifikasi peran pengguna, revalidasi cache, pembacaan sesi post-reads, dan pembaruan status `paid` tetap dapat memicu kegagalan.
  - **Nilai Tier Eksplisit Bukan Jaminan Lolos Seluruh Operasi:** Pernyataan INSERT pada fungsi baseline menyertakan tier eksplisit (`tier = v_order.tier_type`), yang memenuhi syarat `guard_enrollment_tier_required()`. Namun hal ini hanya membuktikan pemenuhan syarat non-null kolom tier, bukan jaminan bahwa seluruh transaksi basis data pasti sukses.
  - **Status Draf 000005 dan 000006:** Kedua draf ini telah diterima untuk review sumber dan pengujian offline (DB-A6), tetapi **BELUM divalidasi pada mesin basis data (NOT ENGINE-VALIDATED)** dan berstatus **BLOCKED FOR APPLY**. Masing-masing draf memiliki transaksi terpisah (`BEGIN ... COMMIT`), sehingga jika 000005 berhasil commit dan 000006 gagal, basis data akan berada pada status perantara (000005 terpasang tanpa kolom tier).
  - **Kebijakan Pembacaan Luas:** Draf 000005 dan 000006 tetap mempertahankan kebijakan broad SELECT warisan (`app_is_lms_member()`); pengetatan isolasi pembacaan pendaftaran baru ditangani pada Draf 000008.
  - **Kesimpulan Opsi:** Jika RPC live di staging terbukti sudah kompatibel dengan penulisan tier, maka penulisan ulang fungsi RPC tidak diperlukan secara otomatis; keputusan pengetatan arsitektur RPC merupakan domain terpisah.

### 4.4 Perbandingan Riwayat Definisi Fungsi `confirm_checkout_order` di Repositori

Pemeriksaan teks ternormalisasi LF terhadap sumber repositori menunjukkan perbedaan detail antarversi:
- **Baseline (`docs/staging/01_public_schema_baseline.sql:261–474`) vs Migrasi 20261015000001:**
  - Keduanya memiliki logika bisnis yang saling bersesuaian (4 argumen, verifikasi admin, row lock pesanan, penulisan tier, penanganan upgrade rank, dan mutasi `video_access`).
  - Namun, secara byte/karakter keduanya **TIDAK identik secara harfiah**: hash body ternormalisasi LF baseline adalah `f60dc84d59051228efa1e0621bd4dc242c14faff429c3af4dd81d8dbfeb3f2de` (6.377 karakter) sedangkan migrasi fix 20261015000001 adalah `5566dfeec7b9d2ec021ad9b185df9e3697a24bf59c2ac7bc2db4bb456ed8d29a` (6.376 karakter), dengan perbedaan 1 spasi trailing sesudah `RAISE EXCEPTION 'Tipe tier tidak valid';`, bukan perubahan logika.
  - Oleh karena itu, kesimpulan teknis menyatakan logika bisnisnya bersesuaian, bukan kesetaraan identik seluruh DDL/body secara harfiah atau bukti runtime.
- **Koeksistensi Overload:**
  - Di PostgreSQL, fungsi dengan jumlah/tipe parameter berbeda dapat berdampingan (*coexist*) sebagai overload terpisah kecuali secara eksplisit dihapus (`DROP FUNCTION`). Migrasi 20261015000001 memuat perintah drop untuk versi 3-argumen `(uuid, uuid, text)` dan versi 4-argumen lama.
  - Diperlukan verifikasi katalog atas seluruh tanda tangan fungsi `confirm_checkout_order` yang terdaftar di basis data staging.
- **Tipe Kembalian:** Definisi historis menggunakan `RETURNS uuid`. Pada baseline/fix15 empat argumen yang dirujuk M1: hasil adalah **UUID enrollment** untuk live atau **NULL** untuk junior, bukan orderId. Cabang junior ini tidak berlaku universal bagi versi lama yang belum mendukungnya.

| Sumber Dokumen / Migrasi | Jumlah Argumen | Parameter `p_expires_at` | Penulisan Kolom `enrollments.tier` | Penulisan Tabel `video_access` |
|---|:---:|:---:|:---:|:---:|
| `20261001_marketing_auth_and_checkout.sql:147` | 3 | Tidak Ada | **Tidak Ada** | Tidak Ada |
| `20261013000002_update_confirm_checkout_order.sql:6` | 3 | Tidak Ada | **Ada** | Tidak Ada |
| `20261015000001_fix_junior_video_access_confirm_order.sql:22` | 4 | **Ada** (`timestamptz DEFAULT NULL`) | **Ada** | **Ada** (`ON CONFLICT DO UPDATE`) |
| `docs/staging/01_public_schema_baseline.sql:261` | 4 | **Ada** (`timestamp with time zone`) | **Ada** (logika bersesuaian dengan 20261015000001) | **Ada** (logika bersesuaian dengan 20261015000001) |
| `20261019000002_marketing_rpc_security.sql` | - | - | **Bukan Target** (hanya menargetkan `sync_curriculum_lms_and_marketing`) | - |
| **Lingkungan Staging Aktual** | **UNKNOWN** | **UNKNOWN** | **UNKNOWN** | **UNKNOWN** |

### 4.5 Detail Perilaku Kedaluwarsa (*Expiry*) dan Penurunan Hak Video (*Downgrade*)
Pada definisi fungsi Baseline (`01_public_schema_baseline.sql:410–425`):
1. **Perilaku `COALESCE` pada Expiry Video:**
   - Klausul pembaruan video_access menggunakan `expires_at = COALESCE(EXCLUDED.expires_at, public.video_access.expires_at)`.
   - Jika pesanan meminta akses *lifetime* (`EXCLUDED.expires_at IS NULL`), fungsi SQL mempertahankan tanggal kedaluwarsa terbatas (*finite*) yang sudah ada sebelumnya.
   - Aksi M1 pada `actions.ts:896–903` secara ketat menolak permintaan lifetime sebelum RPC dipanggil jika pengguna sudah memiliki akses finite, untuk mencegah inkonsistensi ekspektasi antarmuka.
2. **Fleksibilitas Tanggal Finite:**
   - Jika pesanan menyertakan tanggal finite baru, klausa `COALESCE` akan menimpa tanggal lama dengan tanggal baru tersebut, termasuk kemungkinan memperpendek durasi akses. Verifikasi post-condition M1 pada `actions.ts:1049–1070` memeriksa kecocokan persis nilai timestamp tersebut.
3. **Pencegahan Downgrade Video pada Pembelian Live:**
   - Baseline SQL menetapkan `tier = CASE WHEN EXCLUDED.tier = 'expert' THEN 'expert' ELSE public.video_access.tier END`.
   - Pada pembelian live mentoring, SQL selalu mengirim `EXCLUDED.tier = 'expert'`. Jika pengguna sebelumnya telah memiliki hak akses video berlabel lebih tinggi (`complete` rank 3 atau `bootcamp` rank 4), eksekusi SQL baseline akan menurunkan label tersebut menjadi `'expert'`.
   - Aksi M1 pada `actions.ts:887–894` mencegah skenario ini dengan membatalkan konfirmasi sebelum RPC (*fail-closed*) jika prior video tier rank > expert rank.
4. **Preservasi Hak Video pada Pembelian Junior:**
   - Pada pembelian paket Junior, `EXCLUDED.tier` bernilai `'junior'`. Kondisi `WHEN EXCLUDED.tier = 'expert'` tidak terpenuhi, sehingga SQL baseline mengevaluasi cabang `ELSE public.video_access.tier`, mempertahankan label hak akses video yang sudah ada sebelumnya (baik expert maupun label legacy yang lebih tinggi).

---

## 5. Rencana Penyesuaian Terpadu dan Berbatas (*Bounded Plan*)
*(Rencana konseptual operasional — **BUKAN KODE SQL ATAU INSTRUKSI EKSEKUSI**)*

1. **Fase A: Verifikasi Metadata Katalog Non-Invasif (Targeted Metadata Discovery):**
   - Menghimpun spesifikasi eksak rutin basis data, struktur tabel, dan pemicu aktif dari katalog PostgreSQL staging tanpa membaca data pengguna pribadi atau mengeksekusi skrip pengujian berat.
2. **Fase B: Penilaian Kompatibilitas Definisi Aktual:**
   - Membandingkan hasil penemuan katalog dengan kontrak yang diharapkan oleh aplikasi (M1) dan draf pengamanan (DB-A6):
     - *Kondisi 1:* Jika fungsi `confirm_checkout_order` di staging terbukti sudah memiliki tanda tangan 4-argumen dan logika penulisan tier yang bersesuaian dengan Baseline, maka rewrite RPC tidak otomatis diperlukan; penilaian dapat berfokus dahulu pada tabel/tier, tetapi seluruh kontrak pendukung dan konsumen tetap perlu diverifikasi sebelum menentukan lingkup perubahan.
     - *Kondisi 2:* Jika signature/nama argumen atau perilaku fungsi tidak memenuhi kontrak aplikasi (termasuk versi tiga argumen, sudah menulis tier maupun belum), penyesuaian fungsi perlu dirancang bersama kohort yang sesuai, bukan menjalankan migrasi historis begitu saja.
3. **Fase C: Evaluasi Kesiapan Kohort Draf 000005 + 000006:**
   - Menilai apakah prasyarat Draf 000005 (skema 10 kolom asli yang cocok dengan DDL pengguna saat ini) dan Draf 000006 dapat dipenuhi.
   - Penegakan larangan tegas: Tidak ada *backfill* data lama, tidak ada penambahan nilai bawaan `DEFAULT 'bootcamp'`, dan tidak ada pemalsuan status pendaftaran.
4. **Fase D: Penanganan Data Uji Coba Secara Mandiri:**
   - Jika pengguna uji coba yang digunakan untuk simulasi pembelian sudah terdaftar sebelumnya di batch terkait tanpa tier (`tier IS NULL`), data tersebut harus ditelaah dan diverifikasi kelayakannya terlebih dahulu, bukan diisi tier sembarangan atau dihapus tanpa izin. Pengujian awal disarankan menggunakan akun pembeli baru yang bersih dari riwayat pendaftaran batch tersebut.

---

## 6. Kebutuhan Informasi Metadata Segar Sebelum Tindakan DDL/Apply
*(Daftar kebutuhan data katalog objektif — **BUKAN KUERI UNTUK DIJALANKAN LANGSUNG**)*

Sebelum persetujuan tindakan diberikan, informasi katalog berikut wajib dihimpun melalui prosedur ekspor aman:
1. **Versi Mesin Basis Data Staging:**
   - Nilai konfigurasi `server_version_num` (memastikan rentang PostgreSQL 17.x yang didukung).
2. **Karakteristik Rutin `confirm_checkout_order`:**
   - Jumlah dan tipe argumen fungsi (apakah 3 atau 4 parameter).
   - Tipe kembalian rutin (`RETURNS uuid`).
   - Sifat eksekusi (`SECURITY DEFINER` vs `SECURITY INVOKER`).
   - Pengaturan `search_path` (catatan: konfigurasi `SET search_path = public` pada baseline bukan berarti terkunci aman; skema public yang dapat ditulis atau referensi tanpa kualifikasi skema tetap memiliki risiko pencarian).
   - Peran pemilik rutin (*routine owner*): kepemilikan oleh `postgres` bukan syarat universal dari kode bisnis ini, namun perlu diverifikasi owner aktual dan hak efektifnya dibandingkan baseline yang disetujui.
   - Hak eksekusi (*ACL / grants*) untuk role `authenticated`, `anon`, dan `PUBLIC`.
3. **Katalog Tabel `public.enrollments` Saat Ini:**
   - Daftar lengkap kolom, nomor urut atribut (`attnum`), tipe data, nullability, dan ekspresi nilai bawaan.
   - Status keberadaan kolom `tier` (memastikan belum ada objek parsial yang terpasang).
   - Daftar nama pemicu (*triggers*) yang aktif beserta relasi fungsinya.
   - Status Row Level Security (`relrowsecurity` dan `relforcerowsecurity`) serta daftar kebijakan RLS yang aktif.
4. **Katalog Tabel Pendukung:**
   - Struktur kolom dan indeks pada `public.audit_logs` (memastikan ketersediaan kolom dan izin penulisan audit perubahan tier).
   - Struktur kolom dan batasan *unique constraint* pada `public.video_access` (khususnya kolom `expires_at`).
5. **Keberadaan Fungsi Otorisasi Inti:**
   - Integritas `public.app_is_admin()`, `public.app_is_lms_member()`, `public.guard_users_role()`, guard mutasi/tier, serta pemicu peran `guard_users_role_trg` pada `users` (nama sumber aktual).
6. **Kelengkapan Kontrak dan Identitas:**
   - Cocokkan proyek staging secara privat; localhost/nama database `postgres` bukan autentikasi proyek. Catat waktu tangkapan, current/session role, flag relevan, owner, ACL efektif/membership/schema USAGE/CREATE, dan service_role bila relevan.
   - Seluruh signature/nama/default argumen rutin, language, security/volatility/config, fingerprint dan telaah definisi terarah. Nama/helper/hash saja bukan bukti semantik, owner, grants, atau runtime.
   - Constraint/indeks, owner, RLS/FORCE/policy, ACL tabel/kolom dan binding lengkap trigger untuk users, checkout_orders, marketing_programs, batches, video_access, audit SQL, dan tabel yang benar-benar disentuh RPC terpasang. Audit SQL berbeda dari penulis audit filesystem; jangan membaca baris audit.
   - Inventaris penulis enrollment/konsumen tier lama dan objek parsial; metadata objek riwayat tidak membuktikan isi/urutan migrasi. Ekspor definisi privat memerlukan izin terpisah dan path spesifik; bukan dump body mentah ke chat/repo.

### Batasan Privasi dan Protokol Komunikasi
- **Dilarang keras** meminta pengguna menyalin *connection string*, kredensial database, berkas konfigurasi `.env`, isi tabel audit log aktual, atau dump data pengguna di ruang percakapan.
- Segala bentuk pengumpulan metadata harus melalui jalur ekspor definisi katalog terarah (*targeted definition export*) yang direview terlebih dahulu oleh koordinator setelah persetujuan pengguna.

---

## 7. Usulan Skenario Pengujian Terisolasi
*(Rencana verifikasi setelah penyesuaian lingkungan staging — **BELUM DIJALANKAN / UNEXECUTED**)*

Daftar skenario berikut diusulkan untuk verifikasi terisolasi tanpa klaim eksekusi runtime:

1. **Skenario Pembeli Baru (Paket Live Mentoring - Expert / Complete):**
   - *Kondisi:* Pembeli belum memiliki baris pendaftaran di batch target.
   - *Ekspektasi:* Kueri *pre-flight* mengembalikan `pEnroll === null` tanpa galat kolom; RPC membuat pendaftaran baru dengan `tier = 'expert'|'complete'`, `status = 'aktif'`, `enrollment_source = 'marketing'`, `checkout_order_id = orderId`; verifikasi post-condition lolos; pesanan beralih ke `confirmed` (dan `paid` jika diminta).
2. **Skenario Pendaftaran Eksisting Berstatus Aktif dengan Peran Manual Admin:**
   - *Kondisi:* Pembeli telah memiliki pendaftaran aktif di batch target dengan `enrollment_source = 'manual_admin'` dan tier terverifikasi kanonikal (misal `'expert'`), membeli paket tingkat lebih tinggi (`'complete'`).
   - *Ekspektasi:* Pre-flight memvalidasi baris lama (memenuhi syarat baris 925–935); RPC menaikkan tier menjadi `'complete'`; post-condition baris 1106–1113 **mempertahankan** ID pendaftaran lama, `enrollment_source = 'manual_admin'`, dan `checkout_order_id` lama; verifikasi berhasil.
3. **Skenario Proteksi Penurunan Tier (Peringkat Lebih Tinggi ke Rendah):**
   - *Kondisi:* Pembeli sudah memiliki pendaftaran terverifikasi `'complete'`, membeli paket `'expert'`.
   - *Ekspektasi:* Pendaftaran tetap mempertahankan tier `'complete'`, tidak terjadi penurunan peringkat.
4. **Skenario Pendaftaran Warisan Tanpa Tier (`tier IS NULL`):**
   - *Kondisi:* Pembeli memiliki baris pendaftaran lama dengan nilai tier kosong.
   - *Ekspektasi:* Kueri *pre-flight* menolak konfirmasi pada baris 937 dengan status `not_started` (*fail-closed*), mencegah anomali data sebelum tier ditetapkan secara resmi oleh admin.
5. **Skenario Pendaftaran Tidak Aktif:**
   - *Kondisi:* Pembeli sudah terdaftar tetapi memiliki status `'nonaktif'` atau `'mengundurkan diri'`.
   - *Ekspektasi:* Transaksi ditolak pre-RPC pada baris 938–941 (`outcome: 'not_started'`).
6. **Skenario Pembelian Mandiri (Paket Junior):**
   - *Kondisi:* Pembeli memilih paket mandiri (video saja), baik pembeli baru maupun pembeli yang sudah memiliki hak video sebelumnya.
   - *Ekspektasi:* Transaksi tidak memerlukan batch (`batch_id` null), tidak membuat baris enrollment, hak video aktif diterbitkan/diperbarui dengan mempertahankan tier video yang lebih tinggi jika sudah dimiliki sebelumnya (tidak dipaksa turun ke junior). Role pengguna tidak wajib `'siswa'` (role NULL diizinkan).
7. **Skenario Konkurensi Pesanan yang Sama (*Same-Order Lock*):**
   - *Kondisi:* Dua permintaan konfirmasi untuk pesanan yang sama diproses secara paralel.
   - *Ekspektasi:* Klausul `SELECT ... FOR UPDATE` pada pesanan menyebabkan permintaan kedua menunggu (*WAIT*). Setelah transaksi pertama selesai dan status pesanan berubah menjadi `'confirmed'`, transaksi kedua membaca status tersebut dan ditolak oleh pengecekan status pesanan (`status <> 'pending' -> 'Pesanan sudah diproses'`). Penolakan terjadi melalui evaluasi status pasca-lock, bukan penolakan otomatis oleh lock itu sendiri.
8. **Skenario Konkurensi Lintas Pesanan / Hak Bersama (*Cross-Order / Shared Grant Race*):**
   - *Kondisi:* Dua pesanan berbeda untuk program yang sama oleh pembeli yang sama diproses bersamaan.
   - *Ekspektasi pengujian:* Lock satu pesanan bukan sinkronisasi lintas pesanan/hak bersama. Post-reads dapat mendeteksi sebagian penimpaan yang terlihat saat dibaca, bukan perubahan sesudahnya atau semua interleaving. Uji shared grants/provenance dan pemulihan; jangan mencabut hak secara buta berdasarkan orderId saja.
9. **Skenario Simulasi Kegagalan Pasca-Dispatch (Post-Dispatch Unknown):**
   - *Kondisi:* Pemanggilan RPC terputus atau respon tidak terdefinisi setelah mutasi dimulai (`mutationMayHaveStarted = true`).
   - *Ekspektasi:* Sistem mengembalikan `outcome: 'requires_review'`, mengunci aksi di antarmuka, dan melarang konfirmasi ulang otomatis.
10. **Skenario Otorisasi Pembaca Sensitif Tambahan:**
    - *Kondisi:* Permintaan konfirmasi dipanggil tanpa sesi, atau dengan sesi pengguna yang memiliki peran selain `'admin'` (misalnya `'siswa'`, `'mentor'`, atau peran yang dicabut).
    - *Ekspektasi:* Ditolak pada 732–737 (`verifyAdminSensitiveRead`, memakai `verifySensitiveReadAuth` dengan role admin).
11. **Matriks Receipt, Paid, dan Pemulihan:**
    - Usulkan kasus error eksplisit null vs error terisi, throw, field hilang, data+error, receipt rusak dan nol baris pada tahap RPC/postread/paid yang relevan; keberhasilan RPC saja bukan keberhasilan seluruh action.
    - Uji paid gagal sesudah RPC commit, cache warning sesudah sukses terverifikasi, commit-ack hilang/timeout/disconnect (UNKNOWN, bukan bukti rollback), serta rencana backup/recovery yang disetujui sebelum tindakan.
    - Uji existing higher enrollment/video pada junior vs live, finite→lifetime ditolak dan finite diperpendek sesuai perilaku saat ini. Same-order WAIT menuju penolakan status hanya jika transaksi pertama commit; rollback/timeout adalah cabang berbeda.
    - Semua usulan BELUM DIJALANKAN; bukan klaim validasi parser/mesin PostgreSQL, RLS efektif, browser, concurrency atau recovery.

---

## 8. Panduan Praktis dan Instruksi Tindakan untuk Pengguna

1. **TAHAN PROSES KONFIRMASI KELAS LIVE DI STAGING (HOLD):**
   - Hentikan sementara pengujian konfirmasi pesanan untuk paket **Expert** dan **Complete** pada antarmuka admin marketing di lingkungan staging sampai kompatibilitas struktur, RPC, proteksi dan kontrak alur dinilai serta pengujian terpisah diizinkan; penambahan kolom saja bukan kriteria membuka HOLD.
2. **JANGAN MELAKUKAN RETRY BUTA (NO BLIND RETRY):**
   - Jika pesanan berada dalam status tinjauan (*requires review*) atau menampilkan galat, jangan menekan tombol konfirmasi berulang kali. Jika penyebabnya kolom `tier` hilang pada relasi aktual, pengulangan klik tidak memperbaiki skema.
3. **JANGAN MEMBUAT ENROLLMENT MANUAL SEBAGAI JALAN PINTAS (NO MANUAL WORKAROUND):**
   - Jangan mendaftarkan siswa secara manual ke dalam batch LMS melalui modul admin lain untuk menyiasati galat ini.
   - Tindakan tersebut bukan solusi karena:
     a) Masalah ketiadaan kolom `tier` pada skema tabel `enrollments` tetap belum terselesaikan;
     b) Jika enrollment manual dibuat tanpa tier terverifikasi, pre-flight M1 tetap akan menolak transaksi (`Data pendaftaran kelas live sebelumnya tidak valid`);
     c) Pendaftaran manual mengubah riwayat asal-usul (*provenance*) dan hak akses pengguna tanpa koordinasi yang tepat.
   - Pendaftaran manual yang sah (*manual_admin*) dengan tier kanonikal yang sudah aktif sebenarnya didukung oleh M1, namun membuat data baru saat skema sedang tidak kompatibel tidak menyelesaikan akar permasalahan.
4. **JANGAN MENERAPKAN PERUBAHAN APAPUN KE DATABASE PRODUKSI:**
   - Seluruh temuan dan ketidaksesuaian ini berada pada batas pengujian lingkungan staging. Jangan mengeksekusi DDL, memodifikasi tabel, atau menjalankan draf migrasi di lingkungan produksi.
5. **LANGKAH SELANJUTNYA:**
   - Meminta persetujuan terpisah untuk menyiapkan paket metadata staging yang minimal dan terarah; belum ada kueri baru disiapkan/diizinkan oleh laporan ini. Definisi aktual harus dibandingkan sebelum menentukan perbaikan. Jangan memakai otomatis katalog produksi P0 atau preflight staging lama.

## 9. Atribusi dan Pemeriksaan yang Benar-Benar Dilakukan

- Coder `coder-staging-tier-compatibility-review` (`coder` / `nine-router/pi`) menyusun laporan dan revisinya. Pengajuan1 ditolak; revisi2 ditinjau setelah agen selesai. Agen tidak dilanjutkan hanya untuk acknowledgment.
- OpenAI membaca laporan/sumber, menyimpan kedua pengajuan, lalu membuat koreksi dokumentasi terbatas: rujukan baris/nama trigger, tidak mengklaim sanitasi catatan/extend-only, hasil kolom-ad-hoc/guard tetap bersyarat, return junior khusus baseline/fix15, serta batas deteksi race dan kelengkapan rencana bukti. Tidak ada implementasi aplikasi/SQL/tes oleh OpenAI pada tugas ini.
- Coder melaporkan pembacaan panduan keamanan Next/sumber/laporan terkait, penelusuran lokal `rg`/`sed`, `git status --porcelain`, serta penulisan laporan tunggal. Git status bukan baseline preservasi. Main menggunakan `read`, penelusuran `rg`, perbandingan/hash Python dan diff lokal.
- Main menjalankan `python3 /tmp/e17-staging-tier-source-check.py`: tujuh pemeriksaan teks cocok dengan sumber (preflight sebelum RPC; domain manual/provenance; provenance baru; baseline menulis tier; guard5/empat policy pada6; tidak ada penggantian checkout RPC pada5/6/fase2; beda whitespace body baseline/fix15). Ini bukan tujuh tes runtime atau validasi sintaks SQL.
- Preservasi diperiksa terhadap snapshot publik terpilih 373 berkas `/tmp/e17-staging-tier-review-before.v_tjybyt/`, bukan git HEAD atau seluruh tree/env/data/cache. Hasil final dan manifest/hash dicatat dalam arsip `/tmp` tugas; keberadaan bukti sementara harus dicek lagi bila dipakai kemudian. Pemeriksaan awal nama berkas terlalu luas: ikut membandingkan `.ico`, `.css`, dan direktori `data` di luar pilihan snapshot sehingga assertion tambahan gagal, meskipun 373 hash menunjukkan 371 sama + dua koordinasi yang diizinkan. Log gagal disimpan; pemeriksaan akhir membatasi ekstensi terpilih dan mengecualikan direktori data tanpa membaca isinya. Nama yang di luar cakupan tidak dibuktikan baru/lama atau tidak berubah.
- Tidak menjalankan tes aplikasi, Node/Python test suite, build/lint/tsc, parser/mesin SQL, koneksi DB/API/browser/server/email, migrasi atau deploy. Tidak membaca `.env`, ekspor privat, `src/data`, atau audit aktual. Seluruh skenario Bagian7 adalah usulan BELUM DIJALANKAN; staging/produksi belum diverifikasi runtime.
