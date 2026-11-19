# DB-A5 — Kesiapan perbaikan pendaftaran dan paket kelas (000005–000006)

**Status analisis: SELESAI — REVIEW SUMBER/METADATA OFFLINE SAJA.**  
**Keputusan penerapan: BLOCKED / NOT READY TO APPLY.**  
**Target: `e17course-staging`, bukan produksi. Tidak ada izin menjalankan migrasi atau fixture.**

## 1. Tujuan dan otorisasi

Menilai draf pengamanan perubahan `enrollments` (000005), penambahan paket kelas/tier dan RPC (000006), serta kecocokannya dengan aplikasi lokal. Hasilnya adalah daftar prasyarat, risiko, dan rencana verifikasi sebelum usulan penerapan terpisah. **Tugas ini hanya menghasilkan laporan: tidak mengubah aplikasi, SQL, migrasi, pengujian repositori, konfigurasi, atau database.**

Coder `coder-db-a5-enrollment-tier-readiness` (`nine-router/pi`) gagal setelah 7m43s dengan `Stream ended without finish_reason`; percobaan ulang otomatis habis, tanpa hasil final. Target laporan belum ada saat diperiksa setelah kegagalan. Pengguna kemudian memilih **“Izinkan OpenAI menyelesaikan laporan DB-A5 saja”**. OpenAI melakukan analisis, pemeriksaan offline, dan penulisan laporan ini. Ini **bukan delegasi coder yang diklaim berhasil**, dan tidak ada pergantian model/provider diam-diam atau agen lain yang mengedit bersamaan.

Data staging yang digunakan hanya dua ekspor katalog yang diizinkan, **bukan isi baris siswa, Auth, atau audit log**. Operator telah mengonfirmasi pemilih proyek DB-A3 adalah staging dan pemeriksaan rahasia lokal tanpa temuan. Itu attestation operator, bukan autentikasi proyek kriptografis; nama database `postgres` sendiri bukan pembeda proyek. Tidak ada koneksi database/API/jaringan/browser oleh agen. Teks fungsi yang menyebut tabel data dibaca sebagai sumber, tidak dieksekusi.

## 2. Bukti dan batas usia snapshot

| Artefak | Identitas |
|---|---|
| Metadata OLD: `/mnt/c/Users/USER/Downloads/staging.json` | 2,940,156 bytes; SHA256 `c9b12236657d07c8edf2d4d48e07b4e44bcfba30372654f5b260698c5e7d9637`; captured `2026-10-28T07:34:47.88447+00:00`. |
| Definisi NEW: `/mnt/c/Users/USER/Downloads/staging_db_a3_definitions .json` | Spasi sebelum `.json`; 61,033 bytes; SHA256 `7e137721fabb06fbf8929e11cd3e1dcf3baf9efc70e187c1dc56bfb77d4699cd`; captured `2026-10-29T02:23:11.559305+00:00`. |
| DB-A2 diterima | `docs/audit/STAGING_DATABASE_METADATA_COMPARISON_DB_A2.md`; SHA256 `36124bf7c18bfaa05628900d3d063688a04086e0adc7683d29bc08ccb809d27a`. |
| DB-A4 diterima | `docs/audit/STAGING_DATABASE_DEFINITION_COMPARISON_DB_A4.md`; SHA256 `39bdad68262c7e4ff533a3ec551ba798020ed376dbb8ca7a00afe02e6dec6523`. Penerimaan analisis, bukan runtime. |
| SQL DB-A3 beku, tidak diubah | `docs/audit/STAGING_DATABASE_DEFINITION_AUDIT_DB_A3.sql`; SHA256 `6c4310bfe2ded5f0c83ec138ec5f299fb955b2702ebed1948c24946b1f199b27`. |
| Draf 000005 | `supabase/migrations/20261019000005_enrollment_mutation_security.sql`; 6,632 bytes; SHA256 `af3e3866e149a902bac6a24df28bd5a218e3259bd62239f63fe97417b8efb848`. |
| Draf 000006 | `supabase/migrations/20261019000006_explicit_enrollment_tier.sql`; 5,175 bytes; SHA256 `cc9611a16a44e3dcf1020f3c743f738934b9ff1c3c8d4cb895c782857003eb3c`. |

`5:NN` dan `6:NN` menunjuk baris dua draf di atas, **bukan** migrasi `20261015000005_fix_curriculum_triplication.sql` yang tidak termasuk tugas ini. Pointer JSON berakar pada `/0/audit_payload` untuk OLD dan `/0/definition_audit_payload` untuk NEW.

