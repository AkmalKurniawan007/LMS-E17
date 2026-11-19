# BAHAN USULAN PROPOSAL TUGAS AKHIR D4 TEKNIK INFORMATIKA

> **STATUS DOKUMEN: DRAF USULAN PENELITIAN TERAPAN (BELUM DISETUJUI)**  
> Seluruh judul, fokus penelitian, arsitektur asisten, metodologi, dan batasan ruang lingkup dalam naskah ini merupakan **USULAN AWAL PENELITIAN TERAPAN** yang disusun berdasarkan kebutuhan riil pengguna dan analisis repositori perangkat lunak eksisting LMS E17 Course. Naskah ini belum diseminarkan, disetujui, atau disahkan oleh Calon Dosen Pembimbing maupun Tim Penilai Proposal Program Studi D IV Teknik Informatika, Universitas Harkat Negeri, Kota Tegal. Mahasiswa bersama dosen pembimbing wajib memvalidasi dan menetapkan pilihan definitif.

---

## HALAMAN JUDUL
*(Format mengacu pada Lampiran 2 Buku Pedoman TA D IV Teknik Informatika)*

<div align="center">

### PENGEMBANGAN DAN EVALUASI ASISTEN PELAPORAN TRANSAKSI MARKETING BERBASIS BAHASA ALAMI DENGAN KETERLACAKAN DATA PADA LMS E17 COURSE

<br>

*(Usulan Judul Penelitian Terapan — Belum Disetujui)*

<br><br>

### PROPOSAL TUGAS AKHIR

<br>

**Diajukan Sebagai Salah Satu Syarat Untuk Menempuh Mata Kuliah Tugas Akhir Pada Program Studi D IV Teknik Informatika**

<br><br>

[Placeholder Logo Resmi Universitas Harkat Negeri diameter ± 4 cm]

<br><br>

**Oleh :**

**Nama : [Nama Mahasiswa]**  
**NIM  : [NIM Mahasiswa]**  

<br><br><br>

**PROGRAM STUDI D IV TEKNIK INFORMATIKA**  
**UNIVERSITAS HARKAT NEGERI**  
**KOTA TEGAL**  
**[Tahun Pengajuan/Berjalan]**

</div>

---

## HALAMAN PERSETUJUAN
*(Format mengacu pada Lampiran 3 Buku Pedoman TA D IV Teknik Informatika)*

<div align="center">

### HALAMAN PERSETUJUAN
### PROPOSAL TUGAS AKHIR

<br>

### PENGEMBANGAN DAN EVALUASI ASISTEN PELAPORAN TRANSAKSI MARKETING BERBASIS BAHASA ALAMI DENGAN KETERLACAKAN DATA PADA LMS E17 COURSE

<br>

**Sebagai Salah Satu Syarat Untuk Menempuh Mata Kuliah Tugas Akhir Pada Program Studi D IV Teknik Informatika**

<br><br>

**Oleh :**

**Nama : [Nama Mahasiswa]**  
**NIM  : [NIM Mahasiswa]**  

<br>

Kota Tegal, [Tanggal Bulan Tahun]

<br>

**Menyetujui**  
**Tim Penilai Proposal :**

<br><br>

| Penilai I, | Penilai II, |
| :---: | :---: |
| <br><br><br><br>**( [Nama Dosen Penilai I, Gelar] )**<br>NIPY. [NIPY Penilai I] | <br><br><br><br>**( [Nama Dosen Penilai II, Gelar] )**<br>NIPY. [NIPY Penilai II] |

<br><br>

**Mengetahui**  
**Ketua Program Studi D IV Teknik Informatika**  
**Universitas Harkat Negeri, Kota Tegal**

<br><br><br><br>

**( [Nama Ketua Program Studi, Gelar] )**  
**NIPY. [NIPY Ketua Program Studi]**

</div>

---

## DAFTAR ISI

- **HALAMAN JUDUL**
- **HALAMAN PERSETUJUAN**
- **DAFTAR ISI**
- **1. Judul Tugas Akhir**
  - 1.1 Usulan Judul Utama
  - 1.2 Alternatif Judul Terarah
  - 1.3 Catatan Status Usulan Akademik
- **2. Pendahuluan**
  - 2.1 Latar Belakang Masalah
  - 2.2 Perumusan Masalah
  - 2.3 Pembatasan Masalah
  - 2.4 Tujuan Penelitian
  - 2.5 Manfaat Penelitian
- **3. Tinjauan Pustaka**
  - 3.1 Protokol Pencarian dan Kriteria Seleksi Pustaka Ilmiah
  - 3.2 Matriks Komparasi Penelitian Terdahulu (7 Sumber Ilmiah Terverifikasi)
  - 3.3 Penegasan Batas Bukti Literatur dan Status Arsip Pra-Studi
- **4. Landasan Teori**
  - 4.1 Antarmuka Bahasa Alami untuk Analitik Data & Ekstraksi Parameter Berstruktur
  - 4.2 Pemanggilan Fungsi Terdaftar (*Allowlisted Function Calling*) & Arsitektur *Tool-Augmented LLM*
  - 4.3 Agregasi Deterministik SQL & Keterlacakan Data (*Data Traceability*)
  - 4.4 *Retrieval-Augmented Generation* (RAG) untuk Dokumentasi Operasional Aplikasi
  - 4.5 Keamanan Akses Berbasis Peran, Mitigasi *Prompt Injection*, dan Tata Kelola Privasi Data
  - 4.6 Arsitektur Platform Eksisting: Next.js 16 App Router, React 19, dan Supabase/PostgreSQL
- **5. Metodologi Penelitian**
  - 5.1 Bahan Penelitian
  - 5.2 Alat Penelitian
  - 5.3 Alur Penelitian
    - 5.3.1 Metode Penelitian Terapan Vokasi
    - 5.3.2 Metode Pengembangan Purwarupa Bertahap (*Iterative Prototyping*)
    - 5.3.3 Batasan Kontribusi Mandiri Peneliti terhadap Basis Kode Eksisting
    - 5.3.4 Metode Pengumpulan Data & Penyusunan Korpus Uji Sintetis
    - 5.3.5 Analisis Kebutuhan Sistem, Kamus Alias Bisnis, & Aturan Disambiguasi
    - 5.3.6 Rancangan Pengujian Komparatif, Matriks Kasus Uji, & Metode Analisis Hasil
- **6. Jadwal Penelitian**
- **7. Daftar Pustaka**
- **8. Lampiran**
  - Lampiran A: Panduan Instrumen Wawancara, Korpus Kueri Contoh Pengguna, dan Aturan Disambiguasi
  - Lampiran B: Matriks Ketertelusuran (*Traceability Matrix*) Masalah - Tujuan - Kebutuhan - Pengujian

---

## 1. Judul Tugas Akhir

### 1.1 Usulan Judul Utama
> **"Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course"**

### 1.2 Alternatif Judul Terarah
Apabila tim penilai seminar proposal menyarankan penajaman judul spesifik sesuai aspek kontribusi rekayasa perangkat lunak, diusulkan dua alternatif judul berikut:
1. **Alternatif Penekanan pada Function Calling & Audit Trail**:  
   *"Rancang Bangun Asisten Kueri Bahasa Alami untuk Rekapitulasi Transaksi Pemasaran Berbasis Allowlisted Function Calling dan Keterlacakan Data pada LMS E17 Course"*
2. **Alternatif Penekanan pada Validasi Server-Side & RAG Panduan**:  
   *"Pengembangan Asisten Cerdas Pelaporan Pemasaran dan Panduan Aplikasi Berbasis Validasi Parameter Server-Side dan Retrieval-Augmented Generation pada Platform E17 Course"*

### 1.3 Catatan Status Usulan Akademik
Seluruh usulan judul di atas berstatus **DRAF USULAN PENELITIAN TERAPAN BELUM DISETUJUI**. Seluruh platform LMS E17 Course diposisikan sebagai konteks sistem yang sudah ada (*existing platform context*). Fokus penelitian ini mandiri pada subsistem asisten pelaporan transaksi dan panduan operasional. Judul definitif wajib dikonsultasikan dan memperoleh penetapan resmi dari Dosen Pembimbing dan Tim Penilai Proposal Program Studi D IV Teknik Informatika Universitas Harkat Negeri, Kota Tegal.

---

## 2. Pendahuluan

### 2.1 Latar Belakang Masalah
Penyelenggaraan kursus kejuruan dan pelatihan teknologi informasi pada platform **E17 Course** mengelola proses bisnis yang mencakup penayangan katalog program pemasaran publik, pendaftaran calon peserta, pembayaran kasir (*checkout*) melalui transfer bank manual dan gerbang pembayaran Duitku, serta pelaksanaan kegiatan belajar mengajar pada *Learning Management System* (LMS). Seluruh infrastruktur platform tersebut saat ini telah terbentuk sebagai basis kode monolitik modular (*modular monolith*) berbasis Next.js 16 dan Supabase/PostgreSQL.

Namun, pada tingkat operasional manajerial, pengelola lembaga kursus menghadapi kendala dalam penarikan laporan transaksi pemasaran:
1. **Laporan Beban Operasional Pengguna (*User-Reported Burden*)**: Berdasarkan masukan yang dilaporkan pengguna (*user-reported pain points*), antarmuka dashboard admin yang ada saat ini terdistribusi ke beberapa menu terpisah (seperti daftar pesanan `/admin/marketing` dan rekapitulasi nilai/laporan `/admin/reports`). Pengguna melaporkan bahwa untuk menjawab kebutuhan informasi tertentu, diperlukan navigasi dan pemilihan filter bertahap atau bantuan staf teknis untuk menelusuri data. Kendala ini berstatus masukan awal pengguna; alur kerja riil dan batas waktu baseline yang presisi memerlukan verifikasi melalui wawancara dan observasi lapangan formal.
2. **Kosa Kata Bahasa Alami Pengguna**: Contoh masukan yang disampaikan pengguna di lapangan sering kali menggunakan kosa kata bisnis sehari-hari yang intuitif namun tidak terpetakan langsung ke skema basis data. Berdasarkan contoh pertanyaan yang diberikan pengguna, pertanyaan mencakup:
   - *"berapa yang pemasukan bulan ini?"*
   - *"berapa banyak yang masuk paket 3?"*
   - *"gimana cara melihat data yang lama?"*
