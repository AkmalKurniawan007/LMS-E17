DO $$ BEGIN EXECUTE replace(pg_get_functiondef('public.guard_module_access_grants_integrity()'::regprocedure), 'cannot be deleted', 'can be deleted'); END $$;
