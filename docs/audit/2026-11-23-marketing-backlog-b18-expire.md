# B18 — Kedaluwarsa alami Midtrans Sandbox

**Lulus untuk kedaluwarsa alami dengan satu pemeriksaan status melalui aplikasi.** Ini bukan bukti notifikasi otomatis atau ACK provider. Trial menggunakan tepat satu BNI VA Sandbox yang tidak dibayar atau dibatalkan manual.

## Bukti 23 November 2026 (WIB)

| Waktu | Hasil |
| --- | --- |
| 15:26:02–15:35:36 | Enable sekali, checkout satu VA, lalu disable sekali. Kedua perubahan status gateway `COMMITTED`. |
| 16:34:01.443 / 16:49:01.443 | Invoice kedaluwarsa alami; masa tunggu 15 menit berakhir. Tidak ada perubahan jam. |
| 16:54:08 dan 17:13:30 | SELECT `READ ONLY` mengikat satu order dan invoice yang sama. Status tersimpan `pending` / `bank_transfer` / `unpaid`; belum ada penutupan. |
| 17:14:26 | Setelah pengguna login, Chromium di runtime pengganti lokal mengklik **Periksa Status Pembayaran** sekali. Satu POST pada halaman order terikat; UI menampilkan **Pesanan ditutup.** |
| 17:14:56 | SELECT `READ ONLY`: observasi `expire` / `bank_transfer` / `unpaid`, tepat satu `provider_expired`, order dan intent `cancelled`. Invoice tetap `prepared`, fulfillment `pending`, tanpa pembayaran, settlement, pembayaran terlambat, reservasi kredit, grant, enrollment, atau akses video. Gateway Sandbox aktif: 0. |
| 17:17:49 | Pengguna mengonfirmasi **Payment Notification URL** Sandbox kosong setelah **Remove URL** dan reload. Verifikasi lokal: 0 listener pada port trial, 0 proses/sesi milik trial; receipt tunnel exit 0. Runtime pengganti dan Chromium sudah dihentikan lebih dahulu. |

Percobaan membuka login di runtime callback awal terblokir sebelum klik karena distribusi `date-fns` tidak lengkap. Paket resmi versi yang sama diverifikasi terhadap integritas lockfile dan diekstrak hanya ke salinan pengganti. 296 file aplikasi dan inventaris direktorinya cocok dengan mirror aktif. Login pada runtime pengganti HTTP 200 dan tampil di Chromium; runtime tersebut tidak diberi tunnel. Runtime callback asli tidak diubah sebelum shutdown.

Bukti pengikatan, snapshot, percobaan tunggal, dan penutupan dipertahankan di direktori privat yang ditunjuk oleh `b18-expire-renewed-draft-root.txt` dan `b18-expire-trial-callback-root.txt` pada ledger B18. Kondisi Dashboard berdasarkan konfirmasi pengguna, bukan inspeksi independen.

Checklist: hanya **D112 (Uji lifecycle expire)** ditambah. Deny, refund, callback/ACK otomatis, dan retry nyata masih di luar bukti ini. Tidak ada VA kedua, status retry, sweep, penempatan kelas, aktivasi Production, migrasi, atau deploy.
