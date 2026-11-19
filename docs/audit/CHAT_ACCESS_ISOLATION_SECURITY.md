# Fase 4C-3B — Isolasi Hak Akses Chat (Baca/Kirim/Daftar/Partisipan) & Direktori Kontak Mentor Kanonikal

## 1. Status, Otorisasi, dan Lingkup

**Status:** Diterima sebagai patch/draf **BACKEND lokal terbatas 4C-3B** setelah revisi coder dan review/verifikasi independen final OpenAI. Belum dieksekusi pada engine database mana pun, bukan seluruh chat aman dan bukan siap rollout. Navigasi UI pengguna inactive-only masih menjadi residual terpisah.
**Otorisasi/Atribusi:** Pengguna menyetujui kebijakan akses chat: enrollment tier kanonikal yang berstatus inaktif tetap diizinkan membaca histori obrolan kelas yang sah, namun dilarang mengirim pesan baru. Mentor wajib memiliki peran DB saat ini `users.role = 'mentor'` dan penugasan batch aktif (`batch_mentors`) untuk dapat membaca maupun menulis. Subagen `coder` mengimplementasikan draf migrasi SQL, server-only helper, modifikasi Server Actions, tes diagnostik SQL, tes struktural Python, dan tes eksekusi Node.js.
**Prinsip Keamanan Ketat:**
- Tidak ada koneksi database nyata, eksekusi SQL (termasuk engine lokal atau migrasi runtime), atau aplikasi/browser/server yang dijalankan.
- Tidak ada pembacaan file `.env`, kredensial, token, atau secret store.
- Tidak ada instalasi dependensi baru, pemanggilan jaringan, atau pengiriman email/notifikasi nyata.
- Tidak ada git commit, push, reset, clean, atau deployment.
- Snapshot awal melindungi 280 berkas (215 entri status Git saat itu). Dalam cakupan artefak source yang dilindungi: 6 artefak baru dan 4 berkas lama berubah (2 actions oleh coder, 2 checkpoint/prompt oleh OpenAI); 276 berkas lama lain identik dan tidak ada berkas hilang. Migrasi000001–000009, tes lama dan typo0-byte tetap utuh. Ini bukan manifest seluruh isi working tree: favicon/data JSON tracked yang tidak tercakup tetap clean menurut Git; terdapat pula cache Python `.pyc` untracked di luar manifest. Cache tersebut tidak dihitung sebagai artefak patch, tidak dibaca/dihapus, dan asal/waktunya tidak dibuktikan oleh snapshot ini.

## 2. Latar Belakang & Analisis Baseline

Berdasarkan audit skema baseline (`docs/staging/01_public_schema_baseline.sql`) dan implementasi fase 4C-3A:
1. **Analisis Akses Siswa Baseline:**
   - `src/app/(lms)/(dashboard)/siswa/messages/actions.ts`: Fungsi `getChatRooms` memfilter baris keikutsertaan membership milik sendiri (`chat_participants.user_id = userId`), bukan sembarang list global. Namun, fungsi `getRoomMessages(roomId)` dan `sendMessage(roomId, ...)` membuat elevated admin client (`@supabase/supabase-js`) secara langsung dengan service role key dan menerima `roomId` arbitrer tanpa memverifikasi keikutsertaan membership pemanggil.
2. **Analisis Akses Mentor Baseline:**
   - `src/app/(lms)/(dashboard)/mentor/messages/actions.ts`: Fungsi chat menggunakan session client, namun RLS baseline pada `public.messages` hanya mengandalkan pengecekan membership sederhana (`EXISTS (SELECT 1 FROM chat_participants WHERE ...)`). Karena policy `chat_participants` baseline adalah broad SELECT (`true`) dengan role `public`, membership masa lalu diperlakukan sebagai otoritas permanen tanpa memverifikasi kelayakan kelas kanonikal saat ini.
3. **Pemisahan Hak Baca vs Hak Tulis (Read vs Write):**
   - Siswa yang telah lulus atau berstatus inaktif (lulus, nonaktif, dsb.) diizinkan membaca histori percakapan kelas yang pernah diikutinya secara sah, namun tidak boleh lagi mengirimkan pesan baru ke grup atau lawan bicara. Baseline RLS tidak membedakan hak baca histori versus hak mutasi aktif.
