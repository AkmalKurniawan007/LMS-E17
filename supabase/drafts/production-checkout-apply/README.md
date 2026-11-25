# Production Apply Bundle — Checkout Phase 3 + `enrollments.tier`

Direktori ini berisi skrip gabungan siap-tempel untuk **Supabase Dashboard -> SQL Editor** pada proyek produksi `qkvjkcakxwiwmevgrgku` (PostgreSQL 17.6), tanpa mengubah file sumber Task 2/3 di `supabase/drafts/marketing-checkout-phase3/` dan `supabase/drafts/marketing-checkout-phase3-task3/` yang dipin oleh test suite.

## Mengapa Skrip Ini Diperlukan
1. `apply.sql` asli memakai metacommand `psql` (`\set`, `\if`, `\ir`) yang tidak didukung langsung di Supabase SQL Editor.
2. Patch signup `20261104090000_marketing_signup_profile_security.sql` sudah diterapkan di produksi, sehingga MD5 `public.users` (`7083ec461a25a7a82825bcac7ec440f0`) dan `public.guard_users_role()` (`6b47244f0408af385a6806096866dfc3`) berbeda dari snapshot lama, sedangkan 10 tabel dan 11 fungsi lain tetap identik.
3. Kolom `public.enrollments.tier` belum ada di produksi sehingga konfirmasi Paket 2/3 (`expert`/`complete`) gagal, tetapi `03_preflight.sql` Gate 6e mensyaratkan kolom `tier` **belum ada** sebelum fondasi Task 2 dipasang — maka `enrollments.tier` dipasang di langkah akhir dalam transaksi yang sama setelah postcondition Task 2+3 lulus.

## Urutan Langkah Operator

### Langkah 1 — Apply Skema Phase 3 + `enrollments.tier` (Wajib untuk Paket 2/3 & Fondasi Modular/Duitku)
1. Buka **Supabase Dashboard -> SQL Editor** pada proyek `qkvjkcakxwiwmevgrgku` (role `postgres`).
2. Copy-paste seluruh isi `01_apply_checkout_phase3_and_tier_sql_editor.sql` dan klik **Run**.
3. Skrip berjalan dalam 1 transaksi (`BEGIN ... COMMIT`):
   - Memasang 12 tabel canonical & modular (`course_modules`, `course_module_lessons`, `checkout_gateway_accounts`, `checkout_intents`, `checkout_intent_keys`, `checkout_order_items`, `payment_invoices`, `module_access_grants`, `checkout_bundle_grants`, `checkout_settlement_events`, `notification_outbox`, `checkout_gateway_activation`) + semua RPC/trigger/RLS.
   - Menambahkan kolom `public.enrollments.tier` (`NOT NULL DEFAULT 'bootcamp'`, `CHECK (tier IN ('expert', 'complete', 'bootcamp'))`) dan mem-backfill 59 baris enrollment eksisting ke `'bootcamp'`.
4. Setelah Langkah 1 selesai, **konfirmasi order manual Paket 2 & Paket 3 (`/admin/marketing/orders`) langsung bisa berjalan**.

### Langkah 2 — Isi Variabel Environment Duitku di `.env.local` (atau Hosting Env)
Tambahkan variabel berikut (ganti nilainya dengan kredensial merchant Duitku Anda):
```env
DUITKU_MERCHANT_CODE=your_merchant_code
DUITKU_API_KEY=your_api_key
DUITKU_ENVIRONMENT=sandbox
# Wajib 'true' hanya jika DUITKU_ENVIRONMENT=production:
# DUITKU_ALLOW_PRODUCTION=true
DUITKU_CALLBACK_URL=http://localhost:3000/api/webhooks/duitku
DUITKU_RETURN_URL=http://localhost:3000/pembeli/kelas-saya
DUITKU_EXPIRY_PERIOD_MINUTES=60
```
Catatan:
- Untuk menerima webhook callback otomatis dari server Duitku ke lokal, `DUITKU_CALLBACK_URL` perlu URL publik HTTPS (mis. tunnel ngrok/cloudflared atau domain produksi). Tanpa callback publik, pembeli/admin tetap dapat mengecek status lewat tombol **Periksa Pembayaran** (`reconcileGatewayPaymentAction`) setelah membayar.
- Restart `next dev` / server setelah mengubah `.env.local`.

### Langkah 3 — Aktifkan Akun & Approval Duitku di DB
1. Buka `02_activate_duitku_gateway_TEMPLATE.sql`, isi `v_merchant_code`, `v_environment`, dan `v_channels` sesuai dashboard Duitku Anda.
2. Jalankan di Supabase Dashboard -> SQL Editor.

### Langkah 4 — Terbitkan Modul Paket 1 (Self-Paced Modular)
- Buka `/admin/marketing/programs` -> tab kurikulum/modul (`ModuleCurriculumEditor`), buat dan **Publish** modul + lesson agar tersedia di `/belajar-mandiri/[programSlug]` dan bisa di-checkout via Duitku.

## Catatan Penting Cakupan
- Dengan skema Task 2+3 aktif, **Paket 1 Modular** diarahkan melalui **Payment Gateway Duitku** (`createGatewayCheckoutAction` -> `create_checkout_intent_v1`). Jalur manual modular (`createModularOrder` -> `create_modular_checkout_order`) memang sengaja tidak masuk di Task 2/3 sampai Task 4.
- **Paket 2 & 3 (`expert` / `complete`)** tetap menggunakan **Transfer Manual** + konfirmasi admin di `/admin/marketing/orders`.
