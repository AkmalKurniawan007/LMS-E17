# Laporan Audit & Pengerasan Otorisasi Pembacaan Backend Produksi (P1) - Revisi 2

**Status setelah review OpenAI**: DITERIMA HANYA UNTUK SOURCE HARDENING DAN UJI OFFLINE / NOT DEPLOYED / NO PROD VALIDATION. Bukan persetujuan rollout produksi, validasi database, atau pernyataan seluruh backend selesai.  
**Ruang Lingkup Perubahan Kode**: Penambalan kode sumber backend (Source-Only Patch) untuk pembacaan audit log (`src/utils/logger-actions.ts`) dan pembacaan riwayat pengerjaan kuis mentor (`src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts`), didukung modul pembantu otorisasi server-only (`src/lib/sensitive-read-auth.server.ts`), rangkaian pengujian offline terisolasi VM (`tests/sensitive-read-auth.test.cjs`), dan dokumen audit ini.

---

## 1. Ringkasan Eksekutif & Pemodelan Permukaan Serangan (Source-Level)

Pemeriksaan kode sumber backend mengidentifikasi celah keamanan logika pada dua titik masuk pembacaan data sensitif:

1. **Pembacaan Berkas Log Audit Tanpa Autentikasi (`getAuditLogs`)**:
   - Sumber sebelum P1 mengekspor `getAuditLogs()` yang langsung menyentuh sistem berkas (`fs.existsSync`, `fs.readFileSync`) tanpa evaluasi sesi maupun peran pengguna.
   - Jika action tersedia dalam deployment dan proses dapat membaca berkasnya, sumber lama tidak membatasi pemanggil berdasarkan sesi/peran. Tidak dilakukan permintaan HTTP anonim, pembacaan berkas audit nyata, atau pembuktian eksfiltrasi produksi.

2. **Pengambilan Riwayat Kuis Tanpa Validasi Hak Batch (`fetchQuizAttemptsByQuizIds`)**:
   - `src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts` sebelumnya menginstansiasi klien Supabase mentah dengan kunci `SUPABASE_SERVICE_ROLE_KEY` (atau fallback ke `NEXT_PUBLIC_SUPABASE_ANON_KEY`) dan menjalankan kueri ke `quiz_attempts` berdasarkan array `quizIds` masukan klien tanpa validasi identitas pemanggil atau keterikatan batch mentor.
   - *Catatan Bukti*: Komentar pengembang pada kode sumber asli (`"Use service role key to bypass RLS since mentors don't have RLS policy for quiz_attempts"`) mencatat motif pengembang asli menggunakan elevated client, namun kondisi RLS, permissions/grants, serta status migrasi aktual pada basis data produksi saat ini berstatus **TIDAK DIKETAHUI (UNKNOWN)** karena tidak ada akses koneksi basis data langsung yang dilakukan dalam penugasan ini.

3. **Batasan Kontrol Regresi Alias & Metadata**:
   - Pengerasan memeriksa peran kanonikal (`'admin'` dan `'mentor'`) serta menolak alias peran (`'superadmin'`, `'super_admin'`, `'ADMIN'`) atau manipulasi `user_metadata`. Pengendalian ini diterapkan sebagai pertahanan berlapis (defense-in-depth); tidak diklaim bahwa eksploitasi alias atau metadata sebelumnya telah terjadi di lingkungan produksi.

---

## 2. Arsitektur Solusi & Perbaikan Revisi 2

### 2.1 Modul Pembantu Otorisasi: `src/lib/sensitive-read-auth.server.ts` (Frozen)
- Menggunakan direktif `import 'server-only'`.
- Otentikasi sesi segar melalui `sessionClient.auth.getUser()`, menolak jika `error !== null` atau user tidak ada (fail-closed).
- Validasi format UUID kanonikal 36-karakter untuk ID pengguna.
- Kueri otoritatif ke tabel `public.users` dengan session client, memeriksa `error === null` (menolak amplop error+data terkontaminasi), memastikan `userData.id === userId`, dan peran bernilai tepat `'admin'` atau `'mentor'`.

