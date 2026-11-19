# Marketing M1 — Konfirmasi pembayaran admin dan pemeriksaan akses pembeli

**Status: DITERIMA HANYA UNTUK PERBAIKAN SUMBER DAN UJI OFFLINE.**  
**NOT DEPLOYED / NO PRODUCTION VALIDATION / BUKAN PERNYATAAN SELURUH MARKETING SIAP DIGUNAKAN.**

## 1. Tujuan dan batas izin

Pengguna memprioritaskan web marketing dan admin marketing, memilih alur pembelian/pengelolaan pesanan. M1 adalah paket pertama: memperbaiki konfirmasi pembayaran admin dan memastikan aplikasi tidak mengklaim sukses ketika hasil mutasi belum terverifikasi.

Izin hanya untuk kode repository dan tes offline. Tidak ada koneksi database, eksekusi SQL/preflight/diagnostik/fixture/migrasi, jaringan/API/browser/server aplikasi/email, install, perubahan provider/config, commit/push, atau deployment. Tidak membaca `.env`, kredensial, `src/data`, audit log aktual, atau ekspor privat. Semua SQL draf 000004–000012 tetap **JANGAN DIJALANKAN**.

Kontrak RPC dirujuk dari sumber historis `docs/staging/01_public_schema_baseline.sql:261–474`, bukan definisi database produksi terkini. RPC sumber ini sudah mempunyai admin guard dan row lock pesanan; M1 tidak mengklaim menambahkan keduanya di database. `RETURNS uuid` adalah **enrollment ID** untuk tier live dan **NULL** untuk junior, bukan order ID.

## 2. Berkas yang berubah

| Berkas | Batas perubahan |
| --- | --- |
| `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` | Hanya `confirmCheckoutOrder()` (mulai baris 712 pada versi final) dan satu type-only import; semua fungsi lain dipertahankan. |
| `src/app/(lms)/(dashboard)/admin/marketing/orders/page.tsx` | Perubahan modal, status `rejected`, penguncian, warning, dan state halaman untuk review/in-flight. |
| `src/lib/checkout-confirmation.ts` | Baru: tipe hasil dan helper murni aman untuk client; tanpa server/env/DB dependency. |
| `tests/checkout-confirmation-flow.test.cjs` | Baru: perilaku server action dalam VM dengan dependency aplikasi dimock. |
| `tests/admin-order-confirmation-ui.test.cjs` | Baru: eksekusi komponen/event modal headless; bukan browser/E2E React aktual. |
| `tests/marketing-security.test.cjs` | Hanya ID sintetis caller test 2.3 menjadi UUID valid; assertion dan bagian lain tetap. Dibekukan setelah review pertama. |
| Dokumen ini | Laporan final menggantikan klaim laporan submission yang tidak akurat. |

Dua dokumen koordinasi diperbarui terpisah oleh OpenAI: `PROGRES_KEAMANAN_MARKETING_CHECKPOINT.md` dan `PROMPT_LANJUT_KEAMANAN_MARKETING.md` di direktori ini.

## 3. Masalah sumber sebelum M1

- Action memeriksa RPC `error`, tetapi tidak memverifikasi receipt `data` atau hasil akses setelah RPC.
- Pembaruan `paid` terpisah belum mempunyai filter transisi dan receipt ketat.
- Ada penulisan role aplikasi tambahan **dengan filter role NULL**, pemanggilan `grantVideoAccess()` tambahan, dan notifikasi tambahan setelah RPC. Jangan menyebut filter NULL itu menimpa role mentor/admin; masalahnya adalah operasi tambahan dan hasil yang tidak diperiksa, termasuk risiko grant overwrite.
- Preflight action belum memverifikasi rantai marketing program → LMS program → batch. Validasi UUID batch ditambahkan pada revisi awal M1, bukan perlindungan yang sudah ada sebelum M1.
- Modal belum mempunyai penanganan exception/finally dan hasil tidak pasti yang memadai. Cabang batch kosong lama sudah mereset spinner; jangan mengklaim semua kesalahan input membuat spinner macet.
- Pilihan `rejected` belum ada dalam status map, sedangkan beberapa pilihan UI bukan transisi yang didukung fungsi konfirmasi.

