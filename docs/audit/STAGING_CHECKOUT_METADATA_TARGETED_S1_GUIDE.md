# PANDUAN AUDIT METADATA TERTARGET STAGING CHECKOUT CONFIRMATION (S1)

**Status: DITERIMA SUMBER/OFFLINE TERBATAS / NOT ENGINE-VALIDATED / NOT APPLY AUTHORITY**

Penerimaan hanya untuk paket metadata baru ini, dengan tiny identity/version SELECT lebih dahulu dan exact PG17 gate, memakai konektor staging yang dibatasi. Belum ada SQL dieksekusi atau diagnosis database aktual. Rencana perubahan database tetap memerlukan persetujuan terpisah.

> **PERINGATAN OTORITAS & KEAMANAN:**
> 1. Dokumen ini dan kueri SQL penyertanya (`docs/audit/STAGING_CHECKOUT_METADATA_TARGETED_S1.sql`) adalah **draf sumber baca-saja (read-only)** untuk inspeksi katalog PostgreSQL.
> 2. **BUKAN IZIN PENERAPAN (NOT APPLY AUTHORITY):** Dokumen ini tidak memberikan kewenangan untuk melakukan perubahan struktur basis data (DDL), manipulasi data (DML), pembuatan baris pendaftaran manual sembarangan, eksekusi migrasi, atau deployment.
> 3. Seluruh draf migrasi 000004–000012, preflight/diagnostik/fixture lama, dan katalog produksi P0 **TETAP JANGAN DIJALANKAN (DO NOT RUN)**.
> 4. Eksekusi kueri metadata baru ini hanya boleh dilakukan di bawah kewenangan koordinator setelah review tuntas dan alat MCP diekspos secara selektif. Tidak ada penulisan basis data sebelum rencana perubahan SQL konkret disetujui terpisah oleh pengguna.

---

## 1. Konteks Masalah dan Titik Kegagalan Antarmuka Staging

### 1.1 Deskripsi Gejala dan Kalibrasi Penyebab
Pada pengujian alur admin marketing di antarmuka konfirmasi pesanan (staging), proses konfirmasi pembayaran untuk paket live mentoring (*expert* atau *complete*) gagal dengan pesan antarmuka:
> **"Gagal memverifikasi pendaftaran batch sebelumnya."**

Berdasarkan analisis sumber aplikasi pada `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:712–1205`:
1. **Pemeriksaan Pre-flight `enrollments` (Baris 910–918):**
   ```ts
   const { data: pEnroll, error: pEnrollError } = await sessionClient
     .from('enrollments')
     .select('id, user_id, batch_id, status, tier, enrollment_source, checkout_order_id')
     .eq('user_id', orderData.user_id)
     .eq('batch_id', normalizedBatchId)
     .maybeSingle()
   ```
2. **Ketiadaan Kolom `tier` pada DDL Staging Pengguna:**
   DDL 10-kolom parsial yang dilaporkan pengguna pada tabel `public.enrollments` di staging **tidak memiliki kolom `tier`**. Permintaan kolom `tier` pada kueri PostgREST menjadi penjelasan yang sangat kuat (*strongly explains*) atas kegagalan kueri basis data (`pEnrollError !== null`), dengan asumsi koneksi sesi aplikasi mengarah ke skema/relasi yang sama dengan DDL parsial pengguna.
3. **Batasan Bukti Antarmuka Pengguna:**
   Tangkapan layar antarmuka pengguna tidak menampilkan kode galat PostgREST/PostgreSQL aktual (misalnya HTTP 400 atau SQLSTATE `42703 undefined_column`). Oleh karena itu, kegagalan lain seperti kendala timeout, kegagalan koneksi, izin RLS pembacaan, atau resolusi skema belum dapat disingkirkan secara mutlak dari tangkapan layar semata.
4. **Penghentian Fail-Closed Sebelum RPC (Baris 917–918):**
   Aksi server mendeteksi `pEnrollError !== null` dan langsung menghentikan proses (*fail-closed*), mengembalikan `{ success: false, outcome: 'not_started', error: 'Gagal memverifikasi pendaftaran batch sebelumnya.' }`. Status ini membuktikan bahwa pemanggilan RPC mutasi `confirm_checkout_order` tidak dijalankan pada request ini (`mutationMayHaveStarted = false`).
