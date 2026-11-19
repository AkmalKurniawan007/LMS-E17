# Panduan Eksekusi Audit Metadata Database Staging (DB-A1)

**Status Dokumen**: **DITERIMA UNTUK PENGAMBILAN METADATA TERBATAS** setelah review sumber dan tes offline koordinator; **NOT ENGINE-VALIDATED / DATABASE BELUM DIAUDIT**  
**Sasaran Lingkungan**: Proyek Supabase **`e17course-staging`** (PostgreSQL 17)  
**Lingkup Tugas**: Fase 1 — Penyiapan Metadata Snapshot Read-Only Katalog Sistem  
**Berkas Kueri**: `docs/audit/STAGING_DATABASE_METADATA_AUDIT.sql`

---

## 1. Peringatan Penting & Batasan Keamanan

1. **Bukan Audit Database Selesai & Belum Ada Ekspor Metadata**:
   Database **BELUM** diaudit tuntas. Kueri ini baru merupakan tahap penyiapan (Fase 1) untuk mengambil snapshot inventaris metadata struktural objek katalog sistem serta sidik jari (*fingerprint* hash MD5) dari definisi ekspresi. Snapshot Fase 1 ini **BUKAN** bukti bahwa backend telah aman atau tuntas diaudit, **BUKAN** sertifikasi keamanan produksi, dan **TIDAK** membuktikan evaluasi runtime RLS pada akses REST API, sinkronisasi Supabase Auth, atau integritas data aplikasi. Pengguna belum mengeksekusi kueri ini; ekspor metadata belum dilakukan.
2. **Mesin PostgreSQL Belum Divalidasi Runtime (Not Engine-Validated)**:
   Kueri disusun dan diperiksa secara statis offline tanpa parser/mesin database live. Sifat *read-only* dihasilkan dari struktur kueri yang ditinjau (*safe-by-reviewed-structure*, single SELECT tanpa DDL/DML), **BUKAN** penegakan mode transaksi READ ONLY oleh server (*server READONLY mode*).
3. **Identitas Database & Proyek Staging**:
   Nama database default pada sistem PostgreSQL/Supabase hampir selalu bernilai `postgres`. Oleh karena itu, **nama database `postgres` saja TIDAK MEMBUKTIKAN identitas proyek Supabase!** Pengguna wajib memeriksa secara manual pada bilah navigasi atas dashboard Supabase bahwa proyek yang aktif benar-benar **`e17course-staging`**, bukan proyek produksi atau lingkungan lain.
4. **Konfirmasi Versi PostgreSQL 17**:
   Kueri audit dirancang khusus dengan mengacu pada struktur katalog PostgreSQL 17 (misalnya ketersediaan `indnullsnotdistinct`, `inherit_option`/`set_option` pada `pg_auth_members`, dan `prosqlbody`; serta tidak menyertakan fitur masa depan seperti `conenforced` PostgreSQL 18). Pastikan server target beroperasi pada PostgreSQL 17.
5. **Privasi Metadata Internal**:
   Meskipun kueri ini **sama sekali tidak membaca data baris tabel bisnis** (`public.users`, `auth.users`, `storage.objects`, pesanan, data pembayaran, atau log audit), metadata yang diekspor tetap memuat nama objek internal, konfigurasi skema, daftar peran, dan hak akses. **Hasil ekspor bersifat privat dan DILARANG diunggah ke repositori publik.**
6. **Dilarang Menyertakan Kredensial**:
   **JANGAN PERNAH** menyertakan berkas `.env`, kredensial koneksi langsung database, kata sandi, token JWT, atau Supabase `service_role` key saat menyerahkan laporan atau hasil ekspor kepada koordinator. Kueri ini dieksekusi langsung oleh pengguna di Supabase SQL Editor tanpa membutuhkan koneksi agent DB.

---

## 2. Langkah demi Langkah Eksekusi di Supabase SQL Editor

Lakukan langkah-langkah berikut secara berurutan setelah peninjauan koordinator selesai:

### Langkah 1: Buka Dashboard & Konfirmasi Proyek
1. Buka browser web dan masuk ke [Dashboard Supabase](https://supabase.com/dashboard).
2. Pilih secara manual organisasi dan proyek: **`e17course-staging`**.
3. Periksa header dashboard dan konfirmasi bahwa nama proyek yang tertera adalah `e17course-staging`. Jangan berasumsi nama database `postgres` menjamin lingkungan staging.

### Langkah 2: Buka SQL Editor
1. Pada menu navigasi sisi kiri dashboard Supabase, klik ikon **SQL Editor**.
2. Klik tombol **+ New query** untuk membuka tab kueri kosong baru.

### Langkah 3: Masukkan Kueri Audit
1. Buka berkas kueri lokal pada repositori:
   `docs/audit/STAGING_DATABASE_METADATA_AUDIT.sql`
2. Salin seluruh isi berkas tersebut (`Ctrl+A` lalu `Ctrl+C` / `Cmd+A` lalu `Cmd+C`).
3. Tempelkan (*paste*) seluruh teks kueri ke dalam tab SQL Editor Supabase yang baru dibuat.
4. Pastikan tidak ada modifikasi manual pada kueri dan tidak ada kueri lain di dalam tab tersebut.

### Langkah 4: Jalankan Kueri (Run)
1. Klik tombol **Run** (berwarna hijau) di pojok kanan bawah editor, atau gunakan pintasan keyboard `Ctrl+Enter` (`Cmd+Enter` di macOS).
2. Tunggu kueri selesai diproses oleh database PostgreSQL staging.

### Langkah 5: Verifikasi Bentuk Hasil
1. Periksa panel hasil di bawah editor:
   - Kueri harus mengembalikan tepat **1 baris**.
   - Nama kolom tunggal yang dihasilkan adalah **`audit_payload`**.
   - Tipe data kolom adalah `jsonb` yang memuat objek JSON hierarkis utuh (berisi *root keys*: `meta`, `counts`, `expected_roles`, `schemas`, `extensions`, `roles`, `role_memberships`, `relations`, `columns`, `enums`, `domains_and_custom_types`, `constraints`, `indexes`, `policies`, `schema_privileges`, `relation_privileges`, `routine_privileges`, `default_acls`, `routines`, `triggers`, `rules`).

### Langkah 6: Ekspor Hasil Utuh (PENTING: Cegah Pemotongan / Truncation)
1. Klik tombol **Export** pada panel hasil SQL Editor Supabase.
2. Pilih opsi **Export to CSV** (atau **Download JSON** jika antarmuka dashboard Supabase menyediakan unduhan berkas JSON langsung).
3. **PERINGATAN KRITIS POTENSI PEMOTONGAN UI (ANTI-TRUNCATION)**:
   - Terdapat **potensi pemotongan teks (*potential UI truncation*)** oleh tampilan kisi (*grid view*) browser Supabase jika payload JSON berukuran besar. Browser sering menampilkan elipsis (`...`) atau memotong isi sel yang panjang.
   - **DILARANG** menyalin teks sel JSON langsung dari tabel hasil browser menggunakan klik kanan atau seleksi teks clipboard.
   - **DILARANG** menggunakan tangkapan layar (*screenshot*) sebagai bukti hasil.
   - Wajib menggunakan fitur unduh berkas utuh (*Export to CSV* / *Download*).
   - Setelah berkas diunduh, integritas berkas harus dicek (misalnya dengan memverifikasi bahwa JSON dapat di-*parse* secara valid dan jumlah elemen pada `counts` cocok dengan panjang array). Jangan mengklaim hasil ekspor berhasil tanpa verifikasi integritas berkas.
4. Simpan berkas hasil unduhan pada direktori lokal Anda dengan nama yang jelas (contoh: `staging_audit_payload.csv` atau `staging_audit_payload.json`).

### Langkah 7: Serahkan Hasil ke Koordinator
1. Berikan path lokal berkas hasil ekspor kepada koordinator untuk ditinjau pada tahap analisis metadata lanjutan.
2. Jangan menambahkan file rahasia apa pun (`.env`, token, service key).

---

## 3. Protokol Penanganan Kendala & Error (Fail-Safe)

Jika terjadi kendala selama eksekusi kueri di Supabase SQL Editor:
1. **Dilarang Menaikkan Hak Akses Mandiri**:
   Jika muncul pesan kesalahan izin (*permission denied*), **JANGAN** mengubah hak akses peran database atau memberikan hak SUPERUSER / bypass RLS secara manual.
2. **Dilarang Mematikan RLS**:
   **JANGAN** mengeksekusi perintah `ALTER TABLE ... DISABLE ROW LEVEL SECURITY;`.
3. **Dilarang Memodifikasi Kueri Secara Sembarangan**:
   Kueri dirancang hanya membaca katalog sistem. Jika kueri gagal atau timeout, jangan menghapus klausa filter atau menambahkan perintah DDL/DML.
4. **Dilarang Menjalankan Draf Migrasi**:
   Semua berkas migrasi `20261019000004` hingga `20261019000012` serta skrip fixture konsolidasi tetap berstatus **DRAF JANGAN DIJALANKAN**. Kegagalan kueri audit tidak boleh memicu eksekusi migrasi yang belum diotorisasi.
5. **Tindakan yang Benar**:
   Salin pesan error teks PostgreSQL persis apa adanya (pastikan tidak memuat kredensial), lalu laporkan kepada koordinator untuk ditinjau.

---

## 4. Karakteristik Teknis Kueri Snapshot

- **Read-Only Berbasis Struktur Kueri**:
  Kueri terdiri atas satu pernyataan `SELECT` tunggal (dengan CTE terstruktur) murni terhadap relasi katalog sistem `pg_catalog.*`. Kueri tidak memuat perintah transaksi (`BEGIN`, `COMMIT`, `ROLLBACK`), tidak mengubah state konfigurasi sesi (`SET TRANSACTION READ ONLY` atau modifikasi GUC), dan tidak membuat objek sementara (*temporary tables/views*).
- **Isolasi Katalog Sistem & Batasan Cakupan**:
  Seluruh sumber fisik dalam klausa `FROM` dan `JOIN` menggunakan relasi katalog bawaan `pg_catalog.*`. Lingkup skema aplikasi dibatasi pada `public`, `auth`, dan `storage`. Inventaris peran (`pg_roles`) dan keanggotaannya (`pg_auth_members`) bersifat global kluster. Daftar ekstensi berasal dari database saat ini (bukan seluruh kluster), termasuk namespace ekstensi di luar tiga skema target. Default ACL ber-namespace `GLOBAL` juga disertakan; default privilege ini berlaku untuk objek yang dibuat kemudian, bukan bukti grant pada objek lama. Tidak ada pemindaian (*scan*) terhadap data operasional pengguna.
- **Snapshot Point-in-Time (Bukan Pembekuan Global)**:
  Kueri membaca status katalog pada waktu eksekusi (`statement_timestamp()`). Snapshot bersifat *point-in-time* konsisten pada saat pembacaan, **BUKAN** pembekuan (*global freeze*) seluruh aktivitas database di masa lalu maupun masa depan. Hindari menjalankan DDL saat kueri sedang dieksekusi agar pembacaan katalog konsisten.

---

## 5. Rencana Matriks Evaluasi Lanjutan (Fase 2) & Batasan Fase 1

Setelah payload hasil ekspor diterima dari pengguna:
1. **Sidik Jari Hash vs Bukti Semantik**:
   Hash MD5 pada Fase 1 merupakan **indikator sidik jari (*fingerprint*) struktural**, **BUKAN** bukti keamanan kriptografis dan **BUKAN** verifikasi logika semantik bisnis. Logika badan fungsi (`prosrc`/`prosqlbody`), ekspresi nilai default (`adbin`), batasan CHECK (`conbin`), dan predikat RLS (`USING`, `WITH CHECK`) **TIDAK DAPAT** dicocokkan langsung ke berkas draf SQL hanya melalui perbandingan hash teks atau OID internal karena format serialisasi AST PostgreSQL internal berbeda dari teks sumber DDL. Review logika terarah (*targeted Phase 2 definition review*) mutlak diperlukan.
2. **Semantik Nilai Default & Batasan Belum Tersedia**:
   Fase 1 hanya mencatat keberadaan ekspresi default/CHECK beserta hash MD5-nya; nilai default dan rentang CHECK tidak tersedia sebagai definisi plaintext. Kode aksi FK (`fk_update_type`, `fk_delete_type`) dan pasangan kolom disertakan untuk analisis, tetapi efek cascade/restrict terhadap baris nyata tidak diuji.
3. **Format Typmod Kolom Numerik**:
   Kolom `type_mod` (`atttypmod`) diekspor dalam format integer katalog mentah (misal integer `-1` untuk tanpa batasan), bukan string representasi manusia seperti `varchar(255)`.
4. **Batasan Mutlak yang Belum Terbukti pada Fase 1**:
   Snapshot metadata katalog Fase 1 **TIDAK DAPAT** membuktikan:
   - Kebijakan privasi penyimpanan objek Supabase Storage pada bucket fisik;
   - Kualitas atau integritas baris data produksi/staging;
   - Penolakan akses baris riil (*row-level RLS denial*) melalui token REST JWT aktual;
   - Mekanisme caching aplikasi atau lapisan API Supabase;
   - Ketahanan sistem terhadap *race condition* atau konkurensi tinggi;
   - Rencana pemulihan (*disaster recovery* / failover).
5. **Kebutuhan Otorisasi Terpisah untuk Pengujian Mutasi**:
   Penerapan migrasi perbaikan atau eksekusi tes mutasi pada staging tetap memerlukan autorisasi dan tinjauan bertahap tersendiri. Snapshot ini juga tidak membuktikan konfigurasi skema yang diekspos oleh API Supabase; objek aplikasi pada skema di luar `public/auth/storage` belum diinventarisasi.

## 6. Penerimaan Paket & Bukti Offline

- Coder (`nine-router/pi`) membuat tiga berkas DB-A1 dan merevisi masalah Review 1. Koordinator OpenAI meninjau seluruh query, menjalankan regresi/probe secara independen, lalu membuat **koreksi lokal pada tes dan dokumentasi saja**: quoted/qualified function guards, batas exception grammar/alias, status panduan, dan penjelasan scope. **Tidak ada edit SQL oleh OpenAI**, tidak ada perubahan kode aplikasi, migrasi, dependensi, atau konfigurasi.
- Versi awal dengan `pg_catalog.coalesce/current_user/session_user` **DITOLAK**. Gunakan hanya file revisi saat ini. SHA-256 SQL yang diterima: **`e06309eb24910710e638dd1a554b41aa76cd0ec51656754df82c9f28b80f6a21`**.
- Verifikasi lokal: **51 entri tes statis** (7 parent + 44 child), **389 entri regresi backend**, dan **4 probe review independen**, semuanya pass tanpa fail/skip. Parent dan pengulangan tes bukan cakupan runtime tambahan.
- Perintah: `node --test tests/staging-database-metadata-audit.test.cjs`; regresi enam berkas sebagaimana checkpoint; `node /tmp/e17-db-a1-review-probes.cjs`. Probe hanya membuat/memeriksa teks fixture dan menjalankan Node, **bukan mengeksekusi SQL**. Helper statis adalah regression guards untuk bentuk sumber ini, **bukan parser SQL, sandbox, atau bukti aman untuk SQL arbitrer**. Penerimaan hanya untuk query yang sumber/hash-nya ditinjau; jangan menggunakannya untuk menyetujui SQL lain secara otomatis.
- Snapshot sumber sebelum tugas: `/tmp/e17-db-a1-before.1knjhhzh/manifest.json`, **352 selected, folder data dikecualikan**. 350 berkas lama identik, hanya dua dokumen coordinator berubah, 0 hilang; tiga berkas DB-A1 baru. Ini bukan full-tree/cache/env attestation; bukti `/tmp` dapat hilang.
- **Tidak ada instalasi, lint/build/typecheck baru, SQL parser/engine, koneksi DB, atau eksekusi query staging oleh agent.** Penerimaan offline ini mengizinkan langkah pengambilan metadata oleh pengguna sesuai panduan, bukan menyatakan database aktual telah lolos audit. Jika runtime memberi error, kirim pesan error yang sudah dibersihkan dari rahasia dan jangan menjalankan migrasi sebagai jalan pintas.
