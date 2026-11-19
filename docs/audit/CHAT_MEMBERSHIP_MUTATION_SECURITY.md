# Fase 4C-3A — Fondasi Keamanan Mutasi Chat Membership & Pembuatan Direct-Room Kompatibel

## 1. Status, Otorisasi, dan Lingkup

**Status:** Diterima sebagai patch/draf lokal terbatas 4C-3A setelah revisi coder dan review/verifikasi independen OpenAI. Seluruhnya offline, bukan siap rollout dan BELUM dieksekusi di database runtime mana pun.
**Otorisasi/atribusi:** Pengguna menyetujui lingkup 4C-3A dan meminta coding melalui coder. `coder-4c3a-chat-membership` dengan model `nine-router/pi` mengimplementasikan dan merevisi seluruh source aplikasi/SQL/tes. OpenAI memberi arahan revisi, mereview, mengulang pengujian secara independen, serta memperbarui dokumen/checkpoint/prompt; **tidak melakukan koreksi kode aplikasi langsung**. Tidak ada perubahan provider atau takeover.
**Prinsip Keamanan Ketat:**
- Tidak ada koneksi database nyata, eksekusi SQL (termasuk engine lokal), migrasi, atau aplikasi/browser/server yang dijalankan.
- Tidak ada pembacaan file `.env`, file rahasia, kredensial, atau auth store.
- Tidak ada instalasi dependensi, pemanggilan jaringan, pengiriman email/notifikasi nyata.
- Tidak ada commit, push, reset, clean, atau deployment.
- Seluruh 256 entri uncommitted working tree pengguna sebelumnya tetap dilindungi seutuhnya.
- Berkas migrasi 000004–000008 dan draf baru `20261019000009_chat_membership_mutation_security.sql` berstatus DRAF LOKAL; bukan instruksi rollout atau siap jalan.

## 2. Latar Belakang & Analisis Baseline

Pada baseline skema chat (`docs/staging/01_public_schema_baseline.sql` / `20260914150000_add_chat_tables.sql`):
1. **Hak Akses & Policy Mutasi Baseline:**
   - Tabel `public.chat_rooms` memiliki policy INSERT `"Users can create rooms"` dengan syarat `(auth.uid() IS NOT NULL)` dan policy SELECT `"Users can view rooms they are in"`. Kedua policy dibuat tanpa klausa `TO`, sehingga `pg_policies.roles = ARRAY['public']::name[]`.
   - Tabel `public.chat_participants` memiliki policy INSERT `"Users can add themselves to rooms (via server)"` `(auth.uid() IS NOT NULL)`, policy UPDATE `"Users can update their own last_read_at"` `(user_id = auth.uid())` tanpa `WITH CHECK` (bernilai NULL pada metadata), dan policy SELECT `"Users can view all participants"` `(true)`. Ketiganya juga memiliki `roles = ARRAY['public']::name[]`.
   - Seluruh izin DML (`ALL`) pada kedua tabel diberikan kepada `anon` dan `authenticated`.
2. **Kelemahan Penulisan Aplikasi Lama:**
   - `src/app/(lms)/(dashboard)/siswa/messages/actions.ts`: Fungsi `createDirectMessageRoom` membuat elevated Supabase admin client (service role) dan melakukan INSERT ke `chat_rooms` serta `chat_participants` tanpa memverifikasi kewenangan relasi siswa-mentor/teman sekelas; kegagalan penyisipan partisipan diabaikan.
   - `src/app/(lms)/(dashboard)/mentor/messages/actions.ts`: Fungsi `createDirectMessageRoom` memanggil RPC `get_direct_room_id` yang absen dari baseline yang direview (hasil panggilannya diabaikan), lalu fallback ke pembacaan session dan INSERT session DML langsung dengan error partisipan diabaikan.
3. **Risiko Integritas Percakapan Langsung (Direct Room):**
   - Dua pengguna yang memicu pembuatan room secara konkuren dapat menghasilkan duplikasi room langsung ganda.
   - Tidak ada validasi jumlah partisipan eksak (hanya 2 partisipan) pada penemuan kembali room langsung yang ada.

