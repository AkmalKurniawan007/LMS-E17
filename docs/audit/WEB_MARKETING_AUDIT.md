# LAPORAN AUDIT READ-ONLY: WEB MARKETING & BACKEND (E17 COURSE)

**Tanggal Audit**: 16 Oktober 2026  
**Status**: Selesai (Analisis Statis Kode Sumber & Komparasi Snapshot Ekspor Skema Database)  
**Lingkup**: Web Marketing (`src/app/[locale]/(marketing)`), Komponen Marketing (`src/components/marketing`), Utilitas Auth/Akses Marketing (`src/utils/marketing-auth.ts`, `src/utils/tier-mapping.ts`), Server Actions Admin Marketing, CRM Leads, Pengaturan Pembayaran, Pemrosesan Pesanan, Verifikasi Sertifikat & Portofolio Publik, Auth Callback/Middleware, serta Snapshot Ekspor Skema Supabase.  
**Batasan Eksekusi**: Sesuai mandat AGENTS.md dan instruksi sesi, audit ini bersifat **READ-ONLY**. Tidak ada modifikasi kode aplikasi, perbaikan bug, koneksi TCP/mutasi langsung ke database aktif, eksekusi migrasi/seed, instalasi paket, git commit/push/reset, atau pembacaan file kredensial/`.env`.

---

## 1. RINGKASAN EKSEKUTIF & BATASAN AUDIT

### 1.1 Tujuan dan Sifat Audit
Audit independen ini dilakukan untuk mengevaluasi kesiapan arsitektur, kepatuhan keamanan data, integritas transaksi pesanan, penegakan hak akses (*access tier*), kompatibilitas skema database, dan mekanisme internasionalisasi (i18n) pada subsistem **Web Marketing dan Backend Administrasinya** di E17 Course.

Laporan ini membedakan fakta terverifikasi dari asumsi melalui pelabelan bukti yang ketat:
- **`[Terverifikasi: Kode + Export Snapshot]`**: Temuan dibuktikan secara konsisten dari kode sumber repositori dan objek skema ekspor Supabase yang disediakan pengguna.
- **`[Terverifikasi: Kode Saja / Analisis Statis]`**: Temuan dibuktikan dari inspeksi kode sumber dan analisis dependensi tanpa pengujian eksekusi langsung.
- **`[Terverifikasi: Export Snapshot Saja]`**: Temuan bersumber langsung dari konfigurasi objek database pada berkas ekspor Supabase.
- **`[Kondisional / Runtime Tidak Terbukti]`**: Perilaku sistem bergantung pada logika *runtime* atau badan fungsi database yang tidak disertakan dalam ekspor.

> **Peringatan Integritas Data & Kode**: Sesuai status git repository, terdapat 189 berkas terlacak dalam kondisi terubah (*modified*) milik pengguna yang wajib dipertahankan secara utuh. Laporan ini tidak memuat angka persentase penyelesaian semu (*percentage completion*) atau klaim bahwa suatu modul "sudah berfungsi 100%" tanpa pengujian nyata.

---

### 1.2 Inventaris & Batasan Data Ekspor Supabase
Audit ini memanfaatkan berkas ekspor snapshot skema database yang disediakan pengguna (bukan koneksi langsung ke server produksi):
1. **`supabase-schema-audit.csv.csv`** (Total: 1.054 baris detail JSON):
   - **Columns**: 479 baris. Lingkup ekspor kolom mencakup skema `public` dan `storage` (tidak mengekspor kolom skema internal seperti `auth`).
   - **Tabel & View Publik**: Terdapat 47 nama relasi di skema `public`, terdiri atas **46 base tables** (termasuk tabel backup `_bak_users_policies_20260930`) dan **1 SQL view** (`marketing_leads_crm`). Skema `storage` memuat 8 tabel pendukung (`objects`, `buckets`, dll.).
   - **Constraints**: 162 baris (Foreign keys, Primary keys, Unique constraints, Check constraints).
   - **Indexes**: 112 baris indeks database.
   - **RLS Status**: 54 tabel (seluruh tabel publik memiliki konfigurasi `rls_enabled = true` dan `rls_forced = false`).
   - **Policies**: 183 baris kebijakan Row Level Security.
   - **Triggers**: 14 baris pemicu aktif.
   - **Functions**: 14 baris stored procedures / functions publik.
   - **Enum Values**: 35 nilai enum terdaftar.
2. **`supabase-buckets-audit.csv.csv`**:
   - Total **8 storage buckets**.

#### Batasan Ekspor (Completeness Limits)
Ekspor skema yang diberikan memiliki batasan struktural penting yang membatasi kesimpulan:
1. **Ketiadaan Badan Fungsi (*Missing Function Bodies*)**: Ekspor fungsi hanya menyertakan nama fungsi, argumen, tipe kembalian, konfigurasi `search_path`, status `security_definer`, dan hak akses ACL (`proacl`). Definisi kode internal (`prosrc` / badan fungsi PL/pgSQL) **tidak tersedia**. Akibatnya, validasi peran di dalam fungsi database (misalnya apakah `confirm_checkout_order` atau `sync_curriculum_lms_and_marketing` memeriksa hak admin di dalam kodenya) tidak dapat dibuktikan secara mutlak dari berkas CSV saja.
2. **Ketiadaan Data Baris & Runtime Grants**: Ekspor tidak menyertakan data baris nyata (*table rows*), riwayat log audit, maupun evaluasi kondisi koneksi sesi PostgreSQL waktu-nyata (*runtime grants*).

---

### 1.3 Daftar Pemeriksaan yang Benar-Benar Dijalankan
Audit ini didasarkan pada pemeriksaan nyata berikut:
1. **Parsing & Inventarisasi Python**: Menjalankan skrip Python *read-only* untuk memetakan seluruh metadata dari `supabase-schema-audit.csv.csv` dan `supabase-buckets-audit.csv.csv`.
2. **Analisis Statis Rute & Komponen Marketing**: Memeriksa seluruh berkas halaman `src/app/[locale]/(marketing)`, komponen `src/components/marketing`, utilitas `marketing-auth.ts`, dan Server Actions admin marketing.
3. **Pemeriksaan Paritas Kamus i18n**: Memverifikasi paritas kunci antara `src/messages/id.json` dan `src/messages/en.json` (keduanya memiliki tepat 164 kunci yang identik), serta mendeteksi komponen yang tidak menggunakan `useTranslations()`.
4. **Komparasi Migrasi SQL vs Ekspor Skema**: Membandingkan berkas migrasi `supabase/migrations/` dengan daftar tabel dan kolom nyata pada ekspor snapshot.
5. **Probe URL Resolusi WHATWG Node.js**:
   - Temuan URL probe terverifikasi koordinator auth bersama: `src/utils/supabase/middleware.ts` baris 108 menerima `nextPath.startsWith('/')` yang meloloskan `//example.org/path`, dan `src/app/auth/callback/route.ts` baris 42 mengecek `!startsWith('//')` namun meloloskan `/\\example.org/path`.
   - Probe statis lokal tambahan: Menguji konstruktor `new URL('/\\example.org', 'https://e17course.com')` pada runtime Node.js, membuktikan normalisasi karakter backslash menghasilkan URL eksternal absolut `https://example.org/`.

