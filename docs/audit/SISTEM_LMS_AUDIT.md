# Laporan Audit Kode & Database Sistem LMS + Backend (Read-Only)

**Tanggal Audit**: 16 Oktober 2026  
**Status Audit**: Read-Only Code & Database Schema Compatibility Audit (Terkalibrasi)  
**Target Sistem**: Platform Learning Management System (LMS) E17 Course (`src/app/(lms)`, rute publik `/verify`, Server Actions, Cron, utilitas pendukung)  
**Metodologi**: Pemeriksaan statis kode sumber lokal, pencocokan silang terhadap data ekspor aktif Supabase PostgreSQL (1054 baris skema & 8 konfigurasi bucket storage), tanpa manipulasi data/mutasi runtime, serta menjaga keutuhan 189 file modifikasi kerja pengguna yang sudah ada.

---

## 1. Ringkasan Eksekutif (Executive Summary)

Audit independen secara mendalam telah dilaksanakan terhadap sistem LMS E17 Course yang mencakup area antarmuka peran (*Admin*, *Mentor*, *Siswa*), rute publik verifikasi sertifikat (`/verify/[certId]`), integrasi API / Server Actions Next.js 16, penjadwal latar belakang (*Cron daily class reminders*), serta kompatibilitasnya dengan skema basis data Supabase aktif berdasarkan data ekspor resmi.

### Inti Temuan Utama & Kalibrasi Bukti
1. **Perbedaan Antara Antarmuka (UI) dan Backend Riil**:  
   Secara visual, antarmuka dashboard telah terbangun. Namun, audit berbasis kode mengungkap bahwa beberapa alur operasional utama masih berstatus **UI Mock/Stub statis** (tanpa handler atau hanya memicu `alert()`), seperti halaman pembuatan tugas mentor (`mentor/assignments/create`), detail validasi portofolio kelulusan mentor (`mentor/portfolio-review/[id]`), rekap kehadiran global admin (`admin/reports/attendance`), dan fitur upload massal / unduh PDF sertifikat admin (`admin/certificates`).
2. **Inkompatibilitas Skema Basis Data Aktif (Snapshot Schema Incompatibility)**:  
   - **Subsistem BNSP**: Kode LMS mengimplementasikan integrasi sertifikasi profesi BNSP pada rute admin, mentor, dan siswa (`lib/bnsp.server.ts`, `/admin/bnsp`, `/mentor/bnsp`, `/siswa/bnsp`, kuis BNSP, dan tugas BNSP). Namun, data ekspor skema aktif (46 tabel dasar publik + 1 view) membuktikan bahwa tabel `bnsp_progress` **TIDAK ADA**. Selain itu, kolom `is_bnsp` pada tabel `tasks` dan `quizzes` juga **TIDAK ADA**. Eksekusi fungsi helper `ensureBnspProgress` akan melempar *Error* saat dipanggil, dan query kurikulum siswa (`siswa/courses/page.tsx`) yang menyeleksi `quizzes(is_bnsp)` berpotensi mengembalikan objek galat skema dari PostgREST.
   - **Kolom `enrollments.tier`**: Sejumlah bagian kode LMS mencoba membaca dan memperbarui `enrollments.tier` (`siswa/courses`, `siswa/assignments`, `admin/batches/tier-actions`). Di skema basis data aktif, kolom `tier` tidak ada pada tabel `enrollments` (tier tersimpan pada relasi `checkout_orders` dan `video_access`). Pemanggilan `.select('batch_id, tier')` pada `siswa/courses/page.tsx` menghasilkan objek galat PostgREST yang mengarahkan *state* siswa ke tampilan *"Anda Belum Terdaftar"*.
3. **Risiko Otorisasi Server Actions & Keamanan Penilaian Kuis**:  
   - **Ketiadaan Pemeriksaan Sesi pada Server Actions Elevated**: Server Action pada `admin/users/actions.ts` (`createInternalUser`, `revokeUserAccess`, `updateUserRole`), `admin/mentors/actions.ts` (`createMentorAccount`, `assignBatchesToMentor`), dan `mentor/quizzes/actions.ts` (`fetchQuizAttemptsByQuizIds`) menggunakan `createAdminClient()` (klien elevated Service Role) tanpa validasi sesi (`auth.getUser()`) maupun pengecekan peran pemanggil sebelum instansiasi. Ini membuka risiko keterjangkauan aksi publik tanpa autentikasi.
   - **Kebocoran Kunci Jawaban Kuis Reguler & Evaluasi di Sisi Klien**: Pada kuis reguler siswa (`siswa/quiz/[quizId]/page.tsx`), seluruh baris `quiz_questions` termasuk kolom `correct_answer` dikirimkan ke peramban. Evaluasi skor dihitung di sisi klien melalui JavaScript dan hasil akhirnya langsung di-*insert* ke tabel `quiz_attempts` tanpa validasi server.
4. **Validasi Publik Sertifikat Terblokir RLS & Terjebak Mock Fallback**:  
   Tabel `public.certificates` dilindungi oleh RLS yang hanya mengizinkan *role* `authenticated`. Pengunjung umum / pihak ketiga anonim yang memindai QR code sertifikat pada `/verify/[certId]` akan ditolak oleh RLS (mengembalikan error / 0 baris), sehingga aplikasi jatuh ke blok *mock fallback* hardcoded ("Budi Santoso", skor 95) untuk kode demo tertentu, atau menampilkan *"Sertifikat Tidak Ditemukan"* untuk sertifikat asli lulusan.
5. **Koreksi Data Storage Bucket (8 Bucket Aktif Terverifikasi)**:  
   Laporan audit historis menduga 4 bucket penyimpanan (`task-submissions`, `avatars`, `certificate-templates`, `certificates`) belum tersedia. Data ekspor storage membuktikan bahwa **seluruh 8 bucket tersebut telah aktif di basis data**. Nilai batas ukuran *null* pada konfigurasi bucket menandakan tidak adanya batas override per-bucket (batas platform global tidak tercakup dalam ekspor). Bucket `task-submissions` disetel `public: true` dan kebijakan RLS storage-nya belum menerapkan isolasi kepemilikan folder pengguna.
6. **Status Agregasi Nilai dan Absensi**:  
   Pada kode sumber aplikasi yang diperiksa, tidak ditemukan logika komputasi otomatis yang mengakumulasikan nilai komponen tugas/kuis ke `enrollments.final_grade` atau kehadiran ke `enrollments.attendance_percentage`. Ekspor skema juga tidak memuat *trigger* agregasi yang terpasang pada tabel-tabel terkait. Namun, karena data ekspor tidak memuat kode tubuh fungsi SQL (*function bodies*) dan tidak memantau proses background eksternal, ketiadaan mutasi nilai di database live tidak dapat dipastikan secara mutlak; yang terverifikasi adalah antarmuka admin (`admin/grades/page.tsx`) saat ini meng-hardcode nilai komponen kuis, tugas, dan proyek akhir bernilai `0`.

---

## 2. Metodologi, Sumber Bukti, & Batasan Investigasi

### 2.1 Sumber Bukti Audit
Audit ini didasarkan secara ketat pada data dan kode faktual:
1. **Ekspor Skema Basis Data Supabase Aktif**: File `/mnt/c/Users/USER/Downloads/supabase-audit/supabase-schema-audit.csv.csv` (1054 baris detail JSON valid, mencakup 479 kolom, 162 constraint, 112 indeks, 54 status RLS, 183 kebijakan RLS, 14 trigger, 14 fungsi, 1 view, dan 35 nilai enum).
   - **47 Objek Publik**: 46 tabel dasar publik + 1 view (`marketing_leads_crm`).
   - **8 Objek Storage**: `buckets`, `buckets_analytics`, `buckets_vectors`, `migrations`, `objects`, `s3_multipart_uploads`, `s3_multipart_uploads_parts`, `vector_indexes`.
   - **Total Objek Tabel/View**: 55 entitas.
2. **Ekspor Konfigurasi Bucket Storage Aktif**: File `/mnt/c/Users/USER/Downloads/supabase-audit/supabase-buckets-audit.csv.csv` (8 bucket penyimpanan terkonfigurasi).
3. **Kode Sumber Aplikasi**: Seluruh berkas pada direktori `src/app/(lms)`, rute publik `src/app/verify`, middleware autentikasi `src/middleware.ts` & `src/utils/supabase/middleware.ts`, utilitas hak akses `src/lib/access-tier*`, komponen UI, serta rute API cron.
4. **Dokumentasi Framework**: Dokumen resmi Next.js 16 terpasang pada `node_modules/next/dist/docs/` (terutama panduan Server Actions, Data Security, dan Middleware).

### 2.2 Batasan Investigasi (Limitations)
- **Ketiadaan Tubuh Fungsi SQL (Function Bodies)**: Ekspor skema Supabase hanya mencakup tanda tangan fungsi (*signatures*), konfigurasi keamanan (*Security Definer*), tipe pengembalian, dan hak akses privilese; tidak mencakup kode implementasi SQL di dalam fungsi (seperti isi `app_is_lms_member()`, `guard_users_role()`, `handle_new_user()`, dsb.). Konsekuensinya, efektivitas isolasi baris pada kebijakan RLS diklasifikasikan sebagai **kondisional (unverified)** bergantung pada isi fungsi tersebut di server.
- **Ketiadaan Lingkungan Runtime Aktif**: Perintah startup lokal dev server (`npm run dev`) sebelumnya terhenti karena kendala dependensi native Linux (`@parcel/watcher-linux-x64-glibc`), serta `tsc` / `eslint` mengalami batas waktu (timeout). Tidak ada koneksi database live langsung yang dijalankan selama sesi audit ini.
- **Integritas Pekerjaan Pengguna**: Sebanyak 189 berkas modifikasi pengguna yang telah ada sebelumnya dipertahankan sepenuhnya tanpa diubah atau di-*reset*.

