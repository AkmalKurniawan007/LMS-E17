# Panduan Eksekusi Audit Definisi Database Staging (DB-A3)

**Status Dokumen**: **DITERIMA UNTUK PENGAMBILAN DEFINISI TERBATAS OLEH PENGGUNA** setelah review independen dan penguatan tes offline koordinator; **NOT ENGINE-VALIDATED / DATABASE BELUM DIAUDIT DEFINISINYA**  
**Sasaran Lingkungan**: Proyek Supabase **`e17course-staging`** (PostgreSQL 17: `170000 <= server_version_num < 180000`)  
**Lingkup Tugas**: DB-A3 — Penyiapan Kueri Snapshot Definisi Plaintext Katalog Terbatas  
**Berkas Kueri**: `docs/audit/STAGING_DATABASE_DEFINITION_AUDIT_DB_A3.sql`  
**Sifat Analisis**: Persiapan Offline Lokal Murni — Belum Dieksekusi pada Mesin Database  

---

## 1. Peringatan Keamanan Kritis & Sensitivitas Definisi Teks (Plaintext)

1. **Tingkat Sensitivitas Baru Dibandingkan DB-A1**:
   Pada audit metadata DB-A1, seluruh ekspresi internal dan badan rutin hanya diekstrak dalam bentuk sidik jari hash MD5 (`default_expr_hash`, `check_expr_hash`, `using_expr_hash`, `body_hash`). Kueri DB-A3 ini dirancang secara sengaja untuk mengekstrak **definisi teks plaintext** terbatas dari logika bisnis (badan fungsi SQL/PLpgSQL, predikat kebijakan RLS `USING` & `WITH CHECK`, definisi view CRM, batasan CHECK, pemicu non-internal, dan ekspresi nilai default).
2. **Kewajiban Peninjauan Lokal & Redaksi Operator**:
   Kueri katalog basis data **tidak dapat memaksakan peninjauan manusia oleh operator**. Sebelum berkas hasil ekspor dibagikan kepada koordinator atau disimpan di mana pun, **operator basis data WAJIB membuka berkas hasil ekspor secara lokal di luar repositori git**, memeriksa seluruh badan fungsi, predikat RLS, dan teks view secara manual, serta **meredaksi (menghapus/menyunting) setiap potensi rahasia, URL privat, kunci API, atau kata sandi yang tertanam**.
3. **Badan Fungsi Tetap Diekspor Meskipun Preflight Gate Bernilai False**:
   Katalog preflight type gate mengawal pemanggilan helper deparsing ekspresi (`pg_get_expr`, `pg_get_viewdef`, `pg_get_triggerdef`). Sebaliknya, teks badan fungsi (`source_body`) diambil langsung dari atribut katalog `pg_proc.prosrc` untuk fungsi whitelisted tanpa melalui deparser. Oleh karena itu, **apabila `preflight_passed = false` / status deparser `BLOCKED`, teks badan fungsi tetap dapat diekspor**. Hal ini menegaskan bahwa **peninjauan lokal dan redaksi operator TETAP WAJIB DILAKUKAN bahkan saat preflight gate bernilai false**.
4. **Tidak Ada Jaminan Bebas Rahasia**:
   Jangan pernah mengklaim bahwa definisi basis data otomatis bebas dari rahasia. Pemeriksaan ekspresi reguler (regex) atau peninjauan manual tidak menjamin 100% bebas dari kebocoran rahasia terselubung. Jika ditemukan rahasia atau terdapat keraguan terhadap suatu definisi:
   - **JANGAN** mengirimkan berkas mentah atau menempelkannya ke kanal obrolan publik/terbuka.
   - Hentikan proses dan laporkan hanya pengidentifikasi target (*target identifiers*) yang terdampak untuk redaksi terbatas.
   - Jika membuat salinan berpenanda redaksi (*redacted copy*), cantumkan penanda redaksi yang jelas (misal: `[REDACTED_SECRET]`) serta dokumentasikan batasan bahwa teks yang diredaksi tidak dapat lagi dicocokkan dengan hash aslinya (`source_body_hash`) secara identik.
5. **Larangan Unggah Kredensial & Repositori Publik**:
   Hasil ekspor memuat kekayaan intelektual logika sistem dan berpotensi memuat konfigurasi privat. **DILARANG mengunggah hasil ekspor ke repositori git publik.** **JANGAN PERNAH** menyertakan berkas `.env`, kredensial koneksi langsung database, kata sandi, token JWT pengguna, atau Supabase `service_role` key saat menyerahkan laporan.
