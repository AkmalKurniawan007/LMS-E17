# DOKUMEN IMPLEMENTASI KEAMANAN FASE 1: WEB MARKETING & BACKEND

**Tanggal Dokumen**: 19 Oktober 2026  
**Status Implementasi**: Server Action Guard & Validasi Selesai; Migrasi SQL Disiapkan (Eksplisit **BELUM DITERAPKAN** ke database aktif).  
**Konteks**: Melengkapi dan menindaklanjuti temuan pada `docs/audit/WEB_MARKETING_AUDIT.md` (laporan audit historis tetap dipertahankan sebagai baseline).

---

## 1. RINGKASAN PERUBAHAN & CAKUPAN FASE 1

> **PENTING — BATASAN LINGKUP FASE 1**: Fase 1 ini secara spesifik **hanya mencakup penegakan otorisasi pada Server Action export admin-only** serta penguatan batas keamanan bukti pembayaran dan pembatalan pesanan di lapisan aplikasi Next.js. Implementasi Fase 1 **TIDAK mengklaim bahwa seluruh masalah keamanan subsistem marketing telah terselesaikan secara tuntas**. Aspek keamanan database langsung (RLS pada database live yang belum dimigrasi), proteksi kolom PostgREST, verifikasi badan fungsi RPC live, dan proteksi URL video pada kurikulum publik tetap berstatus residual dan ditunda ke fase pengujian berikutnya.

Fase 1 memfokuskan perbaikan pada **pemberian batas otorisasi (security boundary)** pada seluruh entrypoint Server Action marketing, pencegahan eskalasi hak istimewa (*privilege escalation*), perlindungan data pribadi (PII), serta penyusunan berkas migrasi pengetatan Row Level Security (RLS).

### Perubahan Kode Aplikasi
1. **Pusat Auth Guard Admin (`src/utils/marketing-admin-auth.ts`)**:
   - Memeriksa sesi via `createClient().auth.getUser()`.
   - Menolak jika terjadi auth error atau user tidak ada (*fail closed*).
   - Membaca peran secara otoritatif langsung dari tabel `public.users.role` menggunakan **SESSION client** (bukan admin client, dan **tidak pernah memercayai** `user_metadata`).
   - Menegakkan snapshot enum `user_role` yang valid: `'admin'`. Menolak peran non-admin (`siswa`, `mentor`, `null`, maupun peran tak didukung seperti `super_admin`).
   - Berjalan *sebelum* instansiasi admin client (`createAdminClient()`), RPC, atau mutasi database.
2. **Proteksi Server Actions Admin (`actions.ts`, `users-actions.ts`, `leads-actions.ts`, `program-actions.ts`)**:
   - Seluruh mutasi admin diproteksi auth guard admin.
   - Fungsi pembacaan konten publik (`getAllMarketingContent`, `getMarketingSection`, `getActiveMarketingPrograms`, `getActivePaymentAccounts`) dan alur kepemilikan pembeli (`getUserPendingOrder`, `getOrderForPayment`, `createCheckoutOrder`, `getMyVideoAccess`) tetap tersedia.
   - `revokeVideoAccess`: Menggunakan elevated client setelah verifikasi admin, dengan validasi jumlah baris terdampak (`select('id')`) untuk mencegah status sukses semu (*false success*).
   - Menghapus pengecekan usang `userData?.role !== 'super_admin'` pada jalur `cancelCheckoutOrder`.
   - Menambahkan validasi runtime nilai status pesanan (`'pending' | 'confirmed' | 'paid' | 'rejected' | 'cancelled'`) dan validasi tier.
3. **Pembatasan Paparan PII (`getAuthUsersList`)**:
   - Guard admin dieksekusi sebelum pemanggilan `auth.admin.listUsers()`.
   - Kembalian data dibatasi pada Data Transfer Object (DTO) minimal yang dibutuhkan antarmuka (`UsersClientPage.tsx`). Metadata internal sensitif (token, hash, klaim auth) tidak diekspos ke klien.
