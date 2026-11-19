# Kandidat patch signup/profil marketing — panduan operator

**Status: NOT APPLIED / NOT production-approved.** Rehearsal PostgreSQL, effective-role, exception-path, dan concurrency: **NOT RUN** dalam lingkungan pengembangan ini. Tes Node hanya memeriksa kontrak sumber; bukan bukti bahwa signup produksi berhasil.

## 1. Batas perubahan

Patch hanya menghapus default `siswa` pada `public.users.role`, memperbarui empat fungsi signup/profil dan ACL EXECUTE yang diperlukan. Pembeli baru memiliki role **NULL**; metadata `role` tidak memberi kewenangan LMS. Akun lama admin/mentor/siswa, data historis, helper admin, tabel, constraint, trigger dan kebijakan RLS dipertahankan. Lead baru memakai `web_register`; konflik email hanya memperbarui aktivitas (trigger lama juga memperbarui `updated_at`), bukan status/catatan/konversi.

Ini bukan penyelesaian checkout/Duitku, modul, notifikasi, recovery atau seluruh situs. Audit role historis merupakan prasyarat operator terpisah; **tidak** ada backfill/demosi massal. Kebijakan SELECT mentor yang sudah ada tidak didesain ulang oleh patch ini.

## 2. Gerbang wajib sebelum produksi

1. Selesaikan review independen sumber. Jangan menjalankan kandidat berstatus CHANGES REQUIRED.
2. Pilih clone **terisolasi** PostgreSQL 17 / Supabase-compatible untuk rehearsal. Nama tampilan `e17course-staging` saja tidak membuktikan identitas atau kesesuaian. Cocokkan project ref dan endpoint koneksi dengan dashboard, pastikan **bukan** `qkvjkcakxwiwmevgrgku`, catat identitas/role/versi. `current_database() = postgres` bukan bukti project ref.
3. Gunakan schema dan fingerprint **baseline produksi yang belum dipatch**. Staging lama mungkin sudah berisi draft berbeda; preflight harus berhenti pada drift. Jangan mengedit hash/manifest, menghapus constraint/policy, atau menerapkan draft lama agar tes lolos. Siapkan clone yang sesuai melalui proses operator yang ditinjau, bukan mengubah baseline produksi.
4. Isolasi akses, nonaktifkan delivery SMTP/Auth hooks/webhook/outbound dan integrasi pembayaran pada clone melalui konfigurasi yang disetujui. Jangan memakai akun/customer produksi sebagai fixture. Skrip hanya melakukan SQL sintetis `@example.invalid`, bukan memanggil Auth/email/payment API.
5. Siapkan backup/PITR yang disetujui dan bukti pemulihannya. Untuk backup logis, operator harus memvalidasi daftar arsip (`pg_restore --list`) dan **melatih restore di target terisolasi yang benar**, termasuk ownership/ACL/dependensi Supabase; `pg_dump` sukses saja bukan bukti bisa pulih. Jangan menggunakan `--clean` atau menjalankan `pg_restore` ke produksi dalam prosedur ini. Simpan backup berisi data sensitif secara terenkripsi di penyimpanan backup terlindungi **di luar source/VCS/chat**. Catat waktu, cakupan, hasil restore dan penanggung jawab tanpa kredensial/data pribadi.
6. Simpan hasil tiap tahap: identitas target, versi, operator, fingerprint, status PASS/FAIL/INFO, error SQLSTATE, rollback/cleanup, dan review. Jangan menyimpan connection string, password atau Auth rows dalam laporan.

## 3. Urutan rehearsal dan produksi

| Tahap | Berkas | Tempat |
|---|---|---|
| 1 | `docs/audit/sql/marketing_signup_profile_preflight.sql` | Clone baseline terisolasi dahulu |
| 2 | `supabase/migrations/20261104090000_marketing_signup_profile_security.sql` | Clone yang lolos gerbang |
| 3 | `docs/audit/sql/marketing_signup_profile_verify.sql` | Clone sesudah patch |
| 4 | `tests/sql/marketing_signup_profile_regression.sql` | **Hanya** clone terisolasi, sesi terpin dan opt-in eksternal |
| 5 | Protokol concurrency di bawah | **Hanya** clone, dua koneksi terpin |
| 6 | Verify ulang dan verifikasi cleanup | Clone; harus kembali ke metadata patch yang sama |
| 7 | Fresh preflight, migration, verify | Produksi **hanya setelah** seluruh review/rehearsal/backup disetujui operator |

