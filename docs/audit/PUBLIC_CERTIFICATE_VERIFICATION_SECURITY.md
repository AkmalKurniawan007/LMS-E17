# Fase 4C-4B — Verifikasi Sertifikat Publik Minimal (Public Certificate Verification Security & Minimal DTO)

## Status dan Atribusi

**Diterima OpenAI sebagai patch lokal terbatas Fase4C-4B setelah dua putaran revisi dan review/verifikasi independen final.** Implementasi serta seluruh koreksi source/tes oleh `coder-certificate-public-dto`, model `nine-router/pi`. OpenAI melakukan review, repro/mock, retest dan penutupan dokumentasi; **tidak mengedit kode aplikasi/helper/tes secara langsung**. Tidak ada subagen aktif. Penerimaan ini bukan bukti runtime PostgreSQL/RLS/REST/JWT/Next/browser, bukan izin rollout dan bukan klaim seluruh backend aman.

- **Lingkup Tugas:** Fase 4C-4B berfokus secara eksklusif pada pengamanan verifikasi sertifikat publik:
  - Halaman publik `/verify/[certId]` (Server Component asinkron request-time via `connection()`).
  - Form pencarian sertifikat marketing (`VerifikasiForm`) dengan validasi token murni dan encoding garis miring (`/`).
  - Data Access Layer (DAL) `server-only` internal (bukan `'use server'`) dengan exact lookup terisolasi.
  - Modul validasi token murni (`src/lib/public-certificate.ts`) dan formatter tanggal deterministik UTC.
  - Suite pengujian offline komprehensif (`tests/public-certificate-verification.test.cjs`).
  - Dokumen audit ini.
- **Bukan Lingkup:** Portofolio publik (`/portfolio/[username]`) **TIDAK** diimplementasikan pada tahap ini (portofolio mewajibkan bukti opt-in eksplisit pemilik dan penangguhan admin terpisah). Tidak ada DDL skema database baru (`000012`), dan tidak ada perubahan policy database RLS.
- **Status Migrasi Keamanan:** Sebelas migrasi keamanan di repository berstatus: migrasi `000001` hingga `000003` dilaporkan telah diterapkan oleh pengguna di staging pada fase 3; sedangkan migrasi `000004` hingga `000011` adalah **draf lokal yang belum dieksekusi** (*unexecuted local drafts*). Berkas typo zero-byte `20261019000003_signup_role_and_crm_s ecurity.sql` tetap utuh.
- **Batasan Operasi:** Sepenuhnya offline. Tidak ada koneksi database live, eksekusi SQL, parser/engine SQL, panggilan jaringan/API, pembacaan `.env` atau credential, penginstalan package, modifikasi config/dependency, maupun git commit/push/reset/clean/deploy.

---

## Ringkasan 6 Berkas yang Ditulis / Diubah

Sesuai aturan allowlist ketat brief, hanya **tepat ENAM berkas** (4 baru + 2 modifikasi berkas lama) yang disentuh:

1. `src/lib/public-certificate.ts` *(BARU)* — Tipe DTO publik minimal, normalizer token murni dengan penolakan kontrol ASCII sebelum trim, validasi kalender riil abad, parser timestamptz ISO ketat, dan formatter tanggal deterministik UTC.
2. `src/lib/public-certificate.server.ts` *(BARU)* — DAL `server-only` internal untuk exact lookup sertifikat publik dengan kontrak respons ketat (`error === null && Array.isArray(data)`), validasi independen setiap baris respon, dan penelusuran relasi bertahap.
3. `src/app/verify/[certId]/page.tsx` *(LAMA / DIMODIFIKASI)* — Server Component asinkron menggantikan Client Component lama, memanggil `await connection()` sebelum DAL, menghilangkan mock fallback, skor sintetis 100, raw browser joins, serta menerapkan redaksi status terikat (*bounded wording*).
4. `src/components/marketing/VerifikasiForm.tsx` *(LAMA / DIMODIFIKASI)* — Form Client Component aman yang memvalidasi token via pure helper, menolak navigasi pada input kontrol/ilegal dengan error aksesibel, dan meng-encode token bergaris miring (`/`) sebagai satu segmen URL tunggal.
5. `tests/public-certificate-verification.test.cjs` *(BARU)* — 136 tes baru /8describe suites, termasuk54tes matriks kegagalan6queryboundary, normalizer/DAL, Server Component page (await connection via deferred promise), dan Client Form.
6. `docs/audit/PUBLIC_CERTIFICATE_VERIFICATION_SECURITY.md` *(BARU)* — Dokumen audit ini.

