# Fase 4C-3C — Navigasi Riwayat Obrolan Hanya-Baca untuk Enrollment Kanonikal Inaktif

## 1. Status, Otorisasi, dan Lingkup

**Status:** Diterima oleh koordinator OpenAI sebagai **patch frontend/routing lokal terbatas 4C-3C**, setelah implementasi dan tiga putaran koreksi oleh `coder-4c3c-chat-history` (`nine-router/pi`) serta review/verifikasi independen final. Bukan bukti browser/PostgreSQL, bukan seluruh backend aman, dan belum siap rollout. Tidak ada subagen aktif.
**Otorisasi/Atribusi:** Pengguna secara eksplisit menyetujui tujuan (*goal*) akses riwayat chat bagi enrollment kanonikal inaktif. Koordinator (OpenAI) menetapkan keputusan teknis arsitektur rute pembeli terpisah (*separate buyer route*) di luar `(lms)`. Subagen `coder` mengimplementasikan rute pembeli baru, dua Server Action delegates baca, komponen antarmuka klien riwayat baca (read-only), penyisipan tautan pada halaman Kelas Saya, tes offline komprehensif, dan dokumen audit ini. OpenAI bertindak sebagai koordinator, pemilik checkpoint/prompt, dan peninjau akhir independen.
**Prinsip Keamanan Ketat:**
- LOCAL SOURCE + OFFLINE MOCKS ONLY.
- Tidak ada koneksi database nyata, eksekusi SQL (termasuk engine lokal atau migrasi runtime), atau aplikasi/browser/server yang dijalankan.
- Tidak ada pembacaan file `.env`, kredensial, token, atau secret store.
- Tidak ada instalasi dependensi baru, pemanggilan jaringan, atau pengiriman email/notifikasi nyata.
- Tidak ada git commit, push, reset, clean, atau deployment.
- Tidak ada draf migrasi baru (migrasi 000011 tidak dibuat; draf 000004–000010 tetap draf tidak dieksekusi).

## 2. Latar Belakang & Analisis Gerbang Navigasi

Pada draf lokal 4C-3B, kebijakan backend RLS dan helper server `src/lib/chat-access.server.ts` dirancang mengizinkan pengguna dengan riwayat enrollment kanonikal inaktif (`status != 'aktif'`) membaca pesan kelas yang sah (`app_can_access_chat_room(cleanRoomId, false)`). Draf SQL belum diterapkan/dieksekusi oleh asisten atau dilaporkan diterapkan pengguna; kalimat ini bukan bukti state database live.

Namun, berdasarkan audit struktur navigasi:
1. **Gerbang LMS Layout (`src/app/(lms)/layout.tsx`):**
   - Tata letak portal LMS secara tegas memeriksa enrollment aktif bertier kanonikal (`status = 'aktif' AND isEnrollmentTier(tier)`), atau akses video mandiri aktif.
   - Pengguna yang *hanya* memiliki riwayat enrollment inaktif (misal lulus, nonaktif) tanpa enrollment aktif lain akan langsung dialihkan (`redirect`) keluar dari area `(lms)` ke `/pembeli/kelas-saya`.
2. **Larangan Melonggarkan Gerbang LMS:**
   - Melonggarkan gerbang `(lms)/layout.tsx` atau middleware akan membuka risiko eskalasi hak akses (akses kelas, sesi Zoom, atau tugas BNSP aktif).
3. **Solusi Rute Pembeli Terisolasi:**
   - Dipilih rute khusus di luar `(lms)` pada grup marketing/pembeli: `src/app/[locale]/(marketing)/pembeli/riwayat-chat/`.
   - Rute ini dapat diakses oleh seluruh pengguna yang terautentikasi (termasuk role `NULL` atau pengguna inaktif) tanpa memberikan hak akses LMS baru (`hasLmsAccess = false`), tanpa promosi peran, dan tanpa perubahan tier.
   - Otoritas riwayat pesan tetap ditegakkan di level backend oleh `getChatRoomsForSessionUser()` dan `getRoomMessagesForSessionUser()` via RPC `app_can_access_chat_room` dan statement RLS.

