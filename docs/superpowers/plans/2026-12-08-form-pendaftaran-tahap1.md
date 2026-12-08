# Form Pendaftaran Bootcamp — Tahap 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Admin membuat form pendaftaran dinamis; publik mengisi tanpa login (termasuk unggah file privat); Admin melihat, memfilter, mengekspor jawaban dan membuka file.

**Architecture:** Definisi form (form → bagian → pertanyaan) dan jawaban di tabel Postgres baru, hanya Admin yang membaca lewat RLS. Server Action publik hanya mengembalikan definisi aktif yang aman dan menyimpan kiriman melalui RPC internal yang memeriksa versi form serta status Buka dalam transaksi yang sama. Browser mengunggah langsung ke bucket privat dengan izin unggah terbatas, tanpa mengirim file besar melalui Server Action. File terikat pada draf kiriman yang mengunggahnya dan diverifikasi lagi sebelum disimpan sebagai jawaban.

**Tech Stack:** Next.js 16 App Router (baca `node_modules/next/dist/docs/01-app/02-guides/server-actions.md` dan `data-security.md` sebelum menulis kode), Supabase (Postgres + Storage), Tailwind, Node test runner, PostgreSQL 17 (Podman, tanpa jaringan).

**Spec:** `docs/superpowers/specs/2026-12-08-data-peserta-bootcamp-design.md` (Tahap 1 saja).

## Global Constraints

- Bahasa UI Indonesia. Ikuti komponen/gaya yang ada (`src/components/ui/*`, token warna e17); form publik memakai skill `ui-ux-pro-max` (aksesibel: label terlihat, error dekat field, fokus keyboard, kontras ≥4.5:1, ramah HP).
- Kunci sistem pertanyaan (`system_key`): `full_name`, `email` (keduanya wajib & tidak bisa dihapus/diubah jenisnya), `phone`, `domicile`, `current_status` (pilihan: Pelajar, Mahasiswa, Fresh Graduate, Karyawan, Umum), `institution`, `pas_foto` (file gambar JPG/PNG ≤ 2 MB), `ijazah` (file PDF/JPG/PNG ≤ 5 MB). Form baru otomatis berisi 8 pertanyaan ini.
- Jenis pertanyaan: `short_text`, `paragraph`, `multiple_choice`, `dropdown`, `checkboxes`, `date`, `phone`, `email`, `file`.
- Pertanyaan/bagian yang sudah punya jawaban tidak dihapus permanen (diarsipkan). Simpan snapshot label, jenis, dan versi form pada jawaban agar perubahan berikutnya tidak menulis ulang riwayat.
- Form publik tidak membuat akun, memberi tier atau mengirim email aktivasi pada Tahap 1. Email yang dimasukkan belum menjadi bukti bahwa pengisi menguasai email tersebut; Tahap 2 harus menangani verifikasi identitas sebelum menautkan dokumen ke akun yang sudah ada.
- Tanpa akses database bersama, `.env*`, rahasia, commit, push, deploy, `next dev` di checkout repo, atau install dependensi. Simpan salinan file sebelum edit (sha256) dan pertahankan CRLF/LF. Bukti di `.superpowers/sdd/2026-12-08-form-pendaftaran/`.
- Tidak mengubah Impor Siswa, checkout, enrollments, atau Tahap 2 (Daftarkan) — hanya kolom status jawaban disiapkan.

## Review Focus

1. Pengunjung anonim tidak bisa membaca jawaban/file/definisi form tertutup, mengirim setelah form ditutup, atau menautkan file dari kiriman lain. Uji dengan dua draf, file lintas form, izin kedaluwarsa, dan permintaan paralel.
2. Server menolak jawaban wajib yang kosong, opsi di luar daftar, email tidak valid, dan file yang tidak sesuai ukuran atau isi, termasuk file dengan ekstensi/MIME palsu.
3. Simpan hanya satu jawaban per email per form (trim dan lowercase); pakai tanggapan publik yang tidak mengungkap apakah email sudah pernah mengisi. Uji batas unggah dan kirim berlaku lintas proses, bukan hanya di satu instance.
4. Editor dan pengirim yang sedang membuka versi lama tidak bisa menimpa versi baru; perbaikan label/arsip tidak mengubah snapshot jawaban lama. Uji penyimpanan definisi dan kiriman+lampiran semuanya sukses atau semuanya gagal.
5. Ekspor Excel tidak menyertakan file/URL privat dan menetralkan awalan rumus (`=`, `+`, `-`, `@`, termasuk setelah spasi/tab). Foto header publik hanya bisa berasal dari aset header form yang aman, bukan dari bucket dokumen peserta.

