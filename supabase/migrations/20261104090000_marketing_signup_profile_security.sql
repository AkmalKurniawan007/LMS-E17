-- SOURCE CANDIDATE ONLY / NOT APPLIED / NOT production-approved.
-- Catalog metadata only. Requires a compatible captured UNPATCHED baseline for preflight.
-- Stable deparsing context; no customer/Auth rows or target functions executed.
-- Operator only AFTER independent review, isolated PostgreSQL17 rehearsal and recovery gates.
BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = pg_catalog, public;

DO $precheck$
DECLARE drift jsonb;
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'STOP: selected SQL Editor role must be postgres' USING ERRCODE='42501';
  END IF;
WITH expected_objects AS (
  SELECT key AS object_key, value AS expected_value
  FROM jsonb_each($e17_manifest${
  "system:postgres_major": 17,
  "enum:public.user_role": ["admin","mentor","siswa"],
  "function:public.handle_new_user()": {"return_schema":"pg_catalog","return_type":"trigger","owner":"postgres","language":"plpgsql","config":null,"security_definer":true,"volatility":"v","parallel":"u","strict":false,"leakproof":false,"kind":"f","returns_set":false,"arg_count":0,"arg_defaults":0,"source_hashes":["cb1f924cf9bb5c7eda8754a53d1fea1b"],"acl":["PUBLIC|postgres|EXECUTE|false","anon|postgres|EXECUTE|false","authenticated|postgres|EXECUTE|false","postgres|postgres|EXECUTE|false","service_role|postgres|EXECUTE|false"],"effective_execute":{"anon":true,"authenticated":true,"service_role":true}},
  "function:public.guard_users_role()": {"return_schema":"pg_catalog","return_type":"trigger","owner":"postgres","language":"plpgsql","config":["search_path=public"],"security_definer":true,"volatility":"v","parallel":"u","strict":false,"leakproof":false,"kind":"f","returns_set":false,"arg_count":0,"arg_defaults":0,"source_hashes":["0f0a4d44f661925ff8f087b7a8033a2c"],"acl":["PUBLIC|postgres|EXECUTE|false","anon|postgres|EXECUTE|false","authenticated|postgres|EXECUTE|false","postgres|postgres|EXECUTE|false","service_role|postgres|EXECUTE|false"],"effective_execute":{"anon":true,"authenticated":true,"service_role":true}},
  "function:public.handle_marketing_signup()": {"return_schema":"pg_catalog","return_type":"trigger","owner":"postgres","language":"plpgsql","config":["search_path=public"],"security_definer":true,"volatility":"v","parallel":"u","strict":false,"leakproof":false,"kind":"f","returns_set":false,"arg_count":0,"arg_defaults":0,"source_hashes":["3760dd30635a07752f6be5ddeb5bc3fc"],"acl":["PUBLIC|postgres|EXECUTE|false","anon|postgres|EXECUTE|false","authenticated|postgres|EXECUTE|false","postgres|postgres|EXECUTE|false","service_role|postgres|EXECUTE|false"],"effective_execute":{"anon":true,"authenticated":true,"service_role":true}},
  "function:public.ensure_marketing_profile()": {"return_schema":"pg_catalog","return_type":"text","owner":"postgres","language":"plpgsql","config":["search_path=public"],"security_definer":true,"volatility":"v","parallel":"u","strict":false,"leakproof":false,"kind":"f","returns_set":false,"arg_count":0,"arg_defaults":0,"source_hashes":["a6c260fe2c973dd40421fa06d081f997"],"acl":["authenticated|postgres|EXECUTE|false","postgres|postgres|EXECUTE|false","service_role|postgres|EXECUTE|false"],"effective_execute":{"anon":false,"authenticated":true,"service_role":true}},
  "function:public.app_is_admin()": {"return_schema":"pg_catalog","return_type":"bool","owner":"postgres","language":"sql","config":["search_path=\"\""],"security_definer":true,"volatility":"s","parallel":"u","strict":false,"leakproof":false,"kind":"f","returns_set":false,"arg_count":0,"arg_defaults":0,"source_hashes":["900fe66c6d1834ba4e84da55a3222be8"],"acl":["authenticated|postgres|EXECUTE|false","postgres|postgres|EXECUTE|false","service_role|postgres|EXECUTE|false"],"effective_execute":{"anon":false,"authenticated":true,"service_role":true}},
  "function:public.app_my_role()": {"return_schema":"public","return_type":"user_role","owner":"postgres","language":"sql","config":["search_path=\"\""],"security_definer":true,"volatility":"s","parallel":"u","strict":false,"leakproof":false,"kind":"f","returns_set":false,"arg_count":0,"arg_defaults":0,"source_hashes":["6e4f6dff524d133049614584659709d5"],"acl":["authenticated|postgres|EXECUTE|false","postgres|postgres|EXECUTE|false","service_role|postgres|EXECUTE|false"],"effective_execute":{"anon":false,"authenticated":true,"service_role":true}},
  "function:public.update_marketing_leads_updated_at()": {"return_schema":"pg_catalog","return_type":"trigger","owner":"postgres","language":"plpgsql","config":null,"security_definer":false,"volatility":"v","parallel":"u","strict":false,"leakproof":false,"kind":"f","returns_set":false,"arg_count":0,"arg_defaults":0,"source_hashes":["749d6e72e457701152e365704cde3807"],"acl":["PUBLIC|postgres|EXECUTE|false","anon|postgres|EXECUTE|false","authenticated|postgres|EXECUTE|false","postgres|postgres|EXECUTE|false","service_role|postgres|EXECUTE|false"],"effective_execute":{"anon":true,"authenticated":true,"service_role":true}},
  "table:public.users": {"owner":"postgres","kind":"r","rls":true,"force_rls":false,"acl":["anon|postgres|DELETE|false","anon|postgres|INSERT|false","anon|postgres|MAINTAIN|false","anon|postgres|REFERENCES|false","anon|postgres|SELECT|false","anon|postgres|TRIGGER|false","anon|postgres|TRUNCATE|false","anon|postgres|UPDATE|false","authenticated|postgres|DELETE|false","authenticated|postgres|INSERT|false","authenticated|postgres|MAINTAIN|false","authenticated|postgres|REFERENCES|false","authenticated|postgres|SELECT|false","authenticated|postgres|TRIGGER|false","authenticated|postgres|TRUNCATE|false","authenticated|postgres|UPDATE|false","postgres|postgres|DELETE|false","postgres|postgres|INSERT|false","postgres|postgres|MAINTAIN|false","postgres|postgres|REFERENCES|false","postgres|postgres|SELECT|false","postgres|postgres|TRIGGER|false","postgres|postgres|TRUNCATE|false","postgres|postgres|UPDATE|false","service_role|postgres|DELETE|false","service_role|postgres|INSERT|false","service_role|postgres|MAINTAIN|false","service_role|postgres|REFERENCES|false","service_role|postgres|SELECT|false","service_role|postgres|TRIGGER|false","service_role|postgres|TRUNCATE|false","service_role|postgres|UPDATE|false"]},
  "table:public.marketing_leads": {"owner":"postgres","kind":"r","rls":true,"force_rls":false,"acl":["anon|postgres|DELETE|false","anon|postgres|INSERT|false","anon|postgres|MAINTAIN|false","anon|postgres|REFERENCES|false","anon|postgres|SELECT|false","anon|postgres|TRIGGER|false","anon|postgres|TRUNCATE|false","anon|postgres|UPDATE|false","authenticated|postgres|DELETE|false","authenticated|postgres|INSERT|false","authenticated|postgres|MAINTAIN|false","authenticated|postgres|REFERENCES|false","authenticated|postgres|SELECT|false","authenticated|postgres|TRIGGER|false","authenticated|postgres|TRUNCATE|false","authenticated|postgres|UPDATE|false","postgres|postgres|DELETE|false","postgres|postgres|INSERT|false","postgres|postgres|MAINTAIN|false","postgres|postgres|REFERENCES|false","postgres|postgres|SELECT|false","postgres|postgres|TRIGGER|false","postgres|postgres|TRUNCATE|false","postgres|postgres|UPDATE|false","service_role|postgres|DELETE|false","service_role|postgres|INSERT|false","service_role|postgres|MAINTAIN|false","service_role|postgres|REFERENCES|false","service_role|postgres|SELECT|false","service_role|postgres|TRIGGER|false","service_role|postgres|TRUNCATE|false","service_role|postgres|UPDATE|false"]},
  "columns:public.users": [{"number":1,"name":"id","type_schema":"pg_catalog","type":"uuid","typmod":-1,"not_null":true,"default":null,"identity":"","generated":"","acl":null},{"number":2,"name":"email","type_schema":"pg_catalog","type":"varchar","typmod":-1,"not_null":true,"default":null,"identity":"","generated":"","acl":null},{"number":3,"name":"full_name","type_schema":"pg_catalog","type":"varchar","typmod":-1,"not_null":true,"default":null,"identity":"","generated":"","acl":null},{"number":4,"name":"role","type_schema":"public","type":"user_role","typmod":-1,"not_null":false,"default":"'siswa'::user_role","identity":"","generated":"","acl":null},{"number":5,"name":"avatar_url","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":6,"name":"created_at","type_schema":"pg_catalog","type":"timestamptz","typmod":-1,"not_null":false,"default":"now()","identity":"","generated":"","acl":null},{"number":7,"name":"username","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":8,"name":"tagline","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":9,"name":"bio","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":10,"name":"portfolio_status","type_schema":"pg_catalog","type":"bool","typmod":-1,"not_null":false,"default":"true","identity":"","generated":"","acl":null},{"number":11,"name":"phone","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":12,"name":"domicile","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":13,"name":"birth_date","type_schema":"pg_catalog","type":"date","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":14,"name":"institution","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null}],
  "columns:public.marketing_leads": [{"number":1,"name":"id","type_schema":"pg_catalog","type":"uuid","typmod":-1,"not_null":true,"default":"gen_random_uuid()","identity":"","generated":"","acl":null},{"number":2,"name":"full_name","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":true,"default":null,"identity":"","generated":"","acl":null},{"number":3,"name":"email","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":true,"default":null,"identity":"","generated":"","acl":null},{"number":4,"name":"phone","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":5,"name":"program_interest","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":6,"name":"source","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":true,"default":"'web_register'::text","identity":"","generated":"","acl":null},{"number":7,"name":"status","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":true,"default":"'new'::text","identity":"","generated":"","acl":null},{"number":8,"name":"notes","type_schema":"pg_catalog","type":"text","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":9,"name":"converted_user_id","type_schema":"pg_catalog","type":"uuid","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":10,"name":"converted_at","type_schema":"pg_catalog","type":"timestamptz","typmod":-1,"not_null":false,"default":null,"identity":"","generated":"","acl":null},{"number":11,"name":"last_activity","type_schema":"pg_catalog","type":"timestamptz","typmod":-1,"not_null":false,"default":"now()","identity":"","generated":"","acl":null},{"number":12,"name":"created_at","type_schema":"pg_catalog","type":"timestamptz","typmod":-1,"not_null":true,"default":"now()","identity":"","generated":"","acl":null},{"number":13,"name":"updated_at","type_schema":"pg_catalog","type":"timestamptz","typmod":-1,"not_null":true,"default":"now()","identity":"","generated":"","acl":null}],
  "constraint:public.users.users_pkey": {"type":"p","definition":"PRIMARY KEY (id)","columns":[1],"validated":true,"deferrable":false,"deferred":false,"no_inherit":true,"foreign_schema":null,"foreign_table":null,"foreign_columns":null,"on_delete":" ","on_update":" ","match":" "},
  "constraint:public.users.users_email_key": {"type":"u","definition":"UNIQUE (email)","columns":[2],"validated":true,"deferrable":false,"deferred":false,"no_inherit":true,"foreign_schema":null,"foreign_table":null,"foreign_columns":null,"on_delete":" ","on_update":" ","match":" "},
  "constraint:public.users.users_username_key": {"type":"u","definition":"UNIQUE (username)","columns":[7],"validated":true,"deferrable":false,"deferred":false,"no_inherit":true,"foreign_schema":null,"foreign_table":null,"foreign_columns":null,"on_delete":" ","on_update":" ","match":" "},
  "constraint:public.marketing_leads.marketing_leads_pkey": {"type":"p","definition":"PRIMARY KEY (id)","columns":[1],"validated":true,"deferrable":false,"deferred":false,"no_inherit":true,"foreign_schema":null,"foreign_table":null,"foreign_columns":null,"on_delete":" ","on_update":" ","match":" "},
  "constraint:public.marketing_leads.marketing_leads_email_key": {"type":"u","definition":"UNIQUE (email)","columns":[3],"validated":true,"deferrable":false,"deferred":false,"no_inherit":true,"foreign_schema":null,"foreign_table":null,"foreign_columns":null,"on_delete":" ","on_update":" ","match":" "},
  "constraint:public.marketing_leads.marketing_leads_converted_user_fkey": {"type":"f","definition":"FOREIGN KEY (converted_user_id) REFERENCES users(id) ON DELETE SET NULL","columns":[9],"validated":true,"deferrable":false,"deferred":false,"no_inherit":true,"foreign_schema":"public","foreign_table":"users","foreign_columns":[1],"on_delete":"n","on_update":"a","match":"s"},
  "constraint:public.marketing_leads.marketing_leads_source_check": {"type":"c","definition":"CHECK ((source = ANY (ARRAY['web_register'::text, 'web_checkout_guest'::text, 'whatsapp_form'::text, 'imported'::text])))","columns":[6],"validated":true,"deferrable":false,"deferred":false,"no_inherit":false,"foreign_schema":null,"foreign_table":null,"foreign_columns":null,"on_delete":" ","on_update":" ","match":" "},
  "constraint:public.marketing_leads.marketing_leads_status_check": {"type":"c","definition":"CHECK ((status = ANY (ARRAY['new'::text, 'contacted'::text, 'interested'::text, 'converted'::text, 'lost'::text])))","columns":[7],"validated":true,"deferrable":false,"deferred":false,"no_inherit":false,"foreign_schema":null,"foreign_table":null,"foreign_columns":null,"on_delete":" ","on_update":" ","match":" "},
  "trigger:public.users.guard_users_role_trg": {"type":23,"enabled":"O","attributes":"","arguments":"","when":null,"function_schema":"public","function_name":"guard_users_role","function_args":0},
  "trigger:auth.users.on_auth_user_created": {"type":5,"enabled":"O","attributes":"","arguments":"","when":null,"function_schema":"public","function_name":"handle_new_user","function_args":0},
  "trigger:auth.users.on_marketing_signup": {"type":5,"enabled":"O","attributes":"","arguments":"","when":null,"function_schema":"public","function_name":"handle_marketing_signup","function_args":0},
  "trigger:public.marketing_leads.trg_marketing_leads_updated_at": {"type":19,"enabled":"O","attributes":"","arguments":"","when":null,"function_schema":"public","function_name":"update_marketing_leads_updated_at","function_args":0},
  "policy:public.marketing_leads.admin_full_access_marketing_leads": {"command":"*","permissive":true,"roles":["authenticated"],"using":"(EXISTS ( SELECT 1\n   FROM users\n  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::user_role))))","check":"(EXISTS ( SELECT 1\n   FROM users\n  WHERE ((users.id = auth.uid()) AND (users.role = 'admin'::user_role))))"},
  "policy:public.marketing_leads.public_insert_marketing_leads": {"command":"a","permissive":true,"roles":["anon","authenticated"],"using":null,"check":"true"},
  "policy:public.users.users_delete_admin": {"command":"d","permissive":true,"roles":["authenticated"],"using":"app_is_admin()","check":null},
  "policy:public.users.users_insert_own_or_admin": {"command":"a","permissive":true,"roles":["authenticated"],"using":null,"check":"(app_is_admin() OR ((id = auth.uid()) AND (role IS NULL)))"},
  "policy:public.users.users_select_own": {"command":"r","permissive":true,"roles":["authenticated"],"using":"(id = auth.uid())","check":null},
  "policy:public.users.users_select_staff": {"command":"r","permissive":true,"roles":["authenticated"],"using":"(app_my_role() = ANY (ARRAY['admin'::user_role, 'mentor'::user_role]))","check":null},
  "policy:public.users.users_update_admin": {"command":"w","permissive":true,"roles":["authenticated"],"using":"app_is_admin()","check":"app_is_admin()"},
  "policy:public.users.users_update_own": {"command":"w","permissive":true,"roles":["authenticated"],"using":"(id = auth.uid())","check":"((id = auth.uid()) AND (NOT (role IS DISTINCT FROM app_my_role())))"}
}$e17_manifest$::jsonb)
),
-- E17_CATALOG_CONTRACT_BEGIN
actual_objects(object_key, actual_value) AS (
  SELECT 'system:postgres_major', to_jsonb(current_setting('server_version_num')::integer / 10000)
  UNION ALL
  SELECT 'enum:public.user_role', to_jsonb(array_agg(e.enumlabel::text ORDER BY e.enumsortorder))
  FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid=e.enumtypid
  JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
  WHERE n.nspname='public' AND t.typname='user_role' GROUP BY t.oid
  UNION ALL
  SELECT 'function:public.' || p.proname || '()', jsonb_build_object(
    'return_schema', rtn.nspname, 'return_type', rt.typname,
    'owner', pg_get_userbyid(p.proowner), 'language', l.lanname,
    'config', to_jsonb(p.proconfig), 'security_definer', p.prosecdef,
    'volatility', p.provolatile, 'parallel', p.proparallel, 'strict', p.proisstrict,
    'leakproof', p.proleakproof, 'kind', p.prokind, 'returns_set', p.proretset,
    'arg_count', p.pronargs, 'arg_defaults', p.pronargdefaults,
    'source_hash', md5(p.prosrc),
    'acl', (SELECT jsonb_agg(entry ORDER BY entry COLLATE "C") FROM (
      SELECT (CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END)
        || '|' || pg_get_userbyid(x.grantor) || '|' || x.privilege_type || '|' || x.is_grantable::text AS entry
      FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f',p.proowner))) x
    ) acl),
    'effective_execute', jsonb_build_object(
      'anon', has_function_privilege('anon',p.oid,'EXECUTE'),
      'authenticated', has_function_privilege('authenticated',p.oid,'EXECUTE'),
      'service_role', has_function_privilege('service_role',p.oid,'EXECUTE'))
  )
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  JOIN pg_catalog.pg_type rt ON rt.oid=p.prorettype JOIN pg_catalog.pg_namespace rtn ON rtn.oid=rt.typnamespace
  JOIN pg_catalog.pg_language l ON l.oid=p.prolang
  WHERE n.nspname='public' AND p.proname IN (
    'handle_new_user','guard_users_role','handle_marketing_signup','ensure_marketing_profile',
    'app_is_admin','app_my_role','update_marketing_leads_updated_at')
  UNION ALL
  SELECT 'table:public.' || c.relname, jsonb_build_object(
    'owner', pg_get_userbyid(c.relowner), 'kind', c.relkind,
    'rls', c.relrowsecurity, 'force_rls', c.relforcerowsecurity,
    'acl', (SELECT jsonb_agg(entry ORDER BY entry COLLATE "C") FROM (
      SELECT (CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END)
        || '|' || pg_get_userbyid(x.grantor) || '|' || x.privilege_type || '|' || x.is_grantable::text AS entry
      FROM pg_catalog.aclexplode(COALESCE(c.relacl,pg_catalog.acldefault('r',c.relowner))) x
    ) acl)
  )
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname IN ('users','marketing_leads')
  UNION ALL
  SELECT 'columns:public.' || c.relname, jsonb_agg(jsonb_build_object(
    'number', a.attnum, 'name', a.attname, 'type_schema', tn.nspname, 'type', ty.typname,
    'typmod', a.atttypmod, 'not_null', a.attnotnull, 'default', pg_get_expr(d.adbin,d.adrelid,false),
    'identity', a.attidentity, 'generated', a.attgenerated, 'acl', to_jsonb(a.attacl)
  ) ORDER BY a.attnum)
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
  JOIN pg_catalog.pg_type ty ON ty.oid=a.atttypid JOIN pg_catalog.pg_namespace tn ON tn.oid=ty.typnamespace
  LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  WHERE n.nspname='public' AND c.relname IN ('users','marketing_leads') GROUP BY c.oid,c.relname
  UNION ALL
  SELECT 'constraint:public.' || c.relname || '.' || con.conname, jsonb_build_object(
    'type', con.contype, 'definition', pg_get_constraintdef(con.oid,false),
    'columns', to_jsonb(con.conkey), 'validated', con.convalidated,
    'deferrable', con.condeferrable, 'deferred', con.condeferred, 'no_inherit', con.connoinherit,
    'foreign_schema', rn.nspname, 'foreign_table', rc.relname, 'foreign_columns', to_jsonb(con.confkey),
    'on_delete', con.confdeltype, 'on_update', con.confupdtype, 'match', con.confmatchtype
  )
  FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class c ON c.oid=con.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  LEFT JOIN pg_catalog.pg_class rc ON rc.oid=con.confrelid
  LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid=rc.relnamespace
  WHERE n.nspname='public' AND c.relname IN ('users','marketing_leads')
  UNION ALL
  SELECT 'trigger:' || n.nspname || '.' || c.relname || '.' || t.tgname, jsonb_build_object(
    'type', t.tgtype, 'enabled', t.tgenabled, 'attributes', t.tgattr::text,
    'arguments', encode(t.tgargs,'hex'), 'when', pg_get_expr(t.tgqual,t.tgrelid,false),
    'function_schema', pn.nspname, 'function_name', p.proname, 'function_args', p.pronargs
  )
  FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid
  JOIN pg_catalog.pg_namespace pn ON pn.oid=p.pronamespace
  WHERE NOT t.tgisinternal AND ((n.nspname='auth' AND c.relname='users')
    OR (n.nspname='public' AND c.relname IN ('users','marketing_leads')))
  UNION ALL
  SELECT 'policy:public.' || c.relname || '.' || pol.polname, jsonb_build_object(
    'command', pol.polcmd, 'permissive', pol.polpermissive,
    'roles', (SELECT jsonb_agg(role_name ORDER BY role_name COLLATE "C") FROM (
      SELECT CASE WHEN role_oid=0 THEN 'PUBLIC' ELSE pg_get_userbyid(role_oid) END AS role_name
      FROM unnest(pol.polroles) role_oid
    ) roles),
    'using', pg_get_expr(pol.polqual,pol.polrelid,false),
    'check', pg_get_expr(pol.polwithcheck,pol.polrelid,false)
  )
  FROM pg_catalog.pg_policy pol JOIN pg_catalog.pg_class c ON c.oid=pol.polrelid
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname IN ('users','marketing_leads')
),
comparisons AS (
  SELECT COALESCE(e.object_key,a.object_key) AS object_key, e.expected_value, a.actual_value,
    CASE
      WHEN e.object_key IS NULL OR a.object_key IS NULL THEN 'FAIL'
      WHEN e.object_key LIKE 'function:%' THEN CASE
        WHEN (a.actual_value - 'source_hash') IS NOT DISTINCT FROM (e.expected_value - 'source_hashes')
          AND ((e.expected_value -> 'source_hashes') ? (a.actual_value ->> 'source_hash')) THEN 'PASS'
        ELSE 'FAIL' END
      WHEN a.actual_value IS NOT DISTINCT FROM e.expected_value THEN 'PASS'
      ELSE 'FAIL'
    END AS match_status
  FROM expected_objects e FULL OUTER JOIN actual_objects a ON a.object_key=e.object_key
)
-- E17_CATALOG_CONTRACT_END
SELECT jsonb_agg(jsonb_build_object('object',object_key,'expected',expected_value,'actual',actual_value))
INTO drift FROM comparisons WHERE match_status='FAIL';
IF drift IS NOT NULL THEN
  RAISE EXCEPTION 'Baseline drift; no patch applied: %',drift USING ERRCODE='55000';
END IF;
END;
$precheck$;

ALTER TABLE public.users ALTER COLUMN role DROP DEFAULT;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.users (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NULL
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_users_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_effective_role text;
  v_is_privileged boolean := false;
BEGIN
  -- 1. Evaluasi konteks database tepercaya (SQL Editor postgres / service_role / supabase_admin)
  v_effective_role := COALESCE(NULLIF(current_setting('role', true), 'none'), session_user);

  IF v_effective_role IN ('postgres', 'service_role', 'supabase_admin') THEN
    v_is_privileged := true;
  END IF;

  -- 2. Evaluasi hak admin aplikasi untuk pemanggil sesi terautentikasi (auth.uid)
  IF NOT v_is_privileged AND auth.uid() IS NOT NULL THEN
    IF COALESCE(public.app_is_admin(), false) THEN
      v_is_privileged := true;
    END IF;
  END IF;

  -- 3. Jika pemanggil adalah sesi berhak istimewa, izinkan mutasi peran
  IF v_is_privileged THEN
    RETURN NEW;
  END IF;

  -- 4. Penegakan ketat untuk pemanggil non-admin (anon / siswa / calon pembeli):
  IF TG_OP = 'INSERT' THEN
    -- Pendaftaran mandiri dilarang menetapkan peran apa pun selain NULL
    IF NEW.role IS NOT NULL THEN
      RAISE EXCEPTION 'Akses ditolak: Pendaftaran pengguna baru tidak boleh menetapkan peran'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Non-admin dilarang mengubah nilai peran pengguna
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Akses ditolak: Perubahan peran hanya boleh dilakukan oleh admin'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_marketing_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
BEGIN
  IF NEW.raw_user_meta_data->>'signup_source' = 'marketing' THEN
    -- 1. Buat profil di public.users jika belum ada (role dibiarkan NULL)
    INSERT INTO public.users (id, email, full_name, role)
    VALUES (
      NEW.id,
      NEW.email,
      COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
      NULL
    )
    ON CONFLICT (id) DO NOTHING;

    -- 2. Catat atau perbarui aktivitas prospek CRM marketing dengan source sah
    INSERT INTO public.marketing_leads (full_name, email, source, status, last_activity)
    VALUES (
      COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
      NEW.email,
      'web_register',
      'new',
      now()
    )
    ON CONFLICT (email) DO UPDATE SET
      last_activity = now();
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ensure_marketing_profile()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_avatar text;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: Autentikasi diperlukan'
      USING ERRCODE = '42501';
  END IF;

  SELECT email,
         COALESCE(raw_user_meta_data->>'full_name', raw_user_meta_data->>'name', split_part(email, '@', 1)),
         COALESCE(raw_user_meta_data->>'avatar_url', raw_user_meta_data->>'picture')
  INTO v_email, v_name, v_avatar
  FROM auth.users
  WHERE id = v_uid;

  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan di sistem autentikasi'
      USING ERRCODE = '42501';
  END IF;

  -- Buat profil di public.users jika belum ada (role dibiarkan NULL untuk calon pembeli)
  INSERT INTO public.users (id, email, full_name, avatar_url, role)
  VALUES (v_uid, v_email, v_name, v_avatar, NULL)
  ON CONFLICT (id) DO NOTHING;

  SELECT role::text INTO v_role FROM public.users WHERE id = v_uid;

  -- Prospek CRM hanya dicatat atau diperbarui untuk calon pembeli (role IS NULL)
  IF v_role IS NULL THEN
    INSERT INTO public.marketing_leads (full_name, email, source, status, last_activity)
    VALUES (v_name, v_email, 'web_register', 'new', now())
    ON CONFLICT (email) DO UPDATE SET
      last_activity = now();
  END IF;

  RETURN COALESCE(v_role, 'guest');
END;
$function$;

REVOKE ALL ON FUNCTION public.ensure_marketing_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_marketing_profile() TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.handle_marketing_signup() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.guard_users_role() FROM PUBLIC, anon;

COMMIT;
