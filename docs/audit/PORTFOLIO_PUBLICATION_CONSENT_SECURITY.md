# Fase 4C-4C1 — Fondasi Persetujuan & Moderasi Publikasi Portofolio (Portfolio Publication Consent & Moderation Database Foundation)

## Status dan Atribusi

**Diterima koordinator OpenAI sebagai draf lokal terbatas Fase 4C-4C1 setelah peninjauan dan verifikasi independen final.** Seluruh implementasi SQL/diagnostik/tes oleh `coder-portfolio-publication-consent`, model `nine-router/pi`. OpenAI meninjau, mengulang pengujian dan memperbarui dokumentasi; tidak mengedit SQL/tes langsung. Tidak ada subagen aktif. Draf ini belum diterapkan ke PostgreSQL, belum diuji runtime DB, bukan seluruh backend aman, dan bukan izin mengeksekusi migrasi atau rollout. Tahap ini berfokus secara eksklusif pada **fondasi keamanan tingkat basis data** (PostgreSQL 17+) untuk persetujuan publikasi oleh pemilik portofolio (*owner publication opt-in*) serta moderasi oleh admin (*admin moderation switch*). OpenAI mengoordinasikan lingkup, meninjau rancangan, menguji ulang, dan memperbarui dokumentasi. Tidak ada subagen aktif atau delegasi CLI tambahan. Draf ini berstatus **DRAF LOKAL BELUM DIEKSEKUSI (NOT APPLIED)**; tidak ada eksekusi SQL runtime, engine/parser SQL, koneksi database langsung, maupun pembacaan credential/.env.

- **Status Penerapan Migrasi:** Migrasi `20261019000001` hingga `20261019000003` dilaporkan telah diterapkan pada lingkungan staging 17.11 oleh pengguna pada fase sebelumnya. Migrasi `20261019000004` hingga `20261019000011` berstatus **DRAF LOKAL BELUM DIEKSEKUSI**. Migrasi baru `20261019000012_portfolio_publication_consent.sql` juga berstatus **DRAF LOKAL BELUM DIEKSEKUSI** dan **TIDAK** menjadi izin untuk menjalankan migrasi atau rollout.
- **Integritas Working Tree & Snapshot:** Dari 301 berkas yang tercatat dalam manifest snapshot (`/tmp/e17-portfolio-consent-before.51z8nooy`), tepat 299 berkas berstatus **100% IDENTIK**, tepat 2 berkas milik koordinator diperbarui (`PROGRES_KEAMANAN_MARKETING_CHECKPOINT.md` dan `PROMPT_LANJUT_KEAMANAN_MARKETING.md`), 0 berkas hilang, serta tepat **4 artefak baru** ditambahkan sesuai allowlist ketat coder.
- **Keputusan Privasi Pengguna (Telah Disetujui Sebelumnya):**
  1. Data portofolio yang dapat dipublikasikan HANYA: Nama Lengkap (`full_name`), Tagline (`tagline`), Bio (`bio`), dan Daftar Sertifikat Valid (`certificates` berstatus `'valid'`). Data kontak (email, nomor telepon, domisili, tanggal lahir, institusi) dan nilai/tugas LMS internal TIDAK BOLEH dipublikasikan.
  2. Publikasi memerlukan **opt-in eksplisit oleh pemilik akun** (*owner publication opt-in*).
  3. Menghormati suspensi oleh admin (*admin moderation suspension*). Jika admin menangguhkan portofolio, portofolio otomatis menjadi privat tanpa membatalkan hak pemilik untuk menarik persetujuan.
  4. Nilai legacy `users.portfolio_status DEFAULT true` adalah sakelar moderasi admin lama dan **BUKAN** persetujuan publikasi dari pengguna.
  5. **TIDAK ADA backfill persetujuan otomatis** atau auto-publikasi massal terhadap pengguna lama. Tabel persetujuan baru berstatus awal kosong (*fresh empty table*).

---

## Lingkup dan Empat Artefak Baru

