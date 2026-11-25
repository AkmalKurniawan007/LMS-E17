# B22 — Pra-regresi lokal

B21 selesai secara lokal; B19 masih terbuka. Hasil ini belum menutup B22, tidak memperbaiki harness historis, dan bukan uji browser, DB, atau Midtrans.

Jalankan dari root repo dengan environment kosong dan penjaga fetch. TAP tersimpan di `.superpowers/sdd/2026-11-21-marketing-backlog-resume/`.

```bash
guard=./.superpowers/sdd/2026-11-20-midtrans-closure/task2d2-main-no-fetch.mjs
env -i PATH=/usr/bin:/bin HOME=/nonexistent timeout 125s node --import "$guard" --test --test-concurrency=2 \
  tests/{admin-order-confirmation-ui,marketing-security,module-landing-flow,order-revocation-provenance,tier-fail-closed-security}.test.cjs
env -i PATH=/usr/bin:/bin HOME=/nonexistent timeout 125s node --import "$guard" --test --test-concurrency=2 \
  tests/{checkout-write-security,modular-checkout-integration,midtrans-owner-projection,midtrans-closure-ui,midtrans-learning-rights,midtrans-webhook-security,midtrans-closure-transport,midtrans-reconcile-sweep,chat-access-isolation,chat-history-navigation,chat-membership-mutation-security}.test.cjs
```

| Bukti | Hasil |
|---|---|
| `b22-precheck-b10-comparison.tap` | Exit 1: 225 tes, 123 lulus, 102 catatan gagal (85 leaf dan 17 parent), sama dengan run B10. |
| `b22-precheck-failure-comparison.txt` | Multiset nama file, judul tes, dan jenis kegagalan sama: 0 catatan baru, 0 yang hilang. Ini tidak membuktikan setiap penyebab kegagalan identik. |
| `b22-precheck-scoped.tap` | Exit 0: 362/362 lulus, tanpa skip. |

Tidak ada `NETWORK_ATTEMPT_BLOCKED` pada kedua TAP. Catatan gagal bukan hitungan bug unik. Utang harness lama dan penerimaan B19 masih perlu dibawa ke regresi akhir. B22 tidak ditandai selesai di workbook.
