# Riset Literatur & Pilihan Pembeda Skripsi D4 LMS E17 (Arsip Pra-Studi)

> **STATUS DOKUMEN & ARAH FOKUS TERKINI (06 November 2026)**:
> 1. Dokumen ini merupakan **arsip kajian pra-studi pustaka awal** (*archival preliminary review*) yang mengevaluasi literatur internet per 06 November 2026.
> 2. **Kandidat A, B, C, serta eksplorasi antara (kuis otomatis & sertifikat blockchain) di dalam dokumen ini berstatus ARSIP HISTORIS dan BUKAN topik yang dipilih**.
> 3. **Arah Fokus Terpilih (Kesepakatan Terkini)**: Arah penelitian tugas akhir yang disepakati bersama pengguna adalah: **Pengembangan dan Evaluasi Asisten Pelaporan Transaksi Marketing Berbasis Bahasa Alami dengan Keterlacakan Data pada LMS E17 Course**. Topik ini berfokus pada asisten pelaporan transaksi pemasaran berbasis bahasa alami yang read-only dan panduan penggunaan aplikasi berbasis RAG berizin, di atas platform LMS E17 Course yang sudah ada. Seluruh fitur asisten pelaporan ini **belum diimplementasikan dan belum dievaluasi**.
> 4. **Status Tinjauan Pustaka untuk Fokus Terpilih**: Pustaka forensik dalam arsip ini (R01 s.d. R08) merupakan bukti historis opsi awal dan **tidak dihitung** sebagai literatur fokus asisten pelaporan. Telaah literatur terverifikasi untuk asisten pelaporan transaksi kini telah tersedia pada direktori baru [riset-asisten-pelaporan/](../riset-asisten-pelaporan/README.md) mencakup 7 artikel jurnal (termasuk satu kerangka konseptual) (2 internasional, 5 nasional).
> 5. **Status Data Historis**: Dataset historis peserta maupun transaksi produksi tidak diaudit dan tidak diakses dalam lingkup penelitian ini; evaluasi asisten dirancang berbasis data uji sintetis terisolasi.

---

## 1. Peta Navigasi Dokumen

| Berkas | Deskripsi Utama |
|---|---|
| [`RISET_DAN_PILIHAN_PEMBEDA.md`](./RISET_DAN_PILIHAN_PEMBEDA.md) | Arsip analisis pra-studi: formulasi masalah tanpa data historis, evaluasi kritis Crossref API, komparasi 5 pustaka inti (R01, R02, R03, R04, R08) + 3 kandidat sekunder (R05, R06, R07), pembedahan 3 opsi awal (A: Rekomendasi Modul & DAG Prasyarat, B: Penjadwalan Mentoring CSP/CP-SAT, C: Keandalan Transaksi Outbox Duitku), matriks *trade-off*, catatan status kode pembayaran riil (HMAC-SHA256, RPC settlement), opsi judul diskusi, dan metodologi riset terapan kondisional. |
| [`LAMPIRAN_BUKTI_LITERATUR.md`](./LAMPIRAN_BUKTI_LITERATUR.md) | Bukti audit integritas data pustaka internet per 2026-11-06: identitas lengkap DOI/penerbit, status keterbukaan akses (HTTP 200/403/404), kutipan verbatim ringkas (≤20 kata) tervalidasi skrip, batas klaim bukti, pernyataan lisensi (CC BY 4.0 vs unknown), bukti visual R02 (halaman 1 dan 18), log galat unduhan, serta rekonsiliasi manifes SHA-256. |
| [`bukti/`](./bukti/) | Direktori artefak bukti digital: berkas JSON respons Crossref API, log unduhan/landing, log pencarian tesis RSS publik (tidak relevan), berkas PDF & tangkapan halaman R02 (CC BY 4.0), teks ekstraksi R07 & R08 (CC BY 4.0), registri metadata terstruktur `sumber-terverifikasi.json`, dan berkas verifikasi `sha256sum.txt`. |

---

## 2. Struktur Direktori Bukti Mentah

```text
docs/proposal-ta-d4/riset-literatur/
├── README.md                           # Navigasi berkas & catatan status fokus terkini
├── RISET_DAN_PILIHAN_PEMBEDA.md        # Tinjauan literatur & analisis 3 opsi awal (arsip)
├── LAMPIRAN_BUKTI_LITERATUR.md         # Bukti forensik internet & audit kepustakaan
└── bukti/
    ├── crossref-penelusuran-1.json     # Respons Crossref API kueri 1, 2, 4
    ├── crossref-penelusuran-2.json     # Respons Crossref API kueri 3, 5, penanganan 429
    ├── crossref-penelusuran-slr.json   # Respons Crossref API kueri systematic review
    ├── penelusuran-tesis-rss.json      # Log pencarian Bing RSS skripsi/tesis (hasil disaring keluar)
    ├── status-unduhan.json             # Log hasil unduhan PDF HTTP (200, 403, 404)
    ├── status-landing.json             # Log akses laman arahan penerbit HTTP
    ├── sumber-terverifikasi.json       # Registri metadata terstruktur (5 inti + 3 kandidat)
    ├── sha256sum.txt                   # Manifes ringkasan kriptografis berkas bukti
    ├── R02-prerequisites-2024.pdf      # Naskah lengkap R02 (Springer CC BY 4.0)
    ├── R02-halaman-01.png              # Bukti visual halaman 1 R02 (lisensi & identitas)
    ├── R02-halaman-18.png              # Bukti visual halaman 18 R02 (Tabel 4 NDCG)
    ├── R07-landing-teks.txt            # Teks ekstraksi laman arahan OJS R07 (CC BY 4.0)
    └── R08-landing-teks.txt            # Teks ekstraksi artikel ulasan sistematis R08 (CC BY 4.0)
```

---

## 3. Batasan dan Etika Penelitian

1. **Status Ketersediaan Data Peserta**: Dataset historis peserta belum tersedia atau belum terkonfirmasi untuk penelitian skripsi ini. Basis data aktif operasional tidak diaudit atau diakses dalam lingkup penelitian ini. Seluruh usulan riset dirancang berbasis metadata kurasi modul mentor dan masukan awal mandiri (*voluntary cold-start input*), tanpa asumsi ketersediaan log aktivitas lampau.
2. **Kepatuhan Hak Cipta**: Berkas naskah lengkap atau bukti visual hanya disimpan untuk literatur yang secara tegas berlisensi terbuka resmi **Creative Commons Attribution** (CC BY 4.0), yaitu R02, R07 (laman arahan), dan R08. Sumber dengan status akses terbatas (*HTTP 403 / paywall / unknown*) dievaluasi terbatas pada metadata resmi Crossref API dan abstrak publik tanpa melanggar ketentuan penerbit.
3. **Independensi Evaluasi Forensik**: Verifikasi hash SHA-256 membuktikan bahwa berkas bukti digital identik dengan snapshot yang diunduh pada tanggal akses, bukan klaim validitas mutlak atas temuan ilmiah penulis naskah bersangkutan.