## 3. Keputusan Arsitektur & Spesifikasi Draf 000009

Draf migrasi `supabase/migrations/20261019000009_chat_membership_mutation_security.sql`:

### A. Precheck Ketat & Lock Fail-Closed
- Memeriksa PostgreSQL 17+ (`server_version_num >= 170000`).
- Memeriksa hak pembuat fungsi/eksekutor migrasi (`rolsuper OR rolbypassrls`).
- Mengunci tabel otoritatif (`batch_mentors`, `enrollments`) dan chat (`chat_rooms`, `chat_participants`) dengan `SHARE ROW EXCLUSIVE MODE NOWAIT` sebelum membaca metadata policy.
- Memeriksa keberadaan label enum `chat_room_type` tepat `ARRAY['direct', 'group']`.
- Memeriksa keberadaan kolom eksak, tipe data, dan nullability:
  - `chat_rooms`: 5 kolom matching baseline (`batch_id uuid`, `created_at timestamptz NOT NULL = false`, `id uuid NOT NULL`, `name text`, `type chat_room_type NOT NULL`).
  - `chat_participants`: 4 kolom matching baseline (`joined_at timestamptz NOT NULL = false`, `last_read_at timestamptz NOT NULL = false`, `room_id uuid NOT NULL`, `user_id uuid NOT NULL`).
- Memeriksa primary key key columns: `chat_rooms_pkey` pada `[id]` dan `chat_participants_pkey` pada `[room_id, user_id]`.
- Memeriksa foreign key mapping sumber dan target, aksi cascade (`confdeltype = 'c'`), dan status validasi (`convalidated = true`):
  - `chat_participants_room_id_fkey` (`room_id` -> `chat_rooms.id`)
  - `chat_participants_user_id_fkey` (`user_id` -> `users.id`)
  - `chat_rooms_batch_id_fkey` (`batch_id` -> `batches.id`)
- Memeriksa prasyarat fondasi otoritas sebelumnya: `enrollments.tier` (000006), guard role pengguna (000003), guard mutasi enrollment (000005), guard mutasi batch mentor (000007), helper mentor terassign (000008).
- **Validasi Eksak Mutasi Otoritas Terdahulu:**
  - `batch_mentors`: Memeriksa tepat 4 policy dengan role `ARRAY['authenticated']::name[]`, permissiveness `PERMISSIVE`, command yang sesuai, qual NULL pada INSERT, with_check NULL pada DELETE, dan ekspresi guard `auth.uid IS NOT NULL AND app_is_admin()`, serta SELECT dengan `app_is_lms_member()`.
  - `enrollments`: Memeriksa tepat 4 policy mutasi admin dan policy scoped SELECT `enrollments_scoped_select` dari 000008 (`roles = authenticated`, `cmd = SELECT`, `permissive = PERMISSIVE`, `with_check IS NULL`, ekspresi mencakup `user_id = auth.uid() OR app_is_admin() OR app_is_assigned_mentor(batch_id)`), menolak broad SELECT.
- Menolak eksekusi ulang atau state parsial (`to_regprocedure('public.get_or_create_direct_chat_room(uuid)') IS NOT NULL` atau `guard_chat_participant_immutable_identity`).
- Memeriksa tepat kelima policy baseline dengan role `ARRAY['public']::name[]`, command, dan ekspresi kanonikalnya.
- Menolak jika ada trigger non-internal tambahan pada tabel chat.
- Memeriksa role SQL aplikasi browser (`anon`, `authenticated`) tidak memiliki status superuser/bypassrls dan tidak mewarisi kepemilikan tabel chat atau authoritative tables.

