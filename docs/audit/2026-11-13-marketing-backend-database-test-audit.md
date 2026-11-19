# Audit web marketing: backend, database produksi, dan pengujian

Tanggal pemeriksaan: 13 November 2026 (waktu workspace). Target: Supabase `qkvjkcakxwiwmevgrgku`, PostgreSQL 17.6 (`170006`).

## Kesimpulan

**BELUM SELESAI / BELUM SIAP TRANSAKSI PRODUKSI.** Situs bukan sekadar mock: katalog, autentikasi, checkout, akses belajar, CRM, dan admin sudah memiliki implementasi. Namun kode, kontrak SQL, izin efektif, dan tes belum konsisten. Pemasangan tabel Phase 3 tidak sama dengan penerimaan fungsional/security end-to-end. Integrasi Midtrans yang sebelumnya dilaporkan selesai belum memenuhi kontrak database produksi maupun integritas pembayaran.

Audit ini tidak mengubah kode aplikasi, konfigurasi, data, izin database, maupun deployment. Hanya laporan/evidence audit yang ditulis. Tidak dilakukan transaksi pembayaran baru atau uji mutasi di produksi.

## Metode dan batasan

- Review paralel source: pembayaran; fitur non-pembayaran; kualitas/hasil pengujian. Temuan ditinjau koordinator terhadap kode dan katalog DB terkini.
- Query MCP hanya read-only: katalog relasi/kolom, ACL, RLS/policy, trigger, routine dan count agregat. Tidak membaca nilai rahasia atau mengambil isi pelanggan.
- Request Supabase REST **HEAD** memakai anon key konfigurasi aplikasi untuk memverifikasi izin baca publik. Hanya HTTP status dan Content-Range dicatat; body/isi lead dan URL video tidak diambil.
- HTTP GET lokal tanpa login untuk smoke route; tidak menjalankan JS browser atau mutasi form.
- Menjalankan seluruh 53 file `tests/*.test.cjs` dan typecheck.
- Tidak ada tool browser interaktif di sesi ini. Login/admin form, upload, playback, webhook provider, dan pembayaran sandbox penuh **belum diuji E2E pada audit ini**. Klaim historis pengguna bahwa login/register berhasil tetap hanya bukti historis, bukan pengujian ulang saat ini.
- Build produksi, lint, dan suite Python belum dijalankan. Metadata checks tidak setara eksekusi SQL sebagai setiap role, pengujian concurrency, ataupun rollback/restore rehearsal.

## 1. Fakta database produksi terkini

| Objek/data | Hasil |
|---|---|
| Program marketing aktif | 2 |
| Tier | 6 |
| Kurikulum legacy | 13 baris; 13 `video_url` tidak kosong |
| 12 tabel Phase 3 | Sudah ada, termasuk intents/invoices/grants/activation |
| `enrollments.tier` | Sudah ada, NOT NULL, default `bootcamp`; 59 baris `bootcamp` |
| Modul / lesson modular | 0 / 0 |
| Checkout intents / payment invoices / module grants | 0 / 0 / 0 |
| Gateway accounts / enabled approvals | 0 / 0 |
| Order berdasarkan metode | 10 `manual_transfer`; belum ada order Midtrans |
| `portfolio_publication_consents` | Belum ada |
| `class_reminder_logs` | Belum ada |
| `bnsp_progress` | Belum ada (terkait manfaat LMS/BNSP, bukan halaman katalog dasar) |
| RPC `app_can_access_chat_room`, `get_or_create_direct_chat_room` | Tidak ditemukan pada inventaris routine public |
| RPC consent/suspension portofolio | Tidak ditemukan pada inventaris routine public |
| RPC modular manual `create_modular_checkout_order`, `confirm_modular_checkout_order` | Tidak ditemukan |
| Routine Midtrans/canonical provider Midtrans | Tidak ada pada inventaris DB; runtime Midtrans memakai direct writes terpisah |

