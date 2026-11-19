# Audit DB-A4: Komparasi Definisi Nyata Database Staging vs Sumber Backend & Analisis Semantik Kontrak Bersyarat

**Status Dokumen**: **ACCEPTED — OFFLINE DEFINITION/SOURCE ANALYSIS ONLY** (setelah dua penolakan review dan koreksi dokumentasi lokal koordinator; bukan penerimaan keamanan runtime atau izin migrasi)  
**Sasaran Lingkungan**: Proyek Supabase **`e17course-staging`** (PostgreSQL 17.11: `server_version_num = 170011`)  
**Lingkup Tugas**: DB-A4 — Analisis Offline Komparasi Definisi Nyata Hasil Ekspor DB-A3 vs Sumber Backend & Penilaian Semantik Kontrak Bersyarat  
**Berkas Hasil**: HANYA berkas ini (`docs/audit/STAGING_DATABASE_DEFINITION_COMPARISON_DB_A4.md`)  
**Sifat Analisis**: Analisis Statis & Komparasi Offline Lokal Murni — Tanpa Akses Jaringan, Mesin Database Aktif, atau Eksekusi Runtime oleh Agen  

---

## 1. Provenance Masukan, Integritas Berkas, dan Batasan Otoritas

### 1.1 Provenance dan Integritas Snapshot Masukan
Analisis DB-A4 ini didasarkan pada berkas ekspor plaintext DB-A3 dan snapshot metadata DB-A2 yang telah diverifikasi integritas kriptografisnya menggunakan algoritma SHA-256 secara independen:

1. **Berkas Ekspor Definisi Nyata (DB-A3)**:
   - Jalur berkas: `/mnt/c/Users/USER/Downloads/staging_db_a3_definitions .json` (terdapat spasi sebelum ekstensi `.json`).
   - Ukuran berkas: **61.033 bytes**.
   - Nilai hash SHA-256: `7e137721fabb06fbf8929e11cd3e1dcf3baf9efc70e187c1dc56bfb77d4699cd`.
   - Format amplop: Array 1 elemen berisi objek dengan penunjuk root `/0/definition_audit_payload` (atau secara logis `/definition_audit_payload`). Berkas diproses dengan pembaca sadar UTF-8 tanpa BOM dan tanpa kunci duplikat.
   - Riwayat eksekusi: Kueri dieksekusi secara mandiri oleh operator melalui Supabase SQL Editor. Operator telah mengonfirmasi pemeriksaan lokal di luar repositori git sebelum penyerahan dan tidak menemukan kredensial rahasia yang tertanam.
2. **Berkas Snapshot Metadata Terdahulu (DB-A1 / DB-A2)**:
   - Jalur berkas: `/mnt/c/Users/USER/Downloads/staging.json`.
   - Ukuran berkas: **2.940.156 bytes**.
   - Nilai hash SHA-256: `c9b12236657d07c8edf2d4d48e07b4e44bcfba30372654f5b260698c5e7d9637`.
3. **Dokumen Laporan Audit DB-A2 (Diterima Koordinator)**:
   - Jalur berkas: `docs/audit/STAGING_DATABASE_METADATA_COMPARISON_DB_A2.md`.
   - Nilai hash SHA-256: `36124bf7c18bfaa05628900d3d063688a04086e0adc7683d29bc08ccb809d27a`.
4. **Kueri SQL Audit DB-A3 (Status Beku / Frozen)**:
   - Jalur berkas: `docs/audit/STAGING_DATABASE_DEFINITION_AUDIT_DB_A3.sql`.
   - Nilai hash SHA-256: `6c4310bfe2ded5f0c83ec138ec5f299fb955b2702ebed1948c24946b1f199b27`.
5. **Verifikasi Silang Independen Koordinator (`/tmp/e17-db-a4-coordinator-check.py` + `.log`)**:
   - Koordinator utama secara independen telah menjalankan skrip verifikasi silang menyeluruh yang memastikan:
     - Identitas masukan 9 fungsi divalidasi terhadap whitelist schema/nama/argumen; badan MD5/panjang dan metadata terpilih (OID, prokind, flags, defaults, search_path) cocok dengan tangkapan lama (OLD). Ini tidak membuktikan kesetaraan seluruh konfigurasi fungsi.
     - 11 tabel kebijakan terdaftar dan 36 kebijakan RLS cocok identitas nama, peran, perintah, dan status permisif dengan tangkapan lama.
     - Berdasarkan metadata tangkapan lama (OLD DB-A1), ke-11 tabel kebijakan memiliki izin relasi (relation grants) 4 DML (SELECT, INSERT, UPDATE, DELETE) aktif untuk peran yang relevan.
     - Ketiadaan kolom `enrollments.tier` berasal dari inventori skema tangkapan lama (OLD metadata DB-A1/DB-A2) dan **TIDAK DIPERBARUI ULANG** oleh kueri definisi targeted DB-A3.
     - Kecocokan identitas badan fungsi dan kebijakan RLS antara ekspor DB-A3 dan snapshot lama tidak boleh dicampuradukkan (*conflated*) sebagai bukti bahwa seluruh skema database saat ini tidak mengalami perubahan lain di luar whitelist.
   *(Pemeriksaan ini dikutip sebagai verifikasi independen yang dijalankan oleh koordinator, bukan pengujian milik coder).*

### 1.2 Operator Attestation & Batasan Otoritas
1. **Operator Attestation Pemilih Proyek Diterima**:
   Operator mengonfirmasi secara langsung bahwa saat kueri DB-A3 dijalankan di antarmuka Supabase, pemilih proyek (*project selector*) yang aktif dan diverifikasi secara visual adalah **`e17course-staging`**. Konfirmasi ini dicatat sebagai **OPERATOR ATTESTATION DITERIMA** (bukan verifikasi kriptografis independen oleh agen). Tidak ada otoritas basis data tambahan yang diberikan kepada agen.
2. **Nilai `current_database = 'postgres'`**:
   Nilai `current_database` yang teramati pada metadata ekspor adalah `'postgres'`. Pengamatan ini konsisten dengan basis data default sesi PostgreSQL pada infrastruktur Supabase, namun nama basis data itu sendiri bukan merupakan bukti pembeda unik proyek tanpa pengesahan operator di atas.
3. **Penegasan Batasan Metodologis**:
   - Keberhasilan eksekusi SQL katalog **BUKAN** bukti berfungsinya keamanan RLS runtime, bukan bukti ketiadaan celah logika, dan bukan jaminan performa.
   - Versi kode sumber backend yang diperiksa adalah pohon kerja lokal saat ini, **BUKAN** jaminan identik dengan kode yang sedang ter-deploy di server hosting.
   - Kecocokan sidik jari teks (MD5 dan panjang karakter Unicode) adalah *syntax fingerprints*, **BUKAN** bukti semantik menyeluruh bahwa seluruh konfigurasi DDL, default grants, atau riwayat migrasi fisik identik secara absolut.
   - Penemuan katalog migrasi pada kueri ini berstatus *catalog discovery only*; tabel pelacak `supabase_migrations.schema_migrations` teramati tidak ada (`table_exists = false`), dan tidak ada klaim apakah migrasi fisik pernah atau belum pernah dijalankan secara administratif.
   - Pemeriksaan manifes snapshot terpilih (`/tmp/e17-db-a4-before.vnn4ebf8/manifest.json` sebanyak 348 berkas) mengonfirmasi 346 berkas tidak berubah dan 2 dokumen koordinasi. Perlu ditegaskan bahwa pemeriksaan `git status` pohon kerja yang kotor merupakan inspeksi lokal semata, bukan baseline murni (*pristine baseline*).

---

## 2. Validasi Gerbang Preflight & Rekonsiliasi Kardinalitas (Gate & Counts)

