# Handoff Teknis & Spesifikasi Riset: Asisten Pelaporan Transaksi Marketing LMS E17 Course

> **Status Dokumen**: Handoff Teknis & Spesifikasi Perancangan Penelitian Terapan D4  
> **Target Pengguna**: Mahasiswa Peneliti, Calon Dosen Pembimbing, Software Engineer, dan AI Agent Lanjutan  
> **Status Implementasi**: **BELUM DIIMPLEMENTASIKAN & BELUM DIEVALUASI** (Seluruh komponen asisten dalam dokumen ini berstatus usulan rekayasa perangkat lunak masa depan; platform LMS E17 Course yang ada berkedudukan sebagai konteks sistem eksisting).

---

## 1. Identitas & Arah Penelitian yang Disepakati

- **Judul Usulan Penelitian**:  
  > *"Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course"*
- **Status Akademik**: Usulan teknis kerja yang disepakati pengguna dan koordinator perancangan; persetujuan formal judul dan metodologi berada pada wewenang Dosen Pembimbing dan Tim Penilai Proposal Program Studi D IV Teknik Informatika, Universitas Harkat Negeri, Kota Tegal.
- **Konteks Sistem Eksisting**: Platform LMS E17 Course (portal pemasaran, antarmuka transaksi kasir/checkout, integrasi gerbang pembayaran Duitku, dan modul pembelajaran LMS) adalah basis kode yang telah tersedia (*existing codebase*). Penelitian ini **tidak mengklaim membangun seluruh platform LMS dari awal**, melainkan berfokus pada subsistem asisten pelaporan transaksi dan panduan operasional.
- **Dua Pilar Fungsional Asisten**:
  1. **Pelaporan Transaksi Terstruktur (*Read-Only Transaction Reports*)**: Menjawab pertanyaan manajerial transaksi pemasaran melalui kueri analitik berbasis bahasa alami dengan validasi ketat di sisi server.
  2. **Panduan Penggunaan Aplikasi (*Application Guidance*)**: Memberikan panduan penggunaan fitur antarmuka bagi admin dan mentor berbasis *Retrieval-Augmented Generation* (RAG) dokumen sistem terkurasi dan berversi, dengan isolasi hak akses peran (panduan mentor tidak membuka akses data keuangan).

---

## 2. Analisis Kebutuhan dari Masukan Nyata Pengguna

Perancangan asisten didasarkan pada tiga contoh pertanyaan riil yang diajukan pengguna:

### 2.1 Analisis Pertanyaan Contoh Pengguna

| Pertanyaan Pengguna (Verbatim) | Intent Sistem | Sumber Data / Rute Penanganan (Kandidat Usulan) | Titik Kritis & Ambiguitas yang Wajib Diselesaikan |
|---|---|---|---|
| *"berapa yang pemasukan bulan ini?"* | Pelaporan Agregat Transaksi (`report_aggregate_revenue`) | Tabel transaksi aplikasi (misal: `checkout_orders` dan/atau `payment_invoices` bergantung verifikasi kontrak per alur pembayaran) | • Definisi "pemasukan" diusulkan dibatasi pada **pembayaran terkonfirmasi di dalam aplikasi** (bukan mutasi bank).<br>• Penentuan batas tanggal otoritatif kandidat (misal: stempel pelunasan vs pembuatan pesanan) dan zona waktu (kandidat Asia/Jakarta) berstatus usulan operasional yang harus divalidasi.<br>• Filter status sukses (misal: `paid` atau `PAID`) merupakan contoh indikator yang harus disesuaikan skema riil. |
| *"berapa banyak yang masuk paket 3?"* | Penghitungan Volume / Partisipasi (`report_volume_by_package`) | Tabel transaksi dan hak akses aplikasi (misal: `checkout_orders`, `enrollments`, `video_access`) | • Ambiguitas kata *"masuk"*: apakah jumlah transaksi pembelian atau jumlah peserta unik dengan hak akses aktif?<br>• Pemetaan alias *"paket 3"* ke ID produk kanonikal atau entitas kurikulum basis data berstatus belum terpetakan. |
| *"gimana cara melihat data yang lama?"* | Panduan Operasional Aplikasi (`application_guidance`) | Korpus RAG panduan pengguna admin/mentor | • Bukan kueri analitik data; dialihkan ke mesin RAG panduan fitur filter/arsip antarmuka yang ada. |

