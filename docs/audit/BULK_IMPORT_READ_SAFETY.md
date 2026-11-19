# Dokumen Audit Item 13 (P13-C2a): Keamanan Pembacaan & Penanganan Error Impor Massal (Bulk Import Read Safety)

**Tanggal:** 27 Oktober 2026  
**Status Implementasi:** DITERIMA sebagai patch lokal terbatas P13-C2a setelah revisi coder dan review/verifikasi independen OpenAI; bukan persetujuan rollout  
**Status Item 13:** **BELUM SELESAI / BELUM CLOSED** (Sub-paket bertahap, masih menyisakan sub-alur lain)  
**Pelaksana & Atribusi:** Subagen `coder` (`nine-router/pi`) mengimplementasikan aplikasi. OpenAI mereview diff/sumber, menjalankan tes/probe/typecheck independen, serta mengoreksi kecil harness tes (allowlist path/mutasi, seed, blank-ID dan isolasi user) dan laporan ini. Tidak ada edit aplikasi langsung oleh OpenAI pada C2a.  
**Lingkungan Eksekusi:** STRICT LOCAL / OFFLINE (Tanpa Basis Data Live, Tanpa Jaringan, Tanpa Runtime API/Browser, Tanpa Eksekusi SQL Migrasi)  
**Status Migrasi:** Draf `000004`–`000012` tetap draf lokal dan **TIDAK DIJALANKAN**

---

## 1. Catatan Evaluasi Review 1 & Bukti Rejection

Pada tinjauan Review 1, implementasi awal P13-C2a ditolak berdasarkan 4 defek yang direproduksi oleh pengujian probe independen `/tmp/e17-p13c2a-review1-probes.cjs` (0 pass / 4 fail):

1. **Defek 1 (User Lookup Envelope Loose Absence):** Respon kueri pengguna dengan amplop `{ data: null }` (tanpa atribut `error` atau `error: undefined`) secara keliru dianggap sebagai ketiadaan riil pengguna (*absence*), sehingga memicu pemanggilan GoTrue Auth `createUser`.
   - *Perbaikan:* Mewajibkan amplop respon valid dengan pemeriksaan `error` lebih dahulu, verifikasi ketat `error === null` sebelum menginterpretasikan `data === null` sebagai ketiadaan riil.
2. **Defek 2 (Enrollment Lookup Envelope Loose Absence):** Respon kueri enrollment dengan amplop `{ data: null, error: false }` (falsy non-null) mengizinkan penyisipan pendaftaran kelas baru.
   - *Perbaikan:* Memeriksa error lebih dahulu, menolak amplop cacat (`error !== null`), dan hanya mengizinkan insert jika `data === null && error === null`.
3. **Defek 3 (Pelanggaran Kontrak Baseline Final Job Update):** Penambahan blok `try ... catch` baru pada pembaruan status job akhir menelan error lemparan (*thrown exceptions*), menyimpang dari perilaku baseline repositori di mana error yang di-throw dari SDK/transport harus me-reject promise pemanggil, sementara SDK-returned error diabaikan.
   - *Perbaikan:* Blok pembaruan status job akhir dikembalikan byte-identical ke baseline (`await supabaseAdmin.from('bulk_import_jobs').update(...).eq('id', jobId)` tanpa `try ... catch`).
4. **Defek 4 (Kardinalitas Mock PGRST116):** Mock helper `.maybeSingle()` dan `.single()` pada pengujian tidak memodelkan kardinalitas multi-baris (>1 baris) secara akurat.
   - *Perbaikan:* Helper `.single()` kini memvalidasi tepat 1 baris (0 atau >1 baris mengembalikan error `PGRST116`), dan `.maybeSingle()` memvalidasi 0 baris (`data: null, error: null`), 1 baris (`data: row, error: null`), serta >1 baris (`data: null, error: { code: 'PGRST116' }`).
5. **Verifikasi Probe Independen:** Seluruh 4 probe pada `/tmp/e17-p13c2a-review1-probes.cjs` kini **LULUS 100% (4 pass, 0 fail)**.

