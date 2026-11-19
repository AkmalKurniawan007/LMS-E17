# Audit & Dokumentasi Arsitektur: Public Modular Course Landing & Clean Checkout UX

**Tanggal:** 2026-11-03 (Revisi v2)  
**Status:** UI terimplementasi dan diterima melalui review serta pengujian offline; belum diverifikasi di browser/E2E. Pembayaran modul belum aktif.  
**Lingkup:** Publikasi halaman Belajar Mandiri (Paket 1: Self Paced), sinkronisasi seleksi URL & history back/forward, pemisahan seleksi modul dari checkout, perbaikan order summary checkout, dan mitigasi celah backend gap.

---

## 1. Ringkasan Kebutuhan UX & Perubahan Alur

Berdasarkan permintaan pengguna:
1. **Paket 1 (Self Paced / Junior)** memiliki halaman publik tersendiri di rute `/[locale]/belajar-mandiri/[programSlug]`.
   - Menampilkan Hero program dan deskripsi otoritatif program (`program.description`).
   - Pemberitahuan awal transparan: *"Pemilihan modul dan pratinjau checkout tersedia; pembayaran modul belum aktif secara daring."*
   - Daftar kartu modul interaktif dengan harga dari katalog tersertifikasi.
   - Silabus video pelajaran yang dapat dibuka/tutup (*accordion*) beserta deskripsi modul dan pelajaran (tanpa mengekspos `video_url`).
   - Pilihan modul mandiri (*checkbox* nyata dan aksesibel, aksi "Pilih Semua", "Hapus Semua").
   - Batas seleksi maksimum 50 modul ditegakkan; upaya seleksi >50 diblokir dengan pesan kesalahan dan tidak pernah dipotong secara diam-diam (*no silent truncation*).
   - Sinkronisasi status seleksi dua arah dengan parameter URL (`?modules=...`) via `router.replace` sehingga *refresh* halaman dan navigasi *back/forward* peramban mempertahankan seleksi yang tepat.
   - Ringkasan pesanan *sticky* di desktop dan bilah aksi *sticky* di perangkat seluler dengan teks tombol CTA jujur: *"Lanjut ke Checkout"* (bukan *"Lanjut ke Pembayaran"*).
2. **Halaman Checkout Bersih (Read-Only Order Summary)**:
   - Komponen `ModulePicker` dihilangkan dari checkout (seleksi milik halaman Belajar Mandiri).
   - Checkout hanya berfungsi sebagai peninjau pesanan (*order review*) dan pemilihan metode pembayaran.
   - Menampilkan daftar baca-saja (*read-only*) modul yang dipilih beserta harganya dan tautan *"Ubah pilihan modul"* yang mengarahkan kembali ke halaman Belajar Mandiri dengan ID modul yang tetap terjaga.
   - Status pemuatan katalog menggunakan penanda program yang request-nya sudah selesai. Katalog kosong tetap dianggap selesai, bukan loading selamanya. Galat katalog dipropagasikan secara eksplisit.
   - Jika pengguna mengakses `/checkout?...tier=junior` tanpa modul di URL, sistem menampilkan panduan jujur dan tombol untuk memilih modul di halaman Belajar Mandiri; tidak pernah melakukan *fallback* ke seluruh modul secara diam-diam dan harga dasar modular tanpa pilihan adalah 0 IDR.
3. **Paket 2 (Expert / Mentoring Plus) & Paket 3 (Complete / Pro Bootcamp)**:
   - Tetap berupa paket *full bundle*.
   - Intro seksi *Pricing* diperbarui secara akurat membedakan Paket 1 (akses mandiri modul pilihan) vs Paket 2 & 3 (akses penuh seluruh materi video kurikulum + pendampingan mentor dan sertifikasi).
   - Pemberitahuan paket mencerminkan manfaat otoritatif paket terpilih (`selectedTier.features`).
   - Salinan Duitku sandbox diperbaiki secara jujur sebagai mode pengujian/sandbox developer (tidak menjanjikan penerbitan QRIS/VA riil instan yang belum tersambung).
4. **Preservasi Bahasa (Locale Retention)**:
   - Pengalihan login/register bagi pengguna belum terautentikasi mempertahankan awalan bahasa (`/en/checkout?...` untuk bahasa Inggris, `/checkout?...` untuk bahasa Indonesia default) menggunakan `useLocale`.

---

## 2. Batasan Keamanan & Penanganan Celah Backend (Known Backend Gap)

### Celah Backend yang Teridentifikasi
Fungsi `createCheckoutOrder` di `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` saat ini hanya menghitung harga berdasarkan record `marketing_program_tiers` dan belum memiliki persistensi entitas item pesanan modul tersendiri.

### Mitigasi Lapisan UI (Fail-Closed)
Sesuai batasan brief, perbaikan ini berada pada ranah **UI/Navigation ONLY** dan tidak melakukan perubahan pada SQL, DAL, maupun fungsi *action* pembayaran:
1. **Pemblokiran Pengiriman Pesanan Modular & Alias Tier**:
   - Alias tier `self_paced` dinormalisasi secara konsisten ke `junior`.
   - *Fallback* tidak aman `selectedTier = program?.tiers?.[0]` dihilangkan; jika `tier` tidak valid/tidak dikenal (`invalid-tier`), `selectedTier` bernilai `null` dan transaksi diblokir.
   - Tombol pengiriman pesanan di checkout dinonaktifkan (*disabled*) jika tier adalah modular (`junior` / `self_paced`) atau tier tidak valid, dengan label: *"Pembayaran Modul Mandiri Belum Tersedia"*.
   - Handler `handleCreateOrder` memblokir mutasi secara eksplisit dengan pesan kesalahan berbahasa Indonesia:
     `"Pembayaran daring untuk modul mandiri saat ini belum tersedia secara daring (sedang dalam tahap integrasi). Hubungi admin untuk pendaftaran modul ini."`
   - Tidak ada catatan (*notes*) yang dijadikan otoritas *entitlement* tanpa validasi basis data.
