-- UNAPPLIED DRAFT. Admin WhatsApp payment notification delivery tracking (v1).
-- Production apply only by Main with explicit user approval. Does not modify existing tables/functions.
-- Assumes function owner (postgres) bypasses RLS (local superuser; production BYPASSRLS), as existing settlement RPCs do.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $pre$
BEGIN
  IF to_regclass('public.notification_outbox') IS NULL OR to_regclass('public.checkout_orders') IS NULL
     OR to_regclass('public.payment_invoices') IS NULL THEN
    RAISE EXCEPTION 'admin_whatsapp preflight: required base tables missing';
  END IF;
  IF to_regprocedure('public.app_is_admin()') IS NULL THEN
    RAISE EXCEPTION 'admin_whatsapp preflight: public.app_is_admin() missing';
  END IF;
END
$pre$;

CREATE TABLE IF NOT EXISTS public.admin_whatsapp_deliveries (
  outbox_event_id uuid PRIMARY KEY REFERENCES public.notification_outbox(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('processing','sent','failed','dead_letter','skipped')),
  attempts int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz,
  last_error text CHECK (last_error ~ '^[a-z0-9_]{1,40}$'),
  provider_ref text CHECK (length(provider_ref) <= 64),
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS admin_whatsapp_deliveries_retry_idx
  ON public.admin_whatsapp_deliveries (status, next_attempt_at);

ALTER TABLE public.admin_whatsapp_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_whatsapp_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY admin_whatsapp_deliveries_admin_read ON public.admin_whatsapp_deliveries
  AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.app_is_admin()));
REVOKE ALL ON TABLE public.admin_whatsapp_deliveries FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.admin_whatsapp_deliveries TO authenticated;

