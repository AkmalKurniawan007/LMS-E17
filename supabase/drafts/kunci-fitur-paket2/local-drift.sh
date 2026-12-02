# Sourced by run-isolated.sh in drift mode; prints SQL. Each case runs in a plpgsql subtransaction: the mutation
# plus the real script text (BEGIN/COMMIT removed) must raise the expected precheck error, and rolls back fully.
cat <<'SQL'
CREATE TEMP TABLE src(kind text PRIMARY KEY, body text);
SQL
for kind in apply rollback; do
  file="$here/$([[ $kind == apply ]] && echo 01_apply.sql || echo 02_rollback.sql)"
  printf "INSERT INTO src VALUES ('%s', \$srcfile\$" "$kind"; tr -d '\r' < "$file"; printf "\$srcfile\$);\n"
done
cat <<'SQL'
CREATE FUNCTION pg_temp.run_src(kind text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE regexp_replace((SELECT body FROM src WHERE src.kind = run_src.kind), '^BEGIN;|^COMMIT;', '', 'gn');
END $$;
CREATE FUNCTION pg_temp.mut_body(f regprocedure) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE replace(pg_get_functiondef(f), 'AS $function$', E'AS $function$ -- drift\n'); END $$;
CREATE FUNCTION pg_temp.drift(kind text, label text, mutation text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text;
BEGIN
  BEGIN
    EXECUTE mutation;
    PERFORM pg_temp.run_src(kind);
    RAISE SQLSTATE 'P0098' USING MESSAGE = 'accepted';
  EXCEPTION WHEN OTHERS THEN msg := SQLERRM;
  END;
  PERFORM pg_temp.ok(msg LIKE 'Paket 2 ' || kind || ' precheck:%', kind || ' rejects drift: ' || label || ' [' || msg || ']');
END $$;
CREATE FUNCTION pg_temp.drift_all(kind text, extra jsonb) RETURNS void LANGUAGE plpgsql AS $$
DECLARE r record; s text;
BEGIN
  FOR r IN
    SELECT f, sig FROM (VALUES
      ('app_can_submit_task_v1(uuid)'), ('midtrans_enrollment_authority_v2(uuid)'), ('midtrans_checkout_current_v2(uuid)'),
      ('midtrans_placement_valid_v2(uuid,uuid,uuid,uuid,text,uuid,text)')) v(f) CROSS JOIN LATERAL (SELECT 'public.' || f AS sig) x
    UNION ALL SELECT f, 'public.' || f FROM jsonb_array_elements_text(extra) f
  LOOP
    PERFORM pg_temp.drift(kind, r.f || ' body', format('SELECT pg_temp.mut_body(%L::regprocedure)', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' STRICT', format('ALTER FUNCTION %s STRICT', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' volatility flip', format('ALTER FUNCTION %s %s', r.sig,
      CASE WHEN (SELECT provolatile FROM pg_proc WHERE oid = r.sig::regprocedure) = 'v' THEN 'STABLE' ELSE 'VOLATILE' END));
    PERFORM pg_temp.drift(kind, r.f || ' LEAKPROOF', format('ALTER FUNCTION %s LEAKPROOF', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' PARALLEL SAFE', format('ALTER FUNCTION %s PARALLEL SAFE', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' COST', format('ALTER FUNCTION %s COST 101', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' search_path', format('ALTER FUNCTION %s SET search_path = public', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' extra config', format('ALTER FUNCTION %s SET statement_timeout = ''5s''', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' SECURITY flip',
      format('ALTER FUNCTION %s SECURITY %s', r.sig, CASE WHEN (SELECT prosecdef FROM pg_proc WHERE oid = r.sig::regprocedure) THEN 'INVOKER' ELSE 'DEFINER' END));
    PERFORM pg_temp.drift(kind, r.f || ' ACL anon', format('GRANT EXECUTE ON FUNCTION %s TO anon', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' ACL owner revoked', format('REVOKE EXECUTE ON FUNCTION %s FROM postgres', r.sig));
    PERFORM pg_temp.drift(kind, r.f || ' owner', format('CREATE ROLE drift_owner; ALTER FUNCTION %s OWNER TO drift_owner', r.sig));
  END LOOP;
  FOR s IN SELECT unnest(ARRAY[
      'app_can_submit_task_v1(uuid)', 'midtrans_enrollment_authority_v2(uuid)']) LOOP
    PERFORM pg_temp.drift(kind, s || ' config removed', format('ALTER FUNCTION public.%s RESET search_path', s));
  END LOOP;
  PERFORM pg_temp.drift(kind, 'definer ACL service_role revoked', 'REVOKE EXECUTE ON FUNCTION public.app_can_submit_task_v1(uuid) FROM service_role');
  PERFORM pg_temp.drift(kind, 'definer row_security removed', 'ALTER FUNCTION public.app_can_submit_task_v1(uuid) RESET row_security');
  PERFORM pg_temp.drift(kind, 'portfolio RLS disabled', 'ALTER TABLE public.portfolio_projects DISABLE ROW LEVEL SECURITY');
  PERFORM pg_temp.drift(kind, 'task_submissions RLS disabled', 'ALTER TABLE public.task_submissions DISABLE ROW LEVEL SECURITY');
  PERFORM pg_temp.drift(kind, 'extra portfolio policy', 'CREATE POLICY drift_extra ON public.portfolio_projects FOR ALL USING (true)');
  PERFORM pg_temp.drift(kind, 'extra task policy', 'CREATE POLICY drift_extra ON public.task_submissions FOR ALL USING (true)');
  PERFORM pg_temp.drift(kind, 'task submit policy text', 'ALTER POLICY lms_scope_self_submit ON public.task_submissions WITH CHECK (true)');
  PERFORM pg_temp.drift(kind, 'task submit policy roles', 'ALTER POLICY lms_scope_self_submit ON public.task_submissions TO anon');
  PERFORM pg_temp.drift(kind, 'portfolio SELECT text', 'ALTER POLICY "Users can view portfolio_projects" ON public.portfolio_projects USING (true)');
  PERFORM pg_temp.drift(kind, 'portfolio DELETE text', 'ALTER POLICY "Users can delete their draft portfolio_projects" ON public.portfolio_projects USING (auth.uid() = user_id)');
  PERFORM pg_temp.drift(kind, 'portfolio DELETE roles', 'ALTER POLICY "Users can delete their draft portfolio_projects" ON public.portfolio_projects TO authenticated');
  PERFORM pg_temp.drift(kind, 'portfolio INSERT text', 'ALTER POLICY "Users can create their own portfolio_projects" ON public.portfolio_projects WITH CHECK (true)');
  PERFORM pg_temp.drift(kind, 'portfolio INSERT roles', 'ALTER POLICY "Users can create their own portfolio_projects" ON public.portfolio_projects TO authenticated');
  PERFORM pg_temp.drift(kind, 'portfolio UPDATE using', 'ALTER POLICY "Users can update their portfolio_projects" ON public.portfolio_projects USING (true)');
  PERFORM pg_temp.drift(kind, 'portfolio UPDATE with_check', 'ALTER POLICY "Users can update their portfolio_projects" ON public.portfolio_projects WITH CHECK (true)');
END $$;

CREATE TEMP TABLE snap0 AS SELECT pg_temp.snapshot() AS value;
SELECT pg_temp.drift_all('apply', '[]');
-- helper already present blocks apply
SELECT pg_temp.drift('apply', 'portfolio helper pre-exists',
  'CREATE FUNCTION public.app_can_write_portfolio_v1(uuid) RETURNS boolean LANGUAGE sql AS ''SELECT false''');
SELECT pg_temp.ok(pg_temp.snapshot() = value, 'apply drift cases leave pg_proc/pg_policies unchanged') FROM snap0;
SELECT pg_temp.ok(NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'drift_owner'), 'drift cases leave no stray role');
SELECT pg_temp.run_src('apply');
CREATE TEMP TABLE snap1 AS SELECT pg_temp.snapshot() AS value;
SELECT pg_temp.drift_all('rollback', '["app_can_write_portfolio_v1(uuid)"]');
SELECT pg_temp.drift('rollback', 'new task body no longer ours',
  'SELECT pg_temp.mut_body(''public.app_can_submit_task_v1(uuid)''::regprocedure)');
SELECT pg_temp.ok(pg_temp.snapshot() = value, 'rollback drift cases leave applied state unchanged') FROM snap1;
SQL