---

## 2. KOREKSI FAKTA: SNAPSHOT EXPORT LIVE VS KLAIM LAPORAN LAMA

Pemeriksaan silang berkas ekspor live mengoreksi sejumlah klaim pada laporan audit historis terdahulu:

| Objek Database | Klaim Laporan Lama | Kondisi Nyata Ekspor Live (Oktober 2026) | Dampak & Kalibrasi Bukti |
|---|---|---|---|
| **Storage Buckets** | Diklaim bucket `task-submissions`, `avatars`, `certificate-templates`, `certificates` belum diprovisi. | **Terbukti 8 bucket terdaftar di katalog storage**: `avatars` (public), `bulk-imports` (private), `certificate-templates` (public), `certificates` (public), `materials` (public), `payment-proofs` (private, limit 5MB, mime image/png, image/jpeg, application/pdf), `portfolio-assets` (public), `task-submissions` (public). | Keberadaan 8 bucket di katalog membantah klaim ketiadaan bucket. Namun, keberadaan entri katalog **tidak serta-merta membuktikan** konfigurasi policy dan perilaku runtime-nya sudah benar secara menyeluruh. |
| **Enum `user_role`** | Dicurigai terdapat role `superadmin` atau `super_admin`. | Nilai enum `user_role` **HANYA 3**: `['admin', 'mentor', 'siswa']`. Tidak ada nilai `superadmin` maupun `super_admin`. | Kode aplikasi yang memeriksa atau mencoba menulis `role = 'super_admin'` melanggar batasan enum database PostgreSQL. |
| **Tabel `bnsp_progress` & Kolom `tier`** | Dianggap sebagai tabel dan kolom aktif yang sudah ada di database. | **Tabel `bnsp_progress` dan kolom `enrollments.tier` TIDAK ADA** di snapshot ekspor skema live. | Menunjukkan **ketidaksesuaian snapshot (*snapshot mismatch*)** antara rancangan migrasi repositori (`20261013000001_add_tier_system.sql`) dan skema database yang diekspor (misal: migrasi belum diterapkan pada database target, atau pernah di-rollback). |
| **View `marketing_leads_crm`** | Dianggap query view belum diterapkan dan menggunakan fallback JS. | **View `marketing_leads_crm` ADA** di skema `public`, menggabungkan `marketing_leads`, `users`, dan lateral join ke `checkout_orders`. | View database tersedia di skema; modul CRM leads dapat memanfaatkannya secara langsung tanpa selalu bergantung pada join in-memory fallback. |
| **Enum `enrollment_status`** | Dikhawatirkan belum memiliki nilai `nonaktif`. | Nilai enum mencakup: `['aktif', 'lulus', 'tidak lulus', 'mengundurkan diri', 'tidak_lulus', 'mengundurkan_diri', 'nonaktif']`. | Status `nonaktif` valid secara skema database tanpa perlu fallback ke `mengundurkan diri`. |
| **Signature `confirm_checkout_order`** | Diduga menerima 3 parameter tanpa tanggal kedaluwarsa. | Fungsi memiliki 4 parameter: `(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamptz) -> uuid`. | Mendukung penetapan masa aktif video / batch saat konfirmasi pesanan. |

---

## 3. DAFTAR TEMUAN PRIORITAS & CELAH KEAMANAN

### [PRIORITAS KRITIS]

#### K-01: Otorisasi Hilang pada Server Action Mutasi Pesanan & Akses Video (`updateOrderStatus` & `grantVideoAccess`)
- **Status Bukti**: `[Terverifikasi: Kode Saja / Analisis Statis]` (Next.js Server Actions Public Entrypoint)
- **Lokasi Kode**:
  - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 427–436 (`updateOrderStatus`)
  - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 936–948 (`grantVideoAccess`)
- **Deskripsi Kerentanan**:
  Server Action bertanda `'use server'` yang direferensikan dan disertakan dalam build dapat dipanggil melalui HTTP POST; action yang tidak digunakan dapat dieliminasi saat build. Akses halaman admin bukan pengganti pemeriksaan izin di dalam action. Pada `updateOrderStatus` dan `grantVideoAccess`, sistem mengambil data pengguna (`auth.getUser()`), namun **tidak memvalidasi** apakah `user` ada dan **tidak memverifikasi** apakah pengguna memiliki peran `admin`. Selanjutnya, fungsi memanggil `createAdminClient()`, yang menggunakan `SUPABASE_SERVICE_ROLE_KEY` (melewati seluruh aturan RLS database).
  ```ts
  // actions.ts baris 434-436
  const serverSupabase = await createClient()
  const { data: { user } } = await serverSupabase.auth.getUser()
  const supabase = createAdminClient() // Bypass RLS tanpa verifikasi peran admin!
  ```
- **Skenario Risiko / Dampak**:
  Pengguna tanpa autentikasi atau pengguna biasa dapat memanggil Server Action `updateOrderStatus` secara langsung via POST dengan status `'confirmed'` atau `'paid'`. Hal ini berisiko:
  1. Mengubah status pesanan menjadi Lunas (`status = 'paid'`);
  2. Mengaktifkan entri hak akses video pembelajaran (`video_access.is_active = true`);
  3. Mengubah peran pengguna menjadi `siswa` jika sebelumnya `NULL`;
  4. Mencoba mendaftarkan pengguna ke batch aktif di tabel `enrollments`.

---

