# Metadata awal produksi marketing — 4 November 2026

## Batas pemeriksaan

Target yang diberikan pengguna: Supabase `qkvjkcakxwiwmevgrgku`. Empat pemanggilan MCP execute_sql melalui entry production yang project-pinned/read_only; hanya katalog PostgreSQL dan builtin privilege checks, tanpa business rows, Auth rows, isi video_url, .env/secrets, DDL/DML, perubahan koneksi aplikasi, deploy, atau transaksi gateway.

Identitas yang benar-benar dikembalikan pada pemanggilan kedua, `2026-11-04 02:42:03.759391+00`: PG `170006` (17.6), transaction_read_only `on`, database role `supabase_read_only_user`. Pemanggilan pertama berisi dua SELECT, tetapi tool hanya mengembalikan hasil SELECT kolom terakhir; jangan menganggap hasil identitas SELECT pertama tersimpan.

Catatan ini ringkasan hasil tool yang diamati, bukan capture raw independen, bukan runtime RLS/exploit proof, dan bukan attestation produksi siap. Tidak menyimpulkan adanya baris pelanggan/video/pembayaran dari skema.

## Struktur yang teramati

Relasi public berikut dikonfirmasi tidak ada dengan to_regclass: course_modules, course_module_lessons, module_access_grants, checkout_order_items, payment_invoices, notification_outbox, login_events.

Relasi dan kolom terpilih:
- checkout_orders: UUID id/user_id, program_id TEXT, program/tier labels, amount NUMERIC, payment_method/status, notes/admin_notes, confirmed_by/at, created_at/updated_at, lead_id/payment_proof_url/rejected_reason, access_granted/access_granted_at. Tidak ada order_kind pada hasil kolom.
- marketing_programs: UUID id/slug/name/short_name/description, is_active, counters/rating/thumbnail_text/sort_order/timestamps/updated_by/is_flagship/lms_program_id; tidak ada price/original_price di tabel ini.
- marketing_program_tiers: program_id/tier_type/label, price/original_price INTEGER, is_popular/is_active/sort_order/features/excludes/timestamps.
- marketing_program_curriculum: UUID id/program_id, title/description/duration/sort_order/timestamps, video_url/preview_video_url, access_tiers TEXT[], program_session_id.
- users: UUID id, email/full_name, role nullable user_role, avatar_url/created_at/username/tagline/bio/portfolio_status/phone/domicile/birth_date/institution; tidak ada updated_at.
- video_access: UUID id/user_id/order_id/granted_by, program_id TEXT, tier VARCHAR, granted_at/is_active/notes/expires_at.
- in_app_notifications: UUID id, user_id nullable, title/message/action_url/is_read/created_at; tidak ada type.
- payment_accounts: UUID id, method_type/provider_name/account_number/account_holder/instructions/is_active/sort_order/timestamps/created_by. **Nilai rekening tidak dibaca.**

Delapan tabel di atas: RLS enabled true, FORCE RLS false. Ini tidak membuktikan kebijakan aman.

## Kebijakan/fungsi/triggers terpilih

Capture `2026-11-04T02:52:23.042592+00:00`:

- checkout_orders memiliki admin ALL via EXISTS public.users role admin; own SELECT; buyer INSERT dan UPDATE pending dengan user_id=auth.uid(), status=pending, confirmed_by NULL. UPDATE USING hanya owner+pending. Belum ada trigger guard kolom/order snapshot yang teramati; trigger noninternal hanya update_updated_at_column BEFORE UPDATE.
- curriculum: publik_baca_marketing_curriculum SELECT untuk PUBLIC USING true; admin ALL via canonical users EXISTS. Tidak ada trigger noninternal pada tabel ini dalam query.
- in_app_notifications: empat kebijakan authenticated SELECT/INSERT/UPDATE/DELETE memakai app_is_lms_member(), tanpa predikat user_id=auth.uid(). Semantik body helper belum dibaca pada tahap ini; tidak mengklaim telah mengeksploitasi akses lintaspengguna.
- users: own SELECT; staff SELECT app_my_role in admin/mentor; own INSERT roleNULL atau admin; own UPDATE role tidak berubah terhadap app_my_role; admin UPDATE/DELETE. guard_users_role_trg BEFORE INSERT OR UPDATE enabled O.
- video_access: kebijakan authenticated own SELECT. Tidak ada trigger noninternal teramati.

