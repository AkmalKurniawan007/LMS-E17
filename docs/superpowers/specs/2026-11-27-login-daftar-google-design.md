# Draft desain: Login, Daftar, dan Akun Saya di Web Marketing — v0.5

**Status: draft untuk ditinjau, bukan izin mulai coding atau rilis.** Fase pertama membenahi akun **Web Marketing**. Sentuhan ke LMS dibatasi pada penghubung **Kelas Saya → Masuk Kelas** dan regresi akses Paket 2/3 serta akun yang sudah ada. UAT dilakukan setelah implementasi ditinjau dan tes otomatis yang relevan lulus.

## 1. Tujuan

Pengunjung bisa **daftar, masuk, atau memakai Google**, lalu kembali ke halaman asal yang aman, misalnya program atau checkout. Pendaftaran manual membuktikan pengguna bisa mengakses kotak masuknya lewat OTP. Pembeli yang lupa kata sandi dapat memulihkan akun dengan **tautan reset dari email**. Pembeli mengelola data pribadinya di **Akun Saya** yang sudah ada. Dari **Kelas Saya**, Paket 1 tetap menonton video di Web Marketing, sedangkan Paket 2/3 bisa masuk ke kelas yang sah tanpa membuat akun lain. Login admin dan mentor yang sudah ada tetap berfungsi.

**Pendekatan:** lanjutkan alur dan halaman Web Marketing yang sudah ada. Membuat halaman profil kedua akan menduplikasi fungsi `/pembeli/akun`; membenahi LMS sekaligus akan memperluas pekerjaan tanpa menyelesaikan bukti OTP dan reset email terlebih dahulu.

## 2. Keputusan yang sudah disepakati

| No | Keputusan | Sumber |
|---|---|---|
| D1 | **Satu sistem akun** untuk Web Marketing dan LMS, memakai akun Supabase dan tabel pengguna yang sama. | Kamu setuju |
| D2 | **Dua halaman masuk tetap ada:** `/pembeli/login` (dan `/en/pembeli/login`) serta `/login` untuk LMS. **Hasil keduanya harus konsisten.** | Kamu setuju |
| D3 | **Pembeli Paket 1/2/3 tetap memakai akun sendiri.** Pembeli email tetap menggunakan kata sandi sendiri; yang mendaftar dengan Google tetap bisa memakai Google di kedua halaman masuk. Pembelian dan penempatan batch tidak membuat akun baru, mengganti kata sandi, atau mewajibkan ganti kata sandi. Admin melihat data siswa/pesanan dan mengelola batch sesuai izin, bukan kredensial pembeli. | Klarifikasi pengguna |
| D4 | **Ditunda:** opsi A khusus akun baru peserta Mini Bootcamp/Bootcamp yang belum punya akun. Kata sandi sementara berlaku **7 hari**, tampil sekali untuk admin, dan wajib diganti saat pertama masuk. | Opsi A; jadwal dipindahkan ke tahap berikutnya |
| D5 | **Ditunda:** format kata sandi sementara peserta baru dengan 2 digit tahun, nomor urut per tahun mulai 01, dan 4 karakter acak. Ketentuan ini tidak pernah berlaku untuk akun pembeli Paket 2/3. | Jawaban P1, bukan lingkup tahap pertama |
| D6 | Tombol **“Daftar Bootcamp”** di header diganti menjadi **“Daftar”** dan tetap membuka pendaftaran pembeli. | Jawaban P2 |
| D7 | Akun lama yang memakai kata sandi bawaan **wajib mengganti kata sandi**. Pelaksanaannya terpisah, setelah daftar akun ditinjau dan ada izin. | Jawaban P3; pekerjaan keamanan terpisah |
| D8 | UAT Google memakai **kredensial uji dengan callback `localhost`**, bukan kredensial Produksi. | Jawaban P4 |
| D9 | Mentor dan admin baru nantinya memakai mekanisme wajib ganti kata sandi. Untuk menjaga fokus fase ini, usulannya hanya menguji login staf yang sudah ada; pengamanan pembuatan akun baru dikerjakan terpisah. | Jawaban P5; pemisahan pekerjaan diusulkan |
| D10 | **Tahap berikutnya:** Mini Bootcamp dan Bootcamp penuh tetap di luar checkout Web Marketing. Jika dikembangkan nanti, admin mengelola pendaftaran dan batchnya di LMS. | Klarifikasi pengguna |
| D11 | **Web Marketing lebih dulu.** Paket 1 saja tetap video di Web Marketing. Verifikasi jalur **Masuk Kelas** Paket 2/3 tanpa menambah fitur LMS, role per paket, atau mencabut hak program lama. | Batas fase dari pengguna; penghubung A11 disepakati |
| D12 | **Email harus bisa diakses pemilik.** Daftar manual memakai OTP; Google memakai email yang diverifikasi Google. Lupa kata sandi Web Marketing untuk akun email memakai **tautan reset**, bukan meminta pengguna menyalin kode reset. | Klarifikasi pengguna |
| D13 | **Pakai Akun Saya yang sudah ada** (`/pembeli/akun`), privat dan dapat ditemukan lewat menu akun. Uji alur yang sudah ada; tidak membuat halaman profil duplikat atau publik. | Disepakati pengguna |

