# Rancangan Lampiran G — Wireframe Antarmuka LMS E17 Course

Tanggal: 10 November 2026. Status: **disetujui pengguna** melalui pilihan “Setuju, lanjutkan pembuatan 71 wireframe”. Persetujuan terbatas pada pembuatan DOCX dan PNG beserta generator/verifikasi lokal pendukung, bukan perubahan aplikasi/database.

## 1. Tujuan dan keputusan yang sudah diberikan pengguna

Pengguna meminta rancangan antarmuka untuk lampiran, mengikuti daftar pada gambar ScreenClip yang telah dibaca koordinator. Wireframe harus berupa rancangan teks dan kontrol, **bukan tangkapan layar aplikasi berjalan**, serta mencakup modul proyek. Pengguna sudah memilih format **DOCX + PNG per layar**.

Gambar sumber berjudul “Lampiran G Desain Antarmuka Pengguna” dan berisi 17 kelompok. Sumber kebutuhan utama adalah gambar dan permintaan pengguna. Inventaris existing menggunakan `LAPORAN_PROYEK_LMS_UNTUK_PROPOSAL.md`, khususnya Bagian 2 (64 entri fitur), lalu source aplikasi yang dirujuk laporan. Dokumen asisten pada `docs/proposal-ta-d4/` merupakan rancangan, bukan implementasi yang sudah berjalan.

Cakupan “semua” diartikan sebagai **seluruh modul/alur** yang diinventarisasi, bukan satu gambar untuk setiap route, setiap dialog, setiap bahasa, setiap baris data atau breakpoint. Route dengan komponen/alur sama dapat direpresentasikan satu wireframe dengan catatan varian. Tidak ada fitur existing yang sengaja dikeluarkan.

## 2. Pendekatan

Alternatif yang sudah ditawarkan:

1. **DOCX + PNG**: mudah dipasang dalam naskah Word; teks penjelasan/caption dapat diedit. Ini pilihan pengguna.
2. PDF + PNG: mudah dicetak tetapi penyuntingan teks lebih terbatas.
3. HTML + SVG: lebih mudah diperbesar/diedit secara teknis, tetapi membutuhkan langkah tambahan untuk lampiran Word.

Keputusan koordinator untuk bentuk gambar: **low-fidelity grayscale**, bukan mockup berwarna beresolusi tinggi. Alasannya, pengguna secara eksplisit meminta rancangan teks/kontrol, bukan screenshot. Kontrol dalam PNG tidak berfungsi; fungsinya menerangkan susunan dan alur.

## 3. Keluaran yang direncanakan

Direktori baru: `docs/lampiran-g-wireframe/`.

- `LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx`: dokumen utama berbahasa Indonesia.
- `png/`: satu PNG untuk setiap layar yang disepakati, bernama sesuai ID dan judul singkat.
- `README.md`: cara menggunakan gambar/DOCX, batas status existing/usulan, dan daftar isi berkas.
- `manifest.json`: metadata ID, kelompok, judul, aktor, status, sumber, fitur terkait dan berkas gambar. Bukan data pelanggan atau metadata rahasia.
- Source generator lokal bila diperlukan disimpan dalam direktori keluaran yang sama untuk regenerasi; tidak menyentuh source Next.js. Pilihan pustaka dan struktur generator diserahkan kepada pelaksana setelah pemeriksaan kemampuan lokal.

Tidak membuat atau mengganti proposal/laporan lama. Tidak mengubah aplikasi, dependency proyek, konfigurasi Pi/provider, database atau artefak ekspor. Tidak commit/push, migrasi, deployment, transaksi, provider call, SMTP atau menjalankan aplikasi untuk mengambil screenshot.

## 4. Bentuk dokumen dan gambar