5. **Pembeli Baru Adalah Sah (`pEnroll === null`):**
   Ketiadaan pendaftaran sebelumnya bagi pembeli baru adalah hasil normal dan sah (`pEnroll === null` dengan `pEnrollError === null`). Kesalahan yang terjadi bukan karena pembeli belum terdaftar sebelumnya (*pre-enrolled*), melainkan karena kueri basis data mengembalikan galat.

### 1.2 Penanganan Pendaftaran Eksisting dan Baris Warisan (Legacy)
- **Pendaftaran Aktif Manual Admin Sah (`manual_admin`):**
  Aplikasi mendukung penerimaan tanda terima yang valid bagi pembeli yang telah memiliki pendaftaran aktif sebelumnya melalui jalur manual admin (`enrollment_source = 'manual_admin'`) dengan tier kanonikal (`'expert'`, `'complete'`, `'bootcamp'`). Pada post-reads baris 1106–1113, ID pendaftaran lama, `enrollment_source = 'manual_admin'`, dan `checkout_order_id` lama **wajib dipertahankan (provenance preserved)**. Namun, ini bukan jaminan otomatis bahwa seluruh alur pasti berhasil, karena tetap tunduk pada pemeriksaan penurunan hak video (*downgrade guard*) dan tanggal kedaluwarsa (*expiry check*).
- **Pendaftaran Baru (`marketing`):**
  Untuk baris baru (pembeli baru), post-reads baris 1115–1120 mewajibkan `enrollment_source = 'marketing'` dan `checkout_order_id = orderId` saat ini.
- **Pendaftaran Warisan Tanpa Tier (`tier IS NULL`):**
  Baris warisan lama yang belum memiliki tier berada dalam status belum terverifikasi (*unverified*). Baris ini **memenuhi syarat untuk ditinjau secara administratif** dan diverifikasi kelayakannya sebelum dapat ditetapkan tier kanonikal oleh admin; baris ini tidak dipaksa menjadi `NULL` selamanya. Namun, **dilarang keras** melakukan blanket backfill (seperti `DEFAULT 'bootcamp'` atau `UPDATE enrollments SET tier = 'bootcamp'`).
- **Status RPC Baseline:**
  Fungsi historis `confirm_checkout_order` 4-argumen pada `docs/staging/01_public_schema_baseline.sql:261–474` sudah menulis kolom `tier` secara eksplisit (`tier = v_order.tier_type`). Jika fungsi live di staging terbukti sudah cocok dengan baseline, penulisan ulang RPC tidak diperlukan secara otomatis.

---

## 2. Batas Otoritas, Konektor MCP, dan Prasyarat Versi

### 2.1 Spesifikasi Konektor MCP Staging
- **Label Konektor:** `e17_staging_amkndigpailvxbsoisbb_metadata`
- **MCP URL:** `https://mcp.supabase.com/mcp?project_ref=amkndigpailvxbsoisbb&read_only=true&features=database`
- **Target URL Staging Pengguna:** `https://amkndigpailvxbsoisbb.supabase.co`
- **Status Koneksi:** Pi MCP CLI terhubung dan terverifikasi di tingkat koordinator. Catatan faktual: Supabase CLI lokal **TIDAK terpasang**.
- **Status Alat (Tools):** Koordinator telah mengekspos alat `execute_sql` secara langsung, sementara alat bawaan lain (`list_tables`, `list_extensions`, `list_migrations`) tetap disembunyikan untuk mencegah bypass SDK/CLI. Namun, alat `execute_sql` **belum tersedia di percakapan koordinator ini** (memerlukan `/reload` oleh pengguna). Subagen tidak diberi alat MCP. Subagen coder dilarang memanggil alat SQL apapun.
- **Peringatan Klasifikasi Proyek:** URL staging dan project ref adalah klaim/label pengguna, bukan pembuktian akun atau klasifikasi proyek secara independen.

### 2.2 Prasyarat Pra-Kueri: Tiny Identity/Version SELECT
Kueri metadata S1 memuat referensi katalog PostgreSQL 14+ (`p.prosqlbody`). Evaluasi versi di dalam klausa `SELECT` utama **bukan pre-flight** jika dijalankan pada versi engine lama yang tidak mengenali kolom katalog tersebut (kueri akan gagal pada fase parse/resolusi sebelum evaluasi baris).
Oleh karena itu, koordinator wajib menjalankan kueri identitas minimal terlebih dahulu:
```sql
SELECT pg_catalog.current_database() AS database_name, pg_catalog.current_setting('server_version_num')::integer AS server_version_num, CURRENT_USER AS current_role, SESSION_USER AS session_role, pg_catalog.clock_timestamp() AS captured_at;
```
**STOP GATE:** Jika nilai `server_version_num < 170000` atau `>= 180000`, **SEGERA BERHENTI (STOP)**. Jangan jalankan kueri metadata S1 pada engine selain PostgreSQL 17.x.

