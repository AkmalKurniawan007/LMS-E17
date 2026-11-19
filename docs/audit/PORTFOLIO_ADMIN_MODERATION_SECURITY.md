# Fase 4C-4C3 — Kontrol Moderasi Portofolio Admin (Admin Portfolio Moderation Control)

## Status dan Atribusi

**DITERIMA sebagai PATCH LOKAL TERBATAS 4C-4C3 pada penutupan koordinator; BELUM siap rollout.** Catatan revisi dan hasil coder pada bagian berikut adalah riwayat sebelum penerimaan, bukan status aktif. Checkpoint mencatat verifikasi independen penutupan **840 Node / 43 describe / 0 fail / 0 skip, 113 Python / 10 skrip, sintaks 5 TS/TSX 0 error**; hasil tersebut tidak diuji ulang pada analisis kompatibilitas berikutnya. Penerimaan lokal bukan bukti penerapan migrasi, runtime PostgreSQL/RLS/REST/JWT/browser atau kesiapan rilis. Implementasi substantif dan pengujian unit oleh subagen `coder` (`coder-admin-portfolio-moderation`, model `nine-router/pi`). Koordinator OpenAI menolak pengajuan Review 1 dan Review 2 setelah membuktikan cacat konkurensi/lifecycle melalui skrip repro (`/tmp/e17-admin-portfolio-review1-repro.cjs` dan `/tmp/e17-admin-portfolio-review2-repro.cjs`). Seluruh perbaikan dikerjakan secara offline dan terarah pada 7 berkas allowlist tanpa menyentuh basis data aktif atau mengubah dokumen serah terima koordinator.

- **Status Review & Pengujian:**
  - Koordinator OpenAI secara independen memverifikasi 90 pengujian pada Review 2 sebelum menolaknya karena menemukan 3 cacat lanjutan: `TOKEN_WIRE_DUPLICATE` (duplikasi mutasi wire saat token refresh), `TOKEN_INVALIDATED_HANDLER` (handler lama bangkit kembali pasca-token refresh), dan `FAILED_READ_INVALIDATED_HANDLER` (handler lama mengeksekusi mutasi pasca-kegagalan baca manual), serta tes 5.19 yang belum mengeksekusi unmount riil.
  - Revisi 2 ini memperluas pengujian menjadi **103 pengujian unit offline** yang memvalidasi penutupan ketiga cacat baru tersebut, tes unmount riil sebelum dan sesudah preflight/wire dispatch, tes bolak-balik target (A -> B -> A) pada resolve DAN reject, serta pembuktian kueri otorisasi admin mencapai basis data sebelum target query atau RPC.
  - Pada saat revisi coder ini, angka **840 tes Node / 43 suites** dan **113 Python** masih laporan coder. Status tersebut kemudian disupersede oleh verifikasi independen final pada checkpoint; lihat status penutupan di atas. Jangan menganggap hasil sebelumnya sebagai pengujian baru pada sesi analisis kompatibilitas.
- **Status Basis Data:** Migrasi `000001` hingga `000003` dilaporkan oleh pengguna telah diterapkan pada lingkungan staging PostgreSQL 17.11. Seluruh migrasi `000004` hingga `000012` berstatus **DRAF LOKAL BELUM DIEKSEKUSI (UNEXECUTED LOCAL DRAFTS)**. Tidak ada eksekusi SQL, parser, atau koneksi basis data runtime yang dijalankan.
- **Integritas Allowlist (Tepat 7 Berkas):**
  1. `src/lib/portfolio-moderation.ts` *(BARU)*
  2. `src/lib/portfolio-moderation.server.ts` *(BARU)*
  3. `src/app/(lms)/(dashboard)/admin/students/portfolio-actions.ts` *(BARU)*
  4. `src/components/admin/PortfolioModerationDialog.tsx` *(BARU)*
  5. `src/app/(lms)/(dashboard)/admin/students/page.tsx` *(LAMA / DIUBAH TERARAH)*
  6. `tests/portfolio-moderation.test.cjs` *(BARU)*
  7. `docs/audit/PORTFOLIO_ADMIN_MODERATION_SECURITY.md` *(BARU)*
