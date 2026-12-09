# Impor Peserta Bootcamp — draf database Tahap 1

Draf ini belum dipasang. Tidak mengubah kolom, constraint, trigger, atau izin lama `public.users`. WhatsApp, domisili, instansi, dan status yang baru diisi oleh impor disimpan dalam `public.bootcamp_participant_profiles` per akun. Keempat kolom boleh `NULL`; status hanya menerima `Pelajar`, `Mahasiswa`, `Fresh Graduate`, `Karyawan`, dan `Umum`. Baris privat ikut terhapus jika akun dihapus.

Tabel `public.bootcamp_document_requirements` menandai kewajiban dokumen per enrollment; baris ikut terhapus jika enrollment dihapus. Untuk kedua tabel, Admin dapat membaca semua baris dan akun terautentikasi hanya dapat membaca barisnya sendiri. Mentor tidak mendapat hak baca berdasarkan batch. Anon dan `service_role` tidak bisa membaca langsung; tidak ada role API yang dapat menulis langsung.

## Kontrak RPC

```sql
public.bootcamp_import_participant_v1(
  p_actor_id uuid, p_batch_id uuid, p_user_id uuid, p_full_name text,
  p_phone text, p_domicile text, p_institution text, p_current_status text
) RETURNS jsonb
```

- Hanya dipanggil di server melalui client `service_role`. `p_actor_id` harus berasal dari sesi Admin yang sudah diverifikasi server, bukan dari formulir. RPC mengecek kembali `public.users.role = 'admin'`. `p_batch_id` dan `p_user_id` harus merujuk ke baris yang sudah ada. RPC tidak membuat akun Auth atau mengirim email.
- Nama, WhatsApp, domisili, dan status wajib; instansi opsional (`NULL` atau kosong). Spasi awal/akhir dibuang. Nama, domisili, dan instansi maksimal 255 karakter per kolom; WhatsApp wajib cocok dengan `^(\+62|62|0)8[0-9]{7,12}$`; status harus tepat salah satu dari lima nilai di atas.
- Hasil selalu berisi `outcome`, `profile_filled` (array nama kolom), `profile_conflicts` (array objek `{"field":"nama_kolom"}`), `existing_tier`, `existing_status`, `enrollment_id`. Nilai profil tidak dikembalikan.

| `outcome` | Efek | Kolom hasil |
|---|---|---|
| `enrolled` | Buat enrollment `bootcamp` / `aktif` / `bulk_import`, isi profil yang masih kosong, dan buat penanda dalam satu transaksi. Nama yang kosong diisi di `users`; `role NULL` jadi `siswa`. | `enrollment_id` baru; `existing_tier`/`existing_status` `null`. |
| `already_enrolled` | Profil, peran, enrollment, dan penanda tidak diubah. | ID, tier, dan status lama; kedua array kosong. |
| `staff_skipped` | Target Admin/Mentor dilewati; tidak ada perubahan. | Kedua array kosong dan tiga kolom lainnya `null` (selain `outcome`). |

Untuk WhatsApp, domisili, dan instansi, nilai privat yang tidak kosong didahulukan, lalu nilai lama yang tidak kosong di `users`. Nilai lama tetap di tempatnya, tidak disalin atau ditimpa. Status tidak disimpan di `users`. Hanya nilai unggahan yang benar-benar mengisi kolom kosong yang ditulis ke tabel privat. Perbedaan hanya dilaporkan sebagai nama kolom. Aturan ini sama saat peserta didaftarkan ke batch lain.

RPC mengunci baris pengguna dengan `FOR NO KEY UPDATE` agar impor lain tidak mengisi profil bersamaan, tanpa memblokir pemeriksaan FK dari INSERT enrollment lama. Pendaftaran ganda dicegah oleh `enrollments_user_batch_unique` yang sudah ada. Error membatalkan seluruh perubahan per peserta. Kode domain: `42501` aktor bukan Admin, `23503` batch/pengguna tidak ada, `22023` profil tidak valid, `40001` enrollment yang bersaing tidak lagi terlihat (coba kembali bila transaksi dapat diulang). Jangan tampilkan error mentah database kepada pengguna.

## Uji lokal, tanpa data asli

Dari root worktree; gunakan image Podman yang sudah ada:

```bash
bash supabase/drafts/bootcamp-import/run-isolated.sh --red    # lock lama di fixture: reproduksi deadlock, sengaja gagal
bash supabase/drafts/bootcamp-import/run-isolated.sh --green  # preflight, apply, rollback/reapply, SQL, dua jenis race
bash supabase/drafts/bootcamp-import/postgrest-smoke.sh        # API hanya pada 127.0.0.1
```

Fixture memakai keempat definisi fungsi produksi yang ditangkap, RLS tabel relevan, dan data sintetis. Cakupan batch mentor disimulasikan untuk membuktikan profil privat tetap tersembunyi; ini bukan pengujian aturan cakupan batch produksi atau alur checkout.

## Pemasangan dan rollback

1. Setelah review independen, jalankan `00_preflight.sql` dengan `psql -v ON_ERROR_STOP=1` (baca saja); hentikan bila definisi, ACL/RLS tabel, default grant, role API, trigger, constraint, izin `postgres`, atau nama objek tidak sesuai. Jangan abaikan drift.
2. Perlu izin terpisah untuk memasang di database bersama. Jadikan `01_apply.sql` dasar migrasi yang dijalankan sebagai `postgres`. ACL efektif dicek sebelum commit, dan schema cache PostgREST dimuat ulang setelah commit. Cek ulang schema/ACL/RLS tanpa mengimpor peserta nyata.
3. Jangan mulai impor nyata sebelum Tahap 2 (penguncian kelas karena dokumen belum lengkap) tersedia, kecuali pengguna memang menyetujui peserta dapat masuk kelas sebelum unggah. Tahap 1 hanya membuat penanda.
4. Hentikan pemanggil RPC dan lepas Tahap 2 dahulu bila terpasang. `02_rollback.sql` hanya untuk skema yang belum berisi penanda maupun profil privat; draf menolak rollback bila salah satu tabel berisi baris. Jangan hapus data demi melewati pemeriksaan. Setelah mulai dipakai, perbaiki ke depan atau siapkan rencana pemulihan data yang mendapat izin. Rollback tidak mengubah profil umum, menghapus akun, atau membalikkan enrollment yang pernah terjadi.
