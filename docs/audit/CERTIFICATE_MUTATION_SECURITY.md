# Fase 4C-4A — Fondasi Mutasi Sertifikat (Certificate Mutation Security Foundation)

## Status dan Atribusi

**Diterima koordinator OpenAI sebagai draf lokal terbatas 4C-4A setelah dua putaran revisi coder dan review/verifikasi independen final.** Seluruh implementasi serta koreksi SQL/diagnostik/tes oleh `coder-certificate-mutation`, model `nine-router/pi`. OpenAI meninjau, mengulang pengujian dan memperbarui dokumentasi; tidak mengedit SQL/tes/aplikasi langsung. Tidak ada subagen aktif. Draf ini belum diterapkan ke PostgreSQL, belum diuji runtime DB, bukan seluruh backend aman, dan bukan izin mengeksekusi migrasi atau rollout.

- **Status Penerapan:** Migrasi `20261019000001` hingga `20261019000003` dilaporkan telah diterapkan pengguna di lingkungan staging pada fase sebelumnya. Migrasi `20261019000004` hingga `20261019000010` tetap berstatus **DRAF LOKAL BELUM DIEKSEKUSI**. Migrasi baru `20261019000011_certificate_mutation_security.sql` juga merupakan **DRAF LOKAL BARU** yang **TIDAK BOLEH DIJALANKAN** tanpa otorisasi terpisah.
- **Integritas Working Tree & Snapshot:** Dari 291 berkas pada snapshot terpilih (`/tmp/e17-certificate-mutation-before.z49vutds`), tepat 2 berkas milik koordinator diperbarui (`PROGRES_KEAMANAN_MARKETING_CHECKPOINT.md` dan `PROMPT_LANJUT_KEAMANAN_MARKETING.md`), sedangkan 289 berkas terpilih lainnya tetap **100% identik**. Empat artefak source baru sesuai lingkup coder. Perbandingan hash ini hanya mencakup manifest source tersebut, **bukan** bukti seluruh working tree atau root config/binary/data/cache yang tidak tercantum; file di luar manifest tidak dibaca/dihapus untuk mengklaim paritas.
- **Batasan Operasi:** Tidak ada koneksi database live, eksekusi SQL, engine/parser SQL, migrasi database, pemanggilan jaringan/server/browser/email, pembacaan `.env` atau credential, penginstalan dependency, maupun git commit/push/reset/clean/deploy.
- **Keputusan Pengguna:** Pengguna secara eksplisit memilih opsi *"Ya, amankan penulisan sertifikat dahulu"*, sehingga tahap 4C-4A berfokus secara eksklusif pada pengamanan mutasi (INSERT, UPDATE, DELETE) tabel `certificates` di level database RLS, trigger guard, dan ACL. Keputusan DTO publik minimal dan opt-in eksplisit portofolio yang telah disepakati merupakan tahap lanjutan dan **TIDAK** diimplementasikan pada tahap ini.

---

## Lingkup dan Empat Artefak Baru

Sesuai brief tugas, implementasi ini hanya menambahkan **EMPAT artefak baru**, tanpa mengubah berkas yang sudah ada:

1. `supabase/migrations/20261019000011_certificate_mutation_security.sql` — Draf DDL migrasi atomik PostgreSQL 17+.
2. `docs/audit/verify_certificate_mutation_security.sql` — Satu kueri diagnostik metadata read-only dengan **18 metrik unik**.
3. `tests/verify_certificate_mutation_migration.py` — **14 tes leksikal/struktural offline** berbasis Python `unittest`.
4. `docs/audit/CERTIFICATE_MUTATION_SECURITY.md` — Dokumen audit ini.

Sepuluh migrasi keamanan sebelumnya (`000001` hingga `000010`), berkas typo zero-byte `20261019000003_signup_role_and_crm_s ecurity.sql`, kode aplikasi Next.js/React, konfigurasi, tes lama, dan dokumen koordinator **tetap utuh tanpa modifikasi coder**.

---

## Analisis Skema Baseline dan Dependensi Aplikasi

