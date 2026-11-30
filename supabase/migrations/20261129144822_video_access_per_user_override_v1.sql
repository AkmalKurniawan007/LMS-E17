-- Applied to the shared Supabase database as migration 20261129144822 (video_access_per_user_override_v1).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 10b0a4cc806024c57ec9c4bad19a2f9a.
-- Offline draft only. Do not apply to any shared database without separate review and approval.
-- Admin per-buyer override of video access duration. Builds on video_access_duration_v1 (already installed in Production as 20261129132139).
--
--   * public.admin_set_video_access_expiry_v1(program, grant_kind, grant_id, mode, months): SECURITY DEFINER, admin only (persisted role via
--     public.app_is_admin()). Upserts ONE row in public.video_access_grant_expiry for ONE existing grant that belongs to the given program.
--     mode: 'months_from_paid' (paid time + N months, UTC), 'months_from_now' (now + N months, UTC), 'forever' (expires_at NULL).
--   * public.admin_list_video_access_buyers_v1(program): SECURITY DEFINER, admin only, returns only the fields the admin tab shows.
--   * public.video_access_override_audit: who / when / old / new for every override. Append-only (no client write privilege).
--   * Never writes payment_invoices, checkout_* tables, module_access_grants or checkout_bundle_grants. Readers already read
--     video_access_grant_expiry (no reader change needed): an override is effective on the next read.
BEGIN;

