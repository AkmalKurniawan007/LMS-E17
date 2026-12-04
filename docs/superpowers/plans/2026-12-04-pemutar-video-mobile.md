# Rencana pemutar video di HP

> Gunakan `subagent-driven-development` dan tes merah → hijau.

**Tujuan:** Judul di atas pemutar dan deskripsi yang bisa dibuka di HP.
**Desain:** `docs/superpowers/specs/2026-12-04-pemutar-video-mobile-design.md`.
**Teknis:** Responsif dengan breakpoint yang sudah dipakai ClassVideoPlayer (`lg`), satu pemutar, dan kontrol semantik yang bisa dipakai dengan keyboard. Desktop tetap sama; tidak ada dependensi atau perubahan akses.

## Satu tugas
- [ ] Tambahkan tes perilaku deskripsi (awal ringkas, buka/tutup, pendek/kosong tidak perlu tombol, ganti pelajaran kembali ringkas). Pakai harness di `tests/class-player-access-status.test.cjs`, jangan bangun harness kedua. Tunjukkan tes gagal sebelum edit TSX.
- [ ] Implementasi di `src/app/[locale]/(marketing)/kelas/[programId]/ClientPage.tsx` dengan label lokal di `src/messages/id.json` dan `src/messages/en.json` pada `ClassPlayer` bila belum ada. Jaga urutan HP: judul, video, deskripsi, Status Akses, daftar pelajaran; desktop video terlebih dahulu, deskripsi penuh. Gunakan gaya yang sama.
- [ ] Jalankan tes UI, `tests/marketing-learning-access.test.cjs`, dan `tests/video-access-duration-readers.test.cjs` dengan lingkungan bersih. Periksa diff, EOL, satu pemutar, fokus/keyboard dan jalur gaya desktop. Uji browser viewport HP dan desktop bila browser yang ada dapat dijalankan tanpa instalasi maupun akses akun. Catat yang tidak diuji.
- [ ] Koordinator memeriksa diff, mengulang tes, lalu commit dan push `rilis-vercel` jika aman.
