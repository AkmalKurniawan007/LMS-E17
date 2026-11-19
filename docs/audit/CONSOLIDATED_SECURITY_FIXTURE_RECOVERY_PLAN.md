# Rancangan Fixture Keamanan Konsolidasi dan Recovery

## 1. Status, otorisasi, dan atribusi

**DITERIMA sebagai RANCANGAN LOKAL TERBATAS, bukan fixture SQL siap eksekusi atau bukti keamanan database.**

Paket ini berisi data fiktif, spesifikasi skenario, validator offline, dan rancangan recovery. **Item 7 belum ditutup seluruhnya**: penulisan fixture SQL, penyiapan kasus blocked, eksekusi staging, dan pembuktian recovery nyata belum dilakukan maupun diizinkan. Lima belas kelompok backlog 4–18 tetap terbuka.

Seluruh migrasi `000004–000012` tetap **draf lokal — JANGAN dijalankan**. Hanya penerapan `000001–000003` pada `e17course-staging` PostgreSQL 17.11 yang pernah dilaporkan pengguna; bukan hasil inspeksi live sesi ini.

- **Coder** `coder-security-fixture-plan`, profil `coder`, model `nine-router/pi`: paket awal dan lima revisi. Enam review koordinator menolak penerimaan meskipun tes coder lulus, karena masalah relasi, source fidelity, validator, skenario, dan recovery.
- **OpenAI**: review, reproduksi, dan pengujian; lalu **mengambil alih implementasi substantif yang tersisa setelah izin eksplisit pengguna**. Validator dan tes direfactor, manifest disesuaikan, serta dokumen ini diselesaikan. Ini bukan sekadar koreksi kecil atau hasil coder yang langsung diterima. Tidak ada pergantian model/provider atau agen tambahan.
- Tepat empat berkas teknis/rancangan baru:
  1. `docs/audit/security_fixture_plan.json`
  2. `docs/audit/CONSOLIDATED_SECURITY_FIXTURE_RECOVERY_PLAN.md`
  3. `scripts/validate_security_fixture_plan.py`
  4. `tests/test_security_fixture_plan.py`
- Checkpoint/prompt diperbarui koordinator secara terpisah. Tidak ada perubahan aplikasi, helper, SQL, migrasi, fixture lama, tes lama, konfigurasi, environment, atau dependensi dalam lingkup ini.
- Tidak ada koneksi DB, SQL engine/parser/dryrun, app/server/browser, network/email, commit/push, maupun deploy.

Snapshot awal: `/tmp/e17-fixture-plan-before.ym8l1zbb/manifest.json`, **328 teks terpilih**. Snapshot sebelum takeover: `/tmp/e17-fixture-takeover-before.e8a3st8r/manifest.json`, enam berkas terpilih beserta salinan. Snapshot `/tmp` bukan dependensi tes dan dapat hilang; jangan merekonstruksi bukti historis yang sudah hilang.

## 2. Isi manifest dan fidelitas sumber

Data menggunakan UUID berawalan `70000000-`, email tepat `@example.invalid`, URL HTTPS dengan authority tepat `example.invalid` tanpa port/kredensial, dan username lowercase alfanumerik/hyphen sepanjang 1–80 karakter. Tidak ada akun nyata, password, secret, atau signed JWT.

Inventori: 9 aktor, 2 program LMS, 2 program marketing, 2 batch, 3 tier katalog, 3 order (dua confirmed dan satu pending), 1 grant video junior independen, 1 assignment mentor, 4 enrollment bertier eksplisit, 3 room, 7 participant, 3 message, 2 certificate, dan 4 baris consent.

### Relasi dan aturan data terpilih