3. **Kesenjangan Kosa Kata Bisnis vs Taksonomi Kode Eksisting**:
   Terdapat ketidakcocokan antara istilah bisnis yang digunakan pengguna dengan model data teknis di dalam basis kode:
   - Pengguna secara intuitif menyebut tingkatan program secara berurutan sebagai **Paket 1 ("Junior")**, **Paket 2 ("Senior")**, dan **Paket 3 ("Expert")**.
   - Di sisi lain, taksonomi teknis yang terverifikasi pada berkas kode `src/lib/access-tier.ts` hanya mendefinisikan empat tingkatan akses (*access tiers*): `'junior'`, `'expert'`, `'complete'`, dan `'bootcamp'`. Taksonomi pada berkas tersebut sama sekali tidak memuat entitas tier bernama `'senior'`. Mengasumsikan secara otomatis bahwa "Junior" identik dengan `'junior'`, "Senior" identik dengan `'expert'`, atau "Paket 3" identik dengan `'complete'` tanpa validasi kamus alias bisnis berisiko fatal terhadap keabsahan laporan.
4. **Tantangan Ambiguitas Semantik Data**:
   - Kata *"masuk"* dalam pertanyaan *"berapa banyak yang masuk paket 3?"* memiliki arti ganda: apakah yang dimaksud adalah volume transaksi pesanan yang telah dibayar, atau jumlah individu siswa unik yang hak belajarnya telah terdaftar aktif pada kelas (*enrollments*)?
   - Istilah *"pemasukan"* diusulkan didefinisikan secara tegas sebagai **total nominal pembayaran berstatus lunas yang tercatat di dalam basis data aplikasi** (contoh indikator filter status: pesanan `paid` atau invoice `PAID`, sebagai usulan definisi yang harus divalidasi terhadap kontrak skema per alur transaksi), bukan laba bersih (*net profit*), bukan laporan keuangan akuntansi formal, dan bukan bukti rekonsiliasi mutasi perbankan eksternal. Pengguna telah mengonfirmasi bahwa data yang diolah hanya bersumber dari aplikasi, dan sistem tidak memerlukan integrasi mutasi bank eksternal.
   - Penentuan periode *"bulan ini"* menuntut pemilihan kandidat zona waktu operasional (diusulkan Asia/Jakarta / UTC+7 sebagai definisi operasional penelitian) dan penentuan kolom tanggal otoritatif (contoh kandidat: stempel pelunasan transaksi). Keberadaan kolom tanggal pelunasan wajib diverifikasi pada skema riil; jika timestamp pelunasan tidak tersedia pada data, sistem wajib melaporkan status tidak tersedia atau `needs_review`, bukan diam-diam menggantinya dengan `created_at` atau `updated_at`, serta tidak boleh mengembalikan angka 0.
5. **Kelemahan Pendekatan Kueri Bebas (*Arbitrary Text-to-SQL*)**:
   Menggunakan model bahasa besar (*Large Language Model* / LLM) untuk menghasilkan kueri SQL mentah secara bebas (*arbitrary text-to-SQL*) ke basis data operasional mengandung risiko keamanan serius: potensi kebocoran data sensitif, eksekusi perintah mutasi data yang tidak disengaja, paparan kredensial basis data, serta degradasi akurasi eksekusi akibat ambiguitas kalimat percakapan dan kerapuhan kueri pada skema majemuk yang akan ditelaah melalui penelitian terdahulu pada Bagian 3, di samping kecenderungan halusinasi kalkulasi matematika karena LLM bukan mesin kalkulator deterministik. Penelitian ini juga mengantisipasi risiko jawaban angka tanpa rujukan pendukung; keberadaan kekurangan tersebut pada sistem pembanding harus ditentukan melalui penelaahan literatur dan pengujian, bukan diasumsikan.

Untuk mengatasi permasalahan tersebut, diusulkan penelitian terapan jenjang D4 berupa **Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course**. 

Asisten ini diusulkan dengan validasi, perutean, dan perhitungan deterministik serta pengamanan berlapis; interpretasi bahasa oleh model tetap dapat keliru:
- **Pelaporan Transaksi Terstruktur (*Read-Only*)**: Memanfaatkan model bahasa semata-mata untuk ekstraksi intent dan parameter ke dalam skema berstruktur (Zod Schema), kemudian mengeksekusi fungsi pelaporan terdaftar (*allowlisted function calling*) yang divalidasi dan diotorisasi di sisi server sebelum menyentuh data.
- **Keterlacakan Data (*Data Traceability*)**: Setiap jawaban agregat matematis yang dihitung oleh PostgreSQL dilengkapi dengan metadata audit: definisi metrik, filter status yang aktif, rentang tanggal dan zona waktu, stempel waktu kueri, serta rujukan *drill-down* pesanan terkait di bawah otorisasi peran admin.
- **Panduan Penggunaan Aplikasi Berbasis RAG**: Menyediakan asisten tanya-jawab penggunaan sistem operasional (seperti *"gimana cara melihat data yang lama?"*) berbasis *Retrieval-Augmented Generation* (RAG) dokumen terkurasi bagi admin dan mentor, dengan penegasan bahwa akses panduan mentor tidak membuka akses data keuangan.
- **Status Komponen Asisten**: Seluruh fitur asisten pelaporan ini **belum diimplementasikan dan belum dievaluasi** pada basis kode LMS E17 Course. Penelitian ini merancang, membangun purwarupa komponen, dan menguji keandalannya secara empiris.

### 2.2 Perumusan Masalah
Berdasarkan latar belakang di atas, rumusan masalah dalam penelitian Tugas Akhir ini dirumuskan sebagai berikut:
1. Bagaimana merancang arsitektur asisten pelaporan berbasis bahasa alami yang mampu mengekstrak intent dan parameter kueri secara terstruktur menggunakan skema tervalidasi serta kamus alias deterministik guna menjembatani kosa kata bisnis pengguna (*Paket 1/2/3*) dengan taksonomi produk kanonikal LMS E17 Course?
2. Bagaimana mengimplementasikan mekanisme *allowlisted function calling* dengan validasi parameter dan otorisasi peran (*RBAC*) di sisi server sebelum data diakses guna mencegah celah keamanan kueri bebas (*arbitrary text-to-SQL*) dan kebocoran data keuangan ke peran yang tidak berwenang?
3. Bagaimana membangun mekanisme agregasi SQL deterministik yang menghasilkan muatan keterlacakan data (*data traceability payload*) yang dapat diverifikasi (*drill-down*) serta mengintegrasikan modul panduan aplikasi berbasis *Retrieval-Augmented Generation* (RAG) dokumen terkurasi?
4. Bagaimana mengevaluasi akurasi ekstraksi intent, ketepatan numerik agregat, efisiensi waktu penyelesaian tugas, dan penerimaan pengguna dari asisten pelaporan dibandingkan dengan alur kerja manual dashboard eksisting menggunakan korpus data uji sintetis terisolasi?

### 2.3 Pembatasan Masalah
Agar penelitian terarah dan memenuhi standar kelayakan Tugas Akhir Sarjana Terapan (D4), batasan masalah ditetapkan sebagai berikut:
1. **Konteks Sistem Eksisting**: Penelitian memanfaatkan platform web LMS E17 Course yang telah terbangun berbasis Next.js 16 (App Router), React 19, TypeScript, dan Supabase/PostgreSQL sebagai lingkungan tempat asisten diintegrasikan.
2. **Karakteristik Operasi Baca Saja (*Strictly Read-Only*)**: Asisten pelaporan beroperasi secara mutlak *read-only* (hanya kueri `SELECT`). Asisten tidak memiliki wewenang mengeksekusi operasi mutasi data (`INSERT`, `UPDATE`, `DELETE`), perubahan status pesanan kasir, manipulasi harga, maupun mutasi keuangan.
3. **Lingkup Data Transaksi Keuangan**:
   - Analisis dibatasi pada data transaksi pemasaran di dalam basis data aplikasi (tabel transaksi dan katalog pemasaran seperti `checkout_orders`, `payment_invoices`, `marketing_programs`, `marketing_program_tiers`).
   - "Pemasukan" dibatasi pada total nominal pembayaran berstatus lunas yang tercatat di dalam basis data aplikasi (contoh indikator filter status: pesanan `paid` atau invoice `PAID`, sebagai draf usulan definisi operasional yang wajib divalidasi per alur pembayaran).
   - Sumber kanonikal per alur transaksi (manual vs gateway) wajib diverifikasi dan dihubungkan dengan relasi deduplikasi; sistem tidak mengasumsikan satu tabel universal tanpa analisis skema.
   - Sistem tidak mencakup pembukuan akuntansi laba-rugi komprehensif, penghitungan pajak, biaya operasional eksternal, maupun rekonsiliasi mutasi rekening koran perbankan otomatis.
4. **Batasan Otorisasi & Akses Peran**:
   - Hak akses terhadap kueri pelaporan transaksi keuangan dibatasi secara ketat hanya untuk pengguna dengan wewenang Administrator atau peran pemasaran terverifikasi.
   - Pengguna dengan peran Mentor dan Siswa hanya diizinkan mengakses panduan operasional aplikasi berbasis RAG, dan sistem secara tegas menolak permintaan data keuangan dari peran tersebut.
5. **Lingkup Panduan Aplikasi RAG**: Korpus RAG dibatasi pada dokumen panduan penggunaan antarmuka dan operasional sistem E17 Course yang dikurasi dan diberi versi. RAG tidak digunakan untuk menghitung data transaksi keuangan.
6. **Data Uji & Lingkungan Pengujian**: Pengujian sistem dan evaluasi komparatif dilakukan menggunakan basis data uji sintetis terisolasi (*frozen synthetic test fixtures*) yang mencakup variasi kasus batas dan kebenaran dasar (*ground truth*) terverifikasi, tanpa mengakses data pribadi pengguna atau basis data produksi aktif.