Sesuai instruksi dan batasan ketat tugas, implementasi ini HANYA menambahkan **EMPAT berkas baru** tanpa mengubah file aplikasi Next.js, komponen UI, server actions, skrip pengujian lama, maupun konfigurasi:

1. `supabase/migrations/20261019000012_portfolio_publication_consent.sql` — DDL atomik migrasi PostgreSQL 17+ (precheck, table creation, RLS, ACL tightening, row guard trigger, self RPC, admin RPC, postcheck).
2. `docs/audit/verify_portfolio_publication_consent.sql` — Satu kueri metadata read-only tunggal dengan **20 metrik unik** yang tahan kegagalan objek katalog (*fail-closed catalog-safe OID checks*).
3. `tests/verify_portfolio_publication_consent.py` — **14 tes leksikal/struktural offline** berbasis Python `unittest` tanpa pemanggilan database atau parser runtime.
4. `docs/audit/PORTFOLIO_PUBLICATION_CONSENT_SECURITY.md` — Dokumen audit komprehensif ini.

---

## Analisis Skema Database & Dependensi Eksisting

### 1. Tabel `public.users` (Tabel Eksisting)
Berdasarkan `docs/staging/01_public_schema_baseline.sql` dan migrasi 000003:
- **14 Kolom:** `id` (uuid PK), `email`, `full_name`, `role` (public.user_role nullable, default NULL setelah migrasi 000003), `avatar_url`, `created_at`, `username`, `tagline`, `bio`, `portfolio_status` (boolean nullable DEFAULT true), `phone`, `domicile`, `birth_date`, `institution`.
- **Peran Kolom `portfolio_status`:** Kolom ini dipertahankan sebagai **sakelar moderasi admin** (*admin moderation switch*). Nilai default `true` lama tidak diubah agar kompatibel dengan sistem registrasi awal, namun `true` pada kolom ini **BUKAN** bukti persetujuan pemilik.
- **6 Kebijakan RLS Baseline:**
  1. `users_delete_admin` (DELETE TO authenticated USING app_is_admin)
  2. `users_insert_own_or_admin` (INSERT TO authenticated WITH CHECK app_is_admin OR id=auth.uid AND role IS NULL)
  3. `users_select_own` (SELECT TO authenticated USING id=auth.uid)
  4. `users_select_staff` (SELECT TO authenticated USING app_my_role IN ('admin', 'mentor'))
  5. `users_update_admin` (UPDATE TO authenticated USING app_is_admin WITH CHECK app_is_admin)
  6. `users_update_own` (UPDATE TO authenticated USING id=auth.uid WITH CHECK id=auth.uid AND role IS NOT DISTINCT FROM app_my_role)
- **Trigger Guard Eksisting:** `guard_users_role_trg` terpasang `BEFORE INSERT OR UPDATE` memanggil `guard_users_role()` untuk mengamankan mutasi kolom `role`.

### 2. Inventori Kode Pembaca/Penulis Portofolio Eksisting (Read-Only Inventory)
Pemeriksaan menyeluruh pada source tree menunjukkan status implementasi saat ini:
- **`src/app/(lms)/(dashboard)/profile/page.tsx`:** Tab *"Portofolio Publik"* mengelola preferensi menggunakan local React state mock (`isPublic: true`, `slug`, `showGrades: true`, dll.). Fungsi `handleSave` pada halaman ini **HANYA** memperbarui kolom identitas dasar pengguna (`full_name`, `phone`, `domicile`, `birth_date`, `institution`) pada tabel `users`, dan sama sekali tidak menyentuh kolom `portfolio_status` maupun tabel persetujuan.
- **`src/app/(lms)/(dashboard)/admin/students/page.tsx`:** Tombol *"Simpan Portofolio"* pada slideover detail siswa memanggil fungsi `handleSavePortfolio` yang hanya merupakan simulasi client-side (`await new Promise(r => setTimeout(r, 1000))`) tanpa kueri SQL mutasi basis data.
- **`src/app/[locale]/(marketing)/portfolio/[username]/page.tsx`:** Halaman portofolio publik marketing saat ini melakukan kueri langsung `users.portfolio_status` dan melakukan fallback ke `MOCK_PROFILES`. Halaman ini **BELUM TERKONEKSI** ke tabel persetujuan baru dan **TETAP BERSTATUS UNSAFE** sampai patch DTO publik minimal diimplementasikan.
- **`src/app/(lms)/(dashboard)/siswa/portfolio/actions.ts` & `src/app/(lms)/(dashboard)/admin/portfolios/actions.ts`:** Mengelola entitas proyek portofolio siswa pada tabel `public.portfolios` (`title`, `description`, `project_url`, `status: draft|pending|validated|rejected`, `is_showcase`), bukan persetujuan publikasi profil pengguna.
- **Kolom `bnsp_progress.portfolio_status`:** Merupakan status kemajuan tugas portofolio BNSP, bukan boolean moderasi profil `users.portfolio_status`. Keduanya terisolasi secara semantik.

