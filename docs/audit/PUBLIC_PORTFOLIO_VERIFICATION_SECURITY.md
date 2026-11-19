# Fase 4C-4C2A — Pembaca Portofolio Publik Minimal & DTO Keamanan (Public Portfolio Minimal Reader & Security DTO)

## Status dan Atribusi

**DITERIMA KOORDINATOR sebagai PATCH LOKAL TERBATAS 4C-4C2A setelah review dan verifikasi independen final; belum siap rollout.** Implementasi aplikasi/helper/tes dan dua revisi oleh `coder-portfolio-public-dto` (`nine-router/pi`). OpenAI meninjau, mereproduksi, menguji ulang dan menutup dokumentasi. Koreksi langsung OpenAI hanya pada tes: satu kasus omission tagline/bio, penguatan deferred final-consent jalur negatif/error, dan asersi bahwa gerbang error awal telah tercapai; tidak mengedit aplikasi/helper/SQL langsung. Tidak ada subagen aktif. Fondasi 000012 tetap draf belum dieksekusi, bukan consent live atau bukti seluruh backend aman.

- **Riwayat Tinjauan Siklus:**
  - *Iterasi Awal (Review 1):* 134 pengujian baru awal lulus, namun ditolak karena adanya celah tipe data (`tagline: undefined` dan `bio: undefined` menghasilkan null, nomor sertifikat dengan spasi luar terpotong secara mutatif, status persetujuan never-consented dengan withdrawn_at valid diklasifikasikan malformed alih-alih private, dan komentar penanda sementara di `page.tsx`).
  - *Iterasi Kedua (Review 2):* Perbaikan kode sumber DAL dan validator berhasil menutup kelima kasus repro, 144 pengujian baru dan 14 pengujian Python lulus. Namun, tinjauan mutasi in-memory (`/tmp/e17-portfolio-public-review2-mutation.cjs`) menunjukkan regresi cakupan pengujian: mutasi `cert-status` (penghapusan guard `c.status !== 'valid'`) dan mutasi `cert-cap` (penghapusan guard `resCerts > 100`) tetap lulus tanpa mendeteksi mutasi kode.
  - *Iterasi Final (Review 3):* Seluruh kasus regresi pengujian dipulihkan dan diperluas menjadi **156 pengujian offline**. Pengujian mutasi in-memory pada kode sumber membuktikan kedua mutasi (`cert-status` dan `cert-cap`) kini **GAGAL SECARA PRESISI DENGAN EXIT CODE 1** pada pengujian yang ditargetkan (tes 4.15 untuk status sertifikat, dan tes 4.19/4.20 untuk batas keras 101 sertifikat).
- **Status Penerapan Basis Data:** Migrasi `000001` hingga `000003` dilaporkan telah diterapkan oleh pengguna di lingkungan staging pada fase sebelumnya. Migrasi `000004` hingga `000012` berstatus **DRAF LOKAL BELUM DIEKSEKUSI (UNEXECUTED LOCAL DRAFTS)**. Status ketiadaan tabel live bukan hasil inspeksi live runtime oleh coder; namun secara hipotesis, tanpa eksekusi migrasi 000012 pada database aktif, ketiadaan tabel `public.portfolio_publication_consents` akan gagal aman (*fail-closed*) ke `{ state: 'unavailable' }` atau `{ state: 'not_found' }` tanpa membocorkan data privat siswa.
- **Status Antarmuka Pemilik & Admin:** Pengaturan opt-in portofolio oleh pemilik di dashboard siswa (`/profile`) dan sakelar penangguhan moderasi portofolio di dashboard admin (`/admin/students`) **BELUM DIKERJAKAN** (dialokasikan untuk Fase 4C-4C2B dan 4C-4C3).
- **Batasan Operasi & Lingkungan:** Sepenuhnya offline dan lokal. Tidak ada koneksi database langsung, eksekusi query SQL runtime, engine/parser SQL pihak ketiga, panggilan jaringan/browser/email, pembacaan berkas rahasia `.env`, instalasi dependensi, perubahan konfigurasi runtime, maupun perintah git `commit`/`push`/`reset`/`deploy`.
- **Integritas Working Tree & Koreksi Uji Lama:** Snapshot pelindung (`/tmp/e17-portfolio-public-before.x6zocmig`) terjaga utuh. Allowlist diperluas secara resmi dari 5 berkas awal menjadi **TEPAT ENAM BERKAS** untuk mengakomodasi penulisan ulang terarah `test_13` pada `tests/verify_portfolio_publication_consent.py`. Koreksi uji lama didokumentasikan secara jujur: pada iterasi awal, komentar penanda sempat diletakkan di `page.tsx` demi memenuhi asersi inventori lama fase 4C-4C1; pada Review 1, asersi inventori historis yang usang tersebut diotorisasi koordinator untuk dihapus dari `page.tsx` dan digantikan dengan asersi invariansi struktural pemisahan domain SQL 000012 yang permanen di `tests/verify_portfolio_publication_consent.py`.