---

## 2. Jaminan Terbatas yang Diimplementasikan (*Scoped Guarantees*)

1. **Preflight Validasi Parameter & Batch:**
   - Otorisasi admin (`verifyMarketingAdmin`) dan validasi tier kanonikal (`isEnrollmentTier`) dievaluasi paling awal sebelum pemanggilan klien berhak istimewa (*service role*) atau efek samping apa pun.
   - Parameter `students` (harus array non-kosong) dan `batchId` (string non-kosong) divalidasi fail-closed.
   - Kueri preflight batch (`batches.select('id').eq('id', batchId).single()`) memeriksa properti error lebih dahulu serta mewajibkan `error === null` pada respons sukses. Jika error, data malformed, atau `id` mismatch: alur gagal fail-closed sebelum inisialisasi job import.

2. **Inisialisasi Job Impor Fail-Closed:**
   - Kueri `bulk_import_jobs.insert(...)` memeriksa properti error terlebih dahulu dan menolak error non-null/missing. Jika error hadir bersamaan dengan data terkontaminasi (`error + data`), error mendominasi dan alur seketika mengembalikan kegagalan.
   - Data receipt job divalidasi sebagai objek non-null dan non-array tunggal (tanpa pemeriksaan prototipe) dengan `jobData.id` bertipe string non-kosong.
   - Pengecualian runtime (*thrown exception*) saat pembuatan job ditangkap secara bersih tanpa menyebabkan *unhandled promise rejection*. Loop siswa dan pembaruan job akhir tidak dieksekusi jika job gagal dibuat.

3. **Validasi Baris Siswa Sebelum Lookup / Auth:**
   - Setiap elemen dalam array `students` divalidasi sebelum melakukan panggilan database atau Auth GoTrue.
   - Validasi memeriksa objek non-array (`typeof student === 'object' && student !== null && !Array.isArray(student)`) dengan string `email` dan `full_name` non-kosong (tanpa inspeksi rantai prototype eksplisit).
   - Baris tidak valid dicatat sebagai error pada `logDetails`, meningkatkan `failureCount`, dan melanjutkan ke baris berikutnya (`continue`) tanpa melempar uncaught exception.
   - Baris siswa dengan email hilang atau tidak valid memakai email pengganti sintetis (`invalid-student-row-X@internal.invalid`) untuk logging tanpa mengekspos rahasia.

4. **Keamanan Lookup Pengguna Eksisting (`users`):**
   - Beralih dari `.single()` ke `.maybeSingle()`.
   - Memeriksa `userLookupError` terlebih dahulu. Jika pembacaan gagal (termasuk kondisi `error + data`), baris tersebut langsung gagal dan loop melanjutkan ke baris berikutnya **TANPA** memanggil Auth `createUser`, insert enrollment, atau promosi peran.
   - Ketiadaan riil pengguna (`data === null && error === null`) menjadi satu-satunya kondisi sah untuk pembuatan akun baru.
   - Respon cacat (*malformed*, termasuk ketiadaan atribut error, nilai error non-null falsy, array, string, atau id kosong) ditolak fail-closed.
   - Pengguna eksisting yang valid menggunakan kembali ID kanonikal yang ada tanpa memicu pemanggilan Auth `createUser`.

5. **Verifikasi Pembuatan Akun Auth GoTrue:**
   - Memeriksa `authError` terlebih dahulu. Respon Auth dengan error atau lemparan eksepsi dicatat sebagai kegagalan baris tanpa melanjutkan ke pendaftaran kelas.
   - Struktur objek pengguna Auth (`authData.user.id`) divalidasi minimal bertipe string non-kosong sebelum melanjutkan ke langkah enrollment.