6. **Kueri Belum Divalidasi Runtime Mesin (Not Engine-Validated)**:
   Kueri DB-A3 disusun secara statis offline. Sifat *read-only* dihasilkan dari penelaahan struktur kueri (*safe-by-reviewed-structure*, single SELECT tanpa mutasi DML/DDL), **BUKAN** oleh penegakan sesi transaksi server atau garansi sandbox mesin PostgreSQL. Eksekusi aktual baru dapat dilakukan setelah peninjauan dan persetujuan eksplisit dari koordinator.

---

## 2. Verifikasi Identitas Proyek & PostgreSQL 17

1. **Nama Database `postgres` Bukan Bukti Proyek Staging**:
   Pada infrastruktur Supabase, basis data default selalu bernama `postgres`. Oleh sebab itu, **nama database `postgres` saja TIDAK MEMBUKTIKAN identitas proyek Supabase!**
   - Operator wajib memverifikasi secara visual pada pemilih proyek (*project selector*) di bilah atas dashboard Supabase bahwa proyek yang aktif benar-benar **`e17course-staging`**.
   - Dilarang mengeksekusi kueri pada proyek produksi atau proyek lain.
2. **Batas Versi PostgreSQL 17**:
   Kueri audit dirancang khusus untuk PostgreSQL versi 17 (`170000 <= server_version_num < 180000`). Fitur PostgreSQL 18+ (seperti `conenforced`) sengaja tidak disertakan. Pastikan nilai `server_version_num` berada dalam rentang tersebut sebelum mengevaluasi hasil.

---

## 3. Protokol Transport Ekspor Supabase (Copy JSON -> Notepad UTF-8)

Berdasarkan pengalaman empiris pada audit DB-A1 dan DB-A2:
1. **Catatan Kegagalan CSV Terdahulu (Penyebab UNDETERMINED)**:
   Pada tahap sebelumnya, berkas `Supabase Snippet Untitled query (5).csv` hanya menghasilkan 56 rekaman terpotong (2.22 MB). Penyebab kegagalan transportasi CSV tersebut berstatus **TIDAK DAPAT DITENTUKAN SECARA PASTI (UNDETERMINED)**. Jangan mengarang asumsi mengenai batasan UI. Berkas CSV tersebut tidak direkonstruksi secara spekulatif.
2. **Metode Transport yang Terbukti Berhasil (Copy JSON -> Notepad UTF-8)**:
   Metode yang terbukti menghasilkan muatan valid utuh (2,940,156 bytes) pada DB-A2 adalah menggunakan fitur dedicated UI **Copy JSON**:
   - **DILARANG** menyalin teks sel JSON langsung dari tabel kisi browser (*grid cell view*) menggunakan seleksi klik kanan atau pintasan keyboard, karena browser sering memotong isi sel yang panjang dengan elipsis (`...`).
   - **DILARANG** menggunakan tangkapan layar (*screenshot*) sebagai bukti keluaran.
   - Gunakan tombol dedicated UI **Copy JSON** (atau opsi unduh JSON langsung jika tersedia di dashboard Supabase).
   - Buka aplikasi teks polos lokal (misalnya Notepad di Windows atau text editor UTF-8 murni di Linux/macOS).
   - Tempelkan (*paste*) seluruh teks JSON ke editor tersebut.
   - Simpan berkas dengan ekstensi `.json` menggunakan encoding **UTF-8 tanpa BOM** di luar repositori git (contoh: `staging_db_a3_definitions.json`). Jika editor menambahkan UTF-8 Byte Order Mark (BOM), pastikan alat pembaca dapat menangani atau simpan ulang tanpa BOM.
3. **Struktur Root Envelope & Penanganan Format**:
   Kueri menghasilkan 1 baris hasil dengan kolom `definition_audit_payload`. Pada Supabase SQL Editor, fitur *Copy JSON* menyalin array seluruh baris hasil, sehingga struktur root keluaran biasanya berupa array 1 elemen:
   ```json
   [
     {
       "definition_audit_payload": {
         "meta": { ... },
         "preflight_gate": { ... },
         "counts": { ... },
         "routines": [ ... ],
         "policy_tables": [ ... ],
         "policies": [ ... ],
         ...
       }
     }
   ]
   ```
   (Atau berupa objek langsung jika pengguna mengekspor nilai kolom tunggal). Kedua bentuk tersebut valid selama envelope `definition_audit_payload` utuh.