Tidak boleh mengulang kesimpulan lama bahwa seluruh tabel Phase 3 belum dipasang: sekarang tabelnya sudah ada. Sebaliknya, jangan menyatakan semua migrasi keamanan lama sudah dipasang; katalog efektif membuktikan sejumlah policy/grant lama masih aktif.

## 2. Temuan prioritas keamanan dan integritas

### S01 — KRITIS: pembacaan data CRM lewat jalur publik

- `marketing_leads_crm` adalah view milik database owner; `reloptions = NULL` (tidak tercatat `security_invoker=true`), SELECT diberikan ke anon.
- Definisi view memuat email, telepon, notes dan ringkasan order.
- HEAD anonim `marketing_leads_crm?select=email,phone` mengembalikan **200**, Content-Range **0-0/1**. Tidak diambil isi datanya.
- Menyembunyikan menu admin tidak menutup Supabase REST. Perlu pembatasan view/privilege dan pengujian negatif anonim/buyer setelah perbaikan.

### S02 — KRITIS: isolasi akses lama terlalu longgar

Dibuktikan lewat ACL, policy dan trigger catalog; **tidak dilakukan percobaan mengubah data**:

- `payment_accounts`: authenticated memiliki DML dan policy ALL `USING true / WITH CHECK true`; tidak ada custom trigger pembatas. Akun buyer dapat menjangkau jalur tulis tabel secara langsung, tidak hanya lewat action admin.
- `enrollments`: policy DML memakai `app_is_lms_member()`, yang hanya memeriksa role admin/mentor/siswa; tidak memeriksa kepemilikan/admin khusus. Trigger yang ada hanya menahan link order canonical, bukan seluruh perubahan legacy.
- `chat_participants`: INSERT cukup `auth.uid() IS NOT NULL`, tidak mengikat user/room yang boleh diikuti; SELECT policy `true`. Risiko join kamar lain perlu ditutup pada DB, bukan hanya UI chat.
- `checkout_orders`: authenticated masih memiliki INSERT/UPDATE; policy legacy mengizinkan own pending rows. Tidak ada guard legacy yang membatasi amount/tier menjadi nilai katalog. Guard canonical membiarkan legacy-to-legacy update. Validasi Server Action saja tidak melindungi akses REST langsung.
- `sync_curriculum_lms_and_marketing(uuid,text)`: SECURITY DEFINER, anon/authenticated EXECUTE diizinkan; body tidak memverifikasi admin. Dapat memutasi sinkronisasi kurikulum tanpa boundary admin pada routine tersebut. Tidak dipanggil dalam audit.

### S03 — TINGGI: video berbayar legacy bisa dibaca publik

- `marketing_program_curriculum.video_url` memiliki SELECT anon; RLS SELECT `true`.
- HEAD anonim untuk kolom tersebut dengan filter `video_url=not.is.null`: **200**, **13 baris**.
- Source telah memakai safe projection di sebagian halaman, tetapi itu tidak menutup jalur REST ke tabel.
- Berbeda dengan `course_module_lessons.video_url`: HEAD anonim **401**, kolom private memang ditolak. Jangan membuka kolom private ini demi memperbaiki modul.

### S04 — TINGGI: storage bukti dan materi kurang terisolasi

- Bucket `payment-proofs` private, MIME PNG/JPEG/PDF dan limit 5 MB sudah diatur. Akan tetapi policy SELECT mengizinkan seluruh authenticated untuk bucket tersebut tanpa ownership path/admin scope.
- Policy materials memperbolehkan authenticated INSERT/UPDATE/DELETE sebatas bucket, tanpa admin/mentor/ownership scope. Bucket `materials` public, limit MIME/size tidak diatur.
- UI/action yang memeriksa izin tidak menggantikan policy Storage. Jangan menyimpan materi berbayar di URL public lalu menganggap tombol terkunci sebagai proteksi file.

### S05 — TINGGI: exported notification Server Actions memakai service role tanpa caller authorization

