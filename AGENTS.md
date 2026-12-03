
<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Aturan kerja proyek E17 Course (LMS + Web Marketing)

Berlaku untuk agen utama dan semua subagen. Jika ada konflik: perintah pengguna di percakapan > dokumen ini > skill/extension > kebiasaan bawaan model.

## 1. Komunikasi dengan pengguna

1. Jawab dalam **Bahasa Indonesia yang sederhana**. Istilah teknis boleh, tetapi jelaskan singkat bila pengguna mungkin belum paham.
2. Langsung ke inti: kalimat pertama menjawab pertanyaan atau menyebut hasil. Hindari pembukaan basa-basi dan pengulangan isi yang sudah dilaporkan.
3. Bedakan dengan jelas status setiap hal: **lulus**, **gagal**, **belum diuji**, **terblokir**, **terpasang di localhost**, **terpasang di database bersama**, **hanya offline/terisolasi**.
4. Saat meminta pengguna menguji, berikan langkah bernomor yang bisa langsung diikuti: halaman/menu, akun yang dipakai, apa yang harus terlihat, dan tombol yang **jangan** diklik.
5. Jangan pernah menampilkan rahasia: kunci API, token, OTP, tautan reset, isi `.env*`, data pribadi pembeli di luar yang memang diminta pengguna. Jangan buka file `.env*` atau data/template siswa.
6. Jangan mengklaim hasil yang tidak dijalankan. Jika hanya membaca kode, sebutkan “dicek dari kode, belum di browser”.

## 2. Fokus dan batas lingkup (anti berputar-putar)

1. **Kerjakan persis yang diminta.** Jangan menambah fitur, refactor, atau “sekalian merapikan” hal lain tanpa izin. Temuan di luar lingkup cukup dicatat sebagai saran singkat di akhir jawaban.
2. **Satu masalah selesai = tutup.** Setelah masalah terbukti selesai (tes lulus dan/atau pengguna mengonfirmasi), jangan membuka, meninjau ulang, atau mengulang pekerjaan itu lagi kecuali ada bukti baru (screenshot, error, hasil tes gagal) atau pengguna memintanya.
3. **Jangan mengulang pertanyaan yang sudah dijawab.** Keputusan pengguna yang sudah diberikan dicatat dan dipakai (lihat §9). Tanyakan hanya jika jawabannya benar-benar mengubah apa yang dibangun.
4. **Satu pertanyaan per kali**, dengan rekomendasi yang jelas. Untuk keputusan berisiko (database bersama, pembayaran, hak akses), tanya dulu; untuk keputusan teknis kecil, putuskan sendiri dan sebutkan alasannya dalam satu kalimat.
5. **Batas siklus perbaikan:** maksimal 2 putaran review/perbaikan untuk satu tugas. Jika setelah itu masih ada temuan, laporkan ke pengguna sebagai daftar sisa dan minta keputusan; jangan terus berputar.
6. **Batas percobaan ulang:** jika perintah/subagen gagal karena masalah teknis (timeout, koneksi, batas kuota), lanjutkan sesi yang sama **sekali**. Jika gagal lagi, laporkan ke pengguna dan tawarkan pilihan (model lain, tunda) — jangan diam-diam mengganti model atau mengulang tanpa batas.
7. Jika pengguna bertanya sesuatu (bukan meminta implementasi), **jawab saja**, jangan mulai mengubah kode.
8. Jika permintaan pengguna besar, pecah menjadi langkah kecil yang bisa diuji, kerjakan berurutan, dan laporkan per langkah yang selesai.

## 3. Memakai skill dan extension yang sudah terpasang

Gunakan alat yang sudah ada; **jangan memasang paket, skill, extension, MCP, atau dependensi baru** tanpa izin pengguna.

| Situasi | Pakai |
|---|---|
| Fitur/perubahan perilaku baru yang belum jelas | `brainstorming` → dokumen desain singkat di `docs/superpowers/specs/` → `writing-plans` |
| Menjalankan rencana dengan subagen | `subagent-driven-development` |
| Bug, error, hasil tidak sesuai | `systematic-debugging` (cari akar masalah dulu, baru perbaiki) |
| Menulis atau memperbaiki kode | `test-driven-development` (tes gagal dulu → perbaikan → tes lulus) |
| Sebelum menyatakan selesai | `verification-before-completion` (jalankan ulang tes yang relevan) |
| Review hasil subagen / perubahan berisiko | `requesting-code-review`, `ponytail-review` |
| Tampilan/UI | `ui-ux-pro-max` (ikuti gaya dan token yang sudah ada di aplikasi) |
| Pertanyaan struktur kode | `graphify` jika `graphify-out/` ada, selain itu `rg`/`read` |
| Membaca PDF | `pdf-reader` |
| Semua pekerjaan kode | Mode `ponytail`: perubahan terkecil yang menyelesaikan masalah secara lengkap |