### Skema Baseline Tabel `public.certificates`
Berdasarkan `docs/staging/01_public_schema_baseline.sql`:
- **Tepat 11 kolom** (bukan 12; tidak ada kolom `created_at` maupun `final_score` pada baseline):
  1. `id` (`uuid NOT NULL DEFAULT extensions.uuid_generate_v4()`)
  2. `enrollment_id` (`uuid NULL`)
  3. `certificate_number` (`character varying NOT NULL`, unbounded `atttypmod = -1`)
  4. `verification_code` (`character varying NOT NULL`, unbounded `atttypmod = -1`)
  5. `pdf_url` (`text NOT NULL`)
  6. `issued_at` (`timestamptz NULL DEFAULT now()`)
  7. `status` (`character varying NOT NULL DEFAULT 'valid'`, unbounded `atttypmod = -1`)
  8. `revoked_reason` (`text NULL`)
  9. `revoked_by` (`uuid NULL`)
  10. `revoked_at` (`timestamptz NULL`)
  11. `manual_image_url` (`text NULL`)
- **Tepat 6 Constraint Baseline:**
  - Primary Key: `certificates_pkey` pada `(id)` (validated, nondeferrable, nondeferred)
  - 3 Unique Constraints:
    - `certificates_certificate_number_key` pada `(certificate_number)`
    - `certificates_enrollment_id_key` pada `(enrollment_id)`
    - `certificates_verification_code_key` pada `(verification_code)`
  - 2 Foreign Keys:
    - `certificates_enrollment_id_fkey`: `FOREIGN KEY (enrollment_id) REFERENCES public.enrollments(id)` (validated, NO ACTION update & delete, matchsimple, nondeferrable, nondeferred)
    - `certificates_revoked_by_fkey`: `FOREIGN KEY (revoked_by) REFERENCES public.users(id)` (validated, NO ACTION update & delete, matchsimple, nondeferrable, nondeferred)
- **RLS dan Policy Baseline:** RLS aktif dengan 4 policy generik untuk role `authenticated` menggunakan helper `public.app_is_lms_member()`:
  - `Allow insert for authenticated users` (WITH CHECK)
  - `Allow update for authenticated users` (USING & WITH CHECK)
  - `Allow delete for authenticated users` (USING)
  - `Allow select for authenticated users` (USING)
- **ACL Baseline:** `GRANT ALL ON TABLE public.certificates TO anon, authenticated, service_role`.

### Penulis Aplikasi Eksisting (Read-Only Inventory)
Pemeriksaan kode sumber aplikasi mengidentifikasi titik penulisan sertifikat berikut:
1. `src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx`:
   - Melakukan browser session client direct `INSERT` ke tabel `certificates` setelah PDF dibuat dan diunggah ke storage.
   - Filter kelayakan siswa: `s.status === 'lulus' || s.status === 'selesai' || s.status === 'aktif'`.
2. `src/app/(lms)/(dashboard)/admin/certificates/page.tsx`:
   - Melakukan browser session client direct `UPDATE` ke tabel `certificates` (`status: 'revoked', revoked_reason: revokeReason`) saat admin mencabut sertifikat.
   - Mengambil data sertifikat dengan `.order('created_at', { ascending: false })`.

### Residual dan Batasan Temuan yang Dicatat (Tidak Diubah / Tidak Dijalankan)
1. **Ketidaksesuaian Kolom `created_at`:** Halaman `admin/certificates/page.tsx` mencoba mengurutkan berdasarkan `created_at` dan membaca `c.created_at`. Pada skema baseline, kolom tersebut tidak ada (yang ada adalah `issued_at`). Kegagalan kueri ini menyebabkan penanganan error client jatuh ke fallback array kosong (`[]`), bukan mock data. Mocks sintetis hanya terdapat pada sumber publik (`verify` dan `portfolio`). Ketidaksesuaian kolom ini merupakan residual historis aplikasi dan tidak diperbaiki pada tahap DDL ini.
2. **Ketiadaan Transaksi Multi-API:** Penerbitan sertifikat melibatkan pembuatan QR, pembuatan PDF di browser, upload ke Supabase Storage, lalu INSERT DB secara terpisah. Kegagalan di tahap akhir meninggalkan file di storage tanpa catatan database.
3. **Isolasi Baca Enrollment (Fase 4C-2):** Pembatasan baca `enrollments` pada tahap sebelumnya dapat memutus relasi nested join pada verifikasi sertifikat publik (`/verify/[certId]`) dan halaman portofolio jika pemanggil anonim. Mempertahankan policy SELECT yang luas pada tahap ini adalah keputusan kompatibilitas lokal yang disengaja, namun **tidak berarti verifikasi publik anonim saat ini telah berfungsi aman atau selesai**.
4. **Batasan Keamanan (Bounding Claims):** Fondasi mutasi ini hanya mengatur *siapa yang berhak menulis* (admin aplikasi terotentikasi dan SQL maintenance tepercaya). Ini **bukan** sertifikasi keabsahan payload sertifikat, bukan jaminan kelayakan kelulusan siswa, bukan audit log pencabutan instan, bukan jaminan URL penyimpanan storage aman, bukan jaminan provenance data historis lama, dan bukan klaim bahwa semua sertifikat di masa depan otomatis valid.