- **Preservasi Format & Logika Eksisting:** Berkas lama `admin/students/page.tsx` mempertahankan line ending CRLF, fungsionalitas manajemen status enrollment, modal konfirmasi ubah status, impor CSV, tambah manual, kirim ulang email aktivasi, dan pencarian/paginasi. Seluruh state tiruan (`portfolioForm`, `portfolioStudent`, `isSavingPortfolio`, `handleSavePortfolio`) serta modal simulasi lama telah dihapus dan digantikan oleh dialog moderasi terfokus `<PortfolioModerationDialog />`.

---

## Arsitektur Keamanan dan Prinsip Desain

### 1. Pembacaan Status (Tepat 3 Kueri) dan Mutasi Session-Only
- Komunikasi dengan basis data dilakukan **EKSKLUSIF** menggunakan session client Supabase terotentikasi (`createClient()` dari `@/utils/supabase/server`).
- **NOL Elevasi:** Tidak menggunakan `createAdminClient()`, kredensial `service_role`, maupun bypass RLS.
- **Guard Otorisasi Admin Otoritatif (Kueri 1):** Setiap pembacaan dan penulisan memverifikasi sesi admin secara independen dan segar:
  1. `getUser()` menghasilkan `authError === null` dan `id` berformat UUID ketat (*strict UUID*).
  2. Asersi `expectedAdminId`: mencocokkan identitas pemanggil browser segar dengan asersi yang dikirim untuk mencegah aksi dalam antrean dieksekusi di bawah sesi admin yang berbeda.
  3. Kueri otoritatif ke tabel `public.users` dengan proyeksi `id, role`, filter `eq('id', callerId)`, dan `limit(2)`:
     - Memastikan kardinalitas tepat 1 baris.
     - Memastikan `role === 'admin'` secara langsung pada basis data.
     - Mengabaikan sepenuhnya klaim peran pada `user_metadata` atau `app_metadata` JWT untuk mencegah pemalsuan peran (*role forgery*).
     - Menolak pengguna dengan peran `siswa`, `mentor`, `null`, maupun anomali `error+data`.
     - Kueri otorisasi admin pemanggil ini diselesaikan **SECARA KETAT SEBELUM** kueri target siswa (Kueri 2) atau RPC mutasi dijalankan.
- **Kueri Data Target Siswa (Kueri 2):** Membaca `id, username, portfolio_status` dari `public.users` untuk target `targetUserId`. Menghasilkan `not_found` jika baris 0, dan gagal-tertutup (*unavailable*) jika terjadi duplikasi atau anomali skema.
- **Kueri Persetujuan Siswa (Kueri 3):** Membaca `user_id, owner_opt_in, consented_at, withdrawn_at, consent_version` dari `public.portfolio_publication_consents`. Ketiadaan baris (0 baris) diperlakukan sebagai **opt-out yang sah** (`ownerOptIn: false`).

### 2. Pemisahan Identitas Siswa (`Student.id` vs `users.id`) & Resolusi Tanpa Ambiguitas
- Pada halaman siswa admin (`admin/students/page.tsx`), kueri `fetchStudents` membaca relasi inner join `enrollments` dan `users!inner`.
- Nilai `Student.id` adalah ID baris pendaftaran (*enrollment ID*). Nilai ini **TIDAK PERNAH** diubah maknanya atau digunakan sebagai target operasi moderasi portofolio.
- Field baru `userId` dipetakan secara eksplisit dari `item.users.id` (ID UUID kanonikal pengguna).
- Tombol langsung pada tabel siswa mengirimkan `student.userId` yang telah divalidasi sebagai UUID ketat.
- Callback `onManagePortfolio` pada `admin/students/page.tsx` memverifikasi baris pendaftaran tepat satu baris (`matches.length === 1`) dalam daftar `students` untuk memperoleh `userId`. Jika baris pendaftaran tidak ditemukan, ambigu/duplikat, atau `userId` bukan UUID ketat, sistem gagal-tertutup (*fail-closed*) dengan peringatan dan tidak membuka dialog moderasi. Komponen `StudentDetailSlideover.tsx` **tidak dimodifikasi**.

