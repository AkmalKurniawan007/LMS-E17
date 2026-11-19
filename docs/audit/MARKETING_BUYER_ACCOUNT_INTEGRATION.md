# Integrasi Pengalaman Akun Pembeli & Keamanan Notifikasi Staging

## 1. Ringkasan Eksekutif

Audit dan implementasi integrasi portal akun pembeli (*buyer account experience*) dan notifikasi (*own notifications*) pada situs web pemasaran LMS E17 Course. Perubahan berfokus pada:
1. Pembuatan halaman profil pembeli `/pembeli/akun` yang aman, terikat langsung pada sesi `auth.uid()`, tanpa modifikasi kolom di luar hak akses (tanpa kolom `updated_at`, tanpa eskalasi peran, email hanya-baca).
2. Sanitasi alur otentikasi login, registrasi, dan modal checkout (`sanitizeMarketingReturnPath`) guna menangkal *open redirect*, varian *backslash*, *protocol-relative URLs*, karakter kontrol, serta pencegahan redirect eskalasi peran ke rute internal LMS (`/admin`, `/mentor`, `/siswa`).
3. Penyusunan draf migrasi pengerasan RLS dan ACL PostgreSQL 17 untuk tabel `in_app_notifications` (`docs/staging/STAGING_MARKETING_BUYER_NOTIFICATIONS_PATCH.sql`) guna menggantikan kebijakan broad `app_is_lms_member()` yang selama ini mengunci pembeli dengan `role = NULL`.

---

## 2. Realitas Skema Basis Data

### 2.1. Tabel `public.users`
* Kolom aktual: `id` (uuid), `email` (varchar), `full_name` (varchar), `role` (user_role nullable), `avatar_url` (varchar), `created_at` (timestamptz), `username` (text), `tagline` (text), `bio` (text), `portfolio_status` (bool), `phone` (text), `domicile` (text), `birth_date` (date), `institution` (text).
* **Catatan penting**: Kolom `updated_at` **TIDAK ADA**. Percobaan penulisan atau pembacaan `updated_at` akan menyebabkan kegagalan SQL.
* Batasan RLS & Server Action:
  - Pembacaan (`SELECT`): Hanya data milik sendiri (`id = auth.uid()`) atau staf berwenang (`app_my_role() IN ('admin', 'mentor')`).
  - Pembaruan (`UPDATE`): Terikat strictly pada `id = auth.uid()` dan `role` tidak boleh diubah dari form pembeli.
  - Form `/pembeli/akun` hanya memperbarui kolom dasar: `full_name`, `phone`, `domicile`, dan `institution`.
  - Email bersifat *read-only* (tampilan informasi identitas). Perubahan sandi diarahkan ke alur resmi Supabase (`/forgot-password`).

### 2.2. Tabel `public.in_app_notifications`
* Kolom aktual: `id` (uuid), `user_id` (uuid nullable), `title` (varchar), `message` (text), `action_url` (text nullable), `is_read` (bool), `created_at` (timestamptz).
* **Catatan penting**: Kolom `type` **TIDAK ADA**. Semua kueri dan proyeksi kolom diminimalkan tanpa meminta `type`.
* Kelemahan bawaan (baseline):
  - Supabase default tableACL pada PG17 memberikan 8 privileges penuh (`SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN`) ke `anon` dan `authenticated`.
  - 4 kebijakan RLS yang ada menggunakan filter `app_is_lms_member()`. Calon pembeli dengan `role = NULL` (guest/buyer) ditolak secara keliru, sementara anggota LMS dapat membaca/memanipulasi notifikasi orang lain dan melakukan *forgery* (insert bebas).
* Draf Solusi (`STAGING_MARKETING_BUYER_NOTIFICATIONS_PATCH.sql` - Status: **DRAFT ONLY, NOT APPLIED**):
  - Mencabut (*REVOKE ALL*) seluruh hak akses tabel dari `PUBLIC`, `anon`, dan `authenticated`.
  - Memberikan hak selektif kolom kepada `authenticated`: `SELECT (id, user_id, title, message, action_url, is_read, created_at)`, `UPDATE (is_read)`, dan `DELETE`.
  - **Tolak `INSERT` untuk `authenticated` dan `anon`**: Mencegah pemalsuan notifikasi oleh pengguna biasa.
  - Mempertahankan hak penuh untuk `service_role` guna menjamin webhook pembayaran dan *background job* sinkronisasi kelas berjalan normal.
  - Mengganti 4 kebijakan broad dengan kebijakan *owner-scoped*: `user_id = auth.uid()` dengan pengawasan admin kanonikal `app_my_role() = 'admin'`.

---

## 3. Pengerasan Navigasi & Return Path (`src/lib/marketing-return-path.ts`)