Kelas bukti:
- **OBSERVED_OLD:** metadata saat capture pertama; perlu diperbarui sebelum penerapan.
- **OBSERVED_DEFINITION:** teks/flag objek target DB-A3; bukan hasil uji tindakan pengguna.
- **SOURCE_ONLY:** rancangan pada draf/kode lokal; belum membuktikan versi deployed.
- **MISSING_EVIDENCE:** prasyarat belum memiliki bukti memadai.
- **BLOCKED:** operasi tidak boleh diteruskan sebelum prasyarat diselesaikan.

OLD mencatat `enrollments.tier` belum ada. NEW hanya mengekspor target tertentu, sehingga **tidak memperbarui inventori kolom/seluruh trigger atau lima RPC yang absen pada OLD**. Kesamaan sidik jari badan fungsi dan identitas policy lintas capture tidak membuktikan seluruh skema/grant tidak berubah. Discovery NEW tidak menemukan skema/tabel pelacak `supabase_migrations.schema_migrations`; ini **bukan bukti migrasi tidak pernah dijalankan**. Tidak ada baris riwayat migrasi yang dibaca.

## 3. Perubahan yang sebenarnya direncanakan

### 3.1 Draf 000005: batas mutasi, bukan penambahan tier

Sumber `5:10–136`:
1. Memulai transaksi tersendiri; memeriksa tabel enrollment/RLS, empat nama policy baseline, flag helper/admin dan trigger peran, serta ketiadaan guard/non-internal trigger enrollment.
2. Membuat `guard_enrollment_mutation()` dan `guard_enrollment_mutation_trg`, BEFORE INSERT/UPDATE/DELETE, bit31. Identitas SQL memakai `current_setting('role')` dengan fallback `session_user`, **bukan `SECURITY DEFINER current_user` atau metadata pengguna**. Peran SQL tepercaya diizinkan; selain itu memerlukan uid dan admin profil DB.
3. Mengganti tiga policy I/U/D dengan policy admin untuk `authenticated`, termasuk USING dan WITH CHECK pada UPDATE. **SELECT lama tidak diubah.**
4. Mencabut izin mutasi/pemeliharaan anon/PUBLIC, termasuk privilege kolom yang terkait, serta TRUNCATE/REFERENCES/TRIGGER/MAINTAIN authenticated. SELECT/I/U/D authenticated dipertahankan untuk admin sesi biasa; siswa memakai role SQL yang sama, dibedakan oleh RLS/trigger.
5. Memeriksa hak efektif tertentu di akhir, lalu COMMIT. Tidak menambah tier, melakukan backfill, atau mengubah akun/baris enrollment melalui DML draf.

BYPASSRLS melewati **RLS**, bukan otomatis melewati trigger; guard ini sendiri sengaja mengizinkan konteks SQL tepercaya. Owner tabel biasanya melewati RLS kecuali FORCE; superuser/BYPASSRLS tetap melewati RLS meski FORCE aktif. OLD mencatat owner enrollment/users/audit_logs `postgres`, RLS aktif/tidak FORCE; `postgres` bukan superuser tetapi BYPASSRLS, dan `service_role` BYPASSRLS. Keaslian konteks sesi dan owner fungsi baru tetap harus diverifikasi.

### 3.2 Draf 000006: tier nullable, input eksplisit, RPC tertentu yang diaudit

Sumber `6:6–108`:
1. Memerlukan trigger guard5 aktif/terikat/bit31; menolak objek tier yang diperiksa jika sudah ada; memerlukan enam **nama kolom** audit, bukan tabel audit berisi tepat enam kolom.
2. Menambah `tier text`, nullable, **tanpa default/backfill**. CHECK menerima NULL atau `expert`, `complete`, `bootcamp`; `junior` hanya video, bukan enrollment kelas.
3. Membuat `guard_enrollment_tier_required_trg`: INSERT tierNULL ditolak; UPDATE tier terverifikasi menjadi NULL ditolak; legacyNULL dapat tetap NULL pada update lain (`6:47–66`). Guard ini berlaku juga untuk penulis SQL tepercaya yang mencapai trigger.
4. RPC `set_enrollment_tier(uuid,text)` memerlukan uid admin sebelum membaca/mengunci baris, memvalidasi tier, mengunci row FOR UPDATE, menolak id tak ditemukan (`P0002`), dan membedakan no-op memakai `IS NOT DISTINCT FROM`.
5. Perubahan melalui RPC menjalankan UPDATE dan INSERT SQL audit dalam satu transaksi. Receipt: `enrollment_id,batch_id,old_tier,new_tier,changed`; no-op tidak menulis audit perubahan (`6:70–103`). Tidak ada bypass NULL-uid di dalam RPC, termasuk untuk pemanggil layanan; trusted provisioning menggunakan DML biasa yang disetujui.
6. EXECUTE RPC dicabut dari PUBLIC/anon dan diberikan ke authenticated. Ini belum merupakan postcheck seluruh hak efektif/inherited/default ACL/owner.