---

## Arsitektur Fondasi Keamanan Database (Migrasi 000012)

### 1. Tabel Baru: `public.portfolio_publication_consents`
Tabel ini ditempatkan pada skema `public` (tetapi sama sekali **bukan public read**):
- **Tepat 6 Kolom:**
  1. `user_id uuid NOT NULL`: Foreign Key ke `public.users(id)` ON DELETE CASCADE ON UPDATE NO ACTION MATCH SIMPLE (kode `confmatchtype = 's'`), validated, nondeferrable. Berfungsi ganda sebagai Primary Key (`portfolio_publication_consents_pkey`).
  2. `owner_opt_in boolean NOT NULL DEFAULT false`: Sakelar persetujuan eksplisit pemilik akun. Default awal `false` (gagal aman).
  3. `consented_at timestamptz NULL`: Waktu pencatatan persetujuan oleh database.
  4. `withdrawn_at timestamptz NULL`: Waktu penarikan persetujuan oleh database.
  5. `consent_version text NULL`: Versi persetujuan yang disetujui (ditetapkan secara internal `'portfolio-public-v1'`).
  6. `updated_at timestamptz NOT NULL DEFAULT now()`: Waktu pembaruan rekaman status persetujuan.
- **Constraint CHECK Deterministik & Anti-Celah SQL 3VL:**
  ```sql
  CONSTRAINT portfolio_publication_consents_state_check CHECK (
    COALESCE(
      (
        owner_opt_in = true
        AND consented_at IS NOT NULL
        AND consent_version = 'portfolio-public-v1'
        AND withdrawn_at IS NULL
      )
      OR
      (
        owner_opt_in = false
        AND (
          (consented_at IS NULL AND consent_version IS NULL)
          OR
          (consented_at IS NOT NULL AND consent_version = 'portfolio-public-v1' AND withdrawn_at IS NOT NULL)
        )
      ),
      false
    )
  )
  ```
  Evaluasi CHECK dibungkus dengan `COALESCE(..., false)` untuk memastikan setiap evaluasi yang menghasilkan NULL/UNKNOWN pada logika 3-nilai SQL akan gagal aman (*fail-closed*).
- **Karakteristik Data:** Tabel ini mencatat **bukti status saat ini (current-state evidence)**, bukan event audit trail historis yang immutable. Sesi pemeliharaan tepercaya (`service_role`) dapat mengoreksi data secara terencana melalui DML langsung.

### 2. Row Level Security (RLS) & Pengetatan Hak Akses (ACL)
- **RLS Diaktifkan:** `ALTER TABLE public.portfolio_publication_consents ENABLE ROW LEVEL SECURITY;`
- **Tepat SATU Kebijakan SELECT:**
  ```sql
  CREATE POLICY portfolio_publication_consents_select ON public.portfolio_publication_consents
    FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND (user_id = auth.uid() OR COALESCE(public.app_is_admin(), false)));
  ```
  Hanya pemilik baris (`user_id = auth.uid()`) atau sesi admin terverifikasi (`app_is_admin() = true`) yang dapat membaca rekaman persetujuan.
