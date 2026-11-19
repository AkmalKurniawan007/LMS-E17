# Penyelesaian web marketing E17 — rancangan untuk ditinjau

**Status:** APPROVED FOR PHASED IMPLEMENTATION — pengguna memilih “Setuju, lanjutkan bertahap” setelah reviewed draft ditampilkan. Bukan izin apply/deploy, ganti koneksi aplikasi, pembayaran atau outbound nyata.
**Target pengguna:** Supabase `qkvjkcakxwiwmevgrgku`.
**Tujuan:** Pembeli bisa masuk, memilih produk, membayar, menerima akses yang benar; admin bisa mengelola produk, pelanggan, transaksi, dan laporan tanpa proses konfirmasi manual untuk pembayaran gateway yang sah.

## 1. Kebutuhan dan keputusan pengguna

- Login Google/email, pendaftaran, dan lupa password berfungsi sebagai satu alur marketing.
- Program/materi/harga dikelola admin, bukan perubahan kode setiap ada program baru.
- Admin melihat pengguna terdaftar, aktivitas login yang tercatat, pesanan, dan pembayaran.
- Gateway yang telah dipilih: **Duitku**; QRIS/VA sesuai kanal merchant yang aktif.
- Paket1: pembelian modul terpisah dengan harga masing-masing dan beberapa video per modul. Paket2/3: paket program penuh sesuai manfaat tier.
- Pembayaran sah membuka akses otomatis sesuai pembelian.
- WhatsApp untuk **pembeli dan admin**. Koreksi terakhir pengguna: admin mendapat pemberitahuan **real-time saat pembayaran masuk**, bukan menunggu ringkasan terjadwal.
- Pengguna juga memilih pengingat pesanan belum dibayar. Tidak meminta pengingat kelas dalam klarifikasi terbaru.
- Laporan data per bulan tersedia di dashboard admin.
- Belum ada penyedia WhatsApp otomatis.

## 2. Pendekatan

### Jalur utama: lanjutkan sistem yang ada

Pertahankan Next.js/Supabase, model modul/bundle, halaman marketing/admin yang ada, dan adapter Duitku. Perbaiki integrasi secara bertahap dengan transaksi database, kontrak server ketat, dan pengujian sebelum aktivasi produksi. Ini pilihan koordinator karena mempertahankan pekerjaan pengguna dan keputusan produk sebelumnya; tidak membangun ulang LMS atau pindah gateway.

Untuk WhatsApp, koordinator mengusulkan Meta WhatsApp Business API langsung dengan adapter terpisah. Alternatif yang dipertimbangkan: provider pihak ketiga yang dapat mempermudah onboarding tetapi menambah tarif/ketergantungan. Proposal Meta **belum merupakan pernyataan bahwa pengguna memiliki akun atau sudah menyetujui biaya**. Jika Meta tidak dapat diaktifkan, adapter dapat diganti; pengiriman nyata tetap nonaktif sampai operator menyelesaikan onboarding/konfigurasi dan menyetujui aktivasi.

Tidak memakai WhatsApp Web tidak resmi/otomasi perangkat pribadi. Tautan wa.me tetap boleh untuk chat manual tetapi bukan pengganti pengiriman otomatis.

## 3. Kondisi aktual dan batas bukti

- Source dari tiga coder terdahulu tersimpan setelah mereka dibatalkan; bukan hasil implementasi yang sudah diterima. Tidak boleh menimpa pekerjaan tersebut atau menganggapnya selesai.
- Snapshot pemulihan sebelumnya `/tmp/e17-production-recovery-before.bmag_l4c/` berisi 372 berkas terpilih; keberadaan harus diperiksa lagi sebelum dipakai. Pembanding pekerjaan dibatalkan yang lebih lama hilang.
- Koordinator telah menjalankan dua query metadata produksi baca-saja. Capture `2026-11-04 02:42:03.759391+00`: PG `170006`, transaksi read-only, role `supabase_read_only_user`.
- Belum ada relasi public `course_modules`, `course_module_lessons`, `module_access_grants`, `checkout_order_items`, `payment_invoices`, `notification_outbox`, `login_events`.
- Checkout/program/tier/curriculum/users/video_access/notifikasi/payment_accounts ada. Kolom diketahui, tetapi function/policy/trigger/ACL penuh dan kontrak runtime belum ditelaah. `checkout_orders.program_id` TEXT; `users.role` nullable; users tidak mempunyai updated_at; curriculum mempunyai video_url.
- Produksi PG17.6 berbeda dari staging historis PG17.11. Draf staging tidak siap dipakai ulang. Tidak menyatakan data produksi kosong atau melakukan backfill otomatis.
- Tes offline dan tsc sebelumnya tidak membuktikan browser, pembayaran, SQL engine, hak efektif, atau concurrency bekerja.