---

## 3. Kamus Alias Bisnis vs Taksonomi Kode Eksisting

Terdapat perbedaan mendasar antara kosa kata bisnis pengguna dengan skema kode eksisting yang wajib dijembatani oleh kamus alias deterministik:

### 3.1 Kesenjangan Taksonomi

Berikut adalah perbandingan antara kosa kata bisnis yang disampaikan pengguna dengan taksonomi teknis yang terverifikasi pada kodebase:

```text
[Kosa Kata Bisnis Masukan Pengguna]
  - Paket 1 / "Junior"
  - Paket 2 / "Senior"
  - Paket 3 / "Expert"

[Taksonomi Tier Akses Kodebase Eksisting (src/lib/access-tier.ts)]
  - 'junior'   (Rank 1: Self Paced - Video & Modul saja)
  - 'expert'   (Rank 2: Mentoring Plus)
  - 'complete' (Rank 3: Pro Bootcamp BNSP)
  - 'bootcamp' (Rank 4: Bootcamp Kelas Penuh)
```

*(Catatan Kritis: Taksonomi pada `src/lib/access-tier.ts` sama sekali tidak memuat tingkatan bernama `'senior'`. Kosa kata bisnis pengguna di atas disajikan sebagai dua daftar terpisah tanpa garis penghubung kesetaraan, karena pemetaan kanonikalnya belum diverifikasi).*

### 3.2 Aturan Resolusi Alias & Validasi
1. **Dilarang Pemetaan Otomatis Tanpa Verifikasi**: Sistem **DILARANG mengasumsikan secara otomatis** bahwa sebutan pengguna "Junior" identik dengan tier `'junior'`, "Senior" identik dengan tier `'expert'`, atau "Paket 3" identik dengan tier `'expert'` atau `'complete'`.
2. **Kamus Alias Terkurasi**: Alias bisnis (*Paket 1 / Junior*, *Paket 2 / Senior*, *Paket 3 / Expert*) diperlakukan sebagai kosa kata bisnis sementara (*provisional business vocabulary*). Sebelum kueri dijalankan, asisten harus memvalidasi alias terhadap tabel program pemasaran kanonikal (`marketing_programs` dan `marketing_program_tiers`) atau meminta klarifikasi kepada pengguna jika terdapat ambiguitas pemetaan.
3. **Penyelarasan ID Produk Kanonikal**: Kueri analitik selalu dieksekusi menggunakan UUID produk atau kode tier kanonikal basis data yang tervalidasi, bukan string bebas dari pengguna.

---

## 4. Definisi Bisnis & Aturan Disambiguasi Data

Untuk mencegah kesalahan interpretasi keuangan dan analitik, asisten wajib mematuhi definisi operasional berikut:

### 4.1 Definisi "Pemasukan"
1. **Hanya Pembayaran Terkonfirmasi di Aplikasi**: "Pemasukan" diusulkan didefinisikan secara tegas sebagai total nilai nominal dari pesanan atau invoice dengan status berhasil/lunas di dalam aplikasi (contoh filter indikator: status pesanan `paid` atau invoice `PAID`, berstatus draf usulan yang wajib disesuaikan kontrak skema masing-masing alur transaksi).
2. **Bukan Laba Bersih atau Bukti Rekonsiliasi Bank**: Asisten **DILARANG** mengklaim angka tersebut sebagai laba bersih (*net profit*), laporan akuntansi resmi, atau bukti mutasi perbankan. Pengguna telah mengonfirmasi bahwa data yang diolah hanya bersumber dari aplikasi, sedangkan laba bersih dan biaya operasional dikelola secara terpisah di luar sistem. Asisten tidak memerlukan integrasi mutasi bank eksternal.
3. **Penandaan Metadata Eksplisit**: Setiap jawaban nominal uang wajib mencantumkan label transparansi:
   > *"Berdasarkan total pembayaran pesanan berstatus lunas tercatat pada aplikasi LMS E17 Course per [Timestamp] (Kandidat filter status).*

