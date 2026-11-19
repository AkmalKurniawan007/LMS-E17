# Penjelasan Lengkap Proyek E17 Course

> Dokumen ini menjelaskan fitur, struktur, dan alur proyek berdasarkan pembacaan kode. Keberadaan halaman atau fungsi tidak berarti seluruh alurnya telah diuji pada aplikasi dan database yang berjalan. Dokumen ini bukan pernyataan kesiapan produksi maupun izin menjalankan migrasi.

## Daftar isi

1. [Gambaran umum](#1-gambaran-umum)
2. [Tujuan proyek](#2-tujuan-proyek)
3. [Dua bagian utama aplikasi](#3-dua-bagian-utama-aplikasi)
4. [Pengguna dan perannya](#4-pengguna-dan-perannya)
5. [Konsep data yang perlu dipahami](#5-konsep-data-yang-perlu-dipahami)
6. [Paket dan hak akses](#6-paket-dan-hak-akses)
7. [Alur pendaftaran dan pembayaran](#7-alur-pendaftaran-dan-pembayaran)
8. [Jalur pendaftaran selain checkout](#8-jalur-pendaftaran-selain-checkout)
9. [Alur pembelajaran siswa](#9-alur-pembelajaran-siswa)
10. [Alur kerja mentor](#10-alur-kerja-mentor)
11. [Komunikasi dan bantuan](#11-komunikasi-dan-bantuan)
12. [Penilaian dan modul BNSP](#12-penilaian-dan-modul-bnsp)
13. [Sertifikat dan verifikasi publik](#13-sertifikat-dan-verifikasi-publik)
14. [Portofolio dan persetujuan publikasi](#14-portofolio-dan-persetujuan-publikasi)
15. [Fungsi administrasi](#15-fungsi-administrasi)
16. [Hubungan antar-data](#16-hubungan-antar-data)
17. [Teknologi yang digunakan](#17-teknologi-yang-digunakan)
18. [Alur teknis permintaan pengguna](#18-alur-teknis-permintaan-pengguna)
19. [Prinsip keamanan](#19-prinsip-keamanan)
20. [Contoh perjalanan peserta](#20-contoh-perjalanan-peserta)
21. [Bagian yang masih perlu diselesaikan](#21-bagian-yang-masih-perlu-diselesaikan)
22. [Referensi kode](#22-referensi-kode)
23. [Kesimpulan](#23-kesimpulan)

---

## 1. Gambaran umum

**E17 Course adalah aplikasi web yang menggabungkan website pemasaran dan pendaftaran kursus dengan sistem pengelolaan pembelajaran atau Learning Management System (LMS).**

Proyek ini bukan hanya website untuk menampilkan informasi kursus. Di dalamnya terdapat rangkaian proses:

**Mengenalkan program → menerima pendaftaran → mengelola pembayaran → memberikan akses belajar → menjalankan kelas → mengerjakan tugas dan kuis → melakukan penilaian → menerbitkan sertifikat → menampilkan hasil belajar kepada publik.**

Penjelasan berikut membedakan tujuan bisnis, fitur yang ada pada kode, dan bagian yang belum dapat dianggap selesai atau teruji.

## 2. Tujuan proyek

Proyek ini membantu lembaga kursus atau penyelenggara bootcamp mengelola kegiatan pelatihan dalam satu sistem.

Tanpa sistem terpadu, proses operasional biasanya tersebar:

- Promosi program di website atau media sosial.
- Pendaftaran melalui formulir terpisah.
- Konfirmasi pembayaran lewat pesan pribadi.
- Materi dibagikan melalui berbagai tautan.
- Absensi menggunakan spreadsheet.
- Tugas dikirim melalui email atau aplikasi percakapan.
- Nilai direkap secara manual.
- Sertifikat dibuat satu per satu.

E17 Course berusaha menyatukan proses tersebut.

| Pihak | Manfaat utama |
|---|---|
| Penyelenggara kursus | Mengelola program, peserta, pembayaran, pembelajaran, dan laporan dari satu aplikasi. |
| Admin | Mengurangi pekerjaan administratif dan memantau kegiatan lintas kelas. |
| Mentor | Mengelola sesi, materi, tugas, kuis, kehadiran, dan penilaian. |
| Peserta | Memiliki tempat terpusat untuk belajar, mengumpulkan tugas, melihat progres, dan mengakses sertifikat. |
| Pihak luar | Memeriksa sertifikat dan melihat profil publik yang memang diizinkan untuk dipublikasikan. |

## 3. Dua bagian utama aplikasi

```text
                         E17 COURSE
                              │
             ┌────────────────┴────────────────┐
             │                                 │
     WEBSITE MARKETING                    SISTEM LMS
             │                                 │
     Mengenalkan program                Menjalankan pembelajaran
     Menampilkan paket                  Mengelola peserta
     Menerima pendaftaran               Menyediakan materi
     Membuat pesanan                    Mencatat absensi
     Mengunggah bukti bayar             Mengelola tugas dan kuis
     Menampilkan kelas pembeli          Menilai dan menerbitkan sertifikat
             │                                 │
             └──────── Terhubung melalui ───────┘
                    akun dan hak akses
```

### 3.1 Website marketing

Bagian ini digunakan oleh pengunjung dan calon pembeli. Di dalam kode terdapat halaman untuk:

- Beranda.
- Daftar program.
- Detail program.
- Daftar dan detail kelas.
- Kurikulum.
- Tentang kami.
- Pendaftaran akun pembeli.
- Login pembeli.
- Checkout.
- Pembayaran pesanan.
- Kelas saya.
- Riwayat percakapan.
- Pengaturan publikasi portofolio.
- Portofolio publik.
- Verifikasi sertifikat.

Bagian marketing memiliki konfigurasi bahasa **Indonesia dan Inggris**. Kelengkapan seluruh terjemahan dan konsistensi navigasinya masih perlu diverifikasi.

### 3.2 Sistem LMS

LMS digunakan untuk kegiatan setelah peserta mendapatkan akses belajar. Terdapat tiga lingkungan utama:

1. Dashboard Admin.
2. Dashboard Mentor.
3. Dashboard Siswa.

Tampilan dan menu dibedakan sesuai peran pengguna.

## 4. Pengguna dan perannya

### 4.1 Pengunjung umum

Pengunjung belum tentu mempunyai akun. Kegiatan utamanya:

- Membaca informasi lembaga.
- Melihat program dan kurikulum.
- Membandingkan paket.
- Memulai proses pendaftaran.
- Memeriksa keaslian sertifikat.
- Melihat portofolio publik yang telah diizinkan.

Pengunjung **tidak berarti boleh melihat seluruh data siswa**. Halaman publik seharusnya hanya mengembalikan informasi yang memang ditujukan untuk publik.

### 4.2 Pembeli atau calon peserta

Pembeli adalah pengguna yang sudah mempunyai akun, tetapi belum tentu mempunyai akses kelas penuh. Contohnya:

- Sudah mendaftar tetapi belum membeli.
- Sudah membuat pesanan tetapi belum membayar.
- Sudah membayar tetapi masih menunggu konfirmasi.
- Membeli paket video saja.
- Membeli paket yang mencakup kelas bersama mentor.

**Akun pembeli, pesanan pembayaran, dan hak mengikuti kelas adalah hal yang berbeda.** Mempunyai akun saja tidak seharusnya langsung memberikan akses ke semua kelas.

### 4.3 Siswa

Siswa adalah pengguna yang mempunyai hak belajar yang sesuai. Fitur pada area siswa meliputi:

- Dashboard.
- Akses video.
- Materi belajar.
- Kehadiran.
- Tugas harian.
- Kuis.
- Proyek akhir.
- Pesan dan diskusi.
- Portofolio.
- Sertifikat.
- Modul BNSP untuk paket yang memenuhi syarat.
- Tiket bantuan.

Hak yang tersedia bergantung pada paket, pendaftaran kelas, status pendaftaran, batch yang diikuti, dan masa berlaku akses tertentu.

### 4.4 Mentor

Mentor berperan sebagai pengajar dan penilai. Fitur pada area mentor meliputi:

- Melihat batch yang diampu.
- Melihat detail sesi.
- Memulai dan mengakhiri sesi.
- Menambahkan materi.
- Membuat tugas dan kuis.
- Melihat dan mengelola kehadiran.
- Menilai tugas dan proyek akhir.
- Memberikan masukan.
- Meninjau proyek portofolio.
- Melakukan penilaian BNSP sesuai kewenangan.
- Berkomunikasi dengan siswa.
- Mengirim tiket bantuan.

**Batas akses yang dituju adalah mentor hanya mengelola peserta dan batch yang menjadi tanggung jawabnya.** Penegakan batas ini pada seluruh jalur aplikasi dan database masih menjadi bagian penting dari pekerjaan keamanan.

### 4.5 Admin atau Super Admin

Dalam tampilan aplikasi digunakan istilah **Super Admin**, sedangkan peran internal pada sejumlah kode menggunakan nilai `admin`.

Admin menangani dua wilayah operasional.

#### Wilayah LMS

- Dashboard.
- Manajemen program.
- Manajemen batch.
- Manajemen siswa.
- Manajemen pengguna.
- Nilai dan peringkat.
- Penilaian BNSP.
- Laporan.
- Sertifikat.
- Portofolio siswa.
- Broadcast.
- Tiket bantuan.
- Log audit.
- Pengaturan.

Terdapat pula halaman pengelolaan mentor.

#### Wilayah marketing

- Dashboard marketing.
- Pengguna web atau leads.
- Program dan video.
- Pesanan pendaftaran.
- Rekening pembayaran.

Di sidebar, admin dapat berpindah antara mode **LMS** dan **Marketing**.

## 5. Konsep data yang perlu dipahami

### 5.1 Program

**Program adalah jenis pelatihan atau kurikulum utama.**

Contoh ilustrasi: Program Web Development.

Program merupakan acuan pembelajaran, bukan kelompok siswa tertentu.

Data program marketing dan program LMS mempunyai struktur tersendiri:

- **Program marketing:** informasi penawaran, paket, harga, dan kurikulum untuk calon pembeli.
- **Program LMS:** struktur pembelajaran untuk operasional kelas.

Keduanya perlu dihubungkan dengan benar. Jangan dianggap otomatis identik hanya karena namanya sama.

### 5.2 Batch atau angkatan

**Batch adalah pelaksanaan suatu program untuk kelompok peserta tertentu.**

```text
Program Web Development
│
├── Batch Januari
│   ├── Mentor A
│   └── Kelompok siswa Januari
│
└── Batch Maret
    ├── Mentor B
    └── Kelompok siswa Maret
```

Program yang sama dapat digunakan berulang tanpa harus membuat konsep pelatihan baru setiap membuka pendaftaran.

Pada formulir pembuatan batch terdapat pengaturan seperti:

- Program.
- Nama batch.
- Mentor.
- Tanggal mulai.
- Tanggal selesai.
- Zona waktu.
- Bobot nilai kuis.
- Bobot nilai tugas.

### 5.3 Sesi

**Sesi adalah satu pertemuan atau bagian pembelajaran di dalam batch.**

```text
Batch Web Development Januari
│
├── Sesi 1: Pengenalan
├── Sesi 2: HTML
├── Sesi 3: CSS
└── Sesi berikutnya
```

Sesi dapat mempunyai judul, jadwal, jenis online atau offline, status, materi, tugas, kuis, dan kehadiran.

Status sesi mencakup belum dimulai, sedang berjalan, dan selesai.

Dokumen rancangan awal menyebut struktur enam program dan sepuluh sesi per program. **Angka dalam dokumen rancangan tidak boleh langsung dianggap sebagai batas yang sudah dipaksakan oleh seluruh kode aplikasi.**

### 5.4 Enrollment atau pendaftaran kelas

**Enrollment adalah hubungan antara pengguna dengan batch tertentu.**

Contoh: Andi terdaftar pada Batch Web Development Januari dengan paket Mentoring Plus.

Informasi ini berbeda dari akun Andi dan berbeda pula dari pesanan pembayaran Andi. Enrollment menyimpan konteks seperti:

- Siapa pesertanya.
- Batch yang diikuti.
- Status pendaftaran.
- Paket atau tier.
- Sumber pendaftaran.
- Hubungan dengan pesanan tertentu jika tersedia.

Status pendaftaran dapat mencerminkan kondisi seperti aktif, lulus, tidak lulus, atau mengundurkan diri.

### 5.5 Tier atau paket akses

**Tier menentukan jenis fasilitas yang berhak digunakan peserta.** Dua pengguna yang sama-sama bisa login belum tentu mempunyai fasilitas belajar yang sama.

### 5.6 Pesanan dan akses video

- **Pesanan:** catatan pembelian dan proses pembayaran.
- **Akses video:** izin mengakses konten video tertentu.
- **Enrollment:** izin mengikuti batch pembelajaran.

Seseorang dapat mempunyai akses video tanpa terdaftar pada kelas penuh.

## 6. Paket dan hak akses

Konfigurasi paket pada kode adalah sebagai berikut.

| Nilai internal | Nama pada konfigurasi | Video | Kelas/sesi langsung | Fitur evaluasi BNSP | Kapabilitas kelas penuh |
|---|---|---|---|---|---|
| `junior` | Self Paced | Ya | Tidak | Tidak | Tidak |
| `expert` | Mentoring Plus | Ya | Ya | Terkunci, diarahkan untuk upgrade | Tidak |
| `complete` | Pro Bootcamp (BNSP) | Ya | Ya | Ya | Tidak mendapat penanda khusus `bootcamp_full` |
| `bootcamp` | Bootcamp (Kelas Penuh) | Ya | Ya | Ya | Ya |

Tabel ini menjelaskan **matriks hak akses dalam kode**, bukan jaminan bahwa semua paket dapat dibeli dan diproses secara konsisten pada seluruh jalur.

### 6.1 Paket video tidak otomatis menjadi peserta kelas

Paket `junior` ditujukan untuk video. Paket ini tidak seharusnya otomatis mendapatkan pendaftaran batch, akses kelas langsung, ujian BNSP, atau seluruh tugas kelas.

### 6.2 Paket yang belum terverifikasi tidak boleh ditebak

Pada data lama, tier dapat belum terisi atau bernilai `NULL`.

Kebijakan yang dibangun adalah:

> Belum ada informasi paket yang sah berarti perlu verifikasi, bukan otomatis diberi paket tertinggi.

Akses video mandiri yang valid tetap merupakan hak tersendiri dan tidak seharusnya sembarangan dicabut.

**Akses fitur BNSP bukan berarti peserta otomatis lulus atau otomatis memperoleh sertifikasi resmi.**

## 7. Alur pendaftaran dan pembayaran

```text
Pengunjung membuka website
          ↓
Melihat program dan paket
          ↓
Mendaftar atau login
          ↓
Memilih program dan paket
          ↓
Membuat pesanan
          ↓
Melakukan pembayaran
          ↓
Mengunggah bukti pembayaran
          ↓
Admin memeriksa pembayaran
          ↓
Admin mengonfirmasi pesanan
          ↓
Sistem memproses hak akses
          ↓
Peserta masuk ke halaman belajar yang sesuai
```

### 7.1 Melihat program

Halaman marketing menjelaskan isi program, kurikulum, pilihan paket, harga, dan manfaat paket.

### 7.2 Mendaftar akun

Halaman pendaftaran menyediakan nama, email, dan password. Terdapat pula kode untuk login atau pendaftaran melalui Google.

**Google dan email verifikasi bergantung pada konfigurasi layanan yang benar.** Adanya tombol bukan bukti integrasinya sudah berhasil pada semua lingkungan.

### 7.3 Checkout

Pengguna memilih program, paket, dan rekening pembayaran yang tersedia.

Di sisi server sudah ada penguatan untuk memeriksa:

- Identitas pengguna.
- Program dan paket yang sah.
- Harga dari data yang dikelola server.
- Rekening pembayaran yang aktif.
- Pesanan yang masih pending.
- Pembelian paket yang sama atau lebih tinggi sebelumnya.

Tujuannya agar pengguna tidak cukup mengubah nilai pada browser untuk menentukan sendiri harga atau hak aksesnya.

### 7.4 Pembayaran

Alur yang terlihat di kode adalah:

**Pembayaran melalui rekening atau e-wallet yang dikelola admin → unggah bukti → pemeriksaan admin.**

Ini berbeda dari payment gateway yang otomatis mengonfirmasi pembayaran melalui notifikasi bank atau penyedia pembayaran. Adanya halaman checkout bukan bukti integrasi payment gateway otomatis.

### 7.5 Konfirmasi admin

Admin memeriksa pesanan dan mengonfirmasi pembayaran. Untuk paket yang membutuhkan kelas, konfirmasi berhubungan dengan penempatan pada batch.

Secara tujuan bisnis:

- Paket video mendapatkan akses video.
- Paket kelas mendapatkan akses kelas dan fasilitas sesuai paket.

**Bagian ini masih mempunyai pekerjaan integrasi dan penanganan kegagalan parsial.** Satu langkah dapat tersimpan sementara langkah berikutnya gagal. Seluruh proses belum boleh dianggap selalu berhasil atau gagal secara serentak.

## 8. Jalur pendaftaran selain checkout

### 8.1 Checkout website

Digunakan oleh peserta yang membeli melalui website marketing.

### 8.2 Pendaftaran manual oleh admin

Digunakan untuk kebutuhan seperti pendaftaran dari mitra, peserta undangan, atau administrasi yang dilakukan di luar website.

### 8.3 Impor massal

Admin dapat memproses banyak peserta melalui bulk import.

```text
Admin menyiapkan file peserta
          ↓
Memilih batch dan paket
          ↓
Data dibaca dan diperiksa
          ↓
Peserta diproses per baris
          ↓
Hasil berhasil/gagal ditampilkan
```

Penguatan kode impor mencakup pemeriksaan hasil pembuatan atau pembaruan data.

Namun:

> Impor banyak peserta bukan satu operasi yang otomatis dapat mengembalikan seluruh perubahan ke keadaan awal ketika salah satu langkah gagal.

Mengimpor ulang tanpa pemeriksaan dapat menimbulkan masalah jika sebagian data sebenarnya sudah tersimpan.

## 9. Alur pembelajaran siswa

### 9.1 Dashboard

Dashboard siswa menyiapkan informasi seperti:

- Kelas aktif.
- Paket.
- Jadwal dan kalender sesi.
- Tugas yang perlu dikerjakan.
- Notifikasi.
- Ringkasan progres.
- Ringkasan kehadiran.

Jika belum mempunyai akses kelas, tampilan dapat menunjukkan keadaan berbeda: hanya mempunyai akses video, belum terdaftar, memiliki pesanan pending, atau pendaftaran menunggu verifikasi.

### 9.2 Materi

Materi dapat berupa video eksternal seperti YouTube, PDF, atau tautan/format lain.

Proyek ini bukan sistem streaming video mandiri seperti YouTube.

Pada halaman pembaca materi terdapat tombol **Tandai Selesai**. Pada bagian kode yang diperiksa, tombol tersebut baru mengubah keadaan tampilan pada browser. **Belum dapat dianggap sebagai pencatatan progres belajar permanen ke database.**

Ini membedakan fitur yang terlihat di layar dengan fitur yang benar-benar tersimpan dan ditegakkan oleh backend.

### 9.3 Sesi dan absensi

```text
Mentor membuka sesi
        ↓
Mentor menekan “Mulai Sesi”
        ↓
Status sesi menjadi sedang berjalan
        ↓
Siswa melihat tombol absensi aktif
        ↓
Siswa menekan “Klik Absen”
        ↓
Kehadiran dicatat
        ↓
Mentor mengakhiri sesi
        ↓
Tombol absensi pada tampilan menjadi terkunci
```

Terdapat pula pengelolaan kehadiran oleh mentor.

**Tombol yang terkunci pada tampilan belum cukup menjadi jaminan keamanan.** Aturan waktu, hubungan siswa dengan batch, dan izin pencatatan juga perlu ditegakkan di backend atau database.

### 9.4 Tugas

Alur tugas:

1. Mentor membuat tugas.
2. Tugas dikaitkan dengan sesi.
3. Mentor memberi deskripsi dan tenggat.
4. Siswa membuka tugas.
5. Siswa mengumpulkan hasil.
6. Mentor memeriksa.
7. Mentor memberi nilai dan masukan.

Terdapat pemisahan antara tugas reguler dan tugas yang terkait proses BNSP.

### 9.5 Kuis

Pada kode terdapat soal, pilihan jawaban, batas kelulusan, jumlah percobaan, dan penyimpanan hasil percobaan.

```text
Membuka kuis
     ↓
Memilih jawaban
     ↓
Mengirim jawaban
     ↓
Mendapat hasil
     ↓
Mengulang jika masih diizinkan
```

Untuk kuis reguler, sebagian penghitungan dan pengiriman nilai masih dilakukan dari browser pada kode yang diperiksa. **Validasi nilai di server dan perlindungan jawaban perlu diperkuat sebelum dianggap aman untuk evaluasi yang menentukan kelulusan.**

### 9.6 Proyek akhir

Proyek akhir digunakan untuk penilaian yang lebih menyeluruh.

Contoh ilustrasi: peserta web development membuat aplikasi sederhana sebagai hasil akhir pelatihan.

Mentor dapat meninjau hasil dan memberi nilai serta masukan. Proyek akhir dan proyek portofolio berkaitan secara tujuan, tetapi tidak boleh langsung dianggap sebagai objek data yang sama.

## 10. Alur kerja mentor

### Sebelum kelas

- Membuka batch yang diampu.
- Memeriksa jadwal.
- Menyiapkan materi.
- Menambahkan tugas.
- Membuat kuis jika diperlukan.

### Saat kelas

- Memulai sesi.
- Mengarahkan siswa untuk absen.
- Menyampaikan pembelajaran.
- Memantau kehadiran.
- Menangani kendala peserta.

### Setelah kelas

- Mengakhiri sesi.
- Memeriksa tugas.
- Memberikan nilai dan feedback.
- Menjawab pesan siswa.
- Meninjau proyek akhir atau portofolio.

Mentor bukan hanya pengguna yang mengunggah file, tetapi pengelola kegiatan pembelajaran pada batch tertentu.

## 11. Komunikasi dan bantuan

### 11.1 Pesan mentor dan siswa

Area pesan digunakan untuk komunikasi pembelajaran. Penguatan kode diarahkan agar akses memperhatikan:

- Identitas pengguna yang sedang login.
- Keanggotaan ruang percakapan.
- Hubungan mentor dan peserta.
- Hubungan dengan kelas yang sah.

Mengetahui ID percakapan seharusnya tidak cukup untuk membaca pesan orang lain.

Terdapat pula riwayat percakapan pada akun pembeli. **Hak membaca riwayat tidak otomatis berarti hak membuat percakapan baru atau mengirim pesan.**

### 11.2 Tiket bantuan

Tiket bantuan digunakan untuk masalah operasional, seperti kendala akun, kelas, materi, atau administrasi.

```text
Pengguna membuat tiket
          ↓
Admin membaca tiket
          ↓
Admin membalas
          ↓
Pengguna memberikan tanggapan jika diperlukan
          ↓
Tiket diselesaikan
```

### 11.3 Broadcast dan notifikasi

Admin mempunyai fitur broadcast. Terdapat pula notifikasi di dalam aplikasi untuk menyampaikan informasi kepada pengguna.

### 11.4 Pengingat kelas

Ada kode untuk pengingat kelas melalui email dan jalur penjadwal otomatis.

Keberhasilannya bergantung pada konfigurasi email, penjadwal yang aktif, daftar penerima, dan penanganan kegagalan pengiriman.

Penyusunan penjelasan ini tidak mencakup eksekusi pengiriman email atau penjadwal.

## 12. Penilaian dan modul BNSP

### 12.1 Penilaian pembelajaran

Proyek mempunyai fasilitas untuk nilai kuis, tugas, proyek, ringkasan nilai, peringkat, dan laporan akademik.

Pada pembuatan batch terdapat pengaturan bobot kuis dan tugas.

Contoh ilustrasi:

```text
Nilai kuis: 80
Nilai tugas: 90

Jika bobot yang dipilih:
Kuis 40%
Tugas 60%

Maka:
(80 × 40%) + (90 × 60%) = 86
```

Contoh ini menjelaskan konsep pembobotan. Konsistensi rumus pada seluruh laporan dan keputusan kelulusan tetap perlu diperiksa.

### 12.2 Modul BNSP

Fasilitas pada kode mencatat:

- Status teori.
- Nilai teori.
- Status portofolio.
- Keputusan kompeten atau belum kompeten.
- Catatan penilai.
- Identitas penilai.
- Waktu penilaian.

Akses diperiksa berdasarkan paket dan pendaftaran aktif.

> Adanya modul bernama BNSP tidak membuktikan bahwa aplikasi sudah terintegrasi dengan sistem resmi BNSP atau mempunyai kewenangan menerbitkan sertifikasi resmi BNSP.

Yang dapat dijelaskan dari kode adalah dukungan proses dan pencatatan evaluasinya.

## 13. Sertifikat dan verifikasi publik

### 13.1 Pembuatan sertifikat

Fitur pengelolaan sertifikat mempunyai proses untuk:

1. Menggunakan template.
2. Menuliskan nama peserta.
3. Membuat nomor sertifikat.
4. Membuat kode verifikasi.
5. Membuat QR code.
6. Membuat PDF.
7. Mengunggah PDF.
8. Menyimpan catatan sertifikat.

Siswa dapat melihat sertifikat yang terkait dengannya.

### 13.2 Verifikasi publik

Pihak luar dapat membuka halaman verifikasi menggunakan nomor sertifikat atau kode verifikasi.

Data publik yang disiapkan lapisan akses data dibatasi pada:

- Nama penerima.
- Nomor sertifikat.
- Nama program.
- Nama batch.
- Tanggal penerbitan.
- Status valid atau dicabut.

Tujuannya memberi bukti keaslian tanpa membuka seluruh profil dan data internal peserta.

### 13.3 Batas yang perlu diperbaiki

**Aturan penerbitan sertifikat belum boleh dianggap sepenuhnya final.**

Filter penerbitan massal pada kode yang diperiksa masih memasukkan status peserta `aktif`, selain status yang berkaitan dengan penyelesaian.

Karena itu, belum tepat menyimpulkan bahwa sertifikat pasti hanya dapat diterbitkan untuk peserta yang benar-benar memenuhi seluruh syarat kelulusan.

Selain kriteria kelulusan, penyimpanan PDF dan keamanan akses file masih perlu ditinjau.

## 14. Portofolio dan persetujuan publikasi

Ada dua proses berbeda.

### 14.1 Pengelolaan proyek portofolio

Siswa dapat membuat proyek portofolio dengan judul, deskripsi, tautan proyek, dan hubungan dengan batch tertentu.

```text
Siswa membuat draft
        ↓
Siswa mengajukan validasi
        ↓
Mentor meninjau
        ↓
Disetujui atau diminta perbaikan/ditolak
```

Status pada kode mencakup draft, menunggu peninjauan, tervalidasi, dan ditolak.

### 14.2 Publikasi profil portofolio

Ini adalah proses terpisah untuk menentukan apakah profil boleh dilihat publik.

```text
Persetujuan pemilik
        DAN
Persetujuan moderasi admin
        ↓
Profil dapat ditampilkan kepada publik
```

**Lulus, mengunggah resume, atau mempunyai proyek tervalidasi tidak otomatis berarti setuju mempublikasikan data pribadi.**

Lapisan data publik yang disiapkan dibatasi pada:

- Nama.
- Tagline.
- Bio.
- Sertifikat valid yang memenuhi ketentuan.

Halaman publik jangan langsung dianggap menampilkan seluruh isi akun, resume, kontak, dan semua proyek siswa.

## 15. Fungsi administrasi

| Kelompok | Fungsi |
|---|---|
| Program | Mengelola program dan struktur pembelajaran. |
| Batch | Mengatur angkatan, jadwal, mentor, dan bobot nilai. |
| Pengguna | Mengelola akun dan peran pengguna. |
| Peserta | Menambah dan mengimpor peserta serta mengelola pendaftaran dan status. |
| Marketing | Mengelola penawaran program, paket, kurikulum, dan video. |
| Pembayaran | Mengelola rekening serta memeriksa dan mengonfirmasi pesanan. |
| Akademik | Melihat nilai, peringkat, kehadiran, dan hasil evaluasi. |
| Sertifikat | Mengelola penerbitan dan catatan sertifikat. |
| Portofolio | Melakukan moderasi publikasi. |
| Komunikasi | Mengirim broadcast dan menangani tiket bantuan. |
| Pelaporan | Mengekspor laporan operasional. |
| Pengawasan | Melihat catatan aktivitas melalui fitur audit. |

Pada laporan terdapat kode ekspor Excel untuk laporan akademik, pertumbuhan pendaftaran, dan audit sertifikat.

**Catatan audit adalah alat bantu pengawasan, bukan jaminan bahwa semua aktivitas sudah terekam lengkap dan tidak dapat diubah.** Keandalan dan perlindungannya masih perlu diverifikasi.

## 16. Hubungan antar-data

```text
AKUN PENGGUNA
│
├── Profil dan peran
│
├── Pesanan pembelian
│   └── Program marketing dan paket
│
├── Akses video
│
├── Enrollment
│   └── Batch
│       ├── Program LMS
│       ├── Penugasan mentor
│       └── Sesi
│           ├── Materi
│           ├── Kehadiran
│           ├── Tugas
│           │   └── Pengumpulan dan nilai
│           └── Kuis
│               └── Percobaan dan nilai
│
├── Sertifikat
├── Proyek portofolio
├── Persetujuan publikasi
├── Percakapan
├── Notifikasi
└── Tiket bantuan
```

Contoh seorang peserta mengikuti dua batch:

```text
Andi
├── Batch Web Development — paket Expert
└── Batch Data Analysis — paket Complete
```

Hak paket Complete pada Data Analysis **tidak seharusnya otomatis membuka seluruh fasilitas pada batch Web Development**.

Pemeriksaan akses tidak cukup hanya menanyakan “Andi mempunyai paket apa?”, tetapi harus mempertimbangkan “Andi mempunyai hak apa pada batch yang sedang diakses?”.

## 17. Teknologi yang digunakan

### 17.1 Next.js dan React

Digunakan untuk halaman website, dashboard, formulir, navigasi, interaksi pengguna, dan sebagian proses server.

Versi yang tercantum pada proyek saat penjelasan disusun adalah **Next.js 16.3.3** dan **React 19.2.8**.

### 17.2 TypeScript

Membantu menjaga struktur data dan mengurangi kesalahan saat pengembangan.

### 17.3 Supabase

Supabase menjadi layanan backend utama.

| Komponen | Kegunaan |
|---|---|
| Auth | Pendaftaran, login, dan sesi pengguna. |
| PostgreSQL | Penyimpanan data aplikasi. |
| Storage | Penyimpanan file. |
| API database | Menghubungkan aplikasi dengan data. |
| Row Level Security (RLS) | Membatasi akses data berdasarkan aturan database. |

### 17.4 Library pendukung

- **Tailwind CSS:** tampilan.
- **next-intl:** dukungan bahasa.
- **jsPDF:** pembuatan PDF.
- **QRCode:** pembuatan QR code.
- **XLSX:** ekspor Excel.
- **Papa Parse:** pembacaan CSV.
- **Nodemailer:** pengiriman email.
- **Recharts:** grafik.
- **Framer Motion:** animasi.

## 18. Alur teknis permintaan pengguna

Proyek ini menggunakan lebih dari satu pola.

### 18.1 Melalui proses server

```text
Pengguna menekan tombol
          ↓
Aplikasi mengirim permintaan ke server
          ↓
Server memeriksa identitas dan kewenangan
          ↓
Server memproses data atau memanggil fungsi database
          ↓
Hasil dikembalikan ke pengguna
```

Pola ini digunakan pada sejumlah operasi yang memerlukan pemeriksaan khusus.

### 18.2 Browser mengakses Supabase

```text
Pengguna menekan tombol
          ↓
Kode di browser mengirim permintaan ke Supabase
          ↓
Database memeriksa hak akses melalui aturan yang berlaku
          ↓
Hasil dikembalikan ke browser
```

Pola ini juga terdapat pada proyek.

**Menyembunyikan menu atau menonaktifkan tombol bukan pengamanan yang cukup.** Jika browser dapat mengirim permintaan langsung, database tetap harus menolak operasi yang tidak berhak.

## 19. Prinsip keamanan

### 19.1 Identitas berasal dari sesi yang sah

Aplikasi tidak boleh percaya begitu saja pada identitas atau role yang dikirim melalui formulir.

### 19.2 Hak akses dibatasi berdasarkan kebutuhan

Contoh:

- Siswa tidak mengubah paketnya sendiri.
- Mentor tidak mengelola batch sembarangan.
- Pembeli tidak mengonfirmasi pembayarannya sendiri.
- Pengunjung tidak mengambil data pribadi siswa.

### 19.3 Perubahan penting diperiksa hasilnya

Tidak cukup hanya mengatakan “tidak muncul pesan error”. Beberapa operasi juga perlu memastikan bahwa data yang dimaksud benar-benar ditemukan atau hasil penulisannya dapat dikonfirmasi.

### 19.4 Informasi publik dibatasi

Halaman verifikasi sertifikat dan portofolio tidak perlu menerima seluruh isi tabel pengguna.

### 19.5 Kegagalan tidak disamakan dengan tidak ada perubahan

Jika sambungan terputus ketika penyimpanan hampir selesai, hasil penyimpanan dapat belum diketahui. Sistem tidak boleh otomatis menganggap semua perubahan dibatalkan dan aman untuk diulang.

Prinsip-prinsip tersebut sudah dikerjakan pada sejumlah bagian kode, tetapi **belum berarti seluruh sistem lulus pengujian keamanan menyeluruh**.

## 20. Contoh perjalanan peserta

Misalkan ada peserta bernama **Rina**.

### Sebelum belajar

1. Rina membuka website E17 Course.
2. Rina melihat program yang diminati.
3. Rina membandingkan paket.
4. Rina membuat akun.
5. Rina memilih paket Mentoring Plus.
6. Rina membuat pesanan.
7. Rina membayar ke rekening yang tersedia.
8. Rina mengunggah bukti pembayaran.
9. Admin memeriksa pesanan.
10. Admin mengonfirmasi dan memproses penempatan kelas.

### Selama belajar

11. Rina masuk ke dashboard.
12. Rina melihat batch dan jadwal.
13. Rina membuka materi.
14. Mentor memulai sesi.
15. Rina melakukan absensi.
16. Rina mengerjakan tugas dan kuis yang tersedia.
17. Mentor memberikan nilai dan feedback.
18. Rina bertanya melalui pesan jika memerlukan bantuan.

### Setelah pembelajaran

19. Hasil belajar Rina ditinjau sesuai aturan kelulusan.
20. Sertifikat dapat diproses apabila memenuhi kebijakan yang telah ditetapkan.
21. Rina dapat mengakses sertifikatnya.
22. Pihak luar dapat memeriksa kode verifikasi.
23. Rina dapat menyiapkan proyek portofolio.
24. Jika Rina menyetujui publikasi dan moderasi admin mengizinkan, profil publik dapat ditampilkan.

**Ini adalah gambaran alur bisnis yang dituju. Sejumlah sambungan prosesnya masih membutuhkan penyelesaian dan pengujian integrasi.**

## 21. Bagian yang masih perlu diselesaikan

### 21.1 Keselarasan kode aplikasi dengan database

Sebagian pengamanan database masih berupa **draft migrasi**. Keberadaan file migrasi bukan bukti migrasi sudah diterapkan atau cocok dengan kondisi database saat ini.

**Pada saat dokumen ini disusun, paket DB-A6 terakhir masih menunggu penyelesaian review/verifikasi akhir; belum dinyatakan selesai atau diterapkan.**

Migrasi `000004–000012`, fixture, dan preflight DB-A6 tetap berstatus **DRAFT / JANGAN DIJALANKAN** dalam lingkup pekerjaan ini. Dokumen ini tidak memberikan izin eksekusi SQL.

### 21.2 Pembayaran sampai pemberian akses

Perlu memastikan status pesanan, enrollment, role, akses video, dan notifikasi tetap konsisten ketika salah satu langkah gagal.

### 21.3 Konsistensi paket

Konfigurasi mengenal `bootcamp`, tetapi beberapa jalur checkout dan konfirmasi masih memperlakukannya berbeda. Belum semua paket dapat dianggap konsisten dari penawaran sampai aktivasi.

### 21.4 Progres belajar dan pembukaan materi

Tombol Tandai Selesai pada pembaca materi yang diperiksa belum menjadi pencatatan progres permanen. Mekanisme prasyarat materi atau kuis juga perlu dibuktikan berjalan di backend, bukan sekadar tampilan.

### 21.5 Keamanan penilaian

Sebagian kuis reguler masih mempunyai proses nilai di browser. Penilaian yang menentukan hasil belajar memerlukan validasi server yang lebih kuat.

### 21.6 Kelulusan dan penerbitan sertifikat

Kriteria penerbitan perlu diselaraskan agar sertifikat tidak hanya bergantung pada filter status yang terlalu luas.

### 21.7 Keamanan file

Akses terhadap PDF sertifikat, bukti pembayaran, berkas tugas, resume, dan file lain perlu diperiksa secara menyeluruh.

### 21.8 Penegakan akses di semua jalur

Pengamanan beberapa halaman tidak otomatis melindungi seluruh tabel, API, fungsi database, dan jalur penulisan lama.

### 21.9 Pengujian aplikasi secara utuh

Masih diperlukan pembuktian alur langsung, seperti:

- Daftar → login → checkout → konfirmasi → akses belajar.
- Mentor memulai sesi → siswa absen.
- Siswa mengumpulkan tugas → mentor memberi nilai.
- Penerbitan → unduh → verifikasi sertifikat.
- Persetujuan → moderasi → publikasi portofolio.
- Percobaan akses yang tidak berhak.
- Dua permintaan bersamaan.
- Gangguan koneksi dan pemulihan.

### 21.10 Kesiapan operasional

Perlu verifikasi terhadap build, pemeriksaan kualitas kode, konfigurasi layanan, email dan penjadwal, backup, pemulihan, monitoring, tata kelola data pribadi, serta prosedur penerapan perubahan.

## 22. Referensi kode

Berikut beberapa lokasi untuk menghubungkan penjelasan dengan implementasi. Daftar ini bukan inventaris lengkap dan bukan bukti pengujian runtime.

| Area | Lokasi |
|---|---|
| Dependensi dan versi | `package.json` |
| Rancangan produk awal | `PRD_E17_Course_v1_4.md` — berstatus draft; beberapa ketentuannya tidak menggambarkan seluruh perubahan kode terbaru. |
| Menu berdasarkan peran | `src/components/layout/sidebar.tsx` |
| Konfigurasi paket | `src/lib/access-tier.ts` |
| Pemeriksaan kapabilitas di server | `src/lib/access-tier.server.ts` |
| Halaman marketing | `src/app/[locale]/(marketing)/` |
| Pendaftaran pembeli | `src/app/[locale]/(marketing)/pembeli/register/page.tsx` |
| Checkout | `src/app/[locale]/(marketing)/checkout/page.tsx` |
| Operasi pesanan dan pembayaran | `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` |
| Pengelolaan program marketing | `src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts` |
| Pembuatan batch | `src/app/(lms)/(dashboard)/admin/batches/create/page.tsx` |
| Impor peserta | `src/app/(lms)/(dashboard)/admin/students/import/` |
| Dashboard siswa | `src/app/(lms)/(dashboard)/siswa/page.tsx` |
| Materi dan absensi siswa | `src/app/(lms)/(dashboard)/siswa/courses/page.tsx` |
| Pembaca materi | `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx` |
| Kuis siswa | `src/app/(lms)/(dashboard)/siswa/quiz/[quizId]/page.tsx` |
| Pengelolaan sesi mentor | `src/app/(lms)/(dashboard)/mentor/batches/[batchId]/sessions/[sessionId]/page.tsx` |
| Evaluasi BNSP | `src/lib/bnsp.server.ts` dan `src/app/(lms)/(dashboard)/admin/bnsp/actions.ts` |
| Pembuatan sertifikat | `src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx` |
| Data publik sertifikat | `src/lib/public-certificate.ts` dan `src/lib/public-certificate.server.ts` |
| Proyek portofolio siswa | `src/app/(lms)/(dashboard)/siswa/portfolio/actions.ts` |
| Peninjauan proyek portofolio | `src/app/(lms)/(dashboard)/mentor/portfolio-review/actions.ts` |
| Data publik portofolio | `src/lib/public-portfolio.ts` dan `src/lib/public-portfolio.server.ts` |
| Akses percakapan | `src/lib/chat-access.server.ts` dan `src/lib/chat-membership.server.ts` |
| Pengingat kelas | `src/lib/class-reminders.server.ts` |
| Laporan | `src/app/(lms)/(dashboard)/admin/reports/page.tsx` |
| Bahasa | `src/i18n/routing.ts` |

## 23. Kesimpulan

**E17 Course adalah platform pengelolaan kursus dari sisi bisnis sampai pembelajaran.**

Empat fungsi besarnya:

1. **Menawarkan dan menjual program.**
2. **Mengelola peserta serta hak belajarnya.**
3. **Menjalankan kegiatan pembelajaran dan evaluasi.**
4. **Menyediakan bukti hasil belajar melalui sertifikat dan profil publik yang diizinkan.**

Struktur fiturnya luas dan banyak bagian mempunyai implementasi kode. Pekerjaan selanjutnya bukan sekadar menambah halaman, melainkan memastikan semua bagian tersambung, konsisten, aman, dan terbukti berjalan dari awal sampai akhir.

---

### Batas penyusunan dokumen

- Dokumen merupakan penjelasan berbasis pembacaan kode, bukan hasil pengujian aplikasi secara langsung.
- Penyusunan file ini hanya menambahkan dokumentasi; tidak mengubah implementasi aplikasi.
- Tidak ada SQL yang dijalankan, migrasi yang diterapkan, email yang dikirim, atau deployment yang dilakukan untuk membuat dokumen ini.
- Status pekerjaan keamanan yang belum selesai tetap terbuka dan tidak dinyatakan lulus melalui dokumen ini.
