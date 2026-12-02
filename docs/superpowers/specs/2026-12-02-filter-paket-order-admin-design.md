# Filter paket pesanan lunas di Admin

## Tujuan

Admin dapat mencari nama pembeli sesuai paket yang sudah dibayar, tanpa memasukkan pembeli ke batch lewat modal Tambah Siswa Manual.

## Pendekatan

Pengguna memilih pesanan lunas sebagai sumber paket, bukan tier kelas lain. Gunakan kembali **Order Pendaftaran** (`/admin/marketing/orders`), yang sudah memiliki filter status, filter tier, pencarian, dan detail status penempatan. Tidak membuat daftar atau sumber data baru. Menyaring nama di modal manual tidak dipilih karena modal itu memberikan akses manual, bukan membaca status pembelian. Menampilkan status penempatan langsung di setiap baris ditunda; detail pesanan sudah menyediakan status yang terverifikasi tanpa query tambahan pada daftar.

## Rancangan yang diusulkan

- Di **Order Pendaftaran**, pilih **Lunas** dan filter **Paket 2 – Mentoring Plus** atau **Paket 3 – Pro Bootcamp (BNSP)**. Paket 2 mencocokkan `expert`; Paket 3 mencocokkan `complete` dan `bootcamp` lama. Filter status, pencarian, dan pilihan paket video tetap bekerja seperti sekarang.
- Klik detail pesanan untuk membaca status penempatan yang sudah tersedia, termasuk **menunggu penempatan kelas**. Tidak menambah tombol untuk mengubah pembayaran, memindahkan siswa, atau membuka pendaftaran.
- Modal manual tetap terpisah; perubahan label yang sudah dikerjakan tidak berganti lingkup. Tidak mengubah skema, izin, mapping, data Produksi, atau otomatisasi.
- Verifikasi dengan satu regresi filter Paket 2/3 yang mengecualikan paket lain, dan cek diff untuk memastikan jalur pembayaran serta placement tidak berubah.
