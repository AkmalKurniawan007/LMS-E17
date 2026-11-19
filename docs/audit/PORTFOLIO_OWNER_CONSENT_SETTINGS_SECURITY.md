# Fase 4C-4C2B — Pengaturan Persetujuan Publikasi Portofolio Pemilik (Owner Portfolio Publication Consent Settings)

## Status dan Atribusi

**DITERIMA KOORDINATOR sebagai PATCH LOKAL TERBATAS 4C-4C2B setelah review dan verifikasi independen final; BELUM siap rollout.** Implementasi substantif dan revisi aplikasi/DAL/actions/tes oleh `coder-owner-portfolio-consent`, model `nine-router/pi`. OpenAI mengoordinasikan, mereview, mereproduksi, menguji ulang dan memperbarui dokumentasi. Koreksi langsung OpenAI pada penutupan hanya guard epoch pembaca yang mendeteksi pergantian akun (tiga penggantian lokal di satu komponen), penambahan test5.32 untuk galat baca akun baru, dan penguatan test5.28 agar aksi baru akun B terbukti berfungsi. Tidak ada edit SQL atau helper DAL oleh OpenAI. Final independen **737 entri Node/37 describe/0 fail/0 skip +113 Python/10 skrip**, sintaks7TS/TSX0error, seluruh exit0. Tidak ada subagen aktif; adminmoderasi4C-4C3 belum dimulai. Source lokal bukan fitur live atau bukti seluruh backend aman.

- **Riwayat Siklus dan Koreksi Review:**
  - *Percobaan Awal:* Percobaan pertama coder terputus akibat kehilangan koneksi upstream setelah 13 menit 34 detik tanpa laporan akhir, meninggalkan patch parsial tanpa dokumen audit.
  - *Review 1 Koordinator (Ditolak):* Koordinator OpenAI melakukan reproduksi mandiri (`/tmp/e17-owner-consent-review1-repro.cjs`) dan menolak pengajuan awal karena menemukan 5 cacat substansial (`INVALID_BROWSER_UUID`, `UNCERTAIN_OPTIN_STILL_ENABLED`, `EMERGENCY_SWITCH_WITHOUT_EVENT`, `TOKEN_EVENT_KEEPS_OLD_DATA`, `QUEUED_SIGNOUT_REVERSED`). Seluruh 5 cacat diperbaiki pada iterasi berikutnya.
  - *Review 2 Koordinator (Ditolak):* Koordinator OpenAI melakukan pengujian independen baru (`/tmp/e17-owner-consent-review2-repro.cjs`) dan menolak pengajuan karena menemukan 3 cacat konkurensi lanjutan dan celah cakupan tes (`RESOLVE_A`, `REJECT_A`, `STRICTMODE_REMOUNT_WRITE`, celah klasifikasi error RPC, dan false coverage 5.10, 5.12, 5.13). Seluruhnya diperbaiki dengan memisahkan per-operation wire lock ownership, eliminasi klaim moderasi pada respons RPC, serta pengujian remount/invalidation riil.
  - *Review 3 Koordinator (Followup Terarah):* Koordinator OpenAI melakukan pengujian independen lanjutan (`/tmp/e17-owner-consent-review3-repro.cjs`) dan membuktikan 2 cacat konkurensi tersisa:
    1. `SILENT_SWITCH_VIEW` & `SILENT_SWITCH_WRITES`: Kueri status manual (`fetchStatus({ isManual: true })`) menemukan akun baru B pada browser tanpa auth event. Implementasi lama mempertahankan state `loaded` dan DTO A selama kueri B berjalan, sehingga tombol opt-in A yang masih tampil di layar memicu mutasi dengan `expectedId: B` (server assertion lolos karena browser auth adalah B!), menghasilkan mutasi lintas-akun di bawah tampilan Akun A.
    2. `TOKEN_THEN_FAILED`: Event `TOKEN_REFRESHED` membersihkan DTO dan menyetel status ke `pending` saat penulisan jaringan sedang berjalan. Kueri status terjadwal dari token refresh terblokir oleh lock penulisan. Ketika RPC mengembalikan `FAILED` (atau preflight auth gagal), handler melepaskan lock tetapi tidak memiliki kewajiban verifikasi tertunda (*deferred verification obligation*), sehingga komponen terkunci permanen pada state `pending` dengan 0 kontrol interaktif. Hal serupa terjadi jika `TOKEN_REFRESHED` tiba saat refresh pasca-tulis sedang berjalan.
  - *Koreksi Final Coder (Review 3 Fixed):*
    1. Deteksi pergantian akun pada setiap pembacaan (`fetchStatus`): jika `getUser()` menemukan ID akun yang berbeda dari `activeAccountRef.current`, sistem secara sinkron menaikkan `authEpochRef.current`, membersihkan DTO lama (`setData(null)`), menyetel status ke `'pending'`, melepaskan write lock lama, dan membatalkan seluruh pesan aksi lama.
    2. Pengikatan mutasi normal ke rendered account DTO: tombol aksi mengikat `renderedUserId` dari `data.userId`. Jika `renderedUserId` tidak cocok dengan `activeAccountRef.current` atau jika akun telah beralih sebelum/sesudah klik, mutasi ditolak seketika tanpa pengiriman mutasi untuk Akun B. Tombol penarikan darurat terikat pada identitas akun yang telah diverifikasi (`activeAccountRef.current`), dan menolak eksekusi jika identitas belum terverifikasi.
    3. Kewajiban verifikasi tertunda (*deferred verification obligation*): ref `pendingVerificationObligationRef` menandai kewajiban kueri status segar ketika event autentikasi tiba saat penulisan jaringan sedang aktif. Ketika penulisan selesai (baik berhasil, `FAILED`, `UNCERTAIN`, maupun reject/preflight auth), blok `finally` secara otomatis memenuhi kewajiban dengan mengeksekusi kueri status baru, sehingga komponen pulih ke status `loaded` dan kontrol interaktif kembali tersedia tanpa pernah stuck pada `'pending'`.
    4. Pengujian komprehensif diperluas menjadi **86 tes offline** mencakup seluruh 5 repro Review 1, 3 repro Review 2, dan 2 repro Review 3.
