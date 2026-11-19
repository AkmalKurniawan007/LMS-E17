# Laporan Proyek LMS E17 Course untuk Bahan Proposal Skripsi

**Tanggal pemeriksaan:** 9 November 2026.  
**Objek:** working tree repositori E17 Course, bukan hanya versi yang telah di-commit.  
**Metode:** inspeksi statis sumber, konfigurasi tanpa nilai rahasia, dokumentasi, metadata database yang sudah diekspor, dan riwayat Git.  
**Keluaran pekerjaan ini:** dokumen ini saja. Tidak ada perubahan aplikasi, konfigurasi, atau database; tidak ada migrasi, deployment, transaksi provider, pengiriman notifikasi, maupun pengujian aplikasi baru.

## Ringkasan eksekutif

1. **LMS sudah mempunyai frontend, proses backend, dan integrasi database.** Aplikasi memakai Next.js App Router/React/TypeScript; backend berada dalam Server Actions, Route Handlers, dan pustaka server Next.js. PostgreSQL dikelola melalui Supabase, bersama Auth, Storage, dan penggunaan Realtime. Namun, sebagian halaman juga langsung mengakses Supabase dari browser; tidak semua proses melewati backend aplikasi. Bukti: `package.json:11-38`, `src/utils/supabase/client.ts:1-8`, `src/utils/supabase/server.ts:1-33`, `src/app/(lms)/(dashboard)/admin/programs/actions.ts:1-85`, `src/lib/chat-access.server.ts:41-78`.
2. **Angka sekitar 60% merupakan konteks/estimasi informal pengguna, bukan hasil pengukuran laporan ini.** Tidak ditemukan daftar pekerjaan berbobot, denominator, atau kriteria selesai yang memungkinkan angka itu diverifikasi. Inventaris memperlihatkan banyak implementasi, tetapi juga UI contoh, jalur terpisah, dan ketidakcocokan kontrak database. Angka persentase modul pada dokumen lama tidak otomatis berlaku untuk working tree sekarang (`SYSTEM_ANALYSIS.md:155-170`).
3. **Aktor utama admin, mentor, dan siswa/peserta memang tercermin dalam kode.** Selain itu ada pengunjung publik dan pembeli marketing; pembeli dapat mempunyai profil dengan role `NULL`, sehingga tidak boleh disamakan dengan siswa aktif. Enum role pada snapshot hanya `admin`, `mentor`, `siswa`; beberapa alias admin di kode tidak membuktikan role tambahan tersedia (`src/lib/access-tier.ts:1-158`, `src/lib/marketing-auth-flow.server.ts:1-25`, `docs/database-exports/production-2026-11-09T091541Z/schema-reference.sql:53-54`).
4. **Database dan kode belum dapat dinyatakan sepenuhnya selaras.** Snapshot produksi bertanggal 9 November 2026 memuat **46 tabel/387 kolom**, tetapi sejumlah tabel, kolom, dan RPC yang dipanggil kode tidak tercantum di snapshot itu. Contoh penting adalah tier enrollment, BNSP, consent portofolio, dan fondasi pembayaran/modul canonical. File migrasi/draft hanya membuktikan adanya rancangan SQL, bukan bahwa SQL telah diterapkan (`docs/database-exports/production-2026-11-09T091541Z/README.md:5-39`; rincian Bagian 5).
5. **Ada masalah keamanan yang terbukti pada definisi sumber/snapshot, tetapi tidak dilakukan pembuktian eksploitasi.** Contoh: kunci jawaban dan kalkulasi kuis reguler berada di browser; policy enrollment pada snapshot tidak membatasi baris menurut kelas/pemilik; policy mutasi `payment_accounts` dan sejumlah policy Storage terlalu luas. Review ini bukan sertifikasi keamanan seluruh aplikasi (`src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx:68-185`; rujukan policy di Bagian 6).
6. **Asisten AI pembelajaran dan administrasi belum terbukti diimplementasikan.** Dokumen proposal yang tersedia justru menguraikan rencana lebih spesifik: asisten pelaporan transaksi read-only dan RAG panduan aplikasi. Dokumen tersebut secara eksplisit menyebut **belum diimplementasikan dan belum dievaluasi** (`docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:1-18`). Chat antarpengguna bukan chatbot AI.
7. **Observasi dan diskusi lisan dengan Ali, karyawan E17 Course, adalah informasi dari pengguna.** Laporan ini tidak memverifikasi wawancara tersebut secara independen, tidak membuat kutipan/notulen/tanggal wawancara, dan tidak mengatribusikan keputusan bisnis kepada Ali tanpa konfirmasi. Belum adanya hasil uji aplikasi yang dinyatakan dalam proposal tidak berarti tidak pernah ada pengujian rekayasa dalam sejarah repositori; keduanya harus dipisahkan.
8. **Batas pembayaran terbaru adalah penerimaan SOURCE, bukan aktivasi.** Laporan Task 3 menyebut `SOURCE_REVIEW_COMPLETE_WITH_EXTERNAL_GATES`, dengan Task 4–5 dan penerimaan eksternal masih tersisa. Ini bukan bukti gateway sudah berjalan di produksi (`docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:1-5,63-70`).

### Cara membaca bukti dan status

- **Sumber aplikasi** membuktikan ada kode/kontrak, bukan keberhasilan operasi.
- **Snapshot database** membuktikan metadata yang teramati pada lingkungan dan waktu tertentu, bukan kondisi sesudahnya atau isi data bisnis.
- **Dokumen rancangan** membuktikan usulan tertulis, bukan kebutuhan yang sudah disahkan atau fitur yang sudah aktif.
- **Riwayat Git** membuktikan isi/riwayat commit, bukan kepemilikan intelektual seluruh modul atau metode pengembangan.
- Seluruh nomor baris mengikuti working tree saat pemeriksaan; dapat bergeser setelah perubahan berikutnya.

Untuk mempersingkat tabel, awalan bukti berikut adalah **alias path**, bukan folder baru:

| Alias | Path lengkap |
|---|---|
| `A/` | `src/app/(lms)/(dashboard)/admin/` |
| `M/` | `src/app/(lms)/(dashboard)/mentor/` |
| `S/` | `src/app/(lms)/(dashboard)/siswa/` |
| `W/` | `src/app/[locale]/(marketing)/` |
| `L/` | `src/lib/` |
| `DB/` | `docs/database-exports/production-2026-11-09T091541Z/` |

Contoh `A/grades/page.tsx:52-79` berarti `src/app/(lms)/(dashboard)/admin/grades/page.tsx`, baris 52–79. Route URL menghilangkan route group seperti `(lms)` dan `(dashboard)`; `[locale]` memakai konfigurasi bahasa.

---

## 1. Arsitektur, teknologi, lingkungan, dan struktur proyek

### 1.1 Versi yang dapat dibuktikan

Rentang dependency pada `package.json` tidak sama dengan versi konkret lockfile. Tabel berikut memakai versi lockfile, kecuali disebutkan lain; versi terpasang/deployment belum diperiksa melalui build atau runtime aplikasi.

| Komponen | Temuan | Bukti |
|---|---|---|
| Identitas paket | `e17course-frontend`, privat, versi paket `0.1.0`; bukan ukuran kematangan produk | `package.json:1-4` |
| Next.js | `16.3.3` | `package.json:23`; `package-lock.json:6768` |
| React / React DOM | `19.2.8` / `19.2.8` | `package-lock.json:7368,7413` |
| TypeScript | deklarasi `^5`; lock `5.9.3` | `package.json:52`; `package-lock.json:8515` |
| Tailwind CSS / plugin PostCSS | deklarasi `^4`; lock keduanya `4.3.3` | `package.json:41,51`; `package-lock.json:2499,8273`; `postcss.config.mjs:1-7` |
| ESLint | deklarasi `^9`; lock `9.39.5`; konfigurasi Next `16.3.3` | `package.json:49-50`; `package-lock.json:4608` |
| Supabase JS / SSR | `2.112.4` / `0.12.5` | `package-lock.json:1919,1944` |
| PostgreSQL | **17.6 pada snapshot produksi**, bukan inferensi dari package Node | `DB/README.md:7-10` |
| Internasionalisasi | `next-intl 4.14.9`; konfigurasi bahasa Indonesia/Inggris | `package-lock.json:6821`; `next.config.ts:1-10`; `src/i18n/routing.ts:1-10` |
| Antarmuka | Radix Slot `1.3.3`, Lucide `1.53.0`, Framer Motion `13.3.0`, Sonner `2.0.8`; grafik Recharts `3.10.1` | `package-lock.json:1785,5188,6607,7467,7961`; `src/components/ui/button.tsx:1-12` |
| PDF/QR | jsPDF `4.2.1`; qrcode `1.5.4`, qrcode.react `4.2.0`, react-qr-code `2.2.0` | `package-lock.json:6224,7305,7328,7431`; `A/batches/[batchId]/certificate-manager.tsx:5-10` |
| Impor/ekspor | PapaParse `5.7.0`, SheetJS/xlsx `0.18.5` | `package-lock.json:7149,8891`; `A/students/import/actions.ts:15-34`; `A/reports/page.tsx:1-15` |
| Email | Nodemailer `10.1.1`; konfigurasi SMTP melalui variabel lingkungan | `package-lock.json:6924`; `L/email-service.ts:1-40` |
| Utilitas lain | date-fns `4.4.0`, React Datepicker `9.1.0`, uuid `14.0.2`, clsx `2.1.1`, tailwind-merge `3.6.0`, tailwindcss-animate `1.0.7` | `package-lock.json:3891,4207,7377,8263,8279,8703` |
| Google OAuth client | @react-oauth/google `0.13.5`; berbeda dari Supabase OAuth redirect marketing | `package-lock.json:1803`; `src/app/(auth)/login/page.tsx:38-72` |
| Node.js | **lokal teramati `v22.22.1`** melalui inspeksi versi; package tidak menetapkan `engines`. `@types/node ^20` adalah tipe, bukan bukti runtime Node 20 | `package.json:1-54`, khususnya `43`; hasil inspeksi lingkungan 9 November 2026, bukan hasil uji aplikasi |

Tidak ada dasar untuk menyebut backend terpisah Express, database MySQL, framework Laravel, atau layanan AI aktif. Tidak ada dasar pula untuk menyebut semua komponen UI berasal dari shadcn/v0/Lovable/Bolt hanya karena menggunakan Radix atau pola komponen tertentu.

### 1.2 Pembagian struktur dan tanggung jawab

| Area | Fungsi aktual | Contoh bukti |
|---|---|---|
| `src/app/(auth)` | Login/reset/alur autentikasi | `src/app/(auth)/login/actions.ts:1-58` |
| `src/app/(lms)/(dashboard)/admin` | Manajemen kelas, akun, akademik, operasional, marketing | `A/programs/actions.ts:1-85`; `A/marketing/actions.ts:633-649` |
| `src/app/(lms)/(dashboard)/mentor` | Kelas yang diampu, materi, tugas, penilaian, review | `M/assignments/actions.ts:346-467` |
| `src/app/(lms)/(dashboard)/siswa` | Kelas, materi, kuis, tugas, proyek, portofolio, komunikasi | `S/courses/page.tsx:28-193` |
| `src/app/[locale]/(marketing)` | Situs marketing, katalog, autentikasi pembeli, checkout, portal pembeli | `W/pembeli/kelas-saya/page.tsx:66-110`; `W/checkout/actions.ts:1-72` |
| `src/app/api`, `src/app/auth/callback` | Webhook pembayaran, cron, callback Auth | `src/app/api/webhooks/duitku/route.ts:1-48`; `src/app/api/cron/daily-class-reminder/route.ts:1-41`; `src/app/auth/callback/route.ts:1-55` |
| `src/lib` | DAL, kapabilitas/tier, transaksi, publikasi, keamanan, adapter provider | `L/access-tier.server.ts:1-142`; `L/payments/duitku-checkout.server.ts:1-60` |
| `src/utils/supabase` | Client browser, client sesi server, service-role, middleware sesi | `src/utils/supabase/admin.ts:1-21`; `src/utils/supabase/middleware.ts:1-60` |
| `supabase/migrations` | SQL perubahan yang tersedia; status apply harus diverifikasi terpisah | `supabase/migrations/20261019000006_explicit_enrollment_tier.sql:502-525` |
| `supabase/drafts` | Paket SQL/source yang **bukan migrasi otomatis dan belum boleh diasumsikan diterapkan** | `supabase/drafts/marketing-checkout-phase3-task3/README.md:1-35` |
| `docs`, `tests`, `.superpowers` | Dokumentasi, source pengujian, catatan pekerjaan/review; bukan otomatis bukti produksi | `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:40-70` |

`tsconfig.json` mengaktifkan antara lain `strict`, `noEmit`, resolusi bundler, JSX React, dan alias `@/*` menuju `./src/*` (`tsconfig.json:1-32`). Next dikonfigurasi melalui plugin next-intl (`next.config.ts:1-10`).

### 1.3 Alur layanan

```text
Browser React
  ├─ halaman client → Supabase browser client → Auth / PostgreSQL-RLS / Storage / Realtime
  └─ halaman server / Server Action / Route Handler
       ├─ Supabase client sesi → akses menurut sesi dan RLS
       ├─ service-role client → akses istimewa setelah guard aplikasi yang wajib benar
       ├─ adapter Duitku → layanan pembayaran eksternal (keberhasilan belum dibuktikan di sini)
       └─ Nodemailer → SMTP (delivery belum dibuktikan di sini)
```

Bukti jalur langsung browser: `A/programs/[programId]/page.tsx:119-173`, `S/quiz/[quizId]/page.tsx:68-135`. Bukti jalur server: `L/chat-access.server.ts:213-260`, `L/payments/duitku-checkout.server.ts:1-60`. **Service-role bukan pelindung RLS tambahan**; penggunaannya membutuhkan otorisasi dan pembatasan data sendiri.

### 1.4 Development, deployment, konfigurasi, dan Raspberry Pi

