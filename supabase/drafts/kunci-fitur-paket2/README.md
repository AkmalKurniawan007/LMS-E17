# Kunci fitur Paket 2 (draf SQL, OFFLINE)

Belum diterapkan ke database mana pun. Tidak boleh dijalankan sebelum review independen dan izin pengguna.

- `01_apply.sql`: precheck (MD5, atribut, ACL, teks kebijakan; drift = exception tanpa perubahan), body baru `app_can_submit_task_v1` (semua tugas butuh tier efektif Paket 3), helper `app_can_write_portfolio_v1(uuid)`, kebijakan INSERT/UPDATE `portfolio_projects`, postcheck.
- `02_rollback.sql`: kembali ke body (MD5 `cc2d867b…aee`) dan kebijakan baseline; helper dihapus; precheck menolak drift. Tidak mengubah data. Kebijakan UPDATE dibuat ulang (DROP+CREATE) karena WITH CHECK eksplisit tidak bisa dihapus lewat ALTER.
- `local-fixture.sql`, `local-cases.sql`, `local-red.sql`, `local-drift.sh`: data sintetis dan kasus uji.
- `run-isolated.sh [red|green|drift|catalog]`: PostgreSQL 17 sementara di Podman (`--pull=never --network=none --http-proxy=false`), hanya soket.

Hasil bukti: `.superpowers/sdd/2026-12-02-kunci-fitur-paket2/task-1-report.md`.
Urutan rilis: database dulu, lalu aplikasi (Task 2).
