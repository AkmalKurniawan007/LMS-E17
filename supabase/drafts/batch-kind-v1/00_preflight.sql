-- Baca saja; jangan lanjut bila otoritas atau tabel berubah.
DO $$
DECLARE target regclass := 'public.batches'::regclass;
BEGIN
  IF current_user <> 'postgres' OR NOT EXISTS (
    SELECT FROM pg_class WHERE oid = target AND relkind = 'r' AND relowner = 'postgres'::regrole
      AND relrowsecurity AND NOT relforcerowsecurity AND NOT relispartition
  ) OR NOT EXISTS (
    SELECT FROM pg_attribute WHERE attrelid = target AND attname = 'id' AND atttypid = 'uuid'::regtype AND attnotnull
  ) OR EXISTS (SELECT FROM pg_inherits WHERE inhparent = target OR inhrelid = target) THEN
    RAISE EXCEPTION 'unexpected batches table, RLS or owner';
  END IF;
  IF EXISTS (SELECT FROM pg_attribute WHERE attrelid = target AND attname = 'batch_kind') THEN
    RAISE EXCEPTION 'batch_kind already exists';
  END IF;
  IF EXISTS (SELECT FROM pg_trigger WHERE tgrelid = target AND NOT tgisinternal)
    OR EXISTS (SELECT FROM pg_constraint WHERE conrelid = target AND conname = 'batches_batch_kind_check')
    OR to_regprocedure('public.guard_batch_kind()') IS NOT NULL THEN
    RAISE EXCEPTION 'unexpected trigger or conflicting object';
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_proc p JOIN pg_language l ON l.oid = p.prolang
    WHERE p.oid = 'public.app_is_admin()'::regprocedure AND p.proowner = 'postgres'::regrole
      AND p.prokind = 'f' AND p.prorettype = 'boolean'::regtype AND NOT p.proretset
      AND l.lanname = 'sql' AND p.provolatile = 's' AND p.prosecdef AND p.proconfig = ARRAY['search_path=""']
      AND trim(both ' ;' FROM regexp_replace(p.prosrc, '\s+', ' ', 'g')) =
        $body$select coalesce((select u.role = 'admin' from public.users u where u.id = auth.uid()), false)$body$
  ) THEN
    RAISE EXCEPTION 'verify app_is_admin before applying';
  END IF;
END $$;