## 4. Batas keselamatan

- MCP tetap read-only/project-pinned. Pemeriksaan koordinator hanya katalog/metadata, tanpa baris bisnis, secrets, Auth rows, .env, maupun credential/token store.
- Implementasi kode bukan persetujuan migrasi produksi, mengubah koneksi aplikasi, deploy, transaksi uang nyata, atau mengirim email/WhatsApp nyata.
- Jangan commit/push/reset atau install dependencies tanpa izin. Lindungi file dirty/CRLF dan migrasi zero-byte dengan typo yang sudah ada.
- Fresh session + canonical public.users.role untuk admin. Buyer role NULL sah; tidak otomatis diberi role siswa. Mentor bukan admin dan tidak mempunyai akses global.
- Hak pembelian lama, termasuk junior full-program lama, tetap dihormati. Tidak ada blanket backfill tier/role, pembatalan hak lain, hard delete katalog berbayar, atau rewrite helper lama semata untuk memenuhi hash lama.
- Kegagalan DB/policy/konfigurasi ditampilkan jujur, bukan data kosong atau checkout fallback ke harga paket penuh.

## 5. Alur akun

- Satukan entry point Google menggunakan alur Supabase OAuth/PKCE server callback yang kompatibel dengan sesi cookie Next.js. Jangan mencampur dua alur tanpa kebutuhan; Google ID-token yang sudah ada harus direview/diganti secara sadar, bukan ditambahkan alur ketiga.
- Semua return path memakai satu validator: hanya path internal yang diizinkan; tolak absolute URL, //, backslash/encoded bypass, parameter tak dikenal yang berbahaya. Locale id/en dan parameter **modules** dijaga utuh sampai 50 UUID, tanpa pemotongan diam-diam. Invalid/duplicate/unknown module selection tidak berubah menjadi semua modul.
- Callback memastikan keberhasilan sesi/profile dengan receipt ketat. Kegagalan profile setelah Auth sukses adalah partial state yang diberitahukan dan bisa dipulihkan secara aman, bukan alasan membuat akun baru berulang.
- Reset password: validasi email, respons tidak membocorkan keberadaan akun, pembatasan permintaan yang dapat diuji, tautan ke origin tepercaya yang dikonfigurasi. Jangan mempercayai Origin/Host arbitrer untuk email pemulihan.
- Halaman penggantian password memerlukan sesi/flow pemulihan yang valid; tautan kedaluwarsa/terpakai menampilkan pemulihan yang jelas. Konteks kembali tidak boleh membuka redirect eksternal.
- Keputusan koordinator setelah builder check: pertahankan route root `/forgot-password` dan `/update-password` yang sudah dipakai LMS, dengan konteks locale dan return path marketing tervalidasi. Tidak menambah route recovery pembeli baru atau mengganti URL LMS. Test kedua jenis entry point dan callback recovery; jangan menganggap sesi login biasa otomatis membuktikan recovery sah.
- Pengguna mengelola profil sendiri dengan allowlist kolom; email tampil read-only dalam milestone ini. Admin data pengguna dipaginasi dan terotorisasi server, tidak memakai klaim role browser.
- Aktivitas login: hanya login marketing yang berhasil diverifikasi server, dengan user_id, waktu, dan metode dari sumber tepercaya. Gunakan dedup berdasarkan peristiwa sign-in tepercaya, bukan tombol/fetch/refresh halaman. Tidak menyimpan password, token, IP, atau sidik perangkat. Bila pencatatan gagal, login tidak dibatalkan dan UI menyatakan cakupan telemetry tidak lengkap.
- Riwayat sebelum fitur aktif tidak direkonstruksi. Tidak menyebut pengguna online hanya dari last-login; fitur presence live bukan lingkup ini.

## 6. Katalog dan akses belajar

