# Rekonsiliasi harian tagihan Midtrans Core

Draf ini menambah satu RPC baca saja, terbatas untuk `service_role`. Cron pembayaran yang sudah ada (`30 17 * * *` UTC, 00.30 WIB) tetap menyapu SNAP lebih dahulu, lalu maksimal 20 tagihan Core tertua dengan charge tercatat. Logika penyelesaian pembayaran tidak diganti: jalur Core tetap memeriksa tagihan yang tepat dan meminta status Midtrans. Tagihan baru dapat ditemukan sebelum kedaluwarsa; tagihan tidak ditutup hanya berdasarkan waktu lokal. Tagihan tanpa bukti charge tercatat tidak masuk daftar ini. Jika lebih dari 20 tagihan tertua tetap bermasalah, tagihan di belakangnya baru terpilih setelah ada ruang; pantau hasil cron.

1. Uji offline: `bash supabase/drafts/midtrans-core-sweep/run-isolated.sh` memakai image `postgres:17` lokal, tanpa jaringan. Bila perlu berikan path ke tangkapan `prod-capture.json` sebagai argumen pertama.
2. Sebelum migrasi dengan izin pengguna: jalankan ulang `00_preflight.sql` hanya baca. Jika definisi, kolom, atau hak akses tidak cocok, berhenti untuk review. Aplikasi bisa dipasang lebih dulu: ketika RPC belum ada, cron mencatat satu peringatan dan tetap menyelesaikan jalur SNAP. Setelah persetujuan dan review, promosikan `01_apply.sql` ke migrasi dan cek ulang hak akses RPC serta respons cron.
3. `02_rollback.sql` hanya menghapus RPC sehingga cron kembali ke SNAP. Tagihan yang sudah dilunasi/ditutup tidak diubah oleh rollback; jangan membalikkan efek pembayaran dengan skrip ini.

Jadwal tambahan Vercel: `/api/cron/registration-orphans` tiap hari pukul **19.00 UTC (02.00 WIB)**, memakai `Authorization: Bearer <CRON_SECRET>`. Pembersihan mengulang cek kepemilikan dan ketiadaan objek sebelum finalisasi, dan hanya menangani draf/metadata kedaluwarsa. Cek batas jumlah cron pada paket Vercel sebelum rilis.

`/api/cron/admin-payment-whatsapp` tidak dijadwalkan: database mencegah klaim bersamaan, tetapi Fonnte tidak diberi kunci idempotensi; jika pesan diterima lalu balasan/gagal pencatatan hilang, klaim ulang bisa mengirim pesan ganda. Pemicu yang sudah ada tidak berubah. Endpoint ini dan pengingat kelas menerima Bearer, atau admin POST dari origin yang sama; `?secret=` bukan autentikasi.
