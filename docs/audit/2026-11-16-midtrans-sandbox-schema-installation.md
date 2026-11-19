# Midtrans Sandbox — guarded production schema installation

## Status

**Schema installed and scoped native verification passed. Sandbox checkout NOT activated. Setup of credentials/runtime/public notification URL remains in progress.**

User explicitly selected production project `qkvjkcakxwiwmevgrgku` after the staging project was inaccessible. Authorization was for guarded Sandbox SQL/config/notification preparation, not real-money transactions, public Sandbox purchases, test settlement/placement, deployment or unrelated security rewrites.

## Actual native operation

- Main used the configured genuine Supabase MCP `apply_migration` capability, not DDL through `execute_sql` or HTTP substitutes.
- Migration: `midtrans_sandbox_schema_v2`, native-generated version **`20261116022713`**.
- Payload: **350,778 bytes**, SHA256 `474d63f75fe564d85d93be037adb6d21397671c4fa0f7df50e84a34f61b58a30`.
- Exact reviewed 00–04 SQL preserved. Thin client-side framing added transaction-local 5s lock timeout, 60s statement timeout, and PostgREST schema reload notification. Full native preflight remained in the atomic payload.
- Main approval bound genuine current tool/operator/source/payload/read-only snapshot hashes. Durable exclusive pre-dispatch attempt/result receipts retained. **One dispatch; no retry.** Native response: `native_success` (that response alone was not treated as verification).
- Original498 accepted feature files were checked unchanged before native execution; workers did not execute native operations.

## Verification actually executed

1. Corrected native read-only snapshot: catalog comparison passed, gateway accounts/activation empty. Five supplemental function attribute/privilege observations were queried separately; expected values were not substituted into actual observations. Metadata calls were separate transactions, not an atomic shared snapshot.
2. Fresh metadata snapshot within apply matched the approved hash before dispatch. Before that, all27 existing scoped table digests matched the first native snapshot.
3. After installation, frozen `05_verify_read_only.sql` completed successfully against production. Its assertions cover exact protected/owned public inventory, definitions, owners, ACL/effective privileges, RLS/FORCE, constraints, indexes, policies and guards, schema/default privilege context and ordinary-role attributes/membership. Protected scope: **41 tables and65 functions**, not the entire LMS database. All protected legacy v1 definitions remain as expected.
4. Separate Main read-only reconciliation projected **every original column on all27 original scoped tables** and compared complete row counts/digests with the approved pre-install snapshot: **zero differences**. Projection intentionally excludes newly added schema columns; comparing unprojected row JSON would conflate schema additions with changed historical data.
5. All **14 newly created scoped tables have zero rows**. Gateway accounts and activation remain empty. Original users41, enrollments59 and orders10 remain unchanged in the approved/reconciled snapshot.
6. Native migration history contains exactly one matching migration/version. Reconciliation role was NOSUPERUSER/BYPASSRLS `supabase_read_only_user`, transaction read-only on, so scoped row visibility was not merely RLS-hidden emptiness.

## Implementation and review attribution

Combo coder implemented the three-file offline operator and two bounded correction rounds. Independent combo review closed durability I3, state/interface M1/M2, real-shaped metadata adapter I4 and M3 coverage. Main reviewed diffs and independently ran **27/27 focused tests plus three syntax checks**, then controlled the real read-only/native installation/reconciliation operations. Main's only additions for this stage outside reports/ledger were operational evidence and a read-only original-column reconciliation script; Main made no runtime feature corrections in this setup stage.

Minor M4 remains: a test comment says seven function fields, but the fixture and frozen collector correctly use six. No runtime impact; frozen reviewed source retained through dispatch. Filesystem ordering tests do not establish physical power-loss guarantees.

## Not done / not certified

- No gateway account or activation row, provider transaction, settlement, class placement or customer edit was created.
- Private keys are user-reported saved outside the repository; they have **not yet been validated** by reviewed tooling and were not exposed to workers/model context.
- Official private cloudflared download/version/checksum was verified; no tunnel started.
- No isolated application runtime or public HTTPS notification endpoint yet; Dashboard notification URL not configured.
- No actual authenticated buyer/browser/payment lifecycle acceptance. Native effective-grant checks are not full runtime-role/browser acceptance or certification of old LMS/chat isolation. Known broader legacy-policy concerns remain outside this migration.
- No build/deploy/commit. Historical broad-suite104 failure records remain debt; no full-suite-green claim.

## Evidence

Root: `.superpowers/sdd/2026-11-15-midtrans-sandbox-setup/`

- `task-1-independent-rereview2.md`
- `coordinator-task-1-fix2-verification.json` and `*-0.txt` through `*-3.txt`
- `coordinator-task-1-fix2-integrity.json`
- `coordinator-native-readiness-corrected.json`
- `main-schema-approval.json`
- `native-operator/{source.json,submitted.sql,attempt.json,result.json}`
- `coordinator-native-schema-apply.txt`
- `coordinator-native-schema-verify.txt`
- `coordinator-native-schema-reconciliation.{sql,json}`
- `coordinator-native-postinstall.mjs`