- Admin mengelola program, tier/manfaat, modul, pelajaran, harga IDR, urutan, publikasi, dan link video. Program aktif/published baru muncul untuk publik; tampilan tidak bergantung pada daftar program hardcoded.
- Public DTO hanya informasi pemasaran/silabus/preview yang memang publik. video_url berbayar tidak bocor lewat nested select, RSC payload, browser query, atau ACL kolom/tabel yang masih terbuka.
- Paket1 memilih modul di landing belajar-mandiri; checkout menunjukkan pilihan read-only dan link ubah pilihan. Paket2/3 tetap checkout bundle.
- Server memeriksa exact user/program/module/lesson sebelum membaca URL privat; publikasi/draft dan kepemilikan dibedakan. Modul berbayar yang diarsip tidak diam-diam menghapus hak pemilik lama. Draft yang belum pernah dirilis bukan materi publik/buyer biasa.
- Kelas Saya menggabungkan grant modular dan bundle/legacy yang sah tanpa mengubah hak LMS. Paket modular tidak membuat program-wide video_access, enrollment, atau role siswa.
- Bundle memberikan akses materi program sesuai tier. Bila manfaat LMS/batch memerlukan enrollment, hanya pakai mapping program/batch yang valid dan tier expert/complete terverifikasi; tidak memilih batch pertama secara arbitrer. Bila mapping belum siap, pesanan/akses materi tetap tercatat dan admin melihat kebutuhan penempatan batch, bukan membuat enrollment palsu.

## 7. Pesanan, invoice, dan gateway

- Harga, item, program/tier, pembeli, dan jumlah IDR dihitung dari katalog otoritatif server. Snapshot immutable dibuat sebelum menghubungi gateway; perubahan harga/judul/publikasi setelah order tidak mengubah tagihan yang sudah dibuat.
- Validasi max50 modul, UUID, harga integer aman, duplikat, beda program, katalog tidak tersedia, kepemilikan lama, dan akun/kanal pembayaran. Client notes/redirect/tier label tidak pernah menjadi sumber entitlement atau harga.
- Idempotency durable untuk request pembeli dan upaya invoice, dengan binding pembeli + basket + kanal; reuse key beda isi ditolak. Klik ganda, request bersamaan, callback ulang, dan reconnect tidak boleh menggandakan pesanan aktif/charge/grant.
- Invoice tersimpan mengikat order, environment/merchant account, provider reference, amount, channel, status, expiry, attempt key. Jangan mengandalkan catatan bebas. Secret API key tidak disimpan di DTO/kolom publik/log.
- Urutan: transaksi order+items+invoice intent → request Duitku → simpan receipt → tampilkan QR/VA/link valid. Invoice creation tidak berarti paid. Timeout/lost acknowledgment berarti UNKNOWN; tidak otomatis membuat invoice baru atau mengatakan rollback.
- Callback harus memverifikasi signature dan **status langsung dari server Duitku**. Cocokkan hasil dengan invoice tersimpan (termasuk reference/account/environment/amount/order), bukan reference dari callback saja. Return URL bukan bukti pembayaran.
- Satu transaksi DB idempotent memverifikasi receipt, memperbarui pembayaran/order, menerbitkan grant tepat, dan membuat durable event outbox. Auth/outbound email/WA bukan bagian transaksi DB tersebut. Callback ulang paid tidak langsung sukses tanpa memastikan receipt/grant/event yang wajib ada.
- Bedakan keadaan payment pending/paid/failed/expired/unknown dan fulfillment pending/fulfilled/needs_review. Bila uang diterima tetapi persyaratan grant tidak terpenuhi, persist bukti paid dan needs_review melalui jalur terkontrol; jangan mengaku akses telah diberikan atau menghapus informasi uang masuk.
- Status provider ambigu/terlambat dan pembayaran setelah expiry masuk rekonsiliasi; jangan otomatis refund atau memberikan hak atas order yang telah dibatalkan/replaced. Admin bisa melihat mismatch dan menjalankan pemeriksaan ulang terotorisasi yang idempotent.
- Manual transfer yang sudah ada tetap tersedia bila diaktifkan. Hanya admin canonical boleh mengonfirmasi lewat jalur transaksi yang sama dan receipt audit jelas. Direct status patch paid/confirmed oleh buyer atau action lama ditutup. Refund otomatis/chargeback handling penuh bukan lingkup milestone; tampilkan keadaan/refund tercatat tanpa mengarang nominal neto.

## 8. WhatsApp, notifikasi aplikasi, dan pengingat