Preflight/postcheck membaca katalog dalam transaksi `BEGIN READ ONLY ... ROLLBACK`, menggunakan `search_path = pg_catalog, public` untuk deparsing yang konsisten. Hasil baseline normal: **33 PASS + 1 INFO, 0 FAIL**. Object hilang/tambahan, overload, ACL/predicate/column/config drift harus menghasilkan FAIL; lihat expected/actual per object. Hasil INFO bukan kegagalan. Jika UI menyembunyikan hasil SELECT karena ROLLBACK di akhir, gunakan jalur read-only yang menampilkan result set (misalnya `psql -f`) dan simpan hasil; **jangan** menganggap “Success” tanpa hasil pemeriksaan sebagai PASS.

Migrasi mengulang kontrak baseline **di dalam transaksi sebelum DDL**, membatasi lock 5 detik/statement 15 detik, dan mensyaratkan selected role `postgres`. Postcheck memakai collector/comparator yang identik, dengan hanya delta role-default/four-function/config/ACL yang diharapkan. Rerun migration sesudah berhasil harus menolak baseline yang sudah berubah; jangan menghilangkan guard untuk mengulangnya.

**Produksi:** verifikasi dashboard project ref tepat **`qkvjkcakxwiwmevgrgku`** dan SQL Editor selected role **`postgres`**. Jangan menyimpulkan project dari nama database. Jalankan fresh preflight segera sebelum apply, bukan memakai hasil rehearsal lama. Jangan jalankan fixture atau concurrency di produksi. Asisten tidak menerapkan SQL ini.

### Sesi fixture terisolasi

Gunakan koneksi terpin langsung/session-mode yang telah diverifikasi, bukan transaction-pool atau asumsi dua tab SQL Editor memakai koneksi yang sama. Contoh operator dengan `psql` (tanpa menaruh password di perintah/laporan):

```text
\set ON_ERROR_STOP on
\set VERBOSITY verbose
```

Setelah mengecek project/role/no-outbound secara eksternal, operator **di sesi yang sama** mengaktifkan opt-in:

```sql
SET app.test_environment = 'isolated_staging_rehearsal';
```

Kemudian jalankan file fixture dengan `\i tests/sql/marketing_signup_profile_regression.sql`. File **tidak** menetapkan opt-in tersebut sendiri; unset/nilai salah atau role selain postgres harus menolak sebelum INSERT. Hasil tanpa error diakhiri ROLLBACK; file tidak mengeluarkan klaim engine PASS dari sekadar komentar. Catat hasil tiap case. Pada error: hentikan, jalankan `ROLLBACK;`, periksa sebab, jangan melanjutkan case berikutnya dalam transaksi aborted.

Fixture mencakup metadata berbahaya, RPC dengan role/UID nyata, repair buyer, dua RPC untuk setiap role kanonikal sambil mempertahankan seluruh profil/tanpa lead, eskalasi ditolak dan edit nama legal, admin/service promotion, CRM converted-preservation, serta shadow temp tables. Atomicity memakai **CHECK failpoint terisolasi sementara** pada lead sintetis (bukan menonaktifkan trigger/melemahkan constraint asli), menangkap tepat 23514/nama failpoint, memeriksa Auth/profil tidak tersisa dan lead lama identik. CHECK diturunkan kembali dan semua perubahan dibatalkan oleh ROLLBACK. **Jangan salin bagian failpoint ke produksi.**

## 4. Rehearsal concurrency/replay — belum dijalankan

Gunakan dua proses `psql` dengan koneksi backend terpin/session-mode; mode pool transaksi atau dua tab SQL Editor **bukan bukti** dua transaksi stabil. Lakukan hanya setelah gerbang clone/no-outbound/opt-in. Set ON_ERROR_STOP/VERBOSITY pada setiap koneksi. Tidak ada call layanan eksternal.

### Prasyarat terlihat oleh kedua sesi (operator clone saja)

