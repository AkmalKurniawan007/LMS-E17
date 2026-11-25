# B13 — Audit checkout manual dan modular

**Kesimpulan:** audit source dan fixture selesai. Dua masalah aplikasi terkonfirmasi; status pemasangan RPC modular saat ini tidak diverifikasi ulang di database live. B14 tidak boleh mengaktifkan draft lama berdasarkan hasil ini.

| Jalur | Wiring aktif di source | Bukti dan keputusan |
| --- | --- | --- |
| Buat bundle manual | `checkout/page.tsx` → `createCheckoutOrder` → baca katalog/rekening/riwayat dengan sesi pembeli → INSERT atau UPDATE bersyarat legacy dengan service client. Tidak ada RPC create bundle manual. | Pembeli, harga aktif, dan rekening aktif berasal dari server; kredit dari label `paid` berhenti untuk review. **Gap terkonfirmasi:** cabang reuse pending hanya memeriksa program/owner/status/bukti. Fixture pending Midtrans, modular, dan intent masuk cabang UPDATE legacy; perubahan metode/intent sesudah baca juga tidak dibatasi UPDATE. Trigger canonical adalah pertahanan tambahan, bukan alasan mengirim write dari jalur yang salah. |
| Konfirmasi bundle manual | Modal admin → `confirmCheckoutOrder` → sesi admin terverifikasi → `confirm_checkout_order(p_order_id,p_batch_id,p_admin_notes,p_expires_at)` → periksa pesanan, video, enrollment hasil DB. | Kontrak RPC ada di migration dan inventaris historis; fixture valid, penolakan, dan hasil ambigu diuji. Visibilitas postcondition di RLS live yang dicatat pada F06 tidak dikonfirmasi ulang. |
| Buat pesanan modular manual | `createModularOrder` → `createModularOrderAction` → RPC `create_modular_checkout_order` dengan program/modul/rekening/idempotency; receipt harus cocok dengan pemilik, scope, item dan jumlah. | Fixture `42883`/`PGRST202` dari RPC hilang berhenti `DB_MIGRATION_REQUIRED`, bukan fallback ke bundle. Kedua RPC modular hanya punya definisi draft staging dalam scope yang diperiksa, dan dilaporkan tidak ada pada audit produksi lama. Bukan bukti katalog live hari ini. |
| Konfirmasi modular manual | Cabang `confirmCheckoutOrder` → `confirmModularOrderAction` → RPC `confirm_modular_checkout_order` sebagai admin. | **Gap terkonfirmasi:** source mengakui receipt dengan `order_id` yang tidak sama, grant `false`, status salah, dan count tidak ada. Belum ada proof deployment RPC; draft staging tidak divalidasi/diaplikasikan. |

## Bukti

- `b13-checkout-audit.tap`: lima suite dengan network guard, 250/275 lulus. Ke-25 failure record terkonsentrasi di `admin-order-confirmation-ui.test.cjs` (20 subtes, 5 induk), semuanya loader lama yang belum mengenali `MidtransAdminPanel`. Ini bukan bukti 25 bug aplikasi. Empat suite lain lulus.
- `b14-red.tap`: 80/90 lulus. Enam assertion manual dan empat modular gagal pada source semula, sesuai dua gap di atas. Semua data sintetik; tidak menyentuh order, payment, akses siswa, atau RPC nyata.
- Di luar temuan terkonfirmasi, reuse bundle manual tetap best-effort; tidak ada klaim idempotensi lintas instance atau kesiapan modular manual. Perubahan DDL, audit role live, dan deployment adalah scope berbeda.
