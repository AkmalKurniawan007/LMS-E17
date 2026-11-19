# Telaah Literatur Komparatif: 7 Sumber Ilmiah Terverifikasi untuk Asisten Pelaporan Transaksi Marketing LMS E17

> **Status Dokumen**: Laporan Telaah Literatur Komparatif Terkurasi (*Curated Comparative Literature Report*)  
> **Tanggal Pemutakhiran**: 06 November 2026  
> **Jendela Waktu Evaluasi**: 06 November 2021 s.d. 06 November 2026 (jendela 5 tahun bergulir)  
> **Komposisi Sumber**: Tepat **7 artikel jurnal ilmiah bertelaah sejawat** (**2 Internasional**, **5 Nasional**) — seluruh naskah lengkap (*full text*) telah diperoleh, dibaca, dan diverifikasi.  
> **Status Persyaratan Akademik**: Pedoman historis Politeknik Harapan Bersama (2020) menyebut minimal **dua penelitian terkait dalam lima tahun terakhir**. Target pengguna **2 sumber internasional + 5 nasional** telah tercapai secara jumlah, tetapi kesesuaian sumber serta ketentuan Universitas Harkat Negeri saat ini tetap memerlukan konfirmasi pembimbing. Namun demikian, **evaluasi implementasi asisten tetap berstatus usulan penelitian terapan masa depan (pending implementasi dan pengujian)**, serta telaah literatur ini berstatus terarah (*targeted narrative review*), bukan tinjauan sistematis menyeluruh (*exhaustive systematic review*).

---

## 1. Ringkasan Eksekutif & Orientasi Riset

Penelitian tugas akhir ini mengusulkan:
> **"Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course"**

Dalam perancangan asisten pelaporan transaksi bisnis pada sistem manajemen pembelajaran (LMS), terdapat kebutuhan manajerial untuk menarik ringkasan pembayaran dan volume pendaftaran secara cepat melalui percakapan bahasa alami. Namun, mengizinkan model bahasa besar (*Large Language Model* / LLM) berinteraksi langsung dengan basis data melalui konversi bahasa alami ke kueri SQL bebas (*unrestricted Text-to-SQL*) menimbulkan risiko ketidaksesuaian semantik, ketidakmampuan generalisasi pada skema yang rumit, dan potensi halusinasi perhitungan nominal uang.

Untuk memperkuat dasar ilmiah perancangan sistem, telah dihimpun dan ditelaah secara kritis **7 artikel jurnal ilmiah riil** yang relevan dengan arsitektur asisten pelaporan transaksi E17:
1. **[I01] Ascoli & Choi (2025)**: Evaluasi empiris strategi konteks riwayat percakapan dan integrasi model pada Text-to-SQL percakapan (*Future Internet*).
2. **[I02] Desai & Desai (2026)**: Kerangka kerja tata kelola konseptual LLM analitik perusahaan dengan penegakan *read-only* dan bukti audit (*Analytics*).
3. **[N01] Rusman dkk. (2026)**: Pengembangan chatbot AI pencatatan keuangan UMKM dengan ekstraksi entitas JSON terstruktur dan loop klarifikasi aktif (*JIMA-ILKOM*).
4. **[N02] Mukti, Prasetya, & Cahyono (2026)**: Deteksi aturan (*rule-based*) untuk menyaring kueri bahasa alami bermasalah (*ill-formed NLQ*) pada Text-to-SQL bahasa Indonesia (*HORIZON*).
5. **[N03] Prasetya, Sari, Iskandar, & Ansor (2024)**: Klasifikasi intent operasi DML (SELECT, INSERT, UPDATE, DELETE) bahasa Indonesia menggunakan BiLSTM (*JIPI*).
6. **[N04] Firlanda & Prasetya (2026)**: Pembangunan korpus multi-domain Text-to-SQL bahasa Indonesia standar Spider dan evaluasi kerapuhan model dasar (*Jurnal FASILKOM*).
7. **[N05] Asmaidin & Santoso (2026)**: Evaluasi eksperimental metode retrieval (TF-IDF vs semantik vs hybrid) pada chatbot domain khusus berbasis RAG (*JSAI*).

---

## 2. Matriks Komparasi 7 Literatur Ilmiah Terverifikasi