- `marketing_programs.lms_program_id` mengacu ke `public.programs`. Tier katalog mengacu ke program marketing, sedangkan batch mengacu ke program LMS. `checkout_orders.program_id` dan `video_access.program_id` adalah representasi teks UUID program marketing.
- `public.programs` tidak memiliki `slug`/`short_name`; field tersebut milik program marketing. `notes`, actor `key`, dan simbol assertion adalah metadata rancangan, bukan kolom SQL baru.
- Enrollment yang terhubung order harus cocok pemilik dan pemetaan program LMS batch-nya. Tier seed baru wajib `expert`, `complete`, atau `bootcamp`; tidak ada NULL/junior/default/backfill/promotion otomatis.
- Enum enrollment sumber: `aktif`, `lulus`, `tidak lulus`, `mengundurkan diri`, `tidak_lulus`, `mengundurkan_diri`, `nonaktif`. Bukan `selesai`/`menunggu_verifikasi`.
- Harga order seed dicocokkan dengan katalog aktif. Ini **batas rancangan fixture**, bukan klaim harga historis/diskon/upgrade selalu sama dengan harga katalog sekarang. Fixture ini tidak memodelkan diskon historis.
- Grant terkait order harus cocok user/program dan pemetaan video: junior → junior; expert/complete/bootcamp → expert. Video bukan grant kelas/LMS/BNSP/chat. Buyer role NULL dalam fixture ini tidak memiliki enrollment; ini aturan data fixture, bukan klaim constraint umum database.
- Direct room seed mempunyai tepat dua participant berbeda; message sender harus participant. Message historis tidak membuktikan hak kirim saat ini.
- Consent mengikuti cabang CHECK `000012`, termasuk false + belum pernah consent yang boleh mempunyai withdrawal timestamp. Moderasi true bukan opt-in, resume tidak memulihkan consent withdrawn/absent. Consent adalah bukti current state, bukan audit log immutable.
- UUID seed deterministik tidak berarti UUID hasil RPC/trigger juga memakai prefix tersebut. Side effect acak harus diinventarisasi dan diperiksa lewat relasi serta baseline seluruh tabel.

### Bukti sumber lokal yang direview

| Draf / sumber | Kontrak yang menjadi dasar rancangan |
|---|---|
| `supabase/migrations/20261019000004_checkout_buyer_write_security.sql` | Mutasi order browser ditutup; penulis checkout kompatibel harus tersedia sebelum DDL. |
| `supabase/migrations/20261019000005_enrollment_mutation_security.sql` | IUD enrollment admin-only, RLS dan row guard. |
| `supabase/migrations/20261019000006_explicit_enrollment_tier.sql` | Tier eksplisit pada seed baru; legacy NULL, self-contained admin RPC tier dan audit atomik. |
| `supabase/migrations/20261019000007_batch_mentor_mutation_security.sql` | Batas mutasi assignment mentor. |
| `supabase/migrations/20261019000008_enrollment_read_isolation.sql` | Owner/admin/current assigned mentor SELECT, bukan broad read. |
| `supabase/migrations/20261019000009_chat_membership_mutation_security.sql` | Browser membership mutation dibatasi; RPC direct room current canonical relation. |
| `supabase/migrations/20261019000010_chat_access_isolation.sql` | Membership **dan** relasi kelas; inactive history berbeda dari active send. |
| `supabase/migrations/20261019000011_certificate_mutation_security.sql` | Mutasi certificate admin-only; SELECT lama tidak menjadi DTO publik minimal. |
| `supabase/migrations/20261019000012_portfolio_publication_consent.sql` | Owner consent dan admin moderation terpisah, masing-masing RPC. |
| `docs/staging/01_public_schema_baseline.sql:151–159,261–365,929–940,976–986,1048–1061,1268–1317,1493–1499,1626–1637,2673–2682` | Enum, schema, mapping, dan RPC konfirmasi lama. Nomor baris adalah rujukan sumber lokal, bukan bukti katalog live. |

`confirm_checkout_order` **sudah** admin-guarded dan row-locking sebelum draf 4. Signature yang dirancang: `p_order_id`, `p_batch_id`, `p_admin_notes`, `p_expires_at`; kembalian UUID enrollment (nullable untuk jalur tertentu), bukan receipt JSON buatan. Kasus pending expert pada fixture memakai existing enrollment Student A dan mencantumkan prasyarat 5+6.

