# Rencana implementasi perbaikan hasil audit E17Course

> **Untuk agen pelaksana:** gunakan `superpowers:subagent-driven-development` atau `superpowers:executing-plans` per tugas. Instruksi `AGENTS.md` berlaku: OpenAI mengoordinasikan dan meninjau, pekerjaan implementasi substantif didelegasikan ke `coder` sesuai kebijakan proyek. Checklist ini belum memberi izin implementasi, commit, atau rollout.

**Tujuan:** tutup risiko pengambilalihan akun, bereskan kontrak database yang dibutuhkan checkout/LMS, lalu isi gap produk dan turunkan utang operasional.

**Arsitektur:** jadikan Supabase session/SQL sebagai batas otoritatif identitas, izin, dan transaksi. Pisahkan receipt operasi yang nyata dari state UI, retry, dan sinkronisasi eksternal. Pertahankan Snap lama, transfer manual, hak belajar, dan placement eksplisit saat menyiapkan Core dalam keadaan mati.

**Stack:** Next.js App Router 16.3.3, React 19, Supabase/Postgres, Node Test Runner, SQL fixture lokal, browser hanya dalam UAT yang disetujui.

**Dasar:** [AUDIT_REPORT.md](AUDIT_REPORT.md) pada `fb20231` beserta perubahan lokal pengguna; ID A01–A20 merujuk ke bukti dan lokasi lengkap di sana.

## Batas global

- Kerjakan satu batch fungsi yang berkaitan per checkpoint. Ambil baseline Git untuk memisahkan perubahan pengguna. Baca dokumentasi Next yang terpasang sebelum mengubah code path Next; jangan reset, stash, commit, atau push tanpa izin.
- Semua verifikasi perbaikan mulai dari data sintetis, DB lokal terisolasi, fake Auth/SMTP/provider atau Sandbox hanya jika diotorisasi khusus. Tidak menjalankan pengujian terhadap database/akun Produksi. Tidak menyentuh log pribadi, credential, data siswa, riwayat finansial, atau entitlement di luar izin yang spesifik.
- Jangan jalankan migrasi/recovery Prod, ganti credential, deploy, konfigurasi webhook/cron/WhatsApp, atau aktifkan metode pembayaran tanpa persetujuan terpisah. Perubahan rekening, provider, atau refund tidak termasuk roadmap ini kecuali disetujui sendiri.
- Verifikasi setiap tugas: pin regresi gagal dulu, implementasi minimal, ulangi regresi dan pemeriksaan tetangga. Tes bernama *baru* berarti perlu dibuat pada fase implementasi; tidak dijalankan dalam audit. Perintah `node --test …` dijalankan setelah inspeksi harness memastikan tidak ada jaringan/penulisan eksternal. Jangan pakai `npx` yang dapat memasang dependency tanpa izin.

## Skenario yang wajib tercakup

1. Akun istimewa baru tanpa email terverifikasi tidak punya sesi siap pakai; undangan habis masa berlaku atau dipakai ulang ditolak.
2. Pemilik tiket tidak bisa mengubah status staf atau atribusi pengirim; admin kanonis dapat menangani tiket; role selain admin tidak bisa memanggil jalur staf.
3. Kegagalan RPC/timeout yang tidak memastikan commit tidak menyebabkan penagihan ulang, downgrade Core ke Snap, atau fallback write; hak dan placement lama tidak bergeser.
4. Pemutusan Auth, penulisan assignment kedua, SMTP, atau indeks gagal setelah tahap pertama: tidak ada UI/log sukses palsu, dan status committed vs belum pasti terlihat jelas.
5. Dua chat yang berganti cepat dan request lambat/rejected, viewport kecil dan keyboard-only; tidak boleh menampilkan pesan ruang lama, mengunci UI, atau menghilangkan jalur kembali.

## Fase 1 — Blocker dan critical

### 1.1 — Provisioning dengan undangan, bukan password tetap (A01)