### 2.1 Hasil Gerbang Preflight Tipologi Fail-Closed
Gerbang preflight (`preflight_gate`) pada kueri DB-A3 dirancang fail-closed untuk melindungi pemanggilan helper deparsing PostgreSQL (`pg_get_expr`, `pg_get_viewdef`, `pg_get_triggerdef`) dari tipe data kustom di luar bootstrap core internal.
- Penunjuk JSON: `/0/definition_audit_payload/preflight_gate`
- Kebijakan gerbang: `FAIL_CLOSED: Any non-core pg_type typoutput or nonzero typmodout routine disables all deparse expression extraction while emitting safe metadata.`
- Status kelulusan gerbang (`preflight_passed`): **`true`**
- Total tipe data diperiksa (`total_types_checked`): **843**
- Tipe data tidak tepercaya ditemukan (`untrusted_types_count`): **0**
- Daftar tipe data tidak tepercaya (`untrusted_types_list`): `[]` (kosong)

Gerbang preflight dinyatakan **LOLOS (PASSED)**. Teks ekspresi predikat RLS, klausa batasan CHECK, nilai default, dan definisi view diekstrak secara sah tanpa pemblokiran (*not blocked*).

### 2.2 Rekonsiliasi Kardinalitas Target vs Objek Teramati
Kueri DB-A3 beroperasi dengan whitelist bertarget sempit. Berikut adalah rekonsiliasi antara jumlah target yang teramati dalam muatan ekspor:

| Kategori Objek Terdaftar | Target Sesi | Hitungan Teramati Ekspor | Status Rekonsiliasi | Penunjuk JSON Root |
| :--- | :---: | :---: | :---: | :--- |
| **Routines (Fungsi SQL/PLpgSQL)** | 9 | 9 | **9 PRESENT** | `/0/definition_audit_payload/routines` |
| **Policy Tables (Tabel Terdaftar)** | 11 | 11 | **11 PRESENT** | `/0/definition_audit_payload/policy_tables` |
| **RLS Policies (Kebijakan Baris)** | 36 | 36 | **36 PRESENT** | `/0/definition_audit_payload/policies` |
| **Check Constraints** | 2 | 2 | **2 PRESENT** | `/0/definition_audit_payload/check_constraints` |
| **Default Expressions** | 5 | 5 | **4 PRESENT + 1 ABSENT** | `/0/definition_audit_payload/default_expressions` |
| **View Definitions** | 1 | 1 | **1 PRESENT** | `/0/definition_audit_payload/view_definitions` |
| **Trigger Definitions (Non-Internal)** | 1 | 1 | **1 PRESENT** | `/0/definition_audit_payload/trigger_definitions` |
| **Migration History Table Columns** | 0 | 0 | **TABLE ABSENT (0 cols)** | `/0/definition_audit_payload/migration_history_discovery` |

*Catatan Ruang Lingkup*:  
Kueri DB-A3 ini dibatasi secara spesifik pada whitelist di atas dan tidak dirancang untuk menemukan ulang (*rediscover*) ketiadaan tabel `portfolio_publication_consents`, RPC `set_enrollment_tier`, atau RPC chat yang telah tercatat pada laporan DB-A2. Hitungan 36 kebijakan RLS dan 11 tabel merupakan hitungan objek nyata yang teramati pada katalog staging.

---

## 3. Analisis Semantik 9 Badan Rutin (Fungsi SQL/PLpgSQL), Flags & Jalur Pencarian

Panjang karakter Unicode (`source_body_char_length`) dan hash MD5 (`source_body_hash`) dari seluruh 9 badan rutin telah dihitung ulang secara independen menggunakan skrip Python UTF-8 murni dan cocok 100% dengan metadata ekspor:
- Normalisasi baris baru (CRLF/LF) dilakukan untuk perbandingan teks lokal.
- Kecocokan hash teks dibatasi sebagai representasi sintaksis (*bounded syntax fingerprint*) dan tidak boleh dianggap sebagai bukti otomatis ekuivalensi semantik atau ketiadaan efek samping pada runtime.

### 3.1 `public.app_is_admin()`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/0`
- **Konfigurasi Katalog**: `LANGUAGE sql`, `STABLE`, `SECURITY DEFINER`, `search_path = ['search_path=""']`.
- **Panjang Karakter & Hash MD5**: 99 karakter | MD5: `900fe66c6d1834ba4e84da55a3222be8`.
- **Cuplikan Semantik**:
  ```sql
  select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)
  ```
- **Analisis Semantik & Kualifikasi Keamanan**:
  Kueri mengkualifikasi tabel `public.users` secara eksplisit dan memanggil fungsi identitas sesi `auth.uid()`. Konfigurasi `search_path = ''` membatasi resolusi objek tanpa jalur skema default. Evaluasi `coalesce(..., false)` menghasilkan nilai `false` jika pemanggil tidak memiliki sesi atau baris profil di `public.users`.
- **Komparasi Repositori**:
  Teks ternormalisasi cocok dengan baseline `docs/staging/01_public_schema_baseline.sql:225-231`.

### 3.2 `public.app_is_lms_member()`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/1`
- **Konfigurasi Katalog**: `LANGUAGE sql`, `STABLE`, `SECURITY DEFINER`, `search_path = ['search_path=public']`.
- **Panjang Karakter & Hash MD5**: 56 karakter | MD5: `3b462c87841b2383f20155b8fbe0bddb`.
- **Cuplikan Semantik**:
  ```sql
  select app_my_role() in ('admin','mentor','siswa')
  ```
- **Analisis Semantik & Diskrepansi Predikat**:
  Helper ini menjadi tumpuan predikat RLS pada 4 tabel utama LMS (`batch_mentors`, `bulk_import_jobs`, `certificates`, `enrollments`). Karena peran `'siswa'` dimasukkan ke dalam daftar anggota LMS, maka pada kebijakan RLS yang hanya mengevaluasi `app_is_lms_member()`, peran siswa memiliki kecocokan predikat untuk operasi mutasi (INSERT, UPDATE, DELETE). Kualifikasi izin nyata diuraikan pada Bagian 4. Jalur pencarian tercatat `search_path=public`.
- **Komparasi Repositori**:
  Teks ternormalisasi cocok dengan baseline `docs/staging/01_public_schema_baseline.sql:237-243`.

### 3.3 `public.app_my_role()`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/2`
- **Konfigurasi Katalog**: `LANGUAGE sql`, `STABLE`, `SECURITY DEFINER`, `search_path = ['search_path=""']`.
- **Panjang Karakter & Hash MD5**: 63 karakter | MD5: `6e4f6dff524d133049614584659709d5`.
- **Cuplikan Semantik**:
  ```sql
  select u.role from public.users u where u.id = auth.uid()
  ```
- **Analisis Semantik**:
  Membaca kolom peran `u.role` dari `public.users` berdasarkan `auth.uid()`. Resolusi tabel dikualifikasi eksplisit dengan `search_path = ''`.
- **Komparasi Repositori**:
  Teks ternormalisasi cocok dengan baseline `docs/staging/01_public_schema_baseline.sql:249-255`.

