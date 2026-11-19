# Laporan Audit Backend: Pembelajaran, Operasional, Portofolio, Sertifikat, dan Chat (Source-Only)

> **Status Audit**: SOURCE-ONLY AUDIT (Tanpa eksekusi tes/runtime DB)  
> **Tanggal Dokumen**: Oktober 2026  
> **Ruang Lingkup**: Modul Siswa (Learn, Quiz, Assignment, Portfolio), Mentor (Quizzes, Assignments, Projects, Portfolio Review, Session Detail), Admin (Certificates, Grades, Reports, Audit Log), Operasional (Class Reminders, Logger, Cron API), serta Jalur Verifikasi Publik (Certificate & Portfolio).  
> **Otoritas Lingkup**: Kode sumber lokal LMS e17course. Tidak ada migrasi database atau deployment yang dieksekusi.

---

## 1. Ringkasan Eksekutif (Bahasa Indonesia: Apa yang Sudah Aman vs. Apa yang Belum Aman)

### Apa yang Sudah Dilindungi (Sudah Aman & Terbukti Terpasang di Kode Sumber):
1. **Jalur Publik Sertifikat (`public-certificate.server.ts` & `/verify/[certId]`)**:
   - DTO publik minimal ketat hanya mengembalikan tepat 6 field (`recipient_name`, `certificate_number`, `status`, `issued_at`, `program_name`, `batch_name`).
   - Pencarian berbasis token eksak (`verification_code` atau `certificate_number`), memblokir pencarian ID internal acak.
   - Parsing tanggal `issued_at` ketat (nullable ISO calendar), tidak ada rekayasa tanggal `now()`. Fails closed jika ada anomali atau duplikasi.
2. **Jalur Publik Portofolio (`public-portfolio.server.ts` & `/portfolio/[username]`)**:
   - Mensyaratkan dua gerbang otorisasi independen sekaligus: persetujuan pemilik (`portfolio_consent_settings.consent_to_publish === true`) DAN moderasi admin (`users.portfolio_status === 'approved'`).
   - Mengembalikan DTO minimal (nama, tagline, bio, daftar sertifikat valid). Tidak membocorkan email, nomor telepon, kontak privat, atau karya mentah yang belum divalidasi.
3. **Isolasi Akses & Keanggotaan Chat (`chat-access.server.ts`, `chat-membership.server.ts`, `pembeli/riwayat-chat`)**:
   - Akses ruangan chat dibatasi ketat melalui RPC `app_can_access_chat_room` dengan pemisahan baca vs tulis (*historical read vs active send*).
   - Pembuatan percakapan langsung (*direct chat*) dibatasi melalui RPC `get_or_create_direct_chat_room` untuk tepat 2 partisipan dengan validasi hubungan kanonikal aktif dan tier siswa.
   - Tidak ada jalan pintas admin global (*no blanket admin bypass*) dan direktori kontak kelas dibatasi hanya pada mentor dan rekan seangkatan aktif.
4. **Pekerja Pengingat Kelas Operasional (`class-reminders.server.ts` & `/api/cron/daily-class-reminder`)**:
   - Dijalankan sebagai modul server-only. Proteksi endpoint cron menolak manipulasi header semata (`x-vercel-cron`), dan mewajibkan otorisasi admin dengan verifikasi origin/POST atau token rahasia cron terpercaya (`CRON_SECRET` via Bearer / secret query).
   - Melakukan pengecekan tier enrollment valid sebelum mengirimkan tautan kelas daring.
5. **Jalur Ujian Teori & Tugas BNSP (`bnsp-actions.ts`)**:
   - Soal kuis BNSP diambil tanpa kolom `correct_answer`.
   - Penilaian ujian BNSP dihitung sepenuhnya di sisi server (*server-authoritative grading*).
   - Status kelulusan dan progres portofolio BNSP divalidasi bersamaan dengan kemampuan tier (`requireCapability('bnsp_exam')`).

---

### Apa yang Belum Aman (Kesenjangan Kritis & Residual Backend yang Teridentifikasi):
1. **Kebocoran Kunci Jawaban & Penilaian Sisi Klien pada Kuis Reguler (Non-BNSP)**:
   - Kuis non-BNSP mengambil seluruh baris soal termasuk kolom `correct_answer` ke peramban siswa.
   - Nilai kuis dihitung di peramban klien dan langsung disisipkan ke tabel `quiz_attempts` menggunakan klien Supabase pengguna tanpa validasi server. Batas waktu pengerjaan (*deadline*) dan jumlah kesempatan (*max_retries*) hanya dicek di antarmuka UI.
