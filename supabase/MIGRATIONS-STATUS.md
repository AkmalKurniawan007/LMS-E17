# Status migrasi database (dicatat 30 Nov 2026)

**Jangan menjalankan `supabase db push` / `migration up` ke database bersama tanpa membaca file ini.** Isi folder `supabase/migrations/` tidak sama dengan riwayat migrasi Produksi.

## Tercatat di riwayat Produksi (`supabase_migrations.schema_migrations`)

File berikut diekspor apa adanya dari riwayat Produksi (baris kedua tiap file berisi md5 isi yang diterapkan):

| Versi | Nama |
|---|---|
| 20261113150102 | admin_module_authoring_security_v1 |
| 20261113152205 | marketing_data_security_batch1_v1 |
| 20261116022713 | midtrans_sandbox_schema_v2 |
| 20261121081336 | midtrans_sandbox_closure_v3 |
| 20261128041325 | midtrans_core_v3 |
| 20261128161941 | curriculum_module_link_v1 |
| 20261129055334 | mentoring_batch_registration_v1 |
| 20261129055337 | mentoring_auto_placement_v1 |
| 20261129063443 | quiz_task_is_bnsp_flag |
| 20261129071010 | lms_rls_batch_scope_v1 |
| 20261129132139 | video_access_duration_v1 |
| 20261129144822 | video_access_per_user_override_v1 |
| 20261201141616 | class_reminder_logs_v1 (menggantikan 20261015000006 yang tidak pernah dipasang; baca hanya Admin) |
| 20261201144117 | video_access_acl_v1 |
| 20261201144138 | final_project_paket3_rls_v1 |
| 20261201145005 | storage_hardening_v1 |
| 20261202151231 | mentoring_batch_date_cutoff_v1 (penempatan otomatis berhenti 00.00 tanggal mulai batch) |
| 20261202151241 | kunci_fitur_paket2_v1 (tugas semua butuh Paket 3; helper + kebijakan portofolio) |
| 20261203053204 | chat_batch_v1 (izin chat aman, grup per batch via chat_ensure_my_rooms_v1, chat personal mentor-siswa, realtime messages INSERT) |
| 20261207061408 | lms_attendance_consistency_v1 (absen mandiri hanya saat sesi berlangsung; ringkasan kehadiran baca-saja untuk Admin) |
| 20261208032559 | data_koreksi_tier_paket2_akmalikhsan — data saja (1 enrollment ke `expert` + audit) |
| 20261208094211 | data_perpanjang_persetujuan_qris_sandbox_30_hari — data saja (1 baris persetujuan QRIS Sandbox, berlaku s.d. 7 Jan 2027) |
| 20261208153829 | registration_forms_v1 (Form Pendaftaran Tahap 1: 9 tabel RLS baca Admin, 19 RPC khusus service_role, bucket privat `registration-files`/`registration-headers`) |
| 20261209121225 | impor_peserta_bootcamp_profil_privat_v1 (profil tambahan privat dan penanda dokumen untuk pendaftaran dari impor, tanpa backfill) |
| 20261209121255 | dokumen_peserta_bootcamp_privat_v1 (bucket privat, konfirmasi dokumen, dan pengecekan dokumen sebelum masuk kelas) |
| (1 Des) | cleanup_orphan_user_profiles_20261201 — data saja, lihat `20261201_cleanup_orphan_user_profiles_note.md` |

## Ada di repo tetapi BELUM diterapkan ke Produksi

| File | Catatan |
|---|---|
| 20261126100000_lms_security_hardening.sql | Digantikan oleh `lms_rls_batch_scope_v1` (versi yang disesuaikan dengan Produksi). **Jangan diterapkan**; bertabrakan dengan kebijakan RLS yang sudah terpasang. Hanya bagian `is_bnsp` yang sudah dipasang terpisah (`quiz_task_is_bnsp_flag`). |
| 20261126120000_lms_phase2_progress_attendance_schema.sql | Belum diterapkan; perlu review terhadap RLS saat ini sebelum dipakai. Perbaikan aturan absen dan ringkasan Admin dipasang terpisah lewat `20261207061408`; tidak menambah trigger persentase atau mengubah catatan lama. |
| 20261126130000_lms_phase2_grades_certificates.sql | Belum diterapkan; mengubah baris `enrollments` (rekap nilai/kelulusan) — perhatikan kunci pendaftaran dari pembelian (guard penempatan). |
| 20261127100000_assistant_rag_foundation.sql | Asisten AI — ditunda (disembunyikan pada rilis pertama); butuh `pgvector`. |
| 20261127120000_learning_assistant_quiz_workflow.sql | Asisten AI — ditunda. |

## Lebih lama dari riwayat Produksi

File `20260910…` sampai `20261104090000` dibuat sebelum riwayat migrasi Produksi dipakai. Sebagian diterapkan manual lewat SQL editor; status persisnya per file belum diverifikasi. Perlakukan sebagai dokumentasi skema, bukan antrean yang aman dijalankan ulang.

## Cara menambah perubahan database berikutnya

Draf di `supabase/drafts/<topik>/` → uji di PostgreSQL sementara → review → terapkan sebagai migrasi bernama → ekspor isi yang diterapkan ke `supabase/migrations/<versi>_<nama>.sql` dan tambahkan baris ke tabel di atas.