`src/app/actions/notification-actions.ts:21–119`: `sendInAppNotification` dan `notifyAdmins` diekspor dari modul `'use server'`, menerima payload, lalu melakukan privileged write tanpa auth/admin gate internal. Harus dipisahkan menjadi helper server-only yang tidak diekspos sebagai action, atau action dengan boundary otorisasi yang tepat. Ini temuan source; tidak dilakukan invokasi serangan.

## 3. Blocker modul, checkout, dan pembayaran

### F01 — Admin modul/lesson gagal karena grant tidak cocok

- `module-actions.ts:167–179,244,309,406,485,552,648–672` memakai session client authenticated untuk read/write modul dan lesson.
- `course_modules` dan `course_module_lessons`: authenticated tidak punya SELECT tabel atau izin write; service_role hanya SELECT tabel. Sebagian safe metadata columns boleh dibaca publik lewat column grants; itu bukan izin write.
- Screenshot `permission denied for table course_modules` cocok dengan kondisi ini.
- Mengganti ke service_role tanpa perubahan boundary juga tidak memperbolehkan INSERT/UPDATE. Rekomendasi: admin-only RPC/kontrak authoring eksplisit dan scope parent-child terverifikasi, bukan GRANT ALL.

### F02 — Midtrans bertentangan dengan trigger canonical yang sudah aktif

- `checkout/actions.ts:154–169,260–275` memasukkan `order_kind='modular'/'bundle'`, tanpa `scope_hash` dan `intent_id`.
- Trigger produksi `trg_guard_canonical_checkout_order_insert` aktif; body menolak setiap marker canonical yang tidak lengkap: `Incomplete canonical order specification`.
- Branch modular juga mengirim `module_commerce_version`, yang tidak ada di tabel produksi; error schema dapat terjadi sebelum trigger.
- Item/grant direct write juga berbenturan dengan service-role SELECT-only pada tabel baru.
- Ini incompatibility source–DB terkonfirmasi, bukan hasil percobaan insert produksi. Tidak ada order Midtrans pada agregat DB audit.

### F03 — Midtrans fulfillment belum aman/atomik

`src/lib/payments/midtrans.server.ts:206–390`:

1. Order ditandai `paid` dan `access_granted=true` sebelum grant selesai.
2. Error dari sejumlah item/grant/video/user writes tidak diperiksa.
3. Retry untuk row paid/access_granted langsung sukses tanpa memperbaiki grant yang gagal.
4. Tidak ada transaksi DB bersama, locking/concurrency receipt, atau durable settlement Midtrans.
5. Upsert module grant memakai `created_at`; skema produksi grant memiliki `granted_at`, bukan `created_at`.
6. `paymentDetails` tidak digunakan untuk binding nominal/provider/order/currency.

Webhook `api/webhooks/midtrans/route.ts:18–35` serta reconcile action mengabaikan result kegagalan fulfillment. HTTP 200 atau UI paid tidak membuktikan penerbitan akses berhasil.

### F04 — Verifikasi status Midtrans perlu diperkuat

- SHA-512 timing-safe sudah ada, tetapi signature tersebut tidak mengikat `transaction_status`/`fraud_status` yang dipercayai webhook.
- Sebelum settlement perlu inquiry otoritatif dan binding response ke order, nominal, provider/environment dan transaction identity tersimpan. Replaying signed payload dengan perubahan field status yang tidak ikut hash harus ditolak.
- Tidak ada uji penyerangan webhook/mutasi data pada audit ini.

### F05 — Hak Paket 1 vs Paket 2/3 belum terpenuhi konsisten

- Modular Midtrans memberikan module grants **dan** program-wide `video_access` junior (`midtrans.server.ts:265–322`), bertentangan dengan hak per-modul.
- Paket mentoring/bootcamp hanya memperoleh video dan perubahan role; tidak dibuat enrollment yang terikat batch/program (`:323–368`). Status paid tidak berarti mentoring, jadwal, dan BNSP aktif.
- Jalur admin legacy meminta proof dan pending status; tidak otomatis menjadi jalur penyelesaian order gateway yang sudah paid.
- Cancellation legacy mengganti notes penyimpan token tanpa konfirmasi pembatalan provider. Perlu state machine untuk invoice yang masih payable, rekonsiliasi, dan larangan anjuran membayar ulang pada hasil tidak pasti.

