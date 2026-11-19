# Laporan Audit Item 13 P13-A1: Keamanan Provenans & Pencabutan Pesanan (Order Revocation & Provenance Security)

**Tanggal:** 27 Oktober 2026  
**Status Tahap:** P13-A1 DITERIMA SEBAGAI PATCH LOKAL TERBATAS — Item 13 keseluruhan BELUM CLOSED dan belum siap rollout  
**Tipe Implementasi:** Terbatas pada Unit Mutasi Pencabutan Pesanan (Item 13 P13-A1)  
**Pelaksana:** Coder subagent (`nine-router/pi`) mengimplementasikan dan merevisi sesudah Review1 ditolak. OpenAI mereview, mereproduksi tiga cacat, menguji independen, serta mengoreksi kecil satu typo komentar aplikasi dan tes terlokalisasi (dispatch notifikasi yang benar-benar dilempar, empat kasus regresi/fault tambahan). Tidak ada takeover fitur atau edit SQL.  
**Lingkungan Eksekusi:** STRICT LOCAL / OFFLINE (Tanpa DB live, tanpa jaringan, tanpa Auth API eksternal)  
**Status Migrasi Basis Data:** Seluruh draf migrasi `000004`–`000012` tetap berstatus draf lokal dan **TIDAK DIJALANKAN OLEH KAMI**; status basis data live tidak diketahui (*live database state unknown*)

---

## 1. Atribusi, Lingkup Perubahan, & Integritas Sumber

Sesuai brief koordinasi P13-A1, perbaikan dilakukan secara bertahap dan terisolasi hanya pada alur pencabutan status pesanan (`updateOrderStatus`), tanpa menyentuh seluruh backend sekaligus:

1. **Berkas Dimodifikasi (Allowlist 1):**
   - `src/app/(lms)/(dashboard)/admin/marketing/actions.ts`:
     - **Lingkup:** HANYA fungsi `updateOrderStatus` (rentang baris pasca-patch: 549–709; rentang pra-patch historis: 549–724).
     - **Integritas Format:** Terminator CRLF murni (`\r\n`) dipertahankan utuh tanpa lone LF; jumlah akhir diverifikasi terpisah dari rentang fungsi.
     - **SHA-256 Sebelum Aksi:** `fb9a43425caf6af6aaae93357f7e606941a8299769e7e50afc10ad02f1a278f2`.
     - **Snapshot Referensi:** `/tmp/e17-p13a1-before.k6azy18w/manifest.json` (346 berkas premodified terlindungi).
2. **Berkas Pengujian Baru (Allowlist 2):**
   - `tests/order-revocation-provenance.test.cjs` (53 entri runner: 7 suite induk dan 46 sub-pengujian daun).
3. **Dokumen Audit Ini (Allowlist 3):**
   - `docs/audit/ORDER_REVOCATION_PROVENANCE_SECURITY.md`.
4. **Berkas Uji Lama (Allowlist 4):**
   - `tests/marketing-security.test.cjs`: Tidak diubah (mock query builder yang ada telah mendukung `.select().maybeSingle()`).

---

## 2. Temuan Audit Historis Pra-Patch

Berdasarkan analisis sumber pada dokumen `docs/audit/PROVISIONING_PARTIAL_FAILURE_ANALYSIS.md`, terdapat dua temuan utama pada implementasi lama:

### SEC-P13-01: Over-Revocation Fallback Menimpa Pendaftaran Sah Sumber Lain (Tinggi)
- **Lokasi Sumber Pra-Patch:** `actions.ts:625–673` (referensi historis sebelum penghapusan fallback)
- **Mekanisme Celah:**
  Ketika pesanan (Order B) ditolak atau dibatalkan, sistem memeriksa baris enrollment yang memiliki `checkout_order_id = Order B.id`. Jika tidak ditemukan (misalnya pesanan baru berstatus pending yang belum pernah disetujui), sistem mengaktifkan blok fallback yang mencari seluruh batch di bawah program marketing pesanan lalu mematikan semua enrollment aktif pengguna (`status = 'nonaktif'`).