Dependensi keras sumber: 5→6; 5+6+7→8→9→10. Tidak semua nomor draf bergantung pada seluruh nomor sebelumnya. Prasyarat skenario juga mencakup cohort aplikasi yang direncanakan; itu tidak mengubah dependensi DDL. `requireCapability` memerlukan kolom tier 6 bahkan ketika hasil akhirnya video-only. Baca analisis terpisah `MIGRATION_APPLICATION_COMPATIBILITY_000004_000012.md`; tidak ada izin bulk/wildcard application.

### Kontrak lapisan aplikasi, bukan hasil SQL

- `src/lib/public-certificate.server.ts:getPublicCertificate(rawToken)` mencari nomor/code, bukan ID certificate. Wrapper `state/data`; DTO tepat `recipientName, certificateNumber, programName, batchName, issuedAt, status`. Code verifikasi, URL file, raw IDs, skor, kontak, dan audit revoke tidak dipublikasikan. Omission berbeda dari property null.
- `src/lib/public-portfolio.server.ts:getPublicPortfolio(rawUsername)` memakai username kanonikal. DTO tepat `fullName, tagline, bio, certificates`; certificate anak hanya `certificateNumber, programName, batchName, issuedAt, status` valid. Tidak ditemukan bila withdrawn/suspended; tidak ada field fiktif `is_found`/`lookup_state`.
- `src/lib/access-tier.server.ts:requireCapability(userId, batchId, cap)` memakai `batchId=null`, `cap='video_materi'` untuk video independen. Permintaan `live_session` dari junior menghasilkan error aplikasi `FORBIDDEN_TIER_ACCESS`, bukan SQLSTATE `42501`.
- Ekspektasi DAL adalah **desain pengujian aplikasi masa depan**. Validator tidak mengimpor/menjalankan TypeScript, SDK, server-only DAL, RLS, atau browser.

## 3. Skenario, isolasi, dan batas validator

Manifest memuat **53 skenario: 48 `DESIGNED_NOT_EXECUTED`, 5 `BLOCKED_SETUP`**. Tidak ada status runtime PASS.

Kasus blocked tetap:
- `SCEN-000006-07` — update non-tier legacy NULL.
- `SCEN-000006-08` — perubahan legacy NULL ke bootcamp beserta audit.
- `SCEN-000006-09` — audit fault injection/atomic rollback.
- `SCEN-000010-04` — direct room malformed.
- `SCEN-000010-05` — membership lintas batch untuk mengisolasi batch boundary.

Tidak boleh menyelesaikan blocked setup dengan menonaktifkan trigger, replica mode, membuka grant/policy, menyisipkan NULL baru setelah guard 6, backfill, purge, atau commit fixture. Bentuk disposable setup memerlukan rancangan dan izin terpisah.

`scenario_isolation` berlaku bagi setiap skenario: mulai dari canonical seeded baseline, batalkan perubahan skenario kembali ke baseline itu, dan akhiri fixture dengan rollback tanpa commit. Override yang tidak sesuai ditolak. Subtransaksi/savepoint masa depan harus menangani expected denial secara terisolasi, bukan membiarkan failed transaction mencemari seluruh rangkaian. Ini rancangan harness, belum diuji database.

Validator memakai satu registry skema untuk operasi utama dan setup: required/optional field, tipe scalar, enum, reference type, URL/timestamp, dan target–operation–layer. Simbol ID baru harus bertipe, unik dalam skenario, tidak menimpa seed, dan sesuai payload INSERT atau blocked setup. Origin default diturunkan dari operasi INSERT versus blocked case; simbol tidak memberikan otorisasi atau membuktikan setup telah dilaksanakan. Setup yang dimodelkan harus menyebut aktor admin authenticated; context tersebut menjadi default eksplisit rancangan bila field context tidak ditulis, bukan elevation diam-diam.

Assertion mempunyai entity/field/type/operator yang diperiksa. `consent:<UUID>` berbeda dari user UUID. `query_result`, result wrapper, `row_count`, `participant_count`, `is_valid_uuid`, dan `keyset` adalah **proyeksi/asersi harness**, bukan kolom tabel atau field tambahan DTO. Result symbols hanya tersedia bagi target terkait. Coverage memeriksa varian terpilih berdasarkan target/operasi/aktor/outcome, bukan prefix ID atau sekadar jumlah; mengganti kasus denial dengan duplikasi allowance tidak meloloskan coverage.