#### K-02: Risiko Privasi Data Pengguna Pribadi (PII) Massal via `getAuthUsersList`
- **Status Bukti**: `[Terverifikasi: Kode Saja / Analisis Statis]`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/admin/marketing/leads/users-actions.ts`: Baris 18–28
- **Deskripsi Kerentanan**:
  Fungsi `getAuthUsersList` dideklarasikan sebagai Server Action publik (`'use server'`) yang menggunakan `createAdminClient()` untuk memanggil `supabase.auth.admin.listUsers({ perPage: 1000 })`. Tidak terdapat satupun pemeriksaan autentikasi maupun otorisasi peran admin di awal fungsi.
- **Skenario Risiko / Dampak**:
  Jika action ini dapat dijangkau dan admin client terkonfigurasi, pemanggil tanpa pemeriksaan izin berpotensi memperoleh data pribadi pengguna. Fungsi meminta hingga 1.000 akun Auth, lalu memfilter akun yang memiliki `user_metadata.role`; jumlah hasil dapat lebih kecil. Field hasil mencakup User ID, email, penyedia auth, waktu login, metadata profil, dan ringkasan pembelian. Ini merupakan risiko paparan data pribadi, bukan kebocoran yang telah dieksekusi dalam audit.

---

#### K-03: Kebijakan RLS Database & Server Action Tanpa Proteksi Peran pada Rekening Pembayaran (`payment_accounts`)
- **Status Bukti**: `[Terverifikasi: Kode + Export Snapshot]`
- **Lokasi Objek & Kode**:
  - Export Policy: `payment_accounts` | `Enable all access for authenticated users` (`cmd: ALL`, `roles: ['authenticated']`, `qual: true`, `with_check: true`)
  - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 1105–1205 (`createPaymentAccount`, `updatePaymentAccount`, `deletePaymentAccount`)
- **Deskripsi Kerentanan**:
  Pada tingkat Server Action, fungsi pembuatan, pengeditan, dan penghapusan rekening pembayaran tidak memeriksa apakah pemanggil berstatus admin. Pada tingkat database, kebijakan RLS memberikan hak penuh (`cmd: ALL`) kepada **seluruh pengguna terotentikasi** (`roles: ['authenticated']`) dengan kualifikasi `true`.
- **Skenario Risiko / Dampak**:
  Setiap pengguna yang memiliki sesi login aktif (termasuk pembeli baru / siswa) dapat mengirim query PostgREST langsung atau memanggil Server Action untuk:
  1. Memodifikasi nomor rekening tujuan transfer (`account_number`) dan nama pemilik (`account_holder`);
  2. Menghapus rekening pembayaran aktif, sehingga mengganggu alur checkout bagi calon pembeli lain.

---

#### K-04: Ketidaksesuaian Skema Snapshot: Ketiadaan Kolom `tier` pada Tabel `enrollments`
- **Status Bukti**: `[Terverifikasi: Kode + Export Snapshot]`
- **Lokasi Objek & Kode**:
  - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 592 & 617
  - `src/utils/marketing-auth.ts`: Baris 57
  - Schema Export: Tabel `public.enrollments` (hanya 10 kolom: `id`, `user_id`, `batch_id`, `status`, `final_grade`, `attendance_percentage`, `created_at`, `checkout_order_id`, `status_reason`, `enrollment_source`)
- **Deskripsi Kerentanan**:
  Kode pemrosesan pesanan marketing mengasumsikan tabel `enrollments` memiliki kolom `tier` untuk mencatat tingkatan akses paket (`expert`, `complete`, `bootcamp`). Namun pada snapshot skema database yang diekspor, kolom `tier` **tidak ada**.
- **Skenario Risiko / Dampak**:
  Ketika admin atau sistem memproses pesanan paket Mentoring Plus (`expert`) atau Bootcamp (`complete`):
  ```ts
  const { error: insertEnrollError } = await supabase.from('enrollments').insert({
    user_id: orderData.user_id,
    batch_id: activeBatch.id,
    tier: orderData.tier_type, // Kolom tidak ada pada tabel enrollments!
    status: 'aktif',
    ...
  })
  ```
  Klien Supabase akan menerima objek error dari PostgREST (`column "tier" of relation "enrollments" does not exist`). Karena kode mengecek `if (insertEnrollError) return { success: false, error: ... }`, proses pendaftaran ke batch LMS terhenti. Pada jalur `updateOrderStatus` yang diperiksa, akses video dan role dapat berubah sebelum insert enrollment, sedangkan update status `checkout_orders` utama berada setelah blok enrollment dan bisa belum dijalankan. Ini menimbulkan **risiko inkonsistensi status parsial (*partial state inconsistency*)**.

---

### [PRIORITAS TINGGI]

#### T-01: RPC `sync_curriculum_lms_and_marketing` Dikonfigurasi SECURITY DEFINER Tanpa `search_path` dan Dapat Dieksekusi Publik
- **Status Bukti**: `[Terverifikasi: Export Snapshot + Kode Migrasi / Badan Runtime Tidak Terbukti]`
- **Lokasi Objek**:
  - Function Export: `sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text)`
  - Status: `security_definer = true`, `configuration = null`, ACL: `anon=X/postgres`, `authenticated=X/postgres`, `service_role=X/postgres`
  - Kode Migrasi Repositori: `supabase/migrations/20261015000005_fix_curriculum_triplication.sql` Baris 72–220
- **Deskripsi Kerentanan**:
  Fungsi ini berjalan dengan hak istimewa pemilik fungsi (*function owner privileges*). Konfigurasi `search_path` bernilai `null` (tidak disetel), yang dalam konteks PostgreSQL menimbulkan risiko manipulasi jalur pencarian objek jika pengguna tidak tepercaya memiliki hak `CREATE` pada skema dalam search path. Selain itu, ACL mengizinkan peran `anon` dan `authenticated` untuk mengeksekusi RPC ini.
- **Dampak Nyata & Batasan Bukti**:
  Karena badan fungsi aktif di database live tidak disertakan dalam berkas ekspor CSV, ada kemungkinan badan fungsi di server memuat atau tidak memuat pemeriksaan peran admin. **Secara kondisional**: jika badan fungsi di database live identik dengan migrasi repositori (yang tidak memiliki pengecekan `app_is_admin()`), maka pengguna anonim dapat memicu sinkronisasi kurikulum yang berpotensi menimpa data kurikulum program marketing atau sesi LMS.

---

#### T-02: Kebijakan RLS Storage `payment-proofs` Mengizinkan Seluruh Pengguna Login Membaca Bukti Transfer
- **Status Bukti**: `[Terverifikasi: Kode + Export Snapshot]`
- **Lokasi Objek & Kode**:
  - Policy Export: `storage.objects` | `Allow authenticated view` (`cmd: SELECT`, `roles: ['authenticated']`, `qual: (bucket_id = 'payment-proofs'::text)`)
  - Server Action: `getPaymentProofUrl` (`actions.ts` Baris 1288)
- **Deskripsi Kerentanan**:
  Bucket `payment-proofs` berstatus privat, namun kebijakan RLS pada `storage.objects` memberikan izin baca kepada *semua* pengguna terotentikasi tanpa pembatasan folder pengguna (`(storage.foldername(name))[1] = auth.uid()`). Server action `getPaymentProofUrl` juga menerima string `path` dan menghasilkan signed URL tanpa memvalidasi apakah pengguna yang meminta adalah pemilik pesanan atau admin.
- **Skenario Risiko / Dampak**:
  Setiap pengguna terdaftar dapat meminta atau membaca file bukti transfer dan slip pembayaran milik pembeli lain di dalam bucket tersebut.

---

#### T-03: Otorisasi Parsial pada Server Action `confirmCheckoutOrder`
- **Status Bukti**: `[Terverifikasi: Kode Saja / Badan DB Runtime Tidak Terbukti]`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 714–765
- **Deskripsi Kerentanan**:
  Fungsi `confirmCheckoutOrder` hanya memeriksa `if (!user) return { success: false, error: 'Anda harus login.' }`. Tidak ada pengecekan peran admin pada kode Server Action sebelum memanggil RPC `confirm_checkout_order` dan mengupdate status order menjadi `'paid'` melalui admin client pada baris 753–764.
- **Dampak Nyata & Batasan Bukti**:
  Apakah fungsi database `confirm_checkout_order` di instance aktif memverifikasi `public.app_is_admin()` tidak dapat dibuktikan dari ekspor CSV (badan fungsi tidak tersedia). Jika fungsi database tersebut tidak memblokir non-admin, pengguna biasa yang telah login berpotensi mengonfirmasi pesanan mereka sendiri.

---

#### T-04: Verifikasi Sertifikat Publik & Portofolio Siswa Terhalang Policy RLS Pengunjung Anonim
- **Status Bukti**: `[Terverifikasi: Kode + Export Snapshot]`
- **Lokasi Objek & Kode**:
  - `src/app/verify/[certId]/page.tsx`: Baris 54–85
  - `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx`: Baris 42–70
  - RLS Policies Export: Tabel `certificates`, `enrollments`, dan `users`
- **Deskripsi Kerentanan**:
  Halaman publik `/verify/[certId]` dan `/portfolio/[username]` menggunakan Supabase Client publik/anonim untuk mengambil data langsung dari tabel `certificates`, `enrollments`, dan `users`. Namun pada ekspor snapshot RLS database:
  1. Tabel `certificates` hanya mengizinkan `roles: ['authenticated']` dengan kualifikasi `app_is_lms_member()`.
  2. Tabel `enrollments` hanya mengizinkan `roles: ['authenticated']` dengan kualifikasi `app_is_lms_member()`.
  3. Tabel `users` hanya mengizinkan user membaca datanya sendiri atau staf (`admin`/`mentor`).
  Tidak ada kebijakan `SELECT` untuk peran `anon` pada ketiga tabel tersebut. Selain itu, halaman portofolio mencoba memilih kolom `final_score` yang **tidak ada** pada tabel `certificates` live.
- **Dampak Nyata & Kalibrasi**:
  Ketika pengunjung anonim mengecek sertifikat nyata, query database menghasilkan error RLS sehingga kode beralih ke objek mock fallback (`MOCK_CERTIFICATES`, yang mencakup contoh sertifikat valid hardcoded) atau menampilkan `not_found`. Untuk portofolio publik, kegagalan query database menyebabkan kode beralih ke mock fallback username `"rina-wijaya"` atau pesan *Not Found*. Sertifikat dan portofolio nyata yang tersimpan di database tidak dapat diakses oleh publik tanpa sesi login LMS.

---

#### T-05: Akses Video Player Tidak Terisolasi Berdasarkan Program dan Tier Materi
- **Status Bukti**: `[Terverifikasi: Kode Saja / Analisis Statis]`
- **Lokasi Kode**:
  - `src/app/[locale]/(marketing)/kelas/[programId]/page.tsx`: Baris 42–47
  - `src/app/[locale]/(marketing)/kelas/[programId]/ClientPage.tsx`: Baris 48–65
- **Deskripsi Kerentanan**:
  1. Pada `page.tsx`, verifikasi akses memeriksa apakah siswa memiliki enrollment batch aktif dengan:
     ```ts
     const { data: en } = await supabase.from("enrollments").select("id").eq("user_id", user.id).eq("status", "aktif").limit(1);
     const hasAccess = (!isExpired && (!!va || !!co)) || (en && en.length > 0);
     ```
     Pengecekan ini **tidak mencocokkan `program_id`**. Siswa yang aktif di batch program A otomatis diizinkan membuka pemutar video program B.
  2. Pada `ClientPage.tsx`, properti `access_tiers` pada data kurikulum tidak digunakan untuk memfilter atau mengunci item. Seluruh daftar episode video ditampilkan dan dapat diputar tanpa membedakan paket pembeli (`junior`, `expert`, atau `complete`).
- **Skenario Risiko / Dampak**:
  Siswa dari satu program dapat menonton video program lain (*cross-program access*), dan materi tingkat mahir tidak terkunci bagi pembeli paket dasar.

---

### [PRIORITAS SEDANG]

#### S-01: Celah Open-Redirect pada Supabase Middleware & Auth Callback
- **Status Bukti**: `[Terverifikasi: Kode Saja + URL Probe Statis]`
- **Lokasi Kode**:
  - `src/utils/supabase/middleware.ts`: Baris 108
  - `src/app/auth/callback/route.ts`: Baris 42
- **Deskripsi & Pengujian Probe**:
  1. Pada `middleware.ts`: Pengecekan terjadi saat pengguna terautentikasi berada di halaman auth (`user && isAuthPage`). Validasi hanya memeriksa `nextPath.startsWith('/')`. Input `//example.org/path` lolos validasi ini dan `new URL('//example.org/path', request.url)` menyelesaikannya menjadi URL eksternal absolut `https://example.org/path`.
  2. Pada `auth/callback/route.ts`: Validasi memeriksa `next.startsWith('/') && !next.startsWith('//')`. Namun, input `/\\example.org/path` (garis miring diikuti backslash) lolos dari `!startsWith('//')`. Parser URL standar WHATWG pada Node.js menormalisasi backslash menjadi forward slash, sehingga URL terselesaikan menjadi `https://example.org/path`.
