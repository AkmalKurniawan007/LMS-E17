-- Applied to the shared Supabase database as migration 20261201144117 (video_access_acl_v1) on 2026-12-01.
-- Source: supabase/drafts/video-access-acl/01_apply.sql (header comments trimmed when applied). Rollback: supabase/drafts/video-access-acl/02_rollback.sql.
-- REVIEW ONLY (C7a): make the table ACL of public.video_access match its RLS intent. NOT applied anywhere.
-- Production fact: RLS on (not forced), one policy "Users can read own video access" (SELECT, auth.uid() = user_id),
-- but anon and authenticated hold arwdDxtm. RLS already blocks row-level INSERT/UPDATE/DELETE (no such policy), but
-- TRUNCATE, REFERENCES and TRIGGER are NOT covered by RLS: any logged-in user could TRUNCATE the table.
-- After this: authenticated keeps SELECT only (rows still filtered by RLS); anon keeps nothing (its SELECT only ever
-- matched zero rows because auth.uid() is NULL). service_role / postgres are untouched.
-- Writers in src/ all use the admin (service-role) client or SECURITY DEFINER SQL functions; see report.md.
-- Apply as postgres: psql -X -v ON_ERROR_STOP=1 -f 01_apply.sql
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.video_access IN ACCESS EXCLUSIVE MODE;

DO $precheck$
DECLARE k record;
BEGIN
  SELECT c.relkind, c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) AS owner INTO k
  FROM pg_class c WHERE c.oid = to_regclass('public.video_access');
  IF k.relkind IS DISTINCT FROM 'r' OR NOT k.relrowsecurity OR k.relforcerowsecurity OR k.owner <> 'postgres' THEN
    RAISE EXCEPTION 'C7a precheck: video_access missing, not RLS-enabled, forced, or not owned by postgres';
  END IF;
  IF (SELECT array_agg(policyname || ':' || cmd || ':' || coalesce(qual, '') ORDER BY policyname) FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'video_access')
     IS DISTINCT FROM ARRAY['Users can read own video access:SELECT:(auth.uid() = user_id)'] THEN
    RAISE EXCEPTION 'C7a precheck: video_access policy drift';
  END IF;
  IF EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.video_access'::regclass AND attacl IS NOT NULL) THEN
    RAISE EXCEPTION 'C7a precheck: unexpected column-level ACL';
  END IF;
  IF (SELECT array_agg(g.rolname || ':' || a.privilege_type || ':' || a.is_grantable ORDER BY g.rolname, a.privilege_type)
      FROM pg_class c, aclexplode(c.relacl) a JOIN pg_roles g ON g.oid = a.grantee
      WHERE c.oid = 'public.video_access'::regclass AND g.rolname IN ('anon', 'authenticated'))
     IS DISTINCT FROM (SELECT array_agg(r || ':' || p || ':false' ORDER BY r, p)
                       FROM unnest(ARRAY['anon', 'authenticated']) r,
                            unnest(ARRAY['DELETE', 'INSERT', 'REFERENCES', 'SELECT', 'TRIGGER', 'TRUNCATE', 'UPDATE'] || CASE WHEN current_setting('server_version_num')::int >= 170000 THEN ARRAY['MAINTAIN'] ELSE ARRAY[]::text[] END) p) THEN
    RAISE EXCEPTION 'C7a precheck: anon/authenticated ACL is not the captured full set';
  END IF;
END
$precheck$;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.video_access FROM anon, authenticated;
REVOKE SELECT ON public.video_access FROM anon;
-- PG17+ adds the MAINTAIN privilege (the "m" in arwdDxtm): VACUUM/ANALYZE/REINDEX/CLUSTER/LOCK for the grantee.
DO $maintain$ BEGIN
  IF current_setting('server_version_num')::int >= 170000 THEN
    EXECUTE 'REVOKE MAINTAIN ON public.video_access FROM anon, authenticated';
  END IF;
END $maintain$;

DO $postcheck$
BEGIN
  IF (SELECT array_agg(g.rolname || ':' || a.privilege_type ORDER BY g.rolname, a.privilege_type)
      FROM pg_class c, aclexplode(c.relacl) a JOIN pg_roles g ON g.oid = a.grantee
      WHERE c.oid = 'public.video_access'::regclass AND g.rolname IN ('anon', 'authenticated'))
     IS DISTINCT FROM ARRAY['authenticated:SELECT'] THEN
    RAISE EXCEPTION 'C7a postcheck: ACL not as intended';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.video_access', 'INSERT') THEN
    RAISE EXCEPTION 'C7a postcheck: service_role lost write access';
  END IF;
END
$postcheck$;

NOTIFY pgrst, 'reload schema';
COMMIT;