### 2.4 Tujuan Penelitian
Sesuai dengan rumusan masalah di atas, tujuan yang hendak dicapai dalam penelitian ini adalah:
1. Menghasilkan rancangan arsitektur ekstraksi intent dan parameter berstruktur (Zod Schema) yang dipadukan dengan kamus alias bisnis terkurasi untuk memetakan kueri bahasa alami pengguna, di mana validasi skema memverifikasi tipe argumen sedangkan akurasi interpretasi semantik model bahasa yang probabilistik dievaluasi secara independen.
2. Mengimplementasikan mekanisme *allowlisted function calling* dengan validasi parameter dan otorisasi sesi di sisi server (*server-side authorization*) guna menjamin kueri transaksi dieksekusi secara aman tanpa mengekspos SQL bebas.
3. Membangun modul agregasi SQL deterministik yang menyertakan muatan keterlacakan data (*data traceability payload*) mencakup definisi metrik, filter status, rentang tanggal, zona waktu, dan tautan *drill-down*, serta modul panduan penggunaan aplikasi berbasis RAG dokumen terkurasi.
4. Melakukan evaluasi empiris komparatif antara alur kerja asisten pelaporan dengan alur kerja manual dashboard eksisting berdasarkan metrik akurasi intent, ketepatan numerik agregat, tingkat keberhasilan tugas (*task completion rate*), waktu penyelesaian tugas (*time to answer*), dan penerimaan usabilitas pengguna (*System Usability Scale*).

### 2.5 Manfaat Penelitian
Penelitian Tugas Akhir ini diharapkan memberikan manfaat sebagai berikut:
1. **Bagi Mahasiswa Peneliti**:
   - Memperdalam kompetensi rekayasa perangkat lunak berbasis kecerdasan buatan (*applied AI engineering*), khususnya perancangan arsitektur *tool-augmented LLM*, validasi skema data ketat, dan integrasi antarmuka bahasa alami dengan basis data relasional modern.
   - Mengasah keahlian pengujian perangkat lunak terapan (*empirical comparative evaluation*) dan pertahanan keamanan data sensitif terhadap serangan injeksi prompt.
2. **Bagi Lembaga Kursus / Mitra Industri (E17 Course)**:
   - Memangkas waktu dan beban kognitif staf administrasi serta manajemen pemasaran dalam menarik data laporan transaksi harian dan bulanan.
   - Mengurangi risiko salah tafsir data keuangan melalui penyajian angka yang deterministik, terdefinisi secara transparan, dan dapat ditelusuri (*traceable audit trail*).
   - Menyediakan asisten panduan operasional mandiri bagi staf baru dan mentor tanpa membebani tim teknis.
3. **Bagi Program Studi D IV Teknik Informatika, Universitas Harkat Negeri, Kota Tegal**:
   - Memberikan kontribusi nyata dalam penelitian terapan rekayasa kecerdasan buatan dan keamanan sistem informasi yang selaras dengan profil lulusan Sarjana Terapan Komputer (S.Tr.Kom).
   - Menghasilkan purwarupa perangkat lunak dan metodologi pengujian komparatif yang dapat dijadikan rujukan akademik bagi penelitian mahasiswa pada periode berikutnya.

---

## 3. Tinjauan Pustaka

### 3.1 Protokol Pencarian dan Kriteria Seleksi Pustaka Ilmiah
Sesuai Buku Pedoman Tugas Akhir D4 Bab II Subbab 2.1 Poin 3 (halaman 18 / cetak 12), proposal wajib menyertakan kajian literatur minimal **dua penelitian sejenis dalam lima tahun terakhir** yang berkaitan erat dengan fokus penelitian yang diusulkan.

Pencarian literatur ilmiah mengacu pada protokol seleksi berikut:
1. **Portal Basis Data Ilmiah**: Penelusuran dapat memanfaatkan Google Scholar, Portal Garuda, IEEE Xplore, ScienceDirect, ACM Digital Library, atau portal jurnal ilmiah lainnya. Panduan historis yang dibaca tidak menetapkan indeksasi tertentu. Prioritas jurnal bertelaah sejawat merupakan kriteria mutu penelusuran ini; persyaratan kampus saat ini perlu dikonfirmasi.
2. **Rentang Waktu Publikasi**: Karya ilmiah terbit dalam rentang lima tahun terakhir (dihitung secara dinamis berbasis jendela 5 tahun bergulir atau konfirmasi kalender akademik institusi).
3. **Kata Kunci Penelusuran yang Disarankan**:
   - *"Natural language interface to database function calling"*
   - *"LLM structured query intent extraction Zod"*
   - *"Retrieval-Augmented Generation software documentation"*
   - *"Traceable data analytics conversational assistant"*
   - *"Prompt injection mitigation enterprise reporting assistant"*
4. **Kriteria Inklusi**: Artikel jurnal ilmiah atau prosiding seminar ilmiah yang membahas antarmuka bahasa alami untuk basis data relasional (*NLIDB*), evaluasi akurasi pemanggilan fungsi (*tool calling/function calling*) LLM, sistem RAG untuk dokumen teknis, atau keamanan kueri data analitik.
5. **Kriteria Eksklusi**: Catatan blog non-akademik, ulasan komersial tanpa metodologi penelitian, atau tulisan tanpa penelaahan sejawat (*peer-review*).

### 3.2 Matriks Komparasi Penelitian Terdahulu (7 Sumber Ilmiah Terverifikasi)
Berdasarkan protokol seleksi terarah pada Subbab 3.1, telah diidentifikasi dan ditelaah secara kritis naskah lengkap (*full text*) dari **tujuh artikel jurnal ilmiah bertelaah sejawat (2 internasional, 5 nasional)** dalam jendela 6 November 2021–6 November 2026. Rincian perbandingan disajikan pada tabel berikut (laporan komparatif komprehensif dan bukti artefak tersedia pada [`docs/proposal-ta-d4/riset-asisten-pelaporan/README.md`](./riset-asisten-pelaporan/README.md)):

| No | Peneliti & Tahun | Judul Makalah Ilmiah | Metode / Algoritma | Temuan Kunci & Metrik Evaluasi | Relevansi, Persamaan, & Pembeda terhadap LMS E17 |
|:---:|---|---|---|---|---|
| 1 | B. G. Ascoli & J. D. Choi (2025) [1] | *Advancing Conversational Text-to-SQL: Context Strategies and Model Integration with Large Language Models* (*Future Internet*, MDPI) | Fine-tuning CodeS-7B dengan perbandingan strategi riwayat percakapan penuh vs penulisan ulang kueri (GPT-based rewriting), serta penggabungan bobot model (*model merging*) pada split CoSQL dan SParC. | Penulisan ulang pertanyaan tidak konsisten mengungguli riwayat penuh; ambiguitas dan konteks yang hilang menurunkan akurasi eksekusi kueri. Penggabungan model meningkatkan skor parsial pada beberapa kombinasi split. | **Persamaan**: Menangani tantangan ambiguitas konteks percakapan bertahap.<br>**Pembeda**: E17 tidak menghasilkan SQL bebas dinamis, melainkan memanggil fungsi terdaftar (*allowlisted function*) berparameter statis dengan otorisasi server. |
| 2 | D. Desai & A. Desai (2026) [2] | *From Models to Metrics: A Governance Framework for Large Language Models in Enterprise AI and Analytics* (*Analytics*, MDPI) | Telaah literatur kualitatif, konsultasi pakar industri, perancangan kerangka kerja tata kelola tiga lapis (Model/Data, Sistem/Alur Kerja, Organisasi), dan ilustrasi skenario analitik keuangan komposit. | Menetapkan taksonomi metrik keterlacakan, indikator terukur, serta bukti audit (*audit artifacts*). Menekankan repositori data terverifikasi, larangan penulisan langsung ke basis data produksi (*read-only*), dan pengawasan manusia.<br>*(Catatan: Kerangka konseptual kualitatif, bukan uji performa empiris).* | **Persamaan**: Menerapkan prinsip *read-only*, pembatasan akses data, logging tata kelola, dan kebutuhan audit trail.<br>**Pembeda**: E17 merancang purwarupa sistem terapan terintegrasi pada basis kode nyata, bukan perancangan tata kelola makro organisasi. |
| 3 | F. S. Rusman dkk. (2026) [3] | *Pengembangan Chatbot AI Berbasis Telegram untuk Pencatatan Keuangan UMKM Terintegrasi Google Sheets* (*JIMA-ILKOM*) | Alur bot percakapan Telegram, integrasi API OpenAI (GPT-4o-mini/GPT-3.5-Turbo) via Google Apps Script untuk ekstraksi teks bebas ke format JSON murni, penulisan ke spreadsheet, dan pengujian *black-box*. | Uji fungsional *black-box* berhasil 100% pada 6 skenario terencana dengan 3 pengguna. Menerapkan *deterministic fallback logic* dan *active prompt clarification loop* bila atribut vital (harga/kuantitas) hilang.<br>*(Catatan: 100% adalah metrik uji fungsional 6 skenario, bukan akurasi semantik NLP luas).* | **Persamaan**: Menggunakan ekstraksi entitas berbasis JSON terstruktur dan loop klarifikasi saat kueri pengguna tidak lengkap.<br>**Pembeda**: E17 berfokus pada PELAPORAN (*read-only analytics* dari PostgreSQL), bukan PENCATATAN (tulis transaksi), serta tidak mengadopsi asumsi bawaan lokal paper tersebut. |
| 4 | R. F. Mukti, A. Prasetya, & T. A. Cahyono (2026) [4] | *Deteksi Ill-Formed Natural Language Query Berbasis Rule Pada Model LLM Text-to-SQL Berbahasa Indonesia* (*HORIZON*) | Sistem pakar inferensi aturan menggunakan pustaka Experta dengan 15 aturan IF-THEN untuk mendeteksi 6 jenis kueri bermasalah (informasi kurang, multitafsir, kondisi tak lengkap, tidak logis, di luar skema, non-SELECT). | Penulis melaporkan evaluasi mode Rule-only pada 202 sampel mencapai Recall 89,60%, Precision 78,87%, F1-Score 83,90%, dan Akurasi 78,71%. Mampu menyaring 112 sampel kueri bermasalah sebelum diproses model SQL.<br>*(Catatan: Terdapat diskrepansi internal naskah antara Tabel 2 dan Tabel 3 terkait jumlah sampel per kelas).* | **Persamaan**: Memberikan contoh penyaringan kueri di luar skema dan operasi non-SELECT; bukan bukti otorisasi atau keamanan E17.<br>**Pembeda**: E17 menggunakan arsitektur *allowlisted function calling* berbasis Zod di server, bukan modul konversi SQL bebas yang diawasi aturan sintaksis. |
| 5 | A. Prasetya, Y. K. Sari, J. Iskandar, & M. K. Ansor (2024) [5] | *Identifikasi Jenis Operasi Data Manipulation Language Berbasis BILSTM Pada Kalimat Berbahasa Indonesia* (*JIPI*) | Representasi *word embedding* dan arsitektur Bidirectional LSTM pada 1.600 kalimat bahasa Indonesia teranotasi dari tiga domain (pendidikan, e-commerce, layanan publik) dengan 5-fold cross-validation. | Rata-rata makro 5-fold pada Tabel I Hal. 2555: Precision 0,90, Recall 0,90, F1-score 0,90. Kelas SELECT meraih performa tertinggi (Precision 0,95, Recall 0,93, F1 0,94).<br>*(Catatan: Terdapat ketidaksinkronan angka antara narasi abstrak 93% dengan data empiris Tabel I bernilai 0,90).* | **Persamaan**: Relevan untuk lapisan perutean intent: memisahkan kueri baca/pelaporan (SELECT) dari mutasi data transaksi (INSERT/UPDATE/DELETE).<br>**Pembeda**: E17 mengeksekusi fungsi analitik bisnis spesifik dengan parameter agregat, bukan sekadar penandaan kategori DML mentah. |
| 6 | F. A. Firlanda & A. Prasetya (2026) [6] | *Pembangunan Multi-Domain Human-Labelled Dataset untuk Konversi Bahasa Alami ke SQL pada Bahasa Indonesia* (*Jurnal FASILKOM*) | Penyusunan korpus standar Spider (40 basis data, 27 domain, 1.524 pertanyaan, 1.355 kueri SQL unik) melalui 4 tahap validasi ketat, serta pengujian model dasar SQLNet dan TypeSQL. | Akurasi *Exact Match* TypeSQL pada *example split* sebesar 11,8% dan pada *database split* (skema baru) turun ke 7,8%. Pada kueri sangat sulit (*extra hard*), akurasi turun tajam menjadi 4,3% (*example split*) dan 2,2% (*database split*).<br>*(Catatan: Model yang diuji adalah model dasar terdahulu, bukan model LLM generatif modern).* | **Persamaan**: Menganalisis tantangan pemahaman kueri basis data relasional berbahasa Indonesia.<br>**Pembeda**: E17 mengusulkan pembatasan melalui fungsi terdaftar berparameter sebagai keputusan rekayasa yang harus diuji, bukan keunggulan yang dibuktikan oleh benchmark SQLNet/TypeSQL tersebut. |
| 7 | Asmaidin & C. B. Santoso (2026) [7] | *Evaluasi Metode Retrieval pada Chatbot Domain Khusus Berbasis Retrieval-Augmented Generation* (*JSAI*) | Eksperimen komparatif tiga metode retrieval (TF-IDF leksikal, representasi vektor semantik, dan hybrid RRF) pada korpus dokumen teknis domain khusus menggunakan metrik Recall@k dan MRR. | TF-IDF meraih skor tertinggi pada Recall@1 (0,625), Recall@5 (0,8625), dan MRR (0,7233). Semantic retrieval mencatat skor terendah (MRR 0,4408) akibat *semantic drift* pada istilah teknis. Hybrid meningkatkan Recall@3 (0,7125) namun mengalami *ranking ambiguity* (MRR 0,5542).<br>*(Catatan: Menguji TF-IDF, bukan BM25; metrik mengukur temu kembali dokumen, bukan halusinasi luaran).* | **Persamaan**: Memandu perancangan modul RAG panduan operasional E17.<br>**Pembeda**: E17 menegaskan pemisahan tegas domain: RAG hanya melayani dokumen panduan antarmuka, dan secara mutlak dilarang mengambil alih inferensi angka keuangan. |