---

## Ringkasan Tepat 6 Berkas yang Dibuat / Diubah

1. `src/lib/public-portfolio.ts` *(BARU)* — Modul validasi murni (*pure client-safe*), definisi tipe DTO publik minimal, normalizer username huruf kecil `[a-z0-9-]` tanpa trim/case fold, validator skalar untuk nama, tagline, dan bio multiline (kontrak nullable eksak `null | string`, menolak undefined/tipe lain), evaluator konsistensi status persetujuan (mendukung valid withdrawal pada never-consented state per 000012 CHECK), validator presisi nomor sertifikat tanpa pemotongan spasi (`isExactPublicCertificateNumber`), dan pengurut deterministik sertifikat.
2. `src/lib/public-portfolio.server.ts` *(BARU)* — Data Access Layer (DAL) `server-only` internal (bukan `'use server'`) dengan kueri bertahap terisolasi, proteksi limit/cap 100 (100 berhasil, >100 gagal), filter relasi presisi, penolakan anomali respons ketat, dan gerbang evaluasi ulang akhir (*final recheck gate*).
3. `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx` *(LAMA / DIGANTI)* — Server Component asinkron menggantikan Client Component lama yang tidak aman. Menghilangkan pembaca langsung browser Supabase SDK, fallback `MOCK_PROFILES`, skor sintetis 100, pencapaian dummy, tombol salin URL window, serta membocorkan alasan penangguhan akun. Menggunakan `await connection()` sebelum memanggil DAL, menyelaraskan spasi atas `pt-28 pb-16 px-4` pada pembungkus luar di seluruh status, dan menghilangkan header topbar duplikat.
4. `tests/public-portfolio-verification.test.cjs` *(BARU)* — Suite pengujian offline komprehensif (**157 pengujian offline dalam 8 describe suites**, sesudah koreksi kecil tes oleh koordinator) mencakup penolakan karakter kontrol, pengujian seluruh gerbang privasi (termasuk moderasi non-boolean malformed), matriks injeksi kegagalan pada 9 batas kueri dengan data valid independen dan pembuktian *query short-circuit*, penundaan kueri (*delayed promise proof* dengan jalur positif/negatif/error), pembuktian eksekusi `connection()` sebelum DAL, pembuktian kegagalan mutasi in-memory (`cert-status` dan `cert-cap`), serta pemeriksaan bebas sentinel privat.
5. `tests/verify_portfolio_publication_consent.py` *(LAMA / DIUBAH SECARA TERARAH)* — Penulisan ulang terarah pada `test_13` (menggantikan inventori lama yang usang dengan `test_13_sql_domain_separation_and_non_interference`) untuk memastikan pemisahan domain mutasi RPC pemilik vs admin tanpa mengubah 13 pengujian lainnya.
6. `docs/audit/PUBLIC_PORTFOLIO_VERIFICATION_SECURITY.md` *(BARU)* — Dokumen audit komprehensif ini.

---

## Prinsip Privasi dan Kebijakan Minimal DTO

Berdasarkan kesepakatan rancangan privasi yang telah ditetapkan:

### 1. Data yang Diizinkan Dipublikasikan (HANYA 4 Bidang pada Profil, 5 Bidang pada Sertifikat)
DTO portofolio publik (`PublicPortfolioDTO`) dibatasi secara ketat hanya pada data yang disetujui:
1. `fullName` (`string`): Nama lengkap siswa dari `users.full_name` (maksimal 200 karakter, bersih dari karakter kontrol ASCII).
2. `tagline` (`string | null`): Tagline profesional siswa dari `users.tagline` (maksimal 300 karakter, nullable, string kosong dinormalisasi menjadi `null`, tipe non-string/undefined ditolak).
3. `bio` (`string | null`): Deskripsi biografi siswa dari `users.bio` (teks polos multiline maksimal 5000 karakter, mengizinkan tab `\t`, ganti baris `\n`, dan `\r`; karakter kontrol lain dan undefined ditolak).
4. `certificates` (`PublicPortfolioCertificateDTO[]`): Daftar sertifikat berstatus strictly `'valid'` milik pengguna.