## 3. Keputusan Arsitektur & Spesifikasi 4C-3C

### A. Rute Halaman Server Component (`riwayat-chat/page.tsx`)
- Mengautentikasi pemanggil secara eksklusif melalui `supabase.auth.getUser()` pada session client server.
- Gagal tertutup (fail closed): jika terjadi error sesi, token kadaluarsa, throw error, atau skenario error+data, pengguna langsung dialihkan ke login yang aman (`/pembeli/login?next=/pembeli/riwayat-chat` atau prefiks `/en/`).
- Validasi ketat UUID pemanggil: format UUID wajib valid (`UUID_REGEX`).
- Tidak menerima input identitas arbitrer dari props, searchParams, atau header (session-only identity).
- **Data Minimization:** Halaman Server Component tidak meneruskan prop `initialUser` (ID/email) yang tidak digunakan ke komponen klien. Komponen klien menerima hanya prop `locale` netral.
- Tidak membebankan syarat enrollment aktif atau video aktif; tidak melakukan promosi role.
- Merender shell klien netral (`<ChatHistoryClient />`) tanpa preloaded room/message data untuk menghindari stale props dan isu session rendering.

### B. Server Action Read Delegates (`riwayat-chat/actions.ts`)
- Memiliki direktif `'use server'`.
- Mengekspor **HANYA dua fungsi pembacaan asinkron**:
  1. `getChatRooms()`: Mendelegasikan pemanggilan langsung ke `getChatRoomsForSessionUser()` di `src/lib/chat-access.server.ts`.
  2. `getRoomMessages(roomId)`: Memvalidasi parameter `roomId` (format UUID), dan mendelegasikan pemanggilan ke `getRoomMessagesForSessionUser(cleanRoomId)`. Parameter non-string atau malformed UUID ditolak langsung dengan array kosong `[]` tanpa impor helper.
- **Nol Mutasi / Nol Penulisan Pesan atau Pembuatan Ruang:** Tidak mengekspor `sendMessage`, `createRoom`, `createDirectMessageRoom`, atau operasi mutasi keikutsertaan partisipan.
- **Semantik Pembaruan Waktu Baca (Bookkeeping Read-Only):** Secara eksplisit didokumentasikan bahwa helper internal `getRoomMessagesForSessionUser` yang digunakan kembali dapat memperbarui (UPDATE) kolom `last_read_at` HANYA untuk pemanggil sendiri pada baris `chat_participants` miliknya setelah pembacaan pesan terotorisasi (`app_can_access_chat_room(cleanRoomId, false) = true`). Istilah "hanya-baca" (*read-only*) pada antarmuka dan Server Actions ini berarti ketiadaan pengiriman pesan baru, pembuatan ruang, atau manipulasi keanggotaan/peran, bukan secara mutlak nol operasi penulisan di level tabel database.
- **Nol Elevated Client:** Tidak mengimpor service role key atau `@supabase/supabase-js` admin client.
- Mengembalikan DTO minimal (`ChatRoom[]`, `ChatMessage[]`) tanpa mengekspos tabel database mentah.

### C. Komponen Klien Riwayat Obrolan (`riwayat-chat/client.tsx`)
- Komponen klien interaktif dengan banner penjelas eksplisit:
  - *"Riwayat Chat Kelas (Hanya Baca)"*
  - Subtitle dan banner peringatan menjelaskan bahwa pengiriman pesan baru, penambahan kontak, dan pembuatan ruang obrolan dinonaktifkan pada mode riwayat.
- **Ketiadaan Total Composer:**
  - Tidak ada tag `<form>`, `<textarea>`, `<input type="text">`, atau tombol submit/send pada DOM.
  - Bagian bawah thread digantikan oleh banner tetap dengan ikon gembok: *"Mode Hanya Baca: Anda tidak dapat mengirim pesan baru di riwayat obrolan ini."*