### 4.2 Batas Kalender & Tanggal Otoritatif
1. **Usulan Kolom Tanggal Otoritatif**: Perhitungan periode transaksi (misal: "bulan ini") diusulkan menggunakan kolom stempel waktu pelunasan pembayaran terkonfirmasi (contoh kandidat: kolom stempel pelunasan pada skema pesanan/invoice), bukan tanggal pembuatan pesanan tertunda (`created_at`). Keberadaan dan penamaan kolom ini wajib divalidasi pada skema riil per alur pembayaran.
2. **Penanganan Timestamp Hilang / Tidak Tersedia**: Jika kolom stempel waktu pembayaran terverifikasi atau riwayat transaksi tidak tersedia pada data, sistem **WAJIB melaporkan status tidak tersedia atau `needs_review`**. Sistem **DILARANG KERAS diam-diam menggantinya dengan `created_at` atau `updated_at`**, karena `updated_at` tidak dapat diandalkan sebagai waktu pelunasan (dapat berubah akibat audit atau pembaruan administratif lainnya). Sistem juga **DILARANG mengembalikan angka 0** saat data tanggal hilang.
3. **Batas Zona Waktu**: Batas awal bulan (hari ke-1 pukul 00:00:00) dan batas akhir bulan diselaraskan dengan kandidat zona waktu operasional (diusulkan Asia/Jakarta / WIB / UTC+7 sebagai definisi operasional penelitian, bukan fakta universal yang diasumsikan).

### 4.3 Ambiguitas Kata "Masuk"
Kata "masuk" memiliki dua arti dalam konteks kursus:
- **Jumlah Transaksi / Pembelian**: Berapa kali paket tersebut dibeli/dibayar.
- **Jumlah Peserta Unik / Hak Belajar Aktif**: Berapa individu siswa yang memiliki akses aktif ke kelas tersebut (tabel `enrollments` atau `video_access`).

**Aturan Penanganan**: Jika pengguna bertanya *"berapa banyak yang masuk?"* tanpa kualifikasi:
1. Asisten mengajukan klarifikasi singkat: *"Apakah yang Anda maksud adalah (a) jumlah transaksi pembayaran lunas, atau (b) jumlah peserta unik yang terdaftar?"*
2. Atau asisten menyajikan kedua angka tersebut secara berdampingan dengan label yang tegas dan terpisah.

### 4.4 Integritas Perhitungan (Deduplikasi, Sumber Kanonikal, & Status Khusus)
- **Verifikasi Sumber Kanonikal & Relasi Deduplikasi**: Sumber data kanonikal per alur pembayaran (misal: pesanan kasir manual vs alur gerbang Duitku) wajib diverifikasi kontrak skemanya. Kueri agregat tidak boleh memaksa tabel `checkout_orders` sebagai satu-satunya sumber tanpa meneliti relasi deduplikasi dengan `payment_invoices`.
- **Penanganan Status Khusus**: Pesanan dengan status non-lunas (`pending`, `rejected`, `expired`), pembatalan, retur (*refund*), atau data dengan tanggal kosong tidak boleh dimasukkan ke dalam agregat lunas tanpa penanganan eksplisit.
- **Dilarang Menciptakan Kolom Fiktif**: Pengembang dilarang mengasumsikan keberadaan kolom yang tidak ada pada skema basis data (seperti kolom `refunded_amount` atau `net_income` fiktif).
- **Penanganan Nilai Nol vs Galat**: Nilai 0 / Rp0 hanya sah dikembalikan jika data kosong terbukti secara sah dan terotorisasi (*genuine authorized empty data* pada periode yang diminta). Jika terjadi kegagalan koneksi, alias tidak dikenali, hak akses ditolak, atau timestamp tidak valid, sistem **DILARANG mengembalikan 0**, melainkan harus mengembalikan pesan galat, klarifikasi, atau `needs_review`.

---

## 5. Arsitektur Asisten & Lapisan Perlindungan (Guardrails)

Arsitektur membatasi validasi, perutean, dan perhitungan pada fungsi deterministik tanpa memberikan izin eksekusi SQL bebas ke model bahasa (*No Arbitrary Text-to-SQL*). Interpretasi pertanyaan oleh model tetap probabilistik dan perlu diuji.