- Sampul/judul: “Lampiran G — Desain Antarmuka Pengguna LMS E17 Course”. Tanpa identitas mahasiswa, NIM, tanda tangan atau logo institusi yang dikarang.
- Pengantar singkat menjelaskan wireframe, legenda kontrol dan batas existing/usulan.
- Daftar 17 kelompok sesuai foto, lalu daftar gambar bernomor otomatis/berurutan `Gambar G.1`, `Gambar G.2`, dan seterusnya. ID internal tetap mengikuti kelompok agar filename mudah dicari.
- **Satu wireframe utama per halaman** supaya lampiran terbaca; tiap halaman berisi judul kelompok/layar, gambar, caption, aktor, status, dan penjelasan singkat tentang kontrol/alur. Tidak menjanjikan tepat 71 halaman total karena sampul, daftar dan matriks menambah halaman.
- A4 portrait, Times New Roman 12 pt untuk penjelasan, caption 11 pt. Margin mengikuti acuan akademik lokal: kiri/atas 4 cm, kanan/bawah 3 cm. Itu pilihan penyajian, bukan klaim pedoman terbaru kampus sudah diverifikasi.
- Gambar berupa viewport desktop grayscale. Target awal sekitar **1400 × 1000 piksel**, label utama kira-kira 34 px atau lebih; pelaksana boleh menyesuaikan ukuran supaya teks tetap terbaca setelah masuk lebar halaman. Teks tidak boleh terpotong/bertumpuk.
- Wireframe memakai header, sidebar bila cocok dengan aktor, breadcrumb, judul, kolom input, pilihan, tombol, tab, tabel, card dan dialog. Bukan semua layar dipaksa menggunakan satu tabel generik.
- Kotak video/file/QR/chart berupa placeholder geometris yang diberi nama; tidak perlu gambar/video/QR pembayaran asli.
- Kontrol diberi teks Indonesia dan label eksplisit: contoh `[Cari program]`, `[Pilih batch v]`, `[Unggah bukti]`, `[Simpan draft]`, `[Kirim untuk ditinjau]`. Bentuk/tata letaknya konsisten, tetapi disesuaikan fungsi layar.
- Semua nilai adalah placeholder seperti `[Nama peserta]`, `[Judul kelas]`, `[Nominal]`, bukan data asli, nomor rekening, token, credential, email atau nomor telepon individu.
- Tidak menempel path source panjang di dalam viewport. Rujukan source/route dan ketidakpastian ditempatkan dalam catatan dokumen/manifest.

Contoh arah tampilan, bukan artefak final:

```text
+-------------------------------------------------------+
| E17 Course                         [Notifikasi] [Akun] |
+-------------+-----------------------------------------+
| Dashboard   | Kelas Saya                              |
| Kelas Saya  | [Cari kelas________] [Status v]           |
| Tugas       | +----------------+ +------------------+ |
| Sertifikat  | | [Judul kelas]  | | [Judul kelas]    | |
| Bantuan     | | [Progres]      | | [Progres]        | |
|             | | [Buka kelas]   | | [Buka kelas]     | |
|             | +----------------+ +------------------+ |
+-------------+-----------------------------------------+
```

## 5. Batas kebenaran dan status gambar

Gunakan dua tingkat informasi yang tidak boleh dicampur:

1. **Jenis rancangan**: `Mengacu fitur existing` atau `Usulan AI/alur baru`.
2. **Kondisi source** untuk existing: `Source tersedia; runtime belum diverifikasi`, `Sebagian terhubung`, `UI/contoh`, atau `SOURCE-only dengan external gates`.