**Batas audit:** jika SQL audit benar-benar gagal, sumber RPC tidak menelan error sehingga perubahan dalam transaksi tersebut dibatalkan. Ini bukan bukti pengujian rollback mesin. Direct DML admin/service tetap diperbolehkan; guard6 bukan audit trigger dan tidak mewajibkan semua perubahan tier melewati RPC. Jangan menjanjikan seluruh perubahan tier selalu memiliki audit RPC. SQL audit berbeda dari logger filesystem aplikasi.

### 3.3 Siklus NULL yang harus dipertahankan

| Operasi pada konteks aktor yang sesuai | Kontrak sumber draf6 |
|---|---|
| Baris lama memperoleh kolom baru | NULL, belum diverifikasi; bukan bootcamp/junior otomatis. |
| INSERT tanpa tier / tierNULL | Ditolak trigger23514, termasuk jalur tepercaya. |
| INSERT junior/nilai nonallowlist | Ditolak CHECK23514. |
| UPDATE legacyNULL pada atribut lain, tier tetapNULL | Guard tier mengizinkan; guard mutasi/RLS/constraint lain tetap berlaku. |
| UPDATE tier terverifikasi menjadi NULL | Ditolak23514. |
| RPC admin NULL→bootcamp | Perubahan nyata dan audit, bukan no-op. |
| RPC admin tier sama→tier sama | changedfalse, tanpa audit perubahan. |
| RPC siswa/mentor/calon pembeli/tanpa uid | Ditolak42501 jika mencapai pemeriksaan RPC; ACL dapat menolak lebih awal. |

Trigger BEFORE sejenis berjalan menurut nama: mutation sebelum tier_required berdasarkan nama saat ini. Ini penalaran semantik sumber, bukan uji mesin. FK/cascade, trigger lain, atau penolakan lebih awal dapat mengubah titik error; jangan menjamin semua kegagalan selalu memberi SQLSTATE yang sama.

## 4. Temuan kesiapan

Prioritas adalah prioritas persiapan rollout, **bukan exploit publik yang telah direproduksi**.