### 2.3 Skema Klasifikasi Bukti
Setiap temuan dalam laporan ini diklasifikasikan ke dalam kategori berikut:
- **Verified Code**: Fakta ditemukan dan diverifikasi langsung pada baris kode sumber aplikasi.
- **Verified Schema**: Fakta ditemukan dan diverifikasi langsung pada data ekspor skema basis data aktif Supabase.
- **Conditional**: Logika bergantung pada kondisi eksternal yang belum terverifikasi (misal: isi tubuh fungsi PostgreSQL atau konfigurasi server runtime).
- **Runtime Untested**: Perilaku terindikasi dari analisis statis namun belum diuji melalui koneksi HTTP / peramban aktif.
- **Failed (Schema Incompatible)**: Ketidaksesuaian skema di mana struktur database saat ini tidak menyediakan entitas/kolom yang diharapkan oleh kode aplikasi.

---

## 3. Matriks Fitur LMS Lintas Peran (Feature Matrix)

> **Catatan Kepatuhan Audit**: Sesuai kebijakan verifikasi, **TIDAK ADA SATU PUN** alur yang diberi label *"Fully Working"* atau *"100% Selesai"* semata-mata dari inspeksi kode statis tanpa pengujian end-to-end yang berhasil di lingkungan runtime.

### 3.1 Peran Administrator (Admin)

| Modul / Fitur | Path Rute / Berkas Utama | Status Frontend | Status Backend | Status Skema DB | Status Bukti & Risiko | Ringkasan Temuan & Limitasi |
|---|---|---|---|---|---|---|
| **Dasbor Utama Admin** | `admin/page.tsx` | Lengkap (Metrik, Chart, Kalender) | Client-side Supabase query | Kompatibel parsial | Verified Code & Schema | Menampilkan metrik pengguna dan batch. Chart membaca `enrollments`. Peringatan membaca `bulk_import_jobs` & `batch_weight_requests`. |
| **Manajemen Pengguna & Staf** | `admin/users/page.tsx`, `admin/users/actions.ts` | Lengkap (Tabel, Modal Tambah, Role Switch) | Server Action (`createAdminClient`) | Kompatibel skema | Verified Code (Celah Otorisasi) | Server Actions tidak memvalidasi sesi/peran pemanggil sebelum mengeksekusi operasi elevated pada basis data auth dan profil. |
| **Manajemen Mentor & Assignment** | `admin/mentors/page.tsx`, `admin/mentors/actions.ts` | Lengkap (Form tambah, modal assign batch) | Server Action (`createAdminClient`) | Kompatibel (`batch_mentors`, `users`) | Verified Code (Celah Otorisasi) | Aksi `createMentorAccount`, `assignBatchesToMentor`, `removeMentor` tidak memeriksa identitas atau hak akses pemanggil. |
| **Manajemen Program & Kurikulum** | `admin/programs/[programId]/page.tsx`, `admin/programs/actions.ts` | Lengkap (Builder sesi, sync ke marketing) | Server Action & Client Supabase | Kompatibel `program_sessions` | Verified Code & Schema | Aksi CRUD program tidak mengecek role admin. Tabel template materi/tugas/kuis tingkat program tidak tersambung ke antarmuka. |
| **Manajemen Batch & Sesi** | `admin/batches/[batchId]/page.tsx` | Parsial (Sesi, siswa, tab kehadiran mock) | Client Supabase & Tier Actions | Inkompatibel skema (`enrollments.tier`) | Failed (Inkompatibilitas Skema) | Query siswa membaca `enrollments.tier` yang tidak ada di skema DB. Tab kehadiran sesi berupa tampilan teks mock statis. |
| **Impor Siswa Massal (Bulk Import)** | `admin/students/import/page.tsx`, `admin/students/import/actions.ts` | Lengkap (Dropzone Excel/CSV, mapping preview) | Server Action (`processBulkImport`) | Kompatibel (`bulk_import_jobs`, `enrollments`) | Runtime Untested | Menyetel kata sandi bersama bawaan yang di-hardcode. Pendaftaran mengisi `enrollments` menggunakan fallback default `'manual_admin'`. |
| **Nilai & Peringkat Kelas** | `admin/grades/page.tsx` | Lengkap (Tabel ranking & distribusi) | Client Supabase query | Inkompatibel fungsional | Verified Code | Membaca `final_grade`, namun nilai kuis, tugas, dan proyek di-hardcode bernilai `0`. Tidak ada fungsi agregasi di kode aplikasi. |
| **Rekap Absensi Global** | `admin/reports/attendance/page.tsx` | Mock Total | Tidak ada backend / handler | Tidak terhubung ke `attendances` | Verified Code (UI Mock) | Seluruh baris tabel siswa (5 entri dummy) statis; tombol ekspor ke Excel tidak memiliki event handler. |
| **Registry & Template Sertifikat** | `admin/certificates/page.tsx` | Parsial (Tabel, Modal Template, Modal Bulk) | Client Supabase (Read/Revoke) | Kompatibel `certificates` | Verified Code (Mock Parsial) | Tombol "Simpan Template" hanya memicu `alert()`. "Upload Manual" hanya simulasi `setTimeout`. Tombol "Unduh PDF" tidak memiliki aksi. |
| **Penerbitan Sertifikat Per Batch** | `admin/batches/[batchId]/certificate-manager.tsx` | Lengkap (Canvas/jsPDF, QR Code) | Client Supabase (Upload & DB Insert) | Kompatibel `certificates` | Runtime Untested | Generator sertifikat berjalan di sisi peramban. Berkas PDF diunggah langsung ke bucket `certificates`. |
| **Tiket Bantuan (Helpdesk)** | `admin/helpdesk/page.tsx`, `admin/helpdesk/actions.ts` | Lengkap (Daftar tiket, chat dialog) | Server Action (`createClient`) | Kompatibel (`helpdesk_tickets`, `helpdesk_messages`) | Verified Code & Schema | Terlindungi kebijakan RLS admin. Admin dapat membaca seluruh tiket, membalas pesan, dan memperbarui status tiket. |
| **Siaran Massal (Broadcast)** | `admin/broadcast/page.tsx`, `admin/broadcast/actions.ts` | Lengkap (Form target, subjek, pesan) | Server Action (`createClient`) | Kompatibel (`broadcasts`, `in_app_notifications`) | Verified Code | Menyimpan ke tabel `broadcasts` dan memasukkan notifikasi massal ke `in_app_notifications`. Mengecek string role `'admin'`. |
| **Pengaturan Global LMS** | `admin/settings/page.tsx`, `admin/settings/actions.ts` | Lengkap (Form bobot, kontak, absensi min) | Server Action (`global_settings`) | Kompatibel `global_settings` (id=1) | Verified Code & Schema | Terproteksi RLS DB untuk pembaruan admin. Skema pembobotan global bertentangan dengan bobot lokal pada batch. |
| **Penilaian BNSP Admin** | `admin/bnsp/page.tsx`, `admin/bnsp/actions.ts` | Lengkap (Filter batch, modal penilaian asesor) | Server Action (`bnsp.server.ts`) | Inkompatibel skema (`bnsp_progress` tidak ada) | Failed (Inkompatibilitas Skema) | Eksekusi melempar exception basis data saat dipanggil karena tabel `bnsp_progress` dan kolom `is_bnsp` tidak tersedia di database. |

---

### 3.2 Peran Mentor

