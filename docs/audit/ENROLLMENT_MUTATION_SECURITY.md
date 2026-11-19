# Batas mutasi enrollment — fase 4B-0

## Status

**Draf lokal oleh OpenAI**, melanjutkan izin takeover patch bertahap setelah coder gagal dua kali timeout. Tidak ada delegasi baru atau hasil coder pada tahap ini. Belum ada SQL yang dijalankan, migrasi/deploy, perubahan environment, atau akses produksi oleh asisten. Tidak ada berkas aplikasi yang diubah pada tahap 4B-0.

Ini prasyarat keamanan sebelum menambahkan `enrollments.tier`, **bukan implementasi aturan tier yang sudah selesai**.

## Bukti staging dan keputusan bisnis

Pengguna mengirim metadata read-only:

- Empat policy enrollments: SELECT/INSERT/UPDATE/DELETE untuk authenticated, semuanya mengandalkan `app_is_lms_member()`.
- Effective table SELECT/INSERT/UPDATE/DELETE = true; effective column INSERT/UPDATE = true.
- Tidak ada trigger non-internal pada enrollments.
- `enrollments.tier` sebelumnya terkonfirmasi belum ada.

Bukti ini menunjukkan aturan database belum membedakan siswa/mentor/admin untuk mutasi. Tidak ada percobaan eksploitasi live, termasuk produksi.

Keputusan yang sudah dipilih pengguna:

1. Pendaftaran manual/impor baru wajib memiliki **pilihan tier eksplisit dari admin**. Tidak boleh default otomatis; tanpa pilihan proses ditolak.
2. Enrollment lama NULL harus **diverifikasi admin** dahulu, tanpa backfill otomatis expert/complete/bootcamp. Hak berbasis tier untuk enrollment itu kelak ditahan sampai verifikasi, tanpa menonaktifkan akun atau menghapus akses sah dari enrollment lain.
3. Tier enrollment: expert/complete/bootcamp; junior tetap akses video tanpa enrollment.

**Keputusan ini belum diterapkan di aplikasi/schema pada fase 4B-0.** Tidak ada default/backfill maupun perilaku akses lama yang diubah sekarang.

## Mengapa tidak cukup menambah tier atau dropdown

Dengan policy mutasi awal yang luas, anggota LMS dapat mencoba mengubah enrollment langsung melalui REST, melewati validasi form admin dan Server Actions. Menambah kolom tier tanpa melindungi mutasi dapat membuka jalan perubahan tier mandiri.

Di sisi lain, admin dan siswa memakai SQL role **authenticated yang sama**. Kode admin saat ini masih melakukan INSERT enrollment pada halaman batch serta UPDATE status dari halaman siswa/batch melalui session client. Mencabut semua DML authenticated seperti pada checkout akan memutus jalur admin itu.

Karena itu strategi fase ini berbeda dari checkout fase 4A:

- **Table DML authenticated dipertahankan**, tetapi RLS hanya mengizinkan admin aplikasi terverifikasi.
- Trigger BEFORE memeriksa lagi otoritas setiap mutasi sebagai pertahanan tambahan bila kelak ada permissive policy lain atau RPC SECURITY DEFINER yang terlalu luas.

## Draf migrasi

`supabase/migrations/20261019000005_enrollment_mutation_security.sql`

- Target PostgreSQL 17+ (staging 17.11); memakai pencabutan MAINTAIN yang tersedia PG17+.
- BEGIN/COMMIT; precheck RLS, tepat empat nama policy dari metadata, helper admin dan guard role fase 3 yang hardened/aktif, serta tidak adanya trigger non-internal/fungsi guard baru. Jika drift atau sudah terpasang, berhenti, bukan overwrite/replay.
- Membuat `public.guard_enrollment_mutation()` sebagai SECURITY DEFINER dengan search_path kosong. Konteks SQL role diambil dari `current_setting('role', true)` dengan fallback `session_user`, **bukan current_user pemilik fungsi**.
- SQL role tepercaya postgres/service_role/supabase_admin boleh menulis. Selain itu harus punya uid dan `public.app_is_admin()` true. Klaim JWT role saja maupun uid NULL tidak memberikan bypass.
- Trigger BEFORE INSERT/UPDATE/DELETE memanggil guard. DELETE mengembalikan OLD; INSERT/UPDATE mengembalikan NEW. EXECUTE fungsi trigger dicabut dari PUBLIC/anon/authenticated; fungsi tetap dipakai sebagai trigger internal.
- Mengganti hanya tiga policy mutasi generik dengan `enrollments_admin_insert`, `enrollments_admin_update`, `enrollments_admin_delete`. UPDATE memeriksa USING **dan** WITH CHECK; semua mewajibkan uid dan admin aplikasi.
- Mencabut mutasi anon/PUBLIC pada tabel dan kolom. Mencabut TRUNCATE/REFERENCES/TRIGGER/MAINTAIN dari authenticated, termasuk REFERENCES kolom. **TRUNCATE tidak dilindungi RLS**, sehingga perlu pencabutan privilege tersendiri.
- Postcheck effective privileges mendeteksi inheritance tak terduga dan memastikan SELECT/INSERT/UPDATE/DELETE authenticated serta service_role tetap tersedia. Tidak memakai CASCADE atau menambah grant untuk memaksa precheck lolos.
- Tidak menyentuh data row, akun, tier, BNSP, nilai, attendance, atau transaksi checkout.

