# Keamanan Fail-Closed Hak Akses Tier — Fase 4B-2

## 1. Status dan batas tahap

**Patch lokal 4B-2 diterima setelah review dan koreksi OpenAI; belum siap rollout.**

- Subagen `coder-tier-fail-closed` (`coder`, model `nine-router/pi`) mengerjakan implementasi awal dan dua hasil revisi. Review menolak menganggap hasil 180/205 tes sebagai bukti tahap selesai karena masih ada celah dan tes yang menyalin logika halaman.
- Percobaan revisi berikutnya timeout (13m45s, retry habis), tanpa hasil akhir. Setelah diberitahu, pengguna mengizinkan OpenAI menyelesaikan sisa patch lokal. Jangan mengatribusikan finalisasi ini sebagai keberhasilan coder.
- OpenAI memperbaiki invalidasi sesi/layout, pembersihan dan pembatasan proyek, pemeriksaan sebelum upload/absensi, penanganan error+data pembeli, serta tes dan dokumentasi. Review terakhir juga memulihkan fitur proyek yang terhapus pada revisi coder: kunci deadline, lampiran soal, jawaban multiline, dan tampilan submission teks lama.
- Lingkup aplikasi: **14 berkas**. Dua berkas tes tahap ini: `tests/tier-fail-closed-security.test.cjs` dan `tests/tier-client-consumers.test.cjs`.
- Semua aktivitas lokal/offline: tidak membaca `.env`/rahasia, menghubungi DB, menjalankan SQL/migrasi, menjalankan aplikasi/browser, memasang dependency, mengubah environment, commit/push, atau deploy.
- Perubahan pengguna dipertahankan, dibandingkan dengan snapshot pra-4B-2. Draf migrasi `000004`–`000006` tidak berubah. Berkas typo 0-byte pengguna tetap utuh.

## 2. Keputusan akses

1. Tier kelas berasal dari `enrollments.tier`: hanya `expert`, `complete`, `bootcamp`. Tidak diinfer dari checkout, sumber pendaftaran, peran siswa, atau keberadaan baris enrollment.
2. Legacy `NULL` menunggu verifikasi admin. Tidak ada backfill/default atau auto-verifikasi lewat rank 0. Akun/progress tidak dihapus atau dinonaktifkan.
3. Untuk batch sasaran, enrollment harus aktif, milik pengguna, dan bertier valid pada batch itu. Tier lebih tinggi di batch lain tidak membuka BNSP batch sasaran.
4. Video mandiri aktif dan belum kedaluwarsa tetap sah secara independen, tetapi hanya memberi `junior`/video pada resolver kemampuan; tidak memberi kelas/live/BNSP atau promosi role DB.
5. Akses sah dari sumber lain tidak dihapus karena ada enrollment NULL. Data dari sumber yang gagal tidak dipakai sebagai pemberian hak; sumber independen yang sukses tetap dapat digunakan sesuai fungsi masing-masing.
6. Client layout/halaman adalah defense-in-depth, **bukan batas keamanan otoritatif**. Perubahan ini tidak membuktikan semua jalur akses aplikasi aman.

## 3. Lingkup implementasi

### Helper/server

- `src/lib/access-tier.ts`: `filterAndSortValidEnrollmentTiers` dan `getHighestValidEnrollmentTier`; hasil tanpa tier valid adalah `null`, bukan bootcamp.
- `src/lib/access-tier.server.ts`: `requireCapability` membaca tier kanonikal, memfilter owner/status aktif, mengisolasi batch spesifik tanpa fallback video/batch lain, dan memilih tier valid tertinggi untuk permintaan global. Video global hanya memberi junior. Error kueri, termasuk error+data, ditolak.
- `src/lib/auth.server.ts`: promosi role NULL hanya jika ada enrollment aktif valid; tidak memakai `limit(1)` prematur; update kondisional `.is('role', null)` dan recheck error ditangani. Peran staf tidak ditimpa.
- `src/utils/marketing-auth.ts`: enrollment NULL/invalid tidak memberi hak kelas/program. Auth error ditolak walaupun ada objek user. Pembelian dan video independen tetap dicatat; data kueri gagal tidak digunakan. Helper ini tidak menggantikan verifikasi identitas/role pemanggil pada seluruh call site.
- `src/lib/bnsp.server.ts`: `ensureBnspProgress` memeriksa status/tier BNSP sebelum membaca/membuat progress. Caller guard tetap diperlukan; helper bukan endpoint autentikasi mandiri.
- `src/app/(lms)/(dashboard)/admin/bnsp/actions.ts`: assessment dan daftar siswa memakai tier kanonikal/aktif; daftar kelayakan disaring sebelum proyeksi progress/submission. Guard pemanggil dan pembatasan mentor yang sudah ada dipertahankan. Penolakan fungsi bukan bukti HTTP 403/REST/JWT.