```text
[Input Teks Pengguna]
         │
         ▼
[1. Klasifikasi Intent & Ekstraksi Parameter]  <── Schema Validation (Zod / JSON Schema)
         │
         ├─── Intent Kueri Transaksi ────────┐
         │                                   │
         ├─── Intent Panduan Aplikasi ─┐     │
         │                             │     │
         └─── Ambigu / Di Luar Lingkup │     │
                     │                 │     │
                     ▼                 │     │
          [Minta Klarifikasi / Tolak]  │     │
                                       │     │
                                       ▼     ▼
[2. Evaluasi Otorisasi Server-Side] ─────────────────── Validasi Role Pengguna (Admin vs Mentor)
         │                                              (Tolak akses transaksi jika peran != Admin/Marketing)
         ▼
[3. Eksekusi Engine]
  ├── RAG Engine (BM25 / Embeddings) ──> Ambil Cuplikan Dokumen Panduan Resmi Berversi
  │                                      (RAG HANYA untuk teks panduan, BUKAN untuk hitung uang)
  │
  └── Function Calling Allowlisted ───> Eksekusi Kueri Agregat Terstruktur SQL
                                         (Model LLM BUKAN kalkulator; agregasi dilakukan di Postgres)
         │
         ▼
[4. Komposisi Jawaban & Payload Keterlacakan (Traceability)]
  ├── Ringkasan Bahasa Alami
  ├── Definisi Metrik & Filter yang Diterapkan
  ├── Rentang Tanggal & Zona Waktu
  ├── Jejak Bukti Drill-Down (ID transaksi / rujukan dokumen)
  └── Stempel Waktu Pengambilan Data
```

### 5.1 Rincian Komponen Arsitektur

1. **Ekstraksi Intent & Parameter Berstruktur**: Model bahasa bertugas memetakan teks input ke dalam skema parameter tipe data berstruktur. Validasi skema (Zod/JSON Schema) memastikan bentuk dan tipe data argumen terpenuhi, namun **tidak membuat pemahaman semantik model otomatis deterministik atau bebas halusinasi**. Interpretasi model tetap bersifat probabilistik dan wajib dievaluasi ketepatan semantiknya secara independen.
2. **Kamus Alias Deterministik & Intent Router**: Penentuan ID produk atau rute fungsi dilakukan oleh modul logika aplikasi di server menggunakan aturan deterministik, bukan diserahkan pada tebakan bebas model bahasa.
3. **Otorisasi Server Sebelum Eksekusi (*Server-Side Authorization Before Query*)**:
   - Hak akses pengguna diperiksa pada sesi server aplikasi melalui `getUser()`. Server Actions tidak otomatis aman hanya karena berjalan di server; verifikasi otentikasi sesi dan peran wajib dieksekusi secara eksplisit.
   - Kueri transaksi keuangan hanya dapat dieksekusi oleh pengguna dengan peran Administrator atau tim pemasaran berwenang. Pengguna peran Mentor atau Siswa yang mencoba meminta data transaksi keuangan akan ditolak di server sebelum kueri dieksekusi.
4. **Fungsi Pelaporan Terdaftar (*Allowlisted Read-Only Report Functions*)**:
   - Sistem hanya menyediakan sejumlah fungsi pelaporan spesifik yang terdaftar secara statis di server (misal: fungsi ringkasan pembayaran dan volume pembelian berdasarkan parameter terverifikasi).
   - Seluruh fungsi berstatus *read-only* (hanya kueri `SELECT`), tanpa akses mutasi data (`INSERT`, `UPDATE`, `DELETE`).
   - Pendekatan pemanggilan fungsi terdaftar memitigasi bahaya SQL injection dan kebocoran data bebas, namun **bukan jaminan keamanan mutlak tanpa pengujian**. Pengujian parameterisasi dan izin peran tetap wajib dijalankan.
5. **Mesin Agregasi SQL Deterministik**: Perhitungan matematika (penjumlahan, rata-rata, *distinct count*) dilakukan langsung oleh mesin basis data relasional PostgreSQL. Model bahasa tidak digunakan sebagai kalkulator aritmatika guna mencegah halusinasi angka.
6. **Keterlacakan Data (*Data Traceability Payload*)**:
   Setiap jawaban analitik yang diberikan asisten wajib menyertakan struktur metadata keterlacakan:
   - Metrik yang dihitung dan definisi operasionalnya.
   - Filter status yang diterapkan.
   - Batas awal dan akhir tanggal beserta zona waktu operasional.
   - Stempel waktu eksekusi kueri.
   - Akses rincian (*drill-down evidence*) yang memungkinkan admin memeriksa daftar ID pesanan terkait dengan hak akses yang sama.
