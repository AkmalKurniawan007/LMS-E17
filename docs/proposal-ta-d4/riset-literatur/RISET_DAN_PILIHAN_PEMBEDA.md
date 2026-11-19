# Riset Literatur & Analisis Pembeda Skripsi D4 LMS E17 (Arsip Pra-Studi)

> **STATUS DOKUMEN & ARAH FOKUS TERKINI (06 November 2026)**:
> 1. Dokumen ini merupakan **arsip kajian pra-studi pustaka awal** (*archival preliminary review*) yang mengevaluasi literatur internet per 06 November 2026.
> 2. **Kandidat A, B, C, serta eksplorasi antara (kuis otomatis & sertifikat blockchain) di dalam dokumen ini berstatus ARSIP HISTORIS dan BUKAN topik yang dipilih**.
> 3. **Arah Fokus Terpilih (Kesepakatan Terkini)**: Arah penelitian tugas akhir yang disepakati bersama pengguna adalah: **Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course**. Topik ini berfokus pada asisten pelaporan transaksi pemasaran berbasis bahasa alami yang read-only dan panduan penggunaan aplikasi berbasis RAG berizin, di atas platform LMS E17 Course yang sudah ada. Seluruh fitur asisten pelaporan ini **belum diimplementasikan dan belum dievaluasi**.
> 4. **Status Tinjauan Pustaka untuk Fokus Terpilih**: Pustaka forensik dalam arsip ini (R01 s.d. R08) merupakan bukti historis opsi awal dan **tidak dihitung** sebagai literatur fokus asisten pelaporan. Telaah literatur terverifikasi untuk asisten pelaporan transaksi kini telah tersedia pada direktori baru [riset-asisten-pelaporan/](../riset-asisten-pelaporan/README.md) mencakup 7 artikel jurnal (termasuk satu kerangka konseptual) (2 internasional, 5 nasional).
> 5. **Status Data Historis**: Dataset historis peserta maupun transaksi produksi tidak diaudit dan tidak diakses dalam lingkup penelitian ini; evaluasi asisten dirancang berbasis data uji sintetis terisolasi.

---

## 1. Latar Belakang & Perumusan Masalah Riset

### 1.1. Konteks Platform LMS E17
Platform E17 dikembangkan untuk mendukung ekosistem pelatihan terpadu yang memadukan etalase pemasaran program pelatihan (*marketing catalog*), pembelian modul kursus mandiri secara modular (*modular course commerce*), penyediaan hak akses peserta (*entitlement provisioning*), serta integrasi transaksi pembayaran melalui gerbang pembayaran Duitku. Berdasarkan dokumen kebutuhan produk (PRD), E17 mencakup 6 program pelatihan yang menyelenggarakan kombinasi kelas daring terjadwal (*batch live online*) serta pertemuan tatap muka (*offline*).

### 1.2. Status Ketersediaan Data Peserta
Dalam perancangan tugas akhir jenjang Diploma IV (D4) Rekayasa Perangkat Lunak / Teknik Informatika, mahasiswa kerap tergoda mengusulkan pemodelan *machine learning* kompleks, seperti prediksi putus belajar (*dropout prediction*), sistem rekomendasi berbasis riwayat interaksi pengguna (*collaborative filtering*), atau pelacakan kompetensi adaptif berbasis nilai ujian lampau.

Namun, **dataset historis peserta belum tersedia atau belum terkonfirmasi untuk penelitian skripsi ini, dan basis data operasional yang sedang berjalan tidak diaudit dalam lingkup penelitian ini**. Mengasumsikan ketersediaan data historis tanpa konfirmasi lapangan berisiko memicu:
1. Penggunaan data sintetis buatan yang rawan bias dan belum tentu merepresentasikan pola belajar peserta lokal.
2. Klaim peningkatan akurasi atau reduksi kegagalan belajar yang tidak berdasar secara empiris dan rentan gugur dalam sidang tugas akhir.
3. Ketidaksesuaian dengan fokus program vokasi D4 yang mengutamakan ketepatan rekayasa sistem (*applied software engineering*), verifikasi kontrak fungsional, dan pengujian berbasis skenario yang transparan.

### 1.3. Rumusan Masalah Riset Terapan
Berdasarkan kondisi tersebut, pertanyaan penelitian utama pra-studi ini dirumuskan sebagai berikut:
> *"Bagaimana merumuskan diferensiasi fungsional terukur pada platform LMS E17 yang dapat dievaluasi tanpa ketergantungan pada dataset interaksi historis peserta, selaras dengan arsitektur sistem yang ada, serta memenuhi kaidah ketat penelitian terapan jenjang D4?"*