| Modul / Fitur | Path Rute / Berkas Utama | Status Frontend | Status Backend | Status Skema DB | Status Bukti & Risiko | Ringkasan Temuan & Limitasi |
|---|---|---|---|---|---|---|
| **Dasbor Mentor** | `mentor/page.tsx`, `mentor/client.tsx` | Lengkap (Statistik, Batch aktif, Notifikasi) | Server Component (`createClient`) | Kompatibel (`batch_mentors`, `sessions`) | Verified Code | Memuat batch mentor dan menghitung agenda kelas. Pengalihan unauthenticated keliru mengarah ke login ritel `/pembeli/login`. |
| **Detail Batch & Sesi Mentor** | `mentor/batches/[batchId]/page.tsx` | Parsial (Tab Kurikulum, Proyek, Pengumuman) | Client Supabase query | Inkompatibel batasan sesi & `is_bnsp` | Verified Code (Check Constraint) | Pembuatan proyek akhir mencari nilai maksimum `order_number` lalu ditambah 1; menghasilkan nilai 11 pada batch 10 sesi yang melanggar constraint DB. |
| **Tab Pengumuman Batch Mentor** | `mentor/batches/[batchId]/page.tsx` (baris 526–571) | Mock Total | Tidak ada state / handler | Tidak terhubung ke backend | Verified Code (UI Mock) | Input judul pengumuman, textarea pesan, dan tombol "Kirim Sekarang" tanpa handler; riwayat broadcast berupa markup statis. |
| **Detail Sesi, Materi & Absensi** | `mentor/batches/[batchId]/sessions/[sessionId]/page.tsx` | Lengkap (Materi, Tugas, Kuis, Presensi) | Client Supabase direct mutation | Kompatibel `sessions`, `attendances` | Verified Code & Schema | Mentor dapat mengelola materi sesi dan menandai presensi kehadiran siswa per sesi. |
| **Quiz Builder Sesi** | `mentor/batches/.../quiz-builder-client.tsx` | Lengkap (Input soal pilihan ganda A/B/C/D) | Client Supabase (`quiz_questions`) | Kompatibel `quiz_questions` | Verified Code & Schema | Menyimpan opsi soal dalam kolom JSONB dan teks `correct_answer` langsung ke tabel `quiz_questions`. |
| **Pembuatan Tugas Baru Mentor** | `mentor/assignments/create/page.tsx` | Mock Total | Tidak ada form handler | Tidak terhubung | Verified Code (UI Mock) | Dropdown batch dan sesi hardcoded; tombol "Distribusikan Tugas" berada di luar form tanpa event listener. |
| **Review & Penilaian Tugas** | `mentor/assignments/page.tsx`, `mentor/assignments/actions.ts` | Lengkap (Filter status, modal beri nilai) | Server Action (`manual_grades`) | Kompatibel (`task_submissions`, `manual_grades`) | Verified Code (Celah Otorisasi) | Aksi `gradeSubmission` tidak memvalidasi apakah pengguna login merupakan mentor yang ditugaskan pada batch terkait. |
| **Review & Penilaian Proyek Akhir** | `mentor/projects/page.tsx`, `mentor/projects/actions.ts` | Lengkap (Filter batch, modal scoring) | Server Action (`manual_grades`) | Kompatibel (`task_submissions`, `manual_grades`) | Verified Code (Celah Otorisasi) | Serupa dengan tugas mandiri, otorisasi penugasan mentor pada batch tidak divalidasi di dalam Server Action. |
| **Pemantauan Kuis Mentor** | `mentor/quizzes/page.tsx`, `mentor/quizzes/actions.ts` | Lengkap (Daftar pengerjaan kuis siswa) | Server Action (`fetchQuizAttemptsByQuizIds`) | Kompatibel `quiz_attempts` | Verified Code (Celah Otorisasi) | Server Action membaca riwayat kuis siswa menggunakan `SUPABASE_SERVICE_ROLE_KEY` tanpa autentikasi caller. |
| **Validasi Portofolio Siswa (List)** | `mentor/portfolio-review/page.tsx`, `mentor/portfolio-review/actions.ts` | Lengkap (Tabel pengajuan portofolio) | Server Action (`portfolio_projects`) | Kompatibel `portfolio_projects` | Verified Code & Schema | Mengambil proyek siswa berstatus `pending` pada batch yang diampu oleh mentor login. |
| **Detail Validasi Portofolio** | `mentor/portfolio-review/[id]/page.tsx` | Mock Total | Tidak ada backend | Menggunakan `MOCK_PORTFOLIO` | Verified Code (UI Mock) | Mengabaikan parameter ID rute; menampilkan data fiktif Budi Santoso. Tombol "Setujui" & "Tolak" hanya memanggil `alert()`. |
| **Penilaian BNSP Mentor** | `mentor/bnsp/page.tsx`, `admin/bnsp/actions.ts` | Lengkap (UI asesmen kompetensi) | Server Action | Inkompatibel skema (`bnsp_progress` tidak ada) | Failed (Inkompatibilitas Skema) | Mengalami database error saat dibuka karena tabel `bnsp_progress` tidak terdaftar pada skema Supabase aktif. |
| **Pesan Langsung (Direct Chat)** | `mentor/messages/page.tsx`, `mentor/messages/actions.ts` | Lengkap (Chat mentor-siswa) | Server Action & Realtime Supabase | Kompatibel (`chat_rooms`, `messages`) | Verified Code & Schema | Jalur pembuatan ruang direct tersedia di kode. Otomasi ruang grup belum ditemukan pada kode/trigger yang diekspor; data manual dan job eksternal belum diperiksa. |
| **Tiket Bantuan Mentor** | `mentor/helpdesk/page.tsx`, `mentor/helpdesk/actions.ts` | Lengkap (Pengajuan tiket bantuan mentor) | Server Action (`helpdesk_tickets`) | Kompatibel | Verified Code & Schema | Mentor dapat mengajukan tiket bantuan kendala kelas kepada tim administrator. |

---

### 3.3 Peran Siswa

| Modul / Fitur | Path Rute / Berkas Utama | Status Frontend | Status Backend | Status Skema DB | Status Bukti & Risiko | Ringkasan Temuan & Limitasi |
|---|---|---|---|---|---|---|
| **Dasbor Utama Siswa** | `siswa/page.tsx`, `siswa/client.tsx` | Lengkap (Jadwal, Pengumuman, Kartu Paket) | Server Component (`createClient`) | Kompatibel sebagian | Verified Code | Menampilkan ringkasan status belajar. Mengabaikan enrollment kedua dan seterusnya (hanya mengevaluasi `enrollments[0]`). |
| **Daftar Kelas & Sesi Siswa** | `siswa/courses/page.tsx` | Lengkap (Akordion sesi, materi, tugas, kuis) | Client Supabase query | Inkompatibel skema (`enrollments.tier`) | Failed (Inkompatibilitas Skema) | Pemanggilan `.select('batch_id, tier').single()` gagal di runtime DB, mengarahkan siswa aktif ke status *"Anda Belum Terdaftar"*. |
| **Viewer Pembelajaran Siswa** | `siswa/learn/[sessionId]/[materialId]/page.tsx` | Lengkap (Player video / PDF viewer) | Client Supabase query | Kompatibel `materials` | Verified Code (Defek State) | Tombol "Tandai Selesai" hanya mengubah state React lokal tanpa pernah menulis entri ke tabel `material_progress`. |
| **Pengumpulan Tugas Siswa** | `siswa/assignments/[assignmentId]/page.tsx` | Lengkap (Form upload file / input teks) | Client Supabase & Server Action | Kompatibel bucket & `task_submissions` | Verified Code & Schema | Berkas diunggah ke bucket `task-submissions` (public) dan tercatat ke tabel `task_submissions`. |
| **Pengumpulan Proyek Akhir** | `siswa/projects/[projectId]/page.tsx` | Lengkap (Upload berkas proyek akhir) | Client Supabase & Server Action | Inkompatibel skema (`enrollments.tier`) | Conditional | Validasi tier membaca `enrollments.tier` yang berpotensi gagal bila relasi fallback tidak tertangani. |
| **Pengerjaan Kuis Siswa** | `siswa/quiz/[quizId]/page.tsx` | Lengkap (Stepper soal pilihan ganda) | Client Supabase direct insert | Kompatibel `quiz_attempts` | Verified Code (Celah Integritas) | Kunci jawaban terbaca di peramban; penghitungan nilai dilakukan di sisi klien; siswa dapat menyuntikkan skor via insert langsung. |
| **Daftar Sertifikat Siswa** | `siswa/certificates/page.tsx` | Lengkap (Kartu sertifikat & tombol unduh) | Client Supabase query | Kompatibel `certificates` | Verified Code & Schema | Siswa terautentikasi dapat melihat daftar sertifikat yang diterbitkan untuk enrollment miliknya dan mengunduh berkas PDF. |
| **Portofolio Siswa** | `siswa/portfolio/page.tsx`, `siswa/portfolio/actions.ts` | Lengkap (Kelola showcase proyek pribadi) | Server Action (`portfolio_projects`) | Kompatibel `portfolio_projects` | Verified Code & Schema | Siswa dapat mengelola entri proyek karya pribadi dan mengajukan validasi ke mentor kelas. |
| **Portal Sertifikasi BNSP Siswa** | `siswa/bnsp/page.tsx`, `siswa/assignments/bnsp-actions.ts` | Lengkap (3 tahapan sertifikasi APL-01/02) | Server Action (`bnsp.server.ts`) | Inkompatibel skema (`bnsp_progress` tidak ada) | Failed (Inkompatibilitas Skema) | Halaman melempar exception saat dibuka karena tabel `bnsp_progress` tidak ditemukan di basis data. |
| **Akses Video Mandiri** | `siswa/video/page.tsx` | Lengkap (Galeri video bertingkat tier) | Server Component (`video_access`) | Kompatibel `video_access` | Verified Code & Schema | Membatasi pemutaran video pembelajaran mandiri berdasarkan kapabilitas tier pengguna (`junior`, `expert`, `complete`). |
| **Pesan Siswa (Chat)** | `siswa/messages/page.tsx`, `siswa/messages/actions.ts` | Lengkap (Chat personal ke mentor) | Server Action & Realtime | Kompatibel (`chat_rooms`, `messages`) | Verified Code & Schema | Siswa dapat memulai ruang obrolan langsung (*direct*) dengan mentor kelasnya. |
| **Tiket Bantuan Siswa** | `siswa/helpdesk/page.tsx`, `siswa/helpdesk/actions.ts` | Lengkap (Form komplain / bantuan) | Server Action (`helpdesk_tickets`) | Kompatibel | Verified Code & Schema | Siswa dapat membuat tiket komplain dukungan dan berdialog dengan tim administrator. |

---

### 3.4 Rute Publik & Background Worker

| Modul / Fitur | Path Rute / Berkas Utama | Status Frontend | Status Backend | Status Skema DB | Status Bukti & Risiko | Ringkasan Temuan & Limitasi |
|---|---|---|---|---|---|---|
| **Verifikasi Sertifikat Publik** | `src/app/verify/[certId]/page.tsx` | Lengkap (Tampilan keaslian sertifikat & status) | Client Supabase query (Anon) | Terblokir RLS (`certificates` role authenticated) | Verified Code & Schema (Defek Akses) | Pengunjung publik anonim ditolak oleh RLS; aplikasi selalu jatuh ke data mock dummy atau status *"Sertifikat Tidak Ditemukan"*. |
| **Pengingat Kelas Harian (Cron)** | `src/app/api/cron/daily-class-reminder/route.ts` | Tidak ada (Endpoint API) | Route Handler & Server Action (`class-reminder-actions.ts`) | Kompatibel `sessions`, `batches` | Verified Code & Schema | Terproteksi otorisasi header `CRON_SECRET` / sesi admin. Mengirim email dan in-app notifikasi untuk sesi kelas hari H (WIB). |

---

## 4. Rekonsiliasi & Validasi Temuan Lama vs Ekspor Nyata

