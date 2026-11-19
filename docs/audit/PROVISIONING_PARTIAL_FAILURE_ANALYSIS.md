# Audit Keamanan Item 13: Analisis Sumber Provisi dan Kegagalan Parsial (Partial Failure Analysis)

**Tanggal Dokumen:** 27 Oktober 2026  
**Status Tahap:** TAHAP ANALISIS SUMBER OFFLINE SAJA — Item 13 BELUM FIXED/CLOSED  
**Lingkungan Eksekusi:** STRICT LOCAL / OFFLINE (Tanpa DB, Tanpa Jaringan, Tanpa Runtime API/Browser)  
**Status Migrasi:** Draf `000004`–`000012` tetap draf lokal dan **TIDAK DIJALANKAN**  
**Review:** Disusun dan direvisi dua kali oleh `coder-item13-provisioning-analysis` (`nine-router/pi`), lalu ditinjau OpenAI dengan koreksi dokumentasi terlokalisasi. Diterima sebagai analisis sumber terbatas, bukan persetujuan desain SQL atau implementasi.

---

## 1. Ringkasan Eksekutif & Batasan Status

1. **Tujuan Analisis:** Mengaudit arsitektur provisi hak akses (LMS enrollments, video access, penetapan role, dan akun Auth) terhadap risiko kegagalan parsial (*partial failure*), celah batas transaksi (*transaction boundary gaps*), pencabutan hak akses berlebih (*over-revocation*), penanganan error yang diabaikan (*silent error swallowing*), risiko desinkronisasi data, dan perilaku saat terjadi kegagalan atau ketidakpastian jaringan (*timeout / unknown outcome*).
2. **Kepatuhan Sumber Lokal Terkini (*Current Working Source*):**
   - Fungsi `updateOrderStatus` pada kode sumber lokal saat ini dibatasi hanya melayani status `'rejected'` dan `'cancelled'`. Celah pembaruan langsung ke `'confirmed'` atau `'paid'` telah ditutup pada Item 12.
   - Baseline fungsi database `confirm_checkout_order` (`docs/staging/01_public_schema_baseline.sql:261–472`) **SUDAH** memiliki guard admin (`IF NOT public.app_is_admin() THEN RAISE EXCEPTION ...`) dan penguncian baris pesanan (`FOR UPDATE`). Analisis ini tidak mengklaim fungsi tersebut belum diproteksi, melainkan meneliti batas siklus hidup, ketiadaan row lock eksplisit pada pembacaan `enrollments`, serta operasi-operasi aplikasi di luar batas transaksi RPC SQL tersebut.
3. **Batasan Bukti & Status Integritas:**
   - Dokumen ini merupakan analisis statis dari kode sumber lokal dan skema/migrasi teks. Seluruh temuan dan skenario kegagalan adalah **hipotesis berbasis inspeksi sumber**, bukan klaim eksploitasi runtime yang terbukti pada basis data live.
   - Seluruh pengujian unit yang ada (`tests/admin-provisioning-security.test.cjs` dan `tests/marketing-security.test.cjs`) menggunakan mock in-memory Node.js. Mock tersebut **BUKAN** bukti perilaku runtime PostgreSQL sesungguhnya, bukan bukti isolasi RLS per-request, bukan bukti atomisitas PostgREST, dan bukan bukti ketahanan jaringan terhadap kegagalan GoTrue Auth API.
   - Status basis data live dan skema aktif saat ini tidak diketahui (*live database state unknown*). Tidak ada eksekusi SQL, psql, REST call, atau modifikasi file basis data.

---

## 2. Inventori Titik Masuk (Entrypoints), Otoritas, & Batas Transaksi

Sistem LMS memiliki dua level batas otoritas dan transaksi yang terpisah:
1. **PostgreSQL Transaction Boundary (ACID Internal):** Dieksekusi melalui RPC `SECURITY DEFINER` (misalnya `confirm_checkout_order`). Transaksi ini menjamin atomisitas operasi SQL internal (lock baris pesanan, validasi, DML internal). Jika terjadi pengecualian (*exception*) SQLSTATE di dalam fungsi, seluruh pernyataan SQL di dalam transaksi pemanggil dibatalkan (*rollback*) oleh PostgreSQL.
2. **Server Action Application Boundary (Non-Transactional Multi-API):** Kode TypeScript berjalan di runtime Node.js Server Action. Setiap pemanggilan Supabase SDK (`supabase.from(...).insert()`, `.update()`, `.rpc()`, atau `supabaseAdmin.auth.admin.createUser()`) merupakan request HTTP REST terpisah ke PostgREST atau layanan GoTrue Auth. **TIDAK ADA transaksi database global yang membungkus beberapa pemanggilan API ini.**

### Klasifikasi Perilaku Kegagalan & Ketidakpastian (Failure vs Uncertainty)

Untuk menghindari kerancuan antara kegagalan yang pasti (*deterministic failure*) dan ketidakpastian status (*ambiguous state*), analisis mengklasifikasikan respons sistem ke dalam 6 tipe:
1. **Acknowledged SQL Error & Request Rollback:** Basis data mengembalikan error SQLSTATE (misalnya 42501, 22023, 23505). Pada tingkat request tersebut, operasi SQL dibatalkan secara bersih oleh PostgreSQL.
2. **Ambiguous Transport / HTTP Error:** PostgREST mengembalikan HTTP 502/503/504 atau terjadi kegagalan soket TCP. Operasi basis data mungkin telah selesai di-*commit* di server PostgreSQL sebelum respons HTTP putus. Status akhir di basis data adalah **TIDAK DIKETAHUI (*UNKNOWN*)**. Transport error pada Supabase SDK dapat me-resolve objek `{ error }` atau melempar eksepsi (*throw*), bergantung pada jenis kegagalan jaringan.
3. **SDK Exceptions / Thrown Errors:** Runtime Node.js melempar eksepsi (misalnya TypeError, out-of-memory, atau error yang di-throw oleh blok kode aplikasi). Operasi yang telah selesai sebelum eksepsi tetap tersimpan di basis data (*partial state*).
4. **Zero Affected Rows (`data = []` / `count = 0`):** Kueri UPDATE atau DELETE berhasil dieksekusi secara sintaksis (HTTP 200/204), namun tidak ada baris yang cocok dengan klausa `WHERE`. Di banyak titik kode, kondisi ini tidak menghasilkan objek error (`error === null`), memicu *false success*.
5. **Defensive Error + Data Application Boundary:** Penanganan respons pada lapisan aplikasi/mock di mana objek kembalian memuat `error` sekaligus `data`. Kueri SQL batch pada PostgREST bersifat atomik per request (bukan partial commit server-side); namun jika lapisan aplikasi menerima error, aplikasi **wajib fail-closed** (error diprioritaskan di atas data parsial).
6. **Timeout Unknown Outcome:** Batas waktu klien tercapai saat menunggu respons RPC atau REST. Timeout **BUKAN BUKTI** bahwa transaksi di-rollback; kueri mungkin telah berhasil di-commit di database. Tindakan coba-ulang (*retry*) membabi buta tanpa pengecekan status terkini berisiko menimpa status pembatalan konkuren atau menduplikasi entri.

---

### Tabel Inventori Titik Masuk Provisi

