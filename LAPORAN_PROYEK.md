# LAPORAN ANALISIS, ARSITEKTUR, DAN PENGUJIAN: WEBSITE LMS DAN WEB MARKETING

**LAPORAN PENGEMBANGAN & ANALISIS WEBSITE LMS DAN WEB MARKETING**

## 1. HALAMAN SAMPUL

| Identitas | Keterangan |
| --- | --- |
| Nama Penyusun | Akmal kurniawan |
| NIM / ID | 2309007a |
| Peran / Jabatan | maggang |
| Institusi / Organisasi | universitas harkat negero |
| Tanggal Penyusunan | 30 Oktober 2026 |
| Objek Analisis | Repositori aplikasi E17 Course: LMS dan Web Marketing |
| Metode | Inspeksi statis kode, konfigurasi, SQL, artefak audit, dan gambar historis |

### 1.1 Status bukti dan batas laporan

Laporan ini menyajikan keadaan **berkas lokal yang diperiksa**, bukan pernyataan bahwa seluruh fitur telah lulus pengujian produksi. Seluruh kode aplikasi dan pekerjaan pengguna yang sudah ada dipertahankan tanpa perubahan. Tidak dilakukan migrasi, perubahan basis data, deployment, pengiriman email, maupun eksekusi skrip audit yang menghubungi layanan Supabase.

Pada inspeksi awal, `hasil_uji.json` dan folder `gambar/` tidak ditemukan. Dua bukti pengganti yang tersedia adalah `audit_results.json` dan `audit_marketing_live_report.json`. Keduanya digunakan dengan nama dan konteks aslinya; tidak dibuat file hasil pengujian fiktif. Delapan screenshot asli dipulihkan dari `Laporan Web LMS V1.docx` ke folder `gambar/` baru. Tanggal 15 September 2026 tampak pada tangkapan layar sumber. Gambar tersebut merupakan dokumentasi historis, sedangkan 12 entri antarmuka lainnya hanya dapat dijelaskan berdasarkan kode. Dengan demikian, **persyaratan 20 screenshot aktual belum dapat dipenuhi dari bukti yang tersedia**.

Analisis membedakan tiga tingkat bukti: implementasi yang terlihat pada kode, keadaan historis yang tercatat dalam audit/gambar, dan rekomendasi yang belum diimplementasikan. Angka pengunjung, tingkat konversi, performa, maupun kelulusan tidak ditambahkan apabila sumbernya tidak mencatat pengukuran tersebut.

### 1.2 Ringkasan eksekutif

E17 Course menggabungkan portal promosi dan pembelian program dengan kegiatan pembelajaran berbasis peran. Satu aplikasi Next.js menangani rute publik, akun pembeli, dashboard administrator, mentor, dan siswa. Supabase digunakan untuk autentikasi, akses PostgreSQL melalui SDK/API, penyimpanan berkas, dan komunikasi realtime.

Kekuatan utama yang terlihat adalah pemisahan komponen antarmuka dan fungsi server, matriks kapabilitas berdasarkan tier, pemetaan program marketing ke program LMS, serta verifikasi hasil konfirmasi pesanan yang tidak langsung menganggap respons RPC sebagai keberhasilan bisnis. Batas pentingnya adalah penilaian kuis reguler di browser, penyelesaian materi yang belum dipersistenkan pada viewer yang diperiksa, perbedaan kebijakan peran di sejumlah lapisan, dan pelacak halaman yang dipasang pada root layout.

Audit historis mencatat 191 lokasi interaksi basis data pada 54 jalur berkas, 12 pemeriksaan tabel berstatus `OK`, lima hasil pemeriksaan RPC, delapan nama bucket, lima peringatan, serta daftar `criticalIssues` kosong. Angka tersebut bukan 191 atau 12 pengujian fungsional yang lulus. Tidak tersedia durasi eksekusi maupun benchmark kecepatan dalam kedua JSON tersebut.

### 1.3 Daftar isi

1. Halaman Sampul
2. Pendahuluan dan Sasaran Sistem
3. Analisis Teknologi
4. Analisis Fitur Sistem
5. Arsitektur dan Alur Sistem
6. Analisis Kode
7. Dokumentasi Antarmuka
8. Hasil Pengujian Lokal dan Analisis Artefak Audit
9. Evaluasi dan Rekomendasi

Lampiran A memuat seluruh 191 entri inventaris audit statis. Lampiran B memuat seluruh atribut audit marketing, termasuk nilai kosong, dengan penyamaran nomor rekening dan kontak.

## 2. PENDAHULUAN DAN SASARAN SISTEM

### 2.1 Latar belakang integrasi

Website marketing dan LMS melayani tahap berbeda dalam satu perjalanan pelanggan. Marketing memperkenalkan program, silabus, harga, dan ajakan bertindak kepada pengunjung. LMS mengelola pemenuhan layanan setelah peserta memperoleh hak belajar, melalui batch, sesi, materi, evaluasi, komunikasi, dan sertifikat. Pemisahan tugas ini terlihat pada `src/app/[locale]/(marketing)/` dan `src/app/(lms)/(dashboard)/`, tetapi keduanya tetap berada dalam satu codebase serta menggunakan layanan data yang sama.

Integrasi tidak sekadar menyediakan tombol masuk ke LMS. Data program publik perlu dipetakan melalui `marketing_programs.lms_program_id`, pesanan perlu terikat pada pembeli, tier perlu diterjemahkan menjadi akses video atau enrollment kelas, dan administrator perlu memverifikasi bukti pembayaran. Ketidakselarasan di salah satu tahap dapat menimbulkan pesanan terbayar tanpa hak yang sesuai, hak yang terlalu luas, atau laporan operasional yang tidak konsisten. Karena itu, laporan ini memeriksa hubungan antarmodul, bukan hanya daftar halaman.

### 2.2 Pengguna sasaran dan kebutuhan

**Siswa** menggunakan dashboard, daftar kelas, materi, tugas, kuis, chat, helpdesk, sertifikat, dan portofolio. Kebutuhan utamanya adalah akses yang tepat terhadap program yang diikuti, kejelasan jadwal dan tenggat, serta hasil evaluasi yang dapat dipercaya. Akun dengan akses video saja tidak boleh dianggap setara dengan peserta kelas penuh.

**Mentor atau instruktur** mengelola pembelajaran pada batch yang menjadi tanggung jawabnya, memeriksa pengumpulan tugas/proyek, memberi nilai dan umpan balik, serta berkomunikasi dengan siswa. Batas akses mentor harus mengikuti penugasan batch dan bukan hanya label peran secara global.

**Administrator** menangani program, batch, siswa, pengguna, penugasan mentor, impor data, nilai, sertifikat, audit, pengaturan, dan operasi marketing. Perannya juga mencakup persetujuan pembayaran serta pemberian/pencabutan hak. Karena operasi tersebut sensitif, validasi server dan kebijakan basis data lebih menentukan daripada sekadar menyembunyikan tombol.

**Pengunjung dan calon pelanggan** memerlukan katalog yang mudah dipahami, kurikulum dan manfaat paket yang jelas, serta CTA konsultasi atau pembelian. Setelah autentikasi, pembeli dapat membuat pesanan, mengikuti instruksi pembayaran, mengunggah bukti, dan memeriksa kelas yang dimiliki. Endpoint verifikasi sertifikat dan portofolio publik memperluas manfaat bagi pihak yang tidak login.

### 2.3 Sasaran bisnis dan indikator keberhasilan

Indikator berikut merupakan **usulan evaluasi**, bukan target resmi PRD atau hasil pengukuran proyek. Nilai target perlu ditentukan organisasi setelah baseline yang sah tersedia.

| Kelompok / platform | Sasaran | KPI yang disarankan | Bukti aktual dan batas interpretasi |
| --- | --- | --- | --- |
| Siswa / LMS | Menuntaskan pembelajaran yang relevan | Rasio penyelesaian materi, tugas tepat waktu, kelulusan, retensi | Tabel progres/evaluasi tersedia dalam SQL; viewer materi yang diperiksa baru memperbarui state lokal. Belum ada persentase penyelesaian terukur. |
| Mentor / LMS | Memberikan evaluasi dan dukungan tepat waktu | Waktu tunggu penilaian, jumlah tugas belum dinilai, waktu respons bantuan | Halaman assignments, projects, messages, dan helpdesk ada; SLA dan durasi aktual tidak tercatat pada dua JSON. |
| Admin / operasi | Menjaga konsistensi data dan akses | Rasio order terverifikasi dengan provisioning konsisten; kegagalan impor; rekonsiliasi sertifikat | Audit historis mencatat 59 enrollment dan 9 order; ini jumlah baris, bukan ukuran keberhasilan alur. |
| Pengunjung / marketing | Menemukan dan memahami penawaran | Sesi publik unik, klik CTA, pengisian lead, konversi checkout | 525 baris page view tercatat; root tracker juga dapat mencatat rute internal. Tidak ada data klik CTA atau rasio konversi. |
| Pembeli / marketing ke LMS | Mendapat hak sesuai pembayaran | Rasio checkout selesai, waktu verifikasi, keberhasilan aktivasi hak | Audit memuat contoh status order dan video_access yang perlu direkonsiliasi; belum ada uji transaksi baru. |

## 3. ANALISIS TEKNOLOGI

### 3.1 Framework, bahasa, dan basis data

Manifes `package.json` menyatakan aplikasi privat bernama `e17course-frontend` versi `0.1.0`. Aplikasi menggunakan **Next.js 16.3.3**, **React dan React DOM 19.2.8**, serta TypeScript. Versi terkunci dalam `package-lock.json` juga mencatat TypeScript **5.9.3**, Tailwind CSS **4.3.3**, Supabase JS **2.112.4**, Supabase SSR **0.12.5**, dan next-intl **4.14.9**. Rentang dependensi pada manifes berbeda fungsi dengan versi terkunci: rentang menentukan versi yang diperbolehkan, sedangkan lockfile merekam resolusi instalasi.

Database yang diacu kode adalah PostgreSQL melalui Supabase. `supabase/e17.sql` merupakan ekspor skema untuk konteks dan diawali peringatan bahwa urutan tabel serta constraint-nya bukan skrip yang siap dijalankan. Berkas tersebut memuat 46 deklarasi `CREATE TABLE public`, termasuk tabel cadangan `_bak_users_policies_20260930`; angka ini bukan bukti bahwa tepat 46 tabel bisnis sedang aktif pada deployment. Folder migrasi lokal memuat 39 berkas SQL, termasuk perubahan tier, keamanan, chat, sertifikat, dan consent portofolio. Versi server PostgreSQL produksi tidak dapat dipastikan hanya dari inspeksi ini.

### 3.2 Inventaris dependensi dan pemanfaatannya

| Dependensi runtime | Versi/rentang manifes | Peran / batas klaim |
| --- | --- | --- |
| @radix-ui/react-slot | ^1.3.3 | Komposisi komponen UI dengan Slot. |
| @react-oauth/google | ^0.13.5 | UI login Google yang terhubung dengan autentikasi Supabase. |
| @supabase/ssr | ^0.12.5 | Client browser/server serta sinkronisasi cookie sesi. |
| @supabase/supabase-js | ^2.112.4 | Query data, RPC, autentikasi, storage, dan realtime. |
| @types/qrcode | ^1.5.6 | Definisi tipe pendukung; keberadaan paket tidak membuktikan fitur runtime tersendiri. |
| @types/react-datepicker | ^6.2.0 | Definisi tipe pendukung; keberadaan paket tidak membuktikan fitur runtime tersendiri. |
| clsx | ^2.1.1 | Penyusunan class kondisional. |
| date-fns | ^4.4.0 | Pengolahan tanggal. |
| framer-motion | ^13.3.0 | Animasi/interaksi komponen marketing. |
| jspdf | ^4.2.1 | Pembuatan PDF sertifikat di kode UI admin. |
| lucide-react | ^1.53.0 | Ikon antarmuka. |
| next | 16.3.3 | App Router, rendering server/client, Server Actions, Route Handlers. |
| next-intl | ^4.14.9 | Routing locale id/en dan kamus pesan. |
| nodemailer | ^10.1.1 | Pustaka email yang tersedia; keberadaan dependensi bukan bukti pengiriman berhasil. |
| papaparse | ^5.7.0 | Pemrosesan CSV pada impor data. |
| qrcode | ^1.5.4 | Generator QR. |
| qrcode.react | ^4.2.0 | Komponen QR React; pemakaian harus ditelusuri per komponen. |
| react | 19.2.8 | Komponen, hooks, useActionState pada login, dan state UI. |
| react-datepicker | ^9.1.0 | Pemilih tanggal UI. |
| react-dom | 19.2.8 | Integrasi rendering React pada aplikasi web. |
| react-qr-code | ^2.2.0 | Alternatif komponen QR React yang terdaftar pada manifes. |
| recharts | ^3.10.1 | Visualisasi grafik dashboard. |
| sonner | ^2.0.8 | Notifikasi toast. |
| tailwind-merge | ^3.6.0 | Penggabungan utility class Tailwind. |
| tailwindcss-animate | ^1.0.7 | Utilitas animasi UI. |
| uuid | ^14.0.2 | Pembuatan UUID, termasuk ID sesi pelacakan. |
| xlsx | ^0.18.5 | Pembacaan/ekspor berkas Excel. |

| Dependensi pengembangan | Versi/rentang |
| --- | --- |
| @tailwindcss/postcss | ^4 |
| @types/jspdf | ^1.3.3 |
| @types/node | ^20 |
| @types/nodemailer | ^8.0.2 |
| @types/papaparse | ^5.5.2 |
| @types/react | ^19 |
| @types/react-dom | ^19 |
| @types/uuid | ^10.0.0 |
| eslint | ^9 |
| eslint-config-next | 16.3.3 |
| tailwindcss | ^4 |
| typescript | ^5 |

### 3.3 UI, state management, dan konfigurasi pendukung

Lapisan UI menggunakan Tailwind CSS, komponen internal pada `src/components/ui/`, ikon Lucide, dan toast Sonner. Dashboard serta marketing memiliki komponen tersendiri, sehingga perbedaan konteks visual tidak perlu diwujudkan sebagai dua aplikasi terpisah. `src/app/globals.css` menjadi titik pengaturan gaya global, sedangkan `next/font/google` memuat Plus Jakarta Sans, Archivo, dan JetBrains Mono pada root layout.

Tidak ada dependensi Redux atau Zustand pada manifes. Contoh yang diperiksa menggunakan `useState`, `useEffect`, `useRef`, properti server-ke-client, serta `useActionState` untuk form login. State UI seperti dialog, pilihan jawaban, dan menu mobile berada di komponen; data persisten berada di Supabase. Penting untuk tidak menyamakan perubahan state React dengan keberhasilan penyimpanan database.

`tsconfig.json` mengaktifkan `strict`, `noEmit`, resolusi modul `bundler`, serta alias `@/*` ke `./src/*`. `next.config.ts` membungkus konfigurasi dengan plugin next-intl pada `src/i18n/request.ts`. Routing locale menetapkan `id` dan `en`, default `id`, serta `localePrefix: 'as-needed'`, sehingga locale default tidak harus muncul sebagai `/id/` pada URL.

Skrip proyek yang tersedia adalah `dev` (`next dev --webpack`), `build` (`next build`), `start` (`next start`), dan `lint` (`eslint`). Tidak ada script bernama `test` pada manifes, meskipun direktori `tests/` berisi pengujian `.test.cjs` dan Python. Keberadaan pengujian tidak sama dengan hasil pengujian yang sudah dijalankan dalam tugas ini.

### 3.4 Analisis alasan teknis pemilihan

Secara analitis, Next.js sesuai untuk kebutuhan ini karena halaman marketing dapat mengambil data dan metadata di server, sementara formulir, dashboard, video, serta chat tetap interaktif di klien. Contoh aktual pemisahan tersebut adalah `admin/programs/page.tsx` yang mengambil data di server dan meneruskannya ke `ProgramsClient`. Potensi pengurangan JavaScript dan waterfall bergantung pada batas komponen yang dipilih; tidak diukur sebagai peningkatan FCP pada laporan ini.

Supabase mengurangi kebutuhan membuat layanan autentikasi, penyimpanan, dan API data secara terpisah. Konsekuensinya, akses browser langsung ke database API menuntut RLS dan pembatasan kolom yang benar. Service-role client hanya boleh digunakan setelah otorisasi server karena dapat melewati RLS. Tailwind dan komponen internal membantu konsistensi antarmuka, sedangkan TypeScript mempermudah pemeliharaan kontrak data; penggunaan `any` yang masih terlihat membatasi kekuatan pemeriksaan tipe tersebut.

Alasan-alasan di atas merupakan penilaian teknis penyusun terhadap kode yang ada, bukan kutipan keputusan tim pengembang. Panduan versi Next.js lokal tentang Server dan Client Components turut dibaca agar interpretasi batas server/client sesuai paket yang digunakan.