### 4.1 Agregasi Nilai Siswa (Grade Aggregation)
- **Status Validasi**: **TERBUKTI PADA KODE SUMBER; STATUS BASIS DATA EKSTERNAL TIDAK DAPAT DIPASTIKAN MUTLAK**.
- **Bukti Kode**:  
  Pada `src/app/(lms)/(dashboard)/admin/grades/page.tsx` baris 61–74, komponen nilai kuis, tugas, dan proyek akhir ditulis statis:
  ```typescript
  quiz: 0, // Belum ada tabel detail kuis
  task: 0, // Belum ada tabel detail tugas
  finalProject: 0, // Belum ada tabel detail proyek
  total: finalGrade,
  ```
  Total nilai hanya membaca kolom `enrollments.final_grade`.
- **Bukti Skema**:  
  Pemeriksaan terhadap 14 trigger dan 14 fungsi yang diekspor membuktikan **tidak ada trigger agregasi nilai** yang terpasang pada tabel `attendances`, `task_submissions`, `quiz_attempts`, `manual_grades`, maupun `enrollments`. Di seluruh repositori kode `src/`, tidak ada fungsi internal yang memperbarui `enrollments.final_grade`.
- **Kalibrasi Bukti**:  
  Karena data ekspor tidak menyertakan tubuh fungsi SQL (*function bodies*) dan tidak memantau proses background eksternal di luar repositori, tidak dapat dibuktikan secara mutlak bahwa nilai tersebut pasti nol atau tidak pernah diperbarui oleh proses eksternal. Yang terbukti secara pasti adalah kode aplikasi LMS tidak memiliki mekanisme pembaruan agregat nilai.

### 4.2 Fallback Mock Verifikasi Sertifikat Publik & Kebijakan RLS
- **Status Validasi**: **TERBUKTI**.
- **Bukti Kode**:  
  Pada `src/app/verify/[certId]/page.tsx` baris 46–78, query dijalankan menggunakan klien publik anonim (`createClient()`). Ketika query mengembalikan error atau data kosong, kode jatuh ke blok fallback baris 68–76:
  ```typescript
  const mockCert = MOCK_CERTIFICATES[certId]
  if (mockCert) {
    setCert(mockCert)
    setState(mockCert.state)
  } else {
    setState("not_found")
  }
  ```
- **Bukti Skema**:  
  Tabel `public.certificates` memiliki RLS aktif dengan 4 kebijakan yang semuanya secara eksklusif disetel untuk peranan `authenticated` (`Allow select/insert/update/delete for authenticated users` dengan `app_is_lms_member()`). **Tidak ada kebijakan SELECT untuk role `anon`** pada tabel `certificates` maupun `enrollments`.
- **Dampak Nyata**:  
  Pengunjung umum tanpa login akan ditolak oleh RLS. Jika kode verifikasi cocok dengan mock demo (seperti `V-A8X9K2`), sistem menampilkan sertifikat dummy "Budi Santoso" dengan skor 95. Sebaliknya, sertifikat sah milik siswa nyata akan selalu menampilkan status *"Sertifikat Tidak Ditemukan"*. Selain itu, baris 62 meng-hardcode `score: 100` untuk semua data yang terbaca dari database.

### 4.3 Evaluasi Storage Bucket (8 Bucket Aktif Terverifikasi)
- **Status Validasi**: **HIPOTESIS LAMA SALAH / TERKOREKSI**.
- **Bukti Ekspor**:  
  Ekspor storage membuktikan bahwa **seluruh 8 bucket penyimpanan benar-benar ada**:
  1. `avatars` (public: true, limit: null, mime: null)
  2. `bulk-imports` (public: false, limit: null, mime: null)
  3. `certificate-templates` (public: true, limit: null, mime: null)
  4. `certificates` (public: true, limit: null, mime: null)
  5. `materials` (public: true, limit: null, mime: null)
  6. `payment-proofs` (public: false, limit: 5242880 / 5MB, mime: `["image/png","image/jpeg","application/pdf"]`)
  7. `portfolio-assets` (public: true, limit: null, mime: null)
  8. `task-submissions` (public: true, limit: null, mime: null)
- **Kalibrasi Bukti**:  
  Nilai limit *null* pada konfigurasi bucket bukan bukti ketiadaan batas ukuran sama sekali, melainkan menunjukkan bahwa tidak ada batasan ukuran spesifik per-bucket yang disetel pada konfigurasi bucket tersebut (batasan platform global Supabase berada di luar cakupan ekspor).
- **Temuan Resiko Storage**:  
  Bucket `task-submissions` disetel `public: true`. Kebijakan RLS storage pada `storage.objects` untuk `task-submissions` hanya memeriksa `bucket_id = 'task-submissions'` tanpa isolasi `owner` atau path folder pengguna, sehingga pengguna terautentikasi dapat membaca, menimpa, atau menghapus berkas pengguna lain jika mengetahui path-nya.

### 4.4 Masalah Multi-Enrollment Siswa (`.single()`)
- **Status Validasi**: **TERBUKTI**.
- **Bukti Kode**:  
  Pada `src/app/(lms)/(dashboard)/siswa/courses/page.tsx` baris 41–45:
  ```typescript
  const { data: enrollmentData } = await supabase
    .from('enrollments')
    .select('batch_id, tier')
    .eq('user_id', userData.user.id)
    .single()
  ```
  Method `.single()` pada PostgREST menghasilkan error HTTP 406 (*PGRST116*) bila query mengembalikan lebih dari 1 baris. Saat `enrollmentData` bernilai `null`, kode langsung jatuh ke baris 48: `setCourseData({ name: "Anda Belum Terdaftar", ... })`. Siswa yang terdaftar di lebih dari 1 kelas akan kehilangan akses tampilan kelasnya. Selain itu, dashboard siswa (`siswa/page.tsx` baris 109) hanya mengevaluasi `enrollments[0]`, mengabaikan batch berikutnya.

### 4.5 Kebocoran Kunci Jawaban & Penilaian Sisi Klien Kuis Reguler
- **Status Validasi**: **TERBUKTI**.
- **Bukti Kode**:  
  Pada `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx` baris 73–89, query menyeleksi seluruh kolom tabel `quiz_questions` termasuk `correct_answer`. Kunci jawaban disimpan pada state React di peramban siswa. Pada baris 173–185, pencocokan jawaban dan komputasi skor dilakukan oleh JavaScript di browser:
  ```typescript
  let correctCount = 0
  quiz.questions.forEach((q: any, i: number) => {
    if (answers[i] === String(q.correctAnswer)) correctCount++
  })
  const calculatedScore = quiz.questions.length > 0 ? Math.round((correctCount / quiz.questions.length) * 100) : 0
  await saveScore(calculatedScore, attemptCount)
  ```
  Fungsi `saveScore` (baris 128–134) langsung melakukan `insert` mentah ke `public.quiz_attempts`. Kebijakan RLS `quiz_attempts` menggunakan `app_is_lms_member()` tanpa pembatasan skor atau ownership pada ekspresi policy yang diekspor. Jika fungsi tersebut mengizinkan siswa dan grant tabel memadai, siswa berpotensi mengirim skor buatan; isi fungsi dan eksekusi mutasi belum diuji. Baris 57 memeriksa `if (quizData.is_bnsp)`: namun karena kolom `quizzes.is_bnsp` tidak ada di database, kuis selalu jatuh ke jalur non-BNSP ini.

### 4.6 Halaman Pembuatan Tugas Mentor (`mentor/assignments/create`)
- **Status Validasi**: **TERBUKTI (UI MOCK STATIS)**.
- **Bukti Kode**:  
  Berkas `src/app/(lms)/(dashboard)/mentor/assignments/create/page.tsx` tidak memiliki state React, tidak mengimpor Supabase client, dan tidak memanggil Server Action. Opsi batch dan sesi di-hardcode dalam HTML `<option>` (baris 41–52). Tombol *"Distribusikan Tugas"* (baris 23–25) terletak di luar form dan tidak memiliki handler penyimpanan. Area upload modul memiliki class `pointer-events-none`.

### 4.7 Detail Validasi Portofolio Mentor (`mentor/portfolio-review/[id]`)
- **Status Validasi**: **TERBUKTI (UI MOCK STATIS)**.
- **Bukti Kode**:  
  Berkas `src/app/(lms)/(dashboard)/mentor/portfolio-review/[id]/page.tsx` baris 8–28 memuat objek statis `MOCK_PORTFOLIO`. Variabel `review = MOCK_PORTFOLIO` digunakan langsung tanpa query ke tabel `portfolio_projects`. Handler persetujuan dan penolakan (baris 32–43) hanya memunculkan `window.alert()`.

### 4.8 Rekap Kehadiran Global & Bulk Certificate Admin
- **Status Validasi**: **TERBUKTI (MOCK / NO-OP)**.
- **Bukti Kode**:  
  - `admin/reports/attendance/page.tsx` baris 13–20 memuat array statis 5 siswa dummy. Tombol *"Ekspor ke Excel"* tanpa handler.
  - `admin/certificates/page.tsx` baris 282: tombol *"Simpan Template"* hanya memicu `alert("Template berhasil disimpan!")` tanpa persistensi ke database atau storage.
  - Baris 334–344: dropzone bulk upload menyetel array statis 3 berkas fiktif. Tombol *"Setujui & Distribusikan"* (baris 406–418) hanya menjalankan `setTimeout(..., 1500)` lalu `alert()`.
  - Tombol *"Unduh PDF"* pada modal pratinjau sertifikat (baris 520) tidak memiliki event handler.

### 4.9 Progres Pembelajaran Siswa Hanya State Lokal
- **Status Validasi**: **TERBUKTI PADA KODE SUMBER**.
- **Bukti Kode**:  
  Pada `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx` baris 48–50:
  ```typescript
  const handleMarkAsComplete = () => {
    setIsCompleted(true)
  }
  ```
  Meskipun tabel `public.material_progress` tersedia di basis data aktif, halaman ini tidak memanggil operasi `insert` atau `upsert` ke tabel tersebut. Saat halaman di-refresh, status penyelesaian kembali ke nilai awal. Fungsi `fetchData` (baris 27–46) juga tidak membaca tabel `material_progress`.