| ID | Entrypoint / Server Action | Pemanggil Riil (UI Caller / Reachability) | Otoritas Sesi / DB vs Elevated Service-Role | Urutan Operasi (Read → Auth → DB → Side-Effects) | Batas Transaksi Sebenarnya & Perilaku Kegagalan |
|---|---|---|---|---|---|
| **EP-01** | `confirmCheckoutOrder`<br>(`actions.ts:726–835`) | Admin Order Modal (`orders/page.tsx:128`) | Verifikasi `verifyMarketingAdmin` via session client. Eksekusi RPC via session client. Elevated update (`adminClient`) hanya jika target status `'paid'`. | 1. Sesi check admin<br>2. Baca order tier via session<br>3. Panggil RPC `confirm_checkout_order`<br>4. Update order ke `paid` via admin client (jika target paid)<br>5. Baca order via session<br>6. Update role user via session (silent)<br>7. Panggil `grantVideoAccess` (silent)<br>8. Kirim notifikasi in-app<br>9. Revalidate cache | **Terpecah:** RPC commit secara atomik di DB pada langkah 3. Langkah 4–8 berjalan di luar transaksi RPC. Kueri update status `paid` (langkah 4) mengabaikan objek `{ error }`. Jika langkah 4 melempar eksepsi, aplikasi dapat melaporkan gagal meski RPC sudah selesai. Status akhir dapat `confirmed`, `paid`, atau sudah berubah secara konkuren; respons putus tidak membuktikan update `paid` gagal. |
| **EP-02** | `updateOrderStatus`<br>(`actions.ts:549–724`) | Admin Order Modal (`orders/page.tsx:136`) | Verifikasi `verifyMarketingAdmin` via session client. Mutasi data menggunakan `createAdminClient()` (elevated bypass RLS). | 1. Sesi check admin<br>2. Validasi status (`rejected` / `cancelled`)<br>3. Nonaktifkan `video_access`<br>4. Update `enrollments` via `checkout_order_id`<br>5. Fallback update `enrollments` via batch program<br>6. Update status `checkout_orders`<br>7. Kirim in-app notifikasi (hanya jika ord ditemukan)<br>8. Revalidate cache | **Non-transaksional:** Mutasi dilakukan berurutan via query terpisah. Pencabutan akses (3, 4, 5) mendahului pembaruan status pesanan (6). Langkah 6 tidak memeriksa baris terdampak (zero rows menghasilkan *false success* tanpa notifikasi). |
| **EP-03** | `cancelCheckoutOrder`<br>(`actions.ts:164–242`) | Halaman Pembeli (`checkout/page.tsx:101`, `kelas-saya/page.tsx:55`, `payment/[id]/page.tsx:37`) | Pemilik pesanan (session) atau Admin (`verifyMarketingAdmin`). Mutasi final via `adminClient`. | 1. Sesi check user<br>2. Baca pesanan via session client<br>3. Cek kepemilikan / admin<br>4. Update status ke `cancelled` jika status masih `pending`<br>5. Revalidate cache | **Single Mutation:** Satu query UPDATE kondisional (`eq('status', 'pending')`) dengan verifikasi `updated` row mencegah update ini menimpa status yang sudah bukan pending saat mutasi dievaluasi. Lookup awal mengabaikan `{ error }`; ini bukan sertifikasi seluruh alur, konkurensi lintas writer, atau outcome transport. |
| **EP-04** | `grantVideoAccess`<br>(`actions.ts:958–1021`) | Exported Server Action (Reachable via API/Server Action; dipanggil internal di `actions.ts:800`) | Verifikasi `verifyMarketingAdmin` via session client. Mutasi via `createAdminClient()`. | 1. Sesi check admin<br>2. Validasi tier video<br>3. Raw Upsert `video_access` ON CONFLICT `(user_id, program_id)`<br>4. Update order ke `paid` (opsional jika `updateOrderStatusToPaid = true`)<br>5. Revalidate cache | **Non-transaksional:** Raw upsert menimpa data tanpa proteksi CASE/COALESCE. Langkah 4 tidak menangkap return `{ error }` atau zero rows. |
| **EP-05** | `revokeVideoAccess`<br>(`actions.ts:1023–1050`) | Exported Server Action | Verifikasi `verifyMarketingAdmin` via session client. Mutasi via `createAdminClient()`. | 1. Sesi check admin<br>2. Update `video_access.is_active = false`<br>3. Verifikasi jumlah baris terdampak (`data.length > 0`)<br>4. Revalidate cache | **Single Mutation:** Terisolasi pada tabel `video_access`. Menolak jika 0 baris terdampak. Tidak menyinkronkan status pesanan atau enrollment kelas. |
| **EP-06** | `addManualStudent`<br>(`students/actions.ts:7–115`) | Modal Tambah Siswa Manual di Admin | Verifikasi `verifyMarketingAdmin` via session client. Seluruh mutasi berikutnya via `supabaseAdmin`. | 1. Sesi check admin<br>2. Validasi tier kanonikal<br>3. Panggil GoTrue `auth.admin.createUser`<br>4. Baca `batches.program_id`<br>5. Insert `enrollments`<br>6. Update `users.role = 'siswa'` jika role NULL<br>7. Upsert `video_access` (silent)<br>8. Return success | **Multi-Sistem Terpisah:** Langkah 3 adalah network call eksternal ke GoTrue Auth. Langkah 4–7 adalah query REST terpisah ke PostgreSQL. Kegagalan pada langkah 4/5/6 meninggalkan akun Auth tanpa enrollment atau role yang lengkap. |
| **EP-07** | `processBulkImport`<br>(`import/actions.ts:13–186`) | Halaman Impor Siswa CSV di Admin | Verifikasi `verifyMarketingAdmin` via session client. Mutasi job & akun via `supabaseAdmin`. | 1. Sesi check admin<br>2. Validasi tier & input<br>3. Cek keberadaan batch<br>4. Insert `bulk_import_jobs` (error diabaikan)<br>5. Loop per siswa:<br>&nbsp;&nbsp;a. Lookup user DB (error diabaikan)<br>&nbsp;&nbsp;b. Create user Auth jika baru<br>&nbsp;&nbsp;c. Lookup enrollment batch (error diabaikan)<br>&nbsp;&nbsp;d. Insert enrollment<br>&nbsp;&nbsp;e. Update role ke siswa (jika NULL)<br>6. Update status job (hasil diabaikan)<br>7. Return partial status | **Non-transaksional Antar-Siswa & Lintas-Sistem:** Setiap siswa diproses independen. Kegagalan promosi role pada siswa meninggalkan enrollment tersimpan; saat di-retry, pemeriksaan `existingEnroll` menolak pendaftaran. Nilai return job creation dan job update diabaikan. |
| **EP-08** | `createInternalUser`<br>(`users/actions.ts:40–98`) | Halaman Manajemen Pengguna Staf | Verifikasi `verifyMarketingAdmin` via session client. Mutasi via `createAdminClient()`. | 1. Sesi check admin<br>2. Validasi allowlist role (`admin`, `mentor`)<br>3. Panggil GoTrue `auth.admin.createUser`<br>4. Update `users.role` dan verifikasi affected row<br>5. Panggil `logAction` (hasil diabaikan) | **Multi-Sistem:** Pembuatan akun Auth mendahului pembaruan peran database. Jika update peran menghasilkan penolakan SQL terkonfirmasi, akun Auth tetap tercipta; peran profil sebelumnya bergantung pada trigger yang aktif. Jika respons update terputus, status peran akhir harus dibaca ulang. `logAction` menangkap error filesystem internal dan me-resolve `{ success: false }` yang diabaikan caller; peran staf tetap tersimpan dan fungsi mengembalikan sukses. |
| **EP-09** | `updateUserRole`<br>(`users/actions.ts:100–141`) | Manajemen Pengguna Staf | Verifikasi `verifyMarketingAdmin`. Mutasi via `createAdminClient()`. | 1. Sesi check admin<br>2. Validasi allowlist role<br>3. Update `users.role` (verifikasi row)<br>4. Update GoTrue Auth `user_metadata`<br>5. Panggil `logAction` (hasil diabaikan) | **Non-transaksional:** Database diperbarui lebih dahulu. Jika Auth metadata update gagal, DB role sudah berubah (desinkronisasi metadata vs DB). Kegagalan `logAction` diabaikan; peran tetap terupdate di DB. |
| **EP-10** | `revokeUserAccess`<br>(`users/actions.ts:143–165`) | Manajemen Pengguna Staf | Verifikasi `verifyMarketingAdmin`. Mutasi via `createAdminClient()`. | 1. Sesi check admin<br>2. Update GoTrue Auth `ban_duration: '87600h'`<br>3. Panggil `logAction` (hasil diabaikan) | **Auth-Only:** Hanya memberi flag ban pada Auth GoTrue. Tidak mengubah role DB, tidak membatalkan JWT aktif seketika, dan tidak mencabut enrollment. Kegagalan `logAction` diabaikan. |
| **EP-11** | `assignBatchesToMentor`<br>(`users/actions.ts:167–222` & `mentors/actions.ts:61–116`) | Modal Assign Batch Mentor | Verifikasi `verifyMarketingAdmin`. Mutasi via `createAdminClient()`. | 1. Sesi check admin<br>2. Ambil assignment saat ini (error diabaikan)<br>3. Hitung diff (`toRemove`, `toAdd`)<br>4. Hapus batch lama (`delete`)<br>5. Tambah batch baru (`insert`)<br>6. Panggil `logAction` (hasil diabaikan) | **Non-transaksional (Hapus lalu Tambah):** Kueri assignment saat ini mengabaikan error (default array kosong). Jika kueri error, sistem mencoba menginsert ulang seluruh batch sehingga memicu pelanggaran primary key / constraint unik. Jika insert gagal setelah delete berhasil, assignment dalam `toRemove` sudah terhapus; assignment lain yang tidak dihapus tetap ada. |
| **EP-12** | `removeMentor`<br>(`mentors/actions.ts:118–159`) | Manajemen Mentor | Verifikasi `verifyMarketingAdmin`. Mutasi via `createAdminClient()`. | 1. Sesi check admin<br>2. Cek apakah mentor memiliki batch aktif berjalan<br>3. Hapus seluruh penugasan `batch_mentors`<br>4. Ban user di Auth GoTrue (`ban_duration: '87600h'`)<br>5. Panggil `logAction` (hasil diabaikan) | **Coverage Gap Provisi:** `removeMentor` mencoba menghapus assignment lalu memberi ban di Auth, tetapi tidak memeriksa hasil kedua mutasi; kegagalan salah satunya dapat tetap dilaporkan sukses. Fungsi ini belum diaudit secara menyeluruh. Fungsi **TIDAK** mengubah `public.users.role`, tidak menyentuh `enrollments`, dan tidak menyentuh `video_access`. Kegagalan `logAction` diabaikan. |
| **EP-13** | Direct Batch Mutations<br>(`batches/[batchId]/page.tsx:159, 386, 427`) | Halaman Manajemen Detail Batch | **Browser Client Supabase** (`createClient()`) menggunakan token sesi admin langsung dari peramban. | 1. Siswa keluar: `enrollments.update({ status: 'mengundurkan diri' })`<br>2. Tambah siswa: `enrollments.insert(enrollmentsToInsert)`<br>3. Mentor: `batch_mentors.delete()`, lalu `insert` | **Client-Side DML Non-Atomik:** Mutasi langsung dari browser melewati batas Server Action. Menembus kontrol aplikasi; jika draf migrasi 000005/000007 belum dipasang di database, authenticated user berpotensi mengeksekusi IUD luas. |

---

## 3. Temuan Audit Kegagalan Parsial & Celah Integritas (Findings by ID)