Tabel berikut menyajikan perbandingan terstruktur antara ketujuh literatur ilmiah dengan rancangan Asisten Pelaporan Transaksi Marketing LMS E17:

| No | Label & Sitasi | Judul Makalah Ilmiah | Kategori & Penerbit | Metode / Algoritma | Temuan Kunci & Metrik Evaluasi | Batasan & Catatan Kritis Independen | Relevansi, Persamaan, & Pembeda terhadap LMS E17 |
|:---:|:---:|---|---|---|---|---|---|
| 1 | **[I01]**<br>Ascoli & Choi (2025) [1] | *Advancing Conversational Text-to-SQL: Context Strategies and Model Integration with Large Language Models* | Jurnal Internasional (*Future Internet*, MDPI, Vol. 17, No. 11, Art. 527) | Fine-tuning CodeS-7B dengan perbandingan strategi riwayat penuh vs penulisan ulang kueri (GPT-based rewriting), serta penggabungan bobot model (*model merging*) pada split CoSQL dan SParC. | Penulisan ulang kueri tidak konsisten mengungguli konteks riwayat penuh; ambiguitas dan konteks yang hilang menurunkan akurasi eksekusi. Penggabungan model meningkatkan skor parsial pada beberapa kombinasi split. | Naskah menguji pembuatan string SQL dinamis pada korpus umum, bukan sistem pelaporan analitik berbasis transaksi finansial. Tidak mengukur waktu penyelesaian tugas pengguna. | **Persamaan**: Menangani tantangan ambiguitas kalimat percakapan bertahap.<br>**Pembeda**: E17 tidak menghasilkan SQL dinamis bebas, melainkan memanggil fungsi terdaftar (*allowlisted function*) berparameter tetap dengan otorisasi server. |
| 2 | **[I02]**<br>Desai & Desai (2026) [2] | *From Models to Metrics: A Governance Framework for Large Language Models in Enterprise AI and Analytics* | Jurnal Internasional (*Analytics*, MDPI, Vol. 5, No. 1, Art. 8) | Telaah literatur kualitatif, konsultasi pakar industri, perancangan kerangka kerja tata kelola tiga lapis (Model/Data, Sistem/Alur Kerja, Organisasi), dan ilustrasi skenario analitik keuangan komposit. | Menetapkan taksonomi metrik keterlacakan, indikator terukur, serta bukti audit (*audit artifacts*). Menekankan repositori data terverifikasi, larangan penulisan langsung ke basis data operasional (*read-only*), dan pengawasan manusia. | **PERINGATAN FAKTUAL**: Naskah ini merupakan kerangka kerja KONSEPTUAL kualitatif, BUKAN uji performa empiris atau pengukuran efisiensi waktu tugas di lapangan. Skenario keuangan adalah ilustrasi komposit. | **Persamaan**: Menerapkan prinsip *read-only*, pembatasan akses data, logging tata kelola, dan kebutuhan audit trail.<br>**Pembeda**: E17 merancang purwarupa sistem terapan terintegrasi pada basis kode nyata, bukan perancangan tata kelola makro organisasi. |
| 3 | **[N01]**<br>Rusman dkk. (2026) [3] | *Pengembangan Chatbot AI Berbasis Telegram untuk Pencatatan Keuangan UMKM Terintegrasi Google Sheets* | Jurnal Nasional (*JIMA-ILKOM*, Vol. 5, No. 2, Hal. 78–91) | Alur bot percakapan Telegram, integrasi API OpenAI (GPT-4o-mini/GPT-3.5-Turbo) via Google Apps Script untuk ekstraksi teks bebas ke format JSON murni, penulisan ke spreadsheet, dan pengujian *black-box*. | Uji fungsional *black-box* berhasil 100% pada 6 skenario terencana dengan 3 pengguna. Menerapkan *deterministic fallback logic* dan *active prompt clarification loop* bila atribut vital (harga/kuantitas) hilang. | **PERINGATAN FAKTUAL**: Nilai 100% adalah metrik uji fungsional alur 6 skenario perangkat lunak, BUKAN akurasi semantik pemrosesan bahasa alami secara luas. Studi berfokus pada PENCATATAN (tulis transaksi), dan nilai bawaan paper (Cash, ongkir 0) adalah aturan lokal studi mereka. | **Persamaan**: Menggunakan ekstraksi entitas berbasis JSON terstruktur dan loop klarifikasi saat kueri pengguna tidak lengkap.<br>**Pembeda**: E17 berfokus pada PELAPORAN (*read-only analytics* dari PostgreSQL) dan tidak mengadopsi asumsi nilai bawaan penulisan lokal paper tersebut. |
| 4 | **[N02]**<br>Mukti, Prasetya, & Cahyono (2026) [4] | *Deteksi Ill-Formed Natural Language Query Berbasis Rule Pada Model LLM Text-to-SQL Berbahasa Indonesia* | Jurnal Nasional (*HORIZON: Indonesian Journal of Multidisciplinary*, Vol. 4, No. 4, Hal. 5088–5098) | Sistem pakar inferensi aturan menggunakan pustaka Experta dengan 15 aturan IF-THEN untuk mendeteksi 6 kategori kueri bermasalah (informasi kurang, multitafsir, kondisi tak lengkap, tidak logis, di luar skema, non-SELECT). | Penulis melaporkan evaluasi mode Rule-only pada 202 sampel mencapai Recall 89,60%, Precision 78,87%, F1-Score 83,90%, dan Akurasi 78,71%. Berhasil mendeteksi 112 sampel kueri bermasalah sebelum diproses model SQL. | **PERINGATAN FAKTUAL**: Terdapat diskrepansi internal naskah pada Hal. 5093: Tabel 2 menyebutkan 76 *well-formed* dan 126 *ill-formed* (total 202), tetapi matriks konfusi Tabel 3 mencatat TP=112, FN=13, FP=30, TN=47 (mengimplikasikan 125 *ill-formed* dan 77 *well-formed*). Metrik dilaporkan oleh penulis naskah, bukan pembuktian jaminan mutlak. | **Persamaan**: Mengonfirmasi keharusan penyaringan awal untuk menolak kueri di luar skema dan operasi non-SELECT yang tidak aman.<br>**Pembeda**: E17 menggunakan arsitektur *allowlisted function calling* berbasis Zod di server, bukan modul konversi SQL bebas yang diawasi aturan sintaksis. |
| 5 | **[N03]**<br>Prasetya, Sari, Iskandar, & Ansor (2024) [5] | *Identifikasi Jenis Operasi Data Manipulation Language Berbasis BILSTM Pada Kalimat Berbahasa Indonesia* | Jurnal Nasional (*JIPI*, Vol. 9, No. 4, Hal. 2552–2557) | Representasi *word embedding* dan arsitektur Bidirectional LSTM pada 1.600 kalimat bahasa Indonesia teranotasi dari tiga domain (pendidikan, e-commerce, layanan publik) dengan 5-fold cross-validation. | Rata-rata makro 5-fold pada Tabel I Hal. 2555: Precision 0,90, Recall 0,90, F1-score 0,90. Kelas SELECT meraih performa tertinggi (Precision 0,95, Recall 0,93, F1 0,94). | **PERINGATAN FAKTUAL**: Terdapat ketidaksesuaian angka antara abstrak (tertulis akurasi 93%, F1 92%) dengan data empiris Tabel I (rata-rata makro 0,90). Model hanya mengklasifikasikan jenis DML, bukan mengekstrak parameter atau menjalankan kalkulasi angka. | **Persamaan**: Relevan untuk lapisan perutean intent: memisahkan kueri baca/pelaporan (SELECT) dari mutasi data transaksi (INSERT/UPDATE/DELETE).<br>**Pembeda**: E17 mengeksekusi fungsi analitik bisnis spesifik dengan parameter agregat, bukan sekadar penandaan kategori DML mentah. |
| 6 | **[N04]**<br>Firlanda & Prasetya (2026) [6] | *Pembangunan Multi-Domain Human-Labelled Dataset untuk Konversi Bahasa Alami ke SQL pada Bahasa Indonesia* | Jurnal Nasional (*Jurnal FASILKOM*, Vol. 16, No. 2, Hal. 344–351) | Penyusunan korpus standar Spider (40 basis data, 27 domain, 1.524 pertanyaan, 1.355 kueri SQL unik) melalui 4 tahap validasi ketat, serta pengujian model dasar SQLNet dan TypeSQL. | Akurasi *Exact Match* TypeSQL pada *example split* sebesar 11,8% dan pada *database split* (skema baru) turun ke 7,8%. Pada kueri sangat sulit (*extra hard*), akurasi turun tajam menjadi 4,3% (*example split*) dan 2,2% (*database split*). | **PERINGATAN FAKTUAL**: Model yang diuji adalah model dasar terdahulu (SQLNet dan TypeSQL), BUKAN LLM modern. Data ini tidak membuktikan semua LLM pasti gagal atau keunggulan function calling; kesimpulannya terbatas pada model, dataset, dan pembagian uji yang digunakan. | **Persamaan**: Menganalisis tantangan pemahaman kueri basis data relasional berbahasa Indonesia.<br>**Pembeda**: Mengingat kerapuhan konversi SQL bebas pada skema relasional, E17 sengaja membatasi interaksi hanya melalui fungsi terdaftar berparameter (*bounded function calling*). |
| 7 | **[N05]**<br>Asmaidin & Santoso (2026) [7] | *Evaluasi Metode Retrieval pada Chatbot Domain Khusus Berbasis Retrieval-Augmented Generation* | Jurnal Nasional (*JSAI*, Vol. 9, No. 1, Hal. 105–111) | Eksperimen komparatif tiga metode retrieval (TF-IDF leksikal, representasi vektor semantik, dan hybrid RRF) pada korpus dokumen teknis domain khusus menggunakan metrik Recall@k dan MRR. | TF-IDF meraih skor tertinggi pada Recall@1 (0,625), Recall@5 (0,8625), dan MRR (0,7233). Semantic retrieval mencatat skor terendah (MRR 0,4408) akibat *semantic drift* pada istilah teknis. Hybrid meningkatkan Recall@3 (0,7125) namun mengalami *ranking ambiguity* (MRR 0,5542). | **PERINGATAN FAKTUAL**: Metode yang diuji adalah TF-IDF (bukan BM25). Pendekatan hybrid tidak selalu lebih unggul daripada TF-IDF murni pada peringkat teratas. Metrik mengukur temu kembali dokumen, bukan tingkat halusinasi kalimat luaran akhir. | **Persamaan**: Memandu perancangan modul RAG panduan operasional E17.<br>**Pembeda**: E17 menegaskan pemisahan tegas domain: RAG hanya melayani dokumen panduan antarmuka, dan secara mutlak dilarang mengambil alih inferensi angka keuangan. |