- **NOL Kebijakan INSERT/UPDATE/DELETE Browser:** Role `authenticated` dan `anon` tidak memiliki kebijakan mutasi langsung. Pemilik hanya dapat memperbarui persetujuan melalui RPC khusus.
- **Pencabutan Hak Eksplisit (ACL):**
  - Seluruh hak akses tabel dicabut dari `PUBLIC`, `anon`, dan `authenticated`.
  - Hak `SELECT` diberikan kepada `authenticated` agar kebijakan RLS dapat bekerja.
  - Hak `SELECT, INSERT, UPDATE, DELETE` diberikan kepada `service_role` untuk keperluan pemeliharaan sistem terpercaya.
  - Seluruh izin kolom (`INSERT`, `UPDATE`, `REFERENCES`) dicabut dari `PUBLIC`, `anon`, dan `authenticated`.

### 3. Mitigasi Bypass pada Tabel `public.users` & Trigger Guard Baru
- **Pencabutan Hak Berbahaya pada `public.users`:**
  - Hak `TRUNCATE`, `TRIGGER`, `REFERENCES`, dan `MAINTAIN` dicabut dari `PUBLIC`, `anon`, dan `authenticated` baik di level tabel maupun kolom.
  - Mencegah penyerang melewati trigger guard melalui `TRUNCATE TABLE` atau manipulasi trigger.
  - Mempertahankan hak `SELECT, INSERT, UPDATE, DELETE` bagi sesi aplikasi terautentikasi dan admin.
- **Trigger Guard Baru: `public.guard_users_portfolio_moderation()`:**
  - Fungsi PL/pgSQL dengan `SECURITY DEFINER` dan `SET search_path = ''`.
  - Terikat pada trigger `guard_users_portfolio_moderation_trg` (`BEFORE INSERT OR UPDATE ON public.users FOR EACH ROW`, `tgtype = 23`, `tgenabled = 'O'`, tanpa syarat/kondisi kustom).
  - **Evaluasi Otoritas Pemanggil SQL Asli:** Menggunakan `COALESCE(NULLIF(current_setting('role', true), 'none'), session_user)` (bukan `current_user` yang selalu menjadi definer postgres, dan bukan metadata JWT).
  - Konteks tepercaya (`postgres`, `service_role`, `supabase_admin`) dan admin aplikasi terautentikasi (`app_is_admin() = true`) diizinkan memutasi `portfolio_status`.
  - **Penegakan Non-Admin:**
    - `INSERT`: Non-admin HANYA diizinkan menyetel `NEW.portfolio_status IS TRUE` (kompatibel dengan trigger registrasi auth `handle_new_user` di mana nilai default `true` disuntikkan). Jika non-admin menyetel `false` atau `NULL`, transaksi ditolak dengan SQLSTATE `42501`.
    - `UPDATE`: Jika `NEW.portfolio_status IS DISTINCT FROM OLD.portfolio_status`, transaksi ditolak dengan SQLSTATE `42501`. Jika nilai tidak berubah (termasuk nilai lama `false` atau legacy `NULL`), pembaruan profil reguler (nama, bio, telepon) tetap diizinkan.
  - Izin `EXECUTE` fungsi guard dicabut dari `PUBLIC`, `anon`, dan `authenticated`. Trigger berjalan otomatis melalui hak definer tanpa perlu hak execute langsung bagi browser.
  - Trigger lama `guard_users_role_trg` dan fungsi `guard_users_role()` tetap utuh tanpa perubahan byte/source.