2. **Validasi Pilihan di URL**:
   - URL hanya membawa UUID modul (tanpa harga atau status klaim).
   - Maksimum 50 ID dibatasi sebelum normalisasi; ini batas seleksi UI, bukan jaminan penanganan seluruh ukuran input/memori.
   - Token koma kosong (misalnya `id,,id` atau `,id`), nilai non-string, malformed UUID, duplikat, tidak dikenal di katalog, belum terbit (*unpublished*), atau lintas program (*cross-program*) ditolak secara tertutup (*fail-closed*), bukan dengan menghitung sebagian modul (*silent subset pricing*).

---

## 3. Komponen & Berkas yang Diubah / Dibuat

1. **Rute Baru**:
   - `src/app/[locale]/(marketing)/belajar-mandiri/[programSlug]/page.tsx`: Server Component untuk rute publik belajar mandiri, mendukung resolusi slug dan fallback UUID serta program statis legacy, propagasi galat katalog, dan tipa strictly typed `ResolvedProgram`.
2. **Helper & Komponen Presentasi Baru**:
   - `src/lib/module-selection.ts`: Fungsi murni (*pure functions*) untuk *parsing*, pembentukan URL query (tanpa pemotongan diam-diam), validasi terhadap katalog, dan perhitungan total IDR aman (*safe integer*).
   - `src/components/marketing/modular/ModularLandingClient.tsx`: Client Component untuk halaman belajar mandiri, menyediakan UI kartu modul, deskripsi program, pemberitahuan awal pratinjau, silabus, ringkasan dinamis *sticky*, dan sinkronisasi dua arah ke parameter URL.
3. **Peningkatan Komponen Presentasi**:
   - `src/components/marketing/checkout/ModulePicker.tsx`: Diperbarui dengan *checkbox* HTML nyata (`<input type="checkbox">`), silabus deskripsi pelajaran, dan pesan status kosong yang jujur.
   - `src/app/[locale]/(marketing)/checkout/page.tsx`: Menghilangkan `ModulePicker`, menampilkan daftar baca-saja modul terpilih, menonaktifkan submit pesanan modular dan tier tidak valid, menangani alias `self_paced`, menurunkan status *loading* modul, mempertahankan *locale* pada pengalihan login, dan membersihkan teks bundle & sandbox Duitku.
4. **Navigasi Seksi Marketing**:
   - `src/components/marketing/sections/PricingSection.tsx`: Tombol Paket 1 mengarahkan ke rute publik `/belajar-mandiri/[programSlug]`. Teks pembuka disesuaikan membedakan Paket 1 mandiri vs Paket 2/3 akses penuh.
   - `src/components/marketing/sections/ProgramContentView.tsx`: Tautan Paket 1 mengarahkan ke `/belajar-mandiri/[programSlug]`.
   - `src/components/marketing/sections/ProjectShowcaseSection.tsx`: Tombol Paket 1 mengarahkan ke `/belajar-mandiri/[programSlug]`.
   - `src/components/marketing/sections/CheckoutLoginModal.tsx`: Pengalihan Paket 1 diarahkan ke `/belajar-mandiri/[programId]`.
5. **Pengujian Regresi**:
   - `tests/module-landing-flow.test.cjs`: 45 entri pengujian termasuk grup induk, mencakup parsing URL, validasi katalog, SSR static markup dan hook mock, navigasi, guard UI serta regresi loading katalog kosong.
   - `tests/module-commerce-ui.test.cjs`: 26 entri pengujian.
   - `tests/module-commerce.test.cjs`: 33 entri pengujian.

## 4. Hasil Review Akhir Koordinator

- 222/222 entri tes Node offline lulus pada enam suite (tiga suite di atas ditambah DAL 45, adapter Duitku 54 dan webhook 19). Bukan 222 skenario browser/database.
- 8/8 probe hook/event independen lulus, overlap dengan tes yang dikomitkan ke berkas sumber (belum ada git commit).
- Semantic project TypeScript masih gagal pada satu diagnostik di luar lingkup: `src/lib/payments/duitku-fulfillment.server.ts:66`, `unknown[]` tidak dapat diberikan ke `string[]`. Tidak ada diagnostik task files pada run ini.
- ESLint koordinator timeout 90 detik; tidak diklaim lolos setelah koreksi terakhir. Coder melaporkan scoped lint lulus sebelum koreksi kecil koordinator.
- Koreksi langsung koordinator: penanda request katalog selesai, tampilan loading, tes regresi terkait dan kalibrasi dokumentasi.
- Guard UI bukan batas otorisasi server: pemanggilan langsung action lama belum diubah. Jangan mengaktifkan transaksi modular sebelum item pesanan dan harga otoritatif dipersistenkan serta fulfillment terikat ke item tersebut.
- Belum ada browser render/live E2E, panggilan gateway, perubahan DB, commit, push, atau deploy pada tugas ini.
