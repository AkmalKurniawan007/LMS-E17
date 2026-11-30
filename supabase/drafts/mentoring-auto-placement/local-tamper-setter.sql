CREATE OR REPLACE FUNCTION public.set_mentoring_batch_registration_v1(p_batch_id uuid, p_open boolean, p_capacity integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ BEGIN RETURN '{}'::jsonb; END $$;
