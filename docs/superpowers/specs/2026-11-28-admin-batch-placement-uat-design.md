# Draf v0.1 — Admin menempatkan pembeli Paket 2/3 ke batch LMS

**Status:** Rancangan untuk disetujui. Tidak ada program, mapping, batch, atau enrollment yang dibuat oleh draf ini. UAT berjalan di localhost dengan Midtrans Sandbox dan Supabase Produksi; setiap perubahan data harus disetujui sesuai ruang lingkupnya.

## Keputusan alur

```text
Pembeli memilih paket dari program Marketing
  → pesanan tercatat di Order Pendaftaran Admin
  → Midtrans memverifikasi pembayaran
  → materi yang dibeli tersedia di Kelas Saya
  → untuk Paket 2/3: Menunggu penempatan kelas
  → Admin membuka pesanan lunas → pilih Batch tujuan → konfirmasi
  → sistem mencatat penempatan dan enrollment untuk akun pembeli yang sama
  → pembeli buka Kelas Saya → Masuk Kelas
```

Pesanan dapat terlihat di Admin sebelum lunas, tetapi tidak boleh ditempatkan sebelum pembayaran dan akses materinya terverifikasi. Admin memilih **batch**, bukan mengubah status pembayaran atau paket. Paket 1 tetap materi/video tanpa penempatan kelas LMS. Tidak ada akun baru, pembelian ulang, penempatan otomatis, atau hak BNSP baru dari alur ini. Bila penempatan valid dan profil pembeli sebelumnya belum berperan, transaksi penempatan yang ada dapat menandai profil yang sama sebagai `siswa`; tidak membuat identitas baru.

## Kondisi UAT saat ini

- **Lulus:** QRIS Sandbox Rp1.099.000 untuk Frontend Development – React.JS / Mentoring Plus (Paket 2). Web menunjukkan `PAID`; database mencatat satu settlement dan hak materi. Kelas Saya menampilkan status menunggu penempatan. Gunakan pesanan yang sama.
- **Terblokir:** Program Marketing tersebut terhubung ke `Desain UI/UX` di LMS, bukan kelas React.JS. Tidak ditemukan program LMS aktif bernama React.JS; belum ada batch yang memenuhi syarat pada mapping saat ini. Jangan membuat batch UI/UX atau memilih program yang namanya mendekati tanpa konfirmasi.
- **Belum diuji:** Admin berhasil menempatkan, pembeli masuk batch yang benar, Paket 3, email buyer/Admin, dan webhook yang mencatat pembayaran saat tab tertutup. Masing-masing dicatat terpisah.

## Urutan pengerjaan dan bukti

| Tahap | Tindakan | Kriteria sebelum lanjut |
|---|---|---|
| 1. Tetapkan tujuan | Pemilik program mengonfirmasi program LMS tujuan. Rekomendasi: buat **Frontend Development – React.JS** di LMS bila kelas ini memang terpisah. Sebelum mengubah mapping, periksa apakah perubahan akan berdampak pada pesanan, penempatan aktif, atau kurikulum yang sudah ada. | Program tujuan dan dampaknya disetujui. Persetujuan membuat batch bukan persetujuan otomatis membuat program atau mengganti mapping Produksi. |
| 2. Hubungkan program | Admin menyiapkan program LMS yang disetujui jika belum ada. Di `/admin/marketing/programs`, ubah **Mapping Program LMS** hanya pada program Marketing React.JS ke program LMS yang benar. Jangan menjalankan sinkronisasi kurikulum sebagai bagian dari perubahan mapping. | Nama program cocok dan mapping tersimpan; tidak ada perubahan harga, hak materi, atau status pembayaran. Simpan nilai mapping awal secara terbatas untuk referensi pemulihan. |
| 3. Siapkan satu batch | Di **Manajemen Batch** (`/admin/batches`), buat satu batch seperti `UAT QRIS – Mentoring Plus` di program LMS React.JS. Tetapkan jadwal, zona waktu WIB, dan mentor yang disetujui untuk UAT. Jangan pilih batch peserta nyata hanya untuk membuat tes berjalan. | Batch ada pada program yang benar, berstatus `akan_datang` atau `berjalan`, punya tanggal mulai dan zona waktu yang valid. Jika ada tanggal akhir, tanggalnya tidak mendahului mulai dan belum lewat. |
| 4. Tempatkan pembeli | Buka **Order Pendaftaran** (`/admin/marketing/orders`) sebagai Admin. Buka detail pesanan yang sudah lunas, pilih **Batch tujuan**, lalu klik **Tempatkan ke batch terpilih** sekali. Cocokkan pembeli, program, dan paket sebelum klik. Jika batch tidak muncul atau hasil tidak jelas, berhenti dan periksa status; jangan mengklik ulang secara membabi buta. | Hanya Admin yang dapat bertindak. Server memvalidasi hak terkini, program, batch, dan tier. Satu penempatan terverifikasi; tidak membuat invoice atau akun baru. Penempatan yang sudah terikat tidak bisa dipindah ke batch lain dengan mengulang tombol ini. |
| 5. Cek dari sisi pembeli | Dengan akun pembeli yang sama, buka **Kelas Saya**, tekan **Refresh Status**, lalu klik **Masuk Kelas**. Cocokkan nama program dan batch di LMS. | Materi tetap tersedia, status penempatan berubah dari menunggu menjadi aktif, dan halaman LMS dapat dibuka untuk batch yang benar. Bila akun punya beberapa enrollment, catat batch yang benar-benar terbuka: `/siswa/courses` saat ini memilih enrollment valid dengan tier tertinggi, bukan selalu persis kartu yang diklik. |
| 6. Tutup bukti UAT | Catat kasus lulus/gagal/terblokir/belum diuji. Pisahkan tampilan web, bukti database, pengiriman email, dan webhook. | Tidak menampilkan email, ID lengkap, atau kredensial di laporan. Jangan menghapus, memindahkan, atau mengarsipkan data UAT di Produksi tanpa keputusan terpisah. |

## Uji batas sebelum menyatakan siap

- Pesanan pending, kedaluwarsa, atau butuh peninjauan tidak mendapat akses kelas. Batch dari program lain, batch yang telah selesai, dan akun bukan Admin ditolak tanpa membuat enrollment.
- Paket 1 tetap hanya mendapat materi/video. Untuk Paket 3, jalankan skenario tersendiri sebelum mengklaim lulus. Jangan membayar ulang pesanan Paket 2 untuk menguji kedua hal itu.
- Jika mapping ditemukan salah setelah ada peserta aktif, hentikan pengujian dan tentukan dampak/pemulihan bersama pemilik data. Jangan membatalkan penempatan atau mengganti mapping kembali secara otomatis.
- Invoice lama yang kedaluwarsa tetap tersimpan di database/Admin meski disembunyikan di Kelas Saya. Kemampuan memulai pembayaran baru di tab yang sama setelah expiry adalah tindak lanjut terpisah, bukan prasyarat penempatan ini.