### 4.10 Batasan Nomor Urut Sesi (Constraint `order_number <= 10`)
- **Status Validasi**: **TERBUKTI (KONTRA BENTURAN LOGIKA VS CONSTRAINT DB)**.
- **Bukti Skema & Kode**:  
  Tabel `sessions` memiliki check constraint: `sessions_order_number_check -> CHECK (((order_number >= 1) AND (order_number <= 10)))`.  
  Pada `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/page.tsx` baris 160–168, saat membuat proyek akhir sistem, kode mengambil nilai maksimum `order_number` yang ada melalui query:
  ```typescript
  const { data: existingSessions } = await supabase
    .from('sessions')
    .select('order_number, format')
    .eq('batch_id', batchId)
    .order('order_number', { ascending: false })
    .limit(1)
  const nextOrderNumber = existingSessions && existingSessions.length > 0 
    ? (existingSessions[0].order_number || 0) + 1 : 1
  ```
  Kode menghitung `max(order_number) + 1` (bukan jumlah sesi + 1). Pada batch yang telah memiliki sesi dengan `order_number = 10`, sistem menghitung nilai **11**. Upaya menyisipkan `order_number: 11` berbenturan dengan check constraint PostgreSQL `order_number <= 10`.

### 4.11 Ketiadaan Otomasi Pembuatan Ruang Obrolan Grup Batch
- **Status Validasi**: **TERBUKTI**.
- **Bukti Skema & Kode**:  
  Tidak ada trigger basis data pada tabel `batches`, `batch_mentors`, `enrollments`, maupun `chat_rooms`. Di dalam kode aplikasi, hanya pembuatan ruang obrolan bertipe `'direct'` yang diimplementasikan (`mentor/messages/actions.ts` baris 305 dan `siswa/messages/actions.ts` baris 320). Tidak ditemukan logika backend atau trigger yang membuat entri `chat_rooms` bertipe `'group'` untuk batch kelas.

### 4.12 Inkompatibilitas Skema Modul Sertifikasi BNSP
- **Status Validasi**: **TERBUKTI PADA SNAPSHOT SKEMA AKTIF**.
- **Bukti Skema**:  
  Dari 46 tabel dasar publik aktif, **tabel `bnsp_progress` TIDAK ADA**. Kolom `is_bnsp` pada tabel `tasks` dan `quizzes` **TIDAK ADA**.
- **Penelusuran Handler Kode**:  
  - Pada `src/lib/bnsp.server.ts` baris 39–42, helper `ensureBnspProgress` memeriksa error:
    `if (error && error.code !== '23505') throw new Error(...)`
    Karena tabel tidak ada, PostgREST mengembalikan galat `42P01` / undefined table, sehingga fungsi melempar *Error*.
  - Aksi `assessBnspStudent` (`admin/bnsp/actions.ts` baris 121) memanggil `ensureBnspProgress` tanpa blok try-catch, sehingga Server Action mengalami unhandled error.
  - Aksi `getBnspStudentsForBatch` (`admin/bnsp/actions.ts` baris 260–267) menangkap galat query `bnsp_progress` via `console.error`, menghasilkan `progressMap` kosong.
  - Pada `siswa/courses/page.tsx` baris 72, query `select('..., quizzes(id, title, is_bnsp), tasks(id, title, is_bnsp)')` menerima objek error PostgREST (`PGRST100`), menyebabkan `sessData` bernilai null sehingga daftar sesi kurikulum tampil kosong.
- **Kalibrasi Bukti**:  
  Temuan ini merupakan inkompatibilitas skema snapshot terverifikasi pada saat ekspor dilakukan.

### 4.13 Kolom Phantom `enrollments.tier`
- **Status Validasi**: **TERBUKTI PADA SNAPSHOT SKEMA AKTIF**.
- **Bukti Skema & Kode**:  
  Tabel `enrollments` hanya memiliki 10 kolom (`id`, `user_id`, `batch_id`, `status`, `final_grade`, `attendance_percentage`, `created_at`, `checkout_order_id`, `status_reason`, `enrollment_source`). **Kolom `tier` tidak ada pada tabel `enrollments`**.
- **Penelusuran Handler Kode**:  
  - `siswa/courses/page.tsx` baris 41–45: `.from('enrollments').select('batch_id, tier').single()`. Karena kolom `tier` tidak ada, PostgREST mengembalikan error `42703` dan `enrollmentData = null`, sehingga siswa dialihkan ke status *"Anda Belum Terdaftar"*.
  - `admin/batches/tier-actions.ts` baris 65: `.from('enrollments').update({ tier: newTier })` mengembalikan objek error pembaruan kolom yang tidak ada.
  - Sebaliknya, `src/lib/access-tier.server.ts` telah dirancang secara benar dengan membaca tier dari relasi `checkout_orders(tier_type)` atau fallback `'bootcamp'`, membuktikan inkonsistensi antar-berkas.

### 4.14 Evaluasi Peran Pengguna: Perbandingan JS vs Filter SQL
- **Status Validasi**: **TERBUKTI DAN TERKALIBRASI**.
- **Fakta Skema**:  
  Enum PostgreSQL `public.user_role` secara ketat hanya berisi 3 nilai: `'admin'`, `'mentor'`, `'siswa'`.
- **Diferensiasi Perilaku**:  
  1. **Perbandingan JavaScript (Dead Branch)**:  
     Pada `middleware.ts` baris 170 (`role !== 'admin' && role !== 'superadmin'`) dan `login/actions.ts` baris 44, pengecekan string `'superadmin'` atau `'super_admin'` pada runtime JS merupakan **cabang kode mati (*dead branch*)** yang tidak pernah bernilai true karena nilai dari database selalu salah satu dari 3 nilai enum, namun tidak merusak eksekusi program.
  2. **Filter Query PostgreSQL (Database Enum Error)**:  
     Pada `src/app/actions/notification-actions.ts` baris 85:  
     `.from('users').select('id').in('role', ['admin', 'super_admin'])`  
     Karena kolom `users.role` bertipe enum PostgreSQL, transmisi string `'super_admin'` yang berada di luar definisi enum menyebabkan PostgreSQL melempar galat penolakan tipe data: `ERROR: invalid input value for enum user_role: "super_admin"`.

### 4.15 Kebijakan RLS `app_is_lms_member()` dan Isolasi Horizontal
- **Status Validasi**: **TERVERIFIKASI SKEMA (108 KEBIJAKAN PADA 27 TABEL PUBLIK)**.
- **Fakta Skema**:  
  Berdasarkan ekspor skema, terdapat **108 kebijakan RLS yang memanfaatkan fungsi `app_is_lms_member()`** yang tersebar pada **27 tabel publik berbeda** (4 kebijakan CRUD per tabel untuk role `authenticated`). Tabel tersebut meliputi:
  `attendance_tokens`, `attendances`, `audit_logs`, `batch_mentors`, `batch_weight_requests`, `batches`, `bulk_import_jobs`, `certificates`, `enrollments`, `in_app_notifications`, `manual_grades`, `material_progress`, `materials`, `portfolios`, `program_materials`, `program_quiz_questions`, `program_quizzes`, `program_sessions`, `program_tasks`, `programs`, `quiz_attempts`, `quiz_questions`, `quizzes`, `session_unlocks`, `sessions`, `task_submissions`, `tasks`.
- **Kalibrasi Bukti**:  
  Karena tubuh fungsi SQL `app_is_lms_member()` tidak disertakan dalam ekspor skema, tingkat isolasi baris (*Row-Level Security*) bersifat **kondisional (unverified)**. Jika fungsi tersebut hanya mengevaluasi keberadaan pengguna di tabel users (`role IS NOT NULL`) tanpa menyaring `user_id = auth.uid()` atau relasi batch, maka isolasi horizontal antar-pengguna pada 27 tabel tersebut berpotensi terbuka di tingkat basis data.

---

## 5. Rincian Temuan Berdasarkan Tingkat Keparahan (Severity Prioritized)

---

### Prioritas KRITIS (P0) — Paparan Server Actions & Integritas Penilaian

#### Temuan 1: Paparan Server Actions Elevated Tanpa Validasi Sesi Pemanggil
- **Lokasi Kode**:
  1. `src/app/(lms)/(dashboard)/admin/users/actions.ts`:
     - Baris 6: `getAdminAndMentorUsers()`
     - Baris 37: `createInternalUser(formData)`
     - Baris 87: `updateUserRole(userId, newRole)`
     - Baris 112: `revokeUserAccess(userId)`
     - Baris 131: `assignBatchesToMentor(mentorId, batchIds)`
  2. `src/app/(lms)/(dashboard)/admin/mentors/actions.ts`:
     - Baris 6: `createMentorAccount(formData)`
     - Baris 51: `assignBatchesToMentor(mentorId, batchIds)`
     - Baris 105: `removeMentor(mentorId)`
  3. `src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts`:
     - Baris 5–26: `fetchQuizAttemptsByQuizIds(quizIds)`
- **Objek Skema Terkait**: Tabel `auth.users`, `public.users`, `public.batch_mentors`, `public.quiz_attempts`.
- **Analisis Risiko Keamanan**:  
  Server Action pada Next.js dapat dipanggil melalui permintaan HTTP POST publik. Fungsi-fungsi di atas langsung menginisialisasi `createAdminClient()` (Service Role) tanpa terlebih dahulu memverifikasi identitas pengguna via `supabase.auth.getUser()` maupun memeriksa apakah pemanggil memiliki hak administratif. Risiko keterjangkauan bergantung pada konfigurasi routing dan reachability aksi, namun secara arsitektur kode menyajikan titik masuk dengan privilese penuh yang tidak terlindungi otorisasi server.