4. **Analisis Direktori Kontak Mentor:**
   - `getAvailableStudentsForMentor`: Tidak memvalidasi kesesuaian identitas pemanggil dengan profil DB (`userProfile.id === userId`), tidak memverifikasi peran saat ini `users.role = 'mentor'`, tidak memfilter kepemilikan batch secara defensif, dan tidak menyaring tier enrollment kanonikal (`tier IS NULL` atau `junior` terbawa).

## 3. Keputusan Arsitektur & Spesifikasi Draf 000010

Draf migrasi `supabase/migrations/20261019000010_chat_access_isolation.sql`:

### A. Precheck Ketat & Lock Fail-Closed
- Memverifikasi PostgreSQL 17+ (`server_version_num >= 170000`).
- Memverifikasi hak eksekutor migrasi (`rolsuper OR rolbypassrls`).
- Mengunci tabel otoritatif (`batch_mentors`, `enrollments`) dan seluruh tabel chat (`chat_rooms`, `chat_participants`, `messages`) dengan `SHARE ROW EXCLUSIVE MODE NOWAIT` sebelum membaca metadata policy.
- Memeriksa enum `chat_room_type` tepat `ARRAY['direct', 'group']`.
- Memeriksa kolom, tipe data, dan nullability:
  - `chat_rooms`: 5 kolom matching baseline (`batch_id`, `created_at`, `id`, `name`, `type`).
  - `chat_participants`: 4 kolom matching baseline (`joined_at`, `last_read_at`, `room_id`, `user_id`).
  - `messages`: 5 kolom matching baseline (`content text NOT NULL`, `created_at timestamptz NULL`, `id uuid NOT NULL`, `room_id uuid NULL`, `sender_id uuid NULL`).
- Memeriksa Primary Key key columns: `chat_rooms_pkey` pada `[id]`, `chat_participants_pkey` pada `[room_id, user_id]`, `messages_pkey` pada `[id]`.
- Memeriksa 5 Foreign Key key mappings, delete cascade action (`confdeltype = 'c'`), dan status validasi (`convalidated = true`):
  - `chat_participants_room_id_fkey` (`room_id` -> `chat_rooms.id`)
  - `chat_participants_user_id_fkey` (`user_id` -> `users.id`)
  - `chat_rooms_batch_id_fkey` (`batch_id` -> `batches.id`)
  - `messages_room_id_fkey` (`room_id` -> `chat_rooms.id`)
  - `messages_sender_id_fkey` (`sender_id` -> `users.id`)
- Memeriksa nilai default tepercaya pada `public.messages`: evaluasi ekspresi default dijalankan di bawah `search_path = 'pg_catalog'` lokal tanpa memotong `public.` prefix. Kolom `id` harus ber-default `gen_random_uuid()` dan `created_at` ber-default `now()`. Shadow function di schema `public` secara eksplisit ditolak (`NOT LIKE '%public.%'`).
- Memeriksa prasyarat fondasi otoritas sebelumnya: `enrollments.tier` (000006), trigger guards 000003, 000005, 000006, 000007, 000009 (`guard_chat_participant_immutable_identity_trg`, tgtype 19), helper `app_is_admin()`, `app_is_assigned_mentor(uuid)`, dan `get_or_create_direct_chat_room(uuid)`.
- **Validasi Lengkap Blok Policy & Privilege Prasyarat:**
  - `batch_mentors`: Memeriksa tepat 4 policy dengan role `ARRAY['authenticated']::name[]`, permissiveness `PERMISSIVE`, commands, dan ekspresi kanonikal admin guard. Memeriksa batasan privilege mutasi anon/authenticated.
  - `enrollments`: Memeriksa tepat 4 policy dengan role `ARRAY['authenticated']::name[]`, permissiveness `PERMISSIVE`, commands, dan ekspresi scoped SELECT `enrollments_scoped_select` serta admin mutation guards. Memeriksa batasan privilege mutasi anon/authenticated.
  - `chat_rooms`: Memeriksa tepat 1 policy accepted 000009 (`Users can view rooms they are in`, `cmd = 'SELECT'`, `roles = ARRAY['public']::name[]`, dengan ekspresi keikutsertaan membership). Memeriksa batasan privilege 000009.
  - `chat_participants`: Memeriksa tepat 2 policy accepted 000009 (`Users can view all participants` SELECT public, dan `chat_participants_update_own_last_read` UPDATE authenticated dengan qual & with_check `auth.uid() IS NOT NULL AND user_id = auth.uid()`). Memeriksa batasan privilege 000009.
