# DOKUMEN PANDUAN ROLLOUT KEAMANAN PRODUKSI: WEB MARKETING & BACKEND

**Tanggal Dokumen**: 19 Oktober 2026  
**Status**: Panduan Pra-Penerapan & Rencana Pengujian Bertahap (STAGING FIRST).  
**Baseline Metadata**: Ekspor `Supabase Snippet Untitled query.csv` yang dikonfirmasi pengguna berasal dari produksi (52 baris: 6 fungsi, 45 policy, 1 view). SHA-256: `db6b6a813a43ce042127b11be23c702baa83fd2bd15933c1fb75457b4fd82270`. Ini bukti snapshot, bukan koneksi atau pengujian langsung pada database.  
**Prinsip Keamanan**: **TIDAK ADA MUTASI DATABASE LANGSUNG DI PRODUKSI**. Seluruh skrip SQL migrasi (`01` dan `02`) berstatus draf yang wajib diuji pada basis data staging setelah kueri diagnostik *read-only preflight* dijalankan.

---

## 1. REKAPITULASI METADATA PRODUKSI TERKONFIRMASI

Analisis statis terhadap 52 objek ekspor produksi mengonfirmasi temuan aktual berikut:

| Kategori | Objek Terverifikasi | Konfigurasi Live Produksi | Status Evaluasi Keamanan |
|---|---|---|---|
| **Fungsi RPC** | `confirm_checkout_order` | `SECURITY DEFINER`, `search_path=public`, ACL: `authenticated, service_role` | **Guard admin dan row lock terkonfirmasi**: Memuat `IF NOT public.app_is_admin() THEN RAISE EXCEPTION ...` dan `FOR UPDATE`. Bukan bukti keseluruhan transaksi aman/berjalan; dependensi skema, validasi harga, dan runtime belum diuji. |
| **Fungsi RPC** | `sync_curriculum_lms_and_marketing` | `SECURITY DEFINER`, `search_path=NULL`, ACL: `PUBLIC, anon, authenticated, service_role` | **Celah Kritis (K-01 / T-01)**: Tidak memiliki guard peran admin, search_path tidak dikonfigurasi, dan dapat dieksekusi oleh publik/anonim. |
| **Fungsi Auth** | `app_is_admin`, `app_my_role` | `STABLE SECURITY DEFINER`, `SET search_path TO ''`, ACL: `authenticated, service_role` | **Konfigurasi hardened terkonfirmasi**: search_path kosong dan kueri berawalan skema `public.users`; belum merupakan pengujian runtime menyeluruh. |
| **Fungsi Profil** | `ensure_marketing_profile` | `SECURITY DEFINER`, `search_path=public` | **Kondisional**: Memeriksa `role IS NULL` sebelum mencatat lead, berpotensi konflik dengan pemicu `guard_users_role` jika pemicu aktif. |
| **Fungsi Pemicu** | `guard_users_role` | `SECURITY DEFINER`, `search_path=public` | **Kondisional**: Memaksa role baru non-admin menjadi `'siswa'`. Status aktif/tidaknya trigger perlu dipastikan via preflight. |
| **SQL View** | `marketing_leads_crm` | Plain View, `reloptions = None` | **Risiko privasi**: Belum memiliki `security_invoker = true`; view memakai hak pemilik secara default. Dampak pembacaan langsung bergantung pada owner/grants view dan RLS yang perlu diperiksa melalui preflight. |
| **RLS Policy** | `payment_accounts` | `Enable all access for authenticated users` (`cmd: ALL`, roles: `authenticated`) | **Celah Kritis (K-03)**: Seluruh pengguna login memiliki izin INSERT, UPDATE, dan DELETE pada nomor rekening platform. |
| **RLS Policy** | `marketing_page_views` | `Allow admin to select page views` (`cmd: SELECT`, roles: `public`) | **Celah Analitik (S-04)**: Riwayat kunjungan halaman dan ID sesi dapat dibaca oleh publik via query PostgREST. |
| **Storage RLS** | `storage.objects` (bucket `payment-proofs`) | `Allow authenticated view` & `Allow authenticated uploads` (roles: `authenticated`) | **Celah Privasi (T-02)**: Seluruh user login dapat melihat file bukti pembayaran di bucket privat tanpa pembatasan folder. |

---

## 2. TEMUAN KONDISIONAL & RISIKO RESIDUAL (YANG DITUNDA KE FASE 2)

Ekspor CSV 52 baris yang disediakan pengguna mencakup fungsi, view, dan policy pilihan, namun **tidak menyertakan**:
- Seluruh kolom tabel (sehingga keberadaan kolom `enrollments.tier` belum dapat dipastikan).
- Definisi pemicu (*triggers*) yang sedang terpasang pada `auth.users` dan `public.users`.
- Batasan tabel (*constraints*: CHECK, Foreign Keys, Unique constraints).
- Perizinan tingkat kolom (*column-level grants*).