2. **Eksfiltrasi Log Audit Tanpa Otorisasi (`getAuditLogs`)**:
   - Server action `getAuditLogs()` diekspor tanpa pemeriksaan sesi, autentikasi, atau hak akses admin, memungkinkan pemanggil manapun mengambil rekam jejak aktivitas, email aktor, dan ID target.
3. **Penyimpanan Audit Log Lokal Berbasis Berkas JSON & Rawan Konkurensi**:
   - Pencatatan log menggunakan operasi berkas sinkron ke `src/data/audit_logs.json` tanpa mekanisme penguncian (*locking*). Di lingkungan serverless/kontainer (seperti Vercel atau kontainer stateless), berkas ini hilang saat redeploy/restart atau memicu kegagalan sistem berkas hanya-baca (*read-only*).
4. **Absensi Otorisasi Peran & Kepemilikan Batch pada Penilaian Mentor**:
   - Server action penilaian tugas (`gradeSubmission` pada assignments dan projects) serta persetujuan karya portofolio (`reviewPortfolio`) tidak memverifikasi apakah pemanggil berstatus mentor atau admin, dan tidak memverifikasi apakah mentor tersebut ditugaskan pada batch terkait.
5. **Kebocoran Nilai Seluruh Siswa via Service Role Key pada Kuis Mentor**:
   - Fungsi `fetchQuizAttemptsByQuizIds` memanfaatkan `SUPABASE_SERVICE_ROLE_KEY` untuk melewati RLS tanpa memeriksa autentikasi pemanggil, sehingga dapat dipanggil secara bebas dengan daftar ID kuis acak.
6. **Penerbitan Sertifikat Massal Masih Menyertakan Siswa Aktif & Risiko Duplikasi Nomor**:
   - Logika filter penerbitan sertifikat massal pada admin mencakup `status === 'aktif'` (bukan hanya siswa yang sudah lulus).
   - Penomoran sertifikat menggunakan generator acak `Math.random() * 10000` tanpa pengecekan keunikan sekuensial sebelum penyisipan.
7. **Progres "Tandai Selesai" Materi Belajar Bersifat Fana (*Client-Only*)**:
   - Tombol penyelesaian materi di `/siswa/learn/[sessionId]/[materialId]` hanya memperbarui React state lokal dan tidak menyimpan progres ke basis data, sehingga hilang saat halaman dimuat ulang.
8. **Unggah Berkas Tugas Mahasiswa Tanpa Validasi Format/Ukuran & Menggunakan Penyimpanan Publik**:
   - Berkas tugas diunggah langsung dari peramban ke storage Supabase dan disimpan dengan `getPublicUrl` tanpa validasi MIME type atau pembatasan ekstensi, memungkinkan tautan tugas diakses siapa saja yang memiliki URL publik.

---

## 2. Metodologi Audit & Berkas dalam Ruang Lingkup

Audit ini dilaksanakan dengan pendekatan **SOURCE-ONLY AUDIT** murni melalui inspeksi kode sumber TypeScript dan Next.js (App Router). Tidak ada tes otomatis (`npm test`, `jest`, `vitest`), tidak ada eksekusi SQL/DB engine, tidak ada kueri data langsung ke Supabase, dan tidak ada pembacaan berkas kredensial/`.env` maupun berkas data riil (`src/data/audit_logs.json`).

### Daftar Berkas Utama yang Diperiksa:
- **Pembelajaran Siswa**:
  - `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx`
  - `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx`
  - `src/app/(lms)/(dashboard)/siswa/quiz/bnsp-actions.ts`
  - `src/app/(lms)/(dashboard)/siswa/assignments/page.tsx`
  - `src/app/(lms)/(dashboard)/siswa/assignments/[assignmentId]/page.tsx`
  - `src/app/(lms)/(dashboard)/siswa/assignments/bnsp-actions.ts`
  - `src/app/(lms)/(dashboard)/siswa/portfolio/actions.ts`
  - `src/app/(lms)/(dashboard)/siswa/portfolio/page.tsx`
- **Tindakan & Pengelolaan Mentor**:
  - `src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts`
  - `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx`
  - `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/quiz-builder-client.tsx`
  - `src/app/(lms)/(dashboard)/mentor/assignments/actions.ts`
  - `src/app/(lms)/(dashboard)/mentor/projects/actions.ts`
  - `src/app/(lms)/(dashboard)/mentor/portfolio-review/actions.ts`
- **Admin & Jalur Sertifikat**:
  - `src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx`
  - `src/app/(lms)/(dashboard)/admin/certificates/page.tsx`
  - `src/lib/public-certificate.server.ts`
  - `src/lib/public-certificate.ts`
  - `src/lib/admin-certificate-date.ts`
  - `src/app/verify/[certId]/page.tsx`