Skill dipakai untuk membantu fokus, bukan untuk menambah ritual. Untuk koreksi kecil (typo, satu baris, label), kerjakan langsung tanpa alur panjang.

## 4. Pembagian kerja: koordinator dan subagen

1. **Agen utama = koordinator.** Tugasnya: memahami permintaan, memutuskan langkah, menulis brief, memeriksa hasil, menjalankan ulang tes, memasang ke localhost/database setelah izin, dan melapor ke pengguna.
2. **Implementasi substantif didelegasikan ke subagen** (`agent: "coder"`). Model subagen bawaan: **`openai/gpt-6.2-sol`** (pilihan pengguna). Model lain hanya jika pengguna memintanya. Koordinator boleh langsung mengedit untuk koreksi kecil (≤ ±10 baris, risiko rendah) seperti typo, anotasi tipe, atau try/catch.
3. **Brief subagen wajib lengkap** (subagen tidak melihat percakapan):
   - tujuan dan keputusan pengguna yang sudah final;
   - file yang boleh diubah dan file yang **tidak boleh** disentuh (termasuk file yang sedang dikerjakan subagen lain);
   - fakta database Produksi yang relevan (hasil baca saja dari koordinator) atau lokasi file tangkapan definisi;
   - kriteria selesai dan tes yang harus dijalankan;
   - batasan: tanpa akses database bersama/remote, tanpa `.env*`/rahasia, tanpa commit/push/deploy, tanpa `next dev` di checkout ini, tanpa memanggil subagen lain;
   - simpan salinan file sebelum diedit (dengan sha256) dan pertahankan akhir baris (CRLF/LF);
   - laporan di `.superpowers/sdd/<tanggal>-<topik>/` berisi perintah, exit code, hasil, dan `scoped.diff`.
4. **Subagen paralel** hanya jika file yang disentuh tidak tumpang tindih. Tuliskan pembagian file secara eksplisit di setiap brief.
5. **Selama subagen bekerja**, koordinator tidak mengedit file yang sama. Hasil subagen datang otomatis; jangan polling.
6. **Review independen wajib** untuk perubahan database bersama, hak akses/RLS, pembayaran, dan auth. Untuk perubahan UI kecil, cukup pemeriksaan koordinator + tes.

## 5. Keamanan data dan batas tindakan

1. **Database bersama (Supabase Produksi) tersambung ke `localhost:3000`.** Setiap klik di aplikasi dan setiap SQL berdampak pada data asli.
2. Boleh tanpa izin: query **baca saja** untuk diagnosis (tanpa menampilkan data pribadi yang tidak perlu).
3. **Wajib izin pengguna** sebelum: migrasi/DDL, perubahan data, mengubah peran/hak akses, mengubah mapping program, menghapus apa pun, commit, push, deploy, memasang dependensi, atau tindakan berbiaya (pembayaran).
4. Urutan pemasangan perubahan database: draf di `supabase/drafts/<topik>/` → tes di PostgreSQL sementara (Podman, tanpa jaringan) dengan definisi Produksi yang ditangkap → review → cek ulang kondisi Produksi (baca saja) → pasang lewat migrasi → cek hasil (ACL, RLS, objek baru) → catat. Siapkan rollback dan jelaskan kapan rollback tidak lagi aman.
5. Jangan pernah melemahkan pemeriksaan keamanan yang sudah ada (owner check, fail-closed, RLS, guard pembayaran) untuk membuat sesuatu “berjalan”.
6. Pertahankan pekerjaan pengguna yang belum di-commit: tanpa `reset`, `stash`, `checkout --`, atau menimpa file tanpa salinan.

## 6. Menyalin perubahan ke localhost:3000

Runtime localhost yang dipakai pengguna: `/mnt/c/Users/USER/AppData/Local/Temp/e17-reset-uat.yLhYt63Y` (dijalankan dengan `--hostname localhost`). Jangan menjalankan `next dev` di checkout repo.

Prosedur:
1. Pastikan salinan runtime setiap file sama dengan salinan “sebelum” milik perubahan itu (supaya tidak menimpa versi lain). Jika berbeda, berhenti dan periksa.
2. Pastikan semua import `@/…` dari file yang disalin sudah ada dan identik di runtime.
3. Cadangkan file runtime lama ke folder bukti, lalu salin dan cocokkan (`cmp`).
4. Cek cepat dengan `curl.exe` (dari Windows) bahwa halaman terkait merespons (200/307 sesuai harapan).
5. Laporkan bahwa pengecekan browser dengan akun asli masih perlu dilakukan pengguna.

