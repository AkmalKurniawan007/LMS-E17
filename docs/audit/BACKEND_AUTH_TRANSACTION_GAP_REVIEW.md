# Audit Komprehensif Arsitektur Keamanan Backend: Otorisasi, Transaksi Pembayaran, Pendaftaran, dan Impor Massal

**Dokumen Referensi:** `docs/audit/BACKEND_AUTH_TRANSACTION_GAP_REVIEW.md`  
**Tanggal Audit:** 30 Oktober 2026  
**Status Evaluasi:** TAHAP AUDIT KODE SUMBER SAJA (*SOURCE-ONLY INSPECTION*) — BELUM ENGINE-VALIDATED / NOT DEPLOYED  
**Pelaksana Audit:** Agen Subauditor 2 (`coder`, model `nine-router/pi`, sesi terpisah)  
**Tinjauan & Koordinasi:** OpenAI (Koordinator Utama) meninjau dan mengevaluasi temuan secara independen  
**Batasan Lingkungan:** OFFLINE / STRICT LOCAL (Tanpa eksekusi pengujian, tanpa koneksi basis data aktif, tanpa eksekusi SQL/psql, tanpa panggilan jaringan/REST API/Supabase Auth, tanpa pembacaan berkas rahasia `.env` atau `audit_logs.json`)

---

## 1. Ringkasan Eksekutif "Sudah / Belum" (Executive Summary)

Pemeriksaan kode sumber terkini menunjukkan bahwa repositori **SUDAH** mengadopsi sejumlah perbaikan keamanan penting yang terisolasi secara lokal, meliputi: verifikasi sesi pengguna berbasis panggilan otoritatif `auth.getUser()` (bukan sekadar pembacaan token lokal `getSession()`); pencabutan pesanan presisi berbasis `checkout_order_id` tanpa *over-revocation fallback* liar (patch P13-A1); pembatasan promosi peran siswa kondisional pada baris `users.role IS NULL` guna melindungi akun staf konkuren (patch C2d dan `auth.server.ts`); validasi tanda terima atomic pada fungsi draf `set_enrollment_tier` (fase DB-A6); proteksi *in-flight lock* per-pengguna serta larangan *repurchase* dan *downgrade* katalog pada pembuatan pesanan (patch Item 12); dan sanitasi ketat penandatanganan URL bukti transfer (`getPaymentProofUrl`). Namun, sistem **BELUM** mencapai konsistensi dan integritas backend yang utuh karena sejumlah celah fundamental masih terbuka di kode sumber aktif: batas transaksi atomik global belum menyelimuti alur persetujuan pesanan (RPC database `confirm_checkout_order` dijalankan terpisah sebelum mutasi status `'paid'`, peran, dan video yang dieksekusi tanpa validasi tanda terima error/baris); tipe tier kanonikal `'bootcamp'` masih ditolak secara keliru oleh *wrapper* pesanan; otorisasi halaman video marketing `/kelas/[programId]` mengalami *bypass* lintas-program karena kueri `enrollments` tidak memfilter `program_id`; penugasan mentor pada komponen peramban masih melakukan DML langsung (`.delete()` dan `.insert()`) ke tabel `batch_mentors` tanpa melewati Server Action atau pencatatan audit; proses impor massal CSV sama sekali tidak memprovisi `video_access`; terjadi ketidaksinkronan namespace ID program (LMS UUID vs Marketing UUID) pada tabel `video_access`; dan seluruh pembuatan akun staf maupun siswa masih menggunakan kata sandi bawaan yang terpatri (*hardcoded default password*) tanpa kewajiban reset awal.

---

## 2. Cakupan & Berkas yang Diinspeksi (Scope & Inspected Files)

Audit ini dilakukan secara murni melalui inspeksi statis kode sumber TypeScript/SQL dan dokumentasi arsitektur lokal. Tidak ada pengujian unit, skrip eksekusi, atau perintah yang menjalankan *runtime* aplikasi.

### Berkas Sumber yang Diperiksa:
1. **Otorisasi Sesi, Autentikasi & Middleware:**
   - `src/middleware.ts` (Routing middleware, i18n forwarding)
   - `src/utils/supabase/middleware.ts` (Validasi sesi, idle session timeout 12 jam, proteksi dashboard, redirect auth)
   - `src/lib/auth.server.ts` (Helper server-only: `getAuthenticatedUserWithRole`, `isAdminRole`, `syncUserRoleIfEnrolled`)
   - `src/utils/marketing-auth.ts` (Helper sesi pemasaran: `getMarketingSession`, `checkProgramAccess`)
   - `src/utils/marketing-admin-auth.ts` (Pengecekan otoritas admin: `verifyMarketingAdmin`, `requireMarketingAdmin`)
   - `src/app/(auth)/login/actions.ts` (Server Action login email/password)
   - `src/app/(auth)/forgot-password/actions.ts` (Server Action reset password)
   - `src/app/(auth)/update-password/actions.ts` (Server Action pertukaran token dan pembaruan password)
   - `src/app/auth/callback/route.ts` (OAuth & email confirmation exchange handler)
   - `src/app/[locale]/(marketing)/pembeli/login/page.tsx` (Client component login pembeli via Supabase SSR & Google OAuth)
   - `src/app/[locale]/(marketing)/pembeli/register/page.tsx` (Client component registrasi pembeli)