### B. Pencabutan Izin & Pengetatan RLS
- Mencabut seluruh izin tabel (`REVOKE ALL`) pada `public.chat_rooms` dan `public.chat_participants` dari `PUBLIC`, `anon`, dan `authenticated`.
- Memberikan izin `SELECT` tabel kepada `authenticated` demi kompatibilitas pembacaan pesan dan identifikasi keikutsertaan room.
- Mencabut seluruh izin kolom (`REVOKE ALL (col)`) dari `PUBLIC`, `anon`, dan `authenticated` pada seluruh kolom kedua tabel.
- Memberikan HANYA izin `UPDATE (last_read_at)` kepada `authenticated` pada tabel `chat_participants`. Seluruh kolom lain (`room_id`, `user_id`, `joined_at`) tidak dapat di-update oleh browser.
- Menghapus policy INSERT longgar baseline:
  - `"Users can create rooms"` pada `chat_rooms`.
  - `"Users can add themselves to rooms (via server)"` pada `chat_participants`.
- Menghapus policy UPDATE lama `"Users can update their own last_read_at"` dan menggantikannya dengan `chat_participants_update_own_last_read` untuk `authenticated` dengan ekspresi `USING` dan `WITH CHECK` identik: `(auth.uid() IS NOT NULL AND user_id = auth.uid())`.
- Mempertahankan policy SELECT baseline dengan role `public` (`"Users can view rooms they are in"` dan `"Users can view all participants"`).
- Memasang trigger `guard_chat_participant_immutable_identity_trg` (`BEFORE UPDATE FOR EACH ROW`, `tgtype = 19`, security invoker) yang menolak mutasi kolom identitas (`room_id`, `user_id`, `joined_at`) untuk **SEMUA** pemanggil termasuk maintenance (`42501`). Identitas partisipan bersifat immutable; semantik pemeliharaan adalah DELETE + INSERT baru.
- Mempertahankan akses pemeliharaan tepercaya untuk `service_role` (`SELECT, INSERT, UPDATE, DELETE`).

### C. RPC `get_or_create_direct_chat_room(uuid)`
- Fungsi `SECURITY DEFINER` dengan `SET search_path = ''` dan kualifikasi skema penuh (`public.*`, `pg_catalog.*`).
- Identitas pemanggil diturunkan di dalam fungsi melalui `auth.uid()`; pemanggilan tanpa sesi/UID ditolak fail-closed (`42501`).
- Argumen target diperiksa: tidak boleh NULL dan tidak boleh sama dengan ID pemanggil (`22023`).
- Kedua profil pengguna harus terdaftar pada `public.users` (`P0002`).
- **Serialisasi Konkuren Terurut:**
  - Mengambil transaction-level advisory lock berbasis pasangan ID terurut `pg_catalog.pg_advisory_xact_lock(hashtext(min), hashtext(max))` sebelum query evaluasi kelayakan kontak.
  - *Batasan Konkurensi:* Advisory lock ini **hanya** menserialisasi eksekusi RPC untuk **pasangan pengguna yang sama** guna mencegah pembuatan room ganda. Lock ini **tidak** mengunci mutasi tabel `enrollments`, `users.role`, atau `batch_mentors` oleh transaksi lain. Race condition pencabutan hak oleh transaksi pemeliharaan lain serta perilaku snapshot level isolasi tetap merupakan residual yang tercatat.
- **Otorisasi Kontak Kelas Simetris (Canonical Class Contact Authority):**
  1. *Peer-to-Peer:* Pemanggil dan lawan bicara keduanya memiliki enrollment aktif (`status = 'aktif'`) dengan tier kanonikal eksplisit (`tier IN ('expert', 'complete', 'bootcamp')`) pada batch yang sama.
  2. *Siswa ke Mentor:* Pemanggil adalah siswa dengan enrollment aktif tier kanonikal pada batch B, dan lawan bicara adalah mentor yang ditugaskan pada batch B (`batch_mentors`) dengan peran DB saat ini `users.role = 'mentor'`.
  3. *Mentor ke Siswa:* Pemanggil adalah mentor yang ditugaskan pada batch B (`batch_mentors`) dengan peran DB saat ini `users.role = 'mentor'`, dan lawan bicara adalah siswa dengan enrollment aktif tier kanonikal pada batch B.
  - Tanpa bypass universal admin LMS, tanpa universal mentor-mentor chat, tanpa inferensi video junior/checkout.
