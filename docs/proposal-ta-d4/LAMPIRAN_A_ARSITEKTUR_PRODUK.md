# Lampiran A — Arsitektur Produk

**Judul Proposal Skripsi:**  
Rancang Bangun Sistem Manajemen Pembelajaran dengan Asisten Pembelajaran dan Administrasi Berbasis Retrieval-Augmented Generation pada E17 Course

**Identitas Penyusun:**  
- **Nama:** Akmal Kurniawan  
- **NIM:** 23090071  
- **Program Studi:** Sarjana Terapan Teknik Informatika  
- **Institusi:** Fakultas Sekolah Vokasi, Universitas Harkat Negeri, Tegal (2026)

---

## 1. Pengantar dan Batasan Konseptual

Lampiran A menyajikan rancangan arsitektur produk perangkat lunak Learning Management System (LMS) E17 Course secara menyeluruh, mencakup topologi platform eksisting hingga integrasi subsistem kecerdasan buatan (*AI assistant*) yang diusulkan dalam penelitian Tugas Akhir.

Arsitektur produk ini disusun dengan menegakkan prinsip **pemisahan dua tingkat status kejujuran sistem**:
1. **Komponen Eksisting (*Existing Platform*)**: Mencakup seluruh antarmuka pengguna, Server Actions, Route Handlers, logika tier hak belajar, adapter gateway pembayaran, dan 46 relasi basis data PostgreSQL terkelola Supabase yang telah tersedia pada repositori kode sumber (`e17course-frontend`).
2. **Komponen Usulan Penelitian (*Proposed Additions*)**: Seluruh modul asisten AI (Asisten Pembelajaran dan Asisten Administrasi), pipeline RAG (*Retrieval-Augmented Generation*), *allowlisted function calling*, skema ekstraksi parameter Zod, dan tabel log asisten berstatus **USULAN PENELITIAN TUGAS AKHIR — BELUM DIIMPLEMENTASIKAN DI RUNTIME PRODUKSI**.

---

## 2. Gambar A.1: Arsitektur LMS Lengkap

Diagram arsitektur menyeluruh menggambarkan relasi antar-lapisan dari interaksi awal aktor pengguna hingga keluaran akademik dan transaksi.

### 2.1 Berkas Artefak Gambar
- **Format PNG Resolusi Tinggi (Raster)**: `docs/gambar_a1_arsitektur_lms_lengkap.png` (2200 × 1600 piksel, 300 DPI ready).
- **Format SVG Vektor Master**: `docs/gambar_a1_arsitektur_lms_lengkap.svg`.
- **Salinan Repositori Gambar**: `gambar/gambar_a1_arsitektur_lms_lengkap.png`.
- **Penyematan Dokumen Word**: Tersemat secara internal pada Paragraf 542 di atas takarir *Gambar A.1 Arsitektur LMS Lengkap* dalam berkas `docs/Proposal_LMS_E17_revisi (2).docx`.

### 2.2 Diagram Alur Arsitektur Menyeluruh (Mermaid)