- **Skenario Risiko / Dampak**:
  Pengguna yang mengeklik tautan login khusus yang disiapkan penyerang dapat dialihkan ke situs eksternal palsu setelah proses autentikasi selesai.

---

#### S-02: Inkonsistensi Role Enum `superadmin` / `super_admin` vs Schema Database Snapshot
- **Status Bukti**: `[Terverifikasi: Kode + Export Snapshot]`
- **Lokasi Kode**:
  - `src/utils/supabase/middleware.ts`: Baris 168 (`role !== 'admin' && role !== 'superadmin'`)
  - `src/utils/marketing-auth.ts`: Baris 49 & 186 (`role === 'admin' || role === 'super_admin'`)
  - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 186 (`userData?.role !== 'super_admin'`)
- **Deskripsi & Dampak**:
  Enum `user_role` pada database snapshot hanya memuat: `'admin'`, `'mentor'`, `'siswa'`. Pengecekan terhadap `superadmin` atau `super_admin` pada kode aplikasi tidak akan pernah cocok dengan data database, dan setiap operasi tulis nilai tersebut akan ditolak oleh PostgreSQL karena melanggar batasan enum.

---

#### S-03: Pemeriksaan Rute Middleware Mengabaikan Awalan Locale i18n
- **Status Bukti**: `[Terverifikasi: Kode Saja / Analisis Statis]`
- **Lokasi Kode**:
  - `src/utils/supabase/middleware.ts`: Baris 38–44
  - `src/middleware.ts`: Baris 19–32
- **Deskripsi & Dampak**:
  Pengecekan `isBuyerRoute` menggunakan `request.nextUrl.pathname.startsWith('/checkout')`. Pada konfigurasi i18n (`src/i18n/routing.ts`) dengan `localePrefix: 'as-needed'`, navigasi ke bahasa Inggris menghasilkan pathname `/en/checkout`. Akibatnya, `isBuyerRoute` bernilai `false`, dan redirect pengguna belum login ke `/pembeli/login` tidak terpicu oleh middleware Supabase (meskipun form checkout client memiliki pengecekan internal tersendiri). Selain itu, rute `/update-password` belum dikecualikan dari `isMarketing` di `src/middleware.ts`.

---

