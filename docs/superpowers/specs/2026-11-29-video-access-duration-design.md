# Masa akses video diatur Admin

## Keputusan pengguna (2026-11-29)

- Admin mengatur **masa akses video** per program dan per paket (Paket 1 modul, Paket 2 `expert`, Paket 3 `complete`) dalam **bulan**. Kosong = **selamanya**.
- Masa akses dihitung dari **waktu pembayaran lunas** dan **dicatat saat hak dibuat**. Perubahan durasi oleh Admin **hanya berlaku untuk pembelian baru**; hak pembeli lama tidak berubah. Admin dapat memperpanjang akses satu pembeli secara manual (jalur Akses Manual yang sudah ada, bila tersedia).
- Halaman siswa **Akses Video** hanya menampilkan program yang benar-benar dimiliki pembeli, menampilkan "Akses sampai <tanggal>" atau "Akses selamanya", dan tampilannya diperbarui agar lebih menarik.
- Setelah kedaluwarsa, video ditolak di server (bukan hanya disembunyikan), dengan pesan jelas.

## Batasan

- Jangan mengubah fungsi settlement/pembayaran (`settle_midtrans_invoice_v2`, `apply_midtrans_core_observation_v3`, Duitku) kecuali terbukti tidak ada jalur aman lain; pembayaran tidak boleh gagal karena pengaturan durasi.
- Pendekatan yang disarankan: tabel konfigurasi durasi (Admin-only write, RLS) dan pencatatan `expires_at` saat hak dibuat lewat trigger/fungsi terpisah yang tidak bisa membatalkan settlement (gagal tertutup = tanpa batas waktu tidak diperbolehkan diam-diam; harus dicatat dan dapat diaudit), atau tabel terpisah yang mencatat batas akses per hak. Pembaca hak (`src/lib/marketing-learning.server.ts`, `src/lib/module-commerce.server.ts`, `siswa/video`) memeriksa batas waktu.
- Penempatan kelas mentoring (Paket 2/3) bukan bagian dari masa akses video kecuali diputuskan terpisah.
- DDL bersama hanya setelah review dan persetujuan koordinator.
