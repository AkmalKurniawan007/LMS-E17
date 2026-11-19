# Audit DB-A2: Komparasi Metadata Database Staging vs Sumber & Kompatibilitas Backend

**Status:** `ACCEPTED — OFFLINE SNAPSHOT/SOURCE ANALYSIS ONLY`  
**Sifat Dokumen:** Read-Only Analysis Terbatas — Komparasi Fakta Struktural Metadata Snapshot Staging vs Draf SQL 000004–000012 vs Ekspektasi Kode Sumber Backend  
**Penulis:** `coder-db-a2-comparison` (`coder`, `nine-router/pi`)  
**Batasan Modifikasi Coder:** HANYA laporan ini; tidak mengubah kode aplikasi, draf migrasi, konfigurasi, tes, atau checkpoint koordinasi.
**Review Koordinator:** OpenAI membaca seluruh revisi, memeriksa fakta katalog dan sumber secara independen, serta mengoreksi presisi beberapa kalimat/referensi dan atribusi pada dokumen ini. Checkpoint/prompt diperbarui terpisah oleh koordinator. Tidak ada koreksi kode aplikasi atau SQL pada DB-A2.
**Batas Penerimaan:** Diterima sebagai analisis snapshot dan sumber lokal, bukan kelulusan database/backend, bukti eksploitasi, bukti versi aplikasi terpasang, atau izin migrasi. Seluruh dampak kode lokal di bawah bersyarat: kode tersebut harus benar-benar menargetkan struktur snapshot ini dan mencapai pemanggilan terkait.

---

## 1. Provenance Masukan, Integritas Metadata, dan Batasan Otoritas

### 1.1 Provenance dan Integritas Snapshot
- **Berkas Masukan Tunggal yang Sah:** `/mnt/c/Users/USER/Downloads/staging.json` (Windows: `C:\Users\USER\Downloads\staging.json`).
- **Ukuran Berkas:** `2,940,156` bytes | **SHA-256 Checksum:** `c9b12236657d07c8edf2d4d48e07b4e44bcfba30372654f5b260698c5e7d9637`.
- **Waktu Snapshot (`captured_at`):** `2026-10-28T07:34:47.88447+00:00`.
- **Versi Format & Mesin Server:** Format `1.0.0` | `PostgreSQL 17.11 on x86_64-pc-linux-gnu` (`server_version_num = 170011`).
- **Konteks Sesi Ekstraksi:** `current_database = 'postgres'`, `execution_current_user = 'postgres'`, `execution_session_user = 'postgres'`, `intended_schema_scope = ['public', 'auth', 'storage']`.
- **Status Input CSV(5) Sebelumnya:** Berkas `Supabase Snippet Untitled query (5).csv` (56 records parsial, 2.22 MB) invalid/terpotong. Penyebab kegagalan transport CSV tersebut **TIDAK DAPAT DITENTUKAN SECARA PASTI (UNDETERMINED)**; berkas CSV asli dipertahankan tanpa rekonstruksi spekulatif. File JSON utuh hasil opsi *Copy JSON* ke Notepad UTF-8 ini adalah **satu-satunya masukan metadata valid**.
- **Batasan Identitas Proyek:** Nama basis data `postgres` adalah nama bawaan teknis PostgreSQL dan bukan autentikasi kriptografis identitas proyek Supabase. Pengguna memilih target staging dan telah diminta memverifikasi selektor proyek di UI, tetapi belum ada atestasi operator terpisah yang mengautentikasi muatan ini secara independen.

### 1.2 Rekonsiliasi Independen Hitungan Objek (Counts vs Array Lengths)
Struktur root berupa array 1 elemen berisi objek `audit_payload`. Seluruh 19 array metadata di dalamnya cocok persis dengan nilai ringkasan `counts`:

| Kategori Objek | Nilai `counts` | Panjang Array Terverifikasi | Klarifikasi Struktural |
|---|---|---|---|
| `expected_roles` | 3 | 3 | Peran aplikasi terdaftar: `anon`, `authenticated`, `service_role`. |
| `schemas` | 3 | 3 | Cakupan audit: `auth`, `public`, `storage`. |
| `extensions` | 5 | 5 | `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`. |
| `roles` | 30 | 30 | `postgres`: superuser `false`, bypassrls `true`; `service_role`: bypassrls `true`; `anon` & `authenticated`: bypassrls `false`. |
| `role_memberships` | 24 | 24 | Keanggotaan peran terdata pada katalog `pg_auth_members`. |
| `relations` | 83 | 83 | **81 tabel fisik dasar (`r`) + 1 view (`v`) + 1 sequence (`S`)**. Bukan 83 tabel bisnis. (Public: 46r + 1v; Auth: 27r + 1S; Storage: 8r). |
| `columns` | 750 | 750 | Seluruh kolom pada 83 relasi. |
| `enums` | 64 | 64 | **64 baris label enum**, bukan 64 tipe enum. Tersebar pada 12 tipe enum unik (Public memiliki 9 tipe enum dengan 35 label). |
| `domains_and_custom_types` | 183 | 183 | **101 tipe dasar/array + 82 tipe komposit** (sebagian besar *rowtype* tabel `pg_class`). Bukan 183 domain pengguna. |
| `constraints` | 272 | 272 | Seluruh entri constraint dalam inventaris memiliki `is_validated = true`. Bukan bukti validitas semantik data live. |
| `indexes` | 223 | 223 | Seluruh indeks terindeks (`is_valid = true`, `is_ready = true`, `is_live = true`). Bukan bukti integritas semantik baris. |
| `policies` | 187 | 187 | Seluruh entri kebijakan RLS terdaftar. |
| `schema_privileges` | 3 | 3 | Hak USAGE/CREATE pada 3 skema cakupan. |
| `relation_privileges` | 83 | 83 | Flag hak efektif SELECT, INSERT, UPDATE, DELETE bernilai `true` untuk 3 peran (`anon`, `authenticated`, `service_role`) pada 46 tabel publik. |
| `routine_privileges` | 37 | 37 | Hak EXECUTE pada 37 fungsi. |
| `default_acls` | 12 | 12 | Default ACL PostgreSQL untuk relasi, sequence, dan fungsi. |
| `routines` | 37 | 37 | **14 fungsi public, 4 auth, 19 storage**. Termasuk trigger functions dan helpers. |
| `triggers` | 414 | 414 | **400 trigger sistem integritas referensial FK** (`RI_ConstraintTrigger_*`) + **14 trigger aplikasi** (Auth: 2, Public: 5, Storage: 7). Bukan 414 bug aplikasi. |
| `rules` | 1 | 1 | Rule internal `_RETURN` pendefinisi view `marketing_leads_crm`. |

### 1.3 Batasan Analisis Offline
- Tidak ada tabel riwayat eksekusi migrasi (`supabase_migrations`) yang dikumpulkan karena skema runner berada di luar skema cakupan (`public`, `auth`, `storage`). **Ketiadaan objek membuktikan ketiadaan fisik struktural pada snapshot saat ini; bukan pernyataan apakah runner migrasi CLI pernah atau tidak pernah mengeksekusi berkas draf di masa lampau.**
- Predikat kebijakan RLS, ekspresi CHECK/DEFAULT, dan body fungsi diekspor hanya berupa hash MD5 dan flag kehadiran (*presence flags*). Evaluasi semantik logika internal berstatus `NEEDS_DEFINITION` dan memerlukan Phase 2 targeted review.
- Seluruh analisis komparasi backend membandingkan kode sumber lokal repositori terhadap metadata point-in-time; bukan pengujian runtime PostgREST/JWT/browser langsung.

