# Lampiran Bukti Literatur & Audit Kepustakaan Internet

Dokumen ini mencatat artefak digital, status keteraksesan jaringan, integritas kriptografis, dan batas pembuktian ilmiah dari penelusuran literatur riil per **06 November 2026** menggunakan antarmuka Crossref API serta pengambilan publikasi penerbit.

---

## 1. Etika Penelitian, Hak Cipta, dan Batasan Akses

1. **Prinsip Kepatuhan Hak Cipta & Lisensi**:
   - Berkas naskah utuh (*full PDF*) hanya disimpan secara lokal untuk publikasi yang secara tegas memuat lisensi terbuka **Creative Commons Attribution 4.0 International (CC BY 4.0)**, yaitu naskah **R02** (Springer Smart Learning Environments). Berkas teks ekstraksi juga disimpan untuk laman arahan berlisensi CC BY 4.0, yaitu **R07** (iJIM) dan **R08** (IIETA).
   - Sumber dengan status akses terbatas (*HTTP 403 Forbidden*), tautan berkas terputus (*HTTP 404 Not Found*), atau belum diverifikasi naskah utuhnya (**R01, R03, R04, R05, R06**) dikaji secara ketat **hanya berdasarkan metadata resmi dan teks abstrak resmi dari respons Crossref API** (berformat amplop JSON dengan tag XML abstrak) atau laman arahan publik (*landing page*). Tidak ada peretasan gerbang bayar, pengunduhan tidak berizin, atau rekayasa teks.
2. **Integritas Bukti Forensik**:
   - Manifes ringkasan kriptografis SHA-256 (`bukti/sha256sum.txt`) membuktikan bahwa berkas bukti digital yang tersimpan bit-demi-bit identik dengan *snapshot* saat pengunduhan pada 06 November 2026.
   - Ringkasan hash memverifikasi integritas artefak digital lokal, bukan pembuktian atas kebenaran mutlak isi klaim ilmiah penulis makalah bersangkutan.

---

## 2. Registri Bukti Literatur Inti (5 Pustaka Utama)

### 2.1. Sumber R01 — Content-Based Filtering LMS Kursus Lokal (2022)