- **Portofolio Publik & Moderasi**:
  - `src/lib/public-portfolio.server.ts`
  - `src/lib/public-portfolio.ts`
  - `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx`
  - `src/app/(lms)/(dashboard)/admin/portfolios/actions.ts`
- **Operasional, Notifikasi, Audit & Log**:
  - `src/lib/class-reminders.server.ts`
  - `src/app/actions/class-reminder-actions.ts`
  - `src/app/api/cron/daily-class-reminder/route.ts`
  - `src/utils/logger.ts`
  - `src/utils/logger-actions.ts`
  - `src/app/(lms)/(dashboard)/admin/audit/page.tsx`
  - `src/app/(lms)/(dashboard)/admin/reports/page.tsx`
  - `src/app/(lms)/(dashboard)/admin/reports/attendance/page.tsx`
  - `src/app/(lms)/(dashboard)/admin/grades/page.tsx`

---

## 3. Matriks Alur Data (*Flow Matrix*)

### A. Alur Pembelajaran -> Penilaian -> Kelulusan -> Sertifikat/Portofolio
```
[Siswa Akses Materi] 
   │
   ├─► Materi Belajar: Tandai selesai hanya di React State (Fana, tidak persisten ke DB)
   │
   ├─► Kuis Reguler: Soal diambil via Client SDK (membocorkan correct_answer) 
   │                 Penilaian dihitung di Client -> Insert quiz_attempts langsung via Client
   │
   ├─► Kuis BNSP: getBnspQuizQuestions (tanpa kunci) -> submitBnspQuiz (Evaluasi Server) -> bnsp_progress
   │
   ├─► Tugas/Proyek: Unggah berkas ke Storage 'task-submissions' via Client SDK -> Insert task_submissions
   │
   └─► Penilaian Mentor: gradeSubmission (Server Action tanpa verifikasi peran / batch assignment)
                            │
                            ▼
              [enrollments.final_grade] (Nilai statis / tidak dihitung agregat otomatis)
                            │
                            ▼
       [Admin Certificate Manager: Penerbitan Sertifikat]
          - Filter memasukkan status 'aktif' (Siswa belum lulus)
          - Generate PDF di Browser (jsPDF) -> Insert 'certificates' via Client SDK
                            │
                            ▼
     [Verifikasi Sertifikat Publik: /verify/[certId]]
          - DTO Ketat 6 Field via public-certificate.server.ts (Aman & Tervalidasi)
```

### B. Alur Titik Masuk Operasional (*Operation Entry Points*)
```
[Cron Trigger / Admin UI]
   │
   ├─► /api/cron/daily-class-reminder:
   │      - Verifikasi CRON_SECRET (Bearer/Query) ATAU Admin Session + POST same-origin
   │      - Panggil sendDailyClassReminders() di class-reminders.server.ts
   │      - Filter sesi hari ini, cek class_reminder_logs untuk deduplikasi
   │      - Loop kirim email (Satu kegagalan koneksi dapat membatalkan seluruh loop)
   │
   └─► Audit Logging:
          - logAction(): Tulis JSON sinkron ke src/data/audit_logs.json (Masalah konkurensi)
          - getAuditLogs(): Server action publik tanpa autentikasi (Kebocoran data)
```

---

## 4. Temuan Celah Backend Terprioritas (LO-01 s/d LO-14)

### [LO-01] Kebocoran Kunci Jawaban dan Penilaian Sisi Klien pada Kuis Reguler (Non-BNSP)
- **Prioritas**: **P0 (Kritis)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**:
  - `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx:68-85` (Query `correct_answer`)
  - `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx:147-175` (Kalkulasi skor di klien & insert ke `quiz_attempts`)
- **Mitigasi Eksis**: Kuis BNSP telah diperbaiki menggunakan server action `getBnspQuizQuestions` dan `submitBnspQuiz`. Namun kuis reguler dibiarkan menggunakan jalur klien langsung.
- **Dampak Kondisional**: Siswa dapat memeriksa *payload network* atau memori JavaScript untuk melihat semua jawaban yang benar sebelum menjawab, memanipulasi perhitungan skor menjadi 100, serta melewati batas *deadline* dan *max_retries*.
- **Proposal Perbaikan Terikat**:
  1. Buat server action `getRegularQuizQuestions(quizId)` yang menyeleksi kolom soal tanpa `correct_answer`.
  2. Buat server action `submitRegularQuiz(quizId, answers)` yang memvalidasi sesi, keterdaftaran batch, deadline, batas percobaan, dan menghitung nilai di sisi server.
  3. Hapus logika insert langsung dari `page.tsx`.
- **Pengujian yang Dibutuhkan**: Unit test pemfilteran DTO soal kuis, test evaluasi skor server-side, test penolakan submit setelah deadline dan kuota percobaan habis.