- **Status Penerapan Basis Data:** Migrasi `000001` hingga `000003` dilaporkan telah diterapkan oleh pengguna di lingkungan staging PostgreSQL 17.11 pada fase sebelumnya. Seluruh migrasi `000004` hingga `000012` berstatus **DRAF LOKAL BELUM DIEKSEKUSI (UNEXECUTED LOCAL DRAFTS)**. Draf ini **TIDAK** memberikan izin untuk mengeksekusi SQL runtime, engine/parser SQL, atau menjalankan migrasi pada basis data aktif.
- **Integritas Allowlist (Tepat 9 Berkas):** Tidak ada berkas di luar allowlist 9 berkas yang dimodifikasi. Perubahan pengguna dan artefak keamanan tahap sebelumnya terjaga utuh sesuai snapshot pelindung `/tmp/e17-owner-consent-before.b_x2h73r`.
- **Batasan Lingkungan & Operasi:** Sepenuhnya offline dan lokal. Tidak ada koneksi basis data langsung, panggilan jaringan/browser/email, pembacaan berkas rahasia `.env`/auth store, instalasi dependensi, perubahan konfigurasi runtime/package, maupun perintah git `commit`/`push`/`reset`/`clean`/`deploy`.

---

## Lingkup dan Sembilan Berkas Allowlist

Tepat **9 berkas** (7 berkas kode sumber aplikasi/komponen/halaman/server actions/DAL, 1 berkas pengujian Node komprehensif, dan 1 berkas dokumen audit ini):