## 4. ANALISIS FITUR SISTEM

### 4.1 Fitur LMS yang ditemukan

**Autentikasi dan sesi.** Rute `/login`, `/forgot-password`, dan `/update-password` menyediakan login, permintaan reset, dan pembaruan sandi. Login password menggunakan Server Action `login` pada `src/app/(auth)/login/actions.ts`; halaman login juga memiliki Google OAuth. Pilihan “Ingat Saya” mengirim masa cookie delapan jam pada action tersebut, sementara middleware memiliki mekanisme idle 12 jam tersendiri. Kedua mekanisme berbeda dan tidak boleh dirangkum menjadi satu jaminan durasi sesi.

**Program, batch, dan kurikulum.** `admin/programs/` mengelola master program dan sesi standar; `admin/batches/` menangani pelaksanaan kelas, peserta, penugasan mentor, dan sesi. Tabel `program_sessions`, `program_materials`, dan tabel terkait merepresentasikan blueprint, sedangkan `sessions`, `materials`, `tasks`, dan `quizzes` merepresentasikan pembelajaran batch. Pemisahan ini memungkinkan kurikulum standar dan pelaksanaan kelas dibahas sebagai dua objek berbeda.

**Siswa, pengguna, dan impor data.** Halaman `admin/students/`, `admin/users/`, serta `admin/students/import/` mendukung manajemen akun dan enrollment. Pustaka CSV/Excel dan template pada `public/` digunakan untuk impor. Operasi pembuatan akun, pendaftaran, dan finalisasi job memiliki banyak tahap, sehingga kegagalan parsial dan konsistensi receipt merupakan risiko yang perlu diperiksa, bukan dianggap otomatis transaksional.

**Materi dan video.** Viewer `siswa/learn/[sessionId]/[materialId]/` mengambil data sesi dan materi, menampilkan YouTube/PDF melalui iframe, dan menyediakan tautan unduhan untuk tipe lain. Halaman `siswa/video/` serta komponen video marketing melayani katalog video dengan pemeriksaan akses. Viewer materi yang diperiksa tidak membuktikan adanya renderer Markdown atau daftar modul otomatis; tombol selesainya masih state lokal.

**Tugas, proyek, dan penilaian.** Rute assignments dan projects tersedia untuk siswa serta mentor. Siswa dapat mengirim solusi sesuai form, sedangkan mentor membaca submission dan memberi nilai/feedback. Skema memisahkan `task_submissions` dan `manual_grades`. Tidak ditemukan dasar untuk mengklaim unduhan seluruh submission sebagai ZIP hanya dari keberadaan tombol unduh berkas individual.

**Kuis reguler dan BNSP.** Kuis memiliki pertanyaan, pilihan jawaban, passing grade, dan batas percobaan. Jalur reguler memuat kunci jawaban ke state browser dan menghitung skor di klien; jalur BNSP memanggil `getBnspQuizQuestions` dan `submitBnspQuiz` pada `siswa/quiz/bnsp-actions.ts`. Helper `src/lib/bnsp.server.ts` menangani kelayakan/progres dan daftar batch, bukan lokasi implementasi kedua action ujian tersebut. Adanya fitur bertuliskan BNSP tidak membuktikan integrasi API resmi lembaga sertifikasi.

**Presensi, sertifikat, dan laporan.** Tabel `attendance_tokens` dan `attendances` mendukung mekanisme token serta rekam kehadiran. Dashboard admin menyediakan grades, reports, dan reports/attendance. Sertifikat terhubung melalui enrollment dan diverifikasi pada `/verify/[certId]`; ini bukan relasi FK langsung sertifikat-ke-user. Halaman admin menggunakan template, tanggal penerbitan, PDF/QR, dan status dokumen sesuai kode.

**Komunikasi, dukungan, dan portofolio.** Rute messages, helpdesk, broadcast, serta portfolio tersedia. Helper chat memisahkan akses ruang dan mutasi keanggotaan. Helper portofolio membedakan consent pemilik, moderasi admin, dan pembacaan publik. Implementasi ini menunjukkan perhatian pada isolasi akses, tetapi efektivitas kebijakan pada database aktif belum diuji dalam penugasan laporan.

### 4.2 Tier pembelian dan kapabilitas LMS

`src/lib/access-tier.ts` merupakan modul konfigurasi murni yang aman diimpor klien. Ia mendefinisikan empat tier internal, tetapi katalog marketing pada `supabase/e17.sql` membatasi `tier_type` pada `junior`, `expert`, dan `complete`. Karena itu, nama pemasaran “Pro Bootcamp (BNSP)” pada `complete` tidak boleh dicampur dengan nilai internal `bootcamp`.

| Tier internal | Label pada kode | Video | Kelas/live | BNSP | Catatan |
| --- | --- | --- | --- | --- | --- |
| junior | Self Paced | granted | hidden | hidden | Video-only; bukan tier enrollment kelas. |
| expert | Mentoring Plus | granted | granted | locked | Perlu batch pada konfirmasi order expert. |
| complete | Pro Bootcamp (BNSP) | granted | granted | granted | Tier pembelian marketing untuk kapabilitas BNSP. |
| bootcamp | Bootcamp (Kelas Penuh) | granted | granted | granted | Tier internal kelas penuh; bootcamp_full juga granted. |

Tier enrollment kanonikal adalah `expert`, `complete`, dan `bootcamp`. Nilai kosong/tidak dikenal tidak boleh menaikkan hak. Fungsi `getVideoTier` memetakan `complete` dan `bootcamp` ke akses video `expert`; jadi label pembelian, level video, dan tier enrollment adalah tiga representasi yang perlu dibedakan.

### 4.3 Web marketing, CTA, SEO, dan lead capture

Landing page pada `src/app/[locale]/(marketing)/page.tsx` mengambil program aktif dan sesi marketing, lalu meneruskan data ke komponen presentasi. Komponen hero, benefits, curriculum, pricing, FAQ, final CTA, dan WhatsApp menyediakan titik eksplorasi serta ajakan bertindak. Adanya CTA bukan bukti peningkatan konversi; tidak ada eksperimen A/B atau metrik klik pada JSON audit yang tersedia.

Katalog `/programs` dan detail `/program/[slug]` menampilkan program, tier, dan kurikulum. `generateMetadata` pada detail mengambil nama/deskripsi untuk judul dan deskripsi halaman, sementara root menyediakan metadata umum. Pemeriksaan sumber tidak menemukan implementasi khusus sitemap, robots, canonical, Open Graph, atau JSON-LD yang dapat diklaim telah lengkap. Metadata dasar merupakan fondasi SEO, bukan bukti peringkat pencarian atau trafik organik.

Alur checkout dan halaman `/pembeli/payment/[orderId]` menyediakan pemesanan, instruksi bank/e-wallet, unggah bukti, dan pemeriksaan status. Walaupun payload historis audit memuat parameter guest, action `createCheckoutOrder` saat ini memeriksa pengguna terautentikasi dan mengambil identitas dari sesi. Karena itu, laporan tidak menyatakan guest checkout anonim telah berjalan.

CRM terdapat pada `admin/marketing/leads/` dan `leads-actions.ts`; SQL mendefinisikan `marketing_leads` dan view `marketing_leads_crm`. Kolom sumber/status mendukung pencatatan prospek dan tindak lanjut, tetapi audit historis mencatat nol baris lead. Nol baris tidak membuktikan fitur rusak; juga tidak membuktikan lead capture berhasil pada perjalanan baru.

Pelacakan halaman menggunakan `PageTracker` dan Server Action `recordPageView`. Komponen berada pada root layout, sehingga secara desain dapat merekam rute internal selain marketing. Portal pembeli juga memuat kelas saya, pembayaran, pengaturan publikasi portofolio, dan riwayat chat. Detail akses aktual ditentukan sesi, tier, status, expiry, dan kebijakan database, bukan hanya apakah menu terlihat.

## 5. ARSITEKTUR DAN ALUR SISTEM

### 5.1 Gambaran menyeluruh

Aplikasi merupakan satu sistem Next.js dengan pemisahan route group, bukan dua backend independen. Browser menampilkan komponen publik atau dashboard; server Next.js menangani pengambilan data, action, callback auth, dan route API cron. Supabase menyediakan Auth, PostgREST/RPC, PostgreSQL, Storage, serta Realtime. Client browser juga melakukan query langsung melalui SDK, sehingga alur data tidak seluruhnya melewati endpoint REST buatan Next.js.

Tidak ada dasar pada bukti ini untuk menyatakan sistem multi-tenant penuh, memiliki worker antrean tersendiri, menggunakan payment gateway otomatis, atau memastikan versi PostgreSQL tertentu. Pembayaran yang terlihat adalah bukti transfer dan konfirmasi admin. Empat diagram berikut memodelkan kode dan SQL lokal; implementasi deployment bukan hasil observasi baru.

### 5.2 Diagram 1 — High-Level Architecture

![Ringkasan visual arsitektur sistem](./gambar/diagram_01_arsitektur.png)

*Diagram analitis baru berdasarkan kode; bukan screenshot aplikasi. Visual ini merangkum lapisan utama. Sumber Mermaid berikut memuat relasi lebih terperinci.*

```mermaid
flowchart TB
    B[Browser: publik, pembeli, siswa, mentor, admin]
    M[Middleware: updateSession dan next-intl]
    B --> M
    M --> PUB[Marketing dan portal pembeli]
    M --> LMS[Dashboard LMS berbasis peran]
    PUB --> RSC[Server Components]
    LMS --> RSC
    PUB --> CC[Client Components dan state UI]
    LMS --> CC
    CC --> SA[Server Actions: auth, order, evaluasi, chat]
    RSC --> SESSION[Supabase session client]
    SA --> SESSION
    SA --> GUARD[Verifikasi server sebelum akses istimewa]
    GUARD --> ADMIN[Service-role client terbatas]
    CC --> SDK[Supabase browser client]
    SESSION --> AUTH[Supabase Auth]
    SDK --> AUTH
    SESSION --> API[PostgREST dan RPC]
    SDK --> API
    ADMIN --> API
    API --> DB[(PostgreSQL: tabel, constraint, RLS, fungsi)]
    SDK --> RT[Realtime: pesan dan notifikasi]
    SA --> ST[Storage: payment-proofs dan bucket lain]
    SDK --> ST
    CRON[Route API cron: daily-class-reminder] --> GUARD
```

Batas keamanannya berada pada pemeriksaan server dan database, bukan pada route group atau komponen sidebar. Service-role client merupakan jalur istimewa yang tidak dilindungi RLS dengan cara yang sama seperti session client; setiap pemanggilnya harus membatasi aktor, objek, dan tujuan operasi.

### 5.3 Diagram 2 — User Flow Marketing ke LMS

![Ringkasan visual user flow marketing ke LMS](./gambar/diagram_02_user_flow.png)

*Diagram analitis baru; status keputusan dan pemeriksaan hak dijabarkan lebih rinci pada Mermaid berikut.*

```mermaid
flowchart TD
    A[Pengunjung membuka landing atau katalog] --> B[Memilih program dan membaca kurikulum]
    B --> C[Memilih tier junior, expert, atau complete]
    C --> D{Sudah login?}
    D -->|Belum| E[Login atau registrasi portal pembeli]
    E --> F[Checkout: validasi sesi dan penawaran]
    D -->|Ya| F
    F --> G[Order pending dan instruksi pembayaran]
    G --> H[Transfer di luar aplikasi dan unggah bukti]
    H --> I[Admin memeriksa order dan bukti]
    I --> J{Keputusan admin}
    J -->|Tolak atau batal| K[Status diperbarui; hak terkait ditangani sesuai provenance]
    J -->|Konfirmasi| L{Tier pesanan}
    L -->|junior| N[Akses video; tanpa enrollment batch]
    L -->|expert atau complete| O[Pilih batch yang cocok dengan program LMS]
    O --> P[RPC konfirmasi: video dan enrollment sesuai tier]
    N --> Q[Verifikasi hasil order dan hak setelah RPC]
    P --> Q
    Q --> R{Hasil konsisten?}
    R -->|Tidak atau belum pasti| S[requires_review: hindari konfirmasi ulang otomatis]
    R -->|Ya| T[Portal kelas saya dan akses belajar sesuai kapabilitas]
    T --> U[Materi, tugas, kuis, chat atau BNSP sesuai hak]
```

`expert` maupun `complete` memerlukan batch pada action konfirmasi saat ini. Jalur `junior` tidak boleh menerima batch. Diagram tidak menambahkan email aktivasi, worker antrean, maupun bukti bahwa setiap pembeli otomatis dapat membuka semua fitur LMS.

### 5.4 Diagram 3 — Sequence Konfirmasi dan Enrollment

![Ringkasan visual sequence konfirmasi order](./gambar/diagram_03_sequence.png)

*Diagram analitis baru. Visual menggambarkan jalur utama; cabang penolakan dan hasil ambigu terdapat pada Mermaid berikut.*

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant UI as Halaman orders
    participant S as confirmCheckoutOrder
    participant G as verifyAdminSensitiveRead
    participant DB as Session client dan PostgreSQL
    participant RPC as confirm_checkout_order
    A->>UI: Pilih order, batch bila perlu, catatan, expiry, status tujuan
    UI->>S: confirmCheckoutOrder(orderId, batchId, notes, expiresAt, targetStatus)
    S->>G: Verifikasi sesi dan peran sebelum data sensitif
    G-->>S: Aktor dan sessionClient terverifikasi
    S->>S: Validasi UUID, tanggal, tier, status pending, bukti bayar
    S->>DB: Baca order, pemetaan program-batch, hak sebelumnya
    DB-->>S: Data pre-flight atau error
    alt Validasi ditolak sebelum mutasi
        S-->>UI: success=false, outcome=not_started
    else Pre-flight memenuhi syarat
        S->>RPC: p_order_id, p_batch_id, p_admin_notes, p_expires_at
        RPC->>DB: Mutasi konfirmasi dan hak sesuai definisi SQL
        RPC-->>S: null untuk junior atau UUID enrollment untuk tier live
        S->>DB: Baca ulang order, video, enrollment dan profil bila relevan
        DB-->>S: Post-condition aktual
        alt Error atau receipt/post-condition tidak konsisten
            S-->>UI: success=false, outcome=requires_review
        else Terverifikasi
            opt targetStatus adalah paid
                S->>DB: Update bersyarat confirmed ke paid melalui admin client
            end
            S->>S: revalidatePath; kegagalan cache menjadi warning
            S-->>UI: success=true, outcome=confirmed, orderId, status
        end
    end