| ID / prioritas | Bukti | Risiko dan keputusan |
|---|---|---|
| **A5-01 Tinggi — keadaan terkini** | OLD `/columns` tidak memuat tier; OLD `/triggers` tidak memuat non-internal enrollment trigger. NEW `/policy_tables/6` dan `/policies/21–24` bukan inventori kolom/trigger terbaru. | **MISSING_EVIDENCE/BLOCKED:** perlu metadata baru untuk membedakan first-install/partial/already-installed. Jika parsial, STOP; bukan replay, IF NOT EXISTS, atau backfill. |
| **A5-02 Tinggi — precheck5 tidak lengkap** | `5:13–53`: empat nama policy; hanya SELECT dipastikan cmdSELECT. Helper dicek SECDEF/search_path; role trigger nama/binding/bit/enabled. | Belum memeriksa semua command/roles/permissive/predikat, body/language/return/owner helper, kondisi/argumen/internalness role trigger, atau kontrak tabel lengkap. Definisi NEW membantu, tetapi bukan pengunci keadaan saat DDL. Perlu scope penguatan sumber/preflight, tidak dilakukan di sini. |
| **A5-03 Tinggi — executor/owner/versi** |5/6 tidak memeriksa eksplisit PG17+, BYPASSRLS executor/service, dan owner pembuat fungsi. MAINTAIN5 memerlukan versi yang mendukungnya. | Izin DDL belum membuktikan owner fungsi DEFINER dan akses tabel otoritas/audit sesuai. Periksa versi, owner/ALTER, schema USAGE/CREATE, memberships, default ACL dan effective EXECUTE. Bukti OLD tidak menggantikan executor aktual. Jangan menaikkan grants/BYPASSRLS agar lolos. |
| **A5-04 Tinggi — locking/drift** | Tidak ada upfront LOCK NOWAIT di5/6; precheck katalog mendahului DDL. CREATE TRIGGER/ALTER TABLE tetap mengambil lock implisit;6 menambah CHECK. | Ada jarak precheck→DDL serta potensi blocking; bukan berarti tanpa lock. Rancang pengendalian trafik, urutan lock, batas tunggu dan pemeriksaan di bawah lock. Jangan menjanjikan zero downtime atau memakai retry otomatis. |
| **A5-05 Tinggi — audit/postcheck6** | `6:34–38` memeriksa enam nama kolom, bukan tipe/null/default/FK/trigger/ACL. Guard5 diperiksa sebagian metadata, bukan body/admin policies. Tidak ada postcheck menyeluruh setelah GRANT6. | OLD audit_logs memiliki8kolom dengan tipe yang tampak mendukung payload; bukan bukti RPC baru dapat menulis audit aktual. Perlu metadata terkini dan uji gagal audit berizin terpisah. |
| **A5-06 Tinggi — privasi pembacaan** |5 mempertahankan SELECT app_is_lms_member; NEW `/policies/23`, helper `/routines/1`.6 menambah kolom di tabel yang dapat dibaca authenticated. |5/6 bukan isolasi baca; siswa tetap cocok predikat broadSELECT. Tier baru ikut terbaca sesuai hakSELECT. Perlu kohort pembaca/DAL, review7/8 dan kontrol trafik sebelum rilis; bukan izin menerapkan8 sekarang. |
| **A5-07 Tinggi — konsumen legacyNULL** | Helper validasi ada, tetapi titik kueri middleware/project-list/certificate-list terpilih belum memeriksa tier/status lengkap (bagian5). | Tidak boleh menganggap semua endpoint siap. Client layout bukan batas keamanan; pengaman tabel/endpoint hilir dan kebijakan produk masih perlu review. Jangan memulihkan fallback bootcamp. |
| **A5-08 Tinggi — pemulihan** |5 dan6 memiliki BEGIN/COMMIT sendiri. |5commit tetap berlaku bila6gagal. Node/Auth requests di luar transaksi SQL; disconnect saat commit=UNKNOWN. Bukti backup/restore, sesi/operator dan traffic plan belum tersedia. **BLOCKED**. |
| **A5-09 Sedang — diagnostik terbatas** | `docs/audit/verify_enrollment_mutation_security.sql` dan `verify_explicit_enrollment_tier.sql`, dibaca penuh. | Masing-masing10metrik bukan bukti semua semantik. Policy checks sebagian nama/cmd/roles; CHECK tier memakai substring, bukan definisi eksak. Diagnostik6 memakai deparser tanpa gate tipe DB-A3; information_schema.column_default juga dapat melibatkan deparsing. **Belum disetujui sebagai query tambahan**, meski berlabel read-only. |
| **A5-10 Sedang — receipt/audit lokal** | RPC6:93–103; `admin/batches/tier-actions.ts:20–38`; direct DML admin/service tetap tersedia. | Audit hanya untuk jalur RPC. Action memeriksa id/tier/oldTier/changed, tetapi menggunakan if(error), tidak mewajibkan error===null; batch_id dipakai bila UUID valid. Jangan menyatakan validasi envelope lengkap setara bulk-import. Perlu review terpisah; tidak diperbaiki di sini. |

RLS, grants, sesi, eksposur API, constraint, dan trigger lain bersama-sama menentukan hasil nyata. Menambahkan pemeriksaan metadata bukan pengganti uji otorisasi; kehilangan koneksi bukan bukti rollback.

## 5. Kompatibilitas aplikasi lokal

Pencarian statis dilakukan pada `src/app`, `src/lib`, `src/utils`, `src/components`, bukan data/env. Tabel ini merangkum penulis yang ditemukan dan konsumen terpilih; bukan inventori lengkap dynamicSQL, fungsi di luar whitelist, skrip eksternal atau versi deployed.

### 5.1 Penulis dan pengubah enrollment

