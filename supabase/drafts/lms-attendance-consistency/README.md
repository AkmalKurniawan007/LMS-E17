# Draf perbaikan presensi LMS

**Hanya draf, belum untuk Produksi.** Tidak ada backfill atau perubahan pada catatan yang sudah ada.

```sh
bash supabase/drafts/lms-attendance-consistency/run-isolated.sh
```

Runner memakai image lokal `docker.io/library/postgres:17`, tanpa pull atau jaringan. Ia memeriksa katalog baseline, preflight yang menolak perubahan tak dikenal, izin dan hitungan versi perbaikan, rollback, lalu penerapan ulang. Data pengujian dibuat setelah perbaikan dipasang.

- `00_preflight_read_only.sql` membandingkan metadata kebijakan, tabel dan helper dengan baseline. Jalankan pemeriksaan terpisah di transaksi baca-saja sebelum pemasangan yang sudah diizinkan.
- `01_apply.sql` adalah skrip **psql** (`-X -f`, dengan `00_preflight_read_only.sql` di folder yang sama). Pemeriksaan diulang setelah penguncian tabel, sebelum mengubah satu policy dan membuat satu fungsi.
- `02_rollback.sql` mengembalikan policy lama dan menghapus fungsi hanya jika definisi dan ACL yang dipasang masih cocok. Rollback membuka kembali aturan absen lama, jadi perlu persetujuan tersendiri dan koordinasi dengan rilis halaman laporan yang memakai fungsi baru.

Jika jalur pemasangan memakai SQL biasa, ganti `\ir` di apply dengan isi preflight pada posisi yang sama, lalu hapus `\set ON_ERROR_STOP on` dari apply dan rollback. Jalur eksekusi pengganti wajib berhenti dan melaporkan kegagalan pada error SQL, tanpa melanjutkan pemasangan. Pertahankan transaksi, urutan lock dan pemeriksaan kondisi, serta seluruh guard ACL/rollback.

Sebelum penggunaan di database bersama, uji artefak final lewat jalur eksekusi yang akan dipakai, tetap di PostgreSQL terisolasi dengan data sintetis: preflight baca-saja, penolakan apply saat ada policy tak dikenal atau helper berubah, apply dan uji perilaku, penolakan rollback saat definisi berubah, rollback dan cek katalog, lalu apply ulang. Pastikan penolakan benar-benar membuat jalur eksekusi gagal dan kondisi sebelum percobaan tetap utuh; jangan mencoba absen terhadap policy lama. Periksa ulang kecocokan katalog dan lakukan review independen. Jangan menjalankan DDL admin lain secara bersamaan. Pemeriksaan status sesi memakai snapshot statement PostgreSQL; draf tidak mengubah transaksi yang menutup sesi.