- **Dampak Integritas:**
  Pendaftaran kelas sah milik siswa yang berasal dari penugasan manual admin (`addManualStudent`), impor CSV (`processBulkImport`), atau pesanan terdahulu (Order A) yang berada pada batch di bawah program yang sama seketika dimatikan (`nonaktif`) hanya karena Order B yang tidak valid ditolak.

### SEC-P13-02: Non-Atomisitas, Ketidakpastian Jaringan, & False Success pada `updateOrderStatus` (Tinggi)
- **Lokasi Sumber Pra-Patch:** `actions.ts:592–684`
- **Mekanisme Celah:**
  1. *Pengabaian Error Video Access:* Kueri `video_access.update({ is_active: false }).eq('order_id', orderId)` tidak memeriksa `{ error }`; kegagalan penyimpanan diabaikan.
  2. *False Success pada Zero Rows:* Pembaruan akhir `checkout_orders.update(updateData).eq('id', orderId)` tidak menyertakan `.select()` dan tidak memeriksa baris terdampak. Jika `orderId` fiktif atau tidak ditemukan, PostgREST mengembalikan HTTP 200 dengan `data = []` dan `error = null`. Sistem tetap menjalankan `revalidatePath` dan mengembalikan `{ success: true }`.
  3. *Pembacaan Notifikasi Tidak Fail-Closed:* Kueri pembacaan `ord` untuk notifikasi tidak memeriksa objek `{ error }` sebelum mengakses properti `ord.user_id`.

---

## 3. Rincian Perubahan Implementasi Terbatas (P13-A1)

Pada fungsi `updateOrderStatus` (`src/app/(lms)/(dashboard)/admin/marketing/actions.ts`), diterapkan perbaikan teknis terfokus:

### A. Eliminasi Total Program & Batch Fallback
- Seluruh blok pencarian relasi program marketing (`marketing_programs`), batch program (`batches`), dan mutasi enrollment berbasis `(user_id, batch_id)` telah **DIHAPUS SEPENUHNYA DARI FUNGSI INI**.
- Fungsi `updateOrderStatus` kini memiliki jaminan **NOL kueri** ke tabel `batches` maupun `marketing_programs`. (Fungsi lain dalam modul yang sah membaca katalog seperti `getProgramBatches` tidak terpengaruh).
- Pembaruan pendaftaran kelas HANYA mengevaluasi kueri dengan filter ketat `eq('checkout_order_id', orderId)`.
- Kondisi nol enrollment terhubung (*zero linked enrollments*) adalah kondisi absensi yang sah (misalnya pesanan tier junior yang hanya memberikan akses video, atau pesanan pending yang belum memiliki baris LMS) dan **TIDAK MEMBLOKIR** transisi status pesanan.
- Tidak ada upaya *auto-link* pada entri historis berstatus `checkout_order_id = NULL`.

### B. Inspeksi Ketat Hasil Tulis di Setiap Tahap
1. **Pencabutan Akses Video (`video_access`):**
   - Objek `{ error: videoErr }` diperiksa secara eksplisit. Jika terdapat error (termasuk kondisi data tercemar bersama error), fungsi langsung *fail-closed* mengembalikan `{ success: false, error: videoErr.message }`.
   - Tahap mutasi berikutnya (enrollments, checkout_orders, notifikasi, dan revalidasi) **TIDAK DIJALANKAN**.
   - Absensi baris video (0 baris terdampak) diperbolehkan karena tidak semua pesanan memiliki entri video.