### 2.2 Pembaca Log Audit: `src/utils/logger-actions.ts` (Frozen)
- Memanggil `verifyAdminSensitiveRead()` sebelum menyentuh sistem berkas.
- Pemanggil anonim, mentor, siswa, peran NULL, alias peran, atau kegagalan kueri database menghasilkan array kosong `[]` dengan **0 sentuhan sistem berkas** (`fs.existsSync` dan `fs.readFileSync` tidak dipanggil).
- *Pengungkapan Penulis*: Fungsi `logAction` tidak diubah sama sekali; isu durabilitas berkas lokal dan pemalsuan field klien pada writer diungkapkan berada di luar lingkup penambalan pembaca P1 ini.

### 2.3 Pengerasan Pembaca Kuis: `src/app/(lms)/(dashboard)/mentor/quizzes/actions.ts` (Revisi 2)

#### A. Tanda Terima Penugasan Batch Mentor yang Ketat (Strict Assignment Receipt)
Pada versi awal (sebelum Revisi 2), loop penugasan batch mentor hanya mengumpulkan batch ke dalam `Set` tanpa memeriksa kardinalitas dan menerima baris duplikat/ekstra/malformed. Hal ini menyebabkan 6 probe negatif independen pada `/tmp/e17-prod-read-auth-review1-boundary.cjs` gagal.

Pada Revisi 2, validasi tanda terima batch mentor diperketat:
1. **Kardinalitas Tepat**: Jumlah baris `mentorBatchesData` harus persis sama dengan jumlah batch target (`mentorBatchesData.length === targetBatchIds.length`). Jika mentor tidak memiliki penugasan (0 baris), pemanggilan langsung ditolak dengan pesan error aman sebelum elevated client dibuat.
2. **Integritas Baris Penugasan**: Setiap baris harus berupa objek valid, `mb.mentor_id === authResult.userId`, dan `mb.batch_id` harus berupa string UUID yang sah (`isStrictUuid`).
3. **Cakupan & Anti-Duplikasi**: Setiap `batch_id` harus berada dalam himpunan batch target yang diminta dan tidak boleh ada duplikasi penugasan dalam respons database.
4. **All-or-Nothing Scope**: Jika ada kuis yang berada di luar batch yang ditugaskan kepada mentor, atau terdapat baris penugasan yang malformed/null/ekstra, seluruh pemanggilan langsung digagalkan (fail-closed) tanpa menginisialisasi elevated client.

#### B. Pengawasan Sistem oleh Admin
Pengguna dengan peran kanonikal `'admin'` memiliki wewenang pengawasan sistem:
- Memverifikasi keberadaan kuis di tabel `quizzes` dan memastikan `session_id` berupa format UUID non-NULL.
- Admin melewati rantai validasi penugasan `batch_mentors`. Dokumen ini secara eksplisit **tidak mengklaim** bahwa admin memvalidasi rantai penugasan batch, melainkan melewati penugasan batch sesuai kebijakan hak akses admin platform.

#### C. Validasi DTO Ketat Tanpa Koersi / Fabrikasi Nilai
Pada versi awal (sebelum Revisi 2), konversi DTO menggunakan pemaksaan tipe seperti `String(item.id)`, `Number(item.score) || 0`, `Boolean(item.is_passed)`, dan `String(item.created_at)` yang menutupi data korup/malformed.

Pada Revisi 2, setiap bidang hasil kueri `quiz_attempts` divalidasi secara eksplisit tanpa koersi:
- **`id`**: Harus berupa string UUID yang sah (`isStrictUuid(item.id)`). Nilai `undefined`, `null`, atau string non-UUID menolak seluruh pemanggilan.
- **`quiz_id`**: Harus berupa string dan termasuk dalam subset kuis yang diotorisasi.
- **`score`**: Harus berupa tipe `number` berhingga (`typeof item.score === 'number' && Number.isFinite(item.score) && !Number.isNaN(item.score)`). Nilai string numerik, `null`, `undefined`, `NaN`, atau `Infinity` menolak seluruh pemanggilan. Skema historis menyimpan `score` sebagai NUMERIC sehingga tidak dibatasi rentang 0..100.
- **`is_passed`**: Harus berupa tipe `boolean` murni (`typeof item.is_passed === 'boolean'`). String `'false'`, angka `1`, `null`, atau `undefined` menolak seluruh pemanggilan.
- **`created_at`**: Harus berupa string timestamp valid yang dapat diparsing (`Date.parse` berhingga). Skema historis tabel basis data memperbolehkan `created_at` bernilai nullable, namun kontrak antarmuka pengguna (UI) LMS memerlukan tanggal valid untuk rendering `formatDistanceToNow`. Jika ditemukan baris dengan `created_at` bernilai `null`, kosong, atau tidak valid, pemanggilan mengembalikan error aman tanpa melakukan fabrikasi tanggal (seperti epoch atau waktu saat ini) dan tanpa backfill basis data.
- **`users`**: Harus bernilai tepat `null` (kasus riwayat pengerjaan yang tidak memiliki profil terkait atau akun terhapus) atau objek non-array dengan properti `full_name` bertipe `string`. Bentuk data lain (array, primitif string/number, objek tanpa full_name, full_name bernilai null) menolak seluruh pemanggilan.
- **Field Sensitif**: Proyeksi mengabaikan dan membuang bidang yang tidak dibutuhkan (`answers`, `secret_token`, `user_email`).
- **Penolakan Menyeluruh (No Partial Results)**: Jika satu baris dalam kumpulan hasil pengerjaan kuis gagal divalidasi, seluruh pemanggilan digagalkan dan mengembalikan `{ data: null, error: ... }`.