- **Recheck Eksak & Pembuatan Atomik:**
  - Memeriksa ulang keberadaan room direct yang memiliki **tepat 2 partisipan** yang cocok (`HAVING count(*) = 2 AND bool_and(user_id IN (caller, counterpart))`). Room dengan partisipan cacat (misal 3+ orang) diabaikan.
  - Jika belum ada, menyisipkan `chat_rooms` baru (`type = 'direct'`) dan menyisipkan tepat 2 partisipan ke `chat_participants` dalam satu transaksi atomik menggunakan `pg_catalog.gen_random_uuid()` dan `pg_catalog.now()`.
- ACL fungsi: Dicabut dari `PUBLIC`, `anon`, dan diberikan `EXECUTE` kepada `authenticated` dan `service_role`.

## 4. Perubahan Kode Aplikasi

### A. Helper Internal `src/lib/chat-membership.server.ts`
- Modul internal dengan `import 'server-only'` tanpa direktif `'use server'`.
- Dibungkus dalam blok `try ... catch` menyeluruh untuk memastikan error SDK/auth/RPC yang terlempar ditangkap dan dikembalikan sebagai safe error DTO `{ error: 'Gagal membuat ruang pesan' }` tanpa membocorkan pesan exception internal atau melakukan retry otomatis.
- Memvalidasi dan menormalisasi format UUID pemanggil (`authData.user.id`) dan target (`counterpartId`) ke huruf kecil.
- Menolak pemanggil unauthenticated atau auth error fail-closed.
- Menolak percakapan dengan diri sendiri (`callerId === targetUserId`).
- Memanggil RPC sesi: `supabase.rpc('get_or_create_direct_chat_room', { p_counterpart_id: targetUserId })`.
- Memvalidasi hasil scalar UUID kembalian secara ketat: menolak error, error+data, data NULL, non-string, atau malformed UUID.
- Mengembalikan DTO UI bersih `{ roomId: string }`.

### B. Action Wrapper `siswa/messages/actions.ts`
- Menggantikan fungsi `createDirectMessageRoom(otherUserId: string)` dengan memanggil helper internal via dynamic import.
- Menjaga nama parameter `otherUserId` dan bentuk DTO kembalian `{ roomId?: string, error?: string }` untuk kompatibilitas UI.
- **Fungsi `getAvailableUsersForStudent` dan fungsi chat lainnya dipertahankan 100% utuh.**

### C. Action Wrapper `mentor/messages/actions.ts`
- Menggantikan fungsi `createDirectMessageRoom(studentId: string)` dengan memanggil helper internal via dynamic import.
- Menghapus pemanggilan RPC `get_direct_room_id` dan penulisan DML session langsung yang tidak aman.
- Menjaga nama parameter `studentId` dan bentuk DTO kembalian `{ roomId?: string, error?: string }`.
- Seluruh fungsi lain (`getChatRooms`, `getRoomMessages`, `sendMessage`, `getAvailableStudentsForMentor`) dipertahankan.

## 5. Inventaris Call Sites

Pemeriksaan `rg "createDirectMessageRoom" src/` mengonfirmasi pemanggilan hanya pada:
1. `src/app/(lms)/(dashboard)/siswa/messages/page.tsx` (baris 6 dan 137): memanggil `createDirectMessageRoom(mentorId)`
2. `src/app/(lms)/(dashboard)/mentor/messages/page.tsx` (baris 6 dan 137): memanggil `createDirectMessageRoom(studentId)`

Bentuk kontrak DTO `{ roomId?: string, error?: string }` dipertahankan (*shape preserved only*). Ini bukan klaim pembuktian runtime bahwa kedua halaman berfungsi tanpa bug di browser, melainkan jaminan kompatibilitas kontrak tipe dan respon.

## 6. Rencana Rollout & Kompatibilitas Rilis

