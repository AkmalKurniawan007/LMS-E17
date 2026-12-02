-- DRAF OFFLINE. Kembali ke definisi sebelum pemberlakuan kunci Paket 2; tidak mengubah data.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;
LOCK TABLE public.portfolio_projects, public.task_submissions IN ACCESS EXCLUSIVE MODE;

DO $precheck$
DECLARE e record;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Paket 2 rollback precheck: run as postgres'; END IF;
  FOR e IN SELECT * FROM (VALUES
    ('app_can_submit_task_v1(uuid)', '49324883c719208b61052d2dc7392599', 'plpgsql', 's', true, 'boolean', ARRAY['p_task_id']),
    ('app_can_write_portfolio_v1(uuid)', 'a3030d0e69019d0d9c97b901b4e9095b', 'plpgsql', 's', true, 'boolean', ARRAY['p_batch_id']),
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
      RAISE EXCEPTION 'Paket 2 rollback precheck: function drift: %', e.signature;
    END IF;
  END LOOP;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.task_submissions'::regclass)
     OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='task_submissions') <> 4
     OR NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='task_submissions'
       AND policyname='lms_scope_self_submit' AND permissive='PERMISSIVE' AND roles=ARRAY['authenticated'::name]
       AND cmd='INSERT' AND qual IS NULL AND with_check =
       '((app_my_role() = ''siswa''::user_role) AND (user_id = auth.uid()) AND app_is_active_student(app_task_batch_id(task_id)) AND (feedback IS NULL) AND (feedback_by IS NULL) AND (feedback_at IS NULL) AND app_can_submit_task_v1(task_id))') THEN
    RAISE EXCEPTION 'Paket 2 rollback precheck: task submission policy drift';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.portfolio_projects'::regclass)
     OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='portfolio_projects') <> 4
     OR EXISTS (
       SELECT FROM (VALUES
         ('Users can create their own portfolio_projects', 'INSERT', NULL, $expr$((auth.uid() = user_id) AND ((app_my_role() = ANY (ARRAY['mentor'::user_role, 'admin'::user_role])) OR app_can_write_portfolio_v1(batch_id)))$expr$),
         ('Users can update their portfolio_projects', 'UPDATE', $expr$((auth.uid() = user_id) OR (EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::user_role) OR (users.role = 'admin'::user_role))))))$expr$, $expr$((EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::user_role) OR (users.role = 'admin'::user_role))))) OR ((auth.uid() = user_id) AND ((app_my_role() = ANY (ARRAY['mentor'::user_role, 'admin'::user_role])) OR app_can_write_portfolio_v1(batch_id))))$expr$),
         ('Users can delete their draft portfolio_projects', 'DELETE', $expr$((auth.uid() = user_id) AND (status = 'draft'::text))$expr$, NULL),
         ('Users can view portfolio_projects', 'SELECT', $expr$((auth.uid() = user_id) OR (is_showcase = true) OR (status = 'validated'::text) OR (EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::user_role) OR (users.role = 'admin'::user_role))))))$expr$, NULL)
       ) expected(name, cmd, qual, check_expr)
       WHERE NOT EXISTS (SELECT FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='portfolio_projects'
         AND p.policyname=expected.name AND p.cmd=expected.cmd AND p.roles=ARRAY['public'::name] AND p.permissive='PERMISSIVE'
         AND p.qual IS NOT DISTINCT FROM expected.qual AND p.with_check IS NOT DISTINCT FROM expected.check_expr)
     ) THEN
    RAISE EXCEPTION 'Paket 2 rollback precheck: portfolio policy drift';
  END IF;
END
$precheck$;

-- Exact body from migration 20261201144138; CREATE OR REPLACE preserves OID, ACL and owner.
CREATE OR REPLACE FUNCTION public.app_can_submit_task_v1(p_task_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET row_security = off AS $$
DECLARE
  v_final boolean;
  v_batch uuid;
  v_enrollment uuid;
BEGIN
  SELECT COALESCE(t.is_final_project, false), s.batch_id INTO v_final, v_batch
  FROM public.tasks t JOIN public.sessions s ON s.id = t.session_id WHERE t.id = p_task_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT v_final THEN RETURN true; END IF;
  SELECT e.id INTO v_enrollment FROM public.enrollments e
  WHERE e.batch_id = v_batch AND e.user_id = auth.uid() AND e.status = 'aktif';
  IF v_enrollment IS NULL THEN RETURN false; END IF;
  RETURN coalesce(public.midtrans_enrollment_authority_v2(v_enrollment) ->> 'effective_tier', '') IN ('complete', 'bootcamp');
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$;

ALTER POLICY "Users can create their own portfolio_projects" ON public.portfolio_projects
  WITH CHECK (auth.uid() = user_id);
-- ALTER POLICY cannot remove an explicit WITH CHECK and restore the implicit USING check.
DROP POLICY "Users can update their portfolio_projects" ON public.portfolio_projects;
CREATE POLICY "Users can update their portfolio_projects" ON public.portfolio_projects FOR UPDATE TO PUBLIC
  USING (auth.uid() = user_id OR EXISTS (
    SELECT 1 FROM public.users WHERE users.id = auth.uid() AND (users.role = 'mentor' OR users.role = 'admin')
  ));
DROP FUNCTION public.app_can_write_portfolio_v1(uuid) RESTRICT;

DO $postcheck$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.app_can_submit_task_v1(uuid)'::regprocedure)
       IS DISTINCT FROM 'cc2d867befe8dde3c8c8065836226aee'
     OR NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='portfolio_projects'
       AND policyname='Users can create their own portfolio_projects' AND with_check='(auth.uid() = user_id)')
     OR NOT EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='portfolio_projects'
       AND policyname='Users can update their portfolio_projects' AND with_check IS NULL AND qual=$expr$((auth.uid() = user_id) OR (EXISTS ( SELECT 1
   FROM users
  WHERE ((users.id = auth.uid()) AND ((users.role = 'mentor'::user_role) OR (users.role = 'admin'::user_role))))))$expr$) THEN
    RAISE EXCEPTION 'Paket 2 rollback postcheck failed';
  END IF;
END
$postcheck$;

NOTIFY pgrst, 'reload schema';
COMMIT;