Parameter `next` divalidasi dan disanitasi secara ketat:
* **Penolakan skema eksternal**: `http://`, `https://`, `javascript:`, `data:`, `vbscript:`.
* **Penolakan protocol-relative**: `//attacker.com`, `/%2f...`.
* **Penolakan varian backslash**: `\evil.com`, `/\evil.com`, `%5c`.
* **Penolakan karakter kontrol**: `\0`, `\r`, `\n`, `\t` (diuji sebelum dan sesudah trimming).
* **Pencegahan eskalasi internal LMS**: Menolak redirect paksa ke `/admin`, `/mentor`, `/siswa`, `/api/`, `/auth/`.
* **Preservasi rute pemasaran & lokalisasi**: Mempertahankan rute pemasaran yang sah (`/`, `/programs`, `/program/*`, `/kurikulum`, `/tentang-kami`, `/verifikasi`, `/belajar-mandiri/*`, `/checkout`, `/pembeli/kelas-saya`, `/pembeli/akun`, `/pembeli/payment/*`) beserta prefix bahasa `/en` dan query parameter yang diizinkan (`program`, `tier`, `selectedmodules`, `orderId`, `reason`).
* **Navigasi Notifikasi**: `isSafeActionUrl` memvalidasi tautan rincian notifikasi sebelum `router.push`, mencegah eksekusi kode berbahaya.

---

## 4. Komponen yang Diterapkan & Dimodifikasi

1. `src/lib/marketing-return-path.ts` (Baru): Helper sanitasi URL balik dan pembuatan tautan auth aman.
2. `src/lib/marketing-account.ts` (Baru): Definisi DTO profil pembeli, batasan input, dan struktur kuitansi pembaruan.
3. `src/lib/marketing-account.server.ts` (Baru): Server actions `getBuyerProfile` dan `updateBuyerProfile` dengan isolasi `auth.uid()`, validasi batas input (panjang nama, format nomor telepon, domisili, institusi), penolakan kolom `role`/`email`/`updated_at`.
4. `src/app/[locale]/(marketing)/pembeli/akun/page.tsx` (Baru): Halaman akun pembeli terproteksi sesi segar.
5. `src/app/[locale]/(marketing)/pembeli/akun/AccountFormClient.tsx` (Baru): Formulir UI pembeli yang responsif desktop/mobile, konsisten dengan gaya desain LMS E17, menampilkan tanda pengenal peran, email terkunci, dan umpan balik kuitansi pembaruan.
6. `src/app/[locale]/(marketing)/pembeli/akun/actions.ts` (Baru): Server actions endpoint untuk form akun.
7. `src/components/marketing/MarketingHeader.tsx`: Penambahan tautan ke `/pembeli/akun` (ikon User di desktop dan menu Akun di mobile), mempertahankan styling dark hero untuk rute `/belajar-mandiri`.
8. `src/components/marketing/NotificationBell.tsx`: Minimalisasi proyeksi kolom (tanpa kolom `type`), pengamanan `action_url` via `isSafeActionUrl`, penanganan pembatalan *unmount* via `isMountedRef`, dan penanganan status gagal tanpa fallback berprivilese tinggi.
9. `src/app/[locale]/(marketing)/pembeli/login/page.tsx` & `register/page.tsx`: Penggunaan return path sanitasi, preservasi parameter `selectedmodules` dan rute `/en`, pencegahan pencatatan kredensial/token.
10. `src/components/marketing/sections/CheckoutLoginModal.tsx`: Pengamanan rute tujuan login/registrasi modal, panggilan `ensure_marketing_profile` pasca autentikasi.
11. `docs/staging/STAGING_MARKETING_BUYER_NOTIFICATIONS_PATCH.sql`: Draf migrasi pengerasan RLS dan ACL PostgreSQL 17 (TIDAK DIAPLIKASIKAN).

---

## 5. Matriks Pengujian & Verifikasi

Pengujian dijalankan secara *offline* menggunakan modul Node.js bawaan `node:test` dan `node:assert/strict`:
* `tests/marketing-buyer-account.test.cjs`: 22 skenario pengujian (100% lulus)
  - Pengujian sanitasi skema eksternal, protocol-relative, backslash, karakter kontrol, eskalasi LMS.
  - Pengujian preservasi rute pemasaran, locale `/en`, dan query `selectedmodules`.
  - Pengujian kegagalan *fail-closed* pemanggil tanpa autentikasi.
  - Pengujian isolasi pemanggil (tidak bisa menargetkan UUID orang lain).
  - Pengujian penolakan eskalasi peran dan pengabaian `updated_at`.
  - Pengujian validasi batas input nama, telepon, domisili, institusi.
* `tests/marketing-buyer-notifications.test.cjs`: 22 skenario pengujian (100% lulus)
  - Isolasi pembacaan notifikasi terikat strictly pada `user_id = auth.uid()`.
  - Pencegahan modifikasi notifikasi pengguna lain oleh pihak ketiga.
  - Keamanan tautan aksi (*action_url*) terhadap vektor XSS / phishing.
  - Validasi statis draf SQL patch (pencabutan hak broad, penolakan insert anon/auth, peniadaan kolom `type`, ketiadaan operasi destruktif).
* Pengujian regresi yang ada:
  - `tests/marketing-security.test.cjs`: 42 skenario (100% lulus)
  - `tests/sensitive-read-auth.test.cjs`: 70 skenario (100% lulus)
  - `tests/checkout-confirmation-flow.test.cjs`: 44 skenario (100% lulus)
  - Total pengujian regresi: 200 skenario terverifikasi hijau.