### F06 — Konfirmasi manual Paket 2/3 masih punya mismatch verifikasi

- Hilangnya kolom tier sudah diperbaiki pada DB. Namun `admin/marketing/actions.ts:970–1021,1130–1167` memeriksa `video_access` pembeli dengan sessionClient admin.
- Policy SELECT `video_access` produksi hanya `auth.uid() = user_id`; tidak ada SELECT admin untuk row pembeli lain.
- Akibat kontrak tersebut, RPC definer dapat meng-commit akses tetapi pembacaan postcondition sesi admin tidak melihat row lalu mengembalikan `requires_review`. Ini analisis source–policy, **belum direproduksi dengan transaksi manual live**.
- Perlu read receipt/admin RPC terotorisasi yang konsisten dengan postcondition, bukan menganggap penambahan tier membuat seluruh alur selesai.

### F07 — Transfer manual modular belum operational

Runtime memanggil `create_modular_checkout_order` / `confirm_modular_checkout_order`, tetapi routine tidak ada. Foundation Phase 3 memang bukan pemasangan alias legacy manual. Tetap jangan menawarkan jalur yang belum punya kontrak backend.

## 4. Matriks fitur marketing

| Area | Kondisi source/database | Status penerimaan |
|---|---|---|
| Homepage, daftar/detail program, kurikulum | Data program/tier/legacy curriculum ada; HTTP publik 200 | Ada dan dapat dirender, belum seluruh variasi/i18n/SEO/CMS diuji |
| CMS halaman marketing | `marketing_content` ada, tetapi reader/writer tidak terbukti terhubung ke semua section homepage/about/FAQ | Parsial; perubahan DB belum dibuktikan mengubah halaman yang dimaksud |
| Login/register/Google | Source + trigger signup ada; users.role default NULL; Google config tersedia | Implementasi ada dan tes offline lulus; tidak mengulang login provider browser saat audit |
| Recovery password | Helper Supabase recovery ada | Email template, callback/recovery dan pengiriman real belum diuji ulang; custom SMTP_* lokal tidak ada bukan bukti Supabase auth email mati |
| Akun pembeli | Own-profile action implemented | Belum diuji save/reload lintas sesi nyata |
| Belajar mandiri/modular | Tabel ada, modul+lesson kosong; admin authoring diblokir ACL | Belum dapat menyelesaikan pembelian modular operasional |
| Playback/kunci akses | Server authorized video projection sudah ada | Legacy paid URL DB masih terbuka; player umumnya iframe, belum HTML5 MP4/WebM |
| Upload materi/video | Form marketing/modul berupa URL, bukan upload file ke Storage | Belum ada upload media marketing lengkap; Storage sendiri juga perlu pembatasan |
| Checkout Midtrans semua paket | Token adapter/UI ada | Terblokir kontrak skema/trigger dan belum lolos integritas settlement |
| Duitku lama | Canonical schema/routine ada, kredensial/account/approval belum ada | Nonaktif; source/payment provider acceptance belum membuktikan layanan aktif |
| Manual bundle expert/complete | Tier dan RPC ada | Perlu perbaikan izin postcondition serta tes commit/receipt live |
| Manual modular | RPC legacy manual belum ada | Belum operational |
| Kelas Saya / learner library | Membaca order, grant, video, enrollment | Harus diuji ulang setelah pembenahan entitlement; label order paid bukan bukti hak lengkap |
| CRM/leads | Data/view ada | Fungsi admin ada, isolasi view publik belum aman |
| Riwayat chat pembeli | Source mengharuskan RPC akses/membership | RPC belum ada; policy chat lama juga tidak aman |
| Publikasi portofolio | UI/helpers consent dan moderation ada | Tabel consent dan RPC belum ada; unavailable/fail-closed |
| Notifikasi buyer | own-user actions ada | Policy app_is_lms_member menolak role NULL; LMS members justru punya scope DB terlalu luas |
| Pengingat kelas | Kode/log upsert ada | `class_reminder_logs` belum ada; pengiriman email/worker belum diuji |
| Sertifikat publik | Helper verifikasi ada | Belum E2E dengan sertifikat known-valid/invalid; Storage certificate policy perlu diperketat |
| Admin marketing dashboard | Stat/page tracking ada | Error tracking bisa tertelan; link `/admin/marketing` tidak memiliki page.tsx entry |
| Manfaat BNSP Paket 3 | Kode LMS terkait ada | `bnsp_progress` tidak ada; tidak boleh disamakan dengan checkout lunas |