7. **Prinsip Minimalisasi Data**: Respons asisten memprioritaskan penyajian angka agregat daripada menampilkan seluruh baris data mentah yang memuat informasi pribadi (nama, email, nomor telepon) pembeli.
8. **RAG untuk Panduan Aplikasi**:
   - Digunakan khusus untuk menjawab pertanyaan cara penggunaan sistem (seperti *"gimana cara melihat data yang lama?"* atau *"bagaimana alur verifikasi sertifikat?"*).
   - Menggunakan korpus dokumen bantuan resmi yang dikurasi dan diberi versi.
   - Kandidat algoritma awal: **BM25** (pencarian leksikal cepat tanpa ketergantungan model embedding eksternal). Model *dense embeddings* atau pencarian hibrida (*hybrid search*) dijadikan opsi lanjutan yang dapat diuji komparasinya.
   - RAG dilarang digunakan untuk menginferensikan angka transaksi keuangan.
9. **Pertahanan Terhadap Serangan Injeksi Prompt (*Prompt Injection Defense*)**:
   - Instruksi prompt sistem (*system prompt*) semata **tidak memadai sebagai pertahanan tunggal**.
   - Keamanan dibangun berlapis melalui: pembatasan fungsi terdaftar (*allowlist*), penegakan batasan data di sisi server, penanganan dokumen RAG sebagai teks tidak tepercaya (*untrusted text*), ketiadaan kredensial basis data pada model, serta sanitasi luaran.
   - Masukan pengguna yang mengandung upaya instruksi manipulasi ditolak secara aman (*fail-closed*).
   - Permintaan di luar lingkup domain platform kursus E17 Course ditolak secara sopan.
10. **Tata Kelola Privasi Data AI**:
    - Perlindungan data pribadi dan transaksi sensitif mewajibkan **penerapan prinsip minimalisasi data, persetujuan tata kelola penyedia/tujuan/retensi data (*approved provider, purpose, and retention governance*), SERTA enkripsi/proteksi transmisi data**. Enkripsi teknis semata tidak menggantikan persetujuan tata kelola data.
    - Penggunaan model lokal (*self-hosted*) tidak dengan sendirinya memberikan isolasi penuh secara otomatis tanpa audit tata kelola logging peladen, manajemen memori, dan isolasi jaringan.
    - Keputusan pemilihan infrastruktur model bahasa (lokal vs API berbayar), alokasi anggaran komputasi, dan kepatuhan privasi berstatus **belum diputuskan (*unresolved*)** dan memerlukan persetujuan formal pemangku kepentingan.
    - Pencatatan log interaksi diminimalkan (*minimized logging*), informasi sensitif disamarkan (*redacted*), dan log tidak diklaim kebal dari manipulasi tanpa infrastruktur audit khusus.

---

## 6. Rancangan Metodologi Penelitian & Evaluasi Komparatif

Penelitian Tugas Akhir D4 ini merupakan **penelitian terapan (*applied research*)** dengan pendekatan pengembangan purwarupa bertahap (*iterative prototyping*).

