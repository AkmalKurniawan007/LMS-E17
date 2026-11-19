# Ekspor skema produksi E17 Course — metadata saja

## Sumber dan cakupan

- Lingkungan: **produksi**, dipilih secara eksplisit oleh pengguna.
- Cakupan yang disetujui: skema aplikasi **public** dan **kebijakan RLS Storage**.
- Waktu snapshot katalog: **2026-11-09 09:18:50.173562 UTC** (16:18:50 WIB). Nama direktori memakai waktu awal sesi pengambilan metadata, bukan waktu snapshot.
- PostgreSQL yang teramati: **17.6**.
- Akun pembaca katalog: `supabase_read_only_user`; ini nama role, bukan kredensial.
- `transaction_read_only = on` teramati sebelum, saat, dan sesudah pengambilan snapshot.
- Metadata utama dikumpulkan dalam **satu pernyataan SELECT** terhadap katalog PostgreSQL, bukan digabung dari rancangan SQL lokal. Penghitungan silang kemudian dilakukan melalui SELECT katalog terpisah.
- Katalog yang digunakan meliputi `pg_namespace`, `pg_class`, `pg_attribute`, `pg_type`, `pg_enum`, `pg_constraint`, `pg_attrdef`, `pg_collation`, `pg_proc`, `pg_language`, `pg_index`, `pg_trigger`, `pg_policy`, `pg_default_acl`, `pg_extension`, `pg_depend`, dan `pg_sequence`. Penghitungan tambahan memakai `pg_rewrite` dan `pg_statistic_ext`. Tidak membaca `pg_authid` secara langsung atau kolom password role.

Ini adalah **ekspor struktur yang teramati sudah terpasang pada saat snapshot**, bukan penyalinan `supabase/e17.sql`, bukan daftar seluruh migrasi yang ada di repositori, dan bukan pernyataan bahwa seluruh struktur sudah benar atau aman.

## Berkas

| Berkas | Fungsi |
|---|---|
| `capture.json` | Snapshot metadata terstruktur: tabel, kolom, default, constraint, indeks, enum, view, definisi routine, trigger, RLS/policy, owner, ACL/grant, default privilege, extension, dan rujukan eksternal tertentu. Sumber utama untuk audit struktur. |
| `schema-reference.sql` | Referensi manusia terhadap metadata dan definisi SQL. **Semua baris diberi awalan komentar SQL** sehingga tidak menjalankan perubahan. Bukan dump siap-restore. |
| `INVENTORY.md` | Ringkasan objek dan inventaris tabel. |
| `manifest.json` | Ukuran/hash SHA-256 dan ringkasan hasil renderer. Hash membuktikan kesamaan berkas, bukan validitas skema. |
| `verification.json` | Penghitungan katalog independen dan hasil pemeriksaan lokal. |
| `renderer.cjs` | Renderer offline berbasis modul bawaan Node.js; tidak mengakses database/jaringan. |
| `renderer.test.cjs` | Pengujian renderer dengan fixture sintetis; bukan pengujian database produksi. Contoh kredensial dummy hanya ada dalam fixture penolakan, bukan hasil pengambilan produksi. |
| `SHA256SUMS` | Hash seluruh berkas paket selain berkas checksum itu sendiri. |

## Jumlah objek yang teramati

- **46** tabel aplikasi, **387** kolom.
- **142** constraint, **92** indeks (termasuk indeks pendukung constraint).
- **14** routine/fungsi; seluruh definisi routine tersedia dalam capture, tidak ada yang ditahan oleh filter awal.
- **5** trigger non-internal pada objek skema public.
- **1** view, **9** enum; tidak ada domain atau sequence public.
- **155** policy public dan **28** policy Storage.
- **46/46** tabel public memiliki RLS aktif; **0** memakai FORCE RLS. Keberadaan RLS bukan bukti policy aman atau efektif bagi setiap role.
- **1.573** entri grant terurai dan **96** entri default privilege. Ini jumlah entri hak, bukan jumlah objek.
- Metadata **5** extension dan flag RLS **10** tabel Storage turut dicatat sebagai konteks; definisi tabel/isi Storage tidak diekspor.

## Tanpa data dan kredensial

Pengambilan hanya membaca katalog `pg_catalog`. Tidak ada SELECT terhadap isi tabel aplikasi, `auth.users`, objek/bucket Storage, atau tabel penyimpan rahasia. Tidak ada isi baris, COPY/INSERT data, nilai sequence berjalan, kata sandi role, API key, connection string, file `.env`, atau kredensial koneksi yang sengaja dikumpulkan.

Definisi skema memang memuat **nama kolom** seperti email, token, atau password jika ada. Nama kolom bukan nilai data. Line ending pada referensi SQL dinormalisasi ke LF dan setiap baris diberi prefix komentar; definisi sumber aslinya tetap tersimpan pada JSON. Nama role, enum, default statis, serta literal nama bucket dalam policy merupakan bagian definisi skema, bukan ekspor akun/berkas pengguna.