#### S-04: Kebijakan RLS `marketing_page_views` Mengizinkan Publik Membaca Data Analitik
- **Status Bukti**: `[Terverifikasi: Export Snapshot]`
- **Lokasi Objek**: Policy `marketing_page_views` | `Allow admin to select page views` (`cmd: SELECT`, `roles: ['public']`, `qual: true`)
- **Deskripsi & Dampak**:
  Meskipun nama kebijakannya mencantumkan "admin", konfigurasinya mengizinkan peran `public` dengan kondisi `true`. Riwayat kunjungan halaman marketing, termasuk Session ID dan User ID, dapat dibaca oleh publik via query PostgREST anonim.

---

#### S-05: Penanganan Mutasi pada `revokeVideoAccess` Akibat Ketiadaan Policy UPDATE
- **Status Bukti**: `[Terverifikasi: Kode + Export Snapshot]`
- **Lokasi Objek & Kode**:
  - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 994–1005
  - Policy Export: Tabel `video_access` (hanya ada 1 policy: `SELECT` untuk `authenticated`)
- **Deskripsi & Dampak**:
  Fungsi `revokeVideoAccess` menggunakan `createClient()` (klien sesi pengguna biasa), bukan admin client. Karena tabel `video_access` pada ekspor skema tidak memiliki policy `UPDATE` untuk peran `authenticated`, operasi pembaruan oleh admin akan menerima objek error dari PostgREST atau tidak menghasilkan perubahan baris (*0 rows affected*).

---

### [PRIORITAS RENDAH & OPTIMASI]

#### R-01: Potensi Beban Memori pada Penghitungan Unique Visitors di `getOrderStats`
- **Status Bukti**: `[Terverifikasi: Kode Saja / Analisis Statis]`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: Baris 885–905
- **Deskripsi & Dampak**:
  Fungsi ini melakukan query ke tabel `marketing_page_views` dengan `.limit(50000)` untuk menarik hingga 50.000 baris ke dalam memori aplikasi Node.js, lalu menghitung pengunjung unik via `new Set()`. Jika volume data analitik meningkat, metode ini dapat meningkatkan konsumsi memori dan waktu respons dashboard.

---

#### R-02: Inkonsistensi Terjemahan (Teks Bahasa Indonesia Hardcoded pada Beberapa Komponen Marketing)
- **Status Bukti**: `[Terverifikasi: Kode Saja / Analisis Statis]`
- **Lokasi Komponen**:
  - `src/components/marketing/sections/PricingSection.tsx`
  - `src/components/marketing/sections/ProjectShowcaseSection.tsx`
  - `src/components/marketing/sections/ProgramCurriculumGallery.tsx`
  - `src/components/marketing/sections/CheckoutLoginModal.tsx`
  - `src/components/marketing/VerifikasiForm.tsx`
  - `src/components/marketing/sections/WhatsAppFAB.tsx`
- **Deskripsi & Dampak**:
  Komponen-komponen di atas memuat teks Bahasa Indonesia statis tanpa memanggil hook `useTranslations()`. Saat pengunjung memilih bahasa `en`, bagian-bagian ini tetap tampil dalam Bahasa Indonesia.

---

## 4. INVENTARIS FITUR WEB MARKETING & STATUS KESIAPAN

Pemetaan fitur berdasarkan analisis statis kode sumber dan snapshot ekspor skema:

| Fitur & Rute | Status UI / Frontend | Status Backend Action | Status Skema DB / RLS Snapshot | Status Pengujian Aktual | Catatan Kritis / Temuan |
|---|---|---|---|---|---|
| **Landing Page & Showcase** (`/`, `/[locale]`) | Terimplementasi (Hero, Story, Benefits, Video, FAQ, CTA) | Membaca data program via `getActiveMarketingPrograms` | Tabel `marketing_programs` & `marketing_content` public read | Analisis Statis | Beberapa seksi memuat teks Indonesia statis saat locale `en`. |
| **Katalog Program & Detail** (`/programs`, `/program/[slug]`) | Terimplementasi (Daftar program, rincian kurikulum, tabs) | Server Component SSR query database | Tabel `marketing_programs` & `marketing_program_curriculum` public read | Analisis Statis | Skema mendukung pembacaan katalog publik. |
| **Checkout & Upgrade Pricing** (`/checkout`) | Terimplementasi (Form checkout, pemilihan tier, deteksi diskon upgrade) | `createCheckoutOrder`, `getUserPendingOrder`, `cancelCheckoutOrder` | Tabel `checkout_orders` RLS insert/read aktif | Analisis Statis | Rute `/en/checkout` tidak tertangkap `isBuyerRoute` di middleware. ID rekening disimpan pada teks `notes`. |
| **Upload Bukti & Menunggu Bayar** (`/pembeli/payment/[orderId]`) | Terimplementasi (Upload box, copy rekening, status badge) | `uploadPaymentProof`, `getOrderForPayment`, `cancelCheckoutOrder` | Bucket `payment-proofs` (private 5MB, JPG/PNG/PDF) | Analisis Statis | RLS bucket mengizinkan semua akun login membaca file bukti transfer pengguna lain. |
| **Dashboard Pembeli: Kelas Saya** (`/pembeli/kelas-saya`) | Terimplementasi (Daftar kelas aktif, pending order, riwayat video) | Client fetching ke `checkout_orders`, `video_access`, `enrollments` | Sesuai untuk pembacaan data milik pengguna sendiri | Analisis Statis | Antarmuka terhubung ke tabel pesanan dan akses video pengguna. |
| **Portal Auth Pembeli** (`/pembeli/login`, `/pembeli/register`) | Terimplementasi (Email password, Google OAuth modal/flow) | Supabase Auth SSR + pemanggilan `ensure_marketing_profile` | Trigger `handle_marketing_signup` & `handle_new_user` aktif | Analisis Statis | Celah open redirect pada `auth/callback` via parameter `next`. |
| **Pemutar Video Pembeli** (`/kelas/[programId]`) | Terimplementasi (Cinema layout, daftar episode, expiry badge) | Server Component gating + client video player | Tabel `video_access` RLS SELECT aktif | Analisis Statis | Gating tidak mencocokkan program enrollment; properti `access_tiers` kurikulum diabaikan di player. |
| **Verifikasi Sertifikat Publik** (`/verifikasi`, `/verify/[certId]`) | Terimplementasi (Form pencarian + layout sertifikat digital) | Client query ke `certificates` + fallback MOCK | **Terkendala**: RLS membatasi peran `anon` | Analisis Statis + DB Snapshot | Verifikasi sertifikat nyata oleh pengunjung publik terhalang ketiadaan policy SELECT anon. |
| **Portofolio Siswa Publik** (`/portfolio/[username]`) | Terimplementasi (Profil, badge, sertifikat, showcase) | Client query ke `users` dan `certificates` | **Terkendala**: RLS membatasi peran `anon`; kolom `final_score` tidak ada | Analisis Statis + DB Snapshot | Query publik ke tabel pengguna terhalang RLS; query sertifikat memanggil kolom non-eksisten `final_score`. |
| **Admin Orders Management** (`/admin/marketing/orders`) | Terimplementasi (Tabel filter, modal detail, approval, reject) | `updateOrderStatus`, `confirmCheckoutOrder`, `getPaymentProofUrl` | Tabel `checkout_orders` RLS admin ALL aktif | Analisis Statis | `updateOrderStatus` dan `confirmCheckoutOrder` tidak memverifikasi peran admin di Server Action. |
| **Admin Manual Video Access** (`/admin/marketing/manual-access`) | Terimplementasi (Form pemilihan user, program, tier, tanggal) | `grantVideoAccess`, `revokeVideoAccess` | Tabel `video_access` tidak memiliki policy UPDATE untuk authenticated | Analisis Statis | `grantVideoAccess` tanpa guard admin; `revokeVideoAccess` terkendala ketiadaan policy UPDATE. |
| **Admin CRM Leads & Pengguna Web** (`/admin/marketing/leads`) | Terimplementasi (Tab Leads CRM dan Tab Pengguna Web Auth) | `getMarketingLeads`, `getAuthUsersList`, update status/notes | View `marketing_leads_crm` aktif di snapshot | Analisis Statis | `getAuthUsersList` mengekspos data pengguna auth tanpa proteksi autentikasi/peran. |
| **Admin Pengaturan Rekening** (`/admin/marketing/payment-accounts`) | Terimplementasi (CRUD modal rekening bank & e-wallet) | `createPaymentAccount`, `updatePaymentAccount`, `deletePaymentAccount` | **Terkendala**: RLS mengizinkan ALL bagi seluruh user login | Analisis Statis + DB Snapshot | RLS mengizinkan sembarang akun terautentikasi memodifikasi rekening platform. |
| **Admin Pengelolaan Program** (`/admin/marketing/programs`) | Terimplementasi (CRUD program marketing, tier, kurikulum) | `createMarketingProgram`, `syncMarketingCurriculumWithLms` | Tabel `marketing_programs` RLS admin write aktif | Analisis Statis | RPC `sync_curriculum_lms_and_marketing` memiliki hak eksekusi untuk publik/anonim. |
| **Tracking Kunjungan Halaman** (`PageTracker.tsx`, Cookie session) | Terimplementasi (Perekaman otomatis pada navigasi) | `recordPageView` di `marketing-actions.ts` | Tabel `marketing_page_views` RLS INSERT anon aktif | Analisis Statis | Policy SELECT terbuka untuk umum (`roles: ['public']`). |

