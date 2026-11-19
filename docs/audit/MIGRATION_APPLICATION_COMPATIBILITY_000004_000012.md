# Kompatibilitas aplikasi–database 000004–000012

## Status dan batas bukti

> **Pembaruan pascakajian:** mismatch timestamp `created_at` pada sertifikat admin/laporan yang dicatat dalam matriks, bagian C, gerbang5 dan usulan langkah berikut di bawah **telah diperbaiki dan diterima sebagai patch lokal terbatas** pada scope sesudah analisis ini. Lihat `ADMIN_CERTIFICATE_ISSUED_AT_SECURITY.md` dan checkpoint: query/pemetaan/tabel/preview/ekspor kini memakai `issued_at`, tanggal invalid netral, error query dibedakan dari kosong. Uraian mismatch berikut merupakan bukti keadaan sebelum patch, bukan tugas yang harus dibuat ulang. Verifikasi final patch:877Node/47suites,37tesbaru di4TZ, sintaks3nolerror; bukan bukti staging/browser/build. Dependensi DDL, risiko storage/otorisasi/provenance dan larangan menjalankan4–12 tetap berlaku. Item14 masih terbuka sebagai kelompok, hanya subtemuan timestamp yang selesai lokal.

**Item 3 diterima sebagai ANALISIS SUMBER LOKAL, bukan penerimaan rollout atau izin eksekusi. Semua 000004–000012 tetap draf JANGAN dijalankan.** Tidak ada agen aktif setelah penutupan ini.

Analisis awal dan revisi oleh `coder-migration-compatibility`, profil `coder`, model `nine-router/pi`, read-only. OpenAI meninjau sumber secara independen, meminta revisi, mengoreksi kesimpulan/referensi tersisa, dan menulis dokumentasi ini. Tidak ada kode aplikasi, SQL, fixture, atau tes repositori yang diubah pada lingkup ini. Header audit moderasi admin yang tertinggal juga diselaraskan oleh OpenAI dengan penerimaan historis di checkpoint.

Hanya penerapan 000001–000003 pada staging PostgreSQL 17.11 yang dilaporkan pengguna sebelumnya. CSV fase 3 berisi 10 PASS/0 FAIL dan laporan rollback fixture adalah bukti historis, bukan pemeriksaan kondisi database saat ini. Baseline `docs/staging/01_public_schema_baseline.sql` adalah sumber historis, bukan inspeksi live. Tidak ada koneksi database, SQL/engine/parser/dryrun, app/server/browser/network, pembacaan secret, install/config, commit/push/deploy pada kajian ini.

Verifikasi kali ini berupa pembacaan/pencarian sumber dan perbandingan hash manifest terpilih. **Tidak ada pengujian regresi baru.** Hasil 840 Node/113 Python/sintaks 5 berkas adalah hasil penutupan admin moderasi sebelumnya, tidak diuji ulang. Hasil mock/struktur/sintaks tersebut bukan bukti PostgreSQL/RLS/REST/JWT/browser/concurrency/cache/typecheck/lint/build.

## Cara membaca matriks

- Angka pendek di bawah merujuk berkas `supabase/migrations/202610190000NN_*.sql` yang disebut pada kolom pertama, bukan perintah wildcard.
- Prasyarat SQL adalah objek/kondisi yang diperiksa teks draf; **bukan daftar lengkap izin dan keadaan live**. Semua draf tetap memerlukan kontrak skema, role/ACL, owner/executor, dan policy sesuai sumber. Lingkungan target PG17+ diperlukan antara lain karena hak `MAINTAIN`.
- Old app berarti implementasi sebelum patch domain terkait, bukan satu versi rilis yang telah diinventarisasi lengkap. New app berarti patch lokal yang ditinjau. Kombinasi versi di bawah adalah penilaian sumber, bukan hasil eksekusi.
- Urutan numerik 4→5→6→7→8→9→10→11→12 adalah **urutan konservatif yang diusulkan**, bukan sembilan dependensi keras berantai.
- Error gateway dapat berbeda dari SQLSTATE: kolom/RPC hilang dapat muncul sebagai error schema cache PostgREST. Fail-closed tidak berarti fitur tersedia atau database lama aman.

## Matriks sembilan draf