### 4. Self RPC: `public.set_my_portfolio_publication_opt_in(p_owner_opt_in boolean)`
Fungsi RPC bagi pengguna terautentikasi untuk mengelola persetujuan publikasi profil mereka sendiri:
- **Spesifikasi:** `RETURNS jsonb`, `SECURITY DEFINER`, `SET search_path = ''`.
- **Identitas Pemanggil:** Diambil secara internal dari `auth.uid()`. Panggilan anon ditolak seketika (SQLSTATE `42501`). Tidak menerima `user_id`, `actor`, `version`, atau timestamp dari klien.
- **Validasi Parameter:** `p_owner_opt_in` tidak boleh `NULL` (SQLSTATE `22023`).
- **Urutan Penguncian Ketat (Lock Order):**
  1. Kunci baris pengguna pada `public.users` dengan `FOR UPDATE`. Jika baris tidak ditemukan, gagal dengan SQLSTATE `P0002`.
  2. Kunci baris persetujuan pada `public.portfolio_publication_consents` dengan `FOR UPDATE`.
- **Penegakan Moderasi Admin:**
  - Jika pengguna meminta opt-in (`p_owner_opt_in IS TRUE`) sementara status moderasi akun `users.portfolio_status IS NOT TRUE` (sedang ditangguhkan oleh admin atau legacy NULL), permintaan ditolak dengan SQLSTATE `42501` (*"Akses ditolak: Portofolio sedang ditangguhkan oleh admin"*). Pengguna dilarang membatalkan suspensi admin secara sepihak.
  - Jika pengguna meminta penarikan persetujuan (`p_owner_opt_in IS FALSE`), permintaan **SELALU DIIZINKAN** meskipun akun dalam kondisi ditangguhkan oleh admin.
- **Penanganan Status Persetujuan:**
  - **Belum Ada Baris:**
    - Jika `p_owner_opt_in = false`: Mengembalikan receipt `changed: false` tanpa membuat baris baru (*privacy default*).
    - Jika `p_owner_opt_in = true`: Memasukkan baris baru dengan `owner_opt_in = true`, `consented_at = now()`, `withdrawn_at = NULL`, `consent_version = 'portfolio-public-v1'`, dan mengembalikan `changed: true`.
  - **Baris Sudah Ada:**
    - Jika status sudah sesuai dengan permintaan konsisten (misal sudah true tanpa penarikan, atau sudah false): Mengembalikan `changed: false` dan **mempertahankan timestamp historis** (no-op).
    - Re-opt-in setelah penarikan: Memperbarui `consented_at = now()`, mereset `withdrawn_at = NULL`, `updated_at = now()`, `changed: true`.
    - Penarikan (withdrawal): Menyetel `owner_opt_in = false`, membubuhkan `withdrawn_at = now()`, `updated_at = now()`, mempertahankan `consented_at` dan `consent_version` lama, `changed: true`.
- **Tanda Terima Minimal:** Mengembalikan objek JSON ringkas: `{"user_id": "...", "owner_opt_in": boolean, "changed": boolean}`. Tidak membocorkan data kontak atau atribut profil pengguna.
- **ACL:** Dicabut dari `PUBLIC`, `anon`, `service_role`; diberikan hanya kepada `authenticated`.

### 5. Admin RPC: `public.set_portfolio_publication_suspension(p_user_id uuid, p_suspended boolean)`
Fungsi RPC bagi admin aplikasi untuk menangguhkan atau memulihkan moderasi portofolio pengguna:
- **Spesifikasi:** `RETURNS jsonb`, `SECURITY DEFINER`, `SET search_path = ''`.
- **Guard Otorisasi:** Memeriksa `auth.uid() IS NOT NULL AND COALESCE(public.app_is_admin(), false)` sebelum melakukan lookup data (SQLSTATE `42501`).
- **Validasi Parameter:** `p_user_id` dan `p_suspended` tidak boleh `NULL` (SQLSTATE `22023`).
- **Kunci Baris:** Mengunci baris target pada `public.users` dengan `FOR UPDATE`. Jika tidak ditemukan, menghasilkan SQLSTATE `P0002`.
- **Mutasi Eksklusif:**
  - Menyetel kolom `users.portfolio_status = NOT p_suspended`.
  - Jika nilai lama sama dengan status target (NULL-safe check), mengembalikan receipt `changed: false` tanpa penulisan ulang.
  - **DILARANG menyentuh tabel `portfolio_publication_consents`**: Admin tidak dapat memalsukan, membuat, atau menghapus persetujuan pemilik. Jika admin memulihkan akun (`p_suspended = false`), akun hanya akan dapat diakses publik kembali JIKA pemilik telah memberikan opt-in aktif sebelumnya.
