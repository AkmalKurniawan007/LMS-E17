# DB-A6 — Penguatan sumber enrollment dan tier 000005–000006

**Status: SELESAI REVIEW SUMBER DAN REGRESI OFFLINE / NOT ENGINE-VALIDATED / BLOCKED FOR APPLY.**

**Semua SQL dalam paket ini tetap DRAFT / JANGAN DIJALANKAN.** Tidak ada izin menjalankan preflight, diagnostik, migrasi, atau fixture. Lingkungan yang dituju hanya `e17course-staging`, PostgreSQL 17.x, bukan produksi.

## 1. Lingkup, atribusi, dan arti penerimaan

Paket ini memperkuat sumber dua draf migrasi, dua diagnostik metadata, satu preflight katalog, tiga berkas pengujian, dan panduan ini: tepat sembilan berkas DB-A6. Dua dokumen koordinasi diperbarui terpisah. Tidak ada perubahan aplikasi/DAL/UI/action, migrasi lain, fixture, pengujian hilir, konfigurasi, dependensi, atau provider dalam sesi penyelesaian ini.

- **coder (`nine-router/pi`)** menyusun fondasi paket dan tiga revisi sebelumnya. Ketiganya ditolak setelah review; hasil tes hijau pada revisi tersebut bukan penerimaan final.
- Pengguna kemudian secara eksplisit mengizinkan **OpenAI memperbaiki sembilan berkas DB-A6**. OpenAI memperbaiki kontrak migrasi/diagnostik/metadata dan validator, lalu melanjutkan review dan penyelesaian setelah pengguna meminta meneruskan pekerjaan yang belum selesai. Tidak ada coder/revisi keempat aktif dan tidak ada pergantian provider diam-diam.
- Sesi lanjutan menemukan serta memperbaiki lagi ketidaksesuaian `search_path` dengan teks policy, tiga pin body diagnostik yang masih lama, kekurangan penjagaan missing-state/binding constraint, detail metadata, dan pemeriksaan hak efektif service pada RPC.
- Panduan ini **menggantikan panduan revisi 3 yang belum diterima**. Klaim perbaikan dan hash pada versi lama tidak boleh dipakai sebagai gambaran berkas final.

Penerimaan hanya untuk **paket sumber lokal dengan batas review/offline di bawah**. Tidak menyatakan sintaks diterima PostgreSQL, RLS teruji, transaksi teramati, seluruh dependency graph aman, database terkini cocok, atau aplikasi siap produksi. G6 penguatan sumber ditangani dalam batas ini; tidak menutup gerbang operasional atau izin penerapan.

## 2. Artefak final dan SHA-256

| Berkas | SHA-256 |
|---|---|
| `supabase/migrations/20261019000005_enrollment_mutation_security.sql` | `250340d014d21a9a1a39bd1913f80b0f2b29297c907af52beb7440e984a304dc` |
| `supabase/migrations/20261019000006_explicit_enrollment_tier.sql` | `8f053ce968db13a0e9dfc89b4c22f8b0510834fbc59990d46c4af8b5f518c1f7` |
| `docs/audit/verify_enrollment_mutation_security.sql` | `6eea80c4f81b87928b3e44a53d120aac5887bc90322aa9897609f82d4e0d74e9` |
| `docs/audit/verify_explicit_enrollment_tier.sql` | `bea0c244b7c0d67ef07c9855d54d81639172e3d50b7c8ef08965a7f5bb3469d4` |
| `docs/audit/ENROLLMENT_TIER_PREFLIGHT_DB_A6.sql` | `a7b1316c3f56ca7bb5400a72b60c6ba446042c1d95e0ca21bebe7543a6188b8f` |
| `tests/verify_enrollment_mutation_migration.py` | `60e458ac62c17e613060e1b1db115de1770c59e1db2956f60222007c4f2f48b6` |
| `tests/verify_explicit_enrollment_tier_migration.py` | `f67f003399962f44ef92088911c982f05b9b260dcd57afb2b840f07a54311494` |
| `tests/enrollment-tier-preflight.test.cjs` | `c41399272d9b4bcdef1acbfda301853b35191e2883843028122c500316d2f45a` |
| `docs/audit/ENROLLMENT_TIER_SOURCE_HARDENING_DB_A6.md` | Tidak memasukkan hash diri sendiri; dicatat pada manifest final dan dokumen koordinasi. |

