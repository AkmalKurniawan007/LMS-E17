# Lampiran G Wireframe — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menghasilkan DOCX dan 71 PNG wireframe teks/kontrol berbahasa Indonesia dalam 17 kelompok sesuai gambar pengguna, mencakup 64 fitur inventaris tanpa menyamakan usulan dengan implementasi.

**Architecture:** Manifest terkurasi menjadi sumber bersama untuk renderer SVG-in-memory → PNG dan penyusun DOCX OOXML. Renderer menggunakan `sharp` yang sudah tersedia; Python stdlib `zipfile`/`xml.etree.ElementTree` menyusun DOCX tanpa instalasi dependency. Semua file implementasi/artefak berada dalam direktori lampiran baru; source LMS tetap read-only.

**Tech Stack:** Node.js, installed `sharp` dan `pngjs`, `node:test`; Python 3 standard library (JSON, ZIP, XML, unittest); font lokal DejaVu Sans. DOCX menyatakan Times New Roman, dengan kemungkinan font substitution oleh viewer.

**Spec:** `docs/superpowers/specs/2026-11-10-lampiran-g-wireframe-design.md` (sudah disetujui pengguna).

## Global Constraints

- Output hanya `docs/lampiran-g-wireframe/`, plus pembaruan checklist plan/spec oleh koordinator. Jangan menimpa laporan/screenshot asli, source aplikasi, konfigurasi/provider, dependency root, atau ekspor database.
- 71 gambar, ID kelompok G01–G17 mengikuti daftar dalam spec; 58 existing-referenced dan 13 AI proposal pada G09–G17.
- Seluruh F01–F64 dari inventaris Bagian 2 `LAPORAN_PROYEK_LMS_UNTUK_PROPOSAL.md` terpetakan; simpan ID **dan nama fitur**. F IDs bukan FR requirement IDs.
- Grayscale, bukan screenshot. Target 1400×1000 px; viewport desktop, placeholder data, label utama sekitar 34 px; boleh menyesuaikan geometri bila diperlukan demi keterbacaan cetak.
- Semua AI berlabel literal `USULAN — BELUM DIIMPLEMENTASIKAN`. Existing mempunyai kondisi source yang jujur, termasuk mock/parsial/SOURCE-only/runtime belum diverifikasi.
- DOCX A4 portrait; margin kiri/atas 4 cm, kanan/bawah 3 cm; Times New Roman 12 pt, caption 11 pt; satu gambar utama per halaman, caption `Gambar G.1` sampai `Gambar G.71`.
- Tidak membaca .env/credential/data pengguna/log aktual; tidak ada nomor rekening, token, data pelanggan, angka evaluasi atau angka laporan keuangan riil pada output.
- Tidak ada aplikasi berjalan, screenshot aplikasi, test/build/SQL/migrasi/DB/network/provider/SMTP. Pemeriksaan generator/artefak diperbolehkan dan bukan pengujian LMS.
- Tidak install dependency, download font/aset, commit/push/reset/stash, atau worktree dari HEAD lama yang menghilangkan working-tree source.
- Lingkungan lokal yang diperiksa: `sharp` dan `pngjs` tersedia; PIL/python-docx/cairosvg/reportlab/lxml/resvg tidak tersedia. Tidak ditemukan LibreOffice/soffice/pdftoppm. Jangan menjanjikan pemeriksaan pagination dengan Word/LibreOffice jika renderer belum tersedia.

## Review Focus

1. Judul/label Indonesia panjang atau banyak kontrol: wrap terukur, layout tidak overflow/overlap; jangan membuang teks penting tanpa pemberitahuan.
2. Fitur bertumpuk/bervarian: tidak membuat 71 tabel generik; katalog, form, materi, penilaian, pembayaran, chat dan state AI harus menunjukkan struktur/kontrol yang sesuai.
3. State mock/canonical/AI: tidak memberi kesan berfungsi/aman/terkirim/paid/eligible hanya karena ada tombol/gambar.
4. Penggunaan dokumen offline: seluruh gambar tersemat melalui relationship internal, numbering tepat, ukuran cetak muat, tidak memerlukan network atau file PNG eksternal.
5. Pemetaan sumber dan coverage: F01–F64 dan 17 kelompok tepat; tidak menyamakan role/scope yang berbeda atau membuat UI untuk endpoint backend yang tidak mempunyai halaman.

---

## File Structure dan Antarmuka Bersama

Buat hanya di `docs/lampiran-g-wireframe/`:

- `manifest.json`: schema_version, metadata, 17 groups, 64 inventory_features, 71 screens.
- `render.cjs`: validasi manifest, layout teks/kontrol, SVG-in-memory, rasterisasi sharp, laporan geometri dan kontak sheet untuk review.
- `build_docx.py`: penyusunan OOXML dengan gambar dan metadata/source/caption.
- `verify.cjs`: pemeriksaan manifest/PNG/geometri; boleh merangkap pemeriksaan gambar awal dalam test file jika lebih sederhana, tetapi CLI final tetap jelas.
- `verify_docx.py`: pemeriksaan ZIP/XML/relationships/caption/image/status/page settings.
- `artifact.test.cjs`, `test_docx.py`: regresi sintetis khusus generator/artefak, bukan LMS.
- `png/<screen-id>-<slug>.png`: 71 PNG utama.
- `review/`: contact sheets dan `layout-report.json` untuk pemeriksaan lokal; bukan screenshot LMS.
- `LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx` dan `README.md`.

Manifest screen minimal:

```text
{id, group_id, title, actor, design_kind, source_status, figure_number,
 feature_ids, feature_names, sources:[{path,start_line,end_line}],
 description, controls, layout, content, notes, filename}
```

`design_kind`: `existing_reference` atau `ai_proposal`. `source_status` memakai label dari spec. Untuk AI, `sources` boleh merujuk spec/gambar yang ditranskripsikan dalam spec dan dokumen proposal; jangan membuat citation ke executable AI yang tidak ada. Untuk existing, sumber laporan harus dilengkapi source relevan secara read-only. Tidak wajib satu route per gambar.

Renderer exports: `validateManifest(manifest, repoRoot)`, `wrapText(text, maxWidth, fontSize)`, `buildScreenSvg(screen, options)` → `{svg, diagnostics}`, `renderAll(manifestPath, outputDir)` → Promise summary. `diagnostics` memuat text/control bounds dan pelanggaran yang ditemukan, bukan klaim visual sempurna dari estimasi metrik font. CLI `node render.cjs` membangun output yang deterministik dari manifest.

DOCX builder: `build_docx(manifest_path, output_path)` membaca manifest/PNG dan menyematkan seluruh gambar. CLI `python3 build_docx.py` dari direktori artefak. Verifier CLI `python3 verify_docx.py` membaca dokumen yang benar-benar dibangun, tidak sekadar fixture.

## Task 1: Manifest terkurasi dan coverage

**Files:** Create `manifest.json`, `artifact.test.cjs`, kerangka validasi dalam `render.cjs`.

**Consumes:** spec 71 layar/17 kelompok dan inventaris 64 fitur beserta source.  
**Produces:** Manifest sesuai antarmuka bersama; `validateManifest(manifest, repoRoot)` menolak invalid input.

- [ ] Tulis test RED untuk tepat 71 unique IDs, group counts sesuai spec, figure numbers 1–71, coverage F01–F64 dan nama fitur, path source/line valid, grayscale-only metadata dan larangan data nyata.
- [ ] Tambah negative tests: duplicate ID, missing group/feature, unknown feature, caption duplicate, source path hilang/baris di luar file, layar G09–G17 tanpa label usulan, serta UI-only tanpa catatan kondisi.
- [ ] Jalankan `node --test artifact.test.cjs` dan catat RED yang benar-benar didapat.
- [ ] Isi konten tiap layar secara terkurasi: kontrol dan layout bervariasi berdasarkan source, bukan hanya ganti judul template. Status dan catatan varian mengikuti spec.
- [ ] Implementasikan validasi dan jalankan test lagi sampai GREEN. Bila salah satu spec/citation memerlukan penyesuaian minor, catat; jangan mengarang fitur atau perubahan persetujuan.

## Task 2: Renderer PNG, geometri, dan review sheets

**Files:** Extend `render.cjs`, `artifact.test.cjs`; create `verify.cjs`, `png/`, `review/`.

**Consumes:** Manifest valid Task 1.  
**Produces:** 71 PNG unik yang sesuai layar, contact sheets dan layout diagnostics; API renderer sesuai antarmuka bersama.