**Batas penting:** validator bukan simulator PostgreSQL/RLS maupun evaluator kebenaran seluruh pre/poststate. Ia memeriksa skema dan relasi terpilih serta kelengkapan varian yang didefinisikan. Ia tidak membuktikan outcome izin, policy/ACL/trigger live, atomicity, konkurensi, cache/privacy setelah data terkirim, signed JWT, eligibility/provenance certificate, atau bahwa setiap consumer aplikasi telah diaudit. Validasi yang hijau tidak menghapus gerbang runtime maupun review manusia. Metadata/schema registry sengaja dibatasi ke bentuk manifest ini, bukan schema umum seluruh database.

## 4. Gerbang eksekusi masa depan — tidak diizinkan sesi ini

1. Izin pengguna terpisah dan verifikasi manual identifier proyek `e17course-staging` pada dashboard/parameter koneksi. Nama DB `postgres` bukan bukti staging.
2. Review metadata/DDL/cohort aplikasi dan inventori trigger/outbound lengkap. `outbound_trigger_effects_status` tetap `BLOCKED_PENDING_REVIEW`. Efek email/network eksternal **tidak** dapat dibatalkan dengan rollback DB; unknown effect memblokir eksekusi.
3. Dedicated staging diketahui kosong/bersih sesuai baseline disetujui pada semua **17 tabel terpilih** di `staging_table_inventory`; berhenti pada data tak diharapkan atau collision. Jangan menghapus data untuk meloloskan guard. Inventori ini minimum yang diketahui, bukan jaminan tidak ada tabel/efek tambahan.
4. Fixture masa depan hanya satu transaksi luar yang diakhiri pembatalan, tanpa commit data. Setiap migrasi skema punya transaksi/commit independen; fixture rollback tidak membatalkan migrasi yang sudah commit.
5. Simulasi role/claims SQL harus dipisahkan dari konteks istimewa dan dibersihkan antaraktor; bukan signed JWT REST/PostgREST. Tidak ada simulasi tersebut dilakukan sekarang.
6. Negatif UPDATE/DELETE dapat menghasilkan zero rows atau error sesuai lapisan. Asersi harus memeriksa physical poststate secara privileged, bukan hanya kode error atau hasil actor yang tersaring RLS.
7. Bukti awal/akhir mencakup count dan digest per tabel, relasi ID dinamis, serta efek trigger yang telah diinventarisasi. Prefix UUID saja tidak cukup. Tidak ada SQL fixture/diagnostik baru dibuat di paket ini.

Fixture Fase 3 `staging_signup_role_regression.sql` adalah bukti historis signup/CRM, tidak diizinkan replay; bukan contoh enrollment tierless. Fixture Fase 4B-0 `staging_enrollment_mutation_regression.sql` memang tidak kompatibel diputar ulang tanpa perubahan setelah 6 karena INSERT tierless (atau bisa lebih dahulu berhenti pada precheck). Jangan replay fixture/baseline/historical tier migration atau memperlakukan modifikasi fixture sebagai izin eksekusi.

## 5. STOP dan recovery yang direncanakan

