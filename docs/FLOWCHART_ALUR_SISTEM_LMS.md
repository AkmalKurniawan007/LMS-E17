# Diagram Alur Kerja (Flowchart) Sistem LMS E17 Course

Panduan operasional dan diagram alur kerja langkah-demi-langkah (*step-by-step flowchart*) untuk 4 aktor utama pada LMS E17 Course:
1. **Pengunjung / Pembeli Video Pembelajaran Mandiri (*Self-Paced*)**
2. **Siswa Kelas Pembelajaran (*Mentoring & Bootcamp*)**
3. **Mentor / Instruktur Pengajar**
4. **Administrator Sistem & Operasional**

---

## Berkas Gambar Visual Flowchart

- **Tampilan Interaktif Web / HTML**: `docs/flowchart_alur_kerja_lms.html` (Dapat dibuka langsung di browser Chrome/Edge dengan tata letak modern, kartu rounded, gradient, shadow, dan ikon).
- **Format PNG Resolusi Tinggi (Desktop / Cetak)**: `docs/flowchart_alur_kerja_lms.png` (2500 × 1850 piksel, hasil render via Chrome headless host).
- **Format SVG Vektor Master**: `docs/flowchart_alur_kerja_lms.svg`.
- **Salinan Repositori**: `gambar/flowchart_alur_kerja_lms.png`.

---

## Diagram Alur Logika (Mermaid Flowchart)

