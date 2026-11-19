# Keamanan penulisan order pembeli — fase 4A

## Status dan batas izin

**Patch lokal oleh OpenAI dengan izin eksplisit pengguna setelah coder gagal dua kali timeout.** Coder tidak menghasilkan rancangan/patch. Tidak ada migrasi yang dijalankan, akses database oleh asisten, deploy, commit/push, perubahan produksi, atau perubahan konfigurasi environment. Ini bukan penutupan seluruh audit checkout/enrollment.

Bukti staging sebelum patch, dari CSV teks pengguna:

- `enrollments.tier` tidak ada.
- `authenticated` mempunyai table INSERT dan UPDATE pada `checkout_orders`.
- Policy buyer INSERT/UPDATE hanya memeriksa own `user_id`, status `pending`, dan `confirmed_by IS NULL`; tidak mengikat harga, program, tier, atau flag akses ke katalog.
- Policy SELECT own dan admin ALL masih ada. Tidak ada eksploitasi live yang dicoba.

Fase 3 terpisah sudah terverifikasi metadata 10 PASS, regresi SQL dilaporkan PASS/8, dan auth/profil/lead dilaporkan tetap kosong setelah ROLLBACK. Bukti tersebut bukan pengujian patch fase 4A.

## Desain fase ini

### A. Server Action sebagai jalur tulis terbatas

`src/app/(lms)/(dashboard)/admin/marketing/actions.ts`, hanya fungsi `createCheckoutOrder`:

1. Memverifikasi sesi dengan `auth.getUser()`; error sesi ditolak walaupun respons juga memuat user.
2. Memvalidasi bentuk input runtime, UUID program, tiga tier katalog (`junior`, `expert`, `complete`), metode pembayaran nonkosong/maksimal 64 karakter, notes string opsional maksimal 2.000 karakter. `bootcamp` tetap merupakan tier LMS/legacy, bukan otomatis ditambahkan ke katalog marketing yang CHECK-nya hanya tiga tier.
3. Memerlukan **tier aktif DAN program aktif**, mengambil nama, label, harga, dan program dari katalog. Harga harus bilangan bulat aman nonnegatif. UUID input huruf besar dinormalisasi.
4. Membaca history dan pending melalui session/RLS dengan filter user terverifikasi, bukan elevated read. Error query tidak dianggap data kosong.
5. Mempertahankan formula upgrade lama: pilih order `confirmed`/`paid` tertinggi di program yang sama; jika paket baru lebih tinggi, tagihan adalah `max(0, harga_katalog - amount_order_terpilih)`. **Bukan** penjumlahan seluruh pembayaran. Rank/alias legacy lokal tidak diubah diam-diam. Nilai pembayaran invalid ditolak.
6. Membuat elevated client hanya setelah autentikasi, input, katalog, dan query yang relevan lolos. INSERT menggunakan whitelist eksplisit, tidak melakukan spread input pembeli; `user_id`, nama, label, harga, dan status berasal dari server. Field tambahan palsu seperti amount/status/access_granted/confirmed_by diabaikan.
7. Reuse pending memakai UPDATE bersyarat pada id, user, program, status pending, dan proof NULL, serta wajib mengembalikan satu baris. Jika approval/upload/ownership/program berubah sebelum UPDATE, tidak mengaku sukses dan tidak fallback ke INSERT.

Mengapa belum dipindah seluruhnya ke RPC baru: patch ini sengaja sempit, mempertahankan API UI dan formula bisnis serta memanfaatkan jalur cancel/upload yang sudah memakai elevated write setelah otorisasi. Transaksi checkout yang sepenuhnya atomik memerlukan pekerjaan lifecycle dan keputusan legacy/enrollment selanjutnya. Jangan mengklaim desain fase 4A sudah menyatukan seluruh transaksi.

### B. Draf database membatasi permukaan direct REST

`supabase/migrations/20261019000004_checkout_buyer_write_security.sql`:

- BEGIN/COMMIT, precheck tabel/RLS, policy baca/admin, dan signature RPC konfirmasi sesuai staging.
- Target PostgreSQL **17+**, sesuai laporan staging 17.11. Mencabut INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, dan MAINTAIN tabel dari PUBLIC/anon/authenticated; MAINTAIN adalah privilege PG17+.
- Mencabut INSERT/UPDATE/REFERENCES pada **setiap kolom** juga, karena column grants terpisah dari table grants.
- Menghapus hanya policy `orders_user_insert` dan `orders_user_update_pending`.
- Mempertahankan SELECT, policy admin, SQL/service_role writes, dan EXECUTE RPC konfirmasi SECURITY DEFINER. Jika efektif privilege masih terbuka lewat inheritance atau jalur tepercaya hilang, postcheck menggagalkan transaksi; tidak memakai CASCADE atau diam-diam memperluas grant.
- Tidak mengubah data order, harga historis, akun, role, enrollment, atau tabel BNSP. Tidak menambahkan default/backfill bootcamp.

**Konsekuensi penting:** JWT aplikasi admin juga memakai SQL role authenticated. Sesudah pencabutan, admin tidak lagi boleh menulis tabel checkout langsung melalui session REST meskipun RLS admin ALL ada. Mutasi yang sah harus melalui Server Action berotorisasi (elevated) atau RPC admin yang sudah guarded. Pemeriksaan entrypoint saat ini menemukan create adalah INSERT session yang perlu disesuaikan; cancel/proof/status/grant dan target paid sudah memakai elevated write. RPC konfirmasi tetap SECURITY DEFINER dengan guard admin dan row lock; badan RPC itu tidak diubah fase ini.

## Artefak dan bukti tes

| Artefak | Fungsi / hasil lokal |
|---|---|
| `tests/checkout-write-security.test.cjs` | **41 pass**, eksekusi fungsi TS asli dengan Supabase mock; termasuk input injection, katalog aktif/harga, error query, formula upgrade, conditional reuse/race, failure propagation |
| `tests/verify_checkout_write_migration.py` | **8 pass**, pemeriksaan leksikal/struktur; bukan parser/engine PostgreSQL |
| `tests/marketing-security.test.cjs` + `tests/admin-provisioning-security.test.cjs` | **55 pass gabungan** (42 + 13), regresi mock lama; berkas tes lama tidak diubah |
| `tests/verify_signup_migration.py` | **11 pass**, regresi statis fase 3 |
| `docs/audit/verify_checkout_buyer_write_security.sql` | Diagnostik read-only, **9 metrik**, belum dijalankan di PostgreSQL |
| `docs/audit/staging_checkout_write_regression.sql` | Draf fixture BEGIN/ROLLBACK, **8 skenario fase 4A**, belum dijalankan di PostgreSQL |

Perintah dari root repo:

```bash
node --test tests/checkout-write-security.test.cjs
python3 tests/verify_checkout_write_migration.py
node --test tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs
python3 tests/verify_signup_migration.py
```

Transpilasi fungsi yang diuji tidak memberi diagnostic error sintaksis. **Bukan** full typecheck, lint, build, PostgreSQL runtime, REST/JWT, atau browser. Engine/klien PostgreSQL lokal tidak tersedia pada pemeriksaan PATH; tidak dipasang dependency baru untuk menggantikannya.

Review perubahan aplikasi menggunakan snapshot sebelum patch `/tmp/e17-checkout-review-before.mpBmSh/app/actions.ts`, bukan seluruh Git diff yang sudah memuat perubahan pengguna. Pemeriksaan terarah memastikan hanya `createCheckoutOrder` berubah pada berkas itu; tiga berkas regresi lama sama dengan snapshot. Snapshot /tmp tidak menggantikan sumber kebenaran persisten dan dapat hilang sesudah restart. Tiga migrasi keamanan sebelumnya juga cocok checksum checkpoint.

## Pengujian staging berikutnya — BELUM ADA IZIN EKSEKUSI

Jangan langsung menjalankan DDL fase 4A hanya karena berkas sudah tersedia. Pengguna baru mengizinkan **patch dan tes lokal**.