1. `src/lib/portfolio-publication.ts` *(BARU)* — Definisi tipe DTO privat (`OwnerPortfolioPublicationStatusDTO`), hasil kueri status (`OwnerPortfolioPublicationStatusResult`), tanda terima mutasi (`OwnerPortfolioPublicationReceipt`), hasil mutasi (`SetOwnerPortfolioPublicationResult`), serta fungsi validasi murni (`isStrictUuid`, `isBoolean`, re-export pure helpers).
2. `src/lib/portfolio-publication.server.ts` *(BARU)* — Data Access Layer (DAL) internal berdirektif `import 'server-only'`. Membaca status persetujuan dan menjalankan RPC self `set_my_portfolio_publication_opt_in` HANYA melalui session client (`createClient` dari `@/utils/supabase/server`). Mengisolasi identitas pemanggil via `auth.uid()`, memeriksa asersi ID akun pemanggil secara ketat, memvalidasi kardinalitas dan skema data, serta gagal-aman (*fail-closed*) tanpa membocorkan rincian basis data atau kesalahan SQL.
3. `src/app/actions/portfolio-publication-actions.ts` *(BARU)* — Server Actions berdirektif `'use server'` yang membungkus fungsi DAL `getMyPortfolioPublicationStatus` dan `setMyPortfolioPublicationOptIn`.
4. `src/components/portfolio/PublicationConsentSettings.tsx` *(BARU)* — Komponen klien terisolasi (`'use client'`) yang digunakan bersama pada dashboard LMS (`/profile`) dan rute pembeli marketing (`/pembeli/publikasi-portofolio`). Menampilkan status awal aktual *pending*, pengungkapan transparansi eksplisit data yang dipublikasikan (hanya nama, tagline, bio, dan sertifikat berstatus tercatat valid), tombol mutasi terdedikasi terikat pada rendered DTO account ID, pembatalan dan invalidasi generasi sinkron terhadap respons usang (*stale responses*), penekanan *double-click*, pembersihan data pada pergantian akun diam-diam, pemenuhan kewajiban verifikasi tertunda pada token refresh, serta pemulihan privasi darurat saat status tidak tersedia.
5. `src/app/[locale]/(marketing)/pembeli/publikasi-portofolio/page.tsx` *(BARU)* — Halaman Server Component asinkron di luar batasan layout LMS untuk pengguna/pembeli (termasuk role `NULL`). Memvalidasi parameter `locale` ('id' vs 'en'), mengalihkan sesi tidak terotentikasi ke `/pembeli/login?next=...` dengan kontrak ketat `authError !== null` dan regex UUID tanpa pemotongan spasi (*untrimmed*), memiliki margin atas aman `pt-28`, tautan kembali ke Kelas Saya, dan me-render shell netral tanpa serialisasi data pribadi awal ke props klien.
6. `src/app/(lms)/(dashboard)/profile/page.tsx` *(LAMA / DIUBAH SECARA TERARAH)* — Menggantikan seluruh state simulasi mock `portfolio` (`isPublic`, `slug`, `showGrades`, `showAttendance`, `showFailedBatches`) dan isi tab "Portofolio Publik" dengan komponen bersama `<PublicationConsentSettings />`. Menghapus impor ikon mock portofolio yang tidak terpakai (`Eye`, `EyeOff`, `LayoutTemplate`, `LinkIcon`). Mempertahankan 100% fungsi profil reguler (`handleSave`, `handleAvatarUpload`, `handleResetPassword`, form akun dasar, upload avatar) dan memastikan simpan profil biasa **TIDAK PERNAH** memutasi kolom `portfolio_status`.
7. `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx` *(LAMA / DIUBAH SECARA TERARAH)* — Menambahkan tautan entri navigasi aman ke `/pembeli/publikasi-portofolio` dengan `prefetch={false}` bagi pembeli terautentikasi menggunakan ikon impor eksisting `ShieldCheck` (tanpa menambah impor baru atau mengubah banner chat lama). Diletakkan **DI LUAR dan SEBELUM** evaluasi ternary pesanan kosong (`orders.length === 0`), serta menjaga seluruh hooks, types, dan logika pre-return lama secara byte-exact.
8. `tests/portfolio-publication-settings.test.cjs` *(BARU)* — Suite pengujian offline komprehensif berbasis `node:test` dan `ts.transpileModule` (**86 pengujian offline dalam 6 describe suites**) yang memverifikasi isolasi otentikasi, proyeksi kueri, kardinalitas, legitimasi opt-out pada data kosong, penanganan suspensi moderasi admin, pembatalan deferred promises saat pergantian akun/logout/unmount, ketahanan StrictMode remount, serta seluruh skenario regresi Review 1, Review 2, dan Review 3.
9. `docs/audit/PORTFOLIO_OWNER_CONSENT_SETTINGS_SECURITY.md` *(BARU)* — Dokumen audit teknis dan catatan evaluasi keamanan ini.

---

## Arsitektur Keamanan dan Prinsip Desain