---

## 2. Matriks Komparasi Objek Kritis Database

Berikut pemetaan tiga pilar: **Fakta Metadata Teramati**, **Ekspektasi Sumber/Draf/Backend**, dan **Status / Inferensi Kondisional**. Nomor baris baseline menunjuk sumber pembanding, bukan asal bukti katalog aktual.

Pasangan kolom FK yang teramati antara lain `enrollments.user_id → users.id`, `enrollments.batch_id → batches.id`, `enrollments.checkout_order_id → checkout_orders.id`, serta `batch_mentors.batch_id → batches.id` dan `batch_mentors.mentor_id → users.id`. Pasangan mengikuti ordinal lokal/asing yang diekspor; FK ini non-deferrable. Ini bukti relasi katalog, bukan verifikasi cakupan atau makna pemetaan baris.

| Objek Kritis | Fakta Metadata Teramati (`staging.json`) | Ekspektasi Sumber / Draf / Backend | Status Kompatibilitas & Inferensi |
|---|---|---|---|
| **`public.checkout_orders`** (Tabel) | 20 kolom (`01_public_schema_baseline.sql:1020`). PK `id`, FK `user_id` (`confdeltype = 'a'` / NO ACTION), FK `confirmed_by` (`confdeltype = 'a'` / NO ACTION), FK `lead_id` (`confdeltype = 'n'` / SET NULL). Non-deferrable. RLS aktif (`forced = false`). 4 policy terdaftar: `orders_admin_all`, `orders_user_insert`, `orders_user_read_own`, `orders_user_update_pending`. 1 non-internal trigger `update_checkout_orders_updated_at`. Flag hak tabel efektif mencatat SELECT/INSERT/UPDATE/DELETE bernilai true untuk anon, authenticated, service_role. | Draf 000004 (`000004:40–60`) menargetkan REVOKE DML tabel dari PUBLIC/anon/authenticated serta DROP policy `orders_user_insert` dan `orders_user_update_pending`. Backend Server Action lokal: `actions.ts:740–765`. | **BERISIKO (`NEEDS_DEFINITION` / `NEEDS_RUNTIME`):** Identitas policy yang terdaftar di katalog berbeda dari target Draf 000004 (policy insert/update buyer masih terdaftar). Otorisasi runtime aktual belum diketahui tanpa pembacaan definisi predikat USING/WITH CHECK. |
| **`public.users`** (Tabel) | 14 kolom (`01_public_schema_baseline.sql:1176`), termasuk `role public.user_role` dan `portfolio_status bool default_present=true`. PK `id`, UNIQUE `email`, UNIQUE `username`. RLS aktif. 6 policy terdaftar: `users_select_own`, `users_select_staff`, `users_insert_own_or_admin`, `users_update_own`, `users_update_admin`, `users_delete_admin`. Tepat 1 non-internal trigger: `guard_users_role_trg` (proc `guard_users_role`, type bits 23, internal false). | Draf 000003 memuat 6 policy dan trigger role guard bernama. Draf 000012 (`000012:178–180`) mensyaratkan tepat 1 non-internal trigger sebelum penambahan `guard_users_portfolio_moderation_trg`. Backend: `admin/users/actions.ts:8–50`. | **COCOK PARTIAL STRUKTURAL:** Jumlah dan nama policy serta 1 non-internal trigger cocok dengan identitas Draf 000003. Ini memenuhi satu subkondisi hitungan precheck Draf 000012, namun bukan bukti precheck Draf 000012 lulus secara keseluruhan. Semantik body trigger dan predikat berstatus `NEEDS_DEFINITION`. |
| **`public.enrollments`** (Tabel) | 10 kolom (`01_public_schema_baseline.sql:1048`). **Kolom `tier` TIDAK DITEMUKAN.** PK `id`, FK `user_id` (`confdeltype = 'a'` / NO ACTION), FK `batch_id` (`confdeltype = 'a'` / NO ACTION), FK `checkout_order_id` (`confdeltype = 'n'` / SET NULL). Non-deferrable. UNIQUE (`user_id`, `batch_id`), CHECK `enrollment_source` (present). RLS aktif. 4 policy terdaftar dengan nama generik `Allow ... for authenticated users` (hash using/check identik `59e24c...`). | Draf 000006 (`000006:43`) memuat `ALTER TABLE public.enrollments ADD COLUMN tier text;`. Draf 000005 merancang policy IUD admin. Draf 000008 merancang isolasi SELECT. Backend: `access-tier.server.ts:48,68`, `admin/students/actions.ts:63`, `admin/students/import/actions.ts:293,296`. | **BERBEDA & MEMBLOKIR (`OBSERVED_STRUCTURAL`):** Ketiadaan kolom `tier text` adalah fakta struktural nyata. Jika alur eksekusi backend lokal mencapai cabang kueri `select('id, tier, status')` atau insert dengan properti `tier`, pemanggilan PostgREST akan gagal. Identitas policy admin-only dari Draf 000005 dan isolasi baca Draf 000008 TIDAK DITEMUKAN. |
| **Katalog Program & Tiers** (`marketing_programs`, `marketing_program_tiers`, `programs`) | `programs`: 5 kolom (`01_public_schema_baseline.sql:1493`), PK `id`. `marketing_programs`: 17 kolom (`01_public_schema_baseline.sql:1290`), FK `lms_program_id` -> `programs.id` (`confdeltype = 'a'` / NO ACTION). `marketing_program_tiers`: 13 kolom (`01_public_schema_baseline.sql:1268`), FK `program_id` -> `marketing_programs.id` (`confdeltype = 'c'` / CASCADE, `fk_update = 'a'` / NO ACTION). UNIQUE (`program_id`, `tier_type`), CHECK `tier_type` (present). RLS aktif. | `docs/staging/01_public_schema_baseline.sql:1268,1290,1493`. Backend: `admin/marketing/actions.ts`, `program-actions.ts`. Transaksi pesanan mencatat `checkout_orders.program_id` bertipe `text`. | **COCOK STRUKTURAL / NILAI BARIS UNKNOWN:** Relasi FK antartabel katalog tersedia. Namun konsistensi pemetaan runtime antara representasi `text` pada pesanan/video dan UUID program katalog bergantung pada integritas baris data yang belum diverifikasi (`NEEDS_RUNTIME`). |
| **`public.video_access`** (Tabel) | 10 kolom (`01_public_schema_baseline.sql:1626`). PK `id`, UNIQUE (`user_id`, `program_id`), FK `user_id` (`confdeltype = 'c'` / CASCADE), FK `order_id` (`confdeltype = 'n'` / SET NULL), FK `granted_by` (`confdeltype = 'n'` / SET NULL). Non-deferrable. RLS aktif. 1 policy terdaftar: `Users can read own video access`. | `01_public_schema_baseline.sql:1626`. Backend: `access-tier.server.ts:102`, `admin/marketing/actions.ts:602`. | **COCOK STRUKTURAL TERBATAS:** Struktur kolom dan kunci unik cocok. Namun akses kapabilitas junior via backend tetap bergantung pada kueri enrollment terlebih dahulu (lihat Bagian 3.1). |
| **`public.batch_mentors`** (Tabel) | 2 kolom (`01_public_schema_baseline.sql:901`). PK komposit (`batch_id`, `mentor_id`), FK `batch_id` (`confdeltype = 'a'` / NO ACTION), FK `mentor_id` (`confdeltype = 'a'` / NO ACTION). Non-deferrable. RLS aktif. 4 policy terdaftar dengan nama generik baseline (hash `59e24c...`). | Draf 000007 merancang policy mutasi mentor admin-only. Backend: `admin/mentors/actions.ts:89–185`. | **BERISIKO (`NEEDS_DEFINITION`):** Identitas policy admin-only dari Draf 000007 TIDAK DITEMUKAN. Evaluasi otorisasi mutasi di level database bergantung pada semantik definisi policy baseline yang belum diekstrak. |
| **Chat Cohort** (`chat_rooms`, `chat_participants`, `messages`) | `chat_rooms`: 5 kolom, 2 policy baseline. `chat_participants`: 4 kolom, 3 policy baseline. `messages`: 5 kolom, 2 policy baseline. RLS aktif pada ketiga tabel. RPC `get_or_create_direct_chat_room` & `app_can_access_chat_room` **TIDAK DITEMUKAN**. | Draf 000009 & 000010 menyediakan isolasi ruang obrolan melalui RPC pembatasan akses. Backend: `chat-membership.server.ts:35`, `chat-access.server.ts:65`. | **BERBEDA & MEMBLOKIR (`OBSERVED_STRUCTURAL`):** Ketiadaan kedua RPC chat adalah fakta struktural. Sesi pengguna baru yang memanggil helper chat server-only akan mengalami fail-closed jika fungsi tersebut dipanggil (`return false` / `{ error: 'Gagal...' }`). |
| **`public.certificates`** (Tabel) | 11 kolom (`01_public_schema_baseline.sql:976`). **Kolom `created_at` TIDAK ADA.** Terdapat 6 constraints: 1 PK (`type p`), 3 UNIQUE (`type u`: `certificate_number`, `enrollment_id`, `verification_code`), 2 FK (`type f`: `enrollment_id` ['a' / NO ACTION], `revoked_by` ['a' / NO ACTION]). RLS aktif. 4 policy terdaftar dengan hash `59e24c...`. | Draf 000011 merancang policy mutasi admin-only. Kontrak timestamp adalah `issued_at` (`01_public_schema_baseline.sql:976–986` & patch `ADMIN_CERTIFICATE_ISSUED_AT_SECURITY.md`). Backend: `public-certificate.server.ts`. | **COCOK TERBATAS STRUKTURAL:** Kolom timestamp `issued_at` cocok dengan patch lokal terbaru. Identitas policy admin-only Draf 000011 TIDAK DITEMUKAN. Keberadaan kolom bukan bukti kelengkapan fitur storage/PDF atau integritas sertifikat live. |
| **Portofolio Publication** (`portfolio_publication_consents`) | Tabel `public.portfolio_publication_consents` **TIDAK DITEMUKAN** (hanya ada `portfolios` dan `portfolio_projects`). RPC `set_my_portfolio_publication_opt_in` & `set_portfolio_publication_suspension` **TIDAK DITEMUKAN**. | Draf 000012 (`000012:45–210`) merancang tabel consent privat dan RPC opt-in/suspension. Backend: `portfolio-publication.server.ts:106,211`, `portfolio-moderation.server.ts:283`. | **BERBEDA & MEMBLOKIR (`OBSERVED_STRUCTURAL`):** Ketiadaan tabel consent dan RPC menyebabkan kueri DAL publikasi portofolio fail-closed: getter mengembalikan `{ state: 'unavailable' }`, setter opt-in mengembalikan `{ success: false, code: 'UNCERTAIN' / 'FAILED' }`, dan setter moderasi mengembalikan kegagalan `success: false`: error RPC terstruktur yang valid dan bukan kode khusus ditangani sebagai `FAILED`, sedangkan throw/envelope tidak valid ditangani sebagai `UNCERTAIN`. |
| **`public.bulk_import_jobs`** (Tabel) | 6 kolom (`01_public_schema_baseline.sql:962`). PK `id`, FK `batch_id` (`confdeltype = 'a'` / NO ACTION), FK `created_by` (`confdeltype = 'a'` / NO ACTION). RLS aktif. 4 policy terdaftar dengan hash `59e24c...`. (Catatan: Draf 000004–000012 tidak mencakup draf policy khusus bulk_import_jobs). | Kontrak lokal P13-C2a–C2d pada `admin/students/import/actions.ts:15–521` memisahkan receipt enrollment, role/profile, dan finalisasi job; finalisasi job berada pada baris 468–521. Kecocokan nama kolom tidak membuktikan bentuk JSON log atau seluruh nilai status kompatibel. | **COCOK STRUKTURAL TERBATAS:** Skema tabel cocok dengan kebutuhan receipt job finalization. Tidak ada draf migrasi admin-only yang dirancang khusus untuk tabel ini pada rentang 000004–000012. |
| **`public.marketing_leads_crm`** (View) | View terdaftar dengan `security_reloptions: ['security_invoker=true']`. `row_security_enabled = false` (standar view PostgreSQL). 1 rule `_RETURN`. | Draf 000003 merekonstruksi view CRM dengan `security_invoker = true`. | **COCOK ATRIBUT STRUKTURAL:** Parameter invoker terpasang di katalog relasi. Namun kueri pendasar, proyeksi kolom, dan hak akses data baris tetap memerlukan verifikasi runtime (`NEEDS_RUNTIME`). |
| **`public._bak_users_policies_20260930`** (Tabel Backup) | Tabel fisik publik dengan RLS aktif (`row_security_enabled = true`) dan **0 kebijakan RLS (zero policies)** (`01_public_schema_baseline.sql:841`). | Sisa artefak backup baseline `01_public_schema_baseline.sql:841`. | **TERISOLASI KONDISIONAL:** Secara default menolak akses baris SELECT/IUD bagi pemanggil non-owner dan non-bypassRLS (`anon`, `authenticated`) dalam konteks ini; bukan bukti ketiadaan jalur elevated atau bukti tabel tidak pernah digunakan. |

