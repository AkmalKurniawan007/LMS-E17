# Arsip SQL lama (jangan dijalankan)

Dipindahkan pada 26 Nov 2026 supaya Supabase CLI tidak membaca file tanpa timestamp
sebagai migrasi. Isinya sudah tergantikan oleh migrasi bertimestamp di
`supabase/migrations/` dan sebagian versinya berbeda dari skema produksi.

| File | Asal |
|---|---|
| `marketing_backend.sql` | `supabase/migrations/` |
| `payment_accounts_and_proofs.sql` | `supabase/migrations/` |
| `video_access.sql` | `supabase/migrations/` |
| `create_video_access.sql` | `supabase/` (versi lain dari `video_access.sql`) |
| `payment_accounts.sql` | `supabase/` (versi lain dari `payment_accounts_and_proofs.sql`) |
| `payment_bucket.sql` | `supabase/` |
| `clean_marketing_claims.sql` | `supabase/` |
| `markdown.sql` | `supabase/` (catatan skema lama) |

Untuk acuan skema saat ini pakai `supabase/e17.sql` atau ekspor di
`docs/database-exports/`.