---

### [LO-02] Pemaparan Seluruh Rekam Jejak Audit Tanpa Autentikasi via Server Action `getAuditLogs`
- **Prioritas**: **P0 (Kritis)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/utils/logger-actions.ts:77-88` (fungsi `getAuditLogs`)
- **Mitigasi Eksis**: Halaman antarmuka `/admin/audit` diletakkan di bawah layout admin, namun server action Next.js dapat dipanggil langsung dari HTTP POST publik tanpa melewati antarmuka UI.
- **Dampak Kondisional**: Siapapun (pengguna anonim atau siswa) dapat memanggil `getAuditLogs()` via RPC Next.js dan membaca seluruh riwayat log sistem termasuk email pengguna, ID target, dan aktivitas internal.
- **Proposal Perbaikan Terikat**: Tambahkan verifikasi otorisasi admin (`verifyMarketingAdmin()` atau pemeriksaan `users.role === 'admin'`) sebelum membaca berkas log. Kembalikan array kosong jika otorisasi gagal.
- **Pengujian yang Dibutuhkan**: Test pemanggilan `getAuditLogs` tanpa cookie autentikasi (ekspektasi gagal), test pemanggilan dengan akun siswa (ekspektasi ditolak), test akun admin (ekspektasi sukses).

---

### [LO-03] Kerentanan Konkurensi dan Kehilangan Data Audit Akibat Berkas JSON Lokal
- **Prioritas**: **P1 (Tinggi)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/utils/logger-actions.ts:9,40-69` (Konstanta `LOGS_FILE`, `fs.readFileSync`, `fs.writeFileSync`)
- **Mitigasi Eksis**: Terdapat blok `try...catch` yang menangkap error dan menulis log ke konsol server jika terjadi kegagalan.
- **Dampak Kondisional**: Pada dua permintaan bersamaan (*race condition*), berkas JSON akan saling menimpa log sebelumnya. Pada lingkungan produksi serverless (Vercel) atau kontainer Docker stateless, penyimpanan berkas lokal bersifat fana (hilang setelah container mati) atau bahkan melempar error *Read-only file system*.
- **Proposal Perbaikan Terikat**: Migrasikan penyimpanan audit log ke tabel database Postgres (`audit_logs`) menggunakan `supabaseAdmin` atau adaptor logging terpisah.
- **Pengujian yang Dibutuhkan**: Test penulisan konkurensi audit log dan verifikasi persistensi data.

---

### [LO-04] Tidak Adanya Validasi Peran dan Penugasan Batch pada Penilaian Mentor
- **Prioritas**: **P1 (Tinggi)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**:
  - `src/app/(lms)/(dashboard)/mentor/assignments/actions.ts:348-430` (fungsi `gradeSubmission`)
  - `src/app/(lms)/(dashboard)/mentor/projects/actions.ts:349-430` (fungsi `gradeSubmission`)
  - `src/app/(lms)/(dashboard)/mentor/portfolio-review/actions.ts:68-95` (fungsi `reviewPortfolio`)
- **Mitigasi Eksis**: Pada fungsi pembacaan data (`getMentorSubmissions`), query dibatasi berdasarkan batch yang diajar mentor. Namun fungsi penulisan (`gradeSubmission` dan `reviewPortfolio`) hanya mengecek `if (!authData.user)` tanpa memverifikasi peran atau relasi batch.
- **Dampak Kondisional**: Pengguna dengan peran siswa atau mentor dari batch berbeda dapat memanggil server action `gradeSubmission` dengan `submissionId` sembarang untuk mengubah nilai dan memberikan feedback pada tugas siswa lain.
- **Proposal Perbaikan Terikat**:
  1. Periksa `users.role` pemanggil (wajib `mentor` atau `admin`).
  2. Pastikan pemanggil terdaftar di tabel `batch_mentors` untuk `batch_id` pemilik tugas tersebut.
- **Pengujian yang Dibutuhkan**: Test upaya penilaian tugas oleh siswa (ekspektasi gagal 403), test penilaian oleh mentor batch lain (ekspektasi gagal), test penilaian oleh mentor yang sah (ekspektasi sukses).

---

