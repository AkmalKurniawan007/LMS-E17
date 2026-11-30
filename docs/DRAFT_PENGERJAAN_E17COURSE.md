# Draft pengerjaan E17Course — v0.1

**Status: untuk kamu koreksi; belum disetujui untuk implementasi.** Dokumen ini menjadi patokan lingkup setelah disetujui. [Laporan audit](AUDIT_REPORT.md) menjelaskan masalah dan buktinya. [FIX_PLAN.md](FIX_PLAN.md) menjelaskan file, tes, dan pembagian kerja teknis. Kalau keduanya berbeda dari keputusanmu, perbarui dokumennya dulu sebelum coding.

## 1. Target dan batasan

Target tahap ini: akun dan akses lebih aman, alur pembeli dan LMS yang sudah ada lebih andal, dan fitur yang belum benar-benar bekerja tidak mengaku berhasil. Usulan saya adalah **perbaiki fungsi inti dulu, lalu bereskan pengalaman pengguna dan kualitas operasional**. Alternatifnya adalah sekaligus membangun fitur demo menjadi fitur penuh; itu menambah keputusan produk, tes, dan waktu. Draft ini tidak memasukkan perluasan itu tanpa persetujuan.

Yang harus tetap berjalan: login/pendaftaran yang sudah ada, katalog dan harga, Transfer Manual, pesanan Snap lama, serta publikasi modul/video oleh admin. **Self Paced hanya membuka modul/video yang benar-benar dibeli; Expert/Complete mendapat materi sesuai paket, dan akses kelas baru ada setelah penempatan batch yang sah.** Jangan memberi enrollment otomatis atau membuka materi lain demi memperbaiki tombol.

Arah pembayaran yang dipertahankan: **QRIS dan BNI VA** untuk pilihan Core baru, dengan total dan status yang diverifikasi server serta pencatatan bayar meski tab ditutup. GoPay hanya dipertahankan untuk pesanan lama; tidak menambah bank atau pilihan dompet. Data transaksi, refund/koreksi, serta riwayat pesanan lama tidak ditulis ulang. **Core tetap OFF dalam pengerjaan ini; Midtrans Production dan pemasangan ke database Produksi adalah keputusan terpisah.**

Tidak ada perubahan identitas/tampilan besar, pengaktifan WhatsApp/scheduler pembayaran, AI administrasi baru, atau pembukaan landing sertifikat publik dalam lingkup usulan ini. `/verifikasi` tetap **Coming soon**, sementara `/verify/[certId]` yang sudah ada dipertahankan. Tidak ada commit, push, deploy, migrasi live, perubahan akun lama atau penggunaan data siswa nyata tanpa izin terpisah.

## 2. Yang akan dibuat dan cara kamu mengeceknya

Semua pekerjaan masih **belum mulai** dalam draft ini. ID di kolom pertama mengikuti `FIX_PLAN.md`.

| ID | Yang akan dibuat | Contoh yang harus terbukti sebelum disebut selesai |
|---|---|---|
| **1.1 Akun baru** | Ganti kata sandi awal bersama dengan undangan unik. Status admin membedakan undangan dikirim, gagal, atau akun belum aktif. Cara menangani impor tanpa email dan akun lama belum diputuskan. | Akun admin, mentor, dan siswa baru tidak bisa login dengan kata sandi default. Undangan palsu, kedaluwarsa, dan dipakai ulang ditolak. Kegagalan pengiriman tidak dilaporkan sukses. |
| **1.2 Helpdesk** | Siswa hanya melihat dan membalas tiket miliknya sebagai siswa. Petugas admin yang sah dapat membalas dan mengubah status. Aturan ini juga ditegakkan di database. | Admin menangani tiket, siswa tidak bisa mengubah status staf atau melihat tiket siswa lain, dan kemampuan membalas tiket sendiri tetap ada. |
| **1.3 Checkout dan database** | Satukan petunjuk dan prasyarat SQL untuk instalasi baru atau upgrade. Uji Transfer Manual paket/modul, Snap lama, Core OFF, dan akses belajar setelah pembayaran atau placement. | Database lokal sintetis berhasil dipasang dan di-upgrade; perbedaan definisi yang penting ditolak; rollback dormant teruji tanpa menghapus histori. Test pesanan mempertahankan jumlah dan hak akses yang tepat. Tidak ada transaksi live. |
| **1.4 Pengelolaan staf** | Suspend hanya dilaporkan berhasil setelah akun benar-benar tersuspensi. Penggantian batch mentor tidak boleh menghapus penugasan lama kalau penugasan baru gagal. Status perubahan role tidak disamakan dengan sinkronisasi metadata. | Simulasikan ban/insert gagal: UI tidak mengaku sukses dan tidak kehilangan assignment lama karena gagal mengganti. Hasil parsial lintas sistem dijelaskan. |
| **2.1 Pengingat dan tombol kelas** | Pisahkan email terkirim, gagal, simulasi, dan notifikasi aplikasi. Perbaiki tombol pembeli/siswa yang tidak punya tujuan. | Pengiriman dummy gagal tidak dihitung sebagai terkirim; klik tujuan dari kelas aktif membuka area LMS yang benar, pengguna tanpa hak tetap tidak mendapat kelas. |
| **2.2 Sertifikat dan portofolio** | Usulan: sembunyikan kontrol template global/distribusi massal yang saat ini hanya simulasi. Pertahankan template per batch, penerbitan/pencabutan yang nyata, dan review portofolio dari daftar. Hapus rute demo jika tidak diperlukan; hubungkan ke data nyata hanya jika dipilih. | Admin tidak pernah melihat klaim “berhasil didistribusikan” tanpa hasil nyata. Jalur sertifikat dan review yang sudah dipakai tetap berfungsi. |
| **2.3 Chat siswa dan mentor** | Di ponsel, pilih ruang → baca/balas → kembali. Saat berganti ruang, jangan tampilkan pesan lama di ruang yang baru dipilih. | Dua ruang yang dibuka cepat dengan respons berbeda kecepatan tetap menunjukkan percakapan yang benar. Desktop tetap bisa memakai dua panel. |
| **3.1 Data admin** | Bedakan log aktivitas biasa dari audit resmi. Sinkron kurikulum hanya melaporkan yang benar-benar tersimpan. Daftar admin punya halaman lanjutan dan membedakan kosong dari gagal dimuat. | Baris lebih dari satu halaman tidak hilang. Kegagalan sinkron tidak dihitung sukses, dan admin tahu mana catatan yang berasal dari aksi server. |
| **3.2 Asisten belajar** | Pastikan pembaruan indeks materi/panduan tersimpan utuh atau tidak sama sekali. Pertahankan izin batch, sumber jawaban, dan review manusia sebelum publish kuis. | Gagal di tengah indeks tidak meninggalkan versi separuh terbarui; draf tidak terbit tanpa review. Tidak menambah fitur Asisten Administrasi. |
| **3.3 Aksesibilitas dan progres** | Modal login checkout bisa dipakai dengan keyboard; notifikasi bisa dibuka, dan progres materi menampilkan gagal/coba lagi alih-alih spinner macet. | Cek Tab/Escape/fokus kembali, label input, dan kegagalan muat/simpan progres pada skenario uji. |
| **3.4 Bukti siap tinjau** | Sediakan cara uji ulang dan daftar hasil per fitur. Pisahkan tes otomatis, SQL dummy, browser, dan bukti provider historis. | Setiap pekerjaan punya hasil tes/diff yang bisa dicek. Yang belum diuji ditulis sebagai batasan, bukan dianggap lulus. |

