-- Catalog fingerprint of everything the draft could touch (function bodies/ACL/config/owner, table columns/ACL/constraints/triggers/RLS).
CREATE FUNCTION pg_temp.fp() RETURNS text LANGUAGE sql AS $$
  SELECT md5(concat_ws('|',
    (SELECT string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '-') || ':' ||
        p.proowner::regrole::text || ':' || coalesce(p.proconfig::text, '-') || ':' || p.prosecdef::text, ',' ORDER BY p.proname, p.oid::text)
      FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace),
    (SELECT string_agg(c.relname || ':' || coalesce(c.relacl::text, '-') || ':' || c.relowner::regrole::text || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' ||
        (SELECT coalesce(string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull::text || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), ',' ORDER BY a.attname), '')
           FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) || ':' ||
        (SELECT coalesce(string_agg(k.conname || ' ' || pg_get_constraintdef(k.oid), ',' ORDER BY k.conname), '') FROM pg_constraint k WHERE k.conrelid = c.oid) || ':' ||
        (SELECT coalesce(string_agg(t.tgname || ' ' || t.tgenabled::text || ' ' || pg_get_triggerdef(t.oid), ',' ORDER BY t.tgname), '') FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal) || ':' ||
        (SELECT coalesce(string_agg(pol.polname || ' ' || pol.polcmd::text, ',' ORDER BY pol.polname), '') FROM pg_policy pol WHERE pol.polrelid = c.oid), ',' ORDER BY c.relname)
      FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')))) $$;