- Wireframe existing merupakan abstraksi source, bukan bukti fitur berjalan, screenshot atau bukti pengujian.
- Mock seperti laporan presensi, halaman buat tugas mentor khusus dan detail review portofolio lama tetap dicatat sebagai UI/contoh; kontrol tidak boleh membuat klaim backend sudah ada.
- Payment manual legacy, modular lama dan canonical gateway dibedakan dalam tab/panel/catatan. Tidak menambahkan paid shortcut, no-proof grant, auto-enrollment/bundle atau aktivasi gateway.
- Progres/kelulusan/sertifikat ditampilkan sebagai kontrol/informasi yang memang ada atau placeholder; tidak mengubah default settings menjadi kebijakan resmi atau klaim auto-issuance.
- Seluruh kelompok AI diberi label **USULAN — BELUM DIIMPLEMENTASIKAN**. Jawaban laporan memakai placeholder nominal/sumber, bukan angka hasil query asli.
- Contoh laporan, klarifikasi, akses ditolak, sumber tidak tersedia, panduan, tutor, draft kuis dan draft pengumuman adalah **state/rancangan antarmuka**, bukan hasil evaluasi model.
- Untuk AI, pembatasan sumber materi, pemeriksaan izin, review manusia dan publikasi ditunjukkan sebagai kebutuhan rancangan pada foto. Tidak memilih provider, model, embedding, vector DB, threshold evaluasi, atau mengklaim workflow tersebut sudah tersedia.

## 6. Susunan 17 kelompok dan 71 wireframe yang diusulkan

Nama kelompok mengikuti foto. Setiap nama layar di bawah adalah judul rancangan, bukan route baru yang akan dibuat pada aplikasi.