2. **Pencabutan Pendaftaran Kelas LMS (`enrollments`):**
   - Kueri mutasi primer dijalankan dengan filter `checkout_order_id === orderId`.
   - Jika terjadi error umum (permission denied, constraint error, timeout, network error), sistem langsung *fail-closed* tanpa melanjutkan ke status pesanan.
   - **Narrow Message-Anchored Enum Fallback:** Fallback legacy ke status `'mengundurkan diri'` **HANYA** dipicu jika pesan error PostgreSQL memenuhi tanda tangan semantik eksak pada properti `message` (bukan token search, dan tidak memeriksa `hint` atau `details`):
     - Memeriksa kode SQLSTATE bernilai `'22P02'`, **DAN**
     - Memeriksa pesan cocok dengan regex:
       `/^invalid input value for enum (?:(?:"?[a-zA-Z0-9_]+"?)?\.)?"?enrollment_status"?: "nonaktif"$/i`
     - Kasus negatif (error UUID dengan hint enum, nilai enum lain seperti `'nonaktif_extra'`, tipe enum salah seperti `'legacy_enrollment_status'`, pesan tanpa nilai, teks token acak, atau error tipe array) **DITOLAK SECARA TEGAS** tanpa memicu fallback.
   - Hasil fallback legacy diperiksa; jika gagal, sistem *fail-closed*.
3. **Pembaruan Status Pesanan Akhir (`checkout_orders`):**
   - Kueri mutasi menyertakan tanda terima terminal:
     ```typescript
     const { data: updatedOrder, error } = await supabase
       .from('checkout_orders')
       .update(updateData)
       .eq('id', orderId)
       .select('id')
       .maybeSingle()
     ```
   - Error basis data mendominasi data (`if (error)` dievaluasi pertama).
   - Tanda terima diverifikasi ketat:
     - Ditolak jika `!updatedOrder` (null / undefined / empty).
     - Ditolak jika `Array.isArray(updatedOrder)` (seluruh bentuk array, baik panjang 0, 1, maupun multi-row ditolak oleh kontrak `maybeSingle`).
     - Ditolak jika bertipe primitif atau objek kosong `{}` tanpa properti ID string.
     - Ditolak jika `updatedOrder.id !== orderId`.
   - Hanya objek tunggal non-array dengan `id === orderId` yang diterima sebagai bukti mutasi berhasil.

### C. Isolasi Kegagalan Notifikasi & Revalidasi Cache
- Pada kueri pembacaan detail pesanan untuk notifikasi, sistem memeriksa `if (!ordErr && ord?.user_id)`. Jika kueri mengembalikan error (bahkan jika ada data parsial), payload notifikasi tidak dikirim demi mencegah kebocoran DTO tercemar (*fail-closed on dirty read*).
- Blok notifikasi dibungkus dalam `try/catch` mandiri. Jika pengiriman notifikasi (efek sekunder) gagal atau melempar eksepsi, kegagalan tersebut dicatat sebagai peringatan (*warn*), namun **tidak membatalkan kembalian sukses** status pesanan inti yang telah ter-commit.
- Fungsi `revalidatePath` hanya dipanggil jika mutasi status pesanan terbukti sukses.

### D. Penegakan Otoritas & Kontrak Status
- Panggilan otentikasi `verifyMarketingAdmin` dieksekusi di baris awal sebelum inisialisasi elevated client atau efek samping apapun.
- Status target `'confirmed'` dan `'paid'` tetap ditolak dengan pesan direktif eksplisit agar diproses melalui RPC `confirmCheckoutOrder`.
- Status selain allowlist (`'rejected'`, `'cancelled'`) ditolak dengan pesan validasi status.

---

## 4. Jaminan Keamanan (Guarantees) & Batasan Sistem (Limitations)