---

## 2. Metodologi Penelusuran & Batasan Akses Literatur

### 2.1. Protokol dan Tanggal Penelusuran
Penelusuran literatur dilakukan secara riil pada **06 November 2026** memanfaatkan antarmuka publik **Crossref REST API** yang dipadukan dengan pengunduhan langsung dokumen publikasi penerbit.

Kueri penelusuran difokuskan pada karya ilmiah terbitan rentang 2021 hingga 2026:
1. `sistem rekomendasi kursus content based filtering`
2. `learning resource recommendation cold start content based`
3. `learning management system payment gateway`
4. `course timetabling constraint programming genetic algorithm`
5. `sistem manajemen pembelajaran bootcamp`
6. `e-learning recommender systems systematic literature review` (kueri terarah untuk kajian ulasan sistematis)

### 2.2. Sifat Tinjauan & Batasan Repositori Skripsi/Tesis
Kajian ini merupakan **tinjauan pustaka terarah / pra-studi proposal** (*targeted narrative review*), **bukan** kajian sistematis komprehensif berstandar PRISMA (*Systematic Literature Review*). Tujuannya adalah memetakan literatur terkait, menentukan batas kebaruan (*novelty boundary*), dan memvalidasi kelayakan metode yang akan diusulkan.

Parameter penelusuran Crossref API secara sengaja membatasi tipe dokumen pada artikel berkala ilmiah (`type:journal-article`). Untuk memeriksa keberadaan tugas akhir sejenis, telah dilakukan uji coba penelusuran melalui Bing RSS publik (`bukti/penelusuran-tesis-rss.json`). Namun, hasil mentah kueri tersebut tidak menghasilkan rujukan relevan (hanya memuat pranala aplikasi umum dan panduan umum penulisan tesis) sehingga seluruhnya disaring keluar. Hasil ini **tidak membuktikan ketiadaan skripsi/tesis sejenis di internet**, melainkan mengonfirmasi bahwa penelusuran langsung ke repositori institusi perguruan tinggi (*institutional repositories*) belum dilakukan dalam telaah pendahuluan ini.

---

## 3. Komparasi Literatur Inti & Analisis Kritis

Berikut evaluasi komparatif 5 pustaka inti yang menjadi jangkar metodologis:

### 3.1. Tabel Komparasi Pustaka Inti