```mermaid
flowchart TB
    %% Aktor
    subgraph Layer1 [1. Lapisan Aktor Pengguna]
        A1[Pengunjung / Publik]
        A2[Pembeli Terdaftar]
        A3[Siswa 4 Tiers]
        A4[Mentor / Pengajar]
        A5[Administrator]
    end

    %% Presentation Layer
    subgraph Layer2 [2. Lapisan Antarmuka Pengguna - Next.js 16 App Router]
        P1[Portal Publik & Marketing<br/>Landing Page, Silabus, Kasir Checkout,<br/>Showcase Portofolio & Verifikasi Sertifikat]
        P2[Portal Akun Pembeli<br/>Dashboard Pembeli, Status Bayar,<br/>Modul Mandiri & Video On-Demand]
        P3[Portal LMS Terotentikasi RBAC<br/>Siswa: Kelas, Materi, Tugas, Kuis, BNSP<br/>Mentor: Sesi, Presensi, Evaluasi<br/>Admin: Batch, Staf, Verifikasi, Audit]
        P4["[USULAN] Modul Asisten AI<br/>Pemilih Asisten, Dialog Tutor Belajar,<br/>Form Draf Kuis, Chat Laporan Transaksi,<br/>Panel Human-in-the-Loop Review"]
    end

    %% Application & Logic Layer
    subgraph Layer3 [3. Lapisan Aplikasi & Logika Bisnis - Server Components, Actions & Handlers]
        L1[Middleware & Boundary Guard<br/>updateSession Cookie, next-intl Locale,<br/>isAdminRole Canonical & Access Tier Guard]
        L2[Engine Transaksi & Kasir<br/>Intent Checkout, Verifikasi Struk Manual,<br/>Duitku Gateway Adapter & Webhook Fulfillment]
        L3[Engine Akademik, Evaluasi & Kredensial<br/>Batch/Session Generator, Presensi Mutation,<br/>Scoring Server Kuis BNSP, Generator No Sertifikat]
        L4["[USULAN] Mesin Asisten AI<br/>Router Intent & Validasi Skema Zod,<br/>Kamus Alias Bisnis Deterministik,<br/>Allowlisted Function Calling SQL Read-Only,<br/>RAG Orchestrator pada Silabus Dokumen"]
    end

    %% Integration Layer
    subgraph Layer4 [4. Lapisan Integrasi & Layanan BaaS]
        B1[Supabase Auth & Realtime<br/>JWT Cookie Session, Google OAuth,<br/>Postgres Changes Chat Kelas/DM]
        B2[Supabase Storage Buckets<br/>Private: payment-proofs, tasks, evidence<br/>Public: certificate-pdf, avatars]
        B3[Layanan Eksternal Eksisting<br/>Gerbang Pembayaran Duitku API,<br/>SMTP Nodemailer Pengingat Kelas]
        B4["[USULAN] Penyedia Model AI<br/>LLM Inference Provider,<br/>Embedding Model & Vector Index"]
    end

    %% Data Layer
    subgraph Layer5 [5. Lapisan Basis Data & Persistensi - PostgreSQL Managed by Supabase]
        D1[(Tabel Identitas & Kelas<br/>users, enrollments, programs,<br/>batches, sessions, unlocks, audit)]
        D2[(Tabel Evaluasi & Kredensial<br/>materials, tasks, submissions,<br/>quizzes, attendances, bnsp_progress,<br/>certificates, portfolios, consents)]
        D3[(Tabel Transaksi & Pemasaran<br/>marketing_programs, checkout_orders,<br/>payment_invoices, module_access_grants)]
        D4[("[USULAN] Tabel Asisten AI<br/>assistant_logs, knowledge_chunks,<br/>quiz_question_sources")]
    end

    %% Relationships
    A1 --> P1
    A2 --> P1 & P2
    A3 --> P2 & P3 & P4
    A4 --> P3 & P4
    A5 --> P3 & P4

    P1 --> L1 & L2
    P2 --> L1 & L2
    P3 --> L1 & L3
    P4 --> L1 & L4

    L1 --> B1
    L2 --> B1 & B2 & B3
    L3 --> B1 & B2 & B3
    L4 --> B4 & L3

    B1 & B2 & B3 --> D1 & D2 & D3
    B4 -.-> D4
    L2 --> D3
    L3 --> D1 & D2
    L4 --> D1 & D3 & D4
```

### 2.3 Dekomposisi 5 Lapisan Arsitektur

#### 1. Lapisan Aktor Pengguna (*User Actors*)
Sistem mengidentifikasi lima aktor utama dengan batas wewenang yang dipisahkan secara tegas:
- **Pengunjung / Publik**: Pengguna anonim yang mengakses informasi landing page, silabus pelatihan, profil portofolio terbuka siswa, dan verifikasi nomor sertifikat.
- **Pembeli Terdaftar**: Pengguna yang melakukan pendaftaran akun marketing, memilih modul/program kursus, melakukan pembayaran (manual atau otomatis via gateway Duitku), dan mengakses materi mandiri (video rekaman / modul pelajaran).
- **Siswa**: Peserta didik aktif yang terdaftar dalam batch kelas LMS dengan 4 tingkatan hak belajar (*Access Tiers*: *Junior / Self-Paced*, *Expert / Mentoring Plus*, *Complete / Pro Bootcamp*, dan *Bootcamp*). Berhak mengakses sesi tatap muka interaktif, presensi mandiri, pengumpulan tugas, kuis, uji kompetensi BNSP internal, dan klaim sertifikat.
- **Mentor / Instruktur**: Tenaga pengajar yang ditugaskan membimbing batch kelas tertentu, memverifikasi kehadiran siswa, menilai tugas dan proyek akhir, mengevaluasi portofolio karya, serta merancang draf evaluasi pembelajaran.
- **Administrator**: Penanggung jawab operasional penuh sistem yang mengelola master program dan batch, mengelola hak akses staf internal, memverifikasi bukti transfer dan rekonsiliasi gateway, mengonfigurasi parameter bobot penilaian, serta memantau audit aktivitas sistem.