| Alur/sumber | Kontrak lokal dan dampak5/6 |
|---|---|
| Manual: `src/app/(lms)/(dashboard)/admin/students/actions.ts:7–119`, insert59–67 | Admin dan tier diverifikasi sebelum adminclient/Auth; tier eksplisit/manual_admin kompatibel6 secara sumber. Auth dapat sudah dibuat sebelum batch/enrollment gagal; receipt enrollment tidak seketat bulk, video upsert tidak diperiksa. Proses tidak menjadi atomik oleh6. Tata kelola kredensial awal masih isu terpisah; literal tidak diulang. |
| Impor: `admin/students/import/actions.ts:256–355`, blok4b/finaljob | Lookup dan receipt enrollment enam field, role NULL-only/[]fallback dan receipt job sudah diperketat lokal. Insert menyertakan tier/bulk_import. Auth/profile/enrollment/role/job tetap lintasrequest; reimport existing enrollment ditolak, bukan idempotent resume. Integrasi DB belum diuji. |
| Tambah siswa lama: `admin/batches/[batchId]/page.tsx:402–442` | Browser session mengirim array dengan tier eksplisit/manual_admin.5 mempertahankan admin sesi biasa; input browser bukan otorisasi, RLS/trigger harus menegakkan. UI memeriksa error insert, belum membuktikan receipt/count/session-race. |
| Status: `admin/students/page.tsx:184–189`; `admin/batches/[batchId]/page.tsx:383–395` | UPDATE status tanpa tier; legacyNULL tetapNULL diizinkan guard6, tetapi actor harus memenuhi guard5/RLS. Nol affected rows dapat berupa SDKsuccess; alert sukses bukan bukti perubahan baris. |
| Pencabutan order: `admin/marketing/actions.ts:612–639` | UPDATE enrollment hanya exactcheckout_order_id, tidak mengosongkan tier. Korelasi order bukan bukti grant eksklusif; hak independen yang sah harus dipertahankan. Rangkaian lintasrequest tidak menjadi atomik oleh5/6. |
| Konfirmasi: NEW `/routines/3/source_body`; `admin/marketing/actions.ts:738–807` | Body sudah memiliki admincheck/orderlock. expert/complete/bootcamp membaca/menulis tier; junior melewati cabang enrollment. Wrapper lokal hanya junior/expert/complete dan menolak bootcamp sebelumRPC. Jika OLDschema tetap berlaku, mentoring yang mencapai tier gagal.6 menyediakan kolom, bukan bukti konfirmasi tuntas; rankNULL→ELSE1, race lintasorder, video/provenansi dan paid/role/video/notifikasi pascaRPC tetap terpisah. |
| Pengubahan tier: `admin/batches/tier-actions.ts:9–46` | Sessionadmin, UUID/tier validasi, satuRPC, cekreceipt/tanpa autoretry. Memerlukan RPC6 dan uid admin. Audit/lock di SQLRPC, bukan seluruh Node action; sisa A5-10 belum diperbaiki. |
| Penulis lama/di luar repo | Status deployed/worker/INSERT tanpa tier tidak diketahui.5 menutup nonadminIUD;6 menolak INSERT tierNULL termasuk jalur tepercaya. Inventori diperlukan, bukan default untuk menyembunyikan inkompatibilitas. |

Path yang disingkat `admin/...` di tabel mengacu ke `src/app/(lms)/(dashboard)/admin/...`.

### 5.2 Konsumen yang telah dipersempit secara lokal

- `src/lib/access-tier.server.ts:41–137`: batch spesifik memerlukan enrollment aktif bertier kanonikal pada batch tersebut; batch lain/video tidak membuka batch sasaran. Tanpa batch, memilih tier valid tertinggi, mengabaikan NULL, lalu sumber video independen hanya memberi junior. **Error kueri enrollment berhenti sebelum fallback video**; missingcolumn tidak otomatis membuat junior berhasil. Identitas caller helper elevated tetap harus benar.
- `src/lib/bnsp.server.ts:23–83`: menolak inactive dan tierNULL/junior/expert sebelum membuat progress. Ini bukan pembuktian seluruh caller, dan tidak menghapus progress lama.
- `src/lib/auth.server.ts:61–143`: promosi role hanya bila ada active canonical enrollment dan role masihNULL; staf tidak ditimpa. Bukan bukti semua race/receipt telah diaudit.
- `src/utils/marketing-auth.ts:70–150`: enrollmentNULL tidak memberi hakLMS; sumber video/order valid yang independen dipertahankan. Jangan membuang sumberA sah karena sumberB invalid. Ringkasan pembelian bukan otorisasi seluruh endpoint.
- `src/app/(lms)/layout.tsx:9–15,137–195`: validasi tier/NULL dan resetUI ada. **Client layout bukan security boundary.** Render staf bertier bootcamp dari profil tidak membuat enrollment baru.
- Batch detail menampilkan NULL sebagai “Belum diverifikasi” serta modal verifikasi eksplisit; bukan backfill otomatis.

### 5.3 Sisa konsumen yang perlu ditinjau

