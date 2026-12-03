# `chat_batch_v1` — draf offline

Belum dipasang ke database bersama atau localhost. Target SQL: PostgreSQL 17, dijalankan sebagai `postgres` pada definisi di `prod-baseline.md`. Jangan jalankan `01_apply.sql` atau `02_rollback.sql` di database bersama sebelum review independen, cek ulang baseline (termasuk helper, trigger penempatan, dan Realtime), serta izin pengguna.

## Uji offline

```sh
bash supabase/drafts/chat-batch-v1/run-isolated.sh red    # exit 3 yang diharapkan: kontrak baru gagal pada baseline
bash supabase/drafts/chat-batch-v1/run-isolated.sh green  # exit 0
bash supabase/drafts/chat-batch-v1/run-isolated.sh drift  # exit 0; perubahan yang disengaja harus ditolak
```

Runner memakai image lokal `docker.io/library/postgres:17`, tanpa jaringan dan tanpa mount direktori host. Fixture memakai role PostgreSQL nyata dan `auth.uid()` sintetis; tidak menguji pembayaran, PostgREST, browser, ataupun pengiriman WebSocket Realtime. Realtime diuji di katalog publikasi PostgreSQL.

## Perilaku dan batasan

- Akses grup dibaca dari peran dan penempatan batch, bukan dari baris peserta. Direct hanya dapat diakses oleh pesertanya bila tepat dua orang dan keduanya masih pasangan mentor–siswa aktif/lulus di batch yang sama. Ruang/pesan lama yang tidak memenuhi syarat tidak dihapus, tetapi tertutup. Pembuatan direct baru menggunakan `READ COMMITTED` (default PostgreSQL; `READ UNCOMMITTED` diperlakukan sama). Snapshot tetap ditolak dengan `40001` jika perlu membuat ruang baru.
- Tanpa trigger chat pada `batches`, `batch_mentors`, atau `enrollments`. Sesudah backfill satu kali, aplikasi perlu memanggil `chat_ensure_my_rooms_v1()` saat membuka daftar chat untuk membuat grup yang belum ada dan mencatat hanya peserta pemanggil yang memenuhi syarat. Kegagalan RPC tidak terjadi di transaksi penempatan/pembayaran.
- Browser hanya dapat memasukkan `room_id`, `sender_id`, `content` ke `messages`, dan memperbarui `last_read_at` miliknya yang boleh diakses. Isi pesan baru harus 1–10.000 karakter setelah `btrim`; pesan lama tidak divalidasi ulang. Service role tetap punya hak pemeliharaan.
- Precheck membandingkan hash isi fungsi helper dari tangkapan baseline dan menolak jika `supabase_realtime` memuat tabel lain atau bersifat cakupan skema/semua tabel. Apply memakai publikasi `insert` saja bila publikasi ada; rollback memulihkan flag dan kepemilikan keanggotaan `messages`.
- Apply dan rollback mengambil lock pada tabel chat dan tabel sumber; atur waktu pemasangan supaya tidak mengganggu traffic. Rollback memakai fingerprint katalog pada komentar indeks `chat_batch_v1_one_group`; jangan hapus/ubah komentar. Sesudah dump/restore atau DDL berikutnya pada objek terkait, jangan memaksa rollback jika fingerprint berubah; siapkan draf koreksi dari definisi terbaru.
- Rollback mengembalikan kebijakan dan grant lama, **termasuk akses browser lama yang longgar**; ruang/peserta yang telah dibuat dan pesan tidak dihapus. Membuka izin lama dapat memberi akses ke pesan yang bertambah sejak apply. Jangan anggap aman untuk rilis yang sudah dipakai; pilih perbaikan maju kecuali risiko tersebut sudah ditinjau dan disetujui.