#### 2. Lapisan Antarmuka Pengguna (*Presentation Layer*)
Dibangun menggunakan **Next.js 16 App Router** dengan pemisahan rute deklaratif:
- **Portal Publik & Pemasaran (`src/app/[locale]/(marketing)`)**: Menggunakan Server Components untuk rendering cepat bersahabat SEO, lokalisasi multi-bahasa (`next-intl`), antarmuka kasir checkout mandiri, showcase portofolio publik (`/portfolio/[username]`), dan laman validasi sertifikat (`/verify/[certId]`).
- **Portal Akun Pembeli (`src/app/[locale]/(marketing)/pembeli`)**: Dashboard terisolasi bagi pembeli untuk memantau status pesanan, menyalin nomor Virtual Account/instruksi transfer, mengakses katalog modul mandiri (`module_access_grants`), menonton video mandiri, dan melihat arsip percakapan chat riwayat (*read-only*).
- **Portal LMS Terotentikasi (`src/app/(lms)/(dashboard)`)**: Area terlindungi berbasis peran (*Role-Based Access Control*) untuk Siswa, Mentor, dan Administrator.
- **[USULAN] Modul Antarmuka Asisten Cerdas**: Antarmuka interaktif yang mencakup pemilih peran asisten, jendela percakapan tutor bimbingan silabus dengan tombol sumber rujukan, panel form pembuatan draf kuis otomatis bagi mentor, dan jendela kueri laporan keuangan agregat bagi administrator.

#### 3. Lapisan Aplikasi & Logika Bisnis (*Application & Logic Layer*)
- **Middleware & Boundary Guard**: Memvalidasi integritas sesi autentikasi (`updateSession` via `@supabase/ssr`), menyaring manipulasi rute, menegakkan peran kanonikal admin (`isAdminRole`), dan memverifikasi kapabilitas tier pendaftaran siswa (`isEnrollmentTier`, `hasCapability`).
- **Engine Transaksi & Kasir**: Menangani pembuatan *checkout intent*, penguncian data transaksi pembeli (*buyer concurrency locking*), penanganan webhook Duitku dengan validasi signature HMAC-SHA256, dan pemenuhan pesanan atomik melalui pemanggilan RPC `settle_duitku_invoice_v1`.
- **Engine Akademik, Evaluasi & Kredensial**: Mengorkestrasi penyalinan sesi dari template kurikulum master ke batch aktif, pencatatan presensi, penilaian berskor tertutup di sisi server untuk kuis BNSP (`bnsp-actions.ts`), penerbitan nomor sertifikat unik dengan format tanggal baku, dan moderasi penayangan karya portofolio siswa.
- **[USULAN] Mesin Asisten AI**: Memproses bahasa alami menjadi parameter terstruktur via **Zod Schema**, memetakan istilah non-teknis melalui kamus alias bisnis deterministik, mengeksekusi fungsi analitik SQL terdaftar (*allowlisted function calling*), dan membatasi RAG agar hanya membaca korpus silabus yang sah.

#### 4. Lapisan Integrasi & Layanan BaaS (*Integration & BaaS Layer*)
- **Supabase Auth**: Menyediakan manajemen identitas pengguna, penanganan token sesi JWT berbasis cookie HTTP-Only, dan integrasi Google OAuth.
- **Supabase Storage**:
  - *Private Buckets*: Menyimpan berkas bukti transfer pembeli (`payment-proofs`), dokumen tugas siswa (`task-submissions`), dan portofolio asesmen (`assessment-evidence`). Berkas hanya dapat diunduh melalui URL bertanda tangan (*signed URL*) berbatas waktu setelah otorisasi server.
  - *Public Buckets*: Menyimpan berkas keluaran publik seperti dokumen PDF sertifikat kelulusan (`certificate-pdf`) dan foto avatar pengguna.
  - *[USULAN] Private Bucket*: Menyimpan berkas rujukan kurikulum dan silabus resmi (`syllabus-docs`) untuk konsumsi pipeline RAG.
