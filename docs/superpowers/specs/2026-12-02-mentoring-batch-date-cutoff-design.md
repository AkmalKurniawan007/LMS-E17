# Batas tanggal mulai batch untuk penempatan otomatis

## Keputusan pengguna

Pakai **tanggal mulai batch**, bukan jam sesi pertama, untuk penempatan otomatis pembeli Paket 2/3. Saat tanggal mulai tiba, otomatis berhenti sejak **00.00 di zona waktu batch** (WIB/WITA/WIT). Contoh: batch mulai 5 Desember WIB, otomatis berhenti sejak 5 Desember pukul 00.00 WIB walaupun sesi pertama baru 7 Desember.

## Rancangan

- Perbarui batas waktu dalam `public.mentoring_registration_readiness_v1`, fungsi yang sudah dipakai oleh tampilan Admin, pembukaan pendaftaran, serta pemeriksaan kursi dan penempatan otomatis. Jangan menambah aturan duplikat pada checkout atau pemanggil lain.
- Opsi yang tidak dipilih: pertahankan batas jam sesi pertama atau izinkan penempatan sampai akhir hari pertama. Keduanya menerima peserta setelah tanggal mulai dan tidak sesuai keputusan pengguna.
- Pertahankan semua pemeriksaan pendaftaran, kuota, pembayaran, mapping program, mentor, validasi jadwal/tautan, dan kondisi defensif bila sesi sudah ditandai dimulai. Urutan batch dan antrean pembayaran tetap.
- Samakan pesan `cutoff_passed` di panel Admin **Pendaftaran mentoring** dengan batas baru. Filter pembeli tetap terpisah di **Order Pendaftaran** dan tidak ikut diubah.
- Penempatan Admin dari detail pesanan, Tambah Siswa Manual, batch yang sudah ada, dan peserta yang sudah terdaftar tidak diubah. Dua pesanan React.JS yang masih menunggu tidak dipindahkan ke batch lama.

## Bukti dan uji

- Cek baca-saja Produksi: isi fungsi readiness saat ini cocok dengan migrasi `20261129055334` (MD5 body `f8f87a124503bc7a7742e4680b08bdb7`). Pembukaan pendaftaran dan pekerja otomatis memanggil fungsi yang sama. Jalur Admin dari pesanan tidak memanggil fungsi itu.
- Draf dan rollback di `supabase/drafts/`; PostgreSQL sementara tanpa jaringan. Uji sebelum/hari mulai (termasuk beda tanggal UTC vs zona batch), sesi pertama yang masih jauh tetapi tanggal batch telah tiba, serta pemeriksaan lama yang tetap menolak input tidak sah. Uji pesan Admin secara offline.
- Review independen, periksa ulang definisi/ACL Produksi sebelum meminta izin pemasangan. Rollback mengembalikan batas jam sesi pertama; dapat membuat batch yang melewati tanggal mulai tetapi belum sesi pertama menerima penempatan lagi, sehingga kondisi antrean harus diperiksa lebih dulu.
