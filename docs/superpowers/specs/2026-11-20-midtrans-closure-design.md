# Penutupan otomatis order Midtrans (kedaluwarsa/batal) — desain v1 (2026-11-20)

Status: DISETUJUI pengguna 2026-11-20. Fakta provider: `.superpowers/sdd/2026-11-20-midtrans-closure-probe/facts.md` (F1–F6).

## Masalah
Order Midtrans yang tidak dibayar tetap `pending` selamanya. RPC penutupan yang ada (`record_midtrans_whole_snap_closure_v2`)
mensyaratkan token-cancel sukses DAN status Core cancel/expire — menurut F2/F3 kombinasi itu tidak terjadi untuk kedaluwarsa,
dan menurut F4 token-cancel bukan bukti penutupan sama sekali (VA tetap bisa dibayar). Pembatalan pembeli setelah Snap dibuat
selalu berakhir `requires_review`.

## Aturan penutupan baru (semua dari inquiry Core yang terautentikasi, bukan dari isi callback)
| Jenis | Bukti yang disyaratkan | Dasar |
|---|---|---|
| `provider_expired` | observasi terbaru `transaction_status=expire` | F3 hanya membuktikan BNI VA; jangan tutup dini |
| `provider_cancelled` | observasi terbaru `transaction_status=cancel` | F5 hanya membuktikan BNI VA; jangan tutup dini |
| `expired_never_started` | observasi terbaru `not_found` (404); semua observasi invoice harus `not_found` dan tanpa transaction ID | 404 setelah transaksi pernah terlihat adalah anomali, bukan bukti transaksi belum pernah mulai |
Pembaruan desain yang disetujui setelah review: untuk **ketiga jenis**, waktu database dan waktu observasi baru harus mencapai `expires_at` invoice + 15 menit. Tidak ada allowlist penutupan dini. Syarat umum: invoice belum `payment_recorded`, tidak pernah ada observasi `paid_candidate`/`needs_review`, observasi sekarang adalah yang terbaru, binding invoice dan merchant cocok. Hasil: closure immutable, kredit reservasi dilepas, order & intent → `cancelled` (sama seperti RPC lama).
`deny` TIDAK menutup (kartu bisa dicoba ulang di halaman yang sama). Refund tetap manual (di luar lingkup).
Jika pembayaran tetap masuk setelah closure (seharusnya mustahil), settlement yang ada tetap mencatat uang dan menandai `needs_review` — uang tidak pernah diabaikan. (Diverifikasi di uji lokal.)

## Pembatalan oleh pembeli (setelah Snap dibuat)
Tombol "Batalkan" → server: Core cancel (`POST /v2/{order_id}/cancel`) + token cancel (menutup halaman sebelum metode dipilih) → inquiry.
- Selalu lakukan inquiry setelah mencoba membatalkan; respons Core/token cancel bukan bukti penutupan. Jika permintaan diterima tetapi belum aman ditutup, tampilkan "Pembatalan diminta, menunggu konfirmasi Midtrans", bukan "Dibatalkan".
- `cancel`, `expire`, atau 404 tanpa riwayat transaksi baru bisa menutup setelah memenuhi aturan di atas. `pending`, hasil meragukan, atau pembayaran masuk tidak ditutup sebagai belum dibayar.
- Status akhir UI memakai proyeksi pembayaran terbaru, bukan hasil replay RPC atau status order mentah. Pembayaran terlambat yang tercatat tetap ditampilkan sebagai pembayaran yang perlu ditinjau.

## Pemicu
1. Webhook Midtrans (`expire`/`cancel`) → setelah observasi tercatat, langsung coba tutup.
2. Halaman pembayaran pembeli / admin yang sudah melakukan reconcile → coba tutup bila syarat terpenuhi.
3. Cron sweep baru `/api/cron/midtrans-reconcile` (otorisasi sama dengan cron lain): invoice Midtrans `pending` yang lewat `expires_at`+15 menit → inquiry → tutup bila syarat terpenuhi. Batas 20 invoice/run.

## Perubahan
- DB (migrasi, perlu izin terpisah): fungsi baru `close_midtrans_invoice_v3(p_invoice_id, p_observation_id, p_kind)` (SECURITY DEFINER, service_role saja) yang memvalidasi aturan di atas dari data tersimpan dan menulis ke tabel closure/release yang ADA. Tidak ada tabel baru; tidak mengubah fungsi settlement. RPC lama dibiarkan (tidak dipakai).
- App: transport `cancelCoreTransaction`, `cancelSnapToken`; orkestrasi penutupan; ubah `cancelMidtransCheckout`; route cron; label UI "Kedaluwarsa"/"Dibatalkan".
- Dampak data production: saat sweep pertama berjalan, 2 order uji trial 1–2 (invoice kedaluwarsa 19 Nov) akan tertutup menjadi `cancelled` bila inquiry memberi 404.

## Uji
Unit (fake transport/RPC), SQL lokal (setiap jenis + penolakan: paid_candidate, observasi bukan terbaru, 404 sebelum +15 menit, replay, race dengan settlement), lalu uji Sandbox di aplikasi: (a) VA dibiarkan kedaluwarsa (menunggu ±60 menit masa invoice), (b) pembeli batal sesudah pilih VA, (c) pembeli batal sebelum pilih metode, (d) notifikasi ganda.