### [LO-05] Akses Data Percobaan Kuis Seluruh Siswa Menggunakan Service Role Key Tanpa Otorisasi
- **Prioritas**: **P1 (Tinggi)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts:5-24` (fungsi `fetchQuizAttemptsByQuizIds`)
- **Mitigasi Eksis**: Tidak ada. Kode sengaja menggunakan service role key untuk membypass RLS: `// Use service role key to bypass RLS since mentors don't have RLS policy for quiz_attempts`.
- **Dampak Kondisional**: Pemanggil manapun dapat mengirimkan array ID kuis dan memperoleh daftar lengkap nama siswa dan nilai kuis mereka.
- **Proposal Perbaikan Terikat**: Autentikasi sesi pemanggil, pastikan pemanggil adalah mentor yang ditugaskan pada batch kuis tersebut, atau delegasikan pembacaan data via RLS policy resmi daripada bypass tak terkontrol.
- **Pengujian yang Dibutuhkan**: Test proteksi otorisasi pemanggilan server action `fetchQuizAttemptsByQuizIds`.

---

### [LO-06] Risiko Penerbitan Sertifikat pada Siswa yang Masih Aktif dan Tabrakan Nomor Sertifikat
- **Prioritas**: **P1 (Tinggi)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**:
  - `src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx:90-95` (Filter menyertakan `status === 'aktif'`)
  - `src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx:122` (Penomoran: `Math.floor(Math.random() * 10000)`)
  - `src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx:160-190` (Generasi PDF jsPDF dan upload storage di browser)
- **Mitigasi Eksis**: Jalur verifikasi publik (`public-certificate.server.ts`) memvalidasi format sertifikat secara ketat, namun tidak dapat mendeteksi apakah sertifikat tersebut salah diterbitkan kepada siswa yang belum lulus.
- **Dampak Kondisional**: Siswa yang belum lulus (masih berstatus `aktif`) akan ikut diterbitkan sertifikatnya dalam penerbitan massal. Generator nomor berbasis angka acak 4-digit memiliki probabilitas tabrakan tinggi dan berisiko menghasilkan nomor duplikat.
- **Proposal Perbaikan Terikat**:
  1. Hapus filter `status === 'aktif'`, hanya izinkan `status === 'lulus'` atau `status === 'selesai'`.
  2. Gunakan penomoran berbasis sekuens database atau hash deterministik unik.
  3. Pindahkan proses penerbitan sertifikat ke background worker/server action berulang dengan transaksi yang dapat di-rollback.
- **Pengujian yang Dibutuhkan**: Test filter kelulusan sertifikat, test keunikan penomoran sertifikat pada volume tinggi.

---

### [LO-07] Tidak Adanya Persistensi Progres Penyelesaian Materi Pembelajaran (*Client-Only State*)
- **Prioritas**: **P2 (Sedang)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx:43-45` (fungsi `handleMarkAsComplete`)
- **Mitigasi Eksis**: Tidak ada.
- **Dampak Kondisional**: Ketika siswa menekan "Tandai Selesai", hanya React state lokal yang berubah. Saat siswa berpindah halaman atau me-refresh peramban, status penyelesaian kembali menjadi belum selesai, dan sistem tidak mencatat riwayat pemenuhan materi pembelajaran.
- **Proposal Perbaikan Terikat**: Tambahkan tabel progres (misal `user_material_progress`) dan server action `markMaterialCompleted(materialId)` yang memvalidasi hak akses siswa terhadap materi dan mencatat waktu penyelesaian.
- **Pengujian yang Dibutuhkan**: Test persistensi status selesai materi pada reload halaman.

---

### [LO-08] Berkas Tugas Disimpan pada Bucket Publik Tanpa Validasi Format dan Ukuran
- **Prioritas**: **P2 (Sedang)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**:
  - `src/app/(lms)/(dashboard)/siswa/assignments/page.tsx:185-205`
  - `src/app/(lms)/(dashboard)/siswa/assignments/[assignmentId]/page.tsx:95-115`
- **Mitigasi Eksis**: Penamaan berkas menggunakan format `${userId}_${taskId}_${Date.now()}` untuk mencegah penimpaan berkas antar siswa.
- **Dampak Kondisional**: Berkas tugas diunggah langsung ke bucket `'task-submissions'` dan URL publik (`getPublicUrl`) disimpan ke database. Siapapun yang memperoleh tautan dapat mengunduh berkas tugas siswa. Tidak adanya validasi tipe berkas memungkinkan unggahan berkas HTML berbahaya (Stored XSS) atau berkas berukuran sangat besar yang menghabiskan kuota storage.
- **Proposal Perbaikan Terikat**: Batasi unggahan hanya pada tipe MIME yang diizinkan (PDF, ZIP, DOCX, gambar), terapkan batas ukuran maksimum (misal 10MB), dan gunakan bucket privat dengan signed URL berbatas waktu untuk akses mentor/admin/pemilik.
- **Pengujian yang Dibutuhkan**: Test penolakan unggahan berkas executable/HTML, test pembatasan ukuran berkas.

---

### [LO-09] Kerentanan Siklus Pengiriman Email Pengingat Kelas terhadap Kegagalan Tunggal
- **Prioritas**: **P2 (Sedang)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/lib/class-reminders.server.ts:64-83` (Loop pemanggilan `await sendEmail(...)`)
- **Mitigasi Eksis**: Pengecekan tabel `class_reminder_logs` mencegah pengiriman ulang sesi yang sudah sukses dikirim jika `forceResend` bernilai salah.
- **Dampak Kondisional**: Pemanggilan `sendEmail` di dalam loop penerima tidak dibungkus dalam blok `try...catch` perorangan. Jika satu alamat email mengalami timeout SMTP atau galat penyedia, eksekusi terlempar ke *outer catch* (baris 89), menghentikan pengiriman email ke seluruh siswa dan mentor lain pada sesi tersebut, dan membatalkan pencatatan log `class_reminder_logs`.
- **Proposal Perbaikan Terikat**: Bungkus setiap pengiriman `sendEmail` individual dalam blok `try...catch` tersendiri, catat status per penerima, dan pastikan rekapitulasi `class_reminder_logs` tetap disimpan meskipun terdapat kegagalan parsial.
- **Pengujian yang Dibutuhkan**: Test simulasi galat pengiriman email pada penerima kedua dan verifikasi kelanjutan pengiriman pada penerima berikutnya.