### Jaminan Terbatas yang Diberikan (Guarantees)
1. **Isolasi Pendaftaran Berdasarkan Kunci Tautan:** Penolakan atau pembatalan Pesanan B terbukti tidak mencabut pendaftaran sah yang memiliki `checkout_order_id` berbeda (misalnya Pesanan A) atau memiliki `checkout_order_id = NULL` (pendaftaran manual admin / impor CSV).
2. **Ketiadaan Kueri Luas dalam `updateOrderStatus`:** Fungsi ini terbukti tidak memanggil kueri ke tabel `batches` atau `marketing_programs` baik dalam kondisi sukses, nol baris, maupun error.
3. **Pencegahan False Success Tanda Terima:** Tidak ada lagi laporan sukses palsu ketika baris pesanan tidak ditemukan di database atau mengembalikan tanda terima yang tidak valid / salah kardinalitas.
4. **Presisi Klasifikasi Enum:** Menangani skema DB lama yang belum memiliki nilai enum `'nonaktif'` tanpa membuka celah eksekusi ke kueri pendaftaran luas atau salah menafsirkan error sintaks lainnya.

### Batasan Arsitektur & Risiko yang Tersisa (Limitations)
1. **Keterbatasan Relasi Single-Parent & Residual Merged-Link:**
   - Jaminan isolasi di atas **HANYA BERLAKU** untuk pendaftaran yang memiliki `checkout_order_id` berbeda atau `NULL`.
   - Apabila terdapat pendaftaran yang secara historis terlanjur ditautkan atau digabungkan (*merged-link*) ke pesanan yang dibatalkan, model relasi single-parent saat ini belum memodelkan kepemilikan multi-sumber (*shared-source multi-grant*). Penanganan risiko pendaftaran gabungan multi-sumber ditangguhkan ke tahap berikutnya.
2. **Non-Atomisitas Multi-API Server Action:**
   - Operasi `video_access.update`, `enrollments.update`, dan `checkout_orders.update` adalah request HTTP REST PostgREST terpisah pada lapisan Node.js.
   - Tidak ada transaksi database global (RPC) atau distributed lock yang membungkus keseluruhan Server Action ini.
3. **Ketidakpastian Hasil Transport Jaringan (Ambiguous Outcome):**
   - Jika koneksi HTTP terputus atau batas waktu klien (*timeout*) tercapai di tengah eksekusi, status akhir basis data adalah **TIDAK DIKETAHUI (*UNKNOWN*)**.
   - Hasil di server PostgreSQL mungkin telah selesai di-commit seluruhnya (*all committed*), belum diproses sama sekali (*none committed*), atau selesai sebagian (*partially committed*).
   - Aplikasi tidak menyediakan pembatalan otomatis (*application-level rollback*) untuk mutasi yang telah ter-commit sebelum error terjadi.
4. **Data Warisan Tak Tertaut (Unlinked Legacy Enrollments):**
   - Pendaftaran historis dengan `checkout_order_id = NULL` yang seharusnya berasal dari pesanan tertentu tidak akan tersentuh oleh aksi ini dan memerlukan rekonsiliasi data terpisah.
5. **Draf Migrasi Masih Tertahan & Status Live DB Tidak Diketahui:**
   - Draf migrasi `000004`–`000012` belum dieksekusi oleh kami. Status RLS aktif dan skema live PostgreSQL saat ini tidak diketahui (*live DB unknown*). Patch ini hanya memperkuat action tersebut; ia tidak menyertifikasi semua writer elevated, kebijakan RLS yang terpasang, atau seluruh backend.

---

## 5. Ringkasan Verifikasi & Hasil Pengujian Nyata

Seluruh pengujian dijalankan secara lokal dan offline menggunakan harness Node.js `node:test` dan TypeScript compiler:

```bash
# 1. Menjalankan pengujian provenans pencabutan pesanan
node --test tests/order-revocation-provenance.test.cjs

# 2. Menjalankan rangkaian uji regresi keamanan marketing dan provisi admin
node --test tests/checkout-write-security.test.cjs tests/marketing-security.test.cjs tests/admin-provisioning-security.test.cjs

# 3. Menjalankan pemeriksaan statis tipe TypeScript seluruh repositori
./node_modules/.bin/tsc --noEmit --diagnostics
```