2. **Sistem Pembayaran, Checkout, Rekening & Akses Video:**
   - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` (Server Actions pesanan: `createCheckoutOrder`, `cancelCheckoutOrder`, `confirmCheckoutOrder`, `updateOrderStatus`, `uploadPaymentProof`, `getPaymentProofUrl`, `grantVideoAccess`, `revokeVideoAccess`, `createPaymentAccount`, dll.)
   - `src/app/[locale]/(marketing)/checkout/page.tsx` (Antarmuka checkout pembeli)
   - `src/app/[locale]/(marketing)/pembeli/payment/[orderId]/page.tsx` (Antarmuka pembayaran dan unggah bukti)
   - `src/app/[locale]/(marketing)/kelas/[programId]/page.tsx` (Server Component evaluasi hak akses materi/video kelas)
3. **Pendaftaran Manual, Impor Massal & Penugasan Mentor:**
   - `src/app/(lms)/(dashboard)/admin/students/actions.ts` (Pendaftaran manual: `addManualStudent`, `resendActivationEmail`)
   - `src/app/(lms)/(dashboard)/admin/students/import/actions.ts` (Impor CSV: `processBulkImport`, `getActiveBatches`)
   - `src/app/(lms)/(dashboard)/admin/mentors/actions.ts` (Manajemen mentor: `createMentorAccount`, `assignBatchesToMentor`, `removeMentor`)
   - `src/app/(lms)/(dashboard)/admin/users/actions.ts` (Manajemen staf: `createInternalUser`, `updateUserRole`, `revokeUserAccess`, duplikasi `assignBatchesToMentor`)
   - `src/app/(lms)/(dashboard)/admin/marketing/leads/users-actions.ts` (`getAuthUsersList`)
4. **Hierarki Tier & Manipulasi Angkatan (Batches):**
   - `src/lib/access-tier.ts` (Konfigurasi murni kapabilitas: `TIER_RANK`, `TIER_MATRIX`, `ENROLLMENT_TIERS`, `getVideoTier`, `requiresEnrollment`)
   - `src/lib/access-tier.server.ts` (`requireCapability` Server Guard)
   - `src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts` (`updateStudentTier` pembungkus RPC `set_enrollment_tier`)
   - `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx` (Antarmuka kelola batch & interaksi DML langsung peramban)
   - `src/app/(lms)/(dashboard)/admin/batches/create/page.tsx` (Antarmuka buat batch & interaksi DML langsung peramban)
5. **Skema & Laporan Audit Historis (Sebagai Latar Belakang):**
   - `docs/staging/01_public_schema_baseline.sql` (Skema awal basis data staging)
   - `supabase/migrations/20261019000003_signup_role_and_crm_security.sql` (`guard_users_role`, `ensure_marketing_profile`)
   - `supabase/migrations/20261019000005_enrollment_mutation_security.sql` & `...000006_explicit_enrollment_tier.sql` (Draf DB-A6)
   - `supabase/migrations/20261019000007_batch_mentor_mutation_security.sql` (Draf pengamanan batch mentor)
   - `docs/audit/PROVISIONING_PARTIAL_FAILURE_ANALYSIS.md`
   - `docs/audit/ORDER_REVOCATION_PROVENANCE_SECURITY.md`
   - `docs/audit/BULK_IMPORT_ROLE_RECEIPT_SECURITY.md`
   - `docs/audit/CHECKOUT_PRICING_DUPLICATE_UPGRADE_SECURITY.md`
   - `docs/audit/ENROLLMENT_TIER_SOURCE_HARDENING_DB_A6.md`
   - Panduan resmi Next.js: `node_modules/next/dist/docs/01-app/02-guides/data-security.md`

---

## 3. Matriks Titik Masuk & Alur Transaksi (Entrypoint / Flow Matrix)

| Titik Masuk (*Entrypoint*) | Berkas & Baris | Otoritas Pengecekan (*Auth Check*) | Mekanisme Transaksi Basis Data | Klien yang Digunakan (*Client Type*) | Status Keamanan Batas (*Boundary Status*) |
|---|---|---|---|---|---|
| `confirmCheckoutOrder` | `actions.ts:711` | `verifyMarketingAdmin` (Session) | Multi-step: RPC commit internal, lalu DML terpisah | Campuran: Session + `createAdminClient` | **RAWAN KEGAGALAN PARSIAL** (RPC selesai sebelum mutasi status `paid`/video/role) |
| `createCheckoutOrder` | `actions.ts:244` | `auth.getUser()` (Session) | Kueri session bertahap, lalu `insert` via admin | Campuran: Session client + in-flight mutex + Admin DML | **LOCK IN-PROCESS** (Tidak aman untuk multi-instance), tier `'bootcamp'` ditolak |
| `updateOrderStatus` | `actions.ts:549` | `verifyMarketingAdmin` (Session) | Update serial: `video_access` -> `enrollments` -> `checkout_orders` | `createAdminClient` (Elevated) | **TERBATAS P13-A1**: Revokasi enrollment presisi, namun revokasi video menimpa tier sebelumnya |
| `cancelCheckoutOrder` | `actions.ts:164` | `auth.getUser()` + `isOwner`/`isAdmin` | Atomic guarded UPDATE `eq('status', 'pending')` | Session (baca) + `createAdminClient` (tulis) | **AMAN TERKONTROL** |
| `uploadPaymentProof` | `actions.ts:1249`| `auth.getUser()` + Kepemilikan pesanan | Storage upload + guarded UPDATE `status in ('pending', 'rejected')` | Session (storage) + Admin (order update) | **AMAN TERKONTROL** |
| `getPaymentProofUrl` | `actions.ts:1369`| `auth.getUser()` + `isAdmin`/`isOwner` | Strict path canonicalization + signed URL generation | Session (verifikasi) + Admin (signed URL) | **TERPROTEKSI KETAT** |
| `addManualStudent` | `students/actions.ts:7` | `verifyMarketingAdmin` (Session) | Multi-step REST: `createUser` -> batch -> `enrollments` -> `users` -> `video_access` | `createAdminClient` menyeluruh | **NON-TRANSAKSIONAL** (Akun auth tergantung jika insert enrollment gagal; error video diabaikan) |
| `processBulkImport` | `import/actions.ts:15` | `verifyMarketingAdmin` (Session) | Job queue status + loop pendaftaran serial dengan tanda terima C2d | `createAdminClient` menyeluruh | **TERKONTROL C2d**, namun sama sekali tidak memprovisi `video_access` |
| `assignBatchesToMentor` (Mentors) | `mentors/actions.ts:61` | `verifyMarketingAdmin` (Session) | Non-transaksional: DELETE penugasan lama lalu INSERT penugasan baru | `createAdminClient` menyeluruh | **NON-ATOMIC**: Mentor kehilangan batch jika insert gagal; tidak memvalidasi role mentor |
| `assignBatchesToMentor` (Users) | `users/actions.ts:167` | `verifyMarketingAdmin` (Session) | Duplikasi fungsi identik di atas | `createAdminClient` menyeluruh | **REDUNDAN & BERISIKO DIVERGEN** |
| Halaman Detail Materi Kelas | `kelas/[programId]/page.tsx:15` | Sesi terautentikasi / `auth.getUser()` | Kueri session: `video_access` -> `checkout_orders` -> `enrollments` | Session client (`createClient`) | **AUTHORIZATION BYPASS**: Pendaftaran batch kelas A membuka akses materi kelas B |
| Penugasan Mentor di UI Batch | `admin/batches/[batchId]/page.tsx:159` | Komponen peramban (*Client Component*) | DML langsung peramban: `.delete()` lalu `.insert()` pada `batch_mentors` | Browser Client (`createBrowserClient`) | **BYPASS DAL / SERVER ACTION**: Tidak ada audit log, rawan RLS usang |
| Pembuatan Batch Baru di UI | `admin/batches/create/page.tsx:85` | Komponen peramban (*Client Component*) | DML langsung peramban: `.insert()` pada `batches` dan `batch_mentors` | Browser Client (`createBrowserClient`) | **BYPASS DAL / SERVER ACTION**: Tidak ada audit log, kegagalan berantai di peramban |
| `updateStudentTier` | `batches/tier-actions.ts:7` | `verifyMarketingAdmin` (Session) | RPC `set_enrollment_tier` transaksional berperingkat | Session Client memanggil RPC SQL | **TERSTANDARISASI DB-A6** (Menunggu validasi live engine) |

---

## 4. Temuan Prioritas Kode Sumber (Prioritized Findings)

### AT-01: Mutasi Multi-API Pasca-RPC pada `confirmCheckoutOrder` Tanpa Batas Transaksi Global & Pemeriksaan Tanda Terima
- **Prioritas:** Kritis (*Critical*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:711–821` (khususnya baris 758–795)
- **Fungsi Terkait:** `confirmCheckoutOrder`
- **Mitigasi Eksisting Positif:** Fungsi SQL `confirm_checkout_order` yang dipanggil pada baris 741 telah memuat `app_is_admin()` guard dan `FOR UPDATE` lock pada baris `checkout_orders`. Validasi format `targetStatus` dilakukan di awal.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  1. Admin mengonfirmasi pesanan dengan `targetStatus = 'paid'`. RPC `confirm_checkout_order` berhasil dieksekusi dan di-*commit* di PostgreSQL (pesanan berubah ke status `'confirmed'`).
  2. Lapisan aplikasi melanjutkan ke baris 758 untuk mengubah status menjadi `'paid'`:
     ```typescript
     if (targetStatus === 'paid') {
       const adminClient = await createAdminClient()
       await adminClient
         .from('checkout_orders')
         .update({ status: 'paid', updated_at: new Date().toISOString() })
         .eq('id', orderId)
     }
     ```
     Kode tidak menangkap amplop kembalian `{ error }` dan tidak memvalidasi jumlah baris yang terpengaruh (*zero affected rows*). Jika kueri ini gagal (misal *network transport timeout* atau *deadlock*), status di database tetap `'confirmed'`, bukan `'paid'`.
  3. Pada baris 773, pembaruan peran pengguna dieksekusi menggunakan klien sesi `supabase` (bukan adminClient) tanpa penanganan error:
     ```typescript
     if (requiresEnrollment(fullOrderData.tier_type) && fullOrderData.user_id) {
       await supabase.from('users').update({ role: 'siswa' }).eq('id', fullOrderData.user_id).is('role', null)
     }
     ```
     Jika RLS pengguna memblokir atau koneksi putus, pengguna tidak mendapatkan peran `'siswa'`.
  4. Pada baris 781, pemanggilan `grantVideoAccess` dieksekusi secara terpisah. Jika `grantVideoAccess` melempar eksepsi (*throw*), proses terhenti, tetapi pesanan telah terlanjur di-*commit* di basis data tanpa hak akses video yang tersinkronisasi.
