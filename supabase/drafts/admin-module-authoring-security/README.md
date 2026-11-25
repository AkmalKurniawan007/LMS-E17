# Admin module authoring boundary

**Applied to production project `qkvjkcakxwiwmevgrgku` as `20261113150102_admin_module_authoring_security_v1`, with explicit user authorization.** Five APIs, unchanged table security/integrity, schema-cache recognition and anonymous denial are verified. Authenticated browser lifecycle acceptance remains pending; staging is untouched. See `docs/audit/2026-11-13-production-security-migration-results.md`. Do not replay merely because the retained source header says DRAFT.

The existing admin UI/exported Server Actions are unchanged; the session action implementation now calls five authenticated, canonical-admin-only RPCs rather than relying on unavailable module table privileges.

## Operator deployment order (requires separate authorization)

1. Back up the database and record the existing functions, module/lesson table definitions, constraints, triggers, policies, table/column ACLs, and owners. Review the actual database baseline against `01_apply.sql` and the canonical Phase3 foundation. Never replay the foundation bundle to fix this issue.
2. Review/apply **only `01_apply.sql`** as the authorized `postgres` SQL operator. It is one transaction. Unknown PostgreSQL version, owner/FORCE-RLS bypass, schema/default/constraint/ACL/publication-guard baseline must fail closed, not be repaired by widening privileges. If preflight fails, investigate with the operator; do not disable RLS, bypass the guard, or grant authenticated/service mutation privileges.
3. Run `02_verify_read_only.sql`. Compare operator-recorded before/after metadata. The apply script itself snapshots and checks table ACLs, column metadata/ACLs, RLS, ownership, policies, constraints, and triggers within the transaction.
4. Have the authorized operator refresh the PostgREST schema cache through the normal Supabase procedure (for example an authorized `NOTIFY pgrst, 'reload schema'`). Deploy the application action change only after APIs are available. Missing function/schema-cache errors return **“Admin module database patch required”**, not a table-GRANT recommendation.
5. Perform live admin create/list/edit/publish/archive acceptance for modules and lessons using the UI, plus forbidden-role/private-video checks. This repository's tests are not browser acceptance. Creation at 150000 IDR is covered in the isolated fixture, not a live program.

Rollback: preserve the backup/previous RPC definitions. Roll back application and restore/revoke these five dedicated APIs using an operator-reviewed change. Do not restore broad table mutation grants. The old direct-table application path will again encounter the original ACL failure; plan the rollback accordingly. No rollback/deployment is run by these scripts automatically.

## API/security contract

- `admin_list_course_modules_v1(uuid)` returns JSONB modules, each with `lessons`, ordered by sort then ID; explicit fields include private video URLs **only after canonical admin authorization**.
- `admin_save_course_module_v1(uuid,uuid,text,text,bigint,integer,boolean)` accepts nullable module ID: NULL creates, non-NULL updates only within the supplied program.
- `admin_archive_course_module_v1(uuid,uuid)` only sets `is_published=false`.
- `admin_save_course_module_lesson_v1(uuid,uuid,uuid,text,text,text,integer,boolean)` accepts nullable lesson ID: NULL creates, non-NULL updates only within the supplied module/program.
- `admin_archive_course_module_lesson_v1(uuid,uuid,uuid)` only sets `is_published=false`.

Every RPC is `SECURITY DEFINER`, owner `postgres`, `search_path=''`, and checks `auth.uid()` plus `public.app_is_admin()` before resource/payload access. EXECUTE is revoked from PUBLIC/anon/service_role and granted only to authenticated (owner retains inherent privileges but must still present canonical admin identity). No caller-supplied role/user identity or bypass flag exists. Table ACL/RLS/FORCE/guard remain unchanged. Owner must actually bypass FORCE RLS; scripts never disable it to make authoring work.