### 1. Pembacaan Status dan Mutasi Session-Only (Tanpa Elevasi Hak Akses)
- Seluruh komunikasi dengan basis data untuk pengaturan persetujuan publikasi portofolio dilakukan **EKSKLUSIF** menggunakan session client Supabase terotentikasi (`createClient()` dari `@/utils/supabase/server`).
- **NOL Elevasi:** Tidak menggunakan `createAdminClient()`, kredensial `service_role`, maupun bypass RLS.
- **Otoritas SQL Internal:** Fungsi RPC `public.set_my_portfolio_publication_opt_in(p_owner_opt_in boolean)` mengekstrak identitas aktor langsung dari fungsi internal basis data `auth.uid()`. Nilai UUID dari browser diperlakukan sebagai **asersi pencocokan identitas saja** (*assertion only*) sebelum RPC dipanggil, dan **tidak pernah diteruskan sebagai parameter penentu target mutasi ke SQL**. Hal ini mencegah serangan antrean aksi di mana aksi yang dipicu oleh Akun A mengeksekusi mutasi pada Akun B setelah akun beralih (*cross-account session confusion*).

### 2. Transparansi Opt-In Eksplisit & Eliminasi Kontrol Mock Tidak Sah
- Komponen pengaturan persetujuan menampilkan transparansi secara gamblang mengenai data apa yang akan dipublikasikan jika pemilik memilih opt-in:
  - **HANYA DATA BERIKUT YANG DIKUERI & DITAMPILKAN OLEH PEMBACA PUBLIK:**
    1. Nama Lengkap siswa (`full_name`)
    2. Headline / Tagline profesional (`tagline`, jika diisi)
    3. Bio Singkat (`bio`, jika diisi)
    4. Daftar Sertifikat Berstatus Tercatat Valid (Nomor sertifikat, nama program, nama batch, tanggal terbit)
  - **DATA YANG TIDAK PERNAH DIKUERI ATAU DIBUKA OLEH PEMBACA PUBLIK:**
    1. Kontak pribadi (email, nomor WhatsApp/telepon, domisili, tanggal lahir, institusi)
    2. Foto profil / avatar pengguna
    3. Nilai kelulusan, kuis, tugas, dan detail akademik internal LMS
    4. Riwayat kehadiran dan absensi kelas
- **Eliminasi Mock Bypasses:** Seluruh kontrol tiruan lama (sakelar nilai akhir, sakelar absensi, sakelar program drop-out, dan input pengubahan slug URL kustom) telah **DIHAPUS SEPENUHNYA**. Tautan portofolio publik bersifat kanonikal dan hanya dibentuk dari `username` sah akun pengguna.

### 3. Penanganan Kardinalitas & Persetujuan Kosong (*Legitimate Opt-Out*)
- Kueri status ke tabel `public.portfolio_publication_consents` dibatasi dengan `limit(2)`:
  - Jika mengembalikan **0 baris**: Sistem memperlakukannya sebagai **opt-out yang sah** (*legitimate default opt-out*, `ownerOptIn: false`). Tidak ada backfill otomatis atau auto-opt-in.
  - Jika mengembalikan **1 baris**: Struktur diverifikasi menggunakan validator murni `validateConsentRow`. Jika status `'active'`, `ownerOptIn: true`; jika `'private'`, `ownerOptIn: false`; jika `'malformed'`, sistem gagal tertutup ke `{ state: 'unavailable' }`.
  - Jika mengembalikan **> 1 baris**: Pelanggaran integritas kunci utama, sistem langsung gagal tertutup ke `{ state: 'unavailable' }`.
- Nilai legacy `users.portfolio_status` (yang memiliki nilai bawaan lama `DEFAULT true`) diperlakukan secara eksklusif sebagai **sakelar moderasi admin** (*admin moderation switch*), dan **BUKAN** bukti persetujuan pemilik akun. Jika `users.portfolio_status` bernilai `false` atau `null` (legacy), `moderationAllowed` disetel ke `false`.