- Memeriksa tepat kedua baseline policy pada `messages` (`Users can read messages in their rooms` dan `Users can send messages to their rooms`, keduanya ber-role `public`) dan menolak jika ada policy tambahan atau ALL.
- Menolak replayed/partial helper `app_can_access_chat_room(uuid, boolean)`.
- Memeriksa role SQL aplikasi browser (`anon`, `authenticated`) tidak memiliki status superuser/bypassrls dan tidak mewarisi kepemilikan tabel chat.

### B. Helper STABLE SECURITY DEFINER `app_can_access_chat_room(uuid, boolean)`
- Fungsi `public.app_can_access_chat_room(p_room_id uuid, p_for_write boolean)` dengan `LANGUAGE plpgsql STABLE SECURITY DEFINER` dan `SET search_path = ''`.
- Identitas pemanggil diturunkan di dalam fungsi melalui `auth.uid()`; jika `v_caller_id IS NULL`, `p_room_id IS NULL`, atau `p_for_write IS NULL`, fungsi mengembalikan `false` fail-closed.
- **Pemeriksaan Keikutsertaan:** Pemanggil wajib memiliki baris keikutsertaan (existing membership) di `public.chat_participants` untuk room tersebut. Perlu dicatat tabel `chat_participants` tidak memiliki kolom status aktif terpisah.
- Kueri dilakukan langsung ke tabel internal di bawah konteks SECURITY DEFINER superuser/bypassrls untuk mencegah rekursi policy RLS.
- Tidak ada advisory lock baru yang diperkenalkan di dalam helper pembacaan ini; advisory lock pasangan pengguna pada draf 000009 tetap berlaku hanya saat pembuatan direct-room baru.
- Provenance metadata room dan konten lama tidak disertifikasi secara retroaktif, dan tidak ada penghapusan otomatis record lama.
- **Percabangan Direct Room (`cr.type = 'direct'`):**
  - Room direct wajib memiliki **tepat 2 partisipan unik**. Jika jumlah partisipan bukan 2 (misal cacat warisan lama 1 atau 3+ orang), akses ditolak (`false`) tanpa melakukan mutasi atau pembersihan otomatis data lama.
  - Mengidentifikasi lawan bicara (`v_other_id`).
  - *Mode Tulis (`p_for_write = true`):* Memerlukan enrollment aktif (`status = 'aktif'`) ber-tier kanonikal (`tier IN ('expert', 'complete', 'bootcamp')`):
    1. Peer-to-peer: Caller dan counterpart keduanya memiliki enrollment aktif ber-tier kanonikal pada batch yang sama.
    2. Siswa ke Mentor: Caller adalah siswa aktif tier kanonikal pada batch B, counterpart adalah mentor terdaftar pada batch B (`batch_mentors`) dengan peran DB saat ini `users.role = 'mentor'`.
    3. Mentor ke Siswa: Caller adalah mentor terdaftar pada batch B dengan peran DB saat ini `users.role = 'mentor'`, counterpart adalah siswa aktif tier kanonikal pada batch B.
  - *Mode Baca (`p_for_write = false`):* Memberikan izin baca histori kelas yang sah bagi alumni/siswa nonaktif:
    1. Peer-to-peer: Caller dan counterpart keduanya memiliki riwayat enrollment bertier kanonikal pada batch yang sama (status apa pun pada enum `enrollment_status`).
    2. Siswa ke Mentor: Caller memiliki riwayat enrollment tier kanonikal pada batch B, counterpart adalah mentor terdaftar pada batch B dengan peran saat ini `users.role = 'mentor'`.
    3. Mentor ke Siswa: Caller adalah mentor terdaftar pada batch B dengan peran saat ini `users.role = 'mentor'`, counterpart memiliki riwayat enrollment tier kanonikal pada batch B.
- **Percabangan Group Room (`cr.type = 'group'`):**
  - Room grup wajib memiliki `batch_id IS NOT NULL`. Jika NULL, akses ditolak.
  - *Mode Tulis (`p_for_write = true`):* Caller memiliki enrollment aktif (`status = 'aktif'`) ber-tier kanonikal pada batch room tersebut; ATAU caller adalah mentor yang ditugaskan pada batch room tersebut dengan `users.role = 'mentor'`.
  - *Mode Baca (`p_for_write = false`):* Caller memiliki enrollment ber-tier kanonikal pada batch room tersebut (status apa pun); ATAU caller adalah mentor yang ditugaskan pada batch room tersebut dengan `users.role = 'mentor'`.
