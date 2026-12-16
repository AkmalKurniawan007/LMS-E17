-- Jenis batch LMS (Training/Mini Bootcamp/Bootcamp). Kolom opsional, hanya Admin yang dapat mengisi/mengubah.
LOCK TABLE public.batches IN ACCESS EXCLUSIVE MODE;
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

ALTER TABLE public.batches ADD COLUMN batch_kind text
  CONSTRAINT batches_batch_kind_check CHECK (batch_kind IN ('training', 'mini_bootcamp', 'bootcamp'));

CREATE FUNCTION public.guard_batch_kind() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.batch_kind IS NULL THEN RETURN NEW; END IF;
  ELSIF NEW.batch_kind IS NOT DISTINCT FROM OLD.batch_kind THEN
    RETURN NEW;
  END IF;
  IF public.app_is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin required to set batch_kind' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_batch_kind() FROM PUBLIC, anon, authenticated, service_role;
DO $$ BEGIN
  IF EXISTS (
    SELECT FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    WHERE p.oid = 'public.guard_batch_kind()'::regprocedure AND a.grantee <> p.proowner
  ) THEN RAISE EXCEPTION 'unexpected guard_batch_kind privileges'; END IF;
END $$;
CREATE TRIGGER guard_batch_kind BEFORE INSERT OR UPDATE ON public.batches
  FOR EACH ROW EXECUTE FUNCTION public.guard_batch_kind();
