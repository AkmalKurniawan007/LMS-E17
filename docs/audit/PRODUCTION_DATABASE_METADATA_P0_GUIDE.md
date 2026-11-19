# Panduan Eksekusi Inspeksi Metadata Database Produksi (P0)

**Status Dokumen**: **DITERIMA SUMBER/OFFLINE UNTUK PENGAMBILAN METADATA TERBATAS**; **NOT ENGINE-VALIDATED / TIDAK ADA PENILAIAN PRODUKSI DILAKUKAN SAAT INI / BELUM ADA SQL DIJALANKAN OLEH AGEN**. **Handoff saat ini: pengguna boleh menjalankan Langkah 1 setelah memverifikasi proyek; Langkah 2 masih menunggu review hasil identitas dan persetujuan terpisah.**  
**Sasaran Lingkungan**: Proyek Supabase **Produksi** (PostgreSQL 17.x, mayor 17)  
**Lingkup Tugas**: Paket P0 — Snapshot Metadata Read-Only Sistem Database (Langkah 1: Identitas & Langkah 2: Katalog Sistem)  
**Berkas Kueri**:
- Langkah 1: `docs/audit/PRODUCTION_DATABASE_IDENTITY_METADATA_P0.sql`
- Langkah 2: `docs/audit/PRODUCTION_DATABASE_CATALOG_METADATA_P0.sql`

---

## 1. Peringatan Kritis, Batasan Keamanan & Prinsip Kerja

1. **Belum Ada SQL Dijalankan & Belum Ada Penilaian Keamanan Produksi**:
   Agen **TIDAK menjalankan SQL** dan belum menerima hasil pemeriksaan produksi. Paket telah ditinjau pada sumber dan tes offline, **bukan** melalui mesin PostgreSQL. Pengguna dapat menjalankan **Langkah 1 saja** secara manual mengikuti batasan panduan ini; Langkah 2 belum boleh dijalankan sampai hasil identitas ditinjau dan disetujui. Paket ini **BUKAN** penilaian keamanan produksi (*no production assessment yet*), **BUKAN** verifikasi siap rilis (*no release readiness*), dan **BUKAN** jaminan kelayakan deploy. Tidak ada izin koneksi/eksekusi SQL oleh agen.
2. **Mesin PostgreSQL Belum Divalidasi Runtime (Not Engine-Validated)**:
   Kueri disusun dan diuji secara statis offline tanpa parser/mesin PostgreSQL live. Sifat *read-only* dihasilkan secara struktural melalui penelaahan kode (*safe-by-reviewed-structure*, single SELECT terhadap katalog bawaan tanpa DDL/DML/state change), **BUKAN** pembuktian mode transaksi READ ONLY oleh server (*server READONLY mode*).
3. **Nama Database `postgres` Bukan Bukti Identitas Proyek**:
   Pada seluruh kluster Supabase default, nama database internal adalah `postgres`. Oleh karena itu, **nama database `postgres` saja TIDAK MEMBUKTIKAN identitas proyek Supabase produksi!** Pengguna wajib memverifikasi secara visual pada URL browser dan bilah navigasi atas dashboard Supabase bahwa *Reference ID* proyek yang aktif benar-benar proyek **Produksi**, bukan *staging*, *development*, atau proyek lain.
4. **Prasyarat Wajib Versi Mayor PostgreSQL 17 (170000 <= server_version_num < 180000)**:
   Kueri Langkah 2 mengandalkan struktur katalog PostgreSQL 17 (seperti `indnullsnotdistinct`, `inherit_option`/`set_option` pada `pg_auth_members`, dan `prosqlbody`). Kueri Langkah 1 memeriksa versi server secara eksplisit melalui jendela mayor PostgreSQL 17 yang didukung: `(server_version_num >= 170000 AND server_version_num < 180000)`. Jika versi mesin database berada di bawah 17 (`INCOMPATIBLE_BELOW_PG17`) atau versi masa depan 18 ke atas (`UNSUPPORTED_FUTURE_PG18_PLUS`), eksekusi **HARUS SEGERA DIHENTIKAN**. Pemeriksaan pada kueri Langkah 1 tidak membuat kueri Langkah 2 otomatis dapat diparse pada PostgreSQL versi lain.
