-- Applied to the shared Supabase database as migration 20261202151241 (kunci_fitur_paket2_v1) on 2026-12-02.
-- md5 of applied content: e7597a4e283fabb98757fd404e4913a8. Source: supabase/drafts/kunci-fitur-paket2/01_apply.sql. Rollback: supabase/drafts/kunci-fitur-paket2/02_rollback.sql.
-- DRAF OFFLINE. Jangan jalankan sebelum review dan izin penerapan.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.portfolio_projects, public.task_submissions IN ACCESS EXCLUSIVE MODE;

DO $precheck$
DECLARE e record;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Paket 2 apply precheck: run as postgres'; END IF;
  IF to_regprocedure('public.app_can_write_portfolio_v1(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Paket 2 apply precheck: portfolio helper already exists';
  END IF;
  FOR e IN SELECT * FROM (VALUES
    ('app_can_submit_task_v1(uuid)', 'cc2d867befe8dde3c8c8065836226aee', 'plpgsql', 's', true, 'boolean', ARRAY['p_task_id']),
    ('midtrans_enrollment_authority_v2(uuid)', '994aa891980cc3d10519bfa58eecf93f', 'plpgsql', 'v', false, 'jsonb', ARRAY['p_enrollment_id']),
    ('midtrans_checkout_current_v2(uuid)', '604572c0f367bfe90b146885e753891d', 'plpgsql', 'v', false, 'jsonb', ARRAY['p_order_id']),
    ('midtrans_placement_valid_v2(uuid,uuid,uuid,uuid,text,uuid,text)', 'e9a75c5561362be0c77baa81bbc6ef56', 'sql', 's', false, 'boolean',
      ARRAY['p_order','p_enrollment','p_user','p_batch','p_tier','p_original','p_source'])
  ) v(signature, body_md5, lang, volatility, definer, rettype, args)
  LOOP
    IF NOT EXISTS (
      SELECT FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
      WHERE p.oid = to_regprocedure('public.' || e.signature) AND md5(p.prosrc) = e.body_md5
        AND p.proowner = 'postgres'::regrole AND l.lanname = e.lang AND p.prokind = 'f'
        AND p.provolatile::text = e.volatility AND p.prosecdef = e.definer
        AND NOT p.proisstrict AND NOT p.proretset AND NOT p.proleakproof AND p.proparallel = 'u'
        AND p.prorettype = to_regtype(e.rettype) AND p.proargnames = e.args
        AND p.procost = 100 AND p.prorows = 0 AND p.provariadic = 0 AND p.prosupport::oid = 0
        AND p.proargdefaults IS NULL AND p.proargmodes IS NULL AND p.proallargtypes IS NULL
        AND p.protrftypes IS NULL AND p.probin IS NULL AND p.prosqlbody IS NULL
        AND p.proconfig = CASE WHEN e.definer THEN ARRAY['search_path=""','row_security=off'] ELSE ARRAY['search_path=""'] END
        AND p.proacl::text[] = CASE WHEN e.definer THEN ARRAY['postgres=X/postgres','authenticated=X/postgres','service_role=X/postgres']
                                  ELSE ARRAY['postgres=X/postgres'] END
    ) THEN
      RAISE EXCEPTION 'Paket 2 apply precheck: function drift: %', e.signature;
    END IF;
  END LOOP;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.task_submissions'::regclass)
     OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='task_submissions') <> 4
     OR NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='task_submissions'
       AND policyname='lms_scope_self_submit' AND permissive='PERMISSIVE' AND roles=ARRAY['authenticated'::name]
       AND cmd='INSERT' AND qual IS NULL AND with_check =
       '((app_my_role() = ''siswa''::user_role) AND (user_id = auth.uid()) AND app_is_active_student(app_task_batch_id(task_id)) AND (feedback IS NULL) AND (feedback_by IS NULL) AND (feedback_at IS NULL) AND app_can_submit_task_v1(task_id))') THEN
    RAISE EXCEPTION 'Paket 2 apply precheck: task submission policy drift';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.portfolio_projects'::regclass)
     OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='portfolio_projects') <> 4
     OR EXISTS (
       SELECT FROM (VALUES
         ('Users can create their own portfolio_projects', 'INSERT', NULL, '(auth.uid() = user_id)'),
         ('Users can update their portfolio_projects', 'UPDATE', $expr$((auth.uid() = user_id) OR (EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::user_role) OR (users.role = 'admin'::user_role))))))$expr$, NULL),
         ('Users can delete their draft portfolio_projects', 'DELETE', $expr$((auth.uid() = user_id) AND (status = 'draft'::text))$expr$, NULL),
         ('Users can view portfolio_projects', 'SELECT', $expr$((auth.uid() = user_id) OR (is_showcase = true) OR (status = 'validated'::text) OR (EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::user_role) OR (users.role = 'admin'::user_role))))))$expr$, NULL)
       ) expected(name, cmd, qual, check_expr)
       WHERE NOT EXISTS (SELECT FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='portfolio_projects'
         AND p.policyname=expected.name AND p.cmd=expected.cmd AND p.roles=ARRAY['public'::name] AND p.permissive='PERMISSIVE'
         AND p.qual IS NOT DISTINCT FROM expected.qual AND p.with_check IS NOT DISTINCT FROM expected.check_expr)
     ) THEN
    RAISE EXCEPTION 'Paket 2 apply precheck: portfolio policy drift';
  END IF;