### SEC-P13-01: Over-Revocation Fallback Menimpa Pendaftaran Sah Sumber Lain (Tinggi)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:625–673`
- **Tingkat Keparahan:** Tinggi (*Severity: High*)
- **Bukti Sumber:**
  ```typescript
  // actions.ts:627-639; potongan disingkat
  if (!updatedEnrolls || updatedEnrolls.length === 0) {
    const { data: ord } = await supabase
      .from('checkout_orders')
      .select('user_id, program_id')
      .eq('id', orderId)
      .single()

    if (ord?.user_id && ord?.program_id) {
      const { data: mp } = await supabase
        .from('marketing_programs')
        .select('lms_program_id')
        .eq('id', ord.program_id)
        .single()
      // ... [pembacaan progBatches dan pemetaan batchIds diabaikan] ...
      // actions.ts:647-656
      const batchIds = (progBatches || []).map(b => b.id)
      if (batchIds.length > 0) {
        const { error: fbErr } = await supabase
          .from('enrollments')
          .update({
            status: 'nonaktif' as any,
            status_reason: statusReason,
          })
          .eq('user_id', ord.user_id)
          .in('batch_id', batchIds)
          .eq('status', 'aktif')
  ```
- **Pemodelan Ancaman (*Threat Model*) & Skenario Kegagalan Deterministik:**
  1. *Keberadaan Pesanan B:* Meskipun Item 12 memblokir repurchase/downgrade jika riwayat `confirmed` atau `paid` pada program sama memiliki rank setara atau lebih tinggi (upgrade sah tetap diizinkan), skenario pesanan B tetap dapat terjadi pada:
     - Siswa yang terdaftar melalui pendaftaran manual admin (`addManualStudent`) atau impor massal (`processBulkImport`), di mana siswa tidak memiliki riwayat pesanan di `checkout_orders`. Siswa ini dapat membuat pesanan mandiri baru (Order B) melalui antarmuka web.
     - Pesanan pending historis yang dibuat sebelum penegakan guard Item 12 atau dibuat sebelum pesanan lain dikonfirmasi.
  2. *Pemicuan Penolakan:* Administrator membuka Order B dan memutuskan untuk menolak (`status = 'rejected'`) atau membatalkannya (`status = 'cancelled'`).
  3. *Eksekusi Kode:* Langkah 1 (`actions.ts:604–612`) mencari enrollment berdasarkan `checkout_order_id = Order B.id`. Karena Order B belum pernah disetujui, kueri menghasilkan 0 baris (`updatedEnrolls = []`).
  4. *Aktivasi Fallback Destruktif:* Cabang fallback (`actions.ts:627–673`) aktif. Sistem mencari semua batch di bawah program marketing yang bersangkutan, lalu mengeksekusi `UPDATE enrollments SET status = 'nonaktif'` untuk SEMUA enrollment aktif milik siswa tersebut pada batch-batch tersebut.
  5. **Dampak Integritas:** Pendaftaran kelas sah milik siswa yang berasal dari penugasan manual admin atau pesanan terdahulu seketika dicabut dan dimatikan secara sepihak.
- **Status Efek Basis Data:** *Committed* (Perubahan status enrollment sah langsung permanen di DB).
- **Pelanggaran Invariant:** Sumber tidak valid (Pesanan B yang ditolak) **DILARANG** mencabut hak akses sah yang bersumber dari entitas valid A. Kompensasi luas berbasis `user_id` + `program_id` tanpa bukti relasi kausal (*provenance*) melanggar prinsip isolasi hak akses.

---

### SEC-P13-02: Non-Atomisitas, Ketidakpastian Jaringan, & False Success pada `updateOrderStatus` (Tinggi)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:592–684`
- **Tingkat Keparahan:** Tinggi (*Severity: High*)
- **Bukti Sumber:**
  ```typescript
  // actions.ts:592-598: Pencabutan video access (error diabaikan)
  updateData.access_granted = false
  await supabase
    .from('video_access')
    .update({ is_active: false })
    .eq('order_id', orderId)

  // actions.ts:607-672: Pencabutan enrollment (checkout_order_id & fallback)
  // ... [kode pencabutan enrollment dijalankan] ...

  // actions.ts:676-684: Update status pesanan terakhir
  const { error } = await supabase
    .from('checkout_orders')
    .update(updateData)
    .eq('id', orderId)

  if (error) {
    console.error('updateOrderStatus error:', error)
    return { success: false, error: error.message }
  }
  ```
- **Skenario Kegagalan vs Ketidakpastian (*Failure vs Uncertainty*):**
  1. *Acknowledged Error pada Langkah Terakhir:* Jika pembaruan `checkout_orders` menghasilkan error terkonfirmasi (misalnya SQL constraint violation atau lock timeout), fungsi mengembalikan `{ success: false, error: error.message }`. Pada skenario ini, status pesanan di database **tetap berada pada status sebelum request dijalankan (tidak diketahui sampai dibaca ulang dari DB)**. Namun, pencabutan `video_access` dan `enrollments` hanya terjadi jika mutasi-mutasi sebelumnya berhasil; jika mutasi sebelumnya berhasil dan langkah terakhir gagal, akses pengguna telah terlanjur dimatikan (*partial failure state*).
  2. *Timeout / Ambiguous Transport Error:* Jika koneksi jaringan terputus saat request update `checkout_orders` dikirim ke PostgREST, klien Node.js melempar eksepsi atau me-resolve error transport. Basis data PostgreSQL mungkin telah meng-commit update status pesanan, atau mungkin belum memprosesnya sama sekali (*status unknown*). Menangani kondisi ini seolah-olah data pasti belum berubah adalah kekeliruan fatal.
  3. *Celah Baris Nol Terdampak (*Zero Affected Rows / False Success*):* Baris 676 tidak menyertakan `.select('id')` dan tidak memeriksa apakah ada baris yang diperbarui. Jika `orderId` tidak ditemukan di tabel `checkout_orders`, PostgREST mengembalikan HTTP 200 dengan 0 baris terdampak dan `error = null`. Pada baris 688, kueri `ord` mencari pesanan dengan `orderId` tersebut dan menghasilkan `null`. Karena `ord?.user_id` bernilai `false`, **sistem tidak mengirim notifikasi apapun**. Fungsi langsung me-revalidate cache pada baris 715–718 dan mengembalikan `{ success: true }` (*False Success tanpa notifikasi*).
- **Status Efek Basis Data:** *Committed Partially / False Success on Zero Rows*.

---

### SEC-P13-03: Pemisahan Batas Transaksi, Pengabaian Error, & Overwrite Provenance pada `confirmCheckoutOrder` (Tinggi)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:757–808`
- **Tingkat Keparahan:** Tinggi (*Severity: High*)
- **Bukti Sumber:**
  ```typescript
  // actions.ts:757-767: Transaksi RPC Internal Selesai & Commit di Sini
  const { error } = await supabase.rpc('confirm_checkout_order', { ... })
  if (error) {
    console.error('confirmCheckoutOrder error:', error)
    return { success: false, error: error.message }
  }

  // actions.ts:768-779: Update status paid di luar transaksi RPC
  if (targetStatus === 'paid') {
    const adminClient = await createAdminClient()
    await adminClient
      .from('checkout_orders')
      .update({
        status: 'paid',
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId) // Nilai kembalian { data, error } TIDAK DITANGKAP
  }

  // actions.ts:783-808: Redundant updates di luar RPC
  const { data: fullOrderData } = await supabase
    .from('checkout_orders')
    .select('user_id, program_id, tier_type, program_name, tier_label')
    .eq('id', orderId)
    .single()

  if (fullOrderData) {
    if (requiresEnrollment(fullOrderData.tier_type) && fullOrderData.user_id) {
      await supabase
        .from('users')
        .update({ role: 'siswa' })
        .eq('id', fullOrderData.user_id)
        .is('role', null) // Error kueri diabaikan
    }

    const videoTier = getVideoTier(fullOrderData.tier_type)
    await grantVideoAccess({
      userId: fullOrderData.user_id,
      programId: fullOrderData.program_id,
      tier: videoTier as 'junior' | 'expert',
      orderId: orderId,
      notes: 'Auto-granted from checkout confirmation',
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
      updateOrderStatusToPaid: false,
    }) // Nilai kembalian { success, error } diabaikan
  ```