DO $pre$
BEGIN
  IF to_regclass('public.module_access_grants') IS NULL OR to_regclass('public.checkout_bundle_grants') IS NULL
    OR to_regclass('public.payment_invoices') IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.course_modules') IS NULL
    OR to_regclass('public.video_access_grant_expiry') IS NULL OR to_regclass('public.video_access_duration_config') IS NULL
    OR to_regclass('public.video_access_duration_errors') IS NULL
    OR to_regprocedure('public.app_is_admin()') IS NULL
    OR to_regprocedure('public.video_access_record_module_expiry_v1()') IS NULL
    OR to_regprocedure('public.video_access_record_bundle_expiry_v1()') IS NULL THEN
    RAISE EXCEPTION 'video_access_duration_v1 objects missing; stop for review';
  END IF;
  IF to_regclass('public.video_access_override_audit') IS NOT NULL
    OR to_regprocedure('public.admin_set_video_access_expiry_v1(uuid,text,uuid,text,integer)') IS NOT NULL
    OR to_regprocedure('public.admin_list_video_access_buyers_v1(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Per-user override objects already exist; stop for review';
  END IF;
  -- app_is_admin must be the persisted-role check (SECURITY DEFINER, reads public.users by auth.uid()).
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid = 'public.app_is_admin()'::regprocedure AND prosecdef
      AND prosrc ~ 'public\.users' AND prosrc ~ 'auth\.uid\(\)' AND prosrc ~ 'role = ''admin''') THEN
    RAISE EXCEPTION 'app_is_admin() is not the persisted-role check; stop for review';
  END IF;
  -- Exact shape of the installed expiry table (the override upserts into it).
  IF (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text, ',' ORDER BY attnum)
      FROM pg_attribute WHERE attrelid = 'public.video_access_grant_expiry'::regclass AND attnum > 0 AND NOT attisdropped)
    IS DISTINCT FROM 'grant_kind:text:true,grant_id:uuid:true,order_id:uuid:true,user_id:uuid:true,program_id:uuid:true,module_id:uuid:false,package:text:true,paid_at:timestamp with time zone:true,duration_months:integer:false,expires_at:timestamp with time zone:false,recorded_at:timestamp with time zone:true' THEN
    RAISE EXCEPTION 'video_access_grant_expiry columns differ from video_access_duration_v1; stop for review';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_index WHERE indrelid = 'public.video_access_grant_expiry'::regclass AND indisprimary
      AND indkey::text = (SELECT string_agg(attnum::text, ' ' ORDER BY ord) FROM pg_attribute a JOIN unnest(ARRAY['grant_kind','grant_id']) WITH ORDINALITY u(n, ord) ON a.attname = u.n
                          WHERE a.attrelid = 'public.video_access_grant_expiry'::regclass)) THEN
    RAISE EXCEPTION 'video_access_grant_expiry primary key is not (grant_kind, grant_id); stop for review';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.video_access_grant_expiry'::regclass) THEN
    RAISE EXCEPTION 'video_access_grant_expiry RLS is not enabled; stop for review';
  END IF;
  IF (SELECT array_agg(t.tgname::text ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.module_access_grants'::regclass AND NOT t.tgisinternal)
    IS DISTINCT FROM ARRAY['trg_guard_module_access_grants_integrity', 'trg_video_access_record_module_expiry'] THEN
    RAISE EXCEPTION 'module_access_grants triggers differ from the installed duration feature; stop for review';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public.checkout_bundle_grants'::regclass AND tgname = 'trg_video_access_record_bundle_expiry' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'bundle expiry trigger missing or disabled; stop for review';
  END IF;
  IF (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' ORDER BY attnum)
      FROM pg_attribute WHERE attrelid = 'public.module_access_grants'::regclass AND attnum > 0 AND NOT attisdropped)
    IS DISTINCT FROM 'id:uuid,user_id:uuid,program_id:uuid,module_id:uuid,checkout_order_id:uuid,is_active:boolean,granted_at:timestamp with time zone,expires_at:timestamp with time zone' THEN
    RAISE EXCEPTION 'module_access_grants columns differ from the captured shape; stop for review';
  END IF;
  IF (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' ORDER BY attnum)
      FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_grants'::regclass AND attnum > 0 AND NOT attisdropped)
    IS DISTINCT FROM 'id:uuid,order_id:uuid,user_id:uuid,program_id:uuid,tier_type:text,video_access_id:uuid,enrollment_id:uuid,fulfillment_status:text,review_reason:text,granted_at:timestamp with time zone' THEN
    RAISE EXCEPTION 'checkout_bundle_grants columns differ from the captured shape; stop for review';
  END IF;
END $pre$;

-- ---------------------------------------------------------------- audit
CREATE TABLE public.video_access_override_audit (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at         timestamptz NOT NULL DEFAULT now(),
  admin_id            uuid NOT NULL,
  grant_kind          text NOT NULL CHECK (grant_kind IN ('module', 'bundle')),
  grant_id            uuid NOT NULL,
  user_id             uuid NOT NULL,
  program_id          uuid NOT NULL,
  mode                text NOT NULL CHECK (mode IN ('months_from_paid', 'months_from_now', 'forever')),
  months              integer,
  old_row_existed     boolean NOT NULL,   -- false: grant had no expiry record (pre-feature or logged error) = was forever
  old_duration_months integer,
  old_expires_at      timestamptz,
  new_duration_months integer,
  new_expires_at      timestamptz         -- NULL = forever
);
CREATE INDEX video_access_override_audit_grant_idx ON public.video_access_override_audit (grant_kind, grant_id);
ALTER TABLE public.video_access_override_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.video_access_override_audit FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.video_access_override_audit TO authenticated;
CREATE POLICY video_access_override_audit_admin_read ON public.video_access_override_audit FOR SELECT TO authenticated USING (public.app_is_admin());

-- ---------------------------------------------------------------- write RPC
CREATE FUNCTION public.admin_set_video_access_expiry_v1(p_program_id uuid, p_grant_kind text, p_grant_id uuid, p_mode text, p_months integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE
  v_admin uuid := auth.uid();
  g_user uuid; g_order uuid; g_module uuid; g_package text; g_granted timestamptz;
  old_row public.video_access_grant_expiry%ROWTYPE; old_found boolean;
  v_paid timestamptz; v_new timestamptz; v_months integer;
BEGIN
  IF v_admin IS NULL OR NOT public.app_is_admin() THEN RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501'; END IF;
  IF p_program_id IS NULL OR p_grant_id IS NULL OR p_grant_kind IS NULL OR p_mode IS NULL THEN RAISE EXCEPTION 'Invalid arguments' USING ERRCODE = '22023'; END IF;
  IF p_grant_kind NOT IN ('module', 'bundle') THEN RAISE EXCEPTION 'Invalid grant kind' USING ERRCODE = '22023'; END IF;
  IF p_mode NOT IN ('months_from_paid', 'months_from_now', 'forever') THEN RAISE EXCEPTION 'Invalid mode' USING ERRCODE = '22023'; END IF;
  IF p_mode = 'forever' THEN
    IF p_months IS NOT NULL THEN RAISE EXCEPTION 'Months must be empty for forever' USING ERRCODE = '22023'; END IF;
  ELSIF p_months IS NULL OR p_months NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Months must be 1-120' USING ERRCODE = '22023';
  END IF;

  -- The grant must exist, be live, and belong to exactly this program. Row is locked so it cannot change under us.
  IF p_grant_kind = 'module' THEN
    SELECT g.user_id, g.checkout_order_id, g.module_id, 'module', g.granted_at INTO g_user, g_order, g_module, g_package, g_granted
      FROM public.module_access_grants g WHERE g.id = p_grant_id AND g.program_id = p_program_id AND g.is_active FOR SHARE;
  ELSE
    SELECT g.user_id, g.order_id, NULL::uuid, g.tier_type, g.granted_at INTO g_user, g_order, g_module, g_package, g_granted
      FROM public.checkout_bundle_grants g WHERE g.id = p_grant_id AND g.program_id = p_program_id AND g.fulfillment_status = 'fulfilled' FOR SHARE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Grant not found for this program' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO old_row FROM public.video_access_grant_expiry e WHERE e.grant_kind = p_grant_kind AND e.grant_id = p_grant_id FOR UPDATE;
  old_found := FOUND;

  IF old_found THEN
    v_paid := old_row.paid_at;
  ELSE  -- same derivation as the grant-time trigger
    SELECT i.payment_recorded_at INTO v_paid FROM public.payment_invoices i
      WHERE i.order_id = g_order AND i.payment_recorded AND i.payment_recorded_at IS NOT NULL ORDER BY i.payment_recorded_at DESC LIMIT 1;
    v_paid := coalesce(v_paid, g_granted);
  END IF;

  IF p_mode = 'forever' THEN v_new := NULL; v_months := NULL;
  ELSIF p_mode = 'months_from_paid' THEN v_months := p_months; v_new := ((v_paid AT TIME ZONE 'UTC') + make_interval(months => p_months)) AT TIME ZONE 'UTC';
  ELSE v_months := p_months; v_new := ((now() AT TIME ZONE 'UTC') + make_interval(months => p_months)) AT TIME ZONE 'UTC';
  END IF;

  INSERT INTO public.video_access_grant_expiry(grant_kind, grant_id, order_id, user_id, program_id, module_id, package, paid_at, duration_months, expires_at)
    VALUES (p_grant_kind, p_grant_id, g_order, g_user, p_program_id, g_module, g_package, v_paid, v_months, v_new)
    ON CONFLICT (grant_kind, grant_id) DO UPDATE SET duration_months = EXCLUDED.duration_months, expires_at = EXCLUDED.expires_at;

  INSERT INTO public.video_access_override_audit(admin_id, grant_kind, grant_id, user_id, program_id, mode, months, old_row_existed, old_duration_months, old_expires_at, new_duration_months, new_expires_at)
    VALUES (v_admin, p_grant_kind, p_grant_id, g_user, p_program_id, p_mode, p_months, old_found, old_row.duration_months, old_row.expires_at, v_months, v_new);

  RETURN jsonb_build_object('grant_kind', p_grant_kind, 'grant_id', p_grant_id, 'expires_at', v_new, 'duration_months', v_months);
END $f$;

-- ---------------------------------------------------------------- read RPC (only the fields the admin tab shows)
CREATE FUNCTION public.admin_list_video_access_buyers_v1(p_program_id uuid)
RETURNS TABLE (grant_kind text, grant_id uuid, user_id uuid, full_name text, email text, package text, module_title text,
               paid_at timestamptz, duration_months integer, expires_at timestamptz, has_expiry_row boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  IF auth.uid() IS NULL OR NOT public.app_is_admin() THEN RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501'; END IF;
  IF p_program_id IS NULL THEN RAISE EXCEPTION 'Invalid arguments' USING ERRCODE = '22023'; END IF;
  RETURN QUERY
  WITH rights AS (
    SELECT 'module'::text AS kind, g.id AS gid, g.user_id AS uid, 'module'::text AS pkg, m.title::text AS mtitle, g.checkout_order_id AS oid, g.granted_at AS granted
      FROM public.module_access_grants g LEFT JOIN public.course_modules m ON m.id = g.module_id
      WHERE g.program_id = p_program_id AND g.is_active
    UNION ALL
    SELECT 'bundle', b.id, b.user_id, b.tier_type, NULL, b.order_id, b.granted_at
      FROM public.checkout_bundle_grants b WHERE b.program_id = p_program_id AND b.fulfillment_status = 'fulfilled'
  )
  SELECT r.kind, r.gid, r.uid, u.full_name::text, u.email::text, r.pkg, r.mtitle,
         coalesce(e.paid_at, (SELECT i.payment_recorded_at FROM public.payment_invoices i WHERE i.order_id = r.oid AND i.payment_recorded AND i.payment_recorded_at IS NOT NULL
                              ORDER BY i.payment_recorded_at DESC LIMIT 1), r.granted),
         e.duration_months, e.expires_at, (e.grant_id IS NOT NULL)
    FROM rights r
    JOIN public.users u ON u.id = r.uid
    LEFT JOIN public.video_access_grant_expiry e ON e.grant_kind = r.kind AND e.grant_id = r.gid
   ORDER BY r.granted DESC, r.gid
   LIMIT 1000;
END $f$;

REVOKE ALL ON FUNCTION public.admin_set_video_access_expiry_v1(uuid, text, uuid, text, integer),
  public.admin_list_video_access_buyers_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_video_access_expiry_v1(uuid, text, uuid, text, integer),
  public.admin_list_video_access_buyers_v1(uuid) TO authenticated;  -- the function body itself rejects non-admins

COMMIT;