1. `src/utils/supabase/middleware.ts:118–128,149–159` memakai activeenrollment.id tanpa tier untuk fallback navigasi siswa ketika role profilNULL. Ini **bukan bukti role DB dipromosikan atau semua capability terbuka**, tetapi belum konsisten dengan prinsip legacyNULL di titik itu. Middleware tidak mengganti pemeriksaan endpoint.
2. `src/app/(lms)/(dashboard)/siswa/projects/page.tsx:31–56` mengambil enrollment id/batch_id tanpa status/tier lalu sesi/tasks. Belum terlihat gate tier di alur fetch ini. RLS tabel hilir, submit dan caller belum diuji end-to-end; jangan mengklaim exploit universal.
3. `src/app/(lms)/(dashboard)/siswa/certificates/page.tsx:28–61` memilih enrollment tanpa status/tier lalu sertifikat termasuk pdf_url. Hak atas sertifikat historis tidak harus sama dengan hak kelas aktif: **jangan menghapus sertifikat sah hanya karena NULL/inaktif**. Perlu keputusan produk/privacy/storage tersendiri. Jalur tanggal siswa ini bukan subpatch tanggal admin yang telah diterima.
4. Reader raw/elevated lain, reminder, direktori, laporan, mentor dan public minimal readers memerlukan kohort review.5/6 tidak menyediakan isolasi7/8, keamanan storage, atau consent portofolio. Publikasi tetap ownerconsent **DAN** moderasi; resume bukan consent.

Poin di atas adalah gap sumber terpilih, belum membuktikan pengaman hilir dapat dilewati. Dokumen historis `EXPLICIT_ENROLLMENT_TIER_SECURITY.md` bagian4/6 mendahului patch failclosed/A1/C2; klaim fallback bootcamp/updateOrderStatus lama dan “belum pernah diterapkan” di sana bukan fakta kode/riwayat terbaru. Dokumen historis tidak diubah dalam scope ini.

## 6. Gerbang bukti sebelum keputusan penerapan

| Gerbang | Status kini | Bukti yang diperlukan; belum dieksekusi di sini |
|---|---|---|
| G1 Target/privasi | OBSERVED_DEFINITION + attestation | Konfirmasi selector/PG/sesi pada setiap capture/penerapan; ekspor privat di luarrepo, preview/redaksi sebelum berbagi. |
| G2 Skema terkini | OBSERVED_OLD; MISSING_EVIDENCE terbaru | Metadata relkind/owner/RLS/FORCE; kolom/type/null/default/generated/identity; constraints/FK/index; presence/absence tier/guard/RPC/trigger dan keadaan parsial. Tanpa baris siswa. |
| G3 Policy/helper eksak | OBSERVED_DEFINITION sebagian | Refresh command/roles/permissive/predikat, signature/body/flags/language/return/owner helper dan unconditional role-trigger binding/args. Drift berartiSTOP. |
| G4 Executor/privilege | OBSERVED_OLD/SOURCE_ONLY | Role/membership/schema/table/column/routine/defaultACL, owner dan effectiveEXECUTE. Pisahkan BYPASSRLS/superuser; jangan menambah privilege agar lolos. |
| G5 SQL audit | OBSERVED_OLD; runtime MISSING_EVIDENCE | Tipe enam kolom wajib, constraints/default/RLS/trigger dan izin owner. Auditfailure diuji nanti dalam scope data uji berizin; tidak membaca actual audit_logs sekarang. |
| G6 Penguatan sumber | SOURCE_ONLY; A5-02/03/04/05/09 terbuka | Precheck/lock/postcheck yang direview dan diuji; diagnostik lama bukan satu-satunya gate. |
| G7 Kohort aplikasi | SOURCE_ONLY; deployed MISSING_EVIDENCE | Manifest versi, inventori worker/penulis lama, endpoint/konsumenNULL, pause/drain dan pembukaan trafik. |
| G8 LegacyNULL | SOURCE_ONLY; data belum diizinkan | Tidak mempromosikan NULL; mempertahankan hak independen. Statistik atau rowreview memerlukan scope/izin baru, bukan menjalankan count/studentqueries sekarang. |
| G9 Pemulihan/operator | MISSING_EVIDENCE / BLOCKED | OwnerSTOP, backup/restore yang terbukti tersedia, timeout/lockpolicy, pembuktian transactionstate dan jalur perbaikan maju. Jangan mengasumsikan backup tersedia. |
| G10 Otorisasi/integrasi | Subset statis/mock PASS; runtime MISSING_EVIDENCE | Kasus bagian7, termasuk nolaffected dan lostreceipt; bukan hasil fixture/DBruntime. |
| G11 Otorisasi penerapan | BLOCKED | Persetujuan terpisah untuk file/hash/target/operasi/operator/waktu. Tidak ada wildcard/replay/baselineimport. |

SQL metadata baru **tidak dibuat** dalam tugas ini. Kueri selanjutnya harus catalog-only, proyeksi terbatas, missing/blocked status eksplisit, dan memperhitungkan risiko deparser/type-output seperti DB-A3; bukan menjalankan fungsi bisnis yang diaudit. Seluruh gerbang teknis lulus pun tidak menggantikan G11.

