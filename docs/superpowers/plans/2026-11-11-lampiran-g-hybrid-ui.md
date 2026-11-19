# Lampiran G Hybrid UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengganti wireframe monokrom dengan tangkapan layar aplikasi berjalan (*real UI/UX screenshots*) untuk seluruh halaman yang sudah diimplementasikan di proyek LMS E17 Course, serta mempertahankan wireframe teks/kontrol untuk 13 usulan Asisten AI (G09–G17) dan modul mock.

**Architecture:** Pendekatan hibrid terpadu. Halaman eksisting diambil langsung dari server Next.js lokal (`npm run dev`) via headless Chrome host dan arsip screenshot historis di `gambar/`. Halaman usulan AI tetap menggunakan wireframe teks/kontrol. Metadata `manifest.json` diperbarui dengan `display_mode: 'screenshot' | 'wireframe'`. Generator OOXML `build_docx.py` menyematkan gambar visual baru ke dalam dokumen naskah `LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx` dan memperbarui takarir proposal.

**Tech Stack:** Next.js 16.3.3, React 19, Tailwind CSS 4, Google Chrome Headless (Windows Host CLI), Node.js `pngjs`, Python 3 standard library (`zipfile`, `xml.etree.ElementTree`).

**Spec:** `docs/superpowers/specs/2026-11-11-lampiran-g-hybrid-ui-design.md` (disetujui pengguna).

## Global Constraints

- Output utama hanya berada pada `docs/lampiran-g-wireframe/` dan penyelarasan takarir di `docs/Proposal_LMS_E17_revisi (2).docx`.
- Tepat 71 layar dalam 17 kelompok (G01–G17), mencakup 64 fitur inventaris (F01–F64).
- 13 layar usulan AI (G09–G17) WAJIB tetap berupa wireframe monokrom dengan banner literal `USULAN — BELUM DIIMPLEMENTASIKAN`.
- Seluruh 205 perubahan pengguna sebelumnya di repositori harus tetap terjaga utuh tanpa modifikasi atau reset git.
- Tidak ada instalasi dependensi npm baru; memanfaatkan pustaka yang sudah tersedia (`pngjs`, Python stdlib, Chrome host).

## Review Focus

1. **Kelengkapan 71 Layar**: Seluruh 71 file PNG di `docs/lampiran-g-wireframe/png/` harus valid, tidak boleh ada yang hilang atau korup.
2. **Keterbacaan & Aspek Rasio**: Gambar screenshot berukuran lebar 1400 px dengan rasio aspek desktop proporsional agar tidak terdistorsi saat disematkan ke Word A4 (margin 4-4-3-3 cm).
3. **Pemisahan Tegas Status**: Layar tangkapan layar asli menampilkan UI/UX Tailwind berwarna, sedangkan layar usulan AI (G09–G17) tetap wireframe monokrom berlabel usulan.
4. **Validitas Struktural DOCX**: Dokumen Word `LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx` lolos verifikasi `verify_docx.py --final` dengan tepat 71 gambar tersemat internal dan caption berurutan.
5. **Keselarasan Naskah Proposal**: Pengantar Lampiran G pada `Proposal_LMS_E17_revisi (2).docx` menerangkan pendekatan hibrid secara jujur dan akademis.

---

## File Structure dan Tanggung Jawab

- `scripts/capture_screenshots.cjs`: Skrip otomatisasi penangkapan layar rute lokal Next.js via Chrome headless host.
- `docs/lampiran-g-wireframe/manifest.json`: Manifest kanonikal 71 layar yang diperbarui dengan atribut `display_mode`.
- `docs/lampiran-g-wireframe/png/*.png`: Koleksi 71 file PNG hibrid (screenshot asli untuk eksisting, wireframe untuk AI/mock).
- `docs/lampiran-g-wireframe/review/`: Contact sheets pratinjau seluruh 71 layar yang diperbarui.
- `docs/lampiran-g-wireframe/render.cjs` & `verify.cjs`: Skrip generator & verifikator yang disesuaikan untuk mode hibrid.
- `docs/lampiran-g-wireframe/build_docx.py`: Pengemas dokumen OOXML DOCX Lampiran G.
- `docs/lampiran-g-wireframe/LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx`: Dokumen naskah akhir 71 antarmuka.
- `docs/Proposal_LMS_E17_revisi (2).docx`: Dokumen proposal utama yang diselaraskan pengantarnya.

---

### Task 1: Pengambilan Tangkapan Layar UI/UX Riil & Kurasi Gambar

**Files:**
- Create: `scripts/capture_screenshots.cjs`
- Modify: `docs/lampiran-g-wireframe/png/*.png`
- Input: Halaman Next.js lokal (`http://localhost:3000`) & Berkas historis `gambar/01_...` s.d. `gambar/08_...`

**Interfaces:**
- Consumes: URL rute publik/autentikasi dan berkas PNG di `gambar/`.
- Produces: Berkas PNG resolusi 1400x1000 atau rasio desktop proporsional di `docs/lampiran-g-wireframe/png/` untuk seluruh layar eksisting.

- [ ] **Step 1: Buat skrip `scripts/capture_screenshots.cjs`**
  Menjalankan pemanggilan Chrome headless host (`/mnt/c/Program Files/Google/Chrome/Application/chrome.exe`) dengan parameter `--headless --disable-gpu --window-size=1400,1000`.