- **Pembeli:** konfirmasi pembayaran terverifikasi, akses yang tersedia atau pesan bahwa akses sedang diperiksa (tidak menjanjikan akses sebelum grant). **Admin:** peristiwa pembayaran masuk yang sama segera dimasukkan antrean, termasuk mismatch yang memerlukan tindakan.
- Real-time berarti diantrekan segera sesudah commit, bukan ringkasan periodik. Sasaran operasional awal: worker mencoba dalam 1 menit pada layanan sehat dengan scheduler yang mendukung; bukan jaminan WhatsApp diterima dalam 1 menit. Callback tidak menunggu respons WhatsApp.
- Runtime yang ditetapkan koordinator: worker bounded melalui route HTTP khusus dan scheduler eksternal/hosting yang memanggil setiap menit. Otorisasi `Authorization: Bearer` dengan secret server-only; bukan query string, `x-vercel-cron`, atau cookie buyer. Claim/lease/transaksi DB mencegah overlap; batch/time budget terukur dan kelanjutan pada tick berikutnya. Tidak memakai daemon Node/setInterval di Next.js serverless atau mengasumsikan Edge/pg_cron tersedia. `vercel.json` saat ini hanya memiliki cron kelas harian; tetap dipertahankan, tidak diam-diam diubah menjadi minute worker. Penyedia/plan scheduler dan dukungan cadence diperiksa operator sebelum aktivasi; kalau hanya cron harian tersedia, real-time belum siap dan tidak boleh dilaporkan aktif.
- In-app hanya penerima sendiri (termasuk buyer roleNULL); admin oversight memakai jalur eksplisit terotorisasi. Tidak membuka seluruh notifikasi ke semua anggota LMS.
- Admin penerima dipilih eksplisit oleh canonical admin dari pengguna admin valid dengan nomor terverifikasi/opt-in; bukan mengirim ke setiap user yang mengaku admin atau nomor arbitrary dari client. Secrets nomor/config tidak ditulis di dokumentasi ini.
- Penyimpanan penerima yang ditetapkan koordinator: tabel preferensi/kontak notifikasi privat per user/channel dan UI pengaturan admin, bukan daftar nomor hardcoded/env. Admin mendaftarkan nomor sendiri, menyetujui opt-in, memverifikasi kepemilikan, lalu dapat mengaktifkan/mencabut langganan. Perubahan nomor menghapus status verified/active sampai verifikasi ulang; saat dispatch verifikasi kembali user masih canonical admin. Pembeli mengelola kontak/consent sendiri tanpa bisa mengaktifkan penerima admin. Verifikasi nomor memakai kode sekali pakai lewat template autentikasi Meta yang disetujui (kode disimpan hash, TTL10 menit, max5 percobaan; rate limit permintaan/verifikasi per user dan nomor). Selama provider/template belum aktif, status verification blocked dan tidak ada WA nyata. Tidak mempercayai verified_at/role/consent boolean dari client sebagai bukti.
- Catat consent, nomor E.164 terverifikasi/ketentuan kontak, template approved, bahasa, dan preferensi notifikasi. Jika belum siap, tampilkan blocked/not configured; jangan silent success. Jangan memasukkan URL video privat, password/token, atau detail pelanggan yang tak diperlukan ke pesan admin.
- Kontrak provider awal yang ditetapkan koordinator: Meta Cloud API saja. Outbox menyimpan template key/version, language code, parameter terstruktur tervalidasi dan binding event/recipient; bukan teks bebas/URL request dari client. Adapter membentuk request ke host Meta yang diizinkan dengan versi API terkonfigurasi dan tervalidasi berdasarkan dokumentasi resmi saat implementasi. Templat pembayaran, akses, pengingat, dan autentikasi diverifikasi approval-nya saat aktivasi. Provider alternatif memerlukan mapping adapter/kontrak eksplisit, tidak fallback otomatis ke raw-text gateway.
- Durable outbox: event key perorder+jeniskejadian+penerima+channel, atomic claim/lease, retry terukur, dead-letter/manual review. Provider acknowledgment ≠ delivered; catat provider message id/status secara terpisah, verifikasi webhook Meta jika diaktifkan.
- Jangan menjanjikan exactly-once lintas DB/provider. Jika request WA timeout dan hasil tak diketahui, jangan resend membabi buta; rekonsiliasi dengan message id bila tersedia atau needs_review. Deduplikasi callback/outbox lokal tidak membuktikan provider tidak pernah mengirim dua kali.
- Proposal koordinator untuk pengingat: satu pengingat per invoice unpaid pada 1 jam sebelum expiry, hanya jam 08:00–20:00 **Asia/Jakarta**. Job melewatkan jika sudah paid/expired/cancelled, consent dicabut, atau waktu tersisa tidak cukup. Jika baru masuk quiet-hours, jadwal berikutnya tidak boleh melewati expiry; bila lewat, skip. Tidak ada reminder nagging perjam. Nilai ini proposal dalam rancangan, bisa dikoreksi sebelum persetujuan.
- Tidak ada ringkasan WhatsApp terjadwal admin atau pengingat kelas pada lingkup awal, mengikuti koreksi pengguna. Laporan bulanan tetap ada di dashboard.
- Akun Meta Business, nomor pengirim, template approval, tarif, callback HTTPS, dan scheduler merupakan syarat aktivasi operator. Tidak mengasumsikan akun/merchant aktif dari environment variable yang ada.

