-- Applied to the shared Supabase database as migration 20261129055334 (mentoring_batch_registration_v1).
-- Exported verbatim from supabase_migrations.schema_migrations on 2026-11-30; md5 04e5d730c777c99046cc2a0c957e2619.
-- Offline draft only. Do not apply to any shared database as part of stage 1.
BEGIN;

CREATE TABLE public.mentoring_batch_registration (
  batch_id uuid PRIMARY KEY REFERENCES public.batches(id) ON DELETE CASCADE,
  capacity integer NOT NULL CHECK (capacity > 0),
  is_open boolean NOT NULL DEFAULT false
);
ALTER TABLE public.mentoring_batch_registration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mentoring_batch_registration FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.mentoring_registration_readiness_v1(p_batch_id uuid, p_capacity integer)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_batch public.batches%ROWTYPE;
  v_zone text;
  v_session record;
  v_day date;
  v_start timestamptz;
  v_end timestamptz;
  v_last_end timestamptz;
  v_last_order integer;
  v_first_start timestamptz;
  v_started boolean := false;
  v_url text[];
BEGIN
  SELECT * INTO v_batch FROM public.batches WHERE id = p_batch_id;
  IF NOT FOUND THEN RETURN 'batch_not_found'; END IF;
  IF v_batch.status NOT IN ('akan_datang', 'berjalan') THEN RETURN 'batch_ineligible'; END IF;
  IF v_batch.start_date IS NULL OR v_batch.end_date IS NULL
    OR NOT isfinite(v_batch.start_date) OR NOT isfinite(v_batch.end_date)
    OR v_batch.start_date > v_batch.end_date THEN RETURN 'invalid_batch_dates'; END IF;
  v_zone := CASE v_batch.timezone WHEN 'WIB' THEN 'Asia/Jakarta' WHEN 'WITA' THEN 'Asia/Makassar' WHEN 'WIT' THEN 'Asia/Jayapura' END;
  IF v_zone IS NULL THEN RETURN 'invalid_timezone'; END IF;
  IF NOT EXISTS (SELECT FROM public.marketing_programs WHERE lms_program_id = v_batch.program_id)
    THEN RETURN 'program_not_mapped'; END IF;
  IF NOT EXISTS (SELECT FROM public.batch_mentors bm JOIN public.users u ON u.id = bm.mentor_id
                 WHERE bm.batch_id = p_batch_id AND u.role = 'mentor') THEN RETURN 'mentor_required'; END IF;

  IF (SELECT count(*) FROM public.sessions s WHERE s.batch_id = p_batch_id AND s.session_type = 'online'
    AND s.status IS DISTINCT FROM 'cancelled' AND s.title <> 'Proyek Akhir [Sistem]') <> 4 THEN RETURN 'session_count'; END IF;
  FOR v_session IN
    SELECT s.order_number, s.scheduled_at, s.start_time, s.end_time, s.meeting_link, s.meeting_link_status,
      s.status, s.started_at, s.ended_at
    FROM public.sessions s WHERE s.batch_id = p_batch_id AND s.session_type = 'online'
      AND s.status IS DISTINCT FROM 'cancelled' AND s.title <> 'Proyek Akhir [Sistem]'
    ORDER BY s.order_number
  LOOP
    -- Admin stores a UTC date token plus separate wall-clock times, not a start instant.
    v_day := (v_session.scheduled_at AT TIME ZONE 'UTC')::date;
    IF v_day IS NULL OR v_day NOT BETWEEN v_batch.start_date AND v_batch.end_date
      OR v_session.start_time IS NULL OR v_session.end_time IS NULL
      OR v_session.end_time <= v_session.start_time OR v_session.end_time = time '24:00'
      THEN RETURN 'invalid_schedule'; END IF;
    v_start := (v_day + v_session.start_time) AT TIME ZONE v_zone;
    v_end := (v_day + v_session.end_time) AT TIME ZONE v_zone;
    IF v_session.order_number = v_last_order OR v_start < v_last_end THEN RETURN 'invalid_schedule'; END IF;
    v_last_end := v_end;
    v_last_order := v_session.order_number;
    v_first_start := coalesce(v_first_start, v_start);
    IF v_session.status IS DISTINCT FROM 'not_started' OR v_session.started_at IS NOT NULL OR v_session.ended_at IS NOT NULL
      THEN v_started := true; END IF;

    -- Accept conventional HTTPS links with a DNS hostname, optional port and no userinfo/whitespace.
    v_url := regexp_match(v_session.meeting_link,
      '^https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?::([0-9]{1,5}))?(?:[/?#][^[:space:][:cntrl:]\\]*)?$', 'i');
    IF v_session.meeting_link_status IS DISTINCT FROM 'approved' OR v_url IS NULL
      OR v_url[1]::integer NOT BETWEEN 1 AND 65535 THEN RETURN 'invalid_meeting_link'; END IF;
  END LOOP;
  IF v_started OR v_first_start <= clock_timestamp() THEN RETURN 'cutoff_passed'; END IF;
  IF p_capacity IS NOT NULL AND p_capacity < (SELECT count(*) FROM public.enrollments e
    WHERE e.batch_id = p_batch_id AND e.status = 'aktif') THEN RETURN 'capacity_below_active'; END IF;
  RETURN 'ready';