Hash merupakan pemeriksaan byte/provenansi, bukan bukti kesetaraan semantik, autentikasi proyek, atau keamanan.

## 3. Bukti historis versus bukti baru sesi lanjutan

### 3.1 Dua masukan metadata historis

Hanya dua ekspor privat berikut yang diizinkan. Tidak disalin ke repositori dan tidak membaca baris aplikasi:

| Masukan | Capture historis | Ukuran dan SHA-256 |
|---|---|---|
| `/mnt/c/Users/USER/Downloads/staging.json` | `2026-10-28T07:34:47.88447+00:00` | 2,940,156 bytes; `c9b12236657d07c8edf2d4d48e07b4e44bcfba30372654f5b260698c5e7d9637` |
| `/mnt/c/Users/USER/Downloads/staging_db_a3_definitions .json` — spasi sebelum ekstensi | `2026-10-29T02:23:11.559305+00:00` | 61,033 bytes; `7e137721fabb06fbf8929e11cd3e1dcf3baf9efc70e187c1dc56bfb77d4699cd` |

Hash keduanya diperiksa ulang. JSON diperiksa tanpa duplicate keys; tuple sepuluh kolom/enam constraint enrollment pada draf 6 dicocokkan dengan OLD, beserta delapan kolom audit, metadata/ACL tiga helper, dan integritas sembilan body pada ekspor definisi. Ini **pencocokan masukan historis**, bukan capture database baru. Targeted DB-A3 tidak memperbarui seluruh inventori tier/RPC/trigger.

Konfirmasi historis pengguna atas selector `e17course-staging` dan preview rahasia lokal adalah attestation operator, bukan autentikasi proyek secara kriptografis. Nama database `postgres` tidak mengidentifikasi proyek. Riwayat migrasi tetap tidak diketahui; objek discovery yang hilang tidak membuktikan suatu migrasi belum pernah diterapkan.

### 3.2 Kehilangan arsip sementara dan baseline baru

Pada resume, snapshot awal DB-A6, arsip tiga revisi ditolak, dan skrip/log probe lama di `/tmp` sudah tidak tersedia. Kehilangan ini disampaikan kepada pengguna. Tidak ada rekonstruksi yang diklaim sebagai bukti asli dan tidak ada klaim menjalankan ulang skrip lama tanpa perubahan.

Baseline baru: `/tmp/e17-db-a6-resume-before.l8k1jj46/`, berisi `manifest.json`, `scope.json`, dan salinan sumber terpilih pada `files/`; pointer `/tmp/e17-db-a6-resume-before-path.txt`. **352 berkas terpilih**, bukan pengganti identik manifest historis 350/353 dan bukan atestasi seluruh tree/env/data/cache. Dokumen penjelasan proyek yang dibuat terpisah juga dilindungi oleh baseline baru.

Review sesi lanjutan mencakup pembacaan penuh lima sumber SQL dan tiga tes DB-A6, panduan lama, tes action tier, panduan Next data-security, serta seluruh diff SQL 344 baris dan diff tes 284 baris terhadap baseline resume. Perubahan takeover sebelum resume dinilai dari sumber saat ini dan hash historis yang masih tercatat; tidak mengklaim diff terhadap arsip hilang telah dibuat ulang.

Setelah penyelesaian: sembilan berkas DB-A6 dan dua dokumen koordinasi berubah terhadap baseline baru; **341 dari 352 tetap identik, 11 perubahan berizin, nol berkas terpilih hilang**. Ini tidak membuktikan keadaan berkas yang tidak masuk manifest maupun preservation sejak snapshot lama yang hilang.

## 4. Kontrak sumber migrasi

### 4.1 Batas lingkungan dan pelaksana

Kedua draf mensyaratkan `170000 <= server_version_num < 180000`, executor `postgres`, serta CREATE **dan** USAGE public secara terpisah. Pemeriksaan flag inti membedakan `postgres`/`service_role` BYPASSRLS non-superuser dari `anon`/`authenticated` non-BYPASSRLS dan non-superuser; INHERIT diperiksa pada dua role pengelola tersebut. Bukan klaim seluruh flag atau kemampuan setiap role terinventarisasi lengkap.