---

### Task 1: Skema database (draf + uji terisolasi)

**Files:** Create `supabase/drafts/registration-forms/{00_preflight.sql,01_apply.sql,02_rollback.sql,local-fixture.sql,local-cases.sql,run-isolated.sh,README.md}`.

**Produces:** tabel `registration_forms(id, slug unique, title, description, header_image_path, theme_color, is_open, created_by, created_at, updated_at)`, `registration_form_sections(id, form_id, position, title, description, archived_at)`, `registration_form_questions(id, form_id, section_id, position, type, label, help_text, required, options jsonb, system_key, archived_at)` dengan unique `(form_id, system_key)`, `registration_responses(id, form_id, email_normalized, answers jsonb, status in ('baru','diterima','ditolak','didaftarkan'), submitted_at, reviewed_by, reviewed_at)` dengan unique `(form_id, email_normalized)`, `registration_response_files(id, response_id, question_id, storage_path unique, mime_type, size_bytes)`. Bucket privat `registration-files`; aset header memakai penyimpanan gambar yang dipisahkan dari dokumen. Tambahkan `definition_version` pada form dan `definition_snapshot` pada jawaban; dokumen tidak boleh tertaut ke pertanyaan form lain (FK/validasi RPC). Draf pengiriman dan izin unggah mencatat token opak yang hanya diketahui klien yang memilikinya (simpan hash), ID form, ID pertanyaan, path yang dibuat server, kedaluwarsa, dan status terpakai. Sediakan penghitung kuota atomik dengan kedaluwarsa, serta batas jumlah lampiran dan byte per kiriman. RLS aktif di seluruh tabel; hanya Admin boleh membaca jawaban dan hanya jalur server yang terotorisasi boleh menulis. RPC transaksi `save_registration_form_v1` dan `submit_registration_v1` menerima versi yang diharapkan; tidak memberikan akses ke role API umum. Bucket dokumen tidak mempunyai policy baca/tulis langsung untuk anon/authenticated, termasuk jika ada policy bucket umum yang sudah aktif.

- [ ] Tes merah di PostgreSQL 17 Podman `--network none --pull never` (fixture sintetis meniru `auth.uid()`, `app_is_admin()`, role API): objek belum ada → gagal.
- [ ] Implementasi apply/preflight/rollback; tes hijau: Admin hanya membaca data yang diizinkan; mutasi atomik lewat RPC internal; siswa/mentor/anon SELECT/INSERT/UPDATE/DELETE ditolak; email unik per form; system_key unik; status terbatas; kuota dan pemakaian izin aman saat paralel; rollback dan apply ulang. Rollback tidak boleh menghapus kiriman/dokumen yang telah dikumpulkan tanpa keputusan terpisah.
- [ ] Laporan `task-1-report.md` + `task-1-scoped.diff`.

### Task 2: Modul validasi murni

**Files:** Create `src/lib/registration-form.ts`, `tests/registration-form.test.cjs`.

**Produces:** tipe `RegistrationForm`, `FormSection`, `FormQuestion`, `QuestionType`, `SystemKey`; `DEFAULT_SYSTEM_QUESTIONS`; `validateFormDefinition(def): { ok: true } | { ok: false; errors: string[] }` (kunci sistem lengkap & jenisnya benar, opsi wajib untuk pilihan, slug `^[a-z0-9-]{3,60}$`, warna hex); `validateSubmission(def, answers, files): { ok: true; normalized } | { ok: false; fieldErrors: Record<questionId,string> }` (abaikan pertanyaan arsip, normalisasi email lowercase/trim, WA `^(\+62|62|0)8[0-9]{7,12}$`, panjang teks ≤ 1000/5000, pilihan harus di opsi, file sesuai jenis/ukuran); `sanitizeSpreadsheetCell(v)`.

- [ ] Tes merah untuk setiap aturan di atas + Review Focus 2, 3 (normalisasi), 5 → gagal.
- [ ] Implementasi minimal → hijau. `env -i PATH=/usr/bin:/bin HOME=$HOME node --test tests/registration-form.test.cjs`.

### Task 3: Builder Admin

**Files:** Create `src/app/(lms)/(dashboard)/admin/forms/{page.tsx,actions.ts,[formId]/page.tsx,[formId]/builder.tsx}`; Modify `src/components/layout/sidebar.tsx` (item LMS Admin "Form Pendaftaran" → `/admin/forms`); Test `tests/registration-form-admin.test.cjs`.