### 4. Hak Penarikan Persetujuan (*Withdrawal*) Saat Suspensi & Status Tak Diketahui
- Sesuai rancangan basis data pada Migrasi 000012, jika akun portofolio ditangguhkan oleh admin (`portfolio_status IS NOT TRUE`), pengaktifan persetujuan baru (`p_owner_opt_in = true`) akan ditolak oleh RPC.
- Namun, **penarikan persetujuan (`p_owner_opt_in = false`) SELALU DIIZINKAN**: Pemilik akun yang sedang ditangguhkan tetap berhak menarik persetujuan mereka agar data tidak otomatis aktif kembali jika suatu saat admin memulihkan moderasi akun.
- **Pemulihan Privasi Darurat (*Privacy Recovery*):** Jika status tabel tidak tersedia tetapi identitas sesi browser masih terverifikasi, tombol penarikan darurat mengirim `false` tanpa memerlukan status tabel sukses. Jika autentikasi sendiri tidak terverifikasi/transport baca melempar dan identitas dibuang, pengguna perlu memverifikasi ulang lewat refresh sebelum tombol darurat dapat dipakai. Receipt bukan jaminan instant revocation, penghapusan payload yang sudah terkirim atau cache; kontrak SQL tetap dapat gagal karena sesi/izin/infrastruktur. Tidak ada bypass suspensi atau fallback DML.

### 5. Keamanan Lifecycle Komponen & Mitigasi Race Condition
- **Generasi Sinkron & Lock Per-Operasi:** Pembacaan dan mutasi dilindungi oleh generasi sesi (`authEpochRef`), generasi event autentikasi (`authEventGenRef`), generasi pembacaan (`readGenRef`), serta objek kepemilikan lock penulisan per-operasi (`currentWriteLockRef = { opId, accountId, authEpoch }`).
- **Pembersihan pada Pergantian Akun (*Account Switch & Logout*):** Ketika terjadi *event* autentikasi (`onAuthStateChange`) atau pergantian akun saat pembacaan manual (`fetchStatus`), state lama, pesan aksi, dan generasi di-invalasi secara sinkron **SEBELUM** efek asinkron dieksekusi. Mutasi dari Akun A tidak memblokir pembacaan Akun B, dan settlement dari Akun A tidak pernah mengeksekusi state setter pada Akun B.
- **Pengikatan Rendered Account DTO:** Mutasi normal mengikat `renderedUserId` dari DTO tampilan. Tombol dari tampilan lama A ditolak seketika jika akun aktif telah beralih ke B.
- **Kewajiban Verifikasi Tertunda (*Deferred Verification Obligation*):** Jika event token refresh terjadi saat penulisan jaringan sedang aktif, kewajiban verifikasi disimpan dan dieksekusi segera setelah lock penulisan dilepaskan pada blok `finally`, mencegah komponen terkunci selamanya pada state `pending`.

---

## Penerimaan dan Verifikasi Independen Final OpenAI

- **Baseline sesi:**650Node/31describe/0fail/skip+113Python/10skrip, semuaexit0; `/tmp/e17-owner-consent-baseline-{node,python}.log`. Sebelum tmux tool menolak peluncuran; setelah tmux berhasil, percobaan provider pertama terputus. Agen/model tetap sama pada seluruh resume, tanpa takeover substantif.
- **Review bukan hanya angka hijau:** independen59,70,82,86tes baru masing-masing sempat lulus, tetapi tiga putaran pertama ditolak setelah repro lifecycle/uncertainty/accountbinding dan koreksi falsecoverage. Laporan penuh coder709/720/732/736Node dan113Python/sintaks7 adalah hasil iterasi coder, bukan retest penuh koordinator saat itu.
- **Koreksi kecil penutupan OpenAI:** test5.32 memulai readA→manualrefresh menemukanB, membuktikan queryB tercapai, lalu menolak promise statusB. Sebelum koreksi, tes gagal tepat `pending` vs `unavailable`, exit1 (`/tmp/e17-owner-consent-final-guard-before.log`). Request epoch kini diikat ulang ke akun B yang baru terverifikasi; guard sukses/galat memakai epoch dan auth-event generation yang konsisten, tanpa bypass epoch khusus account switch. Test5.28 juga membuktikan nol mutasi dari tombol A lama dan tepat satu opt-in B setelah DTO B selesai serta interaksi baru B. Tidak ada refactor atau SQL baru.
- **Final Node independen:** perintah13berkas di bawah diulang penuh sesudah koreksi: **737 pass/37 describe/0fail/0skip**, exit0, `/tmp/e17-owner-consent-final-node.log`;650baseline+87baru (86coder+1OpenAI). Beberapa tes menggunakan loop parameter;737 bukan737skenario independen. Suite baru tetap6describe, suite5kini32tes.
- **Final Python independen:**10skrip di bawah masing-masing dijalankan langsung `python3 tests/<nama>.py` melalui subprocess, **113pass**, semuaexit0; `/tmp/e17-owner-consent-final-python.log`. Semua tes Python lama byte-identik snapshot.
- **Final sintaks independen:** installed `ts.transpileModule` CommonJS/ES2022/react-jsx/reportDiagnostics pada7TS/TSX di lingkup, **0diagnostic error**, exit0; `/tmp/e17-owner-consent-final-syntax.log`. Bukan semantic typecheck/lint/build.
- **Final repro:** ketiga skrip `/tmp/e17-owner-consent-review{1,2,3}-repro.cjs` diulang sesudah koreksi, semuaexit0; hasil pada `/tmp/e17-owner-consent-final-repro{1,2,3}.log`. Ini actualTS/TSX+mock, bukan browser/PG. Repro pertama awalnya gagal resolusi TypeScript dari `/tmp`, diperbaiki path loader tanpa mengubah repo. Bukan mutation testing atau bukti semua interleaving teruji.
- **Integritas independen:** snapshot312selectedtextsource `/tmp/e17-owner-consent-before.b_x2h73r`:308identik+4lamaubah(2app+2koordinatordocs),0missing,7baru(5source+tes+audit).12securitymigrations,typo0byte,oldtests,public/certificate/chat/LMS/tier/schemafixtures dalammanifest utuh. Fungsi avatar/save/reset dan ordinary account form byte-exact; CRLF profil dipertahankan. Kelas Saya hanya24baris JSX baru; menghapus blok itu memulihkan seluruh berkas lama byte-exact termasuk imports/pre-return/chatbanner. `/tmp/e17-owner-consent-final-scope.log`; typo marker di skrip verifikasi scope awal diperbaiki, source tidak berubah. Tujuh berkas baru bebas trailingwhitespace; gitdiffcheckterhadapHEAD bukan bukti scope karena CRLF/perubahan whitespace lama. Tidak mengklaim seluruh workingtree/config/binary/data/cache/env identik.