- **Preservasi Spasi & Baris Baru Pesan:** Pesan dirender menggunakan kelas Tailwind `whitespace-pre-wrap` dan konten teks standar React ter-escape (tanpa `dangerouslySetInnerHTML`), sehingga format paragraf pesan lama tetap utuh.
- **Kompensasi Jarak Header Navigasi:** Menggunakan `pt-28` (112px) pada elemen `<main>` untuk memberikan jarak aman di bawah `MarketingHeader` fixed top yang memiliki tinggi `h-20` (80px), mencegah overlap visual.
- **Siklus Hidup, Pemisahan Generasi Refresh, & Invalidation Sinkron:**
  - Menggunakan kombinasi state scheduling React (`authSequence`), generation refs (`roomsGenRef`, `messagesGenRef`, `refreshGenRef`, `selectedRoomIdRef`), serta guard status aktif (`isMountedRef`, `isAuthenticatedRef`).
  - **Pemisahan Generasi Manual Refresh:** Menggunakan `refreshGenRef` terpisah dari `roomsGenRef` sehingga eksekusi `await loadRooms()` di dalam `handleRefresh` tidak menggagalkan pemeriksaan generasi refresh itu sendiri. Refresh manual dapat memuat ulang daftar kamar serta thread yang sedang dipilih secara tuntas dan mengaktifkan kembali tombol refresh (`setRefreshing(false)`).
  - **Pencegahan Pemanggilan Pasca-Logout:** Event `SIGNED_OUT` atau kehilangan sesi segera menetapkan `isAuthenticatedRef.current = false`, membatalkan seluruh generation refs, dan membersihkan state. Jika event `SIGNED_IN` yang diikuti `SIGNED_OUT` terjadi sebelum render berikutnya, effect yang terjadwal diblokir dari memulai kueri baru.
  - **Pencegahan State Setter Pasca-Unmount:** Kontinasi kueri atau pembaruan status refresh manual memeriksa `isMountedRef.current` sebelum memanggil state setters (`setRefreshing`, `setRooms`, dsb.), mencegah state updates pada unmounted component. Callback `onAuthStateChange` juga memeriksa `isMountedRef.current` untuk mencegah pembaruan state jika event diterima setelah unmount/unsubscribe.
  - **Invalidation Antar-Ruang:** Respons pesan Room A yang tertunda (in-flight) tidak akan pernah dirender di bawah Room B jika pengguna telah berpindah ruang.
  - **Pencegahan Deadlock Supabase:** Callback `onAuthStateChange` TIDAK meng-`await` kueri Supabase; sinkronisasi pembaruan dijadwalkan melalui state effect (`authSequence`).
  - **Penarikan Hak Akses (Revocation):** Jika pada saat refresh manual ruang yang sedang dipilih hilang dari daftar (hak dicabut), seleksi dan pesan yang sedang dibuka langsung dihapus dan kueri pesan untuk ruang tersebut tidak dijalankan.
- **Aksesibilitas Seluler (Mobile Responsiveness):**
  - Layout kondisional mobile:
    - Jika belum ada ruang dipilih: daftar percakapan tampil (`w-full`), thread disembunyikan di mobile.
    - Jika ada ruang dipilih: thread tampil (`flex-1 w-full`), daftar disembunyikan di mobile, dan tombol kembali (`ArrowLeft`) tersedia di header thread untuk kembali ke daftar.
  - *Kualifikasi Klaim:* Pemeriksaan kelas styling (`flex flex-1`, ketiadaan `hidden md:flex` saat ruang aktif) dan kehadiran tombol navigasi kembali adalah verifikasi struktur kode offline, bukan bukti rendering browser nyata atau sertifikasi WCAG 100%.