Periksa bahwa UUID `...0088`, `...0089` dan email di bawah belum ada; hentikan pada benturan, jangan hapus data yang tidak dibuat protokol ini. Dalam satu transaksi setup terpisah yang dibatasi timeout, buat fixture lalu COMMIT **hanya di clone** agar terlihat kedua sesi:

```sql
BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '5s';
DO $setup$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' OR current_setting('app.test_environment',true) IS DISTINCT FROM 'isolated_staging_rehearsal' THEN RAISE EXCEPTION 'STOP isolated setup'; END IF;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id IN('00000000-0000-0000-0000-000000000088','00000000-0000-0000-0000-000000000089') OR email IN('concurrent-88@example.invalid','concurrent-89@example.invalid')) OR
     EXISTS(SELECT 1 FROM public.users WHERE id IN('00000000-0000-0000-0000-000000000088','00000000-0000-0000-0000-000000000089') OR email IN('concurrent-88@example.invalid','concurrent-89@example.invalid')) OR
     EXISTS(SELECT 1 FROM public.marketing_leads WHERE email='concurrent-88@example.invalid') THEN RAISE EXCEPTION 'Fixture collision; stop'; END IF;
END;
$setup$;
INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
 ('00000000-0000-0000-0000-000000000088','concurrent-88@example.invalid','{"full_name":"Concurrent buyer"}'),
 ('00000000-0000-0000-0000-000000000089','concurrent-89@example.invalid','{"full_name":"Conversion owner"}');
INSERT INTO public.marketing_leads(full_name,email,source,status,notes,converted_user_id,converted_at,last_activity,created_at,updated_at) VALUES
 ('Keep concurrent name','concurrent-88@example.invalid','imported','converted','Keep concurrent notes','00000000-0000-0000-0000-000000000089','2020-01-01T00:00:00Z','2020-01-02T00:00:00Z','2020-01-01T00:00:00Z','2020-01-02T00:00:00Z');
DELETE FROM public.users WHERE id='00000000-0000-0000-0000-000000000088';
COMMIT;
```

Verifikasi hasil setup: dua Auth row, profil buyer88 tidak ada, profil89 roleNULL, tepat satu lead88 dengan seluruh nilai di atas. Simpan snapshot row sintetis ini untuk perbandingan full-row setelah ROLLBACK kedua sesi.

### Sesi A — profile repair dan replay, lalu tahan transaksi

```sql
BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '5s';
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claim.sub" = '';
SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000088","role":"authenticated"}';
SELECT current_user, current_setting('role'), auth.uid(); -- harus authenticated/authenticated/uid88
SELECT public.ensure_marketing_profile(); -- guest
SELECT public.ensure_marketing_profile(); -- guest; replay tidak menggandakan profil/lead
-- TAHAN transaksi ini sementara sesi B menjalankan call.
```

### Sesi B — contend pada profile/CRM RPC, bukan Auth PK

Jalankan BEGIN/settings/role/claims yang **sama** seperti A, verifikasi role/uid, lalu `SELECT public.ensure_marketing_profile();`. Call harus menunggu unique-arbiter profil milik transaksi A.

- **Jalur selesai:** A menjalankan `ROLLBACK;` sebelum 5 detik; B lalu sukses `guest`, membuat satu profilNULL dan memperbarui lead88 tanpa mengubah konversi/status/catatan. B harus `ROLLBACK;` juga.
- **Jalur timeout:** biarkan A menahan lebih dari 5 detik; B diharapkan mendapat lock timeout **55P03**, bukan dinyatakan PASS untuk sembarang error. B harus `ROLLBACK;` (transaksi aborted). A lalu `ROLLBACK;`. Ulangi B dari BEGIN baru; call harus sukses `guest`, lalu B `ROLLBACK;`. Statement timeout 57014 atau error lain harus dicatat/diinvestigasi, bukan diklaim sebagai hasil lock-timeout yang dimaksud.
- Selagi B berhasil tetapi sebelum rollback, verifikasi dalam B sendiri profil88 tepat satu/roleNULL. Sebagai operator, periksa lead sintetis setelah transaksi selesai atau melalui konteks yang memang berwenang; buyer biasa tidak diberi SELECT CRM tambahan demi tes.