Temuan ini adalah pemeriksaan sumber lokal; bukan observasi eksploit HTTP, mutasi tidak sah, atau kerusakan data produksi.

## 4. Perilaku final server

### Sebelum mengirim mutasi

1. Fresh session dan role DB **admin kanonikal** melalui helper P1 `verifyAdminSensitiveRead()`, sebelum validasi input. Tidak memperluas alias admin, tidak mengandalkan metadata client.
2. Validasi order UUID, batch UUID bila diperlukan, target `confirmed|paid`, batas catatan admin, serta tanggal kalender tanpa rollover dan expiry yang masih di masa depan. `program_id` marketing tetap teks, tidak dipaksa menjadi UUID.
3. Order harus tepat identitasnya, `pending`, mempunyai buyer UUID dan bukti pembayaran nonkosong; tier pembelian tetap `junior|expert|complete`. Bukti nonkosong bukan verifikasi keaslian transfer atau akses Storage.
4. Tier live memverifikasi `marketing_programs.id → lms_program_id → batches.program_id` melalui session reads yang diperiksa.
5. Prior video/enrollment harus berupa receipt eksplisit `error: null` dengan data null (benar-benar tidak ada) atau row dengan identitas/domain yang sesuai. Tidak menciptakan tier/default atau mengubah legacy NULL menjadi verified.
6. Prior enrollment mempertahankan tier lebih tinggi dan provenance lama. Sumber enrollment harus sesuai empat nilai pada CHECK sumber historis; `checkout_order_id` nullable diperiksa. Enrollment yang tidak aktif ditolak **sebelum RPC**, karena RPC rujukan tidak mengaktifkannya kembali. Tidak menafsirkan status lulus/nonaktif sebagai enrollment baru atau memutuskan kebijakan reaktivasi produk.
7. Prior video expert/higher legacy label dapat dipertahankan pada pembelian junior. Namun, pembelian live dengan prior video `complete|bootcamp` ditolak sebelum RPC karena SQL rujukan akan menulis expert pada konflik. Tidak ada writer/kompensasi aplikasi baru untuk mengatasi keterbatasan SQL itu.
8. Permintaan lifetime pada prior finite expiry ditolak sebelum RPC: sumber SQL memakai `COALESCE` dan tidak menghapus tanggal finite tersebut.

Kegagalan sebelum dispatch menghasilkan `not_started`. Ini tidak membatalkan pekerjaan request lain yang mungkin berjalan bersamaan.

### Dispatch dan verifikasi setelahnya

- Satu session RPC `confirm_checkout_order`; satu-satunya writer grant, role, dan enrollment **di dalam action konfirmasi ini**. Fungsi grant lain di repository tidak dihapus.
- Receipt RPC harus non-array object, `error === null`, dan `data` tepat NULL untuk junior atau UUID enrollment untuk live.
- Setelah dispatch, error/throw/receipt hilang atau malformed menghasilkan `requires_review`; tidak mengklaim rollback, aman retry, atau melakukan kompensasi.
- Session reads memverifikasi order `confirmed`, buyer/program/tier, `confirmed_by`, `access_granted`; video aktif, order correlation, identitas row lama bila ada, tier minimum, serta expiry yang cocok.
- Video postcondition normalnya junior/expert. Label legacy complete/bootcamp hanya diterima jika persis label prior yang sudah diverifikasi dan tetap memenuhi rank, bukan membuka tier pembelian baru.
- Tier live memverifikasi enrollment UUID receipt, buyer/batch/status aktif/rank minimal. Row lama mempertahankan ID/source/order provenance; row baru harus `marketing` dan `checkout_order_id` pesanan ini. Tidak memaksa provenance manual/older-order menjadi order baru.
- Buyer live harus mempunyai role kanonikal admin/mentor/siswa; junior tidak diberi syarat role siswa. Pemeriksaan ini bukan bukti bahwa role tidak berubah selama keseluruhan operasi terpisah.
- Target paid hanya melakukan conditional update **confirmed → paid** sesudah postconditions, dengan filter ID, status, buyer, admin yang mengonfirmasi, dan access flag. Receipt satu row harus tepat ID/status/buyer dan `error: null`.
- Kegagalan invalidasi cache setelah hasil terverifikasi tetap `success: true` dengan warning, bukan pembayaran gagal.