- **Tanda Terima Minimal:** Mengembalikan objek JSON ringkas: `{"user_id": "...", "suspended": boolean, "changed": boolean}`.
- **ACL:** Dicabut dari `PUBLIC`, `anon`, `service_role`; diberikan hanya kepada `authenticated`.

---

## Gerbang Publik Masa Depan (Future Public Gate Architecture)

Berdasarkan fondasi database yang dibangun pada Fase 4C-4C1, kriteria kelayakan publikasi portofolio di masa depan dirumuskan secara tegas:

```
PUBLIK HANYA JIKA:
  users.portfolio_status IS TRUE
  AND consents.owner_opt_in IS TRUE
  AND consents.consent_version = 'portfolio-public-v1'
  AND consents.consented_at IS NOT NULL
  AND consents.withdrawn_at IS NULL
SELAIN ITU => PRIVAT (FAIL-CLOSED)
```

### Peringatan Keamanan Terhadap Kode Eksisting:
1. **Tabel Persetujuan Bukan DTO Publik:** Data pada tabel `portfolio_publication_consents` dilindungi RLS privat dan tidak boleh diekspos langsung ke browser publik.
2. **Halaman Publik Lama Tetap UNSAFE:** Halaman `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx` saat ini masih melakukan kueri langsung `users.portfolio_status` tanpa memeriksa tabel persetujuan baru. Halaman ini **belum aman** dan **belum terhubung** ke gerbang baru. Pengkabelan antarmuka pengguna (UI) dan DTO publik minimal memerlukan patch tersendiri yang disetujui pengguna pada fase berikutnya.
3. **Pemisahan Domain Portofolio:** Tabel `public.portfolios` (proyek tugas siswa) dan `bnsp_progress.portfolio_status` (status tugas BNSP) tetap terisolasi dan tidak boleh disamakan dengan persetujuan publikasi profil pengguna.

---

## Hasil Pengujian & Verifikasi Offline

Pengujian dijalankan secara menyeluruh tanpa koneksi basis data atau pemanggilan jaringan, memverifikasi struktur SQL, aturan DDL atomik, kontrol akses, dan invarian keamanan.