Envelope fungsi public yang ditemukan (body belum dibaca):
- app_is_admin() -> boolean, owner postgres, SECURITY DEFINER, search_path="", EXECUTE postgres/authenticated/service_role (tanpa PUBLIC/anon di ACL eksplisit).
- app_my_role() -> user_role, owner postgres, SECURITY DEFINER, search_path="", EXECUTE postgres/authenticated/service_role.
- app_is_lms_member() -> boolean, owner postgres, SECURITY DEFINER, search_path=public, ACL termasuk PUBLIC/anon/authenticated/service_role/postgres.
- guard_users_role() -> trigger, owner postgres, SECURITY DEFINER, search_path=public, ACL termasuk PUBLIC/anon/authenticated/service_role/postgres.
- ensure_marketing_profile() -> text, owner postgres, SECURITY DEFINER, search_path=public, EXECUTE postgres/authenticated/service_role.
- confirm_checkout_order(p_order_id uuid,p_batch_id uuid,p_admin_notes text,p_expires_at timestamptz) -> uuid, owner postgres, SECURITY DEFINER, search_path=public, EXECUTE postgres/authenticated/service_role.
- create_modular_checkout_order/confirm_modular_checkout_order tidak ditemukan dalam query nama fungsi public.

Envelopes/nama bukan bukti fungsi melakukan otorisasi/transaksi yang benar. ACL eksplisit bukan seluruh privilege efektif/inheritance.

## Privilege efektif terpilih dan default ACL

Capture `2026-11-04T02:52:41.166446+00:00`, builtin has_schema/table/column_privilege:
- Untuk anon/authenticated/service_role, public schema USAGE=true serta table SELECT/INSERT/UPDATE/DELETE=true pada checkout_orders, curriculum, notifications, users, video_access.
- has_column_privilege(video_url, SELECT)=true untuk ketiga role pada curriculum.
- Gabungan policy curriculum PUBLIC SELECT USING true dan privilege kolom tersebut adalah konfigurasi yang perlu diprioritaskan untuk mencegah pembacaan URL video berbayar. Tidak membaca URL atau mencoba query baris sebagai buyer/anon.
- Privilege DML=true tidak berarti RLS mengizinkan semua DML; jangan mengabaikan policy/role/function checks atau menyebutnya bypass yang sudah diuji.
- Default ACL public, owner postgres maupun supabase_admin: tabel `arwdDxtm` untuk anon/authenticated/service_role/postgres; sequence `rwU`; fungsi EXECUTE untuk keempat role. Pembuatan objek baru perlu revoke eksplisit dan guard drift; RLS saja bukan pengganti pengaturan privilege yang tepat.

## Implikasi pekerjaan

1. Patch staging yang mengasumsikan module tables/order_kind/item persistence tidak bisa langsung dipakai pada baseline ini.
2. Kurikulum berbayar dan kebijakan notifikasi perlu diperbaiki bersamaan dengan semua consumer terkait, termasuk hak legacy; memperbaiki DTO aplikasi saja tidak menutup direct DB reads.
3. Header status/profile dan tier helper lama tidak boleh ditimpa hanya karena berbeda dari staging/historical hash. Perlu baca source dan kontrak yang relevan secara bounded.
4. Lengkapi constraints/indexes/ACL kolom/role memberships/affected function bodies/enrollment/batch mapping saat tahap baseline; uji SQL engine/roles/concurrency dan backup/recovery sebelum persetujuan apply terpisah.
5. Jangan menganggap hasil ini mengganti pemeriksaan provider Google/SMTP/Duitku/Meta/scheduler atau E2E browser. Layanan tersebut belum diaktifkan/diuji pada tahap ini.
