# Kelas Saya: semua pembelian lunas masuk "Active Classes & Ready to Learn"

Disetujui pengguna 2 Des 2026 ("jika sudah dibayar muncul di active classes, Paket 1/2/3 semua masuk situ, info juga di situ").

## Masalah
Halaman `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx` menampilkan pesanan Midtrans (canonical) yang **belum ditempatkan ke batch** sebagai kartu terpisah di paling atas (sebelum judul "My Classes"). Pembelian Paket 1 yang lunas dan Paket 2/3 yang lunas tapi menunggu jadwal tidak masuk "Active Classes & Ready to Learn", sehingga hitungannya 0.

## Perilaku baru
- Setiap pesanan canonical dengan pembayaran **diterima** (`canonicalPayment.paymentState === 'received'`) tampil **di dalam** bagian "Active Classes & Ready to Learn" dan ikut dihitung — untuk Paket 1 (modul/video), Paket 2, dan Paket 3, baik sudah ditempatkan maupun belum.
- Info yang tadinya di kartu atas pindah ke kartu di bagian itu: nama program, label paket, pesan status (`midtransPaymentMessage`), dan aksi yang sudah ada sekarang: "Buka materi" (`/belajar-mandiri/...` bila materi tersedia), "Masuk Kelas" (bila ditempatkan), "Menunggu jadwal kelas" (bila menunggu), masa akses video bila tersedia, dan "Lihat detail pembayaran". Gunakan gaya kartu yang sudah dipakai di bagian Active Classes.
- Kartu paling atas tidak lagi menampilkan pesanan lunas. Pesanan canonical yang **belum lunas / perlu peninjauan / ditutup** tetap ditampilkan seperti sekarang (tempat dan pesannya tidak berubah), supaya instruksi "jangan bayar ulang" tetap terlihat.
- Kartu kelas yang sudah ditempatkan (`placedClasses`) tetap seperti sekarang (sudah ada di bagian Active).
- Satu pesanan = satu kartu; jangan menggabungkan atau menyembunyikan pesanan lunas lain. Pesanan lama (non-Midtrans) dan modul lama tidak berubah.

## Tidak diubah
Pembayaran, penempatan, hak akses video/LMS, database, API/proyeksi server, teks `midtransPaymentMessage`. Hanya tampilan halaman ini (+ teks terjemahan id/en bila perlu label baru).