Dependensi: helper/guard role fase 3 harus sudah direview dan terpasang. DDL 000005 tidak bergantung pada pencabutan privilege checkout 000004. Ini **bukan** instruksi untuk melompati/menjalankan migrasi; keduanya masih draf dan membutuhkan izin/rencana uji terpisah.

## Batas cakupan yang sengaja belum ditutup

1. **Policy SELECT lama tetap luas dan tidak diubah.** Jangan menyebut siswa hanya dapat membaca enrollment sendiri. Perbaikan read isolation harus meninjau kebutuhan mentor dan kepercayaan `batch_mentors`, yang pada snapshot juga mempunyai policy mutasi luas. Jangan memakai assignment yang masih dapat dipalsukan sebagai dasar otorisasi tanpa pengamanan.
2. **Kolom tier belum ditambahkan.** Form/action manual/impor belum mewajibkan tier, fallback bootcamp pada resolver/layout/marketing/BNSP/batch belum dihapus. Enrollment NULL belum diblokir berdasarkan keputusan baru; perlu patch berikutnya sebelum rollout.
3. Trigger melindungi mutasi enrollment, **bukan** seluruh tabel LMS, akses program/tier, tugas, nilai, sertifikat, video, atau assignment mentor.
4. SQL/service_role memang dipercaya. Server Action elevated lain yang belum diaudit tetap dapat melewati RLS; guard bukan pengganti otorisasi aplikasi pada klien service_role.
5. Mutasi siswa/mentor UPDATE/DELETE dapat menghasilkan **0 baris**, bukan selalu exception. INSERT ditolak guard 42501. Tes harus memeriksa tidak ada row berubah, bukan hanya pesan error.
6. Admin session mutations pada jalur yang dibaca secara struktural dipertahankan, tetapi belum ada browser/E2E. Kebutuhan mentor di jalur lain dan pemrosesan background tetap harus diuji; tidak ada klaim kompatibilitas menyeluruh.
7. Persetujuan/pencabutan akses marketing masih multi-API dan belum atomik. Draf ini tidak menyelesaikan race create/price/history, password awal, atau risiko lain di checkpoint.

## Artefak dan verifikasi lokal

- `tests/verify_enrollment_mutation_migration.py`: **10 pass**, leksikal/struktur saja, bukan parser/engine PostgreSQL.
- Regresi `tests/verify_checkout_write_migration.py`: **8 pass**.
- Regresi `tests/verify_signup_migration.py`: **11 pass**.
- `node --test tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs`: **96 pass/0 fail** (mock; kode aplikasi fase ini tidak diubah).
- `docs/audit/verify_enrollment_mutation_security.sql`: draf satu kueri read-only, target **10 PASS**, phase `4B-0`; belum dijalankan di PostgreSQL.
- `docs/audit/staging_enrollment_mutation_regression.sql`: draf BEGIN/ROLLBACK dengan target **PASS / phase 4B-0 / 12 skenario**, belum dijalankan di PostgreSQL.

Dua belas skenario fixture: siswa dan mentor masing-masing ditolak INSERT/UPDATE/DELETE (6); penolakan INSERT role aplikasi NULL, tanpa UID, dan spoof service_role claims (3); admin authenticated IUD sah (1); SQL service_role IUD sah tanpa UID (1); trigger tetap menolak mutasi siswa ketika fixture sementara menambahkan permissive UPDATE/DELETE policies (1).

Fixture memerlukan auth.users/public.users/marketing_leads/enrollments kosong; membuat empat akun fiktif `@example.invalid`, dua batch fiktif tanpa program, dan satu enrollment. Tidak ada data nyata yang disalin. Ketiadaan program pada batch fixture memang disengaja untuk mengisolasi tes otorisasi mutasi, bukan membuktikan enrollment bisnis valid. Seluruh fixture dan policy test dibatalkan saat rollback.

Tes statis juga memeriksa checksum empat migrasi sebelumnya tetap sama. Tidak ada full lint/typecheck/build, pengujian PostgreSQL, REST/JWT sungguhan, atau browser baru. Log Node di `/tmp/e17-enrollment-boundary-node.log` dapat hilang setelah restart.

## Langkah berikutnya — belum izin eksekusi

**Jangan menjalankan 000004/000005 dahulu, dan jangan replay migrasi tier historis.** Patch lokal bukan izin menerapkan DDL atau mengubah environment. Produksi tetap tidak boleh diubah.

Berikutnya rancang/implementasikan tier eksplisit dan status NULL belum terverifikasi di semua jalur provisioning/resolusi yang relevan, tanpa mengasumsikan cakupan LMS luas sudah aman. Perhatikan juga jalur tambah siswa lama melalui halaman batch (bukan hanya AddStudentSlideover dan bulk import).

Setelah rencana staging terpisah dan izin eksekusi tersedia, periksa identitas project, metadata aktual, dan artefak lagi. Jalankan migrasi utuh; jika error/timeout berhenti tanpa replay/bypass. Target diagnostik fase ini 10 PASS; authenticated DML tetap true **adalah hasil yang disengaja**, bukan migrasi gagal. Kemudian fixture utuh BEGIN/ROLLBACK harus mencapai PASS/12, dan verifikasi auth/profil/lead/enrollment kembali kosong serta dua batch fixture dan policy fixture tidak tersisa. PASS sebelum ROLLBACK tidak sendirinya membuktikan rollback sudah selesai. Transaksi terbuka akibat error harus dibatalkan pada koneksi yang sama, tidak pernah COMMIT.