---

## 3. Analisis Kritis Temuan & Peringatan Metodologis

Hasil penelaahan kritis terhadap teks lengkap ketujuh artikel mengungkapkan sejumlah batasan metodologis penting yang wajib dijadikan pedoman integritas penulisan laporan proposal:

1. **Batasan Klaim Keamanan & Penyaringan Kueri (Refleksi N02 [4])**:
   - Artikel Mukti dkk. [4] membuktikan bahwa penyaringan berbasis aturan mampu mencegat sebagian besar kueri bermasalah (penulis melaporkan Recall 89,60%). Namun, terdapat diskrepansi penghitungan sampel antara Tabel 2 (126 *ill-formed*, 76 *well-formed*) dan Tabel 3 (125 *ill-formed*, 77 *well-formed*).
   - *Peringatan Integritas*: Angka metrik tersebut harus dikutip sebagai **hasil laporan penulis naskah** (*author-reported*), bukan jaminan matematis mutlak. Keberadaan aturan tidak membuat sistem percakapan bebas dari risiko injeksi *prompt* atau ambiguitas semantik tingkat tinggi.

2. **Konsistensi Metrik vs Pelaporan Abstrak (Refleksi N03 [5])**:
   - Pada artikel Prasetya dkk. [5], terdapat ketidaksinkronan antara klaim naratif abstrak (akurasi 93%, F1 92%) dengan hasil empiris pada Tabel I (rata-rata makro *Precision*, *Recall*, dan *F1-score* bernilai 0,90).
   - *Peringatan Integritas*: Laporan proposal tidak boleh mencampuradukkan kedua angka tersebut atau mengklaim performa di atas data tabel empiris. Angka yang dijadikan rujukan ilmiah adalah hasil pengujian validasi silang pada tabel (0,90), dan kelas SELECT tercatat mencapai F1 0,94.