---

## 3. Desain Kueri Metadata Tertarget S1 (`STAGING_CHECKOUT_METADATA_TARGETED_S1.sql`)

### 3.1 Karakteristik dan Batasan
- **Tunggal dan Mandiri:** Tepat SATU pernyataan `SELECT` (menggunakan CTE `WITH ... SELECT ...`).
- **Tanpa Transaksi / Prosedural:** Nol blok `BEGIN ... COMMIT`, `DO $$`, `SET`, `ALTER`, `CREATE`, `DROP`, atau DML.
- **Keluaran Terstruktur:** Menghasilkan TEPAT SATU baris dan SATU kolom bernama `targeted_metadata_s1_payload` bertipe JSONB.
- **Katalog Terarah:** HANYA membaca `pg_catalog.*`. Nol kueri terhadap tabel data bisnis (`public.users`, `public.checkout_orders`, `public.audit_logs`, dsb.), bahkan `count(*)` sekalipun.
- **Bukan Jaminan Engine:** Bentuk SELECT bukan gerbang izin server dan bukan jaminan tanpa dampak/beban. Mode read-only konektor adalah kontrol terpisah; tidak menjadikan privilege database metadata-only. Kueri ini belum divalidasi mesin.
- **Privasi Metadata:** Nama objek/peran/argumen dan search_path dapat sensitif. Tidak membaca business rows atau menampilkan raw body/default tidak berarti keluaran dijamin bebas rahasia. Tidak membaca `.env`, token store, ekspor privat atau audit aktual; ekspor definisi privat lanjutan membutuhkan izin dan path spesifik.
- **Batas ACL/Keanggotaan:** ACL keluaran dibatasi PUBLIC dan peran yang disebut serta current/session role; grant ke peran lain dapat tidak tercakup. Cabang UNKNOWN_GRANTEE bersifat defensif tetapi filter dapat mengecualikan OID tak terpetakan. Keanggotaan hanya sisi yang bersinggungan dengan peran terpilih, bukan closure/effective privileges lengkap; inherit/set-option PG17, owner bypass/FORCE/BYPASS, default ACL, grant aditif, eligibility dan trigger tetap perlu penilaian terpisah.
- **Batas Indeks/Trigger:** Posisi indeks mencakup atribut kunci dan INCLUDE (bedakan dengan key_attributes), bukan attestation lengkap operator class/collation/NULLS NOT DISTINCT/validitas untuk seluruh tujuan. Hanya trigger non-internal ditampilkan, argumen berupa hitungan/panjang bukan isi; keberadaan nama bukan binding/guard sah.

### 3.2 Objek Sasaran yang Diselidiki
1. **Tabel yang Disentuh Alur Konfirmasi:**
   - `public.users`
   - `public.enrollments`
   - `public.checkout_orders`
   - `public.video_access`
   - `public.marketing_programs`
   - `public.batches`
   - `public.audit_logs`
   - `public.in_app_notifications`
   - `public.notifications`
   *(Status ditandai eksplisit: `PRESENT` atau `MISSING`)*
2. **Metadata Skema Public:**
   - Pemilik skema `public` (`schema_owner`).
   - ACL skema `public` (hak `USAGE` dan `CREATE`), memetakan OID 0 ke `PUBLIC` dan mencatat peran relevan (`postgres`, `authenticated`, `anon`, `service_role`, `CURRENT_USER`, `SESSION_USER`).
3. **Atribut Tabel:**
   - Pemilik tabel, relkind, status RLS (`relrowsecurity`), status FORCE RLS (`relforcerowsecurity`).
   - Kolom: nama, posisi, tipe data, typmod, nullability, identity, generated, dan hash MD5 ekspresi default (`default_hash` dari `adbin::text`, tanpa eksposisi teks default mentah).
   - Constraint: nama, jenis, kolom, tabel referensi FK, aksi update/delete FK, deferrability, validasi, dan hash MD5 node tree (`expr_tree_hash` dari `conbin::text`, tanpa pemanggilan deparser).
   - Indeks: nama, keunikan, primary, status valid/ready/live, jumlah atribut total (`total_attributes`), atribut kunci (`key_attributes`), array posisi kunci (`key_positions`), array nama kolom dengan `<expression>` pada posisi 0, hash predikat parsial, dan hash ekspresi indeks.
   - Kebijakan RLS (policies): nama, perintah (`command`), izin (`is_permissive`), array peran (dengan pemetaan tepat `rol_oid = 0` ke `PUBLIC` dan unmapped non-zero ke `UNKNOWN_ROLE_OID_<oid>`), indikator keberadaan USING/WITH CHECK, dan hash MD5 node tree.
   - Pemicu (triggers): nama, status aktif (`enabled_flag`), jenis bitmask (`trigger_type`), rutin tujuan, argumen, dan hash MD5 klausa WHEN.
   - Hak Akses (Grants): ACL tabel dan ACL kolom untuk role relevan, memetakan OID 0 ke `PUBLIC` dan OID tak terpetakan ke `UNKNOWN_GRANTEE_OID_<oid>`.