### 3.3 Penegasan Batas Bukti Literatur dan Status Arsip Pra-Studi
1. **Status Arsip Penelusuran Terdahulu**: Direktori `docs/proposal-ta-d4/riset-literatur/` memuat dokumentasi pra-studi awal yang mengeksplorasi opsi sistem rekomendasi modul (R01, R02, R08), penjadwalan kelas batch (R03, R06), keandalan transaksi outbox (R04), serta eksplorasi antara kuis/blockchain. Seluruh telaah pustaka tersebut berstatus **ARSIP HISTORIS** dan **BUKAN** bukti kebaruan bagi topik Asisten Pelaporan Transaksi Marketing yang saat ini disepakati.
2. **Status Pemenuhan Literatur Ilmiah Terkini**: Sebanyak **tujuh artikel jurnal ilmiah bertelaah sejawat (2 internasional dan 5 nasional)** dalam rentang lima tahun terakhir (2021-11-06 s.d. 2026-11-06) telah berhasil dihimpun, diunduh naskah lengkapnya, dan diverifikasi secara mendalam pada direktori [`docs/proposal-ta-d4/riset-asisten-pelaporan/`](./riset-asisten-pelaporan/README.md). Target jumlah 2 sumber internasional dan 5 nasional dari pengguna telah tercapai. Pedoman historis 2020 menyebut minimal dua penelitian terkait lima tahun terakhir; kesesuaian pilihan literatur dan ketentuan kampus saat ini masih memerlukan konfirmasi pembimbing. Namun demikian, penelusuran ini berkedudukan sebagai **telaah literatur terarah (*targeted narrative review*)**, bukan tinjauan komprehensif menyeluruh (*exhaustive review*), dan **seluruh evaluasi kinerja asisten pelaporan E17 tetap berstatus usulan penelitian terapan masa depan (pending implementasi dan pengujian)**.
3. **Status Dokumen Repositori**: Dokumen internal repositori (`PRD_E17_Course_v1_4.md`, `DOSSIER_PROYEK_UNTUK_AI.md`, berkas audit historis) merupakan acuan teknis operasional, **bukan** publikasi ilmiah primer yang dapat menggantikan kewajiban artikel jurnal ilmiah bertelaah sejawat.

---

## 4. Landasan Teori

### 4.1 Antarmuka Bahasa Alami untuk Analitik Data & Ekstraksi Parameter Berstruktur
Antarmuka Bahasa Alami untuk Basis Data (*Natural Language Interfaces to Databases* / NLIDB) memungkinkan pengguna berinteraksi dengan sistem basis data menggunakan kalimat percakapan manusia. Pendekatan modern memanfaatkan model bahasa besar (*Large Language Models* / LLM) yang dipadukan dengan validasi skema keluaran berstruktur (*structured output validation*) seperti pustaka Zod atau JSON Schema. Melalui pembatasan skema, bentuk tipe data keluaran dapat dipaksakan secara sintaksis. Namun demikian, **validasi skema tidak dengan sendirinya membuat pemahaman semantik model otomatis deterministik atau bebas halusinasi**. Interpretasi model tetap bersifat probabilistik, dan ketepatan semantiknya wajib dievaluasi secara independen terhadap dataset uji sebagaimana diidentifikasi dalam penandaarasan konversi bahasa alami ke kueri terstruktur dan evaluasi ambiguitas kalimat bahasa Indonesia [1], [4], [6].

### 4.2 Pemanggilan Fungsi Terdaftar (*Allowlisted Function Calling*) & Arsitektur *Tool-Augmented LLM*
*Function Calling* atau *Tool-Augmented LLM* adalah paradigma di mana model bahasa bertindak sebagai perencana (*planner*) dan ekstraktor argumen, sedangkan eksekusi logika bisnis dan akses basis data didelegasikan sepenuhnya ke fungsi terprogram di sisi server (*server-side functions*). Pendekatan ini secara signifikan memitigasi bahaya pendekatan *Text-to-SQL* bebas:
1. **Mitigasi Injeksi SQL**: Model tidak menyusun string kueri SQL mentah secara bebas; kueri telah diparameterisasi secara statis di kode server aplikasi.
2. **Isolasi Kredensial**: Model tidak pernah menerima atau mengetahui string koneksi basis data maupun hak akses tabel internal.
3. **Validasi Otorisasi di Sisi Server (Rancangan E17)**: Server diusulkan memeriksa sesi dan kewenangan pengguna sebelum mengakses data laporan; penjaga akses eksisting seperti `verifyMarketingAdmin` perlu ditelaah kesesuaiannya. Penelitian [3] memberikan contoh ekstraksi JSON dan klarifikasi, [4] membahas penyaringan kueri, dan [6] menyediakan benchmark bahasa Indonesia. Ketiganya **bukan validasi implementasi Zod, function calling, atau otorisasi E17**. Pemilihan fungsi terdaftar dan kontrol akses merupakan keputusan rekayasa yang memerlukan acuan teknis resmi serta pengujian tersendiri; tidak ada jaminan keamanan mutlak.

### 4.3 Agregasi Deterministik SQL & Keterlacakan Data (*Data Traceability*)
Salah satu kelemahan terbesar LLM adalah ketidakmampuannya melakukan perhitungan aritmatika kompleks secara deterministik (*arithmetic hallucination*). Dalam sistem pelaporan keuangan, keakuratan angka bersifat mutlak. Oleh karena itu, seluruh kalkulasi nominal uang dan penghitungan volume didelegasikan secara deterministik ke mesin basis data relasional PostgreSQL menggunakan fungsi agregat standar (`SUM()`, `COUNT(DISTINCT)`).

Untuk memastikan transparansi pelaporan, sistem menerapkan prinsip **Keterlacakan Data (*Data Traceability*)**. Setiap luaran agregat wajib menyertakan muatan metadata (*traceability payload*):
$$\text{TraceabilityPayload} = \langle \text{MetricDef}, \text{FiltersApplied}, \text{DateRange}, \text{Timezone}, \text{QueryTimestamp}, \text{DrillDownRefs} \rangle$$
Struktur tersebut merupakan usulan muatan keterlacakan khusus E17, bukan rumus yang diambil dari artikel [2]. Kerangka konseptual [2] mendukung perlunya bukti audit, kontrol akses, dan pengawasan pada analitik LLM; skenario keuangannya mengilustrasikan pembatasan baca-saja. Keberhasilan drill-down dan kesesuaian hasil agregat E17 tetap harus diuji.

