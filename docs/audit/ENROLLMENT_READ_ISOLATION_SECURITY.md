# Fase 4C-2 — Isolasi baca enrollment dan pembatasan reader elevated terpilih

## Status, izin, lingkup

**Patch lokal terbatas selesai dan direview OpenAI; belum siap rollout/database runtime.** Pengguna meminta lanjut 4C-2 dan secara eksplisit memilih ChatGPT/OpenAI yang sedang digunakan untuk implementasi langsung. Tidak ada coder yang dijalankan pada 4C-2; tidak mengganti provider/model.

Semua kegiatan lokal: tidak menghubungi DB, mengeksekusi SQL/migrasi, menjalankan app/browser, membaca `.env`/nilai rahasia, mengubah environment/config, mengirim email/notifikasi nyata, memasang dependency, commit/push/reset/deploy. Tes baru memakai VM dengan process.env fiktif; tidak membaca/mengubah environment host. Snapshot sebelum patch: `/tmp/e17-4c2-before.py25arqe` (263 berkas), status `/tmp/e17-4c2-before-status.txt` (artefak /tmp dapat hilang).

Tujuan tahap ini:
- Batasi **raw SELECT enrollment**, bukan semua data LMS.
- Periksa dan perbaiki **dua jalur reader elevated terpilih**: direktori kontak siswa dan pengingat kelas. Bukan audit/penutupan seluruh Server Actions.
- Pertahankan status pendaftaran NULL milik sendiri, kewenangan mentor sesuai assignment, admin, serta jalur cron tepercaya.

## Draf 000008: keputusan dan prasyarat

`supabase/migrations/20261019000008_enrollment_read_isolation.sql`:

| Pemanggil | Raw enrollment yang ditargetkan boleh dibaca |
|---|---|
| Pengguna authenticated | Row miliknya sendiri, termasuk tier NULL dan riwayat nonaktif |
| Mentor | Row pada batch yang ditugaskan kepadanya, dengan role DB saat ini benar-benar mentor |
| Admin | Row untuk pengelolaan melalui helper admin DB |
| Anon | Tidak ada akses raw table/column SELECT |
| SQL service_role/maintenance asli | Jalur tepercaya dipertahankan; bukan identitas dari metadata pengguna |

Melihat enrollment NULL/riwayat **tidak** memberi kemampuan kelas/BNSP. SELECT sengaja tidak menyaring tier/status untuk owner maupun mentor review; guard kemampuan tetap diperlukan.

Prasyarat PostgreSQL 17+, fondasi role fase 3 dan draf 000005/000006/000007. Precheck memeriksa RLS, tier, exact policy set/role/command/ekspresi kedua tabel, metadata/binding/timing guard role/mutasi/tier, tidak ada trigger tambahan, SQL role browser tidak BYPASSRLS/superuser atau member role owner tabel (termasuk ownership/inheritance bypass), helper admin dan effective mutation privileges. Lock tabel NOWAIT sebelum membaca metadata policy; lock/rollback **belum diuji runtime**. Drift/objek parsial ditolak, tidak di-overwrite/replay.

Helper baru `app_is_assigned_mentor(uuid)`:
- SQL STABLE SECURITY DEFINER, search_path kosong.
- Identitas diambil dari `auth.uid()` di dalam fungsi; tidak menerima userId/role/viewer dari pemanggil.
- Memeriksa `batch_mentors` + `users.role = mentor`; tidak membaca enrollments atau memproyeksikan row sehingga tidak membentuk rekursi policy enrollment.
- Parameter batch menggunakan `$1`; EXECUTE hanya authenticated/service_role, bukan PUBLIC/anon.
- Executor migrasi dan owner helper harus superuser/BYPASSRLS agar pembacaan internal tidak bergantung policy tabel pemanggil. Pemeriksaan `current_user` hanya di **precheck executor migrasi**, bukan sumber otoritas caller aplikasi di helper.

Mengganti **hanya satu SELECT policy enrollments** dengan UID non-NULL dan (owner OR admin OR assigned mentor). Revoke SELECT anon/PUBLIC pada tabel **dan seluruh kolom**, postcheck effective/inherited privilege dan jalur admin/service. Tidak mengganti mutation policy/trigger, SELECT batch_mentors, struktur kolom tabel, row, role, tier/default/backfill atau akun/progress. Tidak memberi pengecualian raw enrollment untuk public certificate/portfolio; kompatibilitasnya masih blocker yang harus diselesaikan terpisah, bukan membuka kembali semua row.

## Perubahan aplikasi

### 1. Direktori kontak siswa