---

## Rancangan Migrasi `20261019000011_certificate_mutation_security.sql`

Migrasi dibungkus dalam transaksi atomik `BEGIN ... COMMIT` dengan arsitektur fail-closed:

1. **Pemeriksaan Prasyarat Ketat (Precheck):**
   - Mengharuskan PostgreSQL 17+ (dukungan privilege `MAINTAIN`). Pelanggaran sengaja melempar SQLSTATE `55000`.
   - Memeriksa pembuat fungsi/migrasi adalah role tepercaya (`rolsuper` atau `rolbypassrls`).
   - Memeriksa role `service_role` memiliki otoritas bypass RLS nyata (`rolsuper` atau `rolbypassrls`), bukan sekadar table grants, agar operasi pemeliharaan sah tidak terblokir diam-diam oleh RLS.
   - Memeriksa keberadaan dan `relrowsecurity` tabel `public.certificates`, `public.enrollments`, dan `public.users`.
   - Mengunci tabel secara serial: `LOCK TABLE public.certificates, public.enrollments, public.users IN SHARE ROW EXCLUSIVE MODE NOWAIT;`. Kunci NOWAIT ini menyerialisasi akuisisi kunci ketiga relasi tersebut saat precheck migrasi; jika salah satu tabel sedang sibuk dikunci transaksi lain, PostgreSQL langsung berhenti dengan SQLSTATE `55P03` (`lock_not_available`). Ini bukan klaim pencegahan deadlock/concurrency menyeluruh untuk transaksi masa depan, fungsi, role, atau DDL lain di luar ketiga relasi ini. (Pemeriksaan kondisi pra/pasca migrasi lainnya melempar `55000`).
   - Memvalidasi bentuk kolom persis 11 kolom dengan tipe data, nullability, unbounded varchar (`atttypmod = -1`), dan tanpa kolom generated/identity.
   - Memvalidasi himpunan constraint persis 6 constraint: 1 PK, 3 UNIQUE, dan 2 FK validated NO-ACTION nondeferrable dengan MATCH SIMPLE (`confdeltype = 'a'`, `confupdtype = 'a'`, `confmatchtype = 's'`, `condeferrable = false`, `condeferred = false`).
   - Memvalidasi 4 policy baseline secara lengkap (nama, perintah, role `authenticated`, sifat `PERMISSIVE`, ekspresi `qual` dan `with_check` berbasis `app_is_lms_member`).
   - Memvalidasi prasyarat helper admin dan trigger guard role fase 3:
     - `public.app_is_admin()`: `prosecdef = true`, `prorettype = bool`, 0 argumen, bahasa `sql`, `search_path = ''`.
     - `public.guard_users_role()`: `prosecdef = true`, `prorettype = trigger`, 0 argumen, bahasa `plpgsql`, `search_path = ''`.
     - `guard_users_role_trg` pada `users`: tgtype = 23, `tgenabled = 'O'`, non-internal, `tgconstraint = 0`, trigger tanpa syarat (`tgqual IS NULL` dan `tgattr::text = ''`), tanpa argumen (`tgnargs = 0` dan `octet_length(tgargs) = 0`).
   - Memvalidasi role SQL browser (`anon`, `authenticated`) tidak memiliki `rolsuper` atau `rolbypassrls`.
   - Memvalidasi kepemilikan tepercaya: role browser (`anon`, `authenticated`) **tidak boleh memiliki atau mewarisi kepemilikan (`pg_has_role(..., 'MEMBER')`)** atas tabel otoritas (`certificates`, `enrollments`, `users`) maupun fungsi otoritas (`app_is_admin()`, `guard_users_role()`).
   - Memvalidasi owner helper admin dan guard role fase 3 adalah role tepercaya dengan `(rolsuper OR rolbypassrls)`.
   - Memastikan tidak ada fungsi/trigger/policy baru yang sudah ada atau terpasang sebagian (mencegah partial replay DDL).

