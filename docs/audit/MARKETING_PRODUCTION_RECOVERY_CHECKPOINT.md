# Pemulihan integrasi marketing — target produksi

## Pembaruan: koneksi baca berhasil dan perluasan kebutuhan

Pada sesi terbaru, `pi mcp list` menunjukkan kedua server connected. Empat pemanggilan execute_sql produksi berhasil, hanya membaca katalog/metadata/builtin privilege checks, tanpa baris bisnis. Ringkasan hasil teramati: `docs/audit/MARKETING_PRODUCTION_INITIAL_METADATA_2026_11_04.md`. Capture identitas terpisah `2026-11-04 02:42:03.759391+00`: PostgreSQL `170006`, `transaction_read_only=on`, role `supabase_read_only_user`. Ini menggantikan status needs-sign-in historis di bawah; bukan bukti koneksi aplikasi telah dialihkan.

`to_regclass` mengonfirmasi tujuh relasi public belum ada: `course_modules`, `course_module_lessons`, `module_access_grants`, `checkout_order_items`, `payment_invoices`, `notification_outbox`, `login_events`. Query kolom/RLS menemukan checkout_orders, in_app_notifications, marketing_program_curriculum, marketing_program_tiers, marketing_programs, payment_accounts, users, video_access; tidak memeriksa penuh kebijakan/ACL/fungsi/transaksi. Produksi berbeda dari staging; jangan replay patch staging. PG produksi 17.6 juga berbeda dari staging historis 17.11 sehingga gate versi/source sebelumnya tidak boleh diasumsikan cocok.

Permintaan terbaru pengguna mencakup login Google, lupa password, katalog program yang dikelola admin, visibilitas data pendaftar/login untuk admin, pengelolaan pembayaran, gateway checkout, akses otomatis setelah pembayaran terverifikasi, notifikasi WhatsApp, dan laporan bulanan. Duitku dan model Paket1 modular/Paket2–3 bundle tetap keputusan sebelumnya. Klarifikasi: WA pembeli DAN admin; admin real-time setiap pembayaran masuk (koreksi eksplisit mengalahkan pilihan checkbox ringkasan); pengingat pembayaran pembeli juga diminta, bukan pengingat kelas. Belum ada layanan WA. Koordinator mengusulkan Meta resmi, notifikasi pembayaran langsung dan satu pengingat unpaid 1 jam sebelum expiry pada jam08–20 WIB; proposal teknis ini perlu review/persetujuan, bukan keputusan pengguna yang sudah ada. Jangan menjanjikan keseluruhan sudah berjalan dari source/mocks.

Rancangan `docs/superpowers/specs/2026-11-04-marketing-production-completion-design.md` sudah disetujui pengguna untuk implementasi bertahap. Coder `coder-marketing-design-check` selesai review READ-ONLY tanpa edit/tes, lima pertanyaan diperjelas koordinator. User juga eksplisit mengizinkan kerja di folder sekarang/main dengan snapshot, tanpa worktree/commit/reset. Rencana tahap1: `docs/superpowers/plans/2026-11-04-marketing-account-auth-phase1.md`. Coder `coder-marketing-auth-login` nine-router/pi sekarang mengimplementasi Task1 login/return/profile, ACK bukan hasil selesai; Task2 recovery belum dimulai. Ledger `.superpowers/sdd/2026-11-04-marketing-account-auth-phase1/progress.md`.

Tambahan metadata auth produksi, total7calls: users.role DEFAULT siswa; handle_new_user memakai raw metadata.role/default siswa; guard_users_role mengganti nonadmin INSERT ke siswa; dua Auth AFTER INSERT triggers enabled. Detail: `docs/audit/MARKETING_PRODUCTION_AUTH_ROLE_BLOCKER.md`. Aktivasi/pengujian signup/Google dengan akun produksi diblokir sampai remediasi SQL terpisah direview/divalidasi/disetujui apply; belum ada DB write. Task1 profile completion hanya membaca existing own canonical profile, tidak memanggil ensure_marketing_profile yang belum aman untuk missing profile.

Snapshot segar sebelum coder `/tmp/e17-auth-phase1-before.nsplbr0v/` 383 berkas terpilih. Baseline5suite offline aktual136entries=128PASS8FAIL (termasuk parent overlap), lima leaf failures landing/checkout: old exact modal regex, old modular-disable assertion, dan3missing alias mock imports. Log `/tmp/pi-bash-6946e7ddd11aa2f3.log`. Jangan mengulang105PASS historis sebagai status suite yang lebih luas; belum ada hasil implementasi Task1.

Tahap berikutnya:
- [x] Periksa konteks sumber dan metadata awal produksi secara baca-saja.
- [x] Perjelas penerima, real-time admin, pengingat pembayaran, dan ketiadaan layanan WA.
- [x] Paparkan pilihan pendekatan dan tetapkan urutan subsistem tanpa membuka ulang keputusan produk/provider yang sudah ada.
- [x] Tulis rancangan dan terima builder check; klarifikasi koordinator ditulis eksplisit.
- [x] Dapatkan persetujuan pengguna atas rancangan dan tempat kerja in-place/main.
- [x] Susun rencana tahap akun dan delegasikan Task1 ke coder; hasil/review masih ditunggu.
- [ ] Terima/review Task1 lalu implementasi dan review Task2 recovery.
- [ ] Review independen, verifikasi, dan pisahkan persetujuan migrasi/deploy/pembayaran/outbound nyata.

