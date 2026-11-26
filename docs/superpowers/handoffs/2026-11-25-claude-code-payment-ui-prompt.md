# Prompt untuk Claude Code — Redesain UI Pembayaran E17Course

Salin seluruh blok di bawah ke Claude Code (jalankan di WSL yang sama, folder proyek `e17course`).

---

```text
Tugas: rapikan TAMPILAN alur pembayaran E17Course (pilih metode → halaman status → selesai) agar menyatu dengan gaya web marketing E17Course yang sudah ada. Ini pekerjaan UI saja; fungsi pembayaran sudah benar dan teruji — jangan ubah logikanya.

## Baca dulu (wajib, sebelum menulis kode)
1. AGENTS.md — terutama: Next.js versi ini berbeda; baca panduan terkait di node_modules/next/dist/docs/ sebelum menulis kode.
2. docs/superpowers/handoffs/2026-11-25-midtrans-core-payment-handoff.md — status, aturan keamanan, cara uji.
3. Contoh alur yang diinginkan pengguna (toko top-up game; ambil POLA alurnya, JANGAN salin logo, nama, warna, atau desainnya):
   .superpowers/sdd/2026-11-25-payment-ux/reference/contoh-1-pilih-metode.png  (metode dikelompokkan, ringkasan harga + tombol pesan di samping)
   .superpowers/sdd/2026-11-25-payment-ux/reference/contoh-2-status.png        (spanduk besar status + progres 4 tahap)
   .superpowers/sdd/2026-11-25-payment-ux/reference/contoh-3-detail.png        (hitung mundur, rincian, info invoice, QR besar + tombol unduh)
   Tampilan E17Course saat ini (yang mau diperbaiki):
   .superpowers/sdd/2026-11-25-payment-ux/reference/e17-saat-ini-menunggu.png
   .superpowers/sdd/2026-11-25-payment-ux/reference/e17-saat-ini-selesai.png
4. Pelajari gaya web marketing yang sudah ada sebagai acuan visual: src/app/globals.css, src/components/marketing/MarketingHeader.tsx, src/components/marketing/sections/PricingSection.tsx, src/components/marketing/sections/HeroSection.tsx, dan src/app/[locale]/(marketing)/checkout/page.tsx (ringkasan pembayaran gelap di kanan).

## Gaya yang harus dipakai (token yang sudah ada di globals.css — jangan pakai hex baru)
- Warna utama: --color-ink (#1C234A, navy), --color-ink-2, aksen --color-signal (#DCA204, kuning/emas) + --color-signal-hover, --color-butter, --color-mint (sukses), --color-paper/--color-bg-soft (latar), --color-cream-line/--color-border (garis), --color-muted (teks sekunder).
- Font: --font-display (Archivo) untuk judul, --font-sans (Plus Jakarta Sans) untuk isi, --font-mono (JetBrains Mono) untuk nomor VA/invoice/angka.
- Ikuti pola komponen marketing yang ada (radius, bayangan, kartu, tombol). Ikon: lucide-react (sudah terpasang). Jangan tambah dependency.
- Pakai skill yang relevan: frontend-design, ui-styling, design-critique, accessibility-review.

## File yang BOLEH diubah (tampilan saja)
- src/components/marketing/checkout/MidtransCorePaymentPanel.tsx  (halaman status pembayaran)
- src/app/[locale]/(marketing)/checkout/page.tsx — HANYA bagian "Pilih Metode Pembayaran" dan tampilan ringkasan/tombol bayar di kanan.
Jangan ubah file lain kecuali benar-benar perlu, dan jelaskan alasannya.

## Yang TIDAK boleh diubah (logika & keamanan)
- Semua pemanggilan server action, state, useEffect polling, validasi hasil (orderId/programId/amount/method harus cocok), urutan/intervalnya (cek 2 dtk bila instruksi belum ada, lalu tiap 5 dtk, maks 180 kali; cek saat kembali ke tab; cek saat batas waktu habis).
- src/lib/payments/**, actions, SQL, tes logika. Jangan menambah tombol yang membuat tagihan baru/bayar ulang.
- Pilihan metode: hanya QRIS dan Virtual Account (BNI). GoPay sengaja TIDAK ditawarkan (QRIS sudah bisa dibayar dari GoPay/DANA/OVO/ShopeePay/LinkAja/m-banking). Tetap pertahankan rendering GoPay di panel status untuk pesanan lama.
- Teks/atribut yang dipakai tes otomatis — boleh dipindah/di-styling, JANGAN dihapus/diganti bunyinya:
  * Panel status: elemen <li> dengan data-step="created|payment|processing|done" dan aria-current="step" pada tahap aktif; teks "Menunggu pembayaran", "Pembayaran tercatat", "Nomor Invoice", "Bayar sebelum", "Salin nomor VA", "Buka Kelas Saya", "Lihat pesanan saya", "diperbarui otomatis", "Sandbox"; <img> QR dengan alt mengandung "Kode QR pembayaran" dan referrerPolicy="no-referrer"; tombol manual "Cek status pembayaran" hanya muncul setelah cek otomatis berhenti.
  * Checkout: input radio name="paymentMethodType" dengan value manual_transfer/qris/bni_va (urutan manual_transfer, qris, bni_va); teks "GoPay, DANA, OVO, ShopeePay"; tombol bayar dengan atribut data-gateway-submit dan label "Lanjut dengan {Metode} ({harga})".
- Label "Midtrans Sandbox · uji coba" tetap terlihat (ini masih Sandbox).

## Hasil yang diharapkan
1. Halaman pilih metode: kartu metode dikelompokkan (QRIS, Virtual Account, Transfer Manual) seperti contoh-1, dengan logo/teks metode yang jelas, harga tampil di kartu terpilih, kartu ringkasan + tombol bayar menonjol (aksen --color-signal).
2. Halaman status (pola contoh-2 & contoh-3): spanduk status besar sesuai keadaan (menunggu = kuning/signal, selesai = mint/hijau, gagal/kedaluwarsa = netral/merah lembut), progres 4 tahap dengan ikon dan garis penghubung, hitung mundur menonjol, rincian pembayaran di kiri, info metode/invoice/status + QR besar (atau nomor VA besar mono + tombol salin) di kanan, tombol "Buka gambar QR untuk disimpan", indikator "status diperbarui otomatis" yang halus.
3. Responsif: rapi di HP 360px (satu kolom, QR/VA tetap besar), tablet, dan desktop. Tanpa scroll horizontal.
4. Aksesibilitas: kontras ≥ 4.5:1, fokus keyboard terlihat, target sentuh ≥ 44px, perubahan status diumumkan (aria-live), animasi menghormati prefers-reduced-motion.

## Verifikasi (wajib dijalankan, laporkan hasil apa adanya)
node --test tests/midtrans-{core-application,core-transport,core-instructions,webhook-security,checkout-ui-security,learning-rights,owner-projection}.test.cjs tests/marketing-{learning-access,checkout-reliability}.test.cjs
  → harus 321/321 lulus (sebelum perubahan juga 321/321).
npx tsc -p .superpowers/sdd/2026-11-25-payment-ux/tsconfig.json   → exit 0 (bisa beberapa menit).
git -c core.whitespace=cr-at-eol diff --check -- src tests

## Melihat hasil di browser (opsional)
Server uji lokal yang mungkin masih menyala: http://127.0.0.1:31960 (akun pembeli-webhook@example.invalid / WebhookDemo417!).
Server itu memakai salinan file di ~/.local/share/e17course/core-webhook.dR6pn84p/runtime/ — setelah mengedit, salin file yang diubah ke path yang sama di bawah runtime/ agar halaman ter-reload. Halaman pembayaran yang ada di sana sudah LUNAS (tampilan "selesai"). Halaman checkout bisa dibuka untuk melihat pilihan metode, TAPI JANGAN klik tombol bayar (pembuatan tagihan dikunci; jangan membuka kuncinya). Untuk tampilan "menunggu"/"gagal", cukup andalkan tes dan screenshot dari komponen dengan data contoh, atau minta pengguna.

## Aturan
- Jangan commit, push, deploy, atau mengubah pengaturan Midtrans. Jangan membuat tagihan.
- Jangan baca/tampilkan isi ~/.config/e17course/*.env, nomor VA, atau ID pesanan nyata.
- Jangan baca public/data_siswa_*, public/template_siswa.*.
- Jangan menimpa perubahan lain yang sudah ada di working tree (branch main kotor; jangan git checkout/stash/reset).
- Komunikasi ke pengguna dalam Bahasa Indonesia sederhana. Di akhir: daftar file yang diubah, ringkasan visual, hasil tes (angka), dan screenshot sebelum/sesudah bila ada.
```