---

### [LO-10] Diskoneksi Antara Modul Karya Siswa (`portfolio_projects`) dan Portofolio Publik
- **Prioritas**: **P2 (Sedang)**
- **Status**: `PARTIALLY_MITIGATED`
- **Lokasi Kode**:
  - `src/lib/public-portfolio.server.ts:1-120` (Hanya mengambil sertifikat)
  - `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx:100-140` (Tidak merender proyek)
  - `src/app/(lms)/(dashboard)/siswa/portfolio/page.tsx:64-75` (Tautan etalase publik)
- **Mitigasi Eksis**: Modul publik di-hardened dengan sangat baik untuk mencegah kebocoran data dengan hanya menampilkan DTO minimal sertifikat valid yang sudah disetujui admin dan pemilik.
- **Dampak Kondisional**: Terdapat ketidaksesuaian fungsional: siswa membuat karya di menu "Portofolio Saya" dengan harapan karyanya tampil di etalase publik, namun halaman publik `/portfolio/[username]` hanya menampilkan sertifikat kelulusan.
- **Proposal Perbaikan Terikat**: Jika proyek karya siswa hendak dipublikasikan, tambahkan model DTO proyek publik yang tervalidasi mentor dan disetujui admin ke dalam `public-portfolio.server.ts`.
- **Pengujian yang Dibutuhkan**: Test batas privasi karya siswa yang belum tervalidasi.

---

### [LO-11] Rekap Kehadiran Global Admin Masih Menggunakan Data Mock Statis
- **Prioritas**: **P3 (Rendah)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/admin/reports/attendance/page.tsx:10-18` (Data statis array `students`)
- **Mitigasi Eksis**: Laporan kehadiran untuk ekspor Excel pada `admin/reports/page.tsx` sudah terhubung dengan data basis data (`enrollments.attendance_percentage`).
- **Dampak Kondisional**: Halaman antarmuka Rekap Kehadiran Global menampilkan data tiruan (*Budi Santoso, Siti Aminah*) sehingga administrator tidak dapat melihat matriks absensi riil per sesi.
- **Proposal Perbaikan Terikat**: Hubungkan tabel rekap kehadiran dengan agregasi data tabel `attendances` dan `sessions`.
- **Pengujian yang Dibutuhkan**: Test rendering data kehadiran dari state basis data.

---

### [LO-12] Halaman Pengumpulan Tugas Langsung Melewati Validasi Keterdaftaran Kelas
- **Prioritas**: **P2 (Sedang)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/siswa/assignments/[assignmentId]/page.tsx:37-60, 90-130`
- **Mitigasi Eksis**: Halaman daftar tugas (`siswa/assignments/page.tsx`) memvalidasi keterdaftaran batch dan tier. Namun halaman detail penyerahan tugas `[assignmentId]/page.tsx` tidak memverifikasi apakah siswa yang login terdaftar di batch pemilik tugas tersebut.
- **Dampak Kondisional**: Siswa dari Batch A yang mengetahui UUID `assignmentId` dari Batch B dapat mengakses halaman dan mengumpulkan jawaban tugas yang bukan peruntukannya.
- **Proposal Perbaikan Terikat**: Lakukan verifikasi relasi `enrollments` siswa terhadap batch sesi tugas tersebut sebelum menampilkan detail tugas atau menerima penyerahan tugas reguler.
- **Pengujian yang Dibutuhkan**: Test penolakan akses pengumpulan tugas untuk siswa di luar batch.

