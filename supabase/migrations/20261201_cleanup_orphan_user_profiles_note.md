Applied 2026-12-01 as migration `cleanup_orphan_user_profiles_20261201` (data-only, user-approved).
Removed 3 orphan public.users rows (no references) and replaced the email of 1 orphan row that
still owns a Sandbox order/intent/invoice with `orphan+<id>@deleted.invalid`. Result: 0 emails blocked
for signup; 1 orphan row remains intentionally (payment history). Cause: auth users deleted directly
in the Supabase dashboard. Do not delete auth users directly; deactivate instead.