```

Sumber utama adalah `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`, fungsi `confirmCheckoutOrder` mulai baris 712, dan `src/lib/checkout-confirmation.ts`. Pembacaan ulang hasil mencegah UI menganggap respons ambigu sebagai sukses, tetapi bukan bukti bahwa seluruh transaksi lintas layanan otomatis dapat di-rollback. Tidak ada panggilan baru ke RPC selama penulisan laporan.

### 5.5 Diagram 4 — ERD Inti Berbasis SQL

![Ringkasan visual ERD inti](./gambar/diagram_04_erd.png)

*Diagram analitis baru untuk subset relasi. Mermaid berikut memperluas tabel materi, evaluasi, prospek, dan katalog yang tidak seluruhnya digambar pada ringkasan visual.*

ERD ini sengaja memakai subset kolom yang benar-benar ada pada `supabase/e17.sql`. Ia bukan salinan seluruh skema. Garis menunjukkan FK eksplisit pada ekspor tersebut; `checkout_orders.program_id` dan `video_access.program_id` berjenis teks dan tidak ditandai FK ke `marketing_programs` pada ekspor ini. Pemetaan keduanya juga diperiksa pada lapisan aplikasi. FK nullable dapat memiliki nol induk pada sebuah baris.

```mermaid
erDiagram
    USERS ||--o{ ENROLLMENTS : user_id
    PROGRAMS ||--o{ BATCHES : program_id
    BATCHES ||--o{ ENROLLMENTS : batch_id
    ENROLLMENTS ||--o| CERTIFICATES : enrollment_id
    BATCHES ||--o{ SESSIONS : batch_id
    SESSIONS ||--o{ MATERIALS : session_id
    USERS ||--o{ MATERIAL_PROGRESS : user_id
    MATERIALS ||--o{ MATERIAL_PROGRESS : material_id
    SESSIONS ||--o{ QUIZZES : session_id
    QUIZZES ||--o{ QUIZ_QUESTIONS : quiz_id
    QUIZZES ||--o{ QUIZ_ATTEMPTS : quiz_id
    USERS ||--o{ QUIZ_ATTEMPTS : user_id
    SESSIONS ||--o{ TASKS : session_id
    TASKS ||--o{ TASK_SUBMISSIONS : task_id
    USERS ||--o{ TASK_SUBMISSIONS : user_id
    USERS ||--o{ CHECKOUT_ORDERS : user_id
    MARKETING_LEADS ||--o{ CHECKOUT_ORDERS : lead_id
    PROGRAMS ||--o{ MARKETING_PROGRAMS : lms_program_id
    MARKETING_PROGRAMS ||--o{ MARKETING_PROGRAM_TIERS : program_id
    MARKETING_PROGRAMS ||--o{ MARKETING_PROGRAM_CURRICULUM : program_id
    CHECKOUT_ORDERS ||--o{ VIDEO_ACCESS : order_id
    CHECKOUT_ORDERS ||--o{ ENROLLMENTS : checkout_order_id
    USERS ||--o{ VIDEO_ACCESS : user_id
    USERS {
        uuid id PK
        varchar email
        varchar full_name
    }
    PROGRAMS {
        uuid id PK
        varchar name
        boolean is_active
    }
    BATCHES {
        uuid id PK
        uuid program_id FK
        date start_date
        date end_date
    }
    ENROLLMENTS {
        uuid id PK
        uuid user_id FK
        uuid batch_id FK
        uuid checkout_order_id FK
        text enrollment_source
        numeric final_grade
    }
    CERTIFICATES {
        uuid id PK
        uuid enrollment_id FK,UK
        varchar certificate_number UK
        timestamptz issued_at
    }
    SESSIONS {
        uuid id PK
        uuid batch_id FK
        timestamptz scheduled_at
        text meeting_link
    }
    MATERIALS {
        uuid id PK
        uuid session_id FK
        text content_url
    }
    MATERIAL_PROGRESS {
        uuid id PK
        uuid user_id FK
        uuid material_id FK
        boolean is_completed
    }
    QUIZZES {
        uuid id PK
        uuid session_id FK
        numeric passing_grade
        integer max_retries
    }
    QUIZ_QUESTIONS {
        uuid id PK
        uuid quiz_id FK
        jsonb options
        text correct_answer
    }
    QUIZ_ATTEMPTS {
        uuid id PK
        uuid quiz_id FK
        uuid user_id FK
        numeric score
    }
    TASKS {
        uuid id PK
        uuid session_id FK
        timestamptz deadline
    }
    TASK_SUBMISSIONS {
        uuid id PK
        uuid task_id FK
        uuid user_id FK
        text file_url
        text feedback
    }
    MARKETING_LEADS {
        uuid id PK
        text email UK
        text status
    }
    MARKETING_PROGRAMS {
        uuid id PK
        uuid lms_program_id FK
        text slug UK
    }
    MARKETING_PROGRAM_TIERS {
        uuid id PK
        uuid program_id FK
        text tier_type
        integer price
    }
    MARKETING_PROGRAM_CURRICULUM {
        uuid id PK
        uuid program_id FK
        text title
    }
    CHECKOUT_ORDERS {
        uuid id PK
        uuid user_id FK
        uuid lead_id FK
        text program_id
        text status
        boolean access_granted
    }
    VIDEO_ACCESS {
        uuid id PK
        uuid user_id FK
        uuid order_id FK
        text program_id
        timestamptz expires_at
    }
```

Kolom `tier` enrollment dan dukungan BNSP ditambahkan/dikembangkan oleh migrasi serta dipakai kode saat ini, tetapi tidak seluruhnya tercakup dalam ekspor konteks `e17.sql`. Perbedaan ini perlu dibaca sebagai evolusi artefak, bukan alasan mengarang kolom pada ERD ekspor. Sertifikat berelasi melalui enrollment, bukan langsung melalui `users.id`.

## 6. ANALISIS KODE

### 6.1 Struktur direktori dan fungsinya

```text
e17course/
├── src/
│   ├── app/
│   │   ├── (auth)/                 login, forgot-password, update-password
│   │   ├── (lms)/(dashboard)/      admin, mentor, siswa, profile
│   │   ├── [locale]/(marketing)/  landing, programs, program, checkout, pembeli
│   │   ├── actions/                aksi bersama termasuk publikasi portofolio
│   │   ├── api/cron/               endpoint pengingat kelas
│   │   ├── auth/callback/          penyelesaian alur autentikasi
│   │   ├── verify/[certId]/        verifikasi sertifikat publik
│   │   └── layout.tsx              font, tracker, idle watcher, toast
│   ├── components/                 UI, layout, admin, marketing, BNSP, portofolio
│   ├── lib/                        helper domain, otorisasi, tier, validasi receipt
│   ├── utils/supabase/              browser client, server client, admin, middleware
│   ├── i18n/                       konfigurasi locale dan pemuatan pesan
│   └── messages/                   id.json dan en.json
├── supabase/                       ekspor konteks dan migrasi SQL
├── tests/                          pengujian sumber/mocked dan Python
├── docs/                           dokumentasi serta audit terdahulu
├── public/                         logo, background, contoh/template impor
├── audit_results.json              inventaris pemanggilan database historis
├── audit_marketing_live_report.json bukti audit historis bertimestamp
└── gambar/                         aset laporan yang dipulihkan/dibuat
```

Terdapat 78 berkas `page.tsx` pada pohon `src/app` saat inspeksi; angka ini mencakup halaman dinamis dan route group, bukan 78 URL statis atau 78 fitur yang sudah diuji. Nama folder dalam tanda kurung adalah route group dan **tidak masuk ke URL**: `(auth)/login/page.tsx` diakses sebagai `/login`, sedangkan `(lms)/(dashboard)/admin/page.tsx` sebagai `/admin`.

### 6.2 Pola desain, modularitas, dan aliran state

Pola yang menonjol adalah **komposisi server-container dan client-view**. Halaman program admin mengambil relasi program, batch, dan sesi standar pada server, membentuk data presentasi, lalu meneruskannya sebagai `initialPrograms` ke `ProgramsClient`. Ini mengurangi kebutuhan setiap komponen UI memahami seluruh skema relasi, walaupun banyak pemetaan masih menggunakan `any`.

Pola **policy/helper terpusat** terlihat pada `access-tier.ts`, `access-tier.server.ts`, `auth.server.ts`, `sensitive-read-auth.server.ts`, dan helper chat/portofolio. Modul murni seperti `checkout-confirmation.ts` berisi tipe dan klasifikasi hasil yang aman dipakai UI; berkas tersebut **bukan** Server Action dan tidak memakai direktif `use server`. Sebaliknya, helper dengan `import 'server-only'` mengunci batas impor, sedangkan berkas `use server` menyediakan aksi yang dapat dipanggil klien melalui mekanisme framework. Kedua konsep tidak boleh disamakan.

Pola **pre-flight, mutasi, post-condition** terlihat pada konfirmasi checkout. Identitas actor, status order, kepemilikan hak sebelumnya, batch, dan tanggal diperiksa sebelum RPC. Setelah panggilan, data dibaca ulang dan receipt diklasifikasikan. `not_started` membedakan penolakan awal dari `requires_review`, yang menandakan hasil belum pasti setelah mutasi mungkin dimulai. Pendekatan ini lebih aman dibanding menampilkan toast sukses hanya karena tidak ada exception.

State UI menggunakan hooks lokal. Layout LMS melakukan reset ke state netral ketika sesi/path berubah dan memakai penanda generasi untuk mengabaikan respons lama. Ini membantu menghindari tampilan hak stale, tetapi komentar pada layout sendiri menegaskan bahwa client layout bukan security boundary. Hak otoritatif tetap harus ditegakkan di server/RLS.

### 6.3 Bukti kode kunci dan temuan

#### 6.3.1 Pemisahan akses kelas dan video

**Bukti kode:** `src/lib/access-tier.ts`, baris 8–15. Kutipan berikut identik dengan bagian berkas yang diperiksa.

```typescript
export type Tier = 'junior' | 'expert' | 'complete' | 'bootcamp';

// Enrollment tiers must be explicit. NULL/unknown means not yet verified;
// 'junior' is video-only and must never be promoted into a class enrollment.
export const ENROLLMENT_TIERS = ['expert', 'complete', 'bootcamp'] as const;
export type EnrollmentTier = (typeof ENROLLMENT_TIERS)[number];
export function isEnrollmentTier(value: unknown): value is EnrollmentTier {
  return typeof value === 'string' && (ENROLLMENT_TIERS as readonly string[]).includes(value);
```

Validasi tersebut menolak tier enrollment kosong, tidak dikenal, atau video-only. Konfigurasi ini baik untuk fail-closed, tetapi harus dipakai konsisten pada seluruh jalur. Middleware yang diperiksa masih memiliki fallback peran siswa berdasarkan enrollment aktif tanpa memeriksa tier, sementara helper server dan layout memiliki validasi lebih ketat. Ini merupakan ketidakselarasan yang perlu diuji, bukan bukti eksploitasi yang sudah berhasil.

#### 6.3.2 Penyelesaian materi belum persisten

**Bukti kode:** `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx`, baris 47–49. Kutipan berikut identik dengan bagian berkas yang diperiksa.

```typescript

  const handleMarkAsComplete = () => {
    setIsCompleted(true)
```

Handler hanya mengubah state React. Tidak ada penulisan ke `material_progress` pada viewer tersebut; refresh dapat menghilangkan status lokal. Pada objek materi, `nextItemType` dan `nextItemId` juga bernilai `null`. Karena itu, keberadaan tabel progres tidak cukup untuk menyatakan alur gating belajar telah selesai diintegrasikan.

#### 6.3.3 Kunci dan skor kuis reguler di browser

**Bukti kode:** `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx`, baris 74–94. Kutipan berikut identik dengan bagian berkas yang diperiksa.

```typescript
        .from('quiz_questions')
        .select('*')
        .eq('quiz_id', quizId)
        .order('order_number', { ascending: true })

      if (!qError && questionsData) {
        setQuiz({
          ...quizData,
          sessionTitle: quizData.sessions?.title || 'Sesi',
          questions: questionsData.map((q: any) => ({
            id: q.id,
            text: q.question_text,
            options: q.options || [],
            correctAnswer: q.correct_answer
          }))
        })
      }
    }

    // Check attempts
    const { data: attemptData } = await supabase
```

**Bukti kode:** `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx`, baris 131–137. Kutipan berikut identik dengan bagian berkas yang diperiksa.

```typescript
      score: finalScore,
      is_passed: isPassed,
      attempt_number: currentAttempts + 1
    })

    if (error) {
      toast.error("Gagal menyimpan nilai: " + error.message)
```

Pengambilan semua kolom dan pemetaan `correct_answer` ke state membuat kunci reguler tersedia kepada browser apabila query diizinkan. Penyimpanan skor memakai nilai yang dihitung klien. Risiko utamanya adalah integritas evaluasi, walaupun keberhasilan manipulasi database masih bergantung pada izin/constraint aktif dan belum diuji. Jalur BNSP berbeda: `siswa/quiz/bnsp-actions.ts` memeriksa kelayakan, mengambil soal tanpa mengembalikan kunci sebagai data UI, dan menilai di server. Itu adalah perbaikan arsitektur relatif, bukan sertifikasi bahwa jalur BNSP bebas celah.

Tampilan kuis juga memuat teks `14:59` di dekat ikon jam. Pada sumber yang diperiksa tidak terlihat mekanisme countdown yang mengubah teks tersebut. Maka laporan tidak menyebut timer aktif hanya dari keberadaan ikon jam.

#### 6.3.4 Pelacakan global dan error yang tidak diperiksa

**Bukti kode:** `src/components/marketing/PageTracker.tsx`, baris 7–17. Kutipan berikut identik dengan bagian berkas yang diperiksa.

```tsx
export default function PageTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) {
      recordPageView(pathname).catch(console.error);
    }
  }, [pathname]);

  return null;
}
```

**Bukti kode:** `src/app/[locale]/(marketing)/marketing-actions.ts`, baris 27–34. Kutipan berikut identik dengan bagian berkas yang diperiksa.

```typescript
    // Fail silently if table doesn't exist yet
    await supabase.from("marketing_page_views").insert({
      path,
      user_id: user?.id || null,
      session_id: sessionId,
    });
  } catch (error) {
    // Fail silently for tracking errors
```

`PageTracker` dipasang pada root `src/app/layout.tsx`, sehingga rute LMS, admin, dan login berpotensi ikut tercatat. Tanpa isi baris `path`, komposisi 525 catatan historis tidak diketahui: tidak boleh dipastikan seluruhnya marketing ataupun pasti sudah merupakan campuran tertentu. ID sesi juga tidak otomatis identik dengan manusia unik.

Action insert tidak memeriksa properti `error` hasil SDK. Error query yang dikembalikan sebagai objek dapat terlewat walaupun ada `try/catch`; exception yang benar-benar dilempar masih dapat masuk ke catch. Rekomendasinya adalah pemeriksaan hasil, filter rute, deduplikasi, serta pemisahan event CTA dan page view.

#### 6.3.5 Otorisasi, cookie, dan penanganan kegagalan

`getAuthenticatedUserWithRole` mengambil user melalui `auth.getUser()` dan membaca peran dari tabel `users`. Helper pembacaan sensitif memverifikasi actor sebelum menggunakan data istimewa. `createAdminClient` memakai service role tanpa persistensi sesi, sehingga pemanggil harus melakukan otorisasi ketat. Komentar larangan impor ke klien pada file admin tidak setara dengan penjagaan `server-only` eksplisit.

Tidak semua cookie Supabase dapat dinyatakan HttpOnly dari keberadaan `@supabase/ssr`; konfigurasi dan kebutuhan browser session perlu diperiksa per cookie. Cookie aktivitas idle pada middleware secara eksplisit memakai HttpOnly, SameSite Lax, dan Secure saat produksi, sedangkan cookie tracking mempunyai pengaturan tersendiri. Nilai idle berasal dari cookie yang bisa hilang setelah kedaluwarsa, sehingga penerapan batas idle juga perlu uji sesi nyata.

Label admin tidak seragam: helper auth menerima `admin`, `superadmin`, dan `super_admin`, sedangkan layout LMS membatasi staff ke `admin`/`mentor`. Perbedaan ini berpotensi menimbulkan redirect atau penolakan tidak konsisten. Parameter `next` pada middleware hanya diperiksa dengan `startsWith('/')`; nilai protocol-relative seperti `//host` patut ditolak secara eksplisit dan diuji karena dapat diselesaikan sebagai URL luar. Temuan ini berbasis pembacaan kode, bukan hasil pengujian serangan.

Secara umum, toast dan console logging membantu feedback, tetapi beberapa query memiliki fallback array kosong sehingga kondisi “tidak ada data” bisa menyerupai “gagal memuat data”. Di sisi marketing terdapat penggunaan `dangerouslySetInnerHTML` pada headline; jalur penulis data dan sanitasi perlu ditinjau sebelum menyimpulkan aman atau rentan XSS. Pembatasan peran penulis konten mengurangi permukaan, tetapi tidak menggantikan sanitasi.

## 7. DOKUMENTASI ANTARMUKA

### 7.1 Asal gambar dan batas dokumentasi

Folder `gambar/` pada hasil pekerjaan ini baru dibuat untuk aset laporan. Delapan PNG antarmuka berasal dari `word/media/image1.png` sampai `image8.png` di arsip Word lama. Pemulihan bukan pengambilan screenshot baru. Area atas 108 piksel dan bawah 60 piksel dipotong untuk menghilangkan chrome browser, taskbar, dan parameter reset password historis. Dokumen lama tidak diubah.

Logo dan background pada `public/assets/` bukan screenshot antarmuka. Berkas diagram skema di `supabase/` juga bukan bukti halaman berjalan. Nomor, nama batch, maupun jumlah siswa yang terlihat pada gambar lama tidak digunakan sebagai KPI versi sekarang. Screenshot nomor 4–6 adalah bagian scroll berbeda dari dashboard yang sama, bukan tiga halaman independen.

Berikut adalah **20 entri dokumentasi**, terdiri dari delapan screenshot historis dan 12 layar berbasis inspeksi kode tanpa gambar. Tidak ada placeholder yang disamarkan sebagai screenshot. Penjelasan fungsi versi sekarang dipisahkan dari deskripsi komponen yang benar-benar tampak dalam gambar historis.

| No. | Halaman / wilayah layar | URL (locale prefix dapat berlaku) | Bukti visual |
| --- | --- | --- | --- |
| 1 | Login LMS | /login | Screenshot historis |
| 2 | Permintaan reset sandi | /forgot-password | Screenshot historis |
| 3 | Pembaruan kata sandi | /update-password | Screenshot historis |
| 4 | Dashboard admin: KPI dan grafik | /admin | Screenshot historis |
| 5 | Dashboard admin: jadwal dan alert | /admin | Screenshot historis |
| 6 | Dashboard admin: aktivitas dan batch | /admin | Screenshot historis |
| 7 | Master program pelatihan | /admin/programs | Screenshot historis |
| 8 | Builder sesi kurikulum | /admin/programs/[programId] | Screenshot historis |
| 9 | Detail batch dan peserta | /admin/batches/[batchId] | Belum tersedia; analisis kode |
| 10 | Impor siswa | /admin/students/import | Belum tersedia; analisis kode |
| 11 | Pengelolaan sertifikat | /admin/certificates | Belum tersedia; analisis kode |
| 12 | Pesanan marketing | /admin/marketing/orders | Belum tersedia; analisis kode |
| 13 | CRM leads | /admin/marketing/leads | Belum tersedia; analisis kode |
| 14 | Dashboard mentor | /mentor | Belum tersedia; analisis kode |
| 15 | Detail tugas dan penilaian mentor | /mentor/assignments/[assignmentId] | Belum tersedia; analisis kode |
| 16 | Dashboard siswa | /siswa | Belum tersedia; analisis kode |
| 17 | Viewer materi | /siswa/learn/[sessionId]/[materialId] | Belum tersedia; analisis kode |
| 18 | Pengerjaan kuis | /siswa/quiz/[quizId] | Belum tersedia; analisis kode |
| 19 | Landing page marketing | / atau /en | Belum tersedia; analisis kode |
| 20 | Checkout dan pembayaran | /checkout dan /pembeli/payment/[orderId] | Belum tersedia; analisis kode |

### 7.2 Entri 1 — Login LMS

**Rute:** `/login`. **Sumber:** `src/app/(auth)/login/page.tsx`.

![Screenshot historis 1: Login LMS](./gambar/01_halaman_login_historis.png)

*Gambar UI 1. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Gambar historis memperlihatkan logo, email, kata sandi, checkbox Ingat saya, tautan lupa sandi, dan tombol masuk. Latar login memakai foto gedung.

**Fungsi dan interaksi:** Pengguna mengisi kredensial lalu action login memeriksa sesi/profil. Kode sekarang juga memiliki Google OAuth; tombol itu tidak tampak pada gambar lama. Pilihan Ingat Saya mengirim max-age delapan jam pada action, bukan bukti semua cookie mengikuti durasi yang sama.

### 7.3 Entri 2 — Permintaan reset sandi

**Rute:** `/forgot-password`. **Sumber:** `src/app/(auth)/forgot-password/page.tsx`.

![Screenshot historis 2: Permintaan reset sandi](./gambar/02_halaman_lupa_kata_sandi_historis.png)

*Gambar UI 2. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Gambar menampilkan penjelasan pemulihan, satu input email, tombol Kirim Tautan Reset, dan navigasi kembali masuk.

**Fungsi dan interaksi:** Pengguna memasukkan email lalu meminta tautan reset. Keberhasilan pengiriman email tidak diuji dalam penyusunan laporan; gambar form tidak membuktikan email diterima.

### 7.4 Entri 3 — Pembaruan kata sandi

**Rute:** `/update-password`. **Sumber:** `src/app/(auth)/update-password/update-password-form.tsx`.

![Screenshot historis 3: Pembaruan kata sandi](./gambar/03_halaman_reset_kata_sandi_historis.png)

*Gambar UI 3. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Gambar memperlihatkan kolom kata sandi baru, konfirmasi, dan tombol Perbarui Kata Sandi. Area URL sensitif telah dipotong.

**Fungsi dan interaksi:** Action updatePassword memeriksa kecocokan dua nilai dan panjang minimal enam karakter, menukar code bila ada, lalu memanggil auth.updateUser. Jangan menganggap kebijakan minimal delapan karakter sudah diterapkan.

### 7.5 Entri 4 — Dashboard admin: KPI dan grafik

**Rute:** `/admin`. **Sumber:** `src/app/(lms)/(dashboard)/admin/page.tsx`.

![Screenshot historis 4: Dashboard admin: KPI dan grafik](./gambar/04_halaman_admin_dashboard_kpi_historis.png)

*Gambar UI 4. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Empat kartu menampilkan total siswa, batch, mentor, dan siswa lulus. Di bawahnya ada grafik tren pendaftaran dengan pemilih bulan dan batch; sidebar serta topbar menyediakan navigasi.

**Fungsi dan interaksi:** Admin meninjau ringkasan dan memilih filter, kemudian berpindah ke modul operasi. Nilai yang terlihat adalah data historis pada gambar, bukan pengukuran laporan ini.

### 7.6 Entri 5 — Dashboard admin: jadwal dan alert

**Rute:** `/admin`. **Sumber:** `src/app/(lms)/(dashboard)/admin/page.tsx`.

![Screenshot historis 5: Dashboard admin: jadwal dan alert](./gambar/05_halaman_admin_dashboard_jadwal_historis.png)

*Gambar UI 5. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Bagian scroll tengah memperlihatkan kalender, detail jadwal tanggal terpilih, Kotak Masuk & Alert, serta awal feed aktivitas.

**Fungsi dan interaksi:** Pemilihan tanggal membantu melihat sesi terkait. Panel alert menunjukkan keadaan operasional pada tangkapan layar, bukan bukti engine deteksi bentrok telah diuji.

### 7.7 Entri 6 — Dashboard admin: aktivitas dan batch

**Rute:** `/admin`. **Sumber:** `src/app/(lms)/(dashboard)/admin/page.tsx`.

![Screenshot historis 6: Dashboard admin: aktivitas dan batch](./gambar/06_halaman_admin_dashboard_aktifitas_historis.png)

*Gambar UI 6. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Bagian scroll bawah menampilkan kelanjutan feed dan tabel Kelas (Batch) yang Sedang Berjalan, dengan kolom program, periode, jumlah siswa, serta tombol Kelola.

**Fungsi dan interaksi:** Admin memilih Kelola untuk menindaklanjuti batch. Screenshot ini menampilkan wilayah lain pada halaman dashboard yang sama, bukan halaman tambahan yang independen.

### 7.8 Entri 7 — Master program pelatihan

**Rute:** `/admin/programs`. **Sumber:** `src/app/(lms)/(dashboard)/admin/programs/page.tsx`.

![Screenshot historis 7: Master program pelatihan](./gambar/07_halaman_admin_program_master_historis.png)

*Gambar UI 7. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Kartu program memperlihatkan nama, status aktif, jumlah sesi, histori batch, dan tombol Pratinjau, Edit Struktur, serta Buat Batch Baru.

**Fungsi dan interaksi:** Admin memulai dari master program kemudian membuka kurikulum atau pelaksanaan batch. Nama program yang tampak pada gambar lama tidak dijadikan daftar katalog aktif sekarang.

### 7.9 Entri 8 — Builder sesi kurikulum

**Rute:** `/admin/programs/[programId]`. **Sumber:** `src/app/(lms)/(dashboard)/admin/programs/[programId]/page.tsx`.

![Screenshot historis 8: Builder sesi kurikulum](./gambar/08_halaman_admin_program_kurikulum_builder_historis.png)

*Gambar UI 8. Dokumentasi historis dari laporan lama, 15 September 2026; chrome browser dan taskbar dipotong.*

Gambar menampilkan identitas program, total sesi nol, empty state Belum Ada Sesi, tombol Tambah Sesi, dan Simpan Perubahan.

**Fungsi dan interaksi:** Admin menambahkan struktur sesi standar lalu menyimpan perubahan. Empty state historis memperlihatkan skenario program belum berisi sesi, bukan kegagalan memuat seluruh kurikulum.

### 7.10 Entri 9 — Detail batch dan peserta

**Rute:** `/admin/batches/[batchId]`. **Sumber:** `src/app/(lms)/(dashboard)/admin/batches/[batchId]/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Kode halaman mengelola detail batch, peserta, mentor, serta sesi pembelajaran.

**Fungsi dan interaksi:** Admin memilih batch, memeriksa peserta dan sesi, lalu menjalankan aksi sesuai perannya. Form dan daftar sebaiknya didokumentasikan dengan data staging setelah screenshot tersedia.

### 7.11 Entri 10 — Impor siswa

**Rute:** `/admin/students/import`. **Sumber:** `src/app/(lms)/(dashboard)/admin/students/import/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Halaman menggunakan pengolahan CSV/Excel, pilihan batch, pratinjau/hasil impor, dan action pembuatan job.

**Fungsi dan interaksi:** Admin menyiapkan berkas dari template, memeriksa data, lalu mengirim proses impor. Pengujian harus membedakan akun berhasil, enrollment berhasil, dan finalisasi job; tidak ada hasil impor baru pada laporan ini.

### 7.12 Entri 11 — Pengelolaan sertifikat

**Rute:** `/admin/certificates`. **Sumber:** `src/app/(lms)/(dashboard)/admin/certificates/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Kode menyediakan daftar/pencarian sertifikat, pemilihan data terkait, tampilan/pratinjau, dan pengolahan dokumen/QR.

**Fungsi dan interaksi:** Admin meninjau identitas, status, dan tanggal terbit sebelum menggunakan aksi yang tersedia. `issued_at` perlu dibedakan dari waktu pembuatan record.

### 7.13 Entri 12 — Pesanan marketing

**Rute:** `/admin/marketing/orders`. **Sumber:** `src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Daftar order memiliki filter status, bukti pembayaran, pilihan batch/expiry, dan aksi konfirmasi atau perubahan status.

**Fungsi dan interaksi:** Admin memeriksa bukti lalu memanggil action konfirmasi; respons requires_review harus menghasilkan peringatan, bukan percobaan ulang otomatis. Belum ada screenshot maupun transaksi baru.

### 7.14 Entri 13 — CRM leads

**Rute:** `/admin/marketing/leads`. **Sumber:** `src/app/(lms)/(dashboard)/admin/marketing/leads/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Halaman dan LeadsClientPage mempresentasikan prospek, status tindak lanjut, dan data kontak sesuai otorisasi.

**Fungsi dan interaksi:** Admin mencari prospek, meninjau minat, dan memperbarui tindak lanjut. Audit historis menyebut view CRM dapat diakses, tetapi tabel lead memiliki nol baris pada snapshot.

### 7.15 Entri 14 — Dashboard mentor

**Rute:** `/mentor`. **Sumber:** `src/app/(lms)/(dashboard)/mentor/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Halaman server dan client dashboard mentor menggabungkan ringkasan batch, jadwal, serta informasi kegiatan pengajaran.

**Fungsi dan interaksi:** Mentor memilih kelas yang diampu dan membuka sesi/tugas terkait. Perlu pengujian bahwa mentor tidak dapat membaca batch di luar penugasan, bukan hanya navigasi menu yang sesuai.

### 7.16 Entri 15 — Detail tugas dan penilaian mentor

**Rute:** `/mentor/assignments/[assignmentId]`. **Sumber:** `src/app/(lms)/(dashboard)/mentor/assignments/[assignmentId]/assignment-detail-client.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Komponen detail memuat submission siswa, tautan unduh berkas individual, nilai, dan feedback.

**Fungsi dan interaksi:** Mentor membaca solusi lalu menyimpan evaluasi. Tidak diklaim adanya unduhan massal ZIP, karena bukti yang dibaca hanya menunjukkan tautan unduh individual.

### 7.17 Entri 16 — Dashboard siswa

**Rute:** `/siswa`. **Sumber:** `src/app/(lms)/(dashboard)/siswa/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Dashboard dan client siswa menampilkan konteks pembelajaran, jadwal/kegiatan, notifikasi, serta tautan kelas.

**Fungsi dan interaksi:** Siswa berpindah ke sesi, tugas, video, atau modul lain sesuai hak. Tampilan tier mengikuti konfigurasi kapabilitas; ketersediaan menu bukan jaminan akses server.

### 7.18 Entri 17 — Viewer materi

**Rute:** `/siswa/learn/[sessionId]/[materialId]`. **Sumber:** `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Viewer berisi breadcrumb, judul, iframe YouTube/PDF atau unduhan eksternal, serta tombol Tandai Selesai.

**Fungsi dan interaksi:** Tombol hanya mengubah isCompleted lokal pada kode yang diperiksa. Tidak ditampilkan sebagai progres tersimpan; nextItemType/nextItemId masih null.

### 7.19 Entri 18 — Pengerjaan kuis

**Rute:** `/siswa/quiz/[quizId]`. **Sumber:** `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Kode menampilkan pertanyaan, pilihan jawaban, indeks/kemajuan soal, tombol soal berikutnya atau submit, serta hasil skor.

**Fungsi dan interaksi:** Jawaban dipilih per soal; jalur akhir membedakan kuis reguler dan BNSP. Teks waktu 14:59 pada UI bukan bukti countdown aktif.

### 7.20 Entri 19 — Landing page marketing

**Rute:** `/ atau /en`. **Sumber:** `src/app/[locale]/(marketing)/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Server page mengirim data program dan sesi kepada MarketingView; komponen pemasaran meliputi hero, manfaat, kurikulum, harga, FAQ, dan CTA.

**Fungsi dan interaksi:** Pengunjung mengeksplorasi program, mengganti bahasa, berkonsultasi, atau menuju checkout. Locale default memakai prefix as-needed; route group marketing tidak masuk URL.

### 7.21 Entri 20 — Checkout dan pembayaran

**Rute:** `/checkout dan /pembeli/payment/[orderId]`. **Sumber:** `src/app/[locale]/(marketing)/checkout/page.tsx`.

**Status screenshot: belum tersedia.** Uraian berikut berasal dari kode, bukan observasi visual halaman berjalan.

Checkout merangkum program/tier dan metode pembayaran; halaman payment menampilkan instruksi serta unggah bukti.

**Fungsi dan interaksi:** Pembeli terautentikasi membuat order pending, mentransfer di luar aplikasi, lalu mengunggah bukti untuk pemeriksaan admin. Dokumen ini tidak mengklaim payment gateway otomatis atau guest checkout anonim aktif.

## 8. HASIL PENGUJIAN LOKAL DAN ANALISIS ARTEFAK AUDIT

### 8.1 Ketersediaan data dan metode pembacaan

`hasil_uji.json` tidak tersedia. Karena itu, judul bab dipertahankan sesuai kebutuhan laporan, tetapi isi aktualnya adalah analisis dua artefak audit yang sudah ada. Tidak dilakukan pengujian aplikasi baru, build, lint, unit test, uji browser, maupun pengujian database dalam tugas ini. Validasi berkas laporan dibedakan dari pengujian sistem.

`audit_results.json` merupakan array inventaris hasil scanner pada `audit.mjs`, bukan daftar skenario dengan expected/actual outcome. Scanner memakai pemindaian teks/regex sehingga label lingkungan dan operasi bersifat hasil heuristik. Pemindaian operasi select juga dibatasi daftar tabel sensitif pada skrip; inventaris ini bukan seluruh query baca aplikasi. Timestamp eksekusinya tidak tercatat di JSON. `audit_marketing_live_report.json` berasal dari skrip `test_marketing_full_audit.mjs` dan memiliki timestamp `2026-10-15T07:31:39.299Z`; skrip membaca konfigurasi lingkungan dan menghubungi Supabase dengan service role. Kata live pada nama berkas tidak membuktikan lingkungan production maupun local; target historis tidak diverifikasi ulang.

### 8.2 Inventaris audit statis

| Metrik | Nilai | Makna |
| --- | --- | --- |
| Entri | 191 | Lokasi interaksi data yang tercatat scanner, bukan jumlah request saat runtime. |
| Jalur berkas unik | 54 | Jalur historis; beberapa route group berbeda dari source saat ini. |
| Server Action/Route | 114 | Label env hasil scanner. |
| Client | 74 | Label env hasil scanner. |
| Server | 3 | Jangan otomatis dianggap seluruhnya Server Component. |

| Operasi | Jumlah |
| --- | --- |
| select | 65 |
| insert | 51 |
| delete | 20 |
| update | 49 |
| upsert | 4 |
| rpc | 2 |

| Tabel / RPC | Total | select | insert | update | delete | upsert | rpc |
| --- | --- | --- | --- | --- | --- | --- | --- |
| users | 29 | 25 | 0 | 3 | 0 | 1 | 0 |
| chat_participants | 14 | 8 | 2 | 4 | 0 | 0 | 0 |
| portfolio_projects | 10 | 3 | 1 | 4 | 2 | 0 | 0 |
| certificates | 9 | 7 | 1 | 1 | 0 | 0 | 0 |
| checkout_orders | 9 | 5 | 1 | 3 | 0 | 0 | 0 |
| sessions | 9 | 0 | 3 | 5 | 1 | 0 | 0 |
| batch_mentors | 8 | 0 | 4 | 0 | 4 | 0 | 0 |
| messages | 8 | 6 | 2 | 0 | 0 | 0 | 0 |
| attendances | 7 | 3 | 2 | 1 | 1 | 0 | 0 |
| helpdesk_tickets | 7 | 0 | 2 | 5 | 0 | 0 | 0 |
| manual_grades | 6 | 2 | 2 | 2 | 0 | 0 | 0 |
| task_submissions | 6 | 0 | 4 | 2 | 0 | 0 | 0 |
| enrollments | 5 | 0 | 3 | 2 | 0 | 0 | 0 |
| helpdesk_messages | 5 | 0 | 5 | 0 | 0 | 0 | 0 |
| marketing_leads | 5 | 0 | 1 | 3 | 1 | 0 | 0 |
| tasks | 5 | 0 | 2 | 1 | 2 | 0 | 0 |
| batches | 4 | 0 | 1 | 2 | 1 | 0 | 0 |
| in_app_notifications | 4 | 0 | 1 | 3 | 0 | 0 | 0 |
| quiz_questions | 4 | 2 | 1 | 0 | 1 | 0 | 0 |
| marketing_program_curriculum | 3 | 0 | 1 | 1 | 1 | 0 | 0 |
| marketing_programs | 3 | 0 | 1 | 1 | 1 | 0 | 0 |
| materials | 3 | 1 | 1 | 0 | 1 | 0 | 0 |
| payment_accounts | 3 | 0 | 1 | 1 | 1 | 0 | 0 |
| programs | 3 | 0 | 1 | 1 | 1 | 0 | 0 |
| quiz_attempts | 3 | 2 | 1 | 0 | 0 | 0 | 0 |
| quizzes | 3 | 0 | 1 | 1 | 1 | 0 | 0 |
| bulk_import_jobs | 2 | 0 | 1 | 1 | 0 | 0 | 0 |
| chat_rooms | 2 | 0 | 2 | 0 | 0 | 0 | 0 |
| global_settings | 2 | 1 | 0 | 0 | 0 | 1 | 0 |
| marketing_content | 2 | 0 | 1 | 1 | 0 | 0 | 0 |
| program_sessions | 2 | 0 | 1 | 0 | 1 | 0 | 0 |
| video_access | 2 | 0 | 0 | 1 | 0 | 1 | 0 |
| RPC: get_direct_room_id | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| RPC: get_program_materials | 1 | 0 | 0 | 0 | 0 | 0 | 1 |
| broadcasts | 1 | 0 | 1 | 0 | 0 | 0 | 0 |
| marketing_program_tiers | 1 | 0 | 0 | 0 | 0 | 1 | 0 |

Lampiran A mempertahankan seluruh 191 entri, termasuk nama berkas, nomor baris, tabel/RPC, operasi, dan env. Rute seperti `app/(dashboard)/...` berbeda dari struktur sekarang `src/app/(lms)/(dashboard)/...`. Karena itu, nomor baris inventaris tidak diperlakukan sebagai nomor baris source versi sekarang. Proporsi pemanggilan client menunjukkan perlunya audit kebijakan akses, tetapi bukan hitungan celah keamanan.

### 8.3 Pemeriksaan tabel pada audit marketing

Seluruh status `OK` di bawah berarti query administratif berhasil pada saat audit, bukan Pass untuk seluruh fungsi bisnis. Jumlah baris berasal dari count exact pada skrip, sedangkan `sampleCols` berasal dari contoh hasil query. Daftar kolom lengkap dipertahankan pada Lampiran B. Tabel kosong dapat menghasilkan array sampleCols kosong walaupun kolomnya ada.

| Tabel | Status asli | Jumlah baris historis | Durasi |
| --- | --- | --- | --- |
| marketing_programs | OK | 2 | Tidak tercatat |
| marketing_program_tiers | OK | 6 | Tidak tercatat |
| marketing_program_curriculum | OK | 13 | Tidak tercatat |
| marketing_leads | OK | 0 | Tidak tercatat |
| checkout_orders | OK | 9 | Tidak tercatat |
| payment_accounts | OK | 2 | Tidak tercatat |
| video_access | OK | 3 | Tidak tercatat |
| marketing_page_views | OK | 525 | Tidak tercatat |
| users | OK | 39 | Tidak tercatat |
| programs | OK | 6 | Tidak tercatat |
| batches | OK | 9 | Tidak tercatat |
| enrollments | OK | 59 | Tidak tercatat |

### 8.4 Skenario/probe RPC dan interpretasi Pass/Fail

JSON tidak memakai status Pass/Fail standar. Tabel berikut mempertahankan status asli dan menambahkan interpretasi terbatas, bukan mengubahnya menjadi hasil uji baru.

| Probe | Status asli | Hasil / interpretasi | Durasi |
| --- | --- | --- | --- |
| confirm_checkout_order | NOT_FOUND | PGRST202 pada signature p_admin_id,p_order_id. Probe gagal menemukan signature itu; belum membuktikan semua overload fungsi tidak ada. | Tidak tercatat |
| create_checkout_order | NOT_FOUND | PGRST202 pada tujuh parameter historis. Ada perbedaan kontrak dengan SQL lokal; perlu verifikasi signature aktual. | Tidak tercatat |
| attach_payment_proof | NOT_FOUND | Signature p_order_id,p_path tidak ditemukan di cache saat itu. Tidak ada bukti cukup untuk memastikan penyebabnya hanya mismatch. | Tidak tercatat |
| ensure_marketing_profile | EXISTS | P0001: Not authenticated. Membuktikan respons fungsi dengan penolakan, bukan login atau profil berhasil. | Tidak tercatat |
| sync_curriculum_lms_and_marketing | SUCCESS | Transport/RPC merespons, tetapi result.success=false dengan pesan program belum dipetakan. Tidak lulus secara bisnis. | Tidak tercatat |

Skrip memakai UUID dummy nol untuk beberapa probe. Pada `confirm_checkout_order`, pengujian historis mengirim `p_admin_id`, sedangkan action sekarang mengirim `p_order_id`, `p_batch_id`, `p_admin_notes`, dan `p_expires_at`. Error cache dapat disebabkan signature, belum terpasangnya fungsi, atau keadaan schema cache; tidak dapat dipilih satu penyebab pasti tanpa memeriksa database historis.

### 8.5 Storage, warning, dan daftar fitur teramati

| No. | Bucket yang benar-benar tercatat |
| --- | --- |
| 1 | task-submissions |
| 2 | materials |
| 3 | avatars |
| 4 | certificates |
| 5 | bulk-imports |
| 6 | portfolio-assets |
| 7 | certificate-templates |
| 8 | payment-proofs |

Skrip mencari `payment_proofs` dan `assignments`, sedangkan daftar aktual memuat `payment-proofs` dan `task-submissions`. Kode upload pembayaran memakai `payment-proofs`. Dengan demikian, dua warning nama tersebut tidak cukup untuk membuktikan upload aplikasi gagal. Keberadaan bucket juga belum membuktikan kebijakan upload/read-nya benar. Lima warning asli tetap disajikan, termasuk teks yang berpotensi menyesatkan, agar data audit tidak diubah diam-diam.

| No. | Warning asli |
| --- | --- |
| 1 | RPC Function confirm_checkout_order belum terpasang di database (PGRST202). |
| 2 | RPC Function create_checkout_order belum terpasang di database (PGRST202). |
| 3 | RPC Function attach_payment_proof belum terpasang di database (PGRST202). |
| 4 | Storage Bucket 'payment_proofs' TIDAK DITEMUKAN. Upload bukti bayar mungkin gagal jika bucket ini belum dibuat! |
| 5 | Storage Bucket 'assignments' TIDAK DITEMUKAN. Upload bukti bayar mungkin gagal jika bucket ini belum dibuat! |

Array `criticalIssues` adalah `[]`: skrip tidak menambahkan isu ke kategori itu. Nilai kosong ini tidak berarti aplikasi bebas risiko. Array `workingFeatures` berisi 21 pesan, termasuk klaim scanner bahwa sinkronisasi sukses; klaim tersebut harus dibaca bersama payload `success=false`. Semua pesan dipertahankan pada Lampiran B dengan rekening/kontak disamarkan.

### 8.6 Data order dan akses video

| ID order | Status | access_granted | Bukti bayar | created_at |
| --- | --- | --- | --- | --- |
| 75937566-0f95-4277-8058-e09cec4069c7 | paid | false | Ada path | 2026-10-12T07:56:31.998489+00:00 |
| 0b5214a4-cff9-4569-8b80-b90ab9c9783c | cancelled | false | null | 2026-10-12T07:56:21.755138+00:00 |
| 9dbd2fdc-1e84-4900-9ae2-100dd96ec560 | paid | false | Ada path | 2026-10-12T03:58:55.988627+00:00 |
| aaf0295a-d925-4540-93d2-2081527145e3 | paid | false | null | 2026-10-08T02:48:45.142377+00:00 |
| c9a3a95a-c6fa-4fdc-95bf-b29a9a8d3fce | pending | false | null | 2026-10-06T06:16:04.054597+00:00 |

| ID akses video | order_id | Tier | is_active | expires_at |
| --- | --- | --- | --- | --- |
| c8da70f2-722e-4686-a26a-8e94b7d7c3a7 | 23ad3958-8c51-4675-96f4-c13593ee2702 | expert | true | 2026-10-07T00:00:00+00:00 |
| 73502f80-8128-4e90-9266-4448c80a498a | aaf0295a-d925-4540-93d2-2081527145e3 | complete | true | 2026-10-10T00:00:00+00:00 |
| 3e028e5f-9102-4682-88e5-f563da957bf6 | 75937566-0f95-4277-8058-e09cec4069c7 | expert | true | 2027-01-12T00:00:00+00:00 |

Kelima order contoh terdiri atas tiga `paid`, satu `cancelled`, dan satu `pending`; seluruh contoh memiliki `access_granted=false`. Namun order `75937566-0f95-4277-8058-e09cec4069c7` juga muncul pada contoh `video_access` dengan `is_active=true` dan expiry Januari 2027. Ini membuktikan ada ketidaksesuaian indikator antar-record dalam snapshot, bukan membuktikan siswa pasti gagal atau pasti berhasil menonton. Akses end-to-end masih bergantung pada kebijakan, program, dan sesi.

Dua contoh akses lain bertanda aktif tetapi memiliki expiry 7 dan 10 Oktober 2026, lebih awal dari timestamp audit 15 Oktober. Artinya `is_active=true` saja tidak cukup untuk menghitung hak yang belum kedaluwarsa. Query beberapa sampel juga bukan rekonsiliasi penuh seluruh order/enrollment. Penyebab data tidak konsisten perlu ditelusuri melalui definisi fungsi/trigger dan jejak mutasi; tidak dapat dipastikan hanya dari JSON.

### 8.7 Kinerja dan cakupan keamanan

Kedua JSON tidak mencatat durasi, latensi, p95/p99, throughput, pemakaian CPU/RAM, LCP, CLS, INP, atau ukuran bundle. Nilai-nilai tersebut ditulis **tidak tersedia**, bukan nol. Timestamp satu laporan bukan waktu eksekusi; row count bukan benchmark. Tidak ada angka lulus/gagal suite lokal yang dapat dihitung secara sah dari inventaris operasi.

Service role pada audit dapat melewati RLS. Keberhasilan query administratif tidak menguji isolasi siswa, mentor, pembeli, atau pengguna anonim. Uji keamanan yang direkomendasikan harus memakai actor nyata/staging dengan peran berbeda dan memeriksa objek milik sendiri versus objek pengguna lain, termasuk RPC, storage, chat, sertifikat, serta portofolio publik.

## 9. EVALUASI DAN REKOMENDASI

### 9.1 Kekuatan sistem

Sistem memiliki cakupan domain yang luas: promosi, pembelian, pembelajaran, evaluasi, komunikasi, dan keluaran sertifikat berada dalam satu ekosistem. Pemisahan program standar dari batch membantu pengelolaan kurikulum, sementara pemetaan marketing-ke-LMS menjadi titik integrasi yang eksplisit. Komponen UI terpisah dan helper domain memberi dasar modularitas yang baik.

Pada area sensitif terlihat peningkatan kualitas berupa allowlist tier, verifikasi peran dari data server, pemeriksaan keanggotaan chat, consent publikasi, dan receipt konfirmasi pesanan. Hal tersebut lebih kuat daripada validasi visual saja. Namun laporan ini tidak memberikan skor kualitas atau menyatakan siap produksi penuh karena build, test, deployment, dan database aktual tidak diverifikasi.

### 9.2 Keterbatasan dan risiko utama

| Prioritas analitis | Temuan berbukti | Dampak potensial | Batas pembuktian |
| --- | --- | --- | --- |
| Tinggi | Kunci dan skor reguler berada di klien | Kerahasiaan soal dan integritas nilai | Belum dilakukan eksploitasi maupun pemeriksaan izin DB aktif. |
| Tinggi | Aksi konfirmasi bergantung kontrak SQL dan post-condition | Hasil ambigu/partial, hak tidak selaras | Audit lama dan source sekarang berbeda waktu; jangan menyimpulkan bug lama masih identik. |
| Menengah–tinggi | Peran dan fallback tier tidak seragam antar middleware/helper/layout | Redirect/akses tidak konsisten | Diperlukan uji aktor dan route, termasuk locale prefix. |
| Menengah | Tandai Selesai hanya state lokal | Progres hilang setelah refresh; gating tidak terbukti | Terbukti pada viewer yang diperiksa, bukan klaim semua progres LMS gagal. |
| Menengah | Tracker root dan error insert tidak diperiksa | Analitik campuran atau catatan hilang tanpa sinyal | Komposisi aktual 525 baris tidak tersedia. |
| Menengah | next hanya startsWith slash; headline HTML dinamis | Potensi redirect luar atau HTML tak aman | Perlu validasi input dan uji terkontrol; belum ada serangan berhasil. |
| Dokumentasi | hasil_uji.json dan 12 screenshot tidak tersedia | Bukti penerimaan/visual belum lengkap | Kekurangan dicatat terbuka; tidak diganti bukti fiktif. |

### 9.3 Rekomendasi pengembangan bertahap

**Tahap pertama — integritas evaluasi dan otorisasi.** Pindahkan penilaian kuis reguler ke action/RPC server yang memeriksa sesi, enrollment, kesempatan, deadline, dan identitas soal. Jangan mengirim `correct_answer` ke browser. Pembatasan harus menutup jalur tulis langsung yang memungkinkan nilai klien diterima; sekadar memindahkan UI ke server tanpa mengubah izin data belum memadai. Gunakan pola BNSP sebagai referensi, kemudian uji actor negatif dan race condition.

Satukan representasi peran serta validasi enrollment pada seluruh lapisan. Pisahkan akses video dari kelas dan pertahankan fail-closed untuk tier kosong/tidak dikenal. Validasi URL tujuan menggunakan origin yang sama dan larang awalan `//`; tinjau routing locale agar pemeriksaan proteksi tidak bergantung pada prefiks mentah yang keliru. Batasi service-role client ke helper server yang terverifikasi, tambahkan penjagaan impor server-only bila tepat, dan jangan menjadikan komentar sebagai mekanisme keamanan.

**Tahap kedua — konsistensi transaksi dan progres.** Cocokkan versi fungsi SQL yang diterapkan dengan kontrak action saat ini, termasuk parameter expiry dan hasil RPC. Jalankan rekonsiliasi staging untuk order, video_access, enrollment, dan provenance; periksa expiry selain is_active. SQL lokal sudah memiliki evolusi pengaturan access_granted, sehingga rekomendasinya bukan sekadar menambahkan flag sekali lagi, melainkan membuktikan versi aktif dan invariannya. Gunakan idempotency serta audit trail untuk operasi admin dan penanganan requires_review.

Implementasikan penyimpanan material_progress yang terotorisasi, muat ulang status dari server, dan hubungkan nextItem/gating dengan data nyata. Tombol selesai perlu memberi status pending/sukses/gagal berdasarkan hasil mutasi, bukan selalu menampilkan sukses lokal. Uji refresh, perpindahan akun, jaringan gagal, dan upaya menandai materi dari kelas lain.

**Tahap ketiga — observabilitas, performa, dan SEO.** Batasi pelacak ke rute marketing melalui layout atau filter yang sesuai, periksa hasil insert, dan pisahkan page view, sesi, klik CTA, lead, serta checkout. Tetapkan kebijakan retensi/consent yang sesuai kebutuhan organisasi. Ukur baseline performa secara terkontrol sebelum menyarankan cache, pagination, indeks, atau optimasi bundle; kandidat bottleneck adalah query berulang, halaman client besar, dan pengambilan relasi tanpa batas, tetapi bobot dampaknya belum diukur.

Perluas metadata program dengan canonical, alternate locale, Open Graph, sitemap, robots, dan structured data bila memang diperlukan. Pastikan optimasi tersebut akurat terhadap katalog dan status publik; jangan memasukkan data pembeli atau halaman privat ke indeks pencarian. Sanitasi headline HTML pada batas data yang tepat.

**Tahap keempat — pengujian dan dokumentasi penerimaan.** Selaraskan probe audit dengan signature RPC dan nama bucket yang benar. Pisahkan smoke test konektivitas, unit test/helper, pengujian integrasi transaksi, pengujian otorisasi lintas actor, serta E2E browser. Hasil yang dihasilkan kemudian dapat disimpan sebagai hasil_uji.json sungguhan dengan skenario, expected/actual, status, environment, timestamp, durasi, dan error yang disanitasi. Playwright merupakan kandidat E2E; bukan dependensi pengujian yang diklaim sudah terpasang pada proyek ini.

Lengkapi 12 screenshot yang belum tersedia dari staging berdata aman serta perbarui delapan gambar historis bila tampilan telah berubah. Hindari menambah gambar duplikat hanya untuk mencapai angka 20. Gunakan identitas sintetis, sembunyikan token, dan catat tanggal/versi tangkapan layar. Semua rekomendasi pada bab ini hanya usulan dan **tidak diterapkan pada kode aplikasi**.

### 9.4 Kesimpulan dan catatan verifikasi laporan

E17 Course memiliki fondasi integrasi marketing dan LMS yang nyata pada kode, tetapi kelengkapan halaman tidak sama dengan kesiapan operasional menyeluruh. Temuan paling konkret adalah perbedaan jalur evaluasi reguler dan BNSP, progres viewer yang belum persisten, kontrak akses bertingkat, serta kebutuhan membaca audit historis secara hati-hati. Hasil analisis harus dipakai sebagai dasar validasi bertahap, bukan sebagai pernyataan bahwa seluruh sistem sudah lulus.

Penyusunan awal dan pemulihan screenshot dikerjakan oleh coder; review dan koreksi akhir isi/statistik/diagram/format dilakukan oleh koordinator GPT. Verifikasi laporan mencakup perbandingan hash berkas lama, keberadaan gambar, kesesuaian inventaris JSON, dan integritas paket/XML DOCX. Verifikasi tersebut tidak menggantikan pengujian runtime aplikasi. Dokumen belum dirender melalui Microsoft Word/LibreOffice dalam sesi ini; validasi ZIP/XML tidak menjamin identitas pagination pada setiap versi Word. Empat visual diagram baru disertakan sebagai aset analitis dan tidak dihitung sebagai screenshot antarmuka.

## LAMPIRAN A — SELURUH INVENTARIS AUDIT STATIS

Tabel berikut memuat 191 entri asli `audit_results.json` dalam urutan sumber. Jalur dan nomor baris adalah nilai historis, bukan hasil pemindaian ulang. Semua kolom sumber dipertahankan.

| No. | file | line | table | op | env |
| --- | --- | --- | --- | --- | --- |
| 1 | app/(auth)/login/actions.ts | 30 | users | select | Server Action/Route |
| 2 | app/(dashboard)/admin/batches/create/page.tsx | 41 | users | select | Client |
| 3 | app/(dashboard)/admin/batches/create/page.tsx | 64 | batches | insert | Client |
| 4 | app/(dashboard)/admin/batches/create/page.tsx | 85 | batch_mentors | insert | Client |
| 5 | app/(dashboard)/admin/batches/page.tsx | 94 | batches | delete | Client |
| 6 | app/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx | 37 | certificates | select | Client |
| 7 | app/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx | 75 | batches | update | Client |
| 8 | app/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx | 169 | certificates | insert | Client |
| 9 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 125 | users | select | Client |
| 10 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 136 | batches | update | Client |
| 11 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 148 | batch_mentors | delete | Client |
| 12 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 149 | batch_mentors | insert | Client |
| 13 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 163 | sessions | update | Client |
| 14 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 186 | sessions | update | Client |
| 15 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 220 | sessions | insert | Client |
| 16 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 234 | sessions | delete | Client |
| 17 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 264 | sessions | insert | Client |
| 18 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 277 | enrollments | update | Client |
| 19 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 292 | users | select | Client |
| 20 | app/(dashboard)/admin/batches/[batchId]/page.tsx | 313 | enrollments | insert | Client |
| 21 | app/(dashboard)/admin/batches/[batchId]/sessions/[sessionId]/page.tsx | 78 | sessions | update | Client |
| 22 | app/(dashboard)/admin/batches/[batchId]/sessions/[sessionId]/page.tsx | 94 | sessions | update | Client |
| 23 | app/(dashboard)/admin/broadcast/actions.ts | 30 | users | select | Server Action/Route |
| 24 | app/(dashboard)/admin/broadcast/actions.ts | 56 | users | select | Server Action/Route |
| 25 | app/(dashboard)/admin/broadcast/actions.ts | 63 | users | select | Server Action/Route |
| 26 | app/(dashboard)/admin/broadcast/actions.ts | 67 | users | select | Server Action/Route |
| 27 | app/(dashboard)/admin/broadcast/actions.ts | 71 | users | select | Server Action/Route |
| 28 | app/(dashboard)/admin/broadcast/actions.ts | 104 | broadcasts | insert | Server Action/Route |
| 29 | app/(dashboard)/admin/broadcast/actions.ts | 127 | in_app_notifications | insert | Server Action/Route |
| 30 | app/(dashboard)/admin/certificates/page.tsx | 67 | certificates | select | Client |
| 31 | app/(dashboard)/admin/certificates/page.tsx | 99 | certificates | update | Client |
| 32 | app/(dashboard)/admin/helpdesk/actions.ts | 50 | helpdesk_messages | insert | Server Action/Route |
| 33 | app/(dashboard)/admin/helpdesk/actions.ts | 65 | helpdesk_tickets | update | Server Action/Route |
| 34 | app/(dashboard)/admin/helpdesk/actions.ts | 71 | helpdesk_tickets | update | Server Action/Route |
| 35 | app/(dashboard)/admin/helpdesk/actions.ts | 89 | helpdesk_tickets | update | Server Action/Route |
| 36 | app/(dashboard)/admin/marketing/actions.ts | 95 | marketing_content | update | Server Action/Route |
| 37 | app/(dashboard)/admin/marketing/actions.ts | 105 | marketing_content | insert | Server Action/Route |
| 38 | app/(dashboard)/admin/marketing/actions.ts | 151 | checkout_orders | insert | Server Action/Route |
| 39 | app/(dashboard)/admin/marketing/actions.ts | 186 | checkout_orders | select | Server Action/Route |
| 40 | app/(dashboard)/admin/marketing/actions.ts | 230 | checkout_orders | update | Server Action/Route |
| 41 | app/(dashboard)/admin/marketing/actions.ts | 255 | checkout_orders | select | Server Action/Route |
| 42 | app/(dashboard)/admin/marketing/actions.ts | 264 | checkout_orders | select | Server Action/Route |
| 43 | app/(dashboard)/admin/marketing/actions.ts | 309 | video_access | upsert | Server Action/Route |
| 44 | app/(dashboard)/admin/marketing/actions.ts | 329 | checkout_orders | update | Server Action/Route |
| 45 | app/(dashboard)/admin/marketing/actions.ts | 351 | video_access | update | Server Action/Route |
| 46 | app/(dashboard)/admin/marketing/actions.ts | 471 | payment_accounts | insert | Server Action/Route |
| 47 | app/(dashboard)/admin/marketing/actions.ts | 520 | payment_accounts | update | Server Action/Route |
| 48 | app/(dashboard)/admin/marketing/actions.ts | 542 | payment_accounts | delete | Server Action/Route |
| 49 | app/(dashboard)/admin/marketing/actions.ts | 586 | checkout_orders | update | Server Action/Route |
| 50 | app/(dashboard)/admin/marketing/leads-actions.ts | 55 | marketing_leads | update | Server Action/Route |
| 51 | app/(dashboard)/admin/marketing/leads-actions.ts | 70 | marketing_leads | insert | Server Action/Route |
| 52 | app/(dashboard)/admin/marketing/leads-actions.ts | 116 | marketing_leads | update | Server Action/Route |
| 53 | app/(dashboard)/admin/marketing/leads-actions.ts | 132 | marketing_leads | update | Server Action/Route |
| 54 | app/(dashboard)/admin/marketing/leads-actions.ts | 148 | marketing_leads | delete | Server Action/Route |
| 55 | app/(dashboard)/admin/marketing/manual-access/page.tsx | 25 | users | select | Client |
| 56 | app/(dashboard)/admin/marketing/program-actions.ts | 127 | marketing_programs | insert | Server Action/Route |
| 57 | app/(dashboard)/admin/marketing/program-actions.ts | 187 | marketing_programs | update | Server Action/Route |
| 58 | app/(dashboard)/admin/marketing/program-actions.ts | 206 | marketing_programs | delete | Server Action/Route |
| 59 | app/(dashboard)/admin/marketing/program-actions.ts | 241 | marketing_program_tiers | upsert | Server Action/Route |
| 60 | app/(dashboard)/admin/marketing/program-actions.ts | 282 | marketing_program_curriculum | insert | Server Action/Route |
| 61 | app/(dashboard)/admin/marketing/program-actions.ts | 318 | marketing_program_curriculum | update | Server Action/Route |
| 62 | app/(dashboard)/admin/marketing/program-actions.ts | 337 | marketing_program_curriculum | delete | Server Action/Route |
| 63 | app/(dashboard)/admin/mentors/actions.ts | 39 | users | update | Server Action/Route |
| 64 | app/(dashboard)/admin/mentors/actions.ts | 75 | batch_mentors | delete | Server Action/Route |
| 65 | app/(dashboard)/admin/mentors/actions.ts | 91 | batch_mentors | insert | Server Action/Route |
| 66 | app/(dashboard)/admin/mentors/actions.ts | 128 | batch_mentors | delete | Server Action/Route |
| 67 | app/(dashboard)/admin/mentors/actions.ts | 151 | users | select | Server Action/Route |
| 68 | app/(dashboard)/admin/mentors/page.tsx | 51 | users | select | Client |
| 69 | app/(dashboard)/admin/page.tsx | 95 | users | select | Client |
| 70 | app/(dashboard)/admin/page.tsx | 96 | users | select | Client |
| 71 | app/(dashboard)/admin/page.tsx | 154 | checkout_orders | select | Client |
| 72 | app/(dashboard)/admin/portfolios/actions.ts | 32 | users | select | Server Action/Route |
| 73 | app/(dashboard)/admin/portfolios/actions.ts | 36 | portfolio_projects | select | Server Action/Route |
| 74 | app/(dashboard)/admin/portfolios/actions.ts | 75 | users | select | Server Action/Route |
| 75 | app/(dashboard)/admin/portfolios/actions.ts | 79 | portfolio_projects | update | Server Action/Route |
| 76 | app/(dashboard)/admin/portfolios/actions.ts | 102 | users | select | Server Action/Route |
| 77 | app/(dashboard)/admin/portfolios/actions.ts | 106 | portfolio_projects | delete | Server Action/Route |
| 78 | app/(dashboard)/admin/programs/actions.ts | 14 | programs | insert | Server Action/Route |
| 79 | app/(dashboard)/admin/programs/actions.ts | 50 | programs | update | Server Action/Route |
| 80 | app/(dashboard)/admin/programs/actions.ts | 74 | programs | delete | Server Action/Route |
| 81 | app/(dashboard)/admin/programs/[programId]/page.tsx | 83 | program_sessions | delete | Client |
| 82 | app/(dashboard)/admin/programs/[programId]/page.tsx | 94 | program_sessions | insert | Client |
| 83 | app/(dashboard)/admin/reports/page.tsx | 103 | certificates | select | Client |
| 84 | app/(dashboard)/admin/reports/page.tsx | 210 | certificates | select | Client |
| 85 | app/(dashboard)/admin/settings/actions.ts | 58 | global_settings | select | Server Action/Route |
| 86 | app/(dashboard)/admin/settings/actions.ts | 80 | global_settings | upsert | Server Action/Route |
| 87 | app/(dashboard)/admin/students/actions.ts | 39 | enrollments | insert | Server Action/Route |
| 88 | app/(dashboard)/admin/students/import/actions.ts | 31 | bulk_import_jobs | insert | Server Action/Route |
| 89 | app/(dashboard)/admin/students/import/actions.ts | 50 | users | select | Server Action/Route |
| 90 | app/(dashboard)/admin/students/import/actions.ts | 88 | enrollments | insert | Server Action/Route |
| 91 | app/(dashboard)/admin/students/import/actions.ts | 114 | bulk_import_jobs | update | Server Action/Route |
| 92 | app/(dashboard)/admin/students/page.tsx | 176 | enrollments | update | Client |
| 93 | app/(dashboard)/admin/users/actions.ts | 10 | users | select | Server Action/Route |
| 94 | app/(dashboard)/admin/users/actions.ts | 75 | users | update | Server Action/Route |
| 95 | app/(dashboard)/admin/users/actions.ts | 97 | users | update | Server Action/Route |
| 96 | app/(dashboard)/admin/users/actions.ts | 163 | batch_mentors | delete | Server Action/Route |
| 97 | app/(dashboard)/admin/users/actions.ts | 179 | batch_mentors | insert | Server Action/Route |
| 98 | app/(dashboard)/layout.tsx | 29 | users | select | Client |
| 99 | app/(dashboard)/mentor/assignments/actions.ts | 91 | users | select | Server Action/Route |
| 100 | app/(dashboard)/mentor/assignments/actions.ts | 405 | manual_grades | select | Server Action/Route |
| 101 | app/(dashboard)/mentor/assignments/actions.ts | 414 | manual_grades | update | Server Action/Route |
| 102 | app/(dashboard)/mentor/assignments/actions.ts | 427 | manual_grades | insert | Server Action/Route |
| 103 | app/(dashboard)/mentor/assignments/actions.ts | 444 | task_submissions | update | Server Action/Route |
| 104 | app/(dashboard)/mentor/batches/[batchId]/page.tsx | 163 | sessions | insert | Client |
| 105 | app/(dashboard)/mentor/batches/[batchId]/page.tsx | 177 | tasks | insert | Client |
| 106 | app/(dashboard)/mentor/batches/[batchId]/page.tsx | 203 | tasks | delete | Client |
| 107 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 86 | attendances | select | Client |
| 108 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 111 | sessions | update | Client |
| 109 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 133 | materials | insert | Client |
| 110 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 157 | tasks | insert | Client |
| 111 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 194 | quizzes | insert | Client |
| 112 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 212 | tasks | update | Client |
| 113 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 247 | quizzes | update | Client |
| 114 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 262 | materials | delete | Client |
| 115 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 269 | tasks | delete | Client |
| 116 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 276 | quizzes | delete | Client |
| 117 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 289 | attendances | delete | Client |
| 118 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 299 | attendances | update | Client |
| 119 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx | 308 | attendances | insert | Client |
| 120 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/quiz-builder-client.tsx | 32 | quiz_questions | select | Client |
| 121 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/quiz-builder-client.tsx | 52 | quiz_questions | insert | Client |
| 122 | app/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/quiz-builder-client.tsx | 80 | quiz_questions | delete | Client |
| 123 | app/(dashboard)/mentor/helpdesk/actions.ts | 50 | helpdesk_tickets | insert | Server Action/Route |
| 124 | app/(dashboard)/mentor/helpdesk/actions.ts | 65 | helpdesk_messages | insert | Server Action/Route |
| 125 | app/(dashboard)/mentor/helpdesk/actions.ts | 92 | helpdesk_messages | insert | Server Action/Route |
| 126 | app/(dashboard)/mentor/helpdesk/actions.ts | 106 | helpdesk_tickets | update | Server Action/Route |
| 127 | app/(dashboard)/mentor/messages/actions.ts | 45 | chat_participants | select | Server Action/Route |
| 128 | app/(dashboard)/mentor/messages/actions.ts | 71 | messages | select | Server Action/Route |
| 129 | app/(dashboard)/mentor/messages/actions.ts | 80 | messages | select | Server Action/Route |
| 130 | app/(dashboard)/mentor/messages/actions.ts | 90 | chat_participants | select | Server Action/Route |
| 131 | app/(dashboard)/mentor/messages/actions.ts | 146 | messages | select | Server Action/Route |
| 132 | app/(dashboard)/mentor/messages/actions.ts | 167 | chat_participants | update | Server Action/Route |
| 133 | app/(dashboard)/mentor/messages/actions.ts | 194 | messages | insert | Server Action/Route |
| 134 | app/(dashboard)/mentor/messages/actions.ts | 208 | chat_participants | update | Server Action/Route |
| 135 | app/(dashboard)/mentor/messages/actions.ts | 280 | chat_participants | select | Server Action/Route |
| 136 | app/(dashboard)/mentor/messages/actions.ts | 289 | chat_participants | select | Server Action/Route |
| 137 | app/(dashboard)/mentor/messages/actions.ts | 305 | chat_rooms | insert | Server Action/Route |
| 138 | app/(dashboard)/mentor/messages/actions.ts | 312 | chat_participants | insert | Server Action/Route |
| 139 | app/(dashboard)/mentor/messages/actions.ts | 275 | RPC: get_direct_room_id | rpc | Server |
| 140 | app/(dashboard)/mentor/page.tsx | 186 | in_app_notifications | update | Client |
| 141 | app/(dashboard)/mentor/portfolio-review/actions.ts | 42 | portfolio_projects | select | Server Action/Route |
| 142 | app/(dashboard)/mentor/portfolio-review/actions.ts | 87 | portfolio_projects | update | Server Action/Route |
| 143 | app/(dashboard)/mentor/projects/actions.ts | 91 | users | select | Server Action/Route |
| 144 | app/(dashboard)/mentor/projects/actions.ts | 406 | manual_grades | select | Server Action/Route |
| 145 | app/(dashboard)/mentor/projects/actions.ts | 415 | manual_grades | update | Server Action/Route |
| 146 | app/(dashboard)/mentor/projects/actions.ts | 428 | manual_grades | insert | Server Action/Route |
| 147 | app/(dashboard)/mentor/projects/actions.ts | 445 | task_submissions | update | Server Action/Route |
| 148 | app/(dashboard)/mentor/quizzes/actions.ts | 14 | quiz_attempts | select | Server Action/Route |
| 149 | app/(dashboard)/siswa/assignments/page.tsx | 165 | task_submissions | insert | Client |
| 150 | app/(dashboard)/siswa/assignments/[assignmentId]/page.tsx | 104 | task_submissions | insert | Client |
| 151 | app/(dashboard)/siswa/certificates/page.tsx | 43 | certificates | select | Client |
| 152 | app/(dashboard)/siswa/courses/page.tsx | 64 | attendances | select | Client |
| 153 | app/(dashboard)/siswa/courses/page.tsx | 101 | attendances | insert | Client |
| 154 | app/(dashboard)/siswa/helpdesk/actions.ts | 50 | helpdesk_tickets | insert | Server Action/Route |
| 155 | app/(dashboard)/siswa/helpdesk/actions.ts | 65 | helpdesk_messages | insert | Server Action/Route |
| 156 | app/(dashboard)/siswa/helpdesk/actions.ts | 92 | helpdesk_messages | insert | Server Action/Route |
| 157 | app/(dashboard)/siswa/helpdesk/actions.ts | 106 | helpdesk_tickets | update | Server Action/Route |
| 158 | app/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx | 31 | materials | select | Client |
| 159 | app/(dashboard)/siswa/messages/actions.ts | 44 | chat_participants | select | Server Action/Route |
| 160 | app/(dashboard)/siswa/messages/actions.ts | 70 | messages | select | Server Action/Route |
| 161 | app/(dashboard)/siswa/messages/actions.ts | 79 | messages | select | Server Action/Route |
| 162 | app/(dashboard)/siswa/messages/actions.ts | 89 | chat_participants | select | Server Action/Route |
| 163 | app/(dashboard)/siswa/messages/actions.ts | 145 | messages | select | Server Action/Route |
| 164 | app/(dashboard)/siswa/messages/actions.ts | 166 | chat_participants | update | Server Action/Route |
| 165 | app/(dashboard)/siswa/messages/actions.ts | 193 | messages | insert | Server Action/Route |
| 166 | app/(dashboard)/siswa/messages/actions.ts | 207 | chat_participants | update | Server Action/Route |
| 167 | app/(dashboard)/siswa/messages/actions.ts | 268 | chat_participants | select | Server Action/Route |
| 168 | app/(dashboard)/siswa/messages/actions.ts | 277 | chat_participants | select | Server Action/Route |
| 169 | app/(dashboard)/siswa/messages/actions.ts | 293 | chat_rooms | insert | Server Action/Route |
| 170 | app/(dashboard)/siswa/messages/actions.ts | 300 | chat_participants | insert | Server Action/Route |
| 171 | app/(dashboard)/siswa/page.tsx | 74 | checkout_orders | select | Client |
| 172 | app/(dashboard)/siswa/page.tsx | 159 | attendances | select | Client |
| 173 | app/(dashboard)/siswa/page.tsx | 333 | in_app_notifications | update | Client |
| 174 | app/(dashboard)/siswa/portfolio/actions.ts | 35 | portfolio_projects | select | Server Action/Route |
| 175 | app/(dashboard)/siswa/portfolio/actions.ts | 79 | portfolio_projects | insert | Server Action/Route |
| 176 | app/(dashboard)/siswa/portfolio/actions.ts | 113 | portfolio_projects | update | Server Action/Route |
| 177 | app/(dashboard)/siswa/portfolio/actions.ts | 144 | portfolio_projects | delete | Server Action/Route |
| 178 | app/(dashboard)/siswa/portfolio/actions.ts | 169 | portfolio_projects | update | Server Action/Route |
| 179 | app/(dashboard)/siswa/projects/page.tsx | 165 | task_submissions | insert | Client |
| 180 | app/(dashboard)/siswa/projects/[projectId]/page.tsx | 104 | task_submissions | insert | Client |
| 181 | app/(dashboard)/siswa/quiz/[quizId]/page.tsx | 56 | quiz_questions | select | Client |
| 182 | app/(dashboard)/siswa/quiz/[quizId]/page.tsx | 76 | quiz_attempts | select | Client |
| 183 | app/(dashboard)/siswa/quiz/[quizId]/page.tsx | 109 | quiz_attempts | insert | Client |
| 184 | app/portfolio/[username]/page.tsx | 40 | users | select | Client |
| 185 | app/portfolio/[username]/page.tsx | 64 | certificates | select | Client |
| 186 | app/verify/[certId]/page.tsx | 53 | certificates | select | Client |
| 187 | components/layout/topbar.tsx | 84 | in_app_notifications | update | Client |
| 188 | components/marketing/sections/CheckoutLoginModal.tsx | 50 | users | upsert | Client |
| 189 | components/marketing/sections/VideoGallery.tsx | 180 | RPC: get_program_materials | rpc | Client |
| 190 | utils/supabase/middleware.ts | 52 | users | select | Server |
| 191 | utils/supabase/middleware.ts | 68 | users | select | Server |

## LAMPIRAN B — SELURUH ATRIBUT AUDIT MARKETING

Tabel path–value berikut mempertahankan seluruh nilai daun dan kontainer kosong `audit_marketing_live_report.json`, termasuk sampleCols, hasil RPC, contoh order/akses, criticalIssues, warnings, serta workingFeatures. Boolean dan null ditulis dengan bentuk JSON yang benar. String dipertahankan, kecuali nomor rekening/kontak operasional pada pesan workingFeatures yang disamarkan menjadi `[REKENING_DISAMARKAN]` dan `[KONTAK_DISAMARKAN]`. Nama kolom, timestamp, serta ID teknis dipertahankan untuk keterlacakan; laporan ini tidak memuat kredensial lingkungan atau token reset.

| No. | Path atribut | Nilai |
| --- | --- | --- |
| 1 | `timestamp` | `2026-10-15T07:31:39.299Z` |
| 2 | `tableAudits.marketing_programs.status` | `OK` |
| 3 | `tableAudits.marketing_programs.rowCount` | `2` |
| 4 | `tableAudits.marketing_programs.sampleCols[0]` | `id` |
| 5 | `tableAudits.marketing_programs.sampleCols[1]` | `slug` |
| 6 | `tableAudits.marketing_programs.sampleCols[2]` | `name` |
| 7 | `tableAudits.marketing_programs.sampleCols[3]` | `short_name` |
| 8 | `tableAudits.marketing_programs.sampleCols[4]` | `description` |
| 9 | `tableAudits.marketing_programs.sampleCols[5]` | `sessions_count` |
| 10 | `tableAudits.marketing_programs.sampleCols[6]` | `modules_count` |
| 11 | `tableAudits.marketing_programs.sampleCols[7]` | `rating` |
| 12 | `tableAudits.marketing_programs.sampleCols[8]` | `students_count` |
| 13 | `tableAudits.marketing_programs.sampleCols[9]` | `thumbnail_text` |
| 14 | `tableAudits.marketing_programs.sampleCols[10]` | `is_active` |
| 15 | `tableAudits.marketing_programs.sampleCols[11]` | `sort_order` |
| 16 | `tableAudits.marketing_programs.sampleCols[12]` | `created_at` |
| 17 | `tableAudits.marketing_programs.sampleCols[13]` | `updated_at` |
| 18 | `tableAudits.marketing_programs.sampleCols[14]` | `updated_by` |
| 19 | `tableAudits.marketing_programs.sampleCols[15]` | `is_flagship` |
| 20 | `tableAudits.marketing_programs.sampleCols[16]` | `lms_program_id` |
| 21 | `tableAudits.marketing_program_tiers.status` | `OK` |
| 22 | `tableAudits.marketing_program_tiers.rowCount` | `6` |
| 23 | `tableAudits.marketing_program_tiers.sampleCols[0]` | `id` |
| 24 | `tableAudits.marketing_program_tiers.sampleCols[1]` | `program_id` |
| 25 | `tableAudits.marketing_program_tiers.sampleCols[2]` | `tier_type` |
| 26 | `tableAudits.marketing_program_tiers.sampleCols[3]` | `label` |
| 27 | `tableAudits.marketing_program_tiers.sampleCols[4]` | `price` |
| 28 | `tableAudits.marketing_program_tiers.sampleCols[5]` | `original_price` |
| 29 | `tableAudits.marketing_program_tiers.sampleCols[6]` | `is_popular` |
| 30 | `tableAudits.marketing_program_tiers.sampleCols[7]` | `is_active` |
| 31 | `tableAudits.marketing_program_tiers.sampleCols[8]` | `sort_order` |
| 32 | `tableAudits.marketing_program_tiers.sampleCols[9]` | `features` |
| 33 | `tableAudits.marketing_program_tiers.sampleCols[10]` | `excludes` |
| 34 | `tableAudits.marketing_program_tiers.sampleCols[11]` | `created_at` |
| 35 | `tableAudits.marketing_program_tiers.sampleCols[12]` | `updated_at` |
| 36 | `tableAudits.marketing_program_curriculum.status` | `OK` |
| 37 | `tableAudits.marketing_program_curriculum.rowCount` | `13` |
| 38 | `tableAudits.marketing_program_curriculum.sampleCols[0]` | `id` |
| 39 | `tableAudits.marketing_program_curriculum.sampleCols[1]` | `program_id` |
| 40 | `tableAudits.marketing_program_curriculum.sampleCols[2]` | `title` |
| 41 | `tableAudits.marketing_program_curriculum.sampleCols[3]` | `description` |
| 42 | `tableAudits.marketing_program_curriculum.sampleCols[4]` | `duration` |
| 43 | `tableAudits.marketing_program_curriculum.sampleCols[5]` | `sort_order` |
| 44 | `tableAudits.marketing_program_curriculum.sampleCols[6]` | `created_at` |
| 45 | `tableAudits.marketing_program_curriculum.sampleCols[7]` | `updated_at` |
| 46 | `tableAudits.marketing_program_curriculum.sampleCols[8]` | `video_url` |
| 47 | `tableAudits.marketing_program_curriculum.sampleCols[9]` | `preview_video_url` |
| 48 | `tableAudits.marketing_program_curriculum.sampleCols[10]` | `access_tiers` |
| 49 | `tableAudits.marketing_program_curriculum.sampleCols[11]` | `program_session_id` |
| 50 | `tableAudits.marketing_leads.status` | `OK` |
| 51 | `tableAudits.marketing_leads.rowCount` | `0` |
| 52 | `tableAudits.marketing_leads.sampleCols` | `[]` |
| 53 | `tableAudits.checkout_orders.status` | `OK` |
| 54 | `tableAudits.checkout_orders.rowCount` | `9` |
| 55 | `tableAudits.checkout_orders.sampleCols[0]` | `id` |
| 56 | `tableAudits.checkout_orders.sampleCols[1]` | `user_id` |
| 57 | `tableAudits.checkout_orders.sampleCols[2]` | `program_id` |
| 58 | `tableAudits.checkout_orders.sampleCols[3]` | `program_name` |
| 59 | `tableAudits.checkout_orders.sampleCols[4]` | `tier_type` |
| 60 | `tableAudits.checkout_orders.sampleCols[5]` | `tier_label` |
| 61 | `tableAudits.checkout_orders.sampleCols[6]` | `amount` |
| 62 | `tableAudits.checkout_orders.sampleCols[7]` | `payment_method` |
| 63 | `tableAudits.checkout_orders.sampleCols[8]` | `status` |
| 64 | `tableAudits.checkout_orders.sampleCols[9]` | `notes` |
| 65 | `tableAudits.checkout_orders.sampleCols[10]` | `admin_notes` |
| 66 | `tableAudits.checkout_orders.sampleCols[11]` | `confirmed_by` |
| 67 | `tableAudits.checkout_orders.sampleCols[12]` | `confirmed_at` |
| 68 | `tableAudits.checkout_orders.sampleCols[13]` | `created_at` |
| 69 | `tableAudits.checkout_orders.sampleCols[14]` | `updated_at` |
| 70 | `tableAudits.checkout_orders.sampleCols[15]` | `lead_id` |
| 71 | `tableAudits.checkout_orders.sampleCols[16]` | `payment_proof_url` |
| 72 | `tableAudits.checkout_orders.sampleCols[17]` | `rejected_reason` |
| 73 | `tableAudits.checkout_orders.sampleCols[18]` | `access_granted` |
| 74 | `tableAudits.checkout_orders.sampleCols[19]` | `access_granted_at` |
| 75 | `tableAudits.payment_accounts.status` | `OK` |
| 76 | `tableAudits.payment_accounts.rowCount` | `2` |
| 77 | `tableAudits.payment_accounts.sampleCols[0]` | `id` |
| 78 | `tableAudits.payment_accounts.sampleCols[1]` | `method_type` |
| 79 | `tableAudits.payment_accounts.sampleCols[2]` | `provider_name` |
| 80 | `tableAudits.payment_accounts.sampleCols[3]` | `account_number` |
| 81 | `tableAudits.payment_accounts.sampleCols[4]` | `account_holder` |
| 82 | `tableAudits.payment_accounts.sampleCols[5]` | `instructions` |
| 83 | `tableAudits.payment_accounts.sampleCols[6]` | `is_active` |
| 84 | `tableAudits.payment_accounts.sampleCols[7]` | `sort_order` |
| 85 | `tableAudits.payment_accounts.sampleCols[8]` | `created_at` |
| 86 | `tableAudits.payment_accounts.sampleCols[9]` | `updated_at` |
| 87 | `tableAudits.payment_accounts.sampleCols[10]` | `created_by` |
| 88 | `tableAudits.video_access.status` | `OK` |
| 89 | `tableAudits.video_access.rowCount` | `3` |
| 90 | `tableAudits.video_access.sampleCols[0]` | `id` |
| 91 | `tableAudits.video_access.sampleCols[1]` | `user_id` |
| 92 | `tableAudits.video_access.sampleCols[2]` | `program_id` |
| 93 | `tableAudits.video_access.sampleCols[3]` | `tier` |
| 94 | `tableAudits.video_access.sampleCols[4]` | `order_id` |
| 95 | `tableAudits.video_access.sampleCols[5]` | `granted_by` |
| 96 | `tableAudits.video_access.sampleCols[6]` | `granted_at` |
| 97 | `tableAudits.video_access.sampleCols[7]` | `is_active` |
| 98 | `tableAudits.video_access.sampleCols[8]` | `notes` |
| 99 | `tableAudits.video_access.sampleCols[9]` | `expires_at` |
| 100 | `tableAudits.marketing_page_views.status` | `OK` |
| 101 | `tableAudits.marketing_page_views.rowCount` | `525` |
| 102 | `tableAudits.marketing_page_views.sampleCols[0]` | `id` |
| 103 | `tableAudits.marketing_page_views.sampleCols[1]` | `path` |
| 104 | `tableAudits.marketing_page_views.sampleCols[2]` | `user_id` |
| 105 | `tableAudits.marketing_page_views.sampleCols[3]` | `session_id` |
| 106 | `tableAudits.marketing_page_views.sampleCols[4]` | `created_at` |
| 107 | `tableAudits.users.status` | `OK` |
| 108 | `tableAudits.users.rowCount` | `39` |
| 109 | `tableAudits.users.sampleCols[0]` | `id` |
| 110 | `tableAudits.users.sampleCols[1]` | `email` |
| 111 | `tableAudits.users.sampleCols[2]` | `full_name` |
| 112 | `tableAudits.users.sampleCols[3]` | `role` |
| 113 | `tableAudits.users.sampleCols[4]` | `avatar_url` |
| 114 | `tableAudits.users.sampleCols[5]` | `created_at` |
| 115 | `tableAudits.users.sampleCols[6]` | `username` |
| 116 | `tableAudits.users.sampleCols[7]` | `tagline` |
| 117 | `tableAudits.users.sampleCols[8]` | `bio` |
| 118 | `tableAudits.users.sampleCols[9]` | `portfolio_status` |
| 119 | `tableAudits.users.sampleCols[10]` | `phone` |
| 120 | `tableAudits.users.sampleCols[11]` | `domicile` |
| 121 | `tableAudits.users.sampleCols[12]` | `birth_date` |
| 122 | `tableAudits.users.sampleCols[13]` | `institution` |
| 123 | `tableAudits.programs.status` | `OK` |
| 124 | `tableAudits.programs.rowCount` | `6` |
| 125 | `tableAudits.programs.sampleCols[0]` | `id` |
| 126 | `tableAudits.programs.sampleCols[1]` | `name` |
| 127 | `tableAudits.programs.sampleCols[2]` | `description` |
| 128 | `tableAudits.programs.sampleCols[3]` | `is_active` |
| 129 | `tableAudits.programs.sampleCols[4]` | `created_at` |
| 130 | `tableAudits.batches.status` | `OK` |
| 131 | `tableAudits.batches.rowCount` | `9` |
| 132 | `tableAudits.batches.sampleCols[0]` | `id` |
| 133 | `tableAudits.batches.sampleCols[1]` | `program_id` |
| 134 | `tableAudits.batches.sampleCols[2]` | `name` |
| 135 | `tableAudits.batches.sampleCols[3]` | `start_date` |
| 136 | `tableAudits.batches.sampleCols[4]` | `end_date` |
| 137 | `tableAudits.batches.sampleCols[5]` | `timezone` |
| 138 | `tableAudits.batches.sampleCols[6]` | `quiz_weight` |
| 139 | `tableAudits.batches.sampleCols[7]` | `task_weight` |
| 140 | `tableAudits.batches.sampleCols[8]` | `created_at` |
| 141 | `tableAudits.batches.sampleCols[9]` | `status` |
| 142 | `tableAudits.batches.sampleCols[10]` | `certificate_template_url` |
| 143 | `tableAudits.enrollments.status` | `OK` |
| 144 | `tableAudits.enrollments.rowCount` | `59` |
| 145 | `tableAudits.enrollments.sampleCols[0]` | `id` |
| 146 | `tableAudits.enrollments.sampleCols[1]` | `user_id` |
| 147 | `tableAudits.enrollments.sampleCols[2]` | `batch_id` |
| 148 | `tableAudits.enrollments.sampleCols[3]` | `status` |
| 149 | `tableAudits.enrollments.sampleCols[4]` | `status_reason` |
| 150 | `tableAudits.enrollments.sampleCols[5]` | `final_grade` |
| 151 | `tableAudits.enrollments.sampleCols[6]` | `attendance_percentage` |
| 152 | `tableAudits.enrollments.sampleCols[7]` | `created_at` |
| 153 | `tableAudits.enrollments.sampleCols[8]` | `enrollment_source` |
| 154 | `tableAudits.enrollments.sampleCols[9]` | `checkout_order_id` |
| 155 | `rpcAudits.confirm_checkout_order.status` | `NOT_FOUND` |
| 156 | `rpcAudits.confirm_checkout_order.error` | `Could not find the function public.confirm_checkout_order(p_admin_id, p_order_id) in the schema cache` |
| 157 | `rpcAudits.create_checkout_order.status` | `NOT_FOUND` |
| 158 | `rpcAudits.create_checkout_order.error` | `Could not find the function public.create_checkout_order(p_amount, p_guest_email, p_guest_name, p_guest_phone, p_program_id, p_tier, p_user_id) in the schema cache` |
| 159 | `rpcAudits.attach_payment_proof.status` | `NOT_FOUND` |
| 160 | `rpcAudits.attach_payment_proof.error` | `Could not find the function public.attach_payment_proof(p_order_id, p_path) in the schema cache` |
| 161 | `rpcAudits.ensure_marketing_profile.status` | `EXISTS` |
| 162 | `rpcAudits.ensure_marketing_profile.code` | `P0001` |
| 163 | `rpcAudits.ensure_marketing_profile.message` | `Not authenticated` |
| 164 | `rpcAudits.sync_curriculum_lms_and_marketing.status` | `SUCCESS` |
| 165 | `rpcAudits.sync_curriculum_lms_and_marketing.result.error` | `Program marketing belum dipetakan ke program LMS (lms_program_id kosong)` |
| 166 | `rpcAudits.sync_curriculum_lms_and_marketing.result.success` | `false` |
| 167 | `storageAudits.buckets[0]` | `task-submissions` |
| 168 | `storageAudits.buckets[1]` | `materials` |
| 169 | `storageAudits.buckets[2]` | `avatars` |
| 170 | `storageAudits.buckets[3]` | `certificates` |
| 171 | `storageAudits.buckets[4]` | `bulk-imports` |
| 172 | `storageAudits.buckets[5]` | `portfolio-assets` |
| 173 | `storageAudits.buckets[6]` | `certificate-templates` |
| 174 | `storageAudits.buckets[7]` | `payment-proofs` |
| 175 | `businessLogicAudits.recentOrders[0].id` | `75937566-0f95-4277-8058-e09cec4069c7` |
| 176 | `businessLogicAudits.recentOrders[0].status` | `paid` |
| 177 | `businessLogicAudits.recentOrders[0].user_id` | `0f930f54-a3cf-4f3f-8824-f9f4ebb86552` |
| 178 | `businessLogicAudits.recentOrders[0].lead_id` | `null` |
| 179 | `businessLogicAudits.recentOrders[0].access_granted` | `false` |
| 180 | `businessLogicAudits.recentOrders[0].payment_proof_url` | `0f930f54-a3cf-4f3f-8824-f9f4ebb86552/75937566-0f95-4277-8058-e09cec4069c7_1791792892465.png` |
| 181 | `businessLogicAudits.recentOrders[0].created_at` | `2026-10-12T07:56:31.998489+00:00` |
| 182 | `businessLogicAudits.recentOrders[1].id` | `0b5214a4-cff9-4569-8b80-b90ab9c9783c` |
| 183 | `businessLogicAudits.recentOrders[1].status` | `cancelled` |
| 184 | `businessLogicAudits.recentOrders[1].user_id` | `0f930f54-a3cf-4f3f-8824-f9f4ebb86552` |
| 185 | `businessLogicAudits.recentOrders[1].lead_id` | `null` |
| 186 | `businessLogicAudits.recentOrders[1].access_granted` | `false` |
| 187 | `businessLogicAudits.recentOrders[1].payment_proof_url` | `null` |
| 188 | `businessLogicAudits.recentOrders[1].created_at` | `2026-10-12T07:56:21.755138+00:00` |
| 189 | `businessLogicAudits.recentOrders[2].id` | `9dbd2fdc-1e84-4900-9ae2-100dd96ec560` |
| 190 | `businessLogicAudits.recentOrders[2].status` | `paid` |
| 191 | `businessLogicAudits.recentOrders[2].user_id` | `0f930f54-a3cf-4f3f-8824-f9f4ebb86552` |
| 192 | `businessLogicAudits.recentOrders[2].lead_id` | `null` |
| 193 | `businessLogicAudits.recentOrders[2].access_granted` | `false` |
| 194 | `businessLogicAudits.recentOrders[2].payment_proof_url` | `0f930f54-a3cf-4f3f-8824-f9f4ebb86552/9dbd2fdc-1e84-4900-9ae2-100dd96ec560_1791778571532.png` |
| 195 | `businessLogicAudits.recentOrders[2].created_at` | `2026-10-12T03:58:55.988627+00:00` |
| 196 | `businessLogicAudits.recentOrders[3].id` | `aaf0295a-d925-4540-93d2-2081527145e3` |
| 197 | `businessLogicAudits.recentOrders[3].status` | `paid` |
| 198 | `businessLogicAudits.recentOrders[3].user_id` | `fc459033-165f-4001-99d1-9365a0a1ab99` |
| 199 | `businessLogicAudits.recentOrders[3].lead_id` | `null` |
| 200 | `businessLogicAudits.recentOrders[3].access_granted` | `false` |
| 201 | `businessLogicAudits.recentOrders[3].payment_proof_url` | `null` |
| 202 | `businessLogicAudits.recentOrders[3].created_at` | `2026-10-08T02:48:45.142377+00:00` |
| 203 | `businessLogicAudits.recentOrders[4].id` | `c9a3a95a-c6fa-4fdc-95bf-b29a9a8d3fce` |
| 204 | `businessLogicAudits.recentOrders[4].status` | `pending` |
| 205 | `businessLogicAudits.recentOrders[4].user_id` | `fa1106cb-6bd9-4c5e-a720-66b9fc1633c8` |
| 206 | `businessLogicAudits.recentOrders[4].lead_id` | `null` |
| 207 | `businessLogicAudits.recentOrders[4].access_granted` | `false` |
| 208 | `businessLogicAudits.recentOrders[4].payment_proof_url` | `null` |
| 209 | `businessLogicAudits.recentOrders[4].created_at` | `2026-10-06T06:16:04.054597+00:00` |
| 210 | `businessLogicAudits.sampleVideoAccess[0].id` | `c8da70f2-722e-4686-a26a-8e94b7d7c3a7` |
| 211 | `businessLogicAudits.sampleVideoAccess[0].user_id` | `bc0dac57-7449-430c-89ff-72598919c68a` |
| 212 | `businessLogicAudits.sampleVideoAccess[0].program_id` | `8e6755ce-3e29-4042-aa63-c35559e57c03` |
| 213 | `businessLogicAudits.sampleVideoAccess[0].tier` | `expert` |
| 214 | `businessLogicAudits.sampleVideoAccess[0].order_id` | `23ad3958-8c51-4675-96f4-c13593ee2702` |
| 215 | `businessLogicAudits.sampleVideoAccess[0].granted_by` | `bc0dac57-7449-430c-89ff-72598919c68a` |
| 216 | `businessLogicAudits.sampleVideoAccess[0].granted_at` | `2026-10-06T07:54:53.312+00:00` |
| 217 | `businessLogicAudits.sampleVideoAccess[0].is_active` | `true` |
| 218 | `businessLogicAudits.sampleVideoAccess[0].notes` | `Diberikan secara manual oleh Admin melalui form` |
| 219 | `businessLogicAudits.sampleVideoAccess[0].expires_at` | `2026-10-07T00:00:00+00:00` |
| 220 | `businessLogicAudits.sampleVideoAccess[1].id` | `73502f80-8128-4e90-9266-4448c80a498a` |
| 221 | `businessLogicAudits.sampleVideoAccess[1].user_id` | `fc459033-165f-4001-99d1-9365a0a1ab99` |
| 222 | `businessLogicAudits.sampleVideoAccess[1].program_id` | `8e6755ce-3e29-4042-aa63-c35559e57c03` |
| 223 | `businessLogicAudits.sampleVideoAccess[1].tier` | `complete` |
| 224 | `businessLogicAudits.sampleVideoAccess[1].order_id` | `aaf0295a-d925-4540-93d2-2081527145e3` |
| 225 | `businessLogicAudits.sampleVideoAccess[1].granted_by` | `bc0dac57-7449-430c-89ff-72598919c68a` |
| 226 | `businessLogicAudits.sampleVideoAccess[1].granted_at` | `2026-10-08T04:28:55.4+00:00` |
| 227 | `businessLogicAudits.sampleVideoAccess[1].is_active` | `true` |
| 228 | `businessLogicAudits.sampleVideoAccess[1].notes` | `Diberikan secara manual oleh Admin melalui form` |
| 229 | `businessLogicAudits.sampleVideoAccess[1].expires_at` | `2026-10-10T00:00:00+00:00` |
| 230 | `businessLogicAudits.sampleVideoAccess[2].id` | `3e028e5f-9102-4682-88e5-f563da957bf6` |
| 231 | `businessLogicAudits.sampleVideoAccess[2].user_id` | `0f930f54-a3cf-4f3f-8824-f9f4ebb86552` |
| 232 | `businessLogicAudits.sampleVideoAccess[2].program_id` | `8e6755ce-3e29-4042-aa63-c35559e57c03` |
| 233 | `businessLogicAudits.sampleVideoAccess[2].tier` | `expert` |
| 234 | `businessLogicAudits.sampleVideoAccess[2].order_id` | `75937566-0f95-4277-8058-e09cec4069c7` |
| 235 | `businessLogicAudits.sampleVideoAccess[2].granted_by` | `bc0dac57-7449-430c-89ff-72598919c68a` |
| 236 | `businessLogicAudits.sampleVideoAccess[2].granted_at` | `2026-10-12T09:57:04.756+00:00` |
| 237 | `businessLogicAudits.sampleVideoAccess[2].is_active` | `true` |
| 238 | `businessLogicAudits.sampleVideoAccess[2].notes` | `Auto-granted when order status updated to paid` |
| 239 | `businessLogicAudits.sampleVideoAccess[2].expires_at` | `2027-01-12T00:00:00+00:00` |
| 240 | `criticalIssues` | `[]` |
| 241 | `warnings[0]` | `RPC Function confirm_checkout_order belum terpasang di database (PGRST202).` |
| 242 | `warnings[1]` | `RPC Function create_checkout_order belum terpasang di database (PGRST202).` |
| 243 | `warnings[2]` | `RPC Function attach_payment_proof belum terpasang di database (PGRST202).` |
| 244 | `warnings[3]` | `Storage Bucket 'payment_proofs' TIDAK DITEMUKAN. Upload bukti bayar mungkin gagal jika bucket ini belum dibuat!` |
| 245 | `warnings[4]` | `Storage Bucket 'assignments' TIDAK DITEMUKAN. Upload bukti bayar mungkin gagal jika bucket ini belum dibuat!` |
| 246 | `workingFeatures[0]` | `Tabel marketing_programs aktif dan dapat diakses (Total 2 baris).` |
| 247 | `workingFeatures[1]` | `Tabel marketing_program_tiers aktif dan dapat diakses (Total 6 baris).` |
| 248 | `workingFeatures[2]` | `Tabel marketing_program_curriculum aktif dan dapat diakses (Total 13 baris).` |
| 249 | `workingFeatures[3]` | `Tabel marketing_leads aktif dan dapat diakses (Total 0 baris).` |
| 250 | `workingFeatures[4]` | `Tabel checkout_orders aktif dan dapat diakses (Total 9 baris).` |
| 251 | `workingFeatures[5]` | `Tabel payment_accounts aktif dan dapat diakses (Total 2 baris).` |
| 252 | `workingFeatures[6]` | `Tabel video_access aktif dan dapat diakses (Total 3 baris).` |
| 253 | `workingFeatures[7]` | `Tabel marketing_page_views aktif dan dapat diakses (Total 525 baris).` |
| 254 | `workingFeatures[8]` | `Tabel users aktif dan dapat diakses (Total 39 baris).` |
| 255 | `workingFeatures[9]` | `Tabel programs aktif dan dapat diakses (Total 6 baris).` |
| 256 | `workingFeatures[10]` | `Tabel batches aktif dan dapat diakses (Total 9 baris).` |
| 257 | `workingFeatures[11]` | `Tabel enrollments aktif dan dapat diakses (Total 59 baris).` |
| 258 | `workingFeatures[12]` | `RPC Function ensure_marketing_profile terpasang di database.` |
| 259 | `workingFeatures[13]` | `RPC Function sync_curriculum_lms_and_marketing sukses dieksekusi.` |
| 260 | `workingFeatures[14]` | `Storage Bucket 'avatars' tersedia.` |
| 261 | `workingFeatures[15]` | `Ditemukan 2 program marketing.` |
| 262 | `workingFeatures[16]` | `Program "OutSystems Developer" terhubung ke LMS Program ID: 4d7ebc5e-81db-4fca-81d5-f6ad8f7646c2` |
| 263 | `workingFeatures[17]` | `Program "Frontend Development - React.JS" terhubung ke LMS Program ID: 210ddb52-8803-4861-885f-05de6ebfa857` |
| 264 | `workingFeatures[18]` | `Ditemukan 2 akun pembayaran aktif (Bank Syariah Indonesia (BSI) - [REKENING_DISAMARKAN], Gopay - [KONTAK_DISAMARKAN]).` |
| 265 | `workingFeatures[19]` | `View 'marketing_leads_crm' aktif dan siap dipakai CRM.` |
| 266 | `workingFeatures[20]` | `Tabel tracking pengunjung marketing_page_views mencatat 525 page views.` |

## REFERENSI BUKTI UTAMA

- Konfigurasi: `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `vercel.json`.
- Framework lokal: `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md`.
- Autentikasi: `src/app/(auth)/login/actions.ts`, `src/app/(auth)/update-password/actions.ts`, `src/utils/supabase/`, `src/middleware.ts`, `src/lib/auth.server.ts`.
- Domain akses/transaksi: `src/lib/access-tier.ts`, `src/lib/access-tier.server.ts`, `src/lib/checkout-confirmation.ts`, `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`.
- Pembelajaran: `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx`, `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx`, `src/app/(lms)/(dashboard)/siswa/quiz/bnsp-actions.ts`.
- Marketing: `src/app/[locale]/(marketing)/`, `src/components/marketing/`, `src/i18n/routing.ts`.
- Skema: `supabase/e17.sql`, `supabase/migrations/` (hanya dibaca, tidak dijalankan).
- Audit: `audit_results.json`, `audit_marketing_live_report.json`, `audit.mjs`, `test_marketing_full_audit.mjs` (skrip hanya dibaca).
- Visual historis: `Laporan Web LMS V1.docx`, bagian `word/media/` (dokumen sumber tidak diubah).