---

### [LO-13] Pengelolaan Sesi, Materi, dan Tugas Mentor Menggunakan Kueri Klien Langsung
- **Prioritas**: **P2 (Sedang)**
- **Status**: `NEEDS_RUNTIME_EVIDENCE`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx:125-240`
- **Mitigasi Eksis**: Di sisi antarmuka pengguna hanya ditampilkan kepada mentor. Apabila Supabase RLS aktif di lingkungan database, penulisan tidak sah dapat ditolak oleh policy. Namun status RLS di runtime produksi belum terverifikasi secara pasti.
- **Dampak Kondisional**: Operasi penambahan materi, penghapusan tugas, penambahan kuis, dan pencatatan absensi manual dilakukan via `createClient()` klien browser. Jika policy RLS tidak terkonfigurasi dengan ketat, pengguna manapun dapat melakukan mutasi terhadap struktur kelas.
- **Proposal Perbaikan Terikat**: Bungkus seluruh operasi mutasi sesi dan materi dalam server action dengan pengecekan `batch_mentors` atau verifikasi ketat RLS pada tabel `sessions`, `materials`, `tasks`, dan `attendances`.
- **Pengujian yang Dibutuhkan**: Audit policy RLS Supabase pada skema tabel pembelajaran.

---

### [LO-14] Tampilan Nilai Komponen Siswa pada Halaman Admin Masih Berisi Nilai Nol Statis
- **Prioritas**: **P3 (Rendah)**
- **Status**: `SOURCE_CONFIRMED_GAP`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/admin/grades/page.tsx:55-65` (`quiz: 0, task: 0, finalProject: 0 // Belum ada tabel detail kuis`)
- **Mitigasi Eksis**: Nilai total diambil dari kolom `enrollments.final_grade`.
- **Dampak Kondisional**: Tampilan rincian nilai kuis, tugas, dan proyek pada dasbor admin tidak merefleksikan nilai riil dari tabel `quiz_attempts` dan `manual_grades`.
- **Proposal Perbaikan Terikat**: Implementasikan pipeline agregasi nilai komponen akademik terbobot ke dalam nilai akhir siswa.
- **Pengujian yang Dibutuhkan**: Test kalkulasi nilai terbobot kuis, tugas, dan proyek.

---

## 5. Penghargaan atas Proteksi yang Telah Terpasang (*Credit Earlier Fixes*)

Sesuai instruksi audit, perlindungan yang telah diterapkan sebelumnya diverifikasi keberadaannya dan tidak dianggap hilang secara global:

1. **Integritas Chat (Audit Chat 9 & 10)**:
   - Akses chat diisolasi melalui `app_can_access_chat_room` dengan verifikasi relasi baca vs tulis.
   - Ruang pesan langsung (*direct room*) dibatasi tepat 2 partisipan kanonikal dengan pengecekan tier enrollment valid melalui `get_or_create_direct_chat_room`.
   - Tidak ada izin pintas admin global (*blanket admin bypass*) dan tidak ada kebocoran kontak di luar batch.
2. **DTO Sertifikat Publik Minimal**:
   - `public-certificate.server.ts` menerapkan pembatasan ketat 6 field dan memblokir pencarian sembarang berbasis ID internal.
3. **Penanganan Waktu Sertifikat Admin (`issued_at`)**:
   - Validasi kalender dan zona waktu ISO ketat tanpa rekayasa *default now* palsu. Nilai null ditangani secara graceful sesuai standar keamanan.
4. **Proteksi Ganda Portofolio Publik**:
   - `public-portfolio.server.ts` mewajibkan persetujuan pemilik (`portfolio_consent_settings`) DAN status moderasi admin (`approved`).
5. **Pekerja Pengingat Kelas Server-Only**:
   - `class-reminders.server.ts` diisolasi di lingkungan server, endpoint cron memvalidasi token rahasia cron terpercaya, dan menolak header palsu semata.

---

## 6. Dependensi & Paket Implementasi Perbaikan Terikat (*Bounded Packages*)