4. **Fungsi dan Named Helpers:**
   - Seluruh variasi signature fungsi `public.confirm_checkout_order` (menangani kemungkinan overload 3-argumen vs 4-argumen).
   - Seluruh named helpers: `public.app_is_admin()`, `public.app_is_lms_member()`, `public.guard_users_role()`, `public.guard_enrollment_mutation()`, `public.guard_enrollment_tier_required()`, `public.set_enrollment_tier()`.
   - Atribut rutin: OID, bahasa, owner, security definer, volatilitas, parallel safety, tipe return, jumlah argumen, argumen default, konfigurasi `search_path=%` saja, hak eksekusi (ACL), panjang karakter badan fungsi, hash MD5 badan fungsi ternormalisasi LF, dan hash node tree `prosqlbody` (jika ada).

---

## 4. Evaluasi Diagnostik Tertarget (Targeted Diagnostic Summary)

Ringkasan diagnostik dirancang bebas dari asumsi kardinalitas skalar tunggal:
1. **`enrollments_tier_assessment`:**
   - `has_tier_column`: boolean keberadaan kolom `tier`.
   - `column_count`: total hitungan kolom non-dropped.
   - `has_ten_columns_and_no_tier`: boolean jika jumlah kolom tepat 10 dan kolom `tier` tidak ada. (Label faktual, bukan klaim kesesuaian tipe/default penuh).
   - `tier6_object_inventory`: inventori seluruh objek Draf 000006 yang terdeteksi di basis data. (Keberadaan sebagian objek memerlukan telaah koherensi skema).
2. **`guard5_enrollment_mutation_assessment`:**
   - Menghitung kandidat fungsi dan pemicu secara eksplisit (`candidate_count`, `trigger_candidate_count`).
   - Status kandidat: `MISSING`, `PRESENT_SINGLE`, atau `AMBIGUOUS_OVERLOADS`.
   - `trigger_enabled_flags`: array status aktif seluruh pemicu yang cocok.
   - `has_matching_draft5_body`: evaluasi keberadaan hash body yang cocok dengan Draf 000005 (`39feb36cab3f2aba619ff45e0a9554d8`).
3. **`enrollments_policies_assessment`:**
   - `policy_count`: hitungan kebijakan pada tabel enrollments.
   - `policy_names`: array nama seluruh kebijakan yang aktif.
   - `has_legacy_select_policy_name`: keberadaan nama kebijakan select lama.
   - `has_three_admin_mutation_policy_names`: keberadaan nama 3 kebijakan mutasi admin Draf 000005.
4. **`confirm_checkout_order_assessment`:**
   - `overload_count`: hitungan seluruh overload fungsi `confirm_checkout_order`.
   - `candidate_signatures`: ringkasan jumlah/default argumen, security definer, search_path dan kecocokan body; rincian tipe/nama/mode argumen berada pada functions_metadata. Label `SIGNATURE_4ARG_*`/`SIGNATURE_3ARG_*` hanya menguji jumlah argumen + hash referensi, BUKAN kecocokan signature lengkap. Wajib verifikasi routine_kind, language, return uuid non-set, ordered types/names/modes/default dan ACL secara terpisah.
   - `has_4arg_baseline_body_match`: keberadaan versi 4-argumen dengan body cocok baseline.
   - `has_4arg_fix15_body_match`: keberadaan versi 4-argumen dengan body cocok Fix15.
   - `has_3arg_legacy_body_match`: keberadaan versi 3-argumen historis.
5. **`audit_logs_assessment`:**
   - `table_exists`, `column_count`, `has_eight_columns`, serta keberadaan hak INSERT untuk `postgres` dan `service_role`.
   - Pembedaan Audit SQL vs Audit Filesystem: audit SQL memeriksa struktur tabel `public.audit_logs`, berbeda dari pencatat log sistem file aplikasi.

