# Serah-terima: Pembayaran Midtrans Core (QRIS, BNI VA, GoPay) — 25 Nov 2026

Catatan ini untuk melanjutkan pekerjaan di agen/tool lain (mis. Claude Code). Tidak berisi kunci, nomor VA, atau ID pesanan nyata.

## Tujuan
Pembeli memilih QRIS / BNI Virtual Account / GoPay di checkout E17Course, melihat QR atau nomor VA langsung di E17Course
(tanpa popup Snap), status berubah sendiri sampai "Transaksi selesai", lalu hanya modul/paket yang dibeli yang terbuka.
Referensi alur yang diinginkan pengguna: toko top-up game (pilih metode → halaman status berprogres → selesai otomatis).

## Status (terverifikasi di Midtrans **Sandbox**, lingkungan lokal terisolasi, bukan Produksi)
| Bagian | Status |
|---|---|
| QRIS: QR tampil, bayar via simulator, akses Modul A saja | Lulus |
| BNI VA: nomor VA tampil, bayar via simulator, status berubah otomatis, akses Modul A saja | Lulus |
| Respons pembuatan tagihan hilang → instruksi dipulihkan dari status pesanan yang sama, tanpa tagihan baru | Lulus |
| GoPay | Dihapus dari pilihan checkout atas keputusan pengguna: QRIS sudah bisa dibayar dari GoPay/DANA/OVO/ShopeePay/m-banking. Kode GoPay tetap ada untuk pesanan lama. |
| Virtual Account | BNI saja dulu (keputusan pengguna); BCA/BRI/Mandiri/Permata menyusul |
| Webhook: tanda tangan asli Midtrans diterima (200), kiriman ulang tidak dobel, tanda tangan palsu ditolak (400) — latihan lokal dengan body status asli Midtrans | Lulus |
| Webhook: kiriman asli dari Midtrans Sandbox (26 Nov, lewat tunnel sementara yang hanya meneruskan POST webhook): notifikasi pending → 200, settlement → 200; pesanan lunas & Modul A terbuka saat halaman pembayaran ditutup; 1 pencatatan | Lulus |
| Tampilan UI pembayaran (dirapikan Claude Code, dicek di Next asli desktop & 360px) | Lulus (keadaan gagal hanya diuji lewat tes) |
| Tampilan akhir halaman pembayaran | Ditunda atas permintaan pengguna ("fungsi dulu") |

## Perubahan kode penting sesi ini (belum di-commit)
- `src/lib/payments/midtrans-transport.server.ts`
  - Charge Core menerima HTTP 200 + body `status_code` 201 untuk QRIS & BNI VA (perilaku Sandbox nyata).
  - Timeout charge 20 dtk (Sandbox pernah >3 dtk).
  - `inquireBoundMidtransCoreCharge`: bila transaksi belum terikat (`storedTransactionId === null`) dan status `pending`,
    kembalikan `instructions` yang dibangun dari status pesanan yang sama (VA dari `va_numbers`, URL QR dari `transaction_id`).
- `src/lib/payments/midtrans-checkout.server.ts`
  - `reconcileBoundCorePayment`: kasus di atas → `record_midtrans_core_charge_v3` sekali, tidak pernah charge ulang.
  - DTO `MidtransCorePaymentDTO` punya `expiresAt`.
- `src/components/marketing/checkout/MidtransCorePaymentPanel.tsx`: spanduk status, progres 4 tahap, hitung mundur,
  nomor invoice, rincian, QR/VA, cek status otomatis (2 dtk bila instruksi belum ada, lalu tiap 5 dtk, maks ~15 menit; juga saat kembali ke tab dan saat batas waktu habis). Tombol manual hanya muncul setelah cek otomatis berhenti.