### 3.4 `public.confirm_checkout_order(uuid, uuid, text, timestamptz)`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/3`
- **Konfigurasi Katalog**: `LANGUAGE plpgsql`, `VOLATILE`, `SECURITY DEFINER`, `search_path = ['search_path=public']`.
- **Panjang Karakter & Hash MD5**: 6.585 karakter | MD5: `8f53d30c0fd63982b48f8b870de80aed`.
- **Analisis Semantik Alur Transaksi**:
  1. *Otorisasi Admin & Penguncian Baris*: Memeriksa `public.app_is_admin()` lalu mengeksekusi `SELECT * INTO v_order FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;`. Kunci baris ini mengamankan pesanan spesifik (`p_order_id`) dari pemrosesan ganda konkuren pada baris pesanan yang sama, tetapi **TIDAK MENCEGAH** kondisi balapan lintas pesanan (*cross-order race conditions*) untuk akun pengguna yang sama jika terdapat beberapa pesanan berbeda yang diproses serentak.
  2. *Validasi Integritas*: Menolak jika pesanan tidak ditemukan, status bukan `'pending'`, `user_id` kosong, atau bukti bayar belum diunggah.
  3. *Validasi Tier Pesanan*: Memeriksa `v_order.tier_type IN ('junior', 'expert', 'complete', 'bootcamp')`.
  4. *Percabangan Mentoring/Bootcamp (`expert`, `complete`, `bootcamp`)*:
     - Mewajibkan `p_batch_id` dan memvalidasi relasi `marketing_programs.lms_program_id`.
     - Memperbarui `users.role = 'siswa'` jika `role IS NULL`.
     - Kueri enrollment memuat:
       ```sql
       SELECT id, tier INTO v_enroll, v_old_tier FROM public.enrollments WHERE user_id = v_order.user_id AND batch_id = p_batch_id;
       ...
       INSERT INTO public.enrollments (..., tier) VALUES (..., v_order.tier_type) RETURNING id INTO v_enroll;
       ...
       UPDATE public.enrollments SET tier = v_order.tier_type WHERE id = v_enroll;
       ```
       **Hambatan Eksekusi Bersyarat Berbasis Inventori Lama**: Ketiadaan kolom `tier` pada `public.enrollments` berasal dari inventori skema tangkapan lama (DB-A1/DB-A2) yang tidak diperbarui ulang oleh kueri sempit DB-A3. Bila kondisi skema lama tersebut masih bertahan pada database aktif, cabang ini diperkirakan gagal dengan eksepsi SQL runtime (`undefined_column` / SQLSTATE `42703`). Transaksi di dalam RPC dibatalkan secara otomatis oleh mesin database.
     - *Penanganan Peringkat Tier*: Logika perbandingan peringkat menggunakan ekspresi `CASE` dengan fallback `ELSE 1`. Bila `v_old_tier` bernilai `NULL` atau string di luar daftar, peringkat dievaluasi sebagai 1.
  5. *Percabangan Junior (`junior`)*:
     - Menetapkan `v_enroll := NULL` dan `v_video_tier := 'junior'`.
     - Menghindari percabangan tabel `enrollments`. Namun, bypass percabangan enrollment ini **TIDAK MEMBUKTIKAN** bahwa seluruh alur checkout junior berhasil tuntas tanpa kendala pada operasi berikutnya (`video_access`, notifikasi, audit).
  6. *Pemberian Akses Video & Pembaruan Pesanan*:
     - Menyisipkan/memperbarui rekaman pada `public.video_access` dengan klausa `ON CONFLICT (user_id, program_id) DO UPDATE`.
     - Memperbarui `checkout_orders.status = 'confirmed'`, `access_granted = true`.
- **Komparasi Repositori**:
  Teks ternormalisasi cocok dengan baseline `docs/staging/01_public_schema_baseline.sql:261-469`.
- **Korelasi Wrapper Backend**:
  Pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:738-764`:
  - Wrapper mendefinisikan `const validTiers: Tier[] = ['junior', 'expert', 'complete']` (baris 738).
  - Wrapper menolak permintaan sebelum RPC jika `orderData.tier_type` bukan salah satu dari ketiga tier tersebut (baris 739-741). Oleh karena itu, pesanan dengan tier `'bootcamp'` ditolak di lapisan wrapper TypeScript sebelum mencapai fungsi database RPC.
  - Parameter kedaluwarsa dikirimkan dengan sintaks eksak: `p_expires_at: expiresAt ? new Date(expiresAt).toISOString() : null` (baris 747).
  - Sinkronisasi status `'paid'` (baris 757-764) dieksekusi secara terpisah di luar transaksi RPC menggunakan instance `createAdminClient()`; kegagalan pada pembaruan lanjutan ini tidak tercakup oleh atomisitas transaksi SQL RPC.

### 3.5 `public.ensure_marketing_profile()`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/4`
- **Konfigurasi Katalog**: `LANGUAGE plpgsql`, `VOLATILE`, `SECURITY DEFINER`, `search_path = ['search_path=""']`.
- **Panjang Karakter & Hash MD5**: 1.373 karakter | MD5: `cd6425b400e82b287ca7c080dcc1c443`.
- **Analisis Semantik**:
  1. Memvalidasi `auth.uid()` dan mengambil email/metadata dari `auth.users`.
  2. Menyisipkan profil ke `public.users` dengan nilai peran eksplisit `role = NULL` (`ON CONFLICT (id) DO NOTHING`).
  3. Memeriksa peran hasil simpan: jika `role IS NULL` (calon pembeli mandiri), menyisipkan prospek ke `public.marketing_leads` (`source = 'web_register'`, `status = 'new'`).
- **Komparasi Repositori**:
  Definisi teks berbeda dari baseline skema `docs/staging/01_public_schema_baseline.sql:479-513`, namun cocok persis dengan definisi draf migrasi `supabase/migrations/20261019000003_signup_role_and_crm_security.sql:290-344`. Hal ini mengindikasikan bahwa badan fungsi di staging telah mencerminkan pengetatan profil pendaftaran calon pembeli.

### 3.6 `public.generate_certificate_number(varchar, int4)`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/5`
- **Konfigurasi Katalog**: `LANGUAGE plpgsql`, `VOLATILE`, `SECURITY INVOKER` (`is_security_definer = false`), `search_path = []`.
- **Panjang Karakter & Hash MD5**: 674 karakter | MD5: `10569f444c8b630ba01c254e962e5262`.
- **Analisis Semantik Konstruksi String & Indeks Token**:
  - Teks pembentukan nomor:
    ```sql
    v_result := 'E17/' || p_program_code || '/BATCH-' ||
      LPAD(p_batch_number::varchar, 2, '0') || '/' ||
      v_month_roman || '/' || v_year || '/' ||
      LPAD(v_sequence::varchar, 4, '0');
    ```
  - Dekonstruksi token berdasarkan pemisah garis miring (`/`):
    1. Token 1: `'E17'`
    2. Token 2: `p_program_code`
    3. Token 3: `'BATCH-' || LPAD(p_batch_number::varchar, 2, '0')`
    4. Token 4: `v_month_roman`
    5. Token 5: `v_year`
    6. Token 6: `LPAD(v_sequence::varchar, 4, '0')`
  - Kueri urutan mengeksekusi `SPLIT_PART(certificate_number, '/', 6)`. Indeks ke-6 secara struktur adalah komponen nomor urut (`v_sequence`), **BUKAN TAHUN** (tahun berada pada token ke-5). Pengambilan indeks 6 oleh fungsi database adalah tepat secara posisi token.
- **Karakteristik PostgreSQL `LPAD` & Risiko Konkurensi**:
  1. *Perilaku Pemotongan PostgreSQL `LPAD`*: Berdasarkan semantik resmi mesin PostgreSQL, fungsi `lpad(string, length, fill)` akan **MEMOTONG (TRUNCATE)** string masukan dari sisi kanan jika panjang string melebihi parameter `length`. Oleh sebab itu:
     - Jika `v_sequence` melebihi 9999 (misal: 10000), `LPAD('10000', 4, '0')` menghasilkan `'1000'`, yang berisiko menghasilkan nomor terpotong atau kandidat duplikat.
     - Jika `p_batch_number` melebihi 99 (misal: 100), `LPAD('100', 2, '0')` menghasilkan `'10'`.
  2. *Konflik Konkurensi `MAX + 1` vs Batasan UNIQUE*: Dua transaksi bersamaan dapat menghitung nilai kandidat `v_sequence` yang sama. Namun, jika batasan unik `certificates_certificate_number_key UNIQUE (certificate_number)` dari tangkapan lama masih aktif berlaku di database saat ini, potensi nomor duplikat yang persis sama **TIDAK DAPAT TERSIMPAN** ke dalam tabel; transaksi yang datang belakangan akan ditolak dengan pelanggaran batasan unik.
  3. *Risiko Casting Runtime*: Jika terdapat baris sertifikat dengan format non-standar di mana token ke-6 memuat karakter non-angka, fungsi akan melempar eksepsi runtime pada `CAST(... AS INT)`.
- **Status Pemanggil Backend**:
  Berdasarkan pencarian statis kode sumber lokal pada direktori `src/`, tidak ditemukan berkas server yang memanggil RPC `generate_certificate_number`. Komponen antarmuka penerbitan sertifikat admin (`src/app/(lms)/(dashboard)/admin/batches/[batchId]/certificate-manager.tsx:172`) membentuk nilai `certificate_number` secara mandiri. Meskipun demikian, batasan pencarian statis repositori ini tidak membuktikan bahwa fungsi tersebut benar-benar yatim (*orphan*) di luar repositori (misalnya skrip eksternal atau endpoint deployed yang tidak terlacak).