Sebelum mengembalikan definisi routine, collector memeriksa indikasi kata sensitif/endpoint dan akan menahan sumber routine yang ditandai. Pada snapshot ini tidak ada routine yang ditandai. Pemindaian lokal tambahan mencari format private key, URI PostgreSQL berkredensial, JWT, Supabase API key modern, serta AWS access key; hasilnya dicatat pada verifikasi. Pemindaian pola bukan jaminan universal terhadap setiap bentuk rahasia, sehingga ekspor tetap sebaiknya diperlakukan sebagai dokumentasi internal.

## Tidak ada perubahan database

Semua operasi database pada pekerjaan ini berupa **SELECT metadata** melalui koneksi read-only. Tidak ada DDL, migrasi, perubahan policy, perubahan data, pemanggilan RPC bisnis, approval gateway, aktivasi provider, atau operasi restore. Berkas keluaran hanya dibuat lokal pada direktori baru ini. Tidak ada kode aplikasi atau berkas pengguna lama yang diubah.

## Batas penting

1. **Bukan `pg_dump --schema-only` dan bukan backup siap-restore.** Urutan dependensi, parsing SQL, pemulihan, privilege efektif, dan perilaku runtime belum diuji. Jangan memakai berkas ini sebagai migrasi.
2. Skema internal terkelola seperti `auth` tidak diekspor. Trigger pada `auth.users` juga di luar cakupan, meskipun memanggil fungsi public. Foreign key lintas skema dapat tetap merujuk objek auth yang hanya dicatat sebagai dependensi.
3. Storage hanya mencakup policy dan flag RLS sebagai konteks, bukan DDL Storage, fungsi helper Storage, isi bucket, pengaturan bucket, atau berkas.
4. Tidak mencakup password/keanggotaan role global, konfigurasi database/server, event trigger, publication/subscription, source extension, komentar objek, security label, dan dependency graph PostgreSQL lengkap. `external_dependencies` hanya rujukan foreign key public dan routine trigger public yang berada di luar public.
5. `grants` menggunakan ACL eksplisit atau default bawaan objek bila ACL NULL; bukan simulasi privilege efektif melalui seluruh hierarki role. `default_privileges` menyertakan entri global dan public yang relevan.
6. Domain, sequence, foreign table, partisi, composite type mandiri, custom rewrite rule, dan extended statistics public teramati berjumlah nol dalam penghitungan tambahan. Sequence parameter, bila ada pada penggunaan renderer lain, disimpan sebagai string desimal agar tidak kehilangan presisi bigint; tidak ada state sequence yang dibaca.
7. Ekspor merekam keadaan pada waktu pengambilan. Perubahan produksi setelah waktu tersebut tidak otomatis masuk ke berkas ini. Penghitungan silang terpisah tidak membuktikan seluruh definisi tidak berubah setelah snapshot.
8. Tidak dilakukan tes aplikasi, build, browser, transaksi/provider, atau eksekusi SQL hasil ekspor. Pemeriksaan lokal hanya memvalidasi artefak dan renderer.

## Membaca hasil

Mulai dari `INVENTORY.md`, lalu gunakan `capture.json` untuk pemeriksaan kolom, constraint, policy, serta definisi yang lebih rinci. `schema-reference.sql` hanya referensi berkomentar; **tidak perlu dan tidak boleh dijalankan untuk melakukan audit**.

Bila ingin merender ulang secara offline:

```bash
node docs/database-exports/production-2026-11-09T091541Z/renderer.cjs \
  docs/database-exports/production-2026-11-09T091541Z/capture.json
```

Perintah renderer hanya mengolah berkas lokal dan dapat menulis ulang artefak turunan di direktori input. Ia bukan perintah ekspor langsung dari database. Jika dirender ulang, `manifest.json` berubah dan `SHA256SUMS`/arsip lama perlu diperbarui sebelum digunakan sebagai bukti integritas.

## Atribusi dan verifikasi lokal

Coder membuat renderer offline, pengujian sintetis, dan artefak turunannya. Koordinator OpenAI mengambil metadata produksi read-only, membuat capture/dokumentasi/verifikasi, mereview kode, serta memperbaiki tiga kekurangan lokal: mempertahankan flag trigger PostgreSQL apa adanya, membatasi klaim kelengkapan pada bagian yang dikumpulkan, dan tidak menamai hitungan tanpa pembanding sebagai Verified. Regresi tambahan menunjukkan tiga kegagalan tersebut sebelum koreksi; pengujian akhir mencakup sembilan kelompok pemeriksaan sintetis. Tidak ada perubahan kode aplikasi atau pengujian aplikasi/SQL produksi.
