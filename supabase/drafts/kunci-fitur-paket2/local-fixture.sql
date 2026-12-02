-- Portfolio DDL/policies come from the applied migrations streamed before this file.
GRANT ALL ON public.portfolio_projects TO anon, authenticated, service_role;
-- The fixture's default privileges differ from these production owner-only helpers.
REVOKE ALL ON FUNCTION public.midtrans_enrollment_authority_v2(uuid),
  public.midtrans_checkout_current_v2(uuid),
  public.midtrans_placement_valid_v2(uuid,uuid,uuid,uuid,text,uuid,text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION pg_temp.snapshot() RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.proname) FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN
       ('app_can_submit_task_v1','app_can_write_portfolio_v1','midtrans_enrollment_authority_v2',
        'midtrans_placement_valid_v2','midtrans_checkout_current_v2')),
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.tablename, p.policyname) FROM pg_policies p
     WHERE p.schemaname = 'public' AND p.tablename IN ('portfolio_projects','task_submissions','quiz_attempts')))
$$;
CREATE TEMP TABLE baseline AS SELECT pg_temp.snapshot() AS value;

-- Run the write with a real database role; roll it back even if RLS allows it.
CREATE FUNCTION pg_temp.write_count(actor int, stmt text) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', pg_temp.id(1, actor)::text, true);
    SET LOCAL ROLE authenticated;
    EXECUTE stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE SQLSTATE 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
    WHEN insufficient_privilege THEN n := -1;
  END;
  RETURN n;
END $$;
CREATE FUNCTION pg_temp.submit(actor int, task int, owner_id int DEFAULT NULL) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.write_count(actor, format(
    'INSERT INTO public.task_submissions(task_id,user_id,file_url,submission_type) VALUES (%L,%L,''synthetic'',''link'')',
    pg_temp.id(30, task), pg_temp.id(1, coalesce(owner_id, actor))))
$$;
CREATE FUNCTION pg_temp.portfolio(actor int, batch int, owner_id int DEFAULT NULL) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.write_count(actor, format(
    'INSERT INTO public.portfolio_projects(user_id,title,batch_id) VALUES (%L,''synthetic'',%L)',
    pg_temp.id(1, coalesce(owner_id, actor)), CASE WHEN batch IS NOT NULL THEN pg_temp.id(4, batch) END))
$$;
CREATE FUNCTION pg_temp.move_portfolio(actor int, project int, batch int) RETURNS integer LANGUAGE sql AS $$
  SELECT pg_temp.write_count(actor, format('UPDATE public.portfolio_projects SET batch_id=%L WHERE id=%L',
    CASE WHEN batch IS NOT NULL THEN pg_temp.id(4, batch) END, pg_temp.id(31, project)))
$$;

SELECT pg_temp.ok(pg_temp.open_b(1, 30)->>'code' = 'ok' AND pg_temp.open_b(2, 30)->>'code' = 'ok', 'synthetic batches open');
SELECT pg_temp.mk_order(n, buyer, 1, tier, now() - (20-n) * interval '1 minute')
FROM (VALUES (1,12,'expert'), (2,13,'complete'), (3,14,'expert'), (4,14,'complete'),
             (5,19,'expert'), (6,19,'complete'), (7,20,'expert'), (8,20,'complete'),
             (9,21,'expert'), (10,21,'complete'), (11,22,'expert'), (12,22,'complete'),
             (13,23,'expert'), (14,24,'expert')) v(n,buyer,tier);
-- Unpaid (pending) upgrade order: never placed, so no placement evidence exists.
SELECT pg_temp.mk_order(15, 24, 1, 'complete', now(), 'pending');
SELECT pg_temp.ok(pg_temp.svc(n)->>'code' = 'placed', 'placed synthetic purchase ' || n)
FROM generate_series(1,14) n;
INSERT INTO public.enrollments(user_id,batch_id,status,enrollment_source,tier)
SELECT pg_temp.id(1,u), pg_temp.id(4,b), s::public.enrollment_status, 'manual_admin', t
FROM (VALUES (15,1,'aktif','bootcamp'), (16,1,'lulus','complete'),
             (17,1,'aktif','expert'), (17,2,'aktif','complete'), (18,1,'lulus','bootcamp'),
             (11,1,'aktif','bootcamp')) v(u,b,s,t);
-- Seed already-graduated production-shaped state; not a test of the graduation workflow.
BEGIN;
ALTER TABLE public.enrollments DISABLE TRIGGER trg_guard_enrollments_canonical_order;
UPDATE public.enrollments SET status='lulus' WHERE user_id IN (pg_temp.id(1,19),pg_temp.id(1,20),pg_temp.id(1,21),pg_temp.id(1,22),pg_temp.id(1,23),pg_temp.id(1,24));
ALTER TABLE public.enrollments ENABLE TRIGGER trg_guard_enrollments_canonical_order;
COMMIT;
-- Three different failures for graduate evidence: payment review, unavailable material, different program.
INSERT INTO public.checkout_midtrans_observations_v2(id,invoice_id,request,outcome)
VALUES (pg_temp.id(11,88),pg_temp.id(7,8),'{"transaction_status":"refund"}', 'needs_review');
INSERT INTO public.checkout_package_lifecycle_v2(evidence_id,state,audit_reference)
VALUES (pg_temp.id(10,10),'expired','synthetic expiry');
-- Introduce a mismatch between the placed program and the native batch program.
UPDATE public.checkout_bundle_materials_v2 SET program_id=pg_temp.id(3,2) WHERE order_id=pg_temp.id(5,12);

INSERT INTO public.tasks(id,session_id,title,deadline,order_number,is_final_project,is_bnsp)
SELECT pg_temp.id(30,n),s.id,'T'||n,now()+interval '9 days',n,f,false
FROM (VALUES (1,1,false),(2,2,false),(3,1,true),(4,1,NULL::boolean)) v(n,b,f)
JOIN public.sessions s ON s.batch_id=pg_temp.id(4,b) AND s.order_number=1;
INSERT INTO public.portfolio_projects(id,user_id,title,batch_id)
VALUES (pg_temp.id(31,12),pg_temp.id(1,12),'existing Paket 2 draft',pg_temp.id(4,1)),
       (pg_temp.id(31,17),pg_temp.id(1,17),'existing mixed draft',pg_temp.id(4,2));
INSERT INTO public.task_submissions(id,task_id,user_id,file_url,submission_type)
VALUES(pg_temp.id(32,12),pg_temp.id(30,3),pg_temp.id(1,12),'existing Paket 2 submission','link');