2. **Trigger Guard Keamanan Mutasi (`public.guard_certificate_mutation()`):**
   - Dibuat dengan `LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''`.
   - Menentukan identitas pemanggil SQL sebenarnya melalui:
     ```sql
     v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);
     ```
     (Tidak mempercayai owner `current_user`, klaim teks JWT, atau bypass UID NULL).
   - Mengizinkan pemeliharaan SQL tepercaya (`postgres`, `service_role`, `supabase_admin`).
   - Untuk pemanggil lainnya, mensyaratkan `auth.uid() IS NOT NULL` dan `COALESCE(public.app_is_admin(), false)`. Jika tidak memenuhi syarat, menolak dengan SQLSTATE `42501` (`Akses ditolak: Mutasi sertifikat hanya boleh dilakukan oleh admin`).
   - Mengembalikan `OLD` untuk operasi `DELETE`, dan `NEW` untuk `INSERT`/`UPDATE`.
   - Izin `EXECUTE` pada fungsi guard dicabut dari `PUBLIC`, `anon`, dan `authenticated`.

3. **Trigger Binding:**
   - Dibuat trigger `guard_certificate_mutation_trg BEFORE INSERT OR UPDATE OR DELETE ON public.certificates FOR EACH ROW EXECUTE FUNCTION public.guard_certificate_mutation();` (tgtype = 31, tanpa klausa WHEN `tgqual IS NULL`, tanpa batasan kolom `tgattr::text = ''`, tanpa argumen `tgnargs = 0` dan `octet_length(tgargs) = 0`).

4. **Penggantian Policy Mutasi & Pelestarian Policy SELECT:**
   - Tiga policy mutasi baseline dihapus:
     - `DROP POLICY "Allow insert for authenticated users" ON public.certificates;`
     - `DROP POLICY "Allow update for authenticated users" ON public.certificates;`
     - `DROP POLICY "Allow delete for authenticated users" ON public.certificates;`
   - Tiga policy admin dibuat:
     - `certificates_admin_insert` (FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin()))
     - `certificates_admin_update` (FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL AND public.app_is_admin()) WITH CHECK (auth.uid() IS NOT NULL AND public.app_is_admin()))
     - `certificates_admin_delete` (FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL AND public.app_is_admin()))
   - **Policy SELECT sengaja dipertahankan:** Policy `"Allow select for authenticated users"` dipertahankan untuk kompatibilitas pembacaan dashboard admin, siswa, dan verifikasi saat ini. Isolasi SELECT dan DTO publik menjadi lingkup tahap tersendiri.

5. **Pencabutan Izin Akses Berbahaya (Revocation):**
   - Mencabut `INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` pada tabel `certificates` dari `PUBLIC` dan `anon`.
   - Mencabut `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` dari `authenticated`.
   - Loop kolom mencabut `INSERT`, `UPDATE`, `REFERENCES` per kolom dari `PUBLIC`, `anon`, dan `REFERENCES` dari `authenticated`.
   - Hak `SELECT, INSERT, UPDATE, DELETE` tabel pada `authenticated` sengaja dipertahankan agar admin session client pada dashboard UI dapat menjalankan operasi IUD di bawah pengawalan RLS dan row trigger.

6. **Pemeriksaan Pasca-Migrasi (Postcheck):**
   - Memastikan tidak ada sisa hak mutasi atau bypass RLS pada `anon` dan `authenticated` (termasuk inherited grants).
   - Memastikan `EXECUTE` fungsi guard tidak dapat dipanggil langsung oleh browser.
   - Memastikan `authenticated` dan `service_role` mempertahankan izin tabel `SELECT, INSERT, UPDATE, DELETE`.
   - Memvalidasi kumpulan policy akhir persis 4 buah (`Allow select for authenticated users`, `certificates_admin_delete`, `certificates_admin_insert`, `certificates_admin_update`) dengan ekspresi yang tepat.
   - Memvalidasi trigger `guard_certificate_mutation_trg` terpasang tanpa syarat (`tgqual IS NULL`, `tgattr::text = ''`, `tgnargs = 0`, `octet_length(tgargs) = 0`, `tgisinternal = false`, `tgconstraint = 0`).
   - Memvalidasi fungsi `guard_certificate_mutation()` dimiliki role tepercaya dengan bypass RLS, serta role browser tidak mewarisi kepemilikan fungsi tersebut.
   - Memvalidasi role `service_role` mempertahankan bypass RLS (`rolsuper OR rolbypassrls`), dan seluruh tabel serta fungsi otoritas mempertahankan pemilik tepercaya.