```mermaid
flowchart TD
    %% ==========================================
    %% 1. ALUR PEMBELI VIDEO MANDIRI
    %% ==========================================
    subgraph Flow1 [1. Alur Pembeli Video Mandiri]
        A1[1.1 Buka Beranda / Katalog<br/>Rute: /id atau /id/programs] --> A2[1.2 Pilih Tier Junior / Self-Paced<br/>Rute: /id/program/slug]
        A2 --> A3[1.3 Kasir Checkout Pesanan<br/>Rute: /id/checkout]
        A3 --> A4[1.4 Registrasi / Login Pembeli<br/>Rute: /id/pembeli/register<br/>Role: NULL di auth.users]
        A4 --> A5[1.5 Transfer Bank & Unggah Struk<br/>Rute: /id/pembeli/payment/orderId<br/>Status: PENDING di checkout_orders]
        A5 -. Menunggu Verifikasi Admin .-> D2
        A6[1.6 Akses Kelas Saya Pembeli<br/>Rute: /id/pembeli/kelas-saya<br/>Hak: video_access terbit] --> A7[1.7 Pemutar Video Pembelajaran<br/>Rute: /id/kelas/programId<br/>Validasi Server canWatchVideo]
    end

    %% ==========================================
    %% 2. ALUR SISWA KELAS LMS
    %% ==========================================
    subgraph Flow2 [2. Alur Siswa Kelas Mentoring / Bootcamp]
        B1[2.1 Pendaftaran Paket Expert / Bootcamp<br/>Atau Didaftarkan Admin via Excel] --> B2[2.2 Login Akun LMS Siswa<br/>Rute: /login -> /siswa<br/>Role: siswa di public.users]
        B2 --> B3[2.3 Buka Jadwal & Ruang Kelas<br/>Rute: /siswa/courses<br/>Cek Link Zoom & Sesi Terbuka]
        B3 --> B4[2.4 Presensi Mandiri Kehadiran<br/>Input Token Presensi Sesi<br/>Tersimpan di attendances]
        B4 --> B5[2.5 Akses Materi & Kuis Reguler<br/>Rute: /siswa/learn & /siswa/quiz<br/>Kerjakan Kuis Pilihan Ganda]
        B5 --> B6[2.6 Kerjakan Kuis BNSP Internal<br/>Rute: /siswa/bnsp<br/>Scoring Tertutup di Server]
        B6 --> B7[2.7 Kumpulkan Tugas & Proyek Akhir<br/>Rute: /siswa/assignments & /siswa/projects<br/>Unggah Link Repo / Berkas PDF]
        B7 --> B8[2.8 Evaluasi Kelulusan & Sertifikat<br/>Rute: /siswa/certificates<br/>final_grade >= 70 -> Unduh PDF QR]
        B8 --> B9[2.9 Publikasi Portofolio Siswa<br/>Rute: /siswa/portfolio<br/>Showcase di /portfolio/username]
    end

    %% ==========================================
    %% 3. ALUR MENTOR PENGAJAR
    %% ==========================================
    subgraph Flow3 [3. Alur Mentor / Instruktur]
        C1[3.1 Login Akun Mentor<br/>Rute: /login -> /mentor<br/>Role: mentor di public.users] --> C2[3.2 Cek Kalender Sesi Mengajar<br/>Rute: /mentor/batches/batchId<br/>Melihat Penugasan batch_mentors]
        C2 --> C3[3.3 Siapkan Sesi & Tautan Zoom<br/>Rute: /mentor/batches/.../sessions/...<br/>Unggah Slide Materi Sesi]
        C3 --> C4[3.4 Presensi Kelas Tatap Muka<br/>Cek Peserta Hadir di Zoom<br/>Tandai Hadir / Izin / Sakit / Alpha]
        C4 --> C5[3.5 Penilaian Tugas Siswa<br/>Rute: /mentor/assignments/assignmentId<br/>Input Skor 0-100 & Ulasan Feedback]
        C5 --> C6[3.6 Penilaian Proyek Akhir Capstone<br/>Rute: /mentor/projects/projectId<br/>Evaluasi Kelayakan Kelulusan]
        C6 --> C7[3.7 Validasi Portofolio Siswa<br/>Rute: /mentor/portfolio-review<br/>Validasi Karya Siswa ke Publik]
    end

    %% ==========================================
    %% 4. ALUR ADMINISTRATOR
    %% ==========================================
    subgraph Flow4 [4. Alur Administrator LMS & Operasional]
        D1[4.1 Login Admin Kanonikal<br/>Rute: /login -> /admin<br/>Role: admin di public.users] --> D2[4.2 Verifikasi Pembayaran Order<br/>Rute: /admin/marketing/orders<br/>Cek Struk -> Konfirmasi Lunas]
        D2 == Terbitkan Hak Video ==> A6
        D2 == Terbitkan Enrollment Siswa ==> B1
        D1 --> D3[4.3 Kelola Program Master & Kurikulum<br/>Rute: /admin/programs<br/>Susun Template Sesi & Modul]
        D3 --> D4[4.4 Buat Batch Baru & Tugaskan Mentor<br/>Rute: /admin/batches/create<br/>Tugaskan ke batch_mentors]
        D4 == Notifikasi Jadwal Mengajar ==> C2
        D4 --> D5[4.5 Kelola Siswa & Impor Massal<br/>Rute: /admin/students & /students/import<br/>Unggah Spreadsheet CSV/Excel]
        D5 --> D6[4.6 Generate Sesi Jadwal Batch<br/>Rute: /admin/batches/batchId<br/>Salin Template Kurikulum ke Sesi]
        D6 == Jadwal Sesi Tersedia ==> B3
        D6 --> D7[4.7 Rekap Nilai & Terbitkan Sertifikat<br/>Rute: /admin/grades & /admin/certificates<br/>Panggil generate_certificate_number]
        D7 == Sertifikat Resmi Terbit ==> B8
        D1 --> D8[4.8 Broadcast Pengumuman & Audit<br/>Rute: /admin/broadcast & /admin/audit<br/>Kirim Notifikasi Serentak & Pantau Log]
    end
```

---

## Rincian Langkah per Aktor

### 1. Pengunjung & Pembeli Video Pembelajaran Mandiri
1. **Eksplorasi Katalog**: Pengunjung membuka beranda (`/[locale]`) atau katalog (`/[locale]/programs`), melihat silabus materi, dan memilih program dengan paket *Self-Paced / Junior (Video Only)*.
2. **Proses Kasir (Checkout)**: Pada halaman kasir (`/[locale]/checkout`), sistem mengkalkulasi nominal pesanan dan pembeli memilih metode pembayaran Transfer Bank Manual.
3. **Pendaftaran Akun**: Pembeli membuat akun di `/[locale]/pembeli/register` (tersimpan di `auth.users` dengan role `NULL`).
4. **Pembayaran & Unggah Bukti**: Pembeli menyalin nomor rekening E17 Course, mentransfer dana, lalu mengunggah foto struk transfer di `/[locale]/pembeli/payment/[orderId]`. Struk tersimpan aman di bucket privat `payment-proofs`, dan status pesanan menjadi `pending`.
5. **Aktivasi Hak Belajar**: Setelah pesanan dikonfirmasi oleh Administrator, record hak akses dibuat pada tabel `video_access`, dan pesanan berstatus `paid`.
6. **Pemutaran Video**: Pembeli membuka menu *Kelas Saya* (`/[locale]/pembeli/kelas-saya`) dan menonton episode video di `/[locale]/kelas/[programId]`.