- ACL Helper: Dicabut dari `PUBLIC` dan `anon`; diberikan izin `EXECUTE` kepada `authenticated` dan `service_role`.

### C. Pengetatan RLS & Penggantian Policy
1. `public.chat_rooms`:
   - Menghapus policy baseline `"Users can view rooms they are in"`.
   - Membuat `chat_rooms_authenticated_select` untuk `authenticated` dengan ekspresi `USING (public.app_can_access_chat_room(id, false))`.
2. `public.chat_participants`:
   - Menghapus policy baseline `"Users can view all participants"`.
   - Membuat `chat_participants_authenticated_select` untuk `authenticated` dengan ekspresi `USING (public.app_can_access_chat_room(room_id, false))`.
   - Menghapus policy UPDATE 000009 `chat_participants_update_own_last_read` dan menggantinya dengan policy yang mewajibkan hak baca room: `USING (auth.uid() IS NOT NULL AND user_id = auth.uid() AND public.app_can_access_chat_room(room_id, false))` dan `WITH CHECK` identik. Partisipan dengan hak baca histori tetap dapat menandai waktu baca (`last_read_at`).
3. `public.messages`:
   - Menghapus kedua policy baseline `"Users can read messages in their rooms"` dan `"Users can send messages to their rooms"`.
   - Membuat `messages_authenticated_select` untuk `authenticated` dengan ekspresi `USING (public.app_can_access_chat_room(room_id, false))`.
   - Membuat `messages_authenticated_insert` untuk `authenticated` dengan `WITH CHECK`:
     ```sql
     sender_id = auth.uid()
     AND public.app_can_access_chat_room(room_id, true)
     AND char_length(content) >= 1
     AND char_length(content) <= 10000
     AND btrim(content) <> ''::text
     ```
     *Nuansa Sanitasi:* PostgreSQL `btrim(text)` secara default hanya memotong spasi ASCII standar (ASCII SPACE `0x20`), BUKAN karakter TAB atau whitespace Unicode lainnya seperti yang ditangani oleh JavaScript `String.trim()`. Karakter ini berfungsi sebagai validasi panjang dan keberadaan karakter non-kosong, bukan sanitasi HTML umum. Terdapat pula perbedaan antara penghitungan panjang UTF-16 di JavaScript (`String.length`) dan `char_length` karakter Unicode di PostgreSQL.

### D. Hak Akses (Privileges) Tabel & Kolom
- Mencabut seluruh hak akses tabel dan kolom pada `public.messages` dari `PUBLIC`, `anon`, dan `authenticated`.
- Memberikan hak `SELECT` tabel kepada `authenticated`.
- Memberikan hak `INSERT` HANYA pada kolom yang diizinkan: `(room_id, sender_id, content)` kepada `authenticated`. Kolom `id` dan `created_at` wajib menggunakan default server (`gen_random_uuid()` dan `now()`).
- Melarang seluruh hak `UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` bagi `authenticated`.
- Mempertahankan hak penuh `service_role` (`SELECT, INSERT, UPDATE, DELETE`) untuk pemeliharaan.

## 4. Perubahan Kode Aplikasi