### 1. Suite Pengujian Unit Node.js (11 File Regresi Eksisting)
Semua 11 berkas pengujian Node.js yang tercantum pada dokumen audit sebelumnya dijalankan menggunakan `node --test`:
```bash
node --test \
  tests/public-certificate-verification.test.cjs \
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
**Hasil:**
- **493 tes lulus (pass)**
- **23 test suites**
- **0 gagal (fail)**
- **0 dilewati (skipped)**
- Waktu eksekusi: ~21.9 detik.
- Log tersimpan pada: `/tmp/e17-portfolio-consent-baseline-node.log`.

### 2. Suite Pengujian Python Struktural (9 Skrip Lama + 1 Skrip Baru)
Semua 10 skrip pengujian offline dijalankan langsung dengan `python3 tests/<name>.py`:
1. `tests/verify_chat_access_isolation.py`: 11 tes (OK)
2. `tests/verify_chat_membership_mutation_migration.py`: 10 tes (OK)
3. `tests/verify_enrollment_read_isolation.py`: 12 tes (OK)
4. `tests/verify_batch_mentor_mutation_migration.py`: 14 tes (OK)
5. `tests/verify_explicit_enrollment_tier_migration.py`: 9 tes (OK)
6. `tests/verify_enrollment_mutation_migration.py`: 10 tes (OK)
7. `tests/verify_checkout_write_migration.py`: 8 tes (OK)
8. `tests/verify_signup_migration.py`: 11 tes (OK)
9. `tests/verify_certificate_mutation_migration.py`: 14 tes (OK)
10. `tests/verify_portfolio_publication_consent.py` *(BARU)*: **14 tes** (OK)

**Total Pengujian Python:**
- **113 tes leksikal/struktural offline lulus 100% (0 gagal, 0 error)**.

### 3. Kueri Diagnostik Metadata (`verify_portfolio_publication_consent.sql`)
Kueri metadata tunggal mendefinisikan **20 metrik unik** yang memvalidasi target perancangan:
1. `consents_table_rls_enabled`
2. `consents_exact_columns_and_types`
3. `consents_exact_constraints_set`
4. `consents_exact_policy_set`
5. `consents_anon_privileges_revoked`
6. `consents_authenticated_select_only`
7. `consents_service_role_dml_preserved`
8. `users_table_rls_and_shape_preserved`
9. `users_exact_policies_preserved`
10. `users_dangerous_privileges_revoked`
11. `users_authenticated_dml_preserved`
12. `users_service_role_dml_preserved`
13. `users_triggers_exact_two_unconditional`
14. `guard_portfolio_moderation_function_hardened`
15. `guard_portfolio_moderation_execute_revoked`
16. `set_my_opt_in_rpc_hardened_and_acl`
17. `set_suspension_rpc_hardened_and_acl`
18. `authority_tables_and_functions_trusted_owners`
19. `service_role_rls_bypass_authority`
20. `browser_sql_roles_not_rls_bypass`

Kueri dirancang fail-closed: setiap objek yang belum ada di target database akan menghasilkan baris evaluasi `actual_value = false` dengan status `FAIL`, tanpa memicu runtime error (*undefined object/relation/function*).

---

## Ringkasan Hash Artefak Baru

Hash SHA-256 untuk keempat berkas baru yang ditambahkan:
- `supabase/migrations/20261019000012_portfolio_publication_consent.sql`: `56359fa6026d91f3afc9273d825ca6a971dd55309eaebb911d7fe7bdbf990435`
- `docs/audit/verify_portfolio_publication_consent.sql`: `8a64649578c3cf2a09f0ef6e0356d6ade3caf1979124c53a58dbea3837814be9`
- `tests/verify_portfolio_publication_consent.py`: `ce2cafff6378cc45556df9d00f7723b9e447ddc86d1a3ad7f2986c587420776b`
- `docs/audit/PORTFOLIO_PUBLICATION_CONSENT_SECURITY.md`: *(Dokumen audit ini)*

---

## Batasan dan Peringatan Keamanan

1. **Bukti Status Terkini (Current-State Evidence), Bukan Audit Trail Historis:** Tabel `portfolio_publication_consents` menyimpan status persetujuan aktif saat ini dan bukti versi/waktu persetujuan. Tabel ini tidak mencatat setiap riwayat klik atau mutasi historis tanpa batas; pemeliharaan database langsung oleh `service_role` dapat mengoreksi data rekaman.
2. **Keterbatasan Pengujian Offline:** Seluruh verifikasi yang dilakukan adalah leksikal, regex, dan analisis struktur teks SQL/kode. Verifikasi ini **bukan** bukti runtime PostgreSQL, bukan bukti berjalannya RLS di server aktif, dan bukan bukti konkurensi langsung pada koneksi jaringan.
3. **Belum Ada Migrasi Aktif atau Rollout:** Migrasi 000012 adalah draf lokal dan **tidak boleh dijalankan** ke basis data staging atau produksi tanpa otorisasi terpisah dan review lanjutan oleh koordinator OpenAI.
4. **Tahap Lanjutan (Next Phase):** Implementasi DTO publik minimal yang memfilter kolom profil secara ketat, penyaringan sertifikat valid, serta perbaikan antarmuka publik (`/portfolio/[username]`) dan pengaturan profil pengguna (`/profile`) merupakan bagian dari fase lanjutan setelah draf fondasi ini diterima.