## 3. Kondisi saat ini (hasil pengecekan kode, 27 Nov)

- **Sudah ada menurut pengecekan kode (belum UAT fase ini):** daftar email dengan **kode OTP**, login email, tombol Google di kedua halaman, satu jalur Google untuk Marketing dan LMS, pembersihan tujuan `next` dari alamat berbahaya, batas idle 12 jam untuk semua peran, serta pemeriksaan profil setelah login.
- **Tujuan setelah login belum sama.** `/login` sudah memilih tujuan berdasarkan peran. `/pembeli/login` mengirim **semua peran** ke tujuan Marketing, termasuk admin atau mentor yang mungkin sebenarnya ingin ke dashboard.
- **Bootcamp belum aman.** Admin membuat akun dengan **kata sandi awal yang sama** di tambah siswa manual dan impor CSV. Fitur wajib ganti kata sandi belum ada. Hal yang sama juga terjadi di pembuatan akun mentor dan admin.
- **Tombol “Daftar Bootcamp” di header** membuka pendaftaran pembeli biasa, padahal akun Bootcamp dibuat admin.
- **Profil pengguna di database perlu dipastikan.** Catatan 4 Nov mencatat bahwa akun baru dari pendaftaran bisa otomatis menjadi “siswa” atau gagal dengan `PROFILE_UNAVAILABLE`. Pengecekan read-only 27 Nov menunjukkan fungsi pembuat profil di Produksi **sudah tidak lagi memaksa “siswa”**, tetapi tidak cocok persis dengan migrasi di repo dan **tidak tercatat di riwayat migrasi**. Ini wajib diverifikasi, bukan diasumsikan.
- **A11:** CTA placement aktif di **Kelas Saya** mengarah ke `/dashboard`, yang tidak ditemukan di inventaris rute lokal. Ini bukan bukti 404 di Produksi. Tautan email pengingat yang juga tercatat di A11 berada di luar fase ini.
- **A19:** dialog login saat checkout belum ramah keyboard: fokus tidak masuk ke dialog dan label tidak terhubung ke kolom isian. Bagian notifikasi A19 tidak ikut dikerjakan.
- **Pemulihan akun Web Marketing saat ini menggunakan kode** di `pembeli/lupa-password`; kebutuhan baru adalah tautan reset. **Akun Saya sudah ada** dan memuat biodata, ringkasan paket, serta kontrol keamanan akun. Periksa dampak jika pemulihan, ganti kata sandi saat sudah masuk, dan konfirmasi perubahan email menggunakan pengirim atau template yang sama.
- Uji [B23](../../audit/2026-11-22-marketing-backlog-b23-dummy.md) membuktikan sebagian alur pada fixture lokal, bukan penerimaan OTP/tautan di kotak masuk nyata atau kelulusan Produksi. Rujukan A01/A03/A07/A11/A19: [laporan audit](../../AUDIT_REPORT.md).