**Peringatan Kompatibilitas:**
- Jika draf migrasi `20261019000009` diterapkan di database sebelum kode aplikasi baru dideploy, penulisan direct message lama oleh mentor (yang memakai direct INSERT via session) akan gagal karena izin INSERT telah dicabut.
- Sebaliknya, jika kode aplikasi baru dideploy sebelum migrasi dijalankan, pemanggilan RPC `get_or_create_direct_chat_room` akan gagal (fungsi belum ada).
- **Rencana Rilis Terkoordinasi:**
  1. Pengujian database internal dan fixture pada lingkungan staging terisolasi.
  2. Penerapan migrasi skema dan deployment build aplikasi dilakukan secara terkoordinasi dalam satu jendela rilis pemeliharaan (*maintenance window*).
  3. Jangan langsung menerapkan draf 000009 atau mendeploy aplikasi saat ini tanpa persetujuan rollout terpisah.

## 7. Diagnostik Target dan Pengujian Offline yang Dijalankan

### A. Diagnostik SQL Read-Only — BELUM dieksekusi
- File: `docs/audit/verify_chat_membership_mutation_security.sql`
- Karakteristik: Tepat **1 pernyataan tunggal read-only** dengan CTE `WITH checks`, memeriksa **15 metrik unik**.
- Menggunakan catalog-gated lookups via `pg_attribute.attnum` dan array nama kolom eksak (`array_agg(a.attname ORDER BY ...)`), bukan nama kolom literal pada `has_column_privilege`. Desain ini merupakan target keamanan kode sumber offline untuk mencegah exception saat objek hilang, bukan bukti eksekusi langsung pada server database live.
- Trigger `guard_chat_participant_immutable_identity_trg` diverifikasi memiliki `tgtype = 19` (BEFORE UPDATE ROW) dengan binding eksplisit ke fungsi guard.

### B. Pengujian Struktural Python
- File: `tests/verify_chat_membership_mutation_migration.py` (10 tes lulus).
- Menjalankan 7 suite pengujian Python:
  ```sh
  python3 tests/verify_chat_membership_mutation_migration.py
  python3 tests/verify_enrollment_read_isolation.py
  python3 tests/verify_batch_mentor_mutation_migration.py
  python3 tests/verify_explicit_enrollment_tier_migration.py
  python3 tests/verify_enrollment_mutation_migration.py
  python3 tests/verify_checkout_write_migration.py
  python3 tests/verify_signup_migration.py
  ```
- **Hasil:** **74 tes Python lulus / 0 gagal**, seluruh perintah exit code 0.
- Hash SHA-256 seluruh 8 migrasi keamanan sebelumnya (000001–000008) dan berkas typo 0-byte terbukti identik.

### C. Pengujian Runtime Node (Mock Terisolasi)
- File: `tests/chat-membership-mutation-security.test.cjs` (23 subtest lulus pada 4 suite).
- Menjalankan 8 berkas pengujian Node:
  ```sh
  node --test tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs tests/enrollment-tier-action.test.cjs tests/tier-fail-closed-security.test.cjs tests/tier-client-consumers.test.cjs tests/enrollment-read-boundary.test.cjs tests/chat-membership-mutation-security.test.cjs
  ```
- **Hasil:** **271 entri runner Node lulus / 0 gagal / 0 skip** (248 baseline + 23 baru), exit code 0.
- Transpilasi sintaks TypeScript: 0 error transpilasi pada 3 berkas (`src/lib/chat-membership.server.ts`, `siswa/messages/actions.ts`, `mentor/messages/actions.ts`).