---

## Diagnostik Read-Only (`verify_certificate_mutation_security.sql`)

Satu statement read-only `WITH checks ... SELECT ...` yang mendefinisikan target spesifikasi metadata untuk **18 metrik unik**. Seluruh 18 metrik ini adalah **RANCANGAN SPESIFIKASI METADATA (DESIGNS)** yang belum dieksekusi pada database PostgreSQL live. Pemeriksaan metadata katalog semata tidak membuktikan perilaku semantik badan fungsi saat runtime atau membuktikan keaslian data historis sertifikat yang telah ada.

| No | Nama Metrik | Tujuan Verifikasi |
|---|---|---|
| 1 | `certificate_table_rls_enabled` | Memastikan tabel `certificates` ada dan RLS aktif (`relrowsecurity = true`). |
| 2 | `certificate_exact_columns_and_types` | Gated: memvalidasi persis 11 kolom, tipe data, NOT NULL, unbounded varchar, tanpa generated/identity. |
| 3 | `certificate_exact_constraints_set` | Gated: memvalidasi persis 6 constraints (1 PK, 3 UNIQUE, 2 FK validated NO ACTION nondeferrable MATCH SIMPLE 's'). |
| 4 | `legacy_mutation_policies_removed` | Gated: memastikan 3 policy mutasi baseline lama telah dihapus. |
| 5 | `exact_certificate_policy_set_and_admin_expressions` | Gated: memastikan persis 4 policy ada dengan ekspresi admin dan ekspresi select legacy yang valid. |
| 6 | `legacy_select_policy_preserved_not_isolated` | Gated: memastikan policy SELECT baseline tetap dipertahankan demi kompatibilitas. |
| 7 | `sole_mutation_trigger_unconditional_and_bound` | Gated: memastikan trigger tunggal non-internal aktif, tgtype = 31, tanpa syarat (`tgqual IS NULL`, `tgattr::text = ''`, `tgnargs = 0`, `octet_length(tgargs) = 0`), terikat ke guard function. |
| 8 | `mutation_function_hardened` | Memastikan fungsi guard berstatus `SECURITY DEFINER`, bahasa `plpgsql`, 0 argumen, dan `search_path = ''`. |
| 9 | `mutation_function_trusted_owner` | Memastikan owner fungsi guard memiliki bypass RLS dan tidak diwarisi oleh role browser. |
| 10 | `trigger_direct_execute_revoked` | Memastikan hak EXECUTE fungsi guard dicabut dari `anon` dan `authenticated`. |
| 11 | `anon_direct_mutations_revoked` | Memastikan `anon` tidak memiliki hak mutasi tabel maupun kolom. |
| 12 | `authenticated_bypass_privileges_revoked` | Memastikan `authenticated` tidak memiliki hak TRUNCATE/REFERENCES/TRIGGER/MAINTAIN. |
| 13 | `authenticated_admin_dml_preserved` | Memastikan `authenticated` memiliki hak SELECT, INSERT, UPDATE, DELETE untuk sesi admin. |
| 14 | `service_role_dml_preserved` | Memastikan `service_role` memiliki hak penuh SELECT, INSERT, UPDATE, DELETE untuk maintenance. |
| 15 | `service_role_rls_bypass_authority` | Memastikan role `service_role` memiliki otoritas bypass RLS nyata (`rolsuper OR rolbypassrls`). |
| 16 | `phase_three_role_guard_prerequisites` | Memastikan helper `app_is_admin()` dan trigger guard users role fase 3 terpasang tanpa syarat, tanpa argumen (`tgnargs = 0`), dan valid. |
| 17 | `authority_tables_and_functions_trusted_owners` | Gated: memastikan seluruh tabel (`certificates`, `enrollments`, `users`) dan fungsi otoritas dimiliki role tepercaya tanpa pewarisan oleh browser. |
| 18 | `browser_sql_roles_not_rls_bypass` | Gated: memastikan role browser bukan superuser/bypassrls dan tidak mewarisi kepemilikan tabel otoritas mana pun. |