### D. Integrasi Tautan pada Kelas Saya (`pembeli/kelas-saya/page.tsx`)
- Tautan/banner *"Riwayat Chat Kelas"* disematkan di luar ternary pesanan (`orders.length === 0 ? ... : ...`).
- Ditampilkan hanya jika pengguna telah terautentikasi (`user && ...`), dan tidak muncul sebelum resolusi autentikasi.
- Terlihat baik untuk pengguna dengan pesanan kosong (`orders.length === 0`), pengguna hanya-inaktif, maupun pengguna dengan pesanan aktif.
- Menggunakan `prefetch={false}` untuk mencegah prefetch latar belakang pada rute riwayat pribadi.
- Menjaga 100% urutan hooks/state (`useState` positions), `fetchMyClasses`, logika pembatalan, pemetaan program marketing, dan evaluasi tier independen tanpa menambah dependensi baru.

## 4. Matriks Pengujian Nyata & Hasil Verifikasi

Seluruh pengujian dijalankan secara lokal di WSL tanpa jaringan atau koneksi database nyata:

1. **Pengujian Unit & Mock TS Node.js Baru (`tests/chat-history-navigation.test.cjs`):**
   - 51 pengujian terfokus dalam 5 suites:
     * **SUITE 1:** Server Component Auth & Redirect Boundaries (7 tests).
       - Menolak anonymous, error+data, thrown error, UUID malformed.
       - Mengizinkan pengguna authenticated dengan role NULL / canonical inaktif.
       - Menolak spoofing identitas via props/searchParams; memverifikasi data minimization (tanpa prop `initialUser`).
       - Memvalidasi redirect aman berbasis locale (`id` vs `en`).
     * **SUITE 2:** Server Action Read Delegates & Strict Boundary (8 tests).
       - Memverifikasi ekspor strictly 2 fungsi dan nol fungsi mutasi/write.
       - Memverifikasi delegasi langsung ke `getChatRoomsForSessionUser` dan `getRoomMessagesForSessionUser`.
       - Memvalidasi normalisasi input UUID dan penolakan format non-UUID.
       - Memverifikasi penegakan strict boolean mode RPC (`data === true && !error`) dengan spionase tabel sensitif (0 selects/updates pada kasus penolakan).
       - Memverifikasi alur positif terotorisasi: eksekusi parameter `p_for_write: false`, pembaruan hanya pada `last_read_at` pemanggil, dan mapping minimal DTO.
       - Memverifikasi penolakan fail-closed pada skenario auth-error+user dan query error+data.
     * **SUITE 3:** Real Client Component Render, Navigation & Read-Only UI Enclosure (13 tests).
       - Merender neutral shell, memuat daftar obrolan, menampilkan nama & preview.
       - Memverifikasi keberadaan banner "Riwayat Chat (Hanya Baca)".
       - Memverifikasi ketiadaan total elemen composer (`form`, `textarea`, `input[type=text]`, `button[type=submit]`).
       - Memverifikasi ketiadaan tombol/modal pembuatan ruang obrolan baru.
       - Memverifikasi tautan kembali ke Kelas Saya dengan `prefetch={false}`.
       - Menampilkan pesan kronologis dengan styling `isMe` vs lawan bicara.
       - Memverifikasi deseleksi ruang dan penanganan state kosong.
       - Memverifikasi visibilitas thread pada tata letak seluler (mobile).
       - Memverifikasi jarak kompensasi header navigasi (`pt-28`).
       - Memverifikasi preservasi baris baru multiline (`whitespace-pre-wrap`) dengan teks ter-escape tanpa `dangerouslySetInnerHTML`.
       - Memverifikasi ketiadaan impor ikon tidak terpakai (`Sparkles`).
     * **SUITE 4:** Lifecycle Invalidation, Generational Concurrency & Deadlock Prevention (18 tests).
       - Generational invalidation: respons tertunda Room A tidak bocor ke Room B.
       - Invalidation respons daftar obrolan yang tertunda.
       - Revocation: pembersihan seleksi & pesan instan jika ruang dicabut saat refresh.
       - Penanganan error lemparan (thrown error) gagal tertutup.
       - Kontrak pencegahan deadlock: nol kueri dieksekusi sinkron di dalam callback `onAuthStateChange`.
       - Regresi antrean autentikasi: antrean `SIGNED_IN` lalu `SIGNED_OUT` memblokir kueri baru pasca-logout dan mengosongkan state.
       - Penanganan respons tertunda antar-sesi: data Sesi B dipertahankan, data Sesi A dibuang.
       - Pencegahan state updates pasca-unmount: 0 pemanggilan state setter setelah unmount saat refresh selesai.
       - Penanganan `INITIAL_SESSION` tanpa sesi gagal tertutup ke login URL.
       - Pembersihan subscription dan invalidation ref saat unmount.
       - Regresi refresh manual: pemuatan ulang pesan pada ruang terpilih berhasil, tombol re-enabled, dan dua kali refresh berturut-turut berhasil.
       - Error daftar saat refresh memulihkan tombol refresh dan memungkinkan retry.
       - Pencabutan akses saat refresh membatalkan seleksi dan mencegah kueri pesan untuk ruang yang dicabut.
       - Refresh konkuren: penyelesaian refresh lama tidak mematikan spinner refresh baru atau memicu aksi tertunda.
       - Pembatalan autentikasi (`SIGNED_OUT`) saat refresh berlangsung mematikan kelanjutan kueri pesan.
       - Simulasi React StrictMode remount (setup -> cleanup -> setup) berjalan bersih dan callback SDK setelah unmount tidak melakukan state setting.
       - Regresi event autentikasi terautentikasi (TOKEN_REFRESHED / SIGNED_IN user B) saat refresh aktif segera mereset status refresh/loadingMessages dan memuat daftar baru tanpa menyisakan status refreshing stuck, serta mengizinkan refresh berikutnya.
     * **SUITE 5:** Kelas Saya Link Integration & Source Isolation (5 tests).
       - Tautan terlihat untuk pembeli dengan pesanan kosong (inactive-only / new buyer).
       - Tautan terlihat untuk pembeli dengan pesanan aktif.
       - Tautan tidak tampil sebelum autentikasi selesai.
       - Tautan menggunakan `prefetch={false}`.
       - Keutuhan logika tier, akses video, dan posisi hook `KelasSayaPage`.
   - **Hasil:** 51 lulus / 0 gagal (exit code 0).