- **Skenario Deterministik Penurunan Tier & Penimpaan Provenance (Expert ke Junior):**
  1. *Kondisi Awal:* Siswa telah memiliki hak akses video aktif ber-tier `'expert'` pada **kunci `(user_id, program_id)` yang persis sama** dengan pesanan junior berikutnya, misalnya dari pesanan expert terdahulu. Grant manual dengan ID program LMS berbeda tidak memenuhi prasyarat ini tanpa pemetaan yang terbukti.
  2. *Pesanan Junior Dikonfirmasi:* Siswa memiliki pesanan ber-tier `'junior'` yang menunggu konfirmasi (misalnya pesanan pending historis atau pembelian materi tambahan). Admin mengonfirmasi pesanan junior tersebut melalui `confirmCheckoutOrder`.
  3. *Perilaku Baseline RPC SQL:* Pada `01_public_schema_baseline.sql:403–413`, RPC mengeksekusi:
     ```sql
     ON CONFLICT (user_id, program_id) DO UPDATE SET
       tier = CASE WHEN EXCLUDED.tier = 'expert' THEN 'expert' ELSE public.video_access.tier END,
       order_id = EXCLUDED.order_id,
       expires_at = COALESCE(EXCLUDED.expires_at, public.video_access.expires_at), ...
     ```
     Karena pesanan baru ber-tier `'junior'`, klausul `CASE` mempertahankan tier `'expert'` yang sudah ada, dan `COALESCE` mempertahankan tanggal kedaluwarsa (`expires_at`) yang sudah tersimpan. Namun dicatat bahwa RPC baseline itu sendiri **sudah menimpa** `order_id = EXCLUDED.order_id` ke ID pesanan junior.
  4. *Regresi Redundan pada Server Action Node.js:* Setelah RPC selesai, baris 797 memanggil `getVideoTier('junior')` yang menghasilkan string `'junior'`. Fungsi tersebut memanggil `grantVideoAccess` (`actions.ts:981–995`) yang mengeksekusi **raw PostgREST upsert**:
     ```typescript
     await supabase.from('video_access').upsert({
       user_id: params.userId,
       program_id: params.programId,
       tier: 'junior',
       order_id: params.orderId ?? null,
       expires_at: params.expiresAt ?? null, // Bernilai null jika params.expiresAt undefined!
       ...
     }, { onConflict: 'user_id,program_id' })
     ```
     Raw upsert ini tidak memiliki klausul `CASE` dan tidak memiliki `COALESCE`. Akibatnya:
     - Tier `'expert'` siswa yang berhasil dipertahankan oleh RPC **seketika diturunkan (*downgraded*) menjadi `'junior'`**.
     - Tanggal kedaluwarsa (`expires_at`) yang dipertahankan oleh RPC **dihapus menjadi `null`** jika pesanan junior tidak menyertakan tanggal kedaluwarsa.
     - Batasan `UNIQUE(user_id, program_id)` pada basis data tetap dipertahankan oleh PostgreSQL, namun atribut tier dan expiry baris tersebut mengalami korupsi data.
  5. *Dua Cabang Kegagalan pada Update Status Paid:*
     - **Cabang A (Resolve Error Object Diabaikan):** Pada baris 772, kueri `adminClient.from('checkout_orders').update(...)` me-resolve objek `{ data, error }`. Kode sama sekali tidak memeriksa objek kembalian ini. Jika PostgREST mengembalikan error database, error ditelan dan fungsi tetap mengembalikan `{ success: true }` (*False Success*).
     - **Cabang B (Transport / Network Exception):** Jika terjadi pemutusan soket atau timeout, eksepsi ditangkap oleh `catch (err)` di baris 831, mengembalikan `{ success: false, error: 'Terjadi kesalahan server.' }` (*False Failure / Ambiguous State*, padahal RPC telah commit). Pengguna tidak boleh diberitahu bahwa transaksi di-rollback secara total.
- **Klarifikasi Bukti Hak Akses:** Kegagalan pada panggilan redundan `grantVideoAccess` di luar RPC **tidak membuktikan** bahwa pengguna kehilangan akses video, karena RPC database internal telah memberikan akses video pada langkah sebelumnya. Namun, pemanggilan redundan ini merupakan cacat integritas nyata di lapisan aplikasi.

---

### SEC-P13-04: Keterbatasan Skema Tunggal & Risiko Overwrite Provenance pada Upgrade di Baseline RPC (Tinggi)
- **Lokasi Kode:** `docs/staging/01_public_schema_baseline.sql:328–372`
- **Tingkat Keparahan:** Tinggi (*Severity: High*)
- **Bukti Sumber:**
  ```sql
  -- 01_public_schema_baseline.sql:329-372; komentar sumber disingkat
  SELECT id, tier INTO v_enroll, v_old_tier 
  FROM public.enrollments
  WHERE user_id = v_order.user_id AND batch_id = p_batch_id;

  IF v_enroll IS NULL THEN
    INSERT INTO public.enrollments (
      user_id, batch_id, status, enrollment_source, checkout_order_id, tier
    ) VALUES (
      v_order.user_id, p_batch_id, 'aktif', 'marketing', p_order_id, v_order.tier_type
    )
    RETURNING id INTO v_enroll;
  ELSE
    v_new_rank := CASE v_order.tier_type
                    WHEN 'expert' THEN 2
                    WHEN 'complete' THEN 3
                    WHEN 'bootcamp' THEN 4
                    ELSE 1
                  END;
    v_old_rank := CASE v_old_tier
                    WHEN 'expert' THEN 2
                    WHEN 'complete' THEN 3
                    WHEN 'bootcamp' THEN 4
                    ELSE 1
                  END;

    IF v_new_rank > v_old_rank THEN
      UPDATE public.enrollments
      SET tier = v_order.tier_type
      WHERE id = v_enroll;

      INSERT INTO public.audit_logs (
        user_id, action_type, entity_type, entity_id, old_values, new_values
      ) VALUES (
        auth.uid(),
        'tier_upgrade',
        'enrollment',
        v_enroll,
        jsonb_build_object('tier', v_old_tier),
        jsonb_build_object('tier', v_order.tier_type, 'order_id', p_order_id)
      );
    END IF;
  END IF;
  ```
- **Analisis Kritis Sumber Database Baseline:**
  1. *Risiko Verifikasi Otomatis pada Legacy NULL (`ELSE 1`):*
     Pada perhitungan `v_old_rank`, nilai legacy `v_old_tier = NULL` jatuh ke dalam cabang `ELSE 1`. Jika tier pesanan baru adalah `'expert'` (rank 2), `'complete'` (rank 3), atau `'bootcamp'` (rank 4), kondisi `v_new_rank > v_old_rank` menghasilkan nilai `true`. Akibatnya, enrollment legacy yang seharusnya berstatus *unverified* secara otomatis dipromosikan ke tier baru tanpa verifikasi staf eksplisit. Ini bertentangan dengan kebijakan fail-closed canonical tier pada Item 4B (`ENROLLMENT_TIER_FAIL_CLOSED_SECURITY.md`).
  2. *Analisis Penguncian Baris (*Row Locking*):*
     Baris `checkout_orders` dikunci menggunakan `FOR UPDATE` pada baris 277. Pada baris 357–359, pernyataan `UPDATE public.enrollments SET tier = ...` secara implisit mengunci baris enrollment target pada saat UPDATE dieksekusi. Namun, kueri awal `SELECT id, tier INTO v_enroll, v_old_tier FROM public.enrollments ...` pada baris 329–331 **TIDAK MENGGUNAKAN** klausa `FOR UPDATE`. Transaksi konkuren yang memproses pesanan berbeda untuk siswa yang sama pada batch yang sama dapat membaca rank lama yang basi (*stale rank read*), mengakibatkan *lost update* atau kalkulasi tier upgrade yang terlewat.
  3. *Klarifikasi Jejak Audit (*Audit Trace*):*
     Jejak audit tidak hilang secara total. Pada upgrade tier, `audit_logs.new_values` memuat `order_id` secara eksplisit (baris 361–371). Audit konfirmasi terpisah memakai `entity_id = p_order_id` dan menyimpan `enrollment_id` di `new_values` (baris 455–469). Jadi tidak seluruh jejak pesanan hilang, meski satu FK enrollment belum merepresentasikan seluruh sumber hak.
  4. *Keterbatasan Model Relasi Single-Parent & Bahaya Rebind:*
     - **Bahaya Solusi Rebind Sederhana:** Jika sistem secara naif mengupdate `checkout_order_id = p_order_id` ke Order Baru, relasi enrollment dengan Order Lama (atau sumber pendaftaran manual aslinya) akan terhapus. Jika Order Baru di kemudian hari dibatalkan atau diminta refund, pencabutan berbasis Order Baru akan mematikan hak akses yang awalnya dibeli secara sah melalui Order Lama.
     - **Bahaya Pengaktifan Status Otomatis:** Jika siswa sebelumnya berstatus `'nonaktif'` atau `'mengundurkan diri'` karena sanksi kedisiplinan administratif, pembayaran pesanan baru tidak boleh serta-merta menimpa status tersebut menjadi `'aktif'` tanpa keputusan otorisasi rekonsiliasi yang sah.
- **Status Efek Basis Data:** *Committed with Single-Source Reference Limitation*.

---

### SEC-P13-05: State Parsial Bertahap (*Multi-Phase States*) pada Provisi Siswa & Staf Manual (`addManualStudent` & `createInternalUser`) (Tinggi)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/students/actions.ts:30–110` & `src/app/(lms)/(dashboard)/admin/users/actions.ts:61–95`
- **Tingkat Keparahan:** Tinggi (*Severity: High*)
- **Dekomposisi Fase State Provisi Siswa Manual (`addManualStudent`):**
  Alur pendaftaran siswa manual berjalan dalam 5 fase berturutan:
  - **Fase 1 (GoTrue Auth Creation - baris 30):** Akun dibuat di `auth.users`. Di database PostgreSQL, pemicu `handle_new_user` dieksekusi secara otomatis oleh koneksi internal GoTrue.
    *Kondisi Profil:* Jika migrasi draf 000003 aktif, baris pada `public.users` terbuat dengan `role = NULL`. Pada database live yang skemanya belum terverifikasi, status peran awal bergantung pada trigger aktif. Transport outcome pada fase ini bersifat unknown jika jaringan putus.
  - **Fase 2 (Batch Lookup - baris 48):** Membaca `batches.program_id`. Jika batch tidak ditemukan atau kueri error:
    *State bersyarat:* Jika pembuatan Auth/profil sebelumnya diakui berhasil, akun/profil sudah ada dan belum ada insert enrollment dari operasi ini. Respons transport yang terputus tidak membuktikan state akhir.
  - **Fase 3 (Enrollment Insertion - baris 59):** Menyisipkan baris ke tabel `enrollments`. Pada penolakan SQL terkonfirmasi, insert ini tidak tersimpan. Pada timeout/DB tidak terjangkau dari klien, outcome insert **UNKNOWN**, bukan otomatis enrollment kosong.
  - **Fase 4 (Conditional Role Promotion - baris 72–97):** Menjalankan `UPDATE users SET role = 'siswa' WHERE id = userId AND role IS NULL`.
    *Penanganan Baris Nol Terdampak (baris 83–97):* Jika `updatedRoleUsers.length === 0`, kode membaca ulang profil via `existingProfile` (baris 84–88). Jika `existingProfile.role` bernilai non-null (misalnya akun sudah berstatus `'admin'`, `'mentor'`, atau `'siswa'`), kode **menerima keadaan tersebut dan tidak melempar error**. Kode **hanya melempar error** jika terjadi `profileErr`, profil tidak ditemukan, atau `existingProfile.role === null`.
    *State jika Throw:* Akun Auth ada, profil ada, **ENROLLMENT SUDAH TERSIMPAN DAN BERSTATUS AKTIF**, video access belum ter-upsert.
  - **Fase 5 (Video Access Upsert - baris 100–110):** Upsert ke `video_access`. Nilai return `{ error }` diabaikan sepenuhnya (*silent error*).