- Script tersedia: `next dev --webpack`, `next build`, `next start`, dan `eslint` (`package.json:5-10`). Script tersedia tidak berarti telah dijalankan dalam pemeriksaan ini.
- README masih menunjukkan bootstrap `create-next-app`; petunjuk Vercel pada README bukan bukti aplikasi benar-benar dideploy di sana (`README.md:1-35`).
- Ada `vercel.json` dengan cron `/api/cron/daily-class-reminder`, `0 0 * * *` (`vercel.json:1-8`). Secara jadwal UTC ini bersesuaian pukul 07.00 WIB, **jika** scheduler memang aktif dan menggunakan UTC. Route, secret, dukungan plan, dan delivery tetap perlu diverifikasi.
- Variabel yang relevan meliputi `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` untuk koneksi client/sesi, `SUPABASE_SERVICE_ROLE_KEY` untuk client istimewa, variabel SMTP untuk email, dan konfigurasi server Duitku/cron. Laporan ini tidak membaca atau menampilkan nilainya (`src/utils/supabase/admin.ts:1-21`; `L/email-service.ts:1-40`; `L/payments/duitku-checkout-config.server.ts:1-80`; `src/app/api/cron/daily-class-reminder/route.ts:1-41`).
- **Hosting produksi, Node produksi, proses CI/CD, backup operasional, dan perangkat server belum dapat dipastikan.** Tidak ditemukan bukti yang cukup untuk menyatakan penggunaan Raspberry Pi. Istilah **Pi** pada instruksi agent adalah nama tool/harness, bukan bukti perangkat Raspberry Pi (`AGENTS.md:12-18`).

---

## 2. Inventaris fitur yang ditemukan

**Legenda kondisi:** **UI** = antarmuka/contoh saja; **DS** = implementasi server dan/atau penyimpanan tersedia; **PS** = sebagian terhubung/ada ketergantungan belum selaras; **BT** = belum tersedia/rencana. **Semua baris memerlukan verifikasi runtime (V)**; DS bukan pernyataan lulus uji. Tanda **C** pada proses berarti query/mutasi langsung dari client Supabase, **SA** Server Action/DAL, **API** Route Handler, **RPC** fungsi database.

Tabel mencakup modul dan alur yang ditemukan, termasuk halaman duplikat/legacy yang memiliki kondisi berbeda. Bukan klaim setiap tombol dan setiap policy telah diaudit menyeluruh. Halaman marketing daftar kelas/program, kurikulum, tentang-kami, dan form verifikasi dikelompokkan dalam situs marketing/sertifikat; route keberadaannya tidak dihitung sebagai fitur backend tersendiri (`W/verifikasi/page.tsx:18-24,61-65`; `src/components/marketing/VerifikasiForm.tsx:11-25`). Jalur `/admin/marketing/manual-access` mengarahkan ke pengelolaan order, bukan pemberian hak manual baru yang independen (`A/marketing/manual-access/page.tsx:6-17`).

### 2.1 Publik, akun, marketing, dan transaksi

