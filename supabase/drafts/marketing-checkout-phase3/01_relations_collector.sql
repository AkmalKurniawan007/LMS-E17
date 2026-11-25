-- Read-only catalog collector executed through project-pinned production metadata tool.
-- No business rows or secret values. Deparse context MUST match captured search_path.
WITH wanted(name) AS (
  VALUES ('checkout_orders'),('marketing_programs'),('marketing_program_tiers'),
    ('marketing_program_curriculum'),('payment_accounts'),('users'),('video_access'),
    ('enrollments'),('batches'),('programs'),('in_app_notifications')
), captured AS (
  SELECT w.name, jsonb_build_object(
    'schema','public','name',w.name,'kind',c.relkind,'owner',pg_get_userbyid(c.relowner),
    'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl::text,
    'columns',(SELECT jsonb_agg(jsonb_build_object('position',a.attnum,'name',a.attname,
      'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,
      'identity',a.attidentity,'generated',a.attgenerated,'default',pg_get_expr(d.adbin,d.adrelid),
      'acl',a.attacl::text) ORDER BY a.attnum)
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
    'constraints',(SELECT jsonb_agg(jsonb_build_object('name',k.conname,'type',k.contype,
      'definition',pg_get_constraintdef(k.oid,true),'validated',k.convalidated,
      'deferrable',k.condeferrable,'deferred',k.condeferred) ORDER BY k.conname)
      FROM pg_constraint k WHERE k.conrelid=c.oid),
    'indexes',(SELECT jsonb_agg(jsonb_build_object('name',ic.relname,
      'definition',pg_get_indexdef(i.indexrelid),'valid',i.indisvalid,'ready',i.indisready,
      'unique',i.indisunique) ORDER BY ic.relname)
      FROM pg_index i JOIN pg_class ic ON ic.oid=i.indexrelid WHERE i.indrelid=c.oid),
    'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,
      'permissive',p.polpermissive,'roles',(SELECT jsonb_agg(CASE WHEN role_oid=0 THEN 'public'
      ELSE pg_get_userbyid(role_oid)::text END ORDER BY role_oid) FROM unnest(p.polroles) role_oid),
      'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid))
      ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=c.oid),
    'triggers',(SELECT jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,
      'definition',pg_get_triggerdef(t.oid,true),'function',t.tgfoid::regprocedure::text,
      'source_md5',md5(pg_get_functiondef(t.tgfoid))) ORDER BY t.tgname)
      FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal)
  ) AS metadata
  FROM wanted w LEFT JOIN pg_namespace n ON n.nspname='public'
  LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=w.name
)
SELECT current_user, current_setting('transaction_read_only') AS transaction_read_only,
  current_setting('server_version_num') AS server_version_num,
  current_setting('search_path') AS search_path,
  jsonb_object_agg(name,jsonb_build_object('md5',md5(metadata::text),'metadata',metadata) ORDER BY name)
    AS relations
FROM captured;