## 5. Perilaku final UI

- Status tampilan termasuk `rejected`; pilihan mutasi dipisahkan dari semua status yang dapat ditampilkan. M1 tidak membuat jalur pesanan historis confirmed → paid dengan mengulang RPC konfirmasi.
- Ref sinkron mencegah duplicate click dan stale event closure. Setelah hasil sukses/review, ref terminal dikunci sebelum menunggu refresh.
- Escape, backdrop dan tombol batal tidak menutup modal saat request sedang dikirim/ditunggu; state in-flight juga diteruskan oleh halaman.
- Hanya receipt sukses koheren dengan order ID dan target status yang cocok diterima sebagai sukses. Receipt ambigu/legacy/contradictory/malformed atau exception memerlukan pemeriksaan dan tidak boleh dikonfirmasi ulang otomatis.
- Instruksi jangan konfirmasi ulang tetap tampil untuk hasil tidak pasti, termasuk ketika server memberi pesan spesifik. Refresh yang disediakan hanya membaca data.
- Review per-order disimpan dalam memori halaman saat masih mounted, termasuk setelah modal ditutup/dibuka lagi dan refresh read-only. Ini **bukan** lock durable lintas reload/tab/instance.
- Warning cache sesudah sukses ditampilkan dengan penjelasan **“Pembayaran sudah diproses”**. Exception refresh setelah sukses dibedakan dari kegagalan pembayaran; tidak membuka tombol konfirmasi ulang.
- `page.tsx` tidak mengekspor simbol testing; hanya default page. Test loader mengekspos local modal dalam source evaluasi tes saja. Tidak menjalankan build untuk membuktikan kompatibilitas Next secara menyeluruh.

## 6. Atribusi implementasi dan review

**Coder** (`nine-router/pi`) mengimplementasikan fondasi action/helper/UI dan dua harness tes melalui tiga submission. Revisi 1 dan 2 tidak diterima walaupun tes bawaan hijau. Revisi 3 menjadi dasar final, bukan otomatis diterima saat proses agen selesai.

**Koreksi langsung OpenAI setelah coder selesai**, terbatas pada kekurangan lokal hasil coder:
- Menolak blank prior expiry, mengikat identitas video row lama, memvalidasi domain source/status enrollment sesuai sumber rujukan, dan berhenti sebelum RPC untuk existing enrollment tidak aktif.
- Mengizinkan video legacy higher label yang benar-benar dipertahankan pada junior, tanpa membuka katalog bootcamp atau writer baru.
- Memperjelas warning sukses-cache dan menghapus unused import UI.
- Menambah tiga test child untuk batas-batas itu dan memperbaiki satu tes auth mutation yang sebelumnya membuat variabel mutant tetapi tidak mengeksekusinya.
- Menulis probe independen, memperbaiki laporan dan dokumen koordinasi. Tidak mengubah SQL/helper P1/fungsi action lain/assertion regresi lama.

Diff koreksi lokal: `/tmp/e17-marketing-m1-coordinator-corrections.diff`. Submission coder disimpan terpisah, tidak ditulis ulang sebagai versi asli.

## 7. Pengujian yang benar-benar dijalankan koordinator pada kode final