| Fitur | Aktor | Halaman/route | Proses server | Tabel/RPC | Kondisi implementasi | Kekurangan | Bukti file |
|---|---|---|---|---|---|---|---|
| Situs marketing, program, harga, kurikulum | Publik/admin | `/{locale}`, halaman program; `/admin/marketing/programs` | SA katalog dan sinkronisasi; sebagian data presentasi lokal | `marketing_content`, `marketing_programs`, `marketing_program_tiers`, `marketing_program_curriculum` | DS/PS + V | Angka rating/alumni yang dapat diedit bukan hasil evaluasi otomatis; pemetaan LMS wajib jelas | `A/marketing/program-actions.ts:454-545`; `A/marketing/programs/page.tsx:977-1026,1107`; `src/components/marketing/data/marketing-data.ts:1-35` |
| Pelacakan kunjungan | Publik/admin | Situs marketing; dashboard admin | SA merekam path/session/user jika ada | `marketing_page_views` | DS + V | Kegagalan ditangani diam-diam; bukan analitik terverifikasi/bukti jumlah pengguna aktual | `W/marketing-actions.ts:7-37`; `A/page.tsx:53-90` |
| Leads/CRM dan pengguna web | Admin/pembeli | `/admin/marketing/leads` | SA baca/kelola leads dan akun web | `marketing_leads`, `users`, view terkait | DS/PS + V | Relasi lead–akun–order dan hak admin perlu diuji; fallback view bukan pengganti kontrak skema yang pasti | `A/marketing/leads-actions.ts:1-90`; `A/marketing/leads/users-actions.ts:1-80` |
| Login email/password dan cookie sesi | Admin/mentor/siswa/pembeli | `/login` | SA Supabase Auth, baca role, redirect | Auth, `users` | DS + V | Alias admin tidak konsisten; redirect bukan otorisasi seluruh data | `src/app/(auth)/login/actions.ts:1-58` |
| Registrasi/Google/callback marketing | Pembeli | Halaman auth marketing; `/auth/callback` | Supabase Auth/OAuth; SA cek profil kanonikal; callback validasi return | Auth, `users` | PS + V | Profil tidak otomatis diperbaiki; profil hilang menghasilkan `PROFILE_UNAVAILABLE`; provider/trigger belum diverifikasi | `L/marketing-auth-flow.server.ts:1-80`; `src/app/auth/callback/route.ts:1-55` |
| Google login pada halaman umum | Semua akun | `/login` | Client `signInWithIdToken`; query pembeda admin | Auth, `admin_users`, `users` | PS + V | `admin_users` tidak ada pada snapshot; alur ini berbeda dari OAuth marketing | `src/app/(auth)/login/page.tsx:1-170`; `DB/INVENTORY.md:40-90` |
| Profil pembeli | Pembeli | `/{locale}/pembeli/akun` | SA own-profile, field terbatas | `users` | DS + V | Tidak mengubah role; sinkronisasi profil Auth dan kebijakan per field tetap perlu diuji | `L/marketing-account.server.ts:23-59,70-160` |
| Profil LMS, avatar dan pemulihan password | Akun LMS | `/profile`, reset menuju `/update-password` | C own-profile update, Storage, Supabase Auth reset-password | `users`, bucket `avatars`, Auth | DS + V | Avatar dibatasi 2 MB pada client; callback/reset email dan policy field/objek perlu diverifikasi | `src/app/(lms)/(dashboard)/profile/page.tsx:37-65,100-140` |
| Riwayat percakapan pembeli | Pembeli dengan membership sah | `/{locale}/pembeli/riwayat-chat` | Server page auth; SA/DAL baca room dan pesan; stale-response guard di client | Chat rooms/participants/messages dan RPC akses | DS/PS + V | Read-only riwayat percakapan manusia, bukan asisten AI; RPC/RLS masih harus sesuai lingkungan | `W/pembeli/riwayat-chat/page.tsx:25-55`; `W/pembeli/riwayat-chat/client.tsx:19-145`; `L/chat-access.server.ts:41-78,213-260` |
| Checkout legacy transfer | Pembeli/admin | `/{locale}/checkout`; daftar order admin | SA validasi sesi, katalog, harga server; junior diarahkan ke modular | `checkout_orders`, program/tier, `payment_accounts` | DS/PS + V | Bukan satu kontrak dengan canonical; mapping tier/batch dan bukti bayar harus benar | `A/marketing/actions.ts:284-540` |
| Unggah bukti transfer dan konfirmasi | Pembeli/admin | Halaman pembayaran; `/admin/marketing/orders` | SA ownership/format; RPC konfirmasi legacy | Storage `payment-proofs`; `confirm_checkout_order`, `video_access`, `enrollments` | DS/PS + V | Unggah tidak memberi akses; penerimaan hasil RPC dan kontrak kolom perlu diselaraskan dengan snapshot | `A/marketing/actions.ts:803-1100,1784-1935`; `DB/schema-reference.sql:1024-1245` |
| Pembelian modul manual lama | Pembeli/admin | Checkout/pembayaran modul | SA/RPC order modular dan grants | `create_modular_checkout_order`, `confirm_modular_checkout_order`, `checkout_order_items`, `module_access_grants` | PS + V | Objek/RPC tidak terdapat pada snapshot produksi yang dipakai laporan ini | `L/modular-checkout.server.ts:1-120`; `L/module-commerce.server.ts:1-90` |
| Gateway Duitku canonical | Pembeli/admin | Checkout; `/{locale}/pembeli/payment/[orderId]` | SA readiness/create/read/reconcile/cancel; adapter dan RPC | Intent, item snapshot, `payment_invoices`, grants/events/outbox; RPC v1 | PS, SOURCE-only + V | SQL draft belum berarti installed; bundle diblokir; Task 4–5/external gates tersisa | `W/checkout/actions.ts:1-76`; `L/payments/duitku-checkout.server.ts:1-155`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:1-15,63-70` |
| Webhook dan fulfillment canonical | Provider/server | `/api/webhooks/duitku` | API verifikasi signature/binding/status otoritatif; settlement RPC | `payment_invoices`, `settle_duitku_invoice_v1` | DS source/PS lingkungan + V | Bukan bukti webhook/provider produksi cocok atau aktif; tidak boleh menjalankan order-only grant | `src/app/api/webhooks/duitku/route.ts:129-245,270-337`; `L/payments/duitku-fulfillment.server.ts:364-440,464-495` |
| Akun pembayaran dan pengelolaan order | Admin | `/admin/marketing/payment-accounts`, `/admin/marketing/orders` | C/SA CRUD, filter, konfirmasi legacy atau reconcile canonical | `payment_accounts`, `checkout_orders`; canonical RPC | DS/PS + V | Policy akun pembayaran pada snapshot terlalu luas; canonical tidak boleh melalui paid shortcut legacy | `A/marketing/payment-accounts/page.tsx:1-100`; `A/marketing/actions.ts:633-802` |
| Kelas Saya, modul, lesson/video | Pembeli | `/{locale}/pembeli/kelas-saya`, portal belajar | C ringkasan + DAL server entitlement/URL per lesson | Orders, `video_access`, modules/lessons/grants | PS + V | Diskriminator modular lama berpotensi memberi fallback full-program untuk order canonical; lihat Bagian 6 | `W/pembeli/kelas-saya/page.tsx:231-270`; `L/marketing-learning.server.ts:439-516,758-820` |

### 2.2 Administrasi dan operasional

| Fitur | Aktor | Halaman/route | Proses server | Tabel/RPC | Kondisi implementasi | Kekurangan | Bukti file |
|---|---|---|---|---|---|---|---|
| Dashboard admin | Admin | `/admin` | C agregasi hitungan, grafik dan daftar ringkas | Users, batches, enrollments, imports, orders, sessions, requests | DS/PS + V | Sebagian label/metrik tidak identik dengan definisi bisnis; bukan audit aktivitas kronologis lengkap | `A/page.tsx:42-190` |
| Dashboard marketing | Admin | `/admin/marketing/dashboard` | SA statistik order/kunjungan | `checkout_orders`, `marketing_page_views` | DS + V | Revenue menggunakan status aplikasi, bukan rekonsiliasi bank/laba; label UI perlu cocok dengan definisi agregasi | `A/marketing/dashboard/page.tsx:26-87`; `A/marketing/actions.ts:1361-1440` |
| Pengelolaan staf internal | Admin | `/admin/users` | SA membuat staf, mengubah role, ban Auth dan penugasan mentor | Auth, `users`, `batch_mentors` | DS + V | Hanya admin/mentor sebagai role staf; pembaruan profil dan metadata Auth terpisah; ban bukan delete | `A/users/actions.ts:40-75,100-166,167-219`; `A/users/page.tsx:52-130` |
| CRUD program dan template kurikulum | Admin | `/admin/programs`, `/admin/programs/[programId]` | SA CRUD program; C simpan sesi template | `programs`, `program_sessions`, template `program_*` | DS + V | Penyimpanan multioperasi bukan otomatis satu transaksi; scope admin perlu konsisten | `A/programs/actions.ts:6-85`; `A/programs/[programId]/page.tsx:119-173` |
| Batch, mentor, peserta, generate/reset sesi | Admin | `/admin/batches/[batchId]` | C salin template dan materi ke batch, ubah mentor/enrollment | `batches`, `batch_mentors`, `enrollments`, `sessions`, `materials` | DS/PS + V | Reset/hapus lalu salin berisiko parsial; perubahan template tidak membuktikan batch lama ikut tersinkron | `A/batches/[batchId]/page.tsx:205-360` |
| Tier peserta per enrollment | Admin | Detail batch | SA admin + RPC terikat enrollment | `enrollments.tier`, `set_enrollment_tier` | PS + V | Kolom/RPC tidak ada pada snapshot; tidak boleh backfill NULL secara sembarang | `A/batches/tier-actions.ts:1-45`; `supabase/migrations/20261019000006_explicit_enrollment_tier.sql:502-525` |
| Pengaturan detail sesi dan presensi admin | Admin | `/admin/batches/[batchId]/sessions/[sessionId]` | C update jadwal/status/meeting-link/flag BNSP; tabel presensi contoh | Sessions/tasks/quizzes; absensi pada tab ini mock | DS untuk sesi, UI untuk presensi + V | Jangan menyamakan tab “Tabel Absensi (Mock)” dengan presensi mentor/siswa yang menulis DB | `A/batches/[batchId]/sessions/[sessionId]/page.tsx:37-141,557-568` |
| Peserta manual dan reset akses akun | Admin | `/admin/students` | SA Auth admin, profil, enrollment/video; reset-password email | Auth, `users`, `enrollments`, `video_access` | DS/PS + V | Ada password awal tetap dalam source, nilainya tidak disalin; lintas Auth/DB tidak atomik; “aktivasi ulang” memakai reset password | `A/students/actions.ts:7-116,118-146` |
| Impor massal CSV/XLSX | Admin | `/admin/students/import` | SA per baris, hasil parsial dan job | `bulk_import_jobs`, Auth/users/enrollments | DS + V | Tidak semua hasil uncertain boleh dicoba ulang otomatis; kontrak duplikasi dan rollback perlu diuji | `A/students/import/actions.ts:15-80,300-410` |
| Akun mentor dan penugasan | Admin | `/admin/mentors` | SA buat akun, assign batch, ban/nonaktif | Auth, `users`, `batch_mentors` | DS + V | Penghapusan akun berbeda dari ban; status aktif di presentasi tidak selalu berasal dari status Auth | `A/mentors/actions.ts:7-85,157-200` |
| Penilaian/ranking admin | Admin | `/admin/grades` | C baca nilai akhir dan kehadiran | `enrollments.final_grade`, `attendance_percentage` | PS + V | Detail komponen kuis/tugas/proyek diisi 0; tidak ada rumus agregasi yang dibuktikan halaman ini | `A/grades/page.tsx:48-82` |
| Laporan akademik/growth/sertifikat | Admin | `/admin/reports` | C query dan pembuatan XLSX | Enrollments/users/certificates | DS/PS + V | Kolom komponen akademik `N/A`, label bobot 30/30/40 tidak sama dengan settings; batas 70 pada ekspor bukan aturan resmi | `A/reports/page.tsx:125-166` |
| Laporan presensi terpisah | Admin | `/admin/reports/attendance` | Tidak ditemukan proses penyimpanan pada halaman contoh | Data contoh lokal | UI + V | Bukan laporan presensi aktual; tombol ekspor belum menjadi bukti ekspor bekerja | `A/reports/attendance/page.tsx:1-110` |
| Daftar/revoke sertifikat global | Admin | `/admin/certificates` | C daftar dan update revoked | `certificates` | DS/PS + V | Fitur template/distribusi global mengandung simulasi; revoke nyata di source tidak membuktikan distribusi otomatis | `A/certificates/page.tsx:101-120,410-420,560-580` |
| Template dan penerbitan PDF per batch | Admin | Pengelola sertifikat di detail batch | C JPG/QR/jsPDF/upload/insert | Storage template/PDF, `certificates`, enrollments | DS/PS + V | Penerbitan menerima status peserta tertentu tanpa pipeline kelulusan lengkap; tidak ada bukti auto-issue menyeluruh | `A/batches/[batchId]/certificate-manager.tsx:1-20,47-178` |
| BNSP internal | Admin/mentor yang ditugaskan | `/admin/bnsp` dan jalur mentor terkait | SA capability, penugasan, assessment | `bnsp_progress`, enrollments, tasks/submissions | PS + V | Tabel tidak ada di snapshot; bukan integrasi lembaga sertifikasi eksternal atau bukti sertifikat BNSP resmi | `A/bnsp/actions.ts:51-150,157-220` |
| Moderasi/showcase portofolio | Admin | `/admin/portfolios` | SA daftar/showcase/hapus; DAL/RPC suspension publik | `portfolio_projects`, users, publication consent | DS/PS + V | Showcase tidak dengan sendirinya memeriksa validated; consent/RPC belum ada di snapshot | `A/portfolios/actions.ts:25-117`; `L/portfolio-moderation.server.ts:230-345` |
| Broadcast | Admin | `/admin/broadcast` | SA penerima, histori, notifikasi in-app | `broadcasts`, `in_app_notifications` | DS/PS + V | Teks UI menyebut email, tetapi action ini hanya insert DB; histori dan notifikasi tidak satu transaksi | `A/broadcast/actions.ts:46-137`; `A/broadcast/page.tsx:66-77` |
| Pengingat kelas harian | Admin/mentor/peserta | API cron; notifikasi/email | API otorisasi cron; worker sesi WIB, log dan SMTP | `sessions`, `class_reminder_logs`, notifikasi | PS + V | Tabel log tidak ada di snapshot; receipt email tidak diperiksa sebelum status sent; scheduler/delivery belum diverifikasi; bukan reminder pembayaran | `src/app/api/cron/daily-class-reminder/route.ts:1-41`; `L/class-reminders.server.ts:44-120`; `vercel.json:1-8` |
| Helpdesk admin | Admin | `/admin/helpdesk` | SA daftar/reply/resolve | `helpdesk_tickets`, `helpdesk_messages` | DS, guard perlu ditinjau + V | Beberapa action hanya mengecek login; perlu role admin dan ownership/scope di server, bukan asumsi dari route | `A/helpdesk/actions.ts:6-99` |
| Pengaturan dan permintaan bobot | Admin/mentor | `/admin/settings`, indikator dashboard | SA baca/simpan JSON settings; tampilan request | `global_settings`, `batch_weight_requests` | DS/PS + V | Tersimpan tidak berarti ditegakkan pada semua kuis/sertifikat/sesi; indikator bukan workflow persetujuan lengkap | `A/settings/actions.ts:1-94`; `A/settings/page.tsx:104-115`; `A/page.tsx:92-190` |
| Audit aktivitas | Admin/server | Halaman audit admin | SA baca admin; penulisan file JSON lokal | File lokal, bukan tabel `audit_logs` untuk jalur ini | DS/PS + V | Maksimum 1.000 entri, tidak append-only; durability/concurrency/serverless belum dibuktikan; isi log tidak dibaca dalam audit ini | `src/utils/logger-actions.ts:8-80` |

### 2.3 Mentor

| Fitur | Aktor | Halaman/route | Proses server | Tabel/RPC | Kondisi implementasi | Kekurangan | Bukti file |
|---|---|---|---|---|---|---|---|
| Dashboard/kalender/kelas | Mentor | `/mentor`, `/mentor/batches/[batchId]` | Server page/C query batch/sesi | `batch_mentors`, batches/sessions/notifications | DS/PS + V | Pending assignment diinisialisasi 0; beberapa statistik peserta/recent submissions contoh | `M/page.tsx:7-70`; `M/batches/[batchId]/page.tsx:1-145` |
| Materi/tugas/kuis per sesi | Mentor | `/mentor/batches/[batchId]/sessions/[sessionId]` | C insert/update/delete | `materials`, `tasks`, `quizzes`, `quiz_questions` | DS + V | Mutasi langsung butuh RLS tepat; variasi tipe soal/editor tidak boleh diasumsikan lengkap | `M/batches/[batchId]/sessions/[sessionId]/page.tsx:160-293` |
| Buat tugas dari halaman khusus | Mentor | `/mentor/assignments/create` | Form dan opsi contoh | Tidak ada submit penyimpanan pada halaman ini | UI + V | Tombol distribusi tanpa handler; berbeda dari pembuatan tugas pada detail sesi yang nyata | `M/assignments/create/page.tsx:8-44` |
| Presensi manual | Mentor | Detail sesi | C insert/update/delete; alpha berarti hapus/tidak ada row | `attendances` | DS + V | Restriksi waktu pada UI bukan jaminan server/RLS; perlu scope mentor–batch | `M/batches/[batchId]/sessions/[sessionId]/page.tsx:295-324` |
| Daftar tugas, penilaian, feedback | Mentor | `/mentor/assignments`, detail submission | SA simpan manual grade dan feedback | `task_submissions`, `manual_grades`, enrollments | DS/PS + V | Mutasi grade perlu penguatan/validasi penugasan mentor; belum pipeline nilai akhir | `M/assignments/actions.ts:346-467` |
| Proyek akhir batch | Mentor | Detail batch, tab final project | C membuat sesi sistem dan tugas | `sessions`, `tasks.is_final_project` | DS + V | Dua insert terpisah bukan transaksi; kontrol peserta/tier di semua jalur belum seragam | `M/batches/[batchId]/page.tsx:142-204` |
| Review/penilaian proyek akhir | Mentor | `/mentor/projects`, `/mentor/projects/[projectId]` | Server page/SA baca submission dan simpan grade/feedback | `task_submissions`, `manual_grades`, enrollments | DS/PS + V | Jalur grade terpisah dari tugas biasa; mutasi belum menunjukkan verifikasi penugasan mentor, agregasi final belum terbukti | `M/projects/page.tsx:1-10`; `M/projects/actions.ts:347-465` |
| Laporan kuis | Mentor | Laporan/riwayat kuis kelas | SA baca terbatas kelas pada helper terkait | `quiz_attempts`, quizzes, enrollments | DS/PS + V | Interpretasi badge/ambang UI perlu seragam dengan `is_passed` dan passing grade kuis | `M/quizzes/actions.ts:22-115`; `M/quizzes/page.tsx:80-104,218-230` |
| Review portofolio melalui daftar/modal | Mentor | `/mentor/portfolio-review` | SA daftar pending dan review | `portfolio_projects`, `batch_mentors` | DS/PS + V | Daftar juga memasukkan proyek tanpa batch; mutasi wajib mengikat mentor–batch–pemilik | `M/portfolio-review/actions.ts:1-107` |
| Review portofolio halaman detail lama | Mentor | `/mentor/portfolio-review/[id]` | Data `MOCK_PORTFOLIO` dan alert | Tidak ada review DB pada handler yang ditampilkan | UI + V | Alert “sertifikat siap” bukan penerbitan sertifikat | `M/portfolio-review/[id]/page.tsx:9-43` |
| Percakapan dan helpdesk | Mentor | `/mentor/messages`, helpdesk | SA/DAL membership, RPC dan Realtime; query ticket | Chat tables/RPC; helpdesk | DS/PS + V | RPC chat tidak ada di snapshot; beberapa attachment/menu/indikator online belum fungsional | `M/messages/actions.ts:1-58`; `M/helpdesk/actions.ts:7-114`; `L/chat-access.server.ts:41-78,291-360` |

### 2.4 Siswa, hasil belajar, dan halaman publik

| Fitur | Aktor | Halaman/route | Proses server | Tabel/RPC | Kondisi implementasi | Kekurangan | Bukti file |
|---|---|---|---|---|---|---|---|
| Dashboard, kelas dan jadwal | Siswa aktif | `/siswa`, `/siswa/courses` | Server page/C enrollment dan sesi | Enrollments/batches/sessions/notifications | DS/PS + V | Courses memilih satu enrollment tier tertinggi; belum berarti UI menampilkan semua kelas secara utuh; beberapa placeholder | `S/page.tsx:9-120`; `S/courses/page.tsx:28-193` |
| Presensi mandiri | Siswa | `/siswa/courses` | C cek enrollment lalu insert | `attendances` | DS + V | UI/waktu klien dan query enrollment tidak menggantikan kebijakan server; pemalsuan lintas sesi perlu dicegah | `S/courses/page.tsx:133-178` |
| Materi dan tombol selesai | Siswa | `/siswa/learn/[sessionId]/[materialId]` | C baca dua objek; completion state React | `sessions`, `materials`; tidak menulis progres pada handler | PS/UI progres + V | Belum persisten; relasi materi–sesi dan hak kelas tidak dicek eksplisit pada handler ini | `S/learn/[sessionId]/[materialId]/page.tsx:27-50` |
| Portal video legacy | Siswa/pembeli | `/siswa/video` | C data akses + data/video presentasi lokal | `video_access`; data marketing lokal | PS/UI + V | `canWatchVideo()` selalu true; bukan bukti proteksi video/progres permanen | `S/video/page.tsx:10-24` |
| Kuis reguler | Siswa | `/siswa/quiz/[quizId]` | **C** mengambil kunci, menghitung dan menyimpan skor | `quizzes`, `quiz_questions`, `quiz_attempts` | DS, tidak aman sebagai penilaian otoritatif + V | `correct_answer` masuk browser; retry, skor dan waktu sebagian ditentukan client | `S/quiz/[quizId]/page.tsx:68-185` |
| Kuis BNSP internal | Siswa complete/bootcamp sah | Halaman kuis yang sama, cabang BNSP | SA proyeksi tanpa kunci; scoring, capability, deadline/retry | `quiz_attempts`, `bnsp_progress`, enrollments | DS/PS + V | Tabel/kolom belum selaras snapshot; beberapa tulis/kompensasi bukan transaksi SQL atomik | `S/quiz/bnsp-actions.ts:20-65,70-211` |
| Tugas/link/file dan feedback | Siswa | `/siswa/assignments`, detail tugas | C unggah/insert; SA khusus BNSP | Storage `task-submissions`, `task_submissions`, grades | DS/PS + V | Guard list dan detail tidak sama; batas deadline UI/unggahan perlu enforcement server | `S/assignments/page.tsx:160-229`; `S/assignments/[assignmentId]/page.tsx:32-138`; `S/assignments/bnsp-actions.ts:1-85` |
| Proyek akhir siswa | Siswa | `/siswa/projects` | C daftar dan unggah submission | Sessions/tasks/submissions | DS/PS + V | Jalur ini belum menunjukkan pemeriksaan tier/aktif yang sama dengan action BNSP | `S/projects/page.tsx:21-65,122-175` |
| Sertifikat milik peserta | Siswa | Halaman sertifikat siswa | C baca enrollment/sertifikat sendiri dan PDF | `certificates`, `enrollments` | DS + V | Tautan PDF bukan bukti penerbitan otomatis berdasarkan seluruh syarat kelulusan | `S/certificates/page.tsx:1-115` |
| Verifikasi sertifikat publik | Publik | `/verify/[certId]` | DAL server exact token/nomor, DTO minimal, status revoked | Certificates/enrollments/users/batch/program | DS + V | Akses dokumen Storage dan data publik tetap perlu diuji; tidak menampilkan seluruh profil | `L/public-certificate.server.ts:98-140,280-318`; `src/app/verify/[certId]/page.tsx:1-45` |
| Portofolio draft–submit–review | Siswa/mentor | `/siswa/portfolio`, daftar review mentor | SA ownership/status; review terpisah | `portfolio_projects` | DS/PS + V | UI edit rejected tidak sepenuhnya sesuai action yang membatasi draft; public button tidak membuktikan publikasi | `S/portfolio/actions.ts:1-215`; `M/portfolio-review/actions.ts:1-107` |
| Consent/suspension dan profil portofolio publik | Pemilik/admin/publik | Portal portofolio publik dan pengaturan | DAL server consent + moderation + recheck | Users, `portfolio_publication_consents`, certs, RPC consent/suspension | PS + V | Objek consent/RPC tidak ada di snapshot; DAL publik tidak otomatis memuat semua `portfolio_projects` | `L/portfolio-publication.server.ts:1-110`; `L/public-portfolio.server.ts:55-65,87-170`; `L/portfolio-moderation.server.ts:230-345` |
| Pesan kelas/DM | Siswa/mentor | `/siswa/messages`, `/mentor/messages` | SA membership, sender sesi, RPC DM dan Realtime | Chat rooms/participants/messages, RPC akses/DM | DS/PS + V | Bukan chatbot AI; keamanan bergantung RPC/RLS yang sesuai dan saat ini tidak ada pada snapshot | `S/messages/actions.ts:1-99`; `L/chat-access.server.ts:41-78,213-260,291-360` |
| Helpdesk peserta | Siswa/mentor | Portal helpdesk masing-masing | SA own-list, ticket/message, reply | Helpdesk tickets/messages | DS + V | Ticket dan pesan awal terpisah; reply perlu pemeriksaan kepemilikan eksplisit selain RLS | `S/helpdesk/actions.ts:7-114` |
| AI pembelajaran/administrasi | Aktor usulan, belum disahkan | Tidak ditemukan route asisten AI executable yang sesuai | Belum ditemukan pipeline model/retrieval/publishing | Belum ada kontrak AI operasional yang terverifikasi | BT | Ruang lingkup terkini berbeda dengan draf asisten pelaporan; komponen dan approval perlu keputusan | `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:1-18,135-180` |

---

## 3. Alur bisnis dan aturan yang benar-benar tampak

### 3.1 Rangkaian end-to-end dan titik putus

| Tahap | Pelaku dan proses yang ditemukan | Batas/kesenjangan |
|---|---|---|
| 1. Pendaftaran/login | Pembeli melalui Auth; admin membuat peserta/mentor manual atau impor; profil ada di `users` | Pembuatan Auth dan profil/enrollment lintas sistem tidak otomatis atomik. Profil marketing hilang ditolak aman, bukan dibuat dengan role tebakan (`L/marketing-auth-flow.server.ts:25-80`; `A/students/actions.ts:7-116`) |
| 2. Pemilihan paket/program/modul | Harga dan produk harus berasal katalog server; tier/permodul dibedakan | Nama dagang “Paket 1/2/3”, “Senior” belum boleh diasumsikan sama dengan tier kode (`docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:36-60`) |
| 3. Pembuatan order | Legacy transfer, modular manual lama, dan canonical gateway mempunyai kontrak berbeda | Jangan mencampur manual proof dengan canonical invoice. Canonical baru memerlukan readiness dan approval eksplisit (`A/marketing/actions.ts:1784-1904`; `W/checkout/actions.ts:1-76`) |
| 4. Pembayaran/verifikasi | Legacy: admin dan RPC setelah proof/mapping. Canonical: status provider otoritatif, binding invoice dan settlement RPC | Redirect/return URL, proof upload, atau label paid saja bukan bukti pemberian semua hak. UNKNOWN tidak boleh membuat invoice baru membabi buta (`L/payments/duitku-checkout.server.ts:1-155`; laporan Task 3 baris 11–38) |
| 5. Hak video/modul dan penempatan kelas | `video_access`, grant modul dengan parent order sah; kelas membutuhkan enrollment aktif pada batch valid | Mapping program marketing–LMS harus benar; canonical bundle/enrollment belum selesai. Tidak memilih batch pertama/terbaru secara arbitrer (`A/marketing/actions.ts:929-967`; `L/access-tier.server.ts:1-142`) |
| 6. Pembentukan kelas dan sesi | Admin menyalin template program ke sesi batch; mentor mengisi materi/tugas/kuis | Salinan bukan relasi live ke template. Reset/generate dapat parsial karena beberapa operasi terpisah (`A/batches/[batchId]/page.tsx:205-360`) |
| 7. Belajar/presensi/progres | Siswa membuka materi, presensi; mentor koreksi presensi | Completion viewer hanya state lokal; progres berdasarkan sesi selesai tidak sama dengan progres individu (`S/learn/[sessionId]/[materialId]/page.tsx:27-50`; `S/courses/page.tsx:28-193`) |
| 8. Kuis/tugas/proyek dan nilai | Reguler masih browser; BNSP memakai SA; mentor menulis `manual_grades` | Belum terbukti satu pipeline agregasi nilai akhir yang konsisten dan otoritatif (`S/quiz/[quizId]/page.tsx:68-185`; `M/assignments/actions.ts:346-467`) |
| 9. Kelulusan dan sertifikat | Ada `final_grade`, status enrollment, template dan generator PDF per batch | Belum terbukti transisi otomatis memenuhi seluruh presensi/nilai/proyek/portofolio sebelum issuance (`A/grades/page.tsx:48-82`; `A/batches/[batchId]/certificate-manager.tsx:90-178`) |
| 10. Portofolio dan publikasi | Draft/pending/review proyek; consent pemilik dan suspension admin pada DAL terpisah | Validasi proyek, showcase, opt-in publik, dan sertifikat adalah state berbeda; tidak otomatis saling mengesahkan (`S/portfolio/actions.ts:1-215`; `L/public-portfolio.server.ts:55-65,87-170`) |
| 11. Informasi ke pengguna | In-app broadcast, chat/helpdesk, reminder kelas dan SMTP | Tersimpan/diantrekan tidak sama dengan terkirim. Outbox canonical adalah intent, bukan delivery receipt; worker notifikasi pembayaran belum boleh dianggap selesai (`A/broadcast/actions.ts:100-137`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:63-70`) |