New-save validation is repeated in PostgreSQL: trimmed title 1–255 UTF-16 units, nullable description up to 5000 UTF-16 units, price 1–1000000000, sort 0–1000000, nonnull publication boolean, nullable HTTP(S) video up to 2048 UTF-16 units with no credential authority/backslash/control/whitespace, valid IPv6 literal and bounded numeric port. Supplementary-plane characters count as two units, matching JavaScript `.length`; 127 emoji fit a title and 128 do not. Numeric IPv4 hosts must be conventional four-part decimal addresses with valid octets; ambiguous octal/hex and invalid numeric hosts are rejected. The SQL URL grammar intentionally rejects some exotic/Unicode host spellings accepted by browser URL normalization; use a conventional ASCII/punycode hostname or IPv6 literal. JS validators remain unchanged for feedback. No hard deletion/reparenting, new entitlements, media upload, checkout grants, or canonical foundation changes.

Receipt validation is deliberately separate from new-save limits. Existing schema-valid rows remain listable/archivable, including zero or MAX_SAFE_INTEGER prices, long legacy text, negative integer sort positions, and legacy URL text. IDs, parent scope, timestamps, types, int32 sorts and safe-integer nonnegative persisted prices are still checked; this does not relax new authoring inputs or database constraints.

Parent module row locks precede lesson locks and serialize lesson saves/archive with module publication changes. The original invoker lesson publication trigger remains active. Archiving a module does not rewrite lesson/history rows; existing child publication flags are preserved, while normal learner access continues to require a published parent. A later attempt to publish/edit a published child under a draft parent remains blocked by the original trigger.

## Repeatable authorized local test

Requires the **already coordinator-created** local container; the runner will not create/replace/remove containers or connect anywhere else:

```bash
bash supabase/drafts/admin-module-authoring-security/run-local.sh --local-dummy-only
```

The exact repeated command is the same. It creates an idempotent minimal local fixture, applies the patch, verifies catalogs, runs effective-role lifecycle/denial tests inside a rolled-back transaction, and proves an unknown RLS baseline is rejected/rolled back. It performs **no DROP/TRUNCATE/schema reset**. Fixture seeds only dummy users/programs using fixed IDs. Do not point these files at any non-dummy database.

Pinned identity/isolation:

- Container name: `e17-module-authoring-pg`
- Container ID: `bd2ff3ee15966a43bfc388c988cf39a3038f96accb317fe14a251fd4687b2cab`
- Image: `docker.io/library/postgres:17`; image ID `140936e8665d5274aa58df31b722693b4b451c541bb0f1a263a345d424bfacb4`
- Database/user: `e17_module_authoring` / `postgres`; PostgreSQL 17 (observed 17.12)
- Network `none`, no published ports, exact reviewed creation argv, no externally supplied volume/mount flags.
- **Correction to the initial “no mounts” brief:** the image automatically declares one anonymous `type=volume` mount at `/var/lib/postgresql/data`. The coordinator explicitly approved this single image data volume. The runner rejects bind/tmpfs mounts, additional volumes, other destinations, changed creation argv/image/container, ports or networking. It does not retrieve/dump container environment or credentials.

Node tests are offline by default and never depend on Podman or reset/drop any schemas:

```bash
node --test tests/admin-module-authoring-runtime.test.cjs tests/admin-module-authoring-sql.test.cjs tests/module-commerce-server.test.cjs tests/module-commerce-ui.test.cjs tests/marketing-learning-access.test.cjs tests/marketing-video-projection.test.cjs
```

The optional Node engine entry is gated behind explicit `RUN_ADMIN_MODULE_LOCAL_PG=1`; it calls the same pinned runner and never uses URL/environment credential fallback. Prefer the explicit shell runner above for a clear DB-testing boundary.

## Limits

The fixture mirrors the production module/lesson shape, role helper, ACL/RLS/FORCE and original guard, not the entire production schema or checkout gateway. Catalog snapshot assertions protect existing module-attached triggers/constraints/policies; other canonical tables/bundles are not edited. Multi-session lock races, browser/UI interaction, production PostgREST schema-cache behavior, and live canonical helper deployment still require independent review/acceptance. Coordinator runs full-suite/typecheck and fresh local reruns separately.