Privilege diperiksa melalui OID katalog (`JOIN pg_roles`, `pg_class`, `pg_proc`); agregasi metadata memakai row-wise `COALESCE(..., false)`. Gate keberadaan objek, role dan metrik prasyarat ditujukan untuk mencegah overall false-PASS, bukan berarti setiap metrik independen selalu FAIL ketika objek lain hilang. Penanganan missing-object ini baru direview source; belum dijalankan di PostgreSQL 17. Versi/struktur di luar baseline harus ditinjau tersendiri, bukan dipaksa lolos.

---

## Bukti Pengujian Offline

### 1. Pengujian Python Struktural (9 Skrip — 99 Tes Lulus, Exit 0)
Menjalankan seluruh skrip pengujian offline:
```sh
python3 -m unittest \
  tests/verify_chat_access_isolation.py \
  tests/verify_chat_membership_mutation_migration.py \
  tests/verify_enrollment_read_isolation.py \
  tests/verify_batch_mentor_mutation_migration.py \
  tests/verify_explicit_enrollment_tier_migration.py \
  tests/verify_enrollment_mutation_migration.py \
  tests/verify_checkout_write_migration.py \
  tests/verify_signup_migration.py \
  tests/verify_certificate_mutation_migration.py
```
- **Hasil:** `Ran 99 tests — OK` (85 tes baseline + 14 tes baru pada `tests/verify_certificate_mutation_migration.py`), seluruh exit code 0.
- **Verifikasi Integritas Migrasi Sebelumnya:** Memeriksa sha256 checksum 10 migrasi keamanan sebelumnya dan berkas typo 0-byte:
  - `20261019000001_marketing_security_phase1.sql`: `e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9`
  - `20261019000002_marketing_rpc_security.sql`: `131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19`
  - `20261019000003_signup_role_and_crm_security.sql`: `ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649`
  - `20261019000004_checkout_buyer_write_security.sql`: `534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1`
  - `20261019000005_enrollment_mutation_security.sql`: `af3e3866e149a902bac6a24df28bd5a218e3259bd62239f63fe97417b8efb848`
  - `20261019000006_explicit_enrollment_tier.sql`: `cc9611a16a44e3dcf1020f3c743f738934b9ff1c3c8d4cb895c782857003eb3c`
  - `20261019000007_batch_mentor_mutation_security.sql`: `97a4ccc32c3abffaae79a6d8c20c91c0ff17fea8a4df1760b1ebe4be42797175`
  - `20261019000008_enrollment_read_isolation.sql`: `7b6e33f75458218af5958425c375b2a4e2c4a1013b4a092447618676cc5baea6`
  - `20261019000009_chat_membership_mutation_security.sql`: `4b7b441ed6ff86454a6ed788745e1d3de0998265da7a92e0b68abaa005fd4b31`
  - `20261019000010_chat_access_isolation.sql`: `a90d2e14f21ceef8a22623b393f3ec37a38303530941a3f0a47dad46802b1517`
  - `20261019000003_signup_role_and_crm_s ecurity.sql`: 0 byte (`e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`)

### 2. Pengujian Regresi Node.js (10 Berkas — 357 Tes Lulus, 15 Suites, 0 Fail, 0 Skip)
Menjalankan suite regresi Node.js offline:
```sh
node --test \
  tests/chat-membership-mutation-security.test.cjs \
  tests/enrollment-read-boundary.test.cjs \
  tests/admin-provisioning-security.test.cjs \
  tests/checkout-write-security.test.cjs \
  tests/enrollment-tier-action.test.cjs \
  tests/marketing-security.test.cjs \
  tests/tier-client-consumers.test.cjs \
  tests/tier-fail-closed-security.test.cjs \
  tests/chat-access-isolation.test.cjs \
  tests/chat-history-navigation.test.cjs
```
- **Hasil:** `tests 357, suites 15, pass 357, fail 0, cancelled 0, skipped 0, todo 0` (exit 0).

---

## Penerimaan dan Verifikasi Independen OpenAI

