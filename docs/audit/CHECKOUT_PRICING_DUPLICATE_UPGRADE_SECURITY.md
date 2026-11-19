# Audit Keamanan Item 12: Penulisan Checkout, Anti-Duplikasi, Upgrade Pricing & Status Guard

## 1. Status dan Batasan Otorisasi

- **Cakupan Pekerjaan:** Item 12 — Pengamanan penulisan pesanan checkout pembeli, pencegahan duplikasi paralel (race condition), kalkulasi upgrade pricing, larangan repurchase dan downgrade, validasi rekening pembayaran aktif, serta penutupan celah bypass status pada `updateOrderStatus`.
- **Lingkungan Eksekusi:** STRICT LOCAL / OFFLINE. Tanpa koneksi database live, tanpa panggilan jaringan/REST, tanpa parser/engine PostgreSQL lokal, dan tanpa instalasi package baru.
- **Status Migrasi SQL:** Seluruh draf migrasi `000004`–`000012` tetap draf lokal dan **TIDAK** dijalankan ke basis data.

---

## 2. Perimeter Keamanan & Perubahan Logika Server Action

Berkas target yang dimodifikasi:
`src/app/(lms)/(dashboard)/admin/marketing/actions.ts`

### A. Pencegahan Duplikasi Paralel / Mutex Server Action
- **Masalah:** Panggilan konkuren bersamaan (`Promise.all` atau klik ganda pembeli) dapat melewati pengecekan pending order jika dieksekusi simultan sebelum baris tersimpan ke database.
- **Mitigasi:** Diterapkan *in-flight concurrency lock* per `userId` menggunakan module-level `Set<string>` (`checkoutInFlightUsers`).
- **Mekanisme:**
  1. Setelah sesi pembeli diverifikasi via `supabase.auth.getUser()`, dicek apakah `checkoutInFlightUsers.has(user.id)`.
  2. Jika request sedang berlangsung untuk user yang sama, request konkuren langsung ditolak (fail-fast) dengan pesan: `'Permintaan checkout sedang diproses. Silakan tunggu beberapa saat.'`.
  3. `checkoutInFlightUsers.add(user.id)` dieksekusi sebelum validasi input dan kueri katalog.
  4. Blok eksekusi dibungkus dalam `try ... finally` yang menjamin `checkoutInFlightUsers.delete(user.id)` selalu dipanggil saat request selesai atau mengalami error/eksepsi.
- **Hasil:** Panggilan paralel dari pembeli yang sama tidak menghasilkan pesanan ganda atau race condition.

### B. Validasi Rekening Pembayaran Aktif
- **Masalah:** Pembeli dapat menyuntikkan ID rekening fiktif atau rekening perbankan/e-wallet yang sudah dinonaktifkan oleh administrator ke dalam `order.notes` (`Selected account: <UUID>`).
- **Mitigasi:**
  1. Regex matching mengekstrak UUID rekening dari `order.notes`.
  2. Jika format UUID tidak valid atau pola rekening tidak cocok, request langsung ditolak.
  3. Kueri ke tabel `payment_accounts` via session client Supabase memverifikasi keberadaan rekening dan memastikan flag `is_active === true`.
  4. Jika rekening tidak ditemukan atau `is_active !== true`, pesanan ditolak dengan pesan: `'Rekening pembayaran tidak valid atau sudah tidak aktif.'`.

### C. Kalkulasi Upgrade Pricing & Proteksi Repurchase / Downgrade
- **Masalah:** Pembeli yang telah memiliki paket aktif dapat secara keliru atau sengaja membeli kembali paket yang sama (repurchase) atau paket lebih rendah (downgrade), atau mendapatkan kalkulasi upgrade yang tidak konsisten.
- **Mitigasi:**
  1. Riwayat pesanan yang telah dibayar (`status IN ('confirmed', 'paid')`) untuk program yang sama diurutkan berdasarkan `TIER_RANK` tertinggi (`highestPaid`).
  2. **Larangan Repurchase & Downgrade:** Jika `TIER_RANK[highestPaid.tier_type] >= TIER_RANK[order.tierType]`, request langsung ditolak dengan pesan: `'Anda sudah memiliki akses ke paket ini atau paket yang lebih tinggi.'`. Tidak ada pesanan baru yang dibuat atau biaya yang ditagihkan.
  3. **Formula Upgrade Sah:** Jika `TIER_RANK[order.tierType] > TIER_RANK[highestPaid.tier_type]`, potongan dihitung sebagai `discount = Number(highestPaid.amount)`.
  4. Tagihan final dihitung sebagai `finalAmount = Math.max(0, Math.round(tierData.price - discount))`.
  5. Jika nilai pembayaran sebelumnya menutup atau melebihi harga paket baru (`tierData.price <= discount`), maka `finalAmount = 0` (upgrade gratis yang sah).
  6. Catatan upgrade (`[Upgrade dari <tier> (Potongan Rp ...)]`) disematkan pada `notes` pesanan.

