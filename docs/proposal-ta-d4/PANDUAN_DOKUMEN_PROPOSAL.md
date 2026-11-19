# Dokumentasi dan Bahan Proposal Tugas Akhir D4 Teknik Informatika: E17 Course Platform

> **Status Dokumen**: Draf Usulan Akademik & Handoff Teknis  
> **Target Program Studi**: Diploma IV (D4) Teknik Informatika, Universitas Harkat Negeri, Kota Tegal  
> **Basis Acuan Pedoman Historis**: Buku Pedoman Tugas Akhir Prodi D IV Teknik Informatika PHB (Revisi 3, 10 September 2020) — *rujukan aturan format dan penomoran 1 s.d. 8; konfirmasi pedoman terkini program studi Universitas Harkat Negeri masih pending*  
> **Basis Teknis Sistem**: Repositori Sumber E17 Course (Next.js 16 App Router, React 19, Supabase SSR/PostgreSQL)  

---

## 1. Peta Dokumen

Folder `docs/proposal-ta-d4/` berisi lima dokumen utama terstruktur yang dirancang untuk dua tujuan utama:
1. Menyediakan bahan usulan Tugas Akhir (TA) Sarjana Terapan (S.Tr.Kom) yang patuh terhadap pedoman institusi.
2. Menyediakan catatan rekayasa perangkat lunak (*project dossier*) yang komprehensif bagi pengembang atau agen kecerdasan buatan (AI) lanjutan tanpa halusinasi fakta.

```text
docs/proposal-ta-d4/
├── README.md                 <- Peta panduan, batas bukti, checklist data, dan guardrails AI
├── PEDOMAN_DAN_RENCANA.md    <- Pemetaan Buku Pedoman, pemisahan institusi, komparasi proposal vs laporan, dan rencana kerja
├── BAHAN_PROPOSAL.md         <- Naskah akademik draf proposal TA D4 (Format Bernomor 1 s.d. 8, fokus Asisten Pelaporan)
├── DOSSIER_PROYEK_UNTUK_AI.md <- Sumber kebenaran teknis (Source of Truth) arsitektur & fitur codebase terkini
├── FOKUS_ASISTEN_PELAPORAN.md <- Handoff teknis substantif arsitektur asisten pelaporan, pemetaan alias, dan guardrails
├── riset-asisten-pelaporan/  <- Telaah literatur komparatif 7 artikel jurnal terverifikasi (2 Internasional, 5 Nasional)
└── riset-literatur/          <- Direktori arsip pra-studi literatur historis (opsi awal A/B/C)
```

### Hubungan Antar-Dokumen

| Dokumen | Sasaran Pembaca | Fungsi Utama | Hubungan dengan Dokumen Lain |
|---|---|---|---|
| `README.md` | Mahasiswa, Penguji, AI Agent | Orientasi awal, etika data, dan rambu-rambu integritas | Pintu gerbang utama sebelum membaca dokumen lain. |
| `PEDOMAN_DAN_RENCANA.md` | Mahasiswa, Dosen Pembimbing | Memastikan kepatuhan format akademik (angka 1 s.d. 8) dan pemisahan institusi | Menjadi dasar struktural dan tipografi bagi `BAHAN_PROPOSAL.md`. |
| `BAHAN_PROPOSAL.md` | Mahasiswa, Dosen Penilai Proposal | Draf naskah usulan penelitian terapan (fokus Asisten Pelaporan Transaksi Marketing) | Mengambil konteks sistem dari `DOSSIER_PROYEK_UNTUK_AI.md`, spesifikasi fokus dari `FOKUS_ASISTEN_PELAPORAN.md`, dan format dari `PEDOMAN_DAN_RENCANA.md`. |
| `DOSSIER_PROYEK_UNTUK_AI.md` | Software Engineer, AI Agent | Analisis statis arsitektur, basis data, API, dan batas realitas kode terkini | Dasar pembuktian klaim teknis sistem LMS E17 yang menjadi konteks platform eksisting. |
| `FOKUS_ASISTEN_PELAPORAN.md` | Software Engineer, AI Agent, Pembimbing | Handoff perancangan asisten pelaporan, kamus alias bisnis, guardrails keamanan, dan protokol evaluasi | Menjadi jembatan spesifikasi rinci untuk implementasi dan evaluasi komparatif asisten. |
| `riset-asisten-pelaporan/` | Mahasiswa, Penguji, AI Agent | Telaah komparatif 7 artikel jurnal ilmiah bertelaah sejawat terverifikasi (2 Internasional, 5 Nasional) | Menyediakan matriks komparasi, registri metadata JSON, log unduhan PDF, dan dasar empiris serta konseptual rancangan asisten pelaporan. |
| `riset-literatur/` | Peneliti, Reviewer | Arsip kajian awal literatur (Rekomendasi, Penjadwalan, Outbox) | Berstatus arsip eksplorasi historis; bukan literatur pembukti fokus asisten pelaporan. |