Setiap elemen sertifikat (`PublicPortfolioCertificateDTO`) dibatasi secara ketat hanya pada 5 bidang:
1. `certificateNumber` (`string`): Nomor sertifikat yang tercatat pada `certificates.certificate_number` (identitas eksak tanpa trimming spasi luar).
2. `programName` (`string`): Nama program dari `programs.name`.
3. `batchName` (`string`): Nama batch mentoring dari `batches.name`.
4. `issuedAt` (`string | null`): Tanggal penerbitan sertifikat (timestamptz ISO UTC tervalidasi atau `null`).
5. `status` (`'valid'`): Status sertifikat yang tercatat pada sistem.

### 2. Data Terlarang yang Dieliminasi Sepenuhnya
- **Kontak & Data Pribadi Sensitif:** Tidak ada email (`email`), nomor telepon (`phone`), domisili (`domicile`), tanggal lahir (`birth_date`), institusi (`institution`), maupun foto/avatar (`avatar_url`).
- **Internal Identifiers:** Tidak ada UUID basis data (`users.id`, `enrollments.id`, `certificates.id`, `batches.id`, `programs.id`), maupun salinan `username` di dalam payload DTO.
- **Akademik & LMS Internasional:** Tidak ada nilai akhir (`final_score`, `final_grade`), predikat nilai (`grades`), persentase kehadiran (`attendance_percentage`), riwayat tugas, kuis, atau bukti kelulusan sintetis.
- **File & Media Internal:** Tidak ada tautan berkas PDF (`pdf_url`), gambar sertifikat manual (`manual_image_url`), template, atau alasan pencabutan (`revoked_reason`).
- **Klaim Palsu / Sintetis:** Tidak ada klaim sintetis seperti status `"Alumni"`, tahun bergabung sintetis (`joinYear`), ringkasan pencapaian buatan (*"Telah menyelesaikan N program..."*), maupun nilai default `"100/100"`.
- **Bukti Persetujuan & Moderasi:** Bukti tanggal persetujuan (`consented_at`), versi persetujuan (`consent_version`), dan flag moderasi admin (`portfolio_status`) tidak pernah dibocorkan ke publik.

### 3. Gerbang Persetujuan Pemilik (*Owner Opt-in*) & Moderasi Admin (*Admin Moderation*)
Akses publik ke portofolio siswa HANYA diizinkan jika memenuhi dua syarat mutlak secara bersamaan:
1. **Persetujuan Eksplisit Pemilik Akun:**
   - Rekaman persetujuan pada tabel `portfolio_publication_consents` harus ada.
   - Kolom `owner_opt_in` bernilai boolean `true`.
   - Kolom `consent_version` bernilai eksak `'portfolio-public-v1'`.
   - Kolom `withdrawn_at` bernilai `null`.
   - Kolom `consented_at` memiliki stempel waktu riil tervalidasi kalender dengan zona waktu eksplisit.
   - Sesuai batasan CHECK migrasi 000012, status belum pernah opt-in (`owner_opt_in = false` dengan `consented_at` dan `consent_version` NULL) mengizinkan `withdrawn_at` bernilai NULL atau stempel waktu penarikan yang sah; keduanya diklasifikasikan sebagai status privat (`not_found`).
2. **Izin Moderasi Admin:**
   - Kolom `users.portfolio_status` pada tabel `users` bernilai strictly boolean `true`.
   - Jika `portfolio_status` bernilai boolean `false` atau `NULL`, portofolio berstatus privat (`not_found`).
   - Jika `portfolio_status` bernilai `undefined`, string, number (misal 0/1), atau objek, kueri gagal tertutup ke `unavailable` (*malformed schema*).

### 4. Pencegahan Pengungkapan Keberadaan Pengguna (*Anti-Enumeration & Privacy Indistinguishability*)
- Seluruh kondisi non-publik (username tidak terdaftar, portofolio privat, pengguna belum opt-in, pengguna menarik persetujuan, atau portofolio ditangguhkan oleh admin) menghasilkan respon dan tampilan generik yang **IDENTIK**:
  `{ state: 'not_found' }`
- Antarmuka menampilkan *"Profil Tidak Ditemukan: Portofolio yang Anda cari tidak tersedia atau berstatus privat."*
- **TIDAK MENGULANG (*NO ECHOING*) INPUT USERNAME:** Mencegah injeksi konten dan penegasan keberadaan akun.
- **TIDAK MENAMPILKAN ALASAN PENANGGUHAN:** Menghilangkan badge atau teks penangguhan komunitas (*"Halaman ini dinonaktifkan oleh Administrator karena melanggar pedoman..."*) yang sebelumnya secara eksplisit mengonfirmasi bahwa pengguna tersebut nyata dan akunnya sedang diblokir.

---

## Arsitektur Teknis dan Desain Keamanan