- **Usulan Perbaikan Terbatas:** Satukan seluruh efek samping konfirmasi pembayaran (perubahan status ke `paid`, provisi hak video, dan promosi peran) ke dalam fungsi RPC basis data `confirm_checkout_order` transaksional tunggal, atau bungkus pemanggilan multi-API dengan kompensasi kegagalan (*rollback orchestration*) fail-closed yang memverifikasi tanda terima hasil setiap langkah.
- **Verifikasi Independen yang Diperlukan:** Uji perilaku saat mutasi status `paid` atau `grantVideoAccess` disimulasikan melempar error setelah RPC selesai.

---

### AT-02: Pengecualian Tier Kanonikal Valid `'bootcamp'` pada Wrapper Pembuatan & Konfirmasi Pesanan
- **Prioritas:** Tinggi (*High*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:273` dan baris `735`
- **Fungsi Terkait:** `createCheckoutOrder` & `confirmCheckoutOrder`
- **Mitigasi Eksisting Positif:** Berkas fondasi `src/lib/access-tier.ts:8, 12` mendefinisikan `Tier = 'junior' | 'expert' | 'complete' | 'bootcamp'` dan `ENROLLMENT_TIERS` mencakup `'bootcamp'`. Skema database (`000006`) dan hierarki `TIER_RANK` (`bootcamp: 4`) mendukung tier ini.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  1. Pada `createCheckoutOrder` baris 273:
     ```typescript
     if (!['junior', 'expert', 'complete'].includes(order.tierType)) {
       return { success: false, error: 'Data pesanan tidak valid.' }
     }
     ```
  2. Pada `confirmCheckoutOrder` baris 735:
     ```typescript
     const validTiers: Tier[] = ['junior', 'expert', 'complete']
     if (!orderData.tier_type || !validTiers.includes(orderData.tier_type as Tier)) {
       return { success: false, error: 'Tipe tier tidak valid.' }
     }
     ```
  3. Jika katalog program atau pesanan manual menggunakan tier `'bootcamp'` (yang sah menurut sistem LMS dan model data SQL), pembuatan pesanan dan konfirmasi pesanan langsung digagalkan oleh *guard* aplikasi dengan pesan error `'Data pesanan tidak valid'` atau `'Tipe tier tidak valid'`.
- **Usulan Perbaikan Terbatas:** Gunakan konstanta terpusat dari `src/lib/access-tier.ts` (`isEnrollmentTier(tier)` atau daftar tier resmi lengkap) daripada mendefinisikan *array literal hardcoded* lokal yang mengecualikan `'bootcamp'`.
- **Verifikasi Independen yang Diperlukan:** Uji pembuatan dan konfirmasi pesanan dengan payload `tier_type: 'bootcamp'`.

---

### AT-03: Kebocoran Otorisasi Lintas Program pada Halaman Materi Video (`/kelas/[programId]`)
- **Prioritas:** Tinggi (*High*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/[locale]/(marketing)/kelas/[programId]/page.tsx:38–44`
- **Fungsi Terkait:** Halaman Server Component `ClassDetailPage`
- **Mitigasi Eksisting Positif:** Helper `src/utils/marketing-auth.ts:233–257` (`checkProgramAccess`) memiliki logika relasi batch yang benar (`batch.program_id === program.lms_program_id`), dan verifikasi peran staf (`admin`/`mentor`) bekerja sebagaimana mestinya.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Pada baris 38–44, halaman melakukan pemeriksaan pendaftaran aktif sebagai berikut:
  ```typescript
  // 3. Cek apakah ada enrollment aktif (LMS batch)
  const { data: en } = await supabase
    .from("enrollments")
    .select("id")
    .eq("user_id", user.id)
    .eq("status", "aktif")
    .limit(1);

  const hasAccess = (!isExpired && (!!va || !!co)) || (en && en.length > 0);
  ```
  Kueri tersebut sama sekali **TIDAK memfilter berdasarkan `program_id`**. Siswa yang memiliki satu pendaftaran aktif di kelas apapun (misalnya Program A) otomatis mengevaluasi `en.length > 0` menjadi `true`. Ketika siswa tersebut membuka URL materi video Program B (`/kelas/[program-b-uuid]`), sistem memberikan akses ke seluruh materi video Program B dengan hak akses `purchasedTier = "junior"`.
- **Usulan Perbaikan Terbatas:** Ganti pengecekan manual tidak tersaring ini dengan memanggil helper kanonikal `checkProgramAccess(user.id, { id: programId, lms_program_id: ... })` dari `src/utils/marketing-auth.ts`, atau gabungkan kueri relasi `batches(program_id)` pada pemeriksaan `enrollments`.
- **Verifikasi Independen yang Diperlukan:** Uji akses siswa yang hanya terdaftar di batch Program A saat mengakses `/kelas/[id-program-b]`.

---

### AT-04: Kerapuhan Kunci Konkurensi *In-Process Memory* pada `createCheckoutOrder`
- **Prioritas:** Tinggi (*High*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:242–254`
- **Fungsi Terkait:** `createCheckoutOrder`
- **Mitigasi Eksisting Positif:** Pencegahan duplikasi paralel dalam satu proses Node.js telah diimplementasikan dengan blok `try ... finally` yang menjamin pelepasan kunci, serta adanya pengecekan kueri pesanan `pending` sebelumnya pada baris 370–430.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Kunci konkurensi diimplementasikan sebagai objek in-memory:
  ```typescript
  const checkoutInFlightUsers = new Set<string>()
  ```
  Pada arsitektur hosting modern (Next.js di Vercel Serverless Functions, AWS Lambda, Kubernetes multi-pod, atau Node clustering):
  1. Dua permintaan checkout konkuren dari pembeli yang sama (misalnya klik ganda atau *scripting*) dilayani oleh dua instans serverless/kontainer yang berbeda.
  2. Karena memori modul Node tidak dibagikan antar-instans, kedua permintaan melewati pengecekan `checkoutInFlightUsers.has(user.id)` secara simultan.
  3. Jika kedua kueri pembacaan `pendingOrders` pada baris 370 berjalan sebelum salah satu menulis ke basis data, kedua instans akan melakukan `adminClient.from('checkout_orders').insert(...)`, menghasilkan dua pesanan berstatus `pending` ganda untuk pengguna dan program yang sama.
- **Usulan Perbaikan Terbatas:** Terapkan penguncian terdistribusi pada basis data (misalnya PostgreSQL Advisory Lock berbasis `hashtext(user_id)` dalam transaksi) atau tambahkan indeks unik parsial pada basis data: `CREATE UNIQUE INDEX idx_unique_active_pending_order ON checkout_orders (user_id, program_id) WHERE status = 'pending'`.
- **Verifikasi Independen yang Diperlukan:** Uji dua request konkuren dari thread/klien HTTP berbeda yang memukul instans proses terpisah.

---

### AT-05: Penulisan DML Langsung dari Peramban pada Komponen Batch Memotong DAL, Server Action, dan Jejak Audit
- **Prioritas:** Tinggi (*High*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx:159–160` dan `src/app/(lms)/(dashboard)/admin/batches/create/page.tsx:85`
- **Fungsi Terkait:** `handleSaveBatch` (`[batchId]/page.tsx`) dan `handleSubmit` (`create/page.tsx`)
- **Mitigasi Eksisting Positif:** Draf migrasi `20261019000007_batch_mentor_mutation_security.sql` telah merancang pengetatan RLS dan trigger guard. Antarmuka dijalankan di bawah rute `/admin` yang diproteksi sesi.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  1. Komponen peramban mengeksekusi DML langsung melalui klien Supabase publik (`createBrowserClient`):
     ```typescript
     // Pada [batchId]/page.tsx:159-160
     await supabase.from('batch_mentors').delete().eq('batch_id', batchId)
     await supabase.from('batch_mentors').insert({ batch_id: batchId, mentor_id: editForm.mentor_id })
     ```
  2. Operasi ini melanggar panduan resmi arsitektur Next.js (`node_modules/next/dist/docs/01-app/02-guides/data-security.md:275–335`) yang mewajibkan seluruh mutasi data dilakukan melalui Data Access Layer (DAL) atau Server Actions.
  3. Dampak Operasional:
     - Mutasi ini memotong pemanggilan `logAction` sehingga tidak tercatat di tabel `audit_logs`.
     - Pada skema basis data baseline (`01_public_schema_baseline.sql:3222`), policy `batch_mentors` mengizinkan setiap anggota LMS (`app_is_lms_member()`, termasuk siswa) untuk melakukan INSERT/DELETE jika migrasi 000007 belum dijalankan di basis data aktif.
- **Usulan Perbaikan Terbatas:** Pindahkan seluruh manipulasi penugasan mentor pada form batch ke Server Action terverifikasi (`assignBatchesToMentor` atau Server Action mutasi batch terpadu) dan hapus pemanggilan DML langsung dari peramban.
- **Verifikasi Independen yang Diperlukan:** Inspeksi network traffic peramban saat menyimpan batch untuk memastikan request menuju Server Action RPC, bukan REST DML langsung ke PostgREST endpoint `/rest/v1/batch_mentors`.

---

### AT-06: Ketiadaan Provisi `video_access` pada Alur Impor Massal Siswa (Bulk Import)
- **Prioritas:** Tinggi (*High*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/students/import/actions.ts:250–345` (dibandingkan dengan `src/app/(lms)/(dashboard)/admin/students/actions.ts:97–108`)
- **Fungsi Terkait:** `processBulkImport`
- **Mitigasi Eksisting Positif:** Impor massal telah dilengkapi verifikasi ketat tanda terima job C2b, tanda terima promosi role C2d, serta isolasi predikat `role IS NULL`.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  1. Pada pendaftaran manual admin (`addManualStudent`), sistem secara otomatis memberikan akses video:
     ```typescript
     // admin/students/actions.ts:97-108
     await supabaseAdmin.from('video_access').upsert({
       user_id: userId,
       program_id: batchData.program_id,
       tier: 'expert',
       is_active: true,
       notes: `Akses video pendaftaran manual admin (tier ${tier})`
     }, { onConflict: 'user_id,program_id' })
     ```
  2. Pada `processBulkImport`, loop pemrosesan siswa hanya membuat akun auth, menyisipkan `enrollments`, dan memperbarui `users.role`. **Sama sekali tidak ada penyisipan ke tabel `video_access`**.
  3. Dampak: Ratusan siswa yang diimpor via CSV berhasil terdaftar di batch kelas LMS, namun ketika mereka mengakses halaman video mandiri atau halaman portal video yang memeriksa keberadaan baris di tabel `video_access`, akses mereka ditolak atau dinyatakan tidak memiliki hak akses materi video.
- **Usulan Perbaikan Terbatas:** Tambahkan langkah provisi `video_access` yang terproyeksi dan berperingkat tanda terima di dalam loop `processBulkImport` (atau secara batch pasca-impor) dengan mengaitkan `program_id` dari batch yang bersangkutan.
- **Verifikasi Independen yang Diperlukan:** Verifikasi keberadaan rekaman `video_access` bagi siswa yang baru saja diproses melalui `processBulkImport`.

---

### AT-07: Kesalahan Kalkulasi Diskon *Chained Upgrade* Berbasis Nilai Tunggal `highestPaid.amount`
- **Prioritas:** Sedang (*Medium*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:330–355`
- **Fungsi Terkait:** `createCheckoutOrder`
- **Mitigasi Eksisting Positif:** Pencegahan *repurchase* dan *downgrade* berdasarkan `TIER_RANK` bekerja dengan benar. Angka masukan divalidasi dengan `Number.isSafeInteger` dan `Number.isFinite`.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Kalkulasi diskon upgrade menggunakan formula:
  ```typescript
  const highestPaid = paidOrders?.slice().sort(
    (a, b) => (TIER_RANK[b.tier_type] || 0) - (TIER_RANK[a.tier_type] || 0)
  )?.[0]
  ...
  const discount = Number(highestPaid.amount)
  finalAmount = Math.max(0, Math.round(tierData.price - discount))
  ```
  Skenario Berantai (*Chained Upgrade*):
  - Siswa A membeli paket `junior` seharga Rp 150.000 (Order 1: amount = 150.000).
  - Siswa A kemudian upgrade ke paket `expert` seharga normal Rp 400.000. Diskon dihitung dari Order 1 (150.000), sehingga Siswa A membayar selisihnya Rp 250.000 (Order 2: amount = 250.000). Total uang riil yang dibayar siswa = Rp 400.000.
  - Selanjutnya, Siswa A ingin upgrade ke paket `complete` seharga normal Rp 800.000.
  - Sistem mencari `highestPaid` dari daftar pesanan lunas. Pesanan tertinggi adalah Order 2 (`expert`). Nilai `highestPaid.amount` pada Order 2 adalah **Rp 250.000** (hanya selisih pembayaran tahap kedua).
  - Sistem menghitung diskon: `discount = 250.000`. Tagihan baru: `800.000 - 250.000 = Rp 550.000`.
  - Total pengeluaran siswa: 150.000 + 250.000 + 550.000 = **Rp 950.000** (lebih mahal Rp 150.000 daripada harga paket `complete` resmi Rp 800.000). Hak kredit pembayaran pesanan pertama hilang.
- **Usulan Perbaikan Terbatas:** Hitung diskon upgrade berdasarkan harga katalog resmi dari paket tertinggi yang saat ini dimiliki (`highestPaidTierCatalogPrice`), atau gunakan nilai kumulatif riil seluruh pesanan sah yang telah dibayar (`sum(paidOrders.amount)`).
- **Verifikasi Independen yang Diperlukan:** Uji skenario sekuensial upgrade 3 tahap: junior -> expert -> complete.

---

### AT-08: Potensi Pengalihan Terbuka (*Open Redirect*) melalui URL Relatif Protokol pada Middleware
- **Prioritas:** Sedang (*Medium*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/utils/supabase/middleware.ts:106` (dibandingkan dengan `src/app/auth/callback/route.ts:38`)
- **Fungsi Terkait:** `updateSession`
- **Mitigasi Eksisting Positif:** Pada `src/app/auth/callback/route.ts:38`, pengembang telah menambahkan mitigasi eksplisit `if (next.startsWith('/') && !next.startsWith('//'))`.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Pada `src/utils/supabase/middleware.ts:106`:
  ```typescript
  if (user && isAuthPage) {
    const nextPath = request.nextUrl.searchParams.get('next')
    if (nextPath && nextPath.startsWith('/')) {
      return NextResponse.redirect(new URL(nextPath, request.url))
    }
  ```
  Pemeriksaan `nextPath.startsWith('/')` **TIDAK** memeriksa `!nextPath.startsWith('//')` atau karakter backslash `/\`.
  Jika pengguna yang sudah login diarahkan ke `/login?next=//attacker.com`, konstruktor standar WHATWG URL:
  `new URL('//attacker.com', 'https://domain.com')` mengevaluasi URL menjadi `https://attacker.com/`. Peramban korban akan seketika dialihkan ke domain eksternal penyerang.
- **Usulan Perbaikan Terbatas:** Perketat validasi `nextPath` pada middleware:
  ```typescript
  if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.startsWith('/\\'))
  ```
- **Verifikasi Independen yang Diperlukan:** Lakukan pengujian request ke middleware dengan parameter `?next=//attacker.com` saat cookie sesi valid terpasang.

---

### AT-09: Ketidaksinkronan Namespace ID Program pada Tabel `video_access`
- **Prioritas:** Sedang (*Medium*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/students/actions.ts:102` berbanding `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:784`
- **Fungsi Terkait:** `addManualStudent` vs `confirmCheckoutOrder`
- **Mitigasi Eksisting Positif:** Fungsi pembacaan `src/utils/marketing-auth.ts:121–138` mengompensasi hal ini dengan memetakan gabungan `marketing_programs` (`id`, `slug`, dan `lms_program_id`) ke dalam `Set` pencarian.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Tabel `video_access` memiliki *constraint* `UNIQUE(user_id, program_id)`.
  1. Pada pendaftaran manual admin (`addManualStudent`), `batchData.program_id` yang ditulis ke `video_access.program_id` adalah **UUID Program LMS** (`public.programs.id`).
  2. Pada konfirmasi checkout (`confirmCheckoutOrder`), `fullOrderData.program_id` yang ditulis ke `video_access.program_id` adalah **UUID Program Marketing** (`public.marketing_programs.id`).
  3. Akibatnya, satu siswa yang mengambil kelas yang sama melalui jalur pendaftaran manual dan jalur pembelian mandiri memiliki dua baris `video_access` dengan dua UUID berbeda untuk kursus yang secara semantik identik.
  4. Komponen UI atau endpoint yang melakukan kueri langsung `video_access.eq('program_id', id)` tanpa resolusi translasi `marketing_programs` akan gagal mendeteksi kepemilikan akses video.
- **Usulan Perbaikan Terbatas:** Standarisasi kolom `video_access.program_id` secara konsisten merujuk ke entitas kanonikal tunggal (disarankan `marketing_programs.id`, dengan kolom tambahan opsional `lms_program_id`), atau terapkan resolusi ID sebelum melakukan *upsert*.
- **Verifikasi Independen yang Diperlukan:** Periksa baris `video_access` hasil pendaftaran manual vs hasil konfirmasi checkout pesanan.

---

### AT-10: Ketiadaan Verifikasi Peran Mentor pada `assignBatchesToMentor` & Redundansi Duplikasi Kode
- **Prioritas:** Sedang (*Medium*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/mentors/actions.ts:61–155` dan `src/app/(lms)/(dashboard)/admin/users/actions.ts:167–260`
- **Fungsi Terkait:** `assignBatchesToMentor`
- **Mitigasi Eksisting Positif:** Kunci array batch telah divalidasi terhadap string kosong dan duplikasi internal (`Set`). Sesi admin diverifikasi melalui `verifyMarketingAdmin`.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  1. Kedua berkas memiliki fungsi dengan nama dan implementasi yang persis sama (**duplikasi kode lintas modul**).
  2. Fungsi menerima argumen `mentorId: string`. Sistem langsung melakukan pembacaan dan mutasi tabel `batch_mentors` tanpa memeriksa apakah `mentorId` tersebut terdaftar di `public.users` dan memiliki `role === 'mentor'`.
  3. Admin secara tidak sengaja dapat memasukkan UUID pengguna dengan peran `'siswa'` atau akun nonaktif ke dalam penugasan mentor batch.
  4. Pola mutasi non-transaksional:
     - Langkah 1 mengeksekusi `DELETE` penugasan lama.
     - Langkah 2 mengeksekusi `INSERT` penugasan baru.
     - Jika langkah 2 gagal (misal *constraint violation* pada salah satu batch), penugasan lama telah terlanjur terhapus permanen dari basis data, menyebabkan mentor kehilangan seluruh penugasan sebelumnya tanpa kompensasi rollback.
- **Usulan Perbaikan Terbatas:** Validasi `role === 'mentor'` pada tabel `public.users` sebelum mutasi; satukan fungsi ke dalam satu file aksi modul terpusat; dan bungkus operasi sinkronisasi batch mentor ke dalam transaksi SQL tunggal.
- **Verifikasi Independen yang Diperlukan:** Uji passing UUID akun siswa ke fungsi `assignBatchesToMentor`.

---

### AT-11: Inkonsistensi Otoritas Admin: `verifyMarketingAdmin` Menolak Peran `'superadmin'`
- **Prioritas:** Sedang (*Medium*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/utils/marketing-admin-auth.ts:55` dibandingkan dengan `src/lib/auth.server.ts:12` dan `src/utils/supabase/middleware.ts:153`
- **Fungsi Terkait:** `verifyMarketingAdmin`
- **Mitigasi Eksisting Positif:** Pembacaan peran dilakukan langsung ke tabel `public.users` menggunakan klien sesi terautentikasi (mematuhi batas RLS, menolak `user_metadata` klien).
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Pada `src/lib/auth.server.ts:12`:
  ```typescript
  export function isAdminRole(role: string | null | undefined): boolean {
    return role === 'admin' || role === 'superadmin' || role === 'super_admin'
  }
  ```
  Pada `src/utils/supabase/middleware.ts:153`:
  ```typescript
  if (path.startsWith('/admin') && role !== 'admin' && role !== 'superadmin')
  ```
  Namun pada `src/utils/marketing-admin-auth.ts:55`:
  ```typescript
  if (userData.role !== 'admin') {
    return { ok: false, error: 'Forbidden: Tindakan ini hanya dapat diakses oleh admin.', status: 403 }
  }
  ```
  Jika akun superadministrator (yang sah memiliki akses rute `/admin` pada middleware dan halaman dashboard) mencoba mengeksekusi aksi Server Action marketing (seperti mengonfirmasi pesanan, membatalkan pesanan, atau memperbarui konten), permintaan mereka langsung diblokir (*HTTP 403 Forbidden*).
- **Usulan Perbaikan Terbatas:** Ubah baris 55 `verifyMarketingAdmin` agar menggunakan helper otoritatif terpusat: `if (!isAdminRole(userData.role))`.
- **Verifikasi Independen yang Diperlukan:** Uji eksekusi `confirmCheckoutOrder` oleh pengguna ber-role `'superadmin'`.

---

### AT-12: Pencabutan Akses Video Pesanan Tunggal Mematikan Akses Program Sah Sebelumnya (*Shared Grant Over-Revocation*)
- **Prioritas:** Sedang (*Medium*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:600–607`
- **Fungsi Terkait:** `updateOrderStatus` (cabang penolakan/pembatalan)
- **Mitigasi Eksisting Positif:** Patch P13-A1 berhasil menghapus *fallback over-revocation* pada tabel `enrollments` (`checkout_order_id = orderId`).
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Tabel `video_access` hanya memiliki satu baris per kombinasi `(user_id, program_id)`.
  Saat siswa melakukan upgrade dan pesanan upgrade tersebut ditolak atau dibatalkan oleh admin pada `updateOrderStatus`:
  ```typescript
  const { error: videoErr } = await supabase
    .from('video_access')
    .update({ is_active: false })
    .eq('order_id', orderId)
  ```
  Jika pesanan upgrade tersebut sempat mengaitkan `video_access.order_id` ke ID pesanan baru, penonaktifan baris tersebut (`is_active = false`) seketika melenyapkan seluruh akses video siswa untuk program tersebut, meskipun siswa sebelumnya telah melunasi pesanan tier dasar yang sah.
- **Usulan Perbaikan Terbatas:** Saat mencabut pesanan pada `video_access`, periksa apakah siswa memiliki pesanan lain yang sah (`status in ('confirmed', 'paid')`) untuk program tersebut. Jika ada, turunkan (*downgrade*) tier video ke pesanan sah sebelumnya alih-alih mematikan `is_active: false`.
- **Verifikasi Independen yang Diperlukan:** Simulasikan penolakan pesanan upgrade dan amati status `video_access` siswa.

---

### AT-13: Kata Sandi Bawaan Terpatri (*Hardcoded Default Password*) pada Seluruh Pembuatan Akun Administratif
- **Prioritas:** Sedang (*Medium*)
- **Status Bukti:** `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode Sumber:** `src/app/(lms)/(dashboard)/admin/students/actions.ts:33`, `src/app/(lms)/(dashboard)/admin/students/import/actions.ts:200`, `src/app/(lms)/(dashboard)/admin/mentors/actions.ts:25`, dan `src/app/(lms)/(dashboard)/admin/users/actions.ts:64`
- **Fungsi Terkait:** `addManualStudent`, `processBulkImport`, `createMentorAccount`, `createInternalUser`
- **Mitigasi Eksisting Positif:** Terdapat fungsi `resendActivationEmail` yang dapat memicu reset password melalui tautan email.
- **Skenario Kegagalan / Penyalahgunaan (Kondisional):**
  Seluruh pembuatan akun staf baru (admin, mentor) dan akun siswa (pendaftaran manual dan impor massal) menggunakan nilai string literal kata sandi default statis:
  `password: '[REDACTED]'` (lihat sitasi kode).
  Siapapun yang mengetahui alamat email pengguna yang baru saja dibuat dapat langsung masuk ke portal `/login` menggunakan kata sandi bawaan tersebut sebelum pemilik akun menerima tautan aktivasi, atau jika pengiriman email aktivasi tertunda. Tidak ada *flag* `must_change_password` pada skema untuk memaksa penggantian sandi pada sesi pertama.
- **Usulan Perbaikan Terbatas:** Gunakan *cryptographically secure random string* untuk kata sandi awal atau gunakan API undangan Supabase Auth `inviteUserByEmail` yang tidak memerlukan kata sandi awal tetap, serta terapkan kolom `must_change_password` pada profil pengguna.
- **Verifikasi Independen yang Diperlukan:** Uji login langsung menggunakan kata sandi bawaan pada akun yang baru dibuat via impor massal.

---

## 5. Kompatibilitas Kode Sumber versus Status Deployment Basis Data (Live State Unknown)

1. **Status Migrasi Basis Data Tidak Diketahui (*Live Database State Unknown*):**
   - Repositori lokal memiliki rangkaian draf migrasi `20261019000004` hingga `20261019000012` di direktori `supabase/migrations/`.
   - Seluruh draf migrasi tersebut **BELUM DIJALANKAN** dan status basis data produksi/staging saat ini tidak dapat diasumsikan telah mengadopsi draf-draf tersebut.
2. **Ketergantungan Kode Aplikasi terhadap Fitur SQL yang Belum Tervalidasi di Engine:**
   - Server Action `updateStudentTier` (`src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts:20`) memanggil RPC `set_enrollment_tier`. RPC ini didefinisikan dalam draf `20261019000006_explicit_enrollment_tier.sql`. Jika basis data live masih berada pada baseline `01_public_schema_baseline.sql`, RPC tersebut **TIDAK ADA** di basis data, dan Server Action akan gagal saat dijalankan.
   - Server Action `updateOrderStatus` (`src/app/(lms)/(dashboard)/admin/marketing/actions.ts:620`) memiliki mekanisme *defensive fallback*:
     ```typescript
     if (isMissingNonaktifEnum(enrollUpdateErr)) { ... fallback ke 'mengundurkan diri' ... }
     ```
     Ini adalah bukti nyata ketidakpastian skema aktif: tipe enum `enrollment_status` di live database mungkin belum mendukung nilai `'nonaktif'`.
   - Penugasan mentor langsung via browser (`src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx:159`) bergantung pada RLS `batch_mentors`. Jika draf migrasi `000007` belum diaplikasikan, RLS baseline mengizinkan siswa memutasi data mentor; sebaliknya, jika draf `000007` sudah aktif, DML peramban tersebut akan ditolak oleh trigger `guard_batch_mentor_mutation` karena peramban memanggilnya via REST tanpa hak istimewa yang memadai.

---

## 6. Preservasi Perbaikan Lokal yang Telah Diterima (Preserved Existing Work)

Audit ini secara tegas mengakui dan mempertahankan integritas patch lokal yang telah diterima sebelumnya:
1. **P13-A1 (Order Revocation & Provenance Security):** Logika pencabutan pesanan pada `updateOrderStatus` mempertahankan penargetan presisi `checkout_order_id = orderId` tanpa memicu penghapusan massal pendaftaran batch lain milik siswa.
2. **D1 (Strict Mentor Initial Read):** Pembacaan awal penugasan mentor pada `assignBatchesToMentor` menerapkan validasi format array dan deteksi duplikasi ID batch yang ketat.
3. **C2a–d (Strict Bulk Import & Role Receipts):** Prosedur impor massal mempertahankan verifikasi status job `bulk_import_jobs`, tanda terima promosi peran berpredikat `role IS NULL`, dan deteksi profil fail-closed yang melindungi peran staf.
4. **Item 12 (Checkout Pricing & Anti-Duplication):** Logika verifikasi rekening aktif via regex `order.notes`, pemblokiran *repurchase* dan *downgrade*, serta pelepasan mutex via `try ... finally` tetap dipertahankan utuh.
5. **DB-A6 (Enrollment Mutation Security & Explicit Tier Source-Hardening):** Draf SQL `000005` dan `000006` serta berkas uji Python/CJS pengiringnya tetap berada dalam status *reviewed offline*, tanpa upaya modifikasi atau eksekusi dini.

---

## 7. Usulan Paket Implementasi & Rencana Pengujian Bertahap (Ordered Packages & Acceptance Tests)

Untuk mengatasi celah yang terkonfirmasi tanpa merusak stabilitas sistem yang ada, berikut urutan paket perbaikan bertahap yang diusulkan kepada Koordinator OpenAI:

### Paket 1: Perbaikan Otorisasi & Konsistensi Logika Aplikasi (Frontend/Action Level — Tanpa Risiko Migrasi DDL)
1. **Cakupan:**
   - **Perbaikan AT-02:** Masukkan `'bootcamp'` ke dalam daftar tier yang diizinkan pada `createCheckoutOrder` dan `confirmCheckoutOrder`.
   - **Perbaikan AT-03:** Perbaiki otorisasi materi video `/kelas/[programId]` agar memfilter `program_id` pendaftaran kelas secara ketat (mencegah akses lintas kelas).
   - **Perbaikan AT-08:** Tambahkan sanitasi `!nextPath.startsWith('//')` dan backslash pada `src/utils/supabase/middleware.ts`.
   - **Perbaikan AT-11:** Ubah `verifyMarketingAdmin` agar mendukung peran `'superadmin'` dan `'super_admin'`.
2. **Kriteria Penerimaan (*Acceptance Tests*):**
   - Unit test mock memverifikasi pesanan dengan `tier_type: 'bootcamp'` dapat dibuat dan dikonfirmasi.
   - Unit test mock memverifikasi siswa kelas A ditolak saat mengakses rute `/kelas/[program-b]`.
   - Unit test memverifikasi middleware menolak pengalihan URL yang diawali `//` atau `/\`.
   - Unit test memverifikasi akun `superadmin` dapat mengakses Server Action marketing.

### Paket 2: Penguatan Integritas Transaksi & Provisi Layanan (DAL / Actions Backend)
1. **Cakupan:**
   - **Perbaikan AT-01:** Tangkap return `{ error }` dan verifikasi tanda terima mutasi status `paid`, peran pengguna, dan provisi video pada `confirmCheckoutOrder`.
   - **Perbaikan AT-05:** Pindahkan mutasi `batch_mentors` pada antarmuka admin batch ke Server Action terdedikasi yang memanggil `logAction`.
   - **Perbaikan AT-06:** Tambahkan pemanggilan provisi `video_access` pada alur `processBulkImport`.
   - **Perbaikan AT-10:** Satukan duplikasi `assignBatchesToMentor`, tambahkan verifikasi keberadaan mentor di `public.users` (`role === 'mentor'`), dan pastikan penanganan error fail-closed.
2. **Kriteria Penerimaan (*Acceptance Tests*):**
   - Unit test memverifikasi jika mutasi pasca-RPC gagal, sistem mengembalikan status error transparan dan tidak mengklaim sukses semu.
   - Unit test memverifikasi penugasan mentor menolak UUID yang bukan ber-role mentor.
   - Unit test memverifikasi siswa hasil impor massal memiliki rekaman `video_access` yang sesuai dengan program batch-nya.

### Paket 3: Sinkronisasi Skema, Migrasi & Penguncian Terdistribusi (Memerlukan Akses Basis Data)
1. **Cakupan:**
   - **Perbaikan AT-04:** Terapkan penguncian terdistribusi pada basis data untuk mencegah duplikasi pesanan lintas instans serverless.
   - **Perbaikan AT-07:** Terapkan formula akumulasi diskon upgrade berbasis katalog atau riwayat pembayaran kumulatif.
   - **Perbaikan AT-09 & AT-12:** Standarisasi namespace ID pada tabel `video_access` dan buat tabel relasi grant video historis untuk mendukung *downgrade on revocation*.
   - **Perbaikan AT-13:** Hilangkan kata sandi default statis; beralih ke alur undangan email murni.
2. **Kriteria Penerimaan (*Acceptance Tests*):**
   - Pengujian integrasi konkurensi SQL di lingkungan PostgreSQL staging terisolasi.
   - Verifikasi migrasi skema melalui pipeline preflight yang telah disetujui.

---

## 8. Catatan Residu & Batasan Otoritas (Residual Integrity & Authority Note)

1. **Backend Belum Terbukti Secara Operasional (*Not Operationally Proven*):**
   Analisis ini merupakan evaluasi kode sumber statis (*static source inspection*). Tidak ada metrik persentase kelayakan, perkiraan waktu (*timeline*), atau klaim jaminan produksi yang diberikan. Perilaku basis data PostgreSQL live, keterikatan RLS aktif, dan kondisi jaringan eksternal Supabase GoTrue Auth belum teruji secara langsung dalam sesi ini.
2. **Tanpa Otoritas Eksekusi SQL / Deployment:**
   Subagen ini **TIDAK MEMILIKI OTORITAS** untuk mengeksekusi DDL, memodifikasi skema basis data, menjalankan psql, melakukan migrasi, atau menerapkan perubahan kode ke basis data produksi/staging.
3. **Pemberitahuan kepada Koordinator Utama (OpenAI):**
   Laporan audit ini diserahkan kepada Koordinator Utama OpenAI untuk peninjauan independen. Sesuai instruksi penugasan, **SUBAGEN TIDAK MELAKUKAN IMPLEMENTASI KODE APAPUN** di luar penulisan berkas laporan audit resmi ini.