Owner tabel yang dituju diverifikasi `postgres`, relkind tabel biasa, RLS aktif tanpa FORCE, termasuk recheck setelah lock. Owner tabel dapat melewati RLS tanpa FORCE; superuser/BYPASSRLS terpisah dari FORCE. BYPASSRLS tidak memberikan DML/EXECUTE dan tidak meniadakan trigger.

`SET LOCAL search_path = pg_catalog` menjaga lookup transaksi. Karena `public` tidak terlihat pada path tersebut, pembandingan hasil `pg_get_expr` menggunakan `public.app_is_admin()` dan `public.app_is_lms_member()`. Ini mengoreksi ketidakkonsistenan sumber, bukan hasil uji deparser engine.

### 4.2 Lock dan batas konkurensi

- Draf 5: enrollments ACCESS EXCLUSIVE NOWAIT, kemudian users SHARE ROW EXCLUSIVE NOWAIT.
- Draf 6: audit_logs SHARE ROW EXCLUSIVE NOWAIT, enrollments ACCESS EXCLUSIVE NOWAIT, kemudian users SHARE ROW EXCLUSIVE NOWAIT.
- `lock_timeout` lokal lima detik; NOWAIT langsung menolak lock yang berkonflik. Tidak semua SELECT berkonflik dengan SHARE ROW EXCLUSIVE.
- Lock mendahului pemeriksaan kontrak tabel yang terkunci. Ini bukan jaminan nol gangguan, nol deadlock, atau perlindungan semua dependency.
- Lock tabel tidak membekukan global roles, functions, membership, maupun default ACL. Maintenance/DDL-freeze tetap prasyarat eksternal; tidak menambahkan lock katalog sistem sebagai jalan pintas.

### 4.3 Kolom, constraint, helper, trigger

Draf 5 memeriksa sepuluh kolom enrollment pra-tier: nama, posisi, namespace tipe, typmod, nullability, default fingerprint, dan generated/identity. Enam constraint dibandingkan untuk jenis, urutan kolom, target/kolom FK, tindakan FK, validasi, deferrability, no-inherit, dan hash source CHECK. Indeks PK/UNIQUE diperiksa untuk key, valid/ready/live, uniqueness/immediacy, predicate/expression, dan NULL semantics yang dituju. Ini bukan fingerprint lengkap seluruh opsi/index DDL.

Draf 6 mengulang kontrak sepuluh kolom/enam constraint dalam transaksi mandiri: commit draf 5 bukan gate permanen. Delapan kolom audit, dua constraint, FK user, default, indeks pendukung, izin INSERT dan ketidakhadiran trigger tambahan diperiksa. Kolom tier pascapenambahan harus posisi 11, ordinary nullable text tanpa default; CHECK tervalidasi mencakup kolom tersebut.

Tiga helper `app_is_admin`, `guard_users_role`, dan `app_is_lms_member` diperiksa untuk metadata, owner, config, body hash, dan ACL yang direview. Trigger users fase 3 dan trigger enrollment mempunyai binding, type bits, enabled state, nol argumen, serta tanpa WHEN yang dituju. Ini tidak menutup review seluruh dependency graph, termasuk helper lain dan internal FK behavior.

Gate output/typmod dan deparser inti diperiksa secara prosedural sebelum region deparse; draf 6 memiliki gate mandiri pre/post dan draf 5 re-gate pada postcheck. Boolean AND bukan jaminan urutan evaluasi deparser. Tipe extension yang sah dapat membuat gate memblokir; jangan melemahkan trust/grant/RLS untuk memperoleh hasil hijau.

### 4.4 Policy, ACL dan pembacaan legacy

Tiga policy mutasi baseline diganti dengan INSERT/UPDATE/DELETE authenticated yang memerlukan admin sesi. Policy SELECT legacy tetap dipertahankan. Pemeriksaan mencakup keempat identitas, command, role, permissiveness, dan USING/WITH CHECK; bukan hitungan empat saja.

Authenticated tetap memiliki DML agar admin aplikasi dengan sesi authenticated tetap bekerja; RLS dan BEFORE mutation guard membedakan admin dari siswa. Hak mutasi anon/PUBLIC serta TRUNCATE/REFERENCES/TRIGGER/MAINTAIN yang tidak diperlukan dicabut/diperiksa, termasuk privilege kolom dan inherited effective rights. REVOKE kolom tidak mengalahkan grant tabel; privilege bersifat aditif.