### 1. Modul Validasi Murni (`src/lib/public-portfolio.ts`)
- Berjalan murni di sisi klien/server tanpa dependensi database.
- **`normalizePublicPortfolioUsername(raw: unknown)`:**
  - Menolak input non-string secara ketat.
  - Menolak karakter kontrol ASCII (`[\x00-\x1F\x7F]`) di mana pun dalam string mentah.
  - Menolak huruf kapital tanpa melakukan konversi *case-folding* (gagal aman terhadap non-canonical username).
  - Menolak spasi awal/akhir tanpa pemotongan *trimming*.
  - Menolak karakter simbol/tanda baca selain huruf kecil, angka, dan tanda hubung: `/^[a-z0-9-]+$/`.
  - Membatasi panjang string antara 1 hingga 80 karakter.
  - Memvalidasi username sebelum elevated admin client dibuat.
- **`validatePortfolioFullName(raw: unknown)`:**
  - String non-kosong maksimal 200 karakter, bersih dari karakter kontrol ASCII.
- **`validatePortfolioTagline(raw: unknown)`:**
  - Nullable: hanya `null` atau `string` yang sah. `undefined` dan tipe non-string ditolak (`valid: false`). String opsional kosong dinormalisasi menjadi `null`, batas maksimal 300 karakter, bersih dari karakter kontrol ASCII.
- **`validatePortfolioBio(raw: unknown)`:**
  - Nullable: hanya `null` atau `string` yang sah. `undefined` dan tipe non-string ditolak (`valid: false`). String opsional kosong dinormalisasi menjadi `null`, teks polos multiline maksimal 5000 karakter.
  - Hanya mengizinkan karakter kontrol ganti baris dan indentasi (`\t`, `\n`, `\r`); karakter kontrol ASCII lainnya (`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]`) langsung ditolak.
- **`isExactPublicCertificateNumber(val: unknown)`:**
  - Menjaga integritas identitas eksak nomor sertifikat: menolak nomor sertifikat yang memiliki spasi luar (`' ' + num + ' '`) atau mutasi normalisasi.
- **`validateConsentRow(rawRow: unknown, expectedUserId: string)`:**
  - Mengevaluasi struktur rekaman persetujuan dan menghasilkan status `'active'`, `'private'`, atau `'malformed'`.
  - Memverifikasi kesesuaian `user_id` dengan ID pengguna terverifikasi.
  - Menolak manipulasi SQL 3VL atau rekaman yang kehilangan bidang wajib.
- **`sortPortfolioCertificates(certs: PublicPortfolioCertificateDTO[])`:**
  - Pengurutan deterministik: tanggal terbit terbaru (`issuedAt` descending), rekaman tanpa tanggal (`null`) diletakkan di akhir, dan pemutus seri berdasarkan nomor sertifikat (`certificateNumber` ascending).

### 2. Data Access Layer Internal Server-Only (`src/lib/public-portfolio.server.ts`)
- Terlindungi oleh `import 'server-only'`. Tidak menggunakan direktif `'use server'` (bukan Server Action publik).
- Menggunakan `createAdminClient` secara sengaja untuk pembacaan exact lookup terisolasi publik, bukan fallback kegagalan otentikasi sesi.
- **Kontrak Respons Kueri Ketat (`isCleanSuccessResponse`):**
  - Pada seluruh titik kueri, respons wajib berupa objek dengan `error === null` dan `Array.isArray(data)`.
  - Respons dengan `error: undefined`, `error: false`, `error: ''`, data non-array, atau kombinasi error + data langsung digagalkan ke `{ state: 'unavailable' }`.