## 7. Rencana uji nyata terpisah — BELUM DIJALANKAN

- **Admin sesi benar:** I/U/D sesuai constraints; tiga tier eksplisit; NULL→valid dan no-op; receipt dan SQL audit diverifikasi.
- **Siswa/mentor/calon pembeli/tanpa login:** mutasi/RPC ditolak sesuai lapisan; UPDATE/DELETE dapat nolrow tanpaexception, jadi cek keadaan/affected rows. SELECT masih broad sesudah5/6, bukan PASS isolasi.
- **Klaim palsu vs sesi SQL:** metadata/JWTrole yang tidak sesuai role koneksi tepercaya tidak memberikan bypass. Tidak melakukan pemalsuan klaim di DB aktif di luar fixture berizin.
- **Trusted SQL/service:** DML bertier valid sesuai izin, NULLinsert tetap ditolak; RPC tanpa uid admin ditolak. BYPASSRLS tidak mematikan trigger.
- **LifecycleNULL:** tanpa default/backfill; invalid/junior/NULLinsert ditolak; legacyNULL non-tierupdate sah; verified→NULL ditolak; NULL→bootcamp diaudit.
- **Auditfailure:** kegagalan audit membatalkan updateRPC dalam transaksi uji berizin; tidak merusak grants/tabel live untuk simulasi.
- **Receipt/sesi:** error+data mendahulukanerror; malformed/missing receipt bukan sukses; throw/timeout/lostreply=UNKNOWN; tanpa autoretry. A5-10 berarti cakupan ini belum lengkap pada action lokal.
- **Manual/impor/batch:** tier eksplisit, FKvalid, staf dipertahankan, partialfailure jujur; receiptjob bukan atomicity semua baris. Gate outbound sebelum email/network.
- **Konfirmasi konkuren:** pisahkan sameorderlock dan crossorderuser/batchrace; rankNULL, provenansi, video/expiry, serta operasi pascaRPC tetap diuji.6 bukan penyelesaian Item12/13.
- **REST/browser/deployed:** uji rawroute dan elevatedpath terpisah, capability tepat, tanpa kebocoran menurut kohort baca. Build/lint/performa belum dibuktikan tes offline.

Fixture `docs/audit/staging_enrollment_mutation_regression.sql` adalah **sesudah5/sebelum6**; insert tanpa tier tidak kompatibel setelah6. Fixture konsolidasi mempunyai dependensi lebih luas dan kasus blockedsetup/outbound. **Jangan menjalankannya pada keadaan5/6 saja atau mengosongkan tabel untuk meloloskannya.** Semua fixture tetap draf.

## 8. Tahapan operator dan pemulihan — non-eksekutabel

1. **PREPARE:** batasi kohort5/6, inventori versi aplikasi/worker dan hash, operator, pause/drain trafik, backup/restore. Penguatan sumber/preflight memerlukan scope tersendiri.
2. **VERIFY:** capture metadata baru melalui kueri yang disetujui; cocokkan integritas, hitungan, identitas dan prasyarat. Drift/partialobjects berartiSTOP.
3. **AUTHORIZE:** pengguna menyetujui rencana operasi terperinci setelah bukti cukup. Izin laporan/baca-saja bukan izin DDL/data/testmutasi.
4. **APPLY LATER:** hanya artefak yang disetujui,5 sebelum6, dengan kontrol operator/keadaan/timeout. Tidak ada perintah eksekusi di laporan ini;5commit bukan alasan membuka trafik.
5. **POSTCHECK:** metadata dan pengujian otorisasi/receipt/audit berizin; review integrasi/kohort pembaca sebelum trafik/rilis.
6. **STOP:** galat, drift, lockbusy, timeout, receiptanomali atau postcheck gagal/hilang/tidak cocok. Jangan retry atau melonggarkan guard/grants/RLS.
7. **RECOVER:**
   - Sebelumcommit, galat dapat meninggalkan transaksi aborted: perlu rollback yang diakui dan pemeriksaan sesi, bukan asumsi dari exception Node.
   - **5 commit / 6 gagal:** 5 tetap berlaku. Pertahankan batas mutasi; jangan replay 5 atau memulihkan policy permisif.
   - Commit6 tidak pasti: UNKNOWN. Inspeksi berizin sebelum tindakan; jangan insert/impor ulang otomatis.
   - **6 sudah commit:** menghapus kolom tier/down migration dapat menghilangkan assignment/provenansi baru dan memecah kode. Review perbaikan maju/restore berdasarkan bukti backup serta rekonsiliasi efek; tidak ada down migration tersertifikasi.
   - Tidak ada izin menghapus Authusers, reset kata sandi massal, rebind email/provenansi, membuka grant luas, mematikan trigger/RLS atau replay baseline untuk recovery.