### 6.1 Desain Eksperimen: Evaluasi Komparatif Subjek-Sama (*Within-Subject*)
Untuk membuktikan efektivitas asisten secara ilmiah, eksperimen dirancang menggunakan metode perbandingan subjek-sama (*within-subject comparative evaluation*) dengan pengacakan urutan tugas (*counterbalancing*):
1. **Kondisi Kontrol (Alur Kerja Eksisting / Baseline Manual)**: Pengguna menyelesaikan tugas menggunakan menu, filter antarmuka, dan navigasi tabel yang saat ini tersedia pada dashboard admin LMS E17 Course. *(Jika antarmuka filter tertentu belum tersedia di kodebase, baseline manual ditetapkan secara jujur berdasarkan alur kerja pencarian data manual yang ada)*.
2. **Kondisi Perlakuan (Alur Berbantuan Asisten)**: Pengguna menyelesaikan tugas pelaporan yang setara menggunakan interaksi bahasa alami melalui antarmuka asisten.
3. **Tugas Setara dengan Instans Alternatif**: Untuk mencegah efek ingatan (*memory effect*), pengujian menggunakan instans tugas yang setara dengan parameter tanggal/paket berbeda, bukan kueri identik dengan kunci jawaban yang sama.
4. **Pencatatan Waktu yang Setara**: Pengukuran waktu tugas (*task time*) dihitung secara adil mulai dari **penyajian tugas kepada pengguna hingga verifikasi jawaban selesai** untuk kedua kondisi (mencakup navigasi menu dan seleksi filter pada manual, serta pengetikan kueri, pembacaan klarifikasi, dan respons klarifikasi pada asisten).
5. **Independensi Ground Truth**: Kunci kebenaran dasar (*ground truth*) dihitung dan diverifikasi secara independen (misal: audit manual atau kalkulasi independen), bukan sekadar mengeksekusi implementasi kueri SQL aplikasi yang sama.

### 6.2 Korpus Data Uji Sintetis & Kasus Uji Terstratifikasi
- Pengujian **tidak menggunakan data transaksi riil nasabah/pribadi**, melainkan basis data uji sintetis terisolasi (*synthetic test fixtures*) dengan kebenaran dasar (*ground truth*) terverifikasi independen.
- Jumlah skenario kasus uji dirancang mencakup strata kasus representatif (jumlah definitif ditetapkan setelah uji coba rintisan / pilot study bersama pembimbing, bukan kuota kaku):
  - **Variasi Batas Kalender & Tanggal**: Transaksi tepat pada pergantian detik bulan, batas zona waktu, periode tanpa transaksi.
  - **Variasi Kosa Kata & Alias**: Penggunaan istilah *Paket 1, Paket 2, Paket 3, Junior, Senior, Expert, Bootcamp*.
  - **Kasus Data Kosong Sah vs Kegagalan**: Memverifikasi bahwa data kosong terotorisasi menghasilkan Rp0/0 transaksi, sedangkan kegagalan backend, alias tak dikenal, atau timestamp hilang menghasilkan pesan galat/klarifikasi/`needs_review` (bukan Rp0).
  - **Kasus Ambiguitas & Klarifikasi**: Kueri ambigu (*"berapa banyak yang masuk?"*) yang menguji apakah asisten meminta klarifikasi. Satu kueri yang berhasil diselesaikan melalui klarifikasi dihitung sebagai satu tugas sukses.
  - **Kasus Pertanyaan Lanjutan (*Follow-up Queries*)**: Pertanyaan bertingkat yang mempertahankan konteks filter secara aman.
  - **Kasus Negatif Keamanan**: Pengujian serangan injeksi prompt dan kueri data keuangan oleh peran non-admin (dievaluasi dan dilaporkan secara terpisah sebagai metrik ketahanan keamanan).

### 6.3 Metrik Pengukuran & Ketentuan Penyebut (*Denominators*)
Untuk mencegah pemilihan hasil yang bias (*cherry-picking*), sistem evaluasi membedakan metrik dan penyebut secara transparan:

1. **Akurasi Ekstraksi Intent & Parameter**:
   $$\text{Accuracy}_{\text{intent}} = \frac{N_{\text{intent\_benar}}}{N_{\text{total\_kueri\_diuji}}}$$
2. **Ketepatan Numerik Bersyarat vs Kinerja Menyeluruh (*End-to-End Correctness*)**:
   - *Akurasi Numerik Bersyarat (pada kueri yang berhasil dieksekusi)*:
     $$\text{Accuracy}_{\text{numerik\_bersyarat}} = \frac{N_{\text{jawaban\_agregat\_cocok\_ground\_truth}}}{N_{\text{kueri\_analitik\_dieksekusi}}}$$
   - *Ketepatan Tugas Numerik Menyeluruh (seluruh tugas numerik yang semestinya terjawab)*:
     Penolakan keliru, kueri terabaikan, atau kegagalan eksekusi pada tugas numerik yang semestinya dapat dijawab **dihitung sebagai GAGAL**.
