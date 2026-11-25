# B23 — Pra-UAT browser otomatis dengan data dummy

**Status: 13/13 pada jalur dummy yang dijalankan, bukan penerimaan pengguna.** Tidak ada perubahan kode aplikasi, Excel, Midtrans Sandbox, atau database live.

Dijalankan dengan Chromium headless, Next 16.3.3 dev/Webpack, dan fixture HTTP Auth/PostgREST pada loopback. Setiap run memakai mirror privat baru dari 296 file sumber yang sudah direview. Runtime memakai environment kosong lalu konfigurasi dummy; guard socket/fetch dan browser memblokir tujuan non-loopback. Empat aset siswa tidak disalin/dibaca. Tidak ada akses profil akun pengguna, kirim email, jaringan provider, Supabase live, atau deployment.

| Jalan uji | Hasil |
|---|---|
| Login biasa dengan return ke checkout, tanpa `reason=idle` | **Belum lulus lokal.** Auth dummy mengembalikan 200; saat checkout pertama dikompilasi, server dev mencatat `Failed to find Server Action` dan respons 404. Browser tidak mengonfirmasi perpindahan ke checkout dalam 90 detik. Reproduksi celah yang dicatat B12; penyebab akhir dan dampak produksi belum dibuktikan. Bukti: `b23-dummy-browser.txt`. |
| Kontrol `reason=idle` | Buyer dummy berhasil sampai ke checkout yang diminta. Ini tidak menggantikan login biasa. |
| Transfer manual | Rekening bank aktif dummy tampil dan bisa dipilih. Peralihan metode tidak mengirim pesanan atau upload bukti. |
| Kutipan Midtrans dummy | RPC loopback mengizinkan hanya selector dan sesi dummy yang tepat. Browser menampilkan harga/total Rp234.567 dan Rp0 kredit; checkbox consent tetap kosong dan tidak submit. Ini bukan respons Midtrans. |
| Pemeriksaan tambahan | Landing, detail program, harga, penolakan kredensial, status konfirmasi signup, acknowledgement recovery, penjagaan checkout dan riwayat anonim, katalog belajar, dan riwayat kosong. |

Run antara melihat tampilan transfer, tetapi gagal karena RPC kutipan belum ada pada fixture; tidak dihitung lulus (`b23-dummy-manual-browser.txt`). Run final `b23-dummy-final.txt` **exit 0**, 89 request fixture, tidak ada request dummy tak tertangani atau exception halaman. Request tulis REST/POST yang diizinkan fixture hanya pencatatan halaman dummy dan RPC kutipan baca-saja. Browser, Next dan fixture dihentikan; tidak ada listener tersisa.

Log berada di `.superpowers/sdd/2026-11-21-marketing-backlog-resume/`. SHA-256 run final `b2bea1b9b79bb7a31aca946fbaba06d10b813c37c1f112ca8b19dadb522127b5`. B23 tetap menunggu B22 final dan penerimaan pengguna. Belum diuji: pembayaran, akun nyata, email, riwayat berisi pesanan, mobile/cross-browser, dan produksi.

## Hasil manual pengguna pada mirror dummy baru

- Setelah submit login biasa dengan target checkout, screenshot menunjukkan **Program not found** sementara address bar masih `/en/pembeli/login?next=...`. Log dev menunjukkan request checkout merespons, tetapi alur login → checkout belum lulus pada percobaan ini.
- Membuka `/en/checkout?program=b12-dummy&tier=complete` langsung berhasil. Screenshot mengonfirmasi paket `B12 Paket Lengkap Dummy`, total Rp234.567, pilihan Transfer Manual dan Midtrans Snap, serta rekening bank dummy. Namun baris harga paket di Payment Summary menampilkan Rp0 sehingga ringkasan **belum lulus penuh**. Fixture menggunakan `original_price=0`; baris paket di `src/app/[locale]/(marketing)/checkout/page.tsx` merender `originalPrice`, sedangkan total merender `finalPrice`. Ini temuan tampilan lokal, bukan bukti nominal yang akan ditagih. Tidak dilakukan submit atau perbaikan aplikasi.
- Screenshot `/en/program/b12-dummy` mengonfirmasi judul pendek `B12 DUMMY` dan tombol `View Pricing`. Pengguna lalu mengonfirmasi `B12 Paket Lengkap Dummy` Rp234.567 pada halaman harga; halaman program dan harga **lulus pada fixture**.
- Screenshot checkout setelah memilih Midtrans Snap: harga katalog Rp234.567, kredit Rp0 dan total Rp234.567; consent belum dicentang, tombol bayar nonaktif, dan baris paket Payment Summary masih Rp0. Log lokal menunjukkan dua action kutipan dan tidak menunjukkan action submit. Ini bukan UAT pembayaran. Pendaftaran manual belum dicoba; B23 belum ditutup.

## Diagnosis ulang (Chromium + Next Webpack, loopback dummy)

Percobaan pertama otomatis mengeklik sebelum hidrasi (browser melakukan GET native, tanpa POST Auth); tidak dihitung sebagai reproduksi. Pada mirror baru yang sama dengan UAT, browser menunggu action pencatat halaman sebelum submit dan membuka konteks bersih per kasus:

| Alur | Auth dummy | Hasil |
| --- | --- | --- |
| Login biasa, `next=/checkout?...` | 200 | Dua POST ke login dialihkan 307 ke checkout; UI tetap di URL login, paket tidak tampil. |
| Login biasa, `next=/en/checkout?...` | 200 | Hasil sama; menambahkan `/en` ke `next` saja tidak menyelesaikan masalah. |
| Login dengan `reason=idle` (kontrol) | 200 | POST tetap di login, `completeMarketingProfileAction()` tercatat, checkout dan paket tampil. |
| Buka checkout langsung setelah Auth dummy | Sesi sudah ada | Paket tampil, baris harga Rp0, total Rp234.567. |

