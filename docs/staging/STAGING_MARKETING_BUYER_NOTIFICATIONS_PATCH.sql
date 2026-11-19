-- ====================================================================
-- DRAFT SQL: STAGING_MARKETING_BUYER_NOTIFICATIONS_PATCH.sql
-- Status: DRAFT ONLY - NOT APPLIED TO DATABASE
-- Schema: public.in_app_notifications
--
-- TARGET SCHEMA REALITY:
--   Columns: id uuid, user_id uuid, title varchar, message text,
--            action_url text, is_read bool, created_at timestamptz.
--   Note: NO 'type' column exists in public.in_app_notifications.
--
-- PURPOSE:
-- 1. Eliminate broad table-level privileges (all 8 PG17 privileges)
--    granted to anon and authenticated by Supabase default tableACL.
-- 2. Drop 4 legacy permissive policies that checked app_is_lms_member(),
--    which improperly locked out buyers with role=NULL and allowed
--    any LMS member to insert/forge notifications.
-- 3. Grant narrow column-level rights:
--    - authenticated: SELECT (id, user_id, title, message, action_url, is_read, created_at)
--    - authenticated: UPDATE (is_read) ONLY
--    - authenticated: DELETE (own notifications)
--    - authenticated: NO table INSERT privilege (prevents forged notifications)
--    - service_role: full maintenance rights (bypassrls=true)
-- 4. Enforce strict owner-scoped RLS policies (user_id = auth.uid())
--    with optional canonical admin oversight (app_my_role() = 'admin').
-- 5. Preserve service inserts from LMS background jobs and payment confirmation.
-- ====================================================================

BEGIN;

-- --------------------------------------------------------------------
-- 1. REVOKE BROAD DEFAULT TABLE PRIVILEGES
-- --------------------------------------------------------------------
REVOKE ALL ON TABLE public.in_app_notifications FROM PUBLIC;
REVOKE ALL ON TABLE public.in_app_notifications FROM anon;
REVOKE ALL ON TABLE public.in_app_notifications FROM authenticated;

-- --------------------------------------------------------------------
-- 2. GRANT NARROW PRIVILEGES TO AUTHENTICATED
-- --------------------------------------------------------------------
-- Read access: strictly to existing schema columns (NO 'type' column)
GRANT SELECT (id, user_id, title, message, action_url, is_read, created_at)
ON TABLE public.in_app_notifications
TO authenticated;

-- Update access: strictly restricted to 'is_read' flag
GRANT UPDATE (is_read)
ON TABLE public.in_app_notifications
TO authenticated;

-- Delete access: allowed for notification dismissal
GRANT DELETE
ON TABLE public.in_app_notifications
TO authenticated;

-- Service role retains full maintenance capabilities for background jobs
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.in_app_notifications
TO service_role;

-- --------------------------------------------------------------------
-- 3. DROP LEGACY BROAD APP_IS_LMS_MEMBER POLICIES
-- --------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow select for authenticated users" ON public.in_app_notifications;
DROP POLICY IF EXISTS "Allow insert for authenticated users" ON public.in_app_notifications;
DROP POLICY IF EXISTS "Allow update for authenticated users" ON public.in_app_notifications;
DROP POLICY IF EXISTS "Allow delete for authenticated users" ON public.in_app_notifications;

-- --------------------------------------------------------------------
-- 4. ENABLE & FORCE ROW LEVEL SECURITY
-- --------------------------------------------------------------------
ALTER TABLE public.in_app_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.in_app_notifications FORCE ROW LEVEL SECURITY;

-- --------------------------------------------------------------------
-- 5. CREATE NARROW OWNER-BOUND POLICIES
-- --------------------------------------------------------------------

-- Policy: Own recipient SELECT (buyer + student can only see notifications where user_id = auth.uid())
-- Staff canonical admin can view for customer support / audit
CREATE POLICY "notifications_owner_select"
ON public.in_app_notifications
FOR SELECT
TO authenticated
USING (
  user_id = auth.uid()
  OR (SELECT public.app_my_role() = 'admin')
);

-- Policy: Own recipient UPDATE (only recipient can change is_read status)
CREATE POLICY "notifications_owner_update_is_read"
ON public.in_app_notifications
FOR UPDATE
TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

-- Policy: Own recipient DELETE
CREATE POLICY "notifications_owner_delete"
ON public.in_app_notifications
FOR DELETE
TO authenticated
USING (
  user_id = auth.uid()
  OR (SELECT public.app_my_role() = 'admin')
);

-- Policy: INSERT strictly guarded (authenticated regular users cannot insert; admin only)
-- Service_role bypasses RLS in Postgres, allowing webhook/worker notifications
CREATE POLICY "notifications_admin_insert"
ON public.in_app_notifications
FOR INSERT
TO authenticated
WITH CHECK (
  (SELECT public.app_my_role() = 'admin')
);

-- --------------------------------------------------------------------
-- 6. AUDIT / VERIFICATION NOTICE
-- --------------------------------------------------------------------
-- Static tests must NOT claim effective privileges runtime before
-- this patch is formally applied to the staging database.
-- NO business data cleanup or row deletion performed.

COMMIT;