`src/app/(lms)/(dashboard)/siswa/messages/actions.ts`, **hanya `getAvailableUsersForStudent` dan import pendukung**:
- Auth error ditolak walaupun ada objek user.
- Session client membaca enrollment milik caller, aktif dan tier kanonikal valid, sebelum admin client dibuat. NULL-only/junior/invalid/inactive tidak membuka direktori kelas.
- Campuran verified A + NULL B hanya memberi lingkup batch A. Tidak menerima batch ID/viewer dari client.
- Elevated read mentor/peer dibatasi batch tersebut; mentor harus masih ber-role mentor, peer ber-enrollment aktif valid. Join identity dicek, data dari sumber yang error diabaikan; sumber independen yang sah tetap dapat digunakan.
- Pertahankan DTO direktori yang sudah dipakai UI: id/name/email/avatar/role, dedup dan tanpa diri sendiri. Tidak mengembalikan row enrollment/grade atau extra field profil.
- Penampilan kontak teman sekelas yang sah tetap dipertahankan. Email adalah bagian kontrak lama yang dipertahankan, **bukan keputusan privasi baru bahwa semua alamat boleh dipublikasikan**; review minimisasi/consent tetap diperlukan.
- Fungsi chat lain sengaja tidak disentuh. Direktori ini bukan otorisasi untuk membaca/mengirim pesan pada sembarang room.

### 2. Server Actions pengingat

`src/app/actions/class-reminder-actions.ts` kini wrapper tipis:
- Verifikasi `verifyMarketingAdmin()` sebelum mengakses worker elevated untuk send maupun listing jadwal.
- Helper tanggal murni tetap tersedia tanpa DB.
- Export type/result dan bentuk data yang dipakai `ClassReminderControl.tsx` dipertahankan.

`src/lib/class-reminders.server.ts` adalah worker internal **server-only, tanpa directive use server**, bukan public Server Action atau bypass lewat boolean argumen caller. Dipanggil hanya oleh entry point admin/cron yang memverifikasi kewenangan.
- Validasi tanggal kalender YYYY-MM-DD dan tipe forceResend sebelum admin client dibuat.
- Pertahankan query sesi, dedup/force, template email/notifikasi, ringkasan dan log. Recipient siswa harus tier enrollment kanonikal valid; assignment mentor juga memeriksa role mentor saat ini.
- Error+data pada kueri sesi, dedup/recipient tidak dipakai untuk mengirim meeting link. Listing jadwal mengabaikan error+data sesi/log.
- Pengiriman/log tetap multi-API, tidak atomik; penanganan kegagalan sebagian, idempotensi konkuren dan keberhasilan provider email belum disempurnakan. Tidak ada email nyata dikirim dalam tes.

### 3. Route cron

`src/app/api/cron/daily-class-reminder/route.ts`:
- Bug sebelumnya: ketika CRON_SECRET kosong, kondisi akhir tidak menolak caller yang tidak terotorisasi. Header `x-vercel-cron` juga dipercaya. Kedua jalur fail-open ditutup pada kode lokal.
- GET/POST cron dengan secret yang benar memanggil worker internal, **tanpa membutuhkan sesi browser admin**.
- `x-vercel-cron` tidak menjadi otoritas. Tanpa secret yang cocok wajib admin terverifikasi. Fallback admin berbasis cookie hanya **POST + Origin sama**; GET/link dan cross-site POST ditolak untuk menghindari pengiriman lewat CSRF.
- Kontrak legacy query `?secret=...` masih diterima jika nilainya benar; prefer Bearer. Secret dalam URL berisiko masuk log/referrer dan perlu rencana penghentian kompatibilitas tersendiri. Tidak ada secret/config aktual dibaca/diubah saat pengerjaan.
- Input date/force invalid ditolak sebelum worker. Reverse proxy/origin, scheduler dan environment staging perlu uji runtime terpisah sebelum rollout.

## Diagnostik dan pengujian nyata

Berkas baru:
- `docs/audit/verify_enrollment_read_isolation.sql`: satu statement read-only, target **12** metrik. Catalog/OID-gated privilege checks, missing object/role ditargetkan FAIL, exact policy set (termasuk menolak extra ALL/SELECT), helper owner/ACL/STABLE/search_path, trigger, ownership bypass dan grant SELECT. `COALESCE` per-row trigger mencegah NULL diabaikan bool_and. Ini **metadata**, bukan bukti semantik badan fungsi. Jalankan kelak bersama diagnostik fondasi 4C-1 bila diizinkan, bukan sekarang.
- `tests/verify_enrollment_read_isolation.py`: **12** tes leksikal/struktur; bukan parser/engine SQL atau simulasi policy yang diklaim runtime.
- `tests/enrollment-read-boundary.test.cjs`: **26** tes menjalankan TS aktual + helper auth aktual dengan VM/query/provider mocks. Mencakup auth/error+data, owner/tier/batch kontak, DTO, admin wrappers, secret missing/wrong/valid, forged scheduler header, GET/POST/Origin, input invalid, recipient NULL, dedup/force dan query errors. Tidak ada jaringan/email/DB/framework server.