**File:** `src/app/(lms)/(dashboard)/admin/{users,mentors,students,students/import}/actions.ts`; **tes baru:** `tests/lms-account-provisioning.test.cjs`. Kontrak: provisioning yang berhasil hanya memberi status **undangan terkirim/dibuat**, bukan akun siap login; izin pemberi role tetap di server.

- [ ] Buat tes terhadap adapter Auth dummy untuk buat admin/mentor/siswa dan import, undangan gagal/expired/sudah dipakai, email tidak terverifikasi, dan kegagalan penyimpanan profil. Jalankan `node --test tests/lms-account-provisioning.test.cjs`; pastikan jalur password tetap gagal terhadap kontrak expected.
- [ ] Ganti ke alur undangan sekali pakai yang sudah didukung Auth; tidak bergantung pada SMTP dummy yang mengaku terkirim. Pertahankan role allowlist dan ikatan profil/tugas. Bila transaksi lintas Auth dan DB tidak bisa atomik, laporkan status parsial secara eksplisit dan sediakan retry idempoten untuk langkah yang gagal.
- [ ] Ulangi tes. Buat checklist operator untuk menilai akun lama dan memastikan sesi/reset sesuai otorisasi. Tidak merotasi atau menginventaris akun live pada fase implementasi lokal.

### 1.2 — Autoritas Helpdesk di action dan RLS (A02)

**File:** `src/app/(lms)/(dashboard)/admin/helpdesk/actions.ts`, action tiket pemilik yang ditemukan sebelum edit, **migrasi versioned baru** di `supabase/migrations/`, **tes baru:** `tests/helpdesk-authority.test.cjs` dan fixture SQL sintetis. Jangan edit migrasi historis yang mungkin telah diterapkan.

- [ ] Pin matriks owner lain/owner sendiri/admin/mentor/anonym. Uji admin dapat baca/balas/tutup, pemilik hanya tiket sendiri dan membalas sebagai dirinya tanpa status staf; browser tidak bisa menetapkan field otoritatif.
- [ ] Pasang guard admin pada `getAllTickets`, `replyToTicketAsAdmin`, dan `resolveTicket`; cek export lain jika inventaris menemukan tambahan. Selaraskan peran DB dengan `admin`, ikat identitas/jenis pesan di SQL, batasi perubahan status. Pastikan owner reply tetap bisa berfungsi.
- [ ] Jalankan `node --test tests/helpdesk-authority.test.cjs` dan fixture role/RLS di Postgres dummy. Catat grants yang diuji dan yang masih perlu diverifikasi target oleh operator.

### 1.3 — Paket release kontrak Supabase dan gateway (A03, A04)

**File:** `README.md`, `supabase/migrations/`, `supabase/e17.sql` sebagai **input referensi**, `docs/staging/STAGING_MODULAR_ORDER_ITEMS_PATCH.sql`, `supabase/drafts/midtrans-core/{build-prod-migration,build-prod-rollback,run-prod-rehearsal}.cjs`, `src/lib/modular-checkout.server.ts`, `src/lib/payments/midtrans-checkout-config.server.ts`. **Output:** manifest per target yang menentukan baseline, signature/hash/ACL/RLS objek pra/pasca, urutan install, dan cara memulihkan tanpa menghapus histori. Pisahkan paket Core dormant dari persetujuan merchant/live activation.