## 4. Perilaku yang akan dibuat

**Batas Web Marketing dan LMS.** Perubahan utama ada di Web Marketing: daftar, login email/Google, reset kata sandi, dialog login checkout, dan akun pembeli. Ke LMS, cukup perbaiki rute dari **Kelas Saya** ke tujuan kelas yang sudah ada dan pastikan hak akses tetap benar. Admin tetap melihat data dan menempatkan batch sesuai izin; mentor tetap terbatas pada batch yang ditugaskan. Jangan mendesain ulang kelas, hak materi, atau BNSP.

### 4.1 Daftar akun pembeli

1. Pengunjung mendaftar dengan nama, email, dan kata sandi sesuai aturan yang ada. Ia harus memasukkan **OTP dari kotak masuk** sebelum akun dapat dipakai untuk checkout atau konten berbayar. Jika alamat salah, ia bisa memperbaikinya dan memulai ulang verifikasi; jika kode belum tiba, ia bisa meminta ulang dengan batas pengiriman. Kode salah atau kedaluwarsa tidak mengaktifkan akun.
2. Jika memilih **Google**, gunakan email yang status terverifikasinya dibuktikan oleh Google melalui alur OAuth yang ada. Jangan meminta OTP kedua atau membuat akun duplikat. Jangan mengaitkan akun hanya berdasarkan email yang dikirim browser. Jika kepemilikan akun lama tidak dapat dibuktikan, jangan gabungkan akun.
3. Setelah terverifikasi, pembeli baru mendapat **profil dengan peran kosong**, bukan siswa. Ia kembali ke tujuan aman semula dengan program/paket/modul yang sama, atau ke **Kelas Saya** jika tidak ada tujuan. Jangan membuat profil aktif jika verifikasi gagal.
4. Pertahankan bantuan masuk bagi email yang sudah terdaftar, tanpa membocorkan nama, peran, atau cara login. Verifikasi kotak masuk bukan jaminan identitas asli atau hilangnya semua akun palsu.

### 4.2 Aturan login yang sama di dua halaman

Setelah login berhasil, **kedua halaman memakai aturan tujuan yang sama**:

| Peran akun | Ada tujuan `next` yang aman | Tidak ada tujuan |
|---|---|---|
| Pembeli Paket 1 saja atau belum punya batch yang sah | Halaman Marketing/pembeli/checkout yang diizinkan; permintaan area kelas LMS kembali ke Marketing | Kelas Saya di Web Marketing |
| Siswa Paket 2/3 dengan batch yang sah | Halaman siswa yang menjadi haknya, atau halaman Marketing/pembeli/program/checkout yang diminta | Kelas Saya di Web Marketing |
| Mentor | Halaman mentor/profil yang diminta | Dashboard mentor |
| Admin | Halaman admin/profil yang diminta | Dashboard admin |

Aturan lain yang sama di kedua halaman:
- arti pesan error yang sama, misalnya email/kata sandi salah, email belum diverifikasi, Google gagal, atau profil belum tersedia;
- Google menghasilkan tujuan yang sama dengan login email;
- membeli paket atau ditempatkan ke batch **tidak** memicu ganti kata sandi atau perubahan cara masuk; hak akses kelas diperiksa di server, bukan hanya dari arah redirect atau visibilitas menu;
- tautan **Lupa kata sandi** dan **Daftar** tersedia dan saling terhubung.

Tujuan yang tidak diizinkan untuk peran itu diabaikan dan diganti tujuan bawaan. Pengguna tidak bisa masuk ke area peran lain lewat `next`. Yang disamakan adalah aturan dan hasilnya, bukan tampilan kedua halaman. Jangan merombak area login LMS; bila butuh perubahan pada kode bersama, jelaskan dan uji dampaknya ke email, Google, dan staf.

### 4.3 Pembelian dan penempatan batch tidak mengubah akun