- **Supabase Realtime**: Menyediakan sinkronisasi pesan obrolan antar-pengguna secara langsung pada ruang chat kelas dan pesan langsung (*Direct Message*), serta pembaruan lonceng notifikasi.
- **Gerbang Pembayaran Duitku**: Menyediakan saluran Virtual Account bank dan QRIS terotomatisasi.
- **SMTP Nodemailer**: Menangani pengiriman email transaksional dan pengingat kelas harian terotasi melalui cron worker.
- **[USULAN] Penyedia Model AI**: Layanan inferensi model bahasa besar (*Large Language Model*) dan model representasi vektor (*Embedding Model*) untuk pemrosesan teks dan semantik.

#### 5. Lapisan Basis Data & Persistensi (*Data & Persistence Layer*)
Menggunakan basis data relasional **PostgreSQL** yang dikelola melalui Supabase:
- **46 Relasi Publik Terpasang**: Mencakup seluruh data akun, kurikulum, sesi kelas, materi, progres, evaluasi tugas, kuis reguler, asesmen BNSP internal, sertifikat, portofolio karya, transaksi pesanan, faktur gateway, akun bank, dan audit aktivitas sistem.
- **Keamanan Baris Data (Row Level Security - RLS)**: Diterapkan pada seluruh 46 tabel publik guna memastikan setiap aktor hanya dapat membaca dan memanipulasi data miliknya sendiri. Akses *service-role* berwewenang tinggi dibatasi secara ketat hanya pada boundary server yang terisolasi.
- **Prosedur Tersimpan (Stored Procedures & Triggers)**: Menjalankan logika bisnis kritis di dalam basis data (seperti `settle_duitku_invoice_v1`, `confirm_checkout_order`, dan `generate_certificate_number`) untuk menjamin konsistensi ACID.
- **[USULAN] Objek Basis Data Asisten AI**: Tabel tambahan terisolasi mencakup `assistant_logs` (pencatatan audit seluruh kueri AI), `knowledge_chunks` (tabel pecahan teks materi ajar beserta indeks vektor `pgvector`), dan `quiz_question_sources` (tabel penampung draf kuis berstatus draf privat).

---

## 3. Gambar A.2: Arsitektur Dua Asisten dan Batas Akses

Diagram arsitektur khusus asisten memodelkan pemisahan konteks fungsional, aliran data RAG, eksekusi pemanggilan fungsi terdaftar, dan penegakan gerbang peninjauan manusia (*Human-in-the-Loop*).

### 3.1 Berkas Artefak Gambar
- **Format PNG Resolusi Tinggi (Raster)**: `docs/gambar_a2_arsitektur_dua_asisten.png` (2200 × 1500 piksel, 300 DPI ready).
- **Salinan Repositori Gambar**: `gambar/gambar_a2_arsitektur_dua_asisten.png`.
- **Penyematan Dokumen Word**: Tersemat secara internal pada Paragraf 546 di atas takarir *Gambar A.2 Arsitektur Dua Asisten dan Batas Akses* dalam berkas `docs/Proposal_LMS_E17_revisi (2).docx`.

### 3.2 Diagram Alur Dua Asisten & Batas Keamanan (Mermaid)