| Perintah/kelompok | Hasil aktual | Log |
| --- | --- | --- |
| `node --test tests/checkout-confirmation-flow.test.cjs tests/admin-order-confirmation-ui.test.cjs` | **64 PASS** = 12 parent + 52 child; 40.171s | `/tmp/e17-marketing-m1-final-focused.log` |
| `node --test tests/marketing-security.test.cjs tests/checkout-write-security.test.cjs tests/order-revocation-provenance.test.cjs tests/sensitive-read-auth.test.cjs` | **226 PASS** = 72 parent + 154 child; 33.666s | `/tmp/e17-marketing-m1-final-regression.log` |
| Dua probe review dengan fixture provenance valid + final-boundary + actual parent/modal UI | **57 PASS** = 20 + 20 + 14 + 3; 33.865s | `/tmp/e17-marketing-m1-final-independent.log` |
| `node --test /tmp/e17-marketing-m1-envelope.cjs` | **46 PASS**, pre/post receipt faults, paid faults, exact filters/projection/ordering/writer count; 13.941s | `/tmp/e17-marketing-m1-final-envelope.log` |
| Selected scope dan preservation terhadap fresh M1 snapshot | **PASS**; 355 existing = 350 identik + 5 perubahan berizin; 4 path baru diharapkan; CRLF terjaga | `/tmp/e17-marketing-m1-final-scope.log`, `/tmp/e17-marketing-m1-final-preservation.log` |

Semua kelompok passing tersebut: nol fail/cancel/skip/todo, Node suites=0 karena menggunakan grouped `test()` dan bukan `describe()`. Angka memasukkan parent/child dan dapat overlap; **bukan jumlah skenario database unik, bukan total assertion, dan bukan bukti tidak ada regresi global**.

Dua new harness menggunakan dependency aplikasi allowlisted dan VM tertutup tanpa fallback modul aplikasi/FS/env/network asli. VM mocking bukan sandbox OS. Tes mutation final hanya membuktikan sensitivitas batas yang benar-benar dieksekusi (auth, batch binding, paid predicate); tidak mengklaim semua mutation request awal sudah dibuat. Probe independen parent UI menjalankan parent halaman dan modal, meliputi refresh/close/reopen review, pending Escape/backdrop/cancel guard, serta warning sukses—bukan sekadar memasok initial prop.

### Koreksi fixture probe dan hasil gagal yang dipertahankan

Dua probe asli mempunyai default new enrollment `manual_admin/null`, tidak sesuai syarat provenance row baru dari baseline RPC. Koordinator mempertahankan kedua berkas asli; rerun final gabungan benar-benar menghasilkan **36 PASS / 4 FAIL** (10.331s), seluruh gagal pada positive expert/complete yang masih memakai fixture lama. Log `/tmp/e17-marketing-m1-final-original-fixture.log`.

Salinan terpisah `review1-probes-valid-provenance.cjs` dan `review2-probes-valid-provenance.cjs` hanya mengganti default fixture: row baru marketing/current order; prior mempertahankan source/order sebelumnya. Ekspektasi assertion tidak diubah. Hasil salinan: **40 PASS**, tercakup pada kelompok 57 di atas. Ini bukan mengklaim probe asli lulus tanpa perubahan.

Review tambahan sebelum koreksi lokal: `/tmp/e17-marketing-m1-final-boundary.cjs` semula 4 PASS/10 FAIL; log `/tmp/e17-marketing-m1-review3-extra-before.log`. Setelah koreksi, seluruh 14 PASS. Hasil lama tidak dihapus atau diperlakukan sebagai lulus.

## 8. Preservation dan bukti

Fresh baseline `/tmp/e17-marketing-m1-before.iieya3vb/` berisi manifest/scope/copies dari **355 berkas publik terpilih**. Referensi preservation adalah snapshot ini, bukan git HEAD; target sebelumnya sudah mempunyai pekerjaan pengguna. Selected scope bukan attestasi seluruh tree, env, data atau cache.

Pemeriksaan teks/AST membuktikan seluruh action source di luar fungsi konfirmasi dan satu type-only import tetap, serta `marketing-security` persis substitusi UUID test2.3 yang diterima. SQL, P1, DB-A6/DB-A7 dan artefak terpilih lain tidak berubah. Empat path baru adalah helper, dua tes, dan laporan ini.