- [ ] Inventaris SQL prasyarat berdasarkan versi saat implementasi: manual modul create/confirm, Snap v2/closure, canonical guards, dan LMS 26 Nov + AI 27 Nov. Cocokkan penggantian fungsi enrollment/placement dengan Snap lama dan Core. Tandai artefak terabaikan Git, draft lokal, serta patch staging; jangan replay satu folder ke DB yang melayani.
- [ ] Buat fixture sintetis dua lane: baseline baru dan upgrade dari revisi terverifikasi. Pin skenario migration drift dan kegagalan atomic, replay/reapply, rollback dormant sebelum ada data, serta penolakan rollback setelah ada approval/invoice/ledger. Verifikasi tidak ada akses execute tidak sah dan, dengan flag mati, tidak ada metode Core yang siap atau write transaksi baru.
- [ ] Jalankan tes offline cek integrasi: `node --test tests/modular-checkout-integration.test.cjs tests/midtrans-core-application.test.cjs tests/midtrans-learning-rights.test.cjs tests/lms-phase2-progress-attendance-chat.test.cjs`. Jalankan `run-prod-rehearsal.cjs --local-dummy-only <direktori-artifak-terverifikasi>` hanya dengan input/metode yang sesuai versi dan target DB networkless. Buktikan transfer paket dan modul, entitlement tepat, Snap lama, dan tidak ada placement otomatis.
- [ ] Siapkan gate rilis terpisah untuk akun Midtrans Production, kredensial private, kanal yang aktif (QRIS/BNI VA), domain/webhook, uji provider, scheduler/recovery, dan operator/rollback. Rute rekonsiliasi/WA unscheduled tidak diaktifkan dari tugas ini; bedakan scheduler tidak ada dari jadwal eksternal tidak diketahui.

### 1.4 — Mutasi staff yang jujur dan konsisten (A05, A06, A12)

**File:** `src/app/(lms)/(dashboard)/admin/{mentors,users}/actions.ts`, `admin/users/page.tsx`, migrasi RPC assignment versioned **baru**, **tes baru:** `tests/lms-staff-mutation-outcomes.test.cjs`.

- [ ] Buat tes respons `{error}` non-throw dari DELETE, Auth ban dan sinkron metadata; uji perubahan dua assignment bersamaan serta validasi target mentor yang masih punya batch berjalan.
- [ ] Satukan assignment replacement di satu RPC tervalidasi dan atomik (aktor admin, target mentor, batch valid). Periksa receipt Auth ban sebelum sukses; jangan lepas assignment lama lalu melaporkan sukses saat Auth gagal. Nyatakan state parsial jika langkah lintas layanan tidak dapat dibatalkan. Tetapkan satu sumber role kanonis dan audit perubahannya; pisahkan metadata mirror dari hasil role.
- [ ] Jalankan `node --test tests/lms-staff-mutation-outcomes.test.cjs`; verifikasi default deny dan bahwa gagal insert mempertahankan set assignment awal. UI reload hasil terkonfirmasi ketika status tidak pasti.

## Fase 2 — Penyelesaian fitur parsial dan penghapusan mock

### 2.1 — Pengingat yang mengakui delivery sebenarnya (A07, A11, A13)

**File:** `src/lib/email-service.ts`, `src/lib/class-reminders.server.ts`, `src/app/api/cron/{daily-class-reminder,admin-payment-whatsapp}/route.ts`, `src/app/[locale]/(marketing)/pembeli/kelas-saya/page.tsx`; **tes baru:** `tests/class-reminder-delivery.test.cjs`, `tests/lms-notification-destination.test.cjs`.

- [ ] Tes SMTP dummy ditolak/tidak tersedia, dua pelari, gagal mencatat log setelah send, hasil campuran kanal, dan navigasi dengan/tanpa hak kelas. Pastikan simulasi tidak dihitung delivered. Pilih jalur siswa yang cocok dengan struktur URL dan entitlement; `/siswa/courses` bisa menjadi tujuan yang sudah ada bila tidak punya material yang valid.
- [ ] Bedakan `sent`, `failed`, `simulated` dan in-app; cek `error` hasil log. Tambahkan klaim/keunikan delivery per sesi/kanal/penerima *jika diperlukan untuk tumpang tindih* dan dokumentasikan batas kirim eksternal yang tidak atomik. Jangan menyatakan exactly-once tanpa dukungan provider. Betulkan kedua CTA tanpa memberikan hak baru.
- [ ] Ganti query secret pada dua cron dengan Bearer; pertahankan admin same-origin POST dan flag OFF. `rg --files tests | rg 'reminder|whatsapp|cron'` untuk identifikasi tes tetangga, lalu jalankan dua tes baru dan tes auth job yang relevan. Koordinasi migrasi pemanggil/rotasi hanya dengan izin operator.