| ID / kondisi | Tindakan dan bukti yang diperlukan |
|---|---|
| RECOV-01 metadata precheck gagal | STOP; jangan memaksa schema/constraint/grant berubah. Batalkan transaksi pada koneksi sama, minta acknowledgement, diagnosis read-only di lingkup berizin. |
| RECOV-02 denial salah error/poststate | STOP. Error UNIQUE/FK bukan bukti authorization denial. Rekonsiliasi actor/claims dan physical state; rollback acknowledged beserta postcheck. |
| RECOV-03 NOWAIT lock failure | STOP, tanpa retry tak terbatas atau menghapus NOWAIT. Failed/aborted transaction bukan rollback tuntas; perlu rollback acknowledged pada koneksi sama dan inspeksi privileged state/session/lock. NOWAIT bukan fitur semua draf 4–6. |
| RECOV-04 aborted/open transaction | Jangan commit atau melanjutkan DML di transaksi gagal. Minta pembatalan eksplisit pada koneksi sama beserta acknowledgement dan postcheck sebelum langkah baru. |
| RECOV-05 timeout/koneksi hilang | UNKNOWN/UNCERTAIN. Timeout klien tidak membuktikan backend berhenti/transaksi bersih. Inspeksi read-only baru perlu izin terpisah; rekonsiliasi backend/session, metadata commit, dan data. Objek tidak terlihat di katalog bukan bukti abort selesai. |
| RECOV-06 bukti akhir fixture rollback | Acknowledgement pembatalan dan perbandingan count/digest seluruh tabel terpilih dengan baseline, bukan hanya prefix. Sertakan auth/users/leads/audit, ID hasil RPC/trigger, serta unknown outbound gate. Jangan klaim bersih sebelum bukti lengkap. |
| RECOV-07 migrasi sebelumnya sudah commit | STOP. Transaksi migrasi gagal masih perlu acknowledged rollback; migrasi terdahulu tetap commit. Tidak ada auto-revert sembilan berkas, replay, down-migration tidak direview, atau penghapusan data. |
| RECOV-08 usulan pelonggaran keamanan | Tolak membuka grant/policy, mematikan trigger, replica bypass, atau fallback aplikasi lama yang permissive. Pemulihan membutuhkan rancangan kompatibel, bukan mengembalikan paparan. |

Ketersediaan backup/PITR, izin operasional, dan rencana pemulihan live belum dibuktikan. Jangan mengartikan prosedur ini sebagai izin koneksi atau restore.

## 6. Verifikasi lokal yang benar-benar dijalankan

Sesudah takeover dan koreksi final OpenAI:

- `python3 -B scripts/validate_security_fixture_plan.py docs/audit/security_fixture_plan.json` — **exit 0**; bounded selected offline checks only, NOT runtime DB security proof.
- `python3 -B tests/test_security_fixture_plan.py` — **119 unittest, 0 failure/error/skip, exit 0**. Suite menjalankan validator produksi, bukan salinan logika.
- Satu tes bentuk nested mengulang **6.460 subkasus**. Ini bagian dari 119 unittest, bukan ribuan skenario keamanan database. Loop lain mencakup seluruh required parameter dan unknown key pada operasi utama/setup.
- Repro koordinator `/tmp/e17-fixture-plan-review5-probes.py`: **14 negatif ditolak, 0 crash/failure**. Kasusnya dipindahkan ke tes repositori sehingga keberadaan `/tmp` tidak diperlukan oleh tes.
- Enam probe Review6 (migration object dict, keyset nested dict, message object, tier invalid, URL checkout eksternal, symbol overwrite) juga ditolak tanpa crash. Tes tambahan mencakup namespace, enum, scalar strict, relasi, tanggal, consent, exact DTO/omission, parameter, setup, prerequisite, coverage, valid variations, dan CLI malformed input.
- Tes luas takeover awal sempat menemukan raw membership check pada INSERT id malformed; diperbaiki dengan hanya menjalankan pemeriksaan relasi setelah parameter lengkap lolos validasi. Angka 119 di atas adalah run final setelah koreksi, bukan run awal yang gagal.
- Log: `/tmp/e17-fixture-final-{cli,tests,probes,boundary}.log`. Node 877 dan Python lama 113 adalah hasil historis scope aplikasi sebelumnya, **tidak diulang**. Tidak ada typecheck/lint/build/browser/SQL/runtime proof.

Perbandingan snapshot 328: **326 teks lama identik, dua dokumen koordinator berubah, nol hilang**, ditambah tepat empat berkas allowlist baru. Ini attestation teks terpilih, bukan seluruh working tree/config/binary/cache/data/env. Hasil takeover memodifikasi empat berkas hasil coder; aplikasi, migrasi, fixture lama dan tes lama dalam manifest tetap byte-identik. Lihat checkpoint untuk hash final dan rincian scope.