Perintah yang benar-benar dijalankan OpenAI:

```sh
python3 tests/verify_enrollment_read_isolation.py
python3 tests/verify_batch_mentor_mutation_migration.py
python3 tests/verify_explicit_enrollment_tier_migration.py
python3 tests/verify_enrollment_mutation_migration.py
python3 tests/verify_checkout_write_migration.py
python3 tests/verify_signup_migration.py
node --test tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/enrollment-tier-action.test.cjs tests/tier-fail-closed-security.test.cjs tests/tier-client-consumers.test.cjs tests/enrollment-read-boundary.test.cjs
```

Hasil final:
- **64 Python struktural lulus** (12 baru + 14 + 9 + 10 + 8 + 11), semua exit 0.
- **248 entri runner Node lulus / 0 gagal / 0 skip** (222 regresi + 26 baru), termasuk parent suite, bukan seluruhnya child subtest.
- **4 berkas aplikasi TS baru/berubah, 0 error sintaks transpilasi**; bukan semantic typecheck/lint/build.
- Tujuh migrasi keamanan sebelumnya/typo dan semua tes lama tetap utuh. AST diff fungsi messages memastikan hanya getAvailableUsersForStudent berubah; fungsi lain bukan bagian perbaikan ini.
- Log `/tmp/e17-4c2-python.log`, `/tmp/e17-4c2-final-node.log`; snapshot dan focused diff `/tmp/e17-4c2-focused.diff` bersifat sementara.

## Blocker rollout dan residual prioritas

**Jangan menjalankan 000004–000008 atau deploy sekarang.** Tidak ada PostgreSQL/runtime RLS, lock/rollback/audit, REST/JWT, ReactDOM/browser, scheduler/email delivery atau full typecheck/build pada tahap ini. Hasil mock/struktur tidak membuktikan database website telah berubah atau backend seluruhnya aman.

1. **Kompatibilitas public certificate/portfolio:** `src/app/verify/[certId]/page.tsx` dan marketing `portfolio/[username]/page.tsx` memakai nested enrollment. Owner-only RLS dapat menghilangkan data join untuk viewer non-owner; perlu proyeksi publik minimal dan review kewenangan publik, bukan pengecualian raw SELECT luas. Belum diadaptasi/dibuktikan; blocker penerapan 000008.
2. **Tabel lain/nested joins:** batch_mentors SELECT, users/staff profile reads, batches, content, storage dan tabel nilai/pesan masih di luar isolasi ini. Termasuk perilaku role NULL pada nested batches/users. Mempersempit enrollment tidak otomatis mengamankan semuanya atau menjamin semua fitur kompatibel.
3. **Reader elevated lain:** tidak semua 42 berkas diinventaris 4C-1 diaudit/diperbaiki. Contoh kritis `getRoomMessages(roomId)` dan `sendMessage(roomId,...)` di file pesan siswa belum memverifikasi membership sebelum elevated read/write; `createDirectMessageRoom` juga perlu validasi target/hasil. Ini bukan diperbaiki dengan memperketat enrollment atau direktori kontak. Jangan menganggap fungsi chat lain aman.
4. **Consumer capability tersisa:** marketing `kelas/[programId]/page.tsx` masih memiliki lookup keberadaan enrollment aktif yang perlu audit canonical tier/program; policy owner-only bukan pemeriksaan kemampuan. Public certificate verification/portfolio memerlukan desain DTO dan pengujian tersendiri.
5. **Race/revocation dan transaksi:** session-check lalu elevated-read bukan satu transaksi snapshot otorisasi; revocation konkuren perlu dipertimbangkan. Assignment DELETE+INSERT, pengiriman/log reminder, checkout approval/revoke dan provisioning tetap non-atomik. Password default/provisioning, harga, duplikasi order dan confirmation RPC legacy tetap residual.
6. **Fixture konsolidasi/runtime:** belum dibuat/dijalankan. Kelak perlu owner NULL/inactive, buyer role NULL, mentor terassign/tidak/role dicabut, admin, anon, no UID/spoof claims, fungsi helper langsung tanpa viewer arg, query/nested join positif-negatif, table/column inherited grants, helper recursion dan rollback/cleanup. Pengujian SQL Editor internal tidak menggantikan signed JWT/API/browser.

Tahap berikut yang disarankan adalah menyelesaikan reader/DTO kompatibilitas yang masih menjadi blocker (khususnya public certificate dan chat membership), lalu fixture terpadu dan rencana staging terisolasi. Semua memerlukan lingkup/izin berikutnya; tidak dijalankan otomatis.
