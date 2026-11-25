# B10 — Triage kegagalan historis marketing

**Status: selesai untuk triage.** Ini bukan penutupan bug atau kelulusan seluruh suite. Acuan: `docs/perencanaan/Backlog_Web_Marketing_2026-11-19.xlsx`, tugas B10, dan 104 catatan historis dalam `.superpowers/sdd/2026-11-13-midtrans-gateway/task-6-failure-comparison.json` (`historical`). Workbook acuan tidak ditimpa.

## Reproduksi

Lima file disebut secara eksplisit, memakai fake/VM yang diperiksa, environment kosong dan penjaga fetch. Tidak ada browser, native suite, kredensial, atau DB.

```bash
env -i PATH=/usr/bin:/bin HOME=/nonexistent node \
  --import ./.superpowers/sdd/2026-11-20-midtrans-closure/task2d2-main-no-fetch.mjs \
  --test --test-concurrency=2 \
  tests/{admin-order-confirmation-ui,marketing-security,module-landing-flow,order-revocation-provenance,tier-fail-closed-security}.test.cjs
```

Hasil exit 1 yang diharapkan: **225 tes, 123 lulus, 102 catatan gagal** (85 leaf, 17 parent), nol hit penjaga fetch. Bukti: `.superpowers/sdd/2026-11-21-marketing-backlog-resume/b10-current.tap`. Perbandingan multiset `(nama file, judul subtes, parent/leaf)` terhadap baseline menemukan nol nama kegagalan baru dan tepat dua catatan baseline yang tidak gagal lagi. Judul sama tidak selalu berarti penyebab sama.

| Suite (`tests/*.test.cjs`) | Historis leaf + parent | Sekarang leaf + parent | Klasifikasi dan pemilik usulan |
|---|---:|---:|---|
| `admin-order-confirmation-ui` | 20 + 5 | 20 + 5 | Marketing/admin orders — harness VM memblokir `MidtransAdminPanel` sebelum assertion perilaku. QA UI/admin; lengkapi harness yang tetap fail-closed, jangan mengganti dengan mock permisif. |
| `marketing-security` | 11 + 3 | 11 + 3 | Marketing/checkout security — assertion status/proof/cancel terhenti di respons login/otorisasi atau positive path tidak terpenuhi. Kontrak sesi/mock perlu dicek; perilaku produksi belum terverifikasi dari tes ini. QA checkout/security (B13/B15 untuk kontrak aktif). |
| `module-landing-flow` | 4 + 2 | 3 + 1 | Marketing/modular landing — tiga leaf tidak bisa memuat alias `checkout/actions`. Satu leaf teks Duitku dan satu parent tidak lagi gagal; jalur Duitku memang sudah dihapus. QA UI/modular; jangan membawa kasus pembayaran Duitku kembali. |
| `order-revocation-provenance` | 45 + 7 | 45 + 7 | Marketing/admin dan provenance learning — VM eksplisit menolak `sensitive-read-auth.server`; assertion revokasi tidak menguji jalur yang dimaksud hingga fixture otorisasi mendukungnya. QA admin/learning (B15). |
| `tier-fail-closed-security` | 6 + 1 | 6 + 1 | Lintas LMS/marketing, bukan bukti enam bug buyer UI. Bagian gagal menguji `updateOrderStatus`; VM mencatat impor `sensitive-read-auth.server` yang tidak dikenali. QA otoritas LMS/admin (B15). |

Parent adalah ringkasan kegagalan anak dan tidak dihitung lagi sebagai bug. Tidak ada bukti cukup untuk menyatakan salah satu dari 85 leaf sebagai bug runtime produksi. Utang harness lintas LMS dipisahkan dari pekerjaan UI buyer. B11 adalah isu terpisah: tes owner projection dapat lolos walaupun mock `isEnrollmentTier` hilang dan UI jatuh ke `catch`; rujukan `.superpowers/sdd/2026-11-16-midtrans-credential-compatibility/task-1-independent-review1.md` (Minor M1). Perbaikan B11 tidak perlu mengubah lima suite B10 atau melonggarkan otorisasi produksi.
