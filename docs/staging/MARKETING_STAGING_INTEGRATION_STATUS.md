# Penyelesaian web marketing — staging

## Target yang disetujui

User memilih **staging yang sekarang terlebih dahulu**, termasuk Duitku sandbox; bukan produksi atau uang nyata. Scope: akun pembeli, katalog/modul, pesanan/pembayaran, kelas/video, notifikasi terkait. Jangan memperluas pekerjaan LMS lain.

**Status: DALAM IMPLEMENTASI. Belum seluruh alur berfungsi atau teruji end-to-end.**

## Fakta database yang diamati

Metadata PostgreSQL 17.11 staging dibaca melalui konektor read-only pada 2026-11-03 (capture awal `2026-11-03 10:02:07.066708+00`). Tidak membaca data bisnis, rahasia, atau mengubah database.

| Bagian | Yang benar-benar terpasang | Kekurangan untuk integrasi |
|---|---|---|
| Program dan paket | `marketing_programs`, `marketing_program_tiers` | Harga ada di tiers/modul, bukan program. Query harus cocok kolom aktual. |
| Modul dan pelajaran | `course_modules`, `course_module_lessons`, `module_access_grants`; forced RLS | Pemutar/kelas saya lama belum mengonsumsi hak modul. |
| Pesanan | `checkout_orders`, ID program TEXT historis | Belum ada `checkout_order_items`; belum ada snapshot modul/harga tepercaya. |
| Duitku | Tidak ditemukan tabel `payment_invoices` dalam pemeriksaan nama tabel | Invoice/merchant order/reference/channel/status belum terikat secara persisten; callback lama tidak membuktikan transaksi atomik. |
| Materi video lama | `marketing_program_curriculum` mempunyai `video_url`, `preview_video_url`, `access_tiers` | SELECT publik USING true + table SELECT anon/authenticated teramati. DTO publik dan ACL harus diperketat bersama agar pemutar/admin tidak rusak. |
| Akses video lama | `video_access`, unique(user_id,program_id), ID program TEXT | Pertahankan hak historis, termasuk junior lama. Pembelian modul baru tidak boleh membuat hak seluruh program. |
| Akun | `users` dengan role nullable dan atribut profil dasar | Tidak ada kolom `updated_at`; role NULL pembeli valid, bukan perlu dipromosikan otomatis ke siswa. |
| Notifikasi | `in_app_notifications`: title,message,action_url,is_read; tanpa kolom type | Empat policy masih memakai app_is_lms_member, belum own-recipient; pembeli role NULL tidak sesuai. |

ACL teramati: tabel checkout/curriculum/video_access/notifications memberi delapan privilege PG17 kepada anon/authenticated/service_role; 0 ACL kolom eksplisit. Default privilege tabel public untuk pemilik postgres/supabase_admin juga luas. Recursive role membership dari anon/authenticated/service_role hanya mencapai dirinya masing-masing saat diamati. Ini bukti katalog, bukan uji impersonasi/privilege efektif/runtime atau jaminan drift tidak terjadi.

## Pekerjaan terdelegasi (ACK bukan hasil)

1. `coder-marketing-order-items`: persistensi item/harga otoritatif dan konfirmasi admin transfer manual secara transaksional; SQL korektif baru **DRAFT, NOT APPLIED**. Duitku invoice durable dikerjakan setelah fondasi ini direview.
2. `coder-marketing-video-integration`: pemutar hak modul/legacy, kelas saya, DTO publik tanpa paid URL, admin read terkontrol dan draft ACL materi lama.
3. `coder-marketing-account-integration`: akun/profil pembeli, tujuan login lokal/locale, lonceng notifikasi own-recipient dan draft policy/ACL notifikasi.

Baseline segar 349 berkas terpilih: `/tmp/e17-marketing-completion-before.qrl_ruxo/`. Main tidak mengedit file implementasi yang sedang dimiliki coder. Tidak ada hasil agen yang diasumsikan sebelum completion otomatis.

## Gate sebelum dinyatakan selesai

- Review diff dan preservasi pekerjaan pengguna; tes relevan pada implementasi nyata.
- Review SQL baru; engine/role/rollback/concurrency checks belum dilakukan. Tidak ada PostgreSQL lokal/container tool yang ditemukan saat pengecekan binary. SQL static/mock bukan engine proof.
- Jangan replay `STAGING_UNIFIED_TIER_AND_MODULE_COMMERCE_PATCH.sql` yang sudah diterapkan.
- Konektor MCP tetap read-only. Patch baru tidak di-apply oleh agen; perlu jalur SQL Editor/izin yang sesuai setelah review.
- Duitku: konfigurasi merchant sandbox secara privat, channel teraktivasi dan callback HTTPS; jangan minta key lewat chat. Referensi resmi publik `https://docs.duitku.com/api/id/` dibaca ulang: HMAC-SHA256 inquiry/callback/status, MD5 obsolete. Fetch dokumentasi bukan API payment request.
- Uji akun/login, pilih modul, nominal invoice, status provider, konfirmasi, akses modul yang dibeli saja, denial/draft/expiry dan callback duplikat. Browser redirect bukan bukti pembayaran.
- WhatsApp memerlukan konfigurasi/consent/template/provider resmi; tidak boleh memblokir akses pesanan lunas. Belum diimplementasikan/dikirim.
- Tidak ada commit/push/deploy/produksi/real-money atau email/WhatsApp nyata pada pekerjaan awal ini.
