# Kelanjutan perbaikan keamanan marketing dan authoring modul admin

## Status singkat

**Kedua patch database sudah diterapkan ke produksi atas izin pengguna dan diverifikasi langsung.** Migrasi `admin_module_authoring_security_v1` tercatat sebagai `20261113150102`; `marketing_data_security_batch1_v1` sebagai `20261113152205`. Kode aplikasi tersedia di workspace, tetapi tidak ada deploy frontend yang dijalankan. Ini bukan pernyataan bahwa seluruh LMS, seluruh keamanan, atau pembayaran sudah selesai.

| Bagian | Hasil |
|---|---|
| Keamanan data marketing batch 1 | Kode kompatibel + draft SQL atomik + tes role lokal tersedia |
| Authoring modul/lesson admin | Lima RPC admin-only + pemanggilan action + tes lokal tersedia |
| Pemeriksaan TypeScript Windows | Exit 0 |
| Tes terfokus kedua pekerjaan | 134 total: **133 pass, 0 fail, 1 skip** |
| Suite Node keseluruhan | 2.866 total: **2.761 pass, 104 fail, 1 skip**; exit 1 |
| Pengujian engine PostgreSQL lokal | Kedua runner lolos; kedua patch juga lolos bersama dalam dua urutan pemasangan |
| Database produksi/staging | **Dua migrasi produksi berhasil**, staging tidak diubah; tidak ada deploy frontend/commit/push |
| API dan acceptance produksi | Kedua collector read-only, snapshot invariants, dan 6 probe REST/RPC anonim **lolos**; browser/admin-login lifecycle belum dijalankan |
| Review independen ulang setelah koreksi | Belum tersedia karena batas layanan subagen; review dan verifikasi ulang dilakukan koordinator OpenAI |

## 1. Keamanan marketing batch 1

Berkas operator: `supabase/drafts/marketing-data-security-batch1/README.md`.

- CRM dibaca melalui backend hanya setelah verifikasi admin dari session dan `public.users`.
- Form lead publik hanya boleh menulis kolom kontak yang diizinkan. Tidak mencari/mengubah kontak lama, mengembalikan ID kontak, atau membocorkan apakah email sudah ada. Duplicate mendapat respons sukses yang sama.
- Rekening aktif tetap terbaca publik; perubahan dan rekening nonaktif dibatasi admin. Izin non-RLS seperti TRUNCATE pada tabel konfigurasi dicabut.
- Kurikulum memakai daftar kolom SELECT aman. `video_url` dan kolom baru tidak otomatis terbuka, termasuk untuk JWT admin. Operasi server yang membutuhkan kolom privat memakai backend setelah guard admin.
- Riwayat analytics admin-only; insert publik dipertahankan.
- Notifikasi hanya bisa dibaca pemilik dan diubah kolom `is_read`-nya. Penulisan notifikasi istimewa dipindah ke `src/lib/notifications.server.ts`, bukan generic Server Action publik.
- Proof pembayaran dibatasi namespace pemilik, order miliknya dan state yang diizinkan. Authenticated tidak dapat mengganti objek lama atau memindahnya masuk/keluar bucket proof. Upload memakai `upsert: false` dan kunci baru.
- Sync kurikulum membutuhkan admin kanonis dan direction sah; PUBLIC/anon tidak diberi EXECUTE. Authenticated/service memiliki EXECUTE, tetapi guard internal tetap menolak identitas tanpa admin kanonis—service key sendiri bukan bypass. Isi bisnis sync dipertahankan.
- Grant video eksplisit yang nonaktif/kedaluwarsa/rusak tidak dapat dihidupkan kembali lewat fallback paid order. Error pembacaan otoritas fail closed. Hak admin/mentor/enrollment yang independen dipertahankan. Order modular junior tidak disalahartikan sebagai akses satu program penuh.
- Portal siswa memakai ID program database, metadata syllabus aman, dan otorisasi per lesson. URL lama dibersihkan, respons terlambat tidak dapat menghidupkan video program/lesson sebelumnya. Skema URL tidak aman atau URL dengan credentials tidak dirender menjadi iframe.

### Koreksi tambahan koordinator