- **Urutan Pembacaan Multitahap Berbatas (Multi-Gate Traversal):**
  1. *Gerbang Awal Pengguna (Gate 1):* Membaca `users` berdasarkan `username` eksak dengan batas `limit(2)` dan proyeksi minimal `id, username, portfolio_status`. Jika kosong -> `not_found`. Jika duplikat -> `unavailable`. Jika `portfolio_status === true` lanjut; jika `false`/`null` -> `not_found`; jika `undefined`/non-boolean -> `unavailable`.
  2. *Gerbang Persetujuan Pemilik (Gate 2):* Membaca `portfolio_publication_consents` berdasarkan `validatedUserId` dengan batas `limit(2)`. Jika kosong atau valid withdrawn -> `not_found`. Jika malformed -> `unavailable`.
  3. *Pembacaan Profil (Step 3):* Hanya setelah Gate 1 & 2 lolos, profil pengguna (`full_name`, `tagline`, `bio`) dibaca dengan batas `limit(2)` dan validasi format skalar independen.
  4. *Daftar Enrollment Bounded (Step 4):* Membaca `enrollments` milik pengguna dengan proyeksi `id, user_id, batch_id` dan batas `limit(101)`. Batas keras 100 (*hard cap 100*): 100 baris berhasil diproses; jika hasil kueri > 100 baris, kueri langsung gagal ke `unavailable` (tidak melakukan pemotongan senyap / *no silent truncation*).
  5. *Pembacaan Sertifikat Valid (Step 5):* Jika enrollment tidak kosong, sertifikat dibaca menggunakan `.in('enrollment_id', validatedEnrollmentIds).eq('status', 'valid').limit(101)`. Batas keras 100. Nomor sertifikat divalidasi keamanannya sebagai identitas eksak via `isExactPublicCertificateNumber`. Sertifikat revoked, foreign, atau malformed akan menggagalkan seluruh portofolio ke `unavailable` demi mencegah kebocoran parsial.
  6. *Pembacaan Batch & Program (Step 6):* Kueri batch HANYA dijalankan untuk enrollment yang memiliki sertifikat (*cert-bearing enrollments*). Menggunakan kueri `.in('id', uniqueBatchIds).limit(101)` dan `.in('id', uniqueProgramIds).limit(101)`. Hasil kueri dicocokkan dengan himpunan ID yang diharapkan secara eksak (*exact expected ID set matching*).
  7. *Gerbang Verifikasi Ulang Akhir (Final Recheck Gate):* Kueri fresh dijalankan ulang untuk `users` dan `portfolio_publication_consents` tepat sebelum pengembalian data untuk memitigasi celah kondisi balapan nontransaksional.

### 3. Server Component Halaman Portofolio (`src/app/[locale]/(marketing)/portfolio/[username]/page.tsx`)
- Server Component asinkron:
  ```tsx
  export default async function PublicPortfolioPage({
    params,
  }: {
    params: Promise<{ locale: string; username: string }>
  }) {
    const { locale, username } = await params
    await connection()
    const result = await getPublicPortfolio(username)
  ```
- **Pemberitahuan Prerender (`await connection()`):** Memanggil `connection()` dari `'next/server'` sebelum DAL dipanggil, memastikan kueri dieksekusi saat *request-time*.
- **Pembersihan Layout dan Clearance Navigasi:**
  - Menghilangkan elemen `<header>` topbar duplikat yang bertabrakan dengan fixed marketing header di layout luar.
  - Menerapkan spasi atas `pt-28 pb-16 px-4` secara konsisten pada pembungkus luar (`div min-h-screen`) di seluruh ketiga status render (`not_found`, `unavailable`, `found`).
  - Menyediakan navigasi kembali ke beranda di dalam konten utama (`Kembali ke Beranda`) yang disesuaikan dengan locale aktif (`/` atau `/en`).
- **Penanganan Status Bounded:**
  - Status sertifikat ditampilkan dengan redaksi terikat: `Status tercatat: Valid` dengan ikon centang netral.
  - Tautan verifikasi sertifikat publik: `<Link href={'/verify/' + encodeURIComponent(cert.certificateNumber)} prefetch={false}>` dengan label netral *"Lihat status sertifikat"*.
  - Teks biografi dirender menggunakan elemen teks React biasa dengan kelas CSS `whitespace-pre-wrap`, tanpa `dangerouslySetInnerHTML`. Input string HTML berbahaya (seperti `<script>` atau `<b>`) tetap dirender sebagai teks polos mentah.

---

## Verifikasi dan Pengujian Komprehensif