- **Komparasi Repositori**:
  Teks ternormalisasi cocok dengan baseline `docs/staging/01_public_schema_baseline.sql:523-547`.

### 3.7 `public.get_user_role(uuid)`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/6`
- **Konfigurasi Katalog**: `LANGUAGE plpgsql`, `VOLATILE`, `SECURITY DEFINER`, `search_path = []`.
- **Panjang Karakter & Hash MD5**: 129 karakter | MD5: `79b73641d56d4e582e61ad0e23d91b6e`.
- **Analisis Semantik & Catatan Jalur Pencarian**:
  `search_path_config: []` berarti tidak ada pengaturan search_path lokal fungsi yang diekspor, bukan `SET search_path = ''`; resolusi mengikuti konteks sesi efektif. Badan membaca `public.users.role` untuk parameter `user_id` yang diberikan, tanpa mengikat parameter itu ke `auth.uid()` atau memeriksa admin. Metadata OLD mencatat hak EXECUTE bagi anon/authenticated; potensi pembacaan peran akun lain melalui fungsi DEFINER perlu ditinjau dengan schema USAGE, konteks owner, dan eksposur API aktual. Bukan bukti eksploitasi runtime atau izin mengeksekusi fungsi ini.
- **Komparasi Repositori**:
  Teks ternormalisasi cocok dengan baseline `docs/staging/01_public_schema_baseline.sql:555-563`.

### 3.8 `public.guard_users_role()`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/7`
- **Konfigurasi Katalog**: `LANGUAGE plpgsql`, `VOLATILE`, `SECURITY DEFINER`, `search_path = ['search_path=""']`.
- **Panjang Karakter & Hash MD5**: 1.468 karakter | MD5: `5e1260acb32cdf73ae48e85d861fe128`.
- **Analisis Semantik & Evaluasi Konteks Peran**:
  1. *Evaluasi Konteks Tepercaya*:
     ```sql
     v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);
     IF v_effective_role IN ('postgres', 'service_role', 'supabase_admin') THEN
       v_is_privileged := true;
     END IF;
     ```
     Fungsi mempercayai nilai sesi `current_setting('role')` dan fallback ke `session_user`, **BUKAN** `current_user`. Fungsi ini tidak mempercayai metadata klien mentah (`user_metadata`).
  2. *Penegakan Batasan Mutasi Peran*:
     Jika bukan pemanggil istimewa dan bukan admin (`public.app_is_admin()` bernilai false):
     - Pada `INSERT`: Menolak jika `NEW.role IS NOT NULL` (pendaftaran mandiri dilarang menetapkan peran).
     - Pada `UPDATE`: Menolak jika `NEW.role IS DISTINCT FROM OLD.role` (pengguna dilarang mengubah perannya sendiri).
  3. *Tingkat Perlindungan*: Pemicu ini memberikan proteksi nyata terhadap eskalasi peran mandiri melalui operasi DML biasa.
- **Komparasi Repositori**:
  Definisi teks berbeda dari baseline `docs/staging/01_public_schema_baseline.sql:571-597`, namun cocok persis dengan draf migrasi `supabase/migrations/20261019000003_signup_role_and_crm_security.sql:186-227`.

### 3.9 `public.sync_curriculum_lms_and_marketing(uuid, text)`
- **Penunjuk JSON**: `/0/definition_audit_payload/routines/8`
- **Konfigurasi Katalog**: `LANGUAGE plpgsql`, `VOLATILE`, `SECURITY DEFINER`, `search_path = ['search_path=""']`.
- **Panjang Karakter & Hash MD5**: 5.777 karakter | MD5: `eda5321a16205517bff959273e540730`.
- **Analisis Semantik & Pemeriksaan Batas Program**:
  1. *Otorisasi Admin Fail-Closed*: Memeriksa autentikasi via `IF auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false) THEN RAISE EXCEPTION ... USING ERRCODE = '42501'; END IF;`.
  2. *Validasi Arah*: Menolak nilai parameter di luar allowlist `'pull_from_lms'` atau `'push_to_lms'`.
  3. *Cabang `push_to_lms`*:
     ```sql
     IF r_curr.program_session_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.program_sessions WHERE id = r_curr.program_session_id) THEN
       UPDATE public.program_sessions
       SET title = r_curr.title, description = COALESCE(r_curr.description, description), ...
       WHERE id = r_curr.program_session_id;
     ```
     Pengecekan ini memverifikasi bahwa `id = r_curr.program_session_id` ada pada tabel `public.program_sessions`, namun **TIDAK MENYARING** `WHERE program_id = v_lms_id`. Jika rekaman pada `marketing_program_curriculum` secara keliru mengaitkan sesi milik program LMS lain, pembaruan akan menimpa judul/deskripsi sesi program lain tersebut (*cross-program link*). Namun, karena mutasi langsung pada `marketing_program_curriculum` dibatasi oleh kebijakan admin di luar ekspor, potensi ini memerlukan prasyarat integritas data awal yang salah dan bukan celah eksploitasi terbuka untuk peran non-admin.
- **Komparasi Repositori**:
  Definisi teks berbeda dari baseline `docs/staging/01_public_schema_baseline.sql:649-792`, namun cocok persis dengan draf migrasi `supabase/migrations/20261019000002_marketing_rpc_security.sql:36-179`.

---

## 4. Analisis 36 Kebijakan Keamanan Tingkat Baris (RLS Policies)

Seluruh 36 kebijakan RLS pada 11 tabel terdaftar berstatus `is_permissive = true`. Dalam model PostgreSQL, beberapa kebijakan permisif pada perintah dan peran yang sama dievaluasi dengan logika **OR**.

### 4.1 Mekanisme Bypass RLS & Penegakan Tingkat Tabel
1. **Pengecualian Pemilik Tabel (*Table Owner Bypass*)**:
   Secara default dalam PostgreSQL, pemilik relasi (*table owner*) mengabaikan seluruh kebijakan RLS kecuali atribut `FORCE ROW LEVEL SECURITY` (`ALTER TABLE ... FORCE ROW LEVEL SECURITY`) diaktifkan pada tabel tersebut. Pada ekspor DB-A3, seluruh 11 tabel kebijakan teramati memiliki atribut `row_security_forced: false` (`row_security_enabled: true`). Hal ini berarti peran pemilik tabel dapat memutasi data tanpa terikat oleh predikat kebijakan RLS yang diekstrak.
2. **Pengecualian Superuser & BypassRLS**:
   Peran basis data dengan atribut `SUPERUSER` atau `BYPASSRLS` (seperti peran pemeliharaan internal Supabase) mengabaikan RLS terlepas dari apakah `FORCE ROW LEVEL SECURITY` aktif atau tidak.
3. **Konteks Sesi & Header Klien**:
   Klien aplikasi yang diinisialisasi melalui SDK dapat mengirimkan header autentikasi atau token JWT yang menentukan peran efektif sesi database di PostgREST (`anon`, `authenticated`, dsb.). Keberadaan inisialisasi client tidak serta-merta menjamin bypass RLS tanpa verifikasi kredensial dan header sesi nyata yang dikirimkan ke database.

### 4.2 Pemetaan Predikat Kebijakan per Tabel

#### 1. `public.batch_mentors` (4 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/0` s/d `3`
- Perintah & Peran: SELECT (`r`), INSERT (`a`), UPDATE (`w`), DELETE (`d`) untuk peran `authenticated`.
- Predikat: Seluruh operasi menggunakan `USING: app_is_lms_member()` dan/atau `WITH CHECK: app_is_lms_member()`.
- **Kualifikasi Semantik Keamanan**:
  Predikat RLS database mengizinkan setiap anggota LMS (termasuk `'siswa'`) memenuhi syarat baris untuk membaca dan memutasi penugasan mentor. Meskipun demikian, keberhasilan mutasi nyata di runtime tetap bergantung pada status hak akses relasi (GRANT DML tingkat tabel), keberadaan pemicu penolak di luar ekspor, batasan foreign key, serta ada/tidaknya endpoint rute langsung yang diekspos kepada peran klien.

