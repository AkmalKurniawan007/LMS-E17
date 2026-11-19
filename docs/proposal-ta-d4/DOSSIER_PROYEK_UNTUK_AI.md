# DOSSIER REKAYASA SISTEM E17 COURSE
## Sumber Kebenaran Teknis (*Source of Truth*) untuk Pengembang dan Agen Kecerdasan Buatan (AI)

> **Tujuan Dokumen**: Dokumen ini merupakan inventaris teknis mendalam dan catatan rekayasa perangkat lunak (*software engineering dossier*) platform **E17 Course**. Disusun berdasarkan inspeksi statis berkas sumber (*codebase*), deklarasi skema basis data, rute API, dan artefak audit terkini.  
> **Status Dokumen**: *Living Technical Dossier* (Berdasarkan inspeksi kode statis lokal; bukan jaminan operasional lingkungan langsung / *zero-claim production readiness*).  
> **Pemisahan Fakta Kode Eksisting vs Usulan Tambahan**:  
> - **Bagian 1 s.d. 20**: Menjabarkan **fakta kode eksisting (*existing codebase*)** hasil inspeksi statis repositori LMS E17 Course saat ini.  
> - **Bagian 21**: Menjabarkan **spesifikasi arsitektur usulan (*proposed architecture additions*)** untuk penelitian Tugas Akhir terarah: **Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data**. Seluruh komponen pada Bagian 21 berstatus **RENCANA TAMBAHAN / BELUM DIIMPLEMENTASIKAN**.

---

## DAFTAR ISI

