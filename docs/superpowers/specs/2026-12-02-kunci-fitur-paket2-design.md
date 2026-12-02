# Kunci Tugas Harian, Kuis, dan Portofolio untuk Paket 2 (satu batch campuran)

Status: **disetujui pengguna 2 Des 2026** (termasuk aturan lulusan upgrade). Pendekatan **A** dipilih pengguna (2 Des 2026).

## Tujuan dan alasan

Paket 2 (Mentoring Plus, tier `expert`) dan Paket 3 (Pro Bootcamp BNSP, tier `complete`; `bootcamp` lama = Paket 3) belajar di **satu batch yang sama**. Pembedanya per siswa: Paket 3 mendapat semua fitur kelas, Paket 2 hanya fitur mentoring. Admin tidak perlu membuat batch terpisah per paket.

## Keputusan pengguna (final)

| Fitur siswa | Paket 2 | Paket 3 |
|---|---|---|
| Live session (jadwal, Gabung Meeting, absen) | Terbuka | Terbuka |
| Pesan & Diskusi (chat batch) | Terbuka | Terbuka |
| Akses Video, Materi Belajar | Terbuka | Terbuka |
| Sertifikat | Terbuka | Terbuka |
| **Tugas Harian** | **Dikunci** | Terbuka |
| **Kuis** (reguler) | **Dikunci** | Terbuka |
| **Portofolio** | **Dikunci** | Terbuka |
| Proyek Akhir, Sertifikasi BNSP | Sudah dikunci (tetap) | Terbuka |

- "Dikunci" = menu **tetap tampil dengan ikon gembok** dan ajakan upgrade, seperti BNSP saat ini (`locked`), bukan disembunyikan.
- Pengunciannya harus nyata: halaman, aksi server, dan izin database juga menolak, bukan hanya menu (pendekatan A).

## Fakta saat ini (dicek dari kode + baca-saja Produksi 2 Des)

- Penempatan otomatis memilih batch berdasarkan **program LMS hasil mapping** (`mentoring_place_order_v1`, `bb.program_id = mapped`), untuk `expert` maupun `complete`. Jika Paket 2 dan 3 di-mapping ke program LMS yang sama, keduanya sudah masuk batch yang sama. Tidak perlu mengubah penempatan.
- Tier efektif per pendaftaran ditentukan `midtrans_enrollment_authority_v2` (aplikasi: `effectiveEnrollmentTier` di `src/lib/enrollment-authority.server.ts`). Setelah upgrade Paket 2→3, `enrollments.tier` tetap `expert`, tetapi tier efektif `complete`. **Semua pengecekan baru wajib memakai tier efektif.**
- Peta hak akses: `src/lib/access-tier.ts` (`TIER_CAPABILITIES`, `getCapabilityAccess`), server: `src/lib/access-tier.server.ts` (`requireCapability`). Proyek Akhir: `canSubmitFinalProject` di `src/lib/mentoring-package.ts`.
- Sidebar siswa (`src/components/layout/sidebar.tsx`) menampilkan Tugas Harian, Proyek Akhir, Portofolio, Sertifikat tanpa syarat tier; BNSP memakai `getCapabilityAccess(tier, 'bnsp_exam')`.
- **Tugas** (`task_submissions`): kebijakan INSERT `lms_scope_self_submit` memanggil `app_can_submit_task_v1(task_id)` (migrasi `20261201144138_final_project_paket3_rls_v1.sql`). Saat ini fungsi itu mengembalikan `true` untuk tugas non-proyek-akhir; proyek akhir butuh tier efektif `complete`/`bootcamp`.
- **Kuis** (`quiz_attempts`): tidak ada kebijakan INSERT untuk siswa; percobaan disimpan aksi server dengan klien admin (`src/app/(lms)/(dashboard)/siswa/quiz/quiz-actions.ts`, saat ini `requireCapability(user.id, batchId, 'live_session')`). Kuis BNSP lewat `bnsp-actions.ts` (sudah dikunci).
- **Portofolio** (`portfolio_projects`, `batch_id` boleh NULL): INSERT siapa pun untuk `user_id` sendiri (`auth.uid() = user_id`), UPDATE pemilik atau mentor/admin, DELETE pemilik saat draf. Aksi: `src/app/(lms)/(dashboard)/siswa/portfolio/actions.ts`.
- Sertifikat diterbitkan manual oleh Admin; tidak bergantung pada tugas/kuis. Mengunci tugas tidak menghalangi sertifikat Paket 2.
- Data Produksi (pendaftaran aktif): `bootcamp` 56, `expert` 1. Satu pendaftaran `expert` memiliki 1 pengiriman tugas (uji C7); 0 kuis, 0 portofolio.

## Pendekatan

- **A (dipilih):** kunci di menu, halaman, aksi server, dan database. Upgrade ke Paket 3 langsung membuka.
- B: kunci menu dan halaman saja. Ditolak: pengiriman langsung ke database masih mungkin.
- Batch terpisah per paket: ditolak, bertentangan dengan tujuan.

## Rancangan