---

## Prinsip Privasi dan Minimal DTO

Berdasarkan kesepakatan pengguna sebelumnya mengenai data publik minimal:

### 1. Tepat Enam Field Publik (PublicCertificateDTO)
DTO yang dikembalikan oleh DAL dan dirender oleh halaman publik dibatasi secara ketat hanya pada 6 field:
1. `recipientName` (`string`): Nama lengkap siswa dari tabel `users.full_name`.
2. `certificateNumber` (`string`): Nomor sertifikat yang tercatat pada `certificates.certificate_number`, bukan pembuktian provenance historis.
3. `programName` (`string`): Nama program pelatihan dari `programs.name`.
4. `batchName` (`string`): Nama batch mentoring dari `batches.name`.
5. `issuedAt` (`string | null`): Tanggal penerbitan sertifikat (ISO timestamp tervalidasi atau `null`).
6. `status` (`'valid' | 'revoked'`): Status sertifikat saat ini.

### 2. Field Terlarang yang Dihilangkan Sepenuhnya
- **Kontak & Data Pribadi:** Tidak ada email, nomor telepon, alamat/domisili, tanggal lahir, avatar, atau institusi.
- **Internal Identifiers:** Tidak ada UUID internal (`id`, `enrollment_id`, `user_id`, `batch_id`, `program_id`, `revoked_by`), maupun `verification_code` di dalam DTO publik. Kode verifikasi adalah input lookup/URL yang sudah diketahui peminta, bukan kredensial atau bukti hak LMS/portfolio.
- **Akademik & Nilai:** Tidak ada `final_score`, `grades`, `attendance_percentage`, maupun nilai sintetis default "100 / 100".
- **Alasan Pencabutan:** `revoked_reason` **TIDAK** disertakan dalam DTO dan **TIDAK** dirender di UI ketika sertifikat berstatus `revoked`.
- **Berkas / Storage:** Tidak ada URL file PDF (`pdf_url`), template sertifikat, maupun gambar manual.

### 3. Redaksi Status yang Terikat (Bounded Wording)
Status publik sertifikat adalah *rekaman data saat ini*, bukan bukti historis asal-usul otentikasi admin. Teks di halaman verifikasi diubah:
- **Valid:** Ditampilkan sebagai *"Status Tercatat: Valid"*, dengan penjelasan *"Sertifikat ini tercatat dengan status valid pada sistem data E17 Course."* (Menghapus klaim otoritatif berlebihan lama: `"Sertifikat Valid dan Sah"`, `"diterbitkan secara resmi"`, `"belum pernah dicabut"` semata-mata dari status valid saat ini).
- **Dicabut:** Ditampilkan sebagai *"Status Tercatat: Dicabut"*, dengan badge *"DICABUT"*, tanpa menampilkan alasan pencabutan internal.
- **Tidak Ditemukan / Tidak Tersedia:** Pesan generik tanpa mengulang (*echoing*) token input pengguna dan tanpa membocorkan error database.

---

## Arsitektur dan Rancangan Keamanan Teknis

### 1. Modul Validasi Murni (`src/lib/public-certificate.ts`)
- Bersifat murni (*pure*), client-safe, tanpa dependensi server atau database.
- **Penolakan Karakter Kontrol ASCII Dini:**
  - Memeriksa adanya karakter kontrol ASCII (`[\x00-\x1F\x7F]`) pada *raw string* **SEBELUM** pemotongan spasi (*trimming*). Token seperti `\nV-A8X9K2\t` atau `token\x00` langsung ditolak (`null`).
  - Memotong spasi biasa (*ordinary outer spaces* ASCII 0x20).