| Draf dan domain | Prasyarat SQL utama / hubungan antardraf | Old app + new DB | New app + old DB / cohort aplikasi |
|---|---|---|---|
| **000004 — `20261019000004_checkout_buyer_write_security.sql`**, checkout_orders | Baseline tabel+RLS, policy `orders_user_read_own`/`orders_admin_all`, signature `confirm_checkout_order(uuid,uuid,text,timestamptz)`; postcheck RPC SECDEF/EXECUTE dan trusted grants. Tidak memeriksa hasil 000005–000012 atau helper fase 3 sebagai dependensi keras. | INSERT pembeli via session lama kehilangan hak tulis. Jalur yang memang sudah elevated tidak otomatis putus dan tidak otomatis aman oleh RLS baru. | Writer baru memakai server action terautentikasi/ownership-checked sebelum elevated write. Database lama masih mengizinkan jalur mutasi pembeli di luar validasi action; bukan berarti boleh menulis semua order. **Writer checkout kompatibel harus tersedia sebelum DDL.** Ketersediaan seluruh alur tetap bergantung pada pembacaan tier/domain lain. |
| **000005 — `20261019000005_enrollment_mutation_security.sql`**, enrollments IUD | Fase 3 `app_is_admin`, role guard users; empat policy enrollment baseline. **Tidak bergantung pada 000004.** | Non-admin kehilangan IUD; session admin tepercaya dipertahankan. UPDATE/DELETE dapat menghasilkan nol baris, bukan selalu exception. | Pengamanan aplikasi tidak mengganti pembatasan DB; baseline IUD authenticated masih risiko. Pisahkan kontrak penulisan tier yang baru diperlukan pada 000006. |
| **000006 — `20261019000006_explicit_enrollment_tier.sql`**, tier dan RPC audit | **Memerlukan guard 000005**; menolak kolom/fungsi/objek tier yang sudah ada/parsial. Enam **kolom bernama** audit_logs wajib ada, bukan total tabel tepat enam kolom. | INSERT tanpa tier eksplisit ditolak; unrelated UPDATE legacy NULL tetap diperbolehkan. Tidak ada default/backfill tier. | Payload/query tier dan `set_enrollment_tier` gagal jika kontrak belum tersedia. **Cohort ketat:** writer eksplisit, reader fail-closed, BNSP/LMS/buyer/marketing dan RPC harus terkoordinasi; NULL tidak boleh dianggap bootcamp. |
| **000007 — `20261019000007_batch_mentor_mutation_security.sql`**, batch_mentors IUD | Fase 3 helper/role guard; exact dua kolom UUID, baseline empat policy, ACL/trigger/owner. **Tidak memerlukan 000004–000006.** NOWAIT. | Non-admin tidak dapat mengubah penugasan; admin tetap diizinkan. | Writer admin tidak menutup hak DB baseline bagi non-admin. Elevated DELETE+INSERT tetap memiliki risiko kegagalan parsial yang terpisah dari RLS. |
| **000008 — `20261019000008_enrollment_read_isolation.sql`**, enrollment SELECT | **Fase 3 + 000005/6/7**: tier, guard/policy enrollment dan mentor; exact trigger counts; executor BYPASSRLS; NOWAIT. | Pembacaan raw dibatasi owner/admin/mentor ber-role DB dan terassign; pembaca lama yang mengandalkan akses lintas siswa dapat kehilangan baris/join. Elevated reader lama tetap dapat melewati RLS. | Reader lokal baru memvalidasi sumber/identitas; baseline DB tetap broad SELECT untuk anggota LMS. Public certificate/portfolio harus memakai minimal reader, bukan nested raw enrollment join lama; reminder/direktori elevated perlu cohort validasi aplikasi. |
| **000009 — `20261019000009_chat_membership_mutation_security.sql`**, rooms/participants | **Fase 3 + 000005–000008**: helper assigned mentor/scoped SELECT dan fondasi tier/mentor; enum/FK/policy/trigger/ACL baseline chat; BYPASSRLS executor; NOWAIT. | Direct session INSERT rooms/participants lama ditolak; own last_read_at dipertahankan sesuai hak terbatas. | RPC `get_or_create_direct_chat_room` belum ada: helper baru gagal tertutup tanpa fallback DML. **000009 saja belum menutup akses konten chat**; perlukan cohort 000010 dan helpers baru. |
| **000010 — `20261019000010_chat_access_isolation.sql`**, chat read/send | **Fase 3 + 000005–000009**: satu policy rooms, dua participants, identity trigger/RPC dari 9; baseline messages; exact grants/schema/FK; BYPASSRLS executor; NOWAIT. | Session reader/sender terkena aturan membership DAN relasi kanonikal; inactive history bukan hak send. **Old elevated/service-role code dapat tetap melewati RLS** sehingga DB-only bukan penyelesaian. | Ketiadaan `app_can_access_chat_room` membuat helper baru menolak/list kosong/pesan kosong/tidak mengirim. Ini berbeda dari paparan raw DB baseline: membership lama belum setara relasi kelas kanonikal dan participant SELECT masih luas. |
| **000011 — `20261019000011_certificate_mutation_security.sql`**, certificates IUD | **Fase 3**, exact 11 kolom/6 constraints/4 baseline policy, trust/ACL/owner/BYPASSRLS executor+service role; NOWAIT. **Tidak memerlukan 000004–000010.** | IUD non-admin ditolak; admin tepercaya dipertahankan. SELECT lama tidak diperketat oleh draf ini. | Public minimal DTO dapat membaca dengan elevation yang dibatasi aplikasi, tetapi tidak menutup IUD baseline non-admin atau raw SELECT/storage. Query admin `created_at` tidak sesuai kontrak `issued_at`; cacat lama yang belum diperbaiki. |
| **000012 — `20261019000012_portfolio_publication_consent.sql`**, users moderation dan consent privat | **Fase 3**, users exact 14 kolom/6 policy/role tanpa default dan moderation default true, tepat satu trigger users role sebelum pemasangan; trust/ACL/BYPASSRLS; NOWAIT. **Tidak memerlukan 000004–000011.** | Owner tidak dapat mengubah moderasi sendiri. **Reader publik lama yang tidak memeriksa consent tetap tidak boleh dipakai**, apalagi elevated. DB12 saja tidak membuat public reader lama patuh consent. | Tabel/RPC belum ada: minimal reader dan owner/admin DAL menolak atau unavailable/uncertain sesuai jalur. Cohort reader publik+owner consent+admin moderation; default moderation true BUKAN opt-in dan resume tidak memulihkan consent yang tidak ada/ditarik. |

