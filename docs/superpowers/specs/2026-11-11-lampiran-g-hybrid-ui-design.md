# Desain Spesifikasi: Lampiran G Hibrid (Tangkapan Layar UI/UX Riil + Wireframe Usulan)

**Tanggal:** 11 November 2026  
**Status:** Draf Perancangan untuk Persetujuan Pengguna  
**Tujuan:** Memperbarui Lampiran G Desain Antarmuka Pengguna pada proyek LMS E17 Course agar menampilkan **tangkapan layar aplikasi berjalan (*real UI/UX screenshots*)** untuk modul yang telah selesai diimplementasikan, serta mempertahankan **wireframe teks dan kontrol** untuk modul yang masih berstatus rencana/usulan (termasuk 13 layar Asisten AI).

---

## 1. Latar Belakang dan Keputusan Pengguna

Pada iterasi sebelumnya, seluruh 71 layar Lampiran G dibuat dalam format wireframe teks & kontrol monokrom. Pengguna memberikan instruksi pembaruan:
> *"pada bagian Lampiran G Desain Antarmuka Pengguna bisa kamu bikin tangkapan yang sudah jadi nya jadi tidak semua nyawireframe ada halaman yang sudah jadi nya. didalam project ini. yang masih rencana/tidak ada boleh wireframe dulu. tampilkan UI UX nya."*

Pengguna telah memilih **Pendekatan Hibrid Penuh (*hybrid live screenshots*)** melalui konfirmasi:
1. Halaman yang telah diimplementasikan di codebase menampilkan tangkapan layar nyata UI/UX berwarna (*rich UI* Tailwind CSS).
2. Halaman yang berstatus usulan penelitian Tugas Akhir (Asisten AI) atau halaman mock/parsial tetap ditampilkan dalam bentuk wireframe teks dan kontrol berlabel jelas.
3. Struktur 71 layar dalam 17 kelompok dan penomoran `Gambar G.1` s.d. `Gambar G.71` tetap dipertahankan secara utuh untuk konsistensi akademik.

---

## 2. Klasifikasi 71 Layar (Tangkapan Layar vs Wireframe)

Dari total 71 layar yang tercakup dalam `manifest.json`:

### 2.1 Kategori A: Tangkapan Layar UI/UX Riil Aplikasi (Estimasi ~45–55 Layar)
Halaman-halaman yang antarmuka kodenya telah selesai diimplementasikan pada proyek:
1. **Portal Publik & Marketing (Kelompok 1)**:
   - Landing page (`/`), Detail program (`/program/[slug]`), Katalog (`/programs`), Pendaftaran pembeli (`/pembeli/register`), Login (`/login`), Lupa sandi (`/forgot-password`), Reset sandi (`/update-password`), Profil pengguna (`/profile`).
2. **Kasir & Pembayaran (Kelompok 2)**:
   - Checkout pesanan (`/checkout`), Laman instruksi pembayaran Virtual Account Duitku & bukti transfer (`/pembeli/payment/[orderId]`), Riwayat pesanan pembeli (`/pembeli/kelas-saya`).
3. **Dashboard Admin (Kelompok 3)**:
   - Dashboard KPI & jadwal (`/admin`), CRM leads (`/admin/marketing/leads`), Katalog program marketing (`/admin/marketing/programs`), Master program LMS (`/admin/programs`), Pengelolaan staf (`/admin/users`), Pengelolaan peserta (`/admin/students`), Impor massal CSV/Excel (`/admin/students/import`), Mentor (`/admin/mentors`), Verifikasi order (`/admin/marketing/orders`), Akun pembayaran (`/admin/marketing/payment-accounts`), Laporan akademik (`/admin/reports`), Pengaturan bobot (`/admin/settings`), Audit log (`/admin/audit`).
4. **Jadwal & Kelas (Kelompok 4)**:
   - Daftar batch (`/admin/batches`), Detail batch (`/admin/batches/[batchId]`), Dashboard mentor (`/mentor`), Detail sesi mentor, Presensi mentor (`/admin/reports/attendance`), Broadcast pengumuman (`/admin/broadcast`).