END
$precheck$;

CREATE OR REPLACE FUNCTION public.app_can_submit_task_v1(p_task_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $task$
BEGIN
  RETURN EXISTS (
    SELECT FROM public.tasks t
    JOIN public.sessions s ON s.id = t.session_id
    JOIN public.enrollments e ON e.batch_id = s.batch_id
    WHERE t.id = p_task_id AND e.user_id = auth.uid() AND e.status = 'aktif'
      AND public.midtrans_enrollment_authority_v2(e.id)->>'effective_tier' IN ('complete', 'bootcamp')
  );
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$task$;

CREATE FUNCTION public.app_can_write_portfolio_v1(p_batch_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $portfolio$
BEGIN
  IF public.app_my_role() IS DISTINCT FROM 'siswa'::public.user_role THEN RETURN false; END IF;
  IF EXISTS (
    SELECT FROM public.enrollments e
    WHERE e.user_id = auth.uid() AND (p_batch_id IS NULL OR e.batch_id = p_batch_id)
      AND e.status = 'lulus' AND e.tier IN ('complete', 'bootcamp')
  ) THEN RETURN true; END IF;

  RETURN EXISTS (
    SELECT FROM public.enrollments e
    WHERE e.user_id = auth.uid() AND (p_batch_id IS NULL OR e.batch_id = p_batch_id)
      AND CASE e.status
        WHEN 'aktif' THEN public.midtrans_enrollment_authority_v2(e.id)->>'effective_tier' IN ('complete', 'bootcamp')
        WHEN 'lulus' THEN EXISTS (
          SELECT FROM public.checkout_bundle_placements_v2 p
          JOIN public.checkout_bundle_materials_v2 m ON m.order_id = p.order_id
          JOIN public.marketing_programs mp ON mp.id = m.program_id
          JOIN public.batches b ON b.id = e.batch_id AND b.program_id = mp.lms_program_id
          WHERE p.enrollment_id = e.id AND p.tier_type = 'complete'
            AND e.tier IN ('expert', 'complete', 'bootcamp')
            AND CASE WHEN public.midtrans_placement_valid_v2(
              p.order_id, e.id, e.user_id, e.batch_id, e.tier, e.checkout_order_id, e.enrollment_source
            ) THEN public.midtrans_checkout_current_v2(p.order_id) @> '{"payment_state":"received","material_state":"available"}'::jsonb
            ELSE false END
        )
        ELSE false
      END
  );
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$portfolio$;

REVOKE ALL ON FUNCTION public.app_can_write_portfolio_v1(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.app_can_write_portfolio_v1(uuid) TO authenticated, service_role;

ALTER POLICY "Users can create their own portfolio_projects" ON public.portfolio_projects
  WITH CHECK (auth.uid() = user_id AND (public.app_my_role() IN ('mentor','admin') OR public.app_can_write_portfolio_v1(batch_id)));
ALTER POLICY "Users can update their portfolio_projects" ON public.portfolio_projects
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.users WHERE users.id = auth.uid() AND (users.role = 'mentor' OR users.role = 'admin'))
    OR (auth.uid() = user_id AND (public.app_my_role() IN ('mentor','admin') OR public.app_can_write_portfolio_v1(batch_id)))
  );

DO $postcheck$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
      ('app_can_submit_task_v1(uuid)', '49324883c719208b61052d2dc7392599', 'p_task_id'),
      ('app_can_write_portfolio_v1(uuid)', 'a3030d0e69019d0d9c97b901b4e9095b', 'p_batch_id')
    ) v(signature, body_md5, argname)
    WHERE NOT EXISTS (SELECT FROM pg_proc p
      WHERE p.oid = to_regprocedure('public.' || v.signature) AND md5(p.prosrc) = v.body_md5
        AND p.proargnames = ARRAY[v.argname] AND p.prorettype = 'boolean'::regtype
        AND p.proowner = 'postgres'::regrole AND p.prosecdef AND p.provolatile = 's' AND NOT p.proisstrict
        AND p.proconfig = ARRAY['search_path=""','row_security=off']
        AND p.proacl::text[] = ARRAY['postgres=X/postgres','authenticated=X/postgres','service_role=X/postgres'])
  ) OR EXISTS (
    SELECT FROM (VALUES
      ('Users can create their own portfolio_projects', $expr$((auth.uid() = user_id) AND ((app_my_role() = ANY (ARRAY['mentor'::user_role, 'admin'::user_role])) OR app_can_write_portfolio_v1(batch_id)))$expr$),
      ('Users can update their portfolio_projects', $expr$((EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::user_role) OR (users.role = 'admin'::user_role))))) OR ((auth.uid() = user_id) AND ((app_my_role() = ANY (ARRAY['mentor'::user_role, 'admin'::user_role])) OR app_can_write_portfolio_v1(batch_id))))$expr$)
    ) v(name, check_expr)
    WHERE NOT EXISTS (SELECT FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='portfolio_projects'
      AND p.policyname=v.name AND p.with_check=v.check_expr)
  ) THEN
    RAISE EXCEPTION 'Paket 2 apply postcheck failed';
  END IF;
END
$postcheck$;

NOTIFY pgrst, 'reload schema';
COMMIT;