---

## 5. EVALUASI KEAMANAN ROW LEVEL SECURITY (RLS) & STORAGE

### 5.1 Analisis Kebijakan RLS Tabel Marketing
Dari 183 kebijakan RLS yang diperiksa pada snapshot database:

1. **`payment_accounts`**:
   - `Enable read access for all`: `SELECT` untuk `public` dengan `qual: true` (Sesuai untuk menampilkan rekening di checkout).
   - `Enable all access for authenticated users`: `ALL` untuk `authenticated` dengan `qual: true` dan `with_check: true` (**Celah Keamanan**: Memberikan izin INSERT/UPDATE/DELETE kepada seluruh pengguna yang login).
2. **`checkout_orders`**:
   - `orders_user_read_own`: `SELECT` untuk `public` dengan `user_id = auth.uid()` (Sesuai).
   - `orders_admin_all`: `ALL` untuk `public` jika `users.role = 'admin'` (Sesuai).
   - `orders_user_insert`: `INSERT` untuk `public` dengan `user_id = auth.uid() AND status = 'pending' AND confirmed_by IS NULL` (Sesuai).
   - `orders_user_update_pending`: `UPDATE` untuk `public` jika `user_id = auth.uid() AND status = 'pending'` (Pengguna dapat memperbarui baris pending miliknya).
3. **`video_access`**:
   - `Users can read own video access`: `SELECT` untuk `authenticated` dengan `auth.uid() = user_id` (Sesuai).
   - Tidak ada kebijakan `INSERT`, `UPDATE`, atau `DELETE` untuk peran `authenticated`. Mutasi dari klien biasa akan ditolak oleh RLS, sehingga memerlukan klien `service_role`.
4. **`marketing_leads`**:
   - `public_insert_marketing_leads`: `INSERT` untuk `anon` dan `authenticated` dengan `with_check: true` (Sesuai).
   - `admin_full_access_marketing_leads`: `ALL` untuk `authenticated` jika `users.role = 'admin'` (Sesuai).
5. **`marketing_page_views`**:
   - `Allow anon insert page views`: `INSERT` untuk `public` (Sesuai untuk analitik).
   - `Allow admin to select page views`: `SELECT` untuk `public` dengan `qual: true` (Nama policy mencantumkan admin, namun peran adalah `public`).
6. **`certificates` & `portfolios`**:
   - Kebijakan SELECT hanya diberikan kepada `authenticated` dengan evaluasi `app_is_lms_member()`. Tidak ada kebijakan SELECT untuk peran `anon`. RLS berfungsi memfilter baris (*row filtering*), bukan kolom (*column filtering*).

### 5.2 Analisis Kebijakan Objek Supabase Storage
Berdasarkan berkas ekspor 8 storage buckets:

1. **`payment-proofs`** (Private, 5.242.880 byte, MIME `image/png, image/jpeg, application/pdf`):
   - Policy: `Allow authenticated uploads` (`INSERT` bucket `payment-proofs`).
   - Policy: `Allow authenticated view` (`SELECT` bucket `payment-proofs`).
   - Kebijakan SELECT mengizinkan seluruh pengguna terautentikasi membaca objek tanpa memeriksa kesesuaian folder pengguna (`auth.uid()`).
2. **`certificate-templates`** (Public):
   - Tidak ditemukan kebijakan RLS pada tabel `storage.objects` untuk bucket `certificate-templates` pada ekspor snapshot.
3. **`certificates`** (Public):
   - Policy: `Allow public read from certificates` (`SELECT` untuk `anon`).
   - Policy: `Allow authenticated upload/update/delete to certificates`.
4. **`portfolio-assets`** (Public):
   - Policy: `Allow public read from portfolio-assets` (`SELECT` untuk `anon`).
   - Policy: `Allow authenticated upload/update/delete`.

---

## 6. KETERBATASAN EKSPOR DATABASE & DAFTAR FUNGSI YANG PERLU DIPERIKSA

Karena ekspor CSV hanya memuat tanda tangan (*signatures*), izin eksekusi (*ACL*), dan *search_path* tanpa menyertakan kode PL/pgSQL (*function bodies*), evaluasi logika runtime database bergantung pada asumsi kode repositori.

Berikut adalah **daftar 14 fungsi database** dan aspek yang perlu dikonfirmasi langsung pada database aktif:

1. **`confirm_checkout_order(uuid, uuid, text, timestamptz) -> uuid`**:
   - *Perlu Diverifikasi*: Apakah terdapat validasi peran admin (`IF NOT public.app_is_admin()`) di awal badan fungsi aktif?
2. **`sync_curriculum_lms_and_marketing(uuid, text) -> jsonb`**:
   - *Perlu Diverifikasi*: Apakah badan fungsi aktif memvalidasi peran admin sebelum memutasi data kurikulum?
3. **`guard_users_role() -> trigger`**:
   - *Perlu Diverifikasi*: Bagaimana aturan penolakan perubahan kolom `role` pada tabel `users`?
