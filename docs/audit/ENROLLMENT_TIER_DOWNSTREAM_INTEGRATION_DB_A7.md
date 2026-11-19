# DB-A7 — Integrasi Sumber Hilir dan Dependensi Enrollment Tier (000005–000006)

**Status: SUBMITTED / AWAITING COORDINATOR REVIEW / NOT ENGINE-VALIDATED / BLOCKED FOR APPLY.**

**Semua SQL dalam draf migrasi tetap DRAFT / JANGAN DIJALANKAN.** Tidak ada eksekusi SQL engine, parser eksternal, dry-run, koneksi staging/produksi, modifikasi database, atau pembukaan gerbang penerapan (deployment gate).

---

## 1. Tujuan dan Batasan Lingkup

Pekerjaan DB-A7 dibatasi secara ketat pada **integrasi kontrak sumber lokal dan pengujian hilir (downstream tests)** setelah penguatan sumber migrasi enrollment 000005 dan 000006 (paket DB-A6 yang telah diselesaikan pada sumber lokal).

- **Bukan penulisan ulang backend (no backend rewrite):** Tidak ada modifikasi kode aplikasi Next.js, Data Access Layer (DAL), antarmuka pengguna (UI), Server Actions, skrip generator baseline, fixtures, maupun draf SQL yang telah dibekukan.
- **Bukan pengujian database engine:** Seluruh verifikasi dilakukan secara leksikal dan struktural murni offline menggunakan pustaka standar Python dan Node test runner, tanpa parser AST SQL generik dan tanpa simulator hak akses runtime.
- **Atribusi Snapshot Baseline (352 Berkas Terpilih):**
  - 343 berkas terpilih tetap utuh (untouched).
  - 2 dokumen koordinasi diperbarui oleh koordinator/agen utama (`docs/audit/PROGRES_KEAMANAN_MARKETING_CHECKPOINT.md` dan `docs/audit/PROMPT_LANJUT_KEAMANAN_MARKETING.md`).
  - 7 berkas allowlist coder:
    1. `tests/verify_batch_mentor_mutation_migration.py` (FROZEN pasca revisi 1; pin SHA migrasi 5 & 6, deskripsi kohort)
    2. `tests/verify_certificate_mutation_migration.py` (FROZEN pasca revisi 1; pin SHA migrasi 5 & 6, deskripsi kohort)
    3. `tests/verify_chat_access_isolation.py` (FROZEN pasca revisi 1; pin SHA migrasi 5 & 6, deskripsi kohort)
    4. `tests/verify_chat_membership_mutation_migration.py` (FROZEN pasca revisi 1; pin SHA migrasi 5 & 6, deskripsi kohort)
    5. `tests/verify_enrollment_read_isolation.py` (FROZEN pasca revisi 1; pin SHA migrasi 5 & 6, deskripsi kohort)
    6. `tests/test_enrollment_tier_downstream_integration.py` (berkas baru: validator kontrak wilayah leksikal dan suite uji mutasi in-memory)
    7. `docs/audit/ENROLLMENT_TIER_DOWNSTREAM_INTEGRATION_DB_A7.md` (berkas baru: laporan audit ini)
- Tidak ada berkas di luar daftar tersebut yang dibuat atau dimodifikasi. Berkas draf migrasi SQL 000005 sampai 000012 tetap berada dalam status beku (frozen).

---

## 2. Kegagalan Baseline Sebelum Pekerjaan (Before Failures)

Sebelum perubahan dilakukan pada sesi DB-A7, pengujian independen terhadap 5 suite uji hilir mendeteksi **tepat 10 kegagalan subTest** (2 kegagalan per berkas), seluruhnya disebabkan oleh pin SHA-256 migrasi 000005 dan 000006 yang masih merujuk pada hash lama sebelum penguatan DB-A6:

1. `tests/verify_batch_mentor_mutation_migration.py`: 14 metode uji, **2 FAIL** (`test_14` subTest migrasi 5 dan 6).
2. `tests/verify_certificate_mutation_migration.py`: 14 metode uji, **2 FAIL** (`test_14` subTest migrasi 5 dan 6).
3. `tests/verify_chat_access_isolation.py`: 11 metode uji, **2 FAIL** (`test_10` subTest migrasi 5 dan 6).
4. `tests/verify_chat_membership_mutation_migration.py`: 10 metode uji, **2 FAIL** (`test_09` subTest migrasi 5 dan 6).
5. `tests/verify_enrollment_read_isolation.py`: 12 metode uji, **2 FAIL** (`test_11` subTest migrasi 5 dan 6).