| ID Pustaka | Penulis & Tahun | Media Publikasi & DOI | Metode / Algoritma | Data & Skala Eksperimen | Metrik & Temuan Utama | Batasan & Catatan Pembuktian untuk E17 |
|---|---|---|---|---|---|---|
| **R01** | Christian & Kelvin (2022) | *Rabit : Jurnal Teknologi dan Sistem Informasi Univrab*<br>DOI: [10.36341/rabit.v7i1.2181](https://doi.org/10.36341/rabit.v7i1.2181) | *Content-Based Filtering* (CBF) + *Cosine Similarity* | Dataset publik Kaggle "Udemy Course" (3.682 baris data) | Menghasilkan purwarupa web kursus; rekomendasi modul didasarkan pada skor kemiripan tertinggi terhadap riwayat kursus pengguna. | Bukti terbatas pada metadata dan teks abstrak Crossref (peladen Univrab HTTP 403). Abstrak **tidak menyebutkan TF-IDF**, status akreditasi tidak tercantum di Crossref, dan tidak ada bukti penanganan *cold-start*. Angka 3.682 baris adalah milik Udemy, bukan data E17. |
| **R02** | Chanaa & El Faddouli (2024) | *Smart Learning Environments* (Springer, CC BY 4.0)<br>DOI: [10.1186/s40561-024-00301-0](https://doi.org/10.1186/s40561-024-00301-0) | Ekstraksi Prasyarat Konsep (*Linked Open Data*) + Klasifikasi ML (*Random Forest*) + *Metadata Matching* | Korpus 4.900 pasang prasyarat konsep domain *computer science* + 4.503 metadata MOOCs Class Central | Tabel 4 (hlm. 18): NDCG@10 = **0,8648** (vs baseline CBF 0,615). Pembahasan (hlm. 20) mengonfirmasi 0,8648; kesimpulan (hlm. 22) tertulis 0,8684 (dugaan salah ketik yang belum dikonfirmasi ke penulis). Akurasi klasifikasi Random Forest 90%. | Naskah utuh 24 halaman dianalisis. Makalah telah memecahkan rekomendasi berbasis prasyarat dan *item cold-start* (modul baru tanpa riwayat). E17 tidak dapat mengklaim kebaruan algoritma prasyarat murni. Ekstraksi LOD dan model ML membutuhkan korpus masif; ketersediaan data sebesar itu pada E17 belum terkonfirmasi. |
| **R03** | Maspiyanti, Gatc, Nursari, Murtako (2025) | *JOIV : International Journal on Informatics Visualization*<br>DOI: [10.62527/joiv.9.5.3196](https://doi.org/10.62527/joiv.9.5.3196) | *Hybrid Genetic Algorithm* (GA) + *Fuzzy Cross-Over* | Kasus 31 mata kuliah pada 2 program studi Universitas Pancasila | Konvergensi tercapai pada generasi ke-78 dengan nilai fungsi *fitness* = 0 (peniadaan konflik jadwal ruang kelas). | Bukti terbatas pada metadata dan abstrak Crossref (peladen JOIV HTTP 403). Abstrak tidak memuat data waktu komputasi (*wall-clock runtime*). Penjadwalan berfokus pada ruang kelas fisik; abstrak tidak membuktikan kemampuan penjadwalan dinamis sesi daring. |
| **R04** | Prayoga & Suhirman (2024) | *INOVTEK Polbeng - Seri Informatika*<br>DOI: [10.35314/yjtjrn52](https://doi.org/10.35314/yjtjrn52) | Rekayasa Sistem Web (*Waterfall*, Laravel, MySQL, Flutter) + Integrasi *Payment Gateway* | Implementasi sistem pembayaran (transfer bank, dompet digital, QRIS) | Membuktikan integrasi gerbang pembayaran untuk validasi transaksi waktu nyata dan pelaporan keuangan. | Laman arahan OJS terverifikasi, namun unduhan PDF HTTP 404. Istilah *Virtual Account* (VA) tidak disebutkan eksplisit pada abstrak. Abstrak tidak memuat metrik kuantitatif keandalan; ketiadaan metrik pada abstrak tidak membuktikan naskah utuh tidak memilikinya, namun belum dapat diverifikasi. |
| **R08** | Najmani, Benlahmar, Sael, Zellou (2022) | *Ingénierie des systèmes d information* (IIETA, CC BY 4.0)<br>DOI: [10.18280/isi.270605](https://doi.org/10.18280/isi.270605) | *Systematic Literature Review* (SLR) terhadap sistem rekomendasi MOOCs | 123 artikel ilmiah (2012–2022) dari IEEE, SpringerLink, ScienceDirect, Scholar, ACM | Mengungkapkan bahwa rekomendasi kursus adalah domain paling padat; metode CBF dan hibrida telah sangat mapan diteliti di dunia akademik. | Naskah teks lengkap dianalisis (42 KB). Menunjukkan bahwa CBF standar bukan hal baru secara global. Namun, ini tidak berarti inovasi tertutup; ruang kontribusi terapan tetap terbuka pada integrasi aturan bisnis spesifik, kepatuhan hak akses (*entitlement*), dan keterjelasan alasan rekomendasi. |

### 3.2. Catatan Terhadap Rujukan Sekunder
1. **R05 (More et al., 2026)**: Menjelaskan arsitektur LMS berbasis Next.js, Clerk, Stripe, dan Mux. Status reputasi dan penelaahan sejawat jurnal penerbit belum dinilai secara kritis (*unassessed venue*). Dijadikan referensi tumpukan teknologi modern, bukan rujukan mutu ilmiah utama.
2. **R06 (Romaguera et al., 2024)**: Naskah *Procedia Computer Science* mengenai penjadwalan web berbasis GA. Berkas naskah utuh belum diakses dari Elsevier LinkingHub, sehingga temuan numerik tidak diinferensikan.
3. **R07 (Sandoussi et al., 2022)**: Ulasan sistematis rekomendasi materi pendidikan terbuka (OER) pada iJIM (CC BY 4.0). Menegaskan perlunya perancangan jalur belajar terarah bagi pengembang konten.

---

## 4. Telaah Tiga Opsi Awal Arah Riset Pembeda LMS E17

Berikut analisis mendalam terhadap 3 kandidat topik awal yang sempat dieksplorasi sebelum munculnya arahan eksplorasi baru dari pengguna:

---

### 4.1. Opsi Awal A: Sistem Rekomendasi Modul Terjelaskan Berbasis Graf Prasyarat Kurasi Mentor & Penegakan Hak Akses (*Entitlement-Aware*)

#### A. Konteks Basis Kode E17 Terkini
Pemeriksaan langsung pada antarmuka domain `src/lib/module-commerce.ts` menunjukkan struktur modul saat ini:
```typescript
export interface CourseModule {
  id: string
  program_id: string
  title: string
  description: string | null
  price_idr: number
  sort_order: number
  is_published: boolean
  created_at: string
  updated_at: string
}
```
**Temuan Kode**: Model `CourseModule` saat ini **BELUM memiliki kolom** `skill_tags`, `difficulty_level`, `prerequisite_ids`, maupun `estimated_duration`. Atribut-atribut ini **merupakan usulan skema baru yang harus dikurasi oleh mentor**, bukan data yang sudah ada di basis data.

Selain itu, fungsi `getPublicModuleCatalog()` pada `src/lib/module-commerce.server.ts` secara tegas memproyeksikan `SafePublicModuleDTO` dengan menghapus `video_url` privat. Mesin rekomendasi modul publik **wajib mematuhi batas privasi ini (*fail-closed* terhadap URL video privat)**, namun etalase katalog publik tetap boleh dijelajahi peserta.

#### B. Mekanisme & Penanganan *Cold-Start*
1. **Masukan Mandiri Awal (*Voluntary Self-Report*)**: Karena riwayat peserta belum tersedia, pengguna baru dapat mengisi formulir minat sukarela (misal: penandaan topik yang diminati dan konsep dasar yang *diakui telah dikuasai*).
2. **Kejujuran Istilah Penjelasan (*Explainability*)**: Rasional penjelasan rekomendasi harus secara jujur membedakan klaim mandiri pengguna (*"Direkomendasikan karena Anda mengaku menguasai topik dasar X"*) dengan penyelesaian materi yang tervalidasi sistem (*"Direkomendasikan karena Anda telah terverifikasi menyelesaikan modul X"*).
3. **Pemisahan Status Hak Akses (*Entitlement Separation*)**: Hasil rekomendasi memisahkan modul yang sudah dimiliki peserta dengan modul yang belum dibeli, sehingga fungsi pemasaran katalog tetap transparan.
4. **Fallback Cold-Start**: Jika skor kesamaan teks adalah nol, sistem mengembalikan modul akar (*root node* dalam DAG) yang relevan secara topik, atau menyajikan status eksplisit bahwa belum ada rekomendasi yang cocok; sistem dilarang merekomendasikan modul akar sembarang hanya karena berada di urutan pertama basis data.

#### C. Batasan Algoritma & Kebaruan (*Novelty Boundary*)
- **Topological Sort $O(V+E)$**: Digunakan untuk memvalidasi bahwa graf prasyarat modul bersifat asiklis (*acyclic*) dan menentukan urutan kelayakan belajar. Pengurutan topologis **bukan algoritma optimasi** dan **bukan bukti penguasaan materi peserta**.
- **Batasan Kebaruan**: Paper R02 (Chanaa & El Faddouli, 2024) telah mempublikasikan rekomendasi prasyarat konsep dan *item cold-start*. Kontribusi E17 bukan penemuan teori matematika baru, melainkan **kontribusi rekayasa perangkat lunak terapan**: penyelarasan graf prasyarat kurasi mentor dengan etalase e-commerce modular yang sadar hak akses kepemilikan modul.

#### D. Protokol Pengujian & Metrik Terukur
1. **Skala Skenario Pengujian**: Tiga skenario persona awal hanya berfungsi sebagai uji asap (*smoke test*), bukan validasi ilmiah yang memadai. Protokol pengujian harus memperluas skenario menjadi dua kelompok terpisah: *exploration/tuning set* dan *held-out evaluation test set*. Kasus uji wajib mencakup variasi: metadata modul tidak lengkap, teks dwibahasa (ID/EN), deskripsi modul kosong, vektor kesamaan nol, tidak ada modul yang memenuhi syarat, hak akses kedaluwarsa, prasyarat bersiklus (*cyclic prerequisite*), dan *cold-start* murni. Jumlah skenario final disepakati bersama dosen pembimbing.
2. **Label Relevansi Pakar (*Expert Ground Truth*)**: Pengikutsertaan $\ge 2$ mentor merupakan usulan tata kelola metodologis untuk menyusun patokan kebenaran bertingkat (*graded relevance*: 0 = tidak relevan, 1 = cukup relevan, 2 = sangat relevan). Jika terdapat perbedaan penilaian antar-pakar, diterapkan prosedur rekonsiliasi (*adjudication*).
3. **Metrik Evaluasi**:
   - **NDCG@k (Normalized Discounted Cumulative Gain)**: Kualitas pemeringkatan bertingkat dengan penalti posisi logaritmik ($k \le$ jumlah modul kandidat yang tersedia; hindari kasus pembagian dengan nol jika *Ideal DCG* bernilai nol).
   - **Precision@k**: Proporsi modul relevan pada $k$ rekomendasi teratas (memakai ambang batas relevansi bertingkat yang konsisten).
   - **Prerequisite Violation Rate (PVR)**: Persentase modul rekomendasi yang melanggar urutan prasyarat dalam graf DAG (target: 0%).
   - **Entitlement Violation Rate (EVR)**: Persentase kegagalan pemisahan modul milik sendiri vs modul etalase berbayar (target: 0%).
   - **Integritas Evaluasi**: *Baseline* (kesamaan teks murni) dan metode usulan (kesamaan teks + DAG prasyarat) harus diuji pada *candidate pool* yang identik. Presisi tidak boleh dinaikkan secara artifisial dengan cara membuang kueri sulit dari populasi uji.
   - **Desain Hipotesis**: Disusun berdasarkan pengujian hipotesis nol ($H_0$), bukan klaim sepihak bahwa algoritma "menjamin" peningkatan metrik.

---

### 4.2. Opsi Awal B: Optimasi Penjadwalan Sesi Mentoring / Batch Menggunakan Pemrograman Kendala (CSP / CP-SAT)

#### A. Konteks Masalah Penjadwalan pada E17
Berdasarkan dokumen PRD, E17 menyelenggarakan 6 program pelatihan yang memiliki jadwal pertemuan *batch live* dan kegiatan tatap muka *offline*. Masalah penjadwalan nyata yang dihadapi pengelola adalah mengalokasikan slot waktu kelas *batch*, ketersediaan mentor pengajar, dan ruang/tautan konferensi tanpa bentrok. Fokus riset harus mengadaptasikan **sesi kelas *batch* yang sudah ada (*existing batch sessions*)**, bukan langsung mengarang model bisnis konsultasi privat 1-on-1 baru yang belum didukung produk.

#### B. Formulasi Kendala & Status Penyelesaian Solver CP-SAT
- **Kendala Mutlak (*Hard Constraints*)**: Mentor tidak boleh dijadwalkan pada dua sesi bersamaan; ruang kelas fisik atau tautan kelas daring tidak boleh mengalami bentrok jadwal (*conflict rate* target: 0%).
- **Kendala Lunak (*Soft Constraints*)**: Meminimalkan jeda waktu kosong antar sesi mengajar mentor; memaksimalkan preferensi slot waktu kelompok peserta.
- **Distingsi Status Solver Google OR-Tools CP-SAT**:
  Dalam pengujian matematis terapan, hasil solver harus secara jujur dikategorikan ke dalam status resmi:
  1. `OPTIMAL`: Solusi terbaik secara matematis berhasil ditemukan dan dibuktikan dalam batas waktu.
  2. `FEASIBLE`: Solusi yang memenuhi seluruh *hard constraints* ditemukan, namun belum terbukti optimal saat batas waktu komputasi tercapai.
  3. `INFEASIBLE`: Terbukti secara matematis bahwa tidak ada jadwal yang memungkinkan di bawah kendala yang diberikan.
  4. `UNKNOWN`: Batas waktu komputasi (*timeout*) tercapai sebelum solver dapat membuktikan kelayakan maupun ketidaklayakan jadwal.
  Sistem **tidak boleh menjanjikan solusi optimal cepat secara instan** atau menjamin pembuktian ketidaklayakan jika terjadi *timeout*.

#### C. Data & Metrik Komparasi
- Data yang digunakan adalah formulir ketersediaan mentor dan kalender batch program (data operasional segar yang dihimpun saat jadwal dibuka, tanpa butuh data historis).
- Komparator: Algoritma Heuristik Serakah (*Greedy*) dan Algoritma Genetika (merujuk metodologi R03 oleh Maspiyanti et al., 2025 dengan pengulangan *seed* acak).
- Metrik: *Conflict Rate* (target 0%), *Fulfillment Rate*, dan waktu komputasi (*wall-clock solving time* p50/p95) yang diuji pada berbagai ukuran instans sintetis terstandarisasi.

---

### 4.3. Opsi Awal C: Validasi Keandalan Transaksional Idempoten & Verifikasi Batas Outbox pada Gerbang Pembayaran Duitku

#### A. Status Faktual Basis Kode Pembayaran E17 Terkini
Pemeriksaan kode sumber pada `src/lib/payments/duitku.server.ts` dan `src/lib/payments/duitku-fulfillment.server.ts` mengonfirmasi:
1. **Tanda Tangan Kriptografis**: Kode Duitku E17 menggunakan **HMAC-SHA256** (`createHmac('sha256', apiKey)`), **BUKAN MD5**.
2. **Kontrak Pemenuhan Terkini**: Berkas `duitku-fulfillment.server.ts` telah mendefinisikan `contract_version: 1` dengan antarmuka tanda terima `SettleInvoiceReceiptV1` yang memanggil RPC basis data `settle_duitku_invoice_v1`. Tanda terima ini mengembalikan status:
   - `fulfillment_status`: `'fulfilled' | 'needs_review'`
   - `replayed`: nilai boolean penanda transaksi duplikat
   - `grants_complete`: nilai boolean kelengkapan penerbitan modul
   - `settlement_event_id` dan `outbox_event_id`: pengenal peristiwa atomik
3. **Pemisahan Lapisan**: Harus dibedakan secara tegas antara:
   - *Kontrak Aplikasi*: Tipe data TypeScript dan penanganan respons di Next.js.
   - *Implementasi Logika SQL*: Fungsi RPC transaksi di lapisan basis data Supabase/PostgreSQL.
   - *Perilaku Runtime Basis Data Operasional*: Kondisi nyata basis data aktif yang belum diaudit dalam penelitian ini.

Oleh karena itu, **tidak boleh diklaim bahwa pola outbox, mekanisme idempotensi, atau status needs_review sama sekali belum ada**. Ruang lingkup riset C adalah **validasi empiris batas transaksional, perlengkapan pengujian ketahanan (*fault injection*), dan penyempurnaan mekanisme rekonsiliasi peristiwa menggantung**, bukan membangun dari nol.

#### B. Batas Teoretis Pola Outbox
Pola *Transactional Outbox* menjamin bahwa pencatatan peristiwa pembayaran dan penerbitan hak akses tersimpan secara atomik di dalam batas transaksi basis data lokal. Pola ini **tidak secara otomatis menjamin pengiriman pesan *exactly-once* melintasi jaringan terdistribusi**. Komunikasi jaringan tetap tunduk pada paradigma *at-least-once delivery* yang menuntut konsumen webhook idempoten.

#### C. Protokol Pengujian & Rekayasa Beban
1. **Lingkungan Uji Terisolasi**: Pengujian injeksi kegagalan (*fault injection*) wajib dilakukan pada lingkungan *local staging* menggunakan *mock test harness* terkontrol (**dilarang menembakkan 1.000 panggilan beban ke sandbox publik Duitku atau Supabase produksi**). Beban diuji bertahap (*staged load caps*).
2. **Simulasi Kegagalan**: Menyuntikkan pemutusan koneksi acak (*network timeout*), kegagalan sementara peladen basis data (*transient error*), dan pengiriman ulang webhook duplikat secara serentak.
3. **Metrik Keandalan**:
   - *Duplicate Access Grants Rate*: Persentase hak modul yang terbit ganda (target: 0%).
   - *Paid-but-Unfulfilled Handling*: Pada kondisi kegagalan atau ketidakcocokan data, transaksi yang masuk ke status `needs_review` adalah sah secara operasional. Yang diukur adalah **latensi pemulihan terikat (*bounded recovery time* / SLA)** dan konsistensi akhir (*eventual consistency*), bukan target 0% seketika di setiap saat.

---

## 5. Matriks Perbandingan Tiga Opsi Awal

Dalam pendidikan vokasi D4 Rekayasa Perangkat Lunak, **baik inovasi pemodelan algoritma maupun rekayasa keandalan arsitektur perangkat lunak keduanya sah dan berbobot secara akademik**, bergantung pada ketajaman rumusan masalah yang diajukan.

| Dimensi Evaluasi | Opsi Awal A: Rekomendasi Modul & DAG Prasyarat | Opsi Awal B: Optimasi Jadwal Batch/Mentoring (CP-SAT) | Opsi Awal C: Validasi Keandalan Transaksi Outbox |
|---|---|---|---|
| **Kelayakan Tanpa Data Historis** | **Tinggi**: Memakai metadata kurasi modul dan masukan mandiri (*voluntary cold-start*). | **Tinggi**: Memakai data ketersediaan slot waktu mentor & kalender kelas batch baru. | **Tinggi**: Memakai skrip uji beban lokal dan injeksi galat pada lingkungan simulasi. |
| **Kebutuhan Kurasi / Data Baru** | Memerlukan kurasi skema baru (`tags`, `level`, prasyarat) dan penyusunan *ground-truth* oleh $\ge 2$ mentor. | Memerlukan input slot waktu mentor dan data kebutuhan jadwal kelas batch. | Memerlukan perancangan skenario kegagalan jaringan dan *mock server* Duitku. |
| **Keterkaitan Basis Kode E17** | Selaras dengan domain `module-commerce.ts` dan perlindungan privasi `video_url` publik. | Relevan untuk otomatisasi sesi kelas *batch live/offline* yang tercantum pada PRD 6 program. | Melengkapi kontrak `contract_version: 1` dan RPC `settle_duitku_invoice_v1` di `payments/`. |
| **Fokus Kontribusi Ilmiah** | Kontribusi terapan penggabungan kesamaan teks, validasi graf DAG, dan kepatuhan hak akses komersial. | Pemodelan kendala matematika terapan dan komparasi performa solver eksak CP-SAT vs GA (R03). | Pengujian empiris keandalan transaksional sistem keuangan, batas outbox, dan toleransi kegagalan. |
| **Risiko Teknis Metodologis** | Risiko data metadata modul belum terkonfirmasi lengkap; evaluasi membutuhkan komitmen kurasi mentor. | Risiko pencapaian status `UNKNOWN` (*timeout*) pada instans jadwal skala besar. | Pembuktian bertumpu pada simulasi lokal terisolasi tanpa data transaksi perbankan riil. |

---

## 6. Riwayat Keputusan & Status Arah Riset Terkini

1. **Eksplorasi Awal (Opsi A, B, C)**: Ketiga opsi awal (rekomendasi modul DAG, optimasi penjadwalan CP-SAT, keandalan outbox Duitku) dirumuskan sebagai kajian eksplorasi awal tanpa ketersediaan dataset historis pengguna.
2. **Eksplorasi Antara (Kuis Otomatis & Blockchain)**: Pengguna sempat mengajukan pertanyaan eksploratif mengenai pembuatan kuis otomatis (*quiz generation*) dan verifikasi sertifikat menggunakan *blockchain*. Eksplorasi ini tidak dilanjutkan setelah peninjauan kelayakan dan keselarasan dengan kebutuhan nyata pengguna.
3. **Kesepakatan Arah Definitif Terkini**: Melalui diskusi terarah, pengguna dan koordinator menetapkan arah penelitian definitif: **Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course**.
4. **Implikasi Status Arsip**: Seluruh analisis Opsi A, B, dan C serta bukti kepustakaan pendukungnya di dalam dokumen ini disimpan sebagai **arsip kajian pendahuluan**. Dokumen ini **bukan** bukti literatur pendukung untuk topik asisten pelaporan transaksi. Mahasiswa wajib melakukan penelusuran mandiri minimal dua artikel ilmiah primer lima tahun terakhir yang relevan dengan topik *natural language reporting / function calling / RAG documentation* untuk naskah proposal resmi.

---

## 7. Usulan Opsi Judul Skripsi D4 untuk Bahan Diskusi Awal

Berikut rumusan judul skripsi terapan berdasarkan opsi awal (disimpan sebagai bahan pertimbangan diskusi bersama dosen pembimbing):

- **Opsi Judul A (Rekomendasi Modul & DAG Prasyarat)**:
  > *"Rancang Bangun Sistem Rekomendasi Modul Pelatihan Terjelaskan Menggunakan Content-Based Filtering dan Validasi Directed Acyclic Graph (DAG) Prasyarat pada Platform E17 LMS"*
- **Opsi Judul B (Penjadwalan Kelas Batch CP-SAT)**:
  > *"Optimasi Penjadwalan Sesi Pelatihan Terpadu Menggunakan Pendekatan Constraint Satisfaction Problem Berbasis Solver CP-SAT pada Learning Management System"*
- **Opsi Judul C (Keandalan Transaksi Outbox Duitku)**:
  > *"Pengujian Empiris Keandalan Transaksional Idempoten dan Pola Outbox pada Subsistem Pembayaran LMS E17 Menggunakan Pendekatan Fault Injection"*

*Catatan Historis*: Usulan judul A, B, dan C di atas berstatus arsip opsi awal. Judul usulan terkini yang telah disepakati adalah **"Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course"**, yang dirinci pada berkas `BAHAN_PROPOSAL.md`. Penetapan judul definitif tetap menunggu persetujuan resmi Tim Pembimbing dan Program Studi.

---

## 8. Rancangan Metodologi Riset Terapan (Ilustrasi Kondisional Jika Opsi A Dipilih)

Bila di kemudian hari disepakati kembali untuk melanjutkan Opsi A, alur penelitian terapan diusulkan berjalan sebagai berikut:

```
[Tahap 1: Kurasi Skema & Dataset Uji Independen]
  ├── Penambahan atribut modul (tags, difficulty, prerequisites) oleh mentor
  └── Penyusunan skenario persona uji bertingkat (tuning vs held-out) oleh >= 2 mentor
                           │
                           ▼
[Tahap 2: Eksperimen Algoritma & Validasi Offline]
  ├── Uji perbandingan: Baseline (kemiripan teks murni) vs Usulan (kemiripan + validasi DAG)
  └── Evaluasi metrik kuantitatif: NDCG@k, Precision@k, PVR (target 0%), EVR (target 0%)
                           │
                           ▼
[Tahap 3: Integrasi Sistem pada Basis Kode E17]
  ├── Ekstensi model CourseModule di module-commerce.ts
  ├── Penegakan keamanan fail-closed pada getPublicModuleCatalog (tanpa ekspos video privat)
  └── Penyajian antarmuka kartu modul rekomendasi dengan pemisahan status kepemilikan
                           │
                           ▼
[Tahap 4: Pengujian Keandalan Fungsional & Penerimaan Pengguna]
  ├── Pengujian otomatis menggunakan test runner bawaan Node.js (node:test)
  ├── Uji efisiensi waktu eksplorasi katalog pada responden sukarela (opt-in)
  └── Evaluasi penerimaan antarmuka menggunakan kuesioner System Usability Scale (SUS)
```

---

## 9. Daftar Pustaka Terverifikasi (Gaya IEEE)

Daftar pustaka inti disusun berdasarkan metadata resmi yang terverifikasi per 06 November 2026:

```text
[1] Y. Christian and Kelvin, "RANCANG BANGUN APLIKASI KURSUS ONLINE BERBASIS WEB DENGAN SISTEM REKOMENDASI METODE CONTENT-BASED FILTERING," Rabit : Jurnal Teknologi dan Sistem Informasi Univrab, vol. 7, no. 1, pp. 23–36, Jan. 2022, doi: 10.36341/rabit.v7i1.2181.
[2] A. Chanaa and N. El Faddouli, "Prerequisites-based course recommendation: recommending learning objects using concept prerequisites and metadata matching," Smart Learning Environments, vol. 11, no. 1, art. 16, pp. 1–24, May 2024, doi: 10.1186/s40561-024-00301-0.
[3] F. Maspiyanti, J. Gatc, S. R. C. Nursari, and A. Murtako, "Course Timetabling using Genetic Algorithm and Fuzzy Cross-Over," JOIV : International Journal on Informatics Visualization, vol. 9, no. 5, p. 2133, Sep. 2025, doi: 10.62527/joiv.9.5.3196.
[4] M. R. A. Prayoga and Suhirman, "Integrated Payment System to Improve Financial Management Using Payment Gateway," INOVTEK Polbeng - Seri Informatika, vol. 9, no. 2, pp. 727–739, Oct. 2024, doi: 10.35314/yjtjrn52.
[5] K. Najmani, E. H. Benlahmar, N. Sael, and A. Zellou, "A Systematic Literature Review on Recommender Systems for MOOCs," Ingénierie des systèmes d information, vol. 27, no. 6, pp. 895–902, Dec. 2022, doi: 10.18280/isi.270605.
```
