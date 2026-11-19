# Fase 4C-1 — Fondasi mutasi penugasan mentor

## Status dan atribusi

**Draf patch lokal selesai dan direview OpenAI; belum diterapkan atau dibuktikan pada PostgreSQL.** Ini hanya sub-tahap pertama 4C, bukan penyelesaian seluruh backend/read isolation.

- Pengguna meminta coder `nine-router/pi`. Dua percobaan gagal pada provider (503/404 entity not found, lalu 503 capacity exhausted), tanpa hasil/patch. Pemeriksaan terhadap snapshot saat itu menunjukkan 0 perubahan berkas.
- Setelah sempat memilih diskusi saja, pengguna secara eksplisit meminta ChatGPT yang sedang digunakan melaksanakan pekerjaan. **Implementasi, review, tes dan dokumentasi 4C-1 dilakukan langsung oleh OpenAI atas izin tersebut**, bukan coder. Model/provider tidak diganti secara manual.
- Tidak ada koneksi DB, SQL/migrasi dieksekusi, aplikasi/browser dijalankan, pembacaan rahasia/`.env`, pengubahan environment, dependency install, commit/push/deploy/reset/clean.
- Snapshot pra-4C: `/tmp/e17-4c-before.jbssj4cj` (259 berkas), status `/tmp/e17-4c-before-status.txt`; artefak `/tmp` dapat hilang. Perbandingan menggunakan snapshot, bukan menganggap seluruh working tree milik agen.

## Keputusan dan lingkup

`batch_mentors` menentukan penugasan mentor. Penugasan tidak boleh ditulis sendiri oleh mentor/siswa/calon pembeli. Hanya app-admin terverifikasi boleh menambah/mengubah/menghapusnya; jalur SQL pemeliharaan yang benar-benar tepercaya tetap tersedia.

Berkas baru:

1. `supabase/migrations/20261019000007_batch_mentor_mutation_security.sql` — draf DDL atomik.
2. `docs/audit/verify_batch_mentor_mutation_security.sql` — satu diagnostik read-only, target **13** metrik.
3. `tests/verify_batch_mentor_mutation_migration.py` — **14** tes leksikal/struktural offline.
4. Dokumen ini; checkpoint dan prompt kelanjutan ikut diperbarui.

**Tidak mengubah** kode aplikasi, enam migrasi keamanan sebelumnya, fixture lama, row penugasan, role, tier, akun/progress, policy SELECT, atau policy enrollment/content/storage. Berkas typo pengguna tetap 0-byte.

## Audit dependensi lokal

Sumber metadata: `docs/staging/01_public_schema_baseline.sql`, bukan inspeksi DB langsung. Snapshot menyebut dua kolom UUID NOT NULL (`batch_id`, `mentor_id`), composite PK dan FK, empat policy permissive authenticated berbasis `app_is_lms_member()`, serta GRANT ALL untuk anon/authenticated/service_role. Status live terbaru batch_mentors belum diperiksa pada tahap ini.

Inventaris teks menemukan referensi `batch_mentors` pada **20 berkas sumber**. Path di bawah relatif terhadap `src/app/(lms)/(dashboard)/` kecuali disebut lengkap. Referensi/read dependency bukan bukti endpoint sudah aman.

| Berkas | Operasi/dependensi yang perlu dipertahankan |
|---|---|
| `admin/batches/create/page.tsx` | Session INSERT penugasan setelah batch dibuat; kegagalan dapat meninggalkan batch tanpa mentor |
| `admin/batches/[batchId]/page.tsx` | Nested SELECT, session DELETE lalu INSERT ketika mengganti mentor; bukan satu transaksi dan hasil penugasan tidak seluruhnya diperiksa |
| `admin/mentors/actions.ts` | `assignBatchesToMentor`: elevated SELECT/diff/DELETE/INSERT; `removeMentor`: SELECT/DELETE; detail/statistik membaca nested enrollments |
| `admin/users/actions.ts` | Implementasi `assignBatchesToMentor` kedua: elevated SELECT/diff/DELETE/INSERT |
| `admin/batches/page.tsx` | Nested mentor/nama pada daftar batch |
| `admin/mentors/page.tsx` | Daftar penugasan dan hubungan batch |
| `admin/page.tsx` | Ringkasan penugasan mentor |
| `admin/broadcast/actions.ts` | Memilih mentor penerima broadcast berdasarkan batch |
| `admin/bnsp/actions.ts` | SELECT assignment untuk pemeriksaan mentor sebelum assessment/listing, memakai admin client; RLS tidak menggantikan guard fungsi |
| `mentor/page.tsx` | Batch mentor dan nested enrollment/session untuk dashboard |
| `mentor/batches/page.tsx` | Daftar batch yang ditugaskan dan nested relasi |
| `mentor/quizzes/page.tsx` | Batch ID untuk memilih kuis mentor |
| `mentor/assignments/actions.ts` | Assignment membatasi batch/task yang diproyeksikan |
| `mentor/projects/actions.ts` | Assignment membatasi batch/project yang diproyeksikan |
| `mentor/portfolio-review/actions.ts` | Batch mentor untuk daftar portofolio |
| `mentor/messages/actions.ts` | Batch penugasan untuk daftar kontak |
| `siswa/messages/actions.ts` | `getAvailableUsersForStudent`: elevated read assignment/kontak; juga membaca enrollment siswa lain dalam batch |
| `siswa/page.tsx` | Nested nama mentor pada dashboard siswa |
| `src/lib/bnsp.server.ts` | `getMentorBnspBatches`: session SELECT assignment setelah guard mentor |
| `src/app/actions/class-reminder-actions.ts` | Elevated SELECT mentor/enrollment untuk pengingat kelas; butuh audit entry point terpisah |

