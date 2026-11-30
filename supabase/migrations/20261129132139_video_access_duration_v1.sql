-- Applied to the shared Supabase database as migration 20261129132139 (video_access_duration_v1).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 553a6a6a2c848dfd487512a11ad7314f.
-- Offline draft only. Do not apply to any shared database without separate review and approval.
-- Admin-set video access duration per (marketing program, package). See docs/superpowers/specs/2026-11-29-video-access-duration-design.md.
--
-- Design (settlement functions are NOT modified):
--   * public.video_access_duration_config: Admin-only months per (program, 'module'|'expert'|'complete'); no row / NULL = forever.
--   * AFTER INSERT triggers on module_access_grants and checkout_bundle_grants record each new grant's expiry in
--     public.video_access_grant_expiry. Neither grant table is modified: the captured production guard
--     guard_canonical_checkout_order_update REQUIRES module_access_grants.expires_at IS NULL for a canonical paid order
--     (stamping that column would make the settlement fail), and checkout_bundle_grants has no expires_at column.
--   * Expiry = verified paid time (payment_invoices.payment_recorded_at, else grant granted_at) + N months (UTC).
--   * Error policy: both trigger functions catch every exception, write public.video_access_duration_errors, and let the grant
--     through. A payment/settlement can NEVER fail because of this feature. Consequence of an unexpected error is a missing expiry
--     record = lifetime grant for that buyer, which is logged (auditable) and correctable by an admin; failing a paid order is worse.
-- Only grants created AFTER this runs are affected. Existing rows and settlement/Duitku/legacy functions are never touched.
BEGIN;