PUBLIC adalah ACL grantee OID 0, bukan named role `public` pada privilege API. Pencabutan EXECUTE PUBLIC diperiksa melalui `aclexplode`. Draf 6 juga memeriksa hak EXECUTE efektif service_role pada RPC: tidak hanya mengasumsikan default ACL. Tidak ada tambahan grant untuk memaksa gate lulus. Hak EXECUTE sendiri tidak melewati pemeriksaan admin sesi di RPC.

**Broad SELECT tidak diperbaiki oleh draf 5/6.** Jangan menyimpulkan isolasi pembacaan, keamanan semua penulis elevated lama, atau kebijakan lintas-batch sudah selesai.

### 4.5 Tier dan transaksi RPC tetap

- Tier enrollment sah: expert, complete, bootcamp; junior adalah akses video saja.
- Baris lama tetap NULL/unverified, tanpa default, backfill, atau promosi otomatis.
- INSERT tier NULL dan pengosongan tier terverifikasi ditolak dengan `23514`; update atribut lain pada legacy NULL tetap mempertahankan NULL.
- Mutation guard memakai konteks role SQL aktual dan sesi admin, bukan DEFINER current_user atau metadata klien.
- RPC memeriksa admin dan parameter sebelum SELECT FOR UPDATE; tidak ditemukan `P0002`; tier tidak sah `22023`; tidak berwenang `42501`.
- No-op null-aware mengembalikan changed=false tanpa audit baru. Perubahan menghasilkan UPDATE + INSERT audit dalam transaksi RPC yang sama, tanpa penelanan exception.
- Receipt tetap tepat: enrollment_id, batch_id, old_tier, new_tier, changed.

Body LF yang dipertahankan: guard mutation `39feb36cab3f2aba619ff45e0a9554d8`; guard tier `7e66d86712299558f0e9a4b66ab34137`; RPC `bf3dc573603ddd86eee1a548ac247b07`. Pin draf 6 dan kedua diagnostik cocok dengan body yang benar-benar disediakan, menormalisasi CRLF menjadi LF tanpa trimming/fuzzy alternatif. Kesamaan body bukan kesamaan seluruh DDL/owner/ACL atau bukti runtime.

## 5. Diagnostik dan preflight metadata

Kedua diagnostik tetap satu WITH/SELECT dengan sepuluh metrik. Policy diverifikasi melalui anti-join `IS NOT TRUE` per baris, dengan perbandingan nullable `IS NOT DISTINCT FROM`; tidak memakai `bool_and` yang mengabaikan NULL. Setiap deparser berada di bawah CASE positif. OID role nullable digunakan agar role hilang menghasilkan kegagalan pemeriksaan, bukan lookup named role yang melempar error.

Diagnostik tidak mengubah session search_path. Teks helper yang diharapkan dipilih menggunakan katalog `pg_function_is_visible` pada signature public yang tepat, sehingga spelling qualified/unqualified mengikuti visibility. Ini tidak menjalankan fungsi bisnis dan tidak menghapus schema secara longgar dari hasil deparse. Envelope fungsi dan body pin sekarang cocok dengan draf.

Preflight dirancang menjadi satu baris `preflight_payload` JSONB, catalog-only:

- Tiga tabel: public.enrollments, users, audit_logs, dengan missing/unsupported status.
- Kolom aktual termasuk namespace, posisi, typmod, null/default hash, identity/generated.
- Constraint aktual dengan FK ordinal local/referenced mapping, flags, supporting index OID, CHECK hash dan deparse gated.
- Sembilan nama constraint yang diharapkan mempunyai status ABSENT/UNSUPPORTED_CONSTRAINT_KIND/PRESENT. Tier CHECK yang ABSENT pada skema pra-6 dapat sesuai fase; PRESENT bukan bukti definisinya benar. Bandingkan inventori aktual, bukan status/nama saja.
- Indeks: valid/ready/live, uniqueness, immediacy, NULL semantics, key versus INCLUDE, expression/predicate gated.
- Policy aktual: roles termasuk PUBLIC OID 0, command/permissive/predikat.
- Enam rutin terikat nama/schema/signature dan tuple argumen berurutan; status jenis/language/SQL-body unsupported, flags, defaults count, nama/mode/tipe argumen, owner, config count dan search_path terfilter, body hash/length. Tidak mengekspor body mentah atau config lain.
- Tiga trigger bernama serta inventori noninternal trigger pada tiga tabel; tanpa raw tgargs.
- Role relevan, raw membership edges dan flags masing-masing edge, ancestor flags. Traversal dari root relevan dibatasi depth 10 dengan cycle/truncation status. Ini **bukan** komputasi hak efektif lengkap; batas kedalaman juga bukan jaminan batas jumlah path/waktu.
- Schema public/auth/pg_catalog: owner/ACL dan effective CREATE serta USAGE terpisah; actual table/column/function ACL; default ACL public dan global.

