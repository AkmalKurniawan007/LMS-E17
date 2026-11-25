# B12 — Pemeriksaan browser marketing lokal

**Status: matriks B12 selesai; 12/12 pemeriksaan lokal lulus pada scope di bawah.** Bukan UAT produksi atau bukti pembayaran. Acuan: `docs/perencanaan/Backlog_Web_Marketing_2026-11-19.xlsx`, B12. Bukti: `.superpowers/sdd/2026-11-21-marketing-backlog-resume/b12-browser-final.txt` (SHA-256 `53f244764e9625c031e8f4ae837870de62365d5ff8129cd52c8e636752e2ed84`, exit 0).

| Alur | Hasil | Yang benar-benar diuji |
| --- | --- | --- |
| Landing | PASS | Browser menampilkan heading dan program fixture. |
| Program | PASS | Detail menampilkan nama pendek sebagai heading dan nama program penuh pada judul tab. |
| Pricing | PASS | Paket junior fixture, nominal yang benar, dan tombol pilih modul tampil. |
| Login | PASS lokal | Kredensial dummy salah ditolak. Pada jalur masuk ulang `reason=idle`, kredensial dummy benar dan profil terverifikasi oleh server action; checkout tujuan tetap dipertahankan. Lihat batasan cold runtime di bawah. |
| Register | PASS lokal | Submit diterima fixture tanpa sesi; UI meminta konfirmasi email. Verifikasi email tidak dijalankan. |
| Recovery | PASS lokal | Submit diterima fixture dan UI menampilkan “Permintaan Diterima”. Tidak mengirim email atau menyelesaikan reset. |
| Buyer checkout | PASS lokal, tanpa bayar | Pengunjung diarahkan ke login dengan `next` utuh; setelah masuk paket lengkap tampil dan tujuan transfer kosong dilaporkan. Tidak klik bayar, tidak buat pesanan. |
| History pembelian | PASS lokal, kondisi kosong | Tanpa sesi diarahkan ke login; setelah masuk, “Belum Ada Kelas atau Pesanan” tampil. Kartu pesanan terisi tidak diuji. |
| Navigasi learning | PASS lokal, publik | Klik CTA pricing → katalog belajar mandiri. Browser menerima katalog kosong dari fixture, bukan error. Akses materi berhak/LMS tidak diuji. |

## Lingkungan dan batasan

- Next.js 16.3.3 dev (Webpack) pada mirror privat dan loopback; Chromium headless dengan profil bersih. Empat aset siswa tidak disalin/dibaca. Dependensi Next berasal dari instalasi yang ada dan binding Linux terverifikasi; paket utama dipindahkan ke filesystem Linux untuk menghindari hambatan I/O WSL. Tidak ada perubahan kode aplikasi.
- Auth, PostgREST dan metadata katalog disimulasikan oleh HTTP fixture loopback. Cookie browser dan server action Next nyata, tetapi policy Supabase, provider, email, WebSocket Realtime, Google Fonts, dan gambar eksternal tidak divalidasi. Browser menolak jaringan eksternal. Tidak ada akun pelanggan, panggilan produksi atau Midtrans.
- Pada percobaan 8, login tanpa parameter `reason=idle` pada dev dingin tidak mencapai navigasi yang dapat dibuktikan oleh browser; log Next mencatat satu 404 `Failed to find Server Action` ketika rute checkout baru dikompilasi. Jalur ini tetap **belum terverifikasi**, bukan dinyatakan rusak di produksi. Run akhir juga mencatat reset koneksi saat navigasi cepat di server dev, tetapi tanpa exception JavaScript browser atau kegagalan assertion. Runtime dan fixture dihentikan; port loopback tidak lagi listening.
- Recovery penuh, email, checkout dengan rekening aktif, riwayat berisi transaksi, pembelajaran berhak, mobile/cross-browser, serta pembayaran memerlukan pengujian lain. Tidak ada deploy atau push.