6. **Keamanan Lookup Enrollment (`enrollments`):**
   - Beralih dari `.single()` ke `.maybeSingle()`.
   - Memeriksa `enrollLookupError` terlebih dahulu. Jika pembacaan gagal, baris dinyatakan gagal **TANPA** menyisipkan baris enrollment baru atau mempromosikan peran.
   - Ketiadaan riil pendaftaran (`data === null && error === null`) melanjutkan ke penyisipan enrollment (`status = 'aktif'`, `tier`, `enrollment_source = 'bulk_import'`).
   - Pendaftaran yang sudah ada pada batch yang sama tetap melempar pesan `"Siswa sudah terdaftar di batch ini."` tanpa menduplikasi data. Pendaftaran pada batch lain tidak memblokir pendaftaran pada batch target.
   - Respon enrollment yang cacat ditolak fail-closed.

7. **Preservasi Proteksi Peran Staf & Kontrak Pembaruan Status Job Akhir:**
   - Klausa kondisional `.is('role', null)` pada pembaruan peran pengguna ke `'siswa'` tetap dipertahankan penuh, mencegah akun staf (`admin` / `mentor`) tertimpa perannya.
   - Payload status akhir (`completed`, `failed`, `partial_success`) dan ringkasan pesan dihitung dari `successCount`, `failureCount`, serta `existingUserCount` yang diamati action. Ini bukan verifikasi bahwa status job sudah tersimpan, atau semua write memengaruhi jumlah baris yang diharapkan.
   - Eksekusi pembaruan status job akhir mempertahankan kontrak baseline: error balikan SDK diabaikan, namun error lemparan (*thrown transport/socket exception*) meneruskan penolakan (*rejects promise*) ke pemanggil.

---

## 3. Risiko Residual yang Diketahui (*Known Residual Risks*)

Implementasi P13-C2a secara sadar **TIDAK** menyelesaikan seluruh masalah arsitektural provisi. Batasan dan risiko berikut tetap ada dan dicatat secara eksplisit:

1. **Akun Auth Yatim (*Residual Orphan Auth Account*):**
   Operasi lintas Auth GoTrue dan PostgREST tidak berada dalam transaksi database atomik. Jika GoTrue mengembalikan sukses terkonfirmasi (*acknowledged success*) tetapi langkah berikutnya (lookup enrollment atau insert enrollment) gagal, akun Auth telah tercipta di GoTrue. Namun jika terjadi putus koneksi (*network timeout/transport drop*), status akhir di server Auth adalah **UNKNOWN** (belum tentu tersimpan). Sistem tidak melakukan *auto-delete* atau kompensasi liar akun Auth untuk menghindari risiko penghapusan identitas sah (prinsip Invariant 6).
2. **Coba-Ulang Impor Terblokir (*Enrollment Retry Blocked*):**
   Jika penyisipan baris enrollment berhasil tetapi langkah promosi peran pengguna gagal, enrollment berstatus aktif sudah tersimpan di basis data. Saat administrator mengimpor ulang berkas CSV yang sama, pemeriksaan enrollment mendeteksi keberadaan baris tersebut dan melempar `"Siswa sudah terdaftar di batch ini."`. Rekonsiliasi idempoten penuh lintas kegagalan parsial berada di luar cakupan P13-C2a.
3. **Pengabaian Error Balikan Status Job Akhir (*Final Job Update SDK Error Ignored*):**
   Pembaruan status akhir pada tabel `bulk_import_jobs` tidak memeriksa nilai return `{ error }` dari SDK bawaan (perilaku baseline repositori yang dipertahankan utuh pada C2a; dialokasikan untuk evaluasi C2b).
4. **Kredensial Kata Sandi Awal Bawaan (*Hardcoded Default Credential*):**
   Pembuatan akun siswa baru masih menggunakan kata sandi awal bawaan hardcoded yang belum diperbaiki. Hardening tata kelola kredensial awal memerlukan perancangan terpisah (aktivasi mandiri / tautan reset kata sandi).
5. **Ketiadaan Mutasi Video Access Baseline (*Baseline Video Access Behavior*):**
   Fungsi `processBulkImport` baseline tidak menyertakan mutasi tabel `video_access`. Perilaku ini dipertahankan utuh (bukan pengabaian hak akses materi secara universal, melainkan karena hak akses video dapat diperoleh melalui kapabilitas kanonikal enrollment pada level resolver/kebijakan hak akses).