---

## 3. Hasil Pengujian Independen & Regresi

### 3.1 Kegagalan Awal & Keberhasilan Pasca-Revisi 2
- **Sebelum Revisi 2**: Pengujian independen `/tmp/e17-prod-read-auth-review1-boundary.cjs` menghasilkan **2 PASS dan 28 FAIL** karena tanda terima penugasan batch mengabaikan baris ekstra/duplikat serta DTO melakukan pemaksaan tipe (coercion) alih-alih validasi ketat.
- **Pasca-Revisi 2**: Seluruh **30 pengujian pada boundary.cjs LULUS (PASS 30/30)**.

### 3.2 Matriks Pengujian Terfokus (`tests/sensitive-read-auth.test.cjs`)
Harness pengujian diperkeras menggunakan loader Node.js VM terisolasi tanpa fallback ke sistem berkas nyata, menolak operasi tulis (`writeFileSync`, `mkdirSync`), membatasi tabel kueri per-klien, dan merekam jejak operasi:
- **SUITE 1: Kontrak Modul Sensitive Read Auth (15 subtes - PASS)**: Memverifikasi peran kanonikal admin/mentor, penolakan siswa, peran NULL, alias peran (`superadmin`, `super_admin`, `ADMIN`, `mentor_lead`), pemalsuan `user_metadata`, kontaminasi error+data, UUID malformed, ketidakcocokan ID akun, dan eksepsi runtime.
- **SUITE 2: Pembaca Log Audit `getAuditLogs` (10 subtes - PASS)**: Memverifikasi admin membaca data mock, berkas hilang menghasilkan `[]`, pemanggil anonim/mentor/siswa/NULL/alias menegaskan **0 sentuhan berkas**, serta urutan auth mendahului pembacaan berkas.
- **SUITE 3: Server Action Riwayat Kuis `fetchQuizAttemptsByQuizIds` (45 subtes - PASS)**: Memverifikasi pembacaan mentor yang ditugaskan, pembacaan multi-batch, pembacaan admin tanpa penugasan batch, matriks 6 variasi tanda terima batch tidak valid, matriks 21 variasi baris attempt tidak valid, penolakan baris kedua yang terkontaminasi, penolakan permintaan kuis campuran (mixed own+foreign), orphan session, null session/batch, kuis asing dari klien istimewa, sanitasi error SQL, validasi batas array (max 200), penolakan UUID malformed, normalisasi/deduplikasi masukan, pembuktian array kosong `[]` tetap memeriksa autentikasi, serta pembuangan field tersembunyi.
- **SUITE 4: Uji Sensitivitas Mutasi pada Titik Masuk Publik (2 subtes - PASS)**:
  - *Mutant 1*: Mutasi pada helper untuk memperbolehkan peran mentor membaca log audit diuji langsung melalui fungsi publik `getAuditLogs()`. Assert menegaskan jumlah jangkar (anchor) persis 1, teks termutasi berbeda dari asli, kode termutasi meloloskan mentor, sedangkan kode produksi asli secara ketat menolak mentor dengan hasil `[]` dan 0 sentuhan berkas.
  - *Mutant 2*: Mutasi pada `actions.ts` untuk melompati validasi penugasan batch mentor diuji langsung melalui fungsi publik `fetchQuizAttemptsByQuizIds()`. Assert menegaskan kode termutasi mengembalikan kuis asing, sedangkan kode produksi asli menolak pemanggilan secara penuh.

