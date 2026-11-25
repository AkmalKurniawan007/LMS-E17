# Marketing checkout: Midtrans Core API tanpa Snap

Pembeli memilih QRIS, BNI Virtual Account, atau GoPay di checkout Marketing. E17Course menampilkan QR/nomor VA atau tombol membuka GoPay, lalu menampilkan status dari server E17Course. Tidak ada popup atau redirect ke Snap untuk pesanan baru melalui Core. Transfer manual dan verifikasi admin tetap seperti sekarang.

## Pendekatan

- Dipilih: Midtrans Core API. E17Course merender instruksi yang dikembalikan Midtrans; untuk GoPay, QR sebagai fallback dan tombol aplikasi jika tautan yang terverifikasi tersedia.
- Tidak dipilih: konfigurasi satu metode di Snap atau popup Snap. Keduanya tetap memakai Snap untuk pembeli. Tidak mengganti penyedia.

## Kontrak dan batas

- Sandbox saja. Jangan menganggap kredensial Sandbox atau dukungan dalam dokumentasi sebagai bukti bahwa suatu kanal aktif. Metode hanya tampil jika kanal dan kontrak Core-nya siap. Jangan diam-diam mengalihkan kegagalan Core ke Snap atau manual.
- Pertahankan harga, kredit, mata uang IDR, identitas pembeli, dan aturan kepemilikan yang dihitung server. Pembeli memilih kode metode, bukan merchant, jumlah atau instruksi. Pilihan metode dikunci pada invoice sebelum charge. Ulangan/charge dengan hasil ambigu tetap memakai invoice yang sama; cek status, jangan charge ulang.
- Simpan instruksi Core dan identitas transaksi terikat secara durable. Jangan menyimpan nomor VA atau URL sebagai token Snap. Pisahkan kontrak Core dari data/pesanan Snap lama; cek status pesanan lama tetap lewat jalur yang sudah ada.
- Bentuk respons charge diambil dari dokumentasi Midtrans: [QRIS](https://docs.midtrans.com/reference/qris), [BNI VA](https://docs.midtrans.com/reference/bni-virtual-account-1), [GoPay](https://docs.midtrans.com/reference/gopay-1). Hanya tampilkan hasil pending dengan binding cocok. QR memakai action Sandbox yang cocok dengan ID transaksi. Untuk GoPay jangan menerima callback URL/tujuan aplikasi bebas dari browser. QR GoPay bisa dilaporkan sebagai `qris` setelah dibayar ([catatan Midtrans](https://docs.midtrans.com/reference/gopay)); perubahan itu hanya boleh diterima pada transaksi yang sama setelah inquiry autentik.
- Redirect balik, upload bukti, dan respons charge bukan bukti lunas. Hanya inquiry autentik yang cocok dengan invoice/merchant/amount/transaction ID boleh menuju settlement atomik. ACK webhook tetap setelah hasil durable. Hak video dan penempatan kelas tetap terpisah. Jalur expire/cancel Core tidak boleh memanggil token cancel Snap atau menutup transaksi berbekal status ambigu.
- Tidak ada perubahan database hidup, deployment, aktivasi pembayaran nyata, penjadwalan, atau perubahan Excel untuk tugas ini.