| Kelompok | ID layar | Layar dan kontrol utama |
|---|---|---|
| 1. Katalog dan pendaftaran | G01-01 | Katalog: pencarian, filter, card program, detail |
| 1 | G01-02 | Detail program: ringkasan, kurikulum, paket/harga, daftar/pilih modul |
| 1 | G01-03 | Pendaftaran pembeli: data akun, email/password, Google, persetujuan yang relevan |
| 1 | G01-04 | Login: email/password, remember-me, Google, pemulihan akun dan pesan profil belum tersedia |
| 1 | G01-05 | Profil akun: identitas sendiri, avatar, simpan dan reset-password; varian buyer/LMS dicatat |
| 2. Pesanan dan bukti pembayaran | G02-01 | Checkout: ringkasan paket/modul, metode bayar, harga server dan konfirmasi order |
| 2 | G02-02 | Pembayaran manual: instruksi, unggah bukti, status pemeriksaan dan kirim ulang sesuai state |
| 2 | G02-03 | Pembayaran gateway canonical: rekening/channel, status/expiry, VA/QR placeholder, periksa status eksplisit dan needs-review |
| 2 | G02-04 | Riwayat pesanan pembeli: filter status, ringkasan akses dan detail pembayaran |
| 3. Dashboard admin dan verifikasi | G03-01 | Dashboard LMS admin: ringkasan akun/batch, grafik placeholder dan alert operasional |
| 3 | G03-02 | Dashboard marketing: order, pemasukan aplikasi placeholder dan kunjungan |
| 3 | G03-03 | CRM/pengguna web: tab leads/akun, pencarian, status dan detail |
| 3 | G03-04 | Katalog marketing admin: program/tier/modul/lesson dan pemetaan program LMS |
| 3 | G03-05 | Program/template LMS: daftar program dan builder kurikulum |
| 3 | G03-06 | Staf internal: daftar, role admin/mentor, buat/ubah/ban dan penugasan |
| 3 | G03-07 | Peserta: daftar, tambah manual, enrollment dan reset akun |
| 3 | G03-08 | Impor peserta: upload CSV/XLSX, mapping, preview dan hasil per baris |
| 3 | G03-09 | Mentor: profil, daftar batch dan penugasan |
| 3 | G03-10 | Verifikasi order: bukti, identitas order, mapping batch dan konfirmasi legacy; canonical hanya reconcile |
| 3 | G03-11 | Akun pembayaran: daftar metode, status dan form pengelolaan admin |
| 3 | G03-12 | Laporan/ekspor: akademik, pertumbuhan dan audit sertifikat; komponen belum tersedia diberi tanda |
| 3 | G03-13 | Laporan presensi admin: UI/contoh yang ditemukan, tidak dipresentasikan sebagai laporan aktual |
| 3 | G03-14 | Pengaturan dan bobot: field konfigurasi, jumlah bobot dan informasi request; tanpa klaim enforcement penuh |
| 3 | G03-15 | Audit: filter dan tabel aktivitas placeholder, batas log lokal dicatat |
| 4. Kelas jadwal dan pengumuman | G04-01 | Batch admin: daftar, filter, form buat/ubah |
| 4 | G04-02 | Detail batch admin: mentor, peserta/tier, sesi dan generate/reset template |
| 4 | G04-03 | Detail sesi admin: jadwal, tautan meeting, status dan penanda BNSP; presensi mock diberi catatan |
| 4 | G04-04 | Dashboard mentor: jadwal/kalender kelas dan ringkasan; statistik contoh dicatat |
| 4 | G04-05 | Detail kelas/sesi mentor: tab materi, tugas, kuis, peserta dan proyek akhir |
| 4 | G04-06 | Presensi mentor: daftar peserta, sumber hadir dan koreksi |
| 4 | G04-07 | Broadcast existing: target, judul/pesan dan histori in-app; tidak menjanjikan email delivery |
| 5. Dashboard peserta dan materi | G05-01 | Dashboard siswa: kelas, agenda, tugas dan notifikasi |
| 5 | G05-02 | Kelas siswa: sesi, jadwal, meeting dan presensi mandiri/tier terkunci |
| 5 | G05-03 | Viewer materi: judul, placeholder materi/video, daftar materi dan selesai; persistence yang belum ada dicatat |
| 5 | G05-04 | Kelas/modul pembeli dan video: daftar hak, syllabus, lesson dan state akses; varian legacy dicatat |
| 6. Tugas kuis dan penilaian | G06-01 | Kuis reguler: pertanyaan, opsi, navigasi, submit dan hasil; kelemahan client-side dicatat |
| 6 | G06-02 | Kuis BNSP internal: eligibility, batas waktu/percobaan dan hasil; bukan sertifikasi eksternal |
| 6 | G06-03 | Tugas siswa: daftar/detail, unggah/link/teks, deadline dan feedback |
| 6 | G06-04 | Proyek akhir siswa: instruksi, berkas/link, kirim dan riwayat feedback |
| 6 | G06-05 | Penilaian tugas mentor: submission, skor dan feedback |
| 6 | G06-06 | Penilaian proyek mentor: dokumen/link, skor dan feedback |
| 6 | G06-07 | Laporan kuis mentor: filter kelas, attempt dan status |
| 6 | G06-08 | Nilai/ranking admin: final_grade/presensi dan komponen belum tersedia |
| 6 | G06-09 | Assessment BNSP internal admin/mentor: eligibility, teori/praktik dan hasil |
| 6 | G06-10 | Form tugas mentor khusus: wireframe halaman UI-only existing, dibedakan dari pembuatan tugas pada detail sesi |
| 7. Sertifikat dan portofolio | G07-01 | Sertifikat siswa: daftar/status dan dokumen |
| 7 | G07-02 | Verifikasi sertifikat publik: input kode/nomor dan DTO valid/revoked |
| 7 | G07-03 | Registry sertifikat admin: pencarian, detail dan revoke; simulasi template global dicatat |
| 7 | G07-04 | Penerbitan batch: template JPG, pilihan penerima, preview placeholder dan progres generate |
| 7 | G07-05 | Portofolio siswa: draft/pending/validated/rejected, link dan kirim review |
| 7 | G07-06 | Review mentor: antrean, preview dan feedback; varian detail mock diberi label |
| 7 | G07-07 | Moderasi admin: showcase/suspension, status review dan consent sebagai state terpisah |
| 7 | G07-08 | Profil portofolio publik dan pengaturan consent: izin pemilik, status tampil/tidak tersedia dan data publik minimal |
| 8. Komunikasi bantuan dan notifikasi | G08-01 | Chat kelas/DM: daftar room, pesan dan composer; bukan chatbot AI |
| 8 | G08-02 | Helpdesk peserta/mentor: daftar, ticket, balasan dan status |
| 8 | G08-03 | Helpdesk admin: antrean, detail, balas/resolve |
| 8 | G08-04 | Panel notifikasi/pengingat: daftar in-app, tujuan tautan dan status reminder; bukan route baru |
| 8 | G08-05 | Riwayat chat pembeli: daftar ruang/pesan read-only dan refresh |
| 9. Halaman dua asisten | G09-01 | Pemilih Asisten Pembelajaran dan Asisten Administrasi; laporan/panduan berada di konteks administrasi sesuai izin |
| 10. Jawaban laporan dan sumber | G10-01 | Prompt, jawaban placeholder, metrik/filter/periode/timestamp, daftar sumber dan drill-down terotorisasi |
| 11. Klarifikasi pertanyaan | G11-01 | Pertanyaan ambigu, pilihan penjelas/periode/paket dan kirim klarifikasi |
| 12. Akses laporan ditolak | G12-01 | Penolakan netral, alasan kewenangan tanpa data privat dan kembali ke fitur berizin |
| 13. Panduan aplikasi dengan sumber | G13-01 | Langkah panduan, rujukan dokumen/versi, buka sumber dan pertanyaan lanjutan |
| 14. Data belum dapat digunakan | G14-01 | Tidak tersedia/needs-review, penjelasan batas, perbaiki parameter atau hubungi admin; bukan jawaban nominal 0 |
| 15. Asisten pembelajaran dan pembuatan draf kuis | G15-01 | Pilih materi yang berhak diakses, percakapan tutor, jawaban bersumber dan abstention |
| 15 | G15-02 | Mentor memilih materi, menentukan bentuk/jumlah soal sebagai input rancangan dan membuat draft; belum dipublikasikan |
| 16. Peninjauan revisi dan penerbitan kuis | G16-01 | Daftar/preview draft soal, kunci pada konteks reviewer, catatan dan ajukan revisi |
| 16 | G16-02 | Revisi draft, versi perubahan, simpan dan kirim ulang untuk review |
| 16 | G16-03 | Persetujuan manusia dan ringkasan publikasi ke kelas yang dipilih; tindakan publish eksplisit |
| 17. Asisten administrasi dan draf pengumuman | G17-01 | Pilih tujuan/audiens/sumber, prompt dan hasil draft pengumuman |
| 17 | G17-02 | Tinjau/edit draft, target penerima, setujui lalu kirim eksplisit; tidak mengklaim pengiriman aktual |