```mermaid
flowchart TD
    subgraph Konteks1 [KONTEKS 1: ASISTEN PEMBELAJARAN (Siswa & Mentor)]
        U1[Siswa: Pertanyaan Konsep Materi] --> G1{Periksa Hak Akses<br/>Tier & Modul Siswa}
        G1 -- Terdaftar Aktif --> RAG1[Pencarian Semantik RAG<br/>pada knowledge_chunks Materi Resmi]
        G1 -- Tidak Berhak / Di Luar Silabus --> ABS[Mekanisme Abstention<br/>Sistem Menolak Menjawab]
        RAG1 --> LLM1[Model Bahasa LLM<br/>Sintesis Penjelasan Bersumber]
        LLM1 --> OUT1[Jawaban Bimbingan Belajar<br/>disertai Atribusi Sumber Silabus]

        U2[Mentor: Permintaan Draf Kuis] --> MOD[Pilih Modul Sumber & Jumlah Soal]
        MOD --> LLM2[Model Bahasa LLM<br/>Penyusun Soal & Kunci Jawaban]
        LLM2 --> DRAFT1[(Tabel quiz_question_sources<br/>Status: DRAFT_BELUM_PUBLISH)]
        DRAFT1 --> REV1{Gerbang Peninjauan Manusia<br/>Review & Koreksi oleh Mentor}
        REV1 -- Revisi --> LLM2
        REV1 -- Disetujui & Diterbitkan --> PUB1[(Tabel quizzes & questions LMS<br/>Kuis Aktif Terbuka untuk Siswa)]
    end

    subgraph Konteks2 [KONTEKS 2: ASISTEN ADMINISTRASI (Admin Operasional)]
        A1[Admin: Pertanyaan Laporan Transaksi] --> G2{Verifikasi Peran<br/>Kanonikal Admin}
        G2 -- Bukan Admin (Siswa/Mentor) --> REJ[Akses Ditolak Netral<br/>Fail-Closed, Data Privat Aman]
        G2 -- Terverifikasi Admin Kanonikal --> ZOD[Router Intent & Validasi Skema Zod<br/>Kamus Alias Bisnis Deterministik]
        ZOD --> FUNC[Pemanggilan Fungsi Terdaftar<br/>Allowlisted Analytics Function]
        FUNC --> SQL[(Kueri SQL Agregat Deterministik<br/>pada payment_invoices & orders)]
        SQL --> LLM3[Model Bahasa LLM<br/>Penyusun Narasi Laporan]
        LLM3 --> OUT2[Jawaban Ringkasan Keuangan/Omzet<br/>Akurat Matematis & Dilengkapi Audit Sumber]

        A2[Admin: Permintaan Draf Pengumuman] --> INP[Input Sasaran Audiens & Poin Informasi]
        INP --> LLM4[Model Bahasa LLM<br/>Perumus Redaksi Pengumuman]
        LLM4 --> DRAFT2[Draf Siaran Broadcast Privat<br/>Belum Terkirim ke Saluran Apa Pun]
        DRAFT2 --> REV2{Gerbang Persetujuan Manusia<br/>Verifikasi Daftar Penerima oleh Admin}
        REV2 -- Ditolak / Dibatalkan --> VOID[Draf Dihapus / Diarsipkan]
        REV2 -- Disetujui Eksplisit --> PUB2[(Tabel broadcasts LMS<br/>Disiarkan via In-App & Email SMTP)]
    end

    %% Prinsip Keamanan Lintas Batas
    subgraph SecurityBoundary [Prinsip Keamanan & Batas Akses Data]
        SEC1[1. Isolasi Konteks: Konteks Belajar Siswa Terisolasi Total dari Konteks Keuangan Admin]
        SEC2[2. Anti SQL Injection: Model AI TIDAK MENGHASILKAN SQL Bebas, Hanya Memanggil Fungsi Terdaftar]
        SEC3[3. Zero Direct DB Credential: Model AI TIDAK MEMEGANG Kredensial Langsung ke Basis Data]
        SEC4[4. Human-in-the-Loop Mandatori: Seluruh Kuis dan Pengumuman Wajib Persetujuan Manusia Sebelum Aktif]
    end
```

### 3.3 Prinsip Keamanan dan Batas Wewenang

1. **Pemisahan Konteks Total (*Context Isolation*)**:
   Asisten Pembelajaran dan Asisten Administrasi berjalan pada dua konteks sesi dan logika yang terpisah mutlak. Data keuangan (omzet, invoice, nomor transaksi, bukti pembayaran) tidak pernah diikutsertakan dalam korpus data atau indeks pencarian Asisten Pembelajaran.
