-- Offline draft only. Reverses 01_apply.sql. Refuses (whole transaction aborts) if any placement was made by the
-- automatic path, because those rows have no admin actor and cannot be represented once admin_id is NOT NULL again.
BEGIN;

DO $pre$
DECLARE
  body text;
  guard_permit text := E' IF TG_OP=''INSERT'' AND NEW.status=''aktif'' THEN\n'
    || E' IF public.mentoring_consume_placement_permit_v1(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier) THEN\n'
    || E' IF public.midtrans_placement_valid_v2(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier,NEW.checkout_order_id,NEW.enrollment_source) THEN RETURN NEW; END IF;\n'
    || E' END IF;\n END IF;\n';
  set_addition text := E'    BEGIN\n      PERFORM public.mentoring_fill_queue_internal_v1((SELECT program_id FROM public.batches WHERE id = p_batch_id), auth.uid(), NULL);\n    EXCEPTION WHEN OTHERS THEN NULL;\n    END;\n';
BEGIN
  IF to_regclass('public.mentoring_placement_permits') IS NULL OR to_regprocedure('public.mentoring_auto_place_order_v1(uuid)') IS NULL THEN
    RAISE EXCEPTION 'ABORT: the auto-placement draft is not applied';
  END IF;
  IF EXISTS (SELECT FROM public.checkout_bundle_placements_v2 WHERE auto_placed OR admin_id IS NULL) THEN
    RAISE EXCEPTION 'ABORT: automatic placements exist; rollback would orphan them';
  END IF;
  IF EXISTS (SELECT FROM public.mentoring_placement_permits) THEN
    RAISE EXCEPTION 'ABORT: an unconsumed placement permit exists; stop for review';
  END IF;
  SELECT prosrc INTO body FROM pg_proc WHERE oid = 'public.guard_enrollments_canonical_order()'::regprocedure;
  IF (length(body) - length(replace(body, guard_permit, ''))) / length(guard_permit) <> 1
    OR md5(replace(body, guard_permit, '')) <> '00d2bf06e8d61036dec3db785ffe68c0' THEN
    RAISE EXCEPTION 'ABORT: the installed guard is not the baseline plus the reviewed permit branch';
  END IF;
  SELECT prosrc INTO body FROM pg_proc WHERE oid = 'public.set_mentoring_batch_registration_v1(uuid,boolean,integer)'::regprocedure;
  IF (length(body) - length(replace(body, set_addition, ''))) / length(set_addition) <> 1
    OR md5(replace(body, set_addition, '')) <> 'f28327fe113f7396b3f4baede7c846cb' THEN
    RAISE EXCEPTION 'ABORT: the installed setter is not the stage-1 body plus the reviewed fill call';
  END IF;
END
$pre$;

-- Restore the exact baseline guard, then the stage-1 setter body; verify both by md5 after the restore.
DO $restore$
DECLARE
  body text;
  guard_permit text := E' IF TG_OP=''INSERT'' AND NEW.status=''aktif'' THEN\n'
    || E' IF public.mentoring_consume_placement_permit_v1(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier) THEN\n'
    || E' IF public.midtrans_placement_valid_v2(placement_order,NEW.id,NEW.user_id,NEW.batch_id,NEW.tier,NEW.checkout_order_id,NEW.enrollment_source) THEN RETURN NEW; END IF;\n'
    || E' END IF;\n END IF;\n';
  set_addition text := E'    BEGIN\n      PERFORM public.mentoring_fill_queue_internal_v1((SELECT program_id FROM public.batches WHERE id = p_batch_id), auth.uid(), NULL);\n    EXCEPTION WHEN OTHERS THEN NULL;\n    END;\n';