- **Skenario Risiko**:
  Pemanggil eksternal yang dapat menjangkau ID action `createInternalUser` dapat mengirimkan payload untuk mendaftarkan akun internal baru yang otomatis diverifikasi dengan kata sandi bersama bawaan yang di-hardcode. Action `revokeUserAccess` dapat dipanggil untuk menangguhkan akun pengguna lain, dan `fetchQuizAttemptsByQuizIds` dapat digunakan untuk membaca riwayat skor kuis seluruh siswa.
- **Klasifikasi Bukti**: Verified Code (Celah otorisasi terverifikasi pada kode sumber).

#### Temuan 2: Kebocoran Kunci Jawaban Kuis Reguler dan Manipulasi Skor Klien
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx` baris 73–90, 128–134, 172–186.
- **Objek Skema Terkait**: Tabel `public.quiz_questions` (`correct_answer`), tabel `public.quiz_attempts`.
- **Analisis Risiko Integritas**:  
  Kolom `correct_answer` dikirimkan secara terbuka ke state peramban siswa. Evaluasi kelulusan dan penghitungan skor dilakukan di peramban, lalu dikirimkan langsung melalui operasi *insert* ke tabel `public.quiz_attempts`. Penilaian kuis reguler rentan terhadap manipulasi sisi klien.
- **Klasifikasi Bukti**: Verified Code.

---

### Prioritas TINGGI (P1) — Inkompatibilitas Skema & Pembatasan Alur

#### Temuan 3: Inkompatibilitas Skema Subsistem BNSP pada Snapshot Aktif
- **Lokasi Kode**:
  - `src/lib/bnsp.server.ts`: Baris 20, 31 (`ensureBnspProgress`)
  - `src/app/(lms)/(dashboard)/admin/bnsp/actions.ts`: Baris 126, 205, 261
  - `src/app/(lms)/(dashboard)/siswa/assignments/bnsp-actions.ts`: Baris 31, 67
  - `src/app/(lms)/(dashboard)/siswa/quiz/bnsp-actions.ts`: Baris 22, 113, 190
  - `src/app/(lms)/(dashboard)/siswa/courses/page.tsx`: Baris 72
  - `src/app/(lms)/(dashboard)/siswa/bnsp/page.tsx`: Baris 53, 73, 80
- **Objek Skema Terkait**: `public.bnsp_progress` (TIDAK ADA), `tasks.is_bnsp` (TIDAK ADA), `quizzes.is_bnsp` (TIDAK ADA).
- **Dampak Kondisional**:  
  Selama skema basis data aktif tidak menyediakan tabel `bnsp_progress` dan kolom `is_bnsp`, eksekusi fungsi helper `ensureBnspProgress` melempar Error saat dipanggil. Pada `siswa/courses/page.tsx`, seleksi `quizzes(is_bnsp)` menghasilkan objek galat PostgREST yang dapat menyebabkan daftar sesi tidak termuat.
- **Klasifikasi Bukti**: Verified Code & Verified Schema (Snapshot Incompatibility).

#### Temuan 4: Kegagalan Rute Verifikasi Publik Akibat Pembatasan RLS
- **Lokasi Kode**: `src/app/verify/[certId]/page.tsx` baris 46–78.
- **Objek Skema Terkait**: Kebijakan RLS `certificates` (`Allow select for authenticated users`), kolom `verification_code`.
- **Dampak Fungsional**:  
  Klien anonim publik yang memindai QR code ditolak oleh kebijakan RLS tabel `certificates`. Sistem secara kondisional beralih ke data mock hardcoded ("Budi Santoso", skor 95) untuk kode demo tertentu, atau menghasilkan tampilan *"Sertifikat Tidak Ditemukan"* untuk sertifikat riil.
- **Klasifikasi Bukti**: Verified Code & Verified Schema.

#### Temuan 5: Hambatan Akses Siswa Multi-Enrollment Akibat Pemanggilan `.single()`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/siswa/courses/page.tsx` baris 41–51.
- **Objek Skema Terkait**: Tabel `public.enrollments`.
- **Dampak Fungsional**:  
  Siswa dengan lebih dari 1 pendaftaran batch aktif menerima error PGRST116 dari PostgREST, menyebabkan `enrollmentData = null` dan menampilkan status keliru *"Anda Belum Terdaftar"*.
- **Klasifikasi Bukti**: Verified Code.

#### Temuan 6: Benturan Check Constraint Nomor Sesi `order_number <= 10`
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/page.tsx` baris 160–175.
- **Objek Skema Terkait**: Check constraint `sessions_order_number_check` pada tabel `public.sessions`.
- **Dampak Fungsional**:  
  Logika penambahan proyek akhir mencari `max(order_number) + 1`. Pada batch dengan 10 sesi reguler, nilai yang dihitung adalah 11, yang berbenturan dengan check constraint PostgreSQL `order_number <= 10`.
- **Klasifikasi Bukti**: Verified Code & Verified Schema.

#### Temuan 7: Ketiadaan Otorisasi Spesifik Mentor pada Aksi Penilaian Tugas
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/mentor/assignments/actions.ts` baris 346–365, `src/app/(lms)/(dashboard)/mentor/projects/actions.ts` baris 347–365.
- **Objek Skema Terkait**: Tabel `public.task_submissions`, `public.manual_grades`, `public.batch_mentors`.
- **Dampak Keamanan**:  
  Aksi `gradeSubmission` hanya memeriksa keberadaan sesi pengguna login (`authData.user`), tanpa memvalidasi apakah pengguna tersebut terdaftar sebagai mentor pada batch yang bersangkutan.
- **Klasifikasi Bukti**: Verified Code.

---

### Prioritas SEDANG (P2) — UI Mock, Defek Progres, & Konfigurasi Storage

#### Temuan 8: Rangkaian Antarmuka Berstatus Mock / No-Op
- **Lokasi Kode**:
  1. `mentor/assignments/create/page.tsx`: Halaman pembuatan tugas mentor berstatus statis.
  2. `mentor/portfolio-review/[id]/page.tsx`: Detail validasi portofolio kelulusan mentor menggunakan data contoh statis `MOCK_PORTFOLIO`.
  3. `admin/reports/attendance/page.tsx`: Rekap absensi global menampilkan 5 siswa dummy.
  4. `admin/certificates/page.tsx`: Aksi simpan template dan simulasi bulk upload manual hanya memicu `alert()` / `setTimeout()`.
  5. `mentor/batches/[batchId]/page.tsx` (baris 526–571): Tab broadcast kelas mentor berupa markup statis tanpa fungsi pengiriman.
- **Klasifikasi Bukti**: Verified Code.

#### Temuan 9: Progres Pembelajaran Siswa Tidak Disimpan ke Database
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx` baris 48–50.
- **Objek Skema Terkait**: Tabel `public.material_progress`.
- **Dampak Fungsional**: Tombol "Tandai Selesai" hanya mengubah state React lokal tanpa menulis ke basis data; progres hilang saat halaman di-refresh.
- **Klasifikasi Bukti**: Verified Code.

#### Temuan 10: Pengaturan Akses Publik Bucket `task-submissions`
- **Konfigurasi Ekspor**: Bucket `task-submissions` (public: true, limit: null, mime: null).
- **Dampak Privasi**: Berkas tugas siswa dapat diakses publik melalui tautan langsung. Kebijakan RLS storage pada `storage.objects` belum menerapkan pembatasan kepemilikan folder pengguna.
- **Klasifikasi Bukti**: Verified Schema.

#### Temuan 11: Ketiadaan Otomasi Pembuatan Ruang Obrolan Grup Batch
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/mentor/messages/actions.ts` & `siswa/messages/actions.ts`.
- **Objek Skema Terkait**: Tabel `public.chat_rooms` (`type = 'group'`), `public.chat_participants`.
- **Dampak Fungsional**: Ruang obrolan grup kelas tidak terbuat secara otomatis saat batch atau enrollment baru dibuat.
- **Klasifikasi Bukti**: Verified Code & Verified Schema.

#### Temuan 12: Potensi Intersepsi Pengalihan Reset Password oleh Middleware i18n
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/profile/page.tsx` baris 113, `src/middleware.ts` baris 19–32.
- **Dampak Kondisional**:  
  Pengalihan reset password mengarah ke `/update-password`. Rute ini tidak tercantum dalam daftar pengecualian `isMarketing` pada `src/middleware.ts`, sehingga berpotensi di-rewrite oleh `next-intl` menjadi `/{locale}/update-password`. Karena rute berada di root `src/app/(auth)/update-password`, pengalihan ini berisiko menghasilkan galat 404 pada runtime.
- **Klasifikasi Bukti**: Verified Code & Conditional.

#### Temuan 13: Celah Pengalihan Terbuka (Open Redirect) pada Middleware & Callback
- **Lokasi Kode**: `src/utils/supabase/middleware.ts` baris 107–109, `src/app/auth/callback/route.ts` baris 38.
- **Dampak Keamanan**:  
  Validasi `nextPath.startsWith('/')` pada middleware menerima format *protocol-relative* seperti `//attacker.com`. Pada `auth/callback`, pengecekan `!next.startsWith('//')` dapat dilewati dengan format `/\attacker.com` yang dinormalisasi oleh WHATWG URL parser ke URL eksternal.
- **Klasifikasi Bukti**: Verified Code & Node URL Probe Verified.

---

### Prioritas RENDAH (P3) — Tabel Yatim & Anomali Navigasi

#### Temuan 14: Keberadaan Tabel Yatim (Orphaned Tables) di Basis Data
- **Fakta Skema**:  
  Terdapat 7 tabel publik yang telah didefinisikan lengkap dengan kolom dan kebijakan RLS, namun tidak memiliki referensi di dalam kode sumber `src/`:
  1. `attendance_tokens`
  2. `session_unlocks`
  3. `portfolios` (kode menggunakan `portfolio_projects`)
  4. `program_materials`
  5. `program_quiz_questions`
  6. `program_quizzes`
  7. `program_tasks`
- **Klasifikasi Bukti**: Verified Code & Verified Schema.