3. **Konteks Historis Model Evaluasi Text-to-SQL (Refleksi N04 [6])**:
   - Penelitian Firlanda & Prasetya [6] menunjukkan bahwa konversi SQL bebas mengalami degradasi akurasi yang sangat parah ketika menghadapi skema basis data baru (*database split*: 7,8% pada TypeSQL) dan kueri majemuk (*extra hard*: 4,3% dan 2,2%).
   - *Peringatan Integritas*: Model yang dievaluasi pada artikel tersebut adalah model dasar berbasis pensintesis kueri terdahulu (SQLNet dan TypeSQL), bukan model transformer mutakhir. Temuan ini digunakan sebagai contoh pentingnya pengujian generalisasi skema pada model tersebut, bukan bukti kegagalan inheren semua pendekatan Text-to-SQL atau keunggulan function calling E17.

4. **Karakteristik Temu Kembali Dokumen Teknis (Refleksi N05 [7])**:
   - Asmaidin & Santoso [7] menemukan bahwa pencarian semantik berbasis vektor mengalami *semantic drift* ketika berhadapan dengan istilah teknis operasional, sedangkan TF-IDF unggul pada presisi peringkat teratas (Recall@1 0,625 dan MRR 0,7233).
   - *Peringatan Integritas*: Temuan ini memperkuat keputusan perancangan E17 untuk memilih pencarian leksikal (seperti BM25) sebagai kandidat awal modul panduan sistem. Namun, artikel tersebut tidak menguji BM25 secara spesifik dan tidak membuktikan pendekatan hybrid selalu paling unggul.