DO $pre$
DECLARE r record;
BEGIN
  IF to_regclass('public.module_access_grants') IS NULL OR to_regclass('public.checkout_bundle_grants') IS NULL
    OR to_regclass('public.marketing_programs') IS NULL OR to_regclass('public.payment_invoices') IS NULL
    OR to_regprocedure('public.app_is_admin()') IS NULL
    OR to_regprocedure('public.apply_midtrans_core_observation_v3(uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Required production objects missing; stop for review';
  END IF;
  IF to_regclass('public.video_access_duration_config') IS NOT NULL OR to_regclass('public.video_access_grant_expiry') IS NOT NULL
    OR to_regclass('public.video_access_duration_errors') IS NOT NULL
    OR to_regprocedure('public.video_access_record_module_expiry_v1()') IS NOT NULL
    OR to_regprocedure('public.video_access_record_bundle_expiry_v1()') IS NOT NULL THEN
    RAISE EXCEPTION 'Video access duration objects already exist; stop for review';
  END IF;
  -- Exact production definitions captured 2026-11-29 (prod-baseline/*.sql, md5 of prosrc).
  FOR r IN SELECT * FROM (VALUES
    ('public.apply_midtrans_core_observation_v3(uuid,jsonb)'::regprocedure, 'eb112bf466ef9a26b73db0864ae7dae5'),
    ('public.guard_module_access_grants_integrity()'::regprocedure, '8b28ee69a399bcc0b67db40e02e8fea9'),
    ('public.guard_video_access_canonical_order()'::regprocedure, 'da148cd377464b542e339bcbc1ff32f3'),
    ('public.guard_canonical_checkout_order_update()'::regprocedure, '97819055ee65fb36c0b62298b0a428e6')) v(fn, expected)
  LOOP
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = r.fn) IS DISTINCT FROM r.expected THEN
      RAISE EXCEPTION 'Installed % differs from the captured baseline; stop for review', r.fn;
    END IF;
  END LOOP;
  IF (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text, ',' ORDER BY attnum)
      FROM pg_attribute WHERE attrelid = 'public.module_access_grants'::regclass AND attnum > 0 AND NOT attisdropped)
    IS DISTINCT FROM 'id:uuid:true,user_id:uuid:true,program_id:uuid:true,module_id:uuid:true,checkout_order_id:uuid:true,is_active:boolean:true,granted_at:timestamp with time zone:true,expires_at:timestamp with time zone:false' THEN
    RAISE EXCEPTION 'module_access_grants columns differ from the captured shape; stop for review';
  END IF;
  IF (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text, ',' ORDER BY attnum)
      FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_grants'::regclass AND attnum > 0 AND NOT attisdropped)
    IS DISTINCT FROM 'id:uuid:true,order_id:uuid:true,user_id:uuid:true,program_id:uuid:true,tier_type:text:true,video_access_id:uuid:false,enrollment_id:uuid:false,fulfillment_status:text:true,review_reason:text:false,granted_at:timestamp with time zone:true' THEN
    RAISE EXCEPTION 'checkout_bundle_grants columns differ from the captured shape; stop for review';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_index WHERE indrelid = 'public.checkout_bundle_grants'::regclass AND indisprimary
      AND indkey::text = (SELECT attnum::text FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_grants'::regclass AND attname = 'id')) THEN
    RAISE EXCEPTION 'checkout_bundle_grants.id is not the primary key; stop for review';
  END IF;
  IF (SELECT array_agg(t.tgname::text ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = 'public.module_access_grants'::regclass AND NOT t.tgisinternal)
    IS DISTINCT FROM ARRAY['trg_guard_module_access_grants_integrity'] THEN
    RAISE EXCEPTION 'module_access_grants triggers differ from the captured shape; stop for review';
  END IF;
END $pre$;

-- ---------------------------------------------------------------- tables
CREATE TABLE public.video_access_duration_config (
  program_id uuid NOT NULL REFERENCES public.marketing_programs(id) ON DELETE CASCADE,
  package    text NOT NULL CHECK (package IN ('module', 'expert', 'complete')),
  months     integer CHECK (months IS NULL OR months BETWEEN 1 AND 120),  -- NULL = forever
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (program_id, package)
);
CREATE TABLE public.video_access_grant_expiry (
  grant_kind      text NOT NULL CHECK (grant_kind IN ('module', 'bundle')),
  grant_id        uuid NOT NULL,                     -- module_access_grants.id or checkout_bundle_grants.id
  order_id        uuid NOT NULL,
  user_id         uuid NOT NULL,
  program_id      uuid NOT NULL,
  module_id       uuid,                              -- module grants only
  package         text NOT NULL,                     -- module | expert | complete | other bundle tier
  paid_at         timestamptz NOT NULL,
  duration_months integer,
  expires_at      timestamptz,                       -- NULL = forever
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (grant_kind, grant_id)
);
CREATE INDEX video_access_grant_expiry_user_program_idx ON public.video_access_grant_expiry (user_id, program_id);
CREATE TABLE public.video_access_duration_errors (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source      text NOT NULL,
  source_id   uuid,
  sqlstate    text,
  message     text
);

ALTER TABLE public.video_access_duration_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_access_grant_expiry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_access_duration_errors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.video_access_duration_config, public.video_access_grant_expiry, public.video_access_duration_errors FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.video_access_duration_config TO authenticated;  -- RLS: admin only
GRANT SELECT ON public.video_access_duration_config TO service_role;
GRANT SELECT ON public.video_access_grant_expiry, public.video_access_duration_errors TO authenticated, service_role;
CREATE POLICY video_access_duration_config_admin_all ON public.video_access_duration_config
  FOR ALL TO authenticated USING (public.app_is_admin()) WITH CHECK (public.app_is_admin());
CREATE POLICY video_access_grant_expiry_admin_read ON public.video_access_grant_expiry FOR SELECT TO authenticated USING (public.app_is_admin());
CREATE POLICY video_access_grant_expiry_read_own ON public.video_access_grant_expiry FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY video_access_duration_errors_admin_read ON public.video_access_duration_errors FOR SELECT TO authenticated USING (public.app_is_admin());

-- ---------------------------------------------------------------- functions
CREATE FUNCTION public.video_access_stamp_config_v1() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $f$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $f$;
CREATE TRIGGER trg_video_access_stamp_config BEFORE INSERT OR UPDATE ON public.video_access_duration_config
  FOR EACH ROW EXECUTE FUNCTION public.video_access_stamp_config_v1();

-- Never raises. Logs and returns false if even the log insert fails.
CREATE FUNCTION public.video_access_log_error_v1(p_source text, p_source_id uuid, p_sqlstate text, p_message text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  INSERT INTO public.video_access_duration_errors(source, source_id, sqlstate, message) VALUES (p_source, p_source_id, p_sqlstate, left(p_message, 500));
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'video_access_duration error log failed: % (original: %)', SQLERRM, p_message;
END $f$;

CREATE FUNCTION public.video_access_record_module_expiry_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE m integer; paid timestamptz; computed timestamptz;
BEGIN
  BEGIN
    SELECT i.payment_recorded_at INTO paid FROM public.payment_invoices i
      WHERE i.order_id = NEW.checkout_order_id AND i.payment_recorded AND i.payment_recorded_at IS NOT NULL
      ORDER BY i.payment_recorded_at DESC LIMIT 1;
    paid := coalesce(paid, NEW.granted_at);
    SELECT c.months INTO m FROM public.video_access_duration_config c WHERE c.program_id = NEW.program_id AND c.package = 'module';
    IF m IS NOT NULL THEN computed := ((paid AT TIME ZONE 'UTC') + make_interval(months => m)) AT TIME ZONE 'UTC'; END IF;
    INSERT INTO public.video_access_grant_expiry(grant_kind, grant_id, order_id, user_id, program_id, module_id, package, paid_at, duration_months, expires_at)
      VALUES ('module', NEW.id, NEW.checkout_order_id, NEW.user_id, NEW.program_id, NEW.module_id, 'module', paid, m, computed) ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.video_access_log_error_v1('module_access_grants', NEW.id, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END $f$;
CREATE TRIGGER trg_video_access_record_module_expiry AFTER INSERT ON public.module_access_grants
  FOR EACH ROW EXECUTE FUNCTION public.video_access_record_module_expiry_v1();

CREATE FUNCTION public.video_access_record_bundle_expiry_v1() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE m integer; paid timestamptz; computed timestamptz;
BEGIN
  BEGIN
    SELECT i.payment_recorded_at INTO paid FROM public.payment_invoices i
      WHERE i.order_id = NEW.order_id AND i.payment_recorded AND i.payment_recorded_at IS NOT NULL
      ORDER BY i.payment_recorded_at DESC LIMIT 1;
    paid := coalesce(paid, NEW.granted_at);
    IF NEW.tier_type IN ('expert', 'complete') THEN
      SELECT c.months INTO m FROM public.video_access_duration_config c WHERE c.program_id = NEW.program_id AND c.package = NEW.tier_type;
    END IF;
    IF m IS NOT NULL THEN computed := ((paid AT TIME ZONE 'UTC') + make_interval(months => m)) AT TIME ZONE 'UTC'; END IF;
    INSERT INTO public.video_access_grant_expiry(grant_kind, grant_id, order_id, user_id, program_id, package, paid_at, duration_months, expires_at)
      VALUES ('bundle', NEW.id, NEW.order_id, NEW.user_id, NEW.program_id, NEW.tier_type, paid, m, computed) ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.video_access_log_error_v1('checkout_bundle_grants', NEW.id, SQLSTATE, SQLERRM);
  END;
  RETURN NULL;
END $f$;
CREATE TRIGGER trg_video_access_record_bundle_expiry AFTER INSERT ON public.checkout_bundle_grants
  FOR EACH ROW EXECUTE FUNCTION public.video_access_record_bundle_expiry_v1();

REVOKE ALL ON FUNCTION public.video_access_stamp_config_v1(), public.video_access_log_error_v1(text, uuid, text, text),
  public.video_access_record_module_expiry_v1(), public.video_access_record_bundle_expiry_v1() FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