### Risiko Residual yang DITUNDA (DEFERRED):
1. **Ketidakcukupan Kebijakan REST `checkout_orders` (*Policy Insufficiency*)**:
   Policy snapshot `orders_user_update_pending` mengizinkan pembaruan baris pending milik sendiri, sedangkan `orders_user_insert` juga belum mengikat harga/tier/program pada harga katalog otoritatif. Tanpa pembatasan tingkat kolom (*column privileges*) atau pemicu validasi di tingkat database, pemohon melalui REST PostgREST berpotensi mencoba memodifikasi kolom sensitif (seperti `amount` atau `payment_proof_url`).
   - *Catatan Bukti*: Hal ini dilaporkan sebagai **ketidakcukupan kebijakan RLS (*policy insufficiency*)**, bukan eksploitasi yang telah berhasil dieksekusi di produksi. Dampak nyata pemalsuan nilai bergantung pada keberadaan constraints dan triggers yang akan diungkap oleh kueri preflight.
   - *Status*: Perlindungan kolom REST ditunda ke Fase 2. Validasi folder dan ID berkas pada `getPaymentProofUrl` membatasi penyalahgunaan signer melalui referensi bukti palsu; ini **tidak** memperbaiki manipulasi harga/tier langsung melalui REST. Jangan menyatakan kedua migrasi ini menyelesaikan integritas checkout.
2. **Eksposisi Kolom `video_url` pada Katalog Kurikulum Publik**:
   Kueri katalog marketing (`getActiveMarketingPrograms`) saat ini memilih seluruh kolom kurikulum termasuk `video_url`. Pembatasan proyeksi kolom ini ditunda ke Fase 2.
3. **Kebijakan Storage Bucket LMS Non-Marketing**:
   Snapshot menunjukkan bucket `certificates`, `materials`, `task-submissions`, dan `portfolio-assets` memiliki kebijakan `Allow authenticated update/delete` yang luas untuk peran `authenticated`. Karena objek ini berada di subsistem LMS inti (bukan subsistem marketing yang disetujui untuk Fase 1), perbaikan bucket ini dicatat sebagai risiko residual LMS dan berada di luar lingkup fase ini.

---

## 3. CAKUPAN BERKAS MIGRASI KEAMANAN FASE 1

Dua berkas migrasi telah disiapkan dan diverifikasi secara offline (keduanya dibungkus transaksi `BEGIN ... COMMIT`):

1. **`supabase/migrations/20261019000001_marketing_security_phase1.sql`**:
   - Menghapus policy permisif `payment_accounts`, membatasi mutasi hanya untuk admin, dan mengizinkan publik hanya membaca rekening yang berstatus aktif (`is_active = true`).
   - Menghapus policy `SELECT` publik pada `marketing_page_views`, membatasi pembacaan analitik hanya untuk admin.
   - Membatasi akses storage `payment-proofs` hanya pada folder milik user sendiri (`(storage.foldername(name))[1] = auth.uid()::text`) atau admin.
   - Mengaktifkan `ALTER VIEW public.marketing_leads_crm SET (security_invoker = true)` agar pembacaan view via REST mematuhi RLS tabel asal.
2. **`supabase/migrations/20261019000002_marketing_rpc_security.sql`**:
   - Memperbarui `public.sync_curriculum_lms_and_marketing` dengan mempertahankan 100% logika bisnis sinkronisasi sesi.
   - Menyetel `SET search_path = ''` dan memastikan seluruh referensi objek berawalan `public.*`.
   - Menambahkan guard awal `auth.uid() IS NULL OR NOT COALESCE(public.app_is_admin(), false)` dengan error code SQLSTATE `42501`.
   - Menambahkan validasi parameter `p_direction IN ('pull_from_lms', 'push_to_lms')` dengan error code SQLSTATE `22023`.
   - Mencabut izin eksekusi dari `PUBLIC` dan `anon`, serta membatasi izin hanya ke `authenticated` dan `service_role`.

---

## 4. PROSEDUR ROLLOUT BERTAHAP & PANDUAN PENGUJIAN

### Langkah 1: Jalankan Diagnostik READ-ONLY Preflight
Sebelum mengaplikasikan migrasi apapun, jalankan skrip diagnostik:
`docs/audit/marketing_security_preflight.sql`
pada SQL Editor Supabase.
- Ekspor hasilnya sebagai CSV untuk memverifikasi apakah kolom `enrollments.tier` ada, apakah pemicu `guard_users_role` aktif, serta batasan CHECK pada `checkout_orders`.
- **Perhatian**: Hasil preflight memuat kode sumber fungsi database. Jika terdapat kredensial atau rahasia yang pernah ditulis langsung di dalam fungsi, lakukan redaksi sebelum dibagikan.

### Langkah 2: Backup Snapshot & Rencana Rollback
- Lakukan snapshot backup database staging/produksi sebelum melakukan modifikasi skema.
- **Peringatan Rollback**: Rollback tidak boleh dilakukan dengan skrip reaktif yang memberikan hak akses kembali secara otomatis (misal me-regrant ALL ke public). Siapkan pemulihan terarah berdasarkan snapshot yang telah diverifikasi dan persetujuan pengelola. Jangan memulihkan seluruh database produksi secara membabi buta atau mengembalikan policy publik yang rentan; pertimbangkan forward-fix yang tetap fail-closed.