### Bukti sumber matriks

Referensi berikut menunjuk teks yang ditinjau, tidak menyatakan objek tersebut sudah ada di staging:

1. **4:** `supabase/migrations/20261019000004_checkout_buyer_write_security.sql:1–34,38–93`; `src/app/(lms)/(dashboard)/admin/marketing/actions.ts:164–215,241–424,1346–1430`.
2. **5:** `supabase/migrations/20261019000005_enrollment_mutation_security.sql:1–66`; `docs/audit/ENROLLMENT_MUTATION_SECURITY.md`.
3. **6:** `supabase/migrations/20261019000006_explicit_enrollment_tier.sql:1–66,69–108`; `src/lib/access-tier.server.ts:24–80`; `src/app/(lms)/(dashboard)/admin/batches/tier-actions.ts`.
4. **7:** `supabase/migrations/20261019000007_batch_mentor_mutation_security.sql:1–75`; `src/app/(lms)/(dashboard)/admin/mentors/actions.ts`; `docs/audit/BATCH_MENTOR_MUTATION_SECURITY.md`.
5. **8:** `supabase/migrations/20261019000008_enrollment_read_isolation.sql:1–112`; `src/lib/class-reminders.server.ts`; `src/lib/chat-access.server.ts:386–450`; `docs/audit/ENROLLMENT_READ_ISOLATION_SECURITY.md`.
6. **9:** `supabase/migrations/20261019000009_chat_membership_mutation_security.sql:38–120,177–248,328–416`; `src/lib/chat-membership.server.ts:7–42`; `src/app/(lms)/(dashboard)/mentor/messages/actions.ts:55–58`.
7. **10:** `supabase/migrations/20261019000010_chat_access_isolation.sql:245–410,420–560`; `src/lib/chat-access.server.ts:41–75,123–130,233–240,323–330`; `docs/audit/CHAT_ACCESS_ISOLATION_SECURITY.md` (termasuk risiko old elevated writers/readers).
8. **11:** `supabase/migrations/20261019000011_certificate_mutation_security.sql:1–115,144–163`; `src/lib/public-certificate.server.ts`; `src/app/(lms)/(dashboard)/admin/certificates/page.tsx:67–90`.
9. **12:** `supabase/migrations/20261019000012_portfolio_publication_consent.sql:45–210,710–724`; `src/lib/public-portfolio.server.ts`; `src/lib/portfolio-publication.server.ts`; `src/lib/portfolio-moderation.server.ts`.