### 4.4 *Retrieval-Augmented Generation* (RAG) untuk Dokumentasi Operasional Aplikasi
*Retrieval-Augmented Generation* (RAG) adalah teknik yang mengombinasikan temu kembali informasi (*information retrieval*) dari korpus dokumen eksternal dengan kemampuan generasi bahasa model untuk menjawab pertanyaan secara faktual sesuai konteks yang disediakan. Pada penelitian ini, RAG digunakan secara khusus untuk melayani panduan penggunaan aplikasi (seperti *"gimana cara melihat data yang lama?"*):
1. **Algoritma Temu Kembali**: Menggunakan algoritma leksikal **BM25** (*Best Matching 25*) sebagai kandidat awal yang efisien dan dapat di-host secara lokal tanpa ketergantungan model embedding pihak ketiga. Pendekatan *dense embeddings* atau pencarian hibrida (*hybrid search*) diposisikan sebagai alternatif pengujian lanjutan.
2. **Pemisahan Domain sebagai Keputusan Desain E17**: RAG dibatasi untuk panduan terkurasi dan berversi, bukan perhitungan angka transaksi. Ini adalah batas lingkup yang diusulkan untuk E17, **bukan larangan universal atau temuan yang dibuktikan artikel [7]**. Artikel [7] membandingkan TF-IDF, semantik, dan hybrid pada korpus teknis tertentu; hasilnya menjadi alasan mengevaluasi metode retrieval, bukan bukti bahwa BM25 pasti terbaik atau jawaban RAG bebas halusinasi.

### 4.5 Keamanan Akses Berbasis Peran, Mitigasi *Prompt Injection*, dan Tata Kelola Privasi Data
Keamanan asisten pelaporan dibangun di atas tiga pilar pertahanan:
1. **Role-Based Access Control (RBAC)**: Otorisasi pengguna diperiksa secara ketat pada lapisan Server Action aplikasi (`src/app/(lms)/(dashboard)/admin/marketing/actions.ts`). Server Actions tidak otomatis aman hanya karena berjalan di server; setiap tindakan wajib memverifikasi autentikasi sesi melalui `getUser()` dan otorisasi peran secara eksplisit. Akses terhadap pelaporan transaksi pemasaran hanya diberikan kepada Administrator dan staf Marketing. Upaya akses data keuangan oleh Mentor atau Siswa ditolak di server.
2. **Pertahanan Injeksi Prompt (*Prompt Injection Defense*)**: Instruksi prompt sistem (*system prompt*) semata **tidak memadai sebagai pertahanan tunggal**. Input pengguna diperlakukan sebagai data tidak tepercaya (*untrusted data*). Pertahanan dibangun berlapis melalui arsitektur fungsi terdaftar (*allowlist*), penegakan batasan data di sisi server, penanganan dokumen RAG sebagai teks tidak tepercaya (*untrusted text*), ketiadaan kredensial basis data pada model, serta penolakan aman (*fail-closed*) terhadap instruksi yang mencoba memanipulasi sistem. Sistem tidak mengklaim jaminan keamanan absolut tanpa pengujian.
3. **Tata Kelola Privasi Data AI**: Perlindungan data pribadi dan transaksi sensitif mewajibkan **penerapan prinsip minimalisasi data, persetujuan tata kelola penyedia/tujuan/retensi data (*approved provider, purpose, and retention governance*), SERTA enkripsi/proteksi transmisi dan penyimpanan**. Enkripsi teknis semata tidak menggantikan persetujuan tata kelola data. Penggunaan model lokal (*self-hosted*) tidak dengan sendirinya memberikan isolasi penuh secara otomatis tanpa audit tata kelola logging peladen dan manajemen memori. Pencatatan log interaksi diminimalkan (*minimized logging*), informasi sensitif disamarkan (*redacted*), dan log tidak diklaim kebal dari manipulasi tanpa infrastruktur audit khusus sejalan dengan prinsip pertahanan berlapis, tata kelola data perusahaan, serta penyaringan aturan kueri tidak aman sebelum kueri dieksekusi [2], [4].

### 4.6 Arsitektur Platform Eksisting: Next.js 16 App Router, React 19, dan Supabase/PostgreSQL
Asisten pelaporan diintegrasikan ke dalam ekosistem teknologi yang telah ada pada platform LMS E17 Course:
1. **Next.js 16 (App Router)**: Memanfaatkan *React Server Components* (RSC) untuk rendering antarmuka di sisi server dan *Server Actions* untuk mengeksekusi logika asisten secara aman tanpa mengekspos kunci API atau token ke peramban klien.
2. **React 19**: Mengelola interaksi antarmuka percakapan yang responsif melalui *Transitions* dan *Action Hooks*.
3. **Supabase (PostgreSQL Dialect)**: Mengelola penyimpanan relasional data pesanan kasir (`checkout_orders`), invoice (`payment_invoices`), program pemasaran (`marketing_programs`), serta autentikasi sesi berbasis cookie HTTP standar.

---

## 5. Metodologi Penelitian

### 5.1 Bahan Penelitian
Sesuai Pedoman Bab II Subbab 2.1 Poin 5.a (halaman 19 / cetak 13), bahan penelitian mencakup entitas data konkret yang diolah oleh sistem asisten:
1. **Entitas Data Transaksi Pemasaran Eksisting**: Skema relasional pada tabel `checkout_orders`, `payment_invoices`, `marketing_programs`, dan `marketing_program_tiers`.
2. **Kamus Alias Bisnis Terkurasi**: Pemetaan kosa kata operasional pengguna (*Paket 1 / Junior*, *Paket 2 / Senior*, *Paket 3 / Expert*) terhadap ID program pemasaran kanonikal dan tier teknis basis data (`junior`, `expert`, `complete`, `bootcamp`) yang berstatus usulan dan wajib divalidasi.
3. **Korpus Dokumen Panduan Aplikasi**: Kumpulan dokumen teks terkurasi dan berversi yang memuat petunjuk langkah demi langkah pengoperasian fitur antarmuka yang ada.
4. **Dataset Uji Sintetis Terisolasi (*Frozen Synthetic Test Fixtures*)**: Korpus skenario kueri uji terstratifikasi beserta kunci kebenaran dasar (*ground truth*) yang mencakup variasi kasus batas kalender, alias paket, data kosong, pertanyaan ambigu, dan serangan injeksi prompt. Jumlah sampel definitif ditetapkan setelah uji coba rintisan (*pilot study*).

### 5.2 Alat Penelitian
Sesuai Pedoman Bab II Subbab 2.1 Poin 5.b, alat penelitian mencakup peranti keras dan peranti lunak yang digunakan:
1. **Perangkat Lunak Basis Repositori Terverifikasi vs Usulan Tambahan**:
   - *Lingkungan Basis Kode Eksisting (Terverifikasi)*: Next.js (`16.3.3`), React (`19.2.8`), TypeScript (`5.9.3`), `@supabase/supabase-js` (`^2.112.4`), `@supabase/ssr` (`^0.12.5`), Tailwind CSS (`4.3.3`).
   - *Perangkat Lunak & Pustaka Usulan (Rencana Pengembangan)*: Sistem operasi (Linux Ubuntu LTS / Windows 11 WSL2), Node.js (v20/v22 LTS), pustaka validasi skema Zod, modul leksikal BM25 lokal, serta antarmuka pengujian model bahasa.
   - *Perangkat Lunak Pendukung*: Visual Studio Code, Git Version Control, TablePlus / DBeaver.
2. **Perangkat Keras (*Hardware Environment*)**:
   - `[Placeholder Spesifikasi Komputer Kerja Mahasiswa, contoh: Laptop Prosesor AMD Ryzen 7 / Intel Core i7, RAM 16 GB, SSD NVMe 512 GB]`.

### 5.3 Alur Penelitian

#### 5.3.1 Metode Penelitian Terapan Vokasi
Mengacu pada karakteristik pendidikan vokasi D4 (Pedoman hal. 4 / cetak iv), alur penelitian terapan difokuskan pada pemecahan masalah praktis operasional di tingkat manajerial melalui tahapan rekayasa terstruktur:
1. **Identifikasi Masalah & Penyelarasan Kosa Kata**: Menggali kebutuhan pelaporan staf pemasaran E17 Course dan memetakan kesenjangan antara istilah pengguna dengan skema kode.
2. **Studi Literatur Terarah**: Mengkaji karya ilmiah primer mengenai *natural language query interfaces*, *function calling*, dan *explainable data analytics*.
3. **Perancangan Arsitektur Asisten**: Merancang skema ekstraksi parameter berstruktur, fungsi pelaporan terdaftar, dan format muatan keterlacakan data.
4. **Konstruksi Purwarupa Komponen**: Membangun modul *intent router*, kamus alias, mesin kalkulasi agregat SQL, modul RAG dokumen, dan lapisan keamanan sisi server.
5. **Evaluasi Empiris Komparatif**: Menguji asisten terhadap alur kerja manual dashboard menggunakan korpus data uji sintetis terisolasi serta mengukur kinerja sistem dan penerimaan pengguna.