Gate preflight adalah keselamatan deparser/type-output dan versi, **bukan keputusan siap migrasi**. Tidak ada runner database, proof-of-history, evaluasi seluruh authorization graph, atau hasil runtime. Metadata nama/predikat dapat mengandung literal sensitif walau type-output trusted; operator wajib melakukan preview/redaksi lokal sebelum berbagi. Hash bukan anonimisasi yang terjamin.

## 6. Pengujian yang benar-benar dijalankan ulang

Semua perintah berikut murni offline; tidak mengeksekusi SQL atau mengakses jaringan.

| Perintah | Hasil final sesi lanjutan |
|---|---|
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_enrollment_mutation_migration.py` | **17 metode PASS**, 0.073s; subTest hash bukan metode tambahan. |
| `PYTHONDONTWRITEBYTECODE=1 python3 tests/verify_explicit_enrollment_tier_migration.py` | **16 metode PASS**, 0.202s. |
| `node --test tests/enrollment-tier-preflight.test.cjs tests/enrollment-tier-action.test.cjs` | **90 entri PASS**, 0 fail/cancel/skip/todo, suites 0; 2,733ms. Rincian: 5 top-level DB-A6 + 66 child mutation + 19 action mock, bukan 90 skenario database. |
| `node --test /tmp/e17-db-a6-resume-probes.cjs` | **16 entri PASS**, 0 fail/cancel/skip/todo, suites 0; 816ms. Skrip baru, bukan probe lama yang direkonstruksi. |
| `PYTHONDONTWRITEBYTECODE=1 python3 /tmp/e17-db-a6-resume-final-check.py` | Pemeriksaan hash terlindungi, JSON, tuple metadata historis, integritas body, scope manifest dan konsistensi panduan; hasil akhir disimpan terpisah. |

Log final: `/tmp/e17-db-a6-resume-final-{mutation,tier,node,probes}.log` dan `/tmp/e17-db-a6-resume-final-check.log`. Bukti sementara dapat hilang lagi; jangan mengklaim rerun di masa depan sebelum memeriksa ketersediaannya.

Baseline awal resume benar-benar lulus 16+15 Python dan 72 Node, tetapi probe baru hanya **7 PASS/9 FAIL**: lima fakta sumber dan empat mutasi inventori/binding yang belum tertangkap. Kegagalan tersebut disimpan pada `/tmp/e17-db-a6-resume-probes-before.log`. Satu label probe missing-constraint memakai anchor pertama yang sebenarnya mengenai CASE tabel; regresi permanen kini menguji missing tabel **dan** named constraint secara terpisah. Log iterasi juga mempertahankan kegagalan penjagaan CASE tabel sebelum koreksi. Tes hijau awal tidak dipakai sebagai alasan melewatkan source review.

Validator menggunakan token/leksikal untuk string, E-string, quoted identifiers, dollar body dan nested comments; membatasi struktur CTE, tuple, clause trust/binding, source/function namespace, raw fields, CASE dan body consistency. **Bukan SQL parser, AST, sandbox, atau privilege simulator.** Penolakan 66 mutasi tertentu tidak membuktikan semua mutasi berbahaya akan ditolak. Action tests memakai RPC mock; bukan bukti JWT/RLS, lock, atau rollback audit di engine.

Tidak menjalankan broad test glob, typecheck baru, lint/build, SQL engine/parser, psql/dry-run, REST/Auth/API/browser/app/server/email, instalasi, commit/push atau deployment.

## 7. Pelestarian dan integrasi hilir

Hash laporan accepted DB-A5, DB-A2, DB-A4, tiga artefak DB-A3 beku, empat migrasi awal dan typo nol-byte diperiksa ulang, bersama dua ekspor privat: **13 protected hash checks**. Laporan analisis historis tidak diubah untuk menutupi perubahan sumber.

Pin migrasi 5 dalam tes tier yang diizinkan diperbarui. Pin migrasi 1–4 dan typo `20261019000003_signup_role_and_crm_s ecurity.sql` tetap. Lima tes hilir berikut di luar scope dan tidak diubah/dijalankan dalam sesi ini:

- `tests/verify_batch_mentor_mutation_migration.py`
- `tests/verify_certificate_mutation_migration.py`
- `tests/verify_chat_access_isolation.py`
- `tests/verify_chat_membership_mutation_migration.py`
- `tests/verify_enrollment_read_isolation.py`

Pin lama memerlukan review integrasi terpisah, **bukan penggantian hash otomatis**. Tidak ada klaim seluruh regresi repositori hijau atau kegagalan hilir pasti hanya masalah pin; perlu meninjau dependency, asumsi fixture, dan kompatibilitas aktual.

## 8. Gerbang yang masih terbuka

| Gerbang DB-A5 | Status setelah DB-A6 |
|---|---|
| G1 Target/privasi | Attestation capture mendatang tetap diperlukan; tidak ada izin query baru. |
| G2 Skema terkini | MISSING_EVIDENCE; preflight baru belum dijalankan. |
| G3 Policy/helper | Sumber pemeriksaan diperkuat; graph terkini dan behavior belum dibuktikan. |
| G4 Executor/privilege | Kontrak source-only; role/ACL aktual saat penerapan belum diverifikasi. |
| G5 SQL audit | Kontrak source diperkuat; audit failure/rollback belum diuji engine. |
| G6 Penguatan sumber | Selesai untuk paket source/offline yang direview ini; NOT ENGINE-VALIDATED. |
| G7 Kohort aplikasi | Versi deployed, penulis elevated lama, konsumen tier/NULL dan pembukaan trafik tetap di luar scope. |
| G8 Legacy NULL | Tidak ada default/backfill/promotion pada sumber; tidak membaca atau membuktikan isi baris. |
| G9 Pemulihan/operator | Maintenance/DDL-freeze, backup/restore, owner STOP dan recovery belum terbukti. |
| G10 Otorisasi/integrasi | Subset statis/mock PASS; runtime, konkurensi, REST/JWT, dan kehilangan receipt tetap terbuka. |
| G11 Izin penerapan | BLOCKED; tidak ada izin menjalankan SQL. |

A5-10 tentang envelope hasil action tier belum diperbaiki dalam DB-A6. RPC yang baru tidak mengamankan penulis elevated lama. Broad SELECT, privasi storage/cache, provenance hak bersama, proses lintas Auth/Node/job/role/video/notifikasi/filesystem audit, dan pekerjaan backend lain tetap terpisah.

## 9. STOP dan pemulihan

Ini batas konseptual, **bukan instruksi eksekusi**:

- Mismatch kontrak atau `55000`: STOP, review bukti; jangan mengendurkan guard/grant/RLS.
- Lock conflict `55P03`: STOP, tanpa autoretry buta.
- Draf 5 dan 6 masing-masing BEGIN/COMMIT. Commit 5 tidak dibatalkan oleh kegagalan 6. Jangan mengembalikan policy lama yang permisif sebagai pemulihan otomatis.
- Timeout/error/lost receipt/disconnect sekitar commit adalah **UNKNOWN**, bukan bukti rollback atau retry-safe. Rekonsiliasi memerlukan otorisasi dan bukti transaction state yang terpisah.
- Transaksi RPC hanya mencakup perubahan tier dan audit SQL di dalamnya, bukan rangkaian Auth/Node atau efek eksternal.
- Tidak ada down-migration atau rencana restore yang telah dibuktikan. Menghapus tier dapat menghancurkan informasi dan merusak kompatibilitas.
- Dependensi historis tetap 5→6 dan 5+6+7→8→9→10; 11/12 kohort terpisah. Tidak ada wildcard apply, replay, baseline import, atau fixture tierless setelah 6.

**Pekerjaan dihentikan setelah paket lokal ini. Tidak meminta pengguna menjalankan SQL sekarang, tidak membuka scope implementasi berikutnya otomatis, dan tidak menyatakan backend selesai atau siap produksi.**
