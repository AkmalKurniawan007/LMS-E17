# Chat batch otomatis + izin chat yang aman

Status: rancangan, menunggu persetujuan pengguna (pengguna sudah meminta "mulai sekarang": grup otomatis per batch, anggota otomatis, keamanan chat).

## Masalah (fakta Produksi, baca-saja 3 Des)
- Aplikasi (`src/lib/chat-access.server.ts`, `chat-membership.server.ts`) memanggil RPC `app_can_access_chat_room(uuid, boolean)` dan `get_or_create_direct_chat_room(uuid)`. **Keduanya tidak ada di Produksi** (draf `20261019000009/10` tidak pernah dipasang) → semua ruang chat ditolak (gagal tertutup); pesan terakhir 8 Okt.
- Tidak ada pembuatan ruang grup otomatis: 4 dari 11 batch tanpa ruang grup (termasuk batch Desember). Tidak ada trigger pada `batches`/`batch_mentors`/`chat_*`.
- Kebijakan chat Produksi masih versi awal dan longgar: `chat_participants` INSERT untuk siapa pun yang login (tanpa syarat diri sendiri), SELECT semua peserta; `chat_rooms` INSERT siapa pun; pesan berdasarkan keanggotaan peserta.
- Tabel: `chat_rooms(id, type enum direct|group, name, batch_id FK batches ON DELETE CASCADE, created_at)`, `chat_participants(room_id, user_id, joined_at, last_read_at; PK room_id+user_id)`, `messages(id, room_id, sender_id, content NOT NULL, created_at)`. Tidak ada duplikat grup per batch; grup selalu punya batch_id; publication `supabase_realtime` ada (perlu dicek apakah `messages` termasuk).
- Helper yang sudah ada: `app_is_admin()`, `app_my_role()`, `app_is_active_student(uuid)`, `app_is_graduated_student(uuid)` (SECURITY DEFINER), `app_can_manage_batch(uuid)`. Batch mentor: `batch_mentors(batch_id, mentor_id)`.

## Tujuan
1. Setiap batch otomatis punya **satu grup chat** (saat batch dibuat; batch lama yang belum punya dibuatkan).
2. **Anggota otomatis**: mentor batch dan siswa batch (Paket 2 dan 3) masuk grup saat ditugaskan/ditempatkan/ditambahkan. Siswa lulus tetap bisa membaca (tidak bisa kirim) — sesuai keputusan "siswa lulus baca saja".
3. **Chat personal** jalan lagi: siswa ↔ mentor yang mengajar batch siswa itu.
4. **Celah tertutup**: browser tidak bisa membuat ruang, menambah peserta, atau membaca/mengirim ke ruang yang bukan haknya.
5. Pesan baru muncul langsung (realtime) bila publication belum memuat `messages`.

Bukan tujuan: fitur chat baru (lampiran, hapus pesan, moderasi Admin), perubahan tampilan chat.

## Pendekatan
- **A (dipilih koordinator): satu migrasi baru `chat_batch_v1`** yang disesuaikan dengan Produksi saat ini, memakai helper yang sudah ada, dengan precheck/rollback dan uji PostgreSQL terisolasi.
- B: memasang draf lama 000005–000010 berurutan — ditolak: mengandalkan prasyarat yang tidak terpasang dan bertabrakan dengan `lms_rls_batch_scope_v1` (lihat `supabase/MIGRATIONS-STATUS.md`).
- C: membaca chat lewat service role di server tanpa mengubah database — ditolak: celah database tetap terbuka.

## Rancangan
1. **`app_can_access_chat_room(p_room_id uuid, p_for_write boolean) → boolean`** (SECURITY DEFINER, `search_path=''`, gagal tertutup, hanya menilai `auth.uid()`):
   - Grup (batch_id terisi): Admin → baca+tulis; mentor yang ada di `batch_mentors` batch itu dan berperan `mentor` → baca+tulis; siswa dengan pendaftaran `aktif` di batch → baca+tulis; pendaftaran `lulus` → baca saja; lainnya → tidak.
   - Personal: hanya peserta ruang; tulis juga butuh peserta.
2. **`get_or_create_direct_chat_room(p_counterpart_id uuid) → uuid`** (SECURITY DEFINER): boleh bila pemanggil dan lawan adalah pasangan mentor ↔ siswa yang berbagi batch (siswa `aktif` atau `lulus`, mentor di `batch_mentors`). Mengembalikan ruang personal yang sudah ada untuk pasangan itu, atau membuat ruang + 2 peserta secara atomik (kunci agar tidak dobel).
3. **Grup otomatis:** trigger AFTER INSERT pada `batches` membuat ruang grup (nama = nama batch). Indeks unik parsial: satu grup per batch. Backfill untuk batch yang belum punya.
4. **Anggota otomatis:** trigger pada `enrollments` (INSERT, dan UPDATE status/batch) dan `batch_mentors` (INSERT) menambahkan baris `chat_participants` ke grup batch (ON CONFLICT DO NOTHING). Peserta tidak dihapus saat keluar/lulus; **hak dibaca dari fungsi di butir 1**, bukan dari baris peserta. Backfill peserta untuk semua pendaftaran `aktif`/`lulus` dan mentor batch. Trigger tidak boleh menggagalkan penempatan/pembayaran (trigger enrollments sudah dijaga `guard_enrollments_canonical_order`; trigger baru harus kecil dan aman).
5. **Kebijakan (RLS + grant):**
   - `chat_rooms`: SELECT bila fungsi baca = true; INSERT/UPDATE/DELETE ditutup untuk browser.
   - `chat_participants`: SELECT baris sendiri atau baris di ruang yang boleh dibaca; UPDATE hanya `last_read_at` milik sendiri; INSERT/DELETE ditutup untuk browser.
   - `messages`: SELECT bila fungsi baca = true; INSERT bila `sender_id = auth.uid()` dan fungsi tulis = true; UPDATE/DELETE ditutup.
   - service_role/postgres tetap bisa (perawatan).
6. **Realtime:** tambahkan `public.messages` ke publication `supabase_realtime` bila belum ada (aplikasi sudah berlangganan `postgres_changes` INSERT pada messages).
7. **Aplikasi:** diharapkan tanpa perubahan (kontrak RPC sama dengan yang dipanggil kode). Pembangun memverifikasi pemanggil: halaman pesan siswa/mentor, `pembeli/riwayat-chat`, daftar kontak mentor/siswa; perbaiki hanya jika kontrak tidak cocok.

## Keamanan & rilis
- Alur AGENTS.md §5.4: draf `supabase/drafts/chat-batch-v1/`, tangkap definisi Produksi, uji PostgreSQL offline (Podman), review independen, cek ulang Produksi, izin pengguna, pasang, cek hasil.
- Rollback: kembalikan kebijakan lama persis, hapus fungsi/trigger/indeks baru; ruang/peserta hasil backfill boleh tetap (tidak berbahaya) — dicatat.
- Data pesan lama tidak diubah/dihapus.

## Diserahkan ke pembangun
- Nama trigger/fungsi pembantu, bentuk kunci anti-dobel ruang personal, susunan tes, selama memenuhi butir di atas dan gagal tertutup.
