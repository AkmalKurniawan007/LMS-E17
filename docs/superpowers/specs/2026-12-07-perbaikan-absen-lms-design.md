# Perbaikan absen siswa dan ringkasan kehadiran Admin

## Tujuan dan akar masalah

- Siswa hanya dapat absen mandiri ketika sesi berstatus `ongoing`. Halaman kelas sudah memakai aturan ini, tetapi kebijakan database `lms_scope_self_checkin` pada `attendances` belum memeriksa status sesi. Aturan lain yang sudah ada tetap berlaku: siswa harus pemilik catatan, aktif di batch sesi, tidak boleh mencatat atas nama orang lain, dan hanya melalui jenis presensi yang diizinkan. Jalur pencatatan mentor/Admin tidak berubah.
- Kartu rata-rata kehadiran di `/admin/reports` tetap merangkum semua batch. Saat kolom persentase kosong, perhitungannya mengikuti rekap detail: sesi yang sudah berlangsung menjadi pembagi; catatan hadir menjadi pembilang. Nilai tersimpan yang valid (0–100) tetap diprioritaskan. Nilai tidak valid diperlakukan seperti nilai kosong pada ringkasan dan rekap detail, tanpa mengubah data lama. Pendaftaran tanpa sesi berlangsung dan tanpa nilai tersimpan tidak dianggap 0%. Tampilkan pesan netral ketika data belum ada, dan status tidak tersedia jika pembacaan gagal.

## Pendekatan

Pilih pemeriksaan status pada kebijakan database yang sekarang, dan satu fungsi baca khusus Admin yang mengembalikan rata-rata untuk kartu laporan. Tambahkan syarat pada izin siswa tanpa memperluas akses. Fungsi ringkasan memakai izin pemanggil, memeriksa peran Admin, tidak mengubah data, dan tidak mengembalikan identitas siswa. Hitung di database agar hasil mencakup semua batch dan tidak terpotong batas jumlah baris per permintaan. Pertahankan definisi sesi berlangsung dan hasil per pendaftaran yang sama dengan `src/lib/attendance-recap.ts`, lalu uji kesesuaiannya. Jika fungsi belum terpasang, kartu tidak boleh menampilkan angka 0% buatan.

Alternatif perbaikan di tampilan saja tidak menegakkan aturan absen di database. Alternatif memasang ulang migrasi absen/nilai atau mengisi ulang semua persentase membawa perubahan data dan fitur lain yang tidak diminta.

## Batas perubahan dan pengujian

- Tidak mengubah catatan presensi lama, aturan memulai sesi, nilai, kelulusan, sertifikat, pembayaran, atau jadwal. Tidak mencoba ulang migrasi lama.
- Draf SQL dibuat di `supabase/drafts/`, dengan pemeriksaan kondisi awal dan rollback yang hanya mengembalikan definisi izin/fungsi. Uji PostgreSQL terisolasi mencakup pembatasan siswa pada sesi berjalan, peserta lain, sesi tidak berjalan, serta hak mentor/Admin yang tetap sama. Periksa juga hak pemanggilan fungsi ringkasan dan kasus tampil 0%, belum ada data, ada presensi dengan persentase tersimpan kosong, serta kesalahan pembacaan. Uji menggunakan data buatan setelah perbaikan, bukan dengan mengirim absen ke database asli.
- Review independen sebelum pemasangan. Database Produksi baru boleh diubah setelah persetujuan pengguna terpisah dan kondisi database diperiksa ulang secara baca-saja. Tidak ada penerapan sebagai bagian dari persetujuan rancangan ini.