- [ ] Tulis test RED untuk wrap label Indonesia panjang, multiline, unbroken token, area sempit dan kontrol tinggi; judul/label tidak overflow canvas dan label AI harus tampak.
- [ ] Implementasikan primitive/layouter untuk header/sidebar, field/button/tab/card/table, placeholder video/chart, quiz/grade, composer/chat/source panel dan error/review state. Sesuaikan geometri/ukuran teks, jangan menumpuk kontrol.
- [ ] Render via `sharp(Buffer.from(svg)).png()` memakai font lokal. Pertahankan grayscale dan placeholder; SVG tidak memuat remote image/font/link-fetch.
- [ ] Jalankan `node --test artifact.test.cjs`, `node render.cjs`, `node verify.cjs`. Verifier memeriksa PNG decodable, dimensi, grayscale pixel, nonblank, hash berbeda dan no declared geometry violations. Semua harus benar-benar diperiksa dari output.
- [ ] Buat contact sheets terurut dan contoh gambar penuh untuk tiap tipe layout. Koordinator meninjau gambar dengan read tool; structural check tidak boleh diklaim membuktikan layout sempurna.

## Task 3: DOCX, dokumentasi dan verifikasi akhir

**Penyesuaian urutan eksekusi oleh koordinator:** pengembangan builder/verifier Python boleh dimulai terpisah dengan fixture sintetis dan kontrak metadata yang sudah tetap (ID/nomor/nama berkas/aktor/status/source), tanpa membaca manifest yang sedang diedit coder lain. Ini tidak menyelesaikan Task 3: pembuatan dan verifikasi DOCX **final** tetap menunggu manifest dan 71 PNG diterima pada Task 1–2. Kepemilikan file Python terpisah dari JSON/CJS/PNG sehingga tidak ada edit bersamaan pada file yang sama.

**Files:** Create `build_docx.py`, `verify_docx.py`, `test_docx.py`, final DOCX, `README.md`.

**Consumes:** Manifest dan 71 PNG hasil Task 2.  
**Produces:** DOCX mandiri dengan 17 kelompok, 71 gambar/caption/status dan daftar keterlacakan; dokumentasi regenerasi dan keterbatasan render.

- [ ] Tulis test RED menggunakan fixture PNG/manifest sintetis: ZIP CRC, XML well-formed, image relationships internal unik, semua drawing mempunyai target yang ada, caption/status cocok, section ukuran/margin benar, tidak ada external relationship.
- [ ] Implementasikan OOXML standard-library builder: intro/legenda/daftar kelompok dan gambar; page break eksplisit sebelum tiap layar; heading, gambar (lebar muat 14 cm), caption 11 pt, actor/status/penjelasan/catatan/source ringkas. Jangan memasukkan identitas/nilai pribadi.
- [ ] Set page A4 sekitar 11906×16838 twips; margin top/left sekitar 2268 dan bottom/right sekitar 1701 twips; font Times New Roman; jangan melebihi lebar isi.
- [ ] Jalankan `python3 -m unittest -v test_docx.py`, `python3 build_docx.py`, `python3 verify_docx.py`. Verifikasi dokumen final berisi tepat 71 gambar utama tersemat dan 71 caption berurutan, seluruh label AI dan sumber yang diperlukan.
- [ ] Tulis README berisi daftar output, regeneration/check commands, placeholder/status, PNG vs screenshot distinction, dan batas: belum dirender dengan Word/LibreOffice serta bukan hasil uji LMS.
- [ ] Jalankan seluruh pemeriksaan artefak lagi, review changes hanya pada direktori izin dan laporkan files, commands, RED/GREEN yang nyata, hasil, ukuran/hashes, serta keterbatasan. Tidak membuat commit.

## Koordinasi dan penyelesaian

- [x] Persetujuan desain diterima; metode delegasi mengikuti AGENTS.md, bukan membuka pilihan provider/metode baru.
- [x] Kemampuan lokal diperiksa read-only dan arsitektur offline ditentukan.
- [x] Self-review: semua kebutuhan spec dipetakan ke Task 1–3; API dan lokasi konsisten; lima Review Focus masuk validation/visual/OOXML checks.
- [ ] Coder mengerjakan scope ini; tidak spawn agen tambahan.
- [ ] Koordinator meninjau diff/source generator, manifest dan gambar representatif/contact sheets.
- [ ] Koordinator menjalankan verifikasi artefak dan memeriksa DOCX actual ZIP/XML/PNG, tanpa test aplikasi.
- [ ] Bila perlu reviewer independen, tugasnya read-only dan tidak mengubah artefak; hasil tidak boleh diasumsikan.
- [ ] Laporkan link DOCX/direktori PNG, jumlah aktual, atribusi coder/koreksi OpenAI, hasil pemeriksaan dan batas render dokumen.