### 2.2 — Sertifikat, portofolio, dan kartu AI sesuai produk (A08, A17)

**File:** `src/app/(lms)/(dashboard)/admin/certificates/page.tsx`, `src/app/(lms)/(dashboard)/mentor/portfolio-review/{page.tsx,[id]/page.tsx}`, `src/components/assistant/AssistantPicker.tsx`; **tes baru:** `tests/lms-no-simulated-success.test.cjs`.

- [ ] Pasang regresi bahwa tidak ada aksi produksi yang melaporkan template/bulk atau moderasi berhasil tanpa receipt. Telusuri pemakai rute detail, termasuk link dinamis. Pertahankan per-batch template, kanonis sertifikat, review dari daftar, dan tautan publik `/verify/[certId]`.
- [ ] Jalur terkecil: sembunyikan/label fitur sertifikat yang belum ada sebagai belum tersedia; hapus mock detail jika dipastikan tidak terpakai atau sambungkan ke action yang sudah memeriksa assignment. AI administrasi dan landing `/verifikasi` tetap belum tersedia; bangun fitur itu hanya bila jadi kebutuhan produk yang disetujui, bukan agar skor naik.
- [ ] Jalankan `node --test tests/lms-no-simulated-success.test.cjs tests/lms-phase2-grades-certificates.test.cjs tests/public-certificate-verification.test.cjs` setelah meninjau harness.

### 2.3 — Percakapan mobile dan thread yang konsisten (A09, A10)

**File:** `src/app/(lms)/(dashboard)/{siswa,mentor}/messages/page.tsx`, `src/lib/chat-access.server.ts` (kontrak, jangan melemahkan auth); **tes baru:** `tests/lms-chat-thread-state.test.cjs`.

- [ ] Tes urutan A lambat/B cepat dan Realtime untuk ruang yang baru ditinggalkan. Tes viewport kecil pada sesi UAT yang disetujui: daftar → ruang → baca/kirim → kembali; desktop tetap dua panel.
- [ ] Gunakan ruang aktif sebagai kunci respons thread/optimistic send; jangan tampilkan transcript lama saat loading dan jangan commit respons usang. Tampilkan list atau thread di mobile, dengan kontrol kembali yang fokus dan berlabel. Sebelum ekstraksi helper, pastikan kedua caller punya kebutuhan yang sama.
- [ ] Jalankan `node --test tests/lms-chat-thread-state.test.cjs tests/lms-phase2-progress-attendance-chat.test.cjs tests/chat-history-navigation.test.cjs tests/chat-access-isolation.test.cjs`; lakukan browser terotorisasi di viewport mobile dan desktop.

## Fase 3 — Hardening, technical debt dan polish

### 3.1 — Provenance audit, sinkron kurikulum, daftar admin (A14–A16)

**File:** `src/utils/logger-actions.ts`, `src/app/(lms)/(dashboard)/admin/marketing/{actions,program-actions,leads/users-actions}.ts`, `src/app/(lms)/(dashboard)/admin/users/actions.ts`, caller UI; **tes baru:** `tests/admin-data-truthfulness.test.cjs`.

- [ ] Pin bahwa label manual tidak tampil sebagai event server, error SQL sync tidak memanggil fallback write, dan dataset melewati satu halaman tetap punya cursor yang dapat dilanjutkan; pisahkan purchase/status tak diketahui dari kosong.
- [ ] Baca event DB otoritatif dan aktivitas user dengan provenance berbeda; jangan menyamakan keduanya saat mapping. Pensiunkan fallback jika RPC siap dan fail closed bila tidak; jangan lakukan retry ambigus. Tambahkan pagination stabil dan state enrichment gagal, bukan default status optimistis.
- [ ] Jalankan `node --test tests/admin-data-truthfulness.test.cjs`; uji callback data lama dan report admin tanpa melepas admin gate atau memperluas kolom PII.