Tiga fungsi penulisan elevated yang ditinjau (`assignBatchesToMentor` pada kedua file admin dan `removeMentor`) sudah memanggil `verifyMarketingAdmin()` sebelum `createAdminClient()`. Helper tersebut memverifikasi `getUser()` dan profil role melalui session client, fail-closed. Ini tidak berarti semua input, kegagalan sebagian, audit log, atau fungsi lain sudah aman.

Inventaris awal juga menemukan **42 berkas yang menyebut `enrollments`** (`rg -l 'enrollments' src --glob '*.ts' --glob '*.tsx'`). Itu bukan 42 endpoint yang telah diaudit penuh. Persiapan 4C-2 harus mencakup admin reports/grades/students/certificates, mentor nested batch/session, siswa projects/BNSP/portfolio/certificates, messaging, marketing class/portfolio, certificate verification, middleware, dan helper server.

## Rancangan draf 000007

- Prasyarat: PostgreSQL **17+** (privilege MAINTAIN); helper `app_is_admin()` dan guard `users.role` fase 3 dengan binding/search_path yang diharapkan. Admin session harus memiliki EXECUTE helper policy. Tidak bergantung pada DDL 000004/000005/000006, tetapi ini **bukan izin melompati urutan rilis**.
- Setelah keberadaan tabel diperiksa, draf mengambil lock tabel SHARE ROW EXCLUSIVE NOWAIT sebelum membaca policy untuk menyerialisasi DDL/penulisan terkait. Tabel sibuk menyebabkan berhenti, bukan menunggu tanpa batas; perilaku lock ini belum diuji runtime. Precheck menolak jika tabel/bentuk kolom/RLS, nama **dan** command/role/ekspresi seluruh policy berbeda, role browser superuser/BYPASSRLS, atau fungsi/trigger sudah ada/parsial. Policy ALL/tambahan juga ditolak, bukan diam-diam dihapus.
- Mengganti **hanya tiga policy mutasi** menjadi admin-only: INSERT WITH CHECK; UPDATE USING dan WITH CHECK; DELETE USING. Seluruhnya mensyaratkan UID non-NULL dan `app_is_admin()`.
- BEFORE ROW INSERT/UPDATE/DELETE trigger memakai SECURITY DEFINER, search_path kosong dan objek terkwalifikasi. Caller SQL berasal dari `current_setting('role', true)`/`session_user`, **bukan** owner `current_user`, metadata pengguna, atau teks role JWT. SQL postgres/service_role/supabase_admin yang asli dipertahankan; UID NULL saja bukan bypass.
- Trigger mengembalikan OLD untuk DELETE, NEW untuk INSERT/UPDATE. EXECUTE langsung browser/PUBLIC dicabut, termasuk postcheck effective privilege.
- Mencabut mutasi table/column anon/PUBLIC, serta TRUNCATE/REFERENCES/TRIGGER/MAINTAIN authenticated. Izin SELECT/INSERT/UPDATE/DELETE authenticated **sengaja tetap ada** untuk session admin; RLS/trigger yang membedakan peran aplikasi.
- Postcheck memeriksa effective/inherited grants dan mempertahankan authenticated admin/service_role DML; drift berhenti dan transaksi DDL dibatalkan, bukan dipaksa lolos.
- Tidak ada account/row rewrite atau overwrite objek lama. Draf tidak idempotent/replayable: jika objek sudah ada, berhenti untuk review.