## Interaksi precheck dan temuan pemblokir

### A. Rantai keras dan urutan konservatif berbeda

Rantai fondasi baca/chat yang diperiksa sumber adalah **5→6**, lalu **5+6+7→8→9→10**, dengan helper/guard fase 3. Draf 4, 7, 11, 12 tidak memerlukan seluruh nomor sebelumnya. Independensi DDL **tidak membuktikan keamanan urutan rilis aplikasi** atau membolehkan melompati pemeriksaan.

- Draf 8 memerlukan tepat satu trigger non-internal batch_mentors dan dua enrollments (`000008:72–75`); 9/10 memeriksa hasil fondasi terkait lagi (`000009:185–188`, `000010:265–272`). Policy enrollment berubah dari baseline pada 5, lalu SELECT berubah pada 8; policy chat berubah pada 9, lalu lagi pada 10. Mengulang draf lama pada keadaan yang sudah berubah bukan prosedur pemulihan.
- Draf 12 memerlukan tepat **satu** trigger users sebelum pemasangan (`000012:178–180`) dan tepat dua sesudahnya (`710–724`). Draf 4–11 tidak menambah trigger users. Pemeriksaan role guard bernama pada 8–11 bukan syarat total users harus tetap satu. Tidak ditemukan konflik count users akibat urutan konservatif tersebut dalam sumber terpilih; bukan bukti precheck live lulus.
- `000006:19–38` menolak tier/fungsi/objek parsial yang sudah ada. Jika live schema berbeda, STOP untuk analisis, bukan menambahkan IF NOT EXISTS, menghapus objek, atau replay migrasi tier historis.

### B. Fixture enrollment lama tidak kompatibel sesudah 6

`docs/audit/staging_enrollment_mutation_regression.sql:1–8` sendiri membatasi fixture sesudah 5 **sebelum** perubahan tier berikutnya. INSERT pertama tanpa tier pada `34–35` bertentangan dengan guard 6 (`000006:54–57`). Jika script mencapai INSERT tersebut sesudah 6, ia ditolak; precheck lain dapat gagal lebih dahulu. Jangan replay fixture unchanged. Persiapan fixture konsolidasi dan recovery tetap Item 7, bukan pekerjaan yang diselesaikan kajian ini. Tidak ada perintah menghapus data untuk memenuhi syarat fixture kosong.

### C. Query sertifikat admin/laporan menggunakan timestamp yang tidak sesuai baseline

- `src/app/(lms)/(dashboard)/admin/certificates/page.tsx:67–90` memilih/mengurutkan `created_at`, memetakannya ke UI; saat query error tabel diisi `[]`.
- `src/app/(lms)/(dashboard)/admin/reports/page.tsx:209–235` juga memilih/mengurutkan/memformat `created_at`; error tanpa data dapat terlihat sebagai alert tidak ada sertifikat.
- `docs/staging/01_public_schema_baseline.sql:976–986` dan exact-column precheck `000011:45–69` menggunakan `issued_at`, tidak memuat `created_at`.

Ini **mismatch sumber dengan kontrak baseline yang direview**, bukan fakta baru live atau kolom yang dibuktikan tidak pernah ada di lingkungan mana pun. Risiko query hilang/hasil kosong menutupi kegagalan perlu perbaikan aplikasi terpisah sebelum modul dianggap siap. Bukan cacat yang diperkenalkan oleh 11 dan belum diperbaiki pada kajian ini. Browser PDF→upload storage→certificate INSERT pada `admin/batches/[batchId]/certificate-manager.tsx:135–190` juga tidak menjadi atomik/terjamin provenance oleh 11.

### D. Konfirmasi checkout sudah guarded dan row-locking, tetapi perlu kontrak tier

`docs/staging/01_public_schema_baseline.sql:274–284` memuat pemeriksaan admin dan `FOR UPDATE`; **bukan RPC tanpa guard, tidak dinonaktifkan/diaktifkan ulang**. Cabang live-tier membaca/menulis `enrollments.tier` (`329–360`) meskipun kolom itu baru diperkenalkan draf 6 pada fondasi ini. Keberadaan signature yang lolos precheck 4 **bukan bukti cabang konfirmasi sudah bisa dieksekusi sebelum 6**.

Baseline fungsi memberi `ELSE 1` untuk rank lama/baru di luar tiga tier kelas (`343–354`), termasuk legacy NULL. Jangan mengganti fakta ini menjadi rank 0 atau menganggap penetapan NULL otomatis sah. Perilaku legacy NULL, harga katalog, konfirmasi/provisioning multi-API dan seluruh writer elevated tetap perlu audit Item 12/13/15; kajian tidak membackfill/mengubah fungsi.