#### Temuan 15: Pengalihan Login Mentor yang Keliru
- **Lokasi Kode**: `src/app/(lms)/(dashboard)/mentor/page.tsx` baris 11.
- **Dampak**: Mentor unauthenticated dialihkan ke `/pembeli/login` alih-alih portal staf `/login`.
- **Klasifikasi Bukti**: Verified Code.

---

## 6. Lampiran Kompatibilitas Skema Database (Schema Compatibility Appendix)

### 6.1 Matriks 55 Tabel/View Ekspor Supabase vs Status Kode LMS

| Nama Objek Skema | Tipe | Jumlah Kolom | Status di Kode LMS | Keterangan & Catatan Integrasi |
|---|---|---|---|---|
| `_bak_users_policies_20260930` | Table | 9 | Tidak Digunakan | Tabel backup riwayat kebijakan RLS users. |
| `attendance_tokens` | Table | 5 | Yatim (Orphaned) | Tabel token QR absensi; belum dihubungkan ke kode aplikasi. |
| `attendances` | Table | 6 | Aktif (3 file) | Mencatat kehadiran siswa per sesi kelas. |
| `audit_logs` | Table | 8 | Aktif (2 file) | Mencatat log perubahan tier dan aksi marketing. |
| `batch_mentors` | Table | 2 | Aktif (18 file) | Pemetaan relasi many-to-many mentor ke batch kelas. |
| `batch_weight_requests` | Table | 10 | Parsial (1 file) | Dibaca di dashboard admin; mentor belum memiliki UI request. |
| `batches` | Table | 11 | Aktif (17 file) | Entitas batch kelas pelatihan. |
| `broadcasts` | Table | 6 | Aktif (1 file) | Riwayat pesan siaran massal admin. |
| `bulk_import_jobs` | Table | 6 | Aktif (2 file) | Mencatat status dan log pendaftaran massal siswa. |
| `certificates` | Table | 11 | Aktif (6 file) | Registry sertifikat kelulusan; RLS hanya mengizinkan role authenticated. |
| `chat_participants` | Table | 4 | Aktif (2 file) | Peserta dalam ruang obrolan. |
| `chat_rooms` | Table | 5 | Aktif (2 file) | Ruang obrolan (implementasi kode baru mencakup tipe direct). |
| `checkout_orders` | Table | 18 | Aktif (9 file) | Transaksi pemesanan kelas dan sumber resolusi tier siswa. |
| `enrollments` | Table | 10 | Aktif (34 file) | Pendaftaran siswa ke batch; tidak memiliki kolom tier. |
| `global_settings` | Table | 3 | Aktif (1 file) | Konfigurasi sistem global (disimpan pada id=1). |
| `helpdesk_messages` | Table | 6 | Aktif (3 file) | Pesan dialog tiket bantuan. |
| `helpdesk_tickets` | Table | 6 | Aktif (3 file) | Tiket komplain / dukungan bantuan pengguna. |
| `in_app_notifications` | Table | 7 | Aktif (8 file) | Notifikasi internal pengguna dalam aplikasi. |
| `manual_grades` | Table | 8 | Aktif (2 file) | Nilai tugas dan proyek yang diinput mentor. |
| `marketing_content` | Table | 6 | Aktif (1 file) | Konten visual dan salinan web pemasaran. |
| `marketing_leads` | Table | 13 | Aktif (1 file) | Data calon siswa prospek CRM. |
| `marketing_leads_crm` | View | 18 | Aktif (1 file) | View relasi leads ke pesanan dan users. |
| `marketing_page_views` | Table | 5 | Aktif (2 file) | Pelacakan kunjungan halaman web pemasaran. |
| `marketing_program_curriculum`| Table | 11 | Aktif (3 file) | Kurikulum silabus pada landing page program. |
| `marketing_program_tiers` | Table | 13 | Aktif (3 file) | Paket harga kelas pemasaran (`junior`, `expert`, `complete`). |
| `marketing_programs` | Table | 17 | Aktif (10 file) | Program pelatihan pemasaran. |
| `material_progress` | Table | 5 | Parsial (1 file) | Progres materi siswa (belum terhubung ke tombol penyelesaian). |
| `materials` | Table | 7 | Aktif (4 file) | Berkas materi pembelajaran sesi. |
| `messages` | Table | 5 | Aktif (2 file) | Pesan chat per room. |
| `payment_accounts` | Table | 9 | Aktif (1 file) | Rekening tujuan pembayaran transfer / e-wallet. |
| `portfolio_projects` | Table | 14 | Aktif (3 file) | Hasil karya proyek portofolio siswa. |
| `portfolios` | Table | 6 | Yatim (Orphaned) | Tabel preferensi portofolio; kode beralih ke `portfolio_projects`. |
| `program_materials` | Table | 7 | Yatim (Orphaned) | Template materi tingkat program (belum ada UI/backend). |
| `program_quiz_questions` | Table | 7 | Yatim (Orphaned) | Template soal kuis program. |
| `program_quizzes` | Table | 7 | Yatim (Orphaned) | Template kuis tingkat program. |
| `program_sessions` | Table | 11 | Aktif (3 file) | Sesi acuan program / kurikulum master. |
| `program_tasks` | Table | 6 | Yatim (Orphaned) | Template tugas tingkat program. |
| `programs` | Table | 5 | Aktif (5 file) | Program pelatihan induk LMS. |
| `quiz_attempts` | Table | 7 | Aktif (3 file) | Riwayat pengerjaan kuis siswa. |
| `quiz_questions` | Table | 7 | Aktif (3 file) | Soal kuis pada sesi kelas batch. |
| `quizzes` | Table | 8 | Aktif (7 file) | Kuis pada sesi kelas batch. |
| `session_unlocks` | Table | 7 | Yatim (Orphaned) | Tabel izin pembukaan sesi susulan. |
| `sessions` | Table | 17 | Aktif (15 file) | Sesi pertemuan batch kelas (memiliki constraint order <= 10). |
| `task_submissions` | Table | 9 | Aktif (10 file) | Berkas pengumpulan tugas siswa. |
| `tasks` | Table | 8 | Aktif (13 file) | Tugas mandiri / proyek sesi kelas batch. |
| `users` | Table | 14 | Aktif (23 file) | Data profil pengguna terdaftar (enum role: admin, mentor, siswa). |
| `video_access` | Table | 10 | Aktif (9 file) | Izin akses materi video pembelajaran mandiri. |
| `storage.buckets` | Storage | 12 | Sistem | Konfigurasi bucket Supabase Storage. |
| `storage.objects` | Storage | 14 | Sistem | Metadata berkas pada storage Supabase. |
| *Tabel Storage Internal (6)* | Storage | - | Sistem | Analytics, multipart uploads, dan vectors internal storage. |
| **`bnsp_progress`** | **TIDAK ADA** | **0** | **FATAL PHANTOM** | Dipanggil intensif oleh 7 berkas modul BNSP LMS. |

---

### 6.2 Konfigurasi 8 Storage Bucket Aktif

| Nama Bucket | Public | File Size Limit | Allowed MIME Types | Catatan Keamanan & Rekomendasi |
|---|---|---|---|---|
| `avatars` | `true` | `null` | `null` | Foto profil pengguna. Nilai null = tidak ada batas override per-bucket. |
| `bulk-imports` | `false` | `null` | `null` | Berkas CSV/Excel impor massal. Dikonfigurasi private. |
| `certificate-templates` | `true` | `null` | `null` | Berkas desain template sertifikat. |
| `certificates` | `true` | `null` | `null` | Berkas PDF sertifikat siswa. Dapat diakses via URL publik. |
| `materials` | `true` | `null` | `null` | Berkas modul materi belajar (PDF/slide). |
| `payment-proofs` | `false` | 5,242,880 (5MB) | `["image/png","image/jpeg","application/pdf"]` | Private dengan batas ukuran 5MB dan MIME terdaftar; policy baca masih terlalu luas menurut audit marketing, jadi ini bukan bukti konfigurasi aman. |
| `portfolio-assets` | `true` | `null` | `null` | Berkas aset showcase portofolio publik siswa. |
| `task-submissions` | `true` | `null` | `null` | Berkas pengumpulan tugas siswa; disetel public tanpa batas override per-bucket. |

---

### 6.3 Daftar 14 Trigger dan 14 Fungsi Basis Data Aktif

#### 14 Trigger Aktif
1. `storage.objects`: `update_objects_updated_at`
2. `storage.objects`: `protect_objects_delete`
3. `storage.buckets`: `enforce_bucket_name_length_trigger`
4. `storage.buckets`: `protect_buckets_delete`
5. `storage.buckets`: `protect_bucket_control_insert`
6. `storage.buckets`: `protect_bucket_control_update`
7. `storage.buckets`: `protect_bucket_control_update_role`
8. `public.checkout_orders`: `update_checkout_orders_updated_at`
9. `public.marketing_content`: `update_marketing_content_updated_at`
10. `public.marketing_leads`: `trg_marketing_leads_updated_at`
11. `public.program_sessions`: `trg_sync_program_session_to_marketing`
12. `public.users`: `guard_users_role_trg` (menjalankan `guard_users_role()` sebelum insert/update pada tabel users)
13. `auth.users`: `on_auth_user_created` (menjalankan `handle_new_user()` saat user auth dibuat)
14. `auth.users`: `on_marketing_signup` (menjalankan `handle_marketing_signup()`)