- `src/app/[locale]/(marketing)/checkout/page.tsx`: metode dikelompokkan (QRIS / E-Wallet / Virtual Account), tombol bayar tidak terpotong.
- `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`: `getOrderForPayment` mengutamakan tampilan Core; kirim `program_name`, `tier_label`.
- `src/app/[locale]/(marketing)/pembeli/payment/[orderId]/page.tsx`: meneruskan ringkasan ke panel.
- `supabase/drafts/midtrans-core/03_local_core_result.sql`: `get_midtrans_core_checkout_v3` mengembalikan `expires_at`
  (draf lokal saja; **belum** dipasang di database mana pun selain DB uji sekali pakai).
- Tes: `tests/midtrans-core-transport.test.cjs`, `tests/midtrans-core-application.test.cjs`,
  `tests/midtrans-checkout-ui-security.test.cjs`, `tests/marketing-checkout-reliability.test.cjs`.

## Verifikasi terakhir
```bash
node --test tests/midtrans-{core-application,core-transport,core-instructions,webhook-security,checkout-ui-security,learning-rights,owner-projection}.test.cjs tests/marketing-{learning-access,checkout-reliability}.test.cjs
# 321/321 lulus
npx tsc -p .superpowers/sdd/2026-11-25-payment-ux/tsconfig.json   # exit 0 (bisa >5 menit)
node supabase/drafts/midtrans-core/run-local-prepare.cjs --local-dummy-only   # uji SQL di PostgreSQL sekali pakai (Podman)
```

## Aturan yang wajib dipatuhi (dari pengguna & AGENTS.md)
- Baca `AGENTS.md` (Next.js versi ini berbeda; baca `node_modules/next/dist/docs/` sebelum menulis kode).
- Jangan commit, push, deploy, migrasi database Produksi, atau mengubah pengaturan/callback Midtrans tanpa izin pengguna.
- Hanya Midtrans **Sandbox**. Setiap tagihan Sandbox baru: tunjukkan nominal dari server dan minta persetujuan dulu; pengguna sendiri yang klik bayar.
- Jangan tampilkan/simpan kunci, nomor VA, ID pesanan nyata. Kredensial Sandbox ada di `~/.config/e17course/midtrans-sandbox.env` (izin 600) — jangan dibaca ke chat.
- Jangan baca `public/data_siswa_*`, `public/template_siswa.*`.
- Pertahankan perubahan pengguna yang sudah ada di working tree (branch `main` kotor).
- Bahasa ke pengguna: Indonesia sederhana, satu langkah browser per pesan.

## Lingkungan uji lokal (WSL, di luar repo)
- Terakhir dipakai: `~/.local/share/e17course/core-pay-ux2.*` → app `http://127.0.0.1:31956`, data/auth palsu `127.0.0.1:31957`,
  PostgreSQL sekali pakai di container Podman `e17-core-browser-*` (tanpa jaringan). Akun uji `pembeli-bni@example.invalid`.
  Skrip: `start.cjs` (menyalin file sumber dari repo ke `runtime/`), `authorize-once.cjs` (membuka 1 percobaan tagihan 15 menit),
  `check-preview.cjs` (cek Chromium tanpa membuat tagihan). Hanya berfungsi di WSL yang sama.
- Simulator resmi: `https://simulator.sandbox.midtrans.com/bni/va/index`, `.../qris/index`.

## Langkah berikutnya yang disarankan
1. (Opsional) Pastikan Kelas Saya: video Modul A bisa diputar, Modul B terkunci — sudah lulus di uji QRIS.
2. Uji GoPay di Sandbox (tautan buka aplikasi + QR cadangan) dengan persetujuan nominal.
3. Webhook Midtrans: butuh URL publik (deploy/tunnel) + izin pengguna; kode route `src/app/api/webhooks/midtrans/route.ts` sudah ada dan diuji offline.
4. Rapikan tampilan pembayaran sesuai contoh pengguna (tanpa menyalin logo/desain toko lain).
5. Rencana pemasangan draf SQL Core (`supabase/drafts/midtrans-core/01`–`05`) ke database nyata — butuh izin terpisah; draf saat ini dikunci ke DB uji bertanda.
6. Periksa label "1 Issue" dari Next dev overlay di halaman pembayaran (belum diperiksa).