Nilai lama yang memicu mismatch:
- Migrasi 5 lama: `af3e3866e149a902bac6a24df28bd5a218e3259bd62239f63fe97417b8efb848`
- Migrasi 6 lama: `cc9611a16a44e3dcf1020f3c743f738934b9ff1c3c8d4cb895c782857003eb3c`

Semua pengujian struktural, deparse policies, helper checks, privileges assertions, dan application code assertions di kelima suite tersebut berada dalam status PASS. Log kegagalan awal tersimpan di `/tmp/e17-db-a7-before-verify_*.log`.

---

## 3. Tabel SHA Predecessor yang Direview dan Immutability Pins

Pin digest pada kelima skrip diperbarui dengan membedakan secara jujur antara **pin tak berubah (immutable pins)** dan **kohort pendahulu yang direview (reviewed predecessor cohort)**.

| Berkas Migrasi | Status Pin | SHA-256 |
|---|---|---|
| `20261019000001_marketing_security_phase1.sql` | Immutable (Phase 1) | `e36754acfe78167b50ef0fb7df7430d4f10c231c55b1c47b50c8a6b8d1e62cb9` |
| `20261019000002_marketing_rpc_security.sql` | Immutable (Phase 2) | `131b1e4909c155e8fdc4862a7df0da7745f21189555ced6ca343d45a7e46fd19` |
| `20261019000003_signup_role_and_crm_security.sql` | Immutable (Phase 3) | `ae38e379b7531b4cfe2a8a4b547da7aacefcacd113d58c62635b08c8ed97c649` |
| `20261019000003_signup_role_and_crm_s ecurity.sql` | Immutable (Typo 0-byte) | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` (0 bytes) |
| `20261019000004_checkout_buyer_write_security.sql` | Immutable (Phase 4A) | `534a9574e6d6f1accab3df96aacac0ccbbbceba0f6d0d88b958b6042fc9addd1` |
| `20261019000005_enrollment_mutation_security.sql` | **Reviewed (DB-A6)** | `250340d014d21a9a1a39bd1913f80b0f2b29297c907af52beb7440e984a304dc` |
| `20261019000006_explicit_enrollment_tier.sql` | **Reviewed (DB-A6)** | `8f053ce968db13a0e9dfc89b4c22f8b0510834fbc59990d46c4af8b5f518c1f7` |
| `20261019000007_batch_mentor_mutation_security.sql` | Immutable (Phase 4C-1) | `97a4ccc32c3abffaae79a6d8c20c91c0ff17fea8a4df1760b1ebe4be42797175` |
| `20261019000008_enrollment_read_isolation.sql` | Immutable (Phase 4C-2) | `7b6e33f75458218af5958425c375b2a4e2c4a1013b4a092447618676cc5baea6` |
| `20261019000009_chat_membership_mutation_security.sql` | Immutable (Phase 4C-3A) | `4b7b441ed6ff86454a6ed788745e1d3de0998265da7a92e0b68abaa005fd4b31` |
| `20261019000010_chat_access_isolation.sql` | Immutable (Phase 4C-3B) | `a90d2e14f21ceef8a22623b393f3ec37a38303530941a3f0a47dad46802b1517` |

Tiga body PL/pgSQL pada migrasi 5 dan 6 konsisten secara MD5 (LF normalized):
- `public.guard_enrollment_mutation()`: `39feb36cab3f2aba619ff45e0a9554d8`
- `public.guard_enrollment_tier_required()`: `7e66d86712299558f0e9a4b66ab34137`
- `public.set_enrollment_tier(uuid, text)`: `bf3dc573603ddd86eee1a548ac247b07`

**Catatan teknis:** Konsistensi MD5 body PL/pgSQL adalah pemeriksaan integritas struktural, bukan bukti kesetaraan semantik penuh, bukti byte identik seluruh DDL/owner/grant, atau bukti eksekusi runtime.

Nama metode dan komentar uji pada kelima berkas diperbarui dari frasa yang menyesatkan (`untouched`) menjadi penamaan yang jujur (`reviewed_predecessor_cohort_and_typo`), mencatat bahwa migrasi 5 dan 6 telah diperkuat pada paket DB-A6.

---

## 4. Matriks Dependensi dan Kontrak Producer / Consumer

Pemeriksaan leksikal/struktural memetakan korespondensi sumber antara migrasi 5 dan 6 dengan konsumen hilir:

### 4.1 Batch Mentor Mutation (Migrasi 000007 / Phase 4C-1)
- **Target:** Pengamanan mutasi relasi `batch_mentors` (INSERT, UPDATE, DELETE).
- **Hubungan graf penerapan (Rollout graph):** Independen terhadap migrasi 5 dan 6. Migrasi 000007 hanya mensyaratkan helper fase 3 (`app_is_admin()` dan `guard_users_role()`).
- **Hubungan pengujian:** Menguji pin hash migrasi 1–6 semata-mata sebagai pemeriksaan integritas kohort repositori, bukan bukti ketergantungan DDL runtime.

### 4.2 Enrollment Read Isolation (Migrasi 000008 / Phase 4C-2)
- **Target:** Isolasi pembacaan tabel `enrollments` dan pembentukan helper `public.app_is_assigned_mentor(uuid)`.
- **Hubungan graf penerapan:** Mensyaratkan fondasi 000005, 000006, dan 000007:
  - Memeriksa keberadaan kolom `tier` bertipe `text` pada `enrollments` (dibuat pada 000006).
  - Memeriksa kebijakan mutasi admin pada `enrollments` (`enrollments_admin_insert`, `_update`, `_delete`). Precheck 000008 menggunakan normalisasi `replace(public.app_is_admin -> app_is_admin)` sehingga kompatibel dengan spelling eksplisit DB-A6.
  - Memeriksa exact 4 guards pada katalog:
    1. `guard_users_role_trg` pada `users` (tgtype 23, definer true)
    2. `guard_enrollment_mutation_trg` pada `enrollments` (tgtype 31, definer true)
    3. `guard_enrollment_tier_required_trg` pada `enrollments` (tgtype 23, definer false / SECURITY INVOKER)
    4. `guard_batch_mentor_mutation_trg` pada `batch_mentors` (tgtype 31, definer true)
- **Dampak pembacaan:** Kebijakan broad SELECT warisan pada baseline bernama tepat **`Allow select for authenticated users`** dengan predikat `app_is_lms_member()` (atau `public.app_is_lms_member()`). Predikat ini **bukan owner-only**; setiap pengguna terautentikasi yang berstatus anggota LMS dapat membaca baris enrollment siapa pun. Migrasi 000008 adalah fase yang **mengganti** kebijakan broad SELECT warisan tersebut dengan `enrollments_scoped_select` (`user_id = auth.uid() OR public.app_is_admin() OR public.app_is_assigned_mentor(batch_id)`). Sebelum 000008 diterapkan, broad SELECT tetap aktif pada migrasi 5 dan 6.

### 4.3 Chat Membership Mutation (Migrasi 000009 / Phase 4C-3A)
- **Target:** Pengamanan keanggotaan chat dan RPC atomik kontak langsung `public.get_or_create_direct_chat_room(uuid)`.
- **Hubungan graf penerapan:** Mensyaratkan 000005, 000006, 000007, dan 000008.
- **Kontrak tier dan status kontak:**
  - **Kontak sesama siswa (peer-to-peer):** Wajib memenuhi kesamaan kelas (`e2.batch_id = e1.batch_id`), status aktif (`status = 'aktif'`), dan tier kanonikal (`tier IN ('expert', 'complete', 'bootcamp')`) pada kedua belah pihak.
  - **Kontak siswa dengan mentor:** Siswa wajib memiliki enrollment aktif dengan tier kanonikal. Mentor divalidasi secara independen melalui penugasan kelas di tabel `batch_mentors` (`bm.mentor_id` dan `mu.role = 'mentor'`). Mentor **tidak memiliki baris enrollment** dan **tidak memiliki tier enrollment**, sehingga tidak ada persyaratan 'mentor aktif' pada tabel enrollment.
  - Siswa dengan tier NULL (baris historis belum terverifikasi) ditolak secara fail-closed dari pembuatan kontak chat langsung.
  - Tier `junior` adalah hak akses video marketing dan tidak memiliki hak kontak chat LMS.

### 4.4 Chat Access Isolation (Migrasi 000010 / Phase 4C-3B)
- **Target:** Isolasi pesan dan ruang obrolan via helper `public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)`.
- **Hubungan graf penerapan:** Mensyaratkan seluruh fondasi sebelumnya (000005–000009).
- **Pembedaan Write vs Historical Read:**
  - **Penulisan pesan (`p_for_write = true`):** Memerlukan pendaftaran aktif (`status = 'aktif'`) dan tier kanonikal (`tier IN ('expert', 'complete', 'bootcamp')`) pada kelas terkait, atau mentor aktif yang ditugaskan pada batch tersebut.
  - **Pembacaan pesan (`p_for_write = false`):** Mengizinkan akses riwayat obrolan kelas bagi siswa dengan tier kanonikal meskipun pendaftaran sudah non-aktif (`tier IN ('expert', 'complete', 'bootcamp')` tanpa mewajibkan `status = 'aktif'`). Namun siswa dengan tier NULL tetap dilarang mengakses pesan.
  - **Batch isolation:** Ruang obrolan grup terisolasi per `batch_id` yang valid; join sesama siswa di direct room wajib mengikat `e2.batch_id = e1.batch_id`.

### 4.5 Certificate Mutation Security (Migrasi 000011 / Phase 4C-4A)
- **Target:** Pengamanan mutasi sertifikat (`certificates`).
- **Hubungan graf penerapan:** Merupakan **kohort terpisah (separate cohort)** dari migrasi 5–10:
  - Mengikat integritas skema certificates melalui 11 kolom, 6 constraints (termasuk FK `certificates_enrollment_id_fkey` menuju `enrollments(id)` dan `certificates_revoked_by_fkey` menuju `users(id)`).
  - Memverifikasi tabel `certificates`, `enrollments`, dan `users` dimiliki oleh `postgres` dengan RLS aktif tanpa FORCE.
  - Memeriksa hak bypass RLS pada `service_role` dan pencabutan hak DML publik/anon.
  - Memeriksa guard pengguna fase 3 (`guard_users_role_trg` pada `users`) dan helper admin `public.app_is_admin()`.
  - Tidak memeriksa atau mewajibkan kolom `tier`, trigger tier, maupun isolasi pembacaan chat/enrollment.
  - Pin migrasi 1–10 pada berkas uji sertifikat merupakan pengujian integritas pohon repositori, bukan persyaratan urutan penerapan berurutan di mesin database.

---

## 5. Yang Diubah DB-A6 versus Aspek yang Tidak Berubah

- **Yang Diubah pada DB-A6:**
  1. *Upfront Locks:* ACCESS EXCLUSIVE pada enrollments, SHARE ROW EXCLUSIVE pada users dan audit_logs, menggunakan NOWAIT dan timeout lokal 5 detik.
  2. *Type Safety Gate:* Verifikasi fungsi output katalog hanya memakai modul bahasa `internal` atau `c` sebelum fungsi deparsing dipanggil.
  3. *Deparser & Visibility:* Penyebutan spelling qualified `public.app_is_admin()` dan `public.app_is_lms_member()` di bawah `SET LOCAL search_path = pg_catalog`.
  4. *Diagnostik & Preflight:* Struktur satu query WITH/SELECT dengan 10 metrik terproteksi per baris dan catalog-only preflight payload JSONB.
- **Yang TETAP TIDAK BERUBAH:**
  1. *Semantik Kebijakan Mutasi:* authenticated admin session writes tetap dipertahankan.
  2. *Body Fungsi PL/pgSQL:* Tiga body LF (`guard_enrollment_mutation`, `guard_enrollment_tier_required`, `set_enrollment_tier`) identik secara MD5 dengan hash yang disetujui.
  3. *Tanda Terima RPC (Receipt):* Format kembalian `public.set_enrollment_tier(uuid, text)` tetap `jsonb` dengan tepat 5 atribut: `enrollment_id`, `batch_id`, `old_tier`, `new_tier`, `changed`.
  4. *Lifecycle Tier Kanonikal:* Nilai yang sah hanya `expert`, `complete`, `bootcamp`. Baris lama tetap SQL NULL tanpa default, tanpa promosi, dan tanpa backfill massal.
  5. *Broad SELECT Residual:* Kebijakan broad SELECT `Allow select for authenticated users` dengan predikat `app_is_lms_member()` TIDAK DIUBAH oleh migrasi 5 maupun 6; isolasi pembacaan baru dilakukan oleh migrasi 8.

---

## 6. Batasan Fixture dan Lima Kasus BLOCKED_SETUP

- **Penolakan Fixture Tanpa Tier (Tierless Fixture):**
  Setelah migrasi 000006, trigger `guard_enrollment_tier_required` menolak setiap operasi `INSERT` pada tabel `enrollments` yang memiliki kolom `tier` bernilai `NULL` dengan error kode `23514`. Fixture lama yang menyisipkan enrollment tanpa menyertakan kolom tier kanonikal tidak lagi dapat diterapkan.
- **Lima Kasus Skenario BLOCKED_SETUP Aktual (Berdasarkan `docs/audit/security_fixture_plan.json`):**
  1. `SCEN-000006-07` (`legacy_pre_000006`): UPDATE pada baris enrollment lama bernilai NULL tanpa mengubah tier harus mempertahankan nilai NULL; terblokir karena enrollment NULL pra-000006 tidak dapat di-seed di bawah trigger 000006 yang aktif tanpa prosedur setup terpisah.
  2. `SCEN-000006-08` (`legacy_pre_000006`): Panggilan admin `set_enrollment_tier` untuk mempromosikan enrollment lama NULL ke bootcamp dengan pencatatan audit log; terblokir karena bergantung pada seeding baris enrollment NULL pra-000006.
  3. `SCEN-000006-09` (`audit_fault_injection`): Transaksi perubahan tier wajib rollback total jika penyisipan ke `audit_logs` gagal; terblokir karena memerlukan harness injeksi kegagalan (fault injection) yang tidak dapat dijalankan dalam mode read-only planning.
  4. `SCEN-000010-04` (`malformed_room`): Akses obrolan langsung wajib fail-closed jika room direct memiliki jumlah peserta selain tepat 2; terblokir karena memerlukan setup ruang obrolan malformed via DML service terpercaya tanpa melemahkan constraint chat baseline.
  5. `SCEN-000010-05` (`cross_batch_membership`): Siswa dari Batch 201 mencoba mengirim pesan di ruang obrolan grup Batch 101; terblokir karena memerlukan penyisipan peserta lintas-batch yang direncanakan secara terpisah untuk menguji batas enrollment kelas di luar pemeriksaan keanggotaan room.
- **Residual Risiko Umum (Terpisah dari Kasus Fixture):**
  Belum ada validasi eksekusi engine PostgreSQL 17 riil; broad SELECT tetap ada sampai migrasi 8; endpoint elevated legacy di luar RPC belum diamankan; transaksi RPC terbatas pada update tier dan audit SQL lokal; status transaksi commit yang terputus (lost receipt) tetap UNKNOWN.

---

## 7. Pengujian yang Dijalankan Sebenarnya

Seluruh perintah dijalankan secara eksplisit dan mandiri dalam lingkungan offline lokal:

| Perintah Pengujian | Hasil | Detail Metode / Log |
|---|---|---|
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_batch_mentor_mutation_migration.py` | **14 PASS** | 14 metode uji (0.063s); log `/tmp/e17-db-a7-coder-batch_mentor.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_certificate_mutation_migration.py` | **14 PASS** | 14 metode uji (0.093s); log `/tmp/e17-db-a7-coder-certificate.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_chat_access_isolation.py` | **11 PASS** | 11 metode uji (0.103s); log `/tmp/e17-db-a7-coder-chat_access.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_chat_membership_mutation_migration.py` | **10 PASS** | 10 metode uji (0.211s); log `/tmp/e17-db-a7-coder-chat_membership.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_enrollment_read_isolation.py` | **12 PASS** | 12 metode uji (0.077s); log `/tmp/e17-db-a7-coder-enrollment_read.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/test_enrollment_tier_downstream_integration.py` | **10 PASS** | 10 metode uji (0.866s); log `/tmp/e17-db-a7-coder-integration.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 /tmp/e17-db-a7-review1-probes.py` | **16 PASS** | 16 probe koordinator (1 baseline + 1 harmless doc + 14 unsafe mutants); 1.603s |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_enrollment_mutation_migration.py` | **17 PASS** | 17 metode uji (0.136s); log `/tmp/e17-db-a7-coder-regression-mutation.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_explicit_enrollment_tier_migration.py` | **16 PASS** | 16 metode uji (0.154s); log `/tmp/e17-db-a7-coder-regression-tier.log` |
| `node --test tests/enrollment-tier-preflight.test.cjs tests/enrollment-tier-action.test.cjs` | **90 PASS** | 90 entri uji (5 DB-A6 top-level + 66 mutasi preflight katalog + 19 action mock; 2,351ms); log `/tmp/e17-db-a7-coder-regression-node.log` |

**Total pengujian yang dieksekusi:** 61 metode hilir + 10 metode integrasi + 16 probe koordinator + 33 metode regresi DB-A6 Python + 90 entri regresi Node = **210 uji offline PASS, 0 failed, 0 skipped, 0 cancelled**.

Suite integrasi `tests/test_enrollment_tier_downstream_integration.py` menggunakan inspeksi wilayah leksikal terikat:
1. `test_01_baseline_source_bundle_passes_all_contracts`: Verifikasi bundel sumber aktual repositori lulus seluruh 8 kontrak.
2. `test_02_harmless_whitespace_and_inline_comments_pass`: Kontrol positif; komentar inline di antara token dan variasi spasi tidak menggagalkan pemeriksaan struktural.
3. `test_03_mutant_canonical_tier_violations_rejected`: Menolak penambahan tier `junior`, penambahan `DEFAULT`, penonaktifan conjunct guard tier (`AND false`), atau pembukaan bypass `tier IS NULL` pada obrolan.
4. `test_04_mutant_mutation_policy_and_select_lifecycle_rejected`: Menolak pengubahan WITH CHECK insert menjadi `true`, penggantian USING scoped select menjadi `true`, atau penghapusan prematur kebijakan SELECT sebelum migrasi 8.
5. `test_05_mutant_trigger_signatures_and_modes_rejected`: Menolak pengikatan trigger mutasi atau tier ke fungsi yang salah (`guard_users_role`), kesalahan signature guard konsumen, atau kesalahan bit `tgtype` (31 vs 23).
6. `test_06_mutant_rpc_receipt_alterations_rejected`: Menolak penambahan atribut ekstra pada tanda terima RPC, pengubahan nama field pada salah satu branch (`state` vs `changed`), atau penelanan eksepsi.
7. `test_07_mutant_scoped_select_and_mentor_helper_rejected`: Menolak penghapusan pengikatan batch (`bm.batch_id = $1`) pada helper mentor atau pengubahan role yang disyaratkan (`mentor` menjadi `siswa`).
8. `test_08_mutant_chat_write_vs_historical_read_and_joins_rejected`: Menolak penghilangan pengikatan batch (`e2.batch_id = e1.batch_id`) pada peer join direct room obrolan di migrasi 9 maupun 10.
9. `test_09_mutant_certificate_decoupling_violations_rejected`: Menolak pembuatan ketergantungan semu kolom tier pada sertifikat atau penghapusan pemeriksaan FK ke enrollments.
10. `test_10_rollout_graph_and_test_pin_cohort_distinction`: Memverifikasi graf ketergantungan nyata vs pemisahan kohort pengujian integritas repositori.

---

## 8. Batasan Sumber dan Residual Hilir (Residuals)

Meskipun migrasi 000005 dan 000006 telah melalui penguatan sumber pada DB-A6, draf migrasi hilir 000007, 000008, 000009, 000010, dan 000011 **masih memiliki karakteristik lama**:
- Memeriksa `pg_policies` menggunakan pembandingan string ekspresi sederhana dan `regexp_replace`, belum memakai gate keselamatan tipe/typmod katalog sebelum deparse.
- Pola per-row `bool_and(COALESCE(cond, false))` melindungi evaluasi nilai NULL per baris dengan memetakannya ke false. Namun jika relasi agregat kosong (cardinality 0), fungsi agregat `bool_and` menghasilkan nilai SQL NULL. Hal ini membedakan penanganan nilai NULL per baris dari isu kardinalitas/missing relasi agregat.
- Evaluasi policy di 000007, 000008, dan 000009 tidak menetapkan `SET LOCAL search_path = pg_catalog`, melainkan mengandalkan string replacement.
- **Karakteristik hilir ini berstatus UNREVIEWED RESIDUALS.** Sesuai batasan lingkup, berkas draf SQL hilir tersebut tidak diubah pada paket DB-A7 ini. Tidak ada klaim bahwa draf migrasi hilir tersebut telah bebas dari risiko sintaks PostgreSQL 17 atau siap diterapkan langsung.

---

## 9. Status Kesiapan Penerapan

**KESIMPULAN: BLOCKED FOR APPLY.**

Pekerjaan DB-A7 ini menyelesaikan penyelarasan uji lokal hilir dan pembuktian kontrak sumber antar-artefak secara offline. Namun:
- Tidak ada otorisasi eksekusi database nyata.
- Tidak ada klaim bahwa seluruh fungsi backend aplikasi telah terintegrasi penuh atau siap produksi.
- Seluruh SQL draf tetap berstatus DRAFT dan dilarang dijalankan tanpa review arsitektur dan persetujuan operasional staging/produksi terpisah.