2. **Pengujian Regresi Node.js Keseluruhan:**
   - Menjalankan 10 berkas pengujian Node.js (9 baseline + 1 baru):
     * `chat-membership-mutation-security.test.cjs`
     * `enrollment-read-boundary.test.cjs`
     * `admin-provisioning-security.test.cjs`
     * `checkout-write-security.test.cjs`
     * `enrollment-tier-action.test.cjs`
     * `marketing-security.test.cjs`
     * `tier-client-consumers.test.cjs`
     * `tier-fail-closed-security.test.cjs`
     * `chat-access-isolation.test.cjs`
     * `chat-history-navigation.test.cjs` (baru)
   - **Hasil:** **357 pengujian lulus / 0 gagal / 0 skip** dalam **15 describe suites**, exit code 0.
   - Baseline sebelumnya: 306 pengujian lulus dalam 10 describe suites. Bertambah tepat 51 pengujian baru dalam 5 describe suites.

3. **Pengujian Regresi Python Keseluruhan:**
   - Menjalankan 8 berkas verifikasi Python:
     * `verify_chat_access_isolation.py`: 11 pass
     * `verify_chat_membership_mutation_migration.py`: 10 pass
     * `verify_enrollment_read_isolation.py`: 12 pass
     * `verify_batch_mentor_mutation_migration.py`: 14 pass
     * `verify_explicit_enrollment_tier_migration.py`: 9 pass
     * `verify_enrollment_mutation_migration.py`: 10 pass
     * `verify_checkout_write_migration.py`: 8 pass
     * `verify_signup_migration.py`: 11 pass
   - **Hasil:** **85 pengujian Python lulus / 0 gagal**, exit code 0.

4. **Verifikasi Transpilasi Sintaksis TS/TSX:**
   - Transpilasi 4 berkas aplikasi yang disentuh/dibuat (`riwayat-chat/actions.ts`, `riwayat-chat/page.tsx`, `riwayat-chat/client.tsx`, `pembeli/kelas-saya/page.tsx`) menggunakan TypeScript Compiler API dengan hasil **0 diagnostic error**.