Perbaikan backend yang diusulkan dibagi menjadi 3 paket mandiri yang tidak saling merusak:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ PAKET 1: KUIS & INTEGRITAS PEMBELAJARAN (Prioritas P0 & P2)                │
│ Target:                                                                     │
│ - Buat server actions untuk kuis reguler (menghapus correct_answer di DTO). │
│ - Pindahkan penilaian kuis reguler sepenuhnya ke server-side.               │
│ - Tambahkan persistensi penandaan selesai materi belajar ke database.       │
│ Berkas:                                                                     │
│ - src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx                    │
│ - src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx   │
│ - src/app/actions/learning-quiz-actions.ts (Baru)                            │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ PAKET 2: OTORISASI PENILAIAN MENTOR & TUGAS (Prioritas P1 & P2)             │
│ Target:                                                                     │
│ - Tambahkan otorisasi peran & validasi batch_mentors di gradeSubmission.   │
│ - Validasi kepemilikan batch pada reviewPortfolio dan [assignmentId].       │
│ - Batasi akses fetchQuizAttemptsByQuizIds sesuai penugasan mentor.          │
│ Berkas:                                                                     │
│ - src/app/(lms)/(dashboard)/mentor/assignments/actions.ts                   │
│ - src/app/(lms)/(dashboard)/mentor/projects/actions.ts                      │
│ - src/app/(lms)/(dashboard)/mentor/portfolio-review/actions.ts              │
│ - src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts                       │
│ - src/app/(lms)/(dashboard)/siswa/assignments/[assignmentId]/page.tsx       │
└─────────────────────────────────────────────────────────────────────────────┘
                                      │
                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ PAKET 3: OPERASIONAL, LOG AUDIT & SERTIFIKAT (Prioritas P0 & P1)            │
│ Target:                                                                     │
│ - Otorisasi getAuditLogs (hanya Admin).                                     │
│ - Isolasi kegagalan individual email pada class-reminders.server.ts.        │
│ - Perbaiki filter kelulusan & penomoran unik pada certificate-manager.tsx.  │
│ - Rencana migrasi audit_logs dari JSON lokal ke tabel Postgres.             │
│ Berkas:                                                                     │
│ - src/utils/logger-actions.ts                                               │
│ - src/lib/class-reminders.server.ts                                         │
│ - src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 7. Daftar Verifikasi Residual yang Belum Dijalankan (*Verification Checklist*)

Dokumen ini disusun murni berdasarkan analisis kode statis (*source-only audit*). Aspek-aspek berikut **TIDAK DIJALANKAN** dan menjadi tanggung jawab tahapan pengujian runtime/staging:

- [ ] **Staging Database Definition / Engine Validation**: Verifikasi apakah RLS aktif dan menegakkan isolasi baris untuk tabel `quiz_attempts`, `task_submissions`, `materials`, `sessions`, dan `attendances`.
- [ ] **Pengujian Unit & Integrasi Otomatis**: Menjalankan test suite backend untuk menguji server action kuis dan penilaian tugas.
- [ ] **Pengujian Storage Supabase**: Menjalankan verifikasi kebijakan akses bucket `'task-submissions'` dan `'certificates'` terhadap pengunduhan tanpa autentikasi.
- [ ] **Pengujian Pengiriman Email SMTP**: Simulasi kegagalan koneksi SMTP untuk memastikan pengingat kelas tidak berhenti di tengah jalan.
- [ ] **Pengujian Pemicu Cron**: Verifikasi eksekusi cron harian dengan header otorisasi Bearer di lingkungan produksi/staging.
- [ ] **Lint & Build Test**: Pengujian `npm run lint` dan `npm run build` untuk memverifikasi kompatibilitas Next.js 16.3.3.

---

## 8. Batasan & Residual Backend

1. **Status Migrasi Database Tidak Diketahui**:
   - Draf migrasi 000004 hingga 000012 ada di direktori berkas SQL, namun status aplikasi skema tersebut ke database aktif tidak diverifikasi dalam audit ini. Keberadaan RLS pada tabel pembelajaran belum dapat dijadikan jaminan keamanan tanpa verifikasi engine database aktif.
2. **Ketiadaan Transaksi Multi-Sistem**:
   - Transaksi database SQL tidak mencakup kegagalan panggilan layanan pihak ketiga (seperti pengiriman email Nodemailer atau penyimpanan berkas Supabase Storage). Kerusakan atau *partial failure* pada alur pengingat kelas dan penerbitan sertifikat memerlukan penanganan *idempotency* tersendiri di tingkat aplikasi.
3. **Tidak Menetapkan Persentase Penyelesaian Proyek**:
   - Audit ini sengaja tidak mengeluarkan klaim persentase penyelesaian menyeluruh (misal: "backend 90% selesai") karena penyelesaian sesungguhnya bergantung pada pengujian dinamis di lingkungan staging dan penutupan celah-celah kritis yang ditemukan.
4. **Batas Kewenangan Subagen**:
   - Subagen ini bekerja dalam mandat **SOURCE-ONLY AUDIT**. Tidak ada perubahan kode aplikasi, modifikasi konfigurasi, eksekusi migrasi SQL, atau deployment yang dilakukan. Seluruh temuan diserahkan kepada agen utama (OpenAI) dan pemilik proyek untuk evaluasi implementasi.