4. **`ensure_marketing_profile() -> text`**:
   - *Perlu Diverifikasi*: Bagaimana penanganan nilai `source` dan konflik email pada tabel `marketing_leads`?
5. **`handle_marketing_signup() -> trigger`**:
   - *Perlu Diverifikasi*: Apakah fungsi ini aktif bersamaan dengan `handle_new_user()` pada trigger `auth.users`?
6. **`handle_new_user() -> trigger`**:
   - *Perlu Diverifikasi*: Apakah fungsi menetapkan role default atau membiarkannya `NULL` untuk pendaftar web marketing?
7. **`app_my_role() -> user_role`**:
   - *Perlu Diverifikasi*: Apakah fungsi mengembalikan `NULL` dengan aman bagi pengguna tanpa entri profil?
8. **`app_is_admin() -> boolean`**:
   - *Perlu Diverifikasi*: Memastikan perbandingan role strictly mengacu pada `'admin'::user_role`.
9. **`app_is_lms_member() -> boolean`**:
   - *Perlu Diverifikasi*: Kriteria yang digunakan untuk menentukan status member LMS.
10. **`get_user_role(uuid) -> text`**:
    - *Perlu Diverifikasi*: Mengapa fungsi berstatus `SECURITY DEFINER` dengan izin eksekusi untuk peran `anon`?
11. **`generate_certificate_number(varchar, integer) -> varchar`**:
    - *Perlu Diverifikasi*: Logika penomoran dan penanganan konkurensi nomor urut.
12. **`sync_program_session_to_marketing() -> trigger`**:
    - *Perlu Diverifikasi*: Pemetaan kolom sesi program ke kurikulum marketing pada trigger update.
13. **`update_updated_at_column() -> trigger`**:
    - *Perlu Diverifikasi*: Pembaruan timestamp standar pada tabel terkait.
14. **`update_marketing_leads_updated_at() -> trigger`**:
    - *Perlu Diverifikasi*: Pembaruan timestamp standar pada tabel `marketing_leads`.

---

## 7. MATRIKS PREDIKSI RISIKO & HIPOTESIS PENGUJIAN (TEST MATRIX)

Rangkaian skenario pengujian yang direkomendasikan untuk dievaluasi di lingkungan uji/staging (*label: Prediksi Risiko & Hipotesis Skenario Uji*):

| Kategori Skenario | Hipotesis Pengujian | Prasyarat Skenario | Prediksi Risiko Saat Ini | Target Perilaku yang Diharapkan |
|---|---|---|---|---|
| **Otorisasi Server Action** | Pemanggilan `updateOrderStatus(orderId, 'paid')` dari sesi non-admin. | Request HTTP POST ke Server Action ID terkait dari sesi anonim/siswa. | Status pesanan berisiko terupdate menjadi paid dan akses video terbuat tanpa verifikasi admin. | Permintaan ditolak dengan error otorisasi peran admin sebelum admin client diinisialisasi. |
| **Otorisasi Server Action** | Pemanggilan `grantVideoAccess` tanpa peran admin. | Request HTTP POST ke Server Action ID terkait. | Hak akses video berisiko tersimpan ke tabel `video_access`. | Permintaan ditolak dengan error otorisasi peran admin. |
| **Privasi Pengguna** | Pemanggilan `getAuthUsersList()`. | Request HTTP POST ke Server Action ID terkait dari sesi publik/non-admin. | Data 1.000 pengguna auth berisiko terkirim ke klien. | Permintaan ditolak dengan error otorisasi sebelum pemanggilan API auth admin. |
| **RLS Rekening Pembayaran** | Mutasi langsung ke tabel `payment_accounts` via Supabase client. | Sesi login pengguna biasa (bukan admin). | Baris rekening berisiko dapat diubah atau dihapus oleh pengguna biasa karena policy `ALL` terbuka. | Permintaan ditolak oleh RLS policy dengan error izin database. |
| **RLS Storage Bukti Bayar** | Pengunduhan berkas bukti bayar pengguna lain dari bucket `payment-proofs`. | Sesi login pengguna biasa dengan path berkas milik pengguna lain. | Berkas bukti bayar pengguna lain berisiko dapat diunduh karena policy SELECT tidak membatasi folder pengguna. | Akses ditolak oleh RLS storage policy. |
| **Otorisasi Database RPC** | Eksekusi RPC `sync_curriculum_lms_and_marketing`. | Pemanggilan via Supabase client publik/anonim. | Jika badan fungsi di DB tidak memverifikasi admin, kurikulum berisiko termutasi oleh pengguna anonim. | Izin eksekusi dicabut untuk peran anonim/publik, dan badan fungsi memverifikasi peran admin. |
| **Open-Redirect Middleware** | Navigasi ke halaman auth dengan parameter redirect eksternal. | Pengguna terautentikasi mengakses halaman auth (`user && isAuthPage`) dengan `next=//example.org`. | Browser dialihkan ke domain eksternal `https://example.org`. | Parameter `next` dinormalisasi hanya menerima path internal aman. |
| **Open-Redirect Callback** | Akses callback OAuth dengan parameter redirect format backslash. | Pengguna menyelesaikan proses sign-in dengan parameter `next=/\\example.org`. | Browser dialihkan ke domain eksternal `https://example.org`. | Karakter backslash ditolak atau dinormalisasi ke path default internal (`/`). |
| **Kompatibilitas Skema** | Konfirmasi pesanan paket `complete` (Bootcamp) untuk user baru. | Admin mengonfirmasi pesanan melalui antarmuka admin orders. | Mutasi `enrollments` menerima objek error karena kolom `tier` tidak ada pada skema snapshot, menimbulkan risiko status parsial. | Kolom `tier` dimigrasikan ke tabel `enrollments` dan data tersimpan konsisten. |
| **Verifikasi Sertifikat** | Pengecekan sertifikat valid oleh pengunjung anonim di `/verify/[certId]`. | Pengunjung anonim memasukkan kode sertifikat nyata yang tersimpan di DB. | Query Supabase ditolak RLS, beralih ke mock fallback atau `not_found`. | Sertifikat nyata terverifikasi publik melalui mekanisme pembacaan aman. |
| **Portofolio Siswa** | Kunjungan profil siswa di `/portfolio/[username]`. | Pengunjung anonim membuka profil siswa yang memiliki `portfolio_status = true`. | Query pengguna ditolak RLS, beralih ke mock fallback `"rina-wijaya"` atau 404. | Data portofolio publik yang diizinkan siswa dapat ditampilkan kepada pengunjung. |
| **Isolasi Program Video** | Siswa program A membuka rute `/kelas/[programId_B]`. | Siswa memiliki enrollment aktif di program A, namun tidak memiliki hak di program B. | Siswa diizinkan membuka pemutar video program B karena pengecekan enrollment tidak mencocokkan program. | Akses ditolak dan dialihkan kembali ke `/pembeli/kelas-saya`. |
| **Gating Tier Kurikulum** | Siswa tier Junior memutar materi bertier `expert`/`bootcamp`. | Siswa tier Junior membuka pemutar video kelas. | Seluruh materi kurikulum dapat diputar tanpa pembatasan tier pada daftar episode. | Video tingkat lanjutan terkunci sesuai tier akses yang dimiliki siswa. |