- **Analisis Pemblokiran Pengulangan (*Retry Lockout*):**
  Jika terjadi kegagalan pada Fase 2, 3, atau 4 (kondisi role tetap null), fungsi mengembalikan `{ success: false, error: ... }`.
  Ketika administrator mencoba menginput ulang form pendaftaran dengan alamat email yang sama, Fase 1 memanggil `auth.admin.createUser`. GoTrue Auth menolak request dengan pesan: `"A user with this email already exists"`.
  Admin **terblokir pada endpoint pendaftaran bertipe create-only ini**. Pendaftaran tidak dapat diselesaikan melalui UI ini tanpa mekanisme rekonsiliasi.
- **Karakteristik Khusus `createInternalUser` (`users/actions.ts:40–98`) & Penanganan Audit Log:**
  Pada pembuatan staf internal (`createInternalUser`):
  - Akun Auth dibuat di baris 61.
  - Peran diupdate ke `users.role = role` di baris 82. Peran akun mungkin sudah diset oleh pemicu legacy di database target.
  - Baris 92 memanggil `logAction('admin', 'Pembuatan Akun Staf', ...)`.
  - Berdasarkan pembacaan kode sumber `src/utils/logger-actions.ts:7–75`, fungsi `logAction` membungkus seluruh operasinya dalam `try ... catch` dan **selalu me-resolve `{ success: false }`** jika terjadi kegagalan filesystem internal. Fungsi tersebut **tidak melempar eksepsi**.
  - Pada baris 92 `users/actions.ts`, pemanggil `await logAction(...)` tidak memeriksa nilai return kembalian. Dengan demikian, jika pencatatan audit log ke filesystem `src/data/audit_logs.json` gagal, proses **tidak menghasilkan eksepsi atau false failure**. Akun staf dan peran database tetap berhasil di-commit di basis data, namun catatan audit log di filesystem hilang (*missing audit record*), dan fungsi mengembalikan sukses. Pesan sukses pada baris 97 juga mengekspos penggunaan sandi bawaan literal.
- **Prinsip Rekonsiliasi yang Sah (*Safe Reconciliation Rules*):**
  1. **Larangan Elevasi Otomatis Berbasis Email:** Sistem **DILARANG KERAS** secara otomatis menaikkan hak akses suatu akun yang sudah ada menjadi staf atau siswa hanya karena emailnya cocok dengan form input. Email hanya petunjuk pencarian (*lookup hint*), bukan bukti otorisasi.
  2. **Identifikasi Kanonikal & Otoritas Sesi:** Rekonsiliasi wajib memvalidasi sesi admin aktif, mencocokkan ID pengguna kanonikal target eksplisit, tindakan resume yang dikonfirmasi admin secara sadar, serta memeriksa guard state yang diharapkan (*expected state guard*).
  3. **Perlindungan Akun Staf:** Akun yang sudah memiliki peran `admin` atau `mentor` tidak boleh disentuh atau di-downgrade.
  4. **Larangan Hapus Akun & Reset Sandi Otomatis:** Sistem dilarang menghapus akun Auth secara sepihak atau me-reset kata sandi tanpa permintaan resmi pengguna.

---

### SEC-P13-06: Asimetri Provisi Akses Materi & Mismatch Namespace Program ID (`processBulkImport` vs `addManualStudent`) (Sedang)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/students/import/actions.ts:114–165` vs `students/actions.ts:100–110` vs `src/lib/access-tier.server.ts:24–80`
- **Tingkat Keparahan:** Sedang (*Severity: Medium / Provisioning Asymmetry*)
- **Evaluasi Hak Akses Konsumen (*Consumer Entitlement Audit*):**
  Berdasarkan penelusuran modul otorisasi server `requireCapability` (`src/lib/access-tier.server.ts:24–80`):
  Pengguna dengan enrollment aktif yang memiliki tier kanonikal valid (`expert`, `complete`, `bootcamp`) dievaluasi memiliki kapabilitas `video_materi: 'granted'` secara langsung melalui matriks tier (`src/lib/access-tier.ts:40–70`). Di level resolver kapabilitas ini, tidak terbukti adanya pemblokiran materi video secara umum (*no demonstrated general denial*).
  Namun demikian, analisis ini **tidak mengklaim seluruh pembaca video di aplikasi pasti aman**. Konsumen atau halaman yang mengeksekusi kueri mentah langsung ke tabel `video_access` berdasarkan ID program marketing tetap berada di luar jaminan `requireCapability` (merupakan fokus audit lanjutan domain Item 15).
- **Mismatch Namespace Program ID:**
  Pada `addManualStudent` (`students/actions.ts:100–110`), sistem meng-upsert baris ke `video_access` menggunakan:
  `program_id: batchData.program_id` (merupakan **UUID Program LMS** dari tabel `batches`).
  Sebaliknya, pada alur konfirmasi pesanan (`confirm_checkout_order`), `program_id` yang ditulis ke `video_access` adalah `v_order.program_id` (merupakan **ID Program Marketing**).
  Tabel `video_access` memiliki batasan unik `UNIQUE(user_id, program_id)`. Terjadi **ketidaksinkronan namespace** antara UUID program LMS dan ID program marketing.
- **Rekomendasi Terkendali:** Penambahan entri `video_access` pada `processBulkImport` **TIDAK BOLEH** dilakukan secara sembarangan sebelum dilakukan pemetaan relasi yang jelas antara ID program marketing dan UUID program LMS. Pemberian baris video access tanpa pemetaan berisiko merusak tabel hak akses mandiri.

---

### SEC-P13-07: Perilaku Ekspor Server Action `grantVideoAccess` pada Penulisan Status Pesanan (Sedang)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:1002–1011`
- **Tingkat Keparahan:** Sedang (*Severity: Medium*)
- **Bukti Sumber & Caller Audit:**
  Pencarian menyeluruh di seluruh codebase (`grep -rn "grantVideoAccess" src/`) menunjukkan bahwa fungsi ini hanya dipanggil secara internal di `actions.ts:800` (dengan parameter `updateOrderStatusToPaid: false`). Tidak ada elemen antarmuka atau checkbox di `orders/page.tsx` yang memanggil fungsi ini dengan `updateOrderStatusToPaid: true`.
  Namun demikian, fungsi ini merupakan **Exported Server Action** yang dapat diakses melalui endpoint RPC Next.js.
  ```typescript
  // actions.ts:1002-1011
  if (params.orderId && params.updateOrderStatusToPaid) {
    await supabase
      .from('checkout_orders')
      .update({
        status: 'paid',
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.orderId) // Nilai return tidak ditangkap
  }
  ```
- **Analisis Kegagalan Zero-Rows:**
  Jika pemanggil mengirimkan UUID pesanan yang valid secara format tetapi tidak ditemukan, UPDATE dapat menghasilkan 0 baris terdampak serta `error = null`. ID berformat tidak valid dapat menghasilkan error cast/validasi, bukan zero rows; hasil error itu juga diabaikan oleh kode. Kode tidak memeriksa jumlah baris yang diperbarui. Hak akses video pada `video_access` telah terlanjur di-upsert, pembaruan status pesanan tidak terjadi sama sekali, dan fungsi mengembalikan `{ success: true }` (*False Success*).

---

### SEC-P13-08: Pengabaian Error Kueri & Masalah Unik pada Penugasan Mentor (`assignBatchesToMentor`) (Sedang)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/users/actions.ts:180–216` & `src/app/(lms)/(dashboard)/admin/mentors/actions.ts:74–110`
- **Tingkat Keparahan:** Sedang (*Severity: Medium*)
- **Bukti Sumber:**
  ```typescript
  // users/actions.ts:180-184
  const { data: currentAssignments } = await supabaseAdmin
    .from('batch_mentors')
    .select('batch_id')
    .eq('mentor_id', mentorId) // Error { error } TIDAK DITANGKAP

  const currentBatchIds = currentAssignments?.map(a => a.batch_id) || []

  // users/actions.ts:186-212
  const toRemove = currentBatchIds.filter(id => !batchIds.includes(id))
  const toAdd = batchIds.filter(id => !currentBatchIds.includes(id))

  if (toRemove.length > 0) {
    const { error: deleteError } = await supabaseAdmin
      .from('batch_mentors').delete().eq('mentor_id', mentorId).in('batch_id', toRemove)
    if (deleteError) throw deleteError
  }

  if (toAdd.length > 0) {
    const newAssignments = toAdd.map(batchId => ({ mentor_id: mentorId, batch_id: batchId }))
    const { error: insertError } = await supabaseAdmin
      .from('batch_mentors').insert(newAssignments)
    if (insertError) throw insertError
  }
  ```
