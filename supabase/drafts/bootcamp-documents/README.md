# Dokumen peserta Bootcamp — draf database Tahap 2

**Hanya offline; bukan migrasi Produksi.** Tidak mengubah objek Tahap 1 atau bucket yang sudah ada. Cakupan ini tidak mencakup aplikasi, unduh Admin, atau penghapusan berkas lewat SQL.

## Kontrak beku

- Bucket privat `participant-documents`: batas 5 MiB, `image/jpeg`, `image/png`, `application/pdf`. Dua policy Storage `AS RESTRICTIVE` menutup akses langsung anon/authenticated, termasuk sesi Admin, meski ada policy permisif. Layanan memakai `service_role`; browser memakai URL unggah bertanda tangan yang dibuat server untuk satu path, bukan kunci service.
- `public.participant_documents(user_id uuid REFERENCES public.users(id) ON DELETE CASCADE, kind text CHECK (kind IN ('pas_foto','ijazah')), storage_path text NOT NULL, mime_type text, size_bytes int, uploaded_at timestamptz DEFAULT now(), PRIMARY KEY(user_id,kind))`. Sesi `authenticated` hanya bisa membaca baris sendiri atau, jika `app_is_admin()`, semua baris. Tidak ada hak tulis langsung lewat API, termasuk service; gunakan RPC record.
- Path objek (huruf kecil): `<user_id>/<kind>-<uuid v4>.<jpg|png|pdf>`. JPEG harus `.jpg`, PNG `.png`, PDF `.pdf`. Pas Foto JPEG/PNG ≤2 MiB; Ijazah JPEG/PNG/PDF ≤5 MiB; file harus tidak kosong.

| RPC `public` (keduanya `SECURITY DEFINER`, `search_path=''`) | EXECUTE API | Hasil |
| --- | --- | --- |
| `participant_document_record_v1(p_user_id uuid, p_kind text, p_path text) RETURNS jsonb` | `service_role` saja | `{kind, uploaded_at}`. Cek path, pengguna dengan penanda `bootcamp_document_requirements` pada enrollment sendiri yang aktif (`status='aktif' AND tier='bootcamp'`), dan keberadaan objek pada bucket yang benar; validasi `storage.objects.metadata->>'size'` dan `metadata->>'mimetype'`. Konfirmasi valid pertama per pengguna/jenis menang. Konfirmasi valid berikutnya mengembalikan waktu asli tanpa mengganti path. Hasil tidak memuat path. |
| `my_bootcamp_missing_documents_v1() RETURNS text[]` | `authenticated`, `service_role` | Berdasarkan `auth.uid()` saja. Untuk pengguna yang punya penanda pada enrollment aktif bertier `bootcamp`, kembalikan jenis yang belum ada, urutan `pas_foto, ijazah`. Selain itu `{}` (array kosong di PostgreSQL; `[]` melalui PostgREST). |
| `bootcamp_reminder_blocked_users_v1(p_user_ids uuid[]) RETURNS uuid[]` | `service_role` saja | `STABLE`. Kembalikan hanya ID yang diberikan, unik dan terurut, dengan penanda aktif bertier `bootcamp` pada enrollment sendiri dan setidaknya satu jenis yang belum lengkap. Input kosong menghasilkan array kosong. Tidak memberikan hak baca langsung pada tabel. |

Record tidak membaca byte berkas atau memverifikasi identitas pengguna yang diberikan service. Aplikasi wajib mengambil `p_user_id` dari sesi dan memverifikasi byte aktual/signature sebelum RPC. Gunakan signed upload tanpa upsert; penggantian tidak tersedia. Jika respons konfirmasi hilang, konfirmasi ulang path yang sama aman selama masih valid. Jangan hapus objek valid dari alur konfirmasi; objek valid yang tidak tercatat tetap privat sampai ada kebijakan retensi yang disetujui.

## Urutan pemasangan (setelah review dan izin pengguna)