BEGIN
  SELECT prosrc INTO body FROM pg_proc WHERE oid = 'public.guard_enrollments_canonical_order()'::regprocedure;
  EXECUTE 'CREATE OR REPLACE FUNCTION public.guard_enrollments_canonical_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '''' AS $mentoring_guard$'
    || replace(body, guard_permit, '') || '$mentoring_guard$';
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.guard_enrollments_canonical_order()'::regprocedure) <> '00d2bf06e8d61036dec3db785ffe68c0' THEN
    RAISE EXCEPTION 'Guard restore verification failed';
  END IF;
  SELECT prosrc INTO body FROM pg_proc WHERE oid = 'public.set_mentoring_batch_registration_v1(uuid,boolean,integer)'::regprocedure;
  EXECUTE 'CREATE OR REPLACE FUNCTION public.set_mentoring_batch_registration_v1(p_batch_id uuid, p_open boolean, p_capacity integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $mentoring_set$'
    || replace(body, set_addition, '') || '$mentoring_set$';
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.set_mentoring_batch_registration_v1(uuid,boolean,integer)'::regprocedure) <> 'f28327fe113f7396b3f4baede7c846cb' THEN
    RAISE EXCEPTION 'Setter restore verification failed';
  END IF;
END
$restore$;

DROP FUNCTION public.mentoring_auto_place_order_v1(uuid);
DROP FUNCTION public.list_mentoring_waiting_orders_v1();
DROP FUNCTION public.mentoring_fill_registration_queue_v1(uuid);
DROP FUNCTION public.get_my_mentoring_placements_v1();
DROP FUNCTION public.mentoring_fill_queue_internal_v1(uuid, uuid, uuid);
DROP FUNCTION public.mentoring_place_order_v1(uuid, uuid, uuid, boolean);
DROP FUNCTION public.mentoring_queue_candidates_v1(uuid, uuid[], uuid, integer);
DROP FUNCTION public.mentoring_enrollment_refusal_v1(uuid, uuid, text, uuid[], timestamptz);
DROP FUNCTION public.mentoring_paid_proof_refusal_v1(uuid, uuid, uuid);
DROP FUNCTION public.mentoring_open_seats_v1(uuid);
DROP FUNCTION public.mentoring_rights_current_v1(uuid, timestamptz);
DROP FUNCTION public.mentoring_first_session_start_v1(uuid);
DROP FUNCTION public.mentoring_consume_placement_permit_v1(uuid, uuid, uuid, uuid, text);
DROP TABLE public.mentoring_placement_waiting;
DROP TABLE public.mentoring_placement_permits;

ALTER TABLE public.checkout_bundle_placements_v2 DROP CONSTRAINT checkout_bundle_placements_actor_v1;
ALTER TABLE public.checkout_bundle_placements_v2 ALTER COLUMN admin_id SET NOT NULL;
ALTER TABLE public.checkout_bundle_placements_v2 DROP COLUMN auto_placed;

DO $post$
BEGIN
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('mentoring_auto_place_order_v1', 'list_mentoring_waiting_orders_v1',
      'mentoring_fill_registration_queue_v1', 'get_my_mentoring_placements_v1', 'mentoring_fill_queue_internal_v1', 'mentoring_place_order_v1',
      'mentoring_rights_current_v1', 'mentoring_first_session_start_v1', 'mentoring_consume_placement_permit_v1', 'mentoring_open_seats_v1',
      'mentoring_queue_candidates_v1', 'mentoring_enrollment_refusal_v1', 'mentoring_paid_proof_refusal_v1'))
    OR to_regclass('public.mentoring_placement_permits') IS NOT NULL OR to_regclass('public.mentoring_placement_waiting') IS NOT NULL THEN
    RAISE EXCEPTION 'Rollback left new objects behind';
  END IF;
  IF (SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text, ',' ORDER BY attnum)
      FROM pg_attribute WHERE attrelid = 'public.checkout_bundle_placements_v2'::regclass AND attnum > 0 AND NOT attisdropped)
    IS DISTINCT FROM 'id:uuid:true,order_id:uuid:true,batch_id:uuid:true,enrollment_id:uuid:true,user_id:uuid:true,admin_id:uuid:true,scope_hash:text:true,tier_type:text:true,original_order_id:uuid:false,enrollment_source:text:true,basis_tier:text:true,created_at:timestamp with time zone:true' THEN
    RAISE EXCEPTION 'Placement columns were not restored';
  END IF;
END
$post$;

COMMIT;