- **Skenario Kegagalan Deterministik:**
  1. *Pengabaian Error Kueri:* Pada baris 180, kueri `currentAssignments` tidak mendestrukturisasi `{ error }`. Jika terjadi kegagalan pembacaan basis data, `currentAssignments` bernilai `undefined`, dan `currentBatchIds` jatuh ke nilai default array kosong `[]`.
  2. *Tabrakan Constraint Unik:* Karena `currentBatchIds` kosong, array `toAdd` menganggap seluruh `batchIds` sebagai penugasan baru. Ketika sistem mencoba menjalankan `insert(newAssignments)`, PostgreSQL melempar exception pelanggaran primary key / unique constraint karena batch tersebut sebenarnya sudah terdaftar untuk mentor tersebut.
  3. *Kegagalan Parsial Hapus-Lalu-Tambah:* Jika kueri pembacaan berhasil dan `toRemove` berhasil dihapus, namun kueri `insert(newAssignments)` gagal (misal salah satu batchId tidak valid), assignment dalam `toRemove` telah terhapus tanpa rollback otomatis; assignment yang tidak termasuk `toRemove` tidak otomatis hilang. Panggilan `logAction` pada baris 216 juga diabaikan return-nya.

---

### SEC-P13-09: Pengabaian Error Kueri pada Siklus Impor Massal (`processBulkImport`) (Sedang)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/students/import/actions.ts:50–60, 75–80, 98–105, 175–183`
- **Tingkat Keparahan:** Sedang (*Severity: Medium*)
- **Bukti Sumber & Celah Pengabaian Error:**
  1. *Pengabaian Error Inisialisasi Job (baris 50–60):* Kueri pembuatan job `bulk_import_jobs.insert(...)` mendestrukturisasi `jobError`, namun tidak pernah memeriksa nilainya (`if (jobError)` tidak ada). Jika tabel job gagal diisi, proses impor tetap berjalan tanpa pencatatan job ID.
  2. *Pengabaian Error Lookup Pengguna (baris 75–80):* Kueri `users.select('id').eq('email', student.email).single()` tidak menangkap objek `{ error }`. Jika terjadi database error sementara, `existingUser` bernilai `undefined`, sehingga sistem keliru menyimpulkan pengguna belum ada dan memanggil `auth.admin.createUser` yang berujung pada error duplikasi email.
  3. *Pengabaian Error Lookup Enrollment (baris 98–105):* Kueri `enrollments.select('id').eq('user_id', userId).eq('batch_id', batchId).single()` tidak memeriksa `{ error }`. Jika error terjadi, kueri insert enrollment di baris 114 dipaksa berjalan dan menabrak batasan unik.
  4. *Kegagalan Promosi Memblokir Coba-Ulang Impor:* Jika baris ke-K berhasil membuat enrollment di baris 114, namun kueri promosi peran di baris 128 gagal, loop mencatat baris tersebut sebagai error. Ketika admin mengimpor ulang file CSV yang sama, pemeriksaan baris 98 mendeteksi bahwa enrollment sudah ada dan melempar pesan `"Siswa sudah terdaftar di batch ini."`. Rekonsiliasi impor tidak dapat diselesaikan hanya dengan menangani akun Auth duplikat.
  5. *Pengabaian Error Pembaruan Status Job (baris 175–183):* Pembaruan status akhir job pada `bulk_import_jobs.update(...)` mengabaikan nilai return error secara total.

---

### SEC-P13-10: Mutasi Langsung Peramban pada Halaman Detail Batch (Sedang)
- **Lokasi Kode:** `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx:159–160, 386–388, 427–435`
- **Tingkat Keparahan:** Sedang (*Severity: Medium / Architecture Boundary*)
- **Analisis Batas Arsitektur:**
  Halaman klien `admin/batches/[batchId]/page.tsx` mengeksekusi mutasi basis data secara langsung dari peramban menggunakan `createClient()` bawaan `@/utils/supabase/client`:
  - Baris 159–160: Menghapus dan menambah penugasan mentor (`batch_mentors`).
  - Baris 386–388: Mengubah status siswa menjadi `'mengundurkan diri'`.
  - Baris 427–435: Menyisipkan baris pendaftaran baru ke tabel `enrollments`.
- **Klarifikasi Otoritas:**
  Mutasi langsung dari browser ini memintas (*bypasses*) lapisan Server Actions, namun **tidak otomatis memintas RLS basis data**. Jika draf migrasi `000005` (guard enrollment) dan `000007` (guard batch mentor) diterapkan di PostgreSQL, kebijakan RLS akan menolak pemanggil non-admin. Namun pada basis data baseline saat ini, mutasi authenticated client masih memiliki izin yang luas. Selain itu, mutasi dari browser rentan terhadap kegagalan parsial akibat jaringan peramban yang terputus di tengah operasi multi-kueri.

---

## 4. Invariant Sistem yang Wajib Dipertahankan

Setiap perancangan perbaikan Item 13 wajib mempertahankan batas-batas invariant berikut:

1. **Otoritas Admin Otoritatif Berbasis Basis Data:** Otoritas admin diperiksa secara fail-closed langsung dari baris `public.users.role === 'admin'` menggunakan session client (`verifyMarketingAdmin`). Nilai klaim JWT atau `user_metadata` dilarang dijadikan sumber otoritas tunggal.
2. **Perlindungan Terhadap Peran Staf (*Staff Role Protection*):** Alur provisi siswa (`confirmCheckoutOrder`, `addManualStudent`, `processBulkImport`, `syncUserRoleIfEnrolled`) **DILARANG KERAS** menimpa peran akun staf (`admin` atau `mentor`) menjadi peran `'siswa'`. Seluruh mutasi promosi peran siswa wajib memakai klausa filter `.is('role', null)`.
3. **Tier Kanonikal Enrollment LMS:** Kolom `enrollments.tier` hanya mengizinkan tiga nilai kanonikal: `'expert'`, `'complete'`, dan `'bootcamp'`. Nilai `'junior'` adalah murni akses video mandiri dan **dilarang** dimasukkan ke dalam tabel `enrollments`.
4. **Perlakuan Data Warisan (Legacy NULL):** Nilai tier `NULL` pada `enrollments` berstatus *unverified*. Logika sistem dilarang menganggap NULL sebagai rank 1 secara otomatis (sebagaimana kelemahan `ELSE 1` pada baseline RPC) atau membackfill nilai tier secara massal tanpa verifikasi staf.
5. **Prinsip Non-Interferensi Provenance Hak Akses:** Pencabutan, penolakan, atau pembatalan pesanan B **DILARANG** mencabut hak sah dari pesanan A, manual admin, atau impor. Filter `checkout_order_id === orderId` adalah syarat pembatas minimal pada writer ini, **bukan bukti cukup** bahwa tidak ada sumber sah lain pada enrollment yang sama; desain multi-source masih terbuka.
6. **Larangan Penghapusan Akun Auth Otomatis (*No Automatic Auth Account Deletion*):** Jika terjadi kegagalan parsial pada alur penambahan siswa/staf manual setelah akun GoTrue Auth tercipta, sistem dilarang menjalankan auto-delete akun Auth. Penghapusan otomatis berisiko menghapus identitas sah yang terikat ke domain lain.
7. **Larangan Kompensasi Liar Tanpa Relasi Terbukti:** Dilarang menerapkan kompensasi luas (*broad compensation*) berbasis kueri `WHERE user_id = ... AND program_id = ...` tanpa filter relasi yang spesifik.

---

## 5. Matriks Kegagalan per Langkah & Kebijakan Pemulihan (Failure & Recovery Matrix)

