# Midtrans gateway — local verification / operator handoff

Status: LOCAL verification with concerns; **not production/provider/browser approval**.

Tasks1–5 LOCAL accepted. Task6 corrects standalone read-only collector and adds actual isolated dummy SQL-to-JS current-state replay. Detailed commands, evidence, failures and snapshot-relative review packages: `.superpowers/sdd/2026-11-13-midtrans-gateway/task-6-report.md`.

Evidence tiers:
- Source/offline mocks: canonical transport/orchestration/UI/security/Duitku regressions and SQL-derived replay. No provider traffic.
- Actual isolated PG17.12: checkout, settlement, actual `psql -f apply.sql`, effective roles/ACL, real contention, rollback failpoints and protected definitions. Local postgres SUPERUSER differs from production PG17.6 NOSUPERUSER BYPASSRLS.
- Authenticated browser: NOT RUN.
- Genuine provider Sandbox lifecycle/account ownership/rotation/session closure/token recovery: NOT RUN.
- Production/staging migration, activation, deploy: NOT AUTHORIZED / NOT RUN.

Collector now raises on missing/extraneous scoped objects or security/definition drift rather than printing false and succeeding. Actual negative fixture transactions roll back; positive collector runs READ ONLY without installing helpers. Fix round1 freezes exact protected/owned inventory, every protected-name overload, and owned-v2 namespaces; unrelated public tables/functions/aggregates are excluded consistently before definition inspection. No regeneration against production. Fresh actual unrelated-object positives and scoped drift negatives pass; structured expected-section hashes/inventory retained in `task-6-fix1-collector-inventory.json`.

Original Task6 full suite remained non-green; historical 104 failures and additional accepted Task5 owner-projection harness incompatibilities were recorded without silencing tests. Subsequent Task5 follow-up belongs to separate writer/report. Task6 fix round1 focused replay/validation/resolver/cards suite passes80/80; no new global suite/typecheck run. Coordinator owns final combined results and independent review. Original exact name/file/reason comparison remains historical evidence.

Operator: follow `supabase/drafts/midtrans-gateway/README.md`. Accounts/activation remain closed by default. No dummy acceptance flags. Prepared cancellation retains honest review/held reservation without whole-session proof. Ordinary manual retained; missing legacy manual modular RPC remains explicit unavailable/review. No new backfill/role/grant repair. Historical59 records and existing production patches untouched.

Remaining gates: coordinator independent whole-feature review and direct review; separate scoped migration/provider/browser permissions; genuine Sandbox modular/expert/complete/upgrade lifecycle and replay/revisit; explicit admin placement and exact learner rights; platform-role parity; deployment acceptance. Broader LMS/marketing/BNSP and AI G09–G17 remain unimplemented.