---

## 5. Matriks Sidik Jari (Fingerprints) Sumber Historis

Nilai hash MD5 badan fungsi ternormalisasi LF (tanpa trim spasi):

| Nama Rutin | Sumber Dokumen / Migrasi | Arg | Karakter | MD5 (LF-Normalized) | SHA-256 (LF-Normalized) |
|---|---|:---:|:---:|---|---|
| `confirm_checkout_order` | `01_public_schema_baseline.sql` | 4 | 6.377 | `49c0ccb178533a17b779dc1d83904453` | `f60dc84d59051228efa1e0621bd4dc242c14faff429c3af4dd81d8dbfeb3f2de` |
| `confirm_checkout_order` | `20261015000001` (Fix Junior) | 4 | 6.376 | `1500f3ee0b2fa934ff4e320d651040ff` | `5566dfeec7b9d2ec021ad9b185df9e3697a24bf59c2ac7bc2db4bb456ed8d29a` |
| `confirm_checkout_order` | `20261013000002` (Update RPC) | 3 | 4.446 | `f0130878b58eed0d0d6fdba51b127611` | `49f65f14df045c32abda2793758c0e853c0af993653ee42ba5cc4cd134c5b85f` |
| `confirm_checkout_order` | `20261001` (Initial Marketing) | 3 | 2.308 | `4613eb8c90b7ae59c2cec5d63e806d30` | `bf52bd2366007ff6e3cbfa1e0b3f0bc98f3097ecd6077ba0dbd1bb789f47123b` |
| `app_is_admin` | DB-A6 / Draf 000005–000006 | 0 | - | `900fe66c6d1834ba4e84da55a3222be8` | - |
| `app_is_admin` | `01_public_schema_baseline.sql` | 0 | 97 | `80c103f90599f2e8b4f6054e619a57fd` | - |
| `app_is_lms_member` | DB-A6 / Draf 000005–000006 | 0 | - | `3b462c87841b2383f20155b8fbe0bddb` | - |
| `app_is_lms_member` | `01_public_schema_baseline.sql` | 0 | 54 | `97cd582ca234b84a091ad691bcbaeecf` | - |
| `guard_users_role` | DB-A6 / Draf 000005–000006 | 0 | - | `5e1260acb32cdf73ae48e85d861fe128` | - |
| `guard_users_role` | `01_public_schema_baseline.sql` | 0 | 567 | `daada6c5e5dd856ae387526659222ab5` | - |
| `guard_enrollment_mutation` | Draf 000005 (Mutation Guard) | 0 | 666 | `39feb36cab3f2aba619ff45e0a9554d8` | `9410e62609d150a0db6253644e747a4eac79197eec247b5a74c09ca824ba3922` |
| `guard_enrollment_tier_required` | Draf 000006 (Explicit Tier) | 0 | 437 | `7e66d86712299558f0e9a4b66ab34137` | `c55da10d3d8eb1c7aceb1aa0833e23be071c37c269952be453c3be71b0ef9f67` |
| `set_enrollment_tier` | Draf 000006 (Explicit Tier) | 2 | 1.426 | `bf3dc573603ddd86eee1a548ac247b07` | `b3c47bc86031715313e1595364549ded66cce212a99cec1ca2ede96be09d7c0a` |

> **Peringatan Interpretasi Sidik Jari:**
> - Hash badan fungsi adalah **sidik jari teks sumber (source text fingerprint)**, BUKAN bukti kesetaraan semantik ("teks logis"), izin eksekusi (grants), kepemilikan rutin (owner), konfigurasi search_path aman, evaluasi pemicu, atau kepastian runtime.
> - Perbedaan spasi kosong (whitespace) atau format indentasi akan mengubah hash meskipun logika bisnisnya identik.
> - Jika rutin hilang atau berlabel `SIGNATURE_4ARG_UNKNOWN_BODY`, `SIGNATURE_3ARG_UNKNOWN_BODY`, atau `NO_HISTORICAL_REFERENCE_BODY_MATCH`, hentikan penentuan patch dan minta penilaian definisi privat terarah dengan izin/path spesifik; bukan dump mentah ke chat/repo. Label cocok pun bukan izin apply: cocokkan signature lengkap dan proteksi/objek pendukung dahulu.

---

## 6. Prosedur Eksekusi Terkoordinasi (Langkah Selanjutnya)