### 3. Pemisahan Independen antara Moderasi Admin dan Persetujuan Pemilik
- Status portofolio pengguna terdiri dari dua dimensi ortogonal:
  1. **Status Moderasi Admin (`users.portfolio_status`):**
     - `true`: Moderasi diizinkan (`allowed`).
     - `false`: Ditangguhkan oleh admin (`suspended`). Menandai status penangguhan dalam basis data dan membatasi tampilan pada gerbang publik, tunduk pada batas perambatan dan cache.
     - `null`: Belum dimoderasi / nilai legacy bawaan (`legacy_blocked`). Sistem membedakan secara eksplisit nilai legacy `null` dari nilai `false` eksplisit baik pada DTO maupun antarmuka pengguna.
  2. **Status Persetujuan Pemilik (`portfolio_publication_consents.owner_opt_in`):**
     - Dievaluasi menggunakan validator murni `validateConsentRow`.
     - Ketiadaan baris persetujuan (0 baris) diperlakukan sebagai **opt-out yang sah** (`ownerOptIn: false`).
- **NOL Intervensi Persetujuan Siswa:**
  - Operasi admin **TIDAK PERNAH** membuat, memutasi, mengaktifkan, atau menghapus baris pada tabel `portfolio_publication_consents`.
  - Tindakan pencabutan penangguhan (&ldquo;Izinkan Kembali Portofolio&rdquo;) hanya mengubah `users.portfolio_status = true` dan **TIDAK PERNAH** mempublikasikan portofolio apabila siswa belum memberikan persetujuan aktif atau telah menarik persetujuan.
  - Untuk pengguna dengan status `legacy_blocked` (NULL), antarmuka menyediakan tombol izin eksplisit (&ldquo;Izinkan Portofolio&rdquo;) yang mengirim `p_suspended = false` secara langsung tanpa mewajibkan penangguhan terlebih dahulu, serta opsi penangguhan (&ldquo;Tangguhkan Portofolio&rdquo;).

### 4. Eksekusi Mutasi Khusus RPC Admin & Penanganan Tanda Terima
- Mutasi penangguhan/pemulihan moderasi dilakukan **HANYA** melalui pemanggilan RPC `public.set_portfolio_publication_suspension(p_user_id, p_suspended)`.
- RPC memverifikasi hak `app_is_admin()` secara internal di tingkat basis data dan mengunci baris target pengguna (`FOR UPDATE`).
- Tanda terima mutasi diverifikasi secara ketat: `user_id` harus cocok, `suspended` harus cocok dengan parameter yang diminta, dan `changed` harus boolean runtime.
- **Klasifikasi Galat Gagal-Aman (*Fail-Closed Error Classification*):**
  - Galat terstruktur dari basis data dengan kode `P0002` dikembalikan sebagai galat generik `NOT_FOUND`.
  - Galat terstruktur dengan kode `42501` dikembalikan sebagai `UNAUTHORIZED`.
  - Galat basis data terstruktur lainnya dengan pesan dan kode non-kosong serta data tepat `null` dikembalikan sebagai `FAILED` tanpa membocorkan pesan mentah basis data.
  - Anomali respons (`error + data` valid), galat lemparan jaringan (*thrown exception*), ketiadaan atribut kode/pesan, atau tanda terima cacat (*malformed receipt*) diklasifikasikan sebagai **`UNCERTAIN`**.
  - Status **`UNCERTAIN`** menonaktifkan tombol mutasi moderasi pada antarmuka via ref sinkron `isUncertainRef.current` dan mewajibkan penyegaran status segar sebelum aksi baru diizinkan.