---

### 2. Siswa Kelas Mentoring & Bootcamp
1. **Pendaftaran & Penetapan Tier**: Siswa mendaftar paket *Expert (Mentoring Plus)* atau *Complete (Pro Bootcamp)*, atau didaftarkan massal oleh admin melalui impor Excel. Status pendaftaran tercatat di tabel `enrollments` dengan tier kanonikal.
2. **Masuk Portal LMS**: Siswa login di `/login` menggunakan email/password atau Google OAuth, lalu masuk ke dashboard siswa (`/siswa`).
3. **Mengikuti Sesi Tatap Muka**: Siswa membuka jadwal kelas di `/siswa/courses`, mengklik tautan Zoom meeting interaktif, dan memasukkan token presensi untuk mencatat kehadiran di tabel `attendances`.
4. **Belajar & Evaluasi Kuis**: Siswa membaca modul materi di `/siswa/learn/[sessionId]/[materialId]`, menandai materi selesai, dan mengerjakan kuis pilihan ganda di `/siswa/quiz/[quizId]` serta kuis BNSP di `/siswa/bnsp`.
5. **Pengumpulan Tugas & Capstone**: Siswa mengunggah tautan repositori GitHub / berkas dokumen laporan pada `/siswa/assignments` dan `/siswa/projects`.
6. **Penerbitan Sertifikat & Portofolio**: Jika nilai akhir (`final_grade`) mencapai ambang kelulusan (>= 70), sertifikat ber-QR code otomatis dapat diunduh di `/siswa/certificates`. Siswa dapat menyusun portofolio proyek di `/siswa/portfolio` untuk dipublikasikan ke publik.

---

### 3. Mentor / Instruktur Pengajar
1. **Login & Pemantauan Jadwal**: Mentor login di `/login`, diarahkan ke dashboard `/mentor`, dan memantau agenda mengajar dari tabel `batch_mentors`.
2. **Pengelolaan Sesi Mengajar**: Mentor membuka ruang sesi di `/mentor/batches/[batchId]/sessions/[sessionId]`, menyiapkan slide presentasi materi, dan menyematkan tautan ruang Zoom.
3. **Presensi Kehadiran Peserta**: Mentor memeriksa kehadiran siswa di ruang tatap muka dan memverifikasi status presensi (Hadir, Izin, Sakit, Alpha).
4. **Penilaian Tugas & Feedback**: Mentor memeriksa berkas kode/laporan tugas siswa di `/mentor/assignments/[assignmentId]`, menginputkan nilai skor angka (0–100), dan memberikan catatan perbaikan (*feedback*).
5. **Evaluasi Proyek Akhir**: Mentor menguji fungsionalitas aplikasi capstone siswa di `/mentor/projects/[projectId]` dan memberikan rekomendasi kelulusan.
6. **Validasi Portofolio**: Mentor meninjau karya portofolio siswa di `/mentor/portfolio-review` sebelum dipublikasikan ke publik.

---

### 4. Administrator Sistem & Operasional
1. **Pemantauan Dashboard**: Admin login di `/login` dengan peran `admin`, memantau metrik pendaftaran di `/admin` dan omzet di `/admin/marketing/dashboard`.
2. **Verifikasi Pesanan**: Admin memeriksa antrean bukti transfer di `/admin/marketing/orders`, mengecek kesesuaian dana mutasi bank, lalu menekan tombol `[Konfirmasi Lunas]`. Sistem secara otomatis mengaktifkan hak akses kelas atau video.
3. **Pengelolaan Kurikulum & Batch**: Admin mengelola program di `/admin/programs`, membuat batch kelas di `/admin/batches/create`, menugaskan instruktur ke tabel `batch_mentors`, dan menyalin kurikulum ke jadwal sesi batch.
4. **Pengelolaan Siswa**: Admin mendaftarkan peserta secara manual di `/admin/students` atau mengimpor ratusan siswa via berkas spreadsheet di `/admin/students/import`.
5. **Buku Nilai & Sertifikat**: Admin memantau rekapitulasi nilai akhir di `/admin/grades` dan menerbitkan sertifikat batch massal di `/admin/certificates` menggunakan fungsi basis data `generate_certificate_number`.
6. **Komunikasi & Tata Kelola**: Admin mengirimkan siaran pengumuman serentak di `/admin/broadcast` dan memantau rekaman jejak audit sistem di `/admin/audit`.