### E. Database-only dan app-only sama-sama belum cukup

- Helper chat baru memerlukan kedua RPC 9/10; tidak ada fallback direct DML/elevation bila RPC hilang. Jalur lama yang menggunakan service role dapat melewati RLS walaupun 10 dipasang.
- Baseline **messages bukan SELECT true bagi semua user**: `docs/staging/01_public_schema_baseline.sql:3833–3853` mensyaratkan membership. Namun participant SELECT `true` (`3881`) dan INSERT participant longgar (`3789`) belum merupakan membership/relasi tepercaya. Risiko baseline harus disebut tepat, bukan klaim akses universal tanpa syarat yang tidak dibuktikan.
- Legacy public reader elevated dapat mengabaikan consent meskipun 12 sudah terpasang. Pembaca minimal baru wajib menjadi bagian cohort; users.portfolio_status true bukan izin pemilik.
- RLS tidak membatasi service role sesuai reader session. Inventori dan pengamanan aplikasi elevated masih wajib; no universal admin/video/order bypass untuk relasi chat atau hak kelas.

### F. Artefak typo dan riwayat audit

`supabase/migrations/20261019000003_signup_role_and_crm_s ecurity.sql` adalah berkas pengguna 0 byte; pertahankan byte/nama dan kecualikan dari manifest penerapan yang disetujui. File kosong bukan kepastian parse error. Bahaya utama otomasi/wildcard adalah memasukkan objek tak direview dan replay seluruh riwayat. Tidak ada izin bulk push, baseline import, replay `20261013000001_add_tier_system.sql` atau fixture fase 3.

Header `PORTFOLIO_ADMIN_MODERATION_SECURITY.md` sebelumnya masih menulis revisi coder belum diterima. OpenAI menyelaraskan header dan penjelasan historis dengan penerimaan final checkpoint; ini koreksi dokumentasi, **bukan implementasi/retest/penerimaan aplikasi baru**. Hash audit admin pada catatan penutupan lama kini bersifat historis.

## Gerbang persiapan staging — NON-EKSEKUTABEL

Tidak ada perintah apply dalam dokumen ini. Rencana berikut memerlukan persetujuan lingkup/operasi tersendiri, bukti staging dan evaluasi sebelum setiap gerbang; **bukan janji zero downtime, bukan satu batch sembilan file, bukan izin deploy**.

1. **Konteks dan kesiapan:** bukti schema/ACL/role/owner aktual, versi PG, koneksi dengan transaksi yang didukung, manifest exact file+hash, status aplikasi yang benar-benar terpasang, rencana pause/drain request/worker lama, backup+restore/recovery yang disetujui dan owner penghentian. Catatan fase 3 historis tidak menggantikan precheck aktual. Kewajiban tabel kosong hanya milik fixture tertentu; tidak boleh purge data untuk meloloskannya.
2. **Checkout 4:** cohort action terautentikasi/ownership-checked kompatibel tersedia **sebelum** DDL 4, sebagaimana headernya; verifikasi tidak ada writer pembeli session lama. Kontrol trafik dan jangan mengasumsikan konfirmasi paket live tersedia sebelum kontrak tier. Baru setelah izin terpisah, rencana 4 diikuti bukti pascapenerapan.
3. **Fondasi 5/6/7/8:** jeda writer terdampak dan koordinasikan reader fail-closed (termasuk session lama/instance/worker lama); 5 sebelum 6, 7 sebelum 8, dan seluruh fondasi sebelum 8. Perpindahan tier mencakup enrollment manual/import, RPC tier, marketing provisioning/confirmation, LMS/BNSP/buyer readers. Tidak ada default/backfill/promosi untuk legacy NULL. Reader reminder/direktori elevated dan minimal public reader perlu cohort sebelum trafik dibuka.
4. **Chat 9/10:** maintenance terkoordinasi sampai fondasi membership **dan** akses konten bersama helper session-only tersedia dan diuji. 9 tanpa 10 bukan selesai; 10 tanpa mengganti old elevated code bukan selesai. Riwayat inactive tetap boleh dibaca sesuai relasi sah, send memerlukan aktif.
5. **Sertifikat 11 / portofolio 12:** urutan ini konservatif, bukan dependensi 12 pada 11. Mismatch timestamp admin/laporan perlu patch terpisah. Portofolio wajib cohort minimal public reader + owner consent + admin moderation; jangan biarkan pembaca publik lama terus melayani trafik. Kosongnya tabel consent baru berarti tidak ada opt-in, bukan alasan backfill. Raw SELECT/storage/cache/provenance tetap domain terpisah.
6. **Bukti dan pembukaan trafik:** sebelum keluar dari gerbang mana pun, review seluruh metadata diagnostics yang disetujui, negatif/positif RLS/trigger/RPC dan keadaan baris, lalu REST/JWT/browser/konkurensi/cache sesuai scope. Diagnostic metadata PASS saja tidak cukup. Pembukaan trafik/release tetap memerlukan izin tersendiri. Kontrak namespace/token sertifikat, URL `%2F`, dan cache lintas stack belum terbukti.