- **Allowlist Karakter Ketat:**
  - Hanya mengizinkan huruf (`A-Z`, `a-z`), angka (`0-9`), tanda hubung (`-`), garis bawah (`_`), dan garis miring (`/`).
  - Pola regex: `^[A-Za-z0-9\-_/]+$`
  - Panjang token: 1 hingga 200 karakter (`MAX_CERTIFICATE_TOKEN_LENGTH = 200`).
  - Menolak tanda kutip, koma, persen (`%`), backslash (`\`), path traversal (`..`), tanda tanya (`?`), hash (`#`), titik (`.`), spasi di dalam token, dan tipe non-string.
  - Mempertahankan huruf besar/kecil asli (*case-preserving*).
- **Validasi Kalender Riil & Abad (`isValidCalendarDate` & `parseAndValidateIssuedAt`):**
  - Menguji tanggal terhadap kalender riil, termasuk aturan tahun kabisat abad (tahun 2000 kabisat, tahun 2100 bukan kabisat), batas hari 30 vs 31 tiap bulan, dan 29 Februari non-kabisat (misal 2026-02-29 ditolak).
  - Mewajibkan *timezone-explicit* PostgREST timestamptz (akhiran `Z` atau offset numerik `[+-]HH:MM` dengan batas jam 00–14). Menolak tanggal tanpa timezone (*timezone-naive*) atau tanggal tanpa waktu (*date-only*).
  - Nilai `null` diizinkan sebagai tanggal sah yang belum tercatat; rekaman yang kehilangan properti `issued_at` atau bernilai `undefined` ditolak sebagai malformed.
- **Date Formatter Deterministik:** `formatCertificateDate(isoDate: string | null)` memvalidasi kalender secara ketat dan memformat ke bahasa Indonesia menggunakan zona waktu UTC (`timeZone: 'UTC'`) untuk mencegah pergeseran tanggal akibat perbedaan timezone server dan browser.

### 2. Server-Only Data Access Layer (`src/lib/public-certificate.server.ts`)
- Dilindungi direktif `import 'server-only'`. Merupakan *internal library*, bukan Server Action (`'use server'`).
- Menggunakan `createAdminClient` yang sudah ada secara sengaja untuk pembacaan exact lookup terisolasi publik, bukan fallback kegagalan sesi.
- **Penegakan Pembuatan Klien Admin Berdasarkan Format Token:**
  - Token dengan *format tidak valid* (kontrol karakter, injeksi, spasi, overlong, kosong) ditolak di awal dan **TIDAK** membuat klien admin atau menjalankan kueri.
  - Token dengan *format valid* yang tidak tercatat di database tetap menjalankan kueri menggunakan klien admin dan menghasilkan `not_found` secara bersih.
- **Kontrak Respons Kueri Ketat (`isCleanSuccessResponse`):**
  - Pada setiap dari 6 batas kueri (`certificates` x2, `enrollments`, `users`, `batches`, `programs`), respons wajib berupa objek dengan `error === null` dan `Array.isArray(data)`.
  - Respons dengan `error: undefined`, `error: false`, `error: ''`, atau ketiadaan penanda error diperlakukan sebagai respons malformed dan gagal tertutup ke `{ state: 'unavailable' }`.
- **Validasi Independen Setiap Baris Respons:**
  - Setiap baris respons sertifikat yang tidak kosong divalidasi strukturnya secara mandiri **sebelum** perbandingan kesetaraan atau penentuan seleksi:
    - Memeriksa keberadaan seluruh properti wajib (`id`, `enrollment_id`, `verification_code`, `certificate_number`, `issued_at`, `status`).
    - Memeriksa UUID ketat tanpa *trimming* (mencegah ID dengan spasi terselubung masuk ke relasi).
    - Memeriksa kecocokan filter namespace (`verification_code === token` untuk kueri kode; `certificate_number === token` untuk kueri nomor).
    - Memeriksa status strictly `'valid'` atau `'revoked'`.
    - Memvalidasi kalender riil `issued_at` secara independen.
  - Jika salah satu baris malformed (misal namespace nomor memiliki tanggal 29 Februari 2026 yang tidak valid), kueri langsung ditolak sebagai `unavailable` tanpa membandingkan kesetaraan tanggal atau memilih baris valid secara sepihak.
- **Penanganan Ambiguitas & Konflik Antar-Namespace:**
  - Jika ditemukan sertifikat di kedua namespace:
    - ID wajib identik (bukan dua sertifikat berbeda).
    - Seluruh atribut (`enrollment_id`, `verification_code`, `certificate_number`, `status`, dan timestamp UTC ter-normalisasi) wajib bersepakat identik. Timestamp dengan offset berbeda yang merepresentasikan momen waktu yang sama dinormalisasi ke UTC yang sama. Jika ada perbedaan atribut apa pun, ditolak sebagai `unavailable`.
- **Penelusuran Relasi Bertahap (*Sequential Bounded Traversal*):**
  - Hanya setelah tepat satu sertifikat koheren terpilih, relasi dibaca secara berurutan: `enrollments` -> `users` -> `batches` -> `programs`, masing-masing `.eq('id', validatedId).limit(2)`.
  - Memverifikasi ID baris relasi yang diterima sama persis dengan ID relasi yang dicari (bukan hanya mengandalkan filter driver).
  - Kegagalan di tahap mana pun (orphan record, data kosong, error query, duplikat) menghentikan kueri selanjutnya dan mengembalikan `{ state: 'unavailable' }`.
  - Siswa dengan status enrollment `nonaktif` atau tier `null` tetap dapat memverifikasi sertifikat tercatatnya (tidak ada inferensi gerbang LMS pada pencatatan sertifikat).

### 3. Server Component Halaman Publik (`src/app/verify/[certId]/page.tsx`)
- Server Component asinkron murni:
  ```tsx
  export default async function VerifyCertificatePage({ params }: { params: Promise<{ certId: string }> }) {
    const { certId } = await params
    await connection()
    const result = await getPublicCertificate(certId)
    // ...
  ```
- **Pemberitahuan Prerender (`await connection()`):** Memanggil `connection()` dari `'next/server'` sebelum DAL dipanggil, memastikan kueri dieksekusi saat *request-time*.
- **Pembersihan Kode Lama:**
  - Menghapus `"use client"`, `use(params)`, `useState`, `useEffect`.
  - Menghapus import browser Supabase SDK `createClient`.
  - Menghapus objek `MOCK_CERTIFICATES` sepenuhnya.
  - Menghapus tampilan `Nilai Akhir` dan skor `100 / 100`.
  - Menghapus rendering `revokedReason`.
- **Proteksi XSS:** Seluruh data DTO dirender sebagai teks React biasa, tanpa `dangerouslySetInnerHTML`.

### 4. Client Component Form Verifikasi (`src/components/marketing/VerifikasiForm.tsx`)
- Memvalidasi input pengguna menggunakan `normalizePublicCertificateToken` sebelum navigasi.
- Jika token tidak valid (kontrol karakter, injeksi, traversal, overlong, kosong):
  - Menampilkan pesan kesalahan aksesibel (`role="alert"`, `aria-invalid="true"`, `aria-describedby="cert-error"`).
  - **TIDAK** memanggil `router.push`.
- Saat pengguna mengetik di input, pesan kesalahan otomatis dibersihkan.
- Jika valid:
  - Memanggil `router.push('/verify/' + encodeURIComponent(token))`.
  - Penggunaan `encodeURIComponent` memastikan token dengan garis miring dikodekan menjadi satu segmen URL tunggal (`%2F`).
  - Atribut `maxLength={200}` dipasang pada input.

---

## Bukti Pengujian Offline

### 1. Suite Pengujian Baru (`tests/public-certificate-verification.test.cjs`)
Menjalankan 136 pengujian terisolasi yang dibagi ke dalam 8 describe suites:
```sh
node --test tests/public-certificate-verification.test.cjs
```
- **Hasil:** `tests 136, suites 8, pass 136, fail 0, cancelled 0, skipped 0, todo 0` (exit code 0).
- **Rincian Suite:**
  - `SUITE 1`: Pure Token Normalizer & Date Formatter Contract (12 tes) — allowlist, slash, case preservation, penolakan kontrol ASCII dini (`\n`, `\t`, `\r`, `\x00`), pemotongan spasi biasa (ASCII 0x20) saja, penolakan spasi Unicode (NBSP/em-space), bound length, injection payloads, deterministic UTC formatting, neutral fallbacks on naive/dateonly/rollover, kontrak validator skalar murni (`isStrictUuid` dan `isNonBlankBoundedScalar`).
  - `SUITE 2`: Server DAL Token Guard & Client Construction Boundaries (4 tes) — early denial input tidak valid tanpa inisialisasi admin client / kueri, token sintaksis valid yang tidak ada di DB tetap menjalankan kueri admin client, fail-closed throw/null client creation.
  - `SUITE 3`: Server DAL Exact Certificate Lookup & Query Projection Integrity (15 tes) — exact eq, explicit select projection, bounded limit(2), verification_code lookup, certificate_number with slash lookup, deduplikasi identik, clean not_found, ambiguitas namespace berbeda, konflik payload untuk SETIAP atribut, per-source duplicates (distinct IDs dan same-ID duplicate pada kedua namespace), query error/throw, filter defense, missing/false error marker.
  - `SUITE 4`: Certificate Row Invariants, Calendar & Timezone Boundaries (14 tes) — malformed ID/enrollment_id (termasuk spasi dan panjang non-36), missing required properties, penolakan verification_code dan certificate_number blank/kontrol (Review 2 Repro), unknown status fail-closed, null issued_at, timezone-naive/date-only rejection, calendar rollover / leap year checks (termasuk century leap 2000 vs 2100), batasan batas waktu UTC-14:00 hingga UTC+14:00 (menolak ±14:01..59 dan >14), offset normalization to UTC, second cert date independently malformed rejection before decision, revoked status tanpa reason leak.
  - `SUITE 5`: Sequential Relationship Traversal, Integrity & Privacy Guards (24 tes) — asersi proyeksi/parameter/limit(2) pada ke-4 relasi, enrollment ID mismatch via rawResult, duplicate enrollment rows, malformed user_id/batch_id, error/throw pada enrollment, missing user, user ID mismatch, duplicate user rows, blank user full_name, user error/throw, missing batch, batch ID mismatch, duplicate batch rows, blank batch name / malformed program_id, batch error/throw, missing program, program ID mismatch, duplicate program rows, blank program name, program error/throw, data minimization tepat 6 field tanpa private sentinels, inactive/NULL tier enrollment tetap menampilkan sertifikat, no mock fallback.
  - `SUITE 6`: Injection Matrix across All 6 Query Boundaries (54 tes) — matriks injeksi kompak menguji ke-6 batas kueri (`cert_code`, `cert_number`, `enrollments`, `users`, `batches`, `programs`) dengan anomali: error + valid data, thrown query, marker missing, marker undefined, marker false, marker empty string, non-array data string/null, duplicate valid rows, serta memverifikasi short-circuit (tidak ada kueri relasi lanjutan setelah penolakan).
  - `SUITE 7`: VerifyCertificatePage Server Component Rendering & Security Guarantees (6 tes) — pembuktian asinkron `await connection()` sebelum DAL via deferred promise, bounded wording valid ("Status Tercatat: Valid", no "resmi/sah"), revoked status tanpa reason/score, not_found/unavailable generic no token echo, recursive tree check memastikan ketiadaan `dangerouslySetInnerHTML` dan sentinels pada props.
  - `SUITE 8`: VerifikasiForm Client Component Interaction & Slash Encoding (7 tes) — maxLength 200, penolakan navigasi input blank/kontrol/injeksi dengan aria-invalid dan role="alert", pembersihan error saat onChange, navigasi token valid & real UUID, router.push encodeURIComponent untuk slash-delimited numbers.

### 2. Regresi Penuh Node.js (11 Berkas — 493 Tes, 23 Suites, 0 Fail, 0 Skip)
Menjalankan seluruh berkas suite Node.js (10 suite baseline lama + 1 suite baru):
```sh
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
  tests/chat-history-navigation.test.cjs | tee /tmp/e17-certificate-public-coder-node.log
```
- **Hasil:** `tests 493, suites 23, pass 493, fail 0, cancelled 0, skipped 0, todo 0` (exit code 0).
- Baseline lama 357 entri runner tetap 100% lulus; ditambah 136 pengujian baru menjadi tepat 493 entri lulus.
- Log tersimpan di: `/tmp/e17-certificate-public-coder-node.log`.

### 3. Regresi Struktural Python (9 Skrip — 99 Tes, 0 Fail)
Menjalankan 9 skrip verifikasi migrasi dan isolasi offline:
```sh
python3 tests/verify_chat_access_isolation.py
python3 tests/verify_chat_membership_mutation_migration.py
python3 tests/verify_enrollment_read_isolation.py
python3 tests/verify_batch_mentor_mutation_migration.py
python3 tests/verify_explicit_enrollment_tier_migration.py
python3 tests/verify_enrollment_mutation_migration.py
python3 tests/verify_checkout_write_migration.py
python3 tests/verify_signup_migration.py
python3 tests/verify_certificate_mutation_migration.py
```
- Disimpan di: `/tmp/e17-certificate-public-coder-python.log`.
- **Hasil:** `Ran 99 tests` (11 + 10 + 12 + 14 + 9 + 10 + 8 + 11 + 14), seluruh exit code 0.

### 4. Pemeriksaan Diagnostik Sintaksis TypeScript (0 Error)
Memeriksa transpilasi sintaksis 4 berkas aplikasi yang disentuh menggunakan `ts.transpileModule`:
- `src/lib/public-certificate.ts`: 0 diagnostics
- `src/lib/public-certificate.server.ts`: 0 diagnostics
- `src/app/verify/[certId]/page.tsx`: 0 diagnostics
- `src/components/marketing/VerifikasiForm.tsx`: 0 diagnostics
- **Total Diagnostic Errors:** 0 error sintaksis.

---

## Integritas Snapshot dan Manifest Berkas

Dibandingkan dengan snapshot referensi `/tmp/e17-certificate-public-before.p98yjbh7`:
- **Total Berkas dalam Manifest:** 297 berkas.
- **Berkas Identik:** 293 berkas.
- **Berkas Berubah:** Tepat 4 berkas:
  - 2 berkas aplikasi lama yang diizinkan dimodifikasi:
    - `src/app/verify/[certId]/page.tsx`
    - `src/components/marketing/VerifikasiForm.tsx`
  - 2 berkas dokumen milik koordinator (diperbarui koordinator untuk delegasi, hasil review, dan penutupan acceptance):
    - `docs/audit/PROGRES_KEAMANAN_MARKETING_CHECKPOINT.md`
    - `docs/audit/PROMPT_LANJUT_KEAMANAN_MARKETING.md`
- **Berkas Hilang:** 0 berkas.
- **Berkas Baru:** Tepat 4 berkas baru sesuai allowlist coder.
- **Pengecekan Whitespace:** `git diff --check` pada berkas aplikasi lama yang dimodifikasi dan pengecekan baris pada ke-4 berkas baru menghasilkan 0 baris trailing whitespace. Pengecekan ini terbatas pada berkas yang disentuh, **bukan** atestasi terhadap seluruh working tree, binary, file cache `.next`, data temporer, maupun konfigurasi root yang tidak termasuk dalam snapshot.

---

## Penerimaan dan Verifikasi Independen OpenAI

- **Baseline sesi baru:**10Nodeberkas357entri pass/15describe/0fail/skip dan9Python99pass, semuaexit0, sebelum implementasi. Logs `/tmp/e17-certificate-public-baseline-{node,python}.log`.
- **Review1 ditolak:** coder melaporkan412Node/99Python; koordinator hanya mengulang55Nodebaru/7suites saat review1 (pass), lalu reproactualTS/mock menemukan5false-success (kontroltepitoken, missingdate, naivedate, invaliddate namespacekedua via Date rollover, errormarkerhilang). Review2 coder422/99; koordinator hanya mengulang65Nodebaru/7suites (pass), memastikan5kasuslama tertutup, tetapi menemukan blankcode/number danoffset14:59 serta kekurangan cakupan boundary. Jangan menyebut412/422atau99 sebagai fullretest independen dua review tersebut.
- **Final independen:** perintah11Nodeberkas di atas diulang: **493entri runner pass,23describe suites,0fail/cancelled/skip**, exit0.493=357baseline+136baru; angka runner lama mencakup parent test, bukan493skenario independen.136baru mencakup54tesmatriks=6boundary×9anomaly; beberapa tes lain memakai loop berparameter, bukan bukti SQLsemantik.
- **Python:** sembilan skrip langsung sesuai daftar di atas diulang: **99pass** (11+10+12+14+9+10+8+11+14), setiapexit0. Tes leksikal/struktural saja, tidak ada SQLparser/engine/DB.
- **ActualTS repro:** kedua skrip `/tmp/e17-certificate-public-review1-repro.cjs` dan `-review2-repro.cjs` diulang: satu kontroltoken=>not_found/admin0/query0; tujuh rekaman/response malformed=>unavailable/query2/tanparelasi. Seluruh8false-success yang teramati tertutup; bukan bukti exhaustive/runtimelive.
- **Sintaks:** koordinator mengulang `ts.transpileModule` pada4TS/TSX aplikasi/helper:0error, bukan semantic typecheck/lint/build. JSX/hook/Next/SDK mocks membuktikan sourcecontracts/textchildren serta awaitedconnection, bukan ReactDOMescaping/Nextrequestdispatch/cache/encodedslash/proxy/browser atau PG/RLS/REST/JWT/concurrency.
- **Scope:**297selectedsource:293identik,4lamaubah(2app+2coordinatordocs),0missing,4baru.11migrasi keamanan/typo0byte dan seluruh source/tes/schemafixture lain dalammanifest tetap. Tidak ada000012 atauSQLbaru. Whitespacecheck6berkasbersih, bukan whole-tree attestation/config/binary/data/cacheclaim.
- **Log final:** `/tmp/e17-certificate-public-final-node.log`, `-final-python.log`, `-final-syntax.log`, `-final-scope.log`. Snapshot `/tmp/e17-certificate-public-before.p98yjbh7`. /tmp dapat hilang; lanjut dari repo/checkpoint/hash, jangan replay patch/migrasi. Hashaudit pada logscope sebelum penutupan berubah karena dokumentasi koordinator, bukan perubahan source.
- **SHA-256 source final:**
  - `src/lib/public-certificate.ts`: `37030d6b418929d9010d6953886e7224401a6c8938f3a54c2f0eeba355cc74ad`
  - `src/lib/public-certificate.server.ts`: `48e3c8ab2c038ceb7a9ae12889d0effb8f736e2ff79f9e0e80e9e4607f13972c`
  - `src/app/verify/[certId]/page.tsx`: `98f4f5725a98368f67baa01647230e240decf310474076bd22e6dbda2a39c992`
  - `src/components/marketing/VerifikasiForm.tsx`: `c7a234b991387e8519c9394545de9dadfe6de427fd1ffdf0bbeb1f0fd2789e4e`
  - `tests/public-certificate-verification.test.cjs`: `eccd79d8cc29aa1c30eb7e89b4a9a6fbdea3b713ef6a6d565df95e422b126de8`

## Batasan dan Risiko Residual (Residual Risks)

1. **Perilaku Runtime `%2F` pada Next.js / Reverse Proxy Belum Diverifikasi di Server Nyata:** Bukti pengujian offline memvalidasi bahwa form memanggil `encodeURIComponent` dan komponen menerima parameter. Namun, perilaku runtime server Next.js dan reverse proxy/WAF produksi (seperti NGINX `merge_slashes` atau Cloudflare URL normalization terhadap `%2F` dalam path segment) memerlukan verifikasi staging nyata.
2. **Ketiadaan Snapshot Transaksional Antara Pembacaan Terpisah:** Pembacaan relasi dilakukan berurutan (`certificates` -> `enrollments` -> `users` -> `batches` -> `programs`). Jika pencabutan atau pembaruan sertifikat terjadi bersamaan di tengah kueri berurutan, tidak ada database read lock / serializable snapshot yang membungkus keseluruhan pembacaan publik ini.
3. **Penyelidikan / Enumerasi Token (Rate Limiting Residual):** Token yang salah atau invalid ditolak secara fail-closed tanpa membocorkan error. Namun, proteksi brute-force / enumerasi token publik di level aplikasi belum dilengkapi rate limiter (seperti Redis atau WAF/Cloudflare rate limiting).
4. **Policy SELECT Database Mengacu Baseline Historis:** Database staging belum diinspeksi langsung pada tahap ini. Berdasarkan skema baseline historis dan draf lokal yang belum dieksekusi (`000004`–`000011`), policy SELECT database `certificates` di level PostgreSQL masih luas. Patch ini mengamankan pintu masuk publik aplikasi (DAL DTO server-side), bukan isolasi database RLS baru.
5. **Draf Migrasi `000004`–`000011` Belum Dijalankan:** Draf migrasi sebelumnya tetap berupa draf lokal dan **tidak boleh dijalankan** tanpa otorisasi terpisah.
6. **Batas jaminan:** DTO/server-only merupakan batas aplikasi ini saja; bukan isolasi raw database SELECT, audit jalur elevated lain, bukti asal admin/kelayakan/payload sertifikat historis, atau atomisitas/revocation snapshot. SDK/routecache di runtime belum diverifikasi; normalisasi timestamp memakai presisi milidetik JavaScript, bukan pembanding mikrodetik PostgreSQL. Storage/PDF/admin querycreated_at tetap di luar lingkup. Token lookup dimaksudkan publik untuk enam field yang disetujui, bukan grant baru untuk LMS/video/class/live/BNSP/portfolio.
7. **Portofolio Publik Tetap Terpisah:** Verifikasi sertifikat publik kepemilikan token ini tidak mengesahkan atau membuka akses portofolio publik (`/portfolio/[username]`), yang masih memerlukan alur persetujuan eksplisit pemilik dan penangguhan admin terpisah.