### Langkah 3: Terapkan Migrasi pada Lingkungan STAGING
Jalankan file migrasi secara berurutan di database staging:
1. `20261019000001_marketing_security_phase1.sql`
2. `20261019000002_marketing_rpc_security.sql`

### Langkah 4: Pengujian Negatif & Positif API di Staging
Lakukan pengujian langsung melalui REST PostgREST dan Server Actions dengan akun uji:
1. **Pengujian Pengguna Anonim**:
   - Panggil RPC `POST /rest/v1/rpc/sync_curriculum_lms_and_marketing` tanpa token: harus ditolak; SQLSTATE `42501` dapat dipetakan ke HTTP 401/403 sesuai status autentikasi PostgREST.
   - Kueri `GET /rest/v1/payment_accounts`: hanya rekening dengan `is_active = true` yang boleh tampil.
   - Kueri `GET /rest/v1/marketing_page_views`: harus menghasilkan error RLS atau 0 baris.
2. **Pengujian Pengguna Siswa (Bukan Admin)**:
   - Login dengan token siswa.
   - Panggil RPC `POST /rest/v1/rpc/sync_curriculum_lms_and_marketing`: harus ditolak dengan pesan error 'Akses ditolak: Hanya admin...'.
   - Kueri `GET /rest/v1/marketing_leads_crm`: harus menghasilkan 0 baris (karena invoker RLS aktif mengevaluasi RLS `marketing_leads`).
   - Coba modifikasi rekening pembayaran: harus ditolak oleh RLS.
3. **Pengujian Admin dan Pemilik Bukti**:
   - Admin dapat membaca seluruh rekening, mengelola rekening uji, membaca analitik/CRM, dan menjalankan kedua arah sinkronisasi pada program uji. Arah invalid/NULL harus ditolak tanpa perubahan data.
   - Pemilik bukti dapat mengunggah/membaca berkasnya; pembeli lain harus ditolak. Admin dapat membaca bukti untuk verifikasi.
   - Katalog publik dan pembuatan pesanan uji tetap berfungsi. Jika pengujian gagal, jangan lanjut produksi.
4. **Pengujian Akun Service Role (Service JWT)**:
   - Fungsi memeriksa `auth.uid() IS NOT NULL` dan `app_is_admin()`. Service Role Key murni tanpa sesi user admin **ditolak secara sengaja**. Jika ada cron/worker, hentikan rollout sampai kebutuhan akses mesin dirancang dan disetujui secara terpisah dengan hak minimum; jangan menyimpan password admin atau melewati guard.
5. **Peringatan Replay Migrasi Lama**:
   - **JANGAN PERNAH** memutar ulang (*replay*) seluruh file migrasi historis lama di repositori tanpa penyesuaian, karena migrasi terdahulu (seperti `payment_accounts_and_proofs.sql` lama) memuat perintah pembuatan policy permisif yang dapat menimpa dan membatalkan pengerasan (*undo hardening*) yang telah diterapkan.

### Langkah 5: Penerapan ke Produksi
Penerapan `01` dan `02` ke produksi hanya boleh dilakukan setelah preflight direview, backup/restorasi diverifikasi, tes staging lulus, dampak dependency dinilai, serta ada **izin eksplisit pengelola produksi**. Jangan menganggap tahap ini sebagai izin eksekusi. Pengetatan ini tetap belum menyelesaikan risiko checkout REST, URL video publik, dan storage LMS lain.

---

## 5. REVIEW & VERIFIKASI OFFLINE KOORDINATOR

- Coder membuat empat berkas baru: migrasi RPC, query preflight, panduan ini, dan tes Python. Tidak mengubah kode aplikasi atau menerapkan SQL.
- Koreksi kecil langsung OpenAI: `PUBLIC` diperiksa sebagai grantee ACL bernilai 0 (bukan role login di `has_schema_privilege`); menambahkan grants view pada preflight; membuat precondition RPC memeriksa signature `app_is_admin()` yang tepat; menghapus path pribadi hardcoded dan fallback diam-diam dari tes; memperjelas batas klaim keamanan/pengujian.
- `CSV_PATH='<path CSV produksi>' python3 tests/verify_marketing_rpc_migration.py` → **9 tes lulus**, membandingkan teks SQL ternormalisasi dan struktur guard/ACL dengan ekspor yang diberikan.
- `python3 tests/verify_marketing_rpc_migration.py` → **9 tes lulus** menggunakan fixture portabel. `CSV_PATH=/dev/null ...` → **exit 1 sesuai harapan**, tidak diam-diam mengganti baseline eksternal yang invalid dengan fixture.
- `node --test tests/marketing-security.test.cjs` → **exit 0**, regresi aplikasi tetap lulus (36 subtest dalam 6 grup, 42 hasil dihitung runner).
- Tidak ada parser/engine PostgreSQL yang dijalankan. SQL preflight dan migrasi belum dieksekusi di staging maupun produksi; tes teks bukan bukti kebenaran runtime SQL atau penegakan RLS.