**Penyebab alur login:** `src/utils/supabase/middleware.ts` mengalihkan request dari halaman login begitu cookie sesi terdeteksi, tanpa membedakan navigasi dari POST Server Action. Redirect 307 mempertahankan metode POST, sehingga permintaan diteruskan ke checkout alih-alih menjalankan konfirmasi profil pada halaman login. `reason=idle` melewati cabang redirect itu. Temuan ini menjelaskan kegagalan navigasi yang berhasil direproduksi; tulisan persis **Program not found** dan 404 Server Action historis tidak muncul pada percobaan baru.

**Penyebab tampilan Rp0:** `original_price=0` pada fixture berarti tidak ada harga pembanding. Baris paket malah merender nilai pembanding tersebut; total tetap menggunakan harga akhir. Keduanya masalah terpisah.

Log Chromium lokal: `b23-diag.YXzCAbbh/browser-diagnosis.log`, SHA-256 `3ca64e8a743f02b028262350b7a68d60551113b93a6896a37e298385a01238ea`. Tidak ada submit pesanan atau koneksi ke provider/produksi. Browser dan listener diagnosis ditutup. Pada tahap diagnosis ini tidak ada perubahan kode aplikasi.

## Perbaikan lokal — 23 November 2026

- `src/utils/supabase/middleware.ts`: POST pada dua halaman buyer-auth (`/pembeli/login` dan `/pembeli/register`, setelah normalisasi locale) tidak lagi terkena redirect navigasi pengguna yang sudah punya sesi. Pemeriksaan sesi/kedaluwarsa, cookie, GET, rute LMS dan proteksi checkout tetap. `completeMarketingProfileAction()` masih mengonfirmasi identitas di server.
- `src/app/[locale]/(marketing)/checkout/page.tsx`: baris paket memakai harga jual jika tidak ada diskon yang sah. Harga pembanding tetap ditampilkan bila benar ada diskon; total, kredit, kutipan, dan pembuatan pesanan tidak diubah.
- Dua tes regresi gagal terhadap snapshot awal (redirect 307 vs 200; harga 0 vs 100000), lalu **2/2 lulus**. Delapan suite terfokus dengan penjaga fetch: **588/588 lulus**, nol skip, tanpa percobaan fetch terblokir. Review diff terhadap empat snapshot awal dilakukan di sesi utama, tanpa reviewer terpisah.
- Chromium + Next/Webpack pada mirror terverifikasi (296 file dasar, hanya dua source diganti): login biasa dengan `next` tanpa dan dengan `/en` sama-sama mencapai checkout. Kontrol `reason=idle` dan buka checkout langsung juga menampilkan paket dengan baris harga dan total **Rp234.567**. Log server mencatat tiga konfirmasi profil dan tidak mencatat pembuatan pesanan. Log `b23-green.NTE1aGLr/browser-green.log`, SHA-256 `2d803a455112eaa3c38d1f4c7dbc4d92dd27c3f5e3f6a7a0942940db9a3bc3ce`; listener ditutup.
- Pendaftaran manual, pembayaran, dan produksi tidak diuji. Tidak ada commit/push/deploy.

## Uji ulang pengguna — 23 November 2026

**Lulus untuk login biasa → checkout dan ringkasan harga, hanya pada fixture lokal.** Pengguna mulai dari halaman login tanpa `reason=idle`. Log browser menunjukkan Auth HTTP 200, POST tetap pada login dan konfirmasi profil tercatat, lalu navigasi klien (`GET` RSC) ke checkout HTTP 200. Tangkapan layar yang dikirim memperlihatkan URL `/en/checkout?program=b12-dummy&tier=complete`, paket `B12 Paket Lengkap Dummy`, harga paket dan total masing-masing Rp234.567, serta kutipan Midtrans dummy dengan kredit Rp0. Kotak persetujuan kosong, tombol bayar nonaktif, dan log tidak menunjukkan action pembuatan pesanan. Pengguna mengonfirmasi harga paket dan total sudah tampil.

Backlog B23 mencatat pendampingan pengguna pada data dummy sebagai selesai. Pada percobaan checkout ini pendaftaran belum dicakup; pembayaran dan persetujuan akhir UAT belum dilakukan.

## Pendaftaran dummy oleh pengguna — 23 November 2026

Pengguna mendaftarkan akun baru pada fixture lokal dengan konfirmasi email yang disimulasikan. Log menunjukkan satu pendaftaran dummy, konfirmasi profil, dan pembacaan proyeksi kelas untuk sesi baru. Tangkapan layar pada `/en/pembeli/kelas-saya` mengonfirmasi **Belum Ada Kelas atau Pesanan**. Ini lulus untuk daftar dan tampilan awal akun tanpa kelas/pesanan. Pengguna lalu keluar (Auth 204), masuk kembali dengan kata sandi akun baru (Auth 200 dan konfirmasi profil tercatat), dan melihat kembali **Belum Ada Kelas atau Pesanan**. Browser mengirim login biasa tanpa parameter `next`, sehingga alurnya kembali ke beranda; Kelas Saya terlihat setelah dibuka. Redirect langsung login → Kelas Saya dengan `next` belum diuji pada percobaan ini, bukan kegagalan autentikasi. Tidak ada email, pesanan, pembayaran, atau akses produksi.