### 1. Pengujian Node.js Offline (`tests/public-portfolio-verification.test.cjs`)
Suite final terdiri dari **157 pengujian offline** dalam 8 describe suites (156 diserahkan coder + 1 kasus omission nullable profile oleh koordinator; deferred assertions diperkuat tanpa menambah entri). Beberapa tes menggunakan loop parameter; angka runner bukan jumlah seluruh skenario independen:
1. **SUITE 1 (13 tes):** Pengujian normalizer username huruf kecil, penolakan kontrol ASCII, penolakan non-string/simbol/spasi, validator nama/tagline/bio (rejects undefined/wrong types), validasi identitas eksak nomor sertifikat (`isExactPublicCertificateNumber`), evaluasi CHECK persetujuan SQL 000012, dan pengurutan sertifikat deterministik.
2. **SUITE 2 (3 tes):** Pengujian early token guard (username tidak valid tidak pernah membuat admin client atau menjalankan kueri), serta kegagalan konstruksi admin client.
3. **SUITE 3 (16 tes):** Pengujian seluruh gerbang privasi: user tidak ditemukan, duplikat, error kueri, `portfolio_status: false/null/missing/undefined/string/number/object` diuji pada ketiga gerbang pengguna, consent tidak ada, consent ditarik/unconsented, consent versi salah, dan tanggal tidak valid/naive.
4. **SUITE 4 (26 tes):** Pengujian invarian profil dan relasi: enrollment tanpa sertifikat menghasilkan portofolio kosong yang valid, jalur enrollment non-empty dengan 0 certs tetap menjalankan final recheck, batas keras 100 baris (100 baris berhasil, 101 gagal via harness normal), nomor sertifikat dengan spasi ditolak, kueri batch hanya untuk cert-bearing enrollment (unused batch dikecualikan), penolakan sertifikat asing/revoked, serta rawResult matrix pada batches dan programs (wrong ID, extra ID, missing ID, duplicate ID) yang menguji pemisahan himpunan eksak dan deduplikasi.
5. **SUITE 5 (81 tes):** Matriks injeksi anomali pada seluruh 9 batas kueri (`user_initial`, `consent_initial`, `profile`, `enrollments`, `certs`, `batches`, `programs`, `final_user`, `final_consent`) menggunakan **data valid yang sesuai dengan batas kueri** terhadap 8 variasi anomali (error + data valid, throw kueri, marker missing, undefined, false, empty string, data non-array string, data null), dan 2 variasi baris duplikat koheren (2 baris dan 3 baris). Seluruh pengujian memvalidasi bahwa batas kueri berhasil dicapai dan eksekusi berhenti seketika (*query short-circuit*).
6. **SUITE 6 (7 tes):** Pengujian gerbang verifikasi ulang akhir (*final recheck gate*): pengujian delayed promise pada `consent_initial` dan `final_consent` (jalur positif, negatif, dan error) membuktikan kueri sensitif berikutnya menunggu dan pengambilan keputusan bergantung pada hasil respons; pemulihan kasus final user missing/wrong ID/wrong username dan final consent missing/wrong user ID.
7. **SUITE 7 (3 tes):** Pengujian minimalitas DTO dan urutan eksak 9 kueri: memverifikasi bahwa kueri standar menjalankan tepat 9 kueri dengan tabel, proyeksi kolom, filter, dan limit yang presisi; serta memastikan payload portofolio tepat memiliki 4 kunci yang disetujui, dan sertifikat tepat memiliki 5 kunci; zero private sentinels.
8. **SUITE 8 (8 tes):** Pengujian rendering Server Component: pembuktian pemanggilan `connection()` sebelum DAL via deferred promise, redaksi status terikat, penolakan echoing username, penyandian tautan verifikasi, ketiadaan header topbar duplikat, konsistensi kelas clearance `pt-28 pb-16 px-4`, dan penanganan teks biografi `whitespace-pre-wrap` aman dari HTML injection.

### 2. Pengujian Mutasi In-Memory (Mutation Testing)
Sesuai verifikasi script `/tmp/e17-portfolio-public-review2-mutation.cjs`:
- **Mode `cert-status`:** Menghapus guard `c.status !== 'valid'` pada kode sumber di memori.
  - Hasil: Pengujian **GAGAL DENGAN EXIT CODE 1** pada `test 4.15 (Certificate row with non-valid status (revoked, unknown, null, undefined) fails closed with unavailable)`.
  - Log mutasi tersimpan di `/tmp/e17-portfolio-public-review2-mutation-cert-status.log`.
- **Mode `cert-cap`:** Menghapus guard `resCerts.data.length > MAX_PORTFOLIO_RELATIONS_CAP` pada kode sumber di memori.
  - Hasil: Pengujian **GAGAL DENGAN EXIT CODE 1** pada `test 4.19 (Hard 101 certificates on single enrollment using normal harness limit(101) fails closed with unavailable)` dan `test 4.20`.
  - Log mutasi tersimpan di `/tmp/e17-portfolio-public-review2-mutation-cert-cap.log`.

### 3. Hasil Eksekusi Coder Sebelum Koreksi Kecil Koordinator
Berikut laporan eksekusi coder (649 Node/113 Python), bukan angka final independen. Perintah Node yang sama diulang koordinator setelah koreksi tes; hasil final ada pada bagian berikut:
- **Node Test Suite (12 File Tes Lengkap):**
  - Perintah:
    ```bash
    node --test \
      tests/public-portfolio-verification.test.cjs \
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
      tests/chat-history-navigation.test.cjs
    ```
  - Total Pengujian: **649 pengujian lolos (pass: 649, fail: 0)** dalam 31 test suites.
- **Python Verification Suite (10 File Tes Lengkap):**
  - Perintah:
    ```bash
    python3 -m unittest \
      tests/verify_chat_access_isolation.py \
      tests/verify_chat_membership_mutation_migration.py \
      tests/verify_enrollment_read_isolation.py \
      tests/verify_batch_mentor_mutation_migration.py \
      tests/verify_explicit_enrollment_tier_migration.py \
      tests/verify_enrollment_mutation_migration.py \
      tests/verify_checkout_write_migration.py \
      tests/verify_signup_migration.py \
      tests/verify_certificate_mutation_migration.py \
      tests/verify_portfolio_publication_consent.py
    ```
  - Total Pengujian: **113 pengujian lolos (pass: 113, fail: 0)**.