#### 2. `public.bulk_import_jobs` (4 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/4` s/d `7`
- Predikat: 4 kebijakan SELECT, INSERT, UPDATE, DELETE untuk peran `authenticated` dengan predikat `app_is_lms_member()`.
- **Kualifikasi Semantik**: Riwayat dan status pekerjaan impor massal memiliki predikat RLS yang cocok untuk seluruh anggota LMS.

#### 3. `public.certificates` (4 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/8` s/d `11`
- Predikat: 4 kebijakan SELECT, INSERT, UPDATE, DELETE untuk peran `authenticated` dengan predikat `app_is_lms_member()`.
- **Kualifikasi Semantik**: Predikat RLS tabel sertifikat tidak membatasi mutasi hanya kepada admin.

#### 4. `public.chat_participants` (3 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/12` s/d `14`
- Rincian Predikat & Celah Semantik:
  - `Users can view all participants` (cmd: `r`, peran: `PUBLIC`) -> USING: `true`. Mengizinkan pembacaan seluruh partisipan ruang obrolan oleh siapapun yang memiliki akses kueri.
  - `Users can add themselves to rooms (via server)` (cmd: `a`, peran: `PUBLIC`) -> WITH CHECK: `(auth.uid() IS NOT NULL)`.  
    **TEMUAN STRUKTUR PREDIKAT BERPRIORITAS TINGGI (eksploitabilitas runtime belum diuji)**: Kebijakan INSERT ini **TIDAK MENGIKAT** `user_id = auth.uid()`. Pemeriksaan hanya mensyaratkan `auth.uid() IS NOT NULL`. Secara teori predikat, pemanggil terautentikasi dapat menyisipkan baris partisipan untuk pengguna lain (`user_id` milik orang lain) ke ruang obrolan manapun.
  - `Users can update their own last_read_at` (cmd: `w`, peran: `PUBLIC`) -> USING: `(user_id = auth.uid())`, WITH CHECK: `None`.  
    Karena tidak mendefinisikan ekspresi `WITH CHECK` eksplisit, PostgreSQL menggunakan ekspresi `USING` sebagai fallback. Pengguna dapat memperbarui baris miliknya, namun kebijakan ini tidak mengunci kolom lain (misalnya memindahkan `room_id`) jika tidak ada pemicu terpisah yang mengawalnya.
  - Dampak terhadap Isolasi Pesan: Karena kebijakan penyisipan partisipan tidak membatasi room atau user target secara ketat, integritas isolasi pembacaan pesan pada tabel `messages` dapat terdegradasi.

#### 5. `public.chat_rooms` (2 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/15` s/d `16`
- Predikat:
  - `Users can view rooms they are in` (cmd: `r`, peran: `PUBLIC`) -> USING: EXISTS pada `chat_participants`.
  - `Users can create rooms` (cmd: `a`, peran: `PUBLIC`) -> WITH CHECK: `(auth.uid() IS NOT NULL)`.

#### 6. `public.checkout_orders` (4 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/17` s/d `20`
- Rincian Predikat Eksak:
  - `orders_admin_all` (cmd: `*`, peran: `PUBLIC`) -> USING: subquery verifikasi admin di tabel `users`.
  - `orders_user_insert` (cmd: `a`, peran: `PUBLIC`) -> WITH CHECK: `((user_id = auth.uid()) AND (status = 'pending'::text) AND (confirmed_by IS NULL))`.  
    *Catatan Validasi*: Predikat ini memeriksa ID pengguna, status pending, dan ketiadaan konfirmasi admin, namun **TIDAK MEMVALIDASI** nominal harga (`amount`), kesesuaian tier (`tier_type`), atau program sasaran. Jika rute INSERT database mentah dapat diakses secara langsung oleh klien, pembeli berpotensi menyisipkan pesanan dengan nilai sembarang tanpa melalui Server Actions.
  - `orders_user_read_own` (cmd: `r`, peran: `PUBLIC`) -> USING: `(user_id = auth.uid())`.
  - `orders_user_update_pending` (cmd: `w`, peran: `PUBLIC`) ->:
    - **USING**: `((user_id = auth.uid()) AND (status = 'pending'::text))` *(hanya memfilter pesanan milik sendiri yang berstatus pending)*.
    - **WITH CHECK**: `((user_id = auth.uid()) AND (status = 'pending'::text) AND (confirmed_by IS NULL))` *(memastikan baris hasil pembaruan tetap milik sendiri, pending, dan confirmed_by tetap NULL)*.
- **Kualifikasi Semantik Hak Akses Relasi vs Kolom**:
  Berdasarkan model izin PostgreSQL, izin tingkat tabel bersifat aditif; pencabutan izin kolom secara terpisah tidak dapat menegasikan izin tingkat tabel yang telah diberikan (`GRANT ... ON TABLE`). Apabila peran klien memiliki hak DML di tingkat tabel dan rute API terbuka, proteksi DAL di lapisan aplikasi tidak dapat memblokir mutasi yang dikirim langsung melalui protokol database.

#### 7. `public.enrollments` (4 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/21` s/d `24`
- Predikat: 4 kebijakan SELECT, INSERT, UPDATE, DELETE untuk peran `authenticated` dengan predikat `app_is_lms_member()`.
- **Kualifikasi Semantik**: Predikat pembacaan dan penulisan mencakup seluruh anggota LMS, bukan pembatasan baris kepemilikan sendiri (*not isolated to own rows*).

#### 8. `public.marketing_leads` (2 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/25` s/d `26`
- Predikat:
  - `admin_full_access_marketing_leads` (cmd: `*`, peran: `authenticated`) -> Admin subquery check.
  - `public_insert_marketing_leads` (cmd: `a`, peran: `['anon', 'authenticated']`) -> WITH CHECK: `true`.
- **Kualifikasi Risiko Bisnis**:
  `WITH CHECK: true` tidak membatasi isi kolom prospek maupun kuota pada lapisan predikat ini. Jika penulisan langsung diekspos dengan grants yang sesuai, pemeriksaan formulir aplikasi dapat dilewati sehingga spam/polusi CRM menjadi risiko. Ekspor tidak memeriksa rate limiting, CAPTCHA, gateway, maupun seluruh trigger; tidak adanya kontrol tersebut secara global belum dibuktikan.

#### 9. `public.messages` (2 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/27` s/d `28`
- Predikat: SELECT dan INSERT dibatasi pada keikutsertaan di `chat_participants` dengan pengikatan `sender_id = auth.uid()` saat pengiriman.

#### 10. `public.users` (6 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/29` s/d `34`
- Predikat:
  - `users_delete_admin` (cmd: `d`) -> USING: `app_is_admin()`.
  - `users_insert_own_or_admin` (cmd: `a`) -> WITH CHECK: `app_is_admin() OR ((id = auth.uid()) AND (role IS NULL))`.
  - `users_select_own` (cmd: `r`) -> USING: `(id = auth.uid())`.
  - `users_select_staff` (cmd: `r`) -> USING: `app_my_role() = ANY (ARRAY['admin'::user_role, 'mentor'::user_role])`.  
    **Kualifikasi Paparan Staf**: Predikat ini memberikan akses baca terhadap seluruh baris pengguna kepada siapapun yang memiliki peran admin atau mentor. Hal ini membuka metadata profil seluruh pengguna kepada mentor tanpa penyaringan relasi penugasan batch spesifik.
  - `users_update_admin` (cmd: `w`) -> USING & WITH CHECK: `app_is_admin()`.
  - `users_update_own` (cmd: `w`) -> USING: `(id = auth.uid())`, WITH CHECK: `((id = auth.uid()) AND (NOT (role IS DISTINCT FROM app_my_role())))`.

#### 11. `public.video_access` (1 Kebijakan)
- Penunjuk JSON: `/0/definition_audit_payload/policies/35`
- Predikat: SELECT untuk peran `authenticated` dengan predikat `(auth.uid() = user_id)`. Terisolasi pada baris kepemilikan sendiri.

---

## 5. Analisis View CRM, Check Constraints, Nilai Default & Pemicu (Trigger)