| Alur & Langkah Operasi | Klasifikasi Kegagalan (Failure Type) | Status Efek Database Saat Gagal | Kebijakan Penanganan & Status Respons | Batas Kewenangan (Auth API vs SQL Transaction) |
|---|---|---|---|---|
| **Alur Konfirmasi Pesanan**<br>`confirmCheckoutOrder`<br>Langkah 1: RPC `confirm_checkout_order` | **Acknowledged SQL Error** (misal 42501, 22023, data not found, non-pending) | **Rollback Penuh Internal:** Tidak ada perubahan pada order, enrollment, lead, atau video di DB. | **STOP:** Kembalikan error spesifik ke admin. Status pesanan tetap pada status sebelum request (tidak diketahui sampai dibaca ulang dari DB). Retry hanya setelah otoritas, status terkini, dan prasyarat dibaca ulang; jangan menimpa keputusan konkuren. | Transaksi SQL murni di dalam PostgreSQL. ACID terjamin di level database. |
| **Alur Konfirmasi Pesanan**<br>`confirmCheckoutOrder`<br>Langkah 1: RPC `confirm_checkout_order` | **Timeout Unknown / Ambiguous HTTP** (koneksi putus saat menunggu respons RPC) | **Status Unknown:** Transaksi RPC mungkin sudah commit di Postgres, atau belum selesai. | **UNKNOWN OUTCOME:** Jangan berasumsi pesanan belum berubah. Dilarang me-retry pembatalan atau konfirmasi baru sebelum membaca ulang status pesanan (`re-read current status`). | Klien tidak dapat memastikan status transaksi tanpa pembacaan ulang otoritatif. |
| **Alur Konfirmasi Pesanan**<br>`confirmCheckoutOrder`<br>Langkah 2: Update status ke `paid` | **Resolve Error Object Diabaikan** (error DB / constraint check) | **Committed Parsial Bersyarat:** RPC yang diakui berhasil menetapkan `confirmed` dan video; enrollment baru dibuat aktif hanya pada cabang insert, sedangkan enrollment lama tidak otomatis diaktifkan dan junior tidak memiliki enrollment. Penolakan SQL update `paid` tidak membatalkan RPC. | **FALSE SUCCESS:** Sistem mengabaikan error dan melaporkan sukses. Rekomendasi: satukan penetapan status ke dalam RPC atomik. | Panggilan PostgREST terpisah di luar transaksi RPC. |
| **Alur Pembatalan/Penolakan**<br>`updateOrderStatus`<br>Langkah: Update status pesanan | **Zero Affected Rows** (ID pesanan tidak ditemukan di database) | **Tidak Ada Perubahan:** 0 baris terupdate, `ord` lookup null, notifikasi tidak dikirim. | **FALSE SUCCESS:** Sistem me-revalidate cache dan melaporkan sukses tanpa notifikasi. Kebijakan: wajib verifikasi baris terdampak (`data.length > 0`). | Operasi PostgREST tunggal. |
| **Alur Pembatalan/Penolakan**<br>`updateOrderStatus`<br>Langkah: Pencabutan enrollment | **Zero Affected Rows** via `checkout_order_id` | **Aman (No-op Enrollment):** Tidak ada enrollment yang tertaut ke pesanan ini. | **NO-OP ENROLLMENT (HAPUS FALLBACK PROGRAM):** Nol baris enrollment tertaut adalah no-op untuk enrollment, BUKAN membatalkan transisi status pesanan (pesanan junior sah tidak memiliki enrollment). Hentikan pencabutan tanpa kueri fallback. | Isolasi provenance: Ketiadaan baris tertaut bukan izin untuk mencari target lain. |
| **Alur Pembatalan/Penolakan**<br>`updateOrderStatus`<br>Langkah: Update `checkout_orders` | **Acknowledged Error / Lock Timeout** setelah akses dicabut | **Status Rusak Bersyarat:** Hak akses dicabut jika mutasi sebelumnya sukses; status pesanan tetap pada status sebelum request. | **FALSE FAILURE & DESINKRONISASI:** Rekomendasi: satukan operasi penolakan dan pencabutan hak akses ke dalam RPC database atomik. | Mutasi berurutan tanpa transaksi SQL adalah anti-pattern. |
| **Alur Tambah Siswa Manual**<br>`addManualStudent`<br>Fase 1: GoTrue `createUser` | **Acknowledged Auth Error** (format email salah) | **Kosong:** Tidak ada baris akun Auth atau database yang tercipta. | **STOP:** Kembalikan pesan validasi ke admin. Form input dapat diperbaiki. | Panggilan jaringan eksternal ke GoTrue Auth API. |
| **Alur Tambah Siswa Manual**<br>`addManualStudent`<br>Fase 4: Role promotion update | **Acknowledged SQL Error** (DB error / constraint) | **Orphaned State Parsial:** Akun Auth ada, profil ada, **enrollment aktif sudah tersimpan**, video kosong. | **RECONCILE IDEMPOTEN:** Admin terblokir saat retry ("user already exists"). Alur rekonsiliasi harus mendeteksi bahwa enrollment sudah ada dan hanya mempromosikan role yang tertunda. | Multi-query lintas Auth API dan PostgREST. |
| **Alur Impor Massal**<br>`processBulkImport`<br>Langkah: Promosi role siswa ke-K | **Acknowledged SQL Error** pada baris siswa ke-K | **Tersimpan Parsial:** Akun dan enrollment siswa ke-K tersimpan, namun role tetap NULL. Siswa lain tidak terpengaruh. | **LOG & RECONCILE:** Catat kegagalan pada log job. Saat re-impor, alur harus mampu melanjutkan promosi role siswa yang sudah memiliki enrollment tanpa melempar error duplikasi. | Pemrosesan baris individual dalam batch job. |
| **Alur Penugasan Mentor**<br>`assignBatchesToMentor`<br>Langkah: Kueri assignment saat ini | **Swallowed Error** pada `select` assignment | **Inkonsistensi Logika:** `currentAssignments` error ditelan, `currentBatchIds` kosong. | **STOP:** Jika pembacaan awal error, lempar eksepsi! Jangan lanjutkan ke langkah hapus atau tambah. | Multi-query REST. |

---

## 6. Rekomendasi Arsitektur & Rencana Perbaikan Bertahap (P13-A1 s/d P13-D3)

Perbaikan arsitektur Item 13 dibagi menjadi sub-paket terkecil yang terisolasi. Seluruh berkas migrasi database yang diusulkan di bawah ini merupakan **nama kandidat masa depan (*hypothetical future migrations*)** yang memerlukan izin tersendiri, bukan kontrak yang sudah ada saat ini.

```
┌────────────────────────────────────────────────────────────────────────┐
│ P13-A1: Eliminasi Over-Revocation Fallback di updateOrderStatus        │
│ (REKOMENDASI LINGKUP TERBATAS BERIKUTNYA — Aplikasi Saja, Tanpa DDL)   │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│ P13-A2: [Draf DDL Masa Depan] RPC Atomik Pembatalan & Penolakan        │
│ (cancel_or_reject_checkout_order — Menyatukan Mutasi Destruktif di DB) │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│ P13-B1: Pembersihan Mutasi Redundan pada confirmCheckoutOrder          │
│ (Menghapus Panggilan Ganda Role, Video, dan Notifikasi di Node.js)     │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│ P13-B2 & B3: [Draf DDL Masa Depan] Ekstensi RPC Status Paid & Multi-Src│
│ (Parameter Target Status & Model Relasi Provenance Upgrade)            │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│ P13-C1 & C2: Rekonsiliasi Idempoten Siswa Manual & Audit Impor Massal  │
│ (Menghilangkan Lockout Akun Auth & Sinkronisasi Error-Handling)        │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│ P13-D1 s/d D3: Transaksionalitas Mentor & Relokasi Client Batch DML   │
│ (Penanganan Error Mentor, Relokasi ke Server Action, RPC Mentor Atomik)│
└────────────────────────────────────────────────────────────────────────┘
```

---

### Rincian Rencana Paket Patch

#### 1. P13-A1: Eliminasi Over-Revocation Fallback & Verifikasi Baris pada `updateOrderStatus`
- **Fokus Masalah:** SEC-P13-01 dan celah Zero-Rows pada SEC-P13-02.
- **Berkas Target:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`
- **Tindakan Perubahan Minimal:**
  1. Hapus total seluruh blok fallback kueri program dan batch (`actions.ts:625–673`).
  2. Batasi pencabutan enrollment HANYA pada baris yang memiliki `checkout_order_id === orderId`. Jika kueri menghasilkan 0 baris, langkah pencabutan enrollment adalah **NO-OP** (pesanan junior sah tidak memiliki enrollment; status pesanan tetap dapat bertransisi).
  3. Pada error kueri enrollment: fail-closed dan hentikan langkah berikutnya, **jangan pernah menjalankan broad fallback**. Jika kompatibilitas enum legacy tetap diperlukan, hanya error spesifik nilai enum `nonaktif` yang tidak tersedia boleh memicu satu percobaan terbatas; error transport, permission, atau lainnya bukan alasan retry.
  4. Percobaan enum legacy (`mengundurkan diri`) wajib tetap memakai `.eq('checkout_order_id', orderId)`, memeriksa error dan hasilnya, serta berhenti jika gagal. Ini bukan rollback pencabutan video yang mungkin sudah tersimpan.
  5. Tambahkan verifikasi baris terdampak pada kueri pembaruan status pesanan: sertakan `.select('id')` dan pastikan data tidak kosong. Jika 0 baris terdampak, kembalikan error pesanan tidak ditemukan (mencegah *false success*).
- **Batasan Jujur (*Explicitly Left Unresolved*):**
  - Patch P13-A1 murni bekerja di lapisan aplikasi Node.js.
  - Patch ini **TIDAK menyelesaikan** masalah non-atomisitas multi-query REST (jika koneksi putus setelah video dicabut tetapi sebelum status pesanan diupdate).
  - Patch ini **TIDAK menyelesaikan** risiko single-parent link di mana enrollment sah dari sumber A pernah ditautkan/diupgrade oleh pesanan B (pencabutan pesanan B tetap mencabut enrollment bersama tersebut). Keterikatan ID pesanan adalah syarat perlu (*necessary*), namun bukan bukti cukup (*not sufficient proof*) atas kepemilikan sumber tunggal.
  - Patch ini **TIDAK menyelesaikan** masalah enrollment legacy yang tidak memiliki relasi `checkout_order_id` (NULL). Menghapus fallback tidak menjamin perlindungan seluruh grant sah di masa lalu secara absolut.
- **Kriteria Penerimaan (*Acceptance Checks*) P13-A1:**
  1. Eksekusi pengujian fault injection pada Server Action TypeScript produksi riil (bukan mock UI):
     - Pendaftaran yang tertaut ke pesanan (`checkout_order_id === orderId`) dicabut dengan benar.
     - Pendaftaran siswa dari sumber manual admin, pesanan lain, pengguna lain, atau program lain **sama sekali tidak tersentuh**.
     - Pesanan junior tanpa enrollment bertransisi status secara sah tanpa error.
     - Pembaruan pesanan dengan ID fiktif / nol baris menghasilkan respon gagal dan tidak mengirimkan notifikasi sukses.
     - Tidak ada kueri fallback program/batch yang dipanggil sama sekali.
     - Fallback enum `mengundurkan diri` tetap terkunci pada `checkout_order_id`.
  2. Seluruh suite pengujian eksisting (`checkout-write-security`, `marketing-security`, `admin-provisioning-security`) tetap 100% lulus.

#### 2. P13-A2: [Draf DDL Masa Depan] RPC Database Atomik Pembatalan & Penolakan Pesanan
- **Fokus Masalah:** Non-atomisitas penuh SEC-P13-02.
- **Berkas Rencana (Nama Hipotesis):** `supabase/migrations/20261019000013_atomic_order_cancellation_security.sql`
- **Rancangan:** Membuat fungsi database transaksional `public.cancel_or_reject_checkout_order(p_order_id uuid, p_status text, p_reason text)`. Seluruh pernyataan SQL di dalam fungsi dieksekusi di dalam **konteks transaksi tunggal pemanggil (*caller transaction context*)** tanpa fungsi-internal BEGIN/COMMIT (PostgreSQL function standard). Mengunci baris pesanan `FOR UPDATE`, mencabut enrollment tertaut, mematikan video access, dan memperbarui status pesanan secara atomik.

#### 3. P13-B1: Pembersihan Mutasi Redundan pada Server Action `confirmCheckoutOrder`
- **Fokus Masalah:** SEC-P13-03.
- **Berkas Target:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:783–808`
- **Tindakan Perubahan:** Hapus kueri redundan update role `users`, pemanggilan ulang `grantVideoAccess`, dan pemanggilan ganda `sendInAppNotification`.
- **Prasyarat Kohor:** Penghapusan mutasi di Node.js ini **mensyaratkan verifikasi** bahwa RPC `confirm_checkout_order` yang terpasang di database adalah versi baseline yang benar-benar mengeksekusi pemberian video dan promosi peran. Jika RPC yang aktif adalah versi lama yang hilang cabangnya, Server Action wajib fail-closed.
- **Penanganan Error Status Paid:** Tangkap objek `{ error }` pada kueri update status `paid` (baris 772). Jika RPC sukses commit `confirmed` namun update status `paid` gagal, kembalikan status sukses bersyarat dengan peringatan bahwa sinkronisasi status lunas tertunda (jangan beri tahu pengguna bahwa seluruh pesanan di-rollback).