**Consumes:** Task 1 RPC atomik serta Task 2 tipe & validator. **Produces:** Server Actions `listForms`, `createForm(title)` (isi 8 pertanyaan sistem + 1 bagian), `saveForm(def)` (validasi dan cek versi; satu transaksi; arsip bila sudah ada jawaban), `setFormOpen(id, open, expectedVersion)`, `uploadHeaderImage` (gambar JPG/PNG ≤ 2 MB, izin Admin, daftar aset header terpisah; dokumen peserta tidak bisa dijadikan header). Semua memanggil `verifyAdminSensitiveRead()` dan gagal tertutup.

- [ ] Tes merah: non-admin ditolak tanpa query; create mengisi pertanyaan sistem; save menolak definisi tidak valid; pertanyaan berjawaban diarsipkan.
- [ ] UI builder: daftar form (judul, status, jumlah jawaban, salin tautan), editor (judul, deskripsi, header, warna tema, bagian & pertanyaan: tambah/hapus/ubah urutan naik-turun, jenis, wajib, opsi), pratinjau tampilan. Tanpa drag-and-drop library baru.
- [ ] Tes hijau.

### Task 4: Form publik + kirim

**Files:** Create `src/app/[locale]/(marketing)/daftar/[slug]/{page.tsx,registration-form-client.tsx,actions.ts}`; Test `tests/registration-form-public.test.cjs`.

**Consumes:** Task 1 RPC dan Task 2 validator. **Produces:** halaman publik (form Tutup → hanya pesan "Pendaftaran ditutup"; slug tak dikenal → 404), `startSubmission(slug, version)` → token draf opak; `prepareUpload(slug, draftToken, questionId, mime, size)` → izin untuk path unik yang ditentukan server, tanpa overwrite; `submitRegistration(slug, draftToken, answers, uploadIds)` → validasi ulang dan periksa objek yang diterbitkan untuk draf & pertanyaan tersebut (ukuran aktual dan signature isi; jangan percaya ekstensi/MIME klien). Server tidak menerima path file dari klien. Terapkan kuota atomik per sumber permintaan/identitas yang divalidasi; IP berasal dari proxy tepercaya, bukan header bebas klien. Simpan kiriman dan lampiran secara atomik, pakai ulang izin ditolak. Tampilkan terima kasih tanpa membocorkan email ganda. Siapkan pembersihan unggahan draf kedaluwarsa yang tidak tertaut; jangan hapus jawaban atau file yang sudah dikirim.

- [ ] Tes merah: form tutup/versi lama ditolak; field wajib kosong; izin unggah ditebak/dipindah/dipakai ulang atau sudah kedaluwarsa ditolak; file palsu/terlalu besar ditolak; duplikasi email, spam, upload lintas draf, dan pembersihan hanya untuk file tak tertaut; kiriman sah tersimpan.
- [ ] UI publik: header gambar + warna tema, kartu per pertanyaan, navigasi per bagian dengan indikator progres, unggah dengan pratinjau & status, error per field, responsif.
- [ ] Tes hijau.

### Task 5: Daftar jawaban Admin

**Files:** Create `src/app/(lms)/(dashboard)/admin/forms/[formId]/responses/{page.tsx,actions.ts}`; Test `tests/registration-form-responses.test.cjs`.

**Produces:** `listResponses(formId, {status, q})`, `getResponse(id)` (label pertanyaan termasuk arsip), `getResponseFileUrl(fileId)` (signed URL 60 detik untuk unduh sebagai lampiran, Admin saja), `setResponseStatus(ids, 'diterima'|'ditolak'|'baru')`, ekspor Excel memakai `xlsx` yang sudah ada + `sanitizeSpreadsheetCell`, tanpa URL file.

- [ ] Tes merah: non-admin ditolak; signed URL hanya untuk file milik respons form itu; status di luar daftar ditolak; ekspor tanpa URL & sel ber-`=` dinetralkan.
- [ ] UI: tabel (nama, email, WA, status, waktu), filter status, cari, panel detail, tombol lihat Pas Foto/Ijazah, ubah status massal, ekspor.
- [ ] Tes hijau.

### Verifikasi koordinator

- [ ] Jalankan semua tes Task 2–5 + suite terkait sidebar, runner PostgreSQL; review independen (RLS, upload, anon); bandingkan kegagalan dengan baseline per nama. Tidak memasang ke Produksi/push tanpa izin.