1. Jalankan `../bootcamp-import/00_preflight.sql` baca-saja, lalu pasang `../bootcamp-import/01_apply.sql` (Tahap 1). **Jangan mulai impor sungguhan.**
2. Jalankan `00_preflight.sql` Tahap 2 dengan `psql -v ON_ERROR_STOP=1` pada target, dalam transaksi baca-saja, memakai role yang bisa melihat seluruh katalog dan semua baris `storage.buckets` tanpa filter. Cek penolakan drift Tahap 1, ACL/RLS, grant bawaan, keanggotaan/schema API, hak role `postgres` (termasuk `SELECT` dan `UPDATE` di `storage.objects` untuk `FOR SHARE`), dan bentrok nama. Tidak ada tangkapan katalog Storage Produksi dalam brief; bandingkan keluaran owner/grant/policy dengan kondisi target yang disetujui. Preflight menolak `TRUNCATE` efektif anon/authenticated pada kedua tabel Storage karena tidak dibatasi RLS; jangan ubah hak bucket lama untuk meloloskan preflight tanpa izin dan review terpisah.
   Untuk `CREATE POLICY` dan `DROP POLICY`, `postgres` harus mewarisi hak owner **atau** sudah didelegasikan oleh pengaturan server Supabase `supautils.policy_grants` (`sighup`), dengan `storage.buckets` dan `storage.objects` tercantum persis di array `postgres`. Delegasi ini tidak melewati RLS: jika `postgres` bukan owner secara efektif, ia juga harus punya `BYPASSRLS` atau superuser, walau tabel tidak memakai FORCE RLS. Untuk jalur owner, bypass hanya wajib pada FORCE RLS. Izin data tetap dicek; draf tidak mengubah pengaturan, owner, atau grant.
3. Bila preflight dan review Storage lulus, pasang `01_apply.sql` sebagai `current_user=postgres`. Ia memeriksa hak efektif sebelum COMMIT dan meminta PostgREST memuat ulang skema. Verifikasi bucket, RLS dan ACL baru. Cocokkan metadata Storage dan signed upload tanpa upsert menggunakan runtime Storage sungguhan terisolasi sebelum merilis aplikasi; fixture lokal tidak menguji layanan signed upload.
4. Rilis aplikasi Tahap 1+2 bersamaan, verifikasi pengalihan/upload dengan akun uji, baru mulai impor nyata. Jangan memakai draf ini untuk mengubah kebijakan bucket lain.

Rollback hanya untuk instalasi kosong: hentikan impor, penerbitan URL, pemanggil RPC pengingat, dan semua caller/unggahan yang masih berjalan (tunggu URL lama kedaluwarsa), lalu `02_rollback.sql` Tahap 2 sebagai `postgres`. Rollback mengunci skema, menolak bila ada satu pun baris dokumen **atau** objek bucket (termasuk unggahan yang belum dikonfirmasi), dan tidak menghapus objek berkas lewat SQL. Bila berdata, hentikan rilis dan siapkan langkah preservasi terpisah. Jika membatalkan kedua tahap, balikkan Tahap 2 dahulu, lalu Tahap 1 hanya jika syarat rollback Tahap 1 terpenuhi.

## Verifikasi lokal

Dari root worktree, jalankan:

```bash
bash supabase/drafts/bootcamp-documents/run-isolated.sh --red   # sengaja gagal: hanya skema Tahap 1
bash supabase/drafts/bootcamp-documents/run-isolated.sh --green
bash supabase/drafts/bootcamp-documents/postgrest-smoke.sh
bash supabase/drafts/bootcamp-documents/storage-policy-role.sh
```

SQL menjalankan PostgreSQL 17 sementara tanpa jaringan (`--network none --pull never`), memuat fixture dan apply Tahap 1 dahulu, lalu fixture Storage dengan policy permisif adversarial. Smoke menjalankan PostgreSQL 17 dan PostgREST 14.1 asli dalam pod lokal, port loopback acak, JWT lokal sementara, tanpa pull. Keduanya memakai data sintetis dan membersihkan kontainer/pod ketika berhenti. `storage-policy-role.sh` memakai image Supabase Postgres `17.12.0.006` yang sudah tersedia lokal, tanpa jaringan atau pull. Uji ini memakai `supautils` nyata, memverifikasi CREATE/DROP POLICY pada kedua tabel oleh `postgres` non-owner, kontrol tanpa delegasi lengkap, serta apply dan rollback kosong tanpa perubahan SQL. Ini bukan tes layanan Storage atau verifikasi Produksi.