### Penerimaan dan verifikasi independen OpenAI

- OpenAI mengulang10berkas Node dan8skrip Python yang dicantumkan di atas: **357 entri runner Node pass/0fail/0skip**,15describe suites dihitung terpisah; **85 Python pass** (11+10+12+14+9+10+8+11), seluruh exit0. Angka357 mencakup entri parent test regresi lama, bukan357skenario independen; berkas baru menambah51child tests dalam5describe suites.
- Syntax transpilation Compiler API4TS/TSX:0error, bukan semantic typecheck/lint/build. AST source KelasSaya: seluruh imports/types dan statement fungsi sebelum final JSX return identik; byte diff hanya satu penyisipan24baris JSX link. LF dipertahankan, baris aplikasi/tes baru tanpa trailing whitespace; tidak ada klaim whole-tree git diff--check bersih.
- Snapshot `/tmp/e17-4c3c-before.49vr6byx`:286berkas source terpilih,276status Git records awal;5artefakbaru+3berkaslama berubah(1aplikasi+2checkpoint/prompt koordinator),283lain identik,0missing. Semua10migrasi keamanan sebelumnya,helper4C-3B,layout/middleware/sidebar,chat lama,teslama dan typo0-byte tetap. Snapshot bukan seluruh isi working tree; binary/dataJSON/cachePython di luar manifest tidak diattest dan tidak dibaca/dihapus.
- Baseline independen306/85. Review1 344/85 belum diterima karena queued signin→signout masih fetch dan refreshcontinuation state-set sesudah unmount. Review2 Node350 belum diterima karena double generation membuat refresh macet; review3 356/85 belum diterima karena TOKEN_REFRESHED/SIGNED_IN saat pendingrefresh mewarisi busyflag. Tes lintas-sesi/unmount diperbaiki agar deferred list/message benar-benar dimulai, bukan sekadar label atau klik room yang sudah dipilih. Final357/85 sesudah koreksi, source direview kembali; tes hijau saja bukan dasar penerimaan.
- ReproactualTSX/mock koordinator `/tmp/e17-4c3c-review1-repro.cjs`: finalfalse/false/false; `/tmp/e17-4c3c-review2-repro.cjs`: finalfalse/true/true. Kasus authvalid selama refresh kini tercakup test4.18 untuk TOKEN_REFRESHED dan SIGNED_IN B, termasuk refresh sah berikutnya. Ini bukan demonstrasi DB/RLS exploit atau browser runtime.
- Seluruh implementasi dan koreksi **aplikasi/tes** tetap pekerjaan coder nine-router/pi. OpenAI mengedit dokumentasi penerimaan/checkpoint/prompt, bukan source aplikasi/SQL/tes. Tidak ada provider switch atau takeover aplikasi.
- Logs independen: `/tmp/e17-4c3c-final-node.log`, `/tmp/e17-4c3c-final-python.log`, `/tmp/e17-4c3c-final-ts-review.log`, `/tmp/e17-4c3c-final-scope.log`. Jika `/tmp` hilang, lanjut dari repo/checkpoint/hash; jangan membuat ulang atau replay patch/migrasi.

## 5. Ringkasan Hash Artefak Aktual (SHA-256)

- `src/lib/chat-access.server.ts` (tidak diubah, identik fase 4C-3B): `d96ad1f421fa05974fc41bc5b4ba55ad588fbbc4eef78d7bff976baa3e52bbc1`
- `src/app/[locale]/(marketing)/pembeli/riwayat-chat/page.tsx` (baru): `f0fd4adeb3340d97fa596a37be4cb83f2ee9c4b982adc4a6adb2a8250cdb2489`
- `src/app/[locale]/(marketing)/pembeli/riwayat-chat/actions.ts` (baru): `5cc1de2077482f09068645cde5e9e92d29e1074f776168fa74bb79e71577e906`
- `src/app/[locale]/(marketing)/pembeli/riwayat-chat/client.tsx` (baru): `cbaf923f5246705f5f0a00fb2110f72015e843d37d0d7e0e77b01bda83007438`
- `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx` (modifikasi): `4d1a17b9ac014d0f7ddaaf9859c2cbdb8f23e2621ca67528fa4b0207902e92a0`
- `tests/chat-history-navigation.test.cjs` (baru): `a7127bf57c3be411e805a328c70dcbbf05d76dc7678d49c7b5b0a1986b192f10`
- `docs/audit/CHAT_HISTORY_NAVIGATION_SECURITY.md`: (berkas ini)