### 3.2 — Indeks AI atomik sebelum diperluas (A18)

**File:** `src/lib/assistant/{chunking,learning-assistant,llm-client}.server.ts`, migrasi versi **baru** jika butuh RPC indexing, `tests/assistant-rag-foundation.test.cjs`, `tests/learning-assistant.test.cjs`.

- [ ] Buat fixture gagal setelah upsert dan indexing paralel atas revisi yang sama; pin versi reviewed dan scope batch tidak tersentuh. Uji model fake lambat, budget dan masukan terlalu besar; cek timeout/cap yang benar-benar tersedia sebelum menambah mekanisme sendiri.
- [ ] Ganti write set indeks materi dan draf panduan secara transaksional dengan pengikatan revisi dan izin; siapkan embeddings sebelum transaksi. Pertahankan pencarian leksikal fallback, scope lookup, dan human review sebelum publish kuis. Jangan mengaktifkan AI administrasi dari tugas ini.
- [ ] Jalankan `node --test tests/assistant-rag-foundation.test.cjs tests/learning-assistant.test.cjs` serta fixture SQL/RLS lokal. Catat kondisi provider nyata/tata kelola sumber yang belum boleh diuji.

### 3.3 — Aksesibilitas modal, notifikasi dan error progres (A19, A20)

**File:** `src/components/marketing/{sections/CheckoutLoginModal,NotificationBell}.tsx`, `src/app/(lms)/(dashboard)/siswa/learn/[sessionId]/[materialId]/page.tsx`; **tes baru:** `tests/lms-material-progress-ui.test.cjs`.

- [ ] Pin field label, fokus masuk/kembali, Escape, Tab, `<a>`/`<button>` notifikasi; pin error load/simpan/progres unknown agar tidak menampilkan incomplete yang pasti atau spinner permanen. Uji navigasi notifikasi `/en` sebagai hipotesis terpisah (link LMS tetap native).
- [ ] Pakai primitive dialog yang tersedia atau platform, kaitkan label/error, dan gunakan kontrol native. Selesaikan perubahan pending dalam `finally`/state union. Sediakan retry eksplisit.
- [ ] Jalankan `node --test tests/lms-material-progress-ui.test.cjs tests/midtrans-checkout-ui-security.test.cjs`; saat UAT disetujui, verifikasi keyboard, mobile pendek, assistive technology, viewport penuh dan konteks bahasa. Tidak menjalankan browser pada audit ini.

### 3.4 — Gerbang verifikasi berulang

**File:** `README.md`, `package.json` bila perlu, konfigurasi CI hanya bila disepakati.

- [ ] Dokumentasikan cara bootstrap, roles dummy, baseline DB/migration chain, dan satu perintah offline untuk suite terpilih. Pisahkan unit/source, SQL, browser dan live/provider. Jangan menimpa catatan kegagalan baseline yang belum direproduksi.
- [ ] Ukur ulang 23 baris matriks dengan bukti, catat commit/input, jumlah tes, kegagalan dan data yang tidak diuji. Minta review independen untuk auth/payments/SQL sebelum rilis; jangan memperlakukan skor sebagai persetujuan.

## Urutan eksekusi dan pembagian agen

**Peran sesuai `AGENTS.md`:** agen utama OpenAI menetapkan kontrak, membagi lingkup, dan memverifikasi hasil. Subagen `coder` (`nine-router/pi`) mengerjakan implementasi substantif; subagen `openai/gpt-6.2-sol` dapat dipakai untuk review independen, penelusuran dependensi, dan penilaian bukti tanpa mengedit file yang sedang dikerjakan. Jangan mengganti model utama ke Claude atau mengganti model `coder` secara diam-diam. Bila provider gagal atau kuota habis, hentikan jalur itu, laporkan kendalanya, dan minta keputusan sebelum mengambil alih pekerjaan besar.