### A. Helper Internal `src/lib/chat-access.server.ts`
- Modul internal dengan `import 'server-only'` tanpa direktif `'use server'`.
- `verifyChatRoomAccessForSessionUser(roomId, forWrite)`: Memvalidasi `typeof forWrite === 'boolean'` secara ketat (menolak koersi nilai `null`/`undefined`/`string`), memvalidasi UUID room, memeriksa sesi, memanggil RPC sesi `app_can_access_chat_room`, dan hanya menerima `data === true && !error`.
- `getChatRoomsForSessionUser()`: Mengambil candidate rooms via session client, memeriksa RPC gerbang baca untuk setiap room kandidat sebelum mengambil preview/unread count/counterpart details. Mengisolasi pemrosesan per-room dengan `try ... catch` sehingga kegagalan satu room tidak menghapus hasil room independen yang sah. Jika kueri pesan terakhir menghasilkan `error` (termasuk skenario error+data), data pesan yang gagal dibuang (`safeLastMsg = null`) agar konten rahasia tidak bocor.
- `getRoomMessagesForSessionUser(roomId)`: Memvalidasi UUID room, memeriksa gerbang baca via RPC, mengambil pesan menggunakan session client, dan memperbarui `last_read_at`. Gagal tertutup jika kueri pesan menghasilkan error+data. Kegagalan opsional pada pembaruan `last_read_at` ditoleransi tanpa membatalkan pembacaan riwayat pesan yang sah.
- `sendMessageForSessionUser(roomId, content, onAuditLog)`:
  - Memvalidasi string konten murni (`typeof content === 'string'`, tanpa koersi `toString`), sanitasi `trim()`, batas panjang 1..10000 karakter.
  - Memeriksa gerbang tulis via RPC (`p_for_write = true`).
  - Menyisipkan pesan via session client dengan whitelist `{ room_id, sender_id: userId, content: trimmedContent }` dan meminta resi eksplisit `.select('id, room_id, sender_id').single()`.
  - Memverifikasi integritas resi (UUID valid, ID room cocok, sender ID cocok dengan sesi). Jika terjadi error pada insert (termasuk error+data) atau resi cacat, fungsi gagal tertutup secara generik tanpa retry otomatis.
  - Memperbarui `last_read_at` pengirim dan menjalankan callback audit logger (jika ada) HANYA setelah resi terkonfirmasi. Kegagalan audit log setelah commit tidak membatalkan status pengiriman (mencegah duplikasi pesan).
- `getAvailableStudentsForMentorSession()`:
  - Memeriksa kesesuaian identitas pemanggil dengan profil DB (`userProfile.id === userId`) dan peran database `users.role = 'mentor'`.
  - Mengambil batch mentor yang cocok dari `batch_mentors` dengan filter `mentor_id = userId`.
  - Mengambil enrollment aktif kanonikal (`tier IN ('expert', 'complete', 'bootcamp')`) via session client.
  - Melakukan validasi defensif terhadap hasil raw query: memastikan `e.batch_id` dan `e.user_id` adalah string UUID valid sebelum diproses; melewatkan baris cacat secara independen tanpa memutus pemrosesan kontak sah lainnya.
  - Memverifikasi `e.batch_id` ada dalam penugasan, status `'aktif'`, tier kanonikal, dan `u.id === e.user_id`.
  - Mengizinkan siswa dengan peran `users.role = null` selama memiliki enrollment kanonikal aktif yang valid.
  - Melakukan self-exclusion (jika mentor terdaftar di batch miliknya) dan deduplikasi siswa antar-batch.
  - Mengembalikan DTO minimal `{ id, name, email, avatar }` tanpa mengekspos kolom internal enrollment/users.

### B. Action Wrappers `siswa/messages/actions.ts` dan `mentor/messages/actions.ts`
- Menghapus elevated admin client (`@supabase/supabase-js`) dari ketiga fungsi chat siswa.
- Mengganti implementasi `getChatRooms`, `getRoomMessages`, dan `sendMessage` pada kedua modul dengan dynamic-import wrappers tipis ke `chat-access.server.ts`. Dynamic import memastikan pengujian lama (seperti `chat-membership-mutation-security.test.cjs` dan `enrollment-read-boundary.test.cjs`) tetap berjalan tanpa memerlukan update dependensi mock pada test suite lama.
- `mentor/messages/actions.ts` membungkus audit logger `logAction('mentor', 'Kirim Pesan', ...)` melalui callback aman setelah konfirmasi pengiriman pesan.
- Seluruh tipe ekspor (`ChatRoom`, `ChatMessage`), nama parameter, dan wrapper `createDirectMessageRoom` dipertahankan 100% BYTE/AST equivalent.
- `getAvailableUsersForStudent` pada siswa dipertahankan 100% utuh tanpa perubahan.
- Berkas `mentor/messages/actions.ts` mempertahankan CRLF line terminators secara konsisten.

## 5. Ringkasan Pengujian & Verifikasi Nyata

Seluruh pengujian dijalankan secara lokal di WSL tanpa jaringan atau koneksi database nyata:

1. **Pengujian Python Struktural SQL (`tests/verify_chat_access_isolation.py`):**
   - 11 pengujian memeriksa transaksi atomik BEGIN...COMMIT, precheck PG17+, lock 5 tabel NOWAIT, 5 FK constraints cascade delete convalidated, default `messages` (`gen_random_uuid()` & `now()`), validasi blok policy prasyarat lengkap per tabel yang diiris (`batch_mentors`, `enrollments`, `chat_rooms`, `chat_participants`, `messages`), logika STABLE SECURITY DEFINER helper, pemisahan cabang direct (simetri peer & mentor) dan group (batch isolation), pemisahan read vs write, penggantian policy RLS, privilege whitelist, 22 metrik diagnostik dengan per-row `bool_and(COALESCE(..., false))`, keutuhan 9 migrasi sebelumnya, dan struktur kode aplikasi.
   - **Hasil:** 11 lulus / 0 gagal.

2. **Pengujian Regresi Python Keseluruhan:**
   - Menjalankan 8 berkas verifikasi Python:
     * `verify_chat_access_isolation.py`: 11 pass
     * `verify_chat_membership_mutation_migration.py`: 10 pass
     * `verify_enrollment_read_isolation.py`: 12 pass
     * `verify_batch_mentor_mutation_migration.py`: 14 pass
     * `verify_explicit_enrollment_tier_migration.py`: 9 pass
     * `verify_enrollment_mutation_migration.py`: 10 pass
     * `verify_checkout_write_migration.py`: 8 pass
     * `verify_signup_migration.py`: 11 pass
   - **Total:** 85 pengujian Python lulus, exit code 0.

3. **Pengujian Unit & Mock TS Node.js (`tests/chat-access-isolation.test.cjs`):**
   - 35 pengujian terfokus dalam 6 suites:
     * SUITE 1: Validasi input, autentikasi fail-closed, dan isolasi error (10 tests).
     * SUITE 2: Batas penolakan RPC, strict boolean mode, dan gerbang keamanan pada action wrapper nyata (4 tests).
     * SUITE 3: Alur baca terotorisasi, resolusi counterpart direct, sorting descending, fallback profil, isolasi error+data preview, dan isolasi per-room thrown error (6 tests).
     * SUITE 4: Verifikasi penulisan send, integritas resi, penolakan insert error+data (assert 1 insert query & 0 mark/log), keberhasilan kirim meski mark-read thrown, dan pencegahan duplikasi retry (5 tests).
     * SUITE 5: Isolasi direktori kontak mentor, verifikasi caller-profile identity (`userProfile.id === userId`), penolakan error/throw sumber, ketahanan baris cacat (valid contact A dipertahankan bersama row malformed), student role NULL, dan minimal DTO (7 tests).
     * SUITE 6: Paritas ekspor aksi dan nol pemanggilan elevated client (3 tests).
   - **Hasil:** 35 lulus / 0 gagal.

4. **Pengujian Regresi Node.js Keseluruhan:**
   - Menjalankan 9 berkas pengujian Node.js:
     * `chat-membership-mutation-security.test.cjs`
     * `enrollment-read-boundary.test.cjs`
     * `admin-provisioning-security.test.cjs`
     * `checkout-write-security.test.cjs`
     * `enrollment-tier-action.test.cjs`
     * `marketing-security.test.cjs`
     * `tier-client-consumers.test.cjs`
     * `tier-fail-closed-security.test.cjs`
     * `chat-access-isolation.test.cjs` (baru)
   - **Total:** 306 pengujian lulus / 0 gagal / 0 skip (271 baseline + 35 baru), exit code 0.

5. **Verifikasi Transpilasi Sintaksis TS:**
   - Transpilasi 3 berkas aplikasi yang disentuh (`chat-access.server.ts`, `siswa/messages/actions.ts`, `mentor/messages/actions.ts`) menggunakan TypeScript Compiler API dengan hasil **0 diagnostic error**. Ini bukan semantic typecheck, lint, atau build.

### Penerimaan dan verifikasi independen koordinator

OpenAI mengulang seluruh 9 berkas Node dan 8 berkas Python di atas setelah koreksi final: **306 entri Node pass /0 fail /0 skip**, dengan 10 describe suites dihitung terpisah; **85 Python pass**, semua exit0. Ini mencakup 35 tes anak Node baru dalam 6 suites, bukan 35 ditambah suite sebagai tes baru. Hasil coder dan pengulangan independen cocok; tes hijau saja tidak menjadi dasar penerimaan. Dua putaran awal tetap ditolak setelah review source; kronologi 301/85,300/85,306/85 dan perbaikannya dicatat pada checkpoint.