### 5.1 Analisis Statis Semantik View `public.marketing_leads_crm`
- **Penunjuk JSON**: `/0/definition_audit_payload/view_definitions/0`
- **Konfigurasi Katalog**: `security_reloptions: ['security_invoker=true']`, `relation_kind: 'v'`.
- **Karakteristik Definisi Kueri**:
  View memproyeksikan kolom prospek dari `marketing_leads`, nama pengguna dari `users`, serta lateral subquery pesanan terbaru dari `checkout_orders` (`WHERE co.lead_id = ml.id OR (ml.converted_user_id IS NOT NULL AND co.user_id = ml.converted_user_id)`).
- **Evaluasi Semantik Pemanggil (*Invoker*)**:
  Karena menggunakan atribut `security_invoker = true`, evaluasi kueri mengikuti izin relasi (grants) dan kebijakan RLS dari peran pemanggil (*invoker*), bukan pembuat (*definer*):
  - Atribut `security_invoker = true` **BUKAN JAMINAN OTOMATIS AMAN (*NOT ALL-SAFE*)**. Jika peran pemanggil tidak memiliki izin `SELECT` pada tabel dasar (`marketing_leads`), PostgreSQL akan menghasilkan pesan error penolakan izin (*permission denied*), bukan himpunan kosong.
  - Apabila pemanggil adalah sesi biasa (non-owner/non-bypass) yang memiliki izin `SELECT` pada tabel dasar namun kebijakan RLS pada `marketing_leads` (`admin_full_access_marketing_leads`) tidak mencocokkan perannya dan tidak ada kebijakan permisif lain yang berlaku, maka pembacaan pada tabel dasar akan mengembalikan 0 baris.
  - Bila dieksekusi oleh peran `service_role` (tanpa override sesi), kebijakan RLS diabaikan. Evaluasi ini merupakan semantik statis izin; tidak ada eksekusi runtime yang diamati dalam audit DB-A4 ini.

### 5.2 Batasan Nilai (Check Constraints)
Kueri DB-A3 mengekstrak 2 batasan nilai terdaftar:

1. **`enrollments.enrollments_enrollment_source_check`**:
   - Penunjuk JSON: `/0/definition_audit_payload/check_constraints/0`
   - Klausa ekspresi: `(enrollment_source = ANY (ARRAY['manual_admin'::text, 'web_checkout'::text, 'bulk_import'::text, 'marketing'::text]))`
   - Status: `is_validated = true`.

2. **`marketing_program_tiers.marketing_program_tiers_tier_type_check`**:
   - Penunjuk JSON: `/0/definition_audit_payload/check_constraints/1`
   - Klausa ekspresi: `(tier_type = ANY (ARRAY['junior'::text, 'expert'::text, 'complete'::text]))`
   - Status: `is_validated = true`.
   - **Kompatibilitas Domain vs Nilai Bootcamp**:
     Katalog `marketing_program_tiers` membatasi tipe tier hanya pada 3 nilai (`'junior'`, `'expert'`, `'complete'`). Nilai `'bootcamp'` tidak termasuk dalam batasan CHECK tabel ini. Meskipun fungsi database `confirm_checkout_order` mendukung string `'bootcamp'`, domain katalog program marketing saat ini tidak mengizinkan tier tersebut tanpa modifikasi DDL batasan.

### 5.3 Nilai Default Kolom (Default Expressions)
Kueri memeriksa 5 kolom target:

| Tabel | Kolom | Status Ekspor | Ekspresi Nilai Default Terdepars | Penunjuk JSON |
| :--- | :--- | :---: | :--- | :--- |
| `certificates` | `issued_at` | **PRESENT** | `now()` | `/0/definition_audit_payload/default_expressions/0` |
| `enrollments` | `enrollment_source`| **PRESENT** | `'manual_admin'::text` | `/0/definition_audit_payload/default_expressions/1` |
| `enrollments` | `status` | **PRESENT** | `'aktif'::enrollment_status` | `/0/definition_audit_payload/default_expressions/2` |
| `users` | `portfolio_status` | **PRESENT** | `true` | `/0/definition_audit_payload/default_expressions/3` |
| `users` | `role` | **DEFAULT_ABSENT** | `NULL` (*tidak ada klausa default*) | `/0/definition_audit_payload/default_expressions/4` |

*Kualifikasi Semantik Nilai Default*:
1. Keberadaan nilai default `now()` pada `certificates.issued_at` menyediakan nilai otomatis saat kolom diabaikan pada penyisipan, namun **TIDAK MENGGARANSI** nilai non-null apabila pemanggil secara eksplisit menyisipkan nilai `NULL`, kecuali jika kolom tersebut dikawal oleh batasan `NOT NULL`.
2. Status `DEFAULT_ABSENT` pada `users.role` (ketiadaan klausa DEFAULT) sendiri **TIDAK MENGGARANSI** bahwa nilai yang tersimpan selalu `NULL` jika pemanggil mengirimkan nilai peran eksplisit. Perlindungan nilai peran dijamin secara terpisah oleh pemicu `guard_users_role_trg` dan kebijakan RLS `users_insert_own_or_admin` yang secara eksplisit menolak nilai selain `NULL` untuk pendaftar mandiri.

### 5.4 Definisi Pemicu Non-Internal (Trigger Definitions)
- **Penunjuk JSON**: `/0/definition_audit_payload/trigger_definitions/0`
- **Target**: Pemicu `guard_users_role_trg` pada tabel `public.users`.
- **Fungsi Aksi**: `guard_users_role()`
- **Konfigurasi**: `trigger_type_bits = 23` (`BEFORE INSERT OR UPDATE FOR EACH ROW`), `enabled = 'O'` (Origin / Aktif), `is_internal = false`.
- **Evaluasi**: Pemicu aktif di katalog staging dan mengawal setiap mutasi peran pada tabel pengguna.

---

## 6. Korelasi Pemanggil Backend vs Kontrak Database & Dampak Runtime Bersyarat

### 6.1 Pemanggilan `confirm_checkout_order` & Hambatan Bersyarat
- **Lokasi Pemanggil**: `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:743`
- **Kondisi Eksekusi Bersyarat**:
  - Pada baris 738-741, wrapper lokal memvalidasi tier: `const validTiers: Tier[] = ['junior', 'expert', 'complete']`. Jika tipe tier adalah `'bootcamp'` atau tidak valid, wrapper menolak eksekusi secara lokal dan mengembalikan `{ success: false, error: 'Tipe tier tidak valid.' }` sebelum memanggil RPC. Oleh karena itu, klaim bahwa pesanan `'bootcamp'` dapat lolos dari antarmuka ini dan memicu crash database adalah tidak tepat.
  - Parameter dikirim dengan format: `p_expires_at: expiresAt ? new Date(expiresAt).toISOString() : null` (baris 747).
  - Jika pesanan berstatus `'expert'` atau `'complete'` diproses dan lolos validasi awal, fungsi database mengeksekusi manipulasi kolom `tier` pada `public.enrollments`.
  - **Hambatan Bersyarat Berbasis Inventori Lama**: Ketiadaan kolom `tier` pada `public.enrollments` berasal dari inventori skema tangkapan lama (DB-A1/DB-A2) yang tidak diperbarui ulang oleh kueri definisi sempit DB-A3. Bila kondisi skema lama tersebut masih bertahan pada database aktif, cabang ini diperkirakan gagal dengan eksepsi SQL runtime (`undefined_column` / SQLSTATE `42703`). Transaksi di dalam RPC dibatalkan secara otomatis oleh mesin database.
  - Cabang paket `junior` tidak menyentuh tabel `enrollments`. Namun, hal ini tidak menggaransi keberhasilan keseluruhan alur jika terjadi kegagalan pada mutasi `video_access`, audit log, atau pembaruan status terpisah di lapisan Node.

### 6.2 Impor Siswa Massal & Pendaftaran Manual
- **Lokasi Pemanggil**:
  - Impor massal: `src/app/(lms)/(dashboard)/admin/students/import/actions.ts:286-296` menyisipkan `tier` (baris 293).
  - Tambah siswa: `src/app/(lms)/(dashboard)/admin/students/actions.ts:58-66` menyisipkan `tier` (baris 64).