Setelah **kedua** ROLLBACK, owner harus memverifikasi: Auth88/89 masih satu masing-masing, profil88 kembali **tidak ada**, profil89 masihNULL, dan lead88 kembali **identik dengan snapshot setup** (termasuk timestamp, id, status, notes, full_name, source, converted_user_id/at). Tidak cukup hanya menghitung lead. Catat wait/release/SQLSTATE dan hasil pemeriksaan.

### Cleanup prasyarat yang sempat di-COMMIT

Jalankan setelah verifikasi full-row snapshot di atas, pada owner clone yang terpin. Jika assertion berbeda, ROLLBACK dan investigasi, bukan memperluas DELETE:

```sql
BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '5s';
DO $cleanup$
DECLARE affected integer;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' OR current_setting('app.test_environment',true) IS DISTINCT FROM 'isolated_staging_rehearsal' THEN RAISE EXCEPTION 'STOP isolated cleanup'; END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE id='00000000-0000-0000-0000-000000000088') THEN RAISE EXCEPTION 'Buyer profile should have rolled back'; END IF;
  DELETE FROM public.marketing_leads WHERE email='concurrent-88@example.invalid' AND converted_user_id='00000000-0000-0000-0000-000000000089' AND source='imported' AND status='converted' AND notes='Keep concurrent notes';
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Lead cleanup count %',affected; END IF;
  DELETE FROM auth.users WHERE (id='00000000-0000-0000-0000-000000000088' AND email='concurrent-88@example.invalid') OR (id='00000000-0000-0000-0000-000000000089' AND email='concurrent-89@example.invalid');
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>2 THEN RAISE EXCEPTION 'Auth cleanup count %',affected; END IF;
  DELETE FROM public.users WHERE id='00000000-0000-0000-0000-000000000089' AND email='concurrent-89@example.invalid' AND role IS NULL;
  GET DIAGNOSTICS affected=ROW_COUNT;
  IF affected<>1 THEN RAISE EXCEPTION 'Profile cleanup count %',affected; END IF;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id IN('00000000-0000-0000-0000-000000000088','00000000-0000-0000-0000-000000000089')) OR
     EXISTS(SELECT 1 FROM public.users WHERE id IN('00000000-0000-0000-0000-000000000088','00000000-0000-0000-0000-000000000089')) OR
     EXISTS(SELECT 1 FROM public.marketing_leads WHERE email='concurrent-88@example.invalid') THEN RAISE EXCEPTION 'Cleanup left residues'; END IF;
END;
$cleanup$;
COMMIT;
```

Verifikasi lagi tidak ada Auth/profil/lead pada kedua UUID/email dan jalankan postcheck. Cleanup ini hanya untuk prasyarat yang sempat di-COMMIT di clone, **bukan** file fixture utama yang selalu ROLLBACK. Jangan meninggalkan prasyarat committed setelah rehearsal.

## 5. Berhenti, kegagalan, dan pemulihan

- FAIL preflight, baseline drift, wrong target/role, error atau timeout: **STOP**. Pada transaksi yang belum selesai jalankan `ROLLBACK;`; catat SQLSTATE dan object expected/actual. Jangan menjalankan statement berikutnya di transaksi aborted. Tidak ada retry otomatis atau modifikasi fingerprint untuk melewati guard.
- Error migrasi sebelum COMMIT: perubahan transaksi dibatalkan; pastikan ROLLBACK selesai dan verifikasi katalog sebelum mencoba kandidat yang telah diperbaiki/review ulang.
- Masalah setelah COMMIT: containment operasional yang disetujui, investigasi dan **forward-fix yang direview**. Jangan otomatis mengembalikan default siswa atau fungsi yang mempercayai metadata. Pemulihan backup adalah prosedur darurat terpisah dengan persetujuan, penilaian kehilangan data dan bukti restore-rehearsal—bukan rollback rutin patch ini.
- Postcheck PASS bukan bukti email/Auth/payment/website berjalan 100%. Penerimaan produksi tetap memerlukan hasil rehearsal, review dan keputusan operator; asisten tidak menjalankan migrasi, fixture atau deployment.