---

## 2. Status Draf dan Pernyataan Integritas Akademik

Dokumen dalam repositori ini berstatus **DRAF AWAL USULAN PENELITIAN DAN DOKUMENTASI TEKNIS**. Dokumen ini **BUKAN** dokumen final yang telah diseminarkan, disetujui, atau disahkan oleh Program Studi D IV Teknik Informatika Universitas Harkat Negeri, Kota Tegal.

Poin penting integritas:
1. **Status Judul & Arah Penelitian**: Arah asisten pelaporan dipilih pengguna; judul kerja yang dirumuskan untuk arah tersebut adalah: **"Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course"**. Seluruh platform LMS E17 Course (portal marketing, kasir checkout, Duitku, LMS) berkedudukan sebagai **konteks sistem yang sudah ada (*existing system*)**, bukan klaim baru dibuat dari nol. Fokus riset mandiri terpusat pada asisten pelaporan transaksi berbasis bahasa alami (*read-only*) dan panduan penggunaan aplikasi melalui RAG dokumen terkurasi. Persetujuan judul definitif tetap berada pada wewenang Dosen Pembimbing dan Tim Penilai Proposal.
2. **Status Fitur Asisten Pelaporan**: Seluruh komponen asisten pelaporan (ekstraksi intent, function calling, agregasi deterministik SQL, pelacak audit/drill-down, dan RAG panduan) **BELUM DIIMPLEMENTASIKAN DAN BELUM DIEVALUASI** pada basis kode LMS E17 Course. Segala rancangan dalam proposal ini berstatus usulan penelitian terapan masa depan, bukan laporan sistem yang telah beroperasi.
3. **Status Kontribusi & Kepemilikan Kode**: Repositori E17 Course saat ini telah memuat basis kode awal (*existing codebase*). Namun demikian, riwayat kepemilikan, pembagian tugas terdahulu, maupun apakah mahasiswa merupakan bagian dari pengembang kode sebelumnya belum dikonfirmasi secara administratif. Oleh karena itu, batasan kontribusi mandiri difokuskan pada perancangan, implementasi, dan pengujian empiris asisten pelaporan transaksi.
4. **Bukan Pengganti Verifikasi Lapangan**: Contoh pertanyaan pengguna (misal: *"berapa yang pemasukan bulan ini?"*, *"berapa banyak yang masuk paket 3?"*, *"gimana cara melihat data yang lama?"*) adalah masukan riil pengguna yang mendasari perancangan. Namun mahasiswa tetap wajib melakukan konfirmasi lapangan dengan pengelola operasional E17 Course untuk memvalidasi definisi bisnis kanonikal.

---

## 3. Urutan Membaca yang Disarankan

Untuk memahami dokumen ini secara runut, disarankan membaca dengan urutan berikut:

```text
[1. README.md] 
       │
       ▼
[2. PEDOMAN_DAN_RENCANA.md]  --> Memahami aturan format A4, margin 4-4-3-3, spasi 1.5,
       │                         jilid buffalo coklat tua, dan sistematika angka 1 s.d. 8.
       ▼
[3. DOSSIER_PROYEK_UNTUK_AI.md] --> Memahami kondisi riil kode eksisting: tabel, RPC, route,
       │                            alur Duitku, tier, LMS, dan batas implementasi.
       ▼
[4. FOKUS_ASISTEN_PELAPORAN.md] --> Memahami spesifikasi rancangan asisten pelaporan, kamus alias
       │                            (Junior/Senior/Expert vs tier kode), guardrails, dan evaluasi.
       ▼
[5. BAHAN_PROPOSAL.md]       --> Membaca draf naskah usulan penelitian terapan D4
                                 (7 sumber tersedia; perlu melengkapi identitas, review pembimbing, & kalender).
```

