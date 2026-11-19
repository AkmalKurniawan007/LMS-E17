# Lampiran G — Desain Antarmuka Pengguna LMS E17 Course (Pendekatan Hibrid)

Paket dokumentasi artefak antarmuka pengguna untuk Lampiran G Tugas Akhir / Laporan Proyek E17 Course, disajikan menggunakan **pendekatan hibrid (*hybrid live screenshots + wireframe*)**:
- **Tangkapan Layar UI/UX Riil Berwarna**: Menampilkan visual asli antarmuka aplikasi berjalan untuk halaman dan modul yang telah selesai diimplementasikan pada proyek LMS E17 Course.
- **Rancangan Wireframe Teks & Kontrol**: Mempertahankan kerangka tata letak terstruktur untuk 13 layar usulan penelitian Tugas Akhir (Asisten AI) serta modul mock.

---

## Ringkasan Artefak yang Dihasilkan

1. **Dokumen Utama DOCX:**
   - Berkas: `LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx` (1.1 MB+)
   - Ukuran & Format: A4 portrait, margin akademik (kiri/atas 4 cm, kanan/bawah 3 cm), font Times New Roman 12 pt (caption 11 pt).
   - Susunan Naskah:
     - Judul resmi dan pengantar legenda perancangan (pendekatan hibrid dan placeholder).
     - Daftar 17 Kelompok Antarmuka Pengguna.
     - Daftar Gambar Gambar G.1 s.d. Gambar G.71.
     - Matriks Ketertelusuran Fitur (F01 s.d. F64 terhadap nomor Gambar).
     - 71 Halaman Antarmuka individual (satu layar per halaman, gambar tersemat internal ke OOXML, caption urut, rincian tipe visual, aktor, jenis rancangan, status keterhubungan source, dan deskripsi kontrol).
     - 13 Layar Usulan AI (G09 s.d. G17) memuat banner tegas `USULAN — BELUM DIIMPLEMENTASIKAN`.
     - Lampiran daftar rujukan berkas kode sumber dan nomor baris repositori.

2. **Koleksi Berkas Gambar (71 Layar):**
   - Direktori: `png/`
   - Penamaan: `g01-01-katalog-program.png` s.d. `g17-02-tinjau-pengumuman-kirim.png`.
   - Resolusi: Lebar desktop 1400 px (atau 1920 px terukur dari aplikasi).
   - Keunikan: 71 berkas dengan hash SHA-256 yang berbeda (100% unik).

3. **Contact Sheets untuk Review Cepat:**
   - Direktori: `review/`
   - Berkas: `contact-sheet-1.png` s.d. `contact-sheet-5.png` (dilengkapi badge `[UI ASLI]` vs `[WIREFRAME]`) dan `layout-report.json`.

4. **Manifest & Skrip Generator/Verifikator:**
   - `manifest.json`: Manifest kanonikal 71 layar dengan atribut `display_mode: 'screenshot' | 'wireframe'`.
   - `render.cjs` & `canvas_utils.cjs`: Generator wireframe mandiri berbasis `pngjs`.
   - `verify.cjs`: Verifikator integritas 71 berkas gambar.
   - `build_docx.py`: Generator DOCX OOXML standar Python stdlib.
   - `verify_docx.py`: Verifikator struktur ZIP/OOXML DOCX final.
   - `artifact.test.cjs` & `test_docx.py`: Rangkaian pengujian unit otomatis.

---

## Cara Menjalankan Uji dan Regenerasi Artefak

Seluruh perintah dijalankan dari root repositori atau direktori lampiran tanpa memerlukan instalasi package baru:

```bash
# 1. Jalankan pengujian unit skema manifest & renderer (46 tes)
node --test docs/lampiran-g-wireframe/artifact.test.cjs

# 2. Verifikasi integritas seluruh berkas PNG
node docs/lampiran-g-wireframe/verify.cjs

# 3. Bangun ulang dokumen DOCX final
python3 docs/lampiran-g-wireframe/build_docx.py docs/lampiran-g-wireframe/manifest.json docs/lampiran-g-wireframe/LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx

# 4. Verifikasi integritas struktural berkas DOCX final
python3 docs/lampiran-g-wireframe/verify_docx.py docs/lampiran-g-wireframe/LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx --manifest docs/lampiran-g-wireframe/manifest.json --final

# 5. Jalankan pengujian unit OOXML builder (17 tes)
cd docs/lampiran-g-wireframe && python3 -m unittest -v test_docx.py
```

---

## Batasan & Pernyataan Integritas

1. **Pendekatan Hibrid:**
   - Halaman eksisting menampilkan tangkapan layar antarmuka aplikasi berjalan (UI/UX nyata) untuk memberikan gambaran konkret kemajuan implementasi LMS.
   - Modul rencana (Asisten AI) dan tampilan mock disajikan dalam bentuk wireframe teks dan kontrol.
2. **Kejujuran Data & Status:**
   - Seluruh data angka, nama pengguna, dan nomor rekening menggunakan placeholder (`[...]`).
   - 13 Layar Usulan AI diberi label literal `USULAN — BELUM DIIMPLEMENTASIKAN` dan rujukan proposal, bukan backend kecerdasan buatan aktif.
3. **Isolasi Repositori:**
   - Tidak ada kode aplikasi, konfigurasi build, skema database, atau 205 perubahan pengguna di luar direktori `docs/lampiran-g-wireframe/` yang diubah.