Tambahan kualitas: fallback program statis dapat menutupi katalog DB yang tidak tersedia; badge ownership di landing tidak memeriksa expiry/provenance selengkap authorization belajar; sejumlah error CMS/katalog/notifikasi menjadi array kosong atau feedback hilang. Perlu membedakan empty-result dari backend failure.

## 5. Pengujian aktual

### Suite Node lengkap

```bash
node --test --test-concurrency=2 tests/*.test.cjs
```

53 file, selesai 402.098 detik, exit **1**:

| Metrik TAP | Nilai |
|---|---:|
| Tests | 2.838 |
| Pass | 2.734 |
| Fail | 104 |
| Cancelled / skipped | 0 / 0 |

**104 = 86 failing leaf tests + 18 failed parent groups**; bukan 104 bug aplikasi yang berbeda.

| File | Leaf gagal | Parent gagal | Klasifikasi |
|---|---:|---:|---|
| admin-order-confirmation-ui.test.cjs | 20 | 5 | Harness menolak import checkout/actions sebelum perilaku diuji |
| marketing-security.test.cjs | 11 | 3 | Fixture ID seperti admin-1/buyer-1 tidak lolos strict UUID auth |
| module-landing-flow.test.cjs | 4 | 2 | 3 import harness belum dimock, 1 ekspektasi copy Duitku lama |
| order-revocation-provenance.test.cjs | 45 | 7 | Mock tidak mengizinkan dynamic import sensitive-read-auth.server |
| tier-fail-closed-security.test.cjs | 6 | 1 | Mock sensitive-read-auth.server tidak tersedia |

Interpretasi: 85 leaf failures terkait harness/fixture, satu copy contract mismatch. Jangan memperbaiki dengan melemahkan auth production. Harness yang gagal juga berarti branch yang dituju belum tervalidasi pada run tersebut.

Semua **16 Midtrans unit tests lulus**, tetapi mock database tidak menegakkan grants/RLS/FK/triggers/transaction. Karena itu kelulusan ini tetap dapat terjadi saat checkout nyata diblokir database.

### TypeScript

- WSL `node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false`: **timeout 300 detik**, log kosong; bukan lulus.
- Ulang pada Windows host dari workspace yang sama: `node.exe node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false`: **exit 0**, output `AUDIT_WINDOWS_TSC_EXIT=0`.
- Typecheck lulus tidak memverifikasi schema/permissions runtime.

### HTTP smoke lokal tanpa login

| Route | Hasil akhir |
|---|---|
| `/` | 200 |
| `/programs` | 200 |
| `/program/outsystems-developer` | 200 |
| `/belajar-mandiri/outsystems-developer` | 200 |
| `/pembeli/login` | 200 |
| `/pembeli/register` | 200 |
| `/checkout?program=outsystems-developer&tier=complete` | Redirect ke `/pembeli/login`, final 200 |
| `/admin/marketing` | Redirect ke `/login`, final 200; tidak membuktikan route admin ada/setelah-login berjalan |

Tidak ada klaim submit, pop-up Snap, transfer simulator, upload, atau akses belajar E2E hanya dari HTTP 200.

### REST HEAD anonim produksi