5. **Pemisahan Alur Pencatatan (*Write*) vs Pelaporan (*Read-Only*) (Refleksi N01 [3] & I02 [2])**:
   - Penelitian Rusman dkk. [3] membuktikan keberhasilan pengujian integrasi fungsional (100% pada 6 skenario) untuk memasukkan data transaksi baru ke spreadsheet melalui format JSON terstruktur.
   - *Peringatan Integritas*: Sistem E17 beroperasi dalam mode **baca saja (*read-only analytics*)** dari basis data PostgreSQL, sehingga tidak mengadopsi asumsi bawaan penulisan lokal artikel tersebut (seperti metode bayar tunai bawaan atau ongkos kirim nol). Prinsip isolasi baca (*read-only governance*) ini selaras dengan kerangka kerja konseptual Desai & Desai [2], yang melarang asisten analitik melakukan mutasi basis data produksi secara bebas.

---

## 4. Perumusan Kesenjangan Riset (*Research Gap*) sebagai Hipotesis Kerja

Berdasarkan komparasi terhadap 7 literatur ilmiah di atas, kesenjangan penelitian dirumuskan secara terukur sebagai **hipotesis kerja terapan**, bukan klaim absolut bahwa *"belum ada LMS yang pernah membuatnya"*:

```text
[Kondisi Literatur Terdahulu]
  ├── Benchmark kueri: Menguji konteks percakapan serta generalisasi model tertentu ke skema baru (N04 [6], I01 [1])
  ├── Validasi Kueri Berbasis Aturan: Efektif menyaring kueri tetapi belum terintegrasi ke alur transaksi LMS (N02 [4])
  ├── Klasifikasi Intent DML: Memisahkan SELECT dari mutasi data tanpa agregasi berparameter (N03 [5])
  ├── NLU JSON Extraction: Terbukti fungsional untuk pencatatan/penulisan data UMKM (N01 [3])
  ├── Tata Kelola LLM Analitik: Kerangka kerja read-only dan bukti audit masih berupa konsep makro (I02 [2])
  └── Temu Kembali Dokumen: Pencarian leksikal unggul untuk istilah teknis spesifik (N05 [7])

[Kesenjangan Penelitian Terapan LMS E17]
  Ketujuh sumber yang ditelaah tidak mengevaluasi implementasi E17. Penelitian ini mengusulkan pengujian kontekstual integrasi berikut, tanpa mengklaim kombinasi tersebut belum pernah diteliti di seluruh literatur:
  (a) ekstraksi intent pelaporan berstruktur (Zod Schema) dengan kamus alias deterministik,
  (b) pemanggilan fungsi analitik terdaftar (allowlisted function calling) berotorisasi server,
  (c) agregasi SQL deterministik disertai muatan keterlacakan data (data traceability payload), dan
  (d) pemisahan mutlak modul panduan aplikasi berbasis RAG leksikal terisolasi,
  yang akan diuji secara komparatif terhadap baseline aktual E17 setelah observasi. Hipotesis kerja: rancangan dapat membantu penyelesaian tugas pelaporan sambil mempertahankan ketepatan dan keterlacakan; manfaatnya belum terbukti.
```

