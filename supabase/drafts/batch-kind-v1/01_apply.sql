-- Draf psql. Jalankan sebagai postgres setelah pemeriksaan katalog.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
LOCK TABLE public.batches IN ACCESS EXCLUSIVE MODE;
\ir 00_preflight.sql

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
COMMIT;