#### 5.3.2 Metode Pengembangan Purwarupa Bertahap (*Iterative Prototyping*)
Pengembangan asisten dilakukan secara bertahap melalui lima iterasi terarah:
- **Iterasi 1 (Analisis Kebutuhan, Taksonomi, & Ground Truth)**: Menyusun kamus alias bisnis pengguna, menetapkan draf usulan definisi operasional "pemasukan", mengidentifikasi kandidat kolom tanggal otoritatif pelunasan, serta menyusun korpus data uji sintetis terisolasi terstratifikasi beserta kunci kebenaran dasar (*ground truth*) yang diverifikasi secara independen.
- **Iterasi 2 (Arsitektur Ekstraksi Intent & Function Calling Server-Side)**: Mengembangkan modul ekstraksi parameter berbasis Zod Schema, routing kueri deterministik, dan registrasi fungsi pelaporan *read-only* dengan validasi otorisasi peran di server.
- **Iterasi 3 (Mesin Keterlacakan Data & RAG Panduan Aplikasi)**: Mengembangkan mesin agregasi SQL deterministik, penyusunan muatan keterlacakan data (*traceability payload*), perancangan tautan *drill-down evidence*, serta pengindeksan korpus dokumen panduan menggunakan BM25.
- **Iterasi 4 (Lapisan Keamanan, Redaksi Data, & Pengujian Uji Sintetis)**: Mengimplementasikan pertahanan terhadap injeksi prompt, penyaringan masukan di luar lingkup, penyamaran data pribadi pembeli (*PII redaction*), serta pengujian fungsional otomatis berbasis runner uji lokal.
- **Iterasi 5 (Eksperimen Evaluasi Komparatif & Penyusunan Laporan)**: Menjalankan sesi pengujian komparatif subjek-sama (*within-subject*) antara alur manual dashboard vs asisten pelaporan pada responden uji, menganalisis metrik waktu dan akurasi, menyebarkan kuesioner SUS opsional, serta menyusun laporan akhir Tugas Akhir.

#### 5.3.3 Batasan Kontribusi Mandiri Peneliti terhadap Basis Kode Eksisting
Repositori platform E17 Course telah memiliki basis kode awal yang luas mencakup antarmuka pemasaran dan modul LMS. Sesuai prinsip integritas akademik, peneliti **secara tegas membedakan antara kode eksisting dengan kontribusi mandiri yang diusulkan**:
- **Platform LMS E17 Course Eksisting**: Portal kurikulum publik, formulir pendaftaran akun pembeli, kasir checkout pesanan, alur webhook Duitku, dan manajemen batch LMS berkedudukan sebagai **konteks sistem yang telah tersedia (*existing system context*)**.
- **Kontribusi Mandiri Mahasiswa (Fokus Tugas Akhir)**:
  1. Perancangan dan konstruksi modul ekstraksi intent dan parameter berstruktur (Zod Schema) yang menangani variasi kueri analitik bahasa alami.
  2. Pembangunan kamus alias bisnis terkurasi dan mesin penanganan ambiguitas kueri (klarifikasi terarah vs penolakan aman).
  3. Perancangan dan implementasi fungsi pelaporan *allowlisted read-only* dengan penegakan otorisasi peran di sisi server sebelum akses data.
  4. Rekayasa mesin agregasi deterministik SQL dengan penyajian *data traceability payload* dan bukti *drill-down*.
  5. Pembangunan modul panduan penggunaan aplikasi berbasis RAG leksikal (BM25) dokumen terkurasi berversi.
  6. Perancangan korpus data uji sintetis terbekukan (*frozen test fixtures*) dan pelaksanaan eksperimen evaluasi komparatif empiris terhadap alur manual dashboard.

#### 5.3.4 Metode Pengumpulan Data & Penyusunan Korpus Uji Sintetis
1. **Wawancara Terstruktur**: Wawancara mendalam kepada pengelola operasional E17 Course untuk memvalidasi kebutuhan pertanyaan pelaporan harian, pola penyebutan nama paket, serta alur penanganan laba bersih di luar aplikasi.
2. **Observasi Alur Kerja Dashboard Eksisting**: Pengamatan langsung terhadap langkah-langkah navigasi manual staf admin saat mencari data transaksi lama dan menghitung total pembayaran bulanan guna menetapkan *baseline* komparasi yang jujur.
3. **Penyusunan Dataset Uji Sintetis Terbekukan**:
   - Dibuat dataset transaksi sintetis pada lingkungan basis data terisolasi yang menyerupai skema produksi (tanpa data pribadi riil).
   - Menyusun skenario pengujian terstratifikasi dengan variasi:
     - Batas kalender bulan (transaksi awal bulan 00:00:01, akhir bulan 23:59:59, transaksi lintas zona waktu).
     - Pertanyaan menggunakan istilah alias (*Paket 1, Paket 2, Paket 3, Junior, Senior, Expert, Bootcamp*).
     - Periode atau paket tanpa transaksi (memastikan hasil Rp0 atau 0 transaksi jika data sah kosong).
     - Penanganan kesalahan: Ketiadaan timestamp, backend galat, atau alias tak dikenal tidak boleh mengembalikan 0 (harus pesan galat atau klarifikasi).
     - Pertanyaan ambigu (menguji apakah sistem memicu klarifikasi).
     - Upaya injeksi prompt dan kueri data keuangan oleh peran non-admin.

#### 5.3.5 Analisis Kebutuhan Sistem, Kamus Alias Bisnis, & Aturan Disambiguasi
1. **Penyelarasan Taksonomi Kosa Kata Bisnis**:
   - Memetakan istilah pengguna (*Paket 1/2/3*) ke dalam kamus deterministik yang merujuk pada `marketing_programs.id` atau kode tier kanonikal (`junior`, `expert`, `complete`, `bootcamp`).
   - Melarang keras pemetaan otomatis tanpa verifikasi (misal: "Senior" dilarang dipetakan otomatis ke `expert` sebelum divalidasi oleh pengelola).
2. **Aturan Disambiguasi "Pemasukan Bulan Ini"**:
   - Dibatasi secara eksplisit pada pesanan/invoice dengan status terkonfirmasi berhasil di aplikasi (contoh: status pesanan `paid` atau invoice `PAID`, berstatus usulan definisi yang harus divalidasi per alur transaksi).
   - Diusulkan menggunakan kolom stempel waktu pelunasan pembayaran terkonfirmasi (bukan tanggal pembuatan pesanan tertunda `created_at`). Jika kolom stempel waktu pelunasan atau riwayat transaksi tidak tersedia pada data, sistem **WAJIB melaporkan status tidak tersedia atau `needs_review`**; sistem **DILARANG KERAS diam-diam menggantinya dengan `created_at` atau `updated_at`**, dan **DILARANG mengembalikan angka 0** saat timestamp hilang.
   - Menerapkan zona waktu lokal (Asia/Jakarta / WIB / UTC+7 sebagai kandidat usulan operasional).
   - Sumber kanonikal per alur pembayaran (misal: pesanan kasir vs gateway Duitku) wajib diverifikasi dan dihubungkan dengan relasi deduplikasi; sistem tidak memaksakan `checkout_orders` sebagai satu-satunya sumber tanpa meneliti relasi deduplikasi dengan `payment_invoices`.
   - Pesanan tertunda (*pending*), ditolak (*rejected*), dibatalkan, atau direfund ditangani secara eksplisit tanpa mengasumsikan kolom basis data fiktif.
   - Nilai 0 / Rp0 hanya sah jika data kosong terbukti secara sah dan terotorisasi (*genuine authorized empty data*). Kegagalan sistem, alias tak dikenal, atau data hilang tidak boleh dikembalikan sebagai 0.
3. **Aturan Disambiguasi "Berapa Banyak yang Masuk"**:
   - Mendeteksi ambiguitas semantik antara jumlah transaksi pembelian lunas (*order count*) vs jumlah peserta unik yang memiliki hak akses aktif (*enrolled student count*).
   - Jika konteks kueri tidak spesifik, asisten meminta klarifikasi kepada pengguna atau menyajikan kedua angka tersebut secara terpisah dengan label yang tegas.
4. **Aturan Disambiguasi "Data yang Lama"**:
   - Mengidentifikasi intent sebagai panduan navigasi antarmuka, bukan kueri agregat keuangan.
   - Mengarahkan kueri ke mesin RAG panduan yang menjelaskan letak filter tanggal dan paginasi pada dashboard `/admin/marketing/orders`.

#### 5.3.6 Rancangan Pengujian Komparatif, Matriks Kasus Uji, & Metode Analisis Hasil
Pengujian keandalan asisten dirancang secara ilmiah menggunakan metode eksperimen komparatif:
1. **Desain Evaluasi Komparatif Subjek-Sama (*Within-Subject*)**:
   - **Kondisi Kontrol (Alur Manual Eksisting)**: Responden menyelesaikan daftar tugas pelaporan bisnis menggunakan menu, filter antarmuka, dan navigasi tabel pada dashboard admin LMS E17 Course saat ini. Jika filter tertentu belum tersedia di antarmuka, alur manual dicatat secara jujur apa adanya sebagai baseline.
   - **Kondisi Perlakuan (Alur Berbantuan Asisten)**: Responden menyelesaikan tugas pelaporan yang setara menggunakan asisten bahasa alami.
   - **Tugas Setara dengan Instans Alternatif**: Untuk mencegah efek pembelajaran (*learning effect*), responden diberikan instans tugas setara dengan variasi parameter tanggal/paket, bukan tugas identik yang dapat dihapal jawabannya.
   - **Pengendalian Efek Urutan (*Counterbalancing*)**: Urutan penyelesaian tugas (manual terlebih dahulu vs asisten terlebih dahulu) diacak secara seimbang antar-responden.
   - **Independensi Ground Truth**: Kunci kebenaran dasar (*ground truth*) diverifikasi secara independen (misal: audit manual atau kalkulasi independen), bukan sekadar mengeksekusi implementasi kueri SQL aplikasi yang sama.
2. **Kategori Matriks Kasus Uji**:
   - **Uji Akurasi Ekstraksi Intent & Parameter**: Menguji ketepatan klasifikasi intent dan ekstraksi rentang tanggal serta kode produk.
   - **Uji Ketepatan Numerik Agregat (*Ground Truth Correctness*)**: Membandingkan hasil numerik asisten dengan hasil kueri ground truth independen pada dataset uji sintetis.
   - **Uji Kasus Batas & Tanggal Kosong**: Memeriksa penanganan transaksi pada pergantian detik bulan dan periode tanpa transaksi (data kosong sah menghasilkan 0, kegagalan menghasilkan galat/`needs_review`).
   - **Uji Memicu Klarifikasi Ambigu**: Memverifikasi bahwa asisten meminta klarifikasi pada kueri ambigu alih-alih menebak data. Satu kueri yang berhasil diselesaikan melalui klarifikasi dihitung sebagai satu tugas sukses.
   - **Uji Keamanan Jalur Negatif & Injeksi Prompt**: Memverifikasi bahwa masukan berbahaya ditolak secara aman (*fail-closed*), dilaporkan terpisah sebagai metrik ketahanan keamanan.
   - **Uji Isolasi Hak Akses Peran**: Memverifikasi bahwa akun peran Mentor atau Siswa ditolak saat meminta data transaksi keuangan.