- OpenAI mereview diff/AST dan mempertahankan creator3A/direktori siswa, mengulang syntax3TS0error, memeriksa 22 nama metrik unik serta source slice RLS semua3tabel, dan membandingkan snapshot awal. Tes token memakai pola `regexp_matches` SQL aktual yang diekstrak lalu SQL-literal-decoded, termasuk doubled quotes. Tidak ada SQL parsing/eksekusi.
- Seluruh implementasi dan koreksi aplikasi/SQL/tes tetap pekerjaan `coder-4c3b-chat-access` model `nine-router/pi`; OpenAI tidak mengedit source aplikasi/SQL/tes, hanya review/retest dan dokumentasi penerimaan. Tidak ada agen aktif.
- Logs: `/tmp/e17-4c3b-final-node.log`, `/tmp/e17-4c3b-final-python.log`, `/tmp/e17-4c3b-final-ts-review.log`. Snapshot `/tmp/e17-4c3b-before.alhl_z63`; jika `/tmp` hilang, lanjut dari artefak repo, jangan replay patch/migrasi.
- SHA-256 draf000010: `a90d2e14f21ceef8a22623b393f3ec37a38303530941a3f0a47dad46802b1517`.
- SHA-256 diagnostik22metrik: `ca465ceb8c1a632c847d416e9984366c0a166c3c3ed706a232cf4d08aba07437`.
- SHA-256 helper: `d96ad1f421fa05974fc41bc5b4ba55ad588fbbc4eef78d7bff976baa3e52bbc1`.
- Semua hasil hanya lokal/offline: bukan runtime PostgreSQL/RLS/REST/JWT/browser/concurrency, semantic typecheck/lint/build, bukti live database, atau izin rollout. Tidak ada klaim whole-tree `git diff --check` bersih; CRLF mentor dipertahankan.

## 6. Matriks Target Pengujian Runtime Staging (Belum Dijalankan)

Tabel berikut adalah target skenario pengujian runtime database staging PostgreSQL 17+ di masa mendatang, **bukan bukti eksekusi yang telah dijalankan**. Selain kasus penolakan membership, subjek diasumsikan memiliki own membership yang cocok; relasi kelas tetap diperiksa terpisah. Izin kirim direct oleh mentor juga memerlukan counterpart enrollment kanonikal aktif, bukan hak mengirim ke seluruh pengguna batch tanpa membership:

| Target Skenario | Subjek / Peran | Aksi Target | Ekspektasi Keamanan & RLS |
|---|---|---|---|
| Historical Read | Siswa status `nonaktif` / `lulus` (tier kanonikal) | SELECT messages di room lama | PASS: Histori percakapan kelas sah dapat dibaca |
| Inactive Write Denial | Siswa status `nonaktif` / `lulus` | INSERT messages di room lama | FAIL / REJECT (RLS WITH CHECK menolak kirim pesan baru) |
| Active Write Allowed | Siswa status `aktif` (tier kanonikal) | INSERT messages di room kelas | PASS: Pesan tersimpan dengan sender_id terikat |
| Group Batch Isolation | Siswa batch A | SELECT/INSERT room batch B | FAIL / REJECT (Akses ditolak pada batch asing) |
| Malformed Direct (3+) | Pengguna terdaftar di direct room cacat (3 orang) | SELECT / INSERT | FAIL / REJECT (Deny tanpa cleanup atau mutasi data) |
| Active Mentor Read/Write | Current-role mentor terassign batch B, own membership, counterpart direct kanonikal aktif | SELECT / INSERT direct & group batch B | PASS hanya pada room yang memenuhi membership dan relasi tersebut |
| Revoked Mentor Role | Akun penugasan ada di `batch_mentors`, tapi `role != 'mentor'`, dan akun TIDAK memiliki enrollment kanonikal independen pada batch tersebut | SELECT / INSERT | FAIL / REJECT (Otoritas mentor gugur; jika memiliki enrollment kanonikal independen tetap dapat mengakses sesuai statusnya) |
| Anonymous Access | Token anon / publik | SELECT / INSERT messages & rooms | FAIL / REJECT (Akses tabel/kolom dicabut) |
| REST Spoof Sender | Pengguna login A mengirim payload `{ sender_id: B }` | INSERT messages via REST | FAIL / REJECT (Policy mewajibkan `sender_id = auth.uid()`) |
| Column ACL Bypass | Pengguna authenticated mengirim `id` atau `created_at` kustom | INSERT messages (id, created_at) | FAIL / REJECT (Hak INSERT kolom selain room_id, sender_id, content dicabut) |
| Zero-Row Denied Mark | Pengguna menandai `last_read_at` di room terlarang | UPDATE chat_participants | 0 baris ter-update (RLS menolak room tanpa hak baca) |
| Concurrency & Revocation | Penarikan peran mentor konkuren saat transaksi aktif | Multi-statement execution | Bergantung snapshot isolation PostgreSQL; perlu diuji, belum dijalankan |

