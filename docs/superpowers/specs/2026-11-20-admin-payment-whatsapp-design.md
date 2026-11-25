# Notifikasi WhatsApp admin saat pembayaran lunas — desain v1 (2026-11-20)

Status: DISETUJUI pengguna 2026-11-20 (approve_design). Pendekatan B (outbox + pencatatan status).

## Tujuan
Setiap pembayaran Midtrans yang tercatat lunas (event `payment_settled` di `notification_outbox`) memicu SATU pesan
WhatsApp ke nomor admin melalui Fonnte. Pengiriman tidak boleh memperlambat atau menggagalkan webhook pembayaran.

## Kondisi saat ini (fakta)
- Settlement (`settle_midtrans_invoice_v2`) menulis 1 baris `notification_outbox` per invoice: `event_type='payment_settled'`,
  `event_key='settlement:<invoice>'` (unik), `channel='in_app'`, payload `{invoice_id, order_id, fulfillment_status}`.
- Belum ada konsumen outbox. `service_role` hanya punya SELECT di outbox (RLS FORCE, admin-read policy).
- Aplikasi belum dideploy; saat uji berjalan di runtime lokal privat. Token Fonnte ada di
  `~/.config/e17course/fonnte.env` (0600): `FONNTE_TOKEN`, `FONNTE_ADMIN_TARGETS`.

## Desain
### 1. Database (migrasi baru, perlu izin eksekusi terpisah)
Tabel `public.admin_whatsapp_deliveries` — satu baris per event outbox:
`outbox_event_id uuid PK FK→notification_outbox(id)`, `status` ∈ {processing, sent, failed, dead_letter},
`attempts int`, `next_attempt_at timestamptz`, `last_error text` (kode tersanitasi saja), `provider_ref text`,
`claimed_at`, `sent_at`, `created_at`, `updated_at`. RLS + FORCE; SELECT untuk admin (`app_is_admin()`); tidak ada
akses langsung anon/authenticated/service_role.
Dua fungsi `SECURITY DEFINER`, EXECUTE hanya untuk `service_role`:
- `claim_admin_whatsapp_deliveries_v1(p_limit int)` — mengunci (SKIP LOCKED) event `payment_settled` yang dibuat
  SETELAH waktu aktivasi fitur (tanpa backfill event lama), yang belum punya baris, atau `failed` dengan
  `next_attempt_at` lewat, atau `processing` basi (>5 menit). Menandai `processing`, menambah `attempts`, dan
  mengembalikan data pesan: nama program, label tier, nominal, 8 karakter awal order id, waktu settlement,
  environment (sandbox). TANPA nama/email/HP pembeli.
- `complete_admin_whatsapp_delivery_v1(p_id uuid, p_ok bool, p_provider_ref text, p_error_code text)` — `sent`
  atau `failed` dengan backoff (1, 5, 15, 60 menit); setelah 5 kali gagal → `dead_letter`.
Tabel pembayaran dan outbox yang ada TIDAK diubah.

### 2. Aplikasi
- `src/lib/notifications/whatsapp-sender.server.ts` — adapter; implementasi `fonnte` (POST `https://api.fonnte.com/send`,
  header Authorization, timeout 10 detik, tanpa retry di dalam satu panggilan). Konfigurasi dari env server
  `WHATSAPP_PROVIDER=fonnte`, `FONNTE_TOKEN`, `FONNTE_ADMIN_TARGETS`. Token/nomor tidak pernah dicatat di log.
- `src/lib/notifications/admin-payment-whatsapp.server.ts` — `drainAdminPaymentWhatsapp({limit})`: claim → format
  pesan → kirim → complete. Kesalahan di-sanitasi menjadi kode tetap (timeout, http_<code>, provider_rejected, config_missing).
- Pemicu cepat: `src/app/api/webhooks/midtrans/route.ts` memanggil `after()` (Next.js) untuk menjalankan drain HANYA bila
  respons webhook 200; logika webhook/settlement tidak berubah dan respons tidak menunggu WA.
- Pemicu cadangan: `src/app/api/cron/admin-payment-whatsapp/route.ts`, pola otorisasi sama dengan cron pengingat kelas
  (`CRON_SECRET` atau admin POST same-origin). Jadwal Vercel ditentukan saat deploy (Hobby: maks harian; Pro: per menit).
- Runtime privat Sandbox: launcher meneruskan 3 variabel WA dari `fonnte.env` ke child env (allowlist), tanpa mengubah
  profil Midtrans.

### Contoh pesan
```
💰 Pembayaran masuk (Sandbox)
Program: OutSystems Developer — Mentoring Plus
Nominal: Rp899.000
Order: #a069c044
Waktu: 20 Nov 2026 09:59 WIB
Cek detail di dashboard admin E17.
```

## Jaminan dan batasan
- Satu event → paling banyak satu pesan dalam kondisi normal; retry dengan backoff bila gagal; status bisa dilihat admin.
- Kasus langka: Fonnte sudah mengirim tetapi pencatatan `sent` gagal → bisa terkirim dobel saat klaim basi diambil ulang.
  Diterima (notifikasi internal).
- Gateway Fonnte tidak resmi: nomor pengirim bisa diblokir; adapter memungkinkan pindah ke WhatsApp Cloud API nanti.
- Tanpa backfill: 2 event uji lama tidak dikirim.

## Pengujian
Unit dengan fetch/RPC palsu (format pesan, sanitasi, retry, config hilang, webhook non-200 tidak memicu); uji SQL lokal
(claim/complete, SKIP LOCKED, backoff, dead_letter, ACL); lalu satu uji Sandbox nyata: bayar → WA masuk ke admin.

## Di luar lingkup
WA ke pembeli, notifikasi email, transfer manual, deploy, perubahan alur pembayaran.