-- No backfill: every payment_settled event existing at apply time is marked skipped.
INSERT INTO public.admin_whatsapp_deliveries (outbox_event_id, status)
SELECT o.id, 'skipped' FROM public.notification_outbox o WHERE o.event_type = 'payment_settled'
ON CONFLICT (outbox_event_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.claim_admin_whatsapp_deliveries_v1(p_limit int)
RETURNS TABLE(delivery_id uuid, program_name text, tier_label text, amount bigint, order_ref text, settled_at timestamptz, environment text, attempts int)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit int := least(greatest(coalesce(p_limit, 1), 1), 20);
  v_new uuid[] := ARRAY[]::uuid[];
  v_retry uuid[] := ARRAY[]::uuid[];
BEGIN
  -- 1. New events: lock outbox rows (skip rows another drain holds); ON CONFLICT guards races.
  WITH cand AS (
    SELECT o.id
    FROM public.notification_outbox o
    WHERE o.event_type = 'payment_settled'
      AND NOT EXISTS (SELECT 1 FROM public.admin_whatsapp_deliveries d WHERE d.outbox_event_id = o.id)
    ORDER BY o.created_at, o.id
    LIMIT v_limit
    FOR NO KEY UPDATE OF o SKIP LOCKED
  ), ins AS (
    INSERT INTO public.admin_whatsapp_deliveries AS d (outbox_event_id, status, attempts, claimed_at, updated_at)
    SELECT cand.id, 'processing', 1, now(), now() FROM cand
    ON CONFLICT (outbox_event_id) DO NOTHING
    RETURNING d.outbox_event_id
  )
  SELECT coalesce(array_agg(ins.outbox_event_id), ARRAY[]::uuid[]) INTO v_new FROM ins;

  -- 2. Due retries and stale processing claims (> 5 minutes).
  IF cardinality(v_new) < v_limit THEN
    WITH due AS (
      SELECT d.outbox_event_id
      FROM public.admin_whatsapp_deliveries d
      WHERE (d.status = 'failed' AND d.next_attempt_at <= now())
         OR (d.status = 'processing' AND d.claimed_at < now() - interval '5 minutes')
      ORDER BY coalesce(d.next_attempt_at, d.claimed_at), d.outbox_event_id
      LIMIT v_limit - cardinality(v_new)
      FOR UPDATE SKIP LOCKED
    ), upd AS (
      UPDATE public.admin_whatsapp_deliveries d
      SET status = 'processing', attempts = d.attempts + 1, claimed_at = now(),
          next_attempt_at = NULL, updated_at = now()
      FROM due
      WHERE d.outbox_event_id = due.outbox_event_id
        AND ((d.status = 'failed' AND d.next_attempt_at <= now())
          OR (d.status = 'processing' AND d.claimed_at < now() - interval '5 minutes'))
      RETURNING d.outbox_event_id
    )
    SELECT coalesce(array_agg(upd.outbox_event_id), ARRAY[]::uuid[]) INTO v_retry FROM upd;
  END IF;

  -- 3. Message data only (no buyer name/email/phone).
  RETURN QUERY
  SELECT d.outbox_event_id,
         co.program_name,
         co.tier_label,
         round(co.amount)::bigint,
         left(o.order_id::text, 8),
         coalesce(pi.paid_at, pi.created_at),
         pi.environment,
         d.attempts
  FROM public.admin_whatsapp_deliveries d
  JOIN public.notification_outbox o ON o.id = d.outbox_event_id
  LEFT JOIN public.checkout_orders co ON co.id = o.order_id
  LEFT JOIN public.payment_invoices pi ON pi.id = o.invoice_id
  WHERE d.outbox_event_id = ANY (v_new || v_retry)
  ORDER BY o.created_at, d.outbox_event_id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.complete_admin_whatsapp_delivery_v1(p_delivery_id uuid, p_ok boolean, p_provider_ref text, p_error_code text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_attempts int;
  v_status text;
  v_ref text;
BEGIN
  IF p_delivery_id IS NULL OR p_ok IS NULL THEN
    RAISE EXCEPTION 'invalid delivery completion arguments' USING ERRCODE = '22023';
  END IF;
  IF NOT p_ok AND (p_error_code IS NULL
      OR p_error_code !~ '^(timeout|network|http_[0-9]{3}|provider_rejected|config_missing|invalid_response|other)$') THEN
    RAISE EXCEPTION 'invalid delivery error code' USING ERRCODE = '22023';
  END IF;

  SELECT d.attempts, d.status INTO v_attempts, v_status
  FROM public.admin_whatsapp_deliveries d
  WHERE d.outbox_event_id = p_delivery_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_status <> 'processing' THEN
    RETURN v_status;
  END IF;

  IF p_ok THEN
    v_ref := CASE WHEN p_provider_ref ~ '^[A-Za-z0-9._:-]{1,64}$' THEN p_provider_ref ELSE NULL END;
    UPDATE public.admin_whatsapp_deliveries d
    SET status = 'sent', sent_at = now(), provider_ref = v_ref, last_error = NULL,
        next_attempt_at = NULL, updated_at = now()
    WHERE d.outbox_event_id = p_delivery_id AND d.status = 'processing'
    RETURNING d.status INTO v_status;
  ELSE
    UPDATE public.admin_whatsapp_deliveries d
    SET status = CASE WHEN v_attempts >= 5 THEN 'dead_letter' ELSE 'failed' END,
        next_attempt_at = CASE
          WHEN v_attempts >= 5 THEN NULL
          WHEN v_attempts <= 1 THEN now() + interval '1 minute'
          WHEN v_attempts = 2 THEN now() + interval '5 minutes'
          WHEN v_attempts = 3 THEN now() + interval '15 minutes'
          ELSE now() + interval '60 minutes' END,
        last_error = p_error_code, updated_at = now()
    WHERE d.outbox_event_id = p_delivery_id AND d.status = 'processing'
    RETURNING d.status INTO v_status;
  END IF;
  RETURN v_status;
END
$fn$;

REVOKE ALL ON FUNCTION public.claim_admin_whatsapp_deliveries_v1(int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_admin_whatsapp_delivery_v1(uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_admin_whatsapp_deliveries_v1(int) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_admin_whatsapp_delivery_v1(uuid, boolean, text, text) TO service_role;

COMMIT;