### 3.2 Tier dan capability

`junior` adalah akses belajar mandiri/video, bukan enrollment kelas kanonikal. `expert` memberi live mentoring tetapi bukan BNSP; `complete` dan `bootcamp` mencakup capability BNSP dalam matriks kode. Kode enrollment kanonikal mengakui `expert`, `complete`, `bootcamp`; tier tidak dikenal/NULL tidak otomatis berubah menjadi complete/bootcamp (`L/access-tier.ts:1-158`).

`requireCapability` dengan `batchId` memeriksa enrollment aktif milik user pada batch tersebut dan tier yang sah. Tanpa batch, helper mencari tier aktif yang sah; fallback video aktif belum kedaluwarsa hanya memberi junior. Error DB tidak dipakai sebagai alasan melonggarkan akses (`L/access-tier.server.ts:1-142`). **Keberadaan helper tidak membuktikan semua route memanggilnya.**

### 3.3 Angka, progres, penguncian, penilaian, kelulusan

| Aturan | Yang ditemukan dalam source | Kedudukan terhadap aturan resmi E17 |
|---|---|---|
| Minimal presensi | Default settings 80% | Nilai default, belum terbukti disepakati/diterapkan pada penerbitan sertifikat |
| Passing grade umum | Default settings 70 | Bukan bukti semua kuis dan batch harus memakai 70 |
| Bobot nilai | Default settings presensi 10%, tugas+kuis 40%, proyek akhir 50%; UI membatasi total 100 | Rumus agregasi final menyeluruh belum dibuktikan; distribusi porsi tugas vs kuis belum ditetapkan di default ini |
| Ketidakkonsistenan laporan | Ekspor melabeli kuis 30%, tugas 30%, proyek 40%, tetapi nilainya `N/A`; status lulus berdasarkan `final_grade >= 70` | Tidak boleh digunakan sebagai rumus bisnis resmi atau hasil perhitungan komponen |
| Keterlambatan | Default grace 24 jam | Penerapan konsisten pada submit client/SA belum terbukti |
| Pengulangan kuis | Default global 3; kuis juga mempunyai `max_retries` sendiri; reguler mengatur percobaan/simpan lewat client, BNSP memeriksa server | Prioritas global vs per-kuis, score attempt yang dipakai, remedial, dan exception resmi **belum ditetapkan** |
| Passing grade kuis | Reguler membaca `quiz.passing_grade`; BNSP memakai nilai kuis atau fallback 70 | Perlu keputusan aturan kosong/default dan keseragaman badge/report |
| Selesai materi | Tombol viewer hanya `setIsCompleted(true)`; tidak insert `material_progress` | Belum menjadi rekam progres individual persisten |
| Unlock sesi | Ada status sesi/konsep unlock dalam sumber dan tabel | Satu aturan resmi prasyarat presensi/kuis/tugas per sesi beserta enforcement seluruh jalur **belum ditetapkan** |
| Final grade dan kelulusan | Dashboard membaca `enrollments.final_grade`, tidak menghitung komponen | Sumber otoritatif nilai, pembulatan, kelulusan ulang, dan siapa mengesahkan **belum ditetapkan** |
| Syarat portofolio | Default `requirePortfolioValidation: true` | Bukan bukti generator sertifikat memeriksa validasi ini |
| Sesi/perangkat | Helper idle menetapkan 12 jam, touch throttle 5 menit; cookie remember-me pada login 8 jam; settings default timeout 60 menit dan maksimum 2 perangkat | Tiga konfigurasi berbeda, bukan satu durasi efektif yang sudah diuji. Penegakan device limit/default settings di semua jalur belum terbukti |
| Penerbitan sertifikat | Generator batch memakai data enrollment dan menciptakan PDF/row; tidak terlihat pemeriksaan lengkap atas seluruh default | Syarat resmi, nomor, penandatangan, auto/manual, revocation dan penerbitan ulang perlu disahkan |
| BNSP | Capability dan assessment internal | Standar kompetensi, asesor resmi, lembaga penerbit dan integrasi eksternal **belum ditetapkan/terbukti** |

Bukti angka/default: `A/settings/actions.ts:1-94`; validasi jumlah bobot: `A/settings/page.tsx:104-115`; ketidakkonsistenan ekspor: `A/reports/page.tsx:140-155`; kuis: `S/quiz/[quizId]/page.tsx:95-185`, `S/quiz/bnsp-actions.ts:70-170`; sertifikat: `A/batches/[batchId]/certificate-manager.tsx:90-178`.

Bukti konfigurasi sesi: `L/session-idle.ts:1-20`; `src/app/(auth)/login/actions.ts:14-16`; `A/settings/actions.ts:33-51`. Durasi cookie, idle timeout dan masa berlaku token tidak boleh dianggap konsep yang sama.

**Aturan lain yang belum dapat ditetapkan dari kode sebagai kebijakan sah:** toleransi keterlambatan presensi, bukti hadir online/offline, penggantian kelas, batas jumlah kelas bersamaan, refund dan kedaluwarsa hak per paket, mekanisme persetujuan perubahan bobot, serta konsekuensi suspensi portofolio terhadap kelulusan. Nilai/perilaku UI tidak menggantikan keputusan pemilik.

### 3.4 Batas transaksi dan pembayaran