- Active programs: 200, 2 rows.
- Safe module/lesson ID: 200, 0 rows (column-level safe metadata, bukan full-table SELECT/write).
- Lesson private `video_url`: 401 (ditolak).
- Legacy curriculum `video_url`: 200, 13 rows.
- CRM email/phone projection: 200, 1 row (body tidak diambil).
- Payment accounts ID: 200, 2 rows (public destination read memang dibutuhkan; write policy berbeda dan bermasalah).
- Enrollment ID anonim: 200, 0 rows (RLS memfilter).

## 6. Urutan penyelesaian yang disarankan

1. **Amankan sebelum transaksi**: CRM view, rekening pembayaran, legacy checkout writes, enrollment, chat membership, sync RPC, legacy paid video URL, Storage proofs/materials, notification actions. Jangan mencampur file draft migrasi lama secara acak; sebagian exact-baseline guard sudah tidak cocok setelah Phase 3 + tier terpasang.
2. **Satukan kontrak Midtrans dan DB**: provider-aware ledger/intent/invoice/settlement, validasi amount/reference/environment, transaksi atomik + idempotency + replay repair. Tetapkan pemilihan batch/admin fulfillment bundle secara eksplisit. Jangan mematikan trigger canonical atau menghapus order_kind untuk sekadar melewatkan error.
3. **Selesaikan authoring admin modul/lesson** lewat RPC/admin boundary, termasuk draft/publish/archive dan safe public projection.
4. **Selesaikan alur manual bundle/modular yang benar-benar akan ditawarkan**, termasuk postcondition dan pembatalan.
5. **Pasang dependency fitur sekunder** (chat/portfolio/notification/reminder/BNSP) melalui migrasi reviewed sesuai katalog terkini, lalu CMS/upload/player dan error feedback.
6. **Perbaiki harness tanpa melemahkan proteksi**, tambah installed-schema tests dengan role nyata di lingkungan terisolasi, lalu browser + Midtrans sandbox E2E.

### Acceptance minimum sebelum disebut selesai

- Public/buyer tidak bisa membaca CRM/private paid URL atau menulis rekening/enrollment/hak orang lain lewat DB/Storage/RPC langsung.
- Admin create/read/update/publish/archive modul+lesson benar-benar berhasil, nonadmin ditolak.
- Checkout Midtrans modular dan bundle menghasilkan scope/snapshot yang cocok dengan database; provider dispatch tidak terduplikasi saat retry/unknown.
- Salah amount/provider/status/reference ditolak. Webhook replay, race dengan reconcile, failpoint grant, dan crash tidak menghasilkan paid/access-ready palsu.
- Pembelian 1 modul hanya membuka modul itu; Paket 2/3 punya enrollment/batch/tier dan manfaat yang jelas, tidak hanya role/video.
- Manual confirmation diverifikasi setelah commit dengan receipt yang terlihat admin; cancellation tidak menghilangkan provenance atau mendorong double payment.
- Google/signup/recovery, buyer profile, library, playback, chat, portfolio, notifikasi dan Storage diuji dengan role nyata, termasuk negatif.
- Full test suite hijau; typecheck/build dan browser/provider receipts disimpan. Source/mock tests tidak dilabeli sebagai produksi/E2E.

## 7. Artefak dan tanggung jawab

Log audit lokal:
- `/tmp/e17-marketing-audit-tests.tap`
- `/tmp/e17-marketing-audit-failures.json`
- `/tmp/e17-marketing-audit-tsc.log` (run timeout)
- `/tmp/e17-marketing-audit-windows-tsc.log` (exit 0)
- `/tmp/e17-marketing-audit-http.json`
- `/tmp/e17-marketing-audit-anon-head.json`
- `/tmp/e17-marketing-audit-head-security.json`
- `/tmp/e17-marketing-audit-before.status`, `/tmp/e17-marketing-audit-after.status` (identik sebelum laporan ditulis)

Subagen hanya melakukan review/audit; tidak ada pekerjaan implementasi coder pada permintaan ini. Koordinator menjalankan query metadata, REST HEAD, Node tests, Windows typecheck/HTTP smoke dan menyusun laporan. Koreksi kode aplikasi langsung: **tidak ada**. Tidak ada commit/push/migrasi/deploy.