---

## 8. REKOMENDASI SOLUSI & ARAHAN ARSITEKTUR

*(Bagian ini berisi rekomendasi teknis untuk dipertimbangkan pada sesi implementasi berizin).*

### 8.1 Pengamanan Server Actions & Rute Data
1. **Pemeriksaan Peran Terpusat pada Server Actions**:
   Setiap Server Action yang melakukan operasi administratif wajib memverifikasi sesi dan peran admin sebelum menjalankan logika bisnis atau menginisialisasi klien elevated (`createAdminClient`). Pengecekan peran harus dilakukan terlepas dari apakah fungsi dipanggil sebagai Server Action maupun rute API.
2. **Proteksi Akses Data Pengguna**:
   Fungsi pembacaan daftar pengguna auth (`getAuthUsersList`) wajib diproteksi dengan verifikasi peran admin yang ketat, dan data kembalian dibatasi hanya pada atribut yang dibutuhkan tampilan antarmuka.
3. **Validasi Kepemilikan Unduhan Bukti Bayar**:
   Pada `getPaymentProofUrl`, periksa apakah pengguna yang meminta adalah pemilik pesanan terkait (`order.user_id === user.id`) atau memiliki peran `admin` sebelum menghasilkan signed URL.

### 8.2 Pengetatan Kebijakan RLS & Storage
1. **Pengetatan RLS `payment_accounts`**:
   - Cabut kebijakan `ALL` untuk peran `authenticated`.
   - Batasi operasi INSERT, UPDATE, dan DELETE hanya untuk pengguna dengan peran admin terverifikasi (misal: menggunakan fungsi helper `public.app_is_admin()`).
2. **Pengetatan RLS `marketing_page_views`**:
   - Batasi kebijakan SELECT analitik kunjungan hanya untuk admin.
3. **Pengetatan RLS Storage `payment-proofs`**:
   - Batasi kebijakan SELECT pada `storage.objects` agar hanya dapat membaca berkas di mana folder objek cocok dengan User ID pengguna (`(storage.foldername(name))[1] = auth.uid()::text`) atau pengguna memiliki peran admin.
4. **Mekanisme Verifikasi Sertifikat & Portofolio Publik yang Aman**:
   - Jangan membuka kebijakan SELECT publik luas pada tabel `users`, `certificates`, atau `enrollments` karena RLS hanya memfilter baris dan berisiko mengekspos kolom PII (email, telepon, nilai internal).
   - Buat **RPC aman (SECURITY DEFINER), database view terisolasi, atau endpoint server-side** yang hanya mengembalikan kolom minimal yang diperlukan untuk verifikasi publik (nama peserta, nama program, tanggal penerbitan, nomor sertifikat, status valid/revoked).
5. **Konfigurasi Fungsi & RPC Database**:
   - Cabut hak eksekusi `sync_curriculum_lms_and_marketing` dari peran `anon` dan `public`.
   - Hindari penetapan `SET search_path = public` yang longgar; gunakan jalur pencarian tepercaya atau kosong (`SET search_path = ''`) dengan penyebutan skema secara eksplisit pada setiap objek (`public.tabel`) untuk memitigasi risiko manipulasi jalur pencarian.
   - Pastikan badan fungsi memvalidasi hak admin di baris awal.

### 8.3 Penyelarasan Skema Database Snapshot
1. **Sinkronisasi Kolom `tier` pada `enrollments`**:
   Jika arsitektur multi-tier mengandalkan kolom `tier` pada tabel `enrollments`, jalankan migrasi yang teruji untuk menambahkan kolom tersebut pada instance database target guna mencegah kegagalan mutasi saat konfirmasi pesanan.
2. **Pembersihan Referensi Role Enum**:
   Hapus seluruh pengecekan kode yang merujuk pada `'superadmin'` atau `'super_admin'` pada middleware, utilitas auth, dan Server Actions. Selaraskan seluruh referensi hanya pada nilai enum resmi: `'admin'`, `'mentor'`, `'siswa'`.

### 8.4 Pengerasan Middleware & Sanitasi Pengalihan
1. **Sanitasi Path Pengalihan (*Safe Local Redirect*)**:
   Perbarui validasi parameter `next` agar menolak URL eksternal, format protokol relatif (`//`), dan karakter backslash (`\`), sehingga pengalihan selalu mengarah ke path internal aplikasi.
2. **Normalisasi Path terhadap Awalan Locale**:
   Pada `src/utils/supabase/middleware.ts`, lepaskan awalan bahasa (`/en`, dll.) sebelum mencocokkan rute pada variabel `isBuyerRoute` dan `isAuthPage`.
3. **Pengecualian Rute Non-Marketing**:
   Tambahkan `!pathname.startsWith('/update-password')` pada evaluasi `isMarketing` di `src/middleware.ts`.

### 8.5 Isolasi Akses Video & Hak Akses Konten
1. **Validasi Kesesuaian Program pada Pemutar Video**:
   Pada `src/app/[locale]/(marketing)/kelas/[programId]/page.tsx`, pastikan verifikasi enrollment memeriksa kesesuaian antara `batch.program_id` dengan program yang sedang dibuka.
2. **Pemeriksaan Tier Akses pada Komponen Pemutar**:
   Pada `ClientPage.tsx`, cocokkan properti `access_tiers` pada materi kurikulum dengan tier akses pengguna (`purchasedTier`). Tampilkan status terkunci jika tingkatan materi melampaui paket yang dimiliki pengguna.

---

## 9. KESIMPULAN

Subsistem Web Marketing E17 Course memiliki antarmuka yang modern, struktur katalog yang terstruktur, dan komponen alur checkout yang lengkap. Berkas ekspor snapshot skema juga mengonfirmasi bahwa 8 storage buckets terdaftar pada katalog Supabase Storage dan view CRM leads tersedia di skema database.

Namun demikian, sistem saat ini **belum siap untuk tahap produksi (*production ready*)** karena teridentifikasinya beberapa kelemahan arsitektur dan keamanan:
1. Ketiadaan guard otorisasi peran admin pada Server Actions mutasi pesanan (`updateOrderStatus`, `grantVideoAccess`);
2. Eksposur data pribadi pengguna auth pada Server Action `getAuthUsersList`;
3. Kebijakan RLS tabel rekening pembayaran (`payment_accounts`) yang terbuka untuk seluruh pengguna terotentikasi;
4. Ketidaksesuaian skema snapshot pada kolom `enrollments.tier` yang berisiko menimbulkan kegagalan mutasi saat konfirmasi pesanan;
5. Hambatan akses RLS pada verifikasi sertifikat publik dan portofolio siswa bagi pengunjung anonim;
6. Gating hak akses pemutar video yang belum mengisolasi program dan tier kurikulum secara ketat.

Langkah perbaikan yang direkomendasikan adalah memperkuat otorisasi Server Actions, memperketat RLS rekening dan storage bukti bayar, menyelaraskan skema kolom `tier`, serta menyediakan endpoint verifikasi publik minimal sebelum platform diluncurkan secara komersial.