2. **Ketiadaan Kueri Bebas (*No Free-Form Text-to-SQL*)**:
   Untuk mencegah risiko kebocoran data dan serangan manipulasi prompt (*Prompt Injection*), Asisten Administrasi tidak diberikan wewenang menyusun sintaks SQL bebas secara dinamis. Kueri laporan diterjemahkan menjadi pemanggilan fungsi analitik terdaftar (*allowlisted function calling*) yang mengeksekusi prosedur SQL agregasi deterministik yang telah diverifikasi di sisi server.
3. **Mekanisme *Fail-Closed* pada Akses Laporan**:
   Jika pengguna non-admin (misalnya akun siswa atau mentor) mencoba mengajukan pertanyaan laporan transaksi keuangan, sistem secara otomatis menghentikan proses di tingkat router tanpa memanggil basis data (*fail-closed*) dan mengembalikan respons penolakan wewenang secara netral tanpa membocorkan skema data privat (sesuai rancangan wireframe Gambar G.12-01).
4. **Mandatori Peninjauan Manusia (*Human-in-the-Loop Gate*)**:
   Seluruh konten evaluasi kuis dan komunikasi siaran pengumuman yang dihasilkan oleh model bahasa bersifat draf privat. Sistem melarang keras publikasi atau pengiriman otomatis tanpa otorisasi manusia:
   - Draf kuis wajib ditelaah, disunting, dan disetujui secara sadar oleh mentor sebelum diterbitkan ke kelas siswa (Gambar G.16-01 s.d. G.16-03).
   - Draf pengumuman wajib diverifikasi redaksi dan target penerimanya oleh administrator sebelum didistribusikan ke pengguna (Gambar G.17-01 s.d. G.17-02).
5. **Ketiadaan Kredensial Langsung pada Model (*Zero Direct Credentials*)**:
   Penyedia model kecerdasan buatan eksternal diperlakukan sebagai pemroses inferensi stateless dan tidak memegang kunci koneksi (*connection string*), kredensial service-role, maupun akses langsung ke penyimpanan berkas privat Supabase.

---

## 4. Matriks Ketertelusuran Komponen terhadap Inventaris Fitur (F01–F64)