1. **Satu aturan:** hak baru `class_assignments` di `TIER_CAPABILITIES`: `junior` hidden, `expert` **locked**, `complete`/`bootcamp` granted. Tugas Harian, kuis reguler, dan portofolio memakai hak ini.
2. **Per batch:** siswa bisa punya beberapa batch dengan paket berbeda. Tugas dan kuis dinilai dari tier efektif **pada batch tugas/kuis itu**. Menu terbuka jika minimal satu pendaftaran bertier efektif Paket 3; daftar di halaman hanya memuat item dari batch Paket 3.
3. **Tampilan:** sidebar menampilkan Tugas Harian dan Portofolio dengan gembok untuk Paket 2 (pola BNSP: tautan ke halaman terkunci/upgrade yang sudah ada). Kuis reguler tidak punya menu sidebar dan tidak perlu menu baru: di halaman sesi/kelas tempat tugas/kuis tercantum, item dari batch Paket 2 tetap tampil dengan **gembok + label "Khusus Pro Bootcamp"** tanpa tombol kerjakan. Ringkasan "tugas mendatang" di Dashboard siswa tidak memuat item batch Paket 2. Halaman detail tugas/kuis yang dibuka langsung menampilkan status terkunci.
4. **Aksi server:** aksi kirim tugas, mulai/kirim kuis reguler, dan buat/ubah/hapus portofolio menolak siswa tanpa hak `class_assignments` (gagal tertutup bila pengecekan tier error).
5. **Database:**
   - `app_can_submit_task_v1`: semua tugas (bukan hanya proyek akhir) mensyaratkan tier efektif `complete`/`bootcamp` di batch tugas. Kebijakan `lms_scope_self_submit` tidak perlu diganti.
   - `portfolio_projects`: kebijakan INSERT pemilik dan pemeriksaan hasil (`WITH CHECK`) UPDATE pemilik menambah syarat yang sama: penulis berperan siswa harus memenuhi **hak portofolio**, dan jika `batch_id` diisi, batch itu harus batch tempat ia memenuhi hak tersebut. Hak portofolio = pendaftaran `aktif` bertier **efektif** `complete`/`bootcamp`, ATAU pendaftaran `lulus` yang `enrollments.tier`-nya `complete`/`bootcamp`, ATAU pendaftaran `lulus` yang punya **bukti upgrade Paket 3 yang sah** (baris `checkout_bundle_placements_v2` `tier_type='complete'` untuk pendaftaran itu, lolos `midtrans_placement_valid_v2`, pembayaran diterima dan materi tersedia; syarat `class_state='active'` tidak dipakai karena siswa sudah lulus). `enrollments.tier` **tidak** ditimpa: bukti pembayaran/penempatan mencocokkan tier awal itu. Pengguna non-siswa dan hak UPDATE mentor/Admin tidak berubah. DELETE draf oleh pemilik tidak berubah.
   - `quiz_attempts`: tidak ada jalur tulis siswa; penguncian di aksi server (butir 4) sudah menutup jalurnya. Tidak ada perubahan database.
6. **Tidak diubah:** penempatan otomatis/manual, live session, chat, video, materi, sertifikat, BNSP, Proyek Akhir, sisi mentor/Admin (penilaian, pembuatan tugas), data lama (tidak dihapus).

## Pilihan koordinator (bisa dikoreksi)

- Data lama Paket 2 (1 pengiriman tugas uji) tidak dihapus; tetap terlihat oleh mentor/Admin. Siswa Paket 2 melihat status terkunci, bukan riwayatnya.
- Portofolio dikunci di database untuk INSERT dan UPDATE pemilik (supaya `batch_id` tidak bisa dipindah ke batch Paket 2); hapus draf tetap seperti sekarang.
- Paket 3 yang sudah lulus, termasuk yang dulu upgrade dari Paket 2, tetap boleh memakai portofolio (keputusan pengguna). Upgrade dibaca dari catatan pembelian upgrade yang sudah tersimpan, bukan dengan mengubah catatan pendaftaran.
- Penguncian database hanya untuk **menulis**. Membaca isi tugas/kuis/riwayat lewat Supabase langsung tidak diblokir (isi soal bukan rahasia, dan kebijakan baca dipakai juga oleh siswa lulus); siswa Paket 2 melihat gembok di aplikasi.
- Teks gembok memakai pola "upgrade ke Pro Bootcamp" yang ada pada BNSP.

## Batasan dan keamanan

- Perubahan DB mengikuti AGENTS.md §5.4: draf di `supabase/drafts/kunci-fitur-paket2/`, uji PostgreSQL terisolasi, precheck/rollback, review independen, izin pengguna sebelum diterapkan.
- Tidak melemahkan pemeriksaan yang ada (owner check, fail-closed, RLS, kebijakan proyek akhir).
- Urutan rilis: database dulu, lalu aplikasi. Aplikasi saja tanpa database tidak menutup celah; database saja membuat tombol kirim Paket 2 gagal dengan pesan umum.
- Dampak: alur uji C7 "tugas Paket 2" akan ditolak setelah rilis (sesuai keinginan).

## Diserahkan ke pembangun

- Daftar lengkap titik masuk tugas/kuis/portofolio di halaman siswa (cari semua pemakai tabel dan rute terkait).
- Bentuk helper SQL portofolio dan susunan tes, selama memakai tier efektif dan gagal tertutup.
