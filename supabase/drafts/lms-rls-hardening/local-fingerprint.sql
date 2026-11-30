CREATE FUNCTION pg_temp.lms_fingerprint() RETURNS text LANGUAGE sql AS $$
  SELECT md5(jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename, policyname) FROM pg_policies p WHERE schemaname = 'public'),
    (SELECT jsonb_agg(jsonb_build_array(c.relname, c.relrowsecurity, c.relforcerowsecurity, a.grantor, a.grantee, a.privilege_type, a.is_grantable)
       ORDER BY c.relname, a.grantor, a.grantee, a.privilege_type, a.is_grantable)
       FROM pg_class c LEFT JOIN LATERAL aclexplode(c.relacl) a ON true
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'),
    (SELECT jsonb_agg(ARRAY[p.oid::regprocedure::text, pg_get_functiondef(p.oid), p.proacl::text] ORDER BY p.oid::regprocedure::text)
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'),
    (SELECT jsonb_agg(ARRAY[c.relname, t.tgname, t.tgenabled::text, pg_get_triggerdef(t.oid)] ORDER BY c.relname, t.tgname)
       FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal)
  )::text);
$$;
CREATE TEMP TABLE lms_before AS SELECT pg_temp.lms_fingerprint() AS hash;