- **Paket 1:** kepemilikan video tidak memberi enrollment atau akses LMS. Jika akun yang sama juga punya hak kelas sah dari jalur lain, hak tersebut tidak dicabut.
- **Paket 2/3:** pesanan sah menjadi dasar hak paket; akses kelas hanya setelah penempatan batch yang sah. Gunakan akun pembeli yang sama dari awal. Jangan duplikasi profil, mengganti cara login atau kata sandi, mewajibkan ganti kata sandi, atau membuka batch lain.
- **A11 (bagian Web Marketing):** tombol **Masuk Kelas** di **Kelas Saya** mengarah ke rute kelas yang sudah ada dan dapat dibuka oleh peserta yang berhak. Uji dengan mengeklik tombol, bukan hanya menilai URL. Tanpa penempatan yang sah, tidak ada akses kelas, termasuk lewat URL langsung.
- **Admin dan mentor:** pertahankan login dan batas izin yang sudah ada. Perubahan peran pembeli mengikuti aturan otorisasi yang ada; tidak menimpa role staf.

### 4.4 Tombol “Daftar Bootcamp” di header

Label tombol di header halaman utama, baik desktop maupun menu ponsel, berubah dari **“Daftar Bootcamp”** menjadi **“Daftar”** (bahasa Inggris: **“Sign up”**). Tujuannya tetap halaman pendaftaran pembeli.

### 4.5 Kontrak profil di database

Sebelum UAT, pastikan pendaftaran baru, baik email maupun Google, **menghasilkan profil pembeli dengan peran kosong**, tanpa mengganggu peran akun siswa, mentor, atau admin yang sudah ada. Jika database target belum sesuai, buat **migrasi baru yang ditinjau** dan uji di database dummy. Pemasangan ke Produksi tetap butuh izin terpisah.

### 4.6 Dialog login saat checkout

Fokus masuk dan tetap di dialog saat dibuka, lalu kembali ke tombol asal saat ditutup. Escape menutup dialog, label terhubung ke input, dan pesan error terbaca oleh pembaca layar. Uji keyboard dan ponsel.

### 4.7 Lupa kata sandi Web Marketing

- Untuk akun yang memakai email dan kata sandi, pengguna meminta **tautan reset** dari Web Marketing. Kirim lewat alur pemulihan Supabase yang ada, dengan tujuan terdaftar yang sah. Pengguna membuka tautan, mengisi kata sandi baru, lalu dapat masuk dengan kata sandi baru. Tautan kedaluwarsa atau sudah dipakai tidak mengubah akun.
- Jangan menampilkan apakah alamat terdaftar pada permintaan reset. Pertahankan pembatasan permintaan. Gangguan pengiriman tidak boleh dilaporkan sebagai bukti email sudah diterima. Pengguna yang hanya memakai Google tetap bisa memakai Google; jangan membuat akun atau kata sandi baru hanya karena ia menekan Lupa Kata Sandi.
- Tautan reset tidak menggantikan OTP daftar atau proses verifikasi untuk ganti email. Jika template Auth yang sama dipakai area lain, pertahankan kompatibilitasnya dan uji jalur terdampak sebelum melanjutkan. Perubahan konfigurasi layanan Produksi tidak termasuk.

### 4.8 Akun Saya (halaman privat yang sudah ada)

- Buka `/pembeli/akun` dari menu akun desktop/ponsel. Pengunjung tanpa sesi diarahkan masuk; pengguna hanya dapat melihat dan menyimpan data sendiri. Tidak boleh menerima ID pemilik atau peran dari form sebagai dasar akses.
- Tampilkan email akun login, biodata, dan ringkasan paket berdasarkan data yang sudah tersedia. Nama dapat diedit; nomor HP/biodata tambahan tetap opsional. **Kelas Saya** tetap tempat membuka video dan kelas; jangan membuat perpustakaan kedua di Akun Saya.
- Pertahankan kontrol keamanan akun yang sudah ada sesuai cara login. Perubahan email, jika sistem mengizinkan, **wajib diverifikasi melalui Auth** sebelum alamat baru dipakai; jangan ubah email login lewat form biodata. Verifikasi regresi perubahan email dan ganti kata sandi saat sudah masuk bila memakai mekanisme pengiriman yang sama. Jangan menambah profil publik, upload foto, atau formulir profil LMS baru.