---

## 4. Batas Bukti (*Evidence Boundaries*)

Semua klaim teknis dan fungsional dalam dokumen ini terikat pada batasan bukti berikut:

1. **Inspeksi Statis vs Pengujian Runtime**:
   - Analisis dalam berkas ini bersumber dari inspeksi statis berkas kode JavaScript/TypeScript (`src/app/`, `src/lib/`), deklarasi SQL (`supabase/`, `docs/staging/`), berkas audit historis, dan spesifikasi ketergantungan (`package.json`).
   - Keberadaan sebuah fungsi, antarmuka halaman, atau berkas rute **bukan bukti bahwa fungsi tersebut telah berhasil dijalankan atau lolos pengujian tanpa galat pada lingkungan produksi aktif**.
2. **Skema Repositori vs Basis Data Aktif**:
   - Berkas `supabase/e17.sql` dan naskah migrasi di repositori memuat struktur historis dan draf.
   - Sesi kerja ini tidak melakukan koneksi maupun inspeksi langsung ke basis data aktif (staging maupun produksi). Dengan demikian, **status penyebaran (*deployment*) skema pada basis data aktif saat ini TIDAK DIKETAHUI**.
   - Catatan historis, misalnya `docs/audit/MARKETING_PRODUCTION_INITIAL_METADATA_2026_11_04.md` bertanggal 4 November 2026, hanya menjelaskan ruang lingkup pemeriksaan pada waktu tersebut. Baca isi dan batas sumbernya sebelum mengambil kesimpulan; jangan menganggapnya sebagai keadaan database saat ini.
   - Fungsi penyelesaian pesanan Duitku yang tercermin pada `src/lib/payments/duitku-fulfillment.server.ts` dan pemanggilan RPC `settle_duitku_invoice_v1` merupakan kontrak kode level aplikasi dan pengujian unit offline, bukan bukti bahwa fungsi basis data tersebut sudah beroperasi di lingkungan langsung.
3. **Pemisahan Catatan Historis**:
   - Dokumen seperti `LAPORAN_PROYEK.md`, `SYSTEM_ANALYSIS.md`, dan beberapa catatan audit di folder `docs/audit/` mencerminkan kondisi titik waktu lampau (*checkpoints*).
   - Temuan lama (seperti ketiadaan otorisasi admin pada `updateOrderStatus`) telah diperbaiki pada kode terkini (`src/app/(lms)/(dashboard)/admin/marketing/actions.ts:593`). Dokumen ini menyajikan status terkini dan tidak mengulang temuan yang telah terselesaikan sebagai masalah aktif.

---

## 5. Checklist Data yang Belum Tersedia

Pengguna/mahasiswa wajib melengkapi data berikut sebelum proposal diajukan ke seminar:

- [ ] **Identitas Mahasiswa Definitif**: Nama lengkap, Nomor Induk Mahasiswa (NIM), dan kelas mahasiswa bersangkutan.
- [ ] **Identitas Dosen Pembimbing & Penilai**: Nama lengkap beserta gelar akademik dan NIPY dari Dosen Penilai I, Penilai II, serta Dosen Pembimbing yang ditunjuk program studi.
- [ ] **Konfirmasi Aturan Institusi Terbaru**: Memastikan kepada pihak pengelola TA D4 Universitas Harkat Negeri, Kota Tegal apakah terdapat pedoman penulisan terbaru yang memperbarui acuan historis revisi 3 (10 September 2020).
- [ ] **Validasi Pemetaan Taksonomi Paket Bisnis**: Menyelaraskan kosa kata bisnis pengguna (*Paket 1 / Junior*, *Paket 2 / Senior*, *Paket 3 / Expert*) dengan tier kanonikal kode (`junior`, `expert`, `complete`, `bootcamp`) bersama pengelola E17 Course.
- [x] **Tujuh Artikel Jurnal Terkait Asisten Pelaporan**: Telah dihimpun, diunduh naskah lengkapnya, dan diverifikasi sebanyak 7 artikel jurnal ilmiah bertelaah sejawat (2 internasional, 5 nasional) jendela 6 November 2021–6 November 2026 pada direktori `riset-asisten-pelaporan/` (target pengguna 7 sumber tercapai; minimum dua penelitian terkait berasal dari pedoman historis 2020, bukan verifikasi ketentuan kampus saat ini; tanpa asumsi indeksasi SINTA/Scopus). Tetap memerlukan telaah kritis mandiri dan persetujuan dosen pembimbing.
- [ ] **Spesifikasi Perangkat Keras Pengujian**: Spesifikasi riil komputer kerja yang digunakan mahasiswa untuk pengembangan dan pengujian lokal.
- [ ] **Persetujuan Pembimbing Terhadap Metodologi**: Kesepakatan formal mengenai usulan metodologi penelitian terapan (pendekatan iteratif / prototyping terarah) serta batas evaluasi komparatif asisten terhadap alur manual dashboard.