- **Dampak Bersyarat**:
  Kedua fungsi menggunakan `createAdminClient()` (kredensial layanan). Meskipun bypass RLS aktif, penyisipan ke tabel `public.enrollments` akan ditolak oleh PostgreSQL jika kolom fisik `tier` belum ditambahkan ke skema.

### 6.3 Penyetelan Tier Siswa oleh Admin (`set_enrollment_tier`)
- **Lokasi Pemanggil**: `src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts:20`
- **Dampak Bersyarat Berbasis Inventori Lama**:
  Fungsi RPC `set_enrollment_tier` tercatat tidak ada pada inventori metadata tangkapan lama (OLD capture), dan kueri targeted DB-A3 tidak memeriksa fungsi ini sehingga ketiadaannya bukan penemuan baru DB-A3. Jika kondisi itu masih berlaku dan alur mencapai panggilan RPC, pemanggil menerima error SDK/aplikasi; pesan dan kode wire aktual belum diuji.

### 6.4 Persetujuan & Moderasi Publikasi Portofolio
- **Kondisi Inventori Lama**:
  Tabel `portfolio_publication_consents` serta RPC `set_my_portfolio_publication_opt_in` dan `set_portfolio_publication_suspension` tercatat absen pada inventori metadata lama (OLD capture).
- **Penanganan Kontrak Sumber Aktual**:
  - *Getter Status*: `src/lib/portfolio-publication.server.ts:104` melakukan kueri langsung ke tabel `public.portfolio_publication_consents`. Jika tabel belum ada, evaluasi `isCleanSuccessResponse` bernilai false dan getter mengembalikan `{ state: 'unavailable' }` (baris 110).
  - *Setter Pemilik*: `src/lib/portfolio-publication.server.ts:211` memanggil RPC `public.set_my_portfolio_publication_opt_in`.
    - Apabila SDK Supabase menerima respon error terstruktur normal dari database (`error !== null` dengan `code` dan `message` yang valid), baris 265-269 mengembalikan `{ success: false, code: 'FAILED' }`.
    - `'UNCERTAIN'` digunakan untuk throw, envelope/error yang malformed atau tidak konsisten, serta receipt sukses yang tidak valid/tidak terverifikasi; daftar ini mencakup validasi receipt setelah cabang error, bukan hanya catch.
  - *Setter Moderasi Admin*: `src/lib/portfolio-moderation.server.ts:283` memanggil RPC `public.set_portfolio_publication_suspension`.
    - Apabila RPC mengembalikan error database terstruktur:
      - Jika kode error adalah `'P0002'`, baris 336 mengembalikan `{ success: false, code: 'NOT_FOUND' }`.
      - Jika kode error adalah `'42501'`, baris 344 mengembalikan `{ success: false, code: 'UNAUTHORIZED' }`.
      - Untuk kode error basis data lainnya (termasuk ketiadaan fungsi), baris 351 mengembalikan `{ success: false, code: 'FAILED' }`.
    - `'UNCERTAIN'` digunakan untuk throw, envelope/error malformed, dan receipt yang invalid atau tidak berkorelasi dengan target/permintaan. Error terstruktur normal bukan otomatis UNCERTAIN.

### 6.5 Pembuatan Ruang Obrolan & Isolasi Chat
- **Lokasi Pemanggil**:
  - `src/lib/chat-membership.server.ts:35` memanggil RPC `get_or_create_direct_chat_room`.
  - `src/lib/chat-access.server.ts:65` memanggil RPC `app_can_access_chat_room`.
- **Dampak Bersyarat**:
  Kedua fungsi pembantu ini tercatat absen pada inventori lama (OLD capture) dan tidak dievaluasi oleh kueri targeted DB-A3. Jika kondisi itu tetap berlaku dan alur mencapai panggilan tersebut, pemanggil menerima hasil error SDK/aplikasi; tidak ada pengujian chat runtime dalam scope ini.

### 6.6 Keterbatasan Arsitektural Bersyarat
1. *Kredit Checkout Peringkat Tertinggi*: Dalam logika penyesuaian biaya peningkatan pesanan, kredit dihitung berdasarkan nominal pesanan sebelumnya yang terpilih melalui peringkat tier tertinggi (*rank-selected previous order amount*), bukan berdasarkan buku besar pembayaran kumulatif (*cumulative accounting ledger*).
2. *Invarian Asal Pesanan (Order Provenance)*: Penyaringan eksak `checkout_order_id` memverifikasi korelasi, bukan kepemilikan grant yang eksklusif. Bahkan setelah otorisasi admin benar, grant dapat dipakai bersama atau diperbarui pesanan lain; pencabutan harus mempertahankan hak independen yang masih sah. Pengujian autentikasi saja tidak menyelesaikan persoalan provenansi ini.
3. *Kegagalan Parsial Multi-Langkah*: Operasi multi-langkah pada impor massal siswa (pembuatan akun Supabase Auth, baris profil `public.users`, pendaftaran `enrollments`, dan pembaruan peran) serta pemberian hak akses video terpisah tidak diikat oleh satu transaksi terdistribusi komit dua fase. Sistem tidak menyediakan penghapusan otomatis akun Auth (*no automated Auth deletion*), pencobaulangan otomatis (*auto retry*), pengikatan ulang (*rebind*), atau transaksi kompensasi pembatalan (*compensation rollback*).
4. *Persyaratan Ganda Portofolio*: Kontrak lokal mensyaratkan persetujuan eksplisit pemilik (`owner consent`) **DAN** kelolosan moderasi admin (`admin moderation`). Mengaktifkan kembali status moderasi `users.portfolio_status = true` bukan aktivasi akun/peran siswa dan bukan persetujuan pemilik (*resume != consent*).
5. *Status Ketidakpastian (UNKNOWN)*: Kegagalan koneksi atau timeout pada interaksi eksternal berstatus UNKNOWN dan tidak dapat diasumsikan telah mengalami pembatalan (*rollback*) di tingkat penyedia.

---

## 7. Cakupan Peninjauan & Remediasi Terprioritasi (Scopes & Prerequisites)

Sebagai bahan persiapan koordinasi teknis, berikut adalah cakupan peninjauan (*remediation review scopes*) terprioritasi beserta rantai dependensi kompatibilitas sumber kode:

### Cakupan 1: Fondasi Mutasi & Kolom Tier `enrollments` (Dependensi Utama)
- **Target Draf**: Draf `20261019000005_enrollment_mutation_security.sql` mendahului `20261019000006_explicit_enrollment_tier.sql`.
- **Rantai Dependensi**: `000005 -> 000006`.
- **Komponen Teknis**: Penerapan pemicu `guard_enrollment_mutation_trg` (fungsi `guard_enrollment_mutation()`) untuk mengunci mutasi pendaftaran ke admin, diikuti penambahan kolom fisik `tier`, pemicu `guard_enrollment_tier_required_trg` (fungsi `guard_enrollment_tier_required()`), dan penyediaan RPC `set_enrollment_tier(uuid, text)`.
- **Dampak**: Mempersiapkan prasyarat skema agar `confirm_checkout_order` mentoring dan bulk import siswa kompatibel di tingkat kolom.

### Cakupan 2: Pengetatan Mutasi Pembeli `checkout_orders`
- **Target Draf**: Draf `20261019000004_checkout_buyer_write_security.sql`.
- **Karakteristik**: Draf menutup kebijakan INSERT/UPDATE pembeli langsung (`orders_user_insert`, `orders_user_update_pending`); penulisan elevated oleh server tetap memerlukan verifikasi sesi/otorisasi serta whitelist input. Ini bukan klaim bahwa semua mutasi database hanya mungkin dari Server Actions.

### Cakupan 3: Penugasan Mentor & Isolasi Baca Pendaftaran Siswa
- **Target Draf**: Draf `20261019000007_batch_mentor_mutation_security.sql` dan `20261019000008_enrollment_read_isolation.sql`.
- **Rantai Dependensi**: Memerlukan fondasi Cakupan 1 dan penugasan mentor tepercaya (`000005 + 000006 + 000007 -> 000008`).
- **Komponen Teknis**: Pemicu `guard_batch_mentor_mutation_trg` (fungsi `guard_batch_mentor_mutation()`) membatasi mutasi mentor ke admin, disusul isolasi pembacaan baris `enrollments` via helper `app_is_assigned_mentor(uuid)`.

