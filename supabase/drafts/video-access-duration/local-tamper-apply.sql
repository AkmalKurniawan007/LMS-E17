DO $$ BEGIN EXECUTE replace(pg_get_functiondef('public.apply_midtrans_core_observation_v3(uuid,jsonb)'::regprocedure), 'Missing Core module items', 'Missing Core module itemz'); END $$;
