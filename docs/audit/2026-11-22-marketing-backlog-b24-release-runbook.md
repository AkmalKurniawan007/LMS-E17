# B24 — Panduan rilis terbatas marketing E17Course

**Status: panduan siap ditinjau, keputusan rilis masih NO-GO.** Pengguna akan menjalankan B23 sendiri. Kandidat, target, deployment sebelumnya, dan petugas operasi belum dikonfirmasi. Dokumen ini tidak memberi izin deploy, ekspor/restore data, perubahan konfigurasi, atau aktivasi pembayaran.

## 1. Bukti dan risiko yang perlu dibawa ke review

| Area | Bukti sekarang | Syarat untuk rilis |
|---|---|---|
| UAT marketing | [Pra-UAT B23](2026-11-22-marketing-backlog-b23-dummy.md): 13/13 dummy pada jalur kontrol `reason=idle`; login biasa mereproduksi kegagalan Server Action saat pindah ke checkout pada Next dev lokal. | Pengguna mencatat hasil B23 di target uji: daftar/login biasa, halaman program/harga, dan ringkasan checkout. Gagal atau belum diuji pada alur wajib berarti tunda. Jangan perlakukan workaround `reason=idle` sebagai lulus login biasa. |
| Gateway dan callback | [B18 cancel](2026-11-22-marketing-backlog-b18-cancel.md) lulus untuk satu BNI VA unpaid; expire, deny, dan retry live belum terbukti. Refund manual. Gateway Sandbox sebelumnya terverifikasi nonaktif; status itu bukan jaminan sesudah rilis. | Tetapkan apa yang masuk scope tetapi jangan menyamakan rilis aplikasi dengan izin aktivasi. Periksa flags dan akun di target secara baca-saja. URL tunnel trial tidak boleh menjadi callback rilis. Bila konfigurasi Dashboard lama belum dipulihkan, catat dan serahkan ke operator; jangan mengasumsikan sudah. |
| Regresi / hak akses | [Pra-regresi B22](2026-11-22-marketing-backlog-b22-precheck.md): 362/362 terfokus; 102 catatan gagal lama tetap ada. [B17](2026-11-21-marketing-backlog-b16-b19.md) hanya patch/fixture chat lokal. Kontrak checkout manual dan modular sudah diperiksa di [B14–B15](2026-11-21-marketing-backlog-b14-b15.md), bukan bukti ACL/RLS target. | Selesaikan gerbang B19/B22; cek kompatibilitas schema dan RPC di target untuk kandidat nyata. Hak akses belajar tetap terpisah dari status paid/kredit. Jangan memasukkan patch chat/DDL tanpa review dan izin terpisah. |

## 2. Pilih kandidat minimum (aplikasi saja)

- **Yang diusulkan:** artefak aplikasi teridentifikasi untuk alur marketing inti: katalog/program/harga, auth pembeli, dan checkout dengan opsi transfer manual tetap tersedia. Jalur Midtrans yang terbundel tidak memberi izin aktivasi; pastikan checkout gateway tetap di keadaan yang disetujui. Jika bagian kandidat tidak kompatibel dengan schema/konfigurasi yang sudah ada, hentikan. Jangan menambal DB saat smoke.
- **Yang dikecualikan:** migrasi/patch SQL (termasuk B17), perubahan provider dan kredensial, perubahan callback, scheduler/reconcile sweep, WhatsApp/Fonnte, tooling trial, data fixture, dokumen internal, dan output `.pi/`, graph/log/cache. Refund dan pembayaran real-money tidak termasuk.
- Branch kerja `main` saat review menunjuk `236fc39` dan tidak bersih. Checkout/payment/webhook lokal berubah, dan ada rute cron lokal yang belum dilacak. **HEAD maupun seluruh worktree bukan kandidat yang disetujui.** Bila diff kandidat menyentuh komponen sensitif itu, pisahkan perubahan atau review tiap perubahan beserta kontrak yang dibutuhkan; jangan hanya mengecualikan satu file jika dependency masih berubah. Bandingkan dengan *deployment yang benar-benar melayani traffic*, bukan dengan tebakan commit.
- Sebelum keputusan B25, catat: `target dan host`, `deployment saat ini`, `commit + ID artefak kandidat`, `diff/hash allowlist`, `build/preview yang lulus dengan konfigurasi target tanpa secret`, `keputusan B23`, `hasil B22 final`, `pemilik rilis/rollback`, dan `jatah waktu + kriteria stop`. Kandidat keputusan harus menunjuk artefak yang sama dengan yang diuji. Jangan memulai deployment untuk mencari tahu kandidatnya.

## 3. Backup dan kesiapan rollback