- [ ] **Step 2: Jalankan dev server Next.js lokal di background**
  `nohup npx next dev --webpack -p 3000 > /tmp/next_dev.log 2>&1 &` dan tunggu hingga server siap merespons rute.
- [ ] **Step 3: Tangkap layar rute publik dan autentikasi**
  Ambil screenshot untuk Landing Page (`/id`), Katalog Program (`/id/programs`), Detail Program (`/id/program/web-development`), Checkout (`/id/checkout`), Login (`/login`), Register (`/pembeli/register`), Lupa Password (`/forgot-password`), Verifikasi (`/id/verifikasi`), dll.
- [ ] **Step 4: Integrasikan screenshot historis admin/dashboard**
  Gunakan 8 screenshot resolusi tinggi dari `gambar/` untuk `g01-04-login-akun.png`, `g01-05-profil-akun.png`, `g03-01-dashboard-admin.png`, `g03-05-program-template-lms.png`, `g03-15-audit-aktivitas.png`, `g04-01-daftar-batch.png`.
- [ ] **Step 5: Pertahankan wireframe monokrom untuk 13 layar AI & mock**
  Layar `g09-01` s.d. `g17-02` serta layar mock `g03-13`, `g04-03`, `g06-10` tetap mempertahankan wireframe monokrom berlabel `USULAN — BELUM DIIMPLEMENTASIKAN`.
- [ ] **Step 6: Hentikan server dev dan verifikasi seluruh 71 berkas PNG**
  Pastikan 71 file PNG di `docs/lampiran-g-wireframe/png/` memiliki ukuran valid (>10 KB) dan dapat didecode.

---

### Task 2: Pembaruan Manifest, Verifikator Hibrid & Contact Sheets

**Files:**
- Modify: `docs/lampiran-g-wireframe/manifest.json`
- Modify: `docs/lampiran-g-wireframe/verify.cjs`
- Modify: `docs/lampiran-g-wireframe/artifact.test.cjs`
- Modify: `docs/lampiran-g-wireframe/review/*`

**Interfaces:**
- Consumes: 71 file PNG hibrid dari Task 1.
- Produces: `manifest.json` dengan field `display_mode`, `verify.cjs` mode hibrid, 5 contact sheets review baru.

- [ ] **Step 1: Perbarui `manifest.json`**
  Tambahkan atribut `"display_mode": "screenshot"` untuk layar tangkapan layar riil dan `"display_mode": "wireframe"` untuk layar usulan AI/mock.
- [ ] **Step 2: Sesuaikan `verify.cjs` untuk mode hibrid**
  Validasi bahwa layar bertipe `"wireframe"` tetap 100% grayscale (R=G=B), sedangkan layar `"screenshot"` diizinkan memiliki komponen warna RGB asli aplikasi. Verifikasi keunikan 71 hash dan dimensi 1400 px.
- [ ] **Step 3: Perbarui pengujian `docs/lampiran-g-wireframe/artifact.test.cjs`**
  Pastikan seluruh 46+ pengujian lulus dengan kontrak hibrid baru.
- [ ] **Step 4: Regenerasi contact sheets review**
  Jalankan pembaruan thumbnail di `docs/lampiran-g-wireframe/review/contact-sheet-1.png` s.d. `5.png` dan `layout-report.json`.
- [ ] **Step 5: Verifikasi hasil pengujian**
  Jalankan `node --test docs/lampiran-g-wireframe/artifact.test.cjs` dan `node docs/lampiran-g-wireframe/verify.cjs`.

---

### Task 3: Pengemasan Ulang DOCX & Penyelarasan Naskah Proposal

**Files:**
- Modify: `docs/lampiran-g-wireframe/build_docx.py`
- Modify: `docs/lampiran-g-wireframe/LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx`
- Modify: `docs/Proposal_LMS_E17_revisi (2).docx`
- Test: `docs/lampiran-g-wireframe/verify_docx.py` & `test_docx.py`

**Interfaces:**
- Consumes: 71 PNG hibrid dan manifest terverifikasi.
- Produces: Dokumen Word Lampiran G (1.1 MB+) dan takarir proposal utama yang selaras.

- [ ] **Step 1: Perbarui pengantar legenda di `build_docx.py`**
  Perbarui teks legenda awal dokumen Lampiran G untuk menjelaskan pendekatan hibrid: tangkapan layar asli aplikasi untuk fitur eksisting, dan wireframe untuk usulan AI.
- [ ] **Step 2: Bangun ulang dokumen DOCX Lampiran G**
  Jalankan `python3 docs/lampiran-g-wireframe/build_docx.py docs/lampiran-g-wireframe/manifest.json docs/lampiran-g-wireframe/LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx`.
- [ ] **Step 3: Verifikasi struktural dokumen DOCX final**
  Jalankan `python3 docs/lampiran-g-wireframe/verify_docx.py docs/lampiran-g-wireframe/LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx --manifest docs/lampiran-g-wireframe/manifest.json --final`.
- [ ] **Step 4: Selaraskan takarir pembuka Lampiran G di proposal utama**
  Perbarui Paragraf 2899 pada `docs/Proposal_LMS_E17_revisi (2).docx` agar menerangkan pendekatan hibrid antarmuka secara konsisten.
- [ ] **Step 5: Jalankan pengujian menyeluruh & verifikasi final**
  Jalankan seluruh suite verifikasi (`node --test artifact.test.cjs`, `verify.cjs`, `python3 -m unittest -v test_docx.py`).
