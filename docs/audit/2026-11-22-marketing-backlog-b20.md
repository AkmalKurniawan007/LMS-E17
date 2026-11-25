# B20 — Direktori kosong pada mirror Sandbox

**Hasil:** selesai untuk tooling lokal. Tidak membuktikan durability saat crash (B21) atau readiness runtime live.

Sebelumnya scan hanya mencatat file. Direktori kosong tidak disalin, dan penambahan direktori kosong di bawah `src` tidak terdeteksi. Sekarang mirror baru menyimpan daftar direktori relatif di marker, menyalin direktori yang masuk scope, serta membandingkan daftar tersebut pada snapshot source, verifikasi mirror, dan scan terakhir sebelum spawn. Hash/identitas file, pengecualian path, pemeriksaan mode/owner, dan pembukaan tanpa mengikuti symlink tetap dipakai. Marker lama tanpa `directories` ditolak tanpa ditulis ulang.

- **RED:** `node --test tests/midtrans-sandbox-setup-runtime.test.cjs` — 26 lulus, 7 regresi baru gagal pada source lama. Bukti: `b20-red.tap`.
- **GREEN:** `env -i PATH=/usr/bin:/bin HOME=/nonexistent node --test --test-concurrency=1 tests/midtrans-sandbox-setup.test.cjs tests/midtrans-sandbox-setup-runtime.test.cjs tests/midtrans-sandbox-setup-proxy.test.cjs tests/midtrans-sandbox-native-probe.test.cjs` — 61/61, tanpa skip. Bukti: `b20-green.tap`. Fixture dummy lokal dan request proxy loopback; tidak menjalankan Next atau probe native sungguhan.
- Review inline terhadap diff, jalur prepare/verify/start, validasi path melalui descriptor, dan guard data eksklusi. `node --check` pada dua berkas CJS serta `git diff --check` scoped lulus. Tidak ada subagen/review independen.

Log TAP ada di `.superpowers/sdd/2026-11-21-marketing-backlog-resume/`. Tidak ada perubahan pada mirror lama, trial B18, akun gateway, provider, database, atau scheduler; tidak ada commit/deploy.