1. Metadata produksi read-only membuktikan `app_is_admin()` **tidak executable oleh anon/PUBLIC**. Fixture lama terlalu permisif. Setelah ACL fixture disamakan, tes engine mereproduksi `permission denied for function app_is_admin`. Policy publik rekening diubah menjadi `is_active` saja; policy admin authenticated terpisah. Tidak membuka EXECUTE anon sebagai jalan pintas.
2. Owner Storage sebenarnya adalah `supabase_storage_admin`, bukan postgres. Fixture diperbaiki dan kegagalan preflight direproduksi. Preflight kini menerima ACL owner yang memang sah, tetap menolak owner/grantee asing. Client Storage mengikuti grant DML aktual, bukan ALL.
3. Runner membaca field identitas/isolation terpilih, bukan environment container, dan metadata 40 policy disertakan dalam folder draft agar tidak bergantung pada scratch `.superpowers`.
4. URL iframe berbahaya direproduksi dengan tes komponen aktual berbasis hooks; pemeriksaan HTTP(S)/credentials ditambahkan. Ini bukan tes browser.

### Batas privilege operator Storage

Metadata read-only menunjukkan role produksi postgres bukan superuser dan tidak mewarisi role owner Storage. PostgreSQL dummy memakai superuser; **kelulusan lokal tidak membuktikan SQL Editor produksi berhak mengubah policy Storage**. Operator harus memakai mekanisme migrasi/policy yang disetujui platform. Jika muncul error ownership/permission, hentikan dan rollback transaksi; jangan mengganti owner Storage atau memberi grant luas. Pada penerapan yang kini diizinkan pengguna, tool platform `apply_migration` berhasil memasang policy Storage. Snapshot sesudahnya membuktikan owner dan ACL Storage tetap sama; tidak dilakukan transfer owner, role escalation, atau grant luas sebagai jalan pintas.

## 2. Authoring modul/lesson admin

Berkas operator: `supabase/drafts/admin-module-authoring-security/README.md`.

Error `permission denied for table course_modules` ditangani pada jalur aplikasi dengan lima RPC khusus admin, bukan dengan membuka mutasi tabel:

- `admin_list_course_modules_v1`
- `admin_save_course_module_v1`
- `admin_archive_course_module_v1`
- `admin_save_course_module_lesson_v1`
- `admin_archive_course_module_lesson_v1`

RPC memeriksa identitas dan role sebelum resource, memakai empty search path, mengunci parent sebelum lesson, mengikat update/archive ke program/module yang benar, dan memvalidasi payload. ACL/RLS/FORCE dan trigger publication lama dipertahankan. Tidak ada hard delete/reparent atau perubahan entitlement/checkout. Action memvalidasi envelope, ID, parent, tipe dan hasil archive; API belum terpasang mendapat petunjuk patch, bukan saran GRANT luas.

Dua temuan Important dari review independen terdahulu diperbaiki dan dites RED/GREEN oleh koordinator:

- Validasi receipt data tersimpan dipisah dari batas input baru. Harga legacy 0/MAX_SAFE_INTEGER, teks lama panjang dan sort negatif yang masih sah menurut schema tetap dapat ditampilkan/diarsipkan. Input baru tetap ketat.
- SQL menghitung panjang UTF-16 seperti JavaScript: judul 127 emoji diterima, 128 ditolak. Description/video memakai satuan yang sama. Host numerik IPv4 invalid/ambigu ditolak; IPv4 konvensional, IPv6 dan query berisi `@` diuji.

Review independen awal menemukan tidak ada bypass Critical, tetapi meminta dua koreksi tersebut. Tidak ada klaim reviewer independen sudah menyetujui revisi terakhir: subagen OpenAI terkena usage limit. Koordinator meninjau dan menguji revisi sendiri.

## 3. Pengujian yang benar-benar dijalankan

### Tes terfokus

```bash
node --test tests/admin-module-authoring-runtime.test.cjs tests/admin-module-authoring-sql.test.cjs tests/module-commerce-server.test.cjs tests/module-commerce-ui.test.cjs tests/marketing-learning-access.test.cjs tests/marketing-video-projection.test.cjs tests/marketing-data-security-batch1-runtime.test.cjs tests/marketing-data-security-batch1-sql.test.cjs tests/marketing-data-security-batch1-portal.test.cjs
```

