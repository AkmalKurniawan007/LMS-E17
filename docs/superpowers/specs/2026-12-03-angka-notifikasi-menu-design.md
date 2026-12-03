# Angka notifikasi di menu samping (LMS)

Status: rancangan, menunggu persetujuan. Pendekatan **A** dipilih pengguna (3 Des): angka = "yang menunggu tindakan Anda".

## Tujuan
Seperti WhatsApp: menu samping menampilkan angka kecil sehingga admin, mentor, dan siswa tahu ada hal baru tanpa membuka setiap menu.

## Angka per peran
| Peran | Menu | Angka = |
|---|---|---|
| Siswa | Pesan & Diskusi | total pesan belum dibaca di semua ruang yang boleh dibaca (orang lain, setelah `last_read_at`) |
| Siswa | Tugas Harian | tugas reguler di batch Paket 3 yang belum dikumpulkan dan batas waktunya belum lewat (Paket 2 terkunci → tidak dihitung) |
| Siswa | Proyek Akhir | proyek akhir di batch Paket 3 yang belum dikumpulkan dan batas waktunya belum lewat |
| Mentor | Pesan & Diskusi | sama seperti siswa |
| Mentor | Penilaian Tugas | kiriman tugas di batch yang diajar dengan status menunggu dinilai |
| Mentor | Proyek Akhir | kiriman proyek akhir menunggu dinilai |
| Mentor | Validasi Portofolio | portofolio berstatus `pending` yang bisa ditinjau mentor |
| Admin | Order Pendaftaran | pesanan lunas yang masih menunggu penempatan kelas |
| Admin | Tiket Bantuan | tiket yang belum selesai |

- Penilaian Kuis tidak diberi angka: kuis dinilai otomatis, tidak ada yang menunggu mentor.
- Angka hilang sendiri setelah pekerjaannya selesai (dibaca/dikumpulkan/dinilai/ditempatkan/ditutup). Membuka menu saja tidak menghapusnya.

## Tampilan
Lencana kecil di ujung kanan menu; tidak tampil bila 0; lebih dari 99 → "99+". Ikuti warna/token sidebar yang ada; tetap terbaca di HP (sidebar mobile). Aksesibel: teks untuk pembaca layar, mis. "3 belum dibaca".

## Cara kerja
- Satu aksi server `getSidebarCounts()` mengembalikan angka sesuai peran pemanggil, memakai aturan akses yang sudah ada (klien sesi + RLS, atau fungsi server yang sudah memeriksa peran). Tidak ada perubahan database; tidak ada data pribadi yang dikirim, hanya angka.
- Sidebar memuat angka saat halaman dibuka/berpindah menu dan menyegarkan berkala (±30 detik). Gagal memuat → lencana tidak tampil (tidak menampilkan angka salah).
- Pakai ulang logika penghitungan yang sudah ada di halaman terkait bila memungkinkan, supaya angka sama dengan isi halaman.

## Tidak termasuk
Notifikasi email/push, suara, angka di judul tab browser, pengaturan per pengguna, menu Admin Pesan (Admin tidak punya menu Pesan).