1. Review patch dan putuskan tahap deployment/testing staging secara terpisah. Aplikasi staging terisolasi belum dikonfigurasi, dan pengguna melarang perubahan environment saat ini. Jangan menjalankan aplikasi lokal yang mungkin masih mengarah ke produksi.
2. Uji backend create baru pada aplikasi staging terpisah sebelum pencabutan izin tabel; aplikasi lama melakukan session INSERT dan akan gagal setelah DDL. Jangan deploy seluruh working tree karena tercampur marker signup dan pekerjaan pengguna lain. Produksi memerlukan rencana kompatibilitas fase 3 dan backup/review/izin tersendiri.
3. Setelah diizinkan, cek identitas dashboard dan metadata aktual dahulu; migrasi hanya di staging, utuh BEGIN sampai COMMIT. Jika error/timeout, berhenti, jangan replay/reset/drop/bypass postcheck.
4. Jalankan diagnostik read-only fase 4A; target **9 PASS/0 FAIL**. Ini bukan 10 metrik diagnostik fase 3.
5. Review lagi fixture fase 4A. Guard memerlukan auth.users/public.users/marketing_leads/checkout_orders kosong. Jangan menghapus data untuk memaksa lolos. Fixture juga membuat katalog fiktif di dalam transaksi dan memakai email `@example.invalid`; domain/ID sengaja bukan data nyata. Identity project tetap harus dicek manual.
6. Jalankan fixture utuh BEGIN sampai ROLLBACK: target `status=PASS`, `phase=4A`, `skenario_database_internal=8`. Skenario: SELECT pemilik/isolasi A-B, penolakan buyer INSERT, UPDATE harga, UPDATE state/access, DELETE; penolakan anon INSERT; app-admin masih bisa membaca namun direct JWT UPDATE juga ditolak; SQL service_role masih bisa INSERT/UPDATE. Ini simulasi klaim SQL, bukan autentikasi gateway.
7. SELECT PASS muncul sebelum ROLLBACK. Periksa kembali bahwa auth/profil/lead/order kosong dan fixture katalog tidak tersisa. Jika error, jangan COMMIT; transaksi yang masih terbuka harus ROLLBACK pada koneksi sama.
8. Tes aplikasi sesungguhnya tetap wajib: buyer A/B, anonymous, staf/admin, create/reuse/cancel/upload/reupload, approval race, query failures, dan izin direct REST ditolak. Jangan kirim rahasia ke chat.

## Belum ditangani / batas keamanan

- **`enrollments.tier` tetap belum ada di staging.** Perbaikan belum dibuat atau dieksekusi. Jangan replay migrasi historis yang default/backfill bootcamp. Enrollment manual/impor/legacy memerlukan aturan tier eksplisit serta review consumer yang masih fallback bootcamp.
- Lifecycle admin `updateOrderStatus` dan pasca-RPC masih beberapa API call; dapat menyisakan sebagian akses/role/enrollment pada kegagalan. Pembatalan satu order juga perlu review terhadap akses dari order lain. Belum dipindah ke transaksi atomik.
- SELECT katalog/history/pending lalu INSERT belum satu transaksi; dua permintaan create bersamaan masih dapat membuat order duplikat. Conditional reuse hanya melindungi kondisi UPDATE, bukan uniqueness global, perubahan harga katalog sesudah SELECT, atau dua reuse tanpa perubahan status/proof. Jangan mengklaim race/idempotensi selesai.
- Harga dan nilai histori sebelum hardening tidak otomatis dapat dipercaya. Fase ini tidak mengaudit/menulis ulang pending/paid lama; sebelum produksi perlu peninjauan privat dan revalidasi konfirmasi terhadap harga, relasi katalog, pembayaran sah, dan aturan diskon. Tidak ada bukti eksploitasi historis.
- Metode pembayaran divalidasi bentuknya tetapi allowlist rekening aktif/relasi bukti pembayaran ke pembayaran nyata belum diselesaikan. Notes bukan otoritas pembayaran.
- Tidak ada trigger universal yang memaksa harga katalog untuk writer tepercaya: enforcement berada di Server Action ditambah penutupan direct buyer privileges. SQL/service_role memang tepercaya. RPC/security-definer lain dan jalur di luar yang diperiksa tetap perlu inventaris runtime sebelum menyatakan keseluruhan API aman.
- Program/tier LMS, policy storage lainnya, video_url publik, password awal, dan aksi LMS di luar cakupan tetap mengikuti risiko checkpoint. Tidak ada izin rollout produksi.
