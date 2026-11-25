# B14–B15 — Koreksi checkout dan regresi hak akses

Acuan: `docs/perencanaan/Backlog_Web_Marketing_2026-11-19.xlsx`. Scope: source dan fixture lokal atas permintaan pengguna menyelesaikan B13–B15; bukan izin DDL, aktivasi pembayaran, atau rilis.

## B14 — Selesai pada source lokal

- **Bundle manual:** `src/app/(lms)/(dashboard)/admin/marketing/actions.ts` hanya memakai ulang pending transfer manual tanpa marker canonical/modular. `UPDATE` memeriksa ulang metode dan marker `NULL` selain owner, program, status dan bukti transfer. Jika data berubah, tidak menimpa atau jatuh ke INSERT. Pembuatan bundle baru, harga katalog/rekening, dan alur kanonis gateway tidak diubah.
- **Konfirmasi modular:** `src/lib/modular-checkout.server.ts` menolak hasil sukses semu lewat pemeriksaan ID pesanan yang sama, UUID pemilik, akses benar-benar diberikan, status sesuai target atau replay terminal, serta jumlah grant yang valid untuk konfirmasi baru. Replay tetap kompatibel dengan draft yang tidak membawa kolom jumlah. Respons tidak valid masuk `requires_review`, bukan sukses.
- **Verifikasi:** `b14-red.tap`: 10 dari 90 assertion gagal pada kode semula sesuai gap. `b14-green.tap`: **260/260** dari empat suite checkout lulus. TypeScript scoped dua entrypoint dan dependensinya: exit 0 (`b14-tsc.log`). Review oleh sesi utama terhadap salinan sebelum perubahan; `git diff --check` lulus. Tidak ada review independen dalam sesi ini.
- **Gate DB terpisah:** tidak memasang atau memodifikasi RPC modular draft. Status instalasi/ACL/RLS live dan kekhawatiran visibilitas konfirmasi manual dari B13 tidak dikonfirmasi ulang. Perbaikan aplikasi tidak mengaktifkan checkout modular manual di produksi.

## B15 — Matriks otoritas lokal selesai

| Kasus | Hasil yang dibuktikan dengan fixture |
| --- | --- |
| Pembeli dengan role `NULL` | Profil terverifikasi dapat dipakai; role `NULL` bukan peran admin/staf atau penetapan tier otomatis. |
| Enrollment independen | Enrollment sah dengan referensi pesanan `NULL` mempertahankan tier independen; provenance hilang, tier `NULL`, atau source canonical invalid tidak menaikkan otoritas. |
| Transfer manual | Buat order memakai harga dan rekening aktif dari server; bukan harga dari klien. Konfirmasi berjalan melalui RPC dan postcondition pada fixture; jalur umum update status tidak melompati konfirmasi. |
| Akses belajar | Akses mengikuti material/enrollment yang terverifikasi, terikat pada pemilik/program; pembayaran atau modul tidak otomatis menjadi akses kelas penuh. |
| Upgrade credit | Kasus berpasangan mengirim proyeksi valid dengan kredit sintetis yang sama: materi terbuka hanya pada `available`; `unavailable` dan `needs_review` tetap menolak. Kredit label paid legacy tidak digunakan untuk mengurangi tagihan manual tanpa verifikasi. |

- `b15-scoped-final.tap`: **320/320** dari delapan suite fake-only lulus; tidak ada percobaan fetch nyata. Assertion enrollment yang membaca fixture replay SQL adalah bukti dari fixture review terdahulu, bukan eksekusi ulang PostgreSQL hari ini. Tidak memakai akun/data siswa.
- Regresi tambahan `b15-authority-regression.tap`: **372/379**. Enam subtes + satu ringkasan induk di suite 5 `tests/tier-fail-closed-security.test.cjs` sama dengan baseline B10; masih memanggil `updateOrderStatus(..., 'confirmed')` dan mengharapkan alur manual lama. Otoritas kini memakai `confirmCheckoutOrder`, yang diuji oleh suite scoped. Kegagalan historis tetap dicatat untuk B22; tidak diklaim hijau atau dihapus.

Bukti TAP, backup sebelum B14, dan konfigurasi typecheck ada di `.superpowers/sdd/2026-11-21-marketing-backlog-resume/`. Tidak ada migrasi, transaksi, commit, push atau deploy.
