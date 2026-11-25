# B21 — Sinkronisasi direktori induk pada mirror Sandbox

**Hasil:** selesai untuk tooling lokal. Di atas baseline B20, `copyEntry` memanggil `fsync` pada descriptor induk setelah membuat entri direktori baru. `EEXIST` hanya ditangani untuk `mkdir`; kegagalan sync menghentikan penyiapan. Mirror parsial ditahan tanpa marker sukses dan tidak bisa dipakai ulang. Sync file, marker, mirror root, dan induk mirror root tetap seperti sebelumnya.

- **RED:** `env -i PATH=/usr/bin:/bin HOME=/nonexistent node --test tests/midtrans-sandbox-setup-runtime.test.cjs` — 33/36. Tiga regresi baru gagal: sync induk `src/a` tidak mengikuti mkdir dan dua fault injection tidak tercapai. Bukti: `b21-red.tap`.
- **GREEN:** `env -i PATH=/usr/bin:/bin HOME=/nonexistent node --test --test-concurrency=1 tests/midtrans-sandbox-setup.test.cjs tests/midtrans-sandbox-setup-runtime.test.cjs tests/midtrans-sandbox-setup-proxy.test.cjs tests/midtrans-sandbox-native-probe.test.cjs` — 64/64, tanpa skip. Bukti: `b21-green.tap`. Trace merekam urutan mkdir dan sync pada tree dummy yang memiliki file dan direktori kosong. Fault di sync induk dengan `EIO` dan kode sintetis `EEXIST` tidak ditelan, tidak menghasilkan marker, dan penyiapan ulang pada path lama ditolak.
- Review inline memisahkan delta B21 dari B20, memeriksa descriptor-relative path, batas `mkdir`/sync dan propagasi error, serta memastikan guard owner/mode/no-follow dan sync file/marker tetap. `node --check` (dua CJS) dan `git diff --check` scoped lulus. Tanpa review independen.

Log TAP ada di `.superpowers/sdd/2026-11-21-marketing-backlog-resume/`. Pengujian menunjukkan urutan dan penanganan error, bukan ketahanan data saat host crash. Tidak menggunakan mirror B18, Midtrans, database, kredensial, atau runtime Next sungguhan.