### D. Verifikasi Independen Final OpenAI dan Integritas Diff
- OpenAI mengulang seluruh perintah B/C di atas setelah revisi final: **271 entri Node pass /0 fail /0 skip**, empat describe suite baru dihitung terpisah oleh runner; **74 Python pass** (10+12+14+9+10+8+11), semua exit0. Transpilasi tiga TS 0 syntax errors. Ini bukan semantic typecheck/lint/build atau SQL parser/engine, PostgreSQL/RLS/REST/JWT/browser/concurrency proof.
- AST statement/function comparison terhadap snapshot memastikan di dua actions lama hanya `createDirectMessageRoom` berubah; impor dinamis di dalam wrapper, direktori siswa/fungsi lain tidak diubah.
- Snapshot `/tmp/e17-4c3a-before.8ttwb_zi`: 275 berkas. Verifikasi final tepat enam berkas baru dan empat berkas lama berubah (dua actions + checkpoint/prompt); 271 berkas lama lain identik, tidak ada yang hilang. Migrasi000001–000008, tes/schema/fixture lama dan typo0-byte terjaga. Bukan perbandingan HEAD saja; pekerjaan pengguna sebelumnya dipertahankan.
- Review menolak hasil awal meski tes hijau, lalu meminta coder memperbaiki baseline PUBLIC-policy role, authenticated column ACL, exact schema/policies/prerequisite guards, diagnostic rename/missing-column false PASS, binding trigger dan bitmask19, serta klaim concurrency/hitungan dokumen. Acceptance lokal diberikan setelah memeriksa source revisi, bukan hanya laporan coder.
- `git diff --check` terhadap HEAD memberi peringatan CRLF/trailing-whitespace pada file mentor; ini **bukan** hasil bersih. Snapshot mentor sudah menggunakan CRLF (319 baris sebelum,266 sesudah creator dipendekkan); pemeriksaan diff terfokus setelah interpretasi CRLF memastikan baris action baru tidak menambah spasi/tab akhir. Format lama sengaja tidak dinormalisasi agar pekerjaan pengguna tidak tersentuh.
- Log independen: `/tmp/e17-4c3a-final-node.log`, `/tmp/e17-4c3a-final-python.log`, `/tmp/e17-4c3a-final-ts-review.log`. Jika `/tmp` hilang, lanjut dari artefak repo/checkpoint/checksum; jangan ulang patch selesai.
- SHA-256 draf000009: `4b7b441ed6ff86454a6ed788745e1d3de0998265da7a92e0b68abaa005fd4b31`.
- SHA-256 diagnostik: `569da6b0e0a6c077021cdd6a37a702881f0a837a61370d92cd58cc7217ff8e68`.

## 8. Residual & Batasan yang Belum Diselesaikan (Pending 4C-3B)

1. **Pembacaan dan Pengiriman Pesan Masih Terbuka (Elevated):**
   - Fungsi `getRoomMessages(roomId)` dan `sendMessage(roomId, content)` pada file pesan siswa masih menggunakan elevated admin client tanpa verifikasi membership pemanggil pada room tersebut. Hardening pembacaan/pengiriman pesan adalah lingkup fase **4C-3B**.
2. **Policy SELECT `chat_participants` Masih Bersifat Luas:**
   - Policy SELECT `"Users can view all participants"` pada `chat_participants` (`USING (true)`) dengan role `public` sengaja dipertahankan demi kompatibilitas join kueri room dan pesan saat ini. Ini adalah residual yang tercatat, bukan klaim isolasi penuh.
3. **Penyaringan Direktori Kontak Mentor:**
   - Direktori `getAvailableStudentsForMentor` pada mentor actions masih membaca session enrollments tanpa validasi canonical tier siswa. Pengetatan direktori mentor dijadwalkan pada 4C-3B.
4. **Data Riwayat dan Room Lama:**
   - Room yang dibuat sebelum migrasi ini tidak otomatis divalidasi atau dibersihkan. Jika ada room lama yang memiliki 3+ partisipan atau partisipan tanpa hubungan kelas yang sah, room tersebut tidak dihapus secara otomatis.
5. **Ketiadaan Bukti Runtime Database & Konkurensi Mutlak:**
   - Seluruh pengujian adalah mock Node dan analisis leksikal Python. Tidak ada klaim bahwa konkurensi database atau transaksi atomik telah terbukti secara runtime pada PostgreSQL staging.