Hasil: **133 pass / 0 fail / 1 skip**. Skip adalah entry engine yang sengaja memerlukan opt-in; engine dijalankan terpisah, bukan dianggap lolos karena skip.

### PostgreSQL 17.12 lokal, dummy, network none

```bash
node supabase/drafts/marketing-data-security-batch1/local-test.cjs --reset-dummy-db
bash supabase/drafts/admin-module-authoring-security/run-local.sh --local-dummy-only
node .superpowers/sdd/2026-11-13-marketing-data-security-batch1/coordinator-combined-review.cjs --local-dummy-only
```

Semua exit 0. Runner security membuktikan rollback preflight untuk policy asing/tumpang tindih, perubahan policy bernama lama, grant kolom, dan signature Storage/admin yang diubah; apply dan collector lolos, rerun ditolak, effective-role assertions lolos. Tes role mencakup anon, buyer role NULL, siswa, mentor, admin dan service; future private columns; lead injection; mixed notification update; proof order/state/path serta perpindahan bucket; sync aktual dan direction NULL/invalid.

Tes gabungan membuat dua database dummy baru (tidak mereset database kerja lain), memasang kedua fixture, lalu menguji **module → security** dan **security → module**. Kedua collector dan kedua regression suite lolos pada keduanya. Script gabungan menolak database yang sudah ada; menjalankannya kembali memerlukan nama dummy baru yang direview, bukan menghapus database lama.

### Typecheck

```powershell
node.exe node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false
```

Hasil Windows pada workspace yang sama: **exit 0**. Tidak ada klaim build/deploy/lint lengkap dijalankan.

### Seluruh Node suite

```bash
node --test --test-concurrency=2 tests/*.test.cjs
```

Hasil terakhir: **2.866 total / 2.761 pass / 104 fail / 1 skip**, exit 1. Distribusi gagal sama dengan baseline audit: 86 leaf dan 18 parent pada lima file berikut:

| File | Leaf gagal | Parent gagal |
|---|---:|---:|
| admin-order-confirmation-ui.test.cjs | 20 | 5 |
| marketing-security.test.cjs | 11 | 3 |
| module-landing-flow.test.cjs | 4 | 2 |
| order-revocation-provenance.test.cjs | 45 | 7 |
| tier-fail-closed-security.test.cjs | 6 | 1 |

Baseline audit adalah 2.838 total / 2.734 pass / 104 fail. Distribusi yang sama **bukan** bukti seluruh perilaku lama bebas regresi: harness/fixture yang gagal masih menghalangi verifikasi cabang terkait. Tes lama tidak dilemahkan agar terlihat hijau dan perbaikan checkout/Midtrans tidak diselundupkan ke batch ini.

Pemeriksaan whitespace terhadap HEAD memunculkan CRLF dan empat trailing-space lama. Pemeriksaan diff terhadap snapshot kerja sebelum tugas menemukan **0 baris trailing whitespace baru**; tidak dilakukan format ulang massal. Runner tanpa opt-in juga diverifikasi menolak eksekusi (security exit 1, module exit 2) sebelum menyentuh fixture. Ini bukan klaim `git diff --check` global bersih.

## 4. Penerapan database produksi — SUDAH BERHASIL

Pengguna secara eksplisit mengizinkan dua patch diterapkan langsung. Koneksi migrasi terpisah dibuat di `.pi/mcp.json`; koneksi audit lama tetap read-only dan konfigurasi model/provider global tidak berubah. Setelah pengguna menyetujui project trust dan login Supabase, pemeriksaan resmi `pi mcp list --json` menunjukkan koneksi connected serta tool `apply_migration` tersedia.

Tool model pada turn tersebut belum mendeklarasikan koneksi baru; operator memakai client MCP Pi yang sama untuk memanggil **`apply_migration`**, bukan DDL lewat `execute_sql`. OAuth ditangani credential store resmi; nilai token tidak dicetak. SQL dipin ke SHA256 versi yang sudah diuji. Backup metadata ACL/policy/kolom/trigger/view/fungsi dan jumlah baris disimpan sebelum penerapan; ini **bukan full data backup/pg_dump**.