### Hash SHA-256 teknis final

```text
125fb083847531725fc6be6cb5a59e6097953eb2a8b0d16c65c381df78946ac5  src/lib/portfolio-publication.ts
5583393b21b9d9951e59f5dbca1b9939f4fccbb73a9c5a89e0d87f13342ee8d8  src/lib/portfolio-publication.server.ts
d1466b18816888658ed3f300508dfead44845d8d84911b26052f6a900429869a  src/app/actions/portfolio-publication-actions.ts
023e7c0aacd3c126b2e6b1e6818175571d0a90d82382368dd451afe8b0b1f590  src/components/portfolio/PublicationConsentSettings.tsx
6674c07f2b4397a1ce34751f01cc860608ede14e9c8e3cb5e9a212d71a251f7a  src/app/[locale]/(marketing)/pembeli/publikasi-portofolio/page.tsx
fdc3cc0c9ea7d3796df11c6d0425534b4a0c4fe0f7e7730847ae167ea18eba24  src/app/(lms)/(dashboard)/profile/page.tsx
7c95848ea53b719c709701b733e638718be7d9c238c033a8b115e2537c9f2de9  src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx
794bba13b01e7244dbcc3cfd4b7c1437ed05bbf93563a1926588ad7228ea2fdc  tests/portfolio-publication-settings.test.cjs
```

Hash audit penyerahan coder menjadi historis setelah penutupan dokumentasi. `/tmp` dapat hilang; lanjut dari repo/checkpoint/hash, jangan membuat ulang patch atau menjalankan migrasi. **000004–000012 draf JANGAN dijalankan.** Tidak ada SQL/engine/parser/dryrun/DB/env/secret/app/server/browser/network/email/install/config/package/commit/push/reset/clean/deploy.

## Riwayat Pengujian Coder Sebelum Koreksi Kecil Penutupan

### 1. Suite Pengujian Unit Node.js Baru (`tests/portfolio-publication-settings.test.cjs`)
Dijalankan menggunakan `node --test tests/portfolio-publication-settings.test.cjs`:
- **86 tes lulus (pass)**
- **6 describe suites**
- **0 gagal (fail)**
- **0 dilewati (skipped)**
- Waktu eksekusi: ~8.8 detik.