6. **Batas Transaksi Multi-API Non-Atomik (*Non-Atomic Application Boundary*):**
   Panggilan SDK PostgREST dan Auth GoTrue adalah request HTTP REST terpisah. Tidak ada koordinasi transaksi global dua fase (2PC) antar API.
7. **Ketidakpastian Transport & Status Basis Data Live (*Unknown Outcome & Live DB Unknown*):**
   Jika terjadi timeout TCP saat pemanggilan API, status akhir di server remote berstatus **UNKNOWN**. Bahkan job awal dapat sudah tersimpan meskipun receipt hilang/tidak valid; action menghentikan provisioning lanjutan, bukan membuktikan job tidak ada. Pengujian offline memakai mock in-memory; kondisi PostgreSQL staging/produksi tidak diketahui.
8. **Write Receipt dan Batas Validasi:**
   Verifikasi penuh receipt/affected rows untuk insert enrollment, promosi role, pembacaan profil lanjutan, dan finalisasi job belum selesai. Beberapa tahap lama masih menerima bentuk SDK tertentu tanpa pemeriksaan strict `error === null`/jumlah baris. Validasi ID hanya tipe/nonblank, bukan UUID kanonikal/alias; email nonblank bukan bukti kepemilikan. Tidak ada auto-rebind/reactivate enrollment, reset password, atau penghapusan Auth. Tier/role dan consent yang independen tetap harus direview di scope masing-masing.

---

## 4. Perintah Verifikasi & Hasil Pengujian Aktual

Seluruh pengujian dijalankan pada lingkungan Node.js lokal dan diverifikasi bebas dari kegagalan.

### A. Pengujian Probe Review 1 Independen
**Perintah:**
```bash
node /tmp/e17-p13c2a-review1-probes.cjs
```
**Hasil:**
- **Status:** **4 PASS, 0 FAIL**, dijalankan ulang independen oleh OpenAI pada revisi dan final (~253ms final). Probe mereproduksi empat cacat review; bukan empat bukti PostgreSQL tambahan.
- Probe 1 (User absence requires explicit error:null acknowledgement): PASS
- Probe 2 (Enrollment absence requires explicit error:null acknowledgement): PASS
- Probe 3 (Preserves baseline final-job thrown-error contract): PASS
- Probe 4 (Mocked maybeSingle rejects multiple matching rows with PGRST116): PASS

### B. Pengujian Baru P13-C2a
**Perintah:**
```bash
node --test tests/bulk-import-read-safety.test.cjs
```
**Hasil:**
- **Runner Entries final:** 59 entri = 8 suite induk + 50 child leaf + 1 flat test.
- **Status:** **59 PASS, 0 FAIL, 0 CANCELLED, 0 SKIPPED**; diverifikasi lagi dalam rangkaian gabungan independen. Submission coder sebelumnya 57 entri, lalu OpenAI menambahkan dua tes kecil tanpa mengubah aplikasi.

*Rincian 8 Suite Uji:*
1. SUITE 1: Caller Authorization & Input Validation Before Elevation or Job Creation (7 leaf tests) — PASS
2. SUITE 2: Batch Preflight Read Safety & Job Creation Fail-Closed Gate (11 leaf tests) — PASS
3. SUITE 3: User Lookup Read Safety & Error Dominance Matrix (6 leaf tests) — PASS
4. SUITE 4: Auth Creation Validation & Receipt Verification (4 leaf tests) — PASS
5. SUITE 5: Enrollment Lookup Read Safety & Error Dominance Matrix (8 leaf tests) — PASS
6. SUITE 6: Row-Level Field Validation & Safe Exception Containment (3 leaf tests) — PASS
7. SUITE 7: Mixed Batch Scenarios, Partial Success Isolation & Final Job State (6 leaf tests) — PASS
8. SUITE 8: Harness Security & Cardinality Enforcement (5 leaf tests) — PASS
9. Tambahan flat test: enrollment user lain pada batch yang sama tidak memblokir/berubah saat user target diimpor — PASS.