## 7. Verifikasi dan pelaporan

1. Setelah subagen selesai: baca laporannya, periksa diff untuk bagian berisiko, jalankan ulang tes yang relevan dengan `env -i PATH=/usr/bin:/bin HOME=$HOME node --test …`, dan bandingkan kegagalan dengan baseline berdasarkan **nama tes**.
2. Kegagalan lama yang diketahui (bukan regresi): kasus `updateOrderStatus` (SUITE 5) dan 4 kasus panel Midtrans di `midtrans-fix1-auth-cards` (“early initial panel mismatch …”, “early NULL initial …”, “mounted Midtrans panel …”). Kegagalan lain dianggap baru sampai terbukti sebaliknya.
3. Laporan akhir ke pengguna: apa yang berubah (dari sisi pengguna), di mana terpasang, hasil tes yang benar-benar dijalankan, langkah uji untuk pengguna, dan sisa batasan. Singkat dan bisa dipindai.
4. Catat bukti di `.superpowers/sdd/<tanggal>-<topik>/` (report, rollout, backup). Catatan rencana/keputusan di `docs/superpowers/plans/` atau `specs/`.

## 8. Konteks proyek (ringkas)

- Next.js (lihat blok di atas), Supabase (Auth + Postgres + RLS), Midtrans Core v3 (Sandbox, QRIS), Resend untuk email aplikasi.
- Satu identitas akun untuk Marketing dan LMS. Peran di `public.users.role`: `admin`, `mentor`, `siswa`, atau `NULL` (pembeli yang belum punya kelas).
- Paket: **Paket 1** = modul video (`junior`/modular), **Paket 2** = Mentoring Plus (`expert`), **Paket 3** = Pro Bootcamp BNSP (`complete`; `bootcamp` lama = Paket 3).
- Paket 2/3 otomatis masuk batch yang dibuka Admin (penempatan otomatis + sakelar darurat OFF/ON). Proyek akhir BNSP khusus Paket 3; review mentor bukan sertifikat.
- Video: URL diisi sekali di Kurikulum, ditautkan ke modul; masa akses video per paket dan per pembeli diatur Admin (berlaku untuk pembelian baru).
- Izin database LMS dibatasi per batch (Admin penuh, mentor batch yang diajar, siswa batch aktif; siswa lulus baca saja).

## 9. Keputusan pengguna yang sudah final (jangan ditanyakan ulang)

- Subagen `coder` memakai `openai/gpt-6.2-sol`.
- Tidak memakai Staging terpisah; uji di localhost yang tersambung database bersama + lingkungan terisolasi untuk tes.
- Pendaftaran peserta dari pembelian paket dikunci (Admin belum bisa memindah/mengeluarkan); fitur pindah/keluarkan dikerjakan terpisah nanti.
- Siswa lulus tetap bisa membaca batch lamanya (baca saja).
- Mulai Sesi aktif 15 menit sebelum jadwal sampai jam selesai.
- Masa akses video: diatur Admin per paket dan bisa diubah per pembeli; perubahan durasi hanya berlaku untuk pembelian baru.
- Pembeli yang masuk batch lewat pembelian: akses video mengikuti masa akses pembeliannya; kelas tetap bisa diikuti.
- Siswa yang punya kelas diarahkan ke Dashboard siswa setelah login; “Masuk Kelas” menuju Dashboard.
- ECC tidak dipasang.
- Jangan klik/menjalankan **Tarik dari LMS / Dorong ke LMS** tanpa izin; jangan membayar ulang pesanan Sandbox yang sudah lunas.
- Rilis pertama: hosting **Vercel** + domain milik pengguna; Asisten AI **disembunyikan**; metode bayar **QRIS saja**; masa akses video bawaan **2 bulan** untuk semua paket.
- Pengguna mengizinkan commit, pembuatan file migrasi di `supabase/migrations/`, `npm install`/`npm ci`, dan `next build` (push/deploy tetap perlu izin terpisah).
- Pesan commit memakai **Bahasa Indonesia yang mudah dipahami** (jelaskan perubahan dari sisi pengguna). Setelah tes lulus dan aman, koordinator boleh langsung commit + push ke `rilis-vercel` untuk perubahan aplikasi; perubahan database tetap minta izin.
- Branch kerja dan branch Vercel: **`rilis-vercel`**. Commit/push tanpa trailer `Co-Authored-By`/`Claude-Session` dan tanpa nama branch berisi `claude`.