### 3.3 Ringkasan Eksekusi Pengujian & Lokasi Log
1. **Pengujian Terfokus Revisi 2**:
   - Perintah: `node --test tests/sensitive-read-auth.test.cjs`
   - Hasil: **76 tests pass**, 0 fail.
   - Log: `/tmp/e17-prod-read-auth-coder-revision2-focused.log`
2. **Pengujian Regresi Keamanan Sebelumnya**:
   - Perintah: `node --test tests/marketing-security.test.cjs tests/mentor-assignment-read-safety.test.cjs`
   - Hasil: **140 tests pass**, 0 fail. (Catatan: 140 pengujian ini memvalidasi mock perilaku offline, bukan bukti operasional menyeluruh pada runtime produksi).
   - Log: `/tmp/e17-prod-read-auth-coder-revision2-regression.log`
3. **Pengujian Independen Probes Koordinator (26 probes)**:
   - Perintah: `node --test /tmp/e17-prod-read-auth-independent.cjs`
   - Hasil: **26 tests pass**, 0 fail.
   - Log: `/tmp/e17-prod-read-auth-coder-revision2-independent.log`
4. **Pengujian Batas & Tanda Terima Koordinator (30 probes)**:
   - Perintah: `node --test /tmp/e17-prod-read-auth-review1-boundary.cjs`
   - Hasil: **30 tests pass**, 0 fail.
   - Log: `/tmp/e17-prod-read-auth-coder-revision2-boundary.log`

---

## 4. Keterbatasan & Residu Keamanan (Residuals)

1. **Sifat Masalah Waktu Pemeriksaan ke Waktu Penggunaan (TOCTOU)**:
   - Pengecekan relasi batch (`quizzes` -> `sessions` -> `batch_mentors`) dilakukan secara terpisah sebelum memanggil kueri riwayat kuis pada elevated client.
   - Kondisi balapan (race condition) pada tingkat aplikasi ini tidak dapat dianggap sepele: data yang telah terlanjur dikembalikan kepada klien bersifat ireversibel. Frekuensi terjadinya kondisi balapan ini tidak dapat diperkirakan secara empiris tanpa telemetri produksi.
   - Penanganan definitif memerlukan rancangan isolasi transaksi basis data, RLS setingkat database, atau stored procedure (RPC) atomik yang direview secara terpisah. Fungsi RPC sendiri tidak secara otomatis definitif tanpa audit kebijakan akses dan concurrency model yang memadai.
2. **Kompatibilitas Skema Historis `created_at` Nullable**:
   - Skema tabel `quiz_attempts` pada definisi basis data mengizinkan kolom `created_at` bernilai NULL. Karena UI platform membutuhkan nilai tanggal yang valid untuk penghitungan durasi relatif, aplikasi kini secara ketat menolak baris dengan `created_at` bernilai NULL/tidak valid. Tidak ada backfill data atau fabrikasi tanggal yang dilakukan pada level aplikasi.
3. **Durabilitas Sistem Berkas Log Audit**:
   - Berkas audit `src/data/audit_logs.json` tetap berada pada sistem berkas lokal. Penambalan P1 hanya mengamankan gerbang pembacaan (`getAuditLogs`), dan tidak mengubah mekanisme penulisan atau durabilitas penyimpanan berkas audit.
4. **Status Implementasi**:
   - Perubahan terbatas pada kode sumber lokal. Tidak ada deployment, migrasi skema database, atau eksekusi SQL langsung yang dijalankan ke database target produksi.
5. **Batas Permintaan dan Kompatibilitas UI**:
   - Maksimal 200 ID kuis per panggilan, dihitung sebelum deduplikasi. Input lebih besar menghasilkan error, bukan sebagian hasil. Halaman mentor saat ini belum ditambahkan pagination/chunking oleh P1; penggunaan dengan lebih dari 200 kuis perlu desain UI terpisah sebelum rollout.
   - Hasil attempt sendiri belum dipaginasi. Batas jumlah ID bukan jaminan pembatasan jumlah attempt, penggunaan memori, atau perlindungan DoS menyeluruh. Rate limiting dan pagination bukan hasil pekerjaan ini.
6. **Batas Bukti**:
   - Tidak menjalankan typecheck, lint, build, browser/E2E, pengujian request HTTP, atau pengujian concurrency/database. Pengujian memakai sumber TypeScript yang ditranspilasi dengan dependensi aplikasi dimock, bukan menjalankan server aplikasi atau membaca konfigurasi/kredensial nyata.