5. **Kerahasiaan Metadata Internal, String Sensitif & Larangan Kredensial**:
   Meskipun kueri ini **sama sekali tidak membaca baris data operasional pengguna** (`public.*`, `auth.users`, `storage.objects`, dsb.), metadata yang dihasilkan memuat nama objek internal, konfigurasi enum, label tipe data, dan nilai `search_path` yang berpotensi memuat string sensitif. **Tidak ada klaim bahwa metadata dijamin bebas rahasia (*no guaranteed secret-free claim*)**; hasil ekspor bersifat privat dan **DILARANG** diunggah ke repositori publik.
   **JANGAN PERNAH** menyertakan berkas `.env`, kata sandi koneksi psql, token JWT, atau Supabase `service_role` key saat menyerahkan laporan atau hasil ekspor.
6. **Izin Eksplisit Pembacaan Berkas Ekspor (Anti-Scanning)**:
   Koordinator dan agen **TIDAK AKAN** memindai direktori `Downloads` atau folder lokal pengguna secara otomatis. Koordinator akan meminta secara eksplisit path lokasi berkas ekspor beserta izin pembacaan dari pengguna sebelum berkas tersebut dibuka.

---

## 2. Prosedur Eksekusi Berjenjang Dua Tahap (Two-Stage Gated Execution)

Eksekusi dilakukan dalam **dua tahap terpisah yang terikat (*bounded*)**. Pengguna **DILARANG** menjalankan Langkah 2 sebelum Langkah 1 dieksekusi, ditinjau, dan disetujui koordinator.

```
+--------------------------------------------------------------------------------+
| TAHAP 1: EKSEKUSI IDENTITAS & VERSI (File 1)                                   |
| docs/audit/PRODUCTION_DATABASE_IDENTITY_METADATA_P0.sql                       |
+--------------------------------------------------------------------------------+
                                       |
                                       v
               +-----------------------------------------------+
               | TITIK HENTI WAJIB (MANDATORY GATE):           |
               | - Proyek bukan produksi?         --> STOP!    |
               | - is_supported_pg17 = false?     --> STOP!    |
               | - status != COMPATIBLE_PG17?     --> STOP!    |
               | - Error PostgreSQL?              --> STOP!    |
               | - Hasil terpotong browser?       --> STOP!    |
               +-----------------------------------------------+
                                       |
                       (Jika LOLOS & DISETUJUI KOORDINATOR)
                                       v
+--------------------------------------------------------------------------------+
| TAHAP 2: EKSEKUSI KATALOG METADATA (File 2)                                    |
| docs/audit/PRODUCTION_DATABASE_CATALOG_METADATA_P0.sql                        |
| (Hanya waktu beban rendah / off-peak, tanpa DDL konkuren, no zero-impact claim)|
+--------------------------------------------------------------------------------+
```

### Tahap 1: Eksekusi Kueri Identitas & Versi (Langkah 1)