## 5. Yang tidak termasuk

- Tidak ada perubahan pembayaran, harga, pemberian materi, atau aturan penempatan batch. Perbaikan login harus menghormati hak akses yang berlaku.
- **Mini Bootcamp dan Bootcamp penuh**, panel Developer, fitur LMS baru, dan desain rinci BNSP ditunda. Jangan menghapus akun, program, atau akses lama yang sah.
- Tidak ada notifikasi transaksi/pengingat baru, WA, scheduler, atau perbaikan email pengingat kelas **A07**. Email yang bisa diakses dapat dipakai untuk notifikasi di masa depan; yang dibuktikan sekarang adalah OTP dan reset.
- Tidak menambah penyedia login lain, verifikasi dua langkah, atau penggabungan halaman login. **A01** (kata sandi bersama pada akun buatan admin) tetap blocker rilis penuh dan butuh pekerjaan terpisah. Verifikasi kontrak profil tidak menutup **A03** (rantai rilis database/checkout). Fase ini tidak menutup seluruh audit.
- Tidak mengubah pengaturan Supabase Auth, Google Cloud, domain, atau email Produksi tanpa izin terpisah.
- Tidak commit, push, deploy, atau menjalankan migrasi Produksi tanpa izin.

## 6. Hal yang harus tetap berjalan

Kode OTP daftar, tombol Google di kedua halaman, jalur pemulihan LMS yang sudah ada, pengaturan keamanan Akun Saya yang tidak diubah, batas idle 12 jam, perlindungan `next`, katalog dan checkout, Kelas Saya, serta akses valid siswa, mentor, dan admin yang sudah ada.

## 7. Cara pengujian

**Tahap 1 — tes otomatis**, tanpa akun nyata, email nyata, atau Google nyata:
- tujuan login untuk setiap peran dari kedua halaman, termasuk `next` berbahaya;
- pendaftaran dan OTP, termasuk kode salah/kedaluwarsa, permintaan ulang, kegagalan kirim, dan profil belum tersedia;
- tautan reset sah, kedaluwarsa, sudah dipakai, dan pemulihan tidak mengubah peran/hak kelas; cek dampak pengirim/template bersama;
- Paket 1 ditolak dari kelas LMS di server; Paket 2/3 hanya bisa membuka batch yang sah setelah penempatan, tanpa akun atau kredensial baru dan tanpa mencabut hak lama;
- profil pembeli baru di database dummy; peran staf dan akun lama tidak berubah;
- Akun Saya hanya membaca/menyimpan data pemilik, email baru tidak aktif tanpa verifikasi, serta dialog checkout bisa dipakai dengan keyboard.

**Tahap 2 — UAT di akhir**, memakai aplikasi `localhost`, database dummy, akun sintetis, dan kotak masuk nyata khusus uji yang disetujui pengguna. Jalankan satu langkah browser per giliran saat mendampingi pengguna.