---

## 5. Daftar Pustaka (Standar IEEE)

```text
[1] B. G. Ascoli and J. D. Choi, "Advancing Conversational Text-to-SQL: Context Strategies and Model Integration with Large Language Models," Future Internet, vol. 17, no. 11, Art. no. 527, pp. 1–12, Nov. 2025, doi: 10.3390/fi17110527.
[2] D. Desai and A. Desai, "From Models to Metrics: A Governance Framework for Large Language Models in Enterprise AI and Analytics," Analytics, vol. 5, no. 1, Art. no. 8, Jan. 2026, doi: 10.3390/analytics5010008.
[3] F. S. Rusman et al., "Pengembangan Chatbot AI Berbasis Telegram untuk Pencatatan Keuangan UMKM Terintegrasi Google Sheets," Jurnal Ilmiah Informatika dan Ilmu Komputer (JIMA-ILKOM), vol. 5, no. 2, pp. 78–91, Sep. 2026, doi: 10.58602/jima-ilkom.v5i2.82.
[4] R. F. Mukti, A. Prasetya, and T. A. Cahyono, "Deteksi Ill-Formed Natural Language Query Berbasis Rule Pada Model LLM Text-to-SQL Berbahasa Indonesia," HORIZON: Indonesian Journal of Multidisciplinary, vol. 4, no. 4, pp. 5088–5098, Jul. 2026, doi: 10.54373/hijm.v4i4.6916.
[5] A. Prasetya, Y. K. Sari, J. Iskandar, and M. K. Ansor, "Identifikasi Jenis Operasi Data Manipulation Language Berbasis BILSTM Pada Kalimat Berbahasa Indonesia," JIPI (Jurnal Ilmiah Penelitian dan Pembelajaran Informatika), vol. 9, no. 4, pp. 2552–2557, Des. 2024, doi: 10.29100/jipi.v9i4.8695.
[6] F. A. Firlanda and A. Prasetya, "Pembangunan Multi-Domain Human-Labelled Dataset untuk Konversi Bahasa Alami ke SQL pada Bahasa Indonesia," Jurnal FASILKOM, vol. 16, no. 2, pp. 344–351, Agu. 2026, doi: 10.37859/jf.v16i2.12020.
[7] Asmaidin and C. B. Santoso, "Evaluasi Metode Retrieval pada Chatbot Domain Khusus Berbasis Retrieval-Augmented Generation," JSAI (Journal Scientific and Applied Informatics), vol. 9, no. 1, pp. 105–111, Jan. 2026, doi: 10.36085/jsai.v9i1.9897.
```

---

## 6. Lokasi Berkas Bukti & Integritas Data

Seluruh berkas bukti pendukung telaah literatur ini dikelola secara transparan:
- **Registri Metadata Terstruktur**: [`bukti/sumber-terverifikasi-7.json`](./bukti/sumber-terverifikasi-7.json)
- **Log Unduhan Naskah Lengkap**: [`bukti/status-unduhan-7.json`](./bukti/status-unduhan-7.json)
- **Log Pengecekan Landing Page & DOI**: [`bukti/status-landing-7.json`](./bukti/status-landing-7.json)
- **Manifes Checksum Bukti**: [`bukti/sha256sum.txt`](./bukti/sha256sum.txt)
- **Direktori Berkas PDF Temporer**:
  - Sumber Internasional: `/tmp/e17-asisten-internasional/` (`I01-conversational.pdf`, `I03-governance.pdf`)
  - Sumber Nasional: `/tmp/e17-asisten-nasional/pdfs/` (`cand1_jf.pdf`, `cand2_horizon.pdf`, `cand3_jipi.pdf`, `cand5_jimailkom.pdf`, `jsai_9897.pdf`)