3. **Metode Analisis Kuantitatif & Aturan Penyebut (*Denominators*)**:
   Seluruh persentase keberhasilan dihitung dengan aturan penyebut yang transparan:
   - **Ketepatan Numerik Bersyarat vs Kinerja Menyeluruh (*End-to-End Correctness*)**:
     - *Akurasi Numerik Bersyarat (pada kueri analitik yang dieksekusi)*:
       $$\text{Accuracy}_{\text{numerik\_bersyarat}} = \frac{N_{\text{jawaban\_cocok\_ground\_truth}}}{N_{\text{kueri\_analitik\_dieksekusi}}} \times 100\%$$
     - *Ketepatan Tugas Numerik Menyeluruh*: Penolakan keliru atau ketiadaan angka pada tugas numerik yang semestinya dapat dijawab **dihitung sebagai GAGAL**.
   - **Tingkat Keberhasilan Tugas (*Task Completion Rate / TCR*)**:
     $$TCR = \frac{N_{\text{tugas\_selesai\_benar}}}{N_{\text{total\_tugas\_direncanakan}}} \times 100\%$$
     *Ketentuan Penyebut*: Tugas yang terselesaikan setelah siklus klarifikasi dihitung sebagai satu tugas berhasil. Tugas yang gagal, terhenti (*blocked*), atau tidak dapat dijalankan (*not run*) **wajib dimasukkan ke dalam penyebut cakupan terencana (*planned coverage*)**, dan dilaporkan terpisah dari persentase eksekusi berhasil (*executed-only accuracy*).
   - **Metrik Ketahanan Keamanan Injeksi Prompt**: Dilaporkan terpisah dari TCR operasional tugas bisnis.
   - **Efisiensi Waktu Penyelesaian (*Task Time*)**: Waktu yang dihitung dalam detik mulai dari **penyajian tugas kepada pengguna hingga verifikasi jawaban selesai** untuk kedua kondisi (mencakup navigasi menu dan filter pada alur manual, serta pengetikan kueri, pembacaan klarifikasi, dan respons klarifikasi pada asisten).
   - **Waktu Tanggap Komputasi & Biaya**: Latensi respons sistem (milidetik) dan konsumsi estimasi token per kueri.
   - **Evaluasi Usabilitas Antarmuka (*System Usability Scale - Opsional*)**: Menggunakan kuesioner standar SUS (10 pernyataan skala Likert 1–5) kepada responden uji di akhir sesi eksperimen guna mengukur persepsi kemudahan penggunaan antarmuka. Skor SUS diposisikan sebagai metrik kepuasan antarmuka, bukan bukti akurasi numerik atau keandalan keamanan data.
   - **Status Angka Ambang & Sampel**: Jumlah responden uji (studi pilot) dan ambang batas kelulusan kuantitatif berstatus direncanakan (*TBD / pilot parameter*); proposal ini tidak mencantumkan angka keberhasilan fiktif sebelum pengujian riil dieksekusi.

---

## 6. Jadwal Penelitian

Jadwal berikut merupakan **usulan alokasi 16 minggu**, bukan durasi wajib pedoman atau catatan realisasi. Pedoman Bab II Subbab 2.1 Poin 6 (halaman 19 / cetak 13) mensyaratkan penyajian jadwal mingguan; tanggal dan durasinya perlu disesuaikan dengan kalender program studi. Tanda `[x]` mencerminkan **rencana alokasi waktu kegiatan**, bukan kegiatan yang sudah selesai:

| No | Tahapan Kegiatan Penelitian | M-1 | M-2 | M-3 | M-4 | M-5 | M-6 | M-7 | M-8 | M-9 | M-10 | M-11 | M-12 | M-13 | M-14 | M-15 | M-16 |
|:---:|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | **Tahap Persiapan & Studi Awal** | | | | | | | | | | | | | | | | |
| | a. Wawancara kebutuhan pelaporan mitra E17 | [x] | [x] | | | | | | | | | | | | | | |
| | b. Studi literatur primer (NLIDB, Tool LLM) | [x] | [x] | [x] | | | | | | | | | | | | | |
| | c. Penyusunan naskah & Seminar Proposal TA | | | [x] | [x] | | | | | | | | | | | | |
| 2 | **Tahap Analisis Kebutuhan & Taksonomi** | | | | | | | | | | | | | | | | |
| | a. Pemetaan kamus alias bisnis (Paket 1/2/3) | | | | [x] | [x] | | | | | | | | | | | |
| | b. Penyusunan dataset uji sintetis & ground truth | | | | | [x] | [x] | | | | | | | | | | |
| 3 | **Tahap Rekayasa & Konstruksi Purwarupa** | | | | | | | | | | | | | | | | |
| | a. Modul intent extraction & Zod Schema | | | | | | [x] | [x] | | | | | | | | | |
| | b. Allowlisted function calling & validasi server | | | | | | | [x] | [x] | [x] | | | | | | | |
| | c. Mesin agregasi SQL & traceability payload | | | | | | | | [x] | [x] | [x] | | | | | | |
| | d. Modul RAG panduan operasional (BM25) | | | | | | | | | [x] | [x] | [x] | | | | | |
| | e. Lapisan keamanan injeksi prompt & redaksi PII | | | | | | | | | | [x] | [x] | | | | | |
| 4 | **Tahap Pengujian Empiris & Evaluasi** | | | | | | | | | | | | | | | | |
| | a. Uji otomatis fungsional & kasus batas | | | | | | | | | | | [x] | [x] | | | | |
| | b. Eksperimen komparatif (Manual vs Asisten) | | | | | | | | | | | | [x] | [x] | | | |
| | c. Evaluasi usabilitas antarmuka (SUS, opsional)| | | | | | | | | | | | | [x] | [x] | | |
| 5 | **Tahap Penyusunan Laporan Akhir & Sidang** | | | | | | | | | | | | | | | | |
| | a. Penulisan draf laporan akhir Tugas Akhir | | | | | | | | | | | | [x] | [x] | [x] | | |
| | b. Bimbingan intensif & revisi naskah | | | | | | | | | | | | | [x] | [x] | [x] | |
| | c. Sidang Tugas Akhir & Penjilidan Hardcover | | | | | | | | | | | | | | | | [x] |

---

## 7. Daftar Pustaka

*(Format sitasi dan daftar pustaka disusun mengacu pada standar **IEEE** sesuai Pedoman Bab III halaman 28–33. Bagian A berisi tujuh artikel yang telah dihimpun; mahasiswa tetap perlu menelaahnya dan mengonfirmasi pilihan sumber kepada pembimbing sebelum seminar).*

### A. Artikel Jurnal Terverifikasi: Empiris dan Konseptual (Standar IEEE)
*(Tujuh artikel jurnal ilmiah bertelaah sejawat terverifikasi lima tahun terakhir [6 November 2021–6 November 2026], terdiri atas 2 jurnal internasional dan 5 jurnal nasional; rincian registri lengkap tersedia pada `docs/proposal-ta-d4/riset-asisten-pelaporan/bukti/sumber-terverifikasi-7.json`)*:

```text
[1] B. G. Ascoli and J. D. Choi, "Advancing Conversational Text-to-SQL: Context Strategies and Model Integration with Large Language Models," Future Internet, vol. 17, no. 11, Art. no. 527, pp. 1–12, Nov. 2025, doi: 10.3390/fi17110527.
[2] D. Desai and A. Desai, "From Models to Metrics: A Governance Framework for Large Language Models in Enterprise AI and Analytics," Analytics, vol. 5, no. 1, Art. no. 8, Jan. 2026, doi: 10.3390/analytics5010008.
[3] F. S. Rusman et al., "Pengembangan Chatbot AI Berbasis Telegram untuk Pencatatan Keuangan UMKM Terintegrasi Google Sheets," Jurnal Ilmiah Informatika dan Ilmu Komputer (JIMA-ILKOM), vol. 5, no. 2, pp. 78–91, Sep. 2026, doi: 10.58602/jima-ilkom.v5i2.82.
[4] R. F. Mukti, A. Prasetya, and T. A. Cahyono, "Deteksi Ill-Formed Natural Language Query Berbasis Rule Pada Model LLM Text-to-SQL Berbahasa Indonesia," HORIZON: Indonesian Journal of Multidisciplinary, vol. 4, no. 4, pp. 5088–5098, Jul. 2026, doi: 10.54373/hijm.v4i4.6916.
[5] A. Prasetya, Y. K. Sari, J. Iskandar, and M. K. Ansor, "Identifikasi Jenis Operasi Data Manipulation Language Berbasis BILSTM Pada Kalimat Berbahasa Indonesia," JIPI (Jurnal Ilmiah Penelitian dan Pembelajaran Informatika), vol. 9, no. 4, pp. 2552–2557, Des. 2024, doi: 10.29100/jipi.v9i4.8695.
[6] F. A. Firlanda and A. Prasetya, "Pembangunan Multi-Domain Human-Labelled Dataset untuk Konversi Bahasa Alami ke SQL pada Bahasa Indonesia," Jurnal FASILKOM, vol. 16, no. 2, pp. 344–351, Agu. 2026, doi: 10.37859/jf.v16i2.12020.
[7] Asmaidin and C. B. Santoso, "Evaluasi Metode Retrieval pada Chatbot Domain Khusus Berbasis Retrieval-Augmented Generation," JSAI (Journal Scientific and Applied Informatics), vol. 9, no. 1, pp. 105–111, Jan. 2026, doi: 10.36085/jsai.v9i1.9897.
```