- Baseline sesi baru diulang: **357 entri Node / 15 describe suites / 0 gagal / 0 skip + 85 Python**. Review1 **357/98** masih ditolak karena owner/trust, FK/trigger, missing-object gates dan dokumentasi belum memadai. Review2 coder melaporkan357/99; koordinator hanya mengulang14tesPythonbaru (lulus), tetapi menemukan `confmatchtype='u'` salah di SQL dan tes. MATCH SIMPLE yang benar adalah `'s'` (FULL `'f'`, PARTIAL `'p'`); assertion yang mengulang konstanta salah bukan bukti PostgreSQL. Seluruh perbaikan source tetap oleh coder.
- Final koordinator mengulang perintah10berkas Node di atas: **357 entri runner pass,15describe suites,0fail/skip**, exit0. Angka runner mencakup parent test regresi lama, bukan357skenario independen.
- Koordinator menjalankan **sembilan skrip Python secara langsung** (`python3 tests/<nama_skrip>.py`, nama sama dengan daftar unittest di atas): **99 pass =85baseline+14baru** (11+10+12+14+9+10+8+11+14), semua exit0. Kode tes struktural diperiksa; tidak ada model izin Python yang diklaim sebagai uji RLS. Ini leksikal/source, bukan SQL parser/engine atau validasi semantik SQL.
- Snapshot akhir: **291berkas source awal;289identik,2dokumen koordinator berubah,0missing;4artefakbaru**. Sepuluh migrasi keamanan lama, typo0byte, aplikasi/helper/LMS/chat/tier/tes/schema/fixture yang tercantum dalam manifest tetap byte-identik. Empat artefak baru tidak menambah trailing spaces/tabs; tidak ada klaim whole-tree `git diff --check` bersih. Tidak ada TS/TSX diubah, sehingga tidak menjalankan ulang syntax transpilation/typecheck/lint/build pada tahap ini.
- Diagnostik diperiksa sebagai **18 metrik unik dalam satu statement read-only**, belum dieksekusi. Kedua FK memakai gate SIMPLE `'s'` pada migrasi dan diagnostik; metadata noargs/unconditional31 dan prasyarat23, owner/serviceauthority serta exactpolicy/SELECT dipertahankan sesuai review source.
- Log final: `/tmp/e17-certificate-mutation-final-node.log`, `/tmp/e17-certificate-mutation-final-python.log`, `/tmp/e17-certificate-mutation-final-scope.log`. `/tmp` boleh hilang; lanjut dari repo/checkpoint/hash, jangan replay patch atau migrasi.
- SHA-256 source final:
  - `20261019000011_certificate_mutation_security.sql`: `f940cf7a74bd0482ddb4d12d7a209a24605781ebae48c4724e4a1eab19c9121c`
  - `verify_certificate_mutation_security.sql`: `9b3979b47236667e983f7ebbd1e98fd85f54f77e554115ac2d5c71529452556d`
  - `verify_certificate_mutation_migration.py`: `67010e2b63ce967893fbb17f7563d209a19aadce8fa584884198beab906138d0`

## Batasan dan Tahap Selanjutnya

1. **JANGAN MENJALANKAN DRAF MIGRASI `000004` HINGGA `000011`.** Draf ini dibuat untuk persiapan arsitektur keamanan offline dan memerlukan otorisasi penerapan staging terpisah.
2. **Tidak Ada Klaim Validitas Data Historis:** Draf mutasi ini dirancang membatasi penulisan pada admin aplikasi dan jalur maintenance SQL sah, dengan penegakan runtime masih perlu pengujian terpisah. Migrasi ini tidak membuktikan keaslian atau keabsahan sertifikat yang sudah ada di database saat ini.
3. **Tahap Selanjutnya — Public Certificate & Portfolio DTO:** Fondasi mutasi sertifikat sudah diterima lokal. Berikutnya bahas SATU lingkup DTO verifikasi sertifikat publik minimal, sebelum pekerjaan portfolio dengan bukti opt-in eksplisit pemilik dan penangguhan admin yang tidak bisa diubah pemilik untuk melewatinya. Keputusan privasi sudah disepakati, tidak perlu ditanyakan ulang. Implementasi DTO/consent/SELECT belum dimulai, bukan otomatis selesai oleh000011; jangan memperluas raw elevated joins. Data historis tetap belum disertifikasi, storage/PDF dan log pencabutan/kelayakan/atomisitas serta runtime/rollout terpisah.