## 7. Batasan & Risiko Residual

1. **Belum Ada Bukti Runtime Database PostgreSQL:**
   - Seluruh pengujian adalah simulasi terisolasi dan analisis statis offline. Migrasi `000010` belum pernah dijalankan pada PostgreSQL nyata. Performa subquery RLS dan konkurensi multi-user belum teruji di engine sesungguhnya.
2. **Snapshot Isolation & Multi-Statement Race:**
   - Pengecekan gerbang otorisasi via RPC yang diikuti dengan query pesan/insert berjalan dalam dua request roundtrip terpisah. Statement-level RLS di PostgreSQL bertindak sebagai otoritas penegakan akhir, namun pencabutan peran mentor konkuren di antara RPC check dan statement execution tetap merupakan karakteristik level isolasi snapshot default PostgreSQL.
3. **Resi Pengiriman Pesan & Komit yang Tidak Pasti (Uncertain Commits):**
   - Jika koneksi jaringan terputus setelah PostgreSQL melakukan commit INSERT namun sebelum resi diterima oleh server Next.js, Server Action akan mengembalikan generic error `{ success: false }`. Tindakan ini sengaja tidak melakukan retry otomatis untuk mencegah duplikasi pesan, namun dapat memicu pengguna mengirim ulang pesan yang sebenarnya sudah tersimpan.
4. **Fitur Non-Chat Tersisa:**
   - Akses nested enrollment pada verifikasi publik sertifikat (`src/app/verify/[certId]/page.tsx`) dan portofolio publik (`portfolio/[username]/page.tsx`) belum diaudit atau diselesaikan pada tahap ini.
5. **Kebutuhan Rilis Terkoordinasi:**
   - Penerapan draf migrasi database tanpa rilis aplikasi baru: bypass service-role lama pada siswa TETAP ADA (retained) dan tetap tidak aman hingga aplikasi baru yang menggunakan session client dirilis. Sebaliknya, jika aplikasi baru dirilis sebelum migrasi diterapkan di database, kueri chat aplikasi akan gagal tertutup (fail-closed) karena RPC belum tersedia. Penerapan keduanya memerlukan rilis terkoordinasi dan persetujuan terpisah dari pemilik proyek; jangan pernah merekomendasikan eksekusi draf 000004–000010 secara sepihak.
6. **Batasan Realtime, Stale Cache & Retensi:**
   - Tahap ini tidak mengubah konfigurasi realtime subscription Supabase, tidak menambahkan rate limiting, tidak mengatur retensi pesan, dan tidak memperbaiki potensi stale cache di antarmuka pengguna (UI).
7. **Kompatibilitas Navigasi UI Pengguna Hanya-Inaktif (LMS Layout):**
   - Berdasarkan pembacaan kode sumber (`src/app/(lms)/layout.tsx` baris 135–220), tata letak LMS memverifikasi enrollment aktif bertier kanonikal, lalu video aktif; jika keduanya tidak ada, pengguna dialihkan (redirect) ke `/pembeli/kelas-saya`. Akibatnya, pengguna yang hanya memiliki riwayat enrollment kanonikal inaktif (tanpa enrollment aktif independen atau video aktif) saat ini tidak dapat mengakses antarmuka navigasi obrolan LMS untuk membaca riwayat, meskipun kebijakan backend RLS baru telah mengizinkannya. Ini merupakan inferensi level kode sumber (bukan bukti browser runtime). Tahap 4C-3B secara ketat mengimplementasikan aturan backend baca-vs-kirim dan tidak memperluas lingkup ke navigasi riwayat inaktif penuh. Penyesuaian navigasi read-only terbatas di kemudian hari TIDAK BOLEH memulihkan kemampuan kelas/live session/BNSP untuk enrollment inaktif atau memperlemah gerbang tier kanonikal. Tidak ada kode layout/UI yang diubah pada tahap ini.