4. **Validasi Bukti Pembayaran & Download URL**:
   - `getPaymentProofUrl(path)`:
     - Validasi format kanonikal kunci objek bucket (menolak *path traversal* `..`, backslash `\`, URL eksternal `http://` / `https://`, slash awal/akhir, dan *control characters*).
     - Mengharuskan otorisasi: pengguna harus login dan terbukti sebagai pemilik pesanan yang mencatat `payment_proof_url` yang persis sama, atau berstatus admin. Folder path saja tidak dipercaya.
     - Folder wajib sama dengan `order.user_id` dan nama berkas wajib sesuai `${order.id}_<timestamp>.<ext>`, termasuk untuk admin. Referensi `payment_proof_url` saja tidak dipercaya karena pemesan dapat mengubah baris pending melalui policy snapshot.
     - Hanya menerbitkan signed URL setelah otorisasi berhasil. Pengguna anonim dan bukan pemilik/non-admin ditolak (`null`).
     - **Catatan Penting Keamanan**: Signed URL publik yang *sudah terlanjur diterbitkan* sebelum masa kedaluwarsanya habis (rentang 3600 detik) **tidak dapat dicabut secara retroaktif** hanya melalui kode atau RLS, karena tanda tangan kriptografi URL tersebut diverifikasi langsung oleh storage engine tanpa kueri ulang ke database.
   - `uploadPaymentProof(orderId, formData)`:
     - Melakukan pengecekan kepemilikan dan status pesanan *sebelum* proses upload ke storage (`status` harus `'pending'` atau `'rejected'`). Pesanan berstatus `'paid'`, `'confirmed'`, atau `'cancelled'` ditolak sebelum berkas masuk storage.
     - Validasi batas ukuran berkas maksimum 5MiB (5.242.880 byte) serta konsistensi tipe MIME (`image/png`, `image/jpeg`, `application/pdf`) dan ekstensi.
     - Penyimpanan dipaksa pada folder milik user sendiri: `${user.id}/${orderId}_${timestamp}.${ext}`.
     - Pembaruan status pesanan di database dibatasi dengan filter `.in('status', ['pending', 'rejected'])` untuk mencegah *race condition* yang dapat me-reset status persetujuan jika admin menyetujui pesanan bersamaan dengan upload ulang.
   - `cancelCheckoutOrder(orderId, reason)`:
     - Melakukan kueri verifikasi pesanan menggunakan session client terlebih dahulu sebelum mengaktifkan elevated client. Mendukung pembatalan oleh pemilik pesanan atau admin.
     - Update menyertakan kondisi `status = 'pending'` dan memeriksa baris terdampak agar persetujuan pembayaran bersamaan tidak tertimpa pembatalan.

---

## 2. ASUMSI MIGRASI SQL (`20261019000001_marketing_security_phase1.sql`)

Berkas migrasi baru disediakan di `supabase/migrations/20261019000001_marketing_security_phase1.sql`. Sesuai instruksi audit dan keamanan, berkas ini **TIDAK DIJALANKAN** pada repositori atau database aktif.

### Asumsi Lingkungan Database:
1. **Versi PostgreSQL**: Memerlukan PostgreSQL 15 ke atas (fitur `security_invoker = true` pada SQL view diperkenalkan pada PostgreSQL 15, standar pada Supabase modern).
2. **Keberadaan Objek Snapshot**:
   - Tabel `public.payment_accounts`
   - Tabel `public.marketing_page_views`
   - Storage bucket `payment-proofs` pada skema `storage.objects`
   - View `public.marketing_leads_crm`
3. **Penundaan Risiko RPC SECURITY DEFINER**:
   - Risiko fungsi `sync_curriculum_lms_and_marketing` (T-01 pada laporan audit) yang memiliki ACL eksekusi publik dan ketiadaan `search_path` **DITUNDA (DEFERRED)** pada Fase 1 ini. Definisi badan fungsi aktual pada server produksi belum dapat dipastikan dari ekspor snapshot CSV. Perbaikan RPC akan dijadwalkan pada fase tersendiri setelah dump DDL fungsi live diverifikasi.
4. **Peringatan Batas Keamanan Keseluruhan**:
   - Penjagaan di level kode aplikasi (*code-level action guards*) memberikan batas otorisasi krusial pada antarmuka Next.js, namun **tidak membuat sistem aman secara menyeluruh** dari akses langsung via REST/PostgREST sampai berkas migrasi kebijakan RLS dan view invoker benar-benar diverifikasi serta diaplikasikan ke instance database live.
   - **Perlindungan Kolom REST `checkout_orders` (DITUNDA FASE 2)**: Policy database snapshot `orders_user_update_pending` mengizinkan pengguna meng-update baris pending miliknya secara langsung via PostgREST. Meskipun Server Action `getPaymentProofUrl` kini secara ketat memvalidasi bahwa folder path harus sama dengan `order.user_id` dan nama berkas harus berawalan `${order.id}_`, perlindungan level kolom database (agar pemesan tidak bisa memodifikasi `payment_proof_url` atau `amount` langsung melalui REST) ditunda ke Fase 2.
   - **Eksposisi `video_url` pada Katalog Kurikulum Publik (DITUNDA FASE 2)**: Query katalog marketing saat ini membaca kurikulum publik yang dapat memuat kolom `video_url`. Pembatasan proyeksi kolom ini agar URL video materi tidak bocor di katalog publik ditunda ke Fase 2.

---

## 3. PROSEDUR PENGUJIAN & VERIFIKASI (READ-ONLY & STAGING)

### 3.1 Kueri Verifikasi Read-Only (Sebelum & Sesudah Migrasi)
Jalankan kueri SQL *read-only* berikut pada database staging untuk memeriksa kondisi kebijakan keamanan:

```sql
-- 1. Periksa reloptions View marketing_leads_crm (apakah security_invoker aktif)
SELECT relname, reloptions
FROM pg_class
WHERE relname = 'marketing_leads_crm';
-- Ekspektasi sesudah migrasi: reloptions memuat {security_invoker=true}

-- 2. Periksa kebijakan RLS pada payment_accounts
SELECT policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'payment_accounts';
-- Ekspektasi: Tidak ada policy ALL dengan qual 'true' untuk authenticated.

-- 3. Periksa kebijakan RLS pada marketing_page_views
SELECT policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'marketing_page_views';
-- Ekspektasi: Policy SELECT hanya ada untuk authenticated dengan cek role admin.

-- 4. Periksa kebijakan Storage pada bucket payment-proofs
SELECT policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND (qual::text LIKE '%payment-proofs%' OR with_check::text LIKE '%payment-proofs%');
-- Ekspektasi: Tidak ada 'Allow authenticated view' tanpa isolasi folder auth.uid().
```

### 3.2 Skenario Pengujian Staging Smoke Test
1. **Pengujian Akses Anonim / Publik**:
   - Akses katalog program publik (`/programs`, `/kurikulum`, `/`): harus tetap memuat data kurikulum dan harga aktif.
   - Panggilan `getActivePaymentAccounts()` di form checkout: harus menampilkan rekening yang berstatus aktif.
   - Permintaan signed URL `getPaymentProofUrl('...')` tanpa sesi: harus mengembalikan `null`.
2. **Pengujian Pengguna Siswa / Mentor (Bukan Admin)**:
   - Login sebagai user biasa (role `siswa` / `mentor`).
   - Coba panggil `updateOrderStatus` atau `grantVideoAccess` via POST Action ID: harus gagal dengan error `'Forbidden: Tindakan ini hanya dapat diakses oleh admin.'`.
   - Coba panggil `getAuthUsersList`: harus mengembalikan array kosong `[]` tanpa memanggil elevated API.
   - Coba unggah bukti transfer pada pesanan orang lain atau pesanan yang sudah `paid`: harus ditolak dengan pesan otorisasi atau status tidak valid.
   - Kueri langsung PostgREST ke `marketing_leads_crm` dengan token siswa: harus menghasilkan 0 baris (*empty set*) karena RLS invoker aktif.
3. **Pengujian Admin**:
   - Login sebagai user dengan `role = 'admin'`.
   - Buka `/admin/marketing/orders`: data pesanan dan tombol verifikasi berfungsi normal.
   - Klik lihat bukti pembayaran pada modal order: signed URL berhasil di-generate dan gambar bukti pembayaran tampil.
   - Konfirmasi pesanan dengan memilih batch LMS: RPC dieksekusi dan status tersinkronisasi. Ini target pengujian staging, bukan hasil yang sudah terbukti; ketidaksesuaian skema tier/enrollment dari audit tetap perlu diselesaikan terpisah.

---

## 4. REVIEW KOORDINATOR & HASIL VERIFIKASI AKTUAL

- **Coder (`nine-router/pi`)** mengimplementasikan helper, empat berkas action, migrasi yang belum diterapkan, dokumentasi, dan tes offline. Setelah review koordinator, coder memperbaiki validasi integritas path bukti bayar, kondisi atomik pembatalan, marker `server-only`, serta memperluas tes regresi.
- **Koordinator OpenAI** meninjau diff terhadap baseline perubahan pengguna, kode, SQL, dan tes. Koreksi langsung hanya perapian kecil: menghapus cast `any` baru pada validasi status dan memberi pengecualian lint yang dijelaskan untuk regex penolak karakter kontrol. Tidak ada perubahan desain, commit, push, deploy, pembacaan kredensial, atau migrasi database.

| Pemeriksaan yang dijalankan koordinator | Hasil / batas bukti |
|---|---|
| `node --test tests/marketing-security.test.cjs` | Lulus: 36 subtest dalam 6 grup; ringkasan runner menghitung 42 tes, 0 gagal. Menjalankan modul produksi dengan dependency Supabase/Next dimock, bukan HTTP/E2E maupun pengujian RLS sungguhan. |
| Parser TypeScript (`createSourceFile`) pada helper dan empat berkas action | 5 berkas, 0 kesalahan sintaks. Bukan pemeriksaan tipe semantik/proyek. |
| ESLint CLI pada helper dan empat berkas action, dibatasi `timeout 60s` | Exit 124 (timeout), log kosong. **Bukan PASS lint.** |
| `timeout 90s ./node_modules/.bin/tsc --noEmit --incremental false` | Exit 124 (timeout). **Bukan PASS typecheck proyek.** |
| Build produksi, browser/E2E, penerapan/pengujian SQL dan database aktif | Belum dijalankan. |

Skenario offline mencakup 29 entrypoint admin-only untuk penolakan non-admin, guard sesi/peran, DTO pengguna, kepemilikan dan manipulasi path bukti bayar, status/tipe/ukuran upload, serta simulasi perubahan status sebelum mutasi. Mock tidak memodelkan seluruh perilaku Postgres/RLS; pengujian staging tetap wajib sebelum klaim kesiapan produksi.