### Layout dan dashboard

- `src/app/(lms)/layout.tsx`: state awal netral; allowlist role DB `admin`/`mentor`/`siswa`/NULL (nilai lain ditolak). Tier resolver NULL tidak fallback bootcamp. Staf terverifikasi tidak bergantung kueri enrollment siswa.
- Auth event pada pathname yang sama mengosongkan hak UI dan menaikkan generation **secara sinkron**. Verifikasi `getUser()`/profil dijalankan lewat effect di luar callback auth; payload event bukan otoritas. Generation/cancellation diperiksa sesudah await agar respons lama tidak memulihkan admin/bootcamp atau memicu sinkronisasi role lama. Subscription dibersihkan saat unmount.
- `src/app/(lms)/(dashboard)/siswa/page.tsx` dan `client.tsx`: auth error ditolak; fallback error `42703` yang membuang tier dihapus. NULL tidak memicu data kelas/BNSP. Dashboard memilih enrollment valid tertinggi, mempertahankan video independen, dan menampilkan status menunggu verifikasi bila sesuai.

### Halaman siswa dan pembeli

- `src/app/(lms)/(dashboard)/siswa/courses/page.tsx`: reset hak/sesi saat fetch; auth/enrollment error ditolak; NULL-only tidak memuat sesi. Pilih batch enrollment valid tertinggi. Sebelum insert absensi, session ID harus ada dalam daftar sesi terotorisasi, identitas user harus sama, dan enrollment aktif batch diperiksa ulang.
- `src/app/(lms)/(dashboard)/siswa/assignments/page.tsx`: reset daftar/hak saat fetch; hanya batch bertier valid yang dikueri; simpan tier per tugas/batch. BNSP memakai tier batch tugas, bukan tier global. Sebelum upload/write, verifikasi auth (termasuk error+user), identitas pemilik daftar, target tugas/batch, enrollment aktif terbaru, dan kemampuan BNSP jika diperlukan.
- `src/app/(lms)/(dashboard)/siswa/projects/[projectId]/page.tsx`: bersihkan tier/task/submission/input saat fetch baru; request generation menolak respons lama setelah navigasi. Metadata batch dibaca sebelum full task/submission; batch asing/NULL ditolak. Sebelum upload/write, cocokkan task ID dengan project ID, pemilik/konteks batch dan enrollment aktif terbaru. Pertahankan fitur deadline, soal PDF, teks multiline dan submission lama.
- `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx`: reset hak/data saat fetch; error+data pada order/video/enrollment/pemetaan tidak digunakan dari sumber yang gagal. Order program B tidak mendapat `hasLmsBatch` dari enrollment A. Kartu video mandiri tetap video-only. Banner NULL terlihat dengan atau tanpa order; sumber akses sah lain tetap dipertahankan.

### Alur order yang disentuh