### 5. Keamanan Siklus Hidup Antarmuka Pengguna & Concurrency (Revisi 2)
- **Retensi Lock Mutasi Wire saat Token Refresh Akun yang Sama:** Ketika event `TOKEN_REFRESHED` tiba untuk admin yang sama saat mutasi jaringan sedang aktif, lock penulisan (`currentWriteLockRef`) tetap dipertahankan. Hal ini mencegah pengiriman mutasi ganda (`TOKEN_WIRE_DUPLICATE`) apabila pengguna menyegarkan tampilan status dan mengklik kembali tombol aksi saat mutasi pertama belum selesai di jaringan.
- **Pengikatan Otoritatif Referensi DTO Terkini (`currentDtoRef`):** Tombol mutasi memeriksa `currentDtoRef.current === renderedDTO`. Ketika status dibersihkan (`data: null`) akibat token refresh, pergantian akun, penutupan dialog, atau kegagalan baca manual, `currentDtoRef.current` disetel ke `null` secara sinkron. Handler usang yang dipanggil pasca-pembersihan ditolak seketika (menutup `TOKEN_INVALIDATED_HANDLER` dan `FAILED_READ_INVALIDATED_HANDLER`). Setelah pembacaan baru berhasil, hanya tombol yang terikat pada objek DTO baru yang dapat mengeksekusi aksi.
- **Status Awal Aktual Pending & Kontrol Pemulihan Selalu Tersedia:** Komponen dialog selalu menampilkan indikator *pending* murni pada awal render/mount. Tombol "Segarkan" selalu tersedia di footer dialog pada seluruh state (*pending*, *unauthenticated*, *unauthorized*, *unavailable*, *not_found*, dan *loaded*), mencegah kondisi macet (*stuck*) saat event autentikasi atau token refresh tiba.
- **Pembersihan Siklus Hidup Lengkap (*Unmount & Remount Guards*):** Pada saat unmount, cleanup menyetel `isMountedRef.current = false`, menaikkan generasi siklus hidup, generasi pembacaan, serta generasi autentikasi, melepaskan lock penulisan, dan mencabut subscription. Handler mutasi memeriksa `isMountedRef` dan `lifecycleGen` sebelum dan sesudah setiap await, memastikan tidak ada request yang dikirim jika unmount terjadi saat preflight, serta tidak ada setter/notices yang dipanggil pasca-unmount.
- **Isolasi Generasi Antar-Target (*A -> B -> A Reopen Defense*):** Pergantian target atau penutupan dialog menaikkan `authEpochRef.current`. Hal ini mengisolasi generasi operasi sehingga penolakan atau penyelesaian mutasi tertunda dari Target A tidak akan mengontaminasi status saat Target A dibuka kembali.
- **Pembersihan Segera pada Pergantian Akun Diam-Diam:** Jika pemeriksaan preflight `getUser()` mendeteksi pergantian admin di latar belakang, data lama Akun A langsung dibersihkan (`data: null`), epoch dinaikkan, dan status disetel ke `pending`/`unauthenticated`, mencegah data privat Akun A tertampil di bawah Akun B.
- **Notifikasi dan Peringatan di Luar Cabang Loaded:** Kotak pesan aksi dan banner peringatan status `UNCERTAIN` diletakkan di luar percabangan `{status === 'loaded'}`, sehingga saat status bertransisi ke `unavailable` akibat UNCERTAIN, alasan kegagalan dan instruksi penyegaran tetap terlihat jelas oleh pengguna.
- **Kompatibilitas Komponen Tombol:** Tombol aksi penangguhan menggunakan `variant="default"` dengan kelas utilitas warna merah (`bg-red-600 text-white hover:bg-red-700 font-bold shadow-sm`), menghilangkan ketergantungan pada varian tidak resmi `variant="destructive"` yang tidak ada pada `src/components/ui/button.tsx`.

---

## Verifikasi Pengujian Nyata Coder (Revisi 2)

### 1. Suite Pengujian Unit Node.js Baru (`tests/portfolio-moderation.test.cjs`)
Suite pengujian offline komprehensif berbasis `node:test` dan `ts.transpileModule` tanpa koneksi basis data atau jaringan:
```bash
node --test tests/portfolio-moderation.test.cjs
```
**Hasil:**
- **103 pengujian offline lulus (pass)**
- **6 describe suites**
- **0 gagal (fail)**
- **0 dilewati (skipped)**
- Waktu eksekusi: ~15.1 detik.