1. `admin_module_authoring_security_v1` berhasil, versi **20261113150102**. SQL yang diajukan sama dengan patch direview, ditambah `NOTIFY pgrst, 'reload schema'` sebelum COMMIT. Kelima RPC terverifikasi: owner postgres, definer, empty search path, authenticated EXECUTE, anon/service tidak EXECUTE. Snapshot memastikan metadata lama dan counts tidak berubah.
2. Semua 40 signature policy keamanan pada snapshot produksi baru cocok dengan baseline yang direview. Kode kompatibel di workspace tidak berubah dari hash saat pengujian. **Tidak ada deploy frontend remote yang dilakukan**; deployment lain yang memakai DB ini harus memakai versi aplikasi kompatibel.
3. `marketing_data_security_batch1_v1` berhasil, versi **20261113152205**, dengan SQL source persis yang sudah diuji. Satu kegagalan jaringan saat inisialisasi koneksi terjadi **sebelum** submission; ketiadaan file submission/receipt dipastikan sebelum reconnect. Tidak ada pengulangan migrasi dengan outcome yang belum diketahui.
4. Kedua `02_verify_read_only.sql` berhasil dijalankan pada koneksi audit. Snapshot sesudah kedua migrasi membuktikan jumlah baris seluruh tabel yang diperiksa tetap sama, canonical role/auth/publication guards serta module APIs dipertahankan, owner/RLS/FORCE dan ACL tabel terlindungi tidak berubah, 26 policy bucket lain tetap sama. Isi bisnis sync diverifikasi byte-hash sama setelah dua guard baru dilepas dari perbandingan.
5. Enam probe API produksi anonim lolos: CRM401, private video401, safe catalog200, rekening200, analytics401; RPC admin module401 dengan code42501 (API cache mengenali fungsi dan izin ditolak). Lima probe tabel memakai HEAD tanpa mengambil kontak/video. Satu probe POST hanya memanggil RPC listing read-only dengan UUID dummy dan tidak membuat/mengubah data.

Bukti: `.superpowers/sdd/2026-11-13-marketing-data-security-batch1/production-rollout/`. Lihat juga `docs/audit/2026-11-13-production-security-migration-results.md`. Tidak menjalankan fixture destruktif/dummy terhadap produksi, tidak membuat module/order uji di produksi, tidak melakukan migration replay historis atau rollback yang membuka privilege lama.

## 5. Pekerjaan tersisa

- Review independen ulang dan acceptance browser dengan login admin/buyer/mentor, termasuk lifecycle create/edit/archive dan playback/proof/notifikasi. Cache RPC dan pemasangan policy Storage sudah terverifikasi langsung; ini tidak menggantikan acceptance UI.
- Memperbaiki lima harness/fixture lama hingga keseluruhan suite benar-benar hijau.
- Midtrans/canonical settlement dan transaksi fulfillment aman belum dikerjakan pada batch ini.
- Isolasi enrollment/chat, legacy checkout pricing writes, bucket selain proof, dan kebocoran paid URL di `program_sessions` yang diaudit tetap di luar batch 1. Jangan mengklaim semua video berbayar atau seluruh database telah aman.
- Link eksternal yang pernah disalin tidak dicabut oleh patch; bukan DRM. Multi-session/concurrency/provider acceptance belum diuji.

## 6. Asal perubahan dan jejak audit

Subagen OpenAI sebelumnya menyimpan implementasi kedua pekerjaan sebelum terhenti karena usage limit. Coder non-OpenAI yang lebih awal sudah STOPPED dan tidak mengubah `src`. Kelanjutan, koreksi terlokalisasi, review delta dan verifikasi akhir dilakukan koordinator OpenAI; tidak ada pergantian provider/config global.

Snapshot sebelum tugas tetap dipertahankan. Diff runtime dan bukti verifikasi disimpan di `.superpowers/sdd/2026-11-13-marketing-data-security-batch1/`; laporan implementasi awal tidak ditimpa. Tidak ada commit, push, deploy frontend, instalasi dependensi, atau mutasi staging. Dua migrasi produksi kemudian diterapkan sesuai izin eksplisit pengguna; snapshot sebelum/sesudah, receipt MCP dan hasil probe tersimpan di subfolder `production-rollout/`.