1. [Identitas & Gambaran Umum Sistem](#1-identitas--gambaran-umum-sistem)
2. [Tech Stack Terkini & Inventaris Dependensi](#2-tech-stack-terkini--inventaris-dependensi)
3. [Arsitektur Perangkat Lunak & Topologi Komponen](#3-arsitektur-perangkat-lunak--topologi-komponen)
4. [Aktor, Peran (RBAC), Alias Peran, dan 4 Tingkatan Akses (Access Tiers)](#4-aktor-peran-rbac-alias-peran-dan-4-tingkatan-akses-access-tiers)
5. [Hierarki Kurikulum & Entitas Aktual Basis Data](#5-hierarki-kurikulum--entitas-aktual-basis-data)
6. [Subsistem Presensi Siswa (Attendance System)](#6-subsistem-presensi-siswa-attendance-system)
7. [Subsistem Pemasaran & Manajemen Prospek (Marketing & CRM)](#7-subsistem-pemasaran--manajemen-prospek-marketing--crm)
8. [Subsistem Transaksi & Gerbang Pembayaran Duitku](#8-subsistem-transaksi--gerbang-pembayaran-duitku)
9. [Mekanisme Pemenuhan Hak (Provisioning), Rollback, & Revokasi](#9-mekanisme-pemenuhan-hak-provisioning-rollback--revokasi)
10. [Subsistem Pembelajaran Siswa (LMS Core) & Belajar Mandiri Modular](#10-subsistem-pembelajaran-siswa-lms-core--belajar-mandiri-modular)
11. [Subsistem Evaluasi, Kuis Reguler vs BNSP, & Proyek Akhir](#11-subsistem-evaluasi-kuis-reguler-vs-bnsp--proyek-akhir)
12. [Subsistem Portofolio Siswa & Moderasi Publik](#12-subsistem-portofolio-siswa--moderasi-publik)
13. [Subsistem Sertifikat Digital & Verifikasi Publik](#13-subsistem-sertifikat-digital--verifikasi-publik)
14. [Subsistem Komunikasi: Chat Realtime & Helpdesk](#14-subsistem-komunikasi-chat-realtime--helpdesk)
15. [Subsistem Utilitas: Akun Recovery, Impor/Ekspor, Notifikasi, Cron, & i18n](#15-subsistem-utilitas-akun-recovery-imporekspor-notifikasi-cron--i18n)
16. [Model Data Relasional & Skema Basis Data](#16-model-data-relasional--skema-basis-data)
17. [Tabel Komprehensif Modul Sistem](#17-tabel-komprehensif-modul-sistem)
18. [Kesenjangan Spesifikasi Historis (PRD v1.5 pada File v1_4) vs Realitas Kode](#18-kesenjangan-spesifikasi-historis-prd-v15-pada-file-v1_4-vs-realitas-kode)
19. [Inventaris Temuan Teknis & Batasan Saat Ini](#19-inventaris-temuan-teknis--batasan-saat-ini)
20. [Panduan Eksplorasi Aman bagi AI Lanjutan](#20-panduan-eksplorasi-aman-bagi-ai-lanjutan)
21. [Arsitektur Usulan: Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami (Rencana Tambahan)](#21-arsitektur-usulan-asisten-pelaporan-transaksi-marketing-berbasis-bahasa-alami-rencana-tambahan)

---

## 1. Identitas & Gambaran Umum Sistem

**E17 Course** adalah platform web monolitik modular (*modular monolith*) yang menggabungkan portal pemasaran kursus publik, antarmuka transaksi kasir (*checkout*), dan sistem manajemen pembelajaran (*Learning Management System* / LMS).

Alur utama sistem memfasilitasi perjalanan pengguna:
```text
Katalog Kursus Publik ──> Registrasi Akun Pembeli ──> Checkout & Pembayaran (Manual / Duitku)
                                                                 │
                                                                 ▼
Penerbitan Sertifikat <── Penilaian Kelulusan <── Pembelajaran LMS (Sesi, Presensi, Tugas, Kuis)
         │
         ▼
Verifikasi Publik (QR-Code) & Portofolio Siswa
```

### Karakteristik Kunci Codebase
- **Nama Paket**: `e17course-frontend` (versi manifes `0.1.0` pada `package.json`).
- **Pola Arsitektur**: Next.js App Router dengan pembagian rute `[locale]/(marketing)` dan `(lms)/(dashboard)`.
- **Backend as a Service (BaaS)**: Supabase (PostgreSQL dialect, Supabase Auth SSR via cookies, Storage Buckets, Realtime Postgres Changes). Status versi basis data aktif pada lingkungan produksi/staging saat ini **TIDAK DIKETAHUI** dalam sesi inspeksi statis ini.

---

## 2. Tech Stack Terkini & Inventaris Dependensi

Berdasarkan inspeksi berkas `package.json` dan `package-lock.json`:

### 2.1 Lingkungan Runtime Utama
| Komponen | Versi Terkunci (Lockfile) | Rentang Manifes | Peran Arsitektur |
|---|---|---|---|
| **Next.js** | `16.3.3` | `16.3.3` | Framework utama: Server Components, Server Actions, Route Handlers. |
| **React** | `19.2.8` | `19.2.8` | Library UI deklaratif, Server Components runtime. |
| **React DOM** | `19.2.8` | `19.2.8` | Integrasi DOM dan rendering client-side. |
| **TypeScript** | `5.9.3` | `^5` | Pengecekan tipe statis di seluruh client dan server. |
| **Tailwind CSS** | `4.3.3` | `^4` | Utility-first CSS engine Tailwind v4. |

### 2.2 Pustaka Integrasi & Data
- `@supabase/supabase-js` (`^2.112.4`): Klien SDK Supabase untuk operasi tabel, pemanggilan RPC, manipulasi storage, dan koneksi realtime.
- `@supabase/ssr` (`^0.12.5`): Pengelolaan sesi autentikasi berbasis HTTP cookie standar Supabase pada Server Components dan Route Handlers (`src/utils/supabase/server.ts`).
- `next-intl` (`^4.14.9`): Internasionalisasi multi-bahasa berbasis parameter rute `[locale]` (bahasa Indonesia `id` dan bahasa Inggris `en`).
- `jspdf` (`^4.2.1`): Generator dokumen PDF sisi klien untuk sertifikat kelulusan siswa.
- `nodemailer` (`^10.1.1`): Pengiriman email transaksional (notifikasi dan pengingat jadwal kelas).
- `papaparse` (`^5.7.0`) & `xlsx` (`^0.18.5`): Pustaka parsing dan ekspor file spreadsheet (CSV / Excel) untuk impor data massal.
- `qrcode` (`^1.5.4`) & `qrcode.react` (`^4.2.0`): Generator QR code untuk validasi tautan sertifikat publik.
- `recharts` (`^3.10.1`): Visualisasi grafik metrik pada dashboard admin.
- `framer-motion` (`^13.3.0`): Pustaka animasi interaktif landing page marketing.
- `sonner` (`^2.0.8`): Notifikasi toast antarmuka.
- `date-fns` (`^4.4.0`): Format dan kalkulasi tanggal transaksional/jadwal.

---

## 3. Arsitektur Perangkat Lunak & Topologi Komponen

```text
src/
├── app/
│   ├── (auth)/                          <- Alur autentikasi LMS (Login, Forgot, Update Password)
│   ├── (lms)/(dashboard)/               <- Portal Pembelajaran LMS (RBAC Guarded)
│   │   ├── admin/                       <- Dashboard & modul operasional Administrator
│   │   ├── mentor/                      <- Dashboard & evaluasi instruktur/mentor
│   │   ├── siswa/                       <- Portal belajar, presensi, tugas, kuis, sertifikat
│   │   └── profile/                     <- Pengaturan profil mandiri
│   ├── [locale]/                        <- Rute internasionalisasi (next-intl)
│   │   └── (marketing)/                 <- Portal publik pemasaran kursus
│   │       ├── belajar-mandiri/         <- Katalog pembelajaran mandiri modular
│   │       ├── checkout/                <- Antarmuka kasir pemesanan paket
│   │       ├── pembeli/                 <- Dashboard khusus akun pembeli (kelas & pembayaran)
│   │       ├── portfolio/[username]/    <- Showcase profil dan portofolio publik siswa
│   │       └── verifikasi/              <- Halaman verifikasi publik
│   ├── api/
│   │   ├── cron/daily-class-reminder/   <- Endpoint pemicu otomatis jadwal kelas
│   │   └── webhooks/duitku/             <- Route Handler penerima webhook Duitku
│   ├── auth/callback/                   <- Handler redirect OAuth/MagicLink Supabase
│   └── verify/[certId]/                 <- Halaman verifikasi sertifikat publik (Fail-closed)
├── lib/                                 <- Logika bisnis, helper server, adapter pembayaran
│   ├── access-tier.ts                   <- Konfigurasi & matriks 4 tier kapabilitas
│   ├── payments/
│   │   ├── duitku.server.ts             <- Adapter Duitku: hash HMAC-SHA256 & API status check
│   │   └── duitku-fulfillment.server.ts <- Mesin pemenuhan pesanan Duitku (RPC caller)
│   ├── public-certificate.server.ts     <- Helper verifikasi sertifikat tanpa mock
│   ├── portfolio-moderation.server.ts   <- Otorisasi moderasi portofolio admin
│   └── password-recovery.server.ts      <- Alur pemulihan kata sandi pembeli & siswa
└── utils/supabase/                      <- Inisialisasi klien Supabase (Server, Client, Admin)
```

---

## 4. Aktor, Peran (RBAC), Alias Peran, dan 4 Tingkatan Akses (Access Tiers)

Sistem membedakan secara tegas antara **Peran Pengguna (*User Roles*)** dengan **Tingkatan Hak Akses (*Access Tiers*)**.

### 4.1 Peran Pengguna & Alias Peran
Dalam basis data, tipe enum `user_role` mendefinisikan nilai dasar `admin`, `mentor`, `siswa`. Namun, pada lapisan aplikasi dan middleware (`src/lib/auth.server.ts`, `src/utils/supabase/middleware.ts`, `src/app/(auth)/login/actions.ts`), sistem juga menangani alias peran:
- **`admin` / `superadmin` / `super_admin`**: Diberi wewenang akses penuh ke seluruh area manajemen `/admin`. Pada boundary tertentu, helper `isAdminRole` mengecek `role === 'admin' || role === 'superadmin' || role === 'super_admin'`. Sementara pada operasi pembacaan data sensitif yang ketat (`src/lib/sensitive-read-auth.server.ts`), hanya peran kanonikal `'admin'` yang diizinkan dan menolak alias.
- **`mentor`**: Instruktur yang ditugaskan pada batch tertentu melalui tabel `batch_mentors`.
- **`siswa`**: Peserta pelatihan yang terdaftar dalam batch pembelajaran.
- **Akun Pembeli / Tamu**: Pengguna yang mendaftar melalui portal marketing (`/pembeli`). Kolom `users.role` dapat bernilai `NULL` atau belum menjadi `siswa` sebelum transaksi pesanan disetujui.

### 4.2 Empat Tingkatan Akses (*Access Tiers*)
Berdasarkan `src/lib/access-tier.ts`, platform E17 Course mendefinisikan **4 tingkatan akses**:

```text
Rank 1: 'junior'   (Label: 'Self Paced')             <- Akses video & materi mandiri saja
Rank 2: 'expert'   (Label: 'Mentoring Plus')          <- Sesi live mentoring + materi
Rank 3: 'complete' (Label: 'Pro Bootcamp (BNSP)')     <- Sesi live + kuis & sertifikasi BNSP
Rank 4: 'bootcamp' (Label: 'Bootcamp (Kelas Penuh)')  <- Tingkatan tertinggi mencakup seluruh fasilitas
```

#### Matriks Kapabilitas 4 Tiers (`TIER_MATRIX` pada `src/lib/access-tier.ts`)
| Kapabilitas | `junior` (Rank 1) | `expert` (Rank 2) | `complete` (Rank 3) | `bootcamp` (Rank 4) |
|---|:---:|:---:|:---:|:---:|
| `video_materi` | **granted** | **granted** | **granted** | **granted** |
| `live_session` | *hidden* | **granted** | **granted** | **granted** |
| `bnsp_exam` | *hidden* | *locked* (gembok) | **granted** | **granted** |
| `bnsp_certificate` | *hidden* | *locked* (gembok) | **granted** | **granted** |
| `bootcamp_full` | *hidden* | *hidden* | *hidden* | **granted** |

- **Enrollment Tiers**: Konstanta `ENROLLMENT_TIERS` bernilai `['expert', 'complete', 'bootcamp']`. Menurut aturan aplikasi, `junior` bukan tier enrollment kelas; hak belajar mandirinya melalui `video_access` atau `module_access_grants`. Ini merupakan invariant yang diinginkan, bukan hasil pemeriksaan seluruh baris database aktif.
- **Resolusi Tier Tertinggi**: Fungsi `getHighestTier()` membandingkan nilai `TIER_RANK` untuk menentukan tampilan antarmuka saat pengguna memiliki lebih dari satu paket aktif.

---

## 5. Hierarki Kurikulum & Entitas Aktual Basis Data

Berdasarkan inspeksi statis kode, penamaan tabel dan kolom yang benar-benar digunakan oleh aplikasi adalah:

1. **Program**:
   - `marketing_programs`: Representasi etalase publik (`id, slug, name, short_name, description, sessions_count, modules_count, rating, students_count, is_active, is_flagship, lms_program_id`).
   - `programs`: Entitas kurikulum LMS yang dirujuk oleh `marketing_programs.lms_program_id`.
2. **Batch Pelatihan**:
   - `batches`: Wadah kelas terjadwal (`id, program_id, name, start_date, end_date, timezone, quiz_weight, task_weight, status, certificate_template_url`).
   - `batch_mentors`: Pemetaan mentor ke batch (`batch_id, mentor_id`).
3. **Sesi Pembelajaran**:
   - `sessions`: Unit pertemuan kelas. Kolom aktual: `id, order_number, title, description, format, scheduled_at, start_time, end_time, session_type, meeting_link, meeting_link_status, meeting_link_provider, status, batch_id`. *(Bukan session_number, bukan zoom_url/meet_url)*.
4. **Materi Sesi**:
   - Tabel `materials` pada `supabase/e17.sql` memuat `id, session_id, title, type, content_url, order_number, created_at`. Jangan menyamakan proyeksi kolom aplikasi dengan skema database aktif.
5. **Tugas & Proyek**:
   - Tabel `tasks` pada `supabase/e17.sql` memuat `id, session_id, title, description, deadline, order_number, created_at, is_final_project`. Proyek akhir ditandai dengan `is_final_project = true`.
   - `task_submissions`: Pengumpulan tugas yang menghubungkan `task_id` dan `user_id`, dengan `file_url`, `submitted_at`, serta umpan balik. Penilaian mentor juga menggunakan tabel `manual_grades`; lihat `src/app/(lms)/(dashboard)/mentor/assignments/actions.ts` (`gradeSubmission`).
6. **Kuis**:
   - `quizzes`: Entitas kuis. Kolom yang terlihat pada jalur evaluasi BNSP mencakup `id, session_id, passing_grade, max_retries, deadline, is_bnsp`; lihat `src/app/(lms)/(dashboard)/siswa/quiz/bnsp-actions.ts`.
   - `quiz_questions`: Soal kuis (`id, quiz_id, question_text, options, correct_answer, order_number`).
   - `quiz_attempts`: Riwayat pengerjaan (`id, quiz_id, user_id, score, is_passed, created_at`).
   - `bnsp_progress`: Progres evaluasi yang pada jalur kuis dihubungkan melalui `enrollment_id`, dengan `theory_status`, `theory_score`, dan `theory_passed_at`. Nama BNSP di aplikasi tidak membuktikan akreditasi atau kewenangan sertifikasi resmi.

---

## 6. Subsistem Presensi Siswa (Attendance System)

Presensi merupakan fitur inti operasional bootcamp yang tercermin pada kode:

### 6.1 Alur Pencatatan Kehadiran Siswa
- **Tabel Basis Data**: `attendances` (`id, session_id, user_id, status, created_at`).
- **Pencatatan Mandiri Siswa**:
  - Pada halaman `src/app/(lms)/(dashboard)/siswa/courses/page.tsx:154`, saat sesi kelas online sedang berlangsung, siswa mengklik tombol hadir yang memicu operasi `.from('attendances').insert({ session_id, user_id, status: 'hadir' })`.
- **Pengawasan & Override Mentor**:
  - Pada `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx:290-313`, mentor dapat melihat daftar seluruh siswa batch pada tab "attendance" dan melakukan perubahan status kehadiran secara manual (toggle hadir/alpa).
- **Laporan & Rekapitulasi Presensi**:
  - `src/app/(lms)/(dashboard)/admin/reports/attendance/page.tsx` memuat matriks kehadiran dengan array siswa contoh yang ditulis langsung di komponen. Halaman ini **belum menjadi bukti rekap presensi aktual dari database**.
  - `src/app/(lms)/(dashboard)/admin/reports/page.tsx` dan `src/app/(lms)/(dashboard)/admin/grades/page.tsx` membaca agregat `enrollments.attendance_percentage`. Tampilan ambang 80% pada halaman contoh tidak membuktikan aturan kelulusan resmi atau kalkulasi agregat otomatis. Aturan, sumber agregat, dan perilaku runtime perlu dikonfirmasi.

---

## 7. Subsistem Pemasaran & Manajemen Prospek (Marketing & CRM)

- **Landing Page & Kurikulum**: Rute `src/app/[locale]/(marketing)/page.tsx` dan `kurikulum/page.tsx` menampilkan informasi program, mentor, dan silabus.
- **Trafik & Leads**: Komponen `PageTracker.tsx` mencatat page view ke `marketing_page_views`, sementara form konsultasi mencatat calon pembeli ke `marketing_leads`.
- **CRM Admin**: `src/app/(lms)/(dashboard)/admin/marketing/leads/LeadsClientPage.tsx` memungkinkan admin melihat daftar prospek beserta kontak telepon untuk dihubungi via WhatsApp.

---

## 8. Subsistem Transaksi & Gerbang Pembayaran Duitku

### 8.1 Pembayaran Transfer Manual
1. Pembeli melakukan pemesanan di `src/app/[locale]/(marketing)/checkout/page.tsx`. Pesanan tersimpan di `checkout_orders` dengan status `'pending'`.
2. Pembeli mentransfer ke nomor rekening yang terdaftar pada `payment_accounts`.
3. Unggah bukti bayar dilakukan pada `src/app/[locale]/(marketing)/pembeli/payment/[orderId]/page.tsx` yang memanggil Server Action `uploadPaymentProof` pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:1732`. Bukti tersimpan di bucket `payment-proofs`.
4. Administrator menyetujui pesanan via Server Action `confirmCheckoutOrder` yang memicu RPC `confirm_checkout_order`.

### 8.2 Gerbang Pembayaran Duitku (Arsitektur Kontrak Terkini)
- **Adapter Duitku (`src/lib/payments/duitku.server.ts`)**:
  - Menghitung dan memvalidasi signature callback menggunakan algoritma **HMAC-SHA256**.
  - **Mitigasi Asimetri Kriptografis**: Karena signature Duitku tidak menandatangani `resultCode`, sistem mewajibkan verifikasi status ulang (*mandatory status API re-query*). Server aplikasi menghubungi endpoint status Duitku (`checkTransactionStatus`) secara *server-to-server*. Transaksi hanya diproses jika status resmi dari gateway adalah `statusCode: '00'` dan `status: 'SUCCESS'`.
- **Route Handler Webhook (`src/app/api/webhooks/duitku/route.ts`)**:
  - Menerima POST callback, memvalidasi ukuran payload ($\le 16\text{ KB}$), menolak polusi parameter ganda, dan mencocokkan data callback ke tabel `payment_invoices`.
- **Fulfillment Engine (`src/lib/payments/duitku-fulfillment.server.ts`)**:
  - Mengimplementasikan kontrak eksplisit `contract_version: 1` dengan antarmuka baris `PaymentInvoiceV1Row`.
  - Mengeliminasi parsing teks catatan bebas (*notes*) untuk keputusan bisnis.
  - Mendelegasikan mutasi atomik pemenuhan pesanan ke satu pemanggilan RPC kanonikal: `settle_duitku_invoice_v1`.
  - Mengembalikan tanda terima `SettleInvoiceReceiptV1` yang membuktikan `payment_recorded: true`, status idempoten `replayed`, `settlement_event_id`, dan `outbox_event_id`.

> **Status Bukti Teknis**: Berkas `tests/duitku-webhook.test.cjs` dan `tests/duitku-invoice-boundary.test.cjs` memuat skenario pengujian offline; keduanya **belum dijalankan dalam sesi dokumentasi ini**, sehingga tidak dinyatakan lulus. Draf `supabase/drafts/marketing-checkout-phase3/04_foundation.sql` mendeklarasikan tabel `payment_invoices`, tetapi keberadaan tabel tidak membuktikan tersedianya implementasi RPC settlement. Kode TypeScript memanggil `settle_duitku_invoice_v1`; keberadaan dan kompatibilitas fungsi tersebut di database perlu diperiksa terpisah. Status database aktif **TIDAK DIKETAHUI**.

---

## 9. Mekanisme Pemenuhan Hak (Provisioning), Rollback, & Revokasi

### 9.1 Pemetaan Hak Akses (Grants)
Terdapat pemisahan tegas antara hak akses modular dan bundel:
- **Hak Modul Mandiri (*Modular Course Commerce*)**: Diterbitkan pada tabel `module_access_grants` (`user_id, program_id, module_id, checkout_order_id, is_active`).
- **Hak Bundel Video**: Diterbitkan pada tabel `video_access` (`user_id, program_id, tier, is_active, order_id`).
- **Hak Pendaftaran Kelas (*Enrollments*)**:
  - Hanya untuk tier kelas (`expert`, `complete`, `bootcamp`).
  - Baris diterbitkan pada `enrollments` dengan mengaitkan `batch_id`, `user_id`, `tier`, `enrollment_source = 'web_checkout'`, dan `checkout_order_id`. Peran `users.role` dinaikkan menjadi `siswa` jika sebelumnya kosong.

### 9.2 Revokasi Akses Admin
Pada berkas `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:593` (`updateOrderStatus`):
- Wajib tervalidasi sesi admin melalui `verifyMarketingAdmin`.
- Menolak perubahan langsung ke status `confirmed` atau `paid` (harus lewat `confirmCheckoutOrder`).
- Jika pesanan diubah menjadi `rejected` atau `cancelled`:
  - `access_granted` diset `false`.
  - Hak video pada `video_access` dinonaktifkan (`is_active = false`).
  - Status pendaftaran pada `enrollments` dimutasi menjadi `'nonaktif'` dengan pencatatan alasan pembatalan.

---

## 10. Subsistem Pembelajaran Siswa (LMS Core) & Belajar Mandiri Modular

1. **Navigasi Kursus (`/siswa/courses`)**: Siswa melihat batch aktif, linimasa sesi, tautan pertemuan online (`meeting_link`), dan materi belajar.
2. **Katalog Belajar Mandiri Modular (`src/app/[locale]/(marketing)/belajar-mandiri`)**:
   - Menampilkan modul kursus terpisah (`course_modules` dan `course_module_lessons`).
3. **Penampil Materi Belajar (`src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx`)**:
   - Membaca konten materi dari tabel `materials`.
   - *Catatan Kode*: Fungsi `handleMarkAsComplete` pada komponen penampil materi saat ini baru mengubah state React lokal (`setIsCompleted(true)`) dan belum melakukan mutasi penyimpanan permanen ke basis data.

---

## 11. Subsistem Evaluasi, Kuis Reguler vs BNSP, & Proyek Akhir

### 11.1 Kuis Reguler Sesi (`src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx`)
- Kueri soal menggunakan `.select('*')` dari tabel `quiz_questions`.
- Kolom kunci jawaban `correct_answer` dikirim ke browser klien (`correctAnswer: q.correct_answer`).
- Pengecekan jawaban dan kalkulasi skor dilakukan di sisi browser klien, lalu hasil dikirim ke tabel `quiz_attempts`.

### 11.2 Kuis Sertifikasi BNSP (`src/app/(lms)/(dashboard)/siswa/quiz/bnsp-actions.ts`)
- Fungsi `getBnspQuizQuestions(quizId)` melakukan kueri **TANPA** menyertakan kolom `correct_answer` (`.select('id, quiz_id, question_text, type, options, order_number')`).
- Fungsi `submitBnspQuiz(quizId, answers)` memeriksa autentikasi dan kapabilitas, mengevaluasi jawaban di server, lalu menulis `quiz_attempts` dan memperbarui `bnsp_progress`. Jika pembaruan progres gagal, kode mencoba menghapus attempt sebagai kompensasi. Ini bukan bukti transaksi database atomik atau keamanan menyeluruh; belum diuji runtime dalam sesi ini.

### 11.3 Tugas & Proyek Akhir
- Mentor mengelola tugas dan proyek akhir pada `src/app/(lms)/(dashboard)/mentor/assignments/` dan `mentor/projects/`.
- Proyek akhir ditandai dengan `is_final_project = true` pada tabel `tasks`.
- Pada rekapitulasi nilai admin (`src/app/(lms)/(dashboard)/admin/grades/page.tsx`), rincian nilai tugas, kuis, dan proyek masih diisi nilai default 0, sedangkan nilai agregat diambil dari `enrollments.final_grade`.

---

## 12. Subsistem Portofolio Siswa & Moderasi Publik

- **Pengaturan Portofolio Siswa**: Dikelola pada `src/app/(lms)/(dashboard)/siswa/portfolio/page.tsx`. Pengaturan privasi dikontrol melalui `users.portfolio_status` (boolean | null) serta persetujuan publikasi pada tabel `consents`.
- **Moderasi Administrator**: Admin memeriksa kelayakan karya siswa pada `src/app/(lms)/(dashboard)/admin/portfolios/page.tsx` menggunakan helper `src/lib/portfolio-moderation.server.ts`.
- **Showcase Publik**: Halaman profil dan karya siswa yang disetujui dapat diakses publik pada `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx` via helper `src/lib/public-portfolio.server.ts`.

---

## 13. Subsistem Sertifikat Digital & Verifikasi Publik

- **Penerbitan Sertifikat**: Dikelola administrator di `src/app/(lms)/(dashboard)/admin/certificates/page.tsx`. Menggunakan templat sertifikat batch (`batches.certificate_template_url`) dan men-generate dokumen via pustaka `jspdf`. Baris disimpan di tabel `certificates`.
- **Halaman Verifikasi Publik (`src/app/verify/[certId]/page.tsx`)**:
  - Memanggil helper server `getPublicCertificate(certId)` (`src/lib/public-certificate.server.ts`).
  - Mengimplementasikan pola **Fail-Closed Tanpa Mock Fallback**:
    - Status `'valid'`: Menampilkan lencana hijau resmi dan detail sertifikat.
    - Status `'revoked'`: Menampilkan lencana merah besar bertuliskan **"DICABUT"**.
    - Status `'not_found'`: Menampilkan pesan sertifikat tidak terdaftar.
    - Status `'unavailable'`: Menampilkan pesan gangguan teknis layanan verifikasi.

---

## 14. Subsistem Komunikasi: Chat Realtime & Helpdesk

- **Percakapan Kelas Realtime**: Rute `src/app/(lms)/(dashboard)/siswa/messages/page.tsx` dan `mentor/messages/page.tsx` memanfaatkan Supabase Realtime Channels untuk tabel `chat_messages`. Isolasi akses dikawal oleh `src/lib/chat-membership.server.ts`.
- **Tiket Bantuan (*Helpdesk*)**: Rute `src/app/(lms)/(dashboard)/siswa/helpdesk/page.tsx`, `mentor/helpdesk/`, dan `admin/helpdesk/` mengelola pembuatan dan penanganan tiket keluhan teknis pada tabel `helpdesk_tickets`.

---

## 15. Subsistem Utilitas: Akun Recovery, Impor/Ekspor, Notifikasi, Cron, & i18n

1. **Pemulihan Akun & Kata Sandi**:
   - `src/lib/password-recovery.server.ts` mengelola alur permintaan pemulihan kata sandi (`requestPasswordRecovery`) dan pembaruan kata sandi (`completePasswordRecovery`). Antarmuka tersedia pada `src/app/(auth)/forgot-password/` dan `update-password/`.
2. **Impor/Ekspor Massal**:
   - Modul `src/app/(lms)/(dashboard)/admin/students/import/page.tsx` dan `admin/users/page.tsx` memanfaatkan `papaparse` dan `xlsx` untuk pendaftaran akun dan enrollment massal melalui spreadsheet.
3. **Notifikasi In-App**:
   - Tersimpan pada tabel `in_app_notifications` dan dikelola melalui `src/app/actions/notification-actions.ts`.
4. **Tugas Terjadwal Pengingat Kelas (*Cron Job*)**:
   - Route Handler `src/app/api/cron/daily-class-reminder/route.ts` memanggil helper `src/lib/class-reminders.server.ts` untuk memeriksa sesi harian dan mengirim email pengingat melalui `nodemailer` dengan logging ke `class_reminder_logs`.
5. **Multi-Bahasa (i18n)**:
   - Dikelola oleh pustaka `next-intl` dengan kamus terjemahan pada `src/messages/id.json` dan `src/messages/en.json`.

---

## 16. Model Data Relasional & Skema Basis Data

Berikut diagram relasi entitas inti sistem:

```text
       ┌────────────────────────┐              ┌────────────────────────┐
       │   marketing_programs   │              │        programs        │
       │────────────────────────│              │────────────────────────│
       │ id (PK)                │              │ id (PK)                │
       │ slug (UQ)              │───(lms_id)──>│ title                  │
       │ name                   │              │ description            │
       │ is_active              │              └───────────┬────────────┘
       └───────────┬────────────┘                          │
                   │                                       │ (program_id)
                   │                                       ▼
                   │                           ┌────────────────────────┐
                   │                           │        batches         │
                   │                           │────────────────────────│
                   │                           │ id (PK)                │
                   │                           │ program_id (FK)        │
                   │                           │ name, status           │
                   │                           │ certificate_template   │
                   │                           └───────────┬────────────┘
                   │                                       │
                   ▼ (program_id)                          │ (batch_id)
       ┌────────────────────────┐                          ▼
       │    checkout_orders     │              ┌────────────────────────┐
       │────────────────────────│              │        sessions        │
       │ id (PK)                │              │────────────────────────│
       │ user_id (FK -> users)  │              │ id (PK)                │
       │ tier_type              │              │ batch_id (FK)          │
       │ amount, status         │              │ order_number           │
       │ payment_method         │              │ session_type           │
       └───────────┬────────────┘              │ meeting_link           │
                   │                           └───────────┬────────────┘
                   │                                       │
                   │ (order_id)                ┌───────────┴────────────┐
                   ▼                           │                        │
       ┌────────────────────────┐              ▼ (session_id)           ▼ (session_id)
       │    payment_invoices    │     ┌─────────────────┐      ┌─────────────────┐
       │ (Application Contract) │     │    materials    │      │      tasks      │
       │────────────────────────│     │─────────────────│      │─────────────────│
       │ id (PK)                │     │ id (PK)         │      │ id (PK)         │
       │ order_id (FK)          │     │ session_id (FK) │      │ session_id (FK) │
       │ merchant_order_id (UQ) │     │ content_type    │      │ is_final_project│
       │ scope_hash, amount     │     │ content_url     │      │ due_date        │
       └────────────────────────┘     └─────────────────┘      └─────────────────┘
                                                                        │
                   ┌────────────────────────────────────────────────────┘
                   │ (user_id & batch_id / session_id)
                   ▼
       ┌────────────────────────┐              ┌────────────────────────┐
       │      enrollments       │              │      attendances       │
       │────────────────────────│              │────────────────────────│
       │ id (PK)                │              │ id (PK)                │
       │ user_id (FK -> users)  │              │ session_id (FK)        │
       │ batch_id (FK)          │              │ user_id (FK -> users)  │
       │ status, tier           │              │ status                 │
       │ final_grade            │              └────────────────────────┘
       │ attendance_percentage  │                          ▲
       └───────────┬────────────┘                          │
                   │                                       │
                   ▼ (user_id)                             │
       ┌────────────────────────┐                          │
       │         users          │──────────────────────────┘
       │────────────────────────│
       │ id (PK) [auth.users]   │<─────────────┌────────────────────────┐
       │ email, full_name       │              │      video_access      │
       │ role (user_role enum)  │ (user_id)    │────────────────────────│
       │ portfolio_status       │              │ id (PK)                │
       └────────────────────────┘              │ user_id (FK -> users)  │
                                               │ program_id, tier       │
                                               │ is_active              │
                                               └────────────────────────┘
```

---

## 17. Tabel Komprehensif Modul Sistem

| No | Modul / Fitur | Aktor Utama | Input Data | Proses Bisnis Utama | Output Sistem | Relasi Data Terkait | File Path & Simbol Kunci | Status Implementasi & Catatan Kode |
|:---:|---|---|---|---|---|---|---|---|
| 1 | **Katalog Program Pemasaran** | Pengunjung, Pembeli | Filter program, klik slug | Kueri program aktif dan kartu tier harga | Tampilan kurikulum, kartu tier, CTA beli | `marketing_programs`, `marketing_program_tiers` | `src/app/[locale]/(marketing)/page.tsx`, `programs/page.tsx` | Implementasi terlihat pada kode; belum diuji runtime dalam sesi ini. |
| 2 | **Pendaftaran Akun Pembeli** | Pengunjung | Nama, email, password, telepon | Registrasi akun via Supabase Auth | Akun pembeli terbuat, sesi cookie aktif | `auth.users`, `public.users` | `src/app/[locale]/(marketing)/pembeli/register/page.tsx` | Implementasi terlihat pada kode; belum diuji runtime dalam sesi ini. |
| 3 | **Checkout Transaksi Kasir** | Pembeli | Pilihan program, tier, metode bayar | Pembuatan baris pesanan pending di basis data | ID pesanan kasir, instruksi transfer | `checkout_orders` | `src/app/[locale]/(marketing)/checkout/page.tsx` | Implementasi terlihat pada kode; belum diuji runtime dalam sesi ini. |
| 4 | **Unggah Bukti Bayar Manual** | Pembeli | Berkas gambar struk transfer bank | Unggah berkas ke storage bucket `payment-proofs` | Tautan bukti bayar tersimpan di pesanan | `checkout_orders.payment_proof_url` | `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` (`uploadPaymentProof`) | Implementasi terlihat pada kode; bergantung konfigurasi storage bucket. |
| 5 | **Verifikasi Pesanan Kasir** | Admin | Aksi setujui pesanan kasir | Eksekusi RPC `confirm_checkout_order` | Pesanan `paid`, akses kelas & video terbit | `checkout_orders`, `enrollments`, `video_access` | `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` (`confirmCheckoutOrder`) | Implementasi terlihat pada kode; memanggil RPC basis data. |
| 6 | **Webhook Receiver Duitku** | Payment Gateway | HTTP POST callback payload | Verifikasi signature HMAC-SHA256 & kueri status API gateway | Respons HTTP 200 plain text "OK" | `payment_invoices`, `checkout_orders` | `src/app/api/webhooks/duitku/route.ts` (`handleDuitkuWebhook`) | Implementasi dan berkas uji offline tersedia; pengujian belum dijalankan dalam sesi ini. |
| 7 | **Fulfillment Engine Duitku** | Sistem Backend | Data invoice tervalidasi & provider reference | Eksekusi RPC atomik `settle_duitku_invoice_v1` | Tanda terima mutasi hak belajar | `payment_invoices`, `enrollments`, `video_access` | `src/lib/payments/duitku-fulfillment.server.ts` (`fulfillDuitkuOrder`) | Kontrak level kode TypeScript; status fungsi RPC di basis data aktif tidak diketahui. |
| 8 | **Manajemen Pesanan Admin** | Admin | Status tolak/batal, catatan admin | Otorisasi admin & revokasi hak belajar | Pesanan dibatalkan, akses dicabut | `checkout_orders`, `enrollments`, `video_access` | `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` (`updateOrderStatus`) | Implementasi terlihat pada kode; memvalidasi `verifyMarketingAdmin` dan menolak update langsung ke `paid`. |
| 9 | **Manajemen Batch & Kurikulum** | Admin | Form nama batch, tanggal, template sertifikat | Tambah/ubah kurikulum dan jadwal kelas | Entitas batch terdaftar | `programs`, `batches`, `batch_mentors` | `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx`, `batches/create/page.tsx` | Implementasi terlihat pada kode; CRUD operasional admin. |
| 10 | **Presensi Mandiri Siswa** | Siswa | Klik tombol hadir pada sesi aktif | Penyisipan baris kehadiran ke tabel `attendances` | Status hadir tercatat untuk sesi online | `attendances`, `sessions` | `src/app/(lms)/(dashboard)/siswa/courses/page.tsx` | Implementasi terlihat pada kode; mencatat kehadiran saat sesi berlangsung. |
| 11 | **Pengawasan Presensi Mentor** | Mentor | Toggle status presensi per siswa | Tambah, ubah, atau hapus baris `attendances` | Kehadiran siswa terkonfirmasi oleh instruktur | `attendances`, `batches`, `users` | `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx` | Implementasi terlihat pada kode; mentor memiliki kontrol override kehadiran. |
| 12 | **Rekapitulasi Presensi Admin** | Admin | Pemilihan batch kelas | Query nilai agregat kehadiran dari enrollments | Laporan persentase kehadiran siswa | `attendances`, `enrollments` | `src/app/(lms)/(dashboard)/admin/reports/attendance/page.tsx`, `reports/page.tsx` | Implementasi terlihat pada kode; membaca `enrollments.attendance_percentage`. |
| 13 | **Penampil Materi Belajar** | Siswa | Klik materi pertemuan | Kueri materi dari tabel `materials` | Tampilan konten materi | `materials`, `sessions` | `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx` | Implementasi terlihat pada kode; penanda selesai saat ini baru state lokal `setIsCompleted(true)`. |
| 14 | **Pengumpulan Tugas Siswa** | Siswa | File tugas / tautan repositori | Penyisipan baris ke `task_submissions` | Catatan tugas terkumpul menunggu nilai | `tasks`, `task_submissions` | `src/app/(lms)/(dashboard)/siswa/assignments/page.tsx` | Implementasi terlihat pada kode; validasi batas waktu tugas aktif di form. |
| 15 | **Evaluasi Tugas oleh Mentor** | Mentor | Nilai angka (0-100) dan umpan balik teks | Pembaruan nilai tugas pada `task_submissions` | Nilai dan catatan umpan balik tersimpan | `tasks`, `task_submissions` | `src/app/(lms)/(dashboard)/mentor/assignments/page.tsx` | Implementasi terlihat pada kode; terikat hak penugasan batch mentor. |
| 16 | **Evaluasi Proyek Akhir** | Mentor | Nilai proyek akhir siswa | Penilaian pada tugas berlabel `is_final_project` | Nilai proyek akhir tersimpan | `tasks`, `task_submissions` | `src/app/(lms)/(dashboard)/mentor/projects/page.tsx` | Implementasi terlihat pada kode; difilter berbasis `tasks.is_final_project = true`. |
| 17 | **Kuis Reguler Siswa** | Siswa | Jawaban kuis per soal | Kueri soal lengkap; evaluasi skor di browser | Skor tersimpan di `quiz_attempts` | `quiz_questions`, `quiz_attempts` | `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx` | Implementasi terlihat pada kode; kunci jawaban diekspos ke klien dan nilai dihitung di browser. |
| 18 | **Kuis Sertifikasi BNSP** | Siswa | Jawaban kuis BNSP | Evaluasi jawaban di server; kunci tersembunyi | Skor tersimpan di `quiz_attempts` & `bnsp_progress` | `quiz_questions`, `quiz_attempts`, `bnsp_progress` | `src/app/(lms)/(dashboard)/siswa/quiz/bnsp-actions.ts` (`getBnspQuizQuestions`, `submitBnspQuiz`) | Implementasi terlihat pada kode; kunci jawaban tidak dikirim ke klien, evaluasi di server. |
| 19 | **Showcase Portofolio Siswa** | Siswa, Publik | Deskripsi proyek, tangkapan layar | Pengaturan consent siswa & moderasi admin | Halaman portofolio dapat diakses publik | `portfolios`, `users.portfolio_status`, `consents` | `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx`, `src/lib/public-portfolio.server.ts` | Implementasi terlihat pada kode; terlindungi helper moderasi dan consent. |
| 20 | **Penerbitan Sertifikat** | Admin | Seleksi siswa lulus, nomor sertifikat | Render PDF dengan `jspdf` & simpan nomor seri | Baris sertifikat aktif & PDF siap unduh | `certificates`, `batches` | `src/app/(lms)/(dashboard)/admin/certificates/page.tsx` | Implementasi terlihat pada kode; generator PDF sisi klien. |
| 21 | **Verifikasi Publik Sertifikat** | Publik / Tamu | Input kode sertifikat di URL | Validasi fail-closed ke tabel basis data | Status Valid (hijau) atau Dicabut (merah) | `certificates`, `users`, `programs` | `src/app/verify/[certId]/page.tsx` (`getPublicCertificate`) | Implementasi terlihat pada kode; pola fail-closed tanpa fallback mock palsu. |
| 22 | **Percakapan Kelas Realtime** | Mentor, Siswa | Teks pesan percakapan | Siaran realtime melalui Supabase Channel | Pesan muncul instan pada jendela obrolan | `chat_messages`, `chat_rooms` | `src/app/(lms)/(dashboard)/siswa/messages/page.tsx`, `src/lib/chat-membership.server.ts` | Implementasi terlihat pada kode; bergantung pada Supabase Realtime service. |
| 23 | **Pengingat Kelas Terjadwal (Cron)** | Sistem Otomatis | Trigger berkala jadwal sesi harian | Kueri sesi harian & kirim email via SMTP | Log pengiriman email tersimpan | `sessions`, `class_reminder_logs` | `src/app/api/cron/daily-class-reminder/route.ts` (`class-reminders.server.ts`) | Implementasi terlihat pada kode; membutuhkan konfigurasi SMTP `nodemailer`. |

---

## 18. Kesenjangan Spesifikasi Historis (PRD v1.5 pada File v1_4) vs Realitas Kode

Penelaahan berkas `PRD_E17_Course_v1_4.md` (yang secara internal bertuliskan **Versi Dokumen: 1.5**) mengungkapkan perbedaan dengan implementasi kode saat ini:

1. **Pembayaran & Gerbang Pembayaran (*Payment Gateway*)**:
   - *PRD Dokumen v1.5*: Bagian 2.5 menyatakan "Pembayaran/payment gateway untuk pendaftaran bootcamp berbayar" berada di luar ruang lingkup (*out-of-scope*) untuk fase awal.
   - *Realitas Kode Saat Ini*: Repositori memuat implementasi adapter Duitku lengkap (`src/lib/payments/duitku.server.ts`), webhook receiver (`src/app/api/webhooks/duitku/route.ts`), serta mesin pemenuhan pesanan (`duitku-fulfillment.server.ts`).
2. **Internasionalisasi Multi-Bahasa**:
   - *PRD Dokumen v1.5*: Dinyatakan berfokus pada bahasa Indonesia.
   - *Realitas Kode Saat Ini*: Telah terpasang pustaka `next-intl` dengan routing `[locale]` untuk bahasa Indonesia dan Inggris.
3. **Pembelian Modul Mandiri (*Modular Course Commerce*)**:
   - *PRD Dokumen v1.5*: Belum mencakup pembelian per modul pelajaran.
   - *Realitas Kode Saat Ini*: Terdapat fondasi untuk pembelian modul mandiri terpisah (`course_modules`, `module_access_grants`).

---

## 19. Inventaris Temuan Teknis & Batasan Saat Ini

1. **Status Basis Data Aktif**:
   - Status keberadaan tabel-tabel baru (`payment_invoices`, `course_modules`, `course_module_lessons`, `module_access_grants`, `notification_outbox`) pada basis data aktif saat ini **TIDAK DIKETAHUI** karena sesi ini tidak melakukan koneksi langsung ke server basis data.
   - Daftar kolom dan diagram dalam dossier ini adalah peta konseptual berdasarkan artefak repositori, bukan kamus data final atau bukti constraint yang sedang aktif. Cocokkan kembali dengan katalog database berizin sebelum digunakan sebagai ERD implementasi final.
   - Fungsi RPC `settle_duitku_invoice_v1` berstatus kontrak tingkat kode aplikasi TypeScript dan pengujian unit offline; status instalasi fungsi di basis data aktif tidak diketahui.
2. **Penilaian Kuis Reguler di Sisi Klien**:
   - Kuis reguler (`src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx`) mengekspos `correct_answer` ke klien dan menghitung nilai di browser. Sangat disarankan untuk merefaktor modul ini mengikuti arsitektur kuis BNSP (`bnsp-actions.ts`) yang mengevaluasi jawaban secara tertutup di server.
3. **Penyimpanan Progres Belajar Belum Persisten**:
   - Penampil materi mandiri (`src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx`) belum mengeksekusi mutasi baris penyelesaian materi ke basis data saat tombol "Tandai Selesai" diklik (hanya mengubah state React lokal).
4. **Rekapitulasi Nilai Siswa**:
   - Halaman rekapitulasi nilai admin (`src/app/(lms)/(dashboard)/admin/grades/page.tsx`) membaca `final_grade` dari tabel `enrollments`, namun kolom komponen rincian kuis, tugas, dan proyek mandiri masih diisi angka default 0.

---

## 20. Panduan Eksplorasi Aman bagi AI Lanjutan

Bagi asisten kecerdasan buatan (*AI Agent*) atau pengembang yang melanjutkan pengembangan repositori ini:

1. **Patuhi Batasan Modifikasi**:
   - Jangan menyunting berkas kode di luar lingkup tugas yang didelegasikan.
   - Jangan menjalankan perintah migrasi basis data langsung (`db push` / `migrate`) tanpa persetujuan eksplisit.
2. **Hormati Integritas Data**:
   - Dilarang membaca berkas konfigurasi rahasia (`.env`, `.env.local`) atau mencetak kredensial ke dalam laporan dokumentasi.
3. **Konsistensi Pelaporan Bukti**:
   - Jangan menganggap keberadaan naskah SQL draft sebagai bukti bahwa tabel telah eksis di basis data langsung.
   - Jangan mengarang hasil survei usabilitas, metrik kecepatan, atau tingkat kelulusan yang tidak memiliki catatan log aktual.

---

## 21. Arsitektur Usulan: Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami (Rencana Tambahan)

> **PENANDA STATUS**: Bagian ini merinci spesifikasi rekayasa untuk **fitur usulan penelitian Tugas Akhir D4**. Fitur-fitur di bawah ini **BELUM DIIMPLEMENTASIKAN PADA BASIS KODE E17 COURSE**. Dokumentasi ini disusun sebagai panduan teknis implementasi masa depan dan penegasan batas pengamanan (*security & integrity guardrails*). Detail lengkap tersimpan pada `docs/proposal-ta-d4/FOKUS_ASISTEN_PELAPORAN.md`.

### 21.1 Ruang Lingkup Fitur Usulan
Asisten dirancang untuk menyediakan dua kapabilitas utama:
1. **Pelaporan Transaksi Pemasaran Terstruktur (*Read-Only Transaction Analytics*)**:
   - Memproses pertanyaan berbahasa alami terkait transaksi pemasaran kursus (misal: agregat pembayaran, jumlah pembelian per paket, tren periode).
   - Menghasilkan jawaban yang disertai metadata keterlacakan (*traceability payload*).
   - Akses dibatasi secara ketat hanya untuk pengguna dengan wewenang `admin` atau peran pemasaran berizin.
2. **Panduan Operasional Aplikasi (*Application Usage Guidance*)**:
   - Menjawab pertanyaan panduan cara menggunakan fitur LMS/marketing bagi admin dan mentor (misal: cara menyaring data lama, cara memverifikasi sertifikat).
   - Berbasis *Retrieval-Augmented Generation* (RAG) menggunakan korpus dokumen panduan resmi berversi.
   - Hak akses mentor terhadap panduan penggunaan sistem **TIDAK MEMBERIKAN HAK AKSES ke data keuangan transaksi**.

### 21.2 Penyelarasan Kosa Kata Bisnis vs Taksonomi Kode
- **Kosa Kata Bisnis Pengguna**: Pengguna secara intuitif menyebut paket kursus sebagai *Paket 1 / Junior*, *Paket 2 / Senior*, dan *Paket 3 / Expert*.
- **Fakta Taksonomi Kodebase Eksisting (`src/lib/access-tier.ts`)**: Taksonomi yang terverifikasi pada `src/lib/access-tier.ts` hanya mendefinisikan 4 tier: `'junior'`, `'expert'`, `'complete'`, dan `'bootcamp'`. Berkas tersebut tidak mendefinisikan tier bernama `'senior'`.
- **Batasan Rekayasa**:
  - Dilarang keras melakukan pemetaan otomatis tanpa validasi (misal: otomatis menganggap "Junior" identik dengan `'junior'`, "Senior" identik dengan `'expert'`, atau "Paket 3" identik dengan `'expert'` atau `'complete'`).
  - Asisten wajib menggunakan kamus alias bisnis terkurasi yang memetakan kosa kata pengguna ke ID program pemasaran kanonikal (`marketing_programs`) atau tier kanonikal yang telah diverifikasi bersama pengelola kursus.
  - Jika terjadi ambiguitas pemetaan nama paket, asisten wajib meminta konfirmasi kepada pengguna.

### 21.3 Definisi Bisnis & Aturan Disambiguasi Data
1. **Definisi "Pemasukan"**:
   - Dibatasi secara eksplisit pada **total nominal pembayaran berstatus lunas yang tercatat di dalam basis data aplikasi** (contoh indikator filter status: pesanan `paid` atau invoice `PAID`, berstatus draf usulan definisi yang wajib diverifikasi terhadap kontrak skema per alur transaksi).
   - Bukan laba bersih (*net income/profit*), bukan laporan keuangan akuntansi formal, dan bukan bukti mutasi perbankan. Pengguna mengonfirmasi bahwa data yang diolah hanya data aplikasi, dan laba bersih dihitung secara terpisah oleh admin di luar sistem. Asisten tidak memerlukan integrasi API mutasi bank.
2. **Kolom Tanggal Otoritatif**:
   - Perhitungan periode transaksi (seperti "bulan ini") diusulkan menggunakan kolom stempel waktu pelunasan (contoh kandidat kolom pelunasan pada pesanan/invoice), bukan tanggal pembuatan pesanan tertunda (`created_at`). Penamaan dan ketersediaan kolom wajib diverifikasi pada skema riil.
   - Jika kolom stempel waktu pelunasan terverifikasi atau riwayat transaksi tidak tersedia pada data, sistem **WAJIB melaporkan status tidak tersedia atau `needs_review`**. Sistem **DILARANG KERAS diam-diam menggantinya dengan `created_at` atau `updated_at`**, dan **DILARANG mengembalikan angka 0** saat timestamp hilang.
   - Kandidat zona waktu operasional (diusulkan Asia/Jakarta / WIB / UTC+7) berstatus usulan operasional penelitian, bukan fakta universal yang diasumsikan.
3. **Ambiguitas Kata "Masuk"**:
   - Frasa *"berapa banyak yang masuk paket 3?"* mengandung ambiguitas antara: (a) jumlah pesanan/transaksi pembelian, vs (b) jumlah peserta unik dengan hak akses aktif di kelas (`enrollments` / `video_access`).
   - Asisten wajib mendeteksi ambiguitas ini dan meminta klarifikasi atau menyajikan kedua metrik secara terpisah dan berlabel tegas.
4. **Deduplikasi & Penanganan Status Khusus**:
   - Sumber kanonikal per alur pembayaran (misal: transfer manual vs gerbang Duitku) wajib diverifikasi dan dihubungkan dengan relasi deduplikasi; sistem tidak boleh memaksakan `checkout_orders` sebagai satu-satunya sumber tanpa analisis kontrak data.
   - Status non-lunas (`pending`, `rejected`, `expired`), pembatalan, retur (*refund*), dan data dengan stempel waktu kosong ditangani secara eksplisit tanpa mengasumsikan keberadaan kolom fiktif.
   - Nilai 0 / Rp0 hanya boleh dikembalikan jika data kosong terbukti secara sah dan terotorisasi (*genuine authorized empty data*). Kegagalan sistem, alias tak dikenal, atau data hilang tidak boleh dikembalikan sebagai 0.

### 21.4 Prinsip Arsitektur & Lapisan Keamanan (*Guardrails*)
1. **Dilarang Text-to-SQL Bebas (*No Arbitrary Text-to-SQL*)**: Sistem tidak menerjemahkan teks pengguna menjadi kueri SQL bebas secara langsung ke basis data. Tidak ada kredensial basis data yang diekspos ke model bahasa.
2. **Ekstraksi Parameter Berstruktur**: LLM hanya digunakan untuk mengekstrak intent dan parameter ke dalam format skema data berstruktur (Zod Schema). Validasi skema memastikan kepatuhan tipe data, namun **tidak membuat pemahaman semantik model otomatis deterministik atau bebas halusinasi**. Interpretasi model bersifat probabilistik dan wajib dievaluasi secara independen.
3. **Fungsi Terdaftar Sisi Server (*Allowlisted Read-Only Server Functions*)**: Eksekusi kueri dibatasi pada sekumpulan fungsi pelaporan *read-only* yang terdaftar secara statis di server aplikasi. Pendekatan ini memitigasi injeksi SQL dan kebocoran data, namun **bukan jaminan keamanan mutlak tanpa pengujian terarah**.
4. **Otorisasi Server Sebelum Eksekusi (*Server-Side Authorization*)**: Validasi sesi dan peran pengguna (`verifyMarketingAdmin`) dieksekusi di server sebelum parameter diteruskan ke fungsi basis data. Server Actions tidak otomatis aman hanya karena berjalan di server; otorisasi sesi wajib diperiksa secara eksplisit. Model bahasa bukan mesin otorisasi.
5. **Agregasi SQL Deterministik**: Penjumlahan dan penghitungan volume dieksekusi langsung oleh mesin PostgreSQL (`SUM`, `COUNT DISTINCT`). Model bahasa bukan kalkulator aritmatika.
6. **Payload Keterlacakan Data (*Data Traceability Payload*)**: Setiap jawaban analitik mengembalikan objek metadata: definisi metrik, filter status yang aktif, rentang tanggal, zona waktu operasional, stempel waktu kueri, dan daftar ID referensi untuk *drill-down*.
7. **Minimalisasi Data**: Menampilkan data agregat secara default; menghindari pengembalian baris data mentah yang memuat identitas pribadi (*PII*) pembeli.
8. **RAG Panduan Terpisah dari Kalkulasi**: Mesin RAG (kandidat awal: BM25) hanya bertugas mencari cuplikan teks dokumentasi resmi untuk menjawab panduan alur kerja antarmuka; dilarang digunakan untuk menghitung data transaksi.
9. **Pertahanan Injeksi Prompt (*Prompt Injection Defense*)**: Instruksi sistem (*system prompt*) semata tidak memadai sebagai pertahanan tunggal. Pertahanan dibangun berlapis melalui arsitektur fungsi terdaftar, pembatasan ruang lingkup di sisi server, penanganan dokumen RAG sebagai data tidak tepercaya, ketiadaan kredensial SQL pada model, serta penolakan aman (*fail-closed*) terhadap manipulasi masukan.
10. **Tata Kelola Privasi Data AI**: Perlindungan data pribadi dan transaksi sensitif mewajibkan **minimalisasi data, persetujuan tata kelola penyedia/tujuan/retensi data (*approved provider, purpose, and retention governance*), serta enkripsi/proteksi transmisi data**. Penggunaan model lokal (*self-hosted*) tidak otomatis memberikan isolasi penuh tanpa tata kelola operasional logging dan manajemen memori peladen. Pilihan penyedia model serta alokasi biaya token berstatus belum diputuskan (*unresolved*). Pencatatan log interaksi diminimalkan (*minimized logging*) dan informasi sensitif disamarkan (*redacted*).