Jumlah yang diusulkan: **71 wireframe**. Jumlah ini adalah hasil pengelompokan rancangan, bukan persentase penyelesaian aplikasi atau jumlah route yang telah berfungsi.

## 7. Pemetaan seluruh 64 entri inventaris

F01–F64 adalah nomor urut baris inventaris fitur pada Bagian 2 laporan saat rancangan dibuat; **bukan ID requirement FR-01–FR-17**. Manifest akhir harus menyimpan juga nama fiturnya agar perubahan urutan laporan tidak merusak keterlacakan.

| Entri inventaris | Wireframe yang mewakili |
|---|---|
| F01 | G01-01, G01-02, G03-04, G03-05 |
| F02 | G03-02 |
| F03 | G03-03 |
| F04, F05, F06 | G01-03, G01-04 |
| F07, F08 | G01-05 |
| F09 | G08-05 |
| F10, F12 | G02-01 |
| F11 | G02-02, G03-10 |
| F13, F14 | G02-03, G03-10 |
| F15 | G03-10, G03-11 |
| F16 | G02-04, G05-04 |
| F17 | G03-01 |
| F18 | G03-02 |
| F19 | G03-06 |
| F20 | G03-05 |
| F21, F22 | G04-01, G04-02 |
| F23 | G04-03 |
| F24 | G03-07 |
| F25 | G03-08 |
| F26 | G03-09 |
| F27 | G06-08 |
| F28 | G03-12 |
| F29 | G03-13 |
| F30 | G07-03 |
| F31 | G07-04 |
| F32 | G06-09 |
| F33 | G07-07 |
| F34 | G04-07 |
| F35 | G08-04 |
| F36 | G08-03 |
| F37 | G03-14 |
| F38 | G03-15 |
| F39 | G04-04, G04-05 |
| F40 | G04-05 |
| F41 | G06-10 |
| F42 | G04-06 |
| F43 | G06-05 |
| F44 | G04-05 |
| F45 | G06-06 |
| F46 | G06-07 |
| F47, F48 | G07-06 |
| F49 | G08-01, G08-02 |
| F50, F51 | G05-01, G05-02 |
| F52 | G05-03 |
| F53 | G05-04 |
| F54 | G06-01 |
| F55 | G06-02 |
| F56 | G06-03 |
| F57 | G06-04 |
| F58 | G07-01 |
| F59 | G07-02 |
| F60 | G07-05, G07-06 |
| F61 | G07-07, G07-08 |
| F62 | G08-01 |
| F63 | G08-02 |
| F64 | G09-01 sampai G17-02, hanya sebagai usulan |