- **Diagnostik Sintaks TypeScript Offline:**
  - Ketiga berkas TS/TSX (`src/lib/public-portfolio.ts`, `src/lib/public-portfolio.server.ts`, `src/app/[locale]/(marketing)/portfolio/[username]/page.tsx`) berhasil ditranspilasi menggunakan compiler TypeScript terpasang tanpa error diagnostik syntax.

---

## Penerimaan dan Verifikasi Independen Final OpenAI

- **Baseline baru:** 11 berkas Node493pass/23describe/0fail/skip +10skrip Python113pass, seluruh exit0; logs `/tmp/e17-portfolio-public-baseline-{node,python}.log`.
- **Review:** koordinator134Nodebaru pass pada iterasi awal tetapi menolak source defects/test workaround; lalu144Nodebaru+14Pythonconsent pass tetapi menolak regresi coverage. Coder full627/113,637/113,649/113 adalah laporan iterasinya, bukan retest full koordinator saat itu. Repro awal `/tmp/e17-portfolio-public-review1-repro.cjs` menggunakan helper aktual dari harness/TS, bukan PostgreSQL. Kelima kasus kini menolak malformed/identitas berubah atau mengklasifikasikan withdrawal valid sebagai private.
- **Koreksi kecil OpenAI sesudah coder selesai:** tambah test4.22b untuk omission tagline/bio secara independen; test6.1 membuktikan gerbang error awal tercapai; test6.2 menunggu final-consent negatif benar-benar tertunda dan belum settle, serta menambahkan deferred error+validdata final-consent. Tidak mengubah aplikasi/helper/SQL. Kode sumber halaman/helper final sama dengan penyerahan coder.
- **Final Node:** perintah12berkas lengkap di atas diulang independen; **650 pass/31describe/0fail/0skip**, exit0;650=493baseline+157baru. Logs `/tmp/e17-portfolio-public-final-node.log`.
- **Final Python:** sepuluh skrip pada daftar di atas masing-masing dijalankan langsung `python3 tests/<nama>.py` melalui subprocess, bukan discovery/SQL; **113 pass**, semuaexit0. Log `/tmp/e17-portfolio-public-final-python.log`. Test13 lama memang diganti; total sama tidak berarti assertion lama tidak berubah. Tests1–12&14 tetap byte-identik terhadap snapshot.
- **Final sintaks:** installed TypeScript `transpileModule` dengan CommonJS/ES2022/react-jsx/reportDiagnostics pada3TS/TSX dalam lingkup: **0 syntax errors**, exit0; `/tmp/e17-portfolio-public-final-syntax.log`. Bukan semantic typecheck/lint/build.
- **Final mutation test independen:** `node /tmp/e17-portfolio-public-review2-mutation.cjs cert-status` dan `... cert-cap` masing-masing **exit1 yang diharapkan**,157entri/155pass/2fail. Status mutation terdeteksi test4.15/4.17; cap mutation test4.19/4.20. Guard hanya dihapus di teks dalam memori saat pemuatan modul; berkas repo tidak dimutasi. Logs `/tmp/e17-portfolio-public-final-mutation-{cert-status,cert-cap}.log`. Script/log `/tmp` dapat hilang; ini dua mutasi terbatas, bukan bukti ketahanan semua mutasi.
- **Integritas:** manifest305selectedsource `/tmp/e17-portfolio-public-before.x6zocmig`:301identik,4lamaubah(halaman+test13Python+2dokumenkoordinator),0missing,4baru.12securitymigrations/typo0byte/certificate helpers+page/LMS/tier/chat/oldtests lain/schemafixtures dalam manifest utuh. Enam berkas coder/scoped bebas trailingwhitespace. Log `/tmp/e17-portfolio-public-final-scope.log` (hash audit sebelum penutupan dapat usang). Bukan seluruh workingtree/config/binary/data/cache/env attestation; perubahan pengguna tidak dibatalkan.

### SHA-256 Teknis Final

```text
27035b6f679ad8130f1f0364119cfe45ab1391cbb4a38576e8b678549018eedf  src/lib/public-portfolio.ts
f514f769227bcd7376d40668c64af8f459627120ca27a30c410374f54e267f39  src/lib/public-portfolio.server.ts
22e09d9b8a40595633079a54e95caa9d784e4a574912a90fa48742d273266a34  src/app/[locale]/(marketing)/portfolio/[username]/page.tsx
1b059dea49d3369811b1bfd9de73e73fad199da2965f6b2c138a9dbf6ed83a7d  tests/public-portfolio-verification.test.cjs
ee85db99a1e432b9acdff3f6a607af0c772d3a958ad5f9e8220f758cc4175e73  tests/verify_portfolio_publication_consent.py
```