### Hasil Eksekusi Riil:
- **`tests/order-revocation-provenance.test.cjs`:**
  - Total Tes: **53 entri runner** (7 suite induk, 46 sub-pengujian daun)
  - Status: **53 LULUS, 0 GAGAL**
  - Rincian Suite:
    - **Suite 1 (8 tes):** Penolakan caller tak berwenang (Anonymous, Siswa, Mentor, Buyer null role) sebelum mutasi; penolakan confirmed/paid dengan pesan direktif eksak; penolakan pending dan arbitrary invalid status.
    - **Suite 2 (2 tes):** Isolasi provenans realistis (UNIQUE user_id, batch_id dan UNIQUE user_id, program_id terpenuhi); verifikasi manual grant, earlier order, other program, dan other user enrollments tetap aktif; video program lain tetap aktif; zero queries ke `batches` atau `marketing_programs`.
    - **Suite 3 (2 tes):** Pesanan junior dengan zero enrollments / zero video rows transitions sukses (absensi bukan error).
    - **Suite 4 (11 tes):** Matriks presisi klasifikasi enum error (3 positif: exact, public schema, quoted schema; 8 negatif: UUID hint enum, nonaktif_extra, legacy_enrollment_status, missing value, token text, array type, permission 42501, constraint 23505, timeout, fallback failure).
    - **Suite 5 (11 tes):** Matriks bentuk tanda terima terminal (9 bentuk tidak valid ditolak fail-closed: null, empty array [], 1-element array, multi-element array, primitive number, primitive string, empty object {}, wrong ID object, number ID; 1 valid plain object diterima; 1 error mendominasi data).
    - **Suite 6 (9 tes):** Propagasi error multi-tahap, error+data, video/enrollment/order throw, penolakan SQL final, order benar-benar tidak ada, fallback enum throw/error+data, dan state parsial tanpa klaim rollback. Nilai SQLSTATE pada mock lama tidak semuanya merepresentasikan kode PostgreSQL nyata; yang diuji adalah cabang aplikasi, bukan emulasi SQL.
    - **Suite 7 (3 tes):** Isolasi error notifikasi (error+data tidak membocorkan DTO, eksepsi notifikasi tidak menggagalkan status pesanan yang ter-commit), invarian lintas sumber (Order B ditolak tidak menyentuh Order A / manual).
- **Suite Regresi Baseline (`checkout-write-security` + `marketing-security` + `admin-provisioning-security`):**
  - Total Tes: **133 pengujian** (55 checkout write security + 78 marketing & admin provisioning security)
  - Status: **133 LULUS, 0 GAGAL** (Tidak ada regresi).
- **Total Pengujian Keseluruhan:** **186 entri runner lulus (53 baru + 133 baseline), 0 fail/skip**, dijalankan independen oleh OpenAI dengan keempat berkas sekaligus (~5,65 detik). Parent suite termasuk hitungan, bukan 186 skenario database.
- Tiga probe Review1 di `/tmp/e17-p13a1-review1-probes.cjs` diulang independen bersama suite baru: **56 entri lulus (53 suite + 3 probe), 0 fail**, bukan 56 tambahan independen. Bukti `/tmp` bersifat sementara. Tidak ada tes yang bergantung pada keberadaan file probe tersebut.
- **TypeScript Typecheck (`tsc --noEmit`):**
  - Total Berkas: 1,776 berkas
  - Status: **0 error** (exit 0), final independen `tsc --noEmit --diagnostics` ~88,27 detik; incremental compiler dapat menulis cache `.tsbuildinfo` meskipun noEmit. ESLint/build tidak dijalankan pada scope ini.

*Catatan Metodologi: Pengujian unit dilakukan pada mock in-memory yang mengisolasi import jaringan dan menolak penulisan sesi pengguna. Hasil ini merupakan bukti regresi mock offline terbatas (bounded in-memory mock regression evidence), bukan bukti matematis menyeluruh atau pembuktian perilaku PostgreSQL/PostgREST runtime langsung.*