Rincian 6 describe suites:
1. `SUITE 1: DAL Auth & Admin Isolation` (25 pengujian): Memverifikasi penolakan sesi tanpa login, error auth, UUID pemanggil tidak valid dengan expectedAdminId valid (test 1.3), asersi expectedAdminId tidak cocok, penolakan peran non-admin (`siswa`, `mentor`, `role: null`), penolakan peran palsu pada JWT metadata, kegagalan kardinalitas kueri admin (0 baris, 2 baris duplikat, error kueri), validasi parameter input target dan boolean suspend, pembuktian eksekusi kueri otorisasi admin selesai secara ketat sebelum kueri target siswa dijalankan (test 1.19), pembuktian kueri admin selesai sebelum RPC dijalankan (test 1.20), penolakan penulisan bagi peran tidak berhak, serta matriks injeksi anomali pada kueri admin (missing error marker, error+data, 3 baris duplikat).
2. `SUITE 2: Query Projections, Filters & Cardinality` (30 pengujian): Memverifikasi proyeksi minimal `id, username, portfolio_status` pada users dengan `limit(2)`, evaluasi status moderasi (`allowed`, `suspended`, dan `legacy_blocked`), penolakan tipe portfolio_status malformed, normalisasi username kanonikal, penolakan username non-kanonikal/malformed, proyeksi minimal 5 field pada tabel consents dengan `limit(2)`, kardinalitas 0 baris consent sebagai opt-out sah, evaluasi baris aktif vs ditarik, penolakan duplikasi consent, penolakan tanggal kalender malformed, penolakan ID target mismatch pada consent, evaluasi never-consented dengan withdrawn_at valid, verifikasi DTO minimal tepat 5 atribut tanpa metadata privat/kontak, serta matriks injeksi override pada batas target user dan consent.
3. `SUITE 3: Session RPC Mutation Execution & Receipt Handling` (14 pengujian): Memverifikasi pemanggilan RPC admin penangguhan (`true`) dan pemulihan (`false`), penanganan no-op (`changed: false`), klasifikasi tanda terima cacat menjadi `UNCERTAIN`, anomali error+data menjadi `UNCERTAIN`, galat kosong `{}` menjadi `UNCERTAIN`, galat lemparan jaringan menjadi `UNCERTAIN`, penanganan kode `P0002` (`NOT_FOUND`), kode `42501` (`UNAUTHORIZED`), galat terstruktur umum (`FAILED`), serta ketiadaan perulangan mutasi otomatis (*zero retry*).
4. `SUITE 4: Server Actions Bounded Wrappers` (1 pengujian): Memverifikasi delegasi parameter Server Actions ke fungsi DAL server-only tanpa modifikasi.
5. `SUITE 5: PortfolioModerationDialog Client Component Lifecycle & Concurrency` (26 pengujian): Memverifikasi status awal pending murni, transisi ke loaded, penekanan klik ganda melalui lock sinkron, pembuangan respons tertunda saat target siswa beralih (Target A -> B), pembersihan data saat admin beralih akun atau logout, pembersihan data pada `TOKEN_REFRESHED` dan ketersediaan tombol pemulihan "Segarkan", penetapan status `UNCERTAIN`, eksekusi tombol Suspend dan Resume dengan payload akurat, tombol izin eksplisit untuk status `legacy_blocked` (`p_suspended = false`), tombol penangguhan untuk `legacy_blocked` (`p_suspended = true`), tombol refresh manual, pembukaan kembali target yang sama, pembatalan mutasi dan pembersihan data saat pergantian akun terdeteksi saat preflight, penanganan penolakan baca tertunda, penguncian mutasi saat `isUncertain` hingga status disegarkan, pembatalan mutasi saat unmount sebelum preflight selesai (test 5.19 riil), pencegahan kontaminasi status Target A yang dibuka kembali saat mutasi Target A lama mengalami penolakan jaringan (test 5.20) atau penyelesaian (test 5.21), penekanan setter/refresh saat unmount di tengah mutasi wire (test 5.22, 5.23), retensi wire lock saat token refresh akun yang sama (test 5.24 - menutup `TOKEN_WIRE_DUPLICATE`), penolakan eksekusi handler lama pasca-token refresh (test 5.25 - menutup `TOKEN_INVALIDATED_HANDLER`), serta penolakan eksekusi handler lama pasca-kegagalan baca (test 5.26 - menutup `FAILED_READ_INVALIDATED_HANDLER`).
6. `SUITE 6: Parent AdminStudentsPage Integration & Enrollment vs User Mapping` (7 pengujian): Memverifikasi transpilasi sintaks TypeScript `page.tsx` tanpa galat diagnostik, eksekusi riil TSX `AdminStudentsPage` yang membuktikan `Student.id` mempertahankan ID enrollment dan `userId` dipetakan dari joined `users.id`, klik tombol tabel langsung membuka dialog dengan `id != userId`, resolusi callback `onManagePortfolio` pada slideover siswa ke baris pendaftaran yang cocok, kegagalan tertutup pada ID yang hilang, kegagalan tertutup pada data pendaftaran ambigu/duplikat, kegagalan tertutup pada UUID pengguna yang tidak valid, serta eliminasi total state simulasi mock `portfolioForm`, mock modal, dan fungsi `handleSavePortfolio`.