- Hanya fungsi `updateOrderStatus` berubah pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` (selain import helper).
- Error lookup enrollment tidak fall through ke INSERT. Existing NULL dibiarkan menunggu verifikasi; tier valid dapat naik rank, tidak turun.
- Guard `requiresEnrollment(orderData.tier_type)` **sudah ada sebelumnya**: junior tidak masuk INSERT enrollment pada jalur ini. Klaim terdahulu tentang bug INSERT junior tidak terbukti; guard dipertahankan dan dites.
- Perbandingan AST terhadap snapshot pra-4B-2 memastikan **`createCheckoutOrder` tidak berubah**.

## 4. Pengujian final yang benar-benar dijalankan

```sh
node --test tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/enrollment-tier-action.test.cjs tests/tier-fail-closed-security.test.cjs tests/tier-client-consumers.test.cjs
python3 tests/verify_explicit_enrollment_tier_migration.py
python3 tests/verify_enrollment_mutation_migration.py
python3 tests/verify_checkout_write_migration.py
python3 tests/verify_signup_migration.py
```

| Verifikasi lokal | Hasil |
|---|---|
| Node enam berkas | **222 pass / 0 fail / 0 skip**, exit 0 |
| Per berkas Node | 41 checkout + 42 marketing + 36 provisioning + 19 tier-action + 59 fail-closed + 25 client consumers |
| Python leksikal/struktural | **38 pass** (9 + 10 + 8 + 11), seluruh exit 0 |
| `ts.transpileModule` pada 14 berkas aplikasi berubah | **0 diagnostic error sintaks**; bukan semantic typecheck |
| AST fungsi marketing | Hanya `updateOrderStatus` berubah; `createCheckoutOrder` identik dengan snapshot |
| SHA-256 migrasi 000004/000005/000006 | Identik dengan hash checkpoint; typo file tetap 0-byte |

**Cara membaca angka:** total Node berasal dari runner dan mencakup parent suite. Berkas fail-closed berisi 59 entri runner (52 child + 7 parent), bukan 59 child. Angka sebelumnya 67 mencakup 8 parent; bukan 67 subtest independen.

Suite 8 lama yang menyalin logika halaman (termasuk `assert.equal(false, false)`) **dihapus**, diganti 25 tes `tier-client-consumers.test.cjs`. Tes baru mentranspile dan menjalankan TSX produksi dengan mock hooks/effects/render-tree/kueri/handler. Mencakup NULL courses tanpa query kelas, pemilihan batch valid, BNSP per-batch, proyek asing sebelum full read, A→B denied/error dan respons tertunda, penolakan sebelum upload, error+data pembeli per sumber, video-only/expired, serta auth event/cancellation layout. Hook harness lama tetap unit harness single-effect; bukti auth-event berasal dari harness baru yang menjalankan subscription/effect cleanup.

Mock ini **bukan** ReactDOM, browser, HTTP, JWT/RLS, DB runtime, locking/rollback audit, lint, build, atau full typecheck. Parser `Date` bawaan menolak Invalid Date dan expiry lampau; ini **bukan validasi ISO ketat**. Log sementara: `/tmp/e17-4b2-final-node.log`; snapshot awal `/tmp/e17-4b2-before.n5dg6lh8`; snapshot takeover `/tmp/e17-4b2-takeover-before.pow623mh` (artefak `/tmp` dapat hilang).

## 5. Residual dan larangan rollout

- **Jangan menjalankan 000004/000005/000006 sekarang.** Seluruhnya draf lokal; belum ada izin rollout, PostgreSQL runtime, aplikasi staging terisolasi, REST/JWT, atau browser verification.
- `confirm_checkout_order` baseline **sudah memiliki guard admin dan row lock**; tidak dinonaktifkan/diaktifkan ulang pada tahap ini. Perilaku tier/rank legacy dan kompatibilitas NULL/000006 belum ditulis ulang atau diuji runtime; perlu review sebelum rollout.
- Enrollment SELECT masih luas (`app_is_lms_member()`); `batch_mentors` masih writable luas. SQL read isolation dan integritas assignment mentor belum dikerjakan.
- Direct REST/storage dan mutation client biasa tetap memerlukan enforcement server/RLS. Pengecekan client dapat dibypass dan dapat race dengan perubahan sesi/tier setelah pengecekan; bukan transaksi otorisasi atomik.
- Query konten biasa/nested task yang sudah ada tidak seluruhnya dipindah ke server atau difilter capability di SQL; jangan menyimpulkan semua consumer/celah akses telah ditutup.
- Approval/revoke/aktivasi akses checkout masih multi-API/non-atomik; duplikasi order konkuren, race katalog/history, validasi ulang harga konfirmasi, nilai pembayaran historis, dan perilaku password provisioning masih residual.
- Fixture 4B-0 lama membuat enrollment tanpa tier; jangan digunakan setelah 000006 tanpa adaptasi. Fixture konsolidasi dan rencana kompatibilitas/rollout adalah pekerjaan berikutnya, **bukan izin menjalankannya**.
