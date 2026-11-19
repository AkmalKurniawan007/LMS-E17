# Hasil penerapan dua migrasi produksi

**Status: berhasil diterapkan dan diverifikasi.** Izin eksplisit pengguna diperoleh sebelum setiap tindakan produksi pada lingkup dua patch ini. Proyek Supabase: `qkvjkcakxwiwmevgrgku`; PostgreSQL 17.6. Staging tidak diubah.

## Migrasi yang tercatat

| Versi | Nama | Hasil |
|---|---|---|
| 20261113150102 | admin_module_authoring_security_v1 | MCP success:true, 5 RPC terpasang dan terverifikasi |
| 20261113152205 | marketing_data_security_batch1_v1 | MCP success:true, 13 policy batch1 dan helper proof terpasang |

Keduanya dikonfirmasi kembali melalui `supabase_migrations.schema_migrations`, bukan hanya dari respons tool. SQL yang benar-benar diajukan juga disimpan sebagai `supabase/migrations/20261113150102_admin_module_authoring_security_v1.sql` dan `supabase/migrations/20261113152205_marketing_data_security_batch1_v1.sql`; file tersebut merekam penerapan yang sudah selesai, bukan permintaan untuk menjalankan semua migrasi historis. Penerapan menggunakan tool **apply_migration** melalui client MCP Pi; tidak menggunakan execute_sql untuk DDL. Koneksi audit tetap read-only. Tidak ada perubahan model/provider global, dependency install, commit/push, atau deploy frontend.

## Perubahan dan perlindungan

- Authoring module/lesson melalui lima RPC guarded admin; tidak membuka direct table mutation atau private video column.
- CRM/private curriculum URL/analytics dibatasi, katalog dan rekening aktif tetap tersedia publik.
- Notifikasi owner-only dengan hanya `UPDATE(is_read)` untuk authenticated; insert istimewa tetap internal backend.
- Proof order-owned dengan object immutable/cross-bucket UPDATE restriction. Policy bucket lain dipertahankan.
- Sync memerlukan identitas admin dan direction valid; service-key tanpa identitas admin bukan bypass.
- NOTIFY refresh schema cache ditambahkan di dalam transaksi modul. API mengenali RPC baru dan menolak anon dengan SQLSTATE42501, bukan missing-function/schema-cache error.

## Verifikasi produksi yang dijalankan

1. Snapshot metadata sebelum, setelah modul, dan setelah keamanan. Ini backup metadata, **bukan full data backup**.
2. Kedua collector `02_verify_read_only.sql` berhasil dijalankan.
3. Effective privileges: anon/auth tidak punya SELECT private curriculum URL/CRM, tidak punya TRUNCATE rekening, atau UPDATE content/recipient notifikasi. Authenticated boleh UPDATE(is_read), dengan policy pemilik. Service backend mempertahankan privilege sebelumnya.
4. Kelima RPC: owner postgres, SECURITY DEFINER, empty search path; authenticated execute dengan guard internal; anon/service tidak execute.
5. Owner/RLS/FORCE seluruh tabel diperiksa tidak berubah; protected table/column ACL, canonical role/auth/publication helpers dan trigger lama tetap sama. Isi bisnis sync tetap byte-identical setelah guard tambahan dinormalisasi dari perbandingan.
6. Policy bucket selain payment-proofs tetap sama. Semua counts yang diamati sama sebelum/sesudah:

| Data | Jumlah |
|---|---:|
| Users | 41 |
| Enrollments | 59 |
| Orders | 10 |
| Modules / lessons | 0 / 0 |
| Curriculum | 13 |
| Leads / payment accounts | 1 / 2 |
| Analytics / notifications | 781 / 30 |
| Storage objects | 15 |

Tidak membuat module/order dummy di produksi. Fixture lokal destruktif tidak pernah dijalankan pada produksi.

## Probe REST/RPC anonim

| Probe | HTTP | Hasil |
|---|---:|---|
| CRM contacts (HEAD) | 401 | Ditolak |
| Private legacy video_url (HEAD) | 401 | Ditolak |
| Safe curriculum catalog (HEAD) | 200 | Tetap tersedia |
| Payment-account catalog (HEAD) | 200 | Tetap tersedia |
| Analytics history (HEAD) | 401 | Ditolak |
| Admin list-module RPC (POST read-only) | 401 / code42501 | Fungsi dikenali API, anon ditolak |

Tidak mengambil response body kontak/video pelanggan; API key tidak ditampilkan. Kegagalan jaringan awal pada probe pertama diselesaikan dengan mengulang operasi read-only. Kegagalan inisialisasi koneksi security migration terjadi sebelum submission dan diperiksa sebelum reconnect; tidak ada blind retry setelah outcome write yang tidak diketahui.

## Bukti tersimpan

`.superpowers/sdd/2026-11-13-marketing-data-security-batch1/production-rollout/` menyimpan metadata snapshot, SQL yang benar-benar diajukan, receipt kedua migrasi, collector, invariant checks dan hasil probe API. SQL source dipin ke hash versi yang sudah diuji lokal. Header UNAPPLIED/DRAFT pada source lama adalah provenance fase persiapan, **bukan instruksi untuk menerapkannya lagi di proyek ini**.

## Batas yang masih berlaku

- Kode kompatibel ada di workspace; tidak ada deploy frontend remote yang dilakukan. Frontend lain yang memakai database ini harus memakai perubahan aplikasi yang kompatibel.
- Belum menjalankan browser dengan login admin/buyer, create/edit/archive via UI, playback/proof/notifikasi end-to-end, concurrent sessions atau settlement provider.
- Tes terfokus diulang sesudah migrasi dan pembaruan dokumentasi: **134 total / 133pass / 0fail / 1skip**, exit0; entry engine sengaja opt-in dan sudah dijalankan terpisah sebelum penerapan. TypeScript Windows sebelum penerapan exit0. Hasil full suite terakhir tetap2761pass/104fail/1skip, bukan global-green.
- Review independen ulang revisi terakhir masih terhalang quota subagen; koordinator OpenAI melakukan review/koreksi/verifikasi dan penerapan yang diizinkan.
- Midtrans, enrollment/chat isolation, legacy checkout pricing writes, `program_sessions.video_url` dan bucket lain bukan lingkup migrasi ini. Tidak mengklaim seluruh LMS/keamanan selesai.
