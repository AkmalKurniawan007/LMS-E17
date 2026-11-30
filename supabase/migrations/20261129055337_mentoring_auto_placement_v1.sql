-- Applied to the shared Supabase database as migration 20261129055337 (mentoring_auto_placement_v1).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 a3f6168d46aea8d7b25c5f3931ec8454.
-- Offline draft only. Chained AFTER supabase/drafts/mentoring-admin-foundation/01_apply.sql.
-- Do not apply to any shared database without separate approval and an independent review:
-- this draft re-creates the protected guard public.guard_enrollments_canonical_order().
BEGIN;

-- ---------------------------------------------------------------- preconditions (fail closed)
DO $pre$
DECLARE
  guard_body text;
  valid_body text;
BEGIN
  IF to_regclass('public.mentoring_batch_registration') IS NULL
    OR to_regprocedure('public.mentoring_registration_readiness_v1(uuid,integer)') IS NULL
    OR to_regprocedure('public.set_mentoring_batch_registration_v1(uuid,boolean,integer)') IS NULL THEN
    RAISE EXCEPTION 'Stage-1 mentoring registration draft must be applied first';
  END IF;
  IF to_regclass('public.checkout_bundle_placements_v2') IS NULL
    OR to_regprocedure('public.midtrans_placement_valid_v2(uuid,uuid,uuid,uuid,text,uuid,text)') IS NULL
    OR to_regprocedure('public.lock_checkout_buyer_v1(uuid)') IS NULL
    OR to_regprocedure('public.assert_midtrans_scope_v2(uuid)') IS NULL
    OR to_regprocedure('public.assert_midtrans_core_scope_v3(uuid)') IS NULL
    OR to_regprocedure('public.midtrans_checkout_current_v2(uuid)') IS NULL
    OR to_regprocedure('public.midtrans_chain_v2(uuid,uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Installed Midtrans placement objects missing; stop for review';
  END IF;
  -- Exact production definitions captured 2026-11-29 (prod-baseline/*.sql, md5 of prosrc).
  SELECT prosrc INTO guard_body FROM pg_proc WHERE oid = 'public.guard_enrollments_canonical_order()'::regprocedure
    AND prosecdef AND proowner = 'postgres'::regrole AND proconfig = ARRAY['search_path=""'];
  IF guard_body IS NULL OR md5(guard_body) <> '00d2bf06e8d61036dec3db785ffe68c0' THEN
    RAISE EXCEPTION 'Installed enrollment guard differs from the captured baseline; stop for review';
  END IF;
  SELECT prosrc INTO valid_body FROM pg_proc WHERE oid = 'public.midtrans_placement_valid_v2(uuid,uuid,uuid,uuid,text,uuid,text)'::regprocedure
    AND proowner = 'postgres'::regrole AND proconfig = ARRAY['search_path=""'];
  IF valid_body IS NULL OR md5(valid_body) <> 'e9a75c5561362be0c77baa81bbc6ef56' THEN
    RAISE EXCEPTION 'Installed placement validity function differs from the captured baseline; stop for review';
  END IF;
  -- Production shape captured read-only (prod-baseline/prod-shapes-2.json): exact placement columns, the one immutable
  -- trigger, no client ACL, forced RLS, and the single guard trigger on enrollments. Anything else: stop for review.
  IF (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text, ',' ORDER BY attnum)
      FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_placements_v2'::regclass AND attnum > 0 AND NOT attisdropped)
    IS DISTINCT FROM 'id:uuid:true,order_id:uuid:true,batch_id:uuid:true,enrollment_id:uuid:true,user_id:uuid:true,admin_id:uuid:true,scope_hash:text:true,tier_type:text:true,original_order_id:uuid:false,enrollment_source:text:true,basis_tier:text:true,created_at:timestamp with time zone:true' THEN
    RAISE EXCEPTION 'Placement table columns differ from the captured shape; stop for review';
  END IF;
  IF (SELECT array_agg(t.tgname || ':' || t.tgenabled::text || ':' || t.tgtype::text || ':' || p.proname ORDER BY t.tgname)
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.checkout_bundle_placements_v2'::regclass AND NOT t.tgisinternal)
    IS DISTINCT FROM ARRAY['immutable_v2:O:27:guard_midtrans_immutable_v2'] THEN
    RAISE EXCEPTION 'Placement table triggers differ from the captured shape; stop for review';
  END IF;
  IF (SELECT array_agg(t.tgname || ':' || t.tgenabled::text || ':' || t.tgtype::text || ':' || p.proname ORDER BY t.tgname)
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid WHERE t.tgrelid = 'public.enrollments'::regclass AND NOT t.tgisinternal)
    IS DISTINCT FROM ARRAY['trg_guard_enrollments_canonical_order:O:31:guard_enrollments_canonical_order'] THEN
    RAISE EXCEPTION 'Enrollment triggers differ from the captured shape; stop for review';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_class WHERE oid = 'public.checkout_bundle_placements_v2'::regclass AND relrowsecurity AND relforcerowsecurity
      AND relowner = 'postgres'::regrole)
    OR (SELECT relowner FROM pg_class WHERE oid = 'public.enrollments'::regclass) <> 'postgres'::regrole
    OR EXISTS (SELECT FROM pg_policy WHERE polrelid = 'public.checkout_bundle_placements_v2'::regclass)
    OR EXISTS (SELECT FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_placements_v2'::regclass AND attname = 'auto_placed' AND NOT attisdropped)
    OR has_table_privilege('anon', 'public.checkout_bundle_placements_v2', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_table_privilege('authenticated', 'public.checkout_bundle_placements_v2', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_table_privilege('service_role', 'public.checkout_bundle_placements_v2', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'Unexpected placement table owner/RLS/policy/ACL; stop for review';
  END IF;
  IF EXISTS (SELECT FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid JOIN pg_class c ON c.oid = r.ev_class
      WHERE d.refobjid = 'public.checkout_bundle_placements_v2'::regclass AND c.relkind IN ('v', 'm')) THEN
    RAISE EXCEPTION 'A view depends on the placement table; stop for review';
  END IF;
  -- The stage-1 setter must be exactly the reviewed stage-1 draft body (patched below, restored by 02_rollback.sql).
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.set_mentoring_batch_registration_v1(uuid,boolean,integer)'::regprocedure)
    IS DISTINCT FROM 'f28327fe113f7396b3f4baede7c846cb' THEN
    RAISE EXCEPTION 'Stage-1 registration setter differs from the reviewed draft; stop for review';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------- placement actor: system placements
-- Admin placements keep a non-null admin_id. A system placement must say so explicitly.
ALTER TABLE public.checkout_bundle_placements_v2 ADD COLUMN auto_placed boolean NOT NULL DEFAULT false;
ALTER TABLE public.checkout_bundle_placements_v2 ALTER COLUMN admin_id DROP NOT NULL;
ALTER TABLE public.checkout_bundle_placements_v2 ADD CONSTRAINT checkout_bundle_placements_actor_v1
  CHECK (admin_id IS NOT NULL OR auto_placed);

-- ---------------------------------------------------------------- private state
-- One-use permit, same pattern as curriculum_module_push_permits: only the definer placement function
-- writes a row and the guard consumes it in the same transaction. No GUC and no caller-supplied token.
CREATE TABLE public.mentoring_placement_permits (
  order_id uuid PRIMARY KEY,
  enrollment_id uuid NOT NULL,
  user_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  tier text NOT NULL
);
REVOKE ALL ON TABLE public.mentoring_placement_permits FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE public.mentoring_placement_permits ENABLE ROW LEVEL SECURITY;

-- Last reason an eligible paid order is still waiting. Not authority; cleared on placement.
CREATE TABLE public.mentoring_placement_waiting (
  order_id uuid PRIMARY KEY REFERENCES public.checkout_orders (id),
  reason text NOT NULL CHECK (reason IN ('no_open_batch', 'batch_full', 'batch_not_ready')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON TABLE public.mentoring_placement_waiting FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE public.mentoring_placement_waiting ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.mentoring_consume_placement_permit_v1(p_order uuid, p_enrollment uuid, p_user uuid, p_batch uuid, p_tier text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.mentoring_placement_permits
  WHERE order_id = p_order AND enrollment_id = p_enrollment AND user_id = p_user AND batch_id = p_batch AND tier = p_tier;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.mentoring_consume_placement_permit_v1(uuid, uuid, uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.mentoring_first_session_start_v1(p_batch uuid)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT min(((s.scheduled_at AT TIME ZONE 'UTC')::date + s.start_time) AT TIME ZONE
    CASE b.timezone WHEN 'WIB' THEN 'Asia/Jakarta' WHEN 'Asia/Jakarta' THEN 'Asia/Jakarta' WHEN 'WITA' THEN 'Asia/Makassar'
      WHEN 'Asia/Makassar' THEN 'Asia/Makassar' WHEN 'WIT' THEN 'Asia/Jayapura' WHEN 'Asia/Jayapura' THEN 'Asia/Jayapura' END)
  FROM public.sessions s JOIN public.batches b ON b.id = s.batch_id
  WHERE s.batch_id = p_batch AND s.session_type = 'online' AND s.status IS DISTINCT FROM 'cancelled'
    AND s.title <> 'Proyek Akhir [Sistem]'
$$;
REVOKE ALL ON FUNCTION public.mentoring_first_session_start_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------- guard: extend, never replace, the admin rule
DO $patch_guard$
DECLARE
  body text;
  original text := E' IF placement_order IS NOT NULL THEN\n';
  permit text := E' IF TG_OP=''INSERT'' AND NEW.status=''aktif'' THEN\n'
    || E' IF public.mentoring_consume_placement_permit_v1(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier) THEN\n'
    || E' IF public.midtrans_placement_valid_v2(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier,NEW.checkout_order_id,NEW.enrollment_source) THEN RETURN NEW; END IF;\n'
    || E' END IF;\n END IF;\n';
  patched text;
BEGIN
  SELECT prosrc INTO body FROM pg_proc WHERE oid = 'public.guard_enrollments_canonical_order()'::regprocedure;
  IF md5(body) <> '00d2bf06e8d61036dec3db785ffe68c0'
    OR (length(body) - length(replace(body, original, ''))) / length(original) <> 1
    OR strpos(body, '$mentoring_guard$') > 0 THEN
    RAISE EXCEPTION 'Unrecognized guard body; stop for review';
  END IF;
  patched := replace(body, original, original || permit);
  EXECUTE 'CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '''' AS $mentoring_guard$'
    || patched || '$mentoring_guard$';
  -- The only difference from the captured guard is the inserted permit branch.
  SELECT prosrc INTO body FROM pg_proc WHERE oid = 'public.guard_enrollments_canonical_order()'::regprocedure;
  IF md5(replace(body, permit, '')) <> '00d2bf06e8d61036dec3db785ffe68c0' THEN
    RAISE EXCEPTION 'Guard patch verification failed';
  END IF;
END
$patch_guard$;

-- ---------------------------------------------------------------- rights check at the authority clock
CREATE FUNCTION public.mentoring_rights_current_v1(p_order uuid, p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM (SELECT l.state, l.expires_at FROM public.checkout_package_lifecycle_v2 l
      JOIN public.checkout_package_evidence_v2 e ON e.id = l.evidence_id WHERE e.order_id = p_order
      ORDER BY l.created_at DESC, l.id DESC LIMIT 1) x
    WHERE state = 'active' AND (expires_at IS NULL OR expires_at > p_at))
$$;
REVOKE ALL ON FUNCTION public.mentoring_rights_current_v1(uuid, timestamptz) FROM PUBLIC, anon, authenticated, service_role;

-- Advisory, lock-free program snapshot. The worker rechecks readiness/clock and capacity under lock.
CREATE FUNCTION public.mentoring_open_seats_v1(p_program uuid)
RETURNS TABLE (batch_id uuid, state text) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT r.batch_id, CASE
    WHEN public.mentoring_registration_readiness_v1(r.batch_id, r.capacity) <> 'ready' THEN 'batch_not_ready'
    WHEN (SELECT count(*) FROM public.enrollments e WHERE e.batch_id = r.batch_id AND e.status = 'aktif') >= r.capacity THEN 'batch_full'
    ELSE 'ready' END
  FROM public.batches b JOIN public.mentoring_batch_registration r ON r.batch_id = b.id
  WHERE b.program_id = p_program AND r.is_open
$$;
REVOKE ALL ON FUNCTION public.mentoring_open_seats_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Same proof for shortlist and the locked worker; no locks or writes in the proof itself.
CREATE FUNCTION public.mentoring_paid_proof_refusal_v1(p_order uuid, p_buyer uuid, p_material_program uuid)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  BEGIN
    IF EXISTS (SELECT 1 FROM public.payment_invoices WHERE order_id = p_order AND contract_version = 3) THEN
      PERFORM public.assert_midtrans_core_scope_v3(p_order);
      IF public.midtrans_checkout_current_v2(p_order)->>'material_state' IS DISTINCT FROM 'available' THEN
        RETURN 'scope_unverified';
      END IF;
    ELSE
      PERFORM public.assert_midtrans_scope_v2(p_order);
    END IF;
  EXCEPTION WHEN OTHERS THEN RETURN 'scope_unverified';
  END;
  BEGIN
    PERFORM public.midtrans_chain_v2((SELECT id FROM public.checkout_package_evidence_v2 WHERE order_id = p_order), p_buyer, p_material_program);
  EXCEPTION WHEN OTHERS THEN RETURN 'rights_not_current';
  END;
  IF NOT public.mentoring_rights_current_v1(p_order, clock_timestamp()) THEN RETURN 'rights_not_current'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.mentoring_paid_proof_refusal_v1(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Reject snapshot-ineligible buyers before they can become permanent queue heads. An existing
-- compatible enrollment can be reused without a seat; an inactive enrollment cannot be overwritten.
CREATE FUNCTION public.mentoring_enrollment_refusal_v1(p_buyer uuid, p_program uuid, p_tier text, p_ready uuid[], p_at timestamptz DEFAULT clock_timestamp())
RETURNS text LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE n bigint; tier_ok boolean; batch_ok boolean;
BEGIN
  SELECT count(*), bool_and(e.tier IN ('expert', 'complete', 'bootcamp') AND (e.tier = 'expert' OR p_tier = 'complete')),
    bool_and(b.status IN ('akan_datang', 'berjalan') AND isfinite(b.start_date) AND b.timezone IN
      ('WIB', 'WITA', 'WIT', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')
      AND (b.end_date IS NULL OR (isfinite(b.end_date) AND b.end_date >= b.start_date
        AND b.end_date >= (p_at AT TIME ZONE CASE b.timezone WHEN 'WIB' THEN 'Asia/Jakarta'
          WHEN 'WITA' THEN 'Asia/Makassar' WHEN 'WIT' THEN 'Asia/Jayapura' WHEN 'Asia/Jakarta' THEN 'Asia/Jakarta'
          WHEN 'Asia/Makassar' THEN 'Asia/Makassar' WHEN 'Asia/Jayapura' THEN 'Asia/Jayapura' END)::date)))
  INTO n, tier_ok, batch_ok FROM public.enrollments e JOIN public.batches b ON b.id = e.batch_id
  WHERE e.user_id = p_buyer AND e.status = 'aktif' AND b.program_id = p_program;
  IF n > 1 THEN RETURN 'multiple_enrollments'; END IF;
  IF n = 1 THEN
    IF tier_ok IS NOT TRUE THEN RETURN 'cannot_downgrade'; END IF;
    IF batch_ok IS NOT TRUE THEN RETURN 'batch_unavailable'; END IF;
  ELSIF NOT EXISTS (SELECT FROM unnest(p_ready) AS seat(batch_id) WHERE NOT EXISTS (
    SELECT FROM public.enrollments e WHERE e.user_id = p_buyer AND e.batch_id = seat.batch_id)) THEN
    RETURN 'no_open_batch';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.mentoring_enrollment_refusal_v1(uuid, uuid, text, uuid[], timestamptz) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------- placement worker (internal)
-- Reuses the baseline placement rules of admin_place_checkout_bundle_v2 (paid scope, current rights,
-- mapping, schedule, no downgrade) and midtrans_placement_valid_v2. Never touches payment/financial rows.
-- Lock order: buyer row, order, intent, invoice, then batch rows, then registration rows; the authority clock is
-- read after those locks, as in the baseline.
CREATE FUNCTION public.mentoring_place_order_v1(p_order_id uuid, p_actor uuid, p_program uuid, p_reuse_only boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o public.checkout_orders%ROWTYPE; m public.checkout_bundle_materials_v2%ROWTYPE;
  a public.checkout_bundle_placements_v2%ROWTYPE; en public.enrollments%ROWTYPE; b public.batches%ROWTYPE;
  buyer uuid; mapped uuid; authority_at timestamptz; eid uuid; original uuid; src text; basis text;
  candidates uuid[]; cand record; chosen uuid; en_batch uuid; en_count integer; seats integer;
  saw_full boolean := false; saw_unready boolean := false; actor uuid; refusal text;
BEGIN
  SELECT user_id INTO buyer FROM public.checkout_orders WHERE id = p_order_id;
  IF buyer IS NULL THEN RETURN jsonb_build_object('code', 'refused', 'reason', 'order_not_found'); END IF;
  actor := (SELECT id FROM public.users WHERE id = p_actor AND role = 'admin');
  PERFORM public.lock_checkout_buyer_v1(buyer);
  SELECT * INTO o FROM public.checkout_orders WHERE id = p_order_id FOR UPDATE;
  PERFORM 1 FROM public.checkout_intents WHERE id = o.intent_id FOR UPDATE;
  PERFORM 1 FROM public.payment_invoices WHERE order_id = o.id FOR UPDATE;

  SELECT * INTO a FROM public.checkout_bundle_placements_v2 WHERE order_id = o.id;
  IF FOUND THEN
    DELETE FROM public.mentoring_placement_waiting WHERE order_id = o.id;
    RETURN jsonb_build_object('code', 'placed', 'batch_id', a.batch_id, 'replayed', true);
  END IF;
  IF o.order_kind IS DISTINCT FROM 'bundle' OR o.tier_type IS NULL OR o.tier_type NOT IN ('expert', 'complete') THEN
    RETURN jsonb_build_object('code', 'refused', 'reason', 'not_eligible');
  END IF;
  IF o.status IS DISTINCT FROM 'paid' OR NOT EXISTS (SELECT 1 FROM public.payment_invoices v WHERE v.order_id = o.id
    AND v.contract_version IN (2, 3) AND v.payment_recorded AND v.status = 'paid' AND v.fulfillment_status = 'fulfilled') THEN
    RETURN jsonb_build_object('code', 'refused', 'reason', 'not_paid');
  END IF;
  SELECT * INTO m FROM public.checkout_bundle_materials_v2 WHERE order_id = o.id;
  IF NOT FOUND OR m.user_id <> buyer OR m.tier_type <> o.tier_type THEN
    RETURN jsonb_build_object('code', 'refused', 'reason', 'scope_unverified');
  END IF;
  SELECT lms_program_id INTO mapped FROM public.marketing_programs WHERE id = m.program_id FOR SHARE;
  IF mapped IS NULL OR mapped IS DISTINCT FROM p_program THEN
    RETURN jsonb_build_object('code', 'refused', 'reason', 'program_not_mapped');
  END IF;
  refusal := public.mentoring_paid_proof_refusal_v1(o.id, buyer, m.program_id);
  IF refusal IS NOT NULL THEN RETURN jsonb_build_object('code', 'refused', 'reason', refusal); END IF;

  -- Account already in this program's class (e.g. expert -> complete upgrade): reuse that single enrollment.
  SELECT count(*) INTO en_count FROM public.enrollments e JOIN public.batches bb ON bb.id = e.batch_id
    WHERE e.user_id = buyer AND bb.program_id = mapped AND e.status = 'aktif';
  IF en_count > 1 THEN RETURN jsonb_build_object('code', 'refused', 'reason', 'multiple_enrollments'); END IF;
  IF en_count = 1 THEN
    SELECT e.batch_id INTO en_batch FROM public.enrollments e JOIN public.batches bb ON bb.id = e.batch_id
      WHERE e.user_id = buyer AND bb.program_id = mapped AND e.status = 'aktif';
    SELECT * INTO b FROM public.batches WHERE id = en_batch FOR UPDATE;
    SELECT * INTO en FROM public.enrollments WHERE user_id = buyer AND batch_id = b.id FOR UPDATE;
    authority_at := clock_timestamp();
    IF NOT public.mentoring_rights_current_v1(o.id, authority_at) THEN
      RETURN jsonb_build_object('code', 'refused', 'reason', 'rights_not_current');
    END IF;
    IF en.status IS DISTINCT FROM 'aktif' OR b.program_id IS DISTINCT FROM mapped THEN
      RETURN jsonb_build_object('code', 'refused', 'reason', 'batch_unavailable');
    END IF;
    refusal := public.mentoring_enrollment_refusal_v1(buyer, mapped, o.tier_type, NULL, authority_at);
    IF refusal IS NOT NULL THEN RETURN jsonb_build_object('code', 'refused', 'reason', refusal); END IF;
    chosen := b.id; eid := en.id; original := en.checkout_order_id; src := en.enrollment_source; basis := en.tier;
  ELSE
    -- A no-seat snapshot only permits reuse. A concurrently freed seat must go through FIFO next time.
    IF p_reuse_only THEN RETURN jsonb_build_object('code', 'waiting', 'reason', 'queue_pending'); END IF;
    candidates := ARRAY(SELECT r.batch_id FROM public.mentoring_batch_registration r JOIN public.batches bb ON bb.id = r.batch_id
      WHERE r.is_open AND bb.program_id = mapped
        AND NOT EXISTS (SELECT 1 FROM public.enrollments x WHERE x.user_id = buyer AND x.batch_id = bb.id)
      ORDER BY r.batch_id);
    IF cardinality(candidates) = 0 THEN
      INSERT INTO public.mentoring_placement_waiting (order_id, reason) VALUES (o.id, 'no_open_batch')
      ON CONFLICT (order_id) DO UPDATE SET reason = excluded.reason, updated_at = clock_timestamp();
      RETURN jsonb_build_object('code', 'waiting', 'reason', 'no_open_batch');
    END IF;
    -- Batch rows then registration rows in id order; the registration row lock serializes the seat count.
    PERFORM 1 FROM public.batches WHERE id = ANY (candidates) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.mentoring_batch_registration WHERE batch_id = ANY (candidates) ORDER BY batch_id FOR UPDATE;
    authority_at := clock_timestamp();
    IF NOT public.mentoring_rights_current_v1(o.id, authority_at) THEN
      RETURN jsonb_build_object('code', 'refused', 'reason', 'rights_not_current');
    END IF;
    FOR cand IN SELECT r.batch_id, r.capacity FROM public.mentoring_batch_registration r
      WHERE r.batch_id = ANY (candidates) AND r.is_open
      ORDER BY public.mentoring_first_session_start_v1(r.batch_id) NULLS LAST, r.batch_id LOOP
      IF public.mentoring_registration_readiness_v1(cand.batch_id, cand.capacity) <> 'ready' THEN saw_unready := true; CONTINUE; END IF;
      SELECT count(*) INTO seats FROM public.enrollments WHERE batch_id = cand.batch_id AND status = 'aktif';
      IF seats >= cand.capacity THEN saw_full := true; CONTINUE; END IF;
      chosen := cand.batch_id;
      EXIT;
    END LOOP;
    IF chosen IS NULL THEN
      INSERT INTO public.mentoring_placement_waiting (order_id, reason)
        VALUES (o.id, CASE WHEN saw_full THEN 'batch_full' WHEN saw_unready THEN 'batch_not_ready' ELSE 'no_open_batch' END)
      ON CONFLICT (order_id) DO UPDATE SET reason = excluded.reason, updated_at = clock_timestamp();
      RETURN jsonb_build_object('code', 'waiting',
        'reason', CASE WHEN saw_full THEN 'batch_full' WHEN saw_unready THEN 'batch_not_ready' ELSE 'no_open_batch' END);
    END IF;
    SELECT * INTO b FROM public.batches WHERE id = chosen;
    eid := extensions.uuid_generate_v4(); original := o.id; src := 'web_checkout'; basis := o.tier_type;
  END IF;

  INSERT INTO public.checkout_bundle_placements_v2 (order_id, batch_id, enrollment_id, user_id, admin_id, scope_hash, tier_type,
    original_order_id, enrollment_source, basis_tier, auto_placed)
  VALUES (o.id, b.id, eid, buyer, actor, o.scope_hash, o.tier_type, original, src, basis, true) RETURNING * INTO a;
  IF NOT public.midtrans_placement_valid_v2(o.id, eid, buyer, b.id, a.basis_tier, original, src) THEN
    RAISE EXCEPTION 'Placement relational proof incomplete';
  END IF;
  IF en.id IS NULL THEN
    INSERT INTO public.mentoring_placement_permits (order_id, enrollment_id, user_id, batch_id, tier)
    VALUES (o.id, eid, buyer, b.id, o.tier_type);
    INSERT INTO public.enrollments (id, user_id, batch_id, status, enrollment_source, checkout_order_id, tier)
    VALUES (eid, buyer, b.id, 'aktif', src, original, o.tier_type);
    IF EXISTS (SELECT 1 FROM public.mentoring_placement_permits WHERE order_id = o.id) THEN
      RAISE EXCEPTION 'Placement permit was not consumed';
    END IF;
  END IF; -- Reused physical basis/provenance is never replaced by a financed increment.
  UPDATE public.users SET role = 'siswa' WHERE id = buyer AND role IS NULL;
  DELETE FROM public.mentoring_placement_waiting WHERE order_id = o.id;
  RETURN jsonb_build_object('code', 'placed', 'batch_id', b.id, 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.mentoring_place_order_v1(uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;

-- FIFO read-only scan. Run detailed proof only in paid-time order and stop after p_limit viable
-- candidates. Invalid snapshots are never cached; repair, lifecycle or enrollment changes can requalify them.
CREATE FUNCTION public.mentoring_queue_candidates_v1(p_program uuid, p_ready uuid[], p_target uuid, p_limit integer)
RETURNS TABLE (order_id uuid, paid_at timestamptz) LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE r record; target_paid timestamptz; n integer := 0;
BEGIN
  IF coalesce(cardinality(p_ready), 0) = 0 THEN RETURN; END IF;
  IF p_target IS NOT NULL THEN
    SELECT min(v.payment_recorded_at) INTO target_paid FROM public.payment_invoices v
      WHERE v.order_id = p_target AND v.contract_version IN (2, 3) AND v.payment_recorded AND v.status = 'paid'
        AND v.fulfillment_status = 'fulfilled';
    IF target_paid IS NULL THEN RETURN; END IF;
  END IF;
  FOR r IN SELECT o.id, o.user_id, o.tier_type, m.program_id, pay.paid_at
    FROM public.checkout_orders o
    JOIN public.checkout_bundle_materials_v2 m ON m.order_id = o.id AND m.user_id = o.user_id AND m.tier_type = o.tier_type
    JOIN public.marketing_programs mp ON mp.id = m.program_id AND mp.lms_program_id = p_program
    CROSS JOIN LATERAL (SELECT min(v.payment_recorded_at) AS paid_at FROM public.payment_invoices v
      WHERE v.order_id = o.id AND v.contract_version IN (2, 3) AND v.payment_recorded AND v.status = 'paid'
        AND v.fulfillment_status = 'fulfilled') pay
    WHERE o.order_kind = 'bundle' AND o.tier_type IN ('expert', 'complete') AND o.status = 'paid' AND pay.paid_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.checkout_bundle_placements_v2 x WHERE x.order_id = o.id)
      AND (p_target IS NULL OR (pay.paid_at, o.id) <= (target_paid, p_target))
    ORDER BY pay.paid_at, o.id LOOP
    IF public.mentoring_enrollment_refusal_v1(r.user_id, p_program, r.tier_type, p_ready) IS NOT NULL
      OR public.mentoring_paid_proof_refusal_v1(r.id, r.user_id, r.program_id) IS NOT NULL THEN CONTINUE; END IF;
    order_id := r.id; paid_at := r.paid_at;
    RETURN NEXT;
    n := n + 1;
    EXIT WHEN n >= p_limit;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.mentoring_queue_candidates_v1(uuid, uuid[], uuid, integer) FROM PUBLIC, anon, authenticated, service_role;

-- All automatic paths share the same switch and at most 20 row-locking attempts per call.
CREATE FUNCTION public.mentoring_fill_queue_internal_v1(p_program uuid, p_actor uuid, p_target uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r record; res jsonb; target_res jsonb; placed integer := 0; waiting integer := 0;
  ready uuid[]; shortage text; refusal text; buyer uuid; tier text; existing_batch uuid;
BEGIN
  IF NOT has_function_privilege('service_role', 'public.mentoring_auto_place_order_v1(uuid)', 'EXECUTE') THEN
    RETURN jsonb_build_object('code', 'unavailable', 'target', jsonb_build_object('code', 'unavailable'));
  END IF;
  SELECT array_agg(batch_id) FILTER (WHERE state = 'ready'),
    CASE WHEN bool_or(state = 'batch_full') THEN 'batch_full' WHEN count(*) > 0 THEN 'batch_not_ready' ELSE 'no_open_batch' END
    INTO ready, shortage FROM public.mentoring_open_seats_v1(p_program);
  IF p_target IS NOT NULL THEN
    SELECT o.user_id, o.tier_type, a.batch_id INTO buyer, tier, existing_batch FROM public.checkout_orders o
      LEFT JOIN public.checkout_bundle_placements_v2 a ON a.order_id = o.id WHERE o.id = p_target;
    IF existing_batch IS NOT NULL THEN
      target_res := jsonb_build_object('code', 'placed', 'batch_id', existing_batch, 'replayed', true);
    ELSE
      refusal := public.mentoring_enrollment_refusal_v1(buyer, p_program, tier, ready);
      IF refusal = 'no_open_batch' THEN
        target_res := jsonb_build_object('code', 'waiting', 'reason', CASE WHEN ready IS NULL THEN shortage ELSE refusal END);
      ELSIF refusal IS NOT NULL THEN
        target_res := jsonb_build_object('code', 'refused', 'reason', refusal);
      ELSIF ready IS NULL THEN
        -- No-seat exception: an upgrade may reuse an existing enrollment, never take a new seat.
        target_res := public.mentoring_place_order_v1(p_target, p_actor, p_program, true);
      END IF;
    END IF;
  END IF;
  IF target_res IS NOT NULL OR ready IS NULL THEN
    RETURN jsonb_build_object('placed', 0, 'waiting', 0, 'target', target_res);
  END IF;

  FOR r IN SELECT q.order_id FROM public.mentoring_queue_candidates_v1(p_program, ready, p_target, 20) q ORDER BY q.paid_at, q.order_id LOOP
    BEGIN
      res := public.mentoring_place_order_v1(r.order_id, p_actor, p_program);
    EXCEPTION WHEN OTHERS THEN
      res := jsonb_build_object('code', 'unavailable');
    END;
    IF r.order_id = p_target THEN target_res := res; END IF;
    IF res->>'code' = 'placed' THEN placed := placed + 1;
    ELSIF res->>'code' = 'waiting' THEN waiting := waiting + 1;
    END IF;
    -- Do not leapfrog a viable head after a transient failure or a capacity/readiness race.
    IF res->>'code' IN ('unavailable', 'waiting') THEN
      target_res := res;
      EXIT;
    END IF;
  END LOOP;
  IF p_target IS NOT NULL AND target_res IS NULL THEN
    SELECT batch_id INTO existing_batch FROM public.checkout_bundle_placements_v2 WHERE order_id = p_target;
    target_res := CASE WHEN FOUND THEN jsonb_build_object('code', 'placed', 'batch_id', existing_batch, 'replayed', true)
      ELSE jsonb_build_object('code', 'waiting', 'reason', 'queue_pending') END;
  END IF;
  RETURN jsonb_build_object('placed', placed, 'waiting', waiting, 'target', target_res);
END $$;
REVOKE ALL ON FUNCTION public.mentoring_fill_queue_internal_v1(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------- service entry point: order id only
CREATE FUNCTION public.mentoring_auto_place_order_v1(p_order_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s record; refusal text;
BEGIN
  IF current_setting('role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  BEGIN
    SELECT o.user_id, o.order_kind, o.tier_type, o.status, m.program_id AS material_program, m.user_id AS material_user,
      m.tier_type AS material_tier, mp.lms_program_id AS program, a.batch_id,
      EXISTS (SELECT FROM public.payment_invoices v WHERE v.order_id = o.id AND v.contract_version IN (2, 3)
        AND v.payment_recorded AND v.status = 'paid' AND v.fulfillment_status = 'fulfilled' AND v.payment_recorded_at IS NOT NULL) AS paid
    INTO s FROM public.checkout_orders o
    LEFT JOIN public.checkout_bundle_placements_v2 a ON a.order_id = o.id
    LEFT JOIN public.checkout_bundle_materials_v2 m ON m.order_id = o.id
    LEFT JOIN public.marketing_programs mp ON mp.id = m.program_id
    WHERE o.id = p_order_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('code', 'refused', 'reason', 'order_not_found'); END IF;
    IF s.batch_id IS NOT NULL THEN RETURN jsonb_build_object('code', 'placed', 'batch_id', s.batch_id, 'replayed', true); END IF;
    IF s.order_kind IS DISTINCT FROM 'bundle' OR s.tier_type IS NULL OR s.tier_type NOT IN ('expert', 'complete') THEN
      RETURN jsonb_build_object('code', 'refused', 'reason', 'not_eligible');
    END IF;
    IF s.status IS DISTINCT FROM 'paid' OR NOT s.paid THEN RETURN jsonb_build_object('code', 'refused', 'reason', 'not_paid'); END IF;
    IF s.material_user IS DISTINCT FROM s.user_id OR s.material_tier IS DISTINCT FROM s.tier_type THEN
      RETURN jsonb_build_object('code', 'refused', 'reason', 'scope_unverified');
    END IF;
    IF s.program IS NULL THEN RETURN jsonb_build_object('code', 'refused', 'reason', 'program_not_mapped'); END IF;
    refusal := public.mentoring_paid_proof_refusal_v1(p_order_id, s.user_id, s.material_program);
    IF refusal IS NOT NULL THEN RETURN jsonb_build_object('code', 'refused', 'reason', refusal); END IF;
    RETURN public.mentoring_fill_queue_internal_v1(s.program, NULL, p_order_id)->'target';
  EXCEPTION WHEN OTHERS THEN
    -- Sub-transaction rollback removed any partial placement/permit. Detail stays server-side.
    RETURN jsonb_build_object('code', 'unavailable');
  END;
END $$;
REVOKE ALL ON FUNCTION public.mentoring_auto_place_order_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mentoring_auto_place_order_v1(uuid) TO service_role;

-- Paid, eligible, still unplaced orders (earliest first) so the server can retry them. Order ids only.
CREATE FUNCTION public.list_mentoring_waiting_orders_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF current_setting('role', true) IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('order_id', q.order_id) ORDER BY q.paid_at, q.order_id) FROM (
    SELECT h.order_id, h.paid_at FROM (
      SELECT DISTINCT b.program_id FROM public.batches b JOIN public.mentoring_batch_registration r ON r.batch_id = b.id WHERE r.is_open
    ) p
    CROSS JOIN LATERAL (SELECT array_agg(s.batch_id) AS batches FROM public.mentoring_open_seats_v1(p.program_id) s WHERE s.state = 'ready') ready
    CROSS JOIN LATERAL public.mentoring_queue_candidates_v1(p.program_id, ready.batches, NULL, 1) h
    ORDER BY h.paid_at, h.order_id LIMIT 5) q), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.list_mentoring_waiting_orders_v1() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_mentoring_waiting_orders_v1() TO service_role;

CREATE FUNCTION public.mentoring_fill_registration_queue_v1(p_batch_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_readiness text; v_cap integer; v_open boolean; v_program uuid;
BEGIN
  PERFORM FROM public.users WHERE id = auth.uid() AND role = 'admin' FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('code', 'forbidden'); END IF;
  PERFORM FROM public.batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('code', 'batch_not_found'); END IF;
  SELECT capacity, is_open INTO v_cap, v_open FROM public.mentoring_batch_registration WHERE batch_id = p_batch_id;
  v_readiness := public.mentoring_registration_readiness_v1(p_batch_id, v_cap);
  IF NOT coalesce(v_open, false) OR v_readiness <> 'ready' THEN RETURN jsonb_build_object('code', 'not_open'); END IF;
  SELECT program_id INTO v_program FROM public.batches WHERE id = p_batch_id;
  RETURN jsonb_build_object('code', 'ok') || (public.mentoring_fill_queue_internal_v1(v_program, auth.uid(), NULL) - 'target');
END $$;
REVOKE ALL ON FUNCTION public.mentoring_fill_registration_queue_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mentoring_fill_registration_queue_v1(uuid) TO authenticated;

-- Opening registration also fills that program's queue. A failure here never blocks opening.
DO $patch_set$
DECLARE
  body text;
  original text := E'    INSERT INTO public.mentoring_batch_registration (batch_id, capacity, is_open) VALUES (p_batch_id, p_capacity, true)\n    ON CONFLICT (batch_id) DO UPDATE SET capacity = excluded.capacity, is_open = true;\n';
  addition text := E'    BEGIN\n      PERFORM public.mentoring_fill_queue_internal_v1((SELECT program_id FROM public.batches WHERE id = p_batch_id), auth.uid(), NULL);\n    EXCEPTION WHEN OTHERS THEN NULL;\n    END;\n';
BEGIN
  SELECT prosrc INTO body FROM pg_proc WHERE oid = 'public.set_mentoring_batch_registration_v1(uuid,boolean,integer)'::regprocedure
    AND prosecdef AND proowner = 'postgres'::regrole;
  IF body IS NULL OR md5(body) <> 'f28327fe113f7396b3f4baede7c846cb'
    OR (length(body) - length(replace(body, original, ''))) / length(original) <> 1
    OR strpos(body, '$mentoring_set$') > 0 THEN
    RAISE EXCEPTION 'Unrecognized stage-1 registration body; stop for review';
  END IF;
  EXECUTE 'CREATE OR REPLACE FUNCTION public.set_mentoring_batch_registration_v1(p_batch_id uuid, p_open boolean, p_capacity integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $mentoring_set$'
    || replace(body, original, original || addition) || '$mentoring_set$';
END
$patch_set$;

-- ---------------------------------------------------------------- buyer read model (own orders only, bounded)
CREATE FUNCTION public.get_my_mentoring_placements_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  items jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RETURN jsonb_build_object('code', 'forbidden'); END IF;
  SELECT coalesce(jsonb_agg(item ORDER BY created_at, order_id), '[]'::jsonb) INTO items FROM (
    SELECT o.id AS order_id, o.created_at,
      CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('order_id', o.id, 'state', 'placed', 'batch_id', a.batch_id)
        ELSE jsonb_build_object('order_id', o.id, 'state', 'waiting', 'reason', coalesce(w.reason, 'no_open_batch')) END AS item
    FROM public.checkout_orders o
    JOIN public.checkout_bundle_materials_v2 m ON m.order_id = o.id AND m.user_id = o.user_id
    LEFT JOIN public.checkout_bundle_placements_v2 a ON a.order_id = o.id
    LEFT JOIN public.mentoring_placement_waiting w ON w.order_id = o.id
    WHERE o.user_id = auth.uid() AND o.order_kind = 'bundle' AND o.tier_type IN ('expert', 'complete') AND o.status = 'paid'
      AND (a.id IS NULL OR (EXISTS (SELECT 1 FROM public.enrollments e WHERE e.id = a.enrollment_id AND e.user_id = o.user_id
            AND e.batch_id = a.batch_id AND e.status = 'aktif')
          AND public.midtrans_placement_valid_v2(a.order_id, a.enrollment_id, a.user_id, a.batch_id, a.basis_tier, a.original_order_id, a.enrollment_source)))
    ORDER BY o.created_at DESC, o.id LIMIT 50
  ) q;
  RETURN jsonb_build_object('code', 'ok', 'items', items);
END $$;
REVOKE ALL ON FUNCTION public.get_my_mentoring_placements_v1() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_mentoring_placements_v1() TO authenticated;

-- ---------------------------------------------------------------- postconditions (fail closed)
DO $post$
DECLARE
  guard_owner regrole := (SELECT proowner FROM pg_proc WHERE oid = 'public.guard_enrollments_canonical_order()'::regprocedure);
  f record;
BEGIN
  -- Every new object has the same owner as the protected guard and exactly the intended client ACL.
  FOR f IN SELECT p.oid, p.proname, p.proowner, p.prosecdef, p.proconfig, p.proacl FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('mentoring_consume_placement_permit_v1', 'mentoring_first_session_start_v1',
      'mentoring_rights_current_v1', 'mentoring_place_order_v1', 'mentoring_fill_queue_internal_v1', 'mentoring_auto_place_order_v1',
      'list_mentoring_waiting_orders_v1', 'mentoring_fill_registration_queue_v1', 'get_my_mentoring_placements_v1',
      'mentoring_open_seats_v1', 'mentoring_paid_proof_refusal_v1', 'mentoring_enrollment_refusal_v1', 'mentoring_queue_candidates_v1') LOOP
    IF f.proowner <> guard_owner THEN RAISE EXCEPTION 'New function % has an unexpected owner', f.proname; END IF;
    IF f.proname NOT IN ('mentoring_first_session_start_v1', 'mentoring_rights_current_v1', 'mentoring_open_seats_v1',
      'mentoring_paid_proof_refusal_v1', 'mentoring_enrollment_refusal_v1', 'mentoring_queue_candidates_v1') AND NOT f.prosecdef THEN
      RAISE EXCEPTION 'New function % must be SECURITY DEFINER', f.proname;
    END IF;
    IF f.proconfig IS DISTINCT FROM ARRAY['search_path=""'] THEN RAISE EXCEPTION 'New function % has an unexpected search_path', f.proname; END IF;
    IF has_function_privilege('anon', f.oid, 'EXECUTE')
      OR EXISTS (SELECT FROM aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) x WHERE x.grantee = 0)
      OR has_function_privilege('authenticated', f.oid, 'EXECUTE') IS DISTINCT FROM (f.proname IN ('mentoring_fill_registration_queue_v1', 'get_my_mentoring_placements_v1'))
      OR has_function_privilege('service_role', f.oid, 'EXECUTE') IS DISTINCT FROM (f.proname IN ('mentoring_auto_place_order_v1', 'list_mentoring_waiting_orders_v1')) THEN
      RAISE EXCEPTION 'New function % has an unexpected ACL', f.proname;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_class WHERE oid IN ('public.mentoring_placement_permits'::regclass, 'public.mentoring_placement_waiting'::regclass) AND relowner = guard_owner AND relrowsecurity) <> 2
    OR has_table_privilege('anon', 'public.mentoring_placement_permits', 'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('authenticated', 'public.mentoring_placement_permits', 'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('service_role', 'public.mentoring_placement_permits', 'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('authenticated', 'public.mentoring_placement_waiting', 'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('service_role', 'public.mentoring_placement_waiting', 'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Unexpected owner/RLS/ACL on the new private tables';
  END IF;
END
$post$;

COMMIT;