### 2. Laporan Eksekusi Regresi Penuh Node.js Coder (14 File Pengujian)
```bash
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
  tests/chat-history-navigation.test.cjs \
  tests/public-portfolio-verification.test.cjs \
  tests/portfolio-publication-settings.test.cjs \
  tests/portfolio-moderation.test.cjs
```
- **840 tes lulus (pass)** (737 baseline + 103 baru)
- **43 test suites**
- **0 gagal (fail)**
- **0 dilewati (skipped)**
- Seluruh 14 suite exit 0. Log tersimpan pada: `/tmp/e17-admin-portfolio-coder-node.log`.

### 3. Laporan Eksekusi Pengujian Python Struktural Coder (10 Skrip)
Dijalankan satu per satu secara langsung:
1. `tests/verify_chat_access_isolation.py`: 11 tes (OK)
2. `tests/verify_chat_membership_mutation_migration.py`: 10 tes (OK)
3. `tests/verify_enrollment_read_isolation.py`: 12 tes (OK)
4. `tests/verify_batch_mentor_mutation_migration.py`: 14 tes (OK)
5. `tests/verify_explicit_enrollment_tier_migration.py`: 9 tes (OK)
6. `tests/verify_enrollment_mutation_migration.py`: 10 tes (OK)
7. `tests/verify_checkout_write_migration.py`: 8 tes (OK)
8. `tests/verify_signup_migration.py`: 11 tes (OK)
9. `tests/verify_certificate_mutation_migration.py`: 14 tes (OK)
10. `tests/verify_portfolio_publication_consent.py`: 14 tes (OK)

**Total Pengujian Python:** **113 tes struktural offline lulus 100% (0 fail, 0 error)**. Log tersimpan pada: `/tmp/e17-admin-portfolio-coder-python.log`.

### 4. Transpilasi Sintaks TypeScript/TSX Terarah
Seluruh 5 berkas aplikasi ditranspilasi sintaksnya menggunakan compiler TypeScript (`ts.transpileModule`):
- `src/lib/portfolio-moderation.ts`: OK (0 error)
- `src/lib/portfolio-moderation.server.ts`: OK (0 error)
- `src/app/(lms)/(dashboard)/admin/students/portfolio-actions.ts`: OK (0 error)
- `src/components/admin/PortfolioModerationDialog.tsx`: OK (0 error)
- `src/app/(lms)/(dashboard)/admin/students/page.tsx`: OK (0 error)
- Log tersimpan pada: `/tmp/e17-admin-portfolio-coder-syntax.log`.

### 5. Hasil Eksekusi Ulang Skrip Repro Review 1 dan Review 2
- `/tmp/e17-admin-portfolio-review1-repro.cjs`:
  ```text
  TOKEN_RECOVERY {"status":"pending","buttons":["","Tutup"," Segarkan"]}
  LEGACY_BUTTONS ["","Tutup"," Segarkan"," Tangguhkan Portofolio"," Izinkan Portofolio"]
  STALE_UNCERTAIN {"before":1,"after":1,"uncertain":true}
  UNMOUNT_PREFLIGHT []
  REOPEN_OLD_REJECT {"status":"loaded", ... "uncertain":false,"notice":null}
  ```