1. Buka browser web dan masuk ke [Dashboard Supabase](https://supabase.com/dashboard).
2. Pilih organisasi dan proyek **Produksi** Anda.
3. Verifikasi secara manual pada URL bilah peramban bahwa *project ref* sesuai dengan proyek produksi target.
4. Klik menu **SQL Editor** di bilah kiri, lalu klik **+ New query**.
5. Buka berkas lokal: `docs/audit/PRODUCTION_DATABASE_IDENTITY_METADATA_P0.sql`.
6. Salin seluruh isi berkas tersebut (`Ctrl+A`, `Ctrl+C` / `Cmd+A`, `Cmd+C`) dan tempelkan ke SQL Editor Supabase.
7. Pastikan tidak ada teks lain atau perintah migrasi terpilih. Jalankan saat beban rendah; kueri katalog tetap memerlukan sumber daya dan bukan jaminan nol dampak. Klik tombol **Run** (atau pintasan `Ctrl+Enter` / `Cmd+Enter`).
8. Periksa hasil yang tampil pada panel bawah:
   - Mengembalikan tepat **1 baris**.
   - Nama kolom tunggal: **`identity_payload`**.
   - Kolom memuat JSON dengan properti `meta`, `roles_check`, dan `migration_tracking_catalog`.
9. **TITIK HENTI WAJIB (MANDATORY STOP)**:
   - Periksa field `meta.is_supported_pg17` dan `meta.pg17_compatibility_status`.
   - Hanya boolean **`true`** pada `is_supported_pg17` dan string tepat **`COMPATIBLE_PG17`** pada `pg17_compatibility_status` yang memenuhi syarat versi. Jika salah satu field hilang, bertipe salah, `null`, `false`, atau memiliki nilai/status lain (termasuk `INCOMPATIBLE_BELOW_PG17` dan `UNSUPPORTED_FUTURE_PG18_PLUS`), **SEGERA BERHENTI (STOP)**. Lolos versi tetap bukan persetujuan otomatis Langkah 2.
   - **JIKA** target proyek ternyata bukan proyek produksi target yang benar, **SEGERA BERHENTI (STOP)**.
   - **JIKA** kueri menghasilkan pesan kesalahan (*error*), **SEGERA BERHENTI (STOP)**.
   - **JIKA** isi JSON terpotong oleh tampilan browser, lakukan ekspor utuh (lihat Bagian 3).
   - **DILARANG KERAS** melanjutkan ke Tahap 2 secara otomatis tanpa konfirmasi dan persetujuan eksplisit dari koordinator!

### Tahap 2: Eksekusi Kueri Katalog Metadata (Langkah 2 - Hanya Setelah Persetujuan)

Setelah koordinator meninjau hasil identitas Tahap 1 dan memberikan izin tertulis:
1. Pilih waktu eksekusi saat **beban sistem rendah (*off-peak hours*)** dan pastikan **tidak ada migrasi, DDL, atau deployment konkuren** yang sedang berjalan.
   *Catatan*: Meskipun kueri berstruktur *read-only* tanpa kunci mutasi eksklusif, kueri membaca katalog sistem PostgreSQL; **TIDAK ADA JAMINAN NOL DAMPAK (*no zero-impact guarantee*)** pada database produksi yang sedang aktif melayani trafik.
2. Buka tab baru di **SQL Editor** pada proyek produksi yang sama.
3. Buka berkas lokal: `docs/audit/PRODUCTION_DATABASE_CATALOG_METADATA_P0.sql`.
4. Salin seluruh isi berkas dan tempelkan ke SQL Editor Supabase.
5. Jalankan kueri (**Run**).
6. Periksa panel hasil:
   - Kueri harus mengembalikan tepat **1 baris**.
   - Nama kolom tunggal yang dihasilkan adalah **`audit_payload`**.
   - Kolom bertipe `jsonb` yang memuat struktur lengkap: `meta`, `counts`, `expected_schemas`, `expected_roles`, `schemas`, `extensions`, `roles`, `role_memberships`, `relations`, `columns`, `enums`, `domains_and_custom_types`, `constraints`, `indexes`, `policies`, `schema_privileges`, `relation_privileges`, `routine_privileges`, `default_acls`, `routines`, `triggers`, `rules`.

---

## 3. Pedoman Ekspor Berkas Utuh & Pencegahan Pemotongan (Anti-Truncation)

Payload hasil audit berukuran besar sehingga tampilan antarmuka tabel (*grid view*) browser Supabase memiliki **risiko pemotongan teks (*potential UI truncation*)**. Salinan manual dari kisi browser mungkin tidak lengkap (*may be incomplete*).

1. **Hindari Menyalin Teks Sel Langsung dari Kisi Browser**:
   Browser sering memotong isi sel yang panjang atau menampilkan elipsis (`...`). Salinan teks langsung berisiko terpotong atau rusak.
2. **Dilarang Menggunakan Tangkapan Layar (*Screenshot*)**:
   Tangkapan layar tabel browser bukan bukti inspeksi metadata yang valid dan tidak dapat di-parse secara terstruktur.
3. **Wajib Menggunakan Fitur Ekspor Bawaan**:
   - Klik tombol **Export** pada panel hasil SQL Editor Supabase.
   - Pilih opsi **Export to CSV** (atau **Download JSON** jika tersedia).
4. **Penyimpanan di Luar Repositori Git**:
   Simpan berkas hasil unduhan pada direktori lokal privat di luar repositori proyek (contoh: `/tmp/prod_metadata_p0_identity.csv` atau folder privat lokal pengguna yang aman). Jangan pernah menyimpan atau menaruh berkas ekspor ke dalam repositori git.
5. **Verifikasi Integritas Berkas Sebelum Laporan**:
   Pastikan berkas hasil unduhan tidak kosong dan dokumen JSON/CSV tertutup secara valid sebelum menyerahkan lokasinya kepada koordinator.

---

## 4. Protokol Penanganan Kendala & Kondisi Darurat (Fail-Safe)

Jika terjadi kendala, timeout, atau pesan error selama eksekusi:

1. **Batalkan dan Hentikan Eksekusi (Cancel / STOP on Error)**:
   Jangan mencoba mengeksekusi berulang kali tanpa analisis penyebab.
2. **Dilarang Menaikkan Hak Akses (Grant) Mandiri**:
   Jika muncul pesan penolakan hak akses (*permission denied*), **JANGAN** mengubah hak akses peran database atau memberikan hak SUPERUSER / bypass RLS secara manual.
3. **Dilarang Mematikan RLS**:
   **DILARANG KERAS** mengeksekusi perintah `ALTER TABLE ... DISABLE ROW LEVEL SECURITY;`.
4. **Dilarang Menjalankan Draf Migrasi Lama**:
   Seluruh berkas migrasi `20261019000004` hingga `20261019000012`, preflight, maupun skrip fixture konsolidasi tetap berstatus **DRAF JANGAN DIJALANKAN (DO NOT RUN)**. Terjadinya kegagalan pada kueri metadata P0 tidak boleh memicu eksekusi migrasi yang belum diotorisasi.
5. **Pelaporan**:
   Salin teks pesan kesalahan PostgreSQL apa adanya (pastikan tidak memuat kredensial, kunci rahasia, atau IP privat) dan serahkan kepada koordinator untuk dianalisis.

---

## 5. Batasan Teknis & Cakupan Apa yang Dapat / Tidak Dapat Disimpulkan

Pengguna dan tim teknis wajib memahami batasan ketat dari paket metadata P0:

1. **Sifat Sidik Jari Hash vs Bukti Semantik**:
   - Hash MD5 pada `prosrc` adalah **sidik jari teks sumber rutin mentah (*raw routine source text fingerprint*)**.
   - Hash MD5 pada `prosqlbody` dan ekspresi bawaan (`conbin`, `adbin`, `polqual`, `polwithcheck`, `indexprs`, `indpred`, `tgqual`, `ev_qual`, `ev_action`) adalah **representasi teks serialisasi internal pohon node (`pg_node_tree`)**.
   - **TIDAK SEMUA HASH MERUPAKAN STRUKTURAL AST**, dan hash MD5 **BUKAN** bukti kriptografis maupun verifikasi logika semantik bisnis. Logika badan fungsi tidak dapat diverifikasi hanya dari kecocokan hash; *targeted definition review* terpisah tetap diperlukan di masa mendatang.
2. **Metadata Kluster-Global vs Objek Empat Skema Sasaran**:
   - Inventaris objek tabel, kolom, view, constraint, indeks, policy, trigger, dan rule dibatasi secara ketat pada empat skema target: `public`, `auth`, `storage`, dan `supabase_migrations`.
   - Objek seperti peran (`roles`), keanggotaan peran (`role_memberships`), ekstensi database (`extensions`), dan default privilege ber-namespace `GLOBAL` bersumber dari katalog kluster/database global, di luar batasan empat skema tersebut.
3. **Batasan Pengecekan Hak Akses Efektif**:
   - Kolom boolean hak akses efektif (`can_select`, `can_insert`, `can_usage`, dsb.) hanya memeriksa peran target (`anon`, `authenticated`, `service_role`) terhadap daftar hak bawaan spesifik yang diproyeksikan.
   - Pengecekan ini **BUKAN atestasi hak lengkap** (misalnya hak `MAINTAIN` PostgreSQL 17 tidak diproyeksikan) dan **TIDAK mencakup evaluasi grafik `SET ROLE` rekursif penuh**.
4. **Baris Riwayat Migrasi (`schema_migrations`) Tidak Dibaca pada P0**:
   - Kueri P0 **hanya menginventarisasi metadata katalog objek** (keberadaan skema `supabase_migrations`, keberadaan relasi `schema_migrations`, dan daftar kolomnya dari `pg_attribute`).
   - **Baris data riwayat migrasi (version, name, statements) TIDAK DIBACA** pada paket ini.
   - *Alasan Teknis*: Kueri statis SQL yang mencoba membaca tabel `supabase_migrations.schema_migrations` menggunakan klausa `CASE` atau filter kondisional akan tetap gagal diparse (*parse error*) oleh PostgreSQL jika tabel tersebut belum ada di database. Sistem tidak menggunakan dynamic SQL (`EXECUTE`) atau blok `DO` imperatif demi menjaga sifat *pure single SELECT read-only*. Pembacaan baris riwayat migrasi yang aman akan dirancang secara terpisah dan terikat (*bounded*) setelah keberadaan relasi dan tipe kolom terverifikasi pada P0.
   - Payload pernyataan SQL (*statements*) pada migrasi tidak diekspor.
5. **Ketiadaan Skema Migrasi Bukan Bukti Belum Pernah Ada Migrasi**:
   Jika skema `supabase_migrations` atau tabel `schema_migrations` tidak ditemukan di katalog, hal tersebut **BUKAN BUKTI** bahwa database belum pernah dimigrasi. Migrasi mungkin diterapkan manual melalui SQL Editor, menggunakan skema kustom, atau alat migrasi pihak ketiga.
6. **Hal-hal yang TETAP TIDAK DIKETAHUI dari Snapshot P0**:
   Snapshot katalog P0 **TIDAK MEMBUKTIKAN**:
   - Penolakan akses baris riil (*row-level RLS denial*) melalui token REST JWT aktual di lapisan antarmuka Supabase;
   - Konfigurasi kebijakan keamanan bucket fisik Supabase Storage;
   - Kualitas, integritas, atau konsistensi baris data operasional produksi;
   - Ketahanan sistem terhadap *race condition*, konkurensi transaksi tinggi, atau penguncian tabel (*table locks*);
   - Prosedur pencadangan (*backup*) dan pemulihan bencana (*disaster recovery*).
7. **Tidak Ada Izin Deployment atau Penerapan Migrasi Saat Ini**:
   Paket ini terbatas pada penyiapan dan review kueri inspeksi read-only serta handoff Langkah 1 kepada pengguna. Ini bukan persetujuan menerapkan migrasi atau merilis perubahan ke produksi.

---

## 6. Catatan Review, Pengujian, dan Atribusi

- Coder `coder-prod-db-metadata-p0` (`nine-router/pi`) menyusun empat artefak dan memperbaikinya melalui tiga pengajuan. Pengajuan pertama dan kedua tidak diterima meskipun tes bawaannya lulus; hasil gagal tetap dicatat, bukan diubah menjadi lulus.
- OpenAI meninjau seluruh sumber, diff katalog terhadap DB-A1, dan tes; menjalankan probe independen; kemudian melengkapi kekurangan lokal pada tes tuple hak akses beserta mutannya, serta menyelaraskan komentar/status/panduan. Tidak ada perubahan langsung OpenAI pada logika SQL pengambilan metadata selain literal status hasil identitas.
- Verifikasi akhir: `node --test tests/production-database-metadata-p0.test.cjs` **65 PASS = 5 parent + 60 child**; `node --test tests/staging-database-metadata-audit.test.cjs` **51 PASS = 7 parent + 44 child**; **60 entri probe independen PASS = 15 + 23 + 22**. Total ini mencakup pengujian yang saling tumpang tindih, bukan jumlah skenario database unik atau jumlah assertion.
- Probe awal 15 entri menghasilkan **4 PASS / 11 FAIL**; probe tambahan tahap kedua 23 entri menghasilkan **17 PASS / 6 FAIL**; probe tuple sebelum koreksi lokal menghasilkan **9 PASS / 13 FAIL**. Log gagal dipertahankan bersama rerun terakhir.
- Tes berupa pemeriksaan statis terbatas atas kueri yang diberikan dan mutasi teks di memori; **bukan parser SQL umum, validasi sintaks oleh PostgreSQL, sandbox OS, atau bukti keamanan runtime**. Tidak ada SQL/parser/mesin database, koneksi produksi, migrasi, deploy, browser/E2E, build, lint, atau typecheck yang dijalankan.
- Pembandingan pelestarian menggunakan snapshot baru **365 berkas terpilih saat tugas dimulai**, bukan git HEAD atau bukti historis M1. Sebanyak 363 tetap identik dan hanya dua dokumen koordinasi berubah; empat artefak P0 baru ditambahkan. Ini bukan atestasi seluruh tree, `.env`, data privat, atau cache. Arsip `/tmp` historis M1 tidak tersedia dan tidak direkonstruksi sebagai bukti asli.
- Hasil ekspor produksi belum diterima/dibaca. Setelah menyimpan ekspor utuh di luar repositori, berikan **lokasi berkas yang spesifik dan izin membacanya**; agen tidak memindai Downloads secara otomatis. Semua migrasi 000004–000012 tetap **DRAFT / JANGAN DIJALANKAN**.