---

## 5. Review dan Verifikasi Independen OpenAI

Implementasi substantif dikerjakan coder `nine-router/pi` dalam dua revisi. OpenAI membaca seluruh sumber, tes, laporan dan diff, menolak revisi pertama karena receipt assignment dan konversi DTO, lalu memverifikasi revisi kedua. Koreksi langsung OpenAI dibatasi pada tiga komentar sumber, komentar cakupan tes, laporan ini dan dokumen koordinasi; tidak mengubah logika aplikasi atau assertion tes coder. OpenAI juga membuat probe independen di `/tmp`.

### Hasil final yang benar-benar dijalankan koordinator

| Perintah | Hasil | Log |
|---|---|---|
| `node --test tests/sensitive-read-auth.test.cjs` | 76 PASS; 4 parent + 72 child entries; 21.101 detik | `/tmp/e17-prod-read-auth-final-focused.log` |
| `node --test tests/marketing-security.test.cjs tests/mentor-assignment-read-safety.test.cjs` | 140 PASS; 12 parent + 128 child entries; 12.727 detik | `/tmp/e17-prod-read-auth-final-regression.log` |
| `node --test /tmp/e17-prod-read-auth-independent.cjs /tmp/e17-prod-read-auth-review1-boundary.cjs /tmp/e17-prod-read-auth-ordering.cjs /tmp/e17-prod-read-auth-envelope.cjs` | 101 PASS = 26 awal + 30 boundary + 5 urutan/filter/input + 40 envelope; 18.543 detik | `/tmp/e17-prod-read-auth-final-independent.log` |
| `PYTHONDONTWRITEBYTECODE=1 python3 /tmp/e17-prod-read-auth-scope-check.py` | 352 selected: 348 sama, 4 perubahan existing diizinkan, 0 hilang; 3 berkas baru diizinkan, 0 tak terduga; CRLF terjaga | `/tmp/e17-prod-read-auth-final-scope-rerun.log` |

Semua tiga kelompok tes final: 0 fail/cancel/skip/todo; Node melaporkan suites 0 karena pengelompokan memakai `test()`, bukan `describe()`. Jumlah ini entri offline dengan cakupan yang dapat tumpang tindih, bukan skenario database unik atau bukti produksi.

Dua kegagalan verifikasi koordinator diungkapkan, bukan disembunyikan: pemeriksaan tambahan urutan awal memiliki satu kegagalan `deepStrictEqual` akibat prototipe lintas-VM meskipun struktur sort identik. Probe diperbaiki hanya dengan normalisasi JSON atas nilai aktual; nilai sort yang diharapkan tidak dilonggarkan. Script sebelum perbaikan dan log gagal dipertahankan (`/tmp/e17-prod-read-auth-ordering-before-fix.cjs`, `/tmp/e17-prod-read-auth-review2-independent.log`). Scope check pertama yang berjalan paralel timeout 30 detik; pemeriksaan ulang terpisah berhasil, bukan dianggap lulus dari timeout.

Baseline preservasi baru: `/tmp/e17-prod-read-auth-before.fyxjxa9_/` (352 berkas publik terpilih, bukan attestation seluruh tree/env/data/cache). Arsip revisi pertama `/tmp/e17-prod-read-auth-review1-submission.gqh0mvwj/` tetap utuh. Helper otorisasi dan logger byte-equivalent terhadap revisi pertama; isi fungsi `logAction` juga dibandingkan melalui AST/getText terhadap baseline sebelum P1. Semua SQL draf, DB-A6/DB-A7, tes lama dan sumber lain yang termasuk manifest tetap terjaga. Berkas/data audit nyata, `.env`, kredensial, dan private export tidak dibaca.

Lokasi arsip final ditetapkan di `/tmp/e17-prod-read-auth-final.kAVLDY/` untuk sumber final, diff, manifest terpilih, serta script/log review tanpa data privat. Integritas arsip diperiksa terpisah sebelum laporan akhir. Berkas `/tmp` bersifat sementara dan dapat hilang; jangan menganggapnya penyimpanan bukti permanen.

**Keputusan:** dua pembaca diterima dalam batas perbaikan sumber dan regresi offline ini. TOCTOU, writer audit, grading kuis, otorisasi penilaian tugas, akses program, konsistensi pembayaran, kompatibilitas produksi dan keputusan deployment tetap pekerjaan terpisah.