---

## 3. Analisis Inventori RPC dan Fungsi Database Publik

Terdapat **37 routines** di dalam snapshot: 14 pada skema `public`, 4 pada skema `auth`, dan 19 pada skema `storage`.

### 3.1 Status RPC yang Dipanggil Langsung oleh Kode Backend Aktif

1. **`confirm_checkout_order`**
   - **Pemanggil Backend:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:743`.
   - **Metadata Database:** Signature 4 argumen (`p_order_id uuid`, `p_batch_id uuid`, `p_admin_notes text`, `p_expires_at timestamptz`), return `uuid`. `is_security_definer = true`, `search_path_config = ['search_path=public']`, `num_args = 4`, `num_defaults = 3`, `defaults_present = true` (nilai bawaan argumen tidak diekspor ke snapshot). Hak EXECUTE: `anon: false`, `authenticated: true`, `service_role: true`.
   - **Evaluasi Keamanan & Risiko Runtime (`NEEDS_DEFINITION` / `NEEDS_RUNTIME`):**
     - Sumber baseline (`docs/staging/01_public_schema_baseline.sql:274–284`) memuat pemeriksaan admin (`app_is_admin()`) dan penguncian baris (`FOR UPDATE`). Namun body fungsi live di database tidak diekspor (hash MD5 only), sehingga status perlindungan aktual berstatus hipotesis berbasis sumber.
     - **Kondisionalitas Kegagalan Runtime Mentoring:** JIKA body fungsi yang terpasang di database identik dengan teks sumber baseline, fungsi tersebut pada baris 329, 335, dan 348 mereferensikan kolom `enrollments.tier` saat memproses paket mentoring (`expert`, `complete`, `bootcamp`). JIKA cabang tersebut dieksekusi, pemanggilan database akan melempar exception karena kolom `tier` tidak ada di tabel `enrollments`.
     - **Kondisionalitas Paket Junior:** Pada sumber baseline (`01_public_schema_baseline.sql:375–379`), cabang junior tidak membuat enrollment; penulisan `video_access` bersama berada sesudah cabang tersebut, diikuti perubahan order, lead jika ada, notifikasi, dan audit. Pernyataan ini hanya tentang sumber, bukan perilaku body live. Namun pada kode backend lokal `requireCapability` (`src/lib/access-tier.server.ts:48,68`), `enrollments.tier` dikueri **SEBELUM** fallback ke `video_access`, bahkan saat `batchId` bernilai null. Jika implementasi lokal tersebut mencapai cabang kueri terhadap snapshot ini, ketiadaan kolom `tier` akan memicu `DATABASE_QUERY_ERROR` fail-closed sebelum sempat mengevaluasi baris video junior. Ini adalah analisis perilaku kode lokal, bukan sertifikasi runtime aplikasi terpasang (*deployed app*).
2. **`ensure_marketing_profile`**
   - **Pemanggil Backend:** `src/app/[locale]/(marketing)/pembeli/login/page.tsx:54,79`, `register/page.tsx:91`, `src/app/auth/callback/route.ts:39`.
   - **Metadata Database:** Return `text`, 0 argumen, `num_defaults = 0`, `defaults_present = false`, `is_security_definer = true`, `search_path_config = ['search_path=""']`. Hak EXECUTE: `anon: false`, `authenticated: true`, `service_role: true`.
   - **Status:** **COCOK STRUKTURAL**. Signature dan flag EXECUTE terdaftar di katalog. Logika otorisasi, efek fungsi, dan kesesuaian hasil belum diverifikasi dari body live.
3. **`sync_curriculum_lms_and_marketing`**
   - **Pemanggil Backend:** `src/app/(lms)/(dashboard)/admin/marketing/program-actions.ts:478`.
   - **Metadata Database:** 2 argumen (`p_marketing_program_id uuid`, `p_direction text`), return `jsonb`, `num_defaults = 1`, `defaults_present = true`, `is_security_definer = true`, `search_path_config = ['search_path=""']`. Hak EXECUTE: `anon: false`, `authenticated: true`, `service_role: true`.
   - **Status:** **COCOK STRUKTURAL**.
4. **`set_enrollment_tier` (Draf 000006)**
   - **Pemanggil Backend:** `src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts:19`.
   - **Status di Staging:** **ABSEN (`OBSERVED_STRUCTURAL`)**. Pemanggilan RPC oleh admin akan menghasilkan respons fungsi tidak ditemukan jika dipanggil.
5. **`get_or_create_direct_chat_room` (Draf 000009)**
   - **Pemanggil Backend:** `src/lib/chat-membership.server.ts:35`.
   - **Status di Staging:** **ABSEN (`OBSERVED_STRUCTURAL`)**. Alur pembuatan direct chat fail-closed jika dipanggil.
6. **`app_can_access_chat_room` (Draf 000010)**
   - **Pemanggil Backend:** `src/lib/chat-access.server.ts:65`.
   - **Status di Staging:** **ABSEN (`OBSERVED_STRUCTURAL`)**. Pengecekan akses ruang obrolan mengembalikan false fail-closed jika dipanggil.
7. **`set_my_portfolio_publication_opt_in` (Draf 000012)**
   - **Pemanggil Backend:** `src/lib/portfolio-publication.server.ts:211`.
   - **Status di Staging:** **ABSEN (`OBSERVED_STRUCTURAL`)**. Pembaruan status opt-in portofolio oleh pemilik mengembalikan kegagalan berformat DTO (`code: 'UNCERTAIN'` / `'FAILED'`) jika dipanggil.
8. **`set_portfolio_publication_suspension` (Draf 000012)**
   - **Pemanggil Backend:** `src/lib/portfolio-moderation.server.ts:283`.
   - **Status di Staging:** **ABSEN (`OBSERVED_STRUCTURAL`)**. Jika panggilan terkait tercapai, error RPC terstruktur biasa menghasilkan `success: false, code: 'FAILED'`; throw atau respons tidak valid menghasilkan `UNCERTAIN`. Ini kontrak kode lokal, bukan respons staging yang telah diamati.

### 3.2 Fungsi Trigger dan Helper Khusus Skema Internal
- **Trigger Functions (Return Type `trigger`):**
  - `public.guard_users_role` (Search path `""`, security definer, dipanggil trigger `guard_users_role_trg` pada `public.users`).
  - `public.handle_new_user` & `public.handle_marketing_signup` (Search path `""`, dipanggil trigger pada `auth.users`).
  - `public.sync_program_session_to_marketing` (Return `trigger`, search path `[]`).
  - `public.update_marketing_leads_updated_at` & `public.update_updated_at_column` (Return `trigger`, security invoker).
  - *Karakteristik Otoritas:* Fungsi-fungsi ini bertipe return `trigger`, dipanggil melalui mekanisme internal trigger basis data dan bukan merupakan endpoint RPC bisnis mandiri.
- **Helper functions dan Hak EXECUTE Anonim:**
  - `app_is_lms_member` (return `bool`), `generate_certificate_number` (return `varchar`), dan `get_user_role` (return `text`) mencatat flag hak EXECUTE bernilai `true` bagi peran `anon`.
  - Hak eksekusi ini **BUKAN BUKTI EKSPLOITASI OTOMATIS**. Berdasarkan sumber baseline (`01_public_schema_baseline.sql:237–260`), `app_is_lms_member` memanggil `app_my_role()` yang membaca baris `users` berdasarkan `auth.uid()`. Dampak paparan RPC publik ini diklasifikasikan sebagai `NEEDS_DEFINITION` untuk Phase 2 review.
- **Helper Draf yang Bersifat Non-RPC Langsung:**
  - Fungsi `app_is_assigned_mentor(p_batch_id uuid)` dari Draf 000008 adalah fungsi pendukung kebijakan RLS pembacaan enrollment, bukan RPC yang dipanggil langsung oleh kode backend. Ketiadaannya di staging merupakan bagian dari ruang lingkup Draf 000008 yang belum teridentifikasi di skema fisik.

---

## 4. Analisis Hak Akses Relasi (ACL) & RLS

### 4.1 Hubungan Hak Akses Tabel dan Penegakan RLS
1. **Status RLS Tingkat Tabel:**
   - Seluruh 46 tabel fisik di skema `public` memiliki `row_security_enabled = true`.
   - Seluruh 46 tabel memiliki `row_security_forced = false`. Arsitektur standar PostgreSQL/Supabase: *table owner* (`postgres`) dan peran dengan atribut `rolbypassrls` (`service_role`, `postgres`) melewati RLS, sedangkan peran klien browser (`anon`, `authenticated`) tunduk pada RLS.
2. **Lapisan Hak Relasi (Relation Privilege Layer):**
   - Katalog `relation_privileges` mencatat bahwa untuk peran `anon`, `authenticated`, dan `service_role`, flag hak efektif `can_select`, `can_insert`, `can_update`, dan `can_delete` bernilai `true` pada seluruh 46 tabel fisik publik.
   - Fakta ini merefleksikan lapisan hak relasi di tingkat tabel; ini bukan bukti asal penetapan izin, dan bukan bukti tidak adanya batasan pada lapisan trigger, constraint, atau kebijakan RLS.
3. **Analisis Kebijakan Baseline Generik (`59e24c...`):**
   - Pada tabel `enrollments`, `batch_mentors`, `certificates`, `portfolios`, dan `bulk_import_jobs`, kebijakan RLS yang terdaftar adalah 4 kebijakan baseline generik (`Allow select/insert/update/delete for authenticated users`) dengan hash predikat identik `59e24c1a0bfa4a6356442df48687f20e`.
   - Hash ini hanya membuktikan kesamaan sidik jari ekspresi tersimpan di katalog, bukan bukti identitas teks secara verbatim.
   - Sumber baseline (`docs/staging/01_public_schema_baseline.sql:237–242`) mendefinisikan `app_is_lms_member()` sebagai:
     `select app_my_role() in ('admin','mentor','siswa')`
     di mana `app_my_role()` membaca `users.role` milik `auth.uid()`.
   - **Evaluasi Keamanan (`NEEDS_DEFINITION` / `NEEDS_RUNTIME`):** Pengguna authenticated yang memiliki baris `users` dengan peran `role = NULL` tidak lolos pemeriksaan baseline sumber ini. JIKA predikat live beserta seluruh helper yang dirujuk setara dengan sumber baseline, pemanggil yang lolos pemeriksaan peran kanonikal memenuhi predikat model sumber tersebut. Ini tidak membuktikan operasi IUD aktual berhasil: trigger, constraint, hak, dan lapisan API tetap relevan. Otorisasi live memerlukan definisi serta pengujian runtime yang berizin.

---

## 5. Matriks Fitur Draf Migrasi 000004–000012

Berdasarkan analisis kompatibilitas draf migrasi (`MIGRATION_APPLICATION_COMPATIBILITY_000004_000012.md`), terdapat dependensi urutan penerapan: mutasi enrollment **5 -> 6**, kemudian gabungan fondasi **(5 + 6 + 7) -> 8 -> 9 -> 10**, serta pemisahan kohort independen **4**, **11**, dan **12**:

| Draf Migrasi | Domain Terkait | Proteksi / Objek Inti yang Dirancang | Status Metadata Aktual Teramati | Kesenjangan Kompatibilitas dengan Backend Lokal |
|---|---|---|---|---|
| **000004** | `checkout_orders` | REVOKE DML tabel; drop policy `orders_user_insert` & `orders_user_update_pending`. | **TIDAK DITEMUKAN** (Identitas policy buyer masih terdaftar). | Identitas policy dan flag DML tidak sesuai target draf; semantik otorisasi live `NEEDS_DEFINITION/NEEDS_RUNTIME`. Source Server Actions lokal telah ditinjau pada scope sebelumnya, bukan dinyatakan siap rollout oleh laporan ini. |
| **000005** | `enrollments` IUD | Drop baseline IUD; pasang policy IUD admin-only (`enrollments_admin_*`). | **TIDAK DITEMUKAN** (Identitas policy baseline masih terdaftar). | Pembatasan mutasi di level database belum mencerminkan identitas admin-only draf; aplikasi lokal bergantung pada server-side role check. |
| **000006** | `enrollments.tier` & RPC | `ADD COLUMN tier text;` pasang RPC `set_enrollment_tier`. Prasyarat: Draf 000005. | **TIDAK DITEMUKAN** (Kolom `tier` dan RPC absen). | **BLOCKING:** Kueri backend lokal `select('id, tier, status')` atau insert dengan tier gagal di PostgREST; RPC admin tier tidak ditemukan. |
| **000007** | `batch_mentors` IUD | Drop baseline IUD; pasang policy penugasan mentor admin-only. | **TIDAK DITEMUKAN** (Identitas policy baseline masih terdaftar). | Identitas policy berbeda dari target draf; otorisasi mutasi live `NEEDS_DEFINITION/NEEDS_RUNTIME`. Source lokal memverifikasi admin sebelum mutasi penugasan. |
| **000008** | `enrollments` SELECT | Isolasi pembacaan enrollment (owner, assigned mentor via helper, admin). Prasyarat: 5+6+7. | **TIDAK DITEMUKAN** (Identitas policy baseline SELECT terdaftar). | Identitas policy SELECT dan helper berbeda dari target draf. Semantik isolasi baca aktual belum diketahui; bukan bukti akses lintas pengguna berhasil. |
| **000009** | Chat Membership | Kunci pembuatan room/participant via RPC `get_or_create_direct_chat_room`. Prasyarat: 5 s/d 8. | **TIDAK DITEMUKAN** (RPC absen; policy baseline terdaftar). | **BLOCKING:** Helper `chat-membership.server.ts` gagal tertutup jika dipanggil; pembuatan obrolan direct tidak berfungsi. |
| **000010** | Chat Access | Isolasi pembacaan/pengiriman pesan via RPC `app_can_access_chat_room`. Prasyarat: 5 s/d 9. | **TIDAK DITEMUKAN** (RPC absen; policy baseline terdaftar). | **BLOCKING:** Helper `chat-access.server.ts` mengembalikan false fail-closed jika dipanggil; obrolan baru terkunci. |
| **000011** | `certificates` IUD | Drop baseline IUD; pasang policy mutasi sertifikat admin-only. | **TIDAK DITEMUKAN** (Identitas policy baseline terdaftar). | Model mutasi sertifikat di level DB belum mencerminkan identitas draf; backend lokal mengawal via admin client. |
| **000012** | Portofolio Consent | Tabel `portfolio_publication_consents`; trigger `guard_users_portfolio_moderation_trg`; 2 RPC consent/suspension. | **TIDAK DITEMUKAN** (Tabel, trigger moderasi, dan 2 RPC absen). | **BLOCKING:** DAL `portfolio-publication.server.ts` dan `portfolio-moderation.server.ts` gagal tertutup jika dipanggil. |

---

## 6. Temuan Terprioritasi (DB-A2-01 s/d DB-A2-12)

### [DB-A2-01] Kolom `tier` pada `public.enrollments` Belum Ada di Skema Database
- **Tingkat Keparahan:** TINGGI (BLOCKING Fungsional & Transaksional)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `BERBEDA` (Keyakinan: Tinggi)
- **Fakta Metadata:** Tabel `public.enrollments` hanya memiliki 10 kolom baseline; kolom `tier text` dari Draf 000006 tidak ditemukan.
- **Dampak Sumber Backend:**
  - `src/lib/access-tier.server.ts:48,68`: Kueri `.select('id, tier, status')` tidak dapat diselesaikan oleh PostgREST, menghasilkan `DATABASE_QUERY_ERROR` fail-closed.
  - `src/app/(lms)/(dashboard)/admin/students/actions.ts:63`: Pendaftaran siswa manual menyisipkan `tier` pada payload insert.
  - `src/app/(lms)/(dashboard)/admin/students/import/actions.ts:293,296`: Bulk import siswa menyertakan `tier` pada insert dan receipt select.
- **Rekomendasi Langkah Kecil Read-Only:** Tinjau kontrak draf migrasi 000006 bersama koordinator; pastikan penanganan nilai NULL historis pada baris enrollment didefinisikan secara fail-closed sebelum mempertimbangkan DDL.

### [DB-A2-02] RPC `set_enrollment_tier` Belum Tersedia di Skema Database
- **Tingkat Keparahan:** TINGGI (BLOCKING Fungsional Admin)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `BERBEDA` (Keyakinan: Tinggi)
- **Fakta Metadata:** Fungsi `public.set_enrollment_tier` dari Draf 000006 absen dari 37 routines database.
- **Dampak Sumber Backend:** Pemanggilan `supabase.rpc('set_enrollment_tier', ...)` pada `src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts:19` menghasilkan error fungsi tidak ditemukan jika dipanggil.
- **Rekomendasi Langkah Kecil Read-Only:** Periksa definisi draf fungsi `set_enrollment_tier` pada draf migrasi 000006 untuk memverifikasi keselarasan pencatatan log audit pada tabel `audit_logs`.

### [DB-A2-03] Tabel `portfolio_publication_consents` dan 2 RPC Portofolio Belum Tersedia
- **Tingkat Keparahan:** TINGGI (BLOCKING Fungsional Portofolio)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `BERBEDA` (Keyakinan: Tinggi)
- **Fakta Metadata:** Tabel `portfolio_publication_consents` serta fungsi `set_my_portfolio_publication_opt_in` dan `set_portfolio_publication_suspension` (Draf 000012) tidak ada di database staging.
- **Dampak Sumber Backend:**
  - Getter `src/lib/portfolio-publication.server.ts:106` menangkap kueri relasi yang hilang dan mengembalikan `{ state: 'unavailable' }`.
  - Setter `src/lib/portfolio-publication.server.ts:211` menangkap ketiadaan RPC dan mengembalikan `{ success: false, code: 'UNCERTAIN' / 'FAILED' }`.
  - Setter `src/lib/portfolio-moderation.server.ts:283–355`: error RPC terstruktur biasa ditangani sebagai `success: false, code: 'FAILED'`; throw/envelope invalid menghasilkan `UNCERTAIN`. Kode respons staging belum diamati.
- **Rekomendasi Langkah Kecil Read-Only:** Tinjau prasyarat Draf 000012 dan pastikan trigger moderasi `guard_users_portfolio_moderation_trg` siap dirangkaikan dengan skema tabel consent baru.

### [DB-A2-04] Ketiadaan Pasangan RPC Chat: `get_or_create_direct_chat_room` dan `app_can_access_chat_room`
- **Tingkat Keparahan:** TINGGI (BLOCKING Fungsional Modul Chat Baru)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `BERBEDA` (Keyakinan: Tinggi)
- **Fakta Metadata:** Kedua fungsi pendukung modul perpesanan terisolasi (Draf 000009 & 000010) tidak terdaftar di 37 routines database.
- **Dampak Sumber Backend:**
  - `src/lib/chat-membership.server.ts:35`: Gagal membuat direct room (`Gagal membuat ruang pesan`).
  - `src/lib/chat-access.server.ts:65`: Gagal memvalidasi otorisasi ruang chat (`return false`).
- **Rekomendasi Langkah Kecil Read-Only:** Petakan urutan dependensi draf chat (000009 dan 000010) yang mensyaratkan fondasi enrollment tier (000006) dan assigned mentor (000007–000008).

### [DB-A2-05] Potensi Hambatan Runtime pada Eksekusi Konfirmasi Pesanan Mentoring & Junior
- **Tingkat Keparahan:** TINGGI (Risiko Operasional Transaksional)
- **Kepastian Bukti:** `NEEDS_DEFINITION` / `NEEDS_RUNTIME` | **Klasifikasi:** `BERISIKO` (Keyakinan: Tinggi)
- **Fakta Metadata:** `confirm_checkout_order` terdaftar di katalog dengan 4 argumen (`num_defaults = 3`, `defaults_present = true`), `is_security_definer = true`, `search_path = public`. Teks body fungsi tidak diekspor.
- **Dampak Sumber Backend:**
  - JIKA body terpasang identik dengan baseline (`01_public_schema_baseline.sql:329,335,348`), eksekusi cabang mentoring akan mereferensikan kolom `enrollments.tier` yang hilang.
  - Untuk paket junior: Meskipun alur konfirmasi pesanan junior di database baseline tidak menyentuh `enrollments`, helper backend lokal `requireCapability` (`src/lib/access-tier.server.ts:48,68`) tetap mengueri `enrollments.tier` sebelum fallback ke `video_access`. Jika implementasi lokal tersebut mencapai cabang kueri terhadap snapshot ini, hak kapabilitas junior akan fail-closed di tingkat aplikasi.
- **Rekomendasi Langkah Kecil Read-Only:** Masukkan body fungsi `confirm_checkout_order` ke dalam whitelist Phase 2 definition review untuk mengonfirmasi logika aktual yang terpasang di database staging.

### [DB-A2-06] Identitas Kebijakan Mutasi `enrollments`, `batch_mentors`, `certificates` Berbeda dari Sasaran Draf; Semantik Belum Diketahui
- **Tingkat Keparahan:** SEDANG (Kesenjangan Otorisasi Database)
- **Kepastian Bukti:** `NEEDS_DEFINITION` / `NEEDS_RUNTIME` | **Klasifikasi:** `BERISIKO` (Keyakinan: Sedang)
- **Fakta Metadata:** Tabel `enrollments`, `batch_mentors`, dan `certificates` memuat 4 kebijakan baseline dengan hash using/check `59e24c...`. Identitas policy admin-only dari Draf 000005, 000007, dan 000011 tidak terdaftar.
- **Dampak Sumber Backend:** Berdasarkan sumber baseline (`01_public_schema_baseline.sql:237–242`), filter `app_is_lms_member()` mengecek peran kanonikal ('admin', 'mentor', 'siswa'). JIKA predikat beserta helper live setara dengan baseline dan pemanggil memenuhi peran tersebut, predikat model sumber mengevaluasi true; keberhasilan mutasi masih bergantung pada kontrol lain. Source lokal memiliki verifikasi server action, tetapi bukan bukti keamanan seluruh writer atau deployment aktual.
- **Rekomendasi Langkah Kecil Read-Only:** Ekstrak definisi teks policy baseline pada Phase 2 review untuk mengonfirmasi predikat aktual yang dievaluasi database.

### [DB-A2-07] Identitas Kebijakan Mutasi Pembeli `checkout_orders` Berbeda dari Sasaran Draf; Otorisasi Runtime Belum Diketahui
- **Tingkat Keparahan:** SEDANG (Kesenjangan Otorisasi Database)
- **Kepastian Bukti:** `NEEDS_DEFINITION` / `NEEDS_RUNTIME` | **Klasifikasi:** `BERISIKO` (Keyakinan: Sedang)
- **Fakta Metadata:** Kebijakan `orders_user_insert` dan `orders_user_update_pending` masih terdaftar pada tabel `checkout_orders`. Sasaran Draf 000004 (pencabutan policy buyer) tidak teramati di katalog.
- **Dampak Sumber Backend:** Jika klien memanggil endpoint PostgREST secara langsung di luar Server Actions, otorisasi mutasi akan dievaluasi oleh kebijakan buyer terdaftar tersebut.
- **Rekomendasi Langkah Kecil Read-Only:** Konfirmasi kesiapan seluruh pemanggil frontend lokal terhadap Server Actions sebelum merencanakan langkah DDL Draf 000004.

### [DB-A2-08] View `marketing_leads_crm` Memiliki Atribut `security_invoker = true`
- **Tingkat Keparahan:** INFORMASIONAL (Kondisi Struktural Sesuai)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `COCOK` (Keyakinan: Tinggi)
- **Fakta Metadata:** View `marketing_leads_crm` mencatat atribut `security_reloptions: ['security_invoker=true']`.
- **Dampak Sumber Backend:** Atribut invoker cocok dengan rancangan sumber 000003. Definisi view, proyeksi sensitif, relasi dasar, dan konteks owner/bypass pemanggil belum diverifikasi; atribut ini sendiri tidak membuktikan seluruh pembacaan mematuhi RLS atau aman.
- **Rekomendasi Langkah Kecil Read-Only:** Pertahankan objek tanpa mutasi selama audit. Kumpulkan definisi view secara terbatas dan uji konteks pemanggil pada scope berizin berikutnya; belum ada putusan perlu/tidak perlu perubahan struktur.

### [DB-A2-09] Tabel `public.users` Memenuhi Sebagian Prasyarat Struktural Precheck Draf Berikutnya
- **Tingkat Keparahan:** INFORMASIONAL (Kondisi Struktural Parsial)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `COCOK PARTIAL` (Keyakinan: Sedang)
- **Fakta Metadata:** Tabel `users` memiliki tepat 1 non-internal trigger (`guard_users_role_trg`) dan 6 policy terdaftar dengan identitas nama sesuai Draf 000003.
- **Dampak Sumber Backend:** Memenuhi salah satu subkondisi hitungan trigger pada precheck Draf 000012 (`000012:178–180`). Prasyarat Draf 000012 lainnya (seperti verifikasi role BYPASSRLS executor dan skema tabel baru) tetap memerlukan evaluasi menyeluruh.
- **Rekomendasi Langkah Kecil Read-Only:** Pertahankan konfigurasi trigger dan policy tabel `users`.

### [DB-A2-10] Kolom Timestamp Tabel `certificates` Menggunakan Kontrak `issued_at`
- **Tingkat Keparahan:** INFORMASIONAL (Kondisi Struktural Sesuai)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `COCOK TERBATAS` (Keyakinan: Tinggi)
- **Fakta Metadata:** Tabel `certificates` memuat kolom `issued_at` dan tidak memuat kolom `created_at`.
- **Dampak Sumber Backend:** Selaras dengan patch lokal terbatas `ADMIN_CERTIFICATE_ISSUED_AT_SECURITY.md` dan `src/lib/admin-certificate-date.ts`. Kode backend lokal yang telah diselaraskan terhindar dari ketidaksesuaian nama kolom timestamp sertifikat.
- **Rekomendasi Langkah Kecil Read-Only:** Pertahankan penggunaan kolom `issued_at` di seluruh modul backend dan pelaporan sertifikat.

### [DB-A2-11] Tabel Backup `_bak_users_policies_20260930` Terisolasi Kebijakan Deny-by-Default
- **Tingkat Keparahan:** RENDAH (Higienitas Database)
- **Kepastian Bukti:** `OBSERVED_STRUCTURAL` | **Klasifikasi:** `COCOK` (Keyakinan: Sedang)
- **Fakta Metadata:** Tabel fisik `_bak_users_policies_20260930` memiliki RLS aktif dengan 0 kebijakan RLS.
- **Dampak Sumber Backend:** Menolak akses baris SELECT/IUD bagi pemanggil non-owner dan non-bypassRLS (`anon`, `authenticated`) dalam konteks ini; bukan bukti ketiadaan jalur elevated atau bukti tabel tidak pernah digunakan.
- **Rekomendasi Langkah Kecil Read-Only:** Pertahankan tabel backup tanpa mutasi saat ini sesuai kebijakan preservasi objek.

### [DB-A2-12] Hak EXECUTE Peran Anonim (`anon`) pada Sebagian Fungsi Skema Publik
- **Tingkat Keparahan:** RENDAH (Perlu Verifikasi Definisi)
- **Kepastian Bukti:** `NEEDS_DEFINITION` | **Klasifikasi:** `BELUM TERBUKTI` (Keyakinan: Sedang)
- **Fakta Metadata:** Katalog `routine_privileges` mencatat hak EXECUTE bagi peran `anon` pada fungsi `app_is_lms_member`, `generate_certificate_number`, dan `get_user_role`.
- **Dampak Sumber Backend:** Bukan bukti celah eksploitasi browser secara langsung, namun membuka potensi pemanggilan fungsi utilitas jika endpoint RPC PostgREST terekspos.
- **Rekomendasi Langkah Kecil Read-Only:** Masukkan ketiga fungsi ini ke dalam daftar whitelist Phase 2 definition review untuk memeriksa penanganan parameter dan evaluasi konteks pengguna di dalamnya.

---

## 7. Rekomendasi Langkah Selanjutnya (Phase 2 Read-Only & Rencana Redaksi)

### 7.1 Whitelist Targeted Definition Review (Phase 2 Read-Only)
Untuk mengonfirmasi semantik fungsi dan kebijakan RLS tanpa mengekstraksi data baris sensitif, ajukan kueri read-only Phase 2 yang dibatasi secara ketat (*bounded whitelist*) pada objek berikut:
1. **Fungsi Publik yang Ditargetkan Teks Definisinya:**
   - `confirm_checkout_order(uuid,uuid,text,timestamptz)`: Verifikasi penanganan mutasi enrollment tier dan order status.
   - `ensure_marketing_profile()`: Verifikasi logika pembuatan profil pembeli baru.
   - `guard_users_role()`: Verifikasi keandalan penguncian role staf.
   - `app_is_admin()`, `app_my_role()`, `app_is_lms_member()`, `get_user_role(uuid)`, `generate_certificate_number(varchar,int4)`: Verifikasi evaluasi konteks pengguna dan dampak hak eksekusi anonim.
2. **Kebijakan RLS yang Ditargetkan Teks Ekspresinya (USING & WITH CHECK):**
   - Kebijakan pada tabel `enrollments` (`Allow select/insert/update/delete...`).
   - Kebijakan pada tabel `checkout_orders` (`orders_admin_all`, `orders_user_insert`, `orders_user_update_pending`, `orders_user_read_own`).
   - Kebijakan pada tabel `batch_mentors` dan `certificates`.
   - Kebijakan pada tabel `users`.
   - Kebijakan pada tabel obrolan (`chat_rooms`, `chat_participants`, `messages`).
3. **Ekspresi CHECK & DEFAULT Terpilih:**
   - CHECK: `enrollments_enrollment_source_check` dan `marketing_program_tiers_tier_type_check`.
   - DEFAULT: Teks ekspresi default pada `users.portfolio_status`, `enrollments.status`, `enrollments.enrollment_source`, `certificates.issued_at`, serta ketiadaan default pada `users.role`.
4. **Definisi View/Trigger Terpilih:**
   - View `public.marketing_leads_crm` dan trigger non-internal bernama `guard_users_role_trg` pada `public.users`, beserta keterkaitan fungsi/atributnya. Batasi objek eksplisit; jangan mengekspor seluruh definisi auth/storage atau argumen trigger arbitrer.
5. **Peringatan Keamanan Fungsi Deparsing:**
   - Desain ekstraktor wajib ditinjau **sebelum kueri dijalankan**: deparsing ekspresi/default melalui helper seperti `pg_get_expr` dan jalur pembentukan definisi dapat memanggil output tipe kustom. Jangan mengeksekusi routine aplikasi atau menganggap SELECT/deparser arbitrer otomatis aman. Pengamanan eksekusi ini terpisah dari pengamanan isi ekspor.
   - Setelah pengambilan yang disetujui, operator wajib meninjau dan meredaksi teks fungsi/ekspresi secara lokal **sebelum berkas dibagikan**. Hindari menyalin body lengkap ke chat/repo; bagikan hanya whitelist yang telah diperiksa, dengan penanda redaksi bila ada literal sensitif.

### 7.2 Protokol Privasi & Pencegahan Kebocoran Rahasia
- **Larangan Pembacaan Baris:** Kueri Phase 2 dilarang melakukan `SELECT *` atau membaca baris data aplikasi/pengguna dari tabel mana pun.
- **Pengecualian Rahasia:** Parameter konfigurasi internal fungsi (`proconfig`) tetap dikecualikan dari ekstraksi.

### 7.3 Inventori Terpisah Skema `supabase_migrations` (Read-Only)
- Jika koordinator menyetujui pemeriksaan riwayat migrasi runner Supabase, ajukan kueri discovery read-only yang terlebih dahulu memeriksa **keberadaan skema, tabel, dan nama kolom** pada `supabase_migrations` (jangan berasumsi nama kolom seperti `inserted_at` atau `version` pasti ada).
- Kueri hanya mengekstrak metadata kolom yang terkonfirmasi ada, tanpa mengeksekusi DDL, replay, atau mutasi data riwayat.

### 7.4 Penegasan Batas Otoritas & Status Proyek
- **DILARANG membuat skrip perbaikan SQL Phase 2 / DDL mutasi pada tahap ini.**
- **DILARANG mengeksekusi atau me-replay draf migrasi 000004–000012 serta skrip fixture regresi.**
- Item 13 dan kesiapan backend secara keseluruhan tetap berstatus **TERBUKA / BELUM SIAP ROLLOUT** sampai kesenjangan struktural tier dan dependensi migrasi diselesaikan secara terencana.

---

## 8. Verifikasi Independen & Atribusi Pengujian Offline

### 8.1 Ringkasan Perintah Pengujian yang Benar-Benar Dijalankan Coder
1. **Verifikasi Hash Berkas Masukan:**
   - Perintah: `sha256sum /mnt/c/Users/USER/Downloads/staging.json`
   - Hasil: `c9b12236657d07c8edf2d4d48e07b4e44bcfba30372654f5b260698c5e7d9637` (2,940,156 bytes).
2. **Inspeksi Metadata Python Murni (Read-Only):**
   - Skrip Python offline internal untuk memverifikasi kesesuaian 19 array metadata terhadap objek `counts`, memetakan 83 relasi, 750 kolom, 272 constraint, 223 indeks, 187 kebijakan, 37 rutin, dan 414 trigger.
3. **Suite Pengujian Regresi Node.js Lokal yang Dijalankan Ulang Coder:**
   - Perintah Focused DB-A1 Static: `node --test tests/staging-database-metadata-audit.test.cjs`
     - Hasil: **51 pass, 0 fail/cancel/skip** (7 parent suites + 44 child leaf).
   - Perintah Enam Berkas Uji Keamanan Regresi (Baseline C2d):
     - Perintah: `node --test tests/bulk-import-read-safety.test.cjs tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/order-revocation-provenance.test.cjs tests/mentor-assignment-read-safety.test.cjs`
     - Hasil: **389 pass, 0 fail/cancel/skip** (105 bulk import + 284 entri uji keamanan lainnya).
   - *Catatan Koreksi:* Klaim awal `192 pass` dari perintah glob luas pada laporan sebelumnya dinyatakan **TIDAK TERVERIFIKASI (UNVERIFIED) dan disupersede** oleh hasil eksekusi eksplisit 51 + 389 di atas.
   - **Verifikasi independen koordinator pada Review3:** `node --test tests/staging-database-metadata-audit.test.cjs tests/bulk-import-read-safety.test.cjs tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/order-revocation-provenance.test.cjs tests/mentor-assignment-read-safety.test.cjs` → **440 pass / 0 fail/cancel/skip**, 96 top-level entries, durasi 13,310.256684 ms. Log `/tmp/e17-db-a2-review3-regression.log`; log sementara dapat hilang. Koreksi akhir sesudah run hanya dokumentasi. Ini bukan seluruh tes repo atau validasi PostgreSQL/RLS/JWT/transaksi/browser. Tidak ada tsc/lint/build baru pada scope laporan ini.
4. **Integritas Pohon Kerja Repositori:**
   - Berdasarkan pemeriksaan snapshot terpilih koordinator (`355 selected EXCLUDES data`), 353 berkas tidak berubah + 2 dokumen koordinator + 1 laporan analisis baru ini. Pemeriksaan cakupan terbatas ini bukan atestasi penuh seluruh pohon kerja (*full-tree attestation*). Tepat 1 berkas laporan diubah pada lingkup ini: `docs/audit/STAGING_DATABASE_METADATA_COMPARISON_DB_A2.md`.