- **Identitas**: Yefta Christian dan Kelvin (pada metadata Crossref tercatat duplikasi `Kelvin Kelvin`). "RANCANG BANGUN APLIKASI KURSUS ONLINE BERBASIS WEB DENGAN SISTEM REKOMENDASI METODE CONTENT-BASED FILTERING". *Rabit : Jurnal Teknologi dan Sistem Informasi Univrab*, Vol. 7, No. 1, hlm. 23–36, 10 Januari 2022.
- **DOI**: [`10.36341/rabit.v7i1.2181`](https://doi.org/10.36341/rabit.v7i1.2181)
- **Status Akses Penerbit**: HTTP Error 403: Forbidden teramati pada saat resolusi DOI dan pengunduhan naskah (`https://jurnal.univrab.ac.id/index.php/rabit/article/download/2181/1116`). Penyebab teknis spesifik di sisi peladen penerbit tidak diketahui secara pasti.
- **Lisensi**: Unknown (peladen Univrab merespons HTTP 403; lisensi naskah utuh tidak terverifikasi).
- **Tingkat Bukti**: *Metadata & Official Abstract Only* (terverifikasi via Crossref API JSON envelope dengan XML abstract tags).
- **Penemu Lokasi Bukti**: `bukti/crossref-penelusuran-1.json` (kueri: `sistem rekomendasi kursus content based filtering`, indeks 0).
- **Kutipan Verbatim Ringkas (≤20 kata, tervalidasi skrip)**:
  > *"Dataset yang digunakan untuk menjalankan algoritma sistem rekomendasi diambil dari situs Kaggle berjudul “Udemy Course”"* (15 kata)
- **Parafrase Temuan Abstrak**: Penulis merancang aplikasi kursus daring berbasis web dengan sistem rekomendasi metode *Content-based Filtering* dan algoritma *cosine similarity* untuk menentukan kemiripan kursus dengan riwayat kursus yang pernah diakses pengguna. Eksperimen memanfaatkan dataset publik Kaggle berjudul "Udemy Course" dengan 3.682 baris data.
- **Apa yang Didukung**: Menjadi bukti dokumentatif bahwa kombinasi *Content-Based Filtering* dan *cosine similarity* pada sistem kursus daring telah dipublikasikan di jurnal informatika lokal.
- **Batas Pembuktian & Hal yang Tidak Dapat Didukung**:
  1. Abstrak resmi **tidak menyebutkan istilah TF-IDF** (hanya menyebut *Content-based Filtering* dan *cosine similarity*).
  2. Status akreditasi nasional jurnal (misal: Sinta) tidak tercantum pada metadata Crossref sehingga tidak dapat diklaim terakreditasi tanpa verifikasi pangkalan data eksternal.
  3. Abstrak tidak memuat informasi apakah sistem menangani masalah *cold-start* pengguna baru atau tidak.
  4. Angka 3.682 baris data adalah milik dataset publik Kaggle Udemy, bukan data interaksi pengguna LMS E17.

---

### 2.2. Sumber R02 — Rekomendasi Berbasis Prasyarat Konsep & Item Cold-Start (2024)

- **Identitas**: Abdessamad Chanaa dan Nour-eddine El Faddouli. "Prerequisites-based course recommendation: recommending learning objects using concept prerequisites and metadata matching". *Smart Learning Environments* (Springer), Vol. 11, No. 1, Artikel 16, hlm. 1–24, 11 Mei 2024.
- **DOI**: [`10.1186/s40561-024-00301-0`](https://doi.org/10.1186/s40561-024-00301-0)
- **Status Akses Penerbit**: Naskah lengkap PDF berhasil diunduh secara penuh (24 halaman, 2.542.139 bytes).
- **Lisensi**: Open Access, Creative Commons Attribution 4.0 International ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
- **Tingkat Bukti**: *Full PDF Verified* (analisis naskah utuh 24 halaman).
- **Penemu Lokasi Bukti**:
  - Berkas naskah: `bukti/R02-prerequisites-2024.pdf`
  - Bukti visual identitas & lisensi: `bukti/R02-halaman-01.png`
  - Bukti visual hasil metrik: `bukti/R02-halaman-18.png` (Tabel 4)
  - Lokasi korpus: Halaman 14 (4.900 pasang konsep prasyarat domain ilmu komputer, 4.503 MOOCs Class Central)
  - Lokasi algoritma pemetaan: Halaman 12
  - Lokasi pembahasan: Halaman 20
  - Lokasi kesimpulan (inkonsistensi angka): Halaman 22
- **Kutipan Verbatim Ringkas (≤20 kata, tervalidasi skrip)**:
  > *"This solution will enhance recommendations on online learning platforms."* (9 kata)
- **Parafrase Temuan Tabel 4 & Teks Makalah (Bukan Kutipan Sintetis)**:
  - Penulis mengekstraksi pasangan prasyarat konsep menggunakan *Linked Open Data* (LOD), memvalidasinya dengan klasifikasi *machine learning* (*Random Forest*, dilaporkan akurasi 90%), lalu memetakan prasyarat ke 4.503 metadata MOOCs Class Central untuk mengatasi masalah *item cold-start* (modul/kursus baru tanpa riwayat).
  - Pada **Table 4 (hlm. 18)** dan bagian pembahasan **(hlm. 20)**, metode rekomendasi berbasis prasyarat mencatat metrik pemeringkatan **NDCG@10 = 0,8648** (dibandingkan *baseline content-based* 0,615) dan NDCG@5 = 0,8576 (vs baseline 0,751).
- **Catatan Kritis Rekonsiliasi Metrik**:
  1. *Inkonsistensi Angka*: Pada bagian kesimpulan (hlm. 22), tertulis angka **NDCG@10 = 0.8684** (berbeda dari Tabel 4 dan pembahasan yang mencatat 0.8648). Perbedaan ini dicatat sebagai **dugaan salah ketik / inkonsistensi internal naskah yang belum dikonfirmasi oleh penulis**. Tabel 4 dijadikan angka rujukan utama.
  2. *Sifat Metrik NDCG*: Nilai 0,8648 adalah nilai *Normalized Discounted Cumulative Gain* (kualitas perankingan bertingkat dengan diskon posisi), **bukan persentase ketepatan klasifikasi (accuracy)**. Akurasi 90% pada makalah adalah hasil klasifikasi keterhubungan prasyarat oleh model *Random Forest*, bukan akurasi rekomendasi akhir.
  3. *Cakupan Cold-Start*: Makalah memecahkan *item cold-start* (objek belajar baru tanpa log interaksi lampau melalui analisis metadata dan prasyarat konsep), bukan pembuktian sistem asesmen diagnostik *user cold-start*.
- **Apa yang Didukung**: Membuktikan bahwa pemetaan prasyarat konsep secara empiris terbukti meningkatkan skor NDCG dibandingkan *baseline content-based* biasa.
- **Batas Pembuktian untuk E17**:
  1. Metode rekomendasi berbasis prasyarat telah dipublikasikan di jurnal internasional; E17 tidak dapat mengklaim kebaruan algoritma prasyarat murni.
  2. Pelatihan *Random Forest* dan ekstraksi LOD pada makalah bertumpu pada 4.900 konsep dan 4.503 MOOCs bahasa Inggris; kelayakan ketersediaan data sebesar itu pada katalog E17 belum terkonfirmasi.

---

### 2.3. Sumber R03 — Penjadwalan Kursus Algoritma Genetika (2025)

- **Identitas**: Febri Maspiyanti, Jullend Gatc, Sri Rezeki Candra Nursari, dan Amir Murtako. "Course Timetabling using Genetic Algorithm and Fuzzy Cross-Over". *JOIV : International Journal on Informatics Visualization*, Vol. 9, No. 5, hlm. 2133 (halaman akhir tidak dicantumkan pada metadata Crossref; dicatat resmi hlm. 2133 tanpa mereka-reka), 30 September 2025.
- **DOI**: [`10.62527/joiv.9.5.3196`](https://doi.org/10.62527/joiv.9.5.3196)
- **Status Akses Penerbit**: HTTP Error 403: Forbidden teramati pada saat resolusi tautan unduhan dan DOI (`https://joiv.org/index.php/joiv/article/viewFile/3196/1465`). Penyebab spesifik peladen tidak diketahui.
- **Lisensi**: Unknown (peladen JOIV merespons HTTP 403; lisensi naskah utuh tidak terverifikasi).
- **Tingkat Bukti**: *Metadata & Official Abstract Only* (terverifikasi via Crossref API JSON envelope dengan XML abstract tags).
- **Penemu Lokasi Bukti**: `bukti/crossref-penelusuran-1.json` (kueri: `course timetabling constraint programming genetic algorithm`, indeks 1).
- **Kutipan Verbatim Ringkas (≤20 kata, tervalidasi skrip)**:
  > *"In this study, we use data from 31 courses; our experiment achieved convergence at generation 78"* (16 kata)
- **Parafrase Temuan Abstrak**: Penulis menggunakan algoritma genetika hibrida dengan *fuzzy cross-over* untuk menyelesaikan masalah penjadwalan 31 mata kuliah pada dua jurusan (Informatika dan Elektro) di Universitas Pancasila yang berbagi ruang kelas. Eksperimen mencapai konvergensi pada generasi ke-78 dengan nilai fungsi *fitness* nol (meniadakan bentrok jadwal).
- **Apa yang Didukung**: Menyajikan bukti penerapan Algoritma Genetika pada penjadwalan akademik terukur (31 kelas).
- **Batas Pembuktian & Hal yang Tidak Dapat Didukung**:
  1. Abstrak tidak memuat data waktu komputasi (*wall-clock runtime* dalam detik/milidetik).
  2. Abstrak hanya menyajikan kasus 31 kelas yang berbagi ruangan kelas fisik; tidak ada bukti apakah algoritma tersebut dapat menangani penjadwalan dinamis atau sesi mentoring daring dengan ketersediaan slot fleksibel.

---

### 2.4. Sumber R04 — Studi Sistem Pembayaran Terintegrasi (2024)

- **Identitas**: Muhamad Rico Aditya Prayoga dan Suhirman. "Integrated Payment System to Improve Financial Management Using Payment Gateway". *INOVTEK Polbeng - Seri Informatika*, Vol. 9, No. 2, hlm. 727–739, 24 Oktober 2024.
- **DOI**: [`10.35314/yjtjrn52`](https://doi.org/10.35314/yjtjrn52)
- **Status Akses Penerbit**: Laman arahan OJS berhasil diverifikasi (HTTP 200 OK, 38.272 bytes), namun tautan unduhan naskah PDF mengembalikan HTTP Error 404: Not Found (`/download/144/29`).
- **Lisensi**: Unknown (naskah PDF tidak dapat diakses; laman arahan OJS mencantumkan lisensi Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International).
- **Tingkat Bukti**: *Publisher Landing HTML & Abstract Verified* (analisis laman arahan resmi dan abstrak Crossref).
- **Penemu Lokasi Bukti**: `bukti/crossref-penelusuran-2.json` (kueri: `learning management system payment gateway`, indeks 1); `bukti/status-landing.json` (HTTP 200); `bukti/status-unduhan.json` (HTTP 404).
- **Kutipan Verbatim Ringkas (≤20 kata, tervalidasi skrip)**:
  > *"The system integrates a payment gateway that allows real-time validation of transactions and supports various payment methods"* (17 kata)
- **Parafrase Temuan Abstrak**: Penelitian berfokus pada pengembangan sistem pembayaran terintegrasi untuk meningkatkan efisiensi pengelolaan transaksi keuangan. Sistem mengintegrasikan *payment gateway* untuk validasi transaksi waktu nyata dan mendukung metode transfer bank, dompet digital, dan QRIS, menggunakan metodologi *Waterfall*, kerangka kerja Laravel, MySQL, dan Flutter.
- **Apa yang Didukung**: Memverifikasi bahwa integrasi *payment gateway* untuk validasi pembayaran waktu nyata merupakan topik studi rekayasa sistem web yang terbit pada jurnal informatika nasional.
- **Batas Pembuktian & Hal yang Tidak Dapat Didukung**:
  1. Abstrak resmi menyebutkan transfer bank, dompet digital, dan QRIS; istilah *Virtual Account* (VA) tidak disebutkan secara eksplisit pada abstrak.
  2. Abstrak tidak memuat metrik kuantitatif keandalan sistem (misal: tingkat kegagalan idempoten, latensi rekonsiliasi, beban konkurensi).
  3. Ketiadaan rincian metrik pada abstrak tidak membuktikan bahwa makalah utuh tidak memiliki metrik, namun data tersebut belum dapat diverifikasi akibat tautan PDF yang mengalami galat 404.

---

### 2.5. Sumber R08 — Ulasan Sistematis Sistem Rekomendasi MOOCs (2022)

- **Identitas**: Kawtar Najmani, El Habib Benlahmar, Nawal Sael, dan Ahmed Zellou. "A Systematic Literature Review on Recommender Systems for MOOCs". *Ingénierie des systèmes d information* (IIETA), Vol. 27, No. 6, hlm. 895–902, 31 Desember 2022.
- **DOI**: [`10.18280/isi.270605`](https://doi.org/10.18280/isi.270605)
- **Status Akses Penerbit**: Naskah lengkap HTML berhasil diakses dan diekstraksi ke berkas teks (`bukti/R08-landing-teks.txt`, 42.158 bytes).
- **Lisensi**: Open Access, Creative Commons Attribution 4.0 International ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
- **Tingkat Bukti**: *Full Article HTML Verified* (analisis teks lengkap kajian ulasan sistematis).
- **Penemu Lokasi Bukti**: `bukti/crossref-penelusuran-slr.json` (kueri: `e-learning recommender systems systematic literature review`, indeks 5).
- **Kutipan Verbatim Ringkas (≤20 kata, tervalidasi skrip)**:
  > *"We have selected 123 papers from five databases, IEEE Xplore, Springer Link, Science Direct, Google Scholar and ACM Library."* (19 kata)
- **Parafrase Temuan Artikel**: Penulis melakukan tinjauan literatur sistematis terhadap 123 artikel ilmiah (2012–2022) dari 5 basis data akademik utama. Hasil analisis kualitatif dan kuantitatif menunjukkan bahwa domain rekomendasi kursus (*course recommendation*) merupakan ranah yang paling banyak diteliti, dengan pemanfaatan metode *Content-Based Filtering* dan sistem hibrida yang telah sangat umum dipublikasikan.
- **Atribusi Lisensi Penuh**: Dilisensikan di bawah CC BY 4.0 oleh Kawtar Najmani, El Habib Benlahmar, Nawal Sael, dan Ahmed Zellou (IIETA, 2022).
- **Perbedaan Metodologis & Batasan**: R08 merupakan survei komprehensif 123 literatur global. Kajian ini membuktikan bahwa metode CBF telah sangat banyak diteliti di dunia internasional. Namun, hal ini bukan berarti semua inovasi sistem rekomendasi tertutup; kontribusi riset terapan tetap dapat dibangun melalui integrasi konteks bisnis spesifik, kepatuhan hak akses (*entitlement*), dan kejelasan alasan rekomendasi.

---

## 3. Registri Bukti Literatur Kandidat Pelengkap (3 Pustaka Sekunder)

### 3.1. Sumber R05 — LMS Berbasis Next.js & Stripe (2026)
- **Identitas**: Aayush More, Aryan Rokade, Janardan Shinde, dan Riddhesh Khanvilkar. "Scalable Learning Management System with Secure Video Streaming and Payment Gateway.". *International Scientific Journal of Engineering and Management (ISJEM)*, Vol. 05, No. 06, hlm. 1–9, Juni 2026.
- **DOI**: [`10.55041/isjem07933`](https://doi.org/10.55041/isjem07933)
- **Status Akses**: HTTP Error 403: Forbidden teramati pada saat akses peladen DOI; metadata terverifikasi via Crossref (`bukti/crossref-penelusuran-2.json`, indeks 0).
- **Lisensi**: Unknown (peladen ISJEM merespons HTTP 403; lisensi naskah utuh tidak terverifikasi).
- **Kutipan Verbatim Ringkas (≤20 kata, tervalidasi skrip)**:
  > *"The frontend and backend operations are implemented using Next.js, allowing efficient server side rendering"* (14 kata)
- **Batas Bukti**: Menggambarkan tumpukan teknologi modern (Next.js, Clerk, Stripe, MySQL, Mux video). Status indeksasi dan telaah sejawat venue penerbit ini belum dievaluasi secara kritis (*unassessed venue*). Dijadikan referensi pembanding tumpukan teknologi, bukan rujukan mutu ilmiah utama.

### 3.2. Sumber R06 — Penjadwalan Kursus Web Berbasis GA (2024)
- **Identitas**: Dexter Romaguera, Jenie Plender-Nabas, Junrie Matias, dan Lea Austero. "Development of a Web-based Course Timetabling System based on an Enhanced Genetic Algorithm". *Procedia Computer Science* (Elsevier), Vol. 234, hlm. 1714–1721, 2024.
- **DOI**: [`10.1016/j.procs.2024.03.177`](https://doi.org/10.1016/j.procs.2024.03.177)
- **Status Akses**: Laman perantara Elsevier LinkingHub mengembalikan dokumen HTML pengalihan pendek (2.708 bytes; `bukti/status-landing.json`). Naskah utuh belum diakses; penyebab ketiadaan akses langsung tidak dapat dipastikan.
- **Lisensi**: Unknown (akses naskah penuh belum didapatkan).
- **Batas Bukti**: Memvalidasi eksistensi publikasi penjadwalan kuliah berbasis web dengan GA pada seri Elsevier Procedia. Karena teks naskah lengkap belum diakses, temuan numerik tidak diinferensikan.

### 3.3. Sumber R07 — Tinjauan Sistematis Sistem Rekomendasi OER (2022)
- **Identitas**: Rima Sandoussi, Meriem Hnida, Najima Daoudi, dan Rachida Ajhoun. "Systematic Literature Review on Open Educational Resources Recommender Systems". *International Journal of Interactive Mobile Technologies (iJIM)*, Vol. 16, No. 18, hlm. 44–77, 2022.
- **DOI**: [`10.3991/ijim.v16i18.32197`](https://doi.org/10.3991/ijim.v16i18.32197)
- **Status Akses**: Laman arahan OJS iJIM berhasil diverifikasi (`bukti/R07-landing-teks.txt`, 3.258 bytes; `bukti/crossref-penelusuran-slr.json`, indeks 3).
- **Lisensi**: Open Access, Creative Commons Attribution 4.0 International ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) terverifikasi pada laman arahan resmi.
- **Kutipan Verbatim Ringkas (≤20 kata, tervalidasi skrip)**:
  > *"The aim of this paper is to examine the current advances in OER recommenders"* (14 kata)
- **Batas Bukti**: Mendukung tinjauan pustaka mengenai sistem rekomendasi sumber belajar terbuka (OER). Mengidentifikasi perlunya sistem rekomendasi terstruktur bagi perancang materi pelatihan.

---

## 4. Penelusuran Tambahan Skripsi/Tesis & Status Repositori

1. **Penyaringan Tipe Dokumen Crossref**: Penelusuran utama melalui antarmuka Crossref API secara sengaja menerapkan parameter penyaring tipe publikasi `type:journal-article`. Oleh karena itu, kumpulan hasil Crossref didominasi artikel jurnal ilmiah dan prosiding ber-DOI.
2. **Uji Penelusuran Publik Bing RSS (`bukti/penelusuran-tesis-rss.json`)**: Dilakukan uji coba penelusuran publik menggunakan kueri `skripsi sistem rekomendasi kursus content based filtering repository` dan `tesis learning management system rekomendasi jalur belajar prasyarat repository`. Hasil mentah yang diperoleh memuat tautan yang **tidak relevan** (misal: laman unduh aplikasi WhatsApp Web dan panduan umum penulisan tesis di blog komersial/universitas).
3. **Kesimpulan & Batas Pembuktian**: Seluruh hasil penelusuran RSS disaring keluar dan dicatat secara jujur pada log bukti tambahan. Hasil ini **tidak membuktikan bahwa tesis/skripsi sejenis tidak ada di internet**, melainkan menunjukkan bahwa penelusuran repositori institusi perguruan tinggi secara langsung dan komprehensif belum dilakukan dalam studi pendahuluan ini.

---

## 5. Bukti Visual Internet Nyata (R02 Smart Learning Environments)

Bukti visual berikut dirender langsung dari berkas asli naskah R02 berlisensi CC BY 4.0:

| Berkas Gambar | Deskripsi Visual & Isi Bukti | Sumber Asli & Atribusi |
|---|---|---|
| [`bukti/R02-halaman-01.png`](./bukti/R02-halaman-01.png) | Tangkapan Halaman 1: Judul artikel, nama penulis (Chanaa & El Faddouli), metadata penerbit Springer *Smart Learning Environments*, serta pernyataan lisensi resmi **Creative Commons Attribution 4.0 International License**. | Chanaa & El Faddouli (2024), DOI: 10.1186/s40561-024-00301-0. Render dokumen asli pada resolusi 110 DPI tanpa manipulasi grafis. |
| [`bukti/R02-halaman-18.png`](./bukti/R02-halaman-18.png) | Tangkapan Halaman 18: **Table 4 (Performance comparison with the content-based recommendation approach)** yang memuat metrik NDCG@10 = 0.8648 (vs baseline 0.615) dan penjelasan capaian akurasi model klasifikasi Random Forest 90%. | Chanaa & El Faddouli (2024), DOI: 10.1186/s40561-024-00301-0. Render dokumen asli pada resolusi 120 DPI tanpa manipulasi grafis. |

---

## 6. Log Status Jaringan & Pengamatan Forensik HTTP

Audit jaringan per 06 November 2026 mencatat respons peladen sebagai berikut:

| ID / Sumber | URL Sasaran | Kode Respons Teramati | Keterangan Status Jaringan |
|---|---|---|---|
| **R01** | `https://jurnal.univrab.ac.id/index.php/rabit/article/download/2181/1116` | **HTTP 403 Forbidden** | Akses dokumen terhalang peladen penerbit. Kajian bertumpu pada Crossref metadata. |
| **R02** | `https://link.springer.com/content/pdf/10.1186/s40561-024-00301-0.pdf` | **HTTP 200 OK** | Naskah PDF lengkap (2,54 MB) berhasil diunduh via tautan resmi Springer. |
| **R03** | `https://joiv.org/index.php/joiv/article/viewFile/3196/1465` | **HTTP 403 Forbidden** | Akses dokumen terhalang peladen penerbit. Kajian bertumpu pada Crossref metadata. |
| **R04** | `https://jurnal.polbeng.ac.id/index.php/ISI/article/view/144` | **HTTP 200 OK** | Laman arahan OJS berhasil diakses (38.272 bytes). |
| **R04** | `https://jurnal.polbeng.ac.id/index.php/ISI/article/download/144/29` | **HTTP 404 Not Found** | Tautan naskah PDF pada portal OJS jurnal mengalami galat *broken link*. |
| **R05** | `https://doi.org/10.55041/isjem07933` | **HTTP 403 Forbidden** | Akses peladen terhalang; kajian bertumpu pada Crossref metadata. |
| **R06** | `https://linkinghub.elsevier.com/retrieve/pii/S1877050924005362` | **HTTP 200 OK** | Halaman perantara Elsevier (2.708 bytes); naskah utuh belum diakses. |
| **R07** | `https://doi.org/10.3991/ijim.v16i18.32197` | **HTTP 200 OK** | Laman arahan OJS iJIM berhasil diverifikasi (29.552 bytes; teks diekstraksi). |
| **R08** | `https://www.iieta.org/journals/isi/paper/10.18280/isi.270605` | **HTTP 200 OK** | Naskah lengkap HTML berhasil diakses dan diekstraksi (42.158 bytes). |
| Crossref 1 | `https://api.crossref.org/works?...` | **HTTP 429 Too Many Requests** | Terjadi *rate limiting* sementara pada 2 kueri, diselesaikan tuntas pada kueri putaran 2. |

---

## 7. Manifes Kriptografis Berkas Bukti (SHA-256)

Daftar ringkasan SHA-256 resmi dari seluruh berkas dalam subdirektori `bukti/` (sesuai catatan tunggal pada `bukti/sha256sum.txt`):

```text
488256a59bcee8ccf482cb9df2cd43624dfa1ef6ec3436056f6121ad74a6c01f  R02-halaman-01.png
da5069ddb1fb004143ceb2cd57f3ee7a3cd851f7ceb9a80ce156f497b6c5d757  R02-halaman-18.png
229894e42822d34106402e981e7fbaab3076f6d66c59c0e024c81f9837f6dca4  R02-prerequisites-2024.pdf
07361fc3747eb79b69b76eb1c7900ae2ff56cf3832c3a50d2efae8bb283ddf8b  R07-landing-teks.txt
62afc8102ec97279c9a06cacfe34a80350192dd6a783b005e8435db5f00fcef9  R08-landing-teks.txt
4fc62d94fad72d24efbfd11f6905bb27a69c58c5bc0d934a80d258493aa7fa08  crossref-penelusuran-1.json
3508409379ca0a9bda35268e9cda178958dbb0da7caef0d8f32423ea18cc4bb7  crossref-penelusuran-2.json
89d502fbbb761caa3b903290b53c183c6cfad9182272d0d029105e0331f75d54  crossref-penelusuran-slr.json
517cb833b73099fc0d8697193fe4c3d23fe120c81d3ee3eb6c35c94295eb1df6  penelusuran-tesis-rss.json
9cd6d46d1568d95c45a4f1b9953a0b7c0ed8431af489bc4e9ff36ac472340307  status-landing.json
d1f9d7d2c1386f71346811ea4cbcc2fcaaa9ff9c81557741c6d52413e15a921c  status-unduhan.json
8e2a393dc5fb1a884e1b8b8d1a1b1429bfcfd1da42a59a72c3d0b28ec4b95eb8  sumber-terverifikasi.json
```

Verifikasi integritas berkas di terminal pengembang:
```bash
cd docs/proposal-ta-d4/riset-literatur/bukti && sha256sum -c sha256sum.txt
```