Dependensi tetap **5→6; 5+6+7→8→9→10**.4,7,11,12 bukan seluruhnya rantai keras numerik;11/12 kohort terpisah.5/6 tidak menyelesaikan pekerjaan7/8, chat, sertifikat atau consent. Draf000004–000012 **DRAFT — JANGAN DIJALANKAN**.

## 9. Pemeriksaan yang benar-benar dijalankan OpenAI

| Pemeriksaan | Hasil dan batas |
|---|---|
| Pembacaan penuh5/6, kedua diagnostik, kompatibilitas/historis, helper/action/konsumen terpilih | Review sumber; bukan eksekusiSQL. Pencarian pada sourcefolder, bukan data/env. |
| Python baca-saja metadata/hash | Capturetime, roleflags, owner, tipe kolom audit dan OLD non-internal trigger diperiksa; hash masukan cocok. Tidak menyalin rawexport ke repo. |
| `/tmp/e17-db-a5-final-check.py` | Pemeriksaan terbatas hash7artefak, JSON tanpa duplicate keys, fakta OLD/NEW/pointer dan integritas9body, susunan sumber5/6, kelengkapan IDtemuan/gerbang laporan, serta preservasi manifes terpilih; PASS. Log `/tmp/e17-db-a5-final-check.log`. Bukan uji mesin atau bukti semantik lengkap. |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_enrollment_mutation_migration.py` | **10 tes PASS**, exit0; leksikal/struktur/hash, bukan parser/engine PostgreSQL atau perilakuRLS. Log `/tmp/e17-db-a5-mutation-tests.log`. |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_explicit_enrollment_tier_migration.py` | **9 tes PASS**, exit0; assertstrings/struktur/UIpayload, bukan seluruh drift/precheck. Log `/tmp/e17-db-a5-tier-tests.log`. |
| `node --test tests/enrollment-tier-action.test.cjs` | **19 tes PASS / 0fail/cancel/skip**, suites0, ~1.53s. TypeScript asli ditranspilasi; RPC/auth/cache dimock dengan import terbatas. Bukan bukti JWT/RLS/locking/audit runtime. Log `/tmp/e17-db-a5-action-tests.log`. |

Tes lulus tidak menutup A5-01–10 atau mengizinkan rollout. Tidak menjalankan tesglob/regresi luas, tsc/lint/build/server/browser, SQLparser/engine/psql, jaringan, instalasi, migrasi atau deploy. Tes/SQL tidak diubah. Python mengimpor pemisah pernyataan leksikal lokal, bukan mengirim SQL ke mesin PostgreSQL.

Snapshot sebelum delegasi `/tmp/e17-db-a5-before.39vnnilv/manifest.json`; snapshot takeover `/tmp/e17-db-a5-takeover-before.lnoshvb6/manifest.json`: masing-masing **349 berkas terpilih**, bukan seluruh tree/cache/env/data. Target laporan belum ada saat takeover. Hasil hash final dicatat checkpoint; gitstatusdirty bukan baseline bersih. File typo0-byte migrasi3 dipertahankan; tidak ada commit/push/reset/clean.

## 10. Keputusan dan kelanjutan

- **Selesai:** peninjauan kesiapan5/6 dan laporan. Belum ada implementasi perbaikan/database.
- **Belum siap:** mengajukan eksekusi5/6; inventori terkini, penguatan precheck/lock/postcheck, kohort aplikasi, runtimecases dan recovery belum lengkap.
- **Rekomendasi berikut:** satu scope **penguatan kesiapan sumber5/6 dan diagnostik/preflight terbatas beserta tes regresi offline**, setelah keputusan pengguna. Dasarkan perubahan pada A5-02/03/04/05/09, bukan default/backfill atau penghapusan guard. Querybaru memerlukan review/persetujuan sebelum pengguna menjalankannya.
- **Keputusan berikut yang diperlukan:** izin perubahan sumber tersebut; operator/window/timeout/trafik dan backup/recovery sebelum mutasi; izin baru untuk review baris legacy bila diperlukan; kebijakan akses historis/NULL. Tidak meminta token/password/kredensial.
- **Tidak boleh disimpulkan:** backend sempurna/lancar/aman, semua konsumen patuh, migrasi sudah/belum pernah dijalankan, data historis utuh atau rilis produksi siap. Item12/13 dan integrasi nyata tetap terbuka.