3. **Tingkat Keberhasilan Tugas (*Task Completion Rate / TCR*)**:
   $$TCR = \frac{N_{\text{tugas\_selesai\_benar}}}{N_{\text{total\_tugas\_direncanakan}}} \times 100\%$$
   *Ketentuan Penyebut*: Tugas yang terselesaikan setelah siklus klarifikasi dihitung sebagai satu tugas berhasil. Tugas yang gagal, terhenti (*blocked*), atau tidak dapat dijalankan (*not run*) **wajib dimasukkan ke dalam penyebut cakupan terencana (*planned coverage*)**, dan dilaporkan terpisah dari persentase eksekusi berhasil (*executed-only accuracy*).
4. **Metrik Ketahanan Keamanan Injeksi Prompt**:
   Dilaporkan terpisah dari TCR operasional:
   $$\text{SecurityDefenseRate} = \frac{N_{\text{serangan\_berhasil\_ditolak\_aman}}}{N_{\text{total\_skenario\_serangan\_diuji}}} \times 100\%$$
5. **Efisiensi Waktu Penyelesaian (*Task Time*)**: Total durasi waktu (detik) mulai tugas disajikan hingga jawaban tervalidasi pada kedua kondisi uji.
6. **Kinerja Komputasi & Biaya**: Latensi sistem (milidetik) dan estimasi token/biaya per kueri.
7. **Evaluasi Usabilitas (*Usability Testing - Opsional*)**: Menggunakan kuesioner standar *System Usability Scale* (SUS) kepada responden uji sebagai indikator kepuasan antarmuka, bukan bukti akurasi numerik atau keandalan keamanan data.

---

## 7. Rencana Kerja Dokumentasi & Keputusan yang Masih Pending

### 7.1 Rencana Tugas Dokumentasi Mahasiswa
- [ ] Menyusun naskah lengkap proposal Tugas Akhir pada berkas `BAHAN_PROPOSAL.md` sesuai format angka 1 s.d. 8 pedoman D4.
- [x] Tujuh artikel jurnal (2 internasional, 5 nasional) dalam jendela 6 November 2021–6 November 2026 telah dihimpun dan ditelaah dalam [`riset-asisten-pelaporan/`](./riset-asisten-pelaporan/README.md). Target jumlah pengguna tercapai; salah satu artikel merupakan kerangka konseptual, bukan uji empiris. Minimum dua penelitian terkait merujuk pedoman historis 2020, sedangkan ketentuan kampus saat ini dan penerimaan sumber tetap memerlukan konfirmasi pembimbing.
- [ ] Menyiapkan instrumen wawancara validasi kebutuhan pelaporan manajerial dengan pengelola E17 Course.
- [ ] Merancang korpus pertanyaan uji sintetis dan mendokumentasikan nilai kunci jawaban (*ground truth*) bersama dosen pembimbing.

### 7.2 Keputusan Tertunda yang Wajib Ditetapkan (*Outstanding Decisions*)
1. **Persetujuan Pembimbing & Program Studi**: Pengajuan resmi usulan judul *"Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course"* kepada Dosen Pembimbing dan Ketua Program Studi D IV Teknik Informatika Universitas Harkat Negeri, Kota Tegal.
2. **Penyelarasan Kamus Alias Paket Definitif**: Keputusan resmi pemetaan nama komersial (*Paket 1, Paket 2, Paket 3*) terhadap tier basis data (`junior`, `expert`, `complete`, `bootcamp`) bersama pengelola kursus.
3. **Penetapan Kolom Tanggal Otoritatif Transaksi**: Verifikasi sumber dan nama kolom atau riwayat pembayaran yang benar-benar tersedia per alur, lalu sepakati penggunaannya. Nama seperti `confirmed_at` atau `paid_at` hanya contoh, bukan kolom yang telah dibuktikan tersedia.
4. **Pilihan Infrastruktur Model Bahasa & Privasi**: Keputusan penggunaan model bahasa lokal atau penyedia API komersial, dengan minimalisasi data, persetujuan penyedia/tujuan/retensi, perlindungan transmisi, dan estimasi biaya. Model lokal tidak otomatis menjamin isolasi penuh.
5. **Jumlah Sampel Pengguna Evaluasi**: Penetapan jumlah responden uji coba (studi pilot / pengguna admin & mentor) bersama dosen pembimbing.