- `/tmp/e17-admin-portfolio-review2-repro.cjs`:
  ```text
  TOKEN_WIRE_DUPLICATE {"calls":1,"submitting":false}
  TOKEN_INVALIDATED_HANDLER {"calls":0,"status":"pending"}
  FAILED_READ_INVALIDATED_HANDLER {"calls":0,"status":"unavailable"}
  ```
Seluruh skenario cacat terbukti berhasil ditutup.

---

## Hash SHA-256 Berkas Terkait

```text
e327d10dfcdac049b4d07f20103747766b64344bd3290f1a692369ed4b5f90af  src/lib/portfolio-moderation.ts
d697fddde2f4d375d923ecd74e1ffeeca40b4bfa5829f444cb4f26f610c1909e  src/lib/portfolio-moderation.server.ts
b12a0238705d367dd833a14550f1578b2fd83253f1aaeb1bbb22ff1ce07ac8c3  src/app/(lms)/(dashboard)/admin/students/portfolio-actions.ts
919ceb5a3df7eeceb6850878e485a205ae8396266015dd2d7f6c8c105515b821  src/components/admin/PortfolioModerationDialog.tsx
426075b1c4135303fc3dba0a0ba55b34c9f7fd7ac3efbb1f7645d3b9b634f21a  src/app/(lms)/(dashboard)/admin/students/page.tsx
177e55418282cb63d16cf6828b5c1a834d346d641cc301c2120b11459e41fe73  tests/portfolio-moderation.test.cjs
```

---

## Batasan dan Hal yang Belum Dilakukan (Limitations)

1. **Bukan Pembuktian Basis Data PostgreSQL / RLS / RPC Langsung:** Seluruh pengujian dijalankan secara offline menggunakan mock SDK Supabase. Migrasi `000004` hingga `000012` tetap berstatus **draf belum dieksekusi** pada lingkungan database aktif.
2. **Bukan Pengujian Browser Nyata / DOM / Jaringan:** Pengujian komponen React dijalankan melalui simulasi siklus hidup hooks Node.js, bukan melalui browser end-to-end (Playwright/Cypress) atau runtime HTTP Flight Next.js.
3. **Pembatalan Mutasi Jaringan yang Telah Dikirim:** Guard sisi klien mencegah pengiriman mutasi jika identitas beralih sebelum dispatch atau unmount terjadi saat preflight. Namun, request yang sudah dikirim ke jaringan dengan sesi sah tetap dapat commit di basis data. Validasi antarmuka bukan pengganti pembatalan transaksi jaringan atau serialisasi konkurensi tingkat basis data.
4. **Pembacaan Status Non-Transaksional:** Pembacaan status moderasi target pengguna dan persetujuan siswa dilakukan dalam dua kueri bertahap berurutan setelah verifikasi admin. Ketidaksinkronan sementara yang terjadi di antara kueri dimitigasi oleh evaluasi ulang pada gerbang publik (`public-portfolio.server.ts`), bukan oleh transaksi tingkat snapshot pada antarmuka admin.
5. **Keterbatasan Cache Publik:** Penangguhan portofolio mencatat status penangguhan dalam basis data dan menolak akses publik pada pembacaan segar, namun tidak menjamin pencabutan seketika atas salinan data yang telah terdistribusi pada cache peramban atau CDN publik.
6. **Pemeriksaan Typecheck Semantik Menyeluruh:** Transpilasi yang dijalankan adalah sintaks transpileModule, bukan semantic typecheck seluruh repositori, linting, atau build produksi integrasi.
7. **Kesiapan Rollout:** Patch ini merupakan implementasi lokal terbatas untuk tahap 4C-4C3 dan belum siap untuk deployment produksi tanpa pengujian terkoordinasi dan otorisasi terpisah.