EXCEPTION WHEN datetime_field_overflow THEN
  RETURN 'invalid_schedule';
END;
$$;
REVOKE ALL ON FUNCTION public.mentoring_registration_readiness_v1(uuid, integer) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.get_mentoring_batch_registration_v1(p_batch_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_registration public.mentoring_batch_registration%ROWTYPE;
  v_readiness text;
BEGIN
  IF NOT EXISTS (SELECT FROM public.users WHERE id = auth.uid() AND role = 'admin') THEN
    RETURN jsonb_build_object('code', 'forbidden');
  END IF;
  SELECT * INTO v_registration FROM public.mentoring_batch_registration WHERE batch_id = p_batch_id;
  v_readiness := public.mentoring_registration_readiness_v1(p_batch_id, v_registration.capacity);
  IF v_readiness = 'batch_not_found' THEN RETURN jsonb_build_object('code', v_readiness); END IF;
  RETURN jsonb_build_object('code', 'ok', 'capacity', v_registration.capacity,
    'configured_open', coalesce(v_registration.is_open, false),
    'effective_open', coalesce(v_registration.is_open, false) AND v_readiness = 'ready', 'readiness', v_readiness);
END;
$$;

CREATE FUNCTION public.set_mentoring_batch_registration_v1(p_batch_id uuid, p_open boolean, p_capacity integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_readiness text;
BEGIN
  -- Keep the persisted authority valid through this mutation, including any batch lock wait.
  PERFORM FROM public.users WHERE id = auth.uid() AND role = 'admin' FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('code', 'forbidden'); END IF;
  -- Serialize registration changes for this batch, including the first open.
  PERFORM FROM public.batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('code', 'batch_not_found'); END IF;
  IF p_open IS NULL THEN RETURN jsonb_build_object('code', 'invalid_request'); END IF;
  IF p_open THEN
    IF p_capacity IS NULL OR p_capacity <= 0 THEN RETURN jsonb_build_object('code', 'invalid_capacity'); END IF;
    v_readiness := public.mentoring_registration_readiness_v1(p_batch_id, p_capacity);
    IF v_readiness <> 'ready' THEN RETURN jsonb_build_object('code', v_readiness); END IF;
    INSERT INTO public.mentoring_batch_registration (batch_id, capacity, is_open) VALUES (p_batch_id, p_capacity, true)
    ON CONFLICT (batch_id) DO UPDATE SET capacity = excluded.capacity, is_open = true;
  ELSE
    UPDATE public.mentoring_batch_registration SET is_open = false WHERE batch_id = p_batch_id AND is_open;
  END IF;
  RETURN public.get_mentoring_batch_registration_v1(p_batch_id);
END;
$$;
REVOKE ALL ON FUNCTION public.get_mentoring_batch_registration_v1(uuid), public.set_mentoring_batch_registration_v1(uuid, boolean, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_mentoring_batch_registration_v1(uuid), public.set_mentoring_batch_registration_v1(uuid, boolean, integer)
  TO authenticated;

COMMIT;