Koreksi harness akhir: allowlist path cocok persis, bukan prefix sibling/semua node_modules; mutasi yang tidak direncanakan ditolak; blank-ID tetap diuji; seed batch referensi tersedia; tes kardinalitas memakai kueri helper tanpa filter pada beberapa email unik, bukan seed yang melanggar UNIQUE(email). Ini mock kontrak, bukan simulator constraint/RLS/transaction PostgreSQL.

### C. Pengujian Regresi Lengkap (6 Berkas Pengujian Keamanan)
**Perintah:**
```bash
node --test tests/bulk-import-read-safety.test.cjs tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/order-revocation-provenance.test.cjs tests/mentor-assignment-read-safety.test.cjs
```
**Hasil:**
- **Runner Entries final:** 343 total entri (284 baseline + 59 baru).
- **Status independen:** **343 PASS, 0 FAIL, 0 CANCELLED, 0 SKIPPED** (~11,12s).
- Node runner `# tests 343 # pass 343` mencakup induk dan leaf/flat. `1..86` berarti 86 top-level entries, bukan 86 suite induk. Empat probe dilaporkan terpisah, tidak dijumlahkan sebagai cakupan independen yang seluruhnya baru.

### D. Pemeriksaan Kompilasi TypeScript
**Perintah:**
```bash
./node_modules/.bin/tsc --noEmit --diagnostics
```
**Hasil:**
- **Diagnostics:** Files: 1776, Lines: 355448, Identifiers: 381515, Types: 2565
- **Errors:** **0 errors / exit 0**. OpenAI mengulang typecheck pada sumber aplikasi final yang sama: 1776 files, 355448 lines, ~128,32s. Edit setelahnya hanya tes/dokumentasi. Mode incremental dapat menulis cache `.tsbuildinfo` walaupun noEmit. Lint/build tidak dijalankan pada scope ini.

---

## 5. Ringkasan Integritas Berkas & SHA-256

| Berkas | Status Modifikasi | SHA-256 Hash |
|---|---|---|
| `src/app/(lms)/(dashboard)/admin/students/import/actions.ts` | Dimodifikasi (Hanya `processBulkImport`, CRLF terjaga) | `99cff36657172240d544587ab40f448ab88f0d1c7ab0f7ef93cc63ebd77453e8` |
| `tests/bulk-import-read-safety.test.cjs` | Dibuat baru (8 induk + 51 leaf/flat, total 59 entri) | `141c9b3c741441eb0f5f29f9b2ebc6772381250088e8c86dfeab4fac32f232de` |
| `docs/audit/BULK_IMPORT_READ_SAFETY.md` | Dibuat baru (Dokumen ini) | Tercatat dalam riwayat audit |
| `tests/admin-provisioning-security.test.cjs` | **Tidak Dimodifikasi (Utuh 100%)** | `7b9c4bb2caac2d143ce20ad7050f588290def5dc1d439a2f901314548a6f74d6` |
| Hash Sebelum Impor (`import/actions.ts` before) | Snapshot Before | `0a812636d0d5922158ab63d92b02805f2c8f14fc591b71bcf68506149e7e9959` |

Snapshot terpilih `/tmp/e17-p13c2a-before.9af2y687/manifest.json` masih tersedia saat review: 347 berkas (folder data dikecualikan), 344 identik + 1 action impor + 2 dokumen koordinator berubah, 0 hilang; 2 berkas baru sesuai allowlist. Import tetap 400 CRLF/0 bareLF; prefix imports/type dan suffix getActiveBatches serta blok final-job byte-identical terhadap snapshot. Ini bukan attestation seluruh tree/config/binary/cache/env.

P13-C2a diterima terbatas; Item13 keseluruhan tetap terbuka. Tidak ada eksekusi SQL/parser/engine, DB/Auth API, server/browser, network/email, install/config/env/commit/deploy. Draf000004–000012 dan fixture SQL JANGAN dijalankan tanpa izin terpisah. Pengujian menjalankan action TS aktual dengan dependencies mock, bukan layanan live atau pembacaan file log nyata.