## 3. Yang masih kurang sebelum pelaksanaan

| Keputusan | Usulan sementara | Mengapa perlu dikonfirmasi |
|---|---|---|
| **K1 — Undangan siswa impor** | Gunakan undangan email untuk semua akun login yang punya email valid. Jangan buat kata sandi bersama untuk siswa tanpa email. | Kalau sekolah punya siswa tanpa email pribadi atau memakai akun yang dibagikan admin, kita perlu alur aktivasi aman yang tetap memungkinkan mereka masuk. **Ini memengaruhi tugas 1.1.** |
| **K2 — Sertifikat massal dan template global** | Sembunyikan keduanya dulu; pertahankan alur sertifikat nyata per batch. | Jika admin wajib bisa upload dan membagikan sertifikat massal di rilis pertama, kita perlu menetapkan format file, aturan mencocokkan siswa, preview, dan penanganan file/tujuan salah. **Ini lingkup tambahan, bukan sekadar mengganti tampilan.** |
| **K3 — Tujuan tombol “Buka kelas”** | Utamakan langsung ke kelas/batch yang sah jika ada, jika belum ada halaman yang cocok arahkan ke daftar kelas LMS yang valid. | Perlu dipastikan mana pengalaman yang kamu inginkan setelah pembelian dan placement, terutama jika pengguna punya beberapa kelas. |
| **K4 — Detail review portofolio** | Pertahankan review dari daftar; pensiunkan route demo bila tidak digunakan. | Kalau mentor butuh halaman detail khusus untuk melihat proyek, bukti dan riwayat revisi, tentukan isi dan tindakan yang dibutuhkan sebelum menyambungkannya. |

**Yang belum bisa dibuktikan oleh audit:** baseline SQL target yang benar-benar akan dipakai, lingkungan browser dummy yang akan digunakan untuk penerimaan, serta operator dan jadwal rilis. Sebelum mengubah database yang melayani pengguna, wajib punya hasil perbandingan target, rehearsal, rollback, dan persetujuan operator. Persetujuan merchant Midtrans adalah kebutuhan lain; bukan bagian dari buka akses database.

## 4. Cara memakai draft sebagai patokan

1. **Koreksi draft lebih dulu.** Jika ada hasil yang tidak sesuai, sebutkan K1–K4 atau ID tugas dan hasil yang kamu inginkan. Tandai perubahan sebagai **kerjakan sekarang**, **tunda**, atau **di luar lingkup**. Jangan diam-diam menambah fitur atau mengubah batasannya.
2. **Kunci versi sebelum coding.** Persetujuan draft menyetujui perilaku dan lingkup. Mulai implementasi hanya setelah izin mulai. Untuk area belum diputuskan, jangan menebak; kerjakan bagian lain yang tidak bergantung padanya.
3. **Kerjakan per paket kecil.** Mulai 1.1 + 1.2 setelah K1 jelas, sambil memetakan 1.3. Tugas 1.4 menunggu 1.1 pada file staf yang sama. Setelah gerbang data dan keamanan, lanjut Fase 2 lalu Fase 3. Pembagian agen dan tes mengikuti `FIX_PLAN.md` dan `AGENTS.md`.
4. **Laporkan hasil per ID.** Tunjukkan perubahan yang terlihat, bukti tes yang dijalankan, perubahan yang menyimpang dari draft jika ada, dan yang belum lulus. Jika perlu perilaku/fitur baru, kembali minta persetujuan lingkup. Izin deploy, migrasi, akun produksi, dan pembayaran live selalu terpisah.

**Perkiraan:** 10–19 hari kerja sampai siap ditinjau jika usulan lingkup ini disetujui dan prasyarat tes tersedia. Bukan tenggat pasti; fitur baru seperti distribusi sertifikat nyata serta persetujuan Produksi tidak masuk hitungan.
