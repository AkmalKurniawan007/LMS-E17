# Form pendaftaran Bootcamp dinamis + pendaftaran peserta dari jawaban

Status: **disetujui pengguna 8 Des 2026** (v2). Menggantikan draf v1 (impor Excel + unggah setelah login). Impor Siswa Excel yang ada tidak diubah.

Aktivasi tier Bootcamp = tombol **Daftarkan** di jawaban form: 8 data pengguna menjadi pertanyaan inti/bawaan; pendaftaran kelas dibuat dengan tier `bootcamp` di batch yang dipilih Admin.

## Keputusan pengguna

- Data peserta Bootcamp: Nama Lengkap, Email, WhatsApp, Domisili, Status Saat Ini (Pelajar / Mahasiswa / Fresh Graduate / Karyawan / Umum), Asal Instansi/Universitas, Pas Foto, Ijazah Terakhir.
- Dikumpulkan lewat **form pendaftaran publik** (tanpa login), mirip Google Form, yang **isi, bagian, dan tampilannya bisa diubah Admin**.
- Admin meninjau jawaban lalu **mendaftarkan pendaftar langsung dari daftar jawaban** (pilih batch → Daftarkan). Pas Foto & Ijazah ikut tersimpan; peserta tidak unggah ulang.
- Peserta Bootcamp lama (54 aktif) dan paket lain tidak terpengaruh.

## Rancangan (pilihan koordinator, bisa dikoreksi)

### 1. Pembuat form (Admin → menu baru "Form Pendaftaran")
- Admin bisa membuat beberapa form (mis. per angkatan). Tiap form: judul, deskripsi, gambar header, warna tema, status **Buka/Tutup**, dan tautan publik `/daftar/<slug>`.
- Form terdiri dari **bagian** (section, seperti halaman Google Form) yang bisa ditambah/dihapus/diurutkan.
- Jenis pertanyaan: jawaban singkat, paragraf, pilihan ganda, dropdown, kotak centang, tanggal, nomor WhatsApp, email, **unggah file**. Tiap pertanyaan: label, keterangan, wajib/tidak, urutan.
- **Pertanyaan inti terkunci**: Nama Lengkap dan Email selalu ada dan wajib (dibutuhkan untuk membuat akun). WhatsApp, Domisili, Status, Instansi, Pas Foto, Ijazah disediakan sebagai pertanyaan bawaan yang terhubung ke profil peserta; bisa diubah label/urutannya, dan Admin bisa menambah pertanyaan bebas lainnya.
- Form yang sudah menerima jawaban: pertanyaan lama tidak dihapus permanen (disembunyikan) supaya jawaban lama tetap terbaca.

### 2. Form publik
- Tampilan modern dan responsif mengikuti tema form (header, warna, kartu per pertanyaan, progres per bagian), memakai gaya/komponen aplikasi yang ada.
- Validasi di browser dan **diulang di server**. Batas file: gambar JPG/PNG maks 2 MB, dokumen PDF/JPG/PNG maks 5 MB, dicek jenisnya di server. File masuk **penyimpanan privat**.
- Perlindungan spam: batas jumlah kiriman per email/per IP dalam waktu tertentu dan satu jawaban aktif per email per form. Halaman terima kasih setelah kirim.

### 3. Jawaban (Admin)
- Daftar jawaban per form: cari, filter status (Baru / Diterima / Ditolak / Didaftarkan), lihat detail termasuk tombol lihat Pas Foto/Ijazah (tautan sementara), ekspor Excel (teks saja).
- Admin centang pendaftar → pilih **batch** → **Daftarkan**: akun dibuat bila belum ada (atau memakai akun lama dengan email sama), profil diisi dari jawaban tanpa menimpa data lama dengan nilai kosong, pendaftaran kelas dibuat dengan tier **bootcamp**, dokumen ditautkan ke akun. Hasil per pendaftar (berhasil/gagal + alasan), dicatat di audit.
- Akun baru **tidak** memakai sandi bawaan: peserta menerima email untuk membuat sandi (alur reset/aktivasi yang sudah ada).

### 4. Hak akses
- Hanya Admin yang membuat form, melihat jawaban, dan membuka file. Mentor dan publik tidak bisa membaca jawaban/file. Pengunjung hanya bisa mengirim ke form yang **Buka**.

## Tahapan (masing-masing diuji & bisa dipakai sendiri)

1. **Tahap 1:** pembuat form + form publik + daftar jawaban (lihat, filter, ekspor, lihat file).
2. **Tahap 2:** Daftarkan dari jawaban (akun, profil, kelas bootcamp, dokumen, email buat sandi).
3. **Tahap 3:** profil peserta & detail batch menampilkan data/dokumen untuk Admin.

## Di luar lingkup

Logika lompat bagian bersyarat, pembayaran di form, verifikasi dokumen otomatis, notifikasi WhatsApp, perubahan checkout, data peserta lama.

## Keamanan dan pemasangan

Tabel/bucket/RLS baru dibuat sebagai draf, diuji di PostgreSQL terisolasi, direview independen, lalu dipasang ke Produksi **hanya setelah izin terpisah**. Aplikasi diuji dengan tes Node; tidak ada push/deploy tanpa izin.