| Gelombang | Tugas | Boleh paralel / yang harus menunggu | Bukti untuk menutup gelombang | Estimasi |
|---|---|---|---|---|
| 0 — Baseline | Rekam HEAD dan perubahan lokal; pastikan input SQL, data dummy, serta cakupan tes yang boleh dijalankan. Mulai pemetaan 1.3 tanpa edit. | Pemetaan SQL dan review kontrak auth bisa paralel. Konfirmasi isolasi sebelum membuat worktree atau memulai perubahan. | Daftar file milik tiap tugas, snapshot, dan daftar pemeriksaan awal; kegagalan yang sudah ada dicatat terpisah. | Termasuk Fase 1 |
| 1 — Pengaman inti | 1.1 undangan akun, 1.2 Helpdesk, 1.3 kontrak Supabase/checkout, lalu 1.4 hasil mutasi staf. | Mulai 1.1 + 1.2; pemetaan 1.3 dapat berjalan bersamaan. Setelah jalur Helpdesk selesai, lanjutkan implementasi/rehearsal 1.3. **1.4 menunggu 1.1** karena berbagi `admin/users/actions.ts` dan `admin/mentors/actions.ts`. Koordinator menentukan nomor, urutan, dan kompatibilitas migrasi baru. | Regresi auth/role lulus, mutasi gagal tidak mengaku sukses, instalasi/upgrade/rollback dummy teruji, manual dan Snap lama tetap berjalan. Core tetap OFF. | 4–7 hari kerja |
| 2 — Alur pengguna | 2.1 pengingat/CTA/cron auth, 2.2 aksi sertifikat/portofolio demo, 2.3 chat. | Kerjakan dua jalur terpisah per giliran. Gunakan fixture SMTP palsu dan, bila disetujui, browser pada runtime dummy. Tidak ada aktivasi cron/WA atau pembangunan AI administrasi di fase ini. | Status pengiriman benar, CTA menuju rute yang ada, UI tidak melaporkan sukses simulasi, chat melewati cek mobile dan respons usang. | 3–5 hari kerja |
| 3 — Hardening | 3.1 audit/sync/pagination, 3.2 indeks AI, 3.3 aksesibilitas/progres, 3.4 verifikasi akhir. | **3.1 menunggu 1.4** pada file staf yang sama; kerja SQL 3.2 mengikuti baseline 1.3. 3.3 bisa dipisah dari backend. **3.4 menunggu integrasi** dan menggabungkan bukti, bukan mengandalkan laporan subagen. | Tes kegagalan dan rollback terpilih lulus, bukti review auth/pembayaran/SQL tersedia, 23 status fitur dinilai ulang dengan batasan yang jelas. | 3–7 hari kerja |

**Cara menjaga kecepatan:** mulai dengan dua jalur implementasi yang file-nya tidak tumpang tindih dan satu reviewer baca-saja pada kontrak yang paling berisiko. Setiap subagen menerima brief dari tugas di atas: file yang boleh diubah, kondisi lulus, tes yang harus dijalankan, dan data yang dilarang. Agen utama meninjau diff serta mengulang tes relevan sebelum menerima hasil. Jangan menambah agen untuk pekerjaan yang menulis file, migrasi, atau fixture yang sama; bila isolasi tidak disetujui, kerjakan berurutan di area konflik.

**Target waktu:** checkpoint pertama 1.1 + 1.2 diperkirakan 2–4 hari kerja jika fixture Auth/RLS siap. Seluruh gelombang diperkirakan 10–19 hari kerja efektif. Perbarui estimasi setelah checkpoint pertama dan setelah diketahui apakah baseline SQL berbeda. Estimasi berakhir pada hasil teruji yang siap ditinjau, bukan deploy atau pembayaran live. Persetujuan Midtrans Production, migrasi live, cutover, serta kredensial dan jadwal provider punya persetujuan dan waktu terpisah.

**Handoff:** setelah izin implementasi, mulai dengan 1.1 dan 1.2; paralelkan inventaris 1.3. Tidak ada checklist implementasi atau rollout yang diselesaikan oleh penyusunan rencana ini.