| No | Skenario UAT | Hasil yang diharapkan |
|---|---|---|
| U1 | Daftar dari checkout dengan email uji dan buka kotak masuk | OTP benar-benar tiba. Sebelum verifikasi tidak bisa checkout; setelah OTP sah, profil pembeli tercatat tanpa role siswa dan pilihan program/paket/modul tidak hilang. |
| U2 | Daftar dan masuk kembali lewat Google uji dari program/checkout | Email terverifikasi, akun tetap sama, tanpa OTP kedua, kembali ke program/checkout yang tepat. |
| U3 | Pembeli login di `/login` dan `/pembeli/login` | Tujuan sama, yaitu Kelas Saya atau `next` yang diminta |
| U4 | Admin dan mentor login di `/pembeli/login` | Diarahkan ke dashboard masing-masing |
| U5 | Pembeli yang hanya punya Paket 1 membuka video dan mencoba URL kelas LMS langsung | Video yang dibeli terbuka di Web Marketing; akses kelas LMS ditolak. |
| U6 | Pembeli Paket 2 dengan email membuka Kelas Saya sebelum dan sesudah penempatan | Belum bisa masuk sebelum penempatan. Sesudahnya, klik **Masuk Kelas** membuka batch sendiri, tanpa akses tambahan BNSP. Akun dan kata sandi tetap sama. |
| U7 | Pembeli Paket 3 dengan Google membuka Kelas Saya sebelum dan sesudah penempatan | Belum bisa masuk sebelum penempatan. Sesudahnya, klik **Masuk Kelas** membuka batch sendiri dengan akun Google yang sama; tidak ada pemberian hak BNSP atau penerbitan sertifikat baru. |
| U8 | Login dengan kata sandi salah, gunakan `next` yang tidak diizinkan, dan coba membuka kelas orang lain | Pesan dan tujuan pemulihan sesuai kasus; akses peran/batch lain ditolak. |
| U9 | Buka dialog checkout dengan keyboard dan di ponsel, lalu cek header | Dialog bisa dipakai tanpa mouse; tombol **Daftar** membuka pendaftaran pembeli. |
| U10 | Minta reset kata sandi dan buka kotak masuk uji | Email berisi tautan yang benar-benar tiba. Tautan membuka form kata sandi baru; kata sandi baru berhasil dipakai dan tautan tidak bisa dipakai ulang. Role dan hak kelas tetap. |
| U11 | Buka **Akun Saya** dari menu desktop/ponsel, bandingkan sesi pemilik dan pengunjung tanpa sesi | Pemilik melihat data dan paketnya sendiri, menyimpan biodata, dan melihat hasil setelah reload. Pengunjung diarahkan masuk. Kontrol keamanan yang tersedia tetap berfungsi; email baru tidak aktif tanpa verifikasi. |

UAT Google butuh **client uji dengan callback `localhost`** (D8). Jika belum siap, U2/U7 berstatus **terblokir**. Jika pengirim email/templat uji atau kotak masuk belum siap, U1/U10 dan bagian pengiriman U11 berstatus **terblokir**. Respons HTTP, pesan “terkirim”, dan simulasi pengiriman bukan bukti email masuk.

## 8. Catatan untuk tahap berikutnya

- **Mini Bootcamp dan Bootcamp penuh** tetap dua program yang dikelola lewat LMS, bukan produk checkout baru. Reguler/Private dapat menjadi varian batch Bootcamp penuh. Jadwal, lokasi/tautan, materi, proyek, dan fitur per program dibahas di desain sendiri.
- **Akun peserta yang sudah ada tetap dipakai.** Untuk akun baru buatan admin, simpan keputusan opsi A sebagai dasar: format `e17course` + tahun (WIB) + nomor urut per tahun minimal dua digit + `-` + 4 karakter acak, dibuat tanpa nomor ganda. Kata sandi jangan masuk log; tampil sekali kepada admin, berlaku 7 hari, wajib diganti, dan penerbitan ulang harus menutup sesi lama. Desain penyimpanan/pembagian kredensial dan cara menerapkan gerbang ganti kata sandi perlu ditinjau pada tahap itu. Tidak disediakan pada fase pembeli Paket 2/3.
- **Keamanan akun staf/legacy:** pertahankan keputusan P3/P5 sebagai tindak lanjut terpisah. Temuan password awal bersama tetap terbuka; jangan menganggap fase login pembeli telah membuat provisioning staf aman atau menerapkan perubahan pada akun nyata.
- **Panel Developer dan rincian BNSP:** tentukan setelah paket awal terbukti. Mengaktifkan fitur tidak boleh memberi akses di luar kepemilikan dan placement yang valid.

## 9. Urutan pengerjaan

1. Verifikasi kontrak profil pada database dummy dan petakan konfigurasi pengirim/template uji, callback Google, serta jalur pemulihan yang dipakai bersama.
2. Benahi daftar, login email/Google, tautan reset, kembali ke checkout, dialog aksesibel, dan label **Daftar**.
3. Uji **Akun Saya** yang ada dan perbaiki penghubung **Masuk Kelas** jika masih memakai rute yang salah. Cek batas Paket 1, Paket 2/3, dan regresi staf.
4. Review diff, jalankan tes otomatis, lalu jalankan UAT U1–U11 sesuai prasyaratnya. Pisahkan hasil lokal dari keputusan rilis.