## 9. Dashboard dan laporan bulanan

- Tambah bagian marketing yang tidak merusak laporan akademik yang ada: daftar pelanggan, last-login/riwayat terverifikasi, pesanan, invoice/status, grant/masalah akses, dan notifikasi gagal. Semua pembacaan/filter/export admin disaring server dan dipaginasi.
- Default bulan berjalan WIB, pilihan bulan/tahun, perprogram/tier, dan status. Batas waktu **[awal bulan, awal bulan berikutnya)** di Asia/Jakarta dikonversi ke UTC; bukan mengambil substring tanggal UTC.
- Definisi awal yang diusulkan koordinator: akun baru berdasarkan created_at; pengguna login unik berdasarkan event login terverifikasi; pesanan dibuat berdasarkan created_at; pembayaran masuk berdasarkan paid_at terverifikasi; pending/failed/expired ditampilkan terpisah; pembelian modul vs bundle dipisahkan.
- Total pembayaran adalah **gross terverifikasi**, bukan payout/net/profit atau saldo settlement. Refund yang benar-benar tercatat dipisahkan. Jangan mengarang biaya gateway/pajak/payout.
- Order/item/grant/invoice join tidak menggandakan pembayaran. Satu pembayaran provider dihitung sekali meski callback diulang. Snapshot item dipakai untuk rincian transaksi historis.
- Data historis yang tidak memiliki paid_at/login event/provenance diberi label legacy/tidak diketahui; jangan menganggap nol berarti tidak ada aktivitas atau menciptakan paid_at dari updated_at tanpa bukti.
- Tampilkan ringkasan dan tabel detail, unduhan CSV/Excel memakai dependency yang sudah ada bila cocok. Ekspor harus konsisten dengan filter, tidak terpotong pagination, berotorisasi lagi, dan menetralisir formula injection dari nama/deskripsi.
- Tidak termasuk akuntansi ledger penuh, laporan audit LMS seluruh domain, data perangkat online real-time, atau data login gagal berisi credential.

## 10. Tahapan pelaksanaan dan gate

1. **Baseline produksi:** lengkapi katalog function/trigger/policy/constraint/index/ACL/role/default privileges untuk objek terdampak, tanpa membaca data bisnis; inventaris source tersimpan dan snapshot baru. Tentukan patch incremental yang cocok baseline aktual; object existing berbeda harus membuat preflight gagal, bukan IF NOT EXISTS menutup drift.
2. **Akun dan jalur kembali:** Google/email/reset/profile dan telemetry; uji mock/security/semantic/lint/build. Google provider/SMTP/origin konfigurasinya diselesaikan privat oleh operator; tidak membaca nilai secret.
3. **Katalog, pesanan, hak akses:** kontrak immutable items dan invoice intent, snapshot/legacy entitlement, private-video protection, transaksi/receipt dan manual confirmation. Uji SQL engine PostgreSQL17 dengan effective roles serta failpoints/races sebelum mengajukan SQL apply.
4. **Duitku:** invoice persistence, callback/status verification, atomic grant/events dan reconciliation, UI payment/history. Sandbox merchant dulu; tidak uji uang nyata.
5. **WhatsApp dan admin report:** consent/templates/outbox/worker/reminder, admin/customer/payments dashboard, report/export. Adapter diuji mock dahulu; no outbound nyata sebelum operator siap dan menyetujui.
6. **Rehearsal dan aktivasi terpisah:** SQL engine test/backup-recovery rehearsal, browser flow di lingkungan isolasi/nonproduksi, reviewed diff dan patch spesifik produksi; baru minta persetujuan operator untuk migration/env switch/deploy/real payments/outbound. MCP tidak ditingkatkan menjadi writable.

