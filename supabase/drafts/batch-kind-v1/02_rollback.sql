-- Hentikan pemakai kolom di aplikasi terlebih dahulu. Jangan kosongkan label untuk memaksa rollback.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
LOCK TABLE public.batches IN ACCESS EXCLUSIVE MODE;
DO $$
DECLARE
  target regclass := 'public.batches'::regclass;
  col smallint;
  own_check oid;
BEGIN
  SELECT a.attnum INTO STRICT col FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid
    WHERE t.oid = target AND t.relkind = 'r' AND t.relowner = 'postgres'::regrole AND current_user = 'postgres'
      AND a.attname = 'batch_kind' AND a.atttypid = 'text'::regtype AND NOT a.attnotnull AND NOT a.atthasdef;
  SELECT oid INTO STRICT own_check FROM pg_constraint
    WHERE conrelid = target AND conname = 'batches_batch_kind_check' AND contype = 'c' AND conkey = ARRAY[col]
      AND pg_get_expr(conbin, conrelid) = $expr$(batch_kind = ANY (ARRAY['training'::text, 'mini_bootcamp'::text, 'bootcamp'::text]))$expr$;
  IF NOT EXISTS (
    SELECT FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE t.tgrelid = target AND t.tgname = 'guard_batch_kind' AND t.tgtype = 23 AND NOT t.tgisinternal
      AND p.oid = 'public.guard_batch_kind()'::regprocedure AND p.proowner = 'postgres'::regrole
  ) OR EXISTS (SELECT FROM pg_inherits WHERE inhparent = target OR inhrelid = target) THEN
    RAISE EXCEPTION 'unexpected batch_kind guard or inheritance';
  END IF;
  IF EXISTS (SELECT FROM public.batches WHERE batch_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'batch_kind in use';
  END IF;
  -- RESTRICT saja tidak melindungi indeks/constraint lokal yang otomatis ikut dihapus.
  IF EXISTS (
    SELECT FROM pg_depend WHERE refclassid = 'pg_class'::regclass AND refobjid = target AND refobjsubid = col
      AND NOT (classid = 'pg_constraint'::regclass AND objid = own_check)
  ) THEN RAISE EXCEPTION 'batch_kind has dependencies'; END IF;
END $$;
DROP TRIGGER guard_batch_kind ON public.batches RESTRICT;
DROP FUNCTION public.guard_batch_kind() RESTRICT;
ALTER TABLE public.batches DROP CONSTRAINT batches_batch_kind_check RESTRICT, DROP COLUMN batch_kind RESTRICT;
COMMIT;