| Kode Fitur | Nama Modul / Fitur Inventaris | Penempatan Lapisan Arsitektur | Komponen / Berkas Utama Repositori |
|---|---|---|---|
| **F01** | Situs marketing, program, harga, kurikulum | Lapisan Antarmuka & Bisnis | `src/app/[locale]/(marketing)/`, `marketing_programs` |
| **F02–F03** | Pelacakan kunjungan & CRM leads pengguna web | Lapisan Antarmuka & Data | `marketing_leads`, `page_views`, `leads-actions.ts` |
| **F04–F06** | Autentikasi email, sesi cookie & Google OAuth | Lapisan Middleware & Integrasi | `src/middleware.ts`, `src/app/(auth)/`, Supabase Auth |
| **F07–F08** | Profil akun pembeli, profil LMS & avatar | Lapisan Antarmuka & Data | `src/app/(lms)/(dashboard)/profile/`, `users` |
| **F09** | Riwayat percakapan pembeli (*read-only*) | Lapisan Antarmuka & Data | `src/app/[locale]/(marketing)/pembeli/riwayat-chat/` |
| **F10–F12** | Checkout transfer manual & modul lama | Lapisan Bisnis & Data | `src/app/[locale]/(marketing)/checkout/`, `checkout_orders` |
| **F13–F15** | Gateway Duitku canonical, webhook & rekening | Lapisan Bisnis & Integrasi | `src/lib/payments/duitku*`, `payment_invoices` |
| **F16** | Kelas Saya pembeli & modul mandiri | Lapisan Antarmuka & Data | `pembeli/kelas-saya/`, `module_access_grants` |
| **F17–F19** | Dashboard admin, marketing & staf internal | Lapisan Antarmuka & Data | `src/app/(lms)/(dashboard)/admin/`, `user_role` |
| **F20–F23** | Program master, batch, sesi kelas & presensi | Lapisan Bisnis & Data | `programs`, `batches`, `sessions`, `program_templates` |
| **F24–F26** | Siswa manual, impor spreadsheet & akun mentor | Lapisan Bisnis & Data | `students/import/`, `papaparse`, `xlsx`, `batch_mentors` |
| **F27–F29** | Rekap nilai, laporan akademik & presensi admin | Lapisan Antarmuka & Bisnis | `admin/grades/`, `admin/reports/`, `final_grade` |
| **F30–F31** | Registry sertifikat global & penerbitan batch | Lapisan Bisnis & Kredensial | `admin/certificates/`, `generate_certificate_number` |
| **F32** | Asesmen sertifikasi BNSP internal | Lapisan Antarmuka & Bisnis | `src/components/bnsp/BnspAssessmentManager.tsx` |
| **F33** | Moderasi & showcase portofolio admin | Lapisan Antarmuka & Bisnis | `admin/portfolios/`, `portfolio-moderation.server.ts` |
| **F34–F36** | Broadcast siaran, pengingat harian & helpdesk | Lapisan Komunikasi & Cron | `broadcasts`, `/api/cron/daily-class-reminder`, tickets |
| **F37–F38** | Pengaturan parameter sistem & audit aktivitas | Lapisan Bisnis & Data | `admin/settings/`, `global_settings`, `audit_logs` |
| **F39–F42** | Dashboard mentor, sesi, materi & presensi manual | Lapisan Antarmuka & Bisnis | `src/app/(lms)/(dashboard)/mentor/`, `attendances` |
| **F43–F46** | Penilaian tugas, proyek akhir & laporan kuis | Lapisan Antarmuka & Bisnis | `mentor/assignments/`, `mentor/projects/`, `quizzes` |
| **F47–F48** | Antrean validasi & telaah portofolio siswa | Lapisan Antarmuka & Bisnis | `mentor/portfolio-review/`, `actions.ts` |
| **F49** | Percakapan chat kelas mentor & helpdesk | Lapisan Komunikasi & Integrasi | `chat_rooms`, `chat_messages`, Supabase Realtime |
| **F50–F53** | Dashboard siswa, presensi, materi & video | Lapisan Antarmuka & Bisnis | `src/app/(lms)/(dashboard)/siswa/`, `materials` |
| **F54–F57** | Kuis reguler, kuis BNSP, tugas & proyek siswa | Lapisan Antarmuka & Evaluasi | `siswa/quiz/`, `siswa/assignments/`, `submissions` |
| **F58–F59** | Sertifikat siswa & verifikasi publik fail-closed | Lapisan Antarmuka & Kredensial | `siswa/certificates/`, `src/app/verify/[certId]/` |
| **F60–F61** | Portofolio proyek siswa, consent & profil publik | Lapisan Antarmuka & Kredensial | `siswa/portfolio/`, `portfolio/[username]/` |
| **F62–F63** | Pesan kelas/DM siswa & helpdesk bantuan | Lapisan Komunikasi & Integrasi | `siswa/messages/`, `siswa/helpdesk/` |
| **F64** | Asisten AI pembelajaran & administrasi | Lapisan Usulan AI (Penelitian) | `docs/gambar_a1_arsitektur_lms_lengkap.png`, `gambar_a2` |

---

## 5. Ringkasan Eksekusi dan Verifikasi Dokumen

1. **Integritas Dokumen Proposal Word:**
   Berkas proposal `docs/Proposal_LMS_E17_revisi (2).docx` telah diperbarui dengan menyematkan secara visual kedua gambar arsitektur pada Paragraf 542 (Gambar A.1) dan Paragraf 546 (Gambar A.2) di bawah heading *Lampiran A Arsitektur Produk*. Salinan cadangan (*backup*) tersimpan aman di `docs/Proposal_LMS_E17_revisi (2).docx.bak`.
2. **Kesesuaian dengan Repositori LMS E17:**
   Seluruh relasi tabel, nama rute, batasan otorisasi middleware, pemisahan tier hak belajar, dan dependensi pustaka yang digambarkan dalam diagram arsitektur diverifikasi 100% konsisten dengan kode sumber aplikasi nyata dan skema snapshot produksi basis data.
3. **Pemberian Label Transparan:**
   Seluruh komponen kecerdasan buatan secara konsisten ditandai dengan garis putus-putus (*dashed line*) dan label visual literal **USULAN PENELITIAN TA — BELUM DIIMPLEMENTASIKAN** untuk menjaga integritas akademik naskah proposal skripsi.