#### 4. P13-B2 & P13-B3: [Draf DDL Masa Depan] Ekstensi RPC Status Paid & Model Provenance Upgrade
- **Fokus Masalah:** SEC-P13-03, SEC-P13-04, dan eliminasi risiko `ELSE 1` pada legacy NULL.
- **Berkas Rencana (Nama Hipotesis):** `supabase/migrations/20261019000014_confirm_checkout_order_extended.sql`
- **Rancangan:**
  - Menambahkan parameter `p_target_status text DEFAULT 'confirmed'` pada RPC `confirm_checkout_order` sehingga penetapan status `paid` terjadi di dalam transaksi atomik SQL.
  - Memperbaiki penanganan legacy NULL: tolak upgrade otomatis tanpa verifikasi manual staf (fail-closed).
  - Menambahkan penguncian baris `FOR UPDATE` pada kueri `SELECT` tabel `enrollments`.
  - Merancang model relasi multi-source / tabel perantara audit alih-alih melakukan penimpaan kolom tunggal secara destruktif (*rebind*).

#### 5. P13-C1 & P13-C2: Rekonsiliasi Idempoten Siswa/Staf & Penanganan Error Impor
- **Fokus Masalah:** SEC-P13-05, SEC-P13-06, dan SEC-P13-09.
- **Berkas Target:**
  - `src/app/(lms)/(dashboard)/admin/students/actions.ts`
  - `src/app/(lms)/(dashboard)/admin/students/import/actions.ts`
  - `src/app/(lms)/(dashboard)/admin/users/actions.ts`
- **Tindakan Perubahan:**
  - Dilarang melanjutkan pendaftaran hanya karena email cocok. Rekonsiliasi idempoten harus menggunakan target ID kanonikal eksplisit, tindakan resume yang dikonfirmasi admin secara sadar, guard state yang diharapkan, dan dilarang mengubah peran akun staf (`admin` / `mentor`).
  - Periksa seluruh nilai return `{ error }` pada inisialisasi job impor, lookup email pengguna, dan lookup enrollment batch.
  - Tangani skenario coba-ulang impor di mana baris enrollment sudah tersimpan dari eksekusi sebelumnya.
  - Bersihkan tampilan pesan agar tidak mencantumkan nilai kata sandi bawaan secara literal.

#### 6. P13-D1 s/d P13-D3: Transaksionalitas Penugasan Mentor & Relokasi Client Batch DML
- **Fokus Masalah:** SEC-P13-08, SEC-P13-10, dan EP-11/EP-12/EP-13.
- **Berkas Target:**
  - `src/app/(lms)/(dashboard)/admin/users/actions.ts`
  - `src/app/(lms)/(dashboard)/admin/mentors/actions.ts`
  - `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx`
  - Berkas rencana masa depan: `supabase/migrations/20261019000015_mentor_batch_assignment_transaction.sql`
- **Tindakan Perubahan:**
  - Tangani error kueri pembacaan `currentAssignments` (jangan fallback ke array kosong yang memicu tabrakan unique key).
  - Pindahkan mutasi langsung peramban pada halaman batch ke Server Actions yang diproteksi `verifyMarketingAdmin`.
  - Rancang RPC masa depan `public.sync_mentor_batch_assignments` untuk mengeksekusi diff delete-insert dalam satu transaksi SQL.

---

### Rekomendasi Lingkup Terbatas Berikutnya (*Next Bounded Scope Recommendation*)

**Rekomendasi Tunggal:** Jalankan **P13-A1 (Eliminasi Over-Revocation Fallback & Verifikasi Baris pada `updateOrderStatus`)**.
- **Ruang Lingkup:** Kandidat perubahan dibatasi pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` dan tes baru `tests/order-revocation-provenance.test.cjs`. Audit ini dapat diperbarui untuk mencatat hasil. Implementasi tetap memerlukan lingkup tahap berikut yang disetujui; tidak dilakukan dalam analisis ini. Tanpa perubahan basis data, tanpa DDL, dan tanpa menyentuh modul autentikasi atau komponen UI lainnya.
- **Kriteria Penerimaan (*Acceptance Checks*):**
  1. Penolakan atau pembatalan pesanan baru (Order B) tidak menyentuh baris enrollment siswa yang berasal dari pendaftaran manual admin atau pesanan terdahulu.
  2. Kueri pembatalan pesanan yang tidak memiliki enrollment tertaut menghasilkan 0 baris pembaruan pada `enrollments` dan tidak memicu pencabutan massal pada batch program (no-op enrollment).
  3. Pembaruan pesanan dengan ID yang tidak valid atau nol baris terdampak mengembalikan error spesifik dan tidak menghasilkan respon sukses (*false success*), serta tidak mengirimkan notifikasi.
  4. Seluruh suite pengujian keamanan eksisting (`checkout-write-security`, `marketing-security`, `admin-provisioning-security`) tetap lulus 100%.

---

## 7. Status Kejujuran Analisis, Cakupan Audit, & Batasan Verifikasi

**Catatan review akhir:** P13-A1 adalah satu-satunya calon scope yang dirinci sampai acceptance tests dalam analisis ini. Paket A2/B/C/D masih arah desain awal, bukan spesifikasi implementasi yang disetujui: otorisasi internal RPC, provenance multi-source, transisi status, idempotensi, cohort deployment, dan uji fault injection/runtime harus dirancang lagi sebelum coding. Baseline teks tidak membuktikan kontrak RPC yang terpasang di staging/live. Tidak ada suite Node/Python regresi, tsc/lint/build, SQL parser/engine, atau pengujian runtime yang dijalankan untuk menerima analisis ini; pemeriksaan independen terbatas pada sumber, rujukan, dan SHA-256 snapshot terpilih.

1. **Status Item 13:** Item 13 berada dalam status **ANALISIS SUMBER OFFLINE SAJA**. Tidak ada kode aplikasi, skema basis data, atau pengujian yang diubah pada tahap ini. Item 13 **BELUM FIXED / BELUM CLOSED**.
2. **Cakupan Kode yang Telah Diperiksa:**
   - 5 Server Action marketing terkait alur pesanan dan video pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`.
   - Komponen UI pemanggil admin modal pada `src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx`.
   - Logika SQL RPC `confirm_checkout_order` pada baseline `docs/staging/01_public_schema_baseline.sql:261–472` dan migrasi terkait di `supabase/migrations/`.
   - Server Action pendaftaran siswa manual dan impor massal pada `admin/students/actions.ts` dan `admin/students/import/actions.ts`.
   - Server Action manajemen peran staf dan penugasan mentor pada `admin/users/actions.ts` dan `admin/mentors/actions.ts` (termasuk audit aksi `removeMentor`).
   - Modul filesystem audit log `src/utils/logger-actions.ts` (inspeksi perilaku penanganan error dan caller-nya).
   - Komponen antarmuka detail batch pada `admin/batches/[batchId]/page.tsx`.
   - Modul helper otorisasi dan resolver kapabilitas pada `src/utils/marketing-admin-auth.ts`, `src/lib/auth.server.ts`, dan `src/lib/access-tier.server.ts`.
3. **Hal yang TIDAK Diperiksa / Di Luar Cakupan Tahap Ini:**
   - Evaluasi performa basis data live dan pengujian stres konkurensi pada PostgreSQL staging/production.
   - Analisis audit kalkulasi harga checkout detail dan buku besar transaksi (tetap merupakan domain Item 12 dan Item 15).
   - Audit kebijakan storage bucket bukti pembayaran (merupakan domain Item 14).
4. **Peringatan Keterbatasan Bukti Pengujian Mock:**
   Pengujian unit mock Node.js yang ada saat ini (`admin-provisioning-security.test.cjs` dan `marketing-security.test.cjs`) hanya memvalidasi percabangan logika statis dan penolakan hak akses mock. Hasil pengujian tersebut **BUKAN BUKTI** bahwa perilaku transaksi multi-API di lingkungan Supabase/PostgreSQL produksi bebas dari celah kegagalan parsial.