**Catatan penting:** UPDATE/DELETE oleh non-admin dapat menghasilkan **0 baris**, bukan selalu SQLSTATE 42501, karena RLS menyaring baris sebelum row trigger dipanggil. Pengujian runtime nanti harus memastikan keadaan tidak berubah, bukan hanya mencocokkan pesan error.

## Diagnostik dan bukti pengujian

Diagnostik baru berisi satu statement read-only dengan target 13 baris. Mengecek RLS, policy set/ekspresi admin dan tidak ada policy tambahan, trigger tunggal aktif/binding, metadata fungsi/ACL, privilege browser/service_role, prasyarat role, dan keberadaan SELECT legacy. Privilege checks memakai OID dari katalog dan role yang benar-benar ada; objek hilang ditargetkan menghasilkan FAIL, bukan error privilege karena nama/objek tidak ada.

**PASS pada `legacy_select_policy_preserved_not_isolated` berarti kompatibilitas tahap ini dipertahankan—bukan berarti SELECT sudah aman.** Diagnostik memeriksa metadata, bukan membuktikan semantik badan fungsi, signature JWT, maupun semua jalur akses. Pencocokan ekspresi mengharapkan bentuk katalog normal dari draf; perbedaan format/search_path/kustomisasi harus direview, bukan dibypass. Belum dijalankan pada PostgreSQL.

Perintah lokal yang dijalankan OpenAI:

```sh
python3 tests/verify_batch_mentor_mutation_migration.py
python3 tests/verify_explicit_enrollment_tier_migration.py
python3 tests/verify_enrollment_mutation_migration.py
python3 tests/verify_checkout_write_migration.py
python3 tests/verify_signup_migration.py
node --test tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/enrollment-tier-action.test.cjs tests/tier-fail-closed-security.test.cjs tests/tier-client-consumers.test.cjs
```

- **14** tes struktural baru + **38** regresi struktural lama = **52 lulus**, semua exit 0.
- **222 entri runner Node lulus, 0 gagal/skip**, termasuk parent suite (41/42/36/19/59/25). Node diulang sebagai regresi aplikasi lama; tidak mengeksekusi draf SQL baru.
- Tidak ada TS/TSX diubah pada 4C-1; tidak ada klaim transpilasi/typecheck baru. Tidak menjalankan lint/build/full typecheck, engine/parser PostgreSQL, RLS runtime, REST/JWT, ReactDOM/browser atau uji rollback/locking.
- Hash enam migrasi keamanan lama diperiksa tes baru; perbandingan snapshot juga melindungi seluruh aplikasi/tes lama dan migrasi historis. Log Node `/tmp/e17-4c-node.log`.

## Residual dan tahap berikutnya

1. **Jangan menjalankan 000004–000007 sekarang.** Belum ada izin migrasi, aplikasi staging terisolasi, atau verifikasi runtime/rollout. Draf tidak mengubah database website yang berjalan.
2. SELECT `batch_mentors` dan `enrollments` masih luas. 4C-2 perlu owner read (termasuk pendaftaran NULL sendiri), mentor hanya batch penugasan tepercaya, admin; hindari policy rekursif antara kedua tabel dan uji nested joins.
3. Elevated/service-role clients melewati RLS. Contoh messaging siswa masih memilih kontak dengan keberadaan enrollment aktif tanpa memeriksa tier kanonikal. Merapikan SELECT saja tidak memperbaiki jalur ini; perlu guard per-resource/DTO dan keputusan privasi kontak.
4. Temuan prioritas audit endpoint: `sendDailyClassReminders` dan `getTodayScheduledClassesWithStatus` pada `class-reminder-actions.ts` membuat admin client tanpa guard pemanggil yang tampak sebelum akses awal. Perlu review/hardening entry point terpisah; belum diuji live dan **tidak diperbaiki** oleh 000007. Jangan menyatakan seluruh elevated reader aman.
5. Penggantian penugasan DELETE+INSERT/diff multi-API belum atomik; ada hasil/error lookup/cleanup yang belum ditangani. Trigger ini tidak memvalidasi kelayakan mentor sasaran atau menangani pencabutan role/penugasan historis.
6. Fixture runtime konsolidasi 4B/4C belum dibuat/dijalankan. Kelak perlu skenario admin positif, mentor self/other assignment ditolak, siswa/NULL/anon/no UID, spoof role claim, SQL service_role asli, UPDATE kedua key, DELETE dan 0-row, trigger defense ketika policy sementara permisif, grants/MAINTAIN dan rollback/cleanup. Fixture 4B-0 lama tidak cocok setelah tier wajib tanpa adaptasi.
7. Checkout atomicity/confirmation legacy, storage/video, password/provisioning dan endpoint lain tetap di luar lingkup.