Webhook, cron, Auth callback dan backend lain diwakili melalui state/panel pada layar terkait dan catatan alur, bukan dibuatkan halaman pengguna palsu. Google, varian buyer/LMS, mock vs jalur nyata, dan form/dialog yang berbagi fungsi dijelaskan pada catatan varian masing-masing.

## 8. Verifikasi yang direncanakan dan batasnya

Verifikasi hanya terhadap artefak yang dibuat:

- Jumlah layar sesuai manifest, ID unik, seluruh 17 kelompok dan F01–F64 terpetakan.
- Setiap PNG berhasil dibaca, ukuran memadai, hitam-putih/grayscale dan tidak kosong; periksa wrap/overlap secara programatis bila generator mendukung.
- Tinjau contoh visual setiap tipe layout (katalog, auth, dashboard, table/form, materi, penilaian, chat/AI, error/review) dan seluruh gambar secara ringkas bila tool memungkinkan. Jangan mengklaim screenshot/browser test aplikasi.
- DOCX merupakan arsip OOXML valid, mempunyai dokumen utama, style, relasi gambar dan seluruh gambar yang benar-benar tersemat. Jumlah caption/gambar/sumber harus cocok dengan manifest.
- Bila Word/LibreOffice renderer lokal tersedia, dapat dipakai untuk memeriksa pagination secara offline; bila tidak, jangan menjanjikan tampilan identik pada setiap versi Word. Batas render ini harus dilaporkan.
- Semua layar AI dan layar UI-only/source-only memiliki label yang sesuai; tidak ada actual data/secret, angka evaluasi, klaim delivery/pembayaran/kelulusan atau bukti runtime palsu.
- Tidak menjalankan test/build/migrasi/DB/provider aplikasi. Pemeriksaan generator/struktur DOCX/PNG bukan pengujian LMS.

## 9. Pelaksanaan dan checklist

Implementasi generator/artefak berskala ini didelegasikan ke coder `nine-router/pi` setelah desain disetujui. Koordinator tidak mengedit file yang sama ketika coder berjalan, lalu meninjau hasil dan melakukan verifikasi artefak. Bila coder/provider gagal, laporkan dan minta persetujuan sebelum mengambil alih implementasi besar.

- [x] Membaca gambar dan menangkap 17 kelompok.
- [x] Mengonfirmasi keluaran DOCX + PNG.
- [x] Menyusun proposal 71 layar dan coverage seluruh 64 entri fitur.
- [x] Review kelengkapan rancangan oleh subagen read-only `wireframe-builder-check`: hasil `nothing important left`; tidak ada file diubah atau pengujian dijalankan oleh reviewer. Ini review dokumen desain, bukan verifikasi artefak yang belum dibuat.
- [x] Persetujuan pengguna atas rancangan ini: 71 wireframe, 17 kelompok, DOCX + PNG.
- [ ] Menyusun rencana implementasi setelah persetujuan.
- [ ] Membuat generator, PNG dan DOCX dalam lingkup yang disetujui.
- [ ] Review dan verifikasi artefak, lalu laporan hasil dan batasannya.
