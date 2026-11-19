# Admin module authoring: safe database boundary

User chose fixing admin module creation in parallel with data-security batch1 and explicitly requested OpenAI/ChatGPT for all coding in this Pi session. No global Pi/provider/profile configuration changes. All implementation uses OpenAI; current nine-router coder must hand off before main touches its files. Separate tasks, SQL directories and isolated local DB containers prevent shared writes. Container safety ruling: the image's single automatically created volume at /var/lib/postgresql/data is allowed; no host bind mounts, extra volumes, published ports or external networking. Runner validates this rather than incorrectly rejecting the image's own volume.

## Root cause
Current session-client module-actions.ts directly SELECT/INSERT/UPDATEs course_modules/course_module_lessons. Production grants permit service_role table SELECT only and no authenticated table-level read/write; FORCE RLS=true. Existing admin RLS does not confer SQL privileges. Safe metadata column grants do not allow mutations or private lesson SELECT. App guard is correct but cannot bypass ACL.

## Approach (coordinator technical choice)
Use narrow authenticated admin-only SECURITY DEFINER RPCs owned by postgres, with SET search_path='', fresh auth.uid + canonical public.app_is_admin check on EVERY call. Do not grant table mutation privileges to authenticated or service_role, and do not expose private video_url to browser SQL. Reject service without user context and noncanonical roles. A guarded server service read plus broad service mutation grant would enlarge the canonical gateway privilege boundary; blanket GRANT ALL is rejected.

## Scope
Preserve current UI and exported Server Action interfaces. Fix list/create/update/publish/soft-archive modules AND lessons since all share the same broken ACL contract. Keep payload validators and strict auth/receipt handling, route revalidation and scoped parent-child checks. No hard delete/reparenting, price quote or payment implementation changes. No media upload feature or general UI refactor.

## RPC interfaces
All in public, explicit return JSONB containing current full row for saves/archive and array of modules with lessons for list (matching existing AdminModuleWithLessons). Expected function names:
- admin_list_course_modules_v1(p_program_id uuid)
- admin_save_course_module_v1(p_program_id uuid,p_module_id uuid,p_title text,p_description text,p_price_idr bigint,p_sort_order integer,p_is_published boolean). p_module_id=NULL means create, nonnull must update matching program row only.
- admin_archive_course_module_v1(p_program_id uuid,p_module_id uuid)
- admin_save_course_module_lesson_v1(p_program_id uuid,p_module_id uuid,p_lesson_id uuid,p_title text,p_description text,p_video_url text,p_sort_order integer,p_is_published boolean). p_lesson_id=NULL=create, otherwise scoped update only.
- admin_archive_course_module_lesson_v1(p_program_id uuid,p_module_id uuid,p_lesson_id uuid)
Do not use dynamic SQL. Explicit projections avoid future private-column serialization. No client-supplied userId/role or bypass option. Default PUBLIC execute must be revoked atomically before COMMIT; grant EXECUTE only authenticated (SQL editor owner remains authorized at privilege level but still requires canonical JWT for operation). Set owner postgres; no service-only JWT access. Report if owner cannot bypass FORCE RLS rather than disabling it.

## Validation/integrity
DB guard BEFORE payload/resource lookup (nonadmin learns no private existence). Nonnull parent IDs; canonical FK-bound program/module/lesson. Title trim1..255; description trim/null max5000; price integer1..1000000000; sort integer0..1000000; publication bool nonnull. Video nullable/blank-normalized, max2048, absolute HTTP(S), no credential userinfo; no script/data protocol. JS validators retained as user feedback; DB validates independently for direct RPC calls. Preserve installed unique sort constraints and publication guard; give clear errors on duplicates/parent mismatch/draft-parent publish. Archive only unpublishes, preserves purchase/history rows. Update locks/scopes row; creation parent locked appropriately to serialize parent publication races without locking private nonexistent rows before auth. Existing canonical guards must remain active and effective; preflight assert actual module schema/constraints/publication trigger rather than silently assuming.

## Delivery
NEW draft directory supabase/drafts/admin-module-authoring-security/ with 01_apply.sql atomic transaction, read-only verify script, local fixture/regression runner, README deploy order/backup/permissions. Do not modify old Phase3 bundle or production schema during development. Runtime code calling missing RPC should show actionable generic 'admin module database patch required' on undefined-routine/schema-cache errors, not suggest privilege widening. No SQL automatically executed outside specifically authorized local dummy container.

## Tests/acceptance
TDD runtime test with mock table ACL denies direct module/lesson writes/reads even for admin, but implemented RPC simulates explicit guard/return. Fresh admin CRUD/list works through .rpc; unauth,buyerNULL,siswa,mentor,metadata-role spoof and auth/role error+data cannot invoke it. Preserve invalid inputs/no writes, composite-scope mismatches, strict mutation receipt/data identity checks.
Run real PostgreSQL17 dummy fixture with effective SET ROLE/JWT. Admin creates program module150000IDR + lesson, edits,publishes,lists,archives,reloads successfully. Buyer/mentor/anon/service-without-user cannot call/read private data or write tables. Direct authenticated table insert/update remains denied including admin JWT. Direct RPC bad inputs/parent mismatch/duplicate sort rejected atomically; title/price bounds, hostile search_path, publication-trigger logic, no reparenting/hard deletion. Check module/lesson ACL/RLS/FORCE and canonical triggers unchanged after patch. Capture actual SQL compile/error outputs.
Run existing relevant module-commerce/server/ui/video tests; only migrate mock contracts genuinely changed by RPC interface, not weaken auth tests. Full suite/typecheck coordinator. Browser E2E unavailable; do not label backend fixture tests as real admin UI acceptance.

## Non-goals
No production migration application, no deploy/commit/push/config changes, no Midtrans/checkout/entitlement redesign, no broad module/grant table privileges. Data-security batch1 is separate and cannot be edited by this worker. Production permission error persists until authorized SQL+application deployment and live acceptance.