### D. Penutupan Celah Bypass Status di `updateOrderStatus`
- **Masalah:** Fungsi `updateOrderStatus` sebelumnya memiliki cabang penanganan untuk status `'confirmed'` dan `'paid'` yang melakukan *auto-enroll* dan *grant video access* tanpa melalui RPC transaksional berperingkat `confirm_checkout_order`.
- **Mitigasi:**
  1. `updateOrderStatus` secara eksplisit menolak perubahan status ke `'confirmed'` atau `'paid'` dengan error: `'Konfirmasi dan persetujuan pembayaran pesanan harus diproses melalui fungsi confirmCheckoutOrder.'`.
  2. `ALLOWED_ORDER_STATUSES` di `updateOrderStatus` kini dibatasi hanya melayani penolakan administratif (`'rejected'`) dan pembatalan (`'cancelled'`).
  3. Seluruh blok kode bypass yang tidak aman dihapus dari `updateOrderStatus`.

---

## 3. Hasil Pengujian Unit Offline (Zero Network / Zero DB)

Seluruh pengujian dijalankan secara in-memory mock pada Node.js test runner bawaan:

### A. Pengujian Keamanan Checkout (`tests/checkout-write-security.test.cjs`)
- **Total Pengujian:** 55 test (41 test lama + 14 test baru Item 12)
- **Status:** **55 PASS / 0 FAIL**
- Cakupan test baru:
  1. Penolakan repurchase paket yang sama saat pembeli memiliki status `confirmed`.
  2. Penolakan repurchase paket yang sama saat pembeli memiliki status `paid`.
  3. Penolakan downgrade ke tier lebih rendah saat pembeli memiliki tier lebih tinggi (`confirmed`).
  4. Penolakan downgrade ke tier lebih rendah saat pembeli memiliki tier lebih tinggi (`paid`).
  5. Kalkulasi selisih harga upgrade dari tier lebih rendah secara presisi.
  6. Upgrade menghasilkan `amount = 0` saat diskon sama dengan harga katalog.
  7. Upgrade menghasilkan `amount = 0` saat diskon melebihi harga katalog.
  8. Panggilan paralel konkuren dari user yang sama memicu mutex dan tidak menduplikasi order.
  9. Penolakan rekening pembayaran fiktif/tidak ditemukan.
  10. Penolakan rekening pembayaran berstatus nonaktif (`is_active = false`).
  11. Penolakan format ID rekening tidak valid pada `notes`.
  12. Keberhasilan pembuatan order dengan rekening aktif dan valid.
  13. Penolakan direct update status ke `confirmed` pada `updateOrderStatus`.
  14. Penolakan direct update status ke `paid` pada `updateOrderStatus`.

### B. Pengujian Regresi Marketing & Admin (`tests/marketing-security.test.cjs` & `tests/admin-provisioning-security.test.cjs`)
- **Total Pengujian:** 78 test (42 marketing security + 36 admin provisioning)
- **Status:** **78 PASS / 0 FAIL**

### C. Pemeriksaan Tipe TypeScript
- Perintah: `./node_modules/.bin/tsc --noEmit --diagnostics`
- Status: **0 Error** (355.190 lines checked, total time ~56s)

---

## 4. Batasan & Pekerjaan Lanjutan (Future Hardening)

1. **Database Row-Level Lock / Concurrency:**
   Per-user mutex saat ini bekerja pada level proses Server Action Node.js (in-memory). Pada arsitektur multi-instance/serverless dengan pemanggilan konkuren ekstrem lintas replika, proteksi tingkat database (`SELECT ... FOR UPDATE` atau constraint unik bersyarat `user_id, program_id, status = 'pending'`) direkomendasikan pada fase migrasi skema berikutnya.
2. **Transaksi Database Atomik untuk Upgrade & Konfirmasi:**
   Seluruh siklus konfirmasi checkout wajib tetap melalui RPC `confirm_checkout_order` yang telah terproteksi SECURITY DEFINER dan pengecekan staf/admin.