5. **Portal Belajar Siswa (Kelompok 5)**:
   - Dashboard siswa (`/siswa`), Kelas saya (`/siswa/courses`), Viewer materi & video (`/siswa/learn/...`), Portal video mandiri (`/siswa/video`).
6. **Evaluasi & Kuis (Kelompok 6)**:
   - Pengerjaan kuis reguler (`/siswa/quiz/...`), Kuis BNSP internal, Pengumpulan tugas (`/siswa/assignments/...`), Proyek akhir, Penilaian tugas oleh mentor (`/mentor/assignments/...`), Rekap nilai admin (`/admin/grades`).
7. **Sertifikat & Portofolio (Kelompok 7)**:
   - Daftar sertifikat siswa (`/siswa/certificates`), Verifikasi sertifikat publik (`/verify/[certId]`), Registry sertifikat admin (`/admin/certificates`), Portofolio proyek siswa (`/siswa/portfolio`), Showcase portofolio admin (`/admin/portfolios`).
8. **Komunikasi & Bantuan (Kelompok 8)**:
   - Chat pesan langsung / kelas (`/siswa/messages` & `/mentor/messages`), Helpdesk pengguna (`/siswa/helpdesk` & `/admin/helpdesk`), Panel notifikasi, Riwayat chat pembeli (`/pembeli/riwayat-chat`).

### 2.2 Kategori B: Wireframe Teks & Kontrol (13 Layar AI + 3 Layar Mock)
Halaman-halaman yang wajib tetap berupa wireframe berlabel eksplisit untuk menjaga integritas dan kejujuran akademik:
1. **13 Layar Usulan Asisten AI (Kelompok 9 s.d. 17)**:
   - `G09-01`: Pemilih Asisten Pembelajaran dan Administrasi.
   - `G10-01`: Jawaban Laporan Transaksi dan Atribusi Sumber.
   - `G11-01`: Klarifikasi Pertanyaan Ambigu.
   - `G12-01`: Akses Laporan Ditolak Otorisasi.
   - `G13-01`: Panduan Aplikasi RAG dengan Sumber Dokumen.
   - `G14-01`: Penanganan Data Belum Dapat Digunakan.
   - `G15-01`: Tutor Pembelajaran Materi & Abstention.
   - `G15-02`: Pembuatan Draf Kuis Otomatis oleh Mentor.
   - `G16-01`: Peninjauan Draf Soal Kuis & Permintaan Revisi.
   - `G16-02`: Revisi Draf Kuis & Pelacakan Versi.
   - `G16-03`: Persetujuan Manusia & Publikasi Kuis ke Kelas Siswa.
   - `G17-01`: Pembuatan Draf Pengumuman Siaran Administrasi.
   - `G17-02`: Peninjauan & Persetujuan Pengiriman Siaran Pengumuman.
   *Seluruh 13 layar di atas WAJIB mempertahankan banner:* **`USULAN — BELUM DIIMPLEMENTASIKAN`**.
2. **Layar Mock / Belum Memiliki Halaman Backend**:
   - `G03-13`: Laporan Presensi Admin (Tampilan Mock).
   - `G04-03`: Detail Sesi Admin - Tab Absensi Mock.
   - `G06-10`: Form Pembuatan Tugas Khusus Mentor (UI-Only Mock).

---

## 3. Strategi Teknis Pengambilan Tangkapan Layar