### Inventori target diagnostik (belum dijalankan)

| Draf | Dokumen `docs/audit/` | Target metrik sumber, BUKAN hasil |
|---|---|---|
| 4 | `verify_checkout_buyer_write_security.sql` | 9 |
| 5 | `verify_enrollment_mutation_security.sql` | 10 |
| 6 | `verify_explicit_enrollment_tier.sql` | 10 |
| 7 | `verify_batch_mentor_mutation_security.sql` | 13 |
| 8 | `verify_enrollment_read_isolation.sql` | 12 |
| 9 | `verify_chat_membership_mutation_security.sql` | 15 |
| 10 | `verify_chat_access_isolation.sql` | 22 |
| 11 | `verify_certificate_mutation_security.sql` | 18 |
| 12 | `verify_portfolio_publication_consent.sql` | 20 |

## STOP dan recovery

- Metadata/precheck tidak cocok, partial installation, role/ACL/ownership tak direview, diagnostic FAIL/missing/duplikat metrik, hasil authorization tak diharapkan, atau lock tak tersedia: **STOP**, jangan melonggarkan guard agar lolos. UPDATE/DELETE yang ditolak dapat nol baris; periksa keadaan, bukan SQLSTATE saja.
- NOWAIT hanya dinyatakan di 7–12 (baris lock masing-masing 22/23/42/46/46/50), bukan 4–6. Ketiadaan NOWAIT tidak menjamin tanpa blocking; kebijakan timeout/traffic perlu keputusan terpisah. Tidak ada retry loop otomatis.
- Semua draf mempunyai BEGIN/COMMIT dalam teks. Error dapat meninggalkan transaksi sesi aborted sampai rollback/penutupan sesi; **bukan bukti rollback telah dilakukan atau sembilan draf atomik bersama**. Draf terdahulu yang sudah commit tetap berlaku. Kegagalan koneksi saat commit berarti hasil belum diketahui; inspeksi katalog/keadaan melalui prosedur berizin sebelum retry atau keputusan apa pun.
- Tidak ada down migration yang disertifikasi. Jangan mengembalikan app lama yang elevated/mengabaikan consent/tier, membuka grant luas, memasang ulang policy permisif, replay baseline/migrasi lama/fixture, atau menghapus data untuk recovery. Pilihan pemulihan harus menjaga state sebelumnya dan mendapat persetujuan berdasarkan bukti; jangan berasumsi state awal seluruh DB pulih.

## Penutupan dan kelanjutan

**Item 3 selesai pada tingkat analisis sumber/rencana gated ini saja.** Dari 18 kelompok backlog asli, Item 1–2 diterima lokal dan Item 3 diterima analisis; **15 kelompok (4–18) tetap terbuka**. Kompatibilitas runtime/keputusan rilis tetap belum dibuktikan, bukan dihapus oleh penghitungan ini.

Langkah berikut perlu pemilihan satu lingkup terpisah: perbaikan lokal mismatch timestamp sertifikat admin/laporan yang sudah diketahui, atau persiapan bukti/precheck staging dengan batas akses yang disepakati. Kajian ini tidak memulai keduanya. Tidak ada izin implisit koneksi DB, migrasi, semantic checks, app/browser/network maupun release.

Snapshot pra-kajian: `/tmp/e17-compatibility-before.8q6onyz9/manifest.json`, 315 berkas teks terpilih dan git status; bukan seluruh tree/config/data/binary/env attestation. /tmp dapat hilang; gunakan dokumen repositori dan periksa sumber lagi bila keadaan berubah. Hasil integritas penutupan dicatat di checkpoint.