## 6. Batasan & Risiko Residual

1. **Belum Ada Bukti Runtime Database PostgreSQL:**
   - Seluruh pengujian dijalankan menggunakan simulasi offline mock TypeScript Compiler API dan Node.js test runner. Draf SQL `000010` belum pernah dieksekusi pada database PostgreSQL hidup. Otoritas helper dan penegakan RLS adalah spesifikasi desain yang belum teruji di bawah beban konkurensi sesungguhnya.
2. **Larangan Rollout Mandiri:**
   - Draf `000004`–`000010` tetap berstatus draf lokal dan tidak boleh dieksekusi. Jangan pernah menjalankan migrasi runtime atau mendeploy ke staging/production tanpa persetujuan eksplisit pemilik proyek dan koordinasi OpenAI.
3. **Penyimpanan Pesan & Realtime:**
   - Halaman riwayat ini sengaja tidak mengaktifkan realtime channel obrolan live Supabase untuk mencegah pemborosan resource koneksi pada ruang arsip inaktif. Pengguna memperbarui riwayat menggunakan tombol *Perbarui* (manual refresh).
4. **Cakupan Pengujian Klien:**
   - Pengujian komponen klien memverifikasi struktur pohon elemen JSX, siklus hidup state/effects, dan penanganan event dengan mock; ini bukan pengujian browser berbasis WebDriver/Playwright, bukan bukti rendering visual CSS, dan bukan semantic typecheck keseluruhan proyek.
5. **Karakteristik Isolasi Snapshot Database:**
   - Pengecekan RPC lalu kueri riwayat berjalan dalam request terpisah. Statement-level RLS merupakan desain penegakan akhir; pencabutan peran mentor konkuren/snapshot isolation belum diuji di PostgreSQL. Ref klien tidak menjamin pencabutan instan atas pesan yang sudah diterima browser, cache atau salinan pengguna.
6. **Kompatibilitas dan pekerjaan tersisa:**
   - Source rute buyer baru menutup celah navigasi inactive-only secara lokal tanpa membuka hak kelas/live/BNSP. Alur Kelas Saya → Buka Riwayat Chat belum dibuktikan lewat browser/framework routing, locale negotiation atau dispatch Server Action nyata. Link entry lama tetap unprefixed sesuai pola buyer yang ada; URL en baru memiliki target login/back eksplisit, bukan klaim terjemahan UI lengkap.
   - Seluruh sesi sah boleh melihat shell, tetapi NULL/junior/order/video saja tidak menjadi otorisasi konten; RPC/session/RLS4C-3B tetap menentukan room. Akses aktif independen melalui LMS lama tidak diubah. Pembacaan action dapat mencatat own last_read_at, bukan mutasi pesan/room/identity.
   - Rilis aplikasi dan RPC/RLS harus kompatibel; aplikasi baru tanpa RPC akan gagal tertutup. Tidak ada DB-only/app-only rollout yang disarankan. DTO sertifikat/portfolio publik, consumer marketing tier/program, fixture terpadu dan runtime masih pending; jangan mengganti gagal RLS dengan raw elevated joins.
   - Tidak ada sertifikasi/pembersihan provenance room atau konten lama, freeze pesan pada waktu kelulusan, pagination/performance/rate-limit/retention, pengujian REST/JWT/SQL engine/concurrency, semantic typecheck/lint/build, atau rollout. Semua000004–000010 tetap draf; tidak membuat000011.