Arsip final `/tmp/e17-marketing-m1-final.db34ls0r/` berisi sembilan artefak final, lima before files, selected manifests 355→359, diff dan bukti. `sha256sum --check --quiet SHA256SUMS` **PASS untuk 52 berkas arsip**, dan sembilan artefak repository cocok manifest final. Setelah catatan integritas ini ditambahkan, dokumen disinkronkan dan checksum diperiksa ulang. Pointer `/tmp/e17-marketing-m1-final-path.txt`. `/tmp` bersifat sementara: keberadaan/integritas harus diperiksa lagi pada sesi berikut, tidak direkonstruksi sebagai bukti asli bila hilang.

## 9. Batas yang masih terbuka

1. **Belum produksi:** schema/RLS/grants/routine/migration history aktual, Storage bukti bayar, deployed action reachability dan email/notifikasi aktual belum diverifikasi. Keberhasilan mocked RPC tidak membuktikan SQL aktual bekerja atau seluruh side effect-nya berhasil.
2. **Belum atomik:** preflight, RPC, post-reads dan paid update adalah request terpisah. Same-order lock RPC tidak menyelesaikan cross-order concurrency, role/grant/resource changes atau read-after-write consistency. Snapshot prior tidak menjamin tidak ada grant lain yang diperoleh bersamaan; hasil sukses juga bukan jaminan akses tidak segera berubah lagi.
3. **UNKNOWN tetap UNKNOWN:** timeout/disconnect/receipt hilang setelah dispatch tidak membuktikan rollback; tidak retry/kompensasi otomatis. Pemeriksaan manual/recovery operasional belum diimplementasikan sebagai workflow durable.
4. **Hak bersama/provenance:** exact order correlation tidak membuktikan kepemilikan eksklusif grant. RPC sumber dapat mengganti `video_access.order_id` pada shared grant. Revocation/shared ownership dan ledger pembayaran terpisah belum diselesaikan M1.
5. **Kebijakan expiry:** tanggal date-only ditafsirkan UTC midnight, bukan akhir hari lokal. Input date-only maupun timestamp berzona diterima parser. Expiry yang diminta dapat mengganti durasi grant lama sesuai sumber RPC; M1 tidak menerapkan kebijakan extend-only/lifetime ownership baru. Prior timestamp sebelum epoch juga diblokir oleh parser pembacaan ini; kompatibilitas data historis belum dibuktikan.
6. **Receipt konservatif:** legacy NULL/unknown tier, mapping/source/status yang berbeda dari kontrak rujukan, prior finite→lifetime, atau existing enrollment nonaktif memerlukan pemeriksaan/perbaikan terpisah. Tidak backfill, mengaktifkan kembali alumni, atau menebak kontrak produksi.
7. **UI scoped lock:** refresh action lama dapat menelan error menjadi `[]`, sehingga UI hanya membedakan refresh failure yang benar-benar dilempar. Review/in-flight state hanya memori mounted page, bukan idempotency server/distributed lock.
8. **Scope bukan seluruh marketing:** checkout creation, proof upload/view, rejection/cancellation/revocation transactional consistency, CRM/CMS/catalog, buyer video program binding, historical confirmed→paid, kuis/penilaian/sertifikat dan paket lain belum dinyatakan selesai.
9. Tidak menjalankan typecheck/tsc, lint, build, browser/HTTP/E2E, SQL engine/parser atau concurrency database. Sebelum release memerlukan izin verifikasi runtime/produksi dan rencana rollout/recovery terpisah; jangan meminta kredensial di chat.

P1 tetap diterima sumber/offline saja. DB-A7 dan dua laporan audit terdahulu tetap belum diterima. **Paket M1 berhenti setelah verifikasi dan laporan ini; tidak otomatis memulai paket berikut atau menerapkan perubahan ke produksi.**