Audit/checkpoint/prompt diperbarui saat penutupan; jangan memakai hash audit penyerahan coder sebagai hash final dokumentasi. Tidak ada subagen aktif atau tahap baru dimulai. **Jangan menjalankan000004–000012**, historicaltier/baseline/fixturefase3. Tidak ada DB/SQL engine/parser/SQLexec/env/app/browser/network/email/install/config/package/commit/push/reset/clean/deploy.

## Batasan Sistem dan Risiko Residual

1. **Status Tabel Draf Migrasi 000012:** Tabel `public.portfolio_publication_consents` berasal dari draf migrasi lokal `20261019000012_portfolio_publication_consent.sql` yang belum diterapkan pada PostgreSQL live oleh pekerjaan kami. Selama tabel ini belum dimigrasikan ke database aktif, kueri publik secara hipotesis akan gagal aman ke `{ state: 'unavailable' }` atau `{ state: 'not_found' }`.
2. **Ketiadaan UI Siswa & Admin:** Kontrol opt-in di dashboard profil siswa dan kontrol penangguhan di dashboard admin belum dikerjakan (ruang lingkup Fase 4C-4C2B dan 4C-4C3).
3. **Risiko Nontransaksional Lintas Seluruh Interval Kueri:** Data Access Layer melakukan pembacaan melalui 9 kueri HTTP/REST terpisah via PostgREST/Supabase admin client. Gerbang akhir memitigasi sebagian jendela balapan, namun kondisi balapan (*race condition*) secara inheren dapat terjadi di **seluruh interval kueri** (antara kueri user awal dan consent awal, antara consent dan profile, antara profile dan enrollments, antara enrollments dan certificates, antara certificates dan batches/programs, antara batches/programs dan final user recheck, serta antara final user recheck dan final consent recheck). Multi-kueri ini tidak menyediakan jaminan isolasi snapshot atomik (`SERIALIZABLE`) maupun pembatalan seketika (*instant revocation guarantee*).
4. **Batas Bukti Offline:** Pengujian memuat TS/TSX aktual melalui transpilasi TypeScript/Node Module dengan mock SDK/JSX/Next. Bukan PostgreSQL/parser/SQL engine/RLS/REST/JWT/Next server/proxy/ReactDOM/browser/concurrency nyata, semantic typecheck, lint, build, rate limiting, retensi log atau cache/CDN proof. JSX string child bukan pengujian escaping ReactDOM. Timestamp menggunakan JavaScript Date berpresisi milidetik, bukan mempertahankan mikrodetik PostgreSQL; validasi kalender/zona bukan bukti provenance penerbitan historis. Nomor sertifikat dapat berbenturan dengan namespace verification_code pada reader verifikasi; tautan bukan jaminan lookup selalu berhasil.
5. **Kompatibilitas Batasan Username & Hard Cap Relasi:** Username publik secara ketat dibatasi pada huruf kecil ASCII, angka, dan tanda hubung `/^[a-z0-9-]+$/` (panjang 1–80 karakter); format di luar ini gagal aman. Batas relasi maksimum 100 baris berlaku pada enrollments, certificates, batches, dan programs.
6. **Akses Lain Tidak Terisolasi oleh Patch Ini:** Direct database SELECT/raw REST/RLS belum diperketat oleh reader ini; tidak ada SQL baru. Pembacaan relasi/sertifikat dapat berubah selama beberapa query, termasuk pencabutan sertifikat, perubahan enrollment/profile, atau suspensi antara final-user dan final-consent. Gerbang ulang tidak menjamin snapshot konsisten, pembatalan respons yang sudah terkirim, atau cache tidak menyimpan data. Generic not_found menyamakan isi respons untuk keadaan privat yang koheren, bukan bukti timing/side-channel anti-enumeration menyeluruh. Nama/tagline/bio adalah konten pemilik yang disetujui, bukan pemeriksaan DLP isi teks.
7. **Kompatibilitas Reverse Proxy / URL Decoding:** Nomor sertifikat yang mengandung karakter garis miring (`/`) di-encode dengan `encodeURIComponent`. Pada lingkungan produksi, konfigurasi web server (Nginx/Cloudflare/AWS CloudFront) harus memastikan segmen path URL yang di-encode tidak di-decode sebelum mencapai router Next.js agar tidak terpecah menjadi beberapa segmen path.