1. **Pemanfaatan Tangkapan Layar Historis Berkualitas Tinggi**:
   - Proyek memiliki 8 tangkapan layar beresolusi tinggi (1920×912) di folder `gambar/`:
     * `01_halaman_login_historis.png` -> Halaman Login (`G01-04`)
     * `02_halaman_lupa_kata_sandi_historis.png` -> Lupa Sandi (`G01-04` Varian)
     * `03_halaman_reset_kata_sandi_historis.png` -> Reset Sandi (`G01-05`)
     * `04_halaman_admin_dashboard_kpi_historis.png` -> Dashboard Admin KPI (`G03-01`)
     * `05_halaman_admin_dashboard_jadwal_historis.png` -> Jadwal Sesi Admin (`G04-01`)
     * `06_halaman_admin_dashboard_aktifitas_historis.png` -> Log Aktivitas Admin (`G03-15`)
     * `07_halaman_admin_program_master_historis.png` -> Program Master Admin (`G03-05`)
     * `08_halaman_admin_program_kurikulum_builder_historis.png` -> Kurikulum Builder (`G03-05`)
2. **Tangkapan Layar Otomatis Melalui Browser Host Headless**:
   - Menjalankan server pengembangan Next.js lokal (`npm run dev`).
   - Menggunakan executable Chrome host (`/mnt/c/Program Files/Google/Chrome/Application/chrome.exe --headless --window-size=1400,1000`) untuk mengambil tangkapan layar rute publik dan halaman marketing.
   - Menyimpan seluruh berkas tangkapan layar langsung ke `docs/lampiran-g-wireframe/png/` sesuai nama berkas kanonikal (`g01-01-katalog-program.png`, dst.).
3. **Penyesuaian Skala & Dimensi**:
   - Semua gambar tangkapan layar diseragamkan dengan aspek rasio desktop (lebar 1400 px) agar pas dengan batas lebar halaman dokumen Word (A4, margin 4-4-3-3 cm).

---

## 4. Pembaruan Dokumen Output

1. **Manifest Metadata (`manifest.json`)**:
   - Menambahkan field `display_mode: "screenshot" | "wireframe"` pada tiap objek layar.
   - Layar tangkapan layar diberi catatan status `Tangkapan Layar UI/UX Riil Aplikasi`.
2. **Dokumen Jilid Lampiran G (`LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx`)**:
   - Generator Python `build_docx.py` menyematkan gambar tangkapan layar baru berwarna untuk Kategori A, dan wireframe monokrom untuk Kategori B.
   - Memperbarui pengantar legenda: menjelaskan bahwa Lampiran G menyajikan kombinasi tangkapan layar antarmuka aplikasi berjalan untuk modul eksisting dan rancangan wireframe untuk modul usulan.
3. **Naskah Proposal Utama (`Proposal_LMS_E17_revisi (2).docx`)**:
   - Memperbarui narasi pembuka Lampiran G (Paragraf 2899) dari *"Wireframe adalah rancangan teks dan kontrol, bukan tangkapan layar..."* menjadi narasi hibrid yang presisi:
     *"Lampiran G menyajikan dokumentasi antarmuka pengguna LMS E17 Course menggunakan pendekatan hibrid: tangkapan layar antarmuka aplikasi berjalan (UI/UX) untuk fitur yang telah selesai diimplementasikan, serta rancangan wireframe teks dan kontrol untuk fitur yang masih dalam tahap usulan penelitian (khususnya Asisten Pembelajaran dan Asisten Administrasi berbasis RAG)."*

---

## 5. Kriteria Penerimaan (*Acceptance Criteria*)

1. Tepat 71 layar terisi lengkap dalam 17 kelompok, tanpa ada nomor gambar atau fitur yang hilang.
2. Seluruh halaman aplikasi eksisting yang dapat dirender menampilkan visual UI/UX asli (tangkapan layar riil), bukan kotak wireframe monokrom polos.
3. Seluruh 13 layar usulan Asisten AI (G09–G17) tetap berupa wireframe berlabel harfiah `USULAN — BELUM DIIMPLEMENTASIKAN`.
4. Berkas `docs/lampiran-g-wireframe/LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx` berhasil dibangun ulang dan lolos verifikasi `verify_docx.py --final`.
5. Dokumen proposal `Proposal_LMS_E17_revisi (2).docx` selaras dengan pendekatan hibrid.
6. Kode aplikasi LMS dan 205 perubahan pengguna di luar folder `docs/lampiran-g-wireframe/` tidak disentuh atau dirusak.