### Cakupan 4: Subsistem Ruang Obrolan Terpercaya
- **Target Draf**: Draf `20261019000009_chat_membership_mutation_security.sql` dan `20261019000010_chat_access_isolation.sql`.
- **Rantai Dependensi**: `000008 -> 000009 -> 000010`.
- **Komponen Teknis**: Pemicu `guard_chat_participant_immutable_identity_trg` dan penyediaan RPC `get_or_create_direct_chat_room(uuid)`, dilanjutkan dengan isolasi akses chat via helper `app_can_access_chat_room(uuid, boolean)`.

### Cakupan 5: Fondasi Keamanan Mutasi Sertifikat (Kohort Mandiri)
- **Target Draf**: Draf `20261019000011_certificate_mutation_security.sql`.
- **Karakteristik Mandiri**: Draf 11 memverifikasi batasan yang sudah ada (tepat 6 batasan: 1 PK, 3 UNIQUE pada `certificate_number`, `verification_code`, `enrollment_id`, dan 2 FK), menambahkan pemicu mutasi `guard_certificate_mutation_trg` (fungsi `guard_certificate_mutation()`), serta menetapkan kebijakan mutasi admin.  
  *Catatan Khusus*: Draf 11 **TIDAK MENGUBAH, MEMPERBAIKI, ATAU MENAMBAHKAN SEQUENCE** pada fungsi `generate_certificate_number`. Peninjauan fungsi generator nomor sertifikat merupakan topik terpisah.

### Cakupan 6: Fondasi Persetujuan Publikasi Portofolio (Kohort Mandiri)
- **Target Draf**: Draf `20261019000012_portfolio_publication_consent.sql`.
- **Karakteristik Mandiri**: Menambahkan pemicu `guard_users_portfolio_moderation_trg`, menyediakan tabel privat `portfolio_publication_consents`, serta mendefinisikan RPC `set_my_portfolio_publication_opt_in` dan `set_portfolio_publication_suspension`.

*Peringatan Batasan*: Uraian di atas adalah peta urutan dependensi peninjauan arsitektur, **BUKAN INSTRUKSI PENERAPAN OTOMATIS**. Berkas draf migrasi 000004 hingga 000012 tetap berstatus **DRAFT — DO NOT RUN** tanpa otorisasi terpisah.

---

## 8. Ringkasan Pengujian Offline yang Benar-Benar Dijalankan Coder

Dalam pelaksanaan tugas DB-A4 ini, seluruh pekerjaan dilakukan secara statis lokal dengan batasan *read-only*. Berikut adalah daftar pemeriksaan independen yang benar-benar dieksekusi:

1. **Pengujian Kriptografis Hash Masukan & Keluaran**:
   - Skrip Python `hashlib.sha256()` membaca berkas biner `/mnt/c/Users/USER/Downloads/staging_db_a3_definitions .json`, `docs/audit/STAGING_DATABASE_METADATA_COMPARISON_DB_A2.md`, dan `docs/audit/STAGING_DATABASE_DEFINITION_AUDIT_DB_A3.sql`. Seluruh hash cocok dengan nilai yang diverifikasi koordinator.
2. **Pengujian Penguraian Amplop JSON & UTF-8**:
   - Skrip Python memvalidasi amplop `/0/definition_audit_payload`, mendeteksi ketiadaan UTF-8 BOM, dan memeriksa ketiadaan kunci duplikat pada muatan ekspor 61.033 bytes.
3. **Rekonsiliasi Kardinalitas Katalog**:
   - Skrip Python menghitung panjang array untuk 7 kategori objek: 9 routines, 11 policy tables, 36 policies, 2 checks, 5 defaults (4 present, 1 absent), 1 view, 1 trigger, 0 migration columns. Seluruh hitungan terverifikasi cocok.
4. **Perhitungan Ulang Mandiri Panjang Karakter & MD5 9 Badan Rutin**:
   - Skrip Python menghitung `len(r['source_body'])` dan `hashlib.md5(r['source_body'].encode('utf-8')).hexdigest()`. Seluruh 9 rutin menghasilkan panjang dan hash yang identik dengan atribut metadata ekspor.
5. **Komparasi Normalisasi Teks vs Repositori**:
   - Skrip Python membandingkan teks badan fungsi ternormalisasi terhadap `docs/staging/01_public_schema_baseline.sql` dan berkas draf migrasi `20261019000001` s/d `20261019000012`. Ditemukan 6 fungsi identik baseline dan 3 fungsi identik draf migrasi Fase 1 Lanjutan & Fase 3.
6. **Pencarian Lokasi Pemanggil Kode Sumber (Caller Discovery)**:
   - Skrip Python menelusuri pemanggilan RPC dan tabel pada direktori `src/`, mengonfirmasi lokasi baris nyata pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:738-764`, `src/lib/portfolio-publication.server.ts:104, 211, 268`, `src/lib/portfolio-moderation.server.ts:283, 336, 344, 351`, `src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts:20`, dsb.
7. **Pemeriksaan Status Pohon Kerja Git**:
   - Eksekusi `git status --porcelain` dijalankan sebagai inspeksi lokal terhadap pohon kerja saat ini.

---

## 9. Kesimpulan Akhir & Batasan Dokumen

1. **Definisi Database Sebagian Telah Diperketat**:
   Tabel `public.users`, pemicu `guard_users_role_trg`, serta fungsi `ensure_marketing_profile` dan `sync_curriculum_lms_and_marketing` teramati telah mengadopsi pengetatan keamanan pendaftaran dan sinkronisasi kurikulum.
2. **Diskrepansi Kontrak Runtime Bersyarat**:
   Fungsi database `confirm_checkout_order` memuat referensi ke kolom `enrollments.tier` yang tercatat tidak ada pada inventori metadata lama basis data staging. Pesanan paket mentoring yang lolos validasi wrapper lokal (`'expert'`, `'complete'`) diperkirakan mengalami eksepsi runtime di tingkat database saat dieksekusi. Wrapper lokal menolak pesanan `'bootcamp'` sebelum mencapai RPC database. Paket junior mengeksekusi cabang video tanpa menyentuh tabel pendaftaran.
3. **Celah Predikat RLS & Kebutuhan DAL**:
   Predikat RLS pada tabel `enrollments`, `batch_mentors`, `certificates`, dan `bulk_import_jobs` masih mengevaluasi `app_is_lms_member()`, sehingga keamanan sistem saat ini bertumpu pada validasi lapisan aplikasi (DAL) dan pembatasan eksposur rute mutasi langsung.
4. **Ketiadaan Objek pada Inventori Lama**:
   Ketiadaan 5 fungsi draf RPC (`set_enrollment_tier`, `get_or_create_direct_chat_room`, `app_can_access_chat_room`, `set_my_portfolio_publication_opt_in`, `set_portfolio_publication_suspension`), tabel `portfolio_publication_consents`, serta kolom `enrollments.tier` merupakan kondisi yang tercatat pada inventori metadata lama (DB-A1/DB-A2) dan tidak diperiksa oleh kueri sempit DB-A3.
5. **Status Dokumen**:
   Laporan coder diterima sebagai **analisis definisi/sumber offline saja**, setelah dua penolakan review dan koreksi lokal dokumentasi oleh OpenAI. Koordinator membaca seluruh ekspor dan laporan, memeriksa sumber pemanggil/draf terpilih, memvalidasi struktur/hash/cross-capture dengan Python, dan mengonfirmasi 6 badan fungsi cocok teks baseline serta 3 cocok teks migrasi2/3 setelah normalisasi newline/trim. Tidak ada tes runtime, Node regression baru, lint/build/typecheck, SQL engine, koneksi DB, perubahan aplikasi/migrasi/konfigurasi, atau otorisasi deploy. Tidak ada persentase kesiapan/sertifikasi aman. Berikutnya hanya penyiapan scope review perbaikan terpisah; eksekusi database tetap membutuhkan otorisasi khusus.