---

## 6. Panduan Khusus Bagi Asisten Kecerdasan Buatan (AI Guardrails)

**Batas peninjauan:** Dossier adalah peta hasil inspeksi statis, bukan audit menyeluruh atau jaminan semua kolom, constraint, dan alur telah diverifikasi. Rujukan path sudah diperiksa keberadaannya, tetapi sebelum menulis proposal final AI perlu membaca kembali sumber yang relevan. Berkas Markdown belum menerapkan ukuran kertas, margin, font, penomoran halaman, dan tata letak cetak; pengaturan itu dilakukan ketika dipindahkan ke Word atau pengolah dokumen.

Bagi LLM atau AI Agent yang membaca, memperbarui, atau mengekstraksi dokumen dalam repositori ini, patuhi aturan mutlak berikut:

1. **Dilarang Menghasilkan Sitasi Fiktif (*No Fake Citations*)**:
   - Jangan membuat nama pengarang, judul makalah, nama konferensi/jurnal, atau DOI palsu untuk memenuhi syarat minimal 2 penelitian lima tahun terakhir.
   - Jika referensi belum diverifikasi oleh mahasiswa, biarkan dalam bentuk template pencarian atau protokol literatur terbuka.
2. **Dilarang Menyamakan Dokumen Repositori dengan Literatur Akademik**:
   - Berkas repositori internal (`PRD_E17_Course_v1_4.md`, `SYSTEM_ANALYSIS.md`, manual Next.js) adalah referensi teknis sistem, **bukan** pustaka primer yang memenuhi syarat 2 jurnal ilmiah terkini pada Bab Tinjauan Pustaka.
3. **Dilarang Membuat Klaim Keberhasilan Fungsional Palsu**:
   - Jangan menuliskan persentase kelulusan, skor kepuasan SUS (*System Usability Scale*), metrik konversi pemasaran, atau pernyataan sertifikasi keamanan resmi nasional (misal: "telah terakreditasi BNSP" atau "lolos uji penetrasi ISO 27001") tanpa bukti sertifikat atau data instrumen faktual.
4. **Dilarang Mengarang Identitas Institusi atau Pengguna**:
   - Gunakan selalu penanda placeholder `[Nama Mahasiswa]`, `[NIM]`, `[Nama Penilai I, Gelar]`, `[Nama Penilai II, Gelar]`, dan `[NIPY]`.
   - Nama institusi untuk naskah dokumen saat ini adalah **Program Studi D IV Teknik Informatika, Universitas Harkat Negeri, Kota Tegal** (catatan: nama ini tidak diklaim diverifikasi secara legal daring). Nama Politeknik Harapan Bersama hanya digunakan dalam konteks rujukan bibliografi/historis buku pedoman 2020.
5. **Bedakan Status Fitur Eksisting vs Fitur Usulan Asisten**:
   - Kodebase E17 Course saat ini telah memuat portal marketing, kasir checkout, webhook Duitku, dan LMS dengan berbagai tingkatan kematangan (seperti kuis reguler client-side vs kuis BNSP server-side).
   - Fitur **Asisten Pelaporan Transaksi Bahasa Alami dan Panduan RAG sama sekali belum diimplementasikan** pada kodebase. Jangan menuliskan seolah-olah asisten pelaporan sudah berfungsi atau telah diuji coba.