Rincian cakupan 6 describe suites:
1. `SUITE 1: DAL Auth & Identity Isolation` (9 tes): Memverifikasi penolakan sesi tanpa login, error+data auth, UUID tidak valid, asersi expectedUserId tidak cocok, penolakan input non-boolean tanpa pemanggilan RPC, penolakan expectedUserId tidak valid, dan kegagalan aman pada auth error marker yang hilang.
2. `SUITE 2: Query Projections, Filters & Cardinality` (23 tes): Memverifikasi proyeksi minimal exact pada tabel `users` dan `consents`, filter identitas caller, batas `limit(2)`, anomali error+valid data, kegagalan kardinalitas 0 baris users dan 2 baris duplikat, evaluasi `portfolio_status` (true, false, null, dan non-boolean malformed), normalisasi username (termasuk penolakan skema non-string/non-null malformed), legitimasi 0 baris consent sebagai opt-out (tanpa auto-opt-in), baris active, withdrawn, never-consented with valid withdrawn_at, serta pembuktian DTO hanya berisi tepat 4 atribut tanpa metadata privat.
3. `SUITE 3: Self RPC Mutation Execution & Receipt Handling` (15 tes): Memverifikasi pemanggilan RPC opt-in `true`, penarikan `false`, penanganan no-op (`changed: false`), penolakan arbitrer 42501 yang menghasilkan `FAILED` generik tanpa membocorkan pesan error mentah, tanda terima malformed/mismatch yang menghasilkan status `UNCERTAIN`, respons anomali error+data, error lemparan tanpa perulangan otomatis (*zero retry*), error code/message hilang/kosong/tipe salah yang menghasilkan `UNCERTAIN`, error array/objek kosong yang menghasilkan `UNCERTAIN`, serta ketiadaan data (`data: undefined`) yang menghasilkan `UNCERTAIN`.
4. `SUITE 4: Server Actions Bounded Wrappers` (1 tes): Memverifikasi delegasi fungsi Server Actions ke DAL server-only.
5. `SUITE 5: Shared Client Component PublicationConsentSettings` (31 tes): Memverifikasi status awal pending murni, transisi loaded pasca-mount, isi pengungkapan privasi eksplisit, eliminasi kontrol mock lama, pembuangan respons tertunda saat akun beralih (deferred Account A -> B), invalidasi sinkron saat logout, pembersihan listener saat unmount/StrictMode, pencegahan klik ganda sinkron, tampilan suspensi admin yang tetap mengizinkan penarikan, tombol penarikan darurat pada status unavailable, pembatalan read/write pada deferred `getUser()` dengan payload per-call akurat, ketahanan StrictMode remount dan pemulihan operasi penulisan, ketahanan mutasi terhadap delayed read usang (dengan pembuktian aksi status count 2 dan post-write refresh count 3), penolakan browser UUID malformed (Repro 1), pemblokiran retry setelah mutasi `UNCERTAIN` hingga refresh manual (Repro 2), pencegahan penarikan darurat lintas-akun tanpa auth event (Repro 3), pembersihan data pada `TOKEN_REFRESHED` (Repro 4), pencegahan pembalikan status sign-out oleh antrean callback (Repro 5), preservasi acknowledged receipt pada kegagalan refresh pasca-tulis, resolusi refresh berulang di mana refresh terbaru selalu menang, status positif fresh B pasca-resolve A (Review 2 Repro 1), status positif fresh B pasca-reject A (Review 2 Repro 2), nol mutasi untuk B tanpa interaksi B (Review 2 Repro 3), retensi wire lock saat token refresh (Review 2 Repro 4), nol setter pasca-unmount saat penulisan menyelesaikan respon (Review 2 Repro 5), isolasi sesi A -> logout -> A yang membuang mutasi lama (Review 2 Repro 6), pengikatan lock pada manual refresh in-flight (Review 2 Repro 7), pembersihan DTO dan penolakan handler lama A saat pergantian akun diam-diam pada kueri manual (Review 3 Repro 1), pemenuhan kewajiban verifikasi tertunda saat token refresh pada mutasi FAILED (Review 3 Repro 2), pemenuhan kewajiban verifikasi saat token refresh pada refresh pasca-tulis (Review 3 Repro 3), serta pembersihan DTO dan pelepasan identitas saat `getUser()` invalid/error (Review 3 Repro 4).
6. `SUITE 6: Marketing Buyer Route & Navigation Integration` (7 tes): Memverifikasi penanganan Promise params dan validasi locale ('id' dan 'en') pada Server Component `/pembeli/publikasi-portofolio`, penolakan error marker non-null (undefined, false, empty string, error objek), penolakan UUID dengan spasi luar atau non-UUID, pengalihan sesi login aman dengan query `next`, ketiadaan serialisasi data privat ke props, penempatan tautan di luar ternary pesanan kosong pada `kelas-saya/page.tsx` dengan `prefetch={false}` menggunakan ikon eksisting `ShieldCheck`, serta preservasi fungsi simpan akun biasa pada `profile/page.tsx` tanpa menyentuh kolom `portfolio_status` dan dengan pembersihan impor ikon mock.

