# Satu sumber video untuk Kurikulum dan Modul Paket 1

## Alur yang disepakati

Admin memasukkan **Video Full** sekali di tab **Kurikulum**. Di sesi yang memiliki video, pilihan **Modul Paket 1** mengambil daftar modul dari program tersebut: 0, 2, 3, 4, atau jumlah lain. Default **Belum ditetapkan**. Satu sesi dapat dimasukkan ke satu modul. Tidak ada pembagian atau publikasi otomatis. Admin tetap mengatur nama, harga, urutan, dan publikasi di **Modul & Video (Paket 1)**. Sesi yang sudah dihubungkan muncul di daftar modul; penggantian URL Full di Kurikulum berlaku tanpa mengedit modul. Video Preview tidak pernah dipakai sebagai pengganti Video Full.

## Pendekatan

Gunakan hubungan ke sesi Kurikulum, bukan salinan URL. Tombol salin lebih cepat dibuat, tetapi dua URL bisa berbeda setelah penggantian video. Mengelompokkan sesi otomatis berdasarkan posisi juga tidak cocok: Admin perlu menentukan dengan sengaja materi yang termasuk dalam setiap modul berbayar.

## Kontrol akses dan kompatibilitas

- Hubungan mengikat sesi dan modul dalam program yang sama. Hanya Admin aktif yang dapat mengaturnya. Pengulangan simpan tidak membuat video ganda. Daftar modul gagal dimuat tidak disamakan dengan daftar kosong dan tidak menghapus hubungan lama.
- Video modul hanya diputar oleh pengguna dengan akses yang berlaku pada modul/program dan materi yang dipublikasikan, lewat pemeriksaan server yang ada. URL Full tidak masuk daftar publik atau metadata katalog. Menghubungkan sesi tidak menambah grant, membuka akses seluruh program, atau mengubah akses materi paket lain.
- Video lama yang dibuat langsung di modul tidak diubah atau dipindahkan. Tidak mengubah paket, harga, pembayaran, konfigurasi LMS, atau data program yang telah ada saat rilis. Verifikasi dengan program uji dan PostgreSQL terisolasi; database bersama perlu persetujuan terpisah.

## Pemindahan dan pelepasan (disetujui)

Admin boleh memindah atau melepas sesi yang sudah dipublikasikan dengan konfirmasi eksplisit bahwa pembeli modul lama tidak lagi mendapat akses ke video tersebut melalui modul lama. Draf dapat dipindah atau dilepas tanpa konfirmasi. Tambahan baru tetap draf sampai Admin menerbitkannya di modul; pemindahan materi terbit tidak menerbitkan modul tujuan yang masih draf. Perubahan URL valid tetap dilakukan di Kurikulum. Jika ingin menghapus sesi atau mengosongkan URL Full, lepaskan hubungan modul terlebih dahulu agar jalur hapus tidak melewati konfirmasi. Tampilkan kegagalan simpan/hapus dengan jelas.
