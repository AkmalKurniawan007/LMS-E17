# Setup Vercel (tahap 1: Midtrans masih Sandbox)

Branch untuk Vercel: **`rilis-vercel`** di GitHub `AkmalKurniawan007/LMS-E17` (isi sama dengan branch kerja lokal; trailer commit Claude dihapus atas permintaan pengguna). Mulai 30 Nov, pekerjaan baru dilanjutkan di branch `rilis-vercel`.

> Penting: aplikasi di Vercel memakai **database Supabase yang sama** dengan `localhost:3000`. Semua klik di Vercel mengubah data asli. Setiap push ke `rilis-vercel` memicu deploy ulang.

## 1. Buat project

1. vercel.com → **Add New → Project** → impor repo **LMS-E17** (izinkan Vercel mengakses repo bila diminta).
2. Framework: **Next.js** (otomatis). Root Directory: `./`. Build/Install Command: biarkan bawaan.
3. **Jangan klik Deploy dulu** — isi Environment Variables (langkah 2) terlebih dahulu.
4. Setelah project dibuat: **Settings → Git → Production Branch = `rilis-vercel`**.

## 2. Environment Variables (Production dan Preview)

Salin nilainya dari file `.env.local` di komputer sendiri. Jangan kirim nilainya ke chat.

| Nama | Isi |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | sama dengan lokal |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | sama dengan lokal |
| `SUPABASE_SERVICE_ROLE_KEY` | sama dengan lokal (**rahasia**) |
| `NEXT_PUBLIC_SITE_URL` | `https://<nama-project>.vercel.app` (nanti diganti domain) |
| `NEXT_PUBLIC_APP_URL` | sama dengan `NEXT_PUBLIC_SITE_URL` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | sama dengan lokal |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `ADMIN_PAYMENT_EMAILS` | sama dengan lokal (`SMTP_SERVICE` hanya jika dipakai di lokal) |
| `MIDTRANS_SERVER_KEY`, `MIDTRANS_SIGNATURE_SECRET_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`, `MIDTRANS_MERCHANT_ID` | kunci **Sandbox** yang sama dengan lokal |
| `MIDTRANS_GATEWAY_ACCOUNT_ID` | `16f6894c-cdef-43d7-81ca-8e043ede23e1` (ID akun gateway Sandbox yang dipakai launcher localhost; bukan rahasia) |
| `MIDTRANS_CORE_CHECKOUT_ENABLED` | `true` |
| `CRON_SECRET` | string acak baru minimal 32 karakter (buat sendiri, simpan aman) |

Jangan isi: `MIDTRANS_IS_PRODUCTION` (kode saat ini hanya menerima Sandbox), `GEMINI_API_KEY`/`ASSISTANT_*` (Asisten AI disembunyikan), `FONNTE_*`/`WHATSAPP_PROVIDER`.

Lalu klik **Deploy**. Catat URL hasilnya, misalnya `https://lms-e17.vercel.app`.

## 3. Setelah URL Vercel diketahui

1. **Vercel**: pastikan `NEXT_PUBLIC_SITE_URL`/`NEXT_PUBLIC_APP_URL` sesuai URL itu; jika berubah, **Redeploy**.
2. **Supabase → Authentication → URL Configuration → Redirect URLs**: **tambahkan** `https://<url-vercel>/**`. Jangan menghapus entri localhost dan **jangan mengubah Site URL** dulu (UAT localhost masih berjalan).
3. **Google Cloud Console → Credentials → OAuth Client**: tambahkan
   - Authorized JavaScript origin: `https://<url-vercel>`
   - Authorized redirect URI: `https://<url-vercel>/api/auth/google/callback`

## 4. Yang sengaja belum diubah

- **URL notifikasi Midtrans Sandbox** tetap ke tunnel localhost. Pembayaran di Vercel tetap tercatat lewat pengecekan status di halaman pembayaran, tetapi notifikasi saat tab ditutup belum mengarah ke Vercel. Dipindah saat UAT di domain asli.
- **Cron**: `vercel.json` hanya menjadwalkan `daily-class-reminder` (harian, cocok untuk paket Hobby). Rekonsiliasi pembayaran (`/api/cron/midtrans-reconcile`) dijadwalkan pada tugas C9.
- **Midtrans produksi**: kode checkout saat ini dikunci ke Sandbox (`midtrans-checkout-config.server.ts`). Saat aktivasi produksi siap, perlu perubahan kode terpisah + review.
- **Domain sendiri**: ditambahkan setelah deploy berjalan (Vercel → Settings → Domains), lalu ulangi langkah 3 untuk domain tersebut.

## 5. Uji cepat setelah deploy

1. Buka `/` dan `/en` → halaman utama tampil.
2. `/login` → login Admin → Dashboard Admin tampil.
3. Login Google dari halaman pembeli → kembali ke situs.
4. Akun siswa `lyntkurni` → Dashboard, Kelas Saya, Akses Video, Materi Belajar.
5. Jangan melakukan pembayaran atau Tarik/Dorong LMS.