Estimasi lama **6–8 hari kerja** tidak berlaku untuk lingkup baru. Tetapkan estimasi saat membuat rencana implementasi, setelah baseline dan prasyarat UAT diketahui.

## 10. Aturan kerja untuk AI yang mengerjakan fase ini

Aturan ini berlaku untuk koordinator dan subagen **pada fase ini** dan melengkapi `AGENTS.md`, bukan menggantikannya. Sertakan bagian ini dalam brief implementasi.

1. **Mulai hanya setelah diberi izin.** Menyetujui draft bukan izin coding, akses layanan nyata, atau rilis. Sebelum mengubah kode, petakan setiap perubahan ke §4 dan uji ke §7, baca `AGENTS.md` serta panduan Next.js versi terpasang, dan catat perubahan pengguna yang sudah ada. OpenAI mengoordinasikan; implementasi substantif mengikuti delegasi `coder` / `nine-router/pi`. Jika delegasi gagal, laporkan; jangan diam-diam ganti model atau mengambil alih perubahan besar.
2. **Jangan menambah lingkup.** Utamakan fungsi, halaman, dan komponen yang sudah ada. Tidak menambah route profil, role per paket, penyedia Auth, dependensi, atau migrasi jika jalur yang ada mencukupi. Jangan refactor bagian yang tidak perlu disentuh. Kalau perbaikan memerlukan migrasi, perubahan kontrak akses, atau fitur di luar §4, hentikan bagian itu, jelaskan alasannya, dan minta persetujuan. Menemukan bug lain bukan izin memperbaikinya.
3. **Jangan melemahkan keamanan supaya tes hijau.** Jangan lewati OTP, verifikasi Google, kepemilikan data, penempatan batch, atau izin server. Jangan memalsukan receipt, menurunkan peran lama secara massal, mengandalkan menu tersembunyi sebagai proteksi, atau mengandalkan metadata dari pengguna untuk role. Jangan mengubah entitlement, pembayaran, harga, atau menetapkan hak BNSP lewat perbaikan login.
4. **Batasi lingkungan dan data.** Tes otomatis memakai fixture sintetis/mocked. UAT memakai database uji terisolasi, client Google uji, dan kotak masuk khusus yang disetujui. Jika target tidak jelas, jangan jalankan. Jangan membaca `.env*` atau file data/template siswa yang dibatasi proyek; jangan meminta kredensial dikirim lewat chat, membaca akun pembeli nyata, atau mencatat email pribadi, kata sandi, OTP, token, tautan reset mentah, maupun kunci di log atau laporan.
5. **Jangan menyentuh Produksi atau pekerjaan pengguna.** Jangan commit, push, deploy, membuat worktree/reset/stash, menjalankan migrasi database, mengubah akun atau konfigurasi live (Supabase Auth, email/SMTP, Google, domain), mengaktifkan pembayaran, scheduler, atau WA tanpa izin terpisah. Jangan menimpa perubahan yang tidak dibuat untuk fase ini. Perubahan konfigurasi uji yang belum disetujui juga harus ditanyakan sebelum dilakukan.
6. **Buktikan sebelum menyatakan selesai.** Tulis regresi untuk masalah yang diperbaiki. Review diff dan jalankan cek relevan. Laporkan per skenario: **lulus, gagal, belum diuji, atau terblokir**, beserta perintah/hasil dan lingkungan (mock, DB dummy, atau UAT browser/email nyata). Jangan sebut lolos hanya dari bacaan kode, pesan sukses di UI, simulasi email, hasil subagen, atau hasil uji lama. Anonimkan bukti UAT.

**Format laporan AI:** perubahan dan file → syarat draft yang dicakup → cek yang benar-benar dijalankan dan hasilnya → yang belum diuji/terblokir → risiko atau keputusan yang perlu diminta. Jika instruksi saling bertentangan, berhenti pada bagian terdampak dan tanya satu hal yang diperlukan, bukan menebak.