1. **Review Draf Sumber:** Koordinator mereview berkas SQL (`STAGING_CHECKOUT_METADATA_TARGETED_S1.sql`), panduan ini, dan hasil pengujian offline (`tests/staging-checkout-metadata-targeted-s1.test.cjs`).
2. **Eksekusi Pra-Kueri Identitas:** Koordinator menjalankan tiny identity SELECT melalui MCP untuk memvalidasi engine PostgreSQL 17.x. Jika field versi hilang/rusak, versi < 170000 ATAU >= 180000, hentikan proses.
3. **Eksekusi Kueri Metadata S1:** Setelah versi tervalidasi, kueri metadata S1 dijalankan tepat satu kali melalui konektor MCP read-only.
4. **Penyimpanan Hasil Tertutup:** Respon JSON ditinjau secara lokal tanpa mengekspos isi atau rahasia ke publik.
5. **Perumusan Rencana Perubahan SQL (Change Plan):**
   - Merumuskan rencana perubahan skema berbatas (bounded change plan) berdasarkan fakta katalog aktual.
   - Rencana perubahan SQL wajib diajukan dan disetujui terpisah sebelum tindakan mutasi/DDL/DML dilakukan ke basis data staging.

## 7. Atribusi dan Bukti Pemeriksaan Sumber

- Coder `coder-staging-checkout-metadata-s1`/`nine-router/pi` membuat tiga berkas dan merevisi setelah pengajuan1 ditolak. OpenAI membaca seluruh SQL/panduan/tes dan memeriksa scope/diff. Tidak ada agen aktif pada penutupan review; jangan resume hanya untuk acknowledgment.
- Koreksi lokal OpenAI setelah coder selesai: status komentar SQL (logika kueri tidak diubah), pin hash tes diselaraskan, pemeriksaan ASCII untuk helper hash, kegagalan wajib bila tujuh fixture sumber hilang pada Node standalone, serta kalibrasi panduan/versi/ACL/signature/privasi. Tiny identity SELECT di atas juga diselaraskan oleh OpenAI; ini pemeriksaan metadata sederhana, belum dijalankan.
- Pengujian memakai pin seluruh SQL ternormalisasi LF, bukan validator SQL umum. Perubahan komentar/whitespace juga sengaja ditolak kecuali CRLF→LF; perubahan sah tetap memerlukan review dan pembaruan pin. Regex tambahan bukan parser/AST atau bukti sintaks, semantik, kebocoran universal, concurrency, RLS efektif, atau runtime.
- Pengajuan1: suite11PASS tetapi 10/10 mutasi independen lolos secara keliru; log gagal dipertahankan. Revisi2: koordinator menjalankan suite12PASS dan mengulang probe asli (baseline12 checks diterima, 10/10 mutasi ditolak). Setelah koreksi lokal: `node --test tests/staging-checkout-metadata-targeted-s1.test.cjs` 12PASS/0FAIL (1.393s); probe asli kembali baseline12 diterima +10/10 mutasi ditolak; lima boundary lokal tambahan lolos (baseline, CRLF, benign comment sengaja ditolak pin, non-ASCII ditolak eksplisit, missing fixtures standalone gagal sebagaimana mestinya). Bukan 39 skenario DB unik; ada overlap dan 10 mutasi internal berada dalam satu test case.
- Sepuluh mutasi juga dijalankan di dalam satu test case; jangan menjumlahkannya sebagai sepuluh Node subtests atau skenario PostgreSQL unik. Probe VM mengeksekusi suite dalam allowlist modul/file tertutup, bukan OS sandbox; pembacaan fixture body tidak berlangsung di VM tersebut. Run Node standalone wajib membaca tujuh fixture; main juga menghitung empat fingerprint RPC dan tiga helper baseline secara terpisah memakai Python.
- Scope: snapshot publik terpilih374 berkas, bukan git HEAD/fulltree/env/data/cache. Hanya dua dokumen koordinasi existing boleh berubah + tiga berkas baru S1; konfigurasi MCP adalah pekerjaan koordinator terpisah, bukan perubahan coder. Coder melaporkan menghapus cache sementara `tests/__pycache__`; cache berada di luar snapshot sehingga preservasinya tidak diatestasi oleh hash374.
- Belum ada SQL parser/mesin, tes aplikasi, browser/HTTP/DB, build/lint/tsc, migrasi atau deploy dijalankan pada tahap penyiapan ini. HOLD konfirmasi live tetap berlaku sampai perbaikan dan pengujiannya dinilai terpisah.