### 2. Regresi Penuh Node.js (12 File Baseline Lama + 1 File Baru)
Dijalankan secara menyeluruh:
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
  tests/portfolio-publication-settings.test.cjs
```
**Hasil:**
- **736 tes lulus (pass)** (650 baseline + 86 new)
- **37 test suites**
- **0 gagal (fail)**
- **0 dilewati (skipped)**
- Waktu eksekusi: ~55.4 detik.
- Log tersimpan pada: `/tmp/e17-owner-consent-coder-node.log`.

### 3. Suite Pengujian Python Struktural (10 Skrip Lama)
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

**Total Pengujian Python:**
- **113 tes struktural offline lulus 100% (0 gagal, 0 error)**.
- Log tersimpan pada: `/tmp/e17-owner-consent-coder-python.log`.

### 4. Pengecekan Sintaks TypeScript/TSX Terarah
Semua 7 berkas aplikasi yang dibuat dan diubah ditranspilasi sintaksnya menggunakan TypeScript compiler terpasang (`ts.transpileModule`):
- `src/lib/portfolio-publication.ts`: OK (0 error)
- `src/lib/portfolio-publication.server.ts`: OK (0 error)
- `src/app/actions/portfolio-publication-actions.ts`: OK (0 error)
- `src/components/portfolio/PublicationConsentSettings.tsx`: OK (0 error)
- `src/app/[locale]/(marketing)/pembeli/publikasi-portofolio/page.tsx`: OK (0 error)
- `src/app/(lms)/(dashboard)/profile/page.tsx`: OK (0 error)
- `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx`: OK (0 error)

---

## Batasan dan Hal yang Belum Dilakukan (Limitations)

1. **Bukan Pembuktian Basis Data PostgreSQL / RLS / RPC Langsung:** Seluruh pengujian dijalankan secara offline menggunakan mock SDK Supabase. Migrasi `000004` hingga `000012` tetap berstatus **draf belum dieksekusi** pada lingkungan database aktif.
2. **Bukan Pengujian Browser Nyata / DOM / Jaringan:** Pengujian komponen React dijalankan melalui simulasi siklus hidup hooks Node.js, bukan melalui browser end-to-end (Playwright/Cypress) atau integrasi runtime HTTP Flight Next.js.
3. **Pembatalan Mutasi yang Telah Terkirim:** Guard sisi klien membatasi interleaving pergantian akun yang diuji. Request yang sudah dikirim tidak dapat dibatalkan oleh invalidasi tampilan; asersi server-side menolak bila caller sesi request tidak cocok. Bila request memang membawa sesi A yang sah, mutasi A masih dapat selesai sesudah browser berpindah ke B; UI membuang efek A pada B. Lock/generation bukan serialisasi lintas tab/perangkat atau pembuktian semua race.
4. **Pembacaan Status Non-Transaksional:** Pembacaan status persetujuan dan moderasi admin dilakukan dalam dua kueri bertahap berurutan. Perubahan moderasi admin yang terjadi di antara kedua kueri dimitigasi oleh evaluasi ulang pada gerbang publik (`public-portfolio.server.ts`), bukan oleh transaksi tingkat snapshot pada antarmuka pengaturan pemilik.
5. **Form Profil Biasa Eksisting:** Form profil biasa (`full_name`, `phone`, `avatar`, dll.) pada `/profile` dipertahankan perilakunya secara presisi sesuai kode aslinya, dan tidak diubah di luar lingkup portofolio.
6. **Kontrol Moderasi Admin (Fase 4C-4C3):** Antarmuka penangguhan/pemulihan portofolio oleh admin pada slideover admin siswa (`/admin/students`) dialokasikan secara terpisah untuk fase berikutnya dan belum dikerjakan pada tahap ini.