Implementasi substantif wajib didelegasikan ke coder nine-router/pi; koordinator OpenAI meninjau diff terhadap baseline segar dan memverifikasi. Tidak mengulang tiga coder tanpa brief/scope baru. Rencana implementasi boleh dipecah per subsistem agar tiap deliverable dapat diterima/ditolak sendiri; dependency/interface disepakati sebelum pekerjaan paralel.

## 11. Kriteria penerimaan

- Login Google/email berhasil dan kegagalan tertangani; pilihan 1–50 modul dan locale tidak hilang; external redirect ditolak; reset hanya dengan flow sah dan tidak membocorkan akun.
- Admin mengubah katalog dan publik melihat data yang sesuai; draft/private URL tidak bisa dibaca anonim/buyer tak berhak lewat jalur DB maupun UI; legacy rights tetap berfungsi.
- Checkout modul/bundle menagih snapshot yang benar; server menolak perubahan harga/clientbinding; duplicate request dan UNKNOWN tidak menghasilkan charge otomatis baru.
- Sandbox gateway success yang benar memberi hak exact dan event sekali secara lokal; callback palsu/salahamount/ref/order/env, replay/crossorder, concurrency, dan gangguan tidak memberi hak berlebih. Browser return sendiri tidak mengaktifkan hak.
- Grant modular tidak membuat full-program video/LMS/role; bundle mengikuti tier/mapping sah. Admin melihat paid-but-needs-review, bukan status sukses palsu.
- Pembeli hanya melihat data/notifikasi sendiri; nonadmin tidak dapat melihat daftar pelanggan/laporan. Login telemetry tidak bisa dipalsukan dengan user id/clienttimestamp atau membocorkan Auth data.
- WA admin diproses segera pada jalur sehat; pengingat tidak dikirim jika sudah paid/expired atau tanpa consent; gangguan WA tidak membatalkan pembayaran/hak. Retry timeout/pengiriman status dibedakan secara jujur.
- Laporan batas bulan WIB/leap-year, pending-vs-paid, refund/legacyunknown, callbackduplicate dan multitemjoin benar; export aman dan lengkap.
- Catat hasil unit/static/mock, tsc/lint/build, SQL engine/roles/concurrency, browser dan provider sandbox **secara terpisah**. Tidak ada klaim "sempurna"/production ready hanya dari tes offline.

## 12. Hasil builder check dan keputusan koordinator

Coder `coder-marketing-design-check` meninjau rancangan baca-saja, tanpa edit atau tes, lalu melaporkan lima pertanyaan perencanaan. Koordinator memeriksa `vercel.json`, route cron harian, actions recovery root, dan helper return path yang ada.

1. Runtime worker: diperjelas menjadi endpoint HTTP terproteksi + tick setiap menit, bukan daemon serverless. Provider scheduler adalah prasyarat aktivasi operator; kode tidak bergantung pada satu vendor scheduler.
2. Penerima admin: diperjelas menjadi DB privat + pengaturan dashboard + opt-in/verifikasi, bukan daftar env. Kontrak verifikasi OTP dijelaskan untuk mencegah planner mengarang status verified.
3. Provider payload: Meta/template sudah menjadi proposal pada bagian2/8; sekarang dikunci sebagai kontrak adapter awal, tetap menunggu persetujuan pengguna/aktivasi akun. Bukan pertanyaan pemilihan gateway pembayaran ulang.
4. Jadwal reminder: dipertahankan sesuai proposal existing expiry minus1jam, bukan created_at+X. Invoices dengan expiry di luar jendela boleh tidak menerima reminder; ini trade-off menghindari pesan malam/spam, bukan janji semua invoice pasti diingatkan. Proposal ditampilkan kepada pengguna untuk koreksi/persetujuan.
5. Recovery routes: pertahankan root existing untuk kompatibilitas LMS; marketing membawa locale/return context tervalidasi, tanpa route tree recovery baru.

Review ini menutup pertanyaan perencanaan tersebut lewat keputusan koordinator, bukan menyatakan implementasi atau seluruh source aman/teruji. Tidak ada persetujuan migration/deploy/outbound nyata.

## 13. Keputusan teknis yang diserahkan ke builder

Nama modul helper/DTO dan struktur file rinci, format UI yang mengikuti tampilan saat ini, batching/pagination dengan batas terukur, serta strategi query/index dipilih saat menulis rencana berdasarkan katalog aktual. Tidak boleh memilih provider baru, menambah benefit tier, mengubah model paket, menurunkan security gates, menjalankan migrasi/deploy/secret reads atau outbound nyata atas dasar bagian ini.