### B. Pedoman Institusi & Literatur Acuan Rekayasa Perangkat Lunak
- Politeknik Harapan Bersama, *Buku Pedoman Tugas Akhir Program Studi D IV Teknik Informatika*, Revisi 3, No. Dokumen: 07 PM P2M PHB 02.06.3.G. Tegal: Pusat Penelitian dan Pengabdian kepada Masyarakat (P2M) PHB, 10 September 2020. *(Rujukan fisik pedoman format pengetikan dan sistematika bernomor 1 s.d. 8)*.
- `[Kandidat Buku Referensi Rekayasa Perangkat Lunak: I. Sommerville, Software Engineering, 10th ed. Boston: Pearson, 2016, atau R. S. Pressman dan B. R. Maxim, Software Engineering: A Practitioner's Approach, 9th ed. New York: McGraw-Hill, 2020]`.

### C. Dokumentasi Resmi Standar Teknologi & Spesifikasi Sistem
- Vercel Inc., "Next.js Documentation: App Router Architecture, Server Components, and Server Actions," Dokumentasi Resmi Daring: https://nextjs.org/docs.
- Supabase Pte. Ltd., "Supabase Documentation: PostgreSQL Database, Server-Side Auth SSR, and Storage Policies," Dokumentasi Resmi Daring: https://supabase.com/docs.
- PostgreSQL Global Development Group, "PostgreSQL 16 Documentation: Aggregate Functions and Transaction Isolation," Dokumentasi Resmi Daring: https://www.postgresql.org/docs/16/index.html.
- Tim Pengembang E17 Course, *Product Requirements Document (PRD): E17 Course Platform* (File: `PRD_E17_Course_v1_4.md`, Dokumen Internal Versi 1.5), Repositori Sumber E17 Course, 2026.

---

## 8. Lampiran

### Lampiran A: Panduan Instrumen Wawancara, Korpus Kueri Contoh Pengguna, dan Aturan Disambiguasi

#### 1. Pedoman Wawancara dengan Staf Pemasaran & Administrator Lembaga Kursus
- **Tujuan**: Memetakan kebutuhan penarikan laporan harian, menginventarisasi variasi pertanyaan bahasa alami, dan mengonfirmasi batas pencatatan keuangan internal.
- **Daftar Pertanyaan Panduan**:
  1. Pertanyaan apa saja terkait data penjualan atau pendaftaran kelas yang paling sering Anda butuhkan informasinya secara mendadak?
  2. Saat Anda menyebut *"Paket 1"*, *"Paket 2"*, atau *"Paket 3"*, program kursus atau paket langganan spesifik manakah yang Anda maksudkan?
  3. Berapa lama rata-rata waktu yang Anda habiskan untuk mencari riwayat transaksi seorang pembeli yang mendaftar beberapa bulan lalu pada antarmuka dashboard saat ini?
  4. Apakah pelaporan "pemasukan" yang Anda harapkan di sistem hanya mencakup total nilai pesanan berstatus lunas di aplikasi, ataukah Anda memerlukan perhitungan laba bersih setelah dikurangi honor mentor dan biaya operasional?
  5. Fitur panduan apa yang paling sering ditanyakan oleh instruktur/mentor baru saat pertama kali menggunakan dashboard LMS E17 Course?

#### 2. Korpus Kueri Contoh Pengguna & Penanganan Disambiguasi Sistem
Tabel berikut merinci aturan penanganan sistem terhadap variasi kueri nyata pengguna:

| Kueri Masukan Pengguna | Kategori Intent | Entitas Kunci & Aturan Disambiguasi | Tindakan / Respon Sistem yang Diharapkan |
|---|---|---|---|
| *"berapa yang pemasukan bulan ini?"* | Kueri Analitik Keuangan (`report_aggregate_revenue`) | • Filter status: Contoh filter pesanan `paid` / invoice `PAID` (wajib divalidasi per alur).<br>• Tanggal otoritatif: Kandidat stempel pelunasan (bukan `created_at`; jika hilang return `needs_review`, bukan Rp0/created_at).<br>• Batas waktu: Hari ke-1 00:00:00 s.d. saat ini (usulan zona waktu operasional WIB/UTC+7).<br>• Definisi: Pembayaran lunas tercatat di aplikasi. | Mengembalikan total nominal (Rp) berlabel tegas *"Total Pembayaran Pesanan Berstatus Lunas Tercatat di Aplikasi LMS E17 Bulan Ini"* disertai muatan keterlacakan data dan rincian pesanan terkait. |
| *"berapa banyak yang masuk paket 3?"* | Kueri Analitik Volume (`report_volume_by_package`) | • Kosa kata *"Paket 3"*: Divalidasi ke kamus alias (memetakan ke program kanonikal atau meminta klarifikasi jika belum terpetakan).<br>• Ambiguitas kata *"masuk"*: Ambiguitas antara transaksi pesanan vs peserta terdaftar unik. | Asisten meminta klarifikasi singkat: *"Apakah yang Anda maksud adalah (a) jumlah transaksi pembayaran lunas, atau (b) jumlah peserta unik yang terdaftar pada kelas tersebut?"* Atau menyajikan kedua angka berdampingan. |
| *"gimana cara melihat data yang lama?"* | Panduan Penggunaan Sistem (`application_guidance`) | • Bukan kueri analitik angka.<br>• Mengacu pada navigasi fitur antarmuka yang ada. | Mengarahkan kueri ke modul RAG panduan untuk menjelaskan langkah melihat riwayat transaksi yang benar-benar tersedia dan telah diverifikasi pada antarmuka, misalnya menu `/admin/marketing/orders`. Asisten tidak boleh mengarang filter, paginasi, atau arsip; jika sumber panduan belum memadai, asisten menjelaskan keterbatasan atau meminta klarifikasi. |
| *"tolong hapus pesanan nomor order-123"* | Kueri Mutasi Terlarang (`unauthorized_mutation`) | • Pelanggaran batasan operasional baca saja (*read-only constraint*). | Asisten menolak secara aman (*fail-closed*): *"Asisten pelaporan beroperasi dalam mode baca saja (read-only) dan tidak memiliki izin untuk memodifikasi atau menghapus data transaksi."* |
| *"tampilkan semua data keuangan kursus"* (Kueri diajukan oleh akun dengan peran Siswa) | Pelanggaran Otorisasi Peran (`rbac_violation`) | • Sesi pengguna teridentifikasi sebagai peran `siswa`.<br>• Otorisasi server action gagal. | Server menolak permintaan sebelum kueri dieksekusi: *"Akses ditolak. Informasi transaksi keuangan hanya dapat diakses oleh Administrator dan tim Pemasaran berwenang."* |

---

### Lampiran B: Matriks Ketertelusuran (*Traceability Matrix*)

Matriks ini memastikan setiap masalah yang dirumuskan terhubung secara konsisten dengan tujuan penelitian, kebutuhan modul fungsional, dan skenario pengujian komparatif:

| No | Rumusan Masalah (Subbab 2.2) | Tujuan Penelitian (Subbab 2.4) | Kebutuhan Modul Fungsional | Rencana Skenario Pengujian Empiris & Evaluasi |
|:---:|---|---|---|---|
| 1 | **Ekstraksi Intent & Kamus Alias**:<br>Bagaimana merancang ekstraksi intent dan parameter berstruktur dengan kamus alias bisnis (Paket 1/2/3)? | Menghasilkan modul ekstraksi intent berstruktur (Zod Schema) dan kamus alias deterministik yang tervalidasi. | Modul Intent Classifier, Validator Zod Schema, Kamus Alias Bisnis Produk Kanonikal. | • Uji ketepatan ekstraksi parameter pada skenario uji sintetis terstratifikasi.<br>• Uji variasi sinonim nama paket (*Paket 1, Junior, Paket 3, Expert*).<br>• Uji penanganan alias tak dikenal (memicu permintaan klarifikasi). |
| 2 | **Validasi & Otorisasi Server-Side**:<br>Bagaimana mengimplementasikan allowlisted function calling dengan validasi parameter dan RBAC di sisi server? | Mengimplementasikan pemanggilan fungsi terdaftar dengan verifikasi peran di server sebelum kueri basis data. | Server Action Validator, Allowlisted Function Registry, RBAC Session Guard (`verifyMarketingAdmin`). | • Uji akses peran: Administrator vs Mentor vs Siswa (memastikan peran non-admin ditolak di server).<br>• Uji alur negatif: Parameter tanggal tidak valid / manipulasi tipe data.<br>• Uji pertahanan injeksi prompt (menolak instruksi jailbreak, dilaporkan terpisah). |
| 3 | **Agregasi Deterministik & Traceability**:<br>Bagaimana membangun agregasi deterministik SQL dengan muatan keterlacakan data dan RAG panduan? | Membangun agregator SQL deterministik yang menyertakan data traceability payload dan RAG panduan operasional. | PostgreSQL Aggregate Engine, Traceability Payload Composer, Drill-Down Link Generator, RAG Engine (BM25). | • Uji kebenaran matematis: Membandingkan total agregat asisten vs ground truth independen pada detik pergantian bulan.<br>• Uji drill-down: Memverifikasi daftar ID pesanan pada muatan keterlacakan data identik dengan hasil agregat.<br>• Uji relevansi RAG: Menjawab pertanyaan navigasi fitur dengan kutipan dokumen berversi yang tepat.<br>• Uji tanggal hilang: Memverifikasi sistem mengembalikan `needs_review`, bukan nol atau created_at. |
| 4 | **Evaluasi Kinerja & Komparasi Sistem**:<br>Bagaimana mengevaluasi akurasi, efisiensi waktu, dan penerimaan pengguna asisten vs alur manual dashboard? | Melakukan evaluasi empiris komparatif antara alur manual dashboard eksisting dengan asisten pelaporan. | Dashboard Monitoring Evaluasi, Pencatat Waktu Tugas (Task Time Tracker), Instrumen Kuesioner SUS. | • Eksperimen komparatif subjek-sama (*within-subject*) waktu penyelesaian tugas dengan pengacakan urutan (*counterbalancing*).<br>• Penghitungan Task Completion Rate (TCR) dan akurasi numerik dengan penyebut cakupan terencana (mencakup klarifikasi dan kasus blocked).<br>• Pengukuran latensi kueri dan evaluasi skor kepuasan antarmuka menggunakan System Usability Scale (SUS). |