| Siapkan sebelum rilis | Bukti yang wajib dibawa |
|---|---|
| Artefak sebelum rilis | ID deployment yang aktif, commit/build, domain/alias, waktu pencatatan; operator dapat memilih artefak itu kembali tanpa rebuild dari branch kotor. |
| Kompatibilitas | Versi schema/RPC dan aturan akses yang diperlukan oleh **kandidat dan versi pemulihan**. Cocokkan juga kontrak webhook jika endpoint versi lama mungkin kembali menerima notifikasi. Tidak cocok atau tidak diketahui → jangan rollback otomatis. |
| Titik pemulihan data | Operator berizin membuktikan ketersediaan snapshot/PITR dan waktu pemulihannya sesuai kebijakan. Tetapkan cakupan DB (termasuk Auth dan Storage metadata bila relevan), strategi terpisah untuk isi objek Storage, retensi, akses, dan target pemulihan (RPO/RTO). Jangan anggap snapshot DB mencakup isi file Storage. |
| Bukti pemulihan | Uji kemampuan memilih artefak aplikasi sebelumnya di preview. Jika pemulihan data diperlukan, siapkan latihan restore **terisolasi** dengan izin dan dataset yang sesuai, bukan restore langsung produksi. Catat hasil aktual atau `belum diuji`. |

Simpan referensi dan waktu di catatan operasi privat. Catat nama/versi konfigurasi, bukan nilai secret, cookie, atau data pelanggan. B24 tidak menjalankan backup atau uji restore; kekurangan bukti tetap menjadi blocker.

## 4. Smoke dan pembanding nonmutasi — setelah B25/B26 disetujui

Gunakan host yang disetujui, jendela anonim tanpa cookie maupun JavaScript, dan jangan mengikuti redirect otomatis ke host lain. Ulangi pemeriksaan yang sama sebelum dan sesudah deployment; catat waktu, versi, status, serta hasil lulus/gagal. `PageTracker` mengirim page view dari JavaScript, dan middleware bisa menyegarkan sesi pada request yang memakai cookie: jangan memakai sesi pembeli sebagai smoke baca-saja. Verifikasi ulang jalur di **artefak akhir** sebelum mengeksekusi.

| Pemeriksaan | Harapan | Batas |
|---|---|---|
| Artefak dan halaman publik | Deployment/host cocok; GET anonim `/` dan satu `/program/<slug-uji>` menampilkan halaman yang diharapkan, berjalan tanpa redirect ke origin tak disetujui. Nama program/paket dan harga cocok dengan baseline yang disetujui. | Tanpa JS, tidak login. Redirect bahasa yang sudah dicatat boleh, redirect tak dikenal stop. |
| Guard checkout | GET anonim `/checkout?program=<slug-uji>&tier=<tier-uji>` diarahkan ke login origin yang sama, dengan target kembali yang benar. | Berhenti pada redirect; jangan submit login atau checkout. |
| Transfer manual | Keberadaan opsi dan nominal diperiksa pada preview dengan fixture atau catatan UAT. Untuk target rilis, gunakan pembanding konfigurasi agregat read-only yang disetujui bila tersedia. | Jangan membuka sesi akun live, memuat nomor rekening ke log, mengunggah bukti, atau membuat order. HTTP anonim sendiri tidak membuktikan transfer berhasil. |
| Gateway dan order | Jika disetujui, metadata agregat baca-saja: environment aktif sesuai kebijakan, tidak ada perubahan aktivasi oleh rilis; catat anomali saldo/status/akses untuk review. Perubahan normal dari transaksi pelanggan bukan dengan sendirinya kegagalan. | Tanpa per-order read atau replay. Jangan klik **Periksa Status Pembayaran**: itu dapat menyimpan observasi/closure. Jangan panggil callback, endpoint cron, atau reconcile RPC. |

## 5. Stop, rollback aplikasi, dan handoff

1. **Stop** bila versi/target salah, smoke wajib gagal, login/checkout tidak bisa digunakan sesuai bukti, harga atau transfer berubah di luar scope, ada indikasi kebocoran/akses belajar tak sah, atau status konfigurasi pembayaran tidak sesuai. Jangan lakukan deploy kedua atau menjalankan sweep untuk mengonfirmasi.
2. Operator berwenang menilai apakah pembalikan **aplikasi saja** aman terhadap schema dan data terbaru. Jika aman, dan diizinkan, kembalikan traffic ke artefak sebelumnya yang tercatat. Ulangi smoke nonmutasi dan pastikan pengguna kembali ke versi yang dimaksud.
3. Jika kompatibilitas atau hasil deploy tidak diketahui, hentikan dan cek keadaan aktual tanpa menulis. Bila versi lama dapat salah memproses webhook, menurunkan keamanan, atau mengganggu settlement, jangan pindah traffic secara otomatis; review mitigasi/perbaikan terarah. Jangan restore seluruh DB, menghapus invoice/order/ledger, atau mengembalikan kebijakan akses permisif.
4. Catat waktu, keputusan `terima / tunda / tolak`, alasan, bukti, pemilik tindak lanjut, dan hasil rollback jika ada. **B25** memerlukan izin rilis eksplisit; izin aktivasi pembayaran tetap keputusan lain. **B26** belum dimulai.

Lihat [handoff tes pengguna dan rancangan awal B23–B24](2026-11-22-marketing-backlog-b23-b24-prep.md) serta [rujukan rollback historis](MARKETING_PRODUCTION_SECURITY_ROLLOUT.md). Rujukan historis bukan bukti schema atau konfigurasi target sekarang.