4. **Membedakan Ekspor Valid Fail-Closed (`preflight_passed = false`) vs Kerusakan Berkas**:
   - **Ekspor Valid dengan Preflight Gate Terpicu (`preflight_passed = false`)**: Jika `preflight_passed = false`, kueri berhasil dieksekusi secara valid, namun gerbang fail-closed mendeteksi adanya fungsi output tipe data di luar bootstrap core internal pg_catalog. Dalam kondisi ini, status ekspresi bernilai `BLOCKED`, teks deparser bernilai `NULL`, dan metadata aman serta badan fungsi tetap tercatat. **TINDAKAN**: Hentikan proses dan laporkan daftar identifier pada `untrusted_types_list` kepada koordinator. **DILARANG** menurunkan standar trust, dilarang mengubah fungsi tipe, dilarang menambah hak grant, dan dilarang mematikan RLS untuk memaksakan lolosnya gate.
   - **Kerusakan / Pemotongan Berkas (Corruption / Truncation)**: JSON tidak dapat di-*parse*, teks terputus di tengah, atau nilai pada objek `counts` tidak cocok dengan panjang array terkait (`routines_count != routines.length`, `policy_tables_count != policy_tables.length`, dsb.). Jika terjadi pemotongan, ulangi ekspor menggunakan *Copy JSON*.

---

## 4. Langkah demi Langkah Eksekusi di Supabase SQL Editor

Lakukan langkah-langkah berikut secara berurutan hanya jika koordinator telah menyetujui eksekusi:

### Langkah 1: Buka Dashboard & Konfirmasi Proyek Staging
1. Masuk ke [Dashboard Supabase](https://supabase.com/dashboard).
2. Pilih proyek **`e17course-staging`**.
3. Periksa kembali header antarmuka untuk memastikan proyek yang aktif adalah `e17course-staging`.

### Langkah 2: Buka SQL Editor
1. Pada navigasi sebelah kiri, klik menu **SQL Editor**.
2. Klik tombol **+ New query** untuk membuka tab kueri baru.

### Langkah 3: Masukkan Kueri DB-A3
1. Buka berkas kueri lokal:
   `docs/audit/STAGING_DATABASE_DEFINITION_AUDIT_DB_A3.sql`
2. Salin seluruh isi berkas tersebut (`Ctrl+A` lalu `Ctrl+C`).
3. Tempelkan seluruh teks kueri ke dalam tab SQL Editor Supabase.
4. Pastikan kueri disalin utuh tanpa perubahan karakter atau spasi.

### Langkah 4: Jalankan Kueri (Run)
1. Klik tombol **Run** (atau tekan `Ctrl+Enter` / `Cmd+Enter`).
2. Tunggu hingga kueri selesai dieksekusi oleh mesin PostgreSQL basis data staging.

### Langkah 5: Verifikasi Hasil Keluaran
1. Periksa panel hasil di bawah editor:
   - Mengembalikan tepat **1 baris**.
   - Nama kolom tunggal adalah **`definition_audit_payload`**.
   - Tipe data adalah `jsonb`.

### Langkah 6: Ekspor dan Simpan Utuh
1. Klik tombol dedicated **Copy JSON** pada antarmuka hasil Supabase.
2. Buka Notepad (atau editor teks UTF-8).
3. Tempelkan isi JSON ke editor dan simpan berkas di luar repositori lokal Anda (misal pada direktori privat pengguna).

### Langkah 7: Tinjau & Redaksi Sebelum Berbagi
1. Buka berkas JSON lokal tersebut.
2. Periksa bagian `routines`, `policy_tables`, `policies`, `view_definitions`, `check_constraints`, `default_expressions`, dan `trigger_definitions`.
3. Pastikan tidak ada kredensial atau rahasia yang tidak boleh dibagikan. Jika ada rahasia, lakukan redaksi terisolasi dan catat target identifier yang diredaksi.

---

## 5. Cakupan Whitelist Target Objek Kritis & Klasifikasi Status

Kueri DB-A3 dibatasi secara ketat (*bounded whitelist*) hanya pada objek-objek berikut tanpa melakukan pemindaian liar:

### 5.1 Whitelist 9 Fungsi Publik (Routines) & Penanganan Badan Fungsi
- `public.confirm_checkout_order(uuid,uuid,text,timestamptz)`
- `public.ensure_marketing_profile()`
- `public.guard_users_role()`
- `public.app_is_admin()`
- `public.app_my_role()`
- `public.app_is_lms_member()`
- `public.get_user_role(uuid)`
- `public.generate_certificate_number(varchar,int4)`
- `public.sync_curriculum_lms_and_marketing(uuid,text)`

**Aturan Penanganan Khusus Fungsi:**
- Pencocokan signature masukan memeriksa pasangan skema dan nama tipe (`pg_catalog.uuid`, bukan sekadar nama tipe arbitrer) serta memastikan `target_arg_count` cocok dengan `p.pronargs`.
- Diekspor sebagai **SOURCE BODY ONLY** (`pg_proc.prosrc`) beserta atribut keamanan (`prosecdef`, volatilitas), metadata argumen, serta status kehadiran/hash nilai default.
- Bounded metadata `source_body_char_length` (`length(prosrc)`) dan `source_body_hash` (`md5(prosrc)`) disertakan di bawah guard otorisasi yang sama untuk memvalidasi transport.
- `pg_get_functiondef` **DILARANG DIGUNAKAN** karena dapat membocorkan rahasia konfigurasi GUC `proconfig`.
- Konfigurasi `proconfig` hanya diekstrak untuk opsi `search_path=%`. Parameter koneksi atau setting sesi lainnya tidak diekspor.
- Jika fungsi bukan fungsi biasa (`prokind != 'f'`), memiliki SQL-standard body (`prosqlbody IS NOT NULL`), atau bahasa bukan SQL/PLpgSQL, status eksplisit `UNSUPPORTED_ROUTINE_KIND`, `UNSUPPORTED_SQL_STANDARD_BODY`, atau `UNSUPPORTED_LANGUAGE`.

### 5.2 Whitelist 11 Tabel Kebijakan RLS (Policy Tables & Policies)
Ke-11 tabel publik berikut dicatat status eksistensinya dan jumlah kebijakannya pada seksi `policy_tables`:
1. `public.users`
2. `public.enrollments`
3. `public.checkout_orders`
4. `public.batch_mentors`
5. `public.certificates`
6. `public.chat_rooms`
7. `public.chat_participants`
8. `public.messages`
9. `public.bulk_import_jobs`
10. `public.video_access`
11. `public.marketing_leads`

- Pada `policy_tables`: setiap tabel memiliki field `schema_exists`, `table_exists`, `table_oid`, `row_security_enabled`, `row_security_forced`, `policy_count`, dan `status` (`SCHEMA_MISSING`, `TABLE_MISSING`, `NO_POLICIES`, `BLOCKED`, `PRESENT`).
- Pada `policies`: memuat detail setiap kebijakan pada tabel-tabel target tersebut (`using_expr`, `with_check_expr`, command, permissive, roles).

### 5.3 Whitelist 2 Constraint CHECK
Hanya mengekstrak ekspresi CHECK untuk:
1. `public.enrollments.enrollments_enrollment_source_check`
2. `public.marketing_program_tiers.marketing_program_tiers_tier_type_check`

Status membedakan: `SCHEMA_MISSING`, `TABLE_MISSING`, `CONSTRAINT_MISSING`, `EXPRESSION_ABSENT`, `BLOCKED`, `PRESENT`.

### 5.4 Whitelist 5 Ekspresi Nilai DEFAULT
Hanya mengekstrak ekspresi nilai default untuk:
1. `public.users.portfolio_status`
2. `public.users.role` (mencatat ketiadaan default secara eksplisit sebagai status `DEFAULT_ABSENT` jika kolom tidak memiliki ekspresi default)
3. `public.enrollments.status`
4. `public.enrollments.enrollment_source`
5. `public.certificates.issued_at`

Status membedakan: `SCHEMA_MISSING`, `TABLE_MISSING`, `COLUMN_MISSING`, `DEFAULT_ABSENT`, `BLOCKED`, `PRESENT`.

### 5.5 Whitelist 1 View Publik
Hanya mengekstrak definisi view untuk:
- `public.marketing_leads_crm` (beserta atribut reloptions `security_invoker`). Status: `SCHEMA_MISSING`, `VIEW_MISSING`, `BLOCKED`, `PRESENT`.

### 5.6 Whitelist 1 Trigger Non-Internal
Hanya mengekstrak pemicu aplikasi:
- `public.users.guard_users_role_trg` (memverifikasi keterkaitan ke rutin `guard_users_role`, tipe bit, dan status aktif).
- **Aturan Keamanan Trigger:** Jika pemicu memiliki argumen mentah (`tgnargs != 0`), teks pemicu **DIBLOKIR** (`trigger_definition = NULL`) dan dilaporkan sebagai `BLOCKED_UNEXPECTED_ARGS` untuk mencegah kebocoran argumen pemicu. Status membedakan: `SCHEMA_MISSING`, `TABLE_MISSING`, `TRIGGER_MISSING`, `BLOCKED_UNEXPECTED_ARGS`, `BLOCKED`, `PRESENT`.

### 5.7 Discovery Katalog Riwayat Migrasi (`supabase_migrations`)
- Kueri hanya melakukan **katalog discovery murni** terhadap keberadaan skema `supabase_migrations`, relasi `schema_migrations`, serta nama dan tipe kolomnya pada `pg_attribute` dan `pg_type`.
- **DILARANG KERAS** melakukan kueri fisik terhadap baris data tabel `supabase_migrations.schema_migrations` (`SELECT ... FROM supabase_migrations.schema_migrations`), tidak mengasumsikan nomor versi tertentu, dan tidak mengasumsikan keberadaan kolom `version` atau `inserted_at`.
- Penemuan katalog ini **BUKAN BUKTI RIWAYAT EKSEKUSI MIGRASI RUNNER**, melainkan semata-mata verifikasi eksistensi struktural tabel pelacak migrasi di katalog sistem.

---

## 6. Arsitektur Keamanan Fail-Closed Preflight Gate

Deparsing ekspresi PostgreSQL (melalui `pg_get_expr`, `pg_get_viewdef`, `pg_get_triggerdef`) memiliki risiko: deparser dapat mengevaluasi fungsi output tipe data kustom (`typoutput`) atau fungsi typmod (`typmodout`). Klausa `WHERE` atau join tabel saja **BUKAN** merupakan pembatas eksekusi (*execution barrier*) karena PostgreSQL query planner dapat melakukan evaluasi ekspresi secara mendahului.

Untuk mengatasi risiko ini secara deterministik tanpa parser eksternal:
1. **Catalog Preflight Gate di Dalam Pernyataan yang Sama**:
   Kueri mendefinisikan CTE `trusted_core_procs` yang mengisolasi rutin bootstrap core PostgreSQL:
   `p.oid < 16384 AND n.nspname = 'pg_catalog' AND l.lanname IN ('internal', 'c')`.
2. **Inspeksi Menyeluruh `pg_type`**:
   CTE `untrusted_types` memeriksa **SELURUH** tipe data yang terdaftar pada tabel katalog `pg_type`. Setiap rutin `typoutput` dan setiap `typmodout` tak-nol (`typmodout != 0`) wajib terdaftar di dalam `trusted_core_procs`.
   - Karena tipe kontainer bawaan (array `_tablename`, tipe komposit, tipe range) pada PostgreSQL merujuk ke fungsi I/O internal core (`array_out`, `record_out`, `range_out`), pemeriksaan menyeluruh terhadap seluruh tipe ini secara konservatif menutup ketergantungan tipe bersarang.
3. **Penegakan Fail-Closed Langsung**:
   Jika terdapat satu saja tipe data dengan handler output di luar bootstrap core internal:
   - `preflight_passed` bernilai `false`.
   - **SETIAP** pemanggilan `pg_get_expr`, `pg_get_viewdef`, dan `pg_get_triggerdef` dibungkus secara langsung dalam konstruk:
     `CASE WHEN gate.preflight_passed THEN pg_catalog.pg_get_... ELSE NULL END`.
   - Seluruh pemanggilan deparser menghasilkan `NULL` dan status tercatat sebagai `BLOCKED`.
   - Data inventaris metadata aman (nama kolom, flag kehadiran, OID, hash, hitungan kebijakan) tetap diekspor tanpa mengeksekusi rutin tak tepercaya.
4. **Asumsi & Batasan Model Ancaman**:
   Desain ini mengasumsikan katalog bawaan PostgreSQL tepercaya dan tidak dirusak secara langsung oleh manipulasi biner superuser (*no adversarial system catalog tampering*). Kueri bukan sandbox/firewall SQL generik; pengguna hanya mengeksekusi kueri yang telah ditinjau hash dan sumbernya secara lengkap. Operator dilarang melakukan perubahan skema (DDL) bersamaan selama pengambilan snapshot point-in-time.

---

## 7. Protokol Penanganan Kendala & Galat (Fail-Safe)

Jika terjadi galat (*error*) saat eksekusi di Supabase SQL Editor:
1. **Dilarang Menaikkan Hak Akses Mandiri**:
   Jika muncul galat izin (*permission denied*), **JANGAN** memberikan hak akses superuser, jangan menambahkan hak grant mandiri, dan jangan mengaktifkan `BYPASSRLS`.
2. **Dilarang Mematikan RLS**:
   **JANGAN PERNAH** menjalankan perintah penonaktifan kebijakan RLS:
   `ALTER TABLE ... DISABLE ROW LEVEL SECURITY;`.
3. **Dilarang Memodifikasi Kueri Tanpa Otorisasi**:
   Jangan menghapus filter gate atau menyuntikkan perintah DML/DDL.
4. **Dilarang Mengeksekusi Draf Migrasi**:
   Seluruh berkas migrasi `20261019000004` s/d `20261019000012` serta skrip fixture konsolidasi tetap berstatus **DRAF JANGAN DIJALANKAN**. Kegagalan audit tidak boleh dijadikan alasan untuk menerapkan migrasi perbaikan tanpa otorisasi bertahap.
5. **Tindakan yang Benar**:
   Salin teks galat PostgreSQL persis apa adanya, bersihkan dari kemungkinan informasi kredensial sensitif, lalu laporkan kepada koordinator untuk evaluasi lebih lanjut.

---

## 8. Batasan Analisis Offline & Item yang Masih Terbuka

Snapshot definisi DB-A3 ini merupakan langkah persiapan read-only. Pengambilan muatan ini **BELUM MEMBUKTIKAN**:
- Bahwa backend aplikasi telah aman atau siap diluncurkan ke produksi (*rollout ready*).
- Evaluasi penolakan baris (*RLS denial*) melalui panggilan REST API Supabase / PostgREST menggunakan token JWT pengguna asli.
- Keamanan terhadap serangan injeksi atau kebocoran data di lapisan frontend / Server Components Next.js.
- Kondisi konkurensi data atau transaksi tinggi pada alur checkout / mentoring.
- Kesiapan DDL migrasi perbaikan berikutnya (Draf 000004–000012).

Seluruh item struktural yang diidentifikasi pada laporan komparasi DB-A2 (termasuk ketiadaan kolom `enrollments.tier`, ketiadaan 5 RPC draf, dan ketiadaan tabel consent portofolio) tetap berstatus **TERBUKA / BLOCKING** hingga draf perbaikan resmi dirancang, ditinjau, dan disetujui untuk dieksekusi.

---

## 9. Penerimaan Paket & Bukti Verifikasi Offline

- **Penyusunan & Penguatan**: Kueri SQL, struktur pengujian, dan draf panduan awal disusun oleh coder (`nine-router/pi`). Koordinator OpenAI menguji secara independen, mengidentifikasi celah pengujian pada Review 1–3, dan menyempurnakan tes statis regresi serta panduan operasional. Kueri SQL dibekukan tanpa perubahan fungsional sejak revisi coder pada SHA-256 `6c4310bfe2ded5f0c83ec138ec5f299fb955b2702ebed1948c24946b1f199b27`. Tidak ada perubahan pada kode aplikasi, draf migrasi, konfigurasi, atau database live.
- **Hasil Verifikasi Offline**:
  - Pengujian terfokus DB-A3 (`tests/staging-database-definition-audit.test.cjs`): **79 entri uji lulus (0 fail/cancel/skip)**, mencakup 31 pengujian mutasi regresi mandiri.
  - Pengujian probe independen koordinator (32 probe Review 1–3): **32 lulus (0 fail/cancel/skip)**.
  - Pengujian regresi gabungan 8 berkas: **519 entri uji lulus (0 fail/cancel/skip)** tanpa kegagalan.
  - Snapshot manifest terpilih 359 berkas terverifikasi utuh.
- **Batasan Mutlak**: Helper pengujian statis adalah penjaga regresi (*regression guards*) khusus untuk bentuk kueri yang ditinjau, **bukan parser SQL umum atau sandbox keamanan arbitrer**. Penerimaan hanya berlaku untuk kueri dengan hash di atas. Jika eksekusi runtime menghasilkan galat, laporkan pesan galat yang telah dibersihkan dari rahasia; dilarang menjalankan migrasi 000004–000012 atau fixture regresi.