- Canonical menggunakan item/harga/scope immutable, readiness yang default-closed, akun/channel approved, dan satu dispatch baru hanya setelah receipt `created_now=true`. Existing/UNKNOWN/lost acknowledgement tidak menjadi izin create ulang. Rekonsiliasi adalah tindakan eksplisit; membaca/return halaman bukan settlement (`docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:11-38`).
- Kontrak canonical settlement menempatkan pemberian hak dan event/outbox dalam RPC database. **Tidak diklaim JavaScript lock atau beberapa query terpisah adalah transaksi database.** Paket SQL belum melewati seluruh engine/concurrency/operational gates (`supabase/drafts/marketing-checkout-phase3/05_canonical_rpc.sql:319-435`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:63-70`).
- Pembatalan tanpa invoice dapat dilakukan melalui RPC; **setiap invoice yang sudah ada memerlukan review**. Tidak ada klaim provider invoice ikut dibatalkan (`docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:15-16`).
- Pembayaran modular tidak sama dengan hak seluruh program atau enrollment. Bundle masih diblokir; manual canonical, manfaat bundle, dan pemetaan enrollment/batch merupakan pekerjaan tersisa, bukan fitur aktif (`docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:63-70`).

---

## 4. Peran, matriks izin, dan batas akses

### 4.1 Role yang terbukti dan istilah yang belum terbukti

Enum snapshot: `admin`, `mentor`, `siswa`. Profil `NULL` digunakan sebagai konteks pembeli pada alur marketing. Source juga mengenal variasi `superadmin`, `super_admin`, atau `Super Admin` pada helper/halaman tertentu; ini **inkonsistensi string**, bukan bukti role tersebut valid dalam enum produksi. Role khusus “admin konten” atau “tim marketing” belum terbukti menjadi role DB terpisah (`DB/schema-reference.sql:53-54`; `src/app/(auth)/login/actions.ts:45-58`; `L/auth.server.ts:1-80`; `A/broadcast/actions.ts:24-31`; `src/utils/marketing-admin-auth.ts:1-99`).

### 4.2 Matriks izin yang dimaksud oleh alur aplikasi

Matriks berikut merangkum maksud pembatasan yang tampak pada kode; **bukan jaminan privilege efektif**, karena beberapa policy/RPC bertentangan atau belum tersedia.

| Aktivitas | Publik | Pembeli role NULL | Siswa | Mentor | Admin | Catatan bukti |
|---|---|---|---|---|---|---|
| Katalog/preview | Ya | Ya | Ya | Ya | Ya/kelola | Katalog tidak boleh membocorkan URL materi berbayar (`L/marketing-learning.server.ts:758-820`) |
| Checkout/profil pembeli | Login untuk order; tidak untuk katalog | Milik sendiri | Milik sendiri sesuai alur | Bukan izin kelola transaksi | Kelola terotorisasi | `L/marketing-account.server.ts:23-160`; `A/marketing/actions.ts:803-850` |
| Materi modul berbayar | Tidak, kecuali preview | Berdasarkan grant/order sah | Berdasarkan hak sah | Tidak otomatis dari role mentor | Administrasi terotorisasi | Exact program/module/lesson penting (`L/marketing-learning.server.ts:439-516,758-820`) |
| Kelas/live/presensi | Tidak | Tidak dari role NULL saja | Enrollment aktif + tier/batch sah | Batch yang diampu | Kelola | `L/access-tier.server.ts:1-142` |
| Nilai dan submission | Tidak | Tidak otomatis | Milik sendiri | Peserta kelas yang diampu | Administrasi | Mutasi grade belum konsisten mengikat mentor (`M/assignments/actions.ts:346-467`) |
| BNSP internal | Tidak | Tidak | Capability complete/bootcamp dan enrollment batch | Terikat penugasan | Kelola | `A/bnsp/actions.ts:51-150`; `S/quiz/bnsp-actions.ts:70-120` |
| Data keuangan/konfirmasi/reconcile admin | Tidak | Order sendiri, bukan laporan semua | Order sendiri, bukan semua transaksi | Bukan hak role mentor | Guard admin kanonikal | `src/utils/marketing-admin-auth.ts:1-99`; `A/marketing/actions.ts:633-649` |
| Chat kelas/DM | Tidak | Tidak otomatis | Membership/kelas sah | Membership/kelas sah | Sesuai kebijakan, bukan akses bebas yang diasumsikan | `L/chat-access.server.ts:41-78,213-260` |
| Ticket helpdesk | Tidak | Sesuai alur terautentikasi, perlu validasi | Milik sendiri | Milik sendiri | Semua ticket hanya jika admin terotorisasi | `S/helpdesk/actions.ts:7-114`; `A/helpdesk/actions.ts:6-99` |
| Sertifikat publik | DTO terbatas lewat token | Sama | PDF/riwayat sendiri | Bukan izin issue otomatis | Issue/revoke | `L/public-certificate.server.ts:98-140,303-318` |
| Portofolio publik | Hanya opt-in + tidak disuspend | Sebagai pengunjung | Mengatur consent sendiri | Review terbatas, tidak memaksa opt-in | Moderasi/suspension, bukan mengarang consent | `L/public-portfolio.server.ts:55-65,87-170`; `L/portfolio-publication.server.ts:1-110` |

### 4.3 Lapisan pemeriksaan dan ketidakkonsistenan

1. **UI/layout:** penyembunyian menu dan redirect membantu UX, tetapi layout client bukan batas keamanan data. Dashboard layout yang hanya merender children juga tidak memeriksa seluruh mutasi (`src/app/(lms)/layout.tsx:1-65`; `src/app/(lms)/(dashboard)/layout.tsx:1-7`).
2. **Sesi server:** `verifySensitiveReadAuth` memeriksa Auth/profil kanonikal; helper admin menambahkan role. Ini lebih kuat daripada sekadar `if (user)`, tetapi harus dipakai pada setiap operasi sensitif (`L/sensitive-read-auth.server.ts:44-145,191-204`).
3. **Capability dan kepemilikan:** enrollment aktif, tier, batch dan penugasan mentor harus terikat ke objek yang diminta. Role mentor saja tidak mengizinkan menilai semua submission (`L/access-tier.server.ts:1-142`; `M/assignments/actions.ts:346-467`).
4. **RPC/RLS:** harus tetap benar walaupun UI dilewati. Pada snapshot, `app_is_lms_member()` hanya memeriksa role termasuk admin/mentor/siswa, bukan ownership. Policy permissive berbasis helper itu pada enrollment memberi cakupan jauh lebih luas daripada matriks aplikasi (`DB/schema-reference.sql:998-1009,2306-2343`).
5. **Service-role:** bypass RLS membuat guard aplikasi dan proyeksi minimal sangat penting (`src/utils/supabase/admin.ts:1-21`). Server Action tidak aman otomatis hanya karena diawali `use server`.
6. **Google login berbeda jalur:** halaman login umum masih merujuk `admin_users`, sementara marketing memakai profil kanonikal `users`. Dibutuhkan satu definisi role dan alur akun, bukan asumsi keduanya setara (`src/app/(auth)/login/page.tsx:1-170`; `L/marketing-auth-flow.server.ts:25-80`).

---

## 5. Database dan kompatibilitas kode

### 5.1 Sumber, waktu, cakupan, dan tingkat kepastian

| Sumber | Kedudukan | Batas |
|---|---|---|
| `DB/capture.json`, `DB/README.md`, `DB/INVENTORY.md`, `DB/schema-reference.sql` | Snapshot metadata **produksi 2026-11-09 09:18:50.173562 UTC**, PostgreSQL 17.6, pembaca read-only; sumber utama perbandingan offline laporan ini | Tidak berisi baris bisnis/Auth/Storage; bukan kondisi live setelah snapshot |
| `supabase/e17.sql` | Referensi skema/context lokal | Bukan bukti diterapkan atau aman dieksekusi (`supabase/e17.sql:1-8`) |
| `supabase/migrations/*.sql` | Definisi perubahan yang disiapkan | Keberadaan file tidak membuktikan riwayat apply pada produksi |
| `supabase/drafts/marketing-checkout-phase3*` | SQL fondasi canonical dan supplement Task 3 | SOURCE-only dengan external gates; jangan dianggap migrasi terpasang |
| Dokumentasi staging 3 November 2026 | Observasi pada **lingkungan/waktu berbeda** | Tidak menggantikan produksi; statusnya bukan E2E selesai (`docs/staging/MARKETING_STAGING_INTEGRATION_STATUS.md:1-43`) |

Snapshot mencatat **46 tabel, 387 kolom, 142 constraint, 92 indeks, 14 routine, 5 trigger public non-internal, 1 view, 9 enum, 155 policy public dan 28 policy Storage**. Semua 46 tabel memakai RLS; tidak ada FORCE RLS. Angka yang dicocokkan dalam inventaris merupakan konsistensi artefak/katalog, bukan bukti desain dan keamanan benar (`DB/INVENTORY.md:20-38`; `DB/README.md:31-39`). `schema-reference.sql` seluruhnya berkomentar, bukan migration/backup siap-restore (`DB/README.md:20-21,53-60`).

### 5.2 Kelompok 46 tabel dan relasi pokok

| Kelompok | Tabel yang teramati |
|---|---|
| Identitas/kelas | `users`, `programs`, `batches`, `batch_mentors`, `enrollments`, `program_sessions`, `sessions`, `session_unlocks` |
| Template konten | `program_materials`, `program_tasks`, `program_quizzes`, `program_quiz_questions` |
| Pembelajaran | `materials`, `material_progress`, `tasks`, `task_submissions`, `quizzes`, `quiz_questions`, `quiz_attempts` |
| Nilai/presensi | `manual_grades`, `attendance_tokens`, `attendances` |
| Hasil belajar | `certificates`, `portfolios`, `portfolio_projects` |
| Komunikasi | `chat_rooms`, `chat_participants`, `messages`, `broadcasts`, `helpdesk_tickets`, `helpdesk_messages` |
| Operasional | `bulk_import_jobs`, `audit_logs`, `in_app_notifications`, `batch_weight_requests`, `global_settings`, `_bak_users_policies_20260930` |
| Marketing | `marketing_content`, `marketing_programs`, `marketing_program_tiers`, `marketing_program_curriculum`, `marketing_leads`, `marketing_page_views`, `checkout_orders`, `payment_accounts`, `video_access` |

Bukti daftar dan hitungan per tabel: `DB/INVENTORY.md:40-90`. Nama `_bak_users_policies_20260930` adalah nama tabel metadata/backup yang teramati, bukan rekomendasi pemakaiannya sebagai data operasional.

Relasi utama: user → enrollment → batch → program; mentor ↔ batch melalui `batch_mentors`; sesi → material/task/quiz; task → submission dan penilaian; quiz → questions/attempts; sertifikat terikat enrollment. `enrollments` mempunyai unique user–batch dan `checkout_order_id` sebagai relasi order; ini tidak otomatis menjamin semua aturan bisnis terpenuhi (`DB/schema-reference.sql:304-327`; `supabase/e17.sql:21-75,283-330`). Storage bucket bukan tabel relational aplikasi; `certificates` sebagai tabel berbeda dari bucket PDF dengan nama sama.

### 5.3 Ketidakcocokan tabel dan kolom

Semua keterangan **“tidak tercantum”** berikut dibatasi pada snapshot produksi tersebut. Tidak dilakukan query ulang untuk memastikan kondisi sesudah snapshot.

| Kontrak source | Metadata snapshot | Dampak / tindak lanjut |
|---|---|---|
| `enrollments.tier`, SA `set_enrollment_tier` | Tabel hanya mempunyai 10 kolom, tanpa tier | Capability, tampilan kelas, update tier berpotensi gagal/blocked; SQL explicit tier tersedia tetapi apply belum terbukti (`DB/schema-reference.sql:304-327`; `supabase/migrations/20261019000006_explicit_enrollment_tier.sql:502-525`) |
| `bnsp_progress`, flag BNSP di konten | Tabel BNSP tidak ada; `tasks` snapshot hanya 8 kolom | Assessment/ujian BNSP bergantung perubahan skema lain; jangan menganggap UI BNSP sudah operasional (`A/bnsp/actions.ts:127-150`; `DB/INVENTORY.md:40-90`; `DB/schema-reference.sql:859-874`) |
| `class_reminder_logs` | Tidak ada | Mekanisme deduplikasi/log reminder belum sesuai snapshot (`L/class-reminders.server.ts:44-120`; `supabase/migrations/20261015000004_create_class_reminder_logs.sql:1-20`) |
| `portfolio_publication_consents` | Tidak ada | DAL consent/public portfolio akan fail closed atau unavailable sesuai kontrak; jangan membuka publikasi dengan bypass consent (`L/public-portfolio.server.ts:136-160`; `supabase/migrations/20261019000012_portfolio_publication_consent.sql:205-230`) |
| `admin_users` pada login Google umum | Tidak ada | Alur pembeda admin tidak sesuai tabel snapshot (`src/app/(auth)/login/page.tsx:1-170`; `DB/INVENTORY.md:40-90`) |
| `course_modules`, `course_module_lessons`, `module_access_grants`, `checkout_order_items` | Tidak ada | Katalog/entitlement modular dan order item bukan bagian 46 tabel produksi yang teramati (`L/module-commerce.server.ts:1-90`; `DB/INVENTORY.md:40-90`) |
| `checkout_gateway_accounts`, `checkout_intents`, `checkout_intent_keys`, `payment_invoices`, `checkout_bundle_grants`, `checkout_settlement_events`, `notification_outbox`, `checkout_gateway_activation` | Tidak ada | Gateway canonical tidak dapat diasumsikan bekerja pada baseline snapshot; perlu penerimaan SQL dan instalasi terotorisasi (`DB/INVENTORY.md:40-90`; `supabase/drafts/marketing-checkout-phase3/04_foundation.sql:1-50`; `supabase/drafts/marketing-checkout-phase3-task3/01_application_contract.sql:1-65`) |
| `users.updated_at` | Tidak ada pada 14 kolom snapshot | Setiap mutasi yang mengasumsikan kolom ini harus ditelaah; jangan menyamakan struktur users dengan tabel lain (`DB/schema-reference.sql:876-898`) |
| `checkout_orders.currency` | Tidak ada pada 20 kolom snapshot | Mata uang canonical tidak boleh dibaca dari kolom baseline yang tidak ada; source Task 3 telah membedakan kontrak ini (`DB/schema-reference.sql:274-302`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:17-38`) |
| `tasks.pdf_url` dan beberapa field fitur baru | Tidak ada pada baseline tasks snapshot | File bernama `supabase/migrations/20260910092057_add_pdf_url_to_tasks.sql` ternyata kosong (0 baris); nama file saja bahkan tidak membuktikan DDL tersedia. Bandingkan kebutuhan field source dengan kontrak tabel (`DB/schema-reference.sql:859-874`; `M/assignments/actions.ts:1-45`) |

**Catatan kehati-hatian:** tidak dilakukan pemeriksaan lengkap setiap kolom setiap query. Daftar di atas adalah ketidakcocokan penting yang dapat ditunjukkan, bukan pernyataan semua ketidakcocokan lain sudah ditemukan.

### 5.4 Routine yang ada dan pemanggilan yang belum cocok

Ke-14 routine snapshot adalah `app_is_admin`, `app_is_lms_member`, `app_my_role`, `confirm_checkout_order`, `ensure_marketing_profile`, `generate_certificate_number`, `get_user_role`, `guard_users_role`, `handle_marketing_signup`, `handle_new_user`, `sync_curriculum_lms_and_marketing`, `sync_program_session_to_marketing`, `update_marketing_leads_updated_at`, `update_updated_at_column` (`DB/INVENTORY.md:320-337`).

Source memerlukan routine tambahan berikut yang **tidak masuk daftar 14 tersebut**:

| Kelompok | Pemanggilan/kontrak tambahan | Bukti source |
|---|---|---|
| Tier | `set_enrollment_tier` | `A/batches/tier-actions.ts:1-45` |
| Modular manual | `create_modular_checkout_order`, `confirm_modular_checkout_order` | `L/modular-checkout.server.ts:1-120` |
| Chat | `app_can_access_chat_room`, `get_or_create_direct_chat_room` | `L/chat-access.server.ts:41-78`; `L/chat-membership.server.ts:20-49` |
| Publikasi | `set_my_portfolio_publication_opt_in`, `set_portfolio_publication_suspension` | `L/portfolio-publication.server.ts:170-250`; `L/portfolio-moderation.server.ts:230-345` |
| Canonical create/invoice/settle | `create_checkout_intent_v1`, `prepare_duitku_invoice_v1`, `record_duitku_invoice_result_v1`, `settle_duitku_invoice_v1` | `supabase/drafts/marketing-checkout-phase3/05_canonical_rpc.sql:105-120,231-245,274-285,319-335`; `L/payments/duitku-fulfillment.server.ts:425-440` |
| Canonical readiness/cancel | `get_checkout_gateway_readiness_v1`, `cancel_checkout_intent_v1` | `supabase/drafts/marketing-checkout-phase3-task3/01_application_contract.sql:160-180,360-380`; `W/checkout/actions.ts:1-76` |

RPC legacy yang ada, `confirm_checkout_order`, menerima `(uuid, uuid, text, timestamptz)` dan memeriksa admin, lock order, pending/proof, serta mapping pada definisinya. Itu tetap harus dibandingkan dengan receipt/kontrak source terbaru; satu nama RPC sama bukan bukti versi implementasinya sama (`DB/schema-reference.sql:1024-1245`; `A/marketing/actions.ts:803-1100`).

### 5.5 Pemetaan marketing–LMS, template–batch, dan tipe ID

- `marketing_programs.lms_program_id` memetakan entitas produk marketing ke `programs`. **ID marketing dan ID program LMS tidak boleh dipertukarkan.** Untuk expert/complete, preflight konfirmasi membandingkan `batches.program_id` dengan mapping LMS (`A/marketing/actions.ts:929-967`).
- `checkout_orders.program_id` dan `video_access.program_id` bertipe **text**. Walaupun nilai dapat berupa representasi UUID produk marketing, tipe tersebut bukan FK UUID ke `programs`. Jangan melakukan cast/pemetaan asumtif atau memberi hak hanya dari nama program (`DB/schema-reference.sql:274-286,900-922`).
- Template `program_sessions`/`program_*` disalin menjadi `sessions`/konten batch. Proses generate/reset aplikasi adalah multioperasi; perlu kebijakan apakah perubahan template memengaruhi batch berjalan, bagaimana versi/materi lama dipertahankan, dan siapa source of truth (`A/batches/[batchId]/page.tsx:205-360`).
- Sinkronisasi marketing–LMS mendukung `pull_from_lms` dan `push_to_lms` dengan fallback JavaScript. Action aplikasinya mengecek admin, tetapi **RPC snapshot sendiri perlu guard**; guard action tidak menutup pemanggilan RPC langsung (`A/marketing/program-actions.ts:454-545`; `DB/schema-reference.sql:1418-1475`).
- Trigger `trg_sync_program_session_to_marketing` pada snapshot adalah AFTER UPDATE atas sejumlah kolom sesi template. Itu bukan bukti semua INSERT/DELETE, seluruh template, atau seluruh batch ikut sinkron otomatis (`DB/schema-reference.sql:1901-1903`).
- `enrollment_source` yang sah di snapshot: `manual_admin`, `web_checkout`, `bulk_import`, `marketing`; bukan otomatis `marketing_checkout` (`DB/schema-reference.sql:304-327`).

### 5.6 Trigger, view, policy, Storage, dan batas audit

Snapshot menginventarisasi 5 trigger public non-internal dan 1 view. Definisi trigger/view harus ditinjau bersama pemilik, ACL, helper, dan pemanggil; jumlah objek tidak membuktikan alur signup/sinkronisasi aman (`DB/INVENTORY.md:20-38`; `DB/schema-reference.sql:926-983,1892-1906`).

Skema internal Auth, termasuk pemasangan trigger pada `auth.users`, **tidak termasuk ekspor**. Keberadaan `handle_new_user()` dan `handle_marketing_signup()` di public tidak membuktikan konfigurasi trigger Auth terkini. Karena itu komentar tentang konflik signup dalam source harus diperlakukan sebagai peringatan rekayasa yang masih memerlukan pemeriksaan lingkungan terotorisasi (`DB/README.md:53-60`; `L/marketing-auth-flow.server.ts:1-10`).

Policy Storage diekspor, tetapi bukan konfigurasi bucket, public/private bucket, isi berkas, helper Storage lengkap, atau pembuktian URL dapat diakses anonim. Grants yang dicatat bukan simulasi seluruh privilege efektif melalui hierarki role (`DB/README.md:53-60`). **Tidak ada query database baru dilakukan untuk laporan ini.**

---

## 6. Tinjauan keamanan berbasis kode dan metadata

### 6.1 Temuan dan prioritas verifikasi/perbaikan

Klasifikasi di bawah adalah prioritas teknis untuk perencanaan. **Tidak ada pengujian penetrasi, pembuktian eksploitasi, atau CVSS dalam pekerjaan ini.** “Terbukti statis” berarti pola kode/definisi ada; “risiko runtime” berarti akibat akhirnya belum diperagakan.

| ID / prioritas | Temuan | Kepastian dan batas | Bukti / arah tindak lanjut |
|---|---|---|---|
| SEC-01 / P0 | Kuis reguler mengirim `correct_answer` ke client, menghitung skor di browser dan insert attempt | Terbukti statis; keabsahan nilai tidak boleh mempercayai browser. Penerimaan manipulasi DB tetap bergantung policy dan belum diuji | `S/quiz/[quizId]/page.tsx:68-135,172-185`; pindahkan scoring, retry, deadline dan identity ke server/RPC terotorisasi |
| SEC-02 / P0 | Policy enrollment permissive memakai `app_is_lms_member()` tanpa scope pemilik/batch | Terbukti pada snapshot; helper hanya role admin/mentor/siswa. Policy permissive lain tidak otomatis mempersempit policy luas | `DB/schema-reference.sql:998-1009,2306-2343`; audit efektif SELECT/INSERT/UPDATE/DELETE per aktor di lingkungan isolasi |
| SEC-03 / P0 | `payment_accounts` ALL untuk authenticated dengan ekspresi true | Terbukti definisi snapshot; bertentangan dengan maksud pengelolaan admin | `DB/schema-reference.sql:2725-2743`; batasi mutasi admin, pisahkan data publik metode bayar dari detail privat |
| SEC-04 / P0 | Policy Storage sejumlah bucket menggunakan bucket saja untuk SELECT/DELETE authenticated | Terbukti pada snapshot, termasuk `task-submissions`, `materials`, `certificates`, `avatars`; bukan bukti tiap file telah bocor/terhapus | `DB/schema-reference.sql:3350-3515`; tetapkan folder owner/batch, cek objek dan bucket efektif sebelum perubahan |
| SEC-05 / P0 | `sync_curriculum_lms_and_marketing` SECURITY DEFINER dengan ACL PUBLIC/anon/authenticated, tanpa pemeriksaan admin di bagian fungsi yang mendefinisikan mutasi | Terbukti pola fungsi/ACL snapshot; action admin di aplikasi tidak melindungi RPC langsung | `DB/schema-reference.sql:1418-1553`; verifikasi seluruh cabang/privilege dan batasi caller/guard pada fungsi |
| SEC-06 / P0 | Entitlement lama mengecualikan `tier_type === 'modular'`, sedangkan canonical modular memakai `order_kind='modular'`, tier `junior` | Ketidaksesuaian diskriminator terbukti; potensi full-program fallback, **bukan exploit yang sudah diperagakan** | `L/marketing-learning.server.ts:439-464`; `W/pembeli/kelas-saya/page.tsx:245-263`; `L/payments/duitku-checkout.ts:1-90`; satukan diskriminator dan exact grant/lesson binding |
| SEC-07 / P1 | Sejumlah grade/helpdesk/review action mengecek login tetapi scope role/mentor–batch tidak konsisten | Terbukti pada jalur yang ditinjau, bukan vonis seluruh action. RLS penting tetapi snapshot tidak cukup membuktikan aman | `M/assignments/actions.ts:346-467`; `A/helpdesk/actions.ts:6-99`; `M/portfolio-review/actions.ts:1-107`; lakukan pemeriksaan objek/penugasan sebelum mutasi |
| SEC-08 / P1 | Viewer menerima sessionId/materialId terpisah tanpa explicit relation/ownership check pada handler; completion lokal | Terbukti statis; dampak akses silang runtime belum diuji | `S/learn/[sessionId]/[materialId]/page.tsx:27-50`; ikat material→session→batch→enrollment di DAL/RLS |
| SEC-09 / P1 | Pembuatan akun peserta manual memakai password awal tetap di source | Terbukti statis; nilainya sengaja tidak disalin dan tidak diuji | `A/students/actions.ts:7-60`; ganti onboarding individual/invite dan pastikan siklus reset aman setelah persetujuan implementasi |
| SEC-10 / P1 | Validasi file tidak seragam; beberapa unggahan dilakukan langsung browser | Proof legacy membatasi 5 MB dan MIME/ekstensi; itu bukan validasi semua bucket atau pemindaian konten | `A/marketing/actions.ts:1784-1935`; `S/assignments/[assignmentId]/page.tsx:67-120`; verifikasi MIME/isi, ukuran, nama/path, policy ownership, signed/public URL, malware/retensi sesuai kebutuhan |
| SEC-11 / P1 | Multioperasi Auth/profil/enrollment, reset kurikulum, ticket/message, grade/progress dan unggah/row dapat parsial | Terbukti pola beberapa panggilan; cleanup kompensasi bukan transaksi atomik | `A/students/actions.ts:7-116`; `A/batches/[batchId]/page.tsx:205-360`; `S/helpdesk/actions.ts:40-110`; `S/quiz/bnsp-actions.ts:170-211`; gunakan transaksi DB untuk scope DB dan saga/receipt untuk layanan luar |
| SEC-12 / P1 | Banyak source baru membutuhkan objek DB yang tidak ada di snapshot | Terbukti perbandingan offline; berisiko unavailable atau fallback salah | Bagian 5; rekonsiliasi kontrak terlebih dahulu, tanpa apply produksi otomatis |
| SEC-13 / P2 | Audit file JSON lokal dipotong menjadi 1.000 entri dan bukan append-only | Terbukti source; durability serverless, konkurensi dan keaslian log belum diuji | `src/utils/logger-actions.ts:8-80`; butuh desain logging, hak tulis, redaction, retention dan penyimpanan yang disepakati |
| SEC-14 / perlu keputusan | Rate limiting menyeluruh, pembatasan perangkat, kebijakan session timeout, CSP dan backup-recovery operasional | Settings/UI/guard spesifik tidak membuktikan cakupan sistem. Proteksi di infrastruktur/Supabase mungkin ada tetapi tidak diperiksa | `A/settings/actions.ts:1-94`; `src/utils/supabase/middleware.ts:1-205`; jangan mengklaim tidak ada proteksi sama sekali, maupun sudah aman |
| SEC-15 / P1 | Email tanpa SMTP menghasilkan `success: true, simulated: true`; worker reminder tidak memeriksa receipt email sebelum menghitung dan mencatat sent | Terbukti source, bukan kejadian delivery produksi yang teramati. Simulasi maupun hasil gagal dapat terlihat sebagai sent pada jalur worker; log simulasi juga mencantumkan penerima/subjek | `L/email-service.ts:60-99`; `L/class-reminders.server.ts:82-112`; bedakan simulated/queued/sent/failed dan minimalkan log data pribadi |

### 6.2 Kontrol positif yang ditemukan, tetap perlu verifikasi

- Helper sensitif memakai sesi/profil kanonikal dan validasi hasil yang ketat; admin marketing tidak menerima role sembarang (`L/sensitive-read-auth.server.ts:44-145,191-204`; `src/utils/marketing-admin-auth.ts:1-99`).
- BNSP mengambil kunci jawaban di server, berbeda dari kuis reguler; memeriksa capability, enrollment, deadline dan percobaan (`S/quiz/bnsp-actions.ts:20-65,70-170`). Ini tidak membuktikan seluruh pipeline BNSP atomik/berjalan pada snapshot.
- DAL sertifikat publik memakai token/nomor exact dan DTO minimal; DAL portofolio memakai consent dan recheck moderation, tidak mengembalikan profil mentah secara bebas (`L/public-certificate.server.ts:98-140,303-318`; `L/public-portfolio.server.ts:55-65,87-170`).
- Canonical payment berusaha fail closed: invoice persisted, binding owner/amount/reference/config, status otoritatif, receipt ketat, satu settlement RPC, dan containment jalur legacy. Source webhook memakai verifikasi signature; kesesuaian terhadap provider aktif dan konfigurasi tetap perlu verifikasi eksternal (`src/app/api/webhooks/duitku/route.ts:129-245,270-337`; `L/payments/duitku-fulfillment.server.ts:364-440,464-495`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:11-38`).
- Missing profile/consent bukan alasan melakukan backfill role sembarangan atau membuka data. Tidak ada izin laporan ini untuk mengubah policy/menjalankan SQL.

### 6.3 Secret, data pribadi, dan batas klaim

Tidak membaca file `.env`, nilai service-role/merchant/SMTP, baris pengguna, isi file audit/log aktual, atau data pelanggan. Referensi field seperti email/telepon adalah nama kolom, bukan data seseorang. Penilaian ini **bukan pemindaian secret lengkap seluruh riwayat Git**, audit dependency/CVE terbaru, atau pembuktian bahwa rahasia tidak pernah terekspos. Audit semacam itu perlu lingkup dan penanganan temuan privat tersendiri.

---

## 7. AI: implementasi, usulan, dan keputusan yang belum ditetapkan

### 7.1 Yang ada sekarang

Tidak ditemukan integrasi executable asisten LLM yang memenuhi kebutuhan pembelajaran atau administrasi pada source yang diperiksa. Dependency aplikasi tidak memuat SDK AI/model yang membuktikan fitur itu; keberadaan SDK sendiri pun tidak akan cukup sebagai bukti pipeline. Dokumen fokus menyatakan **BELUM DIIMPLEMENTASIKAN & BELUM DIEVALUASI** (`package.json:11-53`; `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:1-18`). Chat kelas/DM merupakan pesan antarpengguna (`L/chat-access.server.ts:213-260,291-360`).

Pemakaian agent AI untuk membantu pengembangan adalah **provenance proses kerja**, bukan fitur AI untuk pengguna LMS (`AGENTS.md:12-40`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:74-76`).

### 7.2 Jenis sumber jawaban yang tidak boleh dicampur

| Jenis asisten/kebutuhan | Sumber yang tepat menurut konteks dokumen/usulan | Status dan pembatasan |
|---|---|---|
| Asisten pembelajaran berbasis RAG materi | Materi kursus yang telah diizinkan untuk siswa/kelas/tier; perlu korpus/versi dan filter akses | **Rencana pengguna, belum ada implementasi terverifikasi.** Korpus, cakupan tutor, rujukan jawaban, dan abstention belum ditetapkan |
| Asisten atas materi yang dipilih pengguna | Materi/berkas/lesson yang dipilih secara eksplisit dan diotorisasi; bukan otomatis seluruh database LMS | Belum ada kontrak executable. Apakah konteks sekali pakai atau indeks persisten, pemrosesan PDF/video, batas file, retensi, dan hak cipta **belum ditetapkan** |
| Asisten administrasi penyusun draft | Dokumen/template/aturan terkurasi, lalu draft → review → revisi → persetujuan → publikasi oleh manusia berwenang | Workflow AI ini belum terbukti. Tombol CRUD/broadcast biasa bukan bukti human-in-the-loop AI; approver, versioning, rollback, audit, dan larangan auto-publish **belum ditetapkan** |
| Asisten pelaporan transaksi | Parameter bahasa alami → validasi/otorisasi → fungsi report allowlisted → agregasi PostgreSQL → jawaban terlacak | **Usulan yang terdokumentasi**, read-only; bukan RAG untuk menebak angka, bukan SQL bebas, bukan laporan bank/laba bersih (`docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:65-80,135-160`) |
| RAG panduan penggunaan aplikasi | Panduan resmi berversi untuk admin/mentor | Usulan terdokumentasi; mentor tetap tidak boleh memperoleh data keuangan admin (`docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:15-18,160-180`) |

**Perbedaan ruang lingkup perlu diputuskan:** permintaan dua asisten pembelajaran/administrasi tidak identik dengan judul draf yang sudah ada, yaitu **“Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course.”** Laporan ini tidak mengganti judul atau memilih ruang lingkup baru. Draf bukan bukti persetujuan formal pembimbing (`docs/proposal-ta-d4/BAHAN_PROPOSAL.md:1-20`; `docs/proposal-ta-d4/PEDOMAN_DAN_RENCANA.md:65-77`).

### 7.3 Komponen yang sudah diusulkan versus belum dipilih

| Komponen | Isi dokumen yang ada | Status implementasi/keputusan |
|---|---|---|
| LLM/provider/model | Infrastruktur lokal vs API komersial disebut belum diputuskan | Nama model, versi, provider, lokasi data, kuota, biaya dan SLA **belum ditetapkan** |
| Parameter/function calling | Usulan ekstraksi intent/parameter, Zod/JSON Schema, deterministic router dan kamus alias | **Rancangan**, bukan dependency/pipeline yang sudah terpasang; validasi bentuk tidak menjamin kebenaran semantik |
| Perhitungan laporan | Usulan agregasi SQL deterministik dan fungsi report read-only terdaftar | Definisi metrik/status/timestamp kanonikal harus disahkan; tidak boleh membuat angka dengan model |
| Retrieval panduan | BM25 sebagai kandidat awal; embedding/hybrid opsi pembanding | Belum ada implementasi retriever/index yang terbukti; ini bukan pemilihan baru oleh laporan |
| Embedding/index/vector store | Tidak ada keputusan implementasi yang terverifikasi untuk kebutuhan pembelajaran | Model embedding, dimensi, penyimpanan vector, reranker dan top-k **belum ditetapkan** |
| Ingestion/chunking | Korpus terkurasi/berversi diusulkan untuk panduan | Parser materi, ukuran/overlap chunk, OCR/transkrip, update/delete indeks dan deduplikasi **belum ditetapkan** |
| Pembatasan dan sumber | Server authorization, allowlist, data minimal, traceability, dokumen untrusted dan fail closed diusulkan | Perlu diuji; prompt sistem saja tidak memadai. Filter role/tier/materi harus di server, bukan sekadar instruksi model |
| Approval publikasi | Tidak ada state machine AI draft/review/revisi/approve/publish yang terverifikasi | Role approver, consent, perubahan versi, tanggung jawab dan audit **belum ditetapkan** |
| Privasi/logging | Usulan minimalisasi/redaction, persetujuan provider/tujuan/retensi dan proteksi transmisi | Kebijakan final belum disahkan; model lokal tidak otomatis aman |
| Evaluasi | Rencana komparatif manual vs asisten, data sintetis, ground truth independen, correctness/TCR/time/security/cost; SUS opsional | **Belum dievaluasi**; jumlah responden, ambang keberhasilan, biaya dan target latensi **belum ditetapkan** |

Bukti rancangan komponen/privasi: `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:135-180`; rancangan evaluasi dan keputusan pending: `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:183-231`.

---

## 8. Riwayat Git, kontribusi, kondisi awal, dan dasar estimasi

### 8.1 Observasi riwayat

HEAD yang diperiksa: **`main` / `b8903cc`**, tanggal commit 15 Oktober 2026. Working tree berisi banyak perubahan dan berkas yang belum di-commit, termasuk pekerjaan/dokumentasi yang lebih baru. Karena itu tanggal HEAD tidak berarti seluruh source terakhir berasal dari Oktober atau tidak ada pekerjaan November.

Riwayat berikut diperoleh melalui inspeksi Git baca-saja. Bukti commit diverifikasi dengan `git show --stat <hash>`/`git log`; bukan file/baris karena objeknya metadata Git. Bukti source yang terkait tetap dicantumkan.

| Waktu/commit | Fakta historis yang tampak | Batas interpretasi dan bukti source terkait |
|---|---|---|
| 9 September 2026 / `6717402` | Commit awal yang ditemukan berjudul “Admin” | Nama commit tidak membuktikan keseluruhan LMS dibuat pada hari tersebut atau dibuat satu orang; UI/admin merupakan bagian existing codebase |
| 21 September 2026 / riwayat marketing | Ada riwayat marketing, tier/harga, kurikulum, checkout dan mockup portal/video | Riwayat mockup menjelaskan mengapa UI lama dapat hidup bersama jalur baru; bukan bukti fitur sekarang bekerja (`S/video/page.tsx:10-24`) |
| 7–8 Oktober 2026 / riwayat routing dan integrasi | Riwayat routing auth/marketing, mapping LMS dan hak video | Mapping tetap perlu dicocokkan ke skema saat ini (`A/marketing/program-actions.ts:454-545`) |
| 8 Oktober 2026 / `f985192`, `f6f0095` | Subject menyebut bypass RLS/admin client pada messaging | Ini sinyal sejarah untuk ditelaah, **bukan vonis keamanan source sekarang**; DAL terkini memeriksa membership/RPC (`L/chat-access.server.ts:41-78`) |
| 8 Oktober 2026 / `61d1c95` | Subject menyebut DM anggota kelas | Ketersediaan source tidak membuktikan RPC DB telah terpasang (`L/chat-access.server.ts:360-495`) |
| 8 Oktober 2026 / `810d25b` | Subject menghitung unique user/session pada pengunjung dashboard | Definisi metrik perlu dibaca dari source, bukan dianggap jumlah pelanggan aktif (`W/marketing-actions.ts:7-37`) |
| 15 Oktober 2026 / `b8903cc` | Subject menyebut multi-tier access, reminder kelas otomatis dan notifikasi transaksi | Semua harus dibatasi oleh skema/runtime; reminder log dan tier belum ada pada snapshot yang dipakai laporan (`L/class-reminders.server.ts:44-120`; `DB/INVENTORY.md:40-90`) |
| November 2026 / dokumen dan working tree | Pekerjaan checkout Phase 3, source hardening, proposal dan ekspor metadata terdokumentasi | Tidak seluruhnya tercermin di HEAD; jangan menganggap sudah di-commit/deploy (`docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:1-5,74-76`) |

### 8.2 Kontribusi dan provenance yang boleh diklaim

- `README.md:1-4` menyatakan bootstrap `create-next-app`. Ini membuktikan titik awal tooling, bukan kepemilikan seluruh UI atau bisnis.
- Dependency menunjukkan penggunaan library pihak ketiga. Radix Slot, jsPDF, Supabase, Next.js, dan SheetJS tidak boleh diklaim ditulis sendiri; sebaliknya penggunaan library tidak membuktikan semua logic bisnis dihasilkan template (`package.json:11-53`).
- Bantuan agent AI terdokumentasi di `AGENTS.md:12-40`. Laporan Task 3 membedakan kandidat coder yang ditolak/dikoreksi, pekerjaan OpenAI yang diotorisasi, dan review independen (`docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:74-76`). Bukan dasar mengatribusikan semua modul kepada agent atau satu manusia.
- Nama author commit adalah metadata pencatatan commit; tidak cukup untuk memastikan siapa merancang, menulis, mereview atau memiliki seluruh modul. Email author dan identitas pribadi tidak disalin. Pembagian kontribusi mahasiswa, rekan, karyawan E17, library dan AI harus dikonfirmasi melalui catatan kerja/pemilik.
- Dokumen proposal telah memperingatkan agar platform existing tidak diklaim seluruhnya sebagai karya baru penelitian (`docs/proposal-ta-d4/BAHAN_PROPOSAL.md:347-357`; `docs/proposal-ta-d4/PEDOMAN_DAN_RENCANA.md:50-63`).

### 8.3 Apakah “60% selesai” dapat dipertahankan?

**Tidak sebagai angka terukur.** Belum ada baseline backlog yang disepakati, bobot per fitur, definisi selesai, dan denominator total. Dokumen `SYSTEM_ANALYSIS.md:155-170` memberi persentase per modul pada kondisi lama, bukan metode penilaian keseluruhan terbaru. Jumlah halaman, jumlah tabel, jumlah commit atau hasil TypeScript juga bukan pengganti ukuran kesiapan.

Rumusan yang lebih aman untuk proposal:

> “Sebagai informasi awal yang masih memerlukan validasi pengelola, pengembangan LMS diperkirakan telah mencapai sekitar 60%. Angka tersebut merupakan estimasi awal, bukan hasil pengukuran kematangan atau pengujian penerimaan. Inspeksi repositori menunjukkan adanya antarmuka, proses server, dan integrasi Supabase, tetapi masih terdapat ketidaksesuaian skema, alur akademik yang belum tersambung penuh, serta fitur yang perlu diverifikasi.”

Tidak ada dasar dari laporan ini untuk mengganti angka menjadi persentase pasti lain. Jika angka diperlukan, pemilik perlu menyetujui backlog berbobot dan kriteria penerimaan, kemudian menilai setiap item berdasarkan bukti, bukan kesan UI.

### 8.4 Pengujian historis tidak sama dengan hasil penelitian

Repositori memuat test source dan laporan rekayasa historis, termasuk checkout dan ekspor metadata. Laporan Task 3 membatasi hasilnya pada source/offline/compiler serta menyatakan external gates belum dijalankan (`docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:40-70`).

**Dalam pekerjaan penyusunan laporan ini tidak dijalankan pengujian aplikasi baru**, lint/build/TypeScript, browser/E2E, SQL engine, concurrency, provider, deployment, atau penetration test. Tidak mengubah hasil historis menjadi hasil penelitian/proposal, tidak menyebut seluruh LMS sudah lulus, dan tidak menganggap screenshot atau file audit lama sebagai bukti penerimaan menyeluruh. Pernyataan pengguna bahwa belum ada hasil pengujian yang dinyatakan dalam proposal tetap harus dihormati.

---

## 9. Bahan kebutuhan dan penyusunan proposal

Semua rumusan **usulan** di bagian ini adalah bahan validasi/pembahasan, bukan kebutuhan E17 yang baru ditetapkan oleh laporan. Tidak ada keputusan metode penelitian, target performa, ukuran sampel, atau implementasi AI baru yang diambil.

### 9.1 Kebutuhan fungsional awal ber-ID

| ID | Kebutuhan awal | Aktor | Status berdasarkan inspeksi | Bukti |
|---|---|---|---|---|
| FR-01 | Autentikasi dan profil dengan role kanonikal | Semua akun | Source ada; jalur Google/profil perlu penyelarasan | `src/app/(auth)/login/actions.ts:1-58`; `L/marketing-auth-flow.server.ts:25-80` |
| FR-02 | Mengelola program, template, batch dan penugasan mentor | Admin | Source ada; transaksi/sinkronisasi belum utuh | `A/programs/actions.ts:6-85`; `A/batches/[batchId]/page.tsx:205-360` |
| FR-03 | Mengelola enrollment dan tier per batch | Admin | Source/SQL ada; kolom/RPC snapshot belum cocok | `A/batches/tier-actions.ts:1-45`; `DB/schema-reference.sql:304-327` |
| FR-04 | Memberi akses kelas/materi menurut kepemilikan dan capability | Siswa/pembeli/mentor | Helper/DAL ada; seluruh jalur belum konsisten | `L/access-tier.server.ts:1-142`; `L/marketing-learning.server.ts:439-516` |
| FR-05 | Mengelola materi, tugas dan kuis kelas | Mentor/admin | Penyimpanan ada; halaman tugas khusus masih UI | `M/batches/[batchId]/sessions/[sessionId]/page.tsx:160-293`; `M/assignments/create/page.tsx:8-44` |
| FR-06 | Mencatat presensi dan progres individual yang persisten | Siswa/mentor | Presensi source ada; viewer completion belum persisten | `M/batches/[batchId]/sessions/[sessionId]/page.tsx:295-324`; `S/learn/[sessionId]/[materialId]/page.tsx:27-50` |
| FR-07 | Menyelenggarakan kuis dan penilaian yang otoritatif | Siswa/mentor | Reguler masih client; BNSP server parsial | `S/quiz/[quizId]/page.tsx:68-185`; `S/quiz/bnsp-actions.ts:70-170` |
| FR-08 | Mengumpulkan tugas/proyek dan memperoleh feedback | Siswa/mentor | Source penyimpanan ada; scope/tier perlu diseragamkan | `S/assignments/page.tsx:160-229`; `M/assignments/actions.ts:346-467` |
| FR-09 | Menghitung nilai akhir, menetapkan kelulusan dan menerbitkan sertifikat | Admin/mentor/siswa | Baca nilai dan generator ada; pipeline/aturan resmi belum lengkap | `A/grades/page.tsx:48-82`; `A/batches/[batchId]/certificate-manager.tsx:90-178` |
| FR-10 | Verifikasi/revoke sertifikat dengan data publik minimal | Admin/publik | DAL/aksi ada, runtime perlu diverifikasi | `L/public-certificate.server.ts:98-140,303-318`; `A/certificates/page.tsx:101-120` |
| FR-11 | Menyusun, mereview, dan mempublikasikan portofolio sesuai consent | Siswa/mentor/admin | Source ada, route detail mock dan objek consent belum cocok | `S/portfolio/actions.ts:1-215`; `L/public-portfolio.server.ts:55-65,87-170` |
| FR-12 | Chat kelas/DM dan helpdesk dengan pembatasan peserta | Siswa/mentor/admin | Source ada; RPC dan ownership perlu diverifikasi | `L/chat-access.server.ts:41-78`; `S/helpdesk/actions.ts:7-114` |
| FR-13 | Katalog, order, pembayaran dan pemberian hak tepat | Pembeli/admin | Tiga alur berbeda; canonical SOURCE-only, bundle belum selesai | `A/marketing/actions.ts:803-1100`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:63-70` |
| FR-14 | Pelaporan/ekspor dan notifikasi operasional | Admin/mentor/siswa | Sebagian query/ekspor/in-app ada; sebagian mock/delivery unknown | `A/reports/page.tsx:125-166`; `A/broadcast/actions.ts:100-137`; `L/class-reminders.server.ts:44-120` |
| FR-15 | Asisten pembelajaran berbasis sumber yang diizinkan | Siswa/mentor, perlu konfirmasi | **Rencana pengguna; belum diimplementasikan** | Tidak ditemukan pipeline; pembatasan negatif `package.json:11-53`; ruang lingkup perlu validasi Bagian 7 |
| FR-16 | Asisten administrasi penyusun draft dengan approval manusia | Admin/mentor/konten, perlu konfirmasi | **Rencana; role/workflow belum ditetapkan** | Tidak ditemukan state machine AI; draf berbeda pada `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:1-18` |
| FR-17 | Asisten pelaporan read-only dan panduan aplikasi dengan keterlacakan | Admin/mentor sesuai ruang lingkup | **Usulan terdokumentasi, belum diimplementasikan/dievaluasi** | `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:1-18,135-180` |

### 9.2 Kebutuhan nonfungsional: dokumentasi versus target yang belum ada

| ID | Aspek | Bukti yang tersedia | Yang perlu disahkan/diukur kemudian |
|---|---|---|---|
| NFR-01 | Otorisasi/isolasi data | Helper sesi/capability dan RLS tersedia, tetapi temuan Bagian 6 menunjukkan ketidakkonsistenan | Matriks efektif per aktor, kelas, objek dan seluruh jalur; bukan target persentase aman yang dibuat sendiri |
| NFR-02 | Integritas/idempotensi pembayaran | Rancangan canonical immutable scope/receipt/RPC dan source review | SQL engine, role efektif, replay, concurrency, rollback dan aktivasi terpisah; tidak menganggap source test cukup |
| NFR-03 | Privasi/minimalisasi | DTO publik/consent dan draf tata kelola AI | Retensi, legal basis/consent, akses log, provider dan lokasi pemrosesan **belum ditetapkan** |
| NFR-04 | Kinerja/kapasitas | Tidak ada bukti pengukuran load menyeluruh dari pekerjaan ini | Target user bersamaan, p95, throughput, waktu upload, ukuran dataset dan batas biaya **belum ditetapkan** |
| NFR-05 | Keandalan/operasional | Ada cron/source log; audit file lokal; external gates terbuka | Availability, RPO/RTO, backup-restore, monitoring, alert, retry dan delivery SLA **belum ditetapkan** |
| NFR-06 | Usabilitas/aksesibilitas | Antarmuka responsif dan komponen UI tersedia sebagai source; draf menyebut SUS opsional | Instrumen, responden, skenario dan target usabilitas/aksesibilitas **belum ditetapkan** |
| NFR-07 | Pemeliharaan/keterlacakan | TypeScript strict, dokumentasi, test source, laporan review dan Git | Coverage yang diwajibkan, quality gates CI, code ownership dan definisi selesai belum disahkan |
| NFR-08 | Ketepatan/keterlacakan AI | Draf mensyaratkan ground truth independen, sumber/filter/timestamp, report allowlist dan abstention | Ambang correctness, citation quality, keamanan, latency dan biaya belum disahkan; belum ada hasil evaluasi |

Bukti: `L/sensitive-read-auth.server.ts:44-145`; `L/access-tier.server.ts:1-142`; `L/public-certificate.server.ts:303-318`; `src/utils/logger-actions.ts:8-80`; `tsconfig.json:1-32`; `docs/superpowers/reports/2026-11-06-marketing-checkout-task3.md:63-70`; `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:135-231`.

### 9.3 Usulan kriteria penerimaan, bukan hasil uji

| ID | Usulan kriteria penerimaan | Metode pembuktian yang direncanakan |
|---|---|---|
| AC-01 | User tidak dapat membaca/mengubah kelas, submission, pesan, file, atau transaksi milik pihak lain tanpa hak yang sah | Matriks role×ownership×batch pada server, RPC dan RLS di lingkungan uji terisolasi |
| AC-02 | Database lingkungan uji memenuhi kolom, constraint dan signature RPC yang dipakai release source yang sama; objek yang belum dipasang ditangani jelas | Diff kontrak source–schema, SQL acceptance dan effective-role checks setelah izin |
| AC-03 | Skor, deadline dan jumlah percobaan kuis diputuskan server, tidak menerima skor/identity client sebagai otoritas | Kasus normal/negatif dan upaya manipulasi request pada data sintetis |
| AC-04 | Progres individu persisten dan setiap unlock mengikuti satu aturan yang disepakati | Uji lintas sesi login, refresh/perangkat dan prasyarat; bandingkan rekam DB |
| AC-05 | Nilai akhir/kelulusan dan sertifikat mengikuti formula, presensi, tugas/proyek/portofolio yang telah disahkan | Dataset perbatasan dan perhitungan independen, audit transisi status dan revocation |
| AC-06 | Pembayaran berulang/replay/concurrent tidak menerbitkan invoice/hak ganda; UNKNOWN tidak membuat transaksi baru otomatis | SQL/provider-sandbox/browser tests dan failure injection setelah persetujuan; tidak memakai transaksi nyata tanpa izin |
| AC-07 | Consent dicabut/suspension aktif menghentikan publikasi; DTO publik tidak mengungkap field privat | Kasus owner/admin/publik, race/recheck dan verifikasi Storage |
| AC-08 | Notifikasi membedakan queued/sent/failed, mempunyai deduplikasi dan bukti delivery sesuai kanal | Worker/scheduler tests dan receipt provider terotorisasi; row outbox tidak dianggap sent |
| AC-09 | AI menolak konteks di luar hak, menyebut sumber, meminta klarifikasi/abstain saat tak cukup, dan tidak auto-publish | Ground truth terkurasi, kasus prompt injection/leakage, human approval dan audit trail; detail mengikuti scope AI yang dipilih |
| AC-10 | AI laporan menghasilkan metrik/filter/periode yang tepat dan dapat ditelusuri tanpa SQL bebas atau mutasi | Pertanyaan sintetis, perhitungan independen dan pembandingan manual vs asisten menurut rancangan yang disetujui |

Kriteria ini belum dijalankan/dinyatakan lulus. Nilai target numerik dan sign-off penerimaan **belum ditetapkan** bersama pemilik/pembimbing.

### 9.4 Bahan UML yang dapat diturunkan dari fakta

1. **Use-case diagram:** aktor publik, pembeli, siswa, mentor, admin; kelompokkan use case pada FR-01–FR-14. Tambahkan AI hanya sebagai use case **usulan**, bukan existing. Role “admin konten” jangan dibuat sebagai existing sebelum disahkan.
2. **Activity diagram pendaftaran–akses:** pisahkan registrasi/profil, order/proof/provider, konfirmasi, grant, serta penempatan enrollment; sertakan unavailable/needs_review, bukan hanya happy path (Bagian 3 dan 5).
3. **Sequence diagram pembayaran:** buat diagram terpisah legacy manual, modular manual, dan canonical Duitku; tandai service-role boundary, provider, RPC transaction dan outbox. Jangan gabungkan menjadi satu implementasi seolah sama.
4. **State diagram:** enrollment/kelulusan, attempt kuis, portfolio draft/pending/validated/rejected, consent/suspension, serta invoice/order canonical. Status portfolio dan consent adalah state berbeda; workflow AI draft/review/approve/publish tetap rancangan.
5. **ERD:** gunakan snapshot 46 tabel sebagai **as-is produksi pada tanggal snapshot**. Buat layer proposed/migration untuk tier, BNSP, consent, dan canonical tables; jangan memasukkan semuanya ke ERD as-is tanpa penanda.
6. **Component/deployment diagram:** Next.js, Supabase Auth/PostgreSQL/Storage/Realtime, Duitku, SMTP dan scheduler; hosting/perangkat fisik diberi label belum dikonfirmasi. Tidak menggambar Raspberry Pi sebagai fakta.

### 9.5 Rencana evaluasi dan pelaksanaan penelitian

- **Validasi kebutuhan terlebih dahulu:** dokumentasikan observasi/diskusi Ali sebagai sumber dari pengguna, kemudian konfirmasi masalah, prioritas, peran, dan kriteria penerimaan kepada pihak berwenang. Bukti formal baru dibuat melalui pengumpulan yang benar, bukan direkonstruksi sebagai wawancara yang seolah sudah tercatat.
- **Pisahkan evaluasi LMS dan evaluasi kontribusi AI.** Perbaikan fondasi akses/schema/penilaian mungkin prasyarat eksperimen, tetapi tidak otomatis seluruhnya menjadi klaim kontribusi skripsi.
- **LMS:** rencanakan pengujian fungsional, integrasi, role/ownership/RLS/Storage, SQL transaksi/concurrency, browser dan pemulihan di lingkungan isolasi dengan data sintetis. Laporan ini tidak menjalankannya.
- **AI:** jika fokus pelaporan dipertahankan, dokumen sudah mengusulkan perbandingan within-subject manual vs asisten, counterbalancing, tugas setara, waktu dari tugas disajikan sampai jawaban terverifikasi, ground truth independen, correctness, TCR, security, latensi/biaya dan SUS opsional. Itu **rancangan belum dievaluasi**, bukan hasil (`docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:183-231`).
- **Jika fokus berubah menjadi tutor atau penyusunan konten**, instrumen/ground truth/evaluasinya harus disesuaikan dan disetujui; tidak otomatis menggunakan akurasi laporan transaksi untuk mengukur kualitas tutor. Kandidat aspek evaluasi adalah ketepatan jawaban, kesetiaan sumber, relevansi/cakupan retrieval, penolakan/abstention, isolasi akses, dan kualitas draft/approval—**belum menjadi protokol final**.
- Jumlah responden, skenario final, target akurasi, pass-rate, waktu respons, biaya API, durasi pengembangan, serta metode statistik **belum ditetapkan**. Laporkan blocked/not-run/error terpisah, jangan menyajikannya sebagai sukses atau membuangnya dari cakupan.
- **Metode pengembangan tidak dapat ditentukan dari kode atau pola commit.** Draf AI menyebut iterative prototyping sebagai usulan penelitian; itu tidak membuktikan seluruh LMS dibangun dengan Prototyping/Agile/Waterfall (`docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md:174-184`). Pedoman akademik terkini dan persetujuan pembimbing juga perlu dikonfirmasi (`docs/proposal-ta-d4/PEDOMAN_DAN_RENCANA.md:1-9,65-77`).

---

## Penutup A — Fakta yang pasti dalam batas pemeriksaan

1. Ada source frontend React/Next, proses backend Next dan integrasi Supabase, beserta modul admin, mentor, siswa, marketing/pembeli dan publik (Bagian 1–2).
2. Snapshot produksi yang sudah tersedia mencatat PostgreSQL 17.6, 46 tabel dan 387 kolom pada waktu yang dinyatakan; tidak mencakup isi data bisnis atau keseluruhan Auth/Storage (Bagian 5).
3. Source terbaru memanggil objek/kolom/RPC yang tidak terdapat pada snapshot tersebut. Ada migrasi/draft, tetapi penerapannya tidak dibuktikan oleh file lokal (Bagian 5).
4. Ada UI/mock dan alur yang terhubung sebagian. Progres viewer belum persisten, nilai komponen belum utuh, kuis reguler masih client-side, dan pipeline kelulusan–sertifikat belum terbukti menyeluruh (Bagian 2–3,6).
5. Definisi policy/RPC tertentu pada snapshot terlalu luas dibanding maksud akses aplikasi; ini temuan statis, bukan eksploitasi yang telah dibuktikan (Bagian 6).
6. Asisten AI yang dibahas belum diimplementasikan/dievaluasi dalam bukti yang ditemukan; draf existing fokus pada pelaporan transaksi dan panduan aplikasi (Bagian 7).
7. Persentase sekitar 60% bukan ukuran formal, Git tidak membuktikan kepemilikan seluruh modul, dan bantuan agent AI pada sebagian pekerjaan terdokumentasi (Bagian 8).
8. Penyusunan laporan ini hanya menambah dokumen ini; tidak menjalankan pengujian aplikasi atau operasi database/provider baru.

## Penutup B — Hal yang belum pasti

- Kondisi database/deployment setelah waktu snapshot, konfigurasi Auth/provider/Storage efektif, Node/hosting produksi, scheduler aktif, SMTP delivery dan aktivasi Duitku.
- Keberhasilan end-to-end seluruh fitur, cakupan keamanan efektif, integritas transaksi pada engine, concurrency, pemulihan dan kinerja.
- Aturan bisnis resmi presensi, bobot/nilai, retry/remedial, unlock, kelulusan, BNSP, sertifikat, refund/expiry dan publikasi.
- Pembagian kontribusi manusia, tanggal/bukti pengumpulan kebutuhan, serta denominator persentase pekerjaan.
- Scope/judul penelitian AI final, aktor berwenang, korpus, model/provider, index/embedding/chunking, approval, retensi, anggaran dan target evaluasi.
- Penggunaan Raspberry Pi: **belum terbukti**, bukan dinyatakan digunakan.

## Penutup C — Pertanyaan untuk pemilik proyek/E17 Course

1. Siapa pemilik keputusan bisnis dan penerima hasil—apakah Ali mewakili otoritas tersebut atau perlu konfirmasi pihak lain?
2. Kapan dan pada konteks apa observasi/diskusi dilakukan, apa masalah yang disampaikan, dan apakah boleh didokumentasikan sebagai bahan penelitian? Bukti apa yang tersedia tanpa merekayasa notulen?
3. Apa cakupan LMS yang dianggap selesai dan dasar angka 60%? Adakah backlog, bobot dan sign-off per fitur?
4. Role nyata apa yang digunakan: admin, mentor, siswa, pembeli, admin konten/tim marketing? Siapa boleh mengelola keuangan, menerbitkan sertifikat dan menyetujui konten?
5. Bagaimana pemetaan nama dagang Paket 1/2/3 dan Junior/Senior/Expert ke produk/tier kanonikal? Apakah satu peserta boleh mengikuti beberapa batch/program bersamaan?
6. Apa sumber kebenaran kurikulum dan kebijakan perubahan template terhadap kelas berjalan?
7. Apa aturan resmi presensi, progres/unlock, keterlambatan, retry/remedial, bobot, pembulatan, nilai yang dipakai, kelulusan dan persetujuan perubahan bobot?
8. Apa syarat penerbitan/revoke/reissue sertifikat, siapa penandatangan, dan apa hubungan assessment internal dengan sertifikasi BNSP resmi?
9. Apa aturan consent/showcase/publikasi portofolio, moderasi, penarikan persetujuan dan masa retensi?
10. Lingkungan mana yang menjadi acuan release? Migrasi mana benar-benar diterapkan, bagaimana backup/restore, siapa operator deployment, dan apakah gateway/SMTP/cron sudah aktif?
11. Apakah riset akan fokus pada tutor pembelajaran, asisten draft administrasi, atau draf pelaporan transaksi yang sudah ada? Apa batas kontribusi skripsi terhadap LMS existing?
12. Sumber AI apa yang diizinkan, siapa reviewer/approver, apakah keluaran wajib disetujui sebelum publish, provider/retensi mana yang diperbolehkan, dan berapa anggaran yang disahkan?
13. Siapa responden, apa ground truth independen dan target penerimaan/evaluasi yang disepakati bersama pembimbing? Tidak ada jumlah/target yang ditetapkan oleh laporan ini.

## Penutup D — Prioritas penyelesaian yang disarankan

| Prioritas | Pekerjaan | Alasan dan batas pelaksanaan |
|---|---|---|
| **P0 — validasi dan lindungi data** | Konfirmasi matriks role/ownership; telaah policy enrollment, payment_accounts, Storage, RPC definer; tutup kepercayaan skor reguler pada client dan risiko fallback entitlement modular | Risiko integritas/akses lebih mendasar daripada penambahan UI. Usulan, **bukan izin perubahan database** |
| **P0 — satukan kontrak release** | Rekonsiliasi source dengan snapshot: tier, BNSP, chat, consent, modul, invoice/RPC; dokumentasikan SQL yang harus diuji dan rencana rollback | Tanpa kontrak lingkungan yang jelas, fitur tidak dapat dinyatakan bekerja. Jangan apply/deploy dari laporan ini |
| **P1 — selesaikan alur akademik inti** | Progres persisten → presensi → penilaian otoritatif → formula final → kelulusan → issuance/revoke; tetapkan aturan resmi | Menutup titik putus yang memengaruhi hasil peserta |
| **P1 — pembayaran dan operasional** | Lanjutkan Task 4–5 hanya setelah permintaan/otorisasi terpisah; SQL acceptance/concurrency, pemetaan bundle/enrollment, worker/delivery, recovery dan operator activation | Task 3 hanya SOURCE accepted; tidak melakukan aktivasi atau transaksi nyata secara implisit |
| **P1 — konsistensi implementasi** | Selesaikan/ganti halaman mock, rapikan jalur legacy, guard mentor/helpdesk/material, transaksi multioperasi dan audit/logging | Mencegah UI memberi kesan fitur selesai padahal belum terhubung |
| **P2 — sepakati kontribusi penelitian** | Pilih scope AI bersama E17/pembimbing, tetapkan kebutuhan, sumber, human approval, tata kelola data, baseline dan rencana evaluasi | Tidak langsung membangun beberapa jenis asisten dengan ruang lingkup yang belum disahkan |
| **P2 — ukur, baru klaim** | Setelah izin dan lingkungan aman, jalankan pengujian terencana; catat pass/fail/blocked/not-run beserta versi, data, bukti dan denominator | Baru kemudian dapat dibuat klaim hasil evaluasi atau persentase kesiapan terukur |

**Kesimpulan untuk proposal:** E17 Course adalah sistem existing dengan banyak source fitur, bukan sistem kosong dan bukan pula LMS yang dapat dinyatakan sepenuhnya selesai/aman dari inspeksi ini. Proposal sebaiknya memisahkan kondisi awal, masalah yang divalidasi pemilik, kontribusi baru mahasiswa, rancangan yang diusulkan, dan evaluasi yang akan dilakukan. Tidak ada hasil pengujian baru yang diklaim oleh laporan ini.