#### 14 Fungsi SQL Aktif
1. `public.get_user_role(user_id uuid) -> text` [Security Definer: True]
2. `public.generate_certificate_number(p_program_code varchar, p_batch_number int) -> varchar` [Security Definer: False]
3. `public.handle_new_user() -> trigger` [Security Definer: True]
4. `public.update_updated_at_column() -> trigger` [Security Definer: False]
5. `public.update_marketing_leads_updated_at() -> trigger` [Security Definer: False]
6. `public.guard_users_role() -> trigger` [Security Definer: True]
7. `public.app_my_role() -> user_role` [Security Definer: True]
8. `public.app_is_admin() -> boolean` [Security Definer: True]
9. `public.app_is_lms_member() -> boolean` [Security Definer: True] (Digunakan pada 108 kebijakan RLS di 27 tabel publik).
10. `public.handle_marketing_signup() -> trigger` [Security Definer: True]
11. `public.ensure_marketing_profile() -> text` [Security Definer: True]
12. `public.sync_curriculum_lms_and_marketing(p_marketing_program_id uuid, p_direction text) -> jsonb` [Security Definer: True]
13. `public.confirm_checkout_order(p_order_id uuid, p_batch_id uuid, p_admin_notes text, p_expires_at timestamptz) -> uuid` [Security Definer: True]
14. `public.sync_program_session_to_marketing() -> trigger` [Security Definer: True]

---

## 7. Daftar Bukti yang Hilang (Missing Evidence List)

Audit ini membatasi klaim pada bukti yang benar-benar tersedia. Berikut daftar artefak yang belum dapat diinspeksi secara penuh:

1. **Definisi Lengkap Tubuh Fungsi SQL (Function Bodies)**:
   - `public.app_is_lms_member()`: Diperlukan untuk memastikan apakah fungsi ini menyaring kepemilikan baris berdasarkan `auth.uid()` atau hanya memeriksa keberadaan peran pengguna.
   - `public.guard_users_role()`: Diperlukan untuk memeriksa apakah perubahan role ditolak secara ketat di tingkat trigger DB.
   - `public.handle_new_user()`: Diperlukan untuk memeriksa pemetaan metadata pendaftaran ke tabel pengguna.
   - `public.confirm_checkout_order(...)`: Diperlukan untuk memvalidasi pembuatan data enrollment secara atomik.
2. **Data Runtime & Hak Akses (Grants/Privileges)**:
   - Informasi hak akses tabel PostgreSQL (*GRANTS*) untuk role `anon`, `authenticated`, dan `service_role` tidak tercakup dalam ekspor CSV.
   - Keberadaan data live atau proses cron eksternal di luar basis data tidak dapat dipantau dari ekspor statis.

---

## 8. Perintah Read-Only yang Benar-Benar Dijalankan

Seluruh investigasi dijalankan dengan perintah statis read-only tanpa mengubah status repositori Git pengguna:

```bash
# 1. Pengecekan status repositori dan perlindungan berkas modifikasi pengguna
git status --short | wc -l
# Output: 189 file modifikasi terlindungi

# 2. Parsing dan analisis ekspor skema & bucket Supabase (Python Standard Library)
python3 -c "import csv, json; ..."
# Menghitung 183 kebijakan, 108 kebijakan app_is_lms_member() pada 27 tabel publik, 55 tabel/view total.

# 3. Pencarian referensi teks kode (Git Grep)
git grep -in "bnsp" src/
git grep -in "final_grade" src/
git grep -in "attendance_percentage" src/
git grep -in "order_number" 'src/app/(lms)' 
git grep -in "super_admin\|superadmin" src/
git grep -in "from('certificates')" src/
git grep -in "from('chat_rooms')" src/
git grep -in "from('portfolio_projects')" src/

# 4. Validasi format tabel dokumen audit
python3 -c "with open('docs/audit/SISTEM_LMS_AUDIT.md') as f: ..."
# Memastikan konsistensi jumlah kolom tabel header vs data row (7 kolom pada matriks fitur).
```

---

## 9. Rekomendasi Terprioritas & Matriks Pengujian

> **Peringatan Batasan**: Tidak ada migrasi basis data, pembuatan tabel, atau perubahan skema yang diotorisasi pada tahap ini. Langkah-langkah di bawah adalah peta jalan perbaikan teknis terurut yang direkomendasikan untuk sesi implementasi berikutnya.

### 9.1 Peta Jalan Remediasi Bertahap

```
[Tahap 1: Pengamanan Segera Server Actions & Kuis (Tanpa Migrasi DB)]
  ├── Tambahkan verifikasi getAuthenticatedUserWithRole() di awal SEMUA Server Actions:
  │     - admin/users/actions.ts (createInternalUser, revokeUserAccess, updateUserRole)
  │     - admin/mentors/actions.ts (createMentorAccount, assignBatchesToMentor, removeMentor)
  │     - mentor/quizzes/actions.ts (fetchQuizAttemptsByQuizIds)
  ├── Tambahkan validasi otorisasi mentor batch pada mentor/assignments/actions.ts & projects/actions.ts
  ├── Pindahkan evaluasi kuis reguler ke Server Action; jangan kirim correct_answer ke browser
  └── Bersihkan normalisasi path pada middleware dan callback auth untuk mencegah open redirect
          │
          ▼
[Tahap 2: Penyesuaian Kode Terhadap Skema Basis Data Aktif]
  ├── Sepakati sumber tier: tambah schema sesuai rancangan atau sesuaikan kode ke sumber akses yang sah; pertimbangkan enrollment manual tanpa checkout
  ├── Sepakati dukungan BNSP: selaraskan tabel/flag dengan kode, bukan sekadar menghapus query flag yang dibutuhkan fitur
  ├── Perbaiki penanganan multi-enrollment (hindari pemanggilan .single() pada siswa/courses)
  ├── Sesuaikan logika nomor sesi proyek akhir agar mematuhi batasan order_number <= 10
  └── Simpan status progres materi siswa secara persisten ke tabel material_progress
          │
          ▼
[Tahap 3: Penyempurnaan Antarmuka Mock & Verifikasi Publik yang Aman]
  ├── Bangun form pembuatan tugas mentor (mentor/assignments/create) terhubung ke tabel tasks
  ├── Sambungkan detail validasi portofolio mentor ke tabel portfolio_projects
  ├── Rancang View/RPC sempit berprivilese terbatas untuk rute verifikasi sertifikat publik (/verify):
  │     - Hanya mengekspos: nama penerima, program, nomor sertifikat, kode verifikasi, tanggal terbit, status (termasuk valid/dicabut)
  │     - JANGAN membuka izin SELECT anonim luas pada tabel users atau enrollments demi privasi
  └── Rancang mekanisme agregasi nilai otomatis terpadu
          │
          ▼
[Tahap 4: Pengujian Integrasi & E2E Lintas Peran]
  ├── Jalankan skenario uji terukur per peran di lingkungan staging
  └── Validasi fungsionalitas end-to-end sebelum peluncuran produksi
```

---

### 9.2 Matriks Skenario Uji Verifikasi Per Peran

| ID Uji | Peran | Skenario Pengujian | Hasil Analisis Statis (Prediksi / Belum Diuji Runtime) | Kriteria Sukses Pengujian Riil (Target Remediasi) |
|---|---|---|---|---|
| **TC-ADM-01** | Admin / Tamu | Memanggil Server Action `createInternalUser` tanpa cookie autentikasi | Berisiko tereksekusi tanpa validasi auth caller | Server Action menolak dengan galat 401 Unauthorized / Forbidden. |
| **TC-ADM-02** | Admin | Membuka daftar siswa pada batch dengan kolom tier | PostgREST mengembalikan galat kolom tidak ada (42703) | Siswa berhasil dimuat dengan tier dari sumber akses yang disepakati, termasuk siswa enrollment manual. |
| **TC-ADM-03** | Admin | Mengakses rekap kehadiran global di `/admin/reports/attendance` | Menampilkan tabel mock statis | Menampilkan data agregat absensi riil dari tabel `attendances`. |
| **TC-MNT-01** | Mentor | Membuat tugas baru pada `/mentor/assignments/create` | Tombol tanpa handler aksi (UI Mock) | Form menyimpan tugas ke tabel `tasks` dengan deadline & deskripsi riil. |
| **TC-MNT-02** | Mentor | Menambahkan proyek akhir pada batch yang sudah memiliki 10 sesi | Menghitung nomor sesi 11; berbenturan dengan check constraint | Sesi proyek berhasil dibuat sesuai batasan skema basis data. |
| **TC-MNT-03** | Mentor / Siswa | Pengguna memanggil `gradeSubmission` untuk tugas miliknya sendiri | Lolos pengecekan auth dasar | Server Action menolak jika pemanggil bukan mentor batch tersebut. |
| **TC-SIS-01** | Siswa | Siswa terdaftar pada 2 batch membuka `/siswa/courses` | Setelah hambatan kolom tier diperbaiki, `.single()` berpotensi menghasilkan error PGRST116 untuk lebih dari satu baris | Daftar kelas siswa termuat dengan opsi pemilih batch aktif. |
| **TC-SIS-02** | Siswa | Menginspeksi payload kuis reguler melalui browser DevTools | Kunci jawaban `correct_answer` terbaca di klien | Kunci jawaban tidak dikirimkan; evaluasi terjadi di sisi server. |
| **TC-SIS-03** | Siswa | Menekan tombol "Tandai Selesai" lalu me-refresh halaman materi | Progres kembali belum selesai (state lokal hilang) | Status tersimpan permanen di tabel `material_progress`. |
| **TC-PUB-01** | Publik | Memindai QR code sertifikat sah siswa dari browser Incognito | Ditolak RLS tabel `certificates` -> fallback mock hanya untuk kode demo, selainnya not_found | Menampilkan data sertifikat publik tanpa mengekspos data privat users. |
| **TC-PUB-02** | Pengguna login | Mengakses halaman auth dengan parameter `next=//attacker.com` pada middleware auth | Berpotensi teralihkan ke domain eksternal | Normalisasi pengalihan menolak host eksternal dan memaksa path internal. |

---

*Laporan audit sistem terkalibrasi ini disusun secara objektif berbasis kode sumber dan data ekspor skema basis data nyata sebagai rujukan resmi tim pengembang dalam perencanaan remediasi sistem LMS E17 Course.*