Task1 submission pertama sudah masuk tetapi DITOLAK review. Coder mengklaim175entries173PASS2FAIL (known baseline5.2+parent), tsc0, lint45s timeout. Koordinator rerun39tes baruPASS, namun17probe independen hanya2PASS15FAIL: receipts/binding, pilihan modul, origincallback, locale/cookies. Review coder baca-saja juga FAIL. Empat file kehilangan CRLF asli. Coder implementer yang sama kini direstart untuk fix round1; Task2 recovery BELUM DIMULAI sampai Task1 diterima. Paket `/tmp/e17-auth-task1-review.gbrvtdyc/`, probe `/tmp/e17-auth-task1-independent.cjs`, ledger findings tersedia. Koordinator belum mengedit source produk; hanya dokumentasi/ledger/snapshot/probe offline. Aktivasi Auth produksi tetap diblokir oleh aturan DB. Jangan membaca status historis no-coder/needs-sign-in di bawah sebagai kondisi terkini.

## Keputusan terbaru pengguna

Pengguna meminta melanjutkan pekerjaan marketing yang belum selesai dan berpindah dari staging ke database asli. Target yang diberikan pengguna: `https://supabase.com/dashboard/project/qkvjkcakxwiwmevgrgku`. Identitas/kategori produksi ini berasal dari pengguna; belum dibuktikan melalui query server.

**Ini bukan izin menjalankan draf SQL staging di produksi, mengganti `.env`, deploy, atau pembayaran nyata tanpa review/konfirmasi.**

## Koneksi produksi

Ditambahkan server terpisah `e17_production_qkvjkcakxwiwmevgrgku_metadata` dalam konfigurasi MCP user:

- URL: `https://mcp.supabase.com/mcp?project_ref=qkvjkcakxwiwmevgrgku&read_only=true&features=database`
- `exposure: hidden`, hanya `execute_sql: direct`.
- Entry staging tetap dipertahankan; koneksi aplikasi tidak diganti.
- `pi mcp list`: staging connected; produksi **needs sign-in**.
- `pi mcp login ... --timeout 120`: tidak selesai dalam 120 detik. **Belum ada query produksi.**

OAuth Supabase mengiklankan sejumlah scope read yang lebih luas, termasuk secrets/storage/environment. Parameter read_only/project pinning bukan bukti OAuth metadata-only. Jangan membuka rahasia/data bisnis atau memakai kemampuan di luar pemeriksaan katalog yang disetujui. Jangan membaca `.env`, credential/token stores, connection string, atau meminta key di chat.

Langkah operator: `/mcp login e17_production_qkvjkcakxwiwmevgrgku_metadata`, setujui lewat browser bila akun/proyek benar, lalu `/reload` agar konfigurasi server terbaca sesi. Jangan kirim token atau URL callback ke chat.

## Kondisi sumber setelah pembatalan kemarin

Ketiga subagen dibatalkan atas permintaan pengguna; tidak ada completion sukses yang diterima koordinator. Berkas implementasi/draft ternyata masih tersimpan. Dokumen coder yang mengklaim green/reviewed bukan pengganti hasil yang diterima atau review koordinator.

Pembanding lama `/tmp/e17-marketing-completion-before.qrl_ruxo/manifest.json` sudah tidak tersedia. Jangan merekonstruksi atau mengklaim preservasi terhadap snapshot tersebut. Snapshot baru kondisi saat pemulihan: `/tmp/e17-production-recovery-before.bmag_l4c/`, 372 berkas terpilih (sementara).

Berkas penting untuk review lanjutan:
- `src/lib/modular-checkout.ts`, `src/lib/modular-checkout.server.ts`, action/UI pemanggil, `docs/staging/STAGING_MODULAR_ORDER_ITEMS_PATCH.sql`.
- `src/lib/marketing-learning.server.ts`, pemutar marketing, public projection, `docs/staging/STAGING_MARKETING_VIDEO_READ_PATCH.sql`.
- `src/lib/marketing-account.server.ts`, `src/lib/marketing-return-path.ts`, akun/notifikasi, `docs/staging/STAGING_MARKETING_BUYER_NOTIFICATIONS_PATCH.sql`.

Temuan sumber awal (belum acceptance):
1. Helper return path mengizinkan `selectedmodules`, sementara checkout memakai `modules`; berisiko menghilangkan pilihan saat login. Ada pemotongan panjang query yang juga perlu diselaraskan dengan 50 UUID.
2. DAL modular belum memvalidasi seluruh envelope/receipt/binding secara ketat; create masih mengubah `amount` dengan Number dan dapat menganggap receipt parsial sebagai sukses. Missing error fields/disconnect/UNKNOWN perlu ditinjau sebelum transaksi dipakai.
3. Draf SQL order-items memakai banyak IF NOT EXISTS; tidak membuktikan constraint/types/ACL/fungsi yang sudah ada cocok. **DRAFT/NOT ENGINE VALIDATED/DO NOT APPLY**, bukan patch produksi siap pakai.

## Verifikasi koordinator pada kondisi pemulihan

- `node --test tests/modular-checkout-integration.test.cjs tests/marketing-learning-access.test.cjs tests/marketing-video-projection.test.cjs tests/marketing-buyer-account.test.cjs tests/marketing-buyer-notifications.test.cjs`: **105 PASS, 0 FAIL**, offline/mocks/static saja.
- `tsc --noEmit --project tsconfig.json --incremental false`: exit 0, tidak ada diagnostik pada run ini. Ini menggantikan status error TypeScript historis hanya untuk kondisi sumber yang diuji sekarang.
- Tidak ada browser/payment E2E, SQL engine/concurrency/role tests, query produksi, DB write, perubahan koneksi aplikasi, commit/push atau deploy pada pemulihan ini.

Jangan sebut seluruh marketing selesai dari hasil tersebut. Setelah akses baca produksi siap, bandingkan struktur aktual, baru delegasikan perbaikan sumber substantif dan siapkan patch produksi yang sesuai baseline aktual, engine validation, backup/rollback, serta persetujuan apply terpisah.
